import { hands, now, cover, lyrics, accent, css, on, clock, control, invoke, appName, nudge, setNudge, activeLine, lyricTime, start, loop, look } from './core.js';
import { draw, setView, lineAt, VIEWS, titleOnStage, coverBox, opts, shownView, release } from './stage.js';
import { icon, playKey, ripple, meter, line, listen, heard } from './deck.js';
import { openSearch, searching } from './search.js';
import { openSettings } from './settings.js';
import { suggested, play } from './suggest.js';
import { thumb, reveal } from './thumb.js';
import { spotify, here, level, setLevel, playingTrack, isSaved, setSaved } from './spotify.js';
import './player.js';
import { fill } from './home.js';
import { first } from './begin.js';
import { openPrints } from './prints.js';
import './share.js';
import './discord.js';
import './update.js';

const ALL = ['home', 'prints', ...VIEWS.slice(1)], $ = id => document.getElementById(id), stage = $('stage'), seek = $('seek');
const mmss = s => `${s / 60 | 0}:${String(s % 60 | 0).padStart(2, '0')}`;
const put = (el, s) => { if (el.textContent !== s) el.textContent = s; };
const PAGES = ['home', 'prints']; // these cover the stage; the controls stay along the bottom
let view = ALL.includes(localStorage.view) ? localStorage.view : 'both', dragging = false, spoken = -1;

const TABS = [...ALL, 'focus'];
let back = 'both';
/** 'focus' is cover and lyrics alone, full screen; leaving it returns to the view before. */
function show(v) {
  const zen = v === 'focus', was = view === 'focus'; if (v !== view && !(PAGES.includes(v) && PAGES.includes(view))) cut();
  if (zen && !was) back = view; else if (!zen) localStorage.view = v;
  view = v; opts.zen = zen; setView(zen ? 'both' : v === 'prints' ? 'home' : v); opts.sunk = v === 'prints' ? 1 : first() ? -.5 : Math.min(1, $('home').scrollTop / 320);
  document.body.classList.toggle('zen', zen); document.body.classList.toggle('at-home', PAGES.includes(v)); document.body.classList.toggle('at-prints', v === 'prints');
  if (zen !== was) invoke('window', { action: zen ? 'focus-on' : 'focus-off' });
  if (v === 'home') fill(); if (v === 'prints') openPrints();
  for (const b of document.querySelectorAll('[data-view]')) b.setAttribute('aria-pressed', b.dataset.view === v);
  document.querySelector('nav').style.setProperty('--at', TABS.indexOf(v));
}
/** The controls stand elsewhere in the next view, so they go at once and come back in their new place, instead of fading out in the wrong one. */
function cut() { const deck = $('deck'); leaveAt = 0; cutAt = performance.now(); document.body.classList.add('cut'); document.body.classList.remove('open', 'docked'); void deck.offsetWidth; requestAnimationFrame(() => document.body.classList.remove('cut')); }
addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && view === 'focus') show(back); });
queueMicrotask(() => show(view));

