import assert from 'node:assert/strict';
import { buildDesign, validateDesign, budgetReport, budgetLevel, BUDGET_SCOPE, vector } from '../engine/design.js';
import { STUDIES, SEED, PAY, DIMS, REWARD, QUOTA, SET } from '../engine/config.js';
import { assign, armAndOrder, yokeSize, ratingFreq, ratingTurn, splitActive, vizForm, vizActive } from '../engine/assign.js';
import { participantGuard } from '../tools/guard.mjs';
import { analysisTable } from '../engine/export.js';
import { RANK_ITEMS } from '../engine/content.js';
import { pickCases, weakestOf, caseCount } from '../engine/exit.js';
import { exitPerson, exitTable, exitPersonRow, exitPersonCols, exitSummary, EXIT_COLS, EXIT_CODEBOOK } from '../engine/exit-data.js';
import { payout, blockBases, taskTerms, sumTerms, ratingCentre } from '../engine/reward.js';
import { NARR, FACTS, NEXT, nextStep, checkEvidence, setEvidence, KIND_INFO, PROFILE, profileFor, profileRow, OFFICE_KEYS } from '../engine/content.js';
import { CATEGORIES } from '../engine/design.js';
import { rareFlags, CODEBOOK } from '../engine/export.js';
import { readFileSync } from 'node:fs';
import { simulate, WORLDS, hsv, fitLogit, wtp, trWtp } from '../engine/sim.js';
import { makeRng } from '../engine/rng.js';
import { bankView } from '../engine/bank.js';
import { dwell } from '../engine/dwell.js';
import { makeQuota } from '../engine/quota.js';
import { calibrate } from '../tools/calibrate.mjs';
import { choicePath, pathTable, roundTable, pathSummary, PATH_KEYS, STEP_FOR, MIN_GROUP, PATH_CODEBOOK, pairTurns, pairSummary, referenceRange, followByWeight } from '../engine/paths.js';
const d = buildDesign(SEED); let n = 0;
// the settings file read on its own, so the second pay script shares no code with the engine
const RAW = JSON.parse(readFileSync(new URL('../settings.json', import.meta.url), 'utf8'));
const CAL = await calibrate();
const test = (name, f) => { const r = f(); n++; console.log('pass  ' + name + (r ? '  ' + r : '')); };

test('1 arm balance, 10 000 people, every stratum, every moment', () => { const S2 = STUDIES['2a']; if (S2.arms.length < 2) return 'one arm only (hsvArm off)'; let worst = 0; for (const st of S2.strata) { let k = 0; for (let i = 0; i < 3334; i++) { k += armAndOrder(SEED, STUDIES['2a'], st, i).arm === 'rewarded' ? 1 : -1; worst = Math.max(worst, Math.abs(k)); } } assert(worst <= 1); return 'largest gap ' + worst; });
test('2 block orders equal in each stratum and arm', () => { const S2 = STUDIES['2a'], fact = (k) => k < 2 ? 1 : k * fact(k - 1), cells = fact(S2.weights.length) * S2.arms.length; for (const st of S2.strata) { const c = {}; for (let i = 0; i < cells * 25; i++) { const a = armAndOrder(SEED, STUDIES['2a'], st, i); const k = a.arm + a.order; c[k] = (c[k] || 0) + 1; } assert.equal(Object.keys(c).length, cells); assert(Object.values(c).every((v) => v === 25)); } return cells + ' arm-and-order cells, 25 people each'; });
test('3 cell counts', () => { for (const s of Object.values(STUDIES)) for (let i = 0; i < 500; i++) { const p = assign(SEED, s, s.strata[0], i, d); const c = {}; const seen = new Set(); for (const b of p.blocks) for (const t of b.tasks) if (!t.check) { const k = b.weight + t.presentation; c[k] = (c[k] || 0) + 1; assert(!seen.has(t.row)); seen.add(t.row); } const two = RAW.textTurns !== false; assert.equal(Object.keys(c).length, s.weights.length * (two ? 2 : 1)); assert(Object.values(c).every((v) => v === s.perCell * (two ? 1 : 2))); assert(p.blocks.every((b) => b.tasks.filter((t) => t.check).length === 1)); } });
test('4 no dominance, levels balanced', () => { const v = validateDesign(d); assert.equal(v.dominated, 0); assert(v.balanced); });
test('same seed gives the same plan', () => assert.deepEqual(assign(SEED, STUDIES['2a'], 'B', 17, d), assign(SEED, STUDIES['2a'], 'B', 17, d)));

