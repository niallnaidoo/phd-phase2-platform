// The full raw export, written to a folder, from a copy of study.db (11 Dec addendum, Part H).
//   node server/export-all.mjs <study.db copy> <out folder>
// deploy/aws/backup.sh runs it nightly on the copy it has just made, so the export and the backup describe the same moment.
// The files are the ones a superadmin downloads from the console: keyed by session code, never a name, an email or a
// payment detail (study.db holds none of them). A checksums file lists the sha256 of each file.
import { mkdtempSync, copyFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { openStore } from './store.mjs';
import { analysisCsv, peopleCsv, profileCsv, eventsCsv, exitCsv, codebookCsv } from './admin-api.mjs';

export function exportAll(store, out) {
  mkdirSync(out, { recursive: true, mode: 0o700 });
  const S = store.allSessions();
  const files = { 'analysis.csv': () => analysisCsv(S), 'people.csv': () => peopleCsv(S), 'profile.csv': () => profileCsv(S), 'events.csv': () => eventsCsv(S, (id) => store.events(id)), 'exit.csv': () => exitCsv(S), 'codebook.csv': () => codebookCsv() };
  const sums = [];
  for (const [name, make] of Object.entries(files)) { const text = make(); writeFileSync(join(out, name), text, { mode: 0o600 }); sums.push(`${createHash('sha256').update(text).digest('hex')}  ${name}`); }
  writeFileSync(join(out, 'SHA256SUMS'), sums.join('\n') + '\n', { mode: 0o600 });
  return { files: Object.keys(files), sessions: S.length };
}

if (fileURLToPath(import.meta.url) === process.argv[1]) {
  const [src, out] = process.argv.slice(2);
  if (!src || !out) { console.error('Use: node server/export-all.mjs <study.db copy> <out folder>'); process.exit(1); }
  // Open the copy in a throw-away folder, so nothing is written next to the live database.
  const tmp = mkdtempSync(join(tmpdir(), 'p2export-'));
  try {
    copyFileSync(src, join(tmp, 'study.db'));
    const store = openStore({ dir: tmp }), r = exportAll(store, out);
    console.log(`raw export: ${r.files.length} files, ${r.sessions} sessions, to ${out}`);
  } finally { rmSync(tmp, { recursive: true, force: true }); }
}
