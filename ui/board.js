// The choice board. Scored and narrative share every line except the five value cells and the radar shape.
// Two phases: 'choose' and 'reflect' (after Lock in). Ticks and 1 to 10 ratings show in both when settings.toolsBefore is on;
// next steps open only after Lock in. The readiness row shows this round's pay for readiness.
import { esc, rand } from './core.js';
import { art } from './art.js';
import { ATTR, TR_TEXT, FACTS, NEXT, NEXT_MAX, KIND_INFO, facts, nextStep } from '../engine/content.js';
import { DIMS, SET } from '../engine/config.js';
// Budget in rand, short: R500k, R1m, R1.5m.
const big = (r) => r >= 1e6 ? `R${+(r / 1e6).toFixed(1)}m` : `R${Math.round(r / 1000)}k`;

export const KEYS = ['tr', ...DIMS, 'cost'];
const SHORT = { stakeholder: 'Stakeholder', resource: 'Resources', regulatory: 'Regulatory', evidence: 'Evidence', fit: 'Fit' };
const CX = 138, CY = 122, R = 78;
const pt = (k, v) => { const a = -Math.PI / 2 + k * 2 * Math.PI / 5; return [CX + Math.cos(a) * R * v / 10, CY + Math.sin(a) * R * v / 10]; };
const poly = (f, D = DIMS) => D.map((d, k) => pt(k, f(d)).map((x) => x.toFixed(1)).join(',')).join(' ');
// order: the order of the five points, drawn by chance for each person and logged (risk S8)
export function radar({ left, right, presentation, picks = {}, open = null, rates = {}, order = DIMS, phase = 'reflect' }) {
  const shown = presentation === 'scored', D = order;
  // in text turns the radar draws the person's own ratings, never the real scores
  const mine = [0, 1].map((s) => D.map((d, k) => [k, rates[s + '|' + d]]).filter(([, v]) => v));
  const own = (s) => mine[s].length > 2 ? `<polygon points="${mine[s].map(([k, v]) => pt(k, v).map((x) => x.toFixed(1)).join(',')).join(' ')}" class="${s ? 'pb' : 'pa'}"/>` : mine[s].length === 2 ? `<polyline points="${mine[s].map(([k, v]) => pt(k, v).join(',')).join(' ')}" class="${s ? 'pb' : 'pa'}"/>` : '';
  const dots = (s) => mine[s].map(([k, v]) => { const [x, y] = pt(k, v); return s ? `<rect x="${x - 4}" y="${y - 4}" width="8" height="8" class="mb"/>` : `<circle cx="${x}" cy="${y}" r="4" class="ma"/>`; }).join('');
  const say = shown ? DIMS.map((d) => `${ATTR[d].name}: A ${left.scores[d]}, B ${right.scores[d]}`).join('. ') : (phase === 'choose' && !SET.toolsBefore ? 'Your ratings appear here after you lock in. ' : 'Your own ratings. ') + (mine.flat().length ? DIMS.filter((d) => rates['0|' + d] || rates['1|' + d]).map((d) => `${ATTR[d].name}: A ${rates['0|' + d] || 'not rated'}, B ${rates['1|' + d] || 'not rated'}`).join('. ') : 'Nothing rated yet.');
  return `<svg class="radar" viewBox="0 0 276 232" role="img" aria-label="Radar. ${esc(say)}">
  ${[2, 4, 6, 8, 10].map((v) => `<polygon points="${poly(() => v, D)}" class="ring"/>`).join('')}
  ${D.map((d, k) => { const [x, y] = pt(k, 10); return `<line x1="${CX}" y1="${CY}" x2="${x}" y2="${y}" class="ring ${open === d ? 'lit' : ''}"/>`; }).join('')}
  ${shown ? `<g class="shape"><polygon points="${poly((d) => right.scores[d], D)}" class="pb"/><polygon points="${poly((d) => left.scores[d], D)}" class="pa"/>${D.map((d, k) => { const [x, y] = pt(k, left.scores[d]), [u, w] = pt(k, right.scores[d]); return `<rect x="${u - 4}" y="${w - 4}" width="8" height="8" class="mb"/><circle cx="${x}" cy="${y}" r="4" class="ma"/>`; }).join('')}</g>` : own(1) + own(0) + dots(1) + dots(0)}
  ${D.map((d, k) => { const [, y] = pt(k, 10), w = picks[d]; const [anchor, X, Y] = [['middle', CX, y - 12], ['end', 270, y - 12], ['end', 270, y + 22], ['start', 6, y + 22], ['start', 6, y - 12]][k]; const [bx, by] = pt(k, 10); return `<text x="${X}" y="${Y}" text-anchor="${anchor}" class="${open === d ? 'lit' : ''}">${SHORT[d]}</text>${w != null ? `<g class="pop"><circle cx="${bx}" cy="${by}" r="9" class="${w ? 'tb' : 'ta'}"/><text x="${bx}" y="${by + 5}" text-anchor="middle" class="tl">${w ? 'B' : 'A'}</text></g>` : ''}`; }).join('')}
  ${!shown && phase === 'choose' ? `<text x="${CX}" y="${CY + 4}" text-anchor="middle" class="wait">After you lock in</text>` : ''}
  </svg>`;
}
const keyRow = '<div class="rkey"><span><svg viewBox="0 0 26 12" aria-hidden="true"><line x1="0" x2="26" y1="6" y2="6" class="la"/><circle cx="13" cy="6" r="4" class="ma"/></svg>A</span><span><svg viewBox="0 0 26 12" aria-hidden="true"><line x1="0" x2="26" y1="6" y2="6" class="lb"/><rect x="9" y="2" width="8" height="8" class="mb"/></svg>B</span></div>';

