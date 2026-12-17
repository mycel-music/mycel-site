/* Tape (static/look.js, DESIGNS.tape; tape.css arranges the page). A dubbing desk: the artist's name on a cassette at
   full scale at the head of the home page, its two reels winding with the song (the tape moves from the left spool to
   the right one, the hubs turn), the side the song is on (A or B) on its label and in the player beside a tape counter.
   A release's track list is split into Side A and Side B, and its numbers read A1, A2 … B1.
   Everything here is the design's own (data-look-own) and drawn from what the page already says: the name from the
   header, the release from the player, the sides from the track list. app.js is not touched; if it draws a list again,
   the sides are put back. The cassette is an object with its own plastic and paper; its stripes come from the accent. */
(() => {
  const L = window.mycelLook, $ = (s, el = document) => el.querySelector(s), $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const NS = 'http://www.w3.org/2000/svg';
  const seq = (n, f) => Array.from({ length: n }, (_, i) => f(i)).join('');
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

  /* ---------------------------------------------------------------- the cassette */
  const SPOOL = [295, 705], NAME_W = 695, NAME_PX = 88;
  function cassette() {
    const screws = [[29, 29], [971, 29], [29, 606], [971, 606], [500, 490]];
    return `<svg class="lk-art tp-cas" viewBox="0 0 1000 635" aria-hidden="true" focusable="false" xmlns="${NS}">
 <defs>
  <linearGradient id="tp-plastic" x2=".28" y2="1"><stop stop-color="#656562"/><stop offset=".35" stop-color="#282928"/><stop offset="1" stop-color="#171817"/></linearGradient>
  <linearGradient id="tp-paper" x2=".2" y2="1"><stop stop-color="#fffcef"/><stop offset="1" stop-color="#e2dec9"/></linearGradient>
  <pattern id="tp-ribs" width="4" height="6" patternUnits="userSpaceOnUse"><path d="M0 0H4" stroke="#111" stroke-width="2"/></pattern>
  <clipPath id="tp-window"><rect x="196" y="221" width="608" height="167" rx="80"/></clipPath>
 </defs>
 <rect x="2" y="2" width="996" height="632" rx="32" fill="#121314"/>
 <rect x="5" y="5" width="990" height="617" rx="30" fill="url(#tp-plastic)" stroke="#85847c" stroke-width="4"/>
 <rect x="14" y="12" width="972" height="600" rx="23" fill="url(#tp-ribs)"/>
 <rect x="53" y="36" width="894" height="435" rx="34" fill="#0c0d0e" stroke="#7b7a75" stroke-width="4"/>
 <rect x="65" y="48" width="870" height="410" rx="26" fill="url(#tp-paper)"/>
 <path class="tp-s1" d="M65 193H935V251H65"/><path class="tp-s2" d="M65 251H935V308H65"/><path class="tp-s3" d="M65 308H935V365H65"/><path class="tp-s4" d="M65 365H935V414H65"/>
 <g fill="#191a1a" font-weight="900">
  <rect x="91" y="79" width="86" height="87" rx="7"/><text class="tp-which" x="134" y="145" font-size="66" text-anchor="middle" fill="#faf7e7">A</text>
  <text class="tp-name" x="202" y="143" font-size="${NAME_PX}" letter-spacing="-4" font-style="italic"></text>
  <path d="M204 164H901" stroke="#111" stroke-width="4"/>
  <text class="tp-rel" x="98" y="446" font-size="24"></text><text x="893" y="446" font-size="24" text-anchor="end">STEREO</text>
 </g>
 <rect x="185" y="210" width="630" height="189" rx="87" fill="#131313" stroke="#eeeadb" stroke-width="6"/>
 <g clip-path="url(#tp-window)"><rect x="190" y="218" width="620" height="175" fill="#888a81"/>
 ${SPOOL.map((x, i) => `<g transform="translate(${x},305)"><circle class="tp-spool" r="${i ? 87 : 200}" fill="#241b18" stroke="#100f0d" stroke-width="9"/>
  <circle r="74" fill="#131313" stroke="#393a37" stroke-width="4"/><g class="tp-hub">
  <circle r="56" fill="#dedbcd" stroke="#98958a" stroke-width="5"/><circle r="39" fill="#181918"/>
  ${seq(6, n => `<path d="M-7 -45h14v18H-7Z" transform="rotate(${n * 60})" fill="#dedbcd"/>`)}</g></g>`).join('')}</g>
 <path d="M65 304H176M824 304H935" stroke="#111" stroke-width="2"/>
 <path d="M149 628L185 513H815L851 628Z" fill="url(#tp-plastic)" stroke="#121212" stroke-width="6"/>
 ${[229, 364, 636, 771].map(x => `<circle cx="${x}" cy="578" r="22" fill="#090909" stroke="#575854" stroke-width="4"/>`).join('')}
 ${screws.map(([x, y]) => `<g transform="translate(${x},${y}) rotate(34)"><circle r="14" fill="#aaa89f" stroke="#151515" stroke-width="4"/><path d="M-8 0H8M0 -8V8" stroke="#292927" stroke-width="5"/></g>`).join('')}
</svg>`;
  }
  /* the name as the header writes it; a long one gets smaller, a very long one is pressed to the label's width */
  function fitName(svg) {
    const t = $('.tp-name', svg); if (!t) return;
    const name = ($('#top .brand b')?.textContent || document.title.split(/\s[—–-]\s/)[0] || '').trim().toUpperCase();
    if (t.textContent !== name) t.textContent = name;
    t.setAttribute('font-size', NAME_PX); t.removeAttribute('textLength'); t.removeAttribute('lengthAdjust');
    let w = 0; try { w = t.getComputedTextLength(); } catch {}
    if (!w || w <= NAME_W) return;
    const px = Math.max(54, NAME_PX * NAME_W / w); t.setAttribute('font-size', px.toFixed(1));
    try { w = t.getComputedTextLength(); } catch {}
    if (w > NAME_W) { t.setAttribute('textLength', NAME_W); t.setAttribute('lengthAdjust', 'spacingAndGlyphs'); }
  }
  /* the reels: the left spool gives the tape to the right one; the hubs turn ten times in a song */
  function wind(svg, p, side, rel) {
    $$('.tp-spool', svg).forEach((c, i) => c.setAttribute('r', Math.sqrt(86 ** 2 + 33000 * (i ? p : 1 - p)).toFixed(1)));
    $$('.tp-hub', svg).forEach(g => g.setAttribute('transform', `rotate(${(p * 3600 % 360).toFixed(1)})`));
    const w = $('.tp-which', svg); if (w.textContent !== side) w.textContent = side;
    const r = $('.tp-rel', svg), name = ($('#top .brand b')?.textContent || '').trim();
    let label = (rel || $('.feat h2')?.textContent || '').trim();
    if (name && label.startsWith(name + ' — ')) label = label.slice(name.length + 3);   // the player says "artist — release"; the tape is the artist's already
    if (r.textContent !== label) r.textContent = label.length > 46 ? label.slice(0, 45) + '…' : label;
  }

  /* ---------------------------------------------------------------- sides */
  const half = n => Math.ceil(n / 2);
  const sideOf = (i, n) => n > 1 && i >= half(n) ? 'B' : 'A';
  /* a list of a release's tracks (not mixes, not a shortened preview) */
  const rowsOf = list => list && !list.matches('.media, .press, .edit') && !$(':scope > .row.gap', list) ? $$(':scope > .row', list) : null;

  /* what the player plays, remembered by track: which side, and the tracks of that side */
  const known = new Map();
  function learn(n) {
    const on = $('.row.on[data-tid]'); if (!on) return known.get(n);
    const rows = rowsOf(on.parentElement); if (!rows) return known.get(n);
    const i = rows.indexOf(on), all = rows.map(r => ({ t: $('.tt > b', r)?.textContent || '', d: $(':scope > .d', r)?.textContent || '' }));
    const s = sideOf(i, rows.length), from = s === 'B' ? half(rows.length) : 0, to = rows.length > 1 && s === 'A' ? half(rows.length) : rows.length;
    const info = { side: s, single: rows.length < 2, list: all.slice(from, to).map((x, j) => ({ ...x, no: (rows.length > 1 ? s : '') + (j + 1), on: from + j === i })) };
    known.set(n, info); return info;
  }

  /* Side A and Side B in a release's track list, own headings between app.js's rows */
  function sides() {
    const list = $('[data-part~="release"] [data-part~="main"] > .tracks'); if (!list) return;
    const rows = rowsOf(list)?.filter(r => r.matches('.row')) || [];
    const want = rows.length > 1;
    const heads = $$(':scope > .tp-sh', list);
    if (!want) { heads.forEach(h => h.remove()); return; }
    const at = [rows[0], rows[half(rows.length)]];
    const ok = heads.length === 2 && heads[0].nextElementSibling === at[0] && heads[1].nextElementSibling === at[1];
    if (!ok) {
      heads.forEach(h => h.remove());
      ['A', 'B'].forEach((s, j) => { const h = L.el('h3.tp-sh', {}, 'Side ' + s); h.dataset.lookOwn = 'tape-side-' + s; list.insertBefore(h, at[j]); });
    }
    rows.forEach((r, i) => { const n = $(':scope > .n', r), s = sideOf(i, rows.length), no = s + (i - (s === 'B' ? half(rows.length) : 0) + 1);
      if (n && n.dataset.tp !== no) n.dataset.tp = no; });
  }
  let watch = null;
  function watchList() {
    watch?.disconnect(); watch = null;
    const list = $('[data-part~="release"] [data-part~="main"] > .tracks'); if (!list) return;
    sides();
    watch = new MutationObserver(() => { watch.disconnect(); sides(); watch.observe(list, { childList: true }); });
    watch.observe(list, { childList: true });
  }

  /* ---------------------------------------------------------------- the deck in the player */
  function deck() {
    const main = $('#player .pl-main'), ctl = $('#player .pl-ctl'); if (!main || !ctl) return;
    if (!$('[data-look-own="tape-read"]', main)) {
      const read = L.el('div.tp-read', {},
        L.el('span.tp-side', { role: 'img', 'aria-label': 'Side A' }, L.el('small', { 'aria-hidden': 'true' }, 'Side'), L.el('b', {}, 'A')),
        L.el('span.tp-count', { 'aria-hidden': 'true' }, '000'));
      L.own('tape-read', read); main.insertBefore(read, ctl);
    }
    if (!$('[data-look-own="tape-list"]')) L.own('tape-list', L.el('ol.tp-list', { 'aria-hidden': 'true' }), $('#player'), 'append');
  }
  let listKey = '';
  function readout(now, info) {
    const side = info?.side || 'A', b = $('.tp-side b'), s = $('.tp-side');
    if (b && b.textContent !== side) b.textContent = side;
    if (s) s.setAttribute('aria-label', 'Side ' + side);
    const c = $('.tp-count'), count = String(Math.floor(now.t * 1.7) % 1000).padStart(3, '0');
    if (c && c.textContent !== count) c.textContent = count;
    const ol = $('.tp-list'), k = now.n + ':' + (info ? info.list.map(x => x.on ? 1 : 0).join('') : '');
    if (ol && k !== listKey) { listKey = k;
      ol.innerHTML = info ? info.list.map(x => `<li${x.on ? ' class="on"' : ''}><span>${esc(x.no)}</span><b>${esc(x.t)}</b><i>${esc(x.d)}</i></li>`).join('') : '';
      ol.hidden = !info || info.single; }
    /* the case of the release that plays stands out of the rack */
    const href = $('#pl-ctx')?.getAttribute('href') || '';
    for (const a of $$('[data-part~="music"] .card[href^="/p/"], [data-part~="shared"] .card[href^="/p/"]'))
      a.toggleAttribute('data-tp-on', !!href && a.getAttribute('href') === href && !!now.title);
  }

  /* ---------------------------------------------------------------- wiring */
  function place(where) {
    const hero = $('#app [data-part~="hero"]');
    if (where !== 'home' || !hero) { $$('[data-look-own="tape-deck"]').forEach(x => x.remove()); return; }
    let box = $('[data-look-own="tape-deck"]');
    if (!box || box.parentNode !== hero) {
      box = L.own('tape-deck', L.el('div.tp-deck', { 'aria-hidden': 'true', html: cassette() }));
      hero.prepend(box);
    }
    fitName($('svg', box));
  }
  function tick(now) {
    const info = learn(now.n), svg = $('[data-look-own="tape-deck"] svg');
    if (svg) wind(svg, now.p, info?.side || 'A', now.release);
    readout(now, info);
  }
  L.use({
    view(where) { place(where); deck(); watchList(); tick(L.now()); },
    tick,
    theme() {},
  });
  document.fonts?.ready.then(() => { const svg = $('[data-look-own="tape-deck"] svg'); if (svg) fitName(svg); });
})();
