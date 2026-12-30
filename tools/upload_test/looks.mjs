/* The artist looks (Admin → Your page → Look; static/looks/): on a local site with a made-up artist and real music
   (demo.mjs), every public page in every look, light and dark, phone and laptop, in WebKit and Chromium: the cart (two
   things in it on every page), the Buy window and the download page of an order paid through the stand-in for PayPal
   (paypal.mjs) included. The dates and the page's clock are fixed, so pictures of today's look compare across days.
   PLAYWRIGHT=<folder of playwright-core> node tools/upload_test/looks.mjs
     SHOTS=<folder>    also saves pictures of every page
     ONLY=today,field  only these looks (today is the look every site starts with); ENGINES=webkit only that browser
     BEFORE=<folder>   pictures of today's look made before a change: every one must be the same, pixel for pixel
     SERVE=1           only make the site and keep it running, to look at it by hand */
import { mkdtempSync, mkdirSync, rmSync, readdirSync, readFileSync, existsSync, writeFileSync } from 'node:fs';
import { inflateSync, deflateSync, crc32 } from 'node:zlib';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { startSite } from './site.mjs';
import { startPaypal } from './paypal.mjs';
import { seedDemo, SHARE } from './demo.mjs';

const pw = createRequire(import.meta.url)(process.env.PLAYWRIGHT ? resolve(process.env.PLAYWRIGHT) : 'playwright-core');
const dir = mkdtempSync(join(tmpdir(), 'mycel-looks-')), shots = process.env.SHOTS, before = process.env.BEFORE;
if (shots) mkdirSync(shots, { recursive: true });
let n = 0, bad = 0;
const check = (ok, what, more = '') => { n++; if (!ok) bad++; console.log(ok ? '  ok  ' : '  FAIL', what, ok ? '' : more); };

const LOOKS = ['today', 'field', 'signal', 'flyer', 'tape', 'blueprint', 'abyss'].filter(l => !process.env.ONLY || process.env.ONLY.split(',').includes(l));
/* what the cart holds on every page: the whole first release and one track of the second */
const CART = [{ id: 'pl-under-the-orchard', track: null, tier: 'mp3', cents: 800, name: 'Under the Orchard', rel: 'Under the Orchard' },
  { id: 'pl-damp-light', track: 'demo0006', tier: 'mp3', cents: 150, name: 'Damp Light', rel: 'Damp Light' }];
let ORDER = '';   // a paid order of the made-up artist, for its download page
/* orders whose payment was not completed: each page has one way on, the button named here */
const UNPAID = { cart: ['Back to your cart'], release: ['Back to the release'], tip: ['Back to the music'] };
const PAGES = [['home', '/'], ['cart', '/cart'], ['order', '/order/'], ['release', '/p/under-the-orchard'], ['single', '/p/hyphae'], ['playlist', '/p/night-walks'], ['mix', '/p/cellar-session'],
  ['locked', '/p/spore-prints'], ['private', `/p/greenhouse-demos?k=${SHARE}`], ['signin', '/signin'],
  ...Object.keys(UNPAID).map(k => ['unpaid-' + k, '/order/'])];
const SIZES = [['phone', { width: 390, height: 844 }], ['laptop', { width: 1280, height: 800 }]];
const todayPlayer = {};   // the player's height in the admin under Today, per engine and size (intoAdmin)
/* the designs are also looked at on the smallest phone, a phone held sideways and a tablet (home and a release) */
const MORE = [['small', { width: 320, height: 568 }], ['sideways', { width: 844, height: 390 }], ['tablet', { width: 960, height: 720 }]];

