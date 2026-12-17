/* What is for sale: the rules in the worker (autoSale, forSale, offerOf), run on rows as the database gives them.
   node tools/upload_test/shop.mjs */
import { readFileSync } from 'node:fs';
const src = readFileSync(new URL('../../worker/index.js', import.meta.url), 'utf8');
const cut = (from, to) => src.slice(src.indexOf(from), src.indexOf(to));
const rules = cut('const LOSSLESS_EXTRA', 'const softEmail') + cut('const hasLossless', 'const FMT_NAME') + cut('function offerOf(', 'const plTracks');
const make = site => new Function('SITE', rules + '; return { offerOf, forSale };')(site);
let n = 0, bad = 0;
const check = (ok, what) => { n++; if (!ok) { bad++; console.log('FAIL', what); } };
const site = { artist: 'Test Artist', aliases: 'Other Name' }, { offerOf, forSale } = make(site);
const S = { shop_track_price: '150', shop_env: 'sandbox' }, none = { shop_track_price: '' };
const tr = o => ({ id: 't' + Math.random(), title: 'Song', artist: null, mp3_size: 9, flac_size: 9, lossless: 1, sale: null, price: null, ...o });
const rel = o => ({ kind: 'release', visibility: 'public', artist: 'Test Artist', price: null, ...o });

{ const t = tr({}), o = offerOf(rel({}), [t], S);   // a release: the artist's own track takes the default price
  check(o && o.tracks[t.id].mp3 === 150 && o.tracks[t.id].lossless === 250 && !o.whole, 'release: own track sold at the default price'); }
{ const t = tr({}); check(offerOf(rel({}), [t], none) === null, 'release: no default price, nothing for sale'); }
{ const t = tr({}), m = tr({ lossless: 0, flac_size: 0 }), o = offerOf(rel({ price: 500 }), [t, m], { ...S, shop_lossless: 'same' });   // one price for every format (a pilot: "I don't like having to pay extra for lossless")
  check(o && o.tracks[t.id].lossless === 150 && o.tracks[t.id].mp3 === 150 && o.whole.lossless === 500 && o.tracks[m.id].lossless === null, 'one price for every format: lossless costs what MP3 costs, and an MP3-only track still has no lossless'); }
{ const t = tr({ sale: 0 }); check(offerOf(rel({ price: 500 }), [t], S) === null, 'release: an unticked track is not sold, and the release not whole'); }
{ const t = tr({ artist: 'Somebody Else' }); check(!forSale(t, rel({ artist: 'Various' })), 'release: another artist’s track is off by itself'); }

const mix = o => rel({ kind: 'mix', ...o });
{ const t = tr({}); check(offerOf(mix({}), [t], S) === null && !forSale(t, mix({})), 'mix: the default price does not put it on sale'); }
{ const t = tr({ sale: 1 }), o = offerOf(mix({}), [t], S); check(o && o.tracks[t.id].mp3 === 150, 'mix: ticked, it is sold at the default price'); }
{ const t = tr({ price: 700 }), o = offerOf(mix({}), [t], S); check(o && o.tracks[t.id].mp3 === 700, 'mix: a price of its own on the file puts it on sale'); }
{ const t = tr({}), o = offerOf(mix({ price: 900 }), [t], S); check(o && o.whole && o.whole.mp3 === 900, 'mix: a price on the mix sells it whole'); }
{ const t = tr({ sale: 0, price: 700 }); check(offerOf(mix({ price: 900 }), [t], S) === null, 'mix: unticked stays off, whatever the prices'); }
{ const t = tr({}); check(forSale(t, rel({ kind: 'playlist' })) && !forSale(t, mix({})), 'the same track: on sale in a playlist, not in a mix'); }
{ const t = tr({}); check(offerOf(mix({ visibility: 'fan', price: 900 }), [t], S) === null, 'superfan: never sold'); }

