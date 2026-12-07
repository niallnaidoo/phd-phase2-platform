// Pay. Pure: no clock, no network, whole cents only.
import { REWARD, PAY, SET } from './config.js';
import { setsFor } from './design.js';

const cents = (x) => Math.sign(x) * Math.round(Math.abs(x));
// The expert rating pays above a centre and takes below it. The centre is set per round by tools/calibrate.mjs so that a
// careful chooser earns the same on average in both arms (formula check F1, 6 Dec). A single number is still accepted.
export const ratingCentre = (weight) => (typeof REWARD.hsvFrom === 'object' ? REWARD.hsvFrom[weight] ?? 5 : REWARD.hsvFrom);
// Counting from a starting level (trFrom, the rating centre) changes no incentive within a round.
export function taskTerms(profile, weight, arm, scale = 100) {
  return {
    tr: cents((profile.tr - REWARD.trFrom) * REWARD.trPerLevel * weight * scale / 10000),
    hsv: arm === 'rewarded' ? cents((profile.rating - Math.round(ratingCentre(weight) * 100)) * REWARD.hsvPerPoint * scale / 10000) : 0,   // rating is in hundredths
    cost: -cents(profile.cost / 10000 * REWARD.costPer10k * scale / 100),
    bonus: SET.moneyAttr ? cents((profile.bonus || 0) * scale / 100) : 0,   // extension: cash bonus, independent of readiness
  };
}
export const sumTerms = (t) => t.tr + t.hsv + t.cost + (t.bonus || 0);

// The stored calibration for a study, if it was made for this design (same seed). Made by tools/calibrate.mjs.
export function expectedFor(study) { const e = SET.expected; return e && e.seed === SET.seed && e[study.id] ? e[study.id] : null; }
// Block base rate: the round's share of the performance amount, less what a careful chooser is expected to earn in it,
// so expected pay is equal in every round (Submission 4, s3.5.3). One starting amount serves both arms; the rating
// centre evens out the arms. `basis: 'random'` gives the old balance for coin-flip choosing, which is also the fallback
// when no calibration is stored for this design.
export function blockBases(design, study, arm, stratum, basis = 'careful') {
  const { perf, scale } = PAY[stratum];
  const each = perf / study.weights.length;
  const n = study.perCell * 2;
  const exp = basis === 'careful' ? expectedFor(study) : null;
  if (exp) return Object.fromEntries(study.weights.map((w) => [w, cents(each - exp[w] * scale / 100 * n)]));
  const rows = setsFor(design, study.id).slice(0, study.sets).flatMap((s) => s.slice(0, study.perCell));
  return Object.fromEntries(study.weights.map((w) => {
    let sum = 0;
    for (const r of rows) for (const p of design.rows[r]) sum += sumTerms(taskTerms(design.profiles[p], w, 'unrewarded', scale));
    return [w, cents(each - sum / (rows.length * 2) * n)];
  }));
}
// choices: [{ weight, presentation, profileId, check }]
export function payout(design, study, arm, stratum, choices, drawnCell = null) {
  const { base, scale } = PAY[stratum];
  const bases = blockBases(design, study, arm, stratum);
  const blocks = study.weights.map((weight) => {
    const b = { weight, base: bases[weight], tr: 0, hsv: 0, cost: 0, bonus: 0 };
    for (const c of choices) if (c.weight === weight && !c.check) {
      const t = taskTerms(design.profiles[c.profileId], weight, arm, scale);
      b.tr += t.tr; b.hsv += t.hsv; b.cost += t.cost; b.bonus += t.bonus;
    }
    return { ...b, total: b.base + b.tr + b.hsv + b.cost + b.bonus };
  });
  let raw = blocks.reduce((s, b) => s + b.total, 0);
  let draw = null;
  if (drawnCell) {
    const cs = choices.filter((c) => c.weight === drawnCell.weight && c.presentation === drawnCell.presentation && !c.check);
    const sum = cs.reduce((s, c) => s + sumTerms(taskTerms(design.profiles[c.profileId], c.weight, arm, scale)), 0);
    raw = SET.drawTimes * (cents(bases[drawnCell.weight] / 2) + sum);
    draw = { ...drawnCell, amount: raw };
  }
  const perf = Math.max(SET.perfFloor, raw);           // nobody earns less than the base honorarium
  // For the end-of-session review (Part A5): the average expert rating of the paid choices, rewarded arm only. The live page gets it
  // from the server after finishing, with the rest of the pay.
  const rated = arm === 'rewarded' ? choices.filter((c) => !c.check).map((c) => design.profiles[c.profileId].rating) : [];
  return { honorarium: base, blocks, draw, perf, floorUsed: raw < SET.perfFloor, total: base + perf, ratingMean: rated.length ? Math.round(rated.reduce((a, b) => a + b, 0) / rated.length) : null };
}
