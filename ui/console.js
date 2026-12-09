import { $, esc, rand, actions, DESIGN, copyText, store } from './core.js';
import { STUDIES, PAY, QUOTA, REWARD, DIMS, SEED, SET, PHASE } from '../engine/config.js';
import { ATTR, NEXT, NARR, FACTS, EVIDENCE_INFO, setEvidence, VIGNETTES, DECISIONS, SHEET_LEVELS, PROFILE, PROFILE_PARTS, profileFor, profileRow, OFFICE_KEYS } from '../engine/content.js';
import { COVARIATES, covariates, rareFlags, analysisTable, CODEBOOK, RANK_CODEBOOK } from '../engine/export.js';
import { assign } from '../engine/assign.js';
import { simulate, WORLDS } from '../engine/sim.js';
import { makeRng } from '../engine/rng.js';
import { KEYS } from './board.js';
import { session, inputMode, timing } from './study.js';
import { validateDesign } from '../engine/design.js';
import { taskTerms } from '../engine/reward.js';
import { pathSummary, personTurns, choicePath, STEP_FOR, PATH_KEYS, partners, pairKey, pairTurns, followByWeight, referenceRange } from '../engine/paths.js';
import { RANK_ITEMS } from '../engine/content.js';
import { pathsPanels, personView, pairView, PATHS_NOTE } from './paths-view.js';
import { pilotPanels } from './report-view.js';
import { pilotReport } from '../engine/report.js';
import { exitPanels } from './exit-view.js';
import { exitPerson, exitSummary } from '../engine/exit-data.js';
import { pickCases, weakestOf, prefOrder, SCENARIO } from '../engine/exit.js';
/*DATA*/
let C = { role: 'researcher', tab: 'field', closed: false, world: 'contract' }, evMsg = null;
const INK = '#111111', BLUE = '#0086C0', GREY = '#858C93', LIGHT = '#C3C8CD', RULE = '#D5D9DC';
const SHORT = { tr: 'Technical readiness', stakeholder: 'Stakeholder', resource: 'Resources', regulatory: 'Regulatory', evidence: 'Evidence', fit: 'Fit' };
const ROLES = { assistant: 'Research assistant', researcher: 'Researcher', auditor: 'Supervisor' };
const TABS = { field: ['Fieldwork', ['assistant', 'researcher', 'auditor']], people: ['People and payments', ['assistant']], results: ['Results', ['researcher', 'auditor']], export: ['Exports', ['researcher']], paths: ['Decision paths', ['researcher', 'auditor']], timing: ['Timing', ['researcher']], pilot: ['Pilot report', ['researcher', 'auditor']], config: ['Setup', ['researcher', 'auditor']], audit: ['Activity log', ['auditor']] };
const svg = (w, h, body, label) => `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(label)}">${body}</svg>`;
const T = (x, y, s, a = 'start', cls = '') => `<text x="${x}" y="${y}" text-anchor="${a}" class="${cls}">${s}</text>`;
const L = (x1, y1, x2, y2, c = RULE, w = 1, d = '') => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${c}" stroke-width="${w}" ${d ? `stroke-dasharray="${d}"` : ''}/>`;
// Study 2a groups, arms and reward levels, read from settings (final proposal: A, B and C; 0/45/90).
const ST = STUDIES['2a'].strata, AR = STUDIES['2a'].arms, WT = STUDIES['2a'].weights, TOT = Object.values(QUOTA).reduce((a, q) => a + q.target, 0);
const panel = (title, sub, body) => `<section class="card stack"><div><h2>${title}</h2><p class="small mute">${sub}</p></div>${body}</section>`;

