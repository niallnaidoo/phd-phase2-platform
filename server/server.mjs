// Serves the platform on this computer and turns speech into text.
// Default (risk E1): Whisper runs on this same computer, so no voice leaves it. The audio sits in a private
// temporary folder for the few seconds Whisper needs and is deleted straight after. Nothing is logged.
// ElevenLabs is kept only as a switch (settings.json speech.engine), for a zero-retention enterprise account.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { readFileSync, existsSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { execFileSync, execFile } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, delimiter } from 'node:path';
import { pathToFileURL } from 'node:url';
import { openStore } from './store.mjs';
import { studyRoutes } from './study-api.mjs';
import { adminRoutes } from './admin-api.mjs';
import { authRoutes } from './auth-api.mjs';
import { identityHooks } from './people-api.mjs';
import { openIdentity } from './identity.mjs';
import { makeMailer } from './mail.mjs';
import { defaultDir } from './store.mjs';

const DIST = new URL('../dist/', import.meta.url), MEDIA = new URL('../media/', import.meta.url);
const MAX_BYTES = 8 * 1024 * 1024;              // a two-minute answer is about 2 MB
const PER_MINUTE = 20;
const MODEL = 'scribe_v2';
const SETTINGS = JSON.parse(readFileSync(new URL('../settings.json', import.meta.url), 'utf8'));

// Finds the Whisper program: WHISPER_BIN, or "whisper" on the PATH.
export function findWhisper(env = process.env) {
  if (env.WHISPER_BIN) return existsSync(env.WHISPER_BIN) ? env.WHISPER_BIN : '';
  for (const dir of [...(env.PATH || '').split(delimiter), '/opt/anaconda3/bin', '/opt/homebrew/bin', '/usr/local/bin']) { const f = join(dir, 'whisper'); if (dir && existsSync(f)) return f; }
  return '';
}
// Speech to text on this computer. Returns a function (audio bytes, type) -> text.
export function localWhisper({ bin = findWhisper(), model = SETTINGS.speech?.model || 'base.en' } = {}) {
  if (!bin) return null;
  const fn = (buf, type) => new Promise((resolve, reject) => {
    const dir = mkdtempSync(join(tmpdir(), 'p2voice-')), file = join(dir, 'answer.' + (type.split('/')[1] || 'webm'));
    const done = (e, text) => { rmSync(dir, { recursive: true, force: true }); e ? reject(e) : resolve(text); };
    try { writeFileSync(file, buf, { mode: 0o600 }); } catch (e) { return done(e); }
    // No prompt or word hints on purpose: hinting at words such as "health system" would push them into the answers.
    execFile(bin, [file, '--model', model, '--language', 'en', '--task', 'transcribe', '--output_format', 'txt', '--output_dir', dir, '--fp16', 'False', '--verbose', 'False', '--temperature', '0'], { timeout: 120000 }, (e) => {
      if (e) return done(new Error('Whisper failed'));
      try { done(null, readFileSync(join(dir, 'answer.txt'), 'utf8').replace(/\s+/g, ' ').trim()); } catch (x) { done(new Error('Whisper gave no text')); }
    });
  });
  fn.model = 'whisper ' + model; return fn;
}


