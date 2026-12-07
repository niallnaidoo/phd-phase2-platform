// Makes the voice-over. Uses ElevenLabs when a key is saved, otherwise a temporary computer voice on this Mac.
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { ATTR, PAGE_LINES, TUTORIAL } from '../engine/content.js';
import { DIMS } from '../engine/config.js';
import { findKey } from '../server/server.mjs';
const root = new URL('../media/', import.meta.url).pathname.replace(/%20/g, ' ').replace(/%7E/gi, '~'), dir = root + 'voice/';
rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
const key = findKey(), voiceName = process.env.ELEVENLABS_VOICE_NAME || 'Victoria';
// The voice (7 Dec): Niall's ElevenLabs voice called Victoria, found by name in his account; ELEVENLABS_VOICE_ID overrides it.
async function findVoice() {
  if (process.env.ELEVENLABS_VOICE_ID) return process.env.ELEVENLABS_VOICE_ID;
  const r = await fetch('https://api.elevenlabs.io/v2/voices?page_size=100&search=' + encodeURIComponent(voiceName), { headers: { 'xi-api-key': key } });
  if (!r.ok) throw new Error('ElevenLabs answered ' + r.status + ' when listing voices');
  const v = (await r.json()).voices || [], hit = v.find((x) => x.name.toLowerCase() === voiceName.toLowerCase()) || v.find((x) => x.name.toLowerCase().startsWith(voiceName.toLowerCase()));
  if (!hit) throw new Error(`No voice called ${voiceName} in this ElevenLabs account. Add it to My Voices, or set ELEVENLABS_VOICE_ID.`);
  console.log('Voice:', hit.name, hit.voice_id); return hit.voice_id;
}
const voiceId = key ? await findVoice() : '';
const VOICE = { stability: 0.55, similarity_boost: 0.8, style: 0.1, use_speaker_boost: true, speed: 0.95 };
const page = [['intro', PAGE_LINES.intro], ...['tr', ...DIMS, 'cost'].map((k) => [k, `${ATTR[k].name}. ${ATTR[k].help}`]), ['higher', PAGE_LINES.higher], ['scored', PAGE_LINES.scored], ['narrative', PAGE_LINES.narrative]];
const ff = (...a) => execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...a]);
async function speak(id, text, prev = '', next = '') {
  const raw = dir + id + (key ? '.raw.mp3' : '.raw.aiff'), out = dir + id + '.m4a';
  if (key) {
    const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}?output_format=mp3_44100_128`, { method: 'POST', headers: { 'xi-api-key': key, 'content-type': 'application/json' }, body: JSON.stringify({ text, model_id: 'eleven_multilingual_v2', voice_settings: VOICE, previous_text: prev || undefined, next_text: next || undefined }) });
    if (!r.ok) throw new Error('ElevenLabs answered ' + r.status); writeFileSync(raw, Buffer.from(await r.arrayBuffer()));
  } else execFileSync('say', ['-v', 'Tessa', '-r', '165', '-o', raw, text]);
  ff('-i', raw, '-af', 'loudnorm=I=-18:TP=-2,aresample=44100,apad=pad_dur=0.35', '-ac', '1', '-c:a', 'aac', '-b:a', '56k', '-movflags', '+faststart', out); rmSync(raw);
  return Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', out]));
}
const m = { voice: key ? 'ElevenLabs, ' + voiceName : 'Tessa (temporary)', page: [], scenes: [], cues: [] };
for (const [id, text] of page) m.page.push({ id, text, file: id + '.m4a', type: 'audio/mp4', secs: await speak(id, text) });
let t = 0; for (const [i, [id, text]] of TUTORIAL.entries()) { const secs = await speak('v-' + id, text, TUTORIAL[i - 1]?.[1], TUTORIAL[i + 1]?.[1]), hold = secs + 0.5; m.scenes.push({ id, text, secs, start: t, hold }); m.cues.push({ start: t, end: t + hold - 0.15, text }); t += hold; }
writeFileSync(root + 'manifest.json', JSON.stringify(m, null, 1)); console.log(m.voice, 'page', m.page.reduce((s, c) => s + c.secs, 0).toFixed(1) + 's', 'video', t.toFixed(1) + 's');
