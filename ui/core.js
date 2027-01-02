// Shared by the player and the desktop widget: playback state, a steady clock, lyrics, cover art.
import { SHAPES } from './shapes.js';

const T = globalThis.__TAURI__;
export const now = { app: '', title: '', artist: '', album: '', playing: false, pos: 0, dur: 0, seekable: false, shuffle: null, repeat: null, cover: -1 };
export const fft = new Float32Array(48);
export const lyrics = { state: 'idle', synced: false, lines: [] };
export const invoke = (cmd, args, options) => T ? T.core.invoke(cmd, args, options) : demo?.invoke(cmd, args);
let demo, base = 0, at = 0, key = '';

/* How things look, shared by the window and the widget: the shape of the dots, and whether to hold still. */
export const DOTS = ['', 'round', 'square', 'ring', 'ink'];
export const look = { calm: false, less: false, dots: '', shape: '' }; // shape: the cover flat, or as a record, a cassette or a CD
const wants = globalThis.document && matchMedia('(prefers-reduced-motion: reduce)');
export function relook() {
  look.less = localStorage.motion === 'less'; look.calm = look.less || wants.matches; look.dots = DOTS.includes(localStorage.dots) ? localStorage.dots : ''; look.shape = SHAPES.includes(localStorage.shape) ? localStorage.shape : '';
  document.documentElement.classList.toggle('calm', look.calm);
}
if (wants) { relook(); wants.addEventListener('change', relook); addEventListener('storage', relook); }

/** Pairs every dot of one picture with a dot of another by brightness. Answers, for each place in b, the place in a its dot comes from. */
export function pair(a, b) {
  const rank = l => Uint32Array.from(l, (v, i) => Math.min(255, v) << 22 | Math.random() * 256 << 14 | i).sort(), from = rank(a), to = rank(b), out = new Float32Array(b.length);
  for (let i = 0; i < to.length; i++) out[to[i] & 16383] = from[i] & 16383;
  return out;
}

/** How far a sound stands out right now, 0..1. The spectrum comes in decibels, where a drum hardly rises above the bass
 *  around it, so this goes back to plain strength and measures against the song's own quiet and loud of the last seconds. */
export function meter() {
  let top = 0, base = 0; const near = (a, b, speed, dt) => a + (b - a) * (1 - Math.exp(-dt * speed));
  return (bands, from, to, dt) => {
    let v = 0; for (let i = from; i < to; i++) if (bands[i] > 0) v += 10 ** ((bands[i] - 1) * 3.1) / (to - from);
    base = near(base, v, v < base ? 9 : .6, dt); top = v > top ? v : near(top, base, .22, dt);
    return Math.min(1, Math.max(0, (v - base) / Math.max(.002, top * .3, (top - base) * .85)));
  };
}

/* ---------- lyrics: pure functions, covered by core.test.mjs ---------- */

export function parseLrc(src) {
  const shift = (+/\[offset:\s*([+-]?\d+)\]/i.exec(src)?.[1] || 0) / 1000;
  const out = [];
  for (const row of src.split(/\r?\n/)) {
    const text = row.replace(/\[[^\]]*\]/g, '').replace(/<\d+:[\d.]+>/g, '').trim();
    for (const m of row.matchAll(/\[(\d+):(\d+(?:[.:]\d+)?)\]/g))
      out.push({ t: Math.max(0, m[1] * 60 + +m[2].replace(':', '.') - shift), text });
  }
  out.sort((a, b) => a.t - b.t);
  // An empty timed line marks where the previous one stops being sung.
  return out.map((l, i) => ({ ...l, end: out[i + 1]?.t ?? l.t + 6 })).filter(l => l.text);
}

export const activeLine = (lines, t) => lines.findLastIndex(l => l.t <= t);

