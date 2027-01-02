// What the Discord status says, and when to send it.
import { now, lyrics, on, emit, clock, lyricTime, activeLine, appName, cleanTrack, artUrl, invoke } from './core.js';

export const discord = {
  get id() { return localStorage.discordApp || ''; }, set id(v) { localStorage.discordApp = v; },
  get on() { return !!this.id && localStorage.discordOff !== '1'; }, set on(v) { localStorage.discordOff = v ? '' : '1'; },
  get lyrics() { return localStorage.discordWords !== '0'; }, set lyrics(v) { localStorage.discordWords = v ? '1' : '0'; },
  error: '', live: '', // live: the song Discord last accepted
};
// Discord wants 2 to 128 characters in every text field.
const fit = s => { const c = [...(s || '')]; return c.length > 128 ? c.slice(0, 127).join('') + '…' : c.join('').padEnd(2, '\u2800'); };

/** The card. Discord heads it "Listening to Halftone" from the application's name; under that: title, artist and player, then the line being sung (or the album), with cover, progress and links. */
export function card({ title, artist, from, album, words, art, start, dur }) {
  const q = encodeURIComponent(`${artist} ${title}`), youtube = 'https://music.youtube.com/search?q=' + q, spotify = 'https://open.spotify.com/search/' + q;
  const third = words ? '♪ ' + words : album, short = u => u.length <= 512;
  return {
    type: 2, status_display_type: 2, // "Listening to <title>" in the member list
    details: fit(title), ...((artist || from) && { state: fit([artist, from && `on ${from}`].filter(Boolean).join(' · ')) }), ...(short(youtube) && { details_url: youtube }),
    ...((art || third) && { assets: { ...(art && { large_image: art }), ...(third && { large_text: fit(third) }), small_image: 'halftone', small_text: 'Halftone' } }), // the icon uploaded to the application under that name
    ...(dur > 0 && { timestamps: { start: Math.round(start), end: Math.round(start + dur * 1000) } }),
    ...(short(spotify) && { buttons: [{ label: 'Open in Spotify', url: spotify }, { label: 'Open in YouTube Music', url: youtube }] }),
  };
}

let sent = '', sentStart = 0, next = 0, busy = false, art = '', shown = false;
on('track', () => { art = ''; if (discord.on && now.title) { const t = now.title; artUrl().then(u => { if (t === now.title) art = u || ''; }).catch(() => {}); } });

export async function update() {
  if (busy || Date.now() < next || !discord.id) return;
  let activity = null, sign = 'off', start = 0;
  if (discord.on && now.title && now.playing) {
    const t = lyricTime(), l = discord.lyrics && lyrics.synced && lyrics.lines[activeLine(lyrics.lines, t)], words = l && t < l.end + 2 ? l.text : '';
    const c = cleanTrack(now.title, now.artist, now.app); start = Date.now() - clock() * 1000;
    activity = card({ ...c, from: appName(now.app), album: now.album, words, art, start, dur: now.dur }); sign = [c.title, c.artist, now.album, words, art, now.dur | 0].join('\n');
  }
  if (sign === sent && Math.abs(start - sentStart) < 2000) return;
  if (!activity && !shown) { sent = sign; return; }
  busy = true;
  try { await invoke('presence', { id: discord.id, activity }); sent = sign; sentStart = start; shown = !!activity; discord.live = activity ? activity.details : ''; discord.error = ''; next = Date.now() + 4200; } // Discord drops updates sent faster than about 5 in 20s
  catch (e) { discord.error = String(e.message || e); next = Date.now() + 15000; } // Discord closed: look again soon
  busy = false; emit('discord');
}
export const refresh = () => { sent = ''; next = 0; if (discord.on && !art && now.title) artUrl().then(u => { art = u || ''; }).catch(() => {}); return update(); };
on('now', update);