on('now', () => {
  const idle = !now.title;
  document.body.classList.toggle('idle', idle);
  put($('source'), idle ? 'waiting for music' : appName(now.app)); $('source').title = now.playing ? 'playing' : 'paused';
  put($('title'), now.title); put($('artist'), now.artist); put($('title2'), now.title); put($('artist2'), now.artist);
  const mode = repeatMode();
  $('shuffle').disabled = now.shuffle == null; $('shuffle').title = now.shuffle == null ? 'This player has no shuffle control' : now.shuffle ? 'Shuffle is on' : 'Shuffle is off';
  $('shuffle').setAttribute('aria-pressed', !!now.shuffle);
  $('repeat').setAttribute('aria-pressed', mode > 0); $('repeat').title = ['Repeat is off', 'Repeating this song', 'Repeating the list'][mode]; icon($('repeat'), mode === 1 ? 'one' : 'loop');
  document.body.classList.toggle('playing', now.playing);
  seek.disabled = !now.seekable || !now.dur; seek.max = Math.max(1, now.dur | 0);
  note();
});
function note() {
  put($('note'), hands.going ? 'Finding what plays next…' : !now.title ? 'Nothing is playing. Start a song in Spotify, YouTube Music, or any browser tab.' : {
    loading: 'Finding lyrics…', none: 'No lyrics found for this song.', instrumental: 'This one is instrumental.', offline: 'Can’t reach the lyrics service. Trying again shortly.',
  }[lyrics.state] || (lyrics.lines.length && !lyrics.synced ? 'These lyrics have no timing, so they scroll with the song.' : ''));
}
on('lyrics', note); on('going', note);
reveal($('cover-key'), $('cover-small')); $('cover-key').onclick = () => show('both');
on('cover', () => { document.documentElement.style.setProperty('--accent', css(accent)); thumb($('cover-small'), cover, 26, 60); });
on('track', () => { spoken = -1; heard.fill(0); document.title = now.title ? `${now.title} · ${now.artist}` : 'Halftone'; });

const panel = () => !!document.querySelector('dialog[open]'), isOpen = () => searching() || panel();
let over = -1, before = 0;
function controls(time) {
  const dt = Math.min(.1, (time - before) / 1000); before = time;
  listen(dt); ripple($('ripple'), dt, searching(), $('search').clientWidth); meter($('meter'));
  if (document.body.classList.contains('open') || $('deck').contains(document.activeElement)) {
    const t = dragging ? +seek.value : clock();
    playKey($('key'), dt, $('toggle').matches(':hover'), $('toggle').matches(':active')); line($('wave'), t, over);
    put($('elapsed'), mmss(t)); put($('length'), now.dur ? mmss(now.dur) : 'live');
    if (!dragging) seek.value = t;
  }
}

/* The controls live on the cover. With no cover in shot they rise from the bottom edge instead. */
let px = -1, py = -1, movedAt = 0, leaveAt = 0, cutAt = -1e9;
addEventListener('pointermove', e => { px = e.clientX; py = e.clientY; movedAt = performance.now(); });
document.documentElement.addEventListener('pointerleave', () => { px = py = -1; });
function hover(t) {
  if (PAGES.includes(view)) { // the controls stay put along the bottom here
    document.body.classList.toggle('open', !!now.title && !document.body.classList.contains('cut')); document.body.classList.remove('docked', 'asleep'); opts.veil = false; document.body.dataset.shown = 'home'; return;
  }
  const b = coverBox, deck = $('deck'), cl = document.body.classList, was = cl.contains('open'), asleep = t - movedAt > 2600 && !dragging;
  const inside = py < 56 || t - cutAt < 700 ? false : b ? px > b.l && px < b.r && py > b.t && py < b.b : py > innerHeight - (was ? 270 : 110);
  const want = !!now.title && !isOpen() && (dragging || deck.matches(':hover') || (inside && !asleep));
  if (want) leaveAt = t + 350;
  const open = want || (was && t < leaveAt); // not from the top bar, nor while the cover is only passing by on its way to its place
  // Held still while open, so nothing moves under the pointer.
  if (!was) {
    const w = deck.offsetWidth, h = deck.offsetHeight, x = b ? (b.l + b.r) / 2 - w / 2 : innerWidth / 2 - w / 2, y = b ? b.b - h - (b.b - b.t) * .03 : innerHeight - h - 18;
    deck.style.transform = `translate(${Math.round(Math.max(12, Math.min(innerWidth - w - 12, x)))}px, ${Math.round(Math.min(innerHeight - h - 12, y))}px)`;
  }
  cl.toggle('top', py >= 0 && py < (cl.contains('top') ? 70 : 20)); // the top bar waits above the edge in focus
  cl.toggle('open', open); cl.toggle('docked', !b); cl.toggle('asleep', asleep); opts.veil = open;
  document.body.dataset.shown = shownView();
}
/* Suggestions: a row beside the lyrics, a column beside the cover. */
on('suggest', () => {
  const shelf = $('shelf'), rows = $('shelf-rows'); shelf.classList.toggle('on', suggested.songs.length > 0);
  if (!suggested.songs.length) return; // keep the old ones in place while they fade
  put($('shelf-name'), suggested.label);
  rows.replaceChildren(...suggested.songs.map((s, i) => {
    const b = document.createElement('button'), pic = document.createElement('canvas'), words = document.createElement('span');
    b.style.setProperty('--i', i); b.title = `${s.title} · ${s.artist}`;
    words.append(Object.assign(document.createElement('b'), { textContent: s.title }), Object.assign(document.createElement('i'), { textContent: s.artist }));
    b.append(pic, words); thumb(pic, s.art); reveal(b, pic);
    b.onclick = async () => { b.classList.add('busy'); try { await play(s); } catch (e) { put($('note'), e.message || String(e)); } b.classList.remove('busy'); b.blur(); };
    return b;
  }));
});
on('first-song', () => setTimeout(() => show('both'), 900)); // the first song ever: straight to its cover and words
let greeted = false;
on('spotify', () => { if (spotify.user && !greeted) { greeted = true; show('home'); } }); // connected: start from home
seek.addEventListener('pointermove', e => {
  const w = seek.clientWidth; over = e.offsetX;
  if (!now.dur) return;
  const t = Math.max(0, Math.min(1, over / w)) * now.dur, line = lyrics.synced && lyrics.lines[activeLine(lyrics.lines, t + nudge())]?.text, peek = $('peek');
  put(peek, mmss(t) + (line ? '  ' + line : '')); peek.classList.add('on');
  peek.style.transform = `translateX(${Math.max(0, Math.min(w - peek.offsetWidth, over - peek.offsetWidth / 2))}px)`;
});
seek.addEventListener('pointerleave', () => { over = -1; $('peek').classList.remove('on'); });
seek.addEventListener('input', () => { dragging = true; });
seek.addEventListener('change', () => { dragging = false; control('seek', +seek.value); });