// A second pay calculation, written from the formula and sharing no code with the engine.
function independentPay(design, study, arm, st, choices) {
  const R = RAW.reward, P = RAW.pay[st], sc = P.scale / 100, r2 = (x) => (x < 0 ? -1 : 1) * Math.floor(Math.abs(x) + 0.5);
  const ctr = (w) => Math.round((typeof R.hsvFrom === 'object' ? R.hsvFrom[w] : R.hsvFrom) * 100);
  const hs = (p, w) => r2((p.rating - ctr(w)) * R.hsvPerPoint * P.scale / 10000);   // whole numbers first, then one division, so half cents round the same way
  const one = (p, w) => r2((p.tr - R.trFrom) * R.trPerLevel * w * P.scale / 10000) + (arm === 'rewarded' ? hs(p, w) : 0) - r2(p.cost * R.costPer10k * P.scale / 1000000) + (RAW.moneyAttr ? r2((p.bonus || 0) * sc) : 0);
  let tot = 0;
  // F1: each round starts at its share less what a careful chooser is expected to earn (settings: expected)
  for (const w of study.weights) tot += r2(P.perf / study.weights.length - RAW.expected[study.id][w] * P.scale / 100 * study.perCell * 2);
  for (const c of choices) if (!c.check) tot += one(design.profiles[c.profileId], c.weight);
  return P.base + Math.max(RAW.perfFloor, tot);
}
test('5 pay reproduced by a separate script', () => { let k = 0; for (const s of Object.values(STUDIES)) for (const st of s.strata) for (let i = 0; i < 400; i++) { const p = assign(SEED, s, st, i, d); const ch = simulate(d, s, p, WORLDS.contract, makeRng('t' + st + i)); assert.equal(payout(d, s, p.arm, st, ch).total, independentPay(d, s, p.arm, st, ch)); k++; } return k + ' people, 0 differences'; });
test('6 pay floor, worst possible play', () => { let used = 0, low = 1e9, best = 0; for (const s of Object.values(STUDIES)) for (const st of s.strata) for (let i = 0; i < 600; i++) { const p = assign(SEED, s, st, i, d); const ch = (sign) => p.blocks.flatMap((b) => b.tasks.map((t) => { const [x, y] = d.rows[t.row]; const f = (q) => sumTerms(taskTerms(d.profiles[q], b.weight, p.arm, PAY[st].scale)); return { weight: b.weight, presentation: t.presentation, check: t.check, profileId: (f(x) <= f(y)) === (sign < 0) ? x : y }; })); const w = payout(d, s, p.arm, st, ch(-1)); if (w.floorUsed) used++; assert(w.total >= PAY[st].base); if (st === 'B') { low = Math.min(low, w.total); best = Math.max(best, payout(d, s, p.arm, st, ch(1)).total); } } return `floor used ${used} times; Stratum B range R${low / 100} to R${best / 100}`; });
test('6b random-draw rule never goes below the base', () => { for (let i = 0; i < 300; i++) { const s = STUDIES['2a'], p = assign(SEED, s, 'B', i, d); const ch = simulate(d, s, p, WORLDS.social, makeRng('r' + i)); for (const w of s.weights) for (const pr of ['scored', 'narrative']) assert(payout(d, s, p.arm, 'B', ch, { weight: w, presentation: pr }).total >= 25000); } });
test('7 F1 equal expected pay for careful choosers in every round and arm; careless choosers earn less', () => { const s = STUDIES['2a'], acc = {}, rnd = {}; for (let i = 0; i < 4000; i++) { const p = assign(SEED, s, 'B', i, d); const ch = simulate(d, s, p, i % 2 ? WORLDS.attention : WORLDS.contract, makeRng('eq' + i)); for (const b of payout(d, s, p.arm, 'B', ch).blocks) (acc[p.arm + ' ' + b.weight + '%'] ||= []).push(b.total); const r = makeRng('c' + i), cr = p.blocks.flatMap((b) => b.tasks.map((t) => ({ weight: b.weight, presentation: t.presentation, check: t.check, profileId: r.pick(d.rows[t.row]) }))); (rnd[p.arm] ||= []).push(payout(d, s, p.arm, 'B', cr).perf); } const mean = (v) => v.reduce((a, b) => a + b) / v.length / 100; const m = Object.entries(acc).map(([k, v]) => [k, mean(v)]); const want = PAY.B.perf / s.weights.length / 100; assert(m.every(([, v]) => Math.abs(v - want) < 2.5), 'want ' + want + ': ' + JSON.stringify(m)); assert(Object.values(rnd).every((v) => mean(v) < PAY.B.perf / 100 * 0.6)); return m.map(([k, v]) => k + ' R' + v.toFixed(2)).join(', ') + '; careless: ' + Object.entries(rnd).map(([k, v]) => k + ' R' + mean(v).toFixed(0)).join(', '); });
test('7b F1 the stored calibration matches this design and these rates (rerun tools/calibrate.mjs if not)', () => { assert.equal(RAW.expected.seed, SEED); assert.deepEqual(Object.fromEntries(Object.entries(RAW.expected).filter(([k]) => STUDIES[k])), CAL.expected); assert.deepEqual(RAW.reward.hsvFrom, CAL.centre); return 'rating centres ' + Object.entries(CAL.centre).map(([w, c]) => w + '% ' + c).join(', '); });
test('block starting amounts are positive', () => { for (const s of Object.values(STUDIES)) for (const st of s.strata) for (const a of s.arms) assert(Object.values(blockBases(d, s, a, st)).every((x) => x > 0)); });
test('reward: unrewarded 0 block pays on cost only; rewarded adds the rating', () => { const p = d.profiles[0]; const u = taskTerms(p, 0, 'unrewarded'), r = taskTerms(p, 0, 'rewarded'); assert.equal(u.tr, 0); assert.equal(u.hsv, 0); assert(u.cost < 0); assert.equal(r.tr, 0); assert.equal(r.cost, u.cost); assert(r.hsv !== 0); });
test('evidence: same three facts everywhere, no digits, even length (number words allowed since the 6 Dec wording review)', () => { const words = [], by = {}; for (const a of Object.values(NARR)) for (const [lv, b] of Object.entries(a)) for (const f of b) { assert.equal(f.length, 3); const s = f.join(' '); assert(f.every((x) => x.length > 8 && x.endsWith('.'))); assert(!/\d/.test(s), s); const n = s.split(/\s+/).length; words.push(n); (by[lv] ||= []).push(n); } const m = Object.values(by).map((x) => x.reduce((a, b) => a + b) / x.length); assert(Math.max(...m) - Math.min(...m) < 1.5, m.join()); return `${words.length} texts, ${Math.min(...words)} to ${Math.max(...words)} words, mean ${(words.reduce((a, b) => a + b) / words.length).toFixed(1)}, by level ${m.map((x) => x.toFixed(1)).join(' ')}`; });
// Retired 6 Dec: 'no single fact gives the score away' required each middle fact to recur across score levels, which suited
// the old stock "Status" phrases. The case wording specification replaces it with the opposite rule (no "Under way" fact
// in more than one text; see the wording tests below), so a stock phrase can no longer split low scores from high.
test('no stock middle fact: every "Under way" fact is written for its own text', () => { for (const a of Object.values(NARR)) { const seen = new Map(); for (const [lv, b] of Object.entries(a)) for (const f of b) { assert(!seen.has(f[1]), f[1]); seen.set(f[1], lv); } } });
test('S9 next steps are the same six for every profile, so a step never hints at a level', () => { for (const p of d.profiles) for (const k of Object.keys(NEXT)) assert.equal(nextStep(p, k), NEXT[k]); assert.equal(new Set(Object.values(NEXT)).size, 6); });
test('hidden rating reliability is 0.6', () => { const ps = d.profiles.slice(0, 96), x = ps.map(hsv), y = ps.map((p) => p.rating), m = (v) => v.reduce((a, b) => a + b) / v.length; const mx = m(x), my = m(y); let a = 0, b = 0, c = 0; x.forEach((q, i) => { a += (q - mx) * (y[i] - my); b += (q - mx) ** 2; c += (y[i] - my) ** 2; }); const r2 = a * a / b / c; assert(Math.abs(r2 - 0.6) < 0.02); return r2.toFixed(3); });
test('15 stand-in model recovers the planted weights', () => { const s = STUDIES['2a'], X = {}, C = {}; let pid = 0; for (const [st, q] of Object.entries(QUOTA)) for (let i = 0; i < q.target; i++) { pid++; const p = assign(SEED, s, st, i, d); for (const c of simulate(d, s, p, WORLDS.contract, makeRng('rec' + st + i))) if (!c.check) { const k = [p.arm, c.weight, c.presentation].join(); const a = d.profiles[c.chosen], b = d.profiles[c.other]; (X[k] ||= []).push([(a.cost - b.cost) / 1000, a.tr - b.tr, hsv(a) - hsv(b)]); (C[k] ||= []).push(pid); } } let hit = 0, tot = 0; for (const k in X) { const [arm, w, pr] = k.split(','); const f = fitLogit(X[k], C[k]); const h = wtp(f, 2), truth = WORLDS.contract.hsv(w / 100, arm === 'rewarded', pr === 'scored'); tot++; if (Math.abs(h.est - truth) < 1.96 * h.se) hit++; } assert(hit >= Math.ceil(tot * 0.6), hit + ' of ' + tot); return `${hit} of ${tot} cells within their 95% interval`; });
test('10 dwell leaves out time away from the tab', () => { const e = [{ t: 0, type: 'open', key: 'a' }, { t: 4000, type: 'blur' }, { t: 14000, type: 'focus' }, { t: 16000, type: 'close', key: 'a' }]; assert.equal(dwell(e, 20000).a, 6000); assert.equal(dwell([{ t: 0, type: 'open', key: 'a' }], 2500).a, 2500); assert.equal(dwell([{ t: 0, type: 'blur' }, { t: 5, type: 'open', key: 'a' }, { t: 100, type: 'focus' }], 300).a, 200); });
test('12 cap: the 101st is refused at entry, a released place is reused', () => { const q = makeQuota(100); const ids = []; for (let i = 0; i < 100; i++) ids.push(q.enter()); assert(ids.every(Boolean)); assert(!q.enter()); q.release(ids.pop()); const last = q.enter(); assert(last); ids.push(last); assert(!q.enter()); for (const id of ids) q.finish(id); assert.equal(q.done, 100); assert(!q.enter()); });
test('bank plus sealed ratings equals final pay, to the cent', () => { for (const s of Object.values(STUDIES)) for (const st of s.strata) for (let i = 0; i < 200; i++) { const p = assign(SEED, s, st, i, d), ch = simulate(d, s, p, WORLDS.contract, makeRng('bk' + st + i)), pay = payout(d, s, p.arm, st, ch), b = bankView(d, s, p.arm, st, ch); assert.equal(b.total + pay.blocks.reduce((q, x) => q + x.hsv, 0), pay.total); } });
test('bank gives nothing away: changing every hidden rating leaves it unchanged', () => { const d2 = structuredClone(d); d2.profiles.forEach((p, i) => { p.rating = (i * 137) % 1000; }); const s = STUDIES['2a']; for (let i = 0; i < 100; i++) { const p = assign(SEED, s, 'B', i, d), ch = simulate(d, s, p, WORLDS.social, makeRng('hid' + i)); for (let k = 1; k <= ch.length; k += 5) { const a = bankView(d, s, p.arm, 'B', ch.slice(0, k)), b = bankView(d2, s, p.arm, 'B', ch.slice(0, k)); assert.equal(a.total, b.total); assert.deepEqual(a.last, b.last); } } });
test('bank is the same in both arms for the same choices', () => { const s = STUDIES['2a'], p = assign(SEED, s, 'B', 3, d), ch = simulate(d, s, p, WORLDS.social, makeRng('q')); assert.equal(bankView(d, s, 'rewarded', 'B', ch).total, bankView(d, s, 'unrewarded', 'B', ch).total); });
test('C4 evidence is loaded from a file; an over-length text or a digit is refused with a message', () => { const file = JSON.parse(readFileSync(new URL('../content/evidence.json', import.meta.url), 'utf8')); assert.deepEqual(checkEvidence(file), []); const long = structuredClone(file); long.texts.fit[2][0][0] = 'This sentence has been made far too long on purpose so that the whole text goes over the limit set for it.'; const a = checkEvidence(long); assert.equal(a.length, 1); assert.match(a[0], /words\. The limit is 25/); const dig = structuredClone(file); dig.texts.evidence[4][1][1] = 'Done in 2024.'; assert.match(checkEvidence(dig)[0], /digit/); assert.equal(setEvidence(long).ok, false); assert.equal(NARR.fit[2][0][0], file.texts.fit[2][0][0]); const swap = structuredClone(file); swap.texts.fit[2][0][0] = 'A replaced first fact.'; swap.placeholder = false; assert(setEvidence(swap).ok); assert.equal(NARR.fit[2][0][0], 'A replaced first fact.'); assert(setEvidence(file).ok); return 'refused: ' + a[0]; });
test('C8 kinds of technology balanced by side, within one, and never twice in a pair', () => { const v = validateDesign(d); assert(v.kindsBalanced); assert.equal(v.sameKind, 0); return `${v.perKindSide[0]} to ${v.perKindSide[1]} of each kind on each side`; });
test('C9 covariate mixes shared by fewer than five people are flagged', () => { const p = (st, c) => ({ stratum: st, contract: c, measures: 1, weights_set_by: 2, knowledge_correct: 3 }); assert.deepEqual(rareFlags([...Array(5).fill(p('A', 0)), ...Array(4).fill(p('B', 0)), p('C', 1)]), [0, 0, 0, 0, 0, 1, 1, 1, 1, 1]); });
test('C11 a session that expires unfinished frees its place', () => { const h = 3600000, q = makeQuota(100, 72 * h); const ids = Array.from({ length: 100 }, (_, i) => q.enter(i * 1000)); for (const id of ids.slice(0, 98)) q.finish(id); assert.equal(q.enter(10 * h), null); assert.equal(q.held, 2); const late = q.enter(73 * h); assert(late); assert.equal(q.held, 1); assert.equal(q.done, 98); });
test('S1 (F1) a careful chooser never loses money in a round; a careless one can, but never ends below the fixed amount', () => { let low = 1e9, neg = 0, n = 0; for (const s of Object.values(STUDIES)) for (const st of s.strata) for (let i = 0; i < 200; i++) { const p = assign(SEED, s, st, i, d); for (const b of payout(d, s, p.arm, st, simulate(d, s, p, i % 2 ? WORLDS.attention : WORLDS.contract, makeRng('s1' + st + i))).blocks) low = Math.min(low, b.total); const r = makeRng('s1c' + st + i), pay = payout(d, s, p.arm, st, p.blocks.flatMap((b) => b.tasks.map((t) => ({ weight: b.weight, presentation: t.presentation, check: t.check, profileId: r.pick(d.rows[t.row]) })))); for (const b of pay.blocks) { n++; if (b.total < 0) neg++; } assert(pay.total >= PAY[st].base); } assert(low >= 0, 'careful lowest round ' + low); return `careful: lowest round adds R${(low / 100).toFixed(2)}; careless: ${(100 * neg / n).toFixed(1)}% of rounds lose money`; });
test('every kind of technology has a short description that names no criterion and no health system value', () => { const bad = /health[- ]system|\bsystem|value|popul|stakeholder|resource|evidence|cost|price|fund|ready|readiness|score/i; for (const k of CATEGORIES) { const t = KIND_INFO[k]; assert(t && t.length < 240, k); assert(!bad.test(t), k + ': ' + t.match(bad)); } });
test('same numbers across arms and groups: both people in a pair, and manager i and student i, see identical screens; every rotation used equally in each arm', () => { const scr = (p) => JSON.stringify(p.blocks); for (const s of Object.values(STUDIES)) { const k = yokeSize(s); for (let i = 0; i < 240; i += k) { const a = assign(SEED, s, s.strata[0], i, d); for (let j = 1; j < k; j++) assert.equal(scr(assign(SEED, s, s.strata[0], i + j, d)), scr(a)); for (const st of s.strata) assert.equal(scr(assign(SEED, s, st, i, d)), scr(a)); } } const s = STUDIES['2a'], rot = {}; for (let i = 0; i < s.sets * yokeSize(s) * 6; i++) { const p = assign(SEED, s, 'B', i, d); (rot[p.arm] ||= Array(s.sets).fill(0))[p.shift]++; } assert(Object.values(rot).every((r) => r.every((x) => x === r[0]))); return 'rotations per arm: ' + Object.entries(rot).map(([a, r]) => a + ' ' + r[0] + ' each').join(', '); });
test('the readiness pay cue follows the round weight: none at 0, in proportion above it', () => { const W = STUDIES['2a'].weights, top = Math.max(...W), cue = (w) => Math.round(REWARD.trPerLevel * w / 100); assert.equal(cue(0), 0); for (const w of W) assert(Math.abs(cue(w) - cue(top) * w / top) <= 1); });
test('money and budget vary on their own: each level shows up, and neither moves with readiness', () => { const ps = d.profiles.slice(0, 2 * d.pairs), r = (k) => { const x = ps.map((p) => p.tr), y = ps.map((p) => p[k]), m = (v) => v.reduce((a, b) => a + b) / v.length, mx = m(x), my = m(y); let a = 0, b = 0, c = 0; x.forEach((q, i) => { a += (q - mx) * (y[i] - my); b += (q - mx) ** 2; c += (y[i] - my) ** 2; }); return c ? a / Math.sqrt(b * c) : 0; }; const out = []; for (const k of ['bonus', 'budget']) if (RAW[k === 'bonus' ? 'moneyAttr' : 'budgetVaries']) { assert.equal(new Set(ps.map((p) => p[k])).size, RAW.levels[k].length, k); assert(Math.abs(r(k)) < 0.2, k + ' r=' + r(k)); out.push(k + ' r=' + r(k).toFixed(2)); } return out.join(', '); });

