// A tiny headless-browser driver (Chrome DevTools protocol), used to check screens and to film the tutorial.
import { spawn } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir, homedir } from 'node:os';
import { join } from 'node:path';
export async function openBrowser(width = 1280, height = 720) {
  const root = join(homedir(), 'Library/Caches/ms-playwright');
  const dir = readdirSync(root).filter((d) => d.startsWith('chromium_headless_shell')).sort().at(-1);
  const exe = join(root, dir, 'chrome-headless-shell-mac-arm64/chrome-headless-shell');
  const prof = mkdtempSync(join(tmpdir(), 'p2-'));
  const p = spawn(exe, ['--remote-debugging-port=0', `--user-data-dir=${prof}`, '--hide-scrollbars', `--window-size=${width},${height}`, '--autoplay-policy=no-user-gesture-required', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  const ws0 = await new Promise((ok, no) => { let b = ''; p.stderr.on('data', (d) => { b += d; const m = b.match(/ws:\/\/\S+/); if (m) ok(m[0]); }); p.on('exit', () => no(new Error(b))); });
  const list = await (await fetch(ws0.replace('ws:', 'http:').replace(/\/devtools.*/, '/json'))).json();
  const ws = new WebSocket(list.find((t) => t.type === 'page').webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r));
  let id = 0; const wait = new Map(), errors = [];
  ws.onmessage = (m) => { const j = JSON.parse(m.data); if (j.id) { wait.get(j.id)?.(j); wait.delete(j.id); } else if (j.method === 'Runtime.exceptionThrown') errors.push(j.params.exceptionDetails.exception?.description || j.params.exceptionDetails.text); };
  const cmd = (method, params = {}) => new Promise((r) => { wait.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
  await cmd('Page.enable'); await cmd('Runtime.enable'); await cmd('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  const evaluate = async (expression) => { const r = await cmd('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }); if (r.result.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description); return r.result.result.value; };
  return { cmd, evaluate, errors, size: (w, h) => cmd('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false }),
    go: async (url) => { await cmd('Page.navigate', { url }); await new Promise((r) => setTimeout(r, 900)); },
    shot: async (format = 'png', quality) => Buffer.from((await cmd('Page.captureScreenshot', { format, quality })).result.data, 'base64'),
    close: async () => { ws.close(); p.kill(); await new Promise((r) => setTimeout(r, 300)); try { rmSync(prof, { recursive: true, force: true }); } catch {} } };
}