const pp = await startPaypal((+process.env.TEST_PORT || 8797) + 3), site = await startSite(dir, { vars: pp.vars });
try {
  await seedDemo(site, dir);
  /* the same page on every visit: the release at the top is chosen, not drawn, and /why's moving picture is away */
  await site.api('POST', '/api/admin/settings', { home_pick: 'pl-under-the-orchard', why: 'off' });
  /* a cart paid through the stand-in for PayPal (paypal.mjs): a whole release and one track */
  { const r = await (await fetch(site.front + '/api/shop/cart', { method: 'POST', headers: { 'X-Site': '1', 'content-type': 'application/json' },
      body: JSON.stringify({ items: CART.map(({ id, track, tier }) => ({ id, track: track || undefined, tier })), waiver: true, seen: 950, cents: 950 }) })).json();
    const o = Object.values(pp.orders).at(-1); if (!r.order || !o) throw new Error('no test order: ' + JSON.stringify(r));
    await fetch(`${o.back}&token=${o.id}&PayerID=x`, { redirect: 'manual' }); ORDER = r.order; }
  /* three payments begun at the stand-in for PayPal and never completed: a cart, a release and a tip */
  for (const [k, path, b] of [['cart', 'cart', { items: CART.map(({ id, track, tier }) => ({ id, track: track || undefined, tier })), seen: 950, cents: 950 }],
      ['release', 'order', { slug: 'under-the-orchard', tier: 'mp3', cents: 800 }], ['tip', 'tip', { cents: 300 }]]) {
    const r = await (await fetch(site.front + '/api/shop/' + path, { method: 'POST', headers: { 'X-Site': '1', 'content-type': 'application/json' }, body: JSON.stringify({ waiver: true, ...b }) })).json();
    if (!r.order) throw new Error(`no unpaid ${k} order: ` + JSON.stringify(r)); UNPAID[k].push(r.order); }
  if (process.env.SERVE) {
    console.log(`\n  The site runs at ${site.front}  (admin password ${site.secrets.ADMIN_PASSWORD}). Ctrl-C ends it.`, ORDER, JSON.stringify(UNPAID));
    await new Promise(() => {});
  }
  for (const engine of (process.env.ENGINES || 'webkit,chromium').split(',')) {
    const browser = await pw[engine].launch();
    for (const look of LOOKS) {
      if (look !== 'today') check(!(await site.api('POST', '/api/admin/settings', { look_design: look })).error, `${look}: chosen`);
      else await site.api('POST', '/api/admin/settings', { look_design: '' }).catch(() => {});
      for (const [sz, vp] of [...SIZES, ...(look === 'today' ? [] : MORE)]) for (const theme of ['light', 'dark']) {
        if (MORE.some(m => m[0] === sz) && theme === 'dark') continue;
        const at = `${engine} ${look} ${sz} ${theme}`;
        const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 1, hasTouch: sz === 'phone', reducedMotion: 'reduce' });
        /* the page's clock stands at 3 p.m. today: the private page greets by the hour of the day ("Good afternoon") */
        const three = new Date(); three.setHours(15, 0, 0, 0); await ctx.clock.setFixedTime(three);
        await ctx.addInitScript(([t, cart]) => { try { localStorage.setItem('site.theme', JSON.stringify(t)); localStorage.setItem('site.cart', JSON.stringify(cart)); } catch {} },
          [theme, CART.map(x => ({ ...x, at: three.getTime() }))]);   // every page has the same two things in the cart
        const page = await ctx.newPage(), errs = [], outside = [];
        page.on('pageerror', e => errs.push(String(e)));
        page.on('request', r => { if (!r.url().startsWith(site.front) && !r.url().startsWith('data:') && !r.url().startsWith('blob:')) outside.push(r.url()); });
        for (const [name, p] of PAGES) {
          const unpaid = UNPAID[name.replace(/^unpaid-/, '')] && name.startsWith('unpaid-') && UNPAID[name.slice(7)];
          const path = name === 'order' ? p + ORDER : unpaid ? p + unpaid[1] : p;
          if (MORE.some(m => m[0] === sz) && !(['home', 'release'].includes(name) || (sz === 'small' && unpaid))) continue;
          /* what today's page shows, to compare: every text it has must still be there, and seen, in a design */
          let was = null;
          if (look !== 'today') { await page.goto(site.front + path + (path.includes('?') ? '&' : '?') + 'look=today'); await page.waitForLoadState('networkidle'); await page.waitForTimeout(300); was = await page.evaluate(texts); }
          await page.goto(site.front + path); await page.waitForLoadState('networkidle'); await page.waitForTimeout(500);
          if (look !== 'today') await design(page, `${at} ${name}`, look, name, was, sz);
          /* today's look keeps the cart's own button (42 px), so the 44 px is asked of the designs */
          if (unpaid) check(await page.evaluate(([t, min]) => [...document.querySelectorAll('#app .order a.btn')].some(a => a.textContent.trim() === t && a.scrollWidth <= a.clientWidth + 1 && a.offsetHeight >= min), [unpaid[0], look === 'today' ? 0 : 44]),
            `${at} ${name}: “${unpaid[0]}” is there and whole${look === 'today' ? '' : ', at least 44 px tall'}`);
          const file = `${engine}-${look}-${sz}-${theme}-${name}.png`;
          /* every picture loaded and decoded, so the picture is never caught while a cover is still coming in */
          await page.evaluate(() => Promise.all([...document.images].map(i => (i.loading = 'eager', i.complete ? i.decode().catch(() => 0) : new Promise(r => { i.onload = i.onerror = r; }).then(() => i.decode().catch(() => 0))))));
          await page.waitForTimeout(150);
          const pic = await page.screenshot({ fullPage: true });   // one picture: the one kept is the one compared
          if (shots) writeFileSync(join(shots, file), pic);
          if (look === 'today' && before) {
            const old = join(before, file);
            if (!existsSync(old)) check(false, `${at} ${name}: a picture from before`, old);
            else {
              /* blurred pictures (a locked release's cover, filter: blur) are left out: WebKit draws a blur a little differently from
                 run to run. Proof: two runs of the unchanged old version, on 15 and 16 Dec 2026, differed in exactly that cover's box
                 and nowhere else. Every other pixel must be the same, and the pixels left out are counted in the result */
              const blur = await page.evaluate(() => [...document.querySelectorAll('#app *')].filter(e => getComputedStyle(e).filter.includes('blur'))
                .map(e => e.getBoundingClientRect()).filter(r => r.width && r.height).map(r => [r.left + scrollX, r.top + scrollY, r.right + scrollX, r.bottom + scrollY].map(Math.round)));
              const d = same(pic, readFileSync(old), join(shots || tmpdir(), 'diff-' + file), blur);
              check(d === true || /^0 pixels/.test(d), `${at} ${name}: today's look is the same as before, pixel for pixel`, d === true ? '' : d); }
          }
        }
        await intoAdmin(page, at, engine + ' ' + sz);
        check(!errs.length, `${at}: no errors`, errs.join(' | '));
        check(!outside.length, `${at}: nothing asked from another website`, outside.join(' '));
        await ctx.close();
      }
    }
    await admin(browser, engine);
    await browser.close();
  }
} finally { if (!process.env.SERVE) { await site.stop(); rmSync(dir, { recursive: true, force: true }); } }
console.log(`\n${n - bad} of ${n} checks passed`);
process.exit(bad ? 1 : 0);

/* signed in, a song in the player, the admin opened from the page by its link (as the owner does): the player stays on
   screen, and in every design the admin is the admin. Once, with Signal live, the dial it puts in the player was drawn
   there without its stylesheet, as a disc as wide as the screen, and the player covered the whole admin (29 Dec 2026).
   The admin's own layout is there and in front, nothing of a design shows in it, and the player is no taller than in
   Today (measured in the same run; a run without Today allows 160 px, Today's phone player is 143) */
async function intoAdmin(page, at, where) {
  await page.context().addCookies([{ name: 'site_s', value: site.session, url: site.front, httpOnly: true, sameSite: 'Lax' }]);   // the last thing on this page: signed in from here
  await page.goto(site.front + '/'); await page.waitForSelector('.feat .tracks .row .tt');
  await page.locator('.feat .tracks .row .tt').first().click();
  await page.waitForFunction(() => { const p = document.querySelector('#player'); return p && !p.hidden && p.offsetHeight; }, null, { timeout: 10000 });
  await page.evaluate(() => document.querySelector('body > audio')?.pause());
  await page.locator('a[href="/admin"]').first().click(); await page.waitForSelector('.adm-nav'); await page.waitForTimeout(600);
  const o = await page.evaluate(() => {
    const app = document.getElementById('app'), top = document.getElementById('top'), pl = document.getElementById('player');
    const nav = document.querySelector('.adm-nav')?.getBoundingClientRect();
    /* what is in front at the middle of the screen, at the middle of the sidebar and of the overview */
    const pts = [[innerWidth / 2, innerHeight / 3], nav && [nav.left + nav.width / 2, Math.min(nav.bottom, innerHeight) / 2 + 60], [innerWidth * .75, innerHeight / 3]].filter(Boolean);
    const front = pts.map(([x, y]) => document.elementFromPoint(x, y)).filter(e => !e || !(app.contains(e) || top.contains(e))).map(e => e ? (e.closest('[data-look-own]')?.dataset.lookOwn || e.closest('[id]')?.id || e.tagName) : 'nothing');
    const own = [...document.querySelectorAll('[data-look-own]')].filter(e => { const r = e.getBoundingClientRect(); return r.width * r.height > 0; }).map(e => e.dataset.lookOwn || e.className);
    return { lk: document.documentElement.classList.contains('lk-on'), nav: !!nav && nav.width > 100, front, own, player: pl && !pl.hidden ? Math.round(pl.getBoundingClientRect().height) : -1 };
  });
  if (/ today /.test(at + ' ')) todayPlayer[where] = o.player;
  const most = todayPlayer[where] ?? 160;
  check(!o.lk && o.nav && !o.front.length && !o.own.length && o.player > 0 && o.player <= most + 2,
    `${at}: opened from the page with a song in the player, the admin is in front and has nothing of the design`, JSON.stringify({ ...o, most }));
}

/* Admin → Look: the designs in the editor's row, tried in its one preview, made live with the rest; Blueprint's machine and
   paper; going back to the design before; the retired Flyer's note */
