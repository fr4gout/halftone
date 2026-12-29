// Songs from Apple's catalogue, suggestions that fit what is playing, and starting a song.
import { now, on, emit, invoke, cleanTrack, alike, seed } from './core.js';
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
async function gather(artist, tell) {
  if (pools.has(artist)) return pools.get(artist);
  const own = await songsBy(artist, 12), only = { songs: own, label: `more by ${artist}` };
  if (own.length) tell(only); // something at once; similar artists take a few seconds
  const names = (await similar(artist).catch(() => null));
  const picks = (names || []).sort(() => Math.random() - .5).slice(0, 5);
  const found = (await Promise.allSettled(picks.map(n => songsBy(n, 4)))).flatMap(r => r.value || []);
  const pool = found.length ? { songs: [...found, ...own].sort((a, b) => a.rank - b.rank), label: 'more like this' } : only;
  if (names) pools.set(artist, pool); // a failed lookup gets another go with the next song
  return pool;
}
export async function refresh() {
  const mine = ++run, set = p => { if (mine !== run) return; Object.assign(suggested, { songs: p ? mix(p.songs, now.title, seen) : [], label: p?.label || '' }); emit('suggest'); };
  set(null);
  if (!now.title || localStorage.suggest === '0') return;
  await wait(1200); // people skip quickly
  if (mine !== run) return;
  const artist = seed() || cleanTrack(now.title, now.artist).artist.split(/\s*(?:,|;|\bfeat\b|\bft\b)\s*/i)[0];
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
/** Plays it with the rest of the list behind it, or opens it in the chosen player. */
export async function play(it, all = [it]) {
  if (it.uri && !it.uri.includes(':track:')) return sp.play([it]);
  if (sp.spotify.user) {
    const first = await onSpotify(it), rest = await Promise.allSettled(all.slice(all.indexOf(it) + 1).map(onSpotify));
    return sp.play([first, ...rest.flatMap(r => r.value || [])]);
  }
  const q = `${it.artist} ${it.title}`;
  return invoke('open', { url: target() === 'spotify' ? 'spotify:search:' + encodeURIComponent(q) : 'https://music.youtube.com/search?' + new URLSearchParams({ q }) });
}
export const queue = async it => sp.queue(await onSpotify(it));
