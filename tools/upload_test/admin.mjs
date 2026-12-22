/* The admin pages after the polish round, on an empty local site, in WebKit and Chromium (and Firefox if named).
     PLAYWRIGHT=<folder of playwright-core> node tools/upload_test/admin.mjs [engine]
   Checks: Add music from the editor of an existing release (its tracks stay first, its settings and cover stay, closing
   never deletes it, dropping files there works), Merch (picture with preview, add, edit, home page), Live (the site's own
   date field, edit), the set-up lists in Payments, Email & alerts and Newsletter (drawn icons, no typed ✓ ✗ +), the empty
   Sales chart and QR chart, the Team roles, and every admin page at 390 px and on a laptop, light and dark: no stray
   false/null/undefined/NaN, nothing wider than the screen. The sidebar: every page is in it with a drawing, the search,
   the list on a phone, the addresses of the old tabs, a page that goes away with its feature, and every section the
   tabs had is still on some page. SHOTS=<folder> keeps screenshots. Downloads nothing. */
import { mkdtempSync, mkdirSync, rmSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { startSite, press } from './site.mjs';
import { tone } from './files.mjs';

const pw = createRequire(import.meta.url)(process.env.PLAYWRIGHT ? resolve(process.env.PLAYWRIGHT) : 'playwright-core');
const only = process.argv[2], engines = only ? [only] : ['webkit', 'chromium'];
const dir = mkdtempSync(join(tmpdir(), 'mycel-admin-')), shots = process.env.SHOTS && resolve(process.env.SHOTS);
if (shots) mkdirSync(shots, { recursive: true });
let bad = 0, count = 0;
const check = (ok, name, note = '') => { count++; if (!ok) bad++; console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${note ? `  (${note})` : ''}`); return !!ok; };
let site;
/* only ever the test's own folder: --local and --persist-to */
const sql = q => { const r = spawnSync('npx', ['wrangler', 'd1', 'execute', 'DB', '--local', '--persist-to', site.state, '-c', 'wrangler.example.jsonc', '--command', q], { cwd: new URL('../..', import.meta.url).pathname, encoding: 'utf8' }); if (r.status) throw new Error(r.stdout + r.stderr); };
const ff = (...args) => { const r = spawnSync('ffmpeg', ['-v', 'error', '-nostdin', '-y', ...args]); if (r.status) throw new Error(String(r.stderr)); };

let n = 0;
const fresh = (name, sec = 4) => tone(join(dir, `${++n} ${name}.wav`), sec + n / 100, 44100, 'pcm_s16le');   // a new file each time: the site knows a file it has seen
const pic = join(dir, 'shirt.png'); ff('-f', 'lavfi', '-i', 'color=c=0xc0502a:s=300x200', '-frames:v', '1', pic);
const TABS = ['overview', 'releases', 'mixes', 'live', 'merch', 'deleted', 'profile', 'look', 'sections', 'legal', 'newsletter', 'superfans', 'promo', 'team', 'shop', 'pass', 'donations', 'sales',
  'feedback', 'downloads', 'visitors', 'qr', 'features', 'address', 'email', 'bot', 'storage', 'updates', 'password'];
/* the tabs there were before, and the page each address leads to now */
const OLD = { library: 'releases', media: 'mixes', pool: 'promo', list: 'newsletter', team: 'team', feedback: 'feedback', live: 'live', merch: 'merch', shop: 'shop', removed: 'deleted', settings: 'profile' };
/* every section the tabs had (the map in the design note), by the title it has now, and the page it must be on */
const SECTIONS = { releases: ['Playlists & releases', 'Covers', 'All tracks'], mixes: ['Add a mix, video or article', 'Mixes & Live', 'Press'], promo: ['Add to promo pool', 'Contacts'],
  newsletter: ['Subscribers'], team: ['Team', 'Roles'], feedback: ['Feedback'], downloads: ['Recent downloads'], live: ['Add a date', 'Dates'], merch: ['Add an item', 'Items'],
  shop: ['What one track costs', 'Your releases'], pass: ['Superfan pass', 'Superfan playlists'], superfans: ['Superfans'], sales: ['What came in'], deleted: ['Deleted tracks'],
  profile: ['Who you are', 'Where to find you', 'Also you'], sections: ['The page “Why this page exists”'], features: ['Features'], donations: ['Ask for a tip', 'Download for a donation'], legal: ['Legal (Impressum)'],
  visitors: ['Visitor statistics'], qr: ['QR stickers'], email: ['Email & alerts'], bot: ['Bot protection'], storage: ['Storage'], address: ['Your site’s domain'], password: ['Admin password', 'Sync key', 'Log out'] };
/* every field Settings → Site had, and the page it is on now */
const FIELDS = { profile: ['artist', 'tagline', 'intro', 'bio', 'contact', 'contact_name', 'aliases', 'genres', 'socials'], sections: ['why'], bot: ['turnstile_site_key'],
  donations: ['donation_url', 'donation_note', 'tip_after', 'tip_title', 'tip_text', 'tip_amounts'], legal: ['legal_name', 'legal_address', 'legal_email'], visitors: ['analytics_token'], shop: ['shop_track_price', 'shop_lossless'],
  address: ['site_url'], pass: ['fan_price', 'fan_text'], features: ['mod_superfan', 'mod_team', 'mod_promo', 'mod_chat', 'mod_qr'] };
const sizes = { phone: { width: 390, height: 844 }, laptop: { width: 1280, height: 800 } };

site = await startSite(dir);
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
    console.log(`\n${engine}: every admin page, empty site`);
    for (const sz of ['phone', 'laptop']) for (const theme of ['light', 'dark']) {
      const { ctx, page, errs } = await open(sz, theme);
      const found = [], lost = [];
      for (const t of TABS) { await page.goto(site.front + '/admin/' + t); await page.waitForTimeout(700); const r = await scan(page); if (r.hits.length || r.wide) found.push(`${t}: ${[...r.hits, r.wide && 'too wide'].filter(Boolean).join(' | ')}`); if (theme === 'light' || ['overview', 'shop', 'profile'].includes(t)) await shot(page, `${sz}-${theme}-${t}`);
        if (sz === 'laptop' && theme === 'light') {   // once per engine: nothing the tabs had is lost
          const has = await page.evaluate(() => ({ at: location.pathname, secs: [...document.querySelectorAll('.adm-pg .sec-top h2, .adm-pg .sec-add h3')].map(x => x.textContent), sets: [...document.querySelectorAll('.adm-pg [data-set]')].map(x => x.dataset.set),
            head: document.querySelector('.adm-head h1, .le-head h1')?.textContent, art: !!document.querySelector(':is(.adm-head, .le-head) > .adm-ic svg'), on: document.querySelector('.adm-item.on')?.getAttribute('href'),
            /* the Look page has a frame of its own (lookPage): its line says when visitors see a change */
            seen: document.querySelector('.adm-seen')?.textContent || (/Visitors see a change once you make it live/.test(document.querySelector('.le-head p')?.textContent) ? 'Seen by: everyone, once made live' : '') }));
          const miss = [...(SECTIONS[t] || []).filter(x => !has.secs.includes(x)), ...(FIELDS[t] || []).filter(x => !has.sets.includes(x))];
          if (miss.length || has.at !== '/admin/' + t || has.on !== '/admin/' + t || (t !== 'overview' && !(has.head && has.art && /^Seen by: /.test(has.seen)))) lost.push(`${t}: ${miss.join(', ') || JSON.stringify(has)}`);
        } }
      check(!found.length, `${sz} ${theme}: no stray text, no typed ✓ ✗ +, nothing wider than the screen`, found.join('; '));
      if (sz === 'laptop' && theme === 'light') check(!lost.length, 'every section and field the old tabs had is on its new page, each page with its name, drawing and who sees it', lost.join('; '));
      check(!errs.filter(e => !/Failed to load resource|404|net::ERR/.test(e)).length, `${sz} ${theme}: no errors in the page`, errs.slice(0, 2).join(' | '));
      {   // Roles: one block per role with the same two boxes, lined up down the page; stacked on a phone
        await page.goto(site.front + '/admin/team'); await page.waitForSelector('.role-blk'); await page.waitForTimeout(400);
        const rl = await page.evaluate(() => { const r = e => e.getBoundingClientRect(), blocks = [...document.querySelectorAll('.role-blk')], boxes = blocks.map(b => [...b.querySelectorAll('.role-box')]);
          const uniq = xs => [...new Set(xs.map(Math.round))], line = parseFloat(getComputedStyle(document.querySelector('.role-may label')).lineHeight);
          const col = e => getComputedStyle(e).color;
          return { n: blocks.length, two: boxes.every(b => b.length === 2), lefts: [uniq(boxes.map(b => r(b[0]).left)), uniq(boxes.map(b => r(b[1]).left))], side: boxes.every(b => Math.abs(r(b[0]).top - r(b[1]).top) < 1), stacked: boxes.every(b => r(b[1]).top >= r(b[0]).bottom),
            wrapped: [...document.querySelectorAll('.role-may label')].filter(l => r(l).height > line * 1.6 + 6).length, tickCols: uniq([...blocks[0].querySelectorAll('.role-may input')].map(i => r(i).left)).length,
            wide: blocks.some(b => r(b).right > innerWidth + 1) || document.documentElement.scrollWidth > innerWidth + 1,
            order: blocks.every(b => { const v = [...b.querySelectorAll('input[type=radio]')].map(i => i.value); return v.join() === 'pick,all'; }), pick: blocks.every(b => b.querySelector('input[value=pick]').checked),
            warn: col(blocks[0].querySelector('.role-opt.warn b')) !== col(blocks[0].querySelector('.role-opt:not(.warn) > span')), names: blocks.map(b => b.dataset.role).join(),
            dots: uniq(blocks.map(b => 0)).length && new Set(blocks.map(b => getComputedStyle(b.querySelector('.role-dot')).backgroundColor)).size, rights: blocks[0].querySelectorAll('.role-may input').length }; });
        check(rl.n === 3 && rl.names === 'collaborator,label,press' && rl.two && rl.rights === 8 && rl.dots === 3 && !rl.wide && !rl.wrapped, `${sz} ${theme}: three roles, each a block with “May do” (eight named ticks, none wrapping) and “On which releases”, each role its own colour, nothing off screen`, JSON.stringify(rl));
        check(rl.order && rl.pick && rl.warn, `${sz} ${theme}: every role starts with “Only what I pick”; “Everything unreleased” comes second, in the warning colour`, JSON.stringify(rl));
        if (sz === 'laptop') check(rl.side && rl.lefts[0].length === 1 && rl.lefts[1].length === 1 && rl.tickCols === 2, `${sz} ${theme}: the two boxes stand side by side and line up down the page, ticks in two columns`, JSON.stringify(rl));
        else check(rl.stacked && rl.tickCols === 1, `${sz} ${theme}: the boxes stack and the ticks are one column`, JSON.stringify(rl));
        if (sz === 'laptop' && theme === 'light') {   // what the controls do, asked back from the site
          const role = async n => (await site.api('GET', '/api/admin/team')).role_rights.find(r => r.name === n);
          const blk = page.locator('.role-blk[data-role="label"]');
          await press(blk.locator('input[data-r="download"]')); await page.waitForTimeout(600);
          const off = (await role('label')).rights.download; await press(page.locator('.role-blk[data-role="label"] input[data-r="download"]')); await page.waitForTimeout(600);
          check(!off && (await role('label')).rights.download, 'a tick under “May do” is saved at once, and back', String(off));
          const before = (await role('label')).color; await blk.locator('.sw:not(.on)').last().click(); await page.waitForTimeout(700);
          const after = (await role('label')).color;
          check(after !== before && await page.locator('.role-blk[data-role="label"] .sw.on').count() === 1, 'a dot changes the role’s colour', `${before} → ${after}`);
          await press(page.locator('.role-blk[data-role="label"] input[value=all]')); await page.waitForSelector('#modal:not([hidden]) button');
          const asked = await page.locator('#modal').innerText();
          await press(page.locator('#modal button', { hasText: 'Cancel' })); await page.waitForTimeout(700);
          const kept = !(await role('label')).all && await page.locator('.role-blk[data-role="label"] input[value=pick]').isChecked();
          await press(page.locator('.role-blk[data-role="label"] input[value=all]')); await press(page.locator('#modal button', { hasText: 'Give everything' })); await page.waitForTimeout(800);
          const given = (await role('label')).all, says = await page.locator('.role-blk[data-role="label"] .role-opt.warn small').innerText();
          await press(page.locator('.role-blk[data-role="label"] input[value=pick]')); await page.waitForTimeout(800);
          check(/everything unreleased/i.test(asked) && kept && given && /every release that is not public/.test(says) && !(await role('label')).all,
            '“Everything unreleased” asks first: Cancel leaves “Only what I pick”, a yes switches it and says so, and it can be switched back', JSON.stringify({ asked: asked.slice(0, 120), kept, given, says }));
          await press(page.locator('.role-blk[data-role="press"] input[data-pub]')); await page.waitForTimeout(700);
          const pub = (await role('press')).pub; await press(page.locator('.role-blk[data-role="press"] input[data-pub]')); await page.waitForTimeout(700);
          check(pub && !(await role('press')).pub, '“Public releases too” is saved, and back', String(pub));
          // the release's side of the same store: one group per role, its people under it
          const who = await site.api('POST', '/api/admin/team', { name: 'Lena Example', email: 'lena@example.test', role: 'press' });
          const rel = await site.api('POST', '/api/admin/playlist', { title: 'Team check', kind: 'release' });
          const team = async () => { const t = await site.api('GET', '/api/admin/team'); return { own: t.users.find(u => u.id === who.id).access.includes(rel.id), role: t.role_rights.find(r => r.name === 'press').releases.includes(rel.id) }; };
          await page.goto(site.front + '/p/' + rel.slug); await page.locator('button.btn', { hasText: /^Edit$/ }).first().click().catch(() => {});
          await page.waitForSelector('.panel.who .who-g'); await page.waitForTimeout(300);
          const groups = await page.locator('.panel.who .who-g').evaluateAll(gs => gs.map(g => g.querySelector('b').innerText.trim() + ':' + [...g.querySelectorAll('.who-r.sub')].map(l => l.innerText.trim()).join('+')).join());
          const person = page.locator('.panel.who .who-r.sub', { hasText: 'Lena Example' }).locator('input'), wholeRole = page.locator('.panel.who .who-r:not(.sub)', { hasText: 'press' }).locator('input');
          await person.click(); await page.waitForTimeout(700); const one = await team();
          await wholeRole.click(); await page.waitForTimeout(700); const both = await team(), fixed = await person.isDisabled() && await person.isChecked();
          await wholeRole.click(); await page.waitForTimeout(700); await person.click(); await page.waitForTimeout(700); const none = await team();
          check(groups === 'collaborator:,label:,press:Lena Example' && !/\[object/.test(await page.locator('.panel.who').innerText()), 'a release asks “Who on your team can hear this?”: one group per role, its people under it', groups);
          check(one.own && !one.role && both.role && fixed && !none.own && !none.role, 'there a tick on one person gives only them the release, a tick on the role gives everyone in it (their own box is then ticked and fixed), and both can be taken back', JSON.stringify({ one, both, fixed, none }));
          // a role can be renamed: its people, rights, picks and colour come along
          await site.api('POST', '/api/admin/access', { playlist: rel.id, role: 'press', on: true });
          const was = await role('press');
          await page.goto(site.front + '/admin/team'); await page.waitForSelector('.role-blk[data-role="press"]');
          await page.locator('.role-blk[data-role="press"] button', { hasText: 'Rename' }).click(); await page.waitForSelector('#modal:not([hidden]) input[type=text]'); await page.waitForTimeout(150);
          const prefilled = await page.locator('#modal input[type=text]').inputValue(), focused = await page.evaluate(() => document.activeElement === document.querySelector('#modal input[type=text]'));
          await page.keyboard.type('Media Folk'); await page.keyboard.press('Enter'); await page.waitForSelector('.role-blk[data-role="media folk"]'); await page.waitForTimeout(300);
          const now = await role('media folk'), tt = await site.api('GET', '/api/admin/team'), moved = tt.users.find(u => u.id === who.id).role;
          check(prefilled === 'press' && focused && now && !(await role('press')) && moved === 'media folk' && now.color === was.color && now.releases.includes(rel.id) && JSON.stringify(now.rights) === JSON.stringify(was.rights) && /Lena/.test(await page.locator('.role-blk[data-role="media folk"] .role-who').innerText()),
            '“Rename” on a role opens with the old name selected; typing a new one and Enter renames it, and its people, rights, picked releases and colour come along', JSON.stringify({ prefilled, focused, now, moved }));
          const taken = await site.api('POST', '/api/admin/role', { name: 'media folk', to: 'label' }).then(r => r.error || 'ok'), fan = await site.api('POST', '/api/admin/role', { name: 'media folk', to: 'superfan' }).then(r => r.error || 'ok');
          check(taken !== 'ok' && fan !== 'ok' && (await role('label')) && (await role('media folk')), 'a role cannot take the name of another role, or the superfan pass’s', JSON.stringify({ taken, fan }));
          await site.api('POST', '/api/admin/role', { name: 'media folk', to: 'press' }); await site.api('POST', '/api/admin/access', { playlist: rel.id, role: 'press', on: false });
          await site.api('DELETE', '/api/admin/playlist/' + rel.id).catch(() => {}); await site.api('DELETE', '/api/admin/team/' + who.id);
        }
      }
      await ctx.close();
    }


    /* ---------- the sidebar: every page, the search, the old addresses, a page that goes with its feature */
    {
      console.log(`\n${engine}: the sidebar`);
      const { ctx, page, errs } = await open('laptop', 'light', '/admin');
      const nav = await page.evaluate(() => ({ at: location.pathname, shown: getComputedStyle(document.querySelector('.adm-nav')).display !== 'none', pg: getComputedStyle(document.querySelector('.adm-pg')).display !== 'none',
        items: [...document.querySelectorAll('.adm-item')].map(a => ({ href: a.getAttribute('href'), svg: !!a.querySelector('.adm-ic svg > *'), t: a.querySelector('span:not(.adm-ic)').textContent })),
        groups: [...document.querySelectorAll('.adm-grp > .t-cap')].map(x => x.textContent), on: document.querySelector('.adm-item.on')?.getAttribute('href'), ov: !!document.querySelector('.adm-pg .ov'),
        beside: document.querySelector('.adm-nav').getBoundingClientRect().right <= document.querySelector('.adm-pg').getBoundingClientRect().left, tabs: !!document.querySelector('.tabs') }));
      check(nav.at === '/admin' && nav.shown && nav.pg && nav.beside && nav.ov && nav.on === '/admin/overview' && !nav.tabs, 'a laptop: /admin opens the Overview, beside the sidebar; the tab bar is gone', JSON.stringify({ ...nav, items: 0 }));
      check(nav.items.map(i => i.href).join() === TABS.map(t => '/admin/' + t).join() && nav.items.every(i => i.svg && i.t), `all ${TABS.length} pages are in the sidebar, each with a drawing`, nav.items.filter(i => !i.svg).map(i => i.href).join());
      check(nav.groups.join('|') === 'Music|Your page|People|Money|Activity|Set-up', 'the six groups, in order', nav.groups.join('|'));
      const ov = await page.evaluate(() => ({ cards: [...document.querySelectorAll('.ov-card')].map(c => [c.getAttribute('href'), c.querySelector('b').textContent, !!c.querySelector('.adm-ic svg'), c.querySelectorAll('.ov-fact').length]),
        factY: [...document.querySelectorAll('.ov-card')].map(c => Math.round(c.querySelector('.ov-fact').getBoundingClientRect().top)), todo: [...document.querySelectorAll('.ov-todo li')].map(l => [l.classList.contains('done'), l.querySelector('b').textContent, !!l.querySelector('.adm-ic svg')]),
        pills: [...document.querySelectorAll('.ov-pill')].map(x => x.textContent), quests: [...document.querySelectorAll('.ov-quest')].map(q => [q.querySelector('b').textContent, !!q.querySelector('svg')]) }));
      check(ov.cards.length === 6 && ov.cards.every(c => c[2] && c[3] === 2) && ov.cards.map(c => c[1]).join('|') === 'Music|Your page|People|Money|Activity|Set-up', 'Overview: a card for each group, with a drawing and two facts', JSON.stringify(ov.cards));
      check(new Set(ov.factY.slice(0, 3)).size === 1 && new Set(ov.factY.slice(3)).size === 1, 'Overview: the facts line up across the cards of a row', ov.factY.join());
      { // this month's real sales on the Money card: from the site's own orders (a sandbox order and one's own test purchase do not count)
        const money = () => page.evaluate(() => [...document.querySelectorAll('.ov-card[href="/admin/shop"] .ov-fact')].map(f => f.textContent).join(' | '));
        const m0 = await money(), t = Math.floor(Date.now() / 1000);
        sql(`INSERT INTO orders(token,status,env,kind,title,tier,cents,currency,dl,created,paid,own) VALUES ('t-real','paid','live','track','A','mp3',1250,'EUR','{}',${t},${t},0),('t-real2','paid','live','release','B','mp3',900,'EUR','{}',${t},${t},NULL),('t-own','paid','live','track','C','mp3',5000,'EUR','{}',${t},${t},1),('t-box','paid','sandbox','track','D','mp3',7000,'EUR','{}',${t},${t},0),('t-new','new','live','track','E','mp3',300,'EUR','{}',${t},NULL,0),('t-old','paid','live','track','F','mp3',400,'EUR','{}',${t - 40 * 86400},${t - 40 * 86400},0)`);
        await page.reload(); await page.waitForTimeout(900); const m1 = await money();
        check(/Sales this month0,00 €/.test(m0) && /Sales this month21,50 € · 2$/.test(m1), 'Overview: the Money card shows this month’s real sales, without sandbox orders, test purchases, open checkouts or older months', m0 + ' → ' + m1);
        sql("DELETE FROM orders WHERE token LIKE 't-%'");
      }
      { // the engines share one test site: once an earlier engine has uploaded, "Add your first music" is done
        const music = (await site.api('GET', '/api/admin/backup')).tables.tracks.length > 0;
        check(ov.todo.length === 5 && ov.todo.every((t, i) => t[2] && t[0] === (i === 0 && music)) && /Email isn’t set up/.test(ov.pills.join()) && (music ? /in your library/ : /No music yet/).test(ov.pills.join()),
          `Overview: five things to do on a new site${music ? ' (music already there: the first is done)' : ''}, and it says email isn’t set up`, JSON.stringify(ov.todo) + ov.pills.join(' | ')); }
      check(ov.quests.length === 3 && ov.quests.every(q => q[1]), 'Overview: three side quests, each with a drawing');
      await page.locator('.ov-quest', { hasText: 'Add music' }).click(); await page.waitForSelector('.up-pop');
      check(true, 'Overview: Add music opens the upload popup');
      await closeUp(page);
      await page.locator('.ov-card', { hasText: 'Money' }).click(); await page.waitForTimeout(700);
      check(new URL(page.url()).pathname === '/admin/shop', 'Overview: a card opens its group’s first page');
      // the search
      await page.locator('.adm-find input').fill('paypal'); await page.waitForTimeout(200);
      let hits = await page.evaluate(() => ({ items: [...document.querySelectorAll('.adm-item')].filter(a => a.offsetParent).map(a => a.getAttribute('href')), groups: [...document.querySelectorAll('.adm-grp > .t-cap')].filter(a => a.offsetParent).map(a => a.textContent) }));
      check(hits.items.includes('/admin/shop') && hits.items.length < 5 && !hits.groups.includes('Music'), 'search “paypal” leaves Sell your music and hides the groups with no hit', JSON.stringify(hits));
      await page.locator('.adm-find input').fill('impressum'); await page.waitForTimeout(200); await page.locator('.adm-find input').press('Enter'); await page.waitForTimeout(700);
      check(new URL(page.url()).pathname === '/admin/legal' && await page.locator('.adm-item').count() === TABS.length && await page.locator('.adm-find input').inputValue() === '', 'search “impressum”, Enter: the Legal page opens and the list is whole again');
      await page.locator('.adm-find input').fill('zzzz'); await page.waitForTimeout(200);
      check(await page.locator('.adm-none').isVisible() && /No page matches/.test(await page.locator('.adm-none').innerText()), 'a word that finds nothing says so');
      await page.locator('.adm-find input').fill('');
      // a click in the sidebar, then Back
      await page.locator('.adm-item', { hasText: 'Storage' }).click(); await page.waitForTimeout(700);
      check(new URL(page.url()).pathname === '/admin/storage' && await page.locator('.adm-head h1').innerText() === 'Storage' && /Storage – /.test(await page.title()), 'a click opens the page; the window’s title names it', await page.title());
      await page.goBack(); await page.waitForTimeout(700);
      check(new URL(page.url()).pathname === '/admin/legal', 'Back goes to the page before');
      // the addresses of the old tabs
      const went = [];
      for (const [old, now] of Object.entries(OLD)) { await page.goto(site.front + '/admin/' + old); await page.waitForTimeout(600);
        const at = await page.evaluate(() => [location.pathname, document.querySelector('.adm-item.on')?.getAttribute('href'), !!document.querySelector('.adm-pg .sec, .adm-pg .ov')]);
        if (at[0] !== '/admin/' + now || at[1] !== '/admin/' + now || !at[2]) went.push(`${old} → ${at.join(' ')}`); }
      check(!went.length, 'the addresses of all 11 old tabs lead to their new pages', went.join('; '));
      await page.goto(site.front + '/admin/nothing-here'); await page.waitForTimeout(600);
      check(new URL(page.url()).pathname === '/admin/overview' && await page.locator('.ov').count() === 1, 'an address that is no page shows the Overview');
      // cross-links between the halves of Shop and of the superfan pass
      const see = [];
      for (const [from, to] of [['pass', 'superfans'], ['superfans', 'pass'], ['releases', 'pass']]) { await page.goto(site.front + '/admin/' + from); await page.waitForTimeout(700);
        if (!await page.locator(`.adm-pg a[href="/admin/${to}"]`).count()) see.push(`${from} → ${to}`); }
      check(!see.length, 'Superfan pass and Superfans each point to their other half, and Releases & playlists points to the superfan playlists', see.join('; '));
      // a feature switched off takes its page along
      await site.api('POST', '/api/admin/settings', { mod_promo: 'off', mod_qr: 'off' });
      await page.goto(site.front + '/admin/pool'); await page.waitForTimeout(700);
      const off = await page.evaluate(() => [location.pathname, [...document.querySelectorAll('.adm-item')].map(a => a.getAttribute('href')).filter(x => /promo|qr/.test(x)).join()]);
      check(off[0] === '/admin/overview' && off[1] === '', 'with the promo pool and QR switched off, their pages are gone and their addresses show the Overview', off.join(' '));
      await site.api('POST', '/api/admin/settings', { mod_promo: 'on', mod_qr: 'on' });
      check(!errs.filter(e => !/Failed to load resource|404|net::ERR/.test(e)).length, 'no errors in the page', errs.slice(0, 3).join(' | '));
      await ctx.close();

      // a phone: the list first, then a page with a way back
      const ph = await open('phone', 'light', '/admin');
      const list = await ph.page.evaluate(() => ({ nav: getComputedStyle(document.querySelector('.adm-nav')).display !== 'none', pg: getComputedStyle(document.querySelector('.adm-pg')).display !== 'none',
        rows: [...document.querySelectorAll('.adm-item')].map(a => a.getBoundingClientRect()).map(r => [Math.round(r.height), r.right <= innerWidth]), on: getComputedStyle(document.querySelector('.adm-item.on')).backgroundColor }));
      check(list.nav && !list.pg && list.rows.length === TABS.length && list.rows.every(r => r[0] >= 44 && r[1]), 'a phone: /admin is the list of pages, each row at least 44 px high', JSON.stringify(list.rows.slice(0, 3)));
      await shot(ph.page, 'phone-list');
      await ph.page.locator('.adm-item', { hasText: 'Legal page' }).click(); await ph.page.waitForTimeout(700);
      { /* the floating back button covers nothing while one scrolls down, and is back on the way up */
        await ph.page.goto(site.front + '/admin/shop'); await ph.page.waitForSelector('.sell-path');
        if (engine === engines[0]) check(/No music yet/.test(await ph.page.locator('.shop-list').innerText()), 'Prices without any music say so', await ph.page.locator('.shop-list').innerText());
        const to = async y => { await ph.page.evaluate(y => scrollTo({ top: y, behavior: 'instant' }), y); await ph.page.waitForTimeout(500); return ph.page.locator('.back').evaluate(b => [getComputedStyle(b).opacity, getComputedStyle(b).pointerEvents, getComputedStyle(b).position].join()); };
        const at = [await to(0), await to(130), await to(300), await to(250), await to(0)];
        check(at.join(' ') === '1,auto,static 0,none,fixed 0,none,fixed 1,auto,fixed 1,auto,static', 'on a phone the back button is away while scrolling down, back on the way up, and in the header at the top', at.join(' '));
        await ph.page.goto(site.front + '/admin/legal'); await ph.page.waitForTimeout(700); }
      const backs = () => ph.page.evaluate(() => [...document.querySelectorAll('button, a')].filter(b => b.offsetParent && /back|all settings/i.test(b.getAttribute('aria-label') || b.textContent)).length);
      const pg = await ph.page.evaluate(() => ({ at: location.pathname, nav: getComputedStyle(document.querySelector('.adm-nav')).display !== 'none', h: document.querySelector('.adm-head h1')?.textContent }));
      check(pg.at === '/admin/legal' && !pg.nav && pg.h === 'Legal page' && await backs() === 1, 'a tap opens the page alone, with one back button', JSON.stringify({ ...pg, backs: await backs() }));
      await ph.page.locator('.back').click(); await ph.page.waitForTimeout(700);
      check(new URL(ph.page.url()).pathname === '/admin' && await ph.page.locator('.adm-nav').isVisible(), 'Back goes back to the list');
      await ph.page.goto(site.front + '/admin/legal'); await ph.page.waitForSelector('.adm-head'); await ph.page.waitForTimeout(300);
      await ph.page.locator('.back').click(); await ph.page.waitForTimeout(700);
      check(new URL(ph.page.url()).pathname === '/admin' && await ph.page.locator('.adm-nav').isVisible(), 'an admin page opened directly: Back goes to the list, not the home page');
      await ph.page.locator('.adm-item', { hasText: 'Overview' }).click(); await ph.page.waitForTimeout(700);
      check(await ph.page.locator('.ov-card').count() === 6 && await ph.page.locator('.ov').isVisible(), 'a phone: the Overview is a page of the list');
      await ph.ctx.close();
    }

    /* ---------- the set-up lists and empty charts */
    {
      console.log(`\n${engine}: set-up lists and empty states`);
      const { ctx, page } = await open('laptop', 'light', '/admin/payments');
      /* Payments was a page of its own: its address opens the PayPal step of Sell your music */
      check(await page.locator('.sell-stop.sel').getAttribute('data-step') === '2' && /Connect SumUp/.test(await page.locator('.sec-top h2').first().innerText()), 'the old Payments address opens the Payments step of Sell your music, with SumUp first');
      await page.locator('[data-pay-pick=paypal]').click(); await page.waitForTimeout(300);
      /* three parts, one open at a time: every step of the first two is read by opening each */
      { const part = async k => { await page.locator('.sell-gh').nth(k).evaluate(b => b.click()); await page.waitForTimeout(200); return page.locator('.sell-grp').nth(k).evaluate(x => ({ h: x.querySelector('.sell-gh').innerText, t: x.textContent, code: [...x.querySelectorAll('code')].map(c => c.textContent),
          li: [...x.querySelectorAll('ol.steps > li')].map(l => { const b = l.querySelector(':scope > b'), sp = l.querySelector(':scope > span'); return !!(b?.innerText && sp && sp.getBoundingClientRect().top >= b.getBoundingClientRect().bottom - 1); }) })); };
        const a = await part(0), b = await part(1);
        check(a.li.length === 4 && b.li.length === 6 && [...a.li, ...b.li].every(Boolean), 'PayPal step: ten steps in two parts, each what to do in bold with the explanation on its own line below', a.li.join() + ' | ' + b.li.join());
        check(/PayPal/.test(a.h) && /Dashboard/.test(a.t) && /Switch to Live/.test(a.t) && /Cloudflare/.test(b.h) && /Compute/.test(b.t) && b.code.join() === 'PAYPAL_CLIENT_ID,PAYPAL_SECRET', 'PayPal step: the steps name PayPal’s Dashboard and Live switch, Cloudflare’s Compute menu, and both secret names', b.code.join());
        check(await page.locator('.sell-node').count() === 3 && await page.locator('.sell-keys').count() === 2 && await page.locator('.sell-keys svg').count() === 4, 'PayPal step: a drawing shows the keys going from PayPal to Cloudflare to the shop');
        const more = page.locator('details.sell-more');
        check(!await more.evaluate(d => d.open), 'PayPal step: practising with play money is folded away');
        await more.locator('summary').click(); await page.waitForTimeout(300);
        const pm = (await page.locator('details.sell-more .sec-add').evaluateAll(ss => ss.map(x => ({ n: x.querySelectorAll('ol.steps > li').length, code: [...x.querySelectorAll('code')].map(c => c.textContent), t: x.innerText }))))[0];
        check(pm && pm.n === 10 && /Switch to Sandbox/.test(pm.t) && pm.code.includes('PAYPAL_SANDBOX_CLIENT_ID') && pm.code.includes('PAYPAL_SANDBOX_SECRET') && await page.locator('details.sell-more [data-set="shop_env"]').count() === 1, 'PayPal step: opened, it has the same ten steps with Sandbox and its two names, and the choice of money'); }
      /* Open: what opening for everyone needs, with the way to each */
      await page.locator('.sell-stop[data-step="3"]').click(); await page.waitForTimeout(600);
      { const need = await page.locator('.checks li').evaluateAll(ls => ls.map(l => ({ svg: !!l.querySelector(':scope > .i svg'), t: l.innerText })));
        check(need.length === 3 && need.every(r => r.svg) && /Nobody can take payments yet/.test(need[0].t) && /legal page is empty/.test(need[1].t) && /No receipt emails yet/.test(need[2].t), 'Open: three rows say what opening for everyone needs', need.map(r => r.t.slice(0, 30)).join(' | '));
        check(await page.locator('.checks a[href="/admin/email"]').count() === 1 && await page.locator('.checks a[href="/admin/legal"]').count() === 1 && !/RESEND_API_KEY/.test(await page.locator('.checks').innerText()), 'Open: the receipt row points to Email & alerts and the legal row to the legal page');
        await page.locator('.sell-card[data-shop-set="admin"]').click(); await page.waitForSelector('#modal h2');
        check(/couldn’t buy anything yet/.test(await page.locator('#modal').innerText()), 'Open: “Only me” without PayPal is refused, with the reason');
        await page.keyboard.press('Escape'); await page.waitForTimeout(300);
        check(await page.locator('.sell-card.on').getAttribute('data-shop-set') === 'off', 'Open: and the shop stays closed'); }
      await page.goto(site.front + '/admin/sales'); await page.waitForTimeout(900);
      check(!await page.locator('.sales .chart').count() && /No sales in the last 30 days/.test(await page.locator('.sales').innerText()), 'Sales: no empty chart, a sentence instead');
      const text = async path => { await page.goto(site.front + path); await page.waitForTimeout(900); return page.locator('.adm-pg').innerText(); };
      let set = await text('/admin/email');
      check(/Email is off/.test(set) && /Phone push is off/.test(set) && /NTFY_TOPIC/.test(set) && !/README/.test(set), 'Email & alerts: say what is on or off and how, no README');
      { const st = await page.locator('.sec-add').evaluateAll(ss => ss.map(x => ({ h: x.querySelector('h3')?.innerText, li: [...x.querySelectorAll('ol.steps > li')].map(l => !!(l.querySelector(':scope > b') && l.querySelector(':scope > span'))), code: [...x.querySelectorAll('code')].map(c => c.innerText), t: x.innerText })));
        const em = st.find(x => /Switch on email/i.test(x.h || '')), pu = st.find(x => /Switch on phone push/i.test(x.h || ''));
        check(em && em.li.length === 12 && em.li.every(Boolean) && ['RESEND_API_KEY', 'MAIL_FROM', 'NOTIFY_TO'].every(k => em.code.includes(k)) && /Sign in to Cloudflare/.test(em.t) && /Compute/.test(em.t),
          'Email & alerts: email is twelve numbered steps, with Resend’s Cloudflare button, Cloudflare’s Compute menu and the three names', em ? em.li.length + ' ' + em.code.join() : st.map(x => x.h).join());
        check(pu && pu.li.length === 8 && pu.li.every(Boolean) && pu.code.includes('NTFY_TOPIC') && /nobody can guess/.test(pu.t), 'Email & alerts: phone push is eight numbered steps and says the name must be hard to guess', pu ? String(pu.li.length) : '');
        check(await page.locator('.checks li').count() === 2 && !/Variables\sand\sSecrets →|RESEND_API_KEY/.test(await page.locator('.checks-w').first().innerText()), 'Email & alerts: the two rows stay short; the names are in the steps');
        check(/half hour/.test(await page.locator('.checks-w > .msg').first().innerText().catch(() => '')), 'Email & alerts: says that notes from one person on one release alert once in half an hour'); }
      set = await text('/admin/qr');
      check(/No scans yet/.test(set) && !await page.locator('.qr-chart').count(), 'QR scans: no empty QR chart');
      check(/ADMIN_PASSWORD/.test(await text('/admin/password')), 'Password: how to change the password');
      await text('/admin/newsletter');
      check(/Sign-ups can’t be confirmed yet/.test(await page.locator('.sec').first().innerText()), 'Newsletter: says sign-ups can’t be confirmed while email is off');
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
      const { ctx, page, errs } = await open('laptop', 'light', '/admin/releases');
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