/* Volume belongs to whichever app is playing: Spotify's built-in player here, or that app's slider in the Windows mixer. */
const vol = $('vol'); let unmuted = 1, volAt = 0;
const own = () => !!here.song && here.song === now.title;
function showVol(v) { document.querySelector('.vol').hidden = v == null; if (v == null) return; vol.value = v; vol.style.setProperty('--v', v * 100 + '%'); icon($('mute'), v > 0 ? 'volume' : 'muted'); $('mute').setAttribute('aria-label', v > 0 ? 'Mute' : 'Unmute'); $('mute').title = v > 0 ? `Volume ${Math.round(v * 100)}%` : 'Muted'; }
let via = 'mixer', sendAt; // whose slider this is: Halftone's own player, the Spotify app's, or the app's level in Windows
const mixer = (app, set) => invoke('volume', { app, set }).catch(() => null), picture = v => mixer('', v); // the visuals allow for the volume
async function readVol() {
  const calm = () => performance.now() - volAt < 2500; // you are moving it, or Spotify has not caught up
  if (calm() || !document.body.classList.contains('open')) return;
  let v = null, from = 'mixer';
  if (own()) { from = 'own'; v = await here.player.getVolume().catch(() => null); }
  else if (spotify.user && /spotify/i.test(now.app)) {
    v = await level().catch(() => null);
    if (v != null) { from = 'spotify'; if (!localStorage.mixerReset) { localStorage.mixerReset = '1'; await mixer(now.app, 1); } } // 0.1.3 turned Spotify down in Windows; undo that once
  }
  if (v == null) { from = 'mixer'; v = now.title ? await mixer(now.app) : null; } else picture(v);
  if (!calm()) { via = from; showVol(v); }
}
function setVol(v) {
  v = Math.round(Math.max(0, Math.min(1, v)) * 100) / 100; volAt = performance.now(); showVol(v);
  if (via === 'mixer') return mixer(now.app, v);
  picture(v);
  if (via === 'own') { here.volume = v; localStorage.volume = v; return here.player?.setVolume(v); }
  clearTimeout(sendAt); sendAt = setTimeout(() => setLevel(v).catch(() => {}), 180); // Spotify limits how often it can be asked
}
const mute = () => { const v = +vol.value; if (v > 0) unmuted = v; setVol(v > 0 ? 0 : unmuted); };
vol.addEventListener('input', () => setVol(+vol.value)); vol.addEventListener('pointerup', () => vol.blur()); $('mute').onclick = mute;
on('track', () => setTimeout(readVol, 600)); setInterval(readVol, 3000);
let said = '';
on('player', () => { put($('home-say'), here.why); if (here.why || $('note').textContent === said) put($('note'), here.why); said = here.why; }); // the note is what shows away from home

