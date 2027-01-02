// Spotify Web API: sign-in (PKCE, so no secret), search, library and playback.
import { invoke, emit } from './core.js';
import { SPOTIFY_ID } from './ids.js';

const REDIRECT = 'http://127.0.0.1:8898/callback';
const SCOPES = 'user-read-private user-read-playback-state user-modify-playback-state user-library-read user-library-modify playlist-read-private playlist-read-collaborative user-read-recently-played user-top-read streaming user-read-email';
export const spotify = { user: null, redirect: REDIRECT, get clientId() { return localStorage.ownSpotify || SPOTIFY_ID; }, set clientId(v) { localStorage.ownSpotify = v; } }; // your own Spotify app wins over the shared one
/** Set when Spotify itself ended the sign-in, which it does six months after you approved it. */
export const ended = () => localStorage.spotifyEnded === '1';
/** Halftone as a Spotify player: its device id ('' while it is not one), what starts it while it waits to be needed, and the song it has loaded. See player.js. */
export const here = { ready: false, start: null, ask: false, id: Promise.resolve(''), player: null, song: '', why: '', volume: +(globalThis.localStorage?.volume ?? 1) };
let access = '', expires = 0, refreshing = null, asking = null;

const b64 = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const random = n => b64(crypto.getRandomValues(new Uint8Array(n)));
const enc = s => new TextEncoder().encode(s);
const DBRTS_CLIENT = '65b708073fc0480ea92a077233ca87bd'; // the Spotify desktop client its saved login is signed for
let skipDbrts = false; // set when the user signs out, so the desktop login is not picked up again until they ask

async function grant(body) {
  const r = await fetch('https://accounts.spotify.com/api/token', { method: 'POST', body: new URLSearchParams({ client_id: spotify.clientId, ...body }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error_description || `Spotify sign-in failed (${r.status}).`), { code: j.error });
  spotify.scope = j.scope || ''; access = j.access_token; expires = Date.now() + (j.expires_in - 60) * 1000;
  if (j.refresh_token) await invoke('token', { value: j.refresh_token });
}

/** A DPoP proof (ES256 JWT, RFC 9449) for the token request, signed with the desktop app's key. */
async function dpopProof(keyPem, nonce) {
  const b = keyPem.includes('BEGIN') ? keyPem.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '') : keyPem.trim();
  const key = await crypto.subtle.importKey('pkcs8', Uint8Array.from(atob(b), c => c.charCodeAt(0)), { name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign']);
  const j = await crypto.subtle.exportKey('jwk', key); // x, y are the public coordinates, already base64url
  const head = { typ: 'dpop+jwt', alg: 'ES256', jwk: { kty: 'EC', crv: 'P-256', x: j.x, y: j.y } };
  const claims = { jti: random(16), htm: 'POST', htu: 'https://accounts.spotify.com/api/token', iat: Math.floor(Date.now() / 1000), ...(nonce ? { nonce } : {}) };
  const signed = b64(enc(JSON.stringify(head))) + '.' + b64(enc(JSON.stringify(claims)));
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc(signed)); // WebCrypto returns raw r||s, which is what JWS wants
  return signed + '.' + b64(new Uint8Array(sig));
}
/** Refreshes an access token from the Spotify desktop app's saved login (dbrts), bypassing the shared app's user cap.
 *  Returns the username on success (access/expires are set here), or null when there is no saved login. */
async function dbrtsToken() {
  if (skipDbrts) return null;
  const d = await invoke('spotify_dbrts').catch(() => null);
  if (!d) return null;
  let nonce = d.nonce || '';
  for (let tries = 0; tries < 2; tries++) {
    const r = await fetch('https://accounts.spotify.com/api/token', { method: 'POST',
      headers: { DPoP: await dpopProof(d.key, nonce), 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: d.refresh_token, client_id: DBRTS_CLIENT }) });
    const j = await r.json().catch(() => ({}));
    if (r.status === 400 && j.error === 'use_dpop_nonce') { const n = r.headers.get('dpop-nonce'); if (n && n !== nonce) { nonce = n; continue; } }
    if (!r.ok) throw Object.assign(new Error(j.error_description || j.error || `Spotify refused the desktop sign-in (${r.status}).`), { code: j.error });
    access = j.access_token; expires = Date.now() + ((j.expires_in || 3600) - 60) * 1000; spotify.scope = j.scope || spotify.scope || '';
    return d.username || '';
  }
  throw new Error('Spotify needs a fresh DPoP nonce that Halftone could not read.');
}

