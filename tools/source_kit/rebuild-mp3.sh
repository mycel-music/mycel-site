#!/bin/bash
# Builds mp3.wasm from the source in this folder. README.md explains it.
#   ./rebuild-mp3.sh <Emscripten 2.0.8, its "install" or "upstream" folder> <node program> <new folder for the result>
# The steps and options are those of wasm-media-encoders-0.7.0/Makefile (wasm-prod, only mp3.wasm), plus two things
# that make the result the same on every computer: see "Two extra steps" in README.md.
set -euo pipefail
KIT=$(cd "$(dirname "$0")" && pwd)
EMS=$(cd "$1" && pwd)
NODE=$(cd "$(dirname "$2")" && pwd)/$(basename "$2")
mkdir "$3"
OUT=$(cd "$3" && pwd)
case "$KIT$EMS$NODE$OUT" in *[[:space:]\'\"]*) echo "Use folders whose names have no spaces or quotes."; exit 1;; esac

cat > "$OUT/em_config" <<CONFIG
LLVM_ROOT = '$EMS/bin'
BINARYEN_ROOT = '$EMS'
EMSCRIPTEN_ROOT = '$EMS/emscripten'
NODE_JS = '$NODE'
JS_ENGINES = [NODE_JS]
CACHE = '$OUT/cache'
CONFIG
export EM_CONFIG="$OUT/em_config" PATH="$EMS/emscripten:$PATH"

cp -R "$KIT/wasm-media-encoders-0.7.0" "$OUT/work"
L=src/wasm/lame/lame-src
mkdir -p "$OUT/work/$L"
cp -Rp "$KIT/lame/." "$OUT/work/$L/"
cd "$OUT/work"
mkdir -p $L/build src/wasm/build
( cd $L/build
  emconfigure ../configure CFLAGS="-DNDEBUG -DNO_STDIO -Oz -flto" LDFLAGS="-Oz -flto" \
    --prefix="$PWD" --disable-dependency-tracking --disable-shared --disable-gtktest \
    --disable-analyzer-hooks --disable-decoder --disable-frontend \
    --build=x86_64-pc-linux-gnu --host=x86_64-pc-linux-gnu
  emmake make -j8
  emmake make install )

link() {
  emcc $L/build/lib/libmp3lame.a src/wasm/lame/lame_enc.c -DNDEBUG \
    -DNODE_PACKAGE_VERSION=\"wasm-media-encoders-0.7.0\" -DMIME_TYPE='"audio/mpeg"' \
    -Oz -flto -Wl,--strip-all -I$L/build/include --no-entry \
    -s MALLOC=emmalloc -s ALLOW_MEMORY_GROWTH -s STANDALONE_WASM -s NO_SUPPORT_ERRNO \
    -o src/wasm/build/mp3_full.wasm
}
link   # the first time, so that Emscripten has made all its libraries
LIBC="$OUT/cache/wasm-lto/libc.a"
python3 -I "$KIT/order-libc.py" "$LIBC" "$KIT/libc-order.txt" "$OUT/libc-ordered.a"
"$EMS/bin/llvm-ranlib" "$OUT/libc-ordered.a"
cp "$OUT/libc-ordered.a" "$LIBC"
link
cmp "$OUT/libc-ordered.a" "$LIBC"   # Emscripten did not make its own again
"$EMS/bin/wasm-metadce" --graph-file src/wasm/minify_graph.json -o "$OUT/mp3.wasm" src/wasm/build/mp3_full.wasm > /dev/null

echo
python3 -I - "$OUT/mp3.wasm" <<'CHECK'
import hashlib, sys
got = hashlib.sha256(open(sys.argv[1], 'rb').read()).hexdigest()
print(sys.argv[1], got)
print('The same file as the one Mycel ships.' if got == '85e81719250b9a667b1258143f689dda70e3e57a7e7c29ab0b4cef65c8f6eb9a'
      else 'Not the same file as the one Mycel ships. That is right if you changed something.')
CHECK