/* Repeat steps off, list, song. Players without it get a plain "repeat this song". */
const repeatMode = () => now.repeat ?? (loop.on ? 1 : 0);
const stepRepeat = () => { if (now.repeat == null) loop.on = !loop.on; else { now.repeat = { 0: 2, 2: 1, 1: 0 }[now.repeat]; control('repeat', now.repeat); } };
const flipShuffle = () => { if (now.shuffle != null) { now.shuffle = !now.shuffle; control('shuffle', now.shuffle ? 1 : 0); } };
for (const k of ['prev', 'next', 'shuffle']) icon($(k), k);
$('shuffle').onclick = flipShuffle; $('repeat').onclick = stepRepeat; $('gear').onclick = openSettings;
for (const [id, name] of [['gear', 'sliders'], ['glass', 'search'], ['clear', 'cross'], ['settings-close', 'cross'], ['share-close', 'cross']]) icon($(id), name);
for (const b of document.querySelectorAll('[data-view]')) icon(b, b.dataset.view);
for (const b of document.querySelectorAll('[data-win]')) icon(b, { minimize: 'minus', maximize: 'box', close: 'cross' }[b.dataset.win]);
$('toggle').onclick = () => control('toggle'); $('prev').onclick = () => control('prev'); $('next').onclick = () => control('next');

/* Like: save the playing Spotify song to Liked Songs. Only shown when Spotify is the source, so it never likes the wrong track. */
const likeBtn = $('like'); icon(likeBtn, 'heart'); let likeId = null, likeBusy = false, likeSeq = 0;
function showLike(on) { likeBtn.setAttribute('aria-pressed', !!on); const t = on ? 'Remove from Liked Songs' : 'Save to Liked Songs'; likeBtn.setAttribute('aria-label', t); likeBtn.title = t; }
/** Spotify hears of a new song a moment after Windows does, so it is asked again until it names the one on screen. */
async function refreshLike() {
  const mine = ++likeSeq, title = now.title, live = () => mine === likeSeq; likeId = null; likeBtn.disabled = true;
  likeBtn.hidden = !spotify.user || !title || appName(now.app) !== 'Spotify'; if (likeBtn.hidden) return; showLike(false);
  for (const wait of [300, 1200, 2500, 5000, 10000]) {
    await new Promise(r => setTimeout(r, wait)); if (!live()) return;
    try {
      const track = await playingTrack(); if (!live()) return; if (track?.name !== title) continue;
      const on = await isSaved(track.id); if (!live()) return;
      showLike(on); likeId = track.id; likeBtn.disabled = false; return;
    } catch { /* offline or too many requests: once more, a little later */ }
  }
}
likeBtn.onclick = async () => {
  if (likeBusy || !likeId) return; likeBusy = true;
  const on = likeBtn.getAttribute('aria-pressed') !== 'true'; showLike(on); // optimistic
  try { await setSaved(likeId, on); } catch (e) { showLike(!on); put($('note'), e.message || String(e)); }
  likeBusy = false;
};
on('track', refreshLike); on('spotify', refreshLike);
document.addEventListener('click', e => {
  const d = e.target.closest?.('button')?.dataset;
  if (d?.view) show(d.view);
  if (d?.win === 'minimize') minimize(); else if (d?.win) invoke('window', { action: d.win });
  if (d && !panel()) e.target.closest('button').blur(); // so Space goes back to play/pause
});
stage.addEventListener('pointermove', e => stage.classList.toggle('pick', now.seekable && !!lineAt(e.clientX, e.clientY)));
stage.addEventListener('click', e => { const l = now.seekable && lineAt(e.clientX, e.clientY); if (l) control('seek', Math.max(0, l.t - nudge())); });