// ---- Budget as context (6 Dec): one budget per pair, two levels ----
test('budget: every paid pair has one budget for both technologies; checks and practice use the default', () => {
  assert.equal(BUDGET_SCOPE, 'pair');
  const paid = d.rows.slice(0, d.pairs);
  for (const [a, b] of paid) { assert.equal(d.profiles[a].budget, d.profiles[b].budget); assert(RAW.levels.budget.includes(d.profiles[a].budget)); assert(['tight', 'ample'].includes(budgetLevel(d.profiles[a].budget))); }
  for (const id of d.rows.slice(d.pairs).flat()) { assert.equal(d.profiles[id].budget, RAW.budget); assert.equal(budgetLevel(d.profiles[id].budget), 'default'); }
  return `${paid.length} pairs; ${d.rows.length - d.pairs} check and practice pairs at R${RAW.budget / 1000}k`;
});
test('budget: in every paid pair the technology cheaper in rand never has the larger budget share', () => {
  for (const [a, b] of d.rows.slice(0, d.pairs)) { const A = d.profiles[a], B = d.profiles[b], sa = A.cost / A.budget, sb = B.cost / B.budget; if (A.cost < B.cost) assert(sa <= sb); if (B.cost < A.cost) assert(sb <= sa); }
});
test('budget: every person, every cell, equal numbers of tight and ample turns (four and four in 2a, three and three in 2b)', () => {
  const out = [];
  for (const s of Object.values(STUDIES)) { let people = 0; for (const st of s.strata) for (let i = 0; i < 600; i++) { const p = assign(SEED, s, st, i, d), c = {}; for (const b of p.blocks) for (const t of b.tasks) if (!t.check) { const k = b.weight + t.presentation, l = budgetLevel(d.profiles[d.rows[t.row][0]].budget); (c[k] ||= { tight: 0, ample: 0 })[l]++; } assert.equal(Object.keys(c).length, s.weights.length * 2); for (const v of Object.values(c)) { assert.equal(v.tight, s.perCell / 2); assert.equal(v.ample, s.perCell / 2); } people++; } out.push(`${s.id}: ${people} people, ${s.perCell / 2} and ${s.perCell / 2} in each of ${s.weights.length * 2} cells`); }
  return out.join('; ');
});
test('budget: no paid pair has an outright winner; every level of every other attribute appears equally often; budget is not in the attribute columns', () => {
  const v = validateDesign(d); assert.equal(v.dominated, 0); assert(v.balanced); assert.equal(vector(d.profiles[0]).length, 7 + (RAW.moneyAttr ? 1 : 0));
  return `${v.perLevel} of each level`;
});
test('budget: in Study 2a, budget level correlates below 0.15 with every attribute difference, gap and pair mean; Study 2b at its best possible split', () => {
  const R = budgetReport(d); assert(R.sameInPair && R.checksAndPracticeDefault);
  for (const [k, r] of Object.entries(R.byStudy['2a'].correlations)) assert(Math.abs(r) < 0.15, `2a ${k} r=${r.toFixed(3)}`);
  for (const c of R.byStudy['2a'].sets) assert.deepEqual({ tight: c.tight, ample: c.ample }, { tight: 4, ample: 4 });
  for (const c of R.byStudy['2b'].sets) assert.deepEqual({ tight: c.tight, ample: c.ample }, { tight: 3, ample: 3 });
  // 24 pairs give coarse correlations: no 3/3 split of the four sets gets below 1/6 (every split checked, 6 Dec).
  for (const [k, r] of Object.entries(R.byStudy['2b'].correlations)) assert(Math.abs(r) <= 1 / 6 + 1e-9, `2b ${k} r=${r.toFixed(3)}`);
  return `2a largest ${R.byStudy['2a'].largest.feature} r=${R.byStudy['2a'].largest.r.toFixed(3)}; 2b largest ${R.byStudy['2b'].largest.feature} r=${R.byStudy['2b'].largest.r.toFixed(3)} (best possible)`;
});

