// Covers made of dots. They condense out of nothing when they scroll into view, and turn into the real picture when pointed at.
// On the home page they stay dots: a wave runs out from the pointer, and the first of a row moves with the beat.
import { look, now, fft, meter, on } from './core.js';
const pics = new Map(), live = new WeakMap(), moving = new Set(); // live is weak: a cover that left the page takes its picture along
/** The picture, decoded no larger than it is shown. The newest 60 are kept. */
function picture(url, S) {
  const fit = { resizeWidth: S, resizeHeight: S, resizeQuality: 'high' }; if (url.getContext) return createImageBitmap(url, fit);
  const id = `${S} ${url}`; if (pics.has(id)) return pics.get(id);
  const got = fetch(url).then(r => r.blob()).then(b => createImageBitmap(b, fit)); got.catch(() => pics.delete(id)); // a failed one gets another go
  pics.set(id, got); if (pics.size > 60) pics.delete(pics.keys().next().value); return got;
}
const small = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
const seen = new IntersectionObserver(list => { for (const e of list) { const s = live.get(e.target); if (s) { s.seen = e.isIntersecting; if (s.seen) { s.grow = 1; go(s); } } if (e.isIntersecting && !s?.beat) seen.unobserve(e.target); } });
const beating = new Set(), drums = meter(); let pulse = 0, pulsed = 0;
const beats = s => s.beat && s.seen && now.playing && !look.calm && s.c.checkVisibility({ visibilityProperty: true });
on('now', () => { for (const s of beating) if (!s.c.isConnected) beating.delete(s); else if (beats(s)) go(s); });

