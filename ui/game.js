// Motion. Nothing here decides anything: choices are stored before any animation starts.
import { $, $$, rand } from './core.js';
import { coins, coinValue, shelfTile } from './board.js';
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches || document.hidden;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
export function countTo(el, from, to, ms = 700) { if (!el) return Promise.resolve(); if (calm()) { el.textContent = rand(to, true); return Promise.resolve(); } return new Promise((done) => { const t0 = performance.now(); let over = false; const end = () => { if (over) return; over = true; el.textContent = rand(to, true); done(); }; setTimeout(end, ms + 200); const f = (t) => { if (over) return; const k = Math.min(1, (t - t0) / ms), e = 1 - (1 - k) ** 3; el.textContent = rand(Math.round(from + (to - from) * e), true); k < 1 ? requestAnimationFrame(f) : end(); }; requestAnimationFrame(f); }); }
function fly(n, a, b, cls = '') {
  const A = a.getBoundingClientRect(), B = b.getBoundingClientRect();
  for (let i = 0; i < n; i++) { const c = document.createElement('i'); c.className = 'flycoin ' + cls; document.body.append(c); const x0 = A.left + A.width / 2 + (i - n / 2) * 14, y0 = A.top + A.height / 2, x1 = B.left + B.width / 2 + (i - n / 2) * 10, y1 = B.top + B.height / 2; const an = c.animate([{ transform: `translate(${x0}px,${y0}px) scale(.6)`, opacity: 0 }, { transform: `translate(${(x0 + x1) / 2}px,${Math.min(y0, y1) - 70}px) scale(1.1)`, opacity: 1, offset: 0.5 }, { transform: `translate(${x1}px,${y1}px) scale(.8)`, opacity: 1 }], { duration: 620, delay: i * 60, easing: 'cubic-bezier(.4,0,.3,1)', fill: 'backwards' }); an.onfinish = () => c.remove(); setTimeout(() => c.remove(), 1600); }
}
// after "Lock in": stamp the winner, then a coin into the round tray. No sealed-rating count is shown (risk S15).
export const SHELF_MS = 600;   // one duration for every Lock in, either side
export async function lockIn(side, before, after, mode) {
  $$(`[data-col="${side}"]`).forEach((e) => e.classList.add('won')); $$(`[data-col="${1 - side}"]`).forEach((e) => e.classList.add('lost'));
  if (calm()) return;
  await wait(420);
  // Part A4 (6 Dec): the chosen technology's picture moves into the next slot on the shelf. The same motion, duration and
  // stamp whichever side was chosen; with reduced motion the end state shows with no movement (the return above).
  if (mode === 'agreement') {
    const shelf = $('#shelf'), head = $(`.head[data-col="${side}"]`), slot = shelf && $(`.slot[data-i="${after?.index ?? -1}"]`, shelf);
    if (!slot || !head) return wait(260);
    const from = ($('.artbox', head) || head).getBoundingClientRect(), to = slot.getBoundingClientRect(), t = document.createElement('i');
    t.className = 'flytile'; t.innerHTML = shelfTile(after.kind, after.index); t.style.width = to.width + 'px'; t.style.height = to.height + 'px'; document.body.append(t);
    const an = t.animate([{ transform: `translate(${from.left + from.width / 2 - to.width / 2}px,${from.top + from.height / 2 - to.height / 2}px) scale(1.6)`, opacity: 0.2 }, { transform: `translate(${to.left}px,${to.top}px) scale(1)`, opacity: 1 }], { duration: SHELF_MS, easing: 'cubic-bezier(.4,0,.3,1)', fill: 'forwards' });
    await an.finished.catch(() => {}); slot.innerHTML = shelfTile(after.kind, after.index); slot.classList.add('f', 'drop'); t.remove();
    return wait(240);
  }
  const bank = $('#bank'), head = $(`.head[data-col="${side}"]`); if (!bank || !head || !after) return wait(260);
  const l = after.last || {};
  if (mode === 'round') {   // one coin into the round tray, the same for every choice and for check turns
    const tray = $('#tray'), slot = tray && $(`.slots i[data-i="${Math.max(0, after.tray.done - 1)}"]`, tray);
    if (slot) { fly(1, head, slot); await wait(560); slot.classList.add('f', 'drop'); const n = $('.th span:last-child', tray); if (n) n.textContent = `${after.tray.done} of ${after.tray.of} turns`; }
  }
  if (mode === 'choice') {   // the old per-turn bank, kept as a reviewer option
    if (!l.paid) { $('#bnote').textContent = 'That one was not paid.'; await wait(650); return; }
    $('#bnote').innerHTML = `<b>${l.net < 0 ? '' : '+'}${rand(l.net, true)}</b> Round ${rand(l.share, true)}, readiness ${l.tr ? '+' + rand(l.tr, true) : 'R0'}, cost ${rand(l.cost, true)}`;
    const up = l.net >= 0; fly(Math.max(1, Math.min(6, Math.round(Math.abs(l.net) / 150))), up ? head : bank.querySelector('.coins'), up ? bank.querySelector('.coins') : $('.crit.last'));
    await wait(560); const old = $$('.coin', bank).length; bank.querySelector('.coins').outerHTML = coins(after.fixed, after.bonus); $$('.coin', bank).slice(old).forEach((c) => c.classList.add('drop')); bank.classList.add('bump');
    await countTo($('#bamt'), before.total, after.total, 520);
  }
  await wait(mode === 'choice' ? 420 : 200);
}
export function burst(el) { if (calm() || !el) return; const r = el.getBoundingClientRect(); for (let i = 0; i < 18; i++) { const c = document.createElement('i'); c.className = 'flycoin'; document.body.append(c); const a = Math.random() * Math.PI * 2, d = 80 + Math.random() * 160; const x = r.left + r.width / 2, y = r.top + r.height / 2; c.animate([{ transform: `translate(${x}px,${y}px) scale(.4)`, opacity: 1 }, { transform: `translate(${x + Math.cos(a) * d}px,${y + Math.sin(a) * d + 60}px) scale(1)`, opacity: 0 }], { duration: 1100, easing: 'cubic-bezier(.2,.6,.4,1)' }).onfinish = () => c.remove(); setTimeout(() => c.remove(), 1400); } }
