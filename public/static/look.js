/* The look of an artist's page (Admin → Your page → Look): a preset, an accent, colours of one's own, the background,
   the type and the order of the home page's sections.

   One file for both sides, so they can never disagree: the Worker imports it and writes the colours into the page
   before it is shown (no flash of the old colours); the admin page loads it for the editor and its preview.

   A look only sets colour and font tokens of style.css, whose names never change. "Original" with the Ember accent is
   the stylesheet itself: for it nothing is written at all, so the page is exactly as it was before looks existed.
   Curated, not a free-for-all: text stays readable (4.5 : 1) and the accent visible (3 : 1) on every page, whatever
   is saved. Fonts are only ones every device has. */

/* [background, panel, text, quiet text, lines], light and dark; visitors switch between the two */
export const PRESETS = {
  original: { name: 'Original', light: ['#e9e8e0', '#f2f1ea', '#252926', '#656b65', '#c7cbc1'], dark: ['#121311', '#1a1b19', '#e6e4dc', '#8b8f88', '#2c2e2b'] },
  moss: { name: 'Moss', light: ['#e3e6dc', '#eef0e8', '#1f2a22', '#5b6a5e', '#c2cbbd'], dark: ['#0f1510', '#172019', '#e1e8de', '#89978b', '#26322a'] },
  clay: { name: 'Clay', light: ['#ece4da', '#f5efe7', '#2d2520', '#6f6158', '#d6c8ba'], dark: ['#16110e', '#201915', '#ece2d8', '#9a8b80', '#33291f'] },
  slate: { name: 'Slate', light: ['#e2e5ea', '#eef0f3', '#1e2430', '#5c6575', '#c3c9d3'], dark: ['#0e1117', '#161a22', '#e0e4ec', '#8a93a3', '#262c38'] },
  mono: { name: 'Mono', light: ['#f4f4f2', '#ffffff', '#111111', '#555555', '#d4d4d4'], dark: ['#0a0a0a', '#151515', '#f2f2f2', '#9a9a9a', '#2a2a2a'] },
};
/* name, on light, on dark. Ember is the stylesheet's own accent */
export const ACCENTS = {
  ember: ['Ember', '#b5502f', '#d0694a'], moss: ['Moss', '#4f7a4a', '#7fae78'], lagoon: ['Lagoon', '#2f6f8a', '#5fa6c4'],
  violet: ['Violet', '#6d55a8', '#a891e0'], gold: ['Gold', '#8a6a16', '#d1a640'], rose: ['Rose', '#a3445f', '#d9799a'],
};
/* headings only; running text stays as it is. Fonts every device has */
export const TYPES = {
  swiss: ['Swiss', 'Helvetica, as it was', 'var(--sans)'], editorial: ['Editorial', 'Georgia headings', 'var(--serif)'], typewriter: ['Typewriter', 'Mono headings', 'var(--mono)'],
};
/* look_back: under the page, the colour or a picture of one's own. 'grain' is from before textures: it reads as the colour with
   the texture Grain, as it always looked */
export const BACKS = ['none', 'grain', 'picture'];
/* the texture over the background (look_tex; '' for a site that never chose: then Grain if look_back says so). Its sliders,
   each a setting of its own: least, most, standard. Grain at its standard values is exactly the grain from before */
export const TEXTURES = { none: 'None', grain: 'Grain', grid: 'Grid', noise: 'Noise' };
export const TEX = { look_tex_a: [5, 80, 35, 'Texture amount'], look_tex_s: [1, 5, 3, 'Texture size'], look_grid_w: [1, 3, 1, 'Grid lines'], look_grid_s: [12, 96, 32, 'Grid spacing'],
  look_blur: [0, 24, 0, 'Picture blur'], look_fade: [20, 100, 100, 'How far the picture reaches'] };
const texNum = (st, k) => { const v = String(st[k] ?? ''), [lo, hi, std] = TEX[k]; return /^\d{1,3}$/.test(v) && +v >= lo && +v <= hi ? +v : std; };
/* The code view's values (look_tokens; Admin → Look → Code): tokens of the design system, each with its own rule. The
   three base colours are the own colours (look_mine) and the heading type is look_type; these are the rest. Colours are
   per mode, the others for both. Never free CSS: the setting is rewritten from what passes, and anything else is refused.
   [key, token, name, kind, least, most, the stylesheet's own] */
