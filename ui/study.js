import { $, $$, esc, rand, store, actions, DESIGN, copyText, showTip, MODE } from './core.js';
import { push, ask } from './sync.js';
import { STUDY_TEXT, consentFor, PAYMENT_FIELDS, checkPayment } from '../engine/text.js';
import { taskHTML, bankHTML, coins, radar, KEYS, shelfHTML, stripHTML, TERM_ICON, LOCK } from './board.js';
import { agreementLines, stripChips, reviewRows, PANEL_DEF } from '../engine/terms.js';
import { lockIn, countTo, burst } from './game.js';
import { bankView } from '../engine/bank.js';
import { SEED, STUDIES, PAY, REWARD, DIMS, SET, PHASE } from '../engine/config.js';
import { assign, ratingTurn, yokeSize } from '../engine/assign.js';
import { pickCases, exitPlan, exitSteps, prefOrder, weakestOf, SCENARIO, EXIT_CRITERIA, caseCount } from '../engine/exit.js';
import { caseCard, drawForm } from './forms.js';
import { payout, blockBases, taskTerms, ratingCentre } from '../engine/reward.js';
import { ATTR, NEXT_MAX, KIND_INFO, nextStep, NEXT, PAGE_LINES, narrative, facts, FACTS, VIGNETTES, SHEET_LEVELS, DECISIONS, PROFILE_PARTS, profileFor, RANK_ITEMS } from '../engine/content.js';
import { makeRng } from '../engine/rng.js';
import { decisionSummary, share, revealedOrder } from '../engine/results.js';
import { dwell } from '../engine/dwell.js';
import { mediaBox, mediaReset, mediaHooks, autoWatch, videoSeen } from './media.js';
import { voiceBox, voiceHooks, voiceReset, voiceBlocks } from './voice.js';

let S = null, ui = { kinds: [], phase: 'choose', rc: null, pick: null, open: null, picks: {}, rates: {}, next: {}, seen: [], busy: 0, fresh: true, msg: '', drawer: false, gateOff: false, t0: 0, withdraw: false };
export const session = () => S;
// Session length (risk S18). Time on each page is added up as the person goes, capped at 15 minutes a visit so time away does not count.
function tickPage(step) { if (!S || !step) return; const t = Date.now(); S.pageMs ||= {}; if (S.cur && S.cur.step !== step) S.pageMs[S.cur.step] = (S.pageMs[S.cur.step] || 0) + Math.min(t - S.cur.t, 900000); if (!S.cur || S.cur.step !== step) S.cur = { step, t }; }
// Seconds for pages nobody has timed yet. Rough guesses; replaced by your own timings where you have them.
const GUESS = { exit: 10, exitcase: 65, exitpass: 30, exitpref: 40, welcome: 30, consent: 150, screening: 40, criteria: 120, regime: 60, knowledge: 45, role: 20, attributes: 100, pay: 60, intro: 40, check: 30, break: 20, recovery: 120, rank: 60, exitall: 300, card_steps: 6, card_target: 4, card_gets: 3, vignette: 240, uhirl: 180, profile: 130, earnings: 30, results: 40, details: 60, debrief: 20, scored: 25, narrative: 50, reflect: 15, nextonly: 7 };
const kindOf = (s) => (s.startsWith('practice') ? s.split(':')[1] : s.split(':')[0]);
export function timing() {
  const s = S || {}, pm = s.pageMs || {}, med = (a) => { const v = [...a].sort((x, y) => x - y); return v.length ? v[Math.floor(v.length / 2)] / 1000 : null; };
  const real = (s.choices || []).filter((c) => !c.auto && c.rt > 0), own = {};
  for (const p of ['scored', 'narrative']) { const v = med(real.filter((c) => c.presentation === p).map((c) => c.rt)); if (v) own[p] = { secs: v, n: real.filter((c) => c.presentation === p).length }; }
  const rf = real.filter((c) => c.reflected && c.reflectMs > 0 && c.ratingShown !== 0); if (rf.length) own.reflect = { secs: med(rf.map((c) => c.reflectMs)), n: rf.length };
  const nx = real.filter((c) => c.reflected && c.reflectMs > 0 && c.ratingShown === 0); if (nx.length) own.nextonly = { secs: med(nx.map((c) => c.reflectMs)), n: nx.length };
  const byKind = {}; for (const [st, ms] of Object.entries(pm)) { const k = kindOf(st); if (k === 'task' || ['scored', 'narrative'].includes(k) || ms < 1500) continue; (byKind[k] ||= []).push(ms); }
  for (const [k, v] of Object.entries(byKind)) own[k] = { secs: med(v), n: v.length };
  // Part D (6 Dec): each card item, from card open to its last touch; the exit module's pages added together.
  for (const it of ['steps', 'target', 'gets']) { const v = real.filter((c) => c.cardItemMs?.[it] > 0).map((c) => c.cardItemMs[it]); if (v.length) own['card_' + it] = { secs: med(v), n: v.length }; }
  { const ex = Object.entries(pm).filter(([k]) => k.startsWith('exit')).reduce((a, [, v]) => a + v, 0); if (ex > 1500) own.exitall = { secs: ex / 1000, n: 1 }; }
  const sec = (k) => own[k]?.secs ?? GUESS[k];
  // freq: every (ratings on every card) or quarter (ratings on 1 card in 4, next steps only on the rest)
  const est = (sid, every, freq = 'every') => { const st = STUDIES[sid]; let other = 0, turns = 0, refl = 0; const nTurns = st.weights.length * (st.perCell * 2 + 1) + 2;
    for (const step of steps(sid)) { const k = kindOf(step); if (k === 'task') continue; if (k === 'scored' || k === 'narrative') { turns += sec(k); continue; } other += sec(k); }
    turns += st.weights.length * (st.perCell * 2 + 1) * (sec('scored') + sec('narrative')) / 2; refl = !every ? 0 : freq === 'quarter' ? nTurns * (0.25 * sec('reflect') + 0.75 * sec('nextonly')) : (nTurns / every) * sec('reflect');
    return { min: (other + turns + refl) / 60, other: other / 60, turns: turns / 60, refl: refl / 60, nTurns }; };
  return { own, guess: GUESS, est, timed: Object.keys(own).length };
}
const study = () => STUDIES[S.study];
// Pilot (Move E): the lean version has no reflect card, radar, pictures, voice or running bank. Recorded in the export.
const lean = () => S?.version === 'lean';
const agreeMode = () => SET.bankMode === 'agreement';
// The look: GSB or plain (risk E4). One setting for the whole platform; the reviewer bar can switch it.
export const look = () => store.get('look') || SET.look;
// The reflect card opens after Lock in on every turn, or on one turn in N (settings: reflectEvery).
// Ticks and 1 to 10 ratings: while choosing too, when settings.toolsBefore is on. Never in the lean version.
const toolsOn = () => !lean() && ((ui.phase === 'reflect' && rateNow()) || !!SET.toolsBefore);
// Rating frequency split (6 Dec): every turn, or turns 4, 8, 12 and 16 of a round. By matched pair, from the plan.
// Practice always shows the full card. Next steps are on the card every turn either way.
const rfreq = () => (S?.rforce && S.rforce !== 'auto' ? S.rforce : S?.plan?.ratingFreq || 'every');
const rateTurnFor = (c) => !c || c.practice || ratingTurn(rfreq(), c.t);
const rateNow = () => rateTurnFor(current());
// This round's pay for each readiness level, shown on the readiness row. Practice is not paid, so no cue.
const trPay = () => { const c = current(); return !SET.trCue || !c || c.practice ? null : Math.round(REWARD.trPerLevel * c.weight / 100 * PAY[S.stratum].scale / 100); };
// What each profile pays the person if advanced: readiness and cost only; the sealed expert rating stays hidden.
// Shown on check turns too, so they still look like any other turn.
const payTo = () => { const c = current(); if (!SET.payPerProfile || !c || c.practice || !S.plan) return null; return c.ids.map((id) => { const t = taskTerms(DESIGN.profiles[id], c.weight, S.plan.arm, PAY[S.stratum].scale); return { tr: t.tr, cost: t.cost, bonus: t.bonus }; }); };
// How you chose (settings.mirror). Only scored turns where readiness and the other five criteria pull different ways.
function mirrorHTML(upTo, title) {
  if (!(SET.mirror === 'break' || (SET.mirror === 'end' && upTo >= 99)) || lean()) return ''; const st = study(), merit = (p) => DIMS.reduce((a, d) => a + p.scores[d], 0);   // rows follow the rounds as played: the order of the three weights is random per person
  const rows = S.plan.blocks.map((bl, b) => ({ b, w: bl.weight })).filter((r) => r.b <= upTo).map(({ b, w }) => {
    let tr = 0, mer = 0; for (const c of S.choices) { if (c.b !== b || c.check || c.presentation !== 'scored') continue; const [p, q] = c.ids.map((id) => DESIGN.profiles[id]); if (p.tr === q.tr || merit(p) === merit(q) || (p.tr > q.tr) === (merit(p) > merit(q))) continue; const hiTr = p.tr > q.tr ? c.ids[0] : c.ids[1]; if (c.profileId === hiTr) tr++; else mer++; }
    const n = tr + mer, pct = n ? Math.round(tr / n * 100) : 0;
    return `<div class="mrow"><div class="ml"><b>Round ${b + 1}</b><span>${w ? `Readiness paid ${rand(Math.round(REWARD.trPerLevel * w / 100 * PAY[S.stratum].scale / 100), true)} a level` : 'Readiness not paid'}</span></div>${n ? `<div class="mbar" role="img" aria-label="Round ${b + 1}: readiness ${tr} of ${n}, other criteria ${mer} of ${n}"><i class="mt" style="width:${pct}%"></i><i class="mm" style="width:${100 - pct}%"></i></div><div class="mn"><b>${tr}</b> readiness \u00b7 <b>${mer}</b> other criteria</div>` : '<div class="mn mute">No such turns this round</div>'}</div>`; }).join('');
  return `<section class="card mirror stack gap8"><h2>${title}</h2><p class="small">In turns where one profile had higher technical readiness and the other was stronger on the five other criteria, which did you advance?</p><div class="mkey"><span><i class="mt"></i>Higher readiness</span><span><i class="mm"></i>Stronger on the other criteria</span></div>${rows}<p class="small mute">Turns with scores only. There is no right answer.</p></section>`;
}
// Next phase card (6 Dec): the six steps in one order per person, drawn once and logged; target level and "will it get
// there" on detail turns only (nextPhaseDetailEvery), the same turns as the quarter rating turns. Practice shows the full card.
function nextOrder() { if (!S.nextOrder) { S.nextOrder = makeRng((S.plan?.code || 'x') + '|next').shuffle(Object.keys(NEXT)); log('next steps order', S.nextOrder.join(', ')); } return S.nextOrder; }
const detailTurn = (c) => !!c && (c.practice || (SET.nextPhaseDetailEvery || 1) <= 1 || (c.t + 1) % SET.nextPhaseDetailEvery === 0);
const reflectTurn = (c) => !lean() && (c.practice || (c.t + 1) % (SET.reflectEvery || 1) === 0);
const now = () => Math.round(performance.now());
// Place in line (5 Dec fix). It drives the random plan, so it must differ for every person in a stratum.
// The live study gets it from the server at screening. The reviewer page counts on this device instead,
// so each new session there gets the next place (it used to restart at 0 on every page load).
const live = MODE === 'participant';
const nextLocal = () => { const n = store.get('n') || 0; store.set('n', n + 1); return n; };
function fresh(over = {}) { return { v: 2, study: '2a', force: 'random', rule: SET.payRule || 'full', stratum: null, plan: null, at: 0, answers: {}, voice: {}, voiceOk: false, voiceOn: true, bank: SET.bankMode, vforce: 'auto', version: 'full', choices: [], events: [], tries: {}, n: live ? null : nextLocal(), ...over }; }
function log(type, detail = '') { S.events.push({ t: now(), at: new Date().toISOString(), type, detail }); drawDrawer(); }
const save = () => (live ? push(S) : store.set('session', S));
// The live page hands over the session it got from the server.
export function setSession(state) { S = state; clean(); }