const NOISE = /\s*[([](?:(?:with|from)\b[^)\]]*|[^)\]]*\b(?:official|video|audio|lyrics?|visuali[sz]er|remaster(?:ed)?|hd|4k|mv|m\/v|explicit|feat|ft)\b[^)\]]*)[)\]]/gi;
const TAIL = /\s+(?:official|lyrics?|music|full)(?:\s+(?:music|lyrics?|hd|4k))?\s+(?:video|audio|mv|m\/v|visuali[sz]er|song)(?:\s+(?:hd|4k))?$/i;
/** "Radio Edit", "Live at Wembley", "2011 Remaster": says which recording it is, and is no title. */
const VERSION = /^(?:(?:\d{4}|radio|single|album|extended|original|acoustic|live|mono|stereo|demo|instrumental|bonus|from|sped|slowed)\b.*|.*\b(?:remaster(?:ed)?|version|edit|mix|remix|soundtrack))$/i;
/** What a song is really called and who made it. app is the player, when known: Spotify's artists are always right, a video's may be a channel. */
export function cleanTrack(title, artist, app = '') {
  const sure = /spotify|halftone|webview2/i.test(app) || /\s-\s+Topic$/i.test(artist);
  title = title.replace(NOISE, '').replace(TAIL, '').replace(/\s+(feat|ft)\.? .*$/i, '').trim() || title;
  artist = artist.replace(/\s+-\s+Topic$/i, '').replace(/VEVO$/i, '').trim();
  const m = /^(.+?)\s+[-–—]\s+(.+)$/.exec(title), is = s => norm(s) === norm(artist) || (norm(artist).length > 2 && norm(s).length > 2 && alike(s, artist));
  if (sure) return { artist, title: m ? m[1] : title }; // "Shallow - Radio Edit"
  if (!m) {
    const named = /^(.+?)\s+['‘“"](.+)['’”"]$/.exec(title); // "BTS (방탄소년단) 'Dynamite'"
    return named ? { artist: named[1].replace(/\s*\([^)]*\)/g, ''), title: named[2] } : { artist, title: title.split(/\s+[|｜]\s+/)[0] };
  }
  const song = m[2].split(/\s+[|｜]\s+/)[0];
  if (is(m[1])) return { artist: m[1], title: song };
  if (is(m[2]) || VERSION.test(m[2])) return { artist, title: m[1] }; // "Title - Artist", "Title - Live"
  return { artist: m[1], title: song }; // an upload by somebody else: "Artist - Title"
}
const names = s => s.split(/\s*(?:,|;|\/|&|\bfeat\b|\bft\b)\s*/i).filter(Boolean);
/** Whether two lists of artists share anybody. */
const kin = (a, b) => names(a).some(x => names(b).some(y => alike(x, y)));

const norm = s => s.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, '');
export const alike = (a, b) => { a = norm(a); b = norm(b); return !!a && !!b && (a.includes(b) || b.includes(a)); };
/** Catalogue artwork for a song; the artist has to match too, because a wrong cover is worse than none. */
export function artMatch(results, title, artist) {
  return results.find(r => r.artworkUrl100 && alike(r.trackName, title) && kin(r.artistName, artist))?.artworkUrl100.replace(/\d+x\d+bb/, '600x600bb');
}
/** A recording the lyrics database lists as having no words. */
export const isInstrumental = (hits, title, dur) => hits.some(h => h.instrumental && alike(h.trackName, title) && (!dur || Math.abs(h.duration - dur) < 6));

/** The right words for a song. Another artist's song of the same name only counts when it is just as long: names get written in different scripts. */
export function bestMatch(hits, title, dur, artist = '') {
  const want = norm(title);
  return hits
    .filter(h => (h.syncedLyrics || h.plainLyrics) && alike(h.trackName, title))
    .map(h => {
      const off = dur > 0 ? Math.abs(h.duration - dur) : 0, other = !!artist && !!h.artistName && !kin(h.artistName, artist);
      return { h, drop: other && !(dur > 0 && off < 2.5), score: off + (norm(h.trackName) === want ? 0 : 4) + (other ? 2000 : 0) + (h.syncedLyrics && off < 20 ? 0 : 1000) };
    })
    .filter(x => !x.drop)
    .sort((a, b) => a.score - b.score)[0]?.h;
}

