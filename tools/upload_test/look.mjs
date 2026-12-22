/* The page's look (Admin → Your page → Look; static/look.js), on a fresh local site, in WebKit and Chromium.
     PLAYWRIGHT=<folder of playwright-core> node tools/upload_test/look.mjs [engine]
   Checks: the rules by themselves (every preset with every accent, light and dark: text 4.5 : 1, accent 3 : 1; broken
   settings fall back; "Fix it" lands on a readable colour), the page every site starts with (nothing written, the
   stylesheet's own colours), a look in the page itself before any script runs (no flash), every preset as the browser
   really draws it (text, quiet text, links and buttons measured on the page, light and dark), the order of the home
   sections in the menu, on the page and in what search engines get, who may change it (only the owner's own browser),
   and the editor: presets, accents, own colours with the check and Fix it, background, picture, type, order, at both
   sizes. SHOTS=<folder> keeps screenshots. Downloads nothing.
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
    check(pub === 'look_accent,look_back,look_back_v,look_design,look_dim,look_hidden,look_key,look_machine,look_mine,look_order,look_paper,look_preset,look_type', 'a visitor’s browser gets the look’s settings and nothing more about it (they are what the page shows; the design before the last one, look_design_was, goes to the owner only)', pub);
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

    /* ---------- the editor */
    console.log(`\n${engine}: the editor`);
    for (const sz of ['laptop', 'phone']) {
      await set(STD);
      const { ctx, page, errs } = await open(sz, 'light', '/admin/look');
      const tap = (sel, n = 0) => page.evaluate(([sel, n]) => { const e = document.querySelectorAll(sel)[n]; if (!e) throw new Error('nothing matches ' + sel); e.click(); }, [sel, n]);
      const saved = async () => { await page.waitForTimeout(700); return (await site.api('GET', '/api/admin/all')).settings; };
      const tok = k => page.evaluate(k => getComputedStyle(document.documentElement).getPropertyValue('--' + k).trim(), k);
      const st0 = await page.evaluate(() => ({ presets: [...document.querySelectorAll('.look-preset')].map(b => [b.textContent, b.classList.contains('on')]), sws: document.querySelectorAll('.look-sw').length, cards: [...document.querySelectorAll('.look-card b')].map(b => b.textContent),
        art: [...document.querySelectorAll('.look-cards')[0].querySelectorAll('.look-art svg')].length, ord: [...document.querySelectorAll('.look-ord')].map(r => r.dataset.sec), see: !!document.querySelector('.look-main .adm-see a[href="/admin/sections"]'), prev: !!document.querySelector('.look-site'), lines: [...document.querySelectorAll('.look-line')].map(l => l.textContent),
        tops: [...document.querySelectorAll('.look-cards')].map(g => [...g.querySelectorAll('.look-card b')].map(b => Math.round(b.getBoundingClientRect().top))), badge: document.querySelector('.adm-item[href="/admin/look"] .tag')?.textContent }));
      check(st0.presets.map(p => p[0]).join() === 'Original,Moss,Clay,Slate,Mono' && st0.presets[0][1] && st0.sws === 6 && st0.cards.join() === 'Plain,Grain,Your picture,Swiss,Editorial,Typewriter' && st0.art === 3 && !st0.ord.length && st0.see && st0.prev,
        `${sz}: five presets with Original first and chosen, six accents, three backgrounds with drawings, three type pairs, six sections, a preview`, JSON.stringify(st0));
      if (sz === 'laptop') check(st0.tops.every(t => new Set(t).size === 1), 'laptop: the names on the cards of a row stand on one line', JSON.stringify(st0.tops));
      check(/Text: readable \(12\.0 : 1\)/.test(st0.lines[0]) && /Accent: stands out \(4\.1 : 1\)/.test(st0.lines[1]), `${sz}: it says how readable the colours are`, st0.lines.join(' | '));
      await shot(page, `editor-${sz}-original`);
      // a preset, then an accent: saved, and on this page at once
      await tap('.look-preset[data-preset=clay]'); let s = await saved();
      check(s.look_preset === 'clay' && await tok('bg') === '#ece4da' && /--p-bg:\s*#ece4da/.test(await page.locator('.look-site').getAttribute('style')) && /^Clay/.test(await page.locator('.look-preset.on').innerText()), `${sz}: a preset is saved by itself and shows at once, here and in the preview`, s.look_preset + ' ' + await tok('bg'));
      await tap('.look-sw[data-acc=lagoon]'); s = await saved();
      check(s.look_accent === 'lagoon' && await tok('acc') === '#2f6f8a', `${sz}: an accent too`, s.look_accent + ' ' + await tok('acc'));
      // the other version
      await tap('.seg [data-mode=dark]'); await page.waitForTimeout(300);
      check(await tok('bg') === '#16110e' && /dark version/i.test(await page.locator('.look-prev .t-cap').innerText()) && /--p-bg:\s*#16110e/.test(await page.locator('.look-site').getAttribute('style')), `${sz}: “Dark version” shows and edits the dark colours`);
      await tap('.seg [data-mode=light]'); await page.waitForTimeout(300);
      // own colours: a text colour that cannot be read is not saved, Fix it makes it readable and saves
      const colour = (k, v, done = true) => page.evaluate(([k, v, done]) => { const i = document.querySelector(`.look-pick input[data-col=${k}]`); i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); if (done) i.dispatchEvent(new Event('change', { bubbles: true })); }, [k, v, done]);
      await colour('fg', '#d9cfc4', false); await page.waitForTimeout(150);
      const live = await page.evaluate(() => ({ prev: document.querySelector('.look-site').getAttribute('style'), lines: [...document.querySelectorAll('.look-line')].map(l => l.textContent), page: getComputedStyle(document.documentElement).getPropertyValue('--fg').trim(), still: !!document.querySelector('.look-pick input[data-col=fg]') }));
      check(/--p-fg:\s*#d9cfc4/.test(live.prev) && /Text: hard to read/.test(live.lines[0]) && live.page === '#2d2520', `${sz}: while a colour is being picked, only the preview changes, and it says “hard to read”`, JSON.stringify(live.lines));
      await colour('fg', '#d9cfc4'); s = await saved();
      check(!s.look_mine && await tok('fg') === '#2d2520' && /Not on your page yet/.test(await page.locator('.look-checks').innerText()) && await page.locator('.look-line button[data-fix=fg]').count() === 1, `${sz}: an unreadable text colour is not saved and not on the page; “Fix it” is offered`, s.look_mine);
      await shot(page, `editor-${sz}-unreadable`);
      await tap('.look-line button[data-fix=fg]'); s = await saved();
      const mine = JSON.parse(s.look_mine || '{}').light || {};
      check(mine.fg && L.contrast(mine.fg, mine.bg) >= 4.5 && await tok('fg') === mine.fg && !/hard to read|Not on your page/.test(await page.locator('.look-checks').innerText()), `${sz}: Fix it finds the nearest readable colour, saves it and puts it on the page`, JSON.stringify(mine));
      await colour('bg', '#203040'); s = await saved();   // a dark background under dark text: not saved either
      check(JSON.parse(s.look_mine).light.bg !== '#203040' && /hard to read/.test(await page.locator('.look-checks').innerText()), `${sz}: a background that makes the text unreadable is not saved either`);
      await colour('acc', '#ff00aa');
      await tap('.look-reset'); s = await saved();
      check(!s.look_mine && await tok('bg') === '#ece4da' && await tok('acc') === '#2f6f8a', `${sz}: “Back to the preset’s light colours” undoes own colours`, s.look_mine);
      await colour('acc', '#0a7a55'); s = await saved();
      check(JSON.parse(s.look_mine).light.acc === '#0a7a55' && await tok('acc') === '#0a7a55' && !JSON.parse(s.look_mine).dark, `${sz}: a readable own colour is saved for the light version only`, s.look_mine);
      await tap('.look-sw[data-acc=rose]'); s = await saved();
      check(s.look_accent === 'rose' && !(JSON.parse(s.look_mine || '{}').light || {}).acc && await tok('acc') === '#a3445f', `${sz}: choosing one of the six accents replaces the own accent`, s.look_mine);
      // a mix of one's own is never lost: it stays as "Custom", and can be kept as a theme with a name
      const cards = () => page.evaluate(() => ({ custom: !!document.querySelector('.look-preset[data-custom]'), customOn: !!document.querySelector('.look-preset[data-custom].on'), keep: !!document.querySelector('.look-keep button'),
        themes: [...document.querySelectorAll('.look-preset[data-theme]')].map(b => [b.dataset.theme, b.classList.contains('on')]), del: [...document.querySelectorAll('.look-del')].every(b => b.querySelector('svg') && b.getAttribute('aria-label')), on: document.querySelectorAll('.look-preset.on').length }));
      const keepAs = async (name, all) => { await tap('.look-keep button'); await page.waitForSelector('.dlg input'); await page.evaluate(([n, all]) => { document.querySelector('.dlg input[type=text]').value = n; if (all) document.querySelector('.dlg .look-all input').click(); document.querySelector('.dlg-btns .btn.solid').click(); }, [name, all]); return saved(); };
      const mix = s.look_mine; let c = await cards();
      check(c.custom && c.customOn && c.keep && c.on === 1 && !c.themes.length, `${sz}: own colours show as the card “Custom”, with “Save as a theme”`, JSON.stringify(c));
      await tap('.look-preset[data-preset=moss]'); s = await saved(); c = await cards();
      check(s.look_preset === 'moss' && !s.look_mine && JSON.parse(s.look_custom).preset === 'clay' && JSON.stringify(JSON.parse(s.look_custom).mine) === mix && c.custom && !c.customOn && !c.keep && await tok('bg') === '#e3e6dc', `${sz}: trying a preset does not lose the mix: Custom stays as a card`, s.look_custom);
      await tap('.look-preset[data-custom]'); s = await saved(); c = await cards();
      check(s.look_preset === 'clay' && s.look_accent === 'rose' && s.look_mine === mix && c.customOn, `${sz}: a tap on Custom brings the mix back, accent and both versions`, s.look_mine);
      s = await keepAs('Night shop'); c = await cards();
      const th = JSON.parse(s.look_themes || '[]');
      check(th.length === 1 && th[0].name === 'Night shop' && th[0].preset === 'clay' && JSON.stringify(th[0].mine) === mix && c.themes.join() === 'Night shop,true' && !c.custom && !c.keep && c.del && c.on === 1, `${sz}: “Save as a theme” asks for a name and adds a card; the mix is now that theme`, s.look_themes + JSON.stringify(c));
      await shot(page, `editor-${sz}-theme`);
      await tap('.look-preset[data-preset=original]'); s = await saved(); c = await cards();
      check(!s.look_mine && c.themes.join() === 'Night shop,false' && await tok('bg') === '#e9e8e0', `${sz}: another preset leaves the saved theme alone`);
      await tap('.look-preset[data-theme="Night shop"]'); s = await saved();
      check(s.look_preset === 'clay' && s.look_accent === 'rose' && s.look_mine === mix && (await cards()).themes[0][1], `${sz}: a tap on the theme puts its colours back on the page`, s.look_mine);
      await colour('acc', '#0a7a55'); s = await saved(); c = await cards();
      check(JSON.stringify(JSON.parse(s.look_themes)[0].mine) === mix && c.customOn && !c.themes[0][1] && c.keep, `${sz}: changing a colour afterwards does not change the theme: the page is on Custom again`, JSON.stringify(c));
      s = await keepAs('night SHOP');
      check(JSON.parse(s.look_themes).length === 1 && /already a theme with this name/.test(await page.evaluate(() => document.querySelector('#toast').textContent)), `${sz}: a second theme with the same name is not saved`, s.look_themes);
      s = await keepAs('Green one'); c = await cards();
      check(JSON.parse(s.look_themes).length === 2 && c.themes.join() === 'Night shop,false,Green one,true', `${sz}: a second theme is added next to the first`, JSON.stringify(c.themes));
      const pubS = (await (await raw('/api/site')).json()).settings;
      check(!('look_themes' in pubS) && !('look_custom' in pubS) && (await site.api('GET', '/api/site')).settings.look_themes === s.look_themes && !(await (await raw('/')).text()).includes('Night shop'), `${sz}: visitors get neither the saved themes nor Custom, only the owner does`, Object.keys(pubS).filter(k => /look/.test(k)).join());
      await tap('.look-del', 1); await page.waitForSelector('.dlg-btns .btn.danger'); await tap('.dlg-btns .btn.danger'); s = await saved(); c = await cards();
      check(JSON.parse(s.look_themes).length === 1 && c.themes.join() === 'Night shop,false' && c.customOn && await tok('acc') === '#0a7a55', `${sz}: deleting a theme removes only the card; the page keeps its colours, as Custom`, JSON.stringify(c));
      await tap('.look-sw[data-acc=rose]'); await saved();
      // background and type
      await tap('.look-card[data-back=grain]'); s = await saved();
      const grain = await page.evaluate(() => getComputedStyle(document.body).backgroundImage);
      check(s.look_back === 'grain' && /^url\("data:image\/svg/.test(grain), `${sz}: Grain puts a fine texture behind the page`, grain.slice(0, 30));
      await tap('.look-card[data-type=editorial]'); s = await saved();
      const fam = await page.evaluate(() => [getComputedStyle(document.querySelector('.adm-head h1')).fontFamily, getComputedStyle(document.querySelector('.look .msg')).fontFamily, getComputedStyle(document.querySelector('.look-site-hero b')).fontFamily]);
      check(s.look_type === 'editorial' && /Georgia/.test(fam[0]) && !/Georgia/.test(fam[1]) && /Georgia/.test(fam[2]), `${sz}: Editorial sets headings in a serif and leaves running text alone`, fam.join(' | '));
      // the picture
      const [fc] = await Promise.all([page.waitForEvent('filechooser', { timeout: 5000 }).catch(() => null), tap('.look-card[data-back=picture]')]);
      if (fc) { await fc.setFiles(jpg); await page.waitForTimeout(2500); }
      else { await raw('/api/admin/look/back', { method: 'PUT', headers: { cookie: 'site_s=' + site.session, 'X-Site': '1' }, body: readFileSync(jpg) }); await page.reload(); await page.waitForTimeout(900); }
      s = await saved();
      const pic = await page.evaluate(() => ({ before: getComputedStyle(document.body, '::before').backgroundImage, pos: getComputedStyle(document.body, '::before').position, on: document.querySelector('.look-card[data-back=picture]').classList.contains('on'), again: [...document.querySelectorAll('.look-reset')].map(b => b.textContent).join() }));
      const served = await raw('/back.jpg?v=' + s.look_back_v);
      check(s.look_back === 'picture' && /^\d+$/.test(s.look_back_v) && served.status === 200 && served.headers.get('content-type') === 'image/jpeg' && pic.before.includes('/back.jpg?v=' + s.look_back_v) && /gradient/.test(pic.before) && pic.pos === 'fixed' && pic.on && /Choose another picture/.test(pic.again),
        `${sz}: a picture of one’s own is ${fc ? 'chosen, ' : '(sent without the file dialog) '}stored, served, and sits dimmed behind the page`, JSON.stringify({ ...pic, before: pic.before.slice(0, 60) }));
      await shot(page, `editor-${sz}-picture`);
      const vis = await open(sz, 'light', '/', { out: true });
      const read = await measure(vis.page);
      check(Math.min(...read.text) >= 4.5 && !read.wide, `${sz}: a visitor’s page with the picture: headings and text keep their contrast (${Math.min(...read.text)} : 1 on the plain colour; the picture is dimmed to 14 %)`);
      await shot(vis.page, `home-${sz}-picture`, false); await vis.ctx.close();
      // how much of the picture shows: a slider in the site's own look, live while it moves, saved when let go
      const slide = (v, done) => page.evaluate(([v, done]) => { const i = document.querySelector('.look-dim input.range'); i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); if (done) i.dispatchEvent(new Event('change', { bubbles: true })); }, [v, done]);
      const veil = p => p.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--veil'));
      const sl = await page.evaluate(() => { const i = document.querySelector('.look-dim input.range'), cs = getComputedStyle(i); return i && { plain: (cs.appearance || cs.webkitAppearance) === 'none', h: Math.round(i.getBoundingClientRect().height), v: i.value, out: document.querySelector('.look-dim output').textContent, label: i.getAttribute('aria-label'), min: i.min, max: i.max, fits: i.getBoundingClientRect().right <= innerWidth }; });
      check(sl && sl.plain && sl.h >= 44 && sl.v === '14' && sl.out === '14 %' && sl.label && sl.min === '4' && sl.max === '40' && sl.fits && /86%/.test(await veil(page)), `${sz}: with a picture there is a slider “Picture strength”, drawn by the site, a finger high, at 14 %`, JSON.stringify(sl));
      await slide(30, false); s = await saved();
      check(/70%/.test(await veil(page)) && s.look_dim === '14' && await page.locator('.look-dim output').innerText() === '30 %', `${sz}: moving it changes the page at once and saves nothing yet`, await veil(page));
      await slide(30, true); s = await saved();
      const v2 = await open(sz, 'dark', '/', { out: true });
      check(s.look_dim === '30' && /70%/.test(await veil(v2.page)), `${sz}: letting go saves it; a visitor’s page shows the picture at 30 %`, s.look_dim + await veil(v2.page));
      await v2.ctx.close();
      await slide(40, true); s = await saved();
      const cap = Math.min(L.dimMax(L.lookOf(s), 'light'), L.dimMax(L.lookOf(s), 'dark')), shown = +(/(\d+)%/.exec(await veil(page)) || [])[1];
      check(s.look_dim === '40' && shown >= 100 - L.dimMax(L.lookOf(s), 'light') && (cap === 40 || /Your page stops at/.test(await page.locator('.look-dim-n').innerText())), `${sz}: the page never shows more of the picture than keeps text readable on any picture (here at most ${cap} %)`, `${shown} ${cap}`);
      await slide(30, true); await saved();
      // a theme can also hold the layout: background, strength, type, order
      await colour('acc', '#0a7a55'); s = await keepAs('Full look', true);
      const full = JSON.parse(s.look_themes).find(t => t.name === 'Full look');
      check(full?.more && full.more.back === 'picture' && full.more.dim === 30 && full.more.type === 'editorial' && !JSON.parse(s.look_themes).find(t => t.name === 'Night shop').more && /colours and layout/.test(await page.locator('.look-preset[data-theme="Full look"]').innerText()),
        `${sz}: “Also keep the background, the type and the order” saves a theme with its layout; the card says so`, JSON.stringify(full));
      await tap('.look-card[data-type=swiss]'); await saved(); await tap('.look-card[data-back=none]'); await saved(); await tap('.look-preset[data-preset=mono]'); s = await saved();
      check(s.look_type === 'swiss' && s.look_back === 'none' && s.look_preset === 'mono' && !(await cards()).themes.find(t => t[0] === 'Full look')[1], `${sz}: changing type, background and preset leaves that theme`);
      await tap('.look-preset[data-theme="Full look"]'); s = await saved();
      check(s.look_preset === 'clay' && s.look_type === 'editorial' && s.look_back === 'picture' && s.look_dim === '30' && (await cards()).themes.find(t => t[0] === 'Full look')[1], `${sz}: a tap on it brings colours, picture, strength and type back together`, [s.look_preset, s.look_type, s.look_back, s.look_dim].join());
      await tap('.look-preset[data-theme="Night shop"]'); s = await saved();
      check(s.look_type === 'editorial' && s.look_back === 'picture', `${sz}: a theme without layout changes only the colours`, [s.look_type, s.look_back].join());
      // the order: on the Sections page (Look only points there, and its sketch follows)
      const to = async path => { await page.goto(site.front + path); await page.waitForTimeout(900); };
      await to('/admin/sections');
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
      await to('/admin/look');
      const sketch = await page.locator('.look-site-h span').innerText();
      check(sketch.startsWith('Music · Live · Mixes') && !/Merch/.test(sketch) && !await page.locator('.look-ord').count(), `${sz}: back on Look, the sketch follows the new order and the list is not there any more`, sketch);
      const scan = await page.evaluate(() => { const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT), hits = [];
        for (let x; (x = w.nextNode());) if (/^(false|null|undefined|NaN)$|\bNaN\b|undefined/.test(x.data.trim()) && !x.parentElement.closest('script, code, style')) hits.push(x.data.trim().slice(0, 40));
        return { hits, wide: document.documentElement.scrollWidth > innerWidth + 1 }; });
      check(!scan.hits.length && !scan.wide, `${sz}: no stray text, nothing wider than the screen`, JSON.stringify(scan));
      await shot(page, `editor-${sz}-changed`);
      await page.evaluate(() => document.querySelector('.theme [data-t=dark]').click()); await page.waitForTimeout(400);
      check(/dark version/i.test(await page.locator('.look-prev .t-cap').innerText()), `${sz}: the moon in the header switches the editor to the dark version too`);
      await shot(page, `editor-${sz}-dark`);
      // the Overview knows
      await page.goto(site.front + '/admin/overview'); await page.waitForTimeout(900);
      const ov = await page.evaluate(() => ({ fact: [...document.querySelectorAll('.ov-fact')].map(f => f.textContent).find(t => /^Look/.test(t)), done: [...document.querySelectorAll('.ov-todo li')].find(l => /Choose a look/.test(l.textContent))?.classList.contains('done'), badge: document.querySelector('.adm-item[href="/admin/look"] .tag')?.textContent || '' }));
      check(/Clay|your own/.test(ov.fact) && ov.done && !ov.badge && st0.badge === 'new', `${sz}: the Overview shows the look and ticks “Choose a look”; “new” is gone from the sidebar`, JSON.stringify(ov));
      check(!errs.filter(e => !/Failed to load resource|404|net::ERR/.test(e)).length, `${sz}: no errors in the page`, errs.slice(0, 3).join(' | '));
      await ctx.close();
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
