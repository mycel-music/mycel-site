/* The storage meter and what it costs, in the upload popup and in Admin → Set-up → Storage, in WebKit and Chromium, at
   390 px and on a laptop, light and dark.
     PLAYWRIGHT=<folder of playwright-core> node tools/upload_test/storage.mjs [engine]
   Starts an empty local site and writes made-up sizes into its local database (never a real one): empty, 9.8 GB, exactly
   10 GB, just above and far above. The expected texts are worked out by hand, not with the site's code. The large
   uploads are only started, so the estimate stays; small ones are really uploaded across the limit, replaced and
   refused. SHOTS=<folder> keeps screenshots. Needs wrangler, ffmpeg and playwright-core with its browsers. */
import { mkdtempSync, mkdirSync, rmSync, openSync, writeSync, ftruncateSync, closeSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { startSite, root } from './site.mjs';
import { tone, wav } from './files.mjs';

const pw = createRequire(import.meta.url)(process.env.PLAYWRIGHT ? resolve(process.env.PLAYWRIGHT) : 'playwright-core');
const only = process.argv[2], engines = ['webkit', 'chromium'].filter(e => !only || e === only);
const dir = mkdtempSync(join(tmpdir(), 'mycel-storage-')), shots = process.env.SHOTS && resolve(process.env.SHOTS);
if (shots) mkdirSync(shots, { recursive: true });
let bad = 0, count = 0;
const check = (ok, name, note = '') => { count++; if (!ok) bad++; console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${note ? `  (${note})` : ''}`); return !!ok; };
const same = (got, want, name) => check(got === want, name, got === want ? got : `got "${got}", expected "${want}"`);

/* a WAV of silence, 24 bit, 48 kHz, stereo: 288,000 bytes a second, as a file with a hole, so it takes no space here */
function longWav(name, sec) {
  const p = join(dir, name), size = sec * 288000, b = Buffer.alloc(44), fd = openSync(p, 'w');
  b.write('RIFF', 0); b.writeUInt32LE(size + 36, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22);
  b.writeUInt32LE(48000, 24); b.writeUInt32LE(288000, 28); b.writeUInt16LE(6, 32); b.writeUInt16LE(24, 34); b.write('data', 36); b.writeUInt32LE(size, 40);
  writeSync(fd, b); ftruncateSync(fd, size + 44); closeSync(fd);
  return p;
}
/* Cloudflare counts whole GB, rounded up (decided 2 Dec 2026: show that, not the exact formula): over 10 GB by any amount up to 1 GB
   is 1.5 cents, shown as $0.02 */
const FREE = ' above Cloudflare’s free 10 GB. Cloudflare counts whole GB, so that is about ', BILL = ' a month, billed by Cloudflare to your card.';
const WITHIN = 'The music counted here is within Cloudflare’s free 10 GB.';
/* The estimate is size × 0.65 (FLAC) + 40,000 bytes a second (MP3), plus the size itself with originals. By hand, on 9.8 GB:
     500 s:    0.144 GB → 0.0936 + 0.02 = 0.1136 → 9.9136, below
     2000 s:   0.576 GB → 0.3744 + 0.08 = 0.4544 → 10.2544 → 11 whole GB, 1 above → 1.5 cents → $0.02
     10000 s:  2.88 GB  → 1.872 + 0.4 = 2.272    → 12.072 → 13, 3 above → 4.5 cents → $0.05
       with originals  2.272 + 2.88 = 5.152      → 14.952 → 15, 5 above → 7.5 cents → $0.08 */
const under = longWav('under.wav', 500), bit = longWav('a bit.wav', 2000), big = longWav('big.wav', 10000);
const OVER_BIT = `After this upload: 10.3 GB. That is 0.3 GB${FREE}$0.02${BILL}`;
const OVER_BIG = `After this upload: 12.1 GB. That is 2.1 GB${FREE}$0.05${BILL}`;
const OVER_KEPT = `After this upload: 15.0 GB. That is 5.0 GB${FREE}$0.08${BILL}`;
/* Settings: what is stored → the number, how full the bar is (%), the sentence */
const CASES = [
  [9_999_999_999, '10.0 of 10 GB', 100, WITHIN, 'one byte below'],
  [10_000_000_000, '10.0 of 10 GB', 100, WITHIN, 'exactly at the limit'],
  [10_000_000_001, '10.0 of 10 GB', 100, `That is less than 1 MB${FREE}$0.02${BILL}`, 'one byte above: a whole GB, 1.5 cents'],
  [10_050_000_000, '10.1 of 10 GB', 100, `That is 50 MB${FREE}$0.02${BILL}`, '50 MB above: a whole GB'],
  [11_000_000_000, '11.0 of 10 GB', 100, `That is 1.0 GB${FREE}$0.02${BILL}`, 'exactly 1 GB above: still one GB'],
  [13_200_000_000, '13.2 of 10 GB', 100, `That is 3.2 GB${FREE}$0.06${BILL}`, 'the plan’s example, 3.2 GB above: 4 whole GB, 6 cents'],
  [110_000_000_000, '110.0 of 10 GB', 100, `That is 100.0 GB${FREE}$1.50${BILL}`, '100 GB above: 150 cents'],
];
const small = Object.fromEntries(engines.map((e, i) => [e, tone(join(dir, `small ${e}.wav`), 20 + i, 48000, 'pcm_s24le')]));
const six = wav(join(dir, 'six channels.wav'), 16, 48000, 6, Array(6000).fill(1));

const site = await startSite(dir);
/* only ever the test's own folder: --local and --persist-to */
const sql = q => {
  const r = spawnSync('npx', ['wrangler', 'd1', 'execute', 'DB', '--local', '--persist-to', site.state, '-c', 'wrangler.example.jsonc', '--command', q], { cwd: root, encoding: 'utf8' });
  if (r.status) throw new Error(r.stdout + r.stderr);
};
const all = () => site.api('GET', '/api/admin/all');
const stored = async () => (await all()).storage_bytes;
const sizes = { phone: { width: 390, height: 844 }, laptop: { width: 1280, height: 800 } };

try {
  for (const engine of engines) {
    const browser = await pw[engine].launch(engine === 'chromium' ? { channel: 'chromium' } : {});
    const open = async (sz, theme, path = '/admin/storage') => {
      const ctx = await browser.newContext({ viewport: sizes[sz], deviceScaleFactor: 2, hasTouch: sz === 'phone' });
      await ctx.addCookies([{ name: 'site_s', value: site.session, url: site.front, httpOnly: true, sameSite: 'Lax' }]);
      await ctx.addInitScript(t => { try { localStorage.setItem('site.theme', JSON.stringify(t)); } catch {} }, theme);
      const page = await ctx.newPage(), errs = [];
      page.on('pageerror', e => errs.push(String(e))); page.on('console', m => m.type() === 'error' && errs.push(m.text()));
      await page.goto(site.front + path); await page.waitForSelector('.sec');
      return { ctx, page, errs };
    };
    const scan = async (page, where) => {
      const r = await page.evaluate(() => {
        const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT), hits = [];
        for (let n; (n = w.nextNode());) if (/^(false|null|undefined|NaN)$|\bNaN\b|undefined/.test(n.data.trim()) && !n.parentElement.closest('script')) hits.push(n.data.trim().slice(0, 40));
        const wide = [...document.querySelectorAll('.up-pop *, .r2-meter, .r2-meter *')].filter(e => e.getBoundingClientRect().width && e.getBoundingClientRect().right > innerWidth + 1).length;
        return { hits, page: document.documentElement.scrollWidth > innerWidth + 1, wide };
      });
      check(!r.hits.length && !r.page && !r.wide, `${where}: no stray text, nothing wider than the screen`, [r.hits.join(' | '), r.page && 'page too wide', r.wide && r.wide + ' elements too wide'].filter(Boolean).join('; '));
    };
    const shot = async (page, name, el) => { if (!shots) return; if (el) await el.scrollIntoViewIfNeeded(); await page.waitForTimeout(400); await (el && !await page.locator('.up-pop').count() ? el : page).screenshot({ path: join(shots, name + '.png') }); };
    const sec = page => page.locator('.sec').filter({ has: page.getByRole('heading', { name: 'Storage', exact: true }) });
    const bars = (page, scope) => page.evaluate(s => [...document.querySelector(s).querySelectorAll('.r2-bar i')].map(x => +x.style.getPropertyValue('--v')), scope);
    const near = (a, b) => a.length === b.length && a.every((x, i) => Math.abs(x - b[i]) < .02);
    const choose = async (page, files) => {
      await page.getByRole('button', { name: 'Add music' }).first().click();
      await page.locator('.up-pane:not([hidden]) .up-opt', { hasText: 'A release' }).click();
      const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.locator('.up-pick').click()]);
      await fc.setFiles(files);
      await page.waitForFunction(n => UP.files.length === n && UP.pl && UP.used != null && document.querySelector('.up-pane:not([hidden]) .r2-meter'), files.length);
    };
    /* the estimate stays as it is: the site never says which files it has, so nothing is converted */
    const hold = page => page.route('**/api/admin/upload/known', () => {});
    const stop = async page => { await page.locator('.up-stop-b').click(); await page.locator('.up-stop button.danger').click(); await page.waitForFunction(() => !UP); await page.waitForTimeout(600); };
    const ask = page => page.locator('#modal .sheet-dlg'), askText = async page => { await ask(page).waitFor(); return ask(page).locator('.dlg-lead').innerText(); };
    const button = (page, name) => ask(page).getByRole('button', { name }).click();
    const cost = page => page.locator('.up-pane:not([hidden]) .r2-cost');

    /* ---------- an empty site */
    sql('DELETE FROM playlist_tracks; DELETE FROM playlists; DELETE FROM tracks; DELETE FROM removed');
    for (const sz of ['phone', 'laptop']) for (const theme of ['light', 'dark']) {
      const tag = `${engine}-${sz}-${theme}`, { ctx, page, errs } = await open(sz, theme);
      console.log(`\n${tag}: an empty site`);
      same(await sec(page).locator('.r2-t').first().innerText(), '0.0 of 10 GB', 'Settings: the meter');
      same(await sec(page).locator('.r2-cost').innerText(), WITHIN, 'Settings: nothing to pay');
      check(near(await bars(page, '.sec .r2-meter'), [0, 0, 0]), 'the bar is empty');
      check(/No music yet\./.test(await sec(page).innerText()), 'it says that there is no music yet');
      await shot(page, `${tag}-1-empty`, sec(page)); await scan(page, 'Settings, empty');
      check(!errs.length, 'no errors in the page', errs.join(' | '));
      await ctx.close();
    }

    /* ---------- 9.8 GB: 3.0 + 2.0 + 1.5 + 1.0 + 0.8 + 0.3 in releases, 1.2 only in a playlist. "Delta" (2025) also has the
       0.8 GB track of "Echo" (2024): it counts in Echo, the earlier one. The playlist also has Alpha's track, which counts in
       Alpha, so the playlist shows only its own 1.2 GB. Every track once: the list adds up to 9.8 */
    const R = [['a', 'Alpha', 3.0], ['b', 'Beta', 2.0], ['c', 'Gamma', 1.5], ['d', 'Delta', 1.0], ['e', 'Echo', 0.8], ['f', 'Foxtrot', 0.3]];
    const tr = (id, gb) => `('seed${id}','Track ${id}','Test Artist','[]',300,'wav','pcm',1,24,48000,'[]','seed/${id}.wav','seed-${id}',${Math.round(gb * 1e9) - 12_000_000},0,12000000,0,1,1)`;
    sql(`INSERT INTO tracks(id,title,artist,links,duration,src_ext,codec,lossless,bits,rate,peaks,path,fingerprint,flac_size,flac_crc,mp3_size,mp3_crc,created,updated) VALUES ${[...R.map(([k, , gb]) => tr(k, gb)), tr('loose', 1.2)].join(',')};
      INSERT INTO playlists(id,slug,title,kind,artist,links,visibility,download,date,created,updated) VALUES ${R.map(([k, t]) => `('rel${k}','${t.toLowerCase()}','${t}','release','Test Artist','[]','${k === 'a' ? 'public' : 'private'}','off','${{ d: '2025', e: '2024' }[k] || ''}',1,1)`).join(',')},('plx','sketches','Sketches','playlist','Test Artist','[]','private','off','',1,1);
      INSERT INTO playlist_tracks VALUES ${R.map(([k]) => `('rel${k}','seed${k}',1)`).join(',')},('reld','seede',2),('plx','seedloose',1),('plx','seeda',2)`);
    const SEEDED = 9_800_000_000;
    console.log(`\n${engine}: 9.8 GB, and who can see it`);
    same(await stored(), SEEDED, 'the site counts 9.8 GB');
    const anon = async path => { const r = await fetch(site.base + path); return [r.status, await r.text()]; };
    const [code, body] = await anon('/api/admin/all');
    check([401, 403].includes(code) && !/storage_bytes|flac_size/.test(body), 'a visitor is refused the list with the sizes', String(code));
    for (const p of ['/api/site', '/api/p/alpha', '/', '/p/alpha']) {
      const [c, t] = await anon(p);
      check(c === 200 && !/storage_bytes|flac_size|mp3_size|"size":/.test(t), `nothing about storage in ${p}`, String(c));
    }
    { const ctx = await browser.newContext({ viewport: sizes.laptop }), page = await ctx.newPage();
      await page.goto(site.front + '/admin/storage'); await page.waitForSelector('input[type=password]');
      check(!await page.locator('.r2-meter').count() && !/of 10 GB/.test(await page.locator('body').innerText()), 'a visitor who opens Settings only sees the login');
      await ctx.close(); }

    for (const sz of ['phone', 'laptop']) for (const theme of ['light', 'dark']) {
      const tag = `${engine}-${sz}-${theme}`, { ctx, page, errs } = await open(sz, theme);
      console.log(`\n${tag}: 9.8 GB`);
      same(await sec(page).locator('.r2-t').first().innerText(), '9.8 of 10 GB', 'Settings: the meter');
      same(await sec(page).locator('.r2-cost').innerText(), WITHIN, 'Settings: nothing to pay');
      check(near(await bars(page, '.sec .r2-meter'), [98, 0, 0]), 'the bar is 98 % full');
      const rows = await sec(page).locator('.list > div').evaluateAll(x => x.map(r => [...r.querySelectorAll('b, .cols-m > span')].map(e => e.textContent).join(' ').replace(/\s+/g, ' ').trim()));
      same(rows.join(' | '), 'Alpha release · 1 track · public 3.0 GB | Beta release · 1 track · private 2.0 GB | Gamma release · 1 track · private 1.5 GB | Sketches playlist · 1 of 2 tracks counted here · private 1.2 GB'
        + ' | Delta release · 1 of 2 tracks counted here · private 1.0 GB | Echo release · 1 track · private 0.8 GB | Foxtrot release · 1 track · private 0.3 GB', 'Settings: where the storage goes, every track once, largest first');
      const sum = await sec(page).locator('.list .r2-t b').allInnerTexts();
      same(sum.reduce((a, t) => a + Math.round(parseFloat(t) * 10), 0) / 10 + ' GB', '9.8 GB', 'Settings: the list adds up to the total');
      check(/Each track is counted once/.test(await sec(page).innerText()), 'Settings says how it is counted');
      /* the rules, on made-up data: without dates the release made first wins (the list is newest first); a track in
         nothing is "nowhere"; a playlist whose tracks are all in releases gets nothing; more than 10 rows wait for Show all */
      const rule = await page.evaluate(() => { const pls = [{ slug: 'new', kind: 'release' }, { slug: 'old', kind: 'release' }, { slug: 'pl', kind: 'playlist' }];
        const r = r2Shares([{ size: 5, appears: [{ slug: 'new' }, { slug: 'old' }, { slug: 'pl' }] }, { size: 2, appears: [] }], pls);
        return [r.by.get('old')?.size, r.by.get('new'), r.by.get('pl'), r.nowhere.size, r.nowhere.n].map(String).join(' '); });
      same(rule, '5 undefined undefined 2 1', 'the rules: the release made first, nowhere, a playlist with nothing of its own');
      const many = await page.evaluate(() => { const keep = S.site.playlists;
        S.site.playlists = Array.from({ length: 12 }, (_, i) => ({ slug: 'p' + i, title: 'P' + i, kind: 'release', count: 1, visibility: 'private' }));
        const el = storageSection({ storage_bytes: 12e6, tracks: [...Array.from({ length: 12 }, (_, i) => ({ size: 1e6, appears: [{ slug: 'p' + i }] })), { size: 1e6, appears: [] }] });
        document.body.append(el); const n0 = el.querySelectorAll('.list > div').length, b = el.querySelector('.list + .btn'), t = b?.textContent; b?.click();
        const r = [n0, t, el.querySelectorAll('.list > div').length, !!b && b.hidden, /Not in any release or playlist/.test(el.textContent)];
        el.remove(); S.site.playlists = keep; return r.join(' '); });
      same(many, '10 Show all 13 13 true true', 'more than ten rows: ten, then Show all; tracks in nothing have their own row');
      await page.goto(site.front + '/admin/releases'); await page.waitForSelector('.sec');
      const lib = (await page.locator('.sec').first().locator('.list > div .cols-m').evaluateAll(x => x.map(m => [...m.children].map(e => e.textContent).join(' ')))).join(' | ');
      /* the parts of the grey line stand in columns: each part starts where the same part of the row above starts */
      const cols = await page.locator('.sec').first().locator('.list > div .cols-m').evaluateAll(x => x.map(m => [...m.children].map(e => Math.round(e.getBoundingClientRect().left))));
      if (sz === 'laptop') check(cols.every(r => r.every((l, i) => l === cols[0][i])), 'Library: the parts of each grey line stand in columns', JSON.stringify(cols));
      else check(cols.every(r => r[0] === cols[0][0]), 'Library on a phone: the grey line wraps as text, starting in line', JSON.stringify(cols.map(r => r[0])));
      check(/release · public · downloads off · 1 track · 3\.0 GB/.test(lib) && /playlist · private · downloads off · 2 tracks · 1\.2 GB · 1 counted elsewhere/.test(lib) && /release · private · downloads off · 2 tracks · 1\.0 GB · 1 counted elsewhere/.test(lib),
        'Library: each item with the same size as in Settings', lib);
      await shot(page, `${tag}-2b-library`, page.locator('.sec').first());
      await page.goto(site.front + '/admin/storage'); await page.waitForSelector('.sec');
      check(/Not counted: pictures/.test(await sec(page).innerText()) && /and the originals you kept/.test(await sec(page).innerText()), 'Settings says what is not counted (originals are counted since A8)');
      const gap = await page.evaluate(() => document.querySelector('.r2-cost').getBoundingClientRect().top - document.querySelector('.r2-bar').getBoundingClientRect().bottom);
      const gap2 = await page.evaluate(() => document.querySelector('.r2-meter .msg').getBoundingClientRect().top - document.querySelector('.r2-cost').getBoundingClientRect().bottom);
      check(gap >= 11 && gap2 >= 7, 'the sentences keep their distance from the bar and each other', `${gap} and ${gap2} px`);
      await shot(page, `${tag}-2-settings`, sec(page)); await scan(page, 'Settings, 9.8 GB');

      /* the popup: past the limit, with and without originals, the question once */
      await page.goto(site.front + '/admin/releases'); await page.waitForSelector('.sec'); await hold(page);
      await choose(page, [under]);
      same(await page.locator('.up-pane:not([hidden]) .r2-t').innerText(), '9.8 of 10 GB · 114 MB still to come', 'popup, 9.91 GB: the meter');
      check(await ask(page).isHidden() && await cost(page).isHidden(), 'popup, below 10 GB: no cost');
      check(near(await bars(page, '.up-pane:not([hidden]) .r2-meter'), [98, 0, 1.136]), 'the bar shows this upload as a lighter part');
      await stop(page);
      await choose(page, [bit]);
      same(await askText(page), OVER_BIT, 'popup, 10.25 GB: 0.38 cents');
      await button(page, 'Ask me later');
      same(await cost(page).innerText(), OVER_BIT, '“Ask me later”: the cost is still under the meter');
      await stop(page);
      await choose(page, [big]);
      same(await askText(page), OVER_BIG, 'the next upload asks again; popup, 12.07 GB: 3.1 cents');
      check(/The upload carries on\./.test(await ask(page).innerText()) && !/not counted yet/.test(await ask(page).innerText()), 'the question no longer says originals are not counted (A8 counts them)');
      check(near(await bars(page, '.up-pane:not([hidden]) .r2-meter'), [81.18, 0, 18.82]), 'past the limit the whole bar is what it will be');
      const over = await page.evaluate(() => { const d = document.querySelector('#modal .sheet-dlg'), r = d.getBoundingClientRect(); return { top: d.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)), inert: document.querySelector('.up-pop').inert, left: r.left, right: innerWidth - r.right, bottom: innerHeight - r.bottom, body: UP.el.body.getBoundingClientRect().top, head: UP.el.top.getBoundingClientRect().bottom }; });
      check(over.top && over.inert && over.left >= 0 && over.right >= 0, 'it is a window over the popup, which can’t be used behind it', JSON.stringify(over));
      check(Math.abs(over.body - over.head) < 1, 'nothing in the popup is pushed down');
      if (sz === 'phone') check(Math.abs(over.bottom) < 1, 'on a phone it is at the bottom, where the thumb is');
      await shot(page, `${tag}-3-popup-ask`); await scan(page, 'popup, the question');
      await page.evaluate(() => upKeep(UP, true));
      same(await askText(page), OVER_KEPT, 'its numbers stay true: with originals, 14.95 GB, 7.4 cents');
      await page.evaluate(() => upKeep(UP, false));
      same(await askText(page), OVER_BIG, 'and back');
      await page.keyboard.press('Escape');
      check(await ask(page).isHidden() && await page.evaluate(() => UP && !UP.min && !UP.el.pop.inert), 'Escape closes only the question, not the popup');
      await page.evaluate(() => upPaint(true)); await page.waitForTimeout(600);
      check(await ask(page).isHidden(), 'and it does not come back in this upload');
      await stop(page);

      /* it never comes while someone types, or over another question, and goes again if it fits after all */
      await choose(page, [under]);
      await page.getByRole('button', { name: 'Next: Details' }).click();
      const title = page.locator('.up-pane:not([hidden]) label.f', { hasText: 'Title' }).locator('input');
      await title.fill(''); await title.pressSequentially('Night ');
      await page.evaluate(() => { UP.used += 2e9; upPaint(true); });
      await title.pressSequentially('Bloom', { delay: 120 }); await page.waitForTimeout(600);
      check(await ask(page).isHidden() && await title.inputValue() === 'Night Bloom' && await title.evaluate(x => x === document.activeElement), 'it waits while someone types, and no letter is lost', await title.inputValue());
      await title.press('Tab'); await page.waitForTimeout(700);
      check(await ask(page).isHidden(), 'also from one field to the next');
      await page.evaluate(() => document.activeElement.blur());
      await ask(page).waitFor({ timeout: 3000 }).catch(() => {});
      check(await ask(page).isVisible() && await title.inputValue() === 'Night Bloom', 'it comes once the fields are left');
      await shot(page, `${tag}-4-popup-details`); await scan(page, 'popup, details');
      await page.evaluate(() => { UP.used -= 2e9; upPaint(true); });
      check(await ask(page).isHidden(), 'it closes by itself if it fits after all');
      await page.locator('.up-stop-b').click();
      await page.evaluate(() => { UP.used += 2e9; upPaint(true); }); await page.waitForTimeout(600);
      check(await ask(page).isHidden() && await page.locator('.up-stop').isVisible(), 'one question at a time: Stop the upload comes first');
      await page.keyboard.press('Escape');
      await ask(page).waitFor({ timeout: 3000 }).catch(() => {});
      check(await ask(page).isVisible() && await page.locator('.up-stop').isHidden(), 'then this one comes');
      await button(page, 'Ask me later'); await stop(page);

      await choose(page, [big]);
      await ask(page).waitFor(); await button(page, 'OK, I understand');
      check(await ask(page).isHidden() && await page.evaluate(() => !UP.el.pop.inert), 'OK, I understand takes it away');
      same(await cost(page).innerText(), OVER_BIG, 'the cost stays under the meter');
      await shot(page, `${tag}-5-popup-ok`, cost(page)); await scan(page, 'popup, understood');
      await page.evaluate(() => { UP.el.count.textContent = '100 %'; UP.el.rest.textContent = ' · all uploaded · 43 MB'; });
      const clear = await page.evaluate(() => { const l = document.querySelector('.up-line'), s = getComputedStyle(l, '::before'), t = getComputedStyle(document.querySelector('.up-top')); return s.backgroundColor === t.backgroundColor && parseFloat(s.width) > l.getBoundingClientRect().width; });
      check(clear, 'the words in the header have a clear background that is as long as they are');
      await stop(page);
      await page.reload(); await page.waitForSelector('.sec');
      await choose(page, [big]); await page.waitForTimeout(600);
      check(await ask(page).isHidden() && await cost(page).innerText() === OVER_BIG, 'after a reload it is not asked again, and the cost is still said');
      /* asked again only once the cost has grown by $1 a month (decided 2 Dec 2026): OK was at 4.5 cents */
      await page.evaluate(() => { UP.used += 60e9; upPaint(true); }); await page.waitForTimeout(600);
      check(await ask(page).isHidden(), 'grown to 94.5 cents (73 GB): not asked again');
      await page.evaluate(() => { UP.used += 7e9; upPaint(true); });
      await ask(page).waitFor({ timeout: 3000 }).catch(() => {});
      check(await ask(page).isVisible() && /about \$1\.05 a month/.test(await ask(page).innerText()) && /asks again only when the cost has grown by another \$1 a month/.test(await ask(page).innerText()),
        'grown to $1.05 (80 GB): asked again, and it says when it will ask next');
      await button(page, 'OK, I understand');
      check(await page.evaluate(() => JSON.parse(localStorage.getItem('site.r2-ok'))) === 1050, 'the new OK is remembered with its cost');
      await stop(page);
      check(!errs.length, 'no errors in the page', errs.join(' | '));
      await ctx.close();
    }
    same(await stored(), SEEDED, 'the stopped uploads left nothing behind');

    /* ---------- around the limit and above, in Settings */
    console.log(`\n${engine}: around the limit`);
    { const { ctx, page, errs } = await open('phone', 'light');
      for (const [bytes, t, bar, text, name] of CASES) {
        sql(`UPDATE tracks SET flac_size = ${bytes - SEEDED + 1_188_000_000} WHERE id='seedloose'`);
        if (!same(await stored(), bytes, `${name}: ${bytes.toLocaleString('en')} bytes stored`)) continue;
        await page.reload(); await page.waitForSelector('.r2-meter');
        same(await sec(page).locator('.r2-t').first().innerText(), t, `${name}: the meter`);
        same(await sec(page).locator('.r2-cost').innerText(), text, `${name}: the sentence`);
        check(near(await bars(page, '.sec .r2-meter'), [bar, 0, 0]), `${name}: the bar`);
        await scan(page, name);
        if (bytes === 13_200_000_000) await shot(page, `${engine}-phone-light-6-above`, sec(page));
      }
      check(!errs.length, 'no errors in the page', errs.join(' | '));
      await ctx.close(); }

    /* ---------- exactly 10 GB, and an upload that really happens */
    console.log(`\n${engine}: a real upload across the limit, replaced, and one that fails`);
    sql(`UPDATE tracks SET flac_size = ${10_000_000_000 - SEEDED + 1_188_000_000} WHERE id='seedloose'`);
    { const { ctx, page, errs } = await open('laptop', 'dark', '/admin/releases');
      const close = async () => { await page.evaluate(() => UP.saves); await page.locator('.up-pop .ic[aria-label="Close"]').click(); await page.waitForFunction(() => !UP); await page.waitForTimeout(600); };
      const finished = () => page.waitForFunction(() => UP && UP.finished, null, { timeout: 120000 });
      await choose(page, [six]);
      await page.waitForFunction(() => UP.files[0].state === 'fail');
      check(await ask(page).isHidden() && await cost(page).isHidden(), 'at exactly 10 GB, a file that failed costs nothing');
      same(await page.locator('.up-pane:not([hidden]) .r2-t').innerText(), '10.0 of 10 GB', 'and nothing is still to come');
      await close();
      same(await stored(), 10_000_000_000, 'and nothing was stored');

      await choose(page, [small[engine]]);
      await finished();
      const now = await stored(), mb = Math.round((now - 10e9) / 1e6);   // real sizes: what the site says it stores
      check(now > 10e9 && mb >= 1 && mb < 100, 'it arrives without an answer to the question', `${now - 10e9} bytes above`);
      same(await askText(page), `After this upload: 10.0 GB. That is ${mb} MB${FREE}$0.02${BILL}`, 'and the question has the real size');
      await button(page, 'OK, I understand');
      await close();
      await choose(page, [small[engine]]);
      await page.waitForFunction(() => UP.files[0].state === 'skip');
      same(await cost(page).innerText(), `After this upload: 10.0 GB. That is ${mb} MB${FREE}$0.02${BILL}`, 'a file that is already there adds nothing');
      await page.locator('.up-known button', { hasText: 'Replace the audio' }).click();
      await page.waitForFunction(() => UP.files[0].state === 'done');
      same(await stored(), now, 'replaced: the site stores the same as before');
      same(await cost(page).innerText(), `After this upload: 10.0 GB. That is ${mb} MB${FREE}$0.02${BILL}`, 'and the popup does not count the old audio as well');
      await scan(page, 'popup, replaced');
      await close();
      check(!errs.filter(e => !/Failed to load resource/.test(e)).length, 'no errors in the page', errs.join(' | '));
      await ctx.close(); }
    await browser.close();
  }
} finally {
  site.stop();
  if (!process.env.KEEP) rmSync(dir, { recursive: true, force: true });
}
console.log(`\n${count - bad} of ${count} checks passed${bad ? `, ${bad} FAILED` : ''}`);
process.exit(bad ? 1 : 0);
