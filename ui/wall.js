// The live wallpaper, in one of two looks. paper: your own wallpaper in dots, with the words in a corner. cover: the big cover with the words beside it.
import { start, now, lyrics, on, invoke } from './core.js';
import { draw, setView, opts, coverBox } from './stage.js';
import { backdrop } from './backdrop.js';
import { verse } from './verse.js';

const $ = id => document.getElementById(id), paper = backdrop($('paper')), sing = verse($('verse')), T = globalThis.__TAURI__;
const EDGE = 64, WIDE = 600, HIGH = 130, BASE = 236; // the words stand right above the buttons, which are a window of their own
const mode = () => localStorage.wallLook === 'cover' ? 'cover' : 'paper', side = () => localStorage.wallSide === 'left' ? 'left' : 'right', words = () => localStorage.wallWords !== '0';
let last = 0, up = 0, talk = 0, said = 1, rest = false, sent = null, want = null, since = 0;

opts.hold = opts.zen = opts.desk = true;
/** The wallpaper as a picture, no larger than the dots need. Formats the page cannot read are asked for again as Windows' own copy. */
async function load() {
  for (const copy of [false, true]) {
    const got = await invoke('paper', { copy }); if (got?.getContext) return paper.set(got);
    if (got?.byteLength) try { return paper.set(await createImageBitmap(new Blob([got]), { resizeWidth: 1280, resizeQuality: 'high' })); } catch { continue; }
    break;
  }
  const c = document.createElement('canvas'); c.width = 64; c.height = 36; const g = c.getContext('2d'), f = g.createLinearGradient(0, 0, 0, 36); f.addColorStop(0, '#2a3145'); f.addColorStop(1, '#10131c'); g.fillStyle = f; g.fillRect(0, 0, 64, 36); paper.set(c); // a desktop of one plain colour
}
on('cover', () => paper.ring());
T?.event.listen('wall-paper', load); T?.event.listen('wall-rest', e => { rest = e.payload; });

/** Tells the buttons' window where to stand, once the place has held still for a moment. */
function place(t, left) {
  const b = mode() === 'cover' ? coverBox : { l: left, r: left + WIDE, b: innerHeight - 214 - 28 }; if (!b) return;
  const d = devicePixelRatio, spot = [b.l, b.b + 28, b.r - b.l, HIGH].map(v => Math.round(v * d)), off = (from, by) => !from || spot.some((v, i) => Math.abs(v - from[i]) > by);
  if (off(want, 2)) { want = spot; since = t; }
  if (t - since < 350 || !off(sent, 6)) return; sent = spot;
  invoke('wall_keys', { x: spot[0], y: spot[1], wide: spot[2], high: spot[3] });
}

function frame(t) {
  requestAnimationFrame(frame); if (rest || t - last < 14) return; const dt = Math.min(.05, (t - last) / 1000); last = t; // 60 a second at most
  up += ((now.title && now.playing ? 1 : 0) - up) * (1 - Math.exp(-dt * 2.5)); said += (words() - said) * (1 - Math.exp(-dt * 4)); const big = mode() === 'cover' && up > .02;
  $('stage').hidden = !big; $('stage').style.opacity = up;
  if (big) { opts.film = localStorage.camera !== 'still'; setView(words() && lyrics.state === 'ready' ? 'both' : 'cover'); draw(t); }
  const left = side() === 'left' ? EDGE : innerWidth - EDGE - WIDE; if (big || mode() === 'paper') place(t, left);
  if (big && up > .98) return void sing(t, { alpha: 0 }); // nothing of the paper shows through
  paper.draw(t, { home: [left + 60, innerHeight - 150], side: side(), talk, dim: .72 + .28 * up });
  const room = sing(t, { left, wide: WIDE, base: innerHeight - BASE, alpha: big ? 0 : up * said, from: [left, innerHeight - 209] }); talk += (up * (.55 + .45 * room) - talk) * (1 - Math.exp(-dt * 2));
}
start().then(load).then(() => requestAnimationFrame(frame));
