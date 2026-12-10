// Email sign-in, the people store, the console's People and Answers pages, the outcome lock, the risk item and
// destroy-link (10 Dec). Runs against a throw-away data folder with the log mail transport: nothing is sent anywhere.
// Every email address, name and organisation here is made up (example.test addresses).
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeServer } from '../server/server.mjs';
import { openStore } from '../server/store.mjs';
import { openIdentity } from '../server/identity.mjs';
import { makeMailer, signV4 } from '../server/mail.mjs';
import { planFor, DESIGN } from '../server/study-api.mjs';
import { profileCsv } from '../server/admin-api.mjs';
import { readSheet, parseXlsx } from '../server/sheet.mjs';
import { settingsGuard } from '../tools/guard.mjs';
import { decisionSummary } from '../engine/results.js';
import { pilotReport } from '../engine/report.js';
import { mainLockOn } from '../server/people-api.mjs';
import { RANK_ITEMS } from '../engine/content.js';
import { makeRng } from '../engine/rng.js';
import { deflateRawSync } from 'node:zlib';

const dir = mkdtempSync(join(tmpdir(), 'p2id-'));
let clock = Date.UTC(2027, 1, 1);
const store = openStore({ dir }), identity = openIdentity({ dir }), sink = [];
const mailer = makeMailer({ transport: 'log', sink, now: () => clock });
const SUPERS = ['pi@example.test', 'phd@example.test'];
const listen = (s) => new Promise((r) => s.listen(0, '127.0.0.1', () => r('http://127.0.0.1:' + s.address().port)));
const U = await listen(makeServer({ store, identity, mailer, superadmins: SUPERS, auth: 'otp', rateLimit: false, now: () => clock, reviewer: false }));
const tick = () => new Promise((r) => setTimeout(r, 20));
const P = async (path, body, token, h = {}) => { const r = await fetch(U + path, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}), ...h }, body: JSON.stringify(body || {}) }); return { ...(await r.json().catch(() => ({}))), status: r.status, headers: r.headers }; };
const lastCode = (to) => { const m = sink.filter((x) => x.to === to && x.template === 'code').at(-1); return m && /\b(\d{6})\b/.exec(m.text)[1]; };
let n = 0; const test = async (name, f) => { await f(); n++; console.log('pass  ' + name); };
console.error = () => {};
const person = (email, group = 'B', extra = {}) => identity.addPerson({ email, first_name: 'Testfirst', last_name: 'Testlast', organisation: 'Example Test Organisation', group, ...extra }, 'test', clock);
// Each sign-in moves the clock past the three-codes-in-15-minutes limit, so a test can sign the same person in again.
const signIn = async (email) => { clock += 16 * 60000; await P('/api/auth/send', { email }); await tick(); return P('/api/auth/verify', { email, code: lastCode(email) }); };

