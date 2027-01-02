// Controls made of dots: icons, the play key, the top bar's ripple and the seek line.
import { now, accent, css, clock } from './core.js';
import { levels } from './stage.js';

export { icon } from './icons.js';

function sharp(c) {
  const d = Math.min(2, devicePixelRatio), w = c.clientWidth, h = c.clientHeight, g = c.getContext('2d');
  if (c.width !== Math.round(w * d) || c.height !== Math.round(h * d)) { c.width = Math.round(w * d); c.height = Math.round(h * d); }
  g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, w, h); return [g, w, h];
}
const dot = (g, x, y, r) => { g.beginPath(); g.arc(x, y, r, 0, 6.2832); g.fill(); };

/* Play key: a solid block that frays into dots on both sides. Each row of the fray is one band of the sound. */
const PLAY = [[-7, -11, 2.5, -5.8, 2.5, 5.8, -7, 11], [2, -6, 12, 0, 12, 0, 2, 6]], PAUSE = [[-9, -11, -3, -11, -3, 11, -9, 11], [3, -11, 9, -11, 9, 11, 3, 11]];
const shape = PLAY.map(p => [...p]), fray = new Float32Array(14);
let press = 0;
export function playKey(canvas, dt, hover, down) {
  const [g, w, h] = sharp(canvas), c = w / 2, S = 4, half = 26, k = 1 - Math.exp(-dt * 14);
  press += ((down ? 1 : 0) - press) * k;
  g.fillStyle = hover ? '#fff3e2' : css(accent);
  g.beginPath();
  for (let y = 0; y < 14; y++) {
    const v = now.playing ? levels[Math.abs(y - 6.5) * 5 | 0] : 0; fray[y] += ((6 + v * 38) * (1 - press * .7) - fray[y]) * k;
    for (let x = 0; x < 9; x++) {
      const size = S * Math.min(1, 1.05 - x * S / (fray[y] + 4)); if (size < .5) continue;
      for (const side of [-1, 1]) g.rect(c + side * (half + x * S + S / 2) - size / 2, h / 2 + (y - 7) * S + (S - size) / 2, size, size);
    }
  }
  g.rect(c - half, h / 2 - 28, half * 2, 56); g.fill();
  g.fillStyle = '#050607';
  shape.forEach((p, i) => {
    const goal = (now.playing ? PAUSE : PLAY)[i]; g.beginPath();
    for (let j = 0; j < 8; j += 2) { p[j] += (goal[j] - p[j]) * k; p[j + 1] += (goal[j + 1] - p[j + 1]) * k; g.lineTo(c + p[j], h / 2 + p[j + 1]); }
    g.fill();
  });
}

/* The line under the top bar is also the search bar's: it gathers beneath the words when you search, and typing sends a pulse along it. */
let gather = 0, typed = 9;
export const tap = () => { typed = 0; };
export function ripple(canvas, dt, focus, room) {
  const [g, w] = sharp(canvas), step = 6, cols = Math.ceil(w / step), tint = css(accent);
  gather += ((focus ? 1 : 0) - gather) * (1 - Math.exp(-dt * 8)); typed += dt;
  const squeeze = 1 - gather * (1 - room / w);
  for (let c = 0; c < cols; c++) {
    const m = Math.abs(c + .5 - cols / 2) / (cols / 2), pulse = Math.exp(-(((m - typed * 1.9) / .09) ** 2)) * Math.max(0, 1 - typed * 1.4);
    const l = Math.min(1, levels[Math.min(47, m * 48 | 0)] * (1 - m * .35) * (1 - gather * .45) + pulse), x = w / 2 + (c * step + 3 - w / 2) * squeeze, edge = Math.min(1, (1 - m) * (2.6 + gather * 10));
    for (let y = 0; y < 4; y++) {
      const v = y ? Math.min(1, (l - y * .22) * 3) : 1; if (v <= 0) break;
      g.globalAlpha = edge * (y ? v * (.75 - y * .15) : Math.min(1, .22 + l * .7 + gather * .45)); g.fillStyle = l > .3 || gather > .5 ? tint : '#8b9492'; dot(g, x, 2 + y * 5, y ? 1.1 * v : .8 + l * .7);
    }
  }
  g.globalAlpha = 1;
}
/* Beside the player's name: five bars of dots. */
export function meter(canvas) {
  const [g, , h] = sharp(canvas); g.fillStyle = css(accent);
  for (let x = 0; x < 5; x++) { const v = now.playing ? levels[2 + x * 8] * 5 : 0; for (let y = 0; y < 5; y++) { g.globalAlpha = y ? Math.max(.12, Math.min(1, v - y + .5)) : 1; dot(g, 2 + x * 4, h - 2.5 - y * 4, 1.4); } }
  g.globalAlpha = 1;
}

/* Seek line: one fine row of dots. What has been heard stands as the shape of its loudness, as high as there is room, and the dots rise to the pointer. */
export const heard = new Float32Array(720);
let loud = 0, usual = .4;
export function listen(dt) {
  let sum = 0; for (let i = 0; i < 40; i++) sum += levels[i];
  loud += ((now.playing ? Math.min(1, (sum / 40) ** 1.5 * 1.5) : 0) - loud) * (1 - Math.exp(-dt * 16));
  if (!now.playing || !now.dur) return;
  usual += (loud - usual) * (1 - Math.exp(-dt / 6));
  const i = Math.min(719, clock() / now.dur * 720 | 0); heard[i] = Math.max(heard[i] * .97, Math.min(1, .42 + (loud / Math.max(.08, usual) - 1) * 1.1));
}
export function line(canvas, t, over) {
  const [g, w, h] = sharp(canvas), step = 4, cols = Math.floor(w / step), mid = h / 2, rows = Math.min(4, (mid - 1) / step | 0), x0 = now.dur ? Math.min(1, t / now.dur) * w : 0, tint = css(accent);
  for (let c = 0; c < cols; c++) {
    const x = c * step + 2, past = x <= x0, near = Math.max(0, 1 - Math.abs(x - x0) / 26), v = heard[Math.floor(c / cols * 720)];
    g.fillStyle = past ? tint : over >= 0 && x <= over ? '#aab2b0' : '#56605f';
    dot(g, x, mid, past ? 1.15 : .8);
    const tall = Math.max(past ? Math.max(0, v - .3) * 5.2 : 0, near * loud * 4.5, over >= 0 ? Math.max(0, 1 - Math.abs(x - over) / 22) * 1.6 : 0);
    for (let r = 1; r <= rows; r++) { const a = Math.min(1, tall * rows / 4 - r + 1); if (a <= .05) break; g.globalAlpha = a * (1 - r * .13); dot(g, x, mid - step * r, 1.05); dot(g, x, mid + step * r, 1.05); } g.globalAlpha = 1;
  }
  if (now.dur) { g.fillStyle = '#fff8ee'; g.shadowColor = tint; g.shadowBlur = 10; dot(g, Math.max(3, Math.min(w - 3, x0)), mid, 2.8); g.shadowBlur = 0; }
}
