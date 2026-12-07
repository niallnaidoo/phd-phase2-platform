// Sets each round's starting amount and the expert-rating centre from how people really choose (formula check F1, 6 Dec).
// The method (Submission 4, s3.5.3) sets block base rates "from the pilot so that expected pay is equal across blocks",
// with the same expected performance pay in both arms. Balancing for coin-flip choosing overpaid careful choosers by
// about a quarter, and paid more in the 90% round and in the rewarded arm.
//
//   node tools/calibrate.mjs                      until the pilot: simulated careful choosers (contract and attention worlds, half each)
//   node tools/calibrate.mjs --choices pilot.json after the pilot: [{ "study": "2a", "arm": "rewarded", "choices": [{ "weight": 45, "profileId": 12, "check": false }] }]
//
// Writes two things into settings.json:
//   expected        mean readiness + cost pay per paid choice, full rates, cents, by study, arm and round. The starting amount of a
//                   round is the target minus this times the paid choices in it, the same in both arms (so the bank cannot tell them apart).
//   reward.hsvFrom  the rating centre for each round. Set so the rewarded arm's expected pay equals the unrewarded arm's: the rating
//                   pays above the centre and takes below it. Rounded to 0.01 (6 Dec: at 540 cents a point, tenths moved pay by about R3 a round).
//   expected.bands  the middle half of careful choosers' session totals for each pay term (readiness, money spent, panel), by study and
//                   arm, full rates: below the 25th percentile is 'below', above the 75th 'exceeds', else 'meets'. Labels on the
//                   end-of-session review only (Part A5); no pay figure uses them.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const FILE = new URL('../settings.json', import.meta.url);
const round2 = (x) => Math.round(x * 100) / 100;

export async function calibrate({ choicesFile = null, people = 2000 } = {}) {
  const { buildDesign } = await import('../engine/design.js');
  const { STUDIES, SEED, REWARD } = await import('../engine/config.js');
  const { assign } = await import('../engine/assign.js');
  const { simulate, WORLDS } = await import('../engine/sim.js');
  const { makeRng } = await import('../engine/rng.js');
  const design = buildDesign(SEED);
  // readiness + cost at full rates, counted from the fixed starting levels; the rating is kept apart
  const tc = (p, w) => Math.round((p.tr - REWARD.trFrom) * REWARD.trPerLevel * w / 100) - Math.round(p.cost / 10000 * REWARD.costPer10k);
  let sessions;
  if (choicesFile) sessions = JSON.parse(readFileSync(choicesFile, 'utf8'));
  else {
    sessions = [];
    for (const s of Object.values(STUDIES)) for (let i = 0; i < people; i++) {
      const plan = assign(SEED, s, s.strata[0], i, design), world = i % 2 ? WORLDS.attention : WORLDS.contract;
      sessions.push({ study: s.id, arm: plan.arm, choices: simulate(design, s, plan, world, makeRng(`calibrate|${s.id}|${i}`)) });
    }
  }
  const sum = {};
  for (const x of sessions) for (const c of x.choices) if (!c.check) {
    const k = `${x.study}|${x.arm}|${c.weight}`, p = design.profiles[c.profileId], a = (sum[k] ||= { tc: 0, r: 0, n: 0 });
    a.tc += tc(p, c.weight); a.r += p.rating / 100; a.n++;
  }
  const expected = {}, centre = {}, notes = {};
  for (const s of Object.values(STUDIES)) {
    const e = (expected[s.id] = {});
    for (const w of s.weights) {
      const u = sum[`${s.id}|unrewarded|${w}`];
      if (!u) throw new Error(`no unrewarded choices for study ${s.id}, round ${w}%`);
      e[w] = round2(u.tc / u.n);
      const r = sum[`${s.id}|rewarded|${w}`];
      if (r) {
        // expected rewarded pay = rewarded tc + rate x (mean rating - centre); set equal to unrewarded tc
        const c = r.r / r.n - (u.tc / u.n - r.tc / r.n) / REWARD.hsvPerPoint;
        centre[w] = Math.round(c * 100) / 100;   // hundredths: at 540 cents a point, rounding to tenths moved rewarded pay by about R3 a round
        notes[`${s.id} ${w}%`] = `careful choosers pick an average rating of ${(r.r / r.n).toFixed(2)}; readiness + cost pay ${round2(u.tc / u.n)}c unrewarded, ${round2(r.tc / r.n)}c rewarded per choice; centre ${c.toFixed(3)}`;
      }
    }
  }
  // Review bands (Part A5): each session's total on each pay term, full rates, with the new centres.
  const terms = {};
  for (const x of sessions) {
    const t = { tr: 0, cost: 0, hsv: 0 };
    for (const c of x.choices) if (!c.check) { const p = design.profiles[c.profileId]; t.tr += Math.round((p.tr - REWARD.trFrom) * REWARD.trPerLevel * c.weight / 100); t.cost -= Math.round(p.cost / 10000 * REWARD.costPer10k); if (x.arm === 'rewarded') t.hsv += Math.round((p.rating - Math.round((centre[c.weight] ?? 5) * 100)) * REWARD.hsvPerPoint / 100); }
    const k = (terms[x.study] ||= {})[x.arm] ||= { tr: [], cost: [], hsv: [] };
    for (const key of ['tr', 'cost', ...(x.arm === 'rewarded' ? ['hsv'] : [])]) k[key].push(t[key]);
  }
  const q = (v, f) => { const s = [...v].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(f * s.length))]; };
  const bands = Object.fromEntries(Object.entries(terms).map(([sid, arms]) => [sid, Object.fromEntries(Object.entries(arms).map(([arm, T]) => [arm, Object.fromEntries(Object.entries(T).filter(([, v]) => v.length).map(([key, v]) => [key, [q(v, 0.25), q(v, 0.75)]]))]))]));
  return { expected, centre, bands, notes, seed: SEED, n: sessions.length, source: choicesFile ? `pilot choices (${choicesFile})` : `simulated careful choosers, ${people} per study, contract and attention worlds half each` };
}

