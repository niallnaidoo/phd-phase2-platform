import { $, esc, rand, store, actions } from './core.js';
import { STUDIES, PAY } from '../engine/config.js';
import { REV, tourInfo, startTour, render, timing } from './study.js';

// Supervisor tours (after the 6 Dec tag). Reviewer page only: the participant page never loads this file.
// The Start here page lets a supervisor take the study as one participant in one arm. While a tour is on, a plain
// strip replaces the grey reviewer bar: where you are, what to look at on this page in this arm, and Back / Skip.

const GROUP = { A: 'Technology transfer professional', B: 'Manager on a performance contract', C: 'MBA or postgraduate student', P: 'Practitioner' };
const ARM = { rewarded: 'rewarded arm', unrewarded: 'unrewarded arm' };
const WEIGHT_WORD = { 0: 'nothing', 45: 'some', 90: 'a lot' };
export const TOURS = [
  { id: '2a-rewarded', study: '2a', arm: 'rewarded', title: 'Study 2a, rewarded arm', line: 'Paid for readiness and cost, and also for the expert panel’s score of each technology, which stays locked until the end.' },
  { id: '2a-unrewarded', study: '2a', arm: 'unrewarded', title: 'Study 2a, unrewarded arm', line: 'Paid for readiness and cost only. Every screen is otherwise the same as the rewarded arm.' },
  { id: '2b', study: '2b', arm: null, title: 'Study 2b, practitioners', line: 'One arm, unrewarded. Fewer choices, then questions on the score sheet.' },
];
// Styles for the strip and the Start here page. Kept here, not in app.css, so the participant page is unchanged.
const CSS = `.tour{background:#E6F5FC;border-bottom:2px solid var(--accent);font-size:var(--s)}
.tour .wrap{display:flex;flex-direction:column;gap:6px;padding-block:8px}
.tour-k{color:var(--ink-2)}.tour-n{color:var(--ink-2);margin-left:6px}
.tour-row{display:flex;flex-wrap:wrap;gap:4px 16px;align-items:center;justify-content:space-between}
.tour-where{font-size:var(--b)}
.tour-btns{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.tour .btn.sm{background:#fff;border-color:var(--grey);min-height:36px}
.tour .btn.sm.main{background:var(--accent);border-color:var(--accent);padding:4px 16px;min-height:36px;font-weight:700}
.tour .btn[disabled]{opacity:.45;cursor:default}
.tour-go{display:flex;gap:6px;align-items:center}.tour-go select{border:1px solid var(--grey);border-radius:6px;background:#fff;padding:4px 8px;min-height:36px}
.tour-tip{margin:0;padding:6px 12px;background:#fff;border-left:4px solid var(--accent);border-radius:6px;max-width:110ch;line-height:1.5}
.tour-foot{display:flex;flex-wrap:wrap;gap:2px 16px}.tour-foot .link{padding:0}
.tourcards{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:20px}
.tourcard{display:flex;flex-direction:column}.tourcard h3{font-size:var(--h);margin:0}.tourcard .btn{margin-top:auto;align-self:flex-start}
.grp{border:0;padding:0;margin:0;display:flex;flex-direction:column;gap:6px}.grp legend{font-weight:700;margin-bottom:6px;padding:0}
.grp label{display:flex;gap:8px;align-items:center;cursor:pointer}
.steps3{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:16px;padding:0;margin:0;list-style:none;counter-reset:s}
.steps3 li{counter-increment:s;background:var(--wash);border-radius:12px;padding:18px 18px 18px 58px;position:relative;line-height:1.5}
.steps3 li::before{content:counter(s);position:absolute;left:18px;top:16px;width:28px;height:28px;border-radius:50%;background:#000;color:#fff;display:grid;place-items:center;font-weight:700}
table.cmp{border-collapse:collapse;width:100%;min-width:760px}table.cmp th,table.cmp td{text-align:left;vertical-align:top;padding:10px 12px;border-bottom:1px solid var(--rule)}
table.cmp thead th{background:var(--wash)}table.cmp tbody th{width:22%;font-weight:700}`;
if (!document.getElementById('tour-css')) { const el = document.createElement('style'); el.id = 'tour-css'; el.textContent = CSS; document.head.append(el); }
const tourOn = () => !!store.get('tour');
const tipsOn = () => store.get('tourTips') !== false;
const expert = () => store.get('tourExpert') === true;

