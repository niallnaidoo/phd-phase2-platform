// Decision paths (Niall, 6 Dec). Exploratory and descriptive: run after the confirmatory contrasts, used to interpret them,
// above all for Study 2b, where 15 to 25 practitioners are too few for the model alone. Supports no claim on its own.
// Pure: everything is computed from stored choices. Nothing new is asked of participants.
//
//   pathTable(design, people)    one row per locked-in choice (paths.csv)
//   roundTable(design, people)   one row per person and round (paths-by-round.csv)
//   pathSummary(design, people)  the console's group, drift and sacrifice panels; any cell with fewer than five people is left out
//   personTurns(design, person)  one person's turns in order, for the person view (research team only)
//
// people: [{ code, study, phase, st, arm, ch: choices }] as stored. A choice carries weight, presentation, check, ids,
// profileId and, after the reflect card, next: { 0: [steps], 1: [steps] } where each step is keyed by its criterion.
import { DIMS, SET } from './config.js';
import { NEXT, NEXT_CRIT } from './content.js';
import { BUDGET_SCOPE, BUDGET_LEVELS, budgetLevel } from './design.js';

// Budget share is its own key only in the old profile scope. With one budget per pair (6 Dec) the cheaper technology always
// has the smaller share, so the key would repeat cost; budget level is then a split instead (tight, ample).
export const PATH_KEYS = ['tr', ...DIMS, 'cost', ...(BUDGET_SCOPE === 'profile' ? ['budget'] : [])];
const turnBudget = (design, c) => design.profiles[c.ids[0]]?.budget ?? SET.budget ?? '';
export const PATH_NAMES = { tr: 'Technical readiness', stakeholder: 'Stakeholder engagement', resource: 'Resource allocation', regulatory: 'Regulatory and ethical', evidence: 'Evidence and economic value', fit: 'Health-system fit', cost: 'Cost', budget: 'Cost as a share of budget' };
export const MIN_GROUP = 5;
// Each next step addresses exactly one criterion: the step is keyed by it (engine/content.js NEXT). Cost and budget have no step.
export const STEP_FOR = NEXT_CRIT;   // step id -> criterion, from content/next-steps.json

const budgetOf = (p) => p.budget || SET.budget || 0;
// Higher is better on every key: readiness and the five scores as they are, cost and cost share reversed.
function value(p, k) {
  if (k === 'tr') return p.tr;
  if (k === 'cost') return -p.cost;
  if (k === 'budget') return budgetOf(p) ? -p.cost / budgetOf(p) : null;
  return p.scores[k];
}
// The range of each key across all profiles, so gaps on different scales can be compared (largest_sacrifice).
const SPAN = new WeakMap();
function spans(design) {
  if (!SPAN.has(design)) SPAN.set(design, Object.fromEntries(PATH_KEYS.map((k) => { const v = design.profiles.map((p) => value(p, k)).filter((x) => x != null); return [k, v.length ? Math.max(...v) - Math.min(...v) || 1 : null]; })));
  return SPAN.get(design);
}

// Rounds and turns. Stored choices carry b and t; simulated ones do not, so a change of weight starts a new round.
function placed(ch) {
  let b = -1, last = null, t = 0;
  const rows = ch.map((c) => { if (c.b != null) { b = c.b; t = c.t; } else { if (c.weight !== last) { b++; t = 0; } else t++; } last = c.weight; return { c, b, t }; });
  // half: the presentation that opens the round is its first half (scored and narrative come as two halves, order by chance)
  const first = {}; for (const r of rows) if (!r.c.check && first[r.b] == null) first[r.b] = r.c.presentation;
  return rows.map((r) => ({ ...r, half: r.c.presentation === first[r.b] ? 'first' : 'second' }));
}

export function choicePath(design, c) {
  const side = c.ids.indexOf(c.profileId), me = design.profiles[c.profileId], other = design.profiles[c.ids[1 - side]], S = spans(design);
  const went = {}, gaps = {};
  for (const k of PATH_KEYS) {
    const a = value(me, k), b = value(other, k);
    if (a == null || b == null) { went[k] = ''; continue; }
    went[k] = a > b ? 1 : a < b ? -1 : 0;
    if (a < b) gaps[k] = (b - a) / S[k];
  }
  const traded = Object.keys(gaps);
  const largest = traded.length ? traded.reduce((x, y) => (gaps[y] > gaps[x] ? y : x)) : '';
  const steps = (c.next?.[side] || []).filter((k) => STEP_FOR[k]);
  // Blank when no step was picked (or no card was shown), so "picked none" is never read as "missed the sacrifice".
  const hits = steps.length ? (steps.some((k) => traded.includes(STEP_FOR[k])) ? 1 : 0) : '';
  // Next phase card (6 Dec): the advanced technology's target level, the gap to its current level, and "will it get there".
  const card = !!c.reflected, tg = c.target?.[side];
  return { side, went, traded, largest, steps, hits, card, tech: card ? (steps.some((k) => STEP_FOR[k] === 'tr') ? 1 : 0) : null, val: card ? steps.filter((k) => STEP_FOR[k] !== 'tr').length : null, gap: tg != null ? tg - me.tr : null, gets: c.gets?.[side] ?? null, cpct: budgetOf(me) ? Math.round(me.cost / budgetOf(me) * 100) : null };
}

