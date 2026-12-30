// Share cards: a print or a few lines of a song as a picture or a silent video, the size Instagram wants. Saved on this PC, posted by nobody.
import { lyrics, now, invoke, nudge } from './core.js';
import { print } from './print.js';
import { mp4 } from './mp4.js';
import { choose, plan } from './cards.js';
import { current, soundOf, inkOf, styleNow, drawn } from './prints.js';

const $ = id => document.getElementById(id), box = $('share'), view = $('card'), clamp = v => Math.min(1, Math.max(0, v));
const W = 1080, TALL = { story: 1920, post: 1350 }, FPS = 30, EDGE = 84, FONT = '"Cascadia Mono", "Cascadia Code", Consolas, "Nirmala UI", monospace', INK = [236, 233, 226];
const set = { kind: 'print', shape: 'story' };
let song, lines = [], synced = false, picked = null, shift = 0, busy = false, run = 0;

/* ---------- drawing: everything in card pixels, 1080 wide ---------- */

const layer = document.createElement('canvas'), rgb = (c, a = 1) => `rgb(${c.map(v => v | 0).join(' ')} / ${a})`;
/** The print, on a layer of its own because some styles cut out what lies behind. */
function picture(g, x, y, size, scale, till) {
  const S = Math.round(size * scale); if (layer.width !== S) layer.width = layer.height = S;
  const l = layer.getContext('2d'); l.clearRect(0, 0, S, S); print(l, S, soundOf(song), inkOf(song), styleNow(), -1, till); g.drawImage(layer, x, y, size, size);
}
function wrap(g, text, wide) {
  const rows = []; let row = '';
  for (const word of text.split(/(?<=\s)/)) {
    if (row && g.measureText((row + word).trimEnd()).width > wide) { rows.push(row.trimEnd()); row = ''; }
    row += word;
    while (g.measureText(row.trimEnd()).width > wide) { // no spaces to break at: go letter by letter
      const letters = [...new Intl.Segmenter().segment(row)].map(s => s.segment); let n = letters.length - 1;
      while (n > 1 && g.measureText(letters.slice(0, n).join('')).width > wide) n--;
      if (n < 1) break; rows.push(letters.slice(0, n).join('')); row = letters.slice(n).join('');
    }
  }
  return [...rows, row.trimEnd()].filter(Boolean);
}
/** The largest size at which these texts fit: { size, rows: [[row, row], …], tall }. */
function fit(g, texts, wide, high, most, least) {
  for (let size = most; ; size -= 4) {
    g.font = `600 ${size}px ${FONT}`; const rows = texts.map(t => wrap(g, t, wide)), tall = rows.flat().length * size * 1.18 + (rows.length - 1) * size * .5;
    if (tall <= high || size <= least) return { size, rows, tall };
  }
}
function short(g, text, wide) { if (g.measureText(text).width <= wide) return text; const s = [...text]; while (s.length && g.measureText(s.join('') + '…').width > wide) s.pop(); return s.join('').trimEnd() + '…'; }
function mark(g, x, y) { // its right end and baseline
  g.font = `600 30px ${FONT}`; g.textAlign = 'right'; g.fillStyle = rgb(INK, .85); g.fillText('Halftone', x, y); const left = x - g.measureText('Halftone').width - 58; g.textAlign = 'left';
  [1, 3, 2, 4].forEach((n, i) => { for (let k = 0; k < 4; k++) { g.fillStyle = k < n ? rgb(inkOf(song).ramp(.8)) : '#2a3130'; g.beginPath(); g.arc(left + i * 11, y - 3 - k * 8, 3.4, 0, 6.2832); g.fill(); } });
}