mediaHooks.log = (t, d) => S && log(t, d);
let noteOk = false;
const SAMPLE = { c1: 'I would ask whether it works, who would use it, and what it would take to get it approved.', c2: 'Mostly patents filed and licences signed.', c3: 'Whether patients actually need it.', u1t: 'The labels were clear.', u2t: 'I would add something on competitors.', u3t: 'It would save me time in the first meeting.', u4: 'Something about the team behind the technology.' };
Object.assign(voiceHooks, {
  agreed: () => Boolean(location.hash === '#study' ? S?.voiceOk : noteOk), agree: () => { if (location.hash !== '#study') { noteOk = true; return; } S.voiceOk = true; log('voice agreed'); save(); }, log: (t, id) => S && location.hash === '#study' && log(t, id),
  sample: (id) => SAMPLE[id] || 'Example answer.',
  text: (id, text, secs, model) => { if (!S || !(id in SAMPLE)) return; (S.voice[id] ||= []).push({ secs, words: text.split(/\s+/).length, model }); Object.assign(S.answers, readForm()); log('voice text added', `${id}, ${secs}s, ${text.split(/\s+/).length} words`); save(); },
});
// How each open answer was given, so it can be used as a covariate.
export function inputMode(id) { const v = S?.voice?.[id]; if (!S?.answers?.[id]) return ''; if (!v?.length) return 'typed'; return S.typed?.[id] ? 'spoken and typed' : 'spoken'; }
document.addEventListener('input', (e) => { const id = e.target.id?.startsWith('f-') && e.target.name; if (id && e.isTrusted && S) (S.typed ||= {})[id] = true; });
function makePlan(stratum) {
  const st = study();
  for (let i = 0; i < 40; i++) { const p = assign(SEED, st, stratum, S.n + i, DESIGN); if (S.force === 'random' || st.arms.length < 2 || p.arm === S.force) {
    S.stratum = stratum; S.plan = p; S.phase = PHASE; log('phase', PHASE);
    if (S.study === '2b' && SET.instrumentTest) { S.instrument = makeRng(`${SEED}|instrument|${Math.floor(p.index / 2)}`).shuffle(['current', 'uhirl'])[p.index % 2]; log('instrument arm', S.instrument === 'uhirl' ? 'UHIRL score sheet' : 'current practice'); }
    S.version = S.vforce !== 'auto' ? S.vforce : SET.pilot?.split ? (makeRng(p.code + '|version').coin() ? 'lean' : 'full') : 'full';
    log('visual form', p.vizForm === 'bars' ? 'scores as numbers with bars, no radar' : 'scores as numbers with a radar');
    log('rating frequency', p.ratingFreq === 'quarter' ? 'ratings and ticks on turns 4, 8, 12 and 16' : 'ratings and ticks on every turn');
    S.radarOrder = makeRng(p.code + '|radar').shuffle([...DIMS]);   // risk S8: the shape depends on point order, so the order is drawn and logged
    S.reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches; S.shelfTiles = SET.shelfTiles || 'kind';
    log('assigned', `code ${p.code}, block order fixed, ${S.version} version`); log('radar order', S.radarOrder.join(', ')); log('motion setting', S.reducedMotion ? 'reduced, from the computer settings' : 'full');
    return; } }
}
function steps(sid = S.study) {
  const b2 = sid === '2b', st = STUDIES[sid];
  const L = ['welcome', 'consent', 'screening', 'criteria', 'regime', 'knowledge', 'role', 'attributes', 'practice:scored', 'practice:narrative', 'pay'];
  st.weights.forEach((_, b) => { L.push(`intro:${b}`); for (let t = 0; t < st.perCell * 2 + 1; t++) L.push(`task:${b}:${t}`); L.push(`check:${b}`); if (agreeMode() || b < st.weights.length - 1) L.push(`break:${b}`); });
  if (b2 && SET.instrumentTest) VIGNETTES.forEach((_, i) => L.push(`vignette:${i}`));
  if (!b2) L.push('recovery');
  L.push('rank');   // importance ranking (6 Dec): after the last paid choice and the recovery task, before earnings
  L.push(...exitSteps(sid));   // exit module (6 Dec): after the ranking; it shows scores, so it must follow the recovery task
  if (b2 && SET.viewsPage !== false) L.push('uhirl');   // Study 2b face-validity items come after the exit module
  return [...L, 'profile', 'earnings', 'results', 'details', 'debrief'];   // results (10 Dec): the person's own decisions, after the review
}
const NAMES = { exit: 'Looking back: start', exitpass: 'Looking back: one not taken forward', exitpref: 'Looking back: three ways to draw', rank: 'Importance ranking', welcome: 'Welcome', consent: 'Information and consent', screening: 'Screening', criteria: 'Criteria questions', regime: 'How you are measured', knowledge: 'Knowledge questions', role: 'Your role', attributes: 'What you will see', 'practice:scored': 'Practice, scored', 'practice:narrative': 'Practice, narrative', pay: 'How you are paid', recovery: 'Narrative recovery', uhirl: 'Views on the score sheet', profile: 'About you and your office', earnings: 'Earnings', results: 'Your decisions', details: 'Payment details', debrief: 'Thank you' };
const stepName = (s) => { const [k, b, t] = s.split(':'); if (NAMES[s]) return NAMES[s]; const n = +b + 1; return { exitcase: `Looking back: technology ${n}`, vignette: `Instrument test: case ${n}`, intro: `Round ${n}: pay rule`, task: `Round ${n}: turn ${+t + 1}`, check: `Round ${n}: check`, break: `Break ${n}` }[k]; };
const jumpable = () => steps().filter((s) => { const [k, b, t] = s.split(':'); return k !== 'task' || t === '0' || +t === study().perCell; });

const item = (id, label, body) => `<fieldset class="stack gap8"><legend><h3>${label}</h3></legend>${body}</fieldset>`;
// Screening answers, one per Study 2a stratum (Final Research Proposal, Table 3), in the order of settings.studies['2a'].strata.
const ROLE = {
  A: 'I work in technology transfer or innovation support in a university, science council or other public research body',
  B: 'I am a manager on a performance contract with several measured targets',
  C: 'I am an MBA or postgraduate diploma student',
};
const radios = (id, opts) => `<div class="opts">${opts.map((o, i) => `<label class="opt"><input type="radio" name="${id}" value="${i}" ${S.answers[id] == i ? 'checked' : ''}><span>${o}</span></label>`).join('')}</div>`;
const checks = (id, opts) => `<div class="opts">${opts.map((o, i) => `<label class="opt"><input type="checkbox" name="${id}" value="${i}" ${(S.answers[id] || []).includes?.(String(i)) ? 'checked' : ''}><span>${o}</span></label>`).join('')}</div>`;
const scale = (id, n, lo, hi) => `<div class="scale">${Array.from({ length: n }, (_, i) => `<label><input type="radio" name="${id}" value="${i}" ${S.answers[id] == i ? 'checked' : ''}>${i + (n === 11 ? 0 : 1)}</label>`).join('')}</div><div class="row between small mute" style="max-width:520px"><span>${lo}</span><span>${hi}</span></div>`;
const text = (id, ph = '') => `<textarea class="field" name="${id}" id="f-${id}" placeholder="${ph}">${esc(S.answers[id] || '')}</textarea>${S.voiceOn && !lean() ? voiceBox(id) : ''}`;
// one-line answer, read by readForm through data-line; the speak-instead button still fills it
const line = (id) => `<input type="text" class="field" data-line name="${id}" id="f-${id}" maxlength="200" autocomplete="off" value="${esc(S.answers[id] || '')}">${S.voiceOn && !lean() ? voiceBox(id) : ''}`;
const go = (label = 'Continue', left = '') => `<div class="actions"><span class="small mute">${left}</span><button class="btn main" data-do="next">${label}</button></div>`;
const warn = () => (ui.msg ? `<p class="msg" role="alert">${ui.msg}</p>` : '');

// Consent text comes from content/study-text.json (placeholder until ethics).
const consent = () => consentFor({ base: rand(PAY[S.study === '2b' ? 'P' : 'B'].base), baseStudents: rand(PAY.C.base), bonus: rand(PAY[S.study === '2b' ? 'P' : 'B'].perf), bonusStudents: rand(PAY.C.perf), minutes: (STUDY_TEXT.length[S.study] || '').replace(/^./, (c) => c.toUpperCase()) },
  { studentsNote: S.study === '2a', voiceLocal: S.voiceOn && !lean() && SET.speech?.engine !== 'elevenlabs', voiceAbroad: S.voiceOn && !lean() && SET.speech?.engine === 'elevenlabs' });
