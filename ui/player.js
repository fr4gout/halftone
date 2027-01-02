// Spotify's own web player, so Halftone makes the sound itself and the Spotify app can stay closed. Premium only.
import { on, emit, invoke, hands } from './core.js';
import { spotify, here, token } from './spotify.js';

let player = null, begun = false;
/** Tells the rest of Halftone exactly where this player is. s is null when the music is on another device. */
function report(s) {
  const t = s?.track_window?.current_track, had = here.song; here.song = t?.name || '';
  hands.seek = t ? sec => player?.seek(Math.round(sec * 1000)) : null;
  hands.prev = t ? () => player?.previousTrack() : null; // Spotify's own player, not Windows' media key, which often ignores "previous"
  hands.next = t && !s.track_window.next_tracks?.length && !/^spotify:(album|playlist|artist)/.test(s.context?.uri || '') ? () => emit('dry') : null;
  if (t || had) invoke('own', { title: here.song, pos: (s?.position || 0) / 1000, dur: (s?.duration || 0) / 1000, playing: !!s && !s.paused }).catch(() => {});
}
setInterval(() => { if (here.ready) player?.getCurrentState().then(report).catch(() => {}); }, 1000);
function begin() {
  begun = true; here.start = null; let done; here.id = new Promise(r => { done = r; }); setTimeout(() => { if (spotify.user && !here.ready && !here.why) fail('Spotify’s built-in player did not answer, so the Spotify app will be used.'); }, 12000);
  here.why = '';
  const fail = why => { begun = false; here.why = why; here.ready = false; here.id = Promise.resolve(''); done(''); emit('player'); };
  globalThis.onSpotifyWebPlaybackSDKReady = () => {
    player = here.player = new globalThis.Spotify.Player({ name: 'Halftone', volume: here.volume, enableMediaSession: true, getOAuthToken: cb => token().then(cb, e => fail(e.message)) });
    player.addListener('ready', e => { here.ready = true; here.id = Promise.resolve(e.device_id); done(e.device_id); here.why = ''; emit('player'); });
    player.addListener('not_ready', () => { here.ready = false; here.id = Promise.resolve(''); });
    player.addListener('player_state_changed', report);
    player.addListener('initialization_error', e => fail(`Halftone can’t play Spotify by itself on this PC, so the Spotify app will be used. (${e.message})`));
    player.addListener('authentication_error', e => fail(`Spotify refused the built-in player. Disconnect and connect Spotify again in settings. (${e.message})`));
    player.addListener('account_error', () => fail('The built-in player needs Spotify Premium, so the Spotify app will be used.'));
    player.addListener('playback_error', e => { here.why = `Spotify could not play that here. (${e.message})`; emit('player'); });
    player.connect();
  };
  if (globalThis.Spotify?.Player) return globalThis.onSpotifyWebPlaybackSDKReady();
  document.head.append(Object.assign(document.createElement('script'), { src: 'https://sdk.scdn.co/spotify-player.js', onerror: () => fail('Spotify’s player could not be loaded, so the Spotify app will be used.') }));
}
on('spotify', () => {
  if (!spotify.user) { player?.disconnect(); player = here.player = here.start = null; begun = false; report(null); here.ready = here.ask = false; here.id = Promise.resolve(''); return; }
  if (player || begun) return;
  if (spotify.scope && !spotify.scope.includes('streaming')) { here.ask = true; return; }
  if (spotify.user.product && spotify.user.product !== 'premium') { here.why = 'The built-in player needs Spotify Premium, so the Spotify app will be used.'; return emit('player'); }
  here.start = begin; // it brings a browser's whole copy protection along, so it waits for the first song you play from here
});
