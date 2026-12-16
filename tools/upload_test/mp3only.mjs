/* A track that is here as MP3 only, beside tracks with a lossless file: it comes as MP3 whatever format is chosen, and the
   page says so at the arrow, when it is pressed, under the format and on the buyer's page; the artist gets the way to
   upload the WAV. WebKit and Chromium, laptop and phone.
   PLAYWRIGHT=<folder of playwright-core> node tools/upload_test/mp3only.mjs   (SHOTS=<folder> also saves pictures) */
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { startSite, press, root } from './site.mjs';
const pw = createRequire(import.meta.url)(process.env.PLAYWRIGHT ? resolve(process.env.PLAYWRIGHT) : 'playwright-core');
const dir = mkdtempSync(join(tmpdir(), 'mycel-mp3-')), shots = process.env.SHOTS; if (shots) mkdirSync(shots, { recursive: true });
let n = 0, bad = 0; const check = (ok, what, more = '') => { n++; if (!ok) bad++; console.log(ok ? '  ok  ' : '  FAIL', what, ok ? '' : more); };
const site = await startSite(dir), sql = q => { const r = spawnSync('npx', ['wrangler', 'd1', 'execute', 'DB', '--local', '--persist-to', site.state, '-c', 'wrangler.example.jsonc', '--command', q], { cwd: root, encoding: 'utf8' }); if (r.status) throw new Error(r.stderr || r.stdout); };
try {
  const pl = (id, t) => `('${id}','${id}','${t}','release','public','free','[]',500,'2026-05',1,1)`, tr = (id, t, ll) => `('${id}','${t}','[]',200,${ll},${ll ? 9 : 0},9,NULL,150,1,1)`;
  sql(`INSERT INTO playlists(id,slug,title,kind,visibility,download,links,price,date,created,updated) VALUES ${[pl('mix', 'Salt and Static'), pl('all', 'Tape Only'), pl('ll', 'Clear Water')].join()};
    INSERT INTO tracks(id,title,links,duration,lossless,flac_size,mp3_size,sale,price,created,updated) VALUES ${[tr('a', 'Harbour Lights', 1), tr('b', 'Old Cassette', 0), tr('c', 'Paper Gulls', 1), tr('d', 'Basement Take', 0)].join()};
    INSERT INTO playlist_tracks(playlist_id,track_id,pos) VALUES ('mix','a',1),('mix','b',2),('mix','c',3),('all','b',1),('all','d',2),('ll','a',1),('ll','c',2);`);
  await site.api('POST', '/api/admin/settings', { artist: 'Test Artist' });
  const bought = async (slug, tier) => (await site.api('POST', '/api/admin/shop/test', { slug, tier })).token, orders = { mix: await bought('mix', 'lossless'), mp3: await bought('mix', 'mp3') };
  for (const engine of ['webkit', 'chromium']) { const browser = await pw[engine].launch();
    for (const [sz, vp] of [['laptop', { width: 1280, height: 800 }], ['phone', { width: 390, height: 844 }], ['narrow', { width: 320, height: 700 }]]) for (const admin of [false, true]) {
      const at = `${engine} ${sz} ${admin ? 'artist' : 'visitor'}`, ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 2, hasTouch: sz !== 'laptop' }), page = await ctx.newPage(), errs = [];
      await ctx.addInitScript(() => { if (!localStorage.getItem('site.fmt')) localStorage.setItem('site.fmt', '"wav"'); }); if (admin) await ctx.addCookies([{ name: 'site_s', value: site.session, url: site.front }]);
      page.on('pageerror', e => errs.push(String(e))); await page.route('**/dl/**', r => r.fulfill({ status: 204 }));
      const text = async q => (await page.locator(q).first().innerText()).replace(/ /g, ' '), wide = () => page.evaluate(() => document.documentElement.scrollWidth > innerWidth), shot = async name => { if (shots) await page.screenshot({ path: join(shots, `${engine}-${sz}-${admin ? 'artist' : 'visitor'}-${name}.png`), fullPage: true }); };
      const open = async slug => { await page.goto(`${site.front}/p/${slug}`); await page.waitForSelector('.row .ops a.ic'); await page.waitForTimeout(250); }, seen = () => page.locator('.row').evaluateAll(rs => rs.map(r => { const s = r.querySelector('.dl-only'); return s && !s.hidden && getComputedStyle(s).visibility === 'visible' ? r.dataset.tid : ''; }).filter(Boolean).join());
      const toastOf = async sel => { await page.evaluate(() => document.querySelector('#toast').replaceChildren()); await press(page.locator(sel)); await page.waitForTimeout(150); return text('#toast'); };
      await open('mix'); check(await seen() === 'b' && !await wide(), `${at}: “MP3 only” stands at the one track it is true for`, await seen());
      const icons = await page.locator('.row').evaluateAll(rs => rs.map(r => [...r.querySelectorAll('.ops > .ic')].map(i => Math.round(i.getBoundingClientRect().left)).join())); check(new Set(icons).size === 1, `${at}: the icons of all rows stay in their columns`, icons.join(' | '));
      const note = await text('.dl-panel'); check(/1 of 3 tracks has no lossless file here and comes as MP3, in the zip too\./.test(note), `${at}: the note under the format counts them`, note); await shot('mix');
      const t = await toastOf('.row[data-tid=b] a.dl-w'); check(/This track is here as MP3 only/.test(t) && /Upload the WAV/.test(t) === admin, `${at}: pressed, it says so${admin ? ', with the way to upload the WAV' : ''}`, t);
      check(await page.locator('.dl-miss button').count() === (admin ? 1 : 0), `${at}: ${admin ? 'under the format the artist can upload the file' : 'a visitor sees nothing about uploading'}`);
      if (admin) { await press(page.locator('.dl-miss button')); await page.waitForSelector('#modal h2'); check(/Replace the audio of “Old Cassette”/.test(await text('#modal')), `${at}: the button opens Replace audio for that track`); await page.keyboard.press('Escape'); await page.waitForTimeout(250); }
      await press(page.locator('.dl-panel .dd')); await press(page.locator('[role=option]', { hasText: 'MP3' })); await page.waitForTimeout(200); check(await seen() === '' && !/lossless file here/.test(await text('.dl-panel')), `${at}: with MP3 chosen nothing needs saying`);
      check(!/MP3 only/.test(await toastOf('.row[data-tid=b] a.dl-w')), `${at}: and the download simply starts`); await page.evaluate(() => localStorage.setItem('site.fmt', '"wav"'));
      await open('ll'); check(await page.locator('.dl-only').count() === 0 && !/no lossless/.test(await text('.dl-panel')), `${at}: a release with every file says nothing`);
      await open('all'); check(await page.locator('.dl-only').count() === 0 && await page.locator('.dl-miss button').count() === (admin ? 2 : 0), `${at}: a release of MP3s only: no label at every arrow; the artist sees both tracks to upload`);
      await page.evaluate(() => localStorage.setItem('site.fmt', '"wav"')); await page.goto(`${site.front}/order/${orders.mix}`); await page.waitForSelector('.order-tracks a'); const b = (await page.locator('.order-tracks a').allInnerTexts()).join(); check(b === 'WAV,MP3 only,WAV' && /1 of 3 tracks has no lossless file/.test(await text('.order')) && !await wide(), `${at}: the buyer’s page says it too`, b); await shot('order');
      check(/MP3 only/.test(await toastOf('.order-tracks a >> nth=1')), `${at}: also when pressed there`);
      await page.goto(`${site.front}/order/${orders.mp3}`); await page.waitForSelector('.order-tracks a'); check(!/MP3 only|no lossless/.test(await text('.order')), `${at}: bought as MP3: no word of it`);
      check(!errs.length, `${at}: no errors`, errs.join(' | ')); await ctx.close(); }
    await browser.close(); }
} catch (e) { console.log('  FAIL stopped:', e.stack || e); bad++; n++; }
finally { await site.stop(); rmSync(dir, { recursive: true, force: true }); }
console.log(`${n - bad} of ${n} checks passed`);
process.exit(bad ? 1 : 0);
