/* Card payments through SumUp, beside PayPal or alone, and the lowest price of 1 €. On a local site with made-up music and
   stand-ins for both (sumup.mjs, paypal.mjs): the site's answers first, then the pages in WebKit and Chromium, on a laptop
   and a phone: what a buyer sees, and what the artist sees while connecting it.
   PLAYWRIGHT=<folder of playwright-core> node tools/upload_test/cards.mjs   (SHOTS=<folder> also saves pictures) */
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { startSite, press, root } from './site.mjs';
import { startPaypal } from './paypal.mjs';
import { startSumup } from './sumup.mjs';

const pw = createRequire(import.meta.url)(process.env.PLAYWRIGHT ? resolve(process.env.PLAYWRIGHT) : 'playwright-core');
const dir = mkdtempSync(join(tmpdir(), 'mycel-cards-')), shots = process.env.SHOTS, port = +process.env.TEST_PORT || 8797; if (shots) mkdirSync(shots, { recursive: true });
let n = 0, bad = 0; const check = (ok, what, more = '') => { n++; if (!ok) bad++; console.log(ok ? '  ok  ' : '  FAIL', what, ok ? '' : more); };
const pp = await startPaypal(port + 3), su = await startSumup(port + 4), nb = s => s.replace(/ /g, ' ');
let site; const T = [];
const wr = (...a) => { const r = spawnSync('npx', ['wrangler', ...a, '--local', '--persist-to', site.state, '-c', 'wrangler.example.jsonc'], { cwd: root, encoding: 'utf8' }); if (r.status) throw new Error(r.stderr || r.stdout); return r.stdout; };
const sql = q => wr('d1', 'execute', 'DB', '--command', q), calm = () => sql('DELETE FROM throttle');
const post = async (path, body) => { const r = await fetch(site.front + '/api/' + path, { method: 'POST', headers: { 'X-Site': '1', 'content-type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, ...await r.json() }; };
const set = b => site.api('POST', '/api/admin/settings', b), item = b => site.api('POST', '/api/admin/shop/item', b), order = async (t, ask) => (await fetch(`${site.front}/api/order/${t}${ask ? '?ask=1' : ''}`)).json();
const go = async url => { const r = await fetch(url, { redirect: 'manual' }); return { to: (r.headers.get('location') || '').replace(site.front, ''), cookie: r.headers.get('set-cookie') || '' }; };
const MAIL = 'buyer@example.com', card = (path, b) => post(path, { waiver: true, by: 'sumup', email: MAIL, ...b });
const seed = () => {
  const pl = (id, title, price) => `('${id}','${id}','${title}','release','public','off','[]',${price},'2026-05',1,1)`, tr = (id, title, price) => `('${id}','${title}','[]',200,1,9,9,NULL,${price},1,1)`;
  sql(`INSERT INTO playlists(id,slug,title,kind,visibility,download,links,price,date,created,updated) VALUES ${[pl('sh', 'Saltwater Hymns', 500), pl('lt', 'Low Tide EP', 'NULL'), pl('fans', 'For Superfans', 'NULL').replace('public', 'fan')].join()};
    INSERT INTO tracks(id,title,links,duration,lossless,flac_size,mp3_size,sale,price,created,updated) VALUES ${[tr('s1', 'Harbour Lights', 'NULL'), tr('s2', 'Paper Gulls', 'NULL'), tr('l1', 'Driftwood', 80), tr('l2', 'Moon Pull', 150)].join()};
    INSERT INTO playlist_tracks(playlist_id,track_id,pos) VALUES ('sh','s1',1),('sh','s2',2),('lt','l1',1),('lt','l2',2);
    INSERT OR REPLACE INTO settings(k,v) VALUES('shop_track_price','99')`);
  writeFileSync(join(dir, 'a.bin'), 'nine byte'); wr('r2', 'object', 'put', 'my-music-site/audio/s1.mp3', '--file', join(dir, 'a.bin')); };
const restart = async vars => { if (site) await site.stop(); const d = mkdtempSync(join(dir, 's-')); T.push(d); site = await startSite(d, { vars }); seed(); await set({ shop: 'on', artist: 'Test Artist', legal_name: 'Test Artist', legal_address: 'Street 1' }); };
const BOTH = { ...pp.vars, ...su.vars };
try {
  /* ---- both connected: the site's answers */
  await restart(BOTH);
  { const s = (await (await fetch(site.front + '/api/site')).json()).settings; check(s.pay_by.join() === 'sumup,paypal' && !JSON.stringify(s).includes(su.CODE), 'both connected: the pages know it, card first, and nothing of the keys', JSON.stringify(s.pay_by)); }
  { const A = await site.api('GET', '/api/admin/shop'), t = JSON.stringify(A); check(A.ready.sumup.sandbox === 'ok' && A.ready.sandbox && A.min === 100 && !t.includes(su.KEY) && !t.includes(pp.vars.PAYPAL_SANDBOX_SECRET), 'the admin page hears that SumUp accepts the key, never the key itself', JSON.stringify(A.ready)); }
  const paid = async (path, b, why) => { const r = await card(path, b), o = su.last(); check(r.url?.endsWith('/card/' + o.id), `${why}: the buyer is sent to SumUp’s page`, JSON.stringify(r)); await su.pay(o); const b2 = await go(o.back); return { r, o, to: b2.to, cookie: b2.cookie, tok: new URL(o.back).searchParams.get('o') }; };
  let first; { const x = first = await paid('shop/order', { slug: 'sh' }, 'release'), d = await order(x.tok), s = x.o.sent;
    check(s.amount === 5 && s.currency === 'EUR' && s.merchant_code === su.CODE && s.hosted_checkout.enabled && /Saltwater Hymns/.test(s.description) && s.checkout_reference.length <= 64 && !JSON.stringify(s).includes(MAIL), 'what SumUp is told: the amount, what it is, an order number; not the buyer’s address', JSON.stringify(s));
    const mins = (Date.parse(s.valid_until) - Date.now()) / 60000; check(mins > 28 && mins < 31, 'the checkout ends after 30 minutes', String(mins));
    check(x.to === '/order/' + x.tok && d.status === 'paid' && d.by === 'sumup' && d.tracks.length === 2 && d.email, 'paid: the download page opens', JSON.stringify(d));
    check((await fetch(`${site.front}/dl/order/${x.tok}/t/s1?fmt=mp3`)).status === 200, 'and gives the file'); }
  { const o = (await site.api('GET', '/api/admin/shop')).orders[0]; check(o.provider === 'sumup' && o.fee === 13 && o.email === MAIL && o.cents === 500, 'Sales: the order names SumUp, the address the buyer typed and the fee SumUp named', JSON.stringify(o)); }
  { const x = await paid('shop/order', { slug: 'lt', track: 'l2' }, 'track'), d = await order(x.tok); check(d.status === 'paid' && d.kind === 'track' && d.tracks.length === 1, 'a single track', JSON.stringify(d)); }
  { const items = [{ id: 'sh', tier: 'mp3' }, { id: 'lt', track: 'l1', tier: 'mp3' }], x = await paid('shop/cart', { items, seen: 580 }, 'cart'), d = await order(x.tok); check(d.kind === 'cart' && d.lines.length === 2 && x.o.sent.amount === 5.8, 'a cart, also with an old 0,80 € track in it: the payment as a whole counts', JSON.stringify(d)); }
  { const x = await paid('shop/tip', { cents: 300, email: '' }, 'tip without an address'), d = await order(x.tok); check(d.kind === 'tip' && d.status === 'paid', 'a tip needs no address', JSON.stringify(d)); }
  await calm(); sql("INSERT OR REPLACE INTO settings(k,v) VALUES('fan_price','2000')"); await set({ fan_text: 'Thank you.', tip_after: '1' });
  { const x = await paid('shop/pass', {}, 'pass'), d = await order(x.tok); check(d.kind === 'pass' && d.pass?.until > Date.now() / 1000 + 360 * 86400 && /site_s=/.test(x.cookie), 'a superfan pass: 12 months, and this browser is signed in', JSON.stringify([d, x.to, x.cookie.slice(0, 30)]));
    const until = d.pass.until; await go(x.o.back); await su.call(x.o); check((await order(x.tok)).pass.until === until, 'opening the way back again and SumUp’s second call do not add another 12 months');
    const y = await paid('shop/pass', {}, 'the same address again'); check(!/site_s=/.test(y.cookie), 'an address that had an account already is not signed in by typing it: it gets the link by email', y.cookie.slice(0, 40)); }
  await calm();
  /* closed the window after paying: only SumUp's call arrives */
  { const r = await card('shop/order', { slug: 'sh' }), o = su.last(), tok = new URL(o.back).searchParams.get('o'); check((await order(tok)).status === 'new', 'before paying nothing opens'); await su.pay(o); check((await order(tok)).status === 'paid' && r.url, 'window closed after paying: SumUp’s call finishes the order'); }
  { su.hook = false; await card('shop/order', { slug: 'sh' }); const o = su.last(), tok = new URL(o.back).searchParams.get('o'); await su.pay(o); check((await order(tok)).status === 'new' && (await order(tok, true)).status === 'paid', 'without the call and without coming back: the order page asks SumUp itself');
    await card('shop/order', { slug: 'sh' }); const p = su.last(), t2 = new URL(p.back).searchParams.get('o'); await su.pay(p); const id = (await site.api('GET', '/api/admin/shop')).orders[0].id, c = await site.api('POST', '/api/admin/order/' + id, { action: 'check', capture: true }); check(c.settle?.ok && (await order(t2)).status === 'paid', 'and “Check with SumUp” in Sales does too', JSON.stringify(c)); su.hook = true; }
  /* what must never open a download */
  { await card('shop/order', { slug: 'sh' }); const o = su.last(), tok = new URL(o.back).searchParams.get('o'); const r = await su.call(o); check(r.status === 200 && (await order(tok)).status === 'new', 'a call that says “changed” without a payment opens nothing: SumUp is asked'); const { to } = await go(o.back); check(to === `/order/${tok}?w=1`, 'back without having paid: the order page waits, and gives nothing', to);
    o.status = 'FAILED'; const f = await go(o.back); check(/\?e=1$/.test(f.to) && (await order(tok)).status === 'new', 'a payment that failed: said so, nothing opens', f.to); }
  for (const say of ['amount', 'currency', 'merchant', 'reference', 'failed']) { su.say = say; await card('shop/order', { slug: 'sh' }); const o = su.last(), tok = new URL(o.back).searchParams.get('o'); await su.pay(o); const { to } = await go(o.back), d = await order(tok); check(/\?e=1$/.test(to) && d.status === 'new' && !d.tracks, `SumUp says “paid”, but with another ${say === 'failed' ? 'outcome in its payment' : say}: no download`, JSON.stringify([to, d.status])); su.say = 'ok'; await calm(); }
  { const tok = first.tok, d = await fetch(`${site.front}/shop/sumup?o=nobody`, { method: 'POST', body: '{"id":"x"}' }); check(d.status === 200 && (await order(tok)).status === 'paid', 'a call for an order that does not exist is answered and does nothing'); }
  { su.fee = null; const x = await paid('shop/order', { slug: 'sh' }, 'fee not worked out yet'); const o = (await site.api('GET', '/api/admin/shop')).orders.find(o => o.token === x.tok); check(o.status === 'paid' && o.fee == null, 'a fee SumUp has not worked out yet stays empty, never 0', JSON.stringify(o)); su.fee = undefined; }
  { su.down = true; const r = await card('shop/order', { slug: 'sh' }); check(r.status >= 500 && !r.url && !r.error.includes(su.KEY), 'SumUp does not answer: said, nothing started', JSON.stringify(r)); su.down = false; }
  check((await card('shop/order', { slug: 'sh', email: '' })).status === 400 && (await card('shop/order', { slug: 'sh', email: 'nobody' })).status === 400, 'a card payment needs an address for the download link');
  check((await card('shop/order', { slug: 'sh', by: 'cash' })).status === 400, 'a way to pay that is not there is refused');
  await calm(); { await post('shop/order', { slug: 'sh', waiver: true, by: 'paypal' }); const a = Object.values(pp.orders).at(-1); const { to } = await go(`${a.back}&token=${a.id}`), d = await order(to.split('/')[2]); check(d.status === 'paid' && d.by === 'paypal', 'PayPal beside it works as before', JSON.stringify(d)); }

  /* ---- nothing costs less than 1 € */
  const low = async b => { const r = await item(b); return r.error || ''; };
  check([await low({ kind: 'track', id: 's1', price: '0,99' }), await low({ kind: 'playlist', id: 'sh', price: '0,5' }), (await set({ shop_track_price: '50' })).error || '', (await set({ fan_price: '99' })).error || ''].every(e => /lowest price is 1/.test(e)), 'a price below 1 € is refused for a track, a release, the default price and the pass');
  check(!await low({ kind: 'track', id: 's1', price: '1' }) && !await low({ kind: 'track', id: 's1', price: '' }) && !await low({ kind: 'track', id: 's1', price: '0' }), '1 €, empty and 0 (not for sale) are fine');
  check(!await low({ kind: 'track', id: 'l1', price: '0,80' }) && !(await set({ shop_track_price: '99' })).error, 'an old price that is saved again unchanged passes: nothing changes by itself');
  { const c = su.asked, r = await card('shop/order', { slug: 'lt', track: 'l1' }); check(r.status === 400 && /1/.test(r.error) && su.asked === c, 'a track for 0,80 € is not sold by card', JSON.stringify(r));
    const p = await post('shop/order', { slug: 'lt', track: 'l1', waiver: true, by: 'paypal' }); check(!!p.url, 'PayPal still sells it', JSON.stringify(p));
    const up = await card('shop/order', { slug: 'lt', track: 'l1', cents: 100 }); check(!!up.url, 'and a buyer who gives 1 € for it can pay by card', JSON.stringify(up)); }

  /* ---- the pages */
  const pages = async (engine, sz, fn) => { const vp = sz === 'phone' ? { width: 390, height: 844 } : { width: 1280, height: 800 }, theme = sz === 'phone' ? 'light' : 'dark', b = await pw[engine].launch(); await calm();
    for (const admin of [false, true]) { const ctx = await b.newContext({ viewport: vp, deviceScaleFactor: 2, hasTouch: sz === 'phone' }), page = await ctx.newPage(), errs = [], at = `${engine} ${sz}`; await ctx.addInitScript(t => { try { localStorage.setItem('site.theme', JSON.stringify(t)); } catch {} }, theme);
      if (admin) await ctx.addCookies([{ name: 'site_s', value: site.session, url: site.front }]);
      page.on('pageerror', e => errs.push(String(e) + ' ' + (e.stack || '').slice(0, 200))); page.on('console', m => m.type() === 'error' && !/Failed to load resource|due to access control checks/.test(m.text()) && errs.push(m.text()));
      const text = async q => nb(await page.locator(q).first().innerText()), shot = async (name, full) => { if (shots) await page.screenshot({ path: join(shots, `${engine}-${sz}-${name}.png`), fullPage: !!full }); };
      const sound = async (name, full = true) => { const r = await page.evaluate(() => ({ wide: document.documentElement.scrollWidth > innerWidth, stray: /\b(undefined|null|NaN|false|\[object)\b/.exec(document.body.innerText)?.[0] || '', small: [...document.querySelectorAll('[data-pay]')].filter(b => b.offsetParent && !b.closest('.tip') && b.getBoundingClientRect().height < 39.5).map(b => b.textContent), cut: [...document.querySelectorAll('[data-pay], .sell-card b')].filter(b => b.scrollWidth > b.clientWidth + 1).map(b => b.textContent) })); check(!r.wide && !r.stray && !r.small.length && !r.cut.length, `${at}: ${name}: nothing too wide, stray, cut off or too small`, JSON.stringify(r)); await shot(name, full); };
      await fn({ page, at, sz, admin, text, sound, shot, errs }); check(!errs.length, `${at}: no errors on the ${admin ? 'admin' : 'public'} pages`, errs.join(' | ')); await ctx.close(); }
    await b.close(); };
  const buyer = async ({ page, at, sz, text, sound }) => {
    const seen = () => page.locator('[data-pay]:visible').evaluateAll(bs => bs.map(b => [b.dataset.pay, b.classList.contains('solid'), Math.round(b.getBoundingClientRect().top), Math.round(b.getBoundingClientRect().left)]));
    const open = async (slug, t) => { await page.goto(`${site.front}/p/${slug}`); await page.waitForSelector('.row'); await press(t ? page.locator(`.row[data-tid="${t}"] .buy-t`) : page.locator('.pl-page .actions .btn', { hasText: 'Buy' }).first()); await page.waitForSelector('.dlg.buy'); };
    await open('sh'); const t = await text('.dlg.buy'), b = await seen(), su1 = b.find(x => x[0] === 'sumup'), pp1 = b.find(x => x[0] === 'paypal');
    check(/Pay 5,00 € by card\s+or Apple Pay, Google Pay/.test(t) && /Pay 5,00 € with PayPal/.test(t) && su1[1] && !pp1[1] && su1[2] < pp1[2] && su1[3] === pp1[3], `${at}: card is the main button, PayPal the quieter one below it`, JSON.stringify(b)); await sound('card-buy', false);
    await page.locator('.dlg.buy input[type=checkbox]').last().check(); await press(page.locator('.dlg.buy [data-pay=sumup]')); check(/type your email address/.test(await text('.pay-msg')) && await page.evaluate(() => document.activeElement.name) === 'email', `${at}: without an address: asked for it, in the field`);
    await page.locator('.dlg.buy input[name=email]').fill(MAIL); await press(page.locator('.dlg.buy [data-pay=sumup]')); await page.waitForURL(/\/card\//); await page.click('#leave'); await page.waitForSelector('.order .panel'); check(/Asking SumUp/.test(await text('.order .panel')), `${at}: back too early: the page asks SumUp`); await sound('card-asking');
    { const o = su.last(); await su.pay(o); await page.waitForSelector('.order a[href*="/dl/"], .order button:has-text("MP3")', { timeout: 15000 }); check(/Saltwater Hymns/.test(await text('.order')), `${at}: once SumUp says so, the download opens by itself`); await sound('card-paid'); }
    await open('lt', 'l1'); { const x = await seen(); check(x.length === 1 && x[0][0] === 'paypal' && x[0][1] && /Card payments start at 1 €/.test(await text('.dlg.buy')), `${at}: below 1 €: PayPal only, and why`, JSON.stringify(x)); await sound('card-low', false); await page.locator('.dlg.buy input.price').fill('1,00'); check((await seen()).length === 2, `${at}: from 1 € the card is there`); await page.keyboard.press('Escape'); }
    /* something in the cart: one quiet button, which opens the two ways */
    await open('sh'); await press(page.locator('[data-buy-go=add]')); await page.waitForSelector('#modal', { state: 'hidden' }); await page.waitForTimeout(900); await press(page.locator('.row[data-tid="s1"] .buy-t').first()).catch(() => {}); await page.keyboard.press('Escape');
    await open('lt', 'l2'); check((await seen()).length === 0 && /Buy only this, 1,50 €/.test(await text('.dlg.buy')), `${at}: with a cart: “Add to cart” and one “Buy only this”`); await press(page.locator('[data-buy-go=only]')); check((await seen()).length === 2, `${at}: which then offers both ways`); await sound('card-only', false); await page.keyboard.press('Escape');
    await page.goto(site.front + '/cart'); await page.waitForSelector('.ci'); await page.waitForTimeout(900); const h = (await text('.heart')).replace(/\n/g, ' '); check(/about 97 %|about 98 %/.test(h) && /about 4,87 € of 5,00 €|about 4,88 € of 5,00 €/.test(h) && /With PayPal it is about 4,46 €/.test(h), `${at}: the moon shows what is left with a card, and with PayPal`, h); await sound('card-cart');
    await page.locator('.cart-sum input[type=checkbox]').check(); await page.locator('.cart-sum input[name=email]').fill(MAIL); await press(page.locator('.cart-sum [data-pay=sumup]')); await page.waitForURL(/\/card\//); await page.goBack(); await page.waitForSelector('.ci'); await page.waitForTimeout(600); check(await page.locator('.cart-sum [data-pay=sumup]').isEnabled(), `${at}: back with the browser: the cart is there and can be paid again`);
    await su.pay(su.last()); await page.goto(site.front + '/cart'); await page.waitForSelector('.cart-none'); check(/This is paid/.test(await text('.cart-page')) && await page.evaluate(() => (JSON.parse(localStorage.getItem('site.cart')) || []).length) === 0, `${at}: paid and the window closed: the cart is empty and leads to the download`, await text('.cart-page')); await sound('card-cart-paid');
    await page.goto(site.front + '/p/fans'); await page.waitForSelector('[data-pay]'); check(/Become a superfan · 20,00 €\s+or Apple Pay, Google Pay/.test(await text('#app')) && /with PayPal/.test(await text('[data-pay=paypal]')), `${at}: the superfan pass offers both ways`); await sound('card-pass');
    await page.goto(site.front + '/p/sh'); await page.waitForSelector('.row'); await page.evaluate(() => localStorage.removeItem('site.tip')); await press(page.locator('.pl-page .actions .btn', { hasText: 'Play' }).first()); await page.waitForSelector('#tip', { timeout: 15000 }); await press(page.locator('#tip .tip-btns .btn').first()); check(/Give 3 € by card/.test(await text('#tip')) && /Give 3 € with PayPal/.test(await text('#tip')) && /through SumUp or PayPal/.test(await text('#tip')), `${at}: a tip: the amount first, then both ways`, await text('#tip')); await sound('card-tip', false);
    await press(page.locator('#tip [data-pay=sumup]')); await page.waitForURL(/\/card\//); await page.click('#pay'); await page.click('#back'); await page.waitForSelector('.order'); check(/Thank you|goes straight into the music/.test(await text('.order')), `${at}: the tip is paid without an address`, await text('.order'));
    await page.goto(site.front + '/legal'); await page.waitForTimeout(700); const pv = await text('#app'); check(/SumUp Limited/.test(pv) && /PayPal \(Europe\)/.test(pv), `${at}: the privacy page names both`);
  };
  const artist = async ({ page, at, sz, text, sound }) => {
    await page.goto(site.front + '/admin/shop'); await page.waitForSelector('.sell-stop'); const step = async i => { await press(page.locator(`.sell-stop[data-step="${i}"]`)); await page.waitForTimeout(350); };
    await step(0); { const t = await text('#app'); check(/You keep with SumUp/i.test(t) && /You keep with PayPal/i.test(t), `${at}: Prices show what is kept both ways`); const def = page.locator('[data-set=shop_track_price]'), was = await def.inputValue(); await def.fill('0,50'); check(/The lowest price is 1 €/.test(nb(await page.locator('[data-low]').innerText().catch(() => ''))), `${at}: the lowest price is said while typing, before saving`); await sound('adm-low'); await def.blur(); await page.waitForTimeout(600); check(await def.inputValue() === was && JSON.parse(wr('d1', 'execute', 'DB', '--json', '--command', "SELECT v FROM settings WHERE k='shop_track_price'"))[0].results[0].v === '99', `${at}: and nothing is saved`);
      const rp = page.locator('.rel[data-id=sh] .rel-price input'); await rp.fill('0,50'); check(/The lowest price is 1 €/.test(await text('.rel[data-id=sh] .rel-bars')), `${at}: the same at a release`); await rp.blur(); await page.waitForTimeout(400); check(await rp.inputValue() === '5,00', `${at}: the old price comes back`, await rp.inputValue()); }
    await step(2); { const t = await text('#app'); { const c = await page.locator('.sell-cards.duo .sell-card').evaluateAll(es => es.map(e => { const r = e.getBoundingClientRect(); return [Math.round(r.top), Math.round(r.height)]; })); check(sz === 'phone' || c[0].join() === c[1].join(), `${at}: the two cards stand level`, JSON.stringify(c)); }
      check(/SumUp, our suggestion/.test(t) && /prices are below 1 €/.test(t) && /Driftwood: 0,80 €/.test(t) && /only be paid with PayPal/.test(t), `${at}: Payments: the two ways, and the prices that only PayPal can take`, t.slice(0, 600)); check(!t.includes(su.KEY), `${at}: no key on the page`); await sound('adm-pay'); }
    check(JSON.parse(wr('d1', 'execute', 'DB', '--json', '--command', "SELECT price FROM tracks WHERE id='l1'"))[0].results[0].price === 80, `${at}: looking changes no price`);
    { const l = await page.locator('.sell a').evaluateAll(as => as.map(a => a.href).filter(x => /sumup/.test(x))); check(l.length >= 3 && l.includes('https://me.sumup.com/signup') && l.includes('https://me.sumup.com/settings/api-keys') && l.every(x => x.startsWith('https://me.sumup.com/')) && !l.some(x => /\/\/developer\./.test(x)), `${at}: the steps lead straight into SumUp’s account, never to its site for programmers`, l.join()); check(await page.locator('.sell-gb .step-pic').count() === 4 && /sup_sk_/.test(await text('.sell-gb')), `${at}: each step has a drawing, and the secret key is told from the public one`); }
    for (let i = 0; i < 2; i++) { await press(page.locator('.sell-gb > .btn.solid')); await page.waitForTimeout(250); if (!i) { const t = await text('.sell-gb'); check(/SUMUP_API_KEY/.test(t) && /SUMUP_MERCHANT_CODE/.test(t), `${at}: the second part names both secrets`); await sound('adm-pay-2'); } } check(/Nothing is paid/.test(await text('.sell-gb')), `${at}: the third asks SumUp`);
    await press(page.locator('[data-pay-pick=paypal]')); await page.waitForTimeout(300); check(/Connect PayPal/.test(await text('.sec-top h2')) && /Dashboard|developer site/.test(await text('.sell-gb')), `${at}: the other card shows PayPal’s steps`);
    await page.goto(site.front + '/admin/sales'); await page.waitForSelector('.ord:not(.ord-h)'); { const t = await text('#app'); check(/Fees/i.test(t) && /SumUp/.test(await page.locator('.ord:not(.ord-h) .r').evaluateAll(es => es.map(e => e.dataset.l).join())), `${at}: Sales name who kept the fee`); await sound('adm-sales', false); }
  };
  for (const engine of ['webkit', 'chromium']) for (const sz of ['laptop', 'phone']) await pages(engine, sz, x => x.admin ? artist(x) : buyer(x));

  /* one button raises the old prices */
  { const r = await site.api('POST', '/api/admin/shop/raise', {}), A = await site.api('GET', '/api/admin/shop'), l = A.playlists.find(p => p.id === 'lt'); check(!r.error && A.settings.shop_track_price === '100' && l.tracks.map(t => t.price).join() === '100,150' && A.playlists.find(p => p.id === 'sh').price === 500, '“Set them to 1 €”: the low ones cost 1 €, all others stay', JSON.stringify([r, l.tracks, A.settings.shop_track_price])); }

  /* ---- SumUp alone */
  await restart(su.vars);
  { const p = (await (await fetch(site.front + '/api/p/lt')).json()).shop, s = (await (await fetch(site.front + '/api/site')).json()).settings; check(s.pay_by.join() === 'sumup' && p.tracks.l2 && !p.tracks.l1, 'SumUp alone: the track for 0,80 € is not offered, the one for 1,50 € is', JSON.stringify(p));
    const q = await post('shop/cart/price', { items: [{ id: 'lt', track: 'l1', tier: 'mp3' }, { id: 'lt', track: 'l2', tier: 'mp3' }] }); check(q.items[0].gone && q.total === 150, 'nor in a cart', JSON.stringify(q)); check((await card('shop/order', { slug: 'sh' })).url, 'and a release is sold'); }
  await pages('webkit', 'phone', async x => { if (x.admin) { await x.page.goto(site.front + '/admin/shop'); await x.page.waitForSelector('.sell-stop'); await press(x.page.locator('.sell-stop[data-step="2"]')); await x.page.waitForTimeout(300); check(/not offered at the moment/.test(await x.text('#app')), 'SumUp alone: the admin says that the low prices are not offered'); return; }
    await x.page.goto(site.front + '/p/sh'); await x.page.waitForSelector('.row'); await press(x.page.locator('.pl-page .actions .btn', { hasText: 'Buy' }).first()); await x.page.waitForSelector('.dlg.buy'); const t = await x.text('.dlg.buy'); check(/by card/.test(t) && !/PayPal/.test(t), 'SumUp alone: one way to pay, and no word of PayPal', t); await x.sound('card-alone', false); });

  /* ---- keys that are wrong, for real money: the live slot never takes the stand-in, so nothing is asked outside */
  await restart({ SUMUP_SANDBOX_API_KEY: su.KEY, SUMUP_STANDIN: su.vars.SUMUP_STANDIN });
  { const A = await site.api('GET', '/api/admin/shop'); check(/merchant code is missing/.test(A.ready.sumup.sandbox) && A.ready.codes.sandbox[0]?.code === su.CODE && !A.ready.sandbox, 'the key without the code: the site finds the code and shows it', JSON.stringify(A.ready)); }
  await restart({ ...su.vars, SUMUP_SANDBOX_API_KEY: 'wrong' });
  { const A = await site.api('GET', '/api/admin/shop'); check(/^rejected/.test(A.ready.sumup.sandbox) && !A.ready.sandbox && (await card('shop/order', { slug: 'sh' })).status === 502, 'a key SumUp does not know: the admin says so, and nobody can start a payment', JSON.stringify(A.ready)); }
} catch (e) { console.log('  FAIL stopped:', e.stack || e); bad++; n++; }
finally { await site?.stop(); pp.stop(); su.stop(); rmSync(dir, { recursive: true, force: true }); }
console.log(`${n - bad} of ${n} checks passed`);
process.exit(bad ? 1 : 0);
