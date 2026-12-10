// Storage. The only file that knows the data sits in SQLite (agreed 5 Dec: UCT virtual server + SQLite).
// Moving to PostgreSQL later means rewriting this file only; everything else calls the functions it returns.
//
// Two database files, kept apart on purpose (POPIA):
//   study.db     invitations, sessions, answers, events, console users, audit log. Never holds a name or bank detail.
//   payments.db  payment details only, keyed by the random session code. A row is deleted once the person is paid.
//
// Tokens (invitation links, session links, console logins) are stored as SHA-256 hashes, so a copy of the
// database alone cannot be used to open anyone's session.
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, chmodSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

// Default folder is outside iCloud, so study data never syncs to a personal cloud. On the AWS server PHASE2_DATA_DIR is /var/lib/phase2.
export const defaultDir = (env = process.env) => env.PHASE2_DATA_DIR || join(homedir(), '.phase2-data');
export const newToken = () => randomBytes(24).toString('base64url');   // 192 bits: cannot be guessed
export const hash = (s) => createHash('sha256').update(String(s)).digest('hex');

const STUDY_SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS invites (
  id INTEGER PRIMARY KEY, token_hash TEXT UNIQUE NOT NULL, study TEXT NOT NULL, max_uses INTEGER NOT NULL DEFAULT 1,
  uses INTEGER NOT NULL DEFAULT 0, label TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL, created_by TEXT NOT NULL DEFAULT '', revoked INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS sessions (
  id INTEGER PRIMARY KEY, token_hash TEXT UNIQUE NOT NULL, invite_id INTEGER REFERENCES invites(id), study TEXT NOT NULL,
  stratum TEXT, idx INTEGER, code TEXT UNIQUE, status TEXT NOT NULL DEFAULT 'started',
  rev INTEGER NOT NULL DEFAULT 0, state TEXT, owed INTEGER, pay TEXT,
  created_at INTEGER NOT NULL, placed_at INTEGER, updated_at INTEGER NOT NULL, finished_at INTEGER, paid_at INTEGER);
CREATE INDEX IF NOT EXISTS sessions_place ON sessions(study, stratum, status);
CREATE TABLE IF NOT EXISTS places (study TEXT NOT NULL, stratum TEXT NOT NULL, next INTEGER NOT NULL, PRIMARY KEY (study, stratum));
CREATE TABLE IF NOT EXISTS events (session_id INTEGER NOT NULL REFERENCES sessions(id) ON DELETE CASCADE, seq INTEGER NOT NULL, t INTEGER, at TEXT, type TEXT, detail TEXT, PRIMARY KEY (session_id, seq));
CREATE TABLE IF NOT EXISTS users (name TEXT PRIMARY KEY, role TEXT NOT NULL, salt TEXT NOT NULL, hash TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS logins (token_hash TEXT PRIMARY KEY, name TEXT NOT NULL REFERENCES users(name) ON DELETE CASCADE, expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS audit (id INTEGER PRIMARY KEY, at INTEGER NOT NULL, who TEXT NOT NULL, what TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS flags (key TEXT PRIMARY KEY, value TEXT NOT NULL, at INTEGER NOT NULL, who TEXT NOT NULL DEFAULT '');
`;
const PAY_SCHEMA = `
PRAGMA journal_mode = WAL;
CREATE TABLE IF NOT EXISTS payment_details (code TEXT PRIMARY KEY, fields TEXT NOT NULL, created_at INTEGER NOT NULL);
`;
export const ROLES = ['assistant', 'researcher', 'supervisor'];   // set on the server with npm run users
// superadmin (10 Dec) is never set by hand: it is exactly the email addresses in PHASE2_SUPERADMINS, signing in by emailed code.
// Their row here is named by a fingerprint of the address (superadmin-1a2b3c4d), so study.db still holds no email address.
export const ALL_ROLES = [...ROLES, 'superadmin'];

export function openStore({ dir = defaultDir(), memory = false } = {}) {
  if (!memory) { mkdirSync(join(dir, 'payments'), { recursive: true, mode: 0o700 }); try { chmodSync(dir, 0o700); chmodSync(join(dir, 'payments'), 0o700); } catch {} }
  const db = new DatabaseSync(memory ? ':memory:' : join(dir, 'study.db'));
  const pdb = new DatabaseSync(memory ? ':memory:' : join(dir, 'payments', 'payments.db'));
  db.exec(STUDY_SCHEMA); pdb.exec(PAY_SCHEMA);
  // 10 Dec: a corrected group after a place is taken (the arm and plan never change; exported as stratum_corrected).
  if (!db.prepare('PRAGMA table_info(sessions)').all().some((c) => c.name === 'stratum_corrected')) db.exec('ALTER TABLE sessions ADD COLUMN stratum_corrected TEXT');
  const q = (sql) => db.prepare(sql), pq = (sql) => pdb.prepare(sql);
  const tx = (f) => { db.exec('BEGIN IMMEDIATE'); try { const r = f(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } };
  const row = (s) => (s ? { ...s, state: s.state ? JSON.parse(s.state) : null, pay: s.pay ? JSON.parse(s.pay) : null } : null);

  const api = {
    // ---- invitations ----
    createInvites({ study, count = 1, maxUses = 1, label = '', by = '', now = Date.now() }) {
      return tx(() => Array.from({ length: count }, () => { const token = newToken(); q('INSERT INTO invites (token_hash, study, max_uses, label, created_at, created_by) VALUES (?,?,?,?,?,?)').run(hash(token), study, maxUses, label, now, by); return { token, study, maxUses, label }; }));
    },
    listInvites() { return q(`SELECT i.id, i.study, i.max_uses, i.uses, i.label, i.created_at, i.created_by, i.revoked,
      (SELECT COUNT(*) FROM sessions s WHERE s.invite_id = i.id AND s.status = 'finished') AS finished FROM invites i ORDER BY i.id`).all(); },
    revokeInvite(id) { return q('UPDATE invites SET revoked = 1 WHERE id = ?').run(id).changes; },
    // Opening an invitation. A single-use link always comes back to its one session (resume).
    // A link for many people (a class or a mailing list) starts a new session each time it is used up to max_uses;
    // each person then resumes with their own session link.
    openInvite(token, now = Date.now()) {
      return tx(() => {
        const inv = q('SELECT * FROM invites WHERE token_hash = ?').get(hash(token));
        if (!inv || inv.revoked) return { error: 'unknown' };
        if (inv.max_uses === 1) { const s = q('SELECT * FROM sessions WHERE invite_id = ?').get(inv.id); if (s) return { session: row(s), resumed: true }; }
        if (inv.uses >= inv.max_uses) return { error: 'used' };
        q('UPDATE invites SET uses = uses + 1 WHERE id = ?').run(inv.id);
        const sessionToken = inv.max_uses === 1 ? token : newToken();
        const id = q('INSERT INTO sessions (token_hash, invite_id, study, created_at, updated_at) VALUES (?,?,?,?,?)').run(hash(sessionToken), inv.id, inv.study, now, now).lastInsertRowid;
        return { session: row(q('SELECT * FROM sessions WHERE id = ?').get(id)), sessionToken, resumed: false };
      });
    },
    sessionByToken(token) { return row(q('SELECT * FROM sessions WHERE token_hash = ?').get(hash(token))); },
    sessionByCode(code) { return row(q('SELECT * FROM sessions WHERE code = ?').get(code)); },
    sessionById(id) { return row(q('SELECT * FROM sessions WHERE id = ?').get(Number(id))); },
    // Email sign-in (10 Dec): a session with no invitation link. The person's identity stays in people.db.
    createSession(study, now = Date.now()) { const token = newToken(); const id = Number(q('INSERT INTO sessions (token_hash, study, created_at, updated_at) VALUES (?,?,?,?)').run(hash(token), study, now, now).lastInsertRowid); return { id, token }; },
    // Each sign-in gives the session a new link token; an older one stops working.
    rotateToken(id) { const token = newToken(); q('UPDATE sessions SET token_hash = ? WHERE id = ?').run(hash(token), Number(id)); return token; },
    setStratumCorrected(id, group) { return Number(q('UPDATE sessions SET stratum_corrected = ? WHERE id = ?').run(group, Number(id)).changes); },

    // ---- places in line and quotas ----
    // Frees every place held longer than expiryMs by a session that did not finish (setting sessionExpiryHours).
    expire(expiryMs, now = Date.now()) {
      if (!Number.isFinite(expiryMs)) return 0;
      return Number(q("UPDATE sessions SET status = 'expired', updated_at = ? WHERE status = 'active' AND placed_at < ?").run(now, now - expiryMs).changes);
    },
    // Gives the session the next place in line for its study and stratum, unless the stratum is full.
    // Full means finished plus still-working people reach the cap. One transaction, so two people can never
    // get the same place, and a place number is never handed out twice.
    claimPlace(sessionId, stratum, { cap = Infinity, expiryMs = Infinity, now = Date.now(), plan }) {
      api.expire(expiryMs, now);
      return tx(() => {
        const s = q('SELECT * FROM sessions WHERE id = ?').get(sessionId);
        if (!s) return { error: 'unknown' };
        if (s.idx != null) return { index: s.idx, stratum: s.stratum, again: true };
        if (s.status !== 'started') return { error: s.status };
        const n = q("SELECT COUNT(*) AS n FROM sessions WHERE study = ? AND stratum = ? AND status IN ('active','finished')").get(s.study, stratum).n;
        if (n >= cap) return { full: true };
        const p = q('SELECT next FROM places WHERE study = ? AND stratum = ?').get(s.study, stratum), index = p ? p.next : 0;
        q('INSERT INTO places (study, stratum, next) VALUES (?,?,?) ON CONFLICT(study, stratum) DO UPDATE SET next = excluded.next').run(s.study, stratum, index + 1);
        const code = plan(index).code;
        q("UPDATE sessions SET stratum = ?, idx = ?, code = ?, status = 'active', placed_at = ?, updated_at = ? WHERE id = ?").run(stratum, index, code, now, now, sessionId);
        return { index, stratum, code };
      });
    },
    setStatus(sessionId, status, now = Date.now()) { return q('UPDATE sessions SET status = ?, updated_at = ? WHERE id = ?').run(status, now, sessionId).changes; },
    quotaCounts() { return q('SELECT study, stratum, status, COUNT(*) AS n FROM sessions WHERE stratum IS NOT NULL GROUP BY study, stratum, status').all(); },
    armCounts() { return q("SELECT study, stratum, json_extract(state, '$.plan.arm') AS arm, status, COUNT(*) AS n FROM sessions WHERE stratum IS NOT NULL GROUP BY 1,2,3,4").all(); },

    // ---- saving ----
    // state: the session without its event log. events: new events, numbered from `from`.
    saveState(sessionId, { rev, state, events = [], from = 0 }, now = Date.now()) {
      return tx(() => {
        const s = q('SELECT rev FROM sessions WHERE id = ?').get(sessionId);
        if (!s) return { error: 'unknown' };
        const ins = q('INSERT OR IGNORE INTO events (session_id, seq, t, at, type, detail) VALUES (?,?,?,?,?,?)');
        events.forEach((e, i) => ins.run(sessionId, from + i, Number(e.t) || 0, String(e.at || ''), String(e.type || '').slice(0, 80), String(e.detail ?? '').slice(0, 2000)));
        const nEvents = q('SELECT COUNT(*) AS n FROM events WHERE session_id = ?').get(sessionId).n;
        if (rev <= s.rev) return { rev: s.rev, stale: true, events: nEvents };   // an older or repeated save: events kept, state not rolled back
        q('UPDATE sessions SET rev = ?, state = ?, updated_at = ? WHERE id = ?').run(rev, JSON.stringify(state), now, sessionId);
        return { rev, events: nEvents };
      });
    },
    finish(sessionId, pay, now = Date.now()) { return q("UPDATE sessions SET status = 'finished', owed = ?, pay = ?, finished_at = ?, updated_at = ? WHERE id = ? AND status = 'active'").run(pay.total, JSON.stringify(pay), now, now, sessionId).changes; },
    eventCount(sessionId) { return q('SELECT COUNT(*) AS n FROM events WHERE session_id = ?').get(sessionId).n; },
    events(sessionId) { return q('SELECT seq, t, at, type, detail FROM events WHERE session_id = ? ORDER BY seq').all(sessionId); },
    allSessions() { return q('SELECT * FROM sessions ORDER BY id').all().map(row); },
    // Withdrawal: removes everything held for a code, including payment details. The audit log keeps only that it happened.
    deleteByCode(code) { const s = q('SELECT id FROM sessions WHERE code = ?').get(code); if (!s) return 0; pq('DELETE FROM payment_details WHERE code = ?').run(code); q('DELETE FROM events WHERE session_id = ?').run(s.id); return Number(q('DELETE FROM sessions WHERE id = ?').run(s.id).changes); },

    // ---- payment details (separate file) ----
    putPayment(code, fields, now = Date.now()) { pq('INSERT INTO payment_details (code, fields, created_at) VALUES (?,?,?) ON CONFLICT(code) DO UPDATE SET fields = excluded.fields, created_at = excluded.created_at').run(code, JSON.stringify(fields), now); },
    hasPayment(code) { return Boolean(pq('SELECT 1 FROM payment_details WHERE code = ?').get(code)); },
    getPayment(code) { const r = pq('SELECT fields FROM payment_details WHERE code = ?').get(code); return r ? JSON.parse(r.fields) : null; },
    // Marking someone paid deletes their payment details for good.
    markPaid(code, now = Date.now()) { const n = Number(q("UPDATE sessions SET paid_at = ? WHERE code = ? AND status = 'finished' AND paid_at IS NULL").run(now, code).changes); if (n) pq('DELETE FROM payment_details WHERE code = ?').run(code); return n; },
    owed() { return q("SELECT code, study, stratum, owed, finished_at, paid_at FROM sessions WHERE status = 'finished' ORDER BY finished_at").all().map((r) => ({ ...r, details: api.hasPayment(r.code) })); },

    // ---- console users ----
    addUser(name, role, password, now = Date.now()) {
      if (!ROLES.includes(role)) throw new Error('Role must be one of ' + ROLES.join(', '));
      if (String(password).length < 12) throw new Error('Use a password of at least 12 characters.');
      const salt = randomBytes(16).toString('hex');
      q('INSERT INTO users (name, role, salt, hash, created_at) VALUES (?,?,?,?,?) ON CONFLICT(name) DO UPDATE SET role = excluded.role, salt = excluded.salt, hash = excluded.hash').run(name, role, salt, scryptSync(password, salt, 32).toString('hex'), now);
    },
    ensureSuperadmin(name, now = Date.now()) { const salt = randomBytes(16).toString('hex'); q("INSERT INTO users (name, role, salt, hash, created_at) VALUES (?, 'superadmin', ?, ?, ?) ON CONFLICT(name) DO UPDATE SET role = 'superadmin'").run(name, salt, randomBytes(32).toString('hex'), now); },
    removeUser(name) { return q('DELETE FROM users WHERE name = ?').run(name).changes; },
    users() { return q('SELECT name, role, created_at FROM users ORDER BY name').all(); },
    checkPassword(name, password) {
      const u = q('SELECT * FROM users WHERE name = ?').get(String(name));
      const salt = u?.salt || 'x'.repeat(32), got = scryptSync(String(password), salt, 32), want = Buffer.from(u?.hash || '0'.repeat(64), 'hex');
      return u && timingSafeEqual(got, want) ? { name: u.name, role: u.role } : null;   // the same work is done for an unknown name
    },
    newLogin(name, ttlMs, now = Date.now()) { const token = newToken(); q('DELETE FROM logins WHERE expires_at < ?').run(now); q('INSERT INTO logins (token_hash, name, expires_at) VALUES (?,?,?)').run(hash(token), name, now + ttlMs); return token; },
    login(token, now = Date.now()) { return q('SELECT u.name, u.role FROM logins l JOIN users u ON u.name = l.name WHERE l.token_hash = ? AND l.expires_at > ?').get(hash(token), now) || null; },
    logout(token) { q('DELETE FROM logins WHERE token_hash = ?').run(hash(token)); },

    // ---- audit ----
    audit(who, what, detail = '', now = Date.now()) { q('INSERT INTO audit (at, who, what, detail) VALUES (?,?,?,?)').run(now, who, what, String(detail)); },
    // Switches set from the console (collection closed, outcome lock lifted for one code), each logged with who set it.
    setFlag(key, value, who, now = Date.now()) { q('INSERT INTO flags (key, value, at, who) VALUES (?,?,?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, at = excluded.at, who = excluded.who').run(key, String(value), now, who); },
    flag(key) { return q('SELECT value FROM flags WHERE key = ?').get(key)?.value ?? null; },
    auditLog(limit = 500) { return q('SELECT at, who, what, detail FROM audit ORDER BY id DESC LIMIT ?').all(limit); },

    close() { db.close(); pdb.close(); },
  };
  return api;
}
