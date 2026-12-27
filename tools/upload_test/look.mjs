/* The page's look (Admin → Your page → Look; static/look.js), on a fresh local site, in WebKit and Chromium.
     PLAYWRIGHT=<folder of playwright-core> node tools/upload_test/look.mjs [engine]
   Checks: the rules by themselves (every preset with every accent, light and dark: text 4.5 : 1, accent 3 : 1; broken
   settings fall back; "Fix it" lands on a readable colour), the page every site starts with (nothing written, the
   stylesheet's own colours), a look in the page itself before any script runs (no flash), every preset as the browser
   really draws it (text, quiet text, links and buttons measured on the page, light and dark), the order of the home
   sections in the menu, on the page and in what search engines get, who may change it (only the owner's own browser),
   and the editor at both sizes: every change a draft in its preview, nothing live until Make it live (one request),
   the list of changes in words, Back to live with Undo, the draft through a reload, leaving asks (a link, Back, closing
   the tab), designs with Blueprint's paper, own colours, a picture uploaded without going live and its strength,
   presets, the retired Flyer's note, the menu folding to a rail; the order of the sections on their own page. SHOTS=<folder> keeps screenshots. Downloads nothing.
   Clicks are made inside the page (el.click()), so the run does not depend on where the test browser's window is. */
