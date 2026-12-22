/* Feedback and timed notes from someone the site knows. A signed-in team member, a superfan and you write as yourselves:
   the server takes who from the sign-in (authorOf), never from what the request says, and keeps it as an author (kind,
   ref, name; no address in it). The page gives them only the text and Send, with a line saying who it goes out as.
   A stranger gets the form as before. In the API, then in a browser (Chromium).
   Run: PLAYWRIGHT=<folder of playwright-core> TEST_PORT=<n> node tools/upload_test/known.mjs */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { startSite } from './site.mjs';

const pw = createRequire(import.meta.url)(process.env.PLAYWRIGHT ? resolve(process.env.PLAYWRIGHT) : 'playwright-core');
const dir = mkdtempSync(join(tmpdir(), 'mycel-known-'));
let n = 0, bad = 0;
const check = (ok, what, more = '') => { n++; if (!ok) bad++; console.log(ok ? '  ok  ' : '  FAIL', what, ok ? '' : more); };
const site = await startSite(dir);
const OWNER = 'site_s=' + site.session;
const call = async (method, path, body, cookie = '') => {
  const r = await fetch(site.front + path, { method, redirect: 'manual', headers: { 'X-Site': '1', 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch {}
  return { status: r.status, text, json, headers: r.headers };
};
const sql = q => site.sql(q);
const calm = () => sql('DELETE FROM throttle');
const signIn = async link => { const t = new URL(link).searchParams.get('t'); const r = await call('POST', '/api/signin', { t }); return (r.headers.get('set-cookie') || '').split(';')[0]; };
const last = () => sql('SELECT * FROM feedback ORDER BY id DESC LIMIT 1')[0] || {};
let browser;

try {
  sql(`INSERT INTO playlists(id,slug,title,kind,visibility,download,links,date,created,updated) VALUES ('pb','open-sky','Open Sky','release','public','off','[]','2026-05',1,1);
    INSERT INTO tracks(id,title,links,duration,lossless,flac_size,mp3_size,created,updated) VALUES ('k1','First Light','[]',200,1,9,9,1,1),('k2','Low Tide','[]',200,1,9,9,1,1);
    INSERT INTO playlist_tracks(playlist_id,track_id,pos) VALUES ('pb','k1',1),('pb','k2',2)`);
  await site.api('POST', '/api/admin/settings', { artist: 'Test Artist' });
  /* a team member with no chat right (as on another artist's site: given a role, not this release), and a superfan */
  await site.api('POST', '/api/admin/role', { name: 'listener', rights: { listen: 1 } });
  const add = await call('POST', '/api/admin/team', { email: 'mate@example.com', name: 'Mate', role: 'listener' }, OWNER);
  const MID = add.json.id, MATE = await signIn(add.json.link);
  const fan = await call('POST', '/api/admin/fan/new', { email: 'fan@example.com', name: 'Fanny', nomail: true }, OWNER);
  const FID = fan.json.id, FAN = await signIn(fan.json.link);
  /* a superfan whose pass never had a date (made before passes had one, or by hand): still a superfan to the server */
  const old = await call('POST', '/api/admin/fan/new', { email: 'old@example.com', name: 'Oldie', nomail: true }, OWNER);
  const OLD = await signIn(old.json.link); sql(`UPDATE users SET fan_until=NULL WHERE id='${old.json.id}'`);
  check(!!MATE && !!FAN && !!OLD, 'a team member and a superfan are signed in', `${MATE.slice(0, 20)} ${FAN.slice(0, 20)}`);

  console.log('\nthe server takes who from the sign-in');
  let r = await call('POST', '/api/feedback', { slug: 'open-sky', text: 'Lovely mix', email: 'someone.else@example.com', name: 'Not Mate' }, MATE);
  let f = last();
  check(r.status === 200 && f.name === 'Mate' && f.email === 'mate@example.com' && f.who_kind === 'member' && f.who_ref === MID,
    'a team member’s feedback is theirs, whatever address and name the request types', `${r.status} ${JSON.stringify(f)}`);
  calm(); r = await call('POST', '/api/feedback', { slug: 'open-sky', text: 'Without any address' }, MATE);
  check(r.status === 200 && last().name === 'Mate', 'and needs no address at all', `${r.status} ${r.text.slice(0, 120)}`);
  calm(); r = await call('POST', '/api/feedback', { slug: 'open-sky', text: 'From the pass', email: 'victim@example.com', name: 'Victim' }, FAN);
  f = last();
  check(r.status === 200 && f.name === 'Fanny' && f.email === 'fan@example.com' && f.who_kind === 'fan' && f.who_ref === FID,
    'a superfan’s feedback is theirs too', `${r.status} ${JSON.stringify(f)}`);
  calm(); r = await call('POST', '/api/feedback', { slug: 'open-sky', track: 'k2', at: 42, text: 'Snare too loud here' }, FAN);
  f = last();
  check(r.status === 200 && f.at === 42 && f.track_id === 'k2' && f.who_kind === 'fan' && f.name === 'Fanny', 'a note at a moment keeps its time', JSON.stringify(f));
  calm(); r = await call('POST', '/api/feedback', { slug: 'open-sky', track: 'k1', at: 63, text: 'My own note', name: 'Someone Typed', chat: 1 }, OWNER);
  f = last();
  check(r.status === 200 && f.name === 'Test Artist' && f.email === '' && f.who_kind === 'owner' && f.at === 63, 'your own note goes out under your artist name, not a typed one', JSON.stringify(f));
  calm(); r = await call('POST', '/api/feedback', { slug: 'open-sky', text: 'No address' });
  check(r.status === 400, 'a stranger still needs an address', `${r.status} ${r.text.slice(0, 100)}`);
  calm(); r = await call('POST', '/api/feedback', { slug: 'open-sky', text: 'Great record', email: 'stranger@example.com', name: 'Stranger' });
  f = last();
  check(r.status === 200 && f.who_kind === 'visitor' && f.who_ref === '' && f.name === 'Stranger' && f.email === 'stranger@example.com', 'a stranger’s feedback is a visitor’s, with what they typed', JSON.stringify(f));
  const thread = await call('GET', '/api/thread/open-sky', null, OWNER);
  check(thread.status === 200 && !thread.json.messages.some(m => /Lovely mix|From the pass|Great record/.test(m.text)), 'feedback to you alone stays out of the team chat', JSON.stringify(thread.json?.messages?.map(m => m.text)));

  console.log('\nin a browser');
  browser = await pw.chromium.launch();
  const page = async cookie => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    if (cookie) { const [k, v] = cookie.split('='); await ctx.addCookies([{ name: k, value: v, url: site.front }]); }
    const pg = await ctx.newPage(), errs = []; pg.on('pageerror', e => errs.push(e.message));
    await pg.goto(site.front + '/p/open-sky'); await pg.waitForSelector('.pl-page'); await pg.waitForTimeout(400);
    return { pg, errs, ctx };
  };
  const formOf = pg => pg.evaluate(() => { const f = [...document.querySelectorAll('form.panel')].find(x => /Leave feedback|Feedback → download/.test(x.textContent));
    return f && { email: !!f.querySelector('input[type=email]'), name: !!f.querySelector('input[autocomplete=name]'), consent: !!f.querySelector('.consent'), human: !!f.querySelector('.ts'),
      as: f.querySelector('.sent-as')?.textContent || '', promo: /promo/i.test(f.textContent), text: !!f.querySelector('textarea') }; });
  const noteOf = pg => pg.evaluate(() => { Q.list = S.pl.tracks; Q.i = 0; Q.ctx = ctxOf(S.pl); openNote(); const f = document.querySelector('#modal form');
    return f && { email: !!f.querySelector('input[type=email]'), name: !!f.querySelector('input[autocomplete=name]'), consent: !!f.querySelector('.consent'), as: f.querySelector('.sent-as')?.textContent || '', save: /Save note/.test(f.textContent) }; });
  for (const [who, cookie, as] of [['a team member', MATE, 'Sent as Mate, team member.'], ['a superfan', FAN, 'Sent as Fanny, superfan.'], ['a superfan whose pass has no date', OLD, 'Sent as Oldie, superfan.']]) {
    const { pg, errs, ctx } = await page(cookie);
    const fm = await formOf(pg);
    check(fm && fm.text && !fm.email && !fm.name && !fm.consent && !fm.human && !fm.promo && fm.as === as, `${who} sees only the text and Send, and who it goes out as`, JSON.stringify(fm));
    await pg.fill('form.panel textarea', 'Sent from the page'); calm();
    await pg.click('form.panel button[type=submit]'); await pg.waitForTimeout(600);
    const sent = await pg.evaluate(() => [...document.querySelectorAll('.panel')].map(x => x.textContent).find(t => /Thank you/.test(t)) || '');
    check(/Sent to Test Artist\. Only Test Artist reads it/.test(sent) && last().text === 'Sent from the page', `${who}: sent, and told where it went`, sent.slice(0, 120));
    const want = { [MATE]: 'member', [FAN]: 'fan', [OLD]: 'fan' }[cookie];
    check(last().who_kind === want, `${who}: the page and the server agree on who wrote it`, JSON.stringify(last()));
    const nt = await noteOf(pg);
    check(nt && nt.save && !nt.email && !nt.name && !nt.consent && nt.as === as, `${who}: the note popup asks for no address or name either`, JSON.stringify(nt));
    await pg.fill('#modal textarea', 'A note from the player'); calm();
    await pg.click('#modal button[type=submit]'); await pg.waitForTimeout(600);
    const toast = await pg.evaluate(() => document.querySelector('#toast')?.textContent || '');
    check(/Note saved at 0:00, under Your notes on this page/.test(toast) && /Show/.test(toast) && last().text === 'A note from the player' && last().at === 0,
      `${who}: the note is saved at its moment, and the toast says where to find it, with a way there`, toast);
    check(!errs.length, `${who}: no page errors`, errs.join('; '));
    await ctx.close();
  }
  {
    const { pg, errs, ctx } = await page('');
    const fm = await formOf(pg);
    check(fm && fm.email && fm.name && fm.consent && !fm.as, 'a stranger sees the form as before', JSON.stringify(fm));
    const nt = await noteOf(pg);
    check(nt && nt.email && nt.name && !nt.as, 'and the note popup as before', JSON.stringify(nt));
    check(!errs.length, 'stranger: no page errors', errs.join('; '));
    await ctx.close();
  }
  {   /* in the admin, notes from people the site knows say who they are, not "outsider" */
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await ctx.addCookies([{ name: 'site_s', value: site.session, url: site.front }]);
    const pg = await ctx.newPage(); await pg.goto(site.front + '/admin/feedback'); await pg.waitForSelector('.list'); await pg.waitForTimeout(300);
    const tags = await pg.evaluate(() => Object.fromEntries([...document.querySelectorAll('.list > div')].map(d => [d.querySelector('b')?.firstChild?.textContent, d.querySelector('.tag')?.textContent])));
    check(tags['Mate'] === 'team' && tags['Fanny'] === 'superfan' && tags['Test Artist'] === 'you' && tags['Stranger'] === 'outsider', 'Admin → Feedback marks each note with who wrote it', JSON.stringify(tags));
    await ctx.close();
  }
} catch (e) { bad++; console.log('FAIL', e.stack || e); }
finally { await browser?.close(); await site.stop(); rmSync(dir, { recursive: true, force: true }); }
console.log(`\n${n - bad} of ${n} checks passed${bad ? `, ${bad} failed` : ''}`);
process.exit(bad ? 1 : 0);
