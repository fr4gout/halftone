// The settings panel: everything you set once, plus the Spotify and Discord connections.
import { on, emit, nudge, setNudge, now, invoke, look, relook } from './core.js';
import * as sp from './spotify.js';
import { discord, refresh } from './discord.js';
import { refresh as resuggest } from './suggest.js';
import { opts, warm } from './stage.js';
import { DISCORD_ID } from './ids.js';

const $ = id => document.getElementById(id), box = $('settings');
export function openSettings() { if (!box.open) { paint(); box.showModal(); } }

const say = (id, text, bad) => { $(id).textContent = text; $(id).classList.toggle('bad', !!bad); };
const attempt = async (id, busy, work) => { say(id, busy); try { await work(); } catch (e) { say(id, e.message || String(e), true); } };

function radio(name, value, set) { for (const r of document.getElementsByName(name)) { r.checked = r.value === value; r.onchange = () => set(r.value); } }
const motion = () => { opts.hold = localStorage.camera === 'still'; };
radio('camera', localStorage.camera || 'drift', v => { localStorage.camera = v; motion(); }); motion();
radio('motion', localStorage.motion || '', v => { localStorage.motion = v; relook(); });
radio('body', look.shape, v => { localStorage.shape = v; relook(); });
radio('dots', look.dots, v => { localStorage.dots = v; relook(); });
const playIn = () => radio('playin', localStorage.playIn || '', v => { localStorage.playIn = v; }); playIn(); on('begin', playIn);
const widget = () => invoke('window', { action: 'widget-' + (localStorage.widget || 'desktop') });
radio('widget', localStorage.widget || 'desktop', v => { localStorage.widget = v; widget(); }); if (localStorage.wall !== '1') widget(); // with the wallpaper on, there is no widget to load
/* What starts with Windows: all of Halftone ("quiet"), only the wallpaper ("wall") or nothing. Windows keeps this one. */
let starts = '';
const boot = async set => {
  try { starts = await invoke('startup', { set }) || ''; $('boot').disabled = false; } catch { starts = ''; $('boot').disabled = true; }
  $('boot').checked = starts === 'quiet'; $('wall-boot').checked = !!starts; $('wall-boot').disabled = $('boot').disabled || starts === 'quiet'; // Halftone brings its wallpaper along
};
boot(null); $('boot').onchange = e => boot(e.target.checked ? 'quiet' : localStorage.wall === '1' ? 'wall' : ''); $('wall-boot').onchange = e => boot(e.target.checked ? 'wall' : '');
const paintWall = () => { $('wall-more').hidden = !$('wall-on').checked; $('wall-sides').hidden = localStorage.wallLook === 'cover'; };
const desk = on => attempt('wall-say', on ? 'Starting…' : 'Stopping…', async () => {
  try { await invoke('wallpaper', { on }); say('wall-say', on ? 'On, also when you close Halftone. It rests behind full-screen apps and games.' : 'Off. Your own wallpaper is back.'); } catch (e) { $('wall-on').checked = false; delete localStorage.wall; paintWall(); throw e; }
});
radio('wall-look', localStorage.wallLook || 'paper', v => { localStorage.wallLook = v; paintWall(); });
radio('wall-side', localStorage.wallSide || 'right', v => { localStorage.wallSide = v; });
Promise.resolve(invoke('wall_screens')).then(got => {
  const n = got?.[0].length || 1, names = ['main screen', 'second screen', 'third screen', 'fourth screen']; $('wall-screens').hidden = n < 2;
  $('wall-screens').querySelector('.pick').append(...names.slice(0, n).map((name, i) => { const l = document.createElement('label'), r = Object.assign(document.createElement('input'), { type: 'radio', name: 'wall-screen', value: i }); l.append(r, name); return l; }));
  radio('wall-screen', String(Math.min(+localStorage.wallScreen || 0, n - 1)), v => { localStorage.wallScreen = v; });
}).catch(() => {});
$('wall-words').checked = localStorage.wallWords !== '0'; $('wall-words').onchange = e => { localStorage.wallWords = e.target.checked ? '1' : '0'; };
$('wall-on').checked = localStorage.wall === '1'; if (localStorage.wall === '1') warm.then(() => desk(true)).then(widget);
$('wall-on').onchange = e => { e.target.checked ? localStorage.wall = '1' : delete localStorage.wall; paintWall(); desk(e.target.checked); if (starts !== 'quiet') boot(e.target.checked ? 'wall' : ''); }; paintWall();
$('suggest-on').checked = localStorage.suggest !== '0';
$('suggest-on').onchange = e => { localStorage.suggest = e.target.checked ? '1' : '0'; resuggest(); };

