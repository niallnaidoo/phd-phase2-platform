// Timing (Part D) and the pilot report (6 Dec). Pure: computed from stored sessions. Descriptive only, counts with every
// figure, no significance tests, and any cell with fewer than five people is left out.
//
// people: [{ code, study, phase, st, arm, pair, freq, viz, ch: choices, pageMs, agree, rankMs }] as stored.
import { DIMS } from './config.js';
import { choicePath } from './paths.js';
import { pairSummary } from './paths.js';

export const MIN_CELL = 5;
const med = (a) => { const v = a.filter((x) => x != null && Number.isFinite(x)).sort((x, y) => x - y); return v.length ? v[Math.floor((v.length - 1) / 2)] : null; };
const mean = (a) => { const v = a.filter((x) => x != null && Number.isFinite(x)); return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null; };
// A figure over people: suppressed under five, always with its counts.
const pub = (f) => ({ median: f.v ? med(f.v) : null, people: f.people, suppressed: !!f.suppressed });
const fig = (vals, turns = null) => { const v = vals.filter((x) => x != null && Number.isFinite(x)); return v.length < MIN_CELL ? { v: null, people: v.length, turns, suppressed: true } : { v, people: v.length, turns }; };

// Page types: a step's kind (task:0:3 -> task, practice:scored -> practice, exitcase:1 -> exitcase).
export const pageKind = (step) => (step.startsWith('practice') ? 'practice' : step.split(':')[0]);
const EXIT = (k) => k === 'exit' || k.startsWith('exit');

// ---- Part D: timing ----
export function timingSummary(people) {
  const out = {};
  for (const sid of [...new Set(people.map((p) => p.study))].sort()) {
    const P = people.filter((p) => p.study === sid), kinds = [...new Set(P.flatMap((p) => Object.keys(p.pageMs || {}).map(pageKind)))].sort();
    const perKind = (k) => P.map((p) => { const ms = Object.entries(p.pageMs || {}).filter(([s]) => pageKind(s) === k).reduce((a, [, v]) => a + v, 0); return ms || null; });
    const pages = Object.fromEntries(kinds.map((k) => { return [k, pub(fig(perKind(k)))]; }));
    const turns = (keep) => { const own = P.map((p) => med((p.ch || []).filter((c) => !c.auto && c.rt > 0 && keep(c)).map((c) => c.rt))); return pub(fig(own)); };
    const card = (pick) => { const own = P.map((p) => med((p.ch || []).filter((c) => c.reflected).map(pick))); return pub(fig(own)); };
    const total = fig(P.map((p) => { const v = Object.values(p.pageMs || {}).reduce((a, b) => a + b, 0); return v || null; }));
    const exitMs = fig(P.map((p) => Object.entries(p.pageMs || {}).filter(([s]) => EXIT(s)).reduce((a, [, v]) => a + v, 0) || null));
    // Projected total: for each page type, the median person's time on it, added up. Uses every page type that has data.
    const projected = Object.values(pages).every((x) => x.median == null) ? null : Object.values(pages).reduce((a, x) => a + (x.median || 0), 0);
    out[sid] = { people: P.length, total: pub(total), pages, projected,
      turns: { scored: turns((c) => c.presentation === 'scored'), narrative: turns((c) => c.presentation === 'narrative') },
      card: { whole: card((c) => c.reflectMs), steps: card((c) => c.cardItemMs?.steps), target: card((c) => c.cardItemMs?.target), gets: card((c) => c.cardItemMs?.gets) },
      ranking: pages.rank || pub(fig([])), exit: pub(exitMs) };
  }
  return out;
}