/** Fills canvas c with n by n dots of the picture at url (or in a canvas); size is its edge in CSS pixels. dots: never shown as the real picture, so none is kept. beat: moves with the music. floor: a canvas that mirrors the lowest part. */
export function thumb(c, url, n = 24, size = 52, { dots = false, beat = false, floor = null } = {}) {
  c.width = c.height = Math.round(size * Math.min(2, devicePixelRatio));
  const s = { c, n, g: c.getContext('2d'), img: null, px: null, in: 0, grow: 0, real: 0, goal: 0, beat, floor, hot: 0, over: 0, hit: -9, x: .5, y: .5, t: 0, seen: false };
  moving.delete(live.get(c)); beating.delete(live.get(c)); if (beat) beating.add(s); live.set(c, s); seen.observe(c);
  if (url) s.ready = picture(url, dots ? n * 2 : c.width).then(img => {
    small.canvas.width = small.canvas.height = n; small.drawImage(img, 0, 0, n, n);
    s.img = dots ? null : img; s.px = small.getImageData(0, 0, n, n).data; s.in = Math.min(s.in, .15);
    let r = 0, g = 0, b = 0; for (let i = 0; i < s.px.length; i += 4) { const w = 1 + Math.max(s.px[i], s.px[i + 1], s.px[i + 2]) - Math.min(s.px[i], s.px[i + 1], s.px[i + 2]); r += s.px[i] * w; g += s.px[i + 1] * w; b += s.px[i + 2] * w; }
    const top = Math.max(r, g, b, 1); c.tint = `rgb(${r / top * 200 | 0} ${g / top * 200 | 0} ${b / top * 200 | 0})`; go(s);
  }).catch(() => {});
  return c;
}
/** Shows the real picture while the element is pointed at or focused. */
export function reveal(el, c, also) {
  const set = v => () => { const s = live.get(c); if (s) { s.goal = v; go(s); } also?.(v); };
  el.addEventListener('pointerenter', set(1)); el.addEventListener('pointerleave', set(0)); el.addEventListener('focus', set(1)); el.addEventListener('blur', set(0));
}
/** A wave runs through the dots from where the pointer comes in, and they swell under it. */
export function wave(el, c, also) {
  const at = e => { const s = live.get(c), r = c.getBoundingClientRect(); if (s) { s.x = (e.clientX - r.left) / r.width; s.y = (e.clientY - r.top) / r.height; } };
  const set = (v, e) => { const s = live.get(c); if (s) { s.over = v; if (v) { if (e) at(e); else s.x = s.y = .5; s.hit = performance.now() / 1000; } go(s); } also?.(v); };
  el.addEventListener('pointerenter', e => set(1, e)); el.addEventListener('pointermove', at); el.addEventListener('pointerleave', () => set(0)); el.addEventListener('focus', () => el.matches(':focus-visible') && set(1)); el.addEventListener('blur', () => set(0));
}
/** The label of a record: the cover of canvas from in a ring of dots, once it is there. */
export const label = (c, from) => live.get(from)?.ready?.then(() => {
  const { px, n } = live.get(from) || {}; if (!px) return;
  const S = c.width = c.height = 156, R = S / 2, m = 22, k = S / m, g = c.getContext('2d'); g.fillStyle = '#0c0f10'; g.beginPath(); g.arc(R, R, R, 0, 6.2832); g.fill();
  for (let i = 0; i < m * m; i++) {
    const x = (i % m + .5) * k, y = ((i / m | 0) + .5) * k, far = Math.hypot(x - R, y - R); if (far > R - k / 2 || far < 10) continue;
    const j = ((y / S * n | 0) * n + (x / S * n | 0)) * 4, [r, gr, b] = px.subarray(j, j + 3); g.fillStyle = `rgb(${r + 18} ${gr + 18} ${b + 18})`; g.beginPath(); g.arc(x, y, k * (.26 + .26 * Math.sqrt((r * .3 + gr * .59 + b * .11) / 255)), 0, 6.2832); g.fill();
  }
});
/** The dots of cover c fly into the element to. The sheet they fly on is there only for the flight. */
export function fly(c, to) {
  const s = live.get(c), a = c.getBoundingClientRect(), b = to.getBoundingClientRect(); if (look.calm || !s?.px || !b.width) return;
  const sheet = document.createElement('canvas'), d = Math.min(2, devicePixelRatio), g = sheet.getContext('2d'), dots = [], began = performance.now(), { n, px } = s;
  sheet.className = 'fly'; sheet.ariaHidden = 'true'; sheet.width = innerWidth * d; sheet.height = innerHeight * d; document.body.append(sheet); g.scale(d, d);
  for (let i = 0; i < n * n; i++) {
    const u = (i % n + .5) / n, v = ((i / n | 0) + .5) / n, h = Math.random(), [r, gr, bl] = px.subarray(i * 4, i * 4 + 3), l = (r * .3 + gr * .59 + bl * .11) / 255; if (l < .07 || (n > 30 && h < .3)) continue;
    const x = a.left + u * a.width, y = a.top + v * a.height, X = b.left + u * b.width, Y = b.top + v * b.height;
    dots.push({ x, y, X, Y, mx: x + (X - x) * .3 + (h - .5) * 260, my: Math.min(y, Y) - 60 - h * 160, r: a.width / n * (.2 + .3 * Math.sqrt(l)), late: (1 - v) * .28 + h * .22, c: `rgb(${r} ${gr} ${bl})` });
  }
  const step = t => {
    const at = (t - began) / 1000; if (at > 1.35) return sheet.remove(); g.clearRect(0, 0, innerWidth, innerHeight);
    for (const p of dots) { const v = (at - p.late) / .8; if (v <= 0 || v >= 1) continue; const e = v * v * (3 - 2 * v), q = 1 - e; g.fillStyle = p.c; g.beginPath(); g.arc(q * q * p.x + 2 * q * e * p.mx + e * e * p.X, q * q * p.y + 2 * q * e * p.my + e * e * p.Y, p.r * q + 1.2 * e, 0, 6.2832); g.fill(); }
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step); s.in = .15; go(s); // the cover itself condenses anew
}

