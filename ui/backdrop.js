// A picture across the whole screen, redrawn in dots that move with the sound.
// On a beat the whole picture moves at once, and a wave runs over it from the music's corner, fast enough to be across
// before the next beat. The last moments of the song are kept for that: a dot plays the one that has just reached it.
import { fft, accent, look, meter } from './core.js';

const PAST = 64, RATE = 80, CROSS = .14; // moments kept, how many of them make a second, and the seconds a wave takes across

const VS = `#version 300 es
uniform sampler2D from, to, past; uniform vec2 size, grid, home; uniform float pitch, mixv, time, wave, lead, flow, pulse, calm, dim, side, talk, lit; uniform int style; uniform vec3 tint; out vec3 col; out float lum;
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
// Low, middle and high sounds, and the loudness, as they were when what is d away left the corner.
vec4 heard(float d){ return texture(past, vec2((d * ${(RATE * CROSS).toFixed(1)} - lead + .5) / ${PAST}., .5)); }
void main(){
  vec2 cell = vec2(gl_VertexID % int(grid.x), gl_VertexID / int(grid.x)), at = (cell - 3.5) * pitch, uv = at / size; float h = hash(cell);
  // One picture becomes the next dot by dot.
  float k = smoothstep(0., 1., mixv * 1.7 - .7 * (h * .6 + uv.x * .4)), fly = 4. * k * (1. - k) * (1. - calm);
  vec3 c = mix(texture(from, uv).rgb, texture(to, uv).rgb, k); float l = dot(c, vec3(.3, .59, .11));
  c = mix(c, tint * (l * 1.15 + .03), lit * .5); // in the light of the big cover
  vec2 to_ = (at - home) / size.x; float far = length(to_), live = 1. - calm; vec2 dir = to_ / max(.001, far);
  // The fronts bend a little, so they run like water and not like a drawn circle.
  float d = far + (sin(uv.x * 7. + flow * .6) + sin(uv.y * 9. - uv.x * 4. - flow * .45)) * .012;
  vec4 a = heard(d), b = heard(d + .1); float fade = mix(1., .5, smoothstep(.1, 1., far));
  float hit = pulse * live, beat = (hit * .8 + a.r * fade * .35) * live, slope = (a.r - b.r) * fade * live;
  // The voice and the tune: a slow swell that only moves as far as the song does.
  float swell = sin(uv.x * 5. + uv.y * 3. - flow) * sin(uv.y * 6. - uv.x * 2. + flow * .7) * a.g * live;
  // Cymbals and the like: a few dots at a time, other ones each moment.
  float tick = floor(time * 7. + h * 7.), spark = step(.972, hash(cell + tick)) * a.b * live, s = max(0., beat * .75 + swell * .5 + a.g * .2 * live);
  // A new song sends a ring in its cover's colour across the picture.
  float ring = exp(-pow((far - wave * 1.5) * 11., 2.)) * step(.001, wave) * (1. - wave) * (1. - calm);
  // Quieter where the words and the buttons stand.
  float x = side > .5 ? uv.x : 1. - uv.x, rest = 1. - talk * .8 * smoothstep(.5, .74, x) * smoothstep(.36, .72, uv.y);
  vec2 off = vec2(cos(h * 6.283 + time * .5), sin(h * 6.283 + time * .5)) * pitch * (fly * 5. + ring * 1.4 + a.b * live * .07);
  off += dir * ring * pitch * 1.6 + to_ * hit * pitch * 3.2 + dir * a.r * fade * live * pitch * 1.3 + vec2(0., -1.) * (beat * 1.4 + swell * 1.5) * pitch;
  vec2 p = (at + off) / size * 2. - 1.; gl_Position = vec4(p.x, -p.y, 0., 1.);
  gl_PointSize = pitch * clamp(.2 + .66 * sqrt(l) + s * (.13 + l * .44) + swell * .12 + spark * .2 + ring * .45, .16, 1.2) * (1. - fly * .4) * mix(1., .8, 1. - rest);
  lum = l; col = (c * max(.38, .74 + .2 * l + s * .24 + clamp(slope, -.5, .5) * .8 + spark * .3) + tint * (max(0., slope) * (.05 + l * .4) + ring * (.25 + l * .7))) * rest * dim; // lit on the side of the wave that faces the corner, darker behind it
}`;
const FS = `#version 300 es
precision highp float; in vec3 col; in float lum; uniform highp int style; out vec4 o;
void main(){ vec2 p = abs(gl_PointCoord - .5); float d = style == 2 ? max(p.x, p.y) : length(p), w = fwidth(gl_PointCoord.x), a = smoothstep(.5, .5 - w * 1.3, d); if (style == 3) a *= smoothstep(.2 - w, .2 + w, d); o = vec4(col * a, 1.); }`;

