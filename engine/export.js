// Export helpers. Pure.
import { STUDIES, DIMS, SET, REWARD, PAY } from './config.js';
import { taskTerms } from './reward.js';
import { ATTR, NEXT, NEXT_CRIT, RANK_ITEMS } from './content.js';
import { ratingTurn } from './assign.js';
import { budgetLevel } from './design.js';
// Covariates that, together, could pick out a person. A combination held by fewer than `k` people is flagged (C9).
export const COVARIATES = ['stratum', 'contract', 'measures', 'weights_set_by', 'knowledge_correct'];
export function rareFlags(people, keys = COVARIATES, k = 5) {
  const key = (p) => keys.map((c) => String(p[c] ?? '')).join('|'), n = {};
  for (const p of people) n[key(p)] = (n[key(p)] || 0) + 1;
  return people.map((p) => (n[key(p)] < k ? 1 : 0));
}
// The answers a person gave, turned into covariates. Answers are option numbers from the screens.
export const KNOWLEDGE_KEY = { k1: 0, k2: 1, k3: 0 };
export function covariates(stratum, a = {}) {
  const known = Object.entries(KNOWLEDGE_KEY).filter(([q]) => a[q] != null);
  return { stratum, contract: a.r1 ?? '', measures: a.r2 ?? '', weights_set_by: a.r3 ?? '', knowledge_correct: known.length ? known.filter(([q, v]) => a[q] === v).length : '' };
}