// Which part of the session a page belongs to, for the strip and the "Go to a part" list.
function partOf(step, L) {
  const [k, b] = step.split(':');
  if (k === 'practice') return 'Practice';
  if (k === 'pay') return 'How you are paid';
  if (['intro', 'task', 'check', 'break'].includes(k)) return `Round ${+b + 1}`;
  if (k === 'earnings') return 'Performance review';
  if (k === 'details' || k === 'debrief') return 'The end';
  return L.indexOf(step) < L.indexOf('pay') ? 'Before the choices' : 'After the choices';
}
function pageName(step, name) {
  const [k, b, t] = step.split(':'), n = +b + 1;
  return { intro: 'The agreement', task: `Choice ${+t + 1}`, check: 'Check question', break: 'End of round', earnings: '' }[k] ?? name(step);
}

// What to look at on each page, in plain words, for this arm. Short on purpose.
function note(step, I) {
  const [k, b, t] = step.split(':'), S = I.S, rew = I.arm === 'rewarded', two = I.study.id === '2b';
  const bl = S.plan?.blocks?.[+b], c = bl?.tasks?.[+t];
  const N = {
    welcome: 'The first page every participant sees, opened from their own invitation link.',
    consent: 'The information sheet and consent. The ethics reference and contact details are still placeholders.',
    screening: 'Who may take part. We have already ticked the group for this tour; answer “Yes” to the first question. “None of these” or “No” ends the study politely.',
    criteria: 'Before any technology is shown, participants say in their own words what makes one worth taking forward. They can type or speak.',
    regime: 'How the participant’s own work is measured. Used later to explain differences between people.',
    knowledge: 'Three short knowledge questions. They do not affect pay.',
    role: 'Sets the scene: the participant plays a technology transfer manager who can take only one of two technologies forward.',
    attributes: 'Explains the rows of each technology’s profile, with a short narrated video. Press play to see it.',
    practice: 'Two unpaid practice choices: one with scores, one with evidence to read. Try pressing a row name or the small “i”.',
    pay: `How pay works, in plain words: a fixed amount for finishing plus a bonus that depends on the choices. ${two ? '' : 'Students are paid at half the rate. '}Earnings are shown only once, at the end.`,
    intro: `Each round starts with an agreement. ${two ? 'It has two lines: readiness and the cost of what is advanced.' : rew ? 'In this rewarded arm it has three lines: readiness, the cost of what is advanced and the expert panel score, which stays locked until the end.' : 'In this unrewarded arm it has two lines: readiness and the cost of what is advanced. There is no expert panel line; that is the only difference from the rewarded arm.'} In this round readiness pays <b>${WEIGHT_WORD[bl?.weight] ?? ''}</b>. They answer one short question on each line to show they have it right, then sign.`,
    task: `Pick one technology and press Lock in. ${c?.presentation === 'narrative' ? 'This choice shows evidence as text; press a row to open it.' : S.plan?.vizForm === 'bars' ? 'This choice shows scores as numbers with bars (half the pilot sees bars, not a radar).' : 'This choice shows scores and a radar.'} An optional, unpaid card on next steps follows. After two or three choices, press “Skip the rest of this round”.`,
    check: `This checks whether the person noticed what the round paid for (the manipulation check). It is answered from memory, with nothing on screen to copy, it is not marked, and it does not change pay. ${rew ? 'In this rewarded arm the right answer to the panel question is Yes.' : two ? '' : 'In this unrewarded arm the right answer to the panel question is No.'}`,
    break: 'The end of the round: the technologies taken forward. No earnings or scores are shown between rounds.',
    recovery: 'Participants score three short pieces of evidence from 1 to 10. This checks that the text and the scores carry the same information.',
    rank: 'Participants put the criteria in order of importance. This is compared later with what their choices showed.',
    exit: 'An unpaid look back at technologies the participant took forward, and what they would do if one area weakened.',
    exitcase: 'One technology the participant took forward, drawn in one of three ways. They say whether they would take it forward, hold it or stop it.',
    exitpass: 'A question about technologies that were not taken forward.',
    exitpref: 'The same technology drawn three ways; the participant says which is easiest to read.',
    uhirl: 'Practitioners rate the score sheet itself: easy to understand, covers what matters, quick enough for work.',
    profile: 'Short questions with answer bands about the participant and their office. No names are asked.',
    earnings: rew ? 'The performance review: what each term earned, then the expert panel report, which is opened last, then the total. This is the only place money appears.' : 'The performance review: what each term earned, then the total. There is no expert panel report in this arm. This is the only place money appears.',
    earnings_skip: ' Choices you skipped were filled in at random, so the amounts and bands here are not meaningful.',
    details: 'Payment details. In the real study these go to a separate, protected store, seen only by the research assistant, and are deleted after payment.',
    debrief: 'The last page. You can start again, or go back to choose another participant.',
  };
  return (N[k] || '') + (k === 'earnings' && S.choices?.some((c) => c.auto) ? N.earnings_skip : '');
}

