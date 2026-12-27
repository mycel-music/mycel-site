/* Blueprint (static/look.js, DESIGNS.blueprint; blueprint.css arranges the page). The page is a drawing sheet: solid paper
   (cyanotype, or drafting film in the light version), a border with grid references, and one sound machine of the artist's
   own, drawn in elevation (Plan and Section on two tabs). The key deals one of six types and builds an individual of it,
   the same on every visit; a seventh, the Subsonic pulse machine, is only ever picked (Admin → Look, look_machine).
   The machine is five stations on a frame, and the release that leads builds it: its tracks are the parts list, each
   track one station (past five tracks the stations are assemblies A–E). Before anything has played the machine is a faint
   construction drawing, its stations pulled apart along the centre line; while a track plays its station travels into
   place and is inked as far as the song has come; what was heard on this visit stays (in this page's memory only), and at
   the end of the release the whole apparatus stands. A single is one station, which assembles from its own pieces. The
   dimension under the machine follows the position. Calm motion: a station is in place or not, nothing travels.
   The drawing is an instrument maker's sheet: line weights used strictly, outline (o), detail (d), fine (f), and the
   construction left standing as a dashed hairline (x) with centre lines (c); hatching for cut surfaces in Section. Its small
   parts are drawn, not suggested: slotted screws, rivet rows, ball bearings at the hubs, gear teeth on the sequencer, coil
   springs, flanged pipe joints, pressure gauges with a real scale whose needle shows how loud the song is (base.js's level; the projector's charge gauge shows how far it has come). Compass points with their
   arcs and radii, angles, the chain of the stations' lengths, the centre line's height over a hatched floor, the section's
   cut (A–A, in Plan), and lettered parts with a legend under the figure. A figure under 500 px (a phone) draws all of it with
   lighter strokes (blueprint.css scales the weights with the figure), its figures written twice as large; only what would not
   read there is left out: the letters and their legend, the angles, the smaller radii and any that would lie on a part, and the gauges' figures (half the
   divisions stay). */
