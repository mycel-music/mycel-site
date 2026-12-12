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

console.log(`${n - bad} of ${n} pass`);
process.exit(bad ? 1 : 0);
