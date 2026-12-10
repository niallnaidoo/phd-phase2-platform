// The researcher console's side of the server. Sign-in with a name and password set on the server
// (`node server/users.mjs add ...`), a cookie that scripts cannot read, and a role per person:
//   assistant   fieldwork overview, payments (sees bank details, marks paid, which deletes them)
//   researcher  fieldwork overview, invitations, exports, withdrawals, audit log
//   supervisor  fieldwork overview, exports, audit log (read only)
//   superadmin  (10 Dec) exactly the addresses in PHASE2_SUPERADMINS, signing in by emailed code: everything above except
//               payments, plus the People page, who a session belongs to, and lifting the outcome lock
// Every sign-in, export, view of bank details, payment and deletion goes in the audit log.
// Every POST after sign-in also carries the page's CSRF token (x-csrf), on top of the same-origin check.
import { STUDIES, DIMS, QUOTA, PHASE } from '../engine/config.js';
import { analysisTable, CODEBOOK, RANK_CODEBOOK, covariates, rareFlags, personRankCols, personRank } from '../engine/export.js';
import { PROFILE, PROFILE_COLS, profileRow, OFFICE_KEYS } from '../engine/content.js';
import { DESIGN, capFor } from './study-api.mjs';
import { SET } from '../engine/config.js';
import { timingSummary, pilotReport } from '../engine/report.js';
import { pathTable, roundTable, pathSummary, personTurns, PATH_CODEBOOK, partners, pairKey, pairTurns, pairSummary, followByWeight, referenceRange } from '../engine/paths.js';
import { exitPerson, exitTable, exitPersonCols, exitPersonRow, isExitKey, exitSummary, EXIT_CODEBOOK } from '../engine/exit-data.js';
import { createHash } from 'node:crypto';
import { peopleRoutes, mainLockOn, collectionClosed } from './people-api.mjs';
import { normEmail } from './identity.mjs';

