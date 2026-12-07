// The live participant page: the study only. No reviewer bar, no console, no simulated data, no settings from the browser.
// Opens the person's link (?t=...), resumes from the server, and keeps saving to it.
import { $, store, esc } from './core.js';
import { SET } from '../engine/config.js';
import { STUDY_TEXT } from '../engine/text.js';
import { render, setSession } from './study.js';
import { start, setToken, sync, push } from './sync.js';

const box = (h, p) => { $('#app').innerHTML = `<main class="wrap screen" id="screen" tabindex="-1"><div class="stack gap24 narrow"><h1>${h}</h1><p class="read">${p}</p></div></main>`; $('#screen').focus(); };
const contact = esc(STUDY_TEXT.contact);
const CLOSED = { used: ['This link has already been used', `Each link works for a set number of people. Please contact the study team for a new one: ${contact}.`], unknown: ['This link does not work', `Please check that you copied the whole link from your invitation, or contact the study team: ${contact}.`] };

async function open() {
  document.body.classList.add('live');
  const url = new URL(location.href), token = url.searchParams.get('t') || '';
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
open();
