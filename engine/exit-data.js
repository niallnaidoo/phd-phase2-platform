// Exit module data (6 Dec): exit.csv, the per-person columns, the codebook and the console summary.
// Pure: from stored sessions. Exploratory; nothing here touches pay.
import { SEED, STUDIES } from './config.js';
import { pickCases, exitPlan, weakestOf, SCENARIO, EXIT_FORMS, EXIT_CRITERIA } from './exit.js';
import { yokeSize } from './assign.js';

export const MIN_EXIT = 5;
// One person's module, as stored. The picks are the ones the server kept; the same rule recomputes them for older records.
export function exitPerson(design, code, study, state = {}) {
  const S = state, plan = S.plan || {}, st = STUDIES[study];
  const P = plan.exit || (plan.code ? exitPlan(SEED, st, plan.pair ?? Math.floor((plan.index || 0) / yokeSize(st))) : { forms: [], scenarios: [] });
  const picks = S.exit?.picks || pickCases(design, study, S.choices || []), ans = S.exit?.ans || {};
  const rows = [];
  picks.cases.forEach((pk, k) => {
    const a = ans[pk.slot] || {}, p = design.profiles[pk.id], correct = a.weakest == null ? '' : weakestOf(p).includes(a.weakest) ? 1 : 0;
    for (const id of P.scenarios[k] || []) rows.push({ slot: pk.slot, id: pk.id, turn: pk.turn, presentation: pk.presentation, form: P.forms[k] || '', weakest: a.weakest ?? '', correct, ms: a.ms ?? '', base: a.base || '', scenario: id, criterion: SCENARIO[id]?.criterion || '', decision: a.sc?.[id] || '' });
  });
  const order = S.exit?.order || [], pref = S.answers?.vizpref != null ? order[S.answers.vizpref] || '' : '';
  const ms = Object.entries(S.pageMs || {}).filter(([k]) => k === 'exit' || k.startsWith('exit')).reduce((a, [, v]) => a + v, 0);
  const started = Object.keys(ans).length > 0 || pref !== '';
  return { code, study, started, rows, pref, why: S.answers?.vizwhy || '', order, ms: started ? ms : '', passed: picks.passed, passedAns: S.exit?.passedAns || [] };
}

export const EXIT_COLS = ['code', 'case_slot', 'profile_id', 'turn_first_seen', 'presentation_first_seen', 'form', 'weakest_answer', 'weakest_correct', 'weakest_ms', 'baseline_decision', 'scenario_id', 'scenario_criterion', 'scenario_decision'];
export const exitTable = (people) => ({ cols: EXIT_COLS, rows: people.filter((x) => x.started).flatMap((x) => x.rows.map((r) => [x.code, r.slot, r.id, r.turn, r.presentation, r.form, r.weakest, r.correct, r.ms, r.base, r.scenario, r.criterion, r.decision])) });
export const exitPersonCols = () => ['viz_preference', 'viz_reason', 'viz_order_shown', 'exit_ms', 'passed_over_profile', 'passed_over_reasons'];
export const exitPersonRow = (x) => [x.pref, x.why, x.order.join(' '), x.ms, x.passedAns.length ? x.passed?.id ?? '' : '', x.passedAns.join('; ')];
// Answer keys the exit module keeps in answers; the people file shows them under their own names, not as a_ columns.
export const isExitKey = (k) => k === 'vizpref' || k === 'vizwhy' || k.startsWith('exitpass.');

export const EXIT_CODEBOOK = {
  case_slot: 'Exit module case: A, the advanced technology with the highest average of the five value scores; B, the lowest; C (Study 2a), readiness 5 or 6 with the lowest average (if none, the highest readiness, then the lowest average). Ties go to the earliest turn; no technology twice. Picked on the server from on-screen scores only',
  profile_id: 'The technology (profile number) the case shows',
  turn_first_seen: 'The stored turn (counting from 1, checks included, as task in the analysis file) on which the person first saw this technology',
  presentation_first_seen: 'scored or narrative: how the technology was shown on that first turn',
  form: 'How the five value scores were drawn on the case page: radar (in the person\'s own axis order), bars (numbers and bars) or ladder (maturity ladder). Assigned by a seeded Latin square over case slots',
  weakest_answer: 'Answer to "Which area is weakest?" (a value area key)',
  weakest_correct: '1 if the answer is an area tied for the lowest score, 0 if not. No feedback was given',
  weakest_ms: 'Milliseconds from the case page opening to the answer',
  baseline_decision: 'In your own office: forward, hold or stop',
  scenario_id: 'The scenario shown (content/exit-scenarios.json); two per case, dealt by a seeded rotation, never the same one twice to a person',
  scenario_criterion: 'The one criterion the scenario weakens',
  scenario_decision: 'After the scenario: continue, hold or stop',
  viz_preference: 'Preference page: the form chosen for "Which would you want in your office?" (radar, bars or ladder)',
  viz_reason: 'Why, in the person\'s words (typed or spoken)',
  viz_order_shown: 'The order of the three forms on the preference page, left to right (seeded, logged)',
  exit_ms: 'Milliseconds spent on the exit module pages in all',
  passed_over_profile: 'Only when settings exit.passedOver is on: the technology the person did not advance with the highest value average',
  passed_over_reasons: 'What would have made them take it forward: criteria keys, or nothing',
};

// Console: stop and hold rates by scenario criterion, reading accuracy and time by form, and preference counts.
// Any cell with fewer than MIN_EXIT people is left out (suppressed: true).
const med = (v) => { const s = v.filter((x) => x !== '' && x != null).sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : null; };
export function exitSummary(people) {
  const P = people.filter((x) => x.started);
  const decide = (rows, key) => { const who = new Set(rows.map((r) => r.code)).size, d = rows.map((r) => r[key]).filter(Boolean), n = d.length;
    if (who < MIN_EXIT || !n) return { people: who, n, suppressed: true };
    const share = (v) => d.filter((x) => x === v).length / n; return { people: who, n, stop: share('stop'), hold: share('hold'), go: share(key === 'base' ? 'forward' : 'continue') }; };
  const flat = P.flatMap((x) => x.rows.map((r) => ({ ...r, code: x.code })));
  const cases = [...new Map(flat.map((r) => [r.code + '|' + r.slot, r])).values()];
  const criteria = Object.fromEntries(EXIT_CRITERIA.map((c) => [c, decide(flat.filter((r) => r.criterion === c), 'decision')]));
  const baseline = decide(cases, 'base');
  const forms = Object.fromEntries(EXIT_FORMS.map((f) => {
    const cs = cases.filter((r) => r.form === f && r.weakest !== ''), who = new Set(cs.map((r) => r.code)).size, prefN = P.filter((x) => x.pref === f).length;
    const pref = prefN < MIN_EXIT ? { n: prefN, suppressed: true } : { n: prefN, share: prefN / (P.filter((x) => x.pref).length || 1) };
    if (who < MIN_EXIT) return [f, { people: who, cases: cs.length, suppressed: true, pref }];
    return [f, { people: who, cases: cs.length, accuracy: cs.filter((r) => r.correct === 1).length / cs.length, medianMs: med(cs.map((r) => r.ms)), pref }];
  }));
  return { people: P.length, criteria, baseline, forms };
}
