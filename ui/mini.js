// The desktop widget. One canvas behind the words: the cover in dots that come loose with the sound, and sound bars that are also the progress line.
import { now, fft, lyrics, cover, accent, css, on, clock, control, invoke, activeLine, lyricTime, appName, start, look } from './core.js';
import { icon } from './icons.js';

const $ = id => document.getElementById(id), art = $('art'), g = art.getContext('2d'), line = $('line');
const N = 30, CELL = 4, STEP = 6;
/* The live wallpaper opens this page a second time as its buttons: no frame, keys always out, and no words, because the wallpaper has them. */
const wall = new URLSearchParams(location.search).has('keys'); let bare = false, LEFT = 146, rest = false;
function dress() { bare = wall && localStorage.wallLook === 'cover'; LEFT = bare ? 2 : 146; document.body.classList.toggle('wall', wall); document.body.classList.toggle('bare', bare); }
dress(); addEventListener('storage', dress);
const small = Object.assign(document.createElement('canvas'), { width: N, height: N }).getContext('2d', { willReadFrequently: true });
const loose = Float32Array.from({ length: N * N }, () => Math.random()), bars = new Float32Array(240);
let awake = performance.now(), at = ''; // when something last moved
let px = null, old = null, born = 0, shown = null, tall = 0, falling = false, bass = 0, last = performance.now(), tint = css(accent);

const swap = (el, s) => { if (el.textContent === s) return; el.textContent = s; el.classList.remove('swap'); void el.offsetWidth; el.classList.add('swap'); };
on('now', () => {
  swap($('title'), now.title || 'Nothing is playing');
  swap($('artist'), now.title ? [now.artist, now.playing ? appName(now.app) : 'paused'].filter(Boolean).join(' · ') : 'Start a song in any player');
  icon($('toggle'), now.playing ? 'pause' : 'play'); document.body.classList.toggle('faint', wall && !now.playing); document.body.classList.toggle('none', wall && !now.title);
});
on('cover', () => {
  awake = performance.now();
  small.imageSmoothingQuality = 'high'; small.drawImage(cover, 0, 0, N, N); old = px; px = small.getImageData(0, 0, N, N).data; born = performance.now(); falling = false;
  tint = css(accent); document.documentElement.style.setProperty('--accent', tint);
});
let gone = 1;
const show = on => { awake = performance.now(); gone = on ? 0 : performance.now(); document.querySelector('main').classList.toggle('out', !on); if (on) { old = null; falling = true; born = performance.now(); } }; // the dots of the big cover rain in and build the small one
const T = globalThis.__TAURI__; T?.event.listen(wall ? 'wall-keys' : 'widget', e => show(e.payload)); if (!T) globalThis.show = show; if (!T || wall) show(true); else invoke('widget_out').then(out => { if (out && gone === 1) show(true); }); // it may have been sent out before this page could listen
if (wall) T?.event.listen('wall-rest', e => { rest = !!e.payload[Math.min(+localStorage.wallScreen || 0, e.payload.length - 1)]; });
document.querySelector('.deck').onclick = e => { const a = e.target.closest('button')?.dataset.do; if (a) control(a); };
for (const b of document.querySelectorAll('[data-do]')) if (b.id !== 'toggle') icon(b, b.dataset.do);
icon($('open'), 'focus');
$('open').onclick = () => invoke('window', { action: 'restore' });

/** The cover, its right side flaking off. `out` runs 0 to 1 as an old cover blows away, or 1 to 0 as a new one gathers. `fall`: from above instead of from the right. */
function picture(data, out, t, h, fall) {
  const top = (h - N * CELL) / 2, round = look.dots && look.dots !== 'square', ring = look.dots === 'ring', ink = look.dots === 'ink';
  g.strokeStyle = g.fillStyle = tint;
  for (let i = 0; i < N * N; i++) {
    const x = i % N, y = i / N | 0, r = data[i * 4], gr = data[i * 4 + 1], b = data[i * 4 + 2], l = (r * .3 + gr * .59 + b * .11) / 255, k = loose[i];
    if (l < .09) continue;
    const beat = fft[Math.min(47, Math.hypot(x - N / 2, y - N / 2) * 2.2 | 0)], edge = Math.max(0, (x - N * .55) / (N * .45));
    const drift = look.calm ? 0 : edge * edge * k, wind = drift * ((t * (.12 + k * .2) + k * 7) % 1), go = Math.max(0, Math.min(1, out * 1.7 - (1 - k) * .7));
    const s = CELL * (ink ? 1.15 * Math.sqrt(l) : .34 + .62 * Math.sqrt(l)) * (.84 + beat * .3) * (1 - go) * (1 - wind * .7);
    if (s < .2) continue;
    g.globalAlpha = (1 - go) * (1 - wind) * (1 - edge * .35); if (!ink) g[ring ? 'strokeStyle' : 'fillStyle'] = `rgb(${r} ${gr} ${b})`;
    const left = x * CELL + (CELL - s) / 2 + wind * (46 + bass * 60) + (fall ? go * (k - .5) * 70 : go * go * (60 + k * 120)), up = top + y * CELL + (CELL - s) / 2 + Math.sin(t * 1.3 + k * 20) * wind * 9 + (fall ? -go * (50 + k * 90) : go * (k - .5) * 50);
    if (!round) { g.fillRect(left, up, s, s); continue; }
    g.beginPath(); g.arc(left + s / 2, up + s / 2, ring ? s * .4 : s / 2, 0, 6.2832); ring ? g.stroke() : g.fill();
  }
  g.globalAlpha = 1;
}

