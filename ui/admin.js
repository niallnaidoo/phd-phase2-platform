// The live researcher console. Reads real data from the server; what each person sees depends on their role.
import { $, $$, esc, rand, actions } from './core.js';
import { pathsPanels, personView, pairView, PATHS_NOTE } from './paths-view.js';
import { timingPanels, pilotPanels } from './report-view.js';
import { exitPanels } from './exit-view.js';

let me = null, tab = 'overview', msg = '', made = null, shown = {}, pstudy = '2a', pcode = '', pbud = 'all', ppair = '';
const TABS = { overview: 'Fieldwork', invites: 'Invitations', payments: 'Payments', export: 'Exports', withdraw: 'Withdrawals', paths: 'Decision paths', timing: 'Timing', pilot: 'Pilot report', audit: 'Audit log' };
const api = async (path, body) => {
  const r = await fetch('/api/admin/' + path, body ? { method: 'POST', headers: { 'content-type': 'application/json', 'x-phase2': '1' }, body: JSON.stringify(body) } : { cache: 'no-store' });
  let j = {}; try { j = await r.json(); } catch {}
  if (r.status === 401 && path !== 'login') { me = null; draw(); }
  return { status: r.status, ok: r.ok, ...j };
};
const when = (t) => (t ? new Date(t).toLocaleString('en-ZA', { dateStyle: 'medium', timeStyle: 'short' }) : '');
const table = (cols, rows) => `<div class="scroll"><table><thead><tr>${cols.map((c) => `<th${c.n ? ' class="n"' : ''}>${c.h}</th>`).join('')}</tr></thead><tbody>${rows.length ? rows.join('') : `<tr><td colspan="${cols.length}" class="mute">Nothing yet.</td></tr>`}</tbody></table></div>`;
const note = () => (msg ? `<p class="msg" role="alert">${esc(msg)}</p>` : '');

