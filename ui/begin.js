// While nothing plays, the top of home helps: the very first time it asks where you listen, later it offers to open that app.
import { now, on, emit, invoke } from './core.js';
import * as sp from './spotify.js';

const $ = id => document.getElementById(id);
const APPS = {
  spotify: { name: 'Spotify', url: 'spotify:', web: 'https://open.spotify.com/' },
  youtube: { name: 'YouTube Music', url: 'https://music.youtube.com/' },
};
/* The first start is a page of its own. Older copies have a view saved already, so an update never asks. */
if (!localStorage.view) { localStorage.first = '1'; localStorage.view = 'home'; }
export const first = () => localStorage.first === '1';

let step = first() ? 'ask' : 'idle', lost = false; // step: idle, ask or wait. lost: that app is not on this PC
const app = () => APPS[localStorage.playIn];
/** The words for the top of home, or null when the song has it. */
export function words() {
  if (step === 'ask') return ['Where do you listen?', 'Halftone follows your music. No login, no Premium.'];
  if (step === 'wait') return !app() ? ['Play any song', 'In any app or browser tab. Halftone finds it by itself.']
    : lost ? [`${app().name} did not open`, 'It works in your browser too.'] : ['Now play any song', `Press play in ${app().name}. Halftone joins in by itself.`];
  return now.title ? null : ['Nothing is playing', 'Start a song in any player, and it shows up here.'];
}

function button(text, act, main) { const b = document.createElement('button'); b.type = 'button'; b.textContent = text; b.className = main ? 'do' : ''; b.onclick = act; return b; }
function acts() {
  const go = id => button(`Open ${APPS[id].name}`, () => choose(id), true), again = text => button(text, () => to('ask'));
  if (step === 'ask') return [button(first() ? 'Look around first' : 'Never mind', () => to('idle'))];
  if (step === 'wait') return [...lost ? [button(`Open ${app().name} in the browser`, () => choose(localStorage.playIn, true), true)] : [], again('Choose again')];
  if (now.title || (sp.spotify.user && (sp.here.ready || sp.here.start))) return []; // with Spotify connected, Halftone itself is the player
  return app() ? [go(localStorage.playIn), again('Another app')] : [go('spotify'), go('youtube')];
}
let shown = '';
function paint() {
  const state = [step, lost, !!now.title, localStorage.playIn, sp.spotify.user && (sp.here.ready || !!sp.here.start)].join(); if (state === shown) return; shown = state; // songs report several times a second
  document.body.classList.toggle('first', first());
  $('choices').hidden = step !== 'ask'; $('begin-wait').hidden = step !== 'wait' || lost; $('begin-acts').replaceChildren(...acts());
}
function to(next) { step = next; if (next === 'idle') delete localStorage.first; shown = ''; paint(); emit('begin'); }
async function choose(id, web) {
  localStorage.playIn = id; lost = false; to('wait'); if (!id) return;
  try { await invoke('open', { url: web ? APPS[id].web : APPS[id].url }); } catch { if (step === 'wait') { lost = !!APPS[id].web && !web; to('wait'); } }
}
for (const b of $('choices').children) b.onclick = () => choose(b.value);
on('now', () => {
  if (now.playing && now.title && step !== 'idle') { const fresh = first(); to('idle'); if (fresh) emit('first-song'); }
  paint();
});
on('player', paint); on('spotify', paint); paint();