for (const e of ['pointermove', 'pointerleave', 'focusin', 'focusout', 'keydown']) document.documentElement.addEventListener(e, () => { awake = performance.now(); });
function frame(t) {
  const spot = now.title + (clock() | 0) + localStorage.dots + innerWidth; if (now.playing || spot !== at || fft.some(v => v > .02)) { at = spot; awake = t; }
  if (rest || (gone && t - gone > 400) || t - awake > 4000) return void setTimeout(() => requestAnimationFrame(frame), 250); // away, covered, or paused with nothing left to settle
  requestAnimationFrame(frame);
  if (t - last < 22) return; // half speed is plenty for a widget, and none while it is away
  const dt = Math.min(.05, (t - last) / 1000), d = Math.min(2, devicePixelRatio), w = art.clientWidth, h = art.clientHeight, time = t / 1000; last = t;
  if (!w) return;
  if (art.width !== Math.round(w * d) || art.height !== Math.round(h * d)) { art.width = Math.round(w * d); art.height = Math.round(h * d); }
  g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, w, h);
  bass += ((fft[1] + fft[2] + fft[3]) / 3 - bass) * (1 - Math.exp(-dt * 12));
  const age = look.calm ? 9 : (t - born) / 1000;
  if (old && age < .8 && !bare) picture(old, age / .8, time, h);
  if (px && !bare) picture(px, 1 - Math.min(1, Math.max(0, age - (old ? .25 : 0)) / .9), time, h, falling);

  const lt = lyricTime(), l = lyrics.synced && lyrics.lines[activeLine(lyrics.lines, lt)], text = !wall && l && lt < l.end + 1 ? l.text : '';
  if (text !== shown) { shown = line.textContent = text; line.classList.remove('in'); void line.offsetWidth; line.classList.add('in'); }
  if (text) {
    const sung = Math.min(1, Math.max(0, (lt - l.t) / Math.max(.4, Math.min(l.end - l.t, .7 + text.length * .12)))), over = line.scrollWidth - line.clientWidth;
    line.style.setProperty('--sung', sung); if (over > 0) line.scrollLeft = over * Math.max(0, sung * 1.4 - .3); // long lines slide along with the voice
  }

  /* sound and progress in one: bars before the playhead are lit. With no words to show they grow into the space. */
  tall += ((text || wall || $('open').matches(':focus-visible') || document.querySelector('main:hover') ? 0 : 1) - tall) * (1 - Math.exp(-dt * 5));
  const cols = Math.min(bars.length, Math.floor((w - LEFT - 12) / STEP)), done = now.dur ? clock() / now.dur : 0, rows = 3 + tall * 5, base = h - 11;
  for (let c = 0; c < cols; c++) {
    const v = now.playing ? fft[Math.min(47, c / cols * 48 | 0)] : 0; bars[c] += (v - bars[c]) * (1 - Math.exp(-dt * (v > bars[c] ? 24 : 7)));
    const lit = c / cols < done, high = bars[c] * rows * 1.2, x = LEFT + c * STEP + 2;
    for (let y = 0; y <= rows; y++) {
      const a = y ? Math.min(1, high - y + 1) : 1; if (a <= 0) break;
      g.globalAlpha = (lit ? 1 : .34) * a * (1 - y / (rows + 3)); g.fillStyle = lit ? tint : '#aab3b1';
      g.beginPath(); g.arc(x, base - y * 5, y ? 1.5 * a : 1.5, 0, 6.2832); g.fill();
    }
  }
  if (now.dur) { g.globalAlpha = 1; g.fillStyle = '#fffaf0'; g.shadowColor = tint; g.shadowBlur = 9; g.beginPath(); g.arc(LEFT + 2 + done * (cols - 1) * STEP, base, 2.8 + bass * 1.2, 0, 6.2832); g.fill(); g.shadowBlur = 0; }
  g.globalAlpha = 1;
}
requestAnimationFrame(frame);
start();