// ---- sign-in by code ----
person('ada@example.test');
await test('code sign-in: a known address gets a code, the code gives a session link token that opens the study', async () => {
  const r = await signIn('ada@example.test'); assert.equal(r.status, 200); assert.ok(r.token);
  const s = await P('/api/start', { token: r.token }); assert.equal(s.status, 200); assert.equal(s.study, '2a');
});
await test('code sign-in: signing in again resumes the same session; the old link token stops working', async () => {
  const before = store.allSessions().length, first = await signIn('ada@example.test'), again = await signIn('ada@example.test');
  assert.equal(store.allSessions().length, before); assert.notEqual(first.token, again.token);
  assert.equal((await P('/api/start', { token: first.token })).status, 404); assert.equal((await P('/api/start', { token: again.token })).status, 200);
});
await test('code sign-in: a used code is refused, and so is an expired one', async () => {
  clock += 16 * 60000;
  await P('/api/auth/send', { email: 'ada@example.test' }); await tick(); const c = lastCode('ada@example.test');
  assert.equal((await P('/api/auth/verify', { email: 'ada@example.test', code: c })).status, 200);
  assert.equal((await P('/api/auth/verify', { email: 'ada@example.test', code: c })).status, 401);
  clock += 16 * 60000; await P('/api/auth/send', { email: 'ada@example.test' }); await tick(); const c2 = lastCode('ada@example.test');
  clock += 11 * 60000; assert.equal((await P('/api/auth/verify', { email: 'ada@example.test', code: c2 })).status, 401);
});
await test('code sign-in: five wrong codes lock the address for 15 minutes, even against the right code', async () => {
  person('bob@example.test'); await P('/api/auth/send', { email: 'bob@example.test' }); await tick(); const c = lastCode('bob@example.test'), wrong = c === '000000' ? '111111' : '000000';
  const got = []; for (let i = 0; i < 5; i++) got.push((await P('/api/auth/verify', { email: 'bob@example.test', code: wrong })).status);
  assert.deepEqual(got, [401, 401, 401, 401, 429]);
  assert.equal((await P('/api/auth/verify', { email: 'bob@example.test', code: c })).status, 429);
  clock += 16 * 60000; const r = await signIn('bob@example.test'); assert.equal(r.status, 200);
});
await test('code sign-in: at most three codes per address in 15 minutes', async () => {
  person('cy@example.test'); const before = sink.length;
  for (let i = 0; i < 5; i++) assert.equal((await P('/api/auth/send', { email: 'cy@example.test' })).status, 200);
  await tick(); assert.equal(sink.length - before, 3);
  clock += 16 * 60000; await P('/api/auth/send', { email: 'cy@example.test' }); await tick(); assert.equal(sink.length - before, 4);
});
await test('code sign-in: an unknown address gets exactly the same answer, and no email', async () => {
  const before = sink.length, a = await P('/api/auth/send', { email: 'nobody@example.test' }), b = await P('/api/auth/send', { email: 'ada@example.test' }); await tick();
  assert.equal(a.status, b.status); assert.deepEqual(Object.keys(a).filter((k) => k !== 'headers').sort(), Object.keys(b).filter((k) => k !== 'headers').sort()); assert.equal(a.ok, b.ok);
  assert.equal(sink.slice(before).filter((m) => m.to === 'nobody@example.test').length, 0);
  assert.equal((await P('/api/auth/verify', { email: 'nobody@example.test', code: '123456' })).status, 401);
});
await test('code sign-in: codes are stored only as keyed hashes', async () => {
  clock += 16 * 60000;
  await P('/api/auth/send', { email: 'ada@example.test' }); await tick(); const c = lastCode('ada@example.test');
  const raw = readFileSync(join(dir, 'identity', 'people.db')).toString('latin1') + (existsSync(join(dir, 'identity', 'people.db-wal')) ? readFileSync(join(dir, 'identity', 'people.db-wal')).toString('latin1') : '');
  assert.ok(!raw.includes('|' + c) && !new RegExp(`[^0-9]${c}[^0-9]`).test(raw.replace(/[0-9a-f]{64}/g, '')));
});

