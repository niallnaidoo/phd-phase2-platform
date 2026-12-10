// "Your decisions" (10 Dec): what a person's own paid choices went with, in plain counts. Used by the results page
// after the performance review and by the debrief email once collection closes. On-screen attributes only: readiness,
// the average of the five value criteria, and cost. Never the sealed expert rating, never the arm, never other people
// (the debrief comparison is worked out separately and only after collection closes).
import { DIMS } from './config.js';

const value = (p) => DIMS.reduce((s, d) => s + p.scores[d], 0) / DIMS.length;
export const RESULT_KEYS = ['tr', 'value', 'cost'];

// design: DESIGN. plan: the person's plan. choices: their locked-in choices. Check turns are left out.
export function decisionSummary(design, plan, choices) {
  const out = { tr: { with: 0, of: 0 }, value: { with: 0, of: 0 }, cost: { with: 0, of: 0 }, turns: 0 };
  for (const c of choices || []) {
    if (c.check || c.auto) continue;
    const tk = plan?.blocks?.[c.b]?.tasks?.[c.t]; if (!tk) continue;
    const pair = design.rows[tk.row], other = pair.find((id) => id !== c.profileId);
    if (other == null) continue;
    const a = design.profiles[c.profileId], b = design.profiles[other];
    out.turns++;
    if (a.tr !== b.tr) { out.tr.of++; if (a.tr > b.tr) out.tr.with++; }
    const va = value(a), vb = value(b);
    if (Math.abs(va - vb) > 1e-9) { out.value.of++; if (va > vb) out.value.with++; }
    if (a.cost !== b.cost) { out.cost.of++; if (a.cost < b.cost) out.cost.with++; }
  }
  return out;
}
export const share = (x) => (x.of ? x.with / x.of : null);
// The order the person's choices put the three in, most followed first.
export const revealedOrder = (s) => RESULT_KEYS.filter((k) => s[k].of).sort((a, b) => share(s[b]) - share(s[a]));
// Median share in a group, for the debrief comparison. Groups under five people get nothing.
export function groupMedians(summaries, minGroup = 5) {
  if (summaries.length < minGroup) return null;
  const med = (v) => { const a = v.filter((x) => x != null).sort((x, y) => x - y); return a.length ? a[Math.floor((a.length - 1) / 2)] : null; };
  return Object.fromEntries(RESULT_KEYS.map((k) => [k, med(summaries.map((s) => share(s[k])))]));
}
