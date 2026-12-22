/* The first security read's findings, each tried against a local site as a stranger, a buyer, a superfan or a team
   member would: what must be refused is refused, and what must keep working still works. Payments go through the
   stand-ins for PayPal and SumUp (paypal.mjs, sumup.mjs), mail through a stand-in that keeps what it is sent.
   PLAYWRIGHT is not needed. Run: TEST_PORT=<n> node tools/upload_test/security.mjs        ONLY=identity,links,… one part */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import http from 'node:http';
import { startSite } from './site.mjs';
import { startPaypal } from './paypal.mjs';
import { startSumup } from './sumup.mjs';
import { CFG } from '../d1_reads/run.mjs';

const dir = mkdtempSync(join(tmpdir(), 'mycel-security-')), port = +process.env.TEST_PORT || 8797;
let n = 0, bad = 0;
const check = (ok, what, more = '') => { n++; if (!ok) bad++; console.log(ok ? '  ok  ' : '  FAIL', what, ok ? '' : more); };
const part = name => !process.env.ONLY || process.env.ONLY.split(',').includes(name);
const pp = await startPaypal(port + 3), su = await startSumup(port + 4);
/* the mail service: keeps what it is sent */
const mails = [];
const mailer = http.createServer((q, r) => { let b = ''; q.on('data', x => b += x); q.on('end', () => { mails.push(JSON.parse(b || '{}')); r.writeHead(200, { 'content-type': 'application/json' }); r.end('{"id":"m1"}'); }); });
await new Promise(ok => mailer.listen(port + 5, '127.0.0.1', ok));
let site = await startSite(join(mkdtempSync(join(dir, 's-'))), { config: CFG, vars: { ...pp.vars, ...su.vars, RESEND_API_KEY: 'stand-in', MAIL_FROM: 'shop@example.com', MAIL_STANDIN: `http://127.0.0.1:${port + 5}` } });
let OWNER = 'site_s=' + site.session;
/* a request as someone: cookie '' is a stranger */
const call = (method, path, body, cookie = '', more) => ask(method, path, body, cookie, more).catch(e => ({ status: 0, text: String(e), json: null, headers: new Headers() }));   // 0: no answer
const ask = async (method, path, body, cookie = '', more = {}) => {
  const r = await fetch(site.front + path, { method, redirect: 'manual', signal: AbortSignal.timeout(20000), headers: { 'X-Site': '1', 'content-type': 'application/json', ...(cookie ? { cookie } : {}), ...more }, body: body && JSON.stringify(body) });
  const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch {}
  return { status: r.status, text, json, headers: r.headers };
};
const sql = q => site.sql(q);
const calm = () => sql('DELETE FROM throttle');
const T = Math.floor(Date.now() / 1000);
/* someone signed in with a sign-in link, as the site makes them: their cookie */
const signIn = async link => { const t = new URL(link).searchParams.get('t'); const r = await call('POST', '/api/signin', { t }); return (r.headers.get('set-cookie') || '').split(';')[0]; };
const superfan = async (email, name) => { const r = await call('POST', '/api/admin/fan/new', { email, name, nomail: true }, OWNER); return { id: r.json.id, cookie: await signIn(r.json.link) }; };
const mailTo = to => mails.filter(m => [].concat(m.to).includes(to));

