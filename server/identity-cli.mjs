// The identity store on the server itself:
//   npm run identity -- destroy-link    after the retention date in settings.json (identity.retentionDate): deletes
//                                       every join between a person and a session, and every name, email address,
//                                       organisation and note. study.db is not touched. It cannot be undone, so it asks
//                                       you to type DESTROY first. Logged in the audit log.
//   npm run identity -- count           how many people are held, by status (no names)
import { createInterface } from 'node:readline';
import { openStore } from './store.mjs';
import { openIdentity } from './identity.mjs';
import { SET } from '../engine/config.js';

const [cmd, ...rest] = process.argv.slice(2);
const ask = (q) => new Promise((ok) => { const rl = createInterface({ input: process.stdin, output: process.stdout }); rl.question(q, (a) => { rl.close(); ok(a); }); });
const store = openStore(), identity = openIdentity();
try {
  if (cmd === 'destroy-link') {
    const until = Date.parse(SET.identity?.retentionDate || '');
    if (!Number.isFinite(until)) throw new Error('settings.json identity.retentionDate is not set.');
    if (Date.now() < until) throw new Error(`The retention date (${SET.identity.retentionDate}) has not passed. Nothing was deleted.`);
    const n = identity.all().length;
    const a = rest.includes('--yes-i-am-sure') ? 'DESTROY' : await ask(`This deletes the link between ${n} people and their sessions, and every name and email address, for good. study.db is kept. Type DESTROY to go on: `);
    if (a.trim() !== 'DESTROY') { console.log('Nothing was deleted.'); }
    else { const r = identity.destroyLinks(); store.audit('server', 'identity destroyed after the retention date', `${r.links} links and ${r.people} people's personal fields deleted`); console.log(`Deleted ${r.links} links and the personal fields of ${r.people} people. study.db is unchanged.`); }
  } else if (cmd === 'count') {
    const by = {}; for (const p of identity.all()) by[p.status] = (by[p.status] || 0) + 1; console.log(by);
  } else console.log('Use: npm run identity -- destroy-link  |  count');
} catch (e) { console.error(e.message); process.exitCode = 1; } finally { identity.close(); store.close(); }