async function admin(browser, engine) {
  await site.api('POST', '/api/admin/settings', { look_design: '', look_design_was: '', look_key: '' });
  for (const [sz, vp] of SIZES) {
    const at = `${engine} admin ${sz}`, ctx = await browser.newContext({ viewport: vp, hasTouch: sz === 'phone' });
    await ctx.addCookies([{ name: 'site_s', value: site.session, url: site.front, httpOnly: true, sameSite: 'Lax' }]);
    const page = await ctx.newPage(), errs = []; page.on('pageerror', e => errs.push(String(e)));
    const ready = async () => { await page.waitForFunction(() => { const d = document.querySelector('.le-frame')?.contentDocument; return d?.readyState === 'complete' && d.querySelector('#app *'); }, null, { timeout: 20000 }); await page.waitForTimeout(500); };
    const pv = () => page.evaluate(() => { const d = document.querySelector('.le-frame').contentDocument; return { src: d.location.search, look: d.documentElement.dataset.look || 'today', key: d.documentElement.dataset.lookKey }; });
    const live = async () => { await page.locator('#le-live').click(); await page.waitForTimeout(800); return (await site.api('GET', '/api/site')).settings; };
    await page.goto(site.front + '/admin/look'); await page.waitForSelector('.le-pan'); await ready();
    const cards = await page.locator('[data-design]').evaluateAll(cs => cs.map(c => [c.dataset.design, c.getAttribute('aria-pressed'), !!c.querySelector('svg')]));
    check(cards.map(c => c[0]).join() === 'today,field,signal,tape,blueprint,abyss' && cards[0][1] === 'true' && cards.every(c => c[2]) && (await pv()).look === 'today', `${at}: six designs, each a drawing, Today on, Flyer retired; the preview is the artist's own page`, JSON.stringify(cards));
    if (shots) await page.screenshot({ path: join(shots, `${engine}-admin-${sz}-look.png`) });
    const st0 = (await site.api('GET', '/api/site')).settings;
    await page.locator('[data-design="field"]').click(); await ready();
    check((await site.api('GET', '/api/site')).settings.look_design === '' && (await pv()).look === 'field', `${at}: trying a design shows it in the preview and saves nothing`);
    const k0 = (await pv()).key; await page.locator('[data-key]').click();
    /* the frame loads the new picture in place: wait until it shows the key its address asks for */
    await page.waitForFunction(k0 => { const d = document.querySelector('.le-frame').contentDocument, m = /lkey=(\d+)/.exec(d?.location.search || '');
      return d?.readyState === 'complete' && m && d.documentElement.dataset.lookKey === m[1] && m[1] !== k0; }, k0, { timeout: 20000 }); await ready();
    const k = (await pv()).src.match(/lkey=(\d+)/)[1];
    const kv = await pv(), ks = (await site.api('GET', '/api/site')).settings.look_key;
    check(kv.key === k && ks === st0.look_key, `${at}: Another one draws another picture, in the preview only`, JSON.stringify([kv, k, ks, st0.look_key]));
    if (shots) await page.screenshot({ path: join(shots, `${engine}-admin-${sz}-try.png`) });
    let st = await live();
    check(st.look_design === 'field' && st.look_key === k && st.look_design_was === '', `${at}: Make it live saves the design and the picture`, JSON.stringify([st.look_design, st.look_key, k]));
    const html = await (await fetch(site.front + '/')).text();
    check(html.includes('data-look="field"') && html.includes(`data-look-key="${k}"`), `${at}: the page now has it`);
    await page.locator('[data-sec=design] .le-row .btn', { hasText: 'Back to Today' }).click(); await ready(); st = await live();
    check(st.look_design === '' && st.look_design_was === 'field' && await page.locator('[data-design][aria-pressed=true]').getAttribute('data-design') === 'today', `${at}: Back to Today is one click and Make it live`, JSON.stringify([st.look_design, st.look_design_was]));
    check(!(await (await fetch(site.front + '/')).text()).includes('data-look'), `${at}: and the page is as it always was`);
    /* Blueprint: the machine and the paper are tried in the preview and made live with it */
    await page.locator('[data-design="blueprint"]').click(); await ready();
    await page.locator('.le-sub [name="look_machine"]').click(); await page.locator('.dd-l [role="option"]', { hasText: 'Fork array' }).click(); await ready();
    await page.locator('.le-sub .seg button', { hasText: 'Drafting film' }).click(); await ready();
    const src = (await pv()).src;
    check(/lmach=fork&lpaper=film/.test(src), `${at}: Blueprint's machine and paper show in the preview`, src);
    if (shots) await page.screenshot({ path: join(shots, `${engine}-admin-${sz}-try-blueprint.png`) });
    st = await live();
    const bpHtml = await (await fetch(site.front + '/')).text();
    check(st.look_design === 'blueprint' && st.look_machine === 'fork' && st.look_paper === 'film' && bpHtml.includes('--bp-machine:fork') && bpHtml.includes('#f2f1ea'), `${at}: made live, the page has the film and the fork array`, JSON.stringify([st.look_design, st.look_machine, st.look_paper]));
    /* Abyss: the creature, the water and the glow are tried in the preview and made live with it */
    await page.locator('[data-design="abyss"]').click(); await ready();
    await page.locator('.le-sub [name="look_species"]').click(); await page.locator('.dd-l [role="option"]', { hasText: 'Anglerfish' }).click(); await ready();
    await page.locator('.le-sub .seg button', { hasText: 'Pale water' }).click(); await ready();
    await page.locator('.le-sub .seg button', { hasText: 'Coral' }).click(); await ready();
    const asrc = (await pv()).src;
    check(/lspec=angler&lwater=pale&lglow=coral/.test(asrc) && (await site.api('GET', '/api/site')).settings.look_design === 'blueprint', `${at}: Abyss's creature, water and glow show in the preview and save nothing`, asrc);
    if (shots) await page.screenshot({ path: join(shots, `${engine}-admin-${sz}-try-abyss.png`) });
    st = await live();
    const abHtml = await (await fetch(site.front + '/')).text();
    check(st.look_design === 'abyss' && st.look_species === 'angler' && st.look_water === 'pale' && st.look_glow === 'coral' && abHtml.includes('--ab-species:angler') && abHtml.includes('#fff0e5'),
      `${at}: made live, the page has the anglerfish in pale water with the coral glow`, JSON.stringify([st.look_design, st.look_species, st.look_water, st.look_glow]));
    /* with Abyss live, the admin keeps its own look: no water in its flow (once it sat above the header and pushed the admin down),
       at the width it was seen at and on a phone; the page's own water stays fixed behind the page */
    await page.setViewportSize({ width: sz === 'phone' ? 390 : 1290, height: vp.height });
    await page.goto(site.front + '/admin'); await page.waitForSelector('#app *'); await page.waitForTimeout(600);
    const sea = async () => page.evaluate(() => { const s = document.querySelector('[data-look-own="ab-sea"]');
      return { sea: s ? getComputedStyle(s).position : 'none', top: Math.round(document.querySelector('#top').getBoundingClientRect().top + scrollY) }; });
    const inAdmin = await sea();
    await page.goto(site.front + '/'); await page.waitForSelector('[data-look-own="ab-sea"]', { state: 'attached', timeout: 10000 }).catch(() => {});
    const onPage = await sea(); await page.waitForLoadState('networkidle').catch(() => {});   // leaving mid-fetch, WebKit reports the cut fetches as errors
    check(inAdmin.sea === 'none' && inAdmin.top === 0 && onPage.sea === 'fixed' && onPage.top === 0, `${at}: with Abyss live the admin has no water in its flow, and the page's water stays behind the page`, JSON.stringify([inAdmin, onPage]));
    await page.setViewportSize(vp); await page.goto(site.front + '/admin/look'); await page.waitForSelector('.le-pan');
    await site.api('POST', '/api/admin/settings', { look_species: '', look_water: '', look_glow: '' });
    /* a site on Flyer keeps it: Flyer stays in its row, and the page says once that Blueprint takes its place */
    await site.api('POST', '/api/admin/settings', { look_design: 'flyer', look_design_was: '', look_machine: '', look_paper: '', look_flyer_note: '' });
    await page.reload(); await page.waitForSelector('.le-pan'); await ready();
    const fl = await page.locator('[data-design]').evaluateAll(cs => cs.map(c => c.dataset.design).join());
    check(fl === 'today,field,signal,flyer,tape,blueprint,abyss' && await page.locator('[data-sec=design] .le-warn').isVisible(), `${at}: a Flyer page keeps Flyer in its row and is told it is retired`, fl);
    if (shots) await page.screenshot({ path: join(shots, `${engine}-admin-${sz}-flyer-note.png`) });
    /* Keep Flyer saves the answer and nothing else, and the note stays answered on every device */
    const before = (await site.api('GET', '/api/site')).settings;
    await page.locator('[data-sec=design] .le-warn .btn', { hasText: 'Keep Flyer' }).click(); await page.waitForTimeout(600);
    const after = (await site.api('GET', '/api/site')).settings, changed = Object.keys({ ...before, ...after }).filter(k => JSON.stringify(before[k]) !== JSON.stringify(after[k]));
    check(changed.join() === 'look_flyer_note' && after.look_flyer_note === 'flyer' && after.look_design === 'flyer' && !await page.locator('[data-sec=design] .le-warn').count() && /Everything here is live/.test(await page.locator('.le-n').innerText()),
      `${at}: Keep Flyer leaves everything as it is`, changed.join());
    const ctx2 = await browser.newContext({ viewport: vp }); await ctx2.addCookies([{ name: 'site_s', value: site.session, url: site.front, httpOnly: true, sameSite: 'Lax' }]);
    const other = await ctx2.newPage(); await other.goto(site.front + '/admin/look'); await other.waitForSelector('.le-pan'); await other.waitForTimeout(800);
    check(!await other.locator('[data-sec=design] .le-warn').count() && await other.locator('[data-design="flyer"]').count() === 1, `${at}: answered, the note never shows again, also on another device`);
    await ctx2.close();
    await site.api('POST', '/api/admin/settings', { look_design: '', look_design_was: '', look_flyer_note: '' });
    check(!errs.length, `${at}: no errors`, errs.join(' | '));
    await ctx.close();
  }
}

