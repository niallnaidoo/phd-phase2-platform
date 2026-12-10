// Joins the source files into self-contained HTML pages. No libraries, no outside requests.
// Three builds from one source (5 Dec, production readiness):
//   dist/participant.html   the live study only: no reviewer bar, console, simulated data or sealed ratings. Served by the study server.
//   dist/console.html       the live researcher console (sign-in, invitations, payments, exports). Served by the study server.
//   dist/Phase 2 Experiment Platform.html and dist/artifact.html   the reviewer prototype, as before, with its grey bar.
// Each page holds only the files its entry file imports, in the order they need each other.
import { participantGuard, settingsGuard } from './tools/guard.mjs';
import { existsSync, readFileSync as rd, writeFileSync, mkdirSync } from 'node:fs';
const root = new URL('.', import.meta.url), f = (p) => rd(new URL(p, root), 'utf8'), font = (p) => rd(new URL(p, root)).toString('base64');
const strip = (s) => s.replace(/^import .*$/gm, '').replace(/^export (const|let|function|async function)/gm, '$1');
// a JSON file imported by a module (settings, content) is written into it as a constant
const json = (s, p) => s.replace(/^import (\w+) from '([^']+\.json)' with \{ type: 'json' \};$/gm, (_, name, rel) => `const ${name}=${JSON.stringify(JSON.parse(rd(new URL(rel, new URL(p, root)), 'utf8')))};`);
// The files an entry needs, each after the files it imports.
function order(entry) {
  const seen = new Set(), out = [];
  const visit = (p) => { if (seen.has(p)) return; seen.add(p); for (const m of f(p).matchAll(/^import \{[^}]*\} from '([^']+\.js)';$/gm)) visit(new URL(m[1], new URL(p, root)).href.slice(root.href.length)); out.push(p); };
  visit(entry); return out;
}
// In the participant page, code marked /*<reviewer>*/ ... /*</reviewer>*/ is left out (the grey bar and its actions).
const bundle = (entry, mode) => order(entry).map((p) => { const src = json(mode === 'participant' ? f(p).replace(/\/\*<reviewer>\*\/[\s\S]*?\/\*<\/reviewer>\*\//g, '') : f(p), p); const names = [...src.matchAll(/^export (?:const|let|function|async function) ([\w$]+)/gm)].map((m) => m[1]); const imps = [...src.matchAll(/^import \{([^}]*)\} from/gm)].flatMap((m) => m[1].split(',').map((x) => x.trim())).filter(Boolean); return `(()=>{ // ${p}\n${imps.length ? `const {${[...new Set(imps)].join(',')}}=M;\n` : ''}${p === 'ui/console.js' ? `const DATA=${f('engine/simdata.json')};\n` : ''}${strip(src)}\nObject.assign(M,{${names.join(',')}});})();`; }).join('\n');
const uri = (p, type) => `data:${type};base64,${font(p)}`;
const has = (p) => existsSync(new URL(p, root));
const face = (w, file) => `@font-face{font-family:"Montserrat P2";font-weight:${w};font-display:block;src:url(data:font/woff2;base64,${font('fonts/' + file)}) format("woff2")}`;
const narration = has('media/manifest.json') ? JSON.parse(f('media/manifest.json')) : null;
const style = `<style>${face(400, 'Montserrat-Regular.woff2')}${face(700, 'Montserrat-Bold.woff2')}\n${f('ui/app.css')}</style>`;
const logo = uri('media/gsb-logo.png', 'image/png');
// The reviewer page carries its media inside it, so it works as one emailed file. The live page fetches media from the server.
const inline = { logo, clips: narration ? Object.fromEntries(narration.page.map((c) => [c.id, uri('media/voice/' + c.file, c.type)])) : {}, video: has('media/tutorial.mp4') ? font('media/tutorial.mp4') : '', cues: narration?.cues || [], voice: narration?.voice || '' };
const served = { logo, clips: narration ? Object.fromEntries(narration.page.map((c) => [c.id, '/media/voice/' + c.file])) : {}, video: has('media/tutorial.mp4') ? '1' : '', videoUrl: has('media/tutorial.mp4') ? '/media/tutorial.mp4' : '', cues: narration?.cues || [], voice: narration?.voice || '' };
const script = (mode, assets, entry) => `<script>'use strict';const M={MODE:${JSON.stringify(mode)}};M.ASSETS=${JSON.stringify(assets)};\n${bundle(entry, mode)}\n</script>`;
const doc = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="robots" content="noindex"><title>${title}</title><style>[hidden]{display:none!important}</style>${style}</head><body>${body}</body></html>`;

mkdirSync(new URL('dist/', root), { recursive: true });
const reviewer = `<meta charset="utf-8">\n<meta name="claude:viewport-fit-sides" content="cover">\n<title>Phase 2 Experiment Platform</title>\n${style}\n<header class="shell"><div class="wrap"><b>Phase 2 platform</b><span class="tag">Prototype, no real data</span><nav id="nav" aria-label="Sections"></nav></div></header>\n<div id="app"></div>\n${script('reviewer', inline, 'ui/main.js')}\n`;
writeFileSync(new URL('dist/artifact.html', root), reviewer);
writeFileSync(new URL('dist/Phase 2 Experiment Platform.html', root), `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><style>[hidden]{display:none!important}</style></head><body>${reviewer}</body></html>`);
const text = JSON.parse(f('content/study-text.json'));
participantGuard(JSON.parse(f('settings.json'))); // throws: no ratings or ticks before Lock in
settingsGuard(JSON.parse(f('settings.json')));      // throws: email sign-in with no way to send the code, or a malformed lock
const participant = doc(text.studyName, `<div id="app"></div><noscript><p style="padding:24px">This study needs JavaScript. Please turn it on, or use another browser.</p></noscript>${script('participant', served, 'ui/participant.js')}`);
writeFileSync(new URL('dist/participant.html', root), participant);
writeFileSync(new URL('dist/console.html', root), doc('Researcher console', `<div id="app"></div>${script('console', { logo: '', clips: {}, video: '', cues: [] }, 'ui/admin.js')}`));

// Placeholders still in use: fine for testing, not for fieldwork.
const settings = JSON.parse(f('settings.json')), evidence = JSON.parse(f('content/evidence.json'));
const exitScen = JSON.parse(f('content/exit-scenarios.json'));
const left = [settings.placeholder && 'settings.json (rand amounts, quotas)', evidence.placeholder && 'content/evidence.json (evidence texts)', JSON.parse(f('content/next-steps.json')).placeholder && 'content/next-steps.json (next steps, until Phase 1)', settings.auth === 'otp' && JSON.parse(f('content/email-text.json')).placeholder && 'content/email-text.json (email wording, for ethics)', text.placeholder && 'content/study-text.json (consent, ethics reference, contact, payment form)', settings.exitModule !== false && exitScen.placeholder && 'content/exit-scenarios.json (exit module scenarios, until Phase 1)', 'engine/design.js (Phase 1 profiles are generated stand-ins)'].filter(Boolean);
const kb = (s) => Math.round(Buffer.byteLength(s) / 1024) + ' KB';
console.log(`built: reviewer ${kb(reviewer)}, participant ${kb(participant)}, console ${kb(rd(new URL('dist/console.html', root), 'utf8'))}`);
for (const leak of ['simdata', 'data-do="fill"', 'Reviewer controls', 'renderConsole', 'tourstart', 'Tour guide', 'REV.bar']) if (participant.includes(leak)) { console.error(`participant build holds reviewer code (${leak})`); process.exitCode = 1; }
if (left.length) console.log('Placeholders still in use (not ready for fieldwork):\n  - ' + left.join('\n  - '));
// Every page's script must at least parse; a broken page is never left in dist/ silently.
for (const file of ['participant.html', 'console.html', 'artifact.html']) { const h = rd(new URL('dist/' + file, root), 'utf8'), js = h.slice(h.indexOf("<script>'use strict';") + 8, h.lastIndexOf('</script>')); try { new Function(js); } catch (e) { console.error(`dist/${file}: the script does not parse (${e.message})`); process.exitCode = 1; } }
// Budget as context (6 Dec): print the balance of the rebuilt design, so a change of seed or levels shows here.
{
  const { buildDesign, budgetReport } = await import('./engine/design.js');
  const { SEED } = await import('./engine/config.js');
  const R = budgetReport(buildDesign(SEED));
  if (R) {
    const c = (o) => `${o.tight || 0}/${o.ample || 0}`;
    for (const [sid, x] of Object.entries(R.byStudy)) console.log(`budget per pair, Study ${sid} (tight/ample per set): ${x.sets.map(c).join(' ')}; largest correlation with any attribute: ${x.largest.feature} r=${x.largest.r.toFixed(3)}`);
    // Study 2a must stay under 0.15. Study 2b's 24 pairs are too few for that: 0.167 is the best any 3/3 split of its sets reaches (checked exhaustively, 6 Dec).
    if (Math.abs(R.byStudy['2a'].largest.r) >= 0.15 || Math.abs(R.byStudy['2b']?.largest.r ?? 0) > 0.17 || !R.sameInPair || !R.checksAndPracticeDefault) { console.error('budget balance not met'); process.exitCode = 1; }
  }
}