// ---- Part B (6 Dec): arm pay rate 540 cents a rating point ----
test('Part B: a rewarded chooser who ignores the value scores earns at least R100 less, on average, than one who uses them (managers, full rates)', () => {
  assert.equal(RAW.reward.hsvPerPoint, 540);
  const s = STUDIES['2a'], vis = (q, w, use) => { const t = taskTerms(q, w, 'unrewarded', 100), v = DIMS.reduce((a, k) => a + q.scores[k], 0) / 5; return t.tr + t.cost + (use ? (v - ratingCentre(w)) * REWARD.hsvPerPoint : 0); };
  const play = (p, use) => p.blocks.flatMap((b) => b.tasks.map((t) => { const [x, y] = d.rows[t.row]; return { weight: b.weight, presentation: t.presentation, check: t.check, profileId: vis(d.profiles[x], b.weight, use) >= vis(d.profiles[y], b.weight, use) ? x : y }; }));
  const gaps = []; for (let i = 0; i < 2000; i++) { const p = assign(SEED, s, 'B', i, d); if (p.arm === 'rewarded') gaps.push(payout(d, s, 'rewarded', 'B', play(p, true)).perf - payout(d, s, 'rewarded', 'B', play(p, false)).perf); }
  const mean = gaps.reduce((a, b) => a + b, 0) / gaps.length; gaps.sort((a, b) => a - b);
  assert(mean >= 10000, `mean gap R${(mean / 100).toFixed(2)}`);
  return `mean R${(mean / 100).toFixed(2)}, range R${(gaps[0] / 100).toFixed(2)} to R${(gaps.at(-1) / 100).toFixed(2)} over ${gaps.length} plans`;
});
test('Part B: the pay-best choice differs between arms in at least 10 of 48 Study 2a pairs at every weight', () => {
  const s = STUDIES['2a'], { from, pairs } = d.parts['2a'], out = [];
  for (const w of s.weights) { let k = 0; for (let t = from; t < from + pairs; t++) { const [x, y] = d.rows[t], best = (arm) => (sumTerms(taskTerms(d.profiles[x], w, arm)) >= sumTerms(taskTerms(d.profiles[y], w, arm)) ? x : y); if (best('rewarded') !== best('unrewarded')) k++; } assert(k >= 10, `${w}%: ${k} of ${pairs}`); out.push(`${w}% ${k}`); }
  return out.join(', ') + ' of 48';
});
test('Part B: worst-case performance pay, and random choosers at the floor; nobody ends below the fixed amount', () => {
  const out = [];
  for (const s of Object.values(STUDIES)) { const st = s.strata[0]; let worst = 1e12, floor = 0, n = 0; for (let i = 0; i < 600; i++) { const p = assign(SEED, s, st, i, d); const bad = p.blocks.flatMap((b) => b.tasks.map((t) => { const [x, y] = d.rows[t.row], f = (q) => sumTerms(taskTerms(d.profiles[q], b.weight, p.arm, PAY[st].scale)); return { weight: b.weight, presentation: t.presentation, check: t.check, profileId: f(x) <= f(y) ? x : y }; })); const w = payout(d, s, p.arm, st, bad); worst = Math.min(worst, w.perf); assert(w.total >= PAY[st].base); const r = makeRng('pb' + i), rc = payout(d, s, p.arm, st, p.blocks.flatMap((b) => b.tasks.map((t) => ({ weight: b.weight, presentation: t.presentation, check: t.check, profileId: r.pick(d.rows[t.row]) })))); n++; if (rc.floorUsed) floor++; assert(rc.total >= PAY[st].base); }
    out.push(`${s.id} (group ${st}): worst-case performance pay R${(worst / 100).toFixed(2)}; random choosers at the floor ${(floor / n * 100).toFixed(1)}%`); }
  return out.join('; ');
});
// ---- Part C (6 Dec): Study 2b has its own 24 pairs ----
test('Study 2b design: 24 pairs of its own, every level of every attribute equally often, no outright winner, four sets of six, kinds balanced', () => {
  const v = validateDesign(d).perStudy['2b'], P = d.parts['2b'];
  assert.equal(P.pairs, 24); assert(P.from >= d.parts['2a'].pairs);
  assert.equal(v.dominated, 0); assert(v.balanced); assert.equal(v.perLevel, 12); assert(v.kindsBalanced); assert.equal(v.sameKind, 0);
  const sets = d.setsBy['2b']; assert.equal(sets.length, 4); assert(sets.every((x) => x.length === 6));
  assert.deepEqual(sets.flat().sort((a, b) => a - b), Array.from({ length: 24 }, (_, i) => P.from + i));
  for (let i = 0; i < 200; i++) { const p = assign(SEED, STUDIES['2b'], 'P', i, d); for (const b of p.blocks) for (const t of b.tasks) if (!t.check) assert(t.row >= P.from && t.row < P.from + 24); }
  const lv = {}; for (const [a, b] of d.rows.slice(P.from, P.from + 24)) for (const id of [a, b]) vector(d.profiles[id]).forEach((x, k) => { lv[k + ':' + x] = (lv[k + ':' + x] || 0) + 1; });
  return `${Object.keys(lv).length} attribute levels, each ${Math.min(...Object.values(lv))} times`;
});
test('budget: export and decision paths carry budget and budget_level; follow rates split tight and ample; pay ignores the budget', () => {
  const p = assign(SEED, STUDIES['2a'], 'B', 4, d), ch = simulate(d, STUDIES['2a'], p, WORLDS.contract, makeRng('bud'));
  const P = [{ code: p.code, study: '2a', st: 'B', arm: p.arm, ch }], T = pathTable(d, P), R = roundTable(d, P);
  const i = T.cols.indexOf('budget_level'); assert(i > 0 && T.rows.every((r) => (r[T.cols.indexOf('attention_check')] ? r[i] === 'default' : ['tight', 'ample'].includes(r[i]))));
  for (const k of ['tr', 'cost', ...DIMS]) for (const l of ['tight', 'ample']) assert(R.cols.includes(`follow_${k}_${l}`), k + l);
  assert(!PATH_KEYS.includes('budget'));
  const S = pathSummary(d, P, { weights: STUDIES['2a'].weights, arms: STUDIES['2a'].arms }); assert.deepEqual(Object.keys(S.byBudget), ['tight', 'ample']);
  for (const c of ['budget', 'budget_level']) { assert(CODEBOOK[c] || PATH_CODEBOOK[c], c); }
  const d2 = structuredClone(d); d2.profiles.forEach((q) => { q.budget = 123456; });
  assert.deepEqual(payout(d2, STUDIES['2a'], p.arm, 'B', ch), payout(d, STUDIES['2a'], p.arm, 'B', ch));
});
test('profile: technology transfer staff get the work and office questions, managers and students a short set; one click each', () => { const n = (st) => profileFor(st).length; assert.equal(n('A'), n('P')); assert(profileFor('A').some((x) => x.part === 'office')); assert(!profileFor('B').some((x) => x.part === 'office')); assert(!profileFor('C').some((x) => x.who === 'tt')); assert(new Set(PROFILE.map((x) => x.id)).size === PROFILE.length); for (const x of PROFILE) assert(x.opts.length >= 3 && x.opts.length <= 9, x.id); return `${n('A')} questions for A and 2b, ${n('B')} for B and C`; });
test('profile: answers export as labels; ticks join; questions not asked say so; no free text, no names', () => { const a = { pa_age: 1, pt_before: null, 'pt_before.0': true, 'pt_before.2': true, po_size: 2, pt_focus1: 0, pt_focus2: 3, pt_focus3: 7 }; const r = profileRow('A', a); assert.equal(r.pa_age, '30 to 39'); assert.equal(r.pt_before, 'Research or academia; Law firm or legal practice'); assert.equal(r.pt_focus1, 'IP and patents'); assert.equal(r.pt_focus2, 'Contracts, legal and compliance'); assert.equal(r.pt_focus3, 'None'); assert.equal(r.pa_ug_other, ''); assert.equal(profileRow('A', { pa_ug: 6, pa_ug_other: '  Architecture ' }).pa_ug_other, 'Architecture'); assert.equal(profileRow('A', { pa_ug: 1, pa_ug_other: 'x' }).pa_ug_other, ''); assert.equal(profileRow('A', { 'pa_pg.1': true, 'pa_pg.4': true }).pa_pg, 'MBA or other management master’s; Doctorate in science, engineering or health'); assert.equal(r.po_size, '6 to 10'); assert.equal(r.pt_reg, 'none ticked'); assert.equal(profileRow('B', a).po_size, 'not asked'); assert(PROFILE.every((x) => Array.isArray(x.opts))); assert(!PROFILE.some((x) => /name of|which university|institution name/i.test(x.q))); });
test('profile: an office mix shared by fewer than five people is flagged', () => { const o = (t, a, s) => ({ po_type: t, po_age: a, po_size: s }); const f = rareFlags([...Array(5).fill(o('x', 'y', 'z')), o('x', 'y', 'w')], OFFICE_KEYS); assert.deepEqual(f, [0, 0, 0, 0, 0, 1]); });
test('paths: went-with, traded away, largest sacrifice and next-step hit worked out by hand', () => {
  const [i, j] = d.rows[5], a = d.profiles[i], b = d.profiles[j], c = { ids: [i, j], profileId: i, next: { 0: [], 1: [] } };
  const x = choicePath(d, c), better = (k) => k === 'tr' ? Math.sign(a.tr - b.tr) : k === 'cost' ? Math.sign(b.cost - a.cost) : k === 'budget' ? (a.budget && b.budget ? Math.sign(b.cost / b.budget - a.cost / a.budget) : '') : Math.sign(a.scores[k] - b.scores[k]);
  for (const k of PATH_KEYS) assert.equal(x.went[k], better(k), k);
  assert.deepEqual(x.traded, PATH_KEYS.filter((k) => better(k) === -1));
  assert.equal(x.hits, '');   // no step picked: blank, never 0
  const hitKey = x.traded.find((k) => STEP_FOR[k]), missKey = Object.keys(STEP_FOR).find((k) => !x.traded.includes(k));
  if (hitKey) assert.equal(choicePath(d, { ...c, next: { 0: [hitKey] } }).hits, 1);
  if (missKey) assert.equal(choicePath(d, { ...c, next: { 0: [missKey] } }).hits, 0);
  return `traded ${x.traded.join(', ') || 'nothing'}; largest ${x.largest || 'none'}`;
});
test('paths: one row per choice, one per round; groups under five people suppressed', () => {
  const people = Array.from({ length: 12 }, (_, i) => { const p = assign(SEED, STUDIES['2a'], 'B', i, d); return { code: p.code, study: '2a', st: 'B', arm: p.arm, ch: simulate(d, STUDIES['2a'], p, WORLDS.contract, makeRng('pt' + i)) }; });
  assert.equal(pathTable(d, people).rows.length, people.reduce((a, p) => a + p.ch.length, 0));
  assert.equal(roundTable(d, people).rows.length, people.length * STUDIES['2a'].weights.length);
  const S = pathSummary(d, people, { weights: STUDIES['2a'].weights, arms: STUDIES['2a'].arms });
  for (const a of STUDIES['2a'].arms) for (const w of STUDIES['2a'].weights) { const z = S.group.tr[a][w]; assert.equal(z.suppressed === true, z.people < MIN_GROUP); }
  const few = pathSummary(d, people.slice(0, 3)); assert(Object.values(few.drift).every((h) => h.first.r == null));
  return `${people.length} people`;
});
test('rating split: every and quarter differ by at most one pair in each stratum and arm, at every moment, 10 000 people', () => {
  let worst = 0;
  for (const S of Object.values(STUDIES)) for (const st of S.strata) {
    const c = {};
    for (let i = 0; i < 10000; i++) {
      const p = assign(SEED, S, st, i, d, { split: true }), k = p.arm + '|';
      c[k + p.ratingFreq] = (c[k + p.ratingFreq] || 0) + 1;
      // count in pairs: a pair is finished when its last member is placed
      if ((i + 1) % yokeSize(S) === 0) for (const a of S.arms) { const gap = Math.abs((c[a + '|every'] || 0) - (c[a + '|quarter'] || 0)); worst = Math.max(worst, gap); assert(gap <= 1, `${S.id} ${st} ${a} after ${i + 1}: gap ${gap}`); }
    }
  }
  return `largest gap ${worst} pair`;
});
test('rating split: both people in a pair, and the same pair in every group, share a frequency', () => {
  for (const S of Object.values(STUDIES)) for (let i = 0; i < 2000; i++) {
    const f = assign(SEED, S, S.strata[0], i, d, { split: true }).ratingFreq;
    const mate = i - (i % yokeSize(S)); assert.equal(assign(SEED, S, S.strata[0], mate, d, { split: true }).ratingFreq, f);
    for (const st of S.strata) assert.equal(assign(SEED, S, st, i, d, { split: true }).ratingFreq, f);
  }
});
test('rating split: quarter rates turns 4, 8, 12, 16 only; off and main-phase pilot setting give every', () => {
  assert.deepEqual([...Array(16).keys()].filter((t) => ratingTurn('quarter', t)).map((t) => t + 1), [4, 8, 12, 16]);
  assert.deepEqual([...Array(12).keys()].filter((t) => ratingTurn('quarter', t)).map((t) => t + 1), [4, 8, 12]);   // Study 2b rounds of 12
  assert([...Array(16).keys()].every((t) => ratingTurn('every', t)));
  assert.equal(ratingFreq(SEED, STUDIES['2a'], 3, false), 'every');
  assert.equal(splitActive('main'), RAW.ratingSplit === 'main'); assert.equal(splitActive('pilot'), RAW.ratingSplit !== 'off');
  assert.equal(assign(SEED, STUDIES['2a'], 'B', 0, d, { split: false }).ratingFreq, 'every');
});
test('build guard: the participant build refuses ratings or ticks before Lock in', () => {
  assert(participantGuard(RAW));
  for (const bad of [{ toolsBefore: true }, { toolsOnOpen: true }, { pilot: { tools: true } }, { ratingSplit: 'sometimes' }, { payPerProfile: true }, { trCue: true }, { moneyAttr: true }, { instrumentTest: true }, { bankMode: 'round' }, { bankMode: 'choice' }, { budgetScope: 'profile' }, { vizSplit: 'always' }, { pilot: { split: true } }, { bankMode: 'off' }]) assert.throws(() => participantGuard({ ...RAW, ...bad }), /participant build refused/);
  assert.equal(RAW.toolsBefore, false); assert.equal(RAW.toolsOnOpen, false);
});
test('export: rating_shown and half per turn, rating frequency and the ranking per person', () => {
  const p = assign(SEED, STUDIES['2a'], 'B', 0, d, { split: true }); let t = -1, w = null;
  const ch = simulate(d, STUDIES['2a'], p, WORLDS.contract, makeRng('rk')).map((c) => { t = c.weight === w ? t + 1 : 0; w = c.weight; return { ...c, t }; });
  const freq = 'quarter', rank = [...RANK_ITEMS()].reverse();
  const T = analysisTable(d, [{ code: p.code, st: 'B', arm: p.arm, cov: {}, ch, freq, rank, rankShown: RANK_ITEMS() }]), col = (n) => T.cols.indexOf(n);
  for (const n of ['rating_shown', 'half', 'rating_freq', 'rank_order_shown', ...RANK_ITEMS().map((k) => 'rank_' + k)]) assert(col(n) >= 0, n);
  const rows = T.rows;
  assert(rows.every((r) => r[col('rating_freq')] === 'quarter'));
  assert.equal(rows[0][col('rank_' + rank[0])], 1);
  assert(rows.some((r) => r[col('rating_shown')] === 1) && rows.some((r) => r[col('rating_shown')] === 0));
  assert(rows.every((r) => [1, 2, ''].includes(r[col('half')])) && rows.some((r) => r[col('half')] === 2), 'half is 1 or 2');
});
// ---- Exit module (6 Dec) ----
test('exit: case picks follow the rule on simulated sessions; no technology twice; picks ignore the sealed rating', () => {
  let n3 = 0, fallback = 0;
  for (const sid of ['2a', '2b']) for (let i = 0; i < 300; i++) {
    const S = STUDIES[sid], p = assign(SEED, S, S.strata[i % S.strata.length], i, d), ch = simulate(d, S, p, Object.values(WORLDS)[i % Object.keys(WORLDS).length], makeRng('exit' + sid + i));
    const { cases } = pickCases(d, sid, ch, { passedOver: false });
    // written again from the rule, independently: advanced technologies in order of first advance
    const adv = []; ch.forEach((c, t) => { if (!c.check && !adv.some((a) => a.id === c.profileId)) adv.push({ id: c.profileId, t, v: DIMS.reduce((s, k) => s + d.profiles[c.profileId].scores[k], 0), tr: d.profiles[c.profileId].tr }); });
    const best = (xs, f) => xs.reduce((a, b) => (f(b) > f(a) ? b : a));   // keeps the earlier one on a tie
    const A = best(adv, (x) => x.v), B = best(adv.filter((x) => x !== A), (x) => -x.v);
    assert.equal(cases[0].id, A.id); assert.equal(cases[1].id, B.id);
    if (sid === '2a') { const rest = adv.filter((x) => x !== A && x !== B), mid = rest.filter((x) => x.tr === 5 || x.tr === 6); const C = mid.length ? best(mid, (x) => -x.v) : best(rest, (x) => x.tr * 1000 - x.v); if (!mid.length) fallback++; assert.equal(cases[2].id, C.id); n3++; }
    assert.equal(new Set(cases.map((c) => c.id)).size, cases.length);
    assert.equal(cases.length, caseCount(sid));
    for (const c of cases) { const t = ch.findIndex((x) => !x.check && x.ids.includes(c.id)); assert.equal(c.turn, t + 1); assert.equal(c.presentation, ch[t].presentation); }
    // the sealed rating plays no part: scramble it and the picks are the same
    const blind = { ...d, profiles: d.profiles.map((q) => ({ ...q, rating: 1 - (q.rating || 0) })) };
    assert.deepEqual(pickCases(blind, sid, ch, { passedOver: true }), pickCases(d, sid, ch, { passedOver: true }));
  }
  for (const f of ['engine/exit.js', 'engine/exit-data.js', 'ui/forms.js', 'ui/exit-view.js']) assert(!/\.rating\b/.test(readFileSync(new URL('../' + f, import.meta.url), 'utf8').replace(/\/\/.*$/gm, '')), f + ' reads the rating');
  return `${n3} Study 2a sessions, ${fallback} needed the readiness fallback for C`;
});
test('exit: forms balanced over case slots, scenarios over criteria, no scenario twice to a person, 10 000 people', () => {
  const out = [];
  for (const sid of ['2a', '2b']) {
    const S = STUDIES[sid], n = caseCount(sid), forms = {}, scen = {};
    for (let i = 0; i < 10000; i++) {
      const e = assign(SEED, S, S.strata[0], i, d).exit;
      e.forms.forEach((f, k) => { forms[k + f] = (forms[k + f] || 0) + 1; });
      assert.equal(new Set(e.forms).size, n);
      const all = e.scenarios.flat(); assert.equal(all.length, 2 * n); assert.equal(new Set(all).size, all.length, 'a scenario twice');
      for (const id of all) scen[id] = (scen[id] || 0) + 1;
    }
    const spread = (o) => Math.max(...Object.values(o)) - Math.min(...Object.values(o));
    assert.equal(Object.keys(forms).length, 3 * n); assert(spread(forms) <= 2 * yokeSize(S), `${sid} forms spread ${spread(forms)}`);
    assert.equal(Object.keys(scen).length, 7); assert(spread(scen) <= 7 * yokeSize(S), `${sid} scenarios spread ${spread(scen)}`);
    out.push(`${sid}: forms by slot ${Math.min(...Object.values(forms))} to ${Math.max(...Object.values(forms))}, scenarios ${Math.min(...Object.values(scen))} to ${Math.max(...Object.values(scen))}`);
  }
  return out.join('; ');
});
test('exit: export rows per case and scenario; preference and time per person; nothing about pay', () => {
  const p = assign(SEED, STUDIES['2a'], 'B', 3, d), ch = simulate(d, STUDIES['2a'], p, WORLDS.contract, makeRng('exitx'));
  const picks = pickCases(d, '2a', ch), ans = {};
  picks.cases.forEach((pk, k) => { ans[pk.slot] = { weakest: weakestOf(d.profiles[pk.id])[0], ms: 3000, base: 'hold', sc: Object.fromEntries(p.exit.scenarios[k].map((id) => [id, 'stop'])) }; });
  const state = { plan: p, choices: ch, exit: { picks, ans, order: ['ladder', 'radar', 'bars'] }, answers: { vizpref: 2, vizwhy: 'Clear.' }, pageMs: { exit: 5000, 'exitcase:0': 40000, rank: 9000 } };
  const x = exitPerson(d, p.code, '2a', state), T = exitTable([x]);
  assert.equal(T.rows.length, 6); assert.deepEqual(T.cols, EXIT_COLS);
  assert(T.rows.every((r) => r[T.cols.indexOf('weakest_correct')] === 1 && r[T.cols.indexOf('scenario_decision')] === 'stop'));
  assert.deepEqual(exitPersonRow(x).slice(0, 4), ['bars', 'Clear.', 'ladder radar bars', 45000]);
  for (const c of [...EXIT_COLS.slice(1), ...exitPersonCols()]) assert(EXIT_CODEBOOK[c], 'codebook: ' + c);
  // Changing every exit answer changes no pay figure: pay is worked out from the choices alone.
  const pay = (st) => JSON.stringify(payout(d, STUDIES['2a'], p.arm, 'B', st.choices, null));
  const other = { ...state, exit: { ...state.exit, ans: Object.fromEntries(Object.entries(ans).map(([k, a]) => [k, { ...a, weakest: 'fit', base: 'stop', sc: {} }])) }, answers: { vizpref: 0, vizwhy: 'Other.' } };
  assert.equal(pay(other), pay(state));
  const S = exitSummary([x]); assert(S.forms.radar.suppressed && S.criteria.tr.suppressed);   // one person: every cell left out
});
test('exit: worked by hand: ties go to the earliest turn; C falls back to the highest readiness when none is at 5 or 6', () => {
  const sum = (q) => DIMS.reduce((a, k) => a + q.scores[k], 0), low = d.profiles.filter((q) => q.tr <= 4);
  // two technologies with the same value sum, advanced in turn order: A must be the earlier one
  const bySum = {}; for (const q of low) (bySum[sum(q)] ||= []).push(q);
  const top = Math.max(...Object.keys(bySum).filter((k) => bySum[k].length > 1).map(Number)), [t1, t2] = bySum[top];
  const others = low.filter((q) => sum(q) < top).slice(0, 4), seq = [t2, t1, ...others];   // t2 advanced first
  const ch = seq.map((q, i) => ({ ids: [q.id, d.profiles.find((z) => z.id !== q.id).id], profileId: q.id, presentation: i % 2 ? 'scored' : 'narrative', check: false }));
  const { cases } = pickCases(d, '2a', ch, { passedOver: false });
  assert.equal(cases[0].id, t2.id, 'tie: the earlier turn wins');
  const rest = seq.filter((q) => q.id !== cases[0].id && q.id !== cases[1].id), hiTr = Math.max(...rest.map((q) => q.tr));
  const want = rest.filter((q) => q.tr === hiTr).sort((a, b) => sum(a) - sum(b))[0];
  assert.equal(cases[2].id, want.id); assert(rest.every((q) => q.tr !== 5 && q.tr !== 6));
  return `C fell back to readiness ${hiTr}`;
});

