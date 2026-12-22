/* Signal (static/look.js, DESIGNS.signal): a listening station. The song that plays, or the one that will, leads the home
   page: its title beside one big play button, and its figure, a knotted ring drawn in dots like a sound made visible.
   Every song draws another figure: the shape comes from the artist's key mixed with the song (now.n), so no two artists,
   and no two songs, share one; the position in the song turns it in space, so seeking turns it. A release page shows the
   figure under its cover. The releases are numbered channels (signal.css), and the player gets a round time dial that
   seeks: a real slider (role=slider, arrow keys, drag, at least 44 px), with the time inside it.
   Ink is the page's accent, a few rings the text colour; drawn at most a few times a second, and with calm motion only
   when the position has moved a clear step. While a song plays, the figure breathes with how loud it is (breathe()). */
(() => {
  const L = window.mycelLook, $ = (s, el = document) => el.querySelector(s);
  const fmt = s => { s = Math.max(0, Math.floor(s || 0)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  /* play and pause, drawn; the triangle sits on its centre of mass (x of the three corners averages 12) */
  const PLAY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8.33 5v14l11-7z" fill="currentColor"/></svg>';
  const PAUSE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h3.6v14H7zM13.4 5H17v14h-3.6z" fill="currentColor"/></svg>';

  /* ------------------------------------------------------------ the figure */
  const W = 1100, H = 860;
  function figure(cv, seed, p) {
    if (cv.width !== W) { cv.width = W; cv.height = H; }
    const c = cv.getContext('2d'), ink = L.css('acc') || '#06c', fg = L.css('fg') || '#000';
    c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1; c.clearRect(0, 0, W, H);
    /* the sky of faint dots is the artist's alone; the figure is the artist's and the song's */
    const sky = L.rand(L.key ^ 0x51a7);
    c.fillStyle = fg;
    for (let i = 0; i < 520; i++) { c.globalAlpha = sky() * .4; const s = .6 + sky() * 1.6; c.fillRect(sky() * W, sky() * H, s, s); }
    const r = L.rand((Math.imul(L.key, 2654435761) ^ seed) >>> 0);
    const k = 2 + Math.floor(r() * 3), m = 2 + Math.floor(r() * 3), R = 225 + r() * 50, A = 58 + r() * 48, B = 66 + r() * 44,
      Z1 = 95 + r() * 55, Z2 = 50 + r() * 50, tilt = -.62 + r() * 1.24, ph = r() * 6.283, every = 7 + Math.floor(r() * 7), sx = 1.08 + r() * .14;
    const a = ph + p * 6.283, co = Math.cos, si = Math.sin;
    c.save(); c.translate(W / 2, H / 2); c.rotate(tilt); c.scale(.86, .86);
    for (let j = 0; j < 90; j++) {
      const v = j / 90 * 6.283; c.fillStyle = j % every === 0 ? fg : ink;
      for (let i = 0; i < 480; i++) {
        const t = i / 480 * 6.283, rr = R + A * co(v + m * t) + B * si(k * t + a);
        const x = rr * co(t), y = rr * si(t), z = Z1 * si(t * k + a + .9) + Z2 * si(v + m * t);
        const yy = y * .66 - z * .75, depth = Math.max(-.9, Math.min(.9, (y * .75 + z * .66) / 480));
        c.globalAlpha = .2 + .75 * (depth + .9) / 1.8;
        const s = 1.2 + (depth + .9) * 1.3;
        c.fillRect(x * sx, yy, s, s);
      }
    }
    c.restore();
    /* the four crosses of a scope's corners */
    c.globalAlpha = .55; c.strokeStyle = ink; c.lineWidth = 2;
    for (const [x, y] of [[24, 24], [W - 24, 24], [24, H - 24], [W - 24, H - 24]]) { c.beginPath(); c.moveTo(x - 10, y); c.lineTo(x + 10, y); c.moveTo(x, y - 10); c.lineTo(x, y + 10); c.stroke(); }
    c.globalAlpha = 1;
  }

  /* which song leads: the one in the player, else the first of the release picked for you (or of this release page) */
  function upNext() {
    const now = L.now();
    if (now.title) return { title: now.title, release: now.release.replace(/^.* – /, ''), seed: now.n, p: now.p, on: true };
    const box = $('.feat') || $('[data-part~="release"]'), row = box && $('.tracks .row .tt b', box);
    const rel = box && ($('.feat h2') || $('[data-part~="side"] h1'));
    const title = row?.textContent.trim() || rel?.textContent.trim() || '', release = rel?.textContent.trim() || '';
    return { title, release, seed: L.hash(title + '\n' + release), p: 0, on: false };
  }

  let drawn = '', last = 0, timer = 0;
  function paint(force) {
    const cv = $('[data-look-own="signal-figure"] canvas'); if (!cv) return;
    const u = upNext(), steps = L.reduced.matches ? 48 : 720, key = [u.seed, Math.round(u.p * steps), L.css('acc'), L.css('fg'), L.key].join(':');
    if (key === drawn && !force) return;
    const wait = 110 - (performance.now() - last);   // a few drawings a second at most
    if (wait > 0 && !force) { if (!timer) timer = setTimeout(() => { timer = 0; paint(); }, wait); return; }
    drawn = key; last = performance.now(); figure(cv, u.seed, u.p);
  }

  /* the figure breathes with the sound (now.level, from base.js): its picture is not drawn again, only scaled, which
     the browser does without repainting. Still when paused, without a waveform and with calm motion */
  let breath = '';
  function breathe(now) {
    /* never larger than drawn (nothing may reach past the screen's edge): quiet, it settles to 95 %; loud, it fills out */
    const s = L.reduced.matches || !now.playing ? 1 : .95 + .05 * Math.min(1, .65 * now.level + .35 * now.level_slow), v = s === 1 ? '' : `scale(${s.toFixed(4)})`;
    if (v === breath) return; breath = v;
    for (const cv of document.querySelectorAll('[data-look-own="signal-figure"] canvas')) cv.style.transform = v;
  }

  /* ------------------------------------------------------------ the listen block on the home page */
  function listen() {
    const el = $('[data-look-own="signal-listen"]'); if (!el) return;
    const u = upNext(), now = L.now(), go = $('.sg-go', el);
    el.hidden = !u.title;
    $('.sg-air', el).textContent = !u.on ? 'Up next' : now.playing ? 'On air' : 'Paused';
    $('strong', el).textContent = u.title; $('small', el).textContent = u.release;
    const playing = u.on && now.playing;
    if (go.dataset.state !== String(playing)) { go.dataset.state = String(playing); go.innerHTML = playing ? PAUSE : PLAY; }
    go.setAttribute('aria-label', (playing ? 'Pause ' : 'Play ') + u.title);
  }
  function start() {
    if (L.now().title) return L.toggle();
    ($('.feat .btn.solid') || $('.shuf-all'))?.click();
  }

  /* ------------------------------------------------------------ the time dial */
  const C = 2 * Math.PI * 32;
  function dial() {
    const d = L.el('div.sg-dial', { role: 'slider', tabindex: '0', 'aria-label': 'Position in the track', 'aria-valuemin': '0', 'aria-valuemax': '0', 'aria-valuenow': '0',
      html: `<svg class="lk-art" viewBox="0 0 76 76" aria-hidden="true"><g transform="rotate(-90 38 38)">
        <circle class="sg-track" cx="38" cy="38" r="32" pathLength="240"/>
        <circle class="sg-done" cx="38" cy="38" r="32" stroke-dasharray="${C.toFixed(2)}" stroke-dashoffset="${C.toFixed(2)}"/></g>
        <circle class="sg-knob" cx="38" cy="6" r="4.5"/></svg><span class="sg-t" aria-hidden="true"><span class="sg-cur">0:00</span><span class="sg-dur">0:00</span></span>` });
    let held = false, lastP = 0;
    const at = e => {
      const b = d.getBoundingClientRect(), x = e.clientX - b.left - b.width / 2, y = e.clientY - b.top - b.height / 2;
      let p = (Math.atan2(x, -y) / (2 * Math.PI) + 1) % 1;
      if (lastP > .8 && p < .2) p = .999; else if (lastP < .2 && p > .8) p = 0;   // dragging over the top stops at the end or the start
      return lastP = p;
    };
    d.addEventListener('pointerdown', e => { if (!L.now().dur) return; held = true; lastP = L.now().p; d.setPointerCapture(e.pointerId); L.seek(at(e)); e.preventDefault(); d.focus({ preventScroll: true }); });
    d.addEventListener('pointermove', e => { if (held) L.seek(at(e)); });
    for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) d.addEventListener(ev, () => { held = false; });
    d.addEventListener('keydown', e => {
      const { t, dur } = L.now(); if (!dur) return;
      const to = { ArrowRight: t + 5, ArrowUp: t + 5, ArrowLeft: t - 5, ArrowDown: t - 5, PageUp: t + dur / 10, PageDown: t - dur / 10, Home: 0, End: dur - .5 }[e.key];
      if (to == null) return;
      e.preventDefault(); e.stopPropagation();   // the player's own arrows (ten seconds) stay away from the dial
      L.seek(Math.max(0, Math.min(dur - .5, to)) / dur);
    });
    return d;
  }
  function dialTick(now) {
    const d = $('[data-look-own="signal-dial"]'); if (!d) return;
    d.style.setProperty('--p', now.p);
    $('.sg-done', d).setAttribute('stroke-dashoffset', (C * (1 - now.p)).toFixed(2));
    const k = $('.sg-knob', d), ang = now.p * 2 * Math.PI;
    k.setAttribute('cx', (38 + 32 * Math.sin(ang)).toFixed(2)); k.setAttribute('cy', (38 - 32 * Math.cos(ang)).toFixed(2));
    $('.sg-cur', d).textContent = fmt(now.t); $('.sg-dur', d).textContent = fmt(now.dur);
    d.setAttribute('aria-valuemax', Math.round(now.dur)); d.setAttribute('aria-valuenow', Math.round(now.t));
    d.setAttribute('aria-valuetext', now.dur ? `${fmt(now.t)} of ${fmt(now.dur)}` : 'Nothing playing');
    d.toggleAttribute('aria-disabled', !now.dur);
  }
  /* the dial sits after the wave from 1100 px, inside the bar's own grid on smaller screens */
  function placeDial() {
    const pl = $('#player'), main = $('#player .pl-main'); if (!pl || !main) return;
    const d = $('[data-look-own="signal-dial"]') || dial(), wide = innerWidth >= 1100;
    L.own('signal-dial', d, wide ? pl : main, 'append');
    if (wide ? d.parentNode !== pl : d.parentNode !== main) (wide ? pl : main).append(d);
    dialTick(L.now());
  }
  /* the bar's height changes with the dial: the page keeps its last words above it (style.css reads --player) */
  const pl = $('#player');
  if (pl && 'ResizeObserver' in window) new ResizeObserver(() => { if (!pl.hidden && pl.offsetHeight) document.documentElement.style.setProperty('--player', pl.offsetHeight + 'px'); }).observe(pl);

  /* ------------------------------------------------------------ channels: the one on air */
  function onAir(now) {
    const rel = now.release.replace(/^.* – /, '');
    for (const c of document.querySelectorAll(':is([data-part~="releases"], [data-part~="playlists"], [data-part~="shared"]) .card'))
      c.toggleAttribute('data-sg-on', !!rel && $('h3', c)?.textContent.trim() === rel);
  }

  L.use({
    view(where) {
      placeDial();
      const app = document.getElementById('app'); if (!app || where === 'admin') return;
      const fig = () => L.el('div.sg-fig', { 'aria-hidden': 'true' }, L.el('canvas'));
      if (where === 'home') {
        const left = $('[data-part~="hero"] .hero-l');
        if (left) {
          const h1 = $('h1', left);
          const box = L.own('signal-listen', L.el('div.sg-listen', {},
            L.el('button.sg-go', { type: 'button', onclick: start, html: PLAY, 'data-state': 'false', 'aria-label': 'Play' }),
            L.el('div.sg-now', {}, L.el('span.sg-air', {}, 'Up next'), L.el('strong'), L.el('small'))));
          if (h1) h1.after(box); else left.append(box);
          L.own('signal-figure', fig(), left, 'append');
        }
      } else if (where === 'release') {
        const side = $('[data-part~="side"]'), head = side && $('.head', side);
        if (head) { const f = L.own('signal-figure', fig()); head.after(f); }
      }
      drawn = ''; paint(true); listen(); onAir(L.now());
    },
    tick(now) { paint(); breathe(now); listen(); dialTick(now); onAir(now); },
    theme() { drawn = ''; paint(true); },
  });
})();
