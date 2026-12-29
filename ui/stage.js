// The 3D scene: a wall of dots showing the cover, lyric lines in space, and the camera that films them.
import { now, fft, lyrics, cover, accent, on, lyricTime, activeLine, cleanTrack } from './core.js';
import { drifter, director, heading } from './camera.js';

const calm = matchMedia('(prefers-reduced-motion: reduce)');
const canvas = document.getElementById('stage');
const gl = canvas.getContext('webgl2', { alpha: false, antialias: true, powerPreference: 'high-performance' });
const COVER = 128, FONT = 96, CELL = 6, ROW = 120, WRAP = 1420, PAD = 24, UNIT = 285; // UNIT: texture px per world unit

/* ---------- shaders ---------- */

const NOISE = `float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }`;

const wallVS = `#version 300 es
uniform mat4 mvp; uniform sampler2D from, to, spec; uniform float mixv, time, unit, calm, dim, veil; uniform int n;
out vec3 col; out float lum;
${NOISE}
void main(){
  vec2 cell = vec2(gl_VertexID % n, gl_VertexID / n), g = (cell + .5) / float(n);
  float r = length(g - .5), h = hash(cell);
  // New art washes in from the centre, each dot leaving on its own beat.
  float k = smoothstep(0., .35, mixv * 1.35 - r * .8 - h * .35);
  vec3 c = mix(texture(from, g).rgb, texture(to, g).rgb, k);
  float l = dot(c, vec3(.3, .59, .11));
  float s = texture(spec, vec2(clamp(r * 1.35, .01, .99), .5)).r;
  float fly = sin(k * 3.14159) * (1. - calm);
  vec3 p = vec3((g.x - .5) * 6., (.5 - g.y) * 6., l * .7 + s * s * (.12 + l * .75) * (1. - calm));
  float a = h * 6.283 + time * .4;
  p += vec3(cos(a) * .7, sin(a) * .7, 1.8 * h) * fly;
  vec2 e = smoothstep(vec2(.5), vec2(.36), abs(g - .5));
  float fade = e.x * e.y * (1. - veil * smoothstep(.36, .6, g.y)); // dots step aside for the controls
  gl_Position = mvp * vec4(p, 1.);
  lum = l * fade;
  col = c * (.62 + .22 * l + s * .3) * fade * dim;
  gl_PointSize = max(1., unit * 6. / float(n) * (.3 + .46 * sqrt(l) + s * .1) / gl_Position.w);
}`;
const wallFS = `#version 300 es
precision mediump float; in vec3 col; in float lum; out vec4 o;
void main(){
  vec2 p = abs(gl_PointCoord - .5);
  // Terminal glyphs by brightness: dot, plus, block.
  float dotg = step(length(p), .3), plus = step(min(p.x, p.y), .13), block = step(max(p.x, p.y), .43);
  float a = lum < .16 ? dotg : lum < .5 ? plus : block;
  if (a < .5) discard;
  o = vec4(col, 1.);
}`;

