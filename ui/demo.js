// Stand-in for the Rust side when ui/ is opened in a normal browser: a fake song to design against.
const songs = [
  ['Paper Lanterns', 'Halftone Demo', 72, 'face', ['The city hums in amber light', 'I count the windows one by one', 'And every room is someone waiting', 'For a song that has begun', null, null,
    'Hold the signal, let it carry', 'Past the towers, past the rain', 'If you lose me in the static', 'I will find you in the frame', null, 'Dot by dot the picture gathers', 'Line by line you say my name']],
  ['Low Tide', 'Halftone Demo', 60, 'moon', ['Silver water, slow and wide', 'Leave your shoes beside the tide', 'Nothing here is asking for you', 'বাংলা গানের আলো জ্বলে', '밤하늘에 별이 떠 있어', 'Stay until the morning does']],
  // No artwork and no lyrics, to exercise the fallbacks.
  ['Unlisted Night Signal', 'Halftone Demo', 60], ['Qxv', 'Halftone Demo', 60], ['Songs For Empty Stations', 'Halftone Demo', 60],
];
let i = +(new URLSearchParams(location.search).get('song') || 0), pos = +(new URLSearchParams(location.search).get('t') || 0), playing = true, last = performance.now(), v = 1;
const step = 4;
export const seed = 'Coldplay';
let loudness = .7, shuffle = false, repeat = 0, secret = '';
const stamp = s => `[${String(s / 60 | 0).padStart(2, '0')}:${(s % 60).toFixed(2).padStart(5, '0')}]`;
export const lyrics = () => songs[i][4] && ({ duration: songs[i][2], syncedLyrics: songs[i][4].map((l, n) => stamp(3 + n * step) + (l || '')).join('\n') });

function paint(kind) {
  const c = document.createElement('canvas'); c.width = c.height = 300;
  const g = c.getContext('2d');
  const blob = (x, y, rx, ry, color, a = 1) => {
    g.save(); g.translate(x, y); g.scale(rx, ry); const r = g.createRadialGradient(0, 0, 0, 0, 0, 1);
    r.addColorStop(0, color); r.addColorStop(1, 'transparent'); g.globalAlpha = a; g.fillStyle = r; g.fillRect(-1, -1, 2, 2); g.restore();
  };
  g.fillStyle = '#04090a'; g.fillRect(0, 0, 300, 300);
  if (kind === 'face') {
    blob(90, 110, 130, 150, '#2f5c62'); blob(225, 95, 110, 120, '#8a9a94', .8);
    blob(155, 160, 78, 108, '#d79a62'); blob(180, 150, 46, 70, '#ffd9a8', .8);
    blob(130, 135, 24, 11, '#050403'); blob(188, 135, 24, 11, '#050403'); blob(160, 170, 11, 24, '#6b3a1e', .7);
    blob(160, 208, 32, 10, '#4a1d14'); blob(150, 40, 100, 46, '#080606');
  } else { blob(150, 120, 95, 95, '#e8eef5'); blob(125, 105, 30, 26, '#6d8299', .8); blob(180, 145, 24, 20, '#6d8299', .7); for (let y = 215; y < 300; y += 14) blob(150, y, 60 + (y * 37) % 90, 6, '#5c86b8'); }
  return c;
}
export function invoke(cmd, a = {}) {
  if (cmd === 'cover') return Promise.resolve(songs[i][3] ? paint(songs[i][3]) : null);
  if (cmd === 'sign_in') return Promise.resolve('code=demo&state=' + new URL(a.url).searchParams.get('state'));
  if (cmd === 'token') { if (a.value !== undefined) secret = a.value; return Promise.resolve(secret || null); }
  if (cmd === 'window' && a.action !== 'minimize') { // the browser's own full screen stands in for the window's
    const on = a.action === 'focus-on' || (a.action === 'fullscreen' && !document.fullscreenElement);
    (on ? document.documentElement.requestFullscreen() : document.fullscreenElement ? document.exitFullscreen() : Promise.resolve()).catch(() => {});
  }
  if (cmd === 'volume') { if (a.set != null) loudness = a.set; return Promise.resolve(loudness); }
  if (cmd !== 'control') { (window.__calls ??= []).push([cmd, a]); return Promise.resolve(window.__answer?.[cmd] ?? null); }
  if (a.action === 'shuffle') shuffle = !!a.pos;
  if (a.action === 'repeat') repeat = a.pos;
  if (a.action === 'toggle') playing = !playing;
  if (a.action === 'seek') pos = a.pos;
  if (a.action === 'next' || a.action === 'prev') { i = (i + 1) % songs.length; pos = 0; v++; }
  return Promise.resolve(true);
}
export function run(receive, spectrum) {
  const tick = () => {
    const t = performance.now(); if (playing) pos += (t - last) / 1000; last = t;
    const [title, artist, dur] = songs[i];
    if (pos > dur) invoke('control', { action: 'next' });
    receive({ app: 'Spotify.exe', title, artist, album: 'Demo', playing, pos, dur, seekable: true, shuffle, repeat, cover: v });
  };
  tick(); setInterval(tick, 250);
  setInterval(() => {
    const t = pos + (performance.now() - last) / 1000, beat = Math.exp(-(t * 2 % 1) * 5), swell = .62 + .24 * Math.sin(t * .9) * Math.sin(t * .37 + 1) + .14 * Math.sin(t * 2.6);
    spectrum(Array.from({ length: 48 }, (_, b) => playing ? Math.min(1, Math.max(0, swell - b * .009 + .22 * Math.sin(t * 5 + b * .8) * Math.sin(t * 2.3 + b * .31) + (b < 9 ? beat * .4 - .2 : 0))) : 0));
  }, 33);
}