async function body() {
  if (tab === 'overview') {
    const r = await api('overview'); if (!r.ok) return note();
    return `<section class="card stack"><h2>Places by group</h2><p class="small mute">Working: started and holding a place. A place is freed if a session is unfinished after the time set in settings.json.</p>${table([{ h: 'Study' }, { h: 'Group' }, { h: 'Finished', n: 1 }, { h: 'Working', n: 1 }, { h: 'Cap', n: 1 }, { h: 'Floor', n: 1 }, { h: 'Finished by arm' }, { h: 'Withdrew', n: 1 }, { h: 'Timed out', n: 1 }, { h: 'Turned away (full)', n: 1 }],
      r.strata.map((s) => `<tr><td>${s.study}</td><td><b>${s.stratum}</b> <span class="small mute">${esc(s.label)}</span></td><td class="n"><b>${s.finished}</b></td><td class="n">${s.active}</td><td class="n">${s.cap ?? 'none'}</td><td class="n">${s.floor ?? ''}</td><td>${Object.entries(s.arms).map(([a, n]) => `${a} ${n}`).join(', ')}</td><td class="n">${s.withdrawn}</td><td class="n">${s.expired}</td><td class="n">${s.full}</td></tr>`))}</section>
      <section class="card stack"><h2>Session length by rating frequency</h2><p class="small mute">Finished sessions, median minutes from taking a place to finishing. Every: ratings and ticks on every after-Lock-in card. Quarter: on 1 card in 4. Shows whether rating on every turn is affordable.</p>${table([{ h: 'Study' }, { h: 'Rating frequency' }, { h: 'Finished', n: 1 }, { h: 'Median minutes', n: 1 }], (r.lengths || []).map((x) => `<tr><td>${x.study}</td><td>${x.freq === 'quarter' ? '1 turn in 4' : 'Every turn'}</td><td class="n">${x.n}</td><td class="n">${x.median ?? '<span class="mute">none yet</span>'}</td></tr>`))}</section>`;
  }
  if (tab === 'invites') {
    const r = await api('invites');
    const fresh = made ? `<section class="card stack" style="border-color:#0086C0"><h2>New links, shown once</h2><p class="small">Copy or download them now. Only a fingerprint of each link is kept, so they cannot be shown again.</p><textarea class="field" readonly rows="6" id="newlinks">${esc(made.map((m) => `${location.origin}/?t=${m.token}`).join('\n'))}</textarea><div class="row"><button class="btn sm" data-do="dlinks">Download as CSV</button><button class="btn sm" data-do="donelinks">I have saved them</button></div></section>` : '';
    return `${fresh}<section class="card stack"><h2>Make invitation links</h2><p class="small mute">One use per link for named people. More uses for a class or mailing list: each person then gets a personal link that resumes their session.</p>
      <form class="row" style="flex-wrap:wrap;gap:12px;align-items:end" onsubmit="return false"><label class="stack gap8"><span class="small">Study</span><select class="field" id="iv-study"><option value="2a">2a</option><option value="2b">2b</option></select></label><label class="stack gap8"><span class="small">How many links</span><input class="field" id="iv-n" type="number" min="1" max="500" value="1"></label><label class="stack gap8"><span class="small">Uses per link</span><input class="field" id="iv-uses" type="number" min="1" max="1000" value="1"></label><label class="stack gap8"><span class="small">Label (no names)</span><input class="field" id="iv-label" maxlength="80" placeholder="for example: MBA class, 2a pilot"></label><button class="btn main" data-do="mklinks">Make links</button></form>${note()}</section>
      <section class="card stack"><h2>Links made</h2>${table([{ h: 'No.' }, { h: 'Study' }, { h: 'Label' }, { h: 'Used', n: 1 }, { h: 'Finished', n: 1 }, { h: 'Made' }, { h: '' }], (r.invites || []).slice().reverse().map((i) => `<tr><td>${i.id}</td><td>${i.study}</td><td>${esc(i.label)}</td><td class="n">${i.uses} of ${i.max_uses}</td><td class="n">${i.finished}</td><td class="small">${when(i.created_at)} by ${esc(i.created_by)}</td><td>${i.revoked ? '<span class="mute">Stopped</span>' : `<button class="link" data-do="revoke" data-arg="${i.id}">Stop</button>`}</td></tr>`))}</section>`;
  }
  if (tab === 'payments') {
    const r = await api('payments');
    return `<section class="card stack"><h2>Who is owed</h2><p class="small mute">Bank details are opened one person at a time, and each opening is logged. Marking someone paid deletes their bank details for good.</p>${note()}
      ${table([{ h: 'Code' }, { h: 'Study' }, { h: 'Group' }, { h: 'Owed', n: 1 }, { h: 'Finished' }, { h: 'Bank details' }, { h: 'Paid' }], (r.owed || []).map((o) => `<tr><td><b>${o.code}</b></td><td>${o.study}</td><td>${o.stratum}</td><td class="n">${rand(o.owed, true)}</td><td class="small">${when(o.finished_at)}</td><td>${o.paid_at ? '<span class="mute">Deleted</span>' : !o.details ? '<span class="mute">Not given yet</span>' : shown[o.code] ? `<span class="small">${Object.entries(shown[o.code]).map(([k, v]) => `${esc(k)}: <b>${esc(v)}</b>`).join('<br>')}</span>` : `<button class="link" data-do="showpay" data-arg="${o.code}">Open</button>`}</td><td>${o.paid_at ? when(o.paid_at) : `<button class="btn sm" data-do="paid" data-arg="${o.code}">Mark paid</button>`}</td></tr>`))}</section>`;
  }
  if (tab === 'export') {
    const files = [['analysis.csv', 'Analysis file: one row per profile shown'], ['paths.csv', 'Decision paths: one row per locked-in choice (pilot, or main study once fieldwork is closed)'], ['paths-by-round.csv', 'Decision paths: one row per person and round'], ['exit.csv', 'Looking back (exit module): one row per person, case and scenario'], ['people.csv', 'One row per person: status, times, pay, and every answer that is not a choice'], ['profile.csv', 'About you and your office: one row per person'], ['events.csv', 'Everything recorded, one row per event'], ['codebook.csv', 'What each column means']];
    return `<section class="card stack"><h2>Exports</h2><p class="small mute">From everything stored on the server. No payment details are in any file. Each download is logged.</p><ul class="stack gap8" style="padding-left:20px">${files.map(([f, l]) => `<li><a href="/api/admin/export/${f}" download>${f}</a> <span class="small mute">${l}</span></li>`).join('')}</ul></section>`;
  }
  if (tab === 'withdraw') return `<section class="card stack"><h2>Delete a person's data</h2><p class="small mute">When someone asks to withdraw, enter their code. Everything held for that code is deleted, including payment details. This cannot be undone.</p><form class="row" style="gap:12px;align-items:end" onsubmit="return false"><label class="stack gap8"><span class="small">Code</span><input class="field" id="wd-code" maxlength="12" autocomplete="off"></label><button class="btn" data-do="wdel">Delete</button></form>${note()}</section>`;
  if (tab === 'timing') { const r = await api('timing'); return r.ok ? timingPanels(r.timing, 'All finished sessions, pilot and main.') : note(); }
  if (tab === 'pilot') { const r = await api('pilot'); return r.ok ? pilotPanels(r.report) : note(); }
  if (tab === 'paths') {
    const S = await api('paths?study=' + pstudy); if (!S.ok) return note();
    const P = pcode ? await api(`paths/person?study=${pstudy}&code=${encodeURIComponent(pcode)}`) : null;
    const PR = ppair ? await api(`paths/pair?study=${pstudy}&pair=${encodeURIComponent(ppair)}`) : null;
    return `<section class="card stack"><h2>Decision paths</h2><p class="small mute">Finished sessions only: pilot sessions at any time, main-study sessions ${S.open.main ? 'now open (fieldwork closed)' : 'once fieldwork is closed'}.</p><div class="seg" role="group" aria-label="Study">${['2a', '2b'].map((k) => `<button class="btn sm" data-do="pstudy" data-arg="${k}" aria-pressed="${pstudy === k}">Study ${k}</button>`).join('')}</div>${PATHS_NOTE}</section>${pathsPanels(S, pbud)}${exitPanels(S.exit, 'Exit module: unpaid and exploratory.')}
      <section class="card stack"><div><h2>One person at a time</h2><p class="small mute">Each opening is logged. Research team only.</p></div><label class="stack gap8" style="max-width:320px"><span class="small">Person</span><select class="field" data-do="pcode"><option value="">Choose a person</option>${S.codes.map((c) => `<option value="${c.code}" ${pcode === c.code ? 'selected' : ''}>${c.code}, group ${esc(c.stratum)}, ${c.arm}${c.phase === 'pilot' ? ', pilot' : ''}</option>`).join('')}</select></label>${P && !P.ok ? `<p class="msg">${esc(P.error || '')}</p>` : ''}</section>${P?.ok ? personView(P, S.keys) : ''}
      <section class="card stack"><div><h2>Matched pairs</h2><p class="small mute">Two people with the same screens, one in each arm. ${S.pairs?.turns ? `Across ${S.pairs.pairs} pairs they chose differently on ${Math.round(S.pairs.share * 100)}% of ${S.pairs.turns} turns.` : ''} Each opening is logged.</p></div>${S.pairs?.keys?.length ? `<label class="stack gap8" style="max-width:320px"><span class="small">Pair</span><select class="field" data-do="ppair"><option value="">Choose a pair</option>${S.pairs.keys.map((k) => `<option value="${esc(k)}" ${ppair === k ? 'selected' : ''}>Group ${esc(k.split('|')[1])}, pair ${esc(k.split('|')[2])}</option>`).join('')}</select></label>` : '<p class="mute">No finished matched pairs yet.</p>'}${PR && !PR.ok ? `<p class="msg">${esc(PR.error || '')}</p>` : ''}</section>${PR?.ok ? pairView(PR, `Pair ${esc(ppair.split('|')[2])}: ${esc(PR.codes.join(' and '))}`) : ''}`;
  }
  if (tab === 'audit') { const r = await api('audit'); return `<section class="card stack"><h2>Audit log</h2>${table([{ h: 'When' }, { h: 'Who' }, { h: 'What' }, { h: 'Detail' }], (r.log || []).map((e) => `<tr><td class="small">${when(e.at)}</td><td>${esc(e.who)}</td><td>${esc(e.what)}</td><td>${esc(e.detail)}</td></tr>`))}</section>`; }
  return '';
}
async function draw() {
  const app = $('#app');
  if (!me) { const r = await api('me'); if (r.ok) me = r; }
  if (!me) { app.innerHTML = `<main class="wrap screen" id="screen"><div class="stack gap24 narrow"><h1>Researcher console</h1><form class="card stack" id="login" onsubmit="return false"><label class="stack gap8"><span class="small">Name</span><input class="field" id="lg-name" autocomplete="username"></label><label class="stack gap8"><span class="small">Password</span><input class="field" id="lg-pass" type="password" autocomplete="current-password"></label>${note()}<button class="btn main" data-do="login">Sign in</button></form></div></main>`; $('#lg-name').focus(); return; }
  if (!me.can.includes(tab)) tab = me.can[0];
  app.innerHTML = `<main class="wrap page stack gap24"><div class="row between"><div><h1>Researcher console</h1><p class="mute small">Signed in as ${esc(me.name)}, ${me.role}. <button class="link" data-do="logout">Sign out</button></p></div></div><nav class="seg" aria-label="Console sections">${me.can.map((t) => `<button class="btn sm" data-do="tab" data-arg="${t}" aria-pressed="${t === tab}">${TABS[t]}</button>`).join('')}</nav><div id="tabbody" class="stack gap24" aria-live="polite">Loading…</div></main>`;
  $('#tabbody').innerHTML = await body();
}
actions.login = async () => { const r = await api('login', { name: $('#lg-name').value, password: $('#lg-pass').value }); msg = r.ok ? '' : r.error || 'Could not sign in.'; me = null; draw(); };
actions.logout = async () => { await api('logout', {}); me = null; shown = {}; draw(); };
actions.tab = (t) => { tab = t; msg = ''; draw(); };
actions.pstudy = (k) => { pstudy = k; pcode = ''; ppair = ''; draw(); };
actions.pcode = (v) => { pcode = v; draw(); };
actions.ppair = (v) => { ppair = v; draw(); };
actions.pathbud = (l) => { pbud = l; draw(); };
actions.mklinks = async () => { const r = await api('invites', { study: $('#iv-study').value, count: +$('#iv-n').value, maxUses: +$('#iv-uses').value, label: $('#iv-label').value }); msg = r.ok ? '' : r.error; made = r.made || made; draw(); };
actions.donelinks = () => { made = null; draw(); };
actions.dlinks = () => { const csv = 'study,uses,label,link\r\n' + made.map((m) => [m.study, m.maxUses, `"${m.label.replace(/"/g, '""')}"`, `${location.origin}/?t=${m.token}`].join(',')).join('\r\n'); const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = 'phase2-links.csv'; a.click(); };
actions.revoke = async (id) => { if (!confirm('Stop this link? Nobody new can start with it. Sessions already started carry on.')) return; await api('invites/revoke', { id: +id }); draw(); };
actions.showpay = async (code) => { const r = await fetch('/api/admin/payments/details?code=' + encodeURIComponent(code), { cache: 'no-store' }).then((x) => x.json()); if (r.fields) shown[code] = r.fields; draw(); };
actions.paid = async (code) => { if (!confirm(`Mark ${code} as paid? Their bank details are deleted for good.`)) return; const r = await api('payments/paid', { code }); msg = r.ok ? '' : r.error; delete shown[code]; draw(); };
actions.wdel = async () => { const code = $('#wd-code').value.trim().toUpperCase(); if (!code || !confirm(`Delete everything held for ${code}? This cannot be undone.`)) return; const r = await api('withdraw', { code }); msg = r.ok ? `Deleted everything held for ${code}.` : r.error; draw(); };
document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.closest('#login')) actions.login(); });
draw();