export function findKey(env = process.env) {
  if (env.ELEVENLABS_API_KEY) return env.ELEVENLABS_API_KEY.trim();
  if (env.PHASE2_NO_KEYCHAIN || process.platform !== 'darwin') return '';
  try { return execFileSync('security', ['find-generic-password', '-s', 'phase2-elevenlabs', '-w'], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { return ''; }
}

// Rate limits: at most n hits a minute per key and kind. In memory; enough for one server.
export function makeLimiter(now = () => Date.now()) {
  const hits = new Map();
  return (key, kind, n) => { const k = kind + '|' + key, t = now(), a = (hits.get(k) || []).filter((x) => t - x < 60000); if (a.length >= n) { hits.set(k, a); return false; } a.push(t); hits.set(k, a); if (hits.size > 50000) hits.clear(); return true; };
}
const CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; font-src data:; connect-src 'self'; img-src data:; media-src 'self' data: blob:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const MEDIA_TYPES = { '.mp4': 'video/mp4', '.m4a': 'audio/mp4', '.mp3': 'audio/mpeg', '.png': 'image/png' };

// Options:
//   store       storage from store.mjs. With it the server runs the study: participant page at /, console at /console.
//               Without it, it serves the reviewer page at / and voice only, as the prototype did.
//   hosts       host names it answers to (default: this computer only). On the AWS server: the study's web address.
//   trustProxy  true when UCT's proxy or nginx ends HTTPS in front of it (it then reads X-Forwarded-Proto).
//   reviewer    serve the reviewer page at /review too (never on the live server).
//   identity, mailer, superadmins, auth, publicUrl   email sign-in (10 Dec): the people store, the mail sender, the
//               superadmin addresses, 'link' or 'otp', and the address used in invitation emails.
export function makeServer({ engine = 'local', transcribe = null, key, base = 'https://api.elevenlabs.io', zeroRetention = false, fetchImpl = fetch, store = null, hosts = ['localhost', '127.0.0.1'], trustProxy = false, reviewer = !store, pages = DIST, media = MEDIA, now = () => Date.now(), rateLimit = true, whisperMax = 2, identity = null, mailer = null, superadmins = [], auth = SETTINGS.auth || 'link', publicUrl = '', httpsOnly = false }) {
  const local = engine !== 'elevenlabs';
  let speaking = 0;   // recordings being turned into text right now; Whisper uses 1 to 2 GB of memory each
  const limit = rateLimit ? makeLimiter(now) : () => true;   // tests switch limits off to play hundreds of sessions
  const secure = (req) => Boolean(req.socket.encrypted) || (trustProxy && req.headers['x-forwarded-proto'] === 'https');
  const hooks = store && identity ? identityHooks({ store, identity, mailer, now }) : {};
  const study = store ? studyRoutes({ store, now, limit, hooks }) : null;
  const admin = store ? adminRoutes({ store, now, limit, secure, identity, mailer, superadmins, publicUrl }) : null;
  const signin = store ? authRoutes({ store, identity, mailer, now, limit, auth }) : null;
  const page = async (res, req, file) => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'permissions-policy': 'microphone=(self), camera=(), geolocation=()', 'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff', 'content-security-policy': CSP, ...(secure(req) ? { 'strict-transport-security': 'max-age=31536000' } : {}) });
    res.end(await readFile(new URL(file, pages)));
  };
  return http.createServer(async (req, res) => {
    const send = (code, body, headers = {}) => { res.writeHead(code, { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...(secure(req) ? { 'strict-transport-security': 'max-age=31536000' } : {}), ...headers }); res.end(body); };
    const json = (code, body) => send(code, JSON.stringify(body), { 'content-type': 'application/json' });
    try {
      const host = (req.headers.host || '').replace(/:\d+$/, '').replace(/^\[|\]$/g, '');
      if (!hosts.includes(host)) return json(403, { error: 'This server does not answer to that address.' });
      const path = new URL(req.url, 'http://x').pathname;
      // On the live server every request must have come over HTTPS (Caddy ends it); plain HTTP gets nothing but the health check.
      if (httpsOnly && !secure(req) && path !== '/healthz') return json(403, { error: 'Use https.' });
      // Behind Caddy the client's address is the last one in X-Forwarded-For (the one Caddy added); earlier ones can be faked.
      const ip = trustProxy ? String(req.headers['x-forwarded-for'] || '').split(',').at(-1).trim() || req.socket.remoteAddress : req.socket.remoteAddress;
      // JSON bodies, at most 2 MB. Text/plain is accepted too, for the last save sent as a page closes.
      const body = async () => {
        const type = (req.headers['content-type'] || '').split(';')[0];
        if (!['application/json', 'text/plain'].includes(type)) { json(415, { error: 'Send JSON.' }); return undefined; }
        const parts = []; let size = 0;
        for await (const c of req) { size += c.length; if (size > 2 * 1024 * 1024) { json(413, { error: 'Too large.' }); req.destroy(); return undefined; } parts.push(c); }
        try { return JSON.parse(Buffer.concat(parts).toString('utf8') || '{}'); } catch { json(400, { error: 'Not JSON.' }); return undefined; }
      };
      if (req.method === 'GET' && path === '/') return page(res, req, store ? 'participant.html' : 'Phase%202%20Experiment%20Platform.html');
      if (req.method === 'GET' && store && path === '/console') return page(res, req, 'console.html');
      if (req.method === 'GET' && reviewer && path === '/review') return page(res, req, 'Phase%202%20Experiment%20Platform.html');
      if (req.method === 'GET' && path === '/healthz') return json(200, { ok: true });
      if (req.method === 'GET' && path.startsWith('/media/')) {
        const name = path.slice(7), ext = name.slice(name.lastIndexOf('.'));
        if (!/^(voice\/)?[\w.-]+$/.test(name) || name.includes('..') || !MEDIA_TYPES[ext]) return json(404, { error: 'Not found.' });
        try { const buf = await readFile(new URL(name, media)); return send(200, buf, { 'content-type': MEDIA_TYPES[ext], 'cache-control': 'public, max-age=86400' }); } catch { return json(404, { error: 'Not found.' }); }
      }
      const ctx = { json, body, ip, send };
      if (study && await study(req, res, path, ctx)) return;
      if (signin && await signin(req, res, path, ctx)) return;
      if (admin && await admin(req, res, path, ctx)) return;
      if (req.method === 'GET' && path === '/api/voice') return json(200, local ? { ready: Boolean(transcribe), engine: 'local', model: transcribe?.model || '' } : { ready: Boolean(key), engine: 'elevenlabs', model: MODEL });
      if (req.method === 'POST' && path === '/api/transcribe') {
        // a custom header plus an origin check stops other websites from using this server
        const origin = req.headers.origin;
        if (req.headers['x-phase2'] !== '1' || (origin && new URL(origin).host !== req.headers.host)) return json(403, { error: 'Not allowed.' });
        // On the study server, only someone with a live session link may use speech to text.
        if (store) { const t = (req.headers.authorization || '').replace(/^Bearer /, ''), s = t && store.sessionByToken(t); if (!s || !['started', 'active'].includes(s.status)) return json(401, { error: 'Not allowed.' }); }
        if (local ? !transcribe : !key) return json(503, { error: local ? 'Speech to text is not set up on this computer.' : 'No ElevenLabs key is set.' });
        const type = (req.headers['content-type'] || '').split(';')[0];
        if (!/^audio\/(webm|mp4|ogg|wav|mpeg)$/.test(type)) return json(415, { error: 'That kind of audio is not supported.' });
        if (!limit(store ? ip : 'all', 'voice', PER_MINUTE)) return json(429, { error: 'Too many recordings. Please wait a minute.' });
        const parts = []; let size = 0;
        for await (const c of req) { size += c.length; if (size > MAX_BYTES) { json(413, { error: 'That recording is too long.' }); return req.destroy(); } parts.push(c); }
        if (size < 800) return json(422, { error: 'We did not hear anything.' });
        if (local) {
          if (speaking >= whisperMax) return json(503, { error: 'Speech to text is busy just now. Please type, or try again in a minute.' });
          let text = ''; speaking++;
          try { text = String(await transcribe(Buffer.concat(parts), type) || '').trim(); } catch { return json(502, { error: 'Speech could not be turned into text. Please type instead.' }); } finally { speaking--; }
          return text ? json(200, { text, model: transcribe.model || 'whisper' }) : json(422, { error: 'We did not hear any words.' });
        }
        const form = new FormData();
        form.append('model_id', MODEL);
        form.append('file', new Blob(parts, { type }), 'answer.' + type.split('/')[1]);
        form.append('language_code', 'en');
        form.append('tag_audio_events', 'false');
        form.append('diarize', 'false');
        form.append('temperature', '0');
        // No keyterms on purpose: hinting at words such as "health system" would push them into the answers.
        const r = await fetchImpl(`${base}/v1/speech-to-text${zeroRetention ? '?enable_logging=false' : ''}`, { method: 'POST', headers: { 'xi-api-key': key }, body: form, signal: AbortSignal.timeout(45000) });
        if (!r.ok) { console.error('ElevenLabs answered', r.status); return json(502, { error: r.status === 401 ? 'ElevenLabs did not accept the key.' : r.status === 429 ? 'ElevenLabs is busy or out of credit.' : 'ElevenLabs could not read the recording.' }); }
        const out = await r.json(); const text = String(out.text || '').trim();
        return text ? json(200, { text, model: MODEL }) : json(422, { error: 'We did not hear any words.' });
      }
      json(404, { error: 'Not found.' });
    } catch (e) { console.error('Request failed:', e.name, e.message); if (!res.headersSent) { const voice = String(req.url).startsWith('/api/transcribe'); json(voice ? 502 : 500, { error: voice ? 'Could not reach the speech service.' : 'Something went wrong on the server.' }); } }
  });
}