export const TOKENS = [
  ['panel', '--panel', 'Boxes', 'colour'], ['line', '--line', 'Lines', 'colour'], ['mut', '--mut', 'Quiet text', 'colour'],
  ['r', '--r', 'Small corners', 'px', 0, 12, 3], ['rm', '--r-m', 'Corners', 'px', 0, 24, 6], ['rl', '--r-l', 'Big corners', 'px', 0, 24, 8],
  ['ls', '--ls-heading', 'Heading spacing', 'em', -0.06, 0.04, -0.035], ['fw', '--fw-bold', 'Bold weight', 'weight', 400, 900, 800],
];
export const tokUnit = t => t[3] === 'px' ? 'px' : t[3] === 'em' ? 'em' : '';
export const tokRange = t => t[3] === 'px' ? `a whole number from ${t[4]} to ${t[5]} px` : t[3] === 'em' ? `from ${t[4]} to ${t[5]} em` : `from ${t[4]} to ${t[5]}, in hundreds`;
const tokNum = (t, v) => { if (typeof v === 'string' && !/^-?\d*\.?\d+$/.test(v.trim())) return null; const n = Number(v);
  if (v === '' || v == null || typeof v === 'boolean' || !Number.isFinite(n) || n < t[4] || n > t[5]) return null;
  return t[3] === 'weight' ? (n % 100 ? null : n) : t[3] === 'px' ? (Number.isInteger(n) ? n : null) : Math.round(n * 1000) / 1000; };
/* the values that pass, from look_tokens as saved. Never throws */
export function tokensOf(v) {
  let o = {}; try { o = JSON.parse(v || '{}') || {}; } catch {}
  const out = {};
  for (const m of ['light', 'dark']) { const c = {}; for (const t of TOKENS) if (t[3] === 'colour' && isHex(o?.[m]?.[t[0]])) c[t[0]] = o[m][t[0]].toLowerCase(); if (Object.keys(c).length) out[m] = c; }
  for (const t of TOKENS) if (t[3] !== 'colour' && o?.[t[0]] != null) { const n = tokNum(t, o[t[0]]); if (n != null) out[t[0]] = n; }
  return out;
}
/* The page's design (Admin → Your page → Look, above the colours): Today is the page as it always was and writes nothing.
   The others are a stylesheet and a small script each, static/looks/<name>.css and .js, loaded only when chosen, on top of
   static/looks/base.js (the named parts of the page, the playing position). tones: the look's own colours [background,
   text, accent] for the light version; they stand in for Original and Ember while the artist has not picked others, so
   another preset, accent or own colours always win. key: the look draws a picture of its own from a number of the
   artist's (look_key), kept in the site, so no two artists get the same picture and it never needs the hub. */
export const DESIGNS = {
  today: { name: 'Today', about: 'Quiet paper and ink: your page as it has always been.' },
  field: { name: 'Field', about: 'Your own stretch of land at the head of the page. The sun crosses it as a song plays.', key: true },
  signal: { name: 'Signal', about: 'A listening station: the playing song leads, drawn as a figure of its own, with a round time dial.', key: true, tones: ['#edfbff', '#111833', '#095fe2'] },
  /* retired: no longer offered, but a site that has it keeps it (Admin → Look offers Blueprint once) */
  flyer: { name: 'Flyer', about: 'A gig bill: big type, a cut-out moth, the dates up front and scissors on the seek line.', tones: ['#e1ff51', '#15151a', '#c3132d'], retired: 'blueprint' },
  tape: { name: 'Tape', about: 'A dubbing desk: your name on a cassette that winds as the music plays, the songs in sides.', tones: ['#e8e5db', '#202124', '#c83613'] },
  /* the paper decides the tones: cyanotype (white line on blue, also in the light version) or drafting film (blue line on pale
     film in the light version, the blue sheet in the dark one) */
  blueprint: { name: 'Blueprint', about: 'A drawing sheet: a sound machine of your own, drawn in as a song plays, the songs its parts list.', key: true,
    tones: ['#123f96', '#eef4ff', '#ffd84a'], paper: { cyanotype: ['Cyanotype', ['#123f96', '#eef4ff', '#ffd84a']], film: ['Drafting film', ['#f2f1ea', '#163f86', '#8a5c00']] } },
  /* the water and the glow decide the tones: dark water (the dark colours in both versions) or pale water (an engraving in ink
     on pale paper in the light version, the dark water in the dark one); each glow has its own colours for both */
  abyss: { name: 'Abyss', about: 'Deep water: a creature of light of your own carries the songs and moves with the music.', key: true,
    tones: ['#080b09', '#f8f6e9', '#d7ff64'], water: { deep: 'Dark water', pale: 'Pale water' },
    glow: { spore: ['Spore', ['#080b09', '#f8f6e9', '#d7ff64'], ['#f5f1df', '#172c22', '#346c34']], lagoon: ['Lagoon', ['#050d18', '#eef7ff', '#63e9ff'], ['#e9f4f3', '#13293e', '#006482']],
      coral: ['Coral', ['#130915', '#fff1e9', '#ff967e'], ['#fff0e5', '#391f31', '#a13343']] } },
};
/* Abyss's creature: drawn from the key (all eleven), or one the artist picked */
export const SPECIES = { medusa: 'Medusa', comb: 'Comb jelly', siphonophore: 'Siphonophore', seapen: 'Sea pen', radiolarian: 'Radiolarian', angler: 'Anglerfish',
  vampire: 'Vampire squid', glass: 'Glass squid', dumbo: 'Dumbo octopus', salp: 'Salp chain', tubeworms: 'Tube worms' };
