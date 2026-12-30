// Song Prints: one picture per song, drawn from how it sounds.
// A sound is { slots, bands, at(slot, band) 0..1 }: the slots spread over the whole song, the bands go from low to high.
const TAU = 6.2832, clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v)), mix = (a, b, k) => a + (b - a) * k;

/** Colours of a cover: any spot of it, lifted until it reads on black, and a ramp through the five that stand for the whole, dark to light. */
export function inks(cover) {
  const n = cover.width, px = cover.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, n, n).data, lum = c => c[0] * .3 + c[1] * .59 + c[2] * .11;
  const spot = (u, v) => { const o = ((clamp(v, 0, .999) * n | 0) * n + (clamp(u, 0, .999) * n | 0)) * 4; return [px[o], px[o + 1], px[o + 2]]; };
  const lift = (c, floor) => { const k = Math.max(1, floor / Math.max(...c, 1)); return c.map(x => Math.min(255, x * k)); };
  const pts = []; for (let i = 0; i < 1024; i++) { const c = spot((i % 32 + .5) / 32, ((i >> 5) + .5) / 32); if (Math.max(...c) > 45) pts.push(c); }
  if (!pts.length) pts.push([220, 220, 210]);
  pts.sort((a, b) => lum(a) - lum(b));
  let five = [0, 1, 2, 3, 4].map(i => pts[(i + .5) / 5 * pts.length | 0]);
  for (let turn = 0; turn < 8; turn++) { // k-means
    const sum = five.map(() => [0, 0, 0, 0]);
    for (const p of pts) { let near = 0, best = Infinity; five.forEach((m, i) => { const d = (m[0] - p[0]) ** 2 + (m[1] - p[1]) ** 2 + (m[2] - p[2]) ** 2; if (d < best) { best = d; near = i; } }); for (let c = 0; c < 3; c++) sum[near][c] += p[c]; sum[near][3]++; }
    five = five.map((m, i) => sum[i][3] ? sum[i].slice(0, 3).map(v => v / sum[i][3]) : m);
  }
  const tones = five.sort((a, b) => lum(a) - lum(b)).map(c => lift(c, 130));
  const ramp = t => { const x = clamp(t) * 4, i = Math.min(3, x | 0); return tones[i].map((v, c) => mix(v, tones[i + 1][c], x - i)); };
  // Dark corners of a cover have no colour to lift, so they borrow from the ramp.
  const at = (u, v, f) => { const c = spot(u, v), k = clamp((Math.max(...c) - 25) / 60), own = lift(c, f), lent = ramp(.12 + f / 700); return own.map((x, i) => mix(lent[i] * f / 200, x, k)); };
  return { at, ramp };
}

/** Measured between the song's own quiet and loud parts, so a soft song gets a full picture too. */
export function even(s) {
  const all = []; for (let i = 0; i < s.slots; i++) for (let b = 0; b < 8; b++) { const v = s.at(i, b); if (v > .01) all.push(v); }
  if (all.length < 16) return s;
  all.sort((a, b) => a - b); const lo = all[all.length * .04 | 0] * .8, span = Math.max(.12, all[all.length * .97 | 0] - lo);
  return { ...s, at: (i, b) => clamp((s.at(i, b) - lo * (1 - b / s.bands * .6)) / span * .94) };
}
const read = (s, t, b) => { const x = clamp(t) * (s.slots - 1), y = clamp(b) * (s.bands - 1), i = x | 0, j = y | 0, I = Math.min(s.slots - 1, i + 1), J = Math.min(s.bands - 1, j + 1); return mix(mix(s.at(i, j), s.at(I, j), x - i), mix(s.at(i, J), s.at(I, J), x - i), y - j); };
const loud = (s, t) => { let v = 0; for (let b = 0; b < 8; b++) v += read(s, t, b / 9); return v / 8; };

