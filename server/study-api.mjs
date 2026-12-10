// The participant side of the server: start or resume from a link, take a place in line, save, finish, payment details, leave.
// A participant proves who they are with their link's token (Authorization: Bearer ...), never a cookie,
// so another website cannot act for them.
import { RANK_ITEMS } from '../engine/content.js';
import { SEED, STUDIES, QUOTA, SET } from '../engine/config.js';
import { buildDesign } from '../engine/design.js';
import { assign } from '../engine/assign.js';
import { payout } from '../engine/reward.js';
import { makeRng } from '../engine/rng.js';
import { PAYMENT_FIELDS, checkPayment } from '../engine/text.js';
import { pickCases, exitOn } from '../engine/exit.js';

export const DESIGN = buildDesign(SEED);
const STRATUM_OF = { '2a': STUDIES['2a'].strata, '2b': STUDIES['2b'].strata };
export const planFor = (study, stratum, index) => assign(SEED, STUDIES[study], stratum, index, DESIGN);
export const capFor = (stratum) => { const q = QUOTA[stratum]; return q ? (q.cap ?? q.target ?? Infinity) : Infinity; };
export const expiryMs = () => (SET.sessionExpiryHours ? SET.sessionExpiryHours * 3600000 : Infinity);
// How many paid and check turns a finished session must hold.
export const turnsFor = (study) => { const s = STUDIES[study]; return s.weights.length * (s.perCell * 2 + 1); };
// The pay rule for everyone: settings.payRule ('full', or 'draw' if funding falls short; draw applies to B and C only).
export const ruleFor = (stratum) => ((SET.payRule || 'full') === 'draw' && (SET.drawStrata || ['B', 'C']).includes(stratum) ? 'draw' : 'full');
export const drawnFor = (study, code) => { const r = makeRng(code + '|draw'); return { weight: r.pick(STUDIES[study].weights), presentation: r.pick(['scored', 'narrative']) }; };

// What a stored session may look like, given its place. Returns an error message or ''.
// Locked-in choices never change; each must be the profile shown on that turn of this person's plan.
export function checkState(sess, state, before) {
  if (!state || typeof state !== 'object') return 'No state.';
  if (state.study !== sess.study) return 'Wrong study.';
  if (sess.idx == null) { if (state.plan) return 'No place yet.'; return ''; }
  if (state.stratum !== sess.stratum || state.plan?.index !== sess.idx || state.plan?.code !== sess.code) return 'Plan does not match the place.';
  const plan = planFor(sess.study, sess.stratum, sess.idx), seen = new Set();
  for (const c of state.choices || []) {
    const bl = plan.blocks[c.b], tk = bl?.tasks[c.t];
    if (!tk) return 'Unknown turn.';
    if (c.auto) return 'Filled-in turns are not accepted.';
    const ids = tk.flip ? [...DESIGN.rows[tk.row]].reverse() : DESIGN.rows[tk.row];
    if (c.weight !== bl.weight || !ids.includes(c.profileId) || c.check !== tk.check || c.presentation !== tk.presentation) return 'A choice does not match the plan.';
    const key = c.b + ':' + c.t; if (seen.has(key)) return 'A turn was answered twice.'; seen.add(key);
  }
  // The exit module (6 Dec) shows scores for technologies some people saw only as text, so it comes after every turn
  // and, in Study 2a, after the recovery task.
  if (exitStarted(state) && !exitOpen(sess.study, state)) return 'The closing questions come after the recovery task.';
  for (const c of before?.choices || []) {
    const now = (state.choices || []).find((x) => x.b === c.b && x.t === c.t);
    if (!now || now.profileId !== c.profileId) return 'A locked-in choice cannot change.';
  }
  return '';
}

export const exitStarted = (state) => Object.keys(state?.exit?.ans || {}).length > 0 || state?.answers?.vizpref != null || (state?.exit?.passedAns || []).length > 0;
export const exitOpen = (study, state) => (state?.choices || []).length === turnsFor(study) && (study === '2b' || ['v0', 'v1', 'v2'].every((k) => state?.answers?.[k] != null));

