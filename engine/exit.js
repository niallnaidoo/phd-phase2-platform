// Exit module, "Looking back at your decisions" (Niall, 6 Dec). Unpaid and exploratory.
// Pure: which technologies a person is asked about, in which visual form, with which scenarios. The server and the
// page use the same functions, so they always agree. Only the on-screen scores are used, never the sealed rating.
import SCEN from '../content/exit-scenarios.json' with { type: 'json' };
import { DIMS, SET } from './config.js';
import { makeRng } from './rng.js';

export const EXIT_FORMS = ['radar', 'bars', 'ladder'];
export const EXIT_CRITERIA = ['tr', ...DIMS, 'cost'];
export const SCENARIOS = SCEN.scenarios;
export const SCENARIO = Object.fromEntries(SCEN.scenarios.map((s) => [s.id, s]));
export const EXIT_SLOTS = ['A', 'B', 'C'];
export const exitOn = () => SET.exitModule !== false;
export const caseCount = (sid) => Math.min(3, SET.exit?.cases?.[sid] ?? (sid === '2b' ? 2 : 3));
export const passedOverOn = () => !!SET.exit?.passedOver;

// Sum of the five value scores (the same order as the average, without rounding).
const valueSum = (p) => DIMS.reduce((a, d) => a + p.scores[d], 0);

// choices: the stored choices in order. Paid, non-check turns only. Turn numbers count every stored turn from 1,
// as the analysis file does (task). Returns { cases: [{ slot, id, turn, presentation }], passed: {...} | null }.
export function pickCases(design, sid, choices, { n = caseCount(sid), passedOver = passedOverOn() } = {}) {
  const first = new Map(), advanced = new Map();
  (choices || []).forEach((c, i) => {
    if (c.check || c.practice) return;
    for (const id of c.ids) if (!first.has(id)) first.set(id, { turn: i + 1, presentation: c.presentation });
    if (!advanced.has(c.profileId)) advanced.set(c.profileId, i);
  });
  const cand = [...advanced.entries()].map(([id, at]) => ({ id, at, p: design.profiles[id], v: valueSum(design.profiles[id]) }));
  const used = new Set();
  // Ties go to the earliest turn; a technology already used is skipped, so the next in line is taken.
  const take = (list, cmp) => { const x = list.filter((c) => !used.has(c.id)).sort((a, b) => cmp(a, b) || a.at - b.at)[0]; if (x) used.add(x.id); return x; };
  const hi = (a, b) => b.v - a.v, lo = (a, b) => a.v - b.v;
  const rules = [
    () => take(cand, hi),                                                    // A: highest value average
    () => take(cand, lo),                                                    // B: lowest value average
    () => take(cand.filter((c) => c.p.tr === 5 || c.p.tr === 6), lo)        // C (2a): readiness 5 or 6, lowest average;
      || take(cand, (a, b) => b.p.tr - a.p.tr || a.v - b.v),                 //   if none, highest readiness, then lowest average
  ];
  const cases = [];
  for (let k = 0; k < n; k++) { const x = rules[k](); if (x) cases.push({ slot: EXIT_SLOTS[k], id: x.id, turn: first.get(x.id).turn, presentation: first.get(x.id).presentation }); }
  let passed = null;
  if (passedOver) {
    const never = [...first.keys()].filter((id) => !advanced.has(id)).map((id) => ({ id, at: first.get(id).turn, v: valueSum(design.profiles[id]) }));
    const x = never.sort((a, b) => b.v - a.v || a.at - b.at)[0];
    if (x) passed = { slot: 'P', id: x.id, turn: first.get(x.id).turn, presentation: first.get(x.id).presentation };
  }
  return { cases, passed };
}

// The weakest area(s) of a profile: every area tied for the lowest score counts as correct.
export const weakestOf = (p) => { const m = Math.min(...DIMS.map((d) => p.scores[d])); return DIMS.filter((d) => p.scores[d] === m); };

// Forms: a cyclic Latin square of the three forms over the three case slots. Each run of three units (matched pairs)
// takes each row once, in a shuffled order, so every form meets every slot equally often. Study 2b uses the first two
// columns of the same rows.
const SQUARE = [0, 1, 2].map((r) => [0, 1, 2].map((s) => EXIT_FORMS[(r + s) % 3]));
// Scenarios: each run of seven units deals from one shuffled order of the seven, unit j starting at j x need, so no
// scenario repeats within a person (need is at most seven) and each is used need times per run.
export function exitPlan(seed, study, unit) {
  const n = caseCount(study.id), need = 2 * n;
  const row = makeRng(`${seed}|${study.id}|exitform${Math.floor(unit / 3)}`).shuffle([0, 1, 2])[unit % 3];
  const order = makeRng(`${seed}|${study.id}|exitscen${Math.floor(unit / 7)}`).shuffle(SCENARIOS.map((s) => s.id));
  const j = unit % 7, dealt = Array.from({ length: need }, (_, m) => order[(j * need + m) % order.length]);
  return { forms: SQUARE[row].slice(0, n), scenarios: Array.from({ length: n }, (_, k) => dealt.slice(2 * k, 2 * k + 2)) };
}
// The preference page: case A in all three forms, in an order drawn from the person's code.
export const prefOrder = (code) => makeRng(`${code}|vizorder`).shuffle(EXIT_FORMS);

// The step names of the module, in order.
export const exitSteps = (sid) => (exitOn() ? ['exit', ...Array.from({ length: caseCount(sid) }, (_, i) => `exitcase:${i}`), ...(passedOverOn() ? ['exitpass'] : []), 'exitpref'] : []);
