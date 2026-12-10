// Console: the People page, the Answers page and the outcome lock (10 Dec).
//
// People (superadmin only): import from .csv or .xlsx with a preview, an exclusion list, edits, group corrections,
// invitations, reminders, revoking and withdrawing. Every action goes in the audit log, which names a person only
// by number ("person 12"), so study.db still holds no name or email address.
//
// Answers (research team): one page per session code, identity hidden. A superadmin can ask "who is this", with a reason.
//
// Outcome lock (row M55): while collection is open and settings.outcomeLock is on for a session's phase, choices,
// ratings and pay amounts are hidden on the Answers page and in exports, for every role. Progress, timing, attention
// checks and data-quality flags stay visible. A superadmin lifts it for one code (with a reason) or for all by closing collection.
import { SET, PHASE, STUDIES, QUOTA } from '../engine/config.js';
import { capFor, DESIGN, planFor } from './study-api.mjs';
import { readSheet, PEOPLE_TEMPLATE } from './sheet.mjs';
import { GROUPS, STUDY_OF_GROUP, STATUSES, REMIND_GAP_DAYS, MAX_REMINDERS } from './identity.mjs';
import { decisionSummary, share, groupMedians, RESULT_KEYS } from '../engine/results.js';
import { EMAIL_TEXT } from './mail.mjs';

// ---- the lock ----
export const collectionClosed = (store) => SET.fieldworkClosed === true || store.flag('collection_closed') === '1';
export const phaseOf = (s) => s.state?.phase || PHASE;
export const lockOn = (s) => { const L = SET.outcomeLock ?? { main: true, pilot: false }; return typeof L === 'boolean' ? L : L[phaseOf(s)] !== false && (L[phaseOf(s)] ?? phaseOf(s) === 'main'); };
export const lockedFor = (store, s) => lockOn(s) && !collectionClosed(store) && store.flag('unlock:' + s.code) !== '1';
// Answer keys that are ratings (outcomes): the recovery scores and the face-validity scores. Hidden under the lock.
const RATING_KEY = /^(v\d|vs\d|u\d)/;
// A copy of a session with outcomes taken out, for exports while the lock is on.
export function redact(s) {
  const st = s.state ? { ...s.state, choices: [], answers: Object.fromEntries(Object.entries(s.state.answers || {}).filter(([k]) => !RATING_KEY.test(k) && k !== 'rank' && k !== 'vizpref')), exit: undefined, agree: undefined } : s.state;
  return { ...s, owed: null, pay: null, state: st, locked: true };
}

// Events that would show a choice, rating or amount keep their type and time but lose their detail under the lock.
export const lockEvents = (ev) => ev.map((e) => (/lock|chose|choice|advance|rat|tick|prefer|earn|pay|panel|rank|exit|visual|score/i.test(e.type) ? { ...e, detail: '' } : e));
// ---- one session's answers, in order ----
const iso = (t) => (t ? new Date(t).toISOString() : '');
export function answersOf(s, events, locked) {
  const A = s.state?.answers || {}, plan = s.state?.plan;
  const turns = (s.state?.choices || []).map((c) => {
    const tk = plan?.blocks?.[c.b]?.tasks?.[c.t], pair = tk ? DESIGN.rows[tk.row] : [];
    // Attention checks have one clearly better technology (the first of the pair); passing is a data-quality flag, so it stays visible.
    const base = { round: c.b + 1, turn: c.t + 1, weight: c.weight, presentation: c.presentation, check: Boolean(c.check), ms_to_lock: c.rt ?? null, panelsOpened: c.dwell || null, kindRead: c.kindRead || null, reflectedCard: Boolean(c.reflected) };
    if (c.check) base.checkPassed = c.profileId === Math.min(...pair);
    if (locked) return { ...base, pairShown: c.ids || pair, choice: 'hidden (outcome lock)' };
    return { ...base, pairShown: c.ids || pair, choice: c.profileId, ratings: c.rates || null, ticks: c.picks || null, autoTicks: c.autoPicks || null, atLock: c.atLock || null, nextSteps: c.next || null, cardTarget: c.target ?? null, cardGets: c.gets ?? null };
  });
  const screening = Object.fromEntries(Object.entries(A).filter(([k]) => ['adult', 'role'].includes(k)));
  const profile = Object.fromEntries(Object.entries(A).filter(([k]) => /^(pa_|pt_|po_|pw_)/.test(k)));
  const other = Object.fromEntries(Object.entries(A).filter(([k]) => !(k in screening) && !(k in profile) && k !== 'rank' && !k.startsWith('risk') && !(locked && RATING_KEY.test(k))));
  return {
    code: s.code, study: s.study, stratum: s.stratum, stratum_corrected: s.stratum_corrected || null, status: s.status, phase: phaseOf(s), locked,
    started: iso(s.created_at), placed: iso(s.placed_at), finished: iso(s.finished_at), turnsDone: turns.length,
    screening, turns, ranking: locked ? 'hidden (outcome lock)' : A.rank || null, risk: { risk_general: A.risk ?? null, risk_ms: s.state?.riskMs ?? null },
    exit: locked ? 'hidden (outcome lock)' : s.state?.exit || null, profile, otherAnswers: other,
    pay: locked ? 'hidden (outcome lock)' : s.pay || null,
    events: (locked ? lockEvents(events) : events).map((e) => ({ seq: e.seq, at: e.at, type: e.type, detail: e.detail })),
  };
}
export const answersCsv = (a) => { const rows = []; const walk = (pre, v) => { if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(pre ? `${pre}.${k}` : k, x); else rows.push([pre, v]); }; walk('', a); return rows; };

