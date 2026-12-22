/* A new site starts simple (user test, 22 Dec 2026): the extra features start switched off on a new site, while a site
   that was set up before keeps what it has, even with nothing on it yet; the admin menu follows the Features switch at
   once, both ways; and the small fixes from the same test: Updates waits after "Turn on updates" instead of offering
   it again, the way from the admin to the public page, the sections' handle and picked-up state, the team invite
   (which releases, in the same step; the link when no mail went out), the drop area. Chromium.
   Run: PLAYWRIGHT=<folder of playwright-core> TEST_PORT=<n> node tools/upload_test/simple.mjs */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { startSite } from './site.mjs';

const pw = createRequire(import.meta.url)(process.env.PLAYWRIGHT ? resolve(process.env.PLAYWRIGHT) : 'playwright-core');
const dir = mkdtempSync(join(tmpdir(), 'mycel-simple-'));
let n = 0, bad = 0, site, browser;
const check = (ok, what, more = '') => { n++; if (!ok) bad++; console.log(ok ? '  ok  ' : '  FAIL', what, ok ? '' : more); };
const MODS = ['superfan', 'team', 'promo', 'chat', 'qr'];
const mods = async () => { const s = (await site.api('GET', '/api/site')).settings; return Object.fromEntries(MODS.map(m => [m, s['mod_' + m] === 'off' ? 'off' : 'on'])); };
const allAre = (m, v) => MODS.every(k => m[k] === v);
const STAMP = { built: '2026-12-22T04:30:00.000Z', repo: 'some-artist/my-site', branch: 'main', workflow: false };

