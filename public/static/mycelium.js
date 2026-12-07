/* Mycel — the mycelium: a small growth simulator and its drawing. No dependencies; a plain script, so any page can
   load it before its own (the site's app.js does, and so does Mycel's own site). It only knows canvases and numbers:
   where a colony grows, and what it means there, is the page's business.

   After the individual-based models of fungal colonies:
   - Growth happens only at hyphal tips (apical extension). Tips meander a little (a correlated random walk) and steer
     away from mycelium they sense ahead of them: negative autotropism, as in the Neighbour-Sensing model (Meškauskas,
     Fricker & Moore 2004), strongest at the sparse margin.
   - Branches form just behind the tip once a stretch of hypha has grown without one (a hyphal growth unit), on
     alternating sides, at ~72° ± 13° (lateral branching angles measured in Podospora anserina are 70–80°). Now and then
     a tip splits in two: an "operating" hypha at the wider angle and an "exploratory" one at the narrow angle.
   - Apical dominance: branches start slowly, stay thinner and grow slower than the hypha they came from.
   - Foraging: a few invisible nutrient patches per colony. On them it branches densely and slowly (exploitation);
     between them it sends fast, sparse explorers.
   - In the mature colony, tips that meet older hyphae can fuse (anastomosis), so the tree becomes a network; crowded
     tips stall. When growth stops, the oldest main hyphae thicken a little, as cords do.
   - Each growing tip glows faintly (the Spitzenkörper, the tip's growth centre).
   Each visit gets its own colony: a random number mixed with what the browser can say about this visit (local time,
   time zone, language, screen size, pixel density). Nothing of it leaves the browser. The local hour also sets a
   gentle "humidity" (damp before dawn, dry in the afternoon) that nudges growth speed and branching.

   A colony enters from the edges of its area (P.entries points along `zones`), or starts anywhere: C.sow(x, y, angle)
   puts a tip at a point, heading that way (P.entries: 0 for a colony that only grows from sown points). */
let MYC_SEED = 0;
function myceliumSeed() {
  if (MYC_SEED) return MYC_SEED;
  const rnd = new Uint32Array(1); crypto.getRandomValues(rnd);
  const visit = [rnd[0], Date.now(), new Date().getTimezoneOffset(), navigator.language, screen.width, screen.height, devicePixelRatio, navigator.hardwareConcurrency || 0].join('|');
  let x = 2166136261; for (const c of visit) x = Math.imul(x ^ c.charCodeAt(0), 16777619) >>> 0;   // FNV-1a
  return (MYC_SEED = x || 1);
}
const mycHumid = () => { const d = new Date(), hr = d.getHours() + d.getMinutes() / 60; return +(1 + .14 * Math.cos((hr - 5) / 24 * 2 * Math.PI)).toFixed(2); };   // 1.14 at 5 am, 0.86 at 5 pm
/* the knobs, as the lab shows them */
const MYC_DEFAULTS = () => ({ humid: mycHumid(), angle: 72, unit: 34, avoid: 5, fuse: 35, entries: 2, patches: 3, speed: 1 });
const MYC_KNOBS = [
  ['humid', 'Humidity', .6, 1.4, .01, v => v.toFixed(2) + '×'],
  ['angle', 'Branch angle', 20, 120, 1, v => v + '°'],
  ['unit', 'Growth unit', 8, 80, 1, v => v + '\u00a0px'],   // hypha grown per branch
  ['avoid', 'Self-avoidance', 0, 20, 1, v => String(v)],
  ['fuse', 'Fusion chance', 0, 100, 1, v => v + '%'],
  ['entries', 'Entry points', 1, 6, 1, v => String(v)],
  ['patches', 'Nutrient patches', 0, 8, 1, v => String(v)],
  ['speed', 'Speed', 1, 16, 1, v => v + '×']];