const lineVS = `#version 300 es
uniform mat4 mvp; uniform vec4 box; out vec2 uv;
void main(){ uv = vec2(gl_VertexID & 1, gl_VertexID >> 1); gl_Position = mvp * vec4(box.x + uv.x * box.z, box.y - uv.y * box.w, 0., 1.); }`;
const lineFS = `#version 300 es
precision highp float; in vec2 uv; out vec4 o;
uniform sampler2D tex, spec; uniform float wave; uniform vec2 px; uniform float rows, sung, act, alpha, time; uniform vec3 tint;
${NOISE}
void main(){
  vec2 p = uv * px, cell = floor(p / ${CELL}.), mid = (cell + .5) * ${CELL}.;
  float inset = ${PAD}. / px.x;
  float at = (floor(uv.y * rows) + clamp((uv.x - inset) / (1. - 2. * inset), 0., 1.)) / rows;
  float ahead = (sung - at) * rows;                       // distance behind the singing point, in rows
  float solid = act * smoothstep(0., .1, ahead + hash(cell) * .05);
  float edge = act * exp(-pow(ahead * 9., 2.)) * step(.001, sung) * step(sung, 1.11);
  float s = textureLod(tex, mid / px, 1.).a;
  float fw = fwidth(p.x) / ${CELL}.;
  float loud = wave * texture(spec, vec2(.02 + mid.x / px.x * .75, .5)).r;
  float r = .52 * sqrt(s) * (1. + edge * .5) * mix(1., .62 + loud * .6, wave);
  float dots = smoothstep(r + fw * .6, r - fw * .6, length(p - mid) / ${CELL}.) * step(.12, s);
  dots = mix(dots, s * .75, smoothstep(.45, .9, fw));     // too small to resolve: fall back to a tone
  float crisp = texture(tex, uv).a;
  float a = mix(dots, crisp, solid);
  vec3 c = mix(mix(tint, vec3(.8, .84, .84), .45), vec3(1., .985, .96), solid) + tint * (edge * 1.2 + loud * .8);
  o = vec4(c, 1.) * a * alpha * mix(.62 + act * .3, 1., solid);
}`;

const dustVS = `#version 300 es
uniform mat4 mvp; uniform float time, unit, bass; uniform vec3 tint; out vec4 col;
${NOISE}
void main(){
  float i = float(gl_VertexID); vec3 h = vec3(hash(vec2(i, 1.)), hash(vec2(i, 2.)), hash(vec2(i, 3.)));
  vec3 p = vec3((h.x - .5) * 17. + sin(time * .2 + i) * .3, mod(h.y * 9. + time * (.04 + h.z * .09), 9.) - 4.5, h.z * 12. - 6.);
  vec4 q = mvp * vec4(p, 1.); gl_Position = q;
  gl_PointSize = clamp(unit * .02 / max(q.w, .1), 1., 9.);
  float twinkle = .5 + .5 * sin(time * (.6 + h.x) + i * 2.4), ends = smoothstep(4.5, 3., abs(p.y));
  col = vec4(mix(tint, vec3(.7, .85, .88), h.y) * twinkle * ends * (.14 + bass * .4), 1.);
}`;
const dotFS = `#version 300 es
precision mediump float; in vec4 col; out vec4 o;
void main(){ o = vec4(col.rgb * smoothstep(.5, .3, length(gl_PointCoord - .5)), 0.); }`;

// Glow: shrink the frame step by step keeping what is bright, then add it back while growing.
const fullVS = `#version 300 es
out vec2 uv; void main(){ uv = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.; gl_Position = vec4(uv * 2. - 1., 0., 1.); }`;
const blurFS = `#version 300 es
precision highp float; in vec2 uv; out vec4 o; uniform sampler2D src; uniform vec2 texel; uniform float cut;
void main(){
  vec3 c = texture(src, uv).rgb * 4.;
  for (int i = 0; i < 4; i++) { vec2 d = vec2(i & 1, i >> 1) * 2. - 1.; c += texture(src, uv + d * texel).rgb * 2. + texture(src, uv + vec2(d.x + d.y, d.x - d.y) * texel).rgb; }
  c /= 16.; o = vec4(c * smoothstep(cut, cut + .35, max(c.r, max(c.g, c.b)) + step(cut, 0.)), 1.);
}`;
const finalFS = `#version 300 es
precision highp float; in vec2 uv; out vec4 o; uniform sampler2D src, glow; uniform float time, split;
${NOISE}
void main(){
  vec2 c = uv - .5, d = c * dot(c, c) * split;              // lens fringing, only toward the corners
  vec3 s = vec3(texture(src, uv + d).r, texture(src, uv).g, texture(src, uv - d).b);
  s += texture(glow, uv).rgb * .85;
  s *= 1. - dot(c, c) * .55;
  o = vec4(s + (hash(uv * 911. + fract(time)) - .5) * .014, 1.); // fine grain hides banding in the dark
}`;

