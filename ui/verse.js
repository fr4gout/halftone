// Lyrics on the wallpaper. Dots leave the song's cover, fly up and land as the words, each just before it is sung;
// a word is type once it stands, lifts and glows while it is sung, and the finished line rises off as dots again.
// Everything follows from where the song is, so jumping around in it or pausing always shows the right picture.
import { lyrics, accent, cover, on, fft, meter, activeLine, lyricTime, look } from './core.js';
import { director } from './camera.js';

const FONT = '"Cascadia Mono", "Cascadia Code", Consolas, "Nirmala UI", monospace', INK = [255, 250, 240], N = 30, CELL = 4;
const FLY = .8, EARLY = .14, LEAVE = .7; // seconds a dot is in the air, a word stands before its turn, and a word takes to go
const clamp = v => Math.min(1, Math.max(0, v)), fract = v => v - Math.floor(v), soft = v => v * v * (3 - 2 * v);

export function verse(canvas) {
  const g = canvas.getContext('2d'), pen = new OffscreenCanvas(8, 8).getContext('2d', { willReadFrequently: true }), small = new OffscreenCanvas(N, N).getContext('2d', { willReadFrequently: true }), drums = meter(), direct = director();
  let made = new WeakMap(), seeds = [], beat = 0, last = 0, moving = 0, along = .5, D = 1, see = (x, y) => [x, y, 1];
  /* The cover's dots, the loose ones on its right first in line, in the places where the widget draws them. */
  on('cover', () => {
    small.imageSmoothingQuality = 'high'; small.drawImage(cover, 0, 0, N, N); const px = small.getImageData(0, 0, N, N).data; seeds = [];
    for (let i = 0; i < N * N; i++) { const c = [px[i * 4], px[i * 4 + 1], px[i * 4 + 2]], x = i % N; if (c[0] * .3 + c[1] * .59 + c[2] * .11 > 34 && x > N * .3) for (let n = x > N * .6 ? 3 : 1; n--;) seeds.push({ x: x * CELL + 2, y: (i / N | 0) * CELL + 2, c }); }
  });

  const wrap = (text, size, wide) => {
    pen.font = `600 ${size}px ${FONT}`; const rows = []; let row = '';
    for (const word of text.split(/(?<=\s)|(?<=[\u3000-\u9fff\uac00-\ud7af])/)) { if (row && pen.measureText((row + word).trimEnd()).width > wide) { rows.push(row.trimEnd()); row = ''; } row += word; }
    return [...rows, row.trimEnd()].filter(Boolean);
  };
  /** A line set in type: its words, each with its place, its turn in the singing (0..1) and the dots it is made of. */
  function set(l, wide) {
    if (made.has(l)) return made.get(l);
    let size = 46, rows; while ((rows = wrap(l.text, size, wide)).length > 3 || rows.some(r => pen.measureText(r).width > wide)) if ((size -= 2) < 20) break;
    const high = size * 1.22, tall = rows.length * high, d = 2, step = size / 13, words = []; pen.canvas.width = wide * d; pen.canvas.height = (tall + size * .3) * d; pen.setTransform(d, 0, 0, d, 0, 0); pen.font = `600 ${size}px ${FONT}`; pen.fillStyle = '#fff';
    let all = 0; rows.forEach((r, row) => {
      pen.fillText(r, 0, row * high + size * .95);
      const whole = /[\u0590-\u08ff]/.test(r); let done = ''; // written right to left: the row stays in one piece, so its order is right
      for (const text of whole ? [r] : r.split(/(?<=\s)|(?<=[\u3000-\u9fff\uac00-\ud7af])/)) { const x = pen.measureText(done).width, w = pen.measureText(text).width; words.push({ text, row, x, w, from: all, dots: [] }); done += text; all += w; }
    });
    for (const w of words) { w.to = (w.from + w.w) / all; w.from /= all; }
    const px = pen.getImageData(0, 0, pen.canvas.width, pen.canvas.height).data;
    for (let y = 0, j = 0; y < tall + size * .3 - 1; y += step * .87, j++) for (let x = j % 2 * step / 2; x < wide - 1; x += step) {
      const a = px[((y * d | 0) * pen.canvas.width + (x * d | 0)) * 4 + 3] / 255; if (a < .3) continue;
      const row = Math.min(rows.length - 1, y / high | 0), h = fract(Math.abs(Math.sin(x * 12.9898 + y * 78.233) * 43758.5453)); words.findLast(w => w.row === row && w.x <= x + 1)?.dots.push({ x, y, r: step * (.28 + .26 * a), h, h2: fract(h * 97), h3: fract(h * 389) });
    }
    const v = { size, high, tall, words }; made.set(l, v); return v;
  }
  /** The camera on the words: the same shots as on the lyrics page, never one of the last three again. `see` answers where
   *  a place on the flat page ends up on screen, and how much nearer it is. The words' whole box always stays in the picture. */
  function film(dt, i, lt, left, wide, above, W) {
    const l = lyrics.lines[i], shot = direct(dt, i), still = look.calm || localStorage.camera === 'still';
    moving += ((still ? 0 : 1) - moving) * (1 - Math.exp(-dt * 2)); along += ((l ? clamp((lt - l.t) / times(i).long) : .5) - along) * (1 - Math.exp(-dt * 1.4));
    const [turn, tilt, roll] = [shot[0] * 1.7, shot[1] * 1.7, shot[2] * 1.4].map(v => v * moving), zoom = 1 + ((1 / (1 + (shot[3] - 1) * .85)) * (1 + beat * .012) - 1) * moving, cx = left + wide / 2, cy = above - 62;
    const [ct, st, ci, si, cr, sr] = [Math.cos(turn), Math.sin(turn), Math.cos(tilt), Math.sin(tilt), Math.cos(roll), Math.sin(roll)], far = 640;
    const flat = (x, y) => { x -= cx; y -= cy; const a = x * cr - y * sr, b = x * sr + y * cr, z = a * st + b * si, k = zoom * far / (far - z); return [cx + a * ct * k, cy + b * ci * k, k]; };
    const box = [[left, above - 150], [left + wide, above - 150], [left, above], [left + wide, above]].map(p => flat(...p)), xs = box.map(p => p[0]), low = Math.max(...box.map(p => p[1]));
    let dx = (.5 - along) * 70 * shot[5] * moving, dy = shot[4] * 12 * moving; dx = Math.max(28 - Math.min(...xs), Math.min(W - 28 - Math.max(...xs), dx)); dy = Math.min(above + 4 - low, dy);
    see = (x, y) => { const p = flat(x, y); return [p[0] + dx, p[1] + dy, p[2]]; };
  }
  /** When a line is sung, and when it makes room. */
  function times(i) {
    const l = lyrics.lines[i], next = lyrics.lines[i + 1], long = Math.max(.4, Math.min(l.end - l.t - .45, .7 + l.text.length * .12)), close = next && next.t - l.end < .6;
    return { long, leave: Math.max(l.t + long * .9, close ? next.t - .55 : l.end + .4) };
  }
  const ink = (c, alpha) => { g.fillStyle = `rgb(${c[0] | 0} ${c[1] | 0} ${c[2] | 0} / ${alpha})`; }, blend = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];

  /** One line at this moment of the song. */
  function line(i, lt, left, base, wide, from, tint) {
    const l = lyrics.lines[i], v = set(l, wide), { long, leave } = times(i), top = base - v.tall, k = (lt - l.t) / long; g.font = `600 ${v.size}px ${FONT}`;
    for (const w of v.words) {
      const land = l.t - EARLY + w.from * long * .9, go = leave + w.from * .15, stand = look.calm ? clamp((lt - l.t + .3) / .3) : clamp((lt - land + .06) / .16), gone = clamp((lt - go) / (look.calm ? .3 : LEAVE)); if (gone === 1) continue;
      const sung = clamp((k - w.from) / (w.to - w.from)), now = Math.sin(Math.PI * clamp((k - w.from + .02) / (w.to - w.from + .04))) * (look.calm ? 0 : 1), x = left + w.x, y = top + w.row * v.high + v.size * .95 - now * (4 + beat * 4);
      if (!look.calm && stand < 1 && seeds.length) for (const d of w.dots) { // out of the cover, round in an arc, into its letter
        const p = clamp((lt - land + FLY + d.h * .22 - .05) / FLY); if (!p) continue; const e = soft(p), q = 1 - e, s = seeds[(d.h2 * 7919 + d.x * 31 + d.y * 17 | 0) % seeds.length], x0 = from[0] + s.x, y0 = from[1] + s.y, [x1, y1, near] = see(left + d.x, top + d.y);
        const a = q * q * q, b = 3 * q * q * e, c = 3 * q * e * e, f = e * e * e;
        ink(blend(s.c, tint, soft(clamp(e * 1.5 - .45))), Math.min(1, p * 5) * (1 - stand)); g.beginPath();
        g.arc(a * x0 + b * (x0 + 50 + d.h * 130) + c * (x1 - 30 - d.h3 * 90) + f * x1, a * y0 + b * (y0 - 10 - d.h3 * 70) + c * (y1 + 26 + d.h * 54) + f * y1, (1.7 + (d.r * near - 1.7) * e) * (1 + Math.sin(e * 3.1416) * .25), 0, 6.2832); g.fill();
      }
      if (stand && !gone) { // standing: type that fills with light, brightest where the voice is
        const fill = g.createLinearGradient(0, 0, w.w + 1, 0), dark = `rgb(${tint.map(c => c | 0).join(' ')})`, lit = `rgb(${INK.join(' ')})`; fill.addColorStop(0, sung ? lit : dark); if (sung > 0 && sung < 1) { fill.addColorStop(sung, lit); fill.addColorStop(Math.min(1, sung + .16), dark); } fill.addColorStop(1, sung === 1 ? lit : dark);
        const was = g.globalAlpha; g.globalAlpha = was * stand; g.fillStyle = fill; if (now > .02) { g.shadowColor = `rgb(${tint.map(c => c | 0).join(' ')} / ${now * .8})`; g.shadowBlur = (14 + beat * 14) * now; } const o = see(x, y), r = see(x + w.w, y), u = see(x, y - v.size); g.save(); g.setTransform(D * (r[0] - o[0]) / w.w, D * (r[1] - o[1]) / w.w, D * (o[0] - u[0]) / v.size, D * (o[1] - u[1]) / v.size, D * o[0], D * o[1]); g.fillText(w.text, 0, 0); g.restore(); g.shadowBlur = 0; g.shadowColor = 'transparent'; g.globalAlpha = was;
      }
      if (gone) for (const d of w.dots) { // up and off, the way embers go
        const b = clamp(gone * 1.35 - d.h * .35), r = d.r * (1 - b * .75); if (b === 1) continue;
        ink(blend(INK, tint, clamp(b * 2.2)), (1 - b) ** 1.4); const o = see(left + d.x + Math.sin(b * 4 + d.h2 * 6.2832) * b * 12 + b * b * 34, top + d.y - b ** 1.6 * (34 + d.h3 * 78)); g.beginPath(); g.arc(o[0], o[1], r * o[2], 0, 6.2832); g.fill();
      }
    }
  }

  /** Draws the words so that they end at `base`, `wide` across from `left`, out of the cover whose corner is at `from`. Answers how much room they take, 0 with nothing to sing. */
  return function draw(t, { left, base, wide, alpha, from }) {
    const d = Math.min(2, devicePixelRatio), W = canvas.clientWidth, H = canvas.clientHeight, dt = Math.min(.05, (t - last) / 1000); last = t; D = d; if (canvas.width !== Math.round(W * d) || canvas.height !== Math.round(H * d)) { canvas.width = Math.round(W * d); canvas.height = Math.round(H * d); }
    g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, W, H); if (!lyrics.synced || alpha < .01) return 0;
    const hit = drums(fft, 0, 10, dt); beat += (hit - beat) * (1 - Math.exp(-dt * (hit > beat ? 60 : 7)));
    const lt = lyricTime(), i = activeLine(lyrics.lines, lt + FLY + EARLY), tint = accent.map(c => Math.min(255, c * 255)), above = base - 46; let room = 0; film(dt, activeLine(lyrics.lines, lt), lt, left, wide, above, W); g.textBaseline = 'alphabetic'; g.globalAlpha = alpha;
    for (let j = Math.max(0, i - 2); j <= i; j++) if (lt < times(j).leave + .15 + LEAVE) { line(j, lt, left, above, wide, from, tint); room = 1; }
    const l = lyrics.lines[i], next = lyrics.lines[i + 1], wait = next && next.t - FLY - EARLY - lt; // the next line waits below, and is gone when its dots take off
    if (wait > 0 && wait < 11) {
      const show = Math.min(clamp((lt - (l?.t ?? -9)) / .6), clamp(wait / .3)); g.font = `400 19px ${FONT}`; ink(tint, .62 * show); let s = next.text; while (s.length > 4 && g.measureText(s).width > wide) s = s.slice(0, -2).trimEnd() + '…'; g.fillText(s, left, base - 6 + (1 - soft(clamp((lt - (l?.t ?? -9)) / .6))) * 10); room = 1;
    }
    g.globalAlpha = 1; return room;
  };
}