// The person's status, read from their session where there is one.
export function statusOf(p, s) {
  if (['excluded', 'revoked', 'withdrawn', 'bounced'].includes(p.status)) return p.status;
  if (s?.status === 'finished') return 'completed';
  if (s?.status === 'withdrawn') return 'withdrawn';
  if (s?.status === 'active') return 'in progress';
  if (s) return 'signed in';
  return p.status;
}

export function peopleRoutes({ store, identity, mailer, now = () => Date.now(), publicUrl = '' }) {
  const linkFor = (req, token) => `${publicUrl || `${req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http'}://${req.headers.host}`}/?i=${token}`;
  const sessionOf = (p) => (p.session_id != null ? store.sessionById(p.session_id) : null);
  const openPlaces = () => { const c = store.quotaCounts(); return Object.fromEntries(Object.values(STUDIES).flatMap((st) => st.strata.map((g) => { const used = c.filter((x) => x.study === st.id && x.stratum === g && ['active', 'finished'].includes(x.status)).reduce((a, x) => a + x.n, 0), cap = capFor(g); return [g, Number.isFinite(cap) ? Math.max(0, cap - used) : null]; }))); };
  const view = (p) => { const s = sessionOf(p); return { id: p.id, email: p.email, first_name: p.first_name, last_name: p.last_name, organisation: p.organisation, study: p.study, group: p.group_reported, group_verified: p.group_verified, status: statusOf(p, s), code: s?.code || null, placed: s?.idx != null, launch_optin: Boolean(p.launch_optin), invited_at: p.invited_at, reminded_at: p.reminded_at, reminder_count: p.reminder_count, last_login_at: p.last_login_at, mail_status: p.mail_status, notes: p.notes, signedInOnce: Boolean(p.last_login_at) }; };
  const mail = async (p, kind, vars) => { const r = await mailer.send({ to: p.email, template: kind, vars: { first_name: p.first_name || 'colleague', ...vars } }); identity.noteMail(p.id, kind, r, now()); return r; };

  // Results for the debrief email: own shares, and the group's medians when five or more in the group finished.
  const debriefFor = (p, s, all) => {
    const own = decisionSummary(DESIGN, s.state.plan, s.state.choices);
    const group = all.filter((x) => x.study === s.study && x.stratum === s.stratum && x.status === 'finished' && x.state?.plan);
    const med = groupMedians(group.map((x) => decisionSummary(DESIGN, x.state.plan, x.state.choices)));
    const pc = (v) => (v == null ? 'not enough turns' : Math.round(v * 100) + '%');
    const L = { tr: 'went with the more ready technology', value: 'went with the one stronger on the five value criteria', cost: 'went with the cheaper one' };
    return RESULT_KEYS.map((k) => `You ${L[k]} in ${pc(share(own[k]))} of the turns where they differed${med ? `; the middle of your group: ${pc(med[k])}` : ''}.`).join('\n') + (med ? '' : '\nYour group had fewer than five people who finished, so no comparison is shown.');
  };

  return async function handle(req, res, path, { json, body, send }, u, area, sub) {
    const SA = u.role === 'superadmin';
    const deny = () => (json(403, { error: 'Only a superadmin can do this.' }), true);
    const audit = (what, detail) => store.audit(u.name, what, detail, now());
    const reason = (B) => String(B.reason || '').trim().slice(0, 300);

    if (area === 'people') {
      if (!SA || !identity) return deny();
      if (req.method === 'GET' && sub === 'template') return send(200, PEOPLE_TEMPLATE, { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="phase2-people-template.csv"' }), true;
      if (req.method === 'GET') {
        const qs = new URL(req.url, 'http://x').searchParams, find = (qs.get('q') || '').toLowerCase(), g = qs.get('group') || '', st = qs.get('status') || '';
        const list = identity.all().map(view).filter((p) => (!g || p.group === g) && (!st || p.status === st) && (!find || [p.email, p.first_name, p.last_name, p.organisation, p.code || ''].join(' ').toLowerCase().includes(find)));
        audit('viewed the people list', `${list.length} shown`);
        return json(200, { people: list, open: openPlaces(), statuses: STATUSES, groups: GROUPS, closed: collectionClosed(store), debriefRelease: SET.debriefRelease || 'after_close', exclusions: identity.exclusions() }), true;
      }
      const B = await body(); if (B === undefined) return true;
      if (sub === 'preview' || sub === 'import') {
        let rows; try { rows = readSheet(B.file || {}); } catch (e) { return json(400, { error: e.message }), true; }
        if (rows.length > 5000) return json(400, { error: 'At most 5000 rows at a time.' }), true;
        if (sub === 'preview') { const r = identity.previewImport(rows); audit('previewed a people upload', `${r.valid.length} valid, ${r.errors.length} with errors`); return json(200, r), true; }
        const r = identity.commitImport(rows, u.name, now()); audit('imported people', `${r.saved} saved, ${r.errors.length} rows not saved`); return json(200, r), true;
      }
      if (sub === 'exclusions') {
        let rows; try { rows = readSheet(B.file || {}); } catch (e) { return json(400, { error: e.message }), true; }
        const r = identity.previewExclusions(rows);
        if (B.confirm) { identity.addExclusions(r.ok); audit('updated the exclusion list', `${r.ok.length} entries`); return json(200, { saved: r.ok.length, errors: r.errors }), true; }
        return json(200, r), true;
      }
      if (sub === 'add') { const r = identity.addPerson({ email: B.email, first_name: B.first_name, last_name: B.last_name, organisation: B.organisation, group: B.group, study: B.study }, u.name, now()); if (r.ok) audit('added a person by hand', `person ${r.id}`); return json(r.ok ? 200 : 400, r), true; }
      const p = identity.byId(B.id); if (!p) return json(404, { error: 'No such person.' }), true;
      const s = p && identity.linkOf(p.id) ? store.sessionById(identity.linkOf(p.id).session_id) : null;
      if (sub === 'edit') { const r = identity.edit(p.id, B); if (r.ok && r.changed.length) audit('edited a person', `person ${p.id}: ${r.changed.join(', ')}`); return json(r.ok ? 200 : 400, r), true; }
      if (sub === 'group') {
        const g = String(B.group || '').toUpperCase(); if (!GROUPS.includes(g)) return json(400, { error: 'Use A, B, C or P.' }), true;
        // Before a place: the person simply moves. After: the arm and plan never change; the correction is kept beside them.
        if (!s || s.idx == null) { if (s && STUDY_OF_GROUP[g] !== s.study) return json(400, { error: 'This person has signed in to Study ' + s.study + '; choose a group in that study.' }), true; identity.setGroup(p.id, g); audit('changed a group before a place', `person ${p.id}: ${p.group_reported} to ${g}`); return json(200, { ok: true, moved: true }), true; }
        if (!reason(B)) return json(400, { error: 'Give a reason for the correction.' }), true;
        identity.verifyGroup(p.id, g, reason(B)); store.setStratumCorrected(s.id, g);
        audit('corrected a group after a place (arm and plan unchanged)', `person ${p.id}, code ${s.code}: ${s.stratum} recorded, ${g} verified. Reason: ${reason(B)}`);
        return json(200, { ok: true, moved: false }), true;
      }
      return json(404, { error: 'Not found.' }), true;
    }
    // Single or bulk actions: invite, remind, revoke, withdraw.
    if (area === 'people-action') {
      if (!SA || !identity) return deny();
      const B = await body(); if (B === undefined) return true;
      const ids = (Array.isArray(B.ids) ? B.ids : [B.id]).map(Number).filter(Boolean).slice(0, 2000), act = String(B.action), out = [];
      if (!['invite', 'remind', 'revoke', 'withdraw'].includes(act)) return json(400, { error: 'Unknown action.' }), true;
      for (const id of ids) {
        const p = identity.byId(id); if (!p) { out.push({ id, ok: false, why: 'not found' }); continue; }
        const l = identity.linkOf(p.id), s = l ? store.sessionById(l.session_id) : null, st = statusOf(p, s);
        const no = (why) => out.push({ id, ok: false, why });
        if (act === 'invite') {
          if (['completed', 'withdrawn', 'excluded', 'revoked'].includes(st)) { no(st); continue; }
          if (identity.excludedBy(p.email)) { identity.setStatus(p.id, 'excluded'); no('on the exclusion list'); continue; }
          const r = await mail(p, 'invitation', { link: linkFor(req, identity.newInvite(p.id)) }); out.push({ id, ok: r.status === 'sent', why: r.status === 'sent' ? '' : 'bounced: ' + (r.error || '') });
        } else if (act === 'remind') {
          const last = Math.max(p.invited_at || 0, p.reminded_at || 0);
          if (!p.invited_at) { no('not invited yet'); continue; }
          if (['completed', 'withdrawn', 'excluded', 'revoked'].includes(st)) { no(st); continue; }
          if (p.reminder_count >= MAX_REMINDERS) { no(`already reminded ${MAX_REMINDERS} times`); continue; }
          if (now() - last < REMIND_GAP_DAYS * 86400000) { no(`less than ${REMIND_GAP_DAYS} days since the last email`); continue; }
          const r = await mail(p, 'reminder', { link: linkFor(req, identity.newInvite(p.id)) }); out.push({ id, ok: r.status === 'sent', why: r.status === 'sent' ? '' : 'bounced' });
        } else if (act === 'revoke') { identity.setStatus(p.id, 'revoked'); out.push({ id, ok: true }); }
        else if (act === 'withdraw') {
          // The participant's own Leave button does the same: the session stops, its place is freed for the next person in line.
          if (s && ['started', 'active'].includes(s.status)) store.setStatus(s.id, 'withdrawn', now());
          identity.setStatus(p.id, 'withdrawn'); out.push({ id, ok: true });
        }
      }
      audit(`people: ${act}`, out.map((o) => `person ${o.id}${o.ok ? '' : ' (not done: ' + o.why + ')'}`).join(', ').slice(0, 2000));
      return json(200, { results: out }), true;
    }
    // Closing collection lifts the outcome lock for everyone and allows the debrief email. It cannot be undone here.
    if (area === 'collection' && sub === 'close' && req.method === 'POST') {
      if (!SA) return deny(); const B = await body(); if (B === undefined) return true;
      if (B.confirm !== 'CLOSE') return json(400, { error: 'Type CLOSE to confirm.' }), true;
      store.setFlag('collection_closed', '1', u.name, now()); audit('closed collection (outcome lock lifted for all)', reason(B));
      return json(200, { ok: true }), true;
    }
    if (area === 'debrief' && req.method === 'POST') {
      if (!SA || !identity) return deny();
      if ((SET.debriefRelease || 'after_close') === 'after_close' && !collectionClosed(store)) return json(409, { error: 'The debrief is sent only once collection is closed.' }), true;
      const all = store.allSessions(), out = [];
      for (const p of identity.all()) { const s = sessionOf(p); if (s?.status !== 'finished' || p.debriefed_at || ['excluded', 'revoked', 'withdrawn'].includes(p.status)) continue; const r = await mail(p, 'debrief', { explanation: EMAIL_TEXT.explanation, comparison: debriefFor(p, s, all) }); out.push(r.status); }
      audit('sent the debrief email', `${out.filter((x) => x === 'sent').length} sent, ${out.filter((x) => x !== 'sent').length} failed`);
      return json(200, { sent: out.filter((x) => x === 'sent').length, failed: out.filter((x) => x !== 'sent').length }), true;
    }
    if (area === 'answers') {
      const qs = new URL(req.url, 'http://x').searchParams;
      if (req.method === 'GET' && !sub && !qs.get('code')) {
        const list = store.allSessions().filter((s) => s.code).map((s) => ({ code: s.code, study: s.study, stratum: s.stratum, status: s.status, phase: phaseOf(s), turns: (s.state?.choices || []).length, locked: lockedFor(store, s), updated: s.updated_at }));
        return json(200, { sessions: list, lockOn: list.some((x) => x.locked), closed: collectionClosed(store) }), true;
      }
      if (req.method === 'POST' && (sub === 'unlock' || sub === 'who')) {
        if (!SA) return deny(); const B = await body(); if (B === undefined) return true;
        const s = store.sessionByCode(String(B.code || '').toUpperCase()); if (!s) return json(404, { error: 'No session with that code.' }), true;
        if (!reason(B)) return json(400, { error: 'Give a reason. It goes in the audit log.' }), true;
        if (sub === 'unlock') { store.setFlag('unlock:' + s.code, '1', u.name, now()); audit('lifted the outcome lock for one session', `${s.code}. Reason: ${reason(B)}`); return json(200, { ok: true }), true; }
        const p = identity?.personOfSession(s.id); audit('looked up who a session belongs to', `${s.code}${p ? ', person ' + p.id : ', no person linked'}. Reason: ${reason(B)}`);
        return json(200, p ? { id: p.id, email: p.email, first_name: p.first_name, last_name: p.last_name, organisation: p.organisation, group: p.group_reported } : { none: true }), true;
      }
      const code = String(qs.get('code') || '').toUpperCase(), s = store.sessionByCode(code);
      if (!s) return json(404, { error: 'No session with that code.' }), true;
      const locked = lockedFor(store, s), a = answersOf(s, store.events(s.id), locked), fmt = qs.get('format');
      audit(fmt ? 'downloaded one session’s answers' : 'viewed one session’s answers', `${code}${locked ? ' (outcome lock on)' : ''}${fmt ? ', ' + fmt : ''}`);
      if (fmt === 'csv') { const { toCsv } = await import('./admin-api.mjs'); return send(200, toCsv(['item', 'value'], answersCsv(a)), { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="phase2-answers-${code}.csv"` }), true; }
      if (fmt === 'json') return send(200, JSON.stringify(a, null, 1), { 'content-type': 'application/json; charset=utf-8', 'content-disposition': `attachment; filename="phase2-answers-${code}.json"` }), true;
      return json(200, a), true;
    }
    return false;
  };
}
// The completion email and the link between a session and its code, run by the study routes.
export function identityHooks({ store, identity, mailer, now = () => Date.now() }) {
  return {
    placed(s, code) { identity.setLinkCode(s.id, code); },
    withdrew(s) { const p = identity.personOfSession(s.id); if (p) identity.setStatus(p.id, 'withdrawn'); },
    async finished(s) { const p = identity.personOfSession(s.id); if (!p || !mailer) return; const T = (await import('../engine/text.js')).STUDY_TEXT; const r = await mailer.send({ to: p.email, template: 'completion', vars: { first_name: p.first_name || 'colleague', payment_timing: T.closing?.payment || '' } }); identity.noteMail(p.id, 'completion', r, now()); },
  };
}