/* Blueprint's machine: drawn from the key (one of the first six), or one the artist picked; the projector is only ever picked */
export const MACHINES = { horn: 'Horn resonator', loop: 'Loop transport', fork: 'Fork array', bellows: 'Bellows organ', valve: 'Valve bridge', pin: 'Pin sequencer', subsonic: 'Subsonic pulse machine' };
/* the designs one may choose now: a retired one only while it is the site's own */
export const offered = cur => Object.keys(DESIGNS).filter(d => !DESIGNS[d].retired || d === cur);
/* a look's own colours for the dark version, made from its light ones: the text colour deepened to the background, the
   paper lightened to the text, the accent lifted */
const toneOf = (t, mode) => mode === 'light' ? t : [mix(lum(t[0]) < .28 ? t[0] : t[1], '#000000', .53), mix(t[0], '#ffffff', .76), mix(t[2], '#ffffff', .3)];
/* the key a site has before its artist drew another: made from its name, so it stays the same without being saved */
export const keyOf = (st = {}) => /^\d{1,9}$/.test(st.look_key || '') ? +st.look_key : [...String(st.artist || '')].reduce((h, ch) => (Math.imul(h, 31) + ch.charCodeAt(0)) >>> 0, 7) % 1e9;
/* the home page's sections that can be moved and hidden, in the order they have had so far */
export const SECTIONS = [['music', 'Music'], ['mixes', 'Mixes'], ['live', 'Live'], ['press', 'Press'], ['merch', 'Merch'], ['bio', 'Bio']];
export const MIN_TEXT = 4.5, MIN_ACCENT = 3;
const EX = { light: '#7b62b8', dark: '#a891e0' };   // the superfan colour of style.css

export const isHex = c => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c);
const rgb = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
const hex = c => '#' + c.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
export const mix = (a, b, t) => hex(rgb(a).map((v, i) => v + (rgb(b)[i] - v) * t));
export function lum(c) { const [r, g, b] = rgb(c).map(v => v / 255).map(v => v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); return .2126 * r + .7152 * g + .0722 * b; }
export const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + .05) / (y + .05); };
const isLight = bg => lum(bg) > .4;   // is this background a light one?
/* the nearest colour, towards black or white, that has at least `min` contrast on bg */
export function fixed(c, bg, min) {
  if (contrast(c, bg) >= min) return c.toLowerCase();
  const to = contrast('#000000', bg) >= contrast('#ffffff', bg) ? '#000000' : '#ffffff';   // the end that can get furthest from this background
  for (let t = .02; t < 1; t += .02) { const x = mix(c, to, t); if (contrast(x, bg) >= min) return x; }
  return to;
}
/* what is wrong with a set of own colours ({ bg, fg, acc }): 'fg' and/or 'acc', empty when all is readable */
export const faults = c => [contrast(c.fg, c.bg) < MIN_TEXT && 'fg', contrast(c.acc, c.bg) < MIN_ACCENT && 'acc'].filter(Boolean);