// ---- console: superadmin by code, CSRF ----
const admin = async (email) => { await P('/api/admin/otp/send', { email }, null, { 'x-phase2': '1' }); await tick(); const r = await P('/api/admin/otp/verify', { email, code: lastCode(email) }, null, { 'x-phase2': '1' }); return { cookie: (r.headers.get('set-cookie') || '').split(';')[0], csrf: r.csrf, status: r.status, name: r.name }; };
let SA;
// The console sign-in lasts 8 hours; tests that move the clock by days sign the superadmin in again.
const A = async (path, body, h = SA) => { if (h === SA && SA && store.login(SA.cookie.split('=')[1], clock) == null) { clock += 16 * 60000; SA = h = await admin('pi@example.test'); } const r = await fetch(U + '/api/admin/' + path, body ? { method: 'POST', headers: { 'content-type': 'application/json', 'x-phase2': '1', cookie: h.cookie, 'x-csrf': h.csrf }, body: JSON.stringify(body) } : { headers: { cookie: h.cookie } }); const t = await r.text(); let j = {}; try { j = JSON.parse(t); } catch { j = { text: t }; } return { ...j, status: r.status }; };
await test('superadmin: only the two addresses in PHASE2_SUPERADMINS can sign in, by code; study.db never holds the address', async () => {
  SA = await admin('pi@example.test'); assert.equal(SA.status, 200); assert.match(SA.name, /^superadmin-[0-9a-f]{8}$/);
  person('notadmin@example.test'); const x = await admin('notadmin@example.test'); assert.equal(x.status, 401);
  assert.equal((await A('me')).role, 'superadmin'); assert.ok((await A('me')).can.includes('people'));
  assert.equal((await P('/api/admin/login', { name: SA.name, password: 'x'.repeat(20) }, null, { 'x-phase2': '1' })).status, 401);   // no password route into superadmin
});
await test('CSRF: an admin POST without the page token is refused', async () => {
  assert.equal((await A('people/add', { email: 'csrf@example.test', group: 'B' }, { ...SA, csrf: 'wrong' })).status, 403);
  assert.equal(identity.byEmail('csrf@example.test'), null);
});
await test('existing roles keep working and see no identity', async () => {
  store.addUser('ra', 'researcher', 'test-password-not-real'); const r = await P('/api/admin/login', { name: 'ra', password: 'test-password-not-real' }, null, { 'x-phase2': '1' });
  const h = { cookie: r.headers.get('set-cookie').split(';')[0] }; h.csrf = (await A('me', null, h)).csrf;
  assert.equal((await A('people', null, h)).status, 403); assert.equal((await A('people-action', { ids: [1], action: 'invite' }, h)).status, 403);
  assert.equal((await A('answers/who', { code: 'X', reason: 'x' }, h)).status, 403); assert.equal((await A('overview', null, h)).status, 200);
});

// ---- import ----
const csv = (rows) => ({ name: 'people.csv', text: ['email,first_name,last_name,organisation,group,study', ...rows].join('\n') });
await test('import: every error is caught in the preview, and nothing is saved before Confirm', async () => {
  identity.addExclusions([{ pattern: '@excluded.example.test', reason: 'the researcher’s own firm' }]);
  const before = identity.all().length;
  const file = csv(['new1@example.test,Ann,Test,Org,A,2a', 'not-an-email,Bo,Test,Org,B,2a', 'new2@example.test,Cy,Test,Org,Z,2a', 'new3@example.test,Di,Test,Org,B,2a', 'NEW3@example.test,Di,Test,Org,B,2a', 'ada@example.test,Ada,Test,Org,B,2a', 'x@excluded.example.test,Ex,Test,Org,B,2a', 'new4@example.test,Ed,Test,Org,P,2a']);
  const r = await A('people/preview', { file });
  assert.equal(r.valid.length, 2); const why = r.errors.map((e) => e.error).join(' | ');
  for (const w of ['Not a valid email', 'Unknown group', 'twice', 'Already in the system', 'exclusion list', 'belongs to Study 2b']) assert.ok(why.includes(w), w);
  assert.equal(identity.all().length, before);
  const c = await A('people/import', { file }); assert.equal(c.saved, 2); assert.equal(identity.all().length, before + 2);
});
await test('import: .xlsx files are read too', async () => {
  // A minimal workbook: one sheet, shared strings, as Excel writes them.
  const strings = ['email', 'first_name', 'group', 'study', 'xl1@example.test', 'Xa', 'C', '2a'];
  const files = { 'xl/sharedStrings.xml': `<sst>${strings.map((s) => `<si><t>${s}</t></si>`).join('')}</sst>`, 'xl/worksheets/sheet1.xml': `<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c><c r="D1" t="s"><v>3</v></c></row><row r="2"><c r="A2" t="s"><v>4</v></c><c r="B2" t="s"><v>5</v></c><c r="C2" t="s"><v>6</v></c><c r="D2" t="s"><v>7</v></c></row></sheetData></worksheet>` };
  const parts = [], central = []; let off = 0;
  for (const [name, text] of Object.entries(files)) { const data = deflateRawSync(Buffer.from(text)), nm = Buffer.from(name); const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(8, 8); h.writeUInt32LE(data.length, 18); h.writeUInt16LE(nm.length, 26); parts.push(h, nm, data); const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(8, 10); c.writeUInt32LE(data.length, 20); c.writeUInt16LE(nm.length, 28); c.writeUInt32LE(off, 42); central.push(c, nm); off += 30 + nm.length + data.length; }
  const cd = Buffer.concat(central), e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(2, 8); e.writeUInt16LE(2, 10); e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(off, 16);
  const buf = Buffer.concat([...parts, cd, e]);
  assert.deepEqual(parseXlsx(buf), [strings.slice(0, 4), strings.slice(4)]);
  const r = await A('people/preview', { file: { name: 'list.xlsx', base64: buf.toString('base64') } }); assert.equal(r.valid.length, 1); assert.equal(r.valid[0].email, 'xl1@example.test');
});
await test('exclusion list: blocks an import and an invitation, and is uploaded on its own with a preview', async () => {
  const pv = await A('people/exclusions', { file: { name: 'ex.csv', text: 'pattern,reason\nfirm.example.test,own firm\nbad entry,x' } });
  assert.equal(pv.ok.length, 1); assert.equal(pv.errors.length, 1); assert.equal(identity.excludedBy('a@firm.example.test'), null);
  await A('people/exclusions', { file: { name: 'ex.csv', text: 'pattern,reason\nfirm.example.test,own firm' }, confirm: true });
  assert.equal(identity.excludedBy('a@firm.example.test'), 'own firm');
});