export function pathTable(design, people) {
  const cols = ['code', 'study', 'phase', 'stratum', 'arm', 'round', 'weight', 'turn_in_round', 'round_half', 'presentation', 'attention_check', 'budget', 'budget_level', 'chosen_side', ...PATH_KEYS.map((k) => 'went_with_' + k), 'traded_away', 'largest_sacrifice', 'next_steps', 'next_step_hits_sacrifice'];
  const rows = people.flatMap((pp) => placed(pp.ch).map(({ c, b, t, half }) => {
    const x = choicePath(design, c);
    return [pp.code, pp.study || '', pp.phase || '', pp.st || '', pp.arm || '', b + 1, c.weight, t + 1, half, c.presentation, c.check ? 1 : 0, turnBudget(design, c), budgetLevel(turnBudget(design, c)), x.side ? 'right' : 'left', ...PATH_KEYS.map((k) => x.went[k]), x.traded.join('; '), x.largest, x.steps.map((k) => `${STEP_FOR[k]}: ${NEXT[k]}`).join('; '), x.hits];
  }));
  return { cols, rows };
}

// Share of turns where the person went with the better side, among turns where the two differed on that key.
const rate = (xs, k) => { const d = xs.filter((x) => x.went[k] === 1 || x.went[k] === -1); return d.length ? { r: d.filter((x) => x.went[k] === 1).length / d.length, n: d.length } : { r: null, n: 0 }; };
const pct = (v) => (v == null ? '' : Math.round(v * 1000) / 10);
const ack = (xs) => { const d = xs.filter((x) => x.hits !== '' && x.traded.some((k) => STEP_FOR[k])); return { r: d.length ? d.filter((x) => x.hits === 1).length / d.length : null, n: d.length }; };

function personRounds(design, pp) {
  const by = new Map();
  for (const { c, b, t, half } of placed(pp.ch)) { if (c.check) continue; if (!by.has(b)) by.set(b, { b, weight: c.weight, turns: [] }); by.get(b).turns.push({ ...choicePath(design, c), presentation: c.presentation, half, t, bud: budgetLevel(turnBudget(design, c)) }); }
  return [...by.values()];
}
// Next phase card, per person and round (6 Dec): descriptive, intended allocation of effort.
export const NEXT_ROUND_COLS = ['next_technical_share', 'next_value_mean', 'n_cards', 'level_gap_mean', 'n_level_gap', 'gets_yes_share', 'n_gets', ...BUDGET_LEVELS.flatMap((l) => [`gets_yes_share_${l}`, `n_gets_${l}`]), 'next_step_hits_sacrifice'];
const mean = (v) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : null);
const r2 = (v) => (v == null ? '' : Math.round(v * 100) / 100);
function nextRound(xs) {
  const cards = xs.filter((x) => x.card), gaps = xs.filter((x) => x.gap != null).map((x) => x.gap), g = xs.filter((x) => x.gets), yes = (L) => (L.length ? pct(L.filter((x) => x.gets === 'yes').length / L.length) : '');
  const a = ack(xs);
  return [cards.length ? pct(mean(cards.map((x) => x.tech))) : '', r2(mean(cards.map((x) => x.val))), cards.length, r2(mean(gaps)), gaps.length, yes(g), g.length, ...BUDGET_LEVELS.flatMap((l) => { const L = g.filter((x) => x.bud === l); return [yes(L), L.length]; }), pct(a.r)];
}
export function roundTable(design, people) {
  const mates = partners(people);
  const split = ['scored', 'narrative', 'first', 'second', ...BUDGET_LEVELS];
  const cols = ['code', 'study', 'phase', 'stratum', 'arm', 'round', 'weight', 'first_half', 'turns', ...PATH_KEYS.flatMap((k) => ['follow_' + k, 'n_' + k, ...split.map((s) => `follow_${k}_${s}`)]), 'acknowledged_rate', 'n_acknowledged', ...NEXT_ROUND_COLS, 'pair_agreement', 'n_pair_turns'];
  const rows = people.flatMap((pp) => personRounds(design, pp).map((R) => {
    const xs = R.turns, a = ack(xs), fh = xs.find((x) => x.half === 'first')?.presentation || '';
    return [pp.code, pp.study || '', pp.phase || '', pp.st || '', pp.arm || '', R.b + 1, R.weight, fh, xs.length,
      ...PATH_KEYS.flatMap((k) => { const all = rate(xs, k); return [pct(all.r), all.n, ...split.map((s) => pct(rate(xs.filter((x) => x.presentation === s || x.half === s || x.bud === s), k).r))]; }),
      pct(a.r), a.n, ...nextRound(xs), ...pairRound(pp, mates.get(pp), R.b)];
  }));
  return { cols, rows };
}

