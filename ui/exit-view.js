// Exit module (6 Dec): the console's tables, from engine/exit-data.js exitSummary. Counts beside every rate; no tests.
import { esc } from './core.js';
import { MIN_EXIT } from '../engine/exit-data.js';
import { ATTR } from '../engine/content.js';

const FORM = { radar: 'Radar', bars: 'Numbers and bars', ladder: 'Maturity ladder' };
const p100 = (v) => (v == null ? '' : Math.round(v * 100) + '%');
const few = (cols) => `<td colspan="${cols}" class="mute">fewer than ${MIN_EXIT} people</td>`;
const bar = (v) => `<span class="hbar" style="width:${Math.round((v || 0) * 70)}px;max-width:none"></span>`;
export function exitPanels(X, note = '') {
  if (!X || !X.people) return `<section class="card stack"><h2>Looking back (exit module)</h2><p class="mute">No one has reached the exit module yet.</p></section>`;
  const dec = (name, z) => `<tr><td>${name}</td>${z.suppressed ? few(3) : `<td>${bar(z.stop)}${p100(z.stop)}</td><td class="n">${p100(z.hold)}</td><td class="n">${p100(z.go)}</td>`}<td class="n">${z.n}</td><td class="n">${z.people}</td></tr>`;
  const crit = Object.entries(X.criteria).map(([c, z]) => dec(esc(ATTR[c]?.name || c), z)).join('');
  const forms = Object.entries(X.forms).map(([f, z]) => `<tr><td>${FORM[f] || f}</td>${z.suppressed ? few(2) : `<td>${bar(z.accuracy)}${p100(z.accuracy)}</td><td class="n">${z.medianMs == null ? '' : (z.medianMs / 1000).toFixed(1) + ' s'}</td>`}<td class="n">${z.cases}</td><td class="n">${z.people}</td><td class="n">${z.pref.suppressed ? `<span class="mute">fewer than ${MIN_EXIT}</span>` : `${z.pref.n} <span class="small mute">(${p100(z.pref.share)})</span>`}</td></tr>`).join('');
  return `<section class="card stack"><div><h2>Looking back: what would make people stop</h2><p class="small mute">After each scenario, the share who would stop, hold or continue, by the criterion the scenario weakens. The first row is the decision before any scenario. ${X.people} people. ${note}</p></div>
  <div class="scroll"><table><thead><tr><th>Scenario weakens</th><th>Stop</th><th class="n">Hold</th><th class="n">Continue</th><th class="n">Decisions</th><th class="n">People</th></tr></thead><tbody>${dec('<i>Before any scenario</i> (take forward = continue)', X.baseline)}${crit}</tbody></table></div></section>
  <section class="card stack"><div><h2>Looking back: which drawing people read best, and which they want</h2><p class="small mute">Reading: share of cases where "Which area is weakest?" was answered with an area tied for lowest, and the median time to answer. Preference: how many chose each form for their office, set beside accuracy.</p></div>
  <div class="scroll"><table><thead><tr><th>Form</th><th>Read correctly</th><th class="n">Median time</th><th class="n">Cases</th><th class="n">People</th><th class="n">Preferred by</th></tr></thead><tbody>${forms}</tbody></table></div></section>`;
}
