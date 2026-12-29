// Updates: looked for at start and every six hours, installed when Halftone closes.
import { invoke } from './core.js';

const $ = id => document.getElementById(id), auto = () => localStorage.update !== '0';
let ready = '', busy = false, mine = '';
const say = (text, bad) => { $('up-say').textContent = text; $('up-say').classList.toggle('bad', !!bad); };
function paint() {
  $('up-go').textContent = ready ? 'Restart now' : 'Check now'; $('gear').classList.toggle('news', !!ready); $('gear').title = ready ? `Settings. Halftone ${ready} is ready` : 'Settings';
  say(ready ? `Halftone ${ready} is ready. It installs when you close Halftone.` : `This is Halftone ${mine}.`);
}
async function look(asked) {
  if (busy || ready) return;
  busy = true; $('up-go').disabled = true; if (asked) say('Looking on GitHub…');
  try { ready = await invoke('update_find') || ''; paint(); if (asked && !ready) say(`Halftone ${mine} is the latest version.`); }
  catch (e) { if (asked) say(e.message || String(e), true); } // on its own it stays quiet and tries again later
  busy = false; $('up-go').disabled = false;
}
$('up-go').onclick = async () => { if (!ready) return look(true); say('Restarting…'); try { await invoke('update_now'); } catch (e) { ready = ''; paint(); say(e.message || String(e), true); } };
$('up-on').checked = auto(); $('up-on').onchange = e => { localStorage.update = e.target.checked ? '1' : '0'; if (auto()) look(); };
Promise.resolve(invoke('plugin:app|version')).catch(() => '').then(v => { mine = v || ''; paint(); });
setTimeout(() => auto() && look(), 8000); setInterval(() => auto() && look(), 6 * 3600e3); // after the start screen, out of the way
