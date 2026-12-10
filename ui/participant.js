// The live participant page: the study only. No reviewer bar, no console, no simulated data, no settings from the browser.
// Opens the person's link (?t=...), resumes from the server, and keeps saving to it.
import { $, store, esc, actions } from './core.js';
import { SET, QUOTA } from '../engine/config.js';
import { STUDY_TEXT } from '../engine/text.js';
import { render, setSession } from './study.js';
import { start, setToken, sync, push } from './sync.js';

const box = (h, p) => { $('#app').innerHTML = `<main class="wrap screen" id="screen" tabindex="-1"><div class="stack gap24 narrow"><h1>${h}</h1><p class="read">${p}</p></div></main>`; $('#screen').focus(); };
const contact = esc(STUDY_TEXT.contact);
const CLOSED = { used: ['This link has already been used', `Each link works for a set number of people. Please contact the study team for a new one: ${contact}.`], unknown: ['This link does not work', `Please check that you copied the whole link from your invitation, or contact the study team: ${contact}.`] };

async function open() {
  document.body.classList.add('live');
  const url = new URL(location.href), token = url.searchParams.get('t') || '';
  if (!token && SET.auth === 'otp') return signIn(url);
  if (!token) return box('Please use your invitation link', `This study is open by invitation only. Open the link in your invitation email. Questions: ${contact}.`);
  box('Opening the study', 'One moment.');
  const r = await start(token);
  if (r.error === 'offline') return box('We cannot reach the study', 'Please check your internet connection, then reload this page. If you had started, your place is kept.');
  if (r.error) return box(...(CLOSED[r.error] || CLOSED.unknown));
  setToken(r.token);
  // A link for many people starts a personal session: the address now carries the person's own link, so a reload resumes it.
  if (r.token !== token) { url.searchParams.set('t', r.token); history.replaceState(null, '', url); }
  if (location.hash !== '#study') history.replaceState(null, '', url.pathname + url.search + '#study');
  // Newest copy wins: the server's, unless this browser holds later work that has not reached the server yet.
  const local = store.get('session'), sent = store.get('sent');
  const mine = local && sent?.token === r.token && local.study === r.study && (local.rev || 0) > (r.rev || 0);
  let S;
  if (mine) { S = local; sync.sent = sent.n || 0; sync.base = sent.base || 0; }
  else { S = r.state ? { ...r.state, events: [] } : null; sync.sent = 0; sync.base = r.events || 0; store.del('session'); }
  if (!S) S = { v: 2, study: r.study, force: 'random', rule: r.rule || 'full', stratum: null, plan: null, at: 0, answers: {}, voice: {}, voiceOk: false, voiceOn: true, bank: SET.bankMode, vforce: 'auto', version: 'full', choices: [], events: [], tries: {}, n: null, rev: r.rev || 0 };
  S.rev = Math.max(S.rev || 0, r.rev || 0); sync.rev = S.rev;
  if (r.status === 'finished') { S.serverPay = r.pay; S.paymentSaved = S.paymentSaved || r.payment; }
  if (['withdrawn', 'expired', 'full', 'ineligible'].includes(r.status)) S.out = r.status;
  sync.onClosed = (why) => { S.out = why || 'closed'; render(); };
  // The session moved on in another window: carry on from the server's copy.
  sync.onConflict = () => box('This study is open in another window', 'Please carry on in one window only. Reload this page to continue from where you got to.');
  setSession(S);
  render();
  if (mine) push(S);   // sends the work this browser kept while offline
}

