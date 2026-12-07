// Decision paths: the console's views, drawn from engine/paths.js summaries. Used by the reviewer console (simulated
// people) and the live console (real people, from the server). Descriptions with counts; no significance tests.
import { esc } from './core.js';
import { PATH_NAMES, MIN_GROUP } from '../engine/paths.js';
import { NEXT } from '../engine/content.js';

const BLUE = '#0086C0', INK = '#111111', GREY = '#858C93', RULE = '#D5D9DC';
const SHORT = { tr: 'Readiness', stakeholder: 'Stakeholder', resource: 'Resources', regulatory: 'Regulatory', evidence: 'Evidence', fit: 'Fit', cost: 'Cost', budget: 'Budget share' };
const ARM = { rewarded: ['Rewarded', BLUE], unrewarded: ['Unrewarded', INK] };
const p100 = (v) => (v == null ? '' : Math.round(v * 100) + '%');
const T = (x, y, s, a = 'start', cls = '') => `<text x="${x}" y="${y}" text-anchor="${a}" class="${cls}">${s}</text>`;
const L = (x1, y1, x2, y2, c = RULE, w = 1, d = '') => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${c}" stroke-width="${w}" ${d ? `stroke-dasharray="${d}"` : ''}/>`;
const svg = (w, h, body, label) => `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(label)}">${body}</svg>`;
const key = (items) => `<div class="key">${items.map(([n, c, hollow]) => `<span><svg viewBox="0 0 24 12"><circle cx="12" cy="6" r="4.5" fill="${hollow ? '#fff' : c}" stroke="${c}" stroke-width="2"/></svg>${n}</span>`).join('')}</div>`;
const panel = (title, sub, body) => `<section class="card stack"><div><h2>${title}</h2><p class="small mute">${sub}</p></div>${body}</section>`;

