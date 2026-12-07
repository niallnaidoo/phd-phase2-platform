import { $, store } from './core.js';
import { setEvidence } from '../engine/content.js';
import { render } from './study.js';
import { mediaReset } from './media.js';
import { voiceReset } from './voice.js';
import { renderConsole } from './console.js';
import { renderHome, renderChecks, renderDecisions } from './pages.js';
import { renderStart } from './tour.js';
// evidence texts loaded on the Console Setup tab stay in use on this device until reset
const kept = store.get('evidence'); if (kept && !setEvidence(kept.data, kept.name).ok) store.del('evidence');
const VIEWS = { start: ['Start here', renderStart], home: ['Overview', renderHome], study: ['Take the study', render], console: ['Console', renderConsole], checks: ['Checks', renderChecks], decisions: ['Decisions', renderDecisions] };
function route() { document.body.classList.remove('full'); voiceReset(); mediaReset(); const v = VIEWS[location.hash.slice(1)] ? location.hash.slice(1) : 'start'; $('#nav').innerHTML = Object.entries(VIEWS).map(([k, [l]]) => `<a href="#${k}" ${k === v ? 'aria-current="page"' : ''}>${l}</a>`).join(''); scrollTo(0, 0); VIEWS[v][1](); }
addEventListener('hashchange', route); route();
