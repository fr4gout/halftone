// Covers made of dots. They condense out of nothing when they scroll into view, and turn into the real picture when pointed at.
import { look } from './core.js';
const pics = new Map(), live = new Map(), moving = new Set();
const picture = url => { if (url.getContext) return createImageBitmap(url); if (!pics.has(url)) { if (pics.size > 300) pics.clear(); pics.set(url, fetch(url).then(r => r.blob()).then(createImageBitmap)); } return pics.get(url); };
const small = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
const seen = new IntersectionObserver(list => { for (const e of list) if (e.isIntersecting) { const s = live.get(e.target); if (s) { s.grow = 1; go(s); } seen.unobserve(e.target); } });

/** Fills canvas c with n by n dots of the picture at url (or in a canvas); size is its edge in CSS pixels. */
export function thumb(c, url, n = 24, size = 52) {
  c.width = c.height = Math.round(size * Math.min(2, devicePixelRatio));
  const s = { c, n, g: c.getContext('2d'), img: null, px: null, in: 0, grow: 0, real: 0, goal: 0 };
  live.set(c, s); seen.observe(c);
  if (url) picture(url).then(img => {
    small.canvas.width = small.canvas.height = n; small.drawImage(img, 0, 0, n, n);
    s.img = img; s.px = small.getImageData(0, 0, n, n).data; s.in = Math.min(s.in, .15);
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

function go(s) { if (!moving.size) requestAnimationFrame(tick); if (!moving.has(s)) { s.at = performance.now(); moving.add(s); } }
function tick(t) {
  const began = performance.now();
  for (const s of [...moving]) {
    if (performance.now() - began > 5) break; // the rest get their turn next frame
    if (!s.c.isConnected) { live.delete(s.c); moving.delete(s); continue; }
    const dt = Math.max(0, Math.min(.1, (t - s.at) / 1000)); s.at = t; moving.delete(s); moving.add(s); // to the back of the queue
    s.in = look.calm ? s.grow : Math.min(s.grow, s.in + dt * 1.5);
    s.real += (s.goal - s.real) * (look.calm ? 1 : 1 - Math.exp(-dt * 9)); if (Math.abs(s.goal - s.real) < .01) s.real = s.goal;
    draw(s); if (s.in === s.grow && s.real === s.goal) moving.delete(s);
  }
  if (moving.size) requestAnimationFrame(tick);
}
function draw({ g, c, n, px, img, in: grown, real }) {
  const S = c.width, k = S / n, mid = (n - 1) / 2, square = look.dots === 'square' || k < 3; // tiny dots are squares anyway, and cheaper g.clearRect(0, 0, S, S);
  for (let i = 0; i < n * n; i++) {
    const x = i % n, y = i / n | 0, r = px ? px[i * 4] : 40, gr = px ? px[i * 4 + 1] : 46, b = px ? px[i * 4 + 2] : 45, l = (r * .3 + gr * .6 + b * .1) / 255;
    const wave = Math.max(0, Math.min(1, grown * 2.2 - Math.hypot(x - mid, y - mid) / mid * .85)), dot = (.34 + .6 * Math.sqrt(l)) * wave, size = k * (dot + (1.05 - dot) * real);
    g.fillStyle = `rgb(${Math.min(255, r * 1.15 + 8) | 0} ${Math.min(255, gr * 1.15 + 8) | 0} ${Math.min(255, b * 1.15 + 8) | 0})`;
    if (square || size > k) g.fillRect(x * k + (k - size) / 2, y * k + (k - size) / 2, size, size);
    else { g.beginPath(); g.arc((x + .5) * k, (y + .5) * k, size / 2, 0, 6.2832); g.fill(); }
  }
  if (img && real > .02) { g.globalAlpha = real * real; g.drawImage(img, 0, 0, S, S); g.globalAlpha = 1; }
}
