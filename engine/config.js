// A study is a configuration, not a separate build. Every number lives in settings.json (C10).
import SETTINGS from '../settings.json' with { type: 'json' };

// keys that start with _ are notes for people, not settings
const clean = (o) => (Array.isArray(o) ? o.map(clean) : o && typeof o === 'object' ? Object.fromEntries(Object.entries(o).filter(([k]) => !k.startsWith('_')).map(([k, v]) => [k, clean(v)])) : o);
export const SET = clean(SETTINGS);
// Main study or pilot (design review item 2). A reviewer can switch it on one computer (stored as p2.phase).
// Never in the participant page: there the phase comes from settings.json only.
const stored = typeof M !== 'undefined' && M.MODE === 'participant' ? null : (() => { try { return JSON.parse(globalThis.localStorage?.getItem('p2.phase') ?? 'null'); } catch { return null; } })();
export const PHASE = stored === 'pilot' || stored === 'main' ? stored : SET.phase || 'main';
if (PHASE === 'pilot' && SET.pilot?.money) Object.assign(SET, { trCue: true, payPerProfile: true, mirror: 'break' });
if (PHASE === 'pilot' && SET.pilot?.tools) Object.assign(SET, { toolsBefore: true, toolsOnOpen: true });
// Part A6 (6 Dec): with the agreement, no screen before the review shows earnings, pay per technology or which one pays more.
if ((SET.bankMode || 'agreement') === 'agreement') Object.assign(SET, { bankMode: 'agreement', trCue: false, payPerProfile: false, ...(SET.mirror === 'break' ? { mirror: 'end' } : {}) });
export const SEED = SET.seed;
export const DIMS = ['stakeholder', 'resource', 'regulatory', 'evidence', 'fit'];
export const REWARD = SET.reward;
export const STUDIES = SET.studies;
// Core factor (final proposal): the health-system-value reward arm. Switching it off leaves one arm, which is not the method.
if (SET.hsvArm === false) for (const s of Object.values(STUDIES)) s.arms = ['unrewarded'];
export const PAY = SET.pay;
export const QUOTA = SET.quota;
