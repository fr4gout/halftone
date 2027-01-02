// Remembers how each song sounded and when it was heard, on this PC only, and shows it: the Prints page with the live print, the collection and the stats.
import { now, fft, on, clock, cover } from './core.js';
import { print, inks, tally, DAY, STYLES } from './print.js';

const $ = id => document.getElementById(id), make = (tag, cls, text) => Object.assign(document.createElement(tag), { className: cls || '', textContent: text || '' });
export const SLOTS = 360, BANDS = 24, ART = 64;
const keeping = () => localStorage.prints !== '0', open = () => document.body.classList.contains('at-prints');

/* ---------- storage ---------- */

const db = new Promise((ok, no) => {
  const r = indexedDB.open('halftone', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('prints', { keyPath: 'id' }); r.result.createObjectStore('listens', { keyPath: 'at' }); };
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
});
db.catch(() => {}); // no storage: the live print still works
/** One request against a store: ask('prints', 'get', id). Anything that writes says so. */
async function ask(store, what, arg) {
  const t = (await db).transaction(store, /^get/.test(what) ? 'readonly' : 'readwrite'), r = t.objectStore(store)[what](arg);
  return new Promise((ok, no) => { t.oncomplete = () => ok(r.result); t.onerror = t.onabort = () => no(t.error); });
}

/* ---------- listening ---------- */

const blank = () => ({ id: `${now.title}\n${now.artist}`, title: now.title, artist: now.artist, dur: 0, data: new Uint8Array(SLOTS * BANDS), full: new Uint8Array(SLOTS), art: null, heard: 0, at: 0 });
let song = null, listen = null, slot = -1, count = 0, last = 0, saved = 0;
const sum = new Float32Array(BANDS), top = new Float32Array(BANDS);

on('track', async () => {
  settle(); save();
  song = null; if (!now.title) return paint();
  const mine = blank(), before = await ask('prints', 'get', mine.id).catch(() => null); // heard before: keep drawing the same picture
  if (`${now.title}\n${now.artist}` !== mine.id) return;
  song = before || mine; listen = { at: Date.now(), id: song.id, heard: 0 }; slot = -1; saved = performance.now(); paint();
});
/** Closes the slot being listened to: halfway between how loud it was and how loud it got. */
function settle() {
  if (song && slot >= 0 && count > 2) { for (let b = 0; b < BANDS; b++) song.data[slot * BANDS + b] = Math.min(255, (sum[b] / count * .6 + top[b] * .4) * 255); song.full[slot] = 1; }
  sum.fill(0); top.fill(0); count = 0;
}
on('fft', () => {
  const t = performance.now(), dt = Math.min(.25, (t - last) / 1000); last = t;
  if (!song || !now.playing || !keeping() || now.dur < 30 || now.dur > 1200) return; // jingles and hour-long mixes make no picture
  let any = 0; for (let i = 0; i < 48; i++) any += fft[i];
  if (any < .05) return; // muted, or nothing to hear yet
  song.dur = now.dur; song.heard += dt; listen.heard += dt;
  const s = Math.min(SLOTS - 1, clock() / now.dur * SLOTS | 0);
  if (s !== slot) { settle(); slot = s; if (open() && !shown) drawTop(); }
  for (let b = 0; b < BANDS; b++) { const v = (fft[b * 2] + fft[b * 2 + 1]) / 2; sum[b] += v; if (v > top[b]) top[b] = v; }
  count++;
  if (t - saved > 15000) save();
});
/** A listen counts from ten seconds. */
function save() {
  saved = performance.now(); if (!song || !(listen?.heard > 10)) return;
  const g = Object.assign(document.createElement('canvas'), { width: ART, height: ART }).getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(cover, 0, 0, ART, ART);
  song.art = g.getImageData(0, 0, ART, ART).data; song.at = Date.now(); song.ink = undefined;
  const { ink, ...kept } = song; ask('prints', 'put', kept).catch(() => {}); ask('listens', 'put', { ...listen }).catch(() => {});
}
addEventListener('pagehide', () => { settle(); save(); });

/* ---------- pictures ---------- */

