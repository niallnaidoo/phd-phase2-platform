// Wording. The evidence texts are content loaded from content/evidence.json, never code.
// Everything here is PLACEHOLDER until Phase 1 calibrates it.
import EVIDENCE from '../content/evidence.json' with { type: 'json' };
import NEXT_FILE from '../content/next-steps.json' with { type: 'json' };
import { DIMS, SET } from './config.js';
export const TR_TEXT = {
  3: 'Core idea shown to work in the laboratory',
  4: 'Whole technology tested in the laboratory',
  5: 'Tested in conditions close to real use',
  6: 'Full version demonstrated in conditions close to real use',
};
export const ATTR = {
  tr: { name: 'Technical readiness', help: 'How far the technology itself has been built and tested. A higher level means it is closer to a finished product.' },
  stakeholder: { name: 'Stakeholder engagement', help: 'How far clinicians, patients, hospital managers and funders have been asked what they would need from the technology.' },
  resource: { name: 'Resource allocation', help: 'How far the people, time and money needed to show early evidence of value are in place beside the technical work.' },
  regulatory: { name: 'Regulatory and ethical readiness', help: 'How far the route to regulatory approval is known, and how far ethical questions have been dealt with.' },
  evidence: { name: 'Evidence and economic value', help: 'How far the work on costs and benefits against current care has gone.' },
  fit: { name: 'Health-system and population fit', help: 'How well the size of the health need is known, and how far hospitals and clinics have confirmed they could adopt the technology.' },
  cost: { name: 'Cost to the next milestone', help: 'Cash your office must commit before the next milestone.' },
};
// Evidence: [dimension][score] -> two versions, each three facts. Filled from the content file.
export const LEVELS = [2, 4, 6, 8];
export const FACTS = [];
export const NARR = {};
export const EVIDENCE_INFO = { placeholder: true, source: '' };
const words = (f) => f.join(' ').trim().split(/\s+/).length;
// Checks a content file. Returns a list of problems in plain words; an empty list means it can be loaded.
export function checkEvidence(data, max = SET.maxWordsPerText) {
  const bad = [];
  if (!data || typeof data !== 'object' || !data.texts) return ['The file has no "texts" section.'];
  if (!Array.isArray(data.labels) || data.labels.length !== 3) bad.push('The file needs three fact labels, for example Done, Under way and Missing.');
  for (const d of DIMS) for (const lv of LEVELS) {
    const where = `${ATTR[d].name}, score ${lv}`;
    const vs = data.texts?.[d]?.[lv];
    if (!Array.isArray(vs) || vs.length !== 2) { bad.push(`${where}: needs two versions.`); continue; }
    vs.forEach((f, i) => {
      const at = `${where}, version ${i + 1}`;
      if (!Array.isArray(f) || f.length !== 3 || f.some((x) => typeof x !== 'string' || !x.trim())) return bad.push(`${at}: needs three facts.`);
      if (words(f) > max) bad.push(`${at}: ${words(f)} words. The limit is ${max}.`);
      if (/\d/.test(f.join(' '))) bad.push(`${at}: contains a digit. Texts may not contain digits.`);
    });
  }
  return bad;
}
// Replaces the texts in place, so every screen uses the new ones. Refuses a file with any problem.
export function setEvidence(data, source = 'file') {
  const bad = checkEvidence(data);
  if (bad.length) return { ok: false, problems: bad };
  FACTS.splice(0, FACTS.length, ...data.labels);
  for (const k of Object.keys(NARR)) delete NARR[k];
  for (const d of DIMS) NARR[d] = Object.fromEntries(LEVELS.map((lv) => [lv, data.texts[d][lv].map((f) => f.map((x) => x.trim()))]));
  EVIDENCE_INFO.placeholder = data.placeholder !== false; EVIDENCE_INFO.source = source;
  return { ok: true, count: DIMS.length * LEVELS.length * 2 };
}
const first = setEvidence(EVIDENCE, 'placeholder texts in content/evidence.json');
if (!first.ok) throw new Error('content/evidence.json: ' + first.problems.join(' '));

