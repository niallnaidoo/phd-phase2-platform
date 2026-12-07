import assert from 'node:assert/strict';
import http from 'node:http';
import { makeServer, findKey, findWhisper } from '../server/server.mjs';
const listen = (s) => new Promise((r) => s.listen(0, '127.0.0.1', () => r(s.address().port)));
let seen = null, reply = [200, { text: ' Who needs it, and what it costs. ' }];
const mock = http.createServer(async (q, r) => { const c = []; for await (const x of q) c.push(x); seen = { url: q.url, headers: q.headers, body: Buffer.concat(c).toString('latin1') }; r.writeHead(reply[0], { 'content-type': 'application/json' }); r.end(JSON.stringify(reply[1])); });
const base = 'http://127.0.0.1:' + await listen(mock);
const KEY = 'test-key-not-real';
const on = makeServer({ engine: 'elevenlabs', key: KEY, base }), off = makeServer({ engine: 'elevenlabs', key: '', base }), zr = makeServer({ engine: 'elevenlabs', key: KEY, base, zeroRetention: true });
const U = async (s) => 'http://127.0.0.1:' + await listen(s); const A = await U(on), B = await U(off), Z = await U(zr);
const post = (u, body = Buffer.alloc(4000, 1), h = {}) => fetch(u + '/api/transcribe', { method: 'POST', body, headers: { 'content-type': 'audio/webm;codecs=opus', 'x-phase2': '1', ...h } });
let n = 0; const test = async (name, f) => { await f(); n++; console.log('pass  ' + name); };
console.error = () => {};
await test('says whether voice is ready', async () => { assert.equal((await (await fetch(A + '/api/voice')).json()).ready, true); assert.equal((await (await fetch(B + '/api/voice')).json()).ready, false); });
await test('sends the right request and returns trimmed text', async () => { const r = await post(A); assert.equal(r.status, 200); assert.equal((await r.json()).text, 'Who needs it, and what it costs.'); assert.equal(seen.url, '/v1/speech-to-text'); assert.equal(seen.headers['xi-api-key'], KEY); for (const f of ['model_id', 'scribe_v2', 'name="file"', 'language_code', 'tag_audio_events']) assert(seen.body.includes(f), f); assert(!seen.body.includes('keyterms')); });
await test('zero retention is asked for when set', async () => { await post(Z); assert.equal(seen.url, '/v1/speech-to-text?enable_logging=false'); });
await test('the key never reaches the browser', async () => { for (const p of ['/', '/api/voice', '/nothing']) assert(!(await (await fetch(A + p)).text()).includes(KEY)); reply = [401, { detail: KEY }]; const r = await post(A); assert.equal(r.status, 502); assert(!(await r.text()).includes(KEY)); reply = [200, { text: 'ok' }]; });
await test('refuses: no key, no header, other site, wrong type, silence, too long', async () => { assert.equal((await post(B)).status, 503); assert.equal((await post(A, undefined, { 'x-phase2': '0' })).status, 403); assert.equal((await post(A, undefined, { origin: 'https://example.com' })).status, 403); assert.equal((await post(A, undefined, { 'content-type': 'text/html' })).status, 415); assert.equal((await post(A, Buffer.alloc(10))).status, 422); const big = await post(A, Buffer.alloc(9 * 1024 * 1024)).then((r) => r.status, () => 413); assert.equal(big, 413); });
await test('empty result and no connection are explained', async () => { reply = [200, { text: ' ' }]; assert.equal((await post(A)).status, 422); const dead = await U(makeServer({ engine: 'elevenlabs', key: KEY, base: 'http://127.0.0.1:1' })); assert.equal((await post(dead)).status, 502); reply = [200, { text: 'ok' }]; });
await test('rate limit', async () => { const s = await U(makeServer({ engine: 'elevenlabs', key: KEY, base })); let last; for (let i = 0; i < 21; i++) last = (await post(s)).status; assert.equal(last, 429); });
await test('key can come from the environment', async () => { assert.equal(findKey({ ELEVENLABS_API_KEY: ' abc ' }), 'abc'); assert.equal(findKey({ PHASE2_NO_KEYCHAIN: '1' }), ''); });
// E1: speech to text on this computer. A stand-in transcriber is used here, so the test is fast and needs no model.
{ let calls = 0, outside = 0; const fake = async (buf, type) => { calls++; return '  spoken words  '; }; fake.model = 'whisper test';
  const L = await U(makeServer({ transcribe: fake, fetchImpl: async () => { outside++; return new Response('{}'); } }));
  await test('E1 local speech: ready, returns text, and never calls an outside service', async () => { const v = await (await fetch(L + '/api/voice')).json(); assert.equal(v.ready, true); assert.equal(v.engine, 'local'); const r = await post(L); assert.equal(r.status, 200); assert.equal((await r.json()).text, 'spoken words'); assert.equal(calls, 1); assert.equal(outside, 0); });
  const F = await U(makeServer({ transcribe: Object.assign(async () => { throw new Error('x'); }, { model: 'w' }) }));
  await test('E1 local speech: a failure is explained, and no transcriber means not ready', async () => { assert.equal((await post(F)).status, 502); const N = await U(makeServer({})); assert.equal((await (await fetch(N + '/api/voice')).json()).ready, false); assert.equal((await post(N)).status, 503); });
}
console.log('\n' + n + ' server tests passed'); process.exit(0);
