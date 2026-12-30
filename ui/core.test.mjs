// node ui/core.test.mjs
import assert from 'node:assert/strict';
import { playBody } from './spotify.js';
import { parseLrc, activeLine, cleanTrack, bestMatch, artMatch, isInstrumental, pair } from './core.js';

// A new cover uses every dot of the old one exactly once, bright ones for bright places.
const dark = [0, 200, 90, 255], want = [250, 10, 180, 60];
assert.deepEqual([...pair(dark, want)], [3, 0, 1, 2]);
assert.equal(new Set(pair(Array(16384).fill(7), Array(16384).fill(9))).size, 16384);

const l = parseLrc('[ar:x]\n[00:10.50]one\n[00:12.00]\n[00:20.00][01:00.00]twice\n');
assert.deepEqual(l.map(x => [x.t, x.end, x.text]), [[10.5, 12, 'one'], [20, 60, 'twice'], [60, 66, 'twice']]);
assert.equal(parseLrc('[offset:+500]\n[00:10.00]a')[0].t, 9.5);
assert.deepEqual([0, 10.5, 30, 99].map(t => activeLine(l, t)), [-1, 0, 1, 2]);

const row = ['spotify:track:a', 'spotify:album:b', 'spotify:track:c'].map(uri => ({ uri }));
assert.deepEqual(playBody(row), { uris: ['spotify:track:a', 'spotify:track:c'] }); // a single in a row of albums
assert.deepEqual(playBody([{ uri: 'spotify:track:a', album: 'spotify:album:z', last: true }]), { context_uri: 'spotify:album:z', offset: { uri: 'spotify:track:a' } }); // autoplay can go on from there
assert.deepEqual(playBody([{ uri: 'spotify:track:a', album: 'spotify:album:z', last: false }]), { uris: ['spotify:track:a'] });
assert.deepEqual(playBody(row, 1), { context_uri: 'spotify:album:b' });

assert.deepEqual(cleanTrack('Coldplay - Yellow (Official Video)', 'ColdplayVEVO'), { artist: 'Coldplay', title: 'Yellow' });
assert.deepEqual(cleanTrack('Yellow', 'Coldplay - Topic'), { artist: 'Coldplay', title: 'Yellow' });
assert.deepEqual(cleanTrack('Heroes - 2017 Remaster', 'David Bowie'), { artist: 'David Bowie', title: 'Heroes' });
assert.equal(cleanTrack('Anti-Hero', 'T').title, 'Anti-Hero');

const hit = (trackName, duration, syncedLyrics) => ({ trackName, duration, syncedLyrics, plainLyrics: 'p' });
assert.equal(bestMatch([hit('Yellow', 200, 's'), hit('Yellow', 268, 's')], 'yellow', 267).duration, 268);
assert.equal(bestMatch([hit('Yellow', 267, null), hit('Yellow', 270, 's')], 'Yellow', 267).duration, 270);
assert.equal(bestMatch([hit('Clocks', 267, 's')], 'Yellow', 267), undefined);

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
console.log('ok');
