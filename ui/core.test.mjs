// node ui/core.test.mjs
import assert from 'node:assert/strict';
import { playBody } from './spotify.js';
import { even, tally, DAY } from './print.js';
import { parseLrc, activeLine, cleanTrack, bestMatch, artMatch, isInstrumental, pair, meter } from './core.js';

// A new cover uses every dot of the old one exactly once, bright ones for bright places.
const dark = [0, 200, 90, 255], want = [250, 10, 180, 60];
assert.deepEqual([...pair(dark, want)], [3, 0, 1, 2]);
assert.equal(new Set(pair(Array(16384).fill(7), Array(16384).fill(9))).size, 16384);

const l = parseLrc('[ar:x]\n[00:10.50]one\n[00:12.00]\n[00:20.00][01:00.00]twice\n');
assert.deepEqual(l.map(x => [x.t, x.end, x.text]), [[10.5, 12, 'one'], [20, 60, 'twice'], [60, 66, 'twice']]);
assert.equal(parseLrc('[offset:+500]\n[00:10.00]a')[0].t, 9.5);
assert.deepEqual([0, 10.5, 30, 99].map(t => activeLine(l, t)), [-1, 0, 1, 2]);

// A soft song fills its print as much as a loud one, and silence stays empty.
const hush = even({ slots: 40, bands: 24, at: i => i < 5 ? 0 : .1 + i / 400 });
assert.ok(hush.at(39, 0) > .8 && hush.at(6, 0) < .4 && hush.at(0, 0) === 0);

// Stats: one long listen of a short song is several plays, and old listens stay out of a short range.
assert.equal(tally([{ at: 10, id: 'a', heard: 5 }, { at: 20, id: 'a', heard: 7 }], new Map([['a', { dur: 5 }]]), 10, 30, 20).total, 5); // a month ends where the next begins
const noon = 20000 * DAY + DAY / 2, sums = tally([{ at: noon, id: 'a', heard: 400 }, { at: noon - DAY, id: 'b', heard: 90 }, { at: noon - 40 * DAY, id: 'b', heard: 999 }], new Map([['a', { title: 'A', artist: 'X', dur: 200 }], ['b', { title: 'B', artist: 'X', dur: 100 }]]), noon - 30 * DAY, noon);
assert.deepEqual([sums.total, sums.songs.map(s => [s.title, s.times]), sums.artists, sums.days.slice(-2)], [490, [['A', 2], ['B', 1]], [{ name: 'X', heard: 490 }], [90, 400]]);

const row = ['spotify:track:a', 'spotify:album:b', 'spotify:track:c'].map(uri => ({ uri }));
assert.deepEqual(playBody(row), { uris: ['spotify:track:a', 'spotify:track:c'] }); // a single in a row of albums
assert.deepEqual(playBody([{ uri: 'spotify:track:a', album: 'spotify:album:z', last: true }]), { context_uri: 'spotify:album:z', offset: { uri: 'spotify:track:a' } }); // autoplay can go on from there
assert.deepEqual(playBody([{ uri: 'spotify:track:a', album: 'spotify:album:z', last: false }]), { uris: ['spotify:track:a'] });
assert.deepEqual(playBody(row, 1), { context_uri: 'spotify:album:b' });

assert.deepEqual(cleanTrack('Coldplay - Yellow (Official Video)', 'ColdplayVEVO'), { artist: 'Coldplay', title: 'Yellow' });
assert.deepEqual(cleanTrack('Yellow', 'Coldplay - Topic'), { artist: 'Coldplay', title: 'Yellow' });
assert.deepEqual(cleanTrack('Heroes - 2017 Remaster', 'David Bowie'), { artist: 'David Bowie', title: 'Heroes' });
assert.equal(cleanTrack('Anti-Hero', 'T').title, 'Anti-Hero');
// Which recording it is must not be taken for the title, and a real "Artist - Title" still splits.
for (const [name, by, app, artist, title] of [
  ['Shallow - Radio Edit', 'Lady Gaga, Bradley Cooper', '', 'Lady Gaga, Bradley Cooper', 'Shallow'], ['Hotel California - Live On MTV, 1994', 'Eagles', 'chrome', 'Eagles', 'Hotel California'],
  ['Sunflower - Spider-Man: Into the Spider-Verse', 'Post Malone', 'Spotify.exe', 'Post Malone', 'Sunflower'], ['Sunflower - Spider-Man', 'Post Malone', 'msedgewebview2.exe', 'Post Malone', 'Sunflower'], ['Oasis - Live Forever', 'Oasis', 'chrome', 'Oasis', 'Live Forever'],
  ['Faded - Alan Walker', 'Alan Walker', 'chrome', 'Alan Walker', 'Faded'], ['Nirvana - Lithium', 'some channel', 'chrome', 'Nirvana', 'Lithium'],
  ['Tum Hi Ho | Aashiqui 2 | Full Song', 'T-Series', 'chrome', 'T-Series', 'Tum Hi Ho'], ["BTS (방탄소년단) 'Dynamite' Official MV", 'HYBE LABELS', 'chrome', 'BTS', 'Dynamite'],
  ['Kesariya (From "Brahmastra")', 'Pritam', 'Spotify.exe', 'Pritam', 'Kesariya'], ['(Official Video)', 'X', '', 'X', '(Official Video)'],
]) assert.deepEqual(cleanTrack(name, by, app), { artist, title }, name);

