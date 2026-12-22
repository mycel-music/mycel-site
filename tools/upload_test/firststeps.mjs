/* The first steps of a new site and the admin menu that folds (B3a, B3c), on a site as new as the button makes it, in
   WebKit and Chromium.
     PLAYWRIGHT=<folder of playwright-core> node tools/upload_test/firststeps.mjs [engine]
   Checks: the welcome window on the first visit (once; it needs a name to save; Not now; skip everything), the path on the
   Overview (what is done comes from the site's data, a step can be skipped and comes back, the end, closing, showing it
   again from Set-up → Features), the question for a name before the first upload and a real upload that ticks its step,
   the menu folded into groups (one open at a time, the page you are on, the search looks into all, the switch), a phone
   (the path above the list of pages), light and dark without stray false/null/undefined or anything wider than the screen,
   that visitors never get the two settings, and that a site which existed before keeps the admin it knows.
   SHOTS=<folder> keeps screenshots. Downloads nothing. */
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { startSite } from './site.mjs';
import { tone } from './files.mjs';

const pw = createRequire(import.meta.url)(process.env.PLAYWRIGHT ? resolve(process.env.PLAYWRIGHT) : 'playwright-core');
const only = process.argv[2], engines = only ? [only] : ['webkit', 'chromium'];
const dir = mkdtempSync(join(tmpdir(), 'mycel-first-')), shots = process.env.SHOTS && resolve(process.env.SHOTS);
if (shots) mkdirSync(shots, { recursive: true });
let bad = 0, count = 0;
/* a new site has every admin page but the five that leave the menu with their feature, which starts off there:
   Superfans, Superfan pass, Promo list, Team and QR scans (simple.mjs) */
