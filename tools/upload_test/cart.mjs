/* The cart: several things, one payment. On a local site with made-up music and a stand-in for PayPal (paypal.mjs), in
   WebKit and Chromium, on a laptop and a phone. From the Buy window to the download page, with everything that can change
   in between; and the purchases that existed before (one thing, a tip, a pass) through the same way to PayPal.
   PLAYWRIGHT=<folder of playwright-core> node tools/upload_test/cart.mjs   (SHOTS=<folder> also saves pictures) */
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { startSite, press, root } from './site.mjs';
import { startPaypal } from './paypal.mjs';

const pw = createRequire(import.meta.url)(process.env.PLAYWRIGHT ? resolve(process.env.PLAYWRIGHT) : 'playwright-core');
const dir = mkdtempSync(join(tmpdir(), 'mycel-cart-')), shots = process.env.SHOTS; if (shots) mkdirSync(shots, { recursive: true });
let n = 0, bad = 0; const check = (ok, what, more = '') => { n++; if (!ok) bad++; console.log(ok ? '  ok  ' : '  FAIL', what, ok ? '' : more); };
const pp = await startPaypal((+process.env.TEST_PORT || 8797) + 3), site = await startSite(dir, { vars: pp.vars });
const wr = (...a) => { const r = spawnSync('npx', ['wrangler', ...a, '--local', '--persist-to', site.state, '-c', 'wrangler.example.jsonc'], { cwd: root, encoding: 'utf8' }); if (r.status) throw new Error(r.stderr || r.stdout); };
const sql = q => wr('d1', 'execute', 'DB', '--command', q), calm = () => sql('DELETE FROM throttle');
const post = async (path, body) => { const r = await fetch(site.front + '/api/' + path, { method: 'POST', headers: { 'X-Site': '1', 'content-type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, ...await r.json() }; };
const set = b => site.api('POST', '/api/admin/settings', b), item = b => site.api('POST', '/api/admin/shop/item', b), order = async t => (await fetch(`${site.front}/api/order/${t}`)).json();
const back = async id => { const r = await fetch(`${pp.orders[id].back}&token=${id}`, { redirect: 'manual' }); return r.headers.get('location'); }, last = () => Object.keys(pp.orders).at(-1);
const I = (id, track, tier = 'mp3') => ({ id, track, tier });
try {
  const pl = (id, title, price, vis = 'public') => `('${id}','${id}','${title}','release','${vis}','off','[]',${price},'2026-05',1,1)`, tr = (id, title, price, ll = 1, sale = 'NULL') => `('${id}','${title}','[]',200,${ll},${ll ? 9 : 0},9,${sale},${price},1,1)`;
  sql(`INSERT INTO playlists(id,slug,title,kind,visibility,download,links,price,date,created,updated) VALUES ${[pl('sh', 'Saltwater Hymns', 500), pl('lt', 'Low Tide EP', 350), pl('gh', 'Glasshouse', 'NULL'), pl('best', 'Selected Works', 900), pl('priv', 'Secret Drafts', 400, 'private')].join()};
    INSERT INTO tracks(id,title,links,duration,lossless,flac_size,mp3_size,sale,price,created,updated) VALUES ${[tr('s1', 'Harbour Lights', 'NULL'), tr('s2', 'Paper Gulls', 'NULL'), tr('s3', 'The Long Shore', 'NULL'), tr('s4', 'Salt in the Lungs', 'NULL'), tr('l1', 'Low Tide', 120), tr('l2', 'Driftwood', 120), tr('l3', 'Moon Pull', 120), tr('g1', 'Cold Frame', 100), tr('g2', 'Tape Only', 100, 0), tr('p1', 'Hidden', 100)].join()};
    INSERT INTO playlist_tracks(playlist_id,track_id,pos) VALUES ('sh','s1',1),('sh','s2',2),('sh','s3',3),('sh','s4',4),('lt','l1',1),('lt','l2',2),('lt','l3',3),('gh','g1',1),('gh','g2',2),('best','s1',1),('best','l1',2),('priv','p1',1);`);
  writeFileSync(join(dir, 'a.bin'), 'nine byte'); for (const id of ['s1', 'l2']) for (const x of ['mp3', 'flac']) wr('r2', 'object', 'put', `my-music-site/audio/${id}.${x}`, '--file', join(dir, 'a.bin'));
  await set({ shop: 'on' }); sql("INSERT OR REPLACE INTO settings(k,v) VALUES('shop_track_price','99')");   // a price from before the lowest price of 1 €: it stays and is sold through PayPal

  /* ---- the site's answers */
  const ask = (...items) => post('shop/cart/price', { items });
  { const r = await ask(I('sh'), I('lt', 'l2'), I('gh', 'g1', 'lossless'));
    check(r.total === 500 + 120 + 200 && r.items.map(x => x.cents).join() === '500,120,200' && r.items[0].rel.whole.count === 4 && r.one_track === 99, 'the total is the sum of the rows, priced by the site', JSON.stringify(r)); }
  { const r = await ask(I('lt', 'l2'), I('lt', 'l2', 'lossless')); check(r.total === 120 && r.items[1].covered, 'the same track twice counts once'); }
  { const r = await ask(I('sh', 's1'), I('sh')); check(r.total === 500 && r.items[0].covered && !r.items[1].covered, 'a track is covered by its release, whatever came first'); }
  { const r = await ask(I('best', 's1'), I('sh')); check(r.total === 500 && r.items[0].covered, 'also when the track sits on two releases and was taken from the other one'); }
  { const r = await ask(I('priv'), I('nope'), I('sh', 'l1'), I('gh'), I('sh', 's2')); check(r.total === 99 && r.items.slice(0, 4).every(x => x.gone && !x.name) && !JSON.stringify(r).includes('Secret'), 'private, unknown, a track that is not on the release, a release not sold whole: not for sale, counts nothing, and names nothing', JSON.stringify(r)); }
  { const r = await ask(I('gh', 'g2', 'lossless')); check(r.items[0].tier === 'mp3' && r.total === 100 && r.items[0].lossless === null, 'lossless of a track that has none falls back to MP3 and says so'); }
  check((await ask(...Array(31).fill(I('sh')))).status === 400 && (await post('shop/cart/price', { items: 'x' })).status === 400 && (await ask()).status === 400, 'more than 30 items, no list and an empty list are refused');
  const buy = (items, o = {}) => post('shop/cart', { items, waiver: true, ...o });
  { const c0 = Object.keys(pp.orders).length, it = [I('sh'), I('lt', 'l2')];
    check((await buy(it, { seen: 620, waiver: false })).status === 400, 'without the tick: refused');
    const a = await buy(it, { seen: 600 }), b = await buy([...it, I('priv')], { seen: 620 }), c = await buy([...it, I('sh', 's1')], { seen: 620 }), d = await buy([I('gh', 'g2', 'lossless')], { seen: 100 });
    check([a, b, c, d].every(x => x.changed && !x.url && x.cart.items), 'a total nobody saw, something gone, something covered, another format: nothing goes to PayPal, the fresh prices come back', JSON.stringify([a, b, c, d].map(x => Object.keys(x))));
    check((await buy(it, { seen: 620, cents: 619 })).status === 400, 'below the total: refused');
    check(Object.keys(pp.orders).length === c0, 'none of these made a payment'); }
  await calm();
  /* a whole purchase, and what must never open a download */
  const three = [I('sh'), I('lt', 'l2'), I('gh', 'g1', 'lossless')];
  let paid; { const r = await buy(three, { seen: 820, cents: 1000 }), id = last(), o = pp.orders[id];
    check(r.url && o.unit.amount.value === '10.00' && /^3 items: /.test(o.unit.description) && o.unit.description.length <= 127 && /\/cart\?back=1$/.test(o.cancel), 'one payment for the total and what the buyer added; Cancel leads back to the cart', JSON.stringify(o));
    check((await order(r.order)).status === 'new' && !(await order(r.order)).lines, 'before paying, the order page gives nothing');
    check((await back(id)) === '/order/' + r.order, 'back from PayPal: to the order'); paid = r.order;
    const d = await order(r.order);
    check(d.status === 'paid' && d.kind === 'cart' && d.cents === 1000 && d.extra === 180 && d.lines.map(l => `${l.kind}:${l.tier}:${l.cents}:${l.tracks.map(t => t.id).join('+')}`).join() === 'release:mp3:500:s1+s2+s3+s4,track:mp3:120:l2,track:lossless:200:g1', 'the order holds its three things, each with its tracks', JSON.stringify(d));
    check(d.lines[0].tracks.every(t => t.formats.join() === 'mp3') && d.lines[2].tracks[0].formats.includes('flac'), 'a thing bought as MP3 is not offered in lossless because another one was'); }
  { const g = async p => (await fetch(`${site.front}/dl/order/${paid}/${p}`)), a = await g('t/s1?fmt=mp3'), b = await g('t/l2?fmt=flac'), x = await g('t/l1?fmt=mp3');
    check(a.status === 200 && b.status === 200 && /\.mp3/.test(b.headers.get('content-disposition') || ''), 'files come; asking for the FLAC of an MP3 purchase gives the MP3', `${a.status} ${b.status} ${b.headers.get('content-disposition')}`); check(x.status === 404, 'a track that was not bought is not given out');
    check((await g('zip?line=7')).status === 404, 'a zip of a thing that is not in the order: not found'); }
  for (const say of ['amount', 'currency', 'declined']) { pp.say = say; const r = await buy(three, { seen: 820 }); const to = await back(last()), d = await order(r.order); check(/\?e=1$/.test(to) && d.status === 'new' && !d.lines && !d.tracks, `PayPal says “${say}”: no download opens`, JSON.stringify(d)); }
  { pp.say = 'pending'; const r = await buy(three, { seen: 820 }); await back(last()); const d = await order(r.order); check(d.status === 'pending' && !d.lines, 'a pending payment: no download yet'); pp.say = 'ok'; }
  { const r = await buy([I('lt', 'l2')], { seen: 120 }); await back(last()); const d = await order(r.order); check(d.kind === 'track' && d.tracks.length === 1 && !d.lines, 'one thing in the cart is an order as it always was'); }
  await calm();
  /* the ways that existed before, now through the same function */
  { const r = await post('shop/order', { slug: 'sh', tier: 'lossless', waiver: true, cents: 700 }), o = pp.orders[last()]; const to = await back(last()), d = await order(to.split('/')[2]);
    check(r.url && o.unit.amount.value === '7.00' && /\/p\/sh$/.test(o.cancel) && /Saltwater Hymns \(lossless \+ MP3\)$/.test(o.unit.description) && d.kind === 'release' && d.tracks.length === 4 && d.tracks[0].formats.includes('flac'), 'buying one release straight away works as before', JSON.stringify([o, d])); }
  { await post('shop/tip', { cents: 300 }); const to = await back(last()), d = await order(to.split('/')[2]); check(d.kind === 'tip' && d.status === 'paid' && d.cents === 300, 'a tip works as before'); }
  { await set({ fan_price: '2000' }); await post('shop/pass', { waiver: true }); const r = await fetch(`${pp.orders[last()].back}&token=${last()}`, { redirect: 'manual' }), d = await order(r.headers.get('location').split('/')[2]); check(d.kind === 'pass' && d.pass.until > Date.now() / 1000 + 360 * 86400 && /site_s=/.test(r.headers.get('set-cookie') || ''), 'the superfan pass works as before, and signs in'); await set({ fan_price: '' }); }
  /* what a purchase keeps: unticked, taken off and repriced since */
  await item({ kind: 'track', id: 'l2', sale: false }); sql("DELETE FROM playlist_tracks WHERE playlist_id='sh' AND track_id='s4'"); await item({ kind: 'playlist', id: 'sh', price: '9' });
  { const d = await order(paid); check(d.lines[0].tracks.length === 4 && d.lines[0].cents === 500 && d.lines[1].tracks[0].id === 'l2', 'what was bought stays: a track taken off its release, one no longer for sale, a new price', JSON.stringify(d.lines)); }
  await item({ kind: 'track', id: 'l2', sale: null }); sql("INSERT INTO playlist_tracks(playlist_id,track_id,pos) VALUES('sh','s4',4)"); await item({ kind: 'playlist', id: 'sh', price: '5' });
  { const r = await (await fetch(`${site.front}/api/supporters/lt?o=${paid}`)).json(); check(r.me.own?.order, '“You own this” knows a track bought in a cart', JSON.stringify(r.me)); }
  /* the admin's side */
  const A = await site.api('GET', '/api/admin/shop'), mine = A.orders.find(o => o.kind === 'cart' && o.status === 'paid');
  check(mine.lines.length === 3 && mine.fee === Math.round(1000 * .0299 + 39) && A.settings.shop_cart === 'on', 'Sales gets the things of an order and the fee PayPal named; the cart is on from the start', JSON.stringify(mine));
  check(/either on or off/.test((await set({ shop_cart: 'maybe' })).error || ''), 'a wrong value for the switch is refused');
  { const r = await site.api('POST', '/api/admin/shop/test', { items: three }), d = await order(r.token); check(d.test && d.lines.length === 3, 'a test order of several things needs no PayPal'); }
  await set({ shop_cart: 'off' }); check((await ask(I('sh'))).shut === 'off' && (await buy([I('sh')], { seen: 500 })).status === 403, 'switched off: no prices, no payment');
  await set({ shop_cart: 'on', shop: 'off' }); check((await ask(I('sh'))).shut === 'closed' && (await buy([I('sh')], { seen: 500 })).status === 403, 'shop closed: the same'); await set({ shop: 'on' });

  /* ---- in the browser */
  for (const engine of ['webkit', 'chromium']) { const browser = await pw[engine].launch();
    for (const [sz, vp, theme] of [['laptop', { width: 1280, height: 800 }, 'dark'], ['phone', { width: 390, height: 844 }, 'light']]) {
      await calm();
      const at = `${engine} ${sz}`, ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 2, hasTouch: sz === 'phone' }), page = await ctx.newPage(), errs = [];
      await ctx.addInitScript(t => { try { localStorage.setItem('site.theme', JSON.stringify(t)); } catch {} }, theme);
      page.on('pageerror', e => errs.push(String(e) + ' @' + new URL(page.url()).pathname + ' ' + (e.stack || '').slice(0, 300))); page.on('console', m => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errs.push(m.text()));
      const text = async q => (await page.locator(q).innerText()).replace(/ /g, ' '), shot = async (name, full) => { if (shots) await page.screenshot({ path: join(shots, `${engine}-${sz}-${name}.png`), fullPage: !!full }); };
      const sound = async name => { const r = await page.evaluate(() => ({ wide: document.documentElement.scrollWidth > innerWidth, stray: /\b(undefined|null|NaN|false|\[object)\b/.exec(document.body.innerText)?.[0] || '',
        small: [...document.querySelectorAll('.cart-page :is(button, .dd), .cart-b')].filter(b => b.offsetParent && (b.getBoundingClientRect().height < 41.5)).map(b => b.textContent || b.className) })); check(!r.wide && !r.stray && !r.small.length, `${at}: ${name}: nothing wider than the screen, nothing stray, nothing too small for a thumb`, JSON.stringify(r)); await shot(name, true); };
      const open = async (slug, t) => { if (!page.url().endsWith('/p/' + slug)) { await page.goto(`${site.front}/p/${slug}`); await page.waitForSelector('.row'); } await press(t ? page.locator(`.row[data-tid="${t}"] .buy-t`) : page.locator('.pl-page .actions .btn', { hasText: 'Buy' }).first()); await page.waitForSelector('.dlg.buy'); };
      const add = async () => { await press(page.locator('.dlg.buy [data-buy-go=add]')); await page.waitForSelector('#modal', { state: 'hidden' }); }, count = () => page.locator('#top .cart-b .cnt').innerText().catch(() => '');
      const cart = async () => { await page.goto(site.front + '/cart'); await page.waitForSelector('.cart-page .ci, .cart-none'); await page.waitForTimeout(900); }, rows = () => page.locator('.ci').count(), total = () => text('.cart-total b'), list = () => page.evaluate(() => JSON.parse(localStorage.getItem('site.cart')) || []);

      await page.goto(site.front + '/p/sh'); await page.waitForSelector('.row');
      check(await page.locator('.cart-b').count() === 0, `${at}: an empty cart shows nothing in the header`);
      await open('sh', 's2'); const b0 = await page.locator('.dlg-btns .btn').allInnerTexts(), solid0 = await page.locator('.dlg-btns .btn.solid').innerText();
      check(b0.length === 3 && /^Pay 0,99.€ with PayPal$/.test(solid0) && b0.includes('Add to cart'), `${at}: cart empty: paying is the main button, “Add to cart” beside it`, b0.join('|')); await shot('buy-empty');
      await page.locator('.dlg.buy input.price').fill('1,50'); await add();
      check(await count() === '1' && /Added “Paper Gulls”/.test(await page.waitForFunction(() => document.querySelector('#toast.on')?.innerText, null, { timeout: 4000 }).then(x => x.jsonValue()).catch(() => '')) && await page.locator('.row[data-tid="s2"] .buy-t.in-cart').count() === 1 && await page.locator('.in-cart').count() === 1, `${at}: added: the number, a note with “Open cart”, a dot at that price alone; the page stays`); await shot('added');
      await open('lt', 'l2'); const solid1 = await page.locator('.dlg-btns .btn.solid').innerText(), t1 = await text('.dlg.buy');
      check(solid1 === 'Add to cart' && /Buy only this, 1,20 €/.test(t1) && /In your cart: 1 item, 0,99 €/.test(t1), `${at}: cart not empty: “Add to cart” is the main button, and the window says what the cart holds`, t1); await shot('buy-full');
      await add(); await page.waitForTimeout(900);
      await open('lt', 'l2'); check(await page.locator('.dlg-btns .btn.solid').innerText() === 'Open cart' && /This track is in your cart\./.test(await text('.dlg.buy')), `${at}: what is in the cart already is not added twice`);
      await press(page.locator('.buy-fmt', { hasText: 'Lossless' })); check(/Change to Lossless/.test(await page.locator('.dlg-btns .btn.solid').innerText()), `${at}: the other format there offers to change it`); await page.keyboard.press('Escape');
      await page.reload(); await page.waitForSelector('.row'); check(await count() === '2', `${at}: a reload keeps the cart`);
      const hd = await page.evaluate(() => { const b = q => document.querySelector(q)?.getBoundingClientRect(), hit = (a, c) => a && c && a.left < c.right - 1 && c.left < a.right - 1 && a.top < c.bottom - 1 && c.top < a.bottom - 1, c = b('.cart-b'); return { over: ['.brand b', '.pill', '.hd-r'].filter(q => hit(c, b(q))), out: c.right > innerWidth }; }); check(!hd.over.length && !hd.out, `${at}: the cart button lies over nothing in the header`, JSON.stringify(hd));
      await page.evaluate(() => document.querySelector('#app').style.minHeight = '3000px'); await page.mouse.wheel?.(0, 900).catch(() => {}); await page.evaluate(() => scrollTo(0, 900)); await page.waitForTimeout(400); await page.evaluate(() => scrollTo(0, 700)); await page.waitForTimeout(400);
      { const f = await page.evaluate(() => { const b = document.querySelector('.cart-b'), r = b.getBoundingClientRect(); return { top: r.top, right: innerWidth - r.right, seen: getComputedStyle(b).opacity, y: scrollY, cls: b.parentNode.className }; });
        check(f.top >= 0 && f.top < 40 && f.right < 30 && +f.seen > .9 && f.y > 500, `${at}: further down, on the way up, the cart button floats top right`, JSON.stringify(f)); }

      await cart(); check(await rows() === 2 && await total() === '2,19 €' && await page.locator('.cart-sum input.price').inputValue() === '2,70', `${at}: the cart: two rows, the total, and the extra typed in the Buy window`, `${await total()} ${await page.locator('.cart-sum input.price').inputValue()}`);
      const heart = await text('.heart'); check(/about 83 % of what you pay/.test(heart.replace(/\n/g, ' ')) && /about 2,23 € of 2,70 €/.test(heart), `${at}: what reaches the artist is worked out from what is paid`, heart);
      await page.locator('.cart-sum input.price').fill('2,19'); check(/One more track at 0,99 € would make it about 85 %/.test(await text('.heart')) && /Pay 2,19 € with PayPal/.test(await text('.cart-pay')), `${at}: the moon, the sentence about one more track and the button follow the price`, await text('.heart')); await page.waitForTimeout(800); await sound('cart');
      /* the narrowest phone, with every section in the header */
      if (sz === 'phone') { await page.setViewportSize({ width: 320, height: 700 }); const r = await page.evaluate(() => { const p = document.querySelector('.pill'); for (const t of ['Mixes', 'Live', 'Press', 'Merch', 'Bio']) { const a = p.firstElementChild.cloneNode(); a.textContent = t; p.append(a); } const x = document.querySelector('.cart-b').getBoundingClientRect(); return { wide: document.documentElement.scrollWidth > innerWidth, over: p.getBoundingClientRect().right > x.left + 1, out: x.right > innerWidth }; });
        check(!r.wide && !r.over && !r.out, `${at}: at 320 px with six sections the cart button still has its place`, JSON.stringify(r)); await shot('320', true); await page.setViewportSize(vp); await page.reload(); await page.waitForSelector('.ci'); }
      /* a release takes its tracks out; a format; remove and undo */
      await open('sh'); await add(); check((await list()).map(x => `${x.id}:${x.track}`).join() === 'lt:l2,sh:null', `${at}: adding the whole release takes its track out`, JSON.stringify(await list()));
      await page.waitForTimeout(900); await open('sh', 's3'); check(/in your cart with the whole release/.test(await text('.dlg.buy')) && await page.locator('.dlg-btns .btn.solid').innerText() === 'Open cart', `${at}: a track of a release in the cart: the window says so and opens the cart`); await shot('covered');
      await press(page.locator('.dlg-btns .btn.solid')); await page.waitForSelector('.ci'); check(new URL(page.url()).pathname === '/cart', `${at}: and it does open it`);
      await press(page.locator('.ci .dd').first()); await press(page.locator('.dd-l [role=option]', { hasText: 'Lossless' })); check(await total() === '7,20 €' && (await list())[0].tier === 'lossless', `${at}: another format changes the row and the total`, await total());
      await press(page.locator('.ci-rm').first()); check(await rows() === 1 && await total() === '5,00 €' && /Removed “Driftwood”/.test(await text('.ci-undo')) && await page.evaluate(() => document.activeElement.textContent) === 'Undo', `${at}: removed, with Undo in its place`); await sound('removed');
      await press(page.locator('.ci-undo .btn')); await page.waitForFunction(() => document.querySelectorAll('.ci').length === 2); check(await total() === '7,20 €', `${at}: Undo brings it back as it was`);
      /* tracks that cost more than their release */
      await page.evaluate(() => { const at = Date.now(), c = t => ({ id: 'lt', track: t, tier: 'mp3', cents: 120, name: t, rel: 'Low Tide EP', at }); localStorage.setItem('site.cart', JSON.stringify([c('l1'), c('l2'), c('l3')])); }); await cart();
      const of = await text('.ci-offer'); check(/The whole of Low Tide EP is 3,50 €, all 3 tracks\. These 3 tracks are 3,60 €/.test(of) && await rows() === 3, `${at}: three tracks for more than their release: the cart says so and changes nothing by itself`, of); await sound('offer');
      await press(page.locator('.ci-offer .btn').first()); await page.waitForFunction(() => document.querySelectorAll('.ci').length === 1); check(await total() === '3,50 €', `${at}: one click takes the release`);
      await press(page.locator('#toast button')); await page.waitForFunction(() => document.querySelectorAll('.ci').length === 3); check(await total() === '3,60 €' && await page.locator('.ci-offer').count() === 0, `${at}: Undo gives the tracks back and does not ask again`);
      /* prices change, things go */
      await item({ kind: 'track', id: 'l1', price: '1,50' }); await item({ kind: 'track', id: 'l3', sale: false });
      await page.locator('.cart-sum input[type=checkbox]').check(); await press(page.locator('.cart-pay')); await page.waitForSelector('.cart-say.hot');
      const ch = await text('.cart-page'); check(/Nothing was charged/.test(ch) && /was 1,20 €/.test(ch) && /No longer for sale/.test(ch) && await total() === '2,70 €' && new URL(page.url()).pathname === '/cart', `${at}: a price changed and a track went between opening and paying: nothing is charged, the rows say what changed`, ch.slice(0, 500)); await sound('changed');
      await item({ kind: 'track', id: 'l1', price: '1,20' }); await item({ kind: 'track', id: 'l3', sale: null });
      /* cancel, then pay */
      await page.evaluate(() => { const at = Date.now(); localStorage.setItem('site.cart', JSON.stringify([{ id: 'sh', track: null, tier: 'mp3', cents: 500, name: 'x', rel: 'x', at }, { id: 'lt', track: 'l2', tier: 'mp3', cents: 120, name: 'x', rel: 'x', at }, { id: 'gh', track: 'g1', tier: 'lossless', cents: 200, name: 'x', rel: 'x', at }])); }); await cart(); await sound('cart-three');
      await press(page.locator('.cart-pay')); check(/tick the box/.test(await text('.cart-sum .msg.err')), `${at}: without the tick nothing happens`);
      const go = async () => { await page.locator('.cart-sum input[type=checkbox]').check(); await press(page.locator('.cart-pay')); await page.waitForURL(/\/pay\//); };
      await go(); await page.click('#cancel'); await page.waitForSelector('.ci'); check(await rows() === 3 && /came back from PayPal without paying/.test(await text('.cart-say')) && !page.url().includes('back'), `${at}: cancelled at PayPal: back in the full cart, with a calm line`); await shot('cancelled');
      await go(); await page.click('#pay'); await page.waitForSelector('.o-item'); await page.waitForTimeout(300); const ot = await text('.wrap.order');
      check(await page.locator('.o-item').count() === 3 && /3 items · 8,20 €/.test(ot) && (await list()).length === 0 && await page.locator('.cart-b').count() === 0, `${at}: paid: one page with a block for each thing, and the cart is empty`, ot.slice(0, 400)); await sound('order');
      check(await page.locator('.o-item').nth(0).locator('a[href*="/zip"][href*="line=0"]').count() === 1 && (await page.locator('.o-item').nth(1).locator('.o-dl a').allInnerTexts()).join() === 'MP3 320' && (await page.locator('.o-item').nth(2).locator('.o-dl a').allInnerTexts()).join() === 'FLAC,WAV,AIFF,MP3 320', `${at}: each block has its own files: a zip for the release, what was paid for at the tracks`, JSON.stringify(await page.locator('.o-item').evaluateAll(l => l.map(x => [...x.querySelectorAll('a')].map(a => a.textContent + ' ' + a.getAttribute('href'))))));
      await cart(); check(await page.locator('.cart-none').count() === 1, `${at}: an empty cart says how to fill it`); await sound('empty');
      /* closed, and switched off */
      await page.evaluate(() => localStorage.setItem('site.cart', JSON.stringify([{ id: 'sh', track: null, tier: 'mp3', cents: 500, name: 'Saltwater Hymns', rel: 'Saltwater Hymns', at: Date.now() }])));
      await set({ shop: 'off' }); await cart(); check(/closed just now/.test(await text('.cart-say')) && await rows() === 1 && await page.locator('.cart-pay').count() === 0 && await page.locator('.cart-b.shut').count() === 1, `${at}: shop closed: the cart is kept, nothing can be paid`); await sound('closed');
      await set({ shop: 'on', shop_cart: 'off' }); await cart(); check(/switched off/.test(await text('.cart-say')) && await page.locator('.cart-b').count() === 0, `${at}: cart switched off: no button, and the page says so`);
      await open('sh', 's2'); check((await page.locator('.dlg-btns .btn').allInnerTexts()).length === 2 && !/cart/i.test(await text('.dlg.buy')), `${at}: cart switched off: the Buy window is as it was before`); await set({ shop_cart: 'on' });
      await page.goto(site.front + '/legal'); await page.waitForSelector('#privacy'); check(/what you put in your cart/.test(await text('#privacy')), `${at}: the privacy page names the cart`);
      check(!errs.length, `${at}: no errors on the page`, errs.join(' | ')); await ctx.close();

      /* the artist's side */
      const ac = await browser.newContext({ viewport: vp, deviceScaleFactor: 2 }), ap = await ac.newPage(), ae = []; ap.on('pageerror', e => ae.push(String(e)));
      await ac.addInitScript(t => { try { localStorage.setItem('site.theme', JSON.stringify(t)); } catch {} }, theme); await ac.addCookies([{ name: 'site_s', value: site.session, url: site.front, httpOnly: true, sameSite: 'Lax' }]);
      await ap.goto(site.front + '/admin/sales'); await ap.waitForSelector('.sales'); const s0 = ap.locator('.ord', { hasText: '3 items' }).first(); await s0.waitFor(); const st = (await s0.innerText()).replace(/ /g, ' ');
      check(/Saltwater Hymns · release · MP3 · 5,00 €/.test(st) && /Driftwood · track · MP3 · 1,20 €/.test(st) && /Cart, one payment/.test(st), `${at}: Sales lists the things of an order under it`, st); if (shots) await ap.screenshot({ path: join(shots, `${engine}-${sz}-sales.png`), fullPage: true });
      const sums = await ap.evaluate(() => { const c = t => Math.round(parseFloat(t.replace(/[^\d,]/g, '').replace(',', '.')) * 100), r = [...document.querySelectorAll('.rank')].find(x => /What people buy/i.test(x.innerText)); return [c(document.querySelector('.sell-bal b').innerText), [...r.querySelectorAll('b')].reduce((a, b) => a + c(b.innerText), 0)]; }); check(sums[0] === sums[1] && sums[0] > 0, `${at}: “What people buy” adds up to what buyers paid, with carts in it`, sums.join());
      await ap.goto(site.front + '/admin/shop'); await ap.waitForSelector('.sell-stop'); await press(ap.locator('.sell-stop[data-step="3"]')); const box = ap.locator('[data-set=shop_cart]'); await box.waitFor(); check(await box.isChecked(), `${at}: the switch is under Open, and on`); await box.scrollIntoViewIfNeeded(); if (shots) await ap.screenshot({ path: join(shots, `${engine}-${sz}-switch.png`) });
      await box.evaluate(b => b.click()); await ap.waitForTimeout(900); const off = (await site.api('GET', '/api/admin/shop')).settings.shop_cart; await ap.locator('[data-set=shop_cart]').evaluate(b => b.click()); await ap.waitForTimeout(900); check(off === 'off' && (await site.api('GET', '/api/admin/shop')).settings.shop_cart === 'on', `${at}: it switches off and on again`);
      await press(ap.locator('.sell-stop[data-step="0"]')); const keep = (await ap.locator('[data-keep=cart]').innerText()).replace(/ /g, ' '); check(/three tracks at 0,99 € leave you about 2,49 € in one payment, 1,71 € bought one by one/.test(keep), `${at}: Prices says what a cart leaves`, keep);
      await press(ap.locator('.sell-stop[data-step="1"]')); await press(ap.locator('[data-sell=testcart]')); await ap.waitForSelector('.o-item'); check(await ap.locator('.o-item').count() === 3, `${at}: “Try an order of several things” opens its download page`);
      check(!ae.length, `${at}: no errors in the admin`, ae.join(' | ')); await ac.close();
    }
    await browser.close(); }
} catch (e) { bad++; console.log('  FAIL stopped:', e.stack.slice(0, 1500)); } finally { site.stop(); pp.stop(); rmSync(dir, { recursive: true, force: true }); }
console.log(`\n${n - bad} of ${n} checks passed`);
process.exit(bad ? 1 : 0);
