// deploy/aws/pull.sh and the nightly raw export (11 Dec addendum, Part H), against a fake bucket folder and a stand-in
// for the aws command. Nothing touches AWS.
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, existsSync, copyFileSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { openStore } from '../server/store.mjs';
import { exportAll } from '../server/export-all.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..'), PULL = join(ROOT, 'deploy/aws/pull.sh');
const sha = (f) => createHash('sha256').update(readFileSync(f)).digest('hex');
let n = 0; const test = (name, f) => { f(); n++; console.log('pass  ' + name); };
const T = mkdtempSync(join(tmpdir(), 'p2pull-'));

// A stand-in for `aws s3 ls` and `aws s3 cp` that reads a folder laid out like the bucket.
const fakeAws = join(T, 'aws');
writeFileSync(fakeAws, `#!/bin/bash
# fake aws: s3 ls s3://<bucket>/<prefix>/ and s3 cp s3://<bucket>/<key> <file>, from $FAKE_BUCKET
[ "$1" = s3 ] || exit 9
uri() { echo "\${1#s3://*/}"; }
case "$2" in
  ls) d="$FAKE_BUCKET/$(uri "$3")"; [ -d "$d" ] || exit 1; for f in "$d"*; do [ -f "$f" ] && echo "2027-01-01 01:30:00 $(wc -c < "$f" | tr -d ' ') $(basename "$f")"; done ;;
  cp) src="$FAKE_BUCKET/$(uri "$3")"; [ -f "$src" ] || exit 1; cp "$src" "$4" ;;
  *) exit 9 ;;
esac
`); chmodSync(fakeAws, 0o755);

// What the server's backup.sh would have put in the bucket: a study.db copy and the raw export made from it, each with .sha256.
function bucket(name) {
  const B = join(T, name); mkdirSync(join(B, 'backups'), { recursive: true }); mkdirSync(join(B, 'exports'), { recursive: true });
  const dir = mkdtempSync(join(tmpdir(), 'p2pulldb-')), store = openStore({ dir }); store.createSession('2a', Date.UTC(2027, 0, 1));
  const work = mkdtempSync(join(tmpdir(), 'p2pullw-')), stamp = '2027-01-01-0130';
  copyFileSync(join(dir, 'study.db'), join(work, `study-${stamp}.db`)); execFileSync('gzip', ['-9', join(work, `study-${stamp}.db`)]);
  exportAll(store, join(work, `export-${stamp}`)); execFileSync('tar', ['-czf', join(work, `export-${stamp}.tar.gz`), '-C', work, `export-${stamp}`]);
  for (const [pre, f] of [['backups', `study-${stamp}.db.gz`], ['exports', `export-${stamp}.tar.gz`]]) {
    copyFileSync(join(work, f), join(B, pre, f)); writeFileSync(join(B, pre, f + '.sha256'), `${sha(join(work, f))}  ${f}\n`);
  }
  // an older pair, to check that the latest is taken
  writeFileSync(join(B, 'backups', 'study-2026-12-31-0130.db.gz'), 'old'); writeFileSync(join(B, 'backups', 'study-2026-12-31-0130.db.gz.sha256'), 'x  old\n');
  return { B, stamp };
}
const pull = (B, dest) => spawnSync('bash', [PULL, dest, 'test-bucket'], { env: { ...process.env, PHASE2_AWS_CLI: fakeAws, FAKE_BUCKET: B, AWS_REGION: 'af-south-1' }, encoding: 'utf8' });

test('the nightly raw export holds every file with a checksum list, keyed by session code, with no payment column', () => {
  const dir = mkdtempSync(join(tmpdir(), 'p2exp-')), store = openStore({ dir }); store.createSession('2a', Date.UTC(2027, 0, 1));
  const out = join(dir, 'x'), r = exportAll(store, out);
  for (const f of ['analysis.csv', 'people.csv', 'profile.csv', 'events.csv', 'exit.csv', 'codebook.csv']) assert.ok(r.files.includes(f) && existsSync(join(out, f)), f);
  const sums = readFileSync(join(out, 'SHA256SUMS'), 'utf8').trim().split('\n').map((l) => l.split(/\s+/));
  for (const [h, f] of sums) assert.equal(sha(join(out, f)), h, f);
  assert.ok(!/bank|account_number|email|first_name/i.test(readFileSync(join(out, 'people.csv'), 'utf8').split('\n')[0]));
});
test('pull.sh downloads the latest backup and export, checks them, and writes a manifest', () => {
  const { B, stamp } = bucket('good'), dest = join(T, 'out-good'), r = pull(B, dest);
  assert.equal(r.status, 0, r.stderr + r.stdout); assert.match(r.stdout, /encrypted drive/);
  const run = join(dest, readdirSync(dest)[0]), M = readFileSync(join(run, 'MANIFEST.txt'), 'utf8');
  assert.ok(M.includes(`study-${stamp}.db.gz`) && M.includes(`export-${stamp}.tar.gz`) && M.includes(`export-${stamp}/analysis.csv`));
  assert.ok(M.includes(sha(join(run, `study-${stamp}.db.gz`))));
  assert.ok(!existsSync(join(run, 'study-2026-12-31-0130.db.gz')));   // the latest only
});
test('pull.sh stops on a checksum mismatch, keeps nothing and writes no manifest', () => {
  const { B, stamp } = bucket('bad'), f = join(B, 'exports', `export-${stamp}.tar.gz`);
  writeFileSync(f, Buffer.concat([readFileSync(f), Buffer.from('tampered')]));
  const dest = join(T, 'out-bad'), r = pull(B, dest);
  assert.notEqual(r.status, 0); assert.match(r.stderr, /checksum mismatch/);
  const left = existsSync(dest) ? readdirSync(dest) : []; assert.equal(left.length, 0);
});
test('pull.sh stops when a file inside the export does not match its checksum list', () => {
  const { B, stamp } = bucket('inner'), w = mkdtempSync(join(tmpdir(), 'p2inner-')), f = join(B, 'exports', `export-${stamp}.tar.gz`);
  execFileSync('tar', ['-xzf', f, '-C', w]); writeFileSync(join(w, `export-${stamp}`, 'analysis.csv'), 'changed\n');
  execFileSync('tar', ['-czf', f, '-C', w, `export-${stamp}`]); writeFileSync(f + '.sha256', `${sha(f)}  export-${stamp}.tar.gz\n`);
  const dest = join(T, 'out-inner'), r = pull(B, dest);
  assert.notEqual(r.status, 0); assert.match(r.stderr, /inside the export: analysis.csv/);
  assert.equal((existsSync(dest) ? readdirSync(dest) : []).length, 0);
});
console.log('\n' + n + ' pull tests passed');