try {
  /* a release with two tracks, the shop on (test money through the stand-ins), a superfan pass for sale */
  const seed = async () => { sql(`INSERT INTO playlists(id,slug,title,kind,visibility,download,links,price,date,created,updated) VALUES ('sh','sh','Saltwater Hymns','release','public','off','[]',500,'2026-05',1,1);
    INSERT INTO tracks(id,title,links,duration,lossless,flac_size,mp3_size,sale,price,created,updated) VALUES ('s1','Harbour Lights','[]',200,1,9,9,NULL,NULL,1,1),('s2','Paper Gulls','[]',200,1,9,9,NULL,NULL,1,1);
    INSERT INTO playlist_tracks(playlist_id,track_id,pos) VALUES ('sh','s1',1),('sh','s2',2)`);
  await site.api('POST', '/api/admin/settings', { shop: 'on', fan_price: '500', artist: 'Test Artist', legal_name: 'Test Person', legal_address: 'Street 1\n10000 Town', legal_email: 'artist@example.com' }); };
  await seed();

  if (part('identity')) {
    console.log('\n1. A typed address is not who you are');
    /* someone bought the release; somebody else paid a tip typing that buyer's address */
    const V = 'victim-order-token-0000000001', A = 'tip-with-their-address-0000001';
    sql(`INSERT INTO orders(token,status,env,kind,playlist_id,title,tier,cents,email,name,created,paid,expires) VALUES
      ('${V}','paid','live','release','sh','Saltwater Hymns','mp3',500,'victim@example.com','Vic',${T},${T},${T + 30 * 86400}),
      ('${A}','paid','live','tip',NULL,'Support','',100,'victim@example.com','Mal',${T},${T},${T + 30 * 86400})`);
    const vf = await superfan('victim@example.com', 'Vic');   // the buyer is also a superfan
    let r = await call('GET', '/api/supporters/sh?o=' + A);
    check(r.status === 200 && !r.text.includes(V), 'the supporters of a release never hand out another order’s link to someone holding a tip with the same address', r.text.slice(0, 200));
    check(r.json && !r.json.me.can && !r.json.me.fan, 'a tip with someone’s address does not make its holder that superfan, nor a buyer of the release', JSON.stringify(r.json?.me));
    r = await call('POST', '/api/supporters/sh?o=' + A, { name: 'Not Vic', text: 'hello' });
    check(r.status === 403, 'nor may its holder write on the supporters’ wall in their name', r.status + ' ' + r.text.slice(0, 120));
    r = await call('GET', '/api/supporters/sh?o=' + V);
    check(r.json?.me?.own?.order === V && r.json.me.can, 'the buyer holding their own order link still sees “you own this” with it, and may add themselves');
    r = await call('GET', '/api/supporters/sh', null, vf.cookie);
    check(r.status === 200 && !r.text.includes(V) && r.json.me.own && r.json.me.can, 'signed in, the buyer is told they own it, without the order link in the answer', r.text.slice(0, 200));

    /* a superfan moves their sign-in address to someone else's */
    const mf = await superfan('mallory@example.com', 'Mal');
    await calm(); mails.length = 0;
    r = await call('POST', '/api/fan/email', { email: 'victim2@example.com' }, mf.cookie);
    const now = sql(`SELECT email FROM users WHERE id='${mf.id}'`)[0].email;
    check(r.status === 200 && now === 'mallory@example.com', 'a superfan’s new address is not taken until it is confirmed', `${r.status} ${now}`);
    const sent = mailTo('victim2@example.com').at(-1), link = /https?:\/\/\S+/.exec(sent?.text || '')?.[0];
    check(!!link && r.json?.sent === true, 'a confirmation link goes to the new address', JSON.stringify(sent || {}).slice(0, 200));
    if (link) {
      const got = await fetch(link.replace(/^https?:\/\/[^/]+/, site.front), { redirect: 'manual' });
      check(sql(`SELECT email FROM users WHERE id='${mf.id}'`)[0].email === 'victim2@example.com' && got.status < 400, 'opening that link switches the address', String(got.status));
      const again = await fetch(link.replace(/^https?:\/\/[^/]+/, site.front), { redirect: 'manual' });
      check(sql(`SELECT email FROM users WHERE id='${mf.id}'`)[0].email === 'victim2@example.com', 'and opening it again changes nothing', String(again.status));
      const forged = link.replace(/victim2%40example\.com|victim2@example\.com/, 'other%40example.com');
      await fetch(forged.replace(/^https?:\/\/[^/]+/, site.front), { redirect: 'manual' });
      check(sql(`SELECT email FROM users WHERE id='${mf.id}'`)[0].email === 'victim2@example.com' && forged !== link, 'a link changed by hand switches nothing');
    }

    /* a pass paid at PayPal as a guest, typing an existing superfan's address (the stand-in pays as buyer@example.com) */
    const bf = await superfan('buyer@example.com', 'Bea');
    await calm();
    r = await call('POST', '/api/shop/pass', { waiver: true, by: 'paypal' }, OWNER);
    const pid = Object.keys(pp.orders).at(-1), po = pp.orders[pid];
    const back = await fetch(`${po.back}&token=${pid}&PayerID=x`, { redirect: 'manual' });
    const cookie = back.headers.get('set-cookie') || '';
    const theirs = cookie && sql(`SELECT user_id FROM sessions WHERE token='${cookie.split(';')[0].split('=')[1]}'`)[0]?.user_id;
    check(r.status === 200 && back.status === 302 && theirs !== bf.id, 'a pass bought with an existing superfan’s address does not sign its buyer in as them', `${r.status} ${back.status} ${cookie.slice(0, 40)}`);
  }

  if (part('links')) {
    console.log('\n2. A team member’s links open no more than the member may give');
    sql(`INSERT INTO playlists(id,slug,title,kind,visibility,download,links,stems,date,created,updated) VALUES ('pv','pv','Unreleased','release','private','off','[]','stems-folder','2026-06',1,1);
      INSERT INTO playlist_tracks(playlist_id,track_id,pos) VALUES ('pv','s1',1)`);
    await site.api('POST', '/api/admin/role', { name: 'helper', rights: { listen: 1, share: 1 } });   // may listen and make links: no downloads, no stems
    const add = await call('POST', '/api/admin/team', { email: 'helper@example.com', name: 'Hel', role: 'helper' }, OWNER);
    const hid = add.json.id, member = await signIn(add.json.link);
    await call('POST', '/api/admin/team/' + hid, { access: ['pv'] }, OWNER);
    const row = t => sql(`SELECT download, stems, role FROM shares WHERE token='${t}'`)[0] || {};
    const asLink = t => call('GET', '/api/p/pv?k=' + t);
    let r = await call('POST', '/api/team/share', { playlist: 'pv', label: 'Someone', download: true, role: 'mastering' }, member);
    const t1 = r.json?.token;
    check(!!t1 && row(t1).download === 0, 'a member without downloads makes a link without downloads', JSON.stringify(row(t1)));
    r = await asLink(t1);
    check(r.status === 200 && !('stems' in (r.json || {})), 'a “mastering” link made by a member does not open the stems', r.text.slice(0, 160));
    r = await call('POST', '/api/team/share/' + t1, { download: true, role: 'mastering' }, member);
    check(r.status === 200 && row(t1).download === 0, 'nor can the member switch downloads on afterwards', `${r.status} ${JSON.stringify(row(t1))}`);
    r = await asLink(t1);
    check(!('stems' in (r.json || {})), 'and switching it to “mastering” afterwards opens no stems either');
    /* the owner's own mastering link still opens them, an old one made before stems were a switch too */
    r = await call('POST', '/api/team/share', { playlist: 'pv', label: 'Studio', role: 'mastering' }, OWNER);
    const t2 = r.json.token;
    check('stems' in ((await asLink(t2)).json || {}), 'the artist’s own mastering link still opens the stems');
    /* the release is taken away from the member: their link stops with it, the artist's stays */
    await call('POST', '/api/admin/team/' + hid, { access: [] }, OWNER);
    r = await asLink(t1);
    check(r.status === 404 || r.status === 410, 'once the release is taken from the member, the link they made for it opens nothing', `${r.status} ${r.text.slice(0, 120)}`);
    check((await asLink(t2)).status === 200, 'while the artist’s own link keeps working');
    await call('POST', '/api/admin/team/' + hid, { access: ['pv'] }, OWNER);
    check((await asLink(t1)).status === 200, 'given back, the member’s link works again');
    /* their role loses downloads after a link with downloads was made: the link loses them too */
    await site.api('POST', '/api/admin/role', { name: 'helper', rights: { listen: 1, share: 1, download: 1 } });
    r = await call('POST', '/api/team/share', { playlist: 'pv', label: 'Other', download: true }, member);
    const t3 = r.json.token;
    check(row(t3).download === 1 && (await call('GET', `/dl/s1?p=pv&k=${t3}`)).status !== 403, 'a member whose role has downloads makes a link with them');
    await site.api('POST', '/api/admin/role', { name: 'helper', rights: { listen: 1, share: 1 } });
    r = await call('GET', `/dl/s1?p=pv&k=${t3}`);
    check(r.status === 403, 'once their role loses downloads, their link downloads nothing', `${r.status}`);
  }

  if (part('login')) {
    console.log('\n4. Password guesses are limited');
    await calm();
    const login = (password, cookie = '', ip = '203.0.113.7') => call('POST', '/api/login', { password }, cookie, { 'cf-connecting-ip': ip });
    /* twenty guesses sent side by side from one address: only the first ten are compared at all */
    const side = await Promise.all(Array.from({ length: 20 }, (_, i) => login('guess-' + i)));
    const wrong = side.filter(r => r.status === 401).length, stopped = side.filter(r => r.status === 429).length;
    check(wrong <= 10 && stopped >= 10, 'twenty guesses at once from one address: no more than ten are tried, the rest are refused', `${wrong} tried, ${stopped} refused`);
    let r = await login(site.secrets.ADMIN_PASSWORD);
    check(r.status === 429, 'after that even the right password waits from that address', String(r.status));
    r = await login(site.secrets.ADMIN_PASSWORD, '', '198.51.100.9');
    check(r.status === 200, 'but the artist, from another address, signs in as before', `${r.status} ${r.text.slice(0, 120)}`);
    const known = (r.headers.get('set-cookie') || '').split(/,(?=\s*\w+=)/).map(x => x.split(';')[0].trim()).filter(x => x.startsWith('site_d=')).join('');
    check(!!known, 'and that browser is remembered as one that signed in before', r.headers.get('set-cookie'));
    /* one IPv6 network (a /64) is one address: changing the last part does not buy new guesses */
    await calm();
    const v6 = await Promise.all(Array.from({ length: 14 }, (_, i) => login('guess-' + i, '', `2001:db8:1:2:${(i + 1).toString(16)}::1`)));
    check(v6.filter(r => r.status === 401).length <= 10, 'addresses of one IPv6 /64 share their ten guesses', v6.map(r => r.status).join());
    /* many addresses together: past 200 wrong passwords in an hour new browsers wait, the artist's known one does not */
    await calm();
    sql(`INSERT INTO throttle(k, t) SELECT 'login:*', ${T} FROM (WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 200) SELECT i FROM n)`);
    r = await login(site.secrets.ADMIN_PASSWORD, '', '192.0.2.50');
    check(r.status === 429, 'after 200 wrong passwords from many addresses in an hour, a new browser waits', String(r.status));
    r = await login(site.secrets.ADMIN_PASSWORD, known, '192.0.2.51');
    check(r.status === 200, 'while a browser that signed in before still gets in', `${r.status} ${r.text.slice(0, 100)}`);
    /* an ordinary visit writes nothing for this */
    const before = sql(`SELECT COUNT(*) AS n FROM throttle`)[0].n;
    await call('GET', '/api/site'); await call('GET', '/api/p/sh');
    check(sql(`SELECT COUNT(*) AS n FROM throttle`)[0].n === before, 'page views write nothing to the guess counter');
    await calm();
  }

  if (part('allowance')) {
    console.log('\n5. Brakes on the day’s allowance');
    await calm();
    const rows = async f => { await fetch(site.base + '/__rows'); await f(); return (await (await fetch(site.base + '/__rows')).json()).reduce((a, q) => a + (q.read || 0) + (q.written || 0), 0); };
    await call('GET', '/api/p/sh'); await call('GET', '/api/p/sh');   // kept from here on
    const made = await rows(async () => { for (let i = 0; i < 5; i++) await call('GET', `/api/p/sh?x=${i}${Math.random()}`); });
    check(made <= 5 * 3, 'a made-up query string gets the kept page, not a fresh read of the database', `${made} rows for 5 requests`);
    const grant = await call('GET', '/api/p/sh?g=not-a-grant&utm=1');
    check(grant.status === 200, 'a query a page reads (a promo grant) is still passed on');
    /* search: a visitor's searches read the public tracks once, not on every search */
    await call('GET', '/api/search?q=ha');
    const searched = await rows(async () => { for (const q of ['har', 'pap', 'gul', 'zz', 'lig']) await call('GET', '/api/search?q=' + q); });
    check(searched <= 5 * 3, 'five searches by a visitor read (almost) nothing', `${searched} rows`);
    const found = await call('GET', '/api/search?q=harb');
    check(found.json?.tracks?.[0]?.title === 'Harbour Lights', 'and still find the track', JSON.stringify(found.json).slice(0, 120));
    /* plays: one count per track and address in half an hour */
    const plays = () => sql(`SELECT plays FROM tracks WHERE id='s1'`)[0].plays;
    const p0 = plays(), ip = { 'cf-connecting-ip': '203.0.113.20' };
    for (let i = 0; i < 20; i++) await call('POST', '/api/play/s1', {}, '', ip);
    await new Promise(r => setTimeout(r, 600));
    check(plays() - p0 === 1, 'twenty play counts for one track from one address count once', `${plays() - p0}`);
    await call('POST', '/api/play/s1', {}, '', { 'cf-connecting-ip': '203.0.113.21' }); await new Promise(r => setTimeout(r, 600));
    check(plays() - p0 === 2, 'another address counts again', `${plays() - p0}`);
    /* listens: one address cannot fill the table with made-up plays */
    const n0 = sql(`SELECT COUNT(*) AS n FROM listens`)[0].n;
    for (let i = 0; i < 80; i++) await call('POST', '/api/listen', { id: 'fake-listen-' + String(i).padStart(6, '0'), slug: 'sh', track: 's1', sec: 30, max: 30, dur: 200 }, '', ip);
    const n1 = sql(`SELECT COUNT(*) AS n FROM listens`)[0].n - n0;
    check(n1 <= 30, 'eighty made-up plays from one address make at most thirty rows', `${n1}`);
    /* QR scans: a scan counts once per batch and address an hour; made-up batch names stop at twenty a day */
    for (let i = 0; i < 40; i++) await call('GET', '/q/batch' + i, null, '', { 'cf-connecting-ip': `198.51.100.${i + 1}` });
    await new Promise(r => setTimeout(r, 800));
    const tags = sql(`SELECT COUNT(*) AS n FROM scans`)[0].n;
    check(tags <= 21, 'forty made-up batch names make at most twenty rows and “other”', `${tags}`);
    for (let i = 0; i < 10; i++) await call('GET', '/q/batch0', null, '', { 'cf-connecting-ip': '198.51.100.1' });
    await new Promise(r => setTimeout(r, 800));
    check(sql(`SELECT n FROM scans WHERE tag='batch0'`)[0]?.n === 1, 'and one address scanning ten times counts once', JSON.stringify(sql(`SELECT n FROM scans WHERE tag='batch0'`)));
    /* the form throttle counts sends side by side, and one IPv6 /64 is one sender */
    await calm();
    const side = await Promise.all(Array.from({ length: 16 }, (_, i) => call('POST', '/api/subscribe', { email: `fan${i}@example.com` }, '', { 'cf-connecting-ip': `2001:db8:5:6:${i + 1}::9` })));
    check(side.filter(r => r.status === 429).length >= 8, 'sixteen subscribes at once from one IPv6 /64: at most eight go through', side.map(r => r.status).join());
    /* the subscribe form mails one address once a day */
    await calm(); mails.length = 0;
    for (let i = 0; i < 3; i++) { await call('POST', '/api/subscribe', { email: 'stranger@example.com' }, '', { 'cf-connecting-ip': `192.0.2.${100 + i}` }); }
    check(mailTo('stranger@example.com').length === 1, 'asking three times for the same address sends it one mail', String(mailTo('stranger@example.com').length));
    await calm();
  }

  if (part('money')) {
    console.log('\n3. Test money gives nothing real to strangers');
    /* a site in the cloud on test money: SumUp's sandbox keys, no stand-in on this computer */
    await site.stop(); site = await startSite(mkdtempSync(join(dir, 's-')), { vars: { SUMUP_SANDBOX_API_KEY: 'sandbox-key', SUMUP_SANDBOX_MERCHANT_CODE: 'MSAND1' } }); OWNER = 'site_s=' + site.session;
    await seed();
    let r = await call('GET', '/api/p/sh');
    check(r.status === 200 && !r.json.shop, 'a shop set to everyone on test money offers nothing to a stranger', JSON.stringify(r.json?.shop));
    r = await call('POST', '/api/shop/tip', { cents: 300, by: 'sumup', email: 'x@example.com' });
    check(r.status === 403, 'and takes no order from them', `${r.status} ${r.text.slice(0, 120)}`);
    r = await call('GET', '/api/p/sh', null, OWNER);
    check(!!r.json?.shop, 'while the artist, signed in, still sees the shop to try it', JSON.stringify(r.json?.shop).slice(0, 80));
    /* orders paid with test money before (or while the shop was open): the files and the pass are for the artist alone */
    const S1 = 'sandbox-order-token-000000001', S2 = 'sandbox-pass-token-0000000001';
    sql(`INSERT INTO orders(token,status,env,kind,playlist_id,title,tier,cents,email,name,created,paid,expires,items,provider,paypal_id) VALUES
      ('${S1}','paid','sandbox','release','sh','Saltwater Hymns','mp3',500,'stranger@example.com','Sam',${T},${T},${T + 30 * 86400},'["s1","s2"]','sumup','SUX1'),
      ('${S2}','paid','sandbox','pass',NULL,'Pass','',500,'stranger2@example.com','Sam',${T},${T},${T + 30 * 86400},NULL,'sumup','SUX2')`);
    r = await call('GET', `/dl/order/${S1}/t/s1`);
    check(r.status === 403, 'a test-money order downloads nothing for a stranger', `${r.status} ${r.text.slice(0, 120)}`);
    r = await call('GET', `/dl/order/${S1}/zip`);
    check(r.status === 403, 'not as a zip either', String(r.status));
    r = await call('GET', `/dl/order/${S1}/t/s1`, null, OWNER);
    check(r.status !== 403, 'the artist signed in can still open it, to try the shop', String(r.status));
    r = await call('GET', `/shop/return?o=${S2}`);
    const made = sql(`SELECT fan_until FROM users WHERE email='stranger2@example.com'`)[0];
    check(!made && !(r.headers.get('set-cookie') || '').includes('site_s='), 'a pass paid with test money makes no superfan', JSON.stringify(made));
  }
} finally {
  await site.stop?.(); pp.stop?.(); su.stop?.(); mailer.close();
  rmSync(dir, { recursive: true, force: true });
}
console.log(bad ? `\nRESULT: ${bad} of ${n} checks FAILED` : `\n${n} of ${n} checks passed`);
process.exit(bad ? 1 : 0);