function program(vs, fs) {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s);
  }
  gl.linkProgram(p); return { p, u: {} };
}
/* The graphics driver builds these in the background. Asking for a result early would freeze the window until it is done. */
const parallel = gl.getExtension('KHR_parallel_shader_compile');
let built = false, warmFrames = 0, fence, warmed;
/** Settles once the first pictures are on screen, so nothing else animates into the start-up hitch. */
export const warm = new Promise(r => { warmed = r; setTimeout(r, 5000); });
function build() {
  const all = [wall, line, dust, blur, final];
  if (parallel && !all.every(({ p }) => gl.getProgramParameter(p, parallel.COMPLETION_STATUS_KHR))) return false;
  for (const { p, u } of all) {
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || gl.getAttachedShaders(p).map(s => gl.getShaderInfoLog(s)).join('\n'));
    for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const { name } = gl.getActiveUniform(p, i); u[name] = gl.getUniformLocation(p, name); }
  }
  return built = true;
}
const wall = program(wallVS, wallFS), line = program(lineVS, lineFS), dust = program(dustVS, dotFS);
const blur = program(fullVS, blurFS), final = program(fullVS, finalFS);
gl.bindVertexArray(gl.createVertexArray());
gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

function texture(filter = gl.LINEAR) {
  const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return t;
}
const bind = (unit, t) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); };

/* ---------- glow buffers ---------- */

const float16 = gl.getExtension('EXT_color_buffer_float');
let frames = []; // [0] full size, then halves
function buffers(W, H) {
  for (const f of frames) { gl.deleteTexture(f.tex); gl.deleteFramebuffer(f.fb); }
  frames = Array.from({ length: 6 }, (_, i) => {
    const w = Math.max(1, W >> i), h = Math.max(1, H >> i), tex = texture(), fb = gl.createFramebuffer();
    gl.texImage2D(gl.TEXTURE_2D, 0, float16 ? gl.RGBA16F : gl.RGBA8, w, h, 0, gl.RGBA, float16 ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    return { tex, fb, w, h };
  });
}
function finish(time, W, H, split) {
  gl.disable(gl.BLEND); gl.useProgram(blur.p); gl.uniform1i(blur.u.src, 0);
  const pass = (from, to, cut) => { gl.bindFramebuffer(gl.FRAMEBUFFER, to.fb); gl.viewport(0, 0, to.w, to.h); bind(0, from.tex); gl.uniform2f(blur.u.texel, 1 / from.w, 1 / from.h); gl.uniform1f(blur.u.cut, cut); gl.drawArrays(gl.TRIANGLES, 0, 3); };
  for (let i = 1; i < frames.length; i++) pass(frames[i - 1], frames[i], i === 1 ? .3 : 0);
  gl.enable(gl.BLEND); gl.blendFunc(gl.CONSTANT_ALPHA, gl.ONE); gl.blendColor(0, 0, 0, .55);
  for (let i = frames.length - 1; i > 1; i--) pass(frames[i], frames[i - 1], 0);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.disable(gl.BLEND);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, H); gl.useProgram(final.p);
  bind(0, frames[0].tex); bind(1, frames[1].tex); gl.uniform1i(final.u.src, 0); gl.uniform1i(final.u.glow, 1);
  gl.uniform1f(final.u.time, time); gl.uniform1f(final.u.split, split); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.enable(gl.BLEND);
}
/* ---------- cover ---------- */

let art = [texture(), texture()], artMix = 1;
for (const t of art) { bind(0, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255])); }
const spec = texture(), level = new Float32Array(48), specBytes = new Uint8Array(48 * 4);
on('cover', () => {
  art.reverse(); bind(0, art[1]);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, cover);
  artMix = 0;
});

/* ---------- lyric lines ---------- */

let rows = []; // {text, wrapped, y, h, act, seenY, tex, w}
const pen = document.createElement('canvas').getContext('2d');
const face = `600 ${FONT}px "Cascadia Mono", "Cascadia Code", Consolas, "Nirmala UI", "Malgun Gothic", "Yu Gothic UI", "Microsoft YaHei UI", monospace`;

