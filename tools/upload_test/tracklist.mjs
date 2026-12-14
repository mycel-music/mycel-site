/* A mix's tracklist in its editor (mixTracklist() in app.js): one row per track instead of a text field. A local site,
   a real upload made into a mix, then its editor in WebKit and Chromium, on a laptop (dark) and at 390 px (light):
   pasting a list (plain, with times, a table from DJ software), "Starts here" taking the player's time, a time typed by
   hand, the mark on a time out of order, removing with Undo, the same list as text, and one pass with one tap per
   track. What is saved is read back from the site: the lines chaptersOf() reads, so listeners get the chapters.
     PLAYWRIGHT=<folder of playwright-core> node tools/upload_test/tracklist.mjs   (SHOTS=<folder> also saves pictures)
   Needs wrangler, ffmpeg and playwright-core with its browsers. */
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { startSite, press } from './site.mjs';

const pw = createRequire(import.meta.url)(process.env.PLAYWRIGHT ? resolve(process.env.PLAYWRIGHT) : 'playwright-core');
const dir = mkdtempSync(join(tmpdir(), 'mycel-tracklist-')), shots = process.env.SHOTS && resolve(process.env.SHOTS);
if (shots) mkdirSync(shots, { recursive: true });
let n = 0, bad = 0;
const check = (ok, what, more = '') => { n++; if (!ok) bad++; console.log(ok ? '  ok  ' : '  FAIL', what, ok ? '' : more); };
const site = await startSite(dir);
const sound = (path, secs) => { const r = spawnSync('ffmpeg', ['-v', 'error', '-nostdin', '-y', '-f', 'lavfi', '-i', `sine=frequency=330:sample_rate=44100:duration=${secs}`, '-ac', '1', '-c:a', 'pcm_s16le', path]); if (r.status) throw new Error(String(r.stderr)); return path; };
const LIST = ['Hyphal Tip – Morning Spores [Substrate]', 'Ada Mire – Low Tide', 'Corda – Felt Hours', 'Nine Rooms – Paper Lantern'];
const PLAIN = LIST.map((t, i) => `0${i + 1}. ${t.replace(' – ', ' - ')}`).join('\n');
const TIMES = LIST.map((t, i) => `0${i * 2}:30 ${t}`).join('\n');
const TABLE = ['#\tTrack Title\tArtist\tBPM\tTime', ...LIST.map((t, i) => { const [a, b] = t.split(' – '); return `${i + 1}\t${b}\t${a}\t124.00\t05:1${i}`; })].join('\n');
try {
  let k = 0;
  for (const engine of ['webkit', 'chromium']) {
    const browser = await pw[engine].launch(engine === 'chromium' ? { channel: 'chromium' } : {});
    for (const [sz, vp, theme] of [['laptop', { width: 1280, height: 800 }, 'dark'], ['phone', { width: 390, height: 844 }, 'light']]) {
      const at = `${engine} ${sz}`, name = 'Tracklist mix ' + ++k, file = sound(join(dir, `mix ${k}.wav`), 600 + k);
      const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 2, hasTouch: sz === 'phone' });
      await ctx.addCookies([{ name: 'site_s', value: site.session, url: site.front, httpOnly: true, sameSite: 'Lax' }]);
      await ctx.addInitScript(t => { try { localStorage.setItem('site.theme', JSON.stringify(t)); } catch {} }, theme);
      const page = await ctx.newPage(), errs = [];
      page.on('pageerror', e => errs.push(String(e)));
      const click = async sel => { const l = page.locator(sel).first(); await l.waitFor(); await press(l, 4000); };
      await page.goto(site.front + '/admin/releases'); await page.waitForSelector('.sec');
      await page.evaluate(() => document.body.append(Object.assign(document.createElement('input'), { type: 'file', id: 'test-file', hidden: true })));
      await page.setInputFiles('#test-file', file);
      const up = await page.evaluate(async folder => { const E = await upLoad(), j = new E.Queue({ atOnce: 1 }).add(document.getElementById('test-file').files[0], { known: 'new', folder }); await j.finished; return { id: j.result?.id, error: j.error?.message }; }, name);
      if (!up.id) { check(false, `${at}: the upload`, JSON.stringify(up)); await ctx.close(); continue; }
      const mine = async () => (await (await fetch(site.front + '/api/site', { headers: { cookie: 'site_s=' + site.session } })).json()).playlists.find(p => p.title === name);
      const pl = await mine();
      await site.api('POST', '/api/admin/playlist/' + pl.id, { kind: 'mix' });
      const lines = async () => (await (await fetch(site.front + '/api/p/' + pl.slug, { headers: { cookie: 'site_s=' + site.session } })).json()).tracklist;
      const saved = async want => { let t; for (let i = 0; i < 40; i++) { t = await lines(); if (t === want) return true; await page.waitForTimeout(100); } return t ?? 'nothing'; };
      const same = (got, what) => check(got === true, `${at}: ${what}`, JSON.stringify(got));
      await page.evaluate(async s => { await loadSite(); S.edit = true; go('/p/' + s); }, pl.slug);
      await page.waitForSelector('.mtl .mtl-foot');
      const M = page.locator('.mtl'), fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
      check(/No tracks yet/.test(await M.locator('.mtl-say').innerText()) && await M.locator('.mtl-row').count() === 0, `${at}: an empty tracklist says so and offers pasting`);

      // paste: what is found is said before anything is taken
      await click('.mtl button:has-text("Paste a list")'); await page.waitForSelector('#modal textarea');
      const found = async text => { await page.fill('#modal textarea', text); return page.locator('#modal [role=status]').innerText(); };
      check(/Nothing to read yet/.test(await page.locator('#modal [role=status]').innerText()) && await page.locator('#modal button:has-text("Use this list")').isDisabled(), `${at}: nothing pasted, nothing to take`);
      check(/4 tracks found, none with a time yet\. First: Hyphal Tip – Morning Spores \[Substrate\]/.test(await found(TABLE)), `${at}: a table from DJ software becomes Artist – Title, its length column left out`, await found(TABLE));
      check(/4 tracks found, 4 with a time/.test(await found(TIMES)), `${at}: times in front of a line are kept`);
      check(/4 tracks found, none with a time yet\. First: Hyphal Tip – Morning Spores/.test(await found(PLAIN)), `${at}: numbering in front goes`);
      if (shots) await page.screenshot({ path: join(shots, `${engine}-${sz}-paste.png`) });
      await click('#modal button:has-text("Use this list")'); await page.waitForSelector('.mtl-row');
      same(await saved(LIST.join('\n')), 'the pasted list is saved as plain lines');
      check(await M.locator('.mtl-row').count() === 4 && await M.locator('.mtl-tx').first().inputValue() === LIST[0] && /0 of 4 have a time/.test(await M.locator('.mtl-say').innerText()), `${at}: the list is one row per track`);
      check(await fits(), `${at}: the rows fit the width`);
      if (shots) await page.screenshot({ path: join(shots, `${engine}-${sz}-rows.png`), fullPage: true });

      // Starts here: not without the mix playing; then the player's time
      await click('.mtl-row:nth-child(2) .mtl-st');
      check(/Play the mix first/.test(await page.locator('#toast').innerText()) && await M.locator('.mtl-at').nth(1).inputValue() === '', `${at}: Starts here asks for the mix to play first`);
      await click('.mtl-go'); await page.waitForFunction(id => P.cur()?.id === id && A.readyState > 0, up.id);
      await page.evaluate(() => { A.pause(); A.currentTime = 400; }); await page.waitForFunction(() => Math.floor(A.currentTime) === 400 && !A.seeking);
      check(/^6:40 \/ 10:0\d$/.test((await M.locator('.mtl-now').innerText()).trim()), `${at}: the strip shows where the mix is`, await M.locator('.mtl-now').innerText());
      await click('.mtl-row:nth-child(2) .mtl-st');
      check(await M.locator('.mtl-at').nth(1).inputValue() === '06:40', `${at}: Starts here puts the player’s time on the row`, await M.locator('.mtl-at').nth(1).inputValue());
      same(await saved([LIST[0], '06:40 ' + LIST[1], LIST[2], LIST[3]].join('\n')), 'and it is saved as a chapter line');

      // a time typed by hand; one out of order is marked, not saved away
      await M.locator('.mtl-at').nth(2).fill('5.00'); await M.locator('.mtl-at').nth(2).blur();
      check(await M.locator('.mtl-row.late').count() === 1 && /earlier than the track before/.test(await M.locator('.mtl-say').innerText()), `${at}: a time earlier than the track before it is marked`);
      await M.locator('.mtl-at').nth(2).fill('8'); await M.locator('.mtl-at').nth(2).blur();
      check(await M.locator('.mtl-at').nth(2).inputValue() === '08:00' && await M.locator('.mtl-row.late').count() === 0, `${at}: a number alone is minutes`);
      await saved([LIST[0], '06:40 ' + LIST[1], '08:00 ' + LIST[2], LIST[3]].join('\n')); await page.waitForTimeout(150);   // the save before has said Saved
      await M.locator('.mtl-at').nth(3).fill('soon'); await M.locator('.mtl-at').nth(3).blur();
      check(await M.locator('.mtl-at').nth(3).inputValue() === '' && /Write a time like/.test(await page.locator('#toast').innerText()), `${at}: a time that can’t be read is not taken, and says why`);
      await M.locator('.mtl-at').nth(3).fill('12:00'); await M.locator('.mtl-at').nth(3).blur();
      check(await M.locator('.mtl-row.late').count() === 1, `${at}: a time after the end of the mix is marked`);
      await M.locator('.mtl-at').nth(3).fill(''); await M.locator('.mtl-at').nth(3).blur();
      const three = [LIST[0], '06:40 ' + LIST[1], '08:00 ' + LIST[2], LIST[3]];
      same(await saved(three.join('\n')), 'typed times are saved');

      // remove and undo; the same list as text
      await click('.mtl-row:nth-child(4) .mtl-x'); same(await saved(three.slice(0, 3).join('\n')), 'a removed track is gone');
      await click('#toast button'); same(await saved(three.join('\n')), 'Undo brings it back'); await page.waitForFunction(() => document.querySelectorAll('.mtl-row').length === 4);
      await click('.mtl .seg button:has-text("Text")');
      check(await M.locator('textarea').inputValue() === three.join('\n'), `${at}: Text shows the same list as lines`, await M.locator('textarea').inputValue());
      await M.locator('textarea').fill('00:00 ' + three.join('\n')); await click('.mtl .seg button:has-text("Rows")'); await page.waitForSelector('.mtl-row');
      check(await M.locator('.mtl-at').first().inputValue() === '00:00', `${at}: a line changed as text comes back as a row`, await M.locator('.mtl-at').first().inputValue());

      // listeners get the chapters
      same(await saved('00:00 ' + three.join('\n')), 'the line changed as text is saved');
      const ch = await page.evaluate(text => chaptersOf({ tracks: [{}], tracklist: text }).map(c => (c.time || '-') + ' ' + c.title), await lines());
      check(ch[0] === '00:00 ' + LIST[0] && ch[1] === '06:40 ' + LIST[1] && ch[3] === '- ' + LIST[3], `${at}: the saved lines are the chapters listeners get`, JSON.stringify(ch));

      // one pass: one tap per track
      await M.locator('.mtl-at').nth(0).fill(''); await M.locator('.mtl-at').nth(0).blur(); await M.locator('.mtl-at').nth(1).fill(''); await M.locator('.mtl-at').nth(1).blur();
      await click('.mtl button:has-text("Set the times while listening")'); await page.waitForSelector('.mtl-big');
      check(/Track 1 of 4/i.test(await M.locator('.mtl-next').innerText()) && /Hyphal Tip/.test(await M.locator('.mtl-next b').innerText()), `${at}: one pass starts with the first track without a time`);
      await page.evaluate(() => { A.currentTime = 3; }); await page.waitForFunction(() => Math.floor(A.currentTime) === 3 && !A.seeking);
      await click('.mtl-big'); await page.waitForFunction(() => /Track 2 of 4/i.test(document.querySelector('.mtl-next')?.innerText || ''));
      check(await page.evaluate(() => !A.paused), `${at}: It starts now also starts the mix when it stood still`);
      await page.evaluate(() => { A.pause(); });
      await click('.mtl-btns button:has-text("Leave this one")');
      check(/Track 4 of 4/i.test(await M.locator('.mtl-next').innerText()) && await M.locator('.mtl-done li.has').count() === 2, `${at}: a track left without a time is passed by`, await M.locator('.mtl-next').innerText());
      if (shots) await page.screenshot({ path: join(shots, `${engine}-${sz}-pass.png`), fullPage: true });
      check(await fits(), `${at}: one pass fits the width`);
      await page.evaluate(() => { A.currentTime = 540; }); await page.waitForFunction(() => Math.floor(A.currentTime) === 540 && !A.seeking);
      await click('.mtl-big'); await page.waitForFunction(() => /Finished/i.test(document.querySelector('.mtl-next')?.innerText || ''));
      check(/3 of 4 tracks have a time/.test(await M.locator('.mtl-next').innerText()), `${at}: the end says how many have a time`, await M.locator('.mtl-next').innerText());
      const passed = ['00:03 ' + LIST[0], LIST[1], '08:00 ' + LIST[2], '09:00 ' + LIST[3]];
      same(await saved(passed.join('\n')), 'what was tapped is saved');
      await click('.mtl-btns button:has-text("Undo the last one")');
      check(/Track 4 of 4/i.test(await M.locator('.mtl-next').innerText()), `${at}: Undo takes the last time off again`);
      same(await saved(passed.slice(0, 3).concat(LIST[3]).join('\n')), 'and that is saved');
      await click('.mtl button:has-text("Back to the rows")'); await page.waitForSelector('.mtl-row');
      check(await M.locator('.mtl-at').first().inputValue() === '00:03', `${at}: back in the rows, the times are there`);

      const txt = await M.innerText();
      check(!/\b(undefined|NaN|null|false)\b/.test(txt) && !errs.length, `${at}: no stray words, no errors`, errs.join(' | '));
      await ctx.close();
    }
    await browser.close();
  }
} finally { await site.stop(); if (!shots) rmSync(dir, { recursive: true, force: true }); }
console.log(`\n${n - bad} of ${n} checks passed`);
process.exit(bad ? 1 : 0);
