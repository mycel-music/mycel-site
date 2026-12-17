/* "Sell only as a whole" (Admin → Money → Prices), on a local site with made-up music. First the version before it
   (2026-12-16.1, from git) sets up releases and prices, then this version starts on the same database: every release must
   be sold exactly as before. Then the choice: the whole keeps its price, its tracks have no buy button anywhere, the server
   refuses a single track (also from a cart filled before), a remix by somebody else still keeps the whole off sale, and
   Prices offers the choice and says when taking a track off sale took the whole off sale too. WebKit and Chromium, laptop
   and phone. PayPal is never asked: its keys are made up, as in sell.mjs.
   PLAYWRIGHT=<folder of playwright-core> node tools/upload_test/wholeonly.mjs   (SHOTS=<folder> also saves pictures) */
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { spawnSync, execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { startSite, press, root } from './site.mjs';

const pw = createRequire(import.meta.url)(process.env.PLAYWRIGHT ? resolve(process.env.PLAYWRIGHT) : 'playwright-core');
const dir = mkdtempSync(join(tmpdir(), 'mycel-whole-')), shots = process.env.SHOTS; if (shots) mkdirSync(shots, { recursive: true });
let n = 0, bad = 0; const check = (ok, what, more = '') => { n++; if (!ok) bad++; console.log(ok ? '  ok  ' : '  FAIL', what, ok ? '' : more); };
const OLD = process.env.OLD_REF || 'c140a21';   // version 2026-12-16.1, the one before
const VARS = { vars: { PAYPAL_SANDBOX_CLIENT_ID: 'made-up-id', PAYPAL_SANDBOX_SECRET: 'made-up-secret', PAYPAL_CLIENT_ID: 'made-up-id', PAYPAL_SECRET: 'made-up-secret' } };
const old = join(dir, 'old'); mkdirSync(old);
execFileSync('sh', ['-c', `git archive ${OLD} | tar -x -C "${old}"`], { cwd: root });
const state = join(dir, 'state');
let site = await startSite(dir, { ...VARS, state, config: join(old, 'wrangler.example.jsonc') });
const sql = q => { const r = spawnSync('npx', ['wrangler', 'd1', 'execute', 'DB', '--local', '--json', '--persist-to', state, '-c', 'wrangler.example.jsonc', '--command', q], { cwd: root, encoding: 'utf8' }); if (r.status) throw new Error(r.stderr || r.stdout); return JSON.parse(r.stdout)[0].results; };
const set = b => site.api('POST', '/api/admin/settings', b), item = b => site.api('POST', '/api/admin/shop/item', b);
const post = async (path, body) => { const r = await fetch(site.front + '/api/' + path, { method: 'POST', headers: { 'X-Site': '1', 'content-type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, ...await r.json().catch(() => ({})) }; };
const offer = async slug => (await (await fetch(`${site.front}/api/p/${slug}`)).json()).shop || null;
const home = async () => Object.fromEntries((await (await fetch(site.front + '/api/site')).json()).playlists.map(p => [p.slug, p.buy || null]));
const I = (id, track, tier = 'mp3') => ({ id, track, tier });
const SLUGS = ['pier', 'echo', 'gate', 'duo'];
try {
  /* ---- made-up music, put in by the version before: four parts of a live recording, cheaper together than the release;
     a release with a remix by somebody else; one whose tracks were taken off sale to sell it whole (the old way, which did
     not work with a standard price); and an ordinary one */
  const pl = (id, title, price) => `('${id}','${id}','${title}','release','public','off','[]',${price},'2026-05',1,1)`, tr = (id, title, sale = 'NULL') => `('${id}','${title}','[]',200,1,9,9,${sale},NULL,1,1)`;
  sql(`INSERT INTO playlists(id,slug,title,kind,visibility,download,links,price,date,created,updated) VALUES ${[pl('pier', 'Night at the Pier', 800), pl('echo', 'Echo Rooms', 500), pl('gate', 'Gatehouse', 300), pl('duo', 'Two Rivers', 300)].join()};
    INSERT INTO tracks(id,title,links,duration,lossless,flac_size,mp3_size,sale,price,created,updated) VALUES ${[tr('pier0', 'Part One'), tr('pier1', 'Part Two'), tr('pier2', 'Part Three'), tr('pier3', 'Part Four'),
      tr('echo0', 'Echo Rooms'), tr('echo1', 'Echo Rooms (Someone Else Remix)'), tr('gate0', 'North Gate', 0), tr('gate1', 'South Gate', 0), tr('duo0', 'Upstream'), tr('duo1', 'Downstream')].join()};
    INSERT INTO playlist_tracks(playlist_id,track_id,pos) VALUES ('pier','pier0',1),('pier','pier1',2),('pier','pier2',3),('pier','pier3',4),('echo','echo0',1),('echo','echo1',2),('gate','gate0',1),('gate','gate1',2),('duo','duo0',1),('duo','duo1',2);`);
  await set({ artist: 'Test Artist', shop: 'on', shop_env: 'live', shop_track_price: '150', shop_home_buy: 'on', shop_lossless: 'same', legal_name: 'Vorname Nachname', legal_address: 'Straße 1\n12345 Musterstadt' });
  const before = {}; for (const s of SLUGS) before[s] = JSON.stringify((({ whole, tracks }) => ({ whole, tracks }))(await offer(s) || {})); const homeBefore = JSON.stringify(await home());
  console.log('\nthe version before'); check(JSON.parse(before.pier).whole?.mp3 === 800 && Object.keys(JSON.parse(before.pier).tracks).length === 4 && JSON.parse(before.gate).whole == null, 'the four parts are sold one by one and as a whole; the release whose tracks were taken off sale is not sold at all', before.pier + ' ' + before.gate);
  await site.stop(); await new Promise(r => setTimeout(r, 1500));

  /* ---- this version on the same database */
  site = await startSite(dir, { ...VARS, state });
  console.log('\nafter the update');
  check(sql("SELECT v FROM settings WHERE k='schema'")[0].v === '17' && sql('SELECT COUNT(*) n FROM playlists WHERE whole_only IS NOT NULL')[0].n === 0, 'the update only adds the column: no release is “only as a whole”');
  const now = {}; for (const s of SLUGS) now[s] = JSON.stringify((({ whole, tracks }) => ({ whole, tracks }))(await offer(s) || {}));
  check(SLUGS.every(s => now[s] === before[s]) && JSON.stringify(await home()) === homeBefore, 'every release is sold exactly as before, on its page and on the home page', SLUGS.map(s => now[s] === before[s] ? '' : `${s}: ${before[s]} → ${now[s]}`).join(' '));

  console.log('\nthe server');
  check((await post('admin/shop/item', { kind: 'playlist', id: 'pier', whole_only: true })).status >= 400 && !sql("SELECT whole_only FROM playlists WHERE id='pier'")[0].whole_only, 'only the artist can choose it');
  await item({ kind: 'playlist', id: 'pier', whole_only: true });
  { const o = await offer('pier'); check(o.whole.mp3 === 800 && o.whole.count === 4 && Object.keys(o.tracks).length === 0, 'chosen: the whole keeps its price and its four tracks, and no track has a price', JSON.stringify(o)); }
  check((await home()).pier?.whole === 800, 'the home page’s price button shows the whole');
  check(/not for sale/i.test((await site.api('POST', '/api/admin/shop/test', { slug: 'pier', track: 'pier1', tier: 'mp3' })).error || '') && /not for sale/i.test((await post('shop/order', { slug: 'pier', track: 'pier1', tier: 'mp3', waiver: true })).error || ''), 'a single track of it is refused');
  { const t = await site.api('POST', '/api/admin/shop/test', { slug: 'pier', tier: 'mp3' }), d = await (await fetch(`${site.front}/api/order/${t.token}`)).json();
    check(!!t.token && d.tracks?.length === 4, 'the whole is bought with all four parts in it', JSON.stringify(d).slice(0, 300)); }
  { const r = await post('shop/cart/price', { items: [I('pier', 'pier1'), I('pier', 'pier2'), I('duo', 'duo0')] }); check(r.items?.[0].gone && r.items[1].gone && !r.items[2].gone && r.total === 150, 'a cart filled before: its parts count nothing, the other track still counts', JSON.stringify(r).slice(0, 300)); }
  { const r = await post('shop/cart', { items: [I('pier', 'pier1')], waiver: true, seen: 150 }); check(r.changed && r.cart.items[0].gone && !r.url, 'and paying for it is refused: the cart comes back changed', JSON.stringify(r).slice(0, 200)); }
  await item({ kind: 'playlist', id: 'echo', whole_only: true });
  { const o = await offer('echo'); check(!o || (!o.whole && !Object.keys(o.tracks).length), 'a remix by somebody else still keeps the whole off sale', JSON.stringify(o)); }
  await item({ kind: 'playlist', id: 'gate', whole_only: true });
  { const o = await offer('gate'); check(o?.whole?.mp3 === 300 && o.whole.count === 2, 'tracks taken off sale to sell the whole: now the whole is sold', JSON.stringify(o)); }
  for (const s of ['pier', 'echo', 'gate']) await item({ kind: 'playlist', id: s, whole_only: false });
  { const again = {}; for (const s of SLUGS) again[s] = JSON.stringify((({ whole, tracks }) => ({ whole, tracks }))(await offer(s) || {})); check(SLUGS.every(s => again[s] === before[s]), 'chosen off again: each is sold as before'); }

  for (const engine of ['webkit', 'chromium']) { const browser = await pw[engine].launch();
    for (const [sz, vp] of [['laptop', { width: 1280, height: 800 }], ['phone', { width: 390, height: 844 }]]) {
      const at = `${engine} ${sz}`; console.log('\n' + at);
      sql("UPDATE playlists SET whole_only=NULL; UPDATE tracks SET sale=NULL WHERE id LIKE 'duo%'");
      const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 2, hasTouch: sz === 'phone' }), page = await ctx.newPage(), errs = [];
      page.on('pageerror', e => errs.push(String(e)));
      const text = async q => (await q.first().innerText()).replace(/ /g, ' '), wide = () => page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
      const shot = async (name, loc) => { if (shots) await (loc || page).screenshot({ path: join(shots, `${engine}-${sz}-${name}.png`), ...(loc ? {} : { fullPage: true }) }); };
      const rel = id => page.locator(`.rel[data-id="${id}"]`);
      /* the buyer first, with a cart filled before */
      await page.goto(`${site.front}/p/pier`); await page.waitForSelector('.row'); await page.waitForTimeout(250);
      check(await page.locator('.row .buy-t').count() === 4, `${at}: not chosen yet: each part has its buy button`);
      await page.evaluate(() => localStorage.setItem('site.cart', JSON.stringify([{ id: 'pier', track: 'pier1', tier: 'mp3', cents: 150, name: 'Part Two', rel: 'Night at the Pier', at: Date.now() }])));
      /* the artist chooses it on Prices */
      await ctx.addCookies([{ name: 'site_s', value: site.session, url: site.front }]);
      await page.route('**/api/admin/shop', async r => { const a = await r.fetch(), d = await a.json(); d.ready.keys.live = 'ok'; d.ready.live = true; d.ready.mail = true; await r.fulfill({ response: a, json: d }); });
      await page.goto(site.front + '/admin/shop'); await page.waitForSelector('.rel'); await page.locator('.sell-stop[data-step="0"]').click().catch(() => {}); await page.waitForTimeout(300);
      check(await rel('pier').locator('.rel-wo').isVisible() && await rel('gate').locator('.rel-wo').isVisible() && !await rel('duo').locator('.rel-wo').isVisible(), `${at}: Prices offers the choice where the parts cost less and where the tracks keep the whole off sale, not elsewhere`);
      await press(page.locator('.shop-bar .dd')); await press(page.locator('[role=option]', { hasText: 'Worth a look' })); await page.waitForTimeout(200);
      { const l = (await page.locator('.rel').evaluateAll(es => es.map(e => e.dataset.id))).sort().join(); check(l === 'echo,gate,pier', `${at}: “Worth a look” lists them, and the release with somebody else’s remix`, l); }
      await press(page.locator('.shop-bar .dd')); await press(page.locator('[role=option]', { hasText: 'All releases' })); await page.waitForTimeout(200);
      await shot('prices-offer', rel('pier'));
      await press(rel('pier').locator('.rel-wo')); await page.waitForTimeout(700);
      check(sql("SELECT whole_only FROM playlists WHERE id='pier'")[0].whole_only === 1 && /Sold only as a whole, as you chose/.test(await text(rel('pier').locator('.rel-bars'))) && /On sale/.test(await text(rel('pier').locator('.rel-tag'))), `${at}: one click saves it, and the row says so`, await text(rel('pier').locator('.rel-bars')));
      await press(rel('pier').locator('.rel-tog')); await page.waitForTimeout(250);
      { const r = rel('pier'), ticks = await r.locator('.trk:not(.trk-h) input[type=checkbox]').evaluateAll(es => es.map(e => e.checked && e.disabled)), pins = await r.locator('.trk:not(.trk-h) input.price').evaluateAll(es => es.every(e => e.disabled));
        check(ticks.length === 4 && ticks.every(Boolean) && pins && await r.locator('.rel-wo input').isChecked(), `${at}: its tracks are shown as part of the whole, their prices closed`); }
      check(!await wide(), `${at}: nothing wider than the screen`);
      await shot('prices-chosen', rel('pier'));
      /* taking a track off sale took the whole off sale: said on the spot */
      await press(rel('duo').locator('.rel-tog')); await page.waitForTimeout(250);
      await press(rel('duo').locator('.trk:not(.trk-h) input[type=checkbox]').nth(1)); await page.waitForTimeout(600);
      { const s = await text(rel('duo').locator('.rel-bars')); check(/Taking “Downstream” off sale took the whole release off sale too/.test(s) && /choose “Sell only as a whole”/.test(s) && (s.match(/not for sale|off sale/g) || []).length === 2 && await rel('duo').locator('.rel-wo').isVisible() && await rel('duo').locator('[role=status]').count() > 0, `${at}: unticking a track that took the whole off sale says so at once, with the way out`, s); }
      await shot('prices-lost', rel('duo'));
      await press(rel('duo').locator('.rel-wo')); await page.waitForTimeout(700);
      check(await page.locator('#modal button', { hasText: 'Offer it anyway' }).count() === 1, `${at}: putting the whole back on sale asks the check before offering, as a price does`);   // no cover, no date
      await press(page.locator('#modal button', { hasText: 'Offer it anyway' })); await page.waitForTimeout(700);
      { const o = await offer('duo'); check(o.whole?.mp3 === 300 && o.whole.count === 2 && !Object.keys(o.tracks).length && !/took the whole release off sale/.test(await text(rel('duo').locator('.rel-bars'))), `${at}: choosing it brings the whole back, and the warning goes`, JSON.stringify(o)); }
      await press(rel('duo').locator('.rel-wo')); await page.waitForTimeout(600);
      check(!sql("SELECT whole_only FROM playlists WHERE id='duo'")[0].whole_only && Object.keys((await offer('duo')).tracks).length === 1, `${at}: and unchoosing it sells the ticked track one by one again`);
      /* the buyer: no single part anywhere */
      await ctx.clearCookies();
      await page.goto(`${site.front}/p/pier`); await page.waitForSelector('.row'); await page.waitForTimeout(300);
      check(await page.locator('.row .buy-t').count() === 0 && await page.locator('[data-buy*="pier:pier"]').count() === 0, `${at}: the release page: no buy button at any part`);
      await page.evaluate(() => { const at = Date.now(); localStorage.setItem('site.cart', JSON.stringify([{ id: 'pier', track: 'pier1', tier: 'mp3', cents: 150, name: 'Part Two', rel: 'Night at the Pier', at }, { id: 'duo', track: 'duo0', tier: 'mp3', cents: 150, name: 'Upstream', rel: 'Two Rivers', at }])); });
      await press(page.locator('.actions .btn', { hasText: 'Buy' })); await page.waitForSelector('.dlg.buy'); await page.waitForTimeout(250);
      await page.waitForFunction(() => /no longer for sale/.test(document.querySelector('.buy-cart')?.innerText || ''), null, { timeout: 5000 }).catch(() => {});
      { const t = (await text(page.locator('.buy-cart'))).replace(/\s+/g, ' '); check(/In your cart: 1 item, 1,50 € · 1 no longer for sale/.test(t), `${at}: the Buy window’s cart line counts and adds up only what is still for sale`, t); }
      check(await page.evaluate(() => JSON.parse(localStorage.getItem('site.cart')).map(x => !!x.gone).join()) === 'true,false', `${at}: and remembers which one has gone, as the cart page does`);
      await page.keyboard.press('Escape'); await page.waitForTimeout(200);
      await page.evaluate(() => localStorage.setItem('site.cart', JSON.stringify([{ id: 'pier', track: 'pier1', tier: 'mp3', cents: 150, name: 'Part Two', rel: 'Night at the Pier', at: Date.now() }])));
      await press(page.locator('.actions .btn', { hasText: 'Buy' })); await page.waitForSelector('.dlg.buy'); await page.waitForTimeout(250);
      await page.waitForFunction(() => /no longer for sale/.test(document.querySelector('.buy-cart')?.innerText || ''), null, { timeout: 5000 }).catch(() => {});
      { const t = (await text(page.locator('.buy-cart'))).replace(/\s+/g, ' '); check(/In your cart: 1 item no longer for sale/.test(t) && !/1,50 €/.test(t), `${at}: with nothing left for sale it adds up nothing`, t); }
      { const t = await text(page.locator('#modal')), fm = await text(page.locator('#modal .buy-fmts')); check(/4 tracks/.test(t) && /8,00 €/.test(fm) && !/Part /.test(t) && await page.locator('#modal .dd').count() === 0, `${at}: the Buy window offers only the whole: no choice of a part`, t.slice(0, 300)); }
      await shot('buy-window'); await page.keyboard.press('Escape'); await page.waitForTimeout(200);
      await page.goto(`${site.front}/p/pier?play=pier1`); await page.waitForSelector('.row'); await page.waitForTimeout(300);
      check(await page.locator('.row .buy-t').count() === 0, `${at}: also when a part is opened directly`);
      await page.goto(site.front + '/'); await page.waitForTimeout(600);
      check(!(await page.locator('body').innerText()).includes('1,50 €') || await page.locator('[data-buy*="pier:pier"]').count() === 0, `${at}: the home page has no single part of it`);
      await page.goto(site.front + '/cart'); await page.waitForSelector('.ci'); await page.waitForTimeout(400);
      check(/No longer for sale/.test(await text(page.locator('.ci'))) && await page.locator('.ci.off').count() === 1, `${at}: the cart filled before: the part is no longer for sale and counts nothing`);
      check(!errs.length, `${at}: no errors`, errs.join(' | ')); await ctx.close(); }
    await browser.close(); }
} catch (e) { console.log('  FAIL stopped:', e.stack || e); bad++; n++; }
finally { await site.stop(); rmSync(dir, { recursive: true, force: true }); }
console.log(`\n${n - bad} of ${n} checks passed`);
process.exit(bad ? 1 : 0);