/* ---------- lookup ---------- */

const search = q => fetch('https://lrclib.net/api/search?' + new URLSearchParams(q), { signal: AbortSignal.timeout(9000) }).then(r => {
  if (!r.ok) throw new Error(r.status);
  return r.json();
});

/** The words of any song: { state: 'ready' | 'none' | 'instrumental', lines, synced }. Throws when the database can't be reached. */
export async function findLyrics(name, by, dur, app) {
  const { title, artist } = cleanTrack(name, by, app), answer = (state, lines = [], synced = false) => ({ state, lines, synced });
  let hit = demo?.lyrics(name), hits = [];
  if (!hit) {
    // Narrow first, then wider: by title and artist, by the first artist only, and last by title alone for uploads that name no artist.
    const lead = names(artist)[0] || '', full = name.replace(NOISE, '').replace(TAIL, ''), off = () => dur > 0 ? Math.abs(hit.duration - dur) : 0;
    const asks = [artist && { track_name: title, artist_name: artist }, full !== title && !full.includes('|') && { q: `${alike(full, lead) ? '' : lead} ${full}`.trim() }, { q: `${lead} ${title}`.trim() }, dur > 0 && { track_name: title }].filter(Boolean);
    for (const [i, ask] of asks.entries()) {
      if (hit && (hit.syncedLyrics && off() < (i > 1 ? 20 : 3) || i > 2)) break; // a live version has a length of its own, so one more look for the exact one
      try { hits = [...hits, ...await search(ask)]; } catch (e) { if (!hits.length) throw e; break; } // what was found so far still counts
      hit = bestMatch(hits, title, dur, artist);
    }
  }
  if (!hit) return answer(isInstrumental(hits, title, dur) ? 'instrumental' : 'none');
  // Synced words for a different-length recording would drift, so fall back to the plain text.
  if (hit.syncedLyrics && (!dur || Math.abs(hit.duration - dur) < 20)) return answer('ready', parseLrc(hit.syncedLyrics), true);
  const rows = (hit.plainLyrics || hit.syncedLyrics.replace(/\[[^\]]*\]/g, '')).split('\n').map(s => s.trim()).filter(Boolean);
  return answer('ready', rows.map(text => ({ t: 0, end: 0, text })));
}
let sought = 0, again = 0; // the length the words were looked up with, and how often that was corrected
async function loadLyrics(mine) {
  const set = found => { Object.assign(lyrics, found); emit('lyrics'); };
  set({ state: 'loading', lines: [], synced: false });
  // Players update the title before the duration, and people skip quickly: let it settle.
  await new Promise(r => setTimeout(r, 700));
  if (mine !== key) return;
  try {
    sought = now.dur; const found = await findLyrics(now.title, now.artist, now.dur, now.app);
    if (mine === key) set(found);
  } catch {
    if (mine !== key) return;
    set({ state: 'offline', lines: [], synced: false });
    setTimeout(() => mine === key && loadLyrics(mine), 10000);
  }
}

/* ---------- state ---------- */

const bus = new EventTarget();
export const emit = name => bus.dispatchEvent(new Event(name));
export const on = (name, fn) => bus.addEventListener(name, fn);

export function clock() {
  const t = base + (now.playing ? (performance.now() - at) / 1000 : 0);
  return now.dur ? Math.min(t, now.dur) : t;
}
export function jump(t) { base = t; at = performance.now(); hold = at + 900; }
let hold = 0; // ignore the player's stale position right after we seek