const T = STUDY_TEXT;
// Evidence as three lines, Done, Under way and Missing, with a rule between them (Niall, 9 Dec), as on the choice card.
const evList = (p, d) => `<dl class="evlist">${facts(p, d).map((t, i) => `<div><dt>${FACTS[i]}</dt><dd>${t}</dd></div>`).join('')}</dl>`;
// Criteria questions 2 and 3 and the regime page, worded for the person's group (Niall, 9 Dec: "make it dynamic").
// The stored answers (c2, c3, r1 to r3) are the same in every group; only the wording differs. Before screening, the manager wording.
function METRICS() {
  const st = S?.stratum, tt = st === 'A' || st === 'P', student = st === 'C';
  return {
    c2: tt ? 'What performance metrics (KPIs) are you or your office measured or rewarded on? For example, the targets in your performance contract or in your office’s annual plan.'
      : student ? 'What performance metrics (KPIs) does your employer reward you for? For example, the targets in your performance contract. If you are not working at present, answer for your most recent job.'
      : 'What performance metrics (KPIs) does your employer reward you for? For example, the targets in your performance contract.',
    c3: student ? 'Now imagine a performance contract rewarded you for the things in your first answer. Which of them would you give the most weight when deciding, and why?'
      : 'Now imagine your performance contract rewarded you for the things in your first answer. Which of them would you give the most weight when deciding, and why?',
    regime: student ? 'Answer for your current job or, if you are not working at present, your most recent one.' : '',
  };
}
function view(step) {
  const [k, b, t] = step.split(':');
  const st = study();
  switch (k) {
    case 'welcome': return `<div class="brand stack"><h1>Welcome</h1><p>Thank you for agreeing to look at this study. You will compare pairs of new health technologies and choose the one you would take forward.</p></div>
      <div class="card stack gap8"><p><b>Time:</b> ${esc(STUDY_TEXT.length[S.study] || '')}</p><p><b>Device:</b> a laptop or desktop computer</p><p><b>Your link:</b> works once, for you only. You can close it and come back to the same place.</p></div>${innerWidth < 1100 ? '<p class="msg" role="note">This screen looks too small for the choice rounds, where two profiles sit side by side. You can read the information and answer the first questions here, but please switch to a laptop or desktop before the practice turns. Your link brings you back to the same place.</p>' : ''}${go('Start')}`;
    case 'consent': return `<h1>Information and consent</h1><div class="card stack">${consent().map(([h, p]) => `<div><h3>${esc(h)}</h3><p>${esc(p)}</p></div>`).join('')}</div>
      <label class="opt"><input type="checkbox" name="agree" ${S.answers.agree ? 'checked' : ''}><span>I have read this, I understand both pay rules, and I agree to take part.</span></label>${warn()}${go('I agree')}`;
    case 'screening': return `<h1>A few questions about you</h1>${item('adult', 'Are you 18 or older and working or studying in South Africa?', radios('adult', ['Yes', 'No']))}
      ${S.study === '2b' ? item('role', 'Which fits you best?', radios('role', ['I work in technology transfer or innovation support and have seen health technologies', 'Neither']))
      : item('role', 'Which fits you best? If more than one fits, choose the first.', radios('role', [...study().strata.map((g) => ROLE[g]), 'None of these']))}${warn()}${go()}`;
    case 'criteria': return `<h1>How you would judge a new health technology</h1><p class="read mute">There are no right answers. Use your own words.</p>
      ${item('c1', 'An inventor brings a new health technology to a university. What would you look at before deciding to take it forward?', text('c1'))}
      ${item('c2', METRICS().c2, text('c2'))}
      ${item('c3', METRICS().c3, text('c3'))}${warn()}${go()}`;
    case 'regime': return `<h1>How your own work is measured</h1>${METRICS().regime ? `<p class="read mute">${METRICS().regime}</p>` : ''}${item('r1', 'Are you assessed on a written performance contract?', radios('r1', ['Yes', 'No', 'Not sure']))}
      ${item('r2', 'How many performance metrics or KPIs does it carry?', radios('r2', ['None', '1 to 3', '4 to 6', '7 or more']))}
      ${item('r3', 'Who sets how much each metric or KPI counts?', radios('r3', ['I do', 'My manager and I together', 'My manager or institution', 'It is set by law or policy']))}${warn()}${go()}`;
    case 'knowledge': return `<h1>Three short knowledge questions</h1><p class="mute">Guessing is fine. Your answers do not affect your pay.</p>
      ${item('k1', 'What does a technology readiness level describe?', radios('k1', ['How mature the technology is', 'How much money it will make', 'How many patents it has', 'I do not know']))}
      ${item('k2', 'What does a cost-effectiveness study compare?', radios('k2', ['The price of two suppliers', 'The extra cost and extra benefit of one option over another', 'Profit before and after launch', 'I do not know']))}
      ${item('k3', 'Who regulates medical devices in South Africa?', radios('k3', ['SAHPRA', 'NIPMO', 'SARIMA', 'I do not know']))}${warn()}${go()}`;
    case 'role': return `<div class="brand stack"><h1>Your mission</h1></div><div class="read stack"><p>You are a Technology Transfer Manager at a public university.</p><p>Inventors send you health technologies at an early stage. Your office cannot take all of them forward. Each turn you see two and must <b>advance one</b>.</p><p>You play ${study().weights.length} rounds. The pay rule changes each round. ${bmode() === 'round' ? 'Each turn adds a coin to the round, and at the end of the round what you earned lands in your bank.' : bmode() === 'off' || bmode() === 'agreement' ? 'You see what you earned at the end.' : 'Your bank shows what you have earned.'}</p><p>Choose as you would if the decision were yours.</p></div>${go()}`;
    case 'attributes': { const p = DESIGN.profiles[DESIGN.rows[0][0]]; return `<h1>What you will see</h1>${mediaBox()}<p class="read" data-line="intro">${PAGE_LINES.intro}</p>
      <div class="card"><table><tbody>${['tr', ...DIMS, 'cost'].map((a) => `<tr data-line="${a}"><td style="width:36%"><b>${ATTR[a].name}</b></td><td>${ATTR[a].help}</td></tr>`).join('')}</tbody></table></div><p class="read" data-line="higher"><b>${PAGE_LINES.higher}</b></p>
      <div class="grid2"><div class="card stack gap8" data-line="scored"><h3>As a score</h3><p><b>${p.scores.fit}</b> out of 10${lean() ? '' : S.plan?.vizForm === 'bars' ? ', with a bar' : ', and as a shape on a radar'}.</p></div><div class="card stack gap8" data-line="narrative"><h3>As evidence you open</h3>${evList(p, 'fit')}</div></div>${warn()}${go()}`; }
    case 'practice': return taskScreen({ practice: true, presentation: b });
    case 'pay': { const pay = PAY[S.stratum]; return `<h1>How you are paid</h1><div class="card"><ul class="paylist">
      <li><b>${rand(pay.base)} for finishing</b>, whatever you choose.</li>
      <li><b>Plus a bonus of about ${rand(pay.perf)}</b> on average. Each choice can raise or lower it. Before each round, a short agreement tells you what that round pays for.</li>
      <li><b>You see your earnings once, at the end.</b> No running total is shown while you choose.</li>
      <li>${payRule() === 'draw' ? '<b>One part of the session is drawn at random</b> at the end, and its bonus is paid three times over.' : '<b>Every round counts.</b>'}</li>
      <li>A few turns are unpaid reading checks. You can’t tell which, so treat every turn as paid.</li>
      <li>The questions after the paid tasks are not paid.</li></ul></div>
      ${item('p1', 'What is the least you can earn if you finish?', radios('p1', ['Nothing', rand(pay.base), rand(pay.base + pay.perf)]))}${warn()}${go()}`; }
    case 'intro': { if (agreeMode()) return agreementHTML(+b); const bl = S.plan.blocks[+b], sc = PAY[S.stratum].scale / 100, bases = blockBases(DESIGN, st, S.plan.arm, S.stratum); const tr = Math.round(REWARD.trPerLevel * bl.weight / 100 * sc); const use = st.weights.map((w) => w ? `It adds ${rand(Math.round(REWARD.trPerLevel * w / 100 * sc), true)} a level` : 'It adds nothing');
      const bon = SET.moneyAttr ? (SET.levels?.bonus || []).map((x) => Math.round(x * sc)) : [];
      return `<div class="brand stack"><h1>Round ${+b + 1} of ${st.weights.length}</h1><p>This pay rule holds for the next ${st.perCell * 2} paid choices.</p></div>
      <div class="tiles"><div class="rule"><span>Round pay</span><b class="big">${rand(bases[bl.weight], true)}</b><span class="small mute">${{ round: 'Goes into your bank when the round ends', choice: 'Added a little with each choice', off: 'Shown with your earnings at the end' }[bmode()]}</span></div>
      <div class="rule ${tr ? '' : 'zero'}"><span>Technical readiness</span><b class="big">${tr ? '+' + rand(tr, true) : 'Nothing'}</b><span class="small mute">${tr ? `for each level above ${REWARD.trFrom}${SET.trCue ? '. You will see this on the readiness row' : ''}` : `in this round${SET.trCue ? '. The readiness row will say so' : ''}`}</span></div>
      ${bon.length ? `<div class="rule"><span>Cash bonus</span><b class="big">${rand(Math.min(...bon))} to ${rand(Math.max(...bon))}</b><span class="small mute">shown on each profile, paid to you each time you advance it. The same in every round</span></div>` : ''}
      <div class="rule"><span>Cost to the next milestone</span><b class="big">${rand(-REWARD.costPer10k * 10 * sc, true)}</b><span class="small mute">for each R100\u202f000</span></div>
      ${S.plan.arm === 'rewarded' ? `<div class="rule"><span>Expert rating (sealed)</span><b class="big">\u00b1${rand(Math.round(REWARD.hsvPerPoint * sc), true)}</b><span class="small mute">more for each point above ${ratingCentre(bl.weight)}, less for each point below. A panel rated each technology\u2019s value to the health system from 1 to 10. You see the total at the end.</span></div>` : ''}
      <div class="rule zero"><span>The five other criteria</span><b class="big">${S.plan.arm === 'rewarded' ? 'Not paid directly' : 'Nothing'}</b><span class="small mute">in this round</span></div></div>
      ${item('i' + b, 'In this round, what does technical readiness do to your pay?', radios('i' + b, use))}${warn()}${go('Play this round')}`; }
    case 'task': return taskScreen({ b: +b, t: +t });
    // The end-of-round check (plain wording, 7 Dec): the same two questions, answers and order as before, so m and n keep their meaning.
    // In the agreement's words, from memory: nothing about the round's terms is shown here, and no answer is marked right or wrong.
    case 'check': return `<h1>A quick question about that round</h1><p>Answer from what you remember. Your answers do not change your pay.</p>${item('m' + b, 'In that round, how much did a more ready technology add to your pay?', radios('m' + b, { 2: ['Nothing', 'A lot'], 3: ['Nothing', 'Some', 'A lot'], 4: ['Nothing', 'A little', 'Some', 'A lot'] }[st.weights.length]))}${st.arms.length > 1 ? item('n' + b, 'In that round, could an expert panel\u2019s score raise or lower your pay?', `<p class="small mute">${PANEL_DEF}</p>` + radios('n' + b, ['Yes', 'No'])) : ''}${warn()}${go()}`;
    case 'break': { if (agreeMode()) return roundEndHTML(+b); const k = bank(), k0 = bank(S.choices.filter((x) => x.b < +b)); return `<div class="brand stack"><h1>Round ${+b + 1} done</h1><p>Take a break if you like. You can close this page and come back to this place.</p></div><div class="card sumcard"><div class="stack gap8"><span>${bmode() === 'off' ? 'Your bank is sealed until the end' : 'In your bank'}</span>${bmode() === 'off' ? '' : `<span class="total" id="sumamt" data-from="${k0.total}">${rand(k.total, true)}</span><span>This round added <b>${rand(k.total - k0.total, true)}</b></span>`}<span class="small mute">Time on this page: <b id="timer">0:00</b></span></div>${bmode() === 'off' ? '' : coins(k.fixed, k.bonus)}</div>${mirrorHTML(+b, 'How you chose so far')}${go('Start the next round')}`; }
    case 'recovery': { const ps = [10, 37, 64].map((i) => DESIGN.profiles[i]); const ds = ['evidence', 'fit', 'stakeholder']; return `<h1>Score three pieces of evidence</h1><p class="read">Each box below describes one technology. Read what is done, under way and missing, then score how strong it is: 1 is very weak, 10 is very strong. This is not paid and there are no right answers.</p>${ps.map((p, i) => `<div class="card stack gap8"><h3>${ATTR[ds[i]].name}</h3><p class="small mute">${esc(ATTR[ds[i]].help)}</p>${evList(p, ds[i])}${scale('v' + i, 10, 'Very weak', 'Very strong')}</div>`).join('')}${warn()}${go()}`; }
    case 'vignette': { const v = VIGNETTES[+b], sheet = S.instrument === 'uhirl', after = !sheet && !!S.answers['vstage' + b];
      // The same 1 to 10 scale in both arms, so the arms can be compared on how people read the case.
      // UHIRL arm: the score sheet comes first. Current practice: the scores come after the criteria are written, so the five areas cannot prompt the criteria.
      const rate = (title, note) => `<div class="card stack gap8 sheet"><h3>${title}</h3>${note ? `<p class="small mute">${note}</p>` : ''}${DIMS.map((d) => `<div class="stack gap8"><b>${ATTR[d].name}</b><p class="small mute">${ATTR[d].help}</p>${scale(`vs${b}_${d}`, 10, 'Very weak', 'Very strong')}</div>`).join('')}</div>`;
      return `<h1>Case ${+b + 1} of ${VIGNETTES.length}: ${v.title}</h1><p class="small mute">Not paid. ${b == 0 ? 'Two short cases. ' : ''}Example case, to be replaced.</p><div class="card read"><p>${v.text}</p></div>
      <p class="read">${sheet ? 'Assess this case with the score sheet below: score each of the five areas from 1 to 10, then decide.' : after ? 'Thank you. Last, please score the case on these five areas, from 1 to 10.' : 'Assess this case the way you would at work today, with your usual approach.'}</p>
      ${sheet ? rate('Score sheet', '') : ''}
      ${item('vd' + b, 'What would you do with this technology?', radios('vd' + b, DECISIONS).replace(after ? /<input /g : /$^/, after ? '<input disabled ' : ''))}
      <div class="card stack gap8"><h3>Which criteria did you use to decide?</h3><p class="small mute">Write them as you would in a short note to your committee.</p>${after ? `<p class="read">${esc(S.answers['vc' + b] || '')}</p>` : text('vc' + b)}</div>
      ${after ? rate('Your scores', 'Your decision and criteria above are saved and no longer change.') : ''}${warn()}${go()}`; }
    case 'exit': return `<h1>${esc(EX.title)}</h1><p class="read"><b>${esc(EX.notPay)}</b></p><p class="read">${esc(EX.intro)}</p>${go()}`;
    case 'exitcase': return exitCaseHTML(+b);
    case 'exitpass': return exitPassHTML();
    case 'exitpref': return exitPrefHTML();
    case 'uhirl': return `<h1>Your view of the score sheet</h1><p class="read">In some tasks the five items came as ready-made scores. Please rate that format.</p>${[['Easy to understand', 'u1'], ['Covers what matters', 'u2'], ['Quick enough to use at work', 'u3']].map(([l, id]) => `<div class="card stack gap8"><h3>${l}</h3>${scale(id, 7, 'Disagree', 'Agree')}<label class="small" for="f-${id}t">Comment (optional)</label>${text(id + 't')}</div>`).join('')}<div class="card stack gap8"><h3>What is missing?</h3>${text('u4')}</div>${warn()}${go()}`;
    case 'rank': { const R = T.ranking, items = rankShown(), done = S.answers.rank || [], left = items.filter((x) => !done.includes(x)), nm = (x) => esc(R.items[x]);
      return `<h1>${esc(R.title)}</h1><p class="read">${esc(R.question)}</p><p class="small mute read">${esc(R.help)}</p>
      <div class="rankwrap"><section class="card stack gap8"><h2 class="small">${esc(R.toRank)}</h2><div class="stack gap8" role="group" aria-label="${esc(R.toRank)}">${left.map((x) => `<button type="button" class="btn rk" data-do="rankadd" data-arg="${x}">${nm(x)}</button>`).join('') || `<p class="small mute">${esc(R.allRanked)}</p>`}</div></section>
      <section class="card stack gap8"><h2 class="small">${esc(R.yourRanking)}</h2>${done.length ? `<ol class="ranklist">${done.map((x, i) => `<li><span class="rn">${i + 1}</span><span class="rl">${nm(x)}</span><button type="button" class="link" data-do="rankmove" data-arg="${x}|-1" aria-label="Move ${nm(x)} up" ${i ? '' : 'disabled'}>Up</button><button type="button" class="link" data-do="rankmove" data-arg="${x}|1" aria-label="Move ${nm(x)} down" ${i < done.length - 1 ? '' : 'disabled'}>Down</button><button type="button" class="link" data-do="rankout" data-arg="${x}" aria-label="Take ${nm(x)} out of the ranking">Take out</button></li>`).join('')}</ol>` : `<p class="small mute">${esc(R.empty)}</p>`}</section></div>${warn()}${go()}`; }
    case 'profile': { const items = profileFor(S.stratum), parts = Object.keys(PROFILE_PARTS).filter((p) => items.some((x) => x.part === p));
      const multi = (x) => `<div class="opts row">${x.opts.map((o, k) => `<label class="opt"><input type="checkbox" name="${x.id}.${k}" ${S.answers[`${x.id}.${k}`] ? 'checked' : ''}><span>${o}</span></label>`).join('')}</div>`;
      return `<h1>About you${items.some((x) => x.part === 'office') ? ' and your office' : ''}</h1><p class="read mute">Last questions. Most take one click; the tick boxes and the text box are optional. Answers are in bands and never name you or your office.</p>
      ${parts.map((p) => `<section class="card stack gap24 profile"><h2>${PROFILE_PARTS[p]}</h2>${items.filter((x) => x.part === p).map((x) => item(x.id, x.q, (x.multi ? multi(x) : radios(x.id, x.opts).replace('class="opts"', 'class="opts row"')) + (x.other != null ? `<label class="otherbox"><span class="small mute">If other, add it here (optional)</span><input type="text" data-line name="${x.id}_other" maxlength="80" autocomplete="off" value="${esc(S.answers[x.id + '_other'] || '')}"></label>` : ''))).join('')}</section>`).join('')}${SET.riskItem ? riskHTML() : ''}${warn()}${go()}`; }
    case 'earnings': { if (live && !S.serverPay) { finishLive(); return `<h1>Working out your earnings</h1><p class="read" role="status">${ui.finishMsg || 'One moment while your choices are added up.'}</p>`; } if (agreeMode()) return reviewHTML(); const p = pay(); const rw = S.plan.arm === 'rewarded'; const k0 = bank(); if (rw && !S.opened && payRule() === 'full') return `<div class="brand stack"><h1>Open your sealed ratings</h1><p>Each choice came with one expert rating. Together they can add to your bank or take from it.</p></div><div class="card sumcard"><div class="stack gap8"><span>In your bank before opening</span><span class="total">${rand(k0.total, true)}</span><span>Sealed ratings: ${k0.sealed}</span></div>${coins(k0.fixed, k0.bonus)}</div><div class="actions"><span></span><button class="btn main" data-do="unseal">Open them</button></div>`; return `<h1>Your earnings: <span id="earn" data-to="${p.total}" data-from="${p.honorarium}">${rand(p.total, true)}</span></h1>${coins(p.honorarium, p.perf).replace('class="coins"', 'class="coins" style="max-width:420px;max-height:none"')}<div class="card scroll"><table><thead><tr><th>Part</th><th class="n">Round pay</th><th class="n">Technical readiness</th>${rw ? '<th class="n">Expert rating</th>' : ''}<th class="n">Cost</th><th class="n">Total</th></tr></thead><tbody>
      ${S.plan.blocks.map((bl, i) => { const x = p.blocks.find((q) => q.weight === bl.weight); return `<tr><td>Round ${i + 1}</td><td class="n">${rand(x.base, true)}</td><td class="n">${rand(x.tr, true)}</td>${rw ? `<td class="n">${rand(x.hsv, true)}</td>` : ''}<td class="n">${rand(x.cost, true)}</td><td class="n">${rand(x.total, true)}</td></tr>`; }).join('')}
      ${p.draw ? `<tr><td>Drawn at random: round ${S.plan.order.indexOf(p.draw.weight) + 1}, ${p.draw.presentation === 'scored' ? 'score' : 'evidence'} tasks, paid three times</td><td class="n" colspan="${rw ? 4 : 3}"></td><td class="n">${rand(p.draw.amount, true)}</td></tr>` : ''}
      <tr><td>Fixed amount for finishing</td><td class="n" colspan="${rw ? 4 : 3}"></td><td class="n">${rand(p.honorarium, true)}</td></tr><tr class="sum"><td>You earn</td><td class="n" colspan="${rw ? 4 : 3}"></td><td class="n">${rand(p.total, true)}</td></tr></tbody></table></div>${S.choices.some((c) => c.auto) ? '<p class="pending">Some tasks were filled in by the reviewer controls.</p>' : ''}${mirrorHTML(99, 'How you chose')}${go()}`; }
    case 'details': if (live) return detailsForm();
      return `<h1>Where to send your payment</h1><p class="read">These details go to a separate, locked store. They are deleted once you are paid.</p><div class="card stack"><p class="pending">Prototype: this form is switched off. Please do not enter real details.</p>${['Account holder', 'Bank', 'Account number'].map((l, i) => `<label class="stack gap8"><span class="small">${l}</span><input class="field" id="pd${i}" value="${['Sample Participant', 'Sample Bank', 'Not collected here'][i]}" disabled></label>`).join('')}</div>${go()}`;
    case 'results': return resultsHTML();
    // Closing page (10 Dec): no account of what the study tests until collection closes (it is emailed then), so early finishers cannot pass it on.
    case 'debrief': { const C = T.closing; return `<h1>${esc(C.title)}</h1><div class="read stack"><p>${esc(C.thanks)}</p><p>${esc(C.payment)}</p><p>Your code is <b>${S.plan.code}</b>. Keep it if you may want to withdraw your answers later.</p><p>${esc(C.noDiscuss)}</p><p class="small">${esc(C.researcher)}<br>${esc(C.ethics)} Reference: ${esc(T.ethicsReference)}.</p>
      ${live && SET.auth === 'otp' ? `<div class="card stack gap8"><p>${esc(C.launch)}</p><label class="opt" style="align-self:flex-start"><input type="checkbox" data-change="launchopt" ${S.launchOptin ? 'checked' : ''}><span>${esc(C.launchTick)}</span></label><span class="small mute" id="optmsg" role="status"></span></div>` : `<p>${esc(C.launch)}</p>`}</div><div class="actions"><button class="btn" data-do="copyconsent">Copy what I agreed to</button>${live ? '' : '<button class="btn main" data-do="restart">Start a new session</button>'}</div>`; }
    case 'out': { const O = { withdrawn: ['You have left the study', `Nothing more will be recorded. You can ask for your answers to be removed by quoting your code${S.plan ? ', <b>' + S.plan.code + '</b>,' : ''} to the study contact: ${esc(T.contact)}.`],
        ineligible: ['Thank you for your interest', 'This study is looking for a different group of people, so you do not need to do anything more.'],
        full: ['Thank you for your interest', 'Enough people from your group have already taken part, so the study cannot take you this time. Nothing about you has been kept.'],
        expired: ['This link has expired', `Places are held for ${SET.sessionExpiryHours || 72} hours. Please contact the study team if you would still like to take part: ${esc(T.contact)}.`] }[b] || ['This link no longer works', `Please contact the study team: ${esc(T.contact)}.`];
      return `<h1>${O[0]}</h1><p class="read">${O[1]}</p>${live ? '' : '<div class="actions"><span></span><button class="btn main" data-do="restart">Start a new session</button></div>'}`; }
  }
}
// The random-incentive fallback is for Strata B and C only (Final Research Proposal, App. 9.5).
function payRule() { return S.rule === 'draw' && (SET.drawStrata || ['B', 'C']).includes(S.stratum) ? 'draw' : 'full'; }
// Live page: pay comes from the server, which holds the sealed ratings. The reviewer page works it out here.
function pay() { return live ? S.serverPay : payout(DESIGN, study(), S.plan.arm, S.stratum, S.choices, payRule() === 'draw' ? S.drawn : null); }
const bank = (cut = S.choices) => ({ ...bankView(DESIGN, study(), S.plan.arm, S.stratum, cut), arm: S.plan.arm });
const bmode = () => (agreeMode() ? 'agreement' : payRule() === 'draw' || lean() ? 'off' : S.bank);   // a running total would mislead when only one part is paid
// Part A (6 Dec): the kinds already taken forward in round b, in turn order (the shelf), and what the shelf shows for a turn.
const kindsIn = (b, before = Infinity) => S.choices.filter((x) => x.b === b && x.t < before).sort((x, y) => x.t - y.t).map((x) => DESIGN.profiles[x.profileId].category);
function shelfData(c) {
  if (!c) return null;
  if (c.practice) return { label: 'Practice portfolio', of: 2, kinds: (S.practiceShelf || []).slice(0, 2), note: 'Practice is not paid.' };
  return { label: 'Your portfolio this round', of: study().perCell * 2 + 1, kinds: kindsIn(c.b) };
}
const stripFor = (c) => (S.plan ? stripHTML(stripChips(study(), S.plan.arm, c?.practice ? S.plan.blocks[0].weight : c?.weight ?? 0)) : '');
// Round mode (Move B): the bank holds finished rounds only; this round's turns fill the tray, one coin each.
function shownBank() { const c = current(), b = c?.b ?? 0; if (bmode() !== 'round') return bank(); return { ...bank(S.choices.filter((x) => x.b < b)), tray: { done: S.choices.filter((x) => x.b === b).length, of: study().perCell * 2 + 1 } }; }
function current() {
  const [k, b, t] = (ui.phase === 'reflect' && ui.rc ? ui.rc.step : steps()[S.at]).split(':');
  if (k === 'practice') { const row = DESIGN.rows[DESIGN.practice[b === 'scored' ? 0 : 1]]; return { practice: true, presentation: b, ids: row, left: DESIGN.profiles[row[0]], right: DESIGN.profiles[row[1]] }; }
  if (k !== 'task') return null;
  const bl = S.plan.blocks[+b], tk = bl.tasks[+t], r = DESIGN.rows[tk.row], ids = tk.flip ? [r[1], r[0]] : r;
  return { ...tk, b: +b, t: +t, weight: bl.weight, ids, left: DESIGN.profiles[ids[0]], right: DESIGN.profiles[ids[1]] };
}
const boardOpts = () => ({ ...current(), chosen: ui.pick, open: ui.open, picks: ui.picks, rates: ui.rates, next: ui.next, seen: ui.seen, phase: lean() ? 'choose' : ui.phase, order: S.radarOrder || DIMS, lean: lean(), locked: ui.phase === 'reflect', tools: toolsOn(), trPay: trPay(), onOpen: !!SET.toolsOnOpen, payTo: payTo(), viz: S.plan?.vizForm || 'radar', nextFor: SET.nextFor || 'advanced', nextOrder: S.plan ? nextOrder() : Object.keys(NEXT), detail: detailTurn(current()), target: ui.target || {}, gets: ui.gets || {}, budget: SET.budget || 0, arm: S.plan?.arm || '', money: SET.moneyAttr ? (S.stratum ? PAY[S.stratum].scale : 100) : 0 });
// The round's pay rule on every paid turn, in words and bars, no figures (Niall, 6 Dec). The exact rand rates stay on the
// round introduction with its question; tapping a line here shows its rate in one sentence, and the tap is logged.
// Bar length = how much that line can move pay in one turn across the profiles' range, against the largest line in the study.
// The same strip in every round and arm; only the bars and words change, and the panel line shows in the rewarded arm only.
function contractHTML(c) {
  if (!c || c.practice || SET.contractCard === false) return '';
  const sc = PAY[S.stratum].scale / 100, P = DESIGN.profiles, span = (f) => Math.max(...P.map(f)) - Math.min(...P.map(f));
  const trMax = span((p) => p.tr) * REWARD.trPerLevel * Math.max(...study().weights) / 100, cost = span((p) => p.cost) / 10000 * REWARD.costPer10k;
  const top = Math.max(trMax, cost), tr = span((p) => p.tr) * REWARD.trPerLevel * c.weight / 100;
  const word = (v) => (v <= 0 ? 'nothing' : v / top >= 0.75 ? 'a lot' : 'some');
  const bar = (v, cls = '') => `<span class="cbar ${cls}" aria-hidden="true"><i style="width:${Math.round(v / top * 90)}%"></i></span>`;
  const trRate = Math.round(REWARD.trPerLevel * c.weight / 100 * sc), cRate = Math.round(REWARD.costPer10k * 10 * sc), hRate = Math.round(REWARD.hsvPerPoint * sc);
  const line = (k, label, b, w, tipText) => `<button type="button" class="cline" data-do="contract" data-arg="${k}" data-tip="${esc(tipText)}"><span class="cl">${label}</span>${b}<span class="cw">${w}</span></button>`;
  return `<section class="contract" aria-label="Your pay rule this round"><span class="ch">Your pay rule this round</span>
    ${line('tr', c.weight ? 'More ready technology pays you more' : 'More ready technology: no extra pay this round', bar(tr), word(tr), c.weight ? `Each level of technical readiness above ${REWARD.trFrom} adds ${rand(trRate, true)} in this round.` : 'Technical readiness adds nothing to your pay in this round.')}
    ${line('cost', 'The cost of what you advance costs you', bar(cost, 'neg'), word(cost), `Each R100 000 of cost to the next milestone takes ${rand(cRate, true)} off your pay.`)}
    ${S.plan.arm === 'rewarded' ? line('hsv', 'Expert panel score: a high score adds, a low score takes', '<span class="cbar two" aria-hidden="true"><i></i></span>', 'opened at the end', `Each point of the expert panel score above ${ratingCentre(c.weight)} adds ${rand(hRate, true)}, and each point below takes ${rand(hRate, true)}. You see the total at the end.`) : ''}
  </section>`;
}
// ---- Part A (6 Dec): agreement, round end, review ----
const agreeFor = (b) => ((S.agree ||= {})[b] ||= { attempts: 0, help: 0, shown: [], wrong: [] });
function agreementHTML(b) {
  const L = agreementLines(study(), S.plan.arm, S.stratum, S.plan.blocks[b].weight), A = agreeFor(b), M = study().weights.length;
  // Plain wording (Niall, 7 Dec): the terms once, as sentences, then one question per term. The answers are stored as before.
  const term = (x) => `<li class="agt" data-k="${x.k}" data-want="${x.choices.indexOf(x.word)}"><button type="button" class="agterm" data-do="agree" data-arg="${x.k}" data-tip="${esc(x.rate)}"><span class="agi">${TERM_ICON[x.k] || ''}</span><span>${esc(x.say[0])}<b class="agw">${esc(x.say[1])}</b>${x.locked ? esc(x.say[2]).replace(/(\S+)$/, (w) => `<span class="nw">${w} ${LOCK}</span>`) : esc(x.say[2])}</span></button>${x.explain ? `<p class="agdef">${esc(x.explain)}</p>` : ''}${A.wrong.includes(x.k) || A.shown.includes(x.k) ? `<p class="agrate">${esc(x.rate)}</p>` : ''}</li>`;
  const ask = (x, i) => `<fieldset class="agline ${A.wrong.includes(x.k) ? 'again' : ''}" id="ag-${x.k}"><legend class="agq"><span class="agnum">${i + 1}</span>${esc(x.q)}</legend>${radios(`ag${b}_${x.k}`, x.labels).replace('class="opts"', 'class="opts row"')}</fieldset>`;
  return `<div class="brand stack"><h1>Round ${b + 1} of ${M}: how you are paid</h1><p>These terms hold for your next ${study().perCell * 2} paid choices.</p></div>
  <section class="card agbox" aria-labelledby="agh"><h2 id="agh">Your agreement</h2><ul class="agterms">${L.map(term).join('')}</ul><p class="small mute">Tap a line for the exact amount. The same pictures appear above every choice.</p></section>
  <section class="agree stack" aria-labelledby="agc"><h2 id="agc">Quick check before you sign</h2><p class="mute">Answer from your agreement above. You can look back at it.</p>${L.map(ask).join('')}</section>${warn()}${go('Sign and start the round')}`;
}
// End of a round: the full shelf and one sentence. In the pilot with agreementReview "round", that round's review as well.
function roundEndHTML(b) {
  const M = study().weights.length, n = S.choices.filter((x) => x.b === b).length, rw = S.plan.arm === 'rewarded';
  let rv = '';
  if (SET.agreementReview === 'round' && PHASE === 'pilot') {
    const w = S.plan.blocks[b].weight, sc = PAY[S.stratum].scale, T = S.choices.filter((x) => x.b === b && !x.check).reduce((a, c) => { const t = taskTerms(DESIGN.profiles[c.profileId], w, 'unrewarded', sc); return { tr: a.tr + t.tr, cost: a.cost + t.cost }; }, { tr: 0, cost: 0 });
    rv = `<div class="card scroll"><table class="review"><caption>Your performance review, round ${b + 1}</caption><tbody><tr><th scope="row">Technical readiness</th><td class="n">${rand(T.tr, true)}</td></tr><tr><th scope="row">Cost of what you advanced</th><td class="n">${rand(T.cost, true)}</td></tr>${rw ? `<tr><th scope="row">${LOCK}Expert panel report</th><td class="n">opened at the end</td></tr>` : ''}</tbody></table></div>`;
  }
  return `<div class="brand stack"><h1>You took ${n} technologies forward. Round ${b + 1} of ${M} done.</h1></div>${shelfHTML({ label: 'Your portfolio this round', of: study().perCell * 2 + 1, kinds: kindsIn(b) })}${rv}${go(b < M - 1 ? 'Start the next round' : 'Continue')}`;
}
// The performance review (A5): one row per term, a band and the rand earned; the panel report opens last, on a button.
// Totals only once every row is open, so no total is ever shown going down. Coins appear here and nowhere else.
function reviewHTML() {
  const p = pay(), rw = S.plan.arm === 'rewarded', open = !rw || S.opened;
  const R = reviewRows(S.study, S.plan.arm, S.stratum, p, S.choices.filter((c) => !c.check).map((c) => DESIGN.profiles[c.profileId]));
  const BW = { below: 'Below', meets: 'Meets', exceeds: 'Exceeds' };
  const row = (r) => `<tr><th scope="row">${r.last ? LOCK : ''}${esc(r.name)}</th><td>${esc(r.achieved)}</td><td>${r.band ? `<span class="band b-${r.band}">${BW[r.band]}</span>` : ''}</td><td class="n">${rand(r.amount, true)}</td></tr>`;
  const panel = R.rows.find((r) => r.last), how = R.draw ? `one part of the session drawn at random, round ${S.plan.order.indexOf(R.draw.weight) + 1}, ${R.draw.presentation === 'scored' ? 'score' : 'evidence'} tasks, paid ${SET.drawTimes} times` : `your round starting amounts of ${rand(R.start, true)} plus the terms above`;
  return `<h1>Your performance review</h1><div class="card scroll"><table class="review"><thead><tr><th scope="col">Term</th><th scope="col">What you achieved</th><th scope="col">Band</th><th scope="col" class="n">Earned</th></tr></thead><tbody>
    ${R.rows.filter((r) => !r.last).map(row).join('')}
    ${panel ? (open ? row(panel) : `<tr><th scope="row">${LOCK}${esc(panel.name)}</th><td colspan="3"><button class="btn main" data-do="unseal">Open the expert panel report</button></td></tr>`) : ''}
    ${open ? `<tr class="sum"><th scope="row" colspan="3">Fixed pay</th><td class="n">${rand(R.fixed, true)}</td></tr><tr class="sum"><th scope="row" colspan="3">Performance pay <span class="small mute">(${how}${R.floorUsed ? '; it never goes below R0' : ''})</span></th><td class="n">${rand(R.perf, true)}</td></tr><tr class="sum total"><th scope="row" colspan="3">Total</th><td class="n"><span id="earn" data-from="${R.fixed}" data-to="${R.total}">${rand(R.total, true)}</span></td></tr>` : ''}
  </tbody></table></div><p class="small mute">Bands compare each term with people who chose carefully: below, meets or exceeds. They do not change your pay.</p>
  ${open ? `${coins(R.fixed, R.perf).replace('class="coins"', 'class="coins" style="max-width:420px;max-height:none"')}${S.choices.some((c) => c.auto) ? '<p class="pending">Some tasks were filled in by the reviewer controls.</p>' : ''}${mirrorHTML(99, 'How you chose')}${go()}` : ''}`;
}
actions.agree = (k, el) => { showTip(el, el.dataset.tip); const [s, b] = (steps()[S.at] || '').split(':'); if (s !== 'intro') return; const A = agreeFor(+b); A.help++; if (!A.shown.includes(k)) A.shown.push(k); log('agreement line opened', `round ${+b + 1}: ${k}`); save(); };
function taskScreen(o) {
  const c = current();
  if (innerWidth < 1100 && !ui.gateOff) return `<h1>Please use a larger screen</h1><p class="read">The two profiles must sit side by side at the same size, so this part needs a laptop or desktop. Your place is saved.</p><div class="actions"><button class="btn" data-do="gate">Reviewer: show it anyway</button></div>`;
  const deal = ui.fresh; ui.fresh = false; const after = ui.phase === 'reflect';
  // A heading for screen readers only: the choice screen has no visible title (accessibility, 6 Dec).
  return `<h1 class="sr-only">${o.practice ? 'Practice turn' : `Turn ${o.t + 1}`}: choose one profile to advance</h1><div class="scroll ${deal ? 'deal' : ''}"><div style="${innerWidth < 1100 ? 'width:1120px' : ''}">${agreeMode() ? stripFor(c) : contractHTML(c)}${rateHintHTML(c)}${taskHTML({ ...boardOpts(), bank: o.practice || agreeMode() ? null : shownBank(), bankMode: bmode(), shelf: agreeMode() ? shelfData(c) : null, foot: after ? `<button class="btn main" id="confirm" data-do="reflectdone">Continue</button>` : `<button class="btn main" id="confirm" data-do="confirm" ${ui.pick == null ? 'disabled' : ''}>Lock in</button>` })}</div></div>
  <div class="taskfoot"><span>${o.practice ? '<b>Practice. Not paid.</b>' : 'Ethics reference: ' + esc(T.ethicsReference)} &nbsp; <button class="link" style="padding:0" data-do="withdraw">Leave the study</button></span><span>${after ? (toolsOn() ? 'Your choice is locked in. Ticks, ratings and next steps are optional and not paid.' : 'Your choice is locked in. Next steps are optional and not paid.') : 'Only your final decision is paid.'}</span></div>`;
}
export function render(focus = true) {
  if (ui.locked) clean();
  if (!S) { S = { voice: {}, voiceOn: true, bank: SET.bankMode, vforce: 'auto', version: 'full', ...((store.get('session') || {}).v === 2 ? store.get('session') : fresh()) }; }
  if (steps()[S.at] === 'earnings' && payRule() === 'draw' && S.plan && !S.drawn) drawCell();
  document.body.classList.toggle('plain', look() === 'plain');
  const L = steps(); let step0 = S.out ? '' : L[Math.min(S.at, L.length - 1)]; tickPage(ui.phase === 'reflect' && ui.rc ? ui.rc.step : step0); let step = S.out ? 'out:' + S.out : ui.phase === 'reflect' && ui.rc ? ui.rc.step : L[Math.min(S.at, L.length - 1)];
  const [k, b, t] = step.split(':'); const isTask = k === 'task' || k === 'practice';
  const count = k === 'task' ? `Round ${+b + 1} of ${study().weights.length}, turn ${+t + 1} of ${study().perCell * 2 + 1}` : ['intro', 'check', 'break'].includes(k) ? `Round ${+b + 1} of ${study().weights.length}` : '';
  const j = jumpable(); let at = S.at; while (at > 0 && !j.includes(L[at])) at--;
  $('#app').innerHTML = `${live ? '' : /*<reviewer>*/(REV.bar?.(step) || '') + (REV.hide?.() ? '' : `<div class="rev" role="region" aria-label="Reviewer controls, not part of the study"><div class="wrap">
   <label>Study <select id="rv-study" data-do="setstudy"><option value="2a" ${S.study === '2a' ? 'selected' : ''}>2a</option><option value="2b" ${S.study === '2b' ? 'selected' : ''}>2b</option></select></label>
   <label>Arm <select id="rv-arm" data-do="setarm" ${study().arms.length < 2 ? 'disabled' : ''}>${[['random', 'By chance'], ['rewarded', 'Rewarded'], ['unrewarded', 'Unrewarded']].map(([v, l]) => `<option value="${v}" ${(study().arms.length < 2 ? study().arms[0] : S.force) === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
   <label>Pay <select id="rv-rule" data-do="setrule"><option value="full" ${S.rule === 'full' ? 'selected' : ''}>Full</option><option value="draw" ${S.rule === 'draw' ? 'selected' : ''}>Random draw</option></select></label>
   <label>Voice <select id="rv-voice" data-do="setvoice"><option value="on" ${S.voiceOn ? 'selected' : ''}>On</option><option value="off" ${S.voiceOn ? '' : 'selected'}>Off</option></select></label>
   <label>Version <select id="rv-version" data-do="setversion">${[['auto', SET.pilot?.split ? 'By chance' : 'Full'], ['full', 'Full'], ['lean', 'Lean']].filter((x, i) => i || SET.pilot?.split).map(([v, l]) => `<option value="${v}" ${(S.vforce || 'auto') === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
   <label>Ratings <select id="rv-rate" data-do="setrate">${[['auto', 'By pair'], ['every', 'Every turn'], ['quarter', '1 turn in 4']].map(([v, l]) => `<option value="${v}" ${(S.rforce || 'auto') === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
   <label>Phase <select id="rv-phase" data-do="setphase">${[['main', 'Main'], ['pilot', 'Pilot']].map(([v, l]) => `<option value="${v}" ${PHASE === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
   <label>Look <select id="rv-look" data-do="setlook">${[['gsb', 'GSB'], ['plain', 'Plain']].map(([v, l]) => `<option value="${v}" ${look() === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
   <label>Go to <select id="rv-jump" data-do="jump">${j.map((s) => `<option value="${s}" ${s === L[at] ? 'selected' : ''}>${stepName(s)}</option>`).join('')}</select></label>
   <button class="btn sm" data-do="fill">${k === 'task' ? 'Finish' : 'Fill in'}</button><button class="btn sm" data-do="drawer" aria-pressed="${ui.drawer}">${ui.drawer ? 'Hide log' : 'Log'}</button><button class="btn sm" data-do="full">Full</button></div></div>`) || /*</reviewer>*/''}
  <div class="line" role="progressbar" aria-label="Progress" aria-valuenow="${Math.round(100 * S.at / (L.length - 1))}" aria-valuemin="0" aria-valuemax="100"><i style="width:${100 * S.at / (L.length - 1)}%"></i></div>
  <div class="wrap"><div class="phead"><span class="id">${look() === 'plain' ? '' : `<img src="${M.ASSETS.logo}" alt="Graduate School of Business, University of Cape Town" width="144" height="40">`}<b>${esc(T.studyName)}</b></span><span class="row" style="gap:16px">${k === 'task' && !agreeMode() ? `<span class="pips" aria-hidden="true">${Array.from({ length: study().perCell * 2 + 1 }, (_, i) => `<i class="${i < +t ? 'd' : i === +t ? 'n' : ''}"></i>`).join('')}</span>` : ''}<span>${count}</span></span></div></div>
  <main class="wrap ${isTask ? '' : 'screen'}" id="screen" tabindex="-1" style="outline:0"><div class="${isTask ? '' : `stack gap24 fade ${['earnings', 'attributes', 'intro', 'break'].includes(k) ? '' : 'narrow'}`}">${view(step)}</div></main>
  ${isTask ? '' : `<footer class="pfoot"><div class="wrap">${look() === 'plain' ? '' : '<span>University of Cape Town, Graduate School of Business</span>'}<span>Ethics reference: ${esc(T.ethicsReference)}</span><span>Contact: ${esc(T.contact)}</span>${live && SET.auth === 'otp' ? `<button class="link" style="padding:0" data-do="mydetails">${esc(T.signIn.myDetails)}</button>` : ''}${S.plan && !S.out && k !== 'debrief' ? '<button class="link" style="margin-left:auto;padding:0" data-do="withdraw">Leave the study</button>' : ''}</div></footer>`}
  ${ui.withdraw ? `<div class="wrap" style="padding-block:16px"><div class="msg row between"><span>Leave the study? You cannot come back in.</span><span class="row"><button class="btn" data-do="stay">Stay</button><button class="btn" data-do="leave">Leave</button></span></div></div>` : ''}
  <div id="drawer"></div>${document.body.classList.contains('full') ? '<button class="unfull" data-do="full">Show controls</button>' : ''}`;
  drawDrawer();
  if (focus) $('#screen').focus({ preventScroll: true });
  if (focus && k === 'earnings' && $('#earn')) { const e = $('#earn'); countTo(e, +e.dataset.from, +e.dataset.to, 1400); }
  if (focus && k === 'break' && $('#sumamt')) { const tot = bank().total, f = +$('#sumamt').dataset.from; countTo($('#sumamt'), f, tot, 1200); $$('.coin.bon').forEach((c, i) => { c.classList.add('drop'); c.style.animationDelay = i * 40 + 'ms'; }); }
  clearInterval(render.timer);
  if (k === 'break') { const t0 = now(); render.timer = setInterval(() => { const el = $('#timer'); if (!el) return clearInterval(render.timer); const s = Math.floor((now() - t0) / 1000); el.textContent = Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }, 500); }
  if (focus && k === 'attributes' && !lean() && !S.videoOk) autoWatch();
  if (isTask && focus && ui.phase === 'reflect') requestAnimationFrame(() => { log('reflect shown'); $('.pick')?.focus({ preventScroll: true }); });
  else if (isTask && focus) requestAnimationFrame(() => { ui.t0 = now(); ui.blurs = 0; log('task shown', current() ? `${current().presentation}, left profile ${current().ids[0]}, right profile ${current().ids[1]}` : ''); });
}
function drawDrawer() {
  const el = $('#drawer'); if (!el || !S) return;
  if (!ui.drawer) { el.innerHTML = ''; return; }
  const ev = S.events.slice(-80).reverse(), first = S.events[0]?.t || 0;
  el.innerHTML = `<aside class="drawer" aria-label="What is recorded"><header><b>What is recorded</b><span class="mute">${S.events.length} events</span></header><ol>${ev.map((e) => `<li><span>${((e.t - first) / 1000).toFixed(1)}s</span><span><b>${e.type}</b>${e.detail ? ', ' + esc(e.detail) : ''}</span></li>`).join('') || '<li><span></span><span>Nothing yet. Start the session.</span></li>'}</ol></aside>`;
}
function keep() { if (S) Object.assign(S.answers, readForm()); }
function readForm() { const out = {}; $$('#screen input[type=radio]:checked').forEach((i) => { if (!i.name.startsWith('task')) out[i.name] = +i.value; }); $$('#screen input[type=checkbox]').forEach((i) => { out[i.name] = i.checked; }); $$('#screen textarea, #screen input[data-line]').forEach((i) => { out[i.name] = i.value; }); return out; }
// Required answers per step. The profile page needs every one-click question asked of this person; tick boxes are optional.
const req = (k) => (k === 'profile' ? profileFor(S.stratum).filter((x) => !x.multi).map((x) => x.id) : REQ[k] || []);
const REQ = { consent: ['agree'], screening: ['adult', 'role'], criteria: ['c1', 'c2', 'c3'], regime: ['r1', 'r2', 'r3'], knowledge: ['k1', 'k2', 'k3'], recovery: ['v0', 'v1', 'v2'], uhirl: ['u1', 'u2', 'u3'] };
function clean() { ui.exT0 = 0; ui.phase = 'choose'; ui.rc = null; ui.pick = null; ui.open = null; ui.picks = {}; ui.auto = {}; ui.rates = {}; ui.next = {}; ui.target = {}; ui.gets = {}; ui.cardT = {}; ui.seen = []; ui.kinds = []; ui.locked = false; ui.busy++; ui.fresh = true; }
function advance() { voiceReset(); mediaReset(); ui.msg = ''; clean(); ui.withdraw = false; S.at = Math.min(S.at + 1, steps().length - 1); if (steps()[S.at] === 'earnings' && payRule() === 'draw' && !S.drawn) drawCell(); save(); scrollTo(0, 0); render(); }
function drawCell() { const r = makeRng(S.plan.code + '|draw'); S.drawn = { weight: r.pick(study().weights), presentation: r.pick(['scored', 'narrative']) }; log('random draw', `weight ${S.drawn.weight}, ${S.drawn.presentation}`); }
function fail(m) { ui.msg = m; render(false); $('.msg')?.scrollIntoView({ block: 'nearest' }); }
const NET = 'We could not reach the study server. Please check your connection and try again. Nothing you have done is lost.';
// Live page, screening passed: the server gives the next place in line for this stratum, or says the group is full.
async function claimLive(stratum) {
  if (ui.net) return; ui.net = true; const r = await ask('/api/place', { stratum }); ui.net = false;
  if (r.full) { S.out = 'full'; log('quota', `group ${stratum} full at screening`); save(); return render(); }
  if (r.index == null) return fail(r.error === 'offline' || r.status >= 500 ? NET : 'Something went wrong. Please press Continue again.');
  S.n = r.index; makePlan(stratum); log('place in line', `group ${stratum}, place ${r.index}`);
  advance();
}
// Live page, last turn done: the server adds up the pay (it holds the sealed ratings). Tries again until it can.
async function finishLive() {
  if (ui.finishing) return; ui.finishing = true; const r = await ask('/api/finish', {}); ui.finishing = false;
  if (r.pay) { S.serverPay = r.pay; ui.finishMsg = ''; log('earnings', 'added up by the server'); save(); return render(); }
  ui.finishMsg = r.error === 'offline' ? 'We cannot reach the study server just now. Your answers are kept, and this page tries again by itself.' : 'Still saving your last choices. This page tries again by itself.';
  const el = $('#screen [role=status]'); if (el) el.textContent = ui.finishMsg;
  setTimeout(() => { if (S && steps()[S.at] === 'earnings' && !S.serverPay) finishLive(); }, 4000);
}
// Live page: payment details. They are sent straight to the separate store and never kept in the session or this browser.
let payDraft = {};
function detailsForm() {
  if (S.paymentSaved) return `<h1>Payment details received</h1><p class="read">Thank you. They are kept apart from your answers and deleted once you are paid.</p>${go()}`;
  const field = (x) => { const id = 'pf-' + x.id, v = esc(payDraft[x.id] || ''), req = x.required ? 'aria-required="true"' : '';
    const ctl = x.kind === 'choice' ? `<select class="field" id="${id}" name="${x.id}" ${req}><option value="">Choose</option>${x.options.map((o) => `<option ${payDraft[x.id] === o ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`
      : `<input class="field" id="${id}" name="${x.id}" value="${v}" autocomplete="off" ${req} ${x.kind === 'digits' ? 'inputmode="numeric"' : x.kind === 'email' ? 'type="email"' : 'type="text"'} ${x.max ? `maxlength="${x.max + 4}"` : ''} ${ui.payField === x.id ? 'aria-invalid="true"' : ''}>`;
    return `<label class="stack gap8" for="${id}"><span class="small">${esc(x.label)}</span>${ctl}</label>`; };
  return `<h1>Where to send your payment</h1><p class="read">${esc(T.payment.intro)}</p><form class="card stack" id="payform" onsubmit="return false">${PAYMENT_FIELDS.map(field).join('')}</form>${warn()}<div class="actions"><span class="small mute">Sent to a separate store, not with your answers.</span><button class="btn main" data-do="paydetails">Send payment details</button></div>`;
}
actions.paydetails = async () => {
  if (ui.net) return; payDraft = Object.fromEntries($$('#payform [name]').map((el) => [el.name, el.value]));
  const c = checkPayment(payDraft); ui.payField = c.field || null;
  if (c.error) { fail(c.error); $('#pf-' + c.field)?.focus(); return; }
  ui.net = true; const r = await ask('/api/payment', { fields: c.fields }); ui.net = false;
  if (!r.ok) { ui.payField = r.field || null; return fail(r.error === 'offline' || !r.error ? NET : r.error); }
  payDraft = {}; S.paymentSaved = true; ui.msg = ''; log('payment details sent', 'to the separate store'); save(); render();
};
// Risk item (10 Dec): 0 to 10 or prefer not to say (11), optional. risk_ms: from the page opening to the first answer.
function riskHTML() {
  const R = T.riskItem; ui.riskT0 ||= Date.now();
  const opt = (v, l) => `<label class="opt"><input type="radio" name="risk" value="${v}" data-change="riskpick" ${S.answers.risk === v ? 'checked' : ''}><span>${l}</span></label>`;
  return `<section class="card stack gap24 profile"><h2>${esc(R.title)}</h2>${item('risk', esc(R.q), `<p class="small mute">${esc(R.help)}</p><div class="opts row riskrow">${Array.from({ length: 11 }, (_, i) => opt(i, i)).join('')}</div><div class="row between small mute riskends"><span>${esc(R.low)}</span><span>${esc(R.high)}</span></div><div class="opts row">${opt(11, esc(R.pnts))}</div>`)}</section>`;
}
actions.riskpick = (v) => { if (S.riskMs == null) { S.riskMs = Date.now() - (ui.riskT0 || Date.now()); } S.answers.risk = +v; log('risk item', v === '11' ? 'prefer not to say' : 'answered'); save(); };
// Your decisions (10 Dec): their own paid choices in counts, their ranking beside them, and the display they preferred.
// Never the arm, never other people, never what the study tests (that is emailed once collection closes).
function resultsHTML() {
  const R = T.results, D = decisionSummary(DESIGN, S.plan, S.choices), order = revealedOrder(D), rk = S.answers.rank || [];
  const NM = { tr: T.ranking.items.tr, value: 'The five value criteria', cost: 'Lower cost' };
  const row = (k) => { const x = D[k], p = share(x); return `<div class="resrow"><div>${esc(R[k])}</div><div class="resbar" aria-hidden="true"><span style="width:${p == null ? 0 : Math.round(p * 100)}%"></span></div><div class="small mute">${x.of ? esc(R.of.replace('{with}', x.with).replace('{of}', x.of)) : 'No turns where they differed'}</div></div>`; };
  const E = S.exit || {}, pf = S.answers.vizpref != null && E.order ? EX.forms[E.order[S.answers.vizpref]] || E.order[S.answers.vizpref] : null;
  return `<h1>${esc(R.title)}</h1><p class="read">${esc(R.intro)}</p><div class="card stack gap16">${['tr', 'value', 'cost'].map(row).join('')}</div>
    <div class="grid2 resside"><div class="card stack gap8"><h3>${esc(R.yourRank)}</h3><ol class="stack gap4" style="padding-left:20px">${rk.slice(0, 3).map((x) => `<li>${esc(T.ranking.items[x] || x)}</li>`).join('')}</ol></div><div class="card stack gap8"><h3>${esc(R.yourChoices)}</h3>${order.length ? `<ol class="stack gap4" style="padding-left:20px">${order.map((k) => `<li>${esc(NM[k])}</li>`).join('')}</ol>` : '<p class="small mute">Not enough turns to show.</p>'}</div></div>
    <p class="small mute">${esc(R.note)}</p>${pf ? `<p><b>${esc(R.display)}:</b> ${esc(pf)}</p>` : ''}${go()}`;
}
actions.launchopt = async (on) => { S.launchOptin = Boolean(on); log('launch invitation', on ? 'yes' : 'no'); save(); if (!live) return; const r = await ask('/api/me/optin', { on: Boolean(on) }); const m = $('#optmsg'); if (m) m.textContent = r.ok ? T.closing.launchSaved : 'Not saved. Please try again.'; };
actions.next = () => {
  if (voiceBlocks()) return;
  const step = steps()[S.at], [k, b] = step.split(':'); const a = readForm(); Object.assign(S.answers, a);
  for (const id of req(k)) if (S.answers[id] == null || S.answers[id] === '' || S.answers[id] === false) return fail('Please answer every question to continue.');
  // Ranked focus (9 Dec): main, second and third must differ; "None" (the last option of the second and third) may repeat. The main focus's last option is "Other".
  if (k === 'profile' && S.answers.pt_focus1 != null) { const f = ['pt_focus1', 'pt_focus2', 'pt_focus3'].map((id) => S.answers[id]).filter((v) => v != null && v < 7); if (new Set(f).size < f.length) return fail('Please choose a different focus for each, or None.'); }
  if (k === 'consent') log('consent given', 'information sheet version ' + T.infoSheetVersion);
  if (k === 'attributes' && !lean() && !S.videoOk) { S.videoOk = true; log('video seen', `${Math.round(Math.min(videoSeen(), 999))}s watched before Continue`); }   // 8 Dec (Niall): no minimum watching time; how much was watched is still logged
  if (k === 'screening') {
    const none = S.study === '2b' ? 1 : study().strata.length; log('screening', 'eligible: ' + (S.answers.adult === 0 && S.answers.role !== none));
    if (S.answers.adult !== 0 || S.answers.role === none) { S.out = 'ineligible'; save(); if (live) ask('/api/ineligible', {}); return render(); }
    const stratum = S.study === '2b' ? 'P' : study().strata[S.answers.role];
    if (live) { if (!S.plan) return claimLive(stratum); } else makePlan(stratum);
  }
  if (k === 'details' && live && !S.paymentSaved) return fail('Please send your payment details first.');
  if (k === 'pay') { S.tries.pay = (S.tries.pay || 0) + 1; log('comprehension', S.answers.p1 === 1 ? 'passed' : 'not passed'); if (S.answers.p1 !== 1) return fail(`Not quite. You always get the fixed ${rand(PAY[S.stratum].base)} for finishing. Please choose again.`); }
  if (k === 'intro' && agreeMode()) {
    const A = agreeFor(+b), L = agreementLines(study(), S.plan.arm, S.stratum, S.plan.blocks[+b].weight); A.attempts++;
    const wrong = L.filter((x) => S.answers[`ag${b}_${x.k}`] !== x.choices.indexOf(x.word)).map((x) => x.k), blank = L.filter((x) => S.answers[`ag${b}_${x.k}`] == null).length;
    A.wrong = wrong; log('agreement', `round ${+b + 1}, attempt ${A.attempts}: ${wrong.length ? 'not confirmed (' + wrong.join(', ') + ')' : 'signed'}`);
    if (wrong.length) return fail(blank === wrong.length ? 'Please answer each question before you sign.' : (wrong.length - blank > 1 ? 'Some answers don’t match your agreement. Look at those lines again: the exact amount now shows under each.' : 'One answer doesn’t match your agreement. Look at that line again: the exact amount now shows under it.'));
  }
  if (k === 'intro' && !agreeMode()) { const want = study().weights.indexOf(S.plan.blocks[+b].weight); const ok = S.answers['i' + b] === want; log('comprehension', `block ${+b + 1}, ${ok ? 'passed' : 'not passed'}`); if (!ok) return fail('Not quite. Look at the technical readiness line in the rule above and choose again.'); }
  if (k === 'vignette') { const sheet = S.instrument === 'uhirl', scores = DIMS.map((d) => `vs${b}_${d}`); if (S.answers['vd' + b] == null || !(S.answers['vc' + b] || '').trim() || (sheet && scores.some((id) => S.answers[id] == null))) return fail('Please answer every question and write your criteria to continue.');
    if (!sheet && !S.answers['vstage' + b]) { S.answers['vstage' + b] = true; log('answers saved', `instrument test, case ${+b + 1}: decision and criteria`); save(); scrollTo(0, 0); return render(); }
    if (scores.some((id) => S.answers[id] == null)) return fail('Please score all five areas to continue.'); log('answers saved', `instrument test, case ${+b + 1}`); }
  if (k === 'check') { if (S.answers['m' + b] == null || (study().arms.length > 1 && S.answers['n' + b] == null)) return fail('Please answer every question to continue.'); log('manipulation check', `block ${+b + 1}, answered`); }
  if (k === 'exitcase') { const x = exitCase(+b); if (x) { const a = x.a; if (a.weakest == null || !a.base || x.sc.some((id) => !a.sc?.[id])) return fail(EX.finishCase); log('exit case answered', `${x.pk.slot}: ${a.base}, ${x.sc.map((id) => a.sc[id]).join(', ')}`); } }
  if (k === 'exitpass' && exitData().picks.passed) { const sel = [...EXIT_CRITERIA, 'nothing'].filter((c, i) => S.answers[`exitpass.${i}`]); if (!sel.length) return fail(EX.passedNeed); S.exit.passedAns = sel; log('exit passed over', sel.join(', ')); }
  if (k === 'exitpref') { if (S.answers.vizpref == null || !(S.answers.vizwhy || '').trim()) return fail(EX.prefNeed); log('visual preference', `${prefShown()[S.answers.vizpref]}: ${S.answers.vizwhy.trim().slice(0, 80)}`); }
  if (k === 'rank') { const want = RANK_ITEMS(), r = S.answers.rank || []; if (r.length !== want.length || !want.every((x) => r.includes(x))) return fail(T.ranking.incomplete); log('ranking', r.join(', ')); }
  if (['criteria', 'regime', 'knowledge', 'recovery', 'uhirl', 'profile'].includes(k)) log('answers saved', NAMES[k]);
  advance();
};
const NM = (v) => (v ? 'B' : 'A');
// The ranking's starting order: shuffled for each person, drawn once and logged.
// ---- Exit module (6 Dec): unpaid, no feedback, after the recovery task ----
const EX = T.exit, BASE = ['forward', 'hold', 'stop'], SCD = ['continue', 'hold', 'stop'];
// The picks come from the stored choices and the on-screen scores only; the server works them out the same way and keeps its own.
function exitData() { S.exit ||= {}; S.exit.picks = pickCases(DESIGN, S.study, S.choices); S.exit.ans ||= {}; return S.exit; }
const exitPlanFor = () => S.plan.exit || exitPlan(SEED, study(), S.plan.pair ?? Math.floor(S.plan.index / yokeSize(study())));
function exitCase(k) { const E = exitData(), pk = E.picks.cases[k]; if (!pk) return null; const P = exitPlanFor(); return { pk, p: DESIGN.profiles[pk.id], form: P.forms[k], sc: P.scenarios[k], a: (E.ans[pk.slot] ||= {}) }; }
function prefShown() { const E = exitData(); if (!E.order) { E.order = prefOrder(S.plan.code); log('visual forms order shown', E.order.join(', ')); } return E.order; }
const exBtns = (act, arg, opts, on, done = false) => `<div class="exopts">${opts.map((o, i) => `<button type="button" class="btn" data-do="${act}" data-arg="${arg(i)}" aria-pressed="${on === i}" ${done ? 'disabled' : ''}>${esc(o)}</button>`).join('')}</div>`;
const exQ = (id, label, body, extra = '') => `<fieldset class="exq stack gap8" id="${id}"><legend><h3>${label}</h3></legend>${extra}${body}</fieldset>`;
function exitCaseHTML(k) {
  const x = exitCase(k), n = caseCount(S.study);
  if (!x) return `<h1>${esc(EX.caseOf.replace('{n}', k + 1).replace('{of}', n))}</h1><p class="read mute">Nothing to show here.</p>${go()}`;
  const { p, form, sc, a } = x;
  if (a.weakest == null && !ui.exT0) ui.exT0 = Date.now();
  let h = `<h1>${esc(EX.caseOf.replace('{n}', k + 1).replace('{of}', n))}</h1><p class="small mute">${esc(EX.notPay)} ${esc(EX.youAdvanced)}</p>${caseCard(p, form, S.radarOrder || DIMS)}`;
  h += exQ('exq-weak', esc(EX.weakest), exBtns('exweak', (i) => DIMS[i], DIMS.map((d) => ATTR[d].name), DIMS.indexOf(a.weakest), a.weakest != null));
  if (a.weakest != null) h += exQ('exq-base', esc(EX.baseline), exBtns('exdec', (i) => `base|${i}`, EX.baselineOpts, BASE.indexOf(a.base)));
  sc.forEach((id, i) => { const shown = a.base && (i === 0 || a.sc?.[sc[i - 1]]); if (shown) h += exQ(`exq-s${i}`, `${esc(EX.scenarioLead)}`, exBtns('exdec', (j) => `${id}|${j}`, EX.scenarioOpts, SCD.indexOf(a.sc?.[id])), `<p class="read exscen">${esc(SCENARIO[id].text)}</p><p><b>${esc(EX.scenarioQ)}</b></p>`); });
  return h + warn() + go();
}
function exitPassHTML() {
  const pk = exitData().picks.passed; if (!pk) return `<h1>${esc(EX.passedTitle)}</h1><p class="read mute">Nothing to show here.</p>${go()}`;
  const opts = [...EXIT_CRITERIA.map((c) => ATTR[c].name), EX.nothing];
  return `<h1>${esc(EX.passedTitle)}</h1><p class="small mute">${esc(EX.notPay)}</p>${caseCard(DESIGN.profiles[pk.id], 'bars', S.radarOrder || DIMS)}
  ${item('exitpass', esc(EX.passedQ), `<p class="small mute">${esc(EX.passedHelp)}</p><div class="opts">${opts.map((o, i) => `<label class="opt"><input type="checkbox" name="exitpass.${i}" ${S.answers[`exitpass.${i}`] ? 'checked' : ''}><span>${esc(o)}</span></label>`).join('')}</div>`)}${warn()}${go()}`;
}
function exitPrefHTML() {
  const pk = exitData().picks.cases[0], order = prefShown(); if (!pk) return `<h1>${esc(EX.prefTitle)}</h1>${go()}`;
  const p = DESIGN.profiles[pk.id];
  return `<h1>${esc(EX.prefTitle)}</h1><p class="small mute">${esc(EX.notPay)}</p><p class="read">${esc(EX.prefLead)}</p>
  <fieldset class="exq stack gap8"><legend><h3>${esc(EX.prefQ)}</h3></legend><div class="expref">${order.map((f, i) => `<label class="card"><span class="row gap8"><input type="radio" name="vizpref" value="${i}" ${S.answers.vizpref === i ? 'checked' : ''}><b>${esc(EX.option.replace('{n}', i + 1))}</b></span>${drawForm(f, p, S.radarOrder || DIMS)}</label>`).join('')}</div></fieldset>
  ${item('vizwhy', esc(EX.why), line('vizwhy'))}${warn()}${go()}`;
}
const exFocus = (id) => requestAnimationFrame(() => $(`#${id} button:not([disabled])`)?.focus());
actions.exweak = (d) => { const k = +steps()[S.at].split(':')[1], x = exitCase(k); if (!x || x.a.weakest != null) return; x.a.weakest = d; x.a.ms = Date.now() - (ui.exT0 || Date.now()); log('exit reading', `${x.pk.slot}: ${d}, ${x.a.ms} ms`); save(); render(false); exFocus('exq-base'); };
actions.exdec = (arg) => { const k = +steps()[S.at].split(':')[1], x = exitCase(k), [key, i] = arg.split('|'); if (!x) return; if (key === 'base') x.a.base = BASE[+i]; else (x.a.sc ||= {})[key] = SCD[+i]; log('exit decision', `${x.pk.slot} ${key === 'base' ? 'baseline' : key}: ${key === 'base' ? BASE[+i] : SCD[+i]}`); save(); render(false);
  const next = key === 'base' ? 'exq-s0' : x.sc.indexOf(key) === 0 ? 'exq-s1' : ''; if (next && $('#' + next)) exFocus(next); else requestAnimationFrame(() => $('[data-do=next]')?.focus()); };
function rankShown() { if (!S.rankShown) { S.rankShown = makeRng((S.plan?.code || 'x') + '|rank').shuffle(RANK_ITEMS()); log('ranking order shown', S.rankShown.join(', ')); save(); } return S.rankShown; }
const rankDraw = (sel) => { ui.msg = ''; save(); render(false); ($(sel) || $('[data-do=rankadd]') || $('[data-do=next]'))?.focus(); };
actions.rankadd = (x) => { const r = (S.answers.rank ||= []); if (!r.includes(x)) r.push(x); log('ranked', `${r.length}: ${x}`); rankDraw('[data-do=rankadd]'); };
actions.rankmove = (arg) => { const [x, d] = arg.split('|'), r = S.answers.rank || [], i = r.indexOf(x), j = i + +d; if (i < 0 || j < 0 || j >= r.length) return; [r[i], r[j]] = [r[j], r[i]]; log('ranking moved', `${x} to ${j + 1}`); rankDraw(`[data-do=rankmove][data-arg="${x}|${d}"]:not([disabled])`); };
actions.rankout = (x) => { const r = S.answers.rank || []; S.answers.rank = r.filter((y) => y !== x); log('ranking took out', x); rankDraw(`[data-do=rankadd][data-arg="${x}"]`); };
function paintTask(focusSel) { const c = current(), el = $('#task'); if (!c || !el) return; const tmp = document.createElement('div'); tmp.innerHTML = taskHTML({ ...boardOpts(), foot: ui.phase === 'reflect' ? 'reflectdone' : '' }); const nb = $('.board', tmp), ob = $('.board', el); ob.style.cssText = nb.style.cssText; ob.innerHTML = nb.innerHTML; ob.classList.add('still'); $('#task-radar').innerHTML = $('#task-radar', tmp).innerHTML; el.closest('.scroll').classList.remove('deal'); if (focusSel) $(focusSel)?.focus({ preventScroll: true }); }
actions.pick = (v) => { if (ui.locked || ui.phase === 'reflect') return; ui.pick = +v; log('selected', `Profile ${NM(ui.pick)}`); $$('.head').forEach((p) => p.classList.toggle('on', +p.dataset.col === ui.pick)); const c = $('#confirm'); if (c) c.disabled = false; };
actions.prefer = (arg) => { if (!toolsOn() || ui.locked || !current()) return; const [s, k] = arg.split('|'); delete (ui.auto ||= {})[k]; if (ui.picks[k] === +s) { delete ui.picks[k]; log('preference cleared', ATTR[k].name); } else { ui.picks[k] = +s; log('preferred', `Profile ${NM(+s)} on ${ATTR[k].name}`); } paintTask(`[data-do=prefer][data-arg="${arg}"]`); };
actions.rate = (arg) => { if (!toolsOn() || ui.locked || !current()) return; const [s, d, v] = arg.split('|'), key = s + '|' + d; if (ui.rates[key] === +v) { delete ui.rates[key]; log('rating cleared', `Profile ${NM(+s)} on ${ATTR[d].name}`); } else { ui.rates[key] = +v; log('rated', `Profile ${NM(+s)} on ${ATTR[d].name}: ${v}`); } autoTick(d); paintTask(`[data-do=rate][data-arg="${arg}"]`); };
// Niall, 9 Dec: once both technologies have a score on a row, the tick goes to the higher one by itself (equal scores: no tick).
// A tick the person sets by hand is theirs and is never moved; ticks set this way are kept apart in autoPicks.
function autoTick(d) { const A = ui.auto ||= {}; if (ui.picks[d] != null && !A[d]) return; const x = ui.rates['0|' + d], y = ui.rates['1|' + d];
  if (x != null && y != null && x !== y) { const w = x > y ? 0 : 1; if (ui.picks[d] !== w) log('preferred, set from scores', `Profile ${NM(w)} on ${ATTR[d].name}`); ui.picks[d] = w; A[d] = true; } else if (A[d]) { delete ui.picks[d]; delete A[d]; } }
// The first time the 1 to 10 scores appear (Niall, 9 Dec): a short note on how to score. Shown once; Got it closes it.
function rateHintHTML(c) { if (ui.phase !== 'reflect' || !toolsOn() || c.presentation !== 'narrative' || S.rateHintSeen) return '';
  return `<aside class="ratehint" role="note"><div><b>Scoring for the first time</b><p>Give each technology a score from 1 (very weak) to 10 (very strong) on each area, using only the evidence on this card, not what you know from elsewhere. Tap Read to see the evidence again. When both have a score, the tick goes to the higher one; you can change it. All of this is optional and not paid.</p></div><button type="button" class="btn" data-do="ratehint">Got it</button></aside>`; }
actions.ratehint = () => { S.rateHintSeen = true; log('scoring note closed', ''); save(); $('.ratehint')?.remove(); };
const cardTouch = (item) => { if (ui.rc) (ui.cardT ||= {})[item] = now() - ui.rc.t0; };
const nextSide = (s) => (SET.nextFor || 'advanced') === 'both' || +s === ui.pick;
actions.nexttarget = (arg) => { if (ui.phase !== 'reflect' || !current()) return; const [s, l] = arg.split('|').map(Number); if (!nextSide(s) || !detailTurn(current())) return; ui.target ||= {}; ui.target[s] = ui.target[s] === l ? undefined : l; cardTouch('target'); log(ui.target[s] == null ? 'target level cleared' : 'target level picked', `Profile ${NM(s)}: ${l}`); paintTask(`[data-do=nexttarget][data-arg="${arg}"]`); };
actions.nextgets = (arg) => { if (ui.phase !== 'reflect' || !current()) return; const [s, v] = arg.split('|'); if (!nextSide(+s) || !detailTurn(current())) return; ui.gets ||= {}; ui.gets[s] = ui.gets[s] === v ? undefined : v; cardTouch('gets'); log(ui.gets[s] == null ? 'gets there cleared' : 'gets there picked', `Profile ${NM(+s)}: ${v}`); paintTask(`[data-do=nextgets][data-arg="${arg}"]`); };
actions.nextpick = (arg) => { if (ui.phase !== 'reflect' || !current()) return; if (!nextSide(arg.split('|')[0])) return; cardTouch('steps'); const [s, k] = arg.split('|'), L = (ui.next[s] ||= []), i = L.indexOf(k); if (i < 0 && L.length >= NEXT_MAX) return; if (i >= 0) L.splice(i, 1); else L.push(k); log(i >= 0 ? 'next step cleared' : 'next step picked', `Profile ${NM(+s)}: ${nextStep(DESIGN.profiles[current().ids[+s]], k)}`); paintTask(`[data-do=nextpick][data-arg="${arg}"]`); };
const pname = (k) => (k === 'next' ? 'Next phase' : ATTR[k].name);
actions.panel = (k) => { if (ui.locked || !current()) return; const was = ui.open, aft = ui.phase === 'reflect' ? ' after lock-in' : ''; if (was) log('panel closed' + aft, pname(was)); ui.open = was === k ? null : k; if (ui.open) { if (KEYS.includes(k) && !ui.seen.includes(k)) ui.seen.push(k); log('panel opened' + aft, pname(k)); } paintTask(ui.open && KEYS.includes(k) ? '.shut' : `.cell.a [data-arg="${k}"]`); };
function taskDwell() { let i = S.events.length - 1; while (i >= 0 && S.events[i].type !== 'task shown') i--; const ev = S.events.slice(i + 1).filter((e) => e.detail !== 'Next phase').map((e) => ({ t: e.t, key: e.detail, type: { 'panel opened': 'open', 'panel closed': 'close', 'left the tab': 'blur', 'back on the tab': 'focus' }[e.type] })).filter((e) => e.type); return dwell(ev, now()); }
actions.confirm = async () => {
  if (ui.pick == null || ui.locked || ui.phase === 'reflect') return; const c = current(); const rt = now() - ui.t0; const dw = taskDwell(), side = ui.pick, run = ++ui.busy; let before = null, after = null;
  if (c.practice) { log('practice choice', 'not stored'); if (agreeMode()) { const P = (S.practiceShelf ||= []); if (P.length < 2) P.push(DESIGN.profiles[c.ids[side]].category); after = { index: Math.min(P.length, 2) - 1, kind: P[Math.min(P.length, 2) - 1] }; } } else {
    if (S.choices.some((x) => x.b === c.b && x.t === c.t)) return advance();
    before = agreeMode() ? null : shownBank();
    S.choices.push({ b: c.b, t: c.t, weight: c.weight, presentation: c.presentation, check: c.check, row: c.row, ids: c.ids, profileId: c.ids[side], rt, dwell: dw, picks: { ...ui.picks }, rates: { ...ui.rates }, atLock: { picks: { ...ui.picks }, rates: { ...ui.rates } }, kindRead: [...ui.kinds], next: { 0: [], 1: [] }, detailShown: reflectTurn(c) && detailTurn(c) ? 1 : 0, reflected: false, ratingShown: reflectTurn(c) && rateTurnFor(c) ? 1 : 0 });
    if (agreeMode()) { const ch = S.choices.at(-1); ch.shelfBefore = kindsIn(c.b, c.t); after = { index: ch.shelfBefore.length, kind: DESIGN.profiles[ch.profileId].category }; } else after = shownBank(); const secs = Object.values(dw).reduce((a, b) => a + b, 0) / 1000;
    log('choice', `Profile ${NM(side)} after ${(rt / 1000).toFixed(1)}s${c.presentation === 'narrative' ? `, ${secs.toFixed(1)}s reading evidence` : ''}`);
  }
  // the choice is stored and the place moved on before any animation, so closing the page now loses nothing
  ui.locked = true; const step = steps()[S.at]; S.at = Math.min(S.at + 1, steps().length - 1); save(); $('#confirm').disabled = true;
  await lockIn(side, before, after, bmode());
  if (run !== ui.busy) return; ui.locked = false; if (location.hash !== '#study') return clean();
  // Next phase opens by itself once a profile is advanced (Niall, 6 Dec): same on every turn, still optional.
  if (reflectTurn(c)) { ui.phase = 'reflect'; ui.rc = { step, t0: now() }; ui.open = 'next'; log('panel opened after lock-in', 'Next phase (opens by itself)'); return render(); }
  S.at--; advance();
};
// The reflect card is saved onto the choice it belongs to. The choice itself was stored at Lock in and cannot change.
const clip = (o) => Object.fromEntries(Object.entries(o || {}).filter(([, v]) => v != null));
actions.reflectdone = () => {
  if (ui.phase !== 'reflect' || !ui.rc) return; const [k, b, t] = ui.rc.step.split(':'), ms = now() - ui.rc.t0; if ($('.ratehint')) S.rateHintSeen = true;
  const nx = { 0: [...(ui.next[0] || [])], 1: [...(ui.next[1] || [])] }, counts = `${Object.keys(ui.picks).length} ticks, ${Object.keys(ui.rates).length} ratings, ${nx[0].length + nx[1].length} next steps`;
  if (k === 'task') { const ch = S.choices.find((x) => x.b === +b && x.t === +t); if (ch) Object.assign(ch, { picks: { ...ui.picks }, autoPicks: { ...(ui.auto || {}) }, rates: { ...ui.rates }, next: nx, target: clip(ui.target), gets: clip(ui.gets), cardItemMs: { ...(ui.cardT || {}) }, reflected: true, reflectMs: ms }); }
  log('reflect done', `${(ms / 1000).toFixed(1)}s, ${counts}`);
  voiceReset(); mediaReset(); ui.msg = ''; clean(); save(); scrollTo(0, 0); render();
};
// The kind of technology: a short description, opened by a click. Which side was read is saved with the choice.
actions.kind = (s, el) => { showTip(el, el.dataset.tip); const c = current(); if (!S || location.hash !== '#study' || !c) return; const k = DESIGN.profiles[c.ids[+s]].category; if (!ui.kinds.includes(+s)) ui.kinds.push(+s); log('technology read', `Profile ${NM(+s)}: ${k}`); };
actions.contract = (k, el) => { showTip(el, el.dataset.tip); if (S && location.hash === '#study' && current()) log('pay rule read', { tr: 'Technical readiness', cost: 'Cost', hsv: 'Expert panel score' }[k] || k); };
actions.info = (key, el) => { showTip(el, el.dataset.tip); if (S && location.hash === '#study' && current()) log('description read', pname(key)); };
actions.withdraw = () => { keep(); mediaReset(); ui.withdraw = true; render(false); $('[data-do=stay]')?.focus(); $('[data-do=stay]')?.scrollIntoView({ block: 'center' }); };
actions.stay = () => { keep(); mediaReset(); ui.withdraw = false; render(false); };
actions.leave = () => { voiceReset(); mediaReset(); log('withdrew'); S.out = 'withdrawn'; ui.withdraw = false; save(); if (live) ask('/api/withdraw', {}); render(); };
/*<reviewer>*/
// Supervisor tours (after the 6 Dec tag; reviewer page only). The Start here page opens the study as one participant
// in one arm; ui/tour.js then draws a plain strip in place of the grey bar. Nothing here reaches the participant page.
export const REV = { bar: null, hide: null };
export function tourInfo() { return S ? { S, steps: steps(), name: stepName, study: study(), arm: S.plan?.arm || (study().arms.length < 2 ? study().arms[0] : S.force) } : null; }
export function startTour(t) { voiceReset(); mediaReset(); S = fresh({ study: t.study, force: t.arm || 'random', rule: SET.payRule || 'full' }); if (t.group) S.answers.role = STUDIES[t.study].strata.indexOf(t.group); clean(); ui.msg = ''; ui.drawer = false; log('supervisor tour started', `${t.study}, ${t.arm || 'one arm'}, group ${t.group || STUDIES[t.study].strata[0]}`); save(); }
actions.restart = () => { voiceReset(); mediaReset(); S = fresh({ voiceOn: S.voiceOn, bank: S.bank, study: S.study, force: S.force, rule: S.rule, vforce: S.vforce, rforce: S.rforce }); clean(); ui.msg = ''; save(); scrollTo(0, 0); render(); }; /*</reviewer>*/
actions.gate = () => { ui.gateOff = true; render(); };
/*<reviewer>*/ actions.drawer = () => { keep(); mediaReset(); ui.drawer = !ui.drawer; render(false); if (ui.drawer) $('.drawer')?.scrollIntoView({ block: 'nearest' }); }; /*</reviewer>*/
actions.copyconsent = (_, el) => copyText(consent().map(([h, p]) => h + '\n' + p).join('\n\n'), el);
/*<reviewer>*/ actions.setstudy = (v) => { voiceReset(); mediaReset(); S = fresh({ voiceOn: S.voiceOn, bank: S.bank, study: v, force: S.force, rule: S.rule, vforce: S.vforce, rforce: S.rforce }); clean(); ui.msg = ''; save(); render(); };
actions.setarm = (v) => { voiceReset(); mediaReset(); keep(); S.force = v; if (S.plan) { const st = S.stratum, at = S.at; S = fresh({ study: S.study, force: v, rule: S.rule, answers: S.answers, voice: S.voice, typed: S.typed, voiceOk: S.voiceOk, voiceOn: S.voiceOn, bank: S.bank, vforce: S.vforce, rforce: S.rforce }); makePlan(st); fillTo(at); S.at = at; } save(); clean(); render(); };
actions.setbank = (v) => { S.bank = v; save(); ui.busy++; render(false); };
actions.setlook = (v) => { store.set('look', v); render(false); };
// Main or pilot changes which money features show, so the page reloads with the new setting.
actions.setphase = (v) => { store.set('phase', v); location.reload(); };
actions.setversion = (v) => { S.vforce = v; if (S.plan) { S.version = v === 'auto' ? (SET.pilot?.split && makeRng(S.plan.code + '|version').coin() ? 'lean' : 'full') : v; log('reviewer set version', S.version); } clean(); save(); render(false); };
actions.setrate = (v) => { S.rforce = v; log('reviewer set rating frequency', v === 'auto' ? `by pair (${S.plan?.ratingFreq || 'not yet assigned'})` : v); clean(); save(); render(false); };
actions.full = () => { document.body.classList.toggle('full'); render(false); }; /*</reviewer>*/
actions.unseal = () => { S.opened = true; log('sealed ratings opened'); save(); render(); burst($('#earn')); };
/*<reviewer>*/ actions.setvoice = (v) => { voiceReset(); mediaReset(); keep(); S.voiceOn = v === 'on'; save(); render(false); };
actions.setrule = (v) => { mediaReset(); S.rule = v; if (v === 'draw' && S.plan && !S.drawn) drawCell(); save(); render(false); }; /*</reviewer>*/
/*<reviewer>*/ function sampleAnswers(step) {
  const [k, b] = step.split(':'); const a = S.answers;
  if (k === 'rank' && (a.rank || []).length !== RANK_ITEMS().length) a.rank = rankShown().slice();
  if (k === 'exitcase') { const x = exitCase(+b); if (x) { x.a.weakest ??= weakestOf(x.p)[0]; x.a.ms ??= 4000; x.a.base ||= 'forward'; x.a.sc ||= {}; for (const id of x.sc) x.a.sc[id] ||= 'hold'; } }
  if (k === 'exitpass' && !EXIT_CRITERIA.concat('nothing').some((_, i) => a[`exitpass.${i}`])) { a['exitpass.0'] = true; exitData().passedAns = ['tr']; }
  if (k === 'exitpref') { prefShown(); a.vizpref ??= 0; a.vizwhy ||= 'Easiest to read at a glance.'; }
  if (k === 'consent') a.agree = true; if (k === 'screening') { a.adult = 0; a.role = S.study === '2b' ? 0 : a.role ?? 0; }
  if (k === 'criteria') { a.c1 ||= 'Whether it works, who needs it, and whether we can protect it.'; a.c2 ||= 'Patents filed and licences signed.'; a.c3 ||= 'Who needs it.'; }
  for (const id of req(k)) a[id] ??= k === 'recovery' ? 6 : k === 'uhirl' ? 4 : k === 'profile' ? 1 : 0;
  if (k === 'profile') for (const x of profileFor(S.stratum)) if (x.multi && !x.opts.some((_, j) => a[`${x.id}.${j}`])) a[`${x.id}.0`] = true;
  if (k === 'vignette') { a['vd' + b] ??= 0; a['vc' + b] ||= 'Whether it works, who would pay for it, and how long approval would take.'; for (const d of DIMS) a[`vs${b}_${d}`] ??= 5; if (S.instrument !== 'uhirl') a['vstage' + b] = true; }
  if (k === 'pay') a.p1 = 1; if (k === 'intro') { a['i' + b] = study().weights.indexOf(S.plan.blocks[+b].weight); for (const x of agreementLines(study(), S.plan.arm, S.stratum, S.plan.blocks[+b].weight)) a[`ag${b}_${x.k}`] = x.choices.indexOf(x.word); } if (k === 'check') { a['m' + b] = study().weights.indexOf(S.plan.blocks[+b].weight); a['n' + b] = S.plan.arm === 'rewarded' ? 0 : 1; }
}
function fillTo(index) {
  const L = steps(); const r = makeRng((S.plan?.code || 'x') + '|auto'); const done = new Set(S.choices.map((c) => c.b + ':' + c.t));
  for (let i = 0; i < index; i++) { const s = L[i], [k, b, t] = s.split(':'); if (k === 'intro' || k === 'check' ? S.plan : k !== 'task' && k !== 'practice') sampleAnswers(s); if (k === 'screening' && !S.plan) makePlan(S.study === '2b' ? 'P' : study().strata[S.answers.role] || study().strata[0]);
    if (k === 'task' && !done.has(b + ':' + t)) { const bl = S.plan.blocks[+b], tk = bl.tasks[+t], ids = tk.flip ? DESIGN.rows[tk.row].slice().reverse() : DESIGN.rows[tk.row]; S.choices.push({ b: +b, t: +t, weight: bl.weight, presentation: tk.presentation, check: tk.check, row: tk.row, ids, profileId: tk.check ? Math.min(...ids) : r.pick(ids), rt: null, dwell: {}, picks: {}, rates: {}, next: {}, reflected: false, auto: true }); } }
}
actions.jump = (s) => { const i = steps().indexOf(s); if (i < 0) return; voiceReset(); mediaReset(); if (i < 3 && S.plan && i < S.at) { S = fresh({ voiceOn: S.voiceOn, bank: S.bank, study: S.study, force: S.force, rule: S.rule, vforce: S.vforce, rforce: S.rforce }); } fillTo(i); if (i <= S.at) S.choices = S.choices.filter((c) => steps().indexOf(`task:${c.b}:${c.t}`) < i); S.at = i; S.out = null; S.opened = false; ui.msg = ''; clean(); if (s === 'earnings' && payRule() === 'draw' && !S.drawn) drawCell(); log('reviewer moved', stepName(s)); save(); scrollTo(0, 0); render(); };
actions.fill = () => { if (ui.phase === 'reflect') return actions.reflectdone(); if (voiceBlocks()) return; mediaReset(); const L = steps(), [k, b] = L[S.at].split(':'); if (k === 'task') { const i = L.indexOf('check:' + b); fillTo(i); S.at = i; clean(); log('reviewer filled', `block ${+b + 1}`); save(); return render(); } if (k === 'practice') return actions.pick(0), ($('input[name=task-pick]').checked = true);
  if (k === 'attributes') S.videoOk = true; Object.assign(S.answers, readForm()); const keep = { ...S.answers }; for (const key in keep) if (keep[key] === '' || keep[key] === false) delete S.answers[key]; sampleAnswers(L[S.at]); render(false); }; /*</reviewer>*/
document.addEventListener('visibilitychange', () => { if (S && $('#task') && location.hash === '#study') log(document.hidden ? 'left the tab' : 'back on the tab'); });
let wide = innerWidth >= 1100; addEventListener('resize', () => { if ((innerWidth >= 1100) !== wide) { wide = !wide; if (location.hash === '#study') render(false); } });