function strip(step) {
  if (!tourOn()) return '';
  const I = tourInfo(); if (!I) return '';
  const L = I.steps, at = Math.min(I.S.at, L.length - 1), [k] = step.split(':');
  const who = I.S.stratum || STUDIES[I.study.id].strata[I.S.answers.role] || STUDIES[I.study.id].strata[0];
  const parts = []; for (const s of L) { const p = partOf(s, L); if (!parts.some((x) => x[0] === p)) parts.push([p, s]); }
  const here = partOf(L[at], L), tip = note(step, I);
  const pg = pageName(step, I.name);
  return `<div class="tour" role="region" aria-label="Tour guide, not part of the study"><div class="wrap">
  <div class="tour-row"><div><span class="tour-k">Taking part as</span> <b>${esc(GROUP[who] || who)}</b> &middot; Study ${I.study.id}${I.study.arms.length > 1 ? ` &middot; ${ARM[I.arm] || 'arm chosen at screening'}` : ''}</div>
   <div class="tour-foot"><button class="link" data-do="tourtips">${tipsOn() ? 'Hide notes' : 'Show notes'}</button><button class="link" data-do="tourrestart">Start again</button><button class="link" data-do="tourleave">Other participants</button><button class="link" data-do="tourexpert">${expert() ? 'Hide researcher controls' : 'Researcher controls'}</button></div></div>
  <div class="tour-row">
   <div class="tour-where"><b>${esc(here)}</b>${pg && pg !== here ? ` &rsaquo; ${esc(pg)}` : ''} <span class="tour-n">page ${at + 1} of ${L.length}</span></div>
   <div class="tour-btns">
    <button class="btn sm" data-do="tourback" ${at === 0 ? 'disabled' : ''}>&larr; Back</button>
    <button class="btn sm main" data-do="tourskip" ${at >= L.length - 1 ? 'disabled' : ''}>Skip this page &rarr;</button>
    ${k === 'task' ? '<button class="btn sm main" data-do="tourround">Skip the rest of this round</button>' : ''}
    <label class="tour-go">Go to <select data-do="tourpart" aria-label="Go to a part of the session">${parts.map(([p, s]) => `<option value="${s}" ${p === here ? 'selected' : ''}>${esc(p)}</option>`).join('')}</select></label>
   </div>
  </div>
  ${tip && tipsOn() ? `<p class="tour-tip"><b>What to look at:</b> ${tip}</p>` : ''}
 </div></div>`;
}
REV.bar = strip;
REV.hide = () => tourOn() && !expert();

const again = () => { render(); scrollTo(0, 0); };
const jump = (s) => s && actions.jump(s);
actions.tourskip = () => { const I = tourInfo(); jump(I.steps[I.S.at + 1]); };
actions.tourback = () => { const I = tourInfo(); jump(I.steps[I.S.at - 1]); };
actions.tourround = () => { const I = tourInfo(), [, b] = I.steps[I.S.at].split(':'); jump(`check:${b}`); };
actions.tourpart = (s) => jump(s);
actions.tourtips = () => { store.set('tourTips', !tipsOn()); render(false); };
actions.tourexpert = () => { store.set('tourExpert', !expert()); render(false); };
actions.tourrestart = () => { const t = store.get('tour'); if (t) { startTour(t); again(); } };
actions.tourleave = () => { store.del('tour'); location.hash = '#start'; };
actions.tourstart = (id) => {
  const T = TOURS.find((x) => x.id === id); if (!T) return;
  const g = document.querySelector(`input[name="grp-${id}"]:checked`)?.value || STUDIES[T.study].strata[0];
  const t = { study: T.study, arm: T.arm, group: g }; store.set('tour', t); store.set('tourExpert', false); startTour(t);
  if (location.hash === '#study') again(); else location.hash = '#study';
};

