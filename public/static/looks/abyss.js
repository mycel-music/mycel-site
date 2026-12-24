/* Abyss (static/look.js, DESIGNS.abyss; abyss.css arranges the page). Deep water, and one creature of light of the artist's
   own that carries the songs of the release that leads. The key deals one of eleven species (medusa, comb jelly,
   siphonophore, sea pen, radiolarian, anglerfish, vampire squid, glass squid, dumbo octopus, salp chain, tube worms) and
   grows an individual of it, the same on every visit; the artist may pick the species instead (Admin → Look, look_species).

   The creature is grown once per key, species, colours and size: grains of light exposed onto two plates (the body, and
   the trailing parts that move apart from it), blurred into a halo and kept as two pictures. Growing takes a tenth of a
   second or more, so it happens in a worker beside the page (here only if a worker cannot start). Each frame then draws
   the two plates under a moving transform and a few hundred live particles over them.

   The songs: the page's own track list stays the list (its rows play, buy and share as always; nothing is copied or taken
   away). The creature points at it:
     a short release (up to five songs) on a wide figure: each song's title beside the creature on a leader line, its point
       on the body; the titles are only pictures of the rows (hidden from readers and the keyboard), a click plays the row;
     a long release with the list beside the figure: the playing song's point, its leader running to its row in the list
       (and a second, fainter one to a row under the pointer or the keyboard's focus);
     a phone, or a list under the figure: numbered pins on the creature, five at a time (the five around the playing song).
   The playing song is always marked on the creature (the anglerfish carries it on its lure).

   With the music (base.js: p, playing, level, level_slow; never the sound itself): the fast level contracts the body,
   lights the particles, the combs and the lure; the slow level carries the larger motion and the glow. The position turns
   and carries the creature a little through the song and runs a spark along the playing song's leader.

   Cost: a phone draws less, never fewer frames. Its plates are smaller (700 px instead of 1,225), its canvas has one pixel
   per CSS pixel, and it moves a quarter of the particles, fewer strands and simpler glows; every frame is still drawn while
   the creature is in view. Out of view, in a hidden tab or with calm motion nothing is drawn; calm motion shows the settled
   creature and the state only, drawn again when something changes. Nothing is stored: no request, no row, no cookie. */
