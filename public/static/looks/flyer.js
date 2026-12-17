/* Flyer (static/look.js, DESIGNS.flyer; flyer.css arranges the page). A gig bill carried home in a pocket: the artist's
   name in huge compressed letters, a cut-out moth engraved beside it, and scissors on the seek line that cut along it as
   the song plays. Everything is drawn in the page's own colours: the moth's ink is the text colour, its paper the
   background, its eyes the accent; light and dark redraw it. The scissors follow the playing position over the waveform
   (#wave), which stays and still takes the taps and drags: the scissors never take a tap. */
(() => {
  const L = window.mycelLook, NS = 'http://www.w3.org/2000/svg', $ = s => document.querySelector(s);
  const F = 200;   // the bill's letters are set at this size and the drawing is scaled to the column

  /* the name, in lines of a few letters each, so it stands like a bill's headline and not like a sentence */
  function lines(name) {
    const words = name.toLocaleUpperCase().split(/\s+/).filter(Boolean), out = [];
    const room = Math.max(7, ...words.map(w => w.length));
    for (const w of words) { const last = out[out.length - 1]; if (last && last.length + 1 + w.length <= room) out[out.length - 1] = last + ' ' + w; else out.push(w); }
    while (out.length > 4) { let k = 0; for (let i = 1; i < out.length - 1; i++) if (out[i].length + out[i + 1].length < out[k].length + out[k + 1].length) k = i; out.splice(k, 2, out[k] + ' ' + out[k + 1]); }
    return out;
  }
  function nameBill(name) {
    const svg = document.createElementNS(NS, 'svg'), g = document.createElementNS(NS, 'g');
    svg.setAttribute('class', 'fy-name'); svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('focusable', 'false'); svg.setAttribute('preserveAspectRatio', 'xMinYMid meet');
    lines(name).forEach((s, i) => { const t = document.createElementNS(NS, 'text'); t.textContent = s; t.setAttribute('x', '0'); t.setAttribute('y', String(Math.round((i * .86 + .8) * F))); g.append(t); });
    svg.append(g); return svg;
  }
  /* squeeze the letters to a compressed cut whatever system font is there (Impact is already narrow and stays as it is),
     then size the drawing to its lines, a little askew as if pasted by hand */
  function fit(svg) {
    const ts = [...svg.querySelectorAll('text')], nat = ts.map(t => t.getComputedTextLength());
    if (!nat.length || !nat[0]) return false;
    const chars = ts.reduce((n, t) => n + t.textContent.replace(/\s/g, '').length, 0), em = nat.reduce((a, b) => a + b, 0) / Math.max(1, chars) / F;
    const s = Math.min(1, .5 / em);
    ts.forEach((t, i) => { t.setAttribute('textLength', String(nat[i] * s)); t.setAttribute('lengthAdjust', 'spacingAndGlyphs'); });
    const W = Math.max(...nat) * s, H = ((ts.length - 1) * .86 + .8) * F, tilt = W * .028;
    svg.firstChild.setAttribute('transform', `rotate(-3 ${W / 2} ${H / 2})`);
    svg.setAttribute('viewBox', `${-F * .03} ${-tilt - F * .04} ${W + F * .06} ${H + tilt * 2 + F * .08}`);
    return true;
  }

  /* the moth: an engraving cut out of paper, from the approved draft. Same seed every time, so it is the same moth */
  function moth(cv) {
    const c = cv.getContext('2d', { willReadFrequently: true }), rand = L.rand(4563), ink = L.css('fg'), paper = L.css('bg'), eye = L.css('acc');
    if (!ink || !paper) return;
    cv.width = 1200; cv.height = 800; c.clearRect(0, 0, 1200, 800); c.save(); c.translate(600, 280);
    const dot = (x, y, r, f) => { c.fillStyle = f; c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill(); };
    const line = (a, b, x, y, w, col) => { c.strokeStyle = col; c.lineWidth = w; c.beginPath(); c.moveTo(a, b); c.lineTo(x, y); c.stroke(); };
    for (let k = 0; k < 2; k++) {
      c.save(); if (k) c.scale(-1, 1);
      for (let j = 0; j < 2; j++) {
        c.save();
        if (!j) { c.translate(0, 16); c.rotate(.92); c.scale(.75, .79); }
        const wing = new Path2D('M0 5 Q158 -191 573 -244 Q588 -182 538 -33 Q515 44 456 107 Q395 141 358 114 Q304 165 260 139 Q187 194 147 156 Q77 208 0 94Z');
        c.fillStyle = ink; c.fill(wing); c.clip(wing);
        for (let i = 0; i < 5800; i++) {
          const a = rand() * 1.23 - .67, r = rand() * 630, x = r * Math.cos(a), y = r * Math.sin(a) + 50;
          const d = r + Math.sin(11 * a) * 17 + Math.sin(a * 53) * 5 + 75 * Math.sin(a * 2);
          const bright = (Math.sin(d * .045) + Math.sin(a * 39) * .65 + rand()) > .9;
          if (!bright && rand() < .78) continue;
          c.globalAlpha = rand() * .65 + .24;
          line(x, y, x + 12 + rand() * 55, y + Math.sin(a) * 26, rand() * 3, paper);
        }
        c.globalAlpha = 1;
        for (let i = 0; i < 11; i++) { const a = i * .125 - .65; c.beginPath(); c.moveTo(20, 46); c.quadraticCurveTo(250, a * 320 + 35, 620, a * 570); c.lineWidth = 7; c.strokeStyle = ink; c.stroke(); }
        c.lineWidth = 30; c.strokeStyle = ink; c.stroke(wing); c.lineWidth = 8; c.strokeStyle = paper; c.stroke(wing);
        for (let i = 0; i < 7; i++) { const x = i * 56 + 149, y = 122 - i * 6 - Math.max(0, i - 4) ** 2 * 18; dot(x, y, 16, ink); dot(x, y, 9, paper); }
        c.translate(306, -37); c.rotate(-.43); c.scale(1, .75);
        [100, 79, 71, 55, 43, 32].forEach((r, i) => dot(0, 0, r, [ink, paper, ink, paper, ink, eye][i]));
        dot(9, -14, 18, paper); c.restore();
      }
      for (let i = 0; i < 135; i++) {   // the body
        const y = -71 + i * 3, x = Math.sin(i / 135 * Math.PI) ** .45 * (i < 51 ? 52 : 36);
        line(-x, y, x, y, 6, ink);
        for (let j = 0; j < 10; j++) { const a = rand() * x; line(a, y, a + rand() * 17, y + rand() * 31, 2, rand() < .23 ? paper : ink); }
      }
      for (let i = 0; i < 150; i++) { const x = 160 * (i / 150) ** 1.4, y = -55 - i * 1.25; dot(x, y, 3, ink); line(x, y, x + Math.sin(i / 48) * 28, y + 4, 2, ink); }   // a feeler
      c.restore();
    }
    c.restore();
    const img = c.getImageData(0, 0, 1200, 800), d = img.data;   // worn print: a few specks of ink gone
    for (let i = 3; i < d.length; i += 4) if (rand() > .935) d[i] = 0;
    c.putImageData(img, 0, 0);
  }
  const paintMoth = () => document.querySelectorAll('[data-look-own="flyer-bill"] canvas').forEach(moth);

  /* the scissors on the seek line: they sit where the song is, the dashed line ahead of them is what is still to cut */
  const SCISSORS = '<svg class="fy-sc" viewBox="0 0 24 24" aria-hidden="true" focusable="false">'
    + '<g fill="none" stroke-linecap="round"><g class="fy-sc-o"><circle cx="6.5" cy="7" r="2.6"/><circle cx="6.5" cy="17" r="2.6"/><path d="M8.6 8.6L20 17M8.6 15.4L20 7"/></g>'
    + '<g class="fy-sc-i"><circle cx="6.5" cy="7" r="2.6"/><circle cx="6.5" cy="17" r="2.6"/><path d="M8.6 8.6L20 17M8.6 15.4L20 7"/></g></g></svg>';
  function cut() {
    const pl = $('#player'), wave = $('#wave'); if (!pl || !wave) return;
    let box = pl.querySelector(':scope > [data-look-own="flyer-cut"]');
    if (!box) box = L.own('flyer-cut', L.el('div.fy-cut', { 'aria-hidden': 'true', html: '<i class="fy-line"></i>' + SCISSORS }), pl, 'append');
    const s = box.style, w = wave.offsetWidth;
    s.left = wave.offsetLeft + 'px'; s.top = wave.offsetTop + 'px'; s.width = w + 'px'; s.height = wave.offsetHeight + 'px';
    s.setProperty('--x', Math.round(L.now().p * w) + 'px');
  }

  L.use({
    view(where) {
      cut();
      if (where !== 'home') return;
      const hero = document.querySelector('[data-part~="hero"] .hero-l'), app = document.getElementById('app'); if (!app) return;
      const name = ($('#top .brand b')?.textContent || document.title || '').trim(); if (!name) return;
      const old = document.querySelector('[data-look-own="flyer-bill"]');
      if (old && old.dataset.name === name && old.isConnected && (hero ? old.parentNode === hero : true)) return;
      const svg = nameBill(name), bill = L.el('div.fy-bill', { 'aria-hidden': 'true', 'data-name': name }, svg, L.el('div.fy-moth', {}, L.el('canvas')));
      L.own('flyer-bill', bill);
      if (hero) { const crumb = hero.querySelector('.crumb'); crumb ? crumb.after(bill) : hero.prepend(bill); } else app.prepend(bill);
      if (!fit(svg)) requestAnimationFrame(() => fit(svg));
      paintMoth();
    },
    tick() { cut(); },
    theme() { paintMoth(); },
  });
})();
