# The source code of Mycel's audio encoders

Mycel turns audio files into FLAC and MP3 in the browser. It uses the files in `/static/vendor/`. Here is the source
code of the parts that other people wrote, and how to build and replace the MP3 encoder, which contains **LAME**.
The licence texts are on every Mycel site at `/third-party`.

| Folder | What it is | Becomes |
|---|---|---|
| `lame/` | LAME 3.100, from `github.com/arseneyr/lame` at commit `98db548e8e851defbba3184125ce10725355c332` | `mp3.wasm` |
| `wasm-media-encoders-0.7.0/` | the wrapper around LAME, from `github.com/arseneyr/wasm-media-encoders`, tag 0.7.0 (commit `4a45333baadbab312d1cc0911151dfad23157c51`) | `mp3.wasm` (with LAME) and `WasmMediaEncoder.min.js` |
| `libflacjs-5.6.0/` | the wrapper around libFLAC 1.3.4 and libogg 1.3.6, from the npm package `libflacjs` 5.6.0 | `libflac.min.wasm.js` and `libflac.min.wasm.wasm` |

`emscripten-2.0.8/` holds only Emscripten's licence and its list of authors.

**The one change to LAME:** that commit (22 December 2020, "disabling printf") sits on top of its "3.100 release" import.
In `libmp3lame/util.c`, `lame_report_def()` prints nothing if `NO_STDIO` is set. Mycel changed nothing else. That import
was not compared with LAME's own 3.100 release.

**Left out:** from `wasm-media-encoders`, its package cache (`.yarn/`), its tests, `.devcontainer/corepack.tgz`, and the
Ogg and Vorbis code, which is not in `mp3.wasm`. From `libflacjs`, its ready-built files, documentation and examples.

## Build mp3.wasm

You need:

- **macOS** with Apple's command line tools (they bring `make` and Python 3). The programs are for Intel Macs: a Mac
  with an Apple chip also needs Rosetta, which Apple supports up to macOS 27.
- **or Linux on an Intel or AMD processor** (x86_64), with `make`, Python 3, `xz`, zlib (`libz.so.1`) and GNU's C++
  library (`libstdc++.so.6`).
- **Emscripten 2.0.8 and Node.js 12.18.1.** Mycel keeps a copy of both. Download the two files for your computer into
  this folder:

