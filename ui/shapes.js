// Player looks: where each dot of the cover sits when the cover is a record, a cassette or a CD. Pure, covered by core.test.mjs.
// A dot is [x, y, kind, side], measured in cover widths from the middle, y up. The stage's shader moves and colours them by kind.
export const SHAPES = ['', 'record', 'cassette', 'cd'];
export const NONE = 0, LABEL = 1, GROOVE = 2, ARM = 3, SHELL = 4, EDGE = 5, HUB = 6, TAPE = 7, DISC = 8, CLEAR = 9;
const TAU = Math.PI * 2;

/** Rings from r0 to r1, a pitch apart both ways. */
function rings(out, r0, r1, pitch, kind, side = 0) {
  for (let r = r0; r <= r1 + 1e-6; r += pitch) { const n = Math.max(1, Math.round(TAU * r / pitch)); for (let i = 0; i < n; i++) { const a = (i + (Math.round(r / pitch) % 2) * .5) / n * TAU; out.push([Math.cos(a) * r, Math.sin(a) * r, kind, side]); } }
}
function line(out, [x0, y0], [x1, y1], pitch, kind, side = 0) { const n = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0) / pitch)); for (let i = 0; i <= n; i++) out.push([x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n, kind, side]); }

/** The arm, hanging straight down from its pivot; the shader swings it over the record. */
export const PIVOT = [.47, .5], REACH = .6, RIM = .485, INNER = .27, HOLE = .025;
const record = p => {
  const o = []; rings(o, HOLE, INNER - .02, p, LABEL); rings(o, INNER, RIM, p, GROOVE);
  for (const x of [-.5, .5]) line(o, [x * p * .8, 0], [x * p * .8, -REACH + .06], p * .7, ARM);
  for (let x = -2; x <= 2; x++) line(o, [x * p * .7, -REACH + .06], [x * p * .7, -REACH], p * .7, ARM, 1); // the head
  rings(o, p * .6, .035, p * .8, ARM); return o;
};

export const TALL = .32, REEL = .17, HEIGHT = .03, FULL = .15, EMPTY = .062; // cassette: half its height, how far the reels stand from the middle, how high, and the tape on them
const WIN = [.29, .1];
const cassette = p => {
  const o = [], w = .5;
  const round = (x, y) => { const cx = Math.max(0, Math.abs(x) - (w - .035)), cy = Math.max(0, Math.abs(y) - (TALL - .035)); return Math.hypot(cx, cy) <= .035; };
  for (let y = -TALL; y <= TALL; y += p) for (let x = -w; x <= w; x += p) {
    if (!round(x, y)) continue;
    if (Math.abs(x) < WIN[0] + p && Math.abs(y - HEIGHT) < WIN[1] + p) continue; // the window
    if ([-.18, .18].some(h => Math.hypot(x - h, y + .265) < .018)) continue; // holes for the pins
    const low = y < -.205 && Math.abs(x) < .3 + (y + .205) * -.35;
    o.push([x, y, SHELL, low ? 1 : 0]);
  }
  const q = p * .75;
  for (const s of [-1, 1]) {
    line(o, [-w + .03, s * TALL], [w - .03, s * TALL], q, EDGE); line(o, [s * w, -TALL + .03], [s * w, TALL - .03], q, EDGE);
    line(o, [s * .3, -.205], [s * .34, -TALL], q, EDGE); line(o, [-WIN[0], HEIGHT + s * WIN[1]], [WIN[0], HEIGHT + s * WIN[1]], q, EDGE); line(o, [s * WIN[0], HEIGHT - WIN[1]], [s * WIN[0], HEIGHT + WIN[1]], q, EDGE);
    for (const t of [-1, 1]) for (let i = 1; i < 5; i++) { const a = i / 5 * TAU / 4; o.push([s * (w - .03 + Math.cos(a) * .03), t * (TALL - .03 + Math.sin(a) * .03), EDGE, 0]); }
    rings(o, EMPTY, FULL, q, TAPE, s);
    rings(o, .046, .052, q, HUB, s); for (let i = 0; i < 6; i++) { const a = i / 6 * TAU; line(o, [Math.cos(a) * .024, Math.sin(a) * .024], [Math.cos(a) * .044, Math.sin(a) * .044], q, HUB, s); }
  }
  line(o, [-.3, -.205], [.3, -.205], q, EDGE); return o;
};

const cd = p => { const o = []; rings(o, .075, .155, p, CLEAR); rings(o, .165, .48, p, DISC); rings(o, .49, .49, p * .75, EDGE); return o; };

/** Exactly `count` dots for a look, and how far apart they are. The closest spacing that still fits is found by halving. */
export function layout(shape, count) {
  const make = { record, cassette, cd }[shape]; let near = .002, far = .1;
  for (let i = 0; i < 14; i++) { const mid = (near + far) / 2; if (make(mid).length > count) near = mid; else far = mid; }
  const dots = make(far), out = new Float32Array(count * 4); dots.forEach((d, i) => out.set(d, i * 4)); return { dots: out, pitch: far };
}
