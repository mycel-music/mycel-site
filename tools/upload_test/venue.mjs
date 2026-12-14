/* Where a mix was recorded (static/places.js, migration 11): the party or night, the venue, its city and country, apart
   from the label, which is a record label again.
   - A site from before: its table lacks the columns. The update adds them, and marks only the mixes that have a label.
   - The answers: /api/site and a release's answer carry the four fields (empty for other kinds); a wrong country is
     refused; a release keeps none; a mix turned into a release keeps them unshown; the page a search engine reads says
     the place as a place and never calls an unsure label a record label.
   - In WebKit and Chromium, on a laptop (dark) and at 390 px (light): a mix made in Add music with the fields, its
     editor (fields lined up, a change saved), the question an old mix asks, each of its three answers, and the home page.
     PLAYWRIGHT=<folder of playwright-core> node tools/upload_test/venue.mjs   (SHOTS=<folder> also saves pictures)
   Needs wrangler, ffmpeg and playwright-core with its browsers. Every name here is made up. */
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { startSite, press } from './site.mjs';
import { tone } from './files.mjs';

const pw = createRequire(import.meta.url)(process.env.PLAYWRIGHT ? resolve(process.env.PLAYWRIGHT) : 'playwright-core');
const dir = mkdtempSync(join(tmpdir(), 'mycel-venue-')), shots = process.env.SHOTS && resolve(process.env.SHOTS);
if (shots) mkdirSync(shots, { recursive: true });
let n = 0, bad = 0;
const check = (ok, what, more = '') => { n++; if (!ok) bad++; console.log(ok ? '  ok  ' : '  FAIL', what, ok ? '' : more); return !!ok; };
const PLACE = ['event', 'venue', 'venue_city', 'venue_country'];
const q = s => `'${String(s).replace(/'/g, "''")}'`;
let site = await startSite(dir), k = 0;
const visitor = path => fetch(site.base + path).then(r => r.headers.get('content-type')?.includes('json') ? r.json() : r.text());
const pub = async slug => (await visitor('/api/site')).playlists.find(p => p.slug === slug);
/* a row as an old site has it: written straight into the table */
const oldRow = (title, kind, label, more = {}) => {
  const id = 'old' + ++k, slug = 'old-' + k, row = { id, slug, title, kind, artist: 'Test Artist', label, links: '[]', visibility: 'public', download: 'off', created: 1, updated: 1, ...more };
  site.sql(`INSERT INTO playlists(${Object.keys(row).join(',')}) VALUES(${Object.values(row).map(q).join(',')})`);
  return { id, slug };
};

