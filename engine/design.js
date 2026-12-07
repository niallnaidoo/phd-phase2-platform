// Builds and checks the design matrix. In the real study the matrix is made offline and only loaded and checked here.
import { makeRng } from './rng.js';
import { DIMS, SET, STUDIES } from './config.js';

const XL = SET.levels || { bonus: [0, 300, 600, 900], budget: [500000, 1000000, 1500000, 2000000] };
const LEVELS = { tr: [3, 4, 5, 6], dim: [2, 4, 6, 8], cost: [100000, 200000, 300000, 400000], bonus: XL.bonus, budget: XL.budget };
// Budget (Niall, 6 Dec, "budget as context"): with budgetScope "pair" (the default) the budget is a setting of the turn,
// the same for both technologies in a pair, at two levels (tight, ample), dealt to the pairs after the design is built.
// "profile" is the old behaviour: budget as one more attribute of each profile, in the design matrix.
export const BUDGET_SCOPE = !SET.budgetVaries ? 'off' : SET.budgetScope === 'profile' ? 'profile' : 'pair';
// Export label for a budget: tight or ample from settings.budgetLabels; default for the unvaried budget (checks, practice). Never shown to participants.
export const budgetLevel = (b) => (b == null || b === '' ? '' : SET.budgetLabels?.[b] || 'default');
export const BUDGET_LEVELS = BUDGET_SCOPE === 'pair' ? XL.budget.map((b) => budgetLevel(b)) : [];
// Extension attributes, each set independently of the rest: a cash bonus to the person (moneyAttr) and, in the old profile scope, the project's budget.
export const EXTRA = [SET.moneyAttr && 'bonus', BUDGET_SCOPE === 'profile' && 'budget'].filter(Boolean);
const COLS = 7 + EXTRA.length; // tr, five dimensions, extras (higher is better), cost last
export const CATEGORIES = ['Small-molecule medicine', 'Biologic', 'Medical device', 'In vitro diagnostic', 'Cell or gene therapy', 'Medical software', 'Digital therapeutic', 'Traditional medicine'];

const dominates = (a, b) => { // a is better or equal on every attribute
  for (let k = 0; k < COLS - 1; k++) if (a[k] < b[k]) return false;
  return a[COLS - 1] <= b[COLS - 1];
};
export const vector = (p) => [p.tr, ...DIMS.map((d) => p.scores[d]), ...EXTRA.map((k) => p[k]), p.cost];
const plain = { bonus: 0, budget: SET.budget || 1000000 };
export const pairDominated = (p, q) => dominates(vector(p), vector(q)) || dominates(vector(q), vector(p));