// Group views. Each cell is the mean of people's own follow rates (each person counts once), with the people and turns behind it.
// A cell with fewer than MIN_GROUP people is suppressed: { r: null, people, suppressed: true }.
function cell(list) {
  const own = list.map((x) => x.r).filter((v) => v != null), turns = list.reduce((a, x) => a + x.n, 0);
  if (own.length < MIN_GROUP) return { r: null, people: own.length, turns, suppressed: true };
  return { r: own.reduce((a, b) => a + b, 0) / own.length, people: own.length, turns };
}
export function pathSummary(design, people, { weights = [...new Set(people.flatMap((p) => p.ch.map((c) => c.weight)))].sort((a, b) => a - b), arms = [...new Set(people.map((p) => p.arm))].sort() } = {}) {
  const P = people.map((pp) => ({ pp, rounds: personRounds(design, pp) }));
  const keys = PATH_KEYS.filter((k) => P.some(({ rounds }) => rounds.some((R) => R.turns.some((x) => x.went[k] !== ''))));
  const groupOf = (keep) => Object.fromEntries(keys.map((k) => [k, Object.fromEntries(arms.map((a) => [a, Object.fromEntries(weights.map((w) => [w, cell(P.filter(({ pp }) => pp.arm === a).flatMap(({ rounds }) => rounds.filter((R) => R.weight === w).map((R) => rate(R.turns.filter(keep), k))))]))]))]));
  const group = groupOf(() => true);
  // The same panel on tight-budget turns only, and on ample-budget turns only (budget as context, 6 Dec): the console's toggle.
  const byBudget = Object.fromEntries(BUDGET_LEVELS.map((l) => [l, groupOf((x) => x.bud === l)]));
  const drift = Object.fromEntries(keys.map((k) => [k, Object.fromEntries(['first', 'second'].map((h) => [h, cell(P.map(({ rounds }) => rate(rounds.flatMap((R) => R.turns.filter((x) => x.half === h)), k)))]))]));
  // Sacrifice: how often each key was the largest sacrifice, and how often the next step came back to it.
  const all = P.flatMap(({ pp, rounds }) => rounds.flatMap((R) => R.turns.map((x) => ({ ...x, who: pp.code }))));
  const sacrifice = Object.fromEntries(keys.map((k) => {
    const s = all.filter((x) => x.largest === k), backed = s.filter((x) => x.hits !== '' && STEP_FOR[k]), people = new Set(s.map((x) => x.who)).size;
    const small = people < MIN_GROUP;
    return [k, { share: small ? null : s.length / (all.length || 1), turns: s.length, people, suppressed: small, hasStep: !!STEP_FOR[k], backTo: small || !backed.length ? null : backed.filter((x) => x.steps.includes(k)).length / backed.length, backBase: backed.length }];
  }));
  // Stated ranking (6 Dec): mean rank each criterion got on the ranking page (1 = mattered most), beside the follow rates.
  const ranked = people.filter((p) => Array.isArray(p.rank) && p.rank.length);
  const stated = Object.fromEntries(keys.map((k) => { const r = ranked.map((p) => p.rank.indexOf(k)).filter((i) => i >= 0).map((i) => i + 1); return [k, r.length < MIN_GROUP ? { mean: null, people: r.length, suppressed: true } : { mean: r.reduce((a, b) => a + b, 0) / r.length, people: r.length, of: ranked[0].rank.length }]; }));
  // Next phase card (6 Dec): technical against value steps by round and arm; level gap by round; "gets there" by budget
  // level and by cost share. Each person counts once per cell (their own mean); cells under five people are suppressed.
  const rounds = [...new Set(P.flatMap(({ rounds }) => rounds.map((R) => R.b)))].sort((a, b) => a - b);
  const own = (pick) => (list) => cell(list.map((xs) => { const v = pick(xs); return { r: v.length ? mean(v) : null, n: v.length }; }));
  const turnsOf = (keep) => P.map(({ pp, rounds }) => ({ pp, xs: rounds.filter((R) => keep.round == null || R.b === keep.round).flatMap((R) => R.turns) }));
  const CPCT = [['under 25%', (v) => v < 25], ['25 to 49%', (v) => v >= 25 && v < 50], ['50% or more', (v) => v >= 50]];
  const nextPhase = {
    steps: Object.fromEntries(arms.map((a) => [a, Object.fromEntries(rounds.map((b) => { const T = turnsOf({ round: b }).filter(({ pp }) => pp.arm === a).map(({ xs }) => xs.filter((x) => x.card)); return [b + 1, { technical: own((xs) => xs.map((x) => x.tech))(T), value: own((xs) => xs.map((x) => x.val))(T) }]; }))])),
    gap: Object.fromEntries(rounds.map((b) => [b + 1, own((xs) => xs.filter((x) => x.gap != null).map((x) => x.gap))(turnsOf({ round: b }).map(({ xs }) => xs))])),
    getsByBudget: Object.fromEntries(BUDGET_LEVELS.map((l) => [l, own((xs) => xs.filter((x) => x.gets && x.bud === l).map((x) => (x.gets === 'yes' ? 1 : 0)))(turnsOf({}).map(({ xs }) => xs))])),
    getsByCost: Object.fromEntries(CPCT.map(([nm, f]) => [nm, own((xs) => xs.filter((x) => x.gets && x.cpct != null && f(x.cpct)).map((x) => (x.gets === 'yes' ? 1 : 0)))(turnsOf({}).map(({ xs }) => xs))])),
  };
  return { keys, weights, arms, people: people.length, group, byBudget, nextPhase, budgetLevels: BUDGET_LEVELS, drift, sacrifice, stated };
}

