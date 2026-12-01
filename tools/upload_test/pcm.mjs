/* Checks upload-pcm.js without a browser: samples against ffmpeg, waveform and length against tools/mycel.py.
     node tools/upload_test/pcm.mjs [folder with more audio]
   Makes its own short files. Needs node, python3 and ffmpeg; downloads nothing. */
import { openAsBlob, mkdtempSync, rmSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32 as zlibCrc } from 'node:zlib';
import { makeFiles } from './files.mjs';
import * as P from '../../public/static/upload-pcm.js';

const here = dirname(fileURLToPath(import.meta.url)), tmp = mkdtempSync(join(tmpdir(), 'mycel-pcm-'));
let bad = 0;
const check = (ok, name, note = '') => { if (!ok) bad++; console.log(ok ? 'ok  ' : 'FAIL', name.padEnd(26), note); };
// the numbers mycel.py itself works out
const ref = path => JSON.parse(spawnSync('python3', ['-c', `
import sys, json, tempfile; from pathlib import Path
sys.path.insert(0, sys.argv[1]); import mycel
p = Path(sys.argv[2]); i = mycel.probe(p)
with tempfile.TemporaryDirectory() as d: o = mycel.process(p, i, d, 'x')
print(json.dumps({'peaks': o['peaks'], 'duration': o['duration'], 'codec': i['codec'], 'bits': 24 if i['float'] or i['bits'] > 24 else i['bits'], 'rate': i['rate']}))
`, join(here, '..'), path]).stdout);

try {
  // the checksum maths
  const a = Buffer.from('some bytes here'), b = Buffer.alloc(70001, 7);
  check(P.crcJoin(P.crc32(a), P.crc32(b), b.length) === zlibCrc(Buffer.concat([a, b])), 'CRC-32 of two pieces');
  check(P.crc16(Buffer.from('123456789')) === 0xbb3d, 'CRC-16');

  const own = makeFiles(tmp);
  const paths = [...own, ...(process.argv[2] ? readdirSync(process.argv[2]).filter(n => /\.(wav|aiff?|aifc)$/.test(n)).map(n => join(process.argv[2], n)) : [])];
  for (const path of paths.filter(p => /\.(wav|aiff?|aifc)$/.test(p))) {
    const name = path.split('/').pop(), file = await openAsBlob(path), f = await P.openPcm(file), w = new P.Peaks(f.rate, f.frames), h = createHash('md5');
    const exact = !f.float && f.bits < 32, ints = [];
    for await (const s of P.readPcm(file, f)) {
      const mono = new Float32Array(s.frames), scale = 2 ** (f.outBits - 1), c = f.channels;
      for (let i = 0; i < s.frames; i++) mono[i] = (s.pcm[i * c] / scale + s.pcm[i * c + c - 1] / scale) / 2;
      w.push(mono);
      if (exact) { const up = f.outBits === 16 ? 16 : 8; h.update(new Uint8Array(s.pcm.map(v => v << up).buffer)); } else ints.push(s.pcm);
    }
    const r = w.finish(), want = ref(path);
    const off = want.peaks.map((v, i) => Math.abs(v - (r.peaks[i] ?? 999))), worst = Math.max(0, ...off);
    let same;
    if (exact) {
      const m = createHash('md5').update(spawnSync('ffmpeg', ['-v', 'error', '-nostdin', '-i', path, '-f', 's32le', 'pipe:1'], { maxBuffer: 2 ** 31 }).stdout).digest('hex');
      same = m === h.digest('hex');
    } else {   // down to 24 bits: ffmpeg may round the other way
      const raw = spawnSync('ffmpeg', ['-v', 'error', '-nostdin', '-i', path, '-f', 'f64le', 'pipe:1'], { maxBuffer: 2 ** 31 }).stdout;
      const x = new Float64Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
      let i = 0; same = true;
      for (const p of ints) for (const v of p) if (Math.abs(v - Math.max(-8388608, Math.min(8388607, x[i++] * 8388608))) > 1) same = false;
      same = same && i === x.length;
    }
    const facts = f.codec === want.codec && Math.min(24, f.float ? 24 : f.bits) === want.bits && f.rate === want.rate;
    check(same && facts && r.duration === want.duration && r.peaks.length === want.peaks.length && worst <= 1, name,
      `${f.codec} ${f.rate}/${f.channels}; samples ${same ? (exact ? 'the same' : 'within one step') : 'DIFFER'}; length ${r.duration}${r.duration === want.duration ? '' : ` not ${want.duration}`}; peaks ${r.peaks.length}${r.peaks.length === want.peaks.length ? '' : ` not ${want.peaks.length}`}, ${off.filter(Boolean).length} differ, by at most ${worst}${facts ? '' : `; facts differ from ${JSON.stringify({ ...want, peaks: 0 })}`}`);
  }
} finally { rmSync(tmp, { recursive: true, force: true }); }
console.log(bad ? `\nRESULT: ${bad} wrong` : '\nRESULT: all as expected');
process.exit(bad ? 1 : 0);