// Puts the result into the settings text, keeping key order and the rest of the file as it is.
export function applyTo(raw, out, made = new Date().toISOString().slice(0, 10)) {
  const next = {};
  for (const [k, v] of Object.entries(raw)) {
    if (k === 'expected' || k === '_expected') continue;
    if (k === 'reward') {
      const r = {};
      for (const [rk, rv] of Object.entries(v)) {
        if (rk === 'hsvFrom') r.hsvFrom = Object.keys(out.centre).length ? out.centre : rv;
        else if (rk === '_hsvFrom') r._hsvFrom = 'Centre of the expert rating for each round (rewarded arm). It pays above the centre and takes below it. Set by tools/calibrate.mjs so a careful chooser earns the same on average in both arms (F1, 6 Dec). Shown to participants on the round screen.';
        else r[rk] = rv;
      }
      next.reward = r;
      next._expected = 'Made by tools/calibrate.mjs; do not edit by hand. Mean readiness + cost pay per paid choice, cents at full rates, for a careful chooser, by study and round. Each round starts at (performance amount / rounds) minus this times the paid choices in the round, so expected pay is equal across rounds (Submission 4, s3.5.3). Rerun after the pilot, or after any change to rates, levels or the design.';
      next.expected = { source: out.source, made, seed: out.seed, sessions: out.n, ...out.expected, bands: out.bands, _bands: 'Review bands (Part A5): [25th, 75th percentile] of careful choosers\u2019 session totals per pay term, cents at full rates, by study and arm. Labels only.', _check: out.notes };
      continue;
    }
    next[k] = v;
  }
  return next;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const i = process.argv.indexOf('--choices');
  const out = await calibrate({ choicesFile: i > 0 ? process.argv[i + 1] : null });
  const raw = JSON.parse(readFileSync(FILE, 'utf8'));
  writeFileSync(FILE, JSON.stringify(applyTo(raw, out), null, 1) + '\n');
  console.log('settings.json updated from', out.source);
  console.log('rating centres', out.centre);
  console.log('expected readiness + cost per choice (cents)', out.expected);
}
