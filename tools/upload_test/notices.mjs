/* Are the third-party notices and the source download there, and do they belong to the files the site sends?
     node tools/upload_test/notices.mjs
   Starts an empty local site, opens /third-party, follows its download link and looks inside. Needs wrangler and tar;
   downloads nothing from other websites. Whether the source really builds mp3.wasm: tools/source_kit/README.md.
   After the build tools' release is public, also open its links by hand, signed out. */
import { mkdtempSync, rmSync, writeFileSync, readFileSync, readdirSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { crc32 } from 'node:zlib';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startSite, root } from './site.mjs';

let bad = 0, count = 0;
const check = (ok, name, note = '') => { count++; if (!ok) bad++; console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${!ok && note ? `  (${note})` : ''}`); };
const sha = b => createHash('sha256').update(b).digest('hex'), read = p => readFileSync(join(root, p));
const dir = mkdtempSync(join(tmpdir(), 'mycel-notices-'));
let site;
try {
  site = await startSite(dir);
  const get = async p => { const r = await fetch(site.base + p); return { ok: r.ok, url: new URL(r.url).pathname, body: Buffer.from(await r.arrayBuffer()) }; };

  const page = await get('/third-party'), html = page.body.toString();
  check(page.ok && html.includes('<title>Third-party software</title>'), 'the notices page opens at /third-party');
  check((await get('/third-party.html')).url === '/third-party', '/third-party.html leads there');
  check(/\]\(public\/third-party\.html\)/.test(read('README.md')), 'the README links to it');
  check(!/still missing|SOURCE:/.test(html), 'no placeholder is left');
  check(html.includes('This site uses the LAME library') && html.includes('href="https://lame.sourceforge.io/"'), 'LAME: credit and link');
  check(html.includes('You may change LAME') && html.includes('reverse engineering'), 'LAME: people may change it');

  // each text, and a sentence from near its end
  const texts = { 'lame-copyright': 'Takehiro Tominaga', 'lgpl-2': 'POSSIBILITY OF SUCH', 'lgpl-2-1': "That's all there is to it!", fft: 'Ron Mayer', wme: 'OTHER DEALINGS IN THE',
    apache: 'limitations under the License', libflac: 'POSSIBILITY OF SUCH DAMAGE', libogg: 'OF THIS SOFTWARE, EVEN IF ADVISED', libflacjs: 'OTHER DEALINGS IN THE',
    'emscripten-licence': 'University of Illinois', musl: 'Valentin Ochs', 'compiler-rt': 'LLVM Exceptions to the Apache 2.0 License', 'musl-files': 'Stephen L. Moshier',
    md5: 'Josh Coalson: made some changes to integrate with libFLAC.', dlmalloc: 'released to the public domain',
    onnxruntime: 'Copyright (c) Microsoft Corporation', jinja: 'OTHER DEALINGS IN THE', 'mp4-muxer': 'Copyright (c) 2023 Vanilagy' };
  const blocks = Object.fromEntries([...html.matchAll(/<details class="tp" id="([^"]+)">[^]*?<pre class="tp-text">([^]*?)<\/pre><\/details>/g)].map(m => [m[1], m[2]]));
  for (const [id, words] of Object.entries(texts)) check(blocks[id]?.includes(words), `text: ${id}`, blocks[id] ? `without “${words}”` : 'not on the page');
  check(Object.keys(blocks).length === Object.keys(texts).length, 'no text this test does not know', Object.keys(blocks).join(' '));

  // the sound fingerprint's libraries: named with their versions, and the notices ONNX Runtime publishes are on this site
  check(html.includes('Transformers.js 4.3.2') && html.includes('ONNX Runtime Web') && html.includes('href="#apache"'), 'the sound fingerprint’s libraries are named');
  for (const f of ['transformers.min.js', 'ort-wasm-simd-threaded.wasm', 'ort-wasm-simd-threaded.mjs']) check((await get('/static/vendor/' + f)).ok && html.includes(`<code>${f}</code>`), `${f} is on the site and in the notices`);
  check(read('public/static/vendor/transformers.min.js').includes('"4.3.2"'), 'transformers.min.js is the version the notices name');
  check(html.includes('mp4-muxer 5.2.2') && (await get('/static/vendor/mp4-muxer.mjs')).ok, 'the story video’s library is named and on the site');
  const tpn = await get('/static/vendor/onnxruntime-ThirdPartyNotices.txt');
  check(tpn.ok && tpn.body.length > 1e5 && html.includes('href="/static/vendor/onnxruntime-ThirdPartyNotices.txt"'), 'ONNX Runtime’s third-party notices can be downloaded from this site');
  check(readdirSync(join(root, 'public/static/vendor')).every(f => f === 'encoder-source.tar.gz' || html.includes(f)), 'every file in static/vendor/ is named in the notices');
  check(readdirSync(join(root, 'public/static/vendor')).every(f => read('public/static/vendor/' + f).length < 25 * 2 ** 20), 'no file there is over 25 MB (Cloudflare’s limit for a site’s files)');

  // the download, through the link on the page
  const link = html.match(/<p id="source">[^]*?href="(\/static\/vendor\/[^"]+\.tar\.gz)"/)?.[1];
  check(link, 'the notices link to the source, on this site');
  const tgz = link ? await get(link) : { ok: false };
  check(tgz.ok && tgz.body.length > 1e6 && tgz.body.length < 25 * 2 ** 20, 'the source can be downloaded', tgz.body && `${tgz.body.length} bytes`);
  if (tgz.ok) {
    writeFileSync(join(dir, 's.tar.gz'), tgz.body);
    mkdirSync(join(dir, 's'));
    const t = spawnSync('tar', ['-xzf', join(dir, 's.tar.gz'), '-C', join(dir, 's')]);
    check(t.status === 0, 'it can be unpacked', String(t.stderr));
    const kit = join(dir, 's', 'mycel-encoder-source'), file = p => { try { return readFileSync(join(kit, p)); } catch { return Buffer.alloc(0); } };
    for (const p of ['lame/configure', 'lame/COPYING', 'lame/libmp3lame/fft.c', 'wasm-media-encoders-0.7.0/Makefile', 'wasm-media-encoders-0.7.0/LICENSE',
      'wasm-media-encoders-0.7.0/src/wasm/lame/lame_enc.c', 'wasm-media-encoders-0.7.0/src/wasm/minify_graph.json', 'wasm-media-encoders-0.7.0/src/index.ts',
      'libflacjs-5.6.0/Makefile', 'libflacjs-5.6.0/LICENSE', 'libflacjs-5.6.0/libflac_post.js', 'emscripten-2.0.8/AUTHORS']) check(file(p).length, `source: ${p}`, 'missing or empty');
    check(/#ifndef\s+NO_STDIO/.test(file('lame/libmp3lame/util.c')), 'source: the one change to LAME');
    for (const p of readdirSync(join(root, 'tools/source_kit')).filter(n => n !== 'make.py' && !n.startsWith('.') && n !== '__pycache__'))
      check(file(p).equals(read(`tools/source_kit/${p}`)), `${p} is the one in tools/source_kit`, 'run tools/source_kit/make.py again');

    /* the build tools: our own copies, in a release. This checks the links and checksums in the instructions, not
       whether the links work. */
    const tools = {
      'emscripten-2.0.8-mac-small.tar.xz': 'b02f8fe2df69703aa42845f803732394a5ecf0ffaf5fd09bd430a99c902992cc',
      'node-v12.18.1-darwin-x64.tar.gz': '80e1d644fe78838da47cd16de234b612c20e06ffe14447125db9622e381ed1ba',
      'emscripten-2.0.8-linux-small.tar.xz': '398fcdd01da4d29323bd3b2fb7a961b16d6575e1c837b115b99ee38f0d2c3064',
      'node-v12.18.1-linux-x64.tar.xz': '863f816967e297c9eb221ad3cf32521f7ac46fffc66750e60f159ed63809affa' };
    const base = 'https://github.com/mycel-music/mycel-build-tools/releases/download/emscripten-2.0.8/', rowsIn = file('README.md').toString().split('\n').filter(l => l.startsWith('| ') && l.includes('/releases/download/'));
    for (const [name, sum] of Object.entries(tools))
      check(rowsIn.filter(l => l.includes(`[\`${name}\`](${base}${name}) | \`${sum}\` |`)).length === 1, `build tool: ${name}, link and checksum`, 'not in the instructions like this');
    check(rowsIn.length === Object.keys(tools).length, 'no other build tool download in the table', rowsIn.join(' '));

    // the same mp3.wasm everywhere
    const wasm = await get('/static/vendor/mp3.wasm'), sum = sha(wasm.body);
    check(wasm.ok && file('README.md').includes(sum) && file('rebuild-mp3.sh').includes(sum), 'the instructions name the mp3.wasm this site sends', sum);
    check(read('public/static/upload-worker.js').includes(`SHIPPED_MP3_WASM = ${crc32(wasm.body)};`), 'the self-test knows the mp3.wasm this site sends', String(crc32(wasm.body)));
    check(/selfTest\(\)/.test(file('README.md')) && file('README.md').includes('`DELAY`'), 'the instructions explain the self-test');
  }
} catch (e) { bad++; console.log('  FAIL', e.message); } finally { await site?.stop?.(); rmSync(dir, { recursive: true, force: true }); }
console.log(`\nRESULT: ${bad ? `${bad} of ${count} checks FAILED` : `all ${count} checks as expected`}`);
process.exit(bad ? 1 : 0);