export const facts = (profile, dim) => NARR[dim][profile.scores[dim]][(profile.variant + dim.length) % 2];
export const narrative = (profile, dim) => facts(profile, dim).map((t, i) => `${FACTS[i]}: ${t}`).join(' ');
// What could be done in the next phase (content/next-steps.json, 6 Dec). Six steps, one per criterion: technical
// readiness and each of the five value criteria, every one exactly once. The same six on every turn, so a step never
// hints at a level (risk S9); the order is shuffled once for each person. Offered after Lock in only, never paid.
export const NEXT_CRITERIA = ['tr', ...DIMS];
export function checkNextSteps(data) {
  const bad = [], L = data?.steps;
  if (!Array.isArray(L) || L.length !== NEXT_CRITERIA.length) return [`The file needs ${NEXT_CRITERIA.length} steps, one for each criterion.`];
  const ids = new Set();
  for (const [i, x] of L.entries()) {
    if (!x || typeof x.id !== 'string' || !x.id.trim()) bad.push(`Step ${i + 1}: needs an id.`); else if (ids.has(x.id)) bad.push(`Step ${i + 1}: the id "${x.id}" is used twice.`); else ids.add(x.id);
    if (typeof x?.text !== 'string' || !x.text.trim()) bad.push(`Step ${i + 1}: needs a text.`);
    if (!NEXT_CRITERIA.includes(x?.criterion)) bad.push(`Step ${i + 1}: "${x?.criterion}" is not a criterion.`);
  }
  for (const k of NEXT_CRITERIA) { const n = L.filter((x) => x?.criterion === k).length; if (n === 0) bad.push(`No step for ${k}.`); if (n > 1) bad.push(`${n} steps for ${k}; one is allowed.`); }
  return bad;
}
export const NEXT = {};
export const NEXT_CRIT = {};
export const NEXT_INFO = { placeholder: true };
export function setNextSteps(data) {
  const bad = checkNextSteps(data);
  if (bad.length) return { ok: false, problems: bad };
  for (const o of [NEXT, NEXT_CRIT]) for (const k of Object.keys(o)) delete o[k];
  for (const x of data.steps) { NEXT[x.id] = x.text.trim(); NEXT_CRIT[x.id] = x.criterion; }
  NEXT_INFO.placeholder = data.placeholder !== false;
  return { ok: true, count: data.steps.length };
}
{ const r = setNextSteps(NEXT_FILE); if (!r.ok) throw new Error('content/next-steps.json: ' + r.problems.join(' ')); }
// What each kind of technology is. Opened by clicking the kind on a profile. Kinds are balanced by side and never
// tied to a score, so these texts describe the kind only. Draft wording; no words about health system value.
// Every kind description ends with the same sentence (case wording review, 6 Dec), so none hints at regulation or fit.
export const KIND_CLOSE = 'Like every health technology, it needs testing and approval before use.';
export const KIND_INFO = {
  'Small-molecule medicine': 'A medicine made from a small chemical compound, usually taken as a tablet or capsule. ' + KIND_CLOSE,
  'Biologic': 'A medicine made in living cells, such as an antibody, vaccine or protein, usually given by injection or drip. ' + KIND_CLOSE,
  'Medical device': 'A physical product used to find, monitor or treat a condition, such as an implant, instrument or wearable. ' + KIND_CLOSE,
  'In vitro diagnostic': 'A test run on a sample from the body, such as blood, urine or saliva, in a laboratory or near the patient. ' + KIND_CLOSE,
  'Cell or gene therapy': 'A treatment that changes or replaces a person\u2019s cells or genes. ' + KIND_CLOSE,
  'Medical software': 'Software that helps clinicians decide, such as a program that reads scans or flags risk from records. ' + KIND_CLOSE,
  'Digital therapeutic': 'An app or program that is itself the treatment, such as guided therapy for a long-term condition, used by the patient. ' + KIND_CLOSE,
  'Traditional medicine': 'A product based on traditional knowledge, such as a plant-based remedy, developed and tested with modern methods. ' + KIND_CLOSE,
};
// The importance ranking at the end (6 Dec): readiness, the five value criteria and cost, plus budget when it varies.
export const RANK_ITEMS = () => ['tr', ...DIMS, 'cost', ...(SET.budgetVaries ? ['budget'] : [])];
export const NEXT_MAX = 3;   // picks allowed for each profile, so people have to choose
export const nextStep = (profile, k) => NEXT[k];