export const styleNow = () => localStorage.print in STYLES ? localStorage.print : 'groove';
export const soundOf = p => ({ slots: SLOTS, bands: BANDS, at: (i, b) => p.data[i * BANDS + b] / 255 });
export function inkOf(p) {
  if (!p.art) return inks(cover);
  if (p.ink) return p.ink;
  const c = Object.assign(document.createElement('canvas'), { width: ART, height: ART }); c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(p.art), ART, ART), 0, 0); return p.ink = inks(c);
}
export const drawn = p => p.full.reduce((a, b) => a + b, 0) / SLOTS;
function draw(c, p, head) {
  const S = Math.round(c.clientWidth * Math.min(2, devicePixelRatio)); if (!S) return; if (c.width !== S) c.width = c.height = S;
  const g = c.getContext('2d'); g.clearRect(0, 0, S, S); print(g, S, soundOf(p), inkOf(p), styleNow(), head);
}

/* ---------- the page ---------- */

let shown = null, all = [], range = 30; // shown: a print picked from the collection, or null for the song that plays
export const hours = s => s < 60 ? `${Math.round(s)} s` : s < 3570 ? `${Math.round(s / 60)} min` : `${Math.floor(Math.round(s / 60) / 60)} h ${Math.round(s / 60) % 60} min`;
export const current = () => shown || song;
function drawTop() {
  const p = current(); if (!p) return;
  draw($('print'), p, !shown && now.playing && now.dur ? clock() / now.dur : -1);
  const d = Math.round(drawn(p) * 100); $('print-say').textContent = d > 97 ? `Finished. Heard for ${hours(p.heard)}.` : d ? `${d}% drawn. ${shown ? 'Play it again to fill in the rest.' : 'It grows while the song plays.'}` : keeping() ? 'It starts with the first notes.' : 'Song Prints are off. Turn them on in Settings.';
}
function paint() {
  if (!open()) return;
  const p = current(); $('print-title').textContent = p?.title || 'Nothing is playing'; $('print-by').textContent = p?.artist || 'Play a song and it draws its own picture here.';
  $('print').hidden = $('print-say').hidden = !p; $('print-back').hidden = !shown || !song || shown.id === song.id; $('print-gone').hidden = !shown; $('print-share').hidden = !p; drawTop();
}
/* The wall draws a few at a time, and only what is in sight. */
const queue = new Set(), eyes = new IntersectionObserver(list => { for (const e of list) if (e.isIntersecting) { if (!queue.size) requestAnimationFrame(work); queue.add(e.target); eyes.unobserve(e.target); } }, { rootMargin: '200px' });
function work() { const until = performance.now() + 8; for (const c of queue) { queue.delete(c); if (c.isConnected) draw(c, c.print); if (performance.now() > until) break; } if (queue.size) requestAnimationFrame(work); }