/* what an order delivers (orderTracks): the tracks it bought, whatever was unticked or moved since */
{ const src2 = rules + cut('const plTracks', 'const ppKeys') + cut('const orderItems', 'async function apiOrder') + '; return { orderTracks };';
  const run = async (o, p, onRelease, others = []) => { const c = { first: async () => p, all: async (q, ...ids) => q.includes('playlist_tracks') ? onRelease : others.filter(t => ids.includes(t.id)) };
    return (await new Function('SITE', src2)(site).orderTracks(c, o)).tracks.map(t => t.id); };
  const a = tr({ id: 'a' }), b = tr({ id: 'b' }), bOff = { ...b, sale: 0 }, r = rel({ price: 500 });
  check((await run({ kind: 'release', items: '["a","b"]' }, r, [a, bOff])).join() === 'a,b', 'order: a track unticked after the sale is still delivered');
  check((await run({ kind: 'release', items: '["a","b"]' }, r, [a], [b])).join() === 'a,b', 'order: a track taken off the release since is still delivered');
  check((await run({ kind: 'release', items: '["a"]' }, r, [a, b])).join() === 'a', 'order: a track added to the release since is not part of it');
  check((await run({ kind: 'release', items: '["a"]' }, mix({}), [a])).join() === 'a', 'order: a mix whose price was removed since is still delivered');
  check((await run({ kind: 'release', items: null }, r, [a, bOff])).join() === 'a', 'order from before the list was kept: the old rule, what is for sale today');
  check((await run({ kind: 'track', track_id: 'b', items: '["b"]' }, r, [a, bOff])).join() === 'b', 'order of one track: that track'); }

/* lossless: the standard 1,00 € more, the same, or the artist's own amount. A site that never touched it keeps its prices to the cent */
{ const t = tr({}), own = tr({ price: 320 }), mp3 = tr({ lossless: 0, flac_size: 0 }), all = [t, own, mp3], r = rel({ price: 500 });
  const at = ll => { const o = offerOf(r, all, { ...S, ...(ll === undefined ? {} : { shop_lossless: ll }) }); return [o.tracks[t.id].mp3, o.tracks[t.id].lossless, o.tracks[own.id].mp3, o.tracks[own.id].lossless, o.tracks[mp3.id].lossless, o.whole.mp3, o.whole.lossless].join(); };
  const before = '150,250,320,420,,500,600';
  check(at('extra') === before, 'lossless: an existing site (“extra”) has exactly the prices it had');
  check(at(undefined) === before, 'lossless: a site that never saved the setting too');
  check(at('same') === '150,150,320,320,,500,500', 'lossless: the same as MP3, as before');
  check(at('250') === '150,400,320,570,,500,750', 'lossless: an amount of the artist’s own, once per purchase, for a track and for a release');
  check(['', '0', '-5', '1.5', 'abc', '99999999', 'null'].every(x => at(x) === before), 'lossless: a value nobody can read counts as the standard amount, never as free or as a wild price'); }