let gap = 0;
function receive(next) {
  // Players go blank for a moment between two songs. Keep the last one in place instead of flashing the empty page.
  if (next.title) gap = 0;
  else if (now.title && performance.now() - (gap ||= performance.now()) < (hands.going ? 20000 : 5000)) next = { ...now, playing: false, pos: clock() };
  const id = `${next.title}\n${next.artist}`, fresh = id !== key, t = performance.now();
  const err = next.pos - clock(), flipped = next.playing !== now.playing, art = next.cover !== now.cover;
  const kept = clock();
  Object.assign(now, next);
  if (fresh || flipped || (Math.abs(err) > 0.4 && t > hold)) base = next.pos;
  else base = kept + (t > hold ? err * 0.08 : 0); // glide out small drift instead of stuttering
  at = t;
  if (fresh) {
    key = id;
    emit('track');
    if (now.title) loadLyrics(key);
    else { Object.assign(lyrics, { state: 'idle', lines: [] }); emit('lyrics'); }
  }
  // Browsers often give the last song's length at first. The right one can mean a different recording, so look again.
  if (fresh) again = 0;
  else if (now.title && now.dur && lyrics.state !== 'loading' && Math.abs(now.dur - sought) > 3 && again < 2) { again++; loadLyrics(key); }
  if (art || fresh) loadCover();
  // Players without their own repeat (browser tabs, mostly) get one here.
  if (loop.on && !fresh && now.repeat == null && now.seekable && now.playing && now.dur > 5 && now.dur - clock() < .7) control('seek', 0);
  emit('now');
}

/** Cover as an N×N canvas, centre-cropped with levels stretched so dark art still reads as dots. */
export const cover = Object.assign(globalThis.document?.createElement('canvas') ?? {}, { width: 128, height: 128 });
export let accent = [0.95, 0.68, 0.42];

/* Artwork, in order: the player's own, Apple's catalogue, then a pattern drawn from the song's name. */
let artRun = 0, painted = -1;
async function loadCover() {
  const run = ++artRun, bytes = await invoke('cover');
  if (run !== artRun) return;
  if (bytes?.getContext || bytes?.byteLength) {
    if (painted === now.cover) return; // next song, same album
    const v = now.cover, img = bytes.getContext ? bytes : await createImageBitmap(new Blob([bytes])).catch(() => null);
    if (run !== artRun) return img?.close?.();
    if (img) { painted = v; return paint(img); }
  }
  // Players often send artwork a moment late; that starts a new run and cancels this one.
  if (now.title) await new Promise(r => setTimeout(r, 1200));
  if (run !== artRun) return;
  const img = now.title ? await findArt().catch(() => null) : null;
  if (run !== artRun) return img?.close?.();
  painted = -1; paint(img);
}

/** Public address of the current song's cover, looked up once per song. */
let artFor = '', artFound;
export function artUrl() { if (artFor !== key) { artFor = key; artFound = lookUpArt(); artFound.catch(() => { artFor = ''; }); } return artFound; }
async function lookUpArt() {
  const { title, artist } = cleanTrack(now.title, now.artist, now.app), signal = AbortSignal.timeout(6000);
  if (!artist) return null;
  const q = new URLSearchParams({ term: `${names(artist)[0]} ${title}`, entity: 'song', limit: 10 });
  return artMatch((await (await fetch('https://itunes.apple.com/search?' + q, { signal })).json()).results, title, artist) || null;
}
async function findArt() {
  const url = await artUrl();
  return url ? createImageBitmap(await (await fetch(url, { signal: AbortSignal.timeout(6000) })).blob()) : null;
}