const timing = () => { $('offset').textContent = `${nudge() < 0 ? '−' : '+'}${Math.abs(nudge()).toFixed(1)}s`; for (const b of box.querySelectorAll('[data-nudge]')) b.disabled = !now.title; };
for (const b of box.querySelectorAll('[data-nudge]')) b.onclick = () => setNudge(+b.dataset.nudge && nudge() + +b.dataset.nudge);
on('now', () => { if (box.open) timing(); });
on('discord', () => { if (box.open && $('dc-setup').hidden) paintDiscord(); });

const WAIT = 'Approve Halftone in your browser. Closed that tab, or does it show an error? Press Cancel and try again.';
let waiting = false, looking = 0;
function paint() {
  const u = sp.spotify.user;
  timing();
  guide(0); $('sp-own').hidden = !!u || waiting; $('sp-go').textContent = u ? 'Disconnect' : waiting ? 'Cancel' : 'Connect';
  say('sp-say', waiting ? WAIT : !u && sp.ended() ? 'Your Spotify sign-in has ended. Spotify asks for a new one every six months, so connect again.' : u ? `Connected as ${u.display_name || u.id}. ${sp.here.ready || sp.here.start ? 'Music plays right here in Halftone.' : sp.here.why || 'Music plays through the Spotify app.'}` : 'Halftone already follows your music without this. Connect to search, play and see your playlists here.');
  $('dc-setup').hidden = true; paintDiscord();
}
function paintDiscord() {
  $('dc-go').textContent = discord.id ? 'Disconnect' : 'Connect'; $('dc-more').hidden = !discord.id;
  $('dc-on').checked = discord.on; $('dc-words').checked = discord.lyrics; $('dc-words').disabled = !discord.on;
  say('dc-say', !discord.id ? 'Show friends the song, cover and the line being sung.' : !discord.on ? 'Status is off.' : discord.error ? `Discord is not answering. Open its desktop app on this PC. (${discord.error})` : discord.live ? `Discord is showing “${discord.live}”. Not on your profile? In Discord, open User Settings, Activity Privacy, and turn on sharing your activity.` : 'Connected. Your status appears while a song plays.');
}

