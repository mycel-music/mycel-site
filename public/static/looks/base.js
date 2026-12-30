/* What every design except Today shares (static/look.js, DESIGNS). The Worker loads this file and then the design's
   own script (static/looks/<name>.js) before app.js, and the design's stylesheet after style.css; with Today none of
   them is loaded, so that page stays exactly as it was.

   The named parts. app.js draws the page as it always did; this file gives its parts fixed names, data-part="…", so a
   design's stylesheet can arrange them without knowing how app.js builds them. A design never removes a part or its
   text (switching designs must never lose anything); it arranges, restyles, and only where it must adds a small piece
   of its own (a drawing, a dial), marked data-look-own so it is never taken for content.

     header   the bar at the top: name, sections, search, light/dark        footer   the bottom line
     hero     the home page's opening: tagline, intro, next date, shuffle   feature  "Picked for you": a release to play now
     music    releases and playlists      releases, playlists   their grids  mixes    mixes and live sets
     live     dates                        press, merch, bio     their sections            letters   the mailing list
     release  a release, playlist or mix page (cover and facts in side, the tracks in main)
     side, main, cover, tracks           the parts of that page              signin    the sign-in page
     player   the bar at the bottom         wave    its seek line            locked    a superfan release still locked

   A part may have two names (a locked release is release and locked): select them with [data-part~="name"].

   A design's script:  mycelLook.use({ view(where), tick(now), theme() })
     view(where)  the page was drawn (where: 'home', 'release', 'signin', 'admin', 'other'); add your own pieces here.
                  In the admin (no lk-on) base.css hides every piece marked data-look-own, the player's too
     tick(now)    the music moved: { t, dur, p (0–1), playing, title, release, n (a number for this track),
                  level (0–1, how loud it is now), level_slow (0–1, the same over about 2 s) }
     theme()      light and dark were switched
   and has:  key (the artist's number for drawings), rand(seed), css(name) → a colour token, reduced (calm motion),
             dark(), seek(p), toggle(), next(), prev(), el(tag, attrs, …kids), own(el) */
