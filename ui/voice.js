// Speak instead of type. Live when the platform runs on its own server, otherwise a clearly marked example.
import { $, esc, actions, net, MODE } from './core.js';

export const voiceHooks = { agreed: () => false, agree() {}, log() {}, text() {}, sample: () => '' };
const MAX = 120;                                  // seconds
let V = { live: false, engine: 'local', field: null, phase: 'idle', t0: 0, msg: {}, run: 0 };
let rec = null, stream = null, tick = null;
export const voiceLive = () => V.live;
export const voiceBusy = () => V.phase === 'rec' || V.phase === 'work';

if (MODE === 'participant' || ['localhost', '127.0.0.1'].includes(location.hostname)) fetch('/api/voice').then((r) => (r.ok ? r.json() : null)).then((j) => { if (j?.ready) { V.live = true; V.engine = j.engine || 'local'; document.querySelectorAll('[data-voice]').forEach((el) => paint(el.dataset.voice)); dispatchEvent(new Event('voiceready')); } }).catch(() => {});

const clock = (s) => Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
function inner(id) {
  const mine = V.field === id, p = mine ? V.phase : 'idle', label = V.live ? 'Speak instead' : 'Speak instead (example)';
  if (p === 'ask') return `<div class="msg stack gap8"><p class="small">${V.live ? (V.engine === 'elevenlabs' ? '<b>Your voice will be sent to ElevenLabs</b>, a company outside South Africa, to be turned into text. We do not keep the recording. You can type instead.' : '<b>Your voice is turned into text on the study\u2019s own computer.</b> It is not sent to any other company, and the recording is deleted as soon as the text is made. You can type instead.') : '<b>This is an example.</b> Nothing is recorded. In the live version, the voice is turned into text on the study\u2019s own computer, and people can type instead.'}</p><div class="row"><button type="button" class="btn sm" data-do="voiceagree" data-arg="${id}">${V.live ? 'Agree and speak' : 'Show the example'}</button><button type="button" class="btn sm" data-do="voicecancel" data-arg="${id}">Type instead</button></div></div>`;
  if (p === 'rec') return `<button type="button" class="btn sm" data-do="voicestop" data-arg="${id}"><span class="dot" aria-hidden="true"></span>Stop</button><span class="small">${V.live ? 'Listening' : 'Example, not listening'} <b id="vclock">${clock(Math.floor((Date.now() - V.t0) / 1000))}</b> of ${clock(MAX)}</span><button type="button" class="link" data-do="voicecancel" data-arg="${id}">Cancel</button>`;
  if (p === 'work') return '<span class="small">Turning speech into text…</span>';
  return `<button type="button" class="btn sm" data-do="voice" data-arg="${id}" ${voiceBusy() ? 'disabled' : ''}><svg class="mic" viewBox="0 0 16 16" aria-hidden="true"><rect x="5.5" y="1" width="5" height="8.5" rx="2.5" fill="currentColor"/><path d="M3 7.5a5 5 0 0 0 10 0M8 12.5V15" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>${label}</button>${V.msg[id] ? `<span class="small">${esc(V.msg[id])}</span>` : ''}`;
}
export const voiceBox = (id) => `<div class="voice row" data-voice="${id}" aria-live="polite">${inner(id)}</div>`;
function paint(id) { const el = $(`[data-voice="${id}"]`); if (el) el.innerHTML = inner(id); }
function paintAll() { document.querySelectorAll('[data-voice]').forEach((el) => paint(el.dataset.voice)); }
function release() { clearInterval(tick); stream?.getTracks().forEach((t) => t.stop()); stream = null; rec = null; }
function idle(id, msg = '') { release(); V.phase = 'idle'; V.field = null; V.run++; if (id) V.msg = { [id]: msg }; paintAll(); }
export function voiceReset() { if (V.phase !== 'idle') { if (rec) { rec.onstop = null; try { rec.stop(); } catch {} } } release(); V = { ...V, phase: 'idle', field: null, msg: {}, run: V.run + 1 }; }
const nudge = (id) => { V.msg[id] = ''; const el = $('#vclock'); el?.closest('.voice')?.scrollIntoView({ block: 'center' }); };
export function voiceBlocks() { if (!voiceBusy()) return false; nudge(V.field); $('[data-do=voicestop]')?.focus(); return true; }

actions.voice = (id) => { if (voiceBusy()) return; V.msg = {}; V.field = id; if (voiceHooks.agreed()) return begin(id); V.phase = 'ask'; paintAll(); $('[data-do=voiceagree]')?.focus(); };
actions.voiceagree = (id) => { voiceHooks.agree(); begin(id); };
actions.voicecancel = (id) => { if (rec) { rec.onstop = null; try { rec.stop(); } catch {} } if (V.phase === 'rec') voiceHooks.log('voice cancelled', id); idle(id); $(`#f-${id},#n-${id}`)?.focus(); };
actions.voicestop = (id) => { if (V.live) rec?.state === 'recording' && rec.stop(); else finish(id, voiceHooks.sample(id), Math.max(1, Math.round((Date.now() - V.t0) / 1000)), 'example'); };

async function begin(id) {
  const run = ++V.run; V.field = id;
  if (V.live) {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') return idle(id, 'This browser cannot record. Please type instead.');
    V.phase = 'work'; paintAll();
    try { const s = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, noiseSuppression: true } }); if (run !== V.run) return s.getTracks().forEach((t) => t.stop()); stream = s; }
    catch (e) { if (run === V.run) idle(id, e.name === 'NotFoundError' ? 'No microphone was found. Please type instead.' : 'The microphone is blocked. Please type instead.'); return; }
    const mime = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'].find((m) => MediaRecorder.isTypeSupported(m));
    const parts = []; rec = new MediaRecorder(stream, mime ? { mimeType: mime, audioBitsPerSecond: 64000 } : undefined);
    rec.ondataavailable = (e) => e.data.size && parts.push(e.data);
    rec.onstop = () => { const secs = Math.max(1, Math.round((Date.now() - V.t0) / 1000)), type = rec.mimeType; release(); send(id, new Blob(parts, { type }), secs, run); };
    rec.start();
  }
  V.phase = 'rec'; V.t0 = Date.now(); voiceHooks.log('voice started', id); paintAll(); $('[data-do=voicestop]')?.focus();
  tick = setInterval(() => { const s = Math.floor((Date.now() - V.t0) / 1000), el = $('#vclock'); if (el) el.textContent = clock(Math.min(s, MAX)); if (s >= MAX) actions.voicestop(id); }, 250);
}
async function send(id, blob, secs, run) {
  V.phase = 'work'; paintAll();
  try {
    const r = await fetch('/api/transcribe', { method: 'POST', headers: { 'content-type': blob.type, 'x-phase2': '1', ...net.headers }, body: blob });
    const j = await r.json().catch(() => ({})); if (run !== V.run) return;
    if (!r.ok) { voiceHooks.log('voice failed', id); return idle(id, (j.error || 'That did not work.') + ' Try again, or type.'); }
    finish(id, j.text, secs, j.model);
  } catch { if (run === V.run) { voiceHooks.log('voice failed', id); idle(id, 'The connection failed. Try again, or type.'); } }
}
function finish(id, text, secs, model) {
  const el = $(`#f-${id},#n-${id}`); if (el) { el.value = (el.value.trim() ? el.value.trim() + ' ' : '') + text; el.dispatchEvent(new Event('input', { bubbles: true })); }
  voiceHooks.text(id, text, secs, model); idle(id, model === 'example' ? 'Example text added. It is not your voice.' : 'Added. Please check it and fix any mistakes.'); el?.focus();
}