const hit = (trackName, duration, syncedLyrics) => ({ trackName, duration, syncedLyrics, plainLyrics: 'p' });
assert.equal(bestMatch([hit('Yellow', 200, 's'), hit('Yellow', 268, 's')], 'yellow', 267).duration, 268);
assert.equal(bestMatch([hit('Yellow', 267, null), hit('Yellow', 270, 's')], 'Yellow', 267).duration, 270);
assert.equal(bestMatch([hit('Clocks', 267, 's')], 'Yellow', 267), undefined);

const by = (artistName, duration) => ({ ...hit('Hello', duration, 's'), artistName });
assert.equal(bestMatch([by('Lionel Richie', 250), by('Adele', 296)], 'Hello', 251, 'Adele').artistName, 'Adele'); // the right artist wins even at another length...
assert.equal(bestMatch([by('Lionel Richie', 260)], 'Hello', 295, 'Adele'), undefined); // ...and another artist's song is not this one
assert.equal(bestMatch([by('Lionel Richie', 295), by('Adele', 297)], 'Hello', 295, 'Adele, Somebody').artistName, 'Adele');
const song = (trackName, artistName) => ({ trackName, artistName, artworkUrl100: 'https://x/100x100bb.jpg' });
assert.equal(artMatch([song('Yellow', 'Cover Band'), song('Yellow (Live)', 'Coldplay')], 'Yellow', 'Coldplay'), 'https://x/600x600bb.jpg');
assert.equal(artMatch([song('Yellow', 'Cover Band')], 'Yellow', 'Coldplay'), undefined);
assert.equal(artMatch([song('Yellow', 'Coldplay')], 'Yellow', ''), undefined);
assert.equal(isInstrumental([{ trackName: 'Intro', duration: 60, instrumental: true }], 'Intro', 61), true);
assert.equal(isInstrumental([{ trackName: 'Intro', duration: 60, instrumental: true }], 'Intro', 90), false);

const { card } = await import('./discord.js');
const full = card({ title: 'X', artist: 'A', album: 'B', words: 'la '.repeat(90), art: 'https://a/b.jpg', start: 1000.4, dur: 10 });
assert.equal([...full.details].length, 2); // Discord rejects one-character text
assert.equal([...full.assets.large_text].length, 128);
assert.deepEqual(full.timestamps, { start: 1000, end: 11000 });
assert.equal(card({ title: 'X', artist: 'A', from: 'Spotify', dur: 0 }).state, 'A · on Spotify');
const bare = card({ title: 'Song', artist: '', album: '', words: '', art: '', start: 0, dur: 0 });
assert.equal('state' in bare || 'assets' in bare || 'timestamps' in bare, false);

const { heading, drifter } = await import('./camera.js');
const trail = [[0, 0, 0, 0]], gap = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
for (let i = 0; i < 200; i++) { const old = trail.slice(), p = heading(trail); assert.ok(Math.min(...old.map(q => gap(p, q))) > .3, 'camera went back to a recent spot'); }
const move = drifter(); let was = [...move(1 / 60)];
for (let i = 0; i < 60 * 300; i++) { const p = move(1 / 60); assert.ok(gap(p, was) < .01 && p.every(v => Math.abs(v) < 1.3)); was = [...p]; }

const { director } = await import('./camera.js');
const cam = director(), kinds = []; let at = cam(1 / 60, 0).slice();
for (let i = 0; i < 60 * 400; i++) {
  const p = cam(1 / 60, i / 200 | 0); if (kinds.at(-1) !== cam.kind) kinds.push(cam.kind);
  assert.ok(Math.max(...p.map((v, j) => Math.abs(v - at[j]))) < .04, 'camera jumped'); at = p.slice();
}
assert.ok(kinds.length > 30); kinds.forEach((k, i) => assert.ok(!kinds.slice(Math.max(0, i - 3), i).includes(k), 'shot came back too soon'));

const { mix, watcher, closer } = await import('./suggest.js');
const s = (artist, title) => ({ artist, title }), seen = new Set(), pool = [s('A', 'Yellow (Live)'), s('A', 'One'), s('A', 'Two'), s('B', 'Three'), s('C', 'Three - Remix'), s('C', 'Four')];
assert.deepEqual(mix(pool, 'Yellow', seen, 3).map(x => x.title), ['One', 'Three', 'Four']); // not the song playing, no doubles, artists spread
assert.equal(mix(pool, 'Yellow', seen, 1)[0].title, 'Two'); // what was not shown yet comes first
const cut = (title, last, dur = 200, artist = 'A') => ({ title, artist, dur, last });
assert.equal(closer(cut('Yellow'), [cut('Yellow (Live)', true), cut('Yellow', true, 260), cut('Yellow', true, 200, 'B'), cut('Yellow', false)]), undefined);
assert.equal(closer(cut('Yellow'), [cut('Yellow', true, 201)]).dur, 201);

