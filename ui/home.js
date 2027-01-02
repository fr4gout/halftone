// Home: your Spotify, laid out in dotted covers: a rack of records, a ranking, a timeline. Without Spotify it offers what fits the song playing.
import { now, on, emit, lyrics, activeLine, lyricTime, look, clock } from './core.js';
import { opts } from './stage.js';
import * as sp from './spotify.js';
import { suggested, play } from './suggest.js';
import { thumb, wave, label, fly } from './thumb.js';
import { icon } from './deck.js';
import { words, first } from './begin.js';
import { history } from './prints.js';

const $ = id => document.getElementById(id), home = $('home');
const make = (tag, cls, text) => Object.assign(document.createElement(tag), { className: cls || '', textContent: text || '' });
let fetched = 0, busy = false;

function card(it, cls, n, size, i, more) {
  const b = make('button', cls), words = make('span'), pic = make('canvas');
  b.style.setProperty('--i', Math.min(i, 12)); b.title = it.artist ? `${it.title} · ${it.artist}` : it.title;
  b.append(thumb(pic, it.art, n, size, { dots: true, ...more })); if (more?.floor) b.append(more.floor); wave(b, pic, on => { if (on && pic.tint) home.style.setProperty('--glow', pic.tint); else home.style.removeProperty('--glow'); });
  words.append(make('b', '', it.title), make('i', '', it.artist)); b.append(words);
  b.onclick = async () => {
    b.classList.add('busy'); put(sp.here.why); fly(pic, $('cover-small'));
    try { if (it.load) { const songs = await it.load(); if (!songs.length) throw new Error('Nothing here yet.'); await play(songs[0], songs); } else await play(it); setTimeout(queue, 1500); }
    catch (e) { put(e.message || String(e)); }
    b.classList.remove('busy');
  };
  return b;
}
const put = text => { $('home-say').textContent = text; };
/** items as cards. how(i) tells what the i-th looks like: [class, dots across, edge in pixels, more]. */
function section(id, name, items, how) {
  const s = $(id), cards = items.map((it, i) => { const [cls, n, size, more] = how(i); return card(it, cls, n, size, i, more); }); s.hidden = !items.length;
  if (name) s.querySelector('h3').textContent = name;
  s.querySelector('.items').replaceChildren(...cards); return cards;
}

