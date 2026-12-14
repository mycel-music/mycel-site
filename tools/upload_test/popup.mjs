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
const ownPic = join(dir, 'own cover.png'); ff('-f', 'lavfi', '-i', 'testsrc2=s=700x500:d=1', '-frames:v', '1', ownPic);   // a cover you choose yourself
const loose = ['idea.wav', 'sketch b.wav', 'take.wav'].map((n, i) => tone(join(dir, n), 3 + i, 44100, 'pcm_s16le'));
const six = wav(join(dir, 'six channels.wav'), 16, 48000, 6, Array(6000).fill(1));
const bigFor = Object.fromEntries(engines.map((e, i) => [e, tone(join(dir, `big ${e}.wav`), 150 + i, 48000, 'pcm_s24le')]));   // needs several parts; one per browser, because the site knows a file it has seen
const heldFor = Object.fromEntries(engines.map((e, i) => [e, tone(join(dir, `held ${e}.wav`), 180 + i, 48000, 'pcm_s24le')]));   // its own file: the held-back test needs one the site does not know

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
      await page.goto(site.front + '/admin/releases'); await page.waitForSelector('.sec');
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
      { const t = (await page.locator('.up-pane:not([hidden])').innerText()).replace(/\s+/g, ' ');
        check(/Everything starts private: only you can hear it\. You choose who else can in step 4, Access\./.test(t) && /show it as a teaser \(“coming soon”\) that visitors can’t hear yet/.test(t)
          && /becomes a chapter listeners can jump to/.test(t) && /SoundCloud, Mixcloud or YouTube, you can add its link later in Admin → Mixes & press/.test(t) && /B-sides, rarities and your back catalogue/.test(t), 'each type says what it is for, and that everything starts private');
        const tops = await page.locator('.up-type').evaluateAll(x => x.map(e => [...e.querySelectorAll('.up-why')].map(y => y.getBoundingClientRect().top)));
        check(tops.length === 3 && tops.every(x => x.length === 2) && (sz === 'phone' || tops.every(x => x.every((t, j) => Math.abs(t - tops[0][j]) <= 1))), 'each type has two short parts, which line up across the cards on a laptop', JSON.stringify(tops));
        const last = await page.locator('.up-type').last().locator('b').boundingBox(), foot = await page.locator('.up-foot').boundingBox();
        check(last.y + last.height < foot.y, 'all three names can be seen without scrolling', `${Math.round(foot.y - last.y - last.height)} px above the footer`);
        const a = await page.locator('.up-type .up-art').evaluateAll(x => x.map(e => { const r = e.getBoundingClientRect(), c = e.parentElement.getBoundingClientRect(); return { w: r.width, h: r.height, part: r.width / c.width, shapes: e.querySelectorAll('circle, path').length, hid: e.getAttribute('aria-hidden') }; }));
        check(a.length === 3 && a.every(x => x.shapes && x.hid === 'true' && (sz === 'phone' ? Math.abs(x.w - 64) < 1 && Math.abs(x.h - 64) < 1 : x.part > .98 && Math.abs(x.w / x.h - 1.6) < .05)), 'each type has its drawing: a small square on a phone, the top of the card on a laptop', a.map(x => `${Math.round(x.w)}×${Math.round(x.h)}`).join(', ')); }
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
      { const lr = await page.evaluate(() => { const r = document.querySelector('.up-lrow'), b = r.querySelector('b'); return [r.getBoundingClientRect().height, b.getBoundingClientRect().height]; });
        check(lr[0] < lr[1] * 1.5, 'the header line stays on one line', lr.map(Math.round).join(' / '));
        const touch = await page.evaluate(() => matchMedia('(pointer: coarse)').matches), note = page.locator('.up-pane:not([hidden]) .up-phone');
        check(touch ? /Keep this page open/.test(await note.innerText()) && await note.locator('svg').count() === 1 : !await note.count(), touch ? 'a phone or tablet: a plain note on what to expect' : 'no phone note with a mouse', `touch: ${touch}`); }

      /* the link to the notices, during the upload */
      const [tp] = await Promise.all([ctx.waitForEvent('page'), page.locator('.up-legal').click()]);
      await tp.waitForLoadState();
      check(new URL(tp.url()).pathname.replace(/\.html$/, '') === '/third-party' && /LAME/.test(await tp.locator('body').innerText()), 'the link opens the third-party notices in a new tab', tp.url());
      const during = await up(page);
      check(during && !during.finished && await page.locator('.up-pop').isVisible() && new URL(page.url()).pathname === '/admin/releases', 'the popup stays and the upload goes on', JSON.stringify(during?.files));
      await tp.close();

      /* details and access, while it uploads */
      await page.getByRole('button', { name: 'Next: Details' }).click(); await shot(page, `${tag}-04-details`); await scan(page, 'details');
      /* your own cover while the files upload (iPhone, 2 Dec 2026: "Uploading image", then nothing). The connection is lost
         twice: it says so, with Try again, which works. The picture from the files never replaces it later. */
      let ownCover = null;
      { const msg = page.locator('.up-pane:not([hidden]) .up-coverrow .msg');
        await page.waitForFunction(() => UP.cover, null, { timeout: 30000 }).catch(() => {});
        check(/Found in your files/.test(await msg.innerText()), 'the picture among the files is found', await msg.innerText());
        let lost = 0; const errsBefore = errs.length;
        await page.route('**/api/admin/img/*', r => { if (lost < 2) { lost++; return r.abort(); } ownCover ||= new URL(r.request().url()).pathname.split('/').pop().replace(/(_s)?\.jpg$/, ''); return r.continue(); });
        await choose(page, () => page.getByRole('button', { name: 'Change cover' }).click(), [ownPic]);
        const again = msg.locator('button', { hasText: 'Try again' });
        await again.waitFor({ timeout: 30000 }).catch(() => {});
        check(lost === 2 && /could not be sent/.test(await msg.innerText()) && await again.isVisible(), 'a cover that could not be sent says so, with Try again', `${lost} lost; ${await msg.innerText()}`);
        await again.click();
        await page.waitForFunction(() => /Your own picture/.test(UP.el.cvMsg.textContent), null, { timeout: 30000 }).catch(() => {});
        const now = await page.evaluate(() => [UP.pl.cover, UP.finished, document.querySelector('.up-pane:not([hidden]) .up-cv').src]);
        check(ownCover && String(now[0]).includes(ownCover) && !now[1] && now[2].includes(ownCover), 'Try again makes it the cover, while the files still upload', JSON.stringify(now));
        await page.unroute('**/api/admin/img/*');
        errs.splice(errsBefore, errs.length - errsBefore, ...errs.slice(errsBefore).filter(e => !/Failed to load resource: net::ERR_FAILED/.test(e))); }   // the two lost on purpose
      const t2 = page.getByLabel('Title of track 2'); await t2.fill('Leaf Litter (edit)'); await t2.blur();
      const label = page.locator('.up-pane:not([hidden]) label.f', { hasText: 'Label' }).locator('input'); await label.fill('Bench Records'); await label.blur();
      await page.getByRole('button', { name: 'Next: Access' }).click(); await shot(page, `${tag}-05-access`); await scan(page, 'access');
      { const acc = page.locator('.up-pane:not([hidden])'), txt = async () => (await acc.innerText()).replace(/\s+/g, ' ');
        const names = await acc.locator('.up-vis b').allInnerTexts(), t = await txt();
        check(names.join() === 'Only me,Teaser,Superfans,Public' && await acc.locator('.up-vis .up-art svg').count() === 4, 'four choices with their moons, from a new one to a full one', names.join());
        check(/Private until every file has arrived\. Change it at any time\. Private links and team access always work\./.test(t) && /Only you, until you share a private link or give your team access/.test(t) && !/Nobody else can open it|Nobody can hear it/.test(t) && await acc.locator('.up-fact').count() === 8, 'they say who can hear it, with private links, and the same two facts each');
        const box = await acc.locator('.up-vis').evaluateAll(x => x.map(e => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; })), near = (a, b) => Math.abs(a - b) <= 1;
        check(sz === 'phone' ? box.every(r => near(r[0], box[0][0])) : near(box[0][1], box[1][1]) && near(box[2][1], box[3][1]) && box[2][1] > box[0][1] && near(box[0][0], box[2][0]) && near(box[0][2], box[3][2]), sz === 'phone' ? 'one below the other on a phone' : 'two and two on a laptop', JSON.stringify(box.map(r => r.map(Math.round))));
        const room = await page.evaluate(() => [UP.el.body.scrollHeight, UP.el.body.clientHeight]);
        if (sz === 'laptop') check(room[0] <= room[1], 'all of it fits without scrolling on a laptop', room.join(' of '));
        const rows = await acc.locator('.up-fact').evaluateAll(x => x.map(e => { const [l, d, v] = [...e.children].map(y => y.getBoundingClientRect()), box = e.parentElement.getBoundingClientRect(); return { dots: d.width, gap: Math.round(Math.max(d.left - l.right, v.left - d.right)), end: Math.round(box.right - v.right), one: v.height < 24 && l.height < 24, hid: e.children[1].getAttribute('aria-hidden') }; }));
        check(rows.length === 8 && rows.every(r => r.dots >= 8 && r.gap <= 9 && Math.abs(r.end) <= 1 && r.one && r.hid === 'true'), 'dots lead from each label to its answer, on one line', JSON.stringify(rows.map(r => Math.round(r.dots))));
        const seen = await page.evaluate(() => { const f = document.querySelector('.up-foot').getBoundingClientRect().top; return [...document.querySelectorAll('.up-vis b')].map(y => Math.round(f - y.getBoundingClientRect().bottom)); });
        check(seen.every(x => x > 0), 'all four names can be seen without scrolling', seen.join(', '));
        const art = await acc.locator('.up-vis').evaluateAll(x => x.map(e => { const a = e.querySelector('.up-art').getBoundingClientRect(); return Math.round(e.clientHeight - a.height); }));
        if (sz === 'laptop') check(art.every(x => Math.abs(x) <= 1), 'each moon fills the height of its card', art.join(', '));
        check(!await acc.locator('.up-vis-note').isVisible(), 'nothing about pre-orders unless Teaser is chosen');
        const said = {};
        for (const n of names) { await acc.locator('.up-vis', { hasText: n }).first().click(); said[n] = (await acc.locator('.up-dls .up-opt').last().innerText()).replace(/\s+/g, ' ');
          if (n === 'Teaser') { const note = (await acc.locator('.up-vis-note').innerText()).replace(/\s+/g, ' '); check(/text for visitors in the release’s editor/.test(note) && /planned for later/i.test(note) && /Collecting pre-orders/.test(note), 'Teaser says what comes next, and what is planned', note); await shot(page, `${tag}-05b-teaser`); await scan(page, 'access, teaser'); } }
        if (sz === 'laptop') {   // a site with the superfan pass off has three choices
          const three = await page.evaluate(() => { const m = S.site.settings.mod_superfan; S.site.settings.mod_superfan = 'off'; upDraw(); const x = [...document.querySelectorAll('.up-vis')].map(e => Math.round(e.getBoundingClientRect().width)), r = [x.length, Math.min(...x), UP.el.body.clientWidth, UP.el.body.scrollHeight, UP.el.body.clientHeight]; S.site.settings.mod_superfan = m; upDraw(); return r; });
          check(three[0] === 3 && three[1] > three[2] * .9 && three[3] <= three[4], 'with three choices none is left alone, and it fits too', three.join(', '));
        }
        check(/Only people you share it with\.$/.test(said['Only me']) && /Only people you share it with, not visitors\.$/.test(said.Teaser) && /Superfans, and people you share it with\.$/.test(said.Superfans) && /Everyone\.$/.test(said.Public), 'Downloads says who it would be, for each choice', JSON.stringify(said));
        check(/unless a private link or team role allows them/.test(await txt()) && /MP3\. Lossless uploads also as FLAC, WAV and AIFF\./.test(await txt()), 'that some can download even if it is off, and which formats there are'); }
      await page.locator('.up-pane:not([hidden]) .up-opt', { hasText: 'Public' }).click();
      await page.locator('.up-dls .up-opt', { hasText: 'Listen and download' }).click();
      await page.getByRole('button', { name: 'Finish' }).click(); await shot(page, `${tag}-06-done-waiting`); await scan(page, 'done, still uploading');
      const mid = await up(page);
      if (!mid.finished) {
        check((await release(mid.slug)).visibility === 'private', 'it stays private while files are missing');
        await page.getByRole('button', { name: 'Carry on in the corner' }).click();
        check(/^Uploading \d of 6$/.test(await page.locator('.up-pill').innerText()) && !await page.locator('.up-pop').isVisible(), 'closing makes it a pill', await page.locator('.up-pill').innerText());
        await shot(page, `${tag}-07-pill`); await scan(page, 'pill');
        { const hit = () => page.evaluate(() => { const a = document.querySelector('#toast').getBoundingClientRect(), b = document.querySelector('.up-pill').getBoundingClientRect(); return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom; });
          await page.evaluate(() => toast('Saved: a longer message, so the toast is as wide as on a phone'));
          await page.waitForTimeout(400); await shot(page, `${tag}-07b-pill-toast`);
          const at = await page.evaluate(() => { const a = document.querySelector('#toast').getBoundingClientRect(), b = document.querySelector('.up-pill').getBoundingClientRect(); return Math.round(b.top - a.bottom); });
          check(!await hit() && at >= 6 && at <= 10, 'a toast never covers the pill: it shows just above it', `${at} px apart`); }
        await page.locator('.up-pill').click();
      } else check(false, 'the upload was still running at the last step');
      await done(page); await saved(page); await page.waitForTimeout(300); await saved(page);
      await shot(page, `${tag}-08-done`); await scan(page, 'done');
      await page.waitForFunction(() => UP.shown === 1 && (!UP.myc?.info() || UP.myc.info().done), null, { timeout: 5000 }).catch(() => {});   // the glide to the end
      const end = await up(page);
      check(end.p === 1 && end.myc?.done !== false && end.files.every(s => s === 'done'), 'all six are done and the bar is full', JSON.stringify(end.files));
      await page.waitForFunction(() => UP.myc?.info()?.done, null, { timeout: 5000 }).then(() => check(true, 'the mycelium is complete at 100 %'), () => check(false, 'the mycelium is complete at 100 %'));
      const r = await release(end.slug);
      check(r.title === 'Night Bloom' && r.kind === 'release' && r.label === 'Bench Records' && r.date === '2026', 'the release has its title, label and date', `${r.title} · ${r.label} · ${r.date}`);
      check(r.tracks.length === 6 && r.tracks.map(t => t.title).join('|') === NAMES.map((n, i) => i === 1 ? 'Leaf Litter (edit)' : n).join('|'), 'six tracks in the order of their numbers, with the title that was changed', r.tracks.map(t => t.title).join('|'));
      check(r.visibility === 'public' && r.download === 'free', 'who can hear it is applied at the end', `${r.visibility}, downloads ${r.download}`);
      check(ownCover && String(r.cover).includes(ownCover), 'the cover you chose stays the cover', `${r.cover} / ${ownCover}`);
      check(r.tracks.every(t => t.duration > 11 && t.formats?.includes('flac')), 'every track has its FLAC and its length');
      { const q = page.locator('.up-pane:not([hidden]) .up-next-o');
        const sides = await q.evaluateAll(x => x.map(e => { const s = e.querySelector('.up-side'), r = s.getBoundingClientRect(), moving = [...s.querySelectorAll('.up-n-rise, .up-n-l, .up-n-r, .up-n-sat')].map(y => getComputedStyle(y).animationName).filter(n => n !== 'none'); return { w: Math.round(r.width), hid: s.getAttribute('aria-hidden'), moving: moving.length, text: e.innerText.trim().split('\n')[0] }; }));
        check(sides.length === 3 && sides.every(x => x.w === 48 && x.hid === 'true' && x.moving > 0), 'each side quest has its small drawing, which moves once when the step is ready', JSON.stringify(sides));
        const peek = page.locator('.up-pane:not([hidden]) .up-peek');
        if (sz === 'laptop') {
          const seen = [];
          for (let i = 0; i < 3; i++) { await q.nth(i).hover(); seen.push((await peek.locator('b').innerText())); }
          await q.nth(1).focus(); seen.push(await peek.locator('b').innerText());
          const fit = await page.evaluate(() => [UP.el.body.scrollHeight, UP.el.body.clientHeight]);
          check(seen.join('|') === 'Your release page|A link for one person|The next release|A link for one person' && /even while it is private/.test(await peek.innerText()) && fit[0] <= fit[1], 'below them a preview follows the pointer and the keyboard, and it fits', seen.join(' | ') + ', ' + fit.join(' of '));
          check(await q.evaluateAll(x => x.every(e => getComputedStyle(e.querySelector('.up-next-peek')).display === 'none' && getComputedStyle(e.querySelector('.up-next-t small')).display !== 'none')), 'on a laptop the cards keep their short line and carry no preview of their own');
          await shot(page, `${tag}-08b-peek`); await page.mouse.move(2, 2);
        } else {
          check(!await peek.isVisible(), 'on a phone there is no hover, so no preview below the cards');
          const cards = await q.evaluateAll(x => x.map(e => { const p = e.querySelector('.up-next-peek'), a = p.querySelector('.up-peek-art'), r = a.getBoundingClientRect(), c = e.getBoundingClientRect();
            return { k: e.querySelector('b').innerText, w: Math.round(r.width), hid: a.getAttribute('aria-hidden'), inside: r.left >= c.left && r.right <= c.right && p.getBoundingClientRect().bottom <= c.bottom, text: p.innerText.trim(), short: getComputedStyle(e.querySelector('.up-next-t small')).display }; }));
          const want = await page.evaluate(() => ['open', 'link', 'more'].map(k => upPeekText(UP, k)[1]));
          check(cards.length === 3 && cards.every((c, i) => c.w === 88 && c.hid === 'true' && c.inside && c.short === 'none' && c.text === want[i]) && !/once everything has arrived/.test(cards[0].text) && /even while it is private/.test(cards[1].text),
            'on a phone each side quest carries its own small preview, with what it lets you do, up to date', JSON.stringify(cards.map(c => [c.k, c.w, c.inside, c.short, c.text.slice(0, 40)])));
          await shot(page, `${tag}-08b-cards`);
          await page.locator('.up-pane:not([hidden]) .up-next').evaluate(e => e.scrollIntoView({ block: 'end' })); await shot(page, `${tag}-08c-cards-end`);
        }
        await page.emulateMedia({ reducedMotion: 'reduce' });
        check(await q.first().evaluate(e => getComputedStyle(e.querySelector('.up-n-rise')).animationName === 'none'), 'with reduced motion it stands still');
        await page.emulateMedia({ reducedMotion: 'no-preference' }); }
      await page.locator('.up-step').nth(1).click(); await shot(page, `${tag}-09-files-done`); await scan(page, 'files, done');
      await page.locator('.up-step').nth(4).click();
      await page.locator('.up-pane:not([hidden]) .up-opt', { hasText: 'Make a private link' }).click();
      await page.waitForSelector('.up-linkrow input');
      check(/\/p\/night-bloom[\w-]*\?k=[\w-]+$/.test(await page.locator('.up-linkrow input').inputValue()), 'a private link can be made', await page.locator('.up-linkrow input').inputValue());
      { const b = page.locator('.up-linkrow button');   // the copy says so on the button itself (a user test: nobody could tell whether it had worked)
        await b.click().catch(() => {}); const said = await b.innerText().catch(() => '');
        check(said === 'Copied' || /didn’t work/.test(await page.locator('#toast').innerText()), 'Copy answers on its button (“Copied”), or says that this browser would not copy', said + ' / ' + await page.locator('#toast').innerText()); }
      check(await page.locator('.up-phone-b').count() === (sz === 'laptop' ? 1 : 0), sz === 'laptop' ? 'on a computer, “Open it on your phone” stands on the line of “What next?”' : 'a phone is not offered a code to scan with a phone');
      if (sz === 'laptop') { await page.locator('.up-phone-b').click();
      await page.waitForSelector('.up-phone:not([hidden]) svg');
      const ph = await page.evaluate(async () => { const el = document.querySelector('.up-phone'), svg = el.querySelector('svg'), r = svg.getBoundingClientRect(), fp = await fetchPl(UP.pl.slug), mine = (fp.shares || []).filter(x => x.label === 'My phone');
          return { w: Math.round(r.width), sq: Math.abs(r.width - r.height) < 1, paper: svg.querySelector('rect').getAttribute('fill'), ink: svg.querySelector('path').getAttribute('fill'), label: svg.getAttribute('aria-label'), text: el.innerText, url: UP.phoneUrl, n: mine.length, dl: mine[0]?.download, inView: r.bottom <= innerHeight + 1 }; });
        check(ph.w >= 140 && ph.sq && ph.paper === '#fff' && ph.ink === '#000' && /phone/.test(ph.label), 'Open it on your phone shows a square code, black on white in every theme, with a name for screen readers', JSON.stringify([ph.w, ph.sq, ph.paper, ph.ink, ph.label]));
        check(/\/p\/night-bloom[\w-]*\?k=[\w-]+$/.test(ph.url) && ph.n === 1 && !ph.dl && /“My phone”/.test(ph.text) && /does not download/.test(ph.text), 'the code carries a private link called “My phone” that plays and does not download, and the text says so', JSON.stringify([ph.url, ph.n, ph.dl]));
        await page.waitForTimeout(900);   // the step scrolls to the code, smoothly
        check(await page.evaluate(() => { const b = UP.el.body, r = document.querySelector('.up-phone').getBoundingClientRect(), v = b.getBoundingClientRect(); return document.querySelector('.up-peek').hidden && r.bottom <= v.bottom + 1; }), 'the code takes the preview’s place and is in view');
        await page.locator('.up-phone-b').click(); await page.waitForTimeout(300);
        check((await page.evaluate(async () => ((await fetchPl(UP.pl.slug)).shares || []).filter(x => x.label === 'My phone').length)) === 1, 'a second press makes no second link');
        await shot(page, `${tag}-09b-phone`); }
      await page.locator('.up-pane:not([hidden]) .up-opt', { hasText: 'Open the page' }).click();
      await page.waitForFunction(() => location.pathname.startsWith('/p/') && document.querySelectorAll('.row').length >= 6);
      check(!await page.locator('.up-pop').count(), 'Open the page shows the release and closes the popup', page.url());
      await scan(page, 'the release page');
      if (sz === 'laptop') {   // a new private link: downloading is a choice, not what you get unasked (a tester's first link allowed it)
        const sh = await page.evaluate(async () => { const slug = location.pathname.split('/')[2], p = await fetchPl(slug), el = sharePanel(p); document.body.append(el); await new Promise(r => setTimeout(r, 400));
          const box = [...el.querySelectorAll('label')].find(l => /can download/.test(l.textContent)).querySelector('input'), row = box.closest('div'), name = row.querySelector('input[type="text"]'), was = box.checked;
          name.value = 'Listen only check'; [...row.querySelectorAll('button')].find(b => b.textContent.trim() === 'Create link').click(); await new Promise(r => setTimeout(r, 900));
          const made = ((await fetchPl(slug)).shares || []).find(x => x.label === 'Listen only check'); el.remove();
          return { was, made: !!made, dl: made?.download, ph: name.placeholder }; });
        check(sh.was === false && sh.made && !sh.dl, 'a new private link does not allow downloads unless “can download” is ticked', JSON.stringify(sh)); }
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
      site.proxy.cut = 0; site.proxy.rules.length = 0;   // an answer that fails until the test lets go (a cut connection Chromium sends again by itself, unseen)
      let held = true;
      site.proxy.rules.push(e => { if (e.path.endsWith('/mpu/part') && e.n === 2 && held) { site.proxy.cut++; return { status: 503 }; } });
      await page.getByRole('button', { name: 'Add music' }).first().click();
      await pane('.up-opt').filter({ hasText: 'A release' }).click();
      const errRow = page.waitForFunction(() => document.querySelector('.up-row[data-state="err"] .up-err')?.textContent, null, { timeout: 90000 }).then(x => x.jsonValue());   // it may be over within seconds
      await choose(page, () => page.locator('.up-pick').click(), [six, bigFor[engine]]);
      await page.waitForFunction(() => UP.files.some(f => f.state === 'fail'));
      check(/6 channels/.test(await page.locator('.up-row[data-state="fail"] .up-err').innerText()), 'the row says why the file can’t be read', await page.locator('.up-row[data-state="fail"] .up-err').innerText());
      const errText = await errRow;
      check(/(Lost the connection|The site did not answer)\. Trying again in \d+ s/.test(errText), 'a request that fails is said in the row, with the seconds until the next try', errText);
      await shot(page, `${engine}-12-errors`); await scan(page, 'errors');
      /* the request keeps failing until the test lets go: once nothing else can move on, the bar and the mycelium stand still */
      const still = () => page.evaluate(() => ({ p: UP.p, shown: UP.shown, myc: UP.myc.info().shown, finished: UP.finished }));
      let m1 = await still(), m2 = null;
      for (let i = 0; i < 40; i++) { await page.waitForTimeout(1000); m2 = await still(); if (m2.p === m1.p && m2.shown === m2.p && m1.shown === m2.shown && m1.myc === m2.myc) break; m1 = m2; }   // the mycelium draws its last strokes a frame after the bar's last move: look until it stands too
      check(site.proxy.cut > 0 && !m2.finished && m2.p > 0 && m2.p < 1 && m2.p === m1.p && m2.shown === m2.p && m1.shown === m2.shown && m1.myc === m2.myc, 'the bar and the mycelium wait while the upload waits', JSON.stringify([m1, m2, site.proxy.cut]));
      held = false;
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

      console.log(`\n${engine}: files held back on the way (the site answers, but a part does not arrive)`);
      site.proxy.rules.length = 0;
      let hold = true, deaf = false;   // 408: the site waited for the part in vain, as behind an ad blocker that slows large requests
      site.proxy.rules.push(e => { if (e.path.endsWith('/mpu/part') && e.n === 2 && hold) return { status: 408 }; if (deaf && e.path === '/api/site') return 'drop'; });
      await page.getByRole('button', { name: 'Add music' }).first().click();
      await pane('.up-opt').filter({ hasText: 'A release' }).click();
      await choose(page, () => page.locator('.up-pick').click(), [heldFor[engine]]);
      await page.waitForFunction(() => document.querySelector('.up-row[data-state="err"]'), null, { timeout: 90000 });
      const early = await page.evaluate(() => ({ note: !document.querySelector('.up-held').hidden, text: document.querySelector('.up-row .up-err').textContent }));
      check(!early.note && /The site did not answer\. Trying again in \d+ s/.test(early.text), 'the first failed tries say what they said before, without the note', JSON.stringify(early));
      await page.waitForFunction(() => !document.querySelector('.up-held').hidden, null, { timeout: 60000 });
      await page.waitForFunction(() => /held up/.test(document.querySelector('.up-line').textContent), null, { timeout: 15000 }).catch(() => {});
      const heldNow = await page.evaluate(() => { const r = document.querySelector('.up-row'), e = r.querySelector('.up-err'), acc = getComputedStyle(document.documentElement).getPropertyValue('--acc').trim();
        const probe = document.createElement('i'); probe.style.color = acc; document.body.append(probe); const red = getComputedStyle(probe).color; probe.remove();
        return { note: document.querySelector('.up-held').innerText, attr: r.hasAttribute('data-held'), word: r.querySelector('.up-word').textContent, text: e.textContent, line: document.querySelector('.up-line').textContent,
          red: [getComputedStyle(e).color, getComputedStyle(r.querySelector('.up-word')).color].includes(red), art: !!document.querySelector('.up-held svg circle') }; });
      check(/holding your files back/.test(heldNow.note) && /Your site answers/.test(heldNow.note) && /Nothing is lost/.test(heldNow.note) && heldNow.art, 'after the third failed try in a row, with the site answering, one note says the files are held back', heldNow.note.replace(/\n/g, ' | '));
      check(heldNow.attr && heldNow.word === 'Trying again' && /^Not getting through\. Trying again in \d+ s$/.test(heldNow.text) && !heldNow.red, 'the row says so calmly, not in red', JSON.stringify(heldNow));
      check(/held up, trying again/.test(heldNow.line), 'the header says held up, not offline', heldNow.line);
      await shot(page, `${engine}-12b-held`); await scan(page, 'held');
      let blink = 0; for (let i = 0; i < 24; i++) { await page.waitForTimeout(500); if (await page.evaluate(() => document.querySelector('.up-held').hidden)) blink++; }   // 12 s: over the wait and the next try
      check(!blink, 'the note stays between two tries', `hidden in ${blink} of 24 looks`);
      deaf = true;   // now the site does not answer the small question either: the connection really is the trouble, and the note goes
      await page.waitForFunction(() => document.querySelector('.up-held').hidden && document.querySelector('.up-row[data-state="err"]:not([data-held])'), null, { timeout: 60000 });
      const gone = await page.evaluate(() => ({ attr: document.querySelector('.up-row').hasAttribute('data-held'), text: document.querySelector('.up-row .up-err').textContent, line: document.querySelector('.up-line').textContent }));
      check(!gone.attr && /The site did not answer\. Trying again in \d+ s/.test(gone.text) && !/held up/.test(gone.line), 'when the site does not answer either, the note goes and the row says what it said before', JSON.stringify(gone));
      hold = false; deaf = false;
      await done(page); st = await up(page);
      check(st.files.join() === 'done' && await page.evaluate(() => document.querySelector('.up-held')?.hidden !== false), 'once the part gets through, the file arrives and no note is left', st.files.join());
      await closeUp();

      console.log(`\n${engine}: Stop the upload`);
      site.proxy.rules.length = 0;
      site.proxy.rules.push(e => { if (e.path.endsWith('/mpu/part') && e.n >= 2) return { status: 503 }; });   // the large file never gets past its first part
      const lib = async () => (await get('/api/admin/all')).tracks.length;
      const begin = async files => {
        await page.getByRole('button', { name: 'Add music' }).first().click();
        await pane('.up-opt').filter({ hasText: 'A release' }).click();
        await choose(page, () => page.locator('.up-pick').click(), files);
        await page.waitForFunction(n => UP.files.length === n && UP.files.filter(f => f.state === 'done').length === n - 1 && UP.files.some(f => f.retry > Date.now()), files.length, { timeout: 120000 })
          .catch(async e => { console.log('  begin() timed out:', JSON.stringify(await page.evaluate(() => UP.files.map(f => [f.name, f.state, f.error, f.retry > Date.now()])))); throw e; });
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
      await page.waitForFunction(() => UP.finished).catch(async e => {   // it got stuck here once (1 Dec 2026): say what the popup is doing
        console.log('    stuck:', JSON.stringify(await page.evaluate(() => UP && { files: UP.files.map(f => [f.state, f.job?.state, f.error]), adding: UP.adding, gen: UP.gen, step: UP.step, finished: UP.finished, p: UP.p, shown: UP.shown, min: UP.min, stop: UP.el.stop.hidden, toast: document.querySelector('#toast').textContent })), 'frames run:', await page.evaluate(() => Promise.race([new Promise(ok => requestAnimationFrame(() => ok(true))), new Promise(ok => setTimeout(() => ok(false), 2000))])), errs.join(' | '));
        throw e;
      });
      await saved(page);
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
      await page.locator('.up-step').nth(3).click(); await pane('.up-opt').filter({ hasText: 'Public' }).click();
      /* the check before you offer (A5b): this one has no cover. "Not yet" leaves downloads off; a line goes back to Details;
         "Offer it anyway" switches them on */
      await pane('.up-dls .up-opt').filter({ hasText: 'Listen and download' }).click();
      { await page.waitForSelector('#modal .offer-checks', { timeout: 5000 }).catch(() => {});
        const lines = await page.locator('#modal .offer-checks li').allInnerTexts();
        check(lines.some(l => /^No cover/.test(l)), 'Listen and download first lists what is missing', lines.join(' / '));
        await page.locator('#modal .dlg-btns .btn', { hasText: 'Not yet' }).click();
        check(!(await page.evaluate(() => UP.dl)) && await pane('.up-dls input[value="off"]').isChecked(), '“Not yet” leaves downloads off');
        await pane('.up-dls .up-opt').filter({ hasText: 'Listen and download' }).click();
        await page.locator('#modal .offer-checks .linkish', { hasText: 'No cover' }).click();
        check((await up(page)).step === 3 && await page.evaluate(() => document.activeElement?.closest('.up-coverrow') != null), 'a line goes back to Details, to the cover');
        await page.locator('.up-step').nth(3).click();
        await pane('.up-dls .up-opt').filter({ hasText: 'Listen and download' }).click();
        await page.locator('#modal .dlg-btns .btn', { hasText: 'Offer it anyway' }).click();
        check(await page.evaluate(() => UP.dl) && !await page.evaluate(() => UP.el.pop.inert), '“Offer it anyway” switches them on, and the popup works again'); }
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
      await page.evaluate(() => {   // every frame: what the bar shows, what is real, how far it is converted and what is sent
        window.frames_ = [];
        const f = () => { if (!UP) return; if (UP.files.length) frames_.push([+(UP.el.bar.style.getPropertyValue('--v') || 0), UP.p * 100, UP.files[0].c || 0, UP.files[0].sent || 0]); requestAnimationFrame(f); };
        requestAnimationFrame(f);
      });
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
      await page.waitForFunction(() => UP.shown === 1, null, { timeout: 5000 });
      { const g = await page.evaluate(() => { const f = frames_; let jump = 0, ahead = 0, moved = 0;
          for (let i = 1; i < f.length; i++) { const d = f[i][0] - f[i - 1][0]; jump = Math.max(jump, d); if (d > 0) moved++; if (f[i][1] >= f[i - 1][1]) ahead = Math.max(ahead, f[i][0] - f[i][1]); }
          return { early: f.some(x => x[0] > .5 && x[2] > 0 && !x[3]), jump: +jump.toFixed(1), ahead: +ahead.toFixed(2), moved, of: f.length }; });
        check(g.early, 'the bar moves with converting, before anything is sent', JSON.stringify(g));
        check(g.jump < 15 && g.moved > 60, 'it glides instead of jumping', `${g.jump} % at most in one frame, ${g.moved} of ${g.of} frames moved`); }
      st = await up(page); r = await release(st.slug);
      if (!r.tracks?.length) console.log('   ', JSON.stringify(st), await page.evaluate(() => UP.files.map(f => [f.state, f.error, f.id, f.job?.state])), JSON.stringify(r).slice(0, 300));
      check(r.tracks?.length === 1 && Math.round(r.tracks[0].duration) === mixFor[engine].sec && /06:40 Guest/.test(r.tracklist || ''), 'the mix is one track of 21.5 minutes with its tracklist', `${r.tracks?.length} track, ${Math.round(r.tracks?.[0]?.duration)} s`);
      check(r.kind === 'mix' && (await get('/api/site')).playlists.find(x => x.slug === st.slug)?.kind === 'mix', 'it is saved as a mix, so the home page lists it under Mixes & Live, not under Releases', String(r.kind));
      check(r.tracks?.[0] && site.object(`originals/${r.tracks[0].id}.wav`, join(dir, 'orig.wav')) && readFileSync(join(dir, 'orig.wav')).equals(readFileSync(mix)), 'the original is stored, byte for byte');
      // one switch with Admin → Storage (A8): the next upload, anywhere, starts with it; set back for the next run
      check((await site.api('GET', '/api/site')).settings.keep_originals === 'on', 'Keep my originals is saved as the site setting');
      await site.api('POST', '/api/admin/settings', { keep_originals: 'off' });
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