(() => {
  const L = window.mycelLook, $ = (s, el = document) => el.querySelector(s), $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const TYPES = ['horn', 'loop', 'fork', 'bellows', 'valve', 'pin', 'subsonic'];
  const NAMES = { horn: 'Horn resonator', loop: 'Loop transport', fork: 'Fork array', bellows: 'Bellows organ', valve: 'Valve bridge', pin: 'Pin sequencer', subsonic: 'Subsonic pulse machine' };
  const fmt = s => { s = Math.max(0, Math.floor(s || 0)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  const r = v => Math.round(v * 100) / 100;
  const W = 1000, H = 540, OY = 292;   // the sheet's units; the machine's centre line lies OY below its top
  const SPREAD = 34;                   // how far apart the stations stand before they are built, per station from the middle

  /* which machine: picked in the admin (--bp-machine), tried in a preview (?bpm=), else dealt by the key */
  const kind = () => { const q = new URLSearchParams(location.search).get('bpm'), set = L.css('bp-machine'); return NAMES[q] ? q : NAMES[set] ? set : TYPES[(L.key + 3) % 6]; };
  let fam = 0, K = 1, simple = false, narrow = false;   // simple: the old reduced line set (no longer used for a size); narrow: a phone's figure
  const variant = () => Math.floor(K / 23) % 3;   // the main form
  const fitting = () => (variant() + (Math.floor(K / 10) % 3 === 0 ? 1 : 0)) % 3;   // the fittings, a second choice
  const rnd = n => { const x = Math.sin(n * 274.8701) * 34712; return x - Math.floor(x); };
  const repeat = (n, fn) => { for (let j = 0; j < n; j++) fn(j); };
  /* the name plate: the artist's initials and the key */
  const ref = () => { const t = (($('#top .brand') || $('#top a'))?.textContent || 'My music').trim().split(/\s+/).filter(Boolean);
    return ((t[0]?.[0] || 'M') + (t[1]?.[0] || t[0]?.[1] || 'Y')).toUpperCase() + '–' + String(K % 100).padStart(2, '0'); };

  /* ------------------------------------------------------------ the pen: SVG as a string, in three weights */
  const I = 'I', P = 'P', HA = 'H';   // ink, paper (a filled body that hides what is behind it), hatch (a cut surface)
  let S = '';
  const wc = w => w >= 1.5 ? 'o' : w >= 1 ? 'd' : 'f';
  const fc = f => f === P ? ' p' : f === HA ? ' h' : f === I ? ' k' : '';
  const op = o => o < 1 ? ` opacity="${o}"` : '';
  const group = (x = 0, y = 0, z = 1) => { S += `<g transform="translate(${r(x)} ${r(y)})${z !== 1 ? ` scale(${z})` : ''}">`; };
  const end = () => { S += '</g>'; };
  const rotate = deg => { S += `<g transform="rotate(${r(deg)})">`; };
  const path = (d, c = I, w = 1, o = 1, f = 'none', attr = '') => { S += `<path class="${wc(w)}${fc(f)}" d="${d}"${op(o)} ${attr}/>`; };
  const line = (x, y, b, t, c = I, w = 1, o = 1, dash = '') => { S += `<path class="${dash ? 'c' : wc(w)}" d="M${r(x)} ${r(y)}L${r(b)} ${r(t)}"${op(o)}/>`; };
  const rect = (x, y, w, h, f = 'none', c = I, l = 1, o = 1, attr = '') => { if (h < 0) { y += h; h = -h; } if (w < 0) { x += w; w = -w; }
    const rx = /rx="([\d.]+)"/.exec(attr);   // a cast or machined corner is chamfered, never rounded
    if (rx) { const q = Math.min(+rx[1] * .7, w / 4, h / 4);
      return path(`M${r(x + q)} ${r(y)}H${r(x + w - q)}L${r(x + w)} ${r(y + q)}V${r(y + h - q)}L${r(x + w - q)} ${r(y + h)}H${r(x + q)}L${r(x)} ${r(y + h - q)}V${r(y + q)}Z`, c, l, o, f); }
    S += `<rect class="${wc(l)}${fc(f)}" x="${r(x)}" y="${r(y)}" width="${r(w)}" height="${r(h)}"${op(+o)} ${attr}/>`; };
  const circle = (x, y, b, c = I, w = 1, f = 'none', o = 1) => { S += `<circle class="${wc(w)}${fc(f)}" cx="${r(x)}" cy="${r(y)}" r="${r(Math.abs(b))}"${op(o)}/>`; };
  const oval = (x, y, w, h, pen = 1, fill = 'none') => { S += `<ellipse class="${wc(pen)}${fc(fill)}" cx="${r(x)}" cy="${r(y)}" rx="${r(w)}" ry="${r(h)}"/>`; };
  const txt = (x, y, t, z = 13) => { S += `<text class="bp-plate" x="${r(x)}" y="${r(y)}" text-anchor="middle" style="font-size:${z}px">${t}</text>`; };
  const capture = fn => { const before = S; S = ''; fn(); const c = S; S = before; return c; };
  const axial = (x, y, X, Y) => line(x, y, X, Y, I, .8, .58, 'dash');
  const screw = (x, y, b = 4) => { circle(x, y, b, I, 1, P); line(x - b * .7, y + b * .7, x + b * .7, y - b * .7, I, 1); };
  function washer(x, w, h, heavy = 1.6) {
    rect(x, -h, w, h * 2, P, I, heavy);
    if (!simple) for (const i of [h * .25, h * .43, h * 1.72]) line(x, i - h, x + w, i - h, I, .65, .85);
  }
  /* a pipe: nested strokes cut a clear bore through its bends (these strokes scale with the drawing: they are its body) */
  function pipe(d, width, v) {
    const bore = width - 3.5, layers = [[width, 'pi'], [bore, 'pp']];
    if (v === 2) layers.push([bore, 'ph'], [bore - 8, 'pp']);
    for (const [w, c] of layers) if (w > 0) S += `<path class="${c}" d="${d}" style="stroke-width:${r(w)}"/>`;
    if (!simple) S += `<path class="${v === 2 ? 'c' : 'f'}" d="${d}" opacity=".66"/>`;
  }
  /* the moving pieces: the projector's charge dial and its travelling mark follow the position, the other gauges' needles and
     the horn's bell how loud it is (tick) */
  const moving = name => { S += `<g class="bp-mv" data-mv="${name}">`; };

  /* ------------------------------------------------------------ the instrument maker's hand: small parts, and the construction
     left standing (compass points and their arcs, radii, angles, dimension chains, lettered parts with a legend). Construction is
     a dashed hairline (x), dimensions and leaders fine (f); none of it is drawn on a narrow figure, where it would merge */
  const deg = Math.PI / 180, pol = (x, y, R, a) => [x + R * Math.cos(a * deg), y + R * Math.sin(a * deg)];
  const hair = d => { if (!simple) S += `<path class="x" d="${d}"/>`; };
  const note = (x, y, t, z = 12, a = 'middle', rot = 0, cls = '') => { if (narrow) z *= 2.1; S += `<text class="bp-q${cls ? ' ' + cls : ''}" x="${r(x)}" y="${r(y)}" text-anchor="${a}"${rot ? ` transform="rotate(${rot} ${r(x)} ${r(y)})"` : ''} style="font-size:${r(z)}px">${t}</text>`; };
  const arrow = (x, y, a) => { if (simple) return; const [b, c] = pol(x, y, 7, a + 166), [d, e] = pol(x, y, 7, a + 194); S += `<path class="f k" d="M${r(x)} ${r(y)}L${r(b)} ${r(c)}L${r(d)} ${r(e)}Z"/>`; };
  /* where the compass stood and what it swung: the centre cross past the rim, a stretch of the arc, the radius written */
  function compass(x, y, R, a = -50, label = true) {
    if (simple) return;
    const o = Math.max(9, R * .16), R2 = R + o * .65, [x1, y1] = pol(x, y, R2, a - 26), [x2, y2] = pol(x, y, R2, a + 26);
    S += `<path class="c" d="M${r(x - R - o)} ${r(y)}H${r(x + R + o)}M${r(x)} ${r(y - R - o)}V${r(y + R + o)}"/><circle class="f" cx="${r(x)}" cy="${r(y)}" r="1.6"/>`;
    hair(`M${r(x1)} ${r(y1)}A${r(R2)} ${r(R2)} 0 0 1 ${r(x2)} ${r(y2)}`);
    if (label && (!narrow || R >= 90)) { const [ex, ey] = pol(x, y, R, a), [tx, ty] = pol(x, y, R + o + (narrow ? 26 : 14), a); S += `<path class="f" d="M${r(x)} ${r(y)}L${r(ex)} ${r(ey)}"/>`; arrow(ex, ey, a); note(tx, ty + 4, 'R' + Math.round(R), 12, 'middle', 0, 'bp-r'); }
  }
  /* an angle: its two legs and the arc between, written in degrees (a and b in degrees, clockwise from the right) */
  function angle(x, y, R, a, b, t) {
    if (simple || narrow || Math.abs(b - a) < 2) return;   // an angle's figure would not read on a phone
    const [x1, y1] = pol(x, y, R, a), [x2, y2] = pol(x, y, R, b), [l1, m1] = pol(x, y, R + 16, a), [l2, m2] = pol(x, y, R + 16, b), [tx, ty] = pol(x, y, R + 15, (a + b) / 2);
    hair(`M${r(x)} ${r(y)}L${r(l1)} ${r(m1)}M${r(x)} ${r(y)}L${r(l2)} ${r(m2)}`);
    S += `<path class="f" d="M${r(x1)} ${r(y1)}A${R} ${R} 0 0 ${b > a ? 1 : 0} ${r(x2)} ${r(y2)}"/>`; arrow(x1, y1, a + (b > a ? -90 : 90)); arrow(x2, y2, b + (b > a ? 90 : -90));
    note(tx + (b < a ? 8 : 0), ty + 4, t);
  }
  /* a dimension: the line with its arrows, the figure above it; a vertical one reads from below */
  function dim(x1, x2, y, t) { if (simple) return; S += `<path class="f" d="M${r(x1)} ${r(y)}H${r(x2)}"/>`; arrow(x1, y, 180); arrow(x2, y, 0); note((x1 + x2) / 2, y - 4, t, 11); }
  function dimV(x, y1, y2, t) { if (simple) return; S += `<path class="f" d="M${r(x)} ${r(y1)}V${r(y2)}"/>`; arrow(x, y1, -90); arrow(x, y2, 90); note(x - 5, (y1 + y2) / 2, t, 11, 'middle', -90); }
  /* a lettered part: a dot on it, a leader, the letter; its name goes into the legend under the figure */
  let parts = [], nth = 0;
  function part(x, y, name, dx = -18, dy = 26) {
    parts.push(name); const ch = String.fromCharCode(97 + nth++); if (simple || narrow) return;   // letters would be 5 px on a phone
    const ex = x + dx, ey = y + dy;
    S += `<circle class="f k" cx="${r(x)}" cy="${r(y)}" r="1.8"/><path class="f" d="M${r(x)} ${r(y)}L${r(ex)} ${r(ey)}"/><text class="bp-lt" x="${r(ex + (dx < 0 ? -3 : 3))}" y="${r(ey + (dy > 0 ? 12 : -3))}" text-anchor="${dx < 0 ? 'end' : 'start'}">${ch}</text>`;
  }
  /* a coil spring between two points: the front turns in detail, the back turns fine, a seat at each end */
  function spring(x1, y1, x2, y2, n, w) {
    const len = Math.hypot(x2 - x1, y2 - y1), ux = (x2 - x1) / len, uy = (y2 - y1) / len, p = (t, q) => `${r(x1 + ux * t - uy * q)} ${r(y1 + uy * t + ux * q)}`;
    if (simple) n = Math.max(3, Math.round(n / 2));
    const q = len / n; let f = '', b = '';
    for (let i = 0; i < n; i++) { f += `M${p(i * q, -w)}L${p((i + .5) * q, w)}`; b += `M${p((i + .5) * q, w)}L${p((i + 1) * q, -w)}`; }
    path(f, I, 1); if (!simple) path(b, I, .7);
    S += `<path class="o" d="M${p(0, -w - 3)}L${p(0, w + 3)}M${p(len, -w - 3)}L${p(len, w + 3)}"/>`;
  }
  /* gear teeth round a wheel (in the wheel's own place), with the pitch circle */
  function teeth(R, n, h) {
    let d = '';
    for (let i = 0; i < n; i++) { const a = 360 * i / n, s = 360 / n;
      d += [[R - 1, a - s * .3], [R + h, a - s * .16], [R + h, a + s * .16], [R - 1, a + s * .3]].map(([q, t], k) => { const [x, y] = pol(0, 0, q, t); return (k || i ? 'L' : 'M') + r(x) + ' ' + r(y); }).join(''); }
    path(d + 'Z', I, 1, 1, P); S += `<circle class="c" cx="0" cy="0" r="${r(R + h / 2)}"/>`;
  }
  /* a flange where a pipe is joined: the plate across it and its two bolt heads (vert: the pipe runs up and down there) */
  function flange(x, y, vert, w) {
    if (vert) rect(x - w / 2 - 6, y - 3, w + 12, 6, P, I, 1.6); else rect(x - 3, y - w / 2 - 6, 6, w + 12, P, I, 1.6);
    if (!simple) for (const s of [-1, 1]) circle(vert ? x + s * (w / 2 + 3) : x, vert ? y : y + s * (w / 2 + 3), 1.6, I, .8);
  }
  const rivets = (x1, x2, y, step = 9) => { if (!simple) for (let x = x1; x <= x2 + .1; x += step) circle(x, y, 1.6, I, .8); };
  /* a pressure gauge with a real scale: a bezel, forty divisions over 240°, figures 0 to 10, a hatched band at the top of the range,
     the needle (how loud it is; the projector's charge: how far the song has come), its stem and nut */
  function gauge(x, y, R, stem, name, unit = '', reads = 'level') {
    if (stem > 0) { rect(x - 4, y + R, 8, stem, P, I, 1.6); rect(x - 8, y + R + stem * .35, 16, 8, P, I, 1.3); if (!simple) for (const d of [-3, 3]) line(x + d, y + R + stem * .35, x + d, y + R + stem * .35 + 8, I, .7); }
    circle(x, y, R + 3, I, 2, P); circle(x, y, R, I, 1);
    group(x, y);
    const n = simple ? 8 : narrow ? 20 : 40, rr = R - 3, pt = (a, q) => `${r(Math.sin(a * deg) * q)} ${r(-Math.cos(a * deg) * q)}`;
    if (!simple) path(`M${pt(72, rr)}A${rr} ${rr} 0 0 1 ${pt(120, rr)}L${pt(120, rr - 5)}A${rr - 5} ${rr - 5} 0 0 0 ${pt(72, rr - 5)}Z`, I, .7, 1, HA);
    repeat(n + 1, i => {
      const a = -120 + 240 * i / n, big = i % (n / (simple ? 2 : 5)) === 0, mid = !simple && i % 4 === 0;
      rotate(a); line(0, -rr, 0, -rr + (big ? 8 : mid ? 5.5 : 3.5), I, big ? 1.3 : .7); end();
      if (big && !simple && !narrow && R >= 30) S += `<text class="bp-gn" x="${r(Math.sin(a * deg) * (rr - 13))}" y="${r(-Math.cos(a * deg) * (rr - 13) + 3)}" text-anchor="middle">${Math.round(i / n * 10)}</text>`;
    });
    if (unit && R >= 30 && !narrow) note(0, R * .62, unit, 7);
    moving(reads); path(`M-2 ${r(R * .22)}L0 ${r(-rr + 5)}L2 ${r(R * .22)}Z`, I, 1, 1, I); end();
    circle(0, 0, 3.5, I, 1.3, P);
    end();
    part(x + R * .7, y - R * .7, name, 16, -20);
  }

  /* ------------------------------------------------------------ the seven machines, station by station (j 0–4), in three
     views (v: 0 elevation, 1 plan, 2 section). Every station keeps its place on one longitudinal datum, y 0 the centre line */
  const spans = [[108, 200, 360, 503, 603, 881], [100, 360, 433, 547, 620, 880], [110, 262, 414, 566, 718, 870], [100, 228, 448, 528, 704, 880],
    [100, 270, 410, 570, 710, 880], [100, 340, 402, 666, 752, 880], [100, 238, 440, 588, 656, 902]];
  const bounds = j => spans[fam].slice(j, j + 2);

  function wheel(x, y, R, n, holes = false) {
    group(x, y);
    if (fam === 5 && !simple) teeth(R, Math.max(14, Math.round(R * .5)), Math.max(3.5, R * .065));
    for (const b of [R, R - 6, R * .83, R * .72]) circle(0, 0, b, I, b === R ? 2 : 1, P);
    repeat(n, i => {
      rotate(360 * i / n);
      if (holes) circle(R * .47, 0, R * Math.min(.18, 1.15 / n), I, 1.6, P);
      else { path(`M0 -12L${r(R * .71)} -5V5L0 12Z`, I, 1.6, 1, P); if (!simple) line(0, 0, R * .69, 0, I, .8); }
      if (!simple) screw(R - 12, 0, 3);
      end();
    });
    if (!simple && R >= 40) {   // the hub runs in a ball bearing
      circle(0, 0, R * .32, I, 1.6, P); repeat(10, i => { const [bx, by] = pol(0, 0, R * .26, i * 36); circle(bx, by, R * .042, I, .7); }); circle(0, 0, R * .2, I, 1.3, P);
    } else circle(0, 0, R * .24, I, 2, P);
    circle(0, 0, R * .19); screw(0, 0, R * .09);
    if (R >= 45) compass(0, 0, R, -50, R >= 58);
    end();
  }

  /* 0 · horn resonator */
  function horn(id, v, isolated) {
    const k = variant(), kit = fitting();
    if (id === 4) {
      if (k === 1 && v !== 1) { pipe('M606 -67H588V67H606', 19, v); if (!simple) for (const y of [-67, 67]) flange(600, y, false, 19); for (const y of [-67, 67]) { group(0, y); hornBody(id, v, isolated); end(); } }
      else { group(603, 0); rotate(k === 2 && v !== 1 ? -10 : 0); group(-603, 0); hornBody(id, v, isolated); end(); end(); end(); }
      return;
    }
    hornBody(id, v, isolated);
    if (id === 0 && kit === 1) for (const x of [133, 173]) {
      if (v === 1) { circle(x, 0, 19, I, 2, P); circle(x, 0, 13); }
      else { const y = x === 133 ? -110 : -154; rect(x - 12, y, 24, -y - 8, v === 2 ? HA : P, I, 2); rect(x - 18, y, 36, 9, P, I, 2); rect(x - 16, -71, 32, 12, P, I, 2); if (!simple) line(x - 6, y + 9, x - 6, -71); }
    }
    if (id === 2 && kit === 2) { if (v === 1) rect(374, -88, 116, 31, P, I, 2); else wheel(432, 0, 71, 7); }
  }
  function hornBody(id, v, isolated) {
    const k = variant(), fins = (simple ? [5, 4, 6] : [11, 7, 14])[k], bell = [122, 61, 114][k], rad = 65 + K % 19;
    if (v === 2) {
      const [l, u] = bounds(id), h = [46, 66, rad, 37, 0][id];
      if (id === 4) {
        for (const d of [-1, 1]) { group(603, 0); S += `<g transform="scale(1 ${d})">`; path(`M0 27 Q156 27 257 ${bell}v-10 Q156 17 0 17Z`, I, 2, 1, HA); rect(257, bell - 14, 21, 21, P, I, 2); end(); end(); }
        return;
      }
      rect(l, -h, u - l, 2 * h, HA, I, 2); rect(l, -h + 12, u - l, 2 * h - 24, P, I);
      if (id === 2) wheel((l + u) / 2, 0, h - 14, 7);
      else for (const d of [-1, 1]) { line(l, 13 * d, u, 13 * d); repeat(id === 1 ? fins : 3, j => rect(l + 6 + (u - l - 8) * j / (id === 1 ? fins : 3), d > 0 ? 14 : -h + 12, 4, h - 26, HA, I)); }
      return;
    }
    if (v === 1 && id === 2) {
      rect(360, -rad, 143, rad * 2, P, I, 2); rect(377, -57, 109, 114, P, I);
      repeat(simple ? 4 : 7, j => rect(390 + j * (simple ? 22 : 13), -39, 6, 78, P, I));
      for (const x of [368, 494]) for (const y of [-54, 54]) screw(x, y);
      return;
    }
    if (id === 0) {
      if (!v && !isolated && fitting() === 0) for (let j = 0; j < (simple ? 2 : 3); j++) { const n = j * 6; path(`M159 -35V-${64 + n} Q159 -${94 + n} 191 -${94 + n}H277 Q306 -${94 + n} 306 -67`, I, 2); }
      if (!v && !isolated && fitting() === 0) for (const x of [195, 262]) rect(x, -109, 6, 18, P, I, 1.3);
      rect(108, -21, 68, 42, P, I, 1.8);
      for (let j = 0; j < (simple ? 3 : 6); j++) washer(110 + j * (simple ? 10 : 5), 3, 23, 1);
      path('M196 -56H172Q146 -56 146 -27V27Q146 56 172 56H196Z', I, 2, 1, P);
      for (let y = -48; y <= 48; y += simple ? 16 : 8) line(Math.max(147, 147 + (Math.abs(y) - 30) * .5), y, 195, y, I, .8);
      washer(182, 10, 57); washer(193, 7, 67);
    } else if (id === 1) {
      rect(200, -59, 155, 118, P, I, 1.8);
      for (let y = -55; y <= 55; y += simple ? 20 : 9) line(200, y, 355, y, I, .8);
      for (let j = 0; j < fins; j++) {
        const x = 207 + 137 * j / fins, h = [68 + 8 * Math.sin(j * Math.PI / (fins - 1)), 81 - j * 3, 63 + j * 1.35][k % 3];
        washer(x, 6, h); if (!simple) line(x + 3, -h, x + 3, h, I, .75);
      }
      for (const y of [-32, 32]) { rect(196, y - 3, 165, 6, P, I, 1.25); for (const x of [190, 350]) { rect(x, y - 6, 9, 12, P, I, 1.3); line(x, y - 2, x + 9, y - 2, I, .8); } }
      washer(349, 11, 77);
    } else if (id === 2) {
      washer(361, 19, rad + 8); washer(381, 104, rad); washer(486, 16, rad + 8);
      for (let y = -rad + 12; y < rad - 8; y += simple ? 26 : 13) for (let x = 390; x < 483; x += simple ? 26 : 13) circle(x, y, 2.1, I, .9);
      for (const x of [370, 494]) for (const y of [-rad + 4, -28, 28, rad - 4]) screw(x, y, 4.8);
      rect(395, -19, 76, 38, P, I, 1.5); if (!simple) rect(399, -15, 68, 30, 'none', I, .8);
      if (!simple || isolated) txt(433, 5, ref(), 15);
      for (const x of [402, 464]) screw(x, 0, 2.2);
    } else if (id === 3) {
      washer(503, 23, 61); washer(526, 12, 65); washer(539, 34, 41);
      for (let x = 542; x <= 569; x += simple ? 10 : 5) washer(x, 3, 43, 1);
      washer(571, 10, 48); washer(582, 21, 30);
      for (const y of [-49, -27, 27, 49]) screw(532, y);
    } else {
      /* the exponential bell and its ribs; they widen a little with the sound (tick, data-mv="horn") */
      moving('horn');
      const a1 = [681, 622, 771][k] + K % 11 - 5, a2 = [793, 684, 841][k], ribs = simple ? 3 : 9;
      for (let j = -ribs; j <= ribs; j++) { const p = Math.sin(j / ribs * Math.PI / 2); path(`M603 ${r(27 * p)}C${a1} ${r(27 * p)} ${a2} ${r((bell * .47) * p)} 860 ${r(bell * p)}`, I, Math.abs(j) === ribs ? 2.4 : 1); }
      for (const t of simple ? [.37, .74] : [[.18, .24, .25, .49, .52, .76, .77, .94], [.1, .2, .3, .4, .5, .6, .7, .8, .9], [.16, .17, .19, .57, .58, .61, .92]][k % 3]) {
        const u = 1 - t, x = 603 * u ** 3 + 3 * a1 * u * u * t + 3 * a2 * u * t * t + 860 * t ** 3, h = 27 * u ** 3 + 81 * u * u * t + bell * 1.41 * u * t * t + bell * t ** 3;
        line(x, -h, x, h, I, .9);
      }
      washer(859, 6, bell + 2); washer(866, 10, bell + 7); washer(877, 4, bell + 5);
      end();
    }
  }
  function pedestal() {
    for (const x of [219, 477]) {
      path(`M${x - 10} 47v30l-11 20h42l-11 -20V47Z`, I, 1.6, 1, HA);
      rect(x - 28, 97, 56, 8, P, I, 1.6);
      for (const b of [x - 22, x + 22]) rect(b - 3, 93, 6, 4, P, I, 1);
    }
    rect(163, 105, 391, 10, P, I, 1.8); line(163, 109, 554, 109, I, .8);
    for (const x of [185, 518]) rect(x, 116, 14, 4, P, I);
  }
  function stand(v) {
    if (fam === 0) {
      if (!v) pedestal();
      if (v === 1) { rect(163, -94, 391, 188, P, I, 2); for (const x of [176, 541]) for (const y of [-81, 81]) screw(x, y, 6); }
      return;
    }
    const y = v === 1 ? -87 : 103;
    rect(95, y, 790, v === 1 ? 174 : 24, v === 2 ? HA : P, I, 2);
    if (v === 1) { for (const x of [106, 874]) for (const y2 of [-76, 76]) screw(x, y2, 5); return; }
    line(95, 110, 885, 110);
    for (const x of [121, 807]) { rect(x, 127, 52, 10, P, I, 2); rect(x + 5, 137, 42, 4, P, I); for (const k of [x, x + 52]) screw(k, 118, 3); }
  }

  /* 1 · loop transport: each spool its axis height and flange radius */
  function spools(j) {
    const large = 120 - K % 5;
    if (variant() === 1 && j === 0 || variant() === 2 && j === 4) return [[-89, 61], [37, 61]];
    if (variant() === 2 && j === 0) return [[-44, 104]];
    return [[96 - large, large]];
  }
  function tapeRun(v) {
    if (v === 1) { rect(229, -4, 522, 8, P, I, 1); return; }
    const [y, R] = spools(0)[0], [b, B] = spools(4)[0], top = [-24, -117, -70][fitting()];
    path(`M230 ${y - R + 8}Q354 ${y - R + 8} 374 19L454 ${top}H526L606 19Q630 ${b - B + 8} 750 ${b - B + 8}`, I, 2);
    for (const j of [0, 4]) if (spools(j).length > 1) { const x = j === 0 ? 230 : 750; for (const d of [-1, 1]) line(x + d * 61, -89, x + d * 61, 37, I, 2); }
  }
  function reels(j, v) {
    const k = variant(), [l, u] = bounds(j), x = (l + u) / 2, w = u - l - 10;
    group(x, 0);
    if (j === 0 || j === 4) {
      const list = spools(j);
      if (v !== 1) rect(-36, list[0][0], 72, 103 - list[0][0], P, I, 2);
      for (const [y, R] of v === 1 ? list.slice(0, 1) : list) {
        if (v === 1) {
          rect(-R, -49, 2 * R, 98, P, I, 2);
          for (const d of [-1, 1]) rect(-R, 48 * d - 4, 2 * R, 8, P, I, 2);
          rect(-18, -72, 36, 144, P, I, 2); rect(-10, -81, 20, 162, P, I);
          if (!simple) repeat(9, i => line(-R, i * 9 - 36, R, i * 9 - 36, I, .85));
        } else if (v === 2) {
          circle(0, y, R, I, 2, HA); circle(0, y, R - 12, I, 1, P);
          for (const b of [.7, .54, .42, .3, .2]) circle(0, y, b * R, I, 1, b === .54 ? HA : P);
        } else {
          wheel(0, y, R, R < 70 ? 5 : [6, 4, 9][k], k !== 1);
          if (!simple && R > 90) repeat(5, i => circle(0, y, R * .73 + i * 2));
        }
      }
    } else {
      const h = j === 2 ? 98 : 70;
      if (v === 1) {
        rect(-w / 2, -55, w, 110, P, I, 2);
        for (const d of [-1, 1]) circle(0, d * 31, 19, I, 2, P);
        rect(-w * .36, -10, w * .72, 20, P, I);
      } else {
        rect(-w / 2, 104 - h, w, h, P, I, 2, 1, 'rx="6"');
        if (j === 2) {
          if (fitting() === 1) { rect(-17, -98, 34, 101, v === 2 ? HA : P, I, 2); wheel(0, -65, 52, 5, true); }
          else if (fitting() === 2) for (const d of [-1, 1]) { rect(d * 29 - 7, -50, 14, 55, P, I, 2); circle(d * 29, -50, 20, I, 2, P); circle(d * 29, -50, 14); screw(d * 29, -50); }
          rect(-42, -15, 84, 38, P, I, 2);
          for (const d of [-1, 1]) { rect(d * 21 - 12, -24, 24, 38, P, I, 1.6); screw(d * 21, 2); }
          repeat(simple ? 3 : 6, i => line(-35, 36 + i * 9, 35, 36 + i * 9));
        } else for (const y of [19, 75]) { circle(0, y, 26, I, 2, P); circle(0, y, 20); screw(0, y, 7); }
        if (v === 2) { rect(-w / 2, 44, w, 12, HA, I); rect(-w / 4, 56, w / 2, 47, P, I, 2); }
      }
    }
    end();
  }

  /* 2 · fork array */
  function forks(j, v) {
    const x = 186 + j * 152, k = variant(), h = [[240, 207, 181, 160, 142], [163, 213, 250, 213, 163], [146, 168, 196, 216, 240]][k][j], b = [39, 48, 33][k], t = 16 + k * 3;
    group(x, 0);
    if (v === 1) {
      rect(-63, -62, 126, 124, P, I, 2, 1, 'rx="15"');
      for (const d of [-1, 1]) { rect(d * b - t / 2, -41, t, 82, P, I, 1.7); for (const y of [-51, 51]) screw(d * 49, y); }
      circle(0, 0, 14); screw(0, 0, 7);
      if (k === 1 || k === 2 && j % 2 === 0) for (const d of [-1, 1]) rect(d * (k === 1 ? 22 : 14) - 5, -29, 10, 58, P, I, 2);
    } else {
      rect(-54, 85, 108, 18, P, I, 2); rect(-29, 72, 58, 13, P, I, 2);
      rect(-10, 30, 20, 42, v === 2 ? HA : P, I, 2);
      for (const d of [-1, 1]) screw(40 * d, 94, 5);
      const y = 96 - h + Math.round(rnd(K + j) * 7), B = b + t / 2, D = b - t / 2;
      path(`M-${B} ${y}V0 A${B} ${B} 0 0 0 ${B} 0V${y}h-${t}V0 A${D} ${D} 0 0 1 -${D} 0V${y}Z`, I, 2, 1, v === 2 ? HA : P);
      for (const d of [-1, 1]) {
        const X = d * b;
        if (fitting() === 1) { circle(X, y + 26, 20, I, 2, P); circle(X, y + 26, 13); }
        else if (fitting() === 2) for (const dy of [12, 47]) rect(X - t / 2 - 6, y + dy, t + 12, 12, P, I, 2);
        else rect(X - t / 2 - 5, y + 14, t + 10, 29, P, I, 2);
        if (!simple) { screw(X, y + 28); line(X, y + 45, X, 0, I, .8); if (!fitting()) line(X - 13, y + 20, X + 13, y + 20); }
      }
      if (k === 1 || k === 2 && j % 2 === 0) {
        const q = k === 1 ? 22 : 14;
        path(`M-${q} ${y + 32}V-8 Q-${q} 14 0 14T${q} -8V${y + 32}`, I, 2);
        rect(-5, 14, 10, 26, P, I, 2);
        for (const d of [-1, 1]) rect(d * q - 5, y + 27, 10, 18, P, I, 1.6);
      }
      if (v === 2) { rect(-5, 56, 10, 47, P, I); circle(0, -12, 10); } else { circle(0, 57, 12, I, 1.6, P); screw(0, 57); }
    }
    end();
  }

  /* 3 · bellows organ */
  function bellows(j, v) {
    const [l, u] = bounds(j), w = u - l, k = variant();
    group(l, 0);
    if (j >= 3) {
      const n = (simple ? [3, 2, 3] : [5, 3, 6])[k], s = w / n;
      repeat(n, i => {
        const t = j - 3 + i / n, h = Math.round([246 - t * 72, 143 + 53 * t, 245 - Math.abs(t - 1) * 110][k]) - K % 11, b = s * .39;
        group(s * (i + .5), 0);
        if (v === 1) for (const d of [-1, 1]) { circle(0, d * 32, b, I, 2, P); circle(0, d * 32, b - 5); }
        else {
          const y = 92 - h;
          path(`M-${r(b)} ${y}h${r(2 * b)}V65L5 92H-5L-${r(b)} 65Z`, I, 2, 1, P);
          rect(-b - 2, y, 2 * b + 4, 7, P, I, 1.6);
          rect(-b * .77, 32, b * 1.54, 16, v === 2 ? HA : P, I, 1.6);
          if (!simple || v === 2) { line(-b + 4, y + 7, -b + 4, 65); line(b - 4, y + 7, b - 4, 65); }
        }
        end();
      });
      rect(0, v === 1 ? -10 : 92, w, v === 1 ? 20 : 11, P, I, 2);
    } else if (j === 1) {
      const n = simple ? 5 : 9 + k * 2, top = v === 1 ? -53 : [-97, -38, -116][k], delta = v === 1 ? 0 : [67, -88, 0][k];
      for (const d of [-1, 1]) rect(d < 0 ? 0 : w - 10, top + (d < 0 ? 0 : delta) - 9, 10, 98 - top - (d < 0 ? 0 : delta), P, I, 2);
      repeat(n, i => {
        const s = (w - 20) / n, x = 10 + i * s, y = top + i * delta / n, b = v === 1 ? 54 : 87;
        path(`M${r(x)} ${r(y)}l${r(s / 2)} -10l${r(s / 2)} ${r(10 + delta / n)}V${b}l-${r(s / 2)} 10l-${r(s / 2)} -10Z`, I, 1.6, 1, P);
        line(x + s / 2, y - 9, x + s / 2, b + 10);
        if (v === 2) line(x, y, x + s, b, I, .8);
      });
      if (!v) line(0, top - 12, w, top + delta - 12, I, 2);
    } else {
      const t = v === 1 ? -70 : j === 2 ? -71 : -36, h = (v === 1 ? 70 : 103) - t;
      rect(0, t, w, h, P, I, 2);
      if (j === 0) {
        if (fitting() === 0) wheel(64, t + h / 2, 51, 6);
        else if (fitting() === 1) { if (v !== 1) { rect(32, -92, 64, 56, P, I, 2); wheel(64, -69, 59, 7); } for (const x of [36, 92]) wheel(x, t + h * .56, 27, 4, true); }
        else for (let i = 0; i < 3; i++) {
          const x = 25 + i * 39;
          if (v === 1) { circle(x, 0, 16, I, 2, P); circle(x, 0, 9); }
          else { const y = -132 + i * 26; rect(x - 12, y, 24, 201 - i * 26, v === 2 ? HA : P, I, 2); for (const b of [y, -20, 52]) rect(x - 15, b, 30, 9, P, I, 2); }
        }
      } else { rect(8, t + 12, w - 16, h - 24, v === 2 ? HA : P, I); for (const y of [t + 32, t + h - 32]) screw(w / 2, y, 9); }
      for (const b of [8, w - 8]) for (const y of [t + 8, t + h - 8]) screw(b, y);
    }
    end();
  }

  /* 4 · valve bridge */
  const pairedValves = j => j > 0 && j < 4 && (variant() === 1 ? j !== 2 : variant() === 2 && j === 2);
  function valves(j, v) {
    const [l, u] = bounds(j), x = (l + u) / 2;
    if (pairedValves(j)) for (const d of [-1, 1]) { group(x + d * (u - l) * .246, v === 1 ? 0 : 43, .58); group(-x, 0); valveBody(j, v); end(); end(); }
    else if ((j === 0 || j === 4) && fitting() === 1) {
      group(x, v === 1 ? 0 : 25);
      if (v !== 1) rect(-54, 18, 108, 60, P, I, 2);
      for (const b of [77, 69, 41, 33]) circle(0, 0, b, I, 2, v === 2 && b === 69 ? HA : P);
      const n = simple ? 12 : 28;
      repeat(n, i => { rotate(i * 360 / n); rect(37, -4, 36, 8, P, I, 1.6); end(); });
      screw(0, 0, 9); end();
    } else if ((j === 0 || j === 4) && fitting() === 2) {
      group(x, 0);
      if (v === 1) for (const b of [76, 63, 38, 12]) circle(0, 0, b, I, 2, P);
      else {
        rect(-25, -142, 50, 245, v === 2 ? HA : P, I, 2);
        for (const y of [-133, -55, 23]) {
          rect(-64, y, 128, 65, P, I, 2, 1, 'rx="18"');
          for (let n = 1; n < (simple ? 4 : 8); n++) line(-62, y + n * (simple ? 16 : 8), 62, y + n * (simple ? 16 : 8));
          for (const a of [-1, 1]) rect(-75, y + (a < 0 ? -2 : 61), 150, 7, P, I, 1.6);
        }
      }
      end();
    } else valveBody(j, v);
  }
  function valveBody(j, v) {
    const [l, u] = bounds(j), x = (l + u) / 2, k = variant(), B = (u - l) * .34;
    group(x, 0);
    if (j === 0 || j === 4) {
      let h = [151, 207, 125][k] + (j === 4 ? 15 : 0); const y = v === 1 ? -69 : 103 - h;
      if (v === 1) h = 138;
      rect(-77, y, 154, h, P, I, 2, 1, 'rx="9"');
      rect(-60, y + 9, 120, h - 18, v === 2 ? HA : P, I, 1.6);
      const n = simple ? 6 : 15;
      repeat(n, i => { const b = y + 17 + i * (h - 34) / (n - 1); line(-60, b, 60, b); });
      for (const d of [-1, 1]) { rect(40 * d - 6, y, 12, h, P, I, 1.6); for (const b of [y + 8, y + h - 8]) screw(40 * d, b); }
    } else if (v === 1) {
      for (const R of [B + 13, B + 8, B, B - 9, 11]) circle(0, 0, R, I, 1.6, P);
      repeat(8, i => { rotate(i * 45); screw(B - 18, 0); end(); });
    } else {
      const y = [-96, -62, -121][k] + K % 13 - (j === 2 ? 31 : 0), neck = [.65, .91, .52][k] * B;
      for (const d of [-1, 1]) {
        group(); S += `<g transform="scale(${d} 1)">`;
        path(`M0 ${y - 12}Q2 ${y} 13 ${y}Q${r(B)} ${y} ${r(B)} ${y + 44}C${r(B)} -10 ${r(neck)} -20 ${r(neck)} 56`, I, 2);
        if (!simple) path(`M18 ${y + 7} Q${r(B - 6)} ${y + 9} ${r(B - 6)} ${y + 49}`, I, 1);
        for (const t of [9, 20]) line(t, y + 37, t, 80, I, 1);
        rect(12, y + 36, 14, 1 - y, v === 2 ? HA : P, I, 1.6);
        end(); end();
      }
      const n = simple ? 4 : 9;
      repeat(n, i => line(-19, y + 48 + (8 - y) * i / n, 19, y + 48 + (8 - y) * i / n));
      rect(-B, 55, 2 * B, 27, P, I, 2); rect(-B - 7, 82, 2 * B + 14, 21, v === 2 ? HA : P, I, 2);
      line(-B, 65, B, 65);
      for (const d of [-1, 1]) screw(d * (B - 8), 92);
    }
    end();
  }

  /* 5 · pin sequencer */
  function sequencer(j, v) {
    const k = variant(), [l, u] = bounds(j), w = u - l;
    group(l, 0);
    if (j === 0) {
      if (v === 1) for (const x of fitting() === 1 ? [62, 178] : [120]) {
        const b = [109, 54, 88][fitting()];
        rect(x - b, -44, b * 2, 88, P, I, 2);
        repeat(simple ? 3 : 7, i => line(x - b, -33 + i * (simple ? 33 : 11), x + b, -33 + i * (simple ? 33 : 11)));
      } else {
        rect(72, 0, 96, 103, P, I, 2);
        if (fitting() === 1) for (const x of [62, 178]) { rect(x - 19, -57, 38, 160, P, I, 2); wheel(x, -54, 57, 5, true); wheel(x, 60, 41, 5, true); }
        else if (fitting() === 2) { wheel(120, 12, 88, 9); rect(107, -125, 26, 125, P, I, 2); wheel(120, -105, 49, 6); }
        else wheel(120, -17, 116, 8);
      }
    } else if (j === 2) {
      const drums = k + 1, pitch = w / drums;
      rect(0, -12, w, 24, P, I, 2);
      repeat(drums, b => {
        group(b * pitch, 0);
        const dw = pitch - (b < drums - 1 ? 18 : 0), h = [[92], [62, 102], [60, 105, 60]][k][b], n = Math.ceil((simple ? 8 : 15 + k * 3) / drums);
        rect(0, -h, dw, h * 2, v === 2 ? HA : P, I, 2);
        if (v === 2) { rect(0, -h + 16, dw, h * 2 - 32, P, I, 2); rect(0, -12, dw, 24, P, I, 2); }
        repeat(n, i => {
          const x = 17 + (dw - 34) * i / (n - 1);
          if (v !== 2) line(x, -h, x, h, I, .8);
          repeat(v === 2 ? 1 : simple ? 3 : 6, t => { const y = v === 2 ? -h : (rnd(K + i * 7 + t) > .53 ? 1 : -1) * Math.round((t + 1) * (h - 9) / (simple ? 3 : 6)); rect(x - 3, y - 3, 6, 6, P, I); });
          if (i % 3 === 0) rect(x - 3, -h - 9, 6, 9, P, I);
        });
        for (const x of [0, dw - 10]) washer(x, 10, h + 5);
        end();
      });
    } else if (j === 4) {
      rect(0, -7, w, 14, P, I, 2);
      const y = v === 1 ? -52 : -92 + k * 24;
      rect(24, y, 16, 104 - y - (v === 1 ? 40 : 0), P, I, 2);
      rect(18, y - 5, 84, 22, P, I, 2, 1, 'rx="9"'); screw(32, y + 6, 7);
      wheel(32, 0, 29, 4);
    } else {
      rect(3, -65, w - 6, v === 1 ? 130 : 168, v === 2 ? HA : P, I, 2);
      for (const y of [-70, 0, 59]) wheel(w / 2, y, w * .46, 5, true);
      if (v !== 1) rect(0, 84, w, 19, P, I, 2);
    }
    end();
  }

  /* 6 · subsonic pulse machine, on its carriage */
  function carriage(v) {
    const wheels = [[[224, 66], [604, 52]], [[167, 42], [356, 42], [592, 42]], [[222, 45], [544, 74]]][fitting()];
    if (v === 1) {
      rect(111, -68, 556, 136, P, I, 2, 1, 'rx="12"');
      for (const [x, R] of wheels) { rect(x - 6, -90, 12, 180, P, I, 2); for (const s of [-1, 1]) { rect(x - R, s * 82 - 10, 2 * R, 20, P, I, 2, 1, 'rx="5"'); line(x - R, s * 82, x + R, s * 82); } }
      return;
    }
    for (const [x, R] of wheels) path(`M${x - 41} 76h82l-41 ${98 - R}Z`, I, 2, 1, HA);
    rect(107, 65, 568, 22, v === 2 ? HA : P, I, 2, 1, 'rx="6"');
    line(108, 73, 675, 73);
    for (const x of [119, 300, 390, 501, 662]) screw(x, 79);
    if (variant() === 0) for (const x of [485, 535]) { rect(x - 6, 1, 12, 31, P, I, 2); rect(x - 12, 20, 24, 7, P, I, 1.6); }
    rect(411, 32, 158, 9, P, I, 2);
    for (const x of [433, 546]) { rect(x - 4, 41, 8, 24, P, I); spring(x, 42, x, 64, 7, 12); }
    for (const [x, R] of wheels) {
      const y = 174 - R;
      if (v === 2) { circle(x, y, R, I, 2, HA); circle(x, y, R - 10, I, 1, P); circle(x, y, 15, I, 2, HA); screw(x, y, 8); }
      else if (simple) { circle(x, y, R, I, 2, P); circle(x, y, R - 10); group(x, y); repeat(6, i => { rotate(i * 60); line(0, 0, R - 10, 0); end(); }); end(); circle(x, y, 10, I, 2, P); }
      else wheel(x, y, R, R < 55 ? 6 : 9);
    }
    line(109, 175, 688, 175, I, .7, .65);
  }
  function chargeDial(v) {
    group(163, v === 1 ? 0 : -139);
    if (v === 1) {
      rect(-42, -14, 84, 28, P, I, 2); rect(-36, -19, 72, 5, P, I);
      repeat(simple ? 5 : 17, i => line(-34 + i * (simple ? 17 : 4.25), -12, -34 + i * (simple ? 17 : 4.25), i % 4 ? -7 : -3, I, 1));
      moving('travel'); path('M-3 10V3L0 -3L3 3V10Z', I, 1, 1, I); end();
      end(); return;
    }
    rect(-8, 34, 16, 46, P, I, 2); rect(-14, 47, 28, 9, P, I, 2);
    gauge(0, 0, 37, 0, 'Charge gauge', 'CHG', 'charge'); end();
  }
  function drum(v) {
    group(339, v === 1 ? 0 : -35);
    if (v === 1) {
      rect(-99, -52, 198, 104, P, I, 2);
      for (const s of [-1, 1]) { rect(-99, s * 52 - 7, 198, 14, P, I, 2); rect(-82, s * 63 - 3, 164, 6, P, I); }
      const n = simple ? 4 : 8;
      repeat(n, i => { const x = -99 + i * 198 / n; path(`M${r(x)} 45l${r(99 / n)} -90l${r(99 / n)} 90`, I, 1.6); for (const d of [-1, 1]) rect(x - 3 + (d < 0 ? 99 / n : 0), d * 52 - 8, 6, 16, P, I); });
    } else {
      for (const b of [99, 93, 76, 71]) circle(0, 0, b, I, b === 99 || b === 76 ? 2 : 1, v === 2 && b === 93 ? HA : P);
      const n = simple ? 8 : 18;
      repeat(n, i => { rotate(360 * i / n); if (!simple) path('M93 0L74 13L87 32', I, 1); if (simple) line(76, 0, 98, 0, I, 1); else screw(93, 0, 4); end(); });
      if (v === 2) { for (const d of [-1, 1]) path(`M${d * 49} -50Q${-d * 20} 0 ${d * 49} 50`, I, 2); rect(-8, -70, 16, 140, HA, I, 2); }
      else for (const d of [-1, 1]) { rotate(35 * d); rect(-3, -34, 6, 84, P, I, 2); oval(0, -40, 10, 14, 2, P); if (!simple) line(-10, -40, 10, -40); end(); }
      circle(0, 0, 8, I, 2, P);
    }
    end();
  }
  function returnBow(v) {
    const k = variant(), n = [2, 1, 3][k];
    if (v === 1) { pipe('M414 0H588', 34, v); for (const x of [450, 530, 561]) rect(x, -22, 9, 44, P, I, 2); return; }
    const y = [-116, -88, -126][k]; let d;
    if (n === 1) d = 'M391 -88H512Q551 -88 551 -50Q551 -12 515 -12H470';
    if (n === 3) d = 'M390 -69Q390 -126 436 -126H530Q566 -126 566 -107Q566 -88 530 -88H481Q451 -88 451 -69Q451 -50 481 -50H530Q567 -50 567 -31Q567 -12 530 -12H485';
    if (n === 2) d = 'M388 -67Q388 -116 432 -116H545a26 26 0 0 1 0 52H480a26 26 0 0 0 0 52H588';
    if (n !== 2) d += 'q-21 0 -21 19q0 18 21 18H562Q580 25 580 6V-12H588';
    pipe(d, [34, 37, 25][k], v);
    if (!simple) { const w = [34, 37, 25][k]; if (n === 1) flange(391, -88, false, w); else flange(n === 3 ? 390 : 388, n === 3 ? -69 : -67, true, w); flange(586, -12, false, w); }
    if (k === 1) { rect(473, -133, 19, 45, P, I, 2); oval(482, -132, 34, 22, 2, v === 2 ? HA : P); }
    if (!simple) for (const x of (k === 1 ? [505] : [491, 528])) { const b = [19, 20, 14][k]; rect(x - 4, y - b, 8, b * 2, P, I, 1.6); rect(x - 4, -12 - b, 8, b * 2, P, I, 1.6); }
  }
  const bellProfile = v => { const k = variant(), twin = k === 2 && v !== 1;
    return { twin, B: [151, 109, 64][k], len: k === 2 ? 192 : 188, angle: v === 1 ? 0 : [-12, -24, -6][k], a1: [105, 47, 131][k], a2: [153, 128, 172][k], t: twin ? 13 : 20 }; };
  function projectorBell(v) {
    const { twin, B, len, angle, a1, a2, t } = bellProfile(v);
    if (twin) pipe('M657 -88Q636 -88 636 -67V37Q636 58 657 58', 28, v);
    for (const d of twin ? [-1, 1] : [0]) {
      const y = v === 1 ? 0 : twin ? -15 + d * 73 : -12;
      group(656, y); rotate(angle);
      const rib = (p, inset = 0) => `M0 ${r(p * (t - inset))}C${a1} ${r(p * (t - inset))} ${a2} ${r(p * (B * .42 - inset))} ${len} ${r(p * (B - inset))}`;
      for (const s of [-1, 1]) {
        if (v === 2) { path(rib(s) + `v${-s * 8}C${a2} ${r(s * (B * .42 - 8))} ${a1} ${s * (t - 8)} 0 ${s * (t - 8)}Z`, I, 2, 1, HA); rect(len - 4, s * B - 8, 14, 16, P, I, 2); }
        else { const n = simple ? 3 : twin ? 5 : 9; repeat(n, i => path(rib(s * Math.cos(i / n * Math.PI / 2)), I, i ? 1 : 2)); }
      }
      if (v !== 2) {
        line(0, 0, len, 0, I, .8);
        for (const q of simple ? [.57] : [.21, .26, .56, .59, .82, .94]) {
          const u = 1 - q, x = 3 * a1 * u * u * q + 3 * a2 * u * q * q + len * q ** 3, h = t * u ** 3 + 3 * t * u * u * q + B * 1.26 * u * q * q + B * q ** 3;
          line(x, -h, x, h, I, 1);
        }
        if (v === 1) { washer(len - 4, 13, B + 4); if (!simple) washer(len + 10, 5, B + 1); }
        else { const rx = twin ? 12 : 22; oval(len, 0, rx, B + 4, 2, P); oval(len + 6, 0, rx, B + 4, 2, P); oval(len + 7, 0, rx - 5, B - 6, 1.6); if (!simple) oval(len + 10, 0, rx - 9, B - 15, .8); }
      }
      washer(-6, 13, t + 4); end(); end();
    }
  }
  function projector(j, v) {
    const k = fitting();
    if (j === 0) {
      group(0, v === 1 ? 0 : -12);
      if (k === 1 && v === 1) { rect(104, -29, 126, 58, P, I, 2); rect(157, -55, 18, 110, P, I, 2); }
      else if (k === 1) { rect(127, 0, 62, 77, P, I, 2); wheel(166, 0, 63, 7); }
      else {
        const n = simple ? 6 : 10;
        repeat(n, i => {
          const x = 110 + 118 * i / n, w = 118 / n, h = v === 1 ? 43 : k === 2 ? 31 + i * 27 / (n - 1) : 57 - i * 18 / (n - 1);
          path(`M${r(x)} ${r(-h)}l${r(w / 2)} -9l${r(w / 2)} 9V${r(h)}l-${r(w / 2)} 9l-${r(w / 2)} -9Z`, I, 1.6, 1, v === 2 ? HA : P);
          if (!simple) line(x + w / 2, -h - 9, x + w / 2, h + 9, I, .8);
        });
      }
      for (const x of [100, 228]) washer(x, 10, v === 1 ? 62 : 76);
      end(); chargeDial(v);
    } else if (j === 1) drum(v);
    else if (j === 2) returnBow(v);
    else if (j === 3) {
      if (v === 1) { rect(598, -75, 38, 150, P, I, 2); for (const s of [-1, 1]) rect(588, s * 61 - 9, 58, 18, P, I, 2); }
      else { path('M588 65L608 -15H626L646 65Z', I, 2, 1, v === 2 ? HA : P); rect(606, 20, 20, 45, P, I, 2); repeat(simple ? 4 : 8, i => line(604, 25 + i * (simple ? 9 : 5), 628, 20 + i * (simple ? 9 : 5))); rect(587, 54, 59, 6, P, I, 2); }
      group(0, v === 1 ? 0 : -12); washer(584, 72, 21); washer(585, 9, 27);
      if (v !== 1) { circle(617, 0, 30, I, 2, P); circle(617, 0, 23); screw(617, 0, 12); }
      end();
    } else projectorBell(v);
  }
  function projectorPoint(j, v, n) {
    const k = variant();
    if (v === 1) { const xs = [[110, 162, 200, 232], [256, 311, 376, 421], [450, 481, 531, 565], [590, 610, 627, 649], [660, 720, 803, 847]]; return [xs[j][n], j === 2 ? 0 : [-8, 0, 7, -10][n]]; }
    if (j === 0) return [[105, -39], [163, -139], [185, -12], [233, 5]][n];
    if (j === 1) return [[268, -67], [312, -115], [362, -35], [420, 9]][n];
    if (j === 2) return [[451, [-116, -88, -126][k]], [498, [-116, -88, -126][k]], [531, [-64, -12, -50][k]], [570, k === 0 ? -90 : 25]][n];
    if (j === 3) return [[590, -18], [617, -12], [622, 45], [648, -17]][n];
    const { twin, B, len, angle, a1, a2, t } = bellProfile(v), q = [0, .29, .62, .94][n], u = 1 - q, th = angle * Math.PI / 180;
    const x = 3 * a1 * u * u * q + 3 * a2 * u * q * q + len * q ** 3, y = -(t * u ** 3 + 3 * t * u * u * q + B * 1.26 * u * q * q + B * q ** 3);
    return [656 + x * Math.cos(th) - y * Math.sin(th), (twin ? -88 : -12) + x * Math.sin(th) + y * Math.cos(th)];
  }

  /* the names of the stations, for their letters and the legend */
  const STN = { horn: ['Driver coil', 'Cooling fins', 'Resonance chamber', 'Throat', 'Exponential horn'], loop: ['Supply reel', 'Capstan', 'Head block', 'Tension roller', 'Take-up reel'],
    fork: ['Low fork', 'Second fork', 'Middle fork', 'Fourth fork', 'High fork'], bellows: ['Blower', 'Bellows', 'Wind chest', 'Bass pipes', 'Treble pipes'],
    valve: ['Mains transformer', 'Input valve', 'Driver valve', 'Output valve', 'Output transformer'], pin: ['Flywheel', 'Gear column', 'Pin drum', 'Idler column', 'Striker arm'],
    subsonic: ['Charger stack', 'Pressure drum', 'Return bow', 'Throat valve', 'Projector bell'] };
  /* what a station carries besides its body: its letter, and per machine a gauge, a spring, a scale, rivets, an angle or a radius */
  function extras(j, v) {
    const [tx, ty] = fam === 6 && j === 0 ? [170, v === 1 ? 0 : 10] : target(j, v);
    /* where a station's letter stands, when the usual place (below left) would sit on a line: the drum's ring, the throat valve's
       stand, the horn's fins and bell, a valve's glass */
    const [ox, oy, lx, ly] = { '6:1': [-4, -6, -46, -34], '6:3': [10, 2, 46, 40], '0:0': [0, 10, -44, -48], '0:1': [0, 30, -14, 112], '0:2': [-24, -8, -40, -30],
      '0:3': [0, 20, 6, 70], '0:4': [0, 0, -60, -70], '4:1': [0, 0, -62, -20], '4:2': [0, 0, -62, -20], '4:3': [0, 0, -62, -20] }[fam + ':' + j] || [0, 14, -18, 26];
    part(tx + ox, ty + oy, STN[TYPES[fam]][j], lx, ly);
    if (v === 1) return;
    const k = variant(), [l, u] = bounds(j), m = (l + u) / 2;
    if (fam === 0) {
      if (j === 2) { const top = 65 + K % 19 + 8; gauge(432, -160, 31, 160 - 31 - top, 'Pressure gauge', 'kPa'); }
      if (j === 4 && v === 0) { const c = k === 1 ? -67 : 0, tilt = k === 2 ? -10 : 0, a = Math.atan2([122, 61, 114][k] - 27, 257) / deg; angle(603, c, 150, tilt, tilt - a, Math.round(a) + '°'); }
    } else if (fam === 1) {
      if (j === 2 && v === 0) gauge(m, 62, 18, 0, 'Tension gauge');
    } else if (fam === 2) {
      const x = 186 + j * 152, b = [39, 48, 33][k], t = 16 + k * 3, B = b + t / 2, h = [[240, 207, 181, 160, 142], [163, 213, 250, 213, 163], [146, 168, 196, 216, 240]][k][j], y = 96 - h + Math.round(rnd(K + j) * 7);
      compass(x, 0, B, 130, j === 2);
      S += simple ? '' : `<path class="c" d="M${x} ${y - 16}V104"/>`;
      if (!simple) for (let yy = y + 64, i = 0; yy > 4; yy -= 6, i++) line(x + B, yy, x + B + (i % 5 ? 4 : 9), yy, I, .7);   // the tuning scale on the outer tine
      if (j === 4 && !narrow) note(x + B + 12, y + 70, 'Hz', 10, 'start');
    } else if (fam === 3) {
      if (j === 2) { gauge(488, -126, 30, 25, 'Wind gauge', 'mm'); rivets(456, 520, -65, 8); rivets(456, 520, 97, 8); }
      if (j === 1 && v === 0) { const delta = [67, -88, 0][k], top = [-97, -38, -116][k]; angle(228, top - 12, 64, 0, Math.atan2(delta, 220) / deg, Math.abs(Math.round(Math.atan2(delta, 220) / deg)) + '°'); }
    } else if (fam === 4) {
      if ((j === 0 || j === 4) && fitting() === 0 && !pairedValves(j)) { const h = [151, 207, 125][k] + (j === 4 ? 15 : 0), y = 103 - h;
        rivets(m - 70, m + 70, y + 4.5, 10); if (j === 0) gauge(m, y - 42, 22, 20, 'Plate voltmeter', 'V'); }
      if (j > 0 && j < 4 && !pairedValves(j)) { const y = [-96, -62, -121][k] + K % 13 - (j === 2 ? 31 : 0);
        S += simple ? '' : `<path class="c" d="M${r(m)} ${y - 24}V104"/>`;
        spring(m, y + 14, m, y + 42, 7, 4); if (j === 2) part(m + 4, y + 28, 'Getter spring', 22, -14); }
    } else if (fam === 5) {
      if (j === 4) { const y = -92 + k * 24; spring(l + 62, y + 17, l + 62, -7, 7, 6); part(l + 68, (y + 10) / 2, 'Return spring', 18, -10); }
    } else if (fam === 6) {
      if (j === 1) compass(339, -35, 99, 35);
      if (j === 4 && v === 0) { const { twin, angle: a } = bellProfile(v); if (!twin) angle(656, -12, 128, 0, a, -a + '°'); }
      if (j === 2) part(433, 41, 'Spring mount', 20, 22);
    }
  }
  /* the frame's construction: the chain of the stations' lengths with its extension lines, the floor it stands on hatched and
     the centre line's height over it; in plan, where the section is cut (A–A) */
  function construction(v) {
    if (simple) return;
    const s = spans[fam], fl = v === 1 ? (fam === 0 ? 94 : 90) : fam === 0 ? 120 : fam === 6 ? 175 : 141, y = fl + (fam === 6 ? 15 : 18);
    hair(s.map(x => `M${x} ${fl + 4}V${y + 5}`).join(''));
    for (let i = 0; i < 5; i++) dim(s[i], s[i + 1], y, String(s[i + 1] - s[i]));
    if (v === 1) {
      for (const [x, d] of [[s[0] - 30, -1], [s[5] + 30, 1]]) {
        S += `<path class="o" d="M${x} 0H${x - d * 22}M${x} 0V22"/>`; arrow(x, 24, 90); note(x, 44, 'A', 14);
      }
      return;
    }
    let d = ''; for (let x = s[0] - 20; x < s[5] + 20; x += 12) d += `M${x} ${fl}l-7 8`;
    S += `<path class="f" d="M${s[0] - 24} ${fl}H${s[5] + 24}${d}"/>`;
    hair(`M${s[0] - 46} ${fl}H${s[0] - 24}M${s[0] - 46} 0H${s[0] - 20}`);
    dimV(s[0] - 40, 0, fl, String(fl));
  }
  const component = (j, v, isolated) => [horn, reels, forks, bellows, valves, sequencer, projector][fam](j, v, isolated);
  function frame(v) {   // what the stations stand on: it is there from the start, and inks as the release is heard
    if (fam === 6) carriage(v); else stand(v);
    if (fam === 1) tapeRun(v);
    if (fam === 5) rect(200, -9, 645, 18, P, I, 2);
    if (fam !== 6 && v !== 1) rivets(fam === 0 ? 171 : 103, fam === 0 ? 546 : 877, fam === 0 ? 110 : 115, 14);
    construction(v);
  }
  /* where a station's balloon points (a point on its body, in its own place) */
  function hornPoint(x, y, v) {
    if (v === 1) return [x, y];
    if (variant() === 1) return [x, y - 67];
    if (variant() !== 2) return [x, y];
    const t = -Math.PI / 18; return [603 + (x - 603) * Math.cos(t) - y * Math.sin(t), (x - 603) * Math.sin(t) + y * Math.cos(t)];
  }
  function target(j, v) {
    const [l, u] = bounds(j), m = (l + u) / 2, f = fam;
    if (f === 6) return projectorPoint(j, v, j === 4 ? 2 : 1);
    if (f === 4 && pairedValves(j)) return [m - (u - l) * .246, v === 1 ? 0 : 24];
    if (f === 5 && j === 0 && fitting() === 1) return [162, v === 1 ? 0 : -54];
    if (f === 5 && j === 2 && variant() === 1) return [m, 0];
    if (f === 0 && j === 4) return hornPoint(867, -38, v);
    if (v === 1) return [f === 2 ? m - [39, 48, 33][variant()] : j === 4 && f === 5 ? 784 : m, -34];
    if (f === 0) return [[160, -32], [266, -54], [415, -45], [553, -27], [830, -49]][j];
    if (f === 1) { if (j === 0 || j === 4) { const [y, R] = spools(j)[0]; return [m, y - R * .54]; } return [m, j === 2 ? [0, -65, -16][fitting()] : 18]; }
    if (f === 2) return [m - [39, 48, 33][variant()], -30];
    if (f === 3) return [m, [-11, -27, -34, -23, -58][j]];
    if (f === 4) return [m, j === 0 || j === 4 ? 0 : -38];
    return [j === 4 ? 784 : m, [-70, -66, variant() === 1 ? 0 : -69, -67, -28][j]];
  }
  const SINGLE = [2, 0, 2, 3, 2, 2, 1];   // the station a single builds, per machine

  /* the drawing of one machine in one view, as strings: its frame and its five stations (cached) */
  const cache = new Map();
  function build(k, v, simpler) {
    const sig = [k, L.key, v, simpler].join(':');
    if (cache.has(sig)) return cache.get(sig);
    fam = TYPES.indexOf(k); K = L.key; narrow = simpler; simple = false;
    const vv = { elev: 0, plan: 1, section: 2 }[v];
    const m = { sig, k, frame: capture(() => frame(vv)), st: [], parts: [], single: [], sparts: [], at: [0, 1, 2, 3, 4].map(j => target(j, vv)),
      x0: 95, x1: fam === 6 ? 902 : 885, one: SINGLE[fam] };
    nth = 0;
    for (const j of [0, 1, 2, 3, 4]) { parts = []; m.st.push(capture(() => { component(j, vv, false); extras(j, vv); })); m.parts.push(parts); }
    for (const j of [0, 1, 2, 3, 4]) { nth = 0; parts = []; m.single.push(capture(() => { S += '<g class="bp-cmp">'; component(j, vv, true); S += '</g><g class="bp-ex">'; extras(j, vv); S += '</g>'; })); m.sparts.push(parts); }
    if (cache.size > 12) cache.clear();
    cache.set(sig, m); return m;
  }

  /* ------------------------------------------------------------ the release that builds it */
  const box = () => $('.feat') || $('[data-part~="release"]');
  /* the track rows (a long list on the home page may skip some: a row's own number says which track it is) */
  const rows = () => { const b = box(); return b ? $$('.tracks .row', b).filter(x => !x.classList.contains('gap')) : []; };
  const numOf = (row, i) => { const v = parseInt(row.querySelector(':scope > .n')?.textContent, 10); return v > 0 ? v - 1 : i; };
  /* which tracks build a station: up to five tracks, each one or two stations; past five, the stations are assemblies */
  const tracksOf = (j, count) => count >= 5 ? Array.from({ length: count }, (_, i) => i).filter(i => Math.min(4, Math.floor(i * 5 / count)) === j) : [Math.floor(j * count / 5)];
  const stationOf = (i, count) => count >= 5 ? Math.min(4, Math.floor(i * 5 / count)) : Math.ceil(i * 5 / count);   // a track's first station
  /* what was heard on this visit, per release: how far each track has come (0–1); in this page's memory, nothing stored */
  const heard = new Map();
  const heardOf = rel => { if (!heard.has(rel)) heard.set(rel, []); return heard.get(rel); };

  let uid = 0, view = 'elev';
  function figure() {
    const id = ++uid;
    const el = L.el('figure.bp-fig', { 'data-view': view },
      L.el('div.bp-tabs', { role: 'group', 'aria-label': 'Views of the drawing' }, ...[['elev', '01 Elevation'], ['plan', '02 Plan'], ['section', '03 Section']].map(([v, t]) =>
        L.el('button.bp-tab', { type: 'button', 'data-v': v, 'aria-pressed': String(v === view), onclick: () => { view = v; draw(true); } }, t))),
      L.el('div.bp-draw', { html: `<svg class="lk-art" viewBox="0 0 ${W} ${H}" aria-hidden="true" focusable="false" style="--hatch:url(#bp-h${id})"><defs>
        <pattern id="bp-h${id}" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path class="f" d="M0 0V7"/></pattern>
        ${[0, 1, 2, 3, 4, 'f'].map(j => `<clipPath id="bp-c${id}-${j}"><rect class="bp-cr" x="0" y="-400" width="0" height="800"/></clipPath>`).join('')}</defs>
        <g class="bp-m"></g><g class="bp-over"></g></svg>` }),
      L.el('figcaption.bp-cap', {}, L.el('span.bp-fn'), L.el('span.bp-ty')), L.el('ol.bp-leg', { 'aria-label': 'Parts' }));
    el.dataset.id = id; return el;
  }
  /* one layer twice: faint (the construction drawing) and inked, the ink cut off where the clip ends */
  const layer = (body, id, j) => `<g class="bp-gh">${body}</g><g class="bp-in" clip-path="url(#bp-c${id}-${j})">${body}</g>`;

  let lastSig = '', D = null;   // D: what the figure holds now (for tick)
  function draw(force) {
    const fig = $('[data-look-own="bp-figure"]'); if (!fig) return;
    const rs = rows(), count = rs.length ? Math.max(rs.length, ...rs.map(numOf).map(x => x + 1)) : 5;
    const on = rs.find(x => x.classList.contains('on')), onI = on ? numOf(on, rs.indexOf(on)) : -1;
    const simpler = (fig.clientWidth || 800) < 500, k = kind(), m = build(k, view, simpler);
    const sig = [m.sig, count, onI].join(':');
    if (sig === lastSig && !force) return tick(L.now());
    rs.forEach((x, i) => { const t = numOf(x, i); for (const e of [x, x.querySelector(':scope > .n')].filter(Boolean)) if (count > 5) e.dataset.bpAs = 'ABCDE'[stationOf(t, count)]; else delete e.dataset.bpAs; });
    lastSig = sig; fig.dataset.view = view;
    $$('.bp-tab', fig).forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === view)));
    const id = fig.dataset.id, g = $('.bp-m', fig), one = count === 1;
    if (one) {
      /* a single: one station alone, larger, its pieces pulled apart around it */
      g.innerHTML = `<g class="bp-one"><g class="bp-pieces">${m.single[m.one]}</g></g>`;
      const pieces = $('.bp-pieces', g), bb = pieces.getBBox(), z = Math.min(2.4, 640 / bb.width, 300 / bb.height);
      const cx = bb.x + bb.width / 2, cy = bb.y + bb.height / 2;
      $('.bp-one', g).setAttribute('transform', `translate(${r(W / 2)} ${r(258)}) scale(${r(z)}) translate(${r(-cx)} ${r(-cy)})`);
      /* the pieces: the station's drawing below the groups that only place it */
      let kids = [...$('.bp-cmp', pieces).children];
      while (kids.length === 1 && kids[0].tagName === 'g' && kids[0].children.length) kids = [...kids[0].children];
      const pb = kids[0].parentNode.getBBox(), qx = pb.x + pb.width / 2, qy = pb.y + pb.height / 2;
      if ($('.bp-ex', pieces).children.length) kids.push($('.bp-ex', pieces));
      D = { one: true, fig, m, z, cx, cy, pieces: kids.map((el, i) => { const b = el.getBBox(), px = b.x + b.width / 2 - qx, py = b.y + b.height / 2 - qy, far = Math.hypot(px, py);
        const out = far > 6 ? [px / far * (10 + far * .2), py / far * (10 + far * .2)] : [0, i % 2 ? -20 : 20];
        el.classList.add('bp-piece'); return { el, out, at: i / kids.length, shown: '' }; }),
        x0: W / 2 - bb.width * z / 2, x1: W / 2 + bb.width * z / 2, anchors: [[W / 2 + (m.at[m.one][0] - cx) * z, 258 + (m.at[m.one][1] - cy) * z]] };
    } else {
      g.innerHTML = `<g transform="translate(0 ${OY})"><g class="bp-frame">${layer(m.frame, id, 'f')}</g>`
        + m.st.map((s, j) => `<g class="bp-st" data-j="${j}">${layer(s, id, j)}</g>`).join('')
        + `<path class="c" d="M${m.x0 - 15} 0H${m.x1 + 15}"/></g>`;
      /* each station's drawn extent, for its clip (measured once: a bell or a wheel reaches past the station's span) */
      const ext = [0, 1, 2, 3, 4].map(j => { const b = $(`.bp-st[data-j="${j}"] .bp-gh`, g).getBBox(); return [b.x - 4, b.x + b.width + 4]; });
      const fb = $('.bp-frame .bp-gh', g).getBBox();
      D = { one: false, fig, m, ext, fext: [fb.x - 4, fb.x + fb.width + 4], els: [0, 1, 2, 3, 4].map(j => ({ g: $(`.bp-st[data-j="${j}"]`, g), cr: $(`#bp-c${id}-${j} rect`, fig), shown: '' })),
        fcr: $(`#bp-c${id}-f rect`, fig), fshown: '', anchors: m.at.map(([x, y]) => [x, y + OY]), x0: m.x0, x1: m.x1 };
      for (const j of [0, 1, 2, 3, 4]) D.els[j].cr.setAttribute('x', r(ext[j][0]));
      D.fcr.setAttribute('x', r(D.fext[0]));
    }
    if (simpler) {
      const solid = $$('.bp-gh :is(path, rect, circle, ellipse):not(.x):not(.c)', g).map(e => e.getBoundingClientRect()).filter(b => b.width || b.height);
      const on = t => { const b = t.getBoundingClientRect(); return solid.some(q => q.left < b.right - 1 && q.right > b.left + 1 && q.top < b.bottom - 1 && q.bottom > b.top + 1); };
      const hit = new Set($$('.bp-gh text.bp-r', g).filter(on).map(t => t.getAttribute('x') + ',' + t.getAttribute('y')));
      for (const t of $$('text.bp-r', g)) if (hit.has(t.getAttribute('x') + ',' + t.getAttribute('y'))) t.setAttribute('display', 'none');
    }
    D.count = count; D.onI = onI; D.onSt = onI < 0 ? -1 : one ? 0 : count >= 5 ? stationOf(onI, count) : stationOf(onI, count);
    $('.bp-over', fig).innerHTML = balloons(D) + `<g class="bp-dim"><path class="l" d=""/><text text-anchor="middle"></text></g><g class="bp-pen"><path class="c" d=""/><path class="bp-tip" d=""/></g>`;
    D.leaders = $$('.bp-bal', fig).map(b => ({ path: $('path', b), dot: $('circle', b), bx: +b.dataset.bx }));
    $('.bp-fn', fig).textContent = `Fig. ${{ elev: '01', plan: '02', section: '03' }[view]}`;
    $('.bp-ty', fig).textContent = `${NAMES[m.k]}, ${{ elev: 'elevation', plan: 'plan', section: 'section A–A' }[view]}`;
    const leg = $('.bp-leg', fig), names = simpler ? [] : one ? m.sparts[m.one] : m.parts.flat();   // the letters' legend (a narrow figure has no letters)
    leg.replaceChildren(...names.map((n, i) => L.el('li', {}, L.el('i', {}, String.fromCharCode(97 + i)), ' ' + n))); leg.hidden = !names.length;
    shown = ''; tick(L.now());
  }
  /* the balloons: one per track up to five (a track of a short release points to its first station), else A–E */
  function balloons(d) {
    const many = d.count > 5, list = d.one ? [0] : many ? [0, 1, 2, 3, 4] : Array.from({ length: d.count }, (_, i) => stationOf(i, d.count));
    return list.map((st, b) => {
      const [ax, ay] = d.anchors[d.one ? 0 : st], bx = list.length === 1 ? Math.min(900, ax + 140) : 120 + b * 760 / (list.length - 1), by = 34;
      const lit = d.one ? d.onI >= 0 : many ? d.onSt === b : d.onI === b;
      return `<g class="bp-bal${lit ? ' on' : ''}" data-st="${d.one ? 0 : st}" data-bx="${r(bx)}"><path class="l" d="M${r(bx)} ${by + 16}L${r(bx)} ${by + 34}L${r(ax)} ${r(ay)}"/><circle class="d" cx="${r(ax)}" cy="${r(ay)}" r="3"/>`
        + `<circle class="d p" cx="${r(bx)}" cy="${by}" r="15"/><text x="${r(bx)}" y="${by + 5}" text-anchor="middle">${many ? 'ABCDE'[b] : b + 1}</text></g>`;
    }).join('');
  }

  /* the music moved. Each station: how much of its tracks was heard decides where it stands (it travels in over the first
     quarter) and how far it is inked; the frame inks with the whole release. Writes only what changed */
  const ease = t => 1 - (1 - t) ** 3;
  let shown = '';
  function tick(now) {
    if (!D || !D.fig.isConnected) return;
    /* how loud it is (base.js: level, level_slow; 0 when paused or without a waveform): the gauges' needles and the horn's
       bell. Only transforms, and only when the value moved a step; still with calm motion */
    const lv = L.reduced.matches || !now.playing ? 0 : Math.min(1, .6 * (now.level || 0) + .4 * (now.level_slow || 0)), ls = String(r(lv));
    if (ls !== D.lv) { D.lv = ls;
      for (const mv of $$('.bp-mv[data-mv="level"]', D.fig)) mv.setAttribute('transform', `rotate(${r(-120 + 240 * lv)})`);
      for (const mv of $$('.bp-mv[data-mv="horn"]', D.fig)) mv.setAttribute('transform', `scale(1 ${(1 + .06 * lv).toFixed(3)})`); }
    const still = L.reduced.matches, started = !!now.title && now.dur > 0 && D.onI >= 0, p = Math.min(1, Math.max(0, now.p || 0));
    const h = heardOf(now.release ?? 'x');
    if (started) h[D.onI] = Math.max(h[D.onI] || 0, p);
    const of = i => { const v = h[i] || 0; return still ? (v > 0 ? 1 : 0) : v > .97 ? 1 : v; };   // calm: a track begun is a station in place
    if (D.one) {
      const f = of(D.onI >= 0 ? D.onI : 0);
      for (const pc of D.pieces) {
        const t = still ? (f > 0 ? 1 : 0) : Math.min(1, Math.max(0, (f - pc.at) * D.pieces.length * 1.6)), e = ease(t), s = `${r(e)}`;
        if (s === pc.shown) continue; pc.shown = s;
        pc.el.setAttribute('transform', `translate(${r(pc.out[0] * (1 - e))} ${r(pc.out[1] * (1 - e))})`);
        pc.el.classList.toggle('bp-set', e >= 1);
      }
    } else {
      let total = 0;
      for (let j = 0; j < 5; j++) {
        const tr = tracksOf(j, D.count), el = D.els[j];
        let f, first;
        if (D.count >= 5) { f = tr.reduce((a, i) => a + of(i), 0) / tr.length; first = Math.max(...tr.map(of)); }
        else {   // a track of a short release builds two or three stations: they travel in together and are inked one after the other
          const mine = [0, 1, 2, 3, 4].filter(s => tracksOf(s, D.count)[0] === tr[0]), tf = of(tr[0]);
          first = tf; f = Math.min(1, Math.max(0, tf * mine.length - mine.indexOf(j)));
        }
        const move = still ? (first > 0 ? 1 : 0) : ease(Math.min(1, first / .25)), dx = (j - 2) * SPREAD * (1 - move), [a, b] = D.ext[j], wd = still ? (f > 0 ? b - a : 0) : (b - a) * f;
        const s = `${r(dx)}|${Math.round(wd)}|${move >= 1}`; el.dx = dx; el.edge = a + wd + dx;
        if (s !== el.shown) { el.shown = s; el.g.setAttribute('transform', `translate(${r(dx)} 0)`); el.cr.setAttribute('width', Math.round(wd)); el.g.dataset.place = move >= 1 ? 'in' : 'apart'; }
      }
      for (let i = 0; i < D.count; i++) total += of(i);
      const fw = Math.round((D.fext[1] - D.fext[0]) * total / D.count);
      if (String(fw) !== D.fshown) { D.fshown = String(fw); D.fcr.setAttribute('width', fw); }
      /* the balloons' leaders follow their stations */
      for (const l of D.leaders) { const st = +l.path.parentNode.dataset.st, [ax, ay] = D.anchors[st], x = ax + D.els[st].dx;
        if (l.x !== x) { l.x = x; l.path.setAttribute('d', `M${l.bx} 50L${l.bx} 68L${r(x)} ${r(ay)}`); l.dot.setAttribute('cx', r(x)); } }
    }
    /* the dimension under the machine: the time played, or the machine's length at rest; the pen at the playing station's ink */
    const sig = `${started}|${still}|${started ? fmt(now.t) : ''}|${Math.round(p * 400)}`;
    if (sig === shown) return; shown = sig;
    const fig = D.fig, y = 516, x0 = D.x0, e = started ? x0 + (D.x1 - x0) * (still ? Math.floor(now.t) / now.dur : p) : D.x1;
    const dim = $('.bp-dim', fig), t = $('text', dim);
    $('path', dim).setAttribute('d', `M${r(x0)} ${y}H${r(e)}M${r(x0)} ${y - 9}V${y + 9}M${r(e)} ${y - 9}V${y + 9}`);
    t.setAttribute('x', r(Math.max(x0 + 40, (x0 + e) / 2))); t.setAttribute('y', y - 8);
    t.textContent = started ? fmt(now.t) : D.one ? '' : String(Math.round(D.x1 - x0));
    fig.classList.toggle('bp-going', started && !still);
    const pen = $('.bp-pen', fig), going = started && !still && !D.one;
    pen.style.display = going ? '' : 'none';
    if (going) { const px = D.els[D.onSt].edge; $('.c', pen).setAttribute('d', `M${r(px)} 74V${H - 50}`); $('.bp-tip', pen).setAttribute('d', `M${r(px - 7)} 66h14l-7 10z`); }
    for (const mv of $$('.bp-mv:is([data-mv="charge"], [data-mv="travel"])', fig)) mv.setAttribute('transform', mv.dataset.mv === 'charge' ? `rotate(${r(-120 + 240 * (started ? p : 0))})` : `translate(${r(68 * (started ? p : 0) - 34)} 0)`);
  }

  /* ------------------------------------------------------------ the sheet: border, grid references, registration marks */
  function sheet() {
    const old = $('[data-look-own="bp-sheet"]');
    const el = old || L.el('div.bp-sheet', { 'aria-hidden': 'true' });
    const w = innerWidth, h = innerHeight, m = w < 600 ? 7 : 12, cols = w < 600 ? 4 : 8, rws = Math.max(3, Math.round(h / (w < 600 ? 160 : 180)));
    let s = `<svg class="lk-art" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect class="d" x="${m}" y="${m}" width="${w - 2 * m}" height="${h - 2 * m}"/>`;
    for (let i = 0; i <= cols; i++) { const x = m + (w - 2 * m) * i / cols; if (i && i < cols) s += `<path class="f" d="M${r(x)} 0V${m}M${r(x)} ${h - m}V${h}"/>`;
      if (i < cols) { const cx = m + (w - 2 * m) * (i + .5) / cols; s += `<text x="${r(cx)}" y="${m - 2.5}" text-anchor="middle">${'ABCDEFGH'[i]}</text>`; } }
    for (let i = 0; i <= rws; i++) { const y = m + (h - 2 * m) * i / rws; if (i && i < rws) s += `<path class="f" d="M0 ${r(y)}H${m}M${w - m} ${r(y)}H${w}"/>`;
      if (i < rws) { const cy = m + (h - 2 * m) * (i + .5) / rws; s += `<text x="${m / 2}" y="${r(cy + 3)}" text-anchor="middle">${i + 1}</text><text x="${w - m / 2}" y="${r(cy + 3)}" text-anchor="middle">${i + 1}</text>`; } }
    for (const [x, y] of [[m, m], [w - m, m], [m, h - m], [w - m, h - m]]) s += `<circle class="f" cx="${x}" cy="${y}" r="${m * .45}"/><path class="f" d="M${x - m * .8} ${y}h${m * 1.6}M${x} ${y - m * .8}v${m * 1.6}"/>`;
    el.innerHTML = s + '</svg>';
    L.own('bp-sheet', el, document.body, 'append');
  }

  let resized = 0;
  addEventListener('resize', () => { cancelAnimationFrame(resized); resized = requestAnimationFrame(() => { sheet(); draw(); }); });
  L.use({
    view(where) {
      sheet();
      const app = document.getElementById('app'); if (!app || where === 'admin') return;
      let place = null;
      if (where === 'home') { const feat = $('.feat'); place = feat ? [feat, 'prepend'] : $('[data-part~="hero"]') ? [$('[data-part~="hero"]'), 'append'] : null; }
      else if (where === 'release') { const main = $('[data-part~="main"]'); if (main && $('.tracks', main)) place = [main, 'prepend']; }
      if (!place) { $('[data-look-own="bp-figure"]')?.remove(); D = null; return; }
      const fig = $('[data-look-own="bp-figure"]') || figure();
      L.own('bp-figure', fig, place[0], place[1]);
      if (fig.parentNode !== place[0]) place[0][place[1]](fig);
      lastSig = ''; draw(true);
    },
    tick() { draw(); },   // draw() ends in tick(), which writes only what changed
    theme() { lastSig = ''; draw(true); },
  });
})();
