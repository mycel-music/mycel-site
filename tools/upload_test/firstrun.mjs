/* A site as the Deploy to Cloudflare button makes it: the committed wrangler.jsonc, an empty database and one secret.
     PLAYWRIGHT=<folder of playwright-core> node tools/upload_test/firstrun.mjs [engine]
   Checks that it calls itself "My music", that the admin password is the only thing it needs, that it makes its own signing
   secret and sync key on the first request and keeps them (across a restart; never in a page, a setting or a backup), that
   the sync key can be read and replaced only from the owner's browser, that the main address fills itself on the first
   visit through an own domain and can be changed, that secrets set in Cloudflare still win, and what a site without a
   password says. Then the two admin pages in WebKit and Chromium. Needs wrangler and playwright-core with its browsers. */
import http from 'node:http';
import { mkdtempSync, mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { startSite, root } from './site.mjs';

const VERSION = JSON.parse(readFileSync(join(root, 'updates.json'), 'utf8')).versions[0].version;   // the version this code is (B2)
const pw = createRequire(import.meta.url)(process.env.PLAYWRIGHT ? resolve(process.env.PLAYWRIGHT) : 'playwright-core');
const only = process.argv[2], engines = ['webkit', 'chromium'].filter(e => !only || e === only);
const dir = mkdtempSync(join(tmpdir(), 'mycel-firstrun-')), shots = process.env.SHOTS && resolve(process.env.SHOTS);
if (shots) mkdirSync(shots, { recursive: true });
let bad = 0, count = 0, site;
const check = (ok, name, note = '') => { count++; if (!ok) bad++; console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${note ? `  (${note})` : ''}`); return !!ok; };
const BUTTON = { config: 'wrangler.jsonc', secrets: ['ADMIN_PASSWORD'] };

/* a request as a person's browser, the laptop tool or a stranger would send it; host: the name the site was opened under */
const ask = (path, o = {}) => new Promise((done, fail) => {
  const body = o.body && JSON.stringify(o.body);
  const q = http.request({ host: 'localhost', port: site.port, path, method: o.method || (body ? 'POST' : 'GET'),
    headers: { ...(o.host && { host: o.host }), ...(o.xsite !== false && { 'x-site': '1' }), ...(o.session && { cookie: 'site_s=' + o.session }), ...(o.key && { authorization: 'Bearer ' + o.key }),
      ...(body && { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) }), ...o.headers } }, r => {
    const parts = []; r.on('data', b => parts.push(b));
    r.on('end', () => { const text = Buffer.concat(parts).toString(); let json = null; try { json = JSON.parse(text); } catch {} done({ status: r.statusCode, text, json, headers: r.headers }); });
  });
  q.on('error', fail); q.end(body);
});
const own = (path, o = {}) => ask(path, { session: site.session, ...o });
const settings = async () => (await ask('/api/site')).json.settings;
const canon = async host => /<link rel="canonical" href="([^"]*)"/.exec((await ask('/', { host })).text)?.[1];

try {
  /* ---------------------------------------------------------------- the config the button reads */
  console.log('\nthe files the button reads');
  const cfg = readFileSync(join(root, 'wrangler.jsonc'), 'utf8').replace(/^\s*\/\/.*$/gm, ''), conf = JSON.parse(cfg);
  check(!conf.vars && !conf.routes && !/ARTIST|TAGLINE|SITE_URL/.test(cfg), 'wrangler.jsonc: no vars, no names, no routes');
  check(conf.d1_databases?.[0]?.binding === 'DB' && conf.r2_buckets?.[0]?.binding === 'BUCKET' && conf.workers_dev === true, 'wrangler.jsonc: one database, one bucket, a workers.dev address');
  const ex = readFileSync(join(root, '.dev.vars.example'), 'utf8').split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('#'));
  check(ex.length === 1 && ex[0] === 'ADMIN_PASSWORD=', '.dev.vars.example asks for one thing, ADMIN_PASSWORD, and suggests no value', ex.join(' | '));
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  check(Object.keys(pkg.cloudflare?.bindings || {}).join() === 'ADMIN_PASSWORD' && pkg.scripts.deploy === 'node tools/update/deploy.mjs', 'package.json: one described secret, and the deploy command (wrangler, with the stamp B2 needs)');

  /* ---------------------------------------------------------------- the first start */
  console.log('\na new site: one secret, an empty database');
  site = await startSite(dir, BUTTON);
  let s = await settings();
  check(s.artist === 'My music' && s.tagline === '', 'it calls itself “My music”, with no tagline', `${s.artist} / ${s.tagline}`);
  const first = (await ask('/')).text;
  check(/<title>My music<\/title>/.test(first) && /property="og:title" content="My music"/.test(first) && !/<p><\/p>/.test(first), 'the page’s title is “My music”, with no dash left over from the missing tagline', /<title>[^<]*<\/title>/.exec(first)?.[0]);
  check((await ask('/api/login', { body: { password: 'wrong' } })).status === 401 && !!site.session, 'the admin password signs in, a wrong one does not');
  const keys = Object.fromEntries(site.sql('SELECT k, v FROM site_keys').map(r => [r.k, r.v]));
  check(Object.keys(keys).sort().join() === 'secret,sync' && keys.secret.length >= 40 && keys.sync.length >= 40 && keys.secret !== keys.sync, 'the site made a signing secret and a sync key (each 40 characters or more)', Object.keys(keys).join());
  const shown = await own('/api/admin/synckey');
  check(shown.json?.key === keys.sync, 'Admin shows the sync key to the signed-in owner');
  check((await ask('/api/tool/known', { key: keys.sync, xsite: false })).status === 200, 'the laptop tool gets in with that key');
  check((await ask('/api/tool/known', { key: keys.secret, xsite: false })).status === 401 && (await ask('/api/tool/known', { key: 'nonsense', xsite: false })).status === 401 && (await ask('/api/tool/known', { key: 'dev-only-secret', xsite: false })).status === 401,
    'not with the signing secret, a made-up key or the old stand-in');
  const refused = [await ask('/api/admin/synckey', { key: keys.sync }), await own('/api/admin/synckey', { key: keys.sync }), await own('/api/admin/synckey', { xsite: false }), await ask('/api/admin/synckey'),
    await own('/api/admin/synckey', { headers: { 'sec-fetch-site': 'cross-site' } }), await ask('/api/admin/synckey', { key: keys.sync, method: 'POST', body: {} })];
  check(refused.every(r => r.status === 403 || r.status === 401) && refused.every(r => !r.text.includes(keys.sync)), 'the key cannot be read or replaced with a key, without X-Site, from another site or signed out', refused.map(r => r.status).join());
  const everywhere = [await ask('/api/site'), await own('/api/site'), await own('/api/admin/all'), await own('/api/admin/backup'), await ask('/api/admin/backup', { key: keys.sync, xsite: false }), await ask('/')];
  check(everywhere.every(r => r.status === 200) && everywhere.every(r => !r.text.includes(keys.sync) && !r.text.includes(keys.secret)), 'neither key is in the page, the settings, the admin’s data or a backup');
  const stats = (await own('/api/admin/statslink')).json.url;
  check(/\/mcp\/[0-9a-f]{40}$/.test(stats) && (await ask(new URL(stats).pathname, { body: { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }, xsite: false })).status === 200, 'an address signed with the site’s own secret works (the stats link)', stats.replace(/[0-9a-f]{36}$/, '…'));

  /* ---------------------------------------------------------------- the keys stay */
  console.log('\nafter a restart');
  await site.stop();
  site = await startSite(dir, BUTTON);
  const again = Object.fromEntries(site.sql('SELECT k, v FROM site_keys').map(r => [r.k, r.v]));
  check(again.secret === keys.secret && again.sync === keys.sync, 'both keys are the same as before');
  check((await own('/api/admin/statslink')).json.url === stats, 'the stats link is the same, so signed addresses keep working');

  console.log('\na new sync key');
  const fresh = (await own('/api/admin/synckey', { body: {} })).json?.key;
  check(fresh && fresh !== keys.sync && fresh.length >= 40, 'the owner makes a new one');
  check((await ask('/api/tool/known', { key: keys.sync, xsite: false })).status === 401 && (await ask('/api/tool/known', { key: fresh, xsite: false })).status === 200, 'the old key is refused at once, the new one gets in');
  check(site.sql("SELECT v FROM site_keys WHERE k='secret'")[0].v === keys.secret, 'the signing secret did not change');

  /* ---------------------------------------------------------------- "I am a Mycel site", for the setup guide */
  console.log('\nthe answer other pages may read');
  const hello = await ask('/.well-known/mycel', { xsite: false, headers: { origin: 'https://mycelhub.com' } });
  check(hello.status === 200 && hello.json?.mycel === 1 && hello.json.name === (await settings()).artist && hello.json.version === VERSION && Object.keys(hello.json).length === 3, 'it says “a Mycel site”, its name and the version, nothing more', hello.text);
  check(hello.headers['access-control-allow-origin'] === '*' && !hello.headers['set-cookie'], 'any page may read it; it sets no cookie');
  check(!hello.text.includes(keys.sync) && !hello.text.includes(keys.secret) && JSON.stringify(Object.keys((await own('/.well-known/mycel')).json)) === '["mycel","name","version"]', 'the signed-in owner gets the same three things');
  check((await ask('/.well-known/mycel', { method: 'POST', body: {} })).status !== 200, 'it only answers a plain GET');
  check(!(await ask('/api/site', { xsite: false, headers: { origin: 'https://mycelhub.com' } })).headers['access-control-allow-origin'], 'the site’s own data still allows no other page');

  /* ---------------------------------------------------------------- the main address */
  console.log('\nthe main address');
  await ask('/', { host: 'my-music-site.someone.workers.dev' }); await ask('/', { host: 'localhost:8787' }); await ask('/', { host: '192.168.1.20' }); await ask('/', { host: 'studio.local' });
  check((await settings()).site_url === '', 'visits through workers.dev, localhost, a number or a .local name leave it empty');
  check((await canon('my-music-site.someone.workers.dev') || '').replace(/^https?:/, '') === '//my-music-site.someone.workers.dev/', 'until then each address names itself', await canon('my-music-site.someone.workers.dev'));
  await ask('/api/site', { host: 'music.example.com', method: 'POST', body: {} }).catch(() => {});
  check((await settings()).site_url === '', 'a request that is not a visit (POST) does not fill it');
  await ask('/', { host: 'music.example.com' });
  check((await settings()).site_url === 'https://music.example.com', 'the first visit through an own domain fills it', (await settings()).site_url);
  await ask('/', { host: 'second.example.org' });
  check((await settings()).site_url === 'https://music.example.com', 'a later visit through another domain does not change it');
  check(await canon('music.example.com') === 'https://music.example.com/' && !await canon('my-music-site.someone.workers.dev'), 'only the own domain is now named as the address to index');
  check(/noindex/.test((await ask('/', { host: 'my-music-site.someone.workers.dev' })).text) && !/noindex/.test((await ask('/', { host: 'music.example.com' })).text), 'the workers.dev pages are marked noindex, the own domain’s are not');
  const a = (await own('/api/admin/all')).json.address;
  check(a && a.main === 'https://music.example.com' && a.fixed === false, 'Admin is told the main address', JSON.stringify(a));
  const set = v => own('/api/admin/settings', { body: { site_url: v } });
  check((await set('second.example.org')).status === 200 && (await settings()).site_url === 'https://second.example.org', 'the owner changes it by typing a name', (await settings()).site_url);
  check((await set('HTTP://Third.Example.org/some/page?x=1')).status === 200 && (await settings()).site_url === 'https://third.example.org', 'a pasted link is cut down to https and the name', (await settings()).site_url);
  const wrong = [await set('not an address'), await set('nodots'), await set('https://user:pw@example.com')];
  check(wrong.every(r => r.status === 400) && (await settings()).site_url === 'https://third.example.org', 'something that is not an address is refused and nothing changes', wrong.map(r => r.status).join());
  check((await ask('/api/admin/settings', { body: { site_url: 'evil.example.com' } })).status === 401, 'only the owner can change it');
  await set('');
  check((await settings()).site_url === '', 'emptied, it is empty');
  await ask('/', { host: 'music.example.com' });
  check((await settings()).site_url === 'https://music.example.com', 'and fills itself again on the next visit through the own domain');

  /* ---------------------------------------------------------------- the two admin pages */
  for (const engine of engines) {
    console.log(`\n${engine}: Set-up → Domain, Password & sync key`);
    const browser = await pw[engine].launch(engine === 'chromium' ? { channel: 'chromium' } : {});
    try {
      for (const [sz, viewport] of Object.entries({ laptop: { width: 1280, height: 800 }, phone: { width: 390, height: 844 } })) for (const theme of sz === 'laptop' ? ['light', 'dark'] : ['light']) {
        const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2, hasTouch: sz === 'phone', permissions: engine === 'chromium' ? ['clipboard-read', 'clipboard-write'] : [] });
        await ctx.addInitScript(t => { try { localStorage.setItem('site.theme', JSON.stringify(t)); } catch {} }, theme);
        const page = await ctx.newPage(), errs = [];
        page.on('pageerror', e => errs.push(String(e))); page.on('console', m => m.type() === 'error' && errs.push(m.text()));
        const tag = `${sz}, ${theme}`;
        if (sz === 'laptop' && theme === 'light') {   // the way in, as a person
          await page.goto(site.base + '/admin'); await page.waitForTimeout(800);
          { const u = page.locator('form input[autocomplete=username]'), sent = page.waitForRequest('**/api/login'), box = await u.boundingBox();
            check(await u.inputValue() === 'admin' && box.x + box.width <= 0 && await page.locator('form label').count() === 1, 'a password manager finds the user name “admin”; nobody sees it, and only the password is asked for', JSON.stringify(box));
            await page.locator('input[type=password]').focus(); await page.keyboard.press('Shift+Tab'); check(!await u.evaluate(e => e === document.activeElement), 'and the Tab key passes it by');
            globalThis.sentLogin = sent.then(r => r.postData()); }
          await page.locator('input[type=password]').fill('wrong-password'); await page.getByRole('button', { name: 'Log in' }).click(); await page.waitForTimeout(1500);
          check(await page.locator('.msg.err').textContent() === 'Wrong password.', 'a wrong password: “Wrong password.”');
          check(await globalThis.sentLogin === '{"password":"wrong-password"}', 'what is sent is the password alone', await globalThis.sentLogin);
          errs.length = 0;   // the refused sign-in is a 401 in the console
          await page.locator('input[type=password]').fill(site.secrets.ADMIN_PASSWORD); await page.getByRole('button', { name: 'Log in' }).click(); await page.waitForTimeout(1500);
          check(await page.locator('.adm-item').count() > 20, 'the admin password opens Admin');
          check(await page.title() === 'Admin – My music', 'Admin’s title: “Admin – My music”', await page.title());
          await page.goto(site.base + '/'); await page.waitForTimeout(800);   // the footer credit: the same on every site, and no setting for it
          const by = await page.evaluate(() => { const s = document.querySelector('#foot .foot-l span'), l = s?.querySelector('a'); return { text: s?.textContent, href: l?.href }; });
          check(by.text === 'Made with Mycel' && by.href === 'https://mycelhub.com/', 'the footer says “Made with Mycel”, linked to mycelhub.com', JSON.stringify(by));
          await page.goto(site.base + '/admin/profile'); await page.waitForTimeout(800);
          const sets = await page.evaluate(() => [...document.querySelectorAll('.adm-pg [data-set]')].map(x => x.dataset.set));
          check(sets.includes('genres') && !sets.some(k => /credit/.test(k)), 'Profile has no fields for the footer credit', sets.join(' '));
          const r = await page.evaluate(() => fetch('/api/admin/settings', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Site': '1' }, body: JSON.stringify({ credit_name: 'Someone else' }) }).then(() => fetch('/api/site').then(x => x.text())));
          check(!/Someone else/.test(r), 'and the credit cannot be set through the API either');
        } else await ctx.addCookies([{ name: 'site_s', value: site.session, url: site.base, httpOnly: true, sameSite: 'Lax' }]);
        const scan = () => page.evaluate(() => {
          const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT), hits = [];
          for (let x; (x = w.nextNode());) if (/^(false|null|undefined|NaN)$|\bNaN\b|undefined|[✓✗✔✘]/.test(x.data.trim()) && !x.parentElement.closest('script, code')) hits.push(x.data.trim().slice(0, 40));
          return { hits, wide: document.documentElement.scrollWidth > innerWidth + 1 };
        });

        await own('/api/admin/settings', { body: { site_url: '' } });
        await page.goto(site.base + '/admin/address'); await page.waitForTimeout(900);
        let t = await page.locator('#app').innerText(), sc = await scan();
        check(/No domain of your own yet/.test(t) && t.includes(`localhost:${site.port}`) && /Open the “Domains” tab/.test(t) && await page.locator('.checks li.no svg').count() === 1, `${tag}: Address says there is no own domain yet, where the site is, and how to add one, with a drawn mark`);
        check(await page.locator('ol.steps').first().locator('> li > b').count() === 6 && /custom domain/.test(t) && await page.evaluate(() => [...document.querySelectorAll('ol.steps > li')].every(li => { const b = li.querySelector('b'), s = li.querySelector('span'); return !s || s.getBoundingClientRect().top >= b.getBoundingClientRect().bottom - 1; })), `${tag}: … as six numbered steps, what to click on its own line and the explanation under it`);
        check(/Bought your domain somewhere else/i.test(t) && await page.locator('ol.steps').nth(1).locator('> li').count() === 4 && /you keep paying for it there/.test(t) && /nameservers/.test(t) && /email keep working/.test(t), `${tag}: … and how a domain bought elsewhere comes to Cloudflare without breaking its website and email`);
        check(!sc.hits.length && !sc.wide, `${tag}: Domain has no stray text and is not too wide`, [...sc.hits, sc.wide && 'too wide'].filter(Boolean).join(' | '));
        if (shots) await page.screenshot({ path: join(shots, `${engine}-${sz}-${theme}-address-new.png`), fullPage: true });
        const field = page.locator('[data-set="site_url"]');
        await field.fill('music.example.com'); await field.blur(); await page.waitForTimeout(1200);
        check((await settings()).site_url === 'https://music.example.com', `${tag}: typing a name into “Main address” saves it`);
        await page.reload(); await page.waitForTimeout(900);
        t = await page.locator('#app').innerText();
        check(/Your main address is music\.example\.com/.test(t) && /Right now you are looking at the site through localhost/.test(t) && await page.locator('.checks li.ok svg').count() === 1 && await field.inputValue() === 'https://music.example.com', `${tag}: after that the page names the main address and the one you are on`);
        if (shots) await page.screenshot({ path: join(shots, `${engine}-${sz}-${theme}-address-own.png`), fullPage: true });

        await page.goto(site.base + '/admin/password'); await page.waitForTimeout(900);
        const now = site.sql("SELECT v FROM site_keys WHERE k='sync'")[0].v, box = page.getByLabel('Sync key');
        sc = await scan();
        check(await box.getAttribute('type') === 'password' && await box.inputValue() === now && !(await page.locator('#app').innerText()).includes(now), `${tag}: the sync key is there, hidden`);
        check(!sc.hits.length && !sc.wide, `${tag}: Password & sync key has no stray text and is not too wide`, [...sc.hits, sc.wide && 'too wide'].filter(Boolean).join(' | '));
        await page.getByRole('button', { name: 'Show', exact: true }).click();
        check(await box.getAttribute('type') === 'text' && await page.getByRole('button', { name: 'Hide', exact: true }).isVisible(), `${tag}: Show shows it, and the button becomes Hide`);
        if (shots) await page.screenshot({ path: join(shots, `${engine}-${sz}-${theme}-password.png`), fullPage: true });
        if (engine === 'chromium') { await page.getByRole('button', { name: 'Copy', exact: true }).click(); await page.waitForTimeout(300);
          check(await page.evaluate(() => navigator.clipboard.readText()) === now, `${tag}: Copy puts it on the clipboard`); }
        await page.getByRole('button', { name: 'Make a new key' }).click(); await page.waitForTimeout(400);
        check(/stops working at once/.test(await page.locator('#modal').innerText()), `${tag}: “Make a new key” first says that the old one stops working`);
        if (shots) await page.screenshot({ path: join(shots, `${engine}-${sz}-${theme}-newkey.png`) });
        await page.locator('#modal').getByRole('button', { name: 'Cancel' }).click(); await page.waitForTimeout(300);
        check(site.sql("SELECT v FROM site_keys WHERE k='sync'")[0].v === now, `${tag}: Cancel keeps the key`);
        await page.getByRole('button', { name: 'Make a new key' }).click(); await page.waitForTimeout(400);
        await page.locator('#modal').getByRole('button', { name: 'Make a new key' }).click(); await page.waitForTimeout(1200);
        const made = site.sql("SELECT v FROM site_keys WHERE k='sync'")[0].v;
        check(made !== now && await box.inputValue() === made && (await ask('/api/tool/known', { key: made, xsite: false })).status === 200 && (await ask('/api/tool/known', { key: now, xsite: false })).status === 401, `${tag}: saying yes makes a new key, shows it, and the old one is refused`);
        check(!errs.length, `${tag}: no errors in the page`, errs.slice(0, 2).join(' | '));
        await ctx.close();
      }
    } finally { await browser.close(); }
  }
  await site.stop();

  /* ---------------------------------------------------------------- a site with its secrets in Cloudflare (as before B1) */
  console.log('\na site whose secrets are set in Cloudflare');
  mkdirSync(join(dir, 'old'));
  site = await startSite(dir, { config: 'wrangler.jsonc', state: join(dir, 'old'), vars: { SITE_URL: 'https://music.example.net', ARTIST: 'Earlier Artist', TAGLINE: 'Here before.' } });
  check(site.sql('SELECT COUNT(*) AS n FROM site_keys')[0].n === 0, 'it makes no keys of its own');
  check((await ask('/api/tool/known', { key: site.secrets.ADMIN_TOKEN, xsite: false })).status === 200 && (await ask('/api/tool/known', { key: 'nonsense', xsite: false })).status === 401, 'the laptop tool gets in with ADMIN_TOKEN, as before');
  const cf = await own('/api/admin/synckey');
  check(cf.json?.cloudflare === true && !cf.text.includes(site.secrets.ADMIN_TOKEN) && (await own('/api/admin/synckey', { body: {} })).status === 400, 'Admin says the key is kept in Cloudflare, shows nothing and makes no new one');
  s = await settings();
  check(s.artist === 'Earlier Artist' && s.tagline === 'Here before.', 'a name and tagline from its config still count', `${s.artist} / ${s.tagline}`);
  check(/<title>Earlier Artist — Here before\.<\/title>/.test((await ask('/')).text), 'with a tagline the title is “name — tagline”, as before');
  await ask('/', { host: 'other.example.com' });
  check((await settings()).site_url === '' && await canon('music.example.net') === 'https://music.example.net/' && /noindex/.test((await ask('/', { host: 'other.example.com' })).text) && (await own('/api/admin/all')).json.address.main === 'https://music.example.net' && (await own('/api/admin/all')).json.address.fixed === true, 'SITE_URL from its config stays the main address, whatever domain is visited');
  await site.stop();

  console.log('\na site with no admin password');
  mkdirSync(join(dir, 'none'));
  site = await startSite(dir, { config: 'wrangler.jsonc', state: join(dir, 'none'), secrets: [] });
  const no = await ask('/api/login', { body: { password: '' } }), no2 = await ask('/api/login', { body: { password: 'undefined' } });
  check(no.status === 401 && no2.status === 401 && /ADMIN_PASSWORD/.test(no.json.error) && /Variables and Secrets/.test(no.json.error), 'nobody gets in, and the answer says where to set ADMIN_PASSWORD', no.json?.error);
  check((await ask('/api/site')).status === 200, 'the public page still works');
} catch (e) {
  bad++; console.log('stopped: ' + (e && e.stack || e));
  if (site) console.log(site.log().split('\n').filter(l => !l.includes('[wrangler:info]')).slice(-15).join('\n'));
} finally { await site?.stop(); }

console.log(bad ? `\nRESULT: ${bad} of ${count} checks FAILED` : `\nRESULT: all ${count} checks as expected`);
process.exit(bad ? 1 : 0);
