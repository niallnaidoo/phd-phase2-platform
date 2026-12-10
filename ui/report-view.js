// Console views for Part D timing and the pilot report (6 Dec). Drawn from engine/report.js. Counts with every figure;
// cells with fewer than five people are left out; no significance tests.
import { esc } from './core.js';
import { MIN_CELL } from '../engine/report.js';

const NAMES = { welcome: 'Welcome', consent: 'Consent', screening: 'Screening', criteria: 'Criteria questions', regime: 'Your office', knowledge: 'Knowledge questions', role: 'Your role', attributes: 'What you will see', pay: 'How you are paid', practice: 'Practice turns', intro: 'Round agreement', task: 'Choice turns, whole', check: 'Round check', break: 'Round end', recovery: 'Recovery task', rank: 'Ranking page', exit: 'Exit module, start', exitcase: 'Exit module, cases', exitpass: 'Exit module, passed over', exitpref: 'Exit module, preference', profile: 'Profile questions', earnings: 'Performance review', details: 'Payment details', debrief: 'Debrief', vignette: 'Cases (2b)', uhirl: 'Instrument (2b)' };
const few = (n) => `<span class="mute">fewer than ${MIN_CELL} people (${n})</span>`;
const sec = (ms) => (ms == null ? '' : ms >= 90000 ? `${(ms / 60000).toFixed(1)} min` : `${Math.round(ms / 1000)} s`);
const cellT = (z) => (!z || z.suppressed || z.median == null ? few(z?.people ?? 0) : `<b>${sec(z.median)}</b> <span class="small mute">(${z.people} people)</span>`);
const pct = (v) => (v == null ? '' : Math.round(v * 1000) / 10 + '%');
const pp = (v) => (v == null ? '' : `${v >= 0 ? '+' : '−'}${Math.abs(Math.round(v * 1000) / 10)} points`);
const panel = (title, sub, body) => `<section class="card stack"><div><h2>${title}</h2><p class="small mute">${sub}</p></div>${body}</section>`;

export function timingPanels(T, note = '') {
  const ids = Object.keys(T || {});
  if (!ids.length) return panel('Timing', note || 'No finished sessions yet.', '<p class="mute">Nothing to show.</p>');
  return ids.map((sid) => { const t = T[sid];
    const pages = Object.entries(t.pages).sort((a, b) => (b[1].median || 0) - (a[1].median || 0)).map(([k, z]) => `<tr><td>${esc(NAMES[k] || k)}</td><td>${cellT(z)}</td></tr>`).join('');
    const items = [['Scored turn, up to Lock in', t.turns.scored], ['Text turn, up to Lock in', t.turns.narrative], ['After-choice card, whole', t.card.whole], ['Card: next steps (to last touch)', t.card.steps], ['Card: target level (to last touch)', t.card.target], ['Card: will it get there (to last touch)', t.card.gets], ['Ranking page', t.ranking], ['Exit module, all pages', t.exit]].map(([l, z]) => `<tr><td>${l}</td><td>${cellT(z)}</td></tr>`).join('');
    return panel(`Timing, Study ${esc(sid)}`, `${t.people} finished sessions. Medians: each person counts once. Page times are capped at 15 minutes a visit. ${note}`,
      `<p><b>Median session:</b> ${cellT(t.total)}. <b>Projected total</b> (the median person's time on each page type, added up): <b>${t.projected == null ? 'no data' : sec(t.projected)}</b>.</p><div class="grid2"><div class="scroll"><table><thead><tr><th>Turn, card, ranking and exit</th><th>Median</th></tr></thead><tbody>${items}</tbody></table></div><div class="scroll"><table><thead><tr><th>Page type</th><th>Median per person</th></tr></thead><tbody>${pages}</tbody></table></div></div>`); }).join('');
}