// ---- The analysis file: one row per profile shown. Used by the console (one session) and the server (everyone). ----
// people: [{ code, phase, pair, st, arm, cov, version, motion, order, ch: choices }]
const KEYS = ['tr', ...DIMS, 'cost'];
const ST = STUDIES['2a'].strata;
// The readiness pay shown on the row in that round, in cents per level (the same for both profiles).
const cue = (pp, c) => !SET.trCue ? '' : Math.round(REWARD.trPerLevel * c.weight / 100 * (PAY[pp.st || ST[0]]?.scale ?? 100) / 100);
// What the Advance button showed for this profile, cents (empty when not shown).
const showPay = (pp, c, p, k) => (SET.payPerProfile ? taskTerms(p, c.weight, pp.arm, PAY[pp.st || ST[0]]?.scale ?? 100)[k] : '');
// Per person (6 Dec): rating frequency, the stated importance ranking (1 = mattered most) and the order it was shown in.
export const personRankCols = () => ['rating_freq', ...RANK_ITEMS().map((k) => 'rank_' + k), 'rank_order_shown', 'agreement_attempts', 'agreement_help_opened', 'shelf_tiles', 'viz_form'];
export const personRank = (pp) => [pp.freq || '', ...RANK_ITEMS().map((k) => { const i = (pp.rank || []).indexOf(k); return i < 0 ? '' : i + 1; }), (pp.rankShown || []).join(' '), ...agreeCols(pp), pp.viz || 'radar'];
// Part A (6 Dec): sign-off attempts and rate lines opened, summed over rounds (per round, separated by spaces, in brackets), and the shelf tile setting.
const agreeCols = (pp) => { const A = Object.keys(pp.agree || {}).sort((a, b) => a - b).map((b) => pp.agree[b]); if (!A.length) return ['', '', pp.shelf || '']; const sum = (k) => A.reduce((s, x) => s + (x[k] || 0), 0); return [`${sum('attempts')} (${A.map((x) => x.attempts || 0).join(' ')})`, `${sum('help')} (${A.map((x) => x.help || 0).join(' ')})`, pp.shelf || '']; };
// Per turn: half (1 or 2) within its round and presentation, unpaid checks left blank. Rounds come from b, or from the weight.
function halves(ch) {
  const n = {}, k = (c) => `${c.b ?? c.weight}|${c.presentation}`, seen = {};
  for (const c of ch) if (!c.check) n[k(c)] = (n[k(c)] || 0) + 1;
  return ch.map((c) => { if (c.check) return ''; const i = (seen[k(c)] = (seen[k(c)] || 0) + 1); return i <= n[k(c)] / 2 ? 1 : 2; });
}
// Whether ratings and ticks were on the card: as recorded at Lock in, or from the plan when the record is older.
const ratingShown = (pp, c) => (c.ratingShown != null ? c.ratingShown : c.t == null ? '' : pp.version === 'lean' ? 0 : ratingTurn(pp.freq || 'every', c.t) ? 1 : 0);
// Next phase card, per turn (6 Dec): about the technology advanced (or, with nextFor "both", the chosen side's answers).
// The same values on both rows of a turn. Blank where the card was not shown or an item was not answered.
export const NEXT_TURN_COLS = ['next_steps', 'next_step_criteria', 'next_technical', 'next_value_count', 'target_level', 'current_level', 'level_gap', 'gets_there', 'card_ms', 'detail_shown'];
export function nextTurn(DESIGN, c) {
  const side = c.ids.indexOf(c.profileId), p = DESIGN.profiles[c.profileId], st = c.next?.[side] || [], tg = c.target?.[side], card = !!c.reflected;
  return [st.join(' '), st.map((k) => NEXT_CRIT[k] || k).join(' '), card ? (st.some((k) => (NEXT_CRIT[k] || k) === 'tr') ? 1 : 0) : '', card ? st.filter((k) => (NEXT_CRIT[k] || k) !== 'tr').length : '', tg ?? '', p.tr, tg != null ? tg - p.tr : '', c.gets?.[side] ?? '', c.reflectMs ?? '', c.detailShown ?? ''];
}
export function analysisTable(DESIGN, people) {
  const flags = rareFlags(people.map((p) => p.cov));
  const cols = ['code', 'phase', 'matched_pair', ...COVARIATES, 'rare_covariates', ...personRankCols(), 'version', 'reduced_motion', 'radar_order', 'arm', 'task', 'weight', 'presentation', 'attention_check', 'side', 'profile', 'category', 'tr', ...DIMS, 'cost', 'bonus', 'budget', 'budget_level', 'chosen', 'rt_ms', 'kind_read', 'tr_pay_cue', 'tools_at_lock', 'changed_after_lock', 'pay_tr_shown', 'pay_cost_shown', 'pay_bonus_shown', 'pay_vs_other', 'cost_pct_budget', 'reflected', 'reflect_ms', 'rating_shown', 'half', 'shelf_kinds_before', ...KEYS.map((k) => 'tick_' + k), ...DIMS.map((d) => 'rate_' + d), ...Object.keys(NEXT).map((k) => 'next_' + k), ...NEXT_TURN_COLS];
  const rows = people.flatMap((pp, n) => { const H = halves(pp.ch), PR = personRank(pp); return pp.ch.flatMap((c, i) => c.ids.map((id, side) => { const p = DESIGN.profiles[id]; return [pp.code, pp.phase, pp.pair, ...COVARIATES.map((k) => pp.cov[k]), flags[n], ...PR, pp.version, pp.motion, pp.order, pp.arm, i + 1, c.weight, c.presentation, c.check ? 1 : 0, side ? 'right' : 'left', id, p.category, p.tr, ...DIMS.map((d) => p.scores[d]), p.cost, SET.moneyAttr ? p.bonus ?? 0 : '', p.budget ?? SET.budget ?? '', budgetLevel(p.budget ?? SET.budget ?? ''), c.profileId === id ? 1 : 0, c.rt ?? '', (c.kindRead || []).includes(side) ? 1 : 0, cue(pp, c), c.atLock ? Object.keys(c.atLock.picks).length + Object.keys(c.atLock.rates).length : '', c.atLock ? (JSON.stringify(c.atLock.picks) !== JSON.stringify(c.picks || {}) || JSON.stringify(c.atLock.rates) !== JSON.stringify(c.rates || {}) ? 1 : 0) : '', showPay(pp, c, p, 'tr'), showPay(pp, c, p, 'cost'), showPay(pp, c, p, 'bonus'), SET.payPerProfile ? (() => { const o = DESIGN.profiles[c.ids[1 - side]], net = (q) => showPay(pp, c, q, 'tr') + showPay(pp, c, q, 'cost') + showPay(pp, c, q, 'bonus'); return net(p) - net(o); })() : '', (p.budget || SET.budget) ? Math.round(p.cost / (p.budget || SET.budget) * 100) : '', c.reflected ? 1 : 0, c.reflectMs ?? '', ratingShown(pp, c), H[i], (c.shelfBefore || []).join(' '), ...KEYS.map((k) => (c.picks?.[k] == null ? '' : c.picks[k] === side ? 1 : 0)), ...DIMS.map((d) => c.rates?.[side + '|' + d] ?? ''), ...Object.keys(NEXT).map((k) => ((c.next?.[side] || []).includes(k) ? 1 : 0)), ...nextTurn(DESIGN, c)]; })); });
  return { cols, rows };
}
export const RANK_CODEBOOK = () => ({
  rating_freq: 'Rating frequency, assigned by matched pair: every (ratings and ticks on the after-Lock-in card on every turn) or quarter (turns 4, 8, 12 and 16 of each round only; next steps every turn). every for everyone when the split is off',
  ...Object.fromEntries(RANK_ITEMS().map((k) => ['rank_' + k, `Stated importance of ${k === 'tr' ? 'technical readiness' : k === 'budget' ? 'the project budget' : k === 'cost' ? 'cost to the next milestone' : (ATTR[k]?.name || k).toLowerCase()} to the person's decisions, from the ranking page after all choices: 1 = mattered most`])),
  rank_order_shown: 'Order the ranking items were first shown in, shuffled for each person, separated by spaces',
  rating_shown: '1 if ratings and ticks were on the after-Lock-in card on this turn, 0 if the card showed next steps only',
  agreement_attempts: 'Times the person pressed Sign and start before every line of the round agreement was confirmed correctly: total over rounds, then per round in brackets. 1 per round means right first time. Blank in the old bank modes',
  agreement_help_opened: 'Times the person tapped an agreement line to see its rand rate: total over rounds, then per round in brackets',
  viz_form: 'Visual form on scored turns, by matched pair: radar (numbers with a radar display) or bars (numbers with a single-colour bar each, no radar anywhere). radar for everyone when vizSplit is inactive. The exit module keeps its own three forms',
  shelf_tiles: 'What the portfolio shelf tiles showed: kind (the picture and kind of technology) or plain (a number only)',
  shelf_kinds_before: 'Kinds of technology already on the portfolio shelf this round when this choice was made, in order, separated by spaces. Empty on the first turn of a round and on practice',
  next_steps: 'Next phase card, per turn: ids of the next steps picked for the technology advanced, up to three, in the order picked (content/next-steps.json). Same on both rows of the turn',
  next_step_criteria: 'The criterion each picked step addresses, in the same order',
  next_technical: '1 if a technical-readiness step was picked, 0 if not; blank if the card was not saved',
  next_value_count: 'How many of the picked steps address one of the five value criteria, 0 to 3; blank if the card was not saved',
  target_level: 'Readiness level the person said the advanced technology should reach at the next milestone; asked on detail turns only (nextPhaseDetailEvery)',
  current_level: 'Readiness level of the technology advanced, as shown',
  level_gap: 'target_level minus current_level, 0 or more; blank if not answered',
  gets_there: 'With this cost and budget, will it get there: yes, more_money (only with more money) or no; detail turns only',
  card_ms: 'Milliseconds from Lock in to closing the after-choice card',
  detail_shown: '1 if the target level and gets-there items were on the card this turn, 0 if next steps only',
  half: '1 or 2: first or second half of the turns of this presentation in this round (scored and narrative counted apart). Used to compare the scoring effect early and late in a round. Blank on unpaid checks',
});
export const CODEBOOK = { code: 'Random code for the person', matched_pair: 'Plan number. Everyone with the same number saw identical screens (same rounds, pairs, turn order and sides), whatever their arm or group, so arms can be compared on the same numbers', phase: 'main or pilot. The pilot shows the money features (readiness pay cue, pay on the buttons, How you chose at each break); the main study does not (design review item 2)', stratum: 'Group: B managers, C MBA/EMBA/diploma students (Study 2a), P practitioners (Study 2b)', contract: 'Assessed on a written performance contract: 0 yes, 1 no, 2 not sure', measures: 'Performance metrics or KPIs on the contract: 0 none, 1 one to three, 2 four to six, 3 seven or more', weights_set_by: 'Who sets how much each metric or KPI counts: 0 self, 1 manager and self, 2 manager or institution, 3 law or policy', knowledge_correct: 'Knowledge questions answered correctly, 0 to 3', rare_covariates: '1 if fewer than five people in this file share this mix of stratum, contract, measures, weights_set_by and knowledge_correct. Merge or remove before sharing', version: 'full, or lean in the pilot split (no reflect card, radar, pictures, voice or running bank)', reduced_motion: 'reduced if the computer asked for less motion; the coins and stamp were then not animated', radar_order: 'Order of the five radar points, clockwise from the top, drawn by chance for each person', arm: 'Whether health system value is paid', task: 'Order in the session', weight: 'Reward weight on technical readiness, per cent', presentation: 'Scored or narrative', attention_check: '1 if the task only checks reading (not marked on screen)', side: 'Where the profile stood', profile: 'Profile number', tr: 'Technical readiness level', stakeholder: 'Score, 0 to 10', resource: 'Score, 0 to 10', regulatory: 'Score, 0 to 10', evidence: 'Score, 0 to 10', fit: 'Score, 0 to 10', cost: 'Rand to the next milestone', chosen: '1 if chosen', category: 'Kind of technology, also shown as a sketch; balanced by side', rt_ms: 'Milliseconds to choose, up to Lock in; empty if filled in by reviewer', kind_read: '1 if they clicked this side\u2019s kind of technology to read what it is', tr_pay_cue: 'Readiness pay shown on the readiness row that round, cents per level; 0 means the row said not paid', tools_at_lock: 'Ticks plus 1 to 10 ratings already made when they pressed Lock in', changed_after_lock: '1 if any tick or rating changed on the reflect card', pay_tr_shown: 'Readiness pay behind this profile\u2019s Advance button, cents; shown on hover', pay_cost_shown: 'Cost deduction behind this profile\u2019s Advance button, cents (negative); shown on hover', pay_vs_other: 'What the button said: how much more (positive) or less (negative) this profile pays than the other, cents', cost_pct_budget: 'Cost to the next milestone as a per cent of the project budget for this turn, as shown, for this technology', bonus: 'Extension (moneyAttr): cash bonus on this profile, cents at full scale, paid to the person if advanced, in every round. Varies independently of readiness', budget: 'Project budget for this turn, rand. With budgetScope pair (the default) the same for both technologies in the turn, one of two levels; the unvaried budget on checks and practice', budget_level: 'tight or ample (settings budgetLabels; never shown to participants); default on checks and practice', pay_bonus_shown: 'Cash bonus behind this profile\u2019s Advance button, cents at this person\u2019s scale', reflected: '1 if the reflect card was saved after Lock in', reflect_ms: 'Milliseconds on the reflect card', ...Object.fromEntries(KEYS.map((k) => ['tick_' + k, `Final: 1 if this side was ticked as stronger on ${ATTR[k].name}, 0 if the other was, empty if neither`])), ...Object.fromEntries(DIMS.map((d) => ['rate_' + d, `Final: their own rating of this side on ${ATTR[d].name}, 1 to 10, narrative turns only; empty if not rated`])), ...Object.fromEntries(Object.entries(NEXT).map(([k, t]) => ['next_' + k, `After Lock in: 1 if they picked "${t}" for this side, up to 3 per side. The same six steps for every profile`])) };