/* The look as saved in the settings, with everything unknown or broken replaced by the standard. Never throws. */
/* a background picture: how much of it shows through the background colour, in percent: least, most, standard */
export const DIM = [4, 40, 14];
export function lookOf(st = {}) {
  let mine = {};
  try { mine = JSON.parse(st.look_mine || '{}') || {}; } catch {}
  const own = m => { const o = {}; for (const k of ['bg', 'fg', 'acc']) if (isHex(m?.[k])) o[k] = m[k].toLowerCase(); return Object.keys(o).length ? o : null; };
  const keys = SECTIONS.map(s => s[0]), list = v => String(v || '').split(',').map(x => x.trim()).filter(x => keys.includes(x));
  const first = [...new Set(list(st.look_order))];
  const look = {
    preset: PRESETS[st.look_preset] ? st.look_preset : 'original', accent: ACCENTS[st.look_accent] ? st.look_accent : 'ember',
    mine: { light: own(mine.light), dark: own(mine.dark) },
    back: BACKS.includes(st.look_back) ? st.look_back : 'none', backV: /^\d{1,16}$/.test(st.look_back_v || '') ? st.look_back_v : '',
    type: TYPES[st.look_type] ? st.look_type : 'swiss', design: DESIGNS[st.look_design] ? st.look_design : 'today',
    machine: Object.hasOwn(MACHINES, st.look_machine || '') ? st.look_machine : '', paper: Object.hasOwn(DESIGNS.blueprint.paper, st.look_paper || '') ? st.look_paper : 'cyanotype',
    species: Object.hasOwn(SPECIES, st.look_species || '') ? st.look_species : '', water: Object.hasOwn(DESIGNS.abyss.water, st.look_water || '') ? st.look_water : 'deep',
    glow: Object.hasOwn(DESIGNS.abyss.glow, st.look_glow || '') ? st.look_glow : 'spore',
    dim: Math.min(DIM[1], Math.max(DIM[0], Math.round(+st.look_dim) || DIM[2])),   // how much of the picture shows, in percent
    tex: Object.hasOwn(TEXTURES, st.look_tex || '') ? st.look_tex : st.look_back === 'grain' ? 'grain' : 'none',
    texA: texNum(st, 'look_tex_a'), texS: texNum(st, 'look_tex_s'), gridW: texNum(st, 'look_grid_w'), gridS: texNum(st, 'look_grid_s'), blur: texNum(st, 'look_blur'), fade: texNum(st, 'look_fade'),
    order: [...first, ...keys.filter(k => !first.includes(k))], hidden: [...new Set(list(st.look_hidden))],
    tokens: tokensOf(st.look_tokens),
  };
  if (look.back === 'picture' && !look.backV) look.back = 'none';   // no picture was ever added
  return look;
}
/* the sections of the home page in the artist's order, without the hidden ones */
export const sectionsOf = st => { const l = lookOf(st); return l.order.filter(k => !l.hidden.includes(k)); };

/* The three colours a mode starts from, and whether they are the artist's own */
export function basics(look, mode) {
  const p = PRESETS[look.preset][mode], m = look.mine[mode] || {}, t = toneSet(look, mode), ta = t && look.accent === 'ember';
  return { bg: m.bg || (t ? t[0] : p[0]), fg: m.fg || (t ? t[1] : p[2]), acc: m.acc || (ta ? t[2] : ACCENTS[look.accent][mode === 'dark' ? 2 : 1]), ownBase: !!(m.bg || m.fg || t), ownAcc: !!m.acc };
}
/* the look's own colours, while the artist keeps Original */
const tonesOf = look => { const D = DESIGNS[look.design]; return D?.paper ? (D.paper[look.paper] || D.paper.cyanotype)[1] : D?.glow ? D.glow[look.glow || 'spore'][1] : D?.tones; };
/* Abyss gives both versions itself: its dark water stays dark in the light version */
const toneSet = (look, mode) => { if (look.preset !== 'original' || !tonesOf(look)) return null;
  const g = DESIGNS[look.design].glow?.[look.glow || 'spore']; return g ? g[mode === 'light' && look.water === 'pale' ? 2 : 1] : toneOf(tonesOf(look), mode); };
/* Every colour token of one mode. Whatever was saved, the text and the accent come out readable.
   asIs: for the editor's preview, which shows colours as they were picked, readable or not. */