/* the colony itself: pure simulation, no drawing. dim: rectangles (the text) where hyphae are drawn faint */
function mycColony(W, H, seed, P, dim = [], zones = null, box = null, most = 12000) {
  let x = seed >>> 0 || 1; const rand = () => (x = (x * 1664525 + 1013904223) >>> 0) / 2 ** 32;
  const gauss = () => { let u = 0, v = 0; while (!u) u = rand(); while (!v) v = rand(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
  const CELL = 5, gw = Math.ceil(W / CELL) + 1, gh = Math.ceil(H / CELL) + 1;
  const C = { W, H, tips: [], segs: [], len: 0, steps: 0, done: false, maxLen: Math.min(W * H * .09, most),   // larger areas get an airier colony (each place sets its own most)
    count: new Uint8Array(gw * gh), owner: new Int32Array(gw * gh).fill(-1), when: new Int32Array(gw * gh), nextId: 0 };
  const m = Math.min(W, H);
  const fb = box || { x0: .12, x1: .88, y0: .12, y1: .88 };   // where the nutrient patches may lie (fractions of the area)
  const food = Array.from({ length: P.patches }, () => ({ x: W * (fb.x0 + rand() * (fb.x1 - fb.x0)), y: H * (fb.y0 + rand() * (fb.y1 - fb.y0)), r: m * (.16 + rand() * .18) }));
  const onFood = (px, py) => food.some(f => (px - f.x) ** 2 + (py - f.y) ** 2 < f.r * f.r);
  /* how strongly to draw at a point: a quarter right on the words, rising in steps to full strength ~26 px away */
  const dimAt = (px, py) => {
    let d = 1e9;
    for (const b of dim) { const dx = Math.max(b.x - px, 0, px - b.x - b.w), dy = Math.max(b.y - py, 0, py - b.y - b.h); d = Math.min(d, Math.hypot(dx, dy)); if (!d) break; }
    if (d >= MYC_FADE) return 1;
    const k = d / MYC_FADE, f = MYC_DIM + (1 - MYC_DIM) * k * k * (3 - 2 * k);   // smoothstep
    return MYC_LEVELS.reduce((a, l) => Math.abs(l - f) < Math.abs(a - f) ? l : a);   // a few steps, so drawing can batch them
  };
  const out = (px, py) => px < .5 || py < .5 || px > W - .5 || py > H - .5;
  const cellAt = (px, py) => { const cx = Math.floor(px / CELL), cy = Math.floor(py / CELL); return cx < 0 || cy < 0 || cx >= gw || cy >= gh ? -1 : cy * gw + cx; };
  const density = (px, py, id) => { const c = cellAt(px, py); return c < 0 ? 0 : C.owner[c] === id ? 0 : C.count[c]; };
  const tip = (px, py, a, order, parent) => C.tips.push({ id: C.nextId++, x: px, y: py, a, order, age: 0, since: 0, side: rand() < .5 ? 1 : -1, trail: [[px, py]], parent, alive: true });
  /* entry points on the edges, only along the given stretches (edge t/r/b/l, from, to as fractions), weighted by
     their length; tips head inwards, a little fanned out */
  const Z = (zones || [['t', 0, 1], ['r', 0, 1], ['b', 0, 1], ['l', 0, 1]]).map(([e, f, t]) => ({ e, f, t, n: (e === 't' || e === 'b' ? W : H) * (t - f) }));
  const zsum = Z.reduce((a, z) => a + z.n, 0);
  for (let i = 0; i < P.entries; i++) {
    let pick = rand() * zsum, z = Z[0]; for (const zz of Z) { if (pick < zz.n) { z = zz; break; } pick -= zz.n; }
    const along = z.f + (z.t - z.f) * (.06 + rand() * .88);
    const [px, py, a] = z.e === 't' ? [W * along, 1, Math.PI / 2] : z.e === 'r' ? [W - 1, H * along, Math.PI] : z.e === 'b' ? [W * along, H - 1, -Math.PI / 2] : [1, H * along, 0];
    tip(px, py, a + gauss() * .35, 0, -1);
    if (rand() < .5) tip(px, py, a + gauss() * .6, 0, -1);
  }
  C.sow = (px, py, a) => tip(px, py, a + gauss() * .35, 0, -1);   // a start point anywhere, heading a (a little fanned out, like the entries)
  const ang = P.angle * Math.PI / 180, avoid = P.avoid / 100, fuse = P.fuse / 100;
  C.step = () => {
    if (C.done) return [];
    const segs = [], born = [];
    C.steps++;
    for (const t of C.tips) {
      if (!t.alive) continue;
      t.age++;
      const fill = C.len / C.maxLen;   // how grown the colony is; near the end, tips stall one by one
      if (fill > .8 && rand() < (fill - .8) * .04) { t.alive = false; continue; }
      const food = onFood(t.x, t.y);
      const sd = 7, sl = density(t.x + Math.cos(t.a - .45) * sd, t.y + Math.sin(t.a - .45) * sd, t.id), sr = density(t.x + Math.cos(t.a + .45) * sd, t.y + Math.sin(t.a + .45) * sd, t.id);
      t.a += gauss() * .07 + Math.max(-.14, Math.min(.14, (sl - sr) * avoid));
      const v = .62 * P.humid * Math.pow(.72, t.order) * (t.parent === -1 ? 1 : Math.min(1, .3 + t.age / 40)) * (food ? .75 : 1.2);   // germ tubes go at once; branches start slowly
      let nx = t.x + Math.cos(t.a) * v, ny = t.y + Math.sin(t.a) * v;
      if (out(nx, ny)) {   // the card's edge: most tips turn back along it, some stop there (small cards would empty out otherwise)
        if (t.age < 20 || rand() < .35) { t.alive = false; continue; }
        t.a += (rand() < .5 ? 1 : -1) * (1.2 + rand() * .8); nx = t.x + Math.cos(t.a) * v; ny = t.y + Math.sin(t.a) * v;
        if (out(nx, ny)) { t.alive = false; continue; }
      }
      const c = cellAt(nx, ny);
      if (c >= 0 && C.owner[c] !== -1 && C.owner[c] !== t.id && C.owner[c] !== t.parent) {
        if (C.steps - C.when[c] > 60 && C.steps > 160 && rand() < fuse) { segs.push([t.x, t.y, nx, ny, t.order, dimAt(nx, ny)]); t.alive = false; continue; }   // anastomosis
        if (C.count[c] > 3 && rand() < .25) { t.alive = false; continue; }   // too crowded: the tip stalls
      }
      segs.push([t.x, t.y, nx, ny, t.order, dimAt((t.x + nx) / 2, (t.y + ny) / 2)]);
      C.len += v; t.x = nx; t.y = ny; t.since += v;
      if (c >= 0) { if (C.count[c] < 255) C.count[c]++; C.owner[c] = t.id; C.when[c] = C.steps; }
      t.trail.push([nx, ny]); if (t.trail.length > 14) t.trail.shift();
      const unit = (food ? P.unit * .42 : P.unit) / P.humid * (.7 + rand() * .6);
      const room = C.tips.length + born.length < 480 && rand() > Math.max(0, C.len / C.maxLen - .6) * 2.5;   // branching thins out as the colony matures
      if (room && t.order < 4 && t.since > unit) {   // a lateral branch just behind the tip, alternating sides
        const [bx, by] = t.trail[Math.max(0, t.trail.length - 9)];
        born.push([bx, by, t.a + t.side * (ang + gauss() * .22), t.order + 1, t.id]);
        t.side = -t.side; t.since = 0;
      } else if (room && t.age > 30 && rand() < .0016) {   // an apical split: operating hypha (wide) and exploratory (narrow)
        born.push([t.x, t.y, t.a - (ang * .42 + gauss() * .1), t.order, t.id]); t.a += ang * .15 + gauss() * .06;
      }
    }
    for (const b of born) tip(...b);
    if (!C.tips.some(t => t.alive) || C.len >= C.maxLen * 1.5) C.done = true;
    if (C.tips.length > 700) C.tips = C.tips.filter(t => t.alive);
    for (const sg of segs) C.segs.push(sg);
    return segs;
  };
  C.dimAt = dimAt;
  return C;
}

/* drawing a colony on two canvases (hyphae, and the growing tips), in the theme's ink */
const mycInk = () => getComputedStyle(document.documentElement).getPropertyValue('--fg').trim() || '#e6e4dc';
const mycRgba = (hex, a) => { const n = parseInt(hex.replace('#', '').padEnd(6, '0').slice(0, 6), 16); return `rgba(${n >> 16 & 255},${n >> 8 & 255},${n & 255},${a})`; };
const MYC_STYLE = [[1, .26], [.8, .2], [.66, .16], [.56, .13], [.48, .1]];
const MYC_DIM = .25, MYC_FADE = 26, MYC_LEVELS = [.25, .4, .55, .7, .85, 1];   // on the words; fade distance; the steps in between
function mycSize(cv, W, H) { const d = Math.min(2, devicePixelRatio || 1); cv.width = W * d; cv.height = H * d; cv.getContext('2d').setTransform(d, 0, 0, d, 0, 0); }
function mycDraw(cv, segs) {
  const ctx = cv.getContext('2d'), col = mycInk();
  ctx.lineCap = 'round';
  for (const lv of MYC_LEVELS) for (let o = 0; o < MYC_STYLE.length; o++) {
    ctx.beginPath(); let any = false;
    for (const s of segs) if (s[4] === o && s[5] === lv) { ctx.moveTo(s[0], s[1]); ctx.lineTo(s[2], s[3]); any = true; }
    if (!any) continue;
    ctx.lineWidth = MYC_STYLE[o][0]; ctx.strokeStyle = mycRgba(col, MYC_STYLE[o][1] * lv); ctx.stroke();
  }
}
function mycTips(cv, C) {
  const ctx = cv.getContext('2d'), col = mycInk();
  ctx.clearRect(0, 0, C.W, C.H);
  if (C.done) return;
  for (const t of C.tips) if (t.alive) {
    const k = C.dimAt(t.x, t.y);
    ctx.fillStyle = mycRgba(col, .1 * k); ctx.beginPath(); ctx.arc(t.x, t.y, 2.6, 0, 7); ctx.fill();
    ctx.fillStyle = mycRgba(col, .6 * k); ctx.beginPath(); ctx.arc(t.x, t.y, .9, 0, 7); ctx.fill();
  }
}
function mycCords(cv, C) {   // once growth stops, the oldest main hyphae thicken a little
  const ctx = cv.getContext('2d'), col = mycInk();
  for (const lv of MYC_LEVELS) {
    ctx.beginPath(); for (const s of C.segs) if (s[4] === 0 && s[5] === lv) { ctx.moveTo(s[0], s[1]); ctx.lineTo(s[2], s[3]); }
    ctx.lineWidth = 1.6; ctx.strokeStyle = mycRgba(col, .08 * lv); ctx.stroke();
  }
}
function mycRedraw(base, tips, C) { base.getContext('2d').clearRect(0, 0, C.W, C.H); mycDraw(base, C.segs); if (C.done) mycCords(base, C); mycTips(tips, C); }
/* grow a colony on two canvases: animated while `run()` says so, or at once */
function mycGrower(base, tips, C, P, run) {
  let raf = 0, last = 0, owe = 0;
  const frame = now => {
    raf = 0; if (!base.isConnected || C.done || !run()) { last = 0; return; }
    /* time, not frames, sets the pace: 15 steps a second at speed 1, on any screen (catching up at most a few steps) */
    owe += last ? Math.min(6, (now - last) / (1000 / 15)) * P.speed : P.speed / 4; last = now;
    const segs = []; for (; owe >= 1 && !C.done; owe--) segs.push(...C.step());
    mycDraw(base, segs); mycTips(tips, C);
    if (C.done) { mycCords(base, C); mycTips(tips, C); return; }
    raf = requestAnimationFrame(frame);
  };
  return { go: () => { if (!raf && !C.done) { last = 0; raf = requestAnimationFrame(frame); } }, stop: () => { cancelAnimationFrame(raf); raf = 0; },
    finish: () => { while (!C.done) C.step(); mycRedraw(base, tips, C); } };
}
