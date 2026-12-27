'use strict';
/* Mycel — an artist site's single-page front end. No build step, no dependencies. */

const $ = (s, el = document) => el.querySelector(s);
const S = { site: null, pl: null, edit: false };

/* Typesetting for displayed text: ’ for apostrophes, “ ” for quotes, spaced – for dashes. Inputs keep what was typed. */
const tp = v => typeof v !== 'string' ? v : v
  .replace(/(\d)"/g, '$1″').replace(/(\d)'(?!\w)/g, '$1′').replace(/(\w)'(\w)/g, '$1’$2').replace(/(^|[\s(\[„])'/g, '$1‘').replace(/'/g, '’')
  .replace(/(^|[\s(\[])"/g, '$1“').replace(/"/g, '”')
  .replace(/ (?:-|—) /g, ' – ');
/* h() makes elements from text, never markup: innerHTML, outerHTML and srcdoc are left out (a drawing goes through
   drawn()), and a link (href, src, action) with a scheme other than https, http, mailto, blob or data:image is dropped */
const NO_HTML = new Set(['innerHTML', 'outerHTML', 'srcdoc']), LINKY = new Set(['href', 'src', 'action', 'formAction', 'xlink:href']);
const okLink = v => !/^\s*[a-z][a-z0-9+.-]*:/i.test(String(v)) || /^\s*(https?:|mailto:|blob:|data:image\/)/i.test(String(v));
function h(tag, a, ...kids) {
  const [t, ...cls] = tag.split('.');
  const el = document.createElement(t || 'div');
  if (cls.length) el.className = cls.join(' ');
  if (a != null && (typeof a !== 'object' || a instanceof Node || Array.isArray(a))) { kids.unshift(a); a = null; }
  for (const k in a || {}) {
    const v = a[k];
    if (v == null || v === false || NO_HTML.has(k) || (LINKY.has(k) && !okLink(v))) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k in el && !k.startsWith('data-')) { try { el[k] = v; } catch { el.setAttribute(k, v); } }
    else el.setAttribute(k, v);
  }
  el.append(...kids.flat(9).filter(x => x != null && x !== false && x !== '').map(x => typeof x === 'string' ? tp(x) : x));
  // an icon before or after a label gets the right side of spacing (text nodes are invisible to CSS selectors)
  const f = el.firstChild, l = el.lastChild;
  if (el.childNodes.length > 1) { if (f?.classList?.contains('i')) f.classList.add('lead'); if (l?.classList?.contains('i')) l.classList.add('trail'); }
  return el;
}

/* a drawing: an element made by h() with the page's own SVG inside (never text that came from the server or a visitor) */
function drawn(tag, a, svg) { const el = h(tag, a); el.innerHTML = svg; return el; }

/* an element's new contents, with everything h() takes: lists, texts, and false for nothing */
const setKids = (el, ...kids) => { el.replaceChildren(...h('div', ...kids).childNodes); return el; };

/* the Look editor's preview (/?look=… in its frame) asks as a visitor would: it shows the page a visitor gets, reads only what a
   visitor's page reads (and is kept like one), and counts no plays */
const PREVIEW = window.top !== window && new URLSearchParams(location.search).has('look');
async function api(path, body, method) {
  const opt = body !== undefined || method
    ? { method: method || 'POST', headers: { 'Content-Type': 'application/json', 'X-Site': '1' }, body: body !== undefined ? JSON.stringify(body) : undefined }
    : PREVIEW ? { headers: { 'X-Preview': '1' } } : undefined;
  const r = await fetch('/api/' + path, opt);
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || 'Something went wrong.');
  return d;
}

const store = {
  /* signing out: the order links, promo unlocks, an open payment and the address typed here go too */
  forget() { for (const k of ['owned', 'me', 'grants', 'cartPay']) try { localStorage.removeItem('site.' + k); } catch {} },
  get(k, d) { try { return JSON.parse(localStorage.getItem('site.' + k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('site.' + k, JSON.stringify(v)); } catch {} },
  /* once: keys saved under an older prefix (the artist's name, lower case) move to site.* */
  carry(name) { try {
    const old = String(name || '').toLowerCase().replace(/[^a-z0-9]/g, '') + '.';
    if (old === '.' || localStorage.getItem('site.carried')) return;
    for (const k of Object.keys(localStorage)) if (k.startsWith(old) && localStorage.getItem('site.' + k.slice(old.length)) === null) localStorage.setItem('site.' + k.slice(old.length), localStorage.getItem(k));
    localStorage.setItem('site.carried', '1');
  } catch {} },
};
/* the artist's name, and whether a module is switched on (Admin → Set-up → Features) */
const ART = () => S.site?.settings.artist || '';
const modOn = m => S.site?.settings['mod_' + m] !== 'off';
const escRx = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const namesOf = st => [st.artist, ...String(st.aliases || '').split(',')].map(x => x.trim()).filter(Boolean);

let toastT;
/* Copy something and say so twice: in a toast that names what was copied, and on the button itself, which reads
   “Copied” for two seconds. A user test showed that the toast alone can be missed. */
const copyText = (text, what, btn) => navigator.clipboard.writeText(text).then(() => {
  toast(what + ' copied');
  if (!btn || btn.dataset.copied) return;
  const was = [...btn.childNodes]; btn.dataset.copied = '1'; btn.style.minWidth = btn.offsetWidth + 'px';
  btn.replaceChildren(I('check'), btn.classList.contains('ic') ? '' : 'Copied');   // an icon button has room for the tick only
  setTimeout(() => { btn.replaceChildren(...was); delete btn.dataset.copied; btn.style.minWidth = ''; }, 2000);
}, () => toast('Copying didn’t work in this browser. Select the text and copy it by hand.'));
function toast(msg, act) {   // act: { label, run } adds one button, e.g. Undo
  const t = $('#toast'), hide = () => t.classList.remove('on', 'act');   // .act makes it tappable; a hidden toast must not be
  let done = false;
  t.replaceChildren(h('span.toast-t', msg), act ? h('button', { type: 'button', onclick: () => { if (done) return; done = true; hide(); act.run(); } }, act.label) : '');
  t.classList.toggle('act', !!act); t.classList.add('on');
  clearTimeout(toastT); toastT = setTimeout(hide, act ? 5000 : Math.min(5000, 2200 + Math.max(0, String(msg).length - 30) * 35));   // long ones stay longer
}

/* Dates people type are kept in one form: 2025, 2025-12 or 2025-12-01, so they look the same everywhere and sort rightly.
   readDate: { iso } if it is clear ('' for nothing), { either: [a, b, …] } if it could be several days, {} if it can't be read.
   Dots mean day first (01.12.2025, as in German); 01/12/2025 could be either, so it is never guessed.
   A year of two digits is taken in a whole date: up to five years from now it is 20xx, otherwise 19xx. */
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const noMarks = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
let monthWords = null;
function monthOf(word) {   // in English, German, the browser's languages and a few more, whole or short
  if (!monthWords) {
    monthWords = { sept: 9, maerz: 3 };
    for (const lang of ['en', 'de', ...(navigator.languages || []), 'fr', 'es', 'it', 'nl', 'pt']) for (const month of ['long', 'short']) try {
      const f = new Intl.DateTimeFormat(lang, { month, timeZone: 'UTC' });
      for (let m = 0; m < 12; m++) { const w = noMarks(f.format(Date.UTC(2024, m, 15))).replace(/\.$/, ''); if (/^[a-z]{3,}$/.test(w)) monthWords[w] ??= m + 1; }
    } catch {}
  }
  return monthWords[word];
}
function readDate(text) {
  const s = String(text ?? '').trim().replace(/[T ]\d\d:\d\d.*$/, '').replace(/^((?:19|20)\d\d)(\d\d)(\d\d)$/, '$1-$2-$3');
  if (!s) return { iso: '' };
  const parts = noMarks(s).replace(/(\d)(st|nd|rd|th)\b/g, '$1').split(/[\s.,/–-]+/).filter(x => x && !['of', 'the', 'de'].includes(x));
  const nums = parts.filter(x => /^\d+$/.test(x)), words = parts.filter(x => !/^\d+$/.test(x));
  const years = nums.filter(x => x.length === 4), [a, b, more] = nums.filter(x => x.length < 3).map(Number), n = nums.length - 1;
  if (!years.length && parts.length === 3 && /\d\d$/.test(s) && /^\d\d$/.test(parts[2])) {   // 01.12.26, 1 Dec 26; with dashes the year can also be in front
    const full = yy => { const y = 2000 + +yy; return y > new Date().getFullYear() + 5 ? y - 100 : y; };
    const r = readDate(s.replace(/\d\d$/, full(parts[2])));
    if (!/^\d\d-\d{1,2}-\d\d$/.test(s)) return r;
    const all = [...new Set([r.iso, ...(r.either || []), readDate(`${full(parts[0])}-${parts[1]}-${parts[2]}`).iso].filter(Boolean))];
    return all.length > 1 ? { either: all } : all.length ? { iso: all[0] } : {};
  }
  if (years.length !== 1 || more != null || words.length > 1 || nums.some(x => x.length === 3 || x.length > 4)) return {};
  const y = +years[0], two = x => String(x).padStart(2, '0');
  if (y < 1900 || y > 2100) return {};
  const make = (m, d) => m >= 1 && m <= 12 && (d == null || (d >= 1 && d <= new Date(Date.UTC(y, m, 0)).getUTCDate())) ? [y, two(m), ...(d == null ? [] : [two(d)])].join('-') : null;
  const is = iso => iso ? { iso } : {};
  if (words.length) return n > 1 ? {} : is(make(monthOf(words[0]), a));
  if (!n) return { iso: String(y) };
  if (n === 1) return is(make(a));
  if (nums[0] === years[0]) return is(make(a, b));
  if (nums[2] !== years[0]) return {};
  const day = make(b, a), month = make(a, b);
  if (/^\d+\.\s*\d+\.\s*\d+$/.test(s)) return is(day);
  return day && month && day !== month ? { either: [day, month] } : is(day || month);
}
const ISO_DAY = /^(\d{4})(?:-(\d\d))?(?:-(\d\d))?$/;
const dateWords = d => { const m = ISO_DAY.exec(d || ''); return m ? [m[3] && +m[3], m[2] && MONTHS[m[2] - 1], m[1]].filter(Boolean).join(' ') : d || ''; };   // 1 December 2025: the same for everyone
const fmtDate = d => { const m = ISO_DAY.exec(String(d || '').replace(/T.*$/, '')) || ISO_DAY.exec(readDate(d).iso || ''); return m ? [m[3], m[2], m[1]].filter(Boolean).join('.') : (d || ''); };   // older dates may still be as they were typed
/* a field for such a date: what was understood is written into it, and only that goes to save(). Returns the line that
   asks which day is meant, or says that it can't be read; it belongs below the field, outside its label. */
const DATE_PH = '2025 or 1 December 2025';
function dateField(inp, value, save, bad) {
  const note = h('div.date-note', { hidden: true, role: 'status' });
  inp.value = dateWords(readDate(value).iso ?? value);
  note.check = () => {
    const r = readDate(inp.value), ok = r.iso != null;
    note.hidden = ok; bad?.(ok ? null : inp.value);
    if (ok) { inp.removeAttribute('aria-invalid'); inp.value = dateWords(r.iso); return save(r.iso); }
    inp.setAttribute('aria-invalid', 'true');
    note.replaceChildren(...(r.either ? [h('span', 'Which day do you mean?'), ...r.either.map(d => h('button.btn.sm', { type: 'button', onclick: () => { inp.value = dateWords(d); note.check(); inp.focus(); } }, dateWords(d)))]
      : [h('span', 'This can’t be read as a date, so it is not saved. Write it as ', h('b', 'YYYY'), ', ', h('b', 'DD.MM.YYYY'), ' or ', h('b', 'MM/DD/YYYY'), ' (two digits for the year are fine too), or leave it empty.')]));
  };
  inp.onchange = note.check;
  return note;
}
const fmtSize = b => b > 1e9 ? (b / 1e9).toFixed(2) + ' GB' : (b / 1e6).toFixed(1) + ' MB';
/* share-link expiry: a date in your own time zone ↔ the end of that day as a timestamp */
const endOfDay = d => d ? new Date(d + 'T23:59:59').getTime() / 1000 : null;
const dayOf = t => { const d = new Date(t * 1000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const stamp = t => new Date(t * 1000).toISOString().slice(0, 16).replace('T', ' ');
const nn = n => `${n} track${n === 1 ? '' : 's'}`;
const cover = (name, small) => name ? `/media/c/${name}${small ? '_s' : ''}.jpg` : null;

/* Theme: light or dark, remembered per browser; defaults to the system setting. */
const theme = () => document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
function setTheme(t) {
  document.documentElement.dataset.theme = t;
  store.set('theme', t);
  $('meta[name=theme-color]')?.setAttribute('content', getComputedStyle(document.documentElement).getPropertyValue('--bg').trim() || (t === 'light' ? '#e9e8e0' : '#121311'));   // the look's background (Admin → Look)
  document.querySelectorAll('.theme button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.t === t)));
  document.querySelectorAll('img[data-art]').forEach(im => { im.src = art(im.dataset.art); });
  drawWave();
}

/* Placeholder cover, seeded by title: monoliths under a moon (dark) or under a black sun (light). */
function art(seed) {
  let x = 7; for (const c of String(seed)) x = (x * 31 + c.charCodeAt(0)) >>> 0;
  const r = () => (x = (x * 1664525 + 1013904223) >>> 0) / 2 ** 32;
  const day = theme() === 'light';
  let s = '';
  for (let i = 0, n = 3 + Math.floor(r() * 4); i < n; i++) {
    const w = 24 + r() * 90, hh = 70 + r() * 250, g = day ? 150 + Math.floor(r() * 50) : 24 + Math.floor(r() * 42);
    s += `<rect x="${Math.floor(r() * (400 - w))}" y="${Math.floor(400 - hh)}" width="${Math.floor(w)}" height="${Math.ceil(hh)}" fill="rgb(${g},${g + 2},${g - 3})"/>`;
  }
  const orb = `<circle cx="${Math.floor(70 + r() * 260)}" cy="${Math.floor(60 + r() * 90)}" r="${Math.floor(14 + r() * 34)}" fill="${day ? '#252926' : '#dedbd1'}"/>`;
  return 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400"><rect width="400" height="400" fill="${day ? '#dcdbd2' : '#171816'}"/>${orb}${s}</svg>`);
}
/* a playlist row is a release, a mix or live set the artist uploaded (kind 'mix': one long file with a tracklist, listed
   under Mixes on the home page), or a playlist. A mix counts as a release wherever a track looks for its home. */
const isRel = p => p.kind === 'release' || p.kind === 'mix';
const KIND_AT = { playlist: 0, mix: 1, release: 2 };   // the order of the groups where tracks are put somewhere
const KIND_WORD = p => p.kind === 'playlist' ? 'playlist' : p.kind === 'mix' ? 'mix' : 'release';
const coverOf = (p, small) => cover(p.cover, small) || art(p.title || p.id);
/* A track's small picture: its own cover, else the cover of a release it is on, else of a playlist; with no cover
   anywhere, the drawn one. Needs t.appears. */
function trackCover(t) {
  const on = (t.appears || []).map(a => S.site.playlists.find(p => p.slug === a.slug)).filter(Boolean);
  const home = on.find(p => p.cover && isRel(p)) || on.find(p => p.cover) || on[0];
  return cover(t.cover, true) || coverOf(home || t, true);
}

const HOSTS = { spotify: 'Spotify', 'music.apple': 'Apple Music', bandcamp: 'Bandcamp', soundcloud: 'SoundCloud', youtu: 'YouTube', 'ra.co': 'RA', discogs: 'Discogs', beatport: 'Beatport', tidal: 'Tidal', deezer: 'Deezer', boomkat: 'Boomkat', hardwax: 'Hard Wax', instagram: 'Instagram', bandsintown: 'Bandsintown' };
function parseLinks(text) {
  return text.split('\n').map(l => l.trim()).filter(Boolean).map(l => {
    let [label, url] = l.includes('|') ? l.split('|').map(s => s.trim()) : ['', l];
    if (url && !/^(https?:|mailto:)/.test(url)) url = 'https://' + url;
    if (!label) { try { const host = new URL(url).hostname.replace(/^www\./, ''); label = Object.entries(HOSTS).find(([k]) => host.includes(k))?.[1] || host; } catch { label = url; } }
    return { label, url };
  }).filter(l => l.url);
}
const linksText = links => (links || []).map(l => `${l.label} | ${l.url}`).join('\n');
/* Vector icons. Symbols like ▶ and ↗ turn into colour emoji on iPhones, so every icon is drawn as SVG. */
const ICON = {
  shuffle: '<g transform="translate(0 1)"><path d="M3 7h3.5c2 0 3 1 4.2 2.8l1.6 2.4C13.5 14 14.5 15 16.5 15H21M3 15h3.5c1.2 0 2-.4 2.7-1.1M13.8 8.1C14.5 7.4 15.3 7 16.5 7H21M18.5 4.5 21 7l-2.5 2.5M18.5 12.5 21 15l-2.5 2.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></g>',
  onward: '<path d="M7.5 15.5c-2 0-3.5-1.6-3.5-3.5s1.5-3.5 3.5-3.5c3.5 0 5.5 7 9 7 2 0 3.5-1.6 3.5-3.5s-1.5-3.5-3.5-3.5c-3.5 0-5.5 7-9 7z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
  plus: '<path d="M12 5v14M5 12h14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  minus: '<path d="M5 12h14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  share: '<path d="M12 15V4M7.5 8.5 12 4l4.5 4.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M5 13v6a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3" fill="none" stroke="currentColor" stroke-width="2"/>',
  play: '<path d="M7.9 4.6v14.8L20.1 12z" fill="currentColor"/>',  // centroid at x=11.97: optically centred
  pause: '<path d="M6.5 5h3.6v14H6.5zM13.9 5h3.6v14h-3.6z" fill="currentColor"/>',
  prev: '<path d="M18.75 5.5v13L9.35 12zM5.25 5.5h2.2v13h-2.2z" fill="currentColor"/>',
  phone: '<rect x="7.25" y="3" width="9.5" height="18" rx="2.4" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M10.6 17.6h2.8" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>',
  next: '<path d="M5.25 5.5v13L14.65 12zM16.55 5.5h2.2v13h-2.2z" fill="currentColor"/>',
  out: '<path d="M7.5 16.5 16.5 7.5M9.5 7.5h7v7" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="square"/>',
  into: '<path d="M5.5 12h13M13 6.5l5.5 5.5-5.5 5.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="square"/>',   // to a page of this site (out: to another site)
  down: '<path d="M12 4.5v11M7 11l5 5 5-5M5.5 19.5h13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="square"/>',
  more: '<circle cx="6" cy="12" r="1.6" fill="currentColor"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/><circle cx="18" cy="12" r="1.6" fill="currentColor"/>',
  edit: '<path d="M5 19h3.5L18.5 9 15 5.5l-10 10z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>',
  cart: '<path d="M2.8 4.5h2.6l2.3 10.3h10.4l2-7.6H6.6" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/><circle cx="9.2" cy="18.9" r="1.55" fill="currentColor"/><circle cx="16.4" cy="18.9" r="1.55" fill="currentColor"/>',
  close: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11" fill="none" stroke="currentColor" stroke-width="1.7"/>',
  grip: '<path d="M5 8h14M5 12h14M5 16h14" fill="none" stroke="currentColor" stroke-width="1.6"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>',
  phone: '<rect x="7" y="3" width="10" height="18" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M11 17.5h2" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>',
  note: '<path d="M5 5.5h14v10h-8.5L6.5 19v-3.5H5z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M9 10.5h6" stroke="currentColor" stroke-width="1.6"/>',
};
const I = name => drawn('span.i', { 'aria-hidden': 'true' }, `<svg viewBox="0 0 24 24">${ICON[name]}</svg>`);
const linkBtns = links => (links || []).length ? h('div.links', links.map(l => h('a.btn', { href: l.url, target: '_blank', rel: 'noopener' }, l.label, I('out')))) : null;

/* ------------------------------------------------------------ player */

/* One player bar for everything. The player itself is static/player.js (the queue, the audio element, the bar's
   buttons, the waveform, keep playing and shuffle), which Mycel's own site uses too. Here is what only an artist's site
   has: embedded SoundCloud / Mixcloud / YouTube players that the bar remote-controls (P.E is the "engine" the sound
   comes from: the player's own audio element, P.native, or one of those), listening stats, notes and chapters. */
const P = mycelPlayer({
  el: { wave: $('#wave'), play: $('#pl-play'), prev: $('#pl-prev'), next: $('#pl-next'), go: $('#pl-go'), shuf: $('#pl-shuf'), cur: $('#pl-cur'), dur: $('#pl-dur') },
  icon: name => I(name), store, say: m => toast(m),
  src: t => streamUrl(t),
  before(t) { listenStart(t); stopExternal(); if (t.remote) { loadExternal(t); return false; } },
  show(t) {
    if (!PREVIEW) api('play/' + t.id, {}).catch(() => {});
    wavePeaks(t);
    tipCount();
    showBar(t, [t.artist || Q.ctx.artist, Q.ctx.title].filter(Boolean).join(' – '), Q.ctx.href, cover(t.cover, true) || coverOf(Q.ctx, true));
    chNow = -1;
    return { title: t.title, artist: t.artist || Q.ctx.artist || '', album: Q.ctx.title || '', art: cover(t.cover) || cover(Q.ctx.cover) };
  },
  state: () => syncRows(), marks: t => notesFor(t),
  ended() { if (L.cur) { L.cur.done = 1; listenFlush(); } },
  bag: skip => shuffled(skip),
  /* keep playing: the next release in the home page's order */
  async after(ctx) { const r = await radio(); if (!r.length) return null; const k = r.findIndex(p => p.slug === ctx?.slug), next = r[(k + 1) % r.length]; return { list: rTracks(next), say: `Keep playing: ${next.title}` }; },
  async release(ctx) { const p = (await radio()).find(x => x.slug === ctx?.slug); return p ? rTracks(p) : null; },
  modes() { document.querySelectorAll('.shuf-all').forEach(b => b.classList.toggle('on', PM.shuf)); },
});
const { A, Q, PM, IOS, native, cur, load, step, onEngine, syncModes, setShuffle, shuffleAll, drawWave } = P;

function playTrack(tracks, t, ctx) {
  if (cur() && cur().id === t.id) return P.E.paused ? P.E.play() : P.E.pause();
  if (t.status !== 'ready') return toast(t.status === 'error' ? 'This file could not be processed' : S.site?.admin ? 'Still processing…' : 'This track isn’t streamable here');
  Q.list = tracks.filter(x => x.status === 'ready'); Q.i = Q.list.indexOf(t); Q.ctx = ctx;
  if (PM.shuf && RADIO) { Q.list = [{ ...t, _ctx: ctx }]; Q.i = 0; shuffled([t.id]).then(bag => { if (cur()?.id === t.id) Q.list.push(...bag); }).catch(() => {}); }
  load(); radio().catch(() => {});
}
function playMedia(list, m) {
  if (cur() && cur().id === m.id) return P.E.paused ? P.E.play() : P.E.pause();
  Q.list = list; Q.i = list.indexOf(m); Q.ctx = { title: 'Mixes & Live', href: '/#mixes' };
  load();
}
function showBar(t, ctxLine, href, img) {
  const pl = $('#player'); pl.hidden = false;
  $('#pl-title').textContent = tp(t.title);
  const c = $('#pl-ctx'); c.textContent = ctxLine; c.href = href;
  $('#pl-cover').src = img;
  document.documentElement.style.setProperty('--player', pl.offsetHeight + 'px');
}
/* ---- external engines */
const script = (() => { const done = {}; return src => done[src] ||= new Promise((res, rej) => document.head.append(h('script', { src, onload: res, onerror: () => { delete done[src]; rej(new Error('Could not load the player')); } }))); })();
/* Bot check for public forms: Cloudflare Turnstile when a site key is set. Invisible; it only shows itself (class .on) for visitors it needs to ask. */
function humanCheck() {
  const key = S.site.settings.turnstile_site_key, box = h('div.ts');
  let tok = '', wid = null;
  if (key) script('https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit').then(() => {
    const go = () => box.isConnected ? (wid = turnstile.render(box, { sitekey: key, theme: theme(), size: box.clientWidth < 300 ? 'compact' : 'flexible', appearance: 'interaction-only',
      'before-interactive-callback': () => box.classList.add('on'),
      callback: t => { tok = t; }, 'expired-callback': () => { tok = ''; }, 'error-callback': () => { tok = ''; box.classList.add('on'); return true; } })) : requestAnimationFrame(go);
    go();
  }).catch(() => {});
  // the invisible check needs a moment after the page loads: a quick submit waits up to 8 s for it
  const token = async () => { for (let i = 0; key && !tok && i < 40; i++) await new Promise(r => setTimeout(r, 200)); return tok; };
  return { el: box, token, reset: () => { tok = ''; try { turnstile.reset(wid); } catch {} } };
}
const honeypot = () => h('input.hp', { type: 'text', tabIndex: -1, autocomplete: 'off', name: 'website', 'aria-hidden': 'true' });

/* Promo pool application — a modal; lands as "requested" in Admin → Promo pool */
function openApply(pre = {}) {
  const f = { name: h('input', { type: 'text', value: pre.name || '', autocomplete: 'name', required: true, placeholder: 'Name / alias' }),
    email: h('input', { type: 'email', value: pre.email || '', autocomplete: 'email', required: true, placeholder: 'you@example.com' }),
    role: select(['DJ', 'Radio / podcast', 'Press / writer', 'Label', 'Promoter / venue', 'Other']),
    links: h('textarea', { rows: 3, placeholder: 'Where can we hear or read you? RA, SoundCloud, Instagram, your show, your magazine…' }),
    note: h('textarea', { rows: 2, placeholder: 'Anything else (optional)' }) };
  const hp = honeypot(), hc = humanCheck(), msg = h('div.msg');
  const form = h('form', { onsubmit: async e => {
    e.preventDefault(); msg.className = 'msg'; msg.textContent = 'Sending…';
    try {
      await api('apply', { name: f.name.value, email: f.email.value, role: f.role.value, links: f.links.value, note: f.note.value, website: hp.value, ts: await hc.token() });
      form.replaceWith(h('div', h('p', `Thank you — your application is with ${ART()}.`), h('p.mut', 'Once it is approved, leave feedback with this address on a promo release, and its download opens. No email is sent when you are approved.')));
    } catch (er) { msg.className = 'msg err'; msg.textContent = er.message; hc.reset(); }
  } },
    h('p.mut', 'For DJs, radio, press and labels. Approved contacts can download promo releases after leaving feedback.'),
    h('div.two', h('label.f', h('span', 'Name'), f.name), h('label.f', h('span', 'Email'), f.email)),
    h('label.f', h('span', 'You are'), f.role), h('label.f', h('span', 'Links'), f.links), h('label.f', h('span', 'Note'), f.note), hp,
    h('p.consent', 'Your details are stored to review your application and send you promos. ', h('a', { href: '/legal#privacy' }, 'Privacy')),
    hc.el, h('button.btn.solid', { type: 'submit' }, 'Apply'), msg);
  openModal(h('h2', 'Apply for promos'), form);
}

/* Mailing list — double opt-in: the address counts once its owner confirms by email */
function mailingList() {
  const email = h('input', { type: 'email', required: true, autocomplete: 'email', placeholder: 'you@example.com' });
  const hp = honeypot(), hc = humanCheck(), msg = h('div.msg');
  const form = h('form.sub', { onsubmit: async e => {
    e.preventDefault(); msg.className = 'msg'; msg.textContent = 'Sending…';
    try {
      const r = await api('subscribe', { email: email.value, website: hp.value, ts: await hc.token() });
      form.replaceWith(h('p.done', r.status === 'check-inbox' ? 'Almost done — please confirm with the link in the email we just sent you.'
        : r.status === 'confirmed' ? 'You’re already on the list — thank you.' : 'You’re on the list — thank you.'));
    } catch (er) { msg.className = 'msg err'; msg.textContent = er.message; hc.reset(); }
  } },
    h('div.inline', email, h('button.btn.solid', { type: 'submit' }, 'Subscribe')), hp, hc.el, msg,
    h('p.consent', 'New releases and dates, a few times a year. You can leave the list at any time. ', h('a', { href: '/legal#privacy' }, 'Privacy')));
  return form;
}
const ytApi = () => window.YT?.Player ? Promise.resolve() : new Promise(res => { const prev = window.onYouTubeIframeAPIReady; window.onYouTubeIframeAPIReady = () => { prev?.(); res(); }; script('https://www.youtube.com/iframe_api'); });
const PROVIDER = { youtube: 'YouTube', soundcloud: 'SoundCloud', mixcloud: 'Mixcloud' };

function stopExternal() {
  if (P.E !== native) { try { P.E.destroy(); } catch {} P.E = native; }
  const x = $('#ext'); x.hidden = true; $('#ext-box').replaceChildren(); x.className = '';
}
async function loadExternal(m) {
  A.pause();
  const box = $('#ext-box'), x = $('#ext');
  x.className = m.provider; x.hidden = false;
  $('#ext-src').replaceChildren(PROVIDER[m.provider] + ' ', I('out')); $('#ext-src').href = m.url;
  showBar(m, [m.by, m.date && fmtDate(m.date)].filter(Boolean).join(' · '), '/#mixes', m.thumb || art(m.title));
  if ('mediaSession' in navigator) navigator.mediaSession.metadata = new MediaMetadata({ title: m.title, artist: m.by || '', artwork: m.thumb ? [{ src: m.thumb }] : [] });
  const st = { paused: true, t: 0, d: 0 };
  // impl may override the getters (YouTube reads time/duration live), so copy property descriptors, not values
  const eng = impl => Object.defineProperties({ kind: m.provider, get paused() { return st.paused; }, get time() { return st.t; }, get dur() { return st.d; } },
    Object.getOwnPropertyDescriptors(impl));
  const playing = v => { if (P.E.kind === m.provider && cur() === m) { st.paused = !v; onEngine(); } };
  // while the provider's player loads, the bar controls nothing (it must not resume the previous track)
  P.E = eng({ play() {}, pause() {}, seek() {}, destroy() {} });
  const stale = () => cur() !== m;  // the listener moved on while this was loading
  try {
    if (m.provider === 'youtube') {
      await ytApi();
      if (stale()) return;
      /* iOS stops YouTube embeds when the screen locks; YouTube's desktop site in Safari keeps playing */
      const yid = (/(?:v=|youtu\.be\/|embed\/|shorts\/)([\w-]{11})/.exec(m.url || '') || [])[1];
      if (IOS && yid) box.append(h('a.ext-bg', { href: `https://www.youtube.com/watch?v=${yid}&app=desktop`, target: '_blank', rel: 'noopener',
        onclick: e => { const t = Math.floor(P.E.time || 0); e.currentTarget.href = `https://www.youtube.com/watch?v=${yid}&app=desktop${t ? '&t=' + t + 's' : ''}`; P.E.pause(); } },
        'Keep playing with the screen locked: open on YouTube’s desktop site ', I('out')));
      const div = h('div'); box.append(div);
      let p;
      P.E = eng({
        play() { p?.playVideo(); }, pause() { p?.pauseVideo(); }, seek(s) { p?.seekTo(s, true); st.t = s; },
        get time() { try { return p.getCurrentTime() || 0; } catch { return 0; } }, get dur() { try { return p.getDuration() || 0; } catch { return 0; } },
        destroy() { p?.destroy(); },
      });
      p = new YT.Player(div, { host: 'https://www.youtube-nocookie.com', videoId: m.embed, width: '100%', height: '100%', playerVars: { autoplay: 1, playsinline: 1, rel: 0 },
        events: { onReady: e => e.target.playVideo(), onStateChange: e => { if (e.data === 0) { playing(false); step(1); } else playing(e.data === 1); } } });
    } else if (m.provider === 'soundcloud') {
      await script('https://w.soundcloud.com/player/api.js');
      if (stale()) return;
      const f = h('iframe', { allow: 'autoplay', frameBorder: 0, width: '100%', height: 120,
        src: `https://w.soundcloud.com/player/?url=${encodeURIComponent(m.embed)}&auto_play=true&visual=false&show_artwork=true&hide_related=true&show_comments=false&show_teaser=false&show_user=true&color=%23888888` });
      box.append(f);
      const w = SC.Widget(f), ev = SC.Widget.Events;
      w.bind(ev.READY, () => { w.getDuration(d => { st.d = d / 1000; }); w.play(); });
      w.bind(ev.PLAY, () => playing(true)); w.bind(ev.PAUSE, () => playing(false));
      w.bind(ev.FINISH, () => { playing(false); step(1); });
      w.bind(ev.PLAY_PROGRESS, e => { st.t = e.currentPosition / 1000; if (!st.d) w.getDuration(d => { st.d = d / 1000; }); });
      P.E = eng({ play() { w.play(); }, pause() { w.pause(); }, seek(s) { w.seekTo(s * 1000); st.t = s; }, destroy() { f.remove(); } });
    } else if (m.provider === 'mixcloud') {
      await script('https://widget.mixcloud.com/media/js/widgetApi.js');
      if (stale()) return;
      const f = h('iframe', { allow: 'autoplay', frameBorder: 0, width: '100%', height: 60,
        src: `https://player-widget.mixcloud.com/widget/iframe/?hide_cover=1&mini=1&hide_artwork=1&autoplay=1&feed=${encodeURIComponent(m.embed)}` });
      box.append(f);
      const w = Mixcloud.PlayerWidget(f);
      w.ready.then(() => {
        w.events.progress.on((pos, dur) => { st.t = pos; st.d = dur; });
        w.events.play.on(() => playing(true)); w.events.pause.on(() => playing(false));
        w.events.ended.on(() => { playing(false); step(1); });
        w.play();
      });
      P.E = eng({ play() { w.ready.then(() => w.play()); }, pause() { w.ready.then(() => w.pause()); }, seek(s) { w.ready.then(() => w.seek(s)); st.t = s; }, destroy() { f.remove(); } });
    }
  } catch (e) { toast(e.message); }
  syncRows(); drawWave();
}
$('#pl-note').replaceChildren(I('note')); $('#pl-prev').replaceChildren(I('prev')); $('#ext-x').replaceChildren(I('close')); $('#pl-next').replaceChildren(I('next')); syncRows();
$('#ext-x').onclick = () => { stopExternal(); syncRows(); };

/* After the last track. "Keep playing" (on unless you switch it off) goes to the next release in the home page's
   order; "shuffle" plays everything you may hear in random order, every track once before any repeats, and with
   "with mixes" also the mixes from SoundCloud, Mixcloud and YouTube. The choice is kept in this browser. */
/* keep playing is on at every visit (switching it off lasts for this visit only); shuffle and mixes are remembered */
let RADIO = null;
const radio = () => RADIO ||= api('radio').then(r => r.playlists).catch(e => { RADIO = null; throw e; });
const rCtx = p => ({ title: p.title, artist: p.artist, cover: p.cover, id: p.id, slug: p.slug, href: '/p/' + p.slug, chapters: chaptersOf(p) });
const rTracks = p => p.tracks.map(t => ({ ...t, status: 'ready', formats: ['mp3'], _ctx: rCtx(p) }));
/* The radio's tracks come without their waveform (a mix played from the home page, shuffle, keep playing): it is asked
   for when the track starts and kept for the visit. A track from a release's own page already has it. */
const PEAKS = new Map();
function wavePeaks(t) {
  if (t.peaks !== undefined || t.remote) return;
  if (!PEAKS.has(t.id)) PEAKS.set(t.id, api('radio?peaks=' + encodeURIComponent(t.id)).then(r => r.peaks || []).catch(() => { PEAKS.delete(t.id); return []; }));
  PEAKS.get(t.id).then(pk => { t.peaks = pk; if (cur() === t) drawWave(); });
}
async function shuffled(skip = []) {
  const seen = new Set(skip), all = [];
  for (const p of await radio()) if (p.kind !== 'mix' || PM.mixes) for (const t of rTracks(p)) if (!seen.has(t.id)) { seen.add(t.id); all.push(t); }
  if (PM.mixes) all.push(...mediaItems(S.site.media, 'listen').map(m => ({ ...m, _ctx: { title: 'Mixes & Live', href: '/#mixes' } })));
  for (let i = all.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [all[i], all[j]] = [all[j], all[i]]; }
  return all;
}
function syncRows() {
  const id = cur()?.id;
  setTimeout(() => document.querySelectorAll('section[id]').forEach(sec => { const r = sec.querySelector('.row.on');
    sec.classList.toggle('playing', !!r && (sec.classList.contains('closed') || (r.classList.contains('fx') && !sec.classList.contains('all')))); }));
  $('#pl-note').hidden = !canNote();
  document.querySelectorAll('.row[data-tid]').forEach(r => r.classList.toggle('on', r.dataset.tid === String(id)));
  P.syncPlay();
}
/* Listening stats (see apiListen on the server): seconds actually heard (seeking doesn't count; after a long gap, as on
   a locked phone, only as much as the clock allows), the furthest point,
   and whether the track was finished. Sent on pause, track change, leaving the page, and every three minutes: each report
   is a row written, and a site on the free plan has 100,000 of those a day (a track to its end costs about five). */
const L = { cur: null, last: null, at: 0 };
function listenStart(t) {
  listenFlush();
  L.cur = Q.ctx?.slug && !t.remote && !S.site?.admin && !PREVIEW
    ? { id: crypto.randomUUID().replace(/-/g, '').slice(0, 24), slug: Q.ctx.slug, track: t.id, sec: 0, max: 0, dur: t.duration || 0, done: 0, sent: -1 } : null;
  L.last = null;
}
function listenFlush() {
  const p = L.cur; if (!p || p.sec < 3 || p.sent === p.sec + p.done) return;
  p.sent = p.sec + p.done;
  fetch('/api/listen?' + qsOf(p.slug), { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json', 'X-Site': '1' },
    body: JSON.stringify({ id: p.id, slug: p.slug, track: p.track, sec: Math.round(p.sec), max: Math.round(p.max), dur: Math.round(p.dur), done: p.done }) }).catch(() => {});
}
A.addEventListener('timeupdate', () => {
  const p = L.cur; if (!p || P.E !== native) return;
  const at = A.currentTime;
  if (L.last !== null && !A.paused) { const d = at - L.last, real = (Date.now() - L.at) / 1000 * (A.playbackRate || 1); if (d > 0 && d < real + 1.5) p.sec += d; }
  L.last = at; L.at = Date.now(); p.max = Math.max(p.max, at); if (Number.isFinite(A.duration) && A.duration > 0) p.dur = A.duration;
});
for (const e of ['seeking', 'pause', 'waiting']) A.addEventListener(e, () => { L.last = null; });   // a jump, pause or stall is not listening: count afresh after it
A.addEventListener('playing', () => { L.last = A.currentTime; L.at = Date.now(); });
setInterval(() => { if (!A.paused) listenFlush(); }, 180000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') listenFlush(); });
window.addEventListener('pagehide', listenFlush);
A.addEventListener('pause', listenFlush);
/* the chapter playing now: marked on the release page, and the title in the player and on the lock screen */
let chNow = -1;
A.addEventListener('timeupdate', () => {
  const ch = Q.ctx?.chapters, t = cur(); if (!ch || !t || P.E !== native) { chNow = -1; return; }
  let k = -1; ch.forEach((c, i) => { if (c.at != null && A.currentTime >= c.at) k = i; });
  document.querySelectorAll(`.ch-l[data-tid="${t.id}"] li`).forEach((li, i) => li.classList.toggle('on', i === k));
  if (k === chNow) return;
  chNow = k; const c = ch[k], title = c ? c.title : t.title;
  $('#pl-title').textContent = title;
  if ('mediaSession' in navigator) { const img = cover(t.cover) || cover(Q.ctx.cover);
    navigator.mediaSession.metadata = new MediaMetadata({ title, artist: t.artist || Q.ctx.artist || '', album: Q.ctx.title || '', artwork: img ? [{ src: img, sizes: '512x512', type: 'image/jpeg' }] : [] }); }
});
A.addEventListener('error', () => { if (A.src && P.E === native) toast('Could not play this track'); });
$('#pl-go').replaceChildren(I('onward')); $('#pl-shuf').replaceChildren(I('shuffle'));
syncModes();
$('#pl-note').onclick = () => openNote();

/* ------------------------------------------------------------ shell + routing */

const SUN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
const MOON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/></svg>';

/* the home page's sections in the artist's order, without the hidden ones (Admin → Sections; sectionsOf() in look.js is the same rule) */
const hasMixes = s => (s.media || []).some(m => m.kind === 'listen') || s.playlists.some(p => p.kind === 'mix');
const SEC_KEYS = ['music', 'mixes', 'live', 'press', 'merch', 'bio'];
const secOrder = st => { const first = String(st.look_order || '').split(',').filter(k => SEC_KEYS.includes(k)), hid = String(st.look_hidden || '').split(',');
  return [...new Set([...first, ...SEC_KEYS])].filter(k => !hid.includes(k)); };
/* the mailing list has no place of its own in the order: it stands before the Bio when that comes last (as it always did), else after everything */
const homeOrder = (st, parts, list) => { const o = secOrder(st), out = o.map(k => parts[k]); out.splice(o[o.length - 1] === 'bio' ? o.length - 1 : o.length, 0, list); return out; };
function shell() {
  const s = S.site, st = s.settings, home = location.pathname === '/';
  const items = [['music', 'Music', s.playlists.length], ['mixes', 'Mixes', hasMixes(s)], ['live', 'Live', s.shows.length],
    ['press', 'Press', (s.media || []).some(m => m.kind === 'press')], ['merch', 'Merch', s.merch.length],
    ['bio', 'Bio', st.bio || st.socials.length || st.contact]].filter(i => i[2]).map(i => [secOrder(st).indexOf(i[0]), i]).filter(x => x[0] >= 0).sort((a, b) => a[0] - b[0]).map(x => x[1]);
  const sw = h('div.theme', { role: 'group', 'aria-label': 'Colour theme' },
    [['light', SUN, 'Light'], ['dark', MOON, 'Dark']].map(([t, icon, label]) =>
      drawn('button', { type: 'button', 'data-t': t, title: label, 'aria-label': label, 'aria-pressed': String(theme() === t), onclick: () => setTheme(t) }, icon)));
  /* Back: in the header beside the name; once the header has scrolled away it floats top left (see the scroll listener).
     The only back button: an admin page opened directly goes back to the list of admin pages. */
  const up = /^\/admin\/./.test(location.pathname) ? '/admin' : '/';
  const back = !home && h('span.back-w', drawn('button.back', { type: 'button', 'aria-label': 'Back', title: 'Back', onclick: () => history.state?.n ? history.back() : go(up) }, '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M9.8 3.2L5 8l4.8 4.8" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>'));
  $('#top').replaceChildren(h('div.wrap.hd',
    h('div.brand-w', back, h('a.brand', { href: '/' }, h('b', st.artist), h('small', st.tagline))),
    h('nav.pill', items.map(i => h('a', { href: (home ? '' : '/') + '#' + i[0], 'data-sec': i[0] }, i[1]))),
    h('div.hd-r', (s.admin || s.member) && h('a', { href: '/admin', className: location.pathname.startsWith('/admin') ? 'on' : '' }, s.admin ? 'admin' : 'team',
        s.member?.inbox ? h('span.inbox', { title: `${s.member.inbox} new from ${st.artist}` }, String(s.member.inbox)) : null),
      s.fan && !s.admin && !s.member && h('a', { href: '#', onclick: e => { e.preventDefault(); openFanAccount(); } }, 'superfan'),
      drawn('button.find', { type: 'button', 'aria-label': 'Search', title: 'Search', onclick: openSearch }, '<svg viewBox="0 0 16 16" width="16" height="16"><circle cx="7" cy="7" r="4.6" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M10.4 10.4L14 14" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>'), sw)));
  drawCartBtn();
  $('#foot').replaceChildren(h('div.wrap', h('span.foot-l', st.credit_editable && st.credit_name ? h('span', 'Made by ', st.credit_url ? h('a', { href: st.credit_url, target: '_blank', rel: 'noopener' }, st.credit_name) : st.credit_name) : h('span', 'Made with ', h('a', { href: MYCEL_URL, target: '_blank', rel: 'noopener' }, 'Mycel')), h('a', { href: '/legal#impressum' }, 'Impressum'), h('a', { href: '/legal#privacy' }, 'Privacy')),
    s.fan && !s.admin && !s.member ? h('a', { href: '#', onclick: e => { e.preventDefault(); openFanAccount(); } }, 'superfan') : h('a', { href: '/admin' }, s.admin ? 'admin' : s.member ? 'team' : 'login')));
  spy();
}
/* Highlight the section you are looking at in the pill nav. */
function spy() {
  const links = [...document.querySelectorAll('.pill a')];
  let cur = null;
  if (location.pathname === '/') {
    for (const a of links) { const el = document.getElementById(a.dataset.sec); if (el && el.getBoundingClientRect().top < innerHeight * .4) cur = a; }
    cur = cur || links[0];
  }
  links.forEach(a => a.classList.toggle('on', a === cur));
}
addEventListener('scroll', () => requestAnimationFrame(spy), { passive: true });
/* the round back button floats once the header is out of view. On a phone there is no margin for it to float in, so it would
   cover the start of a heading: there it is away while one scrolls down and comes back on the way up (.away in style.css) */
let backY = 0;
addEventListener('scroll', () => { const all = document.querySelectorAll('.back-w, .cart-w'), y = Math.max(0, scrollY), moved = Math.abs(y - backY) > 6;   // the cart button does the same, top right
  all.forEach(w => { w.classList.toggle('float', w.getBoundingClientRect().bottom < 0); if (moved) w.classList.toggle('away', y > backY); });
  if (moved) backY = y; }, { passive: true });

async function loadSite() { [S.site, S.places] = await Promise.all([api('site'), S.places || import('/static/places.js')]); store.carry(S.site.settings.artist); shell(); }
/* where a mix was recorded, as one line: "Night · Club, City, Country" (static/places.js, which the Worker uses too) */
const placeLine = p => S.places?.placeOf(p) || '';

if ('scrollRestoration' in history) history.scrollRestoration = 'manual';   // route() puts you back where you were
/* each step inside the site is counted, so the back button knows whether Back stays on this site */
/* a page with work that is not saved yet (Admin → Look: S.hold) asks once before you leave it */
const held = to => S.hold && new URL(to, location.href).pathname !== S.hold.at && S.hold.dirty();
function go(url, replace) { if (held(url)) return S.hold.ask(() => go(url, replace)); replace ? history.replaceState(history.state, '', url) : history.pushState({ n: (history.state?.n || 0) + 1 }, '', url); return route(); }
/* where you were on each page: a redraw of the same page, Back, or returning to an admin page keeps your place */
const scrollAt = {}; let lastPath = null, popped = false;
async function route() {
  closeModal();
  const path = location.pathname, key = path; let m;
  if (S.hold && path !== S.hold.at) S.hold = null;
  if (lastPath) scrollAt[lastPath] = window.scrollY;
  const keep = key === lastPath ? window.scrollY : (popped || path.startsWith('/admin')) && scrollAt[key] != null ? scrollAt[key] : null;
  S.came = !popped && location.href !== S.href; S.href = location.href;   // a new address, not a redraw and not Back
  popped = false; lastPath = key;
  try {
    if (!S.site) await loadSite(); else shell();
    if ((m = /^\/p\/([^/]+)/.exec(path))) await viewPlaylist(decodeURIComponent(m[1]));
    else if (path.startsWith('/admin')) await viewAdmin(path.split('/')[2] || '');
    else if (path === '/legal') viewLegal();
    else if (path === '/cart') await viewCart();
    else if (path === '/why' && S.site.settings.why !== 'off') viewWhy();
    else if (path === '/signin') await viewSignin();
    else if ((m = /^\/order\/([\w-]+)/.exec(path))) await viewOrder(m[1]);
    else await viewHome();
  } catch (e) { $('#app').replaceChildren(h('div.wrap', h('p.empty', e.message))); }
  if (location.hash && path === '/') { openSec(location.hash.slice(1)); $(location.hash)?.scrollIntoView(); }
  else window.scrollTo({ top: keep ?? 0, behavior: 'instant' });
  spy();
  syncRows();
}
document.addEventListener('click', e => {
  const a = e.target.closest('a');
  if (e.defaultPrevented) return;   // the link handled the click itself (e.g. a locked card opening its popup)
  // a file to save (a WAV made in the browser is a blob: link, which counts as this origin) is not a page to open
  if (!a || a.origin !== location.origin || !/^https?:$/.test(a.protocol) || a.hasAttribute('download') || a.target || e.metaKey || e.ctrlKey || e.shiftKey || /^\/(dl|api|media)\//.test(a.pathname)) return;
  e.preventDefault();
  if (a.pathname === location.pathname && a.search === location.search) { history.replaceState(null, '', a.href); if (a.hash) openSec(a.hash.slice(1)); return a.hash ? $(a.hash)?.scrollIntoView() : window.scrollTo(0, 0); }
  go(a.href);
});
window.addEventListener('popstate', () => { const to = location.href;
  if (held(to)) { history.pushState({ n: (history.state?.n || 0) + 1 }, '', S.hold.at); return S.hold.ask(() => go(to)); }   // Back stays here until the question is answered
  popped = true; route(); });
document.addEventListener('click', async e => {
  const a = e.target.closest('a[href^="/dl/"]');
  if (!a || e.defaultPrevented) return;
  const u = new URL(a.href), fmt = u.searchParams.get('fmt');
  if (/\/zip$/.test(u.pathname)) { e.preventDefault(); return zipInPage(u); }
  const t = [...(S.pl?.tracks || []), ...(S.order?.tracks || [])].find(x => x.id === u.pathname.split('/').pop());
  if (t && fmt === 'mp3' && mp3Only(t) && curFmt() !== 'mp3' && a.matches('.ops a, .order-tracks a'))
    return toast(MP3_ONLY, S.site.admin && S.pl?.tracks.includes(t) && a.closest('.ops') ? { label: 'Upload the WAV', run: () => replaceAudio(t) } : undefined);
  // the browser downloads it directly: FLAC, MP3, and a WAV or AIFF the artist kept as the original (with fresh tags from the site)
  if (!['wav', 'aiff'].includes(fmt) || t?.orig === fmt) return toast('Starting download…');
  e.preventDefault();
  try { await convertDownload(u, t, fmt); } catch (er) { toast(er.message || 'Could not make the file — try FLAC'); }
});

/* WAV / AIFF of a track without that original: made from the site's FLAC in static/pcm-worker.js, piece by piece, into the
   browser's own storage on disk (a Blob in a private window), so a long mix never has to be in memory at once. The samples
   are the FLAC's own, so the master's exactly; the site's tags come along as an ID3 block in front (tags=id3). */
let pcmBusy = false;
async function convertDownload(u, t, fmt) {
  if (pcmBusy) return toast('A file is still being made…');
  pcmBusy = true;
  const what = FMT[fmt], w = new Worker('/static/pcm-worker.js');
  toast(`Making ${what} in your browser…`);
  try {
    u.searchParams.set('fmt', 'flac'); u.searchParams.set('as', fmt); u.searchParams.set('tags', 'id3');
    const r = await new Promise((ok, no) => {
      let shown = -1;
      w.onmessage = ({ data: d }) => {
        if (d.error) no(new Error(d.error));
        else if (d.done) ok(d.done);
        else { const p = Math.floor(d.progress * 100); if (p !== shown) { shown = p; toast(`Making ${what}… ${p}%`); } }
      };
      w.onerror = ev => { ev.preventDefault?.(); no(new Error('Part of the page could not be loaded. Reload it and try again.')); };
      w.postMessage({ url: u.href, fmt, phone: IOS || /Android/.test(navigator.userAgent) });
    });
    let blob = r.blob;
    if (r.opfs) {
      const dir = await navigator.storage.getDirectory();
      blob = await (await dir.getFileHandle(r.opfs)).getFile();
      setTimeout(() => dir.removeEntry(r.opfs).catch(() => {}), 15 * 60000);   // with the link (saveBlob); pcm-worker.js removes what is left later
    }
    saveBlob(blob, r.name || (t?.title || 'track') + '.' + fmt, `${what} ready`);
  } finally { w.terminate(); pcmBusy = false; }
}
/* Save a file made in the browser. iPhone and iPad save only straight from a tap, and making the file took too long
   for that, so there the file waits in a dialog for one. */
function saveBlob(blob, file, title) {
  const href = URL.createObjectURL(blob);
  setTimeout(() => URL.revokeObjectURL(href), 15 * 60000);
  const mb = blob.size / 1048576;
  if (IOS) return openModal(h('h2', title), h('p', file), h('p.mut', `${mb < 10 ? mb.toFixed(1) : mb.toFixed(0)} MB · it lands in Downloads (Files app).`),
    h('a.btn.solid', { href, download: file, onclick: () => setTimeout(closeModal, 400) }, 'Save file'));
  const a = h('a', { href, download: file });
  document.body.append(a); a.click(); a.remove();
  toast('Saved');
}
/* A release or order as one zip, made here from its single downloads, which get fresh tags each (the site's CPU then stays
   per file; zipList() in the worker). Asks first what is in it (counts nothing); too big for this device, or a site from
   before: the site's own zip, as before. Then the site counts the download once and gives each file's address with a pass,
   so the files are not counted again. The zip is a Blob of the downloaded files (not copied again); a phone keeps it in
   memory, so it gets less. */
const ZIP_PAGE_MAX = IOS || /Android/.test(navigator.userAgent) ? 600e6 : 2e9, ZIP_AT_ONCE = 3;
let zipBusy = false;
async function zipInPage(u) {
  if (zipBusy) return toast('The zip is still being made…');
  const bySite = () => { toast('Starting download…'); location.href = u.href; };
  const ask = async step => {
    const v = new URL(u); v.searchParams.set('list', step);
    const r = await fetch(v);
    if (!/json/.test(r.headers.get('content-type') || '')) { r.body?.cancel(); if (r.ok) return null; throw new Error('Download failed'); }   // a site from before sends its zip
    const j = await r.json();
    if (!r.ok) throw new Error(j.error || 'Download failed');
    return j;
  };
  let plan;
  try { plan = await ask(1); } catch (er) { return toast(er.message); }
  if (!plan?.files?.length || plan.files.reduce((n, f) => n + f.size, 0) > ZIP_PAGE_MAX) return bySite();
  zipBusy = true;
  try {
    plan = await ask(2);
    const n = plan.files.length, files = new Array(n);
    let done = 0, next = 0;
    toast(`Making the zip… 0 of ${n}`);
    const one = async (url, tries = 3) => {
      for (let i = 1; ; i++) {
        try {
          const r = await fetch(url);
          if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'Download failed');
          return new Uint8Array(await r.arrayBuffer());
        } catch (er) { if (i >= tries) throw er; await new Promise(ok => setTimeout(ok, 1500 * i)); }
      }
    };
    await Promise.all(Array.from({ length: Math.min(ZIP_AT_ONCE, n) }, async () => {
      while (next < n) {
        const i = next++, f = plan.files[i], b = await one(f.url);
        files[i] = { name: f.name, crc: crc32(b), size: b.length, data: new Blob([b]) };
        toast(`Making the zip… ${++done} of ${n}`);
      }
    }));
    if (plan.cover) { const r = await fetch(plan.cover); if (r.ok) { const b = new Uint8Array(await r.arrayBuffer()); files.push({ name: 'cover.jpg', bytes: b }); } }
    saveBlob(zipBlob(files), plan.file, 'Zip ready');
  } catch (er) {
    toast(`The zip stopped: ${er.message || 'download failed'}`, { label: 'Try the site’s zip', run: bySite });
  } finally { zipBusy = false; }
}

/* A zip of files made in the browser, stored without compression (audio and pictures are already compressed) */
let CRC_T;
function crc32(b) {
  CRC_T ||= Uint32Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  let c = 0xffffffff;
  for (let i = 0; i < b.length; i++) c = CRC_T[(c ^ b[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function zipBlob(files) {   // [{ name, bytes: Uint8Array }] or [{ name, data: Blob, crc, size }]
  const te = new TextEncoder(), parts = [], central = [];
  let off = 0;
  for (const f of files) {
    const name = te.encode(f.name), cs = f.crc ?? crc32(f.bytes), n = f.size ?? f.bytes.length;
    const lh = new Uint8Array(30 + name.length), lv = new DataView(lh.buffer);
    lv.setUint32(0, 0x04034b50, true); lv.setUint16(4, 20, true); lv.setUint16(6, 0x0800, true); lv.setUint16(12, 0x21, true);
    lv.setUint32(14, cs, true); lv.setUint32(18, n, true); lv.setUint32(22, n, true); lv.setUint16(26, name.length, true); lh.set(name, 30);
    const cd = new Uint8Array(46 + name.length), cv = new DataView(cd.buffer);
    cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true); cv.setUint16(8, 0x0800, true); cv.setUint16(14, 0x21, true);
    cv.setUint32(16, cs, true); cv.setUint32(20, n, true); cv.setUint32(24, n, true); cv.setUint16(28, name.length, true); cv.setUint32(42, off, true); cd.set(name, 46);
    parts.push(lh, f.data || f.bytes); central.push(cd); off += lh.length + n;
  }
  const size = central.reduce((a, b) => a + b.length, 0), end = new Uint8Array(22), ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, files.length, true); ev.setUint16(10, files.length, true); ev.setUint32(12, size, true); ev.setUint32(16, off, true);
  return new Blob([...parts, ...central, end], { type: 'application/zip' });
}
function openModal(...kids) {
  closeList();
  const m = $('#modal');
  m.replaceChildren(h('div.sheet', h('button.ic.x', { onclick: closeModal, 'aria-label': 'Close' }, I('close')), ...kids));
  /* the backdrop closes only a click that also started on it: a drag that ends outside (a slider, selecting text) doesn't */
  let downOnBackdrop = false;
  m.onpointerdown = e => { downOnBackdrop = e.target === m; };
  m.hidden = false; m.onclick = e => { if (e.target === m && downOnBackdrop) closeModal(); downOnBackdrop = false; };
}
/* closing the editor any way (Done, ×, Escape, click outside) redraws the page if something was saved in it */
function closeModal() {
  closeList();
  if (S.askDone) { const f = S.askDone; S.askDone = null; f(null); }
  const wasOpen = !$('#modal').hidden;
  $('#modal').hidden = true; $('#modal').replaceChildren();
  if (wasOpen && S.dirty) { S.dirty = false; Promise.resolve(S.pending).catch(() => {}).finally(route); }
}
document.addEventListener('keydown', e => e.key === 'Escape' && (DD ? closeList(true) : closeModal()));

/* in-page dialogs instead of the browser's confirm/prompt. ask() resolves the clicked button's value
   ({value, reason} when there is a reason field), or null on Cancel / × / Escape / click outside */
function ask({ title, lead, body, reason, buttons, cancel = 'Cancel' }) {
  return new Promise(done => {
    const why = reason ? h('input', { type: 'text', placeholder: reason }) : null;
    const pick = v => { S.askDone = null; closeModal(); done(why ? { value: v, reason: why.value.trim() } : v); };
    openModal(h('div.dlg', h('h2', title), lead && h('p.dlg-lead', lead), body,
      why && h('label.f', h('span', 'Why? (optional, goes into the Removed log)'), why),
      h('div.dlg-btns', h('button.btn', { onclick: () => closeModal() }, cancel),
        buttons.map(b => h('button.btn' + (b.danger ? '.danger' : '') + (b.solid ? '.solid' : ''), { onclick: () => pick(b.value) }, b.label)))));
    $('#modal .sheet').classList.add('sheet-dlg');
    S.askDone = done;
    setTimeout(() => (why || $('#modal .dlg-btns .btn:last-child'))?.focus(), 30);
  });
}
const sure = async (title, lead, label = 'Delete') => !!await ask({ title, lead, buttons: [{ label, value: true, danger: true }] });

/* The check before you offer (A5b): every download carries the release's details inside the file, so before a release
   becomes downloadable or goes on sale, a short list of what is missing or looks unfinished. It never blocks.
   p: { kind, cover, date, artist }; tracks: [{ id, title, artist, notag }]. → [{ what, tid, no, how }] */
const FILE_LIKE = /_|\.(wav|wave|aiff?|aifc|flac|mp3|m4a|ogg)$|\b\d{2,3} ?bpm\b|\bv\d{1,2}\b|^0\d\D|^\d{1,3}\s*[-.]\s/i;
function offerIssues(p, tracks, skipRelease) {
  const out = [];
  if (!skipRelease && !p.cover) out.push({ what: 'cover', no: 'No cover', how: 'The files and the page get a drawn picture instead.' });
  if (!skipRelease && p.kind !== 'playlist' && !p.date) out.push({ what: 'date', no: 'No release date', how: 'The files carry no year, and lists sort it last.' });
  for (const t of tracks) {
    if (FILE_LIKE.test(t.title || '')) out.push({ what: 'title', tid: t.id, no: `“${t.title}” looks like a file name`, how: 'Underscores, a BPM, a version number or a file ending. The title goes into every download.' });
    if (!t.artist && !p.artist && !S.site.settings.artist) out.push({ what: 'artist', tid: t.id, no: `“${t.title}” has no artist`, how: 'Neither the track, the release nor your profile names one.' });
    if (t.notag) out.push({ what: 'notag', tid: t.id, no: `“${t.title}” keeps the tags it was uploaded with`, how: 'The site could not find where its audio starts, so it cannot put fresh tags in front. Upload the file again.' });
  }
  return out;
}
/* The list as a dialog. offer: the title of what is being offered (with "Offer it anyway"); without it, only a look (Shop).
   go(issue) jumps to the field. → true to offer it, false when not */
async function offerCheck(issues, title, go, offer = true) {
  if (!issues.length) return true;
  const dirty = S.dirty; S.dirty = false;   // closing this dialog must not redraw the page under the field it jumps to
  try { return await offerAsk(issues, title, go, offer); } finally { S.dirty ||= dirty; }
}
async function offerAsk(issues, title, go, offer) {
  const rows = issues.map(it => checkRow(false, '', h('button.linkish', { type: 'button', onclick: () => { const f = S.askDone; S.askDone = null; closeModal(); f?.({ go: it }); } }, it.no), it.how));
  const r = await ask({ title: offer ? `Before you offer “${title}”` : `Tags of “${title}”`,
    lead: (offer ? 'Every download carries these details inside the file. ' : 'Every download gets fresh tags from what is filled in here. ') + `${issues.length === 1 ? 'One thing looks' : `${issues.length} things look`} missing or unfinished; tap one to fix it.`,
    body: h('ul.checks.offer-checks', rows), cancel: offer ? 'Not yet' : 'Close', buttons: offer ? [{ label: 'Offer it anyway', value: true, solid: true }] : [] });
  if (r?.go) { go(r.go); return false; }
  return r === true;
}
/* a field reached from the check: in view, focused, and marked for a moment */
function jumpTo(el) {
  if (!el) return;
  el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  el.focus({ preventScroll: true });
  const box = el.closest('.f') || el;
  box.classList.remove('jumped'); void box.offsetWidth; box.classList.add('jumped');
  setTimeout(() => box.classList.remove('jumped'), 2400);
}
/* a track list for dialogs: each track, and under it the other playlists it is in */
const dlgTracks = (ts, here) => h('ul.dlg-list', ts.map(t => {
  const other = (t.appears || []).filter(a => a.slug !== here);
  return h('li', h('b', t.title), other.length > 0 && h('ul', other.map(a => h('li', 'also in ', h('i', a.title)))));
}));
const elsewhereOf = (ts, here) => ts.filter(t => (t.appears || []).some(a => a.slug !== here));
/* Take tracks out of p only: the audio stays in the library and on its other playlists, and track links move to a
   playlist that still has them. dropTracks() saves (the list is fetched right before, so nothing else is lost);
   removeTracks() asks first and says whether it was done. */
async function dropTracks(ids, p) {
  await api('admin/playlist/' + p.id, { tracks: (await fetchPl(p.slug)).tracks.map(t => t.id).filter(id => !ids.includes(id)) });
}
async function removeTracks(ts, p) {
  const one = ts.length === 1, what = one ? `“${ts[0].title}”` : nn(ts.length), nowhere = ts.length - elsewhereOf(ts, p.slug).length;
  const r = await ask({ title: `Remove ${what} from “${p.title}”?`,
    lead: `${one ? 'It stays' : 'They stay'} in your library and on any other playlists. Nothing is deleted.`,
    body: [!one && h('ul.dlg-list', ts.map(t => h('li', h('b', t.title)))),
      nowhere > 0 && h('div.dlg-warn', h('h5', one ? 'On no other playlist' : `${nn(nowhere)} on no other playlist`), h('p', `${nowhere === 1 ? 'It stays' : 'They stay'} in the library (Admin → Releases & playlists), but nobody can hear ${nowhere === 1 ? 'it' : 'them'} anywhere until you add ${nowhere === 1 ? 'it' : 'them'} to a playlist again.`))],
    buttons: [{ label: one ? 'Remove' : `Remove ${what}`, value: true, solid: true }] });
  if (!r) return false;
  try { await dropTracks(ts.map(t => t.id), p); await loadSite(); toast(`Removed ${what} from “${p.title}”`); return true; } catch (e) { toast(e.message); return false; }
}
async function delTracks(ts, here) {   // delete from the library, one by one; returns how many went
  let n = 0;
  for (const t of ts) {
    try { await api('admin/track/' + t.id + '?reason=' + encodeURIComponent(ts.reason || ''), undefined, 'DELETE'); n++; }
    catch (e) { toast(`${t.title}: ${e.message}`); }
  }
  return n;
}

async function delPlaylist(p) {
  const ts = p.tracks, shared = elsewhereOf(ts, p.slug), only = ts.filter(t => !shared.includes(t));
  const r = await ask({ title: `Delete “${p.title}”?`,
    lead: ts.length ? 'Its share links stop working. Choose what happens to its tracks.' : 'It has no tracks. Its share links stop working.',
    body: [shared.length > 0 && h('div.dlg-warn', h('h5', `${nn(shared.length)} also in other playlists`), dlgTracks(shared, p.slug),
        h('p.mut', 'Keep these, so those playlists stay complete.')),
      only.length > 0 && h('div', h('h5', `${nn(only.length)} only in this playlist`), dlgTracks(only, p.slug))],
    reason: ts.length ? 'e.g. old drafts, duplicates' : null,
    buttons: [{ label: ts.length ? 'Playlist only — keep all tracks' : 'Delete playlist', value: 'none', danger: !ts.length },
      ts.length && shared.length && only.length && { label: `Playlist + ${nn(only.length)} found only here`, value: 'only', danger: true },
      ts.length && { label: shared.length ? `Playlist + all ${nn(ts.length)}` : `Playlist + its ${nn(ts.length)}`, value: 'all', danger: true }].filter(Boolean) });
  if (!r) return;
  const v = r.value ?? r, go_ = v === 'all' ? ts : v === 'only' ? only : [];
  go_.reason = r.reason || '';
  const n = go_.length ? await delTracks(go_) : 0;
  await api('admin/playlist/' + p.id, undefined, 'DELETE');
  toast(n ? `Deleted the playlist and ${nn(n)}` : 'Deleted the playlist'); S.edit = false; await loadSite(); go('/admin/releases');
}

/* ------------------------------------------------------------ home */

/* mixes / live recordings from SoundCloud, Mixcloud, YouTube — played through the same player bar */
const mediaItems = (media, kind) => (media || []).filter(m => m.kind === kind && m.provider !== 'link')
  .map(m => ({ ...m, mid: m.id, id: 'm' + m.id, remote: true, peaks: [] }));
const mediaRow = (m, i, list) => h('div.row', { 'data-tid': m.id, onclick: e => { if (!e.target.closest('a')) playMedia(list, m); } },
  m.thumb ? h('img.th', { src: m.thumb, alt: '', loading: 'lazy' }) : h('span.n', String(i + 1).padStart(2, '0')),
  h('span.tt', h('b', m.title, m.provider === 'youtube' && h('span.tag', 'video'), m.artist && m.artist !== ART() && h('span.tag', m.artist)),
    h('i', [m.by, PROVIDER[m.provider]].filter(Boolean).join(' · '))),
  h('span.d', fmtDate(m.date)),
  h('span.ops', h('a.ic', { href: m.url, target: '_blank', rel: 'noopener', title: 'Open on ' + PROVIDER[m.provider] }, I('out'))));

/* a mix or live set the artist uploaded: a row in the same list, played from this site. The row plays it (the player
   knows its tracklist as chapters); its arrow opens the mix's own page. A locked or not yet playable one opens its page. */
function mixRow(p) {
  const fan = p.visibility === 'fan', url = '/p/' + p.slug;
  const row = h('div.row', { onclick: async e => {
    if (e.target.closest('a, button')) return;
    const rp = !p.locked && (await radio().catch(() => [])).find(x => x.slug === p.slug), ts = rp ? rTracks(rp) : [];
    ts.length ? playTrack(ts, ts[0], rCtx(rp)) : go(url);
  } },
    h('img.th', { src: coverOf(p, true), 'data-art': p.cover ? null : (p.title || p.id), alt: '', loading: 'lazy' }),
    h('span.tt', h('b', p.title, p.visibility !== 'public' && h('span.tag' + (fan ? '.hot' : ''), fan ? 'Superfan' : p.visibility === 'teaser' ? p.soon || 'coming soon' : p.visibility), p.artist && p.artist !== ART() && h('span.tag', p.artist)),
      h('i', [p.duration && !p.locked ? fmtTime(p.duration) : '', placeLine(p), p.label].filter(Boolean).join(' · '))),
    h('span.d', fmtDate(p.date)),
    h('span.ops', buyPill(p), h('a.ic', { href: url, title: 'Open this mix, with its tracklist' }, I('into'))));
  radio().then(l => { const t = l.find(x => x.slug === p.slug)?.tracks[0]; if (t) { row.dataset.tid = t.id; syncRows(); } }).catch(() => {});
  return row;
}

/* the optional price button in the home page's lists (Admin → Sell your music; p.buy comes with the site's answer only when it is on):
   the pill the track rows use, opening the same Buy window */
const buyPill = (p, cls = '') => p.buy && h('button.btn.sm.buy-t' + cls, { type: 'button', title: 'Buy ' + p.title, onclick: async () => { try { openBuy(await fetchPl(p.slug)); } catch (e) { toast(e.message); } } },
  p.buy.whole ? `Buy · ${eur(p.buy.whole)}` : `Tracks from ${eur(p.buy.from)}`);
const card = p => p.buy && !p.locked ? h('div.card-w', cardLink(p), buyPill(p, '.card-buy')) : cardLink(p);
function cardLink(p) {
  const soon = p.visibility === 'teaser', fan = p.visibility === 'fan';
  if (p.locked) return h('a.card.locked', { href: '/p/' + p.slug },
    h('img.cv', { src: coverOf(p, true), 'data-art': p.cover ? null : (p.title || p.id), alt: '', loading: 'lazy' }),
    h('h3', p.title), h('div.meta', h('span.tag.hot', 'Superfan'), ' locked'));
  return h('a.card' + (soon ? '.soon' : ''), { href: '/p/' + p.slug },
    h('img.cv', { src: coverOf(p, true), 'data-art': p.cover ? null : (p.title || p.id), alt: '', loading: 'lazy' }),
    h('h3', p.title, p.visibility !== 'public' && !soon && h('span.tag' + (fan ? '.hot' : ''), fan ? 'Superfan' : p.visibility)),
    h('div.meta', soon ? [placeLine(p), p.label, p.catno].filter(Boolean).join(' · ') : [placeLine(p), p.label, p.catno, (p.date || '').slice(0, 4), !placeLine(p) && !p.label && !p.catno && p.count ? p.count + ' tracks' : ''].filter(Boolean).join(' · '),
      soon && h('span.tag.soon-t', p.soon || 'coming soon')));
}
const showRow = (s, past) => h('div.show' + (past ? '.past' : ''), h('span.dt', fmtDate(s.date)),
  h('div', h('b', s.city || s.venue), ' ', h('span', [s.city && s.venue, s.note].filter(Boolean).join(' – '))),
  s.url ? h('a.btn.sm', { href: s.url, target: '_blank', rel: 'noopener' }, past ? 'Info' : 'Tickets', I('out')) : h('span'));

/* Home sections fold. Every section title collapses its section (chevron); long lists show a preview and a
   "Show more" row. Each visitor's choices are remembered in this browser. A link to a section (nav, #press, the
   next-gig link) always opens it before scrolling there, so it never lands on something closed. */
const secState = () => store.get('secs', {});
function setSec(id, v) { const st = secState(); if (v) st[id] = v; else delete st[id]; store.set('secs', st); }
function folding(id, title, count, body) {
  const st = secState()[id];
  const el = h('section', { id, className: st === 'closed' ? 'closed' : st === 'all' ? 'all' : '' });
  const btn = h('button.sec-t', { type: 'button', 'aria-expanded': String(st !== 'closed'), onclick: () => {
    const closed = el.classList.toggle('closed'); btn.setAttribute('aria-expanded', String(!closed));
    setSec(id, closed ? 'closed' : el.classList.contains('all') ? 'all' : ''); syncRows(); spy();
  } }, h('b', title), count ? h('span', String(count)) : null, h('i.chev', { 'aria-hidden': 'true' }));
  el.append(h('div.wrap', h('h2.sec-h', btn), h('div.sec-b', ...body)));
  return el;
}
function preview(list, n, what) {
  const items = [...list.children];
  if (items.length <= n) return list;
  // grids show whole rows: 4 cards at 2 or 4 columns, 6 at 3; lists show n rows
  const fit = () => {
    const cols = list.classList.contains('grid') && list.isConnected ? getComputedStyle(list).gridTemplateColumns.split(' ').length : 0;
    const k = cols ? cols * Math.ceil(n / cols) : n;
    items.forEach((x, i) => x.classList.toggle('fx', i >= k));
    toggle.parentElement && (toggle.parentElement.hidden = items.length <= k);
  };
  if (window.ResizeObserver) new ResizeObserver(() => requestAnimationFrame(() => list.isConnected && fit())).observe(list);   // the next frame: changing the list's height inside the observer is a loop WebKit reports as an error
  const toggle = h('button.btn.more-all', { type: 'button', onclick: () => {
    const sec = list.closest('section'), all = sec.classList.toggle('all');
    setSec(sec.id, all ? 'all' : ''); label(); syncRows();
    if (!all) sec.scrollIntoView({ block: 'start' });
  } });
  const label = () => { toggle.textContent = list.closest('section')?.classList.contains('all') ? 'Show less' : `Show more ${what}`; };
  setTimeout(() => { label(); fit(); }); label(); items.slice(n).forEach(x => x.classList.add('fx'));
  return [list, h('div.more-row', toggle)];
}
function openSec(id) {
  const el = id && document.getElementById(id); if (!el) return;
  const sec = el.closest('section') || el;
  if (sec.classList.contains('closed')) { sec.classList.remove('closed'); sec.querySelector('.sec-t')?.setAttribute('aria-expanded', 'true'); setSec(sec.id, ''); }
}

async function viewHome() {
  await loadSite();
  const s = S.site, st = s.settings;
  document.title = st.artist;
  const rel = s.playlists.filter(p => p.kind === 'release'), mx = s.playlists.filter(p => p.kind === 'mix'), pls = s.playlists.filter(p => !isRel(p));
  const listen = mediaItems(s.media, 'listen'), press = (s.media || []).filter(m => m.kind === 'press');
  /* the highlighted release. The artist's choice comes first (the setting home_pick, Admin → Sections): none at all, or
     one release for every visitor, as long as it is public and can be played; else, and by itself: a different one on each visit (never the one shown last time), kept for the whole visit so
     going back to the home page doesn't reshuffle it under you. It draws from what this visitor can play: the public
     releases, plus what is unlocked for them — superfan playlists for superfans, releases shared with a team member,
     and private links opened in this browser (those are only known here, so they are checked when picked). */
  const playable = p => p.playable ?? p.count;
  /* Mixes & Live: the ones uploaded here and the ones linked from elsewhere, one list, the newest first */
  const mixList = [...mx, ...listen].map((x, i) => [x, i]).sort((a, b) => (b[0].date || '0').localeCompare(a[0].date || '0') || a[1] - b[1]).map(x => x[0]);
  const unlocked = s.admin ? [] : [...s.playlists.filter(p => p.visibility === 'fan' && !p.locked), ...(s.shared || [])].filter(playable);
  const known = new Set([...s.playlists, ...(s.shared || [])].map(p => p.slug));
  const linked = s.admin ? [] : Object.keys(store.get('keys', {})).filter(sl => !known.has(sl)).map(sl => ({ id: 'k:' + sl, slug: sl, linked: true }));
  const pub = rel.filter(p => playable(p) && p.visibility === 'public' && p.cover);   // releases with a cover first, else anything public
  const pool2 = [...(pub.length ? pub : [...rel, ...mx, ...pls].filter(p => playable(p) && p.visibility === 'public')), ...unlocked, ...linked];
  const draw = () => {
    if (!pool2.some(p => p.id === S.featId)) {
      const last = store.get('lastFeat', ''), pick = pool2.filter(p => p.id !== last);
      S.featId = (pick.length ? pick : pool2)[Math.floor(Math.random() * (pick.length || pool2.length))]?.id;
      if (S.featId) store.set('lastFeat', S.featId);
    }
    return pool2.find(p => p.id === S.featId);
  };
  const chosen = st.home_pick && st.home_pick !== 'off' && s.playlists.find(p => p.id === st.home_pick && p.visibility === 'public' && playable(p));
  const feat = st.home_pick === 'off' ? null : chosen || draw();
  const up = s.shows.filter(x => x.date >= s.today), past = s.shows.filter(x => x.date < s.today).reverse();
  const sec = (id, title, count, ...body) => folding(id, title, count, body);
  const app = $('#app');
  const featEl = h('div');
  radio().catch(() => {});   // ready before the first press, so the play stays inside the tap (phones block sound started later)
  app.replaceChildren(...[  // empty sections are null; leave them out instead of printing "null"
    h('div.wrap.hero', h('div.hero-l', h('p.crumb', `${st.artist.toLowerCase()} / ${rel.length ? rel.length + ' releases' : 'music'}`),
      h('h1', st.tagline || st.artist),
      h('p.intro', introText(st)),   // the bio has its own section below; the card beside (or below) the hero leads to /why
      /* the next date, named as such, leads to the Live section (its tickets are there); with that section hidden it is text */
      up.length ? h(secOrder(st).includes('live') ? 'a.next' : 'p.next', { href: secOrder(st).includes('live') ? '#live' : null },
        h('span.eyebrow', 'Next live date'), ' ', h('span.next-d', h('span.mono', fmtDate(up[0].date)), ' ', `${up[0].city} — ${up[0].venue}`)) : null,
      [...rel, ...mx, ...pls].some(p => p.count && !p.locked && !p.teaser) ? h('div.hero-play',
        h('button.btn.shuf-all' + (PM.shuf ? '.on' : ''), { type: 'button', onclick: shuffleAll }, I('shuffle'), 'Shuffle all'),
        h('label.inline.mono', { title: 'Mixes and live sets from SoundCloud, Mixcloud and YouTube join the shuffle. On a locked phone they may not start by themselves.' },
          h('input', { type: 'checkbox', checked: PM.mixes, onchange: e => { PM.mixes = e.target.checked; store.set('pmMixes', PM.mixes); syncModes(); } }), 'with mixes')) : null),
      st.why !== 'off' && whyCard()),
    ...homeOrder(st, {
      music: h('div', { id: 'music' }, featEl,
      s.shared?.length ? sec('shared', 'Shared with you', s.shared.length, ex(h('div.grid.ex-grid', s.shared.map(card)), null, 'shared')) : null,
      rel.length ? sec('releases', 'Releases', rel.length, preview(h('div.grid', rel.map(card)), 4, 'releases')) : null,
      pls.length ? sec('playlists', 'Playlists', pls.length, preview(h('div.grid', pls.map(card)), 4, 'playlists')) : null),
      mixes: mixList.length ? sec('mixes', 'Mixes & Live', mixList.length, preview(h('div.tracks.media', mixList.map((x, i) => x.kind === 'mix' ? mixRow(x) : mediaRow(x, i, listen))), 4, 'mixes & sets')) : null,
      live: s.shows.length ? sec('live', 'Live', 0,
      up.length ? up.map(x => showRow(x)) : h('p.empty', 'No dates announced.'),
      past.length ? h('details', h('summary.mono', 'Past dates'),
        past.map((x, i) => [x.date.slice(0, 4) !== (past[i - 1]?.date || '').slice(0, 4) && h('h3.yr.mono', x.date.slice(0, 4)), showRow(x, true)])) : null) : null,
      press: press.length ? sec('press', 'Press', press.length, preview(h('div.tracks.press', press.map(m => h('a.row', { href: m.url, target: '_blank', rel: 'noopener' },
      h('span.d', fmtDate(m.date)), h('span.tt', h('b', m.title, m.artist && m.artist !== ART() && h('span.tag', m.artist)), h('i', m.by)), h('span.ic', I('out'))))), 4, 'articles')) : null,
      merch: s.merch.length ? sec('merch', 'Merch', 0, h('div.grid', s.merch.map(m => h('a.card', { href: m.url || '#', target: m.url ? '_blank' : null, rel: 'noopener' },
      h('img.cv', { src: cover(m.image, true) || art(m.title), 'data-art': m.image ? null : m.title, alt: '', loading: 'lazy' }), h('h3', m.title), h('div.meta', m.price))))) : null,
      bio: (st.bio || st.socials.length || st.contact) ? sec('bio', 'Bio', 0, h('div.split',
      h('div', st.bio && h('p.bio', st.bio), st.contact && h('div.contact', h('span.label', 'Booking & all enquiries'),
        st.contact_name && h('p.who', st.contact_name), h('a.btn.solid', { href: 'mailto:' + st.contact }, st.contact))),
      st.socials.length ? h('div', h('span.label', 'Elsewhere'), linkBtns(st.socials)) : null)) : null },
      sec('list', 'Mailing list', 0, h('div.split', h('div', mailingList()), modOn('promo') && h('div', h('span.label', 'For DJs, radio and press'), h('p.mut.small', 'Download promo releases after leaving feedback.'), h('button.btn', { onclick: () => openApply() }, 'Apply for promos'))))),
    !s.playlists.length && h('div.wrap', h('p.empty', s.admin ? 'Nothing here yet — open Admin to add music.' : 'Nothing here yet.'))].filter(Boolean));
  let p = null;
  for (let f = feat, tries = 0; f && !p && tries < 4; tries++) {   // a private link can have run out: then pick again
    p = await fetchPl(f.slug).catch(() => null);
    if (!p || p.locked || p.teaser || !p.tracks?.some(t => t.status === 'ready')) { p = null; if (pool2.includes(f)) pool2.splice(pool2.indexOf(f), 1); S.featId = null; f = draw(); }
  }
  if (p) {
    const ctx = ctxOf(p), only = p.visibility !== 'public';   // unlocked for this visitor: marked like elsewhere on the site
    /* Picked for you: what it is and Play sit next to the cover; a short look at the tracks below (one track too, so you
       see what you would play); a long release shows its first few. */
    const url = '/p/' + p.slug, first = p.tracks.find(t => t.status === 'ready'), FEAT_N = 6;
    const facts = [p.artist || st.artist, placeLine(p), p.label, p.catno, fmtDate(p.date)].filter(Boolean).join(' · ');
    /* A compilation or split lists every track in its written tracklist, but only the artist's are on the site: show the
       whole tracklist in order, the tracks that are here playable in their place, the rest greyed out. */
    const written = !chaptersOf(p) && String(p.tracklist || '').split('\n').map(l => l.replace(/^\s*\d+[.)]?\s+/, '').trim()).filter(Boolean);
    let rows;
    if (written && written.length > p.tracks.length) {
      const left = [...p.tracks];
      rows = written.map((l, i) => {
        const [who, what] = l.split(/\s+[–—-]\s+(.+)/), lc = x => String(x || '').toLowerCase().replace(/’/g, "'");
        let k = left.findIndex(t => lc(t.title) === lc(what || l));   // the exact title first, so "Sige" doesn't take "Sige (Name Remix)"
        if (k < 0) k = left.findIndex(t => t.title && lc(l).includes(lc(t.title)));
        if (k >= 0) { const t = left.splice(k, 1)[0]; return trackRow(t, i, p, ctx, { brief: true, sub: what ? who : '' }); }
        return h('div.row.off', h('span.n', String(i + 1).padStart(2, '0')), h('span.tt', h('b', what || l), what && h('i', who)));
      });
      rows.push(...left.map((t, i) => trackRow(t, written.length + i, p, ctx, { brief: true })));   // here but not in the written list
    } else if (p.tracks.length > 1 || (p.tracks.length && !chaptersOf(p))) rows = p.tracks.map((t, i) => trackRow(t, i, p, ctx, { brief: true }));
    const n = rows ? rows.length : p.tracks.length, here = p.tracks.filter(t => t.status === 'ready').length;
    const size = !n ? '' : n > p.tracks.length ? `${n} tracks · ${here} to play here`
      : n > 1 ? `${n} tracks · ${fmtTime(p.duration)}` : `1 track · ${fmtTime(p.tracks[0].duration)}`;
    /* a long list shows its first rows; a playable track further down (the artist's on a big compilation) still shows,
       after a gap, so the list never hides the one thing you can play */
    let shown = rows && rows.slice(0, FEAT_N);
    if (rows && rows.length > FEAT_N) {
      const late = rows.slice(FEAT_N).filter(r => !r.classList.contains('off'));
      if (late.length && !shown.some(r => !r.classList.contains('off'))) {
        const keep = late.slice(0, FEAT_N - 3);
        shown = [...rows.slice(0, FEAT_N - 1 - keep.length), h('div.row.off.gap', h('span.n', '···')), ...keep];
      }
    }
    const list = rows ? h('div.tracks', shown) : chaptersOf(p) ? tracklistEl(p) : null;
    const note = p.visibility === 'fan' ? 'superfans only' : p.viewer === 'link' ? 'on your private link' : only ? 'shared with you' : '';
    featEl.replaceWith(h('section', h('div.wrap', h('div.feat',
      h('a.f-cv', { href: url, tabindex: -1 }, h('img.cv', { src: coverOf(p), 'data-art': p.cover ? null : (p.title || p.id), alt: p.title })),
      h('div.f-hd', h('p.eyebrow', 'Picked for you', note && h('span.ex-note', ' · ' + note)), h('h2', h('a', { href: url }, p.title)), h('div.meta', facts), size && h('div.meta', size)),
      h('div.actions.f-act',
        first && (only ? x => ex(x, p, 'play') : x => x)(h('button.btn.solid', { onclick: () => playTrack(p.tracks, first, ctx) }, I('play'), 'Play')),
        p.shop && h('button.btn', { onclick: () => openBuy(p) }, p.shop.whole ? `Buy · ${eur(p.shop.whole.mp3)}` : 'Buy tracks'),
        h('a.btn', { href: url }, 'Open ' + KIND_WORD(p))),
      list && h('div.f-list', list, n > FEAT_N && h('a.f-more', { href: url }, `All ${n} tracks →`))))));
    syncRows();
  }
}

/* ------------------------------------------------------------ why this page exists */

/* Mycel's home: where a site without the invite form sends artists who want one, and where every site's footer
   (“Made with Mycel”, the same on all, not a setting) links to */
const MYCEL_URL = 'https://mycelhub.com';
const shopOn = () => S.site.settings.shop === 'on';
/* The way into /why from the home page: a card set on the hero's lines (label on the crumb's line, top level with the
   headline, bottom level with the last row on the left), with a mycelium growing on it (below). */
function whyCard() {
  const card = h('a.why-card', { href: '/why' }, h('span.wc-art', { 'aria-hidden': 'true' }),
    h('span.wc-txt', h('b', 'Why this page exists'), h('span.wc-sub', 'Free streams, downloads you own, no platform in between.'), h('span.wc-go', '→')));
  setTimeout(() => card.isConnected && mycelium(card, {   // once the hero is in the page (not rAF: that waits for a visible tab)
    zones: [['b', 0, 1], ['r', 0, 1], ['l', .45, 1]], food: { x0: .25, x1: .9, y0: .45, y1: .9 }, dim: '.wc-txt b, .wc-sub, .wc-go' }));   // in from the bottom, the right or the lower left: away from the words
  return h('div.why-col', h('span.wc-label', 'About this site'), card);
}

/* ------------------------------------------------------------ mycelium on the /why card
   The growth simulator itself is in static/mycelium.js (loaded before this file): mycColony() and the drawing
   helpers. Here it is put to use: on the /why card and the Mycel section (mycelium() below), in the Mycelium lab, and
   as the upload window's progress (upMyc()).
   The colony grows in from the card's edges, as if from the substrate around it. Behind the words it is drawn at a
   quarter of its strength, so the text stays readable.
   It grows while the card is in view; with reduced motion it appears fully grown.
   Hidden in it: rest the pointer on the card for a few seconds (or, on a touch screen, leave the card in view until a
   spore appears in its corner) and the Mycelium lab opens: this visit's seed and the simulator's controls. */
/* grow a colony on any element (the /why card, the Mycel section on /why). o.zones: the edge stretches it enters
   from; o.food: where its nutrient patches lie; o.dim: the text it grows faintly behind; o.quiet: parts of the host
   (text, form fields) where a resting pointer doesn't count towards the easter egg */
function mycelium(card, o = {}) {
  const base = h('canvas.wc-myc', { 'aria-hidden': 'true' }), tipsCv = h('canvas.wc-myc', { 'aria-hidden': 'true' });
  card.prepend(base, tipsCv);
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let C = null, grow = null, visible = false, W = 0, H = 0;
  const state = card._myc = { seed: myceliumSeed(), P: { ...MYC_DEFAULTS(), ...o.P } };   // o.P: this place's own defaults
  const grow0 = (fast = 0) => {
    grow?.stop();
    const r = card.getBoundingClientRect(); W = Math.round(r.width); H = Math.round(r.height);
    mycSize(base, W, H); mycSize(tipsCv, W, H);
    /* where the words are: each line of text as the browser lays it out (not the whole block, which runs the full
       width), and fields and buttons as their boxes */
    const dim = [];
    for (const e of o.dim ? card.querySelectorAll(o.dim) : []) {
      let rects;
      if (e.matches('input, textarea, select, button, .btn')) rects = [e.getBoundingClientRect()];
      else { const rg = document.createRange(); rg.selectNodeContents(e); rects = [...rg.getClientRects()]; }
      for (const b of rects) if (b.width > 1 && b.height > 1) dim.push({ x: b.left - r.left - 2, y: b.top - r.top - 1, w: b.width + 4, h: b.height + 2 });
    }
    C = state.C = mycColony(W, H, state.seed, state.P, dim, o.zones, o.food, o.most);
    grow = mycGrower(base, tipsCv, C, state.P, () => visible && card.isConnected);
    while (!C.done && C.steps < fast) C.step();
    if (still) grow.finish(); else { mycRedraw(base, tipsCv, C); grow.go(); }
  };
  state.regrow = (seed, P) => { state.seed = seed; state.P = { ...P }; grow0(); };
  grow0();
  const io = new IntersectionObserver(es => { visible = es[0].isIntersecting; if (!card.isConnected) return io.disconnect(); if (visible) grow.go(); });
  io.observe(card);
  new MutationObserver((m, mo) => { if (!card.isConnected) return mo.disconnect(); mycRedraw(base, tipsCv, C); })   // the other theme: redraw in its ink
    .observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  let rz = 0;
  new ResizeObserver(() => { clearTimeout(rz); rz = setTimeout(() => {
    if (!card.isConnected) return;
    const r = card.getBoundingClientRect();
    if (Math.abs(r.width - W) > 2 || Math.abs(r.height - H) > 2) grow0(C.steps);   // the same colony, regrown at once to where it was
  }, 250); }).observe(card);

  /* the easter egg: a pointer resting on the card for six seconds opens the lab; on touch screens, a spore appears
     in the card's corner once the card has sat still in view for a while */
  let dwell = 0, on = false;
  const start = () => { clearTimeout(dwell); dwell = setTimeout(() => card.isConnected && mycLab(card), 6000); };
  card.addEventListener('pointermove', e => {
    if (e.pointerType !== 'mouse') return;
    const ok = !(o.quiet && e.target.closest(o.quiet));   // over the text or a field: not resting on the mycelium
    if (ok && !on) { on = true; start(); } else if (!ok && on) { on = false; clearTimeout(dwell); }
  });
  card.addEventListener('pointerleave', () => { on = false; clearTimeout(dwell); });
  card.addEventListener('pointerdown', () => { on = false; clearTimeout(dwell); });
  card.addEventListener('keydown', () => { on = false; clearTimeout(dwell); });
  if (matchMedia('(hover: none)').matches) {
    const spore = h('button.wc-spore', { type: 'button', 'aria-label': 'Something is growing here', title: 'Something is growing here',
      onclick: e => { e.preventDefault(); e.stopPropagation(); mycLab(card); } });
    let idle = 0, seen = false;
    const arm = () => { clearTimeout(idle); if (seen && !spore.isConnected) idle = setTimeout(() => card.isConnected && seen && card.append(spore), 12000); };
    addEventListener('scroll', arm, { passive: true });
    new IntersectionObserver(es => { seen = es[0].isIntersecting; seen ? arm() : clearTimeout(idle); }).observe(card);
  }
}

/* the Mycelium lab: this visit's seed and the simulator's controls, with a colony to try them on.
   Wide screens: the colony and how it grows on the left, the controls in a column on the right. Narrow: stacked. */
const MYC_GROUPS = [['Growth', ['speed', 'humid']], ['Form', ['angle', 'unit', 'avoid', 'fuse']], ['Place', ['entries', 'patches']]];
function mycLab(card) {
  if (!$('#modal').hidden) return;
  const st = card._myc; if (!st) return;
  let seed = st.seed, P = { ...st.P };
  const base = h('canvas.lab-cv'), tipsCv = h('canvas.lab-cv'), stage = h('div.lab-stage', base, tipsCv);
  const seedIn = h('input.lab-seed', { type: 'text', inputMode: 'numeric', value: String(seed), 'aria-label': 'Seed', spellcheck: false });
  let C = null, grow = null;
  const run = () => {
    grow?.stop();
    const W = Math.round(stage.clientWidth) || 560, H = Math.round(stage.clientHeight) || Math.round(W * .62);
    mycSize(base, W, H); mycSize(tipsCv, W, H);
    C = mycColony(W, H, seed, P, []); grow = mycGrower(base, tipsCv, C, P, () => stage.isConnected);
    mycRedraw(base, tipsCv, C);
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) grow.finish(); else grow.go();
  };
  let t = 0; const soon = () => { clearTimeout(t); t = setTimeout(run, 120); };
  const knob = {};
  for (const [k, label, min, max, stp, fmt] of MYC_KNOBS) {
    const out = h('output', fmt(P[k]));
    const inp = h('input', { type: 'range', min, max, step: stp, value: P[k], 'aria-label': label,
      oninput: () => { P[k] = +inp.value; out.textContent = fmt(P[k]); if (k !== 'speed') soon(); } });
    knob[k] = { el: h('label.lab-k', h('span.lab-kl', h('span', label), out), inp), inp, out, fmt };
  }
  const setSeed = v => { seed = (Number(v) >>> 0) || 1; seedIn.value = String(seed); run(); };
  seedIn.onchange = () => setSeed(seedIn.value.replace(/\D/g, ''));
  const defaults = () => { P = MYC_DEFAULTS(); for (const k in knob) { knob[k].inp.value = P[k]; knob[k].out.textContent = knob[k].fmt(P[k]); } run(); };
  const group = (title, ...kids) => h('section.lab-g' + (kids.flat().length === 2 ? '.pair' : ''), h('h3', title), ...kids);   // two controls: side by side on wide screens
  openModal(h('div.lab',
    h('header.lab-hd', h('p.eyebrow', 'You found it'), h('h2', 'Mycelium lab'),
      h('p.lab-intro', 'The colony you were resting on grew from this seed: a random number mixed with what your browser knows about this visit (local time, time zone, language, screen). Nothing of it left your browser. The same seed with the same settings always grows the same colony.')),
    h('div.lab-body',
      h('div.lab-view', stage,
        h('p.lab-note', 'It grows only at the tips, which steer away from mycelium they sense ahead of them (the Neighbour-Sensing model). After each growth unit of hypha a branch forms behind the tip, at the branch angle; branches start slowly and stay thinner. On nutrient patches it branches densely, between them it explores. Older hyphae fuse with tips that meet them. Humidity follows your clock: damp before dawn, dry in the afternoon.')),
      h('div.lab-ctl',
        group('Seed', h('div.lab-seedrow', seedIn,
          h('button.btn', { type: 'button', onclick: () => setSeed(crypto.getRandomValues(new Uint32Array(1))[0]) }, 'New'),
          h('button.btn', { type: 'button', onclick: run }, 'Regrow'))),
        MYC_GROUPS.map(([title, keys]) => group(title, keys.map(k => knob[k].el))),
        h('div.lab-act',
          h('button.btn.solid', { type: 'button', onclick: () => { st.regrow(seed, P); closeModal(); } }, 'Grow it there'),
          h('button.btn', { type: 'button', onclick: defaults }, 'Defaults'))))));
  $('#modal .sheet').classList.add('sheet-lab');
  requestAnimationFrame(run);
}

/* the line under the tagline: the site's own text, or the deal in two or three sentences */
const introText = st => st.intro?.trim() || ['Everything I’ve released streams here, free and in full. No account, no ads, no algorithm picking what you hear next.',
  shopOn() && 'If something stays with you, buy the download and it’s yours.', modOn('superfan') && 'Superfans get the unreleased tracks.'].filter(Boolean).join(' ');

/* The page that says why the site exists: the deal for listeners, the toolbox behind it, and Mycel. Each part of the
   toolbox comes with a screenshot (demo data) that slides in as it scrolls into view; parts whose module is off are left out. */
function viewWhy() {
  const st = S.site.settings;
  document.title = 'Why this page exists – ' + st.artist;
  /* screenshots are taken at 2x and shown at half size, so they stay sharp on high-resolution screens. Each comes in a
     dark and a light version; CSS shows the one for the current theme, and a hidden lazy image is never downloaded. */
  const shot = (name, alt, w, ht) => h('figure.shot', ['', '-light'].map(v => h('img.sh' + (v ? '-l' : '-d'),
    { src: `/static/why/${name}${v}.jpg`, alt, width: w / 2, height: ht / 2, loading: 'lazy', decoding: 'async' })));
  let n = 0;
  const row = (title, body, img) => h('section.w-row' + (n % 2 ? '.flip' : ''), h('div.w-txt.rv-t', h('p.eyebrow', String(++n).padStart(2, '0')), h('h3', title), ...[body].flat().map(t => h('p', t))),
    img && h('div.w-img.rv' + (n % 2 ? '' : '.from-l'), img));
  const deal = [
    row('Free and in full', 'Every release, every track, as often as you like. No ads, and nobody but me sees what you play.', shot('listen', 'A release with its tracks, Play, Buy and prices', 1528, 1022)),
    shopOn() && row('Buy it, own it', ['MP3 or lossless: FLAC, WAV or AIFF. The file is yours, and it doesn’t disappear when a licence runs out or a platform changes its mind.',
      'The money comes straight to me, and you can pay more than the price if you want to.'], shot('buy', 'The buy dialog: release or single track, format, your price', 1040, 1400)),
    modOn('superfan') && row('Hear it first', 'There’s a superfan pass: twelve months of the music that isn’t out yet, streaming here before anyone else hears it. With a chat with me and the other superfans.',
      shot('fans', 'A superfan playlist of sketches, with the superfan chat below', 1528, 1648))];
  let panel = null;
  $('#app').replaceChildren(h('div.why',
    h('header.wrap.w-hero', h('p.eyebrow', 'Why this page exists'), h('div.w-hero-g', h('h1.rv-t', 'A stream pays almost nothing. So here, it’s free.'), h('div.w-hero-r',
      h('p.w-lead.rv-t', 'On Spotify, Apple Music, YouTube, Amazon or Deezer, a stream pays an artist a fraction of a cent. Spotify doesn’t pay at all for a track with fewer than 1,000 streams a year. For music like mine that’s close enough to nothing that I’d rather just give it to you.'),
      h('div.actions', h('a.btn.solid', { href: '/' }, I('play'), 'Start listening'), h('a.btn', { href: MYCEL_URL, target: '_blank', rel: 'noopener' }, 'Want a page like this?'))))),
    h('div.wrap.w-part', h('h2.w-h', 'The deal'), deal.filter(Boolean)),
    h('div.wrap.w-quote.rv-t', h('p', 'None of this depends on a platform. If a service shuts down tomorrow, this page is still here, and so is everything on it.')),
    h('section.wrap.w-mycel', { id: 'mycel' }, panel = h('div.w-mycel-in',
      h('p.eyebrow', 'Mycel'), h('h2', 'This page runs on Mycel'),
      h('p', 'Mycel is named after mycelium: lots of separate roots, one network underneath. Every artist runs their own site, with their own music, buyers and mailing list, and no platform in the middle.'),
      h('a.btn', { href: MYCEL_URL, target: '_blank', rel: 'noopener' }, 'Want a page like this?')))));
  /* the same mycelium as on the home page's card, here growing in from the right, beside the text
     (resting the pointer on it, not on the text, opens the lab) */
  setTimeout(() => panel?.isConnected && mycelium(panel, { zones: [['r', 0, 1], ['t', .55, 1], ['b', .55, 1]], food: { x0: .6, x1: .92, y0: .1, y1: .9 }, P: { entries: 3 }, most: 30000,
    dim: '.w-mycel-in > p, .w-mycel-in > h2, .w-mycel-in > .btn', quiet: 'p, h2, a' }));
  /* slide in as they scroll into view; with reduced motion the CSS shows everything at once */
  const io = 'IntersectionObserver' in window && new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { rootMargin: '0px 0px -12% 0px' });
  document.querySelectorAll('.why .rv, .why .rv-t').forEach(el => io ? io.observe(el) : el.classList.add('in'));
}

/* ------------------------------------------------------------ playlist page */

const metaLine = p => [p.kind === 'release' ? 'Release' : p.kind === 'mix' ? 'Mix' : 'Playlist', placeLine(p), p.label, p.catno, fmtDate(p.date)].filter(Boolean).join(' · ');
/* The private link for a release: the one in the address if that release's page is open, else the one remembered. The
   player also asks for releases that are not on the page; they must not take over the link in the address. */
const onPage = slug => { try { return decodeURIComponent(location.pathname).replace(/\/$/, '') === '/p/' + slug; } catch { return false; } };
const keyOf = slug => { const k = onPage(slug) && new URLSearchParams(location.search).get('k'); const ks = store.get('keys', {}); if (k) { ks[slug] = k; store.set('keys', ks); } return ks[slug]; };
const qsOf = slug => { const q = new URLSearchParams(); const k = keyOf(slug), g = store.get('grants', {})[slug]; if (k) { q.set('k', k); q.set('d', devId()); } if (g) q.set('g', g); return q; };
const ctxOf = p => ({ title: p.title, artist: p.artist, cover: p.cover, id: p.id, slug: p.slug, href: '/p/' + p.slug + (keyOf(p.slug) ? '?k=' + keyOf(p.slug) : ''), chapters: chaptersOf(p) });
/* the stream names the playlist it plays from (and the private link, if any) so the server can check access */
function streamUrl(t) { const slug = Q.ctx?.slug, q = slug ? qsOf(slug) : new URLSearchParams(); if (slug) q.set('p', slug); q.delete('d'); const qs = q.toString(); return '/media/s/' + t.id + (qs ? '?' + qs : ''); }
/* a random id for this browser, sent only together with a private link, so the sender can see on how many devices it is open */
const devId = () => { let d = store.get('dev', ''); if (!d) { d = Array.from(crypto.getRandomValues(new Uint8Array(12)), b => b.toString(16).padStart(2, '0')).join(''); store.set('dev', d); } return d; };
const curFmt = () => store.get('fmt', 'flac');
function dlUrl(p, t) { const q = qsOf(p.slug), f = curFmt(); q.set('p', p.slug); q.set('fmt', t ? (t.formats.includes(f) ? f : 'mp3') : (f === 'mp3' ? 'mp3' : 'flac')); return (t ? '/dl/' + t.id : '/dl/zip') + '?' + q; }
const FMT = { flac: 'FLAC', wav: 'WAV', aiff: 'AIFF', mp3: 'MP3 320' };
/* the format the artist uploaded, sent as that file: a kept original (A8), or an uploaded FLAC or MP3 */
const isOrig = (t, f) => (t.orig ? t.orig === f : ['flac', 'mp3'].includes(t.ext) && t.ext === f);
/* the release as a zip of originals: only when every track with lossless audio has its original in the same format → 'wav', 'aiff' or null */
const origZip = tracks => { const ll = tracks.filter(t => t.formats.includes('flac')), o = ll[0]?.orig; return o && ll.every(t => t.orig === o) ? o : null; };
/* what the WAV or AIFF of these tracks is: the artist's own files, made here from the FLAC, or some of each */
function pcmNote(tracks, f) {
  const ll = tracks.filter(t => t.formats.includes('flac')), n = ll.filter(t => t.orig === f).length;
  return !['wav', 'aiff'].includes(f) ? '' : n && n === ll.length ? `${FMT[f]} comes as the original file, straight from the site.`
    : n ? `${FMT[f]} comes as the original file where there is one, else it is made in your browser from the FLAC — the same audio, bit for bit.`
    : `${FMT[f]} is made in your browser from the FLAC — the same audio, bit for bit.`;
}

/* A track that is here as MP3 only comes as MP3 whatever format is chosen. That is said: at its arrow, when it is pressed, and
   with a count under the format. mp3Slot(): the words beside the arrow, with the same room kept in every row of the list. */
const mp3Only = t => !t.formats.includes('flac'), MP3_ONLY = 'This track is here as MP3 only';
const mp3Mixed = tracks => tracks.some(mp3Only) && !tracks.every(mp3Only);
const mp3Slot = t => h('small.dl-only' + (mp3Only(t) ? '' : '.no'), { hidden: curFmt() === 'mp3', 'aria-hidden': mp3Only(t) ? null : 'true' }, 'MP3 only');
const mp3Note = (tracks, f) => { const n = tracks.filter(mp3Only).length; return !n || f === 'mp3' ? '' : n === tracks.length ? `${n === 1 ? 'This track is' : 'These tracks are'} here as MP3 only.` : `${n} of ${tracks.length} tracks ${n === 1 ? 'has' : 'have'} no lossless file here and ${n === 1 ? 'comes' : 'come'} as MP3, in the zip too.`; };

/* a replaced track is flagged for three weeks, so listeners see what changed (not on the first upload) */
const isNew = t => t.audio_at && t.audio_at - (t.created || t.audio_at) > 3600 && Date.now() / 1000 - t.audio_at < 21 * 86400;
/* "(Name Remix)" after the title when a remixer is set and the title does not already name them */
const rmx = t => t.remixer && !(t.title || '').toLowerCase().includes(t.remixer.toLowerCase()) ? `(${t.remixer} Remix)` : '';
/* Everything a track can be shared as, in one menu behind the Share icon of its row. What does not apply to this person
   or this release is left out; with nothing left there is no icon. The link to a track is its release's address with
   ?play=<track>, which opens the release there, marks the track and starts nothing (viewPlaylist). */
const canPrivate = (t, p) => !p.teaser && (S.site.admin || p.member?.rights.share);
function shareBtn(t, p, o = {}) {
  const pub = p.visibility === 'public' && !p.locked && !p.teaser;
  const items = [pub && { value: 'copy', label: 'Copy link', sub: 'Opens the release at this track' },
    canStory(t, p) && { value: 'story', label: 'Story video…', sub: 'For stories, Reels, Shorts and TikTok' },
    canPrivate(t, p) && { value: 'private', label: 'Private link…', sub: 'Opens only this track' }].filter(Boolean);
  if (!items.length) return null;
  const pick = { copy: b => copyText(`${location.origin}/p/${p.slug}?play=${t.id}`, 'Link to this track', b), story: () => storyVideo(t, p), private: () => shareTrack(t, p) };
  return exIc(p, o.edit || pub ? '' : 'share', 'button.ic', { type: 'button', title: 'Share', 'aria-label': `Share “${t.title}”`, 'aria-haspopup': 'menu', 'aria-expanded': 'false',
    onclick: e => { const b = e.currentTarget; openList(b, { menu: `Share “${t.title}”`, items, pick: x => pick[x.value](b) }); } }, I('share'));
}
function trackRow(t, i, p, ctx, o = {}) {
  const sub = [t.artist && t.artist !== p.artist ? t.artist : '', t.bpm && t.bpm + ' BPM', t.key].filter(Boolean).join(' · ');
  const off = t.status !== 'ready', why = off && (S.site.admin ? t.status : 'not streamable');   // no audio on the site (yet)
  if (o.brief) return h('div.row' + (off ? '.off' : ''), { 'data-tid': t.id, onclick: e => { if (!e.target.closest('button,a')) playTrack(p.tracks, t, ctx); } },
    h('span.n', String(i + 1).padStart(2, '0')),
    h('span.tt', h('b', t.title, rmx(t) && h('span.rmx', ' ' + rmx(t))), (why || o.sub) && h('i', [why, o.sub].filter(Boolean).join(' · '))),
    h('span.d', t.duration ? fmtTime(t.duration) : ''),
    h('span.ops', trackBuy(p, t),
      h('button.ic', { title: 'Details', onclick: () => openTrack(t, p, true) }, I('more'))));   // these short rows have no Share icon, so Details keeps the story video
  return h('div.row' + (off ? '.off' : ''), { 'data-tid': t.id, onclick: e => { if (!e.target.closest('button,a,.grip,input,label')) playTrack(p.tracks, t, ctx); } },
    (o.edit || o.own) && h('span.grip', { title: 'Drag to reorder' }, I('grip')),
    h('span.n', String(i + 1).padStart(2, '0')),
    h('span.tt', h('b', t.title, rmx(t) && h('span.rmx', ' ' + rmx(t)), t.stage && h('span.tag' + (/pre|idea|sketch|wip|demo/i.test(t.stage) ? '.hot' : ''), t.stage),
      T.slug === p.slug && T.team && h('span.tag.vt', { 'data-tid': t.id, hidden: !tally(t.id) }, tally(t.id))),
      t.notes && h('i.note', ...linkify(t.notes)),   // track notes: on every playlist, for everyone
      (sub || isNew(t) || why) && h('i', [why, sub, isNew(t) && `new version ${fmtDate(new Date(t.audio_at * 1000).toISOString())}`].filter(Boolean).join(' · '))),
    h('span.d', t.duration ? fmtTime(t.duration) : ''),
    h('span.ops',
      !o.edit && modOn('chat') && T.slug === p.slug && (T.team || S.site.admin) && exIc(p, 'chat', 'button.ic.chat-b', { title: 'Team chat about this track', onclick: () => openThread(p, t) },
        I('note'), h('small.chat-n-c', { 'data-tid': t.id }, String(T.msgs.filter(m => m.track_id === t.id).length || ''))),
      !o.edit && trackBuy(p, t),
      !o.edit && S.site.admin && !p.teaser && exIc(p, 'move', 'button.ic', { title: 'Move or copy to another release or playlist', onclick: () => moveCopy([t], p, move => move && route()) }, I('plus')),
      !o.edit && p.member?.rights.playlists && !o.own && exIc(p, 'add', 'button.ic', { title: 'Add to one of your playlists', onclick: () => addToList(t) }, I('plus')),
      o.own && h('button.ic', { title: 'Take it out of this playlist', onclick: async () => { try { await api('team/playlist/' + p.id, { remove: t.id }); toast(`Took out “${t.title}”`); route(); } catch (e) { toast(e.message); } } }, I('minus')),
      shareBtn(t, p, o),
      h('button.ic', { title: 'Details', onclick: () => openTrack(t, p) }, I(o.edit ? 'edit' : 'more')),
      p.can_download && !o.edit && t.status === 'ready' && exIc(p, p.download === 'free' ? '' : 'download', 'a.ic' + (mp3Mixed(p.tracks || []) ? '.dl-w' : ''), { href: dlUrl(p, t), title: 'Download', onclick: e => { e.currentTarget.href = dlUrl(p, t); } }, mp3Mixed(p.tracks || []) && mp3Slot(t), I('down')),
      o.edit && h('button.ic', { title: 'Remove from playlist', onclick: o.remove }, I('close'))));
}

function sortable(list, done, row = '.row', key = 'tid') {   // row: what one line of the list is; key: its data-* that names it
  let drag = null;
  list.addEventListener('pointerdown', e => {
    const g = e.target.closest('.grip'); if (!g) return;
    drag = g.closest(row); drag.classList.add('dragging'); e.preventDefault();
    try { list.setPointerCapture(e.pointerId); } catch {}  // capture on the list: the row itself is re-inserted while dragging, which would drop it
  });
  list.addEventListener('pointermove', e => {
    if (!drag) return;
    const rows = [...list.querySelectorAll(row)].filter(r => r !== drag);
    const next = rows.find(r => { const b = r.getBoundingClientRect(); return e.clientY < b.top + b.height / 2; });
    if (next) { if (next !== drag.nextElementSibling) list.insertBefore(drag, next); } else if (list.lastElementChild !== drag) list.append(drag);
  });
  const end = () => { if (!drag) return; drag.classList.remove('dragging'); drag = null; done([...list.querySelectorAll(row)].map(r => r.dataset[key])); };
  list.addEventListener('pointerup', end); list.addEventListener('pointercancel', end); list.addEventListener('lostpointercapture', end);
}

/* Covers: the browser makes a 1400px and a 480px JPEG and stores both, then links them. On a phone that is converting
   music at the same time, memory is short (iPhone, 2 Dec 2026: "Uploading image", then nothing). So the picture is read
   once for both sizes, every canvas and the decoded picture are let go at once (Safari counts them until they are
   collected), and each step has a time limit: it ends in a message and "Try again", never in silence. */
const IMG_MEM = 'Not enough free memory for the picture right now. Try again, or choose a smaller picture.';
const IMG_NET = 'The picture could not be sent: the connection is slow or lost. Try again.';
const inTime = (p, ms, msg) => { let t; return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(new Error(msg)), ms); })]).finally(() => clearTimeout(t)); };
const canvasFree = c => { if (c) c.width = c.height = 0; };
async function readImage(file) {
  if (!file) throw new Error('No picture was chosen.');
  try { return await inTime(createImageBitmap(file), 20000, IMG_MEM); }
  catch (e) {
    if (e.message === IMG_MEM) throw e;
    const u = URL.createObjectURL(file), img = new Image();   // some pictures only an <img> can read
    img.src = u;
    try { await inTime(img.decode(), 20000, IMG_MEM); return img; }
    catch (e2) { throw e2.message === IMG_MEM ? e2 : new Error('Can’t read this image here — use JPG, PNG or WebP (not TIFF)'); }
    finally { URL.revokeObjectURL(u); }
  }
}
async function canvasJpeg(c, q) {
  const b = await inTime(new Promise(r => c.toBlob(r, 'image/jpeg', q)), 20000, IMG_MEM);
  if (!b) throw new Error(IMG_MEM);
  return b;
}
async function jpegOf(src, max) {   // src: a picture already read
  const k = Math.min(1, max / Math.max(src.width, src.height));
  const c = h('canvas', { width: Math.max(1, Math.round(src.width * k)), height: Math.max(1, Math.round(src.height * k)) });
  let out = null;
  try {
    const g = c.getContext('2d');
    if (!g) throw new Error(IMG_MEM);
    g.drawImage(src, 0, 0, c.width, c.height);
    // JPEG has no transparency (see-through parts would turn black). For a logo on a transparent background, put it on
    // paper: light paper under a dark logo, dark under a light one, so it reads in both site themes.
    const px = g.getImageData(0, 0, c.width, c.height).data;
    let clear = 0, lum = 0, solid = 0;
    for (let i = 0; i < px.length; i += 16) {
      if (px[i + 3] < 250) clear++;
      if (px[i + 3] > 128) { solid++; lum += 0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2]; }
    }
    if (clear <= px.length / 16 * 0.02) return await canvasJpeg(c, 0.88);
    const side = Math.min(max, Math.round(Math.max(c.width, c.height) * 1.3));   // square, with a margin round the logo
    out = h('canvas', { width: side, height: side });
    const o = out.getContext('2d');
    if (!o) throw new Error(IMG_MEM);
    o.fillStyle = solid && lum / solid > 140 ? '#121311' : '#e9e8e0';   // the site's dark / light background
    o.fillRect(0, 0, side, side);
    const f = side / 1.3 / Math.max(c.width, c.height), w = c.width * f, hh = c.height * f;
    o.drawImage(c, (side - w) / 2, (side - hh) / 2, w, hh);
    return await canvasJpeg(out, 0.9);
  } finally { canvasFree(c); canvasFree(out); }
}
async function jpeg(file, max) { const src = await readImage(file); try { return await jpegOf(src, max); } finally { src.close?.(); } }
/* one PUT of a picture: a time limit, and one more try after a lost connection */
async function putImage(url, body) {
  for (let tries = 0; ; tries++) {
    const ac = new AbortController(), t = setTimeout(() => ac.abort(), 90000);
    let r;
    try { r = await fetch(url, { method: 'PUT', headers: { 'X-Site': '1' }, body, signal: ac.signal }); }
    catch { if (tries) throw new Error(IMG_NET); await new Promise(ok => setTimeout(ok, 1500)); continue; }
    finally { clearTimeout(t); }
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'Upload failed');
    return;
  }
}
async function uploadCover(kind, id, file, say) {
  const name = Array.from(crypto.getRandomValues(new Uint8Array(8)), b => 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_'[b & 63]).join('');
  say?.('Preparing the picture…');
  const src = await readImage(file);
  let big, small;
  try { big = await jpegOf(src, 1400); small = await jpegOf(src, 480); } finally { src.close?.(); }
  say?.('Sending the picture…');
  await putImage(`/api/admin/img/${name}.jpg`, big);
  await putImage(`/api/admin/img/${name}_s.jpg`, small);
  return (await api('admin/cover', { kind, id, name })).cover;
}
/* Choose a picture and make it the cover. o.say(text, retry) shows how it goes (default: a toast, with "Try again" after
   a failure); o.wait is a promise to wait for first; o.busy(true|false) while it runs. */
function pickImage(url, after, o = {}) {
  const [kind, id] = url.split('/').slice(-2);
  const say = o.say || ((t, retry) => toast(t, retry && { label: 'Try again', run: retry }));
  document.querySelector('input[data-pick]')?.remove();
  // on the page until a picture is chosen: Safari can lose the choice of an input that is on no page
  const i = h('input', { type: 'file', accept: 'image/*', hidden: true, 'data-pick': '' });
  const send = async file => {
    o.busy?.(true);
    try { await o.wait; after(await uploadCover(kind, id, file, t => say(t))); }
    catch (e) { say(e.message || 'Upload failed', () => send(file)); }
    finally { o.busy?.(false); }
  };
  i.addEventListener('cancel', () => i.remove());
  i.onchange = () => { const f = i.files[0]; i.remove(); if (f) send(f); };
  document.body.append(i);
  i.click();
}
/* Bulk covers: drop many images, each is matched to a release by its file name (cat. no., title or page name); check, then upload. */
const norm = x => String(x || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '');
function guessRelease(name, pls) {
  const n = norm(name.replace(/\.[^.]+$/, ''));
  let best = null, score = 0;
  for (const p of pls) for (const k of [p.catno, p.slug, p.title]) {
    const v = norm(k);
    if (v.length >= 3 && n.includes(v) && v.length > score) { best = p; score = v.length; }
  }
  return best;
}
function coverBatch(pls, done) {
  const items = [], rows = h('div.list'), msg = h('div.msg'), send = h('button.btn.solid', { hidden: true });
  const input = h('input', { type: 'file', multiple: true, accept: 'image/*', hidden: true });
  const update = () => { const n = items.filter(i => i.sel.value).length; send.hidden = !items.length; send.disabled = !n; send.textContent = `Upload ${n} cover${n === 1 ? '' : 's'}`; };
  const addFiles = files => {
    for (const f of files) {
      if (!/^image\//.test(f.type) && !/\.(jpe?g|png|webp|gif|tiff?)$/i.test(f.name)) continue;
      const sel = select({ onchange: update, 'aria-label': `Release for ${f.name}`, value: guessRelease(f.name, pls)?.id || '' }, [['', '— skip —'], ...pls.map(p => plOpt(p, { sub: p.catno }))]);
      const it = { f, sel };
      it.row = h('div', h('img.fit', { src: URL.createObjectURL(f), width: 40, height: 40, alt: '' }),
        h('div.g', h('b', f.name), h('small', sel.value ? 'matched by file name — check it' : 'no match — pick a release')),
        sel, h('button.ic', { title: 'Remove', onclick: () => { items.splice(items.indexOf(it), 1); it.row.remove(); update(); } }, I('close')));
      items.push(it);
      rows.append(it.row);
    }
    update();
  };
  send.onclick = async () => {
    send.disabled = true;
    let ok = 0;
    for (const it of items.filter(i => i.sel.value)) {
      msg.textContent = `Uploading ${it.f.name}…`;
      try {
        await uploadCover('playlist', it.sel.value, it.f);
        ok++; it.row.remove(); items.splice(items.indexOf(it), 1);
      } catch (e) { it.row.querySelector('small').textContent = e.message; }
    }
    msg.textContent = `${ok} cover${ok === 1 ? '' : 's'} saved.`;
    update();
    if (ok) setTimeout(done, 900);
  };
  input.onchange = () => { addFiles(input.files); input.value = ''; };
  const z = h('div.drop', { onclick: () => input.click() }, 'Drop cover images here, or click to pick several. Each one is matched to a release by its file name (title or catalogue number).', input);
  z.ondragover = e => { e.preventDefault(); z.classList.add('over'); };
  z.ondragleave = () => z.classList.remove('over');
  z.ondrop = e => { e.preventDefault(); z.classList.remove('over'); addFiles(e.dataTransfer.files); };
  return h('div', z, rows, h('div.actions', send), msg);
}
/* the editor of a release or playlist: the laptop tool is the other way in, said quietly */
const syncHint = () => h('p.msg', 'You can also upload from your laptop with the sync tool: ', h('code', 'python3 tools/mycel.py sync'), '. Its tracks land in your library, and you add them here with Add from library.');

/* The admin's settings pages and Shop: a field saves itself when you leave it (a menu when you pick something). Saves run one
   after another, so the last change wins. st: the settings as saved. o.get: the value to save; o.check: false or a
   message refuses it and the old value comes back (it may ask first), then o.back runs; o.after: runs once it is saved. If saving fails,
   what you typed stays, the field is marked and can be tried again. */
function autoSave(el, st, key, o = {}) {
  let kept = el.value;
  const run = async () => {
    const shown = el.value, v = o.get ? o.get() : shown;
    const fine = o.check ? await o.check(v) : true;
    if (fine !== true) { if (el.value === shown) { el.value = kept; o.back?.(); } el.removeAttribute('aria-invalid'); if (fine) toast(fine); return; }
    try {
      await api('admin/settings', { [key]: v });
      st[key] = v; kept = shown; el.removeAttribute('aria-invalid'); toast(o.say ? o.say(v) : 'Saved');
    } catch (e) { el.setAttribute('aria-invalid', 'true'); return toast(`Not saved: ${e.message}`, { label: 'Try again', run: save }); }
    await loadSite().catch(() => {}); await o.after?.();
  };
  const save = () => S.saves = (S.saves || Promise.resolve()).then(run).catch(e => toast(e.message));
  el.dataset.set = key;
  el.addEventListener('input', () => { el.dataset.typed = ''; });
  el.addEventListener('change', () => { delete el.dataset.typed; save(); });
  return el;
}

function fld(label, obj, key, save, o = {}) {
  const el = o.opts ? select(o.opts) : h(o.area ? 'textarea' : 'input', { placeholder: o.ph });
  if (!o.area && !o.opts) el.type = o.type || 'text';
  el.value = o.get ? o.get(obj[key]) : obj[key] ?? '';
  if (o.rows) el.rows = o.rows;
  const put = async v => {
    S.dirty = true;
    const pending = S.pending = save({ [key]: v }, key);
    try { await pending; obj[key] = v; toast('Saved'); } catch (e) { toast(e.message); }
  };
  el.onchange = async () => {   // o.check(value) → false: not saved, the field goes back to what it was
    if (o.check && !await o.check(el.value)) { el.value = o.get ? o.get(obj[key]) : obj[key] ?? ''; return; }
    put(o.set ? o.set(el.value) : el.value);
  };
  const note = o.date && dateField(el, obj[key], put);
  return Object.assign(h('label.f', h('span', label), el), { note });   // note: for a date, put below the row it is in
}

/* the country of a mix's place: the site's own list (select()), names from the browser, found by name or code */
const countryOpts = () => [['', 'None'], ...S.places.COUNTRIES.map(c => ({ value: c, label: S.places.countryName(c), sub: c })).sort((a, b) => a.label.localeCompare(b.label))];
/* A mix's place in its editor: the party or night, where it was recorded, its city and country. A mix from before these
   fields (label_unsure) asks once what the text in its Label is: one click puts it into its own field, or leaves it as
   the label. Nothing is moved without that click. save: the editor's; the Label field saves through the one returned. */
function placeFlds(p, save) {
  const vc = !p.venue_city && S.places.venueCity(p.label);   // "Club, City" in one text: the venue answer puts each in its field
  const ask = p.label_unsure && p.label ? h('div.f-ask', { role: 'group', 'aria-label': 'What the label is' },
    h('span', 'Mixes used to keep where they were recorded in Label. Is ', h('b', `“${p.label}”`), ' the venue, the party or a record label?'),
    ...[['venue', vc ? 'It’s the venue and city' : 'It’s the venue', vc ? 'Moved to Recorded at and City' : 'Moved to Recorded at'], ['event', 'It’s the party', 'Moved to Party or night'], ['', 'It’s a label', 'Kept as the label']].map(([k, t, done]) =>
      h('button.btn.sm', { type: 'button', onclick: async () => {
        try { await save(k ? { ...(k === 'venue' && vc ? vc : { [k]: p.label }), label: '', place_ask: 0 } : { place_ask: 0 }); toast(done); await loadSite(); route(); } catch (e) { toast(e.message); } } }, t))) : null;
  const saveAsk = async (body, key) => { const r = await save(body, key); if (['label', 'event', 'venue'].includes(key)) ask?.remove(); return r; };   // writing one yourself answers it too
  return { ask, save: saveAsk, rows: [h('div.two', fld('Party or night', p, 'event', saveAsk), fld('Recorded at', p, 'venue', saveAsk, { ph: 'Club or place' })),
    h('div.two', fld('City', p, 'venue_city', save), fld('Country', p, 'venue_country', save, { opts: countryOpts() }))] };
}

async function fetchPl(slug) { return api('p/' + encodeURIComponent(slug) + '?' + qsOf(slug)); }

async function viewPlaylist(slug) {
  const p = S.pl = await fetchPl(slug);
  if (p.moved) return go(`/p/${p.moved}?k=${encodeURIComponent(keyOf(slug) || '')}`, true);   // an old one-track page, now a track link on its release
  if (p.stale_key) { const ks = store.get('keys', {}); delete ks[slug]; store.set('keys', ks); if (new URLSearchParams(location.search).get('k')) history.replaceState(history.state, '', '/p/' + slug); }
  if (p.locked) return viewLocked(p);
  if (p.teaser) return viewTeaser(p);
  await loadThread(p.slug);
  if (!S.site.admin) S.edit = false;
  document.title = `${p.title} – ${p.artist || S.site.settings.artist}`;
  const ctx = ctxOf(p), edit = S.edit, admin = S.site.admin;
  const save = async (body, key) => { const r = await api('admin/playlist/' + p.id, body); if (r.slug !== p.slug) { const ks = store.get('keys', {}); ks[r.slug] = ks[p.slug]; store.set('keys', ks); go('/p/' + r.slug, true); }
    else if ('kind' in body) { await loadSite(); route(); } };   // another type: the editor's words and parts follow (a mix has its tracklist under the file)
  const reload = async () => {
    if (S.pl !== p && S.pl?.id !== p.id) return;
    const np = await fetchPl(p.slug); p.tracks = np.tracks; p.count = np.count; p.duration = np.duration; drawTracks();
    if (p.tracks.some(t => t.status === 'processing')) setTimeout(() => location.pathname === '/p/' + p.slug && reload(), 1500);
  };
  const setOrder = async ids => { await api('admin/playlist/' + p.id, { tracks: ids }); await reload(); };

  const own = !edit && !!p.member?.owner;
  const list = h('div.tracks' + (edit || own ? '.edit' : ''));
  const stat = h('div.meta.mono');
  const sel = new Set();   // edit mode: tracks ticked for deleting from the library
  const selBar = h('div.sel-bar');
  function drawSel() {
    for (const id of [...sel]) if (!p.tracks.some(t => t.id === id)) sel.delete(id);
    selBar.replaceChildren(!edit || !p.tracks.length ? '' : h('div.inline',
      h('label.inline', h('input', { type: 'checkbox', checked: sel.size > 0 && sel.size === p.tracks.length,
        onchange: e => { sel.clear(); if (e.target.checked) p.tracks.forEach(t => sel.add(t.id)); drawTracks(); } }), sel.size ? `${sel.size} of ${p.tracks.length} selected` : `Select all ${p.tracks.length}`),
      sel.size > 0 && h('span.sel-acts',
        h('button.btn.sm', { title: 'A private link that opens only the ticked tracks', onclick: () => shareTracks(p.tracks.filter(t => sel.has(t.id)), p) }, 'Share…'),
        h('button.btn.sm', { title: 'Take them out of this playlist; they stay in your library and on their other playlists', onclick: removeSelected }, 'Remove'),
        h('button.btn.sm', { title: 'Put them into another release or playlist, or move them there', onclick: moveSelected }, 'Copy or move…'),
        h('button.btn.sm.danger', { title: 'Delete their audio for good, everywhere', onclick: delSelected }, 'Delete…'))));
  }
  async function removeSelected() {
    const ts = p.tracks.filter(t => sel.has(t.id));
    if (!await removeTracks(ts, p)) return;
    ts.forEach(t => sel.delete(t.id));
    await reload(); drawSel();
  }
  const moveSelected = () => {
    const ts = p.tracks.filter(t => sel.has(t.id));
    moveCopy(ts, p, async (move, to) => {
      ts.forEach(t => sel.delete(t.id));
      await reload(); drawSel();
      if (move && !p.tracks.length && await emptyNow()) go('/p/' + to.slug);   // nothing left here
    });
  };
  const addTracks = () => chooseTracks(p, async ids => { const have = (await fetchPl(p.slug)).tracks.map(t => t.id); await setOrder([...have, ...ids.filter(id => !have.includes(id))]); await loadSite(); drawSel(); });
  async function delSelected() {
    const ts = p.tracks.filter(t => sel.has(t.id)), shared = elsewhereOf(ts, p.slug), only = ts.filter(t => !shared.includes(t));
    const r = await ask({ title: `Delete ${nn(ts.length)}?`,
      lead: 'Their audio is deleted for good and the sync tool won’t upload them again.',
      body: [shared.length > 0 && h('div.dlg-warn', h('h5', `${nn(shared.length)} also in other playlists — they disappear there too`), dlgTracks(shared, p.slug)),
        only.length > 0 && h('div', h('h5', shared.length ? `${nn(only.length)} only in this playlist` : 'Tracks'), dlgTracks(only, p.slug))],
      reason: 'e.g. duplicate, early version',
      buttons: [shared.length && only.length && { label: `Delete only the ${only.length} found just here`, value: 'only' }, { label: `Delete ${nn(ts.length)}`, value: 'all', danger: true }].filter(Boolean) });
    if (!r) return;
    const go = r.value === 'only' ? only : ts; go.reason = r.reason;
    const n = await delTracks(go);
    go.forEach(t => sel.delete(t.id));
    toast(`Deleted ${nn(n)}`); await reload();
    if (!p.tracks.length) emptyNow();
  }
  async function emptyNow() {   // a move or delete left nothing here: keep it for later, or delete it
    const del = await ask({ title: `“${p.title}” is empty now`, lead: 'Delete the empty playlist, or keep it for later?', cancel: 'Keep it',
      buttons: [{ label: 'Delete playlist', value: true, danger: true }] });
    if (!del) return false;
    await api('admin/playlist/' + p.id, undefined, 'DELETE'); await loadSite(); toast('Deleted the empty playlist'); return true;
  }
  function drawTracks() {
    list.replaceChildren(...p.tracks.map((t, i) => {
      const r = trackRow(t, i, p, ctx, { edit, own, remove: async () => { try { await dropTracks([t.id], p); await reload(); } catch (e) { toast(e.message); } } });
      if (edit) r.querySelector('.n').prepend(h('input.sel', { type: 'checkbox', checked: sel.has(t.id), title: 'Select to delete from the library',
        onchange: e => { e.target.checked ? sel.add(t.id) : sel.delete(t.id); drawSel(); } }));
      return r;
    }));
    drawSel();
    if (!p.tracks.length) list.append(h('p.empty', edit ? 'No tracks yet. Use Add music, or drop files anywhere on this page.' : 'No tracks yet.'));
    stat.textContent = p.tracks.length ? `${p.tracks.length} track${p.tracks.length > 1 ? 's' : ''} · ${fmtTime(p.duration)}` : '';
    syncRows();
  }
  if (edit) sortable(list, setOrder);
  if (own) sortable(list, async ids => { try { await api('team/playlist/' + p.id, { tracks: ids }); p.tracks = ids.map(id => p.tracks.find(t => t.id === id)); drawTracks(); } catch (e) { toast(e.message); } });

  const img = h('img.cv', { src: coverOf(p), 'data-art': p.cover ? null : (p.title || p.id), alt: p.title });
  let side;
  if (edit) {
    /* The editor follows the release page: cover and facts on the left, then who can see it in the same box as
       “Who sees this”; texts, the share links and the rarer fields on the right, under the tracks. What is only
       needed sometimes is folded: the teaser (open while it is a teaser), the tracklist (open once it has one), more. */
    const word = KIND_WORD(p), place = p.kind === 'mix' && placeFlds(p, save);
    const date = fld('Release date — sorts the list', p, 'date', save, { date: true, ph: DATE_PH });
    /* from the check before you offer (here, or from Shop): to the field that needs filling in */
    var edJump = it => {
      if (it.what === 'cover') return jumpTo(side.querySelector('.cover-btn'));
      if (it.what === 'date') return jumpTo(date.querySelector('input'));
      const t = p.tracks.find(x => x.id === it.tid);
      if (!t) return;
      openTrack(t, p);
      if (it.what !== 'notag') jumpTo($('#modal .sheet').querySelectorAll('.f input')[it.what === 'artist' ? 1 : 0]);
    };
    const vis = fld('Who can see it', p, 'visibility', save, { opts: [['private', 'Private — only me + share links'], ['unlisted', 'Unlisted — anyone with the link'], ['teaser', 'Teaser — on the home page, no music yet'], ['fan', 'Superfan — locked on the home page, opens with a pass'], ['public', 'Public — on the home page']] });
    const fold = (title, open, about, ...kids) => h('details.panel.ed-fold', { open }, h('summary', h('h4', title), about && h('small', about)), h('div.ed-fold-in', kids));
    const teaser = fold('Teaser', p.visibility === 'teaser', 'while it is coming soon',
      h('div.two', fld('When it’s coming', p, 'soon', save, { ph: 'Early 2027' }), fld('Mood pictures (file names)', p, 'mood', save, { ph: 'added with the laptop tool' })),
      fld('Public text — shown instead of the notes while it’s a teaser (blank line = new paragraph)', p, 'blurb', save, { area: true }));
    vis.lastElementChild.addEventListener('change', e => { if (e.target.value === 'teaser') teaser.open = true; });
    side = h('div.side',
      h('div.head', img, h('div.actions', h('button.btn.sm.cover-btn', { onclick: () => pickImage('/api/admin/cover/playlist/' + p.id, c => { p.cover = c; img.src = coverOf(p); toast('Cover saved'); }) }, 'Replace cover'),
        h('button.btn.sm.solid', { onclick: () => { S.edit = false; route(); } }, 'Done'))),
      h('div.more.ed-facts',
        fld('Title', p, 'title', save),
        h('div.two', fld('Type', p, 'kind', save, { opts: [['release', 'Release'], ['mix', 'Mix or live set'], ['playlist', 'Playlist']] }), fld('Artist', p, 'artist', save)),
        place && place.rows, h('div.two', fld('Label', p, 'label', place ? place.save : save), fld('Cat. no.', p, 'catno', save)), place && place.ask, date, date.note),
      h('div.access.ex-panel.ed-access', h('span.access-h', I('lock'), 'Who sees this'), vis,
        fld('Downloads', p, 'download', save, { opts: [['off', 'Off'], ['promo', 'Promo pool (feedback gate)'], ['free', 'Free for everyone']],
          check: v => v === 'off' || (p.download || 'off') !== 'off' || offerCheck(offerIssues(p, p.tracks), p.title, edJump) })),
      h('div.actions.ed-acts', h('button.btn.sm', { title: 'A private copy with the same tracks, cover and texts. The tracks themselves are shared, not copied.', onclick: async () => {
          try { const r = await api('admin/playlist/' + p.id + '/duplicate', {}); await loadSite(); toast('Copy made — it is private'); go('/p/' + r.slug); } catch (e) { toast(e.message); } } }, `Duplicate ${word}`),
        h('button.btn.sm.danger', { onclick: () => delPlaylist(p) }, `Delete ${word}…`)));
    /* a mix or live set: its tracklist is the first thing under the file, open, not a folded row further down */
    const mixTl = p.kind === 'mix' && mixTracklist(p, save);
    var extra = [mixTl, h('div.actions.mt-4', h('button.btn.solid', { type: 'button', onclick: () => upInto(p.slug) }, I('plus'), 'Add music'), h('button.btn', { onclick: addTracks }, I('plus'), 'Add from library…')),
      h('p.msg', `Add music uploads files from this device straight into this ${word}, after its tracks. Add from library takes tracks that are already on your site.`), syncHint(),
      h('div.panel.ed-box', h('h4', 'Notes and links'),
        fld('Notes', p, 'notes', save, { area: true }),
        fld('Credits — shown under the notes, e.g. Cover photo: name', p, 'credit', save),
        fld('Links — one per line: Spotify, Apple Music, Bandcamp, articles…', p, 'links', save, { area: true, get: linksText, set: parseLinks, ph: 'https://name.bandcamp.com/album/…\nReview | https://…' })),
      teamPanel(p), sharePanel(p),
      teaser,
      p.kind !== 'mix' && fold('Tracklist', !!p.tracklist, 'for mixes and sets', fld('One track per line; a time at the start becomes a chapter', p, 'tracklist', save, { area: true, rows: 6, ph: 'Artist – Title [Label]' })),
      fold('More', false, 'page address, stems',
        fld('Page address  /p/…', p, 'slug', save),
        fld('Stems — a shared folder link (Dropbox, Drive…); only links with “stems” and roles with “Stems” see it', p, 'stems', save, { ph: 'https://www.dropbox.com/scl/fo/…' }))];
  } else {
    var extras = gate(p);
    side = h('div.side', !admin && T.slug === p.slug && T.team && T.me && h('p.greet', { style: T.meta?.color ? `--pc:${T.meta.color}` : null }, greeting(T.me)), h('div.head.top', img,
      h('div.meta', metaLine(p), p.visibility !== 'public' && h('span.tag', p.visibility)),
      h('h1', p.title),
      p.artist && h('div.mono', p.artist),
      h('div.actions',
        p.tracks.length ? (p.visibility === 'fan' ? x => ex(x, p, 'play') : x => x)(h('button.btn.solid', { onclick: () => playTrack(p.tracks, p.tracks.find(t => t.status === 'ready') || p.tracks[0], ctx) }, I('play'), 'Play')) : null,
        p.shop && h('button.btn', { onclick: () => openBuy(p) }, p.shop.whole ? `Buy · ${eur(p.shop.whole.mp3)}` : 'Buy tracks'),
        admin && h('button.btn', { onclick: () => { S.edit = true; route(); } }, 'Edit'),
        own && h('button.btn', { onclick: () => editOwn(p) }, 'Rename & notes'),
        admin && p.visibility !== 'private' && h('button.btn', { onclick: e => copyText(location.origin + '/p/' + p.slug, 'Link to this page', e.currentTarget) }, 'Copy link')),
      stat, accessEl(p)), h('div.more', p.notes && h('p.notes', ...linkify(p.notes)), p.credit && h('p.credit', p.credit), linkBtns(p.links),
      extras.box));
  }
  drawTracks();
  const playId = new URLSearchParams(location.search).get('play');
  const sentEl = !edit && p.sent?.length ? h('div.panel.ex-panel.sent', h('h4', `${S.site.settings.artist} sent you`),
    [...new Map(p.sent.map(x => [x.track_id, x])).values()].slice(0, 3).map(x => { const t = p.tracks.find(y => y.id === x.track_id); return t && h('div.sent-i',
      h('button.btn.solid.sm', { onclick: () => playTrack(p.tracks, t, ctx) }, I('play'), t.title), x.note && h('p', `“${x.note}”`), h('small.mut', ago(x.created))); })) : null;
  $('#app').replaceChildren(h('div.wrap.pl-page', h('div.pl', side, h('div.main', sentEl, edit && selBar, list, !edit && tracklistEl(p), !edit && modOn('chat') && p.visibility === 'fan' && (admin || S.site.fan?.active) && fanChat(p), extra || null), extras?.wide)));
  if (p.tracks.some(t => t.status === 'processing')) setTimeout(reload, 1500);
  const pr = playId && list.querySelector(`.row[data-tid="${CSS.escape(playId)}"]`);
  if (pr) {
    pr.classList.add(p.visibility === 'public' && !p.sent?.some(x => x.track_id === playId) ? 'link-hl' : 'sent-hl'); pr.setAttribute('aria-current', 'true');
    if (S.came) setTimeout(() => pr.scrollIntoView({ block: 'center', behavior: 'smooth' }), 150);   // a redraw keeps your place
  }
  if (S.jump && edit) { const it = S.jump; S.jump = null; setTimeout(() => edJump(it), 150); }   // a line of the check, tapped in Shop
}

/* Admin → Activity → QR scans: how many people came through the QR stickers (counted at /q, no personal data) */
function qrPanel() {
  const el = h('div.qr-panel', h('p.mut', 'Loading…'));
  api('admin/scans').then(d => {
    const top = Math.max(1, ...d.days.map(x => x.n)), last30 = d.days.reduce((a, x) => a + x.n, 0);
    const byDay = Object.fromEntries(d.days.map(x => [x.day, x.n]));
    const days = Array.from({ length: 30 }, (_, i) => new Date(Date.now() - (29 - i) * 864e5).toISOString().slice(0, 10));
    el.replaceChildren(...[      h('p.msg', `The stickers point at ${location.host}/q. Each scan is counted here (day and batch only, nothing about the person), then forwards to the home page. For a separate count, print a batch with its own address, e.g. /q/fest.`),
      h('div.tiles', h('div.tile', h('small', 'All scans'), h('b', String(d.total))), h('div.tile', h('small', 'Last 30 days'), h('b', String(last30)))),
      last30 ? [h('div.chart.qr-chart', days.map(day => h('span.cbar', { title: `${day}: ${byDay[day] || 0}`, style: `--v:${Math.round((byDay[day] || 0) / top * 100)}` }))), h('p.msg', 'Scans per day over the last 30 days, today on the right.')]
        : h('p.msg', d.total ? 'No scans in the last 30 days.' : 'No scans yet. Once people scan a sticker, you see here how many and on which days.'),
      d.tags.length > 1 ? h('div.qr-tags', d.tags.map(t => h('span', h('b', '/q' + (t.tag === 'sticker' ? '' : '/' + t.tag)), ` ${t.n}`))) : null,
      stickerFiles(d.files || [])].flat().filter(Boolean));   // replaceChildren would print null and false as text
  }).catch(e => el.replaceChildren(h('p.msg', e.message)));
  return el;
}

/* The sticker files: the first design as a dark and a light preview, and everything in one zip. Previews stay in the
   page: opening a file on its own strands the home-screen app, which has no back button. */
function stickerFiles(files) {
  if (!files.length) return h('p.msg', 'No sticker files on the site yet. For now they can only be added with the laptop tool, by whoever set up your site: ', h('code', 'python3 tools/mycel.py brand --qr <folder>'), ' (SVG, PDF or PNG files). Then they can be downloaded here.');
  const svg = files.filter(n => n.endsWith('.svg')), base = (svg[0] || files[0]).replace(/-(dark|light)\.\w+$/, '');
  const pick = tone => files.find(n => n === `${base}-${tone}.svg`) || files.find(n => n.startsWith(`${base}-${tone}.`));
  const shots = ['dark', 'light'].map(tone => [tone, pick(tone)]).filter(x => x[1]);
  const all = h('button.btn.solid', { type: 'button', onclick: async () => {
    all.disabled = true; all.textContent = 'Packing…';
    try {
      const got = await Promise.all(files.map(async n => { const r = await fetch('/qr/' + n); if (!r.ok) throw new Error('Could not load ' + n); return { name: n, bytes: new Uint8Array(await r.arrayBuffer()) }; }));
      saveBlob(zipBlob(got), `${S.site.settings.artist} QR stickers.zip`.replace(/[\\/:*?"<>|]/g, ''), 'Zip ready');
    } catch (e) { toast(e.message); }
    all.disabled = false; all.textContent = `Download all (${files.length} files, zip)`; } }, `Download all (${files.length} files, zip)`);
  return h('div.qr-files', h('div.qr-shots', shots.map(([tone, n]) => h('figure.qr-shot' + (tone === 'dark' ? '.dark' : ''), h('img', { src: '/qr/' + n, alt: `QR sticker, ${tone}`, loading: 'lazy' }),
    h('figcaption.t-meta.mut', tone === 'dark' ? 'Dark' : 'Light')))), h('div.actions', all));
}

/* Web addresses in notes become short links ("boomkat.com/…"), so a long address never runs past the screen */
function linkify(text) {
  const out = [], re = /\bhttps?:\/\/[^\s<>"]+[^\s<>".,;:!?)\]]/g; let last = 0, m;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    let u; try { u = new URL(m[0]); } catch { out.push(m[0]); last = re.lastIndex; continue; }
    const host = u.hostname.replace(/^www\./, ''), more = (u.pathname + u.search).length > 1;
    out.push(h('a.note-link', { href: u.href, target: '_blank', rel: 'noopener', title: u.href }, host + (more ? '/…' : '')));
    last = re.lastIndex;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

/* Exclusive things: whatever a visitor would not get here is drawn in one colour with a dim dotted outline; hovering
   (or the first tap on a phone) says why this person has it. */
const ROLE_AS = { collaborator: 'a collaborator', agent: 'an agent', label: 'the label', management: 'management', press: 'press', promoter: 'a promoter', mastering: 'mastering', friend: 'a friend' };
function exWhy(p, kind) {
  const v = p?.viewer || (S.site.admin ? 'admin' : S.site.member ? 'member' : S.site.fan?.active ? 'fan' : 'visitor');
  if (v === 'visitor') return '';
  const role = p?.member?.role || S.site.member?.role || '';
  const tail = { play: 'everyone else sees it locked.', download: 'visitors can only listen.', share: 'make private links for people.',
    add: 'collect tracks in your own playlists.', move: 'move or copy tracks between releases and playlists.', chat: 'talk with the team about this track.', vote: 'say which tracks belong on the record.',
    stems: 'the studio stems.', stats: 'see who listened through the links.', fanchat: `talk with ${ART()} and the other superfans.`,
    shared: 'releases that are not on the public site.', access: '' }[kind];
  if (tail == null) return '';
  if (v === 'admin') return { play: 'Visitors see this locked; superfans and the team can play it.', fanchat: 'Only superfans and you see this chat.' }[kind] || 'Visitors don’t see this.';
  const who = v === 'member' ? `Only for you as ${ROLE_AS[role] || role || 'part of the team'}` : v === 'link' ? 'Only on your private link' : 'Only for superfans like you';
  return tail ? `${who} — ${tail}` : who + '.';
}
const exIc = (p, kind, sel, attrs, ...kids) => { const el = h(sel, attrs, ...kids); return kind ? ex(el, p, kind) : el; };
function ex(el, p, kind) {
  const why = el && exWhy(p, kind);
  if (why) { el.classList.add('ex'); el.dataset.ex = el.title ? `${el.title}\n${why}` : why; el.dataset.exk = kind; el.removeAttribute('title'); if (!el.getAttribute('aria-label')) el.setAttribute('aria-label', el.dataset.ex); }
  return el;
}
/* a panel that only this person gets: dotted frame and a small tag in its heading */
function exPanel(el, p, kind) {
  const why = el && exWhy(p, kind);
  if (!why) return el;
  el.classList.add('ex-panel');
  const v = p?.viewer || (S.site.admin ? 'admin' : S.site.fan?.active ? 'fan' : 'member');
  el.querySelector('h4')?.append(h('button.ex-tag', { type: 'button', 'data-ex': why, 'data-exk': kind, onclick: () => toast(why) }, v === 'admin' ? 'not public' : v === 'fan' ? 'superfans' : 'only you'));
  return el;
}
/* on a phone there is no hover: the first tap on each kind of exclusive thing also shows why, once */
document.addEventListener('click', e => {
  const el = e.target.closest?.('.ex[data-ex]');
  if (!el || !matchMedia('(hover: none)').matches) return;
  const seen = store.get('exSeen', {});
  if (seen[el.dataset.exk]) return;
  seen[el.dataset.exk] = 1; store.set('exSeen', seen); toast(el.dataset.ex);
}, true);

/* "Who sees this": who can open and play this release and who can download it, written for the person looking */
function accessEl(p) {
  const a = p.access;
  if (!a) return null;
  return h('div.access.ex-panel' + (a.mode === 'public' ? '' : '.closed'), h('span.access-h', I(a.mode === 'public' ? 'out' : 'lock'), S.site.admin ? 'Who sees this' : 'Just so you know'),
    a.who && h('p', a.who), a.dl && h('p', a.dl));
}

/* a written tracklist (mixes and sets): one line per track; the artist's own tracks (name or alias) stand out */
/* Chapters: a release that is one file can list its parts in the tracklist with start times ("12:40 Strolling
   Corona"). Each becomes a button that plays from there; while it plays, the current chapter is marked here and is
   the title in the player and on the phone's lock screen. Lines without a time stay plain text. */
const CH_RE = /^\s*((?:\d{1,2}:)?\d{1,2}:\d{2})\s*[-–—·.]?\s+(.+)$/;
const secOf = s => s.split(':').reduce((a, x) => a * 60 + +x, 0);
function chaptersOf(p) {
  if ((p.tracks || []).length !== 1) return null;
  const ch = String(p.tracklist || '').split('\n').map(l => l.trim()).filter(Boolean).map(l => { const m = CH_RE.exec(l); return m ? { at: secOf(m[1]), time: m[1], title: m[2].trim() } : { title: l }; });
  return ch.some(c => c.at != null) ? ch : null;
}
function playAt(p, t, at) {
  if (cur()?.id === t.id) { P.E.seek(at); if (P.E.paused) P.E.play(); return; }
  playTrack(p.tracks, t, ctxOf(p));
  const go = () => { A.removeEventListener('loadedmetadata', go); A.currentTime = at; };
  A.addEventListener('loadedmetadata', go);
}
function tracklistEl(p) {
  const ch = chaptersOf(p);
  if (ch) return h('div.tl.ch-l', { 'data-tid': p.tracks[0].id }, h('h4', 'Chapters'), h('ol', ch.map(c => c.at == null ? h('li', h('span.ch-t', '–:––'), c.title)
    : h('li', { 'data-at': c.at }, h('button.ch-b', { type: 'button', title: `Play from ${c.time}`, onclick: () => playAt(p, p.tracks[0], c.at) }, h('span.ch-t', c.time), h('span', c.title))))));
  const ls = String(p.tracklist || '').split('\n').map(l => l.replace(/^\s*\d+[.)]?\s+/, '').trim()).filter(Boolean);
  const own = new RegExp(`^(?:${namesOf(S.site.settings).map(escRx).join('|') || '(?!)'})\\b`, 'i');
  return ls.length ? h('div.tl', h('h4', 'Tracklist'), h('ol', ls.map(l => h('li' + (own.test(l) ? '.own' : ''), l)))) : null;
}
/* A mix's tracklist in its editor (mixTracklist()): one row per track with the time it starts at, instead of a text
   field typed in a fixed form. The list is still saved as the lines chaptersOf() reads ("06:40 Artist – Title"), so
   nothing is converted and "Text" shows the very same list. A whole list is pasted in one go (tlPaste(): numbering goes,
   times in front stay, a table copied from DJ software gives "Artist – Title" from its artist and title columns).
   Times are set by ear: "Starts here" puts the player's time on a row, and "Set the times while listening" asks for one
   tap per track as the mix plays. Rows need the mix to be one file; without that it is the text field. */
const tlTime = s => { s = Math.max(0, Math.floor(s)); const m = Math.floor(s / 60), two = n => String(n).padStart(2, '0'); return (m >= 60 ? Math.floor(m / 60) + ':' + two(m % 60) : two(m)) + ':' + two(s % 60); };
const tlRows = text => String(text || '').split('\n').map(l => l.trim()).filter(Boolean).map(l => { const m = CH_RE.exec(l); return m ? { at: secOf(m[1]), text: m[2].trim() } : { at: null, text: l }; });
const tlText = rows => rows.filter(r => r.text).map(r => (r.at != null ? tlTime(r.at) + ' ' : '') + r.text).join('\n');
function tlPaste(text) {
  const lines = String(text).split('\n').map(l => l.replace(/\r$/, '')).filter(l => l.trim());
  if (lines.length && lines[0].includes('\t')) {
    const head = lines[0].split('\t').map(c => c.trim().toLowerCase()), ti = head.findIndex(c => /title|name/.test(c)), ai = head.findIndex(c => /artist/.test(c));
    if (ti >= 0) return lines.slice(1).map(l => { const c = l.split('\t'); return { at: null, text: [c[ai]?.trim(), c[ti]?.trim()].filter(Boolean).join(' – ') }; }).filter(r => r.text);
  }
  return lines.map(l => { const m = CH_RE.exec(l); return { at: m ? secOf(m[1]) : null, text: (m ? m[2] : l).replace(/^\s*\d+\s*[.)]\s+/, '').replace(/\s+-\s+/, ' – ').trim() }; }).filter(r => r.text);
}
function mixTracklist(p, save) {
  const el = h('div.panel.ed-box.mtl', { 'data-ed': 'mixtl' }), t = p.tracks.length === 1 && p.tracks[0], dur = t ? Math.floor(t.duration || 0) : 0;
  let mode = t ? 'rows' : 'text', rows = tlRows(p.tracklist), last = null, seen = false;
  const mine = () => t && cur()?.id === t.id, now = () => mine() ? Math.floor(P.E.time) : null;
  const put = async quiet => { const v = tlText(rows); try { await (S.pending = save({ tracklist: v })); p.tracklist = v; if (!quiet) toast('Saved'); } catch (e) { toast(e.message); } };
  /* undo for a step that changed many rows: the page may have been drawn again since, then this panel is no longer on it */
  const back = text => async () => { try { await save({ tracklist: text }); p.tracklist = text; } catch (e) { return toast(e.message); } if (el.isConnected) { rows = tlRows(text); last = null; draw(); } else route(); };
  const late = i => { const r = rows[i]; if (r.at == null) return false; if (dur && r.at >= dur) return true; for (let k = i - 1; k >= 0; k--) if (rows[k].at != null) return rows[k].at > r.at; return false; };
  const open = () => rows.findIndex(r => r.at == null && !r.skip && r.text);
  const timed = () => rows.filter(r => r.at != null && r.text).length, all = () => rows.filter(r => r.text).length;

  /* the mix itself, to set times by: the site's own player, so the bar at the bottom and this strip show the same */
  const start = at => mine() ? (P.E.seek(at), P.E.paused && P.E.play()) : playAt(p, t, at);
  const goB = h('button.mtl-go', { type: 'button', onclick: () => mine() ? (P.E.paused ? P.E.play() : P.E.pause()) : playAt(p, t, 0) }), clock = h('span.mtl-now.mono');
  const sl = range({ min: 0, max: Math.max(1, dur), value: 0, label: 'Where in the mix', onchange: v => start(Math.min(v, Math.max(0, dur - 1))) });
  const hop = d => h('button.btn.sm', { type: 'button', onclick: () => start(Math.max(0, Math.min(dur - 1, (now() || 0) + d))) }, d < 0 ? '−10 s' : '+10 s');
  const strip = h('div.mtl-pl', goB, clock, sl, h('span.mtl-hop', hop(-10), hop(10)));
  let held = false; sl.addEventListener('pointerdown', () => { held = true; }); for (const e of ['pointerup', 'pointercancel', 'change']) sl.addEventListener(e, () => { held = false; });
  const paint = () => {
    const at = now() || 0, want = mine() && !P.E.paused ? 'pause' : 'play';
    if (goB.dataset.icon !== want) { goB.dataset.icon = want; goB.replaceChildren(I(want)); goB.setAttribute('aria-label', want === 'pause' ? 'Pause' : 'Play the mix'); }
    clock.replaceChildren(fmtTime(at), h('small', ' / ' + fmtTime(dur)));
    if (!held) { sl.value = at; sl.style.setProperty('--v', String(Math.round(at / Math.max(1, dur) * 100))); }
    let c = -1; rows.forEach((r, i) => { if (r.at != null && r.at <= at) c = i; }); rows.forEach((r, i) => r.el?.classList.toggle('cur', mine() && i === c));
  };
  const EVS = ['timeupdate', 'play', 'pause', 'seeked', 'loadstart'];
  const tick = () => { if (el.isConnected) seen = true; else if (seen) return EVS.forEach(e => A.removeEventListener(e, tick)); paint(); };
  if (t) EVS.forEach(e => A.addEventListener(e, tick));

  const say = h('p.msg.mtl-say');
  const mark = () => { const bad = rows.some((r, i) => (r.el?.classList.toggle('late', late(i)), late(i)));
    say.classList.toggle('err', bad);
    say.textContent = bad ? 'A time in red is earlier than the track before it, or after the end of the mix.' : !all() ? 'No tracks yet. Paste a list, or add them one by one.' : `${timed()} of ${all()} have a time. A track with a time becomes a chapter your listeners can jump to.`; };
  const rowEl = (r, i) => {
    const show = () => r.at != null ? tlTime(r.at) : '';
    const at = h('input.mtl-at', { type: 'text', value: show(), placeholder: '–:––', autocomplete: 'off', 'aria-label': `Start time of track ${i + 1}` });
    at.onchange = () => { const v = at.value.trim().replace(/[.,]/g, ':');
      if (!v) r.at = null; else if (/^(?:\d{1,2}:)?\d{1,3}:\d{2}$/.test(v)) r.at = secOf(v); else if (/^\d{1,3}$/.test(v)) r.at = +v * 60;   // a number alone is minutes
      else { at.value = show(); return toast('Write a time like 06:40, or 1:06:40.'); }
      at.value = show(); mark(); if (r.text) put(); };
    const tx = h('input.mtl-tx', { type: 'text', value: r.text, placeholder: 'Artist – Title', 'aria-label': `Track ${i + 1}` });
    tx.onchange = () => { r.text = tx.value.trim(); mark(); put(); };
    const st = h('button.btn.sm.mtl-st', { type: 'button', title: 'This track starts where the mix is playing now', onclick: () => { const n = now();
      if (n == null) return toast('Play the mix first: the row takes the time you are hearing.');
      r.at = n; delete r.skip; at.value = show(); mark(); if (r.text) put(); } }, 'Starts here');
    const x = h('button.ic.mtl-x', { type: 'button', 'aria-label': `Remove track ${i + 1}`, onclick: () => { const old = tlText(rows); rows.splice(rows.indexOf(r), 1); draw();
      if (r.text) put(true).then(() => toast('Track removed', { label: 'Undo', run: back(old) })); } }, I('close'));
    return r.el = h('div.mtl-row', h('span.mtl-n.mono', String(i + 1).padStart(2, '0')), at, tx, st, x);
  };

  function paste() {
    const box = h('textarea', { rows: 8, placeholder: 'Artist – Title', 'aria-label': 'The list' }), found = h('p.msg', { role: 'status' });
    const take = async keep => { const got = tlPaste(box.value), old = tlText(rows); if (!got.length) return;
      rows = keep ? [...rows.filter(r => r.text), ...got] : got; last = null; await put(true); closeModal(); if (el.isConnected) draw();
      toast(`${got.length} track${got.length === 1 ? '' : 's'} ${keep ? 'added' : 'in the list'}`, old ? { label: 'Undo', run: back(old) } : undefined); };
    const add = all() ? h('button.btn', { type: 'button', onclick: () => take(true) }, 'Add to the end') : null, use = h('button.btn.solid', { type: 'button', onclick: () => take(false) }, all() ? 'Use this list instead' : 'Use this list');
    const read = () => { const got = tlPaste(box.value), n = got.filter(r => r.at != null).length;
      found.textContent = got.length ? `${got.length} track${got.length === 1 ? '' : 's'} found, ${n ? n + ' with a time' : 'none with a time yet'}. First: ${got[0].text}` : 'Nothing to read yet.';
      use.disabled = !got.length; if (add) add.disabled = !got.length; };
    box.oninput = read; read();
    openModal(h('h2', 'Paste a list'), h('p.lead', 'One track per line is enough. A table copied from DJ software works too, if it has columns for the title and the artist. Times in front of a line are kept.'),
      box, found, h('div.actions', h('button.btn', { type: 'button', onclick: closeModal }, 'Cancel'), add, use));
    $('#modal .sheet').classList.add('sheet-dlg'); box.focus();
  }

  const seg = t && h('div.seg', { role: 'group', 'aria-label': 'How to edit the tracklist' }, [['rows', 'Rows'], ['text', 'Text']].map(([v, l]) =>
    h('button', { type: 'button', 'data-mode': v, onclick: async () => { if (mode === 'text') { await Promise.resolve(S.pending).catch(() => {}); rows = tlRows(p.tracklist); } mode = v; draw(); } }, l)));
  const head = title => h('div.mtl-head', h('h4', title));
  function draw() {
    for (const r of rows) delete r.el;
    if (seg) for (const b of seg.children) b.classList.toggle('on', b.dataset.mode === (mode === 'text' ? 'text' : 'rows'));
    if (mode === 'text') { const top = head('Tracklist and chapters'); if (seg) top.append(seg);
      return el.replaceChildren(...[top, fld('One track per line', p, 'tracklist', save, { area: true, rows: 8, ph: '00:00 Artist – Title\n06:40 Artist – Title [Label]' }),
        h('p.msg', 'Start a line with its time, like 06:40, and it becomes a chapter your listeners can jump to.'),
        !t && h('p.msg', p.tracks.length ? 'Chapters show when a mix is one file. This one has more, so the lines show as a plain tracklist.' : 'Chapters show once the mix’s file is here. Until then the lines show as a plain tracklist.')].filter(Boolean)); }
    if (mode === 'pass') {
      const n = open(), r = rows[n], undo = h('button.btn', { type: 'button', disabled: !last, onclick: () => { const at = last.at; last.at = null; last = null; start(Math.max(0, at - 5)); draw(); put(true); } }, 'Undo the last one');
      const top = head('Set the times while listening'); top.append(h('button.btn.sm', { type: 'button', onclick: () => { mode = 'rows'; draw(); } }, 'Back to the rows'));
      el.replaceChildren(top, strip, ...(r ? [
        h('div.mtl-next', h('span.t-cap', `Track ${n + 1} of ${rows.length} has no time yet`), h('b', r.text)),
        h('button.btn.solid.mtl-big', { type: 'button', onclick: () => { const playing = mine(); r.at = playing ? now() : 0; last = r; if (!playing) playAt(p, t, 0); else if (P.E.paused) P.E.play(); draw(); put(true); } }, 'It starts now'),
        h('div.mtl-btns', h('button.btn', { type: 'button', onclick: () => start(Math.max(0, (now() || 0) - 10)) }, 'Back 10 s'), h('button.btn', { type: 'button', onclick: () => { r.skip = true; draw(); } }, 'Leave this one without a time'), undo)]
      : [h('div.mtl-next', h('span.t-cap', 'Finished'), h('b', timed() === all() ? `All ${all()} tracks have a time.` : `${timed()} of ${all()} tracks have a time. The others stay in the list without one.`)),
        h('div.mtl-btns', h('button.btn.solid', { type: 'button', onclick: () => { mode = 'rows'; draw(); } }, 'Back to the rows'), undo,
          h('button.btn', { type: 'button', disabled: !timed(), onclick: () => { const old = tlText(rows); for (const x of rows) { x.at = null; delete x.skip; } last = null; draw(); put(true).then(() => toast('All times taken off', { label: 'Undo', run: back(old) })); } }, 'Take all times off'))]),
        h('ul.mtl-done', rows.filter(x => x.text).map(x => h('li' + (x.at != null ? '.has' : x === r ? '.is' : ''), h('span.mtl-tk', x.at != null && I('check')), h('span.mono', x.at != null ? tlTime(x.at) : x.skip ? 'no time' : '–:––'), h('span', x.text)))));
      return paint();
    }
    const top = head('Tracklist and chapters'); top.append(h('button.btn.sm', { type: 'button', onclick: paste }, 'Paste a list…'), seg);
    el.replaceChildren(top, strip, h('div.mtl-rows', rows.map(rowEl)), h('div.mtl-foot', say,
      h('button.btn.sm', { type: 'button', onclick: () => { rows.push({ at: null, text: '' }); draw(); rows[rows.length - 1].el.querySelector('.mtl-tx').focus(); } }, I('plus'), 'Add a track'),
      h('button.btn.sm.solid', { type: 'button', disabled: !all(), onclick: () => { for (const r of rows) delete r.skip; last = null; mode = 'pass'; draw(); } }, 'Set the times while listening')));
    mark(); paint();
  }
  draw();
  return el;
}

/* "Who can hear this?" on a release (Edit): the same store as Admin → Team, from the release's side. One group per
   role with its people under it, so nobody stands there twice: tick the whole role, or only one person in it. A role
   that gets everything unreleased is ticked and fixed. A public release needs none of this. */
function teamPanel(p) {
  const el = h('div.panel.who');
  const draw = async () => {
    let t; try { t = await api('admin/team'); } catch { return el.remove(); }
    if (!t.users.length && !t.role_rights.length) return el.remove();
    const pub = p.visibility === 'public';
    const set = async body => { try { await api('admin/access', { playlist: p.id, ...body }); toast('Saved'); } catch (e) { toast(e.message); } draw(); };
    el.replaceChildren(h('h4', 'Who on your team can hear this?'), ...[
      pub ? h('p', 'This release is public: everyone can listen. What a team member may do here on top (download, make links) comes from their role: “Public releases too”, in ', h('a', { href: '/admin/team' }, 'Admin → Team'), '.')
        : [h('p', t.users.length ? 'Tick a whole role, or only single people in it. They open it when they sign in.' : 'Nobody is on your team yet. Add people in ', !t.users.length && h('a', { href: '/admin/team' }, 'Admin → Team'), !t.users.length && '.'),
          t.role_rights.map(R => { const who = t.users.filter(u => u.role === R.name), mute = !R.rights.listen, on = !mute && (R.all || R.releases.includes(p.id));
            return h('div.who-g',
              h('label.who-r' + (R.all || mute ? '.fixed' : ''), h('input', { type: 'checkbox', checked: on, disabled: R.all || mute, onchange: e => set({ role: R.name, on: e.target.checked }) }),
                h('span', h('b', h('span.role-dot', { style: `--pc:${R.color}` }), R.name),
                  h('small' + (R.all && !mute ? '.warn' : ''), mute ? 'This role may not open releases.' : R.all ? 'Everyone with this role. It gets everything unreleased.' : who.length ? 'Everyone with this role, also who you add to it later.' : 'Nobody has this role yet.'),
                  (R.all || mute) && h('small', h('a', { href: '/admin/team#roles' }, 'Change it in Roles')))),
              who.map(u => h('label.who-r.sub' + (on || mute ? '.fixed' : ''), h('input', { type: 'checkbox', checked: on || (!mute && u.access.includes(p.id)), disabled: on || mute, onchange: e => set({ user: u.id, on: e.target.checked }) }), h('span', u.name)))); })]].flat(2).filter(Boolean));
  };
  draw();
  return el;
}

/* Private share links for a release: you on any release (Edit), a team member on the releases you gave them —
   they see and change only their own links, and can't hand out the stems. A link is one short row; its settings open
   below it, one at a time, and stay open while you change them. */
function sharePanel(p) {
  const owner = S.site.admin;
  let open = null;   // the token of the link whose settings are open
  const shareList = h('div.list');
  const drawShares = async () => {
    const fp = await fetchPl(p.slug), sh = fp.shares || [];
    shareList.replaceChildren(...sh.map((s, i) => { const url = `${location.origin}/p/${p.slug}?k=${s.token}`, sm = listenSummary((fp.listens || []).filter(r => r.share === s.token));
      const set = async patch => { await api('team/share/' + s.token, patch); drawShares(); };
      const col = s.person_color || s.color || PALETTE[i % PALETTE.length], gone = s.expires && s.expires < Date.now() / 1000, name = s.person || s.label;
      const soon = s.expires && !gone && s.expires < Date.now() / 1000 + 14 * 86400, stems = owner && !!s.stems, id = 'lk-' + s.token;
      const toggle = e => {   // closing the one above must not move the row under your finger
        const b = e.currentTarget, y = b.getBoundingClientRect().top;
        open = open === s.token ? null : s.token;
        for (const t of shareList.querySelectorAll('.lk-tog')) { const on = open !== null && t.getAttribute('aria-controls') === 'lk-' + open; t.setAttribute('aria-expanded', on); t.closest('.lk').querySelector('.lk-set').hidden = !on; }
        scrollBy({ top: b.getBoundingClientRect().top - y, behavior: 'instant' });
      };
      const rename = async e => { const v = e.target.value.trim(); if (!v || v === s.label) { e.target.value = s.label || ''; return; } await set({ label: v }); toast('Renamed'); };
      return h('div.person.lk' + (gone ? '.gone' : ''), h('div.person-top',
        h('button.lk-tog', { type: 'button', 'aria-expanded': String(open === s.token), 'aria-controls': id, onclick: toggle }, avatarEl(name, col, s.avatar),
          h('span.g', h('b', name || 'Untitled link'), s.person && h('span.tag', { title: 'This link belongs to their team account; their own plays and this link’s count together' }, 'team'), s.track_id && (ids => h('span.tag', { title: 'This link opens only ' + ids.map(id => p.tracks.find(x => x.id === id)?.title || 'a track').join(', ') },
            '♪ ' + (ids.length > 1 ? `${ids.length} tracks` : p.tracks.find(x => x.id === ids[0])?.title || 'one track')))(String(s.track_id).split(',')), gone && h('span.tag', 'expired'), soon && h('span.tag.hot', 'ends ' + fmtDate(dayOf(s.expires))), s.devs >= 4 && h('span.tag.hot', { title: 'Opened in four or more browsers — it may have been passed on' }, 'widely used'),
            h('small', `${s.download ? 'download' : 'listen only'}${stems ? ' + stems' : ''} · opened\u00a0${s.hits}×` + (sm.played ? ` · played\u00a0${sm.played}` : '') + (owner && s.by_name ? ` · by ${s.by_name}` : ''))),
          h('span.chev')),
        h('button.btn.sm', { type: 'button', 'aria-label': `Copy the link for ${name || 'this person'}`, onclick: e => copyText(url, name ? `Private link for ${name}` : 'Private link', e.currentTarget) }, 'Copy')),
        h('div.lk-set', { id, hidden: open !== s.token },
          h('div.lk-who', s.person ? h('p.msg', `${s.person} is on your team: rename them in Admin → Team, and their links follow.`)
            : h('label.f', h('span', 'Name'), h('input', { type: 'text', value: s.label || '', maxLength: 200, onchange: rename,
              onkeydown: e => { if (e.key === 'Escape') { e.stopPropagation(); e.target.value = s.label || ''; e.target.blur(); } } })),
            h('label.f', h('span', 'Avatar'), h('input.av-in', { type: 'text', value: s.avatar || '', placeholder: initials(s.label), maxLength: 4, title: 'Avatar: one character or emoji (empty = initials)', onchange: e => set({ avatar: e.target.value }) }))),
          h('div.person-edit',
            h('span.swatches', PALETTE.map(c => h('button.sw' + (c === col ? '.on' : ''), { type: 'button', title: c, style: `--pc:${c}`, onclick: () => set({ color: c }) }))),
            h('label.inline.mono', h('input', { type: 'checkbox', checked: !!s.download, onchange: e => set({ download: e.target.checked }) }), 'download'),
            owner && h('label.inline.mono', h('input', { type: 'checkbox', checked: !!stems, onchange: e => set({ stems: e.target.checked }) }), 'stems'),
            h('label.inline.mono', { title: 'The link stops working after this day. Empty = no end.' }, 'until',
              h('input.exp', { type: 'date', value: s.expires ? dayOf(s.expires) : '', onchange: e => set({ expires: endOfDay(e.target.value) }) }))),
          h('div.lk-end', h('small', `opened ${s.hits}×${s.devs ? ` on ${s.devs} device${s.devs > 1 ? 's' : ''}` : ''}` + (sm.played ? ` · played ${sm.played}, finished ${sm.finished}` : ' · nothing played yet') + (s.expires ? ` · ${gone ? 'ended' : 'until'} ${fmtDate(dayOf(s.expires))}` : ' · no end date')),
            h('button.btn.sm.danger', { type: 'button', onclick: async () => { if (await sure(`Revoke ${s.label || 'this link'}?`, 'It stops working at once.', 'Revoke')) { await api('team/share/' + s.token, undefined, 'DELETE'); open = null; drawShares(); } } }, 'Revoke')))); }));
  };
  drawShares();
  const shLabel = h('input', { type: 'text', placeholder: owner ? 'Their first name, e.g. Sam' : 'Club or person, e.g. The club — Sam' }), shDl = h('input', { type: 'checkbox' });   // downloads are a choice, never the default: a tester's first link allowed them unasked
  const shExp = h('input.exp', { type: 'date', title: 'The link stops working after this day. Empty = it never ends.' });
  const exp90 = () => { shExp.value = new Date(Date.now() + 90 * 864e5).toISOString().slice(0, 10); }; exp90();   // new links end after 90 days unless you change it
  let shPick = null;
  const shHint = h('div');
  whoField(shLabel, { onPick: pr => { shPick = pr; } }).then(hn => shHint.replaceChildren(hn));
  return h('div.panel', h('h4', owner ? 'Private share links' : 'Your private links'),
    h('p', owner ? `For someone who is not on your team. A link opens this one ${KIND_WORD(p)} and nothing else, even while it is private; whoever has the link can listen. Give it an end date, and revoke it any time.`
      : 'Make one link per club, promoter or podcast and copy it into your mail. You see when each was opened and what was played; “Revoke” switches a link off.'),
        shareList, h('div.inline.mt-3', shLabel, h('label.inline.mono', shDl, 'can download'), h('label.inline.mono', 'until', shExp),
          h('button.btn.sm', { onclick: async () => { await api('team/share', { playlist: p.id, label: shLabel.value, download: shDl.checked, color: shPick?.color, expires: endOfDay(shExp.value) }); shLabel.value = ''; shPick = null; shHint.firstChild?.replaceChildren(); exp90(); drawShares(); } }, 'Create link')), shHint);
}

/* A teaser: the release is announced but its music isn't out. Visitors see the cover (for now a blurred mood shot),
   the metadata, when it's coming, the blurb and the mood shots — and can join the mailing list to hear when it's out.
   The team, on their private links, still see the full release. */
function viewTeaser(p) {
  document.title = `${p.title} — ${p.artist || S.site.settings.artist}`;
  const side = h('div.side', h('div.head',
    h('img.cv', { src: coverOf(p), 'data-art': p.cover ? null : (p.title || p.id), alt: p.title }),
    h('div.meta', metaLine({ ...p, date: '' })),
    h('h1', p.title),
    p.artist && h('div.mono', p.artist),
    h('p.soon-l', p.soon || 'Coming soon')),
    h('div.more', ...String(p.blurb || '').split(/\n\s*\n/).filter(x => x.trim()).map(x => h('p.notes', x.trim())), p.credit && h('p.credit', p.credit), linkBtns(p.links),
      h('div.panel', h('h4', 'Hear it first'), h('p', 'News and exclusive previews, and a mail the day it’s out.'), mailingList())));
  const mood = (p.mood || []).map(n => h('img.mood-i', { src: cover(n), alt: `${p.artist || ''} — mood for “${p.title}”`,
    onload: e => e.target.classList.toggle('tall', e.target.naturalHeight > e.target.naturalWidth) }));
  const main = h('div.main', mood.length && h('div.mood', mood), tracklistEl(p) || h('p.mut.tba', 'Tracklist to be announced.'));
  $('#app').replaceChildren(h('div.wrap.pl-page.teaser', h('div.pl', side, main)));
}

/* Notes and team chat.
   - On a release opened through a private link (or by you), the team talks in threads: one per track and one for
     the whole release. The player's note button posts into the playing track's thread with the moment attached.
   - On a public release, the note button pins a private note to the moment; the listener sees their own notes
     (kept in this browser), you see everyone's.
   Notes with a moment show as markers on the waveform; clicking a moment plays it. */
var T = { slug: null, team: false, me: '', msgs: [], votes: [] };          // the thread of the release on screen
function canNote() { const t = cur(); return !!(t && !t.remote && Q.ctx?.slug); }
function myNotes(slug) { return store.get('notes', {})[slug] || []; }
function mine(m) { return m.mine != null ? !!m.mine : store.get('posted', []).includes(m.id); }
async function loadThread(slug) {
  if (!S.site.admin && !S.site.member && !keyOf(slug)) { Object.assign(T, { slug, team: false, me: '', msgs: [] }); return T; }
  try { const r = await api('thread/' + encodeURIComponent(slug) + '?' + qsOf(slug)); Object.assign(T, { slug, team: r.team, me: r.me || '', meta: r.meta || {}, msgs: r.messages, votes: r.votes || [] }); }
  catch { Object.assign(T, { slug, team: false, msgs: [] }); }
  return T;
}
function notesFor(t) {
  const slug = Q.ctx?.slug; if (!slug || !t) return [];
  const all = T.slug === slug && (T.team || S.site?.admin) ? T.msgs : myNotes(slug);
  return all.filter(n => n.track_id === t.id && n.at != null);
}
async function post(slug, body) {
  const me = store.get('me', {});
  const r = await api('feedback?' + qsOf(slug), { slug, name: me.name || '', chat: 1, ...body });
  store.set('posted', [...store.get('posted', []).slice(-500), r.id]);
  T.msgs.push({ id: r.id, track_id: body.track || '', at: body.at ?? null, name: r.name, text: body.text.trim(), created: r.created, mine: 1, ...(T.meta || {}) });
  drawWave(); refreshThreads();
}
/* Someone the site knows (you, a team member, a superfan) writes as themselves: the server takes who from the sign-in
   (authorOf), so they get no address or name fields, no human check and no promo wording, only a line saying who it
   goes out as. Strangers get the form as before. */
function knownAs() {
  const k = S.site?.known;   // from the server's signedAuthor(), so the page and the server agree
  return !k ? null : k.kind === 'owner' ? { name: ART(), as: 'you, the artist' } : { name: k.name || '', as: k.kind === 'fan' ? 'superfan' : 'team member' };
}
const sentAs = k => h('p.mut.sent-as', k.name ? `Sent as ${k.name}, ${k.as}.` : `Sent as ${k.as}.`);
function openNote() {
  if (!canNote()) return;
  const t = cur(), slug = Q.ctx.slug, at = Math.floor(P.E.time), was = !P.E.paused;
  P.E.pause();
  if (T.slug === slug && (T.team || S.site.admin)) return openThread(S.pl, t, at, was);
  const me = store.get('me', {}), k = knownAs();
  const text = h('textarea', { rows: 3, required: true, placeholder: 'What happens here? “Hi-hats too loud”, “love this break”…' });
  const email = h('input', { type: 'email', required: true, value: me.email || '', autocomplete: 'email', placeholder: 'you@example.com' });
  const name = h('input', { type: 'text', value: me.name || '', autocomplete: 'name', placeholder: 'Name / alias' });
  const ask = !k && !me.email, hp = honeypot(), hc = k ? null : humanCheck(), msg = h('div.msg');
  const f = h('form', { onsubmit: async e => {
    e.preventDefault(); msg.className = 'msg'; msg.textContent = 'Saving…';
    try {
      if (!k) store.set('me', { email: email.value, name: name.value });
      await api('feedback?' + qsOf(slug), k ? { slug, track: t.id, at, text: text.value, website: hp.value }
        : { slug, track: t.id, at, text: text.value, email: email.value, name: name.value, website: hp.value, ts: await hc.token() });
      const all = store.get('notes', {}); (all[slug] ||= []).push({ track_id: t.id, at, text: text.value.trim(), created: Date.now() / 1000 }); store.set('notes', all);
      closeModal(); drawWave(); refreshThreads();
      /* where it went, at once: the notes you wrote here are listed under "Your notes" on the release page */
      const panel = $('#notes-panel');
      toast(`Note saved at ${fmtTime(at)}, under Your notes on this page`, panel && { label: 'Show', run: () => panel.scrollIntoView({ behavior: 'smooth', block: 'center' }) });
      if (was) P.E.play();
    } catch (er) { msg.className = 'msg err'; msg.textContent = er.message; hc?.reset(); }
  } },
    h('p.mut', `${t.title} · ${fmtTime(at)}`), h('label.f', h('span', 'Note'), text), k && sentAs(k),
    ask && h('div.two', h('label.f', h('span', 'Email'), email), h('label.f', h('span', 'Name'), name)), hp,
    ask && h('p.consent', `Your email and notes are stored so ${ART()} can read and answer them. `, h('a', { href: '/legal#privacy' }, 'Privacy')),
    hc?.el, h('button.btn.solid', { type: 'submit' }, 'Save note'), msg);
  openModal(h('h2', 'Note at ' + fmtTime(at)), f);
  setTimeout(() => text.focus(), 60);
}

const ago = sec => { const d = Date.now() / 1000 - sec; return d < 60 ? 'just now' : d < 3600 ? Math.floor(d / 60) + ' min' : d < 86400 ? Math.floor(d / 3600) + ' h' : fmtDate(new Date(sec * 1000).toISOString()); };
/* people: everyone on a link has a role, a colour and an avatar (one character or emoji; their initials when empty) */
const PALETTE = ['#d0694a', '#5b9bd5', '#7fb069', '#b07cc6', '#d4a53c', '#4fb3a6', '#d9738f', '#8a9a5b'];
const initials = n => String(n || '?').split(/\s[—–-]\s/).pop().trim().split(/\s+/).map(w => [...w][0] || '').join('').slice(0, 2).toUpperCase() || '?';
const hue = n => PALETTE[[...String(n || '')].reduce((a, ch) => a + ch.codePointAt(0), 0) % PALETTE.length];
/* the artist's own messages show the site's icon (theirs, or the neutral one): a picture cut to a circle, so a logo and a photo both work */
function avatarEl(name, color, av, host) {
  return host ? h('img.av.host', { src: '/icon-192.png', alt: '', title: ART() }) : h('span.av', { style: `--pc:${color || hue(name)}`, title: name || '' }, av || initials(name));
}
function bubble(m, p, redraw) {
  const t = m.track_id && p.tracks.find(x => x.id === m.track_id), host = !!m.host && !m.color, own = mine(m);
  const text = h('p', m.text);
  const changed = () => { redraw?.(); drawWave(); refreshThreads(); };
  const edit = () => {   // the text turns into a box in place: Enter saves, Esc cancels
    const box = h('textarea.bub-e', { rows: 1, value: m.text });
    const done = async save => {
      const v = box.value.trim();
      if (save && v && v !== m.text) {
        try { const r = await api('msg/' + m.id + '?' + qsOf(p.slug), { slug: p.slug, text: v }); m.text = r.text; m.edited = r.edited; }
        catch (e) { return toast(e.message); }
      }
      changed();
    };
    box.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); done(true); } if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(false); } });
    box.addEventListener('input', () => { box.style.height = 'auto'; box.style.height = box.scrollHeight + 'px'; });
    text.replaceWith(box); box.focus(); box.setSelectionRange(box.value.length, box.value.length); box.dispatchEvent(new Event('input'));
  };
  const del = async () => {
    if (!await sure(own ? 'Delete your message?' : `Delete ${m.name || 'this'}’s message?`, own ? null : 'It disappears for everyone.')) return;
    try { await api('msg/' + m.id + '?' + qsOf(p.slug) + '&slug=' + encodeURIComponent(p.slug), undefined, 'DELETE'); }
    catch (e) { return toast(e.message); }
    T.msgs = T.msgs.filter(x => x.id !== m.id); changed();
  };
  const tools = (own || S.site.admin) && h('span.bub-x', own && h('button', { type: 'button', onclick: edit }, 'edit'), h('button', { type: 'button', onclick: del }, 'delete'));
  return h('div.bub' + (own ? '.me' : ''), { style: `--pc:${host ? 'var(--fg)' : m.color || hue(m.name)}` },
    avatarEl(m.name, m.color, m.avatar, host),
    h('div.bub-c', h('div.bub-m', h('b', m.name || 'Someone'), m.role && m.role !== 'other' && h('span.role', m.role),
      m.at != null && t && h('button.at', { type: 'button', title: 'Play this moment', onclick: () => jump(p, t, m.at) }, '@ ' + fmtTime(m.at)),
      h('span', ago(m.created) + (m.edited ? ' · edited' : '')), tools),
      text));
}
/* a thread as a chat: messages, then a box at the bottom (Enter sends, Shift+Enter for a new line) */
function chat(p, t, at = null, onSent) {
  const me = store.get('me', {});
  const list = h('div.chat-l'), name = h('input.chat-n', { type: 'text', value: me.name || '', placeholder: 'Your name', autocomplete: 'name' });
  const box = h('textarea', { rows: 1, placeholder: t ? 'Message about this track…' : 'Message to the team…' });
  let moment = at;
  const chip = h('button.at.chip', { type: 'button', title: 'Remove the moment', onclick: () => { moment = null; chip.remove(); } });
  const draw = () => {
    const ms = T.msgs.filter(m => (m.track_id || '') === (t ? t.id : ''));
    list.replaceChildren(...ms.map(m => bubble(m, p, draw)), ...(ms.length ? [] : [h('p.mut.chat-0', t ? 'No messages on this track yet.' : 'No messages yet. Tracklist ideas, what to cut, what to swap…')]));
    list.scrollTop = list.scrollHeight;
  };
  const send = async () => {
    const text = box.value.trim(); if (!text) return;
    if (!S.site.admin && !name.value.trim() && !T.me) { name.focus(); return toast('Add your name first'); }
    if (!S.site.admin && name.value.trim()) store.set('me', { ...store.get('me', {}), name: name.value.trim() });
    box.disabled = true;
    try { await post(p.slug, { track: t ? t.id : '', at: moment, text }); box.value = ''; moment = null; chip.remove(); draw(); onSent?.(); }
    catch (e) { toast(e.message); }
    box.disabled = false; box.focus();
  };
  box.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } });
  box.addEventListener('input', () => { box.style.height = 'auto'; box.style.height = Math.min(box.scrollHeight, 160) + 'px'; });
  if (moment != null) chip.textContent = '@ ' + fmtTime(moment) + ' ×';
  const el = h('div.chat', list, h('div.chat-c', !S.site.admin && !me.name && !T.me && name, h('div.chat-row', moment != null && chip, box, h('button.btn.solid.sm', { type: 'button', onclick: send }, 'Send'))));
  el.draw = draw; draw();
  return { el, box };
}
/* The greeting on a private link, by the listener's own clock: "Good evening, Maya." The name is the link's label;
   for labels like "Label — Name" only the part after the dash. */
function greeting(label) {
  const name = String(label).split(/\s[—–-]\s/).pop().trim();
  const hr = new Date().getHours();
  const timely = hr < 5 ? `Still up, ${name}?` : `${hr < 12 ? 'Good morning' : hr < 18 ? 'Good afternoon' : 'Good evening'}, ${name}.`;
  /* team members get a different line each visit (the same one while they click around); after a long break, it says how long */
  const v = S.site?.member?.visit;
  if (!v) return timely;
  const away = v.prev ? (v.start - v.prev) / 86400 : null;
  if (away != null && away >= 3) {
    const d = Math.round(away), w = Math.round(away / 7);
    return away >= 13 ? `${w} weeks, ${name}! Welcome back — we missed you.` : `${d} days without you, ${name}. Good to have you back.`;
  }
  const lines = [timely,
    `You look great today, ${name}.`,
    `Hope nobody gave you a hard time today, ${name}.`,
    `${name}! The tracks have been waiting for you.`,
    `Hey ${name}. Hope the day’s been kind to you.`,
    `Welcome back, ${name}. Anyone bothering you? Send them our way.`,
    `There you are. Hi ${name}.`,
    `${name}, you’re the best thing that happened to this page today.`,
    `Good to see you, ${name}. Take your time in here.`,
    away != null && away < 0.5 ? `Back already, ${name}? We like that.` : `Hi ${name}. Grab a coffee, press play.`];
  let k = 0; for (const ch of String(v.start) + name) k = (k * 31 + ch.charCodeAt(0)) >>> 0;
  return lines[k % lines.length];
}

/* tracklist votes: in / maybe / out per person and track */
const VOTES = [['in', 'In'], ['maybe', 'Maybe'], ['out', 'Out']];
function tally(tid) {
  const vs = T.votes.filter(v => v.track_id === tid);
  return VOTES.map(([k]) => [k, vs.filter(v => v.v === k).length]).filter(x => x[1]).map(([k, n]) => `${k} ${n}`).join(' · ');
}
function voteBar(p, t) {
  const el = h('div.vote');
  const draw = () => {
    const mineV = T.votes.find(v => v.track_id === t.id && v.mine)?.v || '';
    const vs = T.votes.filter(v => v.track_id === t.id);
    const who = vs.length ? vs.map(v => h('span.pc', { style: `--pc:${v.host ? 'var(--fg)' : v.color || hue(v.who)}` }, `${v.who}: ${v.v}`)) : null;
    el.replaceChildren(h('span.mut', 'On the album?'), ...VOTES.map(([k, label]) => h('button.btn.sm' + (mineV === k ? '.solid' : ''), { type: 'button', onclick: async () => {
      const v = mineV === k ? '' : k;
      try { await api('vote?' + qsOf(p.slug), { slug: p.slug, track: t.id, v }); } catch (e) { return toast(e.message); }
      T.votes = T.votes.filter(x => !(x.track_id === t.id && x.mine));
      if (v) T.votes.push({ track_id: t.id, v, who: T.me || 'You', mine: true });
      draw(); refreshThreads();
    } }, label)), who && h('small.vote-w', who));
  };
  draw();
  return el;
}
function openThread(p, t, at = null, resume = false) {
  const c = chat(p, t, at);
  openModal(h('h2', t ? t.title : 'Team chat'), t ? voteBar(p, t) : null, h('p.mut', t ? `Track ${p.tracks.indexOf(t) + 1} of “${p.title}” · visible to everyone with a link to this release` : `“${p.title}” · visible to everyone with a link to this release`), c.el);
  setTimeout(() => c.box.focus(), 60);
  const poll = setInterval(async () => {   // new messages from the others while the thread is open
    if (!c.el.isConnected) { clearInterval(poll); if (resume) P.E.play(); return; }
    if (c.el.querySelector('.bub-e')) return;   // not while you're editing a message
    const sig = () => T.msgs.map(m => m.id + ':' + (m.edited || '')).join();
    const n = sig(); await loadThread(p.slug); if (sig() !== n) { c.el.draw(); drawWave(); refreshThreads(); }
  }, 15000);
}
/* under the release: the team chat for the whole release, or (public releases) the listener's own notes */
function notesPanel(p) {
  const el = h('div.panel', { id: 'notes-panel' });
  if (T.slug === p.slug && (T.team || S.site.admin)) {
    const counts = p.tracks.map(t => T.msgs.filter(m => m.track_id === t.id).length);
    el.append(h('h4', 'Team chat'), chat(p, null, null).el);
    if (counts.some(Boolean)) el.append(h('div.nt-h', 'On tracks'), ...p.tracks.map((t, i) => counts[i] && h('button.nt', { type: 'button', onclick: () => openThread(p, t) },
      h('span.nt-t', String(i + 1).padStart(2, '0')), h('span.nt-x', t.title, h('small', ` — ${counts[i]} message${counts[i] > 1 ? 's' : ''}`)))).filter(Boolean));
    return el;
  }
  const order = new Map(p.tracks.map((t, i) => [t.id, i]));
  const ns = myNotes(p.slug).filter(n => order.has(n.track_id)).sort((a, b) => order.get(a.track_id) - order.get(b.track_id) || a.at - b.at);
  el.append(h('h4', 'Your notes'));
  if (!ns.length) el.append(h('p.mut', 'While a track plays, press the note button in the player to pin a note to that moment.'));
  let last = null;
  for (const n of ns) {
    const t = p.tracks[order.get(n.track_id)];
    if (n.track_id !== last) { el.append(h('div.nt-h', `${order.get(n.track_id) + 1}. ${t.title}`)); last = n.track_id; }
    el.append(h('button.nt', { type: 'button', onclick: () => jump(p, t, n.at) }, h('span.nt-t', fmtTime(n.at)), h('span.nt-x', n.text)));
  }
  return el;
}
function refreshThreads() {
  const old = $('#notes-panel'); if (old && S.pl && !old.contains(document.activeElement)) old.replaceWith(notesPanel(S.pl));
  document.querySelectorAll('.row[data-tid] .vt').forEach(b => { const x = tally(b.dataset.tid); b.textContent = x; b.hidden = !x; });
  document.querySelectorAll('.row[data-tid] .chat-n-c').forEach(b => { const n = T.msgs.filter(m => m.track_id === b.dataset.tid).length; b.textContent = n || ''; });
}
function jump(p, t, at) {
  if (cur()?.id === t.id) { P.E.seek(at); if (P.E.paused) P.E.play(); return drawWave(); }
  playTrack(p.tracks, t, ctxOf(p));
  A.addEventListener('loadedmetadata', () => { A.currentTime = at; }, { once: true });
}

/* Listening stats for you: per private link, what was played and how far (see apiListen) */
function listenSummary(rows) {
  const played = rows.filter(r => r.secs >= 20), fin = rows.filter(r => r.done || r.reach >= .9);
  return { played: played.length, finished: fin.length, secs: rows.reduce((a, r) => a + r.secs, 0), last: Math.max(0, ...rows.map(r => r.last)) };
}
function statsPanel(p) {
  const ls = p.listens || [], shares = p.shares || [], people = p.people || {};
  /* one group per person: a team member's links and their own plays count together, under their name */
  const by = new Map();
  for (const s of shares) {
    const k = s.user_id ? 'u:' + s.user_id : s.token;
    if (!by.has(k)) by.set(k, { label: s.user_id ? people[s.user_id]?.name || s.person || s.label : s.label || 'Untitled link', tokens: s.user_id ? [k] : [], hits: 0, team: !!s.user_id });
    const g = by.get(k); g.tokens.push(s.token); g.hits += s.hits || 0;
  }
  for (const r of ls) if (r.share.startsWith('u:') && !by.has(r.share)) by.set(r.share, { label: people[r.share.slice(2)]?.name || 'Someone on the team', tokens: [r.share], hits: 0, team: true });
  const merge = rows => [...rows.reduce((m, r) => { const o = m.get(r.track_id); m.set(r.track_id, o ? { ...o, plays: o.plays + r.plays, secs: o.secs + r.secs, reach: Math.max(o.reach, r.reach), done: o.done || r.done, last: Math.max(o.last, r.last) } : { ...r }); return m; }, new Map()).values()];
  const groups = [...by.values(), { label: 'Without a link', tokens: [''] }]
    .map(g => ({ ...g, token: g.tokens[0], rows: merge(ls.filter(r => g.tokens.includes(r.share))) })).filter(g => g.rows.length || g.token);
  const el = h('div.panel', h('h4', 'Listening'));
  if (!groups.length) return el.append(h('p.mut', 'No plays yet. Plays through your private links show up here per person.')), el;
  for (const g of groups) {
    const sm = listenSummary(g.rows);
    const head = h('summary', h('b', g.label, g.team && h('span.tag', 'team')), h('small', g.rows.length
      ? ` — played ${sm.played} of ${p.tracks.length}, finished ${sm.finished} · ${fmtTime(sm.secs)} heard · ${ago(sm.last)}`
      : ` — ${g.hits ? `opened ${g.hits}×, ` : ''}nothing played yet`));
    const detail = p.tracks.map((t, i) => {
      const r = g.rows.find(x => x.track_id === t.id);
      return h('div.ls', h('span.nt-t', String(i + 1).padStart(2, '0')), h('span.ls-t', t.title),
        h('span.ls-bar', h('i', { style: `--v:${Math.round(Math.min(1, r?.reach || 0) * 100)}` })),
        h('small', r ? `${r.done || r.reach >= .9 ? 'finished' : Math.round(r.reach * 100) + '%'}${r.plays > 1 ? ' · ' + r.plays + '×' : ''}` : '—'));
    });
    el.append(h('details.lsg', head, ...detail));
  }
  return el;
}

/* Plays, for you: every play of this release charted by track, by person or by day, over a chosen range. Click a
   bar to narrow everything to that track or person. Folds away; whether it is open is remembered. */
function playsPanel(p) {
  const st = store.get('plays', {}), V = { by: st.by || 'track', range: st.range || 30, sort: st.sort || 'plays', track: null, who: null, all: false };
  const body = h('div.pl-body'), sum = h('small');
  const el = h('details.panel.plays', { open: st.open !== false, ontoggle: () => { save(); if (el.open && !D) load(); } },
    h('summary', h('h4', 'Plays'), sum), body);
  let D = null;
  const save = () => store.set('plays', { open: el.open, by: V.by, range: V.range, sort: V.sort });
  const tn = Object.fromEntries(p.tracks.map((t, i) => [t.id, { name: t.title, n: i }]));
  const wn = k => !k ? { name: 'Visitors' } : D.who[k] || { name: k.startsWith('u:') ? 'Someone on the team' : 'Old link' };
  async function load() {
    body.replaceChildren(h('p.mut', 'Loading…'));
    try { D = await api('admin/plays/' + encodeURIComponent(p.slug)); draw(); } catch (e) { body.replaceChildren(h('p.mut', e.message)); }
  }
  const seg = (opts, cur, set) => h('div.seg', opts.map(([v, l]) => h('button', { type: 'button', class: v === cur ? 'on' : '', onclick: () => { set(v); save(); draw(); } }, l)));
  function draw() {
    const since = V.range ? Date.now() / 1000 - V.range * 86400 : 0;
    const rows = D.rows.filter(r => r.t >= since && (!V.track || r.k === V.track) && (V.who === null || r.w === V.who));
    const heard = rows.reduce((a, r) => a + r.sec, 0), fin = r => r.f || r.r >= .9;
    sum.textContent = D.rows.length ? ` ${D.rows.length} plays · ${fmtTime(D.rows.reduce((a, r) => a + r.sec, 0))} heard · last ${ago(D.rows.at(-1).t)}` : ' none yet';
    const chips = [V.track && h('button.chip', { type: 'button', onclick: () => { V.track = null; draw(); } }, tn[V.track]?.name || 'Track', ' ×'),
      V.who !== null && h('button.chip', { type: 'button', onclick: () => { V.who = null; draw(); } }, wn(V.who).name, ' ×')].filter(Boolean);
    const ctl = h('div.ps-ctl', seg([['track', 'Tracks'], ['who', 'People'], ['day', 'Days']], V.by, v => V.by = v),
      seg([[7, '7 days'], [30, '30 days'], [90, '90 days'], [0, 'All']], V.range, v => V.range = v),
      V.by !== 'day' && select({ 'aria-label': 'Sort by', value: V.sort, onchange: e => { V.sort = e.target.value; save(); draw(); } },
        [['plays', 'Most played'], ['heard', 'Most heard'], ['fin', 'Most finished'], ['last', 'Latest'], ['name', V.by === 'track' ? 'Track order' : 'Name']]), ...chips);
    const line = h('p.pl-sum', rows.length ? `${rows.length} play${rows.length > 1 ? 's' : ''} · ${fmtTime(heard)} heard · ${Math.round(rows.filter(fin).length / rows.length * 100)}% finished` : 'No plays in this range.');
    body.replaceChildren(ctl, line, rows.length ? V.by === 'day' ? days(rows, since) : bars(rows) : '', rows.length ? recent(rows) : '');
  }
  function bars(rows) {
    const key = V.by === 'track' ? r => r.k : r => r.w, g = new Map();
    for (const r of rows) { const k = key(r), o = g.get(k) || { k, plays: 0, heard: 0, fin: 0, last: 0, people: new Set() }; o.plays++; o.heard += r.sec; o.fin += r.f || r.r >= .9 ? 1 : 0; o.last = Math.max(o.last, r.t); o.people.add(r.w); g.set(k, o); }
    const name = k => V.by === 'track' ? tn[k]?.name || 'Removed track' : wn(k).name;
    const list = [...g.values()].sort(V.sort === 'name' ? (a, b) => V.by === 'track' ? (tn[a.k]?.n ?? 999) - (tn[b.k]?.n ?? 999) : name(a.k).localeCompare(name(b.k)) : (a, b) => b[V.sort] - a[V.sort]);
    const val = o => V.sort === 'heard' ? o.heard : V.sort === 'fin' ? o.fin : o.plays, max = Math.max(1, ...list.map(val));
    return h('div.pl-bars', list.map(o => h('button.pl-row', { type: 'button', title: 'Show only this', onclick: () => { V.by === 'track' ? V.track = o.k : V.who = o.k; V.by = V.by === 'track' ? 'who' : 'track'; draw(); } },
      h('span.pl-n', name(o.k), V.by === 'who' && D.who[o.k]?.team && h('span.tag', 'team')),
      h('span.pl-bar', h('i', { style: `--v:${val(o) / max * 100}` })),
      h('small', `${o.plays}× · ${fmtTime(o.heard)} · ${o.fin} done${V.by === 'track' && o.people.size > 1 ? ` · ${o.people.size} people` : ''}`))));
  }
  function days(rows, since) {
    const day = t => Math.floor((t - new Date().getTimezoneOffset() * -60) / 86400), last = day(Date.now() / 1000), first = since ? day(since) + 1 : day(rows[0].t);
    const n = Math.max(1, last - first + 1), c = new Array(n).fill(0), hd = new Array(n).fill(0);
    for (const r of rows) { const i = day(r.t) - first; if (i >= 0 && i < n) { c[i]++; hd[i] += r.sec; } }
    const max = Math.max(1, ...c), W = 600, H = 120, bw = W / n;
    const lab = i => new Date((first + i) * 86400000 + new Date().getTimezoneOffset() * 60000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
    const svg = `<svg viewBox="0 0 ${W} ${H + 16}" preserveAspectRatio="none" role="img" aria-label="Plays per day">` + c.map((v, i) => v ? `<rect x="${i * bw + bw * .15}" y="${H - v / max * H}" width="${Math.max(1, bw * .7)}" height="${v / max * H}"><title>${lab(i)}: ${v} play${v > 1 ? 's' : ''}, ${fmtTime(hd[i])} heard</title></rect>` : '').join('') +
      `<line x1="0" x2="${W}" y1="${H}" y2="${H}"/></svg>`;
    const box = h('div.pl-days'); box.innerHTML = svg;
    return h('div', box, h('div.pl-axis', h('small', lab(0)), h('small', `most: ${max} a day`), h('small', lab(n - 1))));
  }
  /* date and time are put together here: in one call, Safari writes "23 Nov at 10:14", too long for the column */
  function when(sec) {
    const d = new Date(sec * 1000);
    return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) + ' ' + d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  }
  function recent(rows) {
    const list = rows.slice().reverse(), show = V.all ? list : list.slice(0, 12);
    return h('div.pl-recent', h('h5', 'Each play'), h('div.pl-list', show.map(r => h('div.pl-play', h('small', when(r.t)),
      h('span', wn(r.w).name), h('span.ls-t', tn[r.k]?.name || 'Removed track'), h('small', fmtTime(r.sec)), h('small', r.f || r.r >= .9 ? 'finished' : Math.round(r.r * 100) + '%')))),
      list.length > 12 && h('button.btn', { type: 'button', onclick: () => { V.all = !V.all; draw(); } }, V.all ? 'Show fewer' : `Show all ${list.length}`));
  }
  if (el.open) load();
  return el;
}

/* Supporters (see apiSupporters): who bought this or holds a superfan pass and chose to be shown, with their line and
   favourite track; the rest as a grid of small pictures or initials. Above it, for you: "You own this". */
const supQs = p => { const q = qsOf(p.slug), o = store.get('owned', {})[p.slug]; if (o) q.set('o', o); return q.toString(); };
function supAv(x, big) { return x.pic ? h('img.sup-pic' + (big ? '.big' : ''), { src: x.pic, alt: '', title: x.name, loading: 'lazy' }) : h('span.av' + (big ? '.big' : ''), { style: `--pc:${hue(x.name)}`, title: x.name }, initials(x.name)); }
function supportersPanel(p) {
  const el = h('section.sup', { id: 'supporters' });
  const load = async () => {
    let d; try { d = await api('supporters/' + encodeURIComponent(p.slug) + '?' + supQs(p)); } catch { return; }
    const words = d.list.filter(x => x.text), rest = d.list.filter(x => !x.text), me = d.me;
    const own = me.own ? h('p.sup-own', '♥ You own this', me.own.order && h('a', { href: '/order/' + me.own.order }, me.own.kind === 'track' ? 'your download' : 'your downloads'))
      : me.fan ? h('p.sup-own', '♥ You have this as a superfan') : null;
    const fav = id => p.tracks.find(t => t.id === id)?.title;
    const admin = x => S.site.admin && h('span.sup-adm', x.pic && h('button', { type: 'button', onclick: () => adm(x, 'pic') }, 'remove picture'), h('button', { type: 'button', onclick: () => adm(x, 'all') }, 'hide'));
    const adm = async (x, what) => { if (!await sure(what === 'pic' ? `Remove ${x.name}’s picture?` : `Take ${x.name} off the supporters?`, null, 'Yes')) return;
      try { await api('admin/supporter/' + encodeURIComponent(p.slug), { id: x.id, what }); load(); } catch (e) { toast(e.message); } };
    el.replaceChildren(...[own,
      (d.list.length || me.can) && h('h4.sup-h', 'supported by'),
      ...words.map(x => h('div.sup-row', supAv(x, true), h('div', h('b', x.name), x.fan && h('span.tag', 'superfan'), ' ', h('i', x.text), fav(x.fav) && h('i.sup-fav', ' Favourite track: ' + fav(x.fav) + '.'), admin(x)))),
      rest.length ? h('div.sup-grid', rest.map(x => h('span.sup-cell', supAv(x), admin(x)))) : '',
      me.can && h('button.btn.sm.sup-me', { type: 'button', onclick: () => supForm(p, me, load) }, me.row ? 'Change your entry' : 'Add yourself to the supporters')].filter(Boolean));
  };
  load();
  return el;
}
/* a picture: cropped square and shrunk to 160 px in the browser, so only a small JPEG is sent */
const shrink = file => new Promise((res, rej) => { const img = new Image(); img.onload = () => { const n = 160, cv = document.createElement('canvas'); cv.width = cv.height = n;
  const s = Math.min(img.width, img.height); cv.getContext('2d').drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, n, n); URL.revokeObjectURL(img.src); res(cv.toDataURL('image/jpeg', .85)); };
  img.onerror = () => rej(new Error('That file is not a picture we can read.')); img.src = URL.createObjectURL(file); });
function supForm(p, me, done) {
  const row = me.row || {};
  let pic;   // undefined: keep, '': remove, data URL: new
  const name = h('input', { type: 'text', value: me.name || '', maxLength: 40, required: true, placeholder: 'Name or alias' });
  const text = h('textarea', { rows: 3, maxLength: 300, placeholder: 'A line about it (optional)' }); text.value = row.text || '';
  const fav = select({ value: row.fav || '' }, [['', '—'], ...p.tracks.map(t => [t.id, t.title])]);
  const prev = h('span.sup-prev'), show = () => prev.replaceChildren(supAv({ name: name.value || '?', pic: pic === undefined ? row.pic : pic }, true));
  const file = h('input', { type: 'file', accept: 'image/*', hidden: true, onchange: async () => { try { pic = await shrink(file.files[0]); show(); } catch (e) { toast(e.message); } } });
  name.oninput = show; show();
  const msg = h('div.msg');
  const send = async body => { try { await api('supporters/' + encodeURIComponent(p.slug) + '?' + supQs(p), body); closeModal(); done(); } catch (e) { msg.className = 'msg err'; msg.textContent = e.message; } };
  openModal(h('h2', me.row ? 'Your entry' : 'Add yourself'),
    h('form', { onsubmit: e => { e.preventDefault(); send({ name: name.value, text: text.value, fav: fav.value, pic }); } },
      h('p.mut', 'Shown publicly under this release: the name you give, your line, favourite track and picture. Never your email. Change or remove it any time.'),
      h('div.sup-picrow', prev, h('div', h('button.btn.sm', { type: 'button', onclick: () => file.click() }, 'Choose a picture'), ' ',
        h('button.btn.sm', { type: 'button', onclick: () => { pic = ''; show(); } }, 'Initials instead'), file)),
      h('label.f', h('span', 'Name'), name), h('label.f', h('span', 'Your line'), text), h('label.f', h('span', 'Favourite track'), fav), msg,
      h('div.inline', h('button.btn.solid', { type: 'submit' }, 'Save'), me.row && h('button.btn', { type: 'button', onclick: () => send({ remove: true }) }, 'Remove me'))));
}

/* Dropdowns. Every field that opens a list uses openList(), so they all look and behave the same (.dd in style.css):
     select()   choose one of a few; a longer list gets a search field. Used like a <select>: .value, change events
     suggest()  a text field that offers names; anything else can be typed too
     a button with { menu } in openList(): a short menu of things to do
   An option is 'text', [value, label] or { value, label, sub, img, group }. The list opens below its field, or above
   it where there is more room. Never use a plain <select> or <datalist>: they open the browser's own list. */
const plain = x => String(x || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const ddItem = x => Array.isArray(x) ? { value: String(x[0]), label: String(x[1]) } : typeof x === 'object' ? { ...x, value: String(x.value) } : { value: String(x), label: String(x) };
/* img: a cover; art: instead of it, a small drawing for a choice that is no release */
const ddRow = (x, pic) => [pic && (x.img ? h('img', { src: x.img, alt: '', loading: 'lazy' }) : x.art ? drawn('span.dd-ph.dd-art', { 'aria-hidden': 'true' }, `<svg viewBox="0 0 34 34">${x.art}</svg>`) : h('span.dd-ph')), h('span.dd-t', h('b', x.label), x.sub && h('small', x.sub))];
const plOpt = (p, o) => ({ value: p.id, label: p.title, img: coverOf(p, true), ...o });   // a release or playlist as an option
const ddMatch = text => { const w = plain(text).split(/\s+/).filter(Boolean); return x => w.every(y => plain(`${x.label} ${x.sub || ''}`).includes(y)); };
const ddRows = (shown, row) => { let g; return shown.length ? shown.flatMap((x, i) => { const head = x.group && x.group !== g && h('div.dd-g', { role: 'presentation' }, x.group); g = x.group; return [head, row(x, i)].filter(Boolean); }) : [h('p.dd-none', 'Nothing matches.')]; };
let DD = null, ddN = 0;   // the open list
function closeList(back) {
  if (!DD) return;
  const { field, box, veil, off } = DD; DD = null;
  off.abort(); box.remove(); veil?.remove();
  field.setAttribute('aria-expanded', 'false'); field.removeAttribute('aria-controls'); field.removeAttribute('aria-activedescendant');
  if (back) field.focus({ preventScroll: true });
}
/* o: items, value (the chosen one), pick(item). menu: the list's name, for a button whose rows do something instead of
   being chosen (Share in a track's row): then it is a menu to screen readers and has the focus itself.
   In a text field nothing is picked until you move to it: typing something else is fine. */
function openList(field, o) {
  closeList();
  const typed = field.tagName === 'INPUT', find = !typed && o.items.length > 8, pics = o.items.some(x => x.img), id = 'dd-' + ++ddN, off = new AbortController();
  const rows = h('div.dd-rows', o.menu ? { id, role: 'menu', 'aria-label': o.menu, tabIndex: -1 } : { id, role: 'listbox' });
  const q = typed ? field : find ? h('input.dd-q', { type: 'text', placeholder: 'Search…', 'aria-label': 'Search this list', autocomplete: 'off', enterKeyHint: 'search', role: 'combobox', 'aria-expanded': 'true', 'aria-controls': id }) : null;
  const box = h('div.dd-l', !typed && q, rows);
  let shown = [], at = -1, up = null, keys = '', last = 0;
  const mark = (i, scroll) => {
    at = i;
    const all = rows.querySelectorAll('.dd-o'), b = all[i];
    all.forEach((x, n) => x.classList.toggle('on', n === i));
    for (const el of new Set(o.menu ? [rows] : [field, q])) if (el) b ? el.setAttribute('aria-activedescendant', b.id) : el.removeAttribute('aria-activedescendant');
    if (b && scroll) rows.scrollTop = Math.max(Math.min(rows.scrollTop, i ? b.offsetTop : 0), b.offsetTop + b.offsetHeight - rows.clientHeight);
  };
  const place = () => {
    if (!field.isConnected) return closeList();
    const r = field.getBoundingClientRect(), v = window.visualViewport, top = (v ? v.offsetTop : 0) + 8, end = (v ? v.offsetTop + v.height : innerHeight) - 8, W = document.documentElement.clientWidth - 16;
    box.style.minWidth = Math.min(r.width, W) + 'px'; box.style.maxWidth = Math.min(Math.max(r.width, 420), W) + 'px';
    const need = Math.min(box.offsetHeight - rows.clientHeight + rows.scrollHeight, 380), below = end - r.bottom - 4, above = r.top - 4 - top;
    if (up === null) up = below < need && above > below;   // the side stays the same while you type
    const room = Math.max(up ? above : below, Math.min(160, end - top));
    box.style.maxHeight = Math.min(need, room) + 'px';
    const y = up ? r.top - 4 - box.offsetHeight : r.bottom + 4;
    box.style.top = Math.max(top, Math.min(y, end - box.offsetHeight)) + 'px';
    box.style.left = Math.max(8, Math.min(r.left, 8 + W - box.offsetWidth)) + 'px';
  };
  const choose = x => { closeList(!typed); o.pick(x); };
  const draw = () => {
    shown = o.items.filter(ddMatch(q?.value));
    if (typed && !shown.length) return closeList();
    rows.replaceChildren(...ddRows(shown, (x, i) => h('button.dd-o', { type: 'button', id: `${id}-${i}`, role: o.menu ? 'menuitem' : 'option', tabIndex: -1, 'aria-selected': o.menu ? null : String(x.value === o.value),
      onmousedown: e => e.preventDefault(), onmousemove: () => at !== i && mark(i), onclick: () => choose(x) }, ddRow(x, pics))));
    mark(typed ? -1 : q?.value.trim() ? 0 : Math.max(0, shown.findIndex(x => x.value === o.value)), true);
    place();
  };
  const key = e => {
    const n = shown.length, stop = () => { e.preventDefault(); e.stopPropagation(); };
    if (e.key === 'Escape') { stop(); closeList(true); }
    else if (e.key === 'Tab') closeList(!typed);
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { stop(); if (n) mark(at < 0 ? (e.key === 'ArrowDown' ? 0 : n - 1) : (at + (e.key === 'ArrowDown' ? 1 : -1) + n) % n, true); }
    else if (!q && (e.key === 'Home' || e.key === 'End')) { stop(); mark(e.key === 'Home' ? 0 : n - 1, true); }
    else if (e.key === 'Enter' || (!q && e.key === ' ' && !keys)) { if (typed && at < 0) return closeList(); stop(); if (!e.isComposing && shown[at]) choose(shown[at]); }
    else if (e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.stopPropagation();   // page shortcuts like "/" wait while a list is open
      if (q) { if (document.activeElement !== q) q.focus(); return; }
      e.preventDefault();   // no search field: jump to what you type
      keys = e.timeStamp - last > 700 ? e.key : keys + e.key; last = e.timeStamp;
      const i = shown.findIndex(x => plain(x.label).startsWith(plain(keys))); if (i >= 0) mark(i, true);
    }
  };
  /* behind the list: a tap outside only closes it, whatever it lands on */
  const veil = typed ? null : h('div.dd-veil', { onclick: () => closeList(true) });
  veil?.addEventListener('wheel', e => e.preventDefault(), { passive: false });
  veil?.addEventListener('touchmove', e => e.preventDefault(), { passive: false });
  if (q && !typed) { q.oninput = draw; q.onkeydown = key; }
  document.body.append(...[veil, box].filter(Boolean));
  DD = { field, box, veil, off, key, draw };
  field.setAttribute('aria-expanded', 'true'); field.setAttribute('aria-controls', id);
  const fit = () => { up = null; place(); };   // the phone's keyboard came or went, or the phone was turned: choose the side again
  for (const [t, n, f] of [[window, 'resize', fit], [window.visualViewport, 'resize', fit], [window.visualViewport, 'scroll', place]]) t?.addEventListener(n, f, { signal: off.signal });
  window.addEventListener('scroll', e => { if (!box.contains(e.target)) place(); }, { capture: true, signal: off.signal });
  if (o.menu) { rows.onkeydown = key; rows.focus({ preventScroll: true }); }
  else if (!typed) field.focus({ preventScroll: true });   // Safari doesn't focus a clicked button
  if (find && matchMedia('(pointer: fine)').matches) q.focus({ preventScroll: true });   // on touch the keyboard waits until you tap the search
  draw();
}
/* o: value, ph (shown while nothing is chosen), onchange and other attributes. el.set(options, value) changes the options. */
function select(o, opts) {
  if (Array.isArray(o)) { opts = o; o = {}; }
  const { value, ph, ...attrs } = o;
  let items = [], now = '';
  const el = h('button.dd', { type: 'button', role: 'combobox', 'aria-haspopup': 'listbox', 'aria-expanded': 'false', ...attrs });
  const show = () => { const x = items.find(i => i.value === now); el.textContent = x ? tp(x.label) : ph || '\u00a0'; el.classList.toggle('dd-empty', !x); };
  Object.defineProperty(el, 'value', { get: () => now, set: v => { now = items.some(x => x.value === String(v)) ? String(v) : ''; show(); } });
  el.set = (list, v) => { items = list.filter(Boolean).map(ddItem); el.value = items.some(x => x.value === String(v)) || ph ? v ?? '' : items[0]?.value; };
  const open = () => openList(el, { items, value: now, pick: x => {
    if (x.value === now) return;
    el.value = x.value;
    for (const t of ['input', 'change']) el.dispatchEvent(new Event(t, { bubbles: true }));
  } });
  el.addEventListener('click', () => DD?.field === el ? closeList() : open());
  el.addEventListener('keydown', e => {
    if (DD?.field === el) DD.key(e);
    else if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) { e.preventDefault(); open(); }
  });
  el.set(opts || [], value);
  return el;
}
function suggest(inp, list) {
  const items = list.map(ddItem);
  const open = () => DD?.field === inp ? DD.draw() : openList(inp, { items, pick: x => {
    inp.value = x.value;
    for (const t of ['input', 'change']) inp.dispatchEvent(new Event(t, { bubbles: true }));
    closeList();
  } });
  inp.autocomplete = 'off'; inp.setAttribute('role', 'combobox'); inp.setAttribute('aria-autocomplete', 'list'); inp.setAttribute('aria-expanded', 'false');
  for (const t of ['focus', 'click', 'input']) inp.addEventListener(t, open);
  inp.addEventListener('blur', () => setTimeout(() => { if (DD?.field === inp && document.activeElement !== inp) closeList(); }, 120));
  inp.addEventListener('keydown', e => { if (DD?.field === inp) DD.key(e); else if (e.key === 'ArrowDown') { e.preventDefault(); open(); } });
  return inp;
}

/* Search everything: releases, tracks (asked from the server), mixes, press, dates and merch. */
function openSearch() {
  const s = S.site, inp = h('input.sr-i', { type: 'text', placeholder: 'Releases, tracks, mixes, dates…', autocomplete: 'off', enterKeyHint: 'search' }), out = h('div.sr-l');
  const hit = (q, ...f) => q.every(w => plain(f.join(' ')).includes(w));
  let n = 0;
  const row = (img, title, sub, act) => h('button.sr-o', { type: 'button', onclick: act }, ddRow({ img, label: title, sub }, true));
  const group = (name, rows) => rows.length ? [h('h5.sr-h', name), ...rows] : [];
  const goTo = async (url, then) => { closeModal(); await go(url); then?.(); };
  const draw = async () => {
    const raw = inp.value.trim(), q = plain(raw).split(/\s+/).filter(Boolean), my = ++n;
    if (!q.length) return out.replaceChildren(h('p.mut', 'Type to search.'));
    const rel = s.playlists.filter(p => hit(q, p.title, p.artist, p.kind, placeLine(p), (p.date || '').slice(0, 4))).slice(0, 8)
      .map(p => row(coverOf(p, true), p.title, [p.artist, p.kind, (p.date || '').slice(0, 4)].filter(Boolean).join(' · '), () => goTo('/p/' + p.slug)));
    const media = (s.media || []).filter(m => hit(q, m.title, m.by, m.provider)).slice(0, 8)
      .map(m => row(m.thumb, m.title, [m.by, m.kind === 'press' ? 'press' : PROVIDER[m.provider]].filter(Boolean).join(' · '),
        () => m.kind === 'listen' ? (closeModal(), playMedia(mediaItems(s.media, 'listen'), mediaItems(s.media, 'listen').find(x => x.id === m.id) || m)) : window.open(m.url, '_blank', 'noopener')));
    const shows = (s.shows || []).filter(x => hit(q, x.venue, x.city, x.date, x.note)).slice(0, 6).map(x => row(null, [x.venue, x.city].filter(Boolean).join(', '), x.date && fmtDate(x.date), () => goTo('/#live')));
    const merch = (s.merch || []).filter(x => hit(q, x.title)).slice(0, 6).map(x => row(x.image, x.title, x.price, () => x.url && okLink(x.url) ? window.open(x.url, '_blank', 'noopener') : goTo('/#merch')));
    const paint = tr => out.replaceChildren(...group('Releases', rel), ...group('Tracks', tr), ...group('Mixes & press', media), ...group('Live', shows), ...group('Merch', merch),
      ...(rel.length + tr.length + media.length + shows.length + merch.length ? [] : [h('p.mut', tr === null ? 'Searching…' : 'Nothing found.')]));
    paint([]);
    if (raw.length < 2) return;
    let tr = [];
    try { tr = (await api('search?q=' + encodeURIComponent(raw))).tracks; } catch {}
    if (my !== n) return;
    paint(tr.map(t => row(cover(t.cover, true) || coverOf({ cover: t.pcover, title: t.ptitle }, true), t.title, [t.artist, t.ptitle].filter(Boolean).join(' · '),
      () => goTo('/p/' + t.slug, () => { const r = document.querySelector(`.row[data-tid="${t.id}"]`); if (r) { r.scrollIntoView({ block: 'center' }); r.click(); } }))));
  };
  let tm; inp.oninput = () => { clearTimeout(tm); tm = setTimeout(draw, 160); };
  openModal(h('div.sr', h('div.sr-top', inp, h('button.ic.sr-x', { type: 'button', onclick: closeModal, 'aria-label': 'Close' }, I('close'))), out));
  draw(); setTimeout(() => inp.focus(), 30);
}
document.addEventListener('keydown', e => { if ((e.key === '/' || (e.key === 'k' && (e.metaKey || e.ctrlKey))) && !e.target.closest('input,textarea,select,[contenteditable]') && $('#modal').hidden) { e.preventDefault(); openSearch(); } });

/* feedback form, promo-pool lookup, download panel */
/* What comes with a release. box: short things that sit under the cover on wide screens (stems, downloads);
   wide: what needs room and goes under the tracks there (links, plays, chat, supporters, feedback). Phones show box, then wide. */
function gate(p) {
  const box = h('div'), wide = h('div.pl-wide');
  const me = store.get('me', {});
  const unlock = g => { const gs = store.get('grants', {}); gs[p.slug] = g; store.set('grants', gs); toast('Downloads unlocked'); route(); };

  /* Two separate things: the whole release as one zip (FLAC or MP3, and WAV or AIFF when every track has its original —
     else WAV/AIFF are made in the browser, one track at a time), and the format the ↓ next to each track gives. */
  function downloads() {
    const all = [...new Set(p.tracks.flatMap(t => t.formats))], lossless = all.includes('flac'), oz = lossless && origZip(p.tracks);
    const zipUrl = f => { const q = qsOf(p.slug); q.set('p', p.slug); q.set('fmt', f); return '/dl/zip?' + q; };
    const sel = select({ 'aria-label': 'Format for single tracks', value: all.includes(curFmt()) ? curFmt() : 'mp3', onchange: () => { store.set('fmt', sel.value); note(); } },
      ['flac', 'wav', 'aiff', 'mp3'].filter(f => all.includes(f)).map(f => [f, FMT[f]]));
    store.set('fmt', sel.value);
    const hint = h('p.msg.dl-note');
    const only = h('p.msg.dl-note'), miss = p.tracks.filter(mp3Only);
    const note = () => { hint.textContent = pcmNote(p.tracks, sel.value); hint.hidden = !hint.textContent;
      only.textContent = mp3Note(p.tracks, sel.value); only.hidden = !only.textContent; wide.parentNode?.querySelectorAll('.dl-only').forEach(x => { x.hidden = sel.value === 'mp3'; }); };
    /* for the artist: which tracks, each with the way to its lossless file */
    const upload = S.site.admin && miss.length > 0 && h('div.dl-miss', h('p.msg', `Only you see this: upload the WAV, AIFF or FLAC to offer ${miss.length === 1 ? 'it' : 'them'} lossless too.`),
      h('div.links', miss.slice(0, 6).map(t => h('button.btn.sm', { type: 'button', title: 'The track keeps its title, plays and place', onclick: () => replaceAudio(t) }, `Upload “${t.title}”`))), miss.length > 6 && h('p.msg', `And ${miss.length - 6} more: open a track’s details and press Replace audio.`));
    note();
    return h('div.panel.dl-panel', h('h4', 'Download'),
      h('h5', 'Whole release'),
      h('div.inline', oz && h('a.btn.solid', { href: zipUrl(oz) }, `${FMT[oz]} .zip`), lossless && h('a.btn' + (oz ? '' : '.solid'), { href: zipUrl('flac') }, 'FLAC .zip'), h('a.btn' + (lossless ? '' : '.solid'), { href: zipUrl('mp3') }, 'MP3 .zip')),
      h('p.msg', oz ? `The ${FMT[oz]} .zip holds the artist’s original files. For ${oz === 'wav' ? 'AIFF' : 'WAV'}, download the tracks one by one below.`
        : lossless ? 'The whole release comes as FLAC or MP3 only. For WAV or AIFF, download the tracks one by one below.' : 'All tracks as MP3 320 in one zip.'),
      h('h5', 'Single tracks'),
      lossless ? h('div.inline', h('span', 'Use ', I('down'), ' next to a track to get it as'), sel) : h('p.msg', 'Use ', I('down'), ' next to a track to get its MP3.'),
      hint, only, upload);
  }

  function form() {
    const k = knownAs();
    if (k) {   // someone the site knows: the text and Send (see knownAs)
      const text = h('textarea', { required: true, placeholder: 'What do you think? Favourite track?' }), hp = honeypot(), msg = h('div.msg');
      const f = h('form.panel', { onsubmit: async e => {
        e.preventDefault(); msg.className = 'msg'; msg.textContent = 'Sending…';
        try {
          await api('feedback?' + qsOf(p.slug), { slug: p.slug, text: text.value, website: hp.value });
          f.replaceWith(h('div.panel', h('h4', 'Thank you'), h('p', `Sent to ${ART()}. Only ${ART()} reads it, in their Feedback.`)));
        } catch (er) { msg.className = 'msg err'; msg.textContent = er.message; }
      } }, h('h4', 'Leave feedback'), h('label.f', h('span', 'Feedback'), text), hp, sentAs(k), h('button.btn.solid', { type: 'submit' }, 'Send'), msg);
      return f;
    }
    const email = h('input', { type: 'email', required: true, value: me.email || '', autocomplete: 'email', placeholder: 'you@example.com' });
    const name = h('input', { type: 'text', value: me.name || '', autocomplete: 'name', placeholder: 'Name / alias' });
    const text = h('textarea', { required: true, placeholder: 'What do you think? Favourite track?' });
    const hp = honeypot(), hc = humanCheck();
    const msg = h('div.msg');
    const promo = p.download === 'promo' && !p.can_download;
    const f = h('form.panel', { onsubmit: async e => {
      e.preventDefault(); msg.className = 'msg'; msg.textContent = 'Sending…';
      try {
        store.set('me', { email: email.value, name: name.value });
        const r = await api('feedback?' + qsOf(p.slug), { slug: p.slug, email: email.value, name: name.value, text: text.value, website: hp.value, ts: await hc.token() });
        if (promo) return f.replaceWith(choice(email.value, name.value));
        f.replaceWith(h('div.panel', h('h4', 'Thank you'), h('p', 'Your feedback has been sent.')));
      } catch (er) { msg.className = 'msg err'; msg.textContent = er.message; hc.reset(); }
    } },
      h('h4', promo ? 'Feedback → download' : 'Leave feedback'),
      promo && h('p', 'Leave a line of feedback with your email. If you are in the promo pool, the download link comes to that address.'),
      h('div.two', h('label.f', h('span', 'Email'), email), h('label.f', h('span', 'Name'), name)),
      h('label.f', h('span', 'Feedback'), text), hp,
      h('p.consent', `Your email and message are stored so ${ART()} can read and answer them and manage promo access. `, h('a', { href: '/legal#privacy' }, 'Privacy')),
      hc.el, h('button.btn.solid', { type: 'submit' }, 'Send'), msg);
    return f;
  }

  function choice(email, name) {
    const msg = h('div.msg');
    const el = h('div.panel', h('h4', 'Thank you — feedback received'),
      h('p', `If ${email} is in the promo pool, the download link is on its way there. Not in it yet?`));
    if (modOn('promo')) el.append(h('div.actions', h('button.btn', { onclick: () => openApply({ email, name }) }, 'Apply for the promo pool')));
    if (p.donation) {
      const hc = humanCheck();
      const claim = h('button.btn', { hidden: true, onclick: async () => { try { unlock((await api('claim', { slug: p.slug, email, name, ts: await hc.token() })).grant); } catch (er) { msg.textContent = er.message; hc.reset(); } } }, 'I have donated — unlock');
      el.append(h('h4.mt-5', 'Or download for a donation'), p.donation.note && h('p', p.donation.note),
        h('div.inline', h('a.btn.solid', { href: p.donation.url, target: '_blank', rel: 'noopener', onclick: () => { claim.hidden = false; } }, 'Donate', I('out')), claim), hc.el);
    }
    el.append(msg);
    return el;
  }

  if (p.stems) box.append(exPanel(h('div.panel', h('h4', 'Stems'), h('p.mut', 'The multitrack stems, straight from the studio folder — always the latest version.'),
    h('a.btn.solid', { href: p.stems, target: '_blank', rel: 'noopener' }, 'Open stems folder', I('out'))), p, 'stems'));
  if (p.can_download && p.tracks.length) box.append(p.download === 'free' ? downloads() : exPanel(downloads(), p, 'download'));
  if (p.member) wide.append(exPanel(sharePanel(p), p, 'share'));
  if (S.site.admin && p.tracks.length) wide.append(exPanel(playsPanel(p), p, 'stats'));
  else if (p.member && p.tracks.length) wide.append(exPanel(statsPanel(p), p, 'stats'));
  if (p.tracks.length) wide.append(notesPanel(p));
  if (p.tracks.length && p.visibility !== 'private') wide.append(supportersPanel(p));
  if (!S.site.admin && !T.team) wide.append(form());   // the team talks in the chat instead
  return { box: box.childElementCount ? box : null, wide: wide.childElementCount ? wide : null };
}

/* Impressum + privacy notice. Facts come from Admin → Your page (Profile, Legal page); the text describes what this site really does. */
/* ---------------------------------------------------------------- superfan pass: the deal, the locked page, the account */
const fanDeal = () => S.site.settings.fan_text || 'One payment, twelve months. You hear what I am working on before anyone else: drafts, work in progress, things that may never come out. No subscription — it simply ends after a year.';
function fanBox(p) {
  const st = S.site.settings, price = +st.fan_price || 0, open = price && !st.fan_low && (st.shop === 'on' || (st.shop === 'admin' && S.site.admin));
  const ok = h('input', { type: 'checkbox' }), pf = priceField(price);
  const box = payBox({ cents: () => pf.cents(), label: (c, by) => `Become a superfan · ${c || '—'}${payBy().length > 1 && by === 'paypal' ? ' with PayPal' : ''}`,
    ready: () => pf.cents() == null ? `The lowest price is ${eur(price)}.` : !ok.checked ? 'Please tick the box above first.' : '', go: w => api('shop/pass', { waiver: true, cents: pf.cents(), ...w }), mail: 'Your email, for signing in' });
  pf.onchange = () => box.sync(); box.sync();
  const lapsed = S.site.fan && !S.site.fan.active;
  return h('div.fan-box', p && h('p.dlg-lead', `“${p.title}” is for superfans.`),
    lapsed && h('p.dlg-warn', `Your pass ran out on ${new Date(S.site.fan.until * 1000).toISOString().slice(0, 10)}. Another year works the same way.`),
    fanDeal().split(/\n\s*\n/).map(x => h('p', x.trim())),
    h('p.msg', 'Listening only: superfan music streams here and can’t be downloaded.'),
    open ? [st.shop_env !== 'live' && h('p.dlg-warn', testSays()),
      h('div.name-price', h('label.f', h('span', 'Your price for 12 months, €'), pf.el), pf.note),
      h('label.check', ok, h('span', 'I want access right away and know that my right of withdrawal ends once it is given.')),
      st.shop_tax_note && h('p.msg', st.shop_tax_note), box.field, box.low, h(box.ways.length > 1 ? 'div.pay-btns' : 'div.actions', box.btns), box.msg]
      : h('p.msg', 'The pass is not on sale yet.'),
    !S.site.fan && h('details.fan-in', h('summary', 'Already a superfan? Sign in'), signinRequest()));
}
function openFan(p) { openModal(h('h2', 'Superfan'), fanBox(p)); }
/* The locked page: what is inside is real (number of tracks, their lengths, how much the superfans talk), but
   blurred. The server sends only lengths and the track notes (public anyway) — no titles, no audio, no message text — so the blur hides nothing that
   could be read from the page source. */
const fogWords = 'lorem ipsum dolor sit amet sed do tempor magna aliqua enim minim veniam nostrud ullamco laboris nisi aliquip commodo'.split(' ');
function fog(len, seed) {   // stand-in text of about `len` characters
  let out = '', i = seed * 7;
  while (out.length < len) out += (out ? ' ' : '') + fogWords[i++ % fogWords.length];
  return out.slice(0, Math.max(3, len)).replace(/^./, ch => ch.toUpperCase());
}
const unlockBtn = (p, label = 'Unlock with a superfan pass') => h('button.btn.solid', { type: 'button', onclick: () => openFan(p) }, I('lock'), label);
function viewLocked(p) {
  document.title = `${p.title} — ${p.artist || S.site.settings.artist}`;
  const shape = p.shape || [];
  const tracks = shape.length ? h('div.fog-list', h('div.fog-bar', h('p', `${shape.length} track${shape.length > 1 ? 's' : ''} for superfans`), unlockBtn(p)),
    h('div.tracks', shape.map((t, i) => h('div.row.fog-row',
      h('span.n', String(i + 1).padStart(2, '0')), h('span.tt', h('b.fog', { 'aria-hidden': 'true' }, fog(t.len, i)), t.note && h('i.note', ...linkify(t.note))), h('span.d', t.d ? fmtTime(t.d) : '')))))
    : h('p.mut', 'Nothing inside yet — the first tracks are on their way.');
  const talk = h('div');
  if (modOn('chat')) api('fanchat/' + encodeURIComponent(p.slug)).then(r => {
    if (!r.n) return;
    talk.replaceChildren(h('h4.fog-h', 'Superfan chat', h('span.mut', ` · ${r.n} message${r.n > 1 ? 's' : ''}`)), h('div.fog-wrap',
      h('div.chat-l.fog', { 'aria-hidden': 'true' }, r.shape.map((m, i) => h('div.bub' + (m.host ? '.host' : ''), { style: `--pc:${m.host ? 'var(--fg)' : PALETTE[i % PALETTE.length]}` },
        h('span.av', { style: `--pc:${m.host ? 'var(--fg)' : PALETTE[i % PALETTE.length]}` }, m.host ? initials(ART()).slice(0, 1) : '·'),
        h('div.bub-c', h('div.bub-m', h('b', m.host ? ART() : fog(6, i + 3)), h('span', ago(m.created))), h('p', fog(m.len, i + 1)))))),
      h('div.fog-cta', h('p', `Superfans talk with ${ART()} about the work in progress here.`), unlockBtn(p, 'Join them'))));
  }).catch(() => {});
  $('#app').replaceChildren(h('div.wrap.pl-page.teaser.locked', h('div.pl',
    h('div.side', h('div.head', h('img.cv', { src: coverOf(p), 'data-art': p.cover ? null : (p.title || p.id), alt: '' }),
      h('h1', p.title), p.artist && h('div.mono', p.artist), h('p.soon-l', h('span.tag.hot', 'Superfan'), ' locked'),
      shape.length > 0 && h('div.meta.mono', `${shape.length} track${shape.length > 1 ? 's' : ''}${p.duration ? ' · ' + fmtTime(p.duration) : ''}`),
      h('div.actions', unlockBtn(p, 'Unlock'))),
      h('div.more', ...String(p.blurb || '').split(/\n\s*\n/).filter(x => x.trim()).map(x => h('p.notes', x.trim())))),
    h('div.main', tracks, talk, h('div.panel', h('h4', 'Superfan'), fanBox(p))))));
}

/* The superfan chat under a superfan playlist, for superfans and you. Superfans see each other and your messages
   marked "superfans"; "only me" messages are notes for yourself. New messages come in every 20 seconds. */
function fanChat(p) {
  const el = h('div.panel.fan-chat'), list = h('div.chat-l'), box = h('textarea', { rows: 1, placeholder: `Write to ${ART()} and the other superfans…` });
  let st = null;
  const aud = select({ title: 'Who sees your message', 'aria-label': 'Who sees your message' }, [['fans', 'Superfans see it'], ['team', 'Only me (a note)']]);
  const about = select({ title: 'About', 'aria-label': 'About' }, [['', 'The whole playlist'], ...p.tracks.map(t => [t.id, t.title])]);
  const load = async () => { try { st = await api('fanchat/' + encodeURIComponent(p.slug)); } catch { st = null; } };
  const q = () => '?slug=' + encodeURIComponent(p.slug);
  const msgEl = m => {
    const t = m.track_id && p.tracks.find(x => x.id === m.track_id), col = m.host ? 'var(--fg)' : hue(m.name);
    const text = h('p', m.text);
    const edit = () => {
      const b = h('textarea.bub-e', { rows: 1, value: m.text });
      const done = async save => { const v = b.value.trim();
        if (save && v && v !== m.text) { try { const r = await api('fanchat/' + m.id, { slug: p.slug, text: v }); m.text = r.text; m.edited = r.edited; } catch (e) { return toast(e.message); } }
        draw(); };
      b.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); done(true); } if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(false); } });
      text.replaceWith(b); b.focus();
    };
    const del = async () => {
      if (!await sure(m.mine ? 'Delete your message?' : `Delete ${m.name}’s message?`, m.mine ? null : 'It disappears for everyone.')) return;
      try { await api('fanchat/' + m.id + q(), undefined, 'DELETE'); } catch (e) { return toast(e.message); }
      st.messages = st.messages.filter(x => x !== m); draw();
    };
    const flip = async () => { const a = m.aud === 'team' ? 'fans' : 'team';
      try { await api('fanchat/' + m.id, { slug: p.slug, aud: a }); m.aud = a; draw(); toast(a === 'team' ? 'Now only you see it' : 'Superfans see it now'); } catch (e) { toast(e.message); } };
    const tools = (m.mine || st.admin) && h('span.bub-x', m.mine && h('button', { type: 'button', onclick: edit }, 'edit'),
      st.admin && m.host && h('button', { type: 'button', onclick: flip }, m.aud === 'team' ? 'show to superfans' : 'make it a note'), h('button', { type: 'button', onclick: del }, 'delete'));
    return h('div.bub' + (m.mine ? '.me' : '') + (m.aud === 'team' ? '.note' : ''), { style: `--pc:${col}` }, avatarEl(m.name, m.host ? null : col, null, m.host),
      h('div.bub-c', h('div.bub-m', h('b', m.name), m.aud === 'team' && h('span.tag', 'only you'), t && h('span.about', '♪ ' + t.title),
        h('span', ago(m.created) + (m.edited ? ' · edited' : '')), tools), text));
  };
  const draw = () => {
    if (!st || !st.open) { el.replaceChildren(); el.hidden = true; return; }
    el.hidden = false;
    const ms = st.messages;
    list.replaceChildren(...ms.map(msgEl), ...(ms.length ? [] : [h('p.mut.chat-0', st.admin ? 'No messages yet. Say hello to your superfans.' : 'No messages yet — say hello.')]));
    const nick = !st.admin && !st.nick && h('input.chat-n', { type: 'text', placeholder: 'Your name in the chat', maxLength: 40, value: st.me !== 'Superfan' ? st.me : '' });
    const send = async () => {
      const text = box.value.trim(); if (!text) return;
      box.disabled = true;
      try {
        if (nick) { const r = await api('fan/name', { name: nick.value }); st.nick = st.me = r.nick; }
        await api('fanchat', { slug: p.slug, text, track: about.value, aud: st.admin ? aud.value : undefined });
        box.value = ''; about.value = ''; await load(); draw();
      } catch (e) { toast(e.message); }
      box.disabled = false; box.focus();
    };
    box.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } };
    box.oninput = () => { box.style.height = 'auto'; box.style.height = Math.min(box.scrollHeight, 160) + 'px'; };
    el.classList.add('ex-panel'); el.replaceChildren(h('h4', 'Superfan chat', h('button.ex-tag', { type: 'button', 'data-ex': exWhy(p, 'fanchat'), onclick: () => toast(exWhy(p, 'fanchat')) }, st.admin ? 'not public' : 'superfans')),
      h('p.mut', st.admin ? 'Superfans see each other and your messages marked “Superfans see it”. Notes marked “only me” stay with you.' : `Only superfans and ${ART()} see this.` + (st.nick ? ` You write as ${st.nick}.` : '')),
      h('div.chat', list, h('div.chat-c', nick && h('label.f', h('span', 'Your name in the chat — others see only this'), nick), h('div.chat-opts', p.tracks.length > 0 && about, st.admin && aud),
        h('div.chat-row', box, h('button.btn.solid.sm', { type: 'button', onclick: send }, 'Send')))));
    list.scrollTop = list.scrollHeight;
  };
  load().then(draw);
  const poll = setInterval(async () => {
    if (!el.isConnected) return clearInterval(poll);
    if (document.hidden || el.contains(document.activeElement) && document.activeElement !== box) return;
    const n = JSON.stringify(st?.messages || []); await load(); if (JSON.stringify(st?.messages || []) !== n) draw();
  }, 20000);
  return el;
}
function openFanAccount() {
  const f = S.site.fan, until = new Date(f.until * 1000).toISOString().slice(0, 10);
  const mine = S.site.playlists.filter(p => p.visibility === 'fan');
  const devs = h('div.devs', h('p.msg', 'Loading…'));
  const drawDevs = async () => { try { const r = await api('fan/devices');
    const out = body => async () => { try { await api('fan/devices', body); toast('Signed out there'); drawDevs(); } catch (e) { toast(e.message); } };
    devs.replaceChildren(h('div.list', r.devices.map(d => h('div', h('span.g', h('b', d.label, d.current && h('span.tag', 'this one')), h('small', 'signed in ' + new Date(d.since * 1000).toISOString().slice(0, 10))),
        !d.current && h('button.btn.sm', { onclick: out({ id: d.id }) }, 'Sign out')))),
      h('p.msg', `Up to ${r.max} devices at a time. To add one, ask for a sign-in link with your address on that device; a ${r.max + 1}th signs the oldest one out.`),
      r.devices.length > 1 && h('button.btn.sm', { onclick: out({ others: true }) }, 'Sign out everywhere else'));
  } catch (e) { devs.replaceChildren(h('p.msg', e.message)); } };
  openModal(h('h2', 'Superfan'), h('p', f.active ? `Your pass runs until ${until}. It does not renew by itself.` : `Your pass ran out on ${until}.`),
    h('p.mut', `Signed in as ${f.email}. New phone or cleared cookies? Ask for a sign-in link with this address.`),
    f.active ? (mine.length ? [h('h5', 'Unlocked for you'), h('div.links', mine.map(p => h('a.btn.sm', { href: '/p/' + p.slug, onclick: closeModal }, p.title)))] : h('p.msg', 'Nothing is unlocked yet — new things show up on the home page with a Superfan tag.')) : fanBox(),
    h('h5', 'Your devices'), devs,
    h('div.actions', h('button.btn.sm', { onclick: async () => { await api('logout', {}); store.forget(); await loadSite(); closeModal(); go('/'); } }, 'Sign out on this device')));
  drawDevs();
}

/* a quiet ask for a tip after a few plays; once it has shown it stays away for 30 days */
function tipCount() {
  const st = S.site.settings, n = +st.tip_after || 0;
  if (!n || !(st.shop === 'on' || (st.shop === 'admin' && S.site.admin))) return;
  const k = store.get('tip', { n: 0, t: 0 });
  if (Date.now() - k.t < 30 * 864e5) return;
  if (++k.n >= n) { k.n = 0; k.t = Date.now(); setTimeout(showTip, 5000); }
  store.set('tip', k);
}
/* The card's words and amounts are the artist's own (Admin → Tips & donations), plain text; what they leave empty is the
   standard here. The limits are the server's (TIP_WORDS, TIP_MIN and TIP_MAX in the worker). */
const TIP = { title: 'Enjoying the music?', get text() { const w = payBy(); return `No streaming service takes a cut here. If you want to support me directly, buy me a drink: it comes to me through ${w.map(x => PAYER[x]).join(' or ')}, minus its fee.`; }, amounts: [300, 500, 1000],
  min: 100, max: 100000, room: { title: 60, text: 300 } };
const tipOf = s => { const a = String(s.tip_amounts || '').split(',').map(Number).filter(c => c >= TIP.min && c <= TIP.max); return { title: s.tip_title || TIP.title, text: s.tip_text || TIP.text, amounts: a.length ? a : TIP.amounts }; };
const eurShort = c => eur(c).replace(',00', '');
/* the card itself, also for its preview in the admin: o.give(cents), o.close, o.after (what stands under the buttons) */
function tipCard(t, o = {}) {
  const own = h('input.price', { type: 'text', inputMode: 'decimal', placeholder: '1 € or more', 'aria-label': 'Another amount in euro' });
  const ownGo = h('button.btn.sm', { type: 'button', onclick: e => o.give?.(toCents(own.value) || 0, e.currentTarget) }, 'Give');
  own.onkeydown = e => { if (e.key === 'Enter') ownGo.click(); };
  return h('div.tip', h('button.x', { type: 'button', 'aria-label': 'Close', onclick: o.close }, I('close')), h('b', t.title), h('p', t.text),
    h('div.tip-btns', t.amounts.map(c => h('button.btn.sm', { type: 'button', onclick: e => o.give?.(c, e.currentTarget) }, eurShort(c))), h('button.btn.sm.quiet', { type: 'button', onclick: o.close }, 'Not now')),
    h('div.tip-own', own, ownGo), o.after);
}
function showTip() {
  $('#tip')?.remove();
  const msg = h('small.tip-msg'), close = () => el.remove();
  const give = async (c, b) => { if (c < TIP.min) { msg.textContent = `Tips start at ${eurShort(TIP.min)}.`; return; }
    if (payBy().includes('sumup')) {   // the amount is chosen; how to pay and where the receipt goes is the second step
      const box = payBox({ cents: () => c, mailFree: true, cls: '.sm', ready: () => '', label: (p, by) => `Give ${eurShort(c)} ${by === 'sumup' ? 'by card' : 'with PayPal'}`, go: w => api('shop/tip', { cents: c, ...w }) });
      box.sync(); msg.textContent = ''; $('.tip-pay', el)?.remove(); msg.before(h('div.tip-pay', box.field, h('div.pay-btns', box.btns), box.msg)); return; }
    b.disabled = true; msg.textContent = 'Taking you to PayPal…';
    try { location.href = (await api('shop/tip', { cents: c })).url; } catch (err) { b.disabled = false; msg.textContent = err.message; } };
  const el = tipCard(tipOf(S.site.settings), { give, close, after: [S.site.settings.shop_env !== 'live' && h('small', 'Test mode: no real money is taken.'), msg] });
  el.id = 'tip'; el.setAttribute('role', 'status');
  document.body.append(el);
}

/* ---------------------------------------------------------------- shop: buy dialog and the buyer's download page */
const priceText = c => (c / 100).toFixed(2).replace('.', ',');   // as it stands in a price field
const eur = c => priceText(c) + ' €';
/* what the artist keeps of a payment: PayPal's standard fee for a seller in the EEA paid in euros, as its fee page had it
   on 14 Dec 2026 (2,99 % + 0,39 €, rounded to the cent). Said as "about": a buyer outside the EEA costs more, and an
   account on PayPal's rate for small payments less. The fixed part takes 42 % of a 0,99 € track, and no price field
   said so. */
const PP_FEE = { pct: 2.99, fix: 39 };
/* SumUp: 2,5 % and no fixed part, as its sales team said on 16 Dec 2026. Not yet seen on a real payment, so also "about" */
const SU_FEE = { pct: 2.5, fix: 0 }, PAYER = { sumup: 'SumUp', paypal: 'PayPal' };
const feeOn = (c, by) => { const f = by === 'sumup' ? SU_FEE : PP_FEE; return Math.round(c * f.pct / 100 + f.fix); };
const kept = (c, by) => Math.max(0, c - feeOn(c, by));
const pctText = n => `${String(n).replace('.', ',')}\u00a0%`;
/* who can take money on this site: card payments through SumUp first, then PayPal. SumUp takes none below 1 € */
const PRICE_MIN = 100, PRICE_LOW = 'The lowest price is 1\u00a0€.', tooLow = c => c > 0 && c < PRICE_MIN;
const payBy = () => { const a = S.site.settings.pay_by; return a?.length ? a : ['paypal']; };
const payMain = c => payBy().includes('sumup') && (c >= PRICE_MIN || payBy().length === 1) ? 'sumup' : 'paypal';
const testSays = () => payBy().includes('sumup') ? 'Test mode: no real money is taken.' : 'Test mode: PayPal sandbox, no real money is taken.';
const eurNb = c => eur(c).replace(' ', '\u00a0');   // an amount in running text never breaks before its €
const PP_FEE_SAYS = `PayPal takes ${pctText(PP_FEE.pct)} + ${eurNb(PP_FEE.fix)} of every payment`, SU_FEE_SAYS = `SumUp takes about ${pctText(SU_FEE.pct)} of every payment`;
const toCents = v => { const n = Math.round(parseFloat(String(v).replace(',', '.')) * 100); return n > 0 ? n : ''; };
/* what lossless costs on top of the MP3s: the same rule as llExtra() in the worker, which decides what is charged */
const losslessExtra = s => s.shop_lossless === 'same' ? 0 : /^[1-9]\d*$/.test(s.shop_lossless) ? +s.shop_lossless : 100;
/* The two ways to buy a release, and what a buyer saves with the whole of it. The one place Sell your music takes this
   from: the bars, the sum under the tracks, the filter and the summary. Only a track that is for sale at a price counts
   as "one by one". base: the price of a track without one of its own.
   k: none (not for sale), blocked (it has a price, but a track on it is not for sale), single (tracks only), only (whole
   only), part (whole, and some of its tracks), less / same / more (the whole costs less than its tracks, …) */
function twoWays(p, base) {
  /* wo: "Sell only as a whole" (whole_only); may: the track may go out in the whole (whole_ok: the artist's own, or ticked) */
  const n = p.tracks.length, cost = t => t.price || base, wo = !!p.whole_only, may = t => t.sale || t.whole_ok, fan = p.visibility === 'fan';
  const on = p.tracks.filter(t => wo ? may(t) : t.sale), off = p.tracks.filter(t => !(wo ? may(t) : t.sale));
  const single = fan || wo ? [] : on.filter(t => cost(t) > 0), whole = !fan && n > 0 && !off.length && p.price > 0, sum = single.reduce((a, t) => a + cost(t), 0), save = sum - p.price;
  const k = !whole && !single.length ? 'none' : !whole ? (p.price > 0 ? 'blocked' : 'single') : !single.length ? 'only' : single.length < n ? 'part' : save > 0 ? 'less' : save < 0 ? 'more' : 'same';
  /* "Sell only as a whole" is offered where it would sell the whole: its tracks together cost less, or they keep it off sale */
  const offerWo = !fan && !wo && n > 0 && p.price > 0 && p.tracks.every(may) && (k === 'more' || !whole);
  return { k, n, on, off, fan, wo, may, offerWo, single, whole, cost, sum, save, pct: sum ? Math.round(Math.abs(save) / sum * 100) : 0, look: k === 'blocked' || k === 'more' || offerWo };
}
/* "name your price": starts at our price, written with a comma like every other price; cents() is null while what is typed is below it */
function priceField(min) {
  const el = h('input.price', { type: 'text', inputMode: 'decimal', 'aria-label': 'Your price in euro' }), note = h('small');
  const f = { el, note, min, set(m) { f.min = m; el.value = (m / 100).toFixed(2).replace('.', ','); f.check(); },
    cents() { const c = toCents(el.value); return c != null && c >= f.min ? c : null; },
    check() { const c = toCents(el.value); note.textContent = c != null && c >= f.min ? (c > f.min ? `Thank you: ${eur(c - f.min)} extra goes straight to the artist.` : `${eur(f.min)} or more, if you like.`) : `${eur(f.min)} is the lowest price.`; note.className = c != null && c >= f.min ? '' : 'err'; } };
  el.oninput = () => { f.check(); f.onchange && f.onchange(); }; f.set(min);
  return f;
}
/* The buttons that pay, the same everywhere: card (with Apple Pay and Google Pay, on SumUp's page) first, then PayPal; with
   one of them connected, only that one. o: cents(), go({ by, email }) asks the site for the payment, ready() says what is
   still missing, label(price, by), mailFree. PayPal tells us the buyer's address; for a card it is typed here, because
   whoever closes SumUp's page after paying gets the download by email. */
function payBox(o) {
  const ways = payBy(), card = ways.includes('sumup'), msg = h('div.msg.err.pay-msg', { role: 'status' });
  const mail = card && h('input', { type: 'email', name: 'email', autocomplete: 'email', placeholder: 'name@example.com' });
  /* without a mail service nothing is sent to it: the address is kept with the order, so that the artist can write if something goes wrong */
  const sends = S.site.settings.mail, reach = 'so the artist can reach you about this order';
  const field = card && h('label.f.pay-mail', h('span', o.mailFree ? (sends ? 'Your email, if you want a receipt' : `Your email, if you like, ${reach}`) : ways.length > 1 ? `Your email, if you pay by card${sends ? '' : `, ${reach}`}` : o.mail || (sends ? 'Your email, for the download link' : `Your email, ${reach}`)), mail);
  const low = card && h('p.msg.pay-low', { hidden: true }, 'Card payments start at 1\u00a0€.');
  const say = (t, err = true) => { msg.className = 'msg pay-msg' + (err ? ' err' : ''); msg.textContent = t; };
  const lock = on => btns.forEach(b => { b.disabled = on; });
  const run = async by => {
    const no = o.ready(); if (no) return say(no);
    const email = mail ? mail.value.trim() : '';
    if (by === 'sumup' && !(o.mailFree && !email) && (!email || !mail.checkValidity())) { say(o.mailFree ? 'That doesn’t look like an email address. You can also leave it empty.' : sends ? 'Please type your email address: your download link goes there.' : `Please type your email address, ${reach}.`); return mail.focus(); }
    lock(true); say(`Taking you to ${PAYER[by]}…`, false);
    try { const r = await o.go({ by, ...(by === 'sumup' && email ? { email } : {}) }); if (r?.url) location.href = r.url; else { lock(false); say(''); } }
    catch (e) { lock(false); say(e.message); } };
  const btns = ways.map(by => h('button.btn' + (by === 'sumup' ? '.pay-card' : '') + (o.cls || ''), { type: 'button', 'data-pay': by, onclick: () => run(by) }));
  const words = (c, by) => o.label ? o.label(c, by) : `Pay${c ? ' ' + c : ''} ${by === 'sumup' ? 'by card' : 'with PayPal'}`;
  return { msg, say, lock, run, ways, card, field, low, btns, quiet: false,
    sync() { const c = o.cents(), off = card && tooLow(c); let first = true;
      btns.forEach((b, i) => { const su = ways[i] === 'sumup'; b.hidden = su && off && ways.length > 1; setKids(b, su ? [h('span', words(c != null ? eurNb(c) : '', 'sumup')), h('small', 'or Apple Pay, Google Pay')] : words(c != null ? eurNb(c) : '', 'paypal'));
        b.classList.toggle('solid', !b.hidden && first && !this.quiet); if (!b.hidden) first = false; });
      if (card) { field.hidden = this.quiet || off && ways.length > 1; low.hidden = this.quiet || !off; } } };
}
/* back from the payment page with the browser's own Back: the page wakes up as it was left, with the buttons still locked */
addEventListener('pageshow', e => { if (!e.persisted || !S.site) return;
  document.querySelectorAll('[data-pay]').forEach(b => { b.disabled = false; }); document.querySelectorAll('.pay-msg').forEach(m => { m.textContent = ''; });
  if (location.pathname === '/cart') viewCart(); });
/* It opens on exactly what was tapped: the release or that track, at the MP3 price the button showed. "Tracks from …"
   opens on the cheapest track. Lossless is the second card beside it; where every format costs the same, or a track has
   no lossless, there is one card and nothing to choose. The server sets the lowest price again (shopItem). */
function openBuy(p, t) {
  const o = p.shop; if (!o) return;
  const sellable = p.tracks.filter(x => o.tracks[x.id]), first = o.whole ? null : sellable.reduce((a, x) => o.tracks[x.id].mp3 < o.tracks[a.id].mp3 ? x : a, sellable[0]);
  const what = select({ value: t ? t.id : first ? first.id : '' }, [o.whole && { value: '', label: `The whole release, ${o.whole.count} track${o.whole.count === 1 ? '' : 's'}`, sub: eurNb(o.whole.mp3), img: coverOf(p, true) }, ...sellable.map(x => ({ value: x.id, label: x.title, sub: eurNb(o.tracks[x.id].mp3) }))]);
  const name = h('b'), sub = h('small'), fmts = h('div.buy-fmts', { role: 'radiogroup', 'aria-label': 'Format' }), ok = h('input', { type: 'checkbox' }), pf = priceField(0);
  const cart = cartOn() ? cartList() : null, note = h('p.buy-note', { role: 'status' }), btns = h('div.dlg-btns');
  /* what the cart holds, counted and added up only where it is still for sale: first as this browser knows it, then as the site
     says (the same question as the cart page's, which also keeps what has gone, so the cart page shows it at once) */
  const cartLine = h('span'), cartSay = (n, cents, gone) => setKids(cartLine, n ? `In your cart: ${nItems(n)}, ${eurNb(cents)}${gone ? ` · ${gone} no longer for sale` : ''}` : `In your cart: ${nItems(gone)} no longer for sale`);
  if (cart?.length) { const keep = cart.filter(x => !x.gone); cartSay(keep.length, cartSum(cart), cart.length - keep.length);
    api('shop/cart/price', { items: cart.map(({ id, track, tier }) => ({ id, track, tier })) }).then(x => { if (x.shut || !x.items) return;
      const gone = x.items.filter(r => r.gone).length; cartSay(x.items.filter(r => !r.gone && !r.covered).length, x.total, gone);
      const now = cartList(); if (gone && JSON.stringify(now.map(cartKey)) === JSON.stringify(cart.map(cartKey))) cartSet(now.map((it, i) => x.items[i]?.gone ? { ...it, gone: true } : it));
    }).catch(() => {}); }
  let tier = 'mp3';
  const item = () => what.value ? o.tracks[what.value] : o.whole;
  const box = payBox({ cents: () => pf.cents(), ready: () => pf.cents() == null ? `The lowest price is ${eur(pf.min)}.` : !ok.checked ? 'Please tick the box above first.' : '',
    go: w => api('shop/order', { slug: p.slug, track: what.value || undefined, tier, waiver: true, cents: pf.cents(), ...w }) }), msg = box.msg;
  const pays = h('div.pay-btns', box.card && box.btns); pays.hidden = !box.card;
  let many = !!cart?.length;   // something is in the cart: adding is the main button, and paying for this alone is one quiet button
  const only = h('button.btn', { type: 'button', 'data-buy-go': 'only', onclick: () => { if (!box.card) return box.run('paypal'); many = false; lay(); sum(); box.field.querySelector('input').focus(); } });
  /* the cart: while it is empty, paying is the main button and "Add to cart" stands beside it; once it holds something it
     is the other way round. What is in it already opens it, and another format there replaces the one it has. */
  const add = h('button.btn', { type: 'button', 'data-buy-go': 'add', onclick: () => { if (add.dataset.open) { closeModal(); return go('/cart'); }
    if (pf.cents() == null) { msg.textContent = `The lowest price is ${eur(pf.min)}.`; return; }
    cartAdd(p, p.tracks.find(y => y.id === what.value), tier, item()[tier], pf.cents() - item()[tier], add.getBoundingClientRect()); } });
  const sum = () => {
    const c = pf.cents(), there = cart && inCart(p.id, what.value), same = there === 'own' && cart.find(x => cartKey(x) === `${p.id}:${what.value}`).tier === tier, open = there === 'release' || same;
    only.textContent = `Buy only this${c != null ? `, ${eurNb(c)}` : ''}`; box.quiet = many; box.sync();
    if (!cart) return;
    add.classList.toggle('solid', many); add.dataset.open = open ? '1' : ''; add.textContent = open ? 'Open cart' : there ? `Change to ${FMT_SAYS[tier]}` : 'Add to cart';
    note.hidden = !there; note.textContent = there === 'release' ? 'This track is in your cart with the whole release.' : what.value ? 'This track is in your cart.' : 'This release is in your cart.';
  };
  pf.onchange = sum;
  const draw = () => {
    const c = item(), x = p.tracks.find(y => y.id === what.value), F = { mp3: ['mp3', FMT_SAYS.mp3, '320 kbit/s, plays everywhere', c.mp3], lossless: ['lossless', FMT_SAYS.lossless, 'FLAC, WAV or AIFF', c.lossless] };
    const list = buyFmts(c).map(f => F[f]);
    if (!list.some(f => f[0] === tier)) tier = list[0][0];
    name.textContent = x ? x.title : p.title; sub.textContent = x ? `Track from ${p.title} · ${x.artist || p.artist || S.site.settings.artist}` : `${o.whole.count} track${o.whole.count === 1 ? '' : 's'} · ${p.artist || S.site.settings.artist}`;
    fmts.classList.toggle('one', list.length === 1);
    setKids(fmts, list.map(([k, a, b, cents]) => h('label.buy-fmt', h('input', { type: 'radio', name: 'buy-fmt', value: k, checked: tier === k, onchange: () => { tier = k; pf.set(item()[tier]); sum(); } }), h('b', a), h('small', b), h('span', eurNb(cents)))));
    pf.set(c[tier]); sum();
  };
  what.onchange = draw;
  openModal(h('div.dlg.buy', h('h2', 'Buy'),
    h('div.buy-what', h('img', { src: coverOf(p, true), 'data-art': p.cover ? null : (p.title || p.id), alt: '' }), h('span.g', name, sub)),
    o.test && h('p.dlg-warn', testSays()),
    (o.whole ? 1 : 0) + sellable.length > 1 && h('label.f', h('span', o.whole ? 'What: the whole release or a single track' : 'What'), what),
    h('span.t-cap', 'Format'), fmts,
    h('div.name-price', h('label.f', h('span', 'Your price, €'), pf.el), pf.note),
    h('p.msg', o.tax || 'This is the final price.'),
    h('label.check', ok, h('span', 'I want the download right away and agree that my right of withdrawal ends once the download is provided.')),
    box.field, box.low, note, cart?.length > 0 && h('div.buy-cart', I('cart'), cartLine, h('a', { href: '/cart', onclick: () => closeModal() }, 'Open cart')),
    msg, pays, btns, buyTerms(), cart?.length > 0 && h('p.consent', 'The tick is only needed to pay here; the cart asks once for everything.')));
  const cancel = h('button.btn', { type: 'button', onclick: closeModal }, 'Cancel');
  const lay = () => { setKids(btns, cancel, ...(many ? [only, add] : [cart && add, !box.card && box.btns])); if (box.card) pays.hidden = many; };   // with a card there are two ways to pay: they stand one above the other, over the row
  lay(); note.hidden = true;
  $('#modal .sheet').classList.add('sheet-dlg');
  draw();
}

/* ---------------------------------------------------------------- the cart: several things, one payment
   It lives in this browser (store 'cart'): which things, in which format, and what they cost when last seen, so that a
   change can be said. The site prices everything afresh when the cart opens and again at pay (cartRows in the worker).
   A track is in it once, and a whole release covers its tracks. */
const CART_DAYS = 60, CART_MAX = 30, cartKey = x => `${x.id}:${x.track || ''}`, nItems = n => `${n} item${n === 1 ? '' : 's'}`;
const cartList = () => { const a = store.get('cart', []); return Array.isArray(a) ? a.filter(x => x && x.id && Date.now() - (x.at || 0) < CART_DAYS * 864e5) : []; };
const cartOn = () => S.site.settings.shop_cart !== 'off', cartShut = () => S.site.settings.shop === 'off' || (S.site.settings.shop === 'admin' && !S.site.admin);
const cartSum = list => list.reduce((a, x) => a + (x.gone ? 0 : x.cents), 0);
/* is this thing in the cart? 'own' as it is, 'release' because its whole release is */
const inCart = (pid, tid) => { const l = cartList(); return l.some(x => cartKey(x) === `${pid}:${tid || ''}`) ? 'own' : tid && l.some(x => x.id === pid && !x.track && !x.gone) ? 'release' : ''; };
function cartSet(list, extra = store.get('cartExtra', 0)) { store.set('cart', list); store.set('cartExtra', list.length ? extra : 0); drawCartBtn(); cartDots(); }
const cartDots = () => document.querySelectorAll('[data-buy]').forEach(b => { const [p, t] = b.dataset.buy.split(':'), on = cartOn() && !!inCart(p, t); b.classList.toggle('in-cart', on); on ? b.setAttribute('aria-description', 'In your cart') : b.removeAttribute('aria-description'); });
/* the button in the header, only while something is in the cart; it floats top right once the header is away, as Back does top left */
function drawCartBtn() {
  const n = cartOn() ? cartList().length : 0, old = $('#top .cart-w'), shut = cartShut();
  if (!n) return old?.remove();
  if (old) { $('.cnt', old).textContent = n; $('.cart-b', old).setAttribute('aria-label', `Cart, ${nItems(n)}`); return; }
  $('#top .hd').append(h('span.cart-w' + (location.pathname === '/cart' ? '.here' : ''), h('a.cart-b' + (shut ? '.shut' : ''), { href: '/cart', title: 'Cart', 'aria-label': `Cart, ${nItems(n)}${shut ? ', the shop is closed' : ''}` }, I('cart'), h('span.cnt', { 'aria-hidden': 'true' }, String(n)))));
}
addEventListener('storage', e => { if (e.key === 'site.cart' && S.site) { drawCartBtn(); cartDots(); } });   // changed in another tab
/* a track's price in its row; a small dot while it is in the cart */
const trackBuy = (p, t) => p.shop?.tracks[t.id] && h('button.btn.sm.buy-t' + (cartOn() && inCart(p.id, t.id) ? '.in-cart' : ''), { type: 'button', title: 'Buy this track', 'data-buy': cartKey({ id: p.id, track: t.id }), onclick: () => openBuy(p, t) }, eur(p.shop.tracks[t.id].mp3));
/* from the Buy window: says what happened, and what came out because the release covers it. extra: what the buyer typed above the price */
function cartAdd(p, t, tier, cents, extra, from) {
  let list = cartList(); const key = cartKey({ id: p.id, track: t?.id }), was = list.find(x => cartKey(x) === key), out = t ? [] : list.filter(x => x.id === p.id && x.track);
  if (!was && list.length - out.length >= CART_MAX) return toast(`Up to ${CART_MAX} items fit in one cart.`, { label: 'Open cart', run: () => go('/cart') });
  const item = { id: p.id, track: t?.id || null, tier, cents, name: t ? t.title : p.title, rel: p.title, cover: p.cover, at: Date.now() };
  list = was ? list.map(x => x === was ? item : x) : [...list.filter(x => !out.includes(x)), item];
  closeModal(); cartSet(list, store.get('cartExtra', 0) + extra);
  const say = [was ? `“${item.name}” in your cart is ${FMT_SAYS[tier]} now.` : out.length ? `Added the whole release. ${out.length === 1 ? 'Its track in your cart came' : `Its ${out.length} tracks in your cart came`} out, as the release includes ${out.length === 1 ? 'it' : 'them'}.` : `Added “${item.name}” to your cart.`,
    extra > 0 && `Your extra ${eurNb(extra)} is kept for the total.`].filter(Boolean).join(' ');
  const note = () => toast(say, { label: 'Open cart', run: () => go('/cart') }), btn = $('#top .cart-b');
  document.querySelector('.cart-w.away')?.classList.remove('away');
  if (!btn || !from || stillMotion()) return note();
  /* the cover flies to the cart and the number there grows; the player is never touched */
  const to = btn.getBoundingClientRect(), x = from.left + from.width / 2 - 15, y = from.top - 15, dx = to.left + to.width / 2 - 15 - x, dy = to.top + to.height / 2 - 15 - y, lift = Math.min(120, Math.abs(dy) * .35 + 40);
  const el = h('img.cart-fly', { src: coverOf(p, true), alt: '', style: `--x:${x}px;--y:${y}px` }), at = (k, s, up, o, offset) => ({ transform: `translate(${dx * k}px, ${dy * k - up}px) scale(${s})`, opacity: o, ...(offset ? { offset } : {}) });
  document.body.append(el);
  el.animate([at(0, 1.4, 0, 0), at(.3, 1.15, lift, 1, .3), at(.8, .8, lift * .25, 1, .75), at(1, .45, 0, .2)], { duration: 620, easing: 'cubic-bezier(.4,0,.3,1)' }).onfinish = () => {
    el.remove(); $('#top .cnt')?.animate([{ transform: 'none' }, { transform: 'scale(1.35)' }, { transform: 'none' }], { duration: 450 }); note(); };
}
const stillMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches, FMT_SAYS = { mp3: 'MP3', lossless: 'Lossless + MP3' };
/* the formats a price offers: where every format costs the same there is one, and nothing to choose */
const buyFmts = c => c.lossless && c.lossless === c.mp3 ? ['lossless'] : c.lossless ? ['mp3', 'lossless'] : ['mp3'];

/* What reaches the artist, as a moon: the lit part, by area, is what is left after the fee of SumUp, or of PayPal where a card cannot pay. kept() is the one sum for
   it. "One more track" is said only while it changes the figure by 3 points or more, so it stays quiet from about 4 tracks. */
const keptPct = c => c > 0 ? Math.round(kept(c, payMain(c)) / c * 100) : 0, NUDGE = 3;
function moonCard() {
  const r = 40, ring = k => Math.abs(2 * k - 1) * r;
  const lit = f => f > .999 ? `M8 48a${r} ${r} 0 1 0 80 0a${r} ${r} 0 1 0 -80 0z` : `M48 8A${r} ${r} 0 0 1 48 88A${ring(f).toFixed(2)} ${r} 0 0 ${f >= .5 ? 1 : 0} 48 8z`;
  const pic = drawn('div.heart-pic', { 'aria-hidden': 'true' }, `<svg viewBox="0 0 96 96">${grainFx('cart-g')}<circle class="m-out" cx="48" cy="48" r="${r}"/><path class="m-lit m-base"/><path class="m-lit" filter="url(#cart-g)"/><path class="m-next"/></svg>`);
  const big = h('b'), alt = h('span'), of = h('p.heart-of'), next = h('p.heart-next'); let at = null, raf = 0;
  const el = h('section.heart', { 'aria-label': `What reaches ${ART()}` }, h('span.t-cap', `What reaches ${ART()}`), pic, h('div', { 'aria-live': 'polite' }, h('div.heart-big', big, ' ', h('span', 'of what you pay')), of), next,
    payBy().includes('sumup') ? h('p.heart-why', `${SU_FEE_SAYS}.`, payBy().length > 1 && [' ', alt]) : h('p.heart-why', `${PP_FEE_SAYS}, so one payment for several things leaves more. A buyer outside Europe or another PayPal rate gives other figures.`));
  el.say = (c, one) => {
    const by = payMain(c), f = c > 0 ? kept(c, by) / c : 0, then = one > 0 ? keptPct(c + one) : 0, gain = then - keptPct(c) >= NUDGE;
    big.textContent = `about ${keptPct(c)} %`; of.textContent = `about ${eurNb(kept(c, by))} of ${eurNb(c)}`; alt.textContent = by === 'sumup' ? `With PayPal it is about ${eurNb(kept(c, 'paypal'))}.` : '';
    next.hidden = !gain; if (gain) next.textContent = `One more track at ${eurNb(one)} would make it about ${then} %.`;
    $('.m-next', pic).setAttribute('d', gain ? `M48 88A${ring(then / 100).toFixed(2)} ${r} 0 0 ${then >= 50 ? 1 : 0} 48 8` : '');
    const draw = k => pic.querySelectorAll('.m-lit').forEach(x => x.setAttribute('d', lit(k))), from = at; at = f; cancelAnimationFrame(raf);
    if (from == null || stillMotion() || from === f) return draw(f);
    const t0 = performance.now(), step = n => { const x = Math.min(1, Math.max(0, (n - t0) / 700)); draw(from + (f - from) * (1 - (1 - x) ** 3)); if (x < 1) raf = requestAnimationFrame(step); };
    raf = requestAnimationFrame(step);
  };
  return el;
}

async function viewCart() {
  const st = S.site.settings, app = $('#app'); document.title = 'Your cart – ' + st.artist;
  let banner = new URLSearchParams(location.search).has('back') ? 'back' : '', d = null, undo = null, came = [], paidBefore = '';
  if (banner) { history.replaceState(history.state, '', '/cart'); S.href = location.href; }
  const was = new Map(), only = new Set(), hide = new Set(), moon = moonCard(), ok = h('input', { type: 'checkbox' }), pf = priceField(0), total = h('b');
  const ask = l => l.map(({ id, track, tier }) => ({ id, track, tier }));
  /* the site's answer into the list: new prices (and what they were), things gone, tracks a release here covers */
  const take = x => {
    d = x; if (x.shut) return;
    const sent = cartList(), list = [];
    sent.forEach((it, i) => { const r = x.items[i]; if (!r || r.id !== it.id || (r.track || null) !== it.track) return list.push(it);
      if (r.gone) return list.push({ ...it, gone: true });
      if (r.covered) return came.push(r.name);
      const k = cartKey(it), fm = buyFmts(r), tier = fm.includes(r.tier) ? r.tier : fm[0], cents = r[tier]; if (!it.gone && tier === 'mp3' && it.tier !== tier) only.add(k);   // where every format costs the same, it is the one with everything
      if (!it.gone && it.cents !== cents) was.set(k, it.cents);
      list.push({ ...it, gone: undefined, tier, cents, name: r.name, rel: r.rel.title, cover: r.rel.cover }); });
    cartSet(list); d.by = Object.fromEntries(x.items.map(r => [`${r.id}:${r.track || ''}`, r]));
  };
  /* paid, and the payment page closed before it led back here: the order knows, so the cart does not offer the same things again */
  const settled = async () => { const c = store.get('cartPay'); if (!c?.order) return; const o = await api(`order/${c.order}?ask=1`).catch(() => null); if (o?.status === 'paid') { cartDone(c.order); paidBefore = c.order; } };
  const load = async () => { const l = cartList(); if (!l.length) { d = null; return; } take(await api('shop/cart/price', { items: ask(l) })); };
  const again = async () => { try { await load(); } catch (e) { toast(e.message); } draw(); };   // after a change that needs the site's word
  const box = payBox({ cls: '.cart-pay', cents: () => pf.cents(), ready: () => pf.cents() == null ? `The lowest price is ${eur(pf.min)}.` : !ok.checked ? 'Please tick the box above first.' : '',
    go: async w => { const list = cartList().filter(x => !x.gone), r = await api('shop/cart', { items: ask(list), waiver: true, cents: pf.cents(), seen: cartSum(list), ...w });
      if (r.url) { store.set('cartPay', { order: r.order, keys: list.map(cartKey) }); return r; }
      /* something changed since the cart was opened: no payment was started, the new prices are shown first */
      banner = 'changed'; was.clear(); only.clear(); await again(); scrollTo({ top: 0, behavior: 'instant' }); } }), msg = box.msg;
  const sums = () => { const c = pf.cents(), sum = pf.min; box.sync(); moon.say(c ?? sum, d?.one_track || 0); };
  pf.onchange = () => { const c = pf.cents(); if (c != null) store.set('cartExtra', c - pf.min); sums(); };
  const change = (list, extra) => { msg.textContent = ''; cartSet(list, extra); draw(); };
  const focusOn = q => app.querySelector(q)?.focus({ preventScroll: true });
  const row = it => {
    const k = cartKey(it), r = d.by?.[k], shut = !!d.shut, old = was.get(k), fm = r && !r.gone ? buyFmts(r) : [], off = it.gone && !shut;
    const fmt = !shut && !off && fm.length > 1 ? select({ value: it.tier, 'aria-label': `Format of ${it.name}`, onchange: e => { const tier = e.currentTarget.value; was.delete(k); only.delete(k); change(cartList().map(x => cartKey(x) === k ? { ...x, tier, cents: r[tier] } : x)); focusOn(`[data-row="${CSS.escape(k)}"] .dd`); } }, fm.map(f => ({ value: f, label: FMT_SAYS[f], sub: eurNb(r[f]) })))
      : h('span.ci-one', FMT_SAYS[it.tier]);
    return h('div.ci' + (off ? '.off' : '') + (shut ? '.shut' : ''), { 'data-row': k }, h('img.ci-cv', { src: coverOf({ cover: it.cover, title: it.rel }, true), 'data-art': it.cover ? null : it.rel, alt: '' }),
      h('span.g', h('b', r?.rel?.slug ? h('a', { href: '/p/' + r.rel.slug }, it.name) : it.name), h('small', it.track ? `Track from ${it.rel}` : `Whole release${r?.rel?.whole ? `, ${r.rel.whole.count} track${r.rel.whole.count === 1 ? '' : 's'}` : ''}`)),
      h('span.ci-fmt', fmt), h('span.ci-amt', !off && eurNb(it.cents), !off && old != null && h('small', `was ${eurNb(old)}`)),
      h('button.ci-rm', { type: 'button', 'aria-label': `Remove ${it.name}`, title: 'Remove', onclick: () => { const l = cartList(), at = l.findIndex(x => cartKey(x) === k); undo = { it, at }; change(l.filter(x => cartKey(x) !== k)); focusOn('.ci-undo .btn'); } }, I('close')),
      off ? h('span.ci-note', h('b', 'No longer for sale.'), ' It counts nothing; you can remove it.')
        : only.has(k) ? h('span.ci-note', h('b', 'Only as MP3 now.'), ' Lossless is no longer offered for it.')
        : old != null && h('span.ci-note', h('b', 'The price changed'), ` from ${eurNb(old)} to ${eurNb(it.cents)}.`));
  };
  /* single tracks that cost as much as their whole release, or more: one click swaps them, never by itself. Lossless when one of them is */
  const offer = (id, list) => {
    const ts = list.filter(x => x.id === id && x.track && !x.gone), rel = ts.length && d.by?.[cartKey(ts[0])]?.rel, w = rel && rel.whole; if (!w || hide.has(id) || d.shut) return null;
    const tier = w.lossless && ts.some(x => x.tier === 'lossless') || buyFmts(w)[0] === 'lossless' ? 'lossless' : 'mp3', cents = w[tier], sum = cartSum(ts); if (sum < cents) return null;
    return h('div.ci-offer', { role: 'note' }, h('span.ci-art', admIc('moon2')), h('div', h('p', `The whole of ${rel.title}${tier === 'lossless' ? ' in lossless' : ''} is `, h('b', eurNb(cents)), `, ${w.count === 1 ? '1 track' : `all ${w.count} tracks`}. ${ts.length === 1 ? 'This track is' : `These ${ts.length} tracks are`} `, h('b', eurNb(sum)), '.'),
      h('div.actions', h('button.btn', { type: 'button', onclick: async () => {
        const before = cartList(), at = before.findIndex(x => x.id === id && x.track), l = before.filter(x => !(x.id === id && x.track));
        l.splice(at, 0, { id, track: null, tier, cents, name: rel.title, rel: rel.title, cover: rel.cover, at: Date.now() }); undo = null; change(l); await again();
        toast(`Took the whole of ${rel.title} instead of ${ts.length === 1 ? 'its track' : `${ts.length} tracks`}.`, { label: 'Undo', run: async () => { hide.add(id); cartSet(before); if (location.pathname !== '/cart') return; await again(); } }); } }, 'Take the whole release'),
        h('button.btn.quiet', { type: 'button', onclick: () => { hide.add(id); draw(); } }, ts.length === 1 ? 'Keep the track' : 'Keep the tracks'))));
  };
  const says = () => paidBefore ? [h('b', 'This is paid.'), ' What you bought came out of the cart. ', h('a', { href: '/order/' + paidBefore }, 'Open your download page')] : d?.shut === 'off' ? [h('b', 'The cart is switched off here.'), ' What you put in it stays in this browser.'] : d?.shut ? [h('b', 'The shop is closed just now,'), ' so nothing can be bought here. Your cart stays in this browser for when it opens again.']
    : banner === 'changed' ? [h('b', 'Something changed since you opened your cart.'), ' Nothing was charged. The rows below say what changed; please check the new total and pay again.']
    : came.length ? [h('b', `“${came.join('”, “')}” came out.`), ' A release in your cart already includes it, so you pay for it once.']
    : banner === 'back' ? [h('b', 'You came back from PayPal without paying.'), ' Nothing was charged, and your cart is as you left it.'] : null;
  const draw = () => {
    if (!app.contains(page)) return;
    const list = cartList(), can = list.filter(x => !x.gone), sum = cartSum(can), say = says();
    const rows = list.flatMap((it, i) => [row(it), list.findLastIndex(x => x.id === it.id) === i && offer(it.id, list)]).filter(Boolean);
    if (undo) { const u = undo; rows.splice(Math.min(u.at, rows.length), 0, h('div.ci-undo', { role: 'status' }, h('span', `Removed “${u.it.name}”.`), h('button.btn', { type: 'button', onclick: async () => { const l = cartList(); undo = null; if (!l.some(x => cartKey(x) === cartKey(u.it))) l.splice(u.at, 0, u.it); change(l); await again(); focusOn(`[data-row="${CSS.escape(cartKey(u.it))}"] .ci-rm`); } }, 'Undo'))); }
    if (!rows.length) return setKids(page, h('h2.sec-h', h('b', 'Your cart')), paidBefore && h('p.cart-say', { role: 'status' }, say), h('div.cart-none', h('span.ci-art', admIc('moon0')), h('p', 'Your cart is empty. On a release, choose Buy or tap a price beside a track, then “Add to cart”.'), h('a.btn', { href: '/' }, 'To the music')));
    const extra = Math.max(0, store.get('cartExtra', 0)); pf.set(sum); if (extra) { pf.el.value = priceText(sum + extra); pf.check(); }
    total.textContent = eurNb(sum); sums();
    setKids(page, h('h2.sec-h', h('b', 'Your cart'), h('span', nItems(list.length))), say && h('p.cart-say' + (banner === 'changed' ? '.hot' : ''), { role: 'status' }, say),
      h('div.cart-grid', h('div', h('div.cart-rows', rows), h('p.msg', `Up to ${CART_MAX} items fit in one cart. Tips and the superfan pass are paid on their own.`)),
        !d?.shut && h('div.cart-sum', can.length && sum ? [moon, d.test && h('p.dlg-warn', testSays()),
          h('div', h('div.cart-total', h('span', 'Total'), total), h('p.msg', d.tax || 'This is the final price.')),
          h('div.name-price', h('label.f', h('span', 'Your price, €'), pf.el), pf.note),
          h('label.check', ok, h('span', 'I want the downloads right away and agree that my right of withdrawal ends once the download is provided.')), box.field, box.low, msg, h('div.pay-btns', box.btns), buyTerms()]
          : h('p.msg', 'Nothing here can be bought just now. Remove what is no longer for sale.'))));
  };
  const page = h('div.wrap.cart-page', h('h2.sec-h', h('b', 'Your cart'))); app.replaceChildren(page);
  await settled(); await load(); draw();
}
/* how paying goes, and who sells: the same two lines in the Buy window and in the cart */
const buyTerms = () => { const mail = S.site.settings.mail;   // without a mail service nothing is sent: the page itself is the download
  return [h('p.consent', !payBy().includes('sumup') ? `You pay at PayPal, by account or card, and land on your download page. ${mail ? 'The link also goes to your PayPal email address and works' : 'Keep that page’s link: it works'} for 30 days.`
    : `You pay on SumUp’s page${payBy().length > 1 ? ' or at PayPal' : ''}. After a card payment, ${mail ? 'SumUp’s button brings you back to your download. The link also goes to your email address and works' : 'press SumUp’s button to come back to your download, and keep that page’s link: it works'} for 30 days.`),
  h('p.consent', 'Sold by ', h('a', { href: '/legal#impressum' }, S.site.settings.legal_name || S.site.settings.artist), ' · ', h('a', { href: '/legal#privacy' }, 'Privacy'))]; };
/* a paid order empties the cart of what it bought; what was added meanwhile stays */
function cartDone(token) { const c = store.get('cartPay'); if (c?.order !== token) return; store.set('cartPay', null); cartSet(cartList().filter(x => !c.keys.includes(cartKey(x))), 0); }

async function viewOrder(token) {
  const app = $('#app'); document.title = 'Your order – ' + S.site.settings.artist;
  const d = S.order = await api('order/' + token);
  if (d.status === 'paid' || d.status === 'pending') cartDone(token);
  const payer = PAYER[d.by] || 'PayPal', su = d.by === 'sumup', myMail = su ? 'the email address you typed' : 'your PayPal address';
  const head = [h('h2.sec-h', h('b', d.kind === 'tip' ? 'Thank you' : 'Your order'), h('span', d.no)), d.test && h('p.msg', 'Test order — no real money was paid.')];
  const help = d.contact && h('p', 'Questions? Write to ', h('a', { href: 'mailto:' + d.contact }, d.contact), ' and name your order number.');
  /* a receipt is mentioned only when it went out, or while it may still be going out (a few minutes after paying, with mail set up) */
  const mailNow = !d.email || !d.mail ? '' : d.mailed ? 'went to' : d.mailing && d.paid && Date.now() / 1000 - d.paid < 600 ? 'is on its way to' : '';
  /* a card payment is true when SumUp says so, which can take a moment: the page asks a few times, then says how it stands */
  if (su && d.status === 'new' && !new URLSearchParams(location.search).has('e')) {
    const p = h('p', { role: 'status' }, 'Asking SumUp about your payment…'), page = h('div.wrap.order', head, h('div.panel', h('h4', d.title), p, help)); app.replaceChildren(page);
    (async () => { for (let i = 0; i < 8; i++) { if (i) await new Promise(r => setTimeout(r, 3000)); if (!page.isConnected) return;
        const x = await api(`order/${token}?ask=1`).catch(() => null); if (!page.isConnected) return;
        if (x?.status === 'paid') return d.kind === 'pass' ? location.replace('/shop/return?o=' + token) : viewOrder(token); }   // a pass signs this browser in on that way
      setKids(p, 'SumUp has not confirmed a payment. If you did not pay, nothing was charged. If you did, ', d.mail ? ['your ', d.kind === 'tip' ? 'receipt' : 'link', ' comes by email, and this page shows it when you open it again.'] : `this page shows ${d.kind === 'tip' ? 'it' : 'your download'} when you open it again, so keep its link.`, store.get('cartPay')?.order === token && [' ', h('a', { href: '/cart' }, 'Back to your cart'), '.']); })();
    return; }
  if (d.kind === 'pass' && d.status === 'paid') {
    await loadSite();
    const until = d.pass ? new Date(d.pass.until * 1000).toISOString().slice(0, 10) : '', mail = h('input', { type: 'email', value: d.pass?.email || '' }), msg = h('div.msg');
    const mine = S.site.playlists.filter(p => p.visibility === 'fan' && !p.locked);
    return app.replaceChildren(h('div.wrap.order', head, h('div.panel', h('h4', 'You are a superfan'),
      h('p', `Your pass runs until ${until}. It does not renew by itself and nothing more is charged.`),
      d.pass?.mine ? [h('p', 'This browser is signed in. On another device, or after clearing cookies, you sign in with a link sent to this address — check that it is one you read:'),
        h('div.inline', mail, h('button.btn', { onclick: async () => { msg.className = 'msg'; try { const r = await api('fan/email', { email: mail.value }); msg.textContent = r.sent ? `Almost: open the link we sent to ${r.email} to use it from now on.` : `Sign-in links go to ${r.email}.`; await loadSite(); } catch (e) { msg.className = 'msg err'; msg.textContent = e.message; } } }, 'Save address')), msg]
        : h('p', d.mail ? `A sign-in link is on its way to ${myMail}. Open it on the device you want to listen on.` : 'This browser is not signed in. Write to the artist for a sign-in link: this site cannot send email yet.'),
      mine.length ? [h('h5', 'Unlocked for you'), h('div.links', mine.map(p => h('a.btn.sm', { href: '/p/' + p.slug }, p.title)))] : null,
      h('p', h('a.btn', { href: '/' }, 'To the music')), help)));
  }
  if (d.kind === 'tip' && d.status === 'paid') return app.replaceChildren(h('div.wrap.order', head, h('div.panel', h('h4', `${eur(d.cents)} — that means a lot.`),
    h('p', `Your support goes straight into the music.${mailNow ? ` A receipt ${mailNow} ${myMail}.` : ''}`), h('p', h('a.btn', { href: '/' }, 'Back to the music')))));
  if (d.status !== 'paid' || d.expired) {
    const msg = d.expired ? 'This download link has expired. Write to us and you get a new one.'
      : d.status === 'pending' ? payer + (d.mail ? ' has not confirmed your payment yet. You get an email with your download as soon as it has.' : ' has not confirmed your payment yet. Keep the link of this page: your download shows here as soon as it has.')
      : d.status === 'void' ? 'This order was cancelled.' : d.kind === 'tip' ? 'The payment was not completed, so nothing was charged.' : d.kind === 'cart' || store.get('cartPay')?.order === token ? 'The payment was not completed, so nothing was charged. Your cart is as you left it.' : 'The payment was not completed, so nothing was charged. You can go back to the release and try again.';
    /* one way on: a payment not completed goes back to where it started, anything else to the music */
    const again = d.status === 'new' && !d.expired && d.kind !== 'tip', toCart = d.kind === 'cart' || store.get('cartPay')?.order === token;
    const on = again && toCart ? h('a.btn.solid', { href: '/cart' }, 'Back to your cart') : again && d.slug ? h('a.btn.solid', { href: '/p/' + d.slug }, 'Back to the release') : h('a.btn', { href: '/' }, 'Back to the music');
    return app.replaceChildren(h('div.wrap.order', head, h('div.panel', h('h4', d.title), h('p', msg), h('p', on), help)));
  }
  const until = new Date(d.expires * 1000).toISOString().slice(0, 10), keep = h('p.msg', `This page is your download: keep the link. It works until ${fmtDate(until)}, up to ${d.max} downloads per file and format.`, mailNow ? ` A receipt with this link ${mailNow} ${d.email}.` : '');
  for (const l of d.lines || [d]) if (l.playlist?.slug) store.set('owned', { ...store.get('owned', {}), [l.playlist.slug]: token });
  /* several things in one payment: a block for each, with its own zip and format */
  if (d.lines) return app.replaceChildren(h('div.wrap.order', head, h('div.panel', h('h4', 'Thank you'), h('p', `${nItems(d.lines.length)} · ${eur(d.cents)}`, d.extra > 0 && `, ${eur(d.extra)} of it added by you`),
    d.lines.map((l, i) => h('section.o-item', h('div.o-top', h('img', { src: coverOf(l.playlist, true), 'data-art': l.playlist.cover ? null : l.playlist.title, alt: '' }), h('span.g', h('b', l.title), h('small', `${l.kind === 'release' ? 'Whole release' : 'Track from ' + l.playlist.title} · ${l.tier === 'lossless' ? 'lossless + MP3' : 'MP3 320'} · ${eur(l.cents)}`))),
      !l.tracks.length ? h('p.msg', 'This file is not here any more. Please write to us.') : l.kind === 'track' ? h('div.o-dl', l.tracks[0].formats.map(f => h('a.btn.sm', { href: `/dl/order/${token}/t/${l.tracks[0].id}?fmt=${f}`, 'aria-label': `Download ${l.tracks[0].title} as ${FMT[f]}` }, FMT[f]))) : orderFiles(token, l, i))),
    keep, help, h('p', h('a.btn', { href: '/' }, 'Back to the music')))));
  app.replaceChildren(h('div.wrap.order', head, h('div.panel', h('h4', 'Thank you'),
    h('p', h('b', d.title), ` — ${d.tier === 'lossless' ? 'lossless + MP3' : 'MP3 320'} · ${eur(d.cents)}`),
    orderFiles(token, d), keep,
    help, d.playlist?.slug && h('p', h('a', { href: '/p/' + d.playlist.slug }, '← Back to the release'), ' · ', h('a', { href: '/p/' + d.playlist.slug + '#supporters' }, 'Add yourself to its supporters')))));
}
/* the files of one thing bought: the zip, then each track in the chosen format. line: its place in an order of several */
function orderFiles(token, d, line) {
  const lossless = d.tier === 'lossless', solo = line == null;
  const fmts = lossless ? ['flac', 'wav', 'aiff', 'mp3'].filter(f => d.tracks.some(t => t.formats.includes(f))) : ['mp3'];
  let fmt = fmts.includes(curFmt()) ? curFmt() : fmts[0];
  const list = h('div.list.order-tracks'), zip = h('a.btn.solid'), hint = h('p.msg'), only = h('p.msg'), zipNote = h('p.msg');
  const sel = select({ 'aria-label': 'Format', onchange: () => { fmt = sel.value; store.set('fmt', fmt); draw(); } }, fmts.map(f => [f, FMT[f]]));
  sel.value = fmt;
  const oz = lossless && origZip(d.tracks);
  const draw = () => {
    const z = fmt === 'mp3' || !lossless ? 'mp3' : fmt === oz ? oz : 'flac';
    zip.href = `/dl/order/${token}/zip?fmt=${z}${solo ? '' : `&line=${line}`}`;
    zip.textContent = z === 'mp3' ? 'Download all — MP3 + cover (.zip)' : `Download all — ${FMT[z]} + MP3 + cover (.zip)`;
    zipNote.textContent = oz ? `The zip follows the format chosen below: ${FMT[oz]} (the artist’s original files) or FLAC, each with the MP3s and the cover.` : 'The zip comes as FLAC + MP3 + cover only. For WAV or AIFF, download the tracks one by one below.';
    hint.textContent = pcmNote(d.tracks, fmt); hint.hidden = !hint.textContent; only.textContent = lossless ? mp3Note(d.tracks, fmt) : ''; only.hidden = !only.textContent;
    list.replaceChildren(...d.tracks.map(t => { const f = t.formats.includes(fmt) ? fmt : 'mp3';
      return h('div', h('span.g', h('b', t.title), h('small', [t.artist, fmtTime(t.duration)].filter(Boolean).join(' · '))),
        h('a.btn.sm', { href: `/dl/order/${token}/t/${t.id}?fmt=${f}` }, lossless && mp3Only(t) && fmt !== 'mp3' ? 'MP3 only' : FMT[f])); }));
  };
  draw();
  return [solo && h('h5', 'Whole release'), h('div.inline', zip), lossless && zipNote,
    solo && h('h5', 'Single tracks'), lossless && h('div.inline', h('span', 'Get each track as'), sel), hint, only, list];
}

function viewLegal() {
  const st = S.site.settings, name = st.legal_name, addr = (st.legal_address || '').trim(), mail = st.legal_email || st.contact;
  document.title = 'Impressum & Privacy – ' + st.artist;
  const P = (...k) => h('p', ...k), H = t => h('h3', t), A = (href, t) => h('a', { href, target: '_blank', rel: 'noopener' }, t || href.replace(/^https?:\/\//, ''));
  const who = name ? h('p', name, h('br'), ...addr.split('\n').flatMap((l, i) => i ? [h('br'), l] : [l]), mail && [h('br'), h('a', { href: 'mailto:' + mail }, mail)])
    : h('p.msg', S.site.admin ? 'Fill in your name and postal address under Admin → Your page → Legal page.' : 'Contact details follow.');
  $('#app').replaceChildren(h('div.wrap.legal',
    h('section', { id: 'impressum' }, h('h2.sec-h', h('b', 'Impressum')), h('div.prose', h('p.mut', 'Angaben gemäß § 5 DDG'), who,
      P('Verantwortlich für den Inhalt nach § 18 Abs. 2 MStV: ', name || '—', '.'))),
    h('section', { id: 'privacy' }, h('h2.sec-h', h('b', 'Privacy'), h('span', 'Datenschutzerklärung')), h('div.prose',
      H('Who is responsible'), P('The person named in the Impressum above. Write to ', mail ? h('a', { href: 'mailto:' + mail }, mail) : 'the contact address above', ' for anything about your data.'),
      H('Hosting'), P('This site runs on Cloudflare (Cloudflare, Inc., USA, under the EU–US Data Privacy Framework). To deliver pages and audio and to protect the site, Cloudflare processes your IP address and technical request data and keeps them in short-lived logs. ', A('https://www.cloudflare.com/privacypolicy/', 'Cloudflare privacy policy'), '.'),
      H('What this site stores'),
      h('ul',
        h('li', h('b', 'Feedback, promo-pool requests and donation unlocks: '), 'your email, name (if given), message, the release and the time — to read and answer you and to manage access to promo downloads (Art. 6(1)(b) and (f) GDPR). Kept until you ask for deletion or it is no longer needed.'),
        h('li', h('b', 'Purchases: '), payBy().includes('sumup') ? ['when you buy a download by card, Apple Pay or Google Pay, SumUp (SumUp Limited, Dublin, Ireland) handles the payment on its own page, under its own privacy policy. This site gives SumUp what you buy, the price and an order number, and SumUp tells it whether the payment went through. Your email address is the one you type here. ', payBy().includes('paypal') && 'If you choose PayPal, ']
          : 'when you buy a download, ', payBy().includes('paypal') && 'PayPal (PayPal (Europe) S.à r.l. et Cie, S.C.A., Luxembourg) handles the payment under its own privacy policy, and this site receives your name, email address and country from PayPal. ', 'This site never sees your card or bank details. It stores what it receives with the order (what you bought, the price, the time, how often it was downloaded) to deliver the download, send the receipt and keep the records tax law requires (Art. 6(1)(b) and (c) GDPR). Orders are kept for 10 years (§ 147 AO).'),
        h('li', h('b', 'Superfan pass: '), 'buying a pass creates an account with your email address and name, so you can sign in with a link sent by email (no password). A cookie keeps that device signed in for 90 days. The account stores when your pass ends and when you last signed in; you can change the address after buying, and the account is deleted on request once the pass has ended (Art. 6(1)(b) GDPR).'),
        h('li', h('b', 'Supporters: '), 'if you bought a release or hold a superfan pass, you can add yourself to the supporters under a release: the name you choose, an optional line, favourite track and picture are shown there publicly; your email is not. You can change or remove your entry at any time, and it is only shown because you added it (Art. 6(1)(a) GDPR).'),
        h('li', h('b', 'Downloads: '), 'which file was downloaded and, for promo downloads, the email that unlocked it.'),
        h('li', h('b', 'Plays and private links: '), 'a play counter per track and how often a private link was opened. When you listen through a private link that was made for you, or signed in as a member of the team, ', st.artist, ' also sees which tracks you played and how far (seconds heard, furthest point, finished or not), under your name. Your browser also sends a random number with a private link, so the sender can see on how many devices the link is open; it is not tied to your name or IP address. Other plays are counted without anything that identifies you. Scanning one of the QR stickers adds one to a daily count, without anything about you. Messages in a release’s team chat are visible to everyone with a link to that release, with the name you give.'),
        h('li', h('b', 'Mycel network: '), 'the site tells the Mycel network its address, its Mycel version and the artist’s or label’s name. This happens on every Mycel site and carries nothing about listeners.'),
        h('li', h('b', 'Your browser: '), 'the site remembers your light/dark choice, unlocked downloads, private-link keys and what you put in your cart in local storage on your device. There are no advertising or tracking cookies. A login cookie exists only for the site owner.')),
      H('Embedded players'), P('Mixes and videos from SoundCloud, Mixcloud and YouTube load only when you press play on one of them. From then on, that provider receives your IP address and may set cookies. YouTube is embedded in its privacy-enhanced mode. ',
        A('https://soundcloud.com/pages/privacy', 'SoundCloud'), ' · ', A('https://www.mixcloud.com/privacy/', 'Mixcloud'), ' · ', A('https://policies.google.com/privacy', 'YouTube/Google'), '.'),
      st.analytics_token ? [H('Visitor statistics'), P('Cloudflare Web Analytics counts page views without cookies and without building profiles of visitors.')] : null,
      H('Mailing list'), P('If you subscribe, your email address, the time and your confirmation are stored. You only get news after confirming the link we send (double opt-in). The news itself comes from the artist’s own mail program or newsletter service; each address on the list has its own link to leave it, and you can also write to ask. The confirmation mail is sent through Resend (Resend, Inc., USA, under the EU–US Data Privacy Framework). ', A('https://resend.com/legal/privacy-policy', 'Resend privacy policy'), '.'),
      H('Protection against bots'), P('Forms are protected by Cloudflare Turnstile, which checks technical browser signals instead of puzzles and sets no tracking cookies. To stop floods of submissions, a daily-changing hash of your IP address is kept for at most 24 hours.'),
      H('Notifications'), P('When you send feedback or a request, the site owner gets an email (through Cloudflare) and may get a push notification that contains no personal data.'),
      H('Your rights'), P('You can ask for access to, correction or deletion of your data, restrict or object to its use, and receive it in a portable form. You can also complain to a data protection authority — in Berlin: ',
        A('https://www.datenschutz-berlin.de', 'Berliner Beauftragte für Datenschutz und Informationsfreiheit'), '.')))));
}

/* track sheet: details for visitors, editor for admin */
function openTrack(t, p, story) {
  const admin = S.site.admin;
  const save = body => api('admin/track/' + t.id, body);
  const kv = [['Stage', t.stage], ['Remixer', t.remixer], ['BPM', t.bpm], ['Key', t.key], ['Length', fmtTime(t.duration)], ['Year', t.year], ['Genre', t.genre], ['ISRC', t.isrc],
    admin && ['Master', `${(t.ext || '').toUpperCase()} ${t.lossless ? `${t.bits}/${Math.round(t.rate / 1000)}` : ''}`], admin && ['Plays', String(t.plays ?? 0)]].filter(x => x && x[1]);
  const appears = t.appears?.length ? [h('h5', 'Also on'), h('div.links', t.appears.map(a => h('a.btn.sm', { href: '/p/' + a.slug }, a.title)))] : null;
  if (!admin) return openModal(h('h2', t.title), h('div.mono.mut', t.artist || p.artist),
    h('div.kv', kv.map(([k, v]) => h('div', h('span', k), v))),
    t.notes && [h('h5', 'Notes'), h('p.lyrics', t.notes)], t.lyrics && [h('h5', 'Lyrics'), h('p.lyrics', t.lyrics)],
    t.links?.length ? [h('h5', 'Featured in'), linkBtns(t.links)] : null, appears,
    story && canStory(t, p) && [h('h5', 'Share'), h('div.links', h('button.btn.sm', { title: 'A part of this track as an upright video for stories, Reels, Shorts and TikTok', onclick: () => storyVideo(t, p) }, 'Story video…'))],
    p.can_download && t.status === 'ready' ? [h('h5', 'Download'), h('div.links', t.formats.map(f => { const q = qsOf(p.slug); q.set('p', p.slug); q.set('fmt', f); return h('a.btn.sm', { href: `/dl/${t.id}?${q}` }, FMT[f] + (isOrig(t, f) ? ' · original' : '')); }))] : null,
    p.member?.rights.share && h('div.actions', h('button.btn', { onclick: () => shareTrack(t, p) }, 'Share this track…')));
  const done = () => { S.dirty = true; closeModal(); };
  openModal(h('h2', t.title), h('div.mono.mut', `${t.name || ''} · ${fmtSize(t.size || 0)}`),
    !p.teaser && h('div.actions', h('button.btn.solid', { onclick: () => shareTrack(t, p) }, 'Share this track…'),
      story && canStory(t, p) && h('button.btn', { title: 'A part of this track as an upright video for stories, Reels, Shorts and TikTok', onclick: () => storyVideo(t, p) }, 'Story video…')),
    h('div.kv', kv.map(([k, v]) => h('div', h('span', k), v))),
    fld('Title', t, 'title', save), h('div.two', fld('Artist (if different)', t, 'artist', save), fld('Remixer — written as the remixer tag', t, 'remixer', save)),
    fld('Badge — e.g. Self-mastered, Pre-mix, Final master (empty = none)', t, 'stage', save),
    h('div.three', fld('BPM', t, 'bpm', save), fld('Key', t, 'key', save), fld('Year', t, 'year', save)),
    h('div.two', fld('Genre', t, 'genre', save), fld('ISRC', t, 'isrc', save)),
    fld('Notes — everyone sees them, also under the hidden titles of a locked superfan playlist', t, 'notes', save, { area: true }), fld('Lyrics', t, 'lyrics', save, { area: true, rows: 6 }),
    fld('Featured in — outside playlists, charts, mixes; one link per line', t, 'links', save, { area: true, get: linksText, set: parseLinks, ph: 'Spotify playlist | https://…' }),
    appears,
    h('div.actions', h('button.btn.solid', { onclick: done }, 'Done'),
      h('button.btn', { onclick: () => pickImage('/api/admin/cover/track/' + t.id, () => toast('Track artwork saved')) }, 'Track artwork'),
      h('button.btn', { title: 'A new master or a fixed file. The track keeps its title, plays and place', onclick: () => replaceAudio(t) }, 'Replace audio…'),
      p.id && h('button.btn', { title: 'It stays in your library and on its other playlists', onclick: async () => { if (await removeTracks([t], p)) route(); } }, `Remove from this ${KIND_WORD(p)}…`),
      h('button.btn.danger', { title: 'Its audio is deleted for good', onclick: () => delTrack(t, async () => { await loadSite(); route(); }) }, 'Delete everywhere…')));
}

/* Replace audio: a new master for a track that is already here. It stays the same track: its title, details, plays and
   place in every release stay; the stored files, the waveform and the sound fingerprint are made new (upTrack() on the
   site). The engine is Add music's (static/upload.js, the replace option); nothing on the site changes until the new
   files are complete, so stopping on the way leaves the old audio. */
const AUDIO_FILES = 'audio/*,.wav,.aif,.aiff,.flac,.mp3';
async function replaceAudio(t) {
  if (UP) { if (UP.min) upRestore(); return toast('An upload is still open. Finish or close it first, then replace the audio.'); }
  const go = await ask({ title: `Replace the audio of “${t.title}”`, lead: 'For a new master or a fixed file. It stays the same track: its title, details, plays and place in every release stay as they are.',
    body: h('p.msg', 'The audio that is there now is deleted for good. Someone who bought this track and downloads it again gets the new file. Listeners see it marked as a new version for three weeks.'),
    buttons: [{ label: 'Choose the new file…', value: true, solid: true }] });
  if (!go) return;
  const pick = h('input', { type: 'file', accept: AUDIO_FILES, hidden: true, 'data-pick': 'audio' });
  pick.onchange = () => { const file = pick.files[0]; pick.remove(); if (file) replaceRun(t, file); };
  document.body.append(pick); pick.click();
}
async function replaceRun(t, file) {
  const say = h('p.dlg-lead', { role: 'status' }, 'Getting ready…'), bar = h('i'), stopB = h('button.btn', { type: 'button' }, 'Stop');
  let job = null, stopped = false;
  const stop = () => { stopped = true; job?.cancel(); };
  openModal(h('div.dlg.rep', h('h2', `Replacing the audio of “${t.title}”`), say, h('div.bar.rep-bar', bar),
    h('p.msg', `${file.name} · ${fmtSize(file.size)}. Keep this page open until it is finished. Until then the track plays as before.`),
    h('div.dlg-btns', stopB)));
  $('#modal .sheet').classList.add('sheet-dlg');
  stopB.onclick = () => closeModal();
  S.askDone = stop;   // closing it any way stops the upload
  const end = text => { if (S.askDone === stop) { S.askDone = null; closeModal(); } toast(text); };
  try {
    const E = await upLoad(), test = await E.selfTest();
    if (stopped) return;
    if (!test.ok) return end('This browser can’t convert audio, so it can’t upload. Try another browser or a computer.');
    const q = new E.Queue({ atOnce: 1, sound: !matchMedia('(pointer: coarse)').matches && !!(await api('admin/sound', undefined, 'GET').catch(() => null))?.model?.ready });
    if (stopped) return;
    job = q.add(file, { replace: t.id, original: S.site.settings.keep_originals === 'on' });
    job.on = e => {
      if (e.type === 'progress') { const size = e.made + e.copy; upV(bar, (e.read + (size ? Math.min(1, e.sent / size) : 0)) * 50); say.textContent = e.read < 1 ? 'Converting…' : 'Uploading…'; }
      else if (e.type === 'retry') say.textContent = `${e.lost ? 'Lost the connection' : 'The site did not answer'}. Trying again in ${Math.max(1, e.seconds)} s`;
    };
    await job.finished;
    if (job.state === 'done') { S.dirty = true; upV(bar, 100); await loadSite().catch(() => {}); end(`“${t.title}” has its new audio`); }
    else if (job.state === 'failed') end(job.error?.message || 'Something went wrong. The track keeps its old audio.');
    else toast(`Stopped. “${t.title}” keeps its old audio.`);
  } catch (e) { if (!stopped) end(e.message); }
}

/* Story video: a part of a track as an upright video for a phone story, made in this browser (static/story.js). The
   artist picks the part on the track's waveform and how long it is; the video shows the cover, the title, the waveform
   of that part filling as it plays, and the site's address. It leaves through the device's share sheet, or is saved:
   a website cannot post into another app by itself.
   Who may: the artist for every track, and every visitor for a track of a public release, which anyone can hear anyway.
   Nothing that is superfans-only, private, unlisted or opened through a link (canStory()). The server needs no rule of
   its own for it: the video is made from the same stream the visitor's player gets. */
const STORY_LENS = [15, 30, 60];
const canStory = (t, p) => (t.status || 'ready') === 'ready' && !t.remote && !!t.duration && (S.site.admin || (p?.visibility === 'public' && !p.locked && !p.teaser));
async function storyVideo(t, p) {
  const dur = Math.floor(t.duration || 0);
  if (dur < 5) return toast('This track is too short for a story video.');
  let M, way, peaks;
  try {
    M = await import('/static/story.js'); way = await M.storyWays();
    peaks = t.peaks?.length ? t.peaks : (await api('radio?peaks=' + encodeURIComponent(t.id)).catch(() => ({}))).peaks || [];
  } catch { return toast('The video maker could not be loaded. Check the connection and try again.'); }
  const cs = getComputedStyle(document.documentElement), v = n => cs.getPropertyValue(n).trim();
  const home = p?.cover ? p : (t.appears || []).map(a => S.site.playlists.find(x => x.slug === a.slug)).find(x => x?.cover);
  const img = new Image(); img.src = cover(t.cover) || cover(home?.cover) || art(p?.title || t.title || t.id).replace('%3Csvg%20', '%3Csvg%20width%3D%22840%22%20height%3D%22840%22%20');   // the drawn picture gets a size, or a canvas takes it as empty
  await img.decode().catch(() => {});
  const scene = { cover: img, title: t.title || '', artist: t.artist || p?.artist || S.site.settings.artist || '', host: location.host, start: 0, len: 0, bars: [],
    bg: v('--bg'), fg: v('--fg'), mut: v('--mut'), wave: v('--wave'), waveOn: v('--wave-on'), head: v('--f-head') || 'sans-serif', mono: v('--mono') || 'monospace' };
  await document.fonts.load(`500 64px ${scene.head}`).catch(() => {});

  const lens = STORY_LENS.filter(l => l <= dur), src = '/media/s/' + t.id;
  if (dur < STORY_LENS[STORY_LENS.length - 1] && !lens.includes(dur)) lens.push(dur);   // a short track: also all of it
  /* where it starts unasked: the loudest stretch of that length, which in most tracks is the part people know */
  const loudest = L => {
    const w = Math.max(1, Math.round(L / dur * peaks.length)); let sum = 0, top = -1, at = 0;
    for (let i = 0; i < peaks.length; i++) { sum += peaks[i]; if (i >= w) sum -= peaks[i - w]; if (i >= w - 1 && sum > top) { top = sum; at = i - w + 1; } }
    return peaks.length ? at / peaks.length * dur : 0;
  };
  let len = lens.includes(30) ? 30 : lens[lens.length - 1], start = 0, ctl = null, a = null, url = null, shut = false;
  /* A long file gets a close-up under the whole waveform: three times the part wide, the part in its middle, dragged to
     set the start to the second. On the whole waveform of a mix a pixel is many seconds. The close-up is drawn from the
     site's peaks at once and from the sound itself (two values a second, kept in `fine`) as soon as that is read. */
  const zoom = dur > 300, FINE = 2, fine = zoom ? new Float32Array(dur * FINE + FINE).fill(-1) : null;
  let fineTop = .05, fineCtl = null, fineT = 0;

  const cv = h('canvas.story-cv', { width: M.STORY.w, height: M.STORY.h, role: 'img', 'aria-label': 'How the video looks' }), g = cv.getContext('2d');
  const shot = h('div.story-shot', cv), side = h('div.story-side'), foot = h('div.dlg-btns');
  const pick = h('canvas.story-pick', { tabIndex: 0, role: 'slider', 'aria-label': 'Where the part starts', 'aria-valuemin': 0 });
  /* a mix with a tracklist: its chapters as a list to jump by; it always shows the chapter the part starts in */
  const chap = ((p && chaptersOf(p)) || []).filter(c => c.at != null && c.at < dur).sort((x, y) => x.at - y.at);
  const jump = chap.length ? select({ ph: 'Jump to a track…', 'aria-label': 'Jump to a track of the tracklist', onchange: e => { const c = chap[+e.target.value]; if (e.target.value !== '' && c) setStart(c.at); } },
    chap.map((c, i) => ({ value: String(i), label: c.title, sub: c.time }))) : null;
  const zoomCv = zoom && h('canvas.story-zoom', { 'aria-label': 'Close-up of the part: drag it to set the start to the second' });
  const say = h('p.story-say.mono'), heard = h('button.btn', { type: 'button' }, I('play'), 'Listen');
  const look = at => { scene.start = start; scene.len = len; M.storyDraw(g, scene, at); };
  function drawPick() {
    const dpr = window.devicePixelRatio || 1, w = pick.clientWidth, hgt = pick.clientHeight; if (!w) return;
    pick.width = Math.round(w * dpr); pick.height = Math.round(hgt * dpr);
    const c = pick.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, w, hgt);
    const x0 = start / dur * w, x1 = (start + len) / dur * w, n = Math.floor(w / 3);
    c.fillStyle = v('--sunk'); c.fillRect(x0, 0, Math.max(3, x1 - x0), hgt);
    for (let i = 0; i < n; i++) {
      const bh = peaks.length ? Math.max(2, peaks[Math.floor(i / n * peaks.length)] / 100 * (hgt - 12)) : 2, x = i * 3;
      c.fillStyle = x + 2 > x0 && x < Math.max(x0 + 3, x1) ? scene.waveOn : scene.wave; c.fillRect(x, (hgt - bh) / 2, 2, bh);
    }
    c.fillStyle = scene.fg; c.fillRect(x0, 0, Math.max(3, x1 - x0), 1); c.fillRect(x0, hgt - 1, Math.max(3, x1 - x0), 1);
  }
  function setStart(sec, quiet) {
    start = Math.max(0, Math.min(dur - len, Math.round(sec)));
    const n = peaks.length, part = peaks.slice(Math.floor(start / dur * n), Math.max(Math.floor(start / dur * n) + 1, Math.ceil((start + len) / dur * n)));
    const close = zoom ? Array.from(fine.subarray(start * FINE, (start + len) * FINE)) : null;
    scene.bars = M.storyBars(close && close.every(x => x >= 0) ? close : part, M.STORY_BARS);
    say.textContent = `${fmtTime(start)} to ${fmtTime(start + len)} of ${fmtTime(dur)}`;
    pick.setAttribute('aria-valuemax', dur - len); pick.setAttribute('aria-valuenow', start); pick.setAttribute('aria-valuetext', say.textContent);
    if (jump) { let i = -1; chap.forEach((c, k) => { if (c.at <= start) i = k; }); jump.value = i < 0 ? '' : String(i); }
    drawPick(); drawZoom(); look(.5);
    if (a && !quiet) hear();
    if (zoom) { clearTimeout(fineT); fineT = setTimeout(readFine, 350); }
  }
  function drawZoom() {
    if (!zoom) return;
    const dpr = window.devicePixelRatio || 1, w = zoomCv.clientWidth, hgt = zoomCv.clientHeight; if (!w) return;
    zoomCv.width = Math.round(w * dpr); zoomCv.height = Math.round(hgt * dpr);
    const c = zoomCv.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, w, hgt);
    const pps = w / (3 * len), t0 = start - len, x0 = w / 3, x1 = w * 2 / 3;
    c.fillStyle = v('--sunk'); c.fillRect(x0, 0, x1 - x0, hgt);
    for (let x = 0; x < w; x += 3) {
      const at = t0 + (x + 1) / pps; if (at < 0 || at >= dur) continue;
      const f = fine[Math.floor(at * FINE)], val = f >= 0 ? f / fineTop : peaks.length ? peaks[Math.min(peaks.length - 1, Math.floor(at / dur * peaks.length))] / 100 : 0;
      const bh = Math.max(2, Math.min(1, val) * (hgt - 18));
      c.fillStyle = x + 2 > x0 && x < x1 ? scene.waveOn : scene.wave; c.fillRect(x, (hgt - 6 - bh) / 2, 2, bh);
    }
    c.fillStyle = scene.mut;   // a small mark every ten seconds, a longer one at each minute
    for (let s10 = Math.max(0, Math.ceil(t0 / 10) * 10); s10 <= Math.min(dur, t0 + 3 * len); s10 += 10) c.fillRect(Math.round((s10 - t0) * pps), hgt - (s10 % 60 ? 3 : 6), 1, s10 % 60 ? 3 : 6);
    c.fillStyle = scene.fg; c.fillRect(x0, 0, x1 - x0, 1); c.fillRect(x0, hgt - 7, x1 - x0, 1);
  }
  /* the sound of what the close-up shows, read once the part has rested for a moment; only what is not known yet */
  async function readFine() {
    if (shut || ctl || url) return;
    const lo = Math.max(0, start - len), hi = Math.min(dur, start + 2 * len);
    let from = -1, to = -1;
    for (let i = lo * FINE; i < hi * FINE; i++) if (fine[i] < 0) { if (from < 0) from = i; to = i; }
    if (from < 0 || (to - from) / FINE < 1) return;
    fineCtl?.abort(); const mine = fineCtl = new AbortController(), t0 = Math.floor(from / FINE);
    try {
      const pk = await M.storyPeaks(src, { start: t0, len: Math.ceil((to + 1) / FINE) - t0, duration: t.duration }, FINE, mine.signal);
      if (shut || mine.signal.aborted) return;
      fine.set(pk.subarray(0, Math.min(pk.length, fine.length - t0 * FINE)), t0 * FINE);
      for (const x of pk) if (x > fineTop) fineTop = x;
      if (!ctl && !url) setStart(start, true);
    } catch {}   // without it the close-up keeps the site's coarser peaks
  }
  /* listening to the part before making it: the preview fills as the video will */
  const hush = () => { if (a) { a.pause(); a.removeAttribute('src'); a = null; } heard.replaceChildren(I('play'), 'Listen'); if (!ctl && !url) look(.5); };
  function hear() {
    if (a) a.pause();
    P.E.pause();
    const me = a = new Audio(src), from = start;
    me.addEventListener('loadedmetadata', () => { me.currentTime = from; }, { once: true });
    me.play().catch(() => { if (a === me) hush(); });
    heard.replaceChildren(I('pause'), 'Stop');
    const tick = () => { if (a !== me) return; const at = (me.currentTime - from) / len; if (at >= 1 || me.ended) return hush(); look(Math.max(0, at)); requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  }
  heard.onclick = () => a ? hush() : hear();
  {
    let drag = false;
    const to = (e, quiet) => { const r = pick.getBoundingClientRect(); setStart((e.clientX - r.left) / r.width * dur - len / 2, quiet); };
    pick.addEventListener('pointerdown', e => { drag = true; try { pick.setPointerCapture(e.pointerId); } catch {} to(e, true); });
    pick.addEventListener('pointermove', e => drag && to(e, true));
    const up = () => { if (drag) { drag = false; if (a) hear(); } };
    pick.addEventListener('pointerup', up); pick.addEventListener('pointercancel', up);
    pick.addEventListener('keydown', e => { const d = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -10, PageUp: 10 }[e.key]; if (d) { e.preventDefault(); setStart(start + d * (e.shiftKey ? 10 : 1)); } });
  }
  if (zoom) {
    let from = null;
    zoomCv.addEventListener('pointerdown', e => { from = { x: e.clientX, start }; try { zoomCv.setPointerCapture(e.pointerId); } catch {} });
    zoomCv.addEventListener('pointermove', e => { if (from) setStart(from.start - (e.clientX - from.x) / (zoomCv.clientWidth / (3 * len)), true); });
    const up = () => { if (from) { from = null; if (a) hear(); } };
    zoomCv.addEventListener('pointerup', up); zoomCv.addEventListener('pointercancel', up);
  }
  const lenSeg = h('div.seg', { role: 'group', 'aria-label': 'How long the video is' }, lens.map(l => h('button', { type: 'button', 'data-len': l, onclick: () => { len = l; choose(); setStart(start); } }, l === dur ? `All of it, ${l} s` : `${l} s`)));
  const lensOn = () => lenSeg.querySelectorAll('button').forEach(b => { const on = +b.dataset.len === len; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });

  const name = (t.title || 'track').replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 80) + ' story.mp4';
  const closeB = label => h('button.btn', { type: 'button', onclick: () => closeModal() }, label);
  function choose() {
    if (url) { URL.revokeObjectURL(url); url = null; shot.replaceChildren(cv); }
    lensOn();
    pick.classList.toggle('mini', zoom);
    side.replaceChildren(...[h('h5', 'Which part?'), jump, pick, zoom && zoomCv, say, h('div.story-row', lenSeg, heard),
      zoom && h('p.msg', 'Above, the whole track: tap where the part should be. Below, a close-up: drag it to set the start to the second.'),
      way ? h('p.msg', way === 'record' ? 'This browser records the video while the part plays, so making it takes as long as the part is.' : 'The waveform in the video is drawn from the sound itself, so it is finer than this preview.')
        : h('p.msg.err', 'This browser can’t make videos. Open your site on your phone, or in a current Safari or Chrome.')].filter(Boolean));
    foot.replaceChildren(closeB('Cancel'), h('button.btn.solid', { type: 'button', disabled: !way, onclick: make }, 'Make the video'));
    requestAnimationFrame(() => { drawPick(); drawZoom(); });
  }
  async function make() {
    hush();
    const status = h('p.dlg-lead', { role: 'status' }, 'Reading the audio…'), bar = h('i'), mine = ctl = new AbortController();
    side.replaceChildren(h('h5', `${fmtTime(start)} to ${fmtTime(start + len)}`), status, h('div.bar.story-bar', bar), h('p.msg', 'Keep this page open and in front until it is finished.'));
    foot.replaceChildren(h('button.btn', { type: 'button', onclick: () => mine.abort() }, 'Stop'));
    try {
      const pcm = await M.storyAudio(src, { start, len, duration: t.duration });
      if (mine.signal.aborted) throw Object.assign(new Error('stopped'), { name: 'AbortError' });
      scene.bars = M.storyBars(pcm, M.STORY_BARS);
      status.textContent = way === 'record' ? 'Recording the video…' : 'Making the video…';
      const blob = await M.storyMake(cv, scene, pcm, { way, signal: mine.signal, on: f => upV(bar, f * 100) });
      if (shut) return;
      ctl = null; done(blob, pcm.duration);
    } catch (e) {
      if (shut) return;
      ctl = null; choose(); setStart(start);
      if (e.name !== 'AbortError') toast(e.message && /[.!?]$/.test(e.message) ? e.message : 'The video could not be made on this device. Try a shorter part, or another browser.');
    }
  }
  function done(blob, secs) {
    url = URL.createObjectURL(blob);
    const file = new File([blob], name, { type: 'video/mp4' }), can = !!navigator.canShare?.({ files: [file] });
    shot.replaceChildren(h('video.story-cv', { src: url, controls: true, loop: true, playsInline: true, 'aria-label': 'The finished video' }));
    side.replaceChildren(h('h5', 'Your video is ready'),
      h('div.kv', [['Length', `${Math.round(secs)} s`], ['Size', fmtSize(blob.size)], ['Shape', '1080 × 1920']].map(([k, x]) => h('div', h('span', k), x))),
      h('p.msg', can ? 'Share opens this device’s share sheet. On a phone, choose the app there, for example Instagram, then Story.' : 'This browser can’t hand a video to other apps. Save it, then add it to your story from your photos or files.'),
      h('p.msg', 'It exists only on this device, and only until you close this window.'));
    foot.replaceChildren(h('button.btn', { type: 'button', onclick: () => { choose(); setStart(start); } }, 'Another part'),
      h('a.btn' + (can ? '' : '.solid'), { href: url, download: name }, I('down'), 'Save video'),
      can && h('button.btn.solid', { type: 'button', onclick: async () => { try { await navigator.share({ files: [file] }); } catch (e) { if (e.name !== 'AbortError') toast('Sharing did not work here. Save the video instead.'); } } }, I('share'), 'Share…'));
  }
  openModal(h('div.dlg.story', h('h2', 'Story video'),
    h('p.dlg-lead', `A part of “${t.title}” as an upright video for stories, Reels, Shorts and TikTok: the cover, the title and the waveform, which fills as the music plays. It is made on this device.`),
    h('div.story-main', shot, side), foot));
  $('#modal .sheet').classList.add('sheet-dlg');
  S.askDone = () => { shut = true; ctl?.abort(); fineCtl?.abort(); clearTimeout(fineT); hush(); if (url) URL.revokeObjectURL(url); };   // closing it any way stops what runs
  /* it starts where the listener is, if this track is the one playing; else at the loudest stretch */
  const now = cur()?.id === t.id && P.E === P.native ? P.E.time : 0;
  choose(); setStart(now > 1 ? now : loudest(len));
}

/* "Who is it for?": suggests the people you already made links for (and your team). Picking one says who they are
   and passes their role and colour on to the new link; picking a team member offers sending it to them instead. */
async function whoField(input, { onPick, onTeam } = {}) {
  let d = { people: [], team: [] };
  try { d = await api('team/people'); } catch {}
  suggest(input, [...d.people.map(x => ({ value: x.label, label: x.label, sub: x.on.join(', ') })),
    ...d.team.filter(u => !d.people.some(x => x.label.toLowerCase() === u.name.toLowerCase())).map(u => ({ value: u.name, label: u.name, sub: `on your team · ${u.role}` }))]);
  const hint = h('div.who-hint');
  const check = () => {
    const v = input.value.trim().toLowerCase(), pr = d.people.find(x => x.label.toLowerCase() === v), tm = d.team.find(u => u.name.toLowerCase() === v);
    hint.replaceChildren(
      pr ? h('span', `You made links for ${pr.label} before${pr.on.length ? ': ' + pr.on.join(', ') : ''}. This one gets the same colour.`) : '',
      tm && onTeam ? h('span', ` ${tm.name} is on your team. `, h('button.linkish', { type: 'button', onclick: () => onTeam(tm) }, `Send it to ${tm.name} instead`), ' — it lands in their “Sent to you”.')
        : tm ? h('span', ` ${tm.name} is on your team: this link is listed under them, and their own plays count with it.`) : '');
    onPick?.(pr || null);
  };
  input.addEventListener('input', check); input.addEventListener('change', check);
  return hint;
}

/* Send one track to one person: makes a small private playlist with just that track and a private link to it.
   The original playlist stays as it is. */
async function sendTrack(t, p, pre) {
  let team;
  try { team = (await api('admin/team')).users.filter(u => u.role !== 'superfan'); } catch (e) { return toast(e.message); }
  if (!team.length) return toast('Nobody on the team yet — add people in Admin → Team.');
  let to = pre && team.some(u => u.id === pre) ? pre : team[0].id;   // the first one (or the one you chose) is picked; tap another name to change
  const who = h('div.links', team.map(u => h('button.btn.sm' + (u.id === to ? '.solid' : ''), { type: 'button', onclick: e => {
    to = u.id; who.querySelectorAll('button').forEach(b => b.classList.remove('solid')); e.currentTarget.classList.add('solid'); } }, u.name)));
  const note = h('textarea', { rows: 3, placeholder: 'hey, look at this' }), mail = h('input', { type: 'checkbox', checked: true });
  const r = await ask({ title: `Send “${t.title}”`, lead: 'To someone on the team. If they don’t have this release, they get a page with just this track.',
    body: [who, h('label.f', h('span', 'Message'), note), h('label.inline.mono', mail, 'also send an email')], buttons: [{ label: 'Send', value: true, solid: true }] });
  if (!r) return;
  if (!to) return toast('Pick who gets it');
  try { const d = await api('admin/send', { playlist: p.id, track: t.id, to, note: note.value, mail: mail.checked });
    toast(`Sent to ${d.name}${d.mailed ? ' — email is on its way' : ''}`); } catch (e) { toast(e.message); }
}
/* Share one track, or several ticked in the editor: a private link that opens only those tracks. One track can also
   go straight to someone on the team instead. */
const shareTrack = (t, p) => shareTracks([t], p);
async function shareTracks(ts, p) {
  const one = ts.length === 1, t = ts[0], what = one ? `“${t.title}”` : `${ts.length} tracks`;
  if (S.site.admin && one) {
    const how = await ask({ title: `Share ${what}`, lead: 'Send it to someone on the team, or make a private link for anyone else.',
      buttons: [{ label: 'Private link…', value: 'link' }, { label: 'Send to the team…', value: 'team', solid: true }] });
    if (!how) return;
    if (how === 'team') return sendTrack(t, p);
  }
  const mayDl = S.site.admin || p.member?.rights.download;
  const name = h('input', { type: 'text', placeholder: 'e.g. Lena — video creator' }), dl = h('input', { type: 'checkbox' });
  const until = h('input.exp', { type: 'date', value: new Date(Date.now() + 90 * 864e5).toISOString().slice(0, 10) });
  const note = h('textarea', { rows: 3, placeholder: one ? 'Shown on their page, e.g. “Would love to use your video for this track.”' : 'Shown on their page, e.g. “The four I talked about.”' });
  let picked = null, toTeam = null;
  const hint = await whoField(name, { onPick: pr => { picked = pr; }, onTeam: S.site.admin && one ? tm => { toTeam = tm; closeModal(); } : null });
  const r = await ask({ title: `Share ${what}`, lead: one ? 'A private link to only this track. Nothing else from this release is visible.' : `A private link to only these tracks. Nothing else from “${p.title}” is visible.`,
    body: [!one && h('ul.dlg-list', ts.map(x => h('li', h('b', x.title)))),
      h('label.f', h('span', 'Who is it for?'), name, hint), h('label.f', h('span', 'A line for them (optional)'), note),
      h('div.inline', mayDl && h('label.inline.mono', dl, 'can download'), h('label.inline.mono', 'until', until))],
    buttons: [{ label: 'Make the link', value: true, solid: true }] });
  if (toTeam) return sendTrack(t, p, toTeam.id);
  if (!r) return;
  try {
    const d = await api('team/track-share', { playlist: p.id, tracks: ts.map(x => x.id), label: name.value, note: note.value, role: picked?.role, color: picked?.color, download: dl.checked, expires: endOfDay(until.value) });
    const copy = e => copyText(d.url, 'Private link', e?.currentTarget);
    openModal(h('h2', 'Link ready'), h('p', `A private link to ${what} for ${name.value.trim()}${dl.checked ? ', with download' : ', listening only'}. They see only ${one ? 'this track' : 'these tracks'}, nothing else from “${p.title}”.`),
      h('input.mono', { type: 'text', value: d.url, readOnly: true, onfocus: e => e.target.select() }),
      h('div.actions', h('button.btn.solid', { onclick: copy }, 'Copy link'), h('a.btn', { href: '/p/' + d.slug, onclick: closeModal }, 'Open its page')),
      h('p.mut', `It is listed under the private links of “${p.title}”, marked with ${one ? 'the track' : 'its tracks'}. You see there when it is opened and what is played, and “Revoke” switches it off.`));
    copy().catch(() => {});
    if (S.site.admin) loadSite();
  } catch (e) { toast(e.message); }
}

/* ------------------------------------------------------------ admin */

/* Team members sign in with a link from their mail: this page shows who it's for and a button (mail scanners open
   links on their own; a button keeps them from using it up). */
async function viewSignin() {
  const t = new URLSearchParams(location.search).get('t') || '', app = $('#app');
  document.title = 'Sign in – ' + S.site.settings.artist;
  let who, fan;
  try { ({ name: who, fan } = await api('signin/peek?t=' + encodeURIComponent(t))); }
  catch (e) { return app.replaceChildren(h('div.wrap', h('div.panel.narrow', h('h4', 'Sign in'), h('p', e.message), signinRequest()))); }
  const msg = h('div.msg.err');
  app.replaceChildren(h('div.wrap', h('div.panel.narrow', h('h4', fan ? 'Superfan sign-in' : 'Team sign-in'), h('h2', `Hi ${who}.`),
    h('p.mut', 'You’ll stay signed in on this device for 90 days.'),
    h('button.btn.solid', { onclick: async () => { try { await api('signin', { t }); await loadSite(); const nx = new URLSearchParams(location.search).get('next') || ''; go(/^\/p\/[\w-]+(\?play=[\w-]+)?$/.test(nx) ? nx : S.site.member ? '/admin' : '/', true); } catch (e) { msg.textContent = e.message; } } }, 'Sign in'), msg)));
}
function signinRequest() {
  const email = h('input', { type: 'email', required: true, autocomplete: 'email', placeholder: 'you@example.com' }), hp = honeypot(), msg = h('div.msg');
  return h('form', { onsubmit: async e => {
    e.preventDefault(); msg.className = 'msg'; msg.textContent = 'Sending…';
    try { await api('signin/request', { email: email.value, website: hp.value }); msg.textContent = 'If that address is known here, a sign-in link is on its way. It works for 30 minutes.'; }
    catch (er) { msg.className = 'msg err'; msg.textContent = er.message; }
  } }, h('p.mut', 'On the team or a superfan? Get a sign-in link by email.'), h('div.inline', email, h('button.btn', { type: 'submit' }, 'Send link')), hp, msg);
}
/* "Sent to you": what the artist sent this team member, as message cards. Each can be marked read or unread, archived
   or deleted (for them). On a phone: swipe right to mark read or unread, left to archive, further left to delete. */
function sentBox(d) {
  const box = h('section.sent'), st = { arch: false, list: d.sent || [], n: d.archived || 0 };
  const edit = (x, b) => api('team/sent/' + x.id, b);
  const drop = x => { st.list = st.list.filter(y => y !== x); draw(); };
  const act = {
    read: async x => { const v = !x.read; x.read = v ? Date.now() / 1000 : null; draw(); try { await edit(x, { read: v }); } catch (e) { toast(e.message); } },
    archive: async x => { st.n += st.arch ? -1 : 1; drop(x); try { await edit(x, { archived: !st.arch });
      toast(st.arch ? 'Back in your inbox' : 'Archived', { label: 'Undo', run: () => {   // back on screen at once; the server follows
        st.n += st.arch ? 1 : -1; st.list.push(x); st.list.sort((a, b) => b.created - a.created); draw();
        edit(x, { archived: st.arch }).catch(e => toast(e.message)); } }); }
      catch (e) { toast(e.message); } },
    del: async x => { if (st.arch) st.n--; drop(x); let undone = false;
      toast('Deleted', { label: 'Undo', run: () => { undone = true; st.list.push(x); st.list.sort((a, b) => b.created - a.created); if (st.arch) st.n++; draw(); } });
      setTimeout(() => { if (!undone) edit(x, { gone: true }).catch(e => toast(e.message)); }, 5200); },   // deleted for good once Undo is gone
  };
  const card = x => {
    const href = `/p/${x.slug}?${x.token ? `k=${x.token}&` : ''}play=${x.track_id}`;
    const face = h('div.mail-face',
      h('a.mail-head', { href, draggable: false }, h('img.mail-cv', { draggable: false, src: coverOf({ cover: x.cover || x.pcover, title: x.title }, true), alt: '' }),
        h('div.mail-h', h('b', x.title), h('span.t-meta.mut', [x.playlist !== x.title && x.playlist, ago(x.created)].filter(Boolean).join(' · ')))),
      x.note && h('p.mail-text', x.note),
      h('div.mail-act',
        h('button.btn.sm', { type: 'button', onclick: () => act.read(x) }, x.read ? 'Mark unread' : 'Mark read'),
        h('button.btn.sm', { type: 'button', onclick: () => act.archive(x) }, st.arch ? 'Back to inbox' : 'Archive'),
        h('button.btn.sm.quiet', { type: 'button', onclick: () => act.del(x) }, 'Delete')));
    const el = h('article.mail' + (x.read ? '' : '.unread'), h('div.mail-under', h('span.mail-left', x.read ? 'Unread' : 'Read'), h('span.mail-right', st.arch ? 'Inbox' : 'Archive')), face);
    swipe(el, face, { right: () => act.read(x), left: () => act.archive(x), far: () => act.del(x) });
    return el;
  };
  const draw = () => box.replaceChildren(...[
    h('h2.sec-h', h('b', st.arch ? 'Archive' : 'Sent to you'), h('span', st.arch ? 'newest first' : `from ${S.site.settings.artist}`)),
    st.list.length && h('p.mail-hint.t-small.mut', 'Swipe right to mark read or unread, left to ' + (st.arch ? 'put back in the inbox' : 'archive') + ', all the way left to delete.'),
    st.list.length ? h('div.mail-list', st.list.map(card)) : h('p.empty', st.arch ? 'Nothing archived.' : 'Nothing new. Archived messages stay in the archive.'),
    (st.n > 0 || st.arch) && h('button.btn.sm.mt-4', { type: 'button', onclick: async () => {
      if (st.arch) { const r = await api('team/home'); Object.assign(st, { arch: false, list: r.sent, n: r.archived }); }
      else { const r = await api('team/sent'); Object.assign(st, { arch: true, list: r.sent }); }
      draw(); } }, st.arch ? '← Inbox' : `Archive (${st.n})`)].filter(Boolean));   // replaceChildren would print false and 0 as text
  if (!st.list.length && !st.n) return null;
  draw();
  return box;
}
/* swipe a card sideways (touch only; the page still scrolls up and down): right, left, or far left */
function swipe(el, face, on) {
  let x0, y0, dx = 0, live = false, id = null;
  const set = v => { face.style.transform = v ? `translateX(${v}px)` : ''; el.dataset.dir = v > 0 ? 'r' : v < 0 ? 'l' : ''; el.classList.toggle('far', v < -el.clientWidth * .6); };
  face.addEventListener('pointerdown', e => { if (e.pointerType !== 'touch') return; x0 = e.clientX; y0 = e.clientY; dx = 0; live = false; id = e.pointerId; face.classList.remove('snap'); });
  face.addEventListener('pointermove', e => {
    if (e.pointerId !== id) return;
    const mx = e.clientX - x0, my = e.clientY - y0;
    if (!live) { if (Math.abs(my) > 10 && Math.abs(my) > Math.abs(mx)) { id = null; return; } if (Math.abs(mx) < 10) return; live = true; try { face.setPointerCapture(id); } catch {} }
    dx = mx; set(dx);
  });
  const end = e => {
    if (e.pointerId !== id) return; id = null;
    if (!live) return;
    if (e.type === 'pointercancel') { face.classList.add('snap'); set(0); live = false; return; }   // the browser took the touch over: nothing happened
    const w = el.clientWidth; face.classList.add('snap');
    if (dx < -w * .6) { set(-w); setTimeout(on.far, 160); }
    else if (dx < -80) { set(-w); setTimeout(on.left, 160); }
    else if (dx > 80) { set(0); on.right(); }
    else set(0);
    live = false;
  };
  face.addEventListener('pointerup', end); face.addEventListener('pointercancel', end);
  face.addEventListener('click', e => { if (dx && Math.abs(dx) > 10) { e.preventDefault(); e.stopPropagation(); dx = 0; } }, true);   // a swipe is not a tap on the link
}
/* a team member's start page: the releases they can share */
async function viewTeamHome() {
  const d = await api('team/home'), app = $('#app');
  document.title = 'Team – ' + S.site.settings.artist;
  app.replaceChildren(h('div.wrap.team-home',
    h('p.greet', { style: d.color ? `--pc:${d.color}` : null }, greeting(d.name)),
    sentBox(d),
    d.rights?.playlists && [h('h2.sec-h', h('b', 'Your playlists'), h('span', `only you and ${ART()} see them`)),
      h('p.mut', 'Collect tracks for a label or a club: use + next to any track on your releases. When a list is ready, open it and make a private link for them.'),
      h('div.grid', d.releases.filter(p => p.own).map(p => h('a.card', { href: '/p/' + p.slug },
        h('img.cv', { src: coverOf(p, true), 'data-art': p.cover ? null : (p.title || p.id), alt: '', loading: 'lazy' }),
        h('h3', p.title), h('div.meta', `${p.n} track${p.n === 1 ? '' : 's'}${p.links ? ` · ${p.links} link${p.links > 1 ? 's' : ''}` : ''}`))),
        h('button.card.new-pl', { type: 'button', onclick: () => newList().then(r => r && go('/p/' + r.slug)) }, h('span', I('plus')), h('h3', 'New playlist')))],
    h('h2.sec-h', h('b', 'Your releases'), h('span', d.role)),
    d.releases.some(p => !p.own) ? h('div.grid', d.releases.filter(p => !p.own).map(p => h('a.card', { href: '/p/' + p.slug },
      h('img.cv', { src: coverOf(p, true), 'data-art': p.cover ? null : (p.title || p.id), alt: '', loading: 'lazy' }),
      h('h3', p.title, p.visibility !== 'public' && h('span.tag', p.visibility)),
      h('div.meta', p.links ? `${p.links} link${p.links > 1 ? 's' : ''}` : 'no links yet'))))
      : h('p.empty', 'Nothing shared with you yet.'),
    h('p.mut.mt-6', 'Open a release to listen, talk to the team, and make a private link for each club, promoter or podcast.'),
    h('div.actions', h('button.btn.sm', { onclick: async () => { await api('logout', {}); store.forget(); await loadSite(); go('/'); } }, 'Sign out'))));
}

/* A team member's own playlists: + on a track puts it into one of them (or a new one). */
async function newList() {
  const name = h('input', { type: 'text', placeholder: 'e.g. For Kompakt, Club ideas, Late-night' });
  const r = await ask({ title: 'New playlist', lead: `Only you and ${ART()} see it, until you send someone a private link.`, body: h('label.f', h('span', 'Name'), name),
    buttons: [{ label: 'Make it', value: true, solid: true }] });
  if (!r) return null;
  try { const d = await api('team/playlist', { title: name.value }); toast(`Made “${d.title}”`); return d; } catch (e) { toast(e.message); return null; }
}

/* Choosing from a long list in a dialog: choosePlaylist() and chooseTracks() both use choList(), a search field
   (from 9 rows on) over rows with a picture. Items are the same as in the dropdowns; row(x) makes one row, once. */
function choList(items, row) {
  const rows = new Map(items.map(x => [x, row(x)])), list = h('div.cho-l' + (items.length > 8 ? '.cho-long' : ''));
  const draw = () => list.replaceChildren(...ddRows(items.filter(ddMatch(find.value)), x => rows.get(x)));
  const find = h('input', { type: 'text', placeholder: 'Search…', 'aria-label': 'Search this list', autocomplete: 'off', enterKeyHint: 'search', oninput: () => { draw(); list.scrollTop = 0; } });
  draw();
  if (items.length > 8 && matchMedia('(pointer: fine)').matches) setTimeout(() => find.isConnected && find.focus(), 60);
  return [items.length > 8 && find, list];
}
/* Put tracks into a release or playlist. o: title, lead, items, and acts(x): the buttons of a row, as [label, run, solid].
   x is null for a new playlist, and run(name) gets its name. The dialog closes when run() is done; a problem keeps it open. */
function choosePlaylist({ title, lead, items, acts }) {
  let busy = false;
  const box = h('div.dlg.cho');
  const btns = (x, name) => h('span.cho-acts', acts(x).map(([label, run, solid]) => h('button.btn.sm' + (solid ? '.solid' : ''), { type: 'button', 'aria-label': x ? `${label}: ${x.label}` : null, onclick: async () => {
    const v = name?.value.trim();
    if (busy) return;
    if (name && !v) { name.focus(); return toast('Give the new playlist a name'); }
    busy = true; box.classList.add('cho-busy');
    try { await run(v, () => box.isConnected && closeModal()); } catch (e) { toast(e.message); }
    busy = false; box.classList.remove('cho-busy');
  } }, label)));
  const name = h('input', { type: 'text', maxLength: 300, placeholder: 'Name of the new playlist', 'aria-label': 'Name of the new playlist' });
  const form = h('div.cho-new', { hidden: items.length > 0 }, name, btns(null, name));
  const open = h('button.cho-i.cho-open', { type: 'button', hidden: !items.length, onclick: () => { open.hidden = true; form.hidden = false; name.focus(); } }, h('span.dd-ph', I('plus')), h('span.dd-t', h('b', 'New playlist…')));
  box.append(h('h2', title), h('p.dlg-lead', lead), open, form, ...choList(items, x => h('div.cho-i', ddRow(x, true), btns(x))).filter(Boolean));
  openModal(box);
}
/* Tick tracks from the library and add them to p together, in the order you ticked them. */
async function chooseTracks(p, add) {
  let all;
  try { all = (await api('admin/all')).tracks; } catch (e) { return toast(e.message); }
  const here = new Set(p.tracks.map(t => t.id)), picked = new Set();
  const items = all.filter(t => !here.has(t.id)).map(t => ({ value: t.id, label: t.title, sub: [t.artist, t.duration && fmtTime(t.duration)].filter(Boolean).join(' · '), img: trackCover(t) }));
  if (!items.length) return toast('Every track of your library is already in here');
  const go = h('button.btn.solid', { type: 'button', onclick: async () => {
    const ids = [...picked];
    go.disabled = true;
    try { await add(ids); if (go.isConnected) closeModal(); toast(`Added ${nn(ids.length)}`); } catch (e) { toast(e.message); go.disabled = false; }
  } });
  const count = () => { go.disabled = !picked.size; go.textContent = picked.size ? `Add ${nn(picked.size)}` : 'Add'; };
  count();
  openModal(h('div.dlg.cho', h('h2', 'Add from library'), h('p.dlg-lead', `Tick the tracks for “${p.title}”. They are added at the end.`),
    choList(items, x => h('label.cho-i', ddRow(x, true), h('input', { type: 'checkbox', onchange: e => { e.target.checked ? picked.add(x.value) : picked.delete(x.value); count(); } }))),
    h('div.dlg-btns', h('button.btn', { type: 'button', onclick: closeModal }, 'Cancel'), go)));
}
/* You: copy or move one or several tracks from p, with + on a track or the ticked ones in the editor. Copy adds them
   at the end there; Move also takes them out of p (their track links follow). done(move, to) runs afterwards.
   The lists are fetched just before they are changed, so nothing that changed meanwhile is lost. */
function moveCopy(ts, p, done) {
  const ids = ts.map(t => t.id), what = ts.length === 1 ? `“${ts[0].title}”` : nn(ts.length);
  const inIt = x => ts.filter(t => (t.appears || []).some(a => a.slug === x.slug)).length, idsOf = async slug => (await fetchPl(slug)).tracks.map(t => t.id);
  let made;   // a new playlist is made only once, even if the next step has to be tried again
  const put = (x, move) => async (name, close) => {
    const to = x || (made ||= await api('admin/playlist', { title: name, kind: 'playlist' })), have = await idsOf(to.slug), add = ids.filter(id => !have.includes(id));
    if (add.length) await api('admin/playlist/' + to.id, { tracks: [...have, ...add] });
    if (move) await dropTracks(ids, p);
    else for (const t of ts) if (!(t.appears ||= []).some(a => a.slug === to.slug)) t.appears.push({ slug: to.slug, title: to.title });
    close(); toast(`${move ? 'Moved' : 'Copied'} ${what} to “${to.title}”`);
    await loadSite(); await done?.(move, to);
  };
  const items = S.site.playlists.filter(x => x.id !== p.id && !x.locked)
    .sort((a, b) => (KIND_AT[a.kind] ?? 0) - (KIND_AT[b.kind] ?? 0) || a.title.localeCompare(b.title))   // playlists first: that's where tracks usually go
    .map(x => { const n = inIt(x); return plOpt(x, { pl: x, all: n === ts.length, group: x.kind === 'release' ? 'Releases' : x.kind === 'mix' ? 'Mixes' : 'Playlists',
      sub: [nn(x.count), x.visibility !== 'public' && (x.visibility === 'fan' ? 'superfan' : x.visibility), n > 0 && (n === ts.length ? 'already in it' : `${n} of ${ts.length} already in it`)].filter(Boolean).join(' · ') }); });
  choosePlaylist({ title: `Copy or move ${what}`, lead: `Copy keeps ${ts.length === 1 ? 'it' : 'them'} in “${p.title}” too. Move takes ${ts.length === 1 ? 'it' : 'them'} out.`,
    items, acts: x => x?.all ? [] : [['Copy', put(x?.pl, false)], ['Move', put(x?.pl, true), true]] });
}
/* Team members: add a track to their own playlists, or take it out. */
async function addToList(t) {
  let d;
  try { d = await api('team/mine?track=' + encodeURIComponent(t.id)); } catch (e) { return toast(e.message); }
  const set = (x, body, say) => async (name, close) => { const r = await api('team/playlist' + (x ? '/' + x.value : ''), x ? body : { title: name, add: t.id }); close(); toast(say(x ? x.label : r.title)); };
  choosePlaylist({ title: `Add “${t.title}”`, lead: `To your own playlists. Only you and ${ART()} see them, until you send someone a private link.`,
    items: d.playlists.map(x => plOpt({ ...x, cover: S.site.playlists.find(y => y.slug === x.slug)?.cover }, { has: x.has, sub: nn(x.n) + (x.has ? ' · already in it' : '') })),
    acts: x => x?.has ? [['Take out', set(x, { remove: t.id }, n => `Took it out of “${n}”`)]] : [['Add', set(x, { add: t.id }, n => `Added to “${n}”`), true]] });
}
function editOwn(p) {
  const title = h('input', { type: 'text', value: p.title }), notes = h('textarea', { rows: 4, value: p.notes || '', placeholder: 'A few lines for the people you send it to' });
  openModal(h('h2', 'Your playlist'), h('label.f', h('span', 'Name'), title), h('label.f', h('span', 'Notes — shown on the page'), notes),
    h('div.actions', h('button.btn.solid', { onclick: async () => {
      try { const r = await api('team/playlist/' + p.id, { title: title.value, notes: notes.value }); closeModal(); toast('Saved'); go('/p/' + r.slug, true); } catch (e) { toast(e.message); } } }, 'Save'),
      h('button.btn.danger', { onclick: async () => {
        if (!await sure(`Delete “${p.title}”?`, 'The playlist and its private links go; the tracks stay on their releases.')) return;
        try { await api('team/playlist/' + p.id, undefined, 'DELETE'); toast('Deleted'); go('/admin'); } catch (e) { toast(e.message); } } }, 'Delete playlist…')));
}

/* Releases with a tick in front of each (cover, title, what it is and who sees it): for "also give this person" and
   for the releases picked for a role. */
const VIS_WORD = { private: 'private', unlisted: 'unlisted', teaser: 'teaser', fan: 'superfan' };
function relTicks(pls, on, toggle) {
  return h('div.acc-l', pls.map(pl => { const row = h('label.acc-r' + (on.has(pl.id) ? '.on' : ''),
    h('input', { type: 'checkbox', checked: on.has(pl.id), onchange: e => { row.classList.toggle('on', e.target.checked); toggle(pl.id, e.target.checked); } }),
    h('img', { src: coverOf(pl, true), 'data-art': pl.cover ? null : (pl.title || pl.id), alt: '', loading: 'lazy' }),
    h('span.acc-t', h('b', pl.title), h('small', [KIND_WORD(pl), `${pl.n} track${pl.n === 1 ? '' : 's'}`, (pl.date || '').slice(0, 4), VIS_WORD[pl.visibility]].filter(Boolean).join(' · '))));
    return row; }));
}
/* the releases that are not public and not a member's own playlist: what a role or a person can be given */
const closedOf = t => t.playlists.filter(pl => !pl.owner && pl.visibility !== 'public');
const viaRole = (t, R) => !R || !R.rights.listen ? new Set() : new Set(R.all ? closedOf(t).map(pl => pl.id) : R.releases);
/* What one person on the team can open. Their role gives the same to everyone who has it and is changed at the role:
   here it is one sentence. Below it, one list with ticks: what this person alone gets on top. Public releases need no
   tick. Their own playlists are theirs; other members' own playlists are left out. */
function personAccess(u, t, counted) {
  const R = t.role_rights.find(r => r.name === u.role), first = String(u.name || '').split(/\s+/)[0] || 'them';
  const closed = closedOf(t), via = viaRole(t, R), viaPls = closed.filter(pl => via.has(pl.id)), rest = closed.filter(pl => !via.has(pl.id));
  const own = new Set(u.access.filter(id => rest.some(pl => pl.id === id))), mine = t.playlists.filter(pl => pl.owner === u.id);
  const old = u.access.filter(id => t.playlists.some(pl => pl.id === id && pl.visibility === 'public' && !pl.owner));   // ticked before public releases stopped needing a tick
  const n = h('span.tag'), count = () => { n.textContent = `${own.size} ticked`; counted?.(R && R.rights.listen ? via.size + own.size : 0); };
  const give = async (id, on) => { try { await api('admin/access', { playlist: id, user: u.id, on }); u.access = on ? [...u.access, id] : u.access.filter(x => x !== id); toast('Saved'); return true; } catch (e) { toast(e.message); return false; } };
  const toggle = async (id, on) => { on ? own.add(id) : own.delete(id); count(); await give(id, on); };
  count();
  const toRoles = h('a', { href: '#roles', onclick: e => { e.preventDefault(); document.getElementById('roles')?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }); } }, 'Change it in Roles');
  const oldEl = old.length ? h('p.mut.acc-note', `${old.length} public release${old.length > 1 ? 's are' : ' is'} still ticked for ${first} from before: there ${first} gets what the role may do. `,
    h('button.linkish', { type: 'button', onclick: async () => { for (const id of old) await give(id, false); oldEl.remove(); } }, 'Untick')) : null;
  return h('div.acc',
    h('div.via' + (R?.all && R.rights.listen ? '.all' : ''),
      h('b', !R ? `The role “${u.role}” no longer exists. Choose another.` : !R.rights.listen ? `The ${u.role} role may not open releases.`
        : R.all ? `As ${u.role}, ${first} gets everything unreleased.` : viaPls.length ? `As ${u.role}, ${first} gets: ${viaPls.map(pl => pl.title).join(', ')}.` : `The ${u.role} role has no releases yet.`),
      R && h('small', !R.rights.listen ? `Until “${RIGHT_LABELS.listen}” is ticked for the role, ${first} opens nothing but the public site.` : (R.all ? 'Also what you add later. ' : '') + 'This comes from the role and is the same for everyone who has it.'),
      R && h('small', toRoles)),
    R && !R.all && R.rights.listen && [h('div.acc-h', h('b', `Also give ${first}`), n, h('small', `Only for ${first}, on top of the role.`)),
      rest.length ? relTicks(rest, own, toggle) : h('p.mut', closed.length ? 'The role already gives everything that is not public.' : 'Nothing unreleased yet.')],
    mine.length ? [h('div.acc-h', h('b', `${first}’s own playlists`), h('small', 'always theirs')),
      h('div.acc-own', mine.map(pl => h('a.btn.sm', { href: '/p/' + pl.slug }, pl.title, h('span.n', pl.n))))] : null,
    h('p.mut.acc-note', R?.pub ? 'Public releases need no tick: what the role may do holds there too.' : `Public releases need no tick: ${first} listens to them like everyone else.`), oldEl);
}

/* deleting a track: it goes for good, into the Removed log, and the sync tool won't bring it back */
async function delTrack(t, after) {
  const other = t.appears || [];
  const r = await ask({ title: `Delete “${t.title}”?`, lead: 'Its audio is deleted for good and the sync tool won’t upload it again.',
    body: other.length > 0 && h('div.dlg-warn', h('h5', 'It disappears from these playlists too'), h('ul.dlg-list', other.map(a => h('li', h('i', a.title))))),
    reason: 'e.g. duplicate, early version', buttons: [{ label: 'Delete track', value: true, danger: true }] });
  if (!r) return;
  try { await api('admin/track/' + t.id + '?reason=' + encodeURIComponent(r.reason), undefined, 'DELETE'); toast('Deleted'); after?.(); }
  catch (e) { toast(e.message); }
}

/* Setup that lives in Cloudflare (secrets and variables), said the same way everywhere in Admin */
const cfSecrets = names => ['save ', ...names.flatMap((n, i) => [i ? (i === names.length - 1 ? ' and ' : ', ') : '', h('code', n)]), ' in Cloudflare'];
/* email is set up once for the whole site; every other page that needs it points there (the steps are mailSteps()) */
const mailHow = () => { const p = admPage('email'); return ['Email is set up once for the whole site, in ', h('a', { href: '/admin/email' }, `${p.g} → ${p.t}`), '.']; };
/* a set-up list (ul.checks): each row a tick when it works; when not, a cross, what is missing and, quieter, what to do.
   Where Cloudflare keeps these is said once, under the list, when something is missing. */
const checkRow = (ok, yes, no, how) => h('li' + (ok ? '.ok' : '.no'), I(ok ? 'check' : 'close'), h('span', ok ? yes : [h('b', no), how && h('small', how)]));
const checkBox = (rows, note) => h('div.checks-w.measure-m', h('ul.checks', rows), note && h('p.msg', note));   // note: where in Cloudflare the missing things are
const checkList = (...rows) => checkBox(rows, rows.some(r => r.classList.contains('no')) &&
  'In Cloudflare, keys and settings like these are under Compute →\u00a0Workers\u00a0&\u00a0Pages →\u00a0this\u00a0site →\u00a0Settings →\u00a0Variables\u00a0and\u00a0Secrets.');

/* The section every admin page is built from (.panel.sec in style.css); nothing else draws admin sections.
   o.n: a number or short fact beside the title; o.hot: one that needs attention; o.about: one line on what it is;
   o.acts: buttons on the right of the title; o.form: the fields keep a comfortable width; o.fan: the superfan colour.
   subSection(): a smaller part inside one, such as "Add someone" under the list. */
function section(title, o, ...kids) {
  return h('section.panel.sec' + (o.fan ? '.sec-fan' : ''), h('div.sec-top', h('h2', title), o.n != null && h('span.tag', String(o.n)), o.hot && h('span.tag.hot', o.hot), o.acts && h('div.sec-acts', o.acts)),
    o.about && h('p.msg.measure-m', o.about), o.form ? h('div.measure-m', kids) : kids);
}
/* a label and its answer on one line, dots between them */
const sellFact = (label, value) => h('span.sell-fact', h('span.t-cap', label), h('i'), h('span', value));
const subSection = (title, ...kids) => h('div.sec-add', h('h3', title), h('div.measure-m', kids));
/* numbered steps for a way through another service's pages (ol.steps): what to do on a line of its own, the
   explanation under it. One action per step. */
const howStep = (what, why, more) => h('li', h('b', what), why && h('span', why), more);   // more: a button that does it
const howSteps = (...items) => h('ol.steps.measure-m', items);
/* the Worker's name, as Cloudflare lists it, while the site is open on its workers.dev address */
const workerName = (here = location.host) => (/^([^.]+)\.[^.]+\.workers\.dev$/.exec(here.replace(/^https?:\/\//, '')) || [])[1];
/* the way to a site's secrets in Cloudflare, and the last step after adding them: the same three and one wherever keys are saved */
const cfOpenSteps = open => [howStep('In Cloudflare, open Compute →\u00a0Workers\u00a0&\u00a0Pages', 'In the menu on the left, under “Build”.', open), thisSiteStep(),
  howStep('Open Settings →\u00a0Variables and Secrets', 'Settings is one of the tabs along the top of the site’s page.')];
const cfSaveStep = then => howStep('Save, then open this page again', `Cloudflare asks to deploy the change. ${then}`);
const cfAdd = (name, first) => [first ? 'Add a secret named ' : 'Add another one named ', h('code', name)];
/* Email & alerts: the whole way through Resend, the address for alerts alone, and the ntfy app */
const mailSteps = () => howSteps(
  howStep('Open resend.com and make an account', 'Resend is the service that delivers your site’s email. It is free for up to 100 emails a day.'),
  howStep('Open Domains there and add your domain', 'Type the domain your site uses, for example yourname.com. Resend then lists a few records the domain needs.'),
  howStep('Press “Sign in to Cloudflare” and allow it', 'Resend then adds the records to your domain by itself. If your domain is not at Cloudflare, add the listed records by hand where the domain is managed.'),
  howStep('Wait until Resend shows the domain as verified', 'Usually a few minutes.'),
  howStep('Open API Keys there and create a key', 'Give it any name, for example the name of your site. Copy the key at once: Resend never shows it again.'),
  ...cfOpenSteps(),
  howStep(cfAdd('RESEND_API_KEY', true), 'Choose the type “Secret”, type the name exactly as here, and paste the key from Resend as its value.'),
  howStep(cfAdd('MAIL_FROM'), 'The address your emails come from, at the domain you added: for example hello@yourname.com. Any name before the @ works; replies only arrive if that mailbox exists.'),
  howStep(cfAdd('NOTIFY_TO'), 'Your own email address, where these alerts should arrive.'),
  cfSaveStep('Email above then shows a tick.'));
const notifyToSteps = () => howSteps(...cfOpenSteps(),
  howStep(cfAdd('NOTIFY_TO', true), 'Type the name exactly as here. Its value is your own email address, where these alerts should arrive.'),
  cfSaveStep('Email above then shows a tick.'));
const pushSteps = () => howSteps(
  howStep('Install the free ntfy app on your phone', 'It is called “ntfy”, in the App Store and on Google Play. It needs no account.'),
  howStep('Make up a name that nobody can guess', 'For example your artist name followed by a row of random letters and numbers, without spaces. Anyone who knows the name could read along, so treat it like a password. The messages carry no names or emails.'),
  howStep('In the app, subscribe to that name', 'Press the plus, type the name as the topic and press Subscribe.'),
  ...cfOpenSteps(),
  howStep(cfAdd('NTFY_TOPIC', true), 'Choose the type “Secret”, type the name exactly as here, and paste your made-up name as its value.'),
  cfSaveStep('Phone push above then shows a tick.'));
const thisSiteStep = () => { const n = workerName(); return howStep('Click this site in the list', n ? ['It is called ', h('code', n), '.'] : 'It has the name you gave it when you set it up.'); };

/* Storage: what Cloudflare R2 gives for free and what it costs above that. Both numbers are only here. 1 GB is
   1,000,000,000 bytes (Cloudflare's price page does not say which GB it means; if it means 2^30 bytes, we show a little too much, not too little).
   Cloudflare bills the month's average, rounded up to a whole GB, so the real bill can be a cent or two higher.
   Checked on developers.cloudflare.com/r2/pricing on 29 Nov and again, unchanged, on 1 Dec 2026. */
/* Cloudflare's notice of December 2026: storage goes from $0.015 to $0.0185 per GB a month, for accounts opened from
   1 Jan 2027 at once and for older ones from 15 Mar 2027. When the second date has passed: put the new price into
   R2_USD_PER_GB, a new date into R2_CHECKED, and set R2_NEXT_USD_PER_GB to 0 (no change announced). */
const R2_NEXT_USD_PER_GB = 0.0185, R2_NEXT_NEW = '1 Jan 2027', R2_NEXT_ALL = '15 Mar 2027';
const r2Next = () => R2_NEXT_USD_PER_GB ? ` Cloudflare has announced $${R2_NEXT_USD_PER_GB} per GB: from ${R2_NEXT_NEW} for accounts opened from that day, from ${R2_NEXT_ALL} for every account.` : '';
const R2_FREE_GB = 10, R2_USD_PER_GB = 0.015, R2_CHECKED = '1 Dec 2026', R2_ASK_AGAIN = 1000;   // asked again after $1 a month more (tenths of a cent; decided 2 Dec 2026)
const r2GB = b => b >= 1e8 ? (Math.round(b / 1e8) / 10).toFixed(1) + ' GB' : b < 1e6 ? 'less than 1 MB' : Math.round(b / 1e6) + ' MB';
/* the monthly cost in tenths of a cent, as Cloudflare bills it: the total rounded up to a whole GB, minus the free GB
   (decided 2 Dec 2026: show what the bill says, not the exact formula) */
const r2Tenths = bytes => Math.max(0, Math.ceil(bytes / 1e9) - R2_FREE_GB) * Math.round(R2_USD_PER_GB * 1000);
/* '3.2 GB above Cloudflare’s free 10 GB. Cloudflare counts whole GB, so that is about $0.06 a month, …'; empty up to and at the limit */
function r2Over(bytes) {
  const t = r2Tenths(bytes);
  return t ? `${r2GB(bytes - R2_FREE_GB * 1e9)} above Cloudflare’s free ${R2_FREE_GB} GB. Cloudflare counts whole GB, so that is about $${(Math.round(t / 10) / 100).toFixed(2)} a month, billed by Cloudflare to your card.` : '';
}
/* where the storage goes: each track counted once, on the first release it came out on (the earliest date; without dates,
   the one made first), or else on a playlist it is in; the rest is 'nowhere'. Together they make the total */
function r2Shares(tracks, pls) {
  const at = new Map(pls.map((p, i) => [p.slug, i])), by = new Map(), nowhere = { size: 0, n: 0 };
  const rank = p => [isRel(p) ? 0 : 1, p.date ? 0 : 1, p.date || '', -at.get(p.slug)];
  const before = (a, b) => { const x = rank(a), y = rank(b); for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] < y[i]; return false; };
  for (const t of tracks) {
    const home = (t.appears || []).map(a => pls[at.get(a.slug)]).filter(Boolean).reduce((a, b) => !a || before(b, a) ? b : a, null);
    const x = home ? by.get(home.slug) || by.set(home.slug, { size: 0, n: 0 }).get(home.slug) : nowhere;
    x.size += t.size || 0; x.n++;
  }
  return { by, nowhere };
}
/* the meter, in the upload popup and in Admin → Set-up → Storage: what is there, what this upload has brought, what is still
   to come (in bytes; together they are the whole) */
function r2Meter(...notes) {
  const was = h('i.was'), neu = h('i.new'), est = h('i.est'), t = h('b'), more = h('span');
  const el = h('div.r2-meter', h('div.r2-h', h('span.t-cap', 'Storage'), h('span.r2-t', t, more)), h('div.r2-bar', was, neu, est), notes);
  el.set = (now, parts, text = '') => {
    const k = 100 / Math.max(R2_FREE_GB * 1e9, parts.reduce((a, b) => a + b, 0));
    t.textContent = `${(now / 1e9).toFixed(1)} of ${R2_FREE_GB} GB`; more.textContent = text;
    [was, neu, est].forEach((x, i) => upV(x, (parts[i] || 0) * k));
  };
  return el;
}
/* the grey line under a title in a list, as columns: in a .list.cols each part sits under the same part of the other rows */
const metaCols = parts => h('small.cols-m', parts.filter(Boolean).map((x, i) => h('span', i ? '· ' + x : x)));
/* Keep my originals (keep_originals): taken at once, saved in the order chosen, so a quick change back is never lost */
function saveKeep(v) {
  const st = S.site.settings, was = st.keep_originals;
  if (was === v) return S.keepSave || Promise.resolve();
  st.keep_originals = v;
  return S.keepSave = (S.keepSave || Promise.resolve()).catch(() => {}).then(() => api('admin/settings', { keep_originals: v }))
    .catch(e => { if (st.keep_originals === v) st.keep_originals = was; throw e; });
}
/* The sound fingerprint (static/sound.js): the card in Admin → Storage. The listening model lies in the artist's own storage,
   fetched there once by the site (soundModelGet() in the worker); with it, every upload from a computer also makes the
   track's 512 numbers. Tracks from before, or uploaded from a phone, get theirs here: one at a time, from the stored MP3. */
const SOUND_MB = 78;
function soundCard(d) {
  const box = h('div.snd', h('p.msg', 'Looking…')), tracks = d.tracks.filter(t => t.status === 'ready');
  let run = null;   // { stop } while tracks are being listened to
  const say = e => toast(e.message || 'That did not work.');
  const draw = st => {
    if (!st?.model) return box.replaceChildren(h('p.msg', 'Could not read this. Reload the page to try again.'));   // an answer cut off, e.g. by leaving the page
    const have = new Set(st.have), todo = tracks.filter(t => !have.has(t.id)), line = h('p.msg', { role: 'status' });
    const status = () => { line.textContent = !tracks.length ? 'No music yet.' : todo.length ? `${tracks.length - todo.length} of ${nn(tracks.length)} ${tracks.length - todo.length === 1 ? 'has' : 'have'} a fingerprint.` : `${tracks.length === 1 ? 'Your track has its' : `All ${tracks.length} tracks have their`} fingerprint.`; };
    status();
    if (!st.model.ready) {
      const get = h('button.btn.sm', { type: 'button', onclick: async () => {
        get.disabled = true; get.textContent = 'Fetching… about a minute';
        try { await api('admin/sound/model', {}); toast(`The listening model is in your storage (${SOUND_MB} MB)`); d.sound_model = st.model.bytes; d.storage_bytes += st.model.bytes; route(); } catch (e) { say(e); get.disabled = false; get.textContent = `Fetch the listening model (${SOUND_MB} MB)`; }
      } }, `Fetch the listening model (${SOUND_MB} MB)`);
      return box.replaceChildren(h('p.msg', `Off. It needs a listening model in your storage: ${SOUND_MB} MB, counted above. Your site fetches it once from ${st.model.from}, where it is published, and keeps it only if it is exactly the right file. They see your site’s address when it asks, and nothing about your music.`),
        have.size ? line : '', h('div.inline', get));
    }
    const drop = h('button.btn.sm.quiet', { type: 'button', onclick: async () => {
      if (!await sure('Remove the listening model?', `It frees ${SOUND_MB} MB. Uploads then make no fingerprints; the ones your tracks have stay.`, 'Remove')) return;
      try { await api('admin/sound/model', undefined, 'DELETE'); d.sound_model = 0; d.storage_bytes -= st.model.bytes; route(); } catch (e) { say(e); }
    } }, 'Remove the model');
    const go = h('button.btn.sm', { type: 'button', hidden: !todo.length, onclick: async () => {
      if (run) { run.stop = true; go.disabled = true; return; }
      run = { stop: false }; go.textContent = 'Stop after this track'; drop.hidden = true;
      let failed = 0;
      try {
        const E = await upLoad();
        for (let t; !run.stop && (t = todo[0]);) {
          const name = t.title || 'Untitled', left = todo.length;
          try {
            await E.listen(t.id, part => { line.textContent = `Listening to “${name}”: ${Math.round(part * 100)} %. ${left === 1 ? 'It is the last one.' : `${left - 1} more after it.`}`; });
          } catch (e) { if (e.code === 'load' || e.code === 'signed-out') throw e; failed++; }
          todo.shift();
        }
      } catch (e) { say(e); }
      run = null; go.disabled = false; drop.hidden = false;
      api('admin/sound', undefined, 'GET').then(draw, say);
      if (failed) toast(`${nn(failed)} could not be listened to. Try again later.`);
    } }, todo.length === 1 ? 'Listen to the one track without' : `Listen to the ${todo.length} tracks without one`);
    box.replaceChildren(h('p.msg', `On. The listening model is in your storage (${SOUND_MB} MB, counted above). Tracks you upload from a computer get their fingerprint as they go up. A phone or tablet skips it, so the upload there stays light.`),
      line, todo.length ? h('p.msg', 'Listening happens in this browser, from the MP3 your site already has, about half a minute for a six-minute track. Keep this page open; you can stop and go on another day.') : '',
      h('div.inline', go, drop));
  };
  api('admin/sound', undefined, 'GET').then(draw, e => box.replaceChildren(h('p.msg', e.message)));
  return subSection('Sound fingerprint', h('p.msg', 'While a track uploads, your browser can listen to it and note 512 numbers that describe how it sounds. They are kept on your site, with the track. A map of how Mycel’s artists sound would be drawn from numbers like these. Today nothing reads them, and your site sends them nowhere.'), box);
}
function storageSection(d) {   // Admin → Set-up → Storage
  const used = d.storage_bytes || 0, over = r2Over(used), { by, nowhere } = r2Shares(d.tracks, S.site.playlists);
  const rows = [...S.site.playlists.filter(p => by.get(p.slug)?.n).map(p => ({ p, ...by.get(p.slug) })), nowhere.n && { p: null, ...nowhere }].filter(Boolean)
    .sort((a, b) => b.size - a.size || (a.p?.title || '').localeCompare(b.p?.title || ''));
  const row = ({ p, size, n }) => h('div', p ? h('img', { src: coverOf(p, true), 'data-art': p.cover ? null : (p.title || p.id), width: 40, height: 40, alt: '' }) : h('span.r2-none', { 'aria-hidden': 'true' }),
    p ? h('a.g', { href: '/p/' + p.slug }, h('b', p.title), metaCols([p.kind, n < p.count ? `${n} of ${p.count} tracks counted here` : nn(n), p.visibility]))
      : h('div.g', h('b', 'Not in any release or playlist'), metaCols([nn(n)])), h('span.r2-t', h('b', r2GB(size))));
  const list = h('div.list.cols.cols-r2', rows.slice(0, 10).map(row)), more = rows.length > 10 && h('button.btn.sm', { type: 'button', onclick: () => { list.append(...rows.slice(10).map(row)); more.hidden = true; } }, `Show all ${rows.length}`);
  const meter = r2Meter(h('p.r2-cost', over ? `That is ${over}` : `The music counted here is within Cloudflare’s free ${R2_FREE_GB} GB.`),
    h('p.msg', 'Not counted: pictures, and anything else in your Cloudflare account. The real use and cost can be higher.'));
  meter.set(used, [used]);
  /* what an upload keeps of a WAV or AIFF: the same switch as in the upload popup (keep_originals, one setting for both) */
  const keepCard = (v, title, text) => upCard('st-keep', v, S.site.settings.keep_originals === 'on' ? 'on' : 'off', title, text, null, x =>
    saveKeep(x).then(() => toast('Saved'), e => { toast(`Not saved: ${e.message}`); route(); }));
  const kept = d.tracks.filter(t => t.orig_size > 0);
  return section('Storage', { about: `The FLAC and MP3 of every track, and the originals you kept. Cloudflare stores ${R2_FREE_GB} GB for free, then it costs about $${R2_USD_PER_GB} per GB a month (checked ${R2_CHECKED}).${r2Next()}` },
    h('div.measure-m', meter),
    subSection('What an upload keeps', h('div.up-opts', { role: 'radiogroup', 'aria-label': 'What an upload keeps' },
        keepCard('off', 'Compact', 'FLAC + MP3 320. FLAC is lossless: nothing you can hear or measure is lost. WAV and AIFF downloads are made in the listener’s browser from it.'),
        keepCard('on', 'Keep my originals', 'Your WAV or AIFF files exactly as they are, plus FLAC + MP3 320. Listeners get your own files and WAV or AIFF zips. Takes about 2.2 times the space.')),
      h('p.msg', 'For WAV and AIFF uploads from now on; the upload popup shows it too and can change it. ' + (kept.length ? `${kept.length === 1 ? 'One track has its' : `${kept.length} tracks have their`} original stored, ${r2GB(kept.reduce((n, t) => n + t.orig_size, 0))}.` : 'No originals stored yet.'))),
    soundCard(d),
    subSection('Where your storage goes', rows.length ? [list, more] : h('p.empty', 'No music yet.'),
      rows.length > 0 && h('p.msg', 'FLAC, MP3 and kept originals. Each track is counted once: on the first release it came out on, or else on a playlist it is in. Together they make the total above. A playlist whose tracks are all in releases takes no extra storage.')));
}

/* Admin: the sidebar, like System Settings on a Mac; on a phone a list like Settings on an iPhone. Groups and pages are in
   the order artists use them. A page: its key (the address is /admin/<key>), its name, one line on what it is for, who
   sees it, and more words the search finds. ADM_ART: a small line drawing for each, in the style of the upload popup's
   side quests. ADM_OLD: the addresses of the tabs there were before. ADM_MOD: pages that go away with their feature. */
const ADM_ART = {
  overview: '<circle class="f" cx="12" cy="12" r="4"/><circle cx="12" cy="12" r="9" class="d"/><circle class="s" cx="19.5" cy="8" r="1.5"/><circle class="s" cx="5" cy="15.5" r="1.1"/>',
  releases: '<circle cx="12" cy="12" r="9"/><circle class="f" cx="12" cy="12" r="3.2"/><path d="M12 3a9 9 0 0 1 0 18" class="d"/>',
  mixes: '<circle cx="9" cy="12" r="6"/><circle cx="15" cy="12" r="6"/><path class="f" d="M12 6.8a6 6 0 0 1 0 10.4a6 6 0 0 1 0-10.4z"/>',
  live: '<path d="M3 17h18"/><path class="f" d="M6.5 17a5.5 5.5 0 0 1 11 0"/><path d="M12 4v3M5.2 7.2l1.6 1.6M18.8 7.2l-1.6 1.6"/>',
  merch: '<path d="M6 8h12l-1 12H7z" class="f"/><path d="M9 8a3 3 0 0 1 6 0"/>',
  deleted: '<circle cx="12" cy="12" r="8.5" class="d"/><path d="M9.5 9.5l5 5M14.5 9.5l-5 5"/>',
  profile: '<circle class="f" cx="12" cy="9" r="3.6"/><path d="M5 20a7 7 0 0 1 14 0"/>',
  look: '<path class="f" d="M12 3a9 9 0 1 0 0 18c1.5 0 1.8-1.3 1.2-2.4c-.7-1.2.1-2.6 1.5-2.6H17a4 4 0 0 0 4-4c0-5-4-9-9-9z"/><circle class="s" cx="8" cy="10" r="1.3"/><circle class="s" cx="12" cy="7" r="1.3"/><circle class="s" cx="16" cy="10" r="1.3"/>',
  sections: '<rect x="4" y="4.5" width="16" height="4" rx="2" class="f"/><rect x="4" y="10" width="16" height="4" rx="2"/><rect x="4" y="15.5" width="11" height="4" rx="2"/>',
  legal: '<path d="M7 3.5h7l4 4v13H7z"/><path d="M14 3.5v4h4"/><path d="M9.5 12h6M9.5 15h6M9.5 18h4"/>',
  newsletter: '<rect x="3.5" y="6" width="17" height="12" rx="2" class="f"/><path d="M4 7l8 6l8-6"/>',
  superfans: '<circle cx="12" cy="12" r="9" class="d"/><circle cx="12" cy="12" r="6"/><circle class="s" cx="12" cy="12" r="2.4"/>',
  promo: '<circle class="f" cx="9" cy="14" r="3.5"/><path d="M14 10.5a5 5 0 0 1 0 7M16.5 8a8.5 8.5 0 0 1 0 12"/><path d="M5 5.5l3 3"/>',
  team: '<circle cx="8" cy="10" r="3"/><circle cx="16" cy="10" r="3"/><circle class="f" cx="12" cy="15" r="3"/><path d="M3 20a5 5 0 0 1 6-3.6M21 20a5 5 0 0 0-6-3.6"/>',
  moon0: '<circle cx="12" cy="12" r="9"/>', moon1: '<circle cx="12" cy="12" r="9"/><path class="s" d="M12 3a9 9 0 0 1 0 18a5 9 0 0 0 0-18z"/>',
  cart: '<circle cx="12" cy="12" r="10"/><circle cx="7.4" cy="13.8" r="2.5"/><circle cx="12" cy="8.4" r="2.5"/><path class="s" d="M12 5.9a2.5 2.5 0 0 1 0 5z"/><circle class="s" cx="16.6" cy="13.8" r="2.5"/>',   // several things (moons) in one payment
  moon2: '<circle cx="12" cy="12" r="9"/><path class="s" d="M12 3a9 9 0 0 1 0 18z"/>', moon3: '<circle cx="12" cy="12" r="9"/><path class="s" d="M12 3a9 9 0 0 1 0 18a5 9 0 0 1 0-18z"/>',
  moon4: '<circle class="s" cx="12" cy="12" r="9"/>', moonme: '<circle cx="12" cy="12" r="9"/><circle class="s" cx="12" cy="12" r="4"/>',
  shop: '<circle cx="12" cy="12" r="8.5"/><circle class="f" cx="12" cy="12" r="5.5"/><path d="M12 9v6"/>',
  pass: '<path class="f" d="M4 7h16v3a2 2 0 0 0 0 4v3H4v-3a2 2 0 0 0 0-4z"/><path d="M14 7.5v9" class="d"/>',
  donations: '<path class="f" d="M12 19s-7-4.4-7-9.2A3.8 3.8 0 0 1 12 8a3.8 3.8 0 0 1 7 1.8C19 14.6 12 19 12 19z"/>',
  sales: '<path d="M4 18l5-5l3.5 3L20 7"/><circle class="s" cx="20" cy="7" r="1.6"/><path d="M4 21h16" class="d"/>',
  feedback: '<path class="f" d="M5 6h14a1.5 1.5 0 0 1 1.5 1.5v8A1.5 1.5 0 0 1 19 17h-8l-4 3v-3H5a1.5 1.5 0 0 1-1.5-1.5v-8A1.5 1.5 0 0 1 5 6z"/><path d="M8 10.5h8M8 13.5h5"/>',
  downloads: '<path d="M12 4v11M7.5 10.5L12 15l4.5-4.5"/><path class="f" d="M5 17a7 4 0 0 0 14 0"/>',
  visitors: '<path class="f" d="M2.5 12s3.5-6 9.5-6s9.5 6 9.5 6s-3.5 6-9.5 6s-9.5-6-9.5-6z"/><circle cx="12" cy="12" r="3"/>',
  qr: '<rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><circle class="s" cx="15" cy="15" r="1"/><circle class="s" cx="19" cy="15" r="1"/><circle class="s" cx="17" cy="17" r="1"/><circle class="s" cx="15" cy="19" r="1"/><circle class="s" cx="19" cy="19" r="1"/>',
  features: '<rect x="3.5" y="5" width="17" height="6" rx="3"/><circle class="s" cx="17.5" cy="8" r="1.8"/><rect x="3.5" y="13" width="17" height="6" rx="3" class="f"/><circle cx="6.5" cy="16" r="1.8"/>',
  email: '<path class="f" d="M12 4a5 5 0 0 1 5 5v4l2 3H5l2-3V9a5 5 0 0 1 5-5z"/><path d="M10 19a2 2 0 0 0 4 0"/>',
  payments: '<rect x="3" y="6" width="18" height="12" rx="2" class="f"/><path d="M3 10h18M6.5 14.5h4"/>',
  bot: '<path class="f" d="M12 3.5l7 2.5v5.5c0 4.5-3 7.5-7 9c-4-1.5-7-4.5-7-9V6z"/><path d="M9 12l2 2l4-4"/>',
  storage: '<ellipse cx="12" cy="6.5" rx="7" ry="2.5" class="f"/><path d="M5 6.5v11c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5v-11M5 12c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5"/>',
  password: '<circle class="f" cx="8" cy="12" r="4"/><path d="M12 12h8.5M17.5 12v3M20.5 12v2"/>',
  updates: '<circle class="f" cx="12" cy="12" r="3.2"/><path d="M19 12a7 7 0 1 1-2.05-4.95M19.2 4.4v3.4h-3.4"/>',
  address: '<circle cx="12" cy="12" r="9"/><path class="f" d="M12 3c3.2 3.2 3.2 14.8 0 18c-3.2-3.2-3.2-14.8 0-18z"/><path d="M3.5 12h17" class="d"/>',
  unfold: '<path d="M7 9l5-5 5 5M7 15l5 5 5-5"/>', fold: '<path d="M7 4l5 5 5-5M7 20l5-5 5 5"/>',
  /* the menu folded to a rail, and open again: a window with its side column, an arrow in or out */
  navin: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M9 4.5v15"/><path class="f" d="M3.5 6.5a2 2 0 0 1 2-2H9v15H5.5a2 2 0 0 1-2-2z"/><path d="M16 9.5l-2.5 2.5 2.5 2.5"/>',
  navout: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M9 4.5v15"/><path class="f" d="M3.5 6.5a2 2 0 0 1 2-2H9v15H5.5a2 2 0 0 1-2-2z"/><path d="M13.5 9.5l2.5 2.5-2.5 2.5"/>',
  search: '<circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5 5"/>', back: '<path d="M14.5 5.5L8 12l6.5 6.5"/>', next: '<path d="M9.5 5.5L16 12l-6.5 6.5"/>',
  eye: '<path d="M2.5 12s3.5-6 9.5-6s9.5 6 9.5 6s-3.5 6-9.5 6s-9.5-6-9.5-6z"/><circle cx="12" cy="12" r="2.6"/>', eyeoff: '<path d="M3 12s3.5-6 9-6c2 0 3.6.7 5 1.7M21 12s-3.5 6-9 6c-2 0-3.6-.7-5-1.7M4 20L20 4"/>',
  up: '<path d="M6 14l6-6l6 6"/>', down: '<path d="M6 10l6 6l6-6"/>',
  done: '<circle cx="12" cy="12" r="8.5"/><path d="M8.5 12.2l2.3 2.3l4.7-4.9"/>', todo: '<circle cx="12" cy="12" r="8.5" class="d"/>',
};
Object.assign(ADM_ART, {   // the Overview's lines about updates, small versions of the drawings above
  'upd-paused': '<circle class="s" cx="8" cy="12" r="5.5"/><circle cx="18.5" cy="12" r="3.8"/>',
  'upd-late': '<circle class="d" cx="15" cy="12" r="6.5"/><circle class="s" cx="9" cy="12" r="6.5"/>',
});
const admIc = (k, cls = '') => drawn('span.adm-ic' + cls, { 'aria-hidden': 'true' }, `<svg viewBox="0 0 24 24">${ADM_ART[k]}</svg>`);
const ADM_GROUPS = [
  ['', [['overview', 'Overview', 'What is live, what needs doing, and shortcuts.', 'Only you', 'start home status to do']]],
  ['Music', [['releases', 'Releases & playlists', 'Everything you uploaded: releases, playlists, loose tracks, covers and order.', 'Depends on each release', 'library tracks covers upload add music albums'],
    ['mixes', 'Mixes & press', 'SoundCloud, Mixcloud and YouTube links, and articles about you.', 'Everyone', 'media video article links'],
    ['live', 'Live dates', 'Upcoming and past gigs.', 'Everyone', 'gigs shows tour concerts'],
    ['merch', 'Merch', 'Things you sell elsewhere, with a link to the shop.', 'Everyone', 'shirts records posters'],
    ['deleted', 'Deleted tracks', 'What was deleted, when and why. The sync tool won’t bring them back.', 'Only you', 'removed log sync']]],
  ['Your page', [['profile', 'Profile', 'Your name, tagline, intro, bio and links: most of the text on your page.', 'Everyone', 'site artist name bio contact socials aliases genres'],
    ['look', 'Look', 'Design, colours, type and background of your page.', 'Everyone', 'theme colours colors preset accent font background picture grain design field signal flyer tape'],
    ['sections', 'Sections', 'The order of the sections on your home page, which of them show, and the “Why this page exists” page.', 'Everyone', 'why mycel form home order hide show menu music mixes live press merch bio'],
    ['legal', 'Legal page', 'The name and address the law asks for.', 'Everyone', 'impressum address privacy']]],
  ['People', [['newsletter', 'Newsletter', 'Fans who asked for news by email.', 'Only you', 'mailing list subscribers csv export'],
    ['superfans', 'Superfans', 'Who has the pass, and until when.', 'Only you', 'fans pass give free'],
    ['promo', 'Promo list', 'DJs, labels and press who get your promos and leave feedback.', 'Only you', 'promo pool contacts djs press radio csv'],
    ['team', 'Team', 'People who help you: their sign-in and what they may do.', 'Only you', 'roles rights members invite']]],
  ['Money', [['shop', 'Sell your music', 'Four steps from a price to an open shop. The site ticks them off itself.', 'Everyone, when it is open', 'prices sell shop cart tax receipt lossless buy sumup card apple google paypal payments sandbox live keys money'],
    ['pass', 'Superfan pass', 'The price and text of the 12-month pass, and the playlists it opens.', 'Everyone', 'superfan playlists price'],
    ['donations', 'Tips & donations', 'Two ways people can support you without buying.', 'Everyone', 'donate donation paypal.me ko-fi tip card amounts support'],
    ['sales', 'Sales', 'Orders and what came in.', 'Only you', 'orders revenue receipts refunds']]],
  ['Activity', [['feedback', 'Feedback', 'What listeners and your promo list wrote.', 'Only you', 'comments'],
    ['downloads', 'Downloads', 'Who downloaded what.', 'Only you', 'recent'],
    ['visitors', 'Visitors', 'Visits to your page, counted without cookies.', 'Only you', 'statistics analytics cloudflare'],
    ['qr', 'QR scans', 'How often your stickers were scanned.', 'Only you', 'stickers codes']]],
  ['Set-up', [['features', 'Features', 'Switch whole parts on or off: superfans, team, promo, chat, QR.', 'Only you', 'modules switch first steps admin menu folded groups'],
    ['address', 'Domain', 'Your site’s web address, and how to use a domain of your own.', 'Only you', 'address domain url link workers.dev custom name web'],
    ['email', 'Email & alerts', 'How the site writes to you and to others.', 'Only you', 'notifications resend ntfy push mail'],
    ['bot', 'Bot protection', 'Keeps spam out of your forms.', 'Only you', 'turnstile captcha spam key'],
    ['storage', 'Storage', 'How much space your music takes, and what it costs.', 'Only you', 'r2 cloudflare gb cost'],
    ['updates', 'Updates', 'Which version of Mycel your site runs, and what came with it.', 'Only you', 'version mycel new changes what is new release notes'],
    ['password', 'Password & sync key', 'Your admin password, the key of the laptop tool, and logging out.', 'Only you', 'logout sign out token key mycel.py laptop']]],
];
/* the menu folded into groups (B3c, the setting adm_menu): each group is one row with this drawing */
const ADM_GROUP_IC = { Music: 'releases', 'Your page': 'profile', People: 'team', Money: 'shop', Activity: 'feedback', 'Set-up': 'features' };
const ADM_OLD = { library: 'releases', media: 'mixes', pool: 'promo', list: 'newsletter', removed: 'deleted', settings: 'profile' };
const ADM_MOD = { promo: 'promo', team: 'team', qr: 'qr', superfans: 'superfan', pass: 'superfan' };   // admin pages that leave the menu with their feature (Chat has none of its own)
const ADM_SET = ['profile', 'look', 'sections', 'legal', 'donations', 'visitors', 'qr', 'features', 'address', 'email', 'bot', 'storage', 'password'];
const admPage = k => ADM_GROUPS.flatMap(g => g[1].map(p => ({ k: p[0], t: p[1], d: p[2], who: p[3], q: p[4], g: g[0] }))).find(p => p.k === k);
/* a quiet line that points to the page where the other half of something is: 'People → Superfans' as a link */
const admSee = (text, k) => { const p = admPage(k); return h('p.msg.adm-see', text, h('a', { href: '/admin/' + k }, `${p.g} → ${p.t}`), '.'); };

/* Tips & donations: two cards that say how the two differ, then each with its fields and, beside them, what people get */
const GIVE_AT = [[/(^|[/.])ko-fi\.com/i, 'Ko-fi'], [/(^|[/.])paypal\.(me|com)/i, 'PayPal'], [/(^|[/.])bandcamp\.com/i, 'Bandcamp'], [/(^|[/.])liberapay\.com/i, 'Liberapay'], [/(^|[/.])patreon\.com/i, 'Patreon']];
function supportPage(st) {
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches, plays = () => Math.max(0, parseInt(st.tip_after) || 0);
  const when = h('span'), kind = (ic, name, rows) => h('div.kind', h('div.kind-h', admIc(ic), h('b', name)), rows.map(([a, b]) => sellFact(a, b)));
  /* the tip: plain fields, and a small page that acts them out */
  let now = { ...tipOf(st) }, n = plays() || 5, on = plays() > 0, run = 0;
  const scene = h('div.scene.tip-scene'), act = h('div.tip-act');
  const drawScene = (at = n, card = true) => { const dots = Math.min(n, 12);
    setKids(scene, h('div.mini.mini-page', { 'aria-hidden': 'true' }, h('b', S.site.settings.artist), h('small', 'what a listener sees'), h('div.mini-lines', h('i'), h('i'), h('i'))),
      on && card && h('div.tip-live', { inert: true, 'aria-label': 'The card as listeners see it' }, tipCard(now)),
      h('div.tip-plays', { 'aria-hidden': 'true' }, I('play'), on && h('div.dots', Array.from({ length: dots }, (_, i) => h('i' + (i < Math.round(at / n * dots) ? '.on' : '')))), h('small', on ? `${at} of ${n} play${n === 1 ? '' : 's'}` : 'no card')));
    when.textContent = on ? `After ${n} play${n === 1 ? '' : 's'}` : 'Never: switched off'; };
  const play = () => { clearInterval(run); if (still) return drawScene(); const step = Math.max(1, Math.ceil(n / 12)); let at = 0; drawScene(0, false);
    run = setInterval(() => { if (!scene.isConnected) return clearInterval(run); at = Math.min(n, at + step); drawScene(at, at === n); if (at === n) clearInterval(run); }, Math.max(110, Math.min(350, 1500 / n))); };
  const live = () => { clearInterval(run); drawScene(); };
  const sw = h('input', { type: 'checkbox', checked: on }), num = h('input.price', { type: 'text', inputMode: 'numeric', value: String(n) });
  autoSave(num, st, 'tip_after', { get: () => sw.checked ? String(parseInt(num.value) || '') : '', check: v => !sw.checked || (/^\s*\d{1,4}\s*$/.test(num.value) && +v > 0) || 'Please type a number of plays, 1 or more.', back: () => { n = plays() || n; num.value = String(n); live(); }, say: v => v ? `Saved: after ${v} play${v === '1' ? '' : 's'}` : 'Saved: nobody is asked for a tip' });
  num.addEventListener('input', () => { n = Math.min(9999, Math.max(1, parseInt(num.value) || 1)); live(); });
  sw.onchange = () => { on = sw.checked; act.hidden = !on; live(); num.dispatchEvent(new Event('change', { bubbles: true })); };
  /* the words start as the standard ones; emptied, they are the standard ones again, and that is what is stored */
  const word = (el, k, key) => { el.maxLength = TIP.room[k]; el.value = now[k];
    autoSave(el, st, key, { get: () => { const v = el.value.replace(/\s+/g, ' ').trim(); return v === TIP[k] ? '' : v; }, after: () => { if (!el.value.trim()) { el.value = TIP[k]; now[k] = TIP[k]; live(); } } });
    el.addEventListener('input', () => { now[k] = el.value.trim() || TIP[k]; live(); }); return el; };
  const title = word(h('input', { type: 'text' }), 'title', 'tip_title'), text = word(h('textarea', { rows: 4 }), 'text', 'tip_text');
  const amts = [0, 1, 2].map(i => h('input.price', { type: 'text', inputMode: 'decimal', 'aria-label': `Amount ${i + 1} in euro` })), typed = () => amts.filter(a => a.value.trim()).map(a => toCents(a.value) || 0);
  const showAmts = () => amts.forEach((a, i) => { a.value = now.amounts[i] ? priceText(now.amounts[i]).replace(',00', '') : ''; }); showAmts();
  const sorted = () => [...new Set(typed())].sort((a, b) => a - b);
  for (const a of amts) { autoSave(a, st, 'tip_amounts', { get: () => { const v = sorted().join(','); return v === TIP.amounts.join(',') ? '' : v; }, check: () => typed().every(c => c >= TIP.min && c <= TIP.max) || `Each amount is from ${eurShort(TIP.min)} to ${eurShort(TIP.max)}.`, back: () => { now.amounts = tipOf(st).amounts; showAmts(); live(); },
      after: () => { now.amounts = tipOf(st).amounts; if (!amts.includes(document.activeElement)) showAmts(); live(); } });
    a.addEventListener('input', () => { const v = sorted().filter(c => c >= TIP.min && c <= TIP.max); now.amounts = v.length ? v : TIP.amounts; live(); }); }
  setKids(act, h('label.f.tip-n', h('span', 'After how many plays'), num), h('label.f', h('span', 'Headline'), title), h('label.f', h('span', 'Your words'), text),
    h('div.sell-fld', h('span.t-cap', 'Amounts, €'), h('div.tip-amts', amts)), h('p.msg', 'Listeners can always type an amount of their own. Empty a field to get the standard words or amounts back.'),
    h('button.btn.sm', { type: 'button', onclick: play }, I('play'), 'Play it'));
  act.hidden = !on; drawScene();
  /* the donation: a link of the artist's own, offered to someone outside the promo pool */
  const url = h('input', { type: 'text', inputMode: 'url', placeholder: 'https://', value: st.donation_url || '' }), note = h('textarea', { rows: 2, value: st.donation_note || '' }), hint = h('p.msg.give-hint'), pre = h('div.scene');
  const full = v => v && !/^[a-z][a-z0-9+.-]*:/i.test(v) ? 'https://' + v : v, fine = v => { try { const u = new URL(v); return /^https?:$/.test(u.protocol) && u.hostname.includes('.'); } catch { return false; } };
  const drawGive = () => { const v = full(url.value.trim()), good = fine(v), at = GIVE_AT.find(x => x[0].test(v))?.[1];
    hint.className = 'msg give-hint' + (v && !good ? ' err' : ''); hint.textContent = !v ? 'Empty: nobody is offered this.' : !good ? 'That does not look like a link yet.' : at ? `Opens ${at} in a new tab.` : 'Opens in a new tab.';
    setKids(pre, h('div.mini' + (good ? '' : '.gone'), { inert: true }, h('span.t-cap', 'On a promo release, after feedback'), h('b', 'Or download for a donation'), note.value.trim() && h('p', note.value.trim()), h('div.inline', h('span.btn.sm.solid', 'Donate', I('out')), h('span.btn.sm', 'I have donated, unlock')))); };
  autoSave(url, st, 'donation_url', { get: () => full(url.value.trim()), check: v => !v || fine(v) || 'That does not look like a link. It starts with https://', back: drawGive, after: () => { if (document.activeElement !== url) url.value = st.donation_url; drawGive(); } });
  autoSave(note, st, 'donation_note', { get: () => note.value.trim() }); url.addEventListener('input', drawGive); note.addEventListener('input', drawGive); drawGive();
  return [h('div.kinds', kind('shop', 'A tip', [['Who', 'Any listener'], ['When', when], ['Paid through', payBy().map(x => PAYER[x]).join(' or ')], ['In Sales', 'Yes']]),
      kind('donations', 'A donation', [['Who', 'Not in your promo pool'], ['When', 'They want a promo download'], ['Paid through', 'Your own link'], ['In Sales', 'No, the site can’t see it']])),
    section('Ask for a tip', { about: 'A small card in the corner after a few plays. It shows once, then not again for 30 days, and only while the shop is open.' },
      st.shop !== 'on' && h('p.msg.sell-warn', h('b', st.shop === 'admin' ? 'The shop is open for you only, so only you see the card.' : 'The shop is closed, so nobody sees the card yet.'), ' ', h('a', { href: '/admin/shop' }, 'Sell your music'), ' is where it opens.'),
      h('label.check.tip-sw', sw, h('span', 'Ask listeners for a tip')), h('div.sell-pair', act, scene)),
    section('Download for a donation', { about: 'Someone outside your promo pool can unlock a promo release after following your link. The site trusts their word: it does not see whether they paid.' },
      h('div.sell-pair', h('div', h('label.f', h('span', 'Your donation link'), url), hint, h('label.f', h('span', 'Your words beside the button'), note)), pre))];
}

/* quiet: a redraw after a saved setting (it runs inside a save, so it must not wait for the saves) */
async function viewAdmin(tab, quiet) {
  let at = location.pathname;
  if (!quiet) await S.saves;
  const app = $('#app'); document.title = 'Admin – ' + S.site.settings.artist;
  if (!S.site.admin && S.site.member) return viewTeamHome();
  if (!S.site.admin) {
    const setup = S.site.setup, pw = h('input', { type: 'password', autocomplete: setup ? 'new-password' : 'current-password', required: true, minLength: setup ? 8 : 1 }), msg = h('div.msg.err');
    /* for password managers only: with a name beside it they save the password without asking for one. It is never sent; the password alone signs in */
    const user = h('input.hp', { type: 'text', name: 'username', autocomplete: 'username', value: 'admin', readOnly: true, tabIndex: -1, 'aria-hidden': 'true' });
    return app.replaceChildren(h('div.wrap', h('form.panel.narrow', { onsubmit: async e => { e.preventDefault(); try { await api(setup ? 'setup' : 'login', { password: pw.value }); await loadSite(); route(); } catch (er) { msg.textContent = er.message; } } },
      h('h4', setup ? 'First run — choose an admin password' : 'Admin'), user, h('label.f', h('span', 'Password'), pw), h('button.btn.solid', { type: 'submit' }, setup ? 'Set password' : 'Log in'), msg),
      !setup && h('div.panel.narrow.mt-4', h('h4', 'Team'), signinRequest())));
  }
  const d = await api('admin/all');
  /* /admin itself is the Overview, and on a phone the list of pages; an old tab's address leads to its new page */
  const groups = ADM_GROUPS.map(([g, ps]) => [g, ps.filter(p => !ADM_MOD[p[0]] || modOn(ADM_MOD[p[0]]))]), bare = !tab;
  if (tab === 'payments') { S.sellAt = 2; tab = 'shop'; }   // Payments was a page of its own: it is the Payments step of Sell your music
  tab = ADM_OLD[tab] || tab || 'overview';
  if (!groups.some(g => g[1].some(p => p[0] === tab))) tab = 'overview';
  const want = bare ? '/admin' : '/admin/' + tab;
  if (at.replace(/\/$/, '') !== want) { if (location.pathname === at) history.replaceState(history.state, '', want); at = want; }
  const body = h('div');
  const add = (...k) => body.append(...k.flat(9).filter(x => x != null && x !== false && x !== ''));
  const again = () => viewAdmin(tab);
  /* redraw after a saved setting that changes the rest of the page; the field keeps its focus */
  const redraw = key => async () => { const had = document.activeElement?.dataset?.set, y = scrollY; if (!app.contains(body)) return; await viewAdmin(tab, true);
    scrollTo({ top: y, behavior: 'instant' }); $(`#app [data-set="${had || key}"]`)?.focus({ preventScroll: true }); };
  const del = (path, what) => async () => { if (!what || await sure(`Delete ${what}?`)) { await api(path, undefined, 'DELETE'); again(); } };
  const inp = (ph, type = 'text') => h('input', { type, placeholder: ph });

  if (tab === 'releases') {
    const { by } = r2Shares(d.tracks, S.site.playlists);   // the same numbers as Settings → Storage: each track counted once
    const libSize = p => { const x = by.get(p.slug); return !p.count ? [] : !x?.size ? ['no extra storage'] : [r2GB(x.size), x.n < p.count && `${p.count - x.n} counted elsewhere`]; };
    const mk = kind => async () => { const p = await api('admin/playlist', { title: kind === 'release' ? 'New release' : 'New playlist', kind }); S.edit = true; go('/p/' + p.slug); };
    const ctx = { title: 'Library', artist: S.site.settings.artist, href: '/admin/releases' };
    const lp = { tracks: d.tracks, artist: S.site.settings.artist, can_download: false };
    add(
      section('Playlists & releases', { n: S.site.playlists.length, about: 'A release is a record: a single, EP or album, with its date, label and cover. A mix or live set is one long recording with a tracklist; your home page lists it under “Mixes & Live”. A playlist is anything else: sketches, a set of tracks for one person, a selection. All start private; in each one’s editor you choose who can see it and whether it can be downloaded.',
        acts: [h('button.btn.sm.solid', { type: 'button', onclick: () => upOpen() }, I('plus'), 'Add music'), h('button.btn.sm', { onclick: mk('playlist') }, I('plus'), 'New playlist'), h('button.btn.sm', { onclick: mk('release') }, I('plus'), 'New release')] },
      h('div.list.cols.cols-lib', S.site.playlists.map(p => h('div', h('img', { src: coverOf(p, true), 'data-art': p.cover ? null : (p.title || p.id), width: 40, height: 40, alt: '' }),
        h('a.g', { href: '/p/' + p.slug }, h('b', p.title), metaCols([p.kind, p.visibility, 'downloads ' + p.download, nn(p.count), ...libSize(p)])),
        h('button.btn.sm', { onclick: () => { S.edit = true; go('/p/' + p.slug); } }, 'Edit')))), !S.site.playlists.length && h('p.empty', 'Nothing here yet. Add music makes your first release from your files.')),
      modOn('superfan') && admSee('Which playlists the superfan pass opens is in ', 'pass'),
      section('Covers', {}, coverBatch(S.site.playlists, again)),
      section('All tracks', { n: d.tracks.length, acts: [h('button.btn.sm', { type: 'button', onclick: () => upOpen() }, I('plus'), 'Add music')], about: 'Drag files or a folder anywhere onto this page, or use Add music.' },
      h('div.tracks', d.tracks.map((t, i) => { const r = trackRow(t, i, lp, ctx, { edit: true, remove: () => delTrack(t, again) }); r.querySelector('.grip').remove(); r.classList.add('lib');
        r.querySelector('.tt').append(h('i', t.appears.length ? 'In: ' + t.appears.map(a => a.title).join(', ') : 'Not in any playlist')); return r; }))));
    if (d.tracks.some(t => t.status === 'processing')) setTimeout(() => location.pathname.startsWith('/admin') && again(), 2000);
  }

  if (tab === 'promo') {
    const ta = h('textarea', { placeholder: 'Paste email addresses — one per line.\nName <email@example.com> works too.' }), role = inp('Group / role (optional) — e.g. DJ, press');
    const req = d.contacts.filter(c => c.status === 'requested').length;
    add(section('Add to promo pool', { form: true, about: 'DJs, radio and press who get your music early. On a release whose Downloads are set to “Promo pool”, they can download it once they have left feedback. People can also apply on your home page (“Apply for promos”); they appear below as “wants in”, and you decide.' }, ta, h('div.inline.mt-2', role,
      h('button.btn.solid', { onclick: async () => { const r = await api('admin/contacts', { text: ta.value, role: role.value }); toast(`${r.added} added`); again(); } }, 'Add'))),
      section('Contacts', { n: d.contacts.length, hot: req ? `${req} waiting` : null, acts: h('a.btn.sm', { href: '/api/admin/contacts.csv' }, 'Export CSV') },
      h('div.list', d.contacts.map(c => {
        const sel = select({ 'aria-label': `Status of ${c.email}`, onchange: async () => { await api('admin/contact', { email: c.email, status: sel.value }); toast('Saved'); again(); } }, ['promo', 'requested', 'donor', 'blocked']);
        sel.value = c.status;
        return h('div', h('div.g', h('b', c.email, c.status === 'requested' && h('span.tag.hot', 'wants in')), h('small', [c.name, c.role, c.note].filter(Boolean).join(' · '))), sel,
          h('button.ic', { onclick: del('admin/contact?email=' + encodeURIComponent(c.email), c.email) }, I('close')));
      })), !d.contacts.length ? h('p.empty', 'Nobody yet. Paste addresses above, or wait for people to apply on your home page.')
        : h('p.msg', 'Status: promo is in the pool; requested has applied and waits for you; donor unlocked a download with a donation; blocked can no longer download.')));
  }

  if (tab === 'feedback' || tab === 'downloads') {
    add(tab === 'feedback' ? section('Feedback', { n: d.feedback.length + (d.feedback_more ? '+' : ''), about: (d.feedback_more ? 'The newest 300 are shown here; Export CSV has all of it. ' : '') + 'What people write in the feedback box on a release page, with the moment in the track if they picked one. Promo pool members leave it before they can download; anyone else can too (marked “outsider”).', acts: h('a.btn.sm', { href: '/api/admin/feedback.csv' }, 'Export CSV') },
      h('div.list', d.feedback.map(f => h('div', h('div.g', h('b', f.name || f.email, h('span.tag', { owner: 'you', member: 'team', fan: 'superfan', guest: 'private link' }[f.who_kind] || f.status || 'outsider')),
        h('small', [f.email, f.playlist || 'deleted playlist', f.track && (f.track + (f.at != null ? ' @ ' + fmtTime(f.at) : '')), stamp(f.created)].filter(Boolean).join(' · ')), h('p.fb', f.text)),
        h('button.ic', { onclick: del('admin/feedback/' + f.id, 'this feedback') }, I('close'))))),
      !d.feedback.length && h('p.empty', 'No feedback yet. It arrives once you send promo links or share a release.'))
      : section('Recent downloads', { n: d.downloads.length, about: d.downloads.length ? 'The last 200: which track or release, the format, and who, where the site knows it.' : null },
      h('div.list', d.downloads.map(x => h('div', h('div.g', h('b', x.track || (x.track_id === '*' ? 'Whole release (.zip)' : 'Unlock')), h('small', `${x.playlist || ''} · ${x.fmt || '—'} · ${x.email || x.via} · ${stamp(x.created)}`))))),
      !d.downloads.length && h('p.empty', 'No downloads yet. Downloads are off until you switch them on for a release, in its editor.')));
  }

  if (tab === 'live') {
    const f = { date: inp('Date — e.g. 14 March 2027'), city: inp('City, country'), venue: inp('Venue / event'), url: inp('Ticket or info link (optional)'), note: inp('Note — e.g. live, b2b… (optional)') };
    const dateNote = dateField(f.date, '', () => {}), msg = h('div.msg'); let editing = null;   // the site's own date field, as in Media: any common way of writing a date
    const btn = h('button.btn.solid', { onclick: async () => {
      const r = readDate(f.date.value);
      if (!f.date.value.trim() || r.iso == null || r.iso.length < 10) {
        if (f.date.value.trim() && r.iso == null) dateNote.check();
        else { msg.className = 'msg err'; msg.textContent = f.date.value.trim() ? 'A date needs the day too, e.g. 14 March 2027.' : 'Type the date first.'; }
        return f.date.focus();
      }
      btn.disabled = true; msg.className = 'msg'; msg.textContent = 'Saving…';
      try { await api('admin/show', { id: editing, ...Object.fromEntries(Object.entries(f).map(([k, el]) => [k, el.value.trim()])), date: r.iso }); await loadSite(); again(); }
      catch (e) { btn.disabled = false; msg.className = 'msg err'; msg.textContent = e.message; }
    } }, 'Add date');
    const cancel = h('button.btn', { type: 'button', hidden: true, onclick: () => again() }, 'Cancel');
    const fill = s => { editing = s.id; for (const k in f) f[k].value = s[k] || ''; f.date.value = dateWords(s.date); f.date.removeAttribute('aria-invalid'); dateNote.hidden = true;
      btn.textContent = 'Save changes'; cancel.hidden = false; msg.textContent = ''; window.scrollTo(0, 0); };
    const today = new Date().toISOString().slice(0, 10), next = d.shows.filter(s => s.date >= today).length;
    add(section('Add a date', { about: 'Gigs, DJ sets and other dates. They show on your home page under Live: upcoming ones first, past ones folded away under “Past dates”, split by the date on their own.', form: true },
      h('div.three', f.date, f.city, f.venue), dateNote, h('div.two.mt-3', f.url, f.note), h('div.actions', btn, cancel), msg),
      section('Dates', { n: d.shows.length, about: d.shows.length ? `${next} upcoming, ${d.shows.length - next} past.` : null },
      d.shows.length ? h('div.list', d.shows.map(s => h('div', h('div.g', h('b', `${fmtDate(s.date)} — ${s.city}`), h('small', [s.venue, s.note, s.url].filter(Boolean).join(' · ') || 'no venue or link')),
        h('button.btn.sm', { onclick: () => fill(s) }, 'Edit'), h('button.ic', { title: 'Remove', onclick: del('admin/show/' + s.id, 'this date') }, I('close')))))
        : h('p.empty', 'No dates yet. Add one above and it appears on your home page.')));
  }

  if (tab === 'newsletter') {
    const got = await api('admin/subscribers'), subs = got.rows;   // the newest 500; the counts are of everybody
    const n = st => got.by[st] || 0;
    add(section('Subscribers', { n: got.total, about: 'People sign up with the form on your home page and confirm with a link sent by email. The site does not send newsletters itself: Export CSV gives you the confirmed people, each with their own unsubscribe link, for your mail program or newsletter service. Put that link in every newsletter.',
      acts: h('a.btn.sm', { href: '/api/admin/subscribers.csv' }, 'Export CSV') },
      !d.notify?.mail && checkList(checkRow(false, '', 'Sign-ups can’t be confirmed yet', ['Until email works, new sign-ups are kept as “added before emails were set up”. ', ...mailHow()])),
      subs.length > 0 && h('p.msg', [`${n('confirmed')} confirmed`, n('pending') && `${n('pending')} waiting for confirmation`, n('unconfirmed') && `${n('unconfirmed')} added before emails were set up`, n('unsubscribed') && `${n('unsubscribed')} unsubscribed`].filter(Boolean).join(' · ')),
      got.total > subs.length && h('p.msg', `The newest ${subs.length} are shown here. Export CSV has the confirmed people among all ${got.total}.`),
      h('div.list', subs.map(x => h('div', h('div.g', h('b', x.email), h('small', `${x.status} · ${stamp(x.created)}${x.confirmed ? ' · confirmed ' + stamp(x.confirmed) : ''}`)),
        h('button.ic', { title: 'Remove', onclick: async () => { if (await sure(`Remove ${x.email}?`, 'They stop getting the mailing list.', 'Remove')) { await api('admin/subscriber?email=' + encodeURIComponent(x.email), undefined, 'DELETE'); again(); } } }, I('close'))))),
      !subs.length && h('p.empty', 'No subscribers yet. The sign-up form is on your home page, under Mailing list.')));
  }

  if (tab === 'mixes') {
    const media = S.site.media || [];
    const f = { url: inp('Link — YouTube, SoundCloud, Mixcloud, or an article'), title: inp('Title (filled in automatically if empty)'),
      by: inp('By / outlet — e.g. Secret Thirteen, The Quietus'), date: inp('Date — ' + DATE_PH) }, dateNote = dateField(f.date, '', () => {});
    const kind = select({ 'aria-label': 'Kind' }, [['listen', 'Mix / live / video'], ['press', 'Press / article']]);
    // pasting a link picks the kind: links that play here (SoundCloud, YouTube, Mixcloud) are mixes, others press
    f.url.addEventListener('input', () => { const u = f.url.value.trim(); if (/^https?:\/\//.test(u)) kind.value = /(soundcloud\.com|youtube\.com|youtu\.be|mixcloud\.com)\//i.test(u) ? 'listen' : 'press'; });
    const artist = select({ 'aria-label': 'Artist' }, [...new Set([...namesOf(S.site.settings), ...media.map(m => m.artist).filter(Boolean)])]);
    const msg = h('div.msg'); let editing = null;
    const btn = h('button.btn.solid', { onclick: async () => {
      const date = readDate(f.date.value).iso;
      if (date == null) { dateNote.check(); return f.date.focus(); }
      msg.className = 'msg'; msg.textContent = 'Saving…';
      try {
        await api('admin/media', { id: editing, keep_thumb: !!editing, kind: kind.value, artist: artist.value, ...Object.fromEntries(Object.entries(f).map(([k, el]) => [k, el.value])), date });
        await loadSite(); again();
      } catch (e) { msg.className = 'msg err'; msg.textContent = e.message; }
    } }, 'Add');
    const fill = m => { editing = m.id; for (const k in f) f[k].value = m[k] || ''; f.date.value = dateWords(readDate(m.date).iso ?? m.date); f.date.removeAttribute('aria-invalid'); dateNote.hidden = true; kind.value = m.kind; artist.value = m.artist || ART(); btn.textContent = 'Save changes'; window.scrollTo(0, 0); };
    const own = S.site.playlists.filter(p => p.kind === 'mix').map(p => h('div',   // uploaded here: edited in the mix's own editor
      h('img.fit', { src: coverOf(p, true), 'data-art': p.cover ? null : (p.title || p.id), width: 40, height: 40, alt: '' }),
      h('div.g', h('b', p.title), h('small', [fmtDate(p.date), 'on this site', p.visibility].filter(Boolean).join(' · '))),
      h('a.btn.sm', { href: '/p/' + p.slug }, 'Open'), h('button.btn.sm', { onclick: () => { S.edit = true; go('/p/' + p.slug); } }, 'Edit')));
    const list = k => media.filter(m => m.kind === k).map(m => h('div',
      m.thumb ? h('img.fit', { src: m.thumb, width: 40, height: 40, alt: '' }) : null,
      h('div.g', h('b', m.title, m.artist && m.artist !== ART() && h('span.tag', m.artist)), h('small', [fmtDate(m.date), m.by, PROVIDER[m.provider] || 'link'].filter(Boolean).join(' · '))),
      h('a.btn.sm', { href: m.url, target: '_blank', rel: 'noopener' }, 'Open', I('out')), h('button.btn.sm', { onclick: () => fill(m) }, 'Edit'),
      h('button.ic', { onclick: async () => { if (await sure(`Remove “${m.title}”?`, null, 'Remove')) { await api('admin/media/' + m.id, undefined, 'DELETE'); await loadSite(); again(); } } }, I('close'))));
    add(section('Add a mix, video or article', { about: 'YouTube, SoundCloud and Mixcloud links play in the site’s own player bar (one thing at a time). Anything else is listed under Press as a link.', form: true }, f.url, h('div.two.mt-3', f.title, f.by), h('div.mt-3', f.date), dateNote, h('div.two.mt-3', kind, artist),
      h('div.actions', btn), msg),
      ...[['Mixes & Live', 'listen', 'No mixes yet. Paste a link above, or upload a mix you recorded with Add music.'], ['Press', 'press', 'No articles yet.']].map(([t, k, none]) => { const l = [...(k === 'listen' ? own : []), ...list(k)];
        return section(t, { n: l.length, ...(k === 'listen' ? { about: 'Everything your home page lists under “Mixes & Live”. First the mixes and live sets you uploaded here, then the ones you linked from SoundCloud, Mixcloud or YouTube. On your home page they are one list, the newest first.', acts: [h('button.btn.sm', { type: 'button', onclick: () => upOpen() }, I('plus'), 'Upload a mix')] } : {}) }, l.length ? h('div.list', l) : h('p.empty', none)); }));
  }

  if (tab === 'merch') {
    const f = { title: inp('Name — e.g. Tour shirt'), price: inp('Price — e.g. €25'), url: inp('Shop link (optional)') };
    let file = null, editing = null;   // editing: the item whose fields are in the form
    // the picture: chosen with the site's own button and shown at once, as it will look (square, like a cover)
    const prev = h('img.fit.merch-prev', { width: 64, height: 64, alt: '' }), picNote = h('small.mut');
    const showPic = () => {
      prev.src = file ? URL.createObjectURL(file) : editing?.image ? cover(editing.image, true) : art(f.title.value || 'Merch');
      picNote.textContent = file ? file.name : editing?.image ? 'The picture you added. Choose another to replace it.' : 'No picture yet. Square works best; others are cropped to a square.';
    };
    const pick = h('input', { type: 'file', accept: 'image/*', hidden: true, onchange: () => { file = pick.files[0] || file; showPic(); } });
    f.title.addEventListener('input', () => { if (!file && !editing?.image) showPic(); });
    const msg = h('div.msg'), cancel = h('button.btn', { type: 'button', hidden: true, onclick: () => again() }, 'Cancel');
    const btn = h('button.btn.solid', { onclick: async () => {
      if (!f.title.value.trim()) { msg.className = 'msg err'; msg.textContent = 'Give the item a name.'; return f.title.focus(); }
      btn.disabled = true; msg.className = 'msg'; msg.textContent = file ? 'Saving and uploading the picture…' : 'Saving…';
      try {
        const r = await api('admin/merch', { id: editing?.id, ...Object.fromEntries(Object.entries(f).map(([k, el]) => [k, el.value.trim()])) });
        if (file) await uploadCover('merch', r.id, file);
        await loadSite(); again();
      } catch (e) { btn.disabled = false; msg.className = 'msg err'; msg.textContent = e.message; }
    } }, 'Add item');
    const fill = m => { editing = m; file = null; for (const k in f) f[k].value = m[k] || ''; btn.textContent = 'Save changes'; cancel.hidden = false; msg.textContent = ''; showPic(); window.scrollTo(0, 0); };
    showPic();
    add(section('Add an item', { about: 'Shirts, records, posters: things you sell somewhere else. They show on your home page under Merch, with picture, name and price, and each one links to its shop. Without a link it is only shown. (Your music is sold in Money → Shop.)', form: true },
      h('div.merch-pic', prev, h('div', h('button.btn.sm', { type: 'button', onclick: () => pick.click() }, 'Choose a picture'), picNote), pick),
      h('div.three.mt-3', f.title, f.price, f.url), h('div.actions', btn, cancel), msg),
      section('Items', { n: d.merch.length },
      d.merch.length ? h('div.list', d.merch.map(m => h('div', h('img.fit', { src: cover(m.image, true) || art(m.title), width: 40, height: 40, alt: '' }),
        h('div.g', h('b', m.title), h('small', [m.price, m.url || 'no shop link'].filter(Boolean).join(' · '))),
        m.url && h('a.btn.sm', { href: m.url, target: '_blank', rel: 'noopener' }, 'Open', I('out')), h('button.btn.sm', { onclick: () => fill(m) }, 'Edit'),
        h('button.ic', { title: 'Remove', onclick: del('admin/merch/' + m.id, m.title) }, I('close')))))
        : h('p.empty', 'No items yet. Add one above and it appears on your home page.')));
  }

  if (tab === 'deleted') {   // the log of deleted tracks; the sync skips everything listed here
    const rm = await api('admin/removed');
    add(section('Deleted tracks', { n: rm.length, about: 'Tracks you deleted. The laptop sync tool never uploads these files again (same audio or same file path); “Allow again” lets it pick a file up once more. In Add music it is different: choosing one of these files there yourself uploads it again.' },
      h('div.list', rm.map(r => h('div', h('div.g', h('b', r.title || '(untitled)'), h('small', [fmtDate(new Date(r.removed * 1000).toISOString()), r.reason, r.path].filter(Boolean).join(' · '))),
        h('button.btn.sm', { onclick: async () => { await api('admin/removed/' + r.id, undefined, 'DELETE'); toast('The sync may upload it again'); again(); } }, 'Allow again')))),
      !rm.length && h('p.empty', 'Nothing deleted yet.')));
  }

  if (tab === 'team') {   // people with their own sign-in: what they may share
    const t = await api('admin/team');
    const invite = async u => {
      const r = await api(`admin/team/${u.id}/invite`, {});
      await navigator.clipboard.writeText(r.link).catch(() => {});
      toast(r.sent ? `Sign-in link mailed to ${u.email} (and copied)` : 'Sign-in link copied — send it to them');
    };
    const name = inp('Name, e.g. Maya'), email = inp('Email', 'email'), role = select({ 'aria-label': 'Role' }, t.roles);
    const roleHint = h('p.mut'), picked = new Set(), picks = h('div.add-rels');
    /* which releases, in the same step as the role: what the role gives is said, the rest can be ticked for them alone */
    const showRole = () => { const R = t.role_rights.find(r => r.name === role.value), via = viaRole(t, R), n = via.size, rest = closedOf(t).filter(pl => !via.has(pl.id));
      roleHint.textContent = !R ? '' : !R.rights.listen ? `The ${role.value} role may not open releases yet (Roles, below).` : R.all ? `As ${role.value} they can open everything unreleased, also what you add later.`
        : n ? `As ${role.value} they can open ${n} release${n > 1 ? 's' : ''} (set in Roles, below).` : `The ${role.value} role has no releases of its own yet (Roles, below).`;
      for (const id of [...picked]) if (!rest.some(pl => pl.id === id)) picked.delete(id);
      picks.replaceChildren(...(R && R.rights.listen && !R.all ? [h('div.acc-h', h('b', 'Which releases?'), h('small', rest.length ? (n ? 'On top of the role, for them alone.' : 'Tick what they may open. Public releases need no tick.') : '')),
        rest.length ? relTicks(rest, picked, (id, on) => on ? picked.add(id) : picked.delete(id)) : h('p.mut', closedOf(t).length ? 'The role already gives everything that is not public.' : 'Nothing unreleased yet: public releases need no tick.')] : [])); };
    role.onchange = showRole; showRole();
    /* no mail went out (the site has no mail set up, Set-up → Email & alerts): said plainly, with the link to send by hand */
    const handOver = (who, link) => { openModal(h('div.dlg', h('h2', `${who} is on your team`),
      h('p.dlg-lead', 'No email went out: this site has no mail set up yet. Send them this sign-in link yourself, by message or mail. It works once, for 7 days.'),
      h('div.inline', h('input.copy-link', { type: 'text', readOnly: true, value: link, 'aria-label': 'Sign-in link', onfocus: e => e.target.select() }),
        h('button.btn.solid', { type: 'button', onclick: e => copyText(link, 'Link', e.currentTarget) }, 'Copy link')),
      h('p.msg', 'To have links mailed by the site, set up mail under ', h('a', { href: '/admin/email', onclick: () => closeModal() }, 'Set-up → Email & alerts'), '.'),
      h('div.dlg-btns', h('button.btn', { type: 'button', onclick: () => closeModal() }, 'Done'))));
      $('#modal .sheet').classList.add('sheet-dlg'); };
    const remove = async u => {   // the links they made outlive them unless you say otherwise
      let q = '';
      if (u.links) { const r = await ask({ title: `Remove ${u.name}?`, lead: `They are signed out at once. They made ${u.links} link${u.links > 1 ? 's' : ''} to your releases: keep ${u.links > 1 ? 'those' : 'it'} working, or take ${u.links > 1 ? 'them' : 'it'} back too?`,
        buttons: [{ label: u.links > 1 ? 'Remove, keep their links' : 'Remove, keep their link', value: 'keep' }, { label: u.links > 1 ? 'Remove and take the links back' : 'Remove and take the link back', value: 'take', solid: true }] });
        if (!r) return; if (r === 'take') q = '?links=1'; }
      else if (!await sure(`Remove ${u.name} from the team?`, 'They are signed out at once.', 'Remove')) return;
      try { await api('admin/team/' + u.id + q, undefined, 'DELETE'); again(); } catch (e) { toast(e.message); }
    };
    add(section('Team', { n: t.users.length, about: 'People who help you. Each has one role and signs in with their email: a one-time link by mail, no password, and they stay signed in for 90 days. What they can open comes from their role, plus anything you give just to them. They can’t change anything else.' },
      h('div.list', t.users.map(u => { const R = t.role_rights.find(r => r.name === u.role), sum = h('small.person-sum');
        const counted = n => sum.replaceChildren(h('span.role-dot', { style: `--pc:${R?.color || 'var(--mut)'}` }), R?.all && R.rights.listen ? `${u.role} · everything unreleased` : `${u.role} · ${n} unreleased`);
        const acc = personAccess(u, t, counted);
        return h('div.person',
        h('div.person-top', avatarEl(u.name, R?.color || u.color),
          h('div.g', h('b', u.name), sum, h('small', `${u.email} · ${u.last ? 'last sign-in ' + ago(u.last) : 'not signed in yet'}`)),
          h('button.btn.sm', { onclick: () => invite(u) }, 'Sign-in link'),
          h('button.btn.sm.danger', { onclick: () => remove(u) }, 'Remove')),
        h('details.person-more', { open: (S.teamOpen ||= new Set()).has(u.id), ontoggle: e => e.target.open ? S.teamOpen.add(u.id) : S.teamOpen.delete(u.id) },
          h('summary', 'Role and releases'),
          h('div.person-edit',
            h('label.person-role', h('span.t-cap', 'Role'), select({ 'aria-label': `Role of ${u.name}`, value: u.role, onchange: async e => { try { await api('admin/team/' + u.id, { role: e.target.value }); toast('Saved'); again(); } catch (x) { toast(x.message); } } }, t.roles)),
            acc))); })),
      subSection('Add someone', h('div.two', name, email), h('div.inline.mt-3', h('span.t-cap', 'Role'), role), roleHint, picks,
        h('div.actions.mt-3', h('button.btn.solid', { onclick: async () => {
          try { const who = name.value.trim(), r = await api('admin/team', { name: name.value, email: email.value, role: role.value });
            for (const id of picked) await api('admin/access', { playlist: id, user: r.id, on: true });
            if (r.sent) toast(`Added — the sign-in link is mailed to ${email.value.trim()}`); else handOver(who, r.link);
            again(); }
          catch (e) { toast(e.message); } } }, 'Add & invite')))),
      rolesPanel(t, again, del, inp));
  }

  if (['shop', 'payments', 'pass', 'superfans', 'sales'].includes(tab)) {
    const sh = await api('admin/shop'), st = sh.settings, rd = sh.ready; let base = +st.shop_track_price || 0;
    /* the two ways to take money. keys: what each provider says about the ones this site has (PayPal's word for word) */
    const KEYS = { paypal: { live: ['PAYPAL_CLIENT_ID', 'PAYPAL_SECRET'], sandbox: ['PAYPAL_SANDBOX_CLIENT_ID', 'PAYPAL_SANDBOX_SECRET'] }, sumup: { live: ['SUMUP_API_KEY', 'SUMUP_MERCHANT_CODE'], sandbox: ['SUMUP_SANDBOX_API_KEY', 'SUMUP_SANDBOX_MERCHANT_CODE'] } };
    const keysOf = (by, m) => ((by === 'sumup' ? rd.sumup : rd.keys) || {})[m] || 'missing', joined = (by, m) => keysOf(by, m) === 'ok', hintOf = k => /\((.+)\)/.exec(k)?.[1] || '';
    const waysNow = ['sumup', 'paypal'].filter(by => (rd.by || []).includes(by)), feeBy = waysNow.length ? waysNow : ['sumup', 'paypal'];   // whose fee the prices are shown with: before anything is connected, both
    const keyRow = (by, m) => { const k = keysOf(by, m), who = PAYER[by];
      return checkRow(joined(by, m), `Play money: ${who} accepts the test keys`,
        k.startsWith('missing') ? `Play money is not connected to ${who} yet` : k === 'unreachable' ? `${who} could not be reached just now to check the test keys` : `${who} does not accept the test keys${hintOf(k) ? ` (${hintOf(k)})` : ''}`,
        k === 'unreachable' ? 'This page checks again each time you open it.' : k.startsWith('missing') ? `It needs two values from ${who}, saved in Cloudflare. The steps are below.` : `Copy both from ${who} again and save them over the old ones, as in the steps below.`); };
    /* the way to the keys, one click per step: it was one sentence once, and a pilot artist with a new PayPal business
       account could not find the keys (the developer site has its own Dashboard) nor the place for them in Cloudflare */
    const toPage = (text, url) => h('a.btn.sm', { href: url, target: '_blank', rel: 'noopener' }, text, I('out'));
    const keyName = n => h('button.btn.sm.sell-copy', { type: 'button', title: 'Copy this name', onclick: e => copyText(n, n, e.currentTarget) }, h('code', n), 'Copy name');
    const ppSteps = m => { const live = m === 'live', mode = live ? 'Live' : 'Sandbox';
      return [
        howStep('Open PayPal’s developer site and log in', 'With your PayPal business account, the same login as on paypal.com. The developer site is where PayPal keeps the keys for websites.', toPage('Open PayPal’s developer site', 'https://developer.paypal.com/')),
        howStep('Open Dashboard →\u00a0Apps & Credentials', 'Dashboard is at the top of the page; Apps & Credentials is then in the menu on the left.'),
        howStep(`Switch to ${mode}`, `The switch is at the top left, under the PayPal logo. ${live ? 'Real money needs Live.' : 'Play money needs Sandbox; the page then says “Viewing sandbox API credentials”.'}`),
        howStep(live ? 'Open an app in the list, or make one' : 'Find “Default Application” in the list', `${live ? 'If the list is empty, press Create App and give it a name, for example your artist name.' : 'PayPal makes it for you. If the list is empty, press Create App and give it any name.'} Its Client ID and its Secret are the two keys. Leave that page open.`)]; };
    const cfSteps = (m, names) => [
      ...cfOpenSteps(toPage('Open Cloudflare', 'https://dash.cloudflare.com/')),
      howStep('Add PayPal’s Client ID as a secret', ['Choose the type “Secret”. Paste this name exactly as it is, and PayPal’s ', h('i', 'Client ID'), ' as its value.'], keyName(names[0])),
      howStep('Add PayPal’s Secret as a secret', ['The same again: this name, and PayPal’s ', h('i', 'Secret'), ' as its value. The copy button right of the dots in PayPal copies it unseen.'], keyName(names[1])),
      cfSaveStep(`When PayPal accepts the keys, ${m === 'live' ? 'this page says “PayPal is connected”.' : 'Play money above shows a tick.'}`)];
    /* small drawings of what each step looks like at SumUp: our own, not its pages, so they stay true when those change a little */
    const suPic = k => h('div.step-pic', { 'aria-hidden': 'true' }, {
      account: () => [drawn('i.sp-pic', {}, '<svg viewBox="0 0 120 56"><rect x="6" y="8" width="62" height="40" rx="4"/><circle cx="22" cy="24" r="6"/><path d="M12 40c2-8 18-8 20 0M40 20h20M40 28h20M40 36h12"/><circle cx="96" cy="28" r="19"/><circle cx="96" cy="24" r="6"/><path d="M84 41c2-10 22-10 24 0"/></svg>'), h('span', 'ID and selfie')],
      keys: () => [['Settings', 0], ['For Developers', 1], ['Toolkit', 2], ['API Keys', 3]].map(([t, n]) => h('span.sp-row' + (n === 3 ? '.on' : ''), { style: `--n:${n}` }, t)),
      create: () => [h('span.sp-field', location.hostname), h('span.sp-btn', 'Create')],
      copy: () => [h('span.sp-key', h('code', 'sup_pk_…'), h('span', 'public: not this one')), h('span.sp-key.on', h('code', 'sup_sk_…'), h('span', 'secret: copy this one'))] }[k]());
    /* the links lead into SumUp's account, never to developer.sumup.com: that site is for programmers and asks for choices that are already made here */
    const suSteps = m => [
      ...m === 'live' ? [howStep('Open a SumUp account, or log in', ['SumUp is for business use. Sole traders and freelancers count, from 18. It asks for your ID and a selfie, and checks them before you can take money.',
          /* what stopped people on the way (17 Dec 2026, on SumUp's German pages, whose names are kept beside ours) */
          h('span.step-if', 'Started with a test account? Add the real one in the account menu at the top left: “Geschäft hinzufügen” on SumUp’s German pages.'),
          h('span.step-if', 'Tax number (Steuernummer): SumUp’s example has 13 digits, the federal form used by ELSTER, which differs from the number on your tax letter. If SumUp does not take yours, try it in that form. Each state turns it into 13 digits its own way; a converter does it for you.'),
          h('span.step-if', 'If signing in fails, on the phone too, turn off any VPN and try again.')],
          [h('div.sell-foot', toPage('Open an account', 'https://me.sumup.com/signup'), toPage('I have one: log in', 'https://me.sumup.com/'), toPage('Tax number converter', 'https://onlinebilanz.de/13-stellige-steuernummer-umrechner/')), suPic('account')]),
        howStep('Set SumUp’s VAT the way this shop has it', ['In SumUp’s Settings, on its tax page (Steuern), “Umsatzsteuer berechnen” is off if you charge no VAT, for example as a Kleinunternehmer, and on if you do. It must agree with the tax line on your receipt, under ', stepLink(3, 'Open'), '.'])]
        : [howStep('Open a SumUp test account', 'Its money is not real. If you have an account already, make a sandbox there and choose it in the account menu.', h('div.sell-foot', toPage('Open a test account', 'https://me.sumup.com/signup?signup_intent=developer'), toPage('I have an account: open Sandboxes', 'https://me.sumup.com/settings/developer?tab=sandboxes')))],
      howStep('Open your API keys', 'By hand: your profile, Settings (Einstellungen), at the bottom For Developers (Für Entwickler:innen), Toolkit, API Keys.', [h('div.sell-foot', toPage('Open API keys', 'https://me.sumup.com/settings/api-keys')), suPic('keys')]),
      howStep('Press Create and name the key', 'For example with the address of this site, so that you know later what it is for.', suPic('create')),
      howStep('Copy the secret key and leave the page open', 'SumUp shows it only once. Anyone who has it can use your SumUp account, so it goes into Cloudflare and nowhere else.', suPic('copy'))];
    const suSaveSteps = m => { const n = KEYS.sumup[m], codes = rd.codes?.[m] || [];
      return [...cfOpenSteps(toPage('Open Cloudflare', 'https://dash.cloudflare.com/')),
        howStep('Add SumUp’s key as a secret', 'Choose the type “Secret”. Paste this name exactly as it is, and the key as its value.', keyName(n[0])),
        howStep('Add your merchant code the same way', codes.length ? ['This site asked SumUp. ', codes.map((c, i) => [i > 0 && ', or ', h('b', c.code), c.name && ` (${c.name})`]), ' is the value.'] : 'It is short and starts with M. If you don’t find it at SumUp, save the key alone first: this page then shows you the code.', h('div.sell-foot', keyName(n[1]), codes.length === 1 && h('button.btn.sm.sell-copy', { type: 'button', onclick: e => copyText(codes[0].code, 'Merchant code', e.currentTarget) }, h('code', codes[0].code), 'Copy code'))),
        cfSaveStep(`When SumUp accepts them, ${m === 'live' ? 'this page says “SumUp is connected”.' : 'Play money above shows a tick.'}`)]; };
    const getSteps = (by, m) => by === 'sumup' ? suSteps(m) : ppSteps(m), saveSteps = (by, m) => by === 'sumup' ? suSaveSteps(m) : cfSteps(m, KEYS.paypal[m]);
    const pick = (opts, v, name) => select({ value: v, 'aria-label': name }, opts);
    const sellHost = h('div.sell'), stepTo = i => { S.sellAt = i; sellHost.replaceChildren(...sellPage());   // a step opens at once: nothing is asked of the server
      const r = sellHost.getBoundingClientRect(); if (r.top < 0 || r.top > innerHeight * .6) sellHost.scrollIntoView({ block: 'start' }); };
    const mode = pick([['off', 'Closed'], ['admin', 'Only me'], ['on', 'Open']], st.shop, 'Who sees the buy buttons');   // not on the page: the three cards of Open set it, so its checks and its saving stay in one place
    const env = pick([['live', 'Real money'], ['sandbox', 'Play money (sandbox)']], st.shop_env, 'Money in use');
    const homeBuy = h('input', { type: 'checkbox', checked: st.shop_home_buy === 'on' });
    const cartIn = h('input', { type: 'checkbox', checked: st.shop_cart !== 'off' });
    autoSave(cartIn, st, 'shop_cart', { get: () => cartIn.checked ? 'on' : 'off', back: () => { cartIn.checked = st.shop_cart !== 'off'; }, after: () => refresh() });
    autoSave(homeBuy, st, 'shop_home_buy', { get: () => homeBuy.checked ? 'on' : 'off' });
    const def = inp('e.g. 1,50'), tax = inp('e.g. Gemäß § 19 UStG wird keine Umsatzsteuer berechnet.');
    def.value = base ? priceText(base) : ''; def.classList.add('price'); def.inputMode = 'decimal'; def.setAttribute('aria-label', 'Price of one track in euro'); tax.value = st.shop_tax_note || '';
    const fanP = inp('empty = not on sale'), fanT = h('textarea', { rows: 4, placeholder: fanDeal() }); fanP.inputMode = 'decimal'; fanP.value = +st.fan_price ? priceText(st.fan_price) : ''; fanT.value = st.fan_text || '';
    /* selling to everyone and real money never start by one tap in a menu: both ask first */
    const warn = live => !live || (rd.live && rd.legal) ? '' : ' The payment keys for real money or the Impressum are missing, so buyers would hit an error.';
    /* the shop never opens for everyone while nobody could pay: SumUp or PayPal must accept the keys of the money in use */
    const moneyName = m => m === 'live' ? 'real money' : 'play money';
    const noKeys = async (m, title) => { if (await ask({ title, lead: `${(() => { const bad = ['sumup', 'paypal'].filter(by => !keysOf(by, m).startsWith('missing')); return bad.length ? `${bad.map(by => `${PAYER[by]} ${keysOf(by, m) === 'unreachable' ? 'could not be reached just now' : 'does not accept the keys'}`).join(', and ')}` : `Neither SumUp nor PayPal is connected for ${moneyName(m)} yet`; })()}, so nobody could pay and no buy buttons would show. The steps are under Payments, on this page.`,
      buttons: [{ label: 'Show the Payments step', value: true, solid: true }], cancel: 'Not now' })) stepTo(2); return false; };
    const noLegal = async () => { if (await ask({ title: 'The shop can’t open for everyone yet', lead: 'Your legal page is empty. A shop that sells to everyone has to say who runs it.',
      buttons: [{ label: 'Open the legal page', value: true, solid: true }], cancel: 'Not now' })) go('/admin/legal'); return false; };
    autoSave(mode, st, 'shop', { after: redraw('shop'), check: async x => x === 'off' || x === st.shop || (!rd[st.shop_env === 'live' ? 'live' : 'sandbox'] ? noKeys(st.shop_env === 'live' ? 'live' : 'sandbox', x === 'on' ? 'The shop can’t open for everyone yet' : 'You couldn’t buy anything yet') : x === 'admin' ? true : !rd.legal ? noLegal() : await sure('Open the shop for everyone?',
      (st.shop_env === 'live' ? 'Visitors can buy with real money.' : 'It uses play money, so visitors see the buy buttons only once you switch to real money. Until then the shop is for you alone.') + warn(st.shop_env === 'live'), 'Open the shop')) });
    autoSave(env, st, 'shop_env', { after: redraw('shop_env'), check: async x => x === st.shop_env || (st.shop === 'on' && !rd[x === 'live' ? 'live' : 'sandbox'] ? noKeys(x, `The open shop can’t switch to ${moneyName(x)} yet`) : x === 'live'
      ? await sure('Take real money?', (st.shop === 'on' ? 'The shop is open to everyone, so real payments start at once.' : 'Real payments start as soon as the shop is on. While it is on for you only, your own purchases cost real money.') + warn(true), 'Take real money')
      : st.shop !== 'on' || await sure('Back to play money?', 'Visitors stop seeing the buy buttons: with play money the shop is for you alone.', 'Use play money')) });
    const cents = (el, empty) => ({ get: () => String(toCents(el.value) || ''), check: () => !el.value.trim() || (tooLow(toCents(el.value)) ? PRICE_LOW : toCents(el.value) > 0 || 'Please type a price, e.g. 1,50.'), say: x => x ? `Saved: ${eur(+x)}` : `Saved: ${empty}` });
    const priced = () => { drawTop(); for (const p of rels) p._draw?.(); moved(); };   // a price for every track, or for lossless, has changed
    autoSave(def, st, 'shop_track_price', { ...cents(def, 'no price for a single track'), back: () => drawTop(), after: () => { base = +st.shop_track_price || 0; priced(); } });
    /* lossless: the same as MP3, or an amount of the artist's own. The standard 1,00 € stays saved as 'extra' */
    let llMore = !!losslessExtra(st);
    const ll = h('input.price', { type: 'text', inputMode: 'decimal', value: priceText(losslessExtra(st) || 100), 'aria-label': 'How much more lossless costs, in euro' });
    const llSave = () => !llMore ? 'same' : toCents(ll.value) === 100 ? 'extra' : String(toCents(ll.value));
    autoSave(ll, st, 'shop_lossless', { get: llSave, check: v => v === 'same' || v === 'extra' || +v > 0 || 'Please type an amount, e.g. 1,50, or choose “The same as MP3”.',
      say: () => losslessExtra(st) ? `Saved: lossless costs ${eur(losslessExtra(st))} more` : 'Saved: lossless costs the same as MP3',
      back: () => { llMore = !!losslessExtra(st); ll.value = priceText(losslessExtra(st) || 100); drawTop(); },
      after: () => { if (toCents(ll.value) === losslessExtra(st)) ll.value = priceText(losslessExtra(st)); priced(); } });   // only when nothing newer stands there
    const llSeg = h('div.seg', { role: 'group', 'aria-label': 'What lossless costs' }, [[false, 'The same as MP3'], [true, 'Costs more']].map(([v, t]) => h('button', { type: 'button', 'data-ll': v ? 'more' : 'same',
      onclick: () => { if (llMore === v) return; llMore = v; drawTop(); ll.dispatchEvent(new Event('change', { bubbles: true })); } }, t)));
    const llBox = h('label.sell-eur', h('span', { 'aria-hidden': 'true' }, '+'), ll, h('span', { 'aria-hidden': 'true' }, '€')), defCap = h('span.t-cap'), topSay = h('div', { 'data-keep': 'default' });
    const withPP = feeBy.includes('paypal'), share = c => withPP ? Math.round((c - kept(c)) / c * 100) : 0;
    /* what one sale is made of: the buyer's price, PayPal's fee, the rest. The same table on Prices and on PayPal */
    const feeTable = (what, rows, by = feeBy) => h('table.sell-fee', h('tr', h('th', what), h('th', 'Buyer pays'), by.length > 1 ? by.map(x => h('th', `You keep with ${PAYER[x]}`)) : [h('th', PAYER[by[0]] + ' keeps'), h('th', 'You keep')]),
      rows.map(([t, c]) => h('tr', h('td', t), h('td', eurNb(c)), by.length > 1 ? by.map((x, i) => h('td' + (i ? '' : '.k'), x === 'sumup' && tooLow(c) ? 'not possible' : 'about ' + eurNb(kept(c, x)))) : by[0] === 'sumup' && tooLow(c) ? [h('td', '–'), h('td', 'not possible')] : [h('td', 'about ' + eurNb(feeOn(c, by[0]))), h('td.k', 'about ' + eurNb(kept(c, by[0])))])));
    const lowSay = () => h('p.msg.sell-warn', { 'data-low': '' }, h('b', PRICE_LOW), ' SumUp takes no payment below it, and the rule holds for PayPal too. Empty means: not for sale.');
    const drawTop = () => { const c = toCents(def.value) || 0, x = llMore ? toCents(ll.value) || 0 : 0;   // what stands in the fields, also while it is typed
      llSeg.querySelectorAll('button').forEach(b => { const on = (b.dataset.ll === 'more') === llMore; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
      llBox.hidden = !llMore; defCap.textContent = llMore ? 'One track, MP3' : 'One track';
      setKids(topSay, !c ? h('p.msg', 'Without a price here, only tracks with a price of their own are sold one by one.') : tooLow(c) && String(c) !== String(st.shop_track_price) ? lowSay() : [
        tooLow(c) && lowSay(),
        feeTable('One track', x ? [['MP3', c], ['Lossless + MP3', c + x]] : [['Lossless + MP3', c]]),
        !tooLow(c) && share(c) >= 25 && h('p.msg.sell-warn', h('b', `PayPal takes ${share(c)}\u00a0% of ${eurNb(c)}.`), ` Its fixed ${eurNb(PP_FEE.fix)} comes off every payment, so a small price loses the most. PayPal has a lower rate for small payments, which you can apply for there.`),
        withPP && st.shop_cart !== 'off' && h('p.msg', { 'data-keep': 'cart' }, `In a cart ${feeBy.length > 1 ? 'PayPal’s' : 'that'} fixed part is taken once: three tracks at ${eurNb(c)} leave you about ${eurNb(kept(3 * c))} in one payment, ${eurNb(3 * kept(c))} bought one by one.`),
        x > 0 && h('p.msg', 'The extra for lossless is added once per purchase, for a track and for a whole release alike.')]); };
    def.addEventListener('input', drawTop); ll.addEventListener('input', drawTop); drawTop();
    autoSave(fanP, st, 'fan_price', cents(fanP, 'the pass is not on sale'));
    const fanKeep = h('p.msg', { 'data-keep': 'pass' }), fanKeepSay = () => { const c = toCents(fanP.value); fanKeep.hidden = !c; fanKeep.classList.toggle('err', tooLow(c)); fanKeep.textContent = !c ? '' : tooLow(c) ? `${PRICE_LOW} Empty means: not on sale.` : feeBy.length > 1 ? `You keep about ${eurNb(kept(c, 'sumup'))} of ${eurNb(c)} with SumUp, about ${eurNb(kept(c, 'paypal'))} with PayPal.` : `After ${PAYER[feeBy[0]]}’s fee you keep about ${eurNb(kept(c, feeBy[0]))} of ${eurNb(c)}. ${feeBy[0] === 'sumup' ? SU_FEE_SAYS : PP_FEE_SAYS}.`; };
    fanP.addEventListener('input', fanKeepSay); fanKeepSay();
    autoSave(tax, st, 'shop_tax_note', { get: () => tax.value.trim() }); autoSave(fanT, st, 'fan_text', { get: () => fanT.value.trim() });
    /* a price in the list: live() draws it while it is typed, save() keeps it when the field is left; refused or failed, the old one is back */
    const price = (v, label, live, save) => { let was = v || null;
      const el = h('input.price', { type: 'text', inputMode: 'decimal', value: v ? priceText(v) : '', 'aria-label': label, oninput: () => { const c = toCents(el.value) || null, low = tooLow(c) && c !== was; el.classList.toggle('low', low); live(low ? was : c, low); },   // the lowest price is said while it is typed
        onchange: async () => { const typed = el.value, c = toCents(typed) || null, low = tooLow(c) && c !== was; el.classList.remove('low'); if (low) toast(PRICE_LOW); if (!low && await save(c, was)) was = c; else live(was); if (el.value === typed) el.value = was ? priceText(was) : ''; } });
      return el; };
    const openSet = S.shopOpen ||= new Set();
    const test = async (p, track) => { try {
      const lossless = track ? track.lossless : p.tracks.some(t => t.lossless);
      const r = await api('admin/shop/test', { slug: p.slug, track: track?.id, tier: lossless ? 'lossless' : 'mp3', email: S.site.settings.legal_email || S.site.settings.contact });
      toast(r.mailed ? 'Test order made, receipt sent to your address' : 'Test order made (no receipt mail: mail is not set up)'); go('/order/' + r.token);
    } catch (e) { toast(e.message); } };
    const testCart = async two => { try { const r = await api('admin/shop/test', { items: two.map(([p, t]) => ({ id: p.id, track: t?.id, tier: t && t.lossless ? 'lossless' : 'mp3' })), email: S.site.settings.legal_email || S.site.settings.contact });
      toast(r.mailed ? 'Test order made, receipt sent to your address' : 'Test order made (no receipt mail: mail is not set up)'); go('/order/' + r.token); } catch (e) { toast(e.message); } };
    const act = (o, action, q) => async () => { if (q && !await sure(q, null, 'Yes')) return; try { const r = await api('admin/order/' + o.id, { action }); toast(r.mailed === false && action !== 'void' && action !== 'delete' ? 'Done — but no mail went out (no address or mail not set up)' : 'Done'); again(); } catch (e) { toast(e.message); } };
    /* price list: one row per release, price editable in the row, tracks as a table underneath */
    const save = async body => { try { await api('admin/shop/item', body); return true; } catch (e) { toast(e.message); return false; } };
    /* the check before you offer: once "Offer it anyway" was chosen for a release, its cover and date are not asked again */
    const offered = S.offered ||= new Set();
    const shopJump = (p, it) => { S.edit = true; S.jump = it; go('/p/' + p.slug); };
    const offerOk = async (p, ts) => { const ok = await offerCheck(offerIssues(p, ts, offered.has(p.id)), p.title, it => shopJump(p, it)); if (ok) offered.add(p.id); return ok; };
    const pile = p => h('span.pile' + (p.tracks.length > 1 ? '' : '.one'), h('img', { src: coverOf(p, true), 'data-art': p.cover ? null : (p.title || p.id), alt: '', loading: 'lazy' }));   // a release: covers in a pile, so it never looks like one track
    const nTracks = n => `${n} track${n === 1 ? '' : 's'}`;
    /* why a release is not for sale, or not whole: in its own words */
    const why = (p, c) => c.k === 'blocked' ? `Not sold whole: ${c.off.length === 1 ? `“${c.off[0].title}” is` : `${c.off.length} tracks are`} not for sale`
      : c.fan ? 'Superfan music is never sold' : c.on.length ? 'No price yet: set one here, or for one track above' : p.kind === 'mix' ? 'A mix is not for sale until you tick it or give it a price' : p.price > 0 ? 'It has a price, but no track on it is ticked' : 'No track on it is ticked';
    /* One release: both ways to buy it as two bars, and behind "Show the tracks" each track with its tick and price and the
       same comparison as a written sum. draw() changes only what the prices say; the fields stay, so nobody is
       interrupted while typing. Everything it says about money comes from twoWays(). */
    const relNode = p => {
      const open = openSet.has(p.id), issues = offerIssues(p, p.tracks), bars = h('div.rel-bars'), tg = h('span.rel-tag'), sum = h('div.rel-sum'), test1 = h('button.btn.sm', { type: 'button', title: 'A paid order without PayPal, to see the download page', onclick: () => { const c = twoWays(p, base); test(p, c.whole ? null : c.single[0]); } }, 'Test order');
      const cap = h('span.t-cap'), trks = [];
      /* "Sell only as a whole": one plain choice per release, shown where it applies or once chosen, and always with the tracks open */
      const woBox = h('input', { type: 'checkbox', onchange: async e => { const on = e.target.checked;
        if ((on && !twoWays(p, base).whole && !await offerOk(p, p.tracks)) || !await save({ kind: 'playlist', id: p.id, whole_only: on })) { e.target.checked = !!p.whole_only; return; }
        p.whole_only = on ? 1 : 0; p._lost = false; draw(); moved(); toast(on ? `“${p.title}” is sold only as a whole now` : `The tracks of “${p.title}” can be bought one by one again`); } });
      const wo = h('label.rel-wo', woBox, h('span', h('b', 'Sell only as a whole'), h('small', 'Its tracks are not sold one by one, whatever their price.')));
      /* said on the spot, where the reason would stand: the track just taken off sale took the whole off sale too */
      const lost = (c, inner) => { const say = [`Taking “${p._lost}” off sale took the whole release off sale too: it is sold whole only while every track is for sale.`, c.offerWo && ' To sell it whole anyway, choose “Sell only as a whole”.'];
        return inner ? h('span', { role: 'status' }, say) : h('p.rel-say.blocked', { role: 'status' }, say); };
      const draw = low => {   // low: what is being typed there is below the lowest price
        if (p.kind === 'mix') for (const t of p.tracks) if (t.auto) t.sale = !!(p.price || t.price);   // as autoSale() in the worker: a price puts a mix on sale
        const c = twoWays(p, base), more = losslessExtra(st), max = Math.max(c.sum, p.price || 0), w = v => `flex:0 0 ${v / max * 100}%`, bar = (name, segs, v) => h('div.rel-bar', h('span.t-cap', name), h('div.rel-track', segs), h('b', eurNb(v)));
        cap.textContent = more ? 'Release, MP3 €' : 'Release, €'; pin.placeholder = '—';
        setKids(tg, h('span.tag' + (c.whole ? '.hot' : c.k === 'none' ? '.off' : ''), c.whole ? 'On sale' : c.k === 'none' ? 'Not for sale' : 'Tracks only'));
        if (c.whole) p._lost = false;
        woBox.checked = c.wo; wo.hidden = !(c.wo || c.offerWo || (open && c.n > 1 && !c.fan));
        setKids(bars, low === true && h('p.rel-say.more', { role: 'status' }, h('b', PRICE_LOW)),
          c.k === 'none' ? (p._lost ? lost(c) : h('p.rel-say', why(p, c) + '.')) : [
          c.sum > 0 && bar('One by one', h('div.segs', { style: w(c.sum) }, c.single.map(t => h('i', { style: `flex:${c.cost(t)}`, title: `${t.title}: ${eurNb(c.cost(t))}` }))), c.sum),
          p.price > 0 && bar('Release', [h('div.segs.whole' + (c.whole ? '' : '.off'), { style: w(p.price) }, h('i')), c.k === 'less' && h('span.gap', { style: w(c.save) })], p.price),
          h('p.rel-say.' + c.k, c.k === 'less' ? [h('b', `${eurNb(c.save)} less`), ` for a buyer who takes all ${c.n}`]
            : c.k === 'more' ? [h('b', `${eurNb(-c.save)} more`), c.n > 1 ? ' than its tracks one by one' : ' than its one track']
            : c.k === 'same' ? (c.n > 1 ? 'Both ways cost the same' : 'One track, one price') : c.k === 'only' ? (c.wo ? 'Sold only as a whole, as you chose' : 'Sold as a whole only: its tracks have no price')
            : c.k === 'part' ? `Sold whole; one by one, only ${c.single.length} of ${c.n} tracks have a price` : c.k === 'blocked' ? (p._lost ? lost(c, true) : why(p, c)) : `${nTracks(c.single.length)}${c.single.length < c.n ? ` of ${c.n}` : ''}, sold one by one`)], wo);
        if (!open) return;
        test1.hidden = c.k === 'none';
        for (const x of trks) { const in_ = c.wo ? c.may(x.t) : x.t.sale; x.el.classList.toggle('off', !in_); x.tick.checked = !!in_; x.tick.disabled = c.wo && in_; x.pin.disabled = c.wo; x.pin.placeholder = c.wo ? '—' : base ? priceText(base) : '—';
          x.st.textContent = c.wo ? (in_ ? 'in the whole' : 'not for sale') : x.low ? 'from 1\u00a0€' : !x.t.sale ? 'not for sale' : c.cost(x.t) ? '' : 'no price'; }
        const line = (a, b, cls = '') => h('div.rel-line' + cls, h('span', a), h('b', b)), many = c.single.length, by = feeBy[0], each = c.single.reduce((a, t) => a + kept(c.cost(t), by), 0);
        setKids(sum, [
          c.sum > 0 && c.n > 1 && line(`${many < c.n ? `${many} of ${c.n} tracks` : `${c.n} tracks`} one by one`, eurNb(c.sum)), p.price > 0 && line('The whole release', eurNb(p.price)),
          c.k === 'less' && line(`A buyer saves (${c.pct}\u00a0%)`, eurNb(c.save), '.ok'), c.k === 'more' && line(c.n > 1 ? 'The release costs more than its tracks' : 'More than the track alone', eurNb(-c.save), '.bad'), c.k === 'same' && c.n > 1 && line('No difference', eurNb(0)),
          c.k === 'blocked' && h('p.msg.sell-warn', h('b', 'This release is not sold whole.'), ` ${why(p, c).split(': ')[1]}. Tick ${c.off.length > 1 ? 'them' : 'it'}, or buyers only get the other tracks one by one.`),
          (c.whole || many > 0) && h('p.msg', [c.whole && `You keep about ${eurNb(kept(p.price, by))} of the release${feeBy.length > 1 ? ' with SumUp' : ''}.`, many > 0 && c.n > 1 && (many > 1 ? (by === 'sumup' ? `Of the ${many} tracks bought one by one you keep about ${eurNb(each)}.` : `The ${many} tracks bought one by one are ${many} payments with ${many} fees: you keep about ${eurNb(each)}.`) : `Of the one track you keep about ${eurNb(each)}.`), !c.whole && c.n === 1 && `You keep about ${eurNb(each)}.`].filter(Boolean).join(' '))]);
      };
      const pin = price(p.price, 'Price of the release ' + p.title + ', in euro', (c, low) => { p.price = c; draw(low); }, async (c, was) => {
        if (c && !was && !await offerOk(p, p.tracks)) return false;
        if (!await save({ kind: 'playlist', id: p.id, price: c ? priceText(c) : '' })) return false;
        moved(); return true; });
      if (open) p.tracks.forEach((t, i) => { const x = { t, st: h('span.trk-st') };
        x.tick = h('input', { type: 'checkbox', 'aria-label': 'For sale: ' + t.title, onchange: async e => { const on = e.target.checked;
          if ((on && !await offerOk(p, [t])) || !await save({ kind: 'track', id: t.id, sale: on })) { e.target.checked = !!t.sale; return; }
          const had = twoWays(p, base).whole; t.sale = on; t.auto = false; if (on) t.whole_ok = true;
          if (had && !twoWays(p, base).whole) p._lost = t.title;   // said on the spot: taking a track off sale took the whole off sale too
          draw(); moved(); } });
        x.pin = price(t.price, 'Price of ' + t.title + ', in euro', (c, low) => { t.price = c; x.low = low; draw(); }, async c => { if (!await save({ kind: 'track', id: t.id, price: c ? priceText(c) : '' })) return false; moved(); return true; });
        x.el = h('div.trk', x.tick, h('span.n', String(i + 1)), h('span.ti', t.title, t.artist && t.artist !== p.artist ? h('small', t.artist) : null, !t.lossless && h('small', 'MP3 only')), x.st, x.pin);
        trks.push(x); });
      const body = open && h('div.rel-body',
        h('div.rel-tools',
          issues.length ? h('button.btn.sm.rel-tags.no', { type: 'button', title: 'What the downloads of this release would still miss', onclick: () => offerCheck(issues, p.title, it => shopJump(p, it), false) }, I('close'), `Check tags: ${issues.length} thing${issues.length === 1 ? '' : 's'}`)
            : h('span.rel-tags', { title: 'Every download gets fresh tags from this release’s details, and nothing is missing.' }, I('check'), 'Tags OK'),
          test1, h('a.btn.sm', { href: '/p/' + p.slug }, 'Open release')),
        h('div.trk.trk-h', h('span'), h('span', '#'), h('span', 'Track'), h('span'), h('span.r', losslessExtra(st) ? 'MP3 €' : 'Price €')), trks.map(x => x.el), sum);
      const el = h('div.rel' + (open ? '.open' : ''), { 'data-id': p.id },
        h('div.rel-head', pile(p), h('span.g', h('b', p.title), h('small', [p.kind, (p.date || '').slice(0, 4), p.visibility !== 'public' && p.visibility, nTracks(p.tracks.length)].filter(Boolean).join(' · '))), tg, h('label.rel-price', cap, pin)), bars,
        h('button.btn.sm.rel-tog', { type: 'button', 'aria-expanded': String(open), onclick: () => { open ? openSet.delete(p.id) : openSet.add(p.id); const neu = relNode(p); el.replaceWith(neu); neu.querySelector('.rel-tog').focus({ preventScroll: true }); } },
          open ? 'Hide the tracks' : p.tracks.length > 1 ? `Show the ${p.tracks.length} tracks` : 'Show the track'), body);
      p._draw = draw; draw();
      return el;
    };
    const rels = sh.playlists.filter(p => p.tracks.length);
    const find = h('input', { type: 'search', placeholder: 'Find a release or track', value: S.shopFind || '' });
    const show = pick([['all', 'All releases'], ['sale', 'On sale'], ['none', 'Not for sale yet'], { value: 'look', label: 'Worth a look', sub: 'The whole looks wrong, or could be sold on its own' }, ['public', 'Public only']], S.shopShow, 'Show releases');
    const listEl = h('div.shop-list'), countEl = h('p.msg');
    const moved = () => { count(); marks(); };   // after a saved price or tick: the summary and the path
    const count = () => { const ways = rels.map(p => ({ p, ...twoWays(p, base) })), n = ways.filter(c => c.whole).length, m = ways.filter(c => !c.whole && c.single.length).length;
      /* in words nobody can read two ways: "0 with single tracks only" was read as "no single tracks are sold" (a pilot, 14 Dec 2026) */
      const both = ways.filter(c => c.whole && c.single.length).length, off = ways.filter(c => c.k === 'none'), mixes = off.filter(c => c.p.kind === 'mix').length;
      countEl.textContent = [
        `${n} release${n === 1 ? '' : 's'} sold whole` + (!both ? '' : both < n ? `, ${both} of them track by track too` : n === 1 ? ', and track by track too' : ', each track by track too'),
        m && `${m} sold track by track only`,
        off.length && `${off.length} not for sale` + (!mixes ? '' : mixes === off.length ? (mixes === 1 ? ', a mix or live set' : ', all mixes or live sets') : mixes === 1 ? ', one of them a mix or live set' : `, ${mixes} of them mixes or live sets`),
      ].filter(Boolean).join(' · '); };
    const fill = () => { const q = (S.shopFind = find.value.trim()).toLowerCase(), f = S.shopShow = show.value;
      const hit = rels.filter(p => { const c = twoWays(p, base);
        return (f === 'all' || (f === 'sale' && c.k !== 'none') || (f === 'none' && c.k === 'none') || (f === 'look' && c.look) || (f === 'public' && p.visibility === 'public'))
          && (!q || p.title.toLowerCase().includes(q) || p.tracks.some(t => t.title.toLowerCase().includes(q))); });
      /* twelve at first: with forty releases the next step would otherwise be far down the page. Search and filter look through all */
      const some = S.shopAll || hit.length <= 15 ? hit : hit.slice(0, 12);
      for (const p of rels) p._draw = null;
      setKids(listEl, !!rels.length && countEl, hit.length ? some.map(relNode) : h('p.msg', rels.length ? 'Nothing matches.' : 'No music yet. Once you add a release, it stands here with its price.'),
        some.length < hit.length && h('button.btn.rel-more', { type: 'button', onclick: () => { S.shopAll = true; fill(); listEl.querySelectorAll('.rel-tog')[12]?.focus({ preventScroll: true }); } }, `Show the other ${hit.length - some.length} releases`)); count(); };
    find.oninput = fill; show.onchange = fill; fill();
    const setVis = (p, v, q) => async () => { if (q && !await sure(q.t, q.b, 'Yes')) return; try { await api('admin/playlist/' + p.id, { visibility: v }); toast('Saved'); await loadSite(); again(); } catch (e) { toast(e.message); } };
    const fanNow = sh.playlists.filter(p => p.visibility === 'fan'), fanCan = sh.playlists.filter(p => p.visibility !== 'fan' && p.tracks.length);
    const fanSel = select({ ph: 'Choose a playlist…', 'aria-label': 'Playlist' }, fanCan.map(p => plOpt(p, { sub: `now ${p.visibility}` })));
    /* the two halves of the pass, each its own card: what superfans get, and who they are */
    const fanPl = section('Superfan playlists', { fan: true, n: fanNow.length, about: 'The music: what the pass opens. Everyone else sees it locked.' },
      fanNow.length ? h('div.list', fanNow.map(p => h('div', h('span.g', h('b', p.title), h('small', `${p.tracks.length} track${p.tracks.length === 1 ? '' : 's'}`)),
        h('a.btn.sm', { href: '/p/' + p.slug }, 'Open'), h('button.btn.sm', { title: 'Back to private: only you and private links', onclick: setVis(p, 'private') }, 'Make private'))))
        : h('p.msg', 'None yet. Pick one below, or choose “Superfan” under “Who can see it” in a playlist’s editor.'),
      subSection('Add a playlist', h('div.inline', fanSel, h('button.btn', { onclick: () => { const p = sh.playlists.find(x => x.id === fanSel.value); if (!p) return toast('Choose a playlist first');
        setVis(p, 'fan', p.visibility === 'public' ? { t: `Lock “${p.title}” for superfans?`, b: 'It is public now. Visitors without a pass will only see the blurred cover and the title.' }
          : p.visibility === 'private' ? { t: `Show “${p.title}” as a locked superfan playlist?`, b: 'It is private now. Its title and blurred cover become visible on the home page; the music stays locked.' } : null)(); } }, 'Make it a superfan playlist'))));
    const fanAct = (u, action, q) => async () => { if (q && !await sure(q, null, 'Yes')) return; try { await api('admin/fan/' + u.id, { action }); toast('Done'); again(); } catch (e) { toast(e.message); } };
    const gMail = inp('their@email', 'email'), gName = inp('Name'), gSelf = h('input', { type: 'checkbox', checked: true });
    const fansEl = section('Superfans', { fan: true, n: `${sh.fans.filter(u => u.fan_until > Date.now() / 1000).length} active`, about: 'The people: who has a pass, and until when.' },
      sh.fans.length ? h('div.list', sh.fans.map(u => { const on = u.fan_until > Date.now() / 1000;
        return h('div', h('span.g', h('b', u.name, u.role !== 'superfan' && h('span.tag', 'team: ' + u.role)), h('small', [u.email, (on ? 'until ' : 'ended ') + new Date(u.fan_until * 1000).toISOString().slice(0, 10), u.last ? 'last seen ' + stamp(u.last).slice(0, 10) : 'never signed in'].join(' · '))),
          h('button.btn.sm', { title: 'Add 12 months', onclick: fanAct(u, 'extend', `Give ${u.name} another 12 months?`) }, I('plus'), '12 months'),
          on && h('button.btn.sm.danger', { title: 'End the pass now and sign them out', onclick: fanAct(u, 'revoke', `End ${u.name}’s pass now?`) }, 'End pass')); }))
        : h('p.msg', 'No superfans yet.'),
      subSection('Give a pass for free', h('div.two', gName, gMail), h('div.inline.mt-3', h('label.inline.mono', { title: 'No mail from the site: you get the sign-in link to put into your own message' }, gSelf, 'I send the link myself'),
        h('button.btn', { onclick: async () => { try {
          const r = await api('admin/fan/new', { email: gMail.value, name: gName.value, nomail: gSelf.checked });
          if (r.link) {
            const copy = e => copyText(r.link, 'Sign-in link', e?.currentTarget);
            openModal(h('h2', `${gName.value.trim() || 'Their'} superfan pass`), h('p', `A pass for 12 months is on ${gMail.value.trim()}. Put this sign-in link into your message:`),
              h('input.mono', { type: 'text', value: r.link, readOnly: true, onfocus: e => e.target.select() }), h('div.actions', h('button.btn.solid', { onclick: copy }, 'Copy link')),
              h('p.mut', 'It works once, for 30 days, and signs that browser in. On another device they ask for a new link with their address at ' + location.origin + '/signin.'));
            copy().catch(() => {});
          } else toast(r.mailed ? 'Pass given — sign-in link sent' : 'Pass given (no mail: mail is not set up)');
          again(); } catch (e) { toast(e.message); } } }, 'Give a pass')),
      h('p.msg', 'To a friend, or to yourself on another address to try it out. The site mails them a sign-in link, or you send it yourself.')));
    /* sales dashboard: figures, a 30-day chart, best sellers, then the orders */
    const salesEl = h('div.sales');
    /* everything that can be done with one order, in one menu: only what applies to it */
    const payerOf = o => PAYER[o.provider] || 'PayPal';
    const askPayer = async o => { const who = payerOf(o), su = o.provider === 'sumup'; try { const r = await api('admin/order/' + o.id, { action: 'check', capture: true });
      toast(r.settle?.ok ? `The buyer had ${su ? 'paid' : 'approved'}: the payment is finished and the download sent` : r.paypal === (su ? 'PAID' : 'APPROVED') ? `${su ? 'Paid' : 'Approved'} at ${who}, but it could not be finished: ` + (r.settle?.why || 'no reason given') : `Not ${su ? 'paid' : 'approved'} at ${who}, so nothing was ${su ? 'charged' : 'paid'}`); if (r.settle?.ok) again(); } catch (x) { toast(x.message); } };
    const markOwn = async o => { try { await api('admin/order/' + o.id, { action: 'own', own: !o.own }); o.own = o.own ? 0 : 1; toast(o.own ? 'Marked as your own test' : 'Counted as a real sale again'); drawSales(); } catch (e) { toast(e.message); } };
    const orderActs = o => { const paid = o.status === 'paid', live = o.env === 'live', pass = o.kind === 'pass';
      const items = [['Open the order', 'The page the buyer sees', () => go('/order/' + o.token)],
        paid && [pass ? 'Send the sign-in link again' : o.kind === 'tip' ? 'Send the receipt again' : 'Send the link again', o.email ? 'To ' + o.email : 'There is no address', act(o, 'resend')],
        paid && !['tip', 'pass'].includes(o.kind) && ['Renew the download', '30 more days and fresh counts, then mail the link', act(o, 'renew')],
        o.status === 'new' && o.paypal_id && ['live', 'sandbox'].includes(o.env) && [`Check with ${payerOf(o)}`, o.provider === 'sumup' ? 'Finish it if the buyer has paid' : 'Finish it if the buyer had approved', () => askPayer(o)],
        o.status === 'pending' && ['Mark as paid', 'Sends the download', act(o, 'paid', 'Mark as paid and send the download?')],
        live && paid && (o.own ? ['Count it as a real sale', 'It was not a test', () => markOwn(o)] : ['It was my own test', 'Left out of the figures, kept in the list', () => markOwn(o)]),
        paid && o.kind !== 'tip' && [pass ? 'Take back the 12 months…' : 'Close the download…', `After a refund in ${payerOf(o)}`, act(o, 'void', pass ? `Take back the 12 months of order ${o.no}?` : `Close the download link of order ${o.no}?`)],
        !(paid && live) && ['Delete…', 'It cannot be undone', act(o, 'delete', `Delete order ${o.no}?`)]].filter(Boolean).map(([label, sub, run], i) => ({ value: String(i), label, sub, run }));
      return h('button.dd.ord-act', { type: 'button', 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'aria-label': `Actions for order ${o.no}`, onclick: e => openList(e.currentTarget, { menu: `Order ${o.no}`, items, pick: x => x.run() }) }, 'Actions'); };
    const drawSales = () => {
      const about = b => b ? 'about ' : '', scope = S.salesScope ||= sh.orders.some(o => o.env === 'live' && !o.own && o.status === 'paid') ? 'live' : 'test', flt = S.salesShow ||= 'paid';
      // your own test purchases (real money, marked "Test purchase") count with the sandbox, never as real sales
      const real = o => o.env === 'live' && !o.own;
      /* what SumUp or PayPal kept: the fee named with the payment (orders.fee), else what it usually takes, said as
         "about". A test order never went to either. */
      const feeOf = o => o.fee != null ? o.fee : o.env === 'test' ? 0 : feeOn(o.cents, o.provider), guess = o => o.fee == null && o.env !== 'test';
      const mine = sh.orders.filter(o => scope === 'live' ? real(o) : !real(o)), paid = mine.filter(o => o.status === 'paid');
      const sum = a => a.reduce((n, o) => n + o.cents, 0), tips = paid.filter(o => o.kind === 'tip'), sold = paid.filter(o => !['tip', 'pass'].includes(o.kind));
      const day = t => new Date(t * 1000).toISOString().slice(0, 10), today = Date.now() / 1000, month = new Date().toISOString().slice(0, 7);
      const thisMonth = paid.filter(o => day(o.paid || o.created).startsWith(month));
      const days = Array.from({ length: 30 }, (_, i) => { const k = day(today - (29 - i) * 86400); return { k, c: sum(paid.filter(o => day(o.paid || o.created) === k)) }; });
      const top = Math.max(1, ...days.map(x => x.c));
      const tile = (label, value, sub) => h('div.tile', h('small', label), h('b', value), sub && h('span', sub));
      const group = (list, key) => { const m = new Map(); for (const o of list) { const k = key(o), g = m.get(k) || { k, n: 0, c: 0 }; g.n++; g.c += o.cents; m.set(k, g); } return [...m.values()].sort((x, y) => y.c - x.c); };
      const rows = (title, list, empty) => h('div.rank', h('h5', title), list.length ? list.slice(0, 6).map(g => h('div', h('span.g', g.k), h('span.n', g.n + '×'), h('b', eur(g.c)),
        h('i', { style: `--v:${Math.round(g.c / list[0].c * 100)}` }))) : h('p.msg', empty));
      /* a cart is one payment but several things: best sellers, what people buy and the formats count its lines. What the
         buyer added is shared over them, so the ranks still add up to the takings */
      const linesOf = list => list.flatMap(o => { if (!o.lines) return [o]; const all = sum(o.lines); let left = o.cents; return o.lines.map((l, i) => { const c = i === o.lines.length - 1 ? left : Math.round(l.cents / all * o.cents); left -= c; return { ...l, cents: c }; }); });
      const kindOf = o => o.kind === 'pass' ? 'Superfan passes' : o.kind === 'tip' ? 'Tips' : o.kind === 'release' ? 'Whole releases' : 'Single tracks';
      const soldBy = linesOf(sold);
      const shown = mine.filter(o => flt === 'all' || (flt === 'paid' ? o.status === 'paid' || o.status === 'pending' : flt === 'open' ? o.status === 'new' : o.status === 'void'));
      const pickS = (name, opts, v, set) => { const el = pick(opts, v, name); el.onchange = () => { set(el.value); drawSales(); }; return el; };
      const keepers = [...new Set(paid.filter(o => o.env !== 'test').map(payerOf))], keeper = keepers.length === 1 ? keepers[0] : keepers.length ? '' : 'PayPal', guessed = [...new Set(paid.filter(guess).map(payerOf))];
      const took = sum(paid), fees = paid.reduce((n, o) => n + feeOf(o), 0), anyGuess = paid.some(guess);
      const bal = (label, value, cls = '') => h('div' + cls, h('span.t-cap', label), h('b', value));
      const artistDash = S.site.settings.artist + ' – ', ofPl = o => sh.playlists.find(p => p.id === o.playlist_id);
      const bare = t => t.startsWith(artistDash) ? t.slice(artistDash.length) : t;
      const what = o => o.kind === 'pass' ? 'Superfan pass' : o.kind === 'tip' ? 'Tip' : o.lines ? 'Cart, one payment' : `${o.kind === 'release' ? 'Release' : 'Track'} · ${o.tier === 'lossless' ? 'lossless' : 'MP3'}`;
      const orderRow = o => { const got = o.status === 'paid' || o.status === 'pending', p = ofPl(o), money = (label, v, cls = '') => h('span.r' + cls, { 'data-l': label }, v);
        return h('div.ord', p ? h('img.ord-pic', { src: coverOf(p, true), 'data-art': p.cover ? null : (p.title || p.id), alt: '', loading: 'lazy' }) : h('span.ord-pic.dd-art', admIc(o.kind === 'pass' ? 'pass' : o.lines ? 'cart' : 'donations')),
          h('span.g', h('b', o.lines ? nItems(o.lines.length) : bare(o.title), ' ', [o.status === 'new' ? 'not paid' : o.status === 'void' ? 'closed' : o.status === 'pending' && 'pending', o.env === 'test' ? 'test order' : o.env === 'sandbox' && 'play money', o.own && 'your own test'].filter(Boolean).map(x => h('span.tag', x))),
            o.lines?.map(l => h('small.ord-line', `${bare(l.title)} · ${l.kind === 'release' ? 'release' : 'track'} · ${l.tier === 'lossless' ? 'lossless' : 'MP3'} · ${eurNb(l.cents)}`)),
            h('small', `${what(o)} · ${stamp(o.paid || o.created)}`), h('small', [o.email, o.name, o.country, o.no, o.dl ? `${o.dl} download${o.dl === 1 ? '' : 's'}` : ''].filter(Boolean).join(' · '))),
          money('Paid', got ? eurNb(o.cents) : '–'), money(payerOf(o), got ? about(guess(o)) + eurNb(feeOf(o)) : '–'), money('You got', got ? about(guess(o)) + eurNb(o.cents - feeOf(o)) : '–', '.k'), orderActs(o)); };
      setKids(salesEl,
        h('div.shop-bar', pickS('Kind of sales', [['live', 'Real sales'], { value: 'test', label: 'Test orders', sub: 'Also play money, and your own tests' }], scope, v => S.salesScope = v),
          pickS('Status', [['paid', 'Paid'], ['open', 'Not finished'], ['void', 'Closed'], ['all', 'All orders']], flt, v => S.salesShow = v)),
        h('div.sell-bal', bal('Buyers paid', eurNb(took)), h('span.op', { 'aria-hidden': 'true' }, '−'), bal(keeper ? keeper + ' kept' : 'Fees', about(anyGuess) + eurNb(fees)), h('span.op', { 'aria-hidden': 'true' }, '='), bal('You got', about(anyGuess) + eurNb(took - fees), '.k')),
        anyGuess ? h('p.msg.sell-guess', `“About” is an estimate: ${guessed.map(x => x === 'SumUp' ? `${pctText(SU_FEE.pct)} of a payment, what SumUp usually takes` : `${pctText(PP_FEE.pct)} and ${eurNb(PP_FEE.fix)} of a payment, what PayPal usually takes`).join('; ')}. Where ${guessed.join(' or ')} named its fee, the real one stands here.`) : '',
        h('div.tiles', tile('Orders', String(paid.length), scope === 'live' ? 'paid with real money' : 'tests, no real sales'),
          tile('This month', eur(sum(thisMonth)), `${thisMonth.length} order${thisMonth.length === 1 ? '' : 's'}`),
          tile('Average order', sold.length ? eur(Math.round(sum(sold) / sold.length)) : '–', sold.length ? `${soldBy.filter(o => o.tier === 'lossless').length} lossless · ${soldBy.filter(o => o.tier !== 'lossless').length} MP3` : 'no sales yet'),
          tile('Tips', eur(sum(tips)), `${tips.length} tip${tips.length === 1 ? '' : 's'}`)),
        days.some(x => x.c) ? [h('div.chart', { role: 'img', 'aria-label': 'Revenue per day, last 30 days' },
          days.map(x => h('div.cbar', { title: `${x.k}: ${eur(x.c)}` }, h('i', { style: `--v:${x.c ? Math.max(4, Math.round(x.c / top * 100)) : 0}` })))),
          h('div.chart-x', h('span', days[0].k.slice(5).split('-').reverse().join('.')), h('span', 'last 30 days · best day ' + eur(Math.max(...days.map(x => x.c)))), h('span', 'today'))]
          : h('p.msg', 'No sales in the last 30 days. Once people buy, each day’s takings show here as a bar.'),
        h('div.ranks', rows('Best sellers', group(soldBy, o => o.title), 'Nothing sold yet.'), rows('What people buy', group(linesOf(paid), kindOf), 'Nothing yet.'),
          rows('Countries', group(paid, o => o.country || 'unknown'), 'Nothing yet.')),
        shown.length ? h('div.ords', h('div.ord.ord-h', h('span'), h('span', 'Order'), h('span.r', 'Paid'), h('span.r', keeper || 'Fee'), h('span.r', 'You got'), h('span')), shown.map(orderRow))
          : h('p.msg', flt === 'paid' ? 'No paid orders here yet.' : 'Nothing in this view.'));
    };
    drawSales();
    /* a buyer who approved at PayPal and never came back: nothing was taken and nobody knew. When Sales opens, the site
       asks SumUp or PayPal about checkouts left open for ten minutes or more and finishes the approved ones (at most five a visit). */
    if (tab === 'sales' && !S.salesAsked) { S.salesAsked = true;
      const open = sh.orders.filter(o => o.status === 'new' && o.paypal_id && ['live', 'sandbox'].includes(o.env) && Date.now() / 1000 - o.created > 600).slice(0, 5);
      (async () => { let done = 0; for (const o of open) { try { if ((await api('admin/order/' + o.id, { action: 'check', capture: true })).settle?.ok) done++; } catch {} }
        if (done) { toast(`${done} payment${done === 1 ? ' was' : 's were'} never finished, because the buyer did not come back. Finished now, download sent.`); again(); } })(); }
    const payNow = moneyName(st.shop_env === 'live' ? 'live' : 'sandbox');
    /* Sell your music: one page, a path of four steps that the site ticks off itself. The step that is next is open; the
       others are one line each under it. Payments was a page of its own and is the third step. */
    const stops = [['Prices', 'moon1'], ['Try it', 'moon2'], ['Payments', 'moon3'], ['Open', 'moon4']].map(([t, moon], i) => { const art = h('span'), small = h('small'), el = h('button.sell-stop', { type: 'button', 'data-step': String(i), onclick: () => stepTo(i) }, art, h('b', t), small); return { t, moon, art, small, el }; });
    const path = h('div.sell-path', { role: 'group', 'aria-label': 'The steps to an open shop' }, stops.map(x => x.el)), onBtn = h('button.btn', { type: 'button', 'data-sell': 'next', onclick: () => stepTo(+onBtn.dataset.to) }), onward = h('div.sell-foot.sell-next', onBtn);
    const moneyIn = st.shop_env === 'live' ? 'live' : 'sandbox', paid = rd[moneyIn], real = st.shop_env === 'live', tried = sh.orders.some(o => o.env === 'test');
    const firstSale = () => rels.find(p => twoWays(p, base).k !== 'none');
    /* up to three things for a test order from the cart: a release sold whole first, then tracks of others (or of the same one) */
    const several = () => { const all = rels.map(p => [p, twoWays(p, base)]), w = all.find(([, c]) => c.whole), ts = all.filter(([p]) => p !== w?.[0]).flatMap(([p, c]) => c.single.map(t => [p, t])); return [w && [w[0], null], ...ts].filter(Boolean).slice(0, 3); };
    const doneNow = () => [!!firstSale(), tried, paid, st.shop === 'on' && paid];
    const stepAt = () => { const next = doneNow().indexOf(false); return Math.min(3, Math.max(0, S.sellAt ?? (next < 0 ? 0 : next))); };
    /* the path and the button to the next step, changed in place: a click that also leaves a price field must still land on them */
    const marks = () => { const done = doneNow(), next = done.indexOf(false), at = stepAt(), n = rels.filter(p => twoWays(p, base).k !== 'none').length;
      const say = [base ? `${eurNb(base)} a track` : n ? `${n} release${n === 1 ? '' : 's'} on sale` : 'No price yet', tried ? 'Tried' : 'Not tried yet', paid ? (real ? 'Connected' : 'Play money only') : 'Not connected', { off: 'Closed', admin: 'Only you', on: 'For everyone' }[st.shop] || 'Closed'];
      stops.forEach((x, i) => { const s = done[i] ? 'done' : i === next ? 'now' : 'later', was = x.el.dataset.state;
        x.el.className = `sell-stop ${s}${i === at ? ' sel' : ''}`; x.el.dataset.state = s; i === at ? x.el.setAttribute('aria-current', 'step') : x.el.removeAttribute('aria-current');
        if (was !== s) setKids(x.art, admIc(s === 'later' ? 'moon0' : x.moon));
        setKids(x.small, done[i] && I('check'), say[i]); });
      onward.hidden = at > 2; if (at < 3) { onBtn.textContent = `Next: ${stops[at + 1].t}`; onBtn.dataset.to = String(at + 1); onBtn.classList.toggle('solid', done[at]); } };
    const refresh = () => { const had = document.activeElement; sellHost.replaceChildren(...sellPage()); if (sellHost.contains(had)) had.focus({ preventScroll: true }); };
    const stepLink = (i, text) => h('button.lnk', { type: 'button', onclick: () => stepTo(i) }, text);
    /* prices from before the 1 € rule: never changed by themselves. One button raises them all */
    const lowPart = () => { const list = [tooLow(base) && ['One track', base], tooLow(+st.fan_price) && ['The superfan pass', +st.fan_price], ...sh.playlists.flatMap(p => [tooLow(p.price) && [p.title, p.price], ...p.tracks.map(t => tooLow(t.price) && [t.title, t.price])])].filter(Boolean);
      const seen = new Set(), low = list.filter(([t, c]) => !seen.has(t + c) && seen.add(t + c)); if (!low.length) return null;
      return section(`${low.length === 1 ? 'One price is' : `${low.length} prices are`} below 1\u00a0€`, { about: waysNow.includes('paypal') ? `SumUp takes payments from 1\u00a0€, so these can only be paid with PayPal. You decide: leave them, or raise them.` : waysNow.length ? 'SumUp takes payments from 1\u00a0€, so these are not offered at the moment.' : 'Payments start at 1\u00a0€ with SumUp. With PayPal alone these can still be sold.' },
        h('ul.sell-dots', { 'data-lows': String(low.length) }, low.slice(0, 8).map(([t, c]) => h('li', `${t}: ${eurNb(c)}`)), low.length > 8 && h('li', `and ${low.length - 8} more`)),
        h('div.sell-foot', h('button.btn', { type: 'button', 'data-sell': 'raise', onclick: async e => { e.currentTarget.disabled = true; try { await api('admin/shop/raise', {}); toast(low.length === 1 ? 'It costs 1 € now' : 'They cost 1 € now'); again(); } catch (x) { toast(x.message); } } }, low.length === 1 ? 'Set it to 1\u00a0€' : 'Set them to 1\u00a0€'))); };
    /* Payments: which of the two, then that one in three parts, one open at a time: get the keys, save them, check them.
       The site asks SumUp and PayPal each time this page loads. Both can be connected side by side */
    const payPart = () => {
      const by = S.payPick ||= keysOf('sumup', 'live').startsWith('missing') && !keysOf('paypal', 'live').startsWith('missing') ? 'paypal' : 'sumup', who = PAYER[by], su = by === 'sumup', is = joined(by, 'live');
      const k = keysOf(by, 'live'), hint = hintOf(k), no = k.startsWith('rejected'), part = S.payAt ||= {}, asked = (S.payAsked ||= {})[by], setting = !is || S.payChange === by;
      const at = !setting ? 3 : part[by] ?? (no || k === 'unreachable' || asked ? 2 : 0), to = i => { part[by] = i; refresh(); sellHost.querySelector('.sell-grp.now .sell-gh')?.focus({ preventScroll: true }); };
      const choose = (b, moon, t, d) => h(`button.sell-card${b === by ? '.on' : ''}`, { type: 'button', 'aria-pressed': String(b === by), 'data-pay-pick': b, onclick: () => { S.payPick = b; refresh(); sellHost.querySelector(`[data-pay-pick=${b}]`)?.focus({ preventScroll: true }); } },
        h('span.sell-art', admIc(moon)), h('b', t), h('span.sell-ld', d), h('span.sell-facts', sellFact('You keep of 1\u00a0€', 'about ' + eurNb(kept(100, b))), sellFact('Connected', joined(b, 'live') ? 'Yes' : joined(b, 'sandbox') ? 'Play money' : 'No')));
      const check = h('button.btn.solid', { type: 'button', 'data-sell': 'check', onclick: async () => { check.disabled = true; check.textContent = `Asking ${who}…`; S.payAsked[by] = true; S.payChange = null; delete part[by]; S.sellAt = 2;
        try { await viewAdmin(tab, true); } catch (e) { toast(e.message); check.disabled = false; check.textContent = 'Check the keys'; } } }, no || asked ? 'Check again' : 'Check the keys');
      const warn = (b, ...t) => h('p.msg.sell-warn', { 'data-pp': k.split(' ')[0] }, h('b', b), ' ', t), codes = rd.codes?.live || [];
      const answer = is ? h('p.msg', `${who} accepts the keys your site has now.`)
        : no ? warn(`${who} does not accept these keys.`, hint ? `${hint[0].toUpperCase()}${hint.slice(1)}.` : 'Most often one of them was copied from Sandbox instead of Live, or a character is missing.', ' Copy both again and save them over the old ones.')
        : k === 'unreachable' ? warn(`${who} could not be reached just now.`, 'That says nothing about your keys. Try again in a moment.')
        : su && codes.length ? warn('SumUp knows your key. The merchant code is still missing.', codes.length === 1 ? `Yours is ${codes[0].code}. Save it in Cloudflare as SUMUP_MERCHANT_CODE.` : `Save the right one in Cloudflare as SUMUP_MERCHANT_CODE: ${codes.map(c => c.code + (c.name ? ` (${c.name})` : '')).join(', ')}.`)
        : asked ? warn('Your site does not have both keys yet.', 'Check the two names in Cloudflare letter by letter, and that Cloudflare has deployed the change. That can take a moment.')
        : h('p.msg', `The site asks ${who} whether it knows ${su ? 'the key and the code' : 'the two keys'}. Nothing is paid.`);
      const parts = [[su ? 'Get your key at SumUp' : 'Get two keys at PayPal', who, () => [h('ol.steps', getSteps(by, 'live')), h('button.btn.solid', { type: 'button', onclick: () => to(1) }, su ? 'I have the key' : 'I have both keys')]],
        ['Save them in Cloudflare', 'Cloudflare', () => [h('ol.steps', saveSteps(by, 'live')), h('button.btn.solid', { type: 'button', onclick: () => to(2) }, 'Both are saved')]],
        ['Check them here', 'Your shop', () => [answer, h('div.sell-foot', check, no && h('button.btn', { type: 'button', onclick: () => to(0) }, 'Show me the steps again'))]]];
      if (su) parts[1][0] = 'Save it in Cloudflare, with your merchant code';
      const key = '<svg viewBox="0 0 28 12"><circle cx="6" cy="6" r="4.2"/><path d="M10.2 6H25M21 6v3.6M17 6v2.6"/></svg>';
      const strip = h('div.sell-strip', { 'aria-hidden': 'true' }, parts.map(([, who], i) => [i > 0 && drawn('span.sell-keys' + (i <= at ? '.on' : ''), {}, key + key), h('div.sell-node' + (i < at ? '.done' : i === at ? '.now' : ''), i < at ? I('check') : h('i', String(i + 1)), h('b', who))]));
      const wholes = rels.map(p => twoWays(p, base).whole && p).filter(Boolean).sort((x, y) => x.price - y.price), table = [base > 0 && ['One track', base], ...[...new Set([wholes[0], wholes.at(-1)])].filter(Boolean).map(p => [p.title, p.price])].filter(Boolean);
      return [section(is ? `${who} is connected` : `Connect ${who}`, { about: `Buyers pay into your own ${who} account. Mycel takes nothing and never holds the money.${is ? '' : su ? ' To connect it, you copy a key from SumUp into Cloudflare, once.' : ' To connect it, you copy two keys from PayPal into Cloudflare, once. It has to be a business account.'}` },
          h('div.sell-cards.duo', choose('sumup', 'moon4', 'SumUp, our suggestion', 'Card, Apple Pay and Google Pay. No fixed part in its fee, so small prices leave you the most.'), choose('paypal', 'moon2', 'PayPal', 'For buyers who pay with their PayPal account. You can connect both.')), strip,
          is && !real && h('div.sell-foot', h('button.btn' + (paid ? '' : '.solid'), { type: 'button', 'data-sell': 'live', onclick: () => { env.value = 'live'; env.dispatchEvent(new Event('change', { bubbles: true })); } }, 'Use real money'), h('span.msg', `${who} accepts your keys, but the shop still uses play money.`)),
          setting ? h('div.sell-grps', parts.map(([t, , kids], i) => h('div.sell-grp' + (i === at ? '.now' : i < at ? '.done' : ''), h('h3', h('button.sell-gh', { type: 'button', 'aria-expanded': String(i === at), onclick: () => to(i) }, h('span.sell-no', i < at ? I('check') : String(i + 1)), h('span', t))), i === at && h('div.sell-gb', kids()))))
            : h('div.sell-foot', h('button.btn.sm', { type: 'button', onclick: () => { S.payChange = by; to(0); } }, 'Change the keys')),
          su && h('p.msg.measure-m.sell-note', 'Good to know: when a buyer disputes a card payment at their bank (a chargeback), SumUp charges you 10\u00a0€. Refunds are made in SumUp, not here.')),
        lowPart(),
        table.length > 0 && section(`What ${who} keeps`, { about: `${su ? `About ${pctText(SU_FEE.pct)} of every payment, nothing fixed` : `About ${pctText(PP_FEE.pct)} and ${eurNb(PP_FEE.fix)} of every payment`}. An estimate until you have sold something; Sales then shows the real fee.` }, feeTable('You sell', table, [by])),
        h('details.sell-more', { open: !real && joined(by, 'sandbox') ? '' : null }, h('summary', `Practise with ${who}’s play money first`),
          h('p.msg.measure-m', `${who} has a sandbox: pretend buyers with pretend money. It needs a second pair of keys and the same steps again. The test order already shows you the buyer’s side, and “Only you” tries a real payment safely, so most people can skip this.`),
          checkList(keyRow(by, 'sandbox')),
          h('label.f', h('span', 'Money in use'), env),
          !joined(by, 'sandbox') && keysOf(by, 'sandbox') !== 'unreachable' && subSection('Connect play money', howSteps(...getSteps(by, 'sandbox'), ...saveSteps(by, 'sandbox'))))]; };
    /* the receipt a buyer gets, beside the one line of it the artist writes (receiptText() in the worker) */
    const receiptPart = () => { const p = firstSale(), c = p && twoWays(p, base), own = S.site.settings, paper = h('div.sell-paper', { 'aria-label': 'What a receipt looks like' });
      const line = (a, b, cls = '') => h('div.rel-line' + cls, h('span', a), h('b', b)), cents1 = p ? (c.whole ? p.price : c.cost(c.single[0])) : 150, what = p ? (c.whole ? p.title : c.single[0].title) : 'Your track';
      const drawR = () => setKids(paper, h('span.t-cap', 'Receipt'), line(`Order ${new Date().getFullYear()}-0042`, new Date().toISOString().slice(0, 10).split('-').reverse().join('.')), h('hr'), line([`${own.artist} – ${what}`, h('small', `${c?.whole === false || !p ? 'Track' : 'Release'}, MP3 320`)], eurNb(cents1)), line('Total', eurNb(cents1), '.tot'),
        h('p.sell-tax' + (tax.value.trim() ? '' : '.empty'), tax.value.trim() || 'Your tax line will stand here'), h('hr'), h('small', `Paid with ${PAYER[feeBy[0]]}`), h('small', `Seller: ${[own.legal_name, own.legal_address].filter(Boolean).join(', ').replace(/\s*\n\s*/g, ', ') || 'from your legal page, still empty'}`));
      tax.oninput = drawR; drawR();
      return section('Receipt', { about: `${rd.mail ? 'Every buyer gets one by email.' : 'Once email is set up, every buyer gets one by email.'} The tax line also shows before they pay.` }, h('div.sell-pair', h('div', h('label.f', h('span', 'Tax line'), tax),
        h('button.btn.sm', { type: 'button', onclick: () => { tax.value = 'Gemäß § 19 UStG wird keine Umsatzsteuer berechnet.'; drawR(); tax.dispatchEvent(new Event('change', { bubbles: true })); } }, 'Use the small business line (§ 19 UStG)'),
        h('p.msg', 'Not sure which line is yours? Ask your tax adviser; the site cannot know.')), h('div.scene', paper))); };
    const sellPage = () => { const first = firstSale(), c1 = first && twoWays(first, base);
      const steps = [
        () => [section('What one track costs', {}, h('div.sell-top', h('div.sell-fld', defCap, h('label.sell-eur', def, h('span', { 'aria-hidden': 'true' }, '€'))), h('div.sell-fld', h('span.t-cap', 'Lossless'), h('div.sell-ll', llSeg, llBox))), topSay),
          section('Your releases', { about: 'Open a release to see its tracks. Untick a track to take it out of sale; leave its price empty to use the price above.' }, h('div.shop-bar', find, show), listEl)],
        () => section('See what a buyer gets', { about: 'A test order costs nothing and needs neither SumUp nor PayPal.' }, h('div.sell-pair',
          h('div', h('ul.sell-dots', h('li', 'You land on the download page, as a buyer does after paying.'),
              h('li', ...(rd.mail ? ['The receipt comes to your own email address. Its tax line is under ', stepLink(3, 'Open'), '.'] : ['No receipt is sent: email is not set up yet.'])), h('li', 'It is marked as a test and stays out of your sales figures.')),
            !rd.mail && h('p.msg.sell-warn', h('b', 'Without email, the link exists only once.'), ' A real buyer sees it on the page they land on after paying, and nowhere else. ', h('a', { href: '/admin/email' }, 'Set up email'), '.'),
            tried && h('ul.checks', checkRow(true, ['You made a test order. It is under ', h('a', { href: '/admin/sales' }, 'Sales'), ', with “Test orders” chosen.'])),
            h('div.sell-foot', first ? h(`button.btn${tried ? '' : '.solid'}`, { type: 'button', 'data-sell': 'test', onclick: () => test(first, c1.whole ? null : c1.single[0]) }, tried ? 'Make another test order' : 'Make a test order')
              : h('p.msg', 'Nothing is for sale yet, so there is nothing to order. ', stepLink(0, 'Set a price first'), '.'),
              st.shop_cart !== 'off' && several().length > 1 && h('button.btn', { type: 'button', 'data-sell': 'testcart', onclick: () => testCart(several()) }, 'Try an order of several things'))),
          first && h('div.scene', { 'aria-hidden': 'true' }, h('div.mini', h('span.t-cap', 'Your order'), h('div.mini-r', pile(first), h('span.g', h('b', c1.whole ? first.title : c1.single[0].title), h('small', c1.whole ? nTracks(c1.n) : 'Track'))),
            ((c1.whole ? first.tracks : c1.single.slice(0, 1)).some(t => t.lossless) ? ['FLAC', 'WAV', 'AIFF', 'MP3'] : ['MP3']).map((x, i) => h('div.mini-dl' + (i ? '' : '.on'), x, h('i'))))))),
        payPart,
        () => { const can = paid && rd.legal;
          const card = (k, moon, t, d, who) => h(`button.sell-card${st.shop === k ? '.on' : ''}${k !== 'off' && (!paid || (k === 'on' && !rd.legal)) ? '.wait' : ''}`, { type: 'button', 'aria-pressed': String(st.shop === k), 'data-shop-set': k,
            onclick: () => { if (st.shop === k) return; mode.value = k; mode.dispatchEvent(new Event('change', { bubbles: true })); } },
            h('span.sell-art', admIc(moon)), h('b', t), h('span.sell-ld', d), h('span.sell-facts', sellFact('Sees buy buttons', who)));
          return [section('Who can buy?', {},
            h('div.sell-cards', card('off', 'moon0', 'Nobody', 'The shop is closed. No prices, no buy buttons.', 'Nobody'),
              card('admin', 'moonme', 'Only you', real ? 'Buy something yourself with real money, to see it work.' : 'Buy something yourself with play money.', 'You, signed in'),
              card('on', 'moon4', 'Everyone', real ? 'The shop is open.' : 'The shop is open, with play money.', 'Everyone')),
            st.shop !== 'off' && !paid && h('p.msg.err', { 'data-shop': 'nokeys' }, `Nobody can pay yet: neither SumUp nor PayPal is connected for ${payNow}.`),
            h('h3.sell-h', !can ? 'Before you can open' : st.shop === 'on' ? 'All set' : 'Ready to open'),
            h('ul.checks.measure-m', checkRow(paid, `${['sumup', 'paypal'].filter(x => joined(x, moneyIn)).map(x => PAYER[x]).join(' and ')} connected`, 'Nobody can take payments yet', stepLink(2, 'Connect SumUp or PayPal')),
              checkRow(rd.legal, 'The legal page is filled in', 'The legal page is empty', ['Fill it in under ', h('a', { href: '/admin/legal' }, 'Your page → Legal page'), '.']),
              checkRow(rd.mail, 'Buyers get their receipt and link by email', 'No receipt emails yet: buyers get their download link only on the page they land on', ['You can open without it. ', ...mailHow()])),
            st.shop === 'admin' && real && h('p.msg', 'Mark your own purchase under Sales as your own test: it then stays out of your figures. You can refund it to yourself in SumUp or PayPal.'),
            h('label.check.sell-home', homeBuy, h('span', 'Show prices under the releases on my home page'))),
            section('The cart', {}, h('div.cart-adm', h('span.ci-art', admIc('cart')), h('div', h('label.check', cartIn, h('span', 'Visitors can collect several things and pay once')),
              h('p.msg', `The Buy window offers “Add to cart”, and a cart button shows at the top while something is in it. PayPal’s fixed ${eurNb(PP_FEE.fix)} is then taken once, so more of a PayPal payment is left for you.`),
              h('p.msg', 'Off: every purchase is paid on its own. What visitors already collected stays in their browser.')))), receiptPart()]; },
      ];
      marks();
      return [path, steps[stepAt()](), onward].flat().filter(Boolean);
    };
    if (tab === 'shop') sellHost.append(...sellPage());
    add(tab === 'shop' ? sellHost
      : tab === 'pass' ? [section('Superfan pass', { fan: true, form: true, about: 'One payment for 12 months of access to every playlist set to “Superfan” (Who can see it, in the playlist editor). No renewal.' },
      h('div.two', h('label.f', h('span', 'Price for 12 months, €'), fanP), h('label.f', h('span', 'The deal'), h('button.btn', { type: 'button', onclick: () => openFan() }, 'Preview the popup'))),
      fanKeep,
      h('label.f', h('span', 'Text in the popup (empty = the standard text)'), fanT),
      admSee('Who has a pass, and giving one for free, is in ', 'superfans')),
      fanPl]
      : tab === 'superfans' ? [fansEl, admSee('The price and the text of the pass, and the playlists it opens, are in ', 'pass')]
      : section('What came in', {}, salesEl));
  }

  if (ADM_SET.includes(tab)) {
    const st = d.settings;
    const f = (label, k, o = {}) => { const el = h(o.area ? 'textarea' : 'input', { placeholder: o.ph }); if (!o.area) el.type = o.type || 'text'; el.value = k === 'socials' ? linksText(st.socials) : st[k] ?? '';
      autoSave(el, st, k, { get: k === 'socials' ? () => parseLinks(el.value) : null, check: k === 'artist' ? x => !!x.trim() || 'The artist name can’t be empty.' : null });
      return h('label.f', h('span', label), el); };
    const saves = 'Changes save by themselves: menus at once, text when you leave the field.';
    const sel = (k, opts) => autoSave(select({ value: st[k] }, opts), st, k);
    const pages = {
      profile: () => [section('Who you are', { form: true, about: saves },
        f('Artist name', 'artist'), f('Tagline', 'tagline'),
        f('Intro under the tagline — empty = the standard text about free streaming, downloads and superfans', 'intro', { area: true, ph: introText({}) }),
        f('Bio', 'bio', { area: true })),
        section('Where to find you', { form: true },
        f('Links — one per line', 'socials', { area: true, ph: 'https://name.bandcamp.com\nBooking | https://…' }),
        f('Contact email (shown publicly)', 'contact'), f('Contact name — e.g. who handles booking', 'contact_name')),
        section('Also you', { form: true },
        f('Other names you release under — comma-separated; tracks under these count as yours (for sale, tracklists, mixes)', 'aliases', { ph: 'Alias, Duo name' }),
        f('Genres — comma-separated, for search engines', 'genres', { ph: 'Techno, Ambient' }),
        ...(st.credit_editable ? [f('Footer credit — “Made by …” instead of “Made with Mycel” (empty = Made with Mycel)', 'credit_name'), f('Footer credit link', 'credit_url', { ph: 'https://' })] : []))],
      look: async () => lookPage(st),
      sections: async () => [section('Sections on your home page', { about: 'Their order, and which of them show. The menu at the top of your page follows this order. A section with nothing in it stays hidden by itself. Changes save at once.', form: true },
          await sectionsEditor(st)),
        section('“Picked for you”', { form: true, about: 'The release shown large at the top of your home page, with a Play button. By itself it is a different public release on each visit. You can choose one that every visitor sees, or show none. ' + saves },
        h('label.f', h('span', 'At the top of your home page'), sel('home_pick', homePickOpts(st))),
        homePickNote(st)),
        section('The page “Why this page exists”', { form: true, about: 'A page at /why that tells visitors why you run your own site. ' + saves },
        h('label.f', h('span', 'Page “Why this page exists” (/why)'), sel('why', [['on', 'on'], ['off', 'off']]))),
        admSee('Colours, type and background are in ', 'look'),
        admSee('Whole parts, such as the promo pool or the chat, are switched on and off in ', 'features')],
      features: () => { const menu = st.adm_menu === 'open' ? 'open' : 'fold', runs = fsRuns(st);
        const setMenu = v => async () => { try { await api('admin/settings', { adm_menu: v }); await loadSite(); toast('Saved'); again(); } catch (e) { toast(`Not saved: ${e.message}`); } };
        return [section('Features', { form: true, about: 'Switch off what you don’t use: it disappears from the site and its address stops answering. Nothing is deleted; switch it on again any time. The shop has its own switch under Money → Shop.' },
          h('div.mods', MODULE_LIST.map(([k, label, about]) => { const el = select({ 'aria-label': label, value: st['mod_' + k] || 'on' }, ['on', 'off']); autoSave(el, st, 'mod_' + k, { after: redraw('mod_' + k) });
            return h('label.f', h('span', h('b', label), ' — ', about), el); }))),
        section('Admin menu', { form: true, about: 'How the list of admin pages is shown. Folded, each group is one row and opens with a click. The search field finds every page either way. The button over the list does the same.' },
          h('div.seg', { role: 'group', 'aria-label': 'Admin menu' }, [['fold', 'Folded into groups'], ['open', 'Every page open']].map(([v, l]) =>
            h('button' + (menu === v ? '.on' : ''), { type: 'button', 'data-menu': v, 'aria-pressed': String(menu === v), onclick: setMenu(v) }, l)))),
        section('First steps', { form: true, about: 'The short list a new site starts with: name, first music, look, profile, legal page. '
          + (runs ? 'It is on your Overview now. Putting it away deletes nothing.' : 'Showing it again deletes nothing; steps that are done stay ticked.') },
          h('div.actions', runs ? h('button.btn', { type: 'button', 'data-fs': 'off', onclick: async () => { await fsSet(f => f.add('off')); toast('The first steps are put away'); again(); } }, 'Put the first steps away')
            : h('button.btn', { type: 'button', 'data-fs': 'on', onclick: async () => { await fsSet(f => { for (const k of ['off', ...FS_STEPS.map(x => x[0])]) f.delete(k); }); go('/admin'); } }, 'Show the first steps again')))]; },
      donations: () => supportPage(st),
      legal: () => section('Legal (Impressum)', { form: true, about: 'German law requires a name and a postal address where you can be reached (not a P.O. box). They appear on the Impressum page.' },
        f('Full name', 'legal_name', { ph: 'Vorname Nachname' }), f('Postal address', 'legal_address', { area: true, ph: 'Straße 1\n10999 Berlin\nGermany' }), f('Contact email', 'legal_email', { ph: 'you@…' })),
      visitors: () => section('Visitor statistics', { form: true, about: 'Cloudflare Web Analytics counts visits without cookies. The numbers are in your Cloudflare account, not here.' }, f('Cloudflare Web Analytics token (cookie-free; empty = off)', 'analytics_token', { ph: 'from Cloudflare → Analytics & Logs → Web Analytics' })),
      qr: () => section('QR stickers', {}, qrPanel()),
      email: () => { const n = d.notify || {}, mailOk = n.mail && n.to;
        return section('Email & alerts', { about: 'When someone leaves feedback, asks to join the promo pool, unlocks a download with a donation or first opens a share link, the site tells you: by email, by a push message on your phone, or both.' },
          checkBox([checkRow(mailOk, 'Email: on', 'Email is off', !n.mail ? 'The site can’t send email yet. It takes about ten minutes; the steps are below.' : 'The site can send email, but doesn’t know your address for these alerts. The steps are below.'),
            checkRow(n.push, 'Phone push: on (through the ntfy app)', 'Phone push is off', 'A message on your phone’s lock screen, through a free app. The steps are below.')],
            'Notes on a track and chat messages do not alert you one by one. The first from a person does; more from the same person on the same release in the next half hour shows up on the release page without another alert.'),
          !n.mail && subSection('Switch on email',
            h('p.msg', 'One set-up covers every email your site sends: these alerts, the receipts for buyers and the confirmation link for newsletter sign-ups. It needs a domain of your own.'), mailSteps()),
          n.mail && !n.to && subSection('Tell the site where to send alerts', notifyToSteps()),
          !n.push && subSection('Switch on phone push', pushSteps())); },
      bot: () => section('Bot protection', { form: true, about: 'Cloudflare Turnstile checks that a person, not a program, fills in your public forms. Visitors usually notice nothing. Empty = no check.' },
        f('Cloudflare Turnstile site key (bot check on public forms)', 'turnstile_site_key', { ph: '0x4AAAA…' })),
      storage: () => storageSection(d),
      address: () => { const a = d.address, host = u => u.replace(/^https?:\/\//, ''), own = a.fixed || !!st.site_url;
        return section('Your site’s domain', { about: 'Every site starts on an address from Cloudflare (…workers.dev). With a domain of your own, people and search engines find you under your name. The first address keeps working, so links you already sent stay good.' },
          checkBox([checkRow(own, `Your main address is ${host(a.main)}`, 'No domain of your own yet', `Your site works as it is, at ${host(a.here)}.`)]),
          /* one click per step, what to click on a line of its own and the explanation under it: the whole way was one
             sentence once, and a pilot artist who had just bought a domain could not follow it */
          !own && subSection('Give your site its own name',
            h('ol.steps.measure-m',
              howStep('Have a domain in the same Cloudflare account as this site', 'You can buy one there, under Domains →\u00a0Registrations, for about $10 a year. A domain you bought somewhere else works too: the part below says how.'),
              howStep('In Cloudflare, open Compute →\u00a0Workers\u00a0&\u00a0Pages', 'In the menu on the left, under “Build”.'),
              thisSiteStep(),
              howStep('Open the “Domains” tab and add a custom domain', 'The tabs run along the top of the site’s page: Overview, Metrics, Deployments and so on. Under Domains, press the button that adds one and choose “Custom domain”.'),
              howStep('Type the address you want and confirm', 'Either your domain itself, or a part of it such as music.yourname.com if the domain already leads to another website.'),
              howStep('Wait a minute or two, then open your site through the new address', 'It becomes the main address by itself, and this page shows a tick.'))),
          !own && subSection('Bought your domain somewhere else?',
            h('p.measure-m', 'That works too. The domain stays where you bought it, and you keep paying for it there. What moves to Cloudflare is only its signpost: the list that says where your website and your email live.'),
            h('ol.steps.measure-m',
              howStep('Add your domain to Cloudflare', 'In the menu on the left, open Domains →\u00a0Overview, press “Onboard a domain” and type your domain. The free plan is enough.'),
              howStep('Check the list Cloudflare shows you', 'Cloudflare copies the signpost entries it can find. If the domain already has a website or email, compare them with the list at the place where you bought it and add any that are missing. That is what makes your website and email keep working.'),
              howStep('Enter Cloudflare’s two nameservers where you bought the domain', 'Cloudflare gives you two names. In the domain’s settings at the seller, put them in place of the ones that are there. If a setting called DNSSEC is switched on there, switch it off first.'),
              howStep('Wait until Cloudflare says the domain is active', 'Cloudflare sends you an email. It often takes an hour and can take up to a day. Then go on with step 2 above.'))),
          own && a.here !== a.main && h('p.msg.measure-m', `Right now you are looking at the site through ${host(a.here)}. Search engines are pointed to the main address.`),
          a.fixed ? h('p.msg.measure-m', 'The main address is written in this site’s config file (', h('code', 'SITE_URL'), '), so it can’t be changed here.')
            : subSection('Main address', h('p.measure-m', 'The one address search engines list. Leave it empty and it becomes your own domain as soon as the site is opened through it.'), f('Domain', 'site_url', { ph: 'music.example.com' })),
          /* "I'm here" (sayHello() in the worker): said in full, with what was last sent */
          (hi => subSection('Your site says hello to Mycel',
            h('p', 'At most once a day, on its first visit of the day, your site tells the Mycel network that it is here: its address, the version of Mycel it runs, and your artist name. That is how Mycel knows who is part of the network.'),
            h('p', 'This is on for every site. There is no switch for this. Nothing else is sent: not your music, not your releases, not your listeners. Mycel shows nothing of your site before it has looked at it once.'),
            h('p.msg', { 'data-hello': hi.at ? 'said' : hi.from ? 'soon' : 'no' },
              hi.at ? `Last said on ${dateWords(new Date(hi.at * 1000).toISOString().slice(0, 10))}, as ${host(hi.to)}.` : hi.from ? `Not said yet. It goes out with one of the next visits, as ${host(hi.from)}.` : 'Not said yet.',
              !hi.from && ` Nothing is sent from ${host(a.here)}: only your site’s own address says hello, never a computer or a test address.`)))(d.hello || {})); },
      password: async () => {
        const k = await api('admin/synckey', undefined, 'GET');
        const box = h('input.mono', { type: 'password', value: k.key || '', readOnly: true, 'aria-label': 'Sync key', autocomplete: 'off', onfocus: e => e.target.select() });
        const show = h('button.btn', { type: 'button', onclick: () => { const on = box.type === 'password'; box.type = on ? 'text' : 'password'; show.textContent = on ? 'Hide' : 'Show'; } }, 'Show');
        const fresh = async () => {
          if (!await ask({ title: 'Make a new sync key?', lead: 'The old key stops working at once. The laptop tool then asks for the new one: run “python3 tools/mycel.py setup” again.', buttons: [{ label: 'Make a new key', value: true, danger: true }] })) return;
          try { box.value = (await api('admin/synckey', {})).key; toast('New key made'); } catch (e) { toast(e.message); }
        };
        return [section('Admin password', {},
          h('p.msg.measure-m', 'To change the admin password, ', ...cfSecrets(['ADMIN_PASSWORD']), ' with the new one (Compute →\u00a0Workers & Pages →\u00a0this site →\u00a0Settings →\u00a0Variables and Secrets).')),
        section('Sync key', { about: 'The laptop tool (tools/mycel.py) adds music with this key instead of your password. Keep it to yourself: whoever has it can add and change music. You only need it if you use that tool.' },
          k.cloudflare ? h('p.msg.measure-m', 'This site’s key is kept in Cloudflare, as ', h('code', 'ADMIN_TOKEN'), ' (Compute →\u00a0Workers & Pages →\u00a0this site →\u00a0Settings →\u00a0Variables and Secrets).')
            : h('div.measure-m', box, h('div.actions', show, h('button.btn', { type: 'button', onclick: () => navigator.clipboard.writeText(box.value).then(() => toast('Key copied'), () => { box.type = 'text'; show.textContent = 'Hide'; box.select(); }) }, 'Copy'),
              h('button.btn', { type: 'button', onclick: fresh }, 'Make a new key')))),
        section('Log out', { about: 'Logs you out on every device.' },
          h('div.actions', h('button.btn', { onclick: async () => { await S.saves; await api('logout', {}); store.forget(); S.edit = false; await loadSite(); go('/'); } }, 'Log out')))]; },
    };
    add(await pages[tab]());
  }

  if (tab === 'updates') add(await admUpdates());
  if (tab === 'overview') add(await admOverview(d));

  /* the sidebar: who, a search over the pages, then the groups. A small note on a page that is off or needs setting up */
  const st = d.settings, noFan = !modOn('superfan');
  const note = { look: !lookTouched(st) && ['new', 1], legal: !(st.legal_name && st.legal_address) && ['empty', 1], email: !d.notify?.mail && ['set up', 1], shop: st.shop === 'off' && ['off'], visitors: !st.analytics_token && ['off'],
    superfans: noFan && ['off'], pass: noFan && ['off'] };
  const items = [], none = h('p.msg.adm-none', { hidden: true }, 'No page matches. Try another word.');
  const find = h('input', { type: 'search', placeholder: 'Search settings', 'aria-label': 'Search settings', value: S.admFind || '', autocomplete: 'off' });
  const filter = () => { const q = (S.admFind = find.value).trim().toLowerCase(); let any = false;
    nav.classList.toggle('adm-finding', !!q);   // a search looks into folded groups too
    for (const g of nav.querySelectorAll('.adm-grp')) { let n = 0;
      for (const a of g.querySelectorAll('.adm-item')) { const hit = !q || a.dataset.q.includes(q); a.hidden = !hit; if (hit) n++; }
      g.hidden = !n; any ||= n > 0; }
    none.hidden = any; };
  find.oninput = filter;
  find.onkeydown = e => { if (e.key !== 'Enter') return; const a = nav.querySelector('.adm-grp .adm-item:not([hidden])'); if (a && find.value.trim()) { S.admFind = ''; go(a.getAttribute('href')); } };
  /* folded, unless the artist chose every page open (the button over the list, or Set-up → Features): one group is open at a time, the one of the page you are on to begin with */
  let fold = st.adm_menu !== 'open'; const here = admPage(tab).g, runs = fsRuns(st);
  if (S.admAt !== tab) { S.admAt = tab; if (here) S.admOpen = here; }
  const openGrp = g => { S.admOpen = S.admOpen === g ? '' : g;
    for (const el of nav.querySelectorAll('.adm-fold')) { const on = el.dataset.g === S.admOpen; el.classList.toggle('open', on); el.firstChild.setAttribute('aria-expanded', String(on)); } };
  const steps = runs && fsSteps(d), dealt = runs && steps.filter(x => x.done || x.skipped).length;
  /* on the Look page the menu can fold to a rail of drawings (it starts so below 1,440 px, until the artist chooses; the choice stays in this browser) */
  const lk = tab === 'look' && !bare, railOn = () => !!nav.parentNode?.classList.contains('adm-rail');
  const rail = (on, chosen = true) => { nav.parentNode?.classList.toggle('adm-rail', on); if (chosen) store.set('admRail', on ? 'rail' : 'open'); setKids(pin, admIc(on ? 'navout' : 'navin'));
    pin.setAttribute('aria-expanded', String(!on)); pin.title = on ? 'Open the menu' : 'Fold the menu'; pin.setAttribute('aria-label', pin.title); };
  const pin = lk && h('button.adm-pin', { type: 'button', 'aria-controls': 'adm-list', onclick: () => rail(!railOn()) });
  const drawGrps = () => groups.filter(g => g[1].length).map(([g, ps]) => h('div.adm-grp' + (fold && g ? '.adm-fold' + (S.admOpen === g ? '.open' : '') : '') + (g && g === here ? '.adm-here' : ''), { 'data-g': g || null },
      g && (fold ? h('button.adm-fold-h', { type: 'button', 'aria-expanded': String(S.admOpen === g), title: lk ? g : null, 'aria-label': lk ? g : null, onclick: () => { if (lk && railOn()) { rail(false); S.admOpen = ''; } openGrp(g); } }, admIc(ADM_GROUP_IC[g]), h('span', g), h('small', String(ps.length)), admIc('next', '.adm-fold-go'))
        : h('div.t-cap', g)), ps.map(([k, t, about, , q]) => { const nt = note[k];
      return h('a.adm-item' + (k === tab ? '.on' : ''), { href: '/admin/' + k, 'data-q': `${t} ${about} ${q} ${g}`.toLowerCase(), 'aria-current': k === tab ? 'page' : null, title: lk ? t : null, 'aria-label': lk ? t : null },
        admIc(k), h('span', t), nt ? h('span.tag' + (nt[1] ? '.hot' : ''), nt[0]) : h('span'), admIc('next', '.adm-go')); })));
  /* the button over the list: every page, or groups. Only the list is drawn again, so nothing typed on the page is lost; the choice is saved */
  const allText = () => [admIc(fold ? 'unfold' : 'fold'), h('span', fold ? 'Show every page' : 'Fold into groups')];
  const all = h('button.adm-all', { type: 'button', onclick: async () => {
    const put = () => { all.replaceChildren(...allText()); nav.querySelectorAll('.adm-grp').forEach(g => g.remove()); none.before(...drawGrps()); filter(); };
    fold = !fold; if (here) S.admOpen = here; put(); all.disabled = true;
    try { await api('admin/settings', { adm_menu: fold ? 'fold' : 'open' }); st.adm_menu = S.site.settings.adm_menu = fold ? 'fold' : 'open'; if (tab === 'features') redraw('')(); }
    catch (e) { fold = !fold; put(); toast(`Not saved: ${e.message}`); }
    finally { all.disabled = false; } } }, allText());
  const nav = h('nav.adm-nav', { 'aria-label': 'Admin pages', id: lk ? 'adm-list' : null },
    /* the way back to the public page: the artist's name at the top of the admin is a link to it, and says so */
    /* beside the Look editor the button that folds the menu sits next to it, so the link is inside the row there */
    (who => pin ? h('div.adm-who', h('a.adm-who-a', who[0], ...who.slice(1)), pin) : h('a.adm-who', ...who))
      ([{ href: '/', title: `Your page at ${location.host}` }, avatarEl(st.artist), h('div', h('b', { title: st.artist }, st.artist), h('small', 'See your page'))]),
    h('label.adm-find', admIc('search'), find),
    /* the first steps: on a laptop one row that leads to the Overview, on a phone the path itself, above the list of pages */
    runs && h('a.adm-item.fs-navrow', { href: '/admin' }, fsMoon(dealt / steps.length), h('span', 'First steps'), h('span.tag', `${steps.filter(x => x.done).length} of ${steps.length}`)),
    runs && fsCard(d),
    all, drawGrps(), none);
  const pg = admPage(tab);
  const head = tab !== 'overview' && !lk && h('header.adm-head', admIc(tab), h('div', h('h1', pg.t), h('p', pg.d), h('span.adm-seen', admIc('eye'), 'Seen by: ' + pg.who.toLowerCase())));
  const oldTop = $('.adm-nav')?.scrollTop || 0;   // the sidebar is redrawn: keep it where it was
  if (quiet && (location.pathname !== at || app.querySelector('[data-typed], [aria-invalid]'))) return;   // moved on, or text there that is not saved yet
  document.title = `${bare ? 'Admin' : pg.t} – ${S.site.settings.artist}`;
  app.replaceChildren(h('div.wrap.adm' + (bare ? '.adm-bare' : '') + (lk ? '.adm-lk' : ''), nav, h('div.adm-pg', head, body)));
  if (lk) { const v = store.get('admRail'); rail(v ? v === 'rail' : innerWidth < 1440, false); }   // not chosen yet: the window decides
  if (S.admFind) filter();
  nav.scrollTop = oldTop;
  fsWelcome(tab, quiet);
  const on = nav.querySelector('.adm-item.on');
  if (on && nav.scrollHeight > nav.clientHeight && (on.offsetTop < nav.scrollTop || on.offsetTop + on.offsetHeight > nav.scrollTop + nav.clientHeight)) nav.scrollTop = on.offsetTop - nav.clientHeight / 2;
  syncRows();
}

const LOOK_KEYS = ['look_preset', 'look_accent', 'look_mine', 'look_back', 'look_tex', 'look_type', 'look_order', 'look_hidden'];   // what is on the page (saved themes are not)
const lookTouched = st => LOOK_KEYS.some(k => st[k] && !['original', 'ember', 'none', 'swiss'].includes(st[k]));
const lookName = st => st.look_mine ? 'your own' : ({ original: 'Original', moss: 'Moss', clay: 'Clay', slate: 'Slate', mono: 'Mono' }[st.look_preset] || 'Original');
/* A slider in the site's own look (.range in style.css): a thin line, filled up to a round knob. o: min, max, step,
   value, label, oninput(v) while it moves, onchange(v) when it is let go. Use it instead of a bare <input type=range>. */
function range(o) {
  const i = h('input.range', { type: 'range', min: o.min, max: o.max, step: o.step || 1, value: o.value, 'aria-label': o.label });
  const fill = () => i.style.setProperty('--v', String(Math.round((i.value - o.min) / (o.max - o.min) * 100)));
  i.oninput = () => { fill(); o.oninput?.(+i.value); }; i.onchange = () => o.onchange?.(+i.value);
  fill(); return i;
}
/* The sections of the home page: their order, and hiding one (Admin → Sections). They are kept in the look's settings
   (look_order, look_hidden; look.js), so a saved theme can hold them and the Look page's sketch follows. */
/* the two choices that are no release, drawn the size of a cover: covers one behind the other, and an empty place */
const HOME_PICK_ART = {
  any: '<rect class="b" x="6" y="14" width="14" height="14" rx="1.5"/><rect class="b" x="10" y="10" width="14" height="14" rx="1.5"/><rect class="f" x="14" y="6" width="14" height="14" rx="1.5"/>',
  none: '<rect x="8" y="8" width="18" height="18" rx="1.5" stroke-dasharray="3 3"/>' };
/* “Picked for you” (the setting home_pick): by itself, none, or one of what is public and can be played */
function homePickOpts(st) {
  const can = S.site.playlists.filter(p => p.visibility === 'public' && (p.playable ?? p.count));
  return [{ value: '', label: 'A different release on each visit', sub: 'chosen by chance', art: HOME_PICK_ART.any }, { value: 'off', label: 'Nothing', sub: 'your page starts with your releases', art: HOME_PICK_ART.none },   // then: always this one
    ...can.sort((a, b) => (KIND_AT[b.kind] ?? 0) - (KIND_AT[a.kind] ?? 0)).map(p => plOpt(p, { group: p.kind === 'release' ? 'Releases' : p.kind === 'mix' ? 'Mixes' : 'Playlists', sub: nn(p.count) }))];   // groups and the small line as in the other lists of releases
}
/* said only when the chosen one can no longer be shown: it was made private, emptied or deleted */
function homePickNote(st) {
  const v = st.home_pick, p = v && v !== 'off' && S.site.playlists.find(x => x.id === v);
  if (!v || v === 'off' || (p && p.visibility === 'public' && (p.playable ?? p.count))) return null;
  return h('p.msg', p ? `“${p.title}” was chosen here, but it is no longer public, so visitors get a different release on each visit. Choose again, or make it public.` : 'The release chosen here is gone, so visitors get a different release on each visit. Choose again.');
}
async function sectionsEditor(st) {
  const L = S.lookLib ||= await import('/static/look.js'), names = Object.fromEntries(L.SECTIONS), el = h('div.look-order');
  const has = { music: S.site.playlists.length, mixes: hasMixes(S.site), live: S.site.shows.length, press: (S.site.media || []).some(m => m.kind === 'press'), merch: S.site.merch.length, bio: st.bio || (st.socials || []).length || st.contact };
  const save = patch => { Object.assign(st, patch); Object.assign(S.site.settings, patch); shell(); draw();
    return S.saves = (S.saves || Promise.resolve()).then(() => api('admin/settings', patch)).then(() => toast('Saved'), e => toast(`Not saved: ${e.message}`, { label: 'Try again', run: () => save(patch) })); };
  function draw() {
    const look = L.lookOf(st), move = (i, d) => { const o = [...look.order], j = i + d; if (j < 0 || j >= o.length) return; [o[i], o[j]] = [o[j], o[i]]; save({ look_order: o.join(',') }); };
    el.replaceChildren(...look.order.map((k, i) => { const off = look.hidden.includes(k);
      return h('div.look-ord' + (off ? '.off' : ''), { 'data-sec': k }, h('span.grip', { title: 'Drag to move', 'aria-hidden': 'true' }, I('grip')), h('span', h('b', names[k]), !has[k] && h('small', 'nothing in it yet')),
        h('button', { type: 'button', 'aria-label': `Move ${names[k]} up`, title: 'Up', disabled: i === 0, onclick: () => move(i, -1) }, admIc('up')),
        h('button', { type: 'button', 'aria-label': `Move ${names[k]} down`, title: 'Down', disabled: i === look.order.length - 1, onclick: () => move(i, 1) }, admIc('down')),
        h('button', { type: 'button', 'aria-label': off ? `Show ${names[k]}` : `Hide ${names[k]}`, title: off ? 'Show' : 'Hide', 'aria-pressed': String(off),
          onclick: () => save({ look_hidden: (off ? look.hidden.filter(x => x !== k) : [...look.hidden, k]).join(',') }) }, admIc(off ? 'eyeoff' : 'eye'))); }));
  }
  draw();
  /* drag a section by its handle (44 px, as big as a fingertip); held, it lifts. The arrows do the same by keyboard */
  sortable(el, order => { if (order.join() !== L.lookOf(st).order.join()) save({ look_order: order.join(',') }); }, '.look-ord', 'sec');
  return el;
}
/* after the design changed in Admin → Look, a public page is loaded whole, with the new design's files */
document.addEventListener('click', e => {
  const a = e.target.closest('a'); if (!document.documentElement.dataset.lookStale || !a || a.origin !== location.origin || a.pathname.startsWith('/admin') || /^\/(dl|api|media)\//.test(a.pathname)) return;
  e.preventDefault(); e.stopImmediatePropagation(); location.assign(a.href);
}, true);

/* Admin → Your page → Look: one editor for the page's design, colours, background and type (the rules are in
   static/look.js, which the Worker uses too). Everything done here is a draft: the preview beside it wears it, while
   the page and this admin keep what is live until "Make it live", which sends every changed setting in one request
   (admSettings saves them in one batch), so a page is never half one look and half another. The draft stays in this
   tab (sessionStorage), so a reload keeps it; leaving with changes asks once (S.hold: go(), Back, beforeunload).
   The preview is the artist's own home page in one frame (/?look=…, which only previews), drawn at a real width and
   made small; the editor writes the draft's look into its <style id="look">. */
const LOOK_EDIT = ['look_design', 'look_key', 'look_machine', 'look_paper', 'look_species', 'look_water', 'look_glow', 'look_preset', 'look_accent', 'look_mine', 'look_back', 'look_back_v', 'look_dim', 'look_tex', 'look_tex_a', 'look_tex_s', 'look_grid_w', 'look_grid_s', 'look_blur', 'look_fade', 'look_type', 'look_tokens'];
/* small pictures for the cards of the Design row, in the colours each design would have */
function lookThumb(L, d, l, mode) {
  const p = L.palette({ ...l, design: d }, mode), fg = p.fg, ac = p.acc, ln = p.line, bg = p.bg;
  const art = {
    today: `<rect x="8" y="9" width="30" height="5" rx="1" fill="${fg}"/><rect x="8" y="18" width="40" height="2.5" fill="${ln}"/><rect x="8" y="24" width="22" height="2.5" fill="${ln}"/><rect x="8" y="32" width="14" height="6" rx="1" fill="${ac}"/><rect x="44" y="30" width="18" height="15" rx="2" fill="${p.panel}"/>`,
    field: `<path d="M0 30Q14 22 26 28T52 24T70 27V50H0Z" fill="${fg}" opacity=".35"/><path d="M0 38Q18 31 34 36T70 33V50H0Z" fill="${fg}" opacity=".7"/><circle cx="48" cy="17" r="6" fill="${ac}"/>`,
    signal: Array.from({ length: 22 }, (_, i) => { const a = i / 22 * 6.283; return `<circle cx="${(44 + Math.cos(a * 2) * 12 + Math.cos(a) * 6).toFixed(1)}" cy="${(25 + Math.sin(a * 3) * 9).toFixed(1)}" r="1.4" fill="${ac}"/>`; }).join('') + `<circle cx="10" cy="11" r="2.6" fill="${ac}"/><rect x="15" y="9" width="12" height="4" fill="${fg}"/>`,
    flyer: `<rect y="6" width="70" height="2.5" fill="${fg}"/><g transform="rotate(-4 30 28)"><rect x="7" y="15" width="40" height="11" fill="${fg}"/><rect x="7" y="29" width="30" height="11" fill="${fg}"/></g><rect x="50" y="34" width="14" height="7" fill="${ac}" transform="rotate(-4 57 37)"/>`,
    tape: `<rect x="10" y="8" width="50" height="34" rx="4" fill="${p.panel}" stroke="${fg}" stroke-width="1.4"/><rect x="15" y="13" width="40" height="11" fill="${bg}"/><rect x="15" y="15" width="40" height="2" fill="${ac}"/><circle cx="25" cy="33" r="4" fill="${fg}"/><circle cx="45" cy="33" r="4" fill="${fg}"/>`,
    blueprint: `<rect x="3" y="3" width="64" height="44" fill="none" stroke="${fg}" stroke-width=".8"/><path d="M14 38H56M20 38V22H42L50 14V38" fill="none" stroke="${fg}" stroke-width="1.2"/><circle cx="31" cy="30" r="6" fill="none" stroke="${fg}" stroke-width="1.2"/><circle cx="31" cy="30" r="1.6" fill="${ac}"/><path d="M14 43H56" stroke="${fg}" stroke-width=".6" stroke-dasharray="2 2"/>`,
    abyss: `<path d="M27 25C27 15 33 10 41 10S55 15 55 25C51 23 47 26 41 24S31 23 27 25Z" fill="${ac}" opacity=".35" stroke="${ac}" stroke-width="1"/>` + [30, 35, 41, 47, 52].map((x, i) => `<path d="M${x} 25Q${x + (i % 2 ? 3 : -3)} 33 ${x} 42" fill="none" stroke="${fg}" stroke-width=".7" opacity=".7"/>`).join('') + `<circle cx="36" cy="18" r="1.8" fill="${fg}"/><path d="M36 18L14 14H8" fill="none" stroke="${fg}" stroke-width=".6"/>`,
  }[d] || '';
  return `<svg viewBox="0 0 70 50" aria-hidden="true"><rect width="70" height="50" fill="${bg}"/>${art}</svg>`;
}
const lookSwatch = p => `<svg viewBox="0 0 70 50" aria-hidden="true"><rect width="70" height="50" fill="${p[0]}"/><rect y="34" width="70" height="16" fill="${p[1]}"/><rect x="8" y="10" width="30" height="5" rx="1" fill="${p[2]}"/><rect x="8" y="19" width="44" height="2.5" fill="${p[3]}"/><rect x="8" y="40" width="54" height="1.5" fill="${p[4]}"/></svg>`;
const TEXK = { look_tex_a: 'texA', look_tex_s: 'texS', look_grid_w: 'gridW', look_grid_s: 'gridS', look_blur: 'blur', look_fade: 'fade' };   // the setting and its name in lookOf
/* the Background row's cards: the base (a colour or a picture), then the texture over it */
const LOOK_BACK_ART = {
  none: '<rect x="8" y="8" width="54" height="34" rx="3" class="f"/><path d="M16 19h24M16 26h32M16 33h14"/>',
  picture: '<rect x="8" y="8" width="54" height="34" rx="3"/><circle cx="48" cy="18" r="5" class="f"/><path d="M8 38l15-13 10 8 8-6 21 13" class="f"/>',
};
const LOOK_TEX_ART = {
  none: '<rect x="8" y="8" width="54" height="34" rx="3"/>',
  grain: '<defs><pattern id="lk-gr" width="5" height="5" patternUnits="userSpaceOnUse"><circle cx="1.2" cy="1.5" r=".5" class="s" opacity=".45"/><circle cx="3.8" cy="3.6" r=".4" class="s" opacity=".3"/></pattern></defs><rect x="8" y="8" width="54" height="34" rx="3" fill="url(#lk-gr)"/>',
  grid: '<rect x="8" y="8" width="54" height="34" rx="3"/><path d="M20 8v34M32 8v34M44 8v34M56 8v34M8 19h54M8 30h54" opacity=".5"/>',
  noise: '<rect x="8" y="8" width="54" height="34" rx="3"/><path d="M14 30c6-9 13-9 18-3s12 5 16-2 9-7 10-4M14 22c5-6 11-6 15-2" opacity=".55"/><circle cx="22" cy="34" r="3" class="f" opacity=".4"/><circle cx="46" cy="17" r="4" class="f" opacity=".3"/>',
};
async function lookPage(st) {
  const L = S.lookLib ||= await import('/static/look.js');
  const KEEP = 'look-draft', narrow = matchMedia('(max-width: 759px)'), phone = () => narrow.matches;
  const norm = (k, v) => { try { return L.checkSetting(k, v ?? ''); } catch { return String(v ?? ''); } };
  const liveSet = () => Object.fromEntries(LOOK_EDIT.map(k => [k, norm(k, st[k])]));
  let D = liveSet(), PRE = [];
  try { PRE = (await api('admin/presets')).presets; } catch {}   // the owner's presets: at most 24 rows
  try { const o = JSON.parse(sessionStorage.getItem(KEEP) || 'null'), now = liveSet();   // a draft from this tab, made on what is still live
    if (o && LOOK_EDIT.every(k => norm(k, o.live?.[k]) === now[k])) for (const k of LOOK_EDIT) if (typeof o.draft?.[k] === 'string') D[k] = norm(k, o.draft[k]); } catch {}
  const all = () => ({ ...st, ...D }), look = () => L.lookOf(all());
  const changed = () => LOOK_EDIT.filter(k => norm(k, D[k]) !== norm(k, st[k]));
  const keepDraft = () => { try { changed().length ? sessionStorage.setItem(KEEP, JSON.stringify({ live: liveSet(), draft: D })) : sessionStorage.removeItem(KEEP); } catch {} };
  const V = { size: phone() ? 'phone' : 'laptop', mode: theme(), open: { design: true }, diff: false, code: false };

  /* what changed, in words: "Palette: Original → Clay" */
  const dzName = v => (L.DESIGNS[v || 'today'] || L.DESIGNS.today).name;
  const backName = v => v === 'picture' ? 'Picture' : 'Plain colour';   // 'grain' is from before textures: a plain colour with Grain over it
  const texName = s => L.TEXTURES[L.lookOf(s).tex];
  const texWord = k => [L.TEX[k][3], v => (v || L.TEX[k][2]) + (k === 'look_tex_a' || k === 'look_fade' ? ' %' : k === 'look_tex_s' ? '' : ' px')];
  const WORDS = { look_design: ['Design', dzName], look_key: ['Picture of the design', (v, s) => 'Seed ' + L.keyOf(s)],
    look_machine: ['Machine', v => v ? L.MACHINES[v] : 'from your seed'], look_paper: ['Paper', v => (L.DESIGNS.blueprint.paper[v] || L.DESIGNS.blueprint.paper.cyanotype)[0]],
    look_species: ['Creature', v => v ? L.SPECIES[v] : 'from your seed'], look_water: ['Water', v => L.DESIGNS.abyss.water[v] || L.DESIGNS.abyss.water.deep],
    look_glow: ['Glow', v => (L.DESIGNS.abyss.glow[v] || L.DESIGNS.abyss.glow.spore)[0]],
    look_preset: ['Palette', v => L.PRESETS[v]?.name || 'Original'], look_accent: ['Accent', v => L.ACCENTS[v]?.[0] || 'Ember'],
    look_back: ['Background', backName], look_dim: ['Picture strength', v => (v || L.DIM[2]) + ' %'], look_type: ['Type', v => L.TYPES[v]?.[0] || 'Swiss'],
    look_tex: ['Texture', (v, s) => texName(s)], ...Object.fromEntries(Object.keys(L.TEX).map(k => [k, texWord(k)])) };
  const words = () => { const a = st, b = all(), out = [];
    for (const k of changed()) {
      if (k === 'look_mine') { const ma = L.lookOf(a).mine, mb = L.lookOf(b).mine;
        for (const m of ['light', 'dark']) for (const [c, t] of [['bg', 'background'], ['fg', 'text'], ['acc', 'accent']]) { const x = ma[m]?.[c], y = mb[m]?.[c]; if (x !== y) out.push(`Own ${t}, ${m} version: ${x || 'none'} → ${y || 'none'}`); } }
      else if (k === 'look_back_v') out.push('Picture: a new one');
      else if (k === 'look_tokens') { const ta = L.lookOf(a).tokens, tb = L.lookOf(b).tokens, own = 'the design’s own', num = (t, v) => `${v ?? t[6]}${L.tokUnit(t) && ' ' + L.tokUnit(t)}`;
        for (const t of L.TOKENS) if (t[3] === 'colour') { for (const m of ['light', 'dark']) { const x = ta[m]?.[t[0]], y = tb[m]?.[t[0]]; if (x !== y) out.push(`${t[2]}, ${m} version: ${x || own} → ${y || own}`); } }
          else if (ta[t[0]] !== tb[t[0]]) out.push(`${t[2]}: ${num(t, ta[t[0]])} → ${num(t, tb[t[0]])}`); }
      else if (k === 'look_back' && backName(a[k]) === backName(b[k])) continue;   // from before textures: Grain is the texture now
      else { const [t, f] = WORDS[k]; out.push(`${t}: ${f(a[k], a)} → ${f(b[k], b)}`); } }
    return out; };
  const palName = s => { const l = L.lookOf(s), D0 = L.DESIGNS[l.design]; return l.mine.light || l.mine.dark ? 'own colours' : l.preset === 'original' && D0.tones ? `${D0.name}’s own colours` : L.PRESETS[l.preset].name; };
  const summary = s => { const l = L.lookOf(s); return [dzName(l.design), palName(s), L.ACCENTS[l.accent][0], l.back !== 'none' && backName(l.back).toLowerCase(), L.TYPES[l.type][0]].filter(Boolean).join(' · '); };

  /* the preview: the home page in one frame, dressed in the draft */
  const frame = h('iframe.le-frame', { title: 'Preview of your page', tabIndex: -1 }), view = h('div.le-view', frame), cap = h('p.le-scale');
  const src = () => { const l = look(); return `/?look=${l.design}&lkey=${L.keyOf(all())}` + (l.design === 'blueprint' ? `&lmach=${l.machine}&lpaper=${l.paper}` : l.design === 'abyss' ? `&lspec=${l.species}&lwater=${l.water}&lglow=${l.glow}` : ''); };
  const dress = () => { let doc = null; try { doc = frame.contentDocument; } catch {} const s = doc?.getElementById('look'); if (!s) return;
    s.textContent = L.lookCss(look()); doc.documentElement.setAttribute('data-theme', V.mode); };   // the design hears data-theme and draws again
  /* the preview is for looking, scrolling and playing: its links lead nowhere, so it stays the page being edited */
  frame.addEventListener('load', () => { dress(); frame.contentDocument?.addEventListener('click', e => { if (e.target.closest?.('a[href]')) { e.preventDefault(); e.stopImmediatePropagation(); } }, true); });
  /* another design or key loads the frame again, in place: the browser's Back stays the page's own */
  const show = () => { const s = src(); if (frame.dataset.at === s) return dress(); frame.dataset.at = s;
    if (frame.contentWindow && frame.getAttribute('src')) frame.contentWindow.location.replace(new URL(s, location.href).href); else frame.setAttribute('src', s); };
  const fit = () => { const W = view.clientWidth, H = view.clientHeight; if (!W || !H) return;
    const ph = V.size === 'phone', vw = ph ? 390 : 1280, vh = 844, s = ph ? Math.min(1, (H - 24) / vh, (W - 24) / vw) : Math.min(1, W / vw);
    frame.style.width = vw + 'px'; frame.style.height = (ph ? vh : H / s) + 'px';   // live measurements: the page at its real width, made to fit
    frame.style.transform = `translate(${ph ? (W - vw * s) / 2 : 0}px, ${ph ? Math.max(12, (H - vh * s) / 2) : 0}px) scale(${s})`;
    view.classList.toggle('le-phone', ph); cap.textContent = `${ph ? 'Phone' : 'Laptop'}, ${vw.toLocaleString('en')} px wide, shown at ${Math.round(s * 100)} %`; };
  let fitting = 0; new ResizeObserver(() => { cancelAnimationFrame(fitting); fitting = requestAnimationFrame(fit); }).observe(view);   // the next frame: the caption's new text may move the view again

  const seg = (label, opts, get, set) => h('div.seg', { role: 'group', 'aria-label': label }, opts.map(([v, t]) => h('button' + (get() === v ? '.on' : ''), { type: 'button', 'data-v': v, 'aria-pressed': String(get() === v),
    onclick: e => { set(v); for (const b of e.currentTarget.parentNode.children) { const on = b.dataset.v === get(); b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); } } }, t)));
  const head = h('header.le-head', admIc('look'), h('div', h('h1', 'Look'), h('p', 'Design, colours, background and type of your page. Visitors see a change once you make it live.')),
    h('div.le-tools', seg('Preview size', [['laptop', 'Laptop'], ['phone', 'Phone']], () => V.size, v => { V.size = v; fit(); }),
      seg('Preview light or dark', [['light', 'Light'], ['dark', 'Dark']], () => V.mode, v => { V.mode = v; dress(); draw(); })));
  const body = h('div.le-body'), bar = h('div.le-save');
  /* Controls or Code: the code view is the values as a list, and the CSS they make, to read (a laptop's; not on a phone) */
  const capT = h('span.t-cap', 'Edit'), pan = h('aside.le-pan', { 'aria-label': 'Edit the look' },
    h('div.le-pan-top', capT, seg('Controls or code', [['controls', 'Controls'], ['code', 'Code']], () => V.code ? 'code' : 'controls', v => { V.code = v === 'code'; draw(); })), body, bar);
  const el = h('div.le', h('a.le-up', { href: '/admin' }, admIc('back'), h('span', 'All pages')), h('div.le-mid', head, view, cap), pan);

  /* a change to the draft: the preview follows, and the panel says what is not live yet */
  const set = patch => { Object.assign(D, patch); keepDraft(); show(); draw(); };
  const sec = (id, title, val, mark, ...kids) => { const d = h('details.le-sec', { 'data-sec': id, open: !!V.open[id] },
      h('summary', h('b', title, mark && h('span.le-mark', { title: 'Not live yet', role: 'img', 'aria-label': 'not live yet' })), h('span.le-val', val), admIc('next', '.le-go')), h('div.le-in', kids));
    d.ontoggle = () => { V.open[id] = d.open; }; return d; };
  const pick = (on, art, name, o) => h('button.le-pick', { type: 'button', 'aria-pressed': String(!!on), ...o }, drawn('span.le-art', {}, art), h('span', name));
  const sub = (cap, ...kids) => h('div.le-sub', h('span.t-cap', cap), kids);
  const note = t => h('p.le-note', t);
  const mineOf = s => { try { return JSON.parse(s.look_mine || '{}') || {}; } catch { return {}; } };
  const setMine = (k, v) => { const m = mineOf(D), md = { ...(m[V.mode] || {}) }; if (v) md[k] = v.toLowerCase(); else delete md[k];
    if (Object.keys(md).length) m[V.mode] = md; else delete m[V.mode]; set({ look_mine: Object.keys(m).length ? JSON.stringify(m) : '' }); };
  /* the presets (look_presets): colours, or a whole look ("more"), saved at once and never live */
  const themes = () => PRE;
  const wear = t => { const m = t.more && { ...t.more };
    if (m?.look_back === 'picture' && !m.look_back_v) { if (look().backV) m.look_back_v = look().backV; else m.look_back = 'none'; }   // from before looks kept their picture
    return { look_preset: t.preset, look_accent: t.accent, look_mine: Object.keys(t.mine).length ? JSON.stringify(t.mine) : '', ...m }; };
  const presets = async (call, said) => { try { PRE = (await call).presets; } catch (e) { toast(`Not saved: ${e.message}`); return false; }
    draw(); if (said) toast(...said); return true; };
  const keepPreset = t => api('admin/presets', { kind: t.more ? 'look' : 'palette', name: t.name, body: t, ...(t.created ? { created: t.created } : {}) });
  const chip = (t, on) => { const c = ['light', 'dark'].map(m => L.palette(L.themeLook(t), m)), p = c[V.mode === 'dark' ? 1 : 0];
    return h('span.le-chip' + (on ? '.on' : ''), h('button', { type: 'button', 'data-theme': t.name, 'aria-label': `Apply ${t.name}`, onclick: () => set(wear(t)) },
      h('i', { 'aria-hidden': 'true' }, [p.bg, p.fg, p.acc].map(x => h('b', { style: `--c:${x}` }))), t.name),
      h('button', { type: 'button', 'aria-label': `Delete ${t.name}`, title: 'Delete', onclick: () =>
        presets(api('admin/presets/' + t.id, undefined, 'DELETE'), [`“${t.name}” deleted.`, { label: 'Undo', run: () => presets(keepPreset(t)) }]) }, I('close'))); };

  function draw() {
    const l = look(), mode = V.mode, p = L.palette(l, mode), ph = phone(), ch = (...ks) => ks.some(k => norm(k, D[k]) !== norm(k, st[k]));
    const D0 = L.DESIGNS[l.design], tones = l.preset === 'original' && D0.tones, b = L.basics(l, mode), m = l.mine[mode] || {};
    const first = !lookTouched(st) && !st.look_design && !changed().length;
    const y = body.scrollTop, kids = [];
    capT.textContent = V.code && !ph ? 'Code: your values' : 'Edit';
    if (V.code && !ph) { setKids(body, h('div.le-code', codeView(l, mode, p, b, m))); body.scrollTop = y; drawSave(); return; }
    if (first) kids.push(h('p.le-hello', 'Your page wears ', h('b', 'Today'), ' with its first colours. Try anything here: visitors see nothing of it until you press ', h('b', 'Make it live'), '.'));
    const looks = themes().filter(t => t.more), pals = themes().filter(t => !t.more);
    if (!ph && looks.length) kids.push(sec('looks', 'Saved looks', `${looks.length} saved`, false, note('A whole look: colours, background and type. Applying one changes the preview only.'),
      h('div.le-chips', looks.map(t => chip(t, false)))));
    /* 1. the design, and its own settings */
    const cur = l.design, R = D0.retired && st.look_flyer_note !== cur && cur === L.lookOf(st).design ? D0 : null, was = st.look_design_was || 'today';
    const keyRow = D0.key && sub(`Picture of ${D0.name}`, h('div.le-row', h('span.le-mono', 'Seed ' + L.keyOf(all())),
        h('button.btn.sm', { type: 'button', 'data-key': '', onclick: () => set({ look_key: String(Math.floor(Math.random() * 1e9)) }) }, 'Another one'),
        h('button.btn.sm.le-quiet', { type: 'button', disabled: !ch('look_key'), onclick: () => set({ look_key: norm('look_key', st.look_key) }) }, 'The live one')),
      note(`Every seed draws another ${cur === 'field' ? 'landscape' : cur === 'blueprint' ? 'machine' : cur === 'abyss' ? 'creature' : 'figure'}; the same seed always draws the same.`));
    const bp = D0.paper && [sub('Machine', machineSel(l.machine)),
      sub('Paper', seg('Paper', Object.entries(D0.paper).map(([v, [t]]) => [v, t]), () => look().paper, v => set({ look_paper: v === 'cyanotype' ? '' : v })))];
    const ab = D0.glow && [sub('Creature', speciesSel(l.species)),
      sub('Water', seg('Water', Object.entries(D0.water), () => look().water, v => set({ look_water: v === 'deep' ? '' : v }))),
      sub('Glow', seg('Glow', Object.entries(D0.glow).map(([v, [t]]) => [v, t]), () => look().glow, v => set({ look_glow: v === 'spore' ? '' : v }))),
      note('Dark water stays dark in the light version too; pale water is ink on pale paper there. The glow brings its own colours while the palette is the first one and the accent is Ember.')];
    kids.push(sec('design', 'Design', D0.name, ch('look_design', 'look_key', 'look_machine', 'look_paper', 'look_species', 'look_water', 'look_glow'),
      R && h('div.le-warn', h('p', h('b', `${R.name} is retired. `), `Your page keeps it for as long as you like. ${L.DESIGNS[R.retired].name} takes its place: ${L.DESIGNS[R.retired].about.replace(/^./, x => x.toLowerCase())}`),
        h('div.le-row', h('button.btn.sm.solid', { type: 'button', onclick: () => set({ look_design: R.retired }) }, `Try ${L.DESIGNS[R.retired].name}`),
          h('button.btn.sm', { type: 'button', onclick: async () => { try { await api('admin/settings', { look_flyer_note: cur }); } catch (e) { return toast(`Not saved: ${e.message}`); }
            st.look_flyer_note = S.site.settings.look_flyer_note = cur; draw(); } }, `Keep ${R.name}`))),
      h('div.le-picks.le-n' + L.offered(L.lookOf(st).design).length, { role: 'group', 'aria-label': 'Design' }, L.offered(L.lookOf(st).design).map(d => pick(d === cur, lookThumb(L, d, l, mode), L.DESIGNS[d].name, { 'data-design': d, onclick: () => set({ look_design: d === 'today' ? '' : d }) }))),
      h('p.le-lead', D0.about), keyRow, bp, ab,
      cur === 'tape' && note('Releases are split into Side A and Side B by themselves. Nothing to set.'),
      cur === 'today' && note('Today has no settings of its own.'),
      was !== cur && L.DESIGNS[was] && h('div.le-row', h('button.btn.sm', { type: 'button', onclick: () => set({ look_design: was === 'today' ? '' : was }) }, `Back to ${L.DESIGNS[was].name}`), h('span.le-note', `Your page had ${L.DESIGNS[was].name} before.`))));
    /* 2. the palette */
    const own = !!(l.mine.light || l.mine.dark);
    kids.push(sec('palette', 'Palette', own ? 'Own colours' : tones ? `${D0.name}’s own` : L.PRESETS[l.preset].name, ch('look_preset') || ch('look_mine'),
      h('div.le-picks.le-n5', { role: 'group', 'aria-label': 'Palette' }, Object.entries(L.PRESETS).map(([k, pr]) => pick(l.preset === k && !own, k === 'original' && D0.tones ? lookThumb(L, cur, { ...l, preset: 'original', accent: 'ember', mine: {} }, mode) : lookSwatch(pr[mode]),
        k === 'original' && D0.tones ? D0.name : pr.name, { 'data-preset': k, onclick: () => set({ look_preset: k, look_mine: '' }) }))),
      D0.tones && note(`${D0.name} brings its own colours. They stay while the palette is the first one and the accent is Ember.`),
      !ph && sub('Your palettes', pals.length ? h('div.le-chips', pals.map(t => chip(t, own && L.sameTheme(t, L.themeOf({ preset: l.preset, accent: l.accent, mine: l.mine }))))) : note('None saved yet. Save the colours you mix with Save as preset.'))));
    /* 3. the accent, and colours of one's own for the version the preview shows */
    const fixes = [L.contrast(b.fg, b.bg) < L.MIN_TEXT && 'the text', L.contrast(b.acc, b.bg) < (l.design !== 'today' ? L.MIN_TEXT : L.MIN_ACCENT) && 'the accent'].filter(Boolean);
    const ownRow = (k, t) => { const curC = m[k] || b[k], hex = h('input.le-hex', { type: 'text', value: m[k] || '', placeholder: curC, spellcheck: false, 'aria-label': `${t}, as #rrggbb`, 'data-ownhex': k,
        onchange: e => { const v = e.target.value.trim(); if (!v || L.isHex(v)) setMine(k, v); else { e.target.setCustomValidity('A colour as # and six digits or letters, like #b5502f.'); e.target.reportValidity(); } } });
      return h('label.le-fld', h('span', t), h('span.le-duo', h('input', { type: 'color', value: curC, 'data-own': k, 'aria-label': `${t}, pick`, onchange: e => setMine(k, e.target.value) }), hex),
        h('button.btn.sm.le-quiet', { type: 'button', 'data-ownclear': k, disabled: !m[k], onclick: () => setMine(k, '') }, 'Clear')); };
    kids.push(sec('accent', 'Accent and own colours', m.acc ? 'Own accent' : L.ACCENTS[l.accent][0], ch('look_accent') || ch('look_mine'),
      h('div.le-dots', { role: 'group', 'aria-label': 'Accent' }, Object.entries(L.ACCENTS).map(([k, a]) => h('button.le-dot', { type: 'button', 'data-acc': k, title: a[0], 'aria-label': a[0], 'aria-pressed': String(l.accent === k && !m.acc), style: `--c:${a[mode === 'dark' ? 2 : 1]}`,
        onclick: () => { const mm = mineOf(D); for (const md of ['light', 'dark']) if (mm[md]) { delete mm[md].acc; if (!Object.keys(mm[md]).length) delete mm[md]; } set({ look_accent: k, look_mine: Object.keys(mm).length ? JSON.stringify(mm) : '' }); } }))),
      !ph && sub(`Own colours, ${mode} version`, ownRow('bg', 'Background'), ownRow('fg', 'Text'), ownRow('acc', 'Accent'),
        h('p.le-read', { 'aria-live': 'polite' }, h('span', 'Text ', h('b' + (L.contrast(b.fg, b.bg) >= L.MIN_TEXT ? '.ok' : '.low'), L.contrast(b.fg, b.bg).toFixed(1) + ' : 1')), h('span', 'Accent ', h('b' + (L.contrast(b.acc, b.bg) >= L.MIN_ACCENT ? '.ok' : '.low'), L.contrast(b.acc, b.bg).toFixed(1) + ' : 1'))),
        fixes.length > 0 && h('p.le-warn', `Your page shows ${fixes.join(' and ')} a little ${p.light ? 'darker' : 'lighter'}, so it can be read. The preview shows it that way too.`),
        note(`Panels, lines and quiet text are worked out from these three. The ${mode === 'light' ? 'dark' : 'light'} version keeps its own: switch the preview to ${mode === 'light' ? 'Dark' : 'Light'} to set it.`))));
    /* 4. the background */
    const dimMax = Math.min(L.dimMax(l, 'light'), L.dimMax(l, 'dark')), dimOut = h('output', `${l.dim} %`), dimNote = note('');
    const sayDim = v => { dimOut.textContent = `${v} %`; dimNote.textContent = v > dimMax ? `Your page stops at ${dimMax} %: with more, text could get hard to read on parts of a picture.` : 'At most 40 %: above that, text over the brightest or darkest part of a picture could not be read.'; };
    sayDim(l.dim);
    /* a slider of a texture setting: the preview follows as it moves, the draft takes it when let go */
    const slide = (k, cap, unit = '') => { const [lo, hi, , name] = L.TEX[k], out = h('output', `${l[TEXK[k]]}${unit}`);
      const i = range({ min: lo, max: hi, value: l[TEXK[k]], label: name, oninput: v => { out.textContent = `${v}${unit}`; D[k] = String(v); dress(); }, onchange: v => set({ [k]: String(v) }) });
      i.dataset.tex = k; return h('div.le-slider', h('span', cap), i, out); };
    const pic = l.back === 'picture';
    kids.push(sec('back', 'Background', [backName(l.back), l.tex !== 'none' && L.TEXTURES[l.tex]].filter(Boolean).join(' · '), ch('look_back', 'look_back_v', 'look_dim', 'look_tex', ...Object.keys(L.TEX)),
      h('div.le-picks.le-n2', { role: 'group', 'aria-label': 'Background' }, ['none', 'picture'].map(k => pick((k === 'picture') === pic, `<svg viewBox="0 0 70 50" class="le-line" aria-hidden="true">${LOOK_BACK_ART[k]}</svg>`, backName(k),
        { 'data-back': k, onclick: () => k === 'picture' ? (l.backV ? set({ look_back: 'picture' }) : upload()) : pic && set({ look_back: 'none' }) }))),
      pic && [h('div.le-row', h('button.btn.sm', { type: 'button', onclick: upload }, 'Another picture'), h('span.le-note', 'JPEG, PNG or WebP. It is made smaller for the page.')),
        h('div.le-slider', h('span', 'Strength'), range({ min: L.DIM[0], max: L.DIM[1], value: l.dim, label: 'How much of the picture shows',
          oninput: v => { sayDim(v); D.look_dim = String(v); dress(); }, onchange: v => set({ look_dim: String(v) }) }), dimOut), dimNote,
        /* the phone editor leaves blur and reach out: a small screen shows too little of the picture to judge them */
        !ph && [slide('look_blur', 'Blur', ' px'), slide('look_fade', 'Reaches', ' %'), note('Reaches: how far down the page the picture goes before it fades into the colour.')]],
      sub('Texture', h('div.le-picks.le-n4', { role: 'group', 'aria-label': 'Texture' }, Object.entries(L.TEXTURES).map(([k, t]) => pick(l.tex === k, `<svg viewBox="0 0 70 50" class="le-line" aria-hidden="true">${LOOK_TEX_ART[k]}</svg>`, t,
          { 'data-tex': k, onclick: () => set({ look_tex: k }) }))),
        l.tex !== 'none' && slide('look_tex_a', 'Amount', ' %'),
        (l.tex === 'grain' || l.tex === 'noise') && slide('look_tex_s', 'Size'),
        l.tex === 'grid' && [slide('look_grid_w', 'Lines', ' px'), slide('look_grid_s', 'Spacing', ' px')])));
    /* 5. the type */
    if (!ph) kids.push(sec('type', 'Type', L.TYPES[l.type][0], ch('look_type'),
      h('div.le-picks.le-n3', { role: 'group', 'aria-label': 'Type' }, Object.entries(L.TYPES).map(([k, [t, , f]]) => pick(l.type === k, `<svg viewBox="0 0 70 50" aria-hidden="true"><rect width="70" height="50" fill="${p.bg}"/><text x="10" y="33" font-size="22" font-weight="700" fill="${p.fg}" style="font-family:${f}">Aa</text></svg>`, t,
        { 'data-type': k, onclick: () => set({ look_type: k }) }))),
      h('p.le-lead', `${L.TYPES[l.type][1]}. Headings only; running text stays as it is.`),
      l.design === 'signal' && note('Signal sets its headings in the system’s own type; your choice does not show there.')));
    kids.push(h('p.le-hello.le-see', 'The order of the sections on your home page, and hiding one, is in ', h('a', { href: '/admin/sections' }, 'Sections'), '.'));
    if (ph) kids.push(h('p.le-hello', 'Own colours, type and saved presets are in the full editor: open Look on a laptop or a wider screen.'));
    setKids(body, kids);
    body.scrollTop = y;
    drawSave();
  }
  /* The code view (A): the values the page is built from, for the version shown, as a list; under it the CSS the page
     gets, to read. Each value has its rule (look.js, checkSetting): one outside it is not taken, and the row says why */
  function codeView(l, mode, p, b, m) {
    const T = l.tokens, tk = T[mode] || {}, own = 'Back to the design’s own';
    const setTok = (k, v, colour) => { const o = JSON.parse(JSON.stringify(T));
      if (colour) { const c = { ...(o[mode] || {}) }; if (v === '') delete c[k]; else c[k] = v; if (Object.keys(c).length) o[mode] = c; else delete o[mode]; }
      else if (v === '') delete o[k]; else o[k] = v;
      try { set({ look_tokens: L.checkSetting('look_tokens', JSON.stringify(o)) }); return ''; } catch (e) { return e.message; } };
    const back = (code, on, run) => h('button.le-tback', { type: 'button', disabled: !on, title: own, 'aria-label': `${code}: ${own.toLowerCase()}`, onclick: run },
      drawn('span', { 'aria-hidden': 'true' }, '<svg viewBox="0 0 16 16"><path d="M3.2 8a4.8 4.8 0 1 0 1.5-3.5M4.4 2.2v2.6H7" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>'));
    const row = (code, name, ctl, on, run, say) => { const msg = h('p.le-tmsg', { hidden: !say }, say || '');
      return [h('div.le-tok', { 'data-tok': code }, h('code', code, h('small', name)), typeof ctl === 'function' ? ctl(msg) : ctl, back(code, on, run), msg)]; };
    const refuse = (msg, why) => { msg.textContent = why; msg.hidden = !why; msg.classList.toggle('bad', !!why); };
    const colour = (code, name, value, ph0, put, on, run, say) => row(code, name, msg => h('span.le-duo', h('input', { type: 'color', value: value || ph0, 'aria-label': `${code}, pick`, onchange: e => put(e.target.value) }),
      h('input.le-hex', { type: 'text', value: value || '', placeholder: ph0, spellcheck: false, 'aria-label': code, onchange: e => { const v = e.target.value.trim().toLowerCase();
        if (v && !L.isHex(v)) return refuse(msg, `${code} is written as # and six digits or letters, like #b5502f.`); refuse(msg, put(v)); } })), on, run, say);
    const kids = [h('p.le-note', `The values your page is built from, for its ${mode} version (Light and Dark are at the top). Change one and the preview follows; a value outside its range is not taken. Nothing here can break your page or the admin.`)];
    for (const [k, code, name] of [['bg', '--bg', 'Background'], ['fg', '--fg', 'Text'], ['acc', '--acc', 'Accent']])
      kids.push(colour(code, name, m[k], b[k], v => { setMine(k, v); return ''; }, !!m[k], () => setMine(k, '')));
    for (const t of L.TOKENS) {
      if (t[3] === 'colour') { const v = tk[t[0]], used = p[t[0]];
        const say = v && v !== used ? (t[0] === 'panel' ? 'Not used: the text could not be read on it.' : `Your page shows it ${p.light ? 'darker' : 'lighter'}, so it can be read: ${used}.`) : '';
        kids.push(colour(t[1], t[2], v, used, x => setTok(t[0], x, true), !!v, () => setTok(t[0], '', true), say)); }
      else kids.push(row(t[1], `${t[2]}, ${t[3] === 'em' ? `${t[4]} to ${t[5]}\u00a0em` : `${t[4]}–\u2060${t[5]}${t[3] === 'px' ? '\u00a0px' : ''}`}`, msg => h('span.le-duo', h('i'), h('input.le-hex', { type: 'text', value: T[t[0]] ?? '', placeholder: `${t[6]}${L.tokUnit(t)}`, spellcheck: false, inputmode: 'decimal', 'aria-label': t[1],
        onchange: e => { const s = e.target.value.trim().replace(/(px|em)$/i, '').trim(); refuse(msg, setTok(t[0], s, false)); } })), T[t[0]] != null, () => setTok(t[0], '', false)));
      if (t[0] === 'rl') kids.push(row('--f-head', 'Heading type', h('span.le-duo', h('i'), select({ name: 'look_type', value: l.type, 'aria-label': '--f-head', onchange: e => set({ look_type: e.target.value }) },
        Object.entries(L.TYPES).map(([x, [n]]) => [x, n]))), l.type !== 'swiss', () => set({ look_type: 'swiss' })));
    }
    kids.push(h('div.le-sub', h('span.t-cap', 'What your page gets'), h('pre.le-css', { 'aria-label': 'The CSS your page gets, to read' },
      L.lookCss(l).replace(/url\("data:[^"]*"\)/g, 'url(…)').replace(/;/g, ';\n  ').replace(/\{/g, ' {\n  ').replace(/\}/g, '\n}') || '/* nothing: your page is the stylesheet as it is */')));
    return kids;
  }
  /* Blueprint's machine, in the site's own list */
  const speciesSel = v => select({ name: 'look_species', value: v, 'aria-label': 'Creature', onchange: e => set({ look_species: e.target.value }) }, [['', 'From your seed'], ...Object.entries(L.SPECIES)]);
  const machineSel = v => select({ name: 'look_machine', value: v, 'aria-label': 'Machine', onchange: e => set({ look_machine: e.target.value }) }, [['', 'From your seed'], ...Object.entries(L.MACHINES)]);
  /* the save bar: the state in words, what is live, and one primary button */
  function drawSave() {
    const w = words(), n = changed().length && w.length;
    setKids(bar, h('div.le-state',
      n ? h('button.le-n', { type: 'button', 'aria-expanded': String(V.diff), 'aria-controls': 'le-diff', onclick: () => { V.diff = !V.diff; drawSave(); } }, h('i'), `${n === 1 ? '1 change' : n + ' changes'} not live yet`, admIc('next', '.le-go'))
        : h('span.le-n.le-ok', h('i'), 'Everything here is live'),
      n > 0 && V.diff && h('ul', { id: 'le-diff' }, w.map(x => h('li', x))),
      h('small', 'Live now: ' + summary(st)),
      n > 0 && h('button.btn.sm.le-quiet.le-undo', { type: 'button', onclick: () => { const was = { ...D }; D = liveSet(); keepDraft(); show(); draw();
        toast('Back to what is live.', { label: 'Undo', run: () => { D = was; keepDraft(); show(); draw(); } }); } }, 'Back to live')),
      h('div.le-acts', h('button.btn.solid', { type: 'button', id: 'le-live', disabled: !n, onclick: goLive }, 'Make it live'),
        !phone() && h('button.btn', { type: 'button', onclick: savePreset }, 'Save as preset')));
  }
  /* Make it live: every changed setting in one request; then this admin wears it too */
  async function goLive() {
    const ks = changed(); if (!ks.length) return true;
    const patch = Object.fromEntries(ks.map(k => [k, D[k]])), newDesign = ks.includes('look_design');
    if (newDesign) patch.look_design_was = norm('look_design', st.look_design);
    const btn = $('#le-live'); if (btn) btn.disabled = true;
    try { await api('admin/settings', patch); } catch (e) { toast(`Not live: ${e.message}`); drawSave(); return false; }
    Object.assign(st, patch); Object.assign(S.site.settings, patch); D = liveSet(); keepDraft();
    ($('#look') || document.head.appendChild(h('style', { id: 'look' }))).textContent = L.lookCss(L.lookOf(st)); UP_INK = null;
    $('meta[name=theme-color]')?.setAttribute('content', getComputedStyle(document.documentElement).getPropertyValue('--bg').trim());
    document.querySelectorAll('img[data-art]').forEach(im => { im.src = art(im.dataset.art); });
    if (newDesign) document.documentElement.dataset.lookStale = '1';   // the page in this tab still has the design it was opened with
    V.diff = false; draw();
    toast('Live. Visitors see the new look now.', { label: 'See your page', run: () => location.assign('/') });
    return true;
  }
  /* a picture: uploaded at once, but on the page only once the look with it is made live */
  function upload() {
    const f = h('input', { type: 'file', accept: 'image/*', onchange: async () => { const file = f.files[0]; if (!file) return;
      toast('Uploading the picture…');
      try { const r = await fetch('/api/admin/look/back', { method: 'PUT', headers: { 'X-Site': '1' }, body: await jpeg(file, 2000) }), j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error || 'Upload failed');
        set({ look_back: 'picture', look_back_v: String(j.v) }); toast('The picture is in the preview. Visitors see it once you make it live.');
      } catch (e) { toast(`Not uploaded: ${e.message}`); } } });
    f.click();
  }
  /* Save as preset: the colours, or the whole look, under a name; never live */
  async function savePreset() {
    const list = themes(), name = h('input', { type: 'text', maxLength: 40, autocomplete: 'off', 'aria-label': 'Name' }), whole = h('input', { type: 'radio', name: 'le-w', value: 'look' });
    const colours = h('input', { type: 'radio', name: 'le-w', value: 'palette', checked: true });
    const ok = await ask({ title: 'Save as preset', lead: 'Keep what you see under a name, to come back to it or try it again later. A preset is not live.',
      body: [h('label.f', h('span', 'Name'), name), h('fieldset.le-what', h('legend.t-cap', 'What it keeps'),
        h('label.le-opt', colours, h('span', 'The colours', h('small', 'Palette, accent and own colours, light and dark. Goes with any design.'))),
        h('label.le-opt', whole, h('span', 'The whole look', h('small', 'The colours, the background and the type.'))))],
      buttons: [{ label: 'Save preset', value: true, solid: true }] });
    if (!ok) return;
    const l = look(), t = L.themeOf({ name: name.value, preset: l.preset, accent: l.accent, mine: l.mine, ...(whole.checked ? { more: L.moreOf(all()) } : {}) });
    const why = !t.name ? 'Give it a name.' : list.some(x => x.name.toLowerCase() === t.name.toLowerCase()) ? 'You have one with this name. Choose another.'
      : list.filter(x => !x.more === !t.more).length >= L.MAX_THEMES ? `You have ${L.MAX_THEMES} ${t.more ? 'saved looks' : 'palettes'} already, the most there can be. Delete one first.` : '';
    if (why) return toast(`Not saved: ${why}`);
    presets(keepPreset(t), [`Saved “${t.name}”. It is in ${t.more ? 'Saved looks' : 'Your palettes'}; nothing went live.`]);
  }
  /* leaving with changes: one question, three answers */
  S.hold = { at: location.pathname, dirty: () => changed().length > 0, ask: async go2 => {
    const n = words().length || changed().length;
    const v = await ask({ title: `${n === 1 ? '1 change is' : n + ' changes are'} not live`, lead: `If you leave now, they are gone. Your page keeps what is live: ${summary(st)}.`, cancel: 'Stay here',
      buttons: [{ label: 'Leave without them', value: 'leave' }, { label: 'Make it live and go', value: 'live', solid: true }] });
    if (v === 'leave') { D = liveSet(); keepDraft(); S.hold = null; go2(); }
    else if (v === 'live' && await goLive()) { S.hold = null; go2(); } } };
  narrow.onchange = () => { if (!el.isConnected) return narrow.onchange = null; V.size = phone() ? 'phone' : V.size; draw(); fit(); };
  draw(); show();
  /* the frame is as high as the window: measured from where it starts (the header above it) */
  const tall = () => { if (!el.isConnected) return removeEventListener('resize', tall); el.style.setProperty('--le-y', Math.round(el.getBoundingClientRect().top + scrollY) + 'px'); };
  addEventListener('resize', tall); requestAnimationFrame(tall);
  return el;
}

/* Admin → Set-up → Updates (B2): the version of Mycel this site runs, from updates.json through /api/site, and what came
   with it. The version is part of the files, so a site made with the Deploy button knows it too. */
/* Admin → Set-up → Updates (B2). What the build saw (S.site.mycel.stamp: the repository, whether the updates workflow is
   there, paused, the last update commit) and the newest version on the site's channel, which this page reads from GitHub
   itself. Every action happens on GitHub for now: a window says the three clicks, then opens the page. */
const UPD_SOURCE = 'mycel-music/mycel-site', UPD_LATE_DAYS = 2;
const updWhere = () => { const st = S.site.mycel?.stamp || {}, ok = (v, re) => typeof v === 'string' && re.test(v) && !v.includes('..');
  return { source: ok(st.source, /^[\w-]+\/[\w.-]+$/) ? st.source : UPD_SOURCE, channel: ok(st.channel, /^[\w.\/-]+$/) ? st.channel : 'stable' }; };
const updRaw = file => { const { source, channel } = updWhere(); return `https://raw.githubusercontent.com/${source}/${channel}/${file}`; };
/* the newest version on the channel, or null when GitHub can't be reached; kept for an hour in this tab */
async function updNewest() {
  const url = updRaw('updates.json'), key = 'mycel-newest ' + url;
  try { const c = JSON.parse(sessionStorage.getItem(key)); if (c && Date.now() - c.at < 36e5) return c.v; } catch {}
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(6000) }), v = r.ok ? (await r.json()).versions?.[0] : null;
    if (!v || typeof v.version !== 'string') return null;
    sessionStorage.setItem(key, JSON.stringify({ at: Date.now(), v })); return v;
  } catch { return null; }
}
/* which of the six states: off, ok, coming, paused, undone, late; or none when the build said nothing (wrangler dev,
   or a site built before this) */
/* after Open GitHub in "Turn on updates" the site needs a new build before it knows (about three minutes): until then,
   or for 20 minutes at most, it says it is turning on instead of offering the button again (user test, 22 Dec) */
const UPD_TURN_MIN = 20, updTurning = () => Date.now() - store.get('upd_on', 0) < UPD_TURN_MIN * 60e3;
function updState(newest) {
  const m = S.site.mycel || {}, st = m.stamp;
  if (!st?.repo) return { k: 'none' };
  if (!st.workflow) return { k: updTurning() ? 'turning' : 'off' };
  const next = newest && newest.version > m.version ? newest : null, undid = /^Undo Mycel update (\S+)/.exec(st.last?.subject || '');
  if (st.paused) return undid ? { k: 'undone', undid: undid[1], since: st.paused, next } : { k: 'paused', since: st.paused, next };
  if (next) return { k: Date.now() - Date.parse(next.date) > UPD_LATE_DAYS * 864e5 ? 'late' : 'coming', next };
  return { k: 'ok', since: st.last?.subject === `Mycel update ${m.version}` ? st.last.at.slice(0, 10) : '', undo: /^Mycel update /.test(st.last?.subject || '') };
}
const UPD_RUN = [h('b', 'Run workflow')], UPD_GO = what => ['Choose ', h('code', what), '.'];
const UPD_DLG = {
  on: ['Turn on updates', 'Three clicks, once. After that your site updates by itself.',
    [['Press ', h('b', 'Open GitHub'), ', below.'], ['In GitHub, press the green ', h('b', 'Commit changes…'), ', then ', h('b', 'Commit changes'), ' again.'],
      ['Come back here. In about a minute this page says ', h('b', 'Up to date'), '.']],
    'GitHub opens with the file that does the updates, already filled in, so there is nothing to type. If it asks you to sign in, sign in as the owner of your site’s code.'],
  pause: ['Pause updates', 'GitHub opens the page of your site’s updates. There:', [['Press ', ...UPD_RUN, '.'], UPD_GO('pause updates'), ['Press the green ', ...UPD_RUN, '.']]],
  resume: ['Resume updates', 'GitHub opens the page of your site’s updates. There:', [['Press ', ...UPD_RUN, '.'], UPD_GO('resume updates'), ['Press the green ', ...UPD_RUN, '. The newest version comes at once.']]],
  undo: ['Undo this update', 'Your site goes back to the version it had before, and updates pause. GitHub opens the page of your site’s updates. There:',
    [['Press ', ...UPD_RUN, '.'], UPD_GO('undo the last update'), ['Press the green ', ...UPD_RUN, '. About a minute later the version before is live.']]],
  now: ['Update now', 'GitHub opens the page of your site’s updates. There:', [['Press ', ...UPD_RUN, '.'], ['Leave ', h('code', 'update now'), ' as it is.'], ['Press the green ', ...UPD_RUN, '. About a minute later the new version is live.']]],
  late: ['See the last run', 'GitHub opens the page of your site’s updates. The newest run at the top says, in plain words, what went wrong. If it doesn’t make sense, send its page to Mycel.', []],
};
function updDialog(k) {
  const [t, lead, steps, why] = UPD_DLG[k], st = S.site.mycel.stamp;
  const go = h('a.btn.solid', { target: '_blank', rel: 'noopener', onclick: () => k === 'on' ? setTimeout(updWait, 300) : setTimeout(closeModal, 300) }, 'Open GitHub', I('out')), msg = h('p.msg');
  if (k !== 'on') go.href = `https://github.com/${st.repo}/actions/workflows/mycel-update.yml`;
  else {   // the file comes from the site's own channel, so it is always the one that goes with this version
    go.classList.add('off'); go.setAttribute('aria-disabled', 'true'); go.textContent = 'Getting the file…';
    fetch(updRaw('tools/update/mycel-update.yml'), { signal: AbortSignal.timeout(8000) }).then(r => r.ok ? r.text() : Promise.reject()).then(yml => {
      go.href = `https://github.com/${st.repo}/new/${encodeURIComponent(st.branch || 'main')}?filename=.github/workflows/mycel-update.yml&value=${encodeURIComponent(yml)}`;
      go.classList.remove('off'); go.removeAttribute('aria-disabled'); go.replaceChildren('Open GitHub', I('out'));
    }).catch(() => { go.replaceChildren('Open GitHub', I('out')); msg.className = 'msg err'; msg.textContent = 'GitHub didn’t answer, so the file isn’t ready. Close this window and try again in a minute.'; });
  }
  openModal(h('div.dlg', h('h2', t), h('p.dlg-lead', lead), steps.length > 0 && h('ol.upd-steps', steps.map(x => h('li', x))), why && h('p.msg.upd-why', why), msg,
    h('div.dlg-btns', h('button.btn', { type: 'button', onclick: () => closeModal() }, 'Cancel'), go)));
  $('#modal .sheet').classList.add('sheet-dlg');
}
/* the window after Open GitHub in "Turn on updates": it stays, says what happens next and how long it takes, and
   looks every 20 seconds whether the new build has come; then it says so. Closing it is fine: the page waits too */
function updWait() {
  store.set('upd_on', Date.now());
  const state = h('p.msg', { role: 'status' }, 'Waiting for your site’s new build…'), done = h('button.btn', { type: 'button', onclick: () => closeModal() }, 'Close');
  openModal(h('div.dlg.upd-wait', h('h2', 'Turning on updates'),
    h('p.dlg-lead', 'In GitHub, press the green Commit changes, then Commit changes again. Cloudflare then builds your site again with the updates in it: that takes about three minutes.'),
    h('p.msg.upd-why', 'You can close this window: the Updates page says when it is done. Nothing about your music, texts or look changes.'), state, h('div.dlg-btns', done)));
  $('#modal .sheet').classList.add('sheet-dlg');
  const box = $('#modal .upd-wait');
  const look = async () => {
    if (!box.isConnected) return;
    await loadSite().catch(() => {});
    if (S.site.mycel?.stamp?.workflow) { store.set('upd_on', 0); state.textContent = 'Updates are on. From now on your site keeps up with Mycel by itself.'; done.textContent = 'Done'; done.classList.add('solid');
      if (location.pathname === '/admin/updates') viewAdmin('updates', true); return; }
    setTimeout(look, 20000);
  };
  setTimeout(look, 20000);
  if (location.pathname === '/admin/updates') viewAdmin('updates', true);   // the page behind says it too (route() would close this window)
}
let updLook = null;
async function admUpdates() {
  const m = S.site.mycel || {}, newest = m.stamp?.repo && m.stamp.workflow ? await updNewest() : null, s = updState(newest);
  const fact = (a, b) => h('div.ov-fact', h('span.t-cap', a), h('i'), h('span', b));
  const act = (label, k, solid) => h('button.btn' + (solid ? '.solid' : ''), { type: 'button', 'data-upd': k, onclick: () => updDialog(k) }, label, I('out'));
  /* a version gets its date the day it reaches stable: until then (a site that follows main) it has none */
  const day = d => d ? dateWords(String(d).slice(0, 10)).replace(/ /g, '\u00a0') : '';   // a date never breaks in two
  const out = v => v?.date ? `came out on ${day(v.date)}` : 'is out';
  clearTimeout(updLook);
  if (s.k === 'turning') updLook = setTimeout(async () => { await loadSite().catch(() => {}); if (location.pathname === '/admin/updates') viewAdmin('updates', true); }, 20000);   // look again until the build is there
  const C = {
    turning: ['Turning on updates', 'Once the file is committed in GitHub, Cloudflare builds your site again with the updates in it. That takes about three minutes; this page then says Up to date by itself.',
      [['Your version', m.version], ['Updates', 'Turning on']], [act('Open GitHub again', 'on')], `Still here after ${UPD_TURN_MIN} minutes? Then the file was probably not committed, and you can turn updates on again.`],
    off: ['Updates are not on yet', 'Turn them on once, and your site keeps up with Mycel by itself: fixes and new features arrive within a day, and you can pause or undo any update.',
      [['Your version', m.version], ['Updates', 'Not on']], [act('Turn on updates', 'on', true)], 'It takes a minute in GitHub, where your site’s code is kept. Nothing about your music, texts or look changes.'],
    ok: ['Up to date', newest ? 'Your site runs the newest version of Mycel. The next one arrives by itself within a day of coming out.'
      : 'Updates are on: each new version of Mycel arrives by itself within a day of coming out. GitHub didn’t answer just now, so this page can’t say whether one is out.',
      [['Your version', m.version], s.since && ['On your site since', day(s.since)], ['Updates', 'On']], [act('Pause updates', 'pause'), s.undo && act('Undo this update', 'undo')]],
    coming: ['A new version is on its way', `Version ${s.next?.version} ${out(s.next)}. It arrives by itself within a day; you don’t need to do anything.`,
      [['Your version', m.version], ['Coming', s.next?.version], ['Updates', 'On']], [act('Update now', 'now'), act('Pause updates', 'pause')]],
    paused: ['Updates are paused', 'Your site stays as it is until you resume. New versions wait for you; nothing is lost.',
      [['Your version', m.version], ['Paused since', day(s.since)], s.next && ['Waiting', s.next.version]], [act('Resume updates', 'resume', true)]],
    undone: [`You went back to ${m.version}`, `You undid the update to ${s.undid} on ${day(s.since)}, and updates are paused, so it doesn’t come back by itself. When you are ready, resume: the newest version comes at once.`,
      [['Your version', m.version], ['Undone', s.undid], ['Updates', 'Paused']], [act('Resume updates', 'resume', true)], 'What the update added to your site’s data stays; the version before it works with that.'],
    late: ['An update didn’t arrive', `Version ${s.next?.version} ${out(s.next)}, but it hasn’t reached your site. Your site works as before. GitHub shows what went wrong on the last run.`,
      [['Your version', m.version], s.next?.date && ['Waiting since', day(s.next.date)], ['Updates', 'On']], [act('See the last run', 'late', true), act('Try again now', 'now')]],
  }[s.k];
  const row = (v, tag) => h('li', h('span.upd-v', h('span', v.version, tag), h('small', v.date ? day(v.date) : 'no date yet')), h('ul', (v.lines || []).map(l => h('li', l))));
  const list = h('section.panel.sec', h('div.sec-top', h('h2', 'What came with your version')),
    h('ul.upd-vers', s.next && row(s.next, h('span.tag' + (s.k === 'late' ? '.hot' : ''), s.k === 'paused' || s.k === 'undone' ? 'waiting' : 'coming')),
      row(m, h('span.tag.ok', 'yours')), (m.older || []).map(v => row(v))));
  if (!C) return [section('Your version of Mycel', { about: 'Mycel is the code your site runs on. Whether updates are on shows here after your site’s next build on Cloudflare.' },
    h('div.upd-facts', fact('Your version', m.version || 'unknown'))), list];
  const [t, lead, facts, acts, quiet] = C;
  return [h('section.panel.upd-state' + (s.k === 'late' ? '.hot' : ''), { 'data-state': s.k }, upArt('upd-' + s.k),
    h('div.upd-txt', h('h2', t, s.k === 'late' && h('span.tag.hot', 'needs a look')), h('p.upd-lead', lead),
      h('div.upd-facts', facts.filter(Boolean).map(([a, b]) => fact(a, b))), h('div.actions', acts.filter(Boolean)), quiet && h('p.msg', quiet))), list];
}

/* Admin → Overview: what is live and what needs doing, a card for each group with two facts, and shortcuts */
async function admOverview(d) {
  const st = d.settings, pls = S.site.playlists, pub = pls.filter(p => p.visibility === 'public').length; const [subs, newest] = await Promise.all([api('admin/subscribers').then(r => r.total).catch(() => 0), S.site.mycel?.stamp?.workflow ? updNewest() : null]);
  const hour = new Date().getHours(), hello = hour < 5 ? 'Good night' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const legal = !!(st.legal_name && st.legal_address), mail = !!d.notify?.mail, shop = { off: 'off', admin: 'only you', on: 'open' }[st.shop] || 'off';
  const pill = (text, kind) => h('span.ov-pill' + (kind ? '.' + kind : ''), h('i'), text);
  const fact = (a, b, warn) => h('div.ov-fact' + (warn ? '.warn' : ''), h('span.t-cap', a), h('i'), h('span', String(b)));
  const card = (k, t, about, ...facts) => h('a.ov-card', { href: '/admin/' + k }, h('span.ov-art', admIc(k === 'newsletter' ? 'team' : k)), h('span.ov-txt', h('b', t), h('small', about), h('span.ov-facts', facts)));
  const todo = (done, t, about, act) => h('li' + (done ? '.done' : ''), admIc(done ? 'done' : 'todo'), h('div', h('b', t), h('small', about)), !done && act);
  const to = (k, t) => h('a', { href: '/admin/' + k }, t);
  const quest = (art, t, about, o) => h(o.href ? 'a.ov-quest' : 'button.ov-quest', { type: o.href ? null : 'button', ...o }, h('span.ov-quest-in', upSide(art), h('span', h('b', t), h('small', about))));
  const runs = fsRuns(st), away = !runs && S.fsAway;
  const cards = () => OV_CARDS(), two = () => OV_TWO();
  /* while the first steps run (B3a): a greeting, the path, and everything else folded away, not removed */
  if (runs) return h('div.ov', h('div.ov-top', h('span.t-cap', hello), h('h1', st.artist)), fsCard(d),
    h('details.fs-all', { open: fsSteps(d).every(x => x.done || x.skipped) }, h('summary', admIc('next'), 'Your whole admin, at a glance'), cards(), two()));   // at the end it is open: the To do list has what was skipped
  return h('div.ov',
    h('div.ov-top', h('span.t-cap', hello), h('h1', st.artist),
      h('div.ov-pills', pill(pls.length ? `${pls.length} in your library · ${pub} public` : 'No music yet', pls.length ? '' : 'off'),
        pill(mail ? 'Email works' : 'Email isn’t set up', mail ? '' : 'warn'), pill(legal ? 'Legal page filled in' : 'Legal page is empty', legal ? '' : 'warn'), pill('Shop is ' + shop, st.shop === 'on' ? '' : 'off'))),
    away && h('p.msg.fs-away', 'The first steps are put away. ', h('button.fs-link', { type: 'button', onclick: async () => { S.fsAway = false; await fsSet(f => f.delete('off')); route(); } }, 'Show them again'),
      ' You also find them under Set-up → Features.'),
    cards(), two());
  /* updates (B2): not on yet, paused (so a pause is never forgotten), or an update that didn't arrive; one at a time */
  function updLine() {
    const u = updState(newest), line = (ic, t, about) => h('li', admIc(ic), h('div', h('b', t), h('small', about)), to('updates', 'Updates'));
    return u.k === 'off' ? todo(false, 'Turn on updates', 'Once, in GitHub: then fixes and new features reach your site by themselves.', to('updates', 'Updates'))
      : u.k === 'paused' || u.k === 'undone' ? line('upd-paused', 'Updates are paused', `Since ${dateWords(u.since)}.${u.next ? ` ${u.next.version} is waiting for you.` : ''}`)
      : u.k === 'late' ? line('upd-late', 'An update didn’t arrive', `${u.next.version} ${u.next.date ? `came out on ${dateWords(u.next.date)}` : 'is out'}. Your site works as before.`) : null;
  }
  function OV_CARDS() { return h('div.ov-cards',
      card('releases', 'Music', 'Releases, mixes, gigs and merch.', fact('Releases', `${pls.length} · ${pub} public`), fact('Tracks', d.tracks.length)),
      card('profile', 'Your page', 'What visitors read and see.', fact('Look', lookName(st)), fact('Legal page', legal ? 'filled in' : 'empty', !legal)),
      card('newsletter', 'People', 'Fans, promo list and team.', fact('Newsletter', subs), modOn('promo') ? fact('Promo list', d.contacts.length) : fact('Promo list', 'off')),
      card('shop', 'Money', 'Shop, pass, donations, sales.', fact('Shop', shop), fact('Sales this month', d.sales_month?.n ? `${eur(d.sales_month.cents)} · ${d.sales_month.n}` : eur(0))),
      card('feedback', 'Activity', 'Feedback, downloads, visitors.', fact('Feedback', d.feedback.length + (d.feedback_more ? '+' : '')), fact('Visitors', st.analytics_token ? 'counted' : 'off')),
      card('features', 'Set-up', 'Accounts and keys, once.', fact('Email', mail ? 'works' : 'not set up', !mail), fact('Storage', `${(d.storage_bytes / 1e9).toFixed(1)} of ${R2_FREE_GB} GB`))); }
  function OV_TWO() { return h('div.ov-two',
      h('div', h('div.t-cap', 'To do'), h('ul.ov-todo',
        todo(d.tracks.length > 0, 'Add your first music', 'Your files become a release, with cover and tracklist.', h('button', { type: 'button', onclick: () => upOpen() }, 'Add music')),
        todo(!!(st.bio || st.socials.length), 'Write your profile', 'A bio and your links, for the bottom of your page.', to('profile', 'Profile')),
        todo(lookTouched(st), 'Choose a look', 'A preset, a colour, a background and the type.', to('look', 'Look')),
        todo(legal, 'Fill in the legal page', 'German law asks for a name and an address.', to('legal', 'Legal page')),
        todo(mail, 'Set up email', 'Needed for sign-in links, receipts and newsletter sign-ups.', to('email', 'How')), updLine())),
      h('div', h('div.t-cap', 'Side quests'), h('div.ov-quests',
        quest('more', 'Add music', 'Drop files anywhere, or choose them.', { onclick: () => upOpen() }),
        quest('link', 'Make a private link', 'Open a release, then Share: for one person, even before it is out.', { href: '/admin/releases' }),
        quest('open', 'See your page', 'The way your visitors see it.', { href: '/' })))); }
}

/* The first steps of a new site (B3a): a welcome window that asks the name once, then a path of five steps on the Overview (six once the build has told the site where its code is: Turn on updates),
   only the next one open. A step is done when the site's own data says so; the setting first_steps (owner only) keeps
   what cannot be read from the data: put away ('off'), the welcome window was shown ('seen'), and the steps skipped.
   A site that existed before has 'off' (the worker's migration 8) and never sees any of this unasked. */
const FS_NAME = 'My music';   // the Worker's DEFAULTS.artist: a site that still carries it has no name yet
const FS_STEPS = [   // key, drawing, title, what it is, the button
  ['name', 'profile', 'Name your site', 'Your name stands on top of your page, in the browser tab, and on tracks that carry no artist name.', 'Name it'],
  ['music', 'releases', 'Add your first music', 'Choose files or a folder. They become a release with cover and tracklist. Only you can open it until you decide who else can.', 'Add music'],
  ['look', 'look', 'Choose a look', 'A preset, a colour, a background and the type. Visitors see a change at once.', 'Open Look'],
  ['profile', 'feedback', 'Write your profile', 'A few lines about you, and your links.', 'Open Profile'],
  ['legal', 'legal', 'Fill in the legal page', 'A name and a postal address for the Impressum page. German law asks for them; rules elsewhere differ.', 'Open Legal page'],
  ['updates', 'updates', 'Turn on updates', 'Once, in GitHub: then fixes and new features reach your site by themselves, and you can pause or undo any of them.', 'Open Updates'],
];
const fsFlags = st => String(st.first_steps || '').split(' ').filter(Boolean);
const fsRuns = st => !fsFlags(st).includes('off');
const fsSet = async change => { const f = new Set(fsFlags(S.site.settings)); change(f); await api('admin/settings', { first_steps: [...f].join(' ') }); await loadSite(); };
function fsSteps(d) {
  const st = d.settings, skip = fsFlags(st), n = d.tracks.length;
  const done = { name: st.artist !== FS_NAME && st.artist, music: n > 0 && (n === 1 ? '1 track' : n + ' tracks'), look: lookTouched(st) && lookName(st),
    profile: !!(st.bio || st.socials.length) && 'written', legal: !!(st.legal_name && st.legal_address) && 'filled in', updates: S.site.mycel?.stamp?.workflow ? 'on' : updTurning() && 'turning on' };
  return FS_STEPS.filter(([k]) => k !== 'updates' || S.site.mycel?.stamp?.repo).map(([k, ic, t, about, act]) => ({ k, ic, t, about, act, done: done[k] || '', skipped: !done[k] && skip.includes(k) }));
}
/* the moon: new (a dotted ring) to full, lit from the right; k from 0 to 1 */
const fsMoon = k => { const rx = (Math.abs(1 - 2 * k) * 9).toFixed(2);
  return drawn('span.adm-ic.fs-moon', { 'aria-hidden': 'true' }, `<svg viewBox="0 0 24 24">${k >= 1 ? '<circle class="s" cx="12" cy="12" r="9"/>' : k > 0 ? `<path class="s" d="M12 3A9 9 0 0 1 12 21A${rx} 9 0 0 ${k < .5 ? 0 : 1} 12 3z"/>` : ''}<circle cx="12" cy="12" r="9"${k ? '' : ' class="d"'}/></svg>`); };
function fsCard(d) {
  const st0 = d.settings, steps = fsSteps(d), total = steps.length, done = steps.filter(x => x.done).length, skipped = steps.filter(x => x.skipped), now = steps.find(x => !x.done && !x.skipped);
  const act = (x, cls) => x.k === 'name' ? h('button' + cls, { type: 'button', 'data-step': x.k, onclick: async () => { if (await fsName('step') === 'saved') route(); } }, x.act)
    : x.k === 'music' ? h('button' + cls, { type: 'button', 'data-step': x.k, onclick: () => upOpen() }, x.act) : h('a' + cls, { href: '/admin/' + x.k, 'data-step': x.k }, x.act);
  const top = (k, t, ...text) => h('div.fs-top', fsMoon(k), h('h2', t), h('p', text));
  if (!now) return h('div.fs-card', { role: 'region', 'aria-label': 'First steps' },
    top(1, skipped.length ? 'That was the first steps' : 'Your site is set up', skipped.length ? `${done} of ${total} done, ${skipped.length} skipped. ` : `All ${['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven'][total] || total} first steps are done. From here it is yours.`,
      skipped.length ? (skipped.some(x => x.k !== 'name') ? 'What you skipped waits in the To do list on this page.' : 'You can name your site any time under Your page → Profile.') : ''),
    h('div.fs-steps', h('div.ov-quests',
      h('a.ov-quest', { href: '/' }, h('span.ov-quest-in', upSide('open'), h('span', h('b', 'See your page'), h('small', 'The way your visitors see it.')))),
      d.tracks.length > 0 && h('a.ov-quest', { href: '/admin/releases' }, h('span.ov-quest-in', upSide('link'), h('span', h('b', 'Make a private link'), h('small', 'Open a release, then Share: for one person, even before it is out.')))))),
    h('div.fs-foot', h('small', 'You find the first steps again under Set-up → Features.'),
      h('button.btn.sm', { type: 'button', 'data-fs': 'close', onclick: async () => { await fsSet(f => f.add('off')); route(); } }, 'Close the first steps')));
  return h('div.fs-card', { role: 'region', 'aria-label': 'First steps' },
    top((done + skipped.length) / total, 'First steps', h('b', `${done} of ${total} done.`), ' In any order, at any time. The list keeps itself up to date.'),
    h('ol.fs-steps', steps.map(x => x.done ? h('li.fs-step.done', h('span.fs-pic', admIc('done')), h('div', h('b', x.t)), h('span.fs-state', { title: x.done }, x.done))
      : x === now ? h('li.fs-step.now', h('span.fs-pic', admIc(x.ic)), h('div', h('b', x.t), h('small', x.about), h('div.fs-acts', act(x, '.btn.sm.solid'),
          h('button.fs-link', { type: 'button', 'data-skip': x.k, onclick: async () => { await fsSet(f => f.add(x.k)); route(); } }, x.k === 'look' ? 'Keep the look as it is' : 'Skip this step'))), h('span.fs-state', 'next'))
      : h('li.fs-step' + (x.skipped ? '.skip' : ''), h('span.fs-pic', admIc(x.ic)), h('div', h('b', x.t), x.skipped && h('small', x.k === 'look' ? 'Kept as it is.' : 'Skipped.')), act(x, '.fs-link')))),
    h('div.fs-foot', h('small', `Your page is online at ${location.host}.`, d.address && !(d.address.fixed || st0.site_url) && [' Already have a domain? ', h('a', { href: '/admin/address', 'data-fs': 'domain' }, 'Connect it under Set-up → Domain'), '.']),
      h('button.fs-link', { type: 'button', 'data-fs': 'skip', onclick: async () => { await fsSet(f => f.add('off')); S.fsAway = true; route(); } }, 'Skip the first steps')));
}
const FS_WEL_ART = '<svg viewBox="0 0 220 88" aria-hidden="true"><defs><clipPath id="fs-sky"><rect width="220" height="66"/></clipPath></defs><path d="M24 66h172"/><g clip-path="url(#fs-sky)"><circle class="rise soft" cx="110" cy="62" r="30"/></g><circle class="dash" cx="110" cy="62" r="46" clip-path="url(#fs-sky)"/><circle class="soft" cx="62" cy="40" r="2.5"/><circle class="soft" cx="166" cy="30" r="1.8"/></svg>';
/* The window that asks the name. kind: 'welcome' (the first visit, with a tagline and a way to skip all first steps),
   'step' (from the path), 'upload' (before the first upload, because tracks without an artist name get the site's).
   → 'saved', 'later' (Not now / Upload anyway), 'off' (skip the first steps), or null when it was closed */
function fsName(kind) {
  return new Promise(done => {
    const st = S.site.settings, up = kind === 'upload', wel = kind === 'welcome', host = location.host;
    const name = h('input', { type: 'text', placeholder: 'Your artist or band name', autocomplete: 'off', maxLength: 120, value: st.artist === FS_NAME ? '' : st.artist });
    const tag = !up && h('input', { type: 'text', placeholder: 'One line under your name', autocomplete: 'off', maxLength: 200, value: st.tagline || '' });
    const pn = h('b'), pt = h('small'), msg = h('div.msg.err', { role: 'alert' });
    const peek = () => { const n = name.value.trim(); pn.textContent = n || FS_NAME; pn.classList.toggle('fs-none', !n); pt.textContent = tag ? tag.value.trim() : ''; };
    const end = v => { S.askDone = null; closeModal(); done(v); };
    const save = async () => { const n = name.value.trim(); if (!n) { msg.textContent = 'Type a name first.'; return name.focus(); }
      try { await api('admin/settings', tag ? { artist: n, tagline: tag.value.trim() } : { artist: n }); await loadSite(); end('saved'); } catch (e) { msg.textContent = `Not saved: ${e.message}`; } };
    openModal(h('form.dlg.fs-wel', { oninput: peek, onsubmit: e => { e.preventDefault(); save(); } },
      wel && drawn('div.fs-wel-art', {}, FS_WEL_ART),
      h('h2', wel ? 'Your site is online' : up ? 'First, your name' : 'Name your site'),
      h('p.dlg-lead', wel ? [`It lives at `, h('code', host), S.site.playlists.length ? '. ' : ' and is still empty. ', 'One question before anything else: what is it called?']
        : up ? `Tracks that carry no artist name get your site’s name, and yours is still “${FS_NAME}”. What should it be?` : 'Your name stands on top of your page, in the browser tab, and on tracks that carry no artist name.'),
      h('label.f', h('span', 'Artist name'), name), tag && h('label.f', h('span', 'Tagline (optional)'), tag),
      h('div.fs-peek', h('span.t-cap', 'Where it will stand'), h('div.fs-peek-bar', pn, pt), h('ul', h('li', 'Top of your page'), h('li', 'Browser tab'), h('li', 'Tracks without an artist name'))),
      msg,
      h('div.dlg-btns', h('button.btn', { type: 'button', onclick: () => end('later') }, wel ? 'Not now' : up ? 'Upload anyway' : 'Cancel'),
        h('button.btn.solid', { type: 'submit' }, up ? 'Save and add music' : wel ? 'Save and go on' : 'Save')),
      wel && h('button.fs-link', { type: 'button', 'data-fs': 'skip', onclick: () => end('off') }, 'I know my way around: skip the first steps')));
    $('#modal .sheet').classList.add('sheet-dlg');
    S.askDone = done; peek();
    if (matchMedia('(pointer: fine)').matches) setTimeout(() => name.focus(), 30);   // on a phone the keyboard would cover the window before it is read
  });
}
/* the first visit to the admin of a site without a name: the welcome window, once */
async function fsWelcome(tab, quiet) {
  const st = S.site.settings;
  if (quiet || S.fsBusy || tab !== 'overview' || !fsRuns(st) || st.artist !== FS_NAME || fsFlags(st).includes('seen') || !$('#modal').hidden || UP) return;
  S.fsBusy = true;
  try { await fsSet(f => f.add('seen'));
    const r = await fsName('welcome');
    if (r === 'off') { await fsSet(f => f.add('off')); S.fsAway = true; }
    if (r === 'off' || r === 'saved') route();
  } catch {} finally { S.fsBusy = false; }
}
/* before the first upload on a site without a name: ask once, then open Add music as it was asked for */
function fsBeforeUpload(files, into) {
  const st = S.site.settings;
  if (S.fsAsked || !fsRuns(st) || st.artist !== FS_NAME) return false;
  S.fsAsked = true;
  fsName('upload').then(r => r && upOpen(files, into));
  return true;
}

{ const q = new URLSearchParams(location.search), g = q.get('g'), m = /^\/p\/([^/]+)/.exec(location.pathname);   // the promo pool's mailed link
  if (g && m) { const gs = store.get('grants', {}); gs[decodeURIComponent(m[1])] = g; store.set('grants', gs); q.delete('g');
    history.replaceState(null, '', location.pathname + (q.size ? '?' + q : '') + location.hash); setTimeout(() => toast('Downloads unlocked'), 1200); } }
{ const l = new URLSearchParams(location.search).get('list');  // arriving from a confirm / unsubscribe link
  if (l) { history.replaceState(null, '', location.pathname + location.hash);
    setTimeout(() => toast({ confirmed: 'Subscription confirmed — thank you.', unsubscribed: 'You’re unsubscribed. Sorry to see you go.', email: 'Your new address is saved: sign-in links go there now.', invalid: 'That link is no longer valid.' }[l] || ''), 1200); } }
route();

/* Admin → Set-up → Features (the Worker's MODULES has the same keys) */
const MODULE_LIST = [['superfan', 'Superfan pass', 'a 12-month pass that opens superfan releases'], ['team', 'Team', 'team accounts with roles, sign-in links, playlists and sends'],
  ['promo', 'Promo pool', 'DJs, labels and press apply for promo links'], ['chat', 'Chat and notes', 'team chat and timed notes on private links, and the superfan chat'],
  ['qr', 'QR stickers', 'count scans of printed stickers that point at /q']];

/* Admin → Team → Roles. A role answers two questions, in the same two boxes for every role so they line up down the
   page: what may its people do, and on which releases. Both count at once for everyone who has the role. */
const RIGHT_LABELS = { listen: 'Open & stream', download: 'Download', share: 'Make links to a release', stats: 'See who listened', chat: 'Team chat & notes', vote: 'Vote', stems: 'Stems', playlists: 'Make own playlists' };
function rolesPanel(t, again, del, inp) {
  const save = async (name, patch) => { try { await api('admin/role', { name, ...patch }); toast('Saved'); return true; } catch (e) { toast(e.message); return false; } };
  const rename = async r => { const name = h('input', { type: 'text', value: r.name, maxlength: 40, 'aria-label': 'Name of the role' });
    name.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); $('#modal .dlg-btns .btn:last-child')?.click(); } };
    setTimeout(() => { name.focus(); name.select(); }, 60);
    const ok = await ask({ title: `Rename the role “${r.name}”`, lead: 'Only the name changes. Its people, what they may do, its releases and its colour stay.', body: h('label.f', h('span', 'Name'), name), buttons: [{ label: 'Rename', value: true, solid: true }] });
    const to = name.value.trim().toLowerCase();
    if (!ok || !to || to === r.name) return;
    try { await api('admin/role', { name: r.name, to }); toast(`Renamed to “${to}”`); again(); } catch (e) { toast(e.message); } };
  const closed = closedOf(t), nu = inp('New role, e.g. booker');
  const sec = section('Roles', { about: 'A role answers two questions: what may its people do, and on which releases. Changes apply at once to everyone with that role.' },
    h('div.roles', t.role_rights.map(r => {
      const who = t.users.filter(u => u.role === r.name), names = who.map(u => String(u.name || '').split(/\s+/)[0]).join(', '), rights = { ...r.rights };
      const picked = closed.filter(pl => r.releases.includes(pl.id));
      const choose = () => { const on = new Set(picked.map(pl => pl.id));
        openModal(h('h2', `Releases for “${r.name}”`), h('p.dlg-lead', `Everyone who is ${r.name} can open these, at once. What they may do there comes from the role’s ticks.`),
          closed.length ? relTicks(closed, on, (id, yes) => api('admin/access', { playlist: id, role: r.name, on: yes }).then(() => toast('Saved'), e => toast(e.message))) : h('p.mut', 'Nothing unreleased yet.'),
          h('div.actions', h('button.btn.solid', { onclick: () => { closeModal(); again(); } }, 'Done'))); };
      const scope = async e => {   // everything unreleased is a lot to hand over: asked once, in the names of who gets it
        const all = e.target.value === 'all';
        if (all && !await sure(`Give ${r.name} everything unreleased?`, `${names || 'Everyone you add with this role'} can then open every release that is not public, also the ones you add later.`, 'Give everything')) return again();
        if (await save(r.name, { all })) again();
      };
      const opt = (cls, input, title, ...small) => h('label.role-opt' + cls, input, h('span', title, small.map(x => h('small', x))));
      return h('div.role-blk', { 'data-role': r.name },
        h('div.role-h', h('span.role-dot', { style: `--pc:${r.color}` }), h('b', r.name), h('button.linkish.role-del', { type: 'button', 'aria-label': `Rename the role ${r.name}`, onclick: () => rename(r) }, 'Rename'), h('span.role-who', who.length ? `${who.length === 1 ? '1 person' : who.length + ' people'}: ${names}` : 'nobody yet'),
          h('span.swatches', { role: 'group', 'aria-label': `Colour of ${r.name}` }, t.colors.map((c, i) => h('button.sw' + (c === r.color ? '.on' : ''), { type: 'button', 'aria-label': `Colour ${i + 1} of ${t.colors.length}`, 'aria-pressed': String(c === r.color), style: `--pc:${c}`, onclick: async () => { if (await save(r.name, { color: c })) again(); } }))),
          !who.length && h('button.linkish.role-del', { type: 'button', onclick: del('admin/role/' + encodeURIComponent(r.name), `the role “${r.name}”`) }, 'Delete role')),
        h('div.role-b',
          h('div.role-box', h('span.t-cap', 'May do'), h('div.role-may', t.rights.map(k => h('label', h('input', { type: 'checkbox', checked: !!rights[k], 'data-r': k, onchange: e => { rights[k] = e.target.checked ? 1 : 0; save(r.name, { rights }); } }), RIGHT_LABELS[k] || k)))),
          h('div.role-box', h('span.t-cap', 'On which releases'), h('div.role-gets',
            opt('', h('input', { type: 'radio', name: 'scope-' + r.name, value: 'pick', checked: !r.all, onchange: scope }), 'Only what I pick',
              r.all ? 'You tick them, here or at the release.' : [`${picked.length} picked${picked.length ? ': ' + picked.map(pl => pl.title).join(', ') : ''}. `, h('button.linkish', { type: 'button', onclick: choose }, 'Choose releases')]),
            opt('.warn', h('input', { type: 'radio', name: 'scope-' + r.name, value: 'all', checked: !!r.all, onchange: scope }), h('b', 'Everything unreleased'),
              r.all ? `${names || 'Everyone you add with this role'} can open every release that is not public, also the ones you add later.` : 'Every release that is not public, also the ones you add later. Only for people who should hear things first.'),
            h('hr'),
            opt('', h('input', { type: 'checkbox', checked: !!r.pub, 'data-pub': '', onchange: async e => { if (await save(r.name, { pub: e.target.checked })) again(); } }), 'Public releases too',
              r.pub ? 'What the role may do also holds on your public releases.' : 'On public releases they listen like everyone else.'))))); })),
    subSection('Add a role', h('div.inline', nu, h('button.btn.sm', { onclick: async () => {
      try { await api('admin/role', { name: nu.value, rights: { listen: 1, chat: 1, vote: 1 } }); again(); } catch (e) { toast(e.message); } } }, 'Add role')),
      h('p.mut', 'A new role starts with “Only what I pick” and may listen, chat and vote.')));
  sec.id = 'roles';
  return sec;
}

/* ================================================================ Add music: the upload popup
   Opened by Add music in Admin → Library, or by dropping files on any admin page. The engine (static/upload.js, loaded
   only when the popup opens) converts and sends; this draws it and keeps the release in step. The release is made as a
   private draft when the first file comes in, and every finished track is registered into it at once, so closing early
   loses nothing. Who can hear it is applied when everything has arrived. Classes start with up-. */
const UP_RM = matchMedia('(prefers-reduced-motion: reduce)');
const UP_AUDIO = /\.(wav|wave|aif|aiff|aifc|flac|mp3)$/i, UP_IMAGE = /\.(jpe?g|png|webp)$/i;
const UP_KINDS = {   // name, what it is, then short parts: a heading and its lines
  release: ['A release', 'An album, EP or single, with a cover and a track order.',
    ['Good for', 'Music that is already out, to stream or buy', 'A final version you are getting ready to put out'],
    ['Not public yet?', 'Keep it private, or show it as a teaser (“coming soon”) that visitors can’t hear yet.']],
  mix: ['A mix or live set', 'One long file with a tracklist. Each time you add becomes a chapter listeners can jump to.',
    ['Good for', 'DJ mixes you recorded', 'Live sets you recorded'],
    ['Already online?', 'If it is on SoundCloud, Mixcloud or YouTube, you can add its link later in Admin → Mixes & press. No upload needed.']],
  loose: ['Loose tracks', 'Your pool of drafts and finds, in a private playlist. Sort them out later.',
    ['Good for', 'Work in progress', 'B-sides, rarities and your back catalogue', 'Finds from an old hard drive'],
    ['Not sure yet?', 'That’s fine, nothing has to be finished. Good for listening on the go.']],
};
/* a drawing per type, in the theme's ink with a little grain: half in the light (out already, or only a teaser), circles
   that blend into each other, and a shape that can still become anything. What matters is in the middle 100 × 100: a phone
   shows only that square */
const UP_ART = {
  release: `<defs><linearGradient id="up-a-r"><stop offset="0" stop-opacity=".95"/><stop offset=".44" stop-opacity=".8"/><stop offset=".58" stop-opacity=".07"/><stop offset="1" stop-opacity=".03"/></linearGradient></defs>
    <g filter="url(#up-g-release)"><circle cx="80" cy="50" r="34" fill="url(#up-a-r)"/></g>`,
  mix: `<defs><clipPath id="up-a-c"><circle cx="80" cy="36" r="28"/></clipPath><linearGradient id="up-a-m" x2="0" y2="1"><stop offset="0" stop-opacity=".5"/><stop offset=".5" stop-opacity=".9"/><stop offset="1" stop-opacity=".5"/></linearGradient></defs>
    <g filter="url(#up-g-mix)"><g fill-opacity=".17"><circle cx="80" cy="36" r="28"/><circle cx="80" cy="50" r="28"/><circle cx="80" cy="64" r="28"/></g><g clip-path="url(#up-a-c)"><circle cx="80" cy="64" r="28" fill="url(#up-a-m)"/></g></g>`,
  loose: `<defs><radialGradient id="up-a-l" gradientUnits="userSpaceOnUse" cx="80" cy="53" r="38"><stop offset="0" stop-opacity=".22"/><stop offset=".5" stop-opacity=".7"/><stop offset="1" stop-opacity=".95"/></radialGradient></defs>
    <g filter="url(#up-g-loose)"><path fill="url(#up-a-l)" d="M72 13C82 13 86 20 85.5 29C85 38 91 42 102 42C112 41 118 48 117 56C116 65 108 69 100 67C91 64 85 63 79 71C74 78 72 87 62 87C52 87 47 78 50 69C53 60 57 52 58 42C59 30 59 13 72 13Z"/></g>`,
};
/* who can hear it: from a new moon to a full one. In the middle 70, because the cards are narrower.
   Very faint shapes are outside the grain: the filter would give them a tint */
Object.assign(UP_ART, {
  private: `<defs><linearGradient id="up-a-n" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-opacity=".9"/><stop offset="1" stop-opacity=".16"/></linearGradient></defs>
    <circle cx="80" cy="50" r="28" fill-opacity=".05"/><g filter="url(#up-g-private)"><circle cx="80" cy="50" r="28" fill-opacity="0" stroke="url(#up-a-n)" stroke-width="1.4"/></g>`,
  teaser: `<defs><linearGradient id="up-a-t"><stop offset="0" stop-opacity=".95"/><stop offset="1" stop-opacity=".6"/></linearGradient></defs>
    <circle cx="80" cy="50" r="28" fill-opacity=".07"/><g filter="url(#up-g-teaser)"><path fill="url(#up-a-t)" d="M91 24.25A28 28 0 1 0 91 75.75A26 26 0 1 1 91 24.25Z"/></g>`,
  fan: `<defs><radialGradient id="up-a-f"><stop offset="0" stop-opacity=".34"/><stop offset="1" stop-opacity=".62"/></radialGradient></defs>
    <circle cx="80" cy="50" r="35" fill-opacity=".1"/><g filter="url(#up-g-fan)"><circle cx="80" cy="50" r="27" fill="url(#up-a-f)"/><circle cx="80" cy="50" r="11" fill-opacity=".95"/></g>`,
  public: `<defs><radialGradient id="up-a-p" cx=".4" cy=".38"><stop offset="0" stop-opacity="1"/><stop offset="1" stop-opacity=".8"/></radialGradient></defs>
    <circle cx="80" cy="50" r="35" fill-opacity=".12"/><g filter="url(#up-g-public)"><circle cx="80" cy="50" r="28" fill="url(#up-a-p)"/></g>`,
});
/* the state of a site's updates (B2), the same family: one grained moon is your version, a faint second circle the next
   one. Not on: a faint ring. Up to date: full, with a soft halo. Coming: the next one overlapping yours. Paused: the next
   one standing apart, waiting. Undone: a waning crescent. Didn't arrive: the next one stuck, its ring broken */
const updMoon = (cx, r, k) => `<defs><radialGradient id="up-a-${k}" cx=".4" cy=".38"><stop offset="0" stop-opacity="1"/><stop offset="1" stop-opacity=".78"/></radialGradient></defs><g filter="url(#up-g-${k})"><circle cx="${cx}" cy="50" r="${r}" fill="url(#up-a-${k})"/></g>`;
const updNext = (cx, r, k, late) => `<circle cx="${cx}" cy="50" r="${r}" fill-opacity=".08"/><g filter="url(#up-g-${k})"><circle class="upd-next${late ? ' late' : ''}" cx="${cx}" cy="50" r="${r}"/></g>`;
Object.assign(UP_ART, {
  'upd-off': `<defs><linearGradient id="up-a-uo" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-opacity=".9"/><stop offset="1" stop-opacity=".16"/></linearGradient></defs>
    <circle cx="80" cy="50" r="26" fill-opacity=".05"/><g filter="url(#up-g-upd-off)"><circle cx="80" cy="50" r="26" fill-opacity="0" stroke="url(#up-a-uo)" stroke-width="1.4"/></g>`,
  'upd-ok': `<circle cx="80" cy="50" r="33" fill-opacity=".1"/>` + updMoon(80, 26, 'upd-ok'),
  'upd-coming': updNext(94, 22, 'upd-coming') + updMoon(68, 22, 'upd-coming'),
  'upd-turning': updNext(94, 22, 'upd-turning') + updMoon(68, 22, 'upd-turning'),
  'upd-paused': updNext(106, 17, 'upd-paused') + updMoon(62, 22, 'upd-paused'),
  'upd-undone': `<defs><linearGradient id="up-a-uu"><stop offset="0" stop-opacity=".95"/><stop offset="1" stop-opacity=".6"/></linearGradient></defs>
    <circle cx="80" cy="50" r="26" fill-opacity=".07"/><g filter="url(#up-g-upd-undone)"><path fill="url(#up-a-uu)" d="M90.4 25.9A26 26 0 1 0 90.4 74.1A24 24 0 1 1 90.4 25.9Z"/></g>`,
  'upd-late': updNext(94, 22, 'upd-late', true) + updMoon(68, 22, 'upd-late'),
});
const grainFx = id => `<filter id="${id}" color-interpolation-filters="sRGB"><feTurbulence type="fractalNoise" baseFrequency="2.3" numOctaves="2"/><feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  .75 0 0 0 .5"/><feComposite in="SourceGraphic" operator="in"/></filter>`;   // the fine grain of the drawings (also the cart's moon)
const upArt = k => drawn('span.up-art', { 'aria-hidden': 'true' }, `<svg viewBox="0 0 160 100" preserveAspectRatio="xMidYMid slice">${grainFx('up-g-' + k)}${UP_ART[k]}</svg>`);
const UP_STEPS = ['Type', 'Files', 'Details', 'Access', 'Done'];
/* an existing release (Add music from its editor) can be set to something the popup has no card for: unlisted */
const upVis = k => UP_VIS[k] || { t: 'Unlisted', done: 'Anyone with the link can hear it', dl: 'Anyone with the link.',
  note: [['Now', 'Unlisted: anyone with the link can hear it, but it is not shown on your site. Pick a card only if you want to change that.']] };
const UP_VIS = {   // name, who can hear it, then the same two facts for each; done: what the release card says; dl: who may download if that is on
  private: { t: 'Only me', who: 'Only you, until you share a private link or give your team access.', facts: [['On your site', 'Hidden'], ['Good for', 'Getting it ready']],
    done: 'Only you can hear it, until you share it', dl: 'Only people you share it with.' },
  teaser: { t: 'Teaser', who: 'Visitors see that it is coming, but can’t hear it yet.', facts: [['On your site', 'Coming soon'], ['Good for', 'Announcing a release']],
    done: 'It shows as coming soon', dl: 'Only people you share it with, not visitors.',
    note: [['Next', 'You can write a text for visitors in the release’s editor.'], ['Planned for later', 'Collecting pre-orders before a record or another analog edition is made.']] },
  fan: { t: 'Superfans', who: 'Your superfans can hear it. Other visitors see it, but locked.', facts: [['On your site', 'Shown, but locked'], ['Good for', 'Exclusives']],
    done: 'Your superfans can hear it', dl: 'Superfans, and people you share it with.' },
  public: { t: 'Public', who: 'Everyone can hear it.', facts: [['On your site', 'Shown to everyone'], ['Good for', 'Music that is out']],
    done: 'Everyone can hear it', dl: 'Everyone.' },
};
const UP_WORD = { wait: 'Waiting', read: 'Reading', conv: 'Converting', up: 'Uploading', done: 'Done', skip: 'On your site', err: 'Waiting', fail: 'Not uploaded' };
const UP_TYPE = { wav: 'WAV', aiff: 'AIFF', flac: 'FLAC', mp3: 'MP3' };
let UP = null, upEngine = null;   // the popup's state while it exists; the engine once it is loaded
const upLoad = () => upEngine ||= Promise.all([import('/static/upload.js'), import('/static/upload-pcm.js')]).then(([e, pcm]) => ({ ...e, pcm })).catch(e => { upEngine = null; throw e; });
const upV = (el, v) => el.style.setProperty('--v', String(Math.max(0, Math.min(100, v))));   // a bar's length
const upMB = b => b >= 995e6 ? (b / 1e9).toFixed(1) + ' GB' : Math.max(1, Math.round(b / 1e6)) + ' MB';
const upPcm = f => f.type === 'wav' || f.type === 'aiff';
const upLive = f => ['wait', 'read', 'conv', 'up'].includes(f.state);
const upBusy = U => U.adding > 0 || U.files.some(upLive);
/* held back: its parts do not arrive although the site answers (upload-worker.js, request()). Said calmly, with one note for the whole window */
const upHeld = (f, st) => st === 'err' ? !!f.held : st === 'fail' && !!f.heldBack;   // the row's words
const upHeldNote = f => f.state === 'fail' ? !!f.heldBack : !!f.held && upLive(f);   // the note stays between two tries, until a request gets through
const upWord = (f, st) => upHeld(f, st) ? (st === 'err' ? 'Trying again' : 'Held up') : UP_WORD[st];
const upShown = f => f.retry > Date.now() && upLive(f) ? 'err' : f.state;   // what the row says: a file that waits for the connection is still uploading

/* The mycelium that is the overall progress: a band behind the header line. The colony is grown out of sight to its
   end, and its pieces are shown from left to right exactly as far as the bar: the front is where the bar ends. So it
   waits when the upload waits and is complete at 100 %. With reduced motion it is drawn fully grown, once. */
function upMyc(host) {
  const base = h('canvas.wc-myc', { 'aria-hidden': 'true' }), tipsCv = h('canvas.wc-myc', { 'aria-hidden': 'true' });
  host.prepend(base, tipsCv);
  const P = { ...MYC_DEFAULTS(), entries: 12, patches: 0 }, seed = myceliumSeed(), edge = s => Math.max(s[0], s[2]);
  let C = null, sorted = [], shown = 0, W = 0, H = 0, p = 0, raf = 0, dead = false;
  const glow = from => {   // the newest pieces glow like growing tips
    const ctx = tipsCv.getContext('2d'), col = mycInk(); ctx.clearRect(0, 0, W, H);
    if (p >= 1 || !shown) return;
    for (let i = Math.max(from, shown - 6); i < shown; i++) { const s = sorted[i];
      ctx.fillStyle = mycRgba(col, .1); ctx.beginPath(); ctx.arc(s[2], s[3], 2.6, 0, 7); ctx.fill();
      ctx.fillStyle = mycRgba(col, .6); ctx.beginPath(); ctx.arc(s[2], s[3], .9, 0, 7); ctx.fill(); }
  };
  const showTo = most => {   // the pieces up to the progress, at most `most` in one go; true if there is more to show
    const to = p >= 1 ? Infinity : p * W, from = shown;
    while (shown < sorted.length && shown - from < most && edge(sorted[shown]) <= to) shown++;
    mycDraw(base, sorted.slice(from, shown)); glow(from);
    if (shown === sorted.length) mycCords(base, C);
    return shown < sorted.length && edge(sorted[shown]) <= to;
  };
  const redraw = () => { base.getContext('2d').clearRect(0, 0, W, H); mycDraw(base, sorted.slice(0, shown)); if (shown === sorted.length) mycCords(base, C); glow(shown); };
  const frame = () => { raf = 0; if (dead || !C || !base.isConnected) return; if (showTo(600)) raf = requestAnimationFrame(frame); };
  const setup = () => {
    cancelAnimationFrame(raf); raf = 0;
    const r = host.getBoundingClientRect(), dim = []; W = Math.round(r.width); H = Math.round(r.height);
    if (W < 8 || H < 8) { C = null; return; }   // not on screen yet: the ResizeObserver comes back
    mycSize(base, W, H); mycSize(tipsCv, W, H);
    for (const e of host.querySelectorAll('.up-line')) {   // where the words are, the hyphae are drawn faint
      const rg = document.createRange(); rg.selectNodeContents(e);
      for (const b of rg.getClientRects()) if (b.width > 1 && b.height > 1) dim.push({ x: b.left - r.left - 2, y: b.top - r.top - 1, w: b.width + 4, h: b.height + 2 });
    }
    C = mycColony(W, H, seed, P, dim, [['b', 0, 1], ['t', 0, 1], ['l', 0, 1]]); C.maxLen = W * H * .11;
    while (!C.done) C.step();
    sorted = C.segs.slice().sort((a, b) => edge(a) - edge(b)); shown = 0;
    base.getContext('2d').clearRect(0, 0, W, H);
    if (UP_RM.matches) { shown = sorted.length; return redraw(); }
    showTo(Infinity);
  };
  setup();
  let rz = 0;
  const ro = new ResizeObserver(() => { clearTimeout(rz); rz = setTimeout(() => {
    if (dead || !host.isConnected) return;
    const r = host.getBoundingClientRect();
    if (!C || Math.abs(r.width - W) > 2 || Math.abs(r.height - H) > 2) setup();
  }, C ? 200 : 0); });
  ro.observe(host);
  const mo = new MutationObserver(() => { if (C) redraw(); });   // the other theme: redraw in its ink
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  return {
    set(v) { p = Math.max(0, Math.min(1, v)); if (C && !UP_RM.matches && !raf) raf = requestAnimationFrame(frame); },
    info: () => C && { shown, of: sorted.length, done: shown === sorted.length, W, H },
    remove() { dead = true; cancelAnimationFrame(raf); ro.disconnect(); mo.disconnect(); base.remove(); tipsCv.remove(); },
  };
}

/* ---------------------------------------------------------------- files come in */
/* what a file will take on the site, before it is converted: FLAC at about 0.65 of the WAV, MP3 320 at 40,000 bytes a
   second, and the file itself when originals are kept (or when this browser can't make FLAC) */
function upEst(U, f, keep) {
  const mp3 = (f.sec || 0) * 40000, size = f.file.size;
  if (f.type === 'mp3') return size;
  if (f.type === 'flac') return size + mp3;
  if (!upPcm(f)) return size;
  return size * .65 * (f.fmt?.bits === 32 ? .75 : 1) + mp3 + (keep ? size : 0);
}
/* what it takes now: its real size once it is there; while it converts, what is made so far projected to the end, plus the
   file that goes up as it is (the original, or an MP3 or FLAC chosen); the estimate before */
const upSize = (U, f, keep = f.keep ?? U.keep) => f.state === 'done' ? f.bytes
  : f.keep === keep && f.c > .03 && (f.made || f.copy) ? (f.c >= 1 ? f.made : f.made / f.c) + (f.copy || 0) : upEst(U, f, keep);

async function upRead(U, { file, path }) {   // one chosen file: what can be known before its turn comes
  const E = U.E, f = { file, path: path || file.webkitRelativePath || file.name, key: 'f' + ++U.n, state: 'wait', c: 0, sent: 0, made: 0, retry: 0, own: {}, tags: {}, sec: 0 };
  try {
    f.type = await E.pcm.sniff(file);
    const t = await E.readTags(file, f.type); f.tags = t.tags; f.pic = t.cover;
    if (upPcm(f)) { const p = await E.pcm.openPcm(file); f.sec = p.frames / p.rate; f.fmt = { bits: p.bits, float: !!p.float, rate: p.rate }; }
    else if (f.type === 'flac') {   // the first block says the rate, the bits and how many samples there are
      const b = new Uint8Array(await file.slice(18, 26).arrayBuffer()), rate = b[0] << 12 | b[1] << 4 | b[2] >> 4;
      f.fmt = { bits: ((b[2] & 1) << 4 | b[3] >> 4) + 1, rate };
      f.sec = rate ? ((b[3] & 15) * 2 ** 32 + ((b[4] << 24) >>> 0) + (b[5] << 16 | b[6] << 8 | b[7])) / rate : 0;
    }
  } catch {}   // a file that can't be read says why when its turn comes
  f.title = E.niceTitle(file.name, f.tags); f.artist = f.tags.artist || ''; f.remixer = f.tags.remixer || f.tags.tpe4 || '';
  f.no = parseInt(f.tags.track, 10) || parseInt((/^\s*(\d{1,3})[\s._-]/.exec(file.name) || [])[1], 10) || 0;
  return f;
}
function upGuess(fs) {   // one long file is a mix; an album tag, a folder or track numbers make a release
  if (fs.length === 1) return fs[0].sec >= 1200 ? 'mix' : 'release';
  const album = fs[0].tags.album && fs.every(f => f.tags.album === fs[0].tags.album), folder = fs.every(f => f.path.includes('/'));
  return album || folder || fs.filter(f => f.no).length > fs.length / 2 ? 'release' : 'loose';
}
const upSaves = (U, fn) => U.saves = U.saves.then(fn).catch(e => toast(`Not saved: ${e.message}`));   // one after another, so the last change wins
/* the private draft everything goes into */
const upPl = U => U.plP ||= (async () => {
  U.pl = await api('admin/playlist', { title: U.title.trim() || (U.kind === 'loose' ? 'New tracks' : 'New release'), kind: upPlKind(U.kind) });
  const more = {};
  for (const k of ['artist', 'date', 'label', 'catno', 'notes', 'tracklist', ...S.places.PLACE_FIELDS]) if (U[k] && U[k] !== U.pl[k]) more[k] = U[k];
  if (Object.keys(more).length) Object.assign(U.pl, await api('admin/playlist/' + U.pl.id, more));
  return U.pl;
})().catch(e => { U.plP = null; throw e; });

/* list: [{ file, path }], as chosen or dropped */
async function upAdd(list) {
  const U = UP; if (!U) return;
  list = list.filter(x => !x.file.name.startsWith('.'));
  const audio = list.filter(x => UP_AUDIO.test(x.file.name)), pic = list.find(x => UP_IMAGE.test(x.file.name));
  if (!audio.length) return toast('No music in there. The upload takes WAV, AIFF, FLAC and MP3.');
  const gen = U.gen, gone = () => UP !== U || U.gen !== gen;   // closed or stopped in between
  if (U.used == null && !U.files.length) upUsed(U);
  U.adding++; if (!U.chosen) U.dropped = true; if (U.step < 2) U.step = 2; upDraw();
  try {
    if (!await U.ready || gone()) return;   // this browser can't: the pane says why
    const fresh = [];
    for (const x of audio) {
      if (U.files.some(f => f.file.name === x.file.name && f.file.size === x.file.size && f.file.lastModified === x.file.lastModified)) continue;   // the same file twice
      fresh.push(await upRead(U, x));
    }
    if (gone()) return;
    U.files.push(...fresh);
    if (!U.sorted) U.files.sort((a, b) => (a.no || 1e9) - (b.no || 1e9) || a.path.localeCompare(b.path, undefined, { numeric: true }));
    const first = U.files[0];
    if (!first) return;
    if (!U.chosen) { U.kind = upGuess(U.files); U.chosen = U.guessed = true; U.dropped = false; }
    if (!U.title) U.title = first.tags.album || (first.path.includes('/') ? first.path.split('/').slice(-2)[0] : '') || (U.files.length === 1 || U.kind === 'mix' ? first.title : '') || (U.kind === 'loose' ? 'New tracks' : 'New release');
    /* from the first file's tags; a mix's label and catalogue number start empty (a series or podcast is written in by hand).
       U.tagged: what the tags say, kept either way, so it can go again if the type becomes a mix and come back if
       a mix becomes something else (upKind) */
    if (!U.pl) for (const [k, v] of [['date', readDate(first.tags.date).iso], ['label', first.tags.label || first.tags.organization || first.tags.publisher], ['catno', first.tags.catalognumber || first.tags.catalog]])
      if (v) { const x = (U.tagged ||= {})[k] = String(v).slice(0, 200); if (!U[k] && !(U.kind === 'mix' && UP_MIX_EMPTY.includes(k))) U[k] = x; }
    if (pic && !U.pic) U.pic = pic.file;   // a picture among the files is the cover, if the tags have none
    upDraw();
    await upPl(U);
    if (gone()) return;
    for (const f of fresh) upStart(U, f);
    upCover(U);
  } catch (e) { toast(e.message); } finally { U.adding--; if (UP === U) { upEnd(U); upDraw(); } }
}
function upStart(U, f) {
  f.keep = U.keep && upPcm(f);
  Object.assign(f, { state: 'wait', c: 0, sent: 0, made: 0, copy: 0, pk: null, error: null, retry: 0 });
  const job = f.job = U.q.add(f.file, { release: U.pl.slug, path: f.path, original: U.keep, known: f.act === 'replace' ? 'replace' : 'skip', ...f.own });
  job.on = e => upEvent(U, f, job, e);
}
function upEvent(U, f, job, e) {
  if (UP !== U || f.job !== job) return;
  if (e.type === 'state') {
    if (e.state === 'done') {
      const r = job.result;
      Object.assign(f, { state: 'done', id: r.id, c: 1, peaks: r.peaks, sec: r.duration || f.sec, bytes: Object.values(r.files).reduce((a, x) => a + x.size, 0) });
      if (Object.keys(f.own).length) upSaves(U, () => api('admin/track/' + f.id, f.own));   // details typed while it was on its way
      upOrder(U);
    } else if (e.state === 'skipped') { Object.assign(f, { state: 'skip', known: true, id: job.old?.id }); upOrder(U); }
    else if (e.state === 'failed') { f.state = 'fail'; f.error = job.error?.message || 'Something went wrong.'; f.heldBack = job.error?.code === 'held'; }
    else if (e.state !== 'cancelled') f.state = { waiting: 'wait', checking: 'read', working: 'conv' }[e.state];
    upEnd(U);
  } else if (e.type === 'details') {
    if (e.cover && !f.url) { f.url = URL.createObjectURL(e.cover.small); f.img?.replaceWith(f.img = h('img.up-cover', { src: f.url, alt: '', width: 40, height: 40 })); }
  } else if (e.type === 'format') { f.fmt = e.format; f.sec = e.format.seconds; if (f.facts) f.facts.textContent = upFacts(U, f); }
  else if (e.type === 'progress') {
    Object.assign(f, { c: e.read, sent: e.sent, made: e.made, copy: e.copy, state: e.read < 1 ? 'conv' : 'up' });   // a wait for the connection stays shown until its time is up: other parts may still move
    if (e.peaks) f.pk = { v: e.peaks, of: e.of };
  } else if (e.type === 'retry') { f.retry = Date.now() + e.seconds * 1000; f.lost = e.lost; f.held = !!e.held; }
  else if (e.type === 'through') f.held = false;
  else if (e.type === 'note' && e.note === 'no-resume' && !U.noted) { U.noted = true; toast('This browser can’t remember the upload (a private window?). Keep this page open until it is finished.'); }
  upPaint();
}
/* the order in the popup is the order of the release; tracks arrive in the order they finish */
function upOrder(U, now) {
  clearTimeout(U.ordT);
  const save = () => upSaves(U, async () => {
    const mine = U.files.filter(f => f.id && (f.state === 'done' || f.state === 'skip')).map(f => f.id);
    const ids = [...(U.base || []), ...mine.filter(id => !U.base?.includes(id))];   // into an existing one: its own tracks first, as they were
    if (U.pl && mine.length) await api('admin/playlist/' + U.pl.id, { tracks: ids });
  });
  if (now) save(); else U.ordT = setTimeout(save, 300);
}
/* the release's cover: one you chose, else the first picture in the tags, else a picture that came with the files */
function upCover(U) {
  if (U.cover || U.covering || U.cvOwn || !U.pl) return;
  const blob = U.files.find(f => f.pic)?.pic || U.pic;
  if (!blob) return;
  U.covering = true;
  U.cvFiles = uploadCover('playlist', U.pl.id, blob).then(c => { if (U.cvOwn) return; U.pl.cover = c; U.cover = cover(c, true); if (UP === U) { if (U.el.cvMsg) U.el.cvMsg.textContent = 'Found in your files.'; upDraw(); } }).catch(() => {}).finally(() => { U.covering = false; });
}
/* your own picture: it waits for one from your files that is still on its way, so yours is linked last */
function upCoverPick(U) {
  const show = (t, retry) => { U.cvText = t; const m = U.el.cvMsg; if (m) m.replaceChildren(t, ...(retry ? [' ', h('button.up-link', { type: 'button', onclick: retry }, 'Try again')] : [])); };
  pickImage('/api/admin/cover/playlist/' + U.pl.id, c => {
    U.pl.cover = c; U.cover = cover(c, true);
    if (UP !== U) return toast('Cover saved');
    for (const i of U.el.pop.querySelectorAll('.up-cv')) i.src = U.cover;
    show('Your own picture.');
  }, { say: show, wait: U.cvFiles, busy: on => { U.cvOwn = true; U.cvBusy = on; if (U.el.cvBtn) U.el.cvBtn.disabled = on; } });
}
/* has everything arrived? Then the order is saved, who can hear it is applied, and the site's lists are read again */
function upEnd(U) {
  const was = U.finished;
  U.finished = U.files.length > 0 && !upBusy(U);
  if (!U.finished || was) return;
  upOrder(U, true); upAccess(U); upSaves(U, async () => { await loadSite(); if (UP === U) upFresh(U); });
}
function upAccess(U) {   // only once every file is there: nobody is shown half a release
  if (!U.pl || !U.finished || U.files.some(f => f.state === 'fail')) return;
  const want = { visibility: U.vis, download: U.dl ? 'free' : 'off' };
  if (U.into) { if (!U.visSet) want.visibility = U.pl.visibility; if (!U.dlSet) want.download = U.pl.download; }   // e.g. “promo pool” downloads, which the popup has no card for
  upSaves(U, async () => { if (want.visibility !== U.pl.visibility || want.download !== U.pl.download) { Object.assign(U.pl, await api('admin/playlist/' + U.pl.id, want)); await loadSite(); } });
}
const upFresh = U => { if (!U.min && (/^\/admin(\/(overview|releases))?\/?$/.test(location.pathname) || (U.into && location.pathname === '/p/' + U.pl.slug)) && $('#modal').hidden) route(); };   // the library behind the popup shows what is new
function upKeep(U, keep) {   // counts for files that are not finished: one that is on its way starts again
  U.keep = keep;
  saveKeep(keep ? 'on' : 'off').catch(e => toast(`Not saved for next time: ${e.message}`));   // one setting with Admin → Storage: the next upload, anywhere, starts the same
  for (const f of U.files) {
    if (!upPcm(f) || !f.job) continue;
    if (f.job.state === 'waiting') { f.keep = keep; f.job.opts.original = keep; }
    else if (['checking', 'working'].includes(f.job.state) && f.keep !== keep) { const old = f.job; f.job = null; old.cancel(); upStart(U, f); }
  }
  upPaint(true);
}
function upOut(U, f) {   // take a file out of the list
  const job = f.job; f.job = null; job?.cancel();
  if (f.url) URL.revokeObjectURL(f.url);
  U.files.splice(U.files.indexOf(f), 1); upEnd(U); upOrder(U); upAccess(U); upDraw();
}
/* Stop the upload: asked in the popup itself, with the numbers kept true while files still arrive */
const upHere = f => f.state === 'done' || f.state === 'skip';
function upStopAsk(open) {
  const U = UP; if (!U) return;
  const el = U.el;
  if (!open || !upBusy(U)) { el.stop.hidden = true; upPaint(true); return; }
  el.stopT = h('span'); el.stopKeep = h('button.btn.sm', { type: 'button', onclick: () => upStop(U, false) }); el.stopDel = h('button.btn.sm.danger', { type: 'button', onclick: () => upStop(U, true) });
  const on = h('button.btn.sm', { type: 'button', onclick: () => upStopAsk(false) }, 'Carry on');
  el.stop.replaceChildren(h('p', h('b', 'Stop the upload? '), el.stopT), h('div.up-stop-btns', on, el.stopKeep, el.stopDel));
  el.stop.hidden = false; upPaint(true); on.focus();
}
const upMine = U => U.files.filter(f => f.state === 'done' && !f.known && f.id);   // what this upload brought; a file that was on the site before is never deleted
const upOpened = U => !!U.pl && U.pl.visibility !== 'private';   // others can see it already: stopping neither hides nor deletes it
async function upStop(U, del) {
  if (UP !== U) return;
  del = del && !upOpened(U);
  U.gen++; clearTimeout(U.ordT);
  const ends = [], late = [];
  for (const f of U.files) if (!upHere(f)) {
    const job = f.job; f.job = null;
    if (job) { ends.push(job.cancel()); if (job.id && !f.known) late.push(job.id); }
    if (f.url) URL.revokeObjectURL(f.url);
  }
  const kept = U.files.filter(upHere), mine = del ? upMine(U).map(f => f.id) : [];
  let left = 0;
  upSaves(U, async () => {
    const drop = id => api('admin/track/' + id + '?reason=' + encodeURIComponent('Upload stopped'), undefined, 'DELETE');
    for (const id of mine) await drop(id).catch(() => { left++; });
    if (!late.length) return;
    /* a file may have been on its way into the library at that very moment: those new ids are looked for once more */
    await Promise.allSettled(ends); await new Promise(ok => setTimeout(ok, 1000));
    const there = new Set((await api('admin/all')).tracks.map(t => t.id));
    for (const id of late) if (there.has(id)) await drop(id).catch(() => { left++; });
  });
  if (del || !kept.length) {
    for (const f of kept) if (f.url) URL.revokeObjectURL(f.url);
    U.files = []; upClose();
    toast('Stopping…'); await U.saves;
    return toast(left ? `Stopped, but ${nn(left)} could not be deleted. Look in your library.` : mine.length ? 'Stopped. What this upload brought is deleted.' : 'Stopped. Nothing new was kept.');
  }
  U.files = kept; U.vis = U.pl.visibility; U.dl = U.pl.download === 'free'; U.el.stop.hidden = true;   // what was chosen for the whole is not applied to a part; what applies already stays
  upEnd(U); upDraw(); upStep(5);
  toast(`Stopped. ${kept.length === 1 ? '1 file is' : kept.length + ' files are'} kept${upOpened(U) ? '' : ' as a private draft'}.`);
  await U.saves;
  if (left) toast(`${nn(left)} could not be removed. Look in your library.`);
}

/* ---------------------------------------------------------------- the popup */
const upFacts = (U, f) => {
  const T = UP_TYPE[f.type] || 'Audio', fm = f.fmt && f.type !== 'mp3' ? ` · ${f.fmt.bits} bit${f.fmt.float ? ' float' : ''} · ${+(f.fmt.rate / 1000).toFixed(1)} kHz` : '';
  const to = f.type === 'mp3' ? 'stored as it is' : f.type === 'flac' ? 'FLAC as it is + MP3 320' : !f.type ? '' : `${f.keep ?? U.keep ? T + ' + ' : ''}FLAC + MP3 320`;
  return [f.sec ? fmtTime(f.sec) : null, T + fm + (to ? ' → ' + to : '')].filter(Boolean).join(' · ');
};
let UP_INK = null;
const upInk = () => UP_INK ||= (st => ({ off: st.getPropertyValue('--wave').trim(), on: st.getPropertyValue('--wave-on').trim(), acc: st.getPropertyValue('--acc').trim() }))(getComputedStyle(document.documentElement));
/* A row's waveform is its progress bar, in the player's look (2 px bars, 3 px apart). Not read yet: a low line.
   Converted: the real peaks, in ink. Uploaded: the same bars again in the accent colour. */
function upWave(U, f) {
  const c = f.cv; if (!c || !c.clientWidth) return;
  const dpr = devicePixelRatio || 1, w = c.clientWidth, hgt = c.clientHeight;
  if (c.width !== Math.round(w * dpr) || c.height !== Math.round(hgt * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(hgt * dpr); }
  const g = c.getContext('2d'), k = upInk(); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, hgt);
  const n = Math.floor(w / 3), size = upSize(U, f), uN = f.state === 'done' ? n : Math.round(Math.min(1, size ? f.sent / size : 0) * n);
  let pk = f.peaks, of = pk ? pk.length : 0, top = 100;
  if (!pk && f.pk) { pk = f.pk.v; of = f.pk.of; top = pk.reduce((a, v) => Math.max(a, v), 6000); }   // while it converts the values are raw; the loudest so far is full height
  for (let i = 0; i < n; i++) {
    const b = of ? Math.floor(i / n * of) : -1, got = b >= 0 && b < pk.length, bh = got ? Math.max(2, pk[b] / top * (hgt - 4)) : 2;
    g.fillStyle = i < uN ? k.acc : got ? k.on : k.off;
    g.fillRect(i * 3, (hgt - bh) / 2, 2, bh);
  }
}
function upRow(U, f, i) {
  f.cv = h('canvas.up-wave', { 'aria-hidden': 'true' });
  f.word = h('span.up-word'); f.size = h('small'); f.errEl = h('div.up-err', { hidden: true, role: 'status' }); f.knownEl = h('div.up-known', { hidden: true });
  f.img = f.url || U.cover ? h('img.up-cover' + (f.row ? '.still' : ''), { src: f.url || U.cover, alt: '', width: 40, height: 40 }) : h('span.up-cover');   // its own picture, else the release's
  f.tEl = h('b', f.title); f.facts = h('small', upFacts(U, f));
  const fresh = !f.row;
  f.row = h('div.up-row' + (U.kind === 'mix' && U.files.length === 1 ? '.big' : '') + (fresh ? '' : '.in'), f.img, h('div.up-what', f.tEl, f.facts), f.cv, h('div.up-stat', f.word, f.size), f.knownEl, f.errEl);
  if (fresh) setTimeout(() => f.row.classList.add('in'), UP_RM.matches ? 0 : 40 + Math.min(i, 12) * 45);   // new rows settle in, one after the other
  return f.row;
}
/* what a row says besides its word: a file that is already on the site, or one that could not be uploaded */
function upRowMore(U, f, st) {
  const known = f.known && st !== 'done' ? f.act || 'skip' : '', err = (st === 'err' ? 'err' + Math.ceil((f.retry - Date.now()) / 1000) : st === 'fail' ? 'fail' : '') + (upHeld(f, st) ? 'held' : '');
  if (f.moreKey === known + '|' + err) return;
  f.moreKey = known + '|' + err;
  f.knownEl.hidden = !known; f.errEl.hidden = !err;
  if (known) f.knownEl.replaceChildren(h('span', known === 'skip' ? 'Already on your site, so it joins this without being uploaded again.' : 'Already on your site. Its audio is replaced with this file.'),
    h('div.seg', { role: 'group', 'aria-label': 'What to do with this file' }, [['skip', 'Use that one'], ['replace', 'Replace the audio']].map(([v, t]) =>
      h('button' + (known === v ? '.on' : ''), { type: 'button', 'aria-pressed': String(known === v), onclick: () => {
        if (known === v) return;
        f.act = v;
        if (v === 'replace') upStart(U, f); else { const job = f.job; f.job = null; job?.cancel(); f.state = 'skip'; }
        upEnd(U); upPaint(true);
      } }, t))));
  if (st === 'err') f.errEl.replaceChildren(`${f.held ? 'Not getting through' : f.lost ? 'Lost the connection' : 'The site did not answer'}. Trying again in ${Math.max(1, Math.ceil((f.retry - Date.now()) / 1000))} s`);
  if (st === 'fail') f.errEl.replaceChildren(h('span', f.error), h('span.up-acts',
    h('button.up-link', { type: 'button', onclick: () => { if (f.job?.state === 'failed') { f.state = 'wait'; f.job.retry(); } else upStart(U, f); upEnd(U); upPaint(true); } }, 'Try again'),
    h('button.up-link', { type: 'button', onclick: () => upOut(U, f) }, 'Take it out')));
}
function upCard(name, value, cur, title, text, side, pick) {   // one choice among a few: a radio button drawn as a card
  return h('label.up-opt', h('input', { type: 'radio', name, value, checked: cur === value, onchange: () => pick(value) }), h('b', title), side && h('span.up-opt-n', side), h('small', text));
}
const upPlKind = k => k === 'loose' ? 'playlist' : k === 'mix' ? 'mix' : 'release';   // what the choice is saved as
const UP_MIX_EMPTY = ['label', 'catno'];   // a mix starts without them, whatever its file's tags say
function upKind(k) {
  const U = UP;
  if (U.chosen && U.kind === k) return upStep(2);
  const was = upPlKind(U.kind), now = upPlKind(k), clear = {};
  if (now === 'mix') for (const f of UP_MIX_EMPTY) { if (U.tagged?.[f] && U[f] === U.tagged[f]) U[f] = clear[f] = ''; }   // only what the tags put there, not what was typed
  else if (was === 'mix') for (const f of UP_MIX_EMPTY) if (U.tagged?.[f] && !U[f]) U[f] = clear[f] = U.tagged[f];   // and back: no longer a mix, so the tags fill what is still empty
  U.kind = k; U.chosen = true; U.guessed = false; U.step = 2;
  if (U.pl && (was !== now || Object.keys(clear).length)) upSaves(U, async () => { Object.assign(U.pl, await api('admin/playlist/' + U.pl.id, { kind: now, ...clear })); });
  upDraw();
}
function upPick(folder) {   // the browser's own file window
  const i = h('input', { type: 'file', multiple: true, accept: folder ? null : AUDIO_FILES, webkitdirectory: folder || null });
  i.onchange = () => upAdd([...i.files].map(file => ({ file, path: file.webkitRelativePath || file.name })));
  i.click();
}

function upPaneType(U) {
  return h('div.up-pane', h('h3.up-h', 'What are you adding?'),
    h('p.up-sub', U.guessed ? 'Guessed from your files. Change it if it is something else.' : 'You can still change this later.', ' Everything starts private: only you can hear it. You choose who else can in step 4, Access.'),
    h('div.up-opts.up-types', Object.entries(UP_KINDS).map(([k, [t, lead, ...parts]]) => h('button.up-opt.up-type' + (U.chosen && U.kind === k ? '.on' : ''), { type: 'button', onclick: () => upKind(k) }, upArt(k), h('b', t), h('span.up-lead', lead),
      parts.map(([head, ...lines]) => h('span.up-why', h('span.t-cap', head), lines.map(x => h('span' + (lines.length > 1 ? '.up-li' : ''), x))))))));
}
function upPaneFiles(U) {
  const el = U.el, n = U.files.length, empty = !n, cant = U.test && !U.test.ok, touch = matchMedia('(pointer: coarse)').matches, folders = 'webkitdirectory' in HTMLInputElement.prototype && !touch;   // touch: a phone or tablet, as the upload engine decides it
  el.list = h('div.up-list', U.files.map((f, i) => upRow(U, f, i)));
  el.sumC = h('span.up-opt-n'); el.sumK = h('span.up-opt-n');
  el.held = h('div.up-held', { hidden: true, role: 'status' }, upSide('held'), h('div', h('b', `Something on this ${touch ? 'device' : 'computer'} is holding your files back`),
    h('p', 'Your site answers, so the internet is fine. The files themselves are not getting through.'),
    h('ul', h('li', 'An ad blocker, a VPN or a security program can do this. Pause it for this site.'), h('li', 'Or open your site in another browser and upload there.')),
    h('p.up-held-keep', 'Nothing is lost. The upload carries on where it stopped.')));
  el.costLine = h('p.r2-cost', { hidden: true });
  el.meter = r2Meter(el.costLine, h('p.msg', `Cloudflare stores ${R2_FREE_GB} GB for free. The lighter part is this upload. Not counted: pictures, and anything else in your Cloudflare account. The real use and cost can be higher.`));
  el.meter.hidden = true;
  const guess = { mix: 'One long file: this looks like a mix or a live set.', release: n === 1 ? 'One file: this looks like a single.' : `${n} files that belong together: this looks like a release.`, loose: `${n} files with nothing in common: they go into a private playlist.` }[U.kind];
  const keep = (v, title, text, side) => { const c = upCard('up-keep', v, U.keep ? 'yes' : 'no', title, text, null, x => upKeep(U, x === 'yes')); c.querySelector('small').before(side); return c; };
  return h('div.up-pane',
    h('h3.up-h', n === 1 ? 'Your file' : 'Your files'),
    cant ? h('p.up-no', { role: 'alert' }, U.test.error ? [h('b', 'The upload could not start.'), ' ' + U.test.error] : [h('b', 'This browser can’t convert music, so it can’t upload here.'), ' Nothing is wrong with your files. Update the browser, or use a current Safari, Chrome or Firefox.'])
      : U.into ? h('p.up-sub', `Into “${U.into.title}”${U.base.length ? `, after the ${nn(U.base.length)} already there` : ''}. WAV, AIFF, FLAC or MP3, just as they are; they upload while you carry on.`)
      : empty ? h('p.up-sub', U.adding ? 'Reading your files…' : 'WAV, AIFF, FLAC or MP3, just as they are. Nothing to convert first.')
        : h('p.up-sub', U.guessed ? guess + ' ' : 'They upload while you carry on. ', U.guessed && h('button.up-link', { type: 'button', onclick: () => upStep(1) }, 'Change')),
    !cant && empty && !U.adding && h('button.drop.up-pick', { type: 'button', onclick: () => upPick() }, h('b', folders ? 'Drop your files or a whole folder here' : 'Choose your files'), h('span', folders ? 'As many as you like at once, or click to choose them' : 'As many as you like at once: WAV, AIFF, FLAC or MP3')),   // "Can I drop multiple files?" (user test, 22 Dec)
    !cant && empty && !U.adding && folders && h('p.up-more', h('button.up-link', { type: 'button', onclick: () => upPick(true) }, 'Choose a folder')),
    el.held, el.list,
    !empty && h('p.up-more', h('button.up-link', { type: 'button', onclick: () => upPick() }, 'Add more files'), U.adding > 0 && h('span', ' Reading your files…')),
    !empty && U.files.some(upPcm) && h('div.up-keep', h('h4.t-cap', 'What gets stored'),
      h('div.up-opts', { role: 'radiogroup', 'aria-label': 'What gets stored' },
        keep('no', 'Compact', 'FLAC + MP3 320. FLAC is lossless: nothing you can hear or measure is lost.', el.sumC),
        keep('yes', 'Keep my originals', 'Your WAV or AIFF files exactly as they are, plus FLAC + MP3 320. Takes about 2.2 times the space.', el.sumK)),
      h('p.msg', 'Counts for files that are not finished yet.')),
    !empty && el.meter,
    touch && !cant && h('div.up-phone', I('phone'), h('p', h('b', 'On a phone or tablet'),
      ' Keep this page open: the upload pauses while you are in another app or the screen is locked, and goes on when you come back. A long file takes a moment to appear after you pick it. Handy for short tracks and voice notes; for releases and long mixes, a computer is smoother.')));
}
function upPaneDetails(U) {
  const mix = U.kind === 'mix', loose = U.kind === 'loose', el = U.el, saved = {};
  const fld = (label, key, o = {}) => {
    const inp = o.opts ? select(o.opts) : h(o.area ? 'textarea' : 'input', { placeholder: o.ph || '' }); if (o.area) inp.rows = o.rows || 3; else if (!o.opts) inp.type = 'text';
    inp.value = U[key]; let t = 0;
    const save = () => {
      clearTimeout(t);
      if (!U.pl || saved[key] === U[key] || (key === 'title' && !U[key].trim())) return;
      const v = saved[key] = U[key];
      upSaves(U, async () => {
        const slug = U.pl.slug; Object.assign(U.pl, await api('admin/playlist/' + U.pl.id, { [key]: v }));
        if (U.pl.slug !== slug) for (const f of U.files) if (f.job && ['waiting', 'checking', 'working'].includes(f.job.state)) f.job.edit({ release: U.pl.slug });   // the page's address followed the title
      });
    };
    inp.oninput = () => { U[key] = inp.value; if (key === 'title') upPaint(true); clearTimeout(t); t = setTimeout(save, 700); };
    inp.onchange = save;
    const lab = h('label.f', h('span', label), inp);
    if (o.date) {   // saved when the field is left, once it is clear which day is meant
      inp.oninput = null;
      lab.note = dateField(inp, U.date, v => { U.date = v; save(); }, text => { U.dateBad = text; });
      if (U.dateBad != null) { inp.value = U.dateBad; lab.note.check(); }   // drawn again: still the same question
      el.date = inp;
    }
    return lab;
  };
  const date = !loose && fld('Date', 'date', { date: true, ph: DATE_PH });
  const trk = (f, i) => {
    f.dot = h('span.up-dot');
    const edit = (key, label, ph) => { const inp = h('input', { type: 'text', value: f[key], placeholder: ph || '', 'aria-label': label });
      inp.onchange = () => {
        const v = inp.value.trim();
        if (key === 'title' && !v) { inp.value = f.title; return; }
        f[key] = f.own[key] = v; if (key === 'title' && f.tEl) f.tEl.textContent = v;
        if (f.id && (f.state === 'done' || f.state === 'skip')) upSaves(U, () => api('admin/track/' + f.id, { [key]: v })); else if (f.job && upLive(f)) f.job.edit({ [key]: v });
      };
      return inp; };
    return h('div.up-trk', { 'data-tid': f.key }, h('span.grip', { title: 'Drag to change the order' }, I('grip')), h('span.n', String(i + 1)), edit('title', `Title of track ${i + 1}`),
      h('div.up-trk-more', edit('artist', `Artist of track ${i + 1}`, U.artist || 'Artist'), edit('remixer', `Remixer of track ${i + 1}`, 'Remixer')), f.dot);
  };
  el.trks = !mix && h('div.up-trks', U.files.map(trk));
  if (el.trks) sortable(el.trks, keys => { U.files = keys.map(k => U.files.find(f => f.key === k)).filter(Boolean); U.sorted = true; upOrder(U); upDraw(); }, '.up-trk');
  return h('div.up-pane', h('h3.up-h', 'Details'),
    h('p.up-sub', 'Filled in from your files. Change anything now; the upload carries on behind this.'),
    /* a mix has nine fields in one grid: three rows of three on a computer, pairs on a phone (title and artist, the party
       and the place, city and country, date and label, then the catalogue number), so its place costs one row */
    mix ? [h('div.three', fld('Title', 'title'), fld('Artist', 'artist'), fld('Party or night', 'event'), fld('Recorded at', 'venue', { ph: 'Club or place' }),
      fld('City', 'venue_city'), fld('Country', 'venue_country', { opts: countryOpts() }), date, fld('Label', 'label', { ph: 'optional' }), fld('Catalogue number', 'catno', { ph: 'optional' })), date.note]
    : [h('div.two', fld(loose ? 'Playlist name' : 'Title', 'title'), fld('Artist', 'artist')),
      !loose && h('div.three', date, fld('Label', 'label'), fld('Catalogue number', 'catno', { ph: 'optional' })), date && date.note],
    !loose && h('div.up-coverrow', h('img.up-cv', { src: U.cover || art(U.title || 'cover'), alt: 'Cover', width: 72, height: 72 }),
      h('div', el.cvBtn = h('button.btn.sm', { type: 'button', disabled: !U.pl || U.cvBusy, onclick: () => upCoverPick(U) }, 'Change cover'),
        el.cvMsg = h('small.msg', U.cvText || (U.cover ? 'Found in your files.' : U.pl ? 'No picture found in your files.' : 'Add your files first.')))),
    mix ? [fld('Tracklist', 'tracklist', { area: true, rows: 6, ph: '00:00 Artist – Title\n06:40 Artist – Title' }), h('p.msg', 'A time at the start of a line becomes a chapter.')]
      : [h('h4.t-cap.up-trks-h', 'Tracks'), el.trks, !U.files.length && h('p.msg', 'Your files appear here.')],
    fld('Notes', 'notes', { area: true, rows: 2 }));
}
function upPaneAccess(U) {
  const el = U.el, vis = Object.entries(UP_VIS).filter(([k]) => k !== 'fan' || modOn('superfan'));
  const pick = (name, value, cur, run, ...kids) => h('label.up-opt' + (name === 'up-vis' ? '.up-vis' : ''), h('input', { type: 'radio', name, value, checked: cur === value, onchange: () => run(value) }), kids);
  el.visNote = h('div.up-vis-note', { role: 'status' }); el.dlOff = h('small'); el.dlOn = h('small');
  upAccessText(U);
  return h('div.up-pane', h('h3.up-h', 'Who can hear it?'),
    h('p.up-sub', U.into ? `This is how “${U.into.title}” is set now. Leave it, or change it here; new tracks follow it as they arrive. Private links and team access always work.`
      : 'Private until every file has arrived. Change it at any time. Private links and team access always work.'),
    h('div.up-opts.up-vises' + (vis.length === 4 ? '' : '.odd'), { role: 'radiogroup', 'aria-label': 'Who can hear it' }, vis.map(([k, v]) => pick('up-vis', k, U.vis, x => { U.vis = x; U.visSet = true; upAccessText(U); upAccess(U); upPaint(true); },
      upArt(k), h('span.up-vis-t', h('b', v.t), h('span.up-lead', v.who), v.facts.map(([head, text]) => h('span.up-fact', h('span.t-cap', head), h('i.up-lead-dots', { 'aria-hidden': 'true' }), h('span', text))))))),
    el.visNote,
    h('div.up-dl', h('div.up-dl-h', h('h4.t-cap', 'Downloads'), h('small', 'MP3. Lossless uploads also as FLAC, WAV and AIFF.')),
      h('div.up-opts.up-dls', { role: 'radiogroup', 'aria-label': 'Downloads' }, [['off', 'Listen only', el.dlOff], ['on', 'Listen and download', el.dlOn]].map(([v, t, text]) =>
        pick('up-dl', v, U.dl ? 'on' : 'off', async x => {
          if (x === 'on' && !U.dl && !await upOfferOk(U)) { el.pop.querySelector('input[name="up-dl"][value="off"]').checked = true; return; }
          U.dl = x === 'on'; U.dlSet = true; upAccess(U); }, h('b', t), text)))));
}
/* the check before you offer, on what the popup knows; a line goes back to Details, to its field */
async function upOfferOk(U) {
  const p = { kind: U.kind === 'loose' ? 'playlist' : 'release', cover: U.cover || U.pl?.cover, date: U.date, artist: U.artist };
  const ts = U.kind === 'mix' ? [] : U.files.map(f => ({ id: f.key, title: f.title, artist: f.artist }));
  U.el.pop.inert = true;   // the dialog opens over the popup
  try { return await offerCheck(offerIssues(p, ts), U.title || 'this', it => {
    U.el.pop.inert = false; upStep(3);
    const pane = U.el.panes[2], row = it.tid && pane.querySelector(`.up-trk[data-tid="${CSS.escape(it.tid)}"]`);
    jumpTo(it.what === 'cover' ? pane.querySelector('.up-coverrow .btn') : it.what === 'date' ? U.el.date
      : row ? row.querySelectorAll('input')[it.what === 'artist' ? 1 : 0] : null);
  }); } finally { U.el.pop.inert = false; }
}
/* what depends on the choice: who could download, and what else there is to know (the teaser) */
function upAccessText(U) {
  const el = U.el, v = upVis(U.vis);
  el.dlOff.textContent = 'No downloads, unless a private link or team role allows them.';
  el.dlOn.textContent = v.dl;
  el.visNote.hidden = !v.note;
  el.visNote.replaceChildren(...(v.note || []).map(([head, text]) => h('p', h('span.t-cap', head), h('span', text))));
}
/* the side quests after the upload: small line drawings, lighter than the main choices. A moon rising over the horizon,
   two rings that join, a small moon on its orbit. They move once when the step is ready, and a little on hover */
const UP_NEXT_ART = {
  held: '<circle class="up-n-fill" cx="10" cy="24" r="5.5"/><path class="up-n-orbit" d="M17.5 24h5"/><path d="M26 11v26"/><path class="up-n-orbit" d="M29.5 24h2.5"/><circle class="up-n-soft" cx="39" cy="24" r="6.5"/>',   // a file, stopped at a line before the site
  open: '<defs><clipPath id="up-n-sky"><rect width="48" height="33"/></clipPath></defs><path class="up-n-line" d="M3 33h42"/><g clip-path="url(#up-n-sky)"><circle class="up-n-rise up-n-fill" cx="24" cy="30" r="12"/></g>',
  link: '<circle class="up-n-l up-n-soft" cx="17.5" cy="24" r="10.5"/><circle class="up-n-r up-n-soft" cx="30.5" cy="24" r="10.5"/>',
  more: '<circle class="up-n-fill" cx="24" cy="24" r="8"/><circle class="up-n-orbit" cx="24" cy="24" r="17.5"/><g class="up-n-sat"><circle class="up-n-solid" cx="41.5" cy="24" r="3"/></g>',
};
/* a preview of where each side quest leads, in the space below them: a wireframe, not a screenshot, and what it lets you do.
   It follows the pointer and the keyboard; on a phone (no hover) it is left out */
const UP_PEEK_ART = {
  open: '<rect class="up-k-box" x="8" y="10" width="44" height="44" rx="2"/><path class="up-k-ink" d="M62 16h50M62 26h30"/><circle class="up-k-dot" cx="69" cy="44" r="6"/><path class="up-k-dim" d="M80 44h48"/>'
    + '<path class="up-k-dim" d="M8 70h144M8 82h144M8 94h144"/><path class="up-k-ink" d="M14 70h40M14 82h56M14 94h32"/><circle class="up-k-dot" cx="146" cy="70" r="2"/><circle class="up-k-dot" cx="146" cy="82" r="2"/><circle class="up-k-dot" cx="146" cy="94" r="2"/>',
  link: '<rect class="up-k-box" x="8" y="14" width="144" height="22" rx="11"/><circle class="up-k-ring" cx="22" cy="25" r="4.5"/><circle class="up-k-ring" cx="28" cy="25" r="4.5"/><path class="up-k-ink" d="M40 25h70"/><rect class="up-k-dot" x="118" y="19" width="28" height="12" rx="6"/>'
    + '<rect class="up-k-box" x="56" y="48" width="48" height="56" rx="6"/><rect class="up-k-dim-f" x="64" y="56" width="32" height="20" rx="1"/><path class="up-k-ink" d="M64 84h24M64 92h16"/><path class="up-k-dash" d="M80 36v12"/>',
  more: '<rect class="up-k-box up-k-back" x="28" y="20" width="104" height="72" rx="3"/><rect class="up-k-box up-k-back2" x="20" y="26" width="120" height="72" rx="3"/>'
    + '<rect class="up-k-box up-k-front" x="12" y="32" width="136" height="72" rx="3"/><circle class="up-k-dot" cx="80" cy="60" r="8"/><path class="up-k-ink" d="M76 60h8M80 56v8"/><path class="up-k-dim" d="M52 82h56"/>',
};
function upPeekText(U, k) {
  const who = !U.pl || U.vis === 'private' ? 'Right now only you can open it.' : `${upVis(U.vis).done}${U.finished ? '' : ', once everything has arrived'}.`;
  return {
    open: ['Your release page', 'Cover, tracks and the player, the way your listeners see it. ' + who],
    link: ['A link for one person', 'It opens this release, even while it is private. Give it a name, let it download or not, and set an end date. You see how often it was opened, and can close it at any time.'],
    more: [U.kind === 'mix' ? 'Another mix' : U.kind === 'loose' ? 'More loose tracks' : 'The next release', 'Add music opens again from the start. Everything you just did stays as it is.'],
  }[k];
}
function upPeek(U, k) {
  const el = U.el; if (!el.peek || el.peek.dataset.k === k) return;
  el.peek.dataset.k = k;
  const [t, d] = upPeekText(U, k);
  el.peek.replaceChildren(drawn('span.up-peek-art', { 'aria-hidden': 'true' }, `<svg viewBox="0 0 160 112">${UP_PEEK_ART[k]}</svg>`), h('span.up-peek-t', h('span.t-cap', 'Preview'), h('b', t), h('small', d)));
  el.peek.classList.remove('in'); void el.peek.offsetWidth; el.peek.classList.add('in');
}
const upSide = k => drawn('span.up-side', { 'aria-hidden': 'true' }, `<svg viewBox="0 0 48 48">${UP_NEXT_ART[k]}</svg>`);
/* where there is no hover (phones), each side quest carries its own preview: the same wireframe, small, and what it lets you do */
function upNextPeeks(U) {
  for (const [k, el] of Object.entries(U.el.nextPeek || {})) { const d = upPeekText(U, k)[1]; if (el.lastChild.textContent !== d) el.lastChild.textContent = d; }
}
function upPaneDone(U) {
  const el = U.el;
  el.doneEye = h('p.eyebrow'); el.doneT = h('h3'); el.doneBy = h('p.up-card-by'); el.doneFacts = h('p.up-card-facts'); el.doneWho = h('p.up-card-who'); el.doneNote = h('p.msg'); el.link = h('div.up-linkrow', { hidden: true }); el.phone = h('div.up-phone', { hidden: true });
  el.nextPeek = {};
  const next = (k, t, d, run) => h('button.up-opt.up-next-o', { type: 'button', onclick: run, onpointerenter: () => upPeek(U, k), onfocus: () => upPeek(U, k) }, upSide(k), h('span.up-next-t', h('b', t), h('small', d)),
    el.nextPeek[k] = h('span.up-next-peek', drawn('span.up-peek-art', { 'aria-hidden': 'true' }, `<svg viewBox="0 0 160 112">${UP_PEEK_ART[k]}</svg>`), h('small')));
  el.next = h('div.up-opts.up-next',
    next('open', 'Open the page', 'See it the way your listeners will.', () => { const slug = U.pl.slug; upClose(); go('/p/' + slug); }),
    next('link', 'Make a private link', 'Send it to someone before it is public.', async () => {
      try {
        let copyB; const url = `${location.origin}/p/${U.pl.slug}?k=${(await api('admin/share', { playlist: U.pl.id, label: '' })).token}`, inp = h('input', { type: 'text', readOnly: true, value: url, 'aria-label': 'Private link', onfocus: e => e.target.select() });
        el.link.hidden = false;
        el.link.replaceChildren(inp, copyB = h('button.btn.sm', { type: 'button', onclick: e => copyText(url, 'Private link', e.currentTarget) }, 'Copy'));
        copyText(url, 'Private link', copyB);
      } catch (e) { toast(e.message); }
    }),
    next('more', U.into ? 'Add more to it' : U.kind === 'mix' ? 'Add another mix' : U.kind === 'loose' ? 'Add more music' : 'Add another release', U.into ? 'More files for the same one.' : 'Start again with new files.', () => { const slug = U.into && U.pl.slug; upClose(); if (slug) U.saves.then(() => upInto(slug)); else upOpen(); }));
  /* "Open it on your phone": a quiet action on the heading's line, so the step needs no more room. A phone has no use
     for a code to scan with a phone, so it is offered on computers only. The link is made once. */
  el.phoneB = !matchMedia('(hover: none)').matches && h('button.btn.sm.up-phone-b', { type: 'button', onclick: async () => {
    try {
      U.phoneUrl ||= `${location.origin}/p/${U.pl.slug}?k=${(await api('admin/share', { playlist: U.pl.id, label: 'My phone' })).token}`;
      const svg = (await import('/static/qr.js')).qrSvg(U.phoneUrl, 'A code that opens this release on your phone');
      el.phone.hidden = false; el.peek.hidden = true;   // the code takes the preview's place
      el.phone.replaceChildren(svg ? drawn('span.up-phone-qr', {}, svg) : h('input', { type: 'text', readOnly: true, value: U.phoneUrl, 'aria-label': 'Private link', onfocus: e => e.target.select() }),
        h('span.up-phone-t', h('b', svg ? 'Point your phone’s camera at this code' : 'Open this link on your phone'),
          h('small', 'It opens this release through a private link called “My phone”, so you don’t have to sign in there. The link plays the music and does not download it. You can close it at any time: open the release, then Share.')));
      el.phone.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    } catch (e) { toast(e.message); }
  } }, I('phone'), 'Open it on your phone');
  const pane = h('div.up-pane', el.doneEye,
    h('div.up-card', h('img.up-cv', { src: U.cover || art(U.title || 'cover'), alt: 'Cover', width: 120, height: 120 }), h('div', el.doneT, el.doneBy, el.doneFacts, el.doneWho)),
    el.doneNote, h('div.up-next-head', h('h4.t-cap.up-next-h', 'What next?'), el.phoneB), el.next, el.link, el.phone, el.peek = h('div.up-peek', { 'aria-hidden': 'true' }));
  upPeek(U, 'open'); upNextPeeks(U);
  return pane;
}

function upBuild() {   // the popup's frame, once
  const U = UP, el = U.el;
  el.steps = h('nav.up-steps', { 'aria-label': 'Steps' }, UP_STEPS.map((s, i) => h('button.up-step', { type: 'button', disabled: !!U.into && i === 0, onclick: () => upStep(i + 1) }, h('span.up-step-n', String(i + 1)), h('span.up-step-t', s))));
  el.count = h('b'); el.rest = h('span'); el.rate = h('span.up-rate'); el.bar = h('i');
  el.stopB = h('button.up-link.up-stop-b', { type: 'button', hidden: true, onclick: () => upStopAsk(true) }, 'Stop the upload');
  el.stop = h('div.up-stop', { hidden: true, role: 'group', 'aria-label': 'Stop the upload' });
  el.costT = h('span');
  el.top = h('div.up-top', { hidden: true }, h('div.up-lrow', h('p.up-line', { role: 'status' }, el.count, el.rest, el.rate), el.stopB), h('div.up-bar', el.bar));
  el.back = h('button.btn', { type: 'button', onclick: () => upStep(U.step - 1) }, 'Back');
  el.fwd = h('button.btn.solid', { type: 'button', onclick: () => U.step === 5 ? upAskClose() : U.step === 3 && U.dateBad != null && el.date?.isConnected ? el.date.focus() : upStep(U.step + 1) });
  el.body = h('div.up-body');
  el.pop = h('div.up-pop', { role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Add music', tabIndex: -1 },   // a div: every <section> gets a page's spacing
    h('header.up-head', h('h2.up-title', U.into ? `Add music to “${U.into.title}”` : 'Add music'), el.steps,
      h('button.ic.up-min', { type: 'button', 'aria-label': 'Make it small', title: 'Make it small', onclick: upMin }, I('minus')),
      h('button.ic', { type: 'button', 'aria-label': 'Close', title: 'Close', onclick: upAskClose }, I('close'))),
    el.top, el.stop, el.body,
    h('footer.up-foot', h('a.up-legal', { href: '/third-party', target: '_blank', rel: 'noopener' }, 'Third-party software'), el.back, el.fwd));   // a new tab: the upload must not be left
  el.shade = h('div.up-shade', { onpointerdown: e => { el.down = e.target === el.shade; }, onclick: e => { if (e.target === el.shade && el.down) upAskClose(); } }, el.pop);
  for (const ev of ['focusout', 'pointerup']) el.pop.addEventListener(ev, () => setTimeout(() => upCostAsk(U), 400));   // what it waited for may be over
  document.body.append(el.shade);
  document.documentElement.classList.add('up-open');
  U.tick = setInterval(() => { if (UP === U && upBusy(U)) upPaint(); }, 500);
  upDraw(); el.pop.focus({ preventScroll: true });
}
function upDraw() {   // the panes, again: after files came or went, or the type changed. What was typed is kept in U
  const U = UP; if (!U?.el.pop) return;
  const el = U.el, y = el.body.scrollTop;
  el.panes = [upPaneType(U), upPaneFiles(U), upPaneDetails(U), upPaneAccess(U), upPaneDone(U)];
  el.body.replaceChildren(...el.panes);
  for (const f of U.files) f.seen = f.moreKey = null;
  el.top.hidden = !U.files.length;
  if (U.files.length && !U.myc) U.myc = upMyc(el.top);
  upStep(U.step, true); el.body.scrollTop = y;
}
function upStep(n, quiet) {
  const U = UP; if (!U) return;
  n = Math.max(1, Math.min(5, n));
  if (n > 1 && !U.chosen && !U.dropped) n = 1;
  if (U.into && n === 1) n = 2;   // it is already a release or a playlist   // dropped files are looked at first: the type is guessed from them
  if (n > 2 && !U.files.length) n = 2;
  U.step = n;
  const el = U.el;
  el.panes.forEach((p, i) => { p.hidden = i !== n - 1; });
  [...el.steps.children].forEach((b, i) => { b.classList.toggle('on', i === n - 1); b.classList.toggle('did', i < n - 1); b.setAttribute('aria-current', i === n - 1 ? 'step' : 'false'); });
  el.back.hidden = n === 1 || n === 5 || (U.into && n === 2);
  el.fwd.hidden = n === 1 || (n === 2 && !U.files.length);
  if (!quiet) el.body.scrollTop = 0;
  upPaint(true);
}
/* The overall progress as it is shown. What is real (U.p) comes in jumps: an upload moves on by whole parts of up to 10 MB.
   The bar, the mycelium and the small ring glide after it on every frame, slowing down as they get there. They are
   never ahead of it on the way up, and stop when it stops. With reduced motion they show it at once. */
const upPct = U => `${U.p >= 1 ? 100 : Math.floor(U.shown * 100)} %`;
function upShow(U) {
  const el = U.el, one = U.files.length === 1;
  upV(el.bar, U.shown * 100); U.myc?.set(U.shown);
  if (el.pill) upV(el.pill.firstChild, U.shown * 100);
  if (one && el.count.textContent !== upPct(U)) { el.count.textContent = upPct(U); if (el.pill && !U.finished) el.pill.lastChild.textContent = `Uploading ${upPct(U)}`; }
}
function upGlide(U) {
  if (U.raf || U.shown === U.p) return;
  let was = 0;
  const frame = now => {
    U.raf = 0;
    if (UP !== U) return;
    const dt = was ? Math.min(.05, (now - was) / 1000) : 1 / 60; was = now;   // after a pause (another tab) it glides on, it doesn't jump
    const w = 2 / (U.p >= 1 ? .2 : .45), x = w * dt, gap = U.shown - U.p, k = (U.speed + w * gap) * dt, ease = 1 / (1 + x + .48 * x * x + .235 * x * x * x);   // a damped spring: it has no sudden changes of speed
    let to = U.p + (gap + k) * ease;
    U.speed = (U.speed - w * k) * ease;
    if (UP_RM.matches || Math.abs(to - U.p) < .0002 || (gap < 0) === (to > U.p)) { to = U.p; U.speed = 0; }
    U.shown = to; upShow(U);
    if (to !== U.p) U.raf = requestAnimationFrame(frame);
  };
  U.raf = requestAnimationFrame(frame);
}
/* everything that changes while the upload runs. all: also what changes on a click (sizes, the release card) */
function upPaint(all) {
  const U = UP; if (!U?.el.panes) return;
  const el = U.el, fs = U.files, n = fs.length, one = n === 1, now = Date.now();
  let tot = 0, sent = 0, read = 0, conv = false, landed = 0, coming = 0, old = 0, oldNow = 0, done = 0, failed = 0, sumC = 0, sumK = 0, secs = 0, moving = false, stuck = false, held = false;
  for (const f of fs) {
    const st = upShown(f), size = upSize(U, f);
    if (st === 'done' || st === 'skip') done++;
    if (st === 'fail') failed++;
    if (st === 'conv') conv = true;
    if (upHeldNote(f)) held = true;
    if (st === 'err') stuck = true; else if (st === 'conv' || st === 'up' || st === 'read') moving = true;
    if (st !== 'skip') { tot += size; sent += st === 'done' ? size : Math.min(size, f.sent); read += st === 'done' ? size : size * Math.min(1, f.c); sumC += upSize(U, f, false); sumK += upSize(U, f, upPcm(f)); }
    if (st === 'done') landed += size; else if (upLive(f)) coming += size;   // a file that failed takes no space
    if (f.act === 'replace' && (st === 'done' || upLive(f))) { const x = U.sizes?.[f.id] || 0; old += x; if (st === 'done') oldNow += x; }   // the audio it replaces goes
    if (st !== 'fail') secs += f.sec || 0;
    if (all || upLive(f) || f.seen !== st) {
      f.seen = st;
      if (f.row?.isConnected) { f.row.dataset.state = st; f.row.toggleAttribute('data-held', upHeld(f, st)); f.word.textContent = upWord(f, st); f.size.textContent = st === 'skip' ? '' : upMB(size); upRowMore(U, f, st); upWave(U, f); }
      if (f.dot) { f.dot.dataset.state = st; f.dot.title = upWord(f, st); }
    }
  }
  const clean = U.finished && !failed, p = clean ? 1 : tot ? Math.min(.999, (read + sent) / 2 / tot) : 0;   // half is converting, half is uploading: the two times a row's waveform fills
  U.p = p;
  U.marks.push([now, sent]); while (U.marks.length > 2 && now - U.marks[0][0] > 10000) U.marks.shift();   // the speed of the last ten seconds
  const span = (now - U.marks[0][0]) / 1000, rate = span > 2 ? Math.max(0, sent - U.marks[0][1]) / span : 0, left = rate ? (tot - sent) / rate / 60 : 0;
  el.count.textContent = !n ? 'Reading your files' : one ? upPct(U) : `${done} of ${n}`;
  // short, and the same length while it runs: on a phone it stays on one line (it jumped between one and two)
  el.rest.textContent = !n ? '' : U.finished ? (failed ? ` · ${failed} not uploaded` : ` · all uploaded · ${upMB(landed)}`) : stuck && !moving ? (fs.some(f => upHeld(f, upShown(f))) ? ' · held up, trying again' : ' · offline, waiting')
    : rate ? ` · ${Math.max(1, Math.ceil(left))} min left` : conv ? ' · converting' : ' · getting ready';
  if (el.held) el.held.hidden = !held;
  el.rate.textContent = !U.finished && rate && !(stuck && !moving) ? ` · ${Math.max(1, Math.round(rate * 60 / 1e6))} MB/min` : '';
  upShow(U); upGlide(U);
  const busy = upBusy(U);
  if (!busy) el.stop.hidden = true;
  el.stopB.hidden = !busy || !el.stop.hidden;
  if (!el.stop.hidden) {
    el.stopT.textContent = done ? `${done} of ${n} ${done === 1 ? 'has' : 'have'} arrived. The rest is not uploaded.` : 'Nothing has arrived yet, so nothing is kept.';
    el.stopKeep.hidden = !done; el.stopKeep.textContent = `Stop, keep ${done === 1 ? 'the 1 file' : 'the ' + done + ' files'}`;
    const mine = upMine(U).length;
    el.stopDel.hidden = done > 0 && upOpened(U);
    el.stopDel.textContent = !done ? 'Stop' : mine ? `Stop and delete ${mine === 1 ? 'the 1 new file' : 'the ' + mine + ' new files'}` : 'Stop and delete the draft';
  }
  if (el.meter && U.used != null) {   // the storage meter: what was there, what has arrived, what is still to come
    const was = Math.max(0, U.used - old), after = was + landed + coming, over = r2Over(after);
    el.meter.hidden = false;
    el.meter.set(Math.max(0, U.used - oldNow) + landed, [was, landed, coming], coming > 5e5 ? ` · ${upMB(coming)} still to come` : n && !failed ? ' · all of it has arrived' : '');
    const text = over && n ? `After this upload: ${r2GB(after)}. That is ${over}` : '';
    if (el.costT.textContent !== text) el.costT.textContent = text;
    el.costLine.hidden = !text; el.costLine.textContent = text;
    U.costNew = !!text && landed + coming > 0; U.costTenths = r2Tenths(after);
    if (U.asking && !U.costNew) { U.asking = false; closeModal(); }   // it fits after all
    upCostAsk(U);
  }
  if (el.sumC) { el.sumC.textContent = upMB(sumC); el.sumK.textContent = upMB(sumK); }
  const state = (U.finished ? failed ? 'part' : 'done' : 'busy') + U.step + U.vis;
  if (all || state !== el.state) {
    el.state = state;
    el.doneEye.textContent = !U.finished ? 'Still uploading' : failed ? `Uploaded, apart from ${failed} ${failed === 1 ? 'file' : 'files'}` : 'Uploaded';
    el.doneT.textContent = U.title.trim() || 'Untitled'; el.doneBy.textContent = U.artist;
    el.doneFacts.textContent = [U.kind === 'mix' && one ? null : nn(n - failed), `${Math.max(1, Math.round(secs / 60))} min`].filter(Boolean).join(' · ');
    el.doneWho.replaceChildren(...[U.vis === 'private' && I('lock'), ' ' + upVis(U.vis).done + (U.vis !== 'private' && !clean ? ', once everything has arrived' : '')].filter(Boolean));
    el.next.classList.toggle('wait', !U.finished || !done); if (el.phoneB) el.phoneB.disabled = !U.finished || !done; upNextPeeks(U);
    el.fwd.textContent = U.step === 5 ? (U.finished ? 'Close' : 'Carry on in the corner') : U.step === 4 ? 'Finish' : 'Next: ' + ['', '', 'Details', 'Access'][U.step];
  }
  if (U.step === 5) el.doneNote.textContent = !U.finished ? `${one ? upPct(U) : done + ' of ' + n} so far. You can close this window: the upload carries on in the corner, and what is finished is already saved as a private draft.`
    : failed ? 'See Files for what went wrong. It stays private until every file has arrived, or the missing ones are taken out.' : 'Everything is on your site.';
  if (el.pill) { el.pill.classList.toggle('done', U.finished);
    el.pill.lastChild.textContent = U.finished ? (failed ? `${failed} not uploaded` : `Uploaded ${one ? '1 file' : n + ' of ' + n}`) : one ? `Uploading ${upPct(U)}` : `Uploading ${Math.min(n, done + 1)} of ${n}`; }
}

/* files: [{ file, path }] that were dropped; nothing when Add music was clicked (the type is asked first) */
/* into: an existing release or playlist (from its editor). Its tracks stay, the new ones come after them, and its title,
   cover, who can see it and downloads stay as they are unless changed here. Closing never deletes it. */
function upOpen(files, into) {
  if (!S.site?.admin) return;
  if (!UP && fsBeforeUpload(files, into)) return;
  if (UP && into && UP.pl?.id !== into.id) { if (UP.min) upRestore(); return toast('Another upload is still open. Finish or close it first, then add music here.'); }
  if (UP) { if (UP.min) upRestore(); if (files?.length) upAdd(files); return; }
  const U = UP = { kind: 'release', chosen: false, guessed: false, files: [], step: files?.length ? 2 : 1, finished: false, min: false, adding: 0, n: 0, gen: 0, keep: S.site.settings.keep_originals === 'on',
    vis: 'private', dl: false, title: '', artist: ART(), date: '', label: '', catno: '', notes: '', tracklist: '', event: '', venue: '', venue_city: '', venue_country: '', pl: null, cover: null, dateBad: null, el: {}, myc: null, q: null, test: null, used: null, sizes: null, costOk: (x => x === true ? 0 : typeof x === 'number' ? x : null)(store.get('r2-ok', null)), costTenths: 0, costNew: false, costLater: false, asking: false, saves: Promise.resolve(), marks: [[Date.now(), 0]], p: 0, shown: 0, speed: 0, raf: 0 };
  /* the self-test, before anyone picks a file: this browser must make exactly the right bytes. Both FLAC and
     MP3 must pass (ok), or it can't upload. (A site's own build of LAME counts if it works: ok says so, own doesn't decide.) */
  U.ready = upLoad().then(async E => { U.E = E; U.test = await E.selfTest();
      // with the listening model in the site's storage, a computer also makes each track's sound fingerprint (Admin → Storage)
      if (U.test.ok) U.q = new E.Queue({ sound: !matchMedia('(pointer: coarse)').matches && !!(await api('admin/sound', undefined, 'GET').catch(() => null))?.model?.ready });
      return U.test.ok; })
    .catch(e => { U.test = { ok: false, mp3: false, flac: false, error: e.message }; return false; }).finally(() => { if (UP === U) upDraw(); });
  if (into) {
    Object.assign(U, { into, pl: into, plP: Promise.resolve(into), base: (into.tracks || []).map(t => t.id), kind: into.kind === 'playlist' ? 'loose' : 'release', chosen: true, step: 2,
      vis: into.visibility, dl: into.download === 'free', cover: into.cover ? cover(into.cover, true) : null });
    for (const k of ['title', 'artist', 'date', 'label', 'catno', 'notes', 'tracklist']) U[k] = into[k] || (k === 'artist' ? ART() : '');
  }
  upUsed(U);
  upBuild();
  if (files?.length) upAdd(files);
}
/* Past the free storage: the site's own dialog, over the popup. After OK a browser asks again only when the cost has grown by R2_ASK_AGAIN. The upload never waits for
   it. It never comes while someone types or moves a track, or over another question; its numbers stay true. Closed in
   another way it comes back with the next upload that goes past the limit. */
async function upCostAsk(U) {
  const el = U.el, at = document.activeElement;
  if (UP !== U || !U.costNew || (U.costOk != null && U.costTenths < U.costOk + R2_ASK_AGAIN) || U.costLater || U.asking || U.min || !el.stop.hidden || !$('#modal').hidden || DD || $('.up-drop')
    || (el.pop.contains(at) && at.matches('textarea, input:not([type=radio], [type=checkbox])')) || el.pop.querySelector('.dragging')) return;
  U.asking = true; el.pop.inert = true;
  const ok = await ask({ title: 'More than the free storage', lead: el.costT, body: h('p.msg', `The upload carries on. After OK this browser asks again only when the cost has grown by another $${R2_ASK_AGAIN / 1000} a month.`),
    cancel: 'Ask me later', buttons: [{ label: 'OK, I understand', value: true, solid: true }] });
  el.pop.inert = false;
  if (ok) { U.costOk = U.costTenths; store.set('r2-ok', U.costTenths); } else if (U.asking) U.costLater = true;   // not if it closed by itself, because it fits after all
  U.asking = false;
  if (UP === U && !U.min) (at !== document.body && el.pop.contains(at) ? at : el.pop).focus({ preventScroll: true });
}
/* what is stored before this upload; asked again when the first files come in, if it did not work */
function upUsed(U) {
  api('admin/all').then(d => {
    if (U.used != null || U.files.some(f => f.state === 'done')) return;
    U.used = d.storage_bytes || 0; U.sizes = Object.fromEntries(d.tracks.map(t => [t.id, t.size || 0]));
    if (UP === U) upPaint(true);
  }).catch(() => {});
}
function upMin() {
  const U = UP; if (!U) return;
  if (!upBusy(U)) return upClose();
  U.min = true; U.el.shade.hidden = true; document.documentElement.classList.remove('up-open');
  U.el.pill?.remove();
  document.body.append(U.el.pill = h('button.up-pill', { type: 'button', onclick: upRestore, 'aria-label': 'Show the upload' }, h('span.up-ring'), h('span')));
  upPaint();
}
function upRestore() { const U = UP; if (!U) return; U.min = false; U.el.pill?.remove(); U.el.pill = null; U.el.shade.hidden = false; document.documentElement.classList.add('up-open'); upPaint(true); }
function upAskClose() { if (UP && upBusy(UP)) { upMin(); toast('Still uploading. It carries on down here.'); } else upClose(); }
function upClose() {
  const U = UP; if (!U) return;
  if (U.asking) closeModal();
  UP = null; UP_INK = null; clearInterval(U.tick); cancelAnimationFrame(U.raf); U.myc?.remove(); U.el.shade.remove(); U.el.pill?.remove(); document.documentElement.classList.remove('up-open');
  for (const f of U.files) if (f.url) URL.revokeObjectURL(f.url);
  if (!U.pl && !U.plP) return;
  if (U.files.some(f => f.id)) upOrder(U, true);
  /* nothing arrived: no empty draft is left behind */
  U.saves.then(() => U.plP).then(async () => { if (!U.into && !U.files.some(f => f.id)) await api('admin/playlist/' + U.pl.id, undefined, 'DELETE'); await loadSite(); upFresh(U); }).catch(() => {});
}

/* files dragged over an admin page: one large target. Pictures alone are not for this (the covers have their own place). */
let upDragN = 0;
const upDrags = e => {
  if (!S.site?.admin || !(UP || location.pathname.startsWith('/admin') || upEditing()) || ![...(e.dataTransfer?.types || [])].includes('Files')) return false;
  const items = [...(e.dataTransfer.items || [])];
  return !(items.length && items.every(i => /^image\//.test(i.type)));
};
const upEditing = () => S.edit && S.site?.admin && S.pl && location.pathname === '/p/' + S.pl.slug ? S.pl : null;   // the editor of a release or playlist is open
/* the upload popup for one release or playlist, read fresh first: its track list must be the one on the site now */
async function upInto(slug, files) { try { upOpen(files, await fetchPl(slug)); } catch (e) { toast(e.message); } }
const upDropHide = () => { upDragN = 0; $('.up-drop')?.remove(); };
async function upDropped(dt) {   // everything in what was dropped, folders too; a folder is read in batches of 100, until it is empty
  const plain = [...dt.files].map(file => ({ file, path: file.name })), entries = [...(dt.items || [])].map(i => i.webkitGetAsEntry?.()).filter(Boolean), out = [];
  if (!entries.length) return plain;
  const walk = async (en, base) => {
    if (en.isFile) { const file = await new Promise((ok, no) => en.file(ok, no)).catch(() => null); if (file) out.push({ file, path: base + en.name }); return; }
    const rd = en.createReader();
    for (;;) { const part = await new Promise((ok, no) => rd.readEntries(ok, no)).catch(() => []); if (!part.length) break; for (const x of part) await walk(x, base + en.name + '/'); }
  };
  for (const en of entries) await walk(en, '').catch(() => {});
  return out.length ? out : plain;   // a browser that won't open the entries still gave the files themselves
}
addEventListener('dragenter', e => { if (!upDrags(e)) return; e.preventDefault(); upDragN++;
  if (!$('.up-drop')) document.body.append(h('div.up-drop', h('div.up-drop-in', I('down'), h('b', 'Drop to add music'), h('span', 'WAV, AIFF, FLAC or MP3. Folders too.')))); });
addEventListener('dragover', e => { if (upDrags(e)) e.preventDefault(); });
addEventListener('dragleave', e => { if (upDrags(e) && --upDragN <= 0) upDropHide(); });
addEventListener('drop', async e => {
  if (!upDrags(e)) return upDropHide();
  upDropHide();
  if (e.target.closest?.('.drop:not(.up-pick)')) return;   // another drop zone on the page took it
  e.preventDefault();
  const files = await upDropped(e.dataTransfer);
  if (!files.some(x => UP_AUDIO.test(x.file.name))) return toast('No music in there. The upload takes WAV, AIFF, FLAC and MP3.');
  const ed = !UP && upEditing();
  if (ed) upInto(ed.slug, files); else upOpen(files);
});
addEventListener('keydown', e => { if (e.key === 'Escape' && UP && !UP.min && $('#modal').hidden && !DD) { e.stopPropagation(); if ($('.up-drop')) upDropHide(); else if (!UP.el.stop.hidden) upStopAsk(false); else upAskClose(); } }, true);   // before the site's own Escape: one Escape closes one thing, also when a dialog opens because of it
addEventListener('resize', () => { if (UP) upPaint(true); });
addEventListener('beforeunload', e => { if ((UP && upBusy(UP)) || S.hold?.dirty()) { e.preventDefault(); e.returnValue = ''; } });   // leaving the site asks first
new MutationObserver(() => { UP_INK = null; if (UP) upPaint(true); }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