/* The rack: sleeves stand in a row, the one in the middle faces you with its record half out. With enough of them the row goes round. */
const flow = $('flow').querySelector('.items');
let sleeves = [], at = 0, want = 0, running = 0, rolled = 0, mid = -1, held = null, rest = 0;
const ring = () => sleeves.length > 6, wrap = (i, n = sleeves.length) => (i % n + n) % n, keep = v => ring() ? v : Math.max(0, Math.min(sleeves.length - 1, v));
const off = i => ring() ? wrap(i - at + sleeves.length / 2) - sleeves.length / 2 : i - at; // how far it stands from the middle
function turn() {
  const k = (sleeves[0]?.offsetWidth || 232) / 232, half = flow.clientWidth / 2, seam = ring() ? sleeves.length / 2 : 99;
  sleeves.forEach((b, i) => {
    const v = off(i), a = Math.abs(v), one = Math.min(a, 1), side = Math.sign(v), near = 1 - one; b.style.visibility = a > 5.4 ? 'hidden' : ''; if (a > 5.4) return;
    const x = side * (one * (v > 0 ? 284 : 218) + Math.max(0, a - 1) * 104) - 36;
    b.style.transform = `perspective(${1000 * k}px) translateX(${x * k}px) translateZ(${-(one * 120 + a * 26) * k}px) rotateY(${look.calm ? 0 : -side * one * 52}deg)`;
    b.style.zIndex = 20 - Math.round(a * 2); b.style.setProperty('--dark', Math.max(0, Math.min(.9, a * .17 - .02))); b.style.opacity = Math.max(0, Math.min(1, (seam - a) * 2, (half + 10 - Math.abs(x * k)) / 200)); // plain values, set only while it turns: filters and masks here cost a whole processor core
    b.style.setProperty('--pull', near * near * (3 - 2 * near));
    if (near > 0 && !b.disc) { b.disc = make('span', 'disc'); const c = make('canvas'); b.disc.append(c); b.prepend(b.disc); label(c, b.pic); } else if (!near && b.disc) { b.disc.remove(); b.disc = null; } // only what shows
  });
  const now = wrap(Math.round(at)); if (now === mid || !sleeves.length) return; mid = now;
  sleeves.forEach((b, i) => { b.tabIndex = i === mid ? 0 : -1; }); const el = $('flow-name'), it = sleeves[mid].it; el.replaceChildren(make('b', '', it.title), make('i', '', it.artist)); el.classList.remove('in'); void el.offsetWidth; el.classList.add('in');
}
function roll(to) {
  want = keep(to); if (running) return; rolled = performance.now();
  running = requestAnimationFrame(function step(t) { const dt = Math.min(.05, Math.max(0, (t - rolled) / 1000)); rolled = t; at += (want - at) * (look.calm ? 1 : 1 - Math.exp(-dt * 11)); const there = Math.abs(want - at) < .002; if (there) at = want; turn(); running = there ? 0 : requestAnimationFrame(step); });
}
const step = d => roll(Math.round(want) + d);
icon($('flow-back'), 'back'); icon($('flow-on'), 'on'); $('flow-back').onclick = () => step(-1); $('flow-on').onclick = () => step(1); addEventListener('resize', turn);
flow.addEventListener('pointerdown', e => { if (e.button) return; held = { x: e.clientX, want, far: 0 }; });
addEventListener('pointermove', e => { if (!held || held.done) return; if (!(e.buttons & 1)) return drop(); held.far = Math.max(held.far, Math.abs(e.clientX - held.x)); if (held.far > 4) roll(held.want - (e.clientX - held.x) / 150); });
const drop = () => { if (!held || held.done) return; held.done = true; if (held.far > 4) roll(Math.round(want)); }; addEventListener('pointerup', drop); addEventListener('pointercancel', drop);
flow.addEventListener('click', e => { // a drag is no click, and a sleeve further off comes to the middle first
  const i = sleeves.indexOf(e.target.closest('.record')), dragged = held?.far > 4 && e.detail; held = null; if (i < 0) return;
  const v = Math.round(off(i)); if (dragged || v) { e.stopPropagation(); e.preventDefault(); } if (!dragged && v) roll(Math.round(at) + v);
}, true);
flow.addEventListener('wheel', e => { const d = e.deltaX || (e.shiftKey ? e.deltaY : 0); if (!d) return; e.preventDefault(); roll(want + Math.sign(d) * .34); clearTimeout(rest); rest = setTimeout(() => roll(Math.round(want)), 160); }, { passive: false });
flow.addEventListener('keydown', e => { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (!d) return; e.preventDefault(); e.stopPropagation(); step(d); sleeves[wrap(Math.round(want))].focus({ preventScroll: true }); });
/** One record for all of them, pressed in dots: solid black, two bands of light across the grooves, a gap between the songs. */
function press() {
  const c = make('canvas'), R = 218, g = c.getContext('2d'), dot = (x, y, r) => { g.beginPath(); g.arc(x, y, r, 0, 6.2832); g.fill(); }; c.width = c.height = R * 2; g.translate(R, R);
  const black = g.createRadialGradient(0, 0, 0, 0, 0, R); black.addColorStop(0, '#0d1011'); black.addColorStop(.97, '#090b0c'); black.addColorStop(1, '#2a3031'); g.fillStyle = black; dot(0, 0, R);
  for (let r = 44, k = 0; r < 106; r += 3.5, k++) for (let gap = k % 6 === 5, n = Math.round(r * 1.75), j = 0; j < n; j++) {
    const a = (j + k % 2 / 2) / n * 6.2832, shine = Math.abs(Math.cos(a - .7)) ** 22 + .5 * Math.abs(Math.cos(a - 2.2)) ** 34, l = gap ? .05 : Math.min(1, .15 + shine * .85); g.fillStyle = `rgb(${215 * l + 12 | 0} ${226 * l + 12 | 0} ${228 * l + 12 | 0})`; dot(Math.cos(a) * r * 2, Math.sin(a) * r * 2, gap ? 1.2 : 1.9 + shine * 1.2);
  }
  c.toBlob(b => { flow.style.setProperty('--plate', `url(${URL.createObjectURL(b)})`); });
}
press();
function front(name, items) {
  sleeves = section('flow', name, items, () => ['record', 44, 232, { floor: make('canvas', 'floor') }]); sleeves.forEach((b, i) => { b.it = items[i]; b.pic = b.querySelector('canvas'); });
  at = want = ring() ? 0 : items.length >> 1; mid = -1; sleeves.forEach((b, i) => b.style.setProperty('--i', Math.abs(off(i)))); turn();
}