/* Each style draws on g, S px square. here(t) is true for the dots being sung right now, which light up. */
export const STYLES = {
  // One groove from the middle out, like a record. Its dots swell with the sound and carry the cover's colours.
  groove(g, S, s, ink, dot, here) {
    const pitch = S * .0128, r0 = S * .07, r1 = S * .46, c = S / 2, all = r1 * r1 - r0 * r0;
    for (let r = r0, a = -1.57; r < r1;) {
      const t = (r * r - r0 * r0) / all, v = loud(s, t), x = Math.cos(a) * r, y = Math.sin(a) * r;
      dot(c + x, c + y, pitch * (here(t) ? .6 : .1 + .52 * v ** 1.3 + .1 * read(s, t, .75)), ink.at(x / r1 / 2 + .5, y / r1 / 2 + .5, 70 + 150 * v), 1, here(t));
      const step = pitch * .86 / r; a += step; r += pitch * step / TAU;
    }
  },
  // The cover itself, printed in dots on a slant, top to bottom. Loud moments print bold, quiet ones fade, and the sound bends the lines.
  poster(g, S, s, ink, dot, here) {
    const p = S * (S < 400 ? .0185 : .0135), q = p * Math.SQRT1_2, m = S * .07, W = S - 2 * m, k = Math.ceil(S / p);
    for (let i = -k; i < k; i++) for (let j = -k; j < k; j++) {
      const x = S / 2 + (i - j) * q, y = S / 2 + (i + j) * q, u = (x - m) / W, t = (y - m) / W; if (u < 0 || u > 1 || t < 0 || t > 1) continue;
      const side = u * 2 - 1, e = read(s, t, Math.abs(side) * .9), l = loud(s, t), c = ink.at(u + (e - .4) * .07, t, 90 + 150 * l), now = here(t, .5 * q / W);
      dot(x + side * e * S * .012, y - e * S * .012, p * (now ? .42 : .1 + .56 * clamp(l * .65 + e * .5) * (.55 + .45 * Math.max(...c) / 255)), c, 1, now);
    }
  },
  // A land to travel through: the song starts at your feet and ends at the horizon, under a sun with the cover in it.
  horizon(g, S, s, ink, dot, here) {
    const c = S / 2, sun = S * .235, sy = S * .335, seeds = S < 500 ? 420 : 1100, rows = S < 500 ? 34 : 58, cols = S < 500 ? 74 : 132;
    for (let i = 0; i < seeds; i++) { const u = Math.sqrt((i + .5) / seeds), a = i * 2.399963, x = Math.cos(a) * u, y = Math.sin(a) * u; dot(c + x * sun, sy + y * sun, sun / Math.sqrt(seeds) * (.78 - .4 * clamp(y * .6 + .4)), ink.at(x / 2 + .5, y / 2 + .5, 200)); }
    for (let j = 0; j < rows; j++) {
      const d = (j + .5) / rows, t = 1 - d, base = S * (.5 + .43 * d ** 1.5), wide = S * (.8 + .5 * d), now = here(t, .5 / rows), pts = [];
      for (let i = 0; i < cols; i++) { const u = (i + (j % 2) * .5) / cols - .5, x = c + u * wide, m = Math.min(1, Math.abs(u) * 2.3), side = u < 0 ? 0 : .07, e = read(s, t - side / 9, clamp(m * .85 + side)); pts.push([x, base - e ** 1.5 * S * .19 * (.12 + .88 * m) * (.45 + .55 * d), e, clamp((S * .46 - Math.abs(x - c)) / (S * .09))]); }
      g.globalCompositeOperation = 'destination-out'; g.fillStyle = '#000'; g.beginPath(); g.moveTo(pts[0][0], base + S * .03); for (const [x, y] of pts) g.lineTo(x, y); g.lineTo(pts.at(-1)[0], base + S * .03); g.fill(); g.globalCompositeOperation = 'source-over'; // near land hides what is behind it
      for (const [x, y, e, f] of pts) if (f > .02) dot(x, y, S * (.0011 + .0016 * d + .0021 * e) * 132 / cols * .8, ink.ramp(.12 + e * .95), f * (.3 + .7 * clamp(e * 1.3 + .1)), now);
    }
  },
  // Left to right is time, up and down is pitch, mirrored: a woven cloth.
  weave(g, S, s, ink, dot, here) {
    const n = 76, cell = S * .86 / n, o = S * .07;
    for (let x = 0; x < n; x++) for (let y = 0; y < n; y++) {
      const m = Math.abs((y + .5) / n * 2 - 1), e = read(s, x / n, m) * (1.12 - m * .6), now = here(x / n, 1 / n);
      dot(o + (x + .5) * cell, o + (y + .5) * cell, cell * Math.max(now ? .2 : .07, .6 * clamp(e * 1.15 - .12) ** .8), ink.at(x / n, y / n, 60 + 160 * e), 1, now);
    }
  },
  // A small world. Pole to pole is the song, and the sound raises its land.
  world(g, S, s, ink, dot, here) {
    const c = S / 2, R = S * .4, tilt = .5, spin = .5, rows = S < 500 ? 76 : 118, pts = [];
    for (let j = 0; j < rows; j++) {
      const t = (j + .5) / rows, la = (t - .5) * Math.PI, n = Math.max(1, Math.round(Math.cos(la) * rows * 2)), now = here(t, 1 / rows);
      for (let i = 0; i < n; i++) {
        const lo = i / n * TAU + spin, e = read(s, t, Math.abs((i / n * 3) % 1 * 2 - 1) * .9), h = 1 + e * e * .13, x = Math.cos(la) * Math.cos(lo) * h, y0 = Math.sin(la) * h, z0 = Math.cos(la) * Math.sin(lo) * h;
        const y = y0 * Math.cos(tilt) - z0 * Math.sin(tilt), z = y0 * Math.sin(tilt) + z0 * Math.cos(tilt); if (z > -.12) pts.push([z, x, y, e, clamp(-x * .45 - y * .55 + z * .6), now]);
      }
    }
    pts.sort((a, b) => a[0] - b[0]);
    for (const [z, x, y, e, l, now] of pts) { const p = 1 / (1 - z * .16); dot(c + x * R * p, c + y * R * p, S * (.0012 + .0036 * e ** 1.2 + .001 * l) * p * 118 / rows, ink.ramp(l * .55 + e * .6), .16 + .84 * clamp(l * .8 + e * .35), now); }
  },
};

