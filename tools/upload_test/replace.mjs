/* Replace audio (a track's Details, in a release's editor): a new master for a track that is already on the site.
   A local site, a real upload, then the button in WebKit and Chromium, on a laptop (dark) and at 390 px (light).
   It checks that the track keeps its id, title and plays, gets the new file's length and is marked as a new version,
   and that Cancel changes nothing.
     PLAYWRIGHT=<folder of playwright-core> node tools/upload_test/replace.mjs   (SHOTS=<folder> also saves pictures)
   Needs wrangler, ffmpeg and playwright-core with its browsers. */
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { startSite, root } from './site.mjs';
import { tone } from './files.mjs';

const pw = createRequire(import.meta.url)(process.env.PLAYWRIGHT ? resolve(process.env.PLAYWRIGHT) : 'playwright-core');
const dir = mkdtempSync(join(tmpdir(), 'mycel-replace-')), shots = process.env.SHOTS && resolve(process.env.SHOTS);
if (shots) mkdirSync(shots, { recursive: true });
let n = 0, bad = 0;
const check = (ok, what, more = '') => { n++; if (!ok) bad++; console.log(ok ? '  ok  ' : '  FAIL', what, ok ? '' : more); };
const site = await startSite(dir);
const sql = q => { const r = spawnSync('npx', ['wrangler', 'd1', 'execute', 'DB', '--local', '--persist-to', site.state, '-c', 'wrangler.example.jsonc', '--command', q], { cwd: root, encoding: 'utf8' }); if (r.status) throw new Error(r.stderr || r.stdout); };
const track = async id => (await site.api('GET', '/api/admin/all')).tracks.find(t => t.id === id);
const TITLE = 'Hyphal Tip';
try {
  let k = 0;
  for (const engine of ['webkit', 'chromium']) {
    const browser = await pw[engine].launch(engine === 'chromium' ? { channel: 'chromium' } : {});
    for (const [sz, vp, theme] of [['laptop', { width: 1280, height: 800 }, 'dark'], ['phone', { width: 390, height: 844 }, 'light']]) {
      const at = `${engine} ${sz}`, first = tone(join(dir, `first ${++k}.wav`), 6 + k / 10, 44100, 'pcm_s16le'), master = tone(join(dir, `master ${k}.wav`), 9 + k / 10, 48000, 'pcm_s24le');
      const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 2, hasTouch: sz === 'phone' });
      await ctx.addCookies([{ name: 'site_s', value: site.session, url: site.front, httpOnly: true, sameSite: 'Lax' }]);
      await ctx.addInitScript(t => { try { localStorage.setItem('site.theme', JSON.stringify(t)); } catch {} }, theme);
      const page = await ctx.newPage(), errs = [];
      page.on('pageerror', e => errs.push(String(e)));
      const click = async sel => { const l = page.locator(sel).first(); await l.waitFor(); try { await l.click({ timeout: 4000 }); } catch { await l.evaluate(b => b.click()); } };   // WebKit here sometimes lets <html> catch Playwright's click
      await page.goto(site.front + '/admin/releases'); await page.waitForSelector('.sec');
      // a track to work on, uploaded by the same engine Add music uses
      await page.evaluate(() => document.body.append(Object.assign(document.createElement('input'), { type: 'file', id: 'test-file', hidden: true })));
      await page.setInputFiles('#test-file', first);
      const up = await page.evaluate(async folder => {
        const E = await upLoad(), j = new E.Queue({ atOnce: 1 }).add(document.getElementById('test-file').files[0], { known: 'new', folder });
        await j.finished; return { state: j.state, id: j.result?.id, error: j.error?.message };
      }, 'Replace ' + k);
      if (!up.id) { check(false, `${at}: the first upload`, JSON.stringify(up)); await ctx.close(); continue; }
      await site.api('POST', '/api/admin/track/' + up.id, { title: TITLE });
      sql(`UPDATE tracks SET plays=7, created=created-90000, audio_at=NULL WHERE id='${up.id}'`);
      const before = await track(up.id), slug = (await site.api('GET', '/api/admin/all')).playlists?.find(p => p.title === 'Replace ' + k)?.slug
        || (await (await fetch(site.front + '/api/site', { headers: { cookie: 'site_s=' + site.session } })).json()).playlists.find(p => p.title === 'Replace ' + k)?.slug;
      await page.evaluate(async s => { await loadSite(); S.edit = true; go('/p/' + s); }, slug);
      let seen = false;
      const open = async () => { await click(`.row[data-tid="${up.id}"] button[title="Details"]`); await page.waitForSelector('#modal button:has-text("Replace audio")');
        if (shots && !seen) { seen = true; await page.waitForTimeout(350); await page.locator('#modal button:has-text("Replace audio")').scrollIntoViewIfNeeded(); await page.screenshot({ path: join(shots, `${engine}-${sz}-replace-details.png`) }); }
        await click('#modal button:has-text("Replace audio")'); await page.waitForSelector('.dlg-lead'); };

      await open();
      const words = await page.locator('#modal .dlg').innerText();
      check(words.includes(TITLE) && /deleted for good/.test(words) && /downloads it again gets the new file/.test(words) && /plays/.test(words), `${at}: before anything happens, the dialog says what stays, what goes and what a buyer gets`, words);
      const fit = await page.evaluate(() => { const r = document.querySelector('#modal .sheet').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth + 1 && document.documentElement.scrollWidth <= innerWidth + 1; });
      check(fit, `${at}: the dialog fits the screen`);
      if (shots) { await page.waitForTimeout(350); await page.screenshot({ path: join(shots, `${engine}-${sz}-replace-ask.png`) }); }
      await click('#modal .dlg-btns .btn:has-text("Cancel")'); await page.waitForTimeout(300);
      const same = await track(up.id);
      check(same.duration === before.duration && same.size === before.size && await page.locator('#modal').isHidden(), `${at}: Cancel changes nothing`);

      await open();
      const [fc] = await Promise.all([page.waitForEvent('filechooser'), click('#modal .dlg-btns .btn.solid')]);
      await fc.setFiles(master);
      await page.waitForSelector('.dlg.rep');
      const during = await page.locator('.dlg.rep').innerText();
      check(during.includes(TITLE) && /Keep this page open/.test(during) && await page.locator('.dlg.rep .dlg-btns .btn').innerText() === 'Stop', `${at}: while it runs it names the track and the file, and offers Stop`, during);
      if (shots) await page.screenshot({ path: join(shots, `${engine}-${sz}-replace-run.png`) });
      await page.waitForSelector('.dlg.rep', { state: 'detached', timeout: 120000 });
      await page.waitForTimeout(600);
      const after = await track(up.id);
      check(after && after.title === TITLE && after.plays === 7 && Math.abs(after.duration - (9 + k / 10)) < 0.2 && Math.abs(before.duration - (6 + k / 10)) < 0.2,
        `${at}: the same track with its title and plays, and the new file’s length`, JSON.stringify({ before: before.duration, after: after && [after.title, after.plays, after.duration] }));
      const row = await page.locator(`.row[data-tid="${up.id}"]`).innerText().catch(() => '');
      check(/new version/.test(row) && row.includes(TITLE), `${at}: the page shows it at once, marked as a new version`, row);
      const txt = await page.evaluate(() => document.body.innerText);
      check(!/\b(undefined|NaN|null|false)\b/.test(txt) && !errs.length, `${at}: no stray words, no errors`, errs.join());
      await ctx.close();
    }
    await browser.close();
  }
} finally { site.stop(); rmSync(dir, { recursive: true, force: true }); }
console.log(`\n${n - bad} of ${n} checks passed`);
process.exit(bad ? 1 : 0);