// The voice-over for "What you will see" reads these lines, then each attribute name and its description.
export const PAGE_LINES = {
  higher: 'A higher score means more of this work is done and has been checked by someone outside the team.',
  intro: 'Every technology is judged on the same seven criteria. In some turns, five of them come as scores. In others, you open the evidence and judge it yourself.',
  scored: 'Here is one criterion shown as a score, from one to ten.',
  narrative: 'And here is the same criterion shown as evidence. You read it and judge it yourself.',
};
// The tutorial video (6 Dec, final pass; plainer wording 7 Dec). One line per scene, in the order of a round: the agreement, the strip, the board,
// choosing, Lock in, the portfolio shelf and the after-choice card. No bank, coins or tray; no choice is shown being rewarded.
export const TUTORIAL = [
  ['start', 'This short video shows you how each choice works.'],
  ['agreement', 'Before each round, you see a short agreement. It tells you what that round pays for. Answer one quick question on each line, to show you have it right. Then sign.'],
  ['strip', 'While you choose, the same terms stay at the top of the screen.'],
  ['sides', 'Each turn shows two technologies. Profile A is on the left, and Profile B is on the right. Press the type of technology to read what it is.'],
  ['names', 'The criteria run down the left. Press the small i beside one to see what it means.'],
  ['fixed', SET.moneyAttr ? 'The top row is technical readiness. Near the bottom are a cash bonus, paid to you if you advance that profile, and the cost to the next milestone, shown as a share of that project\u2019s own budget. These always look the same.' : SET.budgetVaries && SET.budgetScope !== 'profile' ? 'The top row is technical readiness. Near the bottom is the cost to reach the next milestone, in rand and as a share of the project budget. Both technologies share the same budget. These two rows always look the same.' : SET.budgetVaries ? 'The top row is technical readiness. Near the bottom is the cost to the next milestone, shown as a share of that project\u2019s own budget. These always look the same.' : 'The top row is technical readiness. Near the bottom is the cost to the next milestone, the cash your office must commit. These always look the same.'],
  ['scores', 'In some turns, the five rows in between are scores out of ten.'],
  ['open', 'In other turns, those rows hold written evidence instead. Press a row to open it for both technologies at once.'],
  ['choose', 'When you have decided, press Advance A or Advance B. You can still change your mind.'],
  ['confirm', 'Then press Lock in. Your choice is now final.'],
  ['shelf', 'The technology you chose is stamped Advanced, and joins your portfolio for the round.'],
  ['card', 'A short card then opens. Pick up to three things you would do next with it. On some turns, you also rate each row and say how far it should get. Everything on this card is optional, and not paid.'],
  ['end', 'You see what you earned once, at the end. Next come two practice turns. They are not paid.'],
];

// Study 2b instrument test, from Submission 9. Not in the final proposal; off (settings.instrumentTest). PLACEHOLDER cases.
// Each case touches all five areas in plain prose; neither names them.
export const VIGNETTES = [
  { title: 'A handheld eye-screening device', text: 'A university team has built a handheld device that screens for a common eye disease in a few minutes, without a specialist. A working version has been tested on volunteers in the laboratory. Two district clinics have said they would try it, but no payer has been asked. The team has applied for money for a small field study and has no one yet to run it. The route through the regulator is not clear. The disease is common in rural areas where specialists are scarce.' },
  { title: 'A medicine reminder app', text: 'A team has written a phone app that reminds patients to take their medicine and alerts a nurse when doses are missed. A full version has run in one hospital ward for some months, and nurses there asked for changes, which were made. There is no estimate yet of what it would save. The app stores patient data, and the ethics approval covers only that ward. A hospital group has offered staff time for a wider trial. Similar apps exist abroad, but none in local languages.' },
];
export const SHEET_LEVELS = ['Not yet', 'Early', 'Developing', 'Strong'];
export const DECISIONS = ['Advance it', 'Hold it until there is more information', 'Do not advance it'];