// ---- invitations, reminders ----
await test('invite and remind: the invitation link fills in the address; reminders wait three days, at most two, never after completion', async () => {
  const p = identity.byEmail('new1@example.test');
  const r = await A('people-action', { ids: [p.id], action: 'invite' }); assert.equal(r.results[0].ok, true);
  const msg = sink.filter((m) => m.to === 'new1@example.test' && m.template === 'invitation').at(-1); const i = /[?&]i=([\w-]+)/.exec(msg.text)[1];
  assert.equal((await P('/api/auth/invite', { i })).email, 'new1@example.test');
  assert.equal((await A('people-action', { ids: [p.id], action: 'remind' })).results[0].ok, false);
  clock += 3 * 86400000 + 1000; assert.equal((await A('people-action', { ids: [p.id], action: 'remind' })).results[0].ok, true);
  clock += 3 * 86400000 + 1000; assert.equal((await A('people-action', { ids: [p.id], action: 'remind' })).results[0].ok, true);
  clock += 3 * 86400000 + 1000; assert.match((await A('people-action', { ids: [p.id], action: 'remind' })).results[0].why, /already reminded 2/);
  const list = await A('people?q=new1'); assert.equal(list.people[0].status, 'invited'); assert.ok(list.open && 'B' in list.open);
});
await test('a failed send marks the person bounced', async () => {
  person('gone@example.invalid'); const p = identity.byEmail('gone@example.invalid');
  await A('people-action', { ids: [p.id], action: 'invite' }); assert.equal(identity.byId(p.id).status, 'bounced');
});

