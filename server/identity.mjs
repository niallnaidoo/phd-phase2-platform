// The identity store (10 Dec): who people are, kept apart from what they answered.
//
//   identity/people.db   names, email addresses, organisations, sign-in codes, and the one table that joins a person
//                        to a study session (link). Same protections as payments.db: its own folder, owner-only access.
//   study.db             still never holds a name, email address or organisation. Audit entries name a person only
//                        by their number here ("person 12"), never by name or email.
//
// Sign-in codes are six digits, kept only as a keyed hash (the key sits in identity/otp.key, owner-only), valid for
// ten minutes, used once. Five wrong codes lock that email address for 15 minutes; at most three codes are sent to
// one address in 15 minutes.
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { defaultDir, hash, newToken } from './store.mjs';

export const GROUPS = ['A', 'B', 'C', 'P'];
export const STUDY_OF_GROUP = { A: '2a', B: '2a', C: '2a', P: '2b' };
// Stored statuses. "in progress" and "completed" are read from the person's session, not stored.
export const STATUSES = ['imported', 'invited', 'signed in', 'in progress', 'completed', 'withdrawn', 'excluded', 'bounced', 'revoked'];
const CODE_MIN = 10, LOCK_MIN = 15, MAX_WRONG = 5, MAX_SENDS = 3, SEND_WINDOW_MIN = 15;
export const REMIND_GAP_DAYS = 3, MAX_REMINDERS = 2;

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS people (
  id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL, first_name TEXT NOT NULL DEFAULT '', last_name TEXT NOT NULL DEFAULT '',
  organisation TEXT NOT NULL DEFAULT '', study TEXT NOT NULL, group_reported TEXT NOT NULL, group_verified TEXT, verify_reason TEXT,
  status TEXT NOT NULL DEFAULT 'imported', launch_optin INTEGER NOT NULL DEFAULT 0, invited_at INTEGER, reminded_at INTEGER,
  reminder_count INTEGER NOT NULL DEFAULT 0, last_login_at INTEGER, notes TEXT NOT NULL DEFAULT '', invite_hash TEXT UNIQUE,
  mail_id TEXT, mail_status TEXT, debriefed_at INTEGER, created_by TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS otps (email TEXT PRIMARY KEY, code_hash TEXT, expires_at INTEGER, attempts INTEGER NOT NULL DEFAULT 0, locked_until INTEGER, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS otp_sends (email TEXT NOT NULL, at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS link (person_id INTEGER PRIMARY KEY REFERENCES people(id) ON DELETE CASCADE, session_id INTEGER UNIQUE NOT NULL, session_code TEXT);
CREATE TABLE IF NOT EXISTS exclusions (pattern TEXT PRIMARY KEY, reason TEXT NOT NULL DEFAULT '');
`;
export const normEmail = (e) => String(e ?? '').trim().toLowerCase();
export const validEmail = (e) => /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[a-z]{2,}$/i.test(e) && e.length <= 254;
const clip = (s, n = 80) => String(s ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);

export function openIdentity({ dir = defaultDir(), memory = false } = {}) {
  const home = join(dir, 'identity');
  if (!memory) { mkdirSync(home, { recursive: true, mode: 0o700 }); try { chmodSync(home, 0o700); } catch {} }
  const db = new DatabaseSync(memory ? ':memory:' : join(home, 'people.db'));
  if (!memory) try { chmodSync(join(home, 'people.db'), 0o600); } catch {}
  db.exec(SCHEMA);
  // The key for code hashes. A copy of people.db alone cannot be used to test six-digit codes.
  const keyFile = join(home, 'otp.key');
  const key = memory ? randomBytes(32) : existsSync(keyFile) ? readFileSync(keyFile) : (() => { const k = randomBytes(32); writeFileSync(keyFile, k, { mode: 0o600 }); return k; })();
  const codeHash = (email, code) => createHmac('sha256', key).update(email + '|' + code).digest('hex');
  const q = (sql) => db.prepare(sql);
  const tx = (f) => { db.exec('BEGIN IMMEDIATE'); try { const r = f(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } };

  const api = {
    // ---- exclusions: whole email addresses, or a domain written as @domain or domain ----
    excludedBy(email) {
      const e = normEmail(email), dom = e.split('@')[1] || '';
      for (const x of q('SELECT pattern, reason FROM exclusions').all()) { const p = x.pattern; if (p === e || p === '@' + dom || p === dom || (p.startsWith('@') && dom.endsWith('.' + p.slice(1))) || (!p.includes('@') && dom.endsWith('.' + p))) return x.reason || 'on the exclusion list'; }
      return null;
    },
    exclusions() { return q('SELECT pattern, reason FROM exclusions ORDER BY pattern').all(); },
    previewExclusions(rows) {
      const ok = [], errors = [], seen = new Set();
      rows.forEach((r, i) => { const p = normEmail(r.pattern ?? r.email ?? r.domain), reason = clip(r.reason, 200); if (!p) return errors.push({ row: i + 2, error: 'No email address or domain.' }); if (!(validEmail(p) || /^@?[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(p))) return errors.push({ row: i + 2, value: p, error: 'Not an email address or a domain.' }); if (seen.has(p)) return errors.push({ row: i + 2, value: p, error: 'Twice in this file.' }); seen.add(p); ok.push({ pattern: p, reason }); });
      return { ok, errors };
    },
    addExclusions(list) { const ins = q('INSERT INTO exclusions (pattern, reason) VALUES (?,?) ON CONFLICT(pattern) DO UPDATE SET reason = excluded.reason'); tx(() => list.forEach((x) => ins.run(x.pattern, x.reason))); return list.length; },

    // ---- people ----
    // Checks an upload. Nothing is saved here: the console shows this, and saves only on Confirm (commitImport).
    previewImport(rows) {
      const valid = [], errors = [], seen = new Set();
      rows.forEach((r, i) => {
        const row = i + 2, email = normEmail(r.email), group = String(r.group ?? '').trim().toUpperCase(), study = String(r.study ?? '').trim().toLowerCase() || STUDY_OF_GROUP[group];
        const err = (error) => errors.push({ row, email, error });
        if (!validEmail(email)) return err('Not a valid email address.');
        if (!GROUPS.includes(group)) return err(`Unknown group "${clip(r.group, 10)}". Use A, B, C or P.`);
        if (study !== STUDY_OF_GROUP[group]) return err(`Group ${group} belongs to Study ${STUDY_OF_GROUP[group]}, not "${clip(r.study, 10)}".`);
        if (seen.has(email)) return err('This email address is in the file twice.');
        seen.add(email);
        if (q('SELECT 1 FROM people WHERE email = ?').get(email)) return err('Already in the system.');
        const why = api.excludedBy(email); if (why) return err('On the exclusion list: ' + why);
        valid.push({ row, email, first_name: clip(r.first_name), last_name: clip(r.last_name), organisation: clip(r.organisation, 120), group, study });
      });
      return { valid, errors };
    },
    commitImport(rows, by, now = Date.now()) {
      const { valid, errors } = api.previewImport(rows);
      const ins = q('INSERT INTO people (email, first_name, last_name, organisation, study, group_reported, created_by, created_at) VALUES (?,?,?,?,?,?,?,?)');
      tx(() => valid.forEach((p) => ins.run(p.email, p.first_name, p.last_name, p.organisation, p.study, p.group, by, now)));
      return { saved: valid.length, errors };
    },
    addPerson(p, by, now = Date.now()) { const r = api.commitImport([p], by, now); return r.saved ? { ok: true, id: api.byEmail(p.email).id } : { error: r.errors[0]?.error || 'Not saved.' }; },
    byEmail(email) { return q('SELECT * FROM people WHERE email = ?').get(normEmail(email)) || null; },
    byId(id) { return q('SELECT * FROM people WHERE id = ?').get(Number(id)) || null; },
    byInvite(token) { return token ? q('SELECT * FROM people WHERE invite_hash = ?').get(hash(token)) || null : null; },
    all() { return q('SELECT p.*, l.session_id, l.session_code FROM people p LEFT JOIN link l ON l.person_id = p.id ORDER BY p.id').all(); },
    // Name, organisation and notes can change at any time; the email address only before the first sign-in.
    edit(id, f) {
      const p = api.byId(id); if (!p) return { error: 'No such person.' };
      const set = {};
      for (const k of ['first_name', 'last_name']) if (f[k] != null) set[k] = clip(f[k]);
      if (f.organisation != null) set.organisation = clip(f.organisation, 120);
      if (f.notes != null) set.notes = clip(f.notes, 1000);
      if (f.email != null && normEmail(f.email) !== p.email) {
        if (p.last_login_at) return { error: 'The email address cannot change after the first sign-in.' };
        const e = normEmail(f.email); if (!validEmail(e)) return { error: 'Not a valid email address.' };
        if (api.byEmail(e)) return { error: 'That email address is already in the system.' };
        set.email = e;
      }
      const keys = Object.keys(set); if (!keys.length) return { ok: true, changed: [] };
      q(`UPDATE people SET ${keys.map((k) => k + ' = ?').join(', ')} WHERE id = ?`).run(...keys.map((k) => set[k]), p.id);
      return { ok: true, changed: keys };
    },
    // Group before a place is taken: the reported group simply changes. After: see verifyGroup.
    setGroup(id, group) { group = String(group).toUpperCase(); if (!GROUPS.includes(group)) return { error: 'Use A, B, C or P.' }; q('UPDATE people SET group_reported = ?, study = ? WHERE id = ?').run(group, STUDY_OF_GROUP[group], Number(id)); return { ok: true }; },
    verifyGroup(id, group, reason) { group = String(group).toUpperCase(); if (!GROUPS.includes(group)) return { error: 'Use A, B, C or P.' }; q('UPDATE people SET group_verified = ?, verify_reason = ? WHERE id = ?').run(group, clip(reason, 300), Number(id)); return { ok: true }; },
    setStatus(id, status) { q('UPDATE people SET status = ? WHERE id = ?').run(status, Number(id)); },
    setOptin(id, on) { q('UPDATE people SET launch_optin = ? WHERE id = ?').run(on ? 1 : 0, Number(id)); },
    // A new invitation link each time one is sent; only its hash is kept.
    newInvite(id) { const t = newToken(); q('UPDATE people SET invite_hash = ? WHERE id = ?').run(hash(t), Number(id)); return t; },
    noteMail(id, kind, r, now = Date.now()) {
      const sent = r.status === 'sent';
      if (kind === 'invitation' && sent) q("UPDATE people SET invited_at = ?, status = CASE WHEN status = 'imported' THEN 'invited' ELSE status END WHERE id = ?").run(now, id);
      if (kind === 'reminder' && sent) q('UPDATE people SET reminded_at = ?, reminder_count = reminder_count + 1 WHERE id = ?').run(now, id);
      if (kind === 'debrief' && sent) q('UPDATE people SET debriefed_at = ? WHERE id = ?').run(now, id);
      q("UPDATE people SET mail_id = ?, mail_status = ?, status = CASE WHEN ? THEN 'bounced' ELSE status END WHERE id = ?").run(r.id || null, `${kind}: ${r.status}`, sent ? 0 : 1, id);
    },

    // ---- the join between a person and a session ----
    linkOf(personId) { return q('SELECT * FROM link WHERE person_id = ?').get(Number(personId)) || null; },
    personOfSession(sessionId) { const l = q('SELECT person_id FROM link WHERE session_id = ?').get(Number(sessionId)); return l ? api.byId(l.person_id) : null; },
    personOfCode(code) { const l = q('SELECT person_id FROM link WHERE session_code = ?').get(String(code)); return l ? api.byId(l.person_id) : null; },
    setLink(personId, sessionId) { q('INSERT INTO link (person_id, session_id) VALUES (?,?) ON CONFLICT(person_id) DO UPDATE SET session_id = excluded.session_id').run(Number(personId), Number(sessionId)); },
    setLinkCode(sessionId, code) { q('UPDATE link SET session_code = ? WHERE session_id = ?').run(code, Number(sessionId)); },
    signedIn(id, now = Date.now()) { q("UPDATE people SET last_login_at = ?, status = CASE WHEN status IN ('imported','invited','bounced') THEN 'signed in' ELSE status END WHERE id = ?").run(now, Number(id)); },

    // ---- sign-in codes ----
    // Returns { code } to send, or { limited } when this address has had three codes in 15 minutes.
    issueCode(email, now = Date.now()) {
      const e = normEmail(email);
      return tx(() => {
        q('DELETE FROM otp_sends WHERE at < ?').run(now - SEND_WINDOW_MIN * 60000);
        if (q('SELECT COUNT(*) AS n FROM otp_sends WHERE email = ?').get(e).n >= MAX_SENDS) return { limited: true };
        const code = String(randomInt(0, 1000000)).padStart(6, '0');
        q('INSERT INTO otp_sends (email, at) VALUES (?,?)').run(e, now);
        // A new code replaces the old one but keeps the count of wrong tries and any lock.
        q('INSERT INTO otps (email, code_hash, expires_at, attempts, created_at) VALUES (?,?,?,0,?) ON CONFLICT(email) DO UPDATE SET code_hash = excluded.code_hash, expires_at = excluded.expires_at, created_at = excluded.created_at').run(e, codeHash(e, code), now + CODE_MIN * 60000, now);
        return { code };
      });
    },
    // 'ok', 'locked', or 'bad' (wrong, used or expired: the caller says the same thing for all three).
    checkCode(email, code, now = Date.now()) {
      const e = normEmail(email), c = String(code ?? '').replace(/\D/g, '');
      return tx(() => {
        const o = q('SELECT * FROM otps WHERE email = ?').get(e);
        if (o?.locked_until && o.locked_until > now) return 'locked';
        if (!o || !o.code_hash || o.expires_at <= now || c.length !== 6) { if (o) api._wrong(o, now); return o && o.attempts + 1 >= MAX_WRONG ? 'locked' : 'bad'; }
        const ok = timingSafeEqual(Buffer.from(codeHash(e, c), 'hex'), Buffer.from(o.code_hash, 'hex'));
        if (!ok) { api._wrong(o, now); return o.attempts + 1 >= MAX_WRONG ? 'locked' : 'bad'; }
        q('UPDATE otps SET code_hash = NULL, attempts = 0, locked_until = NULL WHERE email = ?').run(e);   // used once
        return 'ok';
      });
    },
    _wrong(o, now) { const n = o.attempts + 1; q('UPDATE otps SET attempts = ?, locked_until = ?, code_hash = CASE WHEN ? THEN NULL ELSE code_hash END WHERE email = ?').run(n >= MAX_WRONG ? 0 : n, n >= MAX_WRONG ? now + LOCK_MIN * 60000 : o.locked_until, n >= MAX_WRONG ? 1 : 0, o.email); },

    // ---- end of retention: deletes every join and every personal field. study.db is not touched. ----
    destroyLinks() {
      return tx(() => {
        const links = Number(q('DELETE FROM link').run().changes);
        const people = Number(q("UPDATE people SET email = 'deleted-' || id, first_name = '', last_name = '', organisation = '', notes = '', invite_hash = NULL, mail_id = NULL").run().changes);
        q('DELETE FROM otps').run(); q('DELETE FROM otp_sends').run();
        return { links, people };
      });
    },
    path: memory ? ':memory:' : join(home, 'people.db'),
    close() { db.close(); },
  };
  return api;
}
