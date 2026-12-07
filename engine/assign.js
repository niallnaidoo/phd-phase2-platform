// Random assignment. Pure: (seed, study, stratum, place in line) -> full plan.
import { makeRng } from './rng.js';
import { SET, PHASE } from './config.js';
import { exitPlan } from './exit.js';
import { setsFor } from './design.js';

// How many people share one plan: one per pay arm, or in Study 2b one per instrument arm.
export const yokeSize = (study) => study.arms.length > 1 ? study.arms.length : study.id === '2b' && SET.instrumentTest ? 2 : 1;
const perms = (xs) => xs.length < 2 ? [xs] : xs.flatMap((x, i) => perms([...xs.slice(0, i), ...xs.slice(i + 1)]).map((p) => [x, ...p]));

// People come in matched pairs: one person per arm. Both people in a pair see exactly the same
// screens (round order, which pairs land in which round, order of turns, left and right) and differ
// only in the arm, so the arms are compared on the same numbers. The plan does not depend on the
// group either: manager number i and student number i see the same screens (5 Dec, item: same numbers
// across arms). Each arm meets every round order once per block of pairs, and the arms never differ by more than one.
export function armAndOrder(seed, study, stratum, index) {
  const orders = perms(study.weights);
  const k = yokeSize(study), size = orders.length * k;
  const group = Math.floor(index / size), place = index % size;
  const rng = makeRng(`${seed}|${study.id}|group${group}`);
  const shuffled = rng.shuffle(orders);
  const pair = Math.floor(place / k);
  let arm = study.arms[0];
  if (study.arms.length > 1) for (let p = 0; p <= pair; p++) { const s = rng.shuffle(study.arms); if (p === pair) arm = s[place % study.arms.length]; }
  return { arm, order: shuffled[pair] };
}

// Rating frequency split (6 Dec). By pair, not by person, so both people in a matched pair share it (and, as with the
// rest of the plan, pair i in every group). Shuffled blocks of two pairs, seeded: within every stratum and arm the
// two groups never differ by more than one pair.
export const splitActive = (phase = PHASE) => SET.ratingSplit === 'main' || (SET.ratingSplit === 'pilot' && phase === 'pilot');
export function ratingFreq(seed, study, pairNo, active = splitActive()) {
  if (!active) return 'every';
  return makeRng(`${seed}|${study.id}|ratefreq${Math.floor(pairNo / 2)}`).shuffle(['every', 'quarter'])[pairNo % 2];
}
// quarter: ratings and ticks on turns 4, 8, 12 and 16 of a round (4, 8 and 12 in Study 2b), counting the unpaid check.
// Visual form split (6 Dec, settled): radar or bars on scored turns, by matched pair. Seeded blocks of two pairs, so the
// two forms never differ by more than one pair within a stratum and arm; crossed with the rating frequency split so that
// every run of four pairs holds all four combinations once. Inactive: everyone gets the radar.
export const vizActive = (phase = PHASE) => SET.vizSplit === 'main' || (SET.vizSplit === 'pilot' && phase === 'pilot');
export function vizForm(seed, study, pairNo, active = vizActive()) {
  if (!active) return 'radar';
  const flip = makeRng(`${seed}|${study.id}|viz${Math.floor(pairNo / 4)}`).shuffle([0, 1])[Math.floor(pairNo / 2) % 2];
  return (ratingFreq(seed, study, pairNo, true) === 'every') === (flip === 0) ? 'radar' : 'bars';
}
export const ratingTurn = (freq, t) => freq !== 'quarter' || (t + 1) % 4 === 0;

export function assign(seed, study, stratum, index, design, opts = {}) {
  const { arm, order } = armAndOrder(seed, study, stratum, index);
  const pairNo = Math.floor(index / yokeSize(study));
  const rng = makeRng(`${seed}|${study.id}|pair${pairNo}`);   // shared by both people in a pair, in every group
  // Which set of pairs lands in which cell rotates, so no set is tied to a weight or a presentation.
  // Every rotation is used equally often: each run of pairs takes each rotation once, in a shuffled order.
  const shift = makeRng(`${seed}|${study.id}|rotation${Math.floor(pairNo / study.sets)}`).shuffle([...Array(study.sets).keys()])[pairNo % study.sets];
  const blocks = order.map((weight, b) => {
    const first = rng.coin() ? 'scored' : 'narrative';
    const halves = [first, first === 'scored' ? 'narrative' : 'scored'];
    // Core factor (final proposal): half of each block scored, half narrative. With textTurns off every turn is scored (not the method); the two halves still draw different sets.
    const tasks = halves.flatMap((pres) => {
      const cell = study.weights.indexOf(weight) * 2 + (pres === 'scored' ? 0 : 1), presentation = SET.textTurns === false ? 'scored' : pres;
      const set = (cell + shift) % study.sets;
      return rng.shuffle(setsFor(design, study.id)[set].slice(0, study.perCell)).map((row) => ({ row, presentation, check: false, flip: rng.coin() }));
    });
    const at = study.checkPositions[b % study.checkPositions.length];
    tasks.splice(at, 0, { row: design.checks[b], presentation: tasks[at].presentation, check: true, flip: rng.coin() });
    return { weight, first, tasks };
  });
  return { study: study.id, stratum, index, pair: pairNo, arm, order, shift, blocks, ratingFreq: ratingFreq(seed, study, pairNo, opts.split ?? splitActive()), vizForm: vizForm(seed, study, pairNo, opts.viz ?? vizActive()), exit: exitPlan(seed, study, pairNo), code: codeFor(makeRng(`${seed}|${study.id}|${stratum}|person${index}`)) };
}
const codeFor = (rng) => Array.from({ length: 10 }, () => rng.pick([...'ABCDEFGHJKMNPQRSTUVWXYZ23456789'])).join('');
