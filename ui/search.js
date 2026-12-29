// The search bar and the list that drops from it.
import { now } from './core.js';
import * as sp from './spotify.js';
import { catalogue, suggested, play, queue, target } from './suggest.js';
import { thumb, reveal } from './thumb.js';
import { icon, tap } from './deck.js';

const $ = id => document.getElementById(id), bar = $('search'), input = $('ask'), list = $('answers'), hint = $('hint'), drop = $('drop');
const mmss = s => `${s / 60 | 0}:${String(s % 60 | 0).padStart(2, '0')}`;
let rows = [], whole = false, at = -1, run = 0, timer, finding = false, early = null; // early: Enter was pressed before the results came

export const searching = () => bar.classList.contains('on');
export function openSearch() { input.focus(); input.select(); }
function shut() { clearTimeout(timer); run++; finding = false; bar.classList.remove('on', 'busy'); input.setAttribute('aria-expanded', false); input.blur(); }

const recent = {
  get all() { try { return JSON.parse(localStorage.recent || '[]'); } catch { return []; } },
  add(q) { localStorage.recent = JSON.stringify([q, ...this.all.filter(x => x.toLowerCase() !== q.toLowerCase())].slice(0, 5)); },
};
const say = (text, bad) => { hint.textContent = text; hint.classList.toggle('bad', !!bad); };
const guard = async (busy, work) => {
  const mine = ++run, live = () => mine === run; say(busy); bar.classList.add('busy');
  try { await work(live); } catch (e) { if (live()) say(e.message || String(e), true); }
  if (live()) bar.classList.remove('busy');
};
const el = (tag, cls, text) => Object.assign(document.createElement(tag), { className: cls || '', textContent: text || '' });

/** groups: [[heading, rows], ...] */
function render(groups, pick = 0) {
  rows = []; whole = false; list.replaceChildren();
  for (const [name, items] of groups) {
    if (!items.length) continue;
    if (name) { const h = el('li', 'head', name); h.role = 'presentation'; list.append(h); }
    for (const r of items) {
      const i = rows.length, li = el('li', r.act ? 'plain' : ''); li.id = 'a' + i; li.role = 'option'; li.style.setProperty('--i', Math.min(i, 9));
      if (!r.act || r.icon) { const pic = el(r.icon ? 'i' : 'canvas'); r.icon ? icon(pic, r.icon) : (thumb(pic, r.art, 20, 40), reveal(li, pic)); li.append(pic); }
      const words = el('div'); words.append(el('b', '', r.title), el('span', '', r.artist)); li.append(words, el('time', '', r.dur ? mmss(r.dur) : ''));
      if (!r.act && sp.spotify.user && !/:playlist:/.test(r.uri)) { const b = el('button'); b.title = 'Add to queue'; b.tabIndex = -1; b.setAttribute('aria-label', `Add ${r.title} to queue`); icon(b, 'plus'); b.onclick = e => { e.stopPropagation(); add(r); }; li.append(b); }
      li.onclick = () => { finding = false; at = i; choose(); }; li.onpointermove = () => { if (at !== i) { at = i; mark(); } };
      rows.push(r); list.append(li);
    }
  }
  at = rows.length ? pick : -1; mark();
}
function mark() {
  const all = list.querySelectorAll('[role=option]'); all.forEach((li, i) => li.setAttribute('aria-selected', i === at));
  input.setAttribute('aria-activedescendant', at < 0 ? '' : 'a' + at); all[at]?.scrollIntoView({ block: 'nearest' });
}

const tip = () => sp.spotify.user ? 'Enter plays. Shift+Enter adds to the queue.' : `Enter opens it in ${target() === 'spotify' ? 'Spotify' : 'YouTube Music'}. Connect Spotify in settings to play from here.`;
function home() {
  clearTimeout(timer); run++; finding = false; bar.classList.remove('busy', 'typed');
  const mine = sp.spotify.user ? [
    { title: 'Liked songs', icon: 'heart', act: () => load('Loading liked songs…', 'liked songs', sp.liked) },
    { title: 'My playlists', icon: 'list', act: () => load('Loading playlists…', 'playlists', sp.playlists) },
    ...(now.title ? [{ title: 'Save this song', icon: 'plus', act: () => guard('Saving…', async () => say(`Saved ${await sp.save()}.`)) }] : []),
  ] : [];
  render([['recent', recent.all.map(q => ({ title: q, icon: 'search', act: () => { input.value = q; find(q); } }))], ['your library', mine], [suggested.label, suggested.songs]], -1);
  say(rows.length ? tip() : 'Type a song, artist or album.');
}
const load = (busy, name, get) => guard(busy, async live => { const items = await get(); if (!live()) return; render([[name, items]]); whole = true; say(items.length ? tip() : 'Nothing here yet.'); });

function find(q) {
  clearTimeout(timer); run++;
  if (!q) return home();
  bar.classList.add('typed'); finding = true; early = null;
  timer = setTimeout(() => guard('Searching…', async live => {
    const items = await (sp.spotify.user ? sp.search(q) : catalogue(q)).finally(() => { if (live()) finding = false; }); if (!live()) return;
    render([['', items]]); say(items.length ? tip() : `Nothing found for “${q}”. Check the spelling, or try the artist’s name.`);
    if (early && items.length) choose(early.shift);
  }), 260);
}
const add = r => guard('Adding…', async () => { await queue(r); say(`Added ${r.title} to the queue.`); });
function choose(shift) {
  if (finding) { early = { shift }; return say('Searching…'); }
  const r = rows[at]; if (!r) return;
  clearTimeout(timer); run++; // a search still on its way must not replace what this opens
  if (r.act) return r.act();
  if (input.value.trim()) recent.add(input.value.trim());
  if (shift && sp.spotify.user) return add(r);
  const list = whole ? rows : undefined;
  guard(`Starting ${r.title}…`, async live => { await play(r, list); if (live()) { input.value = ''; shut(); } });
}

input.addEventListener('focus', () => { if (searching()) return; bar.classList.add('on'); input.setAttribute('aria-expanded', true); const q = input.value.trim(); q ? find(q) : home(); });
input.addEventListener('input', () => { tap(); find(input.value.trim()); });
$('clear').onclick = () => { input.value = ''; input.focus(); home(); };
bar.addEventListener('keydown', e => {
  e.stopPropagation();
  const move = { ArrowDown: 1, ArrowUp: -1 }[e.key];
  if (move && rows.length) { e.preventDefault(); at = at < 0 ? (move > 0 ? 0 : rows.length - 1) : (at + move + rows.length) % rows.length; mark(); }
  if (e.key === 'Enter' && !e.isComposing && e.target === input) { e.preventDefault(); choose(e.shiftKey); }
  if (e.key === 'Escape') { e.preventDefault(); shut(); }
});
drop.addEventListener('pointerdown', e => e.preventDefault()); // keep the caret in the bar
addEventListener('pointerdown', e => { if (searching() && !bar.contains(e.target)) shut(); });
bar.addEventListener('focusout', e => { if (searching() && e.relatedTarget && !bar.contains(e.relatedTarget)) shut(); });