// Matched pairs (6 Dec, settled): the two people with the same study, group and pair number, one in each arm, saw the same
// screens. pair_agreement: per cent of the round's paid turns (checks left out) on which they chose the same technology.
export const pairKey = (pp) => `${pp.study || ''}|${pp.st || ''}|${pp.pair ?? ''}`;
export function partners(people) {
  const by = new Map(); for (const p of people) if (p.pair != null && p.pair !== '') (by.get(pairKey(p)) || by.set(pairKey(p), []).get(pairKey(p))).push(p);
  const m = new Map(); for (const L of by.values()) for (const p of L) { const o = L.find((q) => q !== p && q.arm !== p.arm); if (o) m.set(p, o); }
  return m;
}
// Turns matched by round and turn; simulated sessions carry neither, so they are matched by place (pairs share one plan).
const turnsOf = (pp) => { const P = placed(pp.ch); return P.map(({ c, b, t }) => ({ c, key: b + ':' + t, b })); };
const same = (a, b, round) => { const B = new Map(turnsOf(b).map((x) => [x.key, x.c])); return turnsOf(a).filter((x) => !x.c.check && (round == null || x.b === round) && B.has(x.key)).map((x) => ({ c: x.c, o: B.get(x.key), b: x.b, t: +x.key.split(':')[1] })); };
function pairRound(pp, mate, b) { if (!mate) return ['', '']; const L = same(pp, mate, b); return L.length ? [pct(L.filter(({ c, o }) => c.profileId === o.profileId).length / L.length), L.length] : ['', 0]; }
// The pair view: the turns where the two people chose differently, with what each went with and traded away.
export function pairTurns(design, a, b) {
  const L = same(a, b); const differ = L.filter(({ c, o }) => c.profileId !== o.profileId);
  return { agree: L.length ? (L.length - differ.length) / L.length : null, turns: L.length, differ: differ.map(({ c, o, b, t }) => { const x = choicePath(design, c), y = choicePath(design, o); const won = (z) => PATH_KEYS.filter((k) => z.went[k] === 1); return { round: b + 1, turn: t + 1, weight: c.weight, presentation: c.presentation, [a.arm]: { side: x.side, went: won(x), traded: x.traded }, [b.arm]: { side: y.side, went: won(y), traded: y.traded } }; }) };
}
// Arm strength in practice: of all matched-pair turns, the share where the two arms chose differently.
export function pairSummary(people) {
  const m = partners(people), seen = new Set(); let turns = 0, differ = 0, pairs = 0;
  for (const [p, o] of m) { if (seen.has(o)) continue; seen.add(p); pairs++; for (const { c, o: q } of same(p, o)) { turns++; if (c.profileId !== q.profileId) differ++; } }
  return { pairs, turns, differ, share: turns ? differ / turns : null, keys: [...new Set([...m.keys()].map(pairKey))] };
}
// Study 2b person view: each practitioner's follow rates at each reward weight, beside the range among Group A people in
// the unrewarded arm of Study 2a at the same weight. Rates only; never individual turns.
export function followByWeight(design, pp) {
  const out = {}; for (const R of personRounds(design, pp)) for (const k of PATH_KEYS) { const z = rate(R.turns, k); if (z.r != null) ((out[k] ||= {})[R.weight] ||= []).push(z.r); }
  for (const k in out) for (const w in out[k]) out[k][w] = out[k][w].reduce((a, b) => a + b, 0) / out[k][w].length;
  return out;
}
export function referenceRange(design, people) {
  const all = people.map((p) => followByWeight(design, p)), out = {};
  for (const k of PATH_KEYS) { const ws = [...new Set(all.flatMap((f) => Object.keys(f[k] || {})))]; for (const w of ws) { const v = all.map((f) => f[k]?.[w]).filter((x) => x != null); (out[k] ||= {})[w] = v.length < MIN_GROUP ? { lo: null, hi: null, people: v.length, suppressed: true } : { lo: Math.min(...v), hi: Math.max(...v), people: v.length }; } }
  return out;
}