const ROUTES = ['/api/start', '/api/place', '/api/save', '/api/finish', '/api/payment', '/api/withdraw', '/api/ineligible'];
// hooks (10 Dec, email sign-in): placed(session, code), finished(session, pay), withdrew(session). Each may be left out.
export function studyRoutes({ store, now = () => Date.now(), limit, hooks = {} }) {
  const bearer = (req, body) => { const h = req.headers.authorization || ''; return h.startsWith('Bearer ') ? h.slice(7).trim() : String(body?.token || ''); };
  const view = (s, token) => ({ token, study: s.study, status: s.status, rev: s.rev, state: s.state, code: s.code, pay: s.status === 'finished' ? s.pay : null, payment: s.code ? store.hasPayment(s.code) : false, rule: ruleFor(s.stratum), events: store.eventCount(s.id) });
  const live = (s) => s && (s.status === 'started' || s.status === 'active' || s.status === 'finished');
  const who = (req, body) => { store.expire(expiryMs(), now()); return store.sessionByToken(bearer(req, body)); };

  return async function handle(req, res, path, { json, body, ip }) {
    if (req.method !== 'POST' || !ROUTES.includes(path)) return false;   // read the body only for our own routes
    const B = await body();
    if (B === undefined) return true;   // body() already answered (too large or not JSON)
    switch (path) {
      // Opens a link: an invitation or a person's own session link. Repeated opens resume.
      case '/api/start': {
        if (!limit(ip, 'start', 30)) return json(429, { error: 'Too many tries. Please wait a minute.' }), true;
        const token = String(B.token || '');
        if (!/^[\w-]{20,64}$/.test(token)) return json(404, { error: 'unknown' }), true;
        store.expire(expiryMs(), now());
        const s = store.sessionByToken(token);
        if (s) return json(200, view(s, token)), true;
        const r = store.openInvite(token, now());
        if (r.error) return json(404, { error: r.error }), true;
        return json(200, view(r.session, r.sessionToken || token)), true;
      }
      // Screening passed: the next place in line for this stratum, or "full".
      case '/api/place': {
        const s = who(req, B); if (!s) return json(401, { error: 'unknown' }), true;
        if (!live(s)) return json(410, { error: s.status }), true;
        const stratum = String(B.stratum || '');
        if (!STRATUM_OF[s.study].includes(stratum)) return json(400, { error: 'Unknown group.' }), true;
        const r = store.claimPlace(s.id, stratum, { cap: capFor(stratum), expiryMs: expiryMs(), now: now(), plan: (i) => planFor(s.study, stratum, i) });
        if (r.full) { store.setStatus(s.id, 'full', now()); return json(200, { full: true }), true; }
        if (r.error) return json(409, { error: r.error }), true;
        if (r.stratum !== stratum) return json(409, { error: 'A place is already held for another group.' }), true;
        if (!r.again) hooks.placed?.(s, r.code);
        return json(200, { index: r.index, code: planFor(s.study, stratum, r.index).code }), true;
      }
      // Saves the session. Old or repeated saves are ignored; events are kept once each.
      case '/api/save': {
        const s = who(req, B); if (!s) return json(401, { error: 'unknown' }), true;
        if (!live(s)) return json(410, { error: s.status }), true;
        if (!limit('s' + s.id, 'save', 240)) return json(429, { error: 'Too many saves.' }), true;
        // An older or repeated save (a retry, or the last save sent as a page closed) only adds its events; its state is ignored.
        const stale = Math.floor(Number(B.rev) || 0) <= s.rev;
        const bad = stale ? '' : checkState(s, B.state, s.state);
        if (bad) return json(409, { error: bad, rev: s.rev, state: s.state }), true;
        if (!stale && s.status === 'finished' && JSON.stringify(B.state.choices) !== JSON.stringify(s.state.choices)) {
          // after finishing, only answers on the closing pages may change; reflect cards and choices are closed
          B.state.choices = s.state.choices;
        }
        // The cases the exit module returns to are picked here, from the stored choices and on-screen scores only, and kept with the session.
        if (!stale && exitOn() && exitOpen(s.study, B.state)) B.state.exit = { ...(B.state.exit || {}), picks: pickCases(DESIGN, s.study, B.state.choices) };
        const events = Array.isArray(B.events) ? B.events.slice(0, 5000) : [];
        const r = store.saveState(s.id, { rev: Math.floor(Number(B.rev) || 0), state: B.state, events, from: Math.max(0, Math.floor(Number(B.from) || 0)) }, now());
        return json(200, r), true;
      }
      // All turns done: pay is worked out here, from the stored choices, with the sealed ratings the page never holds.
      case '/api/finish': {
        const s = who(req, B); if (!s) return json(401, { error: 'unknown' }), true;
        if (s.status === 'finished') return json(200, { pay: s.pay }), true;
        if (s.status !== 'active') return json(410, { error: s.status }), true;
        const ch = s.state?.choices || [];
        if (ch.length !== turnsFor(s.study)) return json(409, { error: 'Not every turn is saved yet.', have: ch.length, need: turnsFor(s.study) }), true;
        // The importance ranking (6 Dec) comes after the last paid choice; a completer always has a complete one.
        const rk = s.state?.answers?.rank, want = RANK_ITEMS();
        if (!Array.isArray(rk) || rk.length !== want.length || !want.every((x) => rk.includes(x))) return json(409, { error: 'The ranking is not saved yet.' }), true;
        const rule = ruleFor(s.stratum), drawn = rule === 'draw' ? drawnFor(s.study, s.code) : null;
        const pay = { ...payout(DESIGN, STUDIES[s.study], s.state.plan.arm, s.stratum, ch, drawn), rule };
        store.finish(s.id, pay, now());
        store.audit('participant', 'finished', `${s.code}, ${s.study} ${s.stratum}`, now());
        try { await hooks.finished?.(s, pay); } catch (e) { console.error('after finishing:', e.message); }
        return json(200, { pay }), true;
      }
      // Payment details go to the separate store, keyed by the code only.
      case '/api/payment': {
        const s = who(req, B); if (!s) return json(401, { error: 'unknown' }), true;
        if (s.status !== 'finished') return json(409, { error: 'Payment details can be given once the study is finished.' }), true;
        if (s.paid_at) return json(409, { error: 'You have already been paid.' }), true;
        const r = checkPayment(B.fields || {});
        if (r.error) return json(400, { error: r.error, field: r.field }), true;
        store.putPayment(s.code, r.fields, now());
        return json(200, { ok: true, fields: PAYMENT_FIELDS.map((f) => f.id) }), true;
      }
      case '/api/withdraw': {
        const s = who(req, B); if (!s) return json(401, { error: 'unknown' }), true;
        if (s.status === 'started' || s.status === 'active') { store.setStatus(s.id, 'withdrawn', now()); store.audit('participant', 'withdrew', s.code || 'before screening', now()); hooks.withdrew?.(s); }
        return json(200, { ok: true }), true;
      }
      // Screening said not eligible: the link closes, no place is used.
      case '/api/ineligible': {
        const s = who(req, B); if (!s) return json(401, { error: 'unknown' }), true;
        if (s.status === 'started') store.setStatus(s.id, 'ineligible', now());
        return json(200, { ok: true }), true;
      }
    }
    return false;
  };
}
