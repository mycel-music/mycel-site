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

console.log(`${n - bad} of ${n} pass`);
process.exit(bad ? 1 : 0);
