// The live study server: links, places in line, quotas, saving, pay, payment details, console. Runs against a
// throw-away data folder; every name, password and bank number here is a made-up test value.
import assert from 'node:assert/strict';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeServer } from '../server/server.mjs';
import { csrfOf } from '../server/admin-api.mjs';
import { openStore } from '../server/store.mjs';
import { planFor, DESIGN, turnsFor, checkState } from '../server/study-api.mjs';
import { payout } from '../engine/reward.js';
import { STUDIES, QUOTA, SET } from '../engine/config.js';
import { makeRng } from '../engine/rng.js';
import { RANK_ITEMS } from '../engine/content.js';
import { pickCases } from '../engine/exit.js';

// The outcome lock (10 Dec) hides main-study choices while collection is open. These tests read exports as the
// research team will after collection closes; the lock itself is tested in tests/identity.mjs.
SET.outcomeLock = { main: false, pilot: false };
const dir = mkdtempSync(join(tmpdir(), 'p2live-'));
let clock = Date.UTC(2027, 0, 10);
const store = openStore({ dir });
const listen = (s) => new Promise((r) => s.listen(0, '127.0.0.1', () => r('http://127.0.0.1:' + s.address().port)));
const srv = makeServer({ store, rateLimit: false, now: () => clock, reviewer: false });
const U = await listen(srv);
const P = async (path, body, token, h = {}) => { const r = await fetch(U + path, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}), ...h }, body: JSON.stringify(body || {}) }); return { ...(await r.json().catch(() => ({}))), status: r.status, headers: r.headers }; };   // HTTP status wins over a session's own status
let n = 0; const test = async (name, f) => { await f(); n++; console.log('pass  ' + name); };
console.error = () => {};
const fresh = (study) => ({ v: 2, study, stratum: null, plan: null, at: 0, answers: { rank: RANK_ITEMS() }, choices: [], tries: {} });
// A whole session's choices, made from the person's own plan.
const play = (plan, seed = 'x') => { const r = makeRng(seed); return plan.blocks.flatMap((bl, b) => bl.tasks.map((tk, t) => { const ids = tk.flip ? [...DESIGN.rows[tk.row]].reverse() : DESIGN.rows[tk.row]; return { b, t, weight: bl.weight, presentation: tk.presentation, check: tk.check, row: tk.row, ids, profileId: ids[r.int(2)] }; })); };
async function begin(study = '2a', stratum = 'B') {
  const [inv] = store.createInvites({ study, now: clock }); const s = await P('/api/start', { token: inv.token });
  const pl = await P('/api/place', { stratum }, s.token); return { token: s.token, ...pl, plan: pl.index == null ? null : planFor(study, stratum, pl.index) };
}