/* a payment: PayPal's answer to the capture is made up here (no request leaves this machine). Its fee is kept when it is
   named plainly; whatever is missing, odd or failing there never changes the payment itself */
{ const src3 = cut('function ppFee(', 'async function orderOf') + '; return { settle, ppFee };';
  const pay = async (breakdown, { status = 'COMPLETED', value = '2.00', failFee = false } = {}) => {
    const o = { id: 7, token: 'tok', env: 'sandbox', paypal_id: 'PP', cents: 200, kind: 'track', title: 'A – Song', tier: 'mp3' }, row = { ...o }, did = [];
    const cap = { id: 'CAP', status, amount: { currency_code: 'EUR', value }, ...(breakdown === undefined ? {} : { seller_receivable_breakdown: breakdown }) };
    const c = { run: async (q, ...v) => { if (q.includes('SET fee')) { if (failFee) throw new Error('no such column: fee'); row.fee = v[0]; did.push('fee'); } else { row.status = v[0]; row.capture_id = v[4]; did.push('paid'); } }, first: async () => row, ex: { waitUntil: p => p } };
    const { settle } = new Function('paypal', 'now', 'softEmail', 'ORDER_DAYS', 'passOf', 'sendReceipt', 'notify', 'euro', 'console', src3)(
      async () => ({ ok: true, d: { payer: { email_address: 'a@example.com' }, purchase_units: [{ payments: { captures: [cap] } }] } }), () => 1000, e => e, 30, async () => null, async () => { did.push('receipt'); }, () => {}, () => '', { error() {} });
    return { r: await settle(c, o), row, did: did.join() }; };
  const fee = v => ({ gross_amount: { currency_code: 'EUR', value: '2.00' }, paypal_fee: v, net_amount: { currency_code: 'EUR', value: '1.55' } });
  { const x = await pay(fee({ currency_code: 'EUR', value: '0.45' })); check(x.r.ok && x.row.status === 'paid' && x.row.fee === 45 && x.did === 'paid,fee,receipt', 'fee: named by PayPal, it is kept in cents, after the payment is written'); }
  for (const [what, b] of [['no breakdown', undefined], ['an empty one', {}], ['null', null], ['no value', fee({ currency_code: 'EUR' })], ['another currency', fee({ currency_code: 'USD', value: '0.45' })], ['words', fee({ currency_code: 'EUR', value: 'some' })],
    ['less than nothing', fee({ currency_code: 'EUR', value: '-0.45' })], ['more than was paid', fee({ currency_code: 'EUR', value: '2.01' })]]) {
    const x = await pay(b); check(x.r.ok && x.r.status === 'paid' && x.row.status === 'paid' && !('fee' in x.row) && x.did === 'paid,receipt', `fee: ${what}: the payment goes through, the fee stays empty`); }
  { const x = await pay(fee({ currency_code: 'EUR', value: '0.45' }), { failFee: true }); check(x.r.ok && x.row.status === 'paid' && x.did === 'paid,receipt', 'fee: even when writing it fails, the buyer has paid and gets the receipt'); }
  { const x = await pay(undefined, { status: 'PENDING' }); check(x.r.ok && x.r.status === 'pending' && x.did === 'paid', 'a pending payment without a fee stays pending'); }
  { const x = await pay(fee({ currency_code: 'EUR', value: '0.45' }), { value: '1.00' }); check(!x.r.ok && x.did === '', 'a capture of another amount is still refused, fee or not'); } }

/* the receipt: a cart lists its things and what the buyer added, one thing reads as it always did */
{ const one = re => { const m = re.exec(src); if (!m) throw new Error('not found: ' + re); return m[0]; };
  const text = new Function('orderNo', 'euro', 'DL_MAX', one(/function receiptText[\s\S]*?\n}\n/) + one(/function cartOf.*\n/) + one(/const payName.*\n/) + one(/const paidWith.*\n/) + 'return receiptText;')(() => '2026-0001', v => (v / 100).toFixed(2), 10);
  const s = { shop_tax_note: 'Tax line', legal_name: 'Test Artist', legal_address: 'Street 1', legal_email: 'a@example.com' }, o = { kind: 'cart', title: '2 items', cents: 800, paid: 1, created: 1, expires: 1, token: 'tok', capture_id: 'CAP1' };
  const lines = [{ kind: 'release', title: 'Test Artist – Album', tier: 'mp3', cents: 500 }, { kind: 'track', title: 'Test Artist – Song', tier: 'lossless', cents: 200 }];
  const cart = text({ ...o, lines: JSON.stringify(lines) }, s, 'https://x.test'), exact = text({ ...o, cents: 700, lines: JSON.stringify(lines) }, s, 'https://x.test'), single = text({ ...o, kind: 'track', title: 'Test Artist – Song', tier: 'mp3', cents: 150 }, s, 'https://x.test');
  check(/Album \(release, MP3 320\) {3}5\.00\n.*Song \(track, lossless \+ MP3\) {3}2\.00\nAdded by you {3}1\.00\nTotal {3}8\.00\nTax line/.test(cart) && /Your downloads \(work until/.test(cart) && cart.split('/order/tok').length === 2, 'receipt of a cart: each thing, what was added, the total, one link');
  check(!/Added by you/.test(exact), 'receipt: nothing added, no such line');
  check(/Song \(track, MP3 320\) {3}1\.50\nTotal {3}1\.50/.test(single) && /Your download \(works until/.test(single), 'receipt of one thing reads as before'); }

console.log(`${n - bad} of ${n} pass`);
process.exit(bad ? 1 : 0);
