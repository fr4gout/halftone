// Which lines go on a card, and when each one shows. Pure, covered by core.test.mjs.
const LONGEST = 30, MOST = 4;
const startOf = l => Math.max(0, Math.floor(l.t - .8)); // whole seconds, because Instagram's song slider has no finer steps
const fits = (lines, [a, b], synced) => b - a < MOST && (!synced || lines[b].t - startOf(lines[a]) <= LONGEST - 3);

/** The range after a click on line i: next to it grows, one of its ends shrinks, anywhere else starts over. */
export function choose(lines, range, i, synced) {
  if (range) {
    const [a, b] = range, next = i === a - 1 ? [i, b] : i === b + 1 ? [a, i] : a < b && i === a ? [a + 1, b] : a < b && i === b ? [a, b - 1] : null;
    if (next && fits(lines, next, synced)) return next;
  }
  return [i, i];
}

/** { start, dur, cues: [{ text, in, out }] }: start is where in the song the video begins, or null when the lyrics have no times. */
export function plan(lines, [a, b], synced, shift = 0) {
  const some = lines.slice(a, b + 1), start = synced ? startOf({ t: some[0].t - shift }) : null;
  const cues = some.map((l, i) => synced ? { text: l.text, in: l.t - shift - start, out: Math.min(l.end, l.t + 8) - shift - start } : { text: l.text, in: .8 + i * 3, out: 3.8 + i * 3 });
  const dur = Math.min(LONGEST, cues.at(-1).out + 1.2); for (const c of cues) c.out = Math.min(c.out, dur - .3);
  return { start, dur, cues };
}