await test('a link opens once, and opening it again resumes the same session', async () => {
  const [inv] = store.createInvites({ study: '2a', now: clock });
  const a = await P('/api/start', { token: inv.token }), b = await P('/api/start', { token: inv.token });
  assert.equal(a.status, 200); assert.equal(a.token, inv.token); assert.equal(b.token, a.token); assert.equal(store.allSessions().filter((s) => s.invite_id === store.listInvites().at(-1).id).length, 1);
  assert.equal((await P('/api/start', { token: 'x'.repeat(32) })).error, 'unknown');
});
await test('a link for many people gives each a personal session, up to its limit', async () => {
  const [inv] = store.createInvites({ study: '2a', maxUses: 2, now: clock });
  const a = await P('/api/start', { token: inv.token }), b = await P('/api/start', { token: inv.token }), c = await P('/api/start', { token: inv.token });
  assert.notEqual(a.token, b.token); assert.notEqual(a.token, inv.token); assert.equal(c.error, 'used');
  assert.equal((await P('/api/start', { token: a.token })).token, a.token);   // the personal link resumes
});
await test('the place-in-line bug is gone: each person in a stratum gets the next place, never a repeat', async () => {
  const got = []; for (let i = 0; i < 6; i++) got.push((await begin('2a', 'B')).index);
  assert.deepEqual(got, [0, 1, 2, 3, 4, 5]);
  const c = await begin('2a', 'C'); assert.equal(c.index, 0);   // each stratum has its own line
  const plans = got.map((i) => planFor('2a', 'B', i));
  assert.notEqual(plans[0].arm, plans[1].arm); assert.equal(new Set(plans.map((p) => p.code)).size, 6);
  return 'B 0 to 5, C 0';
});
await test('asking for a place twice keeps the first place', async () => {
  const s = await begin('2a', 'A'); const again = await P('/api/place', { stratum: 'A' }, s.token);
  assert.equal(again.index, s.index); assert.equal((await P('/api/place', { stratum: 'B' }, s.token)).status, 409);
});
await test('quota: Stratum C is capped at 100; the 101st is turned away and the link says so', async () => {
  const cap = QUOTA.C.cap, have = store.quotaCounts().filter((c) => c.stratum === 'C').reduce((a, c) => a + c.n, 0);
  for (let i = have; i < cap; i++) assert.equal((await begin('2a', 'C')).index, i);
  const late = await begin('2a', 'C'); assert.equal(late.full, true);
  assert.equal((await P('/api/start', { token: late.token })).status, 200); assert.equal((await P('/api/start', { token: late.token })).status === 200 && store.sessionByToken(late.token).status, 'full');
});
await test('a place held past the time limit is freed for someone new; the old link then says it expired', async () => {
  const hours = SET.sessionExpiryHours; clock += (hours + 1) * 3600000;
  const s = await begin('2a', 'C'); assert.equal(s.full, undefined); assert.equal(s.index, QUOTA.C.cap);   // a new place number: numbers are never reused, and a refused person used none
  const old = store.allSessions().find((x) => x.stratum === 'C' && x.idx === 0);
  assert.equal(old.status, 'expired');
  assert.equal((await P('/api/save', { rev: 9, state: fresh('2a') }, null, { authorization: 'Bearer nope' })).status, 401);
});
await test('saving: the state must match the place; locked-in choices never change; filled-in turns are refused', async () => {
  const s = await begin('2a', 'B'), ch = play(s.plan);
  const st = { ...fresh('2a'), stratum: 'B', plan: s.plan, choices: ch.slice(0, 3) };
  assert.equal((await P('/api/save', { rev: 1, state: st, events: [{ t: 1, type: 'choice' }] }, s.token)).status, 200);
  const flipped = structuredClone(st); flipped.choices[0].profileId = flipped.choices[0].ids.find((id) => id !== st.choices[0].profileId);
  assert.equal((await P('/api/save', { rev: 2, state: flipped }, s.token)).status, 409);
  assert.equal((await P('/api/save', { rev: 2, state: { ...st, choices: [] } }, s.token)).status, 409);
  assert.equal((await P('/api/save', { rev: 2, state: { ...st, plan: planFor('2a', 'B', s.index + 1) } }, s.token)).status, 409);
  const auto = structuredClone(st); auto.choices.push({ ...ch[3], auto: true });
  assert.equal((await P('/api/save', { rev: 2, state: auto }, s.token)).status, 409);
  const wrong = structuredClone(st); wrong.choices.push({ ...ch[3], profileId: 99999 });
  assert.equal((await P('/api/save', { rev: 2, state: wrong }, s.token)).status, 409);
});
await test('saving twice is harmless: an older save never rolls back, and each event is kept once', async () => {
  const s = await begin('2a', 'B'), ch = play(s.plan), st = (k) => ({ ...fresh('2a'), stratum: 'B', plan: s.plan, choices: ch.slice(0, k), at: k });
  const ev = [{ t: 1, type: 'a' }, { t: 2, type: 'b' }];
  await P('/api/save', { rev: 5, state: st(4), events: ev, from: 0 }, s.token);
  const old = await P('/api/save', { rev: 3, state: st(2), events: ev, from: 0 }, s.token);
  assert.equal(old.stale, true); assert.equal(old.events, 2);
  const back = await P('/api/start', { token: s.token }); assert.equal(back.state.choices.length, 4); assert.equal(back.rev, 5); assert.equal(back.events, 2);
});
await test('finishing: refused until every turn is saved; then pay is worked out on the server, to the cent', async () => {
  for (const [study, stratum] of [['2a', 'A'], ['2a', 'B'], ['2a', 'C'], ['2b', 'P']]) {
    const s = await begin(study, stratum), ch = play(s.plan, stratum), st = { ...fresh(study), stratum, plan: s.plan, choices: ch.slice(0, -1) };
    await P('/api/save', { rev: 1, state: st }, s.token);
    assert.equal((await P('/api/finish', {}, s.token)).status, 409);
    await P('/api/save', { rev: 2, state: { ...st, choices: ch } }, s.token);
    const f = await P('/api/finish', {}, s.token);
    assert.equal(ch.length, turnsFor(study));
    assert.equal(f.pay.total, payout(DESIGN, STUDIES[study], s.plan.arm, stratum, ch).total);
    assert.equal((await P('/api/finish', {}, s.token)).pay.total, f.pay.total);   // asking again gives the same answer
    const flipped = structuredClone(st); flipped.choices = ch.map((c) => ({ ...c, profileId: c.ids.find((id) => id !== c.profileId) }));
    assert.equal((await P('/api/save', { rev: 3, state: flipped }, s.token)).status, 409);
  }
});
let paidCode;
await test('payment details: only after finishing, checked, kept in the separate file, never in the study file or exports', async () => {
  const s = await begin('2a', 'B'); const ch = play(s.plan);
  assert.equal((await P('/api/payment', { fields: {} }, s.token)).status, 409);
  await P('/api/save', { rev: 1, state: { ...fresh('2a'), stratum: 'B', plan: s.plan, choices: ch } }, s.token); await P('/api/finish', {}, s.token);
  const good = { holder: 'Test Person', bank: 'Capitec', branch: '470010', account: '9999000011', type: 'Savings', email: '' };
  assert.equal((await P('/api/payment', { fields: { ...good, account: '12ab' } }, s.token)).field, 'account');
  assert.equal((await P('/api/payment', { fields: good }, s.token)).status, 200);
  paidCode = s.code;
  for (const f of ['study.db', 'study.db-wal']) { try { assert(!readFileSync(join(dir, f)).includes('9999000011'), f); } catch (e) { if (e.code !== 'ENOENT') throw e; } }
  assert.deepEqual(store.getPayment(s.code).account, '9999000011');
});