(() => {
  const L = window.mycelLook, $ = (s, el = document) => el.querySelector(s), $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const SPECIES = ['medusa', 'comb', 'siphonophore', 'seapen', 'radiolarian', 'angler', 'vampire', 'glass', 'dumbo', 'salp', 'tubeworms'];
  const NAMES = ['Medusa', 'Comb jelly', 'Siphonophore', 'Sea pen', 'Radiolarian', 'Anglerfish', 'Vampire squid', 'Glass squid', 'Dumbo octopus', 'Salp chain', 'Tube worms'];
  const { PI, sin, cos, abs, min, max, floor, round, hypot } = Math, tau = 2 * PI;
  const clamp = (v, l = 0, h = 1) => min(h, max(v, l)), mix = (a, b, t) => a + (b - a) * t;

  /* ------------------------------------------------------------ growing: this function's source also runs in a worker */
  function growLib() {
    const PI = Math.PI, tau = 2 * PI, { sin, cos, sqrt, abs, pow, min, max, floor, round, exp } = Math;
    const clamp = (v, l = 0, h = 1) => min(h, max(v, l)), mix = (a, b, t) => a + (b - a) * t;
    const rgb = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
    function random(seed) { let x = seed | 0;
      return (a = 0, b = 1) => { x = x + 0x6D2B79F5 | 0; let t = Math.imul(x ^ x >>> 15, 1 | x); t ^= t + Math.imul(t ^ t >>> 7, 61 | t); return a + (b - a) * ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
    /* a plate: grains of light added into a field 700 units wide, then a halo, then the colours (accent to ink) */
    function plate(scale, C) {
      const n = round(700 * scale), s = n / 700, field = new Float32Array(n * n);
      function dot(x, y, power, size = .54) {
        x = (x + 350) * s; y = (y + 350) * s; if (x < 2 || y < 2 || x >= n - 2 || y >= n - 2) return;
        const i = floor(x), j = floor(y), a = x - i, b = y - j, k = i + j * n, v = power * size * size * 3 * s * s;
        field[k] += v * (1 - a) * (1 - b); field[k + 1] += v * a * (1 - b); field[k + n] += v * (1 - a) * b; field[k + n + 1] += v * a * b;
      }
      function finish() {
        const raw = new Uint8ClampedArray(n * n * 4), temp = new Float32Array(n * n), fog = new Float32Array(n * n);
        function blur(src, dst, r, step) { const inv = 1 / (2 * r + 1);
          for (let j = 0; j < n; j++) { const start = step === 1 ? j * n : j; let sum = 0;
            for (let i = -r, k = start - r * step; i < n; i++, k += step) { if (i + r < n) sum += src[k + r * step]; if (i > r) sum -= src[k - (r + 1) * step]; if (i >= 0) dst[k] = sum * inv; } } }
        const r = max(1, round(s * 2));
        blur(field, temp, r, 1); blur(temp, fog, r, n); blur(fog, temp, r, 1); blur(temp, fog, r, n);
        const a = rgb(C.acc), b = rgb(C.ink), lt = C.light;
        for (let i = 0, k = 0; i < field.length; i++, k += 4) {
          const f = field[i], mist = max(0, fog[i]), v = f + mist * (lt ? .14 : .48); if (v < .002) continue;
          const white = clamp(.05 + .45 * mist + .19 * f, 0, .94);
          for (let j = 0; j < 3; j++) raw[k + j] = mix(a[j], b[j], white);
          raw[k + 3] = 255 * (1 - exp(-v * (lt ? 1.32 : 1.55)));
        }
        return { n, buf: raw };
      }
      function clear(x, y, r) { for (let j = floor(-r * s); j <= r * s; j++) for (let i = floor(-r * s); i <= r * s; i++)
        if (i * i + j * j < (r * s) ** 2) { const k = round((y + 350) * s + j) * n + round((x + 350) * s + i); if (k >= 0 && k < field.length) field[k] = 0; } }
      return { dot, finish, clear };
    }
    /* kind: 0–10 (the species); seed: the key; scale: 1 (a phone) or 1.75; C: { acc, ink, light } */
    return function grow(kind, seed, scale, C) {
      const R = random(seed + 1907 * kind), U = random(seed * 13 + kind + 555);
      const rate = R(.68, 1.12), phase = R(0, tau), sign = R() < .5 ? 1 : -1;
      let angle = R(.13, .44) * sign, anchors = [], pivot = 0, extraPin = null, combs = [], lure = null;
      const parts = [], lights = [];
      let layer = plate(scale, C);
      const next = () => { parts.push(layer.finish()); layer = plate(scale, C); };
      const grain = (x, y, p, j = 0) => { const dx = (U() + U() - 1) * j, dy = (U() + U() - 1) * j; layer.dot(x + dx, y + dy, p * U(.22, 1.62), U(.31, .74)); };
      /* a filament, sampled with uneven grain on each side; run: particles may travel along it */
      function thread(fn, n, p, j = .75, run = false) {
        n = round(n); const path = [];
        for (let i = 0; i < n; i++) { const t = i / (n - 1), [x, y] = fn(t); grain(x, y, typeof p === 'function' ? p(t) : p, j); if (run && i % max(1, floor(n / 52)) === 0) path.push([x, y]); }
        if (run) lights.push({ path, layer: parts.length });
      }
      function pearl(x, y, r, p = 1) { for (let i = 0; i < 34 * r; i++) { const t = U(0, tau), v = r * U() ** 2; grain(x + cos(t) * v, y + sin(t) * v, p, .4); } }
      const between = ([x, y], [a, b], t) => [mix(x, a, t), mix(y, b, t)];
      const bez = (a, b, c, d) => t => { const q = 1 - t; return [0, 1].map(i => a[i] * q ** 3 + 3 * b[i] * q * q * t + 3 * c[i] * q * t * t + d[i] * t ** 3); };
      /* a swept surface: translucent across, with brighter folded edges */
      function membrane(fn, n, p = .15, rim = 1, run = false) {
        for (let i = 0; i < n; i++) { const t = U(), u = U(); grain(...fn(t, u), p * (.52 + 1.6 * abs(2 * u - 1) ** 5), 2); }
        for (const u of [0, 1]) thread(t => fn(t, u), clamp(n / 18, 165, 1550), rim, 1.3, run && u === 0);
      }
      function veil(a, b, n, p, rim, run = false) { const skin = (t, u) => between(a(t), b(t), u); membrane(skin, n, p, rim, run); return skin; }
      function ring(x, y, w, h, p = 1, rot = 0) { thread(t => { const a = t * tau, u = w * cos(a), v = h * sin(a); return [x + cos(rot) * u - sin(rot) * v, y + sin(rot) * u + cos(rot) * v]; }, max(60, 36 * max(w, h)), p, 1.2); }
      function eye(x, y, r) {
        layer.clear(x, y, r * 1.04);   // a dark pupil interrupts the grain
        for (let j = 0; j < 12; j++) ring(x, y, r * (.66 + j * .032), r * (.66 + j * .032), j % 11 ? .095 : .74);
        for (let i = 0; i < 80; i++) { const a = tau * i / 80; thread(t => [x + r * (.61 + .36 * t) * cos(a), y + r * (.61 + .36 * t) * sin(a)], 24, .27, 1); }
        pearl(x - r * .32, y - r * .32, r * .19); pearl(x + r * .31, y + r * .25, r * .07);
      }

      if (kind === 0) {
        /* medusa: a scalloped dome, its rim turned, translucent radial canals, an oral skirt and long threads */
        angle = seed === 815 ? .31 : angle;
        const w = seed === 815 ? 218 : R(163, 228), h = R(151, 207), rim = -63, folds = floor(R(12, 24)), ribs = floor(R(23, 43)), depth = R(41, 63);
        pivot = rim;
        const bell = (a, t) => { const q = t * PI / 2, r = sin(q) * (1 + .018 * cos(5 * a + phase) * t + .019 * sin(folds * a) * t ** 6);
          return [w * cos(a) * r + 9 * cos(q), rim - h * cos(q) + depth * r * sin(a) + (8 * sin(folds * a) + 4 * cos(2 * folds * a)) * t ** 6]; };
        for (let i = 0; i < 69000; i++) { const a = U(0, tau), t = sqrt(U()), [x, y] = bell(a, t); grain(x, y, (.045 + .08 * t + .095 * abs(cos(a)) ** 7) * (sin(a) > 0 ? 1 : .56), 2.5); }
        for (let i = 0; i < ribs; i++) { const a = tau * i / ribs, v = R(.08, .38); for (let k = 0; k < 4; k++) thread(t => bell(a + .045 * sin(t * PI) + .008 * k, t), 700, v * (k ? .34 : 1), 1.6, k === 0); }
        for (let i = 0; i < 6; i++) thread(t => bell(t * tau, 1 - i * .006), 3600, i ? .31 : 1.3, 1.9);
        for (let i = 0; i < 260; i++) { const a = R(0, tau); thread(t => bell(a, 1 - t * .23), 90, t => .16 * (1 - t), 2); }
        const skirt = (a, t) => { const [x, y] = bell(a, 1), k = 1 - .075 * t + .034 * sin(3 * folds * a + 4 * t) * t;
          return [x * k, y + 42 * t + 14 * t * cos(9 * a + t * 3) + 8 * t * sin(folds * 2 * a + 2 * t)]; };
        for (let i = 0; i < 36000; i++) { const a = U(0, tau), t = U(); grain(...skirt(a, t), .12 + .09 * sin(folds * a), 3); }
        for (let k = 0; k < 6; k++) thread(t => skirt(t * tau, 1 - k * .014), 3600, k ? .23 : 1.1, 2.4);
        pearl(9, rim - h, 8, .75);
        anchors = [[-w * .61, rim - h * .51], [w * .73, rim - h * .24], [-w * .26, -29], [w * .38, 64], [-w * .22, 199]];
        next();
        const threads = floor(R(48, 100)), flow = R(-42, 45);
        for (let i = 0; i < threads; i++) {
          const a = R(0, tau), [x, y] = skirt(a, .94), l = R(145, 351) * (1 - .28 * abs(cos(a))), f = R(5, 15), p = R(0, tau), amp = R(6, 33);
          thread(t => [x * (1 - .26 * t) + flow * t + amp * sin(f * t + p) * sin(2.6 * t) + 13 * t * sin(f * 2 * t + p), y + l * t], 650, t => (i % 7 ? .21 : .64) * (1 - t ** 1.6), i % 4 ? 1.55 : 4, i % 3 === 0);
        }
        for (let i = 0; i < 9; i++) { const x = R(-118, 118), l = R(185, 363), p = R(0, tau), f = R(7, 14);
          for (let j = 0; j < 19; j++) { const u = j / 18 - .5;
            thread(t => [x + 22 * sin(f * t + p) + flow * t + u * (25 + 19 * cos(f * 2 * t + p)) + 5 * sin(46 * t + u * 5), -62 + t * l + u * 16 * cos(f * t + p)], 600, t => (.064 + .12 * abs(2 * u) ** 3) * (1 - t), 3, j === 0); } }
      } else if (kind === 1) {
        /* comb jelly: eight comb rows down a lobed body, folded oral lobes, auricles; light travels along the combs */
        const w = R(144, 183), h = R(166, 198), twist = R(.52, 1.51) * sign, y0 = -77, waist = R(.83, 1.05), flare = R(78, 128);
        const form = (a, t, k = 1) => { const r = sin(PI * t * .883) ** .78 * (.95 + .13 * sin(PI * t * 2 + phase) + .12 * t), v = a + twist * (t - .5);
          return [w * r * k * cos(v) + 16 * sin(PI * t), y0 - h * cos(PI * t * .935) + r * 48 * sin(v)]; };
        for (let i = 0; i < 53000; i++) { const a = U(0, tau), t = U(); grain(...form(a, t), .044 + .155 * cos(a + twist * (t - .5)) ** 8, 2); }
        for (let i = 0; i < 8; i++) {
          const a = (i + .5) * tau / 8, v = .33 + .59 * (sin(a) + 1) / 2;
          for (const k of [-1, 1]) thread(t => form(a + .125 * k, t), 1360, v * .45, 1.8, true);
          const row = [];
          for (let j = 1; j < 85; j++) { const t = j / 85, comb = u => form(a + (u - .5) * .265, t + .004 * cos(PI * u), 1.016); thread(comb, 63, v * (j % 5 ? .4 : .96), 1.25); row.push([comb(0), comb(.5), comb(1)]); }
          combs.push({ row, v });
          for (let j = 0; j < 6; j++) thread(t => form(a + .03 * j, t, .36 + .13 * cos(t * 13)), 700, .063, 3);
        }
        for (let k = 0; k < 8; k++) thread(t => form(tau * t, .21 + k * .006, .75), 690, .16, 2);
        pivot = y0 + h * .89;
        for (const side of [-1, 1]) {
          const lobe = (t, u) => { const a = (side < 0 ? PI : 0) + (u - .5) * 2.65, [x, y] = form(a - twist * .25, .71), e = sin(PI * u), fold = sin(45 * u + phase + 4 * t);
            return [mix(x, side * (15 + flare * e * waist + 6 * fold), t) + side * 19 * sin(PI * t), mix(y, pivot + 33 + e * (88 + 9 * fold) + side * 16 * cos(PI * u), t)]; };
          for (let i = 0; i < 21000; i++) grain(...lobe(U(), U()), .083, 2.5);
          for (let i = 0; i <= 36; i++) thread(t => lobe(t, i / 36), 390, i % 6 ? .09 : .52, 1.9, i % 12 === 0);
          for (let i = 0; i < 6; i++) thread(u => lobe(1 - i * .012, u), 1300, i ? .23 : .85, 1.6);
        }
        for (let i = 0; i < 8; i++) thread(t => form(tau * t, 1 - .006 * i), 690, .2, 2);
        anchors = [form(2.4, .28), form(.65, .39), form(2.7, .53), form(.36, .67), [-flare * .6, pivot + 49]];
        next();
        for (const side of [-1, 1]) for (let i = 0; i < 2; i++) {
          const k = i ? 1 : .56, bend = R(42, 91), tail = t => [side * (k * w * .54 + sin(t * 5 + phase) * bend * t + 44 * t), pivot - 12 + (195 - i * 38) * t + 15 * sin(7 * t)];
          for (let j = 0; j < 6; j++) thread(tail, 690, t => .19 * (1 - t * .87), j + 1, j === 0);
          for (let j = 0; j < 70; j++) { const [x, y] = tail(j / 70); thread(t => [x + side * 23 * t, y + 35 * t + 11 * sin(4 * t)], 90, t => .19 * (1 - t), 1); }
        }
      } else if (kind === 2) {
        /* siphonophore: a float, opposing ranks of swimming bells, then the stem with feeding clusters and stinging threads */
        const wave = R(4.7, 6.9), bend = R(78, 125), offset = R(-1.85, -.44), bells = floor(R(6, 10));
        angle = R(-.15, .15);
        const stem = t => [sign * bend * sin(wave * t + offset) * (.72 + .28 * t), -239 + 503 * t], [fx, fy] = stem(0);
        for (let j = 0; j < 14; j++) thread(stem, 1450, j ? .17 : 1, j * .88, j === 0);
        for (const k of [-1, 1]) thread(t => { const [x, y] = stem(t); return [x + 8 * cos(82 * t) * k, y + 4 * sin(82 * t) * k]; }, 2100, .51, 1.6, true);
        const float = (t, u) => [fx + sign * 11 * sin(PI * t / 2) + 23 * sin(t * PI) ** .63 * cos(u), fy - 63 * t + 5 * sin(u) * sin(t * PI)];
        for (let j = 0; j < 8000; j++) grain(...float(U(), U(0, tau)), .18, 2);
        for (let j = 0; j < 13; j++) thread(t => float(t, tau * j / 13), 230, .48, 1, j === 2);
        pearl(fx + sign * 11, fy - 62, 5); ring(fx, fy, 9, 4);
        for (let i = 0; i < bells; i++) {
          const t = .012 + i * .30 / bells, [x, y] = stem(t), side = i % 2 ? 1 : -1, r = (.64 + .43 * sin(i / bells * 2.52)) * R(36, 48);
          const a = Math.atan2(stem(t + .01)[0] - x, 5.03) + side * R(.75, 1.06);
          const hood = (v, u) => { const d = r * (.08 + .68 * sqrt(max(0, 1 - (1 - v) ** 3)) - .17 * v ** 3) * cos(u), l = r * (1.55 * v + .13 * sin(u) * v + .055 * cos(4 * u) * v ** 4);
            return [x + cos(a) * d + sin(a) * l, y - sin(a) * d + cos(a) * l]; };
          for (let j = 0; j < 4700; j++) grain(...hood(U(), U(0, tau)), .118, 2);
          for (let j = 0; j < 12; j++) thread(t => hood(t, tau * j / 12), 216, j % 3 ? .18 : .61, 1.25, j === 3);
          for (let j = 0; j < 5; j++) thread(t => hood(1 - .034 * j, t * tau), 410, j ? .26 : 1, 1.5);
          for (let j = 0; j < 4; j++) thread(t => between(hood(t, 0), hood(t, PI), .46 + .04 * j), 220, .19, 2);
        }
        const n = floor(R(14, 24)), clusters = [];
        for (let i = 0; i < n; i++) {
          const u = i / n, t = .326 + .66 * u, [x, y] = stem(t), side = i % 2 ? 1 : -1, k = 1 - .48 * u;
          for (let j = 0; j < 5; j++) { const a = side * R(.24, 2.38), r = R(26, 65) * k;
            const leaf = (v, b) => { const d = r * .21 * sin(PI * v) ** .68 * (b * 2 - 1), l = r * v; return [x + d * cos(a) + l * sin(a), y + l * cos(a) - d * sin(a) + 15 * v * v]; };
            membrane(leaf, 540, .17, .35, j === 0); if (j === 0) pearl(...leaf(.89, .5), 3 * k); }
          pearl(x, y, 5 * k); clusters.push([x, y, side, k]);
        }
        anchors = [.035, .257, .445, .64, .862].map(stem);
        extraPin = (i, group) => stem((i + .14 + group * .18) / 5);
        next();
        for (const [x, y, side, k] of clusters) {
          const len = min(323 - y, R(113, 276) * k), flow = side * R(58, 146) * k, p = R(0, tau);
          for (let j = 0; j < 6; j++) { const f = R(5, 13), d = R(.5, 1.19);
            const tendril = t => [x + flow * t * d + sin(PI * t) * (29 * sin(t * f + p) + side * 33) + 5 * t * sin(42 * t + p), y + t * len * d + 12 * sin(t * 9)];
            thread(tendril, 720, t => (j ? .23 : .79) * (1 - .88 * t), j ? 2 : 1.3, j === 0);
            if (!j) for (let l = 0; l < 24; l++) { const [a, b] = tendril(l / 25), r = R(9, 39); thread(t => [a + side * r * t + 3 * t * sin(t * 13), b + 21 * t + 4 * sin(5 * t)], 94, t => .3 * (1 - .8 * t), 1); } }
        }
      } else if (kind === 3) {
        /* sea pen: paired leaves of hundreds of tipped polyps on a curling stalk */
        const n = floor(R(15, 28)), w = R(110, 174), curl = R(32, 84) * sign;
        angle = sign * R(.31, .65);
        const spine = t => [curl * sin(5 * t + phase) * sin(PI * t), 265 - t * 507];
        pivot = 216;
        for (let k = 0; k < 29; k++) thread(spine, 1300, .13, k * .46, k % 4 === 0);
        const tips = [];
        for (const side of [-1, 1]) for (let i = 0; i < n; i++) {
          const u = (i + .3) / n, t = .19 + .78 * u, [x, y] = spine(t), l = w * pow(sin(u * PI), .64) * R(.84, 1.15), rise = R(51, 97);
          const frond = v => [x + side * l * v + curl * v * .3, y - rise * v ** 1.7 - 18 * sin(PI * v)];
          if (side < 0) tips.push(frond(.63));
          for (let j = 0; j < 4; j++) thread(frond, 460, .27, j + 1, j === 0);
          for (let j = 0; j < 35; j++) { const v = j / 35, [a, b] = frond(v), len = R(12, 34) * (.6 + v * .45), hair = t => [a + t * len * side * .44 + sin(t * 3) * side * 6, b - t * len];
            thread(hair, 74, t => .11 + .18 * t, 1.25); if (j % 3 === 0) pearl(...hair(1), R(.8, 2), .62); }
        }
        anchors = [spine(.9), [spine(.71)[0] + w * .67, spine(.71)[1] - 36], tips[floor(.46 * n)], [spine(.36)[0] + w * .55, spine(.36)[1] - 32], spine(.15)];
        next();
        for (let i = 0; i < 63; i++) { const p = R(0, tau), l = R(50, 103), [x, y] = spine(.094), a = R(-26, 26); thread(t => [x + 13 * sin(p + t * 4) * t + a * t, y + t * l], 300, t => .21 * (1 - t), 1.5, i % 6 === 0); }
      } else if (kind === 4) {
        /* radiolarian: a triangulated glass shell in three nested spheres, pores, rays and beads */
        const r = R(143, 196), rows = floor(R(10, 18)), m = rows * 2, tilt = R(.14, 1.2);
        const globe = (u, v, radius = r) => { const a = PI * v / rows, b = tau * u / m, x = sin(a) * cos(b), y = cos(a), z = sin(a) * sin(b);
          return [x * radius, (y * cos(tilt) + z * sin(tilt)) * radius, z * cos(tilt) - y * sin(tilt)]; };
        for (const k of [1, .51, .28]) for (let i = 0; i < rows; i++) for (let j = 0; j < m; j++) {
          const a = j + i * .5, [x, y, z] = globe(a, i, r * k), p = (z > 0 ? .58 : .13) * k;
          for (const [dx, dy] of [[1, 0], [.5, 1], [-.5, 1]]) { if (!i && !dy) continue; thread(t => globe(a + t * dx, i + t * dy, r * k), 64, p, .85, k === 1 && j % 10 === 0); }
          if (k === 1) { if (i > 0) pearl(x, y, 1.6, p * 1.6); thread(t => globe(a + .22 * cos(t * tau), i + .22 * sin(t * tau)), 70, p * .65, 1.3); }
        }
        for (let i = 0; i < 32000; i++) { const a = U(0, tau), d = r * (.21 + .11 * U()); grain(cos(a) * d, sin(a) * d, .17, 4); }
        anchors = [[-.61, -.58], [.62, -.43], [-.27, .09], [.78, .41], [-.24, .86]].map(([x, y]) => [x * r, y * r]);
        next();
        const rays = floor(R(13, 34));
        for (let i = 0; i < rays; i++) {
          const a = i * tau / rays, R2 = R(r + 35, 285), w = R(4, 16);
          const ray = (t, k = 0) => { const d = mix(.25 * r, R2, t); return [d * cos(a) - k * w * (1 - t) * sin(a), d * sin(a) + k * w * (1 - t) * cos(a)]; };
          for (let j = -4; j <= 4; j++) thread(t => ray(t, j / 4), 445, abs(j) === 4 ? .38 : .095, 1.2, j === 0);
          pearl(...ray(1), R(1, 4)); for (let j = 0; j < 7; j++) pearl(...ray(.68 + .04 * j), 1.1, .38);
        }
      } else if (kind === 5) {
        /* anglerfish in profile: two curved jaws, teeth, gill, an eye, fins; the lure carries the playing song */
        angle = R(-.32, .19);
        const nose = [-154, R(-58, -30)], chin = [-173, R(72, 113)], hinge = [-57, 26], neck = [-56, R(-162, -120)], tail = [R(147, 192), R(-32, 42)];
        const brow = bez(nose, [-152, -94], [-111, neck[1]], neck), back = bez(neck, [57, neck[1] - 16], [79, tail[1] - 30], tail), belly = bez(chin, [-66, 211], [65, 148], tail);
        const jaw = bez(nose, [-147, -20], [-68, -4], hinge), lip = bez(chin, [-121, 94], [-90, 58], hinge);
        const top = t => t < .34 ? brow(t / .34) : back((t - .34) / .66), side = t => t < .35 ? jaw(t / .35) : t < .68 ? lip(1 - (t - .35) / .33) : belly((t - .68) / .32);
        const flank = veil(top, side, 54800, .135, .99, true);
        for (let j = 1; j < 49; j++) { const k = j / 50; thread(t => flank(t, k), 790, .07 + .08 * sin(j * .7) ** 2, 3, j % 8 === 0); }
        for (let j = 0; j < 620; j++) { const [x, y] = flank(R(.06, .97), R()); pearl(x, y, R(.34, 1.94), R(.15, .55)); }
        for (const edge of [jaw, lip]) { const up = edge === jaw ? 1 : -1;
          for (let j = 0; j < 5; j++) thread(edge, 500, .58, 1 + j * 1.6, j === 0);
          const teeth = floor(R(13, 22));
          for (let j = 0; j < teeth; j++) { const t = j / teeth, [x, y] = edge(t), l = R(18, 56) * (1 - t) ** .81, tip = [x + l * .42, y + l * up];
            veil(bez([x - 2.6, y], [x, y + l * .36 * up], [x + l * .18, y + l * .76 * up], tip), bez([x + 3, y], [x + 2, y + l * .22 * up], [x + l * .33, y + l * .83 * up], tip), 266, .22, .46); } }
        for (let j = 0; j < 14; j++) thread(bez([2 + j, -69], [37 + j * 3, -14], [17 + j * 2, 62], [-18 + j, 89]), 450, j % 6 ? .16 : .53, 2, j === 0);
        for (let j = 0; j < 20; j++) { const [x, y] = belly(.09 + .79 * j / 20); pearl(x, y - 13, 3.8 - 2 * j / 20); }
        const [ex, ey] = flank(.285, .51); eye(ex, ey, R(18, 26));
        lure = [R(-222, -152), R(-175, -101)];
        const rod = bez(neck, [-57, R(-296, -244)], [lure[0] - 37, -277], lure);
        for (let j = 0; j < 7; j++) thread(rod, 1050, j ? .26 : 1, 1 + j, j === 0);
        for (let j = 0; j < 16; j++) ring(...lure, 6 + .67 * j, 8 + .73 * j, .18);
        pearl(...lure, 10);
        anchors = [rod(.51), back(.57), chin, [tail[0] + 14, tail[1]], belly(.39)];
        next();
        const spread = R(46, 102), fork = R(8, 51), crest = R(36, 96);
        const fin = (root, tip, n) => { for (let i = 0; i < n; i++) { const a = i / n, b = (i + 1) / n;
          const ray = u => { const [x, y] = root(u), [X, Y] = tip(u); return bez([x, y], [mix(x, X, .4), y - 13], [X - 6, Y + 12], [X, Y]); };
          const skin = veil(ray(a), ray(b), 720, .096, .32, i % 5 === 0); thread(t => skin(1 - .12 * sin(PI * t), t), 118, .48, 1.4); } };
        fin(t => [tail[0] - 16, tail[1] + 24 * (t - .5)], t => [tail[0] + 93 - fork * sin(PI * t), tail[1] + (2 * t - 1) * spread], 21);
        fin(t => back(.17 + t * .78), t => { const [x, y] = back(.17 + t * .78); return [x + 55, y - crest * sin(PI * t) ** .52]; }, 16);
        fin(t => [17, t * 38 + 21], t => [81 + 39 * sin(PI * t), t * 95 + 66], 15);
        for (let j = 0; j < 14; j++) { const [x, y] = belly(.12 + R() * .38), l = R(26, 104); thread(t => [x + t * 37 + 7 * sin(t * 9) * t, y + l * t], 310, t => .33 * (1 - t), 1.25, j % 4 === 0); }
      } else if (kind === 6 || kind === 7 || kind === 8) {
        /* vampire squid, glass squid, dumbo octopus: their own mantles and fins; webbed arms in two of them, a clear gladius
           and long clubbed tentacles in the glass squid */
        const glass = kind === 7, dumbo = kind === 8;
        angle = glass ? (seed % 2 ? 1 : -1) * R(.29, .72) : sign * R(.12, .39);
        const w = glass ? R(65, 91) : dumbo ? R(112, 146) : R(90, 119), top = glass ? -278 : dumbo ? -197 : -257, base = glass ? 14 : dumbo ? 54 : -31, lean = R(-36, 36), bulge = R(.07, .22);
        const mantle = (t, a) => { const r = w * (glass ? sin(PI * t * .84) ** .82 : dumbo ? sqrt(max(0, 1 - (1.6 * t - 1) ** 2)) : sin(PI * t * .79) ** .59);
          return [lean * (1 - t) ** 2 + r * cos(a) * (1 + bulge * sin(PI * t)), mix(top, base, t) + .27 * r * sin(a) * t]; };
        for (let i = 0; i < 51500; i++) { const t = U(), a = U(0, tau); grain(...mantle(t, a), ((glass ? .019 : .079) + .21 * cos(a) ** 10) * (.65 + .4 * t), 2); }
        for (let j = 0; j < 39; j++) { const a = tau * j / 39; thread(t => mantle(t, a), 760, j % 13 ? (glass ? .062 : .11) : .53, 1.8, j % 4 === 0);
          if (!glass) for (let l = 0; l < 14; l++) pearl(...mantle(R(.15, 1), a), R(.32, 1.98), R(.08, .47)); }
        for (let j = 0; j < 5; j++) thread(t => mantle(1 - .012 * j, t * tau), 1600, j ? .23 : .65, 1.8);
        const finTips = [];
        for (const k of [-1, 1]) {
          const a = k < 0 ? PI : 0, root = t => mantle(glass ? .02 + .52 * t : dumbo ? .19 + .53 * t : .10 + .31 * t, a), size = R(.88, 1.12);
          const edge = glass ? bez(root(0), [k * 173 + lean, -214], [k * 193, -58], root(1)) : dumbo ? bez(root(0), [k * 306 * size, -278], [k * 312 * size, -46], root(1)) : bez(root(0), [k * 242 * size, -253], [k * 141, -124], root(1));
          const fin = (t, u) => { const [x, y] = between(root(t), edge(t), u); return [x + k * sin(t * PI) * sin(u * PI) * 16, y + 17 * sin(PI * t) * sin(t * 4 + u * 5) * u]; };
          membrane(fin, 13800, .12, .91, true);
          for (let j = 1; j < 44; j++) thread(u => fin(j / 44, u), 265, j % 6 ? .115 : .39, 1.8);
          for (let j = 0; j < 5; j++) thread(t => fin(t, 1 - .029 * j), 720, .24, 1.6);
          finTips.push(fin(.55, .95));
        }
        if (glass) {
          const core = veil(bez([lean, -259], [-12, -112], [-53, -21], [0, -3]), bez([lean, -259], [17, -84], [48, -35], [0, -3]), 10800, .13, .61, true);
          for (let j = 0; j < 34; j++) thread(t => core(.25 + .75 * j / 34 + .021 * sin(PI * t), t), 150, .39, 1.5);
          for (const k of [-1, 1]) { const stalk = bez([0, -34], [k * 40, -19], [k * 45, -7], [k * 57, 23]);
            for (let i = 0; i < 10; i++) thread(stalk, 290, .21, 1 + i);
            eye(k * 57, 23, 21);
            for (let j = 0; j < 4; j++) thread(t => [k * 57 + 23 * cos(PI * t), 23 + (22 + j) * sin(PI * t)], 380, .56, 2); }
        } else for (const k of [-1, 1]) { const x = k * w * .69, y = base - (dumbo ? 42 : 40), r = w * (dumbo ? .16 : .255); ring(x, y, r + 7, r + 9, .59); eye(x, y, r); }
        pivot = base;
        next();
        const span = glass ? R(86, 144) : dumbo ? R(195, 241) : R(193, 224), arms = [];
        for (let j = 0; j < 8; j++) {
          const v = j / 7 * 2 - 1, k = v < 0 ? -1 : 1, amp = R(9, 27), p = R(0, tau);
          const len = glass ? R(114, 197) : dumbo ? R(159, 216) - 55 * abs(v) : R(259, 311) - 92 * abs(v), x0 = v * w * (glass ? .34 : .81), x1 = span * v, curl = dumbo ? R(22, 44) : R(7, 22);
          const arm = t => { const q = max(0, (t - .67) / .33) * PI * 1.49;
            return [mix(x0, x1, sin(1.48 * t)) + amp * sin(8 * t + p) * t + k * curl * sin(q), base - 11 + len * t + curl * (cos(q) - 1) + sin(PI * t) * 14 * cos(v * 3)]; };
          if (j && !glass) { const prev = arms[j - 1], sag = R(.13, .25);
            const web = (t, u) => { const f = t * ((dumbo ? .82 : .91) - sag * sin(PI * u) ** .74), [x, y] = between(prev(f), arm(f), u); return [x, y + 6 * sin(PI * u) * sin(19 * u + 4 * t) * t]; };
            membrane(web, 9400, .097, .34);
            for (let l = 0; l < 23; l++) thread(t => web(t, l / 23), 456, l % 7 ? .074 : .23, 1.7);
            for (let l = 0; l < 4; l++) thread(u => web(1 - .01 * l, u), 430, l ? .31 : .91, 1.7, l === 0); }
          arms.push(arm);
          for (let l = -6; l <= 6; l++) thread(t => { const [x, y] = arm(t); return [x + l * (glass ? .83 : 1.55) * (1 - .84 * t), y + l * sin(t * 6) * .6]; }, 650, abs(l) === 6 ? .54 : .16, 1.8, l === 0);
          for (let l = 0; l < 24; l++) { const t = (l + .8) / 25, [x, y] = arm(t), r = (glass ? 2.3 : 3.5) * (1 - t * .72);
            ring(x + k * r * 2, y, r, r * .75, .56); if (kind === 6) thread(u => [x + 12 * u * k, y - 14 * u], 57, t => .47 * (1 - t), 1); }
        }
        if (!dumbo) for (const k of [-1, 1]) { const out = R(126, 197), whip = bez([k * w * .46, base], [k * out * 1.5, base + 71], [k * out * .36, 245], [k * out, glass ? 266 : 289]);
          for (let j = -4; j <= 4; j++) thread(t => { const [x, y] = whip(t); return [x + sin(11 * t) * 18 + j * (glass ? .79 + 2.3 * t ** 13 : .37), y + cos(9 * t) * 9]; }, 930, t => glass ? .25 : .17 * (1 - .83 * t), 1.5, j === 0);
          if (glass) for (let j = 0; j < 15; j++) { const t = .89 + .007 * j, [x, y] = whip(t); pearl(x + sin(11 * t) * 18, y + cos(9 * t) * 9, 2); } }
        anchors = [finTips[0], mantle(.54, .44), [-w * .42, base], arms[6](.59), arms[2](.85)];
      } else if (kind === 9) {
        /* salp chain: two interlocking files of clear barrels, muscle bands and a bright nucleus in each */
        const bend = R(68, 122), freq = R(4.5, 6.1), n = floor(R(7, 12)), phi = R(-1.6, .2);
        angle = sign * R(.16, .42);
        const chain = t => [bend * sin(t * freq + phi), t * 470 - 237], organs = [];
        for (const k of [-1, 1]) for (let j = 0; j < n; j++) {
          const t = (j + .21 * k + .5) / n, [x, y] = chain(t), r = R(.9, 1.14) * (.82 + .21 * sin(PI * t)), l = r * R(88, 135), b = 205 * r / n, a = R(.21, .57) + .33 * cos(t * freq + phi) * k;
          const tube = (u, v) => { const d = (.37 + .63 * sin(PI * u) ** .49) * b, e = d * cos(v), f = l * u + d * .53 * sin(v); return [x + k * (f * cos(a) - e * sin(a)), y + f * sin(a) + e * cos(a)]; };
          for (let i = 0; i < 3200; i++) grain(...tube(U(), U(0, tau)), .085, 1.8);
          for (let i = 0; i < 10; i++) thread(u => tube(u, tau * i / 10), 300, i % 5 ? .15 : .52, 1.3, i === 0);
          for (let i = 0; i < 8; i++) { const u = i / 7; for (let q = 0; q < 3; q++) thread(v => tube(u + .012 * (q - 1) * sin(PI * u), v * tau), 236, q ? .19 : .51, 1.1); }
          const organ = between(tube(.27, 0), tube(.27, PI), .45); pearl(...organ, b * .39, .86); ring(...organ, b * .56, b * .38, .44, a * k); organs.push(organ);
        }
        anchors = [0, .24, .46, .68, .91].map((t, i) => organs[n * (i % 2) + floor(n * t)]);
        next();
        for (let i = 0; i < 24; i++) { const k = R(-.19, .19); thread(t => { const [x, y] = chain(t); return [x + 55 * k + 8 * sin(t * 58 + 8 * k), y + 9 * sin(t * 40)]; }, 1500, .13, 2, i % 5 === 0); }
      } else {
        /* tube worms: a vent colony of ridged, tapering tubes, each with a pair of feathery plumes */
        angle = R(-.12, .12);
        const n = floor(R(7, 12)), sites = [], base = R(-65, 65);
        for (let i = 0; i < n; i++) {
          const v = i / (n - 1) * 2 - 1, x = v * R(179, 224), y = -145 + 171 * abs(v) + R(-43, 44), r = R(12, 21), lean = R(-.59, .59) + v * .42, root = base + v * R(65, 118);
          const stem = bez([x, y], [x - 83 * lean, y + 108], [root + R(-89, 89), 166], [root, 305]);
          const tube = (t, u) => { const [a, b] = stem(t); return [a + r * cos(u) * (1 - t * .53), b + sin(u) * r * .4 + 6 * cos(u) * lean]; };
          for (let j = 0; j < 20; j++) thread(t => tube(t, j * tau / 20), 760, t => (.07 + .22 * cos(j * tau / 20) ** 8) * (1 - t ** 3), 1.6, j === 0);
          for (let j = 0; j < 57; j++) thread(t => tube(j / 57, t * tau), 161, j ? .16 * (1 - j / 57) : 1.21, 1);
          sites.push([x, y, r, lean]);
        }
        pivot = -35;
        next();
        for (const [x, y, r, a] of sites) { const l = R(77, 139);
          for (const k of [-1, 1]) {
            const plume = (t, u) => { const f = sin(t * PI) ** .68, w = k * r * (.18 + f * (.22 + u * (1.61 + .28 * sin(9 * t + a))) + .39 * t) + 8 * t * sin(5 * t + a), h = (l + 16 * k) * t + u * (28 * f + 6 * sin(27 * t + a)) + w * .24;
              return [x + w * cos(a) + h * sin(a), y + w * sin(a) - h * cos(a)]; };
            membrane(plume, 2300, .17, .43, true);
            for (let i = 0; i < 42; i++) { const t = i / 43, q = R(.77, 1.19); thread(u => plume(t, u * q), 110, i % 6 ? .19 : .51, 1.4); if (i % 2 === 0) pearl(...plume(t, q), R(.81, 1.95), .71); }
          } }
        anchors = [sites[floor(n * .45)], sites[n - 2], sites[0], [mix(sites[n - 1][0], base + 86, .5), 143], [base - 46, 228]];
      }
      parts.push(layer.finish());
      /* the siphonophore carries a long list down its stem; the others share their five points between groups */
      const extra = extraPin ? [1, 2, 3].map(g => [0, 1, 2, 3, 4].map(i => extraPin(i, g))) : null;
      return { parts, lights, angle, pivot, anchors: anchors.map(a => [a[0], a[1]]), phase, rate, kind, extra, combs, lure };
    };
  }

  /* the worker: the same source, so growing never holds the page up */
  let worker = null, wid = 0;
  const waiting = new Map();
  function grower() {
    if (worker !== null) return worker;
    try {
      const src = `const grow=(${growLib.toString()})();onmessage=e=>{const g=grow(...e.data.a);postMessage({id:e.data.id,g},g.parts.map(p=>p.buf.buffer));};`;
      worker = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
      worker.onmessage = e => { const f = waiting.get(e.data.id); waiting.delete(e.data.id); f?.(e.data.g); };
      worker.onerror = () => { worker = false; for (const [, f] of waiting) f(null); waiting.clear(); };
    } catch { worker = false; }
    return worker;
  }
  let local = null;
  const grow = args => new Promise(done => {
    const w = grower();
    const here = () => setTimeout(() => { local = local || growLib(); done(local(...args)); }, 0);
    if (!w) return here();
    const id = ++wid; waiting.set(id, g => g ? done(g) : here()); w.postMessage({ id, a: args });
  });
  /* a grown plate as a picture */
  const picture = ({ n, buf }) => { const c = document.createElement('canvas'); c.width = c.height = n; c.getContext('2d').putImageData(new ImageData(buf, n, n), 0, 0); return c; };

  /* ------------------------------------------------------------ the page's colours and the creature's settings */
  const hex = v => { v = (v || '').trim(); if (/^#[0-9a-f]{6}$/i.test(v)) return v.toLowerCase();
    const m = /rgba?\(([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)/.exec(v); return m ? '#' + [m[1], m[2], m[3]].map(x => (+x | 0).toString(16).padStart(2, '0')).join('') : '#000000'; };
  const lumOf = c => { const [r, g, b] = [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16) / 255); return .2126 * r + .7152 * g + .0722 * b; };
  function colours() { const bg = hex(L.css('bg')), ink = hex(L.css('fg')), acc = hex(L.css('acc')); return { bg, ink, acc, light: lumOf(bg) > .45 }; }
  /* which species: picked in the admin (--ab-species), tried in a preview (?abs=), else from the key (815 is a medusa) */
  function kindOf() {
    const q = new URLSearchParams(location.search).get('abs'), set = L.css('ab-species');
    for (const v of [q, set]) if (v && SPECIES.includes(v)) return SPECIES.indexOf(v);
    return ((L.key - 815) % 11 + 11) % 11;
  }
  /* a phone draws less: one pixel per CSS pixel and smaller plates; decided by the figure and the device, never by a switch */
  const coarse = matchMedia('(pointer: coarse)');
  const liteOf = w => w < 560 || (coarse.matches && innerWidth < 1000);
  /* per species: the figure's size, particles (standard, phone), and where titles stand beside it */
  const FIT = [.94, .97, .86, .92, .9, .88, .92, .84, .86, .93, .87];
  const ATOMS = [[432, 100], [232, 60], [452, 106], [368, 88], [310, 74], [316, 80], [388, 96], [312, 78], [376, 94], [336, 83], [392, 98]];
  const DX = { 4: [244, 292, 287, 323, 236], 5: [226, 272, 254, 279, 178], 2: [211, 231, 247, 248, 207], 3: [222, 271, 236, 262, 243], 9: [222, 271, 236, 262, 243],
    7: [246, 320, 357, 299, 244], 8: [246, 320, 357, 299, 244], 10: [211, 317, 251, 300, 234] };
  const DX0 = [210, 269, 225, 222, 167], DY = [-218, -119, 1, 112, 212];

  /* ------------------------------------------------------------ the release that leads */
  const box = () => $('.feat') || $('[data-part~="release"]');
  const rowsOf = () => { const b = box(); return b ? $$('.tracks .row', b).filter(x => !x.classList.contains('gap')) : []; };
  const numOf = (row, i) => { const v = parseInt(row.querySelector(':scope > .n')?.textContent, 10); return v > 0 ? v - 1 : i; };

  /* ------------------------------------------------------------ the figure */
  function figure() {
    return L.el('figure.ab-fig', {},
      L.el('div.ab-stage', {}, L.el('canvas', { 'aria-hidden': 'true' }), L.el('div.ab-labs', { 'aria-hidden': 'true' })),
      L.el('figcaption.ab-cap', {}));
  }
  let F = null;   // what the figure holds now
  const G = { args: '', g: null, imgs: null, pending: '' };   // the grown creature
  /* the leading release's title takes at most two lines where it can. Its size comes from where its words can break: of
     every way to cut it into two lines between words, the one whose longer line is shortest, and that line fits the column
     (so the longest word fits too). The size steps down to 60 % at the least; where even that gives three lines, the title
     takes room in the figure beside it where the creature leaves some (widenTitle). The lines are balanced (CSS). Measured
     on a hidden copy of the text in the title's own type (a size just set is not always read back at once); a width at one
     size is that width in proportion at another. Below the figure (a narrow screen) it is as it was */
  let fitted = null, short = 0;   // short: what two lines would need more than the column, at the least size
  function fitTitle() {
    const h = $('.feat .f-hd > h2'); fitted = h; if (!h) return;
    /* the design's own size, from a fresh hidden copy in the title's place: the title itself may still report the size it had */
    const twin = h.cloneNode(false); Object.assign(twin.style, { position: 'absolute', visibility: 'hidden', transition: 'none', fontSize: '', marginLeft: '' }); h.parentElement.append(twin);
    const c = getComputedStyle(twin), full = parseFloat(c.fontSize), cs = { fontFamily: c.fontFamily, fontWeight: c.fontWeight, fontStyle: c.fontStyle, letterSpacing: c.letterSpacing,
      fontFeatureSettings: c.fontFeatureSettings, fontKerning: c.fontKerning }; twin.remove();
    h.style.marginLeft = ''; short = 0;
    const col = h.clientWidth, words = h.textContent.trim().split(/\s+/).filter(Boolean); if (!col || !words.length) { h.style.fontSize = ''; return; }
    const probe = document.createElement('span');
    Object.assign(probe.style, { position: 'absolute', left: '-9999px', top: '0', visibility: 'hidden', whiteSpace: 'nowrap', fontFamily: cs.fontFamily, fontSize: full + 'px',
      fontWeight: cs.fontWeight, fontStyle: cs.fontStyle, letterSpacing: cs.letterSpacing, fontFeatureSettings: cs.fontFeatureSettings, fontKerning: cs.fontKerning });
    document.body.append(probe);
    const wide = t => { probe.textContent = t; return probe.getBoundingClientRect().width; };
    const all = wide(words.join(' ')), word = max(...words.map(wide));
    let need = all;   // one line, where it fits
    for (let j = 1; j < words.length; j++) need = min(need, max(wide(words.slice(0, j).join(' ')), wide(words.slice(j).join(' '))));
    probe.remove();
    /* below the figure (a narrow screen), as before: the longest word fits, and the whole title in about two lines */
    if (innerWidth < 1000) { const k = min(1, (col - 2) / word, all <= col ? 1 : col * 2 * .9 / all); h.style.fontSize = k < 1 ? (full * max(.8, k)).toFixed(1) + 'px' : ''; return; }
    const least = .6, k = min(1, (col - 3) / need);
    h.style.fontSize = k < 1 ? floor(full * max(least, k) * 10) / 10 + 'px' : '';
    short = k < least ? Math.ceil(need * least - (col - 3)) : 0;
  }
  /* a title still short of two lines takes room in the figure beside it, at its own height: up to the creature (in every way
     it moves) and the titles on it, with the gap the titles keep; once the figure is laid out */
  function widenTitle(bands) {
    const h = fitted; if (!h || !short || !F || !bands) return;
    h.style.marginLeft = '';
    const sr = F.stage.getBoundingClientRect(), hr = h.getBoundingClientRect(), top = hr.top - sr.top - GAP, bottom = hr.bottom - sr.top + GAP;
    if (hr.left < sr.right || bottom < 0 || top > F.H) return;   // the title is not beside the figure
    let e = edge(bands, top, bottom, 1) ?? 0;
    for (const l of F.labs) { const r = l.el.getBoundingClientRect(); if (r.bottom > hr.top - GAP && r.top < hr.bottom + GAP) e = max(e, r.right - sr.left); }
    const more = min(short, hr.left - sr.left - e - GAP);
    if (more > 0) h.style.marginLeft = -Math.ceil(more) + 'px';
  }
  /* the page drew the release again (same layout, new title): fit the new one */
  new MutationObserver(() => { const h = $('.feat .f-hd > h2'); if (h && h !== fitted) fitTitle(); }).observe(document.body, { childList: true, subtree: true });
  function layout() {
    fitTitle();
    const fig = $('[data-look-own="ab-figure"]'); if (!fig) { F = null; return; }
    const stage = $('.ab-stage', fig), cv = $('canvas', stage), w = Math.round(stage.clientWidth); if (!w) return;
    const rs = rowsOf(), byNum = new Map(rs.map((x, i) => [numOf(x, i), x])), count = rs.length ? max(...byNum.keys()) + 1 : 0;
    const lite = liteOf(w), kind = kindOf(), C = colours();
    const H = Math.round(w < 560 ? clamp(w * 1.08, 300, 470) : clamp(w * .82, 420, min(760, innerHeight * .86)));
    stage.style.height = H + 'px';
    /* where the songs go: titles beside it, its leader to the list beside it, or numbered pins */
    const rr = rs[0]?.getBoundingClientRect(), fr = stage.getBoundingClientRect(), beside = !!rr && rr.left >= fr.right - 2;
    const mode = !count ? 'none' : w < 560 ? 'pins' : count <= 5 ? 'plate' : beside ? 'column' : 'pins';
    const reach = mode === 'column' ? Math.max(0, Math.round(rr.left - fr.right)) : 0;
    const ratio = lite ? 1 : min(devicePixelRatio || 1, 1.75), CW = w + reach;
    if (cv.width !== Math.ceil(CW * ratio) || cv.height !== Math.ceil(H * ratio)) { cv.width = Math.ceil(CW * ratio); cv.height = Math.ceil(H * ratio); }
    cv.style.width = CW + 'px'; cv.style.height = H + 'px';
    const s = min(w / (mode === 'plate' ? 1000 : 640), H / 690) * FIT[kind] * (w < 560 ? 1.05 : 1);   // titles beside it need room on both sides
    /* titles beside it: where one side has more room past the figure than the other, the creature stands a little towards it */
    const out = mode === 'plate' ? outside(fig, stage) : { l: 0, r: 0 }, cx = w / 2 - clamp((out.l - out.r) / 2, -48, 48);
    F = { fig, stage, cv, ctx: cv.getContext('2d'), w, H, CW, ratio, lite, kind, C, count, byNum, mode, s, cx, out, cy: H / 2, labs: [], onI: -1, hover: -1, aim: F?.aim || 0, turn: F?.turn || 0, t: F?.t || 0, last: 0 };
    $('.ab-cap', fig).textContent = NAMES[kind];
    fig.dataset.mode = mode;
    labels();
    const args = [kind, L.key, lite ? 1 : 1.75, { acc: C.acc, ink: C.ink, light: C.light }], sig = JSON.stringify(args);
    if (sig !== G.args && sig !== G.pending) {
      G.pending = sig;
      grow(args).then(g => { if (G.pending !== sig) return; G.pending = ''; G.args = sig; G.g = g; G.imgs = g.parts.map(picture); fig.classList.add('ab-ready'); if (F) { F.onI = -2; labels(); } sync(); paint(); run(); });
    }
    sea(); sync(); paint(); run();
  }
  /* the titles beside the creature (a short release on a wide figure): pictures of the rows, a click plays the row */
  /* how far the drawn body reaches at each height (4 px bands), over the ways it moves through a song: titles keep clear of it */
  const GAP = 18;
  function reach(g) {
    const pts = g.parts.map(({ n, buf }) => { const out = [], k = 700 / n, step = max(1, round(n / 150));
      for (let j = 0; j < n; j += step) for (let i = 0; i < n; i += step) if (buf[(j * n + i) * 4 + 3] > 64) out.push([(i + .5) * k - 350, (j + .5) * k - 350]);
      return out; });
    const bands = new Map();
    for (let q = 0; q < 36; q++) {
      const st = { t: q * 1.73, p: q / 36, lv: (q % 4) / 3, ls: (floor(q / 4) % 3) / 2, turn: q % 3 - 1, still: false }, M = [matrix(g, st, 0), matrix(g, st, 1)];
      for (const j of [0, 1]) for (const p of pts[j]) { const [x, y] = ap(M[j], p), b = floor(y / 4), r = bands.get(b);
        if (!r) bands.set(b, [x, x]); else { if (x < r[0]) r[0] = x; if (x > r[1]) r[1] = x; } }
    }
    return bands;
  }
  /* the body's outer edge on one side between two heights (none: -1) */
  function edge(bands, top, bottom, side) { let e = null;
    for (let b = floor(top / 4); b <= floor(bottom / 4); b++) { const r = bands.get(b); if (r) e = e === null ? r[side > 0 ? 1 : 0] : side > 0 ? max(e, r[1]) : min(e, r[0]); }
    return e; }
  /* how far titles may reach past the figure on each side: into the page's margin where it is wide (up to 120 px, 24 px
     at most half the margin), never into what stands beside the figure (the release's cover and list) */
  function outside(fig, stage) {
    const fr = stage.getBoundingClientRect(); let r = (innerWidth - fr.right - 24) / 2, l = (fr.left - 24) / 2;   // half the margin: they stay near the page's own edge
    for (const k of fig.parentElement.children) { if (k === fig) continue; const b = k.getBoundingClientRect();
      if (!b.width || b.bottom <= fr.top || b.top >= fr.bottom) continue;
      if (b.left >= fr.right - 1) r = min(r, b.left - fr.right - 16); else if (b.right <= fr.left + 1) l = min(l, fr.left - b.right - 16); }
    return { r: clamp(r, 0, 120), l: clamp(l, 0, 120) };
  }
  function labels() {
    const holder = $('.ab-labs', F.stage); holder.replaceChildren(); F.labs = [];
    if (F.mode !== 'plate') return;
    const dx = DX[F.kind] || DX0, bands = G.g && G.g.kind === F.kind ? reach(G.g) : null, out = F.out;
    for (let i = 0; i < F.count; i++) {
      const row = F.byNum.get(i), side = i % 2 ? 1 : -1, fog = row?.classList.contains('fog-row'), title = fog ? '' : (row?.querySelector('.tt b') || row?.querySelector('.tt'))?.textContent || '';
      let x = F.cx + side * dx[i] * F.s; x = side > 0 ? min(x, F.w - 170) : max(x, 170);
      const y = clamp(F.cy + DY[i] * F.s, 22, F.H - 22);
      /* a locked song: its number only, as its row hides its title, and nothing to press, as it cannot play */
      const el = fog ? L.el('span.ab-lab.ab-fog', { 'data-i': i, 'data-side': side > 0 ? 'r' : 'l', style: `left:${x.toFixed(1)}px;top:${y.toFixed(1)}px` }, L.el('span.ab-n', {}, String(i + 1).padStart(2, '0')), L.el('span.ab-t'))
        : L.el('button.ab-lab', { type: 'button', tabindex: '-1', 'data-i': i, 'data-side': side > 0 ? 'r' : 'l', style: `left:${x.toFixed(1)}px;top:${y.toFixed(1)}px`,
        onclick: () => row?.click(), onpointerenter: e => { if (e.pointerType === 'mouse') hover(i); }, onpointerleave: () => hover(-1) },
        L.el('span.ab-n', {}, String(i + 1).padStart(2, '0')), L.el('span.ab-t', {}, title.trim()));
      holder.append(el);
      /* as wide as the room on its side allows (a long name then takes two lines where there is room), and clear of the body:
         the title's own lines, and the gap above and below them; with little room it wraps narrower, never onto the body */
      const room = side > 0 ? F.w + out.r : out.l, fit = () => { el.style.maxWidth = clamp(side > 0 ? room - x : x + room, 96, 236).toFixed(0) + 'px'; };
      fit();
      if (bands) { const t = el.firstChild.getBoundingClientRect(), last = el.lastChild.getBoundingClientRect(), h = max(t.bottom, last.bottom) - min(t.top, last.top);
        const e = edge(bands, y - h / 2 - GAP, y + h / 2 + GAP, side);
        if (e !== null) { x = side > 0 ? max(x, e + GAP) : min(x, e - GAP); fit(); const wd = min(el.getBoundingClientRect().width, parseFloat(el.style.maxWidth));   // the width just set (a reading may still be the last one)
          x = side > 0 ? min(x, room - wd) : max(x, wd - room); el.style.left = x.toFixed(1) + 'px'; } }
      F.labs.push({ el, x, y, side, i });
    }
    widenTitle(bands);
  }
  function hover(i) {
    if (!F || F.hover === i) return; F.hover = i;
    for (const [n, r] of F.byNum) r.classList.toggle('ab-hover', n === i);
    for (const l of F.labs) l.el.classList.toggle('ab-hover', l.i === i);
    if (!looping) paint();
  }
  /* which song plays, from the rows (the page marks it .on) */
  function sync() {
    if (!F) return;
    let on = -1; for (const [i, r] of F.byNum) if (r.classList.contains('on')) on = i;
    if (on !== F.onI) {
      F.onI = on;
      for (const l of F.labs) l.el.classList.toggle('on', l.i === on);
      const g = G.g;
      if (g && on >= 0 && !L.reduced.matches) { const [x, y] = anchor(g, on, on); F.aim = clamp(-(x * cos(g.angle) - y * sin(g.angle)) / 150, -1, 1); if (abs(F.aim - F.turn) < .15) F.aim = clamp(F.aim + (F.aim > 0 ? -.44 : .44), -1, 1); }
    }
  }
  /* where a song's point is on the creature (body or trailing plate) */
  const tail = (g, i) => +((g.kind === 0 || g.kind >= 6 && g.kind <= 8) && i % 5 >= 3 || g.kind === 10 && i % 5 < 3);
  function anchor(g, i, on) {
    if (g.lure && i === on) return g.lure;
    const k = i % 5, group = floor(i / 5), pt = g.anchors[k]; if (!group) return pt;
    const gg = (group - 1) % 3 + 1;
    if (g.extra) return g.extra[gg - 1][k];
    const t = gg * .115, q = g.anchors[(k + 1) % 5]; return [mix(pt[0], q[0], t), mix(pt[1], q[1], t)];
  }

  /* ------------------------------------------------------------ one frame */
  function matrix(g, st, part) {
    const s = F.s, f = st.t * g.rate + g.phase, pos = st.still ? 0 : st.p * tau, lv = st.lv, loud = st.ls, turn = st.turn;
    const pulse = (lv - loud) * .065 + loud * .018;
    const a = g.angle + .034 * sin(f * .67) + .12 * sin(pos) + turn * .147;
    let sx = s * (1 + .022 * sin(f * 1.38) + pulse + .05 * turn * turn), sy = s * (1 - .021 * sin(f * 1.38) - pulse * .7);
    const drift = F.mode === 'pins' ? .54 : 1, x = F.cx + s * (7 * sin(f * .59) + 23 * sin(pos) + turn * 19) * drift, y = F.cy + s * (8 * cos(f * .85) + 14 * (cos(pos) - 1)) * drift;
    let shear = turn * .058; const bodyY = sy;
    if (part) {
      if (g.kind === 4) { sy *= 1 + loud * .1; sx *= 1 + loud * .1; }
      else { const c = [1, .72, .28, 1, 1, .21, .65, .72, .57, .11, .21][g.kind]; sy *= 1 + (.04 * sin(f) + loud * .16) * c; shear += .064 * sin(f * .82 + pos) * c; }
    }
    const A = sx * cos(a), B = sx * sin(a), Cc = -sy * sin(a) + s * shear, D = sy * cos(a);
    return [A, B, Cc, D, x - (Cc + bodyY * sin(a)) * g.pivot, y - (sy - bodyY) * cos(a) * g.pivot];
  }
  const ap = ([a, b, c, d, x, y], [u, v]) => [x + u * a + v * c, y + u * b + v * d];
  let ctx = null;
  const circle = (x, y, r, c, o = 1, w = 0) => { ctx.globalAlpha = o; ctx.beginPath(); ctx.arc(x, y, max(0, r), 0, tau); if (w) { ctx.lineWidth = w; ctx.strokeStyle = c; ctx.stroke(); } else { ctx.fillStyle = c; ctx.fill(); } };
  const line = (pts, c, o = 1, w = 1) => { ctx.globalAlpha = o; ctx.beginPath(); pts.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])); ctx.strokeStyle = c; ctx.lineWidth = w; ctx.stroke(); };
  const shine = (x, y, r, c) => { for (let i = F.lite ? 2 : 4; i >= 1; i--) circle(x, y, r * (1 + i * i * .42), c, .068); circle(x, y, r, c); };
  function paint() {
    if (!F || !G.g || !F.fig.isConnected) return;
    const g = G.g, now = L.now(), still = L.reduced.matches, C = F.C, lite = F.lite;
    const playing = !!now.playing && !still, lv = playing ? clamp(now.level || 0) : 0, ls = playing ? clamp(now.level_slow || 0) : 0;
    const p = F.onI >= 0 ? clamp(now.p || 0) : 0, st = { t: still ? 0 : F.t, p: still ? 0 : p, lv, ls, turn: still ? 0 : F.turn, still };
    ctx = F.ctx; ctx.setTransform(F.ratio, 0, 0, F.ratio, 0, 0); ctx.clearRect(0, 0, F.CW, F.H); ctx.lineJoin = ctx.lineCap = 'round';
    const M = [matrix(g, st, 0), matrix(g, st, 1)];
    /* the two plates */
    for (const j of [1, 0]) { const img = G.imgs[j], m = M[j], k = 700 / img.width, o = ap(m, [-350, -350]);
      ctx.save(); ctx.globalAlpha = min(1, .86 + .13 * lv + .09 * ls); ctx.transform(m[0] * k, m[1] * k, m[2] * k, m[3] * k, o[0], o[1]); ctx.drawImage(img, 0, 0); ctx.restore(); }
    /* the comb jelly's rows: two waves of light down each */
    if (g.combs.length && !still) { const reach = lite ? 3 : 6;
      for (let i = 0; i < g.combs.length; i++) { const { row, v } = g.combs[i];
        for (let k = 0; k < 2; k++) { const f = (st.t * g.rate * .245 + p * 4 + i * .041 + k * .5) % 1, mid = f * row.length;
          for (let j = max(0, Math.ceil(mid - reach)); j <= min(row.length - 1, mid + reach); j++) { const u = (j - mid) / reach, a = (1 - u * u) * v * min(1, f * 12, (1 - f) * 12), pts = row[j].map(q => ap(M[0], q));
            if (!lite) line(pts, C.acc, a * .17, 11 * F.s); line(pts, C.acc, a * (.43 + .4 * ls), 6 * F.s); line(pts, C.ink, a * (.76 + .24 * lv), 2.2 * F.s); } } } }
    /* the lure */
    if (g.lure) { const [x, y] = ap(M[0], g.lure), r = F.s * (19 + lv * 21 + ls * 19), n = lite ? 4 : 18;
      for (let j = n; j; j--) circle(x, y, r * (.45 + 1.64 * j / n), C.acc, (.31 + lv * .28) / n); circle(x, y, r * .54, C.ink, .38); }
    /* fine strands ride a travelling wave over the plates, and particles travel along the creature's lines */
    const paths = g.lights;
    if (!still && paths.length) {
      if (![4, 5, 9, 10].includes(g.kind)) { let q = lite ? 4 : 14;
        for (const { path, layer } of paths) { if (!layer) continue; const strand = [];
          for (let j = 0; j < path.length; j += 2) { const u = j / path.length, ph = q + p * tau + st.t * g.rate; strand.push(ap(M[1], [path[j][0] + u * 13 * sin(ph * 1.32 - u * 9), path[j][1] + u * 6 * cos(ph - u * 12)])); }
          line(strand, C.acc, .37, .62); if (!--q) break; } }
      const atoms = ATOMS[g.kind][lite ? 1 : 0], shineEvery = lite ? 19 : 11;
      for (let i = 0; i < atoms; i++) {
        const { path, layer } = paths[(i * 71 + floor(i / 71)) % paths.length]; if (path.length < 2) continue;
        const m = M[layer], f = (i * .618034 + st.t * g.rate * (.045 + .012 * (i % 8)) + p * 3) % 1, u = (path.length - 1) * f, j = min(path.length - 2, floor(u)), k = u - j;
        const [x, y] = ap(m, [mix(path[j][0], path[j + 1][0], k), mix(path[j][1], path[j + 1][1], k)]);
        const r = (.36 + .7 * sin(PI * f)) * (.64 + .35 * sin(st.t + i * 4.3)) * max(F.s, .8) * (.94 + .47 * lv);
        if (i % shineEvery === 0) shine(x, y, r * 1.45, C.acc); else circle(x, y, r, C.light ? C.acc : C.ink, .79);
      }
    }
    songs(g, M, st);
    ctx.globalAlpha = 1;
  }
  /* the songs on the creature */
  function songs(g, M, st) {
    const C = F.C, on = F.onI, mode = F.mode, lv = st.lv, mono = L.css('mono') || 'monospace'; if (mode === 'none') return;
    const at = i => ap(M[tail(g, i)], anchor(g, i, on));
    const halo = (x, y, r) => { for (let k = F.lite ? 2 : 4; k > 0; k--) circle(x, y, r + k * (5 + lv * 3), C.acc, .064 + .05 * lv); };
    const pin = (x, y, lit, big) => { const r = big ? 13 : 8; if (lit) halo(x, y, r);
      circle(x, y, r, C.bg, .85); circle(x, y, r, lit ? C.acc : C.ink, lit ? .95 : .61, 1); circle(x, y, big ? 5.4 : 3.1, lit ? C.acc : C.ink); };
    /* a leader: from the title (or the row) to the point, bent once; the playing one carries a spark as far as the song has come */
    const leader = (ex, ey, side, x, y, lit, spark) => {
      const knee = ex - side * clamp(abs(ex - x) * .29, 12, 52), pts = [[ex, ey], [knee, ey], [x, y]];
      line(pts, C.bg, .5, 2); line(pts, lit ? C.acc : C.ink, lit ? .78 : .52, .85);
      if (spark && !st.still && st.p > 0) { const a = abs(knee - ex), b = hypot(x - knee, y - ey), d = (a + b) * st.p;
        const q = d < a ? [mix(ex, knee, d / a), ey] : [mix(knee, x, (d - a) / b), mix(ey, y, (d - a) / b)];
        line(d < a ? [pts[0], q] : [pts[0], pts[1], q], C.acc, 1, 1.35); shine(q[0], q[1], 2.4, C.acc); } };
    if (mode === 'plate') {
      for (const l of F.labs) { const [x, y] = at(l.i), lit = l.i === on || l.i === F.hover;
        leader(l.x - l.side * 6, l.y, l.side, x, y, lit, l.i === on); pin(x, y, lit, l.i === on); }
      return;
    }
    if (mode === 'column') {
      const fr = F.stage.getBoundingClientRect();
      for (const i of [...new Set([on, F.hover])].filter(i => i >= 0)) { const row = F.byNum.get(i);
        if (!row) { if (i === on) { const [x, y] = at(i); numbered(x, y, i, true); } continue; }   // a song the short list leaves out: its numbered pin
        const rr = row.getBoundingClientRect(), ey = clamp(rr.top + rr.height / 2 - fr.top, 12, F.H - 12), [x, y] = at(i);
        leader(F.CW - 2, ey, 1, x, y, true, i === on); pin(x, y, true, i === on); }
      return;
    }
    /* pins: five at a time, the five around the playing song */
    const group = floor(max(0, on) / 5), placed = [];
    for (let i = group * 5; i < min(F.count, group * 5 + 5); i++) {
      let [x, y] = at(i); x = clamp(x, 16, F.w - 16); y = clamp(y, 16, F.H - 16);
      for (const [a, b] of placed) { const d = hypot(x - a, y - b); if (d < 31) { x = a + 31 * (d ? (x - a) / d : 0); y = b + 31 * (d ? (y - b) / d : 1); } }
      placed.push([x, y]);
      numbered(x, y, i, i === on || i === F.hover);
    }
    function numbered(x, y, i, lit) { const r = 12;
      if (lit) halo(x, y, r);
      circle(x, y, r, C.bg, .85); circle(x, y, r, lit ? C.acc : C.ink, lit ? .95 : .61, 1);
      if (i === on) circle(x, y, r - 1, C.acc);
      ctx.globalAlpha = 1; ctx.fillStyle = i === on ? C.bg : lit ? C.acc : C.ink; ctx.font = `700 11px ${mono}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(String(i + 1).padStart(2, '0'), x, y + .8); }
  }

  /* ------------------------------------------------------------ the loop: every frame while the creature is in view */
  let looping = 0, inView = true;
  const io = 'IntersectionObserver' in window ? new IntersectionObserver(es => { for (const e of es) inView = e.isIntersecting; run(); }) : null;
  function run() {
    if (looping || !F || !G.g || L.reduced.matches || document.hidden || !inView) return;
    F.last = performance.now();
    const step = now => {
      looping = 0; if (!F || !G.g || L.reduced.matches || document.hidden || !inView || !F.fig.isConnected) return;
      const dt = clamp((now - F.last) / 1000, 0, .1); F.last = now; F.t += dt; F.turn += (F.aim - F.turn) * (1 - Math.exp(-dt * 2.7));
      paint(); looping = requestAnimationFrame(step);
    };
    looping = requestAnimationFrame(step);
  }
  document.addEventListener('visibilitychange', run);
  L.reduced.addEventListener?.('change', () => { paint(); run(); });

  /* ------------------------------------------------------------ the water: a soft light in the deep and drifting specks, once per size */
  function sea() {
    const old = $('[data-look-own="ab-sea"]'), el = old || L.el('div.ab-sea', { 'aria-hidden': 'true' }, L.el('canvas'));
    const C = colours(), W = min(innerWidth, 1600), Hh = min(innerHeight, 1200), sig = [W, Hh, C.bg, C.acc, C.light].join();
    if (el.dataset.sig !== sig) { el.dataset.sig = sig;
      const cv = $('canvas', el), n = round(W / 2), m = round(Hh / 2); cv.width = n; cv.height = m;
      const c = cv.getContext('2d'), R = L.rand(715);
      const gr = c.createRadialGradient(n * .64, m * .42, 0, n * .64, m * .42, max(n, m) * .7);
      gr.addColorStop(0, C.acc + (C.light ? '12' : '1c')); gr.addColorStop(1, C.acc + '00'); c.fillStyle = gr; c.fillRect(0, 0, n, m);
      for (let i = 0; i < n * m / 900; i++) { const x = R() * n, y = R() * m, q = R() ** 6; c.globalAlpha = (.08 + q * .5) * (C.light ? .5 : 1); c.fillStyle = C.acc; c.beginPath(); c.arc(x, y, q > .74 ? 1.6 : .55, 0, tau); c.fill(); }
    }
    L.own('ab-sea', el, document.body, 'prepend');
  }

  /* ------------------------------------------------------------ the page */
  let resized = 0, watched = null;
  const relayout = () => { cancelAnimationFrame(resized); resized = requestAnimationFrame(layout); };
  addEventListener('resize', relayout);
  document.fonts?.ready.then(relayout);   // the title's lines and the titles' widths are measured in the page's own type
  const ro = 'ResizeObserver' in window ? new ResizeObserver(() => { const w = F && Math.round(F.stage.clientWidth); if (!F || (w && w !== F.w)) relayout(); }) : null;
  /* a row under the pointer or the keyboard's focus: its point lights (and in a column, a second leader) */
  const near = e => { if (!F) return; const r = e.target.closest?.('.tracks .row'); let i = -1;
    if (r) for (const [n, x] of F.byNum) if (x === r) i = n;
    if (!e.target.closest?.('.ab-lab')) hover(i); };
  document.addEventListener('pointerover', e => { if (e.pointerType === 'mouse') near(e); });
  document.addEventListener('focusin', near);
  L.use({
    view(where) {
      /* the admin keeps its own look, as with every design: no water and no creature there (a page left for the admin takes them away) */
      if (where === 'admin') { $('[data-look-own="ab-sea"]')?.remove(); $('[data-look-own="ab-figure"]')?.remove(); F = null; return; }
      sea();
      let place = null;
      if (where === 'home') { const feat = $('.feat'); place = feat ? [feat, 'prepend'] : $('[data-part~="hero"]') ? [$('[data-part~="hero"]'), 'append'] : null; }
      else if (where === 'release') { const main = $('[data-part~="main"]'); if (main && $('.tracks', main)) place = [main, 'prepend']; }
      if (!place) { $('[data-look-own="ab-figure"]')?.remove(); F = null; return; }
      const fig = $('[data-look-own="ab-figure"]') || figure();
      L.own('ab-figure', fig, place[0], place[1]);
      if (fig.parentNode !== place[0]) place[0][place[1]](fig);
      if (watched !== fig) { watched = fig; io?.disconnect(); io?.observe(fig); ro?.disconnect(); ro?.observe(fig); if (G.g) fig.classList.add('ab-ready'); }
      relayout();
    },
    /* the music moved: the song that plays may have changed; the loop draws, or (calm, paused) one frame now */
    tick() { if (!F) return; const before = F.onI; sync(); if (!looping || before !== F.onI) { paint(); run(); } },
    theme() { G.args = ''; relayout(); },
  });
})();