// ---- a whole session, through email sign-in ----
const play = (plan, seed = 'x') => { const r = makeRng(seed); return plan.blocks.flatMap((bl, b) => bl.tasks.map((tk, t) => { const ids = tk.flip ? [...DESIGN.rows[tk.row]].reverse() : DESIGN.rows[tk.row]; return { b, t, weight: bl.weight, presentation: tk.presentation, check: tk.check, row: tk.row, ids, profileId: tk.check ? Math.min(...ids) : ids[r.int(2)], rt: 2000, rates: { evidence: 7 }, picks: { tr: 0 } }; })); };
async function fullSession(email, group = 'B', answers = {}) {
  person(email, group); const r = await signIn(email); const pl = await P('/api/place', { stratum: group }, r.token);
  const plan = planFor('2a', group, pl.index), ch = play(plan, email);
  await P('/api/save', { rev: 1, state: { v: 2, study: '2a', stratum: group, plan, at: 0, answers: { rank: RANK_ITEMS(), ...answers }, choices: ch, tries: {}, riskMs: 4321 } }, r.token);
  const f = await P('/api/finish', {}, r.token); await tick();
  return { token: r.token, code: pl.code, plan, pay: f.pay, ch, p: identity.byEmail(email) };
}
let done;
await test('a whole session by email: the place is linked to the person, the completion email goes out, statuses follow', async () => {
  done = await fullSession('full@example.test', 'B', { risk: 7 });
  assert.ok(done.pay.total > 0); assert.equal(identity.linkOf(done.p.id).session_code, done.code);
  assert.ok(sink.some((m) => m.to === 'full@example.test' && m.template === 'completion'));
  assert.equal((await A('people?q=full@')).people[0].status, 'completed');
});
await test('study.db holds no email address, name or organisation after a full session', async () => {
  const raw = ['study.db', 'study.db-wal'].map((f) => (existsSync(join(dir, f)) ? readFileSync(join(dir, f)).toString('utf8') : '')).join('');
  for (const w of ['full@example.test', 'example.test', 'Testfirst', 'Testlast', 'Example Test Organisation', 'pi@example.test']) assert.ok(!raw.includes(w), w);
});
await test('my details: editable before a place, read-only after; the launch tick box is saved in people.db only', async () => {
  person('det@example.test', 'C'); const r = await signIn('det@example.test');
  const a = await P('/api/me/details', { save: true, first_name: 'New', organisation: 'Changed Org', group: 'B' }, r.token); assert.equal(a.editable, true); assert.equal(a.group, 'B'); assert.equal(a.first_name, 'New');
  await P('/api/place', { stratum: 'B' }, r.token);
  const b = await P('/api/me/details', { save: true, first_name: 'Later' }, r.token); assert.equal(b.status, 409);
  assert.equal((await P('/api/me/details', {}, done.token)).editable, false);
  await P('/api/me/optin', { on: true }, done.token); assert.equal(identity.byId(done.p.id).launch_optin, 1);
});

// ---- groups ----
await test('group change: before a place the person moves; after a place the arm and plan never change and the correction is kept beside them', async () => {
  person('mv@example.test', 'B'); const p = identity.byEmail('mv@example.test');
  assert.equal((await A('people/group', { id: p.id, group: 'C' })).moved, true); assert.equal(identity.byId(p.id).group_reported, 'C');
  const s0 = store.sessionByCode(done.code);
  assert.equal((await A('people/group', { id: done.p.id, group: 'A' })).status, 400);   // a reason is required
  const r = await A('people/group', { id: done.p.id, group: 'A', reason: 'Works in a technology transfer office (checked)' }); assert.equal(r.moved, false);
  const s1 = store.sessionByCode(done.code);
  assert.equal(s1.stratum, s0.stratum); assert.deepEqual(s1.state.plan, s0.state.plan); assert.equal(s1.stratum_corrected, 'A');
  assert.equal(identity.byId(done.p.id).group_verified, 'A'); assert.equal(identity.byId(done.p.id).group_reported, 'B');
  assert.ok((await A('export/people.csv')).text.includes(',A,'));
});

