// Home: your Spotify, laid out as a wall of dotted covers. Without Spotify it offers what fits the song playing.
import { now, on, emit, lyrics, activeLine, lyricTime, look } from './core.js';
import { opts } from './stage.js';
import * as sp from './spotify.js';
import { suggested, play } from './suggest.js';
import { thumb, reveal } from './thumb.js';
import { icon } from './deck.js';
import { words, first } from './begin.js';

const $ = id => document.getElementById(id), home = $('home');
const make = (tag, cls, text) => Object.assign(document.createElement(tag), { className: cls || '', textContent: text || '' });
let fetched = 0, busy = false;

function card(it, cls, n, size, i) {
  const b = make('button', cls), words = make('span'), pic = make('canvas');
  b.style.setProperty('--i', Math.min(i, 12)); b.title = it.artist ? `${it.title} · ${it.artist}` : it.title;
  if (it.icon) { const mark = make('em'); icon(mark, it.icon); b.append(mark); }
  else { b.append(thumb(pic, it.art, n, size)); reveal(b, pic, on => { if (on && pic.tint) home.style.setProperty('--glow', pic.tint); else home.style.removeProperty('--glow'); }); }
  words.append(make('b', '', it.title), make('i', '', it.artist)); b.append(words);
  b.onclick = async () => {
    b.classList.add('busy'); put(sp.here.why);
    try { if (it.load) { const songs = await it.load(); if (!songs.length) throw new Error('Nothing here yet.'); await play(songs[0], songs); } else await play(it); setTimeout(queue, 1500); }
    catch (e) { put(e.message || String(e)); }
    b.classList.remove('busy');
  };
  return b;
}
const put = text => { $('home-say').textContent = text; };
function section(id, name, items, cls, n, size) {
  const s = $(id), rows = s.querySelector('.items'); s.hidden = !items.length;
  if (name) s.querySelector('h3').textContent = name;
  rows.replaceChildren(...items.map((it, i) => card(it, cls, n, size, i)));
}

/* The front row turns with where each cover sits, like records in a rack. */
const flow = $('flow').querySelector('.items');
function turn() {
  const mid = flow.scrollLeft + flow.clientWidth / 2;
  const at = [...flow.children].map(c => [c, Math.max(-1, Math.min(1, (c.offsetLeft + c.offsetWidth / 2 - mid) / (flow.clientWidth * .55)))]);
  for (const [c, v] of at) { c.style.transform = look.calm ? '' : `perspective(900px) translateZ(${-Math.abs(v) * 130}px) rotateY(${-v * 46}deg)`; c.style.opacity = 1 - Math.abs(v) * .5; }
}
flow.addEventListener('scroll', () => requestAnimationFrame(turn), { passive: true }); addEventListener('resize', turn);
const step = d => flow.scrollBy({ left: d * (flow.firstChild?.offsetWidth || 200) * 2, behavior: look.calm ? 'auto' : 'smooth' });
icon($('flow-back'), 'back'); icon($('flow-on'), 'on'); $('flow-back').onclick = () => step(-1); $('flow-on').onclick = () => step(1);
function front(name, items) {
  section('flow', name, items, 'record', 44, 208);
  requestAnimationFrame(() => { const c = flow.children[Math.min(2, items.length >> 1)]; if (c) flow.scrollLeft = c.offsetLeft + c.offsetWidth / 2 - flow.clientWidth / 2; turn(); });
}

async function queue() {
  if (!sp.spotify.user || !document.body.classList.contains('at-home')) return;
  const next = await sp.upNext().catch(() => []);
  section('upnext', '', next.slice(0, 6), 'line', 24, 44);
}
function greet() {
  const h = new Date().getHours(), name = sp.spotify.user?.display_name;
  $('hello').textContent = `Good ${h > 4 && h < 12 ? 'morning' : h > 11 && h < 18 ? 'afternoon' : 'evening'}${name ? `, ${name}` : ''}`;
}
/** The row that offers whatever is not connected yet. */
function join() {
  const sp1 = !sp.spotify.user, dc = !localStorage.discordApp;
  $('join').hidden = !sp1 && !dc; $('join-go').hidden = !sp1; $('join-dc').hidden = !dc;
  $('join').querySelector('p').textContent = [sp1 && 'Connect Spotify and this page fills with your albums, playlists, top songs and queue.', dc && 'Connect Discord and friends see what you play.'].filter(Boolean).join(' ');
}
function guest() {
  join(); for (const id of ['shelves', 'repeat-list', 'upnext', 'artists']) $(id).hidden = true;
  front(suggested.label || 'more like this', suggested.songs);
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
  section('shelves', 'your library', [{ title: 'Liked songs', icon: 'heart', load: sp.liked }, ...got(lists).slice(0, 7)], 'line', 24, 56);
  section('repeat-list', 'on repeat this month', got(songs), 'line', 24, 44);
  section('artists', 'artists you play most', got(artists), 'round', 32, 120);
  queue();
  const failed = [recent, lists, songs, artists].map(r => r.reason).filter(Boolean);
  if (failed.some(e => e.status === 403)) put('Some rows need a new permission. In settings, disconnect Spotify and connect it again.');
  else if (failed.length) put(failed[0].message || 'Spotify is not answering right now.');
}
/* The playing song has the top of the page; its cover is drawn behind by the stage and sinks away as you scroll. */
const sink = () => { opts.sunk = first() ? -.5 : Math.min(1, home.scrollTop / 320); }; // the first start has the page to itself, so the picture hangs lower and brighter
home.addEventListener('scroll', sink, { passive: true }); on('begin', sink);
let sung = '';
const top = () => { [$('onair').textContent, $('onair-by').textContent] = words() || [now.title, now.artist]; };
on('begin', top);
on('now', () => {
  top();
  const l = lyrics.synced && lyrics.lines[activeLine(lyrics.lines, lyricTime())], text = l && lyricTime() < l.end + 2 ? l.text : '';
  if (text === sung) return; sung = text;
  const el = $('onair-line'); el.textContent = text; el.classList.remove('in'); void el.offsetWidth; el.classList.add('in');
});
$('join-go').onclick = () => emit('connect-spotify'); $('join-dc').onclick = () => emit('connect-discord');
on('spotify', () => { fetched = 0; home.scrollTop = 0; fill(true); });
on('discord', join);
on('suggest', () => { if (!sp.spotify.user) guest(); });
on('track', () => setTimeout(queue, 1200));
