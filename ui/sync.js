// Talks to the study server for the participant page. Every save goes to the server; the browser keeps a copy
// only so a dropped connection loses nothing. Saves are numbered (rev): the server ignores an older or repeated one,
// and stores each event once, so sending twice is harmless.
import { $, store, net } from './core.js';

// sent: events of this page's list already on the server. base: events the server held before this page opened.
export const sync = { token: '', rev: 0, sent: 0, base: 0, pending: null, timer: 0, wait: 1000, online: true, onStatus() {} };

async function call(path, body = {}, { keepalive = false } = {}) {
  const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json', ...net.headers }, body: JSON.stringify(body), keepalive, cache: 'no-store' });
  let j = {}; try { j = await r.json(); } catch {}
  return { status: r.status, ok: r.ok, ...j };
}
export function setToken(t) { sync.token = t; net.headers = t ? { authorization: 'Bearer ' + t } : {}; }

// The connection bar: shown only while something is waiting to be saved and the server cannot be reached.
function bar(state) {
  let el = $('#netbar');
  if (!el) { el = document.createElement('div'); el.id = 'netbar'; el.className = 'netbar'; el.setAttribute('role', 'status'); el.setAttribute('aria-live', 'polite'); document.body.append(el); }
  el.hidden = state === 'ok';
  el.textContent = state === 'offline' ? 'No connection. Your answers are kept on this computer and will be saved when the connection is back. You can carry on.' : state === 'retry' ? 'Saving…' : '';
  sync.onStatus(state);
}

// Opens the link: returns the server's view of the session, or { error }.
export async function start(token) {
  try { return await call('/api/start', { token }); } catch { return { error: 'offline' }; }
}

// Queues the whole session for saving. Only the newest version is sent; events go once, in order.
export function push(S) {
  sync.rev = Math.max(sync.rev, (S.rev || 0)) + 1; S.rev = sync.rev;
  const { events, ...state } = S;
  sync.pending = { rev: sync.rev, state, events };
  store.set('session', S); store.set('sent', { token: sync.token, n: sync.sent, base: sync.base });
  clearTimeout(sync.timer); sync.timer = setTimeout(flush, 250);
}
export async function flush() {
  const p = sync.pending; if (!p || flush.busy) return;
  flush.busy = true;
  const from = sync.sent, events = p.events.slice(from);
  try {
    const r = await call('/api/save', { rev: p.rev, state: p.state, events, from: sync.base + from });
    if (r.ok || r.status === 409) {
      if (r.ok) { sync.sent = from + events.length; store.set('sent', { token: sync.token, n: sync.sent, base: sync.base }); }
      if (sync.pending === p) sync.pending = null;
      sync.wait = 1000; bar('ok');
      if (r.status === 409) sync.onConflict?.(r);
    } else if (r.status === 410 || r.status === 401) { sync.pending = null; bar('ok'); sync.onClosed?.(r.error); }
    else throw new Error(r.status);
  } catch {
    bar(navigator.onLine === false || sync.wait >= 4000 ? 'offline' : 'retry');
    clearTimeout(sync.timer); sync.timer = setTimeout(flush, sync.wait); sync.wait = Math.min(sync.wait * 2, 30000);
  } finally { flush.busy = false; }
  if (sync.pending && sync.pending !== p) { clearTimeout(sync.timer); sync.timer = setTimeout(flush, 50); }
}
// Waits until everything queued is saved, up to ms. Returns true when nothing is left.
export async function settle(ms = 8000) { const t = Date.now(); while (sync.pending && Date.now() - t < ms) { await flush(); if (sync.pending) await new Promise((r) => setTimeout(r, 300)); } return !sync.pending; }
// The server calls that are not saves. Each returns the server's answer, or { error: 'offline' }.
export async function ask(path, body) { await settle(); try { return await call(path, body); } catch { return { error: 'offline' }; } }

addEventListener('online', () => { sync.wait = 1000; flush(); });
addEventListener('offline', () => { if (sync.pending) bar('offline'); });
// Closing the page: one last try, which the browser finishes even after the page is gone.
addEventListener('pagehide', () => { const p = sync.pending; if (!p || !sync.token) return; const from = sync.sent; try { navigator.sendBeacon('/api/save', new Blob([JSON.stringify({ token: sync.token, rev: p.rev, state: p.state, events: p.events.slice(from), from: sync.base + from })], { type: 'text/plain' })); } catch {} });
