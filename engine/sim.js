// Simulated participants with known preferences. Used to test the platform, never to stand in for data.
import { makeRng } from './rng.js';
import { DIMS } from './config.js';

export const hsv = (p) => DIMS.reduce((s, d) => s + p.scores[d], 0) / 5;
// Willingness to pay for health system value, R thousand per point. Numbers are invented.
export const WORLDS = {
  contract: { name: 'Contract channel', says: 'Weight falls as technical readiness is paid more. Scores help only when health system value is paid.', hsv: (w, rew, scored) => 62 - 26 * w + (rew ? 22 : 0) + (scored && rew ? 18 : 0) },
  attention: { name: 'Attention channel', says: 'Weight hardly moves with pay. Scores help whether or not health system value is paid.', hsv: (w, rew, scored) => 50 - 2 * w + (rew ? 22 : 0) + (scored ? 18 : 0) },
  social: { name: 'Social contract', says: 'Weight is held by duty. Pay does not move it and the scoring effect is nil.', hsv: (w, rew) => 72 + (rew ? 22 : 0) },
};
export const trWtp = (w) => 45 + 90 * w;
export const LAMBDA = 1 / 75;

export function simulate(design, study, plan, world, rng, trait = rng.normal()) {
  const out = [];
  for (const b of plan.blocks) {
    const w = b.weight / 100;
    for (const t of b.tasks) {
      const pair = design.rows[t.row], ids = t.flip ? [pair[1], pair[0]] : pair;
      const scored = t.presentation === 'scored', rew = plan.arm === 'rewarded';
      const wt = world.hsv(w, rew, scored) + 9 * trait;
      const u = ids.map((id) => { const p = design.profiles[id]; return LAMBDA * (trWtp(w) * p.tr + wt * hsv(p) - p.cost / 1000) + rng.gumbel(); });
      const pick = u[0] >= u[1] ? 0 : 1;
      const opens = [];
      if (!scored) {
        const base = Math.max(0.15, Math.min(0.95, wt / 95));
        ids.forEach((id, side) => DIMS.forEach((d, k) => { if (rng.next() < base * (0.92 - 0.06 * ((k * 2) % 5))) opens.push({ side, dim: d, ms: Math.round(3500 + 5000 * rng.next()) }); }));
      }
      out.push({ weight: b.weight, presentation: t.presentation, check: t.check, row: t.row, ids, chosen: ids[pick], other: ids[1 - pick], profileId: ids[pick], opens });
    }
  }
  return out;
}

// Conditional logit on chosen-minus-other differences, with person-clustered standard errors.
export function fitLogit(X, cluster) {
  const K = X[0].length; let b = Array(K).fill(0), Hi;
  for (let it = 0; it < 25; it++) {
    const g = Array(K).fill(0), H = Array.from({ length: K }, () => Array(K).fill(0));
    for (const x of X) { let z = 0; for (let k = 0; k < K; k++) z += b[k] * x[k]; const p = 1 / (1 + Math.exp(z)); for (let k = 0; k < K; k++) { g[k] += p * x[k]; for (let j = 0; j < K; j++) H[k][j] += p * (1 - p) * x[k] * x[j]; } }
    Hi = inv(H); const step = Hi.map((r) => r.reduce((s, v, j) => s + v * g[j], 0));
    b = b.map((v, k) => v + step[k]); if (Math.max(...step.map(Math.abs)) < 1e-9) break;
  }
  const by = new Map();
  X.forEach((x, i) => { let z = 0; for (let k = 0; k < K; k++) z += b[k] * x[k]; const p = 1 / (1 + Math.exp(z)); const s = by.get(cluster[i]) || Array(K).fill(0); for (let k = 0; k < K; k++) s[k] += p * x[k]; by.set(cluster[i], s); });
  const M = Array.from({ length: K }, () => Array(K).fill(0));
  for (const s of by.values()) for (let k = 0; k < K; k++) for (let j = 0; j < K; j++) M[k][j] += s[k] * s[j];
  return { b, V: mul(mul(Hi, M), Hi) };
}
const mul = (A, B) => A.map((r) => B[0].map((_, j) => r.reduce((s, v, k) => s + v * B[k][j], 0)));
function inv(M) { const n = M.length, A = M.map((r, i) => [...r, ...r.map((_, j) => (i === j ? 1 : 0))]); for (let i = 0; i < n; i++) { const p = A[i][i]; for (let j = 0; j < 2 * n; j++) A[i][j] /= p; for (let r = 0; r < n; r++) if (r !== i) { const f = A[r][i]; for (let j = 0; j < 2 * n; j++) A[r][j] -= f * A[i][j]; } } return A.map((r) => r.slice(n)); }
// willingness to pay for coefficient k against cost (coefficient 0, cost enters in R thousand)
export function wtp(fit, k) {
  const { b, V } = fit, v = -b[k] / b[0], gk = -1 / b[0], g0 = b[k] / (b[0] * b[0]);
  return { est: v, se: Math.sqrt(gk * gk * V[k][k] + g0 * g0 * V[0][0] + 2 * gk * g0 * V[0][k]) };
}
