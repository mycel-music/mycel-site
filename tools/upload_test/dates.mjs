/* Dates that people type, in WebKit, Chromium and Firefox: every way of writing one is kept in one form, and a date that
   could be two days is asked about, never guessed. In the upload popup, the release editor and Admin → Media. Also that
   the popup's Details with one track fit without scrolling on a laptop.
     PLAYWRIGHT=<folder of playwright-core> node tools/upload_test/dates.mjs [engine]
   Starts an empty local site. SHOTS=<folder> keeps screenshots. Needs wrangler, ffmpeg and playwright-core with its browsers. */
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { startSite } from './site.mjs';
import { tone } from './files.mjs';

const pw = createRequire(import.meta.url)(process.env.PLAYWRIGHT ? resolve(process.env.PLAYWRIGHT) : 'playwright-core');
const only = process.argv[2], engines = ['webkit', 'chromium', 'firefox'].filter(e => !only || e === only);
const dir = mkdtempSync(join(tmpdir(), 'mycel-dates-')), shots = process.env.SHOTS && resolve(process.env.SHOTS);
if (shots) mkdirSync(shots, { recursive: true });
let bad = 0, count = 0;
const check = (ok, name, note = '') => { count++; if (!ok) bad++; console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${note ? `  (${note})` : ''}`); return !!ok; };

/* typed → kept; two dates: it has to ask; null: can't be read */
const CASES = [
  ['', ''], ['  ', ''], ['2025', '2025'], ['2025-12', '2025-12'], ['2025-12-01', '2025-12-01'], ['2025 12 1', '2025-12-01'], ['2025/12/1', '2025-12-01'], ['2025.12.01', '2025-12-01'], ['20251201', '2025-12-01'],
  ['01.12.2025', '2025-12-01'], ['1.12.2025', '2025-12-01'], ['1. 12. 2025', '2025-12-01'], ['12.01.2025', '2025-01-12'], ['12.2025', '2025-12'], ['12/2025', '2025-12'],
  ['1st of December 2025', '2025-12-01'], ['1 December 2025', '2025-12-01'], ['December 1, 2025', '2025-12-01'], ['Dec 1st, 2025', '2025-12-01'], ['2025 December 1', '2025-12-01'], ['dec 2025', '2025-12'], ['Sept 2024', '2024-09'], ['February 2024', '2024-02'],
  ['1. Dezember 2025', '2025-12-01'], ['3. März 2024', '2024-03-03'], ['3. Maerz 2024', '2024-03-03'], ['Okt. 2024', '2024-10'], ['1 décembre 2025', '2025-12-01'], ['1 de diciembre de 2025', '2025-12-01'],
  ['13/12/2025', '2025-12-13'], ['12/13/2025', '2025-12-13'], ['05/05/2025', '2025-05-05'], ['2024-02-29', '2024-02-29'], ['2024-02-14T10:00:00Z', '2024-02-14'], ['2024-02-14 10:00:00', '2024-02-14'],
  /* two digits for the year */
  ['01.12.26', '2026-12-01'], ['1.12.26', '2026-12-01'], ['1. 12. 26', '2026-12-01'], ['12.05.98', '1998-05-12'], ['12.05.00', '2000-05-12'], ['29.02.24', '2024-02-29'], ['13/12/26', '2026-12-13'], ['12/13/26', '2026-12-13'], ['05/05/26', '2026-05-05'],
  ['1 Dec 26', '2026-12-01'], ['1st of December 26', '2026-12-01'], ['Dec 1, 26', '2026-12-01'], ['1. Dezember 26', '2026-12-01'], ['31 Dec 99', '1999-12-31'],
  ['01/12/26', ['2026-12-01', '2026-01-12']], ['12/01/26', ['2026-01-12', '2026-12-01']], ['01 12 26', ['2026-12-01', '2026-01-12']],
  ['26-12-01', ['2001-12-26', '2026-12-01']], ['01-12-26', ['2026-12-01', '2026-01-12', '2001-12-26']], ['99-12-31', '1999-12-31'],
  ['01/12/2025', ['2025-12-01', '2025-01-12']], ['01-12-2025', ['2025-12-01', '2025-01-12']], ['12 01 2025', ['2025-01-12', '2025-12-01']],
  ['2025-02-29', null], ['31.04.2025', null], ['01.13.2025', null], ['2025-13-01', null], ['2025-00', null], ['0.12.2025', null], ['dec 25', null], ['12/26', null], ['12.26', null], ['26', null], ['1.12.6', null], ['32.12.26', null], ['29.02.26', null], ['May June 26', null], ['soon', null], ['Smarch 2025', null], ['202', null], ['12025', null], ['1825', null], ['1 2 3 2025', null], ['2024 2025', null], ['1 May June 2025', null],
];
const WORDS = [['2025', '2025', '2025'], ['2025-12', 'December 2025', '12.2025'], ['2025-12-01', '1 December 2025', '01.12.2025'], ['', '', '']];

const song = Object.fromEntries(engines.map((e, i) => [e, tone(join(dir, `song ${e}.wav`), 5 + i, 44100, 'pcm_s16le')]));
const song2 = Object.fromEntries(engines.map((e, i) => [e, tone(join(dir, `phone ${e}.wav`), 9 + i, 44100, 'pcm_s16le')]));
const site = await startSite(dir);
try {
  for (const engine of engines) {
    const browser = await pw[engine].launch(engine === 'chromium' ? { channel: 'chromium' } : {});
    const open = async (path, width = 1280, height = 800, theme = 'dark') => {
      const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2 });
      await ctx.addCookies([{ name: 'site_s', value: site.session, url: site.front, httpOnly: true, sameSite: 'Lax' }]);
      await ctx.addInitScript(t => { try { localStorage.setItem('site.theme', JSON.stringify(t)); } catch {} }, theme);
      const page = await ctx.newPage(), errs = [];
      page.on('pageerror', e => errs.push(String(e)));
      await page.goto(site.front + path);
      return { ctx, page, errs };
    };
    const shot = async (page, name) => { if (shots) { await page.waitForTimeout(350); await page.screenshot({ path: join(shots, `${engine}-${name}.png`) }); } };
    const wide = page => page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1 || [...document.querySelectorAll('.up-pop *, .date-note *')].some(e => e.getBoundingClientRect().width && e.getBoundingClientRect().right > innerWidth + 1));
    const date = async slug => (await site.api('GET', '/api/p/' + slug)).date;
    const until = async (fn, want) => { let v; for (let i = 0; i < 30; i++) { v = await fn(); if (v === want) break; await new Promise(r => setTimeout(r, 100)); } return v; };

    console.log(`\n${engine}: every way of writing a date`);
    const { ctx, page, errs } = await open('/admin/releases'); await page.waitForSelector('.sec');
    const got = await page.evaluate(list => list.map(([t]) => readDate(t)), CASES);
    CASES.forEach(([text, want], i) => check(JSON.stringify(got[i]) === JSON.stringify(want === null ? {} : Array.isArray(want) ? { either: want } : { iso: want }), `“${text}” → ${JSON.stringify(want)}`, JSON.stringify(got[i])));
    const yr = new Date().getFullYear(), yy = n => String(n % 100).padStart(2, '0');
    const edge = await page.evaluate(list => list.map(t => readDate(t).iso), [`01.12.${yy(yr + 5)}`, `01.12.${yy(yr + 6)}`]);
    check(edge[0] === `${yr + 5}-12-01` && edge[1] === `${yr - 94}-12-01`, 'two digits: five years from now is 20xx, six is 19xx', edge.join(', '));
    const shown = await page.evaluate(list => list.map(([d]) => [dateWords(d), fmtDate(d), readDate(dateWords(d)).iso]), WORDS);
    WORDS.forEach(([d, words, dots], i) => check(shown[i][0] === words && shown[i][1] === dots && shown[i][2] === d, `${d || '(nothing)'} is shown as “${words}” and “${dots}”, and can be read again`, shown[i].join(' | ')));
    check(await page.evaluate(() => fmtDate('1st of December 2025') === '01.12.2025' && fmtDate('2025 12 1') === '01.12.2025' && fmtDate('01/12/2025') === '01/12/2025'), 'a date kept as it was typed is shown like the others, unless it could be two days');

    console.log(`\n${engine}: the upload popup`);
    await page.getByRole('button', { name: 'Add music' }).first().click();
    await page.locator('.up-pane:not([hidden]) .up-opt', { hasText: 'A release' }).click();
    const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.locator('.up-pick').click()]);
    await fc.setFiles([song[engine]]);
    await page.waitForFunction(() => UP.finished && UP.pl, null, { timeout: 60000 });
    await page.getByRole('button', { name: 'Next: Details' }).click();
    const slug = () => page.evaluate(() => UP.pl.slug), pane = page.locator('.up-pane:not([hidden])');
    const inp = pane.locator('label.f', { hasText: 'Date' }).locator('input'), note = pane.locator('.date-note'), step = () => page.evaluate(() => UP.step);
    const size = await page.evaluate(() => [UP.el.body.scrollHeight, UP.el.body.clientHeight]);
    check(size[0] <= size[1], 'Details with one track fit without scrolling (1280 × 800)', size.join(' of '));
    await shot(page, 'details');
    await inp.fill('1st of December 2025'); await inp.blur();
    check(await inp.inputValue() === '1 December 2025' && await note.isHidden(), 'what was understood is written into the field', await inp.inputValue());
    check(await until(async () => date(await slug()), '2025-12-01') === '2025-12-01', 'and kept as 2025-12-01');
    await inp.fill('01.12.26'); await inp.blur();
    check(await inp.inputValue() === '1 December 2026' && await until(async () => date(await slug()), '2026-12-01') === '2026-12-01', 'a year of two digits is written out', await inp.inputValue());
    await inp.fill('01/12/26'); await inp.blur();
    check(/Which day do you mean\?/.test(await note.innerText()) && await note.getByRole('button').count() === 2, 'and asked about if it could be two days', (await note.innerText()).replace(/\s+/g, ' '));
    await inp.fill('01-12-26'); await inp.blur();
    check(await note.getByRole('button').count() === 3 && !await wide(page), 'with dashes there can be three', (await note.innerText()).replace(/\s+/g, ' '));
    await inp.fill('2025-12-01'); await inp.blur(); await until(async () => date(await slug()), '2025-12-01');
    await inp.fill('03/04/2024');
    await page.getByRole('button', { name: 'Next: Access' }).click();
    check(await step() === 3 && (await note.innerText()).replace(/\s+/g, ' ').trim() === 'Which day do you mean? 3 April 2024 4 March 2024', 'it asks which day is meant, and Next waits for it', `step ${await step()}, ${(await note.innerText()).replace(/\s+/g, ' ')}`);
    await page.evaluate(() => upDraw());
    check(await note.isVisible() && await inp.inputValue() === '03/04/2024', 'the question stays when the popup is drawn again');
    check(await date(await slug()) === '2025-12-01', 'and nothing is kept before the answer');
    await shot(page, 'popup-ask'); check(!await wide(page), 'nothing is wider than the screen');
    await note.getByRole('button', { name: '3 April 2024' }).click();
    check(await note.isHidden() && await inp.inputValue() === '3 April 2024' && await until(async () => date(await slug()), '2024-04-03') === '2024-04-03', 'the day that was chosen is kept', await date(await slug()));
    await inp.fill('soon'); await inp.blur();
    check(/can’t be read as a date, so it is not saved/.test(await note.innerText()) && await inp.getAttribute('aria-invalid') === 'true' && await date(await slug()) === '2024-04-03', 'a date that can’t be read is said, and not kept');
    check((await note.innerText()).replace(/\s+/g, ' ').trim() === 'This can’t be read as a date, so it is not saved. Write it as YYYY, DD.MM.YYYY or MM/DD/YYYY (two digits for the year are fine too), or leave it empty.', 'and the line names the ways to write one', await note.innerText());
    const ways = await page.evaluate(() => ['2026', '31.12.2026', '12/31/2026', '31.12.26', '12/31/26'].map(t => readDate(t).iso));
    check(ways.join() === '2026,2026-12-31,2026-12-31,2026-12-31,2026-12-31', 'each of them works as it says', ways.join(', '));
    await shot(page, 'popup-unreadable'); check(!await wide(page), 'nothing is wider than the screen');
    await inp.fill(''); await page.getByRole('button', { name: 'Next: Access' }).click();
    check(await step() === 4 && await until(async () => date(await slug()), '') === '', 'it can be left empty');
    const s = await slug(), id = await page.evaluate(() => UP.pl.id);
    await ctx.close();
    /* on a phone */
    const ph = await open('/admin/releases', 390, 844, 'light'); await ph.page.waitForSelector('.sec');
    await ph.page.getByRole('button', { name: 'Add music' }).first().click();
    await ph.page.locator('.up-pane:not([hidden]) .up-opt', { hasText: 'A release' }).click();
    const [pc] = await Promise.all([ph.page.waitForEvent('filechooser'), ph.page.locator('.up-pick').click()]);
    await pc.setFiles([song2[engine]]);
    await ph.page.waitForFunction(() => UP.finished && UP.pl, null, { timeout: 60000 });
    await ph.page.getByRole('button', { name: 'Next: Details' }).click();
    await shot(ph.page, 'phone-details');
    const f3 = await ph.page.locator('.up-pane:not([hidden]) .three > *').evaluateAll(x => x.map(y => { const r = y.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width)]; }));
    check(Math.abs(f3[0][1] - f3[1][1]) <= 1 && f3[1][0] > f3[0][0] && f3[2][1] > f3[0][1] && f3[2][2] > f3[0][2] * 1.7, 'on a phone, Date and Label are side by side, the catalogue number below', JSON.stringify(f3));
    const pd = ph.page.locator('.up-pane:not([hidden]) label.f', { hasText: 'Date' }).locator('input');
    await pd.fill('30 September 2025'); await pd.blur();
    const room = page => page.evaluate(x => { const i = [...document.querySelectorAll('input')].find(y => y.value === x && y.offsetWidth); if (!i) return [1, 0]; const st = getComputedStyle(i), c = document.createElement('canvas').getContext('2d'); c.font = `${st.fontWeight} ${st.fontSize} ${st.fontFamily}`;
      return [Math.ceil(c.measureText(x).width), Math.floor(i.clientWidth - parseFloat(st.paddingLeft) - parseFloat(st.paddingRight))]; }, '30 September 2025');
    const r1 = await room(ph.page);
    check(r1[0] <= r1[1], 'the longest date can be read in full', r1.join(' of ') + ' px');
    await pd.fill('03/04/2024'); await pd.blur();
    await pd.fill('soon'); await pd.blur(); await shot(ph.page, 'phone-unreadable'); check(!await wide(ph.page), 'the line with the ways to write one fits (390)');
    await pd.fill('03/04/2024'); await pd.blur();
    await shot(ph.page, 'phone-ask'); check(!await wide(ph.page), 'nothing is wider than the screen (390)');
    await ph.ctx.close();

    console.log(`\n${engine}: the release editor and Media`);
    const ed = await open('/admin/releases'), e = ed.page.locator('label.f', { hasText: 'Release date' }).locator('input');
    const edit = async () => { await ed.page.locator('.list > div', { has: ed.page.locator(`a[href="/p/${s}"]`) }).getByRole('button', { name: 'Edit' }).click(); await e.waitFor(); };
    await edit();
    await e.fill('1. Dezember 2025'); await e.blur();
    check(await e.inputValue() === '1 December 2025' && await until(() => date(s), '2025-12-01') === '2025-12-01', 'the editor keeps the same form', `${await e.inputValue()}, ${await date(s)}`);
    await e.fill('01/02/2025'); await e.blur();
    const en = ed.page.locator('.side .date-note');
    await e.scrollIntoViewIfNeeded();
    check(/Which day do you mean\?/.test(await en.innerText()) && await date(s) === '2025-12-01', 'and asks in the same way');
    await shot(ed.page, 'editor-ask');
    await en.getByRole('button', { name: '1 February 2025' }).click();
    check(await until(() => date(s), '2025-02-01') === '2025-02-01', 'and keeps the answer', await date(s));
    await e.fill('30.9.2025'); await e.blur();
    const r2 = await room(ed.page);
    check(r2[0] <= r2[1], 'the longest date can be read in full there too', r2.join(' of ') + ' px');
    /* what was kept before this: shown in words where it is clear, as it was where it isn't */
    await site.api('POST', '/api/admin/playlist/' + id, { date: '01/12/2025' });
    await ed.page.goto(site.front + '/admin/releases'); await edit();
    check(await e.inputValue() === '01/12/2025' && await date(s) === '01/12/2025', 'an old date that could be two days stays as it is until someone changes it');
    check(!ed.errs.length, 'no errors in the editor', ed.errs.join(' | '));
    await ed.ctx.close();

    const md = await open('/admin/mixes', 390, 844, 'light'); await md.page.waitForSelector('.sec');
    const f = md.page.getByPlaceholder('Date — 2025 or 1 December 2025'), mn = md.page.locator('.date-note'), n0 = (await site.api('GET', '/api/site')).media.length;
    await md.page.getByPlaceholder(/^Link — YouTube/).fill('https://example.com/article'); await md.page.getByPlaceholder(/^Title/).fill('An article'); await f.fill('01/12/2025');
    await md.page.getByRole('button', { name: 'Add', exact: true }).click();
    check(/Which day do you mean\?/.test(await mn.innerText()) && (await site.api('GET', '/api/site')).media.length === n0, 'Media asks before it adds anything');
    const gap = await md.page.evaluate(() => { const n = document.querySelector('.date-note'), i = n.previousElementSibling; return n.getBoundingClientRect().top - i.getBoundingClientRect().bottom; });
    check(gap >= 7 && gap < 20, 'the question is right below the date', gap + ' px');
    await shot(md.page, 'media-ask'); check(!await wide(md.page), 'nothing is wider than the screen (390)');
    await mn.getByRole('button', { name: '1 December 2025' }).click();
    await md.page.getByRole('button', { name: 'Add', exact: true }).click();
    await until(async () => (await site.api('GET', '/api/site')).media.length, n0 + 1);
    check((await site.api('GET', '/api/site')).media.some(m => m.title === 'An article' && m.date === '2025-12-01'), 'and keeps the same form', JSON.stringify((await site.api('GET', '/api/site')).media.map(m => m.date)));
    check(!errs.length && !md.errs.length, 'no errors in the pages', [...errs, ...md.errs].join(' | '));
    await md.ctx.close();
    await browser.close();
  }
} finally {
  site.stop();
  if (!process.env.KEEP) rmSync(dir, { recursive: true, force: true });
}
console.log(`\n${count - bad} of ${count} checks passed${bad ? `, ${bad} FAILED` : ''}`);
process.exit(bad ? 1 : 0);
