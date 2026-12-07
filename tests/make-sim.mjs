// Makes the simulated numbers the console shows. Run: node tests/make-sim.mjs
import { writeFileSync } from 'node:fs';
import { buildDesign } from '../engine/design.js';
import { STUDIES, SEED, QUOTA, DIMS } from '../engine/config.js';
import { assign } from '../engine/assign.js';
import { simulate, WORLDS, hsv, fitLogit, wtp } from '../engine/sim.js';
import { makeRng } from '../engine/rng.js';
const d = buildDesign(SEED), r1 = (x) => Math.round(x * 10) / 10;
const s2a = STUDIES['2a'], s2b = STUDIES['2b'];
const PRES = ['scored', 'narrative'], W = s2a.weights, ST = s2a.strata;

function people(world, study, quota, tag) {
  const all = []; let pid = 0;
  for (const [st, n] of quota) for (let i = 0; i < n; i++) { pid++; const plan = assign(SEED, study, st, i, d); all.push({ pid, st, arm: plan.arm, ch: simulate(d, study, plan, world, makeRng([tag, st, i].join('|'))).filter((c) => !c.check) }); }
  return all;
}
function cells(pp, weights, arms) {
  const out = {};
  for (const arm of arms) for (const w of weights) for (const pr of PRES) {
    const X = [], C = [];
    for (const p of pp) if (p.arm === arm) for (const c of p.ch) if (c.weight === w && c.presentation === pr) { const a = d.profiles[c.chosen], b = d.profiles[c.other]; X.push([(a.cost - b.cost) / 1000, a.tr - b.tr, hsv(a) - hsv(b)]); C.push(p.pid); }
    const f = fitLogit(X, C); out[[arm, w, pr]] = { hsv: wtp(f, 2), tr: wtp(f, 1) };
  }
  return out;
}
const comb = (c, terms) => { let e = 0, v = 0; for (const [k, m] of terms) { e += m * c[k].hsv.est; v += m * m * c[k].hsv.se ** 2; } return [r1(e), r1(Math.sqrt(v))]; };
function contrasts(c, weights, arms) {
  const hi = weights.at(-1), slope = [], sc = (arm, sg) => weights.flatMap((w) => [[[arm, w, 'scored'], sg / weights.length], [[arm, w, 'narrative'], -sg / weights.length]]);
  for (const a of arms) for (const p of PRES) slope.push([[a, hi, p], 1 / 0.9 / arms.length / 2], [[a, 0, p], -1 / 0.9 / arms.length / 2]);
  const o = { slope: comb(c, slope), scoreUn: comb(c, sc('unrewarded', 1)) };
  if (arms.includes('rewarded')) { o.scoreRe = comb(c, sc('rewarded', 1)); o.inter = comb(c, [...sc('rewarded', 1), ...sc('unrewarded', -1)]); }
  return o;
}
const results = {};
for (const [key, world] of Object.entries(WORLDS)) {
  const pp = people(world, s2a, Object.entries(QUOTA).map(([k, q]) => [k, q.target]), 'res' + key);
  const c = cells(pp, W, s2a.arms);
  const dose = {};
  for (const a of s2a.arms) dose[a] = W.map((w) => comb(c, PRES.map((p) => [[a, w, p], 0.5])));
  const tr = W.map((w) => { let e = 0, v = 0; for (const a of s2a.arms) for (const p of PRES) { const m = s2a.arms.length * PRES.length; e += c[[a, w, p]].tr.est / m; v += c[[a, w, p]].tr.se ** 2 / m / m; } return [r1(e), r1(Math.sqrt(v))]; });
  const strata = {}; for (const st of Object.keys(QUOTA)) strata[st] = contrasts(cells(pp.filter((p) => p.st === st), W, s2a.arms), W, s2a.arms);
  const X = [], C = []; for (const p of pp) for (const ch of p.ch) { const a = d.profiles[ch.chosen], b = d.profiles[ch.other]; X.push([(a.cost - b.cost) / 1000, a.tr - b.tr, ...DIMS.map((k) => a.scores[k] - b.scores[k])]); C.push(p.pid); }
  const f = fitLogit(X, C); const parts = ['tr', ...DIMS].map((k, i) => { const q = wtp(f, i + 1); return [k, r1(q.est), r1(q.se)]; });
  const pb = people(world, s2b, [['P', 20]], '2b' + key); const field = contrasts(cells(pb, s2b.weights, s2b.arms), s2b.weights, s2b.arms);
  const att = {}; for (const a of s2a.arms) for (const w of W) { let shown = 0; const op = Object.fromEntries(DIMS.map((k) => [k, 0])), ms = { ...op }; for (const p of pp) if (p.arm === a) for (const ch of p.ch) if (ch.weight === w && ch.presentation === 'narrative') { shown += 2; for (const o of ch.opens) { op[o.dim]++; ms[o.dim] += o.ms; } } att[a + w] = DIMS.map((k) => [Math.round(100 * op[k] / shown), r1(ms[k] / op[k] / 1000)]); }
  results[key] = { dose, tr, contrasts: contrasts(c, W, s2a.arms), strata, parts, field, att };
}
// Fieldwork, day 34 of a planned 60. Invented arrivals, real assignment engine.
const rng = makeRng(SEED + '|field'); const DAYS = 34;
const rate = { B: 0.6, C: 0.55 }; const flow = Array.from({ length: DAYS }, () => ({ started: 0, completed: 0, expired: 0, excluded: 0 }));
const recs = []; const idx = Object.fromEntries(ST.map((s) => [s, 0]));
for (let day = 0; day < DAYS; day++) for (const st of ST) {
  let k = Math.floor(rate[st] * (day % 7 > 4 ? 0.35 : 1.2) * (0.6 + 0.8 * rng.next()) + rng.next()); 
  while (k-- > 0) { const plan = assign(SEED, s2a, st, idx[st]++, d); const u = rng.next(); const status = day > 30 && u < 0.3 ? 'progress' : u < 0.09 ? 'expired' : u < 0.125 ? 'excluded' : 'completed'; const mins = (st === 'B' ? 52 : 49) + 7 * rng.normal(); recs.push({ st, day, arm: plan.arm, order: plan.order.join('-'), firsts: plan.blocks.map((b) => b.first[0]).join(''), status, mins: Math.round(Math.max(30, mins) * 10) / 10 }); flow[day].started++; if (status !== 'progress') flow[day][status]++; }
}
const done = recs.filter((r) => r.status === 'completed'); const q = (xs, p) => { const s = xs.slice().sort((a, b) => a - b); const h = (s.length - 1) * p, l = Math.floor(h); return r1(s[l] + (s[Math.min(l + 1, s.length - 1)] - s[l]) * (h - l)); };
const field = {
  day: DAYS, planned: 60, flow,
  quota: Object.fromEntries(ST.map((st) => [st, Object.fromEntries(s2a.arms.map((a) => [a, done.filter((r) => r.st === st && r.arm === a).length]))])),
  progress: recs.filter((r) => r.status === 'progress').length, median: q(done.map((r) => r.mins), 0.5),
  medianByDay: flow.map((_, i) => { const x = done.filter((r) => r.day <= i && r.day > i - 7).map((r) => r.mins); return x.length ? q(x, 0.5) : null; }),
  balance: Object.fromEntries(ST.map((st) => [st, Object.fromEntries(s2a.arms.map((a) => [a, W.map((w) => recs.filter((r) => r.st === st && r.arm === a && +r.order.split('-')[0] === w).length)]))])),
  firstScored: Object.fromEntries(ST.map((st) => { const x = recs.filter((r) => r.st === st).map((r) => r.firsts).join(''); return [st, Math.round(100 * [...x].filter((c) => c === 's').length / x.length)]; })),
  times: Object.fromEntries(ST.map((st) => { const x = done.filter((r) => r.st === st).map((r) => r.mins); return [st, { n: x.length, min: Math.min(...x), q1: q(x, 0.25), med: q(x, 0.5), q3: q(x, 0.75), max: Math.max(...x) }]; })),
  quality: Object.fromEntries(Object.entries({ 'Attention check failed': [4.1, 3.8, 3.6, 4.4], 'Needed a second try at the pay question': [11.2, 12.9, 13.8, 9.7], 'Left during the block': [2.6, 2.4, 2.2, 2.9], 'Left the browser tab': [7.5, 7.9, 8.1, 7.2] }).map(([k, v]) => [k, Object.fromEntries(W.map((w, i) => [w + '%', v[i % v.length]]))])),
  checkFail: 4.0, attention: DIMS.map((k, i) => [k, [58, 49, 55, 66, 61][i]]),
};
writeFileSync(new URL('../engine/simdata.json', import.meta.url), JSON.stringify({ results, field }));
for (const k in results) console.log(k, JSON.stringify(results[k].contrasts), JSON.stringify(results[k].dose), JSON.stringify(results[k].field)); console.log(field.quota, recs.length, field.progress, field.balance[ST[0]], field.times);
