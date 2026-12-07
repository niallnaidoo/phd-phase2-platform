// Voice-over and tutorial video for "What you will see". The video opens for everyone; Continue works at once
// (8 Dec, Niall: no minimum, was 20 seconds, risk S21). The voice-over stays optional. Both are recorded.
import { $, actions } from './core.js';
import { ATTR, PAGE_LINES, TUTORIAL } from '../engine/content.js';
import { DIMS } from '../engine/config.js';

export const mediaHooks = { log() {}, seen() {} };
const A = M.ASSETS, ORDER = ['intro', 'tr', ...DIMS, 'cost', 'higher', 'scored', 'narrative'].filter((k) => A.clips[k]);
let audio = null, at = -1, video = false, url = '', seen = 0, best = 0, done = false;
const mmss = (s) => Math.floor(s / 60) + ':' + String(Math.round(s % 60)).padStart(2, '0');
const SPEAK = '<svg viewBox="0 0 18 18" aria-hidden="true"><path d="M2 6.5v5h3l4 3.5v-12L5 6.5z" fill="currentColor"/><path d="M11.5 6a4 4 0 0 1 0 6M13.5 3.5a7.5 7.5 0 0 1 0 11" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>';
const PLAY = '<svg viewBox="0 0 18 18" aria-hidden="true"><rect x="1" y="3" width="16" height="12" rx="2" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M7.2 6.2v5.6l4.6-2.8z" fill="currentColor"/></svg>';
const len = () => A.cues.at(-1)?.end || 0;
function inner() {
  if (!ORDER.length && !A.video) return '';
  return `<div class="media">${ORDER.length ? `<button type="button" class="btn" data-do="listen" aria-pressed="${at >= 0}">${SPEAK}${at >= 0 ? 'Stop the voice' : 'Listen to this page'}</button>` : ''}${A.video ? `<button type="button" class="btn" data-do="watch" aria-expanded="${video}">${PLAY}${video ? 'Close the video' : `Watch a short video (${mmss(len())})`}</button>` : ''}<span class="small mute">${at >= 0 ? `Part ${at + 1} of ${ORDER.length}` : 'Both are optional.'}</span></div>`;
}
export const mediaBox = () => `<div class="stack" id="media">${inner()}</div>`;
function paint() { const el = $('#media .media'); if (el) el.outerHTML = inner(); document.querySelectorAll('[data-line]').forEach((e) => { const on = at >= 0 && e.dataset.line === ORDER[at]; e.classList.toggle(e.tagName === 'TR' ? 'now' : 'now-p', on); if (on) e.scrollIntoView({ block: 'nearest' }); }); }
function stopVoice(why) { if (!audio) return; audio.onended = audio.onerror = null; audio.pause(); audio = null; if (at >= 0) mediaHooks.log('voice-over ' + why, why === 'finished' ? '' : `at part ${at + 1} of ${ORDER.length}`); at = -1; paint(); }
function play(i) {
  if (i >= ORDER.length) { at = ORDER.length - 1; return stopVoice('finished'); }
  at = i; audio ||= new Audio(); audio.src = A.clips[ORDER[i]];
  audio.onended = () => play(i + 1); audio.onerror = () => { stopVoice('failed'); };
  audio.play().catch((e) => { if (e.name !== 'AbortError' && audio) stopVoice('blocked'); }); paint();
}
function closeVideo() { if (!video) return; const v = $('#tut'); v?.pause(); mediaHooks.log('video closed', `watched up to ${mmss(seen)} of ${mmss(len())}`); $('#tutbox')?.remove(); if (url && !A.videoUrl) URL.revokeObjectURL(url); url = ''; video = false; paint(); }
export function mediaReset() { stopVoice('stopped'); closeVideo(); }
actions.listen = () => { if (at >= 0) return stopVoice('stopped'), $('[data-do=listen]')?.focus(); closeVideo(); mediaHooks.log('voice-over started'); play(0); $('[data-do=listen]')?.focus(); };
actions.watch = () => {
  if (video) return closeVideo(), $('[data-do=watch]')?.focus();
  stopVoice('stopped'); video = true; seen = 0; mediaHooks.log('video opened');
  url = A.videoUrl || URL.createObjectURL(new Blob([Uint8Array.from(atob(A.video), (c) => c.charCodeAt(0))], { type: 'video/mp4' }));   // participant build: a file on the server
  const box = document.createElement('div'); box.id = 'tutbox'; box.className = 'stack gap8';
  box.innerHTML = `<video id="tut" controls playsinline aria-label="Tutorial video"></video><details class="small"><summary>Read the words</summary><div class="stack gap8" style="padding-top:8px">${TUTORIAL.map(([, t]) => `<p>${t}</p>`).join('')}</div></details>`;
  $('#media').append(box); const v = $('#tut');
  const tr = v.addTextTrack('captions', 'English', 'en'); A.cues.forEach((c) => { const q = new VTTCue(c.start, c.end, c.text); q.line = -2; tr.addCue(q); }); tr.mode = 'showing';
  v.ontimeupdate = () => { if (!v.seeking) { seen = Math.max(seen, v.currentTime); best = Math.max(best, seen); mediaHooks.seen(best); } };
  v.onended = () => { done = true; mediaHooks.seen(Infinity); mediaHooks.log('video finished'); };
  let tried = false; v.onerror = () => { if (!tried) { tried = true; v.src = A.videoUrl ? A.videoUrl + '?retry' : 'data:video/mp4;base64,' + A.video; } else { done = true; mediaHooks.seen(Infinity); mediaHooks.log('video failed to play'); } };
  v.src = url; paint(); box.scrollIntoView({ block: 'nearest' }); v.play().catch(() => { v.muted = true; v.play().catch(() => {}); }); $('[data-do=watch]')?.focus();
};
// Seconds of the video watched on this page, at most; Infinity once it has finished or cannot play.
export const videoSeen = () => (done || !A.video ? Infinity : best);
// Opens the video on the page without a click. If the browser blocks sound, it plays muted with captions.
export function autoWatch() { if (!video && A.video) { mediaHooks.log('video opened by the page'); actions.watch(); } }