/** Plays [title, playing, position, seconds] rows through a watcher, four steps a second; answers how often it said the music ran out. */
const ran = (rows, act = () => {}) => { const w = watcher(); let t = 1000, n = 0; rows.forEach(([title, playing, pos, secs], i) => { act(w, i, t); for (let k = 0; k < secs * 4; k++) { t += 250; n += w.step({ title, playing, pos: pos + (playing ? k / 4 : 0), dur: 200 }, t); } }); return n; };
assert.equal(ran([['A', true, 190, 10], ['A', false, 0, 5]]), 1); // ended, nothing followed: once, not over and over
assert.equal(ran([['A', true, 190, 10], ['A', false, 0, 1], ['B', true, 0, 5]]), 0); // the next song was only slow to load
assert.equal(ran([['A', true, 50, 10], ['A', false, 60, 9]]), 0); // paused
assert.equal(ran([['A', true, 190, 9], ['A', false, 199, 9]], (w, i) => i && w.rest()), 0); // paused at the very end
assert.equal(ran([['A', true, 50, 10], ['A', false, 60, 9]], (w, i, t) => i && w.skip(t)), 1); // skipped into nothing
assert.equal(ran([['A', true, 50, 10], ['A', false, 0, 9]]), 1); // the same, with a media key

const { choose, plan } = await import('./cards.js');
const sung = [10, 14, 18, 22, 26, 60].map((t, i, a) => ({ t, text: `l${i}`, end: a[i + 1] ?? t + 6 }));
assert.deepEqual(choose(sung, [0, 0], 1, true), [0, 1]); assert.deepEqual(choose(sung, [1, 2], 0, true), [0, 2]); // grows either way
assert.deepEqual(choose(sung, [0, 3], 4, true), [4, 4]); assert.deepEqual(choose(sung, [4, 4], 5, true), [5, 5]); // five lines, or more than 30 seconds: starts over
assert.deepEqual(choose(sung, [0, 2], 2, true), [0, 1]); assert.deepEqual(choose(sung, [0, 2], 1, true), [1, 1]); assert.deepEqual(choose(sung, [3, 3], 3, true), [3, 3]);
const film = plan(sung, [0, 1], true); assert.equal(film.start, 9); assert.deepEqual(film.cues.map(c => [c.in, c.out]), [[1, 5], [5, 9]]); assert.ok(Math.abs(film.dur - 10.2) < 1e-9);
assert.equal(plan(sung, [4, 4], true).cues[0].out, 9); assert.equal(plan(sung, [0, 3], false).start, null); assert.ok(plan([{ t: 0, end: 90, text: 'a' }], [0, 0], true).dur <= 30);
const { mp4 } = await import('./mp4.js'), file = mp4({ width: 2, height: 2, fps: 30, avcc: [1], frames: [{ data: new Uint8Array([7, 8]), key: true }, { data: new Uint8Array([9]), key: false }] }), raw = Buffer.from(file), first = raw.readUInt32BE(raw.indexOf('stco') + 12);
assert.deepEqual([...file.slice(first)], [7, 8, 9]); // the header points at the first frame, and nothing comes after the last

// Drums over a steady bass line, loud and quiet: every hit shows within two pictures, and the bass between them does not.
for (const loud of [0, -.3]) {
  const drums = meter(), seen = []; for (let i = 0; i < 600; i++) { const at = i % 30, db = -14 + (at < 4 ? 8 : at < 8 ? 3 : 0); seen.push(drums(new Array(48).fill(1 + db / 62 + loud), 0, 10, 1 / 60)); }
  for (let i = 300; i < 600; i += 30) { assert.ok(seen[i + 1] > .8, `hit ${seen[i + 1]}`); assert.ok(seen[i + 20] < .2, `between ${seen[i + 20]}`); }
}
assert.equal(meter()(new Array(48).fill(0), 0, 10, 1 / 60), 0);
// Every look fits the dots there are, uses nearly all of them, and stays inside the picture.
const { SHAPES, layout } = await import('./shapes.js');
for (const shape of SHAPES.slice(1)) for (const count of [128 * 128, 72 * 72]) {
  const { dots, pitch } = layout(shape, count); let used = 0;
  assert.equal(dots.length, count * 4); assert.ok(pitch > .002 && pitch < .1);
  for (let i = 0; i < count; i++) if (dots[i * 4 + 2]) { used++; assert.ok(Math.abs(dots[i * 4]) <= .51 && Math.abs(dots[i * 4 + 1]) <= .61, `${shape} leaves the picture`); }
  assert.ok(used > count * .9, `${shape} wastes dots: ${used} of ${count}`);
}
console.log('ok');
