// Part A (6 Dec): the agreement signed before each round, the terms strip on every choice screen, and the end-of-session
// performance review. Pure. Nothing here reads a hidden rating: the review takes the pay worked out elsewhere (the server's,
// on the live page), and its bands are labels only, never used in any pay figure.
import { REWARD, PAY, SET } from './config.js';
import { ratingCentre } from './reward.js';

// rand as the pages write it (ui/core.js), here so the engine has no page code in it
export const money = (cents, always = false) => { const s = Math.abs(cents), w = Math.floor(s / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' '), c = s % 100; return (cents < 0 ? '−' : '') + 'R' + w + (c || always ? '.' + String(c).padStart(2, '0') : ''); };

// How much more ready technology pays this round, in a word: nothing at 0 per cent, a lot at three quarters of the
// study's top weight or more, some in between (the same words as the round-check answers).
export const strength = (study, weight) => (weight <= 0 ? 'nothing' : weight / Math.max(...study.weights) >= 0.75 ? 'a lot' : 'some');
export const STRENGTHS = ['nothing', 'some', 'a lot'];

// One line per pay term. word: what the line says; choices: what the participant picks from to confirm it (the word is
// among them); rate: the one-sentence rand rate shown when the line is tapped, for this person's stratum.
// Plain wording (7 Dec): say is the agreement sentence (lead, bold word, tail); q and labels are the check question and its
// answers, in the same order as choices, so the stored answer (an index into choices) and its meaning are unchanged.
// Easier wording (Niall, 9 Dec): "earns you … extra" in place of "adds … pay".
const TR_SAY = { nothing: ['A more ready technology earns you ', 'nothing', ' extra this round.'], some: ['A more ready technology earns you ', 'some', ' extra.'], 'a lot': ['A more ready technology earns you ', 'a lot', ' extra.'] };
// What the expert panel is, for people who know nothing about it (Niall, 9 Dec). Neutral: it says who scores and when, not what is scored.
export const PANEL_DEF = 'The expert panel is a group of independent specialists. After the study, they give each technology you took forward a score out of 10.';
export function agreementLines(study, arm, stratum, weight) {
  const sc = PAY[stratum].scale / 100;
  const trRate = Math.round(REWARD.trPerLevel * weight / 100 * sc), cRate = Math.round(REWARD.costPer10k * 10 * sc), hRate = Math.round(REWARD.hsvPerPoint * sc);
  const L = [
    { k: 'tr', name: 'More ready technology', word: strength(study, weight), choices: STRENGTHS, say: TR_SAY[strength(study, weight)], q: 'How much extra does a more ready technology earn you this round?', labels: ['Nothing', 'Some', 'A lot'], rate: weight ? `Each level of technical readiness above ${REWARD.trFrom} adds ${money(trRate, true)} to your pay in this round.` : 'Technical readiness adds nothing to your pay in this round.' },
    { k: 'cost', name: 'Cost of what you advance', word: 'costs you', choices: ['costs you', 'nothing', 'pays you'], say: ['The cost of each technology you advance ', 'lowers', ' your pay.'], q: 'What does the cost of a technology you advance do to your pay?', labels: ['Lowers it', 'Nothing', 'Raises it'], rate: `Each R100 000 of cost to the next milestone takes ${money(cRate, true)} off your pay.` },
  ];
  if (arm === 'rewarded') L.push({ k: 'hsv', name: 'Expert panel score', word: 'adds or takes', locked: true, note: 'opened at the end', choices: ['adds or takes', 'nothing'], say: ['The expert panel\u2019s score ', 'can raise or lower', ' your pay. You only see it at the end.'], q: 'Does the expert panel\u2019s score affect your pay?', labels: ['Yes, it can raise or lower it', 'No'], explain: PANEL_DEF, rate: `Each point of the expert panel score above ${ratingCentre(weight)} adds ${money(hRate, true)}, and each point below takes ${money(hRate, true)}. You see the total at the end.` });
  return L;
}

// The strip on every choice screen: three chips at most, no rand, no totals. Within an arm only the readiness word changes.
// Icon cues (Niall, 9 Dec): each chip names the term, shows which way it moves pay (dir: up, down, both or none) and says
// the effect in the agreement's own words; tip is the agreement sentence, shown on hover.
export function stripChips(study, arm, weight) {
  const s = strength(study, weight), tr = TR_SAY[s].join('');
  const chip = (k, label, dir, effect, tip, more = {}) => ({ k, label, dir, effect, tip, text: `${label}: ${effect}`, ...more });
  return [chip('tr', 'More ready', s === 'nothing' ? 'none' : 'up', `adds ${s}`, tr), chip('cost', 'Cost to advance', 'down', 'lowers pay', 'The cost of each technology you advance lowers your pay.'),
    ...(arm === 'rewarded' ? [chip('hsv', 'Panel score', 'both', 'up or down', 'The expert panel\u2019s score can raise or lower your pay. You only see it at the end.', { locked: true, note: 'at the end' })] : [])];
}

// Bands: where a pay term's session total sits against careful choosers (settings expected.bands, made by tools/calibrate.mjs).
export const BANDS = ['below', 'meets', 'exceeds'];
export function bandFor(studyId, arm, term, cents, scale = 100) {
  const b = SET.expected?.bands?.[studyId]?.[arm]?.[term];
  if (!b) return '';
  const x = cents * 100 / scale;
  return x < b[0] ? 'below' : x > b[1] ? 'exceeds' : 'meets';
}

// The review: one row per term (what was achieved, a band, the rand earned), then fixed pay, performance pay and total.
// pay: payout() as the server or the reviewer page worked it out; profiles: what was advanced (visible attributes only).
export function reviewRows(studyId, arm, stratum, pay, advanced) {
  const scale = PAY[stratum].scale, paid = advanced.filter((p) => p), n = paid.length;
  const sum = (k) => pay.blocks.reduce((s, b) => s + (b[k] || 0), 0);
  const rows = [
    { k: 'tr', name: 'Technical readiness', achieved: n ? `${n} technologies taken forward, average readiness level ${(paid.reduce((s, p) => s + p.tr, 0) / n).toFixed(1)}` : 'None taken forward', amount: sum('tr') },
    { k: 'cost', name: 'Cost of what you advanced', achieved: `${money(paid.reduce((s, p) => s + p.cost, 0) * 100)} committed to next milestones`, amount: sum('cost') },
  ];
  if (arm === 'rewarded') rows.push({ k: 'hsv', name: 'Expert panel report', achieved: pay.ratingMean != null ? `Average expert panel score ${(pay.ratingMean / 100).toFixed(1)} out of 10` : 'Expert panel scores', amount: sum('hsv'), last: true });
  for (const r of rows) r.band = bandFor(studyId, arm, r.k, r.amount, scale);
  return { rows, start: sum('base'), fixed: pay.honorarium, perf: pay.perf, total: pay.total, floorUsed: !!pay.floorUsed, draw: pay.draw || null };
}