const CAN = {
  overview: ['assistant', 'researcher', 'supervisor', 'superadmin'],
  people: ['superadmin'],   // 10 Dec: names and email addresses; only when settings auth is otp
  invites: ['researcher', 'superadmin'],
  payments: ['assistant'],
  answers: ['researcher', 'supervisor', 'superadmin'],   // one session's answers, identity hidden
  export: ['researcher', 'supervisor', 'superadmin'],
  withdraw: ['researcher', 'superadmin'],
  audit: ['researcher', 'supervisor', 'superadmin'],
  paths: ['researcher', 'supervisor', 'superadmin'],   // decision paths: the research team only, never the assistant
  timing: ['researcher', 'supervisor', 'superadmin'],
  pilot: ['researcher', 'supervisor', 'superadmin'],   // pilot report (6 Dec): pilot sessions only
};
// A superadmin's console name: a fingerprint of the address, so study.db and the audit log never hold it.
export const superadminName = (email) => 'superadmin-' + createHash('sha256').update(normEmail(email)).digest('hex').slice(0, 8);
export const csrfOf = (cookie) => createHash('sha256').update('csrf|' + cookie).digest('hex').slice(0, 32);
const LOGIN_HOURS = 8;
const csvCell = (v) => { const s = v == null ? '' : String(v); return /^[=+\-@\t\r]/.test(s) && !/^-?\d/.test(s) ? `"'${s.replace(/"/g, '""')}"` : /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
export const toCsv = (cols, rows) => [cols, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';

// ---- exports, from stored sessions ----
const withPlan = (sessions) => sessions.filter((s) => s.state?.plan && s.code);
// Rating frequency and stated ranking, as the person's page recorded them (6 Dec).
const rankOf = (S) => ({ freq: S.plan?.ratingFreq || 'every', rank: S.answers?.rank, rankShown: S.rankShown, agree: S.agree, shelf: S.shelfTiles, viz: S.plan?.vizForm });
export function analysisCsv(sessions) {
  const people = withPlan(sessions).filter((s) => s.state.choices?.length).map((s) => { const S = s.state; return { code: s.code, phase: S.phase || PHASE, pair: S.plan.pair ?? '', st: s.stratum, arm: S.plan.arm, cov: covariates(s.stratum, S.answers), version: S.version || 'full', motion: S.reducedMotion ? 'reduced' : 'full', order: (S.radarOrder || DIMS).join(' '), ch: S.choices, ...rankOf(S) }; });
  const { cols, rows } = analysisTable(DESIGN, people);
  const by = new Map(sessions.map((s) => [s.code, s]));
  return toCsv(['study', 'status', ...cols], rows.map((r) => [by.get(r[0]).study, by.get(r[0]).status, ...r]));
}
// Risk item (10 Dec): 0 to 10, blank if skipped or "prefer not to say" (11 on the page). risk_ms: from the page opening to the first answer.
export const riskCols = (S) => { const v = S?.answers?.risk; return { risk_general: Number.isInteger(v) && v >= 0 && v <= 10 ? v : '', risk_ms: S?.riskMs ?? '' }; };
export function profileCsv(sessions) {
  const rows = withPlan(sessions).map((s) => ({ code: s.code, study: s.study, stratum: s.stratum, stratum_corrected: s.stratum_corrected || '', arm: s.state.plan.arm, ...profileRow(s.stratum, s.state.answers || {}), ...riskCols(s.state) }));
  const flags = rareFlags(rows.map((x) => (x.stratum === 'A' || x.stratum === 'P' ? x : {})), OFFICE_KEYS);
  rows.forEach((x, i) => { x.office_rare = x.stratum === 'A' || x.stratum === 'P' ? flags[i] : ''; });
  const cols = ['code', 'study', 'stratum', 'stratum_corrected', 'arm', ...PROFILE_COLS, 'office_rare', 'risk_general', 'risk_ms'];
  return toCsv(cols, rows.map((x) => cols.map((c) => x[c])));
}
// One row per person: status, timings and the answers that are not choices (open answers, checks, comprehension).
export function peopleCsv(sessions) {
  const keys = [...new Set(withPlan(sessions).flatMap((s) => Object.keys(s.state.answers || {})))].filter((k) => k !== 'rank' && k !== 'risk' && !isExitKey(k) && !PROFILE.some((p) => k === p.id || k === p.id + '_other' || k.startsWith(p.id + '.'))).sort();
  const cols = ['code', 'study', 'stratum', 'stratum_corrected', 'arm', 'matched_pair', 'place', 'status', 'started', 'finished', 'minutes', 'owed_cents', 'pay_rule', 'paid', 'version', ...personRankCols(), ...exitPersonCols(), ...keys.map((k) => 'a_' + k)];
  const iso = (t) => (t ? new Date(t).toISOString() : '');
  return toCsv(cols, withPlan(sessions).map((s) => [s.code, s.study, s.stratum, s.stratum_corrected || '', s.state.plan.arm, s.state.plan.pair, s.idx, s.status, iso(s.placed_at), iso(s.finished_at), s.finished_at ? Math.round((s.finished_at - s.placed_at) / 60000) : '', s.owed ?? '', s.pay?.rule || '', s.paid_at ? 1 : 0, s.state.version || 'full', ...personRank(rankOf(s.state)), ...exitPersonRow(exitPerson(DESIGN, s.code, s.study, s.state)), ...keys.map((k) => { const v = s.state.answers[k]; return Array.isArray(v) ? v.join('; ') : typeof v === 'boolean' ? (v ? 1 : 0) : v; })]));
}
export function eventsCsv(sessions, eventsOf) {
  const rows = []; for (const s of withPlan(sessions)) for (const e of eventsOf(s.id)) rows.push([s.code, e.seq, e.t, e.at, e.type, e.detail]);
  return toCsv(['code', 'seq', 'ms_since_page_open', 'time', 'type', 'detail'], rows);
}
export const codebookCsv = () => toCsv(['column', 'meaning'], [['study', '2a or 2b'], ['stratum_corrected', 'A group corrected by a superadmin after the person took a place (the arm and plan stay those of the recorded stratum); empty if never corrected'], ['risk_general', 'General willingness to take risks, 0 (not at all willing) to 10 (very willing); empty if skipped or prefer not to say. Never used in assignment or pay'], ['risk_ms', 'Milliseconds from the profile page opening to the first answer on the risk question'], ['locked', 'Exports made while the outcome lock is on leave out choices, ratings and pay for locked sessions (settings outcomeLock)'], ['status', 'started, active, finished, withdrawn, expired, full or ineligible'], ...Object.entries(CODEBOOK), ...Object.entries(RANK_CODEBOOK()), ...Object.entries(PATH_CODEBOOK), ...Object.entries(EXIT_CODEBOOK)]);
// Exit module (6 Dec): one row per person, case and scenario.
export const exitCsv = (sessions) => { const { cols, rows } = exitTable(withPlan(sessions).map((s) => exitPerson(DESIGN, s.code, s.study, s.state))); return toCsv(cols, rows); };
// ---- decision paths (exploratory, 6 Dec): pilot data at any time, main-study data only once fieldwork is closed ----
// settings.json fieldworkClosed. Finished sessions only, so a path is never read off a half-done session.
// Collection can also be closed from the console (superadmin, 10 Dec); adminRoutes points this at the stored switch.
let closedProbe = () => false;
const fieldworkClosed = () => SET.fieldworkClosed === true || closedProbe();
export const pathsOpenFor = (s) => (s.state?.phase || PHASE) === 'pilot' || fieldworkClosed();
const pathPeople = (sessions, study) => withPlan(sessions).filter((s) => s.status === 'finished' && s.state.choices?.length && pathsOpenFor(s) && (!study || s.study === study)).map((s) => ({ code: s.code, study: s.study, phase: s.state.phase || PHASE, st: s.stratum, arm: s.state.plan.arm, pair: s.state.plan.pair, ch: s.state.choices, rank: s.state.answers?.rank || [], exit: exitPerson(DESIGN, s.code, s.study, s.state) }));
// The pilot report with every by-condition panel taken out (Part G). Kept: counts, timing, agreement attempts, attention checks.
export const OUTCOME_PANELS = ['freq', 'carry', 'viz', 'shelf', 'arms', 'risk'];
export const lockReport = (R) => ({ ...Object.fromEntries(Object.entries(R).filter(([k]) => !OUTCOME_PANELS.includes(k))), locked: true });
export const reportPeople = (sessions) => withPlan(sessions).filter((s) => s.status === 'finished' && s.state.choices?.length).map((s) => ({ code: s.code, study: s.study, phase: s.state.phase || PHASE, st: s.stratum, arm: s.state.plan.arm, pair: s.state.plan.pair, freq: s.state.plan.ratingFreq || 'every', viz: s.state.plan.vizForm || 'radar', ch: s.state.choices, pageMs: s.state.pageMs || {}, agree: s.state.agree || {}, risk: s.state.answers?.risk ?? null }));
export const pathsCsv = (sessions) => { const { cols, rows } = pathTable(DESIGN, pathPeople(sessions)); return toCsv(cols, rows); };
export const pathsByRoundCsv = (sessions) => { const { cols, rows } = roundTable(DESIGN, pathPeople(sessions)); return toCsv(cols, rows); };
export const pathsSummary = (sessions, study) => { const pp = pathPeople(sessions, study); return { open: { pilot: true, main: fieldworkClosed() }, ...pathSummary(DESIGN, pp, { weights: STUDIES[study].weights, arms: STUDIES[study].arms }), pairs: pairSummary(pp), codes: pp.map((p) => ({ code: p.code, stratum: p.st, arm: p.arm, phase: p.phase })), exit: exitSummary(pp.map((p) => p.exit)) }; };

export function adminRoutes({ store, now = () => Date.now(), limit, secure, identity = null, mailer = null, superadmins = [], publicUrl = '' }) {
  const SUPER = new Set(superadmins.map(superadminName));
  closedProbe = () => collectionClosed(store);
  const people = peopleRoutes({ store, identity, mailer, now, publicUrl });
  const cookieOf = (req) => (req.headers.cookie || '').split(/;\s*/).map((c) => c.split('=')).find(([k]) => k === 'p2c')?.[1] || '';
  // A superadmin whose address has left PHASE2_SUPERADMINS is signed out at once.
  const userOf = (req) => { const t = cookieOf(req), u = t ? store.login(t, now()) : null; return u && (u.role !== 'superadmin' || SUPER.has(u.name)) ? u : null; };
  const setCookie = (req, val, maxAge) => `p2c=${val}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure(req) ? '; Secure' : ''}`;

  return async function handle(req, res, path, { json, body, ip, send }) {
    if (!path.startsWith('/api/admin/')) return false;
    // Writes must come from the console page itself: a custom header plus the same origin.
    if (req.method === 'POST') { const o = req.headers.origin; if (req.headers['x-phase2'] !== '1' || (o && new URL(o).host !== req.headers.host)) return json(403, { error: 'Not allowed.' }), true; }
    if (path === '/api/admin/login' && req.method === 'POST') {
      if (!limit(ip, 'login', 10)) return json(429, { error: 'Too many tries. Please wait a minute.' }), true;
      const B = await body(); if (B === undefined) return true;
      const c = store.checkPassword(String(B.name || '').slice(0, 80), String(B.password || '').slice(0, 200)), u = c && c.role !== 'superadmin' ? c : null;
      store.audit(u ? u.name : 'unknown', u ? 'signed in' : 'sign-in refused', u ? u.role : String(B.name || '').slice(0, 40), now());
      if (!u) return json(401, { error: 'That name and password do not match.' }), true;
      const t = store.newLogin(u.name, LOGIN_HOURS * 3600000, now());
      res.setHeader('set-cookie', setCookie(req, t, LOGIN_HOURS * 3600));
      return json(200, u), true;
    }
    // Superadmins sign in with an emailed code. The answer to "send" is the same whether or not the address is a superadmin.
    if (path === '/api/admin/otp/send' && req.method === 'POST') {
      if (!limit(ip, 'otp-send', 10)) return json(429, { error: 'Too many tries. Please wait a minute.' }), true;
      const B = await body(); if (B === undefined) return true;
      const e = normEmail(B.email);
      if (identity && mailer && SUPER.has(superadminName(e))) { const r = identity.issueCode(e, now()); if (r.code) mailer.send({ to: e, template: 'code', vars: { code: r.code } }).catch(() => {}); }
      return json(200, { ok: true }), true;
    }
    if (path === '/api/admin/otp/verify' && req.method === 'POST') {
      if (!limit(ip, 'otp-verify', 20)) return json(429, { error: 'Too many tries. Please wait a minute.' }), true;
      const B = await body(); if (B === undefined) return true;
      const e = normEmail(B.email), name = superadminName(e), ok = identity && SUPER.has(name) ? identity.checkCode(e, B.code, now()) : 'bad';
      store.audit(ok === 'ok' ? name : 'unknown', ok === 'ok' ? 'signed in' : 'sign-in refused', ok === 'ok' ? 'superadmin, by email code' : 'email code', now());
      if (ok !== 'ok') return json(ok === 'locked' ? 429 : 401, { error: ok === 'locked' ? 'Too many wrong codes. Please wait 15 minutes.' : 'That code is not right or has expired.' }), true;
      store.ensureSuperadmin(name, now());
      const t = store.newLogin(name, LOGIN_HOURS * 3600000, now());
      res.setHeader('set-cookie', setCookie(req, t, LOGIN_HOURS * 3600));
      return json(200, { name, role: 'superadmin', csrf: csrfOf(t) }), true;
    }
    const u = userOf(req);
    if (u && req.method === 'POST' && path !== '/api/admin/logout' && req.headers['x-csrf'] !== csrfOf(cookieOf(req))) return json(403, { error: 'Please reload the console.' }), true;
    if (path === '/api/admin/logout' && req.method === 'POST') { const t = cookieOf(req); if (t) store.logout(t); res.setHeader('set-cookie', setCookie(req, '', 0)); return json(200, { ok: true }), true; }
    if (!u) return json(401, { error: 'Please sign in.' }), true;
    const may = (what) => CAN[what].includes(u.role);
    const deny = () => (json(403, { error: 'Your role cannot do this.' }), true);
    const [, , , area, sub] = path.split('/');

    if (area === 'me') return json(200, { ...u, lockOn: mainLockOn(store), csrf: csrfOf(cookieOf(req)), otp: Boolean(identity && mailer), can: Object.keys(CAN).filter(may).filter((k) => k !== 'people' || identity) }), true;
    if (['people', 'people-action', 'collection', 'debrief', 'answers'].includes(area)) {
      if (!may(area === 'answers' ? 'answers' : 'people')) return deny();
      const done = await people(req, res, path, { json, body, send }, u, area, sub); if (done !== false) return true;
    }
    if (area === 'overview') {
      if (!may('overview')) return deny();
      const counts = store.quotaCounts(), arms = store.armCounts();
      const strata = Object.values(STUDIES).flatMap((s) => s.strata.map((st) => ({ study: s.id, stratum: st, label: QUOTA[st]?.label || 'Practitioners', cap: Number.isFinite(capFor(st)) ? capFor(st) : null, floor: QUOTA[st]?.floor ?? null,
        ...Object.fromEntries(['active', 'finished', 'withdrawn', 'expired', 'full'].map((k) => [k, counts.filter((c) => c.study === s.id && c.stratum === st && c.status === k).reduce((a, c) => a + c.n, 0)])),
        arms: Object.fromEntries(s.arms.map((a) => [a, arms.filter((c) => c.study === s.id && c.stratum === st && c.arm === a && c.status === 'finished').reduce((x, c) => x + c.n, 0)])) })));
      // Session length by rating frequency (6 Dec): finished sessions, median minutes from place to finish.
      const med = (a) => { const v = [...a].sort((x, y) => x - y); return v.length ? v[Math.floor((v.length - 1) / 2)] : null; };
      const fin = store.allSessions().filter((x) => x.status === 'finished' && x.finished_at && x.placed_at && x.state?.plan);
      const lengths = Object.keys(STUDIES).flatMap((sid) => ['every', 'quarter'].map((f) => { const m = fin.filter((x) => x.study === sid && (x.state.plan.ratingFreq || 'every') === f).map((x) => (x.finished_at - x.placed_at) / 60000); return { study: sid, freq: f, n: m.length, median: m.length ? Math.round(med(m) * 10) / 10 : null }; }));
      return json(200, { strata, lengths }), true;
    }
    if (area === 'invites') {
      if (!may('invites')) return deny();
      if (req.method === 'GET') return json(200, { invites: store.listInvites() }), true;
      const B = await body(); if (B === undefined) return true;
      if (sub === 'revoke') { store.revokeInvite(Number(B.id)); store.audit(u.name, 'revoked invitation', String(B.id), now()); return json(200, { ok: true }), true; }
      const study = String(B.study), count = Math.floor(Number(B.count)), maxUses = Math.floor(Number(B.maxUses) || 1);
      if (!STUDIES[study] || !(count >= 1 && count <= 500) || !(maxUses >= 1 && maxUses <= 1000)) return json(400, { error: 'Choose a study, 1 to 500 links, and 1 to 1000 uses each.' }), true;
      const made = store.createInvites({ study, count, maxUses, label: String(B.label || '').slice(0, 80), by: u.name, now: now() });
      store.audit(u.name, 'made invitations', `${count} for ${study}, ${maxUses} use${maxUses > 1 ? 's' : ''} each`, now());
      return json(200, { made }), true;   // the links are shown once; only their hashes are kept
    }
    if (area === 'payments') {
      if (!may('payments')) return deny();
      if (req.method === 'GET' && !sub) return json(200, { owed: store.owed() }), true;
      const B = req.method === 'POST' ? await body() : { code: new URL(req.url, 'http://x').searchParams.get('code') }; if (B === undefined) return true;
      const code = String(B.code || '');
      if (sub === 'details') { const f = store.getPayment(code); store.audit(u.name, 'viewed payment details', code, now()); return json(f ? 200 : 404, f ? { fields: f } : { error: 'No details held for that code.' }), true; }
      if (sub === 'paid' && req.method === 'POST') { const n = store.markPaid(code, now()); if (n) store.audit(u.name, 'marked paid; payment details deleted', code, now()); return json(n ? 200 : 404, n ? { ok: true } : { error: 'Not found, not finished, or already paid.' }), true; }
      return json(404, { error: 'Not found.' }), true;
    }
    if (area === 'export') {
      if (!may('export')) return deny();
      // Part G (11 Dec): the raw export is whole for a superadmin at any time. Other roles get it only while the lock is off;
      // the codebook (column meanings, no data) is always open. Keyed by session code; study.db holds no name or email.
      const SA = u.role === 'superadmin';
      if (!SA && sub !== 'codebook.csv' && mainLockOn(store)) { store.audit(u.name, 'refused: raw export (outcome lock)', sub, now()); return json(403, { error: 'While main collection is open, only a superadmin can download the raw export.' }), true; }
      const S = store.allSessions(), files = { 'analysis.csv': () => analysisCsv(S), 'people.csv': () => peopleCsv(S), 'profile.csv': () => profileCsv(S), 'events.csv': () => eventsCsv(S, (id) => store.events(id)), 'codebook.csv': codebookCsv, 'exit.csv': () => exitCsv(S), 'paths.csv': () => pathsCsv(S), 'paths-by-round.csv': () => pathsByRoundCsv(S) };
      if (!files[sub]) return json(404, { error: 'Not found.' }), true;
      store.audit(u.name, 'exported', sub + (SA && mainLockOn(store) ? ' (raw, superadmin, main collection open)' : ''), now());
      send(200, files[sub](), { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="phase2-${sub}"` });
      return true;
    }
    if (area === 'withdraw' && req.method === 'POST') {
      if (!may('withdraw')) return deny();
      const B = await body(); if (B === undefined) return true;
      const code = String(B.code || '').toUpperCase().trim(), n = store.deleteByCode(code);
      store.audit(u.name, n ? 'deleted all data for a code' : 'deletion: code not found', code, now());
      return json(n ? 200 : 404, n ? { ok: true } : { error: 'No session with that code.' }), true;
    }
    if (area === 'audit') { if (!may('audit')) return deny(); return json(200, { log: store.auditLog() }), true; }
    // Part D timing and the pilot report (6 Dec): finished sessions, figures and counts only, no single person.
    if (area === 'timing' || area === 'pilot') {
      if (!may(area)) return deny();
      const ppl = reportPeople(store.allSessions());
      if (area === 'timing') return json(200, { timing: timingSummary(ppl) }), true;
      // Part G: while the lock is on, every panel that compares conditions is left out for every role; data quality stays.
      const R = pilotReport(DESIGN, ppl);
      return json(200, { report: mainLockOn(store) ? lockReport(R) : R, locked: mainLockOn(store) }), true;
    }
    if (area === 'paths') {
      if (!may('paths')) return deny();
      const q = new URL(req.url, 'http://x').searchParams, study = STUDIES[q.get('study')] ? q.get('study') : '2a', S = store.allSessions();
      if (sub === 'person') {
        const code = String(q.get('code') || '').toUpperCase(), s = S.find((x) => x.code === code && x.study === study);
        if (!s || s.status !== 'finished' || !pathsOpenFor(s)) return json(404, { error: 'No finished session with that code that is open to this view.' }), true;
        store.audit(u.name, 'viewed a decision path', code, now());
        // Study 2b: the practitioner's follow rates beside the range in Group A, unrewarded arm, Study 2a (rates only)
        const ref = study === '2b' ? { own: followByWeight(DESIGN, { ch: s.state.choices }), ref: referenceRange(DESIGN, pathPeople(S, '2a').filter((q) => q.st === 'A' && q.arm === 'unrewarded')) } : {};
        return json(200, { code, stratum: s.stratum, arm: s.state.plan.arm, rank: s.state.answers?.rank || [], turns: personTurns(DESIGN, { ch: s.state.choices }), ...ref }), true;
      }
      if (sub === 'pair') {
        if (mainLockOn(store)) return json(403, { error: 'While main collection is open, matched-pair comparisons are hidden for every role.' }), true;
        const key = String(q.get('pair') || ''), pp = pathPeople(S, study), m = partners(pp), a = [...m.keys()].find((p) => pairKey(p) === key && p.arm === 'rewarded'), b = a && m.get(a);
        if (!a || !b) return json(404, { error: 'No finished matched pair with that number that is open to this view.' }), true;
        store.audit(u.name, 'viewed a matched pair', key, now());
        return json(200, { key, codes: [a.code, b.code], ...pairTurns(DESIGN, a, b) }), true;
      }
      if (mainLockOn(store)) return json(200, { locked: true, open: { pilot: false, main: false } }), true;   // Part G: summaries by arm hidden for every role
      return json(200, pathsSummary(S, study)), true;
    }
    return json(404, { error: 'Not found.' }), true;
  };
}