// ---- Part A (6 Dec): agreement, strip, shelf and review (A8) ----
// The board code touches the page only when used; a stub document lets it render here.
globalThis.document ||= { addEventListener() {}, querySelector() { return null; } }; globalThis.addEventListener ||= () => {};
const BOARD = await import('../ui/board.js');
const TERMS = await import('../engine/terms.js');
const PAYCENTS = /R\s?\d[\d ]*\.\d\d(?![\dmk])/;
test('A8: within an arm, the strip differs between rounds only in the readiness word', () => {
  let k = 0;
  for (const s of Object.values(STUDIES)) for (const arm of ['rewarded', 'unrewarded']) {
    const all = s.weights.map((w) => TERMS.stripChips(s, arm, w));
    for (const c of all) { assert.deepEqual(c.filter((x) => x.k !== 'tr'), all[0].filter((x) => x.k !== 'tr')); assert.match(c.find((x) => x.k === 'tr').text, /^More ready: adds (nothing|some|a lot)$/); assert(c.every((x) => x.label && x.dir && x.effect && x.tip)); k++; }
    for (const w of s.weights) assert(!PAYCENTS.test(BOARD.stripHTML(TERMS.stripChips(s, arm, w))));
  }
  return `${k} strips, rand-free`;
});
test('A8: the unrewarded arm has no panel text or locked markup in its agreement, strip, round end or review', () => {
  for (const s of Object.values(STUDIES)) for (const w of s.weights) for (const st of s.strata) {
    const L = TERMS.agreementLines(s, 'unrewarded', st, w), C = TERMS.stripChips(s, 'unrewarded', w), H = BOARD.stripHTML(C);
    assert(!L.some((x) => x.k === 'hsv' || x.locked || /panel/i.test(JSON.stringify(x))));
    assert(!C.some((x) => x.locked || /panel/i.test(x.text))); assert(!/panel|lk/i.test(H));
    assert(TERMS.agreementLines(s, 'rewarded', st, w).some((x) => x.k === 'hsv' && x.locked));
  }
  const s = STUDIES['2a'], p = assign(SEED, s, 'B', 1, d), ch = simulate(d, s, p, WORLDS.contract, makeRng('a8u'));
  const R = TERMS.reviewRows('2a', 'unrewarded', 'B', payout(d, s, 'unrewarded', 'B', ch), ch.filter((c) => !c.check).map((c) => d.profiles[c.profileId]));
  assert(!R.rows.some((r) => r.k === 'hsv' || /panel/i.test(r.name + r.achieved)));
  return 'none in either study';
});
test('A8: bands change no pay figure', () => {
  const s = STUDIES['2a'], keep = JSON.parse(JSON.stringify(SET.expected?.bands || {})); let k = 0;
  for (let i = 0; i < 60; i++) for (const arm of s.arms) {
    const p = assign(SEED, s, 'B', i, d), ch = simulate(d, s, p, WORLDS.contract, makeRng('a8b' + i)), adv = ch.filter((c) => !c.check).map((c) => d.profiles[c.profileId]);
    const pay0 = payout(d, s, arm, 'B', ch), A = TERMS.reviewRows('2a', arm, 'B', pay0, adv);
    for (const fake of [{ tr: [-1e9, -1e9], cost: [-1e9, -1e9], hsv: [-1e9, -1e9] }, { tr: [1e9, 1e9], cost: [1e9, 1e9], hsv: [1e9, 1e9] }]) {
      SET.expected.bands['2a'] = { rewarded: fake, unrewarded: fake };
      const pay1 = payout(d, s, arm, 'B', ch), B2 = TERMS.reviewRows('2a', arm, 'B', pay1, adv);
      assert.deepEqual(pay1, pay0);
      assert.deepEqual(B2.rows.map((r) => r.amount), A.rows.map((r) => r.amount));
      assert.deepEqual([B2.fixed, B2.perf, B2.total, B2.start], [A.fixed, A.perf, A.total, A.start]);
      k++;
    }
    SET.expected.bands = JSON.parse(JSON.stringify(keep));
  }
  return `${k} sessions with bands pushed to every extreme: pay identical`;
});
test('A8: swapping every hidden rating changes nothing shown before the review (board, strip, shelf, agreement)', () => {
  const swapped = buildDesign(SEED), R = swapped.profiles.map((p) => p.rating).reverse(); swapped.profiles.forEach((p, i) => { p.rating = R[i]; });
  assert(swapped.profiles.some((p, i) => p.rating !== d.profiles[i].rating));
  const shelf = { label: 'Your portfolio this round', of: 17, kinds: [d.profiles[0].category, d.profiles[3].category] };
  let k = 0;
  for (let row = 0; row < d.rows.length; row++) for (const presentation of ['scored', 'narrative']) {
    const draw = (D) => BOARD.taskHTML({ left: D.profiles[D.rows[row][0]], right: D.profiles[D.rows[row][1]], presentation, shelf, bankMode: 'agreement', phase: 'choose' });
    const a = draw(d), b = draw(swapped);
    assert.equal(a, b, `row ${row} ${presentation}`); assert(!PAYCENTS.test(a), `rand on row ${row}`); k++;
  }
  // agreement lines and strip chips take no design at all, so no rating can reach them (checked by their signatures)
  assert.equal(TERMS.agreementLines.length, 4); assert.equal(TERMS.stripChips.length, 3);
  return `${k} choice screens identical; none shows a pay amount`;
});