export function palette(look, mode, asIs) {
  const p = PRESETS[look.preset][mode], b = basics(look, mode), bg = b.bg, light = isLight(bg);
  /* a design other than Today also writes its quiet text, the accent and the superfan colour in text's contrast (4.5 : 1):
     the designs use them for words. Today keeps the colours it always had */
  const strict = !asIs && look.design && look.design !== 'today';
  const fg = asIs ? b.fg : fixed(b.fg, bg, MIN_TEXT), acc = asIs ? b.acc : fixed(b.acc, bg, strict ? MIN_TEXT : MIN_ACCENT);
  /* the code view's colours: a box the text cannot be read on is not used; quiet text is made readable like the rest */
  const tk = look.tokens?.[mode] || {}, panel = tk.panel && contrast(fg, tk.panel) >= MIN_TEXT ? tk.panel : b.ownBase ? mix(bg, fg, .05) : p[1];
  const on = c => contrast(c, '#ffffff') >= contrast(c, '#111111') ? '#ffffff' : '#111111';
  /* a design also sets quiet words on the sunk panel and on a background tinted a little towards the text (Field's player):
     those are checked too */
  const sunk = mix(bg, '#000000', light ? .04 : .28), under = strict ? [panel, sunk, mix(bg, fg, .08)] : [panel];
  const quiet = c => { let x = fixed(c, bg, MIN_TEXT); for (const u of under) if (contrast(x, u) < MIN_TEXT) x = fixed(x, u, MIN_TEXT); return x; };
  const ex = fixed(EX[light ? 'light' : 'dark'], bg, strict ? MIN_TEXT : MIN_ACCENT);
  return { bg, panel, sunk, 'art-bg': light ? mix(bg, '#000000', .06) : mix(bg, '#ffffff', .025),
    fg, body: mix(fg, bg, .13), mut: tk.mut ? quiet(tk.mut) : b.ownBase ? quiet(mix(fg, bg, .38)) : strict ? quiet(p[3]) : p[3], dim: mix(fg, bg, .6), line: tk.line || (b.ownBase ? mix(bg, fg, .18) : p[4]),
    acc, 'on-acc': on(acc), inv: fg, 'on-inv': light ? panel : bg, ex, 'on-ex': on(ex), wave: mix(bg, fg, .16), 'wave-on': fg, light };
}
/* is this mode still the stylesheet's own? Then nothing is written for its colours */
const asShipped = (look, mode) => look.preset === 'original' && look.accent === 'ember' && !look.mine[mode] && look.design === 'today' && !look.tokens?.[mode];
/* the fine texture of "Grain": noise in the text's colour, as a picture the size of a tile. At the standard amount and size it is
   the very texture of before, to the character */
const grain = (dark, a = TEX.look_tex_a[2], s = TEX.look_tex_s[2]) => { const v = dark ? 1 : 0, std = a === TEX.look_tex_a[2] && s === TEX.look_tex_s[2], k = (a / TEX.look_tex_a[2]) ** .7;   // gentler than the slider: at 80 % about twice the standard
  const f = std ? '.85' : +(.85 * TEX.look_tex_s[2] / s).toFixed(3), m = std ? '.55 -.16' : `${+(.55 * k).toFixed(3)} ${+(-.16 * k).toFixed(3)}`;
  return `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='180' height='180'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='${f}' numOctaves='2' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 ${v}  0 0 0 0 ${v}  0 0 0 0 ${v}  0 0 0 ${m}'/%3E%3C/filter%3E%3Crect width='180' height='180' filter='url(%23n)'/%3E%3C/svg%3E")`; };
/* "Noise": soft clouds. The tile wraps without a seam: the filter covers the tile exactly (x, y, width, height), so the
   stitched noise repeats at the tile's own edge, and the tile is drawn at its own size, never scaled */
export const NOISE_TILE = 320;
/* quiet: at 80 % a cloud covers the page at most about a sixth */
const noise = (dark, a, s) => { const v = dark ? 1 : 0, k = a / 100, f = [.05, .036, .026, .018, .012][s - 1], t = NOISE_TILE;
  return `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='${t}' height='${t}'%3E%3Cfilter id='n' x='0' y='0' width='1' height='1'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='${f}' numOctaves='3' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 ${v}  0 0 0 0 ${v}  0 0 0 0 ${v}  0 0 0 ${+(.45 * k).toFixed(3)} ${+(-.15 * k).toFixed(3)}'/%3E%3C/filter%3E%3Crect width='${t}' height='${t}' filter='url(%23n)'/%3E%3C/svg%3E")`; };
/* "Grid": lines in the text's colour, made faint */
const grid = l => { const c = `color-mix(in srgb,var(--fg) ${Math.round(l.texA * .4)}%,transparent) 0 ${l.gridW}px,transparent 0`;
  return `background-image:linear-gradient(${c}),linear-gradient(90deg,${c});background-size:${l.gridS}px ${l.gridS}px`; };
const chev = c => `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='6'%3E%3Cpath d='M1 1l4 4 4-4' fill='none' stroke='%23${c.slice(1)}' stroke-width='1.5'/%3E%3C/svg%3E")`;

