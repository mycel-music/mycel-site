/* The upload popup (Add music), in WebKit, Chromium and Firefox, at 390 px and on a laptop, light and dark.
     PLAYWRIGHT=<folder of playwright-core> node tools/upload_test/popup.mjs [engine]
   Starts an empty local site and really uploads: six WAV files become a release (step A's "done when"), a long file a
   mix, dropped files a playlist. It checks what the site stored, that the link to the third-party notices opens in a new
   tab during an upload and the popup stays, a file that is already there, one that can't be read, a request that fails, a
   browser that can't convert, and that no page shows a stray false/null/undefined/NaN or is wider than the screen.
   SHOTS=<folder> keeps screenshots. Needs wrangler, ffmpeg and playwright-core with its browsers; downloads nothing. */
import { mkdtempSync, mkdirSync, rmSync, readFileSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { startSite } from './site.mjs';
import { tone, wav } from './files.mjs';

const pw = createRequire(import.meta.url)(process.env.PLAYWRIGHT ? resolve(process.env.PLAYWRIGHT) : 'playwright-core');
const only = process.argv[2], engines = ['webkit', 'chromium', 'firefox'].filter(e => !only || e === only);
const dir = mkdtempSync(join(tmpdir(), 'mycel-popup-')), shots = process.env.SHOTS && resolve(process.env.SHOTS);
if (shots) mkdirSync(shots, { recursive: true });
let bad = 0, count = 0;
const check = (ok, name, note = '') => { count++; if (!ok) bad++; console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${note ? `  (${note})` : ''}`); return !!ok; };
const ff = (...args) => { const r = spawnSync('ffmpeg', ['-v', 'error', '-nostdin', '-y', ...args]); if (r.status) throw new Error(String(r.stderr)); };

/* ---------------------------------------------------------------- files: generated sound only */
const NAMES = ['Spore Print', 'Under the Leaf Litter', 'Hyphal Tip', 'Night Bloom', 'Substrate', 'Rainwater'];
let albums = 0;
function makeAlbum() {   // six new files each time: the site knows a file it has seen
  const k = ++albums, album = join(dir, 'album' + k, 'Night Bloom'); mkdirSync(album, { recursive: true });
  ff('-f', 'lavfi', '-i', 'testsrc=s=900x900:d=1', '-frames:v', '1', join(album, 'cover.jpg'));
  return { cover: join(album, 'cover.jpg'), tracks: NAMES.map((t, i) => tone(join(album, `0${i + 1} ${t}.wav`), 12 + i + k / 100, 48000, 'pcm_s24le', '-metadata', `title=${t}`, '-metadata', 'album=Night Bloom', '-metadata', 'date=2026', '-metadata', `track=${i + 1}`)) };
}
const mixFor = Object.fromEntries(engines.map((e, i) => {   // 21.5 minutes, one per browser
  const p = join(dir, e, 'Live at the Test Bench.wav'); mkdirSync(join(dir, e));
  ff('-f', 'lavfi', '-i', `sine=frequency=220:sample_rate=44100:duration=${1290 + i}`, '-ac', '1', '-c:a', 'pcm_s16le', p);
  return [e, { p, sec: 1290 + i }];
}));
const loose = ['idea.wav', 'sketch b.wav', 'take.wav'].map((n, i) => tone(join(dir, n), 3 + i, 44100, 'pcm_s16le'));
const six = wav(join(dir, 'six channels.wav'), 16, 48000, 6, Array(6000).fill(1));
const bigFor = Object.fromEntries(engines.map((e, i) => [e, tone(join(dir, `big ${e}.wav`), 150 + i, 48000, 'pcm_s24le')]));   // needs several parts; one per browser, because the site knows a file it has seen

const stopFor = Object.fromEntries(engines.map((e, i) => [e, [0, 1, 2, 3, 4].map(j => tone(join(dir, `stop ${e} ${j}.wav`), 160 + i * 5 + j, 48000, 'pcm_s24le'))]));   // files that get stuck, for Stop the upload
const site = await startSite(dir);
const get = path => site.api('GET', path);
const release = async slug => get('/api/p/' + slug);
const sizes = { phone: { width: 390, height: 844 }, laptop: { width: 1280, height: 800 } };

try {
  for (const engine of engines) {
    const browser = await pw[engine].launch(engine === 'chromium' ? { channel: 'chromium' } : {});
    const open = async (sz, theme, more = {}) => {
      const ctx = await browser.newContext({ viewport: sizes[sz], deviceScaleFactor: 2, hasTouch: sz === 'phone', ...more });
      await ctx.addCookies([{ name: 'site_s', value: site.session, url: site.front, httpOnly: true, sameSite: 'Lax' }]);
      await ctx.addInitScript(t => { try { localStorage.setItem('site.theme', JSON.stringify(t)); } catch {} }, theme);
      const page = await ctx.newPage(), errs = [];
      page.on('pageerror', e => errs.push(String(e))); page.on('console', m => m.type() === 'error' && errs.push(m.text()));
      await page.goto(site.front + '/admin'); await page.waitForSelector('.sec');
      return { ctx, page, errs };
    };
    const scan = async (page, where) => {
      const r = await page.evaluate(() => {
        const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT), hits = [];
        for (let n; (n = w.nextNode());) if (/^(false|null|undefined|NaN)$|\bNaN\b|undefined/.test(n.data.trim()) && !n.parentElement.closest('script')) hits.push(n.data.trim().slice(0, 40));
        const pop = document.querySelector('.up-pop');
        return { hits, wide: document.documentElement.scrollWidth > innerWidth + 1, popWide: pop ? [...pop.querySelectorAll('*')].filter(e => e.getBoundingClientRect().width && e.getBoundingClientRect().right > innerWidth + 1).length : 0 };
      });
      check(!r.hits.length && !r.wide && !r.popWide, `${where}: no stray text, nothing wider than the screen`, [r.hits.join(' | '), r.wide && 'page too wide', r.popWide && r.popWide + ' elements too wide'].filter(Boolean).join('; '));
    };
    const shot = async (page, name) => { if (shots) { await page.waitForTimeout(350); await page.screenshot({ path: join(shots, name + '.png') }); } };
    const choose = async (page, click, files) => { const [fc] = await Promise.all([page.waitForEvent('filechooser'), click()]); await fc.setFiles(files); };
    const up = page => page.evaluate(() => UP && { step: UP.step, kind: UP.kind, finished: UP.finished, p: UP.p, min: UP.min, slug: UP.pl?.slug, title: UP.title, files: UP.files.map(f => f.state), myc: UP.myc?.info(), test: UP.test });
    const done = (page, ms = 120000) => page.waitForFunction(() => UP && UP.finished, null, { timeout: ms });
    const saved = page => page.evaluate(() => UP ? UP.saves : null);

    /* ---------- a release of six WAV files, from the button: every size, light and dark */
    for (const sz of ['phone', 'laptop']) for (const theme of ['light', 'dark']) {
      const tag = `${engine}-${sz}-${theme}`, { ctx, page, errs } = await open(sz, theme), { tracks, cover } = makeAlbum();
      console.log(`\n${tag}: a release from Add music`);
      await page.route('**/api/admin/upload/track', async r => { await new Promise(ok => setTimeout(ok, 1200)); r.continue(); });   // so the upload lasts long enough to click around
      await scan(page, 'library');
      await page.getByRole('button', { name: 'Add music' }).first().click();
      await page.waitForSelector('.up-pop'); await shot(page, `${tag}-01-type`); await scan(page, 'type');
      check((await up(page)).step === 1, 'Add music asks for the type first');
      await page.locator('.up-pane:not([hidden]) .up-opt', { hasText: 'A release' }).click();
      await page.waitForFunction(() => UP.test); check((await up(page)).test.ok, 'the self-test passes before a file is chosen');
      await shot(page, `${tag}-02-files-empty`); await scan(page, 'files, empty');
      await choose(page, () => page.locator('.up-pick').click(), [...tracks, cover]);
      await page.waitForFunction(() => UP.files.length === 6 && UP.pl);
      const st = await up(page);
      check(st.title === 'Night Bloom' && st.kind === 'release', 'the title comes from the album tag', st.title);
      await page.waitForFunction(() => UP.files.some(f => f.state === 'conv' || f.state === 'up'));
      await shot(page, `${tag}-03-files`); await scan(page, 'files, uploading');
      check(await page.locator('.up-row').count() === 6 && /12 · WAV · 24 bit · 48 kHz → FLAC \+ MP3 320/.test(await page.locator('.up-row .up-what small').first().innerText()), 'a row per file, with its length and format', await page.locator('.up-row .up-what small').first().innerText());
      check(/^\d of 6 · /.test(await page.locator('.up-line').innerText()), 'the header line counts the files', await page.locator('.up-line').innerText());

      /* the link to the notices, during the upload */
      const [tp] = await Promise.all([ctx.waitForEvent('page'), page.locator('.up-legal').click()]);
      await tp.waitForLoadState();
      check(new URL(tp.url()).pathname.replace(/\.html$/, '') === '/third-party' && /LAME/.test(await tp.locator('body').innerText()), 'the link opens the third-party notices in a new tab', tp.url());
      const during = await up(page);
      check(during && !during.finished && await page.locator('.up-pop').isVisible() && new URL(page.url()).pathname === '/admin', 'the popup stays and the upload goes on', JSON.stringify(during?.files));
      await tp.close();

      /* details and access, while it uploads */
      await page.getByRole('button', { name: 'Next: Details' }).click(); await shot(page, `${tag}-04-details`); await scan(page, 'details');
      const t2 = page.getByLabel('Title of track 2'); await t2.fill('Leaf Litter (edit)'); await t2.blur();
      const label = page.locator('.up-pane:not([hidden]) label.f', { hasText: 'Label' }).locator('input'); await label.fill('Bench Records'); await label.blur();
      await page.getByRole('button', { name: 'Next: Access' }).click(); await shot(page, `${tag}-05-access`); await scan(page, 'access');
      { const t = await page.locator('.up-pane:not([hidden]) .up-opt', { hasText: 'Teaser' }).innerText(); check(/coming soon\. Nobody can hear it yet\./.test(t) && /text for visitors/.test(t) && /Planned for later: collecting pre-orders/.test(t), 'Teaser says what it does, and what is planned', t.replace(/\s+/g, ' ')); }
      await page.locator('.up-pane:not([hidden]) .up-opt', { hasText: 'Public' }).click();
      await page.locator('.up-checks input').check();
      await page.getByRole('button', { name: 'Finish' }).click(); await shot(page, `${tag}-06-done-waiting`); await scan(page, 'done, still uploading');
      const mid = await up(page);
      if (!mid.finished) {
        check((await release(mid.slug)).visibility === 'private', 'it stays private while files are missing');
        await page.getByRole('button', { name: 'Carry on in the corner' }).click();
        check(/^Uploading \d of 6$/.test(await page.locator('.up-pill').innerText()) && !await page.locator('.up-pop').isVisible(), 'closing makes it a pill', await page.locator('.up-pill').innerText());
        await shot(page, `${tag}-07-pill`); await scan(page, 'pill');
        await page.locator('.up-pill').click();
      } else check(false, 'the upload was still running at the last step');
      await done(page); await saved(page); await page.waitForTimeout(300); await saved(page);
      await shot(page, `${tag}-08-done`); await scan(page, 'done');
      const end = await up(page);
      check(end.p === 1 && end.myc?.done !== false && end.files.every(s => s === 'done'), 'all six are done and the bar is full', JSON.stringify(end.files));
      await page.waitForFunction(() => UP.myc?.info()?.done, null, { timeout: 5000 }).then(() => check(true, 'the mycelium is complete at 100 %'), () => check(false, 'the mycelium is complete at 100 %'));
      const r = await release(end.slug);
      check(r.title === 'Night Bloom' && r.kind === 'release' && r.label === 'Bench Records' && r.date === '2026', 'the release has its title, label and date', `${r.title} · ${r.label} · ${r.date}`);
      check(r.tracks.length === 6 && r.tracks.map(t => t.title).join('|') === NAMES.map((n, i) => i === 1 ? 'Leaf Litter (edit)' : n).join('|'), 'six tracks in the order of their numbers, with the title that was changed', r.tracks.map(t => t.title).join('|'));
      check(r.visibility === 'public' && r.download === 'free', 'who can hear it is applied at the end', `${r.visibility}, downloads ${r.download}`);
      check(!!r.cover, 'the picture among the files is the cover');
      check(r.tracks.every(t => t.duration > 11 && t.formats?.includes('flac')), 'every track has its FLAC and its length');
      await page.locator('.up-step').nth(1).click(); await shot(page, `${tag}-09-files-done`); await scan(page, 'files, done');
      await page.locator('.up-step').nth(4).click();
      await page.locator('.up-pane:not([hidden]) .up-opt', { hasText: 'Make a private link' }).click();
      await page.waitForSelector('.up-linkrow input');
      check(/\/p\/night-bloom[\w-]*\?k=[\w-]+$/.test(await page.locator('.up-linkrow input').inputValue()), 'a private link can be made', await page.locator('.up-linkrow input').inputValue());
      await page.locator('.up-pane:not([hidden]) .up-opt', { hasText: 'Open the page' }).click();
      await page.waitForFunction(() => location.pathname.startsWith('/p/') && document.querySelectorAll('.row').length >= 6);
      check(!await page.locator('.up-pop').count(), 'Open the page shows the release and closes the popup', page.url());
      await scan(page, 'the release page');
      check(!errs.length, 'no errors in the page', errs.slice(0, 3).join(' | '));
      await ctx.close();
    }

    /* ---------- the other ways in and the things that go wrong: once per engine, on a laptop */
    {
      const { ctx, page, errs } = await open('laptop', 'light');
      const pane = sel => page.locator('.up-pane:not([hidden]) ' + sel);
      const closeUp = async () => { await saved(page); await page.locator('.up-pop .ic[aria-label="Close"]').click(); await page.waitForFunction(() => !UP); await page.waitForTimeout(600); };
      /* files dropped on the page: read in the page from the test's own files */
      const drop = async (paths, type = 'drop') => {
        const files = paths.map(p => ({ name: p.split('/').pop(), b64: readFileSync(p).toString('base64') }));
        return page.evaluate(({ files, type }) => {
          const dt = new DataTransfer();
          for (const f of files) dt.items.add(new File([Uint8Array.from(atob(f.b64), c => c.charCodeAt(0))], f.name, { type: 'audio/wav' }));
          const fire = t => document.body.dispatchEvent(new DragEvent(t, { dataTransfer: dt, bubbles: true, cancelable: true }));
          fire('dragenter'); const shown = !!document.querySelector('.up-drop');
          if (type === 'drop') { fire('dragover'); fire('drop'); }
          return shown;
        }, { files, type });
      };
      console.log(`\n${engine}: dropped files`);
      check(await drop(loose), 'dragging files over the admin page shows the target');
      await page.waitForFunction(() => UP && UP.files.length === 3 && UP.pl);
      check(!await page.locator('.up-drop').count(), 'the target goes away after the drop');
      let st = await up(page);
      check(st.kind === 'loose' && st.step === 2, 'three files with nothing in common are guessed as loose tracks, and the type is not asked', `${st.kind}, step ${st.step}`);
      await shot(page, `${engine}-10-dropped`); await scan(page, 'dropped files');
      await done(page); await saved(page);
      let r = await release(st.slug);
      check(r.kind === 'playlist' && r.visibility === 'private' && r.tracks.length === 3, 'they are a private playlist', `${r.kind}, ${r.visibility}, ${r.tracks.length} tracks`);
      await closeUp();

      console.log(`\n${engine}: a file that is already on the site`);
      await drop([loose[0]]);
      await page.waitForFunction(() => UP && UP.finished);
      st = await up(page);
      check(st.files[0] === 'skip' && /Already on your site/.test(await page.locator('.up-known').innerText()), 'it is not uploaded again, and the row says so', st.files[0]);
      await shot(page, `${engine}-11-known`); await scan(page, 'a known file');
      await saved(page);
      const oldId = r.tracks.find(t => t.title === 'idea').id;
      r = await release(st.slug);
      check(r.tracks.length === 1 && r.tracks[0].id === oldId, 'the track that is there joins the new release');
      await page.locator('.up-known button', { hasText: 'Replace the audio' }).click();
      await page.waitForFunction(() => UP.files[0].state === 'done'); await saved(page);
      check((await release(st.slug)).tracks[0].id === oldId, 'Replace the audio keeps the track and sends the file again');
      await closeUp();

      console.log(`\n${engine}: a file that can't be read, and one whose request fails`);
      site.proxy.cut = 0; site.proxy.rules.length = 0;   // an answer that fails, once (a cut connection Chromium sends again by itself, unseen)
      site.proxy.rules.push(e => { if (e.path.endsWith('/mpu/part') && e.n === 2 && !site.proxy.cut) { site.proxy.cut = 1; return { status: 503 }; } });
      await page.getByRole('button', { name: 'Add music' }).first().click();
      await pane('.up-opt').filter({ hasText: 'A release' }).click();
      const errRow = page.waitForFunction(() => document.querySelector('.up-row[data-state="err"] .up-err')?.textContent, null, { timeout: 90000 }).then(x => x.jsonValue());   // it may be over within seconds
      await choose(page, () => page.locator('.up-pick').click(), [six, bigFor[engine]]);
      await page.waitForFunction(() => UP.files.some(f => f.state === 'fail'));
      check(/6 channels/.test(await page.locator('.up-row[data-state="fail"] .up-err').innerText()), 'the row says why the file can’t be read', await page.locator('.up-row[data-state="fail"] .up-err').innerText());
      const errText = await errRow;
      check(/(Lost the connection|The site did not answer)\. Trying again in \d+ s/.test(errText), 'a request that fails is said in the row, with the seconds until the next try', errText);
      await shot(page, `${engine}-12-errors`); await scan(page, 'errors');
      const m1 = await page.evaluate(() => UP.myc.info().shown); await page.waitForTimeout(700);
      check(await page.evaluate(() => document.querySelector('.up-row[data-state="err"]') ? UP.myc.info().shown : -1) === m1 || !await page.locator('.up-row[data-state="err"]').count(), 'the mycelium waits while the upload waits');
      await done(page); st = await up(page);
      check(st.files.join() === 'done,fail' || st.files.join() === 'fail,done', 'the other file still arrives', st.files.join());
      check(/1 not uploaded/.test(await page.locator('.up-line').innerText()), 'the header says one is missing', await page.locator('.up-line').innerText());
      await page.locator('.up-step').nth(3).click(); await pane('.up-opt').filter({ hasText: 'Public' }).click();
      await saved(page);
      check((await release(st.slug)).visibility === 'private', 'it stays private while a file is missing');
      await page.locator('.up-step').nth(1).click();
      await page.locator('.up-row[data-state="fail"] button', { hasText: 'Take it out' }).click();
      await page.waitForFunction(() => UP.files.length === 1); await saved(page);
      check((await release(st.slug)).visibility === 'public', 'once the missing file is taken out, it becomes public');
      await closeUp();

      console.log(`\n${engine}: Stop the upload`);
      site.proxy.rules.length = 0;
      site.proxy.rules.push(e => { if (e.path.endsWith('/mpu/part') && e.n >= 2) return { status: 503 }; });   // the large file never gets past its first part
      const lib = async () => (await get('/api/admin/all')).tracks.length;
      const begin = async files => {
        await page.getByRole('button', { name: 'Add music' }).first().click();
        await pane('.up-opt').filter({ hasText: 'A release' }).click();
        await choose(page, () => page.locator('.up-pick').click(), files);
        await page.waitForFunction(n => UP.files.length === n && UP.files.filter(f => f.state === 'done').length === n - 1 && UP.files.some(f => f.retry > Date.now()), files.length, { timeout: 120000 });
      };
      /* keep what has arrived */
      let n0 = await lib();
      await begin([...makeAlbum().tracks, stopFor[engine][0]]);
      check(await page.locator('.up-stop-b').isVisible() && await page.locator('.up-stop').isHidden(), 'while it uploads, the header offers Stop the upload');
      await page.locator('.up-step').nth(3).click(); await pane('.up-opt').filter({ hasText: 'Public' }).click();
      await page.locator('.up-stop-b').click();
      let ask = await page.locator('.up-stop').innerText();
      check(/Stop the upload\?\s*6 of 7 have arrived/.test(ask) && /Carry on/.test(ask) && /Stop, keep the 6 files/.test(ask) && /Stop and delete the 6 new files/.test(ask), 'it asks first, and says what has arrived', ask.replace(/\s+/g, ' '));
      await shot(page, `${engine}-16-stop`); await scan(page, 'stop the upload');
      await page.keyboard.press('Escape');
      check(await page.locator('.up-stop').isHidden() && await page.evaluate(() => UP && !UP.min && UP.files.length === 7), 'Escape takes the question away and the upload goes on');
      await page.locator('.up-stop-b').click(); await page.locator('.up-stop button', { hasText: 'Stop, keep' }).click();
      await page.waitForFunction(() => UP.finished); await saved(page);
      st = await up(page); r = await release(st.slug);
      check(st.step === 5 && st.files.join() === 'done,done,done,done,done,done' && await page.locator('.up-stop-b').isHidden(), 'stopped: the six files stay in the popup, on its last step', `step ${st.step}, ${st.files.join()}`);
      check(r.tracks?.length === 6 && r.visibility === 'private', 'the release has its six tracks and stays private, though Public was chosen', `${r.tracks?.length} tracks, ${r.visibility}`);
      check(await lib() === n0 + 6, 'nothing of the stopped file is in the library');
      await scan(page, 'stopped, kept');
      await closeUp();
      /* delete what has arrived */
      n0 = await lib();
      await begin([...makeAlbum().tracks, stopFor[engine][1]]);
      st = await up(page);
      await page.locator('.up-stop-b').click(); await page.locator('.up-stop button', { hasText: 'Stop and delete' }).click();
      await page.waitForFunction(() => !UP); await page.waitForTimeout(1500);
      r = await release(st.slug);
      check(!r.tracks && await lib() === n0, 'Stop and delete: the draft and its six tracks are gone', `${JSON.stringify(r).slice(0, 80)}, library ${await lib()} (was ${n0})`);
      /* nothing has arrived */
      await page.getByRole('button', { name: 'Add music' }).first().click();
      await pane('.up-opt').filter({ hasText: 'A release' }).click();
      await choose(page, () => page.locator('.up-pick').click(), [stopFor[engine][2]]);
      await page.waitForFunction(() => UP.files.length === 1 && UP.pl && UP.files[0].sent > 0, null, { timeout: 120000 });
      st = await up(page);
      await page.locator('.up-stop-b').click();
      ask = await page.locator('.up-stop').innerText();
      check(/Nothing has arrived yet/.test(ask) && await page.locator('.up-stop button:visible').count() === 2, 'with nothing arrived there is only Carry on and Stop', ask.replace(/\s+/g, ' '));
      await page.locator('.up-stop button.danger').click();
      await page.waitForFunction(() => !UP); await page.waitForTimeout(1500);
      r = await release(st.slug);
      check(!r.tracks && await lib() === n0, 'Stop with nothing arrived leaves no draft behind', JSON.stringify(r).slice(0, 80));
      /* a file that was on the site before joins the draft: deleting leaves it alone */
      const had = makeAlbum().tracks[0];
      site.proxy.rules.length = 0;
      await page.getByRole('button', { name: 'Add music' }).first().click();
      await pane('.up-opt').filter({ hasText: 'A release' }).click();
      await choose(page, () => page.locator('.up-pick').click(), [had]);
      await done(page); await saved(page);
      /* this release becomes public; then a file is added, and stopped */
      await page.locator('.up-step').nth(3).click(); await pane('.up-opt').filter({ hasText: 'Public' }).click(); await pane('.check input').check();
      await saved(page); st = await up(page);
      check((await release(st.slug)).visibility === 'public', 'a finished release is public');
      const stuck = e => { if (e.path.endsWith('/mpu/part') && e.n >= 2) return { status: 503 }; };
      site.proxy.rules.push(stuck);
      await page.locator('.up-step').nth(1).click();
      await choose(page, () => pane('button').filter({ hasText: 'Add more files' }).click(), [stopFor[engine][3]]);
      await page.waitForFunction(() => UP.files.length === 2 && UP.files.some(f => f.retry > Date.now()), null, { timeout: 120000 });
      await page.locator('.up-stop-b').click();
      check(!await page.locator('.up-stop button', { hasText: 'delete' }).filter({ visible: true }).count(), 'a release that is public already can’t be deleted by stopping');
      await page.locator('.up-stop button', { hasText: 'Stop, keep' }).click();
      await page.waitForFunction(() => UP.finished); await saved(page);
      r = await release(st.slug);
      const all = (await get('/api/admin/all')).tracks;
      check(r.visibility === 'public' && r.download === 'free' && r.tracks.length === 1, 'and it stays public, with its downloads', `${r.visibility}, ${r.download}, ${r.tracks?.length} track`);
      const hadId = r.tracks[0].id;
      await closeUp();
      n0 = all.length;
      await begin([makeAlbum().tracks[1], stopFor[engine][4]]);
      await choose(page, () => pane('button').filter({ hasText: 'Add more files' }).click(), [had]);
      await page.waitForFunction(() => UP.files.some(f => f.state === 'skip')); await saved(page);
      await page.locator('.up-stop-b').click();
      ask = await page.locator('.up-stop').innerText();
      check(/2 of 3 have arrived/.test(ask) && /delete the 1 new file/.test(ask), 'the button counts only the new file', ask.replace(/\s+/g, ' '));
      site.proxy.rules.push(e => e.method === 'DELETE' && e.path.startsWith('/api/admin/track/') ? { status: 500 } : undefined);
      await page.locator('.up-stop button', { hasText: 'Stop and delete' }).click();
      await page.waitForFunction(() => /could not be deleted/.test(document.querySelector('#toast')?.textContent || ''), null, { timeout: 15000 }).catch(() => {});
      check(/1 track could not be deleted/.test(await page.locator('#toast').innerText()), 'a delete that fails is said', await page.locator('#toast').innerText());
      const after = (await get('/api/admin/all')).tracks;
      check(after.some(t => t.id === hadId) && after.length === n0 + 1, 'the file that was there before is still there', `${after.length}, was ${n0}`);
      /* stopped while the site is adding the track to the library */
      site.proxy.rules.length = 0; n0 = after.length;
      const before = new Set(after.map(t => t.id));
      let reg = 0;
      site.proxy.rules.push(e => { if (e.path === '/api/admin/upload/track') { reg++; return 'mute'; } });   // the site adds it, the browser never hears of it
      await page.getByRole('button', { name: 'Add music' }).first().click();
      await pane('.up-opt').filter({ hasText: 'A release' }).click();
      await choose(page, () => page.locator('.up-pick').click(), [makeAlbum().tracks[2]]);
      await page.waitForFunction(() => UP.files.some(f => f.retry > Date.now()), null, { timeout: 60000 });
      check(reg > 0 && (await get('/api/admin/all')).tracks.some(t => !before.has(t.id)), 'the track got into the library unseen');
      await page.locator('.up-stop-b').click(); await page.locator('.up-stop button.danger').click();
      await page.waitForFunction(() => /^Stopped/.test(document.querySelector('#toast')?.textContent || ''), null, { timeout: 15000 }).catch(() => {});
      check((await get('/api/admin/all')).tracks.every(t => before.has(t.id)), 'stopping takes it out again');
      site.proxy.rules.length = 0; await page.waitForTimeout(800);

      console.log(`\n${engine}: a mix, with originals kept`);
      const mix = mixFor[engine].p;
      await page.getByRole('button', { name: 'Add music' }).first().click();
      await pane('.up-opt').filter({ hasText: 'A mix or live set' }).click();
      await choose(page, () => page.locator('.up-pick').click(), [mix]);
      await page.waitForFunction(() => UP.files.length === 1 && UP.pl);
      await pane('.up-opt').filter({ hasText: 'Keep my originals' }).click();
      check(await page.evaluate(() => UP.files[0].keep === true), 'Keep my originals counts for a file that is not finished');
      await shot(page, `${engine}-13-mix`); await scan(page, 'a mix');
      check(await page.locator('.up-row.big').count() === 1 && /^\d+ %/.test(await page.locator('.up-line').innerText()), 'one long file has a large row and a percentage', await page.locator('.up-line').innerText());
      await page.getByRole('button', { name: 'Next: Details' }).click();
      const tl = pane('textarea').first(); await tl.fill('00:00 Test Artist – Spore Print\n06:40 Guest – Rainwater'); await tl.blur();
      await shot(page, `${engine}-14-mix-details`); await scan(page, 'a mix, details');
      await done(page, 240000); await saved(page);
      st = await up(page); r = await release(st.slug);
      if (!r.tracks?.length) console.log('   ', JSON.stringify(st), await page.evaluate(() => UP.files.map(f => [f.state, f.error, f.id, f.job?.state])), JSON.stringify(r).slice(0, 300));
      check(r.tracks?.length === 1 && Math.round(r.tracks[0].duration) === mixFor[engine].sec && /06:40 Guest/.test(r.tracklist || ''), 'the mix is one track of 21.5 minutes with its tracklist', `${r.tracks?.length} track, ${Math.round(r.tracks?.[0]?.duration)} s`);
      check(r.tracks?.[0] && site.object(`originals/${r.tracks[0].id}.wav`, join(dir, 'orig.wav')) && readFileSync(join(dir, 'orig.wav')).equals(readFileSync(mix)), 'the original is stored, byte for byte');
      await closeUp();
      await ctx.close();

      console.log(`\n${engine}: dropped on a phone, and a browser that can't convert`);
      const ph = await open('phone', 'dark');
      await ph.page.evaluate(() => 0);
      const { tracks: more } = makeAlbum();
      await ph.page.route('**/static/vendor/**', r => r.abort());
      await ph.page.getByRole('button', { name: 'Add music' }).first().click();
      await ph.page.locator('.up-pane:not([hidden]) .up-opt', { hasText: 'A release' }).click();
      await ph.page.waitForSelector('.up-no');
      check(!await ph.page.locator('.up-pick').count() && /could not start|can’t convert/.test(await ph.page.locator('.up-no').innerText()), 'without the encoders the popup says so before a file is chosen', await ph.page.locator('.up-no').innerText());
      await shot(ph.page, `${engine}-15-cannot`); await scan(ph.page, 'a browser that can’t');
      void more;
      await ph.ctx.close();
      /* only FLAC comes out wrong: the MP3 check passes, and it still can't upload */
      const fl = await open('phone', 'light'), code = readFileSync(join(process.cwd(), 'public/static/upload-worker.js'), 'utf8').replace(/EXPECT = \{ flac: \d+/, 'EXPECT = { flac: 1');
      await fl.page.route('**/static/upload-worker.js', r => r.fulfill({ body: code, contentType: 'text/javascript' }));
      const lists = async () => (await get('/api/site')).playlists.length, n1 = await lists();
      await fl.page.getByRole('button', { name: 'Add music' }).first().click();
      await fl.page.locator('.up-pane:not([hidden]) .up-opt', { hasText: 'A release' }).click();
      await fl.page.waitForSelector('.up-no');
      const t = (await up(fl.page)).test;
      check(code.includes('flac: 1,') && t.mp3 === true && t.flac === false && t.ok === false, 'only the FLAC check fails', JSON.stringify({ ok: t.ok, flac: t.flac, mp3: t.mp3 }));
      check(!await fl.page.locator('.up-pick').count() && /can’t convert music, so it can’t upload/.test(await fl.page.locator('.up-no').innerText()), 'then it can’t upload either, and the popup says so');
      await fl.page.evaluate(b64 => upAdd([{ path: 'x.wav', file: new File([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], 'x.wav', { type: 'audio/wav' }) }]), readFileSync(loose[0]).toString('base64'));
      check(await fl.page.evaluate(() => !UP.q && !UP.files.length && !UP.pl) && await lists() === n1, 'files dropped on it are not taken, and no draft is made');
      await shot(fl.page, `${engine}-17-no-flac`); await scan(fl.page, 'a browser without FLAC');
      await fl.ctx.close();
      check(!errs.filter(e => !/Failed to load resource|404|net::ERR/.test(e)).length, 'no errors in the page', errs.slice(0, 3).join(' | '));
    }
    await browser.close();
  }
} finally {
  site.stop();
  if (!process.env.KEEP) rmSync(dir, { recursive: true, force: true });
}
console.log(`\n${count - bad} of ${count} checks passed${bad ? `, ${bad} FAILED` : ''}`);
process.exit(bad ? 1 : 0);
