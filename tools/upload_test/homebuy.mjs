/* The optional price buttons in the home page's lists (Admin → Shop, setting shop_home_buy), on a local site with a
   release sold whole, one with single tracks, one not for sale, and two mixes.
   PLAYWRIGHT=<folder of playwright-core> node tools/upload_test/homebuy.mjs   (SHOTS=<folder> also saves pictures) */
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { startSite } from './site.mjs';

const pw = createRequire(import.meta.url)(process.env.PLAYWRIGHT ? resolve(process.env.PLAYWRIGHT) : 'playwright-core');
const dir = mkdtempSync(join(tmpdir(), 'mycel-homebuy-')), shots = process.env.SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
let n = 0, bad = 0;
const check = (ok, what, more = '') => { n++; if (!ok) bad++; console.log(ok ? '  ok  ' : '  FAIL', what, ok ? '' : more); };
/* two made-up sandbox keys: buy buttons only show when the money in use has its keys. PayPal never accepts these, which
   is what the admin's "can't open yet" needs; no live keys, so real money has none. */
const site = await startSite(dir, { vars: { PAYPAL_SANDBOX_CLIENT_ID: 'made-up-id', PAYPAL_SANDBOX_SECRET: 'made-up-secret' } });
const sql = q => { const r = spawnSync('npx', ['wrangler', 'd1', 'execute', 'DB', '--local', '--persist-to', site.state, '-c', 'wrangler.example.jsonc', '--command', q], { cwd: new URL('../..', import.meta.url).pathname, encoding: 'utf8' }); if (r.status) throw new Error(r.stderr || r.stdout); };
try {
  const pl = (id, title, kind, price, date) => `('${id}','${id}','${title}','${kind}','public','off','[]',${price},'${date}',1,1)`;
  const tr = (id, title, sale, price) => `('${id}','${title}','[]',200,1,9,9,${sale},${price},1,1)`;
  sql(`INSERT INTO playlists(id,slug,title,kind,visibility,download,links,price,date,created,updated) VALUES ${[pl('whole', 'Night Garden', 'release', 600, '2026-05'), pl('single', 'Glass Hours', 'release', 'NULL', '2026-04'),
    pl('none', 'Field Notes', 'release', 'NULL', '2026-03'), pl('mixoff', 'Live at the Harbour', 'mix', 'NULL', '2026-02'), pl('mixon', 'Own Live Set', 'mix', 700, '2026-01')].join()};
    INSERT INTO tracks(id,title,links,duration,lossless,flac_size,mp3_size,sale,price,created,updated) VALUES ${[tr('w1', 'One', 'NULL', 'NULL'), tr('w2', 'Two', 'NULL', 'NULL'), tr('s1', 'Three', 'NULL', 250), tr('s2', 'Four', 0, 'NULL'),
    tr('n1', 'Five', 0, 'NULL'), tr('m1', 'Harbour', 'NULL', 'NULL'), tr('m2', 'Set', 'NULL', 'NULL')].join()};
    INSERT INTO playlist_tracks(playlist_id,track_id,pos) VALUES ('whole','w1',1),('whole','w2',2),('single','s1',1),('single','s2',2),('none','n1',1),('mixoff','m1',1),('mixon','m2',1);`);
  const set = b => site.api('POST', '/api/admin/settings', b), pub = async () => (await (await fetch(site.front + '/api/site')).json()).playlists;
  await set({ shop: 'on', shop_track_price: '150' });
  check((await pub()).every(p => !('buy' in p)), 'off (as every site starts): the site’s answer carries no prices');
  check(/either on or off/.test((await set({ shop_home_buy: 'maybe' })).error || ''), 'a wrong value is refused');
  await set({ shop_home_buy: 'on' });
  const by = Object.fromEntries((await pub()).map(p => [p.id, p.buy]));
  check(by.whole?.whole === 600 && by.single?.from === 250 && !by.none && !by.mixoff && by.mixon?.whole === 700, 'on: a release sold whole, the cheapest track of one sold singly, nothing for one not for sale, a mix only with its own price', JSON.stringify(by));
  { const seen = async () => { const d = await (await fetch(site.front + '/api/site')).json(), r = await (await fetch(site.front + '/api/p/whole')).json(); return [d.playlists.some(p => 'buy' in p), !!r.shop, d.settings.shop]; };
    await set({ shop_env: 'live' });
    check((await seen()).join() === 'false,false,off', 'open, but the money in use has no keys: no prices, no buy buttons, and visitors are told the shop is off', (await seen()).join());
    await set({ shop_env: 'sandbox' });
    check((await seen()).join() === 'true,true,on', 'with its keys, they are back', (await seen()).join()); }
  await set({ shop: 'off' });
  check((await pub()).every(p => !('buy' in p)), 'on, but the shop is closed: no prices');
  await set({ shop: 'on' });

  for (const engine of ['webkit', 'chromium']) {
    const browser = await pw[engine].launch();
    for (const [sz, vp, theme] of [['laptop', { width: 1280, height: 800 }, 'dark'], ['phone', { width: 390, height: 844 }, 'light']]) {
      const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 2, hasTouch: sz === 'phone' });
      await ctx.addInitScript(t => { try { localStorage.setItem('site.theme', JSON.stringify(t)); } catch {} }, theme);
      const page = await ctx.newPage(), errs = [];
      page.on('pageerror', e => errs.push(String(e)));
      await page.goto(site.front + '/'); await page.waitForTimeout(1200);
      const pills = await page.locator('#releases .card-buy').allInnerTexts();
      check(pills.length === 2 && /^Buy · 6[.,]00/.test(pills[0]) && /^Tracks from 2[.,]50/.test(pills[1]), `${engine} ${sz}: two price buttons under the releases, none under the one not for sale`, pills.join(' | '));
      const box = await page.evaluate(() => [...document.querySelectorAll('#releases .grid > *')].map(c => { const a = (c.matches('.card') ? c : c.querySelector('.card')).getBoundingClientRect(), b = c.querySelector('.card-buy')?.getBoundingClientRect(); return { top: Math.round(a.top), left: Math.round(a.left), bl: b && Math.round(b.left), under: b ? b.top >= a.bottom : true, h: b && Math.round(b.height) }; }));
      check(box.every(b => b.under && (b.bl == null || b.bl === b.left)) && new Set(box.filter(b => b.top === box[0].top).map(b => b.top)).size === 1, `${engine} ${sz}: each button sits under its card, on the card’s left edge`, JSON.stringify(box));
      const mix = await page.locator('#mixes .row .buy-t').count(), mixSeen = await page.locator('#mixes .row .buy-t').first().isVisible().catch(() => false);
      check(mix === 1 && mixSeen === (sz === 'laptop'), `${engine} ${sz}: only the priced mix has one${sz === 'phone' ? ', and a phone hides it in this list' : ''}`, `${mix} ${mixSeen}`);
      if (shots) await page.locator('#releases').screenshot({ path: join(shots, `${engine}-${sz}-home.png`) });
      await page.locator('#releases .card-buy').first().evaluate(b => b.click());   // a click from the page: Playwright's own is caught by <html> in WebKit here await page.waitForTimeout(900);
      check(/Night Garden/.test(await page.locator('.dlg.buy').innerText().catch(() => '')) && new URL(page.url()).pathname === '/', `${engine} ${sz}: the button opens the Buy window and stays on the home page`);
      await page.keyboard.press('Escape');
      /* Admin → Shop, the line over the price list: it must say that a release sold whole sells its tracks too (a pilot read the old line as "no single tracks are sold") */
      await ctx.addCookies([{ name: 'site_s', value: site.session, url: site.front, httpOnly: true, sameSite: 'Lax' }]);
      await set({ shop: 'admin' });
      await page.goto(site.front + '/admin/shop'); await page.waitForSelector('.sell-path');
      const step = async i => { await page.locator(`.sell-stop[data-step="${i}"]`).evaluate(b => b.click()); await page.waitForTimeout(500); };
      await step(3);
      { /* PayPal does not accept the made-up keys (or cannot be reached): the shop says so and will not open for everyone */
        const on = () => page.locator('.sell-card.on').getAttribute('data-shop-set');   // Open is three cards; the chosen one is marked
        check(await page.locator('[data-shop="nokeys"]').isVisible(), `${engine} ${sz}: while PayPal is not connected, the Open step says that nobody can pay yet`);
        await page.locator('.sell-card[data-shop-set="on"]').evaluate(b => b.click()); await page.waitForSelector('#modal h2');
        const dlg = await page.locator('#modal').innerText();
        check(/can’t open for everyone yet/.test(dlg) && /under PayPal, on this page/.test(dlg), `${engine} ${sz}: opening for everyone is refused, with the way to the PayPal step`, dlg.slice(0, 160));
        await page.keyboard.press('Escape'); await page.waitForTimeout(400);
        const now = (await (await fetch(site.front + '/api/site')).json()).settings.shop;
        check(now !== 'on' && await on() === 'admin', `${engine} ${sz}: and the shop stays as it was`, now + ' ' + await on());
        /* the same window's button leads to the PayPal step, on the same page */
        await page.locator('.sell-card[data-shop-set="on"]').evaluate(b => b.click()); await page.waitForSelector('#modal h2');
        await page.locator('#modal button', { hasText: 'Show the PayPal step' }).click(); await page.waitForTimeout(600);
        check(await page.locator('.sell-stop.sel').getAttribute('data-step') === '2' && /Connect PayPal/.test(await page.locator('.sec-top h2').first().innerText()) && new URL(page.url()).pathname === '/admin/shop', `${engine} ${sz}: its button opens the PayPal step on the same page`); }
      await set({ shop: 'on' });
      await step(0); await page.waitForSelector('.shop-list .rel');
      { /* the path: four steps, each with a drawn moon; with prices set and nothing else, Prices is done and Try it is next */
        const stops = await page.locator('.sell-stop').evaluateAll(bs => bs.map(b => ({ t: b.querySelector('b').innerText, s: b.querySelector('small').innerText.trim().toLowerCase(), svg: !!b.querySelector(':scope > .adm-ic svg') })));
        check(stops.map(x => x.t).join() === 'Prices,Try it,PayPal,Open' && stops.every(x => x.svg) && stops[0].s === 'done' && stops[1].s === (globalThis.tried ? 'done' : 'next') && stops[2].s === (globalThis.tried ? 'next' : 'later'), `${engine} ${sz}: the path shows four steps, Prices done and ${globalThis.tried ? 'PayPal' : 'Try it'} next`, JSON.stringify(stops));
        const kd = (await page.locator('[data-keep="default"]').innerText()).replace(/\u00a0/g, ' ');
        check(/Of 1,50 € you keep about 1,07 €/.test(kd) && /which is 29 % of this price/.test(kd) && /heavy on a price this small/.test(kd), `${engine} ${sz}: under the default price, what is left of it, and a warning when the fee takes a quarter or more`, kd.slice(0, 200));
        check(await page.locator('.sell-fold button').count() === 3 && await page.locator('[data-sell="next"]').innerText() === (globalThis.tried ? 'Next: PayPal' : 'Next: Try it'), `${engine} ${sz}: the other three steps are one line each, and the done step offers the next one`);
        if (shots) await page.screenshot({ path: join(shots, `${engine}-${sz}-sell-prices.png`), fullPage: true });
        for (const [i, n] of [[1, 'try'], [2, 'paypal'], [3, 'open']]) { await step(i);
          const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
          check(wide <= 0 && !/\b(undefined|NaN|null|false)\b/.test(await page.locator('.adm-pg').innerText()), `${engine} ${sz}: step ${n} fits the width and shows no stray words`, String(wide));
          if (shots) await page.screenshot({ path: join(shots, `${engine}-${sz}-sell-${n}.png`), fullPage: true }); }
        const tops = await page.locator('.sell-card b').evaluateAll(bs => bs.map(b => Math.round(b.getBoundingClientRect().top)));
        check(sz !== 'laptop' || new Set(tops).size === 1, `${engine} ${sz}: the three cards’ names stand on one line`, tops.join());
        const facts = await page.locator('.sell-card .sell-facts').evaluateAll(fs => fs.map(f => Math.round(f.getBoundingClientRect().top)));
        check(sz !== 'laptop' || new Set(facts).size === 1, `${engine} ${sz}: and their facts too, whatever the length of the sentence above`, facts.join());
        /* Try it: a test order without PayPal opens the buyer's download page, and the path ticks the step off */
        await step(1); await page.locator('[data-sell="test"]').click(); await page.waitForURL(/\/order\//, { timeout: 15000 }).catch(() => {});
        check(/\/order\//.test(page.url()), `${engine} ${sz}: “Make a test order” opens the buyer’s download page`, page.url());
        await page.goto(site.front + '/admin/shop'); await page.waitForSelector('.sell-path');
        const after = await page.locator('.sell-stop').evaluateAll(bs => bs.map(b => b.querySelector('small').innerText.trim().toLowerCase()));
        globalThis.tried = true;   // the site is one for every size and browser: from here on Try it is done
        check(after[1] === 'done' && after[2] === 'next' && await page.locator('.sell-stop.sel').getAttribute('data-step') === '2', `${engine} ${sz}: after it, Try it is done and the page opens at PayPal, the next step`, after.join());
        await step(0); await page.waitForSelector('.shop-list .rel');
        /* one price for every format (a pilot artist does not want to charge extra for lossless): a choice, off until it is picked */
        const ll = page.locator('label.f', { has: page.locator('span', { hasText: /^Lossless costs$/ }) }).locator('.dd');
        check(/more than MP3/.test(await ll.innerText()) && /lossless is 1,00\s€ more/.test(await page.locator('.sec-top + .msg').first().innerText()), `${engine} ${sz}: lossless costs 1,00 € more until the artist chooses otherwise`, await ll.innerText());
        await ll.evaluate(b => b.click()); await page.locator('[role=option]', { hasText: 'The same as MP3' }).evaluate(b => b.click());
        await page.waitForFunction(() => /Every format costs the same/.test(document.querySelector('.sec-top + .msg')?.innerText || ''), null, { timeout: 15000 }).catch(() => {});
        const cap = await page.locator('.rel-price span').first().innerText(), llc = (await page.locator('.rel-ll').allInnerTexts()).join('');
        check(/Every format costs the same/.test(await page.locator('.sec-top + .msg').first().innerText()) && /^price €$/i.test(cap) && !/lossless/i.test(llc), `${engine} ${sz}: chosen, the Prices step says so, the price column is no longer “MP3 €”, and no second price stands beside it`, cap + ' | ' + llc);
        await page.goto(site.front + '/'); await page.waitForTimeout(1000);
        await page.locator('#releases .card-buy').first().evaluate(b => b.click()); await page.waitForTimeout(900);
        const buy = (await page.locator('.dlg.buy').innerText().catch(() => '')).replace(/\u00a0/g, ' ');
        check(/Lossless \(FLAC, WAV or AIFF\) \+ MP3 [–—] 6,00 €/.test(buy) && !/7,00/.test(buy), `${engine} ${sz}: the Buy window then offers lossless with the MP3s for the release’s one price`, buy.slice(0, 200));
        const opts = await page.evaluate(() => { const d = document.querySelector('.dlg.buy .dd, .dlg.buy select'); d?.click?.(); return [...document.querySelectorAll('.dlg.buy [role=option], .dlg.buy option, [role=listbox] [role=option]')].map(o => o.textContent); });
        check(!opts.some(o => /MP3 320/.test(o)), `${engine} ${sz}: and has no cheaper MP3-only choice`, opts.join(' | '));
        await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await set({ shop_lossless: 'extra' });
        await page.goto(site.front + '/admin/shop'); await page.waitForSelector('.sell-path');
        await step(0); await page.waitForSelector('.shop-list .rel'); }
      const line = await page.evaluate(() => [...document.querySelectorAll('p.msg')].map(x => x.innerText).find(x => /not for sale|sold whole/.test(x) && !/Prices are for MP3/.test(x)) || '');
      check(line === '2 releases sold whole, each track by track too · 1 sold track by track only · 2 not for sale, one of them a mix or live set', `${engine} ${sz}: the line over the price list says what is sold whole, what track by track, and that a mix is among those not for sale`, line);
      /* and under it what the lowest prices in use leave after PayPal's fee (2,99 % + 0,39 €): of a 0,99 € track 42 % goes, and no price field said so */
      const keep = (await page.locator('[data-keep="prices"]').innerText().catch(() => '')).replace(/\u00a0/g, ' ');
      check(/^After PayPal’s fee you keep about 1,07 € of 1,50 € · 2,04 € of 2,50 € · 5,43 € of 6,00 €\./.test(keep) && /2,99\s% \+ 0,39 €/.test(keep), `${engine} ${sz}: under it, what is left of the lowest prices after PayPal’s fee, and the fee itself`, keep);
      if (shots) await page.locator('.shop-list').locator('xpath=..').screenshot({ path: join(shots, `${engine}-${sz}-prices.png`) });   // the Prices card itself: a picture of the window showed the card above it
      await page.goto(site.front + '/'); await page.waitForTimeout(800);
      const txt = await page.evaluate(() => document.body.innerText);
      check(!/\b(undefined|NaN|null|false)\b/.test(txt) && !errs.length, `${engine} ${sz}: no stray words, no errors`, errs.join());
      await ctx.close();
    }
    await browser.close();
  }
  /* single tracks on a phone: the price stands in the track's row, with Share, Details and (for the artist) the rest, and
     opens the Buy window with that track. A long title and a price of two digits before the comma. */
  const LONG = 'A Very Long Title About Threads Growing Slowly Under The Forest Floor';
  sql(`UPDATE tracks SET price=1299, title='${LONG}', bpm=128, key='A minor' WHERE id='s1'; UPDATE tracks SET price=1299, title='${LONG}', bpm=128, key='A minor' WHERE id='w2';`);
  await set({ shop: 'on' });
  for (const engine of ['webkit', 'chromium']) {
    const browser = await pw[engine].launch();
    for (const who of ['visitor', 'artist']) for (const w of [320, 375, 390]) {
      const at = `${engine} ${w}, ${who}`, ctx = await browser.newContext({ viewport: { width: w, height: 844 }, deviceScaleFactor: 2, hasTouch: true });
      await ctx.addInitScript(t => { try { localStorage.setItem('site.theme', JSON.stringify(t)); } catch {} }, w === 375 ? 'dark' : 'light');
      if (who === 'artist') await ctx.addCookies([{ name: 'site_s', value: site.session, url: site.front, httpOnly: true, sameSite: 'Lax' }]);
      const page = await ctx.newPage(), errs = []; page.on('pageerror', e => errs.push(String(e)));
      await page.goto(site.front + '/p/whole'); await page.waitForSelector('.row[data-tid="w2"]'); await page.waitForTimeout(400);
      const g = await page.evaluate(() => { const r = document.querySelector('.row[data-tid="w2"]'), box = x => x.getBoundingClientRect(), b = r.querySelector('.buy-t'), t = r.querySelector('.tt > b');
        const parts = [...r.querySelectorAll('.n, .tt > b, .tt > i, .d, .ops > *')].filter(x => box(x).width).map(x => ({ x: x.title || x.className || x.tagName, ...box(x).toJSON() }));
        const over = []; parts.forEach((a, i) => parts.slice(i + 1).forEach(c => { if (a.left < c.right - .5 && c.left < a.right - .5 && a.top < c.bottom - .5 && c.top < a.bottom - .5) over.push(a.x + ' / ' + c.x); }));
        return { over, seen: !!b && box(b).width > 0, text: b?.innerText, sub: Math.round(box(r.querySelector('.tt > i')).width), small: [...r.querySelectorAll('.ops > *:not(.ex)')].filter(x => box(x).height < 40 || box(x).width < 34).map(x => x.title), cut: t.scrollWidth > t.clientWidth + 1, title: Math.round(box(t).width), icons: r.querySelectorAll('.ops > .ic').length, d: box(r.querySelector('.d')).width > 0, out: parts.some(a => a.right > innerWidth + .5 || a.bottom > box(r).bottom), page: document.documentElement.scrollWidth }; });
      check(g.seen && /^12,99/.test(g.text) && g.icons >= 2 && g.d, `${at}: the row shows the price, the length and ${g.icons} icons`, JSON.stringify(g));
      check(!g.over.length && !g.out && g.page <= w && !g.small.length && !g.cut && g.title >= 180 && g.sub >= (who === 'artist' ? 180 : 60), `${at}: nothing overlaps, the whole title can be read, the sub-line keeps room, and what everyone sees is at least 40 px high`, JSON.stringify(g));
      if (shots) { await page.locator('.tracks').scrollIntoViewIfNeeded(); await page.screenshot({ path: join(shots, `${engine}-${w}-${who}-price-row.png`) }); }
      if (who === 'visitor') {
        await page.locator('.row[data-tid="w2"] .buy-t').evaluate(b => b.click()); await page.waitForSelector('.dlg.buy');
        const dlg = (await page.locator('.dlg.buy').innerText()).replace(/\u00a0/g, ' '), dd = await page.locator('.dlg.buy .dd').allInnerTexts();
        check(dd[0] === LONG && /13,99 €/.test(dd[1]) && /Total\s+13,99 €/i.test(dlg), `${at}: it opens the Buy window with that track and its price`, JSON.stringify(dd));
        check(/the whole release or a single track/i.test(dlg), `${at}: the window says that single tracks are for sale too`, dlg.slice(0, 160));
        if (shots) await page.screenshot({ path: join(shots, `${engine}-${w}-buy.png`) });
        await page.goto(site.front + '/p/single'); await page.waitForSelector('.row[data-tid="s2"]');
        check(await page.locator('.row[data-tid="s1"] .buy-t').isVisible() && await page.locator('.row[data-tid="s2"] .buy-t').count() === 0, `${at}: a track that is not for sale has no button`);
        await page.locator('.row[data-tid="s1"] .buy-t').evaluate(b => b.click()); await page.waitForSelector('.dlg.buy');
        check(!/the whole release or/i.test(await page.locator('.dlg.buy').innerText()), `${at}: where only tracks are sold, the window does not speak of the whole release`);
        /* the home page's featured release (drawn at random): asked for until it is the one with prices */
        await page.goto(site.front + '/'); await page.waitForSelector('.feat');
        for (let i = 0; i < 30 && !await page.locator('.f-list .row[data-tid="w2"]').count(); i++) { await page.evaluate(() => sessionStorage.clear()); await page.reload(); await page.waitForSelector('.feat'); await page.waitForTimeout(150); }
        const f = await page.evaluate(() => { const r = document.querySelector('.f-list .row[data-tid="w2"]'); if (!r) return null; const box = x => x.getBoundingClientRect(), t = r.querySelector('.tt > b'), b = r.querySelector('.buy-t');
          return { seen: box(b).width > 0, title: Math.round(box(t).width), right: Math.round(box(t).right), left: Math.round(box(b).left), cut: t.scrollWidth > t.clientWidth + 1, h: Math.round(box(r).height), page: document.documentElement.scrollWidth }; });
        check(f && f.seen && !f.cut && f.right <= f.left && f.page <= w, `${at}: the featured release on the home page shows the price too, beside the whole title`, JSON.stringify(f));
        console.log(`        (${at}: featured row ${JSON.stringify(f)})`);
        if (shots && f) { await page.locator('.f-list').scrollIntoViewIfNeeded(); await page.screenshot({ path: join(shots, `${engine}-${w}-featured.png`) }); }
      }
      check(!errs.length, `${at}: no errors`, errs.join());
      await ctx.close();
    }
    await browser.close();
  }
} finally { site.stop(); rmSync(dir, { recursive: true, force: true }); }
console.log(`\n${n - bad} of ${n} checks passed`);
process.exit(bad ? 1 : 0);
