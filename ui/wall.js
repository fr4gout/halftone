// The live wallpaper on every screen: each one's own picture in dots, moving to the same music. One screen, the host, also has
// the words and the buttons, in one of two looks. paper: in a corner. cover: beside the big cover, which has its screen to itself.
import { start, now, lyrics, on, invoke, fft, clock } from './core.js';
import { draw, setView, opts, coverBox, release } from './stage.js';
import { backdrop } from './backdrop.js';
import { verse } from './verse.js';

const $ = id => document.getElementById(id), sing = verse($('verse')), T = globalThis.__TAURI__;
const EDGE = 64, WIDE = 600, HIGH = 130, BASE = 236; // the words stand right above the buttons, which are a window of their own
const mode = () => localStorage.wallLook === 'cover' ? 'cover' : 'paper', side = () => localStorage.wallSide === 'left' ? 'left' : 'right', words = () => localStorage.wallWords !== '0';
let last = 0, up = 0, talk = 0, said = 1, sent = null, want = null, since = 0, big = false;
let span = false, screens = []; // each screen's place in this window, its picture, and whether something covers it
const resting = s => s.rest && !s.paper.moving(); // a covered screen still finishes its picture, so it is there when the window over it goes away
const host = () => screens[Math.min(+localStorage.wallScreen || 0, screens.length - 1)];

opts.hold = opts.zen = opts.desk = true;
/** One screen's wallpaper as a picture, no larger than the dots need. Formats the page cannot read are asked for again as Windows' own copy. */
async function picture(screen) {
  for (const copy of [false, true]) {
    const got = await invoke('paper', { screen, copy }); if (got?.getContext) return got;
    if (got?.byteLength) try { return await createImageBitmap(new Blob([got]), { resizeWidth: 1280, resizeQuality: 'high' }); } catch { continue; }
    break;
  }
  const c = document.createElement('canvas'); c.width = 64; c.height = 36; const g = c.getContext('2d'), f = g.createLinearGradient(0, 0, 0, 36); f.addColorStop(0, '#2a3145'); f.addColorStop(1, '#10131c'); g.fillStyle = f; g.fillRect(0, 0, 64, 36); return c; // a desktop of one plain colour
}
/** This screen's part of a picture that runs across all of them. */
function part(pic, { at: [x, y, w, h] }) {
  const W = Math.max(...screens.map(s => s.at[0] + s.at[2])), H = Math.max(...screens.map(s => s.at[1] + s.at[3])), k = Math.max(W / pic.width, H / pic.height), c = document.createElement('canvas'); c.width = 640; c.height = 640 * h / w;
  c.getContext('2d').drawImage(pic, (x + (pic.width * k - W) / 2) / k, (y + (pic.height * k - H) / 2) / k, w / k, h / k, 0, 0, c.width, c.height); return c;
}
const load = () => Promise.all(screens.map(async (s, i) => { const pic = await picture(i); s.paper.set(span ? part(pic, s) : pic); }));
on('cover', () => screens.forEach(s => s.paper.ring()));
T?.event.listen('wall-paper', load); T?.event.listen('wall-rest', e => screens.forEach((s, i) => { s.rest = !!e.payload[i]; }));

const stand = (c, b) => { const was = `${b.x}px ${b.y}px ${b.w}px ${b.h}px`; if (c.stands === was) return; c.stands = was; Object.assign(c.style, { left: b.x + 'px', top: b.y + 'px', width: b.w + 'px', height: b.h + 'px' }); };
const box = s => { const [x, y, w, h] = s.at.map(v => v / devicePixelRatio); return { x, y, w, h }; };

/** Tells the buttons' window where to stand, once the place has held still for a moment. */
function place(t, left, h) {
  const b = mode() === 'cover' && coverBox || { l: left, r: left + WIDE, b: h.h - 214 - 28 }; // on a tall screen the cover lies behind the words, and the buttons take the corner
  const d = devicePixelRatio, spot = [h.x + b.l, h.y + b.b + 28, b.r - b.l, HIGH].map(v => Math.round(v * d)), off = (from, by) => !from || spot.some((v, i) => Math.abs(v - from[i]) > by);
  if (off(want, 2)) { want = spot; since = t; }
  if (t - since < 350 || !off(sent, 6)) return; sent = spot;
  invoke('wall_keys', { x: spot[0], y: spot[1], wide: spot[2], high: spot[3] });
}

/** With no music, no sound and nothing changed for four seconds the picture stands still, so drawing it again would be for nothing. */
let awake = 0, seen = '';
function still(t) {
  const look = [mode(), side(), words(), localStorage.wallScreen, localStorage.dots, localStorage.motion, localStorage.camera, now.title, clock() | 0, innerWidth, innerHeight, devicePixelRatio].join();
  if (look !== seen || now.playing || screens.some(s => s.paper.moving()) || fft.some(v => v > .02)) { seen = look; awake = t; }
  return t - awake > 4000;
}
function frame(t) {
  const idle = still(t); if (idle && $('stage').hidden) release();
  if (idle || screens.every(resting)) return void setTimeout(() => requestAnimationFrame(frame), 250);
  requestAnimationFrame(frame); if (t - last < 14) return; const dt = Math.min(.05, (t - last) / 1000); last = t; // 60 a second at most
  const main = host(), h = box(main), left = side() === 'left' ? EDGE : h.w - EDGE - WIDE, showing = now.title && now.playing ? 1 : 0;
  up += (showing - up) * (1 - Math.exp(-dt * 2.5)); said += (words() - said) * (1 - Math.exp(-dt * 4)); big = mode() === 'cover' && up > .02;
  $('stage').hidden = !big; $('stage').style.opacity = up; stand($('stage'), h); stand($('verse'), h);
  if (!main.rest) {
    if (big) { opts.film = localStorage.camera !== 'still'; setView(words() && lyrics.state === 'ready' ? 'both' : 'cover'); draw(t); }
    if (big || mode() === 'paper') place(t, left, h);
    const room = sing(t, { left, wide: WIDE, base: h.h - BASE, alpha: big ? 0 : up * said, from: [left, h.h - 209] }); talk += ((big ? 0 : up * (.55 + .45 * room)) - talk) * (1 - Math.exp(-dt * 2));
  }
  const from = big && coverBox ? [(coverBox.l + coverBox.r) / 2, (coverBox.t + coverBox.b) / 2] : [left + 60, h.h - 150]; // where the music stands: the waves run on from there, over the edge to the next screen
  for (const s of screens) if (!resting(s) && !(big && s === main && up > .98)) { // nothing of the wallpaper shows behind the big cover
    const b = box(s); stand(s.canvas, b);
    s.paper.draw(t, { home: [h.x + from[0] - b.x, h.y + from[1] - b.y], side: side(), talk: s === main ? talk : 0, lit: big ? up : 0, dim: .72 + .28 * up });
  }
}
async function begin() {
  const [all, across] = await invoke('wall_screens'); span = across;
  screens = all.map(at => { const canvas = document.createElement('canvas'); canvas.ariaHidden = 'true'; document.body.prepend(canvas); return { at, canvas, paper: backdrop(canvas), rest: false }; });
  for (const s of screens) stand(s.canvas, box(s));
  await load(); requestAnimationFrame(frame);
}
start().then(begin);