export function pilotPanels(R, note = '') {
  if (!R || !R.people) return panel('Pilot report', note || 'No finished pilot sessions yet.', '<p class="mute">Nothing to show.</p>');
  const dRow = (l, z) => `<tr><td>${l}</td>${z.suppressed ? `<td colspan="3">${few(Math.min(...z.people))}</td>` : `<td class="n">${pct(z.scored)}</td><td class="n">${pct(z.text)}</td><td class="n"><b>${pp(z.diff)}</b></td>`}<td class="small mute">${z.people[0]} and ${z.people[1]} people</td></tr>`;
  const dTable = (rows) => `<table><thead><tr><th></th><th class="n">Scored</th><th class="n">Text</th><th class="n">Scored minus text</th><th>Counts</th></tr></thead><tbody>${rows}</tbody></table>`;
  const viz = ['radar', 'bars'].map((v) => { const z = R.viz[v]; return `<tr><td>${v === 'radar' ? 'Radar' : 'Number and bar'}</td>${z.suppressed ? `<td colspan="2">${few(z.people)}</td>` : `<td class="n">${pct(z.follow)}</td><td class="n">${sec(z.turnMs)}</td>`}<td class="small mute">${z.people} people</td></tr>`; }).join('');
  const S = R.shelf, A = R.agreement, M = R.arms, C = R.checks;
  const checksPanel = C ? panel('Attention checks', 'Share of attention-check turns where the clearly better technology was chosen, over everyone (never split by condition).', C.suppressed ? few(C.people) : `<p><b>${pct(C.passed)}</b> of ${C.turns} check turns passed; ${C.allPassed} of ${C.people} people passed every check.</p>`) : '';
  const agreePanel = panel('Agreement', 'Attempts needed to sign each round’s agreement, and how often the rate help was opened.', A.suppressed ? few(A.people) : `<p>Mean attempts per round <b>${A.meanAttempts.toFixed(2)}</b>; signed first time in <b>${pct(A.firstTime)}</b> of rounds. Rate help opened <b>${A.helpPerPerson.toFixed(1)}</b> times per person; at least once by <b>${pct(A.anyHelp)}</b> of people. <span class="small mute">(${A.people} people, ${A.rounds} rounds)</span></p>`);
  // Outcome lock on (11 Dec, Part G): main collection is open, so every panel that compares conditions is left out, for every role.
  if (R.locked) return `<div class="stack gap24">${panel('Pilot report', `Main collection is open, so the outcome lock is on: panels that compare arms, rounds, presentations or display forms are hidden for every role until collection closes. Data-quality panels stay. ${R.people} pilot sessions finished. ${note}`, '')}${timingPanels(R.timing)}<div class="grid2">${agreePanel}${checksPanel}</div></div>`;
  return `<div class="stack gap24">${panel('Pilot report', `From pilot sessions only: ${R.people} finished (${Object.entries(R.byStudy).map(([k, n]) => `${n} in Study ${esc(k)}`).join(', ')}). Counts with every figure, no significance tests, cells under five people left out. ${note}`, '')}
  ${timingPanels(R.timing)}
  <div class="grid2">${panel('Rating frequency', 'Value follow rate (went with the better side on the five value criteria), scored turns minus text turns, for people rating on every turn against one turn in four.', `<div class="scroll">${dTable(dRow('Every turn', R.freq.every) + dRow('One turn in four', R.freq.quarter))}</div>`)}
  ${panel('Carry-over within a round', 'The same difference in the first half of each round against the second half.', `<div class="scroll">${dTable(dRow('First half', R.carry.first) + dRow('Second half', R.carry.second))}</div>`)}</div>
  <div class="grid2">${panel('Visual form', 'Scored turns only: value follow rate and median time per turn, radar against number and bar.', `<div class="scroll"><table><thead><tr><th>Form</th><th class="n">Value follow rate</th><th class="n">Median turn</th><th>Counts</th></tr></thead><tbody>${viz}</tbody></table></div>`)}
  ${panel('Shelf variety', 'Share of choices that took a kind not yet on this round’s portfolio shelf, against the share expected if people chose at random between the two shown.', S.suppressed ? few(S.people) : `<p><b>${pct(S.share)}</b> took a new kind; chance ${pct(S.chance)}. <span class="small mute">(${S.people} people, ${S.turns} turns)</span></p>`)}</div>
  <div class="grid2">${agreePanel}
  ${panel('Arm strength', 'Of all matched-pair turns (same screens, one person in each arm), the share where the two arms chose differently.', M.suppressed ? `<span class="mute">fewer than ${MIN_CELL} people in matched pairs (${M.pairs} pairs)</span>` : `<p><b>${pct(M.share)}</b> of ${M.turns} turns <span class="small mute">(${M.pairs} pairs, ${M.differ} turns differed)</span></p>`)}</div>${riskPanel(R.risk)}${checksPanel}</div>`;
}

// Risk item (10 Dec): general willingness to take risks, 0 to 10, by stratum and arm. Description only; cells under five people left out.
function riskPanel(Rk) {
  if (!Rk || !Object.keys(Rk).length) return '';
  const rows = Object.entries(Rk).map(([k, c]) => { const [st, arm] = k.split('|'); return `<tr><td>${esc(st)}</td><td>${esc(arm)}</td>${c.counts ? `<td class="n"><b>${c.median}</b></td><td class="small">${c.counts.map((n, i) => `<span title="${i}: ${n} people" style="display:inline-block;width:8px;margin-right:1px;vertical-align:bottom;background:currentColor;height:${2 + Math.round((n / Math.max(1, ...c.counts)) * 22)}px"></span>`).join('')}<br><span class="mute">0 to 10</span></td>` : `<td colspan="2">${few(c.answered)}</td>`}<td class="small mute">${c.answered} answered, ${c.declined} preferred not to say, of ${c.people}</td></tr>`; }).join('');
  return panel('Risk item', 'How willing people are, in general, to take risks (0 not at all, 10 very willing), by stratum and arm. Described only: never used in assignment, pay or any score.', `<div class="scroll"><table><thead><tr><th>Stratum</th><th>Arm</th><th class="n">Median</th><th>Spread</th><th>Counts</th></tr></thead><tbody>${rows}</tbody></table></div>`);
}
