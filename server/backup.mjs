// A consistent copy of study.db, or of identity/people.db, while the server keeps running (SQLite's own backup, safe with WAL).
//   node server/backup.mjs <file>            study.db
//   node server/backup.mjs <file> --people   identity/people.db (10 Dec): sent to its own place in S3 under its own key
// deploy/aws/backup.sh runs this nightly, compresses the copies and sends them to S3 encrypted.
// The payment file is never backed up: bank details are deleted once people are paid, and a backup would bring them back.
import { DatabaseSync, backup } from 'node:sqlite';
import { join } from 'node:path';
import { defaultDir } from './store.mjs';

const out = process.argv[2], people = process.argv.includes('--people');
if (!out) { console.error('Use: node server/backup.mjs <file> [--people]'); process.exit(1); }
const db = new DatabaseSync(people ? join(defaultDir(), 'identity', 'people.db') : join(defaultDir(), 'study.db'), { readOnly: true });
const pages = await backup(db, out);
const copy = new DatabaseSync(out, { readOnly: true });
const ok = copy.prepare('PRAGMA integrity_check').get();
const n = copy.prepare(`SELECT COUNT(*) AS n FROM ${people ? 'people' : 'sessions'}`).get().n;
copy.close(); db.close();
if (Object.values(ok)[0] !== 'ok') { console.error('The copy failed its integrity check.'); process.exit(1); }
console.log(`backed up ${pages} pages, ${n} ${people ? 'people' : 'sessions'}, to ${out}`);
