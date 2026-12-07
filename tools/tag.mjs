// Freezes a build (6 Dec). The folder is not a git repository, so a tag is a folder in releases/:
// a copy of dist/ as built, and a SHA-256 checksum of every source file. A name can be used once;
// any change after a tag needs a new name. Run: node tools/tag.mjs <name> [summary-file]
// Check a folder against a tag later: node tools/tag.mjs --verify <name>
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const SKIP = new Set(['releases', 'archive', 'node_modules', 'dist', '.DS_Store']);
const walk = (dir) => readdirSync(dir).filter((f) => !SKIP.has(f) && !f.startsWith('.')).flatMap((f) => { const p = join(dir, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
const sums = () => Object.fromEntries(walk(root).map((p) => [relative(root, p), createHash('sha256').update(readFileSync(p)).digest('hex')]).sort(([a], [b]) => a.localeCompare(b)));

const [flag, name0] = process.argv.slice(2);
if (flag === '--verify') {
  const t = JSON.parse(readFileSync(join(root, 'releases', name0, 'checksums.json'), 'utf8')), now = sums();
  const changed = Object.keys({ ...t.files, ...now }).filter((k) => t.files[k] !== now[k]);
  console.log(changed.length ? `Changed since ${name0}:\n  ${changed.join('\n  ')}` : `No source file has changed since ${name0}.`);
  process.exit(changed.length ? 1 : 0);
}
const name = flag;
if (!name || !/^[a-z0-9][a-z0-9.-]+$/.test(name)) { console.error('Give a tag name, e.g. pilot-candidate-2026-12-06'); process.exit(1); }
const out = join(root, 'releases', name);
if (existsSync(out)) { console.error(`releases/${name} exists. A tag is never overwritten; use a new name.`); process.exit(1); }
mkdirSync(out, { recursive: true });
cpSync(join(root, 'dist'), join(out, 'dist'), { recursive: true });
const files = sums();
const dist = Object.fromEntries(readdirSync(join(out, 'dist')).filter((f) => statSync(join(out, 'dist', f)).isFile()).map((f) => [f, createHash('sha256').update(readFileSync(join(out, 'dist', f))).digest('hex')]));
writeFileSync(join(out, 'checksums.json'), JSON.stringify({ tag: name, at: new Date().toISOString(), files, dist }, null, 1));
const summary = name0 && existsSync(name0) ? readFileSync(name0, 'utf8') : '';
writeFileSync(join(out, 'TAG.md'), `# ${name}\n\nTagged ${new Date().toISOString()}. ${Object.keys(files).length} source files and ${Object.keys(dist).length} built files have checksums in \`checksums.json\`.\n\nChange nothing after this tag without a new version. Check the folder against it: \`node tools/tag.mjs --verify ${name}\`.\n\n${summary}`);
console.log(`Tagged ${name}: ${Object.keys(files).length} source files, ${Object.keys(dist).length} built files, in releases/${name}/`);