/* the texts a page shows, each once: what is in the header, the page and the footer and has a size on the screen */
function texts() {
  const seen = new Set();
  for (const root of document.querySelectorAll('#top, #app, #foot')) {
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n; (n = w.nextNode());) { const t = n.textContent.replace(/\s+/g, ' ').trim(), el = n.parentElement;
      if (t.length < 2 || !el || el.closest('[data-look-own], script, style, .fx, details:not([open]) > :not(summary), .closed .sec-b')) continue;
      const r = el.getBoundingClientRect(), cs = getComputedStyle(el); if (r.width && r.height && cs.visibility !== 'hidden') seen.add(t); }
  }
  return [...seen];
}
/* the checks for a design on one page */
async function design(page, at, look, name, was, sz) {
  const g = await page.evaluate(([look, was]) => {
    const vis = el => { const r = el.getBoundingClientRect(), cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && +cs.opacity > .05; };
    const num = c => { if (c.startsWith('color(srgb')) { const v = c.slice(11).split(/[\s/)]+/).filter(Boolean).map(Number); return [v[0] * 255, v[1] * 255, v[2] * 255, v[3] ?? 1]; }
      const v = (c.match(/[\d.]+/g) || []).map(Number); return [v[0], v[1], v[2], v[3] ?? 1]; };
    const lum = c => { const [r, g, b] = c.slice(0, 3).map(v => v / 255).map(v => v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); return .2126 * r + .7152 * g + .0722 * b; };
    const over = (a, b) => [0, 1, 2].map(i => a[i] * a[3] + b[i] * (1 - a[3])).concat(1);
    const back = el => { let c = [255, 255, 255, 0], layers = [];
      for (let e = el; e; e = e.parentElement) { const cs = getComputedStyle(e); if (cs.backgroundImage !== 'none' && !e.matches('html, body')) return null; const b = num(cs.backgroundColor); if (b[3] > 0) { layers.push(b); if (b[3] >= 1) break; } }
      layers.push(num(getComputedStyle(document.documentElement).backgroundColor)); c = layers.pop(); while (layers.length) c = over(layers.pop(), c); return c; };
    const low = [];
    for (const el of document.querySelectorAll('#top *, #app *, #foot *, #player *, #modal *')) {
      if (![...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim().length > 1) || !vis(el) || el.closest('[disabled], [aria-disabled="true"], .off, .fog-list, .locked .tracks, .fx, img')) continue;
      const cs = getComputedStyle(el), b = back(el); if (!b) continue;
      const c = over(num(cs.color), b), r = (Math.max(lum(c), lum(b)) + .05) / (Math.min(lum(c), lum(b)) + .05), big = parseFloat(cs.fontSize) >= 24 || (parseFloat(cs.fontSize) >= 18.6 && +cs.fontWeight >= 600);
      if (r < (big ? 3 : 4.5)) low.push(`${el.tagName.toLowerCase()}.${el.className} "${el.textContent.trim().slice(0, 24)}" ${r.toFixed(2)}`);
    }
    const small = [...document.querySelectorAll('#top a, #top button, #app a, #app button, #app input, #app [role=slider], #player button, #player [role=slider], #foot a, #modal a, #modal button, #modal input:not([type=radio])')]
      .filter(el => vis(el) && !el.closest('p, .msg, small, .meta, .credit, label.inline, .notes') && el.type !== 'checkbox' && el.type !== 'hidden' && !el.closest('[inert]'))
      .map(el => [el, el.getBoundingClientRect()]).filter(([, r]) => r.width < 43.5 || r.height < 43.5).map(([el, r]) => `${el.tagName.toLowerCase()}.${el.className} "${(el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 18)}" ${Math.round(r.width)}x${Math.round(r.height)}`);
    const now = new Set(), missing = [];
    const w = []; for (const root of document.querySelectorAll('#top, #app, #foot')) { const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); for (let n; (n = tw.nextNode());) { const el = n.parentElement, t = n.textContent.replace(/\s+/g, ' ').trim();
      if (el && t && vis(el)) now.add(t); } }
    /* a list folded under "Show more" fills whole rows, so a design with more columns may fold one more card: it is there, one tap away */
    const folded = new Set(); for (const sec of document.querySelectorAll('section:not(.all):has(.more-all)')) { const tw = document.createTreeWalker(sec, NodeFilter.SHOW_TEXT);
      for (let n; (n = tw.nextNode());) folded.add(n.textContent.replace(/\s+/g, ' ').trim()); }
    for (const t of was || []) if (!now.has(t) && !folded.has(t)) missing.push(t);
    return { look: document.documentElement.dataset.look, css: [...document.styleSheets].some(x => (x.href || '').endsWith(`/looks/${look}.css`)), wide: document.documentElement.scrollWidth - innerWidth,
      low: [...new Set(low)].slice(0, 8), small: [...new Set(small)].slice(0, 8), missing: missing.slice(0, 8) };
  }, [look, was]);
  check(g.look === look && g.css, `${at}: the page has the design ${look} and its stylesheet`, JSON.stringify(g));
  check(g.wide <= 1, `${at}: nothing reaches out sideways`, `${g.wide} px`);
  check(!g.missing.length, `${at}: every text of today's page is there, and seen`, g.missing.join(' | '));
  check(!g.low.length, `${at}: every text can be read (4.5 : 1, large text 3 : 1)`, g.low.join(' | '));
  check(!g.small.length, `${at}: every thing to tap is at least 44 px`, g.small.join(' | '));
  if (name === 'home') check(await page.locator('[data-look-own]').count() > 0 || look === 'today', `${at}: the design's own piece is drawn`);
  {   /* every word of the menu is whole in view, beside the cart */
    const cut = await page.evaluate(() => { const nav = document.querySelector('#top .pill'); if (!nav || !nav.offsetWidth) return [];
      const n = nav.getBoundingClientRect(); return [...nav.querySelectorAll('a')].filter(a => { const r = a.getBoundingClientRect(); return r.left < n.left - .5 || r.right > n.right + .5; }).map(a => a.textContent.trim()); });
    check(!cut.length, `${at}: every word of the menu is whole in view`, cut.join(' | ')); }
  if (name === 'home' && sz === 'small') {   /* a very long one-word name keeps clear of the light/dark switch */
    const hit = await page.evaluate(() => { const b = document.querySelector('#top .brand b'), was = b.textContent; b.textContent = 'Sporelanternorchestra'; dispatchEvent(new Event('resize'));
      const r = b.getBoundingClientRect(), hits = [...document.querySelectorAll('#top .theme, #top .find')].some(e => { const q = e.getBoundingClientRect(); return q.width && r.left < q.right && q.left < r.right && r.top < q.bottom && q.top < r.bottom; });
      const wide = document.documentElement.scrollWidth - innerWidth, lines = Math.round(r.height / parseFloat(getComputedStyle(b).lineHeight || 1)); b.textContent = was; dispatchEvent(new Event('resize')); return { hits, wide, lines: r.height }; });
    check(!hit.hits && hit.wide <= 1, `${at}: a very long one-word name keeps clear of the switches`, JSON.stringify(hit)); }
  if (name === 'release' && sz !== 'sideways') {
    await page.locator('.pl-page .side .btn.solid').first().click(); await page.waitForTimeout(1200);
    const a = await page.evaluate(() => { const x = document.querySelector('body > audio'); return { playing: !!x && !x.paused, t: x?.currentTime || 0, d: x?.duration || 0 }; });
    check(a.playing && a.d > 0, `${at}: Play plays`, JSON.stringify(a));
    const bar = await page.evaluate(() => { const r = s => { const e = document.querySelector(s); const b = e && e.getBoundingClientRect(); return b && b.width ? b : null; };
      const t = r('#pl-title'), w = r('#wave'), tm = r('.pl-time'), hit = (a, b) => a && b && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
      return { title: t ? Math.round(t.width) : 0, over: hit(w, tm) || hit(w, t) }; });
    check(bar.title >= 90 && !bar.over, `${at}: the player shows the title, and the seek line covers neither title nor time`, JSON.stringify(bar));
    if (sz === 'phone' || sz === 'small') {   /* the keys keep clear of the song's lines above them (a turned key counts with its corners) */
      const air = await page.evaluate(() => { const m = document.querySelector('.pl-meta').getBoundingClientRect(), k = document.getElementById('pl-play').getBoundingClientRect(); return Math.round((k.top - m.bottom) * 10) / 10; });
      check(air >= 10 || air < -30, `${at}: at least 10 px between the song's lines and the play key under them`, air + ' px'); }
    /* the seek line, or where a design hides it (Signal on a phone), the round dial in its place: halfway is its bottom */
    const wave = page.locator('#wave'), dial = page.locator('#player [role=slider]').first();
    if (await wave.isVisible()) { const box = await wave.boundingBox(); await page.mouse.click(box.x + box.width * .5, box.y + box.height / 2); }
    else if (await dial.isVisible()) { const box = await dial.boundingBox(); await page.mouse.click(box.x + box.width / 2, box.y + box.height * .92); }
    await page.waitForTimeout(400);
    const t = await page.evaluate(() => { const x = document.querySelector('body > audio'); return x.currentTime / x.duration; });
    check(Math.abs(t - .5) < .08, `${at}: a click halfway along the seek line goes halfway into the song`, t.toFixed(2));
    await page.evaluate(() => document.querySelector('body > audio').pause());
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight)); await page.waitForTimeout(300);
    const end = await page.evaluate(() => { const f = [...document.querySelectorAll('#foot a, #foot span')].filter(x => x.getBoundingClientRect().height).pop(), pl = document.getElementById('player');
      return { last: f ? f.getBoundingClientRect().bottom : 0, player: pl && !pl.hidden ? pl.getBoundingClientRect().top : innerHeight }; });
    check(end.last <= end.player + .5, `${at}: the player never covers the last words of the page`, JSON.stringify(end));
    const buy = page.locator('.pl-page .side .btn', { hasText: /^Buy/ }).first();
    if (await buy.count()) { await buy.click(); await page.waitForTimeout(700); check(await page.locator('.dlg.buy').isVisible().catch(() => false), `${at}: Buy opens the Buy window`);
      if (shots) await page.screenshot({ path: join(shots, `${at.replace(/ (release)$/, '').split(' ').join('-')}-buy.png`) });
      if (look !== 'today') await design(page, `${at}, Buy window`, look, 'buy', null, sz);
      await page.keyboard.press('Escape'); }
  }
  if (name === 'home' && look === 'blueprint') {
    /* the instrument sheet: every lettered part is in the legend under the figure, with the construction drawn; a narrow figure keeps the construction, without letters or legend */
    const lg = await page.evaluate(() => { const f = document.querySelector('.bp-fig');
      return { w: f.clientWidth, letters: [...new Set([...f.querySelectorAll('.bp-in text.bp-lt')].map(t => t.textContent))].join(''), legend: [...f.querySelectorAll('.bp-leg li i')].map(i => i.textContent).join(''),
        hidden: f.querySelector('.bp-leg').hidden, cons: f.querySelectorAll('.bp-draw .x').length,
        /* a radius note shown over a drawn part (on a phone they would read as clutter) */
        rOn: f.clientWidth >= 500 ? [] : [...f.querySelectorAll('.bp-gh text.bp-r:not([display])')].filter(t => { const b = t.getBoundingClientRect();
          return [...f.querySelectorAll('.bp-gh :is(path, rect, circle, ellipse):not(.x):not(.c)')].some(e => { const q = e.getBoundingClientRect(); return (q.width || q.height) && q.left < b.right - 1 && q.right > b.left + 1 && q.top < b.bottom - 1 && q.bottom > b.top + 1; }); }).map(t => t.textContent) }; });
    check(!lg.rOn.length, `${at}: no radius note lies on a part of the drawing on a phone`, lg.rOn.join());
    check(lg.w < 500 ? lg.hidden && !lg.letters && lg.cons > 0 : !lg.hidden && lg.letters.length >= 5 && lg.letters === lg.legend && lg.cons > 0, `${at}: the lettered parts and the legend agree, with the construction drawn (a narrow figure: the construction, no letters)`, JSON.stringify(lg));
  }
  /* the drawings: Field's sun, Signal's figure and Tape's reels follow the song; Field and Signal grow from the key */
  if (name === 'home' && sz === 'phone') {
    /* the drawing itself: a canvas where the design has one (Signal's play box beside it holds an SVG icon, not a drawing) */
    const withCanvas = page.locator('[data-look-own]').filter({ has: page.locator('canvas') });
    const own = (await withCanvas.count() ? withCanvas : page.locator('[data-look-own]').filter({ has: page.locator('svg') })).first();
    if (look === 'abyss') await abyss(page, at);
    if (['field', 'signal', 'tape', 'blueprint'].includes(look) && await own.count()) {
      await page.locator('.feat .btn.solid').first().click(); await page.waitForTimeout(1000);
      const at1 = async p => { await page.evaluate(p => { const a = document.querySelector('body > audio'); a.pause(); a.currentTime = a.duration * p; }, p); await page.waitForTimeout(500); await own.scrollIntoViewIfNeeded(); return own.screenshot(); };
      check(Buffer.compare(await at1(.1), await at1(.9)) !== 0, `${at}: the drawing follows the song`);
    }
    if (['field', 'signal', 'blueprint'].includes(look)) {
      const pic = async k => { await page.goto(`${page.url().split('?')[0]}?look=${look}&lkey=${k}`); await page.waitForLoadState('networkidle'); await page.waitForTimeout(600);
        const o = page.locator(look === 'blueprint' ? '[data-look-own="bp-figure"] .bp-draw' : '[data-look-own]').filter({ has: page.locator(look === 'blueprint' ? 'svg' : 'canvas') }).first();
        if (look === 'blueprint' && !await page.locator('[data-look-own="bp-figure"] .bp-draw').count()) return page.screenshot();
        await o.scrollIntoViewIfNeeded(); return o.screenshot(); };
      check(Buffer.compare(await pic(11), await pic(12)) !== 0, `${at}: another key draws another picture`);
      /* Blueprint: keys 6 and 30 deal the same machine type (bellows organ); each is still an individual of it */
      if (look === 'blueprint') {
        const kind = async () => page.locator('.bp-ty').textContent();
        const [a, ka] = [await pic(6), await kind()], [b, kb] = [await pic(30), await kind()];
        check(ka === kb && Buffer.compare(a, b) !== 0, `${at}: two keys of one machine type draw two machines`, `${ka} / ${kb}`);
        /* the parts list is the drawing's balloons, and a track that plays is the one yellow balloon */
        check(await page.locator('.bp-fig .bp-bal').count() === Math.min(5, await page.locator('.feat .tracks .row').count()), `${at}: a balloon for every track of the release (five assemblies past five)`);
        await page.locator('.bp-tab[data-v="plan"]').click(); await page.waitForTimeout(200);
        check(await page.locator('.bp-fig').getAttribute('data-view') === 'plan' && await page.locator('.bp-tab[data-v="plan"]').getAttribute('aria-pressed') === 'true', `${at}: the Plan tab shows the plan`);
        /* the release builds the machine: each station in place (no shift) and inked (its clip open) once its track was heard;
           what was heard stays while the page is open, and nothing of it is stored */
        await page.locator('.bp-tab[data-v="elev"]').click(); await page.waitForTimeout(200);
        const built = () => page.evaluate(() => [...document.querySelectorAll('.bp-st')].map(g => {
          const k = g.querySelector('.bp-in').getAttribute('clip-path').match(/#([^)]+)/)[1];
          return g.dataset.place + (+document.getElementById(k).firstElementChild.getAttribute('width') > 0 ? '+ink' : '');
        }).join());
        const store = () => page.evaluate(() => JSON.stringify([...Object.keys(localStorage), ...Object.keys(sessionStorage)].filter(k => /bp|blue|heard|built|machine/i.test(k))));
        const kept = await store(), rowsN = await page.locator('.feat .tracks .row:not(.off)').count();
        check(rowsN === 5 && await built() === 'apart,apart,apart,apart,apart', `${at}: before anything is heard the machine stands apart, not inked`, await built());
        const hear = async i => { await page.locator('.feat .tracks .row:not(.off)').nth(i).click(); await page.waitForTimeout(900);
          await page.evaluate(() => { const a = document.querySelector('body > audio'); a.pause(); a.currentTime = a.duration * .5; }); await page.waitForTimeout(400); };
        await hear(1);
        check(await built() === 'apart,in+ink,apart,apart,apart', `${at}: the second track builds the second station`, await built());
        await hear(3);
        check(await built() === 'apart,in+ink,apart,in+ink,apart', `${at}: skipping to the fourth track builds the fourth station only, and the second stays`, await built());
        check(await store() === '[]' && kept === '[]', `${at}: nothing of what was heard is stored`, await store());
        await page.reload(); await page.waitForLoadState('networkidle'); await page.waitForTimeout(600);
        check(await built() === 'apart,apart,apart,apart,apart', `${at}: a new visit starts apart again`, await built());
      }
    }
  }
  if (name === 'home' && look === 'abyss' && sz !== 'phone') await abyss(page, at);
  if (name === 'locked' && look === 'abyss') check(await page.evaluate(() => [...document.querySelectorAll('.ab-lab .ab-t')].every(t => !t.textContent)), `${at}: the creature shows a locked song's number, never a title`);
  if (name === 'locked') check(await page.getByRole('button', { name: /superfan/i }).first().isVisible().catch(() => false), `${at}: a locked release says how to open it`);
  if (look === 'abyss') { const w = await page.evaluate(() => { const s = document.querySelector('[data-look-own="ab-sea"]'), t = document.querySelector('#top');
    return { sea: s ? getComputedStyle(s).position : 'none', top: t ? Math.round(t.getBoundingClientRect().top + scrollY) : 0 }; });
    check(w.sea === 'fixed' && w.top === 0, `${at}: the water stays behind the page, out of its flow`, JSON.stringify(w)); }
}