// One small chart per criterion: follow rate at each reward level, one line per arm.
// bud: 'all', or a budget level (tight, ample) to draw the same panel on those turns only (budget as context, 6 Dec).
function groupPanel(S, bud = 'all') {
  const G = bud !== 'all' && S.byBudget?.[bud] ? S.byBudget[bud] : S.group;
  const W = 250, H = 150, x0 = 34, x1 = W - 14, y = (v) => 16 + (1 - v) * (H - 44), xs = (i) => x0 + (S.weights.length > 1 ? i / (S.weights.length - 1) : 0.5) * (x1 - x0);
  const one = (k) => {
    let b = '';
    for (const v of [0, 0.5, 1]) b += L(x0, y(v), x1, y(v)) + T(x0 - 6, y(v) + 4, Math.round(v * 100), 'end');
    S.weights.forEach((w, i) => { b += T(xs(i), H - 8, w + '%', 'middle'); });
    for (const a of S.arms) {
      const [name, c] = ARM[a] || [a, GREY], pts = S.weights.map((w, i) => [i, G[k][a][w]]);
      const drawn = pts.filter(([, z]) => z.r != null);
      if (drawn.length > 1) b += `<polyline fill="none" stroke="${c}" stroke-width="2" points="${drawn.map(([i, z]) => `${xs(i)},${y(z.r)}`).join(' ')}"/>`;
      for (const [i, z] of pts) b += z.r == null ? `<circle cx="${xs(i)}" cy="${H - 26}" r="3" fill="none" stroke="${GREY}" data-tip="${name}, ${S.weights[i]}%: fewer than ${MIN_GROUP} people, not shown"/>` : `<circle cx="${xs(i)}" cy="${y(z.r)}" r="4.5" fill="${c}" data-tip="${esc(PATH_NAMES[k])}, ${name}, ${S.weights[i]}%: went with the better side ${p100(z.r)} of the time; ${z.people} people, ${z.turns} turns"/>`;
    }
    const st = S.stated?.[k];
    return `<div class="stack gap8"><div class="row between"><b class="small">${SHORT[k]}</b>${st?.mean != null ? `<span class="small mute" title="Mean stated rank on the ranking page, ${st.people} people">stated rank ${st.mean.toFixed(1)} of ${st.of}</span>` : st ? '<span class="small mute">stated rank: too few</span>' : ''}</div>${svg(W, H, b, `Follow rate on ${PATH_NAMES[k]} by reward level and arm`)}</div>`;
  };
  const toggle = S.budgetLevels?.length ? `<div class="seg" role="group" aria-label="Budget level">${['all', ...S.budgetLevels].map((l) => `<button class="btn sm" data-do="pathbud" data-arg="${l}" aria-pressed="${bud === l}">${l === 'all' ? 'All turns' : l[0].toUpperCase() + l.slice(1) + ' budget'}</button>`).join('')}</div>` : '';
  return panel('What rises with readiness pay, and what gives way', `${bud !== 'all' ? `<b>${esc(bud[0].toUpperCase() + bud.slice(1))}-budget turns only.</b> ` : ''}Per cent of turns where people went with the better side on each criterion, at each reward level, by arm. Each person counts once. ${S.people} people. Points with fewer than ${MIN_GROUP} people are left out. Beside each name: the mean rank people gave it on the ranking page after all choices (1 = mattered most), to set the stated ranking beside the revealed one.`,
    `${toggle}<div class="pgrid">${S.keys.map(one).join('')}</div>${key(S.arms.map((a) => ARM[a] || [a, GREY]))}`);
}
// First half against second half of each round, all rounds together.
function driftPanel(S) {
  const W = 560, rowH = 26, x0 = 150, x1 = W - 60, x = (v) => x0 + v * (x1 - x0), H = S.keys.length * rowH + 30; let b = '';
  for (const v of [0, 0.5, 1]) b += L(x(v), 4, x(v), H - 22) + T(x(v), H - 6, Math.round(v * 100) + '%', 'middle');
  S.keys.forEach((k, i) => { const yy = 18 + i * rowH, f = S.drift[k].first, s = S.drift[k].second; b += T(x0 - 10, yy + 4, SHORT[k], 'end');
    if (f.r == null || s.r == null) { b += T(x0, yy + 4, `fewer than ${MIN_GROUP} people`, 'start', 'mute'); return; }
    b += L(x(f.r), yy, x(s.r), yy, GREY, 2) + `<circle cx="${x(f.r)}" cy="${yy}" r="5" fill="#fff" stroke="${INK}" stroke-width="2" data-tip="${esc(PATH_NAMES[k])}, first half: ${p100(f.r)} (${f.people} people, ${f.turns} turns)"/><circle cx="${x(s.r)}" cy="${yy}" r="5" fill="${INK}" data-tip="${esc(PATH_NAMES[k])}, second half: ${p100(s.r)} (${s.people} people, ${s.turns} turns)"/>` + T(x1 + 8, yy + 4, `${s.r - f.r >= 0 ? '+' : ''}${Math.round((s.r - f.r) * 100)}`, 'start', 'mute'); });
  return panel('Drift within a round', 'Follow rate in the first half of each round against the second half. The halves are also the two presentations, in an order drawn by chance, so this mixes drift with presentation within a person.', svg(W, H, b, 'Follow rate, first against second half of a round') + key([['First half', INK, true], ['Second half', INK]]));
}
// What is given up most, and whether the next step comes back to it.
function sacrificePanel(S) {
  const rows = S.keys.map((k) => { const z = S.sacrifice[k]; return `<tr><td>${SHORT[k]}</td><td>${z.suppressed ? `<span class="mute">fewer than ${MIN_GROUP} people</span>` : `<span class="hbar" style="--w:${Math.round((z.share || 0) * 100 / Math.max(...S.keys.map((j) => S.sacrifice[j].share || 0), 0.01))}%"></span>${p100(z.share)}`}</td><td class="n">${z.turns}</td><td class="n">${!z.hasStep ? '<span class="mute">no step</span>' : z.backTo == null ? '<span class="mute">n/a</span>' : `${p100(z.backTo)} <span class="small mute">of ${z.backBase}</span>`}</td></tr>`; }).join('');
  return panel('What is given up, and whether the next step comes back to it', 'Largest sacrifice: the criterion with the biggest gap against the choice, gaps scaled by each criterion’s range. Back to it: of the turns where it was the largest sacrifice and a next step was picked, how often a step addressed it.',
    `<div class="scroll"><table><thead><tr><th>Criterion</th><th>Largest sacrifice</th><th class="n">Turns</th><th class="n">Next step back to it</th></tr></thead><tbody>${rows}</tbody></table></div>`);
}
// Next phase card (6 Dec): intended allocation of effort, descriptive. Each person counts once per cell.
function nextPhasePanel(S) {
  const N = S.nextPhase; if (!N) return '';
  const c = (z, f = (v) => p100(v)) => (z.r == null ? `<span class="mute">fewer than ${MIN_GROUP} people</span>` : `${f(z.r)} <span class="small mute">(${z.people} people, ${z.turns} turns)</span>`);
  const num = (v) => v.toFixed(2);
  const rounds = Object.keys(N.gap);
  const steps = `<table><thead><tr><th>Arm</th><th class="n">Round</th><th>Cards with a technical step</th><th>Value steps per card</th></tr></thead><tbody>${Object.entries(N.steps).flatMap(([a, R]) => Object.entries(R).map(([b, z]) => `<tr><td>${(ARM[a] || [a])[0]}</td><td class="n">${b}</td><td>${c(z.technical)}</td><td>${c(z.value, num)}</td></tr>`)).join('')}</tbody></table>`;
  const gap = `<table><thead><tr><th class="n">Round</th><th>Target minus current level</th></tr></thead><tbody>${rounds.map((b) => `<tr><td class="n">${b}</td><td>${c(N.gap[b], num)}</td></tr>`).join('')}</tbody></table>`;
  const gets = `<table><thead><tr><th>Turns</th><th>Answered yes, it will get there</th></tr></thead><tbody>${Object.entries(N.getsByBudget).map(([l, z]) => `<tr><td>${esc(l[0].toUpperCase() + l.slice(1))} budget</td><td>${c(z)}</td></tr>`).join('')}${Object.entries(N.getsByCost).map(([l, z]) => `<tr><td>Cost ${esc(l)} of the budget</td><td>${c(z)}</td></tr>`).join('')}</tbody></table>`;
  return panel('Next phase: what people would do with the technology they advanced', 'Recorded after Lock in, unpaid. Technical against value steps by round and arm; how far above its current level people aim; and whether they think the stated cost and budget will get it there. Target level and "will it get there" are asked on one turn in four.', `<div class="grid2"><div class="scroll">${steps}</div><div class="stack"><div class="scroll">${gap}</div><div class="scroll">${gets}</div></div></div>`);
}
export function pathsPanels(S, bud = 'all') {
  if (!S.people) return panel('Decision paths', 'Nothing to show yet.', '<p class="mute">No finished sessions are open to this view.</p>');
  return `<div class="stack gap24">${groupPanel(S, bud)}<div class="grid2">${driftPanel(S)}${sacrificePanel(S)}</div>${nextPhasePanel(S)}</div>`;
}
// One person's turns in order: what they went with, what they gave up, and the next step chosen.
export function personView(P, keys) {
  const mark = (x, k) => { const v = x.went[k]; const big = x.largest === k; return `<td class="pm ${v === 1 ? 'up' : v === -1 ? 'down' : ''}" title="${esc(PATH_NAMES[k])}: ${v === 1 ? 'went with it' : v === -1 ? (big ? 'gave it up: largest sacrifice' : 'gave it up') : v === 0 ? 'equal' : 'not shown'}"><span class="${big ? 'big' : ''}">${v === 1 ? '▲' : v === -1 ? '▼' : v === 0 ? '·' : ''}</span></td>`; };
  const rows = P.turns.map((x) => `<tr class="${x.check ? 'mute' : ''}"><td class="n">${x.round}</td><td class="n">${x.weight}%</td><td class="n">${x.turn}</td><td>${x.presentation}${x.check ? ' (check)' : ''}</td>${keys.map((k) => mark(x, k)).join('')}<td>${x.steps.length ? x.steps.map((k) => `<span class="chip ${x.traded.includes(k) ? 'ok' : ''}" title="${esc(NEXT[k])}">${SHORT[k]}</span>`).join(' ') : '<span class="mute">none</span>'}</td></tr>`).join('');
  // Study 2b (6 Dec): the practitioner's own follow rates beside the range among Group A, unrewarded arm, Study 2a, at the same weights.
  const ws = P.ref ? [...new Set(Object.values(P.own || {}).flatMap((o) => Object.keys(o)))].sort((a, b) => a - b) : [];
  const ref = P.ref ? `<div class="scroll"><table><caption class="small">Follow rates beside Group A, unrewarded arm, Study 2a, at the same reward weights: rates only, never single turns</caption><thead><tr><th>Criterion</th>${ws.map((w) => `<th>${w}%: this person</th><th>Group A range</th>`).join('')}</tr></thead><tbody>${keys.map((k) => `<tr><td>${SHORT[k]}</td>${ws.map((w) => { const o = P.own?.[k]?.[w], r = P.ref?.[k]?.[w]; const out = o != null && r && !r.suppressed && (o < r.lo || o > r.hi); return `<td class="n ${out ? 'warn' : ''}">${o == null ? '' : p100(o)}</td><td class="small">${!r ? '<span class="mute">none</span>' : r.suppressed ? `<span class="mute">fewer than ${MIN_GROUP} people</span>` : `${p100(r.lo)} to ${p100(r.hi)} <span class="mute">(${r.people})</span>`}</td>`; }).join('')}</tr>`).join('')}</tbody></table></div>` : '';
  const stated = (P.rank || []).length ? `<p class="small"><b>Stated ranking:</b> ${P.rank.map((k, i) => `${i + 1} ${SHORT[k] || esc(k)}`).join(', ')}</p>` : '<p class="small mute">No stated ranking.</p>';
  return panel(`Person ${esc(P.code)}`, `Group ${esc(P.stratum)}, ${esc(P.arm)} arm. ▲ went with the better side, ▼ gave it up (outlined: the largest sacrifice), · equal. A highlighted next step addresses something given up on that turn. Research team only.`,
    `${stated}${ref}<div class="scroll"><table class="ptable"><thead><tr><th class="n">Round</th><th class="n">Weight</th><th class="n">Turn</th><th>Shown as</th>${keys.map((k) => `<th class="pm" title="${esc(PATH_NAMES[k])}">${SHORT[k]}</th>`).join('')}<th>Next step</th></tr></thead><tbody>${rows}</tbody></table></div>`);
}
// The pair view (6 Dec): two people with identical screens, one in each arm; the turns where they chose differently.
export function pairView(V, title) {
  if (!V) return '';
  const arms = Object.keys(V.differ[0] || {}).filter((k) => ARM[k]);
  const list = (z) => (z.length ? z.map((k) => SHORT[k] || esc(k)).join(', ') : '<span class="mute">nothing</span>');
  const rows = V.differ.map((x) => `<tr><td class="n">${x.round}</td><td class="n">${x.weight}%</td><td class="n">${x.turn}</td><td>${x.presentation}</td>${arms.map((a) => `<td>${x[a].side ? 'right' : 'left'}: went with ${list(x[a].went)}; traded away ${list(x[a].traded)}</td>`).join('')}</tr>`).join('');
  return panel(title, `Same screens, different arm. They chose the same technology on ${V.agree == null ? '' : p100(V.agree)} of ${V.turns} paid turns; the turns where they differed are listed. Research team only.`,
    V.differ.length ? `<div class="scroll"><table><thead><tr><th class="n">Round</th><th class="n">Weight</th><th class="n">Turn</th><th>Shown as</th>${arms.map((a) => `<th>${ARM[a][0]} arm</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div>` : '<p class="mute">They chose the same technology on every turn.</p>');
}
export const PATHS_NOTE = '<p class="small mute read">Exploratory and descriptive. Run after the confirmatory analysis and used to interpret it, above all for Study 2b. No significance tests: rates are reported with their counts. Available on pilot data, and on main-study data only after fieldwork closes.</p>';