// The Start here page.
export function renderStart() {
  const A = STUDIES['2a'], B = STUDIES['2b'], T = timing(), mins = (sid) => Math.round(5 * Math.round((T.est(sid, 1).min + T.est(sid, 1, 'quarter').min) / 10)) ;
  const paid = (st) => st.weights.length * st.perCell * 2, per = (st) => st.perCell * 2;
  const pay = (g) => `${rand(PAY[g].base)} fixed plus about ${rand(PAY[g].perf)} bonus`;
  const groups = (T0) => (T0.study === '2b' ? '' : `<fieldset class="grp"><legend>Take part as</legend>${A.strata.map((g, i) => `<label><input type="radio" name="grp-${T0.id}" value="${g}" ${i ? '' : 'checked'}> ${esc(GROUP[g])}</label>`).join('')}</fieldset>`);
  const card = (T0) => `<section class="card tourcard stack gap12"><h3>${esc(T0.title)}</h3><p>${esc(T0.line)}</p>${groups(T0)}<p class="small mute">${paid(STUDIES[T0.study])} paid choices. About ${mins(T0.study)} minutes in full, or about 10 minutes if you skip ahead.</p><button class="btn main" data-do="tourstart" data-arg="${T0.id}">Start as this participant</button></section>`;
  const row = (h, a, b, c) => `<tr><th scope="row">${h}</th><td>${a}</td><td>${b}</td><td>${c}</td></tr>`;
  $('#app').innerHTML = `<main class="wrap page stack gap40">
  <div class="brand stack"><h1>See the study as a participant would</h1><p>This page lets you go through Studies 2a and 2b exactly as participants will, in each version (arm) of the study. Everything here is made up, and nothing you type leaves this computer.</p></div>
  <section class="stack gap12"><h2>How it works</h2><ol class="steps3">
   <li><b>Choose a participant below.</b> The study opens on this page.</li>
   <li><b>A blue strip at the top guides you.</b> It shows where you are, and a short note on what to look at on that page.</li>
   <li><b>Move at your own pace.</b> Press <i>Skip this page</i> to move on, or <i>Back</i> to return. You cannot break anything, and <i>Start again</i> resets it.</li>
  </ol><p class="small mute">Use a laptop or desktop computer. The choice screens need a wide screen, as they will for participants.</p></section>
  <section class="stack gap12"><h2>Choose a participant</h2><div class="tourcards">${TOURS.map(card).join('')}</div></section>
  <section class="stack gap12"><h2>What changes between the arms</h2><div class="scroll"><table class="cmp"><thead><tr><th></th><th>Study 2a, rewarded</th><th>Study 2a, unrewarded</th><th>Study 2b</th></tr></thead><tbody>
   ${row('Who', 'Technology transfer professionals, managers and students', 'The same groups, split by chance', 'Practitioners, by invitation')}
   ${row('Paid choices', `${paid(A)}: ${A.weights.length} rounds of ${per(A)}`, `${paid(A)}: ${A.weights.length} rounds of ${per(A)}`, `${paid(B)}: ${B.weights.length} rounds of ${per(B)}`)}
   ${row('The agreement before each round', 'Three lines: readiness, cost of what is advanced, expert panel score (locked)', 'Two lines: readiness, cost of what is advanced', 'Two lines: readiness, cost of what is advanced')}
   ${row('While choosing', 'The same screens in every arm. No money or performance figures are shown', 'The same', 'The same')}
   ${row('Performance review at the end', 'Each term, then the expert panel report, opened last, then the total', 'Each term, then the total', 'Each term, then the total')}
   ${row('Pay (placeholders)', `${pay('A')}; students half`, `${pay('A')}; students half`, pay('P') || '')}
   ${row('Extra pages', 'Scoring three pieces of evidence', 'Scoring three pieces of evidence', 'Views on the score sheet')}
  </tbody></table></div><p class="small mute">The rounds differ in how much readiness pays (nothing, some or a lot), in random order. Within each round, half the choices show scores and half show evidence as text to read.</p></section>
  <section class="grid2"><div class="card stack gap8"><h2>Giving feedback</h2><p>Note the page name shown in the blue strip (for example “Round 2 › Choice 5”) and send your comments to Niall. A screenshot helps.</p></div>
  <div class="card stack gap8"><h2>For the research team</h2><p><a href="#home">Overview</a> shows the choice screen and the eight kinds of technology. <a href="#console">Console</a> shows what the researcher and assistant see during fieldwork, with made-up data. <a href="#checks">Checks</a> and <a href="#decisions">Decisions</a> are working pages.</p></div></section>
  </main>`;
}
