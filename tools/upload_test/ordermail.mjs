/* What a buyer is told about mail, and the way on from an order page. A site without a mail service promises no email:
   the Buy window and the cart ask the buyer to keep the page's link, and the order page names no receipt. With mail
   (a stand-in for Resend on this computer) the order page says the receipt went to the buyer only once it has, and
   nothing when sending it failed. A payment that was not completed leads back: to the cart, or to the release.
   On a local site with made-up music and stand-ins for SumUp and PayPal (sumup.mjs, paypal.mjs), in WebKit and Chromium,
   on a laptop and a phone.
   PLAYWRIGHT=<folder of playwright-core> node tools/upload_test/ordermail.mjs   (SHOTS=<folder> also saves pictures) */
import http from 'node:http';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { startSite, press, root } from './site.mjs';
import { startPaypal } from './paypal.mjs';
import { startSumup } from './sumup.mjs';

const pw = createRequire(import.meta.url)(process.env.PLAYWRIGHT ? resolve(process.env.PLAYWRIGHT) : 'playwright-core');
const dir = mkdtempSync(join(tmpdir(), 'mycel-ordermail-')), shots = process.env.SHOTS, port = +process.env.TEST_PORT || 8797; if (shots) mkdirSync(shots, { recursive: true });
let n = 0, bad = 0; const check = (ok, what, more = '') => { n++; if (!ok) bad++; console.log(ok ? '  ok  ' : '  FAIL', what, ok ? '' : more); };
const pp = await startPaypal(port + 3), su = await startSumup(port + 4);
/* the mail service: keeps what it is sent; fail: it answers with an error */
const mails = []; let mailFail = false;
const mailer = http.createServer((q, r) => { let b = ''; q.on('data', x => b += x); q.on('end', () => {
  if (mailFail) { r.writeHead(500, { 'content-type': 'application/json' }); return r.end('{"message":"down"}'); }
  mails.push(JSON.parse(b || '{}')); r.writeHead(200, { 'content-type': 'application/json' }); r.end('{"id":"m1"}'); }); });
await new Promise(ok => mailer.listen(port + 5, '127.0.0.1', ok));
const MAILVARS = { RESEND_API_KEY: 'stand-in', MAIL_FROM: 'shop@example.com', MAIL_STANDIN: `http://127.0.0.1:${port + 5}` };

