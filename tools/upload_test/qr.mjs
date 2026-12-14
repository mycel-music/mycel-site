/* The code to scan (public/static/qr.js), checked against a reader and an encoder that are not ours: macOS's own.
   1. Every picture is drawn in a browser and read back by macOS's QR reader (CoreImage).
   2. macOS draws its own code for the same text, and ours must match it square by square under the same mask.
   Run on a Mac: PLAYWRIGHT=<folder of playwright-core> node tools/upload_test/qr.mjs
   Needs swift (Xcode's command line tools) and playwright-core with Chromium; downloads nothing. */
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

if (process.platform !== 'darwin') { console.log('qr.mjs needs macOS (its reader is the judge). Skipped.'); process.exit(0); }
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const { qrSvg, qrMatrix } = await import(pathToFileURL(join(root, 'public/static/qr.js')).href);
const pw = createRequire(import.meta.url)(process.env.PLAYWRIGHT || 'playwright-core');
const dir = mkdtempSync(join(tmpdir(), 'mycel-qr-'));
let pass = 0, fail = 0;
const check = (ok, what, more = '') => { ok ? pass++ : fail++; console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${what}${ok || !more ? '' : '  (' + more + ')'}`); };

/* text that looks like links, not one letter repeated: a reader gives up on a picture that is all one pattern */
const mixed = n => Array.from({ length: n }, (_, i) => 'abcdefghijklmnopqrstuvwxyz0123456789-_/?=.'[(i * 7 + (i * i) % 11) % 42]).join('');
const TEXTS = ['a', 'https://x.example/p/one?k=abc', 'https://a.example/' + mixed(27), 'https://my-music.some-account.workers.dev/p/night-bloom-2?k=Ab3dE9xYz',
  'https://music.example.com/p/' + 'long-slug-'.repeat(8) + '?k=123456789', 'ü'.repeat(60),
  'https://a.example/' + mixed(88), 'https://a.example/' + mixed(116), 'https://a.example/' + mixed(132), 'https://a.example/' + mixed(172), 'https://a.example/' + mixed(212)];

const READ = `import Foundation
import CoreImage
for p in CommandLine.arguments.dropFirst() {
  guard let img = CIImage(contentsOf: URL(fileURLWithPath: p)) else { print("NONE"); continue }
  let det = CIDetector(ofType: CIDetectorTypeQRCode, context: nil, options: [CIDetectorAccuracy: CIDetectorAccuracyHigh])!
  print(det.features(in: img).compactMap { ($0 as? CIQRCodeFeature)?.messageString }.first ?? "NONE")
}`;
const DRAW = `import Foundation
import CoreImage
let f = CIFilter(name: "CIQRCodeGenerator")!
f.setValue(CommandLine.arguments[1].data(using: .utf8)!, forKey: "inputMessage"); f.setValue("L", forKey: "inputCorrectionLevel")
let img = f.outputImage!, e = img.extent, w = Int(e.width), h = Int(e.height)
var buf = [UInt8](repeating: 0, count: w * h * 4)
CIContext().render(img, toBitmap: &buf, rowBytes: w * 4, bounds: e, format: .RGBA8, colorSpace: CGColorSpaceCreateDeviceRGB())
for y in 0..<h { print((0..<w).map { buf[(y * w + $0) * 4] < 128 ? "1" : "0" }.joined()) }`;
writeFileSync(join(dir, 'read.swift'), READ); writeFileSync(join(dir, 'draw.swift'), DRAW);
const swift = (file, ...args) => execFileSync('swift', [join(dir, file), ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });

try {
  check(qrSvg('q'.repeat(231)) === null && qrMatrix('q'.repeat(231)) === null, 'a text too long for the code gives nothing, never a wrong picture');
  const sizes = TEXTS.map(t => (qrMatrix(t).length - 17) / 4);
  check(new Set(sizes).size === 9 && Math.min(...sizes) === 1 && Math.max(...sizes) === 9, 'the texts cover every size, 1 to 9', sizes.join(' '));

  console.log('\nread back by macOS');
  const br = await pw.chromium.launch(), pg = await br.newPage();
  const pngs = [];
  for (const [i, t] of TEXTS.entries()) { const w = (qrMatrix(t).length + 8) * 8;
    await pg.setViewportSize({ width: w + 80, height: w + 80 });
    await pg.setContent(`<body style="margin:0;background:#fff"><div style="width:${w}px;margin:40px">${qrSvg(t)}</div>`);
    pngs.push(join(dir, `q${i}.png`)); await pg.screenshot({ path: pngs[i] }); }
  /* small on a dark page, as the site shows it: 152 px wide, in the dark theme */
  await pg.setViewportSize({ width: 400, height: 400 });
  await pg.setContent(`<body style="margin:0;background:#141513"><div style="width:152px;margin:60px">${qrSvg(TEXTS[3])}</div>`);
  pngs.push(join(dir, 'small.png')); await pg.screenshot({ path: pngs.at(-1) });
  await br.close();
  const got = swift('read.swift', ...pngs).trimEnd().split('\n');
  TEXTS.forEach((t, i) => check(got[i] === t, `size ${sizes[i]}, ${new TextEncoder().encode(t).length} bytes: reads back as written`, String(got[i]).slice(0, 60)));
  check(got.at(-1) === TEXTS[3], 'a link reads back at the size and on the dark page the site shows it', String(got.at(-1)).slice(0, 60));

  console.log('\nsquare by square against macOS\'s own code');
  /* not the text that ends in a run of digits: macOS packs digits tighter there, which is allowed and gives another picture */
  for (const t of [TEXTS[1], TEXTS[2], TEXTS[7], TEXTS[8], TEXTS[10], 'x'.repeat(150)]) {
    let ref = swift('draw.swift', t).trim().split('\n').map(l => [...l].map(c => c === '1'));
    while (ref.length && !ref[0].some(Boolean)) ref = ref.slice(1, -1).map(r => r.slice(1, -1));   // its light edge
    let f = 0; for (let i = 0; i < 5; i++) f = f << 1 | (ref[8][i] ? 1 : 0);
    const mask = (f ^ 0b10101) & 7, mine = qrMatrix(t, mask);
    let diff = mine.length === ref.length ? 0 : -1;
    if (!diff) for (let r = 0; r < ref.length; r++) for (let c = 0; c < ref.length; c++) if (ref[r][c] !== mine[r][c]) diff++;
    check(diff === 0, `size ${(ref.length - 17) / 4}: the same picture as macOS draws`, diff < 0 ? 'another size' : diff + ' squares differ');
  }
} finally { rmSync(dir, { recursive: true, force: true }); }
console.log(`\n${fail ? 'RESULT: ' + fail + ' FAILED, ' + pass + ' passed' : 'RESULT: all ' + pass + ' checks passed'}`);
process.exit(fail ? 1 : 0);