/* A ranking: big numbers of dots, and how often each was played where that is known (Spotify does not tell). */
const DIGITS = ['01110100011000110001100011000101110', '00100011000010000100001000010001110', '01110100010000100010001000100011111', '11110000010000101110000010000111110', '00010001100101010010111110001000010', '11111100001111000001000011000101110'];
function ranking(name, items) {
  const most = Math.max(...items.map(it => it.times || 0));
  section('repeat-list', name, items.slice(0, 5), i => i ? ['rank', 22, 52] : ['rank top', 42, 210, { beat: true }]).forEach((b, i) => {
    const num = make('em'), { times } = items[i]; num.ariaHidden = 'true'; num.innerHTML = `<svg viewBox="0 0 50 70">${[...DIGITS[i + 1]].map((on, j) => `<circle cx="${j % 5 * 10 + 5}" cy="${(j / 5 | 0) * 10 + 5}" r="${on > 0 ? 4.1 : 2.9}"${on > 0 ? '' : ' class="off"'} style="--d:${(j % 5 + (j / 5 | 0)) * 45}ms"/>`).join('')}</svg>`; b.prepend(num);
    if (!times) return; const bar = make('s'); bar.style.setProperty('--v', times / most); b.append(bar); b.title += ` · played ${times} ${times > 1 ? 'times' : 'time'}`;
  });
}
function heart() {
  const c = make('canvas'), g = c.getContext('2d'), f = g.createLinearGradient(0, 60, 0, 280); c.width = c.height = 320; g.fillStyle = '#120b0a'; g.fillRect(0, 0, 320, 320); for (const [at, v] of [[0, '#fff0dc'], [.5, '#ff9a5a'], [1, '#d83c4c']]) f.addColorStop(at, v); g.fillStyle = f; g.beginPath();
  for (let a = 0; a < 6.28; a += .05) g.lineTo(160 + 121.6 * Math.sin(a) ** 3, 146 - 7.6 * (13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a))); g.fill(); return c;
}