// ---- sign-in by emailed code (10 Dec; settings auth = "otp") ----
const SI = STUDY_TEXT.signIn;
const post = async (path, body, token) => { try { const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(body), cache: 'no-store' }); return { status: r.status, ok: r.ok, ...(await r.json().catch(() => ({}))) }; } catch { return { error: 'offline' }; } };
const GROUP_NAME = (g) => (g === 'P' ? 'Technology transfer practitioners' : QUOTA[g]?.label || g);
const page = (inner) => { $('#app').innerHTML = `<main class="wrap screen" id="screen" tabindex="-1"><div class="stack gap24 narrow signin">${inner}</div></main>`; $('#screen').focus(); };
async function signIn(url) {
  // The invitation email's link carries a token, never the address itself; the server fills the address in.
  const i = url.searchParams.get('i'); let email = '';
  if (i) { const r = await post('/api/auth/invite', { i }); email = r.email || ''; url.searchParams.delete('i'); history.replaceState(null, '', url.pathname + url.search); }
  const form = (step, msg = '') => page(`<h1>${esc(SI.title)}</h1><p class="read">${esc(SI.intro)}</p>
    <form class="card stack gap16" id="signin" onsubmit="return false">
      <label class="stack gap8"><span class="small">${esc(SI.email)}</span><input class="field" id="si-email" type="email" autocomplete="email" value="${esc(email)}" ${step === 'code' ? 'readonly' : ''} required></label>
      ${step === 'code' ? `<p class="small" role="status">${esc(SI.sent)}</p><label class="stack gap8"><span class="small">${esc(SI.code)}</span><input class="field codefield" id="si-code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" pattern="[0-9 ]*"></label>` : ''}
      ${msg ? `<p class="msg" role="alert">${esc(msg)}</p>` : ''}
      <div class="row between">${step === 'code' ? `<button class="link" type="button" data-do="si-again">${esc(SI.again)}</button><button class="btn main" data-do="si-verify">${esc(SI.verify)}</button>` : `<span></span><button class="btn main" data-do="si-send">${esc(SI.send)}</button>`}</div>
    </form>`);
  actions['si-send'] = async () => { email = $('#si-email').value.trim(); if (!/^\S+@\S+\.\S+$/.test(email)) return form('email', 'Please enter your email address.'); const r = await post('/api/auth/send', { email }); if (r.error === 'offline') return form('email', 'We cannot reach the study. Please check your connection.'); form('code', r.status === 429 ? r.error : ''); $('#si-code')?.focus(); };
  actions['si-again'] = () => form('email');
  actions['si-verify'] = async () => {
    const r = await post('/api/auth/verify', { email, code: $('#si-code').value.replace(/\D/g, '') });
    if (!r.token) return form('code', r.error === 'locked' ? SI.locked : r.error === 'offline' ? 'We cannot reach the study. Please check your connection.' : SI.bad);
    url.searchParams.set('t', r.token); history.replaceState(null, '', url.pathname + url.search);
    details(r.token, true);
  };
  form(email ? 'email' : 'email');
  if (email) $('#si-email').readOnly = false;
}
// My details: editable until a place is taken, then read-only with a note to ask the researcher.
async function details(token, first = false) {
  const r = await post('/api/me/details', {}, token);
  if (!r.ok) return first ? open() : null;
  if (first && !r.editable) return open();   // already started: straight back to where they stopped
  page(`<h1>${esc(SI.detailsTitle)}</h1><p class="read">${esc(r.editable ? SI.detailsIntro : SI.detailsLocked)}</p>
    <form class="card stack gap16" onsubmit="return false">
      ${[['first_name', SI.first], ['last_name', SI.last], ['organisation', SI.org]].map(([k, l]) => `<label class="stack gap8"><span class="small">${esc(l)}</span><input class="field" id="md-${k}" value="${esc(r[k] || '')}" maxlength="${k === 'organisation' ? 120 : 80}" ${r.editable ? '' : 'readonly'}></label>`).join('')}
      <label class="stack gap8"><span class="small">${esc(SI.group)}</span>${r.editable && r.groups.length > 1 ? `<select class="field" id="md-group">${r.groups.map((g) => `<option value="${g}" ${g === r.group ? 'selected' : ''}>${esc(GROUP_NAME(g))}</option>`).join('')}</select>` : `<input class="field" readonly value="${esc(GROUP_NAME(r.group))}">`}</label>
      <p class="msg" id="md-msg" role="alert" hidden></p>
      <div class="row between"><span></span><button class="btn main" data-do="md-save">${r.editable ? 'Save and continue' : 'Back'}</button></div>
    </form>`);
  actions['md-save'] = async () => {
    if (r.editable) { const x = await post('/api/me/details', { save: true, first_name: $('#md-first_name').value, last_name: $('#md-last_name').value, organisation: $('#md-organisation').value, group: $('#md-group')?.value || r.group }, token); if (!x.ok) { const m = $('#md-msg'); m.hidden = false; m.textContent = x.error === 'locked' ? SI.detailsLocked : x.error || 'Not saved. Please try again.'; return; } }
    first ? open() : render();
  };
}
actions.mydetails = () => details(new URL(location.href).searchParams.get('t') || '', false);
// Last, so every helper above is ready before the page starts.
open();