/* Abyss: the creature carries the release's songs (titles on leader lines beside it, numbered pins on a phone), the playing song is marked on it,
   a label plays its song, the creature moves with the song, and another key is another creature */
async function abyss(page, at) {
  const fig = page.locator('[data-look-own="ab-figure"]');
  await fig.waitFor({ state: 'attached' }); await page.waitForSelector('.ab-fig.ab-ready', { timeout: 15000 }).catch(() => {});
  const f = await page.evaluate(() => { const f = document.querySelector('.ab-fig'), c = f.querySelector('canvas');
    return { mode: f.dataset.mode, cap: f.querySelector('.ab-cap')?.textContent, labs: f.querySelectorAll('.ab-lab').length, rows: document.querySelectorAll('.feat .tracks .row:not(.gap)').length,
      hidden: c.getAttribute('aria-hidden'), cw: c.width, wide: document.documentElement.scrollWidth > innerWidth + 1, sea: !!document.querySelector('[data-look-own="ab-sea"] canvas, canvas[data-look-own="ab-sea"]') }; });
  const phone = await page.evaluate(() => innerWidth < 560);
  check(f.cap && f.cw > 0 && f.hidden === 'true' && f.sea && !f.wide, `${at}: Abyss draws a creature in the water, named under it, with nothing wider than the screen`, JSON.stringify(f));
  check(phone ? f.mode === 'pins' && f.labs === 0 : f.mode === 'plate' && f.labs === Math.min(f.rows, 5), `${at}: the songs are on the creature (titles beside it on a laptop, numbered pins on a phone)`, JSON.stringify(f));
  if (!phone) {
    await page.locator('.ab-lab').nth(1).click(); await page.waitForTimeout(900);
    const on = await page.evaluate(() => ({ row: document.querySelector('.feat .tracks .row.on .n')?.textContent.trim(), lab: document.querySelector('.ab-lab.on .ab-n')?.textContent.trim() || document.querySelector('.ab-lab.on')?.textContent.trim().slice(0, 2) }));
    check(/^0?2$/.test(on.row || '') && (on.lab || '').startsWith('02'), `${at}: a title on the creature plays its song, and that title is lit`, JSON.stringify(on));
  } else { await page.locator('.feat .tracks .row .tt').nth(1).dispatchEvent('click'); await page.waitForTimeout(900); }
  /* in view first: off screen the creature is not drawn at all. These pages ask for reduced motion: the creature stays settled while the song goes on, and shows only which song plays */
  const shot = async p => { await fig.scrollIntoViewIfNeeded(); await page.evaluate(p => { const a = document.querySelector('body > audio'); a.pause(); if (p != null) a.currentTime = a.duration * p; }, p); await page.waitForTimeout(700); return fig.screenshot(); };
  const s1 = await shot(), s2 = await shot();
  check(Buffer.compare(s1, s2) === 0, `${at}: with reduced motion the creature is settled`);
  /* the row's own click (the player can cover the row on a phone; what is checked here is the creature, not the tap) */
  const play = async i => { await page.locator('.feat .tracks .row .tt').nth(i).dispatchEvent('click'); await page.waitForTimeout(900); };
  await play(phone ? 3 : 2);
  check(Buffer.compare(s2, await shot()) !== 0, `${at}: with reduced motion it still shows which song plays`);
  /* motion allowed: it moves with the song */
  await page.emulateMedia({ reducedMotion: 'no-preference' }); await page.reload(); await page.waitForSelector('.ab-fig.ab-ready', { timeout: 15000 });
  await play(1);
  check(Buffer.compare(await shot(.15), await shot(.8)) !== 0, `${at}: the creature moves with the song`);
  await page.evaluate(() => document.querySelector('body > audio').pause()); await page.emulateMedia({ reducedMotion: 'reduce' });
  const kind = async k => { await page.goto(`${page.url().split('?')[0]}?look=abyss&lkey=${k}`); await page.waitForSelector('.ab-fig.ab-ready', { timeout: 15000 }); return page.locator('.ab-cap').textContent(); };
  const a = await kind(815), b = await kind(816);
  check(a === 'Medusa' && b === 'Comb jelly', `${at}: the key picks the creature`, `${a} / ${b}`);
  if (phone) return;
  /* every species: each title keeps a clear gap from the drawn body (settled, as these pages ask for reduced motion); walking in
     from the title's edge, the first drawn pixel is at least 12 px away. The title's own leader (its middle row) is left out */
  const tight = [];
  for (const sp of ['medusa', 'comb', 'siphonophore', 'seapen', 'radiolarian', 'angler', 'vampire', 'glass', 'dumbo', 'salp', 'tubeworms']) {
    await page.goto(`${page.url().split('?')[0]}?look=abyss&abs=${sp}`); await page.waitForSelector('.ab-fig.ab-ready', { timeout: 15000 }); await page.waitForTimeout(400);
    const gaps = await page.evaluate(() => {
      const fig = document.querySelector('.ab-fig'), cv = fig.querySelector('canvas'), cr = cv.getBoundingClientRect(), k = cv.width / cr.width;
      const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
      const drawn = (x, y) => { x = Math.round(x * k); y = Math.round(y * k); return x >= 0 && y >= 0 && x < cv.width && y < cv.height && d[(y * cv.width + x) * 4 + 3] > 48; };
      return [...fig.querySelectorAll('.ab-lab')].map(l => {
        const side = l.dataset.side === 'r' ? 1 : -1, n = l.querySelector('.ab-n').getBoundingClientRect(), t = l.querySelector('.ab-t').getBoundingClientRect(), lr = l.getBoundingClientRect();
        const top = Math.min(n.top, t.height ? t.top : n.top) - cr.top, bottom = Math.max(n.bottom, t.bottom) - cr.top, edge = (side > 0 ? n.left : Math.max(n.right, t.right)) - cr.left, mid = lr.top + lr.height / 2 - cr.top;
        for (let dx = 0; dx < 12; dx++) for (let y = top - 4; y <= bottom + 4; y++) if (Math.abs(y - mid) >= 3 && drawn(edge - side * dx, y)) return dx;
        return 12;
      });
    });
    gaps.forEach((g, i) => { if (g < 12) tight.push(`${sp} ${i + 1}: ${g} px`); });
  }
  check(!tight.length, `${at}: every species keeps a clear gap between its body and the titles beside it`, tight.join(', '));
  /* a long title and long song names on a wide window (made up): the title takes at most two lines, as do the names beside the creature */
  const rel = await site.api('GET', '/api/p/under-the-orchard'), was = { title: rel.title, tracks: rel.tracks.map(t => [t.id, t.title]) };
  const vp = page.viewportSize();
  try {
    await site.api('POST', '/api/admin/playlist/pl-under-the-orchard', { title: 'Quiet Engines Of Forgetting Reworked' });
    const long = ['Lanternfish (Harbour Night Choir Remix)', 'Salt Hours (Low Meridian Remix)', 'Brine Window (Pale Coast Version)', 'Undertow Lullaby (Northern Ferry Dub)', 'Kelp (Slow Tide Extended Remix)'];
    for (const [i, [id]] of was.tracks.entries()) await site.api('POST', `/api/admin/track/${id}`, { title: long[i % long.length] });
    await page.setViewportSize({ width: 1670, height: 1000 });
    await page.goto(`${page.url().split('?')[0]}?look=abyss&abs=medusa`); await page.waitForSelector('.ab-fig.ab-ready', { timeout: 15000 }); await page.waitForTimeout(600);
    const lines = await page.evaluate(() => {
      /* lines from heights: the title's block over its line height; a name's button less its padding over the names' line height */
      const lh = el => { const cs = getComputedStyle(el); return parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.2; };
      const count = el => Math.round(el.getBoundingClientRect().height / lh(el)), name = b => Math.round((b.getBoundingClientRect().height - 20) / lh(b));
      const h = document.querySelector('.feat h2');
      return { title: h.textContent, lines: count(h), size: parseFloat(getComputedStyle(h).fontSize), labs: [...document.querySelectorAll('.ab-lab')].map(name) };
    });
    check(lines.title.startsWith('Quiet Engines') && lines.lines <= 2 && lines.size >= 30, `${at}: on a wide window a long title takes at most two lines, still large`, JSON.stringify(lines));
    check(lines.labs.length === 5 && lines.labs.every(n => n <= 2), `${at}: on a wide window long song names beside the creature take at most two lines`, JSON.stringify(lines.labs));
    /* titles of four words, 9, 2, 11 and 7 letters (made up), whose last two words together are wider than half the title: two lines at
       most at 1280, 1440 and 1670 (once a summing of the whole title's width let them take three) */
    if (/ laptop dark /.test(at + ' ')) { const three = [];
      for (const t of ['Saltmarsh Of Thornhollow Ashglen', 'Driftwood Of Lanternmoth Kelpies']) {
        await site.api('POST', '/api/admin/playlist/pl-under-the-orchard', { title: t });
        for (const [w, h] of [[1280, 800], [1440, 900], [1670, 1000]]) { await page.setViewportSize({ width: w, height: h });
          await page.goto(`${page.url().split('?')[0]}?look=abyss&abs=medusa`); await page.waitForSelector('.ab-fig.ab-ready', { timeout: 15000 }); await page.waitForTimeout(400);
          const r = await page.evaluate(() => { const h = document.querySelector('.feat h2'), cs = getComputedStyle(h); return { t: h.textContent.trim(), lines: Math.round(h.getBoundingClientRect().height / (parseFloat(cs.lineHeight) || parseFloat(cs.fontSize))), size: parseFloat(cs.fontSize) }; });
          if (r.t !== t || r.lines > 2 || r.size < 30) three.push(`${t} at ${w}: ${r.lines} lines, ${r.size} px`); } }
      check(!three.length, `${at}: four-word titles whose last two words are long take two lines at most at 1280, 1440 and 1670, still large`, three.join(' | ')); }
  } finally {
    await site.api('POST', '/api/admin/playlist/pl-under-the-orchard', { title: was.title });
    for (const [id, title] of was.tracks) await site.api('POST', `/api/admin/track/${id}`, { title });
    await page.setViewportSize(vp);
  }
}