/* The queue hangs on a line of time. Whoever moves up slides there. */
let waits = [];
const ours = () => /spotify|halftone|webview2/i.test(now.app);
function times() {
  let left = now.dur - clock(); const known = now.dur && ours() && now.repeat !== 1;
  for (const { it, time } of waits) { const s = Math.max(0, left), text = known ? `in ${s / 60 | 0}:${String(s % 60 | 0).padStart(2, '0')}` : ''; if (time.textContent !== text) time.textContent = text; left += it.dur || 0; }
}
function line(items) {
  if (items.length === waits.length && items.every((it, i) => it.uri === waits[i].it.uri)) return;
  const old = [...waits], was = new Map(waits.map(w => [w, w.el.offsetTop])), fresh = !waits.length; $('upnext').hidden = !items.length;
  waits = items.map(it => { const i = old.findIndex(w => w.it.uri === it.uri); if (i >= 0) return old.splice(i, 1)[0]; const el = card(it, 'wait', 22, 56, 0), time = make('time'); el.append(time); return { it, el, time }; });
  $('upnext').querySelector('.items').replaceChildren(...waits.map(w => w.el)); times(); if (look.calm || fresh) return;
  for (const w of waits) { const from = was.get(w); if (from !== w.el.offsetTop) w.el.animate(from === undefined ? [{ opacity: 0, transform: 'translateY(40px)' }, {}] : [{ transform: `translateY(${from - w.el.offsetTop}px)` }, {}], { duration: 800, easing: 'cubic-bezier(.16, 1, .3, 1)' }); }
}
async function queue() {
  if (!sp.spotify.user || !document.body.classList.contains('at-home')) return;
  const next = await sp.upNext().catch(() => []);
  line(next.slice(0, 6));
}
function greet() {
  const h = new Date().getHours(), name = sp.spotify.user?.display_name;
  $('hello').textContent = `Good ${h > 4 && h < 12 ? 'morning' : h > 11 && h < 18 ? 'afternoon' : 'evening'}${name ? `, ${name}` : ''}`;
}
/** The row that offers whatever is not connected yet. */
function join() {
  const sp1 = !sp.spotify.user, over = sp1 && sp.ended(), dc = !localStorage.discordApp;
  $('join').hidden = !sp1 && !dc; $('join-go').hidden = !sp1; $('join-dc').hidden = !dc;
  $('join').querySelector('p').textContent = [over ? 'Your Spotify sign-in has ended. Spotify asks for a new one every six months.' : sp1 && 'Halftone follows your music without an account. Connect Spotify to search, play and see your playlists here.', dc && 'Connect Discord and friends see what you play.'].filter(Boolean).join(' ');
}
let asked = 0, offered = '';
async function guest() {
  join(); for (const id of ['shelves', 'upnext', 'artists']) $(id).hidden = true; waits = [];
  const mine = ++asked; if (suggested.songs.length) front(suggested.label || 'more like this', suggested.songs); // none yet: the last ones stay until the new ones are here
  const { latest, most } = await history().catch(() => ({ latest: [], most: [] })); // from this PC, so the page has something to offer even offline
  if (mine !== asked || sp.spotify.user) return;
  const list = most.map(s => s.title + s.artist).join(); if (list !== offered || $('repeat-list').hidden) { offered = list; ranking('on repeat this month', most); }
  if (suggested.songs.length || !$('flow').hidden) return;
  if (now.title) await new Promise(r => setTimeout(r, 5000)); // suggestions are probably on their way
  if (mine === asked && !suggested.songs.length && !sp.spotify.user) front('played lately', latest);
}
export async function fill(force) {
  greet();
  if (!sp.spotify.user) return guest();
  join();
  if (busy || (!force && Date.now() - fetched < 300000)) return queue();
  busy = true; put(sp.here.why);
  if (!fetched) front('jump back in', Array.from({ length: 7 }, () => ({ title: '\u00a0', artist: '' })));
  const [recent, lists, songs, artists] = (await Promise.allSettled([sp.recent(), sp.playlists(), sp.topSongs(), sp.topArtists()]));
  busy = false; if (!sp.spotify.user) return guest();
  fetched = Date.now();
  const got = r => r.value || [];
  front(got(recent).length ? 'jump back in' : 'your playlists', got(recent).length ? got(recent) : got(lists).slice(0, 14));
  ranking('on repeat this month', got(songs));
  section('shelves', 'your library', [{ title: 'Liked songs', artist: '', art: heart(), load: sp.liked }, ...got(lists).slice(0, 8)], i => i ? ['tile', 36, 290] : ['tile', 48, 600, { beat: true }]);
  section('artists', 'artists you play most', got(artists).slice(0, 7), i => ['round', Math.round((196 - i * 17) / 5.4), 196 - i * 17, { beat: !i }]).forEach((b, i) => b.style.setProperty('--size', `${196 - i * 17}px`));
  queue();
  const failed = [recent, lists, songs, artists].map(r => r.reason).filter(Boolean);
  if (failed.some(e => e.status === 403)) put('Some rows need a new permission. In settings, disconnect Spotify and connect it again.');
  else if (failed.length) put(failed[0].message || 'Spotify is not answering right now.');
}
/* The playing song has the top of the page; its cover is drawn behind by the stage and sinks away as you scroll. */
const sink = () => { opts.sunk = first() ? -.5 : Math.min(1, home.scrollTop / 320); home.style.setProperty('--deep', first() ? 0 : Math.max(0, Math.min(1, (home.scrollTop - 120) / 320)) * .74); }; // the first start has the page to itself, so the picture hangs lower and brighter
home.addEventListener('scroll', sink, { passive: true }); on('begin', sink);
let sung = '', titled = '';
/** The title condenses out of dots, letter by letter. Joined scripts stay whole, word by word. */
function write(text) {
  if (text === titled) return; titled = text; let n = 0;
  const el = $('onair'), joined = /[\u0590-\u08ff\u0900-\u109f\u1780-\u17ff]/; el.setAttribute('aria-label', text);
  el.replaceChildren(...text.split(/(\s+)/).filter(Boolean).map(w => {
    if (!w.trim()) return ' ';
    const word = make('span'), bits = joined.test(w) ? [w] : Array.from(new Intl.Segmenter().segment(w), x => x.segment); word.ariaHidden = 'true';
    word.append(...bits.map(b => { const i = make('i', '', b); i.style.setProperty('--n', Math.min(n++, 40)); return i; })); return word;
  }));
}
const top = () => { const [name, by] = words() || [now.title, now.artist]; write(name); $('onair-by').textContent = by; };
on('begin', top);
on('now', () => {
  top();
  const l = lyrics.synced && lyrics.lines[activeLine(lyrics.lines, lyricTime())], text = l && lyricTime() < l.end + 2 ? l.text : '';
  if (text === sung) return; sung = text;
  const el = $('onair-line'), span = l ? Math.min(l.end - l.t, .7 + text.length * .12) : 1; el.firstChild.textContent = text; el.classList.remove('in'); void el.offsetWidth; el.classList.add('in');
  el.style.setProperty('--for', `${span}s`); el.style.setProperty('--gone', `${l ? Math.min(0, l.t - lyricTime()) : 0}s`); // fills as it is sung
});
$('join-go').onclick = () => emit('connect-spotify'); $('join-dc').onclick = () => emit('connect-discord');
on('spotify', () => { fetched = 0; home.scrollTop = 0; fill(true); });
on('discord', join);
on('suggest', () => { if (!sp.spotify.user) guest(); });
on('track', () => { if (waits[0]?.it.title === now.title) line(waits.slice(1).map(w => w.it)); setTimeout(queue, 1200); }); // the one now playing leaves the line at once
on('shuffle', () => setTimeout(queue, 1500)); on('now', times);
