/* The admin pages after the polish round, on an empty local site, in WebKit and Chromium (and Firefox if named).
     PLAYWRIGHT=<folder of playwright-core> node tools/upload_test/admin.mjs [engine]
   Checks: Add music from the editor of an existing release (its tracks stay first, its settings and cover stay, closing
   never deletes it, dropping files there works), Merch (picture with preview, add, edit, home page), Live (the site's own
   date field, edit), the set-up lists in Shop, Settings and Mailing list (drawn icons, no typed ✓ ✗ +), the empty Sales
   chart and QR chart, Team roles on a phone, and every admin tab at 390 px and on a laptop, light and dark: no stray
   false/null/undefined/NaN, nothing wider than the screen. SHOTS=<folder> keeps screenshots. Downloads nothing. */
import { mkdtempSync, mkdirSync, rmSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { startSite } from './site.mjs';
import { tone } from './files.mjs';

const pw = createRequire(import.meta.url)(process.env.PLAYWRIGHT ? resolve(process.env.PLAYWRIGHT) : 'playwright-core');
const only = process.argv[2], engines = only ? [only] : ['webkit', 'chromium'];
const dir = mkdtempSync(join(tmpdir(), 'mycel-admin-')), shots = process.env.SHOTS && resolve(process.env.SHOTS);
if (shots) mkdirSync(shots, { recursive: true });
let bad = 0, count = 0;
const check = (ok, name, note = '') => { count++; if (!ok) bad++; console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${note ? `  (${note})` : ''}`); return !!ok; };
const ff = (...args) => { const r = spawnSync('ffmpeg', ['-v', 'error', '-nostdin', '-y', ...args]); if (r.status) throw new Error(String(r.stderr)); };

let n = 0;
const fresh = (name, sec = 4) => tone(join(dir, `${++n} ${name}.wav`), sec + n / 100, 44100, 'pcm_s16le');   // a new file each time: the site knows a file it has seen
const pic = join(dir, 'shirt.png'); ff('-f', 'lavfi', '-i', 'color=c=0xc0502a:s=300x200', '-frames:v', '1', pic);
const TABS = ['library', 'media', 'pool', 'list', 'team', 'feedback', 'live', 'merch', 'shop', 'removed', 'settings'];
const sizes = { phone: { width: 390, height: 844 }, laptop: { width: 1280, height: 800 } };

const site = await startSite(dir);
const get = path => site.api('GET', path);
try {
  for (const engine of engines) {
    const browser = await pw[engine].launch(engine === 'chromium' ? { channel: 'chromium' } : {});
    const open = async (sz = 'laptop', theme = 'light', path = '/admin') => {
      const ctx = await browser.newContext({ viewport: sizes[sz], deviceScaleFactor: 2, hasTouch: sz === 'phone' });
      await ctx.addCookies([{ name: 'site_s', value: site.session, url: site.front, httpOnly: true, sameSite: 'Lax' }]);
      await ctx.addInitScript(t => { try { localStorage.setItem('site.theme', JSON.stringify(t)); } catch {} }, theme);
      const page = await ctx.newPage(), errs = [];
      page.on('pageerror', e => errs.push(String(e))); page.on('console', m => m.type() === 'error' && errs.push(m.text()));
      await page.goto(site.front + path); await page.waitForTimeout(900);
      return { ctx, page, errs };
    };
    const shot = async (page, name, full = true) => { if (shots) await page.screenshot({ path: join(shots, `${engine}-${name}.png`), fullPage: full }); };
    const scan = page => page.evaluate(() => {
      const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT), hits = [];
      for (let x; (x = w.nextNode());) if (/^(false|null|undefined|NaN)$|\bNaN\b|undefined|[✓✗✔✘]|^\+\s?\S/.test(x.data.trim()) && !x.parentElement.closest('script, code')) hits.push(x.data.trim().slice(0, 40));
      return { hits, wide: document.documentElement.scrollWidth > innerWidth + 1 };
    });
    const drop = (page, paths) => page.evaluate(files => {
      const dt = new DataTransfer();
      for (const f of files) dt.items.add(new File([Uint8Array.from(atob(f.b64), c => c.charCodeAt(0))], f.name, { type: 'audio/wav' }));
      const fire = t => document.body.dispatchEvent(new DragEvent(t, { dataTransfer: dt, bubbles: true, cancelable: true }));
      fire('dragenter'); const shown = !!document.querySelector('.up-drop'); fire('dragover'); fire('drop'); return shown;
    }, paths.map(p => ({ name: p.split('/').pop(), b64: readFileSync(p).toString('base64') })));
    const choose = async (page, click, files) => { const [fc] = await Promise.all([page.waitForEvent('filechooser'), click()]); await fc.setFiles(files); };
    const finished = page => page.waitForFunction(() => UP && UP.finished, null, { timeout: 90000 }).then(() => page.evaluate(() => UP.saves))
      .catch(async e => { console.log('  stuck:', JSON.stringify(await page.evaluate(() => UP && { adding: UP.adding, files: UP.files.map(f => [f.state, f.error, f.c]), step: UP.step }))); throw e; });
    const closeUp = async page => { await page.locator('.up-pop .ic[aria-label="Close"]').click(); await page.waitForFunction(() => !UP); await page.waitForTimeout(900); };

    /* ---------- every tab, both sizes, both themes: before anything is added */
    console.log(`\n${engine}: every admin tab, empty site`);
    for (const sz of ['phone', 'laptop']) for (const theme of ['light', 'dark']) {
      const { ctx, page, errs } = await open(sz, theme);
      const found = [];
      for (const t of TABS) { await page.goto(site.front + '/admin/' + t); await page.waitForTimeout(700); const r = await scan(page); if (r.hits.length || r.wide) found.push(`${t}: ${[...r.hits, r.wide && 'too wide'].filter(Boolean).join(' | ')}`); if (theme === 'light' || t === 'shop') await shot(page, `${sz}-${theme}-${t}`); }
      check(!found.length, `${sz} ${theme}: no stray text, no typed ✓ ✗ +, nothing wider than the screen`, found.join('; '));
      check(!errs.filter(e => !/Failed to load resource|404|net::ERR/.test(e)).length, `${sz} ${theme}: no errors in the page`, errs.slice(0, 2).join(' | '));
      if (sz === 'phone') {
        await page.goto(site.front + '/admin/team'); await page.waitForTimeout(700);
        const roles = await page.evaluate(() => { const t = document.querySelector('.roles-t'), td = t?.querySelector('td[data-l]');
          return t && { fits: t.getBoundingClientRect().right <= innerWidth, label: td && getComputedStyle(td, '::before').content, head: getComputedStyle(t.querySelector('tr')).display }; });
        check(roles && roles.fits && /Open & stream/.test(roles.label) && roles.head === 'none', `${sz} ${theme}: Team roles are cards, each tick named, nothing off screen`, JSON.stringify(roles));
      }
      await ctx.close();
    }

    /* ---------- the set-up lists and empty charts */
    {
      console.log(`\n${engine}: set-up lists and empty states`);
      const { ctx, page } = await open('laptop', 'light', '/admin/shop');
      const rows = await page.locator('.checks li').evaluateAll(ls => ls.map(l => ({ svg: !!l.querySelector(':scope > .i svg'), no: l.classList.contains('no'), t: l.innerText })));
      check(rows.length === 4 && rows.every(r => r.svg), 'Shop: four set-up rows, each with a drawn icon', rows.map(r => r.t.slice(0, 30)).join(' | '));
      check(rows.some(r => r.no && /Test money is not connected to PayPal/.test(r.t) && /PAYPAL_SANDBOX_CLIENT_ID/.test(r.t)), 'Shop: missing sandbox keys say what and how');
      check(/Workers & Pages → this site → Settings → Variables and Secrets/.test(await page.locator('.checks-w').first().innerText()), 'Shop: where in Cloudflare, said once under the list');
      check(!await page.locator('.sales .chart').count() && /No sales in the last 30 days/.test(await page.locator('.sales').innerText()), 'Sales: no empty chart, a sentence instead');
      await page.goto(site.front + '/admin/settings'); await page.waitForTimeout(900);
      const set = await page.locator('main, #app').first().innerText();
      check(/Email is off/.test(set) && /Phone push is off/.test(set) && /NTFY_TOPIC/.test(set) && !/README/.test(set), 'Settings: notifications say what is on or off and how, no README');
      check(/No scans yet/.test(set) && !await page.locator('.qr-chart').count(), 'Settings: no empty QR chart');
      check(/ADMIN_PASSWORD/.test(set), 'Settings: how to change the password');
      await page.goto(site.front + '/admin/list'); await page.waitForTimeout(700);
      check(/Sign-ups can’t be confirmed yet/.test(await page.locator('.sec').first().innerText()), 'Mailing list: says sign-ups can’t be confirmed while email is off');
      await ctx.close();
    }

    /* ---------- Live: the site's own date field, add and edit */
    {
      console.log(`\n${engine}: Live`);
      const { ctx, page } = await open('laptop', 'light', '/admin/live');
      check(!await page.locator('input[type=date]').count(), 'no browser date picker');
      await page.getByPlaceholder('Date — e.g. 14 March 2027').fill('2027'); await page.getByPlaceholder('City, country').fill('Testtown, DE');
      await page.getByRole('button', { name: 'Add date' }).click(); await page.waitForTimeout(400);
      check(/needs the day/.test(await page.locator('.sec .msg.err').first().innerText()) && !(await get('/api/admin/all')).shows.length, 'a year alone is not saved, and it says why');
      await page.getByPlaceholder('Date — e.g. 14 March 2027').fill('14.03.2027'); await page.getByRole('button', { name: 'Add date' }).click(); await page.waitForTimeout(1500);
      let shows = (await get('/api/admin/all')).shows;
      check(shows.length === 1 && shows[0].date === '2027-03-14' && shows[0].city === 'Testtown, DE', 'a date typed as 14.03.2027 is saved as 2027-03-14', JSON.stringify(shows));
      await page.locator('.list > div').first().getByRole('button', { name: 'Edit' }).click();
      check(await page.getByPlaceholder('Date — e.g. 14 March 2027').inputValue() !== '' && await page.getByRole('button', { name: 'Save changes' }).isVisible(), 'Edit fills the form');
      await page.getByPlaceholder('Venue / event').fill('Test Hall'); await page.getByRole('button', { name: 'Save changes' }).click(); await page.waitForTimeout(1500);
      shows = (await get('/api/admin/all')).shows;
      check(shows.length === 1 && shows[0].venue === 'Test Hall' && shows[0].date === '2027-03-14', 'saved as a change, not a second date');
      await shot(page, 'live');
      await site.api('DELETE', '/api/admin/show/' + shows[0].id);
      await ctx.close();
    }

    /* ---------- Merch */
    {
      console.log(`\n${engine}: Merch`);
      const { ctx, page } = await open('laptop', 'light', '/admin/merch');
      check(!await page.locator('input[type=file]:not([hidden])').count(), 'no browser “Choose File”');
      await page.getByRole('button', { name: 'Add item' }).click(); await page.waitForTimeout(300);
      check(/Give the item a name/.test(await page.locator('.sec .msg.err').innerText()), 'no name: refused with a message');
      await choose(page, () => page.getByRole('button', { name: 'Choose a picture' }).click(), pic); await page.waitForTimeout(300);
      check((await page.locator('.merch-prev').getAttribute('src')).startsWith('blob:') && /shirt\.png/.test(await page.locator('.merch-pic small').innerText()), 'the chosen picture is shown, with its name');
      await page.getByPlaceholder('Name — e.g. Tour shirt').fill('Test shirt'); await page.getByPlaceholder('Price — e.g. €25').fill('€25');
      await page.getByRole('button', { name: 'Add item' }).click(); await page.waitForTimeout(2500);
      let m = (await get('/api/admin/all')).merch;
      check(m.length === 1 && m[0].title === 'Test shirt' && m[0].image, 'saved with its picture', JSON.stringify(m));
      await page.locator('.list > div').first().getByRole('button', { name: 'Edit' }).click();
      await page.getByPlaceholder('Shop link (optional)').fill('https://example.com/shirt'); await page.getByRole('button', { name: 'Save changes' }).click(); await page.waitForTimeout(1500);
      m = (await get('/api/admin/all')).merch;
      check(m.length === 1 && m[0].url === 'https://example.com/shirt' && m[0].image, 'Edit changes it and keeps the picture');
      await shot(page, 'merch');
      await page.goto(site.front + '/'); await page.waitForTimeout(900);
      check(await page.locator('a.card', { hasText: 'Test shirt' }).count() === 1, 'the home page shows it');
      await site.api('DELETE', '/api/admin/merch/' + m[0].id);
      await ctx.close();
    }

    /* ---------- Add music from the editor of an existing release */
    {
      console.log(`\n${engine}: Add music into an existing release`);
      const { ctx, page, errs } = await open('laptop', 'light', '/admin/library');
      await page.getByRole('button', { name: 'New release' }).click(); await page.waitForURL(/\/p\//); await page.waitForTimeout(900);
      const slug = new URL(page.url()).pathname.split('/').pop();
      const empty = await page.locator('.tracks').innerText();
      check(/Use Add music, or drop files anywhere on this page/.test(empty) && !/drop some below/.test(empty), 'the empty editor says how to add tracks');
      check(await page.getByRole('button', { name: 'Add music' }).count() === 1 && await page.getByRole('button', { name: 'Add from library…' }).count() === 1, 'Add music and Add from library are both there');
      await shot(page, 'editor-empty');
      const ed = await page.evaluate(() => ({ h: document.documentElement.scrollHeight, folds: [...document.querySelectorAll('.ed-fold')].map(d => [d.querySelector('h4').textContent, d.open]),
        acts: [...document.querySelectorAll('.ed-acts button')].map(b => b.textContent), box: !!document.querySelector('.ed-access select, .ed-access .dd') }));
      check(ed.h < 1700, 'the editor is compact on a laptop', ed.h + ' px');
      check(JSON.stringify(ed.folds) === JSON.stringify([['Teaser', false], ['Tracklist', false], ['More', false]]) && ed.box, 'Teaser, Tracklist and More are folded; who sees it is in its own box', JSON.stringify(ed.folds));
      check(ed.acts.join('|') === 'Duplicate release|Delete release…', 'a release says “release” on its buttons', ed.acts.join('|'));
      await page.locator('.ed-access label.f').first().locator('.dd, select').first().click(); await page.getByRole('option', { name: /^Teaser/ }).click(); await page.waitForTimeout(800);
      check(await page.evaluate(() => document.querySelector('.ed-fold').open) && (await get('/api/p/' + slug)).visibility === 'teaser', 'choosing Teaser saves it and opens the teaser fields');
      await site.api('POST', '/api/admin/playlist/' + (await get('/api/p/' + slug)).id, { visibility: 'private' });
      // 1. open it and close it again with nothing: the release must stay
      await page.getByRole('button', { name: 'Add music' }).click(); await page.waitForSelector('.up-pop');
      const st = await page.evaluate(() => ({ step: UP.step, title: document.querySelector('.up-title').textContent, into: !!UP.into }));
      check(st.into && st.step === 2 && /Add music to “New release”/.test(st.title), 'it opens on Files, named after this release', JSON.stringify(st));
      await closeUp(page);
      check((await get('/api/p/' + slug)).id, 'closed with nothing added: the release is still there');
      // 2. two files
      const a = [fresh('First'), fresh('Second')];
      await page.getByRole('button', { name: 'Add music' }).click(); await page.waitForSelector('.up-pop');
      await choose(page, () => page.locator('.up-pick').click(), a); await finished(page);
      await shot(page, 'into-done', false);
      await closeUp(page);
      let p = await get('/api/p/' + slug);
      const first = p.tracks.map(t => t.id);
      check(p.tracks.length === 2, 'two tracks in the release', p.tracks.map(t => t.title).join(', '));
      // its own settings, which the popup has no card for
      const slug2 = (await site.api('POST', '/api/admin/playlist/' + p.id, { visibility: 'unlisted', download: 'promo', title: 'Kept Title' })).slug || slug;   // the address may follow the title
      await page.goto(site.front + '/p/' + slug2); await page.waitForTimeout(1200);
      await page.getByRole('button', { name: 'Edit', exact: true }).click(); await page.waitForTimeout(800);   // dropping works in the editor
      // 3. one more, dropped on the editor page
      const b = fresh('Third');
      check(await drop(page, [b]), 'dragging files over the editor shows the drop target');
      await page.waitForSelector('.up-pop');
      await page.waitForTimeout(1500);
      check(/Into “Kept Title”, after the 2 tracks already there/.test(await page.locator('.up-pop').innerText()), 'the popup says where the files go',
        JSON.stringify(await page.evaluate(() => ({ into: UP.into?.title, step: UP.step, files: UP.files.map(f => [f.state, f.error]), test: UP.test, base: UP.base, text: document.querySelector('.up-pane:not([hidden])')?.innerText.slice(0, 200) }))) + ' ERRS ' + errs.join(' | '));
      await finished(page);
      await closeUp(page);
      p = await get('/api/p/' + slug2);
      check(p.tracks.length === 3 && first.every((id, i) => p.tracks[i].id === id) && /Third/.test(p.tracks[2].title), 'the dropped file comes after the tracks that were there, in order', p.tracks.map(t => t.title).join(', '));
      check(p.visibility === 'unlisted' && p.download === 'promo' && p.title === 'Kept Title', 'its title, who can see it and “promo pool” downloads stay as they were', `${p.title} · ${p.visibility} · ${p.download}`);
      await page.reload(); await page.waitForTimeout(1200);
      check(await page.locator('.tracks .row, .tracks > div').count() >= 3, 'the editor shows all three after the upload');
      check(!errs.filter(e => !/Failed to load resource|404|net::ERR/.test(e)).length, 'no errors in the page', errs.slice(0, 3).join(' | '));
      await ctx.close();
    }
    await browser.close();
  }
} finally {
  site.stop();
  if (!process.env.KEEP) rmSync(dir, { recursive: true, force: true });
}
console.log(`\n${count - bad} of ${count} checks passed${bad ? `, ${bad} FAILED` : ''}`);
process.exit(bad ? 1 : 0);