/* Spotify */
async function signIn() {
  waiting = true; paint(); let sorry = null;
  try { await sp.connect(); } catch (e) { sorry = e; }
  waiting = false;
  if (!sorry) { paint(); return box.close(); } // home is waiting behind the panel
  const text = sorry.message || String(sorry), own = !!localStorage.ownSpotify;
  if (sorry.status === 403) await sp.disconnect();
  paint();
  if (text === 'cancelled') return say('sp-say', 'Cancelled. Connect again whenever you like.');
  if (sorry.status === 403 && !own) { guide(1); return say('sp-say', 'This account is not on the list of invited people. Set up your own below.', true); }
  if (sorry.status === 403) return say('sp-say', 'Spotify did not let this account in. Use the account that made the app, or add this one under User Management on Spotify’s page.', true);
  if (own && /client/i.test(sorry.code || text)) { guide(3); return say('sp-say', 'Spotify does not know that Client ID. Copy it again from the app’s page.', true); }
  say('sp-say', text, true);
}
/** The setup, one step at a time; 0 puts it away. While it waits for the Client ID it looks whether one was copied. */
function guide(to) {
  clearInterval(looking); $('sp-setup').hidden = !to; $('sp-id').value = '';
  [...$('sp-steps').children].forEach((li, i) => { li.className = i + 1 === to ? 'on' : i + 1 < to ? 'done' : ''; });
  if (to > 1) looking = setInterval(async () => {
    if (!box.open) return clearInterval(looking);
    const id = await invoke('copied_id').catch(() => null); if (!id || $('sp-setup').hidden || $('sp-id').value) return;
    if (to < 3) guide(3); clearInterval(looking); $('sp-id').value = id; say('sp-say', 'Got your Client ID. Press Connect.'); $('sp-setup').querySelector('.field .do').focus();
  }, 1000);
}
const copyUri = () => navigator.clipboard.writeText(sp.spotify.redirect);
$('sp-uri').textContent = sp.spotify.redirect;
$('sp-go').onclick = () => {
  if (waiting) return sp.cancel();
  if (sp.spotify.user) return attempt('sp-say', 'Disconnecting…', async () => { await sp.disconnect(); paint(); });
  signIn(); // the shared Halftone app first; if Spotify says it is full (403), signIn opens the setup guide by itself
};
$('sp-own').onclick = () => guide($('sp-setup').hidden ? 1 : 0);
$('sp-open').onclick = () => attempt('sp-say', 'Opening…', async () => { await copyUri().catch(() => {}); await invoke('open', { url: 'https://developer.spotify.com/dashboard' }); guide(2); say('sp-say', 'Opened in your browser.'); });
$('sp-made').onclick = () => { guide(3); $('sp-id').focus(); };
$('sp-shared').onclick = () => { sp.spotify.clientId = ''; signIn(); };
$('sp-copy').onclick = () => attempt('sp-say', 'Copying…', async () => { await copyUri(); say('sp-say', 'Copied. Paste it under Redirect URIs.'); });
$('sp-setup').onsubmit = e => {
  e.preventDefault(); const id = $('sp-id').value.trim();
  if (!/^[0-9a-f]{32}$/i.test(id)) return say('sp-say', 'A Client ID is 32 letters and numbers. Copy it from the app’s page on the dashboard.', true);
  sp.spotify.clientId = id; signIn();
};

/* Discord */
const link = id => { discord.id = id; discord.on = true; return attempt('dc-say', 'Reaching Discord…', async () => { await refresh(); paint(); emit('discord'); }); };
$('dc-go').onclick = () => {
  if (discord.id) return attempt('dc-say', 'Clearing…', async () => { discord.on = false; await refresh(); discord.id = ''; discord.on = true; paint(); emit('discord'); });
  if (DISCORD_ID) return link(DISCORD_ID);
  $('dc-setup').hidden = !$('dc-setup').hidden;
};
$('dc-setup').onsubmit = e => {
  e.preventDefault(); const id = $('dc-id').value.trim();
  if (!/^\d{17,20}$/.test(id)) return say('dc-say', 'An Application ID is 17 to 20 digits. Copy it from General Information.', true);
  link(id);
};
// From home: straight to signing in, or to the one-time setup if that has not been done.
on('connect-spotify', () => { openSettings(); if (!waiting && $('sp-setup').hidden) $('sp-go').click(); });
on('connect-discord', () => { openSettings(); $('dc-go').click(); if (!$('dc-setup').hidden) $('dc-id').focus(); });
$('dc-on').onchange = async e => { discord.on = e.target.checked; await refresh(); paint(); };
$('dc-words').onchange = e => { discord.lyrics = e.target.checked; refresh(); };

for (const b of box.querySelectorAll('[data-open]')) b.onclick = () => attempt(b.dataset.say, 'Opening…', async () => { await invoke('open', { url: b.dataset.open }); say(b.dataset.say, 'Opened in your browser.'); });
box.addEventListener('keydown', e => e.stopPropagation()); // letters typed here are not player shortcuts
box.addEventListener('click', e => { if (e.target === box) box.close(); });
$('settings-close').onclick = () => box.close();
const pause = ms => new Promise(r => setTimeout(r, ms));
/** Settles after 12 smooth frames in a row. */
const steady = () => new Promise(r => { let n = 0, last = performance.now(); (function f() { const t = performance.now(); n = t - last < 34 ? n + 1 : 0; last = t; if (n < 12) requestAnimationFrame(f); else r(); })(); });
const signedIn = warm.then(sp.resume).catch(() => {}); // offline at start: connecting again later is one click away
// The start screen lifts on a page that is in place and already moving smoothly, and never waits long for a slow network.
Promise.race([warm.then(() => Promise.race([signedIn, pause(1500)])).then(() => pause(100)).then(steady), pause(6000)]).then(() => document.body.classList.add('warm'));