function wrap(text, width = WRAP) {
  pen.font = face;
  // Scripts without spaces break between characters instead.
  const out = ['']; const words = /\s/.test(text) ? text.split(/(?<=\s)/) : [text];
  for (const w of words) {
    if (pen.measureText(out.at(-1) + w.trimEnd()).width <= width) { out[out.length - 1] += w; continue; }
    if (out.at(-1)) out.push('');
    for (const ch of new Intl.Segmenter().segment(w)) {
      if (pen.measureText(out.at(-1) + ch.segment).width > width) out.push('');
      out[out.length - 1] += ch.segment;
    }
  }
  return out.map(s => s.trim()).filter(Boolean);
}
/* The title in lights: opens each song, and stands in whenever there are no words to show. */
let card = [], cardOn = 0;
function makeCard() {
  for (const r of card) if (r.tex) gl.deleteTexture(r.tex);
  card = []; if (!now.title) return;
  const { title, artist } = cleanTrack(now.title, now.artist);
  // Biggest size that keeps words whole and stays within three rows.
  const words = title.split(/\s+/), fits = z => { const w = WRAP / z; pen.font = face; return words.every(x => pen.measureText(x).width <= w) && wrap(title, w).length <= 3; };
  const size = [2.1, 1.7, 1.35, 1.05, .8].find(fits) ?? .7, big = wrap(title, WRAP / size), small = wrap(artist || ' ', WRAP / .62).slice(0, 2);
  const h = big.length * ROW / UNIT, h2 = small.length * ROW / UNIT, top = (h * size + .15 + h2 * .62) / 2;
  card = [{ wrapped: big, h, size, y: top - h * size / 2, wave: 1 }];
  if (small.length) card.push({ wrapped: small, h: h2, size: .62, y: top - h * size - .15 - h2 * .31, wave: 0 });
}
on('track', makeCard);
const cardWanted = lt => card.length && mode !== 'cover' && (!rows.length || (lyrics.synced && rows[0].t > 3 && lt < rows[0].t - 1.1));
export const titleOnStage = () => cardOn > .5;

function layout() {
  for (const r of rows) if (r.tex) gl.deleteTexture(r.tex);
  let y = 0; const trail = [[0, 0, 0, 0]];
  // Long breaks get their own line: three dots that light up one by one until the singing returns.
  const lines = lyrics.lines.flatMap((l, i, all) => { const next = all[i + 1]?.t; return lyrics.synced && next - l.end > 5 ? [l, { t: l.end + .3, end: next, text: '● ● ●', rest: true }] : [l]; });
  rows = lines.map(l => {
    const wrapped = wrap(l.text), h = (wrapped.length * ROW) / UNIT, r = { ...l, wrapped, y, h, act: 0, seenY: -y - 4, spot: heading(trail) }; // each line hangs at its own place and angle, so reaching it is always a new move
    y += h + .52;
    return r;
  });
  scroll = 0; browse = 0; browseUntil = 0;
}
on('lyrics', layout);

function ink(r) {
  pen.font = face;
  const w = Math.ceil((Math.max(...r.wrapped.map(s => pen.measureText(s).width)) + PAD * 2) / CELL) * CELL;
  pen.canvas.width = w; pen.canvas.height = r.wrapped.length * ROW;
  pen.font = face; pen.fillStyle = '#fff'; pen.textBaseline = 'middle';
  r.wrapped.forEach((s, i) => pen.fillText(s, PAD, (i + .52) * ROW));
  r.tex = texture(gl.LINEAR_MIPMAP_LINEAR); r.w = w;
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, pen.canvas);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.generateMipmap(gl.TEXTURE_2D);
}

/* ---------- matrices (column-major) ---------- */

