import { makeRng } from '../engine/rng.js';
import { SEED, STUDIES, PAY, QUOTA, REWARD, DIMS } from '../engine/config.js';
import { buildDesign, validateDesign, pairDominated } from '../engine/design.js';
import { assign, armAndOrder } from '../engine/assign.js';
import { payout, blockBases, taskTerms, sumTerms } from '../engine/reward.js';
import { TR_TEXT, ATTR, NARR, narrative } from '../engine/content.js';
import { dwell } from '../engine/dwell.js';

// Which page this is: 'participant' (live study), 'console' (researchers) or 'reviewer' (the prototype with its grey bar).
// (M is the page's own constant, not a property of globalThis; in Node tests it does not exist.)
export const MODE = (typeof M !== 'undefined' && M.MODE) || 'reviewer';
export const DESIGN = buildDesign(SEED);
// The sealed expert ratings never sit in the participant page; the server works out pay with them at the end.
if (MODE === 'participant') for (const p of DESIGN.profiles) delete p.rating;
// Headers sent with every call to the study server (the participant's link token). Set by ui/sync.js.
export const net = { headers: {} };
export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];
export const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const rand = (cents, always = false) => { const s = Math.abs(cents), w = Math.floor(s / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' '), c = s % 100; return (cents < 0 ? '−' : '') + 'R' + w + (c || always ? '.' + String(c).padStart(2, '0') : ''); };
// The live page keeps its copy under its own names, so it never mixes with the reviewer page on the same address.
const PFX = MODE === 'participant' ? 'p2live.' : 'p2.';
export const store = { get(k) { try { return JSON.parse(localStorage.getItem(PFX + k)); } catch { return null; } }, set(k, v) { try { localStorage.setItem(PFX + k, JSON.stringify(v)); } catch {} }, del(k) { try { localStorage.removeItem(PFX + k); } catch {} } };

// One click handler for the page: data-do names an action, data-arg is its value.
export const actions = {};
document.addEventListener('click', (e) => { const el = e.target.closest('[data-do]'); if (el && !el.disabled && el.tagName !== 'SELECT') actions[el.dataset.do]?.(el.dataset.arg, el, e); });
document.addEventListener('change', (e) => { const el = e.target.closest('select[data-do],input[data-change]'); if (el) (actions[el.dataset.do] || actions[el.dataset.change])?.(el.type === 'checkbox' ? el.checked : el.value, el, e); });

let tip;
const hideTip = () => { tip?.remove(); tip = null; };
export function showTip(el, text) { hideTip(); tip = document.createElement('div'); tip.className = 'tip'; tip.setAttribute('role', 'status'); tip.textContent = text; document.body.append(tip); const r = el.getBoundingClientRect(), t = tip.getBoundingClientRect(); tip.style.left = Math.max(8, Math.min(innerWidth - t.width - 8, r.left + r.width / 2 - t.width / 2)) + 'px'; tip.style.top = (r.bottom + t.height + 12 > innerHeight ? r.top - t.height - 8 : r.bottom + 8) + 'px'; }
const isInfo = (e) => e.target.closest('.crit .i');
document.addEventListener('pointerover', (e) => { const el = e.target.closest('[data-tip]'); if (el) showTip(el, el.dataset.tip); else if (!isInfo(e)) hideTip(); });
document.addEventListener('focusin', (e) => { const el = e.target.closest('[data-tip]'); if (el && !e.target.matches(':not(:focus-visible)')) showTip(el, el.dataset.tip); });
document.addEventListener('focusout', hideTip);
addEventListener('scroll', hideTip, true);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hideTip(); });

export async function copyText(text, el) { const old = el.textContent; try { await navigator.clipboard.writeText(text); el.textContent = 'Copied'; } catch { const ta = document.createElement('textarea'); ta.className = 'field'; ta.value = text; el.after(ta); ta.focus(); ta.select(); el.textContent = 'Select and copy the text below'; return; } setTimeout(() => { el.textContent = old; }, 1600); }