// ---- The pilot report ----
// A person's value follow rate on a set of turns: share of value-criterion comparisons where they went with the better side.
const valueRate = (design, ch) => { let up = 0, n = 0; for (const c of ch) { if (c.check) continue; const x = choicePath(design, c); for (const k of DIMS) if (x.went[k] === 1 || x.went[k] === -1) { n++; if (x.went[k] === 1) up++; } } return n ? up / n : null; };
const halfOf = (ch) => { const first = {}; for (const c of ch) if (!c.check && first[c.b ?? c.weight] == null) first[c.b ?? c.weight] = c.presentation; return (c) => (c.presentation === first[c.b ?? c.weight] ? 'first' : 'second'); };
const diffFig = (design, P, keep = () => true) => {
  const sc = P.map((p) => valueRate(design, p.ch.filter((c) => c.presentation === 'scored' && keep(p, c)))), tx = P.map((p) => valueRate(design, p.ch.filter((c) => c.presentation === 'narrative' && keep(p, c))));
  const a = fig(sc), b = fig(tx); return { scored: a.v ? mean(a.v) : null, text: b.v ? mean(b.v) : null, diff: a.v && b.v ? mean(a.v) - mean(b.v) : null, people: [a.people, b.people], suppressed: !a.v || !b.v };
};
export function pilotReport(design, all, { pilotOnly = true } = {}) {
  const people = all.filter((p) => !pilotOnly || p.phase === 'pilot');
  const timing = timingSummary(people);
  const freq = Object.fromEntries(['every', 'quarter'].map((f) => [f, diffFig(design, people.filter((p) => (p.freq || 'every') === f))]));
  const carry = Object.fromEntries(['first', 'second'].map((h) => [h, diffFig(design, people, (p, c) => halfOf(p.ch)(c) === h)]));
  const viz = Object.fromEntries(['radar', 'bars'].map((v) => { const P = people.filter((p) => (p.viz || 'radar') === v), r = fig(P.map((p) => valueRate(design, p.ch.filter((c) => c.presentation === 'scored')))), t = fig(P.map((p) => med(p.ch.filter((c) => c.presentation === 'scored' && c.rt > 0 && !c.auto).map((c) => c.rt)))); return [v, { follow: r.v ? mean(r.v) : null, turnMs: t.v ? med(t.v) : null, people: r.people, suppressed: !r.v }]; }));
  // Shelf variety: a choice "adds variety" when its kind is not yet on the shelf; chance is the share of the two kinds shown
  // that were new, averaged over the same turns.
  const shelfT = people.flatMap((p) => p.ch.filter((c) => !c.check && Array.isArray(c.shelfBefore) && c.shelfBefore.length).map((c) => { const k = (id) => design.profiles[id].category; return { who: p.code, hit: c.shelfBefore.includes(k(c.profileId)) ? 0 : 1, chance: c.ids.filter((id) => !c.shelfBefore.includes(k(id))).length / 2 }; }));
  const shelfPeople = new Set(shelfT.map((x) => x.who)).size;
  const shelf = shelfPeople < MIN_CELL ? { suppressed: true, people: shelfPeople, turns: shelfT.length } : { share: mean(shelfT.map((x) => x.hit)), chance: mean(shelfT.map((x) => x.chance)), people: shelfPeople, turns: shelfT.length };
  const rounds = people.flatMap((p) => Object.values(p.agree || {}));
  const agP = people.filter((p) => Object.keys(p.agree || {}).length);
  const agreement = agP.length < MIN_CELL ? { suppressed: true, people: agP.length } : { meanAttempts: mean(rounds.map((r) => r.attempts || 0)), firstTime: mean(rounds.map((r) => ((r.attempts || 0) <= 1 ? 1 : 0))), helpPerPerson: mean(agP.map((p) => Object.values(p.agree).reduce((a, r) => a + (r.help || 0), 0))), anyHelp: mean(agP.map((p) => (Object.values(p.agree).some((r) => r.help) ? 1 : 0))), people: agP.length, rounds: rounds.length };
  const ps = pairSummary(people), arms = ps.pairs * 2 < MIN_CELL ? { suppressed: true, pairs: ps.pairs, turns: ps.turns } : { share: ps.share, pairs: ps.pairs, turns: ps.turns, differ: ps.differ };
  // Risk item (10 Dec): description only, never used in assignment, pay or any score. 11 = prefer not to say.
  const riskCell = (P) => { const v = P.map((p) => p.risk).filter((x) => Number.isInteger(x) && x >= 0 && x <= 10); return { people: P.length, answered: v.length, declined: P.filter((p) => p.risk === 11).length, median: v.length >= MIN_CELL ? med(v) : null, counts: v.length >= MIN_CELL ? Array.from({ length: 11 }, (_, i) => v.filter((x) => x === i).length) : null }; };
  const risk = Object.fromEntries([...new Set(people.map((p) => `${p.st}|${p.arm}`))].sort().map((k) => [k, riskCell(people.filter((p) => `${p.st}|${p.arm}` === k))]));
  // Attention checks (11 Dec, data quality): share passed, over everyone, never split by condition. In a check pair the better technology is the lower id.
  const ckT = people.flatMap((p) => p.ch.filter((c) => c.check && Array.isArray(c.ids)).map((c) => (c.profileId === Math.min(...c.ids) ? 1 : 0)));
  const ckP = people.filter((p) => p.ch.some((c) => c.check)).length;
  const checks = ckP < MIN_CELL ? { suppressed: true, people: ckP, turns: ckT.length } : { passed: mean(ckT), people: ckP, turns: ckT.length, allPassed: people.filter((p) => p.ch.filter((c) => c.check && Array.isArray(c.ids)).every((c) => c.profileId === Math.min(...c.ids))).length };
  return { checks, risk, people: people.length, byStudy: Object.fromEntries([...new Set(people.map((p) => p.study))].map((s) => [s, people.filter((p) => p.study === s).length])), timing, freq, carry, viz, shelf, agreement, arms };
}