try {
  /* ---------- a site from before: no place columns yet */
  console.log('\na site from before the place had fields');
  await site.stop();
  site.sql(`ALTER TABLE playlists DROP COLUMN ${PLACE.join('; ALTER TABLE playlists DROP COLUMN ')}; ALTER TABLE playlists DROP COLUMN place_ask; UPDATE settings SET v='10' WHERE k='schema'`);
  const cols = () => site.sql('PRAGMA table_info(playlists)').map(r => r.name);
  check(!cols().some(c => [...PLACE, 'place_ask'].includes(c)), 'the table lacks the columns, as on a site from before');
  const oldMix = oldRow('Spore Social Set', 'mix', 'Hyphae Hall'), plainMix = oldRow('Kitchen Session', 'mix', ''), rel = oldRow('Night Bloom', 'release', 'Bench Records');
  site = await startSite(dir, { state: site.state });
  check([...PLACE, 'place_ask'].every(c => cols().includes(c)), 'after the update the table has event, venue, venue_city, venue_country and place_ask', cols().join());
  const asked = site.sql("SELECT slug FROM playlists WHERE place_ask=1").map(r => r.slug);
  check(asked.join() === oldMix.slug, 'only the mix with a label is marked to ask; the empty mix and the release are not', asked.join());
  check(site.sql(`SELECT label, venue, event FROM playlists WHERE id=${q(oldMix.id)}`)[0].label === 'Hyphae Hall', 'nothing was moved by itself');
  const om = await pub(oldMix.slug), pr = await pub(rel.slug), pm = await pub(plainMix.slug);
  check(om.label_unsure === true && om.label === 'Hyphae Hall' && PLACE.every(f => om[f] === ''), '/api/site: the old mix says its label is unsure, with four empty place fields', JSON.stringify(om));
  check(!('label_unsure' in pr) && !('label_unsure' in pm) && PLACE.every(f => pr[f] === '' && pm[f] === ''), '/api/site: the release and the empty mix carry no unsure mark, and empty fields');
  const oldPage = await visitor('/p/' + oldMix.slug);
  check(oldPage.includes('Hyphae Hall') && !/recordLabel/.test(oldPage), 'the served page of the old mix shows the text, but never as a record label');
  const relPage = await visitor('/p/' + rel.slug);
  check(/"recordLabel":\{"@type":"Organization","name":"Bench Records"\}/.test(relPage), 'a release’s label is still its record label');

  /* ---------- the answers */
  console.log('\nwhat the site takes and gives');
  const mk = (title, kind) => site.api('POST', '/api/admin/playlist', { title, kind });
  const put = (id, body) => fetch(site.base + '/api/admin/playlist/' + id, { method: 'POST', headers: { 'X-Site': '1', cookie: 'site_s=' + site.session, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const mix = await mk('Mycorrhiza Live', 'mix');
  let r = await put(mix.id, { event: ' Spore Social ', venue: 'Hyphae Hall', venue_city: 'Lichenburg', venue_country: 'de', label: 'Bench Records', visibility: 'public' });
  let j = await r.json();
  check(r.ok && j.event === 'Spore Social' && j.venue === 'Hyphae Hall' && j.venue_city === 'Lichenburg' && j.venue_country === 'DE' && j.label === 'Bench Records', 'a mix keeps its four fields: trimmed, the country as a code in capitals', JSON.stringify(j));
  for (const bad of ['XX', 'Germany', 'D', 'EU']) {
    r = await put(mix.id, { venue_country: bad });
    check(r.status === 400 && /country/i.test((await r.json()).error || ''), `a wrong country (“${bad}”) is refused`, String(r.status));
  }
  check((await site.api('GET', '/api/p/' + mix.slug)).venue_country === 'DE', 'and the country stays as it was');
  r = await put(mix.id, { venue_country: '' }); check(r.ok && (await r.json()).venue_country === '', 'an empty country is fine');
  await put(mix.id, { venue_country: 'GB' });
  const sp = await pub(mix.slug);
  check(sp && sp.kind === 'mix' && sp.event === 'Spore Social' && sp.venue === 'Hyphae Hall' && sp.venue_city === 'Lichenburg' && sp.venue_country === 'GB' && sp.label === 'Bench Records' && !('label_unsure' in sp),
    '/api/site, signed out: the mix with event, venue, venue_city, venue_country and its label', JSON.stringify(sp));
  const page = await visitor('/p/' + mix.slug);
  check(page.includes('Spore Social · Hyphae Hall, Lichenburg, United Kingdom') && /"locationCreated":\{"@type":"Place","name":"Hyphae Hall","address":\{"@type":"PostalAddress","addressLocality":"Lichenburg","addressCountry":"GB"\}\}/.test(page)
    && /"recordLabel":\{"@type":"Organization","name":"Bench Records"\}/.test(page), 'the served page: the place as a place (and in its data), the label as the record label');
  check((await visitor('/')).includes('Mycorrhiza Live</a> — Spore Social · Hyphae Hall, Lichenburg, United Kingdom · Bench Records'), 'the served home page lists the mix with its place');
  const relNew = await mk('Leaf Litter EP', 'release');
  j = await (await put(relNew.id, { venue: 'Hyphae Hall', event: 'Spore Social', label: 'Bench Records' })).json();
  check(PLACE.every(f => j[f] === '') && j.label === 'Bench Records' && !site.sql(`SELECT venue FROM playlists WHERE id=${q(relNew.id)}`)[0].venue, 'a release takes no place: only its label');
  j = await (await put(mix.id, { kind: 'release' })).json();
  check(PLACE.every(f => j[f] === '') && site.sql(`SELECT venue FROM playlists WHERE id=${q(mix.id)}`)[0].venue === 'Hyphae Hall', 'a mix turned into a release shows no place, and keeps it in the database');
  j = await (await put(mix.id, { kind: 'mix' })).json();
  check(j.venue === 'Hyphae Hall' && j.venue_country === 'GB', 'turned back into a mix, it has its place again');
  await put(mix.id, { visibility: 'fan' });
  const locked = await pub(mix.slug);
  check(locked.locked && locked.venue === 'Hyphae Hall' && locked.label === 'Bench Records', 'a superfan mix, locked: the place goes where the label went before, nothing more', JSON.stringify(locked));
  await put(mix.id, { visibility: 'private' });
  check(!await pub(mix.slug), 'a private mix is not in the public list at all');
  await put(mix.id, { visibility: 'public' });
  const byHand = oldRow('Hand Typed', 'mix', 'Somewhere Else', { place_ask: 1 });
  await put(byHand.id, { label: 'Other Records' });
  check(!(await pub(byHand.slug)).label_unsure, 'writing the label by hand answers the question too');

  /* ---------- in the browsers */
  const wavs = [];
  for (const engine of ['webkit', 'chromium']) {
    const browser = await pw[engine].launch(engine === 'chromium' ? { channel: 'chromium' } : {});
    for (const [sz, vp, theme] of [['laptop', { width: 1280, height: 800 }, 'dark'], ['phone', { width: 390, height: 844 }, 'light']]) {
      const at = `${engine} ${sz}`, tag = `${engine}-${sz}-${theme}`; console.log(`\n${at}, ${theme}`);
      const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 2, hasTouch: sz === 'phone' });
      await ctx.addCookies([{ name: 'site_s', value: site.session, url: site.front, httpOnly: true, sameSite: 'Lax' }]);
      await ctx.addInitScript(t => { try { localStorage.setItem('site.theme', JSON.stringify(t)); } catch {} }, theme);
      const page = await ctx.newPage(), errs = [];
      page.on('pageerror', e => errs.push(String(e)));
      const shot = async name => { if (shots) { await page.waitForTimeout(350); await page.screenshot({ path: join(shots, `${tag}-${name}.png`) }); } };
      const field = (scope, name) => page.locator(`${scope} label.f`).filter({ has: page.locator('span', { hasText: new RegExp(`^${name}$`) }) });
      const pickCountry = async (scope, name) => { await press(field(scope, 'Country').locator('.dd')); await page.locator('.dd-q').fill(name); await page.keyboard.press('Enter'); };
      const stray = () => page.evaluate(() => { const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT), hits = [];
        for (let t; (t = w.nextNode());) if (/\b(undefined|NaN|null|false)\b/.test(t.data) && !t.parentElement.closest('script, textarea')) hits.push(t.data.trim().slice(0, 40)); return hits; });
      await page.goto(site.front + '/admin/releases'); await page.waitForSelector('.sec');

      /* files that name a label and a catalogue number in their tags: a mix starts without them */
      const tagged = n => tone(join(dir, `set ${tag} ${n}.flac`), 8 + wavs.push(1) / 10, 44100, 'flac', '-metadata', 'LABEL=Tagged Records', '-metadata', 'CATALOGNUMBER=TAG001');
      const pane = s => page.locator('.up-pane:not([hidden])').locator(s), D = '.up-pane:not([hidden])';
      const startUp = async (type, file) => {
        await press(page.getByRole('button', { name: 'Add music' }).first());
        await press(pane('.up-opt').filter({ hasText: type }));
        const [fc] = await Promise.all([page.waitForEvent('filechooser'), press(page.locator('.up-pick'))]); await fc.setFiles(file);
        await page.waitForFunction(() => UP.files.length === 1 && UP.pl);
        await press(page.getByRole('button', { name: 'Next: Details' }));
      };
      const labCat = () => Promise.all(['Label', 'Catalogue number'].map(f => field(D, f).locator('input').inputValue()));
      await startUp('A release', tagged('a'));
      check((await labCat()).join('|') === 'Tagged Records|TAG001', `${at}: a release takes its label and catalogue number from the file’s tags`, (await labCat()).join('|'));
      await press(page.locator('.up-step').first()); await press(pane('.up-opt').filter({ hasText: 'A mix or live set' }));
      if ((await page.evaluate(() => UP.step)) !== 3) await press(page.getByRole('button', { name: 'Next: Details' }));
      await page.waitForSelector(`${D} label.f:has-text("Recorded at")`);
      await page.waitForFunction(() => UP.finished, null, { timeout: 120000 }); await page.evaluate(() => UP.saves);
      const turned = await site.api('GET', '/api/p/' + await page.evaluate(() => UP.pl.slug));
      check((await labCat()).join('|') === '|' && turned.kind === 'mix' && !turned.label && !turned.catno, `${at}: turned into a mix, what the tags put there goes again, on the site too`, JSON.stringify([await labCat(), turned.kind, turned.label, turned.catno]));
      /* and back: a mix that becomes a release gets what its tags say, where the fields are still empty */
      const toRelease = async () => { await press(page.locator('.up-step').first()); await press(pane('.up-opt').filter({ hasText: 'A release' }));
        if ((await page.evaluate(() => UP.step)) !== 3) await press(page.getByRole('button', { name: 'Next: Details' }));
        await page.waitForFunction(() => UP.finished, null, { timeout: 120000 }); await page.evaluate(() => UP.saves);
        return site.api('GET', '/api/p/' + await page.evaluate(() => UP.pl.slug)); };
      const back = await toRelease();
      check((await labCat()).join('|') === 'Tagged Records|TAG001' && back.kind === 'release' && back.label === 'Tagged Records' && back.catno === 'TAG001', `${at}: turned back into a release, the tags’ label and catalogue number return, on the site too`, JSON.stringify([await labCat(), back.kind, back.label, back.catno]));
      await page.evaluate(() => UP && upClose());
      await startUp('A mix or live set', tagged('c'));
      { const i = field(D, 'Label').locator('input'); await i.fill('Typed Series'); await i.blur(); }
      const first = await toRelease();
      check((await labCat()).join('|') === 'Typed Series|TAG001' && first.kind === 'release' && first.label === 'Typed Series' && first.catno === 'TAG001', `${at}: started as a mix, then a release: the empty catalogue number comes from the tags, the typed label stays`, JSON.stringify([await labCat(), first.kind, first.label, first.catno]));
      await page.evaluate(() => UP && upClose());

      /* Add music: a mix with its place */
      await startUp('A mix or live set', tagged('b'));
      check((await labCat()).join('|') === '|', `${at}: a mix starts with an empty label and catalogue number, whatever its tags say`, (await labCat()).join('|'));
      const words = await page.locator(D).textContent();
      check(/Party or night/.test(words) && /Recorded at/.test(words) && /City/.test(words) && /Country/.test(words) && await field(D, 'Label').count() === 1 && !/Recorded at, or label/.test(words), `${at}: Add music asks a mix for its party, place, city, country, and a plain Label`);
      for (const [name, v] of [['Party or night', 'Spore Social'], ['Recorded at', 'Hyphae Hall'], ['City', 'Lichenburg'], ['Label', 'Bench Records']]) { const i = field(D, name).locator('input'); await i.fill(v); await i.blur(); }
      await pickCountry(D, 'Germany');
      check(await field(D, 'Country').locator('.dd').innerText() === 'Germany', `${at}: the country is picked from the list by its name`);
      const lay = await page.evaluate(() => {
        const rows = [...document.querySelectorAll('.up-pane:not([hidden]) :is(.two, .three)')].map(r => [...r.children].map(c => { const i = c.querySelector('input, .dd'); const b = i?.getBoundingClientRect(); return b && [Math.round(b.left), Math.round(b.top), Math.round(b.height)]; }).filter(Boolean));
        const body = document.querySelector('.up-body');
        return { rows, over: body.scrollHeight - body.clientHeight };
      });
      /* one grid of nine: rows of three on a laptop, of two on a phone with the last across the width; every row level, every column at one x */
      const cells = lay.rows.flat(), per = sz === 'laptop' ? 3 : 2, rowsOf = []; cells.forEach((c, i) => (rowsOf[Math.floor(i / per)] ||= []).push(c));
      check(lay.rows.length === 1 && cells.length === 9 && rowsOf.every(r => r.every(c => c[1] === r[0][1] && c[2] === r[0][2])) && rowsOf.every(r => r.every((c, i) => c[0] === rowsOf[0][i][0])) && new Set(rowsOf.map(r => r[0][1])).size === rowsOf.length,
        `${at}: the Details step’s fields line up in rows and columns`, JSON.stringify(lay.rows));
      console.log(`    the Details step scrolls by ${lay.over} px here`);
      await shot('add-details');
      await page.waitForFunction(() => UP.finished, null, { timeout: 120000 }); await page.evaluate(() => UP.saves);
      const slug = await page.evaluate(() => UP.pl.slug);
      const made = await site.api('GET', '/api/p/' + slug);
      check(made.kind === 'mix' && made.event === 'Spore Social' && made.venue === 'Hyphae Hall' && made.venue_city === 'Lichenburg' && made.venue_country === 'DE' && made.label === 'Bench Records',
        `${at}: the mix from Add music is saved with its place and its label`, JSON.stringify(PLACE.concat('label').map(f => made[f])));
      await page.evaluate(() => UP && upClose());

      /* its editor */
      await page.evaluate(async s => { await loadSite(); S.edit = true; go('/p/' + s); }, slug);
      const E = '.ed-facts';
      await page.waitForSelector(E);
      const vals = await Promise.all(['Party or night', 'Recorded at', 'City', 'Label'].map(f => field(E, f).locator('input').inputValue()));
      check(vals.join('|') === 'Spore Social|Hyphae Hall|Lichenburg|Bench Records' && await field(E, 'Country').locator('.dd').innerText() === 'Germany', `${at}: the editor shows the place and the label`, vals.join('|'));
      const cols = await page.evaluate(() => [...document.querySelectorAll('.ed-facts .two')].map(r => [...r.children].map(c => { const b = (c.querySelector('input, .dd') || c).getBoundingClientRect(); return [Math.round(b.left), Math.round(b.top), Math.round(b.width)]; })));
      check(cols.every(r => r[0][1] === r[1][1] && r[0][0] === cols[0][0][0] && r[1][0] === cols[0][1][0] && r[0][2] === cols[0][0][2]), `${at}: the editor’s pairs of fields line up`, JSON.stringify(cols));
      const city = field(E, 'City').locator('input'); await city.fill('Moosdorf'); await city.blur(); await page.waitForTimeout(600);
      await pickCountry(E, 'Austria'); await page.waitForTimeout(600);
      const ed = await site.api('GET', '/api/p/' + slug);
      check(ed.venue_city === 'Moosdorf' && ed.venue_country === 'AT', `${at}: a change in the editor is saved`, `${ed.venue_city} ${ed.venue_country}`);
      check(!await page.locator('.f-ask').count(), `${at}: a new mix asks nothing`);
      await shot('editor');

      /* the question of an old mix, each answer */
      for (const [answer, field_, keepsLabel] of [['It’s the venue', 'venue', false], ['It’s the party', 'event', false], ['It’s a label', null, true]]) {
        const old = oldRow('Old Set ' + k, 'mix', 'Fruiting Body Club', { place_ask: 1 });
        await page.evaluate(async s => { await loadSite(); S.edit = true; go('/p/' + s); }, old.slug);
        await page.waitForSelector('.f-ask');
        const ask = await page.locator('.f-ask').innerText();
        check(ask.includes('“Fruiting Body Club”') && /venue/.test(ask) && /party/.test(ask) && /record label/.test(ask), `${at}: an old mix asks once what “Fruiting Body Club” is`, ask);
        if (answer === 'It’s the venue') {
          const f = await page.evaluate(() => { const a = document.querySelector('.f-ask').getBoundingClientRect(); return a.left >= 0 && a.right <= innerWidth + 1; });
          check(f, `${at}: the question fits the screen`);
          await page.locator('.f-ask').scrollIntoViewIfNeeded(); await shot('old-mix-question');
        }
        check(site.sql(`SELECT label FROM playlists WHERE id=${q(old.id)}`)[0].label === 'Fruiting Body Club', `${at}: showing the question moves nothing`);
        await press(page.locator('.f-ask button', { hasText: answer }));
        await page.waitForFunction(() => !document.querySelector('.f-ask'), null, { timeout: 8000 }).catch(() => {});
        const row = site.sql(`SELECT label, event, venue, place_ask FROM playlists WHERE id=${q(old.id)}`)[0];
        const ok = keepsLabel ? row.label === 'Fruiting Body Club' && !row.event && !row.venue : row[field_] === 'Fruiting Body Club' && row.label === '';
        check(ok && row.place_ask === 0, `${at}: “${answer}” ${keepsLabel ? 'leaves the text as the label' : `moves it to ${field_}`}, and the question is answered`, JSON.stringify(row));
        await page.waitForSelector('.ed-facts');
        const shown = keepsLabel ? await field(E, 'Label').locator('input').inputValue() : await field(E, field_ === 'venue' ? 'Recorded at' : 'Party or night').locator('input').inputValue();
        check(shown === 'Fruiting Body Club' && !await page.locator('.f-ask').count(), `${at}: the editor shows it in its place and asks no more`);
      }
      /* "Club, City" in one text: the venue answer says so and puts each in its own field; the party answer takes it whole */
      for (const [answer, want] of [['It’s the venue and city', { venue: 'Fruiting Body Club', venue_city: 'Lichenburg', event: null }], ['It’s the party', { event: 'Fruiting Body Club, Lichenburg', venue: null, venue_city: null }]]) {
        const old = oldRow('Old Pair ' + k + answer.length, 'mix', 'Fruiting Body Club, Lichenburg', { place_ask: 1 });
        await page.evaluate(async s => { await loadSite(); S.edit = true; go('/p/' + s); }, old.slug);
        await page.waitForSelector('.f-ask');
        const words = await page.locator('.f-ask button').allInnerTexts();
        check(words.join('|') === 'It’s the venue and city|It’s the party|It’s a label', `${at}: “Club, City” in the label: the venue answer names the city too`, words.join('|'));
        if (/city/.test(answer)) { await page.locator('.f-ask').scrollIntoViewIfNeeded(); await shot('old-mix-club-city'); }
        await press(page.locator('.f-ask button', { hasText: answer }));
        await page.waitForFunction(() => !document.querySelector('.f-ask'), null, { timeout: 8000 }).catch(() => {});
        const row = site.sql(`SELECT label, event, venue, venue_city, place_ask FROM playlists WHERE id=${q(old.id)}`)[0];
        check(row.label === '' && row.place_ask === 0 && Object.entries(want).every(([f, v]) => (row[f] || null) === v), `${at}: “${answer}” on “Club, City”: ${JSON.stringify(want)}`, JSON.stringify(row));
      }
      { const vc = await page.evaluate(() => [' Moss Room , Lichenburg ', 'Club, Hall 2, Lichenburg', 'Series, 2015', 'No comma', ', City', 'Club,'].map(x => JSON.stringify(S.places.venueCity(x))).join(' '));
        check(vc === '{"venue":"Moss Room","venue_city":"Lichenburg"} {"venue":"Club, Hall 2","venue_city":"Lichenburg"} null null null null', `${at}: the split is at the last comma, and not made when a part is empty or the last holds a digit`, vc); }

      /* the home page, signed out */
      const vctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 2, hasTouch: sz === 'phone' });
      await vctx.addInitScript(t => { try { localStorage.setItem('site.theme', JSON.stringify(t)); } catch {} }, theme);
      const vp_ = await vctx.newPage(); await vp_.goto(site.front + '/'); await vp_.waitForSelector('.row, .card');
      const home = await vp_.evaluate(() => document.body.innerText);
      check(home.includes('Spore Social · Hyphae Hall, Lichenburg, United Kingdom · Bench Records'), `${at}: the home page shows a mix’s place as a place, then its label`);
      await vp_.goto(site.front + '/p/' + mix.slug); await vp_.waitForSelector('.pl .meta');
      const meta = await vp_.locator('.pl .meta').first().innerText();
      check(/^Mix · Spore Social · Hyphae Hall, Lichenburg, United Kingdom · Bench Records/.test(meta), `${at}: the mix’s page says where it was recorded`, meta);
      if (shots) { await vp_.waitForTimeout(350); await vp_.screenshot({ path: join(shots, `${tag}-mix-page.png`) }); }
      await vctx.close();
      const hits = await stray();
      check(!hits.length && !errs.length, `${at}: no stray words, no errors`, hits.concat(errs).join(' | '));
      await ctx.close();
    }
    await browser.close();
  }
} finally { await site.stop(); rmSync(dir, { recursive: true, force: true }); }
console.log(`\n${n - bad} of ${n} checks passed`);
process.exit(bad ? 1 : 0);