function go(s) { if (!moving.size) requestAnimationFrame(tick); if (!moving.has(s)) { s.at = performance.now(); moving.add(s); } }
function tick(t) {
  const began = performance.now(); if (beating.size) { pulse += (drums(fft, 0, 10, Math.min(.1, (t - pulsed) / 1000)) - pulse) * .5; pulsed = t; }
  for (const s of [...moving]) {
    if (performance.now() - began > 5) break; // the rest get their turn next frame
    if (!s.c.isConnected) { live.delete(s.c); moving.delete(s); continue; }
    if (s.beat && s.in === s.grow && !s.over && !s.hot && s.t > 1.5 && t - s.at < 30) continue; // 30 times a second is plenty for the beat alone
    const dt = Math.max(0, Math.min(.1, (t - s.at) / 1000)); s.at = t; moving.delete(s); moving.add(s); // to the back of the queue
    s.in = look.calm ? s.grow : Math.min(s.grow, s.in + dt * 1.5);
    s.real += (s.goal - s.real) * (look.calm ? 1 : 1 - Math.exp(-dt * 9)); if (Math.abs(s.goal - s.real) < .01) s.real = s.goal;
    s.hot += (s.over - s.hot) * (1 - Math.exp(-dt * 11)); if (Math.abs(s.over - s.hot) < .01) s.hot = s.over; s.t = look.calm ? 9 : t / 1000 - s.hit;
    draw(s); if (s.in === s.grow && s.real === s.goal && s.hot === 0 && s.t > 1.5 && !beats(s)) moving.delete(s);
  }
  if (moving.size) requestAnimationFrame(tick);
}
function draw(s) {
  const { g, c, n, px, img, in: grown, real, hot, t, beat } = s, stirred = hot > 0 || t < 1.5;
  const S = c.width, k = S / n, mid = (n - 1) / 2, square = look.dots === 'square' || k < 3; // tiny dots are squares anyway, and cheaper
  g.clearRect(0, 0, S, S);
  for (let i = 0; i < n * n; i++) {
    const x = i % n, y = i / n | 0, r = px ? px[i * 4] : 40, gr = px ? px[i * 4 + 1] : 46, b = px ? px[i * 4 + 2] : 45, l = (r * .3 + gr * .6 + b * .1) / 255;
    const come = Math.max(0, Math.min(1, grown * 2.2 - Math.hypot(x - mid, y - mid) / mid * .85)), dot = (.34 + .6 * Math.sqrt(l)) * come; let size = k * (dot + (1.05 - dot) * real), up = 1.15, dx = 0, dy = 0;
    if (beat) size += k * pulse * .3 * Math.max(0, 1 - Math.hypot(x - mid, y - mid) / n) * come;
    if (stirred) {
      const u = (x + .5) / n - s.x, v = (y + .5) / n - s.y, far = Math.hypot(u, v), front = Math.exp(-(((far - t * 1.15) * 7) ** 2)) * Math.max(0, Math.min(1, 1.4 - t)), near = Math.exp(-far * far * 16) * hot, lift = (front * 2.2 + near * .8) * k * .5 / (far + .001);
      size += k * (hot * .16 + near * .3 + front * .42) * come; up += front * .5 + near * .25; dx = u * lift; dy = v * lift;
    }
    if (!img) size = Math.min(size, k * 1.45);
    g.fillStyle = `rgb(${Math.min(255, r * up + 8) | 0} ${Math.min(255, gr * up + 8) | 0} ${Math.min(255, b * up + 8) | 0})`;
    if (square || (real && size > k)) g.fillRect(x * k + (k - size) / 2 + dx, y * k + (k - size) / 2 + dy, size, size);
    else { g.beginPath(); g.arc((x + .5) * k + dx, (y + .5) * k + dy, size / 2, 0, 6.2832); g.fill(); }
  }
  if (img && real > .02) { g.globalAlpha = real * real; g.drawImage(img, 0, 0, S, S); g.globalAlpha = 1; }
  if (s.floor) { // drawn and not left to the browser, which would mirror it anew in every frame
    const f = s.floor, h = f.height = Math.round(S * .3), m = f.getContext('2d'); f.width = S; m.scale(1, -1); m.drawImage(c, 0, S - h, S, h, 0, -h, S, h); m.setTransform(1, 0, 0, 1, 0, 0);
    const fade = m.createLinearGradient(0, 0, 0, h); fade.addColorStop(0, '#0000004d'); fade.addColorStop(1, '#0000'); m.globalCompositeOperation = 'destination-in'; m.fillStyle = fade; m.fillRect(0, 0, S, h);
  }
}