function logdet(M) {
  const A = M.map((r) => r.slice()); let s = 0;
  for (let i = 0; i < A.length; i++) {
    if (A[i][i] <= 1e-9) return -1e9;
    s += Math.log(A[i][i]);
    for (let j = i + 1; j < A.length; j++) { const f = A[j][i] / A[i][i]; for (let k = i; k < A.length; k++) A[j][k] -= f * A[i][k]; }
  }
  return s;
}
// Each study has its own paid pairs (Part C, 6 Dec): one set per cell (reward level x presentation), perCell pairs a set.
// Study 2a: 3 x 2 = 6 sets of 8 (48 pairs). Study 2b: 2 x 2 = 4 sets of 6 (24 pairs), built on its own, not sliced from 2a.
// Profiles and rows are numbered across both parts: 2a first (rows 0 to 47), then 2b, then checks and practice.
const partOf = (st) => ({ pairs: st.weights.length * 2 * st.perCell, sets: st.weights.length * 2 });
export function buildDesign(seed) {
  const order = Object.values(STUDIES).sort((a, b) => partOf(b).pairs - partOf(a).pairs);   // the largest study keeps the original seed
  const profiles = [], rows = [], parts = {}, setsBy = {}, budgets = [];
  let noise = null;
  order.forEach((st, k) => {
    const { pairs, sets } = partOf(st), from = rows.length, P = buildPart(makeRng(seed + '|design' + (k ? '|' + st.id : '')), pairs, sets);
    const offset = profiles.length;
    P.profiles.forEach((q) => { q.id += offset; profiles.push(q); });
    for (let t = 0; t < pairs; t++) rows.push([offset + 2 * t, offset + 2 * t + 1]);
    setsBy[st.id] = P.sets.map((s) => s.map((t) => t + from));
    if (BUDGET_SCOPE === 'pair') dealBudgets(P.profiles, P.sets, makeRng(seed + '|budget' + (k ? '|' + st.id : ''))).forEach((b) => budgets.push(b));
    parts[st.id] = { from, pairs };
    noise ??= P.noise;
  });
  const pairs = rows.length, plainP = { ...plain };
  // attention checks: one clearly better profile. Kept apart from the paid design.
  const checks = [];
  for (let c = 0; c < 4; c++) {
    const hi = { tr: 6, scores: Object.fromEntries(DIMS.map((d) => [d, 8])), cost: 100000 }, lo = { tr: 3, scores: Object.fromEntries(DIMS.map((d) => [d, 2])), cost: 400000 };
    const a = profiles.length; profiles.push({ id: a, version: 1, rating: 800, variant: c % 2, category: CATEGORIES[c + 2], ...plainP, ...hi });
    profiles.push({ id: a + 1, version: 1, rating: 200, variant: (c + 1) % 2, category: CATEGORIES[c + 4], ...plainP, ...lo });
    checks.push(rows.length); rows.push([a, a + 1]);
  }
  // practice pairs, never used again in the paid tasks
  const practice = [[[5, [6, 4, 6, 2, 4], 300000], [3, [4, 8, 6, 6, 4], 200000]], [[4, [8, 4, 2, 6, 6], 400000], [6, [2, 4, 4, 4, 8], 300000]]].map((pair, n) => {
    const ids = pair.map(([tr, sc, cost], i) => { const id = profiles.length; profiles.push({ id, version: 1, rating: 500, variant: i, category: CATEGORIES[n * 2 + i + 1], ...plainP, tr, cost, scores: Object.fromEntries(DIMS.map((x, k) => [x, sc[k]])) }); return id; });
    rows.push(ids); return rows.length - 1;
  });
  // sets: Study 2a's (kept under this name for older callers); setsFor(study) gives each study its own.
  return { profiles, rows, sets: setsBy['2a'] || Object.values(setsBy)[0], setsBy, parts, checks, practice, pairs, noise, budgets: BUDGET_SCOPE === 'pair' ? budgets : null };
}
export const setsFor = (design, studyId) => design.setsBy?.[studyId] || design.sets;
// One study's paid pairs: profiles numbered from 0, rows [2t, 2t + 1], sets as lists of t.
function buildPart(rng, pairs, sets) {
  const n = pairs * 2, lv = [LEVELS.tr, ...DIMS.map(() => LEVELS.dim), ...EXTRA.map((k) => LEVELS[k]), LEVELS.cost];
  const code = lv.map(() => rng.shuffle(Array.from({ length: n }, (_, i) => i % 4)));   // every level equally often
  const z = (k, i) => (code[k][i] - 1.5) / 1.118;
  const vec = (i) => code.map((c, k) => lv[k][c[i] % lv[k].length]);
  const bad = () => { let b = 0; for (let t = 0; t < pairs; t++) { const a = vec(2 * t), c = vec(2 * t + 1); if (dominates(a, c) || dominates(c, a)) b++; } return b; };
  const info = () => { const M = Array.from({ length: COLS }, () => Array(COLS).fill(0)); for (let t = 0; t < pairs; t++) { const d = code.map((_, k) => z(k, 2 * t) - z(k, 2 * t + 1)); for (let a = 0; a < COLS; a++) for (let b = 0; b < COLS; b++) M[a][b] += d[a] * d[b] / pairs; } return M; };
  // composite health system value must also be separable from readiness and cost
  const score = () => { const M = info(); return logdet(M) - 6 * bad(); };
  let best = score();
  for (let it = 0; it < 30000; it++) {
    const k = rng.int(COLS), i = rng.int(n), j = rng.int(n);
    if (code[k][i] === code[k][j]) continue;
    [code[k][i], code[k][j]] = [code[k][j], code[k][i]];
    const s = score();
    if (s >= best) best = s; else [code[k][i], code[k][j]] = [code[k][j], code[k][i]];
  }
  const profiles = Array.from({ length: n }, (_, i) => {
    const v = vec(i);
    return { id: i, version: 1, tr: v[0], scores: Object.fromEntries(DIMS.map((d, k) => [d, v[k + 1]])), ...plain, ...Object.fromEntries(EXTRA.map((k, j) => [k, v[6 + j]])), cost: v[COLS - 1], variant: i % 2, category: null };
  });
  // Kinds of technology are balanced (C8): each kind equally often, and equally often first and second in a pair.
  // The two profiles of a pair are never the same kind.
  const deal = () => rng.shuffle(Array.from({ length: pairs }, (_, i) => CATEGORIES[i % CATEGORIES.length]));
  const firsts = deal(), seconds = deal();
  for (let t = 0; t < pairs; t++) if (seconds[t] === firsts[t]) { const u = seconds.findIndex((k, j) => k !== firsts[t] && seconds[t] !== firsts[j]); [seconds[t], seconds[u]] = [seconds[u], seconds[t]]; }
  firsts.forEach((k, t) => { profiles[2 * t].category = k; profiles[2 * t + 1].category = seconds[t]; });
  // hidden rating: latent mean plus noise, reliability 0.6 (share of variance), stored in hundredths
  const latent = profiles.map((p) => DIMS.reduce((s, d) => s + p.scores[d], 0) / 5);
  const mean = latent.reduce((a, b) => a + b) / n, sd = Math.sqrt(latent.reduce((s, x) => s + (x - mean) ** 2, 0) / n);
  // the noise is made uncorrelated with the latent score and scaled, so the sample reliability is 0.6 and not just its expectation
  let e = latent.map(() => rng.normal());
  const em = e.reduce((a, b) => a + b) / n; e = e.map((x) => x - em);
  const slope = e.reduce((s, x, i) => s + x * (latent[i] - mean), 0) / (n * sd * sd);
  e = e.map((x, i) => x - slope * (latent[i] - mean));
  const es = Math.sqrt(e.reduce((s, x) => s + x * x, 0) / n), noise = sd * Math.sqrt(0.4 / 0.6);
  profiles.forEach((p, i) => { p.rating = Math.max(100, Math.min(1000, Math.round(100 * (latent[i] + noise * e[i] / es)))); });
  const rows = Array.from({ length: pairs }, (_, t) => [2 * t, 2 * t + 1]);
  // deal the pairs into sets so the sets have similar average pay
  const gap = (t) => profiles[2 * t].tr + profiles[2 * t + 1].tr + (profiles[2 * t].rating + profiles[2 * t + 1].rating) / 100 - (profiles[2 * t].cost + profiles[2 * t + 1].cost) / 100000;
  const sorted = rows.map((_, t) => t).sort((a, b) => gap(a) - gap(b));
  const out = Array.from({ length: sets }, () => []);
  sorted.forEach((t, i) => { const r = Math.floor(i / sets), c = i % sets; out[r % 2 ? sets - 1 - c : c].push(t); });
  const shuffled = out.map((s) => rng.shuffle(s));
  return { profiles, sets: shuffled, noise };
}

