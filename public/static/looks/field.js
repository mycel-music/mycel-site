/* Field (static/look.js, DESIGNS.field): the artist's own stretch of land at the head of the page, like a small print at
   the head of a letter. It grows from the artist's key, so no two sites have the same; its ink and paper are the page's
   own colours. While a song plays the sun crosses the sky with it, its reflection on the lake; dark turns day into night:
   the sun goes down, the birds go, the moon and a few stars come out. Drawn once per size and colour; a seek only moves
   the sun. With calm motion the change of day is a cut, not a sunset. */
(() => {
  const L = window.mycelLook;
  let print = null, printKey = '', night = L.dark() ? 1 : 0, fade = 0, birds = [];

  /* the ridges, firs, lake and reflection: everything but the sky, in two colours of the page */
  function land(w, h, key, bg, fg) {
    const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true }); c.canvas.width = w; c.canvas.height = h;
    const rand = L.rand(key), shade = t => mixHex(bg, fg, t), r0 = L.rand(key ^ 0x9e3779b9);
    const k = { a: r0() * 6.28, b: r0() * 6.28, f: 8 + r0() * 5, g: 20 + r0() * 12, dense: .14 + r0() * .16, shore: .72 + r0() * .09, edge: 1.2 + r0() * .8, tall: .7 + r0() * .6, ridges: 4 + Math.floor(r0() * 2) };
    const shore = h * k.shore, line = (a, b, x, y, wd, col) => { c.strokeStyle = col; c.lineWidth = wd; c.beginPath(); c.moveTo(a, b); c.lineTo(x, y); c.stroke(); };
    const fir = (x, y, l, col) => { line(x, y, x, y - l, Math.max(1, l * .014), col);
      for (let b = 0; b < l * .72; b++) { const f = rand() * .88 + .05, dx = l * f * (.05 + rand() * .16) * (rand() > .5 ? 1 : -1); line(x, y - l + l * f, x + dx, y - l + l * f + l * .09 * rand(), .5 + l * .012, col); } };
    for (let j = 0; j < k.ridges; j++) {
      const col = shade([.13, .23, .36, .54, .87][j]);
      c.save(); c.beginPath(); c.rect(0, 0, w, shore); c.clip(); c.fillStyle = col;
      for (let x = 0; x < w; x++) {
        const u = x / w, edge = Math.abs(2 * u - 1), y = h * (.57 + j * .085 - edge ** k.edge * (.28 + j * .036) + .064 * Math.sin(u * k.f + j * 3 + k.a) + .025 * Math.cos(u * k.g + j + k.b) + .008 * Math.sin(u * 74 + j) + rand() * .009);
        c.fillRect(x, y, 1, shore - y);
        if (j > 0 && rand() < k.dense) fir(x, y + 3, h * (.018 + rand() * .032) * j * k.tall, col);
      }
      c.restore();
    }
    for (let j = 0; j < 2; j++) for (let i = 0; i < Math.round(w / 40); i++) {   // the near firs at both edges
      const u = rand() * .25, y = shore - h * (.11 - u * .4), l = h * (.05 + rand() * .44) * (1 - u * 3.4) * k.tall, x = (j ? 1 - u : u) * w;
      fir(x, y, l, fg); c.fillStyle = fg; c.fillRect(x, y - 6, 1, shore - y + 6);
    }
    for (let y = 0; y < h - shore; y++) {   // the reflection, broken by ripples
      c.globalAlpha = Math.max(0, .6 - y / h * 1.65);
      c.drawImage(c.canvas, 0, Math.floor(shore - y * 1.3 - 2), w, 1, Math.sin(y) * 6 + rand() * 10 - 8, shore + y, w, 1);
    }
    c.globalAlpha = 1;
    for (let i = 0; i < w * .8; i++) { const y = rand() * h * .23 + shore, x = rand() * w; line(x, y, x + rand() * w * .055, y, rand() * 3, rand() > .38 ? bg : shade(.35)); }
    grain(c, w, h, rand);
    return { canvas: c.canvas, shore, birds: Array.from({ length: 4 + Math.floor(r0() * 5) }, () => [.2 + r0() * .3, .06 + r0() * .2, .4 + r0() * .8, r0() * 6]),
      stars: Array.from({ length: 40 }, () => [r0(), r0() * .5, r0()]) };
  }
  function grain(c, w, h, rand) {
    const d = c.getImageData(0, 0, w, h), p = d.data;
    for (let i = 0; i < p.length; i += 4) { if (!p[i + 3]) continue; const q = (rand() + rand() - 1) * 26; p[i] += q; p[i + 1] += q; p[i + 2] += q; }
    c.putImageData(d, 0, 0);
  }

  function draw(cv) {
    const box = cv.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1), w = Math.min(3200, Math.round(box.width * dpr)), h = Math.round(box.height * dpr);
    if (!w || !h) return;
    const bg = L.css('bg'), fg = L.css('fg'), sun = L.css('acc'), key = `${w}x${h}:${bg}:${fg}:${L.key}`;
    if (key !== printKey) { printKey = key; print = land(w, h, L.key, bg, fg); }
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    const c = cv.getContext('2d'), now = L.now(), p = now.p, n = fade;   // n: 0 day … 1 night
    c.clearRect(0, 0, w, h);
    /* the sun crosses with the song; at night it has gone down behind the ridges and the moon takes its path */
    const x = w * (.56 + .31 * p), arc = h * (.32 - .12 * Math.sin(p * 4)), y = arc + n * h * .62, r = h * .173;
    if (n > 0) {   // stars come out as the sun goes down
      c.fillStyle = fg; for (const [sx, sy, sa] of print.stars) { c.globalAlpha = n * (.25 + .6 * sa); c.fillRect(sx * w, sy * h, Math.max(1, dpr), Math.max(1, dpr)); }
      c.globalAlpha = 1;
      const mx = w * (.18 + .2 * p), my = h * (.2 + .05 * Math.sin(p * 3)) + (1 - n) * h * .5;   // the moon, a thin crescent of the text's colour
      c.fillStyle = fg; c.beginPath(); c.arc(mx, my, r * .55, 0, 7); c.fill();
      c.fillStyle = bg; c.beginPath(); c.arc(mx + r * .22, my - r * .1, r * .5, 0, 7); c.fill();
    }
    c.save(); c.beginPath(); c.rect(0, 0, w, print.shore); c.clip();   // going down, it sets behind the ridges, never into the lake
    c.fillStyle = sun; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); c.restore();
    c.drawImage(print.canvas, 0, 0);
    if (n < 1) {   // the sun's reflection on the lake, and the birds of the day
      c.globalAlpha = 1 - n;
      for (let i = 0; i < 10; i++) { const dx = h * (.072 + .04 * Math.sin(i * 53)) * (1 - i * .075), a = x + Math.sin(i * 17) * h * .035, yy = print.shore + h * (.01 + i * .017);
        c.strokeStyle = sun; c.lineWidth = 1.6 * dpr; c.beginPath(); c.moveTo(a - dx, yy); c.lineTo(a + dx, yy); c.stroke(); }
      c.strokeStyle = fg; c.lineWidth = Math.max(1, h * .005);
      const fly = L.reduced.matches ? 0 : performance.now() / 1000;
      for (const [bx, by, bs, ph] of print.birds) {
        const s = h * .012 * (1 + bs), X = w * ((bx + fly * .004 * bs + n * .4) % 1.1), Y = h * by - n * h * .3 + Math.sin(fly * .7 + ph) * h * .01, flap = Math.sin(fly * 4 + ph) * .3;
        c.beginPath(); c.moveTo(X - s, Y - s * (.45 + flap)); c.quadraticCurveTo(X - s * .3, Y - s * .3, X, Y + s * .3); c.quadraticCurveTo(X + s * .4, Y - s * .3, X + s * 1.2, Y - s * (.2 + flap)); c.stroke();
      }
      c.globalAlpha = 1;
    }
  }

  const canvas = () => document.querySelector('[data-look-own="field-land"] canvas');
  let raf = 0;
  function paint() { const cv = canvas(); if (cv) draw(cv); }
  /* the birds fly while the page is in view and the day is on; calm motion keeps them still */
  function idle() { raf = 0; if (document.hidden || L.reduced.matches || fade >= 1 || !canvas()) return; paint(); raf = setTimeout(() => requestAnimationFrame(idle), 80); }
  function turn() {   // day to night or back
    const to = L.dark() ? 1 : 0;
    if (L.reduced.matches) { fade = to; return paint(); }
    const from = fade, t0 = performance.now();
    const step = () => { const k = Math.min(1, (performance.now() - t0) / 1600); fade = from + (to - from) * (1 - (1 - k) ** 3); paint(); if (k < 1) requestAnimationFrame(step); else if (!raf) idle(); };
    requestAnimationFrame(step);
  }

  L.use({
    view(where) {
      const app = document.getElementById('app'); if (!app || where === 'admin') return;
      const hero = app.querySelector('[data-part~="hero"]'), small = where !== 'home';
      const box = L.own('field-land', L.el('div.fl-land' + (small ? '.fl-small' : ''), { 'aria-hidden': 'true' }, L.el('canvas')));
      box.className = 'fl-land' + (small ? ' fl-small' : '');
      const left = hero?.querySelector('.hero-l');   // with the card about /why beside it, the land goes between the two
      if (left) left.after(box); else if (hero) hero.after(box); else app.prepend(box);
      printKey = ''; fade = night = L.dark() ? 1 : 0; paint(); if (!raf) idle();
    },
    tick() { paint(); },
    theme() { printKey = ''; if ((L.dark() ? 1 : 0) !== night) { night = L.dark() ? 1 : 0; turn(); } else paint(); },
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && !raf) idle(); });

  function mixHex(a, b, t) { const p = s => { s = s.replace('#', ''); if (s.length === 3) s = [...s].map(x => x + x).join(''); return [0, 2, 4].map(i => parseInt(s.slice(i, i + 2), 16)); };
    try { const x = p(a), y = p(b); return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join(''); } catch { return b; } }
})();