// Coins: one for every R10 (R5 students, R20 practitioners). Dark coins are the fixed pay, blue coins are the bonus.
export const coinValue = (fixed) => (fixed >= 50000 ? 2000 : fixed >= 25000 ? 1000 : 500);
export function coins(fixed, bonus) {
  const v = coinValue(fixed), f = Math.round(fixed / v), n = Math.max(0, f + Math.floor(bonus / v)), COLS = 7; let s = '';
  for (let i = 0; i < Math.min(n, 70); i++) { const col = i % COLS, row = Math.floor(i / COLS), x = 20 + col * 34, y = 84 - row * 8; s += `<g class="coin ${i < f ? 'fix' : 'bon'}" data-i="${i}"><path d="M${x - 14} ${y - 4}v4a14 4.5 0 0 0 28 0v-4"/><ellipse cx="${x}" cy="${y - 4}" rx="14" ry="4.5"/></g>`; }
  return `<svg class="coins" viewBox="0 0 244 92" role="img" aria-label="${n} coins of ${rand(v)}">${s}<line x1="0" x2="244" y1="90" y2="90"/></svg>`;
}
// The round tray: one coin per turn played, the same whatever is chosen, so it gives nothing away (risk S1).
// What the round earned lands in the bank at the end of the round. No count of sealed ratings is shown (risk S15).
export function trayHTML(t) {
  if (!t) return '';
  return `<div class="tray" id="tray" role="img" aria-label="${t.label || 'This round'}: ${t.done} of ${t.of} turns played"><div class="th"><span>${t.label || 'This round'}</span><span>${t.done} of ${t.of} turns</span></div><div class="slots">${Array.from({ length: t.of }, (_, i) => `<i class="${i < t.done ? 'f' : ''}" data-i="${i}"></i>`).join('')}</div><p class="bnote">${t.note || 'Goes into your bank when the round ends.'}</p></div>`;
}
// Part A4 (6 Dec): the portfolio shelf, in place of the bank and the tray. One slot per turn in the round, check turns
// included. A tile is the technology's picture, named by its kind (or a number with shelfTiles "plain"): no scores,
// readiness, cost, budget or pay. sh: { label, of, kinds: [kind of each technology taken forward, in order] }
export function shelfHTML(sh, plain = SET.shelfTiles === 'plain') {
  const tile = (k, i) => (plain ? `<span class="tn" aria-hidden="true">${i + 1}</span>` : `<span class="tart" aria-hidden="true">${art(k)}</span><span class="tno" aria-hidden="true">${i + 1}</span>`);
  // Names of what was taken forward (Niall, 9 Dec), numbered to match the tiles; the list scrolls when it is long.
  const names = plain ? '' : sh.kinds.map((k, i) => (k ? `<li title="${esc(k)}"><b>${i + 1}</b>${esc(k)}</li>` : '')).reverse().join('');   // newest first, so the latest stays in view
  return `<section class="shelf" id="shelf" aria-label="${esc(sh.label)}"><div class="bh"><span>${esc(sh.label)}</span></div><ol class="slots ${sh.of > 15 ? 'many' : ''}">${Array.from({ length: sh.of }, (_, i) => { const k = sh.kinds[i]; return `<li class="slot ${k ? 'f' : ''}" data-i="${i}" ${k ? `title="${esc(plain ? `Technology ${i + 1}` : k)}" aria-label="${esc(plain ? `Technology ${i + 1}` : k)}"` : 'aria-label="Empty"'}>${k ? tile(k, i) : ''}</li>`; }).join('')}</ol>${names ? `<ol class="shelfnames" aria-hidden="true">${names}</ol>` : ''}${sh.note ? `<p class="bnote">${esc(sh.note)}</p>` : ''}</section>`;
}
export const shelfTile = (k, i, plain = SET.shelfTiles === 'plain') => (plain ? `<span class="tn" aria-hidden="true">${i + 1}</span>` : `<span class="tart" aria-hidden="true">${art(k)}</span>`);
// Part A3 (6 Dec): the terms strip above the board. Chips only: no rand, no totals, no animation; the same on scored and text turns.
// Icon cues (Niall, 9 Dec): the same picture for a term on the agreement and on every choice screen (steps for readiness,
// coins for money spent, people for the expert panel), an arrow for which way it moves pay, and a lock for what is shown at the end.
const ico = (cls, body) => `<svg class="${cls}" viewBox="0 0 16 16" aria-hidden="true">${body}</svg>`;
export const TERM_ICON = {
  tr: ico('ti', '<path d="M1.5 14.5h4v-4h4v-4h5v-5"/>'),
  cost: ico('ti', '<ellipse cx="8" cy="4" rx="5.5" ry="2"/><path d="M2.5 4v4c0 1.1 2.5 2 5.5 2s5.5-.9 5.5-2V4M2.5 8v4c0 1.1 2.5 2 5.5 2s5.5-.9 5.5-2V8"/>'),
  hsv: ico('ti', '<circle cx="5" cy="5" r="2.2"/><circle cx="11" cy="5" r="2.2"/><path d="M1 14c0-2.3 1.8-4 4-4s4 1.7 4 4M7 14c0-2.3 1.8-4 4-4s4 1.7 4 4"/>'),
};
export const DIR_ICON = {
  up: ico('di up', '<path d="M8 14V2.5M3.5 7 8 2.5 12.5 7"/>'),
  down: ico('di down', '<path d="M8 2v11.5M3.5 9 8 13.5 12.5 9"/>'),
  both: ico('di both', '<path d="M8 1.5v13M4.5 5 8 1.5 11.5 5M4.5 11 8 14.5 11.5 11"/>'),
  none: ico('di none', '<path d="M3 8h10"/>'),
};
export const LOCK = '<svg class="lk" viewBox="0 0 12 14" aria-hidden="true"><rect x="1.5" y="6" width="9" height="7" rx="1.5"/><path d="M3.5 6V4.5a2.5 2.5 0 0 1 5 0V6"/></svg>';
export function stripHTML(chips) {
  return `<section class="strip" aria-label="Your agreement this round">${chips.map((c) => `<span class="chip t-${c.k}" title="${esc(c.tip || c.text)}">${TERM_ICON[c.k] || ''}<span class="cl">${esc(c.label || c.text)}</span>${c.dir ? `${DIR_ICON[c.dir]}<b class="ce">${esc(c.effect)}</b>` : ''}${c.locked ? `<span class="cn">${LOCK}${esc(c.note || '')}</span>` : ''}</span>`).join('')}</section>`;
}
export function bankHTML(b, mode = 'round', note = '') {
  if (!b) return `<section class="bank" id="bank"><div class="bh"><span>Your bank</span><b id="bamt">Practice</b></div>${coins(25000, 0).replace('class="coins"', 'class="coins ghost"')}<p class="bnote" id="bnote">Practice is not paid.</p>${mode === 'round' ? trayHTML({ done: 0, of: 2, label: 'Practice', note: 'In paid rounds, each turn adds a coin here.' }) : ''}</section>`;
  const hide = mode === 'off';
  return `<section class="bank" id="bank" aria-label="Your bank"><div class="bh"><span>Your bank</span><b id="bamt">${hide ? 'Sealed' : rand(b.total, true)}</b></div>${hide ? coins(b.fixed, 0).replace('class="coins"', 'class="coins ghost"') : coins(b.fixed, b.bonus)}<p class="bnote" id="bnote">${note || (hide ? 'You will see it at the end.' : `${rand(b.fixed)} is yours when you finish.`)}</p>${mode === 'round' ? trayHTML(b.tray) : ''}</section>`;
}
// The next phase card (6 Dec): for the technology advanced only (nextFor "advanced"), or for each profile ("both", the
// earlier card, kept behind the switch). Item 1, next steps, on every turn: the same six in this person's order. Items 2 and
// 3, target level and "will it get there", on detail turns only. Opens after Lock in; nothing on it is paid or marked.
export const GETS = [['yes', 'Yes'], ['more_money', 'Only with more money'], ['no', 'No']];
export const targetLevels = (tr) => Array.from({ length: 10 - tr }, (_, i) => tr + i);
const nextSides = (sides, chosen, nextFor) => (nextFor === 'both' ? sides : sides.filter(([, , s]) => s === chosen));
export function nextCard({ pr, s, n, tab = '', next = [], order = Object.keys(NEXT), detail = false, target = null, gets = null, one = true }) {
  const who = one ? 'the technology you advanced' : `Profile ${n}`, r = n.toLowerCase();
  const steps = `<div class="nxq" data-item="steps"><p class="nxh">What would you do next?<span>Up to ${NEXT_MAX}</span></p><div class="chips" role="group" aria-label="What would you do next with ${who}? Up to ${NEXT_MAX}, optional">${order.map((k) => `<button type="button" ${tab} data-do="nextpick" data-arg="${s}|${k}" aria-pressed="${next.includes(k)}" ${next.length >= NEXT_MAX && !next.includes(k) ? 'disabled' : ''} class="chipb r${r}">${NEXT[k]}</button>`).join('')}</div></div>`;
  if (!detail) return steps;
  const lv = `<div class="nxq" data-item="target"><p class="nxh">What readiness level should it reach at the next milestone?</p><div class="chips lv" role="group" aria-label="Readiness level to reach at the next milestone, optional">${targetLevels(pr.tr).map((l) => `<button type="button" ${tab} data-do="nexttarget" data-arg="${s}|${l}" aria-pressed="${target === l}" class="chipb r${r}">${l}${l === pr.tr ? ' (now)' : ''}</button>`).join('')}</div></div>`;
  const gt = `<div class="nxq" data-item="gets"><p class="nxh">With this cost and budget, will it get there?</p><div class="chips" role="group" aria-label="With this cost and budget, will it get there? Optional">${GETS.map(([v, t]) => `<button type="button" ${tab} data-do="nextgets" data-arg="${s}|${v}" aria-pressed="${gets === v}" class="chipb r${r}">${t}</button>`).join('')}</div></div>`;
  return steps + lv + gt;
}
export function taskHTML({ left, right, presentation, chosen = null, open = null, picks = {}, rates = {}, next = {}, seen = [], id = 'task', live = true, bank = null, bankMode = 'round', shelf = null, foot = '', phase = 'reflect', order = DIMS, lean = false, locked = false, tools = phase === 'reflect', trPay = null, onOpen = false, payTo = null, budget = SET.budget || 0, arm = '', money = SET.moneyAttr ? 100 : 0, viz = 'radar', nextFor = SET.nextFor || 'advanced', nextOrder = Object.keys(NEXT), detail = false, target = {}, gets = {} }) {
  const sides = [['a', left, 0, 'A'], ['b', right, 1, 'B']], tab = live ? '' : 'tabindex="-1"', after = phase === 'reflect';
  // Budget as context (budgetScope pair, 6 Dec): one budget for the turn, shown once under the cost row's name, the same place for both technologies.
  const pairBud = SET.budgetVaries && SET.budgetScope !== 'profile' ? left.budget || budget : 0;
  // Extension (moneyAttr): a cash bonus row under the five criteria. It pays the person, says nothing about the technology.
  const R = money ? { bonus: 9, cost: 10, next: 11, final: 12 } : { cost: 9, next: 10, final: 11 };
  const BONUS = { name: 'Cash bonus to you', help: 'Paid to you, on top of everything else, if you advance this profile. It comes from a funder\u2019s incentive scheme and says nothing about the technology. It is paid in every round, the same way.' };
  const crit = (k, row) => k === 'bonus' ? `<div class="crit" data-fixed="bonus" style="grid-row:${row}"><span>${BONUS.name}</span><button type="button" class="i" ${tab} data-do="info" data-arg="bonus" data-tip="${esc(BONUS.help)}" aria-label="What does ${BONUS.name} mean?">i</button></div>` : `<div class="crit" data-fixed="${k}" style="grid-row:${row}"><span>${ATTR[k].name}${k === 'tr' && trPay != null ? `<em class="paycue ${trPay ? '' : 'zero'}">${trPay ? `<i aria-hidden="true"></i>Pays ${rand(trPay, true)} a level` : 'Not paid this round'}</em>` : ''}${k === 'cost' && pairBud ? `<em class="budcue">Project budget ${big(pairBud)}</em>` : ''}</span><button type="button" class="i" ${tab} data-do="info" data-arg="${k}" data-tip="${esc(ATTR[k].help + (k === 'cost' && budget ? (pairBud ? ` The project budget in this task is ${rand(pairBud * 100)}, the same for both technologies. The share of it each step would use is shown beside the amount.` : SET.budgetVaries ? ' Each project has its own total budget. The share of that budget this step uses is shown under the amount.' : ` Each project has a budget of ${rand(budget * 100)}; the share of it this step uses is shown too.`) : ''))}" aria-label="What does ${ATTR[k].name} mean?">i</button></div>`;
  // Text turns with toolsOnOpen: a row's tick pops up once that row has been read.
  const pick = (k, s, n) => !tools || (onOpen && presentation === 'narrative' && phase !== 'reflect' && DIMS.includes(k) && !seen.includes(k) && open !== k) ? '' : `<button type="button" class="pick p${n.toLowerCase()}" ${tab} data-do="prefer" data-arg="${s}|${k}" aria-pressed="${picks[k] === s}" aria-label="Prefer ${n} on ${ATTR[k].name}" title="Prefer ${n} here"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.5l3.5 3.5L13 4.5"/></svg></button>`;
  const value = (k, pr, s, n) => {
    if (k === 'tr') return `<b>${pr.tr}</b><span>${TR_TEXT[pr.tr]}</span>`;
    if (k === 'cost') { const bud = SET.budgetVaries ? pr.budget || budget : 0; /* D3: rand only unless budgetVaries */ return `<b>${rand(pr.cost * 100)}</b>${bud ? `<span class="pct">${Math.round(pr.cost / bud * 100)}% of ${pairBud ? 'the budget' : SET.budgetVaries ? `its ${big(bud)} budget` : 'budget'}</span>` : ''}`; }
    if (k === 'bonus') { const v = Math.round((pr.bonus || 0) * money / 100); return v ? `<b>${rand(v, true)}</b><span>each time you advance it</span>` : '<b>None</b>'; }
    // bars (visual form split, 6 Dec): the number with one single-colour bar on the fixed 0 to 10 scale, and no radar
    if (presentation === 'scored') return viz === 'bars' ? `<b>${pr.scores[k]}</b><span class="sbar" aria-hidden="true"><i style="width:${pr.scores[k] * 10}%"></i></span><span class="sr-only">out of 10</span>` : `<b>${pr.scores[k]}</b><span>out of 10</span>`;
    const r = rates[s + '|' + k];
    const scale = (cls) => `<div class="rate ${cls}" role="group" aria-label="Rate Profile ${n} on ${ATTR[k].name}, 1 to 10, optional">${Array.from({ length: 10 }, (_, i) => `<button type="button" ${tab} data-do="rate" data-arg="${s}|${k}|${i + 1}" aria-pressed="${r === i + 1}" class="r${n.toLowerCase()} ${r && i + 1 <= r ? 'up' : ''}">${i + 1}</button>`).join('')}</div>`;
    // After Lock in (Niall, 6 Dec): the 1 to 10 scale sits on every closed row, so nobody has to reopen the evidence to score it.
    if (open !== k && tools && phase === 'reflect') return `${scale('mini')}<button type="button" class="readbtn rd" ${tab} data-do="panel" data-arg="${k}" aria-expanded="false" aria-label="Read the evidence on ${ATTR[k].name} for Profile ${n} again">Read</button>`;
    if (open !== k) return `<button type="button" class="readbtn" ${tab} data-do="panel" data-arg="${k}" aria-expanded="false">Read the evidence</button>${r ? `<span class="mine">You: ${r}</span>` : ''}`;
    const dl = `<div class="ev"><dl>${facts(pr, k).map((t, i) => `<div><dt>${FACTS[i]}</dt><dd>${t}</dd></div>`).join('')}</dl>`;
    if (!tools) return dl + '</div>';
    return `${dl}${scale('')}</div>`;
  };
  return `<div class="play ${live ? '' : 'demo'} ${money ? 'money' : ''} ${shelf ? 'agree' : ''}" id="${id}" ${shelf && after && chosen != null ? `data-kept="${chosen}"` : ''} data-open="${open || ''}">
  <div class="board ${open ? 'has' : ''}" role="group" aria-label="Two technologies to compare" style="--rows:${KEYS.map((k) => (k === 'tr' || k === 'cost' ? '38px' : open === k ? (tools ? 'minmax(175px,auto)' : 'minmax(136px,auto)') : '36px')).slice(0, 6).join(' ')} 1fr ${money ? '38px ' : ''}${pairBud ? '54px' : '38px'} 38px 54px">
    <div class="corner" style="grid-row:1">${locked ? (tools ? 'Locked in. How did you see them?' : 'Locked in. What would you do next?') : 'Which would you advance?'}</div>
    ${sides.map(([c, pr, s, n]) => `<div class="head ${c} ${chosen === s ? 'on' : ''}" data-col="${s}" style="grid-row:1">${lean ? '' : `<div class="artbox">${art(pr.category)}</div>`}<div class="who"><b>Profile ${n}</b><button type="button" class="kind" ${tab} data-do="kind" data-arg="${s}" data-tip="${esc(KIND_INFO[pr.category] || '')}" aria-label="What is ${pr.category}?">${pr.category}<i aria-hidden="true">i</i></button></div><em class="stamp" aria-hidden="true">Advanced</em><em class="nottaken" aria-hidden="true">Not taken forward</em></div>`).join('')}
    ${(money ? [...KEYS.slice(0, -1), 'bonus', 'cost'] : KEYS).map((k, i) => { const row = R[k] || i + 2; return crit(k, row) + sides.map(([c, pr, s, n]) => `<div class="cell ${c} ${picks[k] === s ? 'pref' : ''} ${open === k ? 'op' : ''}" ${k === 'tr' || k === 'cost' || k === 'bonus' ? `data-fixed="${k}"` : ''} data-col="${s}" style="grid-row:${row}"><div class="val">${value(k, pr, s, n)}</div>${k === 'bonus' ? '' : pick(k, s, n)}</div>`).join(''); }).join('')}
    ${open && KEYS.includes(open) && presentation === 'narrative' ? `<button type="button" class="shut" data-do="panel" data-arg="${open}" style="grid-row:${2 + KEYS.indexOf(open)}">Close</button>` : ''}
    ${open === 'next' && after ? nextSides(sides, chosen, nextFor).map(([c, pr, s, n]) => `<div class="cell ${nextFor === 'both' ? c : 'wide'} nx" style="grid-row:8">${nextCard({ pr, s, n, tab, next: next[s] || [], order: nextOrder, detail, target: target[s], gets: gets[s], one: nextFor !== 'both' })}</div>`).join('') : ''}
    ${lean ? '' : `<div class="crit" data-fixed="next" style="grid-row:${R.next}"><span>Next phase (optional)</span><button type="button" class="i" ${tab} data-do="info" data-arg="next" data-tip="${nextFor === 'both' ? `What would you like to see done in the next phase? Pick up to ${NEXT_MAX} for each profile.` : `For the technology you advanced: what would you do next (up to ${NEXT_MAX})${detail ? ', what readiness level it should reach at the next milestone, and whether its cost and budget will get it there' : ''}.`} This is not paid." aria-label="What does Next phase mean?">i</button></div>
    ${sides.map(([c, , s, n]) => `<div class="cell ${c}" data-col="${s}" style="grid-row:${R.next}">${after && nextFor !== 'both' && s !== chosen ? '' : after ? `<button type="button" class="readbtn" ${tab} data-do="panel" data-arg="next" aria-expanded="${open === 'next'}" aria-label="Next phase for Profile ${n}">${open === 'next' ? 'Close' : nextFor === 'both' ? `Pick up to ${NEXT_MAX}` : 'Next phase'}</button>${(next[s] || []).length ? `<span class="mine">${next[s].length} of ${NEXT_MAX} picked</span>` : ''}` : `<span class="later">${(SET.reflectEvery || 1) > 1 ? 'Some turns, after you lock in' : 'After you lock in'}</span>`}</div>`).join('')}`}
    <div class="crit last" style="grid-row:${R.final}"><span>Your final decision</span></div>
    ${sides.map(([c, , s, n]) => `<div class="cell ${c} final" data-col="${s}" style="grid-row:${R.final}"><label class="adv ${c}"><input type="radio" name="${id}-pick" value="${s}" data-change="pick" ${tab} ${chosen === s ? 'checked' : ''} ${locked ? 'disabled' : ''}>${payTo ? (() => { const net = (x) => x.tr + x.cost + (x.bonus || 0), d = net(payTo[s]) - net(payTo[1 - s]), o = s ? 'A' : 'B'; const tip = `If you advance ${n}: readiness adds ${rand(payTo[s].tr, true)}${payTo[s].bonus ? `, the cash bonus adds ${rand(payTo[s].bonus, true)}` : ''}, cost takes off ${rand(-payTo[s].cost, true)}${arm === 'rewarded' ? '. The sealed expert rating comes on top' : ''}.`; return `<span class="advt">Advance ${n}<small class="earn ${d > 0 ? 'more' : d < 0 ? 'less' : ''}" data-tip="${tip}">${d > 0 ? `<i aria-hidden="true"></i>Pays you <b>${rand(d, true)} more</b> than ${o}` : d < 0 ? `Pays you ${rand(-d, true)} less than ${o}` : `Same pay as ${o}`}</small></span>`; })() : `Advance ${n}`}</label></div>`).join('')}
  </div>
  <aside class="side">${lean || viz === 'bars' ? `<div id="${id}-radar" hidden></div>` : `<section class="rbox"><div class="bh"><span>${presentation === 'scored' ? 'Scores' : 'Your ratings'}</span>${keyRow}</div><div id="${id}-radar">${radar({ left, right, presentation, picks, open, rates, order, phase: tools ? 'reflect' : phase })}</div></section>`}${shelf ? shelfHTML(shelf) : bankHTML(bank, bankMode)}${foot}</aside></div>`;
}