export const DAY = 864e5;
/** Adds listens up: { at, id, heard } against the songs they belong to, from `since` up to `until`, plus the last 14 days. */
export function tally(listens, songs, since, today = Date.now(), until = Infinity) {
  const by = new Map(), who = new Map(), days = Array(14).fill(0); let total = 0;
  for (const l of listens) {
    const back = Math.floor(today / DAY) - Math.floor(l.at / DAY); if (back >= 0 && back < 14) days[13 - back] += l.heard;
    const s = songs.get(l.id); if (l.at < since || l.at >= until || !s) continue;
    total += l.heard; const e = by.get(l.id) || { ...s, heard: 0, times: 0 }; e.heard += l.heard; e.times += Math.max(1, Math.round(l.heard / (s.dur || l.heard))); by.set(l.id, e); // on repeat, one listen holds several plays
    const a = s.artist || 'Unknown'; who.set(a, (who.get(a) || 0) + l.heard);
  }
  return { total, songs: [...by.values()].sort((a, b) => b.heard - a.heard), artists: [...who].map(([name, heard]) => ({ name, heard })).sort((a, b) => b.heard - a.heard), days };
}

/** Many songs as one record, S px square. parts: { share, sound, ink }, from the middle out. The bigger its share, the more grooves a song gets. */
export function disc(g, S, parts, turn = 0, till = 1) {
  const all = parts.reduce((a, p) => a + p.share, 0), rings = parts.map(p => ({ n: Math.max(1, Math.round(p.share / all * 26)), ink: p.ink, s: even(p.sound) }));
  const r0 = S * .06, r1 = S * .46, lines = rings.reduce((a, q) => a + q.n + 1, -1), pitch = (r1 - r0) / lines; let line = 0; // one empty groove between two songs
  g.save(); g.translate(S / 2, S / 2); g.rotate(turn);
  for (const { n, ink, s } of rings) {
    for (let i = 0; i < n; i++, line++) {
      const r = r0 + line * pitch, dots = Math.round(TAU * r / (pitch * .9)), part = clamp(till * lines - line);
      for (let k = 0; k < dots * part; k++) {
        const a = k / dots * TAU - 1.57, v = loud(s, (i + k / dots) / n), x = Math.cos(a) * r, y = Math.sin(a) * r, c = ink.at(x / r1 / 2 + .5, y / r1 / 2 + .5, 90 + 140 * v);
        g.fillStyle = `rgb(${c.map(Math.round).join(' ')})`; g.beginPath(); g.arc(x, y, pitch * (.14 + .46 * v ** 1.2), 0, TAU); g.fill();
      }
    }
    line++;
  }
  g.restore();
}

/** Draws a print over whatever g holds, S px square. head: how far through the song the playing point is, if it plays now. till: how much of the song to draw. */
export function print(g, S, sound, ink, style, head = -1, till = 1) {
  const e = even(sound), part = till < 1 ? { ...e, at: (i, b) => i <= till * e.slots ? e.at(i, b) : 0 } : e;
  const here = (t, near = .0016) => Math.abs(t - head) < near;
  const dot = (x, y, r, c, a = 1, lit) => { if (r < .25) return; g.fillStyle = lit ? '#fffaf0' : `rgb(${c[0] | 0} ${c[1] | 0} ${c[2] | 0} / ${a})`; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); };
  (STYLES[style] || STYLES.groove)(g, S, part, ink, dot, here);
}