// ---- console ----
store.addUser('test-assistant', 'assistant', 'test-password-one');
store.addUser('test-researcher', 'researcher', 'test-password-two');
store.addUser('test-supervisor', 'supervisor', 'test-password-three');
const login = async (name, password) => { const r = await P('/api/admin/login', { name, password }, null, { 'x-phase2': '1' }); return r.status === 200 ? r.headers.get('set-cookie').split(';')[0] : null; };
const G = async (path, cookie) => { const r = await fetch(U + path, { headers: cookie ? { cookie } : {} }); return { status: r.status, text: await r.text(), type: r.headers.get('content-type') }; };
// Every console POST carries the page's CSRF token (10 Dec); the console page gets it from /api/admin/me.
const A = async (path, body, cookie) => P(path, body, null, { 'x-phase2': '1', cookie, ...(cookie ? { 'x-csrf': csrfOf(cookie.split('=')[1]) } : {}) });
await test('console: sign-in needed; a wrong password is refused; the cookie cannot be read by scripts', async () => {
  assert.equal((await G('/api/admin/overview')).status, 401);
  assert.equal(await login('test-researcher', 'wrong-password-x'), null);
  const r = await P('/api/admin/login', { name: 'test-researcher', password: 'test-password-two' }, null, { 'x-phase2': '1' });
  assert.equal(r.status, 200, JSON.stringify(r)); assert.match(r.headers.get('set-cookie'), /HttpOnly; SameSite=Strict/);
  assert.equal((await P('/api/admin/login', { name: 'test-researcher', password: 'test-password-two' })).status, 403);   // no custom header: refused
});
await test('console roles: assistant pays, researcher exports and invites, supervisor reads; each is refused the rest', async () => {
  const as = await login('test-assistant', 'test-password-one'), re = await login('test-researcher', 'test-password-two'), su = await login('test-supervisor', 'test-password-three');
  assert.equal((await G('/api/admin/export/analysis.csv', as)).status, 403);
  assert.equal((await G('/api/admin/payments', re)).status, 403);
  assert.equal((await A('/api/admin/invites', { study: '2a', count: 1 }, su)).status, 403);
  assert.equal((await G('/api/admin/export/people.csv', su)).status, 200);
  const made = await A('/api/admin/invites', { study: '2b', count: 3, label: 'test batch' }, re); assert.equal(made.made.length, 3);
  assert.equal((await P('/api/start', { token: made.made[0].token })).study, '2b');
  const owed = JSON.parse((await G('/api/admin/payments', as)).text).owed; assert(owed.find((o) => o.code === paidCode).details);
  assert.equal(JSON.parse((await G('/api/admin/payments/details?code=' + paidCode, as)).text).fields.account, '9999000011');
  assert.equal((await A('/api/admin/payments/paid', { code: paidCode }, as)).status, 200);
  assert.equal(store.getPayment(paidCode), null);   // paid: bank details gone
  const log = JSON.parse((await G('/api/admin/audit', re)).text).log.map((e) => e.what);
  for (const w of ['signed in', 'sign-in refused', 'made invitations', 'viewed payment details', 'marked paid; payment details deleted']) assert(log.includes(w), w);
});
await test('exports come from stored data, hold no payment details, and cannot carry spreadsheet formulas', async () => {
  const re = await login('test-researcher', 'test-password-two'); const s = await begin('2a', 'B'), ch = play(s.plan);
  await P('/api/save', { rev: 1, state: { ...fresh('2a'), stratum: 'B', plan: s.plan, choices: ch, answers: { c1: '=HYPERLINK("x")', adult: 0 } } }, s.token);
  await P('/api/payment', { fields: {} }, s.token);
  const an = await G('/api/admin/export/analysis.csv', re), pe = await G('/api/admin/export/people.csv', re), ev = await G('/api/admin/export/events.csv', re), cb = await G('/api/admin/export/codebook.csv', re);
  assert.match(an.type, /text\/csv/); assert.equal(an.text.split('\r\n').filter((l) => l.includes(s.code)).length, ch.length * 2);
  for (const t of [an.text, pe.text, ev.text]) { assert(!t.includes('9999000011')); assert(!t.includes('Test Person')); }
  assert(pe.text.includes(`"'=HYPERLINK(""x"")"`)); assert(cb.text.startsWith('column,meaning'));
});
await test('decision paths: research team only; pilot sessions open, main-study sessions closed until fieldwork closes', async () => {
  const as = await login('test-assistant', 'test-password-one'), re = await login('test-researcher', 'test-password-two'), su = await login('test-supervisor', 'test-password-three');
  assert.equal((await G('/api/admin/paths?study=2a', as)).status, 403);
  assert.equal((await G('/api/admin/export/paths.csv', as)).status, 403);
  const main = JSON.parse((await G('/api/admin/paths?study=2a', re)).text);
  assert.equal(main.open.main, false); assert.equal(main.people, 0);   // finished main-study sessions exist by now, but stay closed
  const s = await begin('2a', 'B'), ch = play(s.plan, 'paths').map((c) => ({ ...c, next: { 0: ['regulatory'], 1: [] }, reflected: true }));
  await P('/api/save', { rev: 1, state: { ...fresh('2a'), phase: 'pilot', stratum: 'B', plan: s.plan, choices: ch } }, s.token); await P('/api/finish', {}, s.token);
  const sum = JSON.parse((await G('/api/admin/paths?study=2a', su)).text);
  assert.equal(sum.people, 1); assert(sum.codes.some((c) => c.code === s.code && c.phase === 'pilot'));
  assert(Object.values(sum.group.tr).every((byW) => Object.values(byW).every((c) => c.suppressed && c.r == null)));   // one person: every group cell suppressed
  const csv = (await G('/api/admin/export/paths.csv', re)).text.split('\r\n');
  assert(csv[0].startsWith('code,study,phase,stratum,arm,round,weight,turn_in_round,round_half'));
  assert.equal(csv.filter((l) => l.startsWith(s.code + ',')).length, ch.length);
  const rounds = (await G('/api/admin/export/paths-by-round.csv', re)).text.split('\r\n').filter((l) => l.startsWith(s.code + ','));
  assert.equal(rounds.length, STUDIES['2a'].weights.length);
  const one = JSON.parse((await G(`/api/admin/paths/person?study=2a&code=${s.code}`, re)).text);
  assert.equal(one.turns.length, ch.length);
  assert(JSON.parse((await G('/api/admin/audit', re)).text).log.some((e) => e.what === 'viewed a decision path' && e.detail === s.code));
});
await test('ranking: finish needs a complete ranking; every completer has one in people.csv; session length by rating frequency', async () => {
  const re = await login('test-researcher', 'test-password-two'), s = await begin('2a', 'B'), ch = play(s.plan, 'rank');
  await P('/api/save', { rev: 1, state: { ...fresh('2a'), stratum: 'B', plan: s.plan, choices: ch, answers: { rank: RANK_ITEMS().slice(1) } } }, s.token);
  assert.equal((await P('/api/finish', {}, s.token)).status, 409);   // one criterion left unranked
  const order = [...RANK_ITEMS()].reverse();
  await P('/api/save', { rev: 2, state: { ...fresh('2a'), stratum: 'B', plan: s.plan, choices: ch, answers: { rank: order, rankShown: RANK_ITEMS() } } }, s.token);
  assert.equal((await P('/api/finish', {}, s.token)).status, 200);
  const rows = (await G('/api/admin/export/people.csv', re)).text.split('\r\n'), head = rows[0].split(',');
  for (const k of RANK_ITEMS()) assert(head.includes('rank_' + k), 'rank_' + k);
  assert(head.includes('rating_freq') && head.includes('rank_order_shown'));
  const done = rows.slice(1).filter((l) => l && store.sessionByCode(l.split(',')[head.indexOf('code')])?.status === 'finished');
  assert(done.length > 1);
  for (const l of done) { const v = l.split(','); for (const k of RANK_ITEMS()) assert(/^[0-9]+$/.test(v[head.indexOf('rank_' + k)]), `rank_${k} blank for a completer`); }
  const mine = rows.find((l) => l.startsWith(s.code + ',') || l.includes(',' + s.code + ',')).split(',');
  assert.equal(mine[head.indexOf('rank_' + order[0])], '1');
  const an = (await G('/api/admin/export/analysis.csv', re)).text.split('\r\n'), ah = an[0].split(',');
  assert(ah.includes('rating_shown') && ah.includes('half') && ah.includes('rating_freq'));
  const ov = JSON.parse((await G('/api/admin/overview', re)).text);
  assert(Array.isArray(ov.lengths) && ov.lengths.some((x) => x.study === '2a'));
});
await test('exit module: refused before the recovery task; the server keeps its own picks; exit.csv and people.csv carry it; pay unchanged', async () => {
  const re = await login('test-researcher', 'test-password-two'), s = await begin('2a', 'B'), ch = play(s.plan, 'exit');
  const ans = { A: { weakest: 'fit', ms: 2500, base: 'hold', sc: Object.fromEntries(s.plan.exit.scenarios[0].map((id) => [id, 'stop'])) } };
  // all turns done, but the recovery task not yet: exit answers are refused
  const early = await P('/api/save', { rev: 1, state: { ...fresh('2a'), stratum: 'B', plan: s.plan, choices: ch, exit: { ans } } }, s.token);
  assert.equal(early.status, 409); assert.match(early.error, /after the recovery task/);
  // recovery done: accepted, and the picks stored are the server's own even when the page sends others
  const answers = { rank: RANK_ITEMS(), v0: 5, v1: 6, v2: 7, vizpref: 1, vizwhy: 'Quick to read.' };
  const fake = { cases: [{ slot: 'A', id: 0, turn: 1, presentation: 'scored' }], passed: null };
  assert.equal((await P('/api/save', { rev: 2, state: { ...fresh('2a'), stratum: 'B', plan: s.plan, choices: ch, answers, exit: { ans, picks: fake, order: ['bars', 'radar', 'ladder'] }, pageMs: { exit: 4000, 'exitcase:0': 30000 } } }, s.token)).status, 200);
  const kept = store.sessionByCode(s.code).state.exit.picks;
  assert.deepEqual(kept, pickCases(DESIGN, '2a', ch)); assert.notDeepEqual(kept, fake);
  const fin = await P('/api/finish', {}, s.token);
  assert.equal(fin.pay.total, payout(DESIGN, STUDIES['2a'], s.plan.arm, 'B', ch, null).total);   // pay from the choices alone
  const ex = (await G('/api/admin/export/exit.csv', re)).text.split('\r\n'), head = ex[0].split(',');
  assert.equal(ex[0], 'code,case_slot,profile_id,turn_first_seen,presentation_first_seen,form,weakest_answer,weakest_correct,weakest_ms,baseline_decision,scenario_id,scenario_criterion,scenario_decision');
  const mine = ex.filter((l) => l.startsWith(s.code + ','));
  assert.equal(mine.length, 6); assert(mine.slice(0, 2).every((l) => l.split(',')[head.indexOf('scenario_decision')] === 'stop'));
  const pe = (await G('/api/admin/export/people.csv', re)).text.split('\r\n'), ph = pe[0].split(','), row = pe.find((l) => l.startsWith(s.code + ',')).split(',');
  assert.equal(row[ph.indexOf('viz_preference')], 'radar'); assert.equal(row[ph.indexOf('viz_reason')], 'Quick to read.'); assert.equal(row[ph.indexOf('exit_ms')], '34000');
  assert(!ph.includes('a_vizpref') && !ph.includes('a_vizwhy'));
  const cb = (await G('/api/admin/export/codebook.csv', re)).text; for (const c of ['case_slot', 'weakest_correct', 'viz_preference', 'exit_ms']) assert(cb.includes('\r\n' + c + ','), c);
});
await test('withdrawal: the place is freed at once; a deletion removes every trace of the code', async () => {
  const s = await begin('2a', 'A'), before = store.quotaCounts().filter((c) => c.stratum === 'A' && c.status === 'active')[0].n;
  await P('/api/withdraw', {}, s.token);
  assert.equal(store.quotaCounts().filter((c) => c.stratum === 'A' && c.status === 'active')[0]?.n || 0, before - 1);
  assert.equal((await P('/api/save', { rev: 9, state: fresh('2a') }, s.token)).status, 410);
  const re = await login('test-researcher', 'test-password-two');
  assert.equal((await A('/api/admin/withdraw', { code: s.code }, re)).status, 200);
  assert.equal(store.sessionByCode(s.code), null);
});
await test('security: other host names, other sites and voice without a live link are refused; no reviewer page', async () => {
  const code = await new Promise((ok) => http.get({ host: '127.0.0.1', port: new URL(U).port, path: '/', headers: { host: 'evil.example' } }, (r) => { r.resume(); ok(r.statusCode); })); assert.equal(code, 403);   // fetch cannot set Host
  assert.equal((await P('/api/admin/invites', {}, null, { 'x-phase2': '1', origin: 'https://evil.example' })).status, 403);
  assert.equal((await P('/api/transcribe', {}, null, { 'x-phase2': '1' })).status, 401);
  assert.equal((await G('/review')).status, 404);
  assert.equal((await G('/media/../settings.json')).status, 404);
  const page = await fetch(U + '/'); assert.match(page.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  const html = await page.text(); assert(!html.includes('Reviewer controls')); assert(!html.includes('"rating":'));
});
await test('voice: at most two recordings turned into text at once; a third is told to type or wait', async () => {
  let release; const hold = new Promise((r) => { release = r; });
  const slow = Object.assign(async () => { await hold; return 'words'; }, { model: 'whisper test' });
  const V = makeServer({ store, transcribe: slow, rateLimit: false, now: () => clock, whisperMax: 2 }), VU = await listen(V);
  const s = await begin('2a', 'B');
  const say = () => fetch(VU + '/api/transcribe', { method: 'POST', headers: { 'content-type': 'audio/webm', 'x-phase2': '1', authorization: 'Bearer ' + s.token }, body: Buffer.alloc(4000, 1) });
  const a = say(), b = say(); await new Promise((r) => setTimeout(r, 150));
  assert.equal((await say()).status, 503);
  release(); assert.equal((await a).status, 200); assert.equal((await b).status, 200);
  V.close();
});
await test('backup: a consistent copy of the study file while the server runs, never the payment file', async () => {
  const { execFileSync } = await import('node:child_process'); const out = join(dir, 'copy.db');
  const said = execFileSync(process.execPath, ['--disable-warning=ExperimentalWarning', fileURLToPath(new URL('../server/backup.mjs', import.meta.url)), out], { env: { ...process.env, PHASE2_DATA_DIR: dir } }).toString();
  assert.match(said, /sessions/); assert(!readFileSync(out).includes('9999000011'));
  const { DatabaseSync } = await import('node:sqlite'); const c = new DatabaseSync(out, { readOnly: true });
  assert.equal(c.prepare('SELECT COUNT(*) AS n FROM sessions').get().n, store.allSessions().length); c.close();
});
await test('the storage module holds no plain tokens: a copy of the database cannot open a session', async () => {
  const [inv] = store.createInvites({ study: '2a', now: clock }); await P('/api/start', { token: inv.token });
  store.close(); const raw = readFileSync(join(dir, 'study.db')).toString('latin1') + (() => { try { return readFileSync(join(dir, 'study.db-wal')).toString('latin1'); } catch { return ''; } })();
  assert(!raw.includes(inv.token));
});
srv.close(); rmSync(dir, { recursive: true, force: true });
console.log('\n' + n + ' live server tests passed'); process.exit(0);