export function personTurns(design, pp) {
  return placed(pp.ch).map(({ c, b, t, half }) => ({ round: b + 1, weight: c.weight, turn: t + 1, half, presentation: c.presentation, check: !!c.check, ...choicePath(design, c) }));
}

export const PATH_CODEBOOK = {
  round: 'Round in the order played (1 to 3 in Study 2a)',
  turn_in_round: 'Turn within the round, counting the unpaid check',
  round_half: 'first or second half of the round. Scored and narrative tasks come as two halves in an order drawn by chance, so within a person half and presentation go together; across people they are separable',
  chosen_side: 'left or right',
  ...Object.fromEntries(PATH_KEYS.map((k) => ['went_with_' + k, `${PATH_NAMES[k]}: 1 if the chosen profile was better on it, -1 if worse, 0 if equal${k === 'cost' ? ' (lower cost is better)' : k === 'budget' ? ' (a smaller share of its own budget is better; blank when budgets do not vary)' : ''}`])),
  traded_away: 'The criteria on which the chosen profile was worse, separated by semicolons',
  largest_sacrifice: 'The criterion with the largest gap against the choice, each gap divided by that criterion’s range across all profiles',
  next_steps: 'Next steps picked for the chosen profile after Lock in, each as criterion: step',
  next_step_hits_sacrifice: '1 if any next step addresses a criterion in traded_away, 0 if none does, blank if no step was picked. Cost and budget have no step',
  first_half: 'Presentation shown in the first half of the round',
  follow_: 'follow_<criterion>: per cent of turns in the round where the person went with the better side, among turns where the two profiles differed on it; n_<criterion> counts those turns. _scored, _narrative, _first and _second split it, and _tight and _ample split it by the budget level of the turn. Attention checks left out',
  budget: 'Project budget for the turn, rand, the same for both technologies',
  budget_level: 'tight or ample; default on attention checks. Never shown to participants',
  next_technical_share: 'Next phase card: per cent of the round\u2019s saved cards with a technical-readiness step picked for the technology advanced',
  next_value_mean: 'Mean number of value-criterion steps picked per saved card, 0 to 3; n_cards counts the saved cards',
  level_gap_mean: 'Mean of target level minus current level, over the turns where the target was answered (detail turns only); n_level_gap counts them',
  gets_yes_share: 'Per cent of answered "will it get there" items answered yes; n_gets counts them. _tight and _ample split it by the budget level of the turn',
  next_step_hits_sacrifice: 'Per cent of turns with a next step picked, and a criterion with a step traded away, where a step came back to a traded-away criterion (the same figure as acknowledged_rate, under the name used in the 6 Dec specification)',
  pair_agreement: 'Per cent of the round\u2019s paid turns on which this person and their matched partner in the other arm (same study, group and pair number, so identical screens) chose the same technology; n_pair_turns counts the turns both answered. Blank without a partner',
  acknowledged_rate: 'Per cent of turns with a next step picked, and something with a step traded away, where a next step came back to a traded-away criterion; n_acknowledged counts those turns',
};
