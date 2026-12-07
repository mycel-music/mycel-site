"""Makes public/static/vendor/encoder-source.tar.gz, the source code that every site offers next to mp3.wasm.
   python3 -I make.py <lame checkout> <wasm-media-encoders checkout> <libflacjs npm package> <Emscripten 2.0.8's emscripten folder> [file to write]
The checkouts must be at the commits below. The same input always gives the same files in the same order and with the
same dates (only Python's own gzip may pack them a little differently). Downloads nothing. Run the result's
rebuild-mp3.sh afterwards, and change README.md when anything here changes."""
import gzip, hashlib, io, os, subprocess, sys, tarfile

LAME = '98db548e8e851defbba3184125ce10725355c332'
WME = '4a45333baadbab312d1cc0911151dfad23157c51'
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
TOP = 'mycel-encoder-source/'
ENV = {**os.environ, 'GIT_NO_LAZY_FETCH': '1'}   # never download what a partial checkout left out
files = {}   # name in the archive: (bytes, may be run)


def git(folder, *args):
    return subprocess.run(['git', '-C', folder, *args], check=True, capture_output=True, env=ENV).stdout


def checkout(folder, commit, name, left_out=()):
    if git(folder, 'rev-parse', 'HEAD').decode().strip() != commit:
        sys.exit(f'{folder} is not at {commit}')
    for row in git(folder, 'ls-tree', '-r', '-z', 'HEAD').decode().split('\0')[:-1]:
        (mode, kind, blob), path = row.split('\t')[0].split(), row.split('\t')[1]
        if kind != 'blob' or path.startswith(tuple(left_out)):
            continue
        data = open(os.path.join(folder, path), 'rb').read()
        if hashlib.sha1(b'blob %d\0' % len(data) + data).hexdigest() != blob:
            sys.exit(f'{path} in {folder} is not the file in the commit')
        files[f'{name}/{path}'] = (data, mode == '100755')


def package(folder, name, parts):
    for part in parts:
        top = os.path.join(folder, part)
        found = [top] if os.path.isfile(top) else [os.path.join(d, f) for d, _, fs in os.walk(top) for f in fs]
        if not found:
            sys.exit(f'{top} is missing')
        for path in found:
            files[f'{name}/{os.path.relpath(path, folder)}'] = (open(path, 'rb').read(), False)


lame, wme, flac, emscripten = sys.argv[1:5]
out = sys.argv[5] if len(sys.argv) > 5 else os.path.join(ROOT, 'public/static/vendor/encoder-source.tar.gz')
checkout(lame, LAME, 'lame')
checkout(wme, WME, 'wasm-media-encoders-0.7.0', ('.yarn/', 'src/__tests__/', '.devcontainer/corepack.tgz'))
package(flac, 'libflacjs-5.6.0', ['Makefile', 'libflac_pre.js', 'libflac_post.js', 'LICENSE', 'CONTRIBUTORS', 'README.md',
                                  'CHANGELOG.md', 'package.json', 'index.js', 'index.d.ts', 'src', 'tools', '.editorconfig'])
package(emscripten, 'emscripten-2.0.8', ['LICENSE', 'AUTHORS'])
for name in ('README.md', 'rebuild-mp3.sh', 'order-libc.py', 'libc-order.txt'):
    files[name] = (open(os.path.join(HERE, name), 'rb').read(), name.endswith('.sh'))

plain = io.BytesIO()
with tarfile.open(fileobj=plain, mode='w', format=tarfile.PAX_FORMAT) as tar:
    for name in sorted(files):
        data, run = files[name]
        info = tarfile.TarInfo(TOP + name)
        info.size, info.mode, info.mtime = len(data), 0o755 if run else 0o644, 1600000000
        tar.addfile(info, io.BytesIO(data))
with open(out, 'wb') as f:
    f.write(gzip.compress(plain.getvalue(), 9, mtime=0))
print(f'{out}: {len(files)} files, {os.path.getsize(out):,} bytes, SHA-256 {hashlib.sha256(open(out, "rb").read()).hexdigest()}')