(() => {
  const root = document.documentElement, $ = (s, el = document) => el.querySelector(s), $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const PARTS = { header: '#top', footer: '#foot', hero: '#app > .hero', feature: '.feat', music: '#music', releases: '#releases', playlists: '#playlists',
    shared: '#shared', mixes: '#mixes', live: '#live', press: '#press', merch: '#merch', bio: '#bio', letters: '#list', release: '.pl-page', side: '.pl-page .side',
    main: '.pl-page .main', cover: '.pl-page .side .cv', tracks: '.pl-page .main > .tracks', signin: '#app > .wrap > .panel.narrow', locked: '.pl-page.locked',
    player: '#player', wave: '#wave' };
  /* designs dress the public pages only: the admin keeps its own look (lk-on is on everywhere else, from the first paint) */
  const pub = () => !location.pathname.startsWith('/admin'); root.classList.toggle('lk-on', pub());
  const uses = [], reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const hash = s => [...String(s)].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 2166136261);
  const L = window.mycelLook = {
    name: root.dataset.look, key: +root.dataset.lookKey || 1, parts: PARTS, reduced, hash,
    /* a little generator of numbers from 0 to 1: the same seed always gives the same picture */
    rand(seed) { let n = (seed >>> 0) || 1; return () => ((n = (Math.imul(n, 1664525) + 1013904223) >>> 0) / 4294967296); },
    css: name => getComputedStyle(root).getPropertyValue('--' + name).trim(),
    dark: () => root.dataset.theme === 'dark',
    audio: () => $('body > audio'),
    seek(p) { const a = L.audio(); if (a && a.duration) { a.currentTime = Math.max(0, Math.min(1, p)) * a.duration; feed(); } },
    toggle: () => $('#pl-play')?.click(), next: () => $('#pl-next')?.click(), prev: () => $('#pl-prev')?.click(),
    el(tag, a = {}, ...kids) { const [t, ...cls] = tag.split('.'), e = document.createElement(t); if (cls.length) e.className = cls.join(' ');
      for (const k in a) if (a[k] != null && a[k] !== false) k.startsWith('on') ? e.addEventListener(k.slice(2), a[k]) : k === 'html' ? (e.innerHTML = a[k]) : e.setAttribute(k, a[k]);
      e.append(...kids.flat().filter(x => x != null && x !== false)); e.dataset.lookOwn = ''; return e; },
    /* a piece of the design's own, placed once: the old one (from the last drawing of the page) is replaced */
    own(name, el, where, how = 'prepend') { $$(`[data-look-own="${name}"]`).forEach(x => x !== el && x.remove()); el.dataset.lookOwn = name; if (where && el.parentNode !== where) where[how](el); return el; },
    use(o) { uses.push(o); queueMicrotask(() => { view(); o.theme?.(); feed(); }); },
    now: () => state,
  };
  const call = (fn, ...a) => uses.forEach(o => { try { o[fn]?.(...a); } catch (e) { console.error(e); } });

  /* the page was drawn: name its parts, then let the design add its own */
  let lastView = '';
  function view() {
    for (const [name, sel] of Object.entries(PARTS)) for (const el of $$(sel)) { const has = (el.dataset.part || '').split(' ').filter(Boolean); if (!has.includes(name)) el.dataset.part = [...has, name].join(' '); }
    const path = location.pathname, where = path === '/' ? 'home' : path.startsWith('/p/') ? 'release' : path === '/signin' ? 'signin' : path.startsWith('/admin') ? 'admin' : 'other';
    root.dataset.lookPage = where; root.classList.toggle('lk-on', pub());
    const sig = where + ':' + $$('#app > *').length + ':' + ($('.feat') ? 1 : 0) + ':' + ($('.pl-page') ? 1 : 0);
    if (sig !== lastView) { lastView = sig; fitName(); call('view', where); }
  }
  /* a name with a word too long for the header is set smaller until the word fits (down to 60 %); only then does it break */
  function fitName() {
    const b = $('#top .brand b'); if (!b || !pub()) return;
    b.style.fontSize = ''; b.style.overflowWrap = 'normal';
    const full = parseFloat(getComputedStyle(b).fontSize);
    for (let i = 0, fs = full; i < 4; i++) {   // measured again after each step: the type's width is not quite in proportion
      const rg = document.createRange(); rg.selectNodeContents(b);   // the text's own width, with its fractions
      const over = rg.getBoundingClientRect().width / Math.max(1, b.getBoundingClientRect().width); if (over <= 1 || fs <= full * .6) break;
      fs = Math.max(full * .6, fs / over - .5); b.style.fontSize = fs.toFixed(1) + 'px'; }
    b.style.overflowWrap = '';
  }
  /* and again when the header changes, as when the cart's button arrives beside the switches (the next frame: no loop) */
  let fitting = 0, hdW = 0;
  if ('ResizeObserver' in window) new ResizeObserver(es => { const w = Math.round(es[0].contentRect.width); if (w === hdW || fitting) return; hdW = w;
    fitting = requestAnimationFrame(() => { fitting = 0; fitName(); }); }).observe(document.getElementById('top') || root);
  new MutationObserver(() => { if (!fitting) fitting = requestAnimationFrame(() => { fitting = 0; fitName(); }); })
    .observe(document.getElementById("top") || root, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden", "class"] });
  /* where the switch shows one key (the smallest phones), the key pressed goes away: the focus moves to the one that stays */
  document.addEventListener('click', e => { const k = e.target.closest?.('.theme button'); if (!k) return;
    requestAnimationFrame(() => { if (k.offsetParent) return; const o = [...k.parentElement.querySelectorAll('button')].find(x => x.offsetParent); if (o) o.focus({ preventScroll: true }); }); });
  let pending = 0;
  new MutationObserver(() => { if (!pending) pending = requestAnimationFrame(() => { pending = 0; view(); }); })
    .observe(document.body, { childList: true, subtree: true });
  new MutationObserver(() => { call('theme'); feed(); }).observe(root, { attributes: true, attributeFilter: ['data-theme'] });

  /* the music: where it is, read from the player's own audio element and its bar.
     How loud: level is read from the playing track's waveform (the peaks the page already has for the bar,
     a.mycelPeaks() in player.js) at the playing position, between two points of it. Never from the sound: the audio
     is not routed through Web Audio, which on phones can silence playback, stop it with the screen locked and needs
     each file's server to allow it; playback never depends on a design. It is computed here only, once a frame while
     playing, and designs only read it:
       level       quick to rise (about 80 ms) and slower to fall (about 300 ms), so a design doesn't flicker
       level_slow  over about 2 s, for heavy things
     Both are 0 when nothing plays, when paused, and for a track without a waveform (embedded players, a waveform not
     yet loaded): a design then moves with the position only. Paused, a hidden tab or calm motion: no loop, as before
     (the level then moves only with the player's own time updates). */
  const TAU = { up: .08, down: .3, slow: 2 };
  let state = { t: 0, dur: 0, p: 0, playing: false, title: '', release: '', n: 0, level: 0, level_slow: 0 }, frame = 0, fed = 0;
  const peakAt = (pk, p) => { const x = Math.min(pk.length - 1, Math.max(0, p * pk.length - .5)), i = Math.floor(x), f = x - i;
    return Math.min(1, Math.max(0, ((+pk[i] || 0) * (1 - f) + (+pk[Math.min(pk.length - 1, i + 1)] || 0) * f) / 100)); };
  const ease = (from, to, dt, tau) => from + (to - from) * (1 - Math.exp(-dt / tau));
  function feed() {
    const a = L.audio(), title = $('#pl-title')?.textContent || '', release = $('#pl-ctx')?.textContent || '';
    const dur = a && Number.isFinite(a.duration) ? a.duration : 0, t = a ? a.currentTime || 0 : 0, p = dur ? Math.min(1, t / dur) : 0, playing = !!a && !a.paused;
    const now = performance.now(), dt = Math.min(1, Math.max(0, (now - (fed || now)) / 1000)); fed = now;
    const pk = playing && dur ? a.mycelPeaks?.() : null, raw = pk ? peakAt(pk, p) : 0;
    const level = !pk ? 0 : dt ? ease(state.level, raw, dt, raw > state.level ? TAU.up : TAU.down) : raw, level_slow = !pk ? 0 : ease(state.level_slow, raw, dt, TAU.slow);
    state = { t, dur, p, playing, title, release, n: hash(title + '\n' + release), level, level_slow };
    root.toggleAttribute('data-look-playing', state.playing);
    call('tick', state);
  }
  function loop() { frame = 0; feed(); if (state.playing && !reduced.matches) frame = requestAnimationFrame(loop); }
  for (const ev of ['play', 'pause', 'timeupdate', 'seeked', 'loadedmetadata', 'emptied', 'ended'])
    document.addEventListener(ev, e => { if (e.target.tagName !== 'AUDIO') return; if (ev === 'play' && !frame) loop(); else if (!frame || ev !== 'timeupdate') feed(); }, true);
  addEventListener('resize', () => { lastView = ''; view(); feed(); });
})();