// ---- raw data and the outcome lock (11 Dec addendum, Part G) ----
let RA;   // a researcher (password sign-in), for the role checks
const asRA = async () => { const r = await P('/api/admin/login', { name: 'ra', password: 'test-password-not-real' }, null, { 'x-phase2': '1' }); const h = { cookie: r.headers.get('set-cookie').split(';')[0] }; h.csrf = (await A('me', null, h)).csrf; return h; };
await test('raw data: in main, with collection open, a superadmin opens every answer and downloads the full raw export; each leaves an audit entry', async () => {
  assert.equal(mainLockOn(store), true); assert.equal(store.sessionByCode(done.code).state.phase ?? 'main', 'main');
  const a = await A('answers?code=' + done.code); assert.equal(a.pay.total, done.pay.total);
  assert.ok(a.turns.filter((t) => !t.check).every((t) => Number.isInteger(t.choice))); assert.ok(a.turns.some((t) => t.checkPassed === true));
  for (const f of ['analysis.csv', 'people.csv', 'profile.csv', 'events.csv']) {
    const t = (await A('export/' + f)).text; if (f !== 'events.csv') assert.ok(t.includes(done.code), f);   // this test's session sent no events
    for (const w of ['example.test', 'Testfirst', 'Testlast', 'Example Test Organisation']) assert.ok(!t.includes(w), f + ' holds ' + w);
  }
  const csvA = await A(`answers?code=${done.code}&format=csv`); assert.ok(csvA.text.startsWith('item,value'));
  const log = store.auditLog(), me = SA.name;
  assert.ok(log.some((e) => e.who === me && e.what === 'viewed one session’s answers' && e.detail.startsWith(done.code)));
  assert.ok(log.some((e) => e.who === me && e.what === 'downloaded one session’s answers' && e.detail.includes('csv')));
  assert.ok(log.some((e) => e.who === me && e.what === 'exported' && e.detail.startsWith('analysis.csv') && e.at));
});
await test('raw data: while the lock is on, another role is refused main-study answers and the raw export (codebook still open), and the refusal is logged', async () => {
  RA = await asRA();
  for (const f of ['analysis.csv', 'people.csv', 'events.csv', 'exit.csv']) assert.equal((await A('export/' + f, null, RA)).status, 403, f);
  assert.equal((await A('export/codebook.csv', null, RA)).status, 200);
  assert.equal((await A('answers?code=' + done.code, null, RA)).status, 403);
  const L = await A('answers', null, RA); assert.ok(!L.sessions.some((x) => x.code === done.code)); assert.ok(L.hidden >= 1);
  assert.ok(store.auditLog().some((e) => e.who === 'ra' && e.what === 'refused: raw export (outcome lock)'));
});
await test('outcome lock: every summary by condition is hidden for every role, superadmin included; data-quality panels stay', async () => {
  for (const h of [SA, RA]) {
    const r = await A('pilot', null, h); assert.equal(r.locked, true);
    for (const k of ['freq', 'carry', 'viz', 'shelf', 'arms', 'risk']) assert.ok(!(k in r.report), k);
    for (const k of ['timing', 'agreement', 'checks', 'people']) assert.ok(k in r.report, k);
    assert.equal((await A('paths?study=2a', null, h)).locked, true);
    assert.equal((await A('paths/pair?study=2a&pair=1', null, h)).status, 403);
    assert.equal((await A('timing', null, h)).status, 200);
  }
});
await test('who is this: superadmin only, with a reason, logged by person number only', async () => {
  assert.equal((await A('answers/who', { code: done.code })).status, 400);
  const w = await A('answers/who', { code: done.code, reason: 'Payment query' }); assert.equal(w.email, 'full@example.test');
  const e = store.auditLog().find((x) => x.what.includes('who a session belongs to')); assert.ok(e.detail.includes('person ' + done.p.id) && !e.detail.includes('example.test'));
});

// ---- debrief, results ----
await test('the debrief email is not sent while collection is open; after closing it goes once, with no arm name', async () => {
  const before = sink.filter((m) => m.template === 'debrief').length;
  assert.equal((await A('debrief', {})).status, 409); assert.equal(sink.filter((m) => m.template === 'debrief').length, before);
  assert.equal((await A('collection/close', { confirm: 'no' })).status, 400);
  assert.equal((await A('collection/close', { confirm: 'CLOSE', reason: 'test' })).ok, true);
  const r = await A('debrief', {}); assert.ok(r.sent >= 1);
  const m = sink.filter((x) => x.template === 'debrief' && x.to === 'full@example.test'); assert.equal(m.length, 1);
  assert.ok(!/rewarded|unrewarded|\barm\b/i.test(m[0].text));
  assert.equal((await A('debrief', {})).sent, 0);   // never twice
});
await test('closing collection turns the lock off: other roles get the raw export, and summaries by condition return', async () => {
  assert.equal(mainLockOn(store), false);
  assert.ok((await A('export/analysis.csv', null, RA)).text.includes(done.code));
  const r = await A('pilot', null, RA); assert.equal(r.locked, false); assert.ok('arms' in r.report);
  assert.notEqual((await A('paths?study=2a', null, RA)).locked, true);
});
await test('results: the decision summary uses on-screen attributes only and leaves out checks', () => {
  const s = decisionSummary(DESIGN, done.plan, done.ch);
  assert.equal(s.turns, done.ch.filter((c) => !c.check).length); for (const k of ['tr', 'value', 'cost']) assert.ok(s[k].with <= s[k].of);
});

