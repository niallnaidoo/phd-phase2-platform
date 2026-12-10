// Sign-in by emailed code, participant side (10 Dec; settings.json auth = "otp").
//   POST /api/auth/invite  { i }            the invitation link's token: returns the email address, to fill in the form
//   POST /api/auth/send    { email }        sends a six-digit code; the answer is the same whether or not the address is known
//   POST /api/auth/verify  { email, code }  returns the person's session link token (the same bearer token links give)
//   POST /api/me/details   { save?, ... }   name, organisation and group: editable until a place is taken
//   POST /api/me/optin     { on }           the launch invitation tick box
// Codes go out without waiting for the mail service, so a known address answers no slower than an unknown one.
import { SET } from '../engine/config.js';
import { GROUPS, STUDY_OF_GROUP } from './identity.mjs';

export const BLOCKED = ['excluded', 'revoked', 'withdrawn'];
const ROUTES = ['/api/auth/invite', '/api/auth/send', '/api/auth/verify', '/api/me/details', '/api/me/optin'];

export function authRoutes({ store, identity, mailer, now = () => Date.now(), limit, auth = SET.auth || 'link' }) {
  const bearer = (req) => (req.headers.authorization || '').replace(/^Bearer /, '').trim();
  return async function handle(req, res, path, { json, body, ip }) {
    if (req.method !== 'POST' || !ROUTES.includes(path)) return false;
    const otp = auth === 'otp' && identity && mailer;
    if (path.startsWith('/api/auth/') && !otp) return json(404, { error: 'Not found.' }), true;
    const B = await body(); if (B === undefined) return true;

    if (path === '/api/auth/invite') {
      if (!limit(ip, 'otp-invite', 30)) return json(429, { error: 'Too many tries. Please wait a minute.' }), true;
      const p = identity.byInvite(String(B.i || '').slice(0, 64));
      return json(200, p && !BLOCKED.includes(p.status) ? { email: p.email } : {}), true;
    }
    if (path === '/api/auth/send') {
      if (!limit(ip, 'otp-send', 10)) return json(429, { error: 'Too many tries. Please wait a minute.' }), true;
      const email = String(B.email || '').slice(0, 254), p = identity.byEmail(email);
      if (p && !BLOCKED.includes(p.status) && !identity.excludedBy(p.email)) {
        const r = identity.issueCode(p.email, now());
        if (r.code) mailer.send({ to: p.email, template: 'code', vars: { code: r.code } }).then((m) => { if (m.status !== 'sent') identity.noteMail(p.id, 'code', m, now()); }, () => {});
      }
      return json(200, { ok: true }), true;   // never says whether the address is known
    }
    if (path === '/api/auth/verify') {
      if (!limit(ip, 'otp-verify', 20)) return json(429, { error: 'Too many tries. Please wait a minute.' }), true;
      const email = String(B.email || '').slice(0, 254), v = identity.checkCode(email, B.code, now()), p = v === 'ok' ? identity.byEmail(email) : null;
      if (v === 'locked') return json(429, { error: 'locked' }), true;
      if (!p || BLOCKED.includes(p.status)) return json(401, { error: 'bad' }), true;
      identity.signedIn(p.id, now());
      // One session per person. Signing in again gives that same session a new link token, so it resumes where it stopped.
      const l = identity.linkOf(p.id), s = l && store.sessionById(l.session_id);
      let token;
      if (s) token = store.rotateToken(s.id);
      else { const made = store.createSession(p.study, now()); identity.setLink(p.id, made.id); token = made.token; }
      store.audit('participant', 'signed in by email code', `person ${p.id}`, now());
      return json(200, { token }), true;
    }
    // ---- the signed-in person's own details ----
    const s = store.sessionByToken(bearer(req)), p = s && identity?.personOfSession(s.id);
    if (!p) return json(404, { error: 'No details are held for this session.' }), true;
    if (path === '/api/me/optin') { identity.setOptin(p.id, Boolean(B.on)); return json(200, { ok: true, on: Boolean(B.on) }), true; }
    const editable = s.idx == null;
    if (B.save) {
      if (!editable) return json(409, { error: 'locked' }), true;
      const r = identity.edit(p.id, { first_name: B.first_name, last_name: B.last_name, organisation: B.organisation });
      if (r.error) return json(400, r), true;
      if (B.group && B.group !== p.group_reported) {
        if (!GROUPS.includes(B.group) || STUDY_OF_GROUP[B.group] !== s.study) return json(400, { error: 'That group is not in this study.' }), true;
        identity.setGroup(p.id, B.group);
      }
      store.audit('participant', 'edited own details', `person ${p.id}`, now());
    }
    const q = identity.byId(p.id);
    return json(200, { first_name: q.first_name, last_name: q.last_name, organisation: q.organisation, group: q.group_reported, groups: GROUPS.filter((g) => STUDY_OF_GROUP[g] === s.study), editable, launch_optin: Boolean(q.launch_optin) }), true;
  };
}