let site; const T = [];
const wr = (...a) => { const r = spawnSync('npx', ['wrangler', ...a, '--local', '--persist-to', site.state, '-c', 'wrangler.example.jsonc'], { cwd: root, encoding: 'utf8' }); if (r.status) throw new Error(r.stderr || r.stdout); return r.stdout; };
const sql = q => wr('d1', 'execute', 'DB', '--command', q), calm = () => sql('DELETE FROM throttle');
const post = async (path, body) => { const r = await fetch(site.front + '/api/' + path, { method: 'POST', headers: { 'X-Site': '1', 'content-type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, ...await r.json() }; };
const set = b => site.api('POST', '/api/admin/settings', b), order = async t => (await fetch(`${site.front}/api/order/${t}`)).json();
const go = async url => { const r = await fetch(url, { redirect: 'manual' }); return (r.headers.get('location') || '').replace(site.front, ''); };
const MAIL = 'buyer@example.com', card = (path, b) => post(path, { waiver: true, by: 'sumup', email: MAIL, ...b });
const ITEMS = [{ id: 'sh', tier: 'mp3' }, { id: 'lt', track: 'l2', tier: 'mp3' }];
const seed = () => {
  const pl = (id, title, price) => `('${id}','${id}','${title}','release','public','off','[]',${price},'2026-05',1,1)`, tr = (id, title, price) => `('${id}','${title}','[]',200,1,9,9,NULL,${price},1,1)`;
  sql(`INSERT INTO playlists(id,slug,title,kind,visibility,download,links,price,date,created,updated) VALUES ${[pl('sh', 'Saltwater Hymns', 500), pl('lt', 'Low Tide EP', 'NULL')].join()};
    INSERT INTO tracks(id,title,links,duration,lossless,flac_size,mp3_size,sale,price,created,updated) VALUES ${[tr('s1', 'Harbour Lights', 'NULL'), tr('s2', 'Paper Gulls', 'NULL'), tr('l1', 'Driftwood', 150), tr('l2', 'Moon Pull', 150)].join()};
    INSERT INTO playlist_tracks(playlist_id,track_id,pos) VALUES ('sh','s1',1),('sh','s2',2),('lt','l1',1),('lt','l2',2)`);
  writeFileSync(join(dir, 'a.bin'), 'nine byte'); for (const t of ['s1', 's2', 'l2']) wr('r2', 'object', 'put', `my-music-site/audio/${t}.mp3`, '--file', join(dir, 'a.bin')); };
const restart = async vars => { if (site) await site.stop(); const d = mkdtempSync(join(dir, 's-')); T.push(d); site = await startSite(d, { vars }); seed(); await set({ shop: 'on', artist: 'Test Artist', legal_name: 'Test Artist', legal_address: 'Street 1' }); };
/* a card payment: paid, or declined on SumUp's page; the token of the order and where the way back leads */
const pay = async (path, b, ok = true) => { await card(path, b); const o = su.last(), tok = new URL(o.back).searchParams.get('o');
  if (ok) await su.pay(o); else o.status = 'FAILED';
  return { tok, to: await go(o.back) }; };
const waitFor = async (f, ms = 8000) => { for (const t = Date.now(); Date.now() - t < ms; await new Promise(r => setTimeout(r, 150))) if (await f()) return true; return false; };

const browsers = [['webkit', pw.webkit], ['chromium', pw.chromium]], sizes = [['laptop', { width: 1280, height: 800 }], ['phone', { width: 390, height: 844 }]];
/* every browser and size: fn(page, label) */
const each = async fn => { for (const [bn, b] of browsers) { const br = await b.launch(); try { for (const [sn, vp] of sizes) {
  const ctx = await br.newContext({ viewport: vp, deviceScaleFactor: 2 }), page = await ctx.newPage(), errs = [];
  page.on('pageerror', e => errs.push(e.message));
  try { await fn(page, `${bn} ${sn}`, sn); } finally { check(!errs.length, `${bn} ${sn}: no page errors`, errs.join(' | ')); await ctx.close(); } } } finally { await br.close(); } } };
const orderText = async (page, tok, q = '') => { await page.goto(`${site.front}/order/${tok}${q}`); await page.waitForSelector('.order .panel'); await page.waitForTimeout(400); return (await page.locator('.order').innerText()).replace(/\s+/g, ' '); };
const openBuy = async page => { await page.goto(site.front + '/p/sh'); await page.waitForSelector('.row'); await press(page.locator('.pl-page .actions .btn', { hasText: 'Buy' }).first()); await page.waitForSelector('.dlg.buy .consent'); };
const wide = page => page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
const shot = (page, name) => shots && page.screenshot({ path: join(shots, name + '.png'), fullPage: true });

try {
  /* ---- no mail service */
  await restart({ ...pp.vars, ...su.vars });
  check((await (await fetch(site.front + '/api/site')).json()).settings.mail === false, 'no mail service: the pages know it');
  const paidNo = await pay('shop/cart', { items: ITEMS, seen: 650 }); let d = await order(paidNo.tok);
  check(d.status === 'paid' && d.mail === false && d.mailed === false, 'a paid cart: the order says no mail can go out', JSON.stringify(d).slice(0, 200));
  await calm();
  const failCart = await pay('shop/cart', { items: ITEMS, seen: 650 }, false), failOne = await pay('shop/order', { slug: 'sh' }, false);
  d = await order(failCart.tok); const d1 = await order(failOne.tok);
  check(/\?e=1$/.test(failCart.to) && d.status === 'new' && d.kind === 'cart' && !d.slug, 'a declined cart: not completed, nothing opens', JSON.stringify(d).slice(0, 200));
  check(d1.status === 'new' && d1.slug === 'sh', 'a declined single purchase knows its release, to lead back to it', JSON.stringify(d1).slice(0, 200));

  await each(async (page, L, sn) => {
    /* the Buy window and the cart */
    await openBuy(page);
    const bw = (await page.locator('.dlg.buy .consent').first().innerText());
    check(!/email/i.test(bw) && /keep that page’s link/i.test(bw), `${L}: the Buy window asks to keep the link and promises no email`, bw);
    await page.evaluate(() => localStorage.setItem('site.cart', JSON.stringify([{ id: 'sh', track: null, tier: 'mp3', cents: 500, name: 'Saltwater Hymns', rel: 'Saltwater Hymns', at: Date.now() }])));
    await page.goto(site.front + '/cart'); await page.waitForSelector('.cart-sum .consent');
    const ct = await page.locator('.cart-sum .consent').first().innerText();
    check(!/email/i.test(ct) && /keep that page’s link/i.test(ct), `${L}: the cart says the same`, ct);
    const lab = await page.locator('.cart-sum .pay-mail span').first().textContent();
    check(lab === 'Your email, if you pay by card, so the artist can reach you about this order', `${L}: the email field says what the address is for`, lab);
    /* a purchase through the cart, as a buyer makes it: paid, the cart is empty, also without mail */
    await calm(); await page.locator('.cart-sum label.check input').check(); await page.locator('.cart-sum input[name=email]').fill(MAIL);
    await press(page.locator('.cart-sum [data-pay=sumup]')); await page.waitForURL(/\/card\//); await page.click('#pay'); await page.click('#back');
    await page.waitForSelector('.order .o-item, .order .panel h4'); await page.waitForTimeout(500);
    const left = await page.evaluate(() => JSON.parse(localStorage.getItem('site.cart') || '[]').length);
    check(/thank you/i.test(await page.locator('.order').innerText()) && left === 0, `${L}: paid through the cart: the order page opens and the cart is empty`, String(left));
    /* the paid order page */
    const t = await orderText(page, paidNo.tok);
    check(/keep the link/.test(t) && !/receipt|email/i.test(t.replace(/Questions\?.*$/, '')), `${L}: the paid order page names no receipt`, t);
    await shot(page, `nomail-paid-${sn}`);
    /* not completed: one way on */
    const tc = await orderText(page, failCart.tok, '?e=1'), bc = page.locator('.order .panel a.btn');
    check(/not completed/.test(tc) && await bc.count() === 1 && (await bc.innerText()).trim() === 'Back to your cart' && await bc.getAttribute('href') === '/cart', `${L}: a cart not paid leads back to the cart, with one button`, tc);
    check(!await wide(page), `${L}: nothing wider than the screen`);
    await shot(page, `unpaid-cart-${sn}`);
    await bc.click(); await page.waitForURL(/\/cart$/); check(true, `${L}: the button opens the cart`);
    const t1 = await orderText(page, failOne.tok, '?e=1'), b1 = page.locator('.order .panel a.btn');
    check(/not completed/.test(t1) && await b1.count() === 1 && (await b1.innerText()).trim() === 'Back to the release' && await b1.getAttribute('href') === '/p/sh', `${L}: a single purchase not paid leads back to its release`, t1);
    await shot(page, `unpaid-release-${sn}`);
    await b1.click(); await page.waitForURL(/\/p\/sh$/); check(true, `${L}: the button opens the release`);
  });

  /* ---- with a mail service */
  await restart({ ...pp.vars, ...su.vars, ...MAILVARS });
  check((await (await fetch(site.front + '/api/site')).json()).settings.mail === true, 'with a mail service: the pages know it');
  const sent = await pay('shop/cart', { items: ITEMS, seen: 650 });
  check(await waitFor(async () => (await order(sent.tok)).mailed), 'the receipt goes out, and the order says so', JSON.stringify(await order(sent.tok)).slice(0, 200));
  check(mails.length === 1 && mails[0].to?.[0] === MAIL && mails[0].text.includes('/order/' + sent.tok), 'to the address typed, with the link', JSON.stringify(mails).slice(0, 200));
  await calm(); mailFail = true;
  const lost = await pay('shop/cart', { items: ITEMS, seen: 650 });
  check(await waitFor(async () => { const x = await order(lost.tok); return x.status === 'paid' && !x.mailing; }) && !(await order(lost.tok)).mailed, 'a receipt that could not be sent is not counted as sent');
  mailFail = false;
  await each(async (page, L, sn) => {
    await openBuy(page);
    const bw = await page.locator('.dlg.buy .consent').first().innerText();
    check(/also goes to your email address/.test(bw), `${L}: with mail, the Buy window says the link also goes by email`, bw);
    const lab = await page.locator('.dlg.buy .pay-mail span').first().textContent();
    check(lab === 'Your email, if you pay by card', `${L}: with mail, the email field keeps its label`, lab);
    const t = await orderText(page, sent.tok);
    check(/A receipt with this link went to b…@example\.com\./.test(t), `${L}: the order page says the receipt went to the buyer`, t);
    await shot(page, `mail-paid-${sn}`);
    const t2 = await orderText(page, lost.tok);
    check(/keep the link/.test(t2) && !/receipt/i.test(t2), `${L}: when sending failed, it says nothing of a receipt`, t2);
  });
} catch (e) { bad++; console.log('  FAIL', e.stack); }
finally { if (site) await site.stop(); pp.stop(); su.stop(); mailer.close(); rmSync(dir, { recursive: true, force: true }); }
console.log(`${n - bad} of ${n} passed`); process.exit(bad ? 1 : 0);