try {
  console.log('1. a new site starts with the extra features off; a site set up before keeps them');
  site = await startSite(dir, { fresh: true, stamp: STAMP });
  let m = await mods();
  check(allAre(m, 'off'), 'a new site: Superfan pass, Team, Promo pool, Chat and notes and QR stickers start off', JSON.stringify(m));
  await site.stop(); site = await startSite(dir, { fresh: true, stamp: STAMP });
  check(allAre(await mods(), 'off'), 'they stay as they are when the site starts again');
  /* a site that was set up before this version: its database ran the migrations and has no feature switched, and it has
     no music yet. Made here from the new site above: its switches taken away, then started again */
  site.sql("DELETE FROM settings WHERE k LIKE 'mod_%'");
  check(!site.sql('SELECT COUNT(*) AS n FROM tracks')[0].n, 'that site has no tracks yet');
  await site.stop(); site = await startSite(dir, { fresh: true, stamp: STAMP });
  m = await mods();
  check(allAre(m, 'on'), 'a site set up before, even with nothing on it yet, keeps every feature on', JSON.stringify(m));
  check(!site.sql("SELECT COUNT(*) AS n FROM settings WHERE k LIKE 'mod_%'")[0].n, 'and nothing was written to it', JSON.stringify(site.sql("SELECT k, v FROM settings WHERE k LIKE 'mod_%'")));

  browser = await pw.chromium.launch();
  const open = async (path, vp = { width: 1280, height: 900 }) => {
    const ctx = await browser.newContext({ viewport: vp });
    await ctx.addCookies([{ name: 'site_s', value: site.session, url: site.front }]);
    const pg = await ctx.newPage(), errs = []; pg.on('pageerror', e => errs.push(e.message));
    await pg.route('https://raw.githubusercontent.com/**', r => r.request().url().endsWith('.yml') ? r.fulfill({ contentType: 'text/plain', body: 'name: Mycel updates\n' })
      : r.fulfill({ contentType: 'application/json', body: JSON.stringify({ versions: [] }) }));
    await pg.goto(site.front + path); await pg.waitForTimeout(800);
    return { pg, errs, ctx };
  };
  await site.api('POST', '/api/admin/settings', { first_steps: 'off', adm_menu: 'open', ...Object.fromEntries(MODS.map(k => ['mod_' + k, 'off'])) });

  console.log('\n2. the admin menu follows the Features switch at once, both ways');
  {
    const { pg, errs, ctx } = await open('/admin/features');
    const menu = () => pg.evaluate(() => [...document.querySelectorAll('.adm-nav a.adm-item')].map(a => a.getAttribute('href').split('/')[2]));
    const pick = (l, v) => pg.evaluate(([l, v]) => { const e = document.querySelector(`.mods [aria-label="${l}"]`); e.value = v; e.dispatchEvent(new Event('change', { bubbles: true })); }, [l, v]);
    const PAGES = { 'Superfan pass': ['superfans', 'pass'], Team: ['team'], 'Promo pool': ['promo'], 'QR stickers': ['qr'] };
    let had = await menu();
    check(!Object.values(PAGES).flat().some(p => had.includes(p)), 'switched off, their pages are not in the menu', had.join(' '));
    for (const [label, pages] of Object.entries(PAGES)) {
      await pick(label, 'on'); await pg.waitForTimeout(1200); const on = await menu();
      await pick(label, 'off'); await pg.waitForTimeout(1200); const off = await menu();
      check(pages.every(p => on.includes(p)) && pages.every(p => !off.includes(p)), `${label}: its page${pages.length > 1 ? 's come' : ' comes'} into the menu when switched on and leave${pages.length > 1 ? '' : 's'} when switched off`, `on: ${on.join(' ')} | off: ${off.join(' ')}`);
    }
    check(!errs.length, 'no page errors', errs.join('; '));
    await ctx.close();
  }
  for (const k of MODS) await site.api('POST', '/api/admin/settings', { ['mod_' + k]: 'on' });

  console.log('\n4. small fixes from the same test');
  {   /* the way to the public page */
    const { pg, ctx } = await open('/admin/overview');
    const who = await pg.evaluate(() => { const a = document.querySelector('.adm-nav a.adm-who, .adm-nav .adm-who-a'); return a && { tag: a.tagName, href: a.getAttribute('href'), text: a.innerText }; });
    check(who?.tag === 'A' && who.href === '/' && /See your page/.test(who.text), 'the artist’s name at the top of the admin leads to the public page, and says so', JSON.stringify(who));
    await ctx.close();
  }
  {   /* Updates: after Open GitHub the window stays and says how long; the page does not offer the button again */
    const { pg, errs, ctx } = await open('/admin/updates');
    let built = false;
    await pg.route('**/api/site', async r => { const a = await r.fetch(), j = await a.json(); if (j.mycel?.stamp) j.mycel.stamp.workflow = built; r.fulfill({ response: a, json: j }); });
    await pg.reload(); await pg.waitForSelector('.upd-state');
    check(await pg.$eval('.upd-state', e => e.dataset.state) === 'off', 'Updates: not on yet, with Turn on updates');
    await pg.click('.upd-state [data-upd="on"]');
    await pg.waitForFunction(() => document.querySelector('#modal .dlg-btns a.btn.solid')?.getAttribute('href'));
    const [gh] = await Promise.all([ctx.waitForEvent('page'), pg.click('#modal .dlg-btns a.btn.solid')]); await gh.close();
    await pg.waitForTimeout(1500);
    const w = await pg.evaluate(() => ({ open: !document.querySelector('#modal').hidden, text: document.querySelector('#modal')?.innerText || '', state: document.querySelector('.upd-state')?.dataset.state,
      turnOn: [...document.querySelectorAll('#app button, #app a')].some(b => /Turn on updates/.test(b.textContent)) }));
    check(w.open && /about three minutes/.test(w.text) && /Turning on updates/.test(w.text), 'after Open GitHub the window stays, and says what happens and that it takes about three minutes', JSON.stringify(w).slice(0, 300));
    check(w.state === 'turning' && !w.turnOn, 'and the page behind says it is turning on, without “Turn on updates”', JSON.stringify({ state: w.state, turnOn: w.turnOn }));
    await pg.evaluate(() => closeModal()); await pg.reload(); await pg.waitForSelector('.upd-state');
    const again = await pg.evaluate(() => ({ state: document.querySelector('.upd-state')?.dataset.state, turnOn: [...document.querySelectorAll('#app button, #app a')].some(b => /Turn on updates/.test(b.textContent)) }));
    check(again.state === 'turning' && !again.turnOn, 'also after a reload, while the build is on its way', JSON.stringify(again));
    built = true; await pg.waitForFunction(() => document.querySelector('.upd-state')?.dataset.state === 'ok', null, { timeout: 30000 }).catch(() => {});
    check(await pg.$eval('.upd-state', e => e.dataset.state) === 'ok', 'when the new build is there, the page says Up to date by itself');
    check(!errs.length, 'Updates: no page errors', errs.join('; '));
    await ctx.close();
  }
  {   /* Sections: a handle as big as a fingertip; held, the row lifts; dragged, the order is saved */
    const { pg, errs, ctx } = await open('/admin/sections');
    await pg.waitForSelector('.look-ord');
    const before = await pg.evaluate(() => [...document.querySelectorAll('.look-ord')].map(r => r.dataset.sec));
    const g = await pg.locator('.look-ord').nth(0).locator('.grip').boundingBox({ timeout: 3000 }).catch(() => null);
    check(g && g.width >= 44 && g.height >= 44, 'Sections: each row has a handle at least 44 px to grab', JSON.stringify(g));
    if (g) {
    const to = await pg.locator('.look-ord').nth(2).boundingBox();
    await pg.mouse.move(g.x + g.width / 2, g.y + g.height / 2); await pg.mouse.down(); await pg.waitForTimeout(250);
    const held = await pg.evaluate(() => { const r = document.querySelector('.look-ord.dragging'); return r && { tf: getComputedStyle(r).transform, sh: getComputedStyle(r).boxShadow }; });
    check(held && held.tf !== 'none' && held.sh !== 'none', 'held, the row lifts: bigger, with a shadow', JSON.stringify(held));
    await pg.mouse.move(g.x + g.width / 2, to.y + to.height * .8, { steps: 8 }); await pg.mouse.up(); await pg.waitForTimeout(1200);
    const after = await pg.evaluate(() => [...document.querySelectorAll('.look-ord')].map(r => r.dataset.sec)), saved = (await site.api('GET', '/api/site')).settings.look_order;
    check(after[0] === before[1] && after.indexOf(before[0]) >= 1 && saved === after.join(','), 'dragged by it, the section moves and the order is saved', `${before.join(',')} → ${after.join(',')} (saved ${saved})`);
    } else { check(false, 'held, the row lifts: bigger, with a shadow', 'no handle'); check(false, 'dragged by it, the section moves and the order is saved', 'no handle'); }
    check(!errs.length, 'Sections: no page errors', errs.join('; '));
    await ctx.close();
  }
  {   /* Team: which releases, in the same step as the role; no mail on this site, so the link to copy */
    site.sql(`INSERT INTO playlists(id,slug,title,kind,visibility,download,links,date,created,updated) VALUES ('up','unreleased-one','Unreleased One','release','private','off','[]','2026-06',1,1)`);
    await site.api('POST', '/api/admin/role', { name: 'listener', rights: { listen: 1 } });
    const { pg, errs, ctx } = await open('/admin/team');
    await pg.fill('input[placeholder="Name, e.g. Maya"]', 'Maya'); await pg.fill('input[placeholder="Email"]', 'maya@example.com');
    await pg.evaluate(() => { const r = [...document.querySelectorAll('[aria-label="Role"]')].pop(); r.value = 'listener'; r.dispatchEvent(new Event('change', { bubbles: true })); });
    await pg.waitForTimeout(200);
    const step = await pg.evaluate(() => { const box = document.querySelector('.add-rels'); return box && { text: box.innerText, ticks: [...box.querySelectorAll('.acc-r')].map(r => r.innerText.split('\n')[0]) }; });
    check(step && /Which releases\?/.test(step.text) && step.ticks.includes('Unreleased One'), 'Team: adding someone asks which releases, in the same step as the role', JSON.stringify(step));
    await pg.locator('.add-rels .acc-r', { hasText: 'Unreleased One' }).locator('input').check({ timeout: 3000 }).catch(() => {});
    await pg.click('button:has-text("Add & invite")'); await pg.waitForTimeout(1500);
    const dlg = await pg.evaluate(() => ({ text: document.querySelector('#modal')?.innerText || '', open: !document.querySelector('#modal').hidden, link: document.querySelector('#modal .copy-link')?.value || '' }));
    check(dlg.open && /No email went out/.test(dlg.text) && /\/api\/signin|t=/.test(dlg.link) && /Copy link/.test(dlg.text), 'no mail could go out: the page says so and shows the link to copy', JSON.stringify(dlg).slice(0, 300));
    const t = await site.api('GET', '/api/admin/team'), u = t.users.find(x => x.email === 'maya@example.com');
    check(u && u.role === 'listener' && u.access.includes('up'), 'and the ticked release is given to them', JSON.stringify(u && { role: u.role, access: u.access }));
    check(!errs.length, 'Team: no page errors', errs.join('; '));
    await ctx.close();
  }
  {   /* the drop area says that several files or a folder can go in */
    const { pg, errs, ctx } = await open('/admin/releases');
    await pg.evaluate(() => upOpen()); await pg.waitForTimeout(600);
    await pg.evaluate(() => [...document.querySelectorAll('#modal .up-type, #modal .up-opt')].find(b => /Release|Single/i.test(b.textContent))?.click()); await pg.waitForTimeout(400);
    const drop = await pg.evaluate(() => document.querySelector('.up-pick')?.innerText || '');
    check(/several|as many as you like/i.test(drop) && /folder/i.test(drop), 'the drop area says that several files or a whole folder can be dropped', drop);
    check(!errs.length, 'drop area: no page errors', errs.join('; '));
    await ctx.close();
  }
} catch (e) { bad++; console.log('FAIL', e.stack || e); }
finally { await browser?.close(); await site?.stop(); rmSync(dir, { recursive: true, force: true }); }
console.log(`\n${n - bad} of ${n} checks passed${bad ? `, ${bad} failed` : ''}`);
process.exit(bad ? 1 : 0);
