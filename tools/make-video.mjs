// Films the tutorial from the real screens, so it always matches the platform. Run narrate.mjs and build.mjs first.
import { openBrowser } from './browser.mjs';
import { readFileSync, writeFileSync, rmSync, mkdtempSync } from 'node:fs';
import { execFileSync, spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
const path = (p) => fileURLToPath(new URL('../' + p, import.meta.url));
const m = JSON.parse(readFileSync(path('media/manifest.json'))), FPS = 12;
const b = await openBrowser(1280, 720), tmp = mkdtempSync(join(tmpdir(), 'p2v-')), silent = join(tmp, 'v.mp4');
const enc = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', '-', '-c:v', 'libx264', '-preset', 'slow', '-tune', 'animation', '-crf', '24', '-pix_fmt', 'yuv420p', '-r', '24', silent], { stdio: ['pipe', 'inherit', 'inherit'] });
await b.go(new URL('../dist/Phase%202%20Experiment%20Platform.html', import.meta.url).href + '#study');
await b.evaluate(`(()=>{const s=document.createElement('style');s.textContent='.shell,.rev,.line,.taskfoot .link{display:none!important}.phead{padding-block:20px!important}.fade{animation:none!important}.board,.lost{transition:none!important}*,*::before,*::after{animation:none!important}.taskfoot span:last-child{display:none}*{caret-color:transparent!important}:focus-visible,:focus{outline:none!important}#cur{position:fixed;z-index:99;width:28px;height:28px;left:0;top:0;pointer-events:none}#clk{position:fixed;z-index:98;width:44px;height:44px;margin:-22px;border-radius:50%;background:rgba(0,159,227,.35);pointer-events:none;display:none}.mk{position:fixed;z-index:90;border:3px solid #009FE3;border-radius:10px;pointer-events:none}#card{position:fixed;inset:0;z-index:95;background:#000;color:#fff;display:none;flex-direction:column;justify-content:center;padding:0 120px;font:700 46px/1.2 var(--font)}#card::after{content:"";position:absolute;right:0;bottom:0;width:260px;height:260px;background:#009FE3;clip-path:polygon(100% 0,100% 100%,0 100%)}#card small{font:400 24px/1.4 var(--font);margin-top:20px}';document.head.append(s);
document.body.insertAdjacentHTML('beforeend','<svg id="cur" viewBox="0 0 28 28"><path d="M4 2v20l5.6-5 3.6 8.4 4-1.7-3.6-8.2H21z" fill="#111" stroke="#fff" stroke-width="1.8"/></svg><div id="clk"></div><div id="marks"></div><div id="card"></div>');
window.T={jump(v){const e=document.querySelector('#rv-jump');e.value=v;e.dispatchEvent(new Event('change',{bubbles:true}));scrollTo(0,0)},
 cur(x,y,c){const k=document.querySelector('#cur');k.style.transform='translate('+x+'px,'+y+'px)';const q=document.querySelector('#clk');q.style.display=c?'block':'none';q.style.left=x+'px';q.style.top=y+'px'},
 rect(sel){const r=[...document.querySelectorAll(sel)].map(e=>e.getBoundingClientRect());return [Math.min(...r.map(q=>q.left)),Math.min(...r.map(q=>q.top)),Math.max(...r.map(q=>q.right)),Math.max(...r.map(q=>q.bottom))]},
 mid(sel){const r=document.querySelector(sel).getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]},
 mark(sels,pad=4){document.querySelector('#marks').innerHTML=sels.map(s=>{const [a,b,c,d]=T.rect(s);return '<div class="mk" style="left:'+(a-pad)+'px;top:'+(b-pad)+'px;width:'+(c-a+2*pad)+'px;height:'+(d-b+2*pad)+'px"></div>'}).join('')},
 clear(){document.querySelector('#marks').innerHTML=''},
 card(t,s){const c=document.querySelector('#card');c.style.display=t?'flex':'none';c.innerHTML=t?t+'<small>'+s+'</small>':''}};T.jump('practice:scored')})()`);
let x = 640, y = 560, click = 0;
const ev = (s) => b.evaluate(s), mid = (sel) => ev(`T.mid(${JSON.stringify(sel)})`);
async function frames(n) { for (let i = 0; i < n; i++) { await ev(`T.cur(${x},${y},${click > 0})`); if (click) click--; const img = await b.shot('jpeg', 92); if (!enc.stdin.write(img)) await new Promise((r) => enc.stdin.once('drain', r)); } return n; }
async function move(sel, n = 9) { const [tx, ty] = await mid(sel), sx = x, sy = y; for (let i = 1; i <= n; i++) { const k = i / n, e = k * k * (3 - 2 * k); x = sx + (tx - sx) * e; y = sy + (ty - sy) * e; await frames(1); } return n; }
async function press(sel) { const n = await move(sel); click = 4; await ev(`document.querySelector(${JSON.stringify(sel)}).click()`); return n + await frames(4); }
const mark = (...s) => ev(`T.mark(${JSON.stringify(s)})`), clear = () => ev('T.clear()');
const rows = [3, 4, 5, 6, 7].map((r) => `.crit[style*="row:${r}"],.cell[style*="row:${r}"]`).join(',');
const S = {
  start: async () => { await ev("T.card('How to play','A short video')"); return 0; },
  sides: async () => { await ev("T.card('')"); await mark('.head.a', '.head.b'); let n = await frames(30); await clear(); n += await press('.kind[data-arg="0"]'); return n; },
  names: async () => { await mark('.crit:not(.last)'); let n = await frames(30); await clear(); n += await move('.crit[data-fixed=tr] .i'); click = 4; await ev("document.querySelector('.crit[data-fixed=tr] .i').dispatchEvent(new PointerEvent('pointerover',{bubbles:true}))"); return n + await frames(4); },
  fixed: async () => { await ev("document.querySelector('.phead').dispatchEvent(new PointerEvent('pointerover',{bubbles:true}))"); await mark('[data-fixed=tr]'); let n = await frames(26); await (await ev("!!document.querySelector('[data-fixed=bonus]')") ? mark('[data-fixed=tr]', '[data-fixed=bonus]', '[data-fixed=cost]') : mark('[data-fixed=tr]', '[data-fixed=cost]')); return n; },
  scores: async () => { await mark(rows); let n = await frames(48); await mark(rows, '.rbox'); return n; },
  open: async () => { await ev("T.jump('practice:narrative')"); await mark(rows); let n = await frames(34); await clear(); return n + await press('.cell.a [data-arg="evidence"]'); },
  choose: async () => { let n = await frames(20); n += await press('.adv.a input'); n += await frames(10); return n + await press('.adv.b input'); },
  confirm: async () => { let n = await press('#confirm'); return n + await frames(14); },
  // The agreement page of round 1, shown, then back to practice. Ticking shows how a line is confirmed; nothing is signed.
  agreement: async () => { await ev("T.card('');T.jump('intro:0')"); await mark('.agbox'); let n = await frames(30); await clear(); await ev("(() => { const l = document.querySelector('.agline'), w = +document.querySelector('.agt[data-k=' + l.id.slice(3) + ']').dataset.want; l.querySelectorAll('input[type=radio]')[w].dataset.film = '1'; })()"); n += await press('.agline input[data-film]'); n += await frames(10); await ev("T.jump('practice:scored')"); return n; },
  strip: async () => { await mark('.strip'); return 0; },
  shelf: async () => { await mark('.head.b', '#shelf'); return frames(20); },
  card: async () => { await clear(); await mark('.cell.nx'); let n = await frames(16); n += await press('[data-do=nextpick]'); n += await frames(6); n += await press('.chips.lv [data-do=nexttarget]:nth-child(2)'); n += await frames(6); if (await ev("!!document.querySelector('.pick')")) n += await press('.pick'); return n; },
  end: async () => { await clear(); await ev("T.card('Practice comes next','Two turns, not paid')"); return 0; },
};
let total = 0, t = 0;
for (const sc of m.scenes) { const used = await S[sc.id](); t += sc.hold; const want = Math.round(t * FPS) - total; if (used > want) console.log('scene too long:', sc.id, used, want); total += used + await frames(Math.max(0, want - used)); }
enc.stdin.end(); await new Promise((r) => enc.on('close', r)); console.log('errors', b.errors); await b.close();
// place every line exactly at its scene start
const ins = m.scenes.flatMap((x) => ['-i', path('media/voice/v-' + x.id + '.m4a')]);
const fx = m.scenes.map((x, i) => `[${i + 1}:a]adelay=${Math.round(x.start * 1000)}:all=1[a${i}]`).join(';') + ';' + m.scenes.map((_, i) => `[a${i}]`).join('') + `amix=inputs=${m.scenes.length}:normalize=0,apad=whole_dur=${t}[out]`;
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', silent, ...ins, '-filter_complex', fx, '-map', '0:v', '-map', '[out]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '64k', '-movflags', '+faststart', path('media/tutorial.mp4')]);
rmSync(tmp, { recursive: true, force: true });
console.log(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration,size', '-of', 'csv=p=0', path('media/tutorial.mp4')]).toString().trim(), 'scenes', t.toFixed(1));