/* The style sheet for a look: what the Worker writes into the page and the editor into <style id="look">.
   Empty for the look every site starts with. */
export function lookCss(look) {
  const out = [];
  for (const mode of ['light', 'dark']) {
    const set = [], shipped = asShipped(look, mode);
    if (!shipped) { const p = palette(look, mode);
      /* Original with another accent keeps every other colour of the stylesheet */
      if (look.preset === 'original' && !basics(look, mode).ownBase && look.design === 'today' && !look.tokens?.[mode]) set.push(`--acc:${p.acc}`, `--on-acc:${p['on-acc']}`);
      else { for (const k in p) if (k !== 'light') set.push(`--${k}:${p[k]}`);
        set.push(`--chev:${chev(p.mut)}`, `color-scheme:${p.light ? 'light' : 'dark'}`); } }
    if (look.tex === 'grain' || look.tex === 'noise') set.push(`--grain:${(look.tex === 'grain' ? grain : noise)(shipped ? mode === 'dark' : !palette(look, mode).light, look.texA, look.texS)}`);
    if (set.length) out.push(`${mode === 'light' ? ':root,' : ''}:root[data-theme="${mode}"]{${set.join(';')}}`);
  }
  if (look.type !== 'swiss') out.push(`:root{--f-head:${TYPES[look.type][2]}}`);
  const nums = TOKENS.filter(t => t[3] !== 'colour' && look.tokens?.[t[0]] != null).map(t => `${t[1]}:${look.tokens[t[0]]}${tokUnit(t)}`);
  if (nums.length) out.push(`:root{${nums.join(';')}}`);
  /* Blueprint's own settings, for its script (static/looks/blueprint.js): a name from a fixed list, never the saved text */
  if (look.design === 'blueprint') out.push(`:root{--bp-machine:${look.machine || 'key'};--bp-paper:${look.paper}}`);
  /* Abyss's, for static/looks/abyss.js: names from fixed lists */
  if (look.design === 'abyss') out.push(`:root{--ab-species:${look.species || 'key'};--ab-water:${look.water};--ab-glow:${look.glow}}`);
  /* the texture: on the page's background, or over the picture */
  const layer = look.tex === 'grid' ? grid(look) : look.tex !== 'none' ? 'background-image:var(--grain)' : '';
  if (layer && look.back !== 'picture') out.push(`body{${layer}}`);
  /* the picture stays put behind the page and is dimmed towards the background colour, so the text keeps its contrast.
     Blurred, it reaches past the screen's edges so they stay sharp; it may fade out part of the way down */
  if (look.back === 'picture') { const veil = m => { const v = 100 - dimOf(look, m); return `--veil:color-mix(in srgb,var(--bg) ${v}%,transparent)`; };
    const fade = look.fade < 100 ? `;-webkit-mask-image:linear-gradient(#000 ${Math.round(look.fade * .6)}%,transparent ${look.fade}%);mask-image:linear-gradient(#000 ${Math.round(look.fade * .6)}%,transparent ${look.fade}%)` : '';
    out.push(`:root,:root[data-theme="light"]{${veil('light')}}`, `:root[data-theme="dark"]{${veil('dark')}}`,
      `body{background:none}body::before{content:"";position:fixed;inset:${look.blur ? -2 * look.blur + 'px' : 0};z-index:-1;background:linear-gradient(var(--veil),var(--veil)),url("/back.jpg?v=${look.backV}") center/cover no-repeat${look.blur ? `;filter:blur(${look.blur}px)` : ''}${fade}}`);
    if (layer) out.push(`body::after{content:"";position:fixed;inset:0;z-index:-1;pointer-events:none;${layer}}`); }
  return out.join('\n');
}
/* The most of a picture that may show (percent) so the page's text stays readable wherever the picture is at its worst:
   pure black behind dark text, pure white behind light text. dimOf() is what the page really uses: the owner's wish,
   but never more than that. */
export function dimMax(look, mode) {
  const p = palette(look, mode), worst = contrast('#000000', p.fg) <= contrast('#ffffff', p.fg) ? '#000000' : '#ffffff';
  for (let d = DIM[1]; d > DIM[0]; d--) if (contrast(p.fg, mix(p.bg, worst, d / 100)) >= MIN_TEXT) return d;
  return DIM[0];
}
export const dimOf = (look, mode) => Math.min(look.dim, dimMax(look, mode));
/* the browser's own colour around the page (the status bar on a phone), light and dark */
export const themeColors = look => ['light', 'dark'].map(m => asShipped(look, m) ? PRESETS.original[m][0] : palette(look, m).bg);