const cache = new Map();
/** The dots a line is made of, each with its place, its turn, and the spot on the print it comes from. */
function grains(text, H) {
  const id = `${H}${song.id}${text}`; if (cache.has(id)) return cache.get(id);
  const tallest = 620, c = new OffscreenCanvas(W, tallest), g = c.getContext('2d', { willReadFrequently: true }), { size, rows, tall } = fit(g, [text], W - EDGE * 2, 540, 124, 56), step = size / 15, dots = [], ink = inkOf(song);
  g.fillStyle = '#fff'; g.textBaseline = 'top'; rows[0].forEach((r, i) => g.fillText(r, EDGE, 20 + i * size * 1.18));
  const px = g.getImageData(0, 0, W, tallest).data, top = foot(H) - 150 - tall;
  for (let y = 0, j = 0; y < tallest; y += step * .87, j++) for (let x = j % 2 * step / 2; x < W; x += step) {
    const a = px[((y | 0) * W + (x | 0)) * 4 + 3] / 255; if (a < .3) continue;
    const row = Math.floor((y - 20) / (size * 1.18)), h = Math.abs(Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1, h2 = h * 97 % 1, turn = h * 6.2832, far = Math.sqrt(h2) * W * .5;
    dots.push({ x, y: y - 20 + top, r: step * (.3 + .26 * a), turn: clamp((Math.max(0, row) + x / W) / rows[0].length), x0: W * .56 + Math.cos(turn) * far, y0: H * .32 + Math.sin(turn) * far, h, h2, c: ink.at(.5 + Math.cos(turn) * h2 / 2, .5 + Math.sin(turn) * h2 / 2, 200) });
  }
  if (cache.size > 12) cache.clear(); cache.set(id, dots); return dots;
}
/** A line at one moment: its dots leave the print, stand as letters while it is sung, then drift apart. */
function words(g, cue, t, H) {
  if (t < cue.in - .6 || t > cue.out + .3) return;
  for (const d of grains(cue.text, H)) {
    const k = clamp((t - cue.in + .6 - d.turn * .3) / .5), e = 1 - (1 - k) ** 3, b = clamp((t - cue.out + .5 - d.turn * .2) / .6); if (!k || b === 1) continue;
    const bend = Math.sin(e * 3.1416) * (d.h - .5) * 160, x = d.x0 + (d.x - d.x0) * e + bend + b * b * (d.h - .5) * 380, y = d.y0 + (d.y - d.y0) * e + b * b * (d.h2 * -260 + 40);
    g.fillStyle = rgb(d.c.map((v, i) => v + (INK[i] - v) * e ** 4 * (1 - b)), Math.min(1, k * 4) * (1 - b)); g.beginPath(); g.arc(x, y, d.r * (1 - b * .6), 0, 6.2832); g.fill();
  }
}

/** Instagram lays its own buttons over the top and bottom of a story, so nothing that matters goes there. */
const foot = H => H === TALL.story ? 1570 : 1262;
/** Draws the card on a canvas of any width. t: seconds into the video, for the moving kind. */
function card(c, t, film) {
  const H = TALL[set.shape], k = c.width / W, g = c.getContext('2d'), end = foot(H), ink = inkOf(song), sung = set.kind !== 'print'; g.setTransform(k, 0, 0, k, 0, 0); g.textBaseline = 'alphabetic'; g.textAlign = 'left';
  g.fillStyle = '#050608'; g.fillRect(0, 0, W, H);
  if (!sung) { const S = H === TALL.story ? 940 : 900; picture(g, (W - S) / 2, H === TALL.story ? 330 : 70, S, k, 1); } else {
    const style = styleNow(), heard = (song.full.lastIndexOf(1) + 1) / song.full.length, S = W * ({ poster: 1.163, weave: 1.163, horizon: 1.04 }[style] || 1.12);
    // Square prints fill the card from edge to edge, the sun stands in the middle, and the round ones hang off the right side.
    const [x, y] = style === 'poster' || style === 'weave' ? [(W - S) / 2, S * -.07] : style === 'horizon' ? [(W - S) / 2, H === TALL.story ? 150 : -50] : [W * .56 - S / 2, H * .32 - S / 2];
    picture(g, x, y, S, k, film ? clamp(t / film.dur / .8) * heard : 1); // in a video the print draws itself
    const mid = end - 640, shade = g.createLinearGradient(0, mid - 160, 0, mid + 260); shade.addColorStop(0, 'rgb(5 6 8 / 0)'); shade.addColorStop(1, 'rgb(5 6 8 / .93)'); g.fillStyle = shade; g.fillRect(0, mid - 160, W, H - mid + 160);
    if (film) for (const cue of film.cues) words(g, cue, t, H);
    else {
      const { size, rows, tall } = fit(g, lines.slice(picked[0], picked[1] + 1).map(l => l.text), W - EDGE * 2, H === TALL.story ? 700 : 560, 92, 40); let y = end - 150 - tall + size * .92;
      g.font = `600 ${size}px ${FONT}`; g.fillStyle = rgb(INK); for (const line of rows) { for (const r of line) { g.fillText(r, EDGE, y); y += size * 1.18; } y += size * .5; }
    }
  }
  const wide = W - EDGE * 2 - 270; g.fillStyle = rgb(INK); g.font = `600 ${sung ? 36 : 46}px ${FONT}`; g.fillText(short(g, song.title, sung ? wide : W - EDGE * 2), EDGE, end - (sung ? 46 : 62));
  g.fillStyle = rgb(ink.ramp(.85)); g.font = `400 30px ${FONT}`; g.fillText(short(g, song.artist, wide), EDGE, end); mark(g, W - EDGE, end);
}

/* ---------- the window ---------- */

const say = text => { $('share-say').textContent = text; }, filmNow = () => set.kind === 'moving' && picked ? plan(lines, picked, synced, shift) : null;
const clockText = s => `${s / 60 | 0}:${String(s % 60 | 0).padStart(2, '0')}`;
function refresh() {
  const film = filmNow(), mine = ++run; view.width = W / 2; view.height = TALL[set.shape] / 2; view.classList.toggle('post', set.shape === 'post');
  $('share-lines').hidden = set.kind === 'print'; $('share-copy').hidden = !!film; $('share-save').textContent = film ? 'Save video' : 'Save picture'; $('share-folder').hidden = true;
  [...$('share-rows').children].forEach((b, i) => b.setAttribute('aria-pressed', String(!!picked && i >= picked[0] && i <= picked[1])));
  say(film ? `${Math.round(film.dur)} seconds, silent. Add the song with Instagram’s Music sticker${film.start == null ? '' : ` and start it at ${clockText(film.start)}`}.` : set.kind === 'print' ? '' : 'Pick up to four lines that follow each other.');
  if (!film) return card(view);
  let from; const step = at => { if (mine !== run || !box.open) return; from ??= at; if (!busy) card(view, (at - from) / 1000 % film.dur, film); requestAnimationFrame(step); }; requestAnimationFrame(step);
}
function openShare() {
  song = current(); if (!song) return;
  const has = song.id === `${now.title}\n${now.artist}` && lyrics.state === 'ready'; synced = lyrics.synced; shift = nudge(); lines = has ? lyrics.lines.filter(l => l.text) : [];
  picked = null; for (let i = 0; i < Math.min(2, lines.length); i++) picked = choose(lines, picked, i, synced);
  if (!picked) set.kind = 'print'; $('share-none').hidden = !!picked;
  for (const r of document.getElementsByName('kind')) { r.checked = r.value === set.kind; r.disabled = !picked && r.value !== 'print'; }
  $('share-rows').replaceChildren(...lines.map((l, i) => Object.assign(document.createElement('button'), { textContent: l.text, onclick() { picked = choose(lines, picked, i, synced); refresh(); } })));
  box.showModal(); refresh();
}
for (const name of ['kind', 'shape']) for (const r of document.getElementsByName(name)) { r.checked = r.value === set[name]; r.onchange = () => { set[name] = r.value; refresh(); }; }

/* ---------- saving ---------- */

function still() { const c = document.createElement('canvas'); c.width = W; c.height = TALL[set.shape]; card(c); return new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(new Error('no picture')), 'image/png')); }
const breathe = () => new Promise(r => { const { port1, port2 } = new MessageChannel(); port1.onmessage = () => { port1.close(); r(); }; port2.postMessage(0); }); // unlike a timer, not slowed down behind other windows
/** Every frame is drawn and packed in turn, so the video is smooth on a slow PC too. Null when the window was closed meanwhile. */
async function record(film) {
  const c = document.createElement('canvas'), total = Math.round(film.dur * FPS), frames = [], base = { codec: 'avc1.640028', width: W, height: TALL[set.shape], bitrate: 10e6, framerate: FPS, avc: { format: 'avc' } }; c.width = W; c.height = base.height;
  let config; for (const more of [{}, { hardwareAcceleration: 'prefer-software' }, { codec: 'avc1.42e028' }]) if (!config && globalThis.VideoEncoder && (await VideoEncoder.isConfigSupported({ ...base, ...more }).catch(() => null))?.supported) config = { ...base, ...more };
  if (!config) throw new Error('this PC can’t make videos. Pictures still work.');
  let avcc, broken; const encoder = new VideoEncoder({ output(chunk, meta) { avcc ??= meta?.decoderConfig?.description; const data = new Uint8Array(chunk.byteLength); chunk.copyTo(data); frames.push({ data, key: chunk.type === 'key' }); }, error(e) { broken = e; } });
  try {
    encoder.configure(config);
    for (let i = 0; i < total; i++) {
      card(c, i / FPS, film); const f = new VideoFrame(c, { timestamp: Math.round(i * 1e6 / FPS), duration: Math.round(1e6 / FPS) }); encoder.encode(f, { keyFrame: i % 60 === 0 }); f.close();
      do await breathe(); while (encoder.encodeQueueSize > 6 && !broken);
      if (broken) throw broken; if (!box.open) return null;
      if (i % 10 === 0) say(`Making the video: ${Math.round(i / total * 100)}%`);
    }
    await encoder.flush();
  } finally { if (encoder.state !== 'closed') encoder.close(); }
  const own = ArrayBuffer.isView(avcc) ? new Uint8Array(avcc.buffer, avcc.byteOffset, avcc.byteLength) : new Uint8Array(avcc);
  return new Blob([mp4({ width: W, height: base.height, fps: FPS, avcc: own, frames })], { type: 'video/mp4' });
}
async function keep(blob, end) {
  const title = song.title.normalize('NFKD').replace(/[^a-z0-9 -]/gi, '').replace(/\s+/g, ' ').replace(/^[ -]+/, '').slice(0, 50).trim() || 'Song', at = new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 19).replace('T', ' ').replaceAll(':', '.');
  const name = `${title} ${set.kind} ${at}.${end}`;
  if (globalThis.__TAURI__) return invoke('save_card', new Uint8Array(await blob.arrayBuffer()), { headers: { name } });
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 9000);
}
async function attempt(work, done) {
  if (busy) return; busy = true; $('share-set').disabled = true;
  try { if (await work() === null) return; say(done); return true; } catch (e) { say(`That didn’t work: ${e?.message || e}`); } finally { busy = false; $('share-set').disabled = false; }
}
$('share-save').onclick = async () => { if (await attempt(async () => { const film = filmNow(), blob = film ? await record(film) : await still(); return blob && keep(blob, film ? 'mp4' : 'png'); }, 'Saved in Pictures, Halftone.')) $('share-folder').hidden = !globalThis.__TAURI__; };
$('share-copy').onclick = () => attempt(() => navigator.clipboard.write([new ClipboardItem({ 'image/png': still() })]), 'Copied. Paste it anywhere.');
$('share-folder').onclick = () => invoke('show_cards');
$('print-share').onclick = openShare; $('share-close').onclick = () => box.close();
box.addEventListener('keydown', e => e.stopPropagation()); box.addEventListener('click', e => { if (e.target === box && !busy) box.close(); });