function quotaBoard() {
  const f = DATA.field.quota, W = 520, x0 = 180, top = Math.max(...ST.map((s) => QUOTA[s].target)) / AR.length * 1.25, sc = (v) => x0 + v / top * (W - x0 - 40); let y = 8, b = '';
  for (const st of ST) { const q = QUOTA[st]; b += T(0, y + 30, 'Group ' + st, 'start', 'k');
    for (const a of AR) { const n = f[st][a], t = q.target / AR.length; b += T(x0 - 8, y + 15, a[0].toUpperCase() + a.slice(1), 'end') + `<rect x="${x0}" y="${y + 4}" width="${sc(t) - x0}" height="14" fill="#E7EBEE"/><rect x="${x0}" y="${y + 4}" width="${sc(n) - x0}" height="14" rx="3" fill="${INK}" data-tip="Group ${st}, ${a}: ${n} of ${t}"/>` + L(sc(t), y, sc(t), y + 22, INK, 2) + (q.floor ? L(sc(q.floor / AR.length), y, sc(q.floor / AR.length), y + 22, BLUE, 2, '3 3') : '') + T(sc(t) + 8, y + 16, `${n}/${t}`, 'start', 'k'); y += 24; }
    y += 20; }
  return svg(W + 10, y, b, 'Finished people against target by group and pay arm') + `<div class="key"><span><svg viewBox="0 0 24 12"><line x1="12" x2="12" y1="0" y2="12" stroke="${INK}" stroke-width="2"/></svg>Target (Group C: hard cap)</span><span><svg viewBox="0 0 24 12"><line x1="12" x2="12" y1="0" y2="12" stroke="${BLUE}" stroke-width="2" stroke-dasharray="3 3"/></svg>Group B minimum</span></div>`;
}
function flowChart() {
  const F = DATA.field.flow, W = 520, H = 170, x0 = 28, bw = (W - x0) / F.length, max = 11, y = (v) => H - 24 - v / max * (H - 36); let b = '';
  for (const v of [0, 5, 10]) b += L(x0, y(v), W, y(v)) + T(x0 - 6, y(v) + 5, v, 'end');
  F.forEach((d, i) => { let s = 0; for (const [k, c] of [['completed', INK], ['excluded', GREY], ['expired', LIGHT]]) if (d[k]) { b += `<rect x="${x0 + i * bw + 1}" width="${bw - 2}" y="${y(s + d[k]) + (s ? 0 : 0)}" height="${y(s) - y(s + d[k]) - (s ? 1 : 0)}" fill="${c}"/>`; s += d[k]; } b += `<rect x="${x0 + i * bw}" y="0" width="${bw}" height="${H - 24}" fill="transparent" data-tip="Day ${i + 1}: ${d.started} started, ${d.completed} finished, ${d.expired} timed out, ${d.excluded} excluded"/>`; });
  b += T(x0, H - 4, 'Day 1') + T(W, H - 4, 'Day ' + F.length, 'end');
  return svg(W, H, b, 'Sessions by day') + keyRow([['Finished', INK], ['Excluded', GREY], ['Timed out', LIGHT]]);
}
function cumChart() {
  const F = DATA.field.flow, W = 520, H = 170, x0 = 34, n = DATA.field.planned, x = (d) => x0 + d / n * (W - x0 - 4), y = (v) => H - 24 - v / TOT * (H - 40); let s = 0; const pts = F.map((d, i) => [i + 1, (s += d.completed)]); let b = '';
  for (const v of [0, TOT / 2, TOT]) b += L(x0, y(v), W, y(v)) + T(x0 - 6, y(v) + 5, v, 'end');
  b += L(x(0), y(0), x(n), y(TOT), GREY, 2, '5 4') + `<polyline fill="none" stroke="${INK}" stroke-width="2.5" points="${[[0, 0], ...pts].map(([d, v]) => x(d) + ',' + y(v)).join(' ')}"/><circle cx="${x(F.length)}" cy="${y(s)}" r="5" fill="${INK}" stroke="#fff" stroke-width="2" data-tip="${s} finished by day ${F.length}. Plan: ${Math.round(300 * F.length / n)}"/>` + T(x(F.length) + 10, y(s) + 16, `${s} finished`, 'start', 'k') + T(x0, H - 4, 'Day 0') + T(W, H - 4, 'Day ' + n, 'end');
  return svg(W, H, b, 'Total finished against plan') + `<div class="key"><span><svg viewBox="0 0 24 12"><line x1="0" x2="24" y1="6" y2="6" stroke="${INK}" stroke-width="2.5"/></svg>Finished</span><span><svg viewBox="0 0 24 12"><line x1="0" x2="24" y1="6" y2="6" stroke="${GREY}" stroke-width="2" stroke-dasharray="5 4"/></svg>Plan</span></div>`;
}
const keyRow = (xs) => `<div class="key">${xs.map(([l, c]) => `<span><svg viewBox="0 0 24 12"><rect width="12" height="12" x="6" fill="${c}"/></svg>${l}</span>`).join('')}</div>`;
function heat() {
  const B = DATA.field.balance, orders = WT.map((w) => `Starts at ${w}%`), max = Math.max(1, ...Object.values(B).flatMap((x) => Object.values(x).flat()));
  return `<div class="scroll"><div class="heat"><div></div>${orders.map((o) => `<div class="mute">${o}</div>`).join('')}${Object.entries(B).flatMap(([st, arms]) => Object.entries(arms).map(([a, ns]) => { const e = ns.reduce((x, y) => x + y) / ns.length; return `<div class="rl">${st}, ${a}</div>` + ns.map((n, i) => { const m = n / max; return `<div style="background:rgba(0,134,192,${(0.08 + 0.5 * m).toFixed(2)});color:${INK}" data-tip="${st}, ${a}, ${orders[i]}: ${n} people, ${e.toFixed(1)} expected">${n}</div>`; }).join(''); })).join('')}</div></div>`;
}
function boxes() {
  const t = DATA.field.times, W = 520, x0 = 80, x = (m) => x0 + (m - 20) / 55 * (W - x0 - 10); let b = '', y = 10;
  for (const m of [20, 30, 40, 50, 60, 70]) b += L(x(m), 0, x(m), 128) + T(x(m), 148, m, 'middle');
  b += L(x(25), 0, x(25), 128, BLUE, 2, '3 3') + L(x(68), 0, x(68), 128, BLUE, 2, '3 3');
  for (const st of ST) { const q = t[st]; b += T(0, y + 17, 'Group ' + st, 'start', 'k') + L(x(q.min), y + 12, x(q.max), y + 12, INK, 2) + `<rect x="${x(q.q1)}" y="${y}" width="${x(q.q3) - x(q.q1)}" height="24" rx="3" fill="#fff" stroke="${INK}" stroke-width="2" data-tip="Group ${st}: middle ${q.med} minutes, half between ${q.q1} and ${q.q3}, ${q.n} people"/>` + L(x(q.med), y, x(q.med), y + 24, INK, 4); y += 40; }
  return svg(W, 152, b, 'Minutes to finish by group') + '<p class="small mute">Minutes. Dashed lines: placeholder limits for excluding very fast or very slow sessions.</p>';
}
function quality() {
  const Q = DATA.field.quality; return `<div class="grid2" style="gap:16px 24px">${Object.entries(Q).map(([n, v]) => `<div class="stack gap8"><h3 class="small">${n}</h3>${svg(240, 78, Object.entries(v).map(([k, p], i) => T(0, i * 26 + 16, k) + `<rect x="44" y="${i * 26 + 4}" width="${p * 10}" height="14" rx="3" fill="${INK}" data-tip="${n}, ${k} block: ${p} in 100"/>` + T(50 + p * 10, i * 26 + 16, p, 'start', 'k')).join(''), n)}</div>`).join('')}</div><p class="small mute">Per 100 people, by the block’s readiness weight.</p>`;
}
function attention() { const A = DATA.field.attention; return svg(520, 150, A.map(([d, p], i) => T(100, i * 30 + 17, SHORT[d], 'end') + `<rect x="110" y="${i * 30 + 4}" width="${p * 3.7}" height="16" rx="3" fill="${INK}" data-tip="${ATTR[d].name}: opened ${p} times in 100"/>` + T(118 + p * 3.7, i * 30 + 17, p + '%', 'start', 'k')).join(''), 'Share of evidence panels opened') + '<p class="small mute">All blocks and both pay groups together, on purpose. A split would show the result early.</p>'; }
function fieldView() {
  const f = DATA.field, done = Object.values(f.quota).reduce((s, q) => s + q.rewarded + q.unrewarded, 0);
  const tile = (v, l) => `<div class="card tile"><b>${v}</b><span class="small mute">${l}</span></div>`;
  return `<div class="grid4">${tile(done, `finished, of ${TOT}`)}${tile(f.progress, 'in progress now')}${tile(f.median + ' min', 'middle time to finish')}${tile(f.checkFail + '%', 'failed an attention check')}</div>
  <div class="grid2">${panel('Finished, against target', 'By group and pay arm', quotaBoard())}${panel('Total finished', 'Against the recruitment plan', cumChart())}${panel('Sessions by day', 'How each one ended', flowChart())}${panel('Is the random draw balanced?', 'People given each block order, by group and arm', heat())}${C.role === 'assistant' ? '' : panel('Time to finish', 'By group', boxes()) + panel('Data quality', 'Totals only, no choices', quality()) + panel('Evidence panels opened', 'Share of all panels shown', attention())}
  ${panel('What you cannot see here', 'While the study is open', '<p>No choices, no pay, no results by condition and no names. The server refuses them to every researcher account, so nobody can watch the answer arrive.</p>')}</div>`;
}
function peopleView() {
  const r = makeRng('people'); const st = ['Finished', 'Finished', 'In progress', 'Finished', 'Invited', 'Finished', 'Timed out', 'Invited'];
  return panel('People', 'Only the research assistant sees this page. These rows are made up.', `<div class="scroll"><table><thead><tr><th>Person</th><th>Group</th><th>Status</th><th class="n">Owed</th><th>Payment</th></tr></thead><tbody>${st.map((s, i) => `<tr><td>Invitee ${String(101 + i)}</td><td>${ST[i % ST.length]}</td><td>${s}</td><td class="n">${s === 'Finished' ? rand(45000 + r.int(11000), true) : ''}</td><td>${s === 'Finished' ? (i < 2 ? '<span class="chip ok">Paid, details deleted</span>' : '<span class="chip">To pay</span>') : ''}</td></tr>`).join('')}</tbody></table></div><div class="row"><button class="btn sm" disabled>Send invitation</button><button class="btn sm" disabled>Make payment file</button><span class="small mute">Switched off in the prototype</span></div>`);
}
const Z = 1.96;
function interval(rows, { min, max, bounds, unit = 'R thousand per point', W = 520, x0 = 190, steps = 4 }) {
  const x = (v) => x0 + (Math.max(min, Math.min(max, v)) - min) / (max - min) * (W - x0 - 14), h = rows.length * 38 + 34; let b = '';
  if (bounds) b += `<rect x="${x(-bounds)}" y="0" width="${x(bounds) - x(-bounds)}" height="${h - 30}" fill="#D6EEF9"/>`;
  const step = (max - min) / steps; for (let i = 0; i <= steps; i++) { const v = Math.round(min + i * step); b += L(x(v), 0, x(v), h - 30, v === 0 ? GREY : RULE) + T(x(v), h - 10, v, i === steps ? 'end' : 'middle'); }
  rows.forEach(([n, [e, s], mk], i) => { const y = i * 38 + 19; b += T(0, y + 5, n, 'start', 'k') + L(x(e - Z * s), y, x(e + Z * s), y, INK, 2.5) + (mk === 'sq' ? `<rect x="${x(e) - 6}" y="${y - 6}" width="12" height="12" fill="#fff" stroke="${INK}" stroke-width="2.5"` : `<circle cx="${x(e)}" cy="${y}" r="7" fill="${INK}" stroke="#fff" stroke-width="2"`) + ` data-tip="${n}: ${e} (95% range ${(e - Z * s).toFixed(1)} to ${(e + Z * s).toFixed(1)})"/>`; });
  return svg(W, h, b, 'Estimates with 95% intervals') + `<p class="small mute">${unit}. Lines show 95% intervals.${bounds ? ' Shaded: placeholder zone for “too small to matter”.' : ''}</p>`;
}
function dose(R) {
  const W = 520, H = 240, x = (i) => 70 + i * 320 / (WT.length - 1), y = (v) => 200 - (v - 20) / 100 * 185; let b = '';
  for (const v of [20, 45, 70, 95, 120]) b += L(50, y(v), 460, y(v)) + T(42, y(v) + 5, v, 'end');
  for (const [a, c, d, ly] of [['rewarded', BLUE, '', -14], ['unrewarded', INK, '6 4', 24]].filter(([a]) => R.dose[a])) { const p = R.dose[a]; b += `<polygon fill="${c}" opacity=".14" points="${[...p.map(([e, s], i) => x(i) + ',' + y(e + Z * s)), ...p.map(([e, s], i) => x(i) + ',' + y(e - Z * s)).reverse()].join(' ')}"/><polyline fill="none" stroke="${c}" stroke-width="2.5" stroke-dasharray="${d}" points="${p.map(([e], i) => x(i) + ',' + y(e)).join(' ')}"/>` + p.map(([e, s], i) => `<circle cx="${x(i)}" cy="${y(e)}" r="6" fill="${c}" stroke="#fff" stroke-width="2" data-tip="${a}, ${WT[i]}%: ${e} (95% range ${(e - Z * s).toFixed(1)} to ${(e + Z * s).toFixed(1)})"/>`).join('') + T(x(WT.length - 1) + 14, y(p.at(-1)[0]) + 5, a[0].toUpperCase() + a.slice(1), 'start', 'k'); }
  WT.forEach((w, i) => { b += T(x(i), 226, w + '%', 'middle'); });
  return svg(W, H, b, 'Willingness to pay for health system value by reward weight') + '<p class="small mute">R thousand per point of health system value, by weight on technical readiness. Bands show 95% intervals.</p>';
}
function attn(R) {
  const W = 1080, cols = [['rewarded', BLUE], ['unrewarded', INK]]; let b = ''; const gw = W / 5;
  for (const v of [0, 50, 100]) b += L(36, 160 - v * 1.4, W, 160 - v * 1.4) + T(30, 165 - v * 1.4, v, 'end');
  DIMS.forEach((d, k) => { const gx = 44 + k * (gw - 8); const bw = (gw - 40) / (2 * WT.length); cols.filter(([a]) => R.att[a + WT[0]]).forEach(([a, c], j) => WT.forEach((w, i) => { const [p, s] = R.att[a + w][k]; b += `<rect x="${gx + (j * WT.length + i) * bw + j * 10}" y="${160 - p * 1.4}" width="${bw - 2}" height="${p * 1.4}" rx="3" fill="${c}" opacity="${(1 - 0.55 * i / (WT.length - 1)).toFixed(2)}" data-tip="${ATTR[d].name}, ${a}, ${w}%: opened ${p} in 100, about ${s} seconds each"/>`; })); b += T(gx + (gw - 30) / 2, 186, SHORT[d], 'middle', 'k'); });
  return `<div class="scroll"><div style="min-width:760px">${svg(W, 196, b, 'Panels opened by dimension, arm and block')}</div></div>` + keyRow([['Rewarded', BLUE], ['Unrewarded', INK]]) + '<p class="small mute">Times opened in 100. Within each colour, left to right: 0, 45 and 90% weight.</p>';
}
function resultsView() {
  if (!C.closed) return `<div class="lock stack" style="align-items:center"><h2>Results are locked</h2><p class="read">They open only when the study is closed and the frozen analysis has been run.</p><button class="btn" data-do="closestudy">Preview: close the study</button></div>`;
  const R = DATA.results[C.world], c = R.contrasts; const st = (k) => ST.map((s) => ['Group ' + s, R.strata[s][k]]);
  return `<div class="card stack"><h2>Pick a theory to see what the platform would show</h2><p>Simulated people, ${TOT} each time. The numbers are invented. They test the platform and say nothing about the thesis.</p><div class="seg" role="group" aria-label="Simulated theory">${Object.entries(WORLDS).map(([k, w]) => `<button data-do="world" data-arg="${k}" aria-pressed="${C.world === k}">${w.name}</button>`).join('')}</div><p><b>What was planted:</b> ${WORLDS[C.world].says}</p></div>
  <div class="grid2">${panel('Does weight fall as pay rises? (PM-a)', 'Weight on health system value at each reward level', dose(R))}
  ${panel('Do scores matter? (PM-b and PM-c)', 'Scored minus narrative', interval([['Unrewarded (PM-b)', c.scoreUn], ['Rewarded', c.scoreRe, 'sq'], ['Difference (PM-c)', c.inter]], { min: -20, max: 40, steps: 3, bounds: 8 }))}
  ${panel('What each item is worth', 'All conditions together', interval(R.parts.map(([k, e, s]) => [SHORT[k], [e, s], k === 'tr' ? 'sq' : '']), { min: 0, max: 120, unit: 'R thousand per level or point' }))}
  ${panel('Lab against field', `Study 2a (${TOT} people) and Study 2b (20 people)`, interval([['Slope, 2a', c.slope], ['Slope, 2b', R.field.slope, 'sq'], ['Scores, 2a', c.scoreUn], ['Scores, 2b', R.field.scoreUn, 'sq']], { min: -120, max: 120 }))}</div>
  <div class="grid3">${[['Slope (PM-a)', 'slope', -80, 80], ['Scores, unrewarded (PM-b)', 'scoreUn', -40, 40], ['Difference (PM-c)', 'inter', -60, 60]].map(([n, k, a, b]) => panel(n, 'By group', interval(st(k), { min: a, max: b, W: 300, x0: 82, steps: 2 }))).join('')}</div>
  ${panel('Attention', 'Evidence panels opened', attn(R))}
  <p class="small mute read">These charts use a simple stand-in model (a pooled logit, with intervals that allow for repeat choices by one person). The thesis uses a hierarchical Bayesian model, run outside the platform.</p>`;
}
function exportRows() {
  const s = session(); let people, src;
  if (s?.choices?.length) { people = [{ phase: s.phase || PHASE, pair: s.plan.pair ?? '', st: s.stratum, code: s.plan.code, arm: s.plan.arm, cov: covariates(s.stratum, s.answers), version: s.version || 'full', motion: s.reducedMotion ? 'reduced' : 'full', order: (s.radarOrder || DIMS).join(' '), ch: s.choices, freq: s.plan.ratingFreq || 'every', rank: s.answers?.rank, rankShown: s.rankShown, agree: s.agree, shelf: s.shelfTiles, viz: s.plan.vizForm }]; src = 'your own session'; }
  else { const r = makeRng('exp-people'); people = Array.from({ length: 12 }, (_, i) => { const st = ST[i % ST.length], p = assign(SEED, STUDIES['2a'], st, i, DESIGN); return { phase: PHASE, pair: p.pair, st, code: p.code, arm: p.arm, cov: covariates(st, { r1: r.int(2), r2: 1 + r.int(2), r3: 2, k1: 0, k2: r.int(2), k3: 0 }), version: 'full', motion: 'full', order: makeRng(p.code + '|radar').shuffle([...DIMS]).join(' '), ch: simulate(DESIGN, STUDIES['2a'], p, WORLDS.contract, makeRng('exp' + i)) }; }); src = 'twelve simulated people'; }
  const { cols, rows } = analysisTable(DESIGN, people);
  return { cols, rows, src, people: people.length };
}
// Session length (risk S18): your own timings, then an estimate for a whole session of each study.
function timingView() {
  const T = timing(), m = (x) => `${Math.round(x)} min`, s = (x) => `${Math.round(x)} s`;
  const rowsT = [['scored', 'A scored turn, up to Lock in'], ['narrative', 'A text turn, up to Lock in'], ['reflect', 'The after-choice card'], ['card_steps', 'Card: next steps, to last touch'], ['card_target', 'Card: target level, to last touch'], ['card_gets', 'Card: will it get there, to last touch'], ['rank', 'Ranking page'], ['exitall', 'Exit module, all pages']].filter(([k]) => T.own[k] || T.guess[k] != null).map(([k, l]) => `<tr><td>${l}</td><td class="n">${T.own[k] ? `<b>${s(T.own[k].secs)}</b>` : s(T.guess[k])}</td><td>${T.own[k] ? `Yours, ${T.own[k].n} turn${T.own[k].n > 1 ? 's' : ''}` : '<span class="mute">Guess</span>'}</td></tr>`).join('');
  const target = { '2a': 60, '2b': 25 };   // final proposal: 2a under an hour, 2b about 25 minutes
  const rowsS = ['2a', '2b'].map((sid) => { const st = STUDIES[sid], a = T.est(sid, 1), b = T.est(sid, 1, 'quarter'), c = T.est(sid, 0), tg = target[sid]; const cell = (e) => `<td class="n ${tg && e.min > tg ? 'over' : ''}">${m(e.min)}</td>`; return `<tr><td><b>Study ${sid}</b><br><span class="small mute">${a.nTurns} turns</span></td>${cell(a)}${cell(b)}${cell(c)}<td>${tg ? `About ${tg} min in the proposal (Submission 9), including the instrument test` : 'Not stated in the proposal'}</td></tr>`; }).join('');
  const others = Object.entries(T.own).filter(([k]) => !['scored', 'narrative', 'reflect'].includes(k)).map(([k, v]) => `${k} ${s(v.secs)}`).join(', ');
  return `${panel('Your timings', 'From this browser\u2019s own session. Play a round as a participant would, then come back here. Turns filled in by the reviewer controls are left out.', `<table><thead><tr><th>Part</th><th class="n">Time</th><th>Source</th></tr></thead><tbody>${rowsT}</tbody></table><p class="small mute">${others ? 'Other pages you timed: ' + esc(others) + '.' : 'No other pages timed yet; guesses are used for them.'}</p>`)}
  ${panel('Whole session, estimated', 'Your timings where you have them, guesses for the rest. Red is over the stated length.', `<table><thead><tr><th>Study</th><th class="n">Ratings every turn</th><th class="n">Ratings 1 turn in 4</th><th class="n">No card</th><th>Target</th></tr></thead><tbody>${rowsS}</tbody></table><p class="small mute">Now set to: reflect on ${SET.reflectEvery > 1 ? `1 turn in ${SET.reflectEvery}` : 'every turn'}; ticks and numbers ${SET.toolsBefore ? 'open while choosing' : 'only after Lock in'}; rating split ${SET.ratingSplit === 'off' ? 'off' : SET.ratingSplit === 'main' ? 'on in the pilot and the main study' : 'on in the pilot only'}. With 1 turn in 4, the card still opens every turn with next steps. In the live console, Fieldwork shows the real median length for each group.</p>`)}`;
}
// Study 2b instrument test: one row per person and case. The blind file drops the arm and shuffles the rows,
// so two coders can code the written criteria without knowing which instrument was used.
function instrumentRows() {
  const s = session(); if (!(s?.study === '2b' && s.instrument)) return [];
  return VIGNETTES.map((v, i) => ({ code: s.plan.code, instrument_arm: s.instrument, case: i + 1, decision: s.answers['vd' + i] == null ? '' : DECISIONS[s.answers['vd' + i]], criteria_text: s.answers['vc' + i] || '', scored_after_criteria: s.instrument === 'uhirl' ? 0 : 1, ...Object.fromEntries(DIMS.map((d) => ['score_' + d, s.answers[`vs${i}_${d}`] == null ? '' : +s.answers[`vs${i}_${d}`] + 1])) })).filter((r) => r.decision);
}
const csvCell = (v) => /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : v;
function instrumentPanel() {
  const rows = instrumentRows(), cols = ['code', 'instrument_arm', 'case', 'decision', 'criteria_text', 'scored_after_criteria', ...DIMS.map((d) => 'score_' + d)];
  return panel('Instrument test (Study 2b)', 'From your own session. One row per case. Both arms score the five areas 1 to 10: the UHIRL arm on the sheet before deciding, current practice after writing the criteria. The blind file has no instrument arm, a random row id and empty columns for two coders.', rows.length ? `<div class="scroll"><table><thead><tr>${cols.map((c) => `<th>${c}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${cols.map((c) => `<td>${esc(r[c])}</td>`).join('')}</tr>`).join('')}</tbody></table></div><div class="row"><button class="btn sm" data-do="copyinst">Copy as CSV</button><button class="btn sm" data-do="copyblind">Copy the blind coding file</button></div>` : '<p class="mute">Nothing yet. Take Study 2b to the two cases first.</p>');
}
// Participant and office profile: one row per person, answers as labels. From your own session if it reached the
// profile page; otherwise 40 simulated people so the layout and the summary can be checked.
function profileRows() {
  const S = session();
  if (S?.stratum && profileFor(S.stratum).some((x) => S.answers?.[x.id] != null)) return { src: 'your own session', rows: [{ code: S.plan?.code ?? '', study: S.study, stratum: S.stratum, arm: S.plan?.arm ?? '', ...profileRow(S.stratum, S.answers) }] };
  const r = makeRng('profile-sample'), strata = [...ST, 'P'];
  const rows = Array.from({ length: 40 }, (_, i) => { const st = strata[i % strata.length], a = {};
    for (const x of profileFor(st)) if (x.multi) x.opts.forEach((_, k) => { a[`${x.id}.${k}`] = r.next() < 0.35; }); else a[x.id] = r.int(x.opts.length);
    return { code: 'SIM' + String(i + 1).padStart(3, '0'), study: st === 'P' ? '2b' : '2a', stratum: st, arm: st === 'P' ? 'unrewarded' : AR[i % AR.length], ...profileRow(st, a) }; });
  return { src: '40 simulated people', rows };
}
function profilePanel() {
  const { src, rows } = profileRows(), flags = rareFlags(rows.map((x) => (x.stratum === 'A' || x.stratum === 'P' ? x : {})), OFFICE_KEYS);
  rows.forEach((x, i) => { x.office_rare = (x.stratum === 'A' || x.stratum === 'P') ? flags[i] : ''; });
  const cols = ['code', 'study', 'stratum', 'arm', ...PROFILE.map((x) => x.id), 'office_rare'];
  const tt = rows.filter((x) => x.stratum === 'A' || x.stratum === 'P');
  const share = (id, set) => { const q = PROFILE.find((x) => x.id === id), n = set.filter((x) => x[id] !== 'not asked').length || 1;
    return q.opts.map((o) => [o, set.filter((x) => (q.multi ? String(x[id]).split('; ') : [x[id]]).includes(o)).length]).map(([o, c]) => `<tr><td>${esc(o)}</td><td class="n">${c}</td><td class="n">${Math.round(c / n * 100)}%</td></tr>`).join(''); };
  const sumIds = ['pt_level', 'pt_focus1', 'pt_years', 'pt_health', 'po_type', 'po_struct', 'po_size', 'po_age', 'po_hta'];
  const summary = tt.length ? `<div class="grid2">${sumIds.map((id) => `<div><h3 class="small">${esc(PROFILE.find((x) => x.id === id).q)}</h3><table><tbody>${share(id, tt)}</tbody></table></div>`).join('')}</div>` : '';
  return panel('Participant and office profile', `From ${src}. One row per person; join to the analysis file on code. Office mixes (type, age, size) held by fewer than five people are flagged in office_rare: report those by type only. ${tt.length} of ${rows.length} work in technology transfer (Stratum A and Study 2b).`,
    `<div class="scroll"><table><thead><tr>${cols.map((c) => `<th>${c}</th>`).join('')}</tr></thead><tbody>${rows.slice(0, 8).map((r) => `<tr>${cols.map((c) => `<td>${esc(r[c])}</td>`).join('')}</tr>`).join('')}</tbody></table></div><div class="row"><button class="btn sm" data-do="copyprofile">Copy all ${rows.length} rows as CSV</button></div>
    ${summary ? `<h3>Technology transfer staff and their offices, at a glance</h3>${summary}` : ''}
    <details><summary class="small">Profile codebook</summary><table><tbody>${PROFILE.map((x) => `<tr><td style="width:120px"><b>${x.id}</b></td><td>${esc(PROFILE_PARTS[x.part])}. ${esc(x.q)} Asked of ${x.who === 'all' ? 'everyone' : x.who === 'tt' ? 'Stratum A and Study 2b' : 'Strata B and C'}${x.multi ? '; tick all that apply, joined with "; "' : ''}. Options: ${x.opts.map(esc).join(' | ')}</td></tr>`).join('')}<tr><td><b>office_rare</b></td><td>1 when fewer than five people share this office type, age and size</td></tr></tbody></table></details>`);
}
actions.copyprofile = (_, el) => { const { rows } = profileRows(), flags = rareFlags(rows.map((x) => (x.stratum === 'A' || x.stratum === 'P' ? x : {})), OFFICE_KEYS); const cols = ['code', 'study', 'stratum', 'arm', ...PROFILE.map((x) => x.id), 'office_rare']; rows.forEach((x, i) => { x.office_rare = (x.stratum === 'A' || x.stratum === 'P') ? flags[i] : ''; }); copyText([cols, ...rows.map((x) => cols.map((c) => csvCell(x[c])))].map((l) => l.join(',')).join('\n')); if (el) el.textContent = 'Copied'; };
function exportView() {
  const { cols, rows, src } = exportRows();
  const S = session(), ids = [['c1', 'What they would look at'], ['c2', 'What their institution rewards'], ['c3', 'What they would weight'], ['u4', 'What is missing (2b)']].filter(([id]) => S?.answers?.[id]);
  const battery = panel('Open answers', 'From your own session. Each one shows whether it was typed or spoken.', ids.length ? `<div class="scroll"><table><thead><tr><th>Question</th><th>How</th><th class="n">Seconds spoken</th><th>Answer</th></tr></thead><tbody>${ids.map(([id, q]) => `<tr><td>${q}</td><td>${inputMode(id)}</td><td class="n">${(S.voice?.[id] || []).reduce((a, v) => a + v.secs, 0) || ''}</td><td>${esc(S.answers[id])}</td></tr>`).join('')}</tbody></table></div>` : '<p class="mute">No open answers yet. Take the study first.</p>');
  const pairs = (S?.choices || []).flatMap((c) => Object.entries(c.rates || {}).map(([k, v]) => { const [side, d] = k.split('|'); return [DESIGN.profiles[c.ids[+side]].scores[d], v, d]; }));
  const cor = pairs.length > 2 ? (() => { const m = (i) => pairs.reduce((a, p) => a + p[i], 0) / pairs.length, x = m(0), y = m(1); let a = 0, b = 0, c = 0; for (const p of pairs) { a += (p[0] - x) * (p[1] - y); b += (p[0] - x) ** 2; c += (p[1] - y) ** 2; } return b && c ? a / Math.sqrt(b * c) : null; })() : null;
  const X = (v) => 40 + v * 42, Y = (v) => 186 - v * 17;
  const compare = panel('Their ratings against the real scores', 'From your own session. The thesis wants a match of 0.8 or higher.', pairs.length ? `<div class="grid2"><div>${svg(480, 224, [2, 4, 6, 8, 10].map((v) => L(40, Y(v), 470, Y(v)) + T(32, Y(v) + 5, v, 'end') + T(X(v), 206, v, 'middle')).join('') + L(X(0), Y(0), X(10), Y(10), GREY, 1.5, '5 4') + pairs.map(([s, r, d], i) => `<circle cx="${X(s) + ((i % 5) - 2) * 5}" cy="${Y(r)}" r="6" fill="${BLUE}" fill-opacity=".6" stroke="#fff" data-tip="${ATTR[d].name}: real score ${s}, rated ${r}"/>`).join('') + T(255, 222, 'Real score', 'middle'), 'Ratings against real scores')}</div><div class="stack gap8"><p><b>${pairs.length}</b> ratings given</p><p><b>${cor == null ? 'Not enough ratings yet' : cor.toFixed(2)}</b>${cor == null ? '' : ' match (correlation)'}</p><p class="small mute">Dashed line: a perfect match. Up and down: the rating given.</p></div></div>` : '<p class="mute">No ratings yet. Rate some evidence in the study first.</p>');
  return (SET.instrumentTest ? instrumentPanel() : '') + profilePanel() + battery + compare + panel('Analysis file', `From ${src}. One row per profile shown. In the real platform this opens only after the study closes.`, `<div class="scroll"><table><thead><tr>${cols.map((c) => `<th>${c}</th>`).join('')}</tr></thead><tbody>${rows.slice(0, 8).map((r) => `<tr>${r.map((v) => `<td>${v}</td>`).join('')}</tr>`).join('')}</tbody></table></div><div class="row"><button class="btn sm" data-do="copycsv">Copy all ${rows.length} rows as CSV</button></div>`) + panel('Codebook', 'Every column has a meaning, or the export fails', `<table><tbody>${cols.map((c) => `<tr><td style="width:200px"><b>${c}</b></td><td>${({ ...CODEBOOK, ...RANK_CODEBOOK() })[c]}</td></tr>`).join('')}</tbody></table>`);
}
function evidencePanel() {
  const n = Object.values(NARR).reduce((a, lv) => a + Object.values(lv).reduce((b, v) => b + v.length, 0), 0);
  const msg = !evMsg ? '' : evMsg.ok ? `<p class="msg" role="status">Loaded ${evMsg.count} texts from ${esc(evMsg.name)}. The study now uses them on this device.</p>` : `<div class="msg stack gap8" role="alert"><b>${esc(evMsg.name)} was refused. Nothing was changed.</b><ul style="padding-left:20px">${evMsg.problems.slice(0, 12).map((x) => `<li>${esc(x)}</li>`).join('')}</ul>${evMsg.problems.length > 12 ? `<span>And ${evMsg.problems.length - 12} more.</span>` : ''}</div>`;
  return panel('Evidence texts', 'Content, not code. Load a file to replace every text', `<table><tbody><tr><td>In use</td><td>${esc(EVIDENCE_INFO.source)}${EVIDENCE_INFO.placeholder ? ' <span class="chip no">placeholder</span>' : ''}</td></tr><tr><td>Texts</td><td>${n}, each with ${FACTS.join(', ')}</td></tr><tr><td>Rules</td><td>At most ${SET.maxWordsPerText} words a text. No digits. Two versions for each score.</td></tr></tbody></table>${msg}<div class="row"><label class="btn sm" style="display:inline-flex;align-items:center">Load a file<input type="file" accept=".json,application/json" data-change="evfile" style="position:absolute;opacity:0;width:1px;height:1px"></label><button class="btn sm" data-do="evcopy">Copy the current file</button>${store.get('evidence') ? '<button class="btn sm" data-do="evreset">Back to the placeholder texts</button>' : ''}</div>`);
}
function configView() {
  const v = validateDesign(DESIGN); const r = (a, b) => `<tr><td>${a}</td><td>${b}</td></tr>`; const ph = SET.placeholder ? ' <span class="chip no">placeholder</span>' : '';
  const bankWords = { agreement: 'Agreement signed before each round, terms strip on every turn, portfolio shelf; earnings shown once, at the end', round: 'A coin per turn into the round tray; the round\u2019s earnings land at the end of the round', choice: 'Moves after each choice (old)', off: 'Sealed to the end' }[SET.bankMode];
  return `<div class="grid2">${panel('Study 2a', 'Every number and switch comes from settings.json. Study 2b uses the same code.', `<table><tbody>${r('Weights on technical readiness', STUDIES['2a'].weights.join(', ') + '%')}${r('Pay arms', 'Rewarded, unrewarded')}${r('Tasks', `6 cells of ${STUDIES['2a'].perCell}, so ${STUDIES['2a'].perCell * 6} paid`)}${r('Attention checks', '1 extra unpaid turn per round, not marked')}${r('Bank', bankWords)}${r('Expert rating', 'Sealed; opened once, at the end')}${r('Reflect card', SET.reflectEvery > 1 ? `After Lock in, on one turn in ${SET.reflectEvery}` : 'After Lock in, on every turn')}${r('Look', SET.look === 'plain' ? 'Plain' : 'GSB logo and colours, until UCT answers')}${r('Pilot split', SET.pilot?.split ? 'On: full or lean version by chance' : 'Off: everyone gets the full version')}${r('Voice answers', SET.speech?.engine === 'elevenlabs' ? 'ElevenLabs, zero retention only' : `On the study server (Whisper ${esc(SET.speech?.model || '')}); nothing leaves it`)}${r('Groups', 'A 60, B 140 (at least 100), C 100 (cap)')}${r('Unfinished session expires', SET.sessionExpiryHours + ' hours; a held place is then released' + ph)}${r('Groups A and B', `${rand(PAY.A.base)} plus ${rand(PAY.A.perf)} on average`)}${r('Group C', `${rand(PAY.C.base)} plus ${rand(PAY.C.perf)} on average` + ph)}</tbody></table>`)}${panel('Pay rates', 'Whole cents, full scale, from settings.json', `<table><tbody>${r('Technical readiness at 90%', rand(REWARD.trPerLevel * 0.9, true) + ' a level' + ph)}${r('Expert rating', rand(REWARD.hsvPerPoint, true) + ' a point above or below ' + (typeof REWARD.hsvFrom === 'object' ? Object.entries(REWARD.hsvFrom).map(([w, v]) => `${v} (${w}%)`).join(', ') : REWARD.hsvFrom) + ph)}${r('Cost', rand(REWARD.costPer10k * 10, true) + ' per R100 000' + ph)}${r('Random-draw rule', `One of six cells, paid ${SET.drawTimes} times`)}${r('Least performance amount', rand(SET.perfFloor, true))}${r('Expert rating reliability', '0.6')}</tbody></table>`)}${panel('Profiles and pairs', 'Checked each time they load', `<table><tbody>${r('Pairs', v.pairs)}${r('Pairs where one profile wins on everything', v.dominated)}${r('Every level used equally often', v.balanced ? `Yes, ${v.perLevel} times` : 'No')}${r('Kinds of technology by side', v.kindsBalanced ? `Balanced: ${v.perKindSide[0]} to ${v.perKindSide[1]} of each kind on each side` : 'Not balanced')}${r('Pairs of the same kind', v.sameKind)}</tbody></table>`)}${evidencePanel()}${panel('Lock', 'Once live, nothing changes without a trace', '<p>A live setup is locked and fingerprinted. Any change makes a new version, needs a reason and goes in the activity log.</p>')}</div>`;
}
function auditView() { const e = [['Day 0, 08:02', 'Researcher', 'Loaded setup, version 1'], ['Day 0, 08:05', 'Platform', 'Checked 48 pairs: 0 problems'], ['Day 0, 08:31', 'Supervisor', 'Signed in to view'], ['Day 0, 09:00', 'Researcher', 'Opened Study 2a; setup locked'], ['Day 12, 14:20', 'Research assistant', 'Marked 41 payments as made; details deleted'], ['Day 20, 10:11', 'Platform', 'Refused a second start on one link'], ['Day 34, 09:15', 'Researcher', C.closed ? 'Previewed a closed study' : 'Opened the fieldwork page']]; return panel('Activity log', 'Example entries. Every console action is kept and nothing can be edited.', `<div class="scroll"><table><thead><tr><th>When</th><th>Who</th><th>What</th></tr></thead><tbody>${e.map((x) => `<tr>${x.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`); }
export function renderConsole() {
  if (!TABS[C.tab][1].includes(C.role)) C.tab = 'field';
  const body = { field: fieldView, people: peopleView, results: resultsView, paths: pathsView, export: exportView, timing: timingView, pilot: pilotView, config: configView, audit: auditView }[C.tab]();
  $('#app').innerHTML = `<main class="wrap page stack gap24"><div class="row between"><div><h1>Researcher console</h1><p class="mute">Day ${DATA.field.day} of ${DATA.field.planned}. All people and numbers here are simulated.</p></div><div class="stack gap8"><span class="small">See it as</span><div class="seg" role="group" aria-label="Role">${Object.entries(ROLES).map(([k, v]) => `<button data-do="role" data-arg="${k}" aria-pressed="${C.role === k}">${v}</button>`).join('')}</div></div></div>
  <div class="tabs" role="tablist">${Object.entries(TABS).filter(([, t]) => t[1].includes(C.role)).map(([k, t]) => `<button role="tab" aria-selected="${C.tab === k}" data-do="ctab" data-arg="${k}">${t[0]}</button>`).join('')}</div><div class="stack gap24" role="tabpanel">${body}</div></main>`;
}
actions.role = (r) => { C.role = r; renderConsole(); };
actions.ctab = (t) => { C.tab = t; renderConsole(); };
actions.closestudy = () => { C.closed = true; renderConsole(); };
actions.world = (w) => { C.world = w; renderConsole(); };
// ---- Decision paths (6 Dec): simulated people, with invented next steps, until there is pilot data ----
const PATHS = {};
function pathPeople(sid) {
  if (PATHS[sid + C.world]) return PATHS[sid + C.world];
  const st = STUDIES[sid], n = sid === '2b' ? 20 : 60, r = makeRng('paths|' + sid + C.world);
  const people = Array.from({ length: n }, (_, i) => { const stratum = st.strata[i % st.strata.length], p = assign(SEED, st, stratum, i, DESIGN, { split: true, viz: true }), ch = simulate(DESIGN, st, p, WORLDS[C.world], makeRng('paths' + sid + i));
    // Invented next steps: about two turns in three, one to three steps, often aimed at what was given up.
    for (const c of ch) { if (c.check || r.next() > 0.7) continue; const x = choicePath(DESIGN, c), side = x.side, pool = Object.keys(STEP_FOR), steps = new Set();
      if (x.largest && STEP_FOR[x.largest] && r.next() < 0.5) steps.add(x.largest); while (steps.size < 1 + r.int(3)) steps.add(pool[r.int(pool.length)]); c.next = { [side]: [...steps], [1 - side]: [] }; c.reflected = true; }
    // Invented stated ranking: the person's own follow rates with noise, so stated and revealed roughly agree.
    const fr = (k) => { const xs = ch.filter((c) => !c.check).map((c) => choicePath(DESIGN, c).went[k]).filter((v) => v === 1 || v === -1); return xs.length ? xs.filter((v) => v === 1).length / xs.length : 0.5; };
    const rank = RANK_ITEMS().map((k) => [k, fr(k) + 0.25 * r.normal()]).sort((x, y) => y[1] - x[1]).map(([k]) => k);
    // Invented exit module answers: drawings read with different accuracy and speed, scenarios that stop people at different rates.
    const picks = pickCases(DESIGN, sid, ch), ans = {}, ACC = { radar: 0.72, bars: 0.9, ladder: 0.84 }, MS = { radar: 6500, bars: 3800, ladder: 4600 }, STOP = { tr: 0.45, regulatory: 0.4, cost: 0.35, evidence: 0.3, fit: 0.25, stakeholder: 0.2, resource: 0.15 };
    picks.cases.forEach((pk, k) => { const f = p.exit.forms[k], pr = DESIGN.profiles[pk.id], low = weakestOf(pr), avg = DIMS.reduce((a, d) => a + pr.scores[d], 0) / 5;
      const sc = {}; for (const id of p.exit.scenarios[k]) { const u = r.next(), st2 = STOP[SCENARIO[id].criterion]; sc[id] = u < st2 ? 'stop' : u < st2 + 0.3 ? 'hold' : 'continue'; }
      ans[pk.slot] = { weakest: r.next() < ACC[f] ? low[0] : DIMS.filter((d) => !low.includes(d))[r.int(5 - low.length)] || low[0], ms: Math.round(MS[f] * (0.6 + 0.8 * r.next())), base: avg >= 6 ? (r.next() < 0.8 ? 'forward' : 'hold') : ['forward', 'hold', 'stop'][r.int(3)], sc }; });
    const order = prefOrder(p.code), u = r.next(), pref = u < 0.45 ? 'bars' : u < 0.75 ? 'ladder' : 'radar';
    const exit = exitPerson(DESIGN, p.code, sid, { plan: p, choices: ch, exit: { picks, ans, order }, answers: { vizpref: order.indexOf(pref), vizwhy: 'Invented.' }, pageMs: { exit: 8000, 'exitcase:0': 60000 } });
    return { code: p.code, study: sid, phase: PHASE, st: stratum, pair: p.pair, arm: p.arm, freq: p.ratingFreq, viz: p.vizForm, ch, rank, exit }; });
  return (PATHS[sid + C.world] = people);
}
function pathsView() {
  if (PHASE !== 'pilot' && !C.closed) return `<div class="lock stack" style="align-items:center"><h2>Decision paths are locked</h2><p class="read">On main-study data they open only after fieldwork closes. On pilot data they are open at any time.</p><button class="btn" data-do="closestudy">Preview: close the study</button></div>`;
  const sid = C.pathStudy || '2a', st = STUDIES[sid], people = pathPeople(sid), S = pathSummary(DESIGN, people, { weights: st.weights, arms: st.arms });
  const own = session()?.choices?.length ? [{ code: 'YOU', st: session().stratum, arm: session().plan.arm, ch: session().choices, rank: session().answers?.rank }] : [];
  const pick = C.pathPerson && [...own, ...people].find((p) => p.code === C.pathPerson);
  return `<div class="card stack"><h2>Decision paths</h2><p>How each person's choices moved, and what they said they would do next. ${people.length} simulated people; next steps are invented. The numbers test the platform and say nothing about the thesis.</p>
    <div class="row" style="gap:16px;flex-wrap:wrap"><div class="seg" role="group" aria-label="Study">${['2a', '2b'].map((k) => `<button data-do="pathstudy" data-arg="${k}" aria-pressed="${sid === k}">Study ${k}</button>`).join('')}</div><div class="seg" role="group" aria-label="Simulated theory">${Object.entries(WORLDS).map(([k, w]) => `<button data-do="world" data-arg="${k}" aria-pressed="${C.world === k}">${w.name}</button>`).join('')}</div></div>${PATHS_NOTE}</div>
    ${pathsPanels(S, C.pathBud || 'all')}${exitPanels(exitSummary(people.map((p) => p.exit)), 'Simulated people; answers invented.')}
    <section class="card stack"><div><h2>One person at a time</h2><p class="small mute">${sid === '2b' ? 'For Study 2b this is the main use: each practitioner read as a case.' : 'Every turn in order.'} Person views of Group A and Study 2b stay inside the research team.</p></div>
    <label class="stack gap8" style="max-width:320px"><span class="small">Person</span><select class="field" data-do="pathperson"><option value="">Choose a person</option>${own.map((p) => `<option value="YOU" ${C.pathPerson === 'YOU' ? 'selected' : ''}>Your own session</option>`).join('')}${people.map((p) => `<option value="${p.code}" ${C.pathPerson === p.code ? 'selected' : ''}>${p.code}, group ${p.st}, ${p.arm}</option>`).join('')}</select></label></section>
    ${pick ? personView({ code: pick.code, stratum: pick.st, arm: pick.arm, rank: pick.rank, turns: personTurns(DESIGN, pick), ...(sid === '2b' ? { own: followByWeight(DESIGN, pick), ref: referenceRange(DESIGN, pathPeople('2a').filter((q) => q.st === 'A' && q.arm === 'unrewarded')) } : {}) }, S.keys) : ''}
    ${pairPick(people)}`;
}
// The pair view: choose a matched pair (one person in each arm) and see where they chose differently.
function pairPick(people) {
  const m = partners(people), keys = [...new Set([...m.keys()].map(pairKey))];
  if (!keys.length) return '<section class="card stack"><h2>Matched pairs</h2><p class="mute">No matched pairs here: Study 2b has one arm.</p></section>';
  const k = keys.includes(C.pathPair) ? C.pathPair : '', a = k && [...m.keys()].find((p) => pairKey(p) === k && p.arm === 'rewarded'), b = a && m.get(a);
  return `<section class="card stack"><div><h2>Matched pairs</h2><p class="small mute">Two people with the same screens, one in each arm.</p></div><label class="stack gap8" style="max-width:320px"><span class="small">Pair</span><select class="field" data-do="pathpair"><option value="">Choose a pair</option>${keys.map((x) => `<option value="${x}" ${x === k ? 'selected' : ''}>Group ${esc(x.split('|')[1])}, pair ${esc(x.split('|')[2])}</option>`).join('')}</select></label></section>${a && b ? pairView(pairTurns(DESIGN, a, b), `Pair ${esc(k.split('|')[2])}, group ${esc(k.split('|')[1])}: ${esc(a.code)} and ${esc(b.code)}`) : ''}`;
}
// Pilot report (6 Dec) on simulated people: shows the page working. Simulated sessions carry no timings, agreement or shelf.
function pilotView() { return pilotPanels(pilotReport(DESIGN, [...pathPeople('2a'), ...pathPeople('2b')], { pilotOnly: false }), 'Simulated people: no timings, agreement attempts or shelf records, so those sections stay empty here. The numbers test the page and say nothing about the thesis.'); }
actions.pathstudy = (k) => { C.pathStudy = k; C.pathPerson = ''; renderConsole(); };
actions.pathperson = (v) => { C.pathPerson = v; renderConsole(); };
actions.pathbud = (l) => { C.pathBud = l; renderConsole(); };
actions.pathpair = (v) => { C.pathPair = v; renderConsole(); };
actions.copyinst = (_, el) => { const r = instrumentRows(); if (!r.length) return; const cols = Object.keys(r[0]); copyText([cols, ...r.map((x) => cols.map((c) => csvCell(x[c])))].map((l) => l.join(',')).join('\n'), el); };
actions.copyblind = (_, el) => { const r = instrumentRows(), rng = makeRng('blind|' + Date.now()); copyText([['row_id', 'case', 'criteria_text', 'coder_1_codes', 'coder_2_codes'], ...rng.shuffle(r).map((x) => [Math.random().toString(36).slice(2, 8), x.case, csvCell(x.criteria_text), '', ''])].map((l) => l.join(',')).join('\n'), el); };
actions.copycsv = (_, el) => { const { cols, rows } = exportRows(); copyText([cols, ...rows].map((r) => r.join(',')).join('\n'), el); };
actions.evfile = async (_, el) => { const file = el.files?.[0]; if (!file) return; let data; try { data = JSON.parse(await file.text()); } catch { evMsg = { ok: false, name: file.name, problems: ['The file is not valid JSON.'] }; return renderConsole(); } const r = setEvidence(data, file.name); evMsg = { ...r, name: file.name }; if (r.ok) store.set('evidence', { name: file.name, data }); renderConsole(); };
actions.evcopy = (_, el) => copyText(JSON.stringify({ placeholder: EVIDENCE_INFO.placeholder, labels: FACTS, texts: NARR }, null, 1), el);
actions.evreset = () => { store.del('evidence'); location.reload(); };