/* the page as it is now against a picture from before: the same size and every pixel the same */
/* two pictures compared pixel by pixel, decoded here and not in a browser (a canvas may round colours); where they differ,
   a copy of the new picture with every differing pixel in red is written to `mark` */
function same(a, b, mark, skip = []) {
  const [x, y] = [png(a), png(b)];
  if (x.w !== y.w || x.h !== y.h) return `size ${x.w}x${x.h}, before ${y.w}x${y.h}`;
  let box = null, k = 0, left = 0; const out = Buffer.from(x.px);
  for (let i = 0; i < x.px.length; i += 4) if (x.px.readUInt32BE(i) !== y.px.readUInt32BE(i)) {
    const px = i / 4 % x.w, py = Math.floor(i / 4 / x.w);
    if (skip.some(([l, t, r, btm]) => px >= l && px < r && py >= t && py < btm)) { left++; continue; }
    k++; out.writeUInt32BE(0xff0000ff, i);
    box = box ? [Math.min(box[0], px), Math.min(box[1], py), Math.max(box[2], px), Math.max(box[3], py)] : [px, py, px, py]; }
  if (!box) return left ? `0 pixels differ (${left} inside blurred pictures left out)` : true;
  writeFileSync(mark, toPng(x.w, x.h, out));
  return `${k} pixels differ, within ${box.join(',')}, marked in ${mark}`;
}
/* PNG as Playwright writes it (8 bit, RGB or RGBA, not interlaced) to RGBA, and back */
function png(buf) {
  let o = 8, w = 0, h = 0, ct = 0; const idat = [];
  while (o < buf.length) { const n = buf.readUInt32BE(o), t = buf.toString('latin1', o + 4, o + 8), d = buf.subarray(o + 8, o + 8 + n);
    if (t === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); ct = d[9]; if (d[8] !== 8 || d[12]) throw new Error('png: 8 bit, not interlaced only'); }
    else if (t === 'IDAT') idat.push(d); o += 12 + n; }
  const bpp = ct === 6 ? 4 : 3, row = w * bpp, raw = inflateSync(Buffer.concat(idat)), px = Buffer.alloc(w * h * 4), cur = Buffer.alloc(row), prev = Buffer.alloc(row);
  for (let r = 0; r < h; r++) { const f = raw[r * (row + 1)], src = raw.subarray(r * (row + 1) + 1, (r + 1) * (row + 1));
    for (let i = 0; i < row; i++) { const l = i >= bpp ? cur[i - bpp] : 0, u = prev[i], ul = i >= bpp ? prev[i - bpp] : 0;
      const pa = Math.abs(u - ul), pb = Math.abs(l - ul), pc = Math.abs(l + u - 2 * ul);
      cur[i] = (src[i] + [0, l, u, (l + u) >> 1, pa <= pb && pa <= pc ? l : pb <= pc ? u : ul][f]) & 255; }
    for (let c = 0; c < w; c++) { const q = (r * w + c) * 4; px[q] = cur[c * bpp]; px[q + 1] = cur[c * bpp + 1]; px[q + 2] = cur[c * bpp + 2]; px[q + 3] = bpp === 4 ? cur[c * bpp + 3] : 255; }
    cur.copy(prev); }
  return { w, h, px };
}
function toPng(w, h, px) {
  const chunk = (t, d) => { const l = Buffer.alloc(4), c = Buffer.alloc(4); l.writeUInt32BE(d.length); c.writeUInt32BE(crc32(Buffer.concat([Buffer.from(t, 'latin1'), d])) >>> 0); return Buffer.concat([l, Buffer.from(t, 'latin1'), d, c]); };
  const hd = Buffer.alloc(13); hd.writeUInt32BE(w, 0); hd.writeUInt32BE(h, 4); hd[8] = 8; hd[9] = 6;
  const raw = Buffer.alloc(h * (w * 4 + 1)); for (let r = 0; r < h; r++) px.copy(raw, r * (w * 4 + 1) + 1, r * w * 4, (r + 1) * w * 4);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', hd), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