export async function connect() {
  skipDbrts = false;
  const verifier = random(48), state = random(12);
  const challenge = b64(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
  const q = new URLSearchParams(await invoke('sign_in', { url: 'https://accounts.spotify.com/authorize?' + new URLSearchParams({
    client_id: spotify.clientId, response_type: 'code', redirect_uri: REDIRECT, scope: SCOPES, state, code_challenge_method: 'S256', code_challenge: challenge }) }));
  if (q.get('state') !== state) throw new Error('The sign-in reply did not match. Try again.');
  if (!q.get('code')) throw new Error(q.get('error') === 'access_denied' ? 'Spotify sign-in was not approved.' : `Spotify sign-in did not work. (${q.get('error') || 'no answer'})`);
  await grant({ grant_type: 'authorization_code', code: q.get('code'), redirect_uri: REDIRECT, code_verifier: verifier }); delete localStorage.spotifyEnded;
  spotify.user = await api('/me'); emit('spotify');
}
/** Stops waiting for the browser. */
export const cancel = () => invoke('sign_cancel');
export async function disconnect() { skipDbrts = true; access = ''; expires = 0; spotify.user = null; spotify.fromDesktop = false; await invoke('token', { value: '' }); emit('spotify'); }

/** Picks up last time's sign-in, if there was one: your own Spotify app first, else the desktop app's login automatically. */
export async function resume() {
  if (spotify.clientId && await invoke('token')) { spotify.user = await api('/me'); emit('spotify'); return; }
  try { const name = await dbrtsToken(); if (name !== null) { spotify.fromDesktop = true; spotify.user = await api('/me'); emit('spotify'); } } catch {}
}

async function renew() {
  const refresh_token = await invoke('token');
  if (!refresh_token) { if (await dbrtsToken() !== null) { spotify.fromDesktop = true; return; } throw new Error('Connect Spotify first.'); }
  try { await grant({ grant_type: 'refresh_token', refresh_token }); }
  catch (e) { if (e.code === 'invalid_grant') { localStorage.spotifyEnded = '1'; await disconnect(); throw new Error('Your Spotify sign-in has ended. Connect again.'); } throw e; }
}

export async function token() { if (Date.now() > expires) await (refreshing ??= renew().finally(() => { refreshing = null; })); return access; }
async function api(path, method = 'GET', body) {
  await token();
  const r = await fetch('https://api.spotify.com/v1' + path, { method, headers: { Authorization: 'Bearer ' + access }, body: body && JSON.stringify(body) });
  if (r.ok) return r.json().catch(() => null); // playback calls answer with nothing
  const j = await r.json().catch(() => ({}));
  const say = { 429: 'Spotify is rate limiting requests. Wait a moment.', 401: 'Spotify rejected the sign-in. Connect again.' }[r.status];
  throw Object.assign(new Error(say || j.error?.message || `Spotify error ${r.status}`), { status: r.status, reason: j.error?.reason });
}

const pic = x => (x?.images?.[1] || x?.images?.[0])?.url; // widest first; the second is about 300px
const song = t => t && { uri: t.uri, title: t.name, artist: t.artists.map(a => a.name).join(', '), dur: t.duration_ms / 1000, art: pic(t.album), album: t.album?.uri, last: !!t.album?.uri && t.track_number === t.album.total_tracks };
export const search = async q => (await api('/search?' + new URLSearchParams({ q, type: 'track', limit: 10 }))).tracks.items.map(song);
export const liked = async () => (await api('/me/tracks?limit=50')).items.map(i => song(i.track)).filter(Boolean);
export const playlists = async () => (await api('/me/playlists?limit=50')).items.filter(Boolean).map(p => ({ uri: p.uri, title: p.name, artist: p.owner?.display_name || '', art: pic(p) }));
/** Albums from the last 50 plays, newest first; a single shows as its song. */
export const recent = async () => {
  const seen = new Set(), out = [];
  for (const { track: t } of (await api('/me/player/recently-played?limit=50')).items) {
    if (!t?.album || seen.has(t.album.uri)) continue; seen.add(t.album.uri);
    out.push(t.album.album_type === 'single' ? song(t) : { uri: t.album.uri, title: t.album.name, artist: t.album.artists.map(a => a.name).join(', '), art: pic(t.album) });
  }
  return out.slice(0, 16);
};
export const topSongs = async () => (await api('/me/top/tracks?time_range=short_term&limit=10')).items.map(song);
export const topArtists = async () => (await api('/me/top/artists?time_range=medium_term&limit=12')).items.map(a => ({ uri: a.uri, title: a.name, artist: '', art: pic(a) }));
export const upNext = async () => ((await api('/me/player/queue'))?.queue || []).filter(t => t.type !== 'episode').map(song);

async function device() {
  here.start?.(); const own = await here.id; if (own) return own;
  const pick = async () => { const d = (await api('/me/player/devices')).devices.filter(d => d.id && !d.is_restricted); return d.find(x => x.is_active) || d.find(x => x.type.toLowerCase() === 'computer') || d[0]; };
  let d = await pick();
  if (!d) { // Spotify is closed: open it and wait for it to report in
    await invoke('open', { url: 'spotify:' });
    for (let i = 0; i < 12 && !d; i++) { await new Promise(r => setTimeout(r, 1000)); d = await pick(); }
  }
  if (!d) throw new Error('Spotify did not start. Open it, then try again.');
  return d.id;
}
/** What to ask Spotify to play. A song that closes its album or single starts inside it: Spotify's autoplay then picks what follows,
 * which it never does after a bare list of songs. Rows can mix songs and albums, and Spotify refuses a list with anything but songs in it. */
export const playBody = (items, at = 0) => { const song = u => u.includes(':track:'), { uri, album, last } = items[at]; return items.length === 1 && song(uri) && last ? { context_uri: album, offset: { uri } } : song(uri) ? { uris: items.slice(at).map(x => x.uri).filter(song) } : { context_uri: uri }; };
/** Plays a song and lines up the ones after it, or plays a whole album or playlist. */
export async function play(items, at = 0) {
  if (here.ask) { // signed in before Halftone could play by itself: one approval in the browser, then it can
    here.why = 'Approve Halftone once in your browser. Then music plays right here, without the Spotify app.'; emit('player');
    await (asking ??= connect().catch(e => { here.why = `Without that approval, music plays through the Spotify app. (${e.message || e})`; emit('player'); }).finally(() => { here.ask = false; asking = null; }));
  }
  here.player?.activateElement();
  const body = playBody(items, at), id = await device(), start = () => api('/me/player/play?device_id=' + id, 'PUT', body);
  try {
    try { await start(); }
    catch (e) { if (e.status !== 404) throw e; await api('/me/player', 'PUT', { device_ids: [id] }); await new Promise(r => setTimeout(r, 1000)); await start(); } // Spotify was asleep: wake it, then try once more
  } catch (e) {
    if (e.status !== 403 || !/premium/i.test(e.reason + e.message)) throw e;
    await invoke('open', { url: items[at].uri });
    throw new Error('Spotify only lets Premium accounts start songs from another app. It is open in Spotify now: press play there.');
  }
}
/** Spotify's own volume, 0 to 1, on whichever device is playing; null when it does not say. */
export const level = async () => { const d = (await api('/me/player'))?.device; return d?.volume_percent == null || d.supports_volume === false ? null : d.volume_percent / 100; };
export const setLevel = v => api('/me/player/volume?volume_percent=' + Math.round(v * 100), 'PUT');
export const queue = async it => api('/me/player/queue?' + new URLSearchParams({ uri: it.uri, device_id: await device() }), 'POST');
/** The Spotify track playing right now — the built-in player's, else the account's current playback. Null when none. */
export async function playingTrack() {
  const s = await here.player?.getCurrentState?.().catch(() => null);
  if (s?.track_window?.current_track?.id) return s.track_window.current_track;
  return (await api('/me/player/currently-playing'))?.item || null;
}
/** Whether a track id is in the user's Liked Songs. */
export const isSaved = async id => (await api('/me/tracks/contains?ids=' + id))?.[0] ?? false;
/** Add a track id to Liked Songs, or remove it. */
export const setSaved = (id, on) => api('/me/tracks?ids=' + id, on ? 'PUT' : 'DELETE');
export async function save() {
  const t = await playingTrack();
  if (!t) throw new Error('Nothing is playing on Spotify.');
  await setSaved(t.id, true);
  return t.name;
}