/** While nothing plays: Halftone's own mark, dot for dot as in icons/icon.ico. */
function logo(g, n) {
  const mid = n / 2; g.fillStyle = '#000'; g.fillRect(0, 0, n, n); // square by square, because a soft edge would come out as loose dots
  ['#ffeed0', '#ffdaab', '#ffc684', '#ffb05c', '#f89552', '#f07848', '#e85c3e', '#c44c4a', '#a03c52'].forEach((c, y) => {
    g.fillStyle = c; for (const x of y === 4 ? [0, 1, 2, 3, 4, 5, 6] : y === 3 || y === 5 ? [0, 1, 2, 4, 5, 6] : [0, 1, 5, 6]) for (let v = -4; v < 5; v++) { const w = Math.sqrt(20 - v * v) | 0; g.fillRect(mid + (x - 3) * 12 - w, mid + (y - 4) * 10 + v, w * 2 + 1, 1); }
  });
}

const PAIRS = [[.08, .5], [.03, .62], [.07, .72], [.52, .04], [.95, .55], [.6, .09], [.05, .46], [.88, .64]]; // [light, shadow] hues
/** The same song always gets the same picture: one of three patterns, with its own colours and shape. */
function invent(g, n, name) {
  let h = 2166136261; for (const c of name) h = Math.imul(h ^ c.codePointAt(0), 16777619);
  const rnd = () => { h = Math.imul(h ^ h >>> 15, 2246822519) + 1 | 0; return (h >>> 8 & 0xffff) / 0xffff; };
  rnd(); rnd();
  const kind = Math.floor(rnd() * 3), [hue, far] = PAIRS[Math.floor(rnd() * PAIRS.length)], a = rnd() * 6.28, f = 5 + rnd() * 7, k = .5 + rnd();
  const tone = (t, v) => [0, .33, .67].map(o => v * (.56 + .44 * Math.cos(6.283 * (t - o))));
  const d = g.createImageData(n, n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const u = x / n * 2 - 1, v = y / n * 2 - 1, r = Math.hypot(u, v); let l, mix;
    if (kind === 0) { // lit planet with a tilted ring
      const R = .58, z = Math.sqrt(Math.max(0, R * R - r * r)) / R, light = Math.max(0, (u * Math.cos(a) + v * Math.sin(a)) / R * .6 + z * .75);
      const p = u * Math.cos(k) + v * Math.sin(k), q = (v * Math.cos(k) - u * Math.sin(k)) * 3.6, ring = Math.exp(-(((Math.hypot(p, q) - .84) * 13) ** 2));
      l = r < R ? .06 + light * (.72 + .28 * Math.sin((v + u * .3) * f * 2)) : 0; mix = light;
      if (ring > .05 && (r > R || q > 0)) { l = Math.max(l * .4, ring * .9); mix = .1; }
    } else if (kind === 1) { // layered dunes under a low sun
      const sun = Math.hypot(u - Math.cos(a) * .4, v + .3); l = sun < .27 ? 1 - sun : .16 * Math.exp(-sun * 2); mix = 1;
      for (let i = 0; i < 6; i++) { const e = -.12 + i * .19 + Math.sin(u * (2 + k * i * .6) + a * (i + 1)) * .12, below = v - e; if (below > 0) { l = .85 * Math.exp(-below * 8) * (1 - i * .08) + .03; mix = 1 - i / 6; } }
    } else { // two sources interfering
      const p = Math.hypot(u - Math.cos(a) * .42, v - Math.sin(a) * .42), q = Math.hypot(u + Math.cos(a) * .42, v + Math.sin(a) * .42);
      l = (.5 + .5 * Math.cos(p * f * 3) * Math.cos(q * f * 3)) ** 1.6 * Math.max(0, 1.1 - r * .8); mix = p / (p + q);
    }
    const c0 = tone(far, l), c1 = tone(hue, l), o = (y * n + x) * 4;
    for (let c = 0; c < 3; c++) d.data[o + c] = 255 * (c0[c] + (c1[c] - c0[c]) * mix);
    d.data[o + 3] = 255;
  }
  g.putImageData(d, 0, 0);
}

