/* Money in the admin: Prices with its bars, the four steps, Tips & donations, Sales and the Buy window, on a local site
   with made-up music and orders. PayPal is never asked for money: where the pages need a connected PayPal, its answer to
   "are the keys right?" is put in by this check.
   PLAYWRIGHT=<folder of playwright-core> node tools/upload_test/sell.mjs   (SHOTS=<folder> also saves pictures) */
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { startSite } from './site.mjs';

const pw = createRequire(import.meta.url)(process.env.PLAYWRIGHT ? resolve(process.env.PLAYWRIGHT) : 'playwright-core');
const dir = mkdtempSync(join(tmpdir(), 'mycel-sell-')), shots = process.env.SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
let n = 0, bad = 0;
const check = (ok, what, more = '') => { n++; if (!ok) bad++; console.log(ok ? '  ok  ' : '  FAIL', what, ok ? '' : more); };
const VARS = { vars: { PAYPAL_SANDBOX_CLIENT_ID: 'made-up-id', PAYPAL_SANDBOX_SECRET: 'made-up-secret', PAYPAL_CLIENT_ID: 'made-up-id', PAYPAL_SECRET: 'made-up-secret' } };
let site = await startSite(dir, VARS);
const run = q => { const r = spawnSync('npx', ['wrangler', 'd1', 'execute', 'DB', '--local', '--json', '--persist-to', site.state, '-c', 'wrangler.example.jsonc', '--command', q], { cwd: new URL('../..', import.meta.url).pathname, encoding: 'utf8' }); if (r.status) throw new Error(r.stderr || r.stdout); return JSON.parse(r.stdout)[0].results; };
const nb = s => s.replace(/ /g, ' ');
try {
  /* ---------- made-up music: every way the two prices can stand to each other, and enough releases for a long list */
  const T = (title, o = {}) => ({ title, sale: 'NULL', price: 'NULL', flac: 9, ...o }), many = names => names.split(',').map(t => T(t));
  const rels = [['ng', 'Night Garden', 'release', 199, '2026-05', many('Dew,Moth Hour,First Light')], ['pl', 'Paper Lanterns', 'release', 1299, '2025-11', many('Wick,Fold,Tallow,Crease,Ember Street,Low Flame,Thin Paper,Drift,Harbour Lights,String,Soot,Second Fold,Lull,Out')],
    ['gh', 'Glass Hours', 'release', 450, '2025-04', many('Pane,Sand,Half Past,Glass Hours')], ['fn', 'Field Notes', 'release', 249, '2024-09', [T('Gate'), T('Hedge', { sale: 0 }), T('Long Grass')]],
    ['lt', 'Low Tide', 'release', 99, '2024-06', [T('Low Tide')]], ['sw', 'Slow Weather', 'release', 'NULL', '2024-03', [T('Front', { price: 120 }), T('Haze', { flac: 0 })]], ['hs', 'Harbour Set', 'mix', 'NULL', '2023-08', [T('Harbour Set', { flac: 0 })]],
    ...Array.from({ length: 33 }, (_, i) => ['x' + i, `Sketchbook ${i + 1}`, 'release', 'NULL', `20${String(22 - i % 12).padStart(2, '0')}-01`, [T(`Sketch ${i + 1}`, { sale: i % 3 ? 'NULL' : 0 })]])];
  run(`INSERT INTO playlists(id,slug,title,kind,visibility,download,links,price,date,created,updated) VALUES ${rels.map(([id, t, k, p, d]) => `('${id}','${id}','${t}','${k}','public','off','[]',${p},'${d}',1,1)`).join()};`);
  run(`INSERT INTO tracks(id,title,links,duration,lossless,flac_size,mp3_size,sale,price,created,updated) VALUES ${rels.flatMap(r => r[5].map((t, i) => `('${r[0]}${i}','${t.title}','[]',200,${t.flac ? 1 : 0},${t.flac},9,${t.sale},${t.price},1,1)`)).join()};`);
  run(`INSERT INTO playlist_tracks(playlist_id,track_id,pos) VALUES ${rels.flatMap(r => r[5].map((t, i) => `('${r[0]}','${r[0]}${i}',${i})`)).join()};`);
  const day = d => Math.round(Date.now() / 1000) - d * 86400;
  const order = (tok, status, env, kind, pid, tid, title, tier, cents, email, country, d, fee, own = 0) => `('${tok}','${status}','${env}','${kind}',${pid ? `'${pid}'` : 'NULL'},${tid ? `'${tid}'` : 'NULL'},'${title}','${tier}',${cents},'EUR','{}',1,${day(d)},${day(d)},${day(d - 30)},'${email}','${country}',${fee},${own},'pp-${tok}')`;
  run(`INSERT INTO orders(token,status,env,kind,playlist_id,track_id,title,tier,cents,currency,dl,waiver,created,paid,expires,email,country,fee,own,paypal_id) VALUES ${[
    order('o1', 'paid', 'live', 'release', 'gh', null, 'Test Artist – Glass Hours', 'mp3', 450, 'lee@example.com', 'DE', 9, 'NULL'), order('o2', 'paid', 'live', 'release', 'pl', null, 'Test Artist – Paper Lanterns', 'lossless', 1399, 'kit@example.com', 'US', 6, 109),
    order('o3', 'paid', 'live', 'tip', null, null, 'Support for Test Artist', '', 500, 'sam@example.com', 'NL', 3, 54), order('o4', 'paid', 'live', 'track', 'ng', 'ng1', 'Test Artist – Moth Hour', 'lossless', 199, 'jo@example.com', 'DE', 2, 45),
    order('o5', 'paid', 'live', 'release', 'ng', null, 'Test Artist – Night Garden', 'mp3', 199, 'me@example.com', 'DE', 1, 45, 1), order('o6', 'void', 'live', 'track', 'lt', 'lt0', 'Test Artist – Low Tide', 'mp3', 99, 'ana@example.com', 'ES', 12, 42)].join()};`);
  const set = b => site.api('POST', '/api/admin/settings', b);
  const was99 = () => run("INSERT OR REPLACE INTO settings(k,v) VALUES('shop_track_price','99')");   // a price from before the lowest price of 1 €
  was99(); await set({ artist: 'Test Artist', shop: 'admin', legal_name: 'Vorname Nachname', legal_address: 'Straße 1\n12345 Musterstadt' });

  /* ---------- the server refuses what the pages would not send */
  console.log('\nsettings');
  for (const [b, why] of [[{ shop_lossless: '0' }, 'lossless for 0'], [{ shop_lossless: '-50' }, 'less than nothing'], [{ shop_lossless: 'free' }, 'a word'], [{ shop_lossless: '10001' }, 'more than 100 €'], [{ tip_title: 'x'.repeat(61) }, 'a headline of 61 characters'], [{ tip_text: 'x'.repeat(301) }, 'a text of 301 characters'],
    [{ tip_amounts: '50' }, 'a tip under 1 €'], [{ tip_amounts: '100,200,300,400' }, 'four amounts'], [{ tip_amounts: '100,abc' }, 'an amount that is no number'], [{ tip_amounts: '100001' }, 'a tip over 1000 €']]) {
    const r = await set(b); check(!r.ok && r.error, `refused: ${why}`, JSON.stringify(r)); }
  await set({ tip_amounts: '1000,200,200', shop_lossless: '150' });
  { const s = (await (await fetch(site.front + '/api/site')).json()).settings; check(s.tip_amounts === '200,1000' && s.shop_lossless === '150', 'amounts are kept small to large, each once; lossless takes an amount', s.tip_amounts + ' ' + s.shop_lossless); }
  const priceOf = async (q, who) => (await (await fetch(`${site.front}/api/p/ng`, { headers: { cookie: 'site_s=' + site.session } })).json()).shop;
  { const a = await priceOf(); check(a.whole.mp3 === 199 && a.whole.lossless === 349 && a.tracks.ng0.lossless === 249, 'the server’s prices follow it: 1,99 € and 3,49 €', JSON.stringify(a.whole)); }
  await set({ shop_lossless: 'extra', tip_amounts: '' });
  { const a = await priceOf(); check(a.whole.mp3 === 199 && a.whole.lossless === 299 && a.tracks.ng0.lossless === 199, 'and an untouched site charges 1,00 € more, as before', JSON.stringify(a.whole)); }

  for (const engine of ['webkit', 'chromium']) {
    const browser = await pw[engine].launch();
    for (const [sz, vp] of [['laptop', { width: 1280, height: 800 }], ['phone', { width: 390, height: 844 }]]) for (const theme of ['dark', 'light']) {
      const at = `${engine} ${sz} ${theme}`; console.log('\n' + at);
      was99(); await set({ shop: 'admin', shop_env: 'live', shop_lossless: 'extra', shop_tax_note: '', tip_after: '5', tip_title: '', tip_text: '', tip_amounts: '', donation_url: 'https://ko-fi.com/test-artist', donation_note: 'Pay what you like, then take the download.' });
      run("UPDATE playlists SET price=199 WHERE id='ng'; UPDATE tracks SET sale=0 WHERE id='fn1';");
      const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 2, hasTouch: sz === 'phone' });
      await ctx.addInitScript(t => { try { localStorage.setItem('site.theme', JSON.stringify(t)); } catch {} }, theme);
      await ctx.addCookies([{ name: 'site_s', value: site.session, url: site.front, httpOnly: true, sameSite: 'Lax' }]);
      const page = await ctx.newPage(), errs = []; page.on('pageerror', e => errs.push(String(e)));
      let keys = 'missing';   // what "PayPal" says about the live keys; mail as on a finished site
      await page.route('**/api/admin/shop', async r => { const a = await r.fetch(), d = await a.json(); d.ready.keys.live = keys; d.ready.live = keys === 'ok'; d.ready.mail = true; await r.fulfill({ response: a, json: d }); });
      const press = l => l.evaluate(b => b.click()), wait = ms => page.waitForTimeout(ms), text = async l => nb(await l.innerText());
      const shot = async name => { if (shots) await page.screenshot({ path: join(shots, `${engine}-${sz}-${theme}-${name}.png`), fullPage: true }); };
      const tidy = async what => { const r = await page.evaluate(() => { const hits = [], w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); for (let x; (x = w.nextNode());) if (/^(0|true|false|null|undefined|NaN)$|\bNaN\b|undefined|\[object/.test(x.data.trim()) && !x.parentElement.closest('script')) hits.push(x.data.trim());
          const out = [...document.querySelectorAll('.adm-pg *')].filter(e => { const b = e.getBoundingClientRect(); return b.width && b.right > innerWidth + 1 && !e.closest('.tip-scene, .cols'); }).slice(0, 3).map(e => e.className || e.tagName); return { hits, out, wide: document.documentElement.scrollWidth - innerWidth }; });
        check(!r.hits.length && !r.out.length && r.wide <= 0, `${what}: nothing wider than the screen, no stray words`, JSON.stringify(r)); await shot(what); };
      const ask = async () => { await press(page.locator('[data-sell="check"]')); await page.waitForFunction(() => !document.querySelector('[data-sell=check]:disabled'), null, { timeout: 15000 }); await wait(200); };
      const rel = id => page.locator(`.rel[data-id="${id}"]`), step = async i => { await press(page.locator(`.sell-stop[data-step="${i}"]`)); await wait(250); };

      /* ---------- Prices */
      await page.goto(site.front + '/admin/shop'); await page.waitForSelector('.sell-path'); await step(0);
      check(await page.locator('.rel').count() === 12 && /Show the other 28 releases/.test(await text(page.locator('.rel-more'))), 'Prices: forty releases, twelve shown, the rest behind a button');
      const say = async id => text(rel(id).locator('.rel-say'));
      check(/^0,98 € less for a buyer who takes all 3$/.test(await say('ng')) && /^0,87 € less for a buyer who takes all 14$/.test(await say('pl')), 'Prices: the saving stands under the bars', await say('ng') + ' | ' + await say('pl'));
      check(/^0,54 € more than its tracks one by one$/.test(await say('gh')) && /One track, one price/.test(await say('lt')), 'Prices: a release dearer than its tracks says so; one track, one price', await say('gh') + ' | ' + await say('lt'));
      { const b = await rel('fn').locator('.rel-bar > b').allInnerTexts(); check(nb(b[0]) === '1,98 €' && /Not sold whole: “Hedge” is not for sale/.test(await say('fn')) && await rel('fn').locator('.segs').first().locator('i').count() === 2, 'Prices: a track that is not for sale does not count into “one by one”', nb(b.join()) + ' ' + await say('fn')); }
      check(/^2 tracks, sold one by one$/.test(await say('sw')) && /A mix is not for sale until/.test(await say('hs')), 'Prices: tracks only, and a mix', await say('sw') + ' | ' + await say('hs'));
      { const w = await rel('ng').evaluate(e => { const s = [...e.querySelectorAll('.rel-track > *')].map(x => x.getBoundingClientRect().width); return [s[0], s[1], s[2]]; }); check(Math.abs(w[0] - (w[1] + w[2])) < 1.5 && Math.abs(w[1] / w[0] - 199 / 297) < .01, 'Prices: the bars have the lengths of the prices, the gap is the saving', w.join()); }
      { const f = await page.evaluate(() => { const s = [...document.querySelectorAll('.sell-stop')].map(e => parseFloat(getComputedStyle(e.querySelector('b')).fontSize)); return [...new Set(s)]; }); check(f.length === 1 && f[0] === 16, 'the path: a finished step is as large as the others, 16 px', f.join()); }
      { const x = await page.locator('.rel').evaluateAll(es => { const r = (e, q) => Math.round(e.querySelector(q)?.getBoundingClientRect().right || 0); return [...new Set(es.filter(e => e.querySelector('.rel-bar')).map(e => r(e, '.rel-bar > b') + '/' + r(e, '.rel-price input')))]; }); check(x.length === 1, 'Prices: amounts and price fields stand in one column down the page', x.join(' ')); }
      await press(rel('ng').locator('.rel-tog')); await press(rel('fn').locator('.rel-tog')); await press(rel('gh').locator('.rel-tog')); await wait(150);
      { const s = await text(rel('ng').locator('.rel-sum')); check(/3 tracks one by one\s+2,97 €\s+The whole release\s+1,99 €\s+A buyer saves \(33 %\)\s+0,98 €/.test(s) && /You keep about 1,54 € of the release/.test(s) && /3 payments with 3 fees: you keep about 1,71 €/.test(s), 'a release opens to a written sum, with what is left of both ways', s); }
      { const s = await text(rel('fn').locator('.rel-sum')); check(/2 of 3 tracks one by one\s+1,98 €/.test(s) && /not sold whole/.test(s) && !/A buyer saves/.test(s), 'the sum too leaves out the track that is not for sale, and names no saving', s); }
      await tidy('prices');
      { // typed, seen at once; left, saved; the same one place
        const pin = rel('ng').locator('.rel-price input'); await pin.fill('3,50'); check(/0,53 € more/.test(await say('ng')), 'Prices: the bars follow while a price is typed', await say('ng'));
        await pin.blur(); await wait(500); check(run("SELECT price FROM playlists WHERE id='ng'")[0].price === 350 && await pin.inputValue() === '3,50' && /0,53 €/.test(await text(rel('ng').locator('.rel-sum'))), 'and leaving the field saves it');
        await pin.fill('1,99'); await pin.blur(); await wait(400); }
      { await press(rel('fn').locator('.trk:not(.trk-h) input[type=checkbox]').nth(1)); await wait(700); if (await page.locator('#modal button', { hasText: 'Offer it anyway' }).count()) { await press(page.locator('#modal button', { hasText: 'Offer it anyway' })); await wait(600); }
        check(/0,48 € less for a buyer who takes all 3/.test(await say('fn')) && /On sale/i.test(await text(rel('fn').locator('.rel-tag'))), 'ticking the missing track sells the release whole, and the saving counts it', await say('fn')); }
      { // lossless: the same, or any amount
        const row = () => page.locator('[data-keep="default"] .sell-fee tr').allInnerTexts().then(x => x.map(nb));
        check((await row()).length === 3 && /Lossless \+ MP3\s+1,99 €/.test((await row())[2]), 'lossless costs 1,00 € more until it is changed', (await row()).join(' | '));
        const ll = page.locator('[data-set="shop_lossless"]'); await ll.fill('2,5'); check(/3,49 €/.test((await row())[2]), 'the table follows while the amount is typed', (await row()).join(' | '));
        await ll.blur(); await wait(500); check(run("SELECT v FROM settings WHERE k='shop_lossless'")[0].v === '250' && await ll.inputValue() === '2,50' && (await priceOf()).whole.lossless === 449, 'and an amount of the artist’s own is what the server charges');
        await press(page.locator('[data-ll="same"]')); await wait(500); check(run("SELECT v FROM settings WHERE k='shop_lossless'")[0].v === 'same' && !await ll.isVisible() && (await row()).length === 2 && (await priceOf()).whole.lossless === 199, '“The same as MP3” is saved at once', (await row()).join(' | '));
        await press(page.locator('[data-ll="more"]')); await ll.fill('1'); await ll.blur(); await wait(600); check(run("SELECT v FROM settings WHERE k='shop_lossless'")[0].v === 'extra', 'back at 1,00 € it is the standard again');
        await ll.fill(''); await ll.blur(); await wait(400); check(await ll.inputValue() === '1,00', 'an empty amount is refused and the old one comes back', await ll.inputValue()); }
      { await page.locator('.shop-bar input').fill('low flame'); await wait(150); check(await page.locator('.rel').count() === 1 && await rel('pl').count() === 1, 'the search finds a release by one of its tracks');
        await page.locator('.shop-bar input').fill('sketch 33'); await wait(150); check(await page.locator('.rel').count() === 1, 'and also one that was behind the button'); await page.locator('.shop-bar input').fill('');
        await press(page.locator('.shop-bar .dd')); await press(page.locator('[role=option]', { hasText: 'Worth a look' })); await wait(150); const l = await page.locator('.rel').evaluateAll(es => es.map(e => e.dataset.id)); check(l.join() === 'gh', '“Worth a look” shows the release whose price is above its tracks', l.join());
        await press(page.locator('.shop-bar .dd')); await press(page.locator('[role=option]', { hasText: 'All releases' })); }

      /* ---------- Try it, PayPal in three parts, Open */
      await step(1); await tidy('try');
      await step(2); await press(page.locator('[data-pay-pick=paypal]')); await wait(200);
      { const g = () => page.locator('.sell-grp').evaluateAll(es => es.map(e => [e.classList.contains('now'), e.querySelectorAll('ol.steps > li').length].join(':')).join(' '));
        check(await g() === 'true:4 false:0 false:0', 'PayPal: three parts, the first open with its four steps', await g()); await tidy('paypal-1');
        await press(page.locator('.sell-gb .btn.solid')); await wait(150); check(await g() === 'false:0 true:6 false:0', 'the second part follows, with six steps', await g());
        check((await page.locator('.sell-gb .sell-copy code').allInnerTexts()).join() === 'PAYPAL_CLIENT_ID,PAYPAL_SECRET', 'both names stand there to be copied'); await tidy('paypal-2');
        await press(page.locator('.sell-gb > .btn.solid')); await wait(150); check(/Nothing is paid/.test(await text(page.locator('.sell-gb'))), 'the third asks PayPal, and says that nothing is paid');
        await ask(); check(/does not have both keys yet/.test(await text(page.locator('.sell-gb'))), 'without keys it says that the site does not have them yet', await text(page.locator('.adm-pg')));
        keys = 'rejected (these are sandbox keys)'; await ask(); check(/does not accept these keys\. These are sandbox keys\. Copy both again/.test(await text(page.locator('.sell-gb'))), 'refused keys: PayPal’s reason and what to do', await text(page.locator('.adm-pg'))); await tidy('paypal-refused');
        keys = 'ok'; await ask(); check(/PayPal is connected/.test(await text(page.locator('.sec-top h2').first())) && !await page.locator('.sell-grp').count() && /Connected/.test(await text(page.locator('.sell-stop[data-step="2"]'))), 'accepted: the parts are gone and the path ticks the step off'); await tidy('paypal-ok'); }
      await step(3);
      { const c = await page.locator('.sell-card').evaluateAll(es => es.map(e => e.querySelector('b').textContent + (e.classList.contains('on') ? '*' : '') + (e.classList.contains('wait') ? '?' : ''))); check(c.join() === 'Nobody,Only you*,Everyone' && /Ready to open/.test(await text(page.locator('.sell-h'))), 'Open: who can buy, as three cards', c.join());
        const tax = page.locator('[data-set="shop_tax_note"]'); check(/Your tax line will stand here/.test(await text(page.locator('.sell-paper'))), 'the receipt shows where the tax line will stand'); await tax.fill('<b>Steuer</b> 19 %'); check(/<b>Steuer<\/b> 19 %/.test(await text(page.locator('.sell-paper'))) && !await page.locator('.sell-paper .sell-tax b').count(), 'and what is typed, as plain text');
        await press(page.locator('button', { hasText: 'small business line' })); await wait(400); check(/§ 19 UStG/.test(run("SELECT v FROM settings WHERE k='shop_tax_note'")[0].v), 'the small business line is one press');
        const home = page.locator('[data-set="shop_home_buy"]'); await press(home); await wait(400); check(run("SELECT v FROM settings WHERE k='shop_home_buy'")[0].v === 'on', 'prices on the home page are a tick'); await press(home); await wait(400); check(run("SELECT v FROM settings WHERE k='shop_home_buy'")[0].v === 'off', 'and off again'); await tidy('open'); }

      /* ---------- Tips & donations */
      await page.goto(site.front + '/admin/donations'); await page.waitForSelector('.tip-live .tip'); await wait(300);
      { const card = page.locator('.tip-live .tip'); check(/Enjoying the music\?/.test(await text(card)) && /No streaming service takes a cut here/.test(await text(card)) && /3 €\s+5 €\s+10 €/.test(await text(card)), 'Tips: a site that wrote nothing has today’s words and amounts', await text(card)); await tidy('tips');
        const title = page.locator('[data-set="tip_title"]'), words = page.locator('[data-set="tip_text"]'), amt = page.locator('[data-set="tip_amounts"]');
        await title.fill('<img src=x onerror=alert(1)> Hello'); await words.fill('Strings & <b>tape</b>'); check(await card.locator('img, p b').count() === 0 && /<img src=x/.test(await text(card)) && /<b>tape<\/b>/.test(await text(card)), 'the card follows the words, as plain text'); await words.blur(); await wait(500);
        await amt.nth(0).fill('20'); await amt.nth(0).blur(); await wait(500); check(run("SELECT v FROM settings WHERE k='tip_amounts'")[0].v === '500,1000,2000' && (await amt.evaluateAll(es => es.map(e => e.value))).join() === '5,10,20', 'amounts are put in order', (await amt.evaluateAll(es => es.map(e => e.value))).join());
        await amt.nth(0).fill('0,50'); await amt.nth(0).blur(); await wait(400); check(await amt.nth(0).inputValue() === '5', 'an amount under 1 € is refused');
        await page.evaluate(() => showTip()); const real = page.locator('#tip'); check(/<img src=x/.test(await text(real)) && await real.locator('img').count() === 0 && /5 €\s+10 €\s+20 €/.test(await text(real)) && await real.locator('.x svg').count() === 1, 'the real card carries the artist’s words as plain text, with a drawn ×', await text(real)); await real.locator('.x').evaluate(b => b.click());
        await title.fill(''); await title.blur(); await wait(500); check(await title.inputValue() === 'Enjoying the music?' && run("SELECT v FROM settings WHERE k='tip_title'")[0].v === '', 'emptied, the headline is the standard one again');
        const sw = page.locator('.tip-sw input'); await press(sw); await wait(400); check(run("SELECT v FROM settings WHERE k='tip_after'")[0].v === '' && !await card.count() && /Never: switched off/i.test(await text(page.locator('.kinds'))), 'switched off: nobody is asked, and the page says so'); await press(sw); await wait(400); check(run("SELECT v FROM settings WHERE k='tip_after'")[0].v === '5', 'and on again, after the same number of plays');
        await press(page.locator('.tip-act button', { hasText: 'Play it' })); await wait(60); check(!await card.count(), '“Play it” starts without the card'); await wait(2600); check(await card.count() === 1 && await page.locator('.dots .on').count() === 5, 'and shows it after the last play');
        const url = page.locator('[data-set="donation_url"]'); await url.fill('paypal.me/testartist'); check(/Opens PayPal in a new tab/.test(await text(page.locator('.give-hint'))), 'Donations: the page says where the link leads'); await url.blur(); await wait(500); check(run("SELECT v FROM settings WHERE k='donation_url'")[0].v === 'https://paypal.me/testartist', 'a link without https:// gets it');
        await url.fill('javascript:alert(1)'); await url.blur(); await wait(400); check(run("SELECT v FROM settings WHERE k='donation_url'")[0].v === 'https://paypal.me/testartist', 'and something that is no web link is refused'); }

      /* ---------- Sales */
      await page.evaluate(() => { delete S.salesScope; delete S.salesShow; }); await page.goto(site.front + '/admin/sales'); await page.waitForSelector('.ord:not(.ord-h)'); await wait(300);
      { const b = await text(page.locator('.sell-bal')); check(/Buyers paid\s+25,48 €\s+−\s+PayPal kept\s+about 2,60 €\s+=\s+You got\s+about 22,88 €/i.test(b), 'Sales: paid less PayPal’s fee is what you got; one estimate makes it “about”', b);
        const rows = (await page.locator('.ord:not(.ord-h)').evaluateAll(es => es.map(e => [...e.querySelectorAll('.r')].map(x => x.textContent).join('|')))).map(nb); check(rows.join(' ; ') === '1,99 €|0,45 €|1,54 € ; 5,00 €|0,54 €|4,46 € ; 13,99 €|1,09 €|12,90 € ; 4,50 €|about 0,52 €|about 3,98 €', 'each order: PayPal’s own figure where there is one, else “about”', rows.join(' ; '));
        check(await page.locator('.chart').count() === 1 && await page.locator('.rank').count() === 3 && await page.locator('.tile').count() === 4, 'the chart, the best sellers and the figures are still there'); await tidy('sales');
        const acts = async i => { await press(page.locator('.ord-act').nth(i)); await wait(120); const t = await page.locator('.dd-l[class] [role=menuitem] b').allInnerTexts(); if (i === 0) await shot('sales-menu'); await page.keyboard.press('Escape'); return t.join(); };
        const a = await acts(0), tip = await acts(1); check(a === 'Open the order,Send the link again,Renew the download,It was my own test,Close the download…' && tip === 'Open the order,Send the receipt again,It was my own test', 'one list of actions, with what applies to the order', a + ' | ' + tip);
        const gone = await page.evaluate(() => !document.querySelector('.ords .btn')); check(gone, 'no row of buttons is left'); }

      /* ---------- the Buy window, on what was tapped */
      await page.goto(site.front + '/p/ng'); await page.waitForSelector('.row .buy-t'); await wait(300);
      { const dlg = page.locator('.dlg.buy'), pay = () => text(dlg.locator('.dlg-btns .solid')), sel = () => dlg.locator('input[type=radio]:checked').getAttribute('value');
        await press(page.locator('.row .buy-t').nth(1)); await wait(300); check(await text(page.locator('.row .buy-t').nth(1)) === '0,99 €' && await pay() === 'Pay 0,99 € with PayPal' && await sel() === 'mp3' && /Moth Hour/.test(await text(dlg.locator('.buy-what'))), 'Buy: a track’s price opens the window on that track and that price', await pay()); await shot('buy-track');
        await press(dlg.locator('input[value=lossless]')); check(await pay() === 'Pay 1,99 € with PayPal', 'lossless is the second card', await pay());
        await press(dlg.locator('.dd')); await press(page.locator('[role=option]').first()); await wait(150); check(await pay() === 'Pay 2,99 € with PayPal' && /Night Garden\s+3 tracks/.test(await text(dlg.locator('.buy-what'))), 'the whole release keeps the chosen format', await pay());
        await dlg.locator('input.price').fill('1'); check(/2,99 € is the lowest price/.test(await text(dlg)), 'a price below ours is said at once'); await dlg.locator('input.price').fill('5'); check(await pay() === 'Pay 5,00 € with PayPal', 'more is welcome, and the button says the sum'); await page.keyboard.press('Escape'); await wait(200);
        await press(page.locator('.actions .btn', { hasText: 'Buy ·' })); await wait(250); check(await pay() === 'Pay 1,99 € with PayPal' && await sel() === 'mp3', 'the release’s button opens on the release and its price', await pay()); await shot('buy'); const w = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth); check(w <= 0, 'Buy: fits the width');
        if (sz === 'laptop') { const o = await page.evaluate(() => { let e = document.querySelector('.dlg.buy'), m = 0; for (; e; e = e.parentElement) if (/auto|scroll/.test(getComputedStyle(e).overflowY)) m = Math.max(m, e.scrollHeight - e.clientHeight); return m; }); check(o <= 0, 'Buy: at 1280 × 800 the window needs no scrolling', String(o)); } await page.keyboard.press('Escape'); }
      await page.goto(site.front + '/p/sw'); await page.waitForSelector('.row .buy-t'); await wait(200); await press(page.locator('.actions .btn', { hasText: 'Buy tracks' })); await wait(250); check(await text(page.locator('.dlg.buy .dlg-btns .solid')) === 'Pay 0,99 € with PayPal' && /Haze/.test(await text(page.locator('.buy-what'))) && await page.locator('.buy-fmt').count() === 1, 'tracks only: it opens on the cheapest; a track without lossless has one card');
      check(!errs.length, `${at}: no errors in the page`, errs.slice(0, 3).join(' | '));
      await ctx.close();
    }
    await browser.close();
  }
  /* a site from before orders kept PayPal's fee (migration 13): its orders stay as they are, with the fee empty */
  console.log('\nan update on a site that has orders');
  run("ALTER TABLE orders DROP COLUMN fee"); run("UPDATE settings SET v='12' WHERE k='schema'");
  const all = () => JSON.stringify(run('SELECT * FROM orders ORDER BY token').map(({ fee, ...o }) => o)), was = all();
  await site.stop(); await new Promise(r => setTimeout(r, 1500)); site = await startSite(dir, VARS);
  check(run('SELECT COUNT(*) n FROM orders WHERE fee IS NULL')[0].n === 6 && all() === was, 'every order is as it was, its fee empty');
  { const d = await site.api('GET', '/api/admin/shop'); check(d.orders.length === 6 && d.orders.every(o => o.fee == null), 'and Sales gets them without a fee, so it says “about”', JSON.stringify(d.orders[0])); }
} finally { site.stop(); rmSync(dir, { recursive: true, force: true }); }
console.log(`\n${n - bad} of ${n} checks passed`);
process.exit(bad ? 1 : 0);