| For | Download | SHA-256 |
|---|---|---|
| Emscripten, Mac | [`emscripten-2.0.8-mac-small.tar.xz`](https://github.com/mycel-music/mycel-build-tools/releases/download/emscripten-2.0.8/emscripten-2.0.8-mac-small.tar.xz) | `b02f8fe2df69703aa42845f803732394a5ecf0ffaf5fd09bd430a99c902992cc` |
| Node.js, Mac | [`node-v12.18.1-darwin-x64.tar.gz`](https://github.com/mycel-music/mycel-build-tools/releases/download/emscripten-2.0.8/node-v12.18.1-darwin-x64.tar.gz) | `80e1d644fe78838da47cd16de234b612c20e06ffe14447125db9622e381ed1ba` |
| Emscripten, Linux | [`emscripten-2.0.8-linux-small.tar.xz`](https://github.com/mycel-music/mycel-build-tools/releases/download/emscripten-2.0.8/emscripten-2.0.8-linux-small.tar.xz) | `398fcdd01da4d29323bd3b2fb7a961b16d6575e1c837b115b99ee38f0d2c3064` |
| Node.js, Linux | [`node-v12.18.1-linux-x64.tar.xz`](https://github.com/mycel-music/mycel-build-tools/releases/download/emscripten-2.0.8/node-v12.18.1-linux-x64.tar.xz) | `863f816967e297c9eb221ad3cf32521f7ac46fffc66750e60f159ed63809affa` |

Check them with `shasum -a 256` (Mac) or `sha256sum` (Linux): each result must be the one in the table. Then, in this
folder (its path must have no spaces or quotes), on a **Mac**:

    mkdir emscripten node
    tar -xJf emscripten-2.0.8-mac-small.tar.xz -C emscripten
    tar -xzf node-v12.18.1-darwin-x64.tar.gz -C node
    ./rebuild-mp3.sh emscripten node/node-v12.18.1-darwin-x64/bin/node result

On **Linux**:

    mkdir emscripten node
    tar -xJf emscripten-2.0.8-linux-small.tar.xz -C emscripten
    tar -xJf node-v12.18.1-linux-x64.tar.xz -C node
    ./rebuild-mp3.sh emscripten node/node-v12.18.1-linux-x64/bin/node result

To build again, give another name instead of `result`: the folder must not exist yet. The build downloads nothing. It
makes `result/mp3.wasm`. If you changed nothing, its SHA-256 is
`85e81719250b9a667b1258143f689dda70e3e57a7e7c29ab0b4cef65c8f6eb9a`: exactly the file Mycel ships. We checked this, with
the network blocked, on a Mac with an Apple chip (macOS 26) and on Intel/AMD Linux (Ubuntu 22.04). We didn't try an
Intel Mac or other Linux versions.

**About these files**

- **Emscripten:** release `e4ed6c79f4db8b175d9bbe55869b697aba9bcf2a` of the Emscripten SDK, with only the parts this
  build needs. Nothing inside its files was changed. Missing licence texts were added in `licences/`. It says "2.0.7"
  about itself, but it is the release the SDK lists as 2.0.8. The full packages (use their `install` folder):
  - Mac: `https://storage.googleapis.com/webassembly/emscripten-releases-builds/mac/e4ed6c79f4db8b175d9bbe55869b697aba9bcf2a/wasm-binaries.tbz2`,
    SHA-256 `85f25c13eb11fe263cbb23c1ff12732da0d14b1fbc528d58b3fb4d61d60b8332`
  - Linux: `https://storage.googleapis.com/webassembly/emscripten-releases-builds/linux/e4ed6c79f4db8b175d9bbe55869b697aba9bcf2a/wasm-binaries.tbz2`,
    SHA-256 `96540a6110e079e9fa6c55c2e3ebc1f0a6a3f7fc63014b2cbfa84300c5f6ee4c`
- **Node.js:** the official packages, unchanged, also at `https://nodejs.org/dist/v12.18.1/`. Don't use a much newer
  version: with Node.js 26 the build stops ("cannot run C compiled programs"). We didn't try the versions in between.

### Two extra steps

The options come from `wasm-media-encoders-0.7.0/Makefile`. The script adds two things, because without them the result
depends on the computer:

1. **`--build` and `--host`** for LAME's `configure`. It picks options by the kind of computer. On a Mac with an Apple
   chip it would leave out `TAKEHIRO_IEEE754_HACK` and `USE_FAST_LOG`, which the shipped file has.
2. **The order of Emscripten's C library** (`order-libc.py` and `libc-order.txt`). Emscripten adds its files in the
   order the computer lists them, and the linker follows that order. We found this order by trying: it gives exactly the
   shipped file, but it need not be the order on the computer that first built it. It changes nothing inside the files.

## Change or replace LAME

You may change LAME, build it and use your own version, and you may reverse engineer Mycel to find mistakes in those
changes. Nothing in Mycel checks for a particular file.

1. Change the code in `lame/`, or put another LAME version there (it may need other build options).
2. Run `./rebuild-mp3.sh` as above. It says that the file is not the one Mycel ships. That is right.
3. Put your `mp3.wasm` in the site's `public/static/vendor/`, in place of the old one, and deploy the site.
   Keep the old file until yours works.
4. If you give people your version, for example by putting it on a site, you have the LGPL's duties for it too: offer
   your changed source, and say what you changed and when. Change the notice on `/third-party` and this download to match.

**What your file needs**, so that the rest of Mycel can use it:

- It imports only `env.emscripten_notify_memory_growth` and `wasi_snapshot_preview1.proc_exit`.
- It exports `memory`, `version`, `mime_type`, `enc_get_pcm`, `enc_get_out_buf`, `enc_free`, `free`, `malloc`,
  `enc_init`, `enc_encode`, `enc_flush` and `_initialize`, which work as in
  `wasm-media-encoders-0.7.0/src/wasm/lame/lame_enc.c`.
- `version()` returns `wasm-media-encoders-0.7.0` and `mime_type()` returns `audio/mpeg`. The wrapper
  (`WasmMediaEncoder.min.js`) refuses other values. This is the wrapper's version, not LAME's: keep it when you change
  LAME. The script sets it.
- It makes 320 kbit/s MP3 with a constant bitrate.
- The sound starts 576 samples late, as it does with LAME 3.100. Mycel writes this number into every MP3. If your encoder
  needs another one, change `DELAY` in `public/static/upload-worker.js`.

**The self-test.** Before an upload, the engine can test both encoders with one second of sound (`selfTest()` in
`public/static/upload.js`). The shipped `mp3.wasm` must give exactly the expected bytes, because other bytes mean that
the browser has a problem. If `mp3.wasm` is another file, it may give other bytes. Then the test checks its MP3 instead:
44.1 kHz stereo, whole frames, the right length, and after decoding the same sound, as late as `DELAY` says. Your file
needs no registration, signature or new checksum. If that test doesn't suit your encoder, you may change it too: it is
`ownBuildWorks()` in `public/static/upload-worker.js`.

The engine's full test, `tools/upload_test/run.mjs`, compares uploads with the shipped encoder, so some of its checks may
fail with yours.

## Build the FLAC files

`libflacjs-5.6.0/Makefile` has the steps (`make min_libs`). It downloads FLAC 1.3.4 and libogg 1.3.6 from Xiph's servers:

- `flac-1.3.4.tar.xz`, SHA-256 `8ff0607e75a322dd7cd6ec48f4f225471404ae2730d0ea945127b1355155e737`
- `libogg-1.3.6.tar.xz`, SHA-256 `5c8253428e181840cd20d41f3ca16557a9cc04bad4a3d04cce84808677fa1061`

The README of `libflacjs` 5.6.0 names Emscripten 1.39.19. We have not built these files again, so we have not confirmed
that. We found no LGPL code in the FLAC part: libFLAC and libogg have BSD licences (libFLAC's `md5.c` says it is in the
public domain), and the wrapper has the MIT licence. The notices for the parts from Emscripten are at `/third-party`.

## The licence of this download

Each folder keeps its own licence files: `lame/COPYING` (LGPL 2; one file, `gain_analysis.c`, says 2.1 or later),
`wasm-media-encoders-0.7.0/LICENSE` and `libflacjs-5.6.0/LICENSE` (both MIT). `lame/libmp3lame/fft.c` has only a personal note by its author, Ron Mayer, and no clear licence.
