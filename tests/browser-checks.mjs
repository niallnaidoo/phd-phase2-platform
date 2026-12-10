// Browser checks for the live study (npm run check). A headless browser takes a whole Study 2a session as a participant,
// against a test server with a throw-away data folder, then checks the phone size, the console and the reviewer page.
// Every name, password and bank number is a made-up test value.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { writeFileSync, mkdirSync } from 'node:fs';
import { openBrowser } from '../tools/browser.mjs';
import { makeServer } from '../server/server.mjs';
import { openStore } from '../server/store.mjs';
import { RANK_ITEMS } from '../engine/content.js';
import { pickCases } from '../engine/exit.js';
import { DESIGN as SERVER_DESIGN } from '../server/study-api.mjs';
const M_RANK = RANK_ITEMS();

const dir = mkdtempSync(join(tmpdir(), 'p2check-'));
const store = openStore({ dir });
const srv = makeServer({ store, reviewer: true, rateLimit: false });
const U = await new Promise((r) => srv.listen(0, '127.0.0.1', () => r('http://127.0.0.1:' + srv.address().port)));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const B = await openBrowser(1280, 800);
await B.cmd('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
await B.cmd('Network.enable');
let n = 0; const results = [];
const check = (name, ok, note = '') => { n++; results.push([name, ok, note]); console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${note ? '  ' + note : ''}`); };
const E = (x) => B.evaluate(x);
// SHOTS=<folder> saves a picture of key screens there.
const shot = async (name) => { if (!process.env.SHOTS) return; mkdirSync(process.env.SHOTS, { recursive: true }); writeFileSync(join(process.env.SHOTS, name + '.png'), await B.shot()); };
const shotOnce = new Set();

// One step on whatever screen is showing. Returns what it did. window.__want holds the option to try per question.
const ACT = `(() => {
  const $ = (s) => document.querySelector(s), $$ = (s) => [...document.querySelectorAll(s)];
  const h1 = ($('#screen h1') || $('h1'))?.textContent.trim() || '', alert = $('.msg[role=alert]')?.textContent || '';
  const tools = () => $$('[data-do=rate],[data-do=prefer]').length;
  if ($('[data-do=reflectdone]')) { const post = tools(), nx = $$('[data-do=nextpick]').length; $('[data-do=reflectdone]').click(); return { did: 'reflect', h1, post, nx }; }
  const pick = $('input[data-change=pick]:not(:disabled)');
  if (pick && $('#confirm[data-do=confirm]')) { const pre = tools(); pick.click(); $('#confirm').click(); return { did: 'choice', h1, pre }; }
  if ($('[data-do=rankadd]')) { $('[data-do=rankadd]').click(); return { did: 'rank', h1 }; }
  if ($('[data-do=exweak]:not(:disabled)')) { $('[data-do=exweak]').click(); return { did: 'exit', h1 }; }
  const exOpen = $$('.exq').find((f) => f.querySelector('[data-do=exdec]') && !f.querySelector('[aria-pressed=true]'));
  if (exOpen) { exOpen.querySelector('[data-do=exdec]').click(); return { did: 'exit', h1 }; }
  if ($('#payform')) { const v = { holder: 'Test Person', bank: 'Capitec', branch: '470010', account: '9999000011', type: 'Savings' };
    for (const [k, x] of Object.entries(v)) { const el = $('#pf-' + k); if (el) el.value = x; } $('[data-do=paydetails]').click(); return { did: 'payment', h1 }; }
  if ($('[data-do=unseal]')) { $('[data-do=unseal]').click(); return { did: 'unseal', h1 }; }
  const W = (window.__want ||= {}), groups = {};
  $$('#screen input[type=radio]').forEach((i) => (groups[i.name] ||= []).push(i));
  for (const [name, list] of Object.entries(groups)) if (!list.some((i) => i.checked)) {
    // agreement questions: pick the answer that matches the agreement line above
    const fs = /^ag\\d+_/.test(name) && list[0].closest('.agline'), want0 = fs ? $('.agt[data-k="' + fs.id.slice(3) + '"]')?.dataset.want : null;
    const match = want0 != null ? +want0 : -1;
    const want = match >= 0 ? match : W[name] ?? ({ adult: 0, role: 1, p1: 1 }[name] ?? 0); list[want % list.length].click(); }
  $$('#screen input[type=checkbox][name=agree]').forEach((i) => { if (!i.checked) i.click(); });
  $$('#screen textarea, #screen input[data-line]').forEach((t) => { if (!t.value) t.value = 'Test answer.'; });
  const next = $('[data-do=next]'); if (next) { next.click(); return { did: 'next', h1, alert }; }
  return { did: 'none', h1, alert };
})()`;
// Accessibility basics on a form screen: every control has a name, images have alt text, one main heading.
const A11Y = `(() => { const bad = [];
  document.querySelectorAll('#screen input, #screen select, #screen textarea').forEach((i) => { if (i.type === 'hidden') return; if (!(i.labels?.length || i.getAttribute('aria-label') || i.closest('label') || i.closest('fieldset')?.querySelector('legend'))) bad.push('no label: ' + (i.name || i.id)); });
  document.querySelectorAll('img').forEach((i) => { if (!i.hasAttribute('alt')) bad.push('image without alt'); });
  if (document.querySelectorAll('#screen h1').length !== 1) bad.push(document.querySelectorAll('#screen h1').length + ' main headings');
  document.querySelectorAll('button').forEach((b) => { if (!b.textContent.trim() && !b.getAttribute('aria-label')) bad.push('button without a name'); });
  return bad; })()`;

// ---- a whole session on a laptop ----
const [inv] = store.createInvites({ study: '2a', label: 'browser check' });
await B.go(`${U}/?t=${inv.token}`); await sleep(400);
check('participant page: no reviewer bar, console or simulated data', await E(`!document.querySelector('.rev') && !document.querySelector('#nav') && typeof M.renderConsole === 'undefined' && !M.DESIGN.profiles.some((p) => 'rating' in p)`));
const a11y = new Set(); const heads = []; let win = 0, randAt = [], panelAt = [], liveArm = '', resumed = null, offline = null, steps = 0, last = '', same = 0, choices = 0, preTools = 0, reflects = 0, noNext = 0, rankAt = null;
while (steps++ < 400) {
  // accessibility basics, once per form screen, on the screen as it stands before acting
  const here = await E(`({ h1: document.querySelector('#screen h1')?.textContent.trim() || '', task: !!document.querySelector('#task') })`);
  if (!here.task && here.h1 && !a11y.has(here.h1)) { a11y.add(here.h1); for (const i of await E(A11Y)) check(`accessibility on "${here.h1}"`, false, i); }
  for (const [k, test] of [['welcome', here.h1 === 'Welcome'], ['task', here.task], ['payment', /payment/.test(here.h1)], ['earnings', /^Your earnings|^Your performance review/.test(here.h1)], ['agreement', /^Your agreement/.test(here.h1)], ['roundend', /Round \d+ of \d+ done/.test(here.h1)]]) if (test && !shotOnce.has(k)) { shotOnce.add(k); await shot(k); }
  // Part A (A6, A8): from signing the first agreement to the performance review, no pay amount and no coins on any screen;
  // in the unrewarded arm, no expert panel text or locked markup either. Rates appear on the agreement page only when tapped.
  if (/^Your agreement/.test(here.h1)) win = 1; if (/^Your performance review|^Working out/.test(here.h1)) win = 2;
  if (win === 1) {
    const sc = await E(`(() => { const s = document.querySelector('#screen'); return s ? { t: s.textContent, coins: !!s.querySelector('.coins,#earn,#bank,.flycoin'), lk: !!s.querySelector('.chip.lk,.agline .lk,[data-k=hsv]'), arm: JSON.parse(localStorage.getItem('p2.session') || '{}').plan?.arm || '' } : null; })()`);
    if (sc) { liveArm = sc.arm || liveArm;
      if (/R\s?\d[\d ]*\.\d\d(?![\dmk])/.test(sc.t) || sc.coins) randAt.push(here.h1 || (here.task ? 'choice screen' : '?'));
      if (/panel/i.test(sc.t) || sc.lk) panelAt.push(here.h1 || (here.task ? 'choice screen' : '?')); }
  }
  const r = await E(ACT); await sleep(r.did === 'choice' ? 450 : 250);
  if (r.did === 'choice') { choices++; preTools += r.pre; }
  if (here.h1 && heads.at(-1) !== here.h1) heads.push(here.h1);
  if (r.did === 'exit' && !shotOnce.has('exitcase')) { shotOnce.add('exitcase'); await shot('exit-case'); }
  if (r.did === 'reflect') { reflects++; if (!r.nx) noNext++; }
  if (r.did === 'rank' && rankAt == null) { rankAt = choices; await shot('ranking'); }
  const after = await E(`({ h1: (document.querySelector('#screen h1') || document.querySelector('h1'))?.textContent.trim() || '', alert: document.querySelector('.msg[role=alert]')?.textContent || '' })`);
  if (/Not quite/.test(after.alert)) await E(`(() => { const W = (window.__want ||= {}); document.querySelectorAll('#screen input[type=radio]').forEach((i) => { W[i.name] = (W[i.name] ?? ({ p1: 1 }[i.name] ?? 0)) + (i.checked ? 1 : 0); i.checked = false; }); })()`);
  if (/watch at least/.test(after.alert)) await sleep(2000);
  if (/^Working out/.test(after.h1)) await sleep(1000);
  // Resume: at the start of round 2, wipe this browser's copy and reload. The server must bring the person back to the same place.
  if (!resumed && /^Round 2 of|^Your agreement, round 2 of/.test(after.h1)) {
    await E('localStorage.clear()'); await B.go(`${U}/?t=${inv.token}`); await sleep(600);
    const h = await E(`document.querySelector('#screen h1')?.textContent.trim()`);
    resumed = h; check('close and reopen on a cleared browser: back at the same step, from the server', h === after.h1, h);
  }
  // Offline: lose the connection mid-round, make a choice, see the calm bar, come back, and the choice reaches the server.
  if (resumed && !offline && (await E(`!!document.querySelector('#confirm[data-do=confirm]')`))) {   // the first choice after the resume, in round 2
    offline = true;
    await B.cmd('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    await E(ACT); choices++; await sleep(7000);
    const bar = await E(`(() => { const b = document.querySelector('#netbar'); return b && !b.hidden ? b.textContent : ''; })()`);
    await shot('offline');
    check('offline: a calm message shows and the person can carry on', /No connection/.test(bar), bar.slice(0, 40));
    await B.cmd('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    let saved = false; for (let i = 0; i < 40 && !saved; i++) { await sleep(500); saved = await E(`(() => { const b = document.querySelector('#netbar'); return !b || b.hidden; })()`); }
    const page = await E(`(() => { try { return JSON.parse(localStorage.getItem('p2live.session')).choices.length; } catch { return -1; } })()`);
    check('back online: the bar goes and every choice is on the server', saved && store.sessionByToken(inv.token).state.choices.length === page, `${store.sessionByToken(inv.token).state.choices.length} on the server, ${page} in the page`);
  }
  if (after.h1 === 'Thank you') break;
  if (after.h1 === last && r.did === 'none') { if (++same > 30) break; } else same = 0; last = after.h1;
}
const S = store.sessionByToken(inv.token);
check('the session finished on the server, with every turn', S.status === 'finished' && S.state.choices.length === 51, `${S.state.choices.length} turns, ${steps} steps`);
check('no rating or tick control before Lock in, on any turn', preTools === 0, `${choices} choices`);
check('the after-choice card with next steps on every paid turn', reflects > 0 && noNext === 0, `${reflects} cards, ${noNext} without next steps`);
check('the ranking page comes after the last paid choice', rankAt != null && rankAt === choices && S.state.choices.length === 51, `after choice ${rankAt} of ${choices} (2 practice + ${S.state.choices.length} paid), none after it`);
{ const rk = S.state.answers?.rank || [], want = M_RANK; check('the server holds a complete ranking', rk.length === want.length && want.every((x) => rk.includes(x)), rk.join(' ')); }
{ const at = (re) => heads.findIndex((h) => re.test(h)), rec = at(/^Score three pieces/), rk = at(/^What mattered most/), ex = at(/^Looking back/), c1 = at(/^Technology 1 of/), earn = at(/^Your earnings|^Your performance review|^Working out/);
  check('exit module: after the recovery task and the ranking, before earnings', rec >= 0 && rk > rec && ex > rk && c1 > ex && earn > c1, `recovery ${rec}, ranking ${rk}, exit ${ex}, case 1 ${c1}, earnings ${earn}`); }
{ const E2 = S.state.exit || {}; check('exit module: the server kept its own picks, and every case was answered', JSON.stringify(E2.picks) === JSON.stringify(pickCases(SERVER_DESIGN, '2a', S.state.choices)) && E2.picks.cases.length === 3 && E2.picks.cases.every((c) => E2.ans?.[c.slot]?.base && Object.keys(E2.ans[c.slot].sc || {}).length === 2) && S.state.answers.vizpref != null, `${E2.picks?.cases?.map((c) => c.slot + ':' + c.id).join(' ')}`); }
check('the debrief shows the code the server holds', await E(`document.body.textContent.includes(${JSON.stringify(S.code)})`), S.code);
check('pay on the server matches the plan arm and stratum', S.pay?.total === S.owed && S.stratum === 'B' && S.idx === 0, `R${(S.owed / 100).toFixed(2)}, ${S.state.plan.arm}`);
check('payment details went to the separate store only', store.getPayment(S.code)?.account === '9999000011' && !JSON.stringify(S.state).includes('9999000011'));
check('no payment details left in the browser', !(await E(`JSON.stringify(localStorage)`)).includes('9999000011'));
check('no script errors on the participant page', B.errors.length === 0, B.errors.slice(0, 2).join(' | '));
check('offline check ran', offline === true);
liveArm = S.state.plan.arm;
check('A8: no pay amount or coins on any screen between signing the agreement and the review', win === 2 && !randAt.length, randAt.length ? [...new Set(randAt)].slice(0, 3).join(' | ') : `${liveArm} arm, every screen looked at`);
check('A8: unrewarded arm: no expert panel text or locked markup from the agreement to the review', liveArm !== 'unrewarded' || !panelAt.length, liveArm === 'unrewarded' ? (panelAt.length ? [...new Set(panelAt)].slice(0, 3).join(' | ') : 'none found') : `live session was ${liveArm}; covered by the unit test`);
check('accessibility basics on every form screen', [...results].filter(([nm, ok]) => nm.startsWith('accessibility on') && !ok).length === 0, `${a11y.size} screens looked at`);

// ---- phone size ----
const [inv2] = store.createInvites({ study: '2a' });
await B.size(390, 844); await B.go(`${U}/?t=${inv2.token}`); await sleep(400);
await shot('phone-welcome');
check('phone: the welcome page says a laptop is needed for the rounds, before consent', await E(`/too small for the choice rounds/.test(document.body.textContent)`));
check('phone: no sideways scrolling on the welcome page', await E('document.documentElement.scrollWidth <= innerWidth + 1'), await E('document.documentElement.scrollWidth + " wide"'));
await E(ACT); await sleep(300);
check('phone: consent fits the screen', await E('document.documentElement.scrollWidth <= innerWidth + 1 && /Information and consent/.test(document.body.textContent)'));
await B.size(1280, 800);

// ---- links that do not work ----
await B.go(`${U}/`); await sleep(300);
check('no link: asked to use the invitation link', await E(`/Please use your invitation link/.test(document.body.textContent)`));
await B.go(`${U}/?t=${'x'.repeat(32)}`); await sleep(300);
check('a wrong link is explained', await E(`/This link does not work/.test(document.body.textContent)`));

// ---- console ----
store.addUser('check-researcher', 'researcher', 'check-password-123');
await B.go(`${U}/console`); await sleep(300);
await E(`document.querySelector('#lg-name').value = 'check-researcher'; document.querySelector('#lg-pass').value = 'check-password-123'; document.querySelector('[data-do=login]').click();`); await sleep(800);
await shot('console');
check('console: sign in and see places by group', await E(`/Places by group/.test(document.body.textContent) && /Signed in as check-researcher/.test(document.body.textContent)`));
await E(`document.querySelector('[data-do=tab][data-arg=export]').click()`); await sleep(400);
check('console: exports listed', await E(`!!document.querySelector('a[href="/api/admin/export/codebook.csv"]') && /analysis\\.csv/.test(document.querySelector('#tabbody').textContent)`));
// Outcome lock (11 Dec, Part G): while main collection is open, only a superadmin downloads the raw export; the
// researcher is refused and the console greys the links. Closing collection opens it to the research team.
const lockedStatus = await B.evaluate(`fetch('/api/admin/export/analysis.csv').then((r) => r.status)`);
check('console: while main collection is open the researcher is refused the raw export', lockedStatus === 403 && await E(`!document.querySelector('a[href="/api/admin/export/analysis.csv"]') && !!document.querySelector('a[href="/api/admin/export/codebook.csv"]')`));
store.setFlag('collection_closed', '1', 'check');
const page = await B.evaluate(`fetch('/api/admin/export/analysis.csv').then((r) => r.text())`);
check('console: once collection is closed the analysis file holds the finished session', page.includes(S.code) && !page.includes('9999000011'));
store.setFlag('collection_closed', '0', 'check');

// ---- reviewer page still works ----
B.errors.length = 0; await B.go(`${U}/review#study`); await sleep(800);
check('reviewer page: grey bar present and no script errors', await E(`!!document.querySelector('.rev')`) && B.errors.length === 0, B.errors.slice(0, 1).join(''));

// ---- reviewer page: ratings one turn in four, and the ranking page ----
{
  const set = (id, v) => E(`{const e=document.querySelector('${id}');e.value='${v}';e.dispatchEvent(new Event('change',{bubbles:true}))}`);
  const go = `(document.querySelector('[data-do=reflectdone]')||document.querySelector('[data-do=next]')||document.querySelector('.main[data-do]'))?.click()`;
  const lock = async () => { await E(`document.querySelector('input[data-change=pick]').click()`); await sleep(150); await E(`document.querySelector('#confirm').click()`); for (let w = 0; w < 40 && !(await E(`!!document.querySelector('[data-do=reflectdone]')`)); w++) await sleep(150); };
  await E('localStorage.clear()'); await B.go(`${U}/review#study`); await sleep(800);
  await set('#rv-study', '2a'); await sleep(300); await set('#rv-jump', 'screening'); await sleep(300);
  await E(ACT); await sleep(400);
  const jumps = await E(`[...document.querySelectorAll('#rv-jump option')].map((o) => o.value)`), lastTask = Math.max(...jumps.map((v, i) => (v.startsWith('task:') ? i : -1)));
  check('reviewer: the ranking step comes after the last choice task', jumps.indexOf('rank') > lastTask, `${jumps.indexOf('rank')} after ${lastTask}`);
  await set('#rv-rate', 'quarter'); await sleep(300); await set('#rv-jump', 'task:0:0'); await sleep(800);
  for (let i = 0; i < 10 && !(await E(`!!document.querySelector('input[data-change=pick]')`)); i++) { await E(`document.querySelector('[data-do=fill]')?.click()`); await sleep(200); await E(go); await sleep(500); }
  const seen = [], bad = []; let pre = 0;
  for (let k = 0; k < 60 && seen.length < 16; k++) {
    if (await E(`!!document.querySelector('input[data-change=pick]:not(:disabled)')`)) {
      pre += await E(`document.querySelectorAll('[data-do=rate],[data-do=prefer]').length`);
      await lock();
      const c = await E(`JSON.parse(localStorage.getItem('p2.session')).choices.at(-1)`);
      const tools = await E(`document.querySelectorAll('[data-do=rate],[data-do=prefer]').length`), nx = await E(`document.querySelectorAll('[data-do=nextpick]').length`), card = await E(`!!document.querySelector('[data-do=reflectdone]')`);
      if (c && !c.check && c.b === 0) {
        seen.push(c.t + 1);
        if ((tools > 0) !== ((c.t + 1) % 4 === 0)) bad.push(`turn ${c.t + 1}: ${tools} controls`);
        if (card && !nx) bad.push(`turn ${c.t + 1}: no next steps`);
        const det = await E(`document.querySelectorAll('[data-do=nexttarget],[data-do=nextgets]').length`);
        if ((det > 0) !== ((c.t + 1) % 4 === 0)) bad.push(`turn ${c.t + 1}: ${det} detail controls`);
        if (c.t === 7) await shot('quarter-turn8');
        if (c.t === 5) await shot('quarter-turn6');
      }
      if (c && c.b !== 0) break;
    }
    await E(go); await sleep(400);
  }
  check('reviewer, 1 turn in 4: ratings, ticks, target level and gets-there after Lock in on turns 4, 8, 12, 16 only; next steps every turn', seen.length >= 12 && !bad.length, `turns ${seen.join(',')}${bad.length ? '; ' + bad.slice(0, 3).join('; ') : ''}`);
  check('reviewer, 1 turn in 4: no rating or tick control before Lock in', pre === 0);
  await set('#rv-rate', 'every'); await sleep(300); await set('#rv-jump', 'task:1:0'); await sleep(800);
  for (let i = 0; i < 10 && !(await E(`!!document.querySelector('input[data-change=pick]:not(:disabled)')`)); i++) { await E(`document.querySelector('[data-do=fill]')?.click()`); await sleep(200); await E(go); await sleep(500); }
  const ePre = await E(`document.querySelectorAll('[data-do=rate],[data-do=prefer]').length`);
  await lock();
  const ePost = await E(`document.querySelectorAll('[data-do=rate],[data-do=prefer]').length`);
  check('reviewer, every turn: no controls before Lock in, controls after', ePre === 0 && ePost > 0, `${ePre} before, ${ePost} after`);
  // A8: Lock in on the left, then on the right: the same stamp, the same fade, the same movement and timing, both during
  // the movement and in the end state left on the card. Recorded with the sides swapped so the two can be compared.
  {
    await B.cmd('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] }).catch(() => {});
    await E(`Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); window.__an = []; window.__A0 ||= Element.prototype.animate; Element.prototype.animate = function (k, o) { window.__an.push({ c: this.className, d: o?.duration, e: o?.easing, n: k.length }); return window.__A0.call(this, k, o); }`);
    const snap = (s) => E(`(() => { const w = document.querySelector('.head[data-col="${s}"]'), l = document.querySelector('.head[data-col="${1 - s}"]'), st = (e, q) => { const x = e?.querySelector(q); return x ? getComputedStyle(x).opacity + '/' + getComputedStyle(x).display + '/' + x.textContent.trim() : '-'; };
      const cls = (n) => [...document.querySelectorAll('[data-col="' + n + '"]')].map((e) => (e.classList.contains('won') ? 'W' : '') + (e.classList.contains('lost') ? 'L' : '')).join('');
      return { won: cls(${s}), lost: cls(${1 - s}), headOp: [getComputedStyle(w).opacity, getComputedStyle(l).opacity], stamp: st(w, '.stamp'), stampOther: st(l, '.stamp'), nt: st(l, '.nottaken'), ntW: st(w, '.nottaken') }; })()`);
    const side = async (s) => {
      for (let i = 0; i < 12 && !(await E(`!!document.querySelector('input[data-change=pick]:not(:disabled)')`)); i++) { await E(go); await sleep(400); }
      await E(`window.__an.length = 0; document.querySelectorAll('input[data-change=pick]')[${s}].click()`); await sleep(150);
      await E(`document.querySelector('#confirm').click()`); await sleep(120); const mid = await snap(s);
      await sleep(1600); const end = await snap(s), slots = await E(`document.querySelectorAll('#shelf .slot.f').length`), an = await E(`window.__an`);
      return JSON.stringify({ mid: { won: mid.won, lost: mid.lost }, end, slotFilled: slots > 0, an });
    };
    const L = await side(0); await E(go); await sleep(500); const R = await side(1), l = JSON.parse(L);
    check('A8: Lock in on the left and on the right: identical stamp, fade and movement', L === R && /W/.test(l.mid.won) && /L/.test(l.mid.lost) && l.end.stamp.startsWith('1/') && /block/.test(l.end.nt) && l.slotFilled, L === R ? `stamp ${l.end.stamp}; other ${l.end.nt}; ${l.an.map((a) => `${a.c} ${a.d}ms`).join(', ') || 'no animation (reduced motion), end state only'}` : `left ${L} | right ${R}`);
    await E(`Element.prototype.animate = window.__A0`);
    await B.cmd('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  }
  // Case wording (6 Dec): at the smallest allowed screen, scored and text turns line up row by row and no text is cut off,
  // before Lock in and on the after-choice card with every item showing.
  {
    const FIT = `(() => { const bad = []; document.querySelectorAll('#task .val > *, #task .crit > span, #task .chipb, #task .who, #task .nxh, .strip .chip, #task .ev dd').forEach((e) => { if (e.clientWidth && (e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1)) bad.push((e.className || e.tagName) + ': ' + e.textContent.trim().slice(0, 30)); });
      const rows = {}; document.querySelectorAll('#task .board > .crit, #task .board > .cell').forEach((e) => { (rows[e.style.gridRow] ||= []).push([Math.round(e.getBoundingClientRect().top), Math.round(e.getBoundingClientRect().bottom)]); });
      for (const [r, t] of Object.entries(rows)) if (Math.max(...t.map((x) => x[0])) - Math.min(...t.map((x) => x[0])) > 1 || Math.max(...t.map((x) => x[1])) - Math.min(...t.map((x) => x[1])) > 1) bad.push('row ' + r + ' out of line'); return bad; })()`;
    await B.size(1100, 760); const seenP = new Set(), bad = [];
    await set('#rv-jump', 'task:2:0'); await sleep(700);
    for (let k = 0; k < 40 && seenP.size < 3; k++) {
      if (await E(`!!document.querySelector('input[data-change=pick]:not(:disabled)')`)) {
        const pres = await E(`JSON.parse(localStorage.getItem('p2.session')) && (document.querySelector('.readbtn[data-do=panel]:not([data-arg=next])') ? 'narrative' : 'scored')`);
        if (pres === 'narrative') { await E(`document.querySelector('.readbtn[data-do=panel]:not([data-arg=next])')?.click()`); await sleep(300); }
        if (!seenP.has(pres)) { seenP.add(pres); for (const x of await E(FIT)) bad.push(pres + ': ' + x); await shot('min-' + pres); }
        await lock();
        if (!seenP.has('card') && await E(`!!document.querySelector('[data-do=nexttarget]')`)) { seenP.add('card'); for (const x of await E(FIT)) bad.push('card: ' + x); await shot('min-card'); }
      }
      await E(go); await sleep(350);
    }
    check('wording: at 1100 wide, scored and text turns line up and no text is cut off (card included)', seenP.size === 3 && !bad.length, bad.length ? bad.slice(0, 4).join(' | ') : [...seenP].join(', '));
    await B.size(1280, 800);
  }
  // the ranking page: incomplete is refused, a full ranking goes through, order can be changed
  await set('#rv-jump', 'rank'); await sleep(600);
  const title = await E(`document.querySelector('#screen h1')?.textContent`);
  await E(`document.querySelector('[data-do=next]').click()`); await sleep(300);
  const refused = (await E(`document.querySelector('#screen h1')?.textContent`)) === title && (await E(`!!document.querySelector('.msg[role=alert]')`));
  const shown = await E(`[...document.querySelectorAll('[data-do=rankadd]')].map((b) => b.dataset.arg)`);
  for (let i = 0; i < shown.length; i++) { await E(`document.querySelector('[data-do=rankadd]').click()`); await sleep(120); }
  await E(`document.querySelector('[data-do=rankmove][data-arg="${shown[1]}|-1"]')?.click()`); await sleep(150);   // second item up
  for (const i of await E(A11Y)) check('accessibility on the ranking page', false, i);
  await shot('ranking-done');
  const st = await E(`JSON.parse(localStorage.getItem('p2.session'))`);
  check('ranking page: every item ranked, starting order shuffled and logged, a move works', st.answers.rank?.length === M_RANK.length && st.rankShown?.length === M_RANK.length && st.answers.rank[0] === shown[1], `${(st.answers.rank || []).join(' ')} | shown ${shown.join(' ')}`);
  await E(`document.querySelector('[data-do=next]').click()`); await sleep(400);
  check('ranking page: an incomplete ranking is refused, a complete one goes on', refused && (await E(`document.querySelector('#screen h1')?.textContent`)) !== title, title);
}

// ---- reviewer page: the exit module by keyboard alone, and pay that does not move ----
{
  const set = (id, v) => E(`{const e=document.querySelector('${id}');e.value='${v}';e.dispatchEvent(new Event('change',{bubbles:true}))}`);
  const key = async (k, code, vk, text) => { await B.cmd('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, windowsVirtualKeyCode: vk, text }); await B.cmd('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: vk }); await sleep(250); };
  const enter = () => key('Enter', 'Enter', 13, '\r'), space = () => key(' ', 'Space', 32, ' ');
  const h1 = () => E(`document.querySelector('#screen h1')?.textContent.trim()`);
  await E('localStorage.clear()'); await B.go(`${U}/review#study`); await sleep(800);
  await set('#rv-study', '2a'); await sleep(300);
  await set('#rv-jump', 'exit'); await sleep(500);
  const intro = await E(`document.body.textContent.includes('These questions do not affect your reward.')`);
  await E(`document.querySelector('[data-do=next]').focus()`); await enter();
  const first = await h1();
  // the reading question: focus its first answer, then Enter all the way; the page moves the focus to each next question
  await E(`document.querySelector('[data-do=exweak]').focus()`);
  for (let i = 0; i < 4; i++) await enter();   // weakest, baseline, scenario 1, scenario 2
  const focused = await E(`document.activeElement?.dataset.do || ''`);
  await enter();   // Continue
  const second = await h1();
  const st = await E(`JSON.parse(localStorage.getItem('p2.session'))`), A = st.exit?.ans?.A || {};
  check('exit module by keyboard: reading, baseline and both scenarios answered with Enter alone, then on to the next case', intro && /^Technology 1 of 3/.test(first) && A.weakest && A.ms > 0 && A.base === 'forward' && Object.values(A.sc || {}).length === 2 && focused === 'next' && /^Technology 2 of 3/.test(second), `${first} -> ${second}; ${JSON.stringify(A)}`);
  check('exit module: no feedback on whether an answer was right', !(await E(`/\\b(correct|incorrect|wrong)\\b/i.test(document.querySelector('#screen').textContent)`)));
  await set('#rv-jump', 'exitpref'); await sleep(500);
  for (const i of await E(A11Y)) check('accessibility on the preference page', false, i);
  await E(`document.querySelector('input[name=vizpref]').focus()`); await space();
  await E(`document.querySelector('#f-vizwhy').focus()`); await B.cmd('Input.insertText', { text: 'Easy to compare.' }); await sleep(200);
  await E(`document.querySelector('[data-do=next]').focus()`); await enter();
  const after = await h1(), st2 = await E(`JSON.parse(localStorage.getItem('p2.session'))`);
  check('preference page by keyboard: Space to choose, type why, Enter to go on', st2.answers.vizpref === 0 && st2.answers.vizwhy === 'Easy to compare.' && after !== 'Three ways to draw the scores', `${after}; ${st2.exit?.order?.join(' ')}`);
  // change every exit answer: the pay figure stays the same
  await set('#rv-jump', 'earnings'); await sleep(900);
  const pay0 = await E(`document.querySelector('#earn')?.dataset.to`);
  await set('#rv-jump', 'exitcase:1'); await sleep(500);
  for (let i = 0; i < 3; i++) { await E(`[...document.querySelectorAll('[data-do=exdec]')].find((b) => /^Stop/.test(b.textContent.trim()) && b.getAttribute('aria-pressed') !== 'true')?.click()`); await sleep(250); }
  const stopped = await E(`document.querySelectorAll('[data-do=exdec][aria-pressed=true]').length`);
  await set('#rv-jump', 'earnings'); await sleep(900);
  const pay1 = await E(`document.querySelector('#earn')?.dataset.to`);
  check('changing exit answers changes no pay figure', pay0 && pay0 === pay1 && stopped === 3, `${stopped} answers changed to stop; R${(pay0 / 100).toFixed(2)} before, R${(pay1 / 100).toFixed(2)} after`);
}

await B.close(); srv.close(); store.close(); rmSync(dir, { recursive: true, force: true });
const failed = results.filter(([, ok]) => !ok).length;
console.log(`\n${n - failed} of ${n} browser checks passed`);
process.exit(failed ? 1 : 0);
