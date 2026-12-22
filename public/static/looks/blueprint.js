/* Blueprint (static/look.js, DESIGNS.blueprint; blueprint.css arranges the page). The page is a drawing sheet: solid paper
   (cyanotype, or drafting film in the light version), a border with grid references, and one sound machine of the artist's
   own, drawn in elevation (Plan and Section on two tabs). The key deals one of six types and builds an individual of it,
   the same on every visit; a seventh, the Subsonic projector, is only ever picked (Admin → Look, look_machine). The tracks
   of the release that leads are the machine's parts list: balloons point from parts to rows, the playing one is the only
   accent; the drawing is inked as far as the song has come, and one dimension follows the position. Calm motion: the
   finished drawing, the state only.
   Line weights are three, used strictly: outline (o), detail (d), fine and dimension (f, c). On a figure under 500 px the
   fine lines are left out (blueprint.css), so ribs never merge into a grey. Plan and Section are worked out from the parts
   the elevation drew (shape, place, depth), so every machine has all three views in the same hand. */
(() => {
  const L = window.mycelLook, $ = (s, el = document) => el.querySelector(s), $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const TYPES = ['horn', 'loop', 'fork', 'bellows', 'valve', 'pin'];
  const NAMES = { horn: 'Horn resonator', loop: 'Loop transport', fork: 'Fork array', bellows: 'Bellows organ', valve: 'Valve bridge', pin: 'Pin sequencer', subsonic: 'Subsonic projector' };
  const PARTS = { horn: ['Inlet', 'Fin stack', 'Rotor', 'Coupling', 'Bell'], loop: ['Feed reel', 'Tensioner', 'Head block', 'Capstan', 'Take-up reel'],
    fork: ['Bass fork', 'Tenor fork', 'Centre fork', 'Alto fork', 'Treble fork'], bellows: ['Wind chest', 'Bellows', 'Air gate', 'Reed bank', 'Flue bank'],
    valve: ['Input coil', 'Driver', 'Power valve', 'Rectifier', 'Output coil'], pin: ['Flywheel', 'Governor', 'Pin drum', 'Escapement', 'Crank'],
    subsonic: ['Charger', 'Bass drum', 'Return bow', 'Trunnion', 'Projector bell'] };
  const fmt = s => { s = Math.max(0, Math.floor(s || 0)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  const n = v => Math.round(v * 10) / 10;
  const W = 1000, H = 540, BASE = 400, PY = 270;   // the sheet's units: the base plate's top, the plan's centre line

  /* which machine: picked in the admin (--bp-machine), tried in a preview (?bpm=), else dealt by the key */
  function kind() {
    const q = new URLSearchParams(location.search).get('bpm'), set = L.css('bp-machine');
    const k = NAMES[q] ? q : NAMES[set] ? set : TYPES[(L.key + 3) % 6];
    return k;
  }
  const variant = () => Math.floor(L.key / 23) % 3;   // the main form
  const fitting = () => (variant() + (Math.floor(L.key / 10) % 3 === 0 ? 1 : 0)) % 3;   // the fittings, a second choice

  /* ------------------------------------------------------------ drawing: strings of SVG and the parts, for plan and section */
  let S = '', parts = [], anchors = [];
  const ln = (x1, y1, x2, y2, c = 'd') => { S += `<path class="${c}" d="M${n(x1)} ${n(y1)}L${n(x2)} ${n(y2)}"/>`; };
  const pa = (d, c = 'd') => { S += `<path class="${c}" d="${d}"/>`; };
  const ci = (x, y, r, c = 'd') => { S += `<circle class="${c}" cx="${n(x)}" cy="${n(y)}" r="${n(r)}"/>`; };
  const re = (x, y, w, h, c = 'd') => { S += `<rect class="${c}" x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}"/>`; };
  const circlePath = (x, y, r) => `M${n(x - r)} ${n(y)}a${n(r)} ${n(r)} 0 1 0 ${n(2 * r)} 0a${n(r)} ${n(r)} 0 1 0 ${n(-2 * r)} 0Z`;
  const poly = pts => 'M' + pts.map(p => n(p[0]) + ' ' + n(p[1])).join('L') + 'Z';
  /* a body along a centre line: points of the line, their half width; gives the outline, and rings across it */
  function along(line, half, rings = 0, ribs = 0) {
    const L2 = [], R2 = [], norm = [];
    for (let i = 0; i < line.length; i++) {
      const a = line[Math.max(0, i - 1)], b = line[Math.min(line.length - 1, i + 1)], dx = b[0] - a[0], dy = b[1] - a[1], m = Math.hypot(dx, dy) || 1;
      const nx = -dy / m, ny = dx / m, h = half(i / (line.length - 1)); norm.push([nx, ny, h]);
      L2.push([line[i][0] + nx * h, line[i][1] + ny * h]); R2.push([line[i][0] - nx * h, line[i][1] - ny * h]);
    }
    const d = poly([...L2, ...R2.reverse()]); R2.reverse();
    for (let k = 1; k < rings; k++) { const i = Math.round(k / rings * (line.length - 1)); ln(L2[i][0], L2[i][1], R2[i][0], R2[i][1], k % 2 ? 'f' : 'd'); }
    for (let k = 1; k < ribs; k++) { const f = k / ribs * 2 - 1; pa('M' + line.map((p, i) => n(p[0] + norm[i][0] * norm[i][2] * f) + ' ' + n(p[1] + norm[i][1] * norm[i][2] * f)).join('L'), 'f'); }
    return d;
  }
  /* a part: its outline in the elevation (o), and what plan and section need. k: rect (a box), round (a wheel or a drum facing
     us), up (a body standing up: a valve, a pipe, a post), path (any outline). st: the station it belongs to (0–4) */
  function part(o) {
    const d = o.d || (o.k === 'round' ? circlePath(o.x + o.w / 2, o.y + o.h / 2, o.w / 2) : `M${n(o.x)} ${n(o.y)}h${n(o.w)}v${n(o.h)}h${n(-o.w)}Z`);
    pa(d, 'o'); parts.push({ dp: Math.min(o.w, o.h, 120), ...o, d });
    if (o.st != null && !anchors[o.st]) anchors[o.st] = [o.ax ?? o.x + o.w / 2, o.ay ?? o.y + o.h / 2];
    return d;
  }
  const screw = (x, y) => { ci(x, y, 4, 'f'); ln(x - 2.6, y + 2.6, x + 2.6, y - 2.6, 'f'); };
  function wheel(x, y, r, spokes = 6, st, holes) {
    part({ k: 'round', x: x - r, y: y - r, w: 2 * r, h: 2 * r, st, dp: Math.max(18, r * .35), hollow: true });
    ci(x, y, r * .86, 'f'); ci(x, y, r * .2, 'd'); ci(x, y, r * .08, 'f');
    if (holes) for (let i = 0; i < spokes; i++) { const a = i / spokes * 6.283 - 1.57; ci(x + Math.cos(a) * r * .54, y + Math.sin(a) * r * .54, r * .17, 'd'); }
    else for (let i = 0; i < spokes; i++) { const a = i / spokes * 6.283 + .3; ln(x + Math.cos(a) * r * .2, y + Math.sin(a) * r * .2, x + Math.cos(a) * r * .86, y + Math.sin(a) * r * .86, 'd'); }
  }
  function plate(x0, x1, y = BASE) {
    part({ k: 'rect', x: x0, y, w: x1 - x0, h: 12, dp: 230, solid: true });
    for (const x of [x0 + 14, x1 - 34]) re(x, y + 12, 20, 7, 'd');
    for (let x = x0 + 24; x < x1 - 10; x += 60) screw(x, y + 6);
  }
  const ribs = (x, y, w, h, gap, vertical = true) => { for (let k = 1, t = gap; t < (vertical ? w : h) - 2; t += gap, k++) vertical ? ln(x + t, y + 2, x + t, y + h - 2, k % 3 ? 'f' : 'd') : ln(x + 2, y + t, x + w - 2, y + t, k % 3 ? 'f' : 'd'); };
  const flare = (x, cy, len, h0, h1, rise = 0, flip = 1) => {   // a horn: from h0 at x to h1 wide, straight or bending up by `rise`
    const pts = []; for (let i = 0; i <= 24; i++) { const t = i / 24; pts.push([x + flip * len * t, cy - rise * t ** 2.2]); }
    return along(pts, t => h0 / 2 + (h1 / 2 - h0 / 2) * t ** 2.6, 7, 5);
  };

  /* ------------------------------------------------------------ the machines, in elevation */
  const B = {
    horn(v, f, r) {
      plate(90, 520);
      part({ k: 'rect', x: 70, y: 285, w: 48, h: 64, st: 0 }); ribs(70, 285, 48, 64, 6);
      part({ k: 'rect', x: 118, y: 245, w: 176, h: 140, st: 1, solid: true }); ribs(118, 245, 176, 140, 8);
      for (const x of [140, 250]) pa(`M${x} 385l-8 15h44l-8-15`, 'd');
      part({ k: 'rect', x: 300, y: 232, w: 132, h: 166, st: 2 });
      re(300, 232, 12, 166); re(420, 232, 12, 166);
      if (f === 2) wheel(366, 315, 52, 7, undefined, false);
      else for (let y = 252; y < 386; y += 16) for (let x = 324; x < 412; x += 16) ci(x, y, 2.2, 'f');
      part({ k: 'rect', x: 436, y: 287, w: 66, h: 58, st: 3 }); ribs(436, 287, 66, 58, 7);
      const L0 = 340 + r() * 50;
      if (v === 1) { for (const cy of [252, 382]) part({ k: 'path', d: flare(502, cy, L0, 34, 150 + r() * 20), x: 502, y: cy - 85, w: L0, h: 170, st: 4, hollow: true, ax: 502 + L0 * .8, ay: cy }); }
      else part({ k: 'path', d: flare(502, 316, L0, 40, 290 + r() * 30, v === 2 ? 150 : 0), x: 502, y: 160, w: L0, h: 310, st: 4, hollow: true, ax: 502 + L0 * .85, ay: v === 2 ? 200 : 316 });
      if (f === 0) for (const k of [0, 1]) pa(`M${92 + k * 12} 285V${210 - k * 12}Q${100 + k * 12} ${190 - k * 12} ${140} ${190 - k * 12}H${330 - k * 10}Q${366} ${190 - k * 12} ${366} ${222}V232`, k ? 'f' : 'd');
      if (f === 1) for (const x of [160, 236]) { part({ k: 'up', x, y: 150, w: 22, h: 95 }); re(x - 6, 142, 34, 10); ribs(x, 150, 22, 95, 12, false); }
    },
    loop(v, f, r) {
      plate(80, 930);
      const reel = (x, y, R, st) => { wheel(x, y, R, 5 + (st % 2), st, st === 0 ? v !== 2 : v === 2 ? true : r() > .4); re(x - 12, y + R, 24, BASE - y - R, 'd'); };
      if (v === 1) { reel(185, 205, 62, 0); reel(185, 335, 62); } else reel(200, 270, 112, 0);
      if (v === 2) { reel(815, 205, 62, 4); reel(815, 335, 62); } else reel(800, 270, 112, 4);
      wheel(338, 330, 22, 4, 1, true); ln(338, 352, 338, BASE);
      part({ k: 'rect', x: 430, y: 300, w: 140, h: 98, st: 2, solid: true }); re(474, 286, 52, 14); ln(500, 286, 500, 300, 'f'); ribs(430, 330, 140, 68, 12, false);
      if (f === 1) { ln(500, 286, 500, 214); wheel(500, 190, 26, 4, undefined, true); }
      if (f === 2) { wheel(452, 282, 15, 3, undefined, true); wheel(548, 282, 15, 3, undefined, true); }
      wheel(650, 350, 22, 3, 3, true); ci(682, 350, 13, 'd');
      const top = f === 1 ? 166 : 268;
      pa(`M${v === 1 ? 185 : 200} ${v === 1 ? 143 : 158}L338 308L${f === 1 ? 476 : 474} ${top}L${f === 1 ? 524 : 526} ${top}L650 328L${v === 2 ? 815 : 800} ${v === 2 ? 143 : 158}`, 'd');
    },
    fork(v, f, r) {
      plate(80, 930);
      for (let i = 0; i < 5; i++) {
        const t = i / 4, hgt = v === 0 ? 270 - t * 140 : v === 1 ? 140 + Math.sin(t * Math.PI) * 130 : 130 + t * 140, w = 46 + (v === 1 ? 10 : 18 - t * 16), x = 130 + i * 175 + (r() - .5) * 10;
        const y0 = BASE - 60 - hgt, th = 11, R = w / 2;
        const d = `M${n(x - R)} ${n(y0)}V${n(y0 + hgt - R)}A${n(R)} ${n(R)} 0 0 0 ${n(x + R)} ${n(y0 + hgt - R)}V${n(y0)}h${-th}V${n(y0 + hgt - R)}A${n(R - th)} ${n(R - th)} 0 0 1 ${n(x - R + th)} ${n(y0 + hgt - R)}V${n(y0)}Z`;
        part({ k: 'fork', d, x: x - R, y: y0, w: 2 * R, h: hgt, st: i, th, ay: y0 + hgt * .55 });
        part({ k: 'up', x: x - 6, y: y0 + hgt, w: 12, h: 38, solid: true }); re(x - 26, BASE - 22, 52, 22, 'd'); screw(x - 16, BASE - 11); screw(x + 16, BASE - 11);
        const fy = y0 + 18 + r() * 20;
        if (f === 0) { re(x - R - 4, fy, th + 8, 18); re(x + R - th - 4, fy, th + 8, 18); }
        if (f === 1) { ci(x - R + th / 2, fy + 8, 9); ci(x + R - th / 2, fy + 8, 9); }
        if (f === 2) for (const dy of [0, 12]) { re(x - R - 3, fy + dy, th + 6, 6, 'f'); re(x + R - th - 3, fy + dy, th + 6, 6, 'f'); }
        if (i % 2 === (v % 2)) { const R2 = R - th - 5; if (R2 > 9) pa(`M${n(x - R2)} ${n(y0 + 30)}V${n(y0 + hgt - R)}A${n(R2)} ${n(R2)} 0 0 0 ${n(x + R2)} ${n(y0 + hgt - R)}V${n(y0 + 30)}`, 'f'); }
      }
    },
    bellows(v, f, r) {
      plate(70, 940);
      part({ k: 'rect', x: 80, y: 250, w: 120, h: 150, st: 0, solid: true }); re(92, 262, 96, 30, 'f');
      if (f === 0) wheel(140, 345, 40, 6);
      if (f === 1) { wheel(118, 350, 22, 5); wheel(162, 350, 22, 5); wheel(140, 312, 16, 4); }
      if (f === 2) for (const x of [96, 134, 172]) { part({ k: 'up', x: x - 7, y: 160, w: 18, h: 90 }); re(x - 10, 152, 24, 8); }
      const yl = v === 0 ? 210 : v === 1 ? 290 : 250, yr = v === 0 ? 290 : v === 1 ? 210 : 250, folds = 12;
      let d = `M210 ${yl}`, d2 = '';
      for (let i = 1; i <= folds; i++) { const x = 210 + i * 200 / folds, y = yl + (yr - yl) * i / folds; d += `L${n(x - 100 / folds)} ${n(y + (i % 2 ? 14 : 0))}L${n(x)} ${n(y)}`; d2 += `M${n(x)} ${n(y)}V${BASE}`; }
      part({ k: 'path', d: d + `L410 ${BASE}H210Z`, x: 210, y: Math.min(yl, yr), w: 200, h: BASE - Math.min(yl, yr), st: 1, hollow: true });
      pa(d2, 'f'); re(206, yl - 8, 10, 8); re(404, yr - 8, 10, 8);
      part({ k: 'rect', x: 418, y: 300, w: 56, h: 100, st: 2 }); ci(446, 340, 14, 'd'); ln(436, 330, 456, 350, 'f');
      const bank = (x0, x1, count, tall, st, wide) => { for (let i = 0; i < count; i++) {
        const t = i / Math.max(1, count - 1), shape = v === 0 ? 1 - t * .6 : v === 1 ? .4 + t * .6 : .7 + Math.sin(t * Math.PI) * .3, hgt = tall * shape, w = wide, x = x0 + (x1 - x0 - w) * t;
        const y = BASE - 10 - hgt;
        part({ k: 'up', d: `M${n(x + w * .3)} ${BASE - 10}L${n(x)} ${n(y + hgt * .72)}V${n(y)}H${n(x + w)}V${n(y + hgt * .72)}L${n(x + w * .7)} ${BASE - 10}Z`, x, y, w, h: hgt, st: i === Math.floor(count / 2) ? st : undefined, hollow: true });
        ln(x + 3, y + hgt * .72 - 8, x + w - 3, y + hgt * .72 - 8, 'f'); re(x + w * .25, y + hgt * .6, w * .5, 8, 'd'); } };
      bank(486, 690, 5 + (L.key % 3), 230, 3, 26); bank(708, 930, 6 + (L.key >> 3) % 4, 190, 4, 18);
    },
    valve(v, f, r) {
      plate(80, 930);
      const coil = (x, st) => {
        if (f === 0) { part({ k: 'rect', x, y: 270, w: 120, h: 130, st, solid: true }); ribs(x, 270, 120, 130, 7, false); re(x - 6, 262, 132, 10); }
        if (f === 1) { wheel(x + 60, 330, 62, 16, st); for (let i = 0; i < 24; i++) { const a = i / 24 * 6.283; ln(x + 60 + Math.cos(a) * 30, 330 + Math.sin(a) * 30, x + 60 + Math.cos(a) * 52, 330 + Math.sin(a) * 52, 'f'); } }
        if (f === 2) for (let k = 0; k < 3; k++) { part({ k: 'rect', x: x + 6, y: 360 - k * 46, w: 108, h: 40, st: k ? undefined : st, solid: true }); ribs(x + 6, 360 - k * 46, 108, 40, 6, false); }
      };
      coil(90, 0); coil(800, 4);
      const valve = (cx, w, hgt, st) => {
        const x = cx - w / 2, y = BASE - 24 - hgt;
        part({ k: 'up', d: `M${n(x)} ${BASE - 24}V${n(y + hgt * .38)}C${n(x)} ${n(y + hgt * .08)} ${n(x + w * .2)} ${n(y)} ${n(cx)} ${n(y)}C${n(x + w * .8)} ${n(y)} ${n(x + w)} ${n(y + hgt * .08)} ${n(x + w)} ${n(y + hgt * .38)}V${BASE - 24}Z`, x, y, w, h: hgt, st, hollow: true });
        re(x - 8, BASE - 24, w + 16, 24, 'd'); re(cx - w * .28, y + hgt * .3, w * .56, hgt * .5, 'd'); ribs(cx - w * .28, y + hgt * .3, w * .56, hgt * .5, 7);
        ln(cx, y - 14, cx, y + 6, 'd'); ci(cx, y - 18, 4, 'd');
      };
      const xs = v === 0 ? [[300, 92, 190, 1], [500, 110, 240, 2], [700, 92, 190, 3]] : v === 1 ? [[270, 54, 120, 1], [345, 54, 120], [500, 110, 240, 2], [655, 54, 120, 3], [730, 54, 120]] : [[290, 96, 210, 1], [450, 70, 160, 2], [550, 70, 160], [710, 96, 210, 3]];
      for (const [cx, w, h2, st] of xs) valve(cx, w, h2 * (.94 + r() * .1), st);
    },
    pin(v, f, r) {
      plate(70, 940);
      if (f === 0) wheel(170, 290, 96, 6, 0);
      if (f === 1) { wheel(130, 260, 46, 5, 0); wheel(220, 260, 46, 5); wheel(130, 352, 40, 5); wheel(220, 352, 40, 5); }
      if (f === 2) { wheel(170, 210, 58, 6, 0); wheel(170, 338, 58, 6); ln(170, 268, 170, 280); }
      part({ k: 'up', x: 290, y: 220, w: 22, h: 180, st: 1, solid: true }); ln(301, 236, 270, 270); ln(301, 236, 332, 270); ci(270, 276, 10); ci(332, 276, 10);
      const drums = v + 1, room = 380, dw = (room - (drums - 1) * 20) / drums, pins = L.rand(L.key ^ 0x9e1);
      for (let i = 0; i < drums; i++) {
        const x = 350 + i * (dw + 20); part({ k: 'round', d: `M${n(x)} 240h${n(dw)}v150h${n(-dw)}Z`, x, y: 240, w: dw, h: 150, st: i === Math.floor((drums - 1) / 2) ? 2 : undefined, dp: 150, solid: true });
        re(x - 6, 234, dw + 12, 8, 'd'); re(x - 6, 388, dw + 12, 8, 'd');
        for (let y = 252; y < 384; y += 11) for (let px = x + 8; px < x + dw - 4; px += 11) if (pins() > .62) ci(px, y, 1.8, 'f');
      }
      ln(260, 315, 780, 315, 'c');
      part({ k: 'round', x: 760, y: 270, w: 86, h: 86, st: 3, dp: 20 }); for (let i = 0; i < 12; i++) { const a = i / 12 * 6.283; ln(803 + Math.cos(a) * 36, 313 + Math.sin(a) * 36, 803 + Math.cos(a) * 43, 313 + Math.sin(a) * 43, 'd'); }
      pa('M773 262L803 248L833 262L823 270L803 260L783 270Z', 'd');
      part({ k: 'rect', x: 866, y: 300, w: 18, h: 100, st: 4, solid: true }); pa('M875 300V250H925V230', 'o'); re(915, 206, 20, 26, 'd');
    },
    subsonic(v, f, r) {
      /* a carriage on wheels instead of a plate: two or three axles, as the fittings say */
      part({ k: 'rect', x: 80, y: 376, w: 700, h: 16, dp: 200, solid: true });
      const axles = f === 2 ? [150, 430, 710] : [170, 690], wr = f === 2 ? 40 : 48;
      for (const x of axles) wheel(x, 392 + wr * .55, wr, 8);
      if (f === 1) wheel(130, 310, 50, 6, 0);
      else { const d = Array.from({ length: 9 }, (_, i) => `L${100 + i * 9 + (i % 2 ? 5 : 0)} ${i % 2 ? 266 : 260 + i}`).join('');
        part({ k: 'path', d: `M96 266${d}L180 262V376H96Z`, x: 96, y: 256, w: 84, h: 120, st: 0, hollow: true }); ribs(96, 270, 84, 106, 9); }
      ln(150, 256, 150, 214, 'd'); part({ k: 'round', x: 122, y: 160, w: 56, h: 56, dp: 18 }); ci(150, 188, 22, 'f');
      for (let i = 0; i <= 8; i++) { const a = (-120 + i * 30) * Math.PI / 180; ln(150 + Math.sin(a) * 20, 188 - Math.cos(a) * 20, 150 + Math.sin(a) * 25, 188 - Math.cos(a) * 25, 'f'); }
      S += '<path class="o bp-needle" d="M150 188L150 168" transform="rotate(-120 150 188)"/>';
      const dx = 300, dy = 270, R = 96;
      part({ k: 'round', x: dx - R, y: dy - R, w: 2 * R, h: 2 * R, st: 1, dp: 110, hollow: true });
      ci(dx, dy, R * .8, 'd');
      let lace = ''; for (let i = 0; i <= 28; i++) { const a = i / 28 * 6.283, rr = i % 2 ? R * .8 : R; lace += (i ? 'L' : 'M') + n(dx + Math.cos(a) * rr) + ' ' + n(dy + Math.sin(a) * rr); } pa(lace, 'f');
      for (const s of [-1, 1]) { ln(dx - 34 * s, dy - 40, dx + 30 * s, dy + 34); ci(dx + 34 * s, dy + 38, 9); }
      /* the return bow: the pipe folds back above the drum once or twice, as the form says */
      const bow = v === 1 ? [[396, 270], [470, 270], [470, 150], [330, 150], [330, 110], [540, 110], [540, 300]] : [[396, 270], [480, 270], [480, 160], [380, 160], [380, 120], [540, 120], [540, 300]];
      /* the corners bent round (a quarter of a circle of 24), so the pipe keeps its width through every fold */
      const pts = [bow[0]];
      for (let i = 1; i < bow.length - 1; i++) {
        const [a, b, c] = [bow[i - 1], bow[i], bow[i + 1]], u = [Math.sign(b[0] - a[0]), Math.sign(b[1] - a[1])], w = [Math.sign(c[0] - b[0]), Math.sign(c[1] - b[1])], rr = Math.min(24, Math.hypot(b[0] - a[0], b[1] - a[1]) / 2, Math.hypot(c[0] - b[0], c[1] - b[1]) / 2);
        for (let k = 0; k <= 8; k++) { const t = k / 8, p0 = [b[0] - u[0] * rr, b[1] - u[1] * rr], p2 = [b[0] + w[0] * rr, b[1] + w[1] * rr];
          pts.push([(1 - t) ** 2 * p0[0] + 2 * (1 - t) * t * b[0] + t * t * p2[0], (1 - t) ** 2 * p0[1] + 2 * (1 - t) * t * b[1] + t * t * p2[1]]); }
      }
      pts.push(bow.at(-1));
      part({ k: 'path', d: along(pts, () => 13, 0, 0), x: 330, y: 100, w: 220, h: 210, st: 2, hollow: true, ax: v === 1 ? 400 : 430, ay: v === 1 ? 150 : 160 });
      for (const x of [420, 500]) { pa(`M${x} 376v-24`, 'd'); for (let k = 0; k < 4; k++) ln(x - 10, 370 - k * 5, x + 10, 366 - k * 5, 'f'); }
      part({ k: 'round', x: 522, y: 284, w: 40, h: 40, st: 3, dp: 60 }); pa('M522 376L530 324H554L562 376', 'd'); ln(586, 376, 552, 314, 'd');
      if (v === 2) { for (const cy of [250, 330]) part({ k: 'path', d: flare(560, cy, 230, 26, 120, 0), x: 560, y: cy - 60, w: 230, h: 120, st: 4, hollow: true, ax: 740, ay: cy }); }
      else part({ k: 'path', d: flare(560, 304, v === 1 ? 260 : 300, 30, v === 1 ? 230 : 300, v === 1 ? 170 : 40), x: 560, y: 140, w: 300, h: 320, st: 4, hollow: true, ax: v === 1 ? 760 : 800, ay: v === 1 ? 200 : 290 });
    },
  };

  /* plan and section, from the parts: the plan looks down on the base, the section cuts it along the centre line */
  function plan() {
    let s = `<path class="c" d="M40 ${PY}H960"/>`;
    for (const p of parts) {
      const dp = p.dp, x = p.x, w = p.w, cx = x + w / 2;
      if (p.k === 'up') s += `<path class="o" d="${circlePath(cx, PY, w / 2)}"/><circle class="f" cx="${n(cx)}" cy="${PY}" r="${n(w / 3)}"/>`;
      else if (p.k === 'fork') s += `<path class="o" d="${circlePath(x + p.th / 2, PY, p.th / 2 + 2)}${circlePath(x + w - p.th / 2, PY, p.th / 2 + 2)}"/><path class="f" d="M${n(x + p.th / 2)} ${PY}H${n(x + w - p.th / 2)}"/>`;
      else if (p.k === 'path' && p.hollow) s += `<path class="o" d="M${n(x)} ${n(PY - p.h / 4)}L${n(x + w)} ${n(PY - p.h / 2.2)}V${n(PY + p.h / 2.2)}L${n(x)} ${n(PY + p.h / 4)}Z"/><path class="f" d="M${n(x + w * .5)} ${n(PY - p.h / 3.1)}V${n(PY + p.h / 3.1)}"/>`;
      else { s += `<rect class="o" x="${n(x)}" y="${n(PY - dp / 2)}" width="${n(w)}" height="${n(dp)}"/>`;
        if (dp > 60 && w > 30) s += `<path class="f" d="M${n(x + 6)} ${n(PY - dp / 2 + 6)}h${n(w - 12)}M${n(x + 6)} ${n(PY + dp / 2 - 6)}h${n(w - 12)}"/>`; }
    }
    return s;
  }
  function section() {
    let s = '';
    for (const p of parts) {
      if (p.hollow) s += `<path class="bp-wall" d="${p.d}"/><path class="o" d="${p.d}"/>`;   // a hollow body: its wall cut, hatched
      else s += `<path class="o${p.solid ? ' bp-cut' : ''}" d="${p.d}"/>`;
    }
    return s + `<path class="c" d="M40 ${PY + 46}H960"/>`;
  }

  /* ------------------------------------------------------------ the figure */
  let view = 'elev', cache = null;
  function build() {
    const k = kind(), sig = [k, L.key].join(':');
    if (cache?.sig === sig) return cache;
    S = ''; parts = []; anchors = [];
    B[k](variant(), fitting(), L.rand(Math.imul(L.key, 2654435761) ^ k.length));
    const xs = parts.map(p => p.x), xe = parts.map(p => p.x + p.w);
    return cache = { sig, k, elev: S, plan: plan(), section: section(), anchors: anchors.slice(), x0: Math.min(...xs), x1: Math.max(...xe) };
  }
  /* the rows of the parts list: the tracks of the release that leads here */
  const box = () => $('.feat') || $('[data-part~="release"]');
  const rows = () => { const b = box(); return b ? $$('.tracks .row', b) : []; };
  /* which station a track points to: one balloon per track up to five; more are grouped into assemblies A–E */
  const stationOf = (i, count) => count <= 1 ? 2 : count <= 5 ? Math.round(i * 4 / (count - 1)) : Math.min(4, Math.floor(i * 5 / count));

  function balloons(m, count, on) {
    let s = ''; const many = count > 5, shown = many ? 5 : Math.max(1, count);
    for (let b = 0; b < shown; b++) {
      const st = many ? b : stationOf(b, count), [ax, ay] = m.anchors[st] || m.anchors.find(Boolean) || [500, 300];
      const bx = shown === 1 ? Math.min(900, ax + 120) : 120 + b * 760 / (shown - 1), by = 44, lit = on === b;
      s += `<g class="bp-bal${lit ? ' on' : ''}"><path class="l" d="M${n(bx)} ${by + 18}L${n(bx)} ${by + 40}L${n(ax)} ${n(ay)}"/><circle class="d" cx="${n(ax)}" cy="${n(ay)}" r="3"/>`
        + `<circle class="d bp-paper" cx="${n(bx)}" cy="${by}" r="17"/><text x="${n(bx)}" y="${by + 5.5}" text-anchor="middle">${many ? 'ABCDE'[b] : b + 1}</text></g>`;
    }
    return s;
  }
  let uid = 0;
  function figure() {
    const id = ++uid;
    const el = L.el('figure.bp-fig', { 'data-view': view },
      L.el('div.bp-tabs', { role: 'group', 'aria-label': 'Views of the drawing' }, ...[['elev', '01 Elevation'], ['plan', '02 Plan'], ['section', '03 Section']].map(([v, t]) =>
        L.el('button.bp-tab', { type: 'button', 'data-v': v, 'aria-pressed': String(v === view), onclick: () => { view = v; draw(true); } }, t))),
      L.el('div.bp-draw', { html: `<svg class="lk-art" viewBox="0 0 ${W} ${H}" aria-hidden="true" focusable="false" style="--hatch:url(#bp-h${id})"><defs>
        <pattern id="bp-h${id}" width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path class="f" d="M0 0V9"/></pattern>
        <clipPath id="bp-k${id}"><rect class="bp-ink-r" x="0" y="0" width="${W}" height="${H}"/></clipPath></defs><g class="bp-body"></g>
        <g class="bp-ink" clip-path="url(#bp-k${id})"></g><g class="bp-over"></g></svg>` }),
      L.el('figcaption.bp-cap', {}, L.el('span.bp-fn'), L.el('span.bp-ty')));
    el.dataset.id = id; return el;
  }
  let lastSig = '';
  function draw(force) {
    const fig = $('[data-look-own="bp-figure"]'); if (!fig) return;
    const m = build(), rs = rows(), count = rs.length, onRow = rs.findIndex(r => r.classList.contains('on'));
    const on = onRow < 0 ? -1 : count > 5 ? stationOf(onRow, count) : onRow;
    const sig = [m.sig, view, count, on].join(':');
    if (sig === lastSig && !force) return tick(L.now());
    /* past five tracks each row says its assembly, under its number (the letter sits on the number, which CSS can read) */
    rs.forEach((r, i) => { for (const x of [r, r.querySelector(':scope > .n')].filter(Boolean)) if (count > 5) x.dataset.bpAs = 'ABCDE'[stationOf(i, count)]; else delete x.dataset.bpAs; });
    lastSig = sig; shown = ''; fig.dataset.view = view;
    $$('.bp-tab', fig).forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === view)));
    const body = view === 'elev' ? m.elev : view === 'plan' ? m.plan : m.section;
    $('.bp-body', fig).innerHTML = body;
    $('.bp-ink', fig).innerHTML = body;
    const pts = view === 'plan' ? m.anchors.map(a => a && [a[0], PY]) : m.anchors;
    $('.bp-over', fig).innerHTML = balloons({ anchors: pts }, count || 5, on) + `<g class="bp-dim"><path class="l" d=""/><text text-anchor="middle"></text></g><g class="bp-pen"><path class="c" d=""/><path class="bp-tip" d=""/></g>`;
    $('.bp-fn', fig).textContent = `Fig. ${{ elev: '01', plan: '02', section: '03' }[view]}`;
    $('.bp-ty', fig).textContent = `${NAMES[m.k]}, ${{ elev: 'elevation', plan: 'plan', section: 'section A–A' }[view]}`;
    tick(L.now());
  }
  /* the music moved: the ink follows the position, the dimension measures it, the projector's needle charges */
  /* what the figure shows of the song: the ink drawn in up to the position (a pen at its edge), and the dimension under the
     machine measuring the time played. With reduced motion nothing draws in: the drawing is whole and the dimension, a state,
     still says where the song is, in whole seconds. A frame that would draw what is already there writes nothing */
  let shown = '';
  function tick(now) {
    const fig = $('[data-look-own="bp-figure"]'); if (!fig) return;
    const m = build(), still = L.reduced.matches, started = !!now.title && now.dur > 0, going = started && !still;
    const p = started ? (still ? Math.floor(now.t) / now.dur : now.p) : 1, x = m.x0 + (m.x1 - m.x0) * Math.min(1, Math.max(0, p));
    const sig = `${m.k}|${fig.dataset.view}|${going}|${started}|${Math.round(x)}|${started ? fmt(now.t) : ''}`;
    if (sig === shown && fig.dataset.bpShown) return;
    shown = sig; fig.dataset.bpShown = '1';
    $('.bp-ink-r', fig).setAttribute('width', n(going ? x : W));
    fig.classList.toggle('bp-going', going);
    const dim = $('.bp-dim', fig), y = 506, e = started ? x : m.x1, t = $('text', dim);
    $('path', dim).setAttribute('d', `M${n(m.x0)} ${y}H${n(e)}M${n(m.x0)} ${y - 9}V${y + 9}M${n(e)} ${y - 9}V${y + 9}`);
    t.setAttribute('x', n(Math.max(m.x0 + 40, (m.x0 + e) / 2))); t.setAttribute('y', y - 8);
    t.textContent = started ? fmt(now.t) : String(Math.round(m.x1 - m.x0));
    const pen = $('.bp-pen', fig);
    pen.style.display = going ? '' : 'none';
    if (going) { $('.c', pen).setAttribute('d', `M${n(x)} 74V${H - 46}`); $('.bp-tip', pen).setAttribute('d', `M${n(x - 7)} 66h14l-7 10z`); }
    for (const nd of $$('.bp-needle', fig)) nd.setAttribute('transform', `rotate(${n(-120 + 240 * (started ? p : 0))} 150 188)`);
  }

  /* ------------------------------------------------------------ the sheet: border, grid references, registration marks */
  function sheet() {
    const old = $('[data-look-own="bp-sheet"]');
    const el = old || L.el('div.bp-sheet', { 'aria-hidden': 'true' });
    const w = innerWidth, h = innerHeight, m = w < 600 ? 7 : 12, cols = w < 600 ? 4 : 8, rows = Math.max(3, Math.round(h / (w < 600 ? 160 : 180)));
    let s = `<svg class="lk-art" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect class="d" x="${m}" y="${m}" width="${w - 2 * m}" height="${h - 2 * m}"/>`;
    for (let i = 0; i <= cols; i++) { const x = m + (w - 2 * m) * i / cols; if (i && i < cols) s += `<path class="f" d="M${n(x)} 0V${m}M${n(x)} ${h - m}V${h}"/>`;
      if (i < cols) { const cx = m + (w - 2 * m) * (i + .5) / cols; s += `<text x="${n(cx)}" y="${m - 2.5}" text-anchor="middle">${'ABCDEFGH'[i]}</text>`; } }
    for (let i = 0; i <= rows; i++) { const y = m + (h - 2 * m) * i / rows; if (i && i < rows) s += `<path class="f" d="M0 ${n(y)}H${m}M${w - m} ${n(y)}H${w}"/>`;
      if (i < rows) { const cy = m + (h - 2 * m) * (i + .5) / rows; s += `<text x="${m / 2}" y="${n(cy + 3)}" text-anchor="middle">${i + 1}</text><text x="${w - m / 2}" y="${n(cy + 3)}" text-anchor="middle">${i + 1}</text>`; } }
    for (const [x, y] of [[m, m], [w - m, m], [m, h - m], [w - m, h - m]]) s += `<circle class="f" cx="${x}" cy="${y}" r="${m * .45}"/><path class="f" d="M${x - m * .8} ${y}h${m * 1.6}M${x} ${y - m * .8}v${m * 1.6}"/>`;
    el.innerHTML = s + '</svg>';
    L.own('bp-sheet', el, document.body, 'append');
  }

  L.use({
    view(where) {
      sheet();
      const app = document.getElementById('app'); if (!app || where === 'admin') return;
      let place = null;
      if (where === 'home') { const feat = $('.feat'); place = feat ? [feat, 'prepend'] : $('[data-part~="hero"]') ? [$('[data-part~="hero"]'), 'append'] : null; }
      else if (where === 'release') { const main = $('[data-part~="main"]'); if (main && $('.tracks', main)) place = [main, 'prepend']; }
      if (!place) { $('[data-look-own="bp-figure"]')?.remove(); return; }
      const fig = $('[data-look-own="bp-figure"]') || figure();
      L.own('bp-figure', fig, place[0], place[1]);
      if (fig.parentNode !== place[0]) place[0][place[1]](fig);
      lastSig = ''; draw(true);
    },
    tick() { draw(); },   // draw() ends in tick(), which writes only what changed
    theme() { lastSig = ''; draw(true); },
  });
})();