// ---- Next phase card (6 Dec) ----
const CONTENT = await import('../engine/content.js');
test('next phase card: the six steps are identical on every turn and cover all six criteria', () => {
  const order = makeRng('x|next').shuffle(Object.keys(CONTENT.NEXT)), seen = new Set();
  assert.deepEqual([...Object.values(CONTENT.NEXT_CRIT)].sort(), ['tr', ...DIMS].sort());
  for (const row of d.rows) for (const id of row) for (const detail of [false, true]) {
    const h = BOARD.nextCard({ pr: d.profiles[id], s: 0, n: 'A', order, detail });
    seen.add([...h.matchAll(/data-do="nextpick" data-arg="0\|(\w+)"/g)].map((m) => m[1]).join(' '));
  }
  assert.equal(seen.size, 1); assert.equal([...seen][0], order.join(' '));
  return `${d.rows.length * 2} profiles, one list: ${[...seen][0]}`;
});
test('next phase card: the loader refuses a list with a criterion missing or doubled', () => {
  const ok = JSON.parse(readFileSync(new URL('../content/next-steps.json', import.meta.url), 'utf8'));
  assert.deepEqual(CONTENT.checkNextSteps(ok), []);
  const dbl = JSON.parse(JSON.stringify(ok)); dbl.steps[1].criterion = 'tr'; assert(CONTENT.checkNextSteps(dbl).some((x) => /2 steps for tr/.test(x)) && CONTENT.checkNextSteps(dbl).some((x) => /No step for stakeholder/.test(x)));
  const miss = JSON.parse(JSON.stringify(ok)); miss.steps.pop(); assert(CONTENT.checkNextSteps(miss).length);
  assert.equal(CONTENT.setNextSteps(dbl).ok, false); assert.equal(Object.keys(CONTENT.NEXT).length, 6);
  return 'doubled, missing and short lists refused';
});
test('next phase card: nothing on it can show before Lock in', () => {
  let k = 0;
  for (const row of d.rows) for (const chosen of [null, 0, 1]) for (const open of [null, 'next']) {
    const h = BOARD.taskHTML({ left: d.profiles[row[0]], right: d.profiles[row[1]], presentation: 'scored', phase: 'choose', chosen, open, detail: true, shelf: { label: 'x', of: 17, kinds: [] } });
    assert(!/data-do="next(pick|target|gets)"/.test(h)); k++;
  }
  const after = BOARD.taskHTML({ left: d.profiles[d.rows[0][0]], right: d.profiles[d.rows[0][1]], presentation: 'scored', phase: 'reflect', chosen: 1, open: 'next', detail: true, shelf: { label: 'x', of: 17, kinds: [] } });
  assert(/data-do="nextpick" data-arg="1\|/.test(after) && !/data-arg="0\|/.test(after.match(/class="cell wide nx"[\s\S]*?<\/div><\/div><\/div>/)?.[0] || ''));
  return `${k} screens before Lock in, no card control; after Lock in, the card is for the advanced side only`;
});
test('next phase card: target options never go below the current level, and the current level is marked', () => {
  for (let tr = 1; tr <= 9; tr++) { const L = BOARD.targetLevels(tr); assert.equal(L[0], tr); assert.equal(L.at(-1), 9); assert(L.every((x) => x >= tr)); }
  for (const p of d.profiles) { const h = BOARD.nextCard({ pr: p, s: 0, n: 'A', detail: true }), lv = [...h.matchAll(/data-do="nexttarget" data-arg="0\|(\d+)"/g)].map((m) => +m[1]); assert.equal(Math.min(...lv), p.tr); assert(h.includes(`${p.tr} (now)`)); }
  return 'readiness 1 to 9 and every profile';
});
test('next phase card: changing card answers changes no pay figure', () => {
  let k = 0;
  for (const s of Object.values(STUDIES)) for (let i = 0; i < 40; i++) for (const arm of s.arms) {
    const p = assign(SEED, s, s.strata[0], i, d), ch = simulate(d, s, p, WORLDS.contract, makeRng('np' + i)), rng = makeRng('np2' + i);
    const changed = ch.map((c) => ({ ...c, reflected: true, next: { 0: rng.shuffle(Object.keys(CONTENT.NEXT)).slice(0, 3), 1: [] }, target: { 0: 9, 1: 9 }, gets: { 0: 'no', 1: 'yes' }, detailShown: 1, reflectMs: 9999 }));
    assert.deepEqual(payout(d, s, arm, s.strata[0], changed), payout(d, s, arm, s.strata[0], ch)); k++;
  }
  return `${k} sessions, pay identical`;
});