addEventListener('keydown', e => {
  if (isOpen()) return;
  if (e.key === '/' || (e.key === 'k' && e.ctrlKey)) { e.preventDefault(); return openSearch(); }
  if (e.key === ',') return openSettings();
  if (e.ctrlKey || e.altKey || e.metaKey) return;
  const inSeek = e.target.type === 'range', onButton = e.target.tagName === 'BUTTON';
  const act = {
    ' ': () => !onButton && control('toggle'), n: () => control('next'), s: flipShuffle, r: stepRepeat, p: () => control('prev'),
    ArrowRight: () => !inSeek && now.seekable && control('seek', Math.min(now.dur, clock() + 5)),
    ArrowLeft: () => !inSeek && now.seekable && control('seek', Math.max(0, clock() - 5)),
    ArrowUp: () => !inSeek && !PAGES.includes(view) && setVol(+vol.value + .05), ArrowDown: () => !inSeek && !PAGES.includes(view) && setVol(+vol.value - .05), m: mute,
    '[': () => setNudge(nudge() - .1), ']': () => setNudge(nudge() + .1),
    v: () => show(ALL[(ALL.indexOf(view) + 1) % ALL.length]), z: () => show(view === 'focus' ? back : 'focus'), Escape: () => view === 'focus' && show(back), f: () => invoke('window', { action: 'fullscreen' }),
  }[e.key];
  if (act && act() !== false) e.preventDefault();
});

/* Minimizing: the words fade, the cover's dots fly to the widget's corner, then the window goes. Coming back plays it the other way. */
const flies = () => !look.calm && localStorage.widget !== 'off' && localStorage.wall !== '1';
let landed;
function leave(on) { opts.leaving = on; document.body.classList.toggle('leaving', on); document.body.classList.toggle('landing', !on); clearTimeout(landed); if (!on) landed = setTimeout(() => document.body.classList.remove('landing'), 700); }
async function minimize() {
  if (!flies() || opts.leaving) return invoke('window', { action: 'minimize' });
  const [x, y] = await invoke('widget_at') ?? [innerWidth - 456, innerHeight - 184], w = innerWidth / 2, h = innerHeight / 2; // the widget's cover is 120 px, on its left
  opts.away = [(x + 60) / w - 1, 1 - (y + 60) / h, 120 / w, 120 / h]; leave(true);
  setTimeout(() => invoke('window', { action: 'minimize' }), 500);
  setTimeout(() => { if (!down) leave(false); }, 1500); // the window stayed after all
}
let down = false;
globalThis.__TAURI__?.event.listen('away', e => { down = e.payload; if (down && flies()) { leave(true); opts.leave = 1; } if (!down) leave(false); });

document.addEventListener('visibilitychange', () => { if (document.hidden) release(); });
let drawn = 0;
function frame(t) {
  requestAnimationFrame(frame);
  if (t - drawn < (look.less ? 30 : 11)) return; // fast screens get every second or third frame: evenly spaced, for half the work
  drawn = t; draw(t); hover(t); controls(t);
  document.body.classList.toggle('titled', titleOnStage());
  if (lyrics.synced) { const i = activeLine(lyrics.lines, lyricTime()); if (i !== spoken) { spoken = i; put($('spoken'), lyrics.lines[i]?.text || ''); } }
}
requestAnimationFrame(frame);
start();