function wall() {
  const list = all.filter(p => drawn(p) > .1).slice(0, 200), rows = $('wall').querySelector('.items'); // ponytail: the newest 200, add paging when someone asks
  $('wall').hidden = !list.length;
  rows.replaceChildren(...list.map((p, i) => {
    const b = make('button'), c = make('canvas'), words = make('span'); b.style.setProperty('--i', Math.min(i, 12)); b.title = `${p.title} · ${p.artist}`; c.print = p; eyes.observe(c);
    words.append(make('b', '', p.title), make('i', '', p.artist)); b.append(c, words); b.onclick = () => { shown = p; paint(); $('prints').scrollTo({ top: 0, behavior: 'smooth' }); }; return b;
  }));
}
function days(list) {
  const c = $('days'), d = Math.min(2, devicePixelRatio), w = c.clientWidth, h = c.clientHeight, g = c.getContext('2d'); if (!w) return; c.width = w * d; c.height = h * d; g.scale(d, d);
  const most = Math.max(...list, 600), cell = 7, wide = w / list.length, across = Math.max(1, Math.floor(wide * .62 / cell)), high = Math.floor((h - 22) / cell), tint = getComputedStyle(document.documentElement).getPropertyValue('--accent');
  g.font = '11px "Cascadia Mono", Consolas, monospace'; g.textAlign = 'center';
  list.forEach((v, i) => {
    const x0 = i * wide + (wide - across * cell) / 2, lit = Math.round(v / most * high);
    for (let y = 0; y < high; y++) for (let x = 0; x < across; x++) { g.fillStyle = y < lit || (v && !y) ? tint : '#232a29'; g.beginPath(); g.arc(x0 + (x + .5) * cell, h - 22 - (y + .5) * cell, y < lit || (v && !y) ? 2.4 : 1, 0, 6.2832); g.fill(); }
    g.fillStyle = '#8b9492'; g.fillText(i === list.length - 1 ? 'today' : new Date(Date.now() - (list.length - 1 - i) * DAY).toLocaleDateString('en', { weekday: 'short' }).toLowerCase(), i * wide + wide / 2, h - 5);
  });
}
const table = (id, rows) => $(id).replaceChildren(...rows.slice(0, 8).map(([name, by, much], i) => { const li = make('li'), words = make('span'); words.append(make('b', '', name)); if (by) words.append(make('i', '', by)); li.append(make('em', '', String(i + 1)), words, make('small', '', much)); return li; }));
let listens = [];
function stats() {
  const t = tally(listens, new Map(all.map(p => [p.id, p])), range ? Date.now() - range * DAY : 0); $('stats').hidden = !listens.length;
  $('stat-time').textContent = hours(t.total); $('stat-songs').textContent = t.songs.length; $('stat-artists').textContent = t.artists.length;
  table('top-songs', t.songs.map(s => [s.title, s.artist, `${s.times}×  ${hours(s.heard)}`])); table('top-artists', t.artists.map(a => [a.name, '', hours(a.heard)])); days(t.days);
}
/** The months with music in them, newest first, each with its totals. */
export async function months() {
  settle(); save(); const [songs, list] = await Promise.all([ask('prints', 'getAll'), ask('listens', 'getAll')]), by = new Map(songs.map(p => [p.id, p])), start = at => { const d = new Date(at); return +new Date(d.getFullYear(), d.getMonth(), 1); };
  return [...new Set(list.map(l => start(l.at)))].sort((a, b) => b - a).map(at => ({ at, end: start(at + 32 * DAY), ...tally(list, by, at, Date.now(), start(at + 32 * DAY)) })).filter(m => m.songs.length);
}
/** What you played on this PC, with its covers: the latest songs, and the ones you played most this month. */
export async function history() {
  const [songs, list] = await Promise.all([ask('prints', 'getAll'), ask('listens', 'getAll')]), by = new Map(songs.map(p => [p.id, p]));
  const card = p => { const art = p.art && Object.assign(document.createElement('canvas'), { width: ART, height: ART }); art?.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(p.art), ART, ART), 0, 0); return { title: p.title, artist: p.artist, art, times: p.times }; };
  return { latest: songs.sort((a, b) => b.at - a.at).slice(0, 12).map(card), most: tally(list, by, Date.now() - 30 * DAY).songs.slice(0, 8).map(s => ({ ...by.get(`${s.title}\n${s.artist}`), times: s.times })).filter(p => p.title).map(card) };
}
/** Called when the page opens. */
export async function openPrints() {
  settle(); save(); paint(); [all, listens] = await Promise.all([ask('prints', 'getAll'), ask('listens', 'getAll')]).catch(() => [[], []]);
  all.sort((a, b) => b.at - a.at); $('no-prints').hidden = all.length > 0; wall(); stats(); paint();
}
const pick = (name, value, set) => { for (const r of document.getElementsByName(name)) { r.checked = r.value === String(value); r.onchange = () => set(r.value); } };
pick('print', styleNow(), v => { localStorage.print = v; drawTop(); for (const c of $('wall').querySelectorAll('canvas')) eyes.observe(c); });
pick('range', range, v => { range = +v; stats(); });
$('print-back').onclick = () => { shown = null; paint(); };
/* Deleting asks once more on the button itself. */
function twice(b, label, go) { let sure; b.textContent = label; b.onclick = async () => { if (!sure) { sure = setTimeout(() => { sure = 0; b.textContent = label; }, 4000); b.textContent = 'Sure? Click again'; return; } clearTimeout(sure); sure = 0; await go(); b.textContent = label; }; }
twice($('print-gone'), 'Delete this print', async () => {
  const { id } = shown; await ask('prints', 'delete', id); for (const l of listens) if (l.id === id) await ask('listens', 'delete', l.at);
  if (song?.id === id) { song = blank(); listen = { at: Date.now(), id, heard: 0 }; } shown = null; openPrints();
});
twice($('prints-clear'), 'Delete all', async () => { await ask('prints', 'clear'); await ask('listens', 'clear'); if (song) { song = blank(); listen = { at: Date.now(), id: song.id, heard: 0 }; } shown = null; });
$('prints-on').checked = keeping(); $('prints-on').onchange = e => { localStorage.prints = e.target.checked ? '1' : '0'; };
on('cover', () => { if (song && !shown) { song.art = null; if (open()) drawTop(); } });
addEventListener('resize', () => { if (open()) { drawTop(); stats(); } });