function paint(img) {
  const g = cover.getContext('2d', { willReadFrequently: true }), n = cover.width;
  if (img) {
    const s = Math.min(img.width, img.height);
    g.fillStyle = '#000'; g.fillRect(0, 0, n, n); g.imageSmoothingQuality = 'high';
    g.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, n, n); img.close?.(); // decoded pictures are large, and the browser is in no hurry to collect them
  } else if (key.trim()) invent(g, n, key.trim()); else logo(g, n);
  const d = g.getImageData(0, 0, n, n), p = d.data, lum = [];
  for (let i = 0; i < p.length; i += 4) lum.push(p[i] * .3 + p[i + 1] * .59 + p[i + 2] * .11);
  const s = [...lum].sort((a, b) => a - b), lo = s[s.length * .02 | 0], hi = Math.max(s[s.length * .995 | 0], lo + 110);
  const sum = [0, 0, 0]; let total = 1e-3;
  for (let i = 0; i < p.length; i += 4) {
    const max = Math.max(p[i], p[i + 1], p[i + 2]), w = (max - Math.min(p[i], p[i + 1], p[i + 2])) * max;
    for (let c = 0; c < 3; c++) { sum[c] += p[i + c] * w; p[i + c] = (p[i + c] - lo) * 255 / (hi - lo); }
    total += w;
  }
  g.putImageData(d, 0, 0);
  const a = sum.map(c => c / total / 255), top = Math.max(...a);
  // Lift the cover's strongest colour until it is readable on black.
  accent = top > .05 ? a.map(c => (c / top) ** 1.8 * .74 + .2) : [.86, .86, .82];
  emit('cover');
}

export const loop = { on: false };
export const css = c => `rgb(${c.map(x => Math.min(255, x * 255) | 0).join(' ')})`;
/** seek: set while Halftone's own player has the song, which seeks better than Windows can. next: set when that player has nothing lined up. going: finding what to play next. */
export const hands = { seek: null, next: null, prev: null, going: false };
export const control = (action, pos) => { if (action === 'seek') { jump(pos); if (hands.seek) return hands.seek(pos); } emit(action); if (action === 'next' && hands.next) return hands.next(); if (action === 'prev' && hands.prev) return hands.prev(); return invoke('control', { action, pos }); };

export function appName(id) {
  const s = id.toLowerCase();
  for (const [k, v] of [['spotify', 'Spotify'], ['music.youtube', 'YouTube Music'], ['youtubemusic', 'YouTube Music'], ['youtube-music', 'YouTube Music'],
    ['halftone', 'Spotify'], ['webview2', 'Spotify'], ['chrome', 'Chrome'], ['msedge', 'Edge'], ['firefox', 'Firefox'], ['308046b0af4a39cb', 'Firefox'], ['brave', 'Brave'], ['opera', 'Opera'],
    ['applemusic', 'Apple Music'], ['vlc', 'VLC'], ['zunemusic', 'Media Player']]) if (s.includes(k)) return v;
  return id.split(/[\\!]/)[0].replace(/\.exe$/i, '').slice(0, 24);
}

/* Lyric timing nudge, remembered per song: videos often have an intro the recording lacks. */
const slot = (id = key) => 'sync:' + id;
export const nudge = id => +(localStorage.getItem(slot(id)) || 0);
export function setNudge(v) { v = Math.round(v * 10) / 10; v ? localStorage.setItem(slot(), v) : localStorage.removeItem(slot()); emit('now'); }
/** The demo's songs are invented, so it names a real artist to suggest from. */
export const seed = () => demo?.seed;
export const lyricTime = () => clock() + nudge();

export async function start() {
  if (!T) { demo = await import('./demo.js'); demo.run(receive, b => { fft.set(b); emit('fft'); }); return; }
  T.event.listen('now', e => receive(e.payload));
  T.event.listen('fft', e => { fft.set(e.payload); emit('fft'); }, { target: T.webviewWindow.getCurrentWebviewWindow().label }); // by name, so Rust can leave out the windows nobody sees
}