// ---- risk item ----
await test('risk item: exported as risk_general and risk_ms; blank when skipped or prefer not to say', () => {
  const S = store.allSessions(), rows = profileCsv(S).split('\r\n'), head = rows[0].split(','), row = rows.find((l) => l.startsWith(done.code)).split(',');
  assert.equal(row[head.indexOf('risk_general')], '7'); assert.equal(row[head.indexOf('risk_ms')], '4321');
  const other = rows.find((l) => !l.startsWith(done.code) && l && !l.startsWith('code')); if (other) assert.equal(other.split(',')[head.indexOf('risk_general')], '');
});

await test('pilot report: risk shown by stratum and arm, cells under five left out, prefer-not-to-say counted apart', () => {
  const mk = (st, arm, risk) => ({ code: 'X', study: '2a', phase: 'pilot', st, arm, ch: [], risk, agree: {}, pageMs: {} });
  const ppl = [...[3, 4, 5, 6, 7].map((r) => mk('B', 'rewarded', r)), mk('B', 'rewarded', 11), mk('C', 'unrewarded', 2)];
  const R = pilotReport(DESIGN, ppl).risk;
  assert.equal(R['B|rewarded'].median, 5); assert.equal(R['B|rewarded'].declined, 1); assert.equal(R['B|rewarded'].counts.reduce((a, x) => a + x, 0), 5);
  assert.equal(R['C|unrewarded'].counts, null);
});

// ---- settings and mail ----
await test('npm run check refuses email sign-in with no mail transport', () => {
  assert.throws(() => settingsGuard({ auth: 'otp', identity: { retentionDate: '2028-12-31' } }), /mail.transport/);
  assert.ok(settingsGuard({ auth: 'otp', mail: { transport: 'ses' }, identity: { retentionDate: '2028-12-31' } }));
  assert.throws(() => makeMailer({ transport: 'ses' }), /PHASE2_SES_REGION/);
});
await test('SES requests are signed (AWS Signature Version 4) and carry no key in the body', () => {
  const h = signV4({ host: 'email.af-south-1.amazonaws.com', path: '/v2/email/outbound-emails', body: '{}', region: 'af-south-1', service: 'ses', creds: { id: 'AKIDEXAMPLE', secret: 'test-secret-not-real' }, now: new Date(Date.UTC(2027, 0, 1)) });
  assert.match(h.authorization, /^AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE\/20270101\/af-south-1\/ses\/aws4_request, SignedHeaders=content-type;host;x-amz-date, Signature=[0-9a-f]{64}$/);
});

// ---- destroy-link ----
await test('destroy-link removes every join and personal field and leaves study.db intact', () => {
  const before = store.allSessions().map((s) => [s.id, s.code, s.status, JSON.stringify(s.state)]);
  const r = identity.destroyLinks(); assert.ok(r.links >= 1 && r.people >= 1);
  assert.equal(identity.linkOf(done.p.id), null); const p = identity.byId(done.p.id);
  assert.equal(p.email, 'deleted-' + p.id); assert.equal(p.first_name, ''); assert.equal(p.organisation, '');
  assert.deepEqual(store.allSessions().map((s) => [s.id, s.code, s.status, JSON.stringify(s.state)]), before);
});
console.log('\n' + n + ' identity tests passed'); process.exit(0);
