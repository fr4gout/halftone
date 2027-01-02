// Songs from Apple's catalogue, suggestions that fit what is playing, and starting a song.
import { now, on, emit, invoke, cleanTrack, alike, seed, clock, hands, appName } from './core.js';
import * as sp from './spotify.js';

export async function catalogue(term, limit = 10, more = {}) {
  const r = await fetch('https://itunes.apple.com/search?' + new URLSearchParams({ term, entity: 'song', limit, ...more }), { signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error(r.status === 403 || r.status === 429 ? 'Too many searches. Wait a minute.' : 'Search is not answering right now.');
  return (await r.json()).results.map(s => ({ title: s.trackName, artist: s.artistName, dur: s.trackTimeMillis / 1000, art: s.artworkUrl100?.replace(/\d+x\d+bb/, '300x300bb') }));
}

/* ---------- suggestions ---------- */

const base = t => (t.replace(/[([].*$|\s-\s.*$/g, '').trim() || t).toLowerCase();
/** Picks n songs: not the one playing, no repeats, one per artist before a second, unseen ones first. */
export function mix(pool, playing, seen, n = 6) {
  const used = new Set([base(playing)]), count = new Map(), out = [], id = s => s.artist + '\n' + s.title;
  const order = [...pool.filter(s => !seen.has(id(s))), ...pool.filter(s => seen.has(id(s)))];
  for (const cap of [1, 2, n]) for (const s of order) {
    if (out.length === n) break;
    if (used.has(base(s.title)) || (count.get(lead(s)) || 0) >= cap) continue;
    used.add(base(s.title)); count.set(lead(s), (count.get(lead(s)) || 0) + 1); out.push(s);
  }
  out.forEach(s => seen.add(id(s)));
  return out;
}

const wait = ms => new Promise(r => setTimeout(r, ms));
async function json(url) {
  for (let i = 0; ; i++) { // MusicBrainz often says "busy, try again"
    const r = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (r.ok) return r.json();
    if (r.status !== 503 || i === 4) throw new Error(r.status);
    await wait(1200 * (i + 1));
  }
}
/** Artists that people play in the same sitting (ListenBrainz, open data). */
async function similar(artist) {
  let id = localStorage['mb:' + artist];
  if (!id) id = localStorage['mb:' + artist] = (await json('https://musicbrainz.org/ws/2/artist?' + new URLSearchParams({ query: `artist:"${artist.replace(/["\\]/g, ' ')}"`, fmt: 'json', limit: 3 }))).artists?.find(a => a.score >= 85 && alike(a.name, artist))?.id || '-';
  if (id === '-') return [];
  const list = await json('https://labs.api.listenbrainz.org/similar-artists/json?' + new URLSearchParams({ artist_mbids: id, algorithm: 'session_based_days_7500_session_300_contribution_5_threshold_10_limit_100_filter_True_skip_30' }));
  return list.slice(0, 14).map(a => a.name);
}
const lead = s => s.artist.split(/,|&/)[0].trim();
const songsBy = async (name, limit) => (await catalogue(name, limit, { attribute: 'artistTerm' })).filter(s => alike(s.artist, name)).map((s, rank) => ({ ...s, rank }));

export const suggested = { songs: [], label: '' };
const pools = new Map(), seen = new Set();
let run = 0;
const going = new Map(); // lookups on their way, so asking twice costs one
function gather(artist, tell) {
  if (pools.has(artist)) return pools.get(artist);
  if (!going.has(artist)) going.set(artist, look(artist, tell).finally(() => going.delete(artist)));
  return going.get(artist);
}
async function look(artist, tell) {
  const own = await songsBy(artist, 12), only = { songs: own, label: `more by ${artist}` };
  if (own.length) tell(only); // something at once; similar artists take a few seconds
  const names = (await similar(artist).catch(() => null));
  const picks = (names || []).sort(() => Math.random() - .5).slice(0, 5);
  const found = (await Promise.allSettled(picks.map(n => songsBy(n, 4)))).flatMap(r => r.value || []);
  const pool = found.length ? { songs: [...found, ...own].sort((a, b) => a.rank - b.rank), label: 'more like this' } : only;
  if (names) pools.set(artist, pool); // a failed lookup gets another go with the next song
  return pool;
}
const singer = () => seed() || cleanTrack(now.title, now.artist, now.app).artist.split(/\s*(?:,|;|\bfeat\b|\bft\b)\s*/i)[0];
export async function refresh() {
  const mine = ++run, set = p => { if (mine !== run) return; Object.assign(suggested, { songs: p ? mix(p.songs, now.title, seen) : [], label: p?.label || '' }); emit('suggest'); };
  set(null);
  if (!now.title || localStorage.suggest === '0') return;
  await wait(1200); // people skip quickly
  if (mine !== run) return;
  const artist = singer();
  if (!artist) return;
  try { set(await gather(artist, set)); } catch { /* offline or rate limited: the shelf stays away */ }
}
on('track', refresh);

/* ---------- starting a song ---------- */

async function onSpotify(it) {
  if (it.uri) return it;
  const hit = (await sp.search(`${it.artist} ${it.title}`)).find(s => alike(s.artist, it.artist) || alike(s.title, it.title));
  if (!hit) throw new Error(`Spotify does not have ${it.title}.`);
  return hit;
}
/** Where a song opens when Spotify is not connected. */
export const target = () => localStorage.playIn || (/spotify/i.test(now.app) ? 'spotify' : 'youtube');
/** Plays a song and lets Spotify choose what follows, or a whole album or playlist, or a list of your own. Without Spotify it opens in the chosen player. */
export async function play(it, all) {
  if (sp.spotify.user) {
    const mine = ++turn; ours = true;
    if (it.uri && !it.uri.includes(':track:')) { inside = true; return sp.play([it]); }
    if (!all) { const song = await onSpotify(it); if (mine === turn) await begin([song]); return; }
    const rest = await Promise.allSettled(all.slice(all.indexOf(it)).map(onSpotify)); if (rest[0].reason) throw rest[0].reason;
    if (mine !== turn) return;
    inside = false; return sp.play(rest.flatMap(r => r.value || []));
  }
  const q = `${it.artist} ${it.title}`;
  return invoke('open', { url: target() === 'spotify' ? 'spotify:search:' + encodeURIComponent(q) : 'https://music.youtube.com/search?' + new URLSearchParams({ q }) });
}
export const queue = async it => sp.queue(await onSpotify(it));

/* ---------- what plays next ---------- */

let turn = 0, ours = false, inside = false, autoplay = true; // ours: Halftone started this. inside: from an album or playlist, which Spotify's autoplay can carry on from.
/** The same recording on a release that it closes, usually its single. */
export const closer = (song, hits) => song.last ? song : hits.find(h => h.last && base(h.title) === base(song.title) && h.title.length === song.title.length && lead(h) === lead(song) && Math.abs(h.dur - song.dur) < 2);
async function begin(list) {
  const mine = turn, song = list[0], single = autoplay && (closer(song, []) || closer(song, await sp.search(`${song.artist} ${song.title}`).catch(() => [])));
  if (mine !== turn) return;
  if (single) try { await sp.play([single]); inside = true; return; } catch (e) { if (e.status !== 400 && e.status !== 404) throw e; }
  inside = false; await sp.play(list.map(({ uri }) => ({ uri })));
}
/** Watches for music that ran out: the song ended, or was skipped, and nothing came after it. Answers true once each time. */
export function watcher() {
  let last = null, since = 0, skipped = -1e9;
  return {
    skip(t) { skipped = t; }, rest() { last = null; }, // rest: you paused it yourself
    step({ title, playing, pos, dur }, t) {
      if (playing && title) { last = { title, pos, left: dur ? dur - pos : Infinity }; since = 0; return false; }
      if (!last) return false;
      since ||= t;
      const over = last.left < 3 || since - skipped < 4000 || (pos < .5 && last.pos > 3); // a pause never goes back to the start
      if (!over || (title && title !== last.title) || t - since < 1500) return false;
      last = null; return true;
    },
  };
}
const heard = [], watch = watcher();
async function keepGoing(asked) { // asked: Next was pressed in Halftone's own player
  if (!(ours || asked) || !sp.spotify.user || hands.going || appName(now.app) !== 'Spotify') return;
  const mine = turn, title = now.title; hands.going = true; emit('going');
  try {
    const pool = await gather(singer(), () => {}), fresh = pool.songs.filter(s => !heard.includes(base(s.title)));
    const found = (await Promise.allSettled(mix(fresh.length ? fresh : pool.songs, title, seen, 5).map(onSpotify))).flatMap(r => r.value || []);
    if (mine !== turn || now.title !== title) return; // something else was started meanwhile
    if (!found.length) throw new Error('nothing similar');
    await begin(found);
  } catch { /* offline, or nothing similar: the music has really stopped */ } finally { hands.going = false; emit('going'); }
}
on('track', () => { if (now.title) { heard.push(base(now.title)); if (heard.length > 40) heard.shift(); } });
on('now', () => {
  if (!watch.step({ title: now.title, playing: now.playing, pos: clock(), dur: now.dur }, performance.now())) return;
  if (inside) autoplay = false; // Spotify had its chance and stayed silent, so from here on Halftone lines songs up itself
  keepGoing();
});
on('next', () => watch.skip(performance.now())); on('toggle', () => watch.rest()); on('dry', keepGoing);