/* Presets the owner keeps (the table look_presets; only the owner's browser gets them): a name and the colours, that is a
   preset, an accent and own colours, or a whole look: the colours with the background, its texture and the type. A
   whole look keeps the version of its picture, not a copy: the picture stays as long as a preset or the page has it.
   The sections' order is not part of a look. Before the table they were in the settings: look_themes the list,
   look_custom the last mix of one's own (migration 24 moved both in). Cleaned like the look: never throws. */
export const MAX_THEMES = 12;   // of each kind: 12 palettes and 12 whole looks
export const PRESET_BODY = 2000;   // characters a preset's body may have, at most
export const MORE_STD = { look_back: 'none', look_back_v: '', look_dim: String(DIM[2]), look_tex: '', ...Object.fromEntries(Object.entries(TEX).map(([k, [, , s]]) => [k, String(s)])), look_type: 'swiss' };
const OLD_MORE = { look_back: 'back', look_dim: 'dim', look_type: 'type' };   // a whole look as look_themes kept it
export function themeOf(o) {
  const l = lookOf({ look_preset: o?.preset, look_accent: o?.accent, look_mine: JSON.stringify(o?.mine || {}) }), mine = {};
  for (const m of ['light', 'dark']) if (l.mine[m]) mine[m] = l.mine[m];
  const t = { name: String(o?.name ?? '').replace(/[\u0000-\u001f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 40), preset: l.preset, accent: l.accent, mine };
  if (o?.more && typeof o.more === 'object') { const m = {};
    for (const k of Object.keys(MORE_STD)) { const v = o.more[k] ?? o.more[OLD_MORE[k]]; try { m[k] = v == null ? MORE_STD[k] : checkSetting(k, v); } catch { m[k] = MORE_STD[k]; } }
    if (m.look_back !== 'picture') m.look_back_v = '';
    t.more = m; }
  return t;
}
/* the same for the look as it is now */
export const moreOf = st => themeOf({ more: Object.fromEntries(Object.keys(MORE_STD).map(k => [k, st?.[k]])) }).more;
/* a row of look_presets as a preset (null if it cannot be read), and a preset as the body to keep */
export const presetOf = r => { let b; try { b = JSON.parse(r.body); } catch { return null; }
  if (!b || typeof b !== 'object' || (r.kind !== 'palette' && r.kind !== 'look')) return null;
  const t = themeOf({ ...b, name: r.name, more: r.kind === 'look' ? b.more || {} : undefined }); return t.name ? { id: r.id, created: r.created, ...t } : null; };
export const presetBody = t => JSON.stringify({ preset: t.preset, accent: t.accent, mine: t.mine, ...(t.more ? { more: t.more } : {}) });
export const sameTheme = (a, b) => !!a && !!b && a.preset === b.preset && a.accent === b.accent && JSON.stringify([a.mine.light || 0, a.mine.dark || 0]) === JSON.stringify([b.mine.light || 0, b.mine.dark || 0]);
/* a theme as a look, for drawing its colours */
export const themeLook = t => lookOf({ look_preset: t.preset, look_accent: t.accent, look_mine: JSON.stringify(t.mine) });

/* Is this a value the setting may have? Used by the Worker before it saves. Returns the value to save, or throws. */
export function checkSetting(key, value) {
  const v = String(value ?? ''), bad = why => { throw new Error(why); };
  const keys = SECTIONS.map(s => s[0]), list = () => { const l = v.split(',').filter(Boolean); if (l.some(x => !keys.includes(x)) || new Set(l).size !== l.length) bad('Unknown section.'); return l.join(','); };
  if (key === 'look_preset') return PRESETS[v] ? v : bad('Unknown preset.');
  if (key === 'look_accent') return ACCENTS[v] ? v : bad('Unknown accent.');
  if (key === 'look_type') return TYPES[v] ? v : bad('Unknown type.');
  if (key === 'look_design' || key === 'look_design_was') return !v || DESIGNS[v] ? (v === 'today' ? '' : v) : bad('Unknown look.');
  if (key === 'look_key') return /^\d{0,9}$/.test(v) ? v : bad('The seed of a picture is a whole number.');
  if (key === 'look_machine') return !v || Object.hasOwn(MACHINES, v) ? v : bad('Unknown machine.');
  if (key === 'look_paper') return !v || Object.hasOwn(DESIGNS.blueprint.paper, v) ? (v === 'cyanotype' ? '' : v) : bad('Unknown paper.');
  if (key === 'look_species') return !v || Object.hasOwn(SPECIES, v) ? v : bad('Unknown creature.');
  if (key === 'look_water') return !v || Object.hasOwn(DESIGNS.abyss.water, v) ? (v === 'deep' ? '' : v) : bad('Unknown water.');
  if (key === 'look_glow') return !v || Object.hasOwn(DESIGNS.abyss.glow, v) ? (v === 'spore' ? '' : v) : bad('Unknown glow.');
  if (key === 'look_flyer_note') return !v || DESIGNS[v]?.retired && Object.hasOwn(DESIGNS, v) ? v : bad('Unknown design.');   // the retired design whose note was answered
  if (key === 'look_back') return BACKS.includes(v) ? v : bad('Unknown background.');
  if (key === 'look_back_v') return /^\d{0,16}$/.test(v) ? v : bad('Bad picture version.');
  if (key === 'look_tokens') {
    if (!v) return '';
    let o; try { o = JSON.parse(v); } catch { bad('The values could not be read.'); }
    if (!o || typeof o !== 'object' || Array.isArray(o)) bad('The values could not be read.');
    for (const k of Object.keys(o)) if (!['light', 'dark'].includes(k) && !TOKENS.some(t => t[0] === k && t[3] !== 'colour')) bad('Unknown value.');
    for (const m of ['light', 'dark']) if (o[m] != null) { if (typeof o[m] !== 'object' || Array.isArray(o[m])) bad('The values could not be read.');
      for (const k of Object.keys(o[m])) { const t = TOKENS.find(x => x[0] === k && x[3] === 'colour'); if (!t) bad('Unknown value.'); if (!isHex(o[m][k])) bad(`${t[1]} is written as # and six digits or letters, like #b5502f.`); } }
    for (const t of TOKENS) if (t[3] !== 'colour' && o[t[0]] != null && tokNum(t, o[t[0]]) == null) bad(`${t[1]} is ${tokRange(t)}.`);
    const out = tokensOf(v); return Object.keys(out).length ? JSON.stringify(out) : '';
  }
  if (key === 'look_tex') return !v || Object.hasOwn(TEXTURES, v) ? v : bad('Unknown texture.');
  if (Object.hasOwn(TEX, key)) { const [lo, hi, , name] = TEX[key]; return /^\d{1,3}$/.test(v) && +v >= lo && +v <= hi ? String(+v) : bad(`${name} is a whole number from ${lo} to ${hi}.`); }
  if (key === 'look_order' || key === 'look_hidden') return list();
  if (key === 'look_mine') {
    if (!v) return '';
    let m; try { m = JSON.parse(v); } catch { bad('Colours could not be read.'); }
    const out = {};
    for (const mode of ['light', 'dark']) { const o = m?.[mode]; if (!o) continue; out[mode] = {};
      for (const k of ['bg', 'fg', 'acc']) if (o[k] != null) { if (!isHex(o[k])) bad('A colour is written as # and six digits or letters, like #b5502f.'); out[mode][k] = o[k].toLowerCase(); } }
    return Object.keys(out).length ? JSON.stringify(out) : '';
  }
  if (key === 'look_dim') return /^\d{1,2}$/.test(v) && +v >= DIM[0] && +v <= DIM[1] ? String(+v) : bad('Picture strength is a number from ' + DIM[0] + ' to ' + DIM[1] + '.');
  if (key === 'look_custom') {
    if (!v) return '';
    let o; try { o = JSON.parse(v); } catch { bad('The theme could not be read.'); }
    if (!o || typeof o !== 'object' || Array.isArray(o)) bad('The theme could not be read.');
    return JSON.stringify({ ...themeOf(o), name: '' });
  }
  if (key === 'look_themes') {
    if (!v) return '';
    let a; try { a = JSON.parse(v); } catch { bad('The themes could not be read.'); }
    if (!Array.isArray(a)) bad('The themes could not be read.');
    if (a.length > MAX_THEMES) bad(`You can keep ${MAX_THEMES} themes. Delete one first.`);
    const out = a.map(themeOf);
    if (out.some(t => !t.name)) bad('A theme needs a name.');
    if (new Set(out.map(t => t.name.toLowerCase())).size !== out.length) bad('There is already a theme with this name.');
    return out.length ? JSON.stringify(out) : '';
  }
  return bad('Unknown look setting.');   // a new setting needs its own rule here: look values are written into the page's CSS
}
