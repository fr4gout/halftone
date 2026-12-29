// Camera drift. Never a loop: each new heading is the one furthest from everywhere it has been lately.
const far = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));

/** Picks the next heading, four numbers from -1 to 1: turn, tilt, distance, roll. */
export function heading(trail, rnd = Math.random) {
  let best, score = -1;
  for (let i = 0; i < 16; i++) {
    const p = Array.from({ length: 4 }, () => rnd() * 2 - 1), s = Math.min(9, ...trail.map(q => far(p, q)));
    if (s > score) { score = s; best = p; }
  }
  trail.push(best); if (trail.length > 8) trail.shift();
  return best;
}

export function drifter(rnd = Math.random) {
  const trail = [[0, 0, 0, 0]], pos = [0, 0, 0, 0], vel = [0, 0, 0, 0], W = .24;
  let goal = pos, left = 0;
  return dt => {
    if ((left -= dt) <= 0) { goal = heading(trail, rnd); left = 14 + rnd() * 16; }
    for (let i = 0; i < 4; i++) { vel[i] += (W * W * (goal[i] - pos[i]) - 2 * W * vel[i]) * dt; pos[i] += vel[i] * dt; } // eases in and out, no overshoot
    return pos;
  };
}

/* Shots for the lyrics. Each travels from one framing to another: [turn, tilt, roll, distance, height, follow the words]. */
const SHOTS = {
  wide: [[-.1, .04, 0, 1.16, 0, 0], [.08, -.03, 0, 1.02, 0, 0]],
  close: [[.12, .03, .015, .76, 0, 1], [-.08, -.02, -.01, .82, 0, 1]],
  low: [[.1, -.27, .02, .94, .1, .3], [-.06, -.13, 0, .88, 0, .5]],
  high: [[-.14, .27, -.02, .96, -.1, .3], [.05, .15, 0, .9, 0, .5]],
  orbit: [[-.36, .05, -.02, .94, 0, .3], [.26, -.04, .015, .96, 0, .3]],
  crane: [[.08, .12, 0, .98, 1, .2], [-.05, -.1, 0, .92, -.6, .4]],
  lean: [[.2, .02, .075, .86, 0, .6], [.05, -.05, .03, .9, .1, .6]],
};
/** Cuts nothing: glides from shot to shot. A shot holds for one to three lines and none of the last three is used again. */
export function director(rnd = Math.random) {
  const pos = [0, 0, 0, 1, 0, 0], vel = [0, 0, 0, 0, 0, 0], past = [], W = 1.05;
  let from, to, left = 0, age = 0, span = 1, seen = null;
  const step = (dt, line) => {
    age += dt; if (line !== seen) { seen = line; left--; }
    if (left <= 0 && age > 2.2 || !from || age > 13) {
      const free = Object.keys(SHOTS).filter(k => !past.includes(k)), kind = free[Math.floor(rnd() * free.length)];
      past.push(kind); if (past.length > 3) past.shift();
      const side = rnd() < .5 ? -1 : 1, size = .75 + rnd() * .35, cast = p => p.map((v, i) => i === 3 ? 1 + (v - 1) * size : i === 5 ? v : v * size * (i === 0 || i === 2 ? side : 1));
      [from, to] = SHOTS[kind].map(cast); if (kind !== 'close' && rnd() < .4) [from, to] = [to, from];
      left = 1 + Math.floor(rnd() * 3); age = 0; span = 6 + rnd() * 6; step.kind = kind;
    }
    const k = Math.min(1, age / span);
    for (let i = 0; i < 6; i++) { const goal = from[i] + (to[i] - from[i]) * k; vel[i] += (W * W * (goal - pos[i]) - 2 * W * vel[i]) * dt; pos[i] += vel[i] * dt; }
    return pos;
  };
  return step;
}
