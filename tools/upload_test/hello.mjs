/* "I'm here": the site tells the Mycel network its address (sayHello() in the worker).
     node tools/upload_test/hello.mjs
   Starts empty local sites and a stand-in for the network on this computer; nothing leaves it. The site is asked under
   other names by sending a Host header, as Cloudflare would deliver a request for that name.
   Checks: nothing is said from a computer, a test name or the preview of one version; a …workers.dev address says hello
   once, with its address and nothing else, after the visitor has their answer; not again the same day; again after a
   day, and at once when the address changes; with a main address only that one speaks; a network that fails is asked
   again later, not on every request, and nothing is noted as said; visitors cannot read what was sent, the owner can.
   Needs wrangler. HUB_PORT=<number> moves the stand-in (default 8796). */
import http from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startSite } from './site.mjs';

const dir = mkdtempSync(join(tmpdir(), 'mycel-hello-')), HUB = +process.env.HUB_PORT || 8796;
let bad = 0, count = 0;
const check = (ok, name, note = '') => { count++; if (!ok) bad++; console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${note ? `  (${note})` : ''}`); return !!ok; };
const wait = ms => new Promise(r => setTimeout(r, ms));

/* the stand-in for the network: it notes what it is told and answers as it is set to */
const heard = [];
let answer = 202;
const hub = http.createServer((q, r) => {
  const parts = [];
  q.on('data', b => parts.push(b));
  q.on('end', () => { heard.push({ method: q.method, path: q.url, type: q.headers['content-type'], cookie: q.headers.cookie, body: Buffer.concat(parts).toString() }); r.writeHead(answer, { 'content-type': 'application/json' }); r.end('{"ok":true}'); });
});
await new Promise((ok, no) => { hub.once('error', e => no(new Error(`port ${HUB} is taken (${e.code}): set HUB_PORT to a free one`))); hub.listen(HUB, '127.0.0.1', ok); });

let site;
const vars = { MYCEL_HUB: `http://127.0.0.1:${HUB}` };
/* a request for the site under another name; http.request, since fetch() does not let a Host header through */
const visit = (host, path = '/') => new Promise((ok, no) => {
  const q = http.request({ host: 'localhost', port: site.port, path, headers: host ? { host } : {} }, a => { a.resume(); a.on('end', () => ok(a.statusCode)); });
  q.on('error', no); q.end();
});
const settle = async n => { for (let i = 0; i < 20 && heard.length < n; i++) await wait(150); await wait(300); return heard.length; };
const kept = () => Object.fromEntries(site.sql("SELECT k, v FROM settings WHERE k LIKE 'hello_%'").map(r => [r.k, r.v]));
const WD = 'my-music.some-artist.workers.dev';

try {
  console.log('a site on its workers.dev address');
  site = await startSite(dir, { vars, state: join(dir, 'a') });
  await visit(); await visit(null, '/api/site');
  check(await settle(1) === 0, 'nothing is said from this computer (localhost)');
  for (const h of ['127.0.0.1', 'my-site.test', 'studio.local', '1a2b3c4d-my-music.some-artist.workers.dev', 'a.b.c.workers.dev']) await visit(h);
  check(await settle(1) === 0, 'nor from a number, a test name, the preview of one version, or a name that is no site’s', JSON.stringify(heard));
  check(Object.keys(kept()).length === 0, 'and nothing is noted as said');
  const status = await visit(WD);
  check(status === 200 && await settle(1) === 1, 'the first visit through its own address says hello, once', String(heard.length));
  const h1 = heard[0] || {};
  check(h1.method === 'POST' && h1.path === '/api/hello' && h1.body === JSON.stringify({ address: 'https://' + WD }), 'it sends its address and nothing else', h1.body);
  check(!h1.cookie && h1.type === 'application/json', 'no cookie goes with it');
  const k1 = kept();
  check(k1.hello_to === 'https://' + WD && Math.abs(+k1.hello_at - Date.now() / 1000) < 60, 'the site notes when and as what', JSON.stringify(k1));
  for (let i = 0; i < 5; i++) await visit(WD, i % 2 ? '/api/site' : '/');
  check(await settle(2) === 1, 'more visits the same day say nothing more');
  const pub = await (await fetch(site.base + '/api/site')).text();
  check(!pub.includes('hello_at') && !pub.includes('hello_to'), 'visitors cannot read what was sent');
  const adm = await site.api('GET', '/api/admin/all');
  check(adm.hello?.to === 'https://' + WD && adm.hello.at === +k1.hello_at && adm.hello.from === '', 'the owner can; from this computer the admin says that nothing is sent from here', JSON.stringify(adm.hello));

  console.log('\na day later, and a new address');
  site.sql(`UPDATE settings SET v='${Math.floor(Date.now() / 1000) - 86500}' WHERE k='hello_at'`);
  await visit(WD);
  check(await settle(2) === 2 && +kept().hello_at > +k1.hello_at, 'after a day the next visit says hello again');
  await site.api('POST', '/api/admin/settings', { site_url: 'music.example.net' });
  await visit(WD);
  check(await settle(3) === 2, 'with a main address, the workers.dev address no longer speaks');
  await visit('music.example.net');
  check(await settle(3) === 3 && heard[2]?.body === JSON.stringify({ address: 'https://music.example.net' }) && kept().hello_to === 'https://music.example.net', 'the main address says hello at once, though a day has not passed', heard[2]?.body);
  await visit('music.example.net'); await visit('www.example.net');
  check(await settle(4) === 3, 'and then keeps quiet; another name of the site says nothing');
  await site.stop();

  console.log('\na network that does not answer well');
  heard.length = 0; answer = 500;
  site = await startSite(dir, { vars, state: join(dir, 'b') });
  const t0 = Date.now(), st = await visit(WD), took = Date.now() - t0;
  check(st === 200 && await settle(1) === 1, 'the visitor gets the page all the same', `${st}, ${took} ms`);
  check(Object.keys(kept()).length === 0, 'nothing is noted as said');
  for (let i = 0; i < 5; i++) await visit(WD);
  check(await settle(2) === 1, 'it is not asked again on every request');
  await site.stop();

  console.log('\na network that is not there');
  heard.length = 0;
  site = await startSite(dir, { vars: { MYCEL_HUB: 'http://127.0.0.1:9' }, state: join(dir, 'c') });
  check(await visit(WD) === 200 && await visit(WD, '/api/site') === 200, 'the site works as before');
  await wait(500);
  check(Object.keys(kept()).length === 0, 'nothing is noted as said');
} catch (e) { bad++; console.error(e); if (site) console.log(site.log().split('\n').filter(l => !l.includes('[wrangler:info]')).slice(-15).join('\n')); }
finally { if (site) await site.stop(); hub.close(); hub.closeAllConnections(); rmSync(dir, { recursive: true, force: true }); }
console.log(`\n${count - bad} of ${count} checks passed`);
process.exit(bad ? 1 : 0);