// Participant and office profile, asked once, after all the choices (so it cannot prime them) and before earnings.
// One click per question, answers in bands, "Prefer not to say" or "Not sure" where it helps. Questions marked
// multi are tick-all-that-apply and optional. who: 'all' everyone; 'tt' people in technology transfer or innovation
// support (Stratum A and Study 2b); 'other' managers and students (Strata B and C).
// Office questions use bands and institution type, never a name, so no office can be picked out (POPIA; reported by type).
// PLACEHOLDER wording until Phase 1 and the pilot.
export const PROFILE_PARTS = { you: 'About you', work: 'Your work', office: 'Your office' };
export const PROFILE = [
  { id: 'pa_age', part: 'you', who: 'all', q: 'Age', opts: ['Under 30', '30 to 39', '40 to 49', '50 to 59', '60 or older', 'Prefer not to say'] },
  { id: 'pa_gender', part: 'you', who: 'all', q: 'Gender', opts: ['Woman', 'Man', 'Another way', 'Prefer not to say'] },
  // other: the option that opens a short text box (Niall, 9 Dec: "have an add option"); the text exports as <id>_other.
  { id: 'pa_ug', part: 'you', who: 'all', q: 'Main field of your first degree', other: 6, opts: ['Natural or life sciences', 'Health sciences or medicine', 'Engineering or computing', 'Law', 'Commerce, business or economics', 'Humanities or social sciences', 'Other (add it below)', 'No degree', 'Prefer not to say'] },
  // Several at once (Niall, 9 Dec): someone may hold both a doctorate and an MBA.
  { id: 'pa_pg', part: 'you', who: 'all', multi: true, q: 'Postgraduate qualifications you have completed. Tick all that apply.', opts: ['Honours or postgraduate diploma', 'MBA or other management master’s', 'Master’s in science, engineering or health', 'Other master’s, including law', 'Doctorate in science, engineering or health', 'Other doctorate', 'None', 'Prefer not to say'] },
  { id: 'pa_years', part: 'you', who: 'all', q: 'Years in paid work, in total', opts: ['Under 2', '2 to 5', '6 to 10', '11 to 20', 'More than 20'] },
  { id: 'pt_level', part: 'work', who: 'tt', q: 'Your level', opts: ['Officer or analyst', 'Manager', 'Senior manager', 'Head or director of the office', 'Other'] },
  // Role focus, ranked (Niall, 9 Dec): main, second and third, each one click. Same options in the same order, so the three can be compared.
  { id: 'pt_focus1', part: 'work', who: 'tt', q: 'Your main focus at work', opts: ['IP and patents', 'Licensing and commercial deals', 'Start-ups and spin-outs', 'Contracts, legal and compliance', 'Industry partnerships and business development', 'Research support and funding', 'Running the office and its strategy', 'Other'] },
  { id: 'pt_focus2', part: 'work', who: 'tt', q: 'Your second focus', opts: ['IP and patents', 'Licensing and commercial deals', 'Start-ups and spin-outs', 'Contracts, legal and compliance', 'Industry partnerships and business development', 'Research support and funding', 'Running the office and its strategy', 'None'] },
  { id: 'pt_focus3', part: 'work', who: 'tt', q: 'Your third focus', opts: ['IP and patents', 'Licensing and commercial deals', 'Start-ups and spin-outs', 'Contracts, legal and compliance', 'Industry partnerships and business development', 'Research support and funding', 'Running the office and its strategy', 'None'] },
  { id: 'pt_years', part: 'work', who: 'tt', q: 'Years in technology transfer or innovation support', opts: ['Under 2', '2 to 5', '6 to 10', '11 to 20', 'More than 20'] },
  { id: 'pt_here', part: 'work', who: 'tt', q: 'Years in your current office', opts: ['Under 2', '2 to 5', '6 to 10', 'More than 10'] },
  { id: 'pt_before', part: 'work', who: 'tt', multi: true, q: 'Where did you work before technology transfer? Tick any.', opts: ['Research or academia', 'Industry', 'Law firm or legal practice', 'Consulting or finance', 'Government or public sector', 'Health care', 'Nowhere else: I started in technology transfer'] },
  { id: 'pt_reg', part: 'work', who: 'tt', multi: true, q: 'Professional registrations. Tick any you hold.', opts: ['Registered Technology Transfer Professional (RTTP)', 'Patent attorney or patent agent', 'Admitted attorney', 'Other professional registration'] },
  { id: 'pt_health', part: 'work', who: 'tt', q: 'Health technologies you have worked on in the last three years', opts: ['None', '1 to 5', '6 to 20', 'More than 20'] },
  { id: 'pt_htypes', part: 'work', who: 'tt', multi: true, q: 'Which kinds? Tick all that apply.', opts: ['Medicines or biologics', 'Medical devices', 'Diagnostics', 'Digital health or medical software', 'Cell or gene therapy', 'Traditional medicine'] },
  { id: 'po_type', part: 'office', who: 'tt', q: 'Where your office sits', opts: ['Research-intensive university', 'Comprehensive university', 'University of technology', 'Science council or national facility', 'Other public body', 'Other'] },
  { id: 'po_struct', part: 'office', who: 'tt', q: 'How the office is set up', opts: ['A unit inside the institution', 'A company owned by the institution', 'Both', 'Not sure'] },
  { id: 'po_age', part: 'office', who: 'tt', q: 'How long the office has existed', opts: ['Under 5 years', '5 to 10 years', '11 to 15 years', 'More than 15 years', 'Not sure'] },
  { id: 'po_size', part: 'office', who: 'tt', q: 'People in the office, full-time equivalent', opts: ['1 or 2', '3 to 5', '6 to 10', '11 to 20', 'More than 20', 'Not sure'] },
  { id: 'po_disc', part: 'office', who: 'tt', q: 'Invention disclosures the office receives a year', opts: ['Under 10', '10 to 24', '25 to 49', '50 or more', 'Not sure'] },
  { id: 'po_deals', part: 'office', who: 'tt', q: 'Licences and start-ups the office concludes a year', opts: ['None', '1 to 4', '5 to 9', '10 or more', 'Not sure'] },
  { id: 'po_hshare', part: 'office', who: 'tt', q: 'Share of those that are health technologies', opts: ['Few or none', 'About a quarter', 'About half', 'Most', 'Not sure'] },
  { id: 'po_hta', part: 'office', who: 'tt', q: 'Can the office call on health economics or health technology assessment expertise?', opts: ['Yes, in the office', 'Yes, elsewhere in the institution', 'Yes, outside the institution', 'No', 'Not sure'] },
  { id: 'pw_sector', part: 'work', who: 'other', q: 'Sector you work in', opts: ['Private company', 'Public sector or government', 'Health care', 'Non-profit', 'Not working at present', 'Other'] },
  { id: 'pw_level', part: 'work', who: 'other', q: 'Your level', opts: ['Not a manager', 'Team leader', 'Middle manager', 'Senior manager or executive', 'Owner or founder'] },
  { id: 'pw_health', part: 'work', who: 'other', q: 'Have you worked with health technologies or in health care?', opts: ['No', 'Yes, a little', 'Yes, a lot'] },
  { id: 'pw_tt', part: 'work', who: 'other', q: 'Have you worked with university technology transfer?', opts: ['No', 'Yes, as a client or partner', 'Yes, in an office'] },
];
export const PROFILE_TT = ['A', 'P'];
// Export columns: each question, plus <id>_other after a question with an Other box.
export const PROFILE_COLS = PROFILE.flatMap((x) => (x.other != null ? [x.id, x.id + '_other'] : [x.id]));   // strata asked the technology transfer and office questions
export const profileFor = (stratum) => PROFILE.filter((x) => x.who === 'all' || x.who === (PROFILE_TT.includes(stratum) ? 'tt' : 'other'));
// One person's answers as labels. Multi answers are stored per option (id.k = true) and joined with "; ".
export function profileRow(stratum, a = {}) {
  const out = {};
  for (const x of PROFILE) {
    const asked = profileFor(stratum).includes(x);
    out[x.id] = !asked ? 'not asked' : x.multi ? x.opts.filter((_, k) => a[`${x.id}.${k}`]).join('; ') || 'none ticked' : a[x.id] == null ? '' : x.opts[a[x.id]];
    if (x.other != null) out[x.id + '_other'] = !asked ? 'not asked' : a[x.id] === x.other ? String(a[x.id + '_other'] || '').trim().slice(0, 80) : '';
  }
  return out;
}
// Office mixes held by fewer than five people could point to one office; such rows are flagged before any file leaves.
export const OFFICE_KEYS = ['po_type', 'po_struct', 'po_age', 'po_size'];