// npm start: the study server on this computer, with data in ~/.phase2-data (outside iCloud).
// Email sign-in also needs: PHASE2_SUPERADMINS (two addresses), PHASE2_PUBLIC_URL (https://...), PHASE2_SES_REGION and PHASE2_MAIL_FROM.
// On the AWS server (deploy/aws), set: PHASE2_DATA_DIR, PHASE2_HOSTS (its web address), PHASE2_TRUST_PROXY=1 behind Caddy, PORT, PHASE2_WHISPER_MAX.
// PHASE2_PROTOTYPE=1 runs the old way: reviewer page and voice only, nothing stored.
if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const env = process.env, engine = env.PHASE2_SPEECH || SETTINGS.speech?.engine || 'local', port = Number(env.PORT || 4824);
  const key = engine === 'elevenlabs' ? findKey() : '', transcribe = engine === 'elevenlabs' ? null : localWhisper();
  const live = env.NODE_ENV === 'production';
  const store = env.PHASE2_PROTOTYPE === '1' ? null : openStore();
  // Email sign-in (settings.json auth = "otp"). The server will not start half set up: it needs a mail transport, and SES needs its region and sender.
  // The participant page is built with settings.json auth, so the server must agree with it: an env value can only confirm it.
  if (env.PHASE2_AUTH && env.PHASE2_AUTH !== (SETTINGS.auth || 'link')) { console.error(`PHASE2_AUTH is "${env.PHASE2_AUTH}" but settings.json auth is "${SETTINGS.auth || 'link'}". Change settings.json, run npm run build, and start again.`); process.exit(1); }
  const auth = SETTINGS.auth || 'link', transport = env.PHASE2_MAIL_TRANSPORT || SETTINGS.mail?.transport || '';
  let identity = null, mailer = null;
  if (store && auth === 'otp') {
    if (!transport) { console.error('auth is "otp" but no mail transport is set (settings.json mail.transport or PHASE2_MAIL_TRANSPORT).'); process.exit(1); }
    try { mailer = makeMailer({ transport, dir: env.PHASE2_DATA_DIR || defaultDir(), region: env.PHASE2_SES_REGION, from: env.PHASE2_MAIL_FROM }); } catch (e) { console.error(e.message); process.exit(1); }
    if (live && transport !== 'ses') { console.error('On the live server email must go by SES (mail.transport "ses").'); process.exit(1); }
    identity = openIdentity();
  }
  const superadmins = (env.PHASE2_SUPERADMINS || '').split(',').map((e) => e.trim()).filter(Boolean);
  if (auth === 'otp' && superadmins.length !== 2) console.log(`Note: PHASE2_SUPERADMINS lists ${superadmins.length} address(es); the method expects two (the principal investigator and the PhD researcher).`);
  const hosts = (env.PHASE2_HOSTS || 'localhost,127.0.0.1').split(',').map((h) => h.trim()).filter(Boolean);
  for (const f of ['participant.html', 'console.html']) if (store && !existsSync(new URL(f, DIST))) console.log(`dist/${f} is missing. Run npm run build first.`);
  makeServer({ engine, transcribe, key, zeroRetention: env.ELEVENLABS_ZERO_RETENTION === '1', store, hosts, trustProxy: env.PHASE2_TRUST_PROXY === '1', reviewer: !live, whisperMax: Number(env.PHASE2_WHISPER_MAX || 2), identity, mailer, superadmins, auth, publicUrl: env.PHASE2_PUBLIC_URL || '', httpsOnly: live }).listen(port, env.PHASE2_LISTEN || '127.0.0.1', () => {
    console.log(`Open http://localhost:${port}${store ? '  (participant page; it needs an invitation link)' : ''}`);
    if (store) console.log(`Console: http://localhost:${port}/console${live ? '' : `   Reviewer page: http://localhost:${port}/review`}\nData: ${env.PHASE2_DATA_DIR || '~/.phase2-data'}`);
    console.log(engine === 'elevenlabs' ? (key ? 'Voice: on (ElevenLabs)' : 'Voice: example only. No ElevenLabs key is set yet.') : transcribe ? `Voice: on, ${transcribe.model} on this computer. Nothing leaves it.` : 'Voice: example only. Whisper was not found on this computer.');
  });
}