// ---- Budget per pair (budgetScope "pair") ----
// What budget level is balanced against: for each of readiness, the five value criteria and cost, the pair's difference
// (first minus second, in design order), its size, and the pair's mean level.
const BUDGET_AGAINST = ['tr', ...DIMS, 'cost'];
const attr = (p, k) => (k === 'tr' ? p.tr : k === 'cost' ? p.cost : p.scores[k]);
export function budgetFeatures(profiles, t) {
  const a = profiles[2 * t], b = profiles[2 * t + 1], out = {};
  for (const k of BUDGET_AGAINST) { const x = attr(a, k), y = attr(b, k); out[k + ' difference'] = x - y; out[k + ' gap'] = Math.abs(x - y); out[k + ' mean'] = (x + y) / 2; }
  return out;
}
const corr = (x, y) => { const n = x.length, mx = x.reduce((s, v) => s + v, 0) / n, my = y.reduce((s, v) => s + v, 0) / n; let a = 0, b = 0, c = 0; for (let i = 0; i < n; i++) { a += (x[i] - mx) * (y[i] - my); b += (x[i] - mx) ** 2; c += (y[i] - my) ** 2; } return b && c ? a / Math.sqrt(b * c) : 0; };
// Correlation of budget level (0 tight, 1 ample) with every feature, over the paid pairs.
export function budgetCorrelations(profiles, pairBudget, pairs) {
  const ts = Array.from({ length: pairs }, (_, t) => t), lo = Math.min(...ts.map((t) => pairBudget[t])), level = ts.map((t) => (pairBudget[t] === lo ? 0 : 1));
  const F = ts.map((t) => budgetFeatures(profiles, t));
  return Object.fromEntries(Object.keys(F[0]).map((k) => [k, corr(level, F.map((f) => f[k]))]));
}
// Each set is balanced as a whole: every study now has its own sets (Part C), so no study uses part of a set.
const segments = (len) => [[0, len]];
function dealBudgets(profiles, sets, rng) {
  const [tight, ample] = XL.budget, pairs = profiles.length / 2; let pb = Array(pairs);
  // start: each segment of each set half tight, half ample (odd segments alternate which level gets the extra one)
  const start = () => { let odd = 0; for (const s of sets) for (const [a, b] of segments(s.length)) { const n = b - a, half = n % 2 ? Math.floor(n / 2) + (odd++ % 2) : n / 2; rng.shuffle(s.slice(a, b)).forEach((t, i) => { pb[t] = i < half ? tight : ample; }); } };
  start();
  const F = Array.from({ length: pairs }, (_, t) => budgetFeatures(profiles, t)), keys = Object.keys(F[0]);
  const z = Object.fromEntries(keys.map((k) => { const v = F.map((f) => f[k]), m = v.reduce((s, x) => s + x, 0) / pairs, sd = Math.sqrt(v.reduce((s, x) => s + (x - m) ** 2, 0) / pairs) || 1; return [k, v.map((x) => (x - m) / sd)]; }));
  // the level is centred within every segment, so a swap keeps its mean; the score is the largest correlation, then the sum of squares
  const score = () => { const lv = pb.map((b) => (b === tight ? -1 : 1)), m = lv.reduce((s, x) => s + x, 0) / pairs, sd = Math.sqrt(lv.reduce((s, x) => s + (x - m) ** 2, 0) / pairs); const r = keys.map((k) => z[k].reduce((s, x, t) => s + x * (lv[t] - m), 0) / pairs / sd); return [Math.max(...r.map(Math.abs)), r.reduce((s, x) => s + x * x, 0)]; };
  const swaps = sets.flatMap((s) => segments(s.length).map(([a, b]) => s.slice(a, b)));
  const climb = (n) => { let best = score(); for (let it = 0; it < n; it++) {
    const seg = swaps[rng.int(swaps.length)], i = seg[rng.int(seg.length)], j = seg[rng.int(seg.length)];
    if (pb[i] === pb[j]) continue;
    [pb[i], pb[j]] = [pb[j], pb[i]];
    const s = score();
    if (s[0] < best[0] - 1e-12 || (s[0] <= best[0] + 1e-12 && s[1] <= best[1])) best = s; else [pb[i], pb[j]] = [pb[j], pb[i]];
  } return best; };
  // Small designs have coarse correlations, so if the first climb ends at 0.15 or above, fresh starts are tried and the best kept.
  let best = climb(20000), keep = [...pb];
  for (let r = 0; r < 6 && best[0] >= 0.15; r++) { start(); const b = climb(4000); if (b[0] < best[0] - 1e-12 || (b[0] <= best[0] + 1e-12 && b[1] < best[1])) { best = b; keep = [...pb]; } }
  pb = keep;
  pb.forEach((b, t) => { profiles[2 * t].budget = b; profiles[2 * t + 1].budget = b; });
  return pb;
}
// What the build prints: budget level counts per set and per Study 2b prefix, and the largest correlation.
export function budgetReport(d) {
  if (!d.budgets) return null;
  const lab = (b) => budgetLevel(b), count = (ts) => { const c = {}; for (const t of ts) c[lab(d.budgets[t])] = (c[lab(d.budgets[t])] || 0) + 1; return c; };
  // correlations within each study's own pairs
  const byStudy = Object.fromEntries(Object.entries(d.parts || { '2a': { from: 0, pairs: d.pairs } }).map(([sid, { from, pairs }]) => {
    const R = budgetCorrelations(d.profiles.slice(2 * from, 2 * (from + pairs)), d.budgets.slice(from, from + pairs), pairs), worst = Object.entries(R).reduce((a, b) => (Math.abs(b[1]) > Math.abs(a[1]) ? b : a));
    return [sid, { sets: setsFor(d, sid).map((s) => count(s)), correlations: R, largest: { feature: worst[0], r: worst[1] } }];
  }));
  const all = Object.values(byStudy).reduce((a, b) => (Math.abs(b.largest.r) > Math.abs(a.largest.r) ? b : a));
  const same = d.rows.slice(0, d.pairs).every(([a, b], t) => d.profiles[a].budget === d.profiles[b].budget && d.profiles[a].budget === d.budgets[t]);
  const others = d.rows.slice(d.pairs).flat().every((id) => d.profiles[id].budget === (SET.budget || 1000000));
  return { byStudy, largest: all.largest, sameInPair: same, checksAndPracticeDefault: others };
}
export function validateDesign(d) {
  const per = Object.fromEntries(Object.entries(d.parts || {}).map(([sid, { from, pairs }]) => [sid, validatePart(d, d.rows.slice(from, from + pairs))]));
  return { ...validatePart(d, d.rows.slice(0, d.pairs)), perStudy: per };
}
function validatePart(d, paid) {
  const dominated = paid.filter(([a, b]) => pairDominated(d.profiles[a], d.profiles[b])).length;
  const count = {};
  for (const [a, b] of paid) for (const i of [a, b]) vector(d.profiles[i]).forEach((v, k) => { const key = k + ':' + v; count[key] = (count[key] || 0) + 1; });
  const cs = Object.values(count);
  // kind by place in the pair, which is the side before each person's own random flip
  const kinds = {};
  for (const pr of paid) pr.forEach((id, side) => { const k = d.profiles[id].category + '|' + side; kinds[k] = (kinds[k] || 0) + 1; });
  const ks = Object.values(kinds), sameKind = paid.filter(([a, b]) => d.profiles[a].category === d.profiles[b].category).length;
  return { pairs: paid.length, dominated, balanced: Math.min(...cs) === Math.max(...cs), perLevel: Math.min(...cs), kindsBalanced: ks.length === CATEGORIES.length * 2 && Math.max(...ks) - Math.min(...ks) <= 1, perKindSide: [Math.min(...ks), Math.max(...ks)], sameKind };
}