import { mkdtempSync, mkdirSync, rmSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { startSite } from './site.mjs';
import * as L from '../../public/static/look.js';

const pw = createRequire(import.meta.url)(process.env.PLAYWRIGHT ? resolve(process.env.PLAYWRIGHT) : 'playwright-core');
const only = process.argv[2], engines = only ? [only] : ['webkit', 'chromium'];
const dir = mkdtempSync(join(tmpdir(), 'mycel-look-')), shots = process.env.SHOTS && resolve(process.env.SHOTS);
if (shots) mkdirSync(shots, { recursive: true });
let bad = 0, count = 0;
const check = (ok, name, note = '') => { count++; if (!ok) bad++; console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${note ? `  (${note})` : ''}`); return !!ok; };
const sizes = { phone: { width: 390, height: 844 }, laptop: { width: 1280, height: 800 } };
const STD = { look_preset: 'original', look_accent: 'ember', look_mine: '', look_back: 'none', look_type: 'swiss', look_order: '', look_hidden: '', look_dim: '14', look_custom: '', look_themes: '' };

/* ---------- the rules by themselves */
console.log('the rules (static/look.js)');
{
  const low = [];
  for (const p in L.PRESETS) for (const a in L.ACCENTS) for (const mode of ['light', 'dark']) {
    const c = L.palette(L.lookOf({ look_preset: p, look_accent: a }), mode), raw = L.basics(L.lookOf({ look_preset: p, look_accent: a }), mode);
    const t = L.contrast(c.fg, c.bg), tp = L.contrast(c.fg, c.panel), ac = L.contrast(c.acc, c.bg), on = L.contrast(c['on-acc'], c.acc), q = Math.min(L.contrast(c.mut, c.bg), L.contrast(c.mut, c.panel));
    if (t < 4.5 || tp < 4.5 || ac < 3 || on < 3 || q < 4.4 || c.fg !== raw.fg || c.acc !== raw.acc) low.push(`${p}/${a}/${mode}: text ${t.toFixed(2)}, accent ${ac.toFixed(2)}, on accent ${on.toFixed(2)}, quiet ${q.toFixed(2)}`);
  }
  check(!low.length, `all ${Object.keys(L.PRESETS).length} presets with all ${Object.keys(L.ACCENTS).length} accents, light and dark: text at least 4.5, accent at least 3, quiet text at least 4.4, none needed fixing`, low.join('; '));
  check(L.PRESETS.original.name === 'Original' && Object.keys(L.PRESETS)[0] === 'original', 'the first preset is called Original');
  check(L.lookCss(L.lookOf({})) === '' && L.lookCss(L.lookOf(STD)) === '' && L.themeColors(L.lookOf({})).join() === '#e9e8e0,#121311', 'Original with nothing changed writes nothing at all');
  const ember = L.lookCss(L.lookOf({ look_accent: 'rose' }));
  check(/--acc:#a3445f/.test(ember) && !/--bg|--fg|--panel|--mut/.test(ember), 'Original with another accent changes only the accent', ember.slice(0, 120));
  const junk = L.lookOf({ look_preset: '</style>', look_accent: 7, look_mine: '{"light":{"bg":"red;}","fg":"#12345"},"dark":"x"}', look_back: 'picture', look_type: 'comic', look_order: 'bio,bio,nope,live', look_hidden: 'x,merch' });
  check(junk.preset === 'original' && junk.accent === 'ember' && !junk.mine.light && !junk.mine.dark && junk.back === 'none' && junk.type === 'swiss' && junk.order.join() === 'bio,live,music,mixes,press,merch' && junk.hidden.join() === 'merch',
    'settings that make no sense fall back to the standard; the order keeps every section once', JSON.stringify(junk));
  const css = L.lookCss(L.lookOf({ look_mine: JSON.stringify({ light: { bg: '#ffffff', fg: '#eeeeee', acc: '#fffffe' } }) })), vars = Object.fromEntries([...css.matchAll(/--([\w-]+):(#[0-9a-f]{6})/g)].map(m => [m[1], m[2]]));
  check(L.contrast(vars.fg, vars.bg) >= 4.5 && L.contrast(vars.acc, vars.bg) >= 3 && L.contrast(vars.mut, vars.bg) >= 4.5, 'own colours that cannot be read are never written as they are: the page gets readable ones', JSON.stringify(vars));
  let worst = 9; for (let i = 0; i < 400; i++) { const r = () => '#' + Math.floor(Math.random() * 0x1000000).toString(16).padStart(6, '0'), bg = r(); worst = Math.min(worst, L.contrast(L.fixed(r(), bg, 4.5), bg), L.contrast(L.fixed(r(), bg, 3), bg) + 1.5); }
  check(worst >= 4.5, '“Fix it” lands on a readable colour for 400 random pairs', worst.toFixed(2));
  const no = [['look_preset', 'x'], ['look_accent', ''], ['look_type', 'comic'], ['look_back', 'url(x)'], ['look_order', 'music,music'], ['look_hidden', 'shop'], ['look_mine', '{"light":{"bg":"red"}}'], ['look_mine', 'nope'], ['look_back_v', '1;x'], ['look_dim', '99'], ['look_dim', '3'], ['look_dim', 'x']]
    .filter(([k, v]) => { try { L.checkSetting(k, v); return true; } catch { return false; } });
  { const pic = st => L.lookCss(L.lookOf({ look_back: 'picture', look_back_v: '7', ...st })), strong = { look_mine: JSON.stringify({ light: { bg: '#8a8a8a', fg: '#000000', acc: '#ffffff' } }), look_dim: '40' };
    const lim = L.dimMax(L.lookOf(strong), 'light'), okAll = Object.keys(L.PRESETS).every(p => ['light', 'dark'].every(m => { const l = L.lookOf({ look_preset: p, look_dim: '40' }), c = L.palette(l, m), d = L.dimOf(l, m);
      return L.contrast(c.fg, L.mix(c.bg, '#000000', d / 100)) >= 4.5 || L.contrast(c.fg, L.mix(c.bg, '#ffffff', d / 100)) >= 4.5; }));
    check(/var\(--bg\) 86%/.test(pic({})) && /var\(--bg\) 96%/.test(pic({ look_dim: '4' })) && /86%/.test(pic({ look_dim: 'lots' })) && lim < 40 && new RegExp(`var\\(--bg\\) ${100 - lim}%`).test(pic(strong)) && okAll,
      'a picture shows at 14 % unless set otherwise, and never more than keeps the text at 4.5 : 1 over its worst part', `limit for grey with black text: ${lim}`); }
  { /* textures: Grain from before is the texture Grain, to the character; Noise wraps without a seam; Grid; a picture blurred and fading */
    const css = st => L.lookCss(L.lookOf(st)), old = css({ look_back: 'grain', look_preset: 'moss' });
    check(old === css({ look_tex: 'grain', look_preset: 'moss' }) && old === css({ look_back: 'grain', look_preset: 'moss', look_tex_a: '35', look_tex_s: '3' }) && old.includes("baseFrequency='.85'") && old.includes("0 0 0 .55 -.16'")
      && css({ look_back: 'grain', look_tex: 'none' }) === '' && css({ look_tex_a: '60', look_grid_s: '50', look_blur: '9', look_fade: '40' }) === '',
      'Grain from before textures and the texture Grain at its standard values write the very same CSS; sliders alone write nothing', old.slice(0, 80));
    const nz = css({ look_tex: 'noise' }), t = L.NOISE_TILE;
    check(Number.isInteger(t) && nz.includes(`width='${t}' height='${t}'`) && nz.includes("stitchTiles='stitch'") && nz.includes("x='0' y='0' width='1' height='1'") && !/background-size/.test(nz),
      'Noise: one tile of whole pixels, the noise stitched to it, the filter exactly on the tile, never scaled: it wraps without a seam');
    const gr = css({ look_tex: 'grid', look_grid_s: '48', look_grid_w: '2' });
    check(/background-size:48px 48px/.test(gr) && / 0 2px,transparent 0/.test(gr), 'Grid: its lines and its spacing', gr.slice(-160));
    const pb = css({ look_back: 'picture', look_back_v: '7', look_blur: '8', look_fade: '60', look_tex: 'grain' });
    check(/inset:-16px/.test(pb) && /filter:blur\(8px\)/.test(pb) && /mask-image:linear-gradient\(#000 36%,transparent 60%\)/.test(pb) && /body::after\{[^}]*var\(--grain\)/.test(pb) && !/body\{background-image/.test(pb),
      'a picture: blurred past the screen’s edges, fading out part of the way down, the texture over it', pb.slice(-260));
    const take = [['look_tex', 'plaid'], ['look_tex_a', '4'], ['look_tex_a', '81'], ['look_tex_s', '0'], ['look_tex_s', '6'], ['look_grid_w', '4'], ['look_grid_s', '11'], ['look_grid_s', '97'], ['look_blur', '25'], ['look_blur', '-1'], ['look_fade', '19'], ['look_fade', '1e2'], ['look_fade', '50.5']]
      .filter(([k, v]) => { try { L.checkSetting(k, v); return true; } catch { return false; } });
    const fine = [['look_tex', ''], ['look_tex', 'noise'], ['look_tex', 'grid'], ['look_tex_a', '5'], ['look_tex_a', '80'], ['look_tex_s', '1'], ['look_grid_s', '96'], ['look_blur', '0'], ['look_blur', '24'], ['look_fade', '100']]
      .every(([k, v]) => { try { return L.checkSetting(k, v) === v; } catch { return false; } });
    check(!take.length && fine, 'the texture and picture settings take only whole numbers in their own ranges', JSON.stringify(take)); }
  { /* Abyss: the creature, the water and the glow take only their own names; the first of water and glow is stored as nothing; the glow's colours come in while the palette is the first */
    const take = [['look_species', 'kraken'], ['look_species', 'Medusa'], ['look_species', 'toString'], ['look_water', 'murky'], ['look_water', 'constructor'], ['look_glow', 'neon'], ['look_glow', 'red;']]
      .filter(([k, v]) => { try { L.checkSetting(k, v); return true; } catch { return false; } });
    const fine = [['look_species', ''], ['look_species', 'medusa'], ['look_species', 'tubeworms'], ['look_water', ''], ['look_water', 'pale'], ['look_glow', ''], ['look_glow', 'coral']].every(([k, v]) => { try { return L.checkSetting(k, v) === v; } catch { return false; } })
      && L.checkSetting('look_water', 'deep') === '' && L.checkSetting('look_glow', 'spore') === '' && Object.keys(L.SPECIES).length === 11;
    const ab = st => L.lookOf({ look_design: 'abyss', ...st }), deepL = L.palette(ab({ look_glow: 'lagoon' }), 'light'), paleL = L.palette(ab({ look_water: 'pale', look_glow: 'lagoon' }), 'light'), moss = L.palette(ab({ look_preset: 'moss', look_glow: 'coral' }), 'dark');
    check(!take.length && fine && deepL.bg === '#050d18' && paleL.bg === '#e9f4f3' && moss.bg === L.palette(L.lookOf({ look_preset: 'moss' }), 'dark').bg && /--ab-species:key/.test(L.lookCss(ab({}))) && /--ab-species:angler/.test(L.lookCss(ab({ look_species: 'angler' }))),
      'Abyss: eleven creatures, two waters, three glows, each by name only; deep water stays dark in the light version; another palette keeps its own colours', JSON.stringify({ take, deepL: deepL.bg, paleL: paleL.bg, moss: moss.bg })); }
  { /* the code view's values (look_tokens): rewritten from what passes, everything else refused, nothing when empty */
    const css = st => L.lookCss(L.lookOf(st)), good = L.checkSetting('look_tokens', '{"rm":"14","light":{"panel":"#EEEEEE"},"fw":700}');
    const refused = ['{"rm":25}', '{"rm":"1.5"}', '{"rm":true}', '{"fw":450}', '{"ls":0.1}', '{"ls":"0x1"}', '{"light":{"panel":"red"}}', '{"color":"red"}', '{"light":{"bg":"#000000"}}', '{"light":[1]}', '[1]', '{"rm":"14px; } body{display:none"}', 'nope']
      .filter(v => { try { L.checkSetting('look_tokens', v); return true; } catch { return false; } });
    const g = css({ look_tokens: good });
    check(good === '{"light":{"panel":"#eeeeee"},"rm":14,"fw":700}' && !refused.length && css({ look_tokens: '' }) === '' && L.checkSetting('look_tokens', '{}') === '' && /:root\{--r-m:14px;--fw-bold:700\}/.test(g) && /--panel:#eeeeee/.test(g) && !/:root\[data-theme="dark"\]/.test(g),
      'the code view’s values: rewritten from what passes, the rest refused; corners and weight for both versions, a colour for its own', JSON.stringify(refused));
    const pl = L.palette(L.lookOf({ look_tokens: '{"light":{"panel":"#111111","mut":"#ffffff","line":"#ff00ff"}}' }), 'light');
    check(pl.panel !== '#111111' && L.contrast(pl.mut, pl.bg) >= 4.5 && pl.line === '#ff00ff', 'a box the text cannot be read on is not used; quiet text is made readable; lines are as chosen', JSON.stringify([pl.panel, pl.mut])); }
  { /* every look setting a site has (DEFAULTS in the worker) has its own rule, and one without a rule is refused */
    const defs = [...readFileSync(new URL('../../worker/index.js', import.meta.url), 'utf8').matchAll(/\b(look_\w+): '([^']*)'/g)].map(m => [m[1], m[2]]);
    const fail = defs.filter(([k, v]) => { try { L.checkSetting(k, v); return false; } catch { return true; } }).map(([k]) => k);
    let unknown = false; try { L.checkSetting('look_new_thing', '}body{display:none'); } catch { unknown = true; }
    check(defs.length >= 14 && !fail.length && unknown, 'each look setting with its standard value passes its own rule, and a look setting without a rule is refused', `${defs.length} settings, failing: ${fail.join()}, unknown refused: ${unknown}`); }
  { /* Blueprint's two settings and the answered Flyer note: each its own rule */
    const ok = (k, v) => { try { return L.checkSetting(k, v); } catch { return null; } };
    const good = ok('look_machine', 'subsonic') === 'subsonic' && ok('look_machine', '') === '' && ok('look_paper', 'film') === 'film' && ok('look_paper', 'cyanotype') === '' && ok('look_flyer_note', 'flyer') === 'flyer' && ok('look_flyer_note', '') === '';
    const refused = [['look_machine', 'toString'], ['look_machine', 'kazoo'], ['look_paper', 'constructor'], ['look_paper', 'vellum'], ['look_flyer_note', 'field'], ['look_flyer_note', 'seen'], ['look_flyer_note', '__proto__']].every(([k, v]) => ok(k, v) === null);
    check(good && refused, 'the machine, the paper and the answered Flyer note take only their own values'); }
  { /* the machines' shown names: the editor's list (look.js) and the sheet's title block (looks/blueprint.js) say the same */
    const names = Function(`return ${readFileSync(new URL('../../public/static/looks/blueprint.js', import.meta.url), 'utf8').match(/const NAMES = (\{[^}]*\})/)[1]}`)();
    check(L.MACHINES.subsonic === 'Subsonic pulse machine' && JSON.stringify(names) === JSON.stringify(L.MACHINES), 'the seventh machine is shown as the Subsonic pulse machine, with the same names in the editor and on the sheet', L.MACHINES.subsonic); }
  check(!no.length && L.checkSetting('look_order', 'bio,music') === 'bio,music' && L.checkSetting('look_mine', '{"dark":{"bg":"#ABCDEF"}}') === '{"dark":{"bg":"#abcdef"}}', 'values a setting cannot have are refused', no.join());
}

const jpg = join(dir, 'back.jpg'); { const r = spawnSync('ffmpeg', ['-v', 'error', '-nostdin', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=640x400', '-frames:v', '1', jpg]); if (r.status) throw new Error(String(r.stderr)); }
const site = await startSite(dir);
const set = body => site.api('POST', '/api/admin/settings', body);
const raw = (path, o = {}) => fetch(site.base + path, o);
try {
  /* ---------- something in every section, so the order can be seen */
  await set({ bio: 'A short bio.', contact: 'booking@example.com' });
  const pl = await site.api('POST', '/api/admin/playlist', { title: 'First Record', kind: 'release' });
  await site.api('POST', '/api/admin/playlist/' + pl.id, { visibility: 'public' });
  await site.api('POST', '/api/admin/show', { date: '2099-03-14', city: 'Testtown', venue: 'Test Hall' });
  await site.api('POST', '/api/admin/merch', { title: 'Test shirt', price: '€25' });
  await site.api('POST', '/api/admin/media', { kind: 'listen', url: 'https://soundcloud.com/example/a-mix', title: 'A mix', date: '2025' });
  await site.api('POST', '/api/admin/media', { kind: 'press', url: 'https://example.com/article', title: 'An article', by: 'A paper', date: '2025' });

  /* ---------- who may change it */
  console.log('\nwho may change the look');
  {
    const post = (headers, body = { look_preset: 'mono' }) => raw('/api/admin/settings', { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
    const put = (headers, body = readFileSync(jpg)) => raw('/api/admin/look/back', { method: 'PUT', headers, body });
    const me = { cookie: 'site_s=' + site.session, 'X-Site': '1' };
    const out = [(await post({ 'X-Site': '1' })).status, (await post({ cookie: 'site_s=' + site.session })).status, (await post({ 'X-Site': '1', Authorization: 'Bearer wrong' })).status,
      (await put({ 'X-Site': '1' })).status, (await put({ cookie: 'site_s=' + site.session })).status, (await put({ 'X-Site': '1', cookie: 'site_s=notasession' })).status];
    const s1 = (await (await raw('/api/site')).json()).settings;
    check(out.every(x => x === 401 || x === 403) && s1.look_preset === 'original' && s1.look_back === 'none', 'signed out, or without the page’s own header, nobody can change the look or add a picture', out.join());
    const badv = [(await post(me, { look_preset: 'x' })).status, (await post(me, { look_mine: '{"light":{"bg":"red"}}' })).status, (await put(me, Buffer.from('GIF89a not a jpeg'))).status];
    check(badv.every(x => x === 400) && (await (await raw('/api/site')).json()).settings.look_preset === 'original', 'the owner’s wrong values are refused with a message', badv.join());
    const many = JSON.stringify(Array.from({ length: 13 }, (_, i) => ({ name: 'T' + i, preset: 'moss' })));
    const badt = [(await post(me, { look_themes: many })).status, (await post(me, { look_themes: '[{"preset":"moss"}]' })).status, (await post(me, { look_themes: '[{"name":"a"},{"name":"A"}]' })).status, (await post(me, { look_custom: '[1]' })).status, (await post({ 'X-Site': '1' }, { look_themes: '[{"name":"x"}]' })).status];
    check(badt.join() === '400,400,400,400,401', 'saved themes: more than twelve, one without a name, two with one name are refused; a visitor cannot save any', badt.join());
    const pub = Object.keys(s1).filter(k => k.startsWith('look_')).sort().join();
    check(pub === 'look_accent,look_back,look_back_v,look_blur,look_design,look_dim,look_fade,look_glow,look_grid_s,look_grid_w,look_hidden,look_key,look_machine,look_mine,look_order,look_paper,look_preset,look_species,look_tex,look_tex_a,look_tex_s,look_tokens,look_type,look_water', 'a visitor’s browser gets the look’s settings and nothing more about it (they are what the page shows; the design before the last one, look_design_was, goes to the owner only)', pub);
    { /* the answered Flyer note is the owner's: saved for them, sent to their browser only, never to a visitor or into the page */
      const sv = (await post(me, { look_flyer_note: 'flyer' })).status, bad = (await post(me, { look_flyer_note: 'seen' })).status;
      const vis = (await (await raw('/api/site')).json()).settings, own = (await (await raw('/api/site', { headers: me })).json()).settings;
      check(sv < 300 && bad === 400 && !('look_flyer_note' in vis) && own.look_flyer_note === 'flyer' && !(await (await raw('/')).text()).includes('look_flyer_note'),
        'the answered Flyer note is saved for the owner and never sent to a visitor', JSON.stringify([sv, bad, vis.look_flyer_note, own.look_flyer_note]));
      await post(me, { look_flyer_note: '' }); }
    check((await raw('/back.jpg')).status === 404, 'no picture yet: /back.jpg answers 404');
  }

  /* ---------- the page itself, before any script */
  console.log('\nthe page as it is sent');
  {
    let html = await (await raw('/')).text();
    check(/<style id="look"><\/style>\s*<\/head>/.test(html) && html.includes("'#e9e8e0':'#121311'"), 'Original: the page carries an empty look and the stylesheet’s own colours');
    await set({ look_preset: 'moss', look_accent: 'rose', look_type: 'editorial', look_back: 'grain' });
    html = await (await raw('/')).text();
    const st = /<style id="look">([^]*?)<\/style>/.exec(html)?.[1] || '';
    check(html.indexOf('<style id="look">') > html.indexOf('/static/style.css') && html.indexOf('<style id="look">') < html.indexOf('<body') && /--bg:#e3e6dc/.test(st) && /--bg:#0f1510/.test(st) && /--acc:#a3445f/.test(st) && /--f-head:var\(--serif\)/.test(st) && /--grain:url\(/.test(st),
      'a look is written into the page’s head, after the stylesheet: colours for light and dark, the type, the grain', st.slice(0, 90));
    check(html.includes("'#e3e6dc':'#0f1510'") && !/<\/style>[^]*<\/style>\s*<\/head>/.test(st), 'the browser’s own colour around the page follows the look');
    const man = await (await raw('/manifest.webmanifest')).json();
    check(man.background_color === '#0f1510', 'the home-screen app’s colour follows it too', man.background_color);
    await set(STD);
  }

  /* ---------- the order of the sections: menu, page, and what search engines get */
  const order = async (browser, engine) => {
    console.log(`\n${engine}: the order of the home page’s sections`);
    const ctx = await browser.newContext({ viewport: sizes.laptop }); const page = await ctx.newPage();
    const read = async () => { await page.goto(site.front + '/'); await page.waitForTimeout(900);
      const html = await (await raw('/')).text(), ssr = /<main id="app">([^]*?)<\/main>/.exec(html)[1];
      return { ...await page.evaluate(() => ({ nav: [...document.querySelectorAll('#top nav a')].map(a => a.dataset.sec), page: [...document.querySelectorAll('#app [id]')].map(e => e.id).filter(id => ['music', 'mixes', 'live', 'press', 'merch', 'bio', 'list'].includes(id)) })),
        ssr: [['music', '<h2>Releases</h2>'], ['live', '<h2>Live</h2>'], ['bio', '<h2>Booking</h2>']].filter(x => ssr.includes(x[1])).sort((a, b) => ssr.indexOf(a[1]) - ssr.indexOf(b[1])).map(x => x[0]) }; };
    let o = await read();
    check(o.nav.join() === 'music,mixes,live,press,merch,bio' && o.page.join() === 'music,mixes,live,press,merch,list,bio' && o.ssr.join() === 'music,live,bio', 'the standard order: Music, Mixes, Live, Press, Merch, the mailing list, Bio', JSON.stringify(o));
    await set({ look_order: 'bio,live,music,press,mixes,merch', look_hidden: 'merch,press' });
    o = await read();
    check(o.nav.join() === 'bio,live,music,mixes' && o.page.join() === 'bio,live,music,mixes,list' && o.ssr.join() === 'bio,live,music', 'a new order with Merch and Press hidden holds in the menu, on the page and for search engines', JSON.stringify(o));
    check(!(await (await raw('/')).text()).includes('Test shirt') && await page.locator('#merch').count() === 0, 'a hidden section is not in the page at all');
    await set({ look_order: '', look_hidden: '' });
    await ctx.close();
  };

  for (const engine of engines) {
    const browser = await pw[engine].launch(engine === 'chromium' ? { channel: 'chromium' } : {});
    { /* Noise wraps without a seam: across the tile's edge, neighbouring pixels differ no more than between any two other columns */
      const p = await browser.newPage({ viewport: { width: 700, height: 700 }, deviceScaleFactor: 1 }), seams = [];
      for (const sz of ['1', '3', '5']) {
        await p.setContent(`<html><head><style>:root{--bg:#fff;--fg:#000}html,body{margin:0;height:100%;background-color:#fff}${L.lookCss(L.lookOf({ look_tex: 'noise', look_tex_s: sz, look_tex_a: '80', look_preset: 'mono' }))}</style></head><body></body></html>`);
        await p.waitForTimeout(300);
        seams.push(await p.evaluate(async ([src, T]) => { const im = new Image(); im.src = 'data:image/png;base64,' + src; await im.decode();
          const c = new OffscreenCanvas(im.width, im.height), x = c.getContext('2d'); x.drawImage(im, 0, 0); const d = x.getImageData(0, 0, im.width, im.height).data, at = (a, y) => d[(y * im.width + a) * 4];
          const col = a => { let s = 0; for (let y = 0; y < 600; y++) s += Math.abs(at(a, y) - at(a - 1, y)); return s / 600; }, row = y => { let s = 0; for (let a = 0; a < 600; a++) s += Math.abs(at(a, y) - at(a, y - 1)); return s / 600; };
          const others = [...Array(640)].map((_, i) => i + 1).filter(a => Math.abs(a - T) > 2).map(col), max = Math.max(...others);   // every other column
          return { sz: im.width, edge: Math.max(col(T), row(T)), max, ok: col(T) <= max && row(T) <= max && others.some(v => v > 0.5) }; }, [(await p.screenshot()).toString('base64'), L.NOISE_TILE]));
      }
      check(seams.every(x => x.ok), `${engine}: Noise wraps without a seam at sizes 1, 3 and 5: across the tile's edge no more change than between neighbouring columns elsewhere`, seams.map(x => `${x.edge.toFixed(2)} ≤ ${x.max.toFixed(2)}`).join(', '));
      await p.close(); }
    const open = async (sz, theme, path, o = {}) => {
      const ctx = await browser.newContext({ viewport: sizes[sz], deviceScaleFactor: 2, hasTouch: sz === 'phone', ...o });
      if (!o.out) await ctx.addCookies([{ name: 'site_s', value: site.session, url: site.front, httpOnly: true, sameSite: 'Lax' }]);
      await ctx.addInitScript(t => { try { localStorage.setItem('site.theme', JSON.stringify(t)); } catch {} }, theme);
      const page = await ctx.newPage(), errs = [];
      page.on('pageerror', e => errs.push(String(e))); page.on('console', m => m.type() === 'error' && errs.push(m.text()));
      await page.goto(site.front + path); await page.waitForTimeout(900);
      return { ctx, page, errs };
    };
    const shot = async (page, name, full = true) => { if (shots) await page.screenshot({ path: join(shots, `${engine}-${name}.png`), fullPage: full }); };
    await order(browser, engine);

    /* ---------- Original is the stylesheet; every preset as the browser draws it */
    console.log(`\n${engine}: every preset on the page, light and dark`);
    /* contrast of what is really drawn: an element's text colour on the first solid background behind it */
    const measure = page => page.evaluate(() => {
      const rgb = s => (s.match(/[\d.]+/g) || []).map(Number), lum = c => { const [r, g, b] = c.slice(0, 3).map(v => v / 255).map(v => v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); return .2126 * r + .7152 * g + .0722 * b; };
      const bgOf = el => { for (let x = el; x; x = x.parentElement) { const c = rgb(getComputedStyle(x).backgroundColor); if (c.length === 3 || c[3] === 1) return c; } return rgb(getComputedStyle(document.documentElement).backgroundColor); };
      const ratio = el => { const a = lum(rgb(getComputedStyle(el).color)), b = lum(bgOf(el)); return +((Math.max(a, b) + .05) / (Math.min(a, b) + .05)).toFixed(2); };
      const pick = sel => [...document.querySelectorAll(sel)].filter(e => e.offsetParent && e.textContent.trim()).slice(0, 6).map(ratio);
      const v = k => getComputedStyle(document.documentElement).getPropertyValue('--' + k).trim();
      return { text: pick('#app h1, #app h2, #app h3, #app .intro, #app .bio, #app .sec-h b, #top .brand b'), quiet: pick('#app .crumb, #app .meta, #foot a, #app .sec-h span'), solid: pick('#app .btn.solid'),
        acc: +((Math.max(lum(rgb(v('acc').startsWith('#') ? [1, 3, 5].map(i => parseInt(v('acc').slice(i, i + 2), 16)).join() : v('acc'))), lum(bgOf(document.body))) + .05) / (Math.min(lum(rgb([1, 3, 5].map(i => parseInt(v('acc').slice(i, i + 2), 16)).join())), lum(bgOf(document.body))) + .05)).toFixed(2),
        bg: v('bg'), fg: v('fg'), accV: v('acc'), head: getComputedStyle(document.querySelector('#app h1')).fontFamily, body: getComputedStyle(document.body).fontFamily, img: getComputedStyle(document.body).backgroundImage.slice(0, 20), meta: document.querySelector('meta[name=theme-color]').content, wide: document.documentElement.scrollWidth > innerWidth + 1 };
    });
    {
      const { ctx, page } = await open('laptop', 'light', '/', { out: true });
      const m = await measure(page);
      check(m.bg === '#e9e8e0' && m.fg === '#252926' && m.accV === '#b5502f' && /Helvetica/.test(m.head) && m.head === m.body && m.img === 'none' && m.meta === '#e9e8e0', 'Original, a visitor: the stylesheet’s own colours and type, no background picture', JSON.stringify(m));
      await ctx.close();
    }
    for (const p of Object.keys(L.PRESETS)) {
      await set({ ...STD, look_preset: p, look_accent: p === 'original' ? 'ember' : ['moss', 'lagoon', 'violet', 'gold', 'rose'][Object.keys(L.PRESETS).indexOf(p) - 1] });
      for (const theme of ['light', 'dark']) {
        const { ctx, page } = await open('laptop', theme, '/', { out: true });
        const m = await measure(page), want = L.PRESETS[p][theme];
        const ok = m.bg === want[0] && m.fg === want[2] && m.text.length > 3 && Math.min(...m.text) >= 4.5 && m.quiet.length > 1 && Math.min(...m.quiet) >= 4.4 && Math.min(...m.solid, 9) >= 3 && m.acc >= 3 && m.meta === want[0] && !m.wide;
        check(ok, `${L.PRESETS[p].name}, ${theme}: its own colours are on the page; text ${Math.min(...m.text)} : 1, quiet text ${Math.min(...m.quiet)}, accent ${m.acc}, buttons ${Math.min(...m.solid, 99)}`, ok ? '' : JSON.stringify(m));
        if (theme === 'light' || p === 'slate') await shot(page, `home-${p}-${theme}`, false);
        await ctx.close();
      }
    }
    await set(STD);

    /* ---------- no flash: the look's colours are there before the page's script has run */
    {
      await set({ look_preset: 'slate', look_type: 'typewriter' });
      const ctx = await browser.newContext({ viewport: sizes.phone, javaScriptEnabled: false }); const page = await ctx.newPage();
      await page.goto(site.front + '/');
      const noJs = await page.evaluate(() => 0).catch(() => null);
      const c2 = await browser.newContext({ viewport: sizes.phone }); const p2 = await c2.newPage();
      await p2.route('**/static/app.js', r => r.abort()); await p2.goto(site.front + '/'); await p2.waitForTimeout(300);
      const first = await p2.evaluate(() => ({ bg: getComputedStyle(document.documentElement).backgroundColor, t: document.documentElement.dataset.theme, h: getComputedStyle(document.querySelector('h1') || document.body).fontFamily }));
      check((first.bg === 'rgb(226, 229, 234)' || first.bg === 'rgb(14, 17, 23)') && /mono/i.test(first.h), 'with the page’s script held back, the page already has the look’s background and type: no flash of the old colours', JSON.stringify(first) + noJs);
      await ctx.close(); await c2.close(); await set(STD);
    }

    /* ---------- the editor: a draft in a preview; nothing a visitor sees changes until "Make it live" */
    console.log(`\n${engine}: the editor`);
    /* each engine starts with no presets: they are a table of their own now, which set(STD) does not touch */
    { const h = { 'X-Site': '1', cookie: 'site_s=' + site.session };
      for (const p of (await (await raw('/api/admin/presets', { headers: h })).json()).presets) await raw('/api/admin/presets/' + p.id, { method: 'DELETE', headers: h }); }
    for (const sz of ['laptop', 'phone']) {
      await set({ ...STD, look_back_v: '', look_design: '', look_key: '', look_machine: '', look_paper: '', look_flyer_note: '' });
      const { ctx, page, errs } = await open(sz, 'light', '/admin/sections');
      await page.evaluate(() => go('/admin/look'));   // from another admin page, so Back has somewhere to go
      const tap = (sel, n = 0) => page.evaluate(([sel, n]) => { const e = document.querySelectorAll(sel)[n]; if (!e) throw new Error('nothing matches ' + sel); e.click(); }, [sel, n]);
      const saved = async () => { await page.waitForTimeout(500); return (await site.api('GET', '/api/admin/all')).settings; };
      const tok = k => page.evaluate(k => getComputedStyle(document.documentElement).getPropertyValue('--' + k).trim(), k);
      /* the preview: its frame's own page, as drawn */
      const pv = () => page.evaluate(() => { const d = document.querySelector('.le-frame').contentDocument, cs = d && getComputedStyle(d.documentElement), b = d && getComputedStyle(d.body, '::before');
        return d && { src: d.location.pathname + d.location.search, bg: cs.getPropertyValue('--bg').trim(), fg: cs.getPropertyValue('--fg').trim(), acc: cs.getPropertyValue('--acc').trim(), look: d.documentElement.dataset.look || 'today',
          theme: d.documentElement.dataset.theme, pic: b.backgroundImage, veil: cs.getPropertyValue('--veil'), css: d.getElementById('look')?.textContent || '' }; });
      const ready = async () => { await page.waitForFunction(() => { const f = document.querySelector('.le-frame'), d = f?.contentDocument; return d?.readyState === 'complete' && d.getElementById('look') && d.querySelector('#app *'); }, null, { timeout: 15000 }); await page.waitForTimeout(400); };
      const state = () => page.evaluate(() => ({ n: document.querySelector('.le-n')?.textContent.trim(), live: document.querySelector('#le-live')?.disabled === false, list: [...document.querySelectorAll('#le-diff li')].map(l => l.textContent),
        marks: [...document.querySelectorAll('.le-sec')].filter(s => s.querySelector('summary .le-mark')).map(s => s.dataset.sec).join(), now: document.querySelector('.le-state small')?.textContent }));
      await ready();
      const st0 = await page.evaluate(() => ({ h1: document.querySelector('.le-head h1')?.textContent, secs: [...document.querySelectorAll('.le-sec')].map(s => s.dataset.sec).join(), designs: [...document.querySelectorAll('[data-design]')].map(b => b.dataset.design).join(),
        presets: [...document.querySelectorAll('[data-preset]')].map(b => b.textContent + (b.getAttribute('aria-pressed') === 'true' ? '*' : '')).join(), dots: document.querySelectorAll('.le-dot').length, backs: [...document.querySelectorAll('[data-back]')].map(b => b.textContent).join(), texs: [...document.querySelectorAll('button[data-tex]')].map(b => b.textContent).join(),
        types: document.querySelectorAll('[data-type]').length, hello: document.querySelector('.le-hello')?.textContent || '', scale: document.querySelector('.le-scale')?.textContent, art: document.querySelectorAll('.le-art svg').length === document.querySelectorAll('.le-art').length,
        own: document.querySelectorAll('[data-own]').length, badge: document.querySelector('.adm-item[href="/admin/look"] .tag')?.textContent, rail: document.querySelector('.adm')?.classList.contains('adm-rail'), up: getComputedStyle(document.querySelector('.le-up')).display !== 'none' }));
      const ph = sz === 'phone';
      check(st0.h1 === 'Look' && st0.designs === 'today,field,signal,tape,blueprint,abyss' && st0.presets.startsWith('Original*,Moss,Clay,Slate,Mono') && st0.dots === 6 && st0.backs === 'Plain colour,Picture' && st0.texs === 'None,Grain,Grid,Noise' && st0.art
        && st0.secs === (ph ? 'design,palette,accent,back' : 'design,palette,accent,back,type') && st0.types === (ph ? 0 : 3) && st0.own === (ph ? 0 : 3) && /visitors see nothing of it until you press Make it live/.test(st0.hello),
        `${sz}: one panel: Design (five designs, Flyer not offered), Palette (Original first and chosen), six accents, Background${ph ? '; the phone leaves out own colours and type and says where they are' : ', Type and own colours'}; the first-run line`, JSON.stringify(st0));
      check(ph ? /^Phone, 390 px wide, shown at \d+ %$/.test(st0.scale) && st0.up : /^Laptop, 1,280 px wide, shown at \d+ %$/.test(st0.scale) && st0.rail && !st0.up, `${sz}: the preview says what it shows (${st0.scale})${ph ? ', and a way back to all pages' : '; at 1,280 px the menu starts as a rail'}`);
      let p0 = await pv(), s0 = await state();
      check(/^\/\?look=today&lkey=\d+$/.test(p0.src) && p0.css === '' && p0.theme === 'light' && /Everything here is live/.test(s0.n) && !s0.live && s0.now === 'Live now: Today · Original · Ember · Swiss',
        `${sz}: the preview is the home page itself, as it is live; "Everything here is live", Make it live is off`, JSON.stringify([p0.src, s0]));
      const asV = await page.evaluate(() => [!!S.site?.admin, ...document.querySelector('.le-frame').contentWindow.eval('[!!S.site?.admin, PREVIEW]')]);
      check(asV.join() === 'true,false,true', `${sz}: the preview asks as a visitor: it shows the page a visitor gets, reads what a visitor's page reads and counts no plays`, asV.join());
      if (!ph) { // the menu: folds and opens, and the choice stays
        await tap('.adm-pin'); const o = await page.evaluate(() => [document.querySelector('.adm').classList.contains('adm-rail'), localStorage.getItem('site.admRail'), document.querySelector('.adm-pin').getAttribute('aria-label')]);
        await page.reload(); await ready(); const o2 = await page.evaluate(() => document.querySelector('.adm').classList.contains('adm-rail'));
        check(!o[0] && o[1] === '"open"' && o[2] === 'Fold the menu' && !o2, 'laptop: the menu opens from the rail, and stays open after a reload', JSON.stringify([o, o2]));
        await tap('.adm-pin'); await page.evaluate(() => localStorage.removeItem('site.admRail')); }
      await shot(page, `editor-${sz}-first`, false);
      // a palette and an accent: in the preview only
      await tap('[data-preset=clay]'); await page.waitForTimeout(300); await tap('[data-acc=lagoon]'); await page.waitForTimeout(300);
      let s = await saved(); p0 = await pv(); s0 = await state();
      check(s.look_preset === 'original' && s.look_accent === 'ember' && await tok('bg') === '#e9e8e0' && p0.bg === '#ece4da' && p0.acc === '#2f6f8a' && /^2 changes not live yet/.test(s0.n) && s0.live && s0.marks === 'palette,accent' && !s0.list.length,
        `${sz}: a palette and an accent change the preview and nothing else: not saved, this admin keeps its colours; "2 changes not live yet", the list folded`, JSON.stringify([s.look_preset, p0.bg, p0.acc, s0]));
      await tap('.le-n'); s0 = await state();
      check(s0.list.join(' | ') === 'Palette: Original → Clay | Accent: Ember → Lagoon', `${sz}: unfolded, the changes are said in words`, s0.list.join(' | '));
      const vis0 = await (await raw('/')).text();
      check(/<style id="look"><\/style>/.test(vis0), `${sz}: a visitor’s page still has nothing of it`);
      // a reload keeps the draft (this tab only)
      await page.reload(); await ready(); p0 = await pv(); s0 = await state();
      check(/^2 changes/.test(s0.n) && p0.bg === '#ece4da', `${sz}: a reload keeps the draft`, s0.n);
      // a design: the frame loads it
      await tap('[data-design=blueprint]'); await ready(); p0 = await pv();
      check(p0.look === 'blueprint' && /look=blueprint/.test(p0.src) && /lpaper=cyanotype/.test(p0.src) && await page.locator('.le-sub .dd[name=look_machine]').count() === 1, `${sz}: Blueprint in the preview, with its machine and paper to try`, p0.src);
      { const w = await page.evaluate(() => { const s = document.querySelector('.le-sub .dd[name=look_machine]'); let b = s; while (b && !b.querySelector('.le-mono')) b = b.parentElement;
          return { first: s.textContent, seed: b?.querySelector('.le-mono').textContent, text: b?.innerText || '' }; });
        check(w.first === 'From your seed' && /^Seed \d{1,9}$/.test(w.seed) && w.text.includes('Every seed draws another machine; the same seed always draws the same.') && !/\b(key|number)\b/i.test(w.text),
          `${sz}: Blueprint's picture is named by its seed, and the machine comes "From your seed"; no key and no number is said`, JSON.stringify([w.first, w.seed])); }
      await page.evaluate(() => [...document.querySelectorAll('.le-sub .seg button')].find(b => b.dataset.v === 'film').click()); await ready(); p0 = await pv();
      check(/lpaper=film/.test(p0.src) && (await saved()).look_paper === '', `${sz}: the paper is tried in the preview, not saved`, p0.src);
      // the preview's own light and dark
      await tap('.le-tools [data-v=dark]'); await page.waitForTimeout(400); p0 = await pv();
      check(p0.theme === 'dark' && await page.evaluate(() => document.documentElement.dataset.theme) === 'light', `${sz}: the preview’s Dark shows the dark version there; this admin stays light`);
      await tap('.le-tools [data-v=light]'); await page.waitForTimeout(300);
      // own colours (not on the phone): an unreadable text colour is shown made readable, in the preview as on the page
      if (!ph) {
        await page.evaluate(() => { const i = document.querySelector('[data-ownhex=fg]'); i.value = '#d9cfc4'; i.dispatchEvent(new Event('change', { bubbles: true })); }); await page.waitForTimeout(400); p0 = await pv();
        const warn = await page.evaluate(() => [...document.querySelectorAll('.le-warn')].map(w => w.textContent));
        check(warn.some(w => /Your page shows the text( and the accent)? a little darker, so it can be read/.test(w)) && p0.fg === L.palette(L.lookOf({ look_preset: 'clay', look_accent: 'lagoon', look_design: 'blueprint', look_paper: 'film', look_mine: '{"light":{"fg":"#d9cfc4"}}' }), 'light').fg && p0.fg !== '#d9cfc4' && (await saved()).look_mine === '', 'laptop: a text colour too faint to read is shown darker, in the preview too, and says so', p0.fg);
        await tap('[data-ownclear=fg]'); await page.waitForTimeout(300);
      }
      // leaving asks once: Stay keeps everything
      const leaveAsk = async how => { await how(); await page.waitForTimeout(400); return page.evaluate(() => ({ at: location.pathname, h: document.querySelector('#modal:not([hidden]) .dlg h2')?.textContent, b: [...document.querySelectorAll('#modal .dlg-btns .btn')].map(b => b.textContent) })); };
      let q = await leaveAsk(() => ph ? tap('.le-up') : tap('.adm-item[href="/admin/sections"]'));
      check(q.at === '/admin/look' && /^4 changes are not live$/.test(q.h) && q.b.join() === 'Stay here,Leave without them,Make it live and go', `${sz}: leaving with changes asks once: Stay here, Leave without them, Make it live and go`, JSON.stringify(q));
      await page.evaluate(() => document.querySelector('#modal .dlg-btns .btn').click()); await page.waitForTimeout(300); s0 = await state();
      check(/^4 changes/.test(s0.n) && await page.evaluate(() => location.pathname) === '/admin/look', `${sz}: Stay here keeps them`);
      q = await leaveAsk(() => page.evaluate(() => history.back()));
      check(q.at === '/admin/look' && /not live$/.test(q.h || ''), `${sz}: the browser’s Back asks too`, JSON.stringify(q));
      await page.evaluate(() => document.querySelector('#modal .dlg-btns .btn').click()); await page.waitForTimeout(300);
      // Back to live, and Undo
      await tap('.le-undo'); await ready(); s0 = await state(); p0 = await pv();
      const undo = await page.evaluate(() => [...document.querySelectorAll('#toast button')].map(b => b.textContent).join());
      check(/Everything here is live/.test(s0.n) && p0.look === 'today' && p0.css === '' && undo === 'Undo', `${sz}: Back to live drops the draft, with Undo`, JSON.stringify([s0.n, p0.look, undo]));
      await page.evaluate(() => document.querySelector('#toast button').click()); await ready(); s0 = await state();
      check(/^4 changes/.test(s0.n) && (await pv()).look === 'blueprint', `${sz}: Undo brings the draft back`, s0.n);
      // Make it live: one request, everything at once; then this admin wears it too
      const posts = []; page.on('request', r => { if (r.method() === 'POST' && r.url().endsWith('/api/admin/settings')) posts.push(JSON.parse(r.postData() || '{}')); });
      await tap('#le-live'); s = await saved(); s0 = await state();
      check(posts.length === 1 && Object.keys(posts[0]).sort().join() === 'look_accent,look_design,look_design_was,look_paper,look_preset' && s.look_preset === 'clay' && s.look_accent === 'lagoon' && s.look_design === 'blueprint' && s.look_paper === 'film'
        && /Everything here is live/.test(s0.n) && await tok('bg') === '#ece4da' && /Blueprint · Clay · Lagoon · Swiss/.test(s0.now), `${sz}: Make it live sends every change in one request; this admin wears the look now`, JSON.stringify(posts));
      const v1 = await open(sz, 'light', '/', { out: true });
      check(await v1.page.evaluate(() => document.documentElement.dataset.look) === 'blueprint', `${sz}: a visitor gets Blueprint on drafting film`); await v1.ctx.close();
      // a picture: uploaded, in the preview; on the page only once made live
      await tap('[data-design=today]'); await ready();
      const [fc] = await Promise.all([page.waitForEvent('filechooser', { timeout: 5000 }).catch(() => null), tap('[data-back=picture]')]);
      if (fc) { await fc.setFiles(jpg); await page.waitForTimeout(2500); } else throw new Error('no file dialog');
      await ready(); s = await saved(); p0 = await pv(); const v = /back\.jpg\?v=(\d+)/.exec(p0.pic)?.[1];
      const served = v && await raw('/back.jpg?v=' + v);
      check(s.look_back === 'none' && !s.look_back_v && v && served.status === 200 && served.headers.get('content-type') === 'image/jpeg' && /gradient/.test(p0.pic) && /86%/.test(p0.veil),
        `${sz}: a picture is uploaded and shown in the preview, dimmed; nothing is saved and a visitor’s page has none`, JSON.stringify([s.look_back, s.look_back_v, p0.pic.slice(0, 60)]));
      // its strength: the preview follows while it moves; it waits for Make it live like the rest
      const slide = (v, done) => page.evaluate(([v, done]) => { const i = document.querySelector('.le-slider input.range'); i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); if (done) i.dispatchEvent(new Event('change', { bubbles: true })); }, [v, done]);
      const sl = await page.evaluate(() => { const i = document.querySelector('.le-slider input.range'); return i && { h: Math.round(i.getBoundingClientRect().height), v: i.value, min: i.min, max: i.max, label: i.getAttribute('aria-label'), out: document.querySelector('.le-slider output').textContent }; });
      await slide(30, false); await page.waitForTimeout(200); p0 = await pv();
      check(sl && sl.h >= 44 && sl.v === '14' && sl.min === '4' && sl.max === '40' && sl.label && sl.out === '14 %' && /70%/.test(p0.veil), `${sz}: Strength is the site’s slider, 4 to 40 %, and the preview follows it`, JSON.stringify(sl) + p0.veil);
      await slide(30, true); await page.waitForTimeout(300); await tap('.le-n'); s0 = await state();
      check(s0.list.join(' | ') === 'Design: Blueprint → Today | Background: Plain colour → Picture | Picture: a new one | Picture strength: 14 % → 30 %' && (await saved()).look_dim === '14', `${sz}: the list says it all in words`, s0.list.join(' | '));
      await tap('#le-live'); s = await saved();
      const v2 = await open(sz, 'dark', '/', { out: true }); const vpic = await v2.page.evaluate(() => getComputedStyle(document.body, '::before').backgroundImage);
      check(s.look_back === 'picture' && s.look_back_v === v && s.look_dim === '30' && vpic.includes('/back.jpg?v=' + v), `${sz}: made live, a visitor’s page has the picture at 30 %`, vpic.slice(0, 80)); await v2.ctx.close();
      const vis = await open(sz, 'light', '/', { out: true }); const read = await measure(vis.page);
      check(Math.min(...read.text) >= 4.5 && !read.wide, `${sz}: a visitor’s page with the picture: headings and text keep their contrast (${Math.min(...read.text)} : 1)`); await shot(vis.page, `home-${sz}-picture`, false); await vis.ctx.close();
      // a second picture, not made live, and a third: the one in between is not kept
      const putPic = async () => (await (await raw('/api/admin/look/back', { method: 'PUT', headers: { cookie: 'site_s=' + site.session, 'X-Site': '1' }, body: readFileSync(jpg) })).json()).v;
      const a = await putPic(); await new Promise(r => setTimeout(r, 5)); const b2 = await putPic();
      const st3 = [(await raw('/back.jpg?v=' + v)).status, (await raw('/back.jpg?v=' + a)).status, (await raw('/back.jpg?v=' + b2)).status];
      check(st3.join() === '200,404,200' && (await saved()).look_back_v === v, `${sz}: an upload keeps the live picture and the newest; one that never went live goes`, st3.join());
      // a texture over the picture: in the preview only, with its own sliders; the laptop also has blur and reach
      await tap('button[data-tex=noise]'); await ready(); s0 = await state(); if (!s0.list.length) { await tap('.le-n'); s0 = await state(); }
      const tx = await page.evaluate(() => { const d = document.querySelector('.le-frame').contentDocument, a = getComputedStyle(d.body, '::after');
        return { img: a.backgroundImage, size: a.backgroundSize, sl: [...document.querySelectorAll('.le-slider input[data-tex]')].map(i => i.dataset.tex).join() }; });
      check(/feTurbulence/.test(tx.img) && tx.size === 'auto' && s0.list.includes('Texture: None → Noise') && (await saved()).look_tex === ''
        && tx.sl === (ph ? 'look_tex_a,look_tex_s' : 'look_blur,look_fade,look_tex_a,look_tex_s'), `${sz}: Noise over the picture shows in the preview at its own size; nothing is saved; ${ph ? 'the phone leaves blur and reach out' : 'blur and reach are there'}`, JSON.stringify({ ...tx, img: tx.img.slice(0, 40) }));
      if (shots) await shot(page, `editor-${sz}-noise`, false);
      await tap('.le-undo'); await ready();
      if (!ph) { // presets: saved at once, never live
        const pres = async () => (await (await raw('/api/admin/presets', { headers: { cookie: 'site_s=' + site.session } })).json()).presets;
        const savePre = async (name, whole) => { await page.evaluate(() => [...document.querySelectorAll('.le-acts .btn')].find(b => b.textContent === 'Save as preset').click()); await page.waitForSelector('.dlg input[type=text]');
          await page.evaluate(([n, whole]) => { document.querySelector('.dlg input[type=text]').value = n; if (whole) document.querySelector('.dlg input[value=look]').click(); document.querySelector('.dlg-btns .btn.solid').click(); }, [name, whole]); await page.waitForTimeout(500); return pres(); };
        await tap('[data-preset=moss]'); let th = await savePre('Night shop');
        check(th.length === 1 && th[0].name === 'Night shop' && th[0].preset === 'moss' && !th[0].more && (await saved()).look_preset === 'clay' && await page.locator('.le-chip [data-theme="Night shop"]').count() === 1, 'laptop: Save as preset keeps the colours under a name, at once; nothing goes live', JSON.stringify(th));
        th = await savePre('night SHOP');
        check(th.length === 1 && /one with this name/.test(await page.evaluate(() => document.querySelector('#toast').textContent)), 'laptop: a second preset with the same name is refused');
        await tap('[data-type=editorial]'); th = await savePre('Full look', true);
        const full = th.find(t => t.name === 'Full look');
        check(full?.more?.look_type === 'editorial' && full.more.look_back === 'picture' && full.more.look_back_v === v && await page.locator('.le-sec[data-sec=looks] .le-chip').count() === 1, 'laptop: the whole look is kept too, with its picture, and listed under Saved looks', JSON.stringify(full));
        /* the picture of a saved look stays when the page has another and a new one comes */
        await set({ look_back_v: b2 }); const c3 = await putPic(); const kept = [(await raw('/back.jpg?v=' + v)).status, (await raw('/back.jpg?v=' + b2)).status, (await raw('/back.jpg?v=' + c3)).status];
        await set({ look_back_v: v });
        check(kept.join() === '200,200,200', 'laptop: a saved look keeps its picture; uploads spare it', kept.join());
        await tap('.le-undo'); await page.waitForTimeout(300); await tap('.le-chip [data-theme="Full look"]'); await page.waitForTimeout(400); s0 = await state();
        check(/^2 changes/.test(s0.n) && (await saved()).look_type === 'swiss', 'laptop: applying a saved look changes the preview only', s0.n);
        await tap('.le-undo'); await page.waitForTimeout(300);
        await tap('.le-chip [aria-label="Delete Night shop"]'); await page.waitForTimeout(400); th = await pres();
        const undoDel = await page.evaluate(() => document.querySelector('#toast button')?.textContent);
        check(th.length === 1 && undoDel === 'Undo', 'laptop: a preset is deleted with Undo');
        await page.evaluate(() => document.querySelector('#toast button').click()); await page.waitForTimeout(400); th = await pres();
        check(th.map(t => t.name).join() === 'Night shop,Full look', 'laptop: Undo puts it back where it was', th.map(t => t.name).join());
        // the code view: the values as a list, the CSS under it; a value outside its range is not taken
        await tap('.le-pan-top .seg button[data-v=code]');
        const cv = await page.evaluate(() => ({ rows: [...document.querySelectorAll('.le-tok')].map(r => r.dataset.tok).join(), css: document.querySelector('.le-css')?.textContent || '', cap: document.querySelector('.le-pan-top .t-cap').textContent,
          free: document.querySelectorAll('.le-pan textarea').length }));
        check(cv.rows === '--bg,--fg,--acc,--panel,--line,--mut,--r,--r-m,--r-l,--f-head,--ls-heading,--fw-bold' && cv.cap === 'Code: your values' && /--veil|--bg/.test(cv.css) && !cv.free,
          'laptop: Code shows the values as a list and the CSS the page gets under it, to read; there is no free CSS', JSON.stringify(cv).slice(0, 200));
        if (shots) await shot(page, 'editor-laptop-code', false);
        const tok = (k, v) => page.evaluate(([k, v]) => { const i = document.querySelector(`[data-tok="${k}"] input.le-hex`); i.value = v; i.dispatchEvent(new Event('change', { bubbles: true })); }, [k, v]);
        await tok('--r-m', '99'); await page.waitForTimeout(200);
        const err = await page.evaluate(() => { const m = document.querySelector('[data-tok="--r-m"] + .le-tmsg, [data-tok="--r-m"] .le-tmsg'); return m && !m.hidden ? m.textContent : ''; });
        check(/0 to 24 px/.test(err) && /Everything here is live/.test((await state()).n), 'laptop: a value outside its range is not taken, and the row says why', err);
        await tok('--r-m', '14'); await ready(); s0 = await state(); if (!s0.list.length) { await tap('.le-n'); s0 = await state(); }
        const got = await page.evaluate(() => [document.querySelector('.le-frame').contentDocument.getElementById('look').textContent, document.querySelector('.le-css').textContent]);
        check(/--r-m:14px/.test(got[0]) && /--r-m:14px/.test(got[1]) && s0.list.includes('Corners: 6 px → 14 px') && (await saved()).look_tokens === '', 'laptop: a value goes into the preview and the CSS below, and into the list in words; nothing is saved', s0.list.join(' | '));
        await tap('#le-live'); await page.waitForTimeout(600); const vis4 = await (await raw('/')).text();
        check((await saved()).look_tokens === '{"rm":14}' && /--r-m:14px/.test(vis4), 'laptop: made live, a visitor’s page has it', (await saved()).look_tokens);
        await set({ look_tokens: '' }); await tap('.le-pan-top .seg button[data-v=controls]'); await page.reload(); await ready();
      }
      // a page that still has Flyer: it stays, is told once, and Keep answers it for good
      await set({ look_design: 'flyer' }); await page.goto(site.front + '/admin/look'); await ready();
      const fly = await page.evaluate(() => ({ designs: [...document.querySelectorAll('[data-design]')].map(b => b.dataset.design).join(), warn: document.querySelector('[data-sec=design] .le-warn')?.textContent || '' }));
      await page.evaluate(() => [...document.querySelectorAll('.le-warn .btn')].find(b => /^Keep/.test(b.textContent)).click()); s = await saved();
      await page.reload(); await ready();
      const fly2 = await page.evaluate(() => !!document.querySelector('[data-sec=design] .le-warn') || /retired/.test(document.querySelector('.le-body').textContent));
      check(fly.designs === 'today,field,signal,flyer,tape,blueprint,abyss' && /Flyer is retired/.test(fly.warn) && s.look_flyer_note === 'flyer' && s.look_design === 'flyer' && !fly2 && /Everything here is live/.test((await state()).n),
        `${sz}: Flyer stays on a page that has it; Keep Flyer answers the note for good and changes nothing else`, JSON.stringify([fly, s.look_flyer_note, fly2]));
      // leaving without them
      await tap('[data-preset=slate]'); await page.waitForTimeout(300);
      await leaveAsk(() => ph ? tap('.le-up') : tap('.adm-item[href="/admin/sections"]'));
      await page.evaluate(() => [...document.querySelectorAll('#modal .dlg-btns .btn')].find(b => b.textContent === 'Leave without them').click()); await page.waitForTimeout(900);
      check(await page.evaluate(() => location.pathname) === (ph ? '/admin' : '/admin/sections') && (await saved()).look_preset === 'clay' && !await page.evaluate(() => sessionStorage.getItem('look-draft')), `${sz}: Leave without them goes, and the draft is gone`);
      await page.goto(site.front + '/admin/look'); await ready();
      const scan = await page.evaluate(() => { const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT), hits = [];
        for (let x; (x = w.nextNode());) if (/^(false|null|undefined|NaN|0)$|\bNaN\b|undefined/.test(x.data.trim()) && !x.parentElement.closest('script, code, style, .le-mono')) hits.push(x.data.trim().slice(0, 40));
        const sv = document.querySelector('.le-save').getBoundingClientRect();
        return { hits, wide: document.documentElement.scrollWidth > innerWidth + 1, save: sv.bottom <= innerHeight + 1 && sv.top >= 0 }; });
      check(!scan.hits.length && !scan.wide && scan.save, `${sz}: no stray text, nothing wider than the screen, the save bar in view`, JSON.stringify(scan));
      await shot(page, `editor-${sz}-live`, false);
      // closing the tab with changes asks the browser's own question
      await tap('[data-preset=mono]'); await page.waitForTimeout(300);
      const asked = await new Promise(res => { page.once('dialog', d => { res(d.type()); d.dismiss().catch(() => {}); }); page.close({ runBeforeUnload: true }).catch(() => {}); setTimeout(() => res('none'), 3000); });
      check(asked === 'beforeunload', `${sz}: closing the tab with changes asks first`, asked);
      // the Overview knows
      const ov0 = await open(sz, 'light', '/admin/overview');
      const ov = await ov0.page.evaluate(() => ({ fact: [...document.querySelectorAll('.ov-fact')].map(f => f.textContent).find(t => /^Look/.test(t)), done: [...document.querySelectorAll('.ov-todo li')].find(l => /Choose a look/.test(l.textContent))?.classList.contains('done'), badge: document.querySelector('.adm-item[href="/admin/look"] .tag')?.textContent }));
      check(/Clay|your own/.test(ov.fact) && ov.done && !ov.badge && st0.badge === 'new', `${sz}: the Overview shows the look and ticks “Choose a look”; “new” is gone from the sidebar`, JSON.stringify(ov));
      await ov0.ctx.close();
      check(!errs.filter(e => !/Failed to load resource|404|net::ERR/.test(e)).length, `${sz}: no errors in the page`, errs.slice(0, 3).join(' | '));
      await ctx.close();
      // the order of the sections: on the Sections page (Look points there)
      await set({ ...STD, look_back_v: '', look_design: '' });
      { const { ctx, page } = await open(sz, 'light', '/admin/sections');
        const tap = (sel, n = 0) => page.evaluate(([sel, n]) => document.querySelectorAll(sel)[n].click(), [sel, n]);
        const saved = async () => { await page.waitForTimeout(700); return (await site.api('GET', '/api/admin/all')).settings; };
        let s;
        const first = await page.evaluate(() => ({ ord: [...document.querySelectorAll('.look-ord')].map(r => r.dataset.sec).join(), top: document.querySelector('.sec h2')?.textContent, why: [...document.querySelectorAll('.sec')].some(x => /Why this page exists/.test(x.querySelector('h2')?.textContent) && x.querySelector('label.f')) }));
        check(first.ord === 'music,mixes,live,press,merch,bio' && first.top === 'Sections on your home page' && first.why, `${sz}: the Sections page starts with the sections of the home page, in their order; the Why page switch is still there`, JSON.stringify(first));
        // “Picked for you”: by itself, none, or one release (only what is public and can be played is offered: here nothing)
        { const dd = page.locator('.sec', { hasText: '“Picked for you”' }).locator('.dd');
          const was = await dd.innerText(); await dd.click();
          const opts = await page.locator('[role=option]').allInnerTexts();
          await page.locator('[role=option]', { hasText: 'Nothing' }).click(); s = await saved();
          check(was === 'A different release on each visit' && opts.length === 2 && s.home_pick === 'off', `${sz}: “Picked for you” starts as a different release on each visit, and Nothing is saved`, JSON.stringify([was, opts, s.home_pick]));
          await site.api('POST', '/api/admin/settings', { home_pick: 'a b' });
          check((await site.api('GET', '/api/site')).settings.home_pick === 'off', `${sz}: a value that could be no release is refused`);
          await set({ home_pick: '' }); }
        await tap('.look-ord[data-sec=live] button', 0); s = await saved();
        check(s.look_order === 'music,live,mixes,press,merch,bio' && (await page.evaluate(() => [...document.querySelectorAll('.look-ord')].map(r => r.dataset.sec).join())) === 'music,live,mixes,press,merch,bio', `${sz}: Up moves a section`, s.look_order);
        await tap('.look-ord[data-sec=merch] button', 2); s = await saved();
        const nav = await page.evaluate(() => [...document.querySelectorAll('#top nav a')].map(a => a.dataset.sec).join());
        check(s.look_hidden === 'merch' && nav === 'music,live,mixes,press,bio' && await page.locator('.look-ord[data-sec=merch].off').count() === 1, `${sz}: the eye hides a section, in the page’s own menu at once`, nav);
        const ends = await page.evaluate(() => [document.querySelector('.look-ord:first-child button').disabled, document.querySelectorAll('.look-ord:last-child button')[1].disabled, [...document.querySelectorAll('.look-ord button')].every(b => b.querySelector('svg') && b.getAttribute('aria-label'))]);
        check(ends.every(Boolean), `${sz}: the first cannot go up, the last cannot go down; every button is a drawing with a name`);
        await ctx.close(); }
      // back to Original: exactly the stylesheet again
      await set({ ...STD, look_back_v: '' });
      const o = await open(sz, 'light', '/', { out: true }); const m = await measure(o.page);
      check(m.bg === '#e9e8e0' && m.accV === '#b5502f' && m.img === 'none' && /Helvetica/.test(m.head) && /<style id="look"><\/style>/.test(await (await raw('/')).text()), `${sz}: back on Original, the page is the stylesheet’s own again`);
      await o.ctx.close();
    }
    await browser.close();
  }
} finally {
  site.stop();
  if (!process.env.KEEP) rmSync(dir, { recursive: true, force: true });
}
console.log(`\n${count - bad} of ${count} checks passed${bad ? `, ${bad} FAILED` : ''}`);
process.exit(bad ? 1 : 0);