const PAGES_NEW = 29 - 5;
const check = (ok, name, note = '') => { count++; if (!ok) bad++; console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${note ? `  (${note})` : ''}`); return !!ok; };
const sizes = { phone: { width: 390, height: 844 }, laptop: { width: 1280, height: 800 } };
const EMPTY = { artist: 'My music', tagline: '', bio: '', socials: [], legal_name: '', legal_address: '', look_preset: 'original', first_steps: '', adm_menu: 'fold' };

const NEW = { fresh: true, config: 'wrangler.jsonc', secrets: ['ADMIN_PASSWORD'] };   // as the Deploy button makes it: no name in the config
let site = await startSite(dir, NEW);
const set = b => site.api('POST', '/api/admin/settings', b);
const settings = async () => (await site.api('GET', '/api/site')).settings;
try {
  { const s = await settings();
    check(s.first_steps === '' && s.adm_menu === 'fold' && s.artist === 'My music', 'a new site: the first steps run, the menu is folded, and it has no name yet', JSON.stringify([s.first_steps, s.adm_menu, s.artist]));
    const pub = (await (await fetch(site.base + '/api/site')).json()).settings;
    check(!('first_steps' in pub) && !('adm_menu' in pub), 'a visitor’s page gets neither setting'); }

  for (const engine of engines) {
    console.log(`\n${engine}`);
    await set(EMPTY); site.sql('DELETE FROM playlist_tracks; DELETE FROM tracks; DELETE FROM playlists;');
    const browser = await pw[engine].launch(engine === 'chromium' ? { channel: 'chromium' } : {});
    const open = async (sz = 'laptop', theme = 'light', path = '/admin') => {
      const ctx = await browser.newContext({ viewport: sizes[sz], deviceScaleFactor: 2, hasTouch: sz === 'phone' });
      await ctx.addCookies([{ name: 'site_s', value: site.session, url: site.front, httpOnly: true, sameSite: 'Lax' }]);
      await ctx.addInitScript(t => { try { localStorage.setItem('site.theme', JSON.stringify(t)); } catch {} }, theme);
      const page = await ctx.newPage(), errs = [];
      page.on('pageerror', e => errs.push(String(e))); page.on('console', m => m.type() === 'error' && errs.push(m.text()));
      await page.goto(site.front + path); await page.waitForTimeout(1000);
      return { ctx, page, errs };
    };
    const shot = async (page, name) => { if (shots) await page.screenshot({ path: join(shots, `${engine}-${name}.png`), fullPage: true }); };
    const scan = async (page, where) => { const r = await page.evaluate(() => {
      const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT), hits = [];
      for (let x; (x = w.nextNode());) if (/^(false|null|undefined|NaN)$|\bNaN\b|undefined|[✓✗✔✘▸▾]/.test(x.data.trim()) && !x.parentElement.closest('script, code')) hits.push(x.data.trim().slice(0, 40));
      const typed = [...document.querySelectorAll('.fs-card *, .fs-all > summary, .adm-nav *, #modal *')].filter(e => /[▸▾✓✗]/.test(getComputedStyle(e, '::before').content)).length;
      return { hits, typed, wide: document.documentElement.scrollWidth > innerWidth + 1 }; });
      check(!r.hits.length && !r.typed && !r.wide, `${where}: no stray words or typed marks, nothing wider than the screen`, JSON.stringify(r)); };
    const go = async (page, path) => { await page.goto(site.front + path); await page.waitForTimeout(900); };
    const rows = page => page.locator('.adm-grp .adm-item:visible').count();
    const cardText = async page => (await page.locator('.adm-pg .fs-card').innerText()).replace(/\s+/g, ' ');
    const now = page => page.locator('.adm-pg .fs-step.now b').innerText();

    /* ---- the first visit, on a laptop */
    { const { ctx, page, errs } = await open();
      const wel = page.locator('#modal .fs-wel');
      check(await wel.isVisible() && /Your site is online/.test(await wel.innerText()) && (await wel.innerText()).includes(new URL(site.front).host), 'the first visit: a window says the site is online, and where');
      check(/and is still empty/.test(await wel.innerText()), 'and that it is still empty');
      check((await settings()).first_steps === 'seen', 'the site remembers that the window was shown', (await settings()).first_steps);
      await shot(page, '01-welcome'); await scan(page, 'the welcome window');
      check(await rows(page) === 1 && await page.locator('.adm-fold-h').count() === 6, 'behind it the menu is folded: Overview and six groups', `${await rows(page)} rows`);
      await wel.getByRole('button', { name: 'Save and go on' }).click(); await page.waitForTimeout(300);
      check(await wel.isVisible() && /Type a name first/.test(await wel.innerText()), 'without a name it does not save, and says so');
      await wel.locator('input').first().fill('Test Artist'); await wel.locator('input').nth(1).fill('Records and mixes');
      check(await wel.locator('.fs-peek-bar').innerText() === 'Test Artist\nRecords and mixes' || /Test Artist\s*Records and mixes/.test(await wel.locator('.fs-peek-bar').innerText()), 'what is typed shows where it will stand');
      await wel.getByRole('button', { name: 'Save and go on' }).click(); await page.waitForTimeout(1200);
      const s = await settings();
      check(s.artist === 'Test Artist' && s.tagline === 'Records and mixes' && await page.locator('#modal').isHidden(), 'name and tagline are saved and the window closes');
      const t = await cardText(page);
      check(/First steps 1 of 5 done\./.test(t) && await now(page) === 'Add your first music' && await page.locator('.adm-pg .fs-step.done .fs-state').innerText() === 'Test Artist', 'the path: 1 of 5 done, the name ticked, the first music is next', t.slice(0, 80));
      check(await page.locator('.adm-pg .fs-step').count() === 5 && await page.locator('.adm-pg .fs-step.now').count() === 1 && await page.locator('.adm-pg .fs-step small').count() === 1, 'five steps, only the next one is open');
      check((await page.locator('.fs-navrow').innerText()).replace(/\s+/g, ' ') === 'First steps 1 of 5' && !await page.locator('.adm-nav > .fs-card').isVisible(), 'the sidebar has one row for them: “First steps 1 of 5”');
      await set({ artist: 'TestingAVERYLONGSITENAMEWITHOUTSPACES' }); await go(page, '/admin');
      { const n = await page.locator('.adm-who b').evaluate(b => ({ lines: Math.round(b.getBoundingClientRect().height / parseFloat(getComputedStyle(b).lineHeight)), cut: b.scrollWidth > b.clientWidth, ell: getComputedStyle(b).textOverflow, title: b.title, inside: b.getBoundingClientRect().right <= b.closest('.adm-who').getBoundingClientRect().right + 0.5 }));
        check(n.lines === 1 && n.cut && n.ell === 'ellipsis' && n.title === 'TestingAVERYLONGSITENAMEWITHOUTSPACES' && n.inside, 'a long name in the sidebar stays on one line and ends in …, never broken inside the word; the whole name is its tooltip', JSON.stringify(n)); }
      { const n = await page.locator('.adm-pg .fs-step.done .fs-state').first().evaluate(b => ({ lines: b.getBoundingClientRect().height < 2 * parseFloat(getComputedStyle(b).fontSize) ? 1 : 2, cut: b.scrollWidth > b.clientWidth, ell: getComputedStyle(b).textOverflow, title: b.title }));
        check(n.lines === 1 && n.cut && n.ell === 'ellipsis' && n.title === 'TestingAVERYLONGSITENAMEWITHOUTSPACES', 'so does it beside “Name your site” in the first steps', JSON.stringify(n)); }
      await shot(page, '01b-long-name'); await set({ artist: 'Test Artist' }); await go(page, '/admin');
      check(!await page.locator('.ov-pills').count() && !await page.locator('.ov-cards').isVisible() && await page.locator('.fs-all > summary').isVisible(), 'the rest of the Overview is folded away under “Your whole admin, at a glance”');
      await page.locator('.fs-all > summary').click();
      check(await page.locator('.ov-cards').isVisible() && await page.locator('.ov-todo').isVisible(), 'and opens with a click');
      await shot(page, '02-path'); await scan(page, 'the path');
      { const m = await page.evaluate(() => { const top = e => e.getBoundingClientRect(); const pics = [...document.querySelectorAll('.adm-pg .fs-pic')].map(e => Math.round(top(e).left)); const c = top(document.querySelector('.adm-pg .fs-card'));
          return { pics, bottom: Math.round(c.bottom), h: innerHeight }; });
        check(new Set(m.pics).size === 1, 'the five drawings stand in one line', m.pics.join()); }
      await page.reload(); await page.waitForTimeout(1000);
      check(await page.locator('#modal').isHidden(), 'the window does not come back on the next visit');

      /* ---- the menu */
      const nav = page.locator('.adm-nav');
      check(await nav.evaluate(e => e.scrollHeight <= e.clientHeight), 'folded, the menu fits 1280 × 800 without scrolling');
      await page.locator('.adm-fold-h', { hasText: 'Your page' }).click();
      check(await rows(page) === 5 && await page.locator('.adm-fold-h', { hasText: 'Your page' }).getAttribute('aria-expanded') === 'true', 'a click opens a group: its four pages show', `${await rows(page)} rows`);
      await page.locator('.adm-fold-h', { hasText: 'Set-up' }).click();
      check(await rows(page) === 8 && await page.locator('.adm-fold-h', { hasText: 'Your page' }).getAttribute('aria-expanded') === 'false' && await nav.evaluate(e => e.scrollHeight <= e.clientHeight), 'opening another closes the first; the biggest group still fits', `${await rows(page)} rows`);
      await page.locator('.adm-fold-h', { hasText: 'Set-up' }).click();
      check(await rows(page) === 1, 'a second click closes it');
      await page.locator('.adm-find input').fill('paypal');
      const hit = await page.locator('.adm-grp .adm-item:visible').allInnerTexts();
      check(hit.length >= 1 && hit.some(x => /donations/i.test(x)), 'the search looks into folded groups', hit.join(' | ').replace(/\s+/g, ' '));
      await page.locator('.adm-find input').press('Enter'); await page.waitForTimeout(900);
      check(/\/admin\/(payments|shop|donations)$/.test(page.url()) && await page.locator('.adm-fold.open .adm-item.on').count() === 1, 'Enter opens the first hit, not the First steps row; its group is open and the page marked', page.url());
      await go(page, '/admin/legal');
      check(await page.locator('.adm-fold.open').getAttribute('data-g') === 'Your page' && /Legal page/.test(await page.locator('.adm-item.on').innerText()), 'a page’s address opens its group');
      await shot(page, '03-menu-page');

      /* ---- skipping a step, and the end */
      await go(page, '/admin');
      await page.locator('.adm-pg [data-skip="music"]').click(); await page.waitForTimeout(900);
      check(await now(page) === 'Choose a look' && (await settings()).first_steps.split(' ').includes('music') && /1 of 5 done/.test(await cardText(page)), 'a skipped step is not counted as done, and the next one opens');
      check(await page.locator('.adm-pg .fs-step.skip').count() === 1 && await page.locator('.adm-pg .fs-step.skip [data-step="music"]').isVisible(), 'the skipped step stays in the path with its button');
      check(await page.locator('.adm-pg [data-skip="look"]').innerText() === 'Keep the look as it is', 'the look can simply be kept');
      await page.locator('.adm-pg [data-skip="look"]').click(); await page.waitForTimeout(900);
      await page.locator('.adm-pg .fs-step.now [data-step="profile"]').click(); await page.waitForTimeout(900);
      check(page.url().endsWith('/admin/profile'), '“Open Profile” leads to the real page');
      await page.locator('[data-set="bio"]').fill('A few lines.'); await page.locator('[data-set="bio"]').blur(); await page.waitForTimeout(900);
      await page.locator('.fs-navrow').click(); await page.waitForTimeout(900);
      check(await now(page) === 'Fill in the legal page' && /2 of 5 done/.test(await cardText(page)) && /2 of 5/.test(await page.locator('.fs-navrow').innerText()), 'a bio written on the Profile page ticks the step by itself; the row in the sidebar leads back');
      await set({ legal_name: 'Test Person', legal_address: 'Street 1\n10999 Berlin' }); await go(page, '/admin');
      const end = await cardText(page);
      check(/That was the first steps 3 of 5 done, 2 skipped\. What you skipped waits in the To do list on this page\./.test(end) && !/Make a private link/.test(end) && /See your page/.test(end), 'the end says what was done and what was skipped, and offers no private link without music', end.slice(0, 120));
      check(await page.locator('.ov-todo').isVisible() && await page.locator('.ov-todo li:not(.done)', { hasText: 'Add your first music' }).isVisible(), 'and the To do list it points to is open below, with the skipped music in it');
      await shot(page, '04-end'); await scan(page, 'the end');
      await page.locator('.adm-pg [data-fs="close"]').click(); await page.waitForTimeout(900);
      check(!await page.locator('.fs-card').count() && !await page.locator('.fs-navrow').count() && await page.locator('.ov-pills').isVisible() && await page.locator('.ov-todo').isVisible() && (await settings()).first_steps.split(' ').includes('off'),
        'closing them brings the usual Overview back, with its To do list');
      check(await page.locator('.adm-fold-h').count() === 6, 'the menu stays folded afterwards');

      /* ---- Set-up → Features: show them again, the switch */
      await go(page, '/admin/features');
      check(await page.locator('.adm-pg .sec h2').allInnerTexts().then(x => x.join()) === 'Features,Admin menu,First steps', 'Features has “Admin menu” and “First steps”');
      await scan(page, 'Features'); await shot(page, '05-features');
      await page.locator('[data-menu="open"]').click(); await page.waitForTimeout(900);
      check(await rows(page) === PAGES_NEW && !await page.locator('.adm-fold-h').count() && (await settings()).adm_menu === 'open' && await page.locator('[data-menu="open"]').getAttribute('aria-pressed') === 'true', `“Every page open” shows all ${PAGES_NEW} pages and is saved`, `${await rows(page)} rows`);
      await page.locator('[data-menu="fold"]').click(); await page.waitForTimeout(900);
      check(await rows(page) === 8 && (await settings()).adm_menu === 'fold', '“Folded into groups” folds them again', `${await rows(page)} rows`);
      { /* the button over the list: the same choice, without looking for it in the settings */
        const all = page.locator('.adm-all'), box = await all.boundingBox(), first = await page.locator('.adm-grp').first().boundingBox();
        check(await all.innerText() === 'Show every page' && box.y + box.height <= first.y + 1 && box.y < 300, 'a button over the list says “Show every page”', JSON.stringify(box));
        await go(page, '/admin/profile'); await page.locator('[data-set="tagline"], .adm-pg input[type=text]').first().evaluate(e => { e.value = 'half typed'; });
        await all.click(); await page.waitForTimeout(700);
        check(await rows(page) === PAGES_NEW && await all.innerText() === 'Fold into groups' && (await settings()).adm_menu === 'open' && await page.evaluate(() => [...document.querySelectorAll('.adm-pg input')].some(e => e.value === 'half typed')), 'pressed, every page shows, it is saved, and text being typed on the page stays', `${await rows(page)} rows`);
        await shot(page, '05-menu-open'); await page.reload(); await page.waitForTimeout(900);
        check(await rows(page) === PAGES_NEW, 'and it stays that way after a reload', `${await rows(page)} rows`);
        await all.click(); await page.waitForTimeout(700);
        check(await rows(page) === 1 + 5 - 1 && await page.locator('.adm-fold.open').getAttribute('data-g') === 'Your page' && (await settings()).adm_menu === 'fold', 'pressed again, the groups are back, the one of this page open', `${await rows(page)} rows`);
        await shot(page, '05-menu-folded');
        await go(page, '/admin/features'); await all.click(); await page.waitForTimeout(900);
        check(await page.locator('[data-menu="open"]').getAttribute('aria-pressed') === 'true', 'and Features shows the same choice'); await all.click(); await page.waitForTimeout(900); }
      await page.locator('[data-fs="on"]').click(); await page.waitForTimeout(1000);
      check(/\/admin$/.test(page.url()) && await now(page) === 'Add your first music' && /3 of 5 done/.test(await cardText(page)) && !await page.locator('.fs-step.skip').count(), '“Show the first steps again”: what was done stays ticked, what was skipped is open again', page.url());
      { const dom = page.locator('.adm-pg .fs-foot a[data-fs="domain"]');
        check(await dom.count() === 1 && await dom.getAttribute('href') === '/admin/address' && /Already have a domain\? Connect it under Set-up → Domain\./.test(await page.locator('.adm-pg .fs-foot small').innerText()), 'a site without a domain of its own is told where to connect one', await page.locator('.adm-pg .fs-foot').innerText()); }
      await page.locator('.adm-pg [data-fs="skip"]').click(); await page.waitForTimeout(900);
      const away = page.locator('.fs-away');
      check(await away.isVisible() && !await page.locator('.fs-card').count(), '“Skip the first steps” puts them away at once and says where they are');
      await away.getByRole('button', { name: 'Show them again' }).click(); await page.waitForTimeout(900);
      check(await page.locator('.adm-pg .fs-card').isVisible(), 'and its link brings them back');
      await go(page, '/admin/features');
      await page.locator('[data-fs="off"]').click(); await page.waitForTimeout(900);
      check((await settings()).first_steps.split(' ').includes('off') && await page.locator('[data-fs="on"]').isVisible(), 'Features can put them away too');
      check(!errs.length, 'no errors on the laptop', errs.join(' | ').slice(0, 300));
      await ctx.close(); }

    /* ---- a phone, dark: a site without a name, the question before the first upload, a real upload */
    await set(EMPTY);
    { const { ctx, page, errs } = await open('phone', 'dark');
      const wel = page.locator('#modal .fs-wel');
      check(await wel.isVisible(), 'on a phone the window comes on the first visit too');
      await shot(page, '06-phone-welcome'); await scan(page, 'the welcome window on a phone');
      await wel.getByRole('button', { name: 'Not now' }).click(); await page.waitForTimeout(500);
      const card = page.locator('.adm-nav > .fs-card');
      check(await card.isVisible() && !await page.locator('.fs-navrow').isVisible() && /0 of 5 done/.test(await card.innerText()) && await card.locator('.fs-step.now b').innerText() === 'Name your site', '“Not now”: the path stands above the list of pages, with the name as the next step');
      check(await page.locator('.adm-fold-h').count() === 6 && await rows(page) === 1, 'the list of pages is folded on a phone too');
      await shot(page, '07-phone-path'); await scan(page, 'the path on a phone');
      { const b = await card.locator('.fs-step.now .btn').boundingBox(); check(b.height >= 30 && b.x + b.width <= 390, 'the step’s button is inside the screen', JSON.stringify(b)); }
      { const b = await page.locator('.adm-all').boundingBox(); check(b && b.height >= 40 && b.x + b.width <= 390, 'the button over the list is there on a phone, big enough for a thumb', JSON.stringify(b)); }
      await page.locator('.adm-fold-h', { hasText: 'Music' }).click();
      check(await rows(page) === 1 + 5, 'a group opens under its row', `${await rows(page)} rows`);
      await card.locator('[data-step="music"]').click(); await page.waitForTimeout(500);
      const ask = page.locator('#modal .fs-wel');
      check(await ask.isVisible() && /First, your name/.test(await ask.innerText()) && /still “My music”/.test(await ask.innerText()) && !await page.locator('.up-pop').count(), 'Add music on a site without a name asks for the name first');
      await shot(page, '08-phone-before-upload');
      await ask.locator('input').fill('Phone Artist'); await ask.getByRole('button', { name: 'Save and add music' }).click();
      await page.waitForSelector('.up-pop', { timeout: 8000 });
      check((await settings()).artist === 'Phone Artist', 'the name is saved and the upload opens');
      await page.locator('.up-pane:not([hidden]) .up-opt', { hasText: 'A release' }).click();
      await page.waitForFunction(() => UP.test);
      const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.locator('.up-pick').click()]);
      await fc.setFiles([tone(join(dir, `first ${engine}.wav`), engine === 'webkit' ? 3.1 : 3.3, 44100, 'pcm_s16le')]);
      await page.waitForFunction(() => UP && UP.finished, null, { timeout: 90000 }); await page.evaluate(() => UP.saves);
      await go(page, '/admin');
      const t = (await page.locator('.adm-nav > .fs-card').innerText()).replace(/\s+/g, ' ');
      check(/2 of 5 done/.test(t) && /1 track/.test(t) && await page.locator('.adm-nav > .fs-card .fs-step.now b').innerText() === 'Choose a look', 'the upload ticks “Add your first music” by itself', t.slice(0, 90));
      await go(page, '/admin/overview');
      check(await page.locator('.adm-pg .fs-card').isVisible(), 'the Overview page has the path too');
      await shot(page, '09-phone-overview'); await scan(page, 'the Overview on a phone');
      check(!errs.length, 'no errors on the phone', errs.join(' | ').slice(0, 300));
      await ctx.close(); }

    /* ---- the other two: a laptop in the dark, a phone in the light; and skipping everything from the welcome window */
    await set({ ...EMPTY, artist: 'Dark Artist', first_steps: 'seen' });
    { const { ctx, page } = await open('laptop', 'dark'); await scan(page, 'the path, laptop, dark'); await shot(page, '10-path-dark'); await ctx.close(); }
    { const { ctx, page } = await open('phone', 'light'); await scan(page, 'the path, phone, light'); await shot(page, '11-phone-light'); await ctx.close(); }
    await set(EMPTY);
    { const { ctx, page } = await open();
      await page.locator('#modal [data-fs="skip"]').click(); await page.waitForTimeout(1000);
      check((await settings()).first_steps.split(' ').includes('off') && await page.locator('.fs-away').isVisible() && !await page.locator('.fs-card').count() && await page.locator('#modal').isHidden(), '“I know my way around” in the welcome window skips everything');
      await page.locator('.ov-quest', { hasText: 'Add music' }).click(); await page.waitForSelector('.up-pop');
      check(!await page.locator('.fs-wel').count(), 'with the first steps put away, Add music asks nothing first');
      await ctx.close(); }
    await browser.close();
  }

  /* ---- a site that existed before: the worker's migration 8 */
  console.log('\na site from before');
  site.sql("DELETE FROM settings WHERE k IN ('first_steps', 'adm_menu'); UPDATE settings SET v='7' WHERE k='schema';");
  await site.stop();
  site = await startSite(dir, NEW);
  { const s = await settings();
    check(s.first_steps === 'off' && s.adm_menu === 'fold', 'a site that was there before has the first steps put away, and its menu starts folded', JSON.stringify([s.first_steps, s.adm_menu]));
    await set({ artist: 'My music' });
    const browser = await pw[engines[0]].launch(engines[0] === 'chromium' ? { channel: 'chromium' } : {});
    const ctx = await browser.newContext({ viewport: sizes.laptop });
    await ctx.addCookies([{ name: 'site_s', value: site.session, url: site.front, httpOnly: true, sameSite: 'Lax' }]);
    const page = await ctx.newPage(); await page.goto(site.front + '/admin'); await page.waitForTimeout(1200);
    check(await page.locator('#modal').isHidden() && !await page.locator('.fs-card, .fs-navrow').count() && await page.locator('.adm-fold-h').count() === 6 && await page.locator('.adm-all').isVisible() && await page.locator('.ov-pills').isVisible(),
      'its admin: no window, no path, the six groups and the button that shows every page');
    await browser.close(); }
  /* migration 14 on its own: what migration 8 had written goes, what someone chose stays */
  for (const [was, menu, want, what] of [['off', 'open', 'fold', 'every page open, set by the earlier update: folded now'], ['seen off', 'open', 'open', 'every page open, chosen by the artist: stays open'], ['off', 'fold', 'fold', 'folded by the artist: stays folded']]) {
    site.sql(`INSERT INTO settings(k, v) VALUES('first_steps', '${was}'), ('adm_menu', '${menu}') ON CONFLICT(k) DO UPDATE SET v=excluded.v; UPDATE settings SET v='13' WHERE k='schema';`);
    await site.stop(); site = await startSite(dir, NEW);
    check((await settings()).adm_menu === want, what, (await settings()).adm_menu); }
} catch (e) { bad++; console.log('  FAIL the test stopped: ' + (e.stack || e)); }
finally {
  await site.stop();
  if (!process.env.KEEP) rmSync(dir, { recursive: true, force: true });
}
console.log(`\n${count - bad} of ${count}`);
process.exit(bad ? 1 : 0);