/** { set(picture), ring(), draw(t, options) } on a canvas of its own. A picture is anything that can be drawn on a canvas. */
export function backdrop(canvas) {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'low-power' }), prog = gl.createProgram(), u = {};
  for (const [kind, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]]) { const s = gl.createShader(kind); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); gl.attachShader(prog, s); }
  gl.linkProgram(prog); gl.useProgram(prog); for (const n of ['from', 'to', 'past', 'size', 'grid', 'home', 'pitch', 'mixv', 'time', 'wave', 'lead', 'flow', 'pulse', 'calm', 'dim', 'side', 'talk', 'lit', 'style', 'tint']) u[n] = gl.getUniformLocation(prog, n);
  const tex = () => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([5, 6, 7, 255])); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v); return t; };
  let from = tex(), to = tex(), source = null, mixv = 1, wave = 0, last = 0, low = 0, mid = 0, high = 0, flow = 0, lead = 0; const past = tex(), bytes = new Uint8Array(PAST * 4), drums = meter(), voice = meter(), cymbals = meter(), small = document.createElement('canvas');
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
  const load = () => { // cropped to fill, like Windows does it, one pixel for each dot or a little finer
    const w = small.width = Math.round(canvas.width / 5), h = small.height = Math.round(canvas.height / 5), g = small.getContext('2d'), k = Math.max(w / source.width, h / source.height); g.imageSmoothingQuality = 'high';
    g.drawImage(source, (w - source.width * k) / 2, (h - source.height * k) / 2, source.width * k, source.height * k); gl.bindTexture(gl.TEXTURE_2D, to); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, small);
  };
  return {
    set(picture) { [from, to] = [to, from]; source = picture; mixv = 0; if (canvas.width) load(); },
    ring() { wave = .001; },
    /** Whether a new picture or a ring is still on its way across. */
    moving: () => mixv < 1 || wave > 0,
    /** home: where the music stands, in page pixels. talk: 0..1, how far the picture steps back there. lit: 0..1, how much of the song's colour falls on it. */
    draw(t, { home, side, talk, dim, lit = 0 }) {
      const dt = Math.min(.05, (t - last) / 1000), d = Math.min(2, devicePixelRatio), W = Math.round(canvas.clientWidth * d), H = Math.round(canvas.clientHeight * d); last = t; if (!W || !source) return;
      if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; load(); }
      const ease = (from, to, up, down) => from + (to - from) * (1 - Math.exp(-dt * (to > from ? up : down)));
      low = ease(low, drums(fft, 0, 10, dt), 90, 7); // up with the hit itself, down more gently
      mid = ease(mid, voice(fft, 14, 32, dt), 20, 4); high = ease(high, cymbals(fft, 36, 48, dt), 90, 12); flow += dt * (.25 + mid * 2.4 + low * 1.6);
      for (lead += dt * RATE; lead >= 1; lead--) { bytes.copyWithin(4, 0, (PAST - 1) * 4); bytes.set([low * 255, mid * 255, high * 255, 255]); }
      mixv = Math.min(1, mixv + dt / (look.calm ? .3 : 2)); if (wave) wave = wave + dt / 2.6 >= 1 ? 0 : wave + dt / 2.6;
      const pitch = Math.max(5, W / 230), cols = Math.ceil(W / pitch) + 8, rows = Math.ceil(H / pitch) + 8; // four more on every side, so a wave never bares the edge
      for (const [i, x] of [from, to, past].entries()) { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, x); } gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, PAST, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, bytes); gl.activeTexture(gl.TEXTURE1);
      gl.uniform1i(u.from, 0); gl.uniform1i(u.to, 1); gl.uniform1i(u.past, 2); gl.uniform2f(u.size, W, H); gl.uniform2f(u.grid, cols, rows); gl.uniform2f(u.home, home[0] * d, home[1] * d);
      for (const [k, v] of Object.entries({ pitch, mixv, wave, lead, flow, pulse: low, dim, talk, lit, time: t / 1000, side: side === 'left' ? 0 : 1, calm: look.calm ? 1 : 0 })) gl.uniform1f(u[k], v);
      gl.uniform1i(u.style, { square: 2, ring: 3 }[look.dots] || 1); gl.uniform3fv(u.tint, accent);
      gl.viewport(0, 0, W, H); gl.clearColor(.0196, .0235, .0275, 1); gl.clear(gl.COLOR_BUFFER_BIT); gl.drawArrays(gl.POINTS, 0, cols * rows);
    },
  };
}