// ---- Visual form split (6 Dec, settled) ----
test('visual form split: forms differ by at most one pair within each stratum and arm; both people in a pair share a form', () => {
  let worst = 0;
  for (const S of Object.values(STUDIES)) for (const st of S.strata) {
    const c = {};
    for (let i = 0; i < 3000; i++) {
      const p = assign(SEED, S, st, i, d, { split: true, viz: true }), k = p.arm;
      c[k] ||= { radar: 0, bars: 0 }; c[k][p.vizForm]++;
      const mate = i - (i % yokeSize(S)); assert.equal(assign(SEED, S, st, mate, d, { split: true, viz: true }).vizForm, p.vizForm);
      for (const v of Object.values(c)) worst = Math.max(worst, Math.abs(v.radar - v.bars));
    }
  }
  assert(worst <= 1, `forms differ by ${worst}`);
  assert.equal(vizForm(SEED, STUDIES['2a'], 5, false), 'radar'); assert.equal(assign(SEED, STUDIES['2a'], 'B', 0, d, { viz: false }).vizForm, 'radar');
  return `largest gap at any point: ${worst} person (one pair split across arms)`;
});
test('visual form split: the four combinations with rating frequency are balanced over 10 000 people', () => {
  const out = [];
  for (const S of Object.values(STUDIES)) { const c = {}; for (let i = 0; i < 10000; i++) { const p = assign(SEED, S, S.strata[0], i, d, { split: true, viz: true }); const k = p.ratingFreq + '/' + p.vizForm; c[k] = (c[k] || 0) + 1; }
    const v = Object.values(c); assert.equal(v.length, 4); assert(Math.max(...v) - Math.min(...v) <= 4 * yokeSize(S), JSON.stringify(c)); out.push(`${S.id} ${Object.entries(c).map(([k, n]) => `${k} ${n}`).join(', ')}`); }
  return out.join(' | ');
});
test('visual form split: bars show each score as a number and a bar, with no radar anywhere on the board', () => {
  const row = d.rows[0], o = { left: d.profiles[row[0]], right: d.profiles[row[1]], presentation: 'scored' };
  for (const phase of ['choose', 'reflect']) {
    const bars = BOARD.taskHTML({ ...o, viz: 'bars', phase, chosen: phase === 'reflect' ? 0 : null }), rad = BOARD.taskHTML({ ...o, viz: 'radar', phase, chosen: phase === 'reflect' ? 0 : null });
    assert(/-radar" hidden>/.test(bars) && !/class="rbox"/.test(bars) && (bars.match(/class="sbar"/g) || []).length === 10);
    assert(/class="rbox"/.test(rad) && !/class="sbar"/.test(rad));
  }
  return '10 bars, no radar box, before and after Lock in';
});

// ---- Matched pairs and the Study 2b reference (6 Dec, settled) ----
test('pairs: pair_agreement is the share of paid turns where the two arms chose the same; the pair view lists the others', () => {
  const S2 = STUDIES['2a'], a = assign(SEED, S2, 'B', 0, d), b = assign(SEED, S2, 'B', 1, d); assert.equal(a.pair, b.pair); assert.notEqual(a.arm, b.arm);
  const mk = (p, w) => ({ code: p.code, study: '2a', st: 'B', pair: p.pair, arm: p.arm, ch: simulate(d, S2, p, w, makeRng('pr' + p.code)) });
  const A = mk(a, WORLDS.contract), B = mk(b, WORLDS.social), T = roundTable(d, [A, B]), col = T.cols.indexOf('pair_agreement');
  const V = pairTurns(d, A, B), paid = A.ch.filter((c) => !c.check).length;
  assert.equal(V.turns, paid); assert.equal(V.differ.length, A.ch.filter((c, i) => !c.check && c.profileId !== B.ch[i].profileId).length);
  const byRound = T.rows.filter((r) => r[0] === A.code).map((r) => r[col]); assert(byRound.every((v) => v !== ''));
  const S = pairSummary([A, B]); assert.equal(S.pairs, 1); assert.equal(S.differ, V.differ.length);
  const same = pairTurns(d, A, { ...A, arm: B.arm }); assert.equal(same.differ.length, 0); assert.equal(same.agree, 1);
  return `agreement ${Math.round(V.agree * 100)}% of ${V.turns} turns; by round ${byRound.join(', ')}%`;
});
test('pairs: Study 2b reference range comes from rates only, and is suppressed under five people', () => {
  const S2 = STUDIES['2a'], ppl = Array.from({ length: 8 }, (_, i) => { const p = assign(SEED, S2, 'A', i * 2 + 1, d); return { code: p.code, st: 'A', arm: p.arm, ch: simulate(d, S2, p, WORLDS.contract, makeRng('ref' + i)) }; });
  const R = referenceRange(d, ppl), few = referenceRange(d, ppl.slice(0, 3));
  for (const k of Object.keys(R)) for (const w of Object.keys(R[k])) { const z = R[k][w]; assert(z.lo <= z.hi && z.people >= 5); }
  assert(Object.values(few).every((o) => Object.values(o).every((z) => z.suppressed && z.lo == null)));
  assert(Object.keys(followByWeight(d, ppl[0]).tr).length >= 2);
  return 'ranges from 8 people; 3 people suppressed';
});

// ---- Part D timing and the pilot report (6 Dec) ----
const REPORT = await import('../engine/report.js');
test('pilot report: every section has counts, cells under five people are left out, main-study sessions are ignored', () => {
  const S2 = STUDIES['2a'], mk = (i, phase) => { const p = assign(SEED, S2, 'B', i, d, { split: true, viz: true }), r = makeRng('rep' + i), ch = simulate(d, S2, p, WORLDS.contract, r).map((c, t) => ({ ...c, rt: 4000 + 100 * t, reflected: true, reflectMs: 6000, cardItemMs: { steps: 3000, target: 5000 } }));
    let kinds = []; for (const c of ch) { c.shelfBefore = [...kinds]; kinds.push(d.profiles[c.profileId].category); }
    return { code: p.code, study: '2a', phase, st: 'B', arm: p.arm, pair: p.pair, freq: p.ratingFreq, viz: p.vizForm, ch, pageMs: { welcome: 30000, consent: 120000, rank: 50000 + i, 'exitcase:0': 60000, 'task:0:0': 9000 }, agree: { 0: { attempts: 1 + (i % 2), help: i % 3 } } }; };
  const R = REPORT.pilotReport(d, [...Array.from({ length: 24 }, (_, i) => mk(i, 'pilot')), ...Array.from({ length: 6 }, (_, i) => mk(100 + i, 'main'))]);
  assert.equal(R.people, 24);
  assert(!R.freq.every.suppressed && R.freq.every.people[0] >= 5 && R.freq.quarter.diff != null);
  assert(!R.viz.radar.suppressed && R.viz.bars.turnMs > 0);
  assert(R.shelf.share >= 0 && R.shelf.chance > 0 && R.shelf.turns > 0);
  assert(R.agreement.meanAttempts === 1.5 && R.agreement.people === 24);
  assert(R.arms.pairs === 12 && R.arms.share != null);
  const T = R.timing['2a']; assert(T.pages.rank.median >= 50000 && T.card.target.median === 5000 && T.projected > 0 && T.exit.median === 60000);
  const tiny = REPORT.pilotReport(d, Array.from({ length: 4 }, (_, i) => mk(i, 'pilot')));
  assert(tiny.freq.every.suppressed && tiny.agreement.suppressed && tiny.shelf.suppressed && tiny.timing['2a'].total.median == null);
  return `24 pilot people: arms differed on ${Math.round(R.arms.share * 100)}% of matched turns; 4 people: all suppressed`;
});

// ---- Case wording (6 Dec) ----
test('wording: no verdict words or "only" in evidence; no "Under way" fact repeated; no regulator in stakeholder texts', () => {
  const E = JSON.parse(readFileSync(new URL('../content/evidence.json', import.meta.url), 'utf8')), all = [], under = [];
  assert.deepEqual(E.labels, ['Done', 'Under way', 'Missing']);
  for (const [dim, lv] of Object.entries(E.texts)) for (const vs of Object.values(lv)) for (const f of vs) {
    const t = f.join(' '); all.push(t); under.push(f[1].trim().toLowerCase());
    assert(!/\b(only|good|fair|promising|strong|weak)\b/i.test(t), t);
    if (dim === 'stakeholder') assert(!/regulator/i.test(t), t);
  }
  assert.equal(new Set(under).size, under.length, 'an Under way fact appears twice');
  return `${all.length} texts checked`;
});
test('wording: every kind description ends with the shared closing sentence', () => {
  for (const [k, t] of Object.entries(CONTENT.KIND_INFO)) assert(t.endsWith(' ' + CONTENT.KIND_CLOSE), k);
  return `${Object.keys(CONTENT.KIND_INFO).length} kinds`;
});
console.log('\n' + n + ' tests passed');
