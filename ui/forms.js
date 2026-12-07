// Exit module (6 Dec): three ways to draw one technology's five value scores. One ink colour and the same 0 to 10
// scale in all three. Each drawing carries its scores as text for screen readers.
import { esc, rand } from './core.js';
import { DIMS, SET } from '../engine/config.js';
import { ATTR, TR_TEXT } from '../engine/content.js';
import { art } from './art.js';

const SHORT = { stakeholder: 'Stakeholder', resource: 'Resources', regulatory: 'Regulatory', evidence: 'Evidence', fit: 'Fit' };
const say = (p, what) => `${what}. ${DIMS.map((d) => `${ATTR[d].name}: ${p.scores[d]} out of 10`).join('. ')}.`;

// Radar: the person's own axis order, as logged when the study began.
function radarForm(p, order = DIMS) {
  const CX = 150, CY = 118, R = 80, pt = (k, v) => { const a = -Math.PI / 2 + k * 2 * Math.PI / 5; return [CX + Math.cos(a) * R * v / 10, CY + Math.sin(a) * R * v / 10]; };
  const poly = (f) => order.map((d, k) => pt(k, f(d)).map((x) => x.toFixed(1)).join(',')).join(' ');
  const place = [['middle', 0, -12], ['start', 10, -4], ['start', 6, 18], ['end', -6, 18], ['end', -10, -4]];
  return `<svg class="exf" viewBox="0 0 300 232" role="img" aria-label="${esc(say(p, 'Radar'))}">
  ${[2, 4, 6, 8, 10].map((v) => `<polygon points="${poly(() => v)}" class="exring"/>`).join('')}
  ${order.map((d, k) => { const [x, y] = pt(k, 10); return `<line x1="${CX}" y1="${CY}" x2="${x}" y2="${y}" class="exring"/>`; }).join('')}
  <polygon points="${poly((d) => p.scores[d])}" class="exshape"/>
  ${order.map((d, k) => { const [x, y] = pt(k, p.scores[d]); return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="4" class="exdot"/>`; }).join('')}
  ${order.map((d, k) => { const [x, y] = pt(k, 10), [a, dx, dy] = place[k]; return `<text x="${(x + dx).toFixed(1)}" y="${(y + dy).toFixed(1)}" text-anchor="${a}">${SHORT[d]}</text>`; }).join('')}
  </svg>`;
}
// Numbers and bars: the score as a number, and a bar to the same 0 to 10 scale.
function barsForm(p) {
  const x0 = 124, W = 160, row = 40;
  return `<svg class="exf" viewBox="0 0 300 ${DIMS.length * row + 10}" role="img" aria-label="${esc(say(p, 'Numbers and bars'))}">
  ${DIMS.map((d, i) => { const y = 8 + i * row, v = p.scores[d]; return `<text x="0" y="${y + 19}">${SHORT[d]}</text><text x="${x0 - 12}" y="${y + 20}" text-anchor="end" class="exnum">${v}</text><rect x="${x0}" y="${y + 6}" width="${W}" height="18" class="extrack"/><rect x="${x0}" y="${y + 6}" width="${(W * v / 10).toFixed(1)}" height="18" class="exfill"/>`; }).join('')}
  </svg>`;
}
// Maturity ladder: five columns, one per area, each a stack of ten steps filled to the score.
function ladderForm(p) {
  const col = 84, step = 15, gap = 3, top = 6, base = top + 10 * (step + gap);
  return `<svg class="exf" viewBox="0 0 420 ${base + 30}" role="img" aria-label="${esc(say(p, 'Maturity ladder'))}">
  ${DIMS.map((d, i) => { const x = 14 + i * col; return Array.from({ length: 10 }, (_, s) => `<rect x="${x}" y="${base - (s + 1) * (step + gap) + gap}" width="${col - 28}" height="${step}" rx="2" class="${s < p.scores[d] ? 'exfill' : 'extrack'}"/>`).join('') + `<text x="${x + (col - 28) / 2}" y="${base + 20}" text-anchor="middle">${SHORT[d]}</text>`; }).join('')}
  </svg>`;
}
export function drawForm(form, p, order) { return form === 'radar' ? radarForm(p, order) : form === 'bars' ? barsForm(p) : ladderForm(p); }

// The case in the scored view: kind, readiness, cost, and the five scores drawn in one form.
export function caseCard(p, form, order) {
  const bud = SET.budgetVaries ? p.budget || SET.budget : 0;
  return `<div class="card excase"><div class="stack gap8"><div class="exart">${art(p.category)}</div><p><b>${esc(p.category)}</b></p>
  <p><b>${ATTR.tr.name}:</b> level ${p.tr}, ${esc(TR_TEXT[p.tr] || '')}</p>
  <p><b>${ATTR.cost.name}:</b> ${rand(p.cost * 100)}${bud ? `, ${Math.round(p.cost / bud * 100)}% of its budget` : ''}</p></div>
  <div class="exdraw">${drawForm(form, p, order)}</div></div>`;
}