const mul = (a, b) => { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; };
const place = (x, y, z, ry = 0, s = 1) => { const c = Math.cos(ry), n = Math.sin(ry); return [c * s, 0, -n * s, 0, 0, s, 0, 0, n * s, 0, c * s, 0, x, y, z, 1]; };
const norm = v => { const l = Math.hypot(...v); return v.map(x => x / l); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
function view(eye, at, roll) {
  const z = norm(eye.map((v, i) => v - at[i])), x = norm(cross([Math.sin(roll), Math.cos(roll), 0], z)), y = cross(z, x);
  const d = v => -(v[0] * eye[0] + v[1] * eye[1] + v[2] * eye[2]);
  return [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, d(x), d(y), d(z), 1];
}
const TAN = Math.tan(.33); // half of a ~38° lens: long enough to feel filmed, not gamey
const lens = aspect => [1 / (TAN * aspect), 0, 0, 0, 0, 1 / TAN, 0, 0, 0, 0, -1.002, -1, 0, 0, -.2002, 0];

/* ---------- camera ---------- */

export const VIEWS = ['home', 'both', 'lyrics', 'cover'];
let mode = 'both';
export const setView = v => { mode = v; };
export const shownView = () => mode === 'home' ? mode : rows.length || card.length ? mode : 'cover'; // nothing at all playing: give the picture the room

const cam = { eye: [0, 0, 16], at: [0, 0, 0], roll: 0 }, mouse = { x: 0, y: 0, px: -1, py: -1 };
let scroll = 0, browse = 0, browseUntil = 0, bass = 0, gain = .5, group = place(0, 0, 0), vp = null;
let narrow = 0, veil = 0, spread = 0;
const SPOT = [.75, .5, .15]; // how far lines may sit apart: sideways, in depth, turned
export const opts = { veil: false, hold: false, zen: false, sunk: 0 };
const drift = drifter(), direct = director();
let pen01 = 0; // how far along its line the singing is, smoothed
/** Where the cover sits on screen, or null when it is out of shot. */
export let coverBox = null;

function shot(aspect, t) {
  const fit = (w, h) => Math.max(w / (2 * TAN * aspect), h / (2 * TAN));
  const v = shownView();
  if (v === 'home') return narrow ? { at: [-3, .5, 0], d: fit(5.6, 5) } : { at: [-3 - 2.35 * aspect, -1.45 - opts.sunk * 2.2, 0], d: fit(0, 10.4), swing: .16 }; // whole cover, top right, rising as the page scrolls
  if (narrow) {
    if (v === 'cover') return { at: [-3, .3, 0], d: fit(6.2, 7.6) };
    return { at: [-.4, -.1, .5], d: fit(5.7, 6) };
  }
  if (v === 'cover') return { at: [-3, -.1, .2], d: fit(7, 6.6) };
  if (v === 'lyrics') return { at: [3, .1, .5], d: fit(7.4, 5.2), swing: -.16 };
  if (opts.zen) return { at: [.15, .15, .2], d: fit(12.3, 6) };
  return { at: [.35, -.3, .2], d: fit(13, 7) };
}

/* ---------- frame ---------- */

const ease = (dt, speed) => 1 - Math.exp(-dt * speed);
let last = performance.now();
export function draw(t = performance.now()) {
  const dt = Math.min(.05, (t - last) / 1000), time = t / 1000, still = calm.matches ? 1 : 0; last = t;
  const dpr = Math.min(devicePixelRatio, 2), W = Math.round(canvas.clientWidth * dpr), H = Math.round(canvas.clientHeight * dpr);
  if (!W || !H || (!built && !build())) return;
  if (warmed) { // the first draws are slow on the graphics card itself: wait until it says it has finished them
    if (++warmFrames === 4) fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    if (fence && gl.getSyncParameter(fence, gl.SYNC_STATUS) === gl.SIGNALED) { warmed(); warmed = null; }
  }
  if (canvas.width !== W || canvas.height !== H || !frames.length) { canvas.width = W; canvas.height = H; buffers(W, H); }
  const aspect = W / H; narrow = aspect < 1.15 ? 1 : 0;

  // Quiet players still move the wall: normalise against the recent peak.
  gain = Math.max(.35, gain * (1 - dt * .12), ...fft);
  for (let i = 0; i < 48; i++) { const v = fft[i] / gain; level[i] += (v - level[i]) * ease(dt, v > level[i] ? 28 : 7); specBytes[i * 4] = level[i] * 255; }
  bass += ((level[1] + level[2] + level[3] + level[4]) / 4 - bass) * ease(dt, 14);
  bind(2, spec); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 48, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, specBytes);

  /* which line, how far through it */
  const lt = lyricTime(), synced = lyrics.synced, n = rows.length;
  const active = synced ? activeLine(rows, lt) : -1, cur = rows[active];
  const total = n ? rows[n - 1].y + rows[n - 1].h : 0;
  let goal = cur ? cur.y + cur.h / 2 : 0;
  if (!synced && n) goal = total * (now.dur ? lt / now.dur : 0); // untimed: drift with the song
  if (t > browseUntil) browse *= 1 - ease(dt, 5);
  goal = Math.min(total, Math.max(0, goal + browse));
  scroll += (goal - scroll) * ease(dt, 6);

  /* camera */
  const s = shot(aspect, time), live = still || opts.hold ? 0 : 1, [turn, tilt, reach, roll] = drift(dt);
  const seen = shownView(), free = live * (n && cardOn < .5 ? seen === 'lyrics' && !narrow ? 1 : seen === 'home' || seen === 'cover' ? 0 : .42 : 0), m = direct(dt, active);
  spread += (free - spread) * ease(dt, 1.5);
  if (cur && free) {
    const wide = (cur.w || WRAP) / UNIT, rowsIn = cur.wrapped.length, along = Math.min(.999, Math.max(0, (lt - cur.t) / Math.max(.5, Math.min(cur.end - cur.t, .7 + cur.text.length * .12)))) * rowsIn % 1;
    pen01 += (along - pen01) * ease(dt, 1.6);
    const near = seen === 'lyrics' ? .66 + .34 * Math.min(1, wide / 5) : 1, room = Math.max(.1, (s.d * m[3] * near * 2 * TAN * aspect - wide * 1.2) / 2);
    s.at[0] += (cur.spot[0] * SPOT[0] + (seen === 'lyrics' ? wide / 2 - 2.55 : 0) + Math.max(-room, Math.min(room, (pen01 - .5) * wide * .7 * m[5]))) * free;
    s.at[1] += m[4] * free; s.at[2] += cur.spot[1] * SPOT[1] * free; s.d *= near;
  }
  const yaw = (s.swing || 0) + live * (turn * .13 * (1 - spread * .6) + mouse.x * .05) + m[0] * spread;
  const pitch = live * (tilt * .06 * (1 - spread * .6) - mouse.y * .035) + m[1] * spread;
  artMix = Math.min(1, artMix + dt / (still ? .25 : 1.5));
  const dive = Math.sin(artMix * Math.PI); // a new cover pulls the camera through the scattering dots
  const d = s.d * (1 + live * (.035 + reach * .045 - dive * .22)) * (1 + (m[3] - 1) * spread);
  const eye = [s.at[0] + Math.sin(yaw) * d, s.at[1] + Math.sin(pitch) * d, s.at[2] + Math.cos(yaw) * d];
  const f = still ? 1 : ease(dt, 2.1);
  for (let i = 0; i < 3; i++) { cam.eye[i] += (eye[i] - cam.eye[i]) * f; cam.at[i] += (s.at[i] - cam.at[i]) * f; }
  cam.roll += (live * (roll * .014 + dive * turn * .1) + m[2] * spread - cam.roll) * ease(dt, 1.4);
  vp = mul(lens(aspect), view(cam.eye, cam.at, cam.roll));

  gl.bindFramebuffer(gl.FRAMEBUFFER, frames[0].fb); gl.viewport(0, 0, W, H); gl.clearColor(.0196, .0235, .0275, 1); gl.clear(gl.COLOR_BUFFER_BIT);

  /* dust */
  const unit = H / (2 * TAN);
  gl.useProgram(dust.p); gl.uniformMatrix4fv(dust.u.mvp, false, vp);
  gl.uniform1f(dust.u.time, still ? 0 : time); gl.uniform1f(dust.u.unit, unit); gl.uniform1f(dust.u.bass, bass); gl.uniform3fv(dust.u.tint, accent);
  gl.drawArrays(gl.POINTS, 0, 420);

  /* cover */
  const behind = narrow && shownView() !== 'cover';
  const spot = behind ? place(0, .4, -2.5, 0, 1.25) : place(-3, .3, 0, .17);
  veil += ((opts.veil && !behind ? 1 : 0) - veil) * ease(dt, 3.2);
  const wm = mul(vp, spot), xs = [], ys = [];
  for (const x of [-2.7, 2.7]) for (const y of [-2.7, 2.7]) { const w = wm[3] * x + wm[7] * y + wm[15]; xs.push(((wm[0] * x + wm[4] * y + wm[12]) / w + 1) / 2 * canvas.clientWidth); ys.push((1 - (wm[1] * x + wm[5] * y + wm[13]) / w) / 2 * canvas.clientHeight); }
  coverBox = behind || shownView() === 'lyrics' || shownView() === 'home' ? null : { l: Math.min(...xs), r: Math.max(...xs), t: Math.min(...ys), b: Math.max(...ys) };
  gl.useProgram(wall.p); gl.uniform1f(wall.u.veil, veil);
  gl.uniformMatrix4fv(wall.u.mvp, false, wm);
  bind(0, art[0]); bind(1, art[1]);
  gl.uniform1i(wall.u.from, 0); gl.uniform1i(wall.u.to, 1); gl.uniform1i(wall.u.spec, 2);
  gl.uniform1i(wall.u.n, COVER); gl.uniform1f(wall.u.mixv, artMix); gl.uniform1f(wall.u.time, time); gl.uniform1f(wall.u.calm, still);
  gl.uniform1f(wall.u.dim, (shownView() === 'home' ? (narrow ? .4 : 1) * (1 - opts.sunk * .75) + bass * .25 : behind ? .3 : shownView() === 'lyrics' ? .35 : 1) * (now.playing ? 1 : .6)); gl.uniform1f(wall.u.unit, H / (2 * TAN) * (behind ? 1.25 : 1));
  gl.drawArrays(gl.POINTS, 0, COVER * COVER);

  /* title card */
  cardOn += ((cardWanted(lt) && shownView() !== 'home' ? 1 : 0) - cardOn) * ease(dt, 3.5);
  gl.useProgram(line.p); gl.uniform1i(line.u.spec, 2); gl.uniform1f(line.u.wave, 0); gl.uniform1i(line.u.tex, 0); gl.uniform3fv(line.u.tint, accent); gl.uniform1f(line.u.time, time);
  group = narrow ? place(-2.95, .1, .5) : place(.35, .05, .5, -.13);
  const base = mul(vp, group), hideAll = shownView() === 'cover' || shownView() === 'home';
  if (cardOn > .01) for (const r of card) {
    if (!r.tex) ink(r);
    bind(0, r.tex); gl.uniform1f(line.u.wave, r.wave * (now.playing ? 1 : .3));
    gl.uniformMatrix4fv(line.u.mvp, false, mul(base, place(-PAD / UNIT * r.size, r.y + (1 - cardOn) * .5, bass * .25 * r.wave, 0, r.size)));
    gl.uniform4f(line.u.box, 0, r.h / 2, r.w / UNIT, r.h); gl.uniform2f(line.u.px, r.w, r.wrapped.length * ROW); gl.uniform1f(line.u.rows, r.wrapped.length);
    gl.uniform1f(line.u.sung, 1.2); gl.uniform1f(line.u.act, r.wave ? 0 : 1); gl.uniform1f(line.u.alpha, cardOn * (r.wave ? 1.5 : .75));
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
  gl.uniform1f(line.u.wave, 0);

  /* lyrics */
  for (let i = 0; i < n; i++) {
    const r = rows[i], off = r.y + r.h / 2 - scroll, dist = Math.abs(off), rank = Math.min(8, Math.abs(i - Math.max(0, active)));
    r.act += ((i === active ? 1 : 0) - r.act) * ease(dt, 7);
    const want = -off;
    // Neighbours follow the active line a beat late, so the column flexes instead of sliding as a slab.
    r.seenY = still || Math.abs(want - r.seenY) > 6 ? want : r.seenY + (want - r.seenY) * ease(dt, 11 - rank * .9);
    if (dist > 5) { if (dist > 9 && r.tex) { gl.deleteTexture(r.tex); r.tex = null; } r.alpha = 0; continue; }
    if (!r.tex) { bind(0, null); ink(r); }
    const reading = t < browseUntil || !synced;
    const fade = Math.max(0, 1 - dist / (reading ? 4 : 3.7)) ** (reading ? .7 : .95), past = i < active && !reading ? .65 : 1;
    r.alpha = (r.alpha ?? 0) + ((hideAll || cardOn > .4 ? 0 : Math.max(fade * past, r.act)) - (r.alpha ?? 0)) * ease(dt, 6);
    if (r.alpha < .01) continue;
    const span = r.rest ? r.end - r.t : Math.min(r.end - r.t, .7 + r.text.length * .12) * .94, sung = Math.min(1, Math.max(0, (lt - r.t) / span));
    const scale = 1 + r.act * .1;
    r.mvp = mul(base, place(-PAD / UNIT + r.spot[0] * SPOT[0] * spread, r.seenY, r.act * .45 - Math.min(3, dist) * .28 + r.spot[1] * SPOT[1] * spread, r.spot[2] * SPOT[2] * spread, scale));
    r.box = [0, r.h / 2, r.w / UNIT, r.h];
    bind(0, r.tex);
    gl.uniformMatrix4fv(line.u.mvp, false, r.mvp); gl.uniform4fv(line.u.box, r.box);
    gl.uniform2f(line.u.px, r.w, r.wrapped.length * ROW); gl.uniform1f(line.u.rows, r.wrapped.length);
    gl.uniform1f(line.u.sung, i === active ? sung * 1.12 : 1.2); gl.uniform1f(line.u.act, r.act); gl.uniform1f(line.u.alpha, r.alpha);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
  finish(time, W, H, still ? 0 : .005 + bass * .006);
}

/* ---------- pointer ---------- */

/** The timed lyric line under the pointer, if any. */
export function lineAt(px, py) {
  if (!lyrics.synced || shownView() === 'cover' || shownView() === 'home') return null;
  const x = px / canvas.clientWidth * 2 - 1, y = 1 - py / canvas.clientHeight * 2;
  const project = (m, u, v) => { const w = m[3] * u + m[7] * v + m[15]; return [(m[0] * u + m[4] * v + m[12]) / w, (m[1] * u + m[5] * v + m[13]) / w]; };
  return rows.find(r => {
    if (!r.mvp || !(r.alpha > .08)) return false;
    const [bx, by, bw, bh] = r.box, a = project(r.mvp, bx, by), b = project(r.mvp, bx + bw, by - bh);
    return x > a[0] && x < b[0] && y < a[1] && y > b[1];
  }) || null;
}
addEventListener('pointermove', e => { mouse.x = e.clientX / innerWidth * 2 - 1; mouse.y = e.clientY / innerHeight * 2 - 1; });
canvas.addEventListener('wheel', e => {
  const total = rows.length ? rows.at(-1).y : 0;
  browse = Math.max(-total, Math.min(total, browse + e.deltaY / 160)); browseUntil = performance.now() + 3500;
}, { passive: true });
export const levels = level;
