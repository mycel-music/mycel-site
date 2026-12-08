#!/usr/bin/env python3
"""mycel — put your bounces from synced folders (Dropbox, iCloud, any folder) on your Mycel site.

    python3 tools/mycel.py setup                  save the site address, sync token, folders (once)
    python3 tools/mycel.py sync --dry-run         show what would be uploaded
    python3 tools/mycel.py sync [FOLDER ...]      upload new and changed tracks
    python3 tools/mycel.py watch [--every 10]     keep syncing every N minutes
    python3 tools/mycel.py import LIST [--dry-run]  upload the finished releases listed in a JSON file
    python3 tools/mycel.py brand FOLDER           upload icons and link preview (from tools/icons.py); --qr FOLDER for sticker files
    python3 tools/mycel.py backup                 save everything the site stores (not the audio) as JSON

For every audio file it finds, it makes one lossless FLAC (for WAV/AIFF/FLAC sources) and one MP3 320 with ffmpeg,
plus the waveform, uploads them to the site, and adds the track to a private playlist named after its folder.
A new bounce with the same file name replaces the audio of the existing track and keeps everything you edited online.

Needs python3 and ffmpeg. Nothing else.
"""
import argparse, array, getpass, hashlib, json, os, re, secrets, shutil, subprocess, sys, tempfile, time, urllib.error, urllib.parse, urllib.request, zipfile, zlib
from pathlib import Path

CONFIG = Path(os.environ.get('MYCEL_CONFIG') or Path.home() / '.config' / 'mycel' / 'config.json')
DEFAULT_FOLDERS = ['~/Dropbox/Bounces']  # finished releases go in with `import`
AUDIO = {'.wav', '.wave', '.aif', '.aiff', '.flac', '.mp3', '.m4a'}
LOSSLESS_EXT = {'.wav', '.wave', '.aif', '.aiff', '.flac'}
MIN_SECONDS = 45          # shorter files (loops, one-shots) are skipped
SETTLE_SECONDS = 120      # leave files alone while a sync client may still be writing them
PART = 16 * 1024 * 1024   # upload piece size; Cloudflare needs equal pieces
SINGLE_MAX = int(os.environ.get('MYCEL_SINGLE_MAX') or 90 * 1024 * 1024)


def say(*a):
    print(*a, flush=True)


# ---------------------------------------------------------------- config

def load_config():
    if not CONFIG.is_file():
        sys.exit('Run `python3 tools/mycel.py setup` first.')
    return json.loads(CONFIG.read_text())


def setup():
    cfg = json.loads(CONFIG.read_text()) if CONFIG.is_file() else {}
    site = input(f"Site address [{cfg.get('site', 'https://music.example.com')}]: ").strip() or cfg.get('site', '')
    token = getpass.getpass('Sync key (from your site: Admin → Set-up → Password & sync key; Enter keeps the saved one): ').strip() or cfg.get('token', '')
    folders = cfg.get('folders') or DEFAULT_FOLDERS
    say('Folders to sync (one per line, empty line to keep):')
    for f in folders:
        say('  ' + f)
    new = []
    while True:
        line = input('> ').strip()
        if not line:
            break
        new.append(line)
    cfg.update(site=site.rstrip('/'), token=token, folders=new or folders)
    CONFIG.parent.mkdir(parents=True, exist_ok=True)
    CONFIG.write_text(json.dumps(cfg, indent=2))
    CONFIG.chmod(0o600)
    say(f'Saved {CONFIG}')


# ---------------------------------------------------------------- site api

class Site:
    def __init__(self, cfg):
        self.base, self.token = cfg['site'], cfg['token']
        self._artist = cfg.get('artist')

    def artist(self):
        """the artist's name as the site shows it: the default artist tag for files that have none"""
        if not self._artist:
            self._artist = self.call('GET', '/api/site')['settings']['artist']
        return self._artist

    def call(self, method, path, body=None, data=None, headers=None, length=None):
        # Cloudflare blocks Python's default 'Python-urllib' user agent (error 1010), so name the tool
        h = {'Authorization': 'Bearer ' + self.token, 'User-Agent': 'mycel-sync/1.0', **(headers or {})}
        if body is not None:
            data, h['Content-Type'] = json.dumps(body).encode(), 'application/json'
        if length is not None:
            h['Content-Length'] = str(length)
        r = urllib.request.Request(self.base + path, data=data, method=method, headers=h)
        for attempt in range(4):
            try:
                with urllib.request.urlopen(r, timeout=600) as resp:
                    return json.loads(resp.read() or b'{}')
            except urllib.error.HTTPError as e:
                msg = e.read()[:300].decode(errors='replace')
                if e.code < 500 or attempt == 3:
                    raise SystemExit(f'{method} {path}: {e.code} {msg}')
            except (urllib.error.URLError, TimeoutError) as e:
                if attempt == 3:
                    raise SystemExit(f'{method} {path}: {e}')
            if hasattr(data, 'seek'):
                data.seek(0)
            time.sleep(2 ** attempt)

    def fetch(self, path, dest):
        r = urllib.request.Request(self.base + path, headers={'Authorization': 'Bearer ' + self.token, 'User-Agent': 'mycel-sync/1.0'})
        with urllib.request.urlopen(r, timeout=600) as resp, open(dest, 'wb') as f:
            shutil.copyfileobj(resp, f)

    def upload(self, key, path, ctype):
        size = path.stat().st_size
        if size <= SINGLE_MAX:
            with open(path, 'rb') as f:
                return self.call('PUT', '/api/tool/put?key=' + urllib.parse.quote(key), data=f, headers={'Content-Type': ctype}, length=size)
        q = '?key=' + urllib.parse.quote(key)
        uid = self.call('POST', '/api/tool/mpu/create' + q, body={})['uploadId']
        parts = []
        try:
            with open(path, 'rb') as f:
                n = 1
                while chunk := f.read(PART):
                    parts.append(self.call('PUT', f'/api/tool/mpu/part{q}&uploadId={urllib.parse.quote(uid)}&n={n}', data=chunk, length=len(chunk)))
                    n += 1
            self.call('POST', f'/api/tool/mpu/complete{q}&uploadId={urllib.parse.quote(uid)}', body={'parts': parts})
        except BaseException:
            try:
                self.call('POST', f'/api/tool/mpu/abort{q}&uploadId={urllib.parse.quote(uid)}', body={})
            except BaseException:
                pass
            raise




# ---------------------------------------------------------------- audio

def ffmpeg(*args, ok=(0,)):
    p = subprocess.run(['ffmpeg', '-hide_banner', '-nostdin', *map(str, args)], capture_output=True)
    if p.returncode not in ok:
        raise RuntimeError(p.stderr.decode(errors='replace')[-1500:])
    return p.stdout, p.stderr.decode(errors='replace')


def probe(src):
    _, err = ffmpeg('-i', src, ok=(0, 1))
    head = err.split('Stream mapping:')[0].split('Output #')[0]
    tags, in_meta = {}, False
    for line in head.splitlines():
        if line.startswith('  Metadata:'):
            in_meta = True
            continue
        m = re.match(r'^    (\S[^:]*?)\s*: (.*)$', line)
        if in_meta and m:
            tags.setdefault(m.group(1).strip().lower(), m.group(2).strip())
        elif not line.startswith('     '):
            in_meta = False
    a = re.search(r'Stream #0:\d+.*?: Audio: (\w+).*?, (\d+) Hz, [^,]+, (\w+)(?: \((\d+) bit\))?', head)
    if not a:
        return None
    codec, rate, fmt, bits = a.groups()
    if bits:
        bits = int(bits)
    elif codec.startswith('pcm_') and re.search(r'\d+', codec):
        bits = int(re.search(r'\d+', codec).group())
    else:
        bits = 16 if fmt.startswith('s16') else 24
    d = re.search(r'Duration: (\d+):(\d+):([\d.]+)', head)
    return {'tags': tags, 'codec': codec, 'rate': int(rate), 'bits': bits, 'float': codec.startswith('pcm_f') or fmt.startswith('flt'),
            'pic': '(attached pic)' in head, 'duration': int(d.group(1)) * 3600 + int(d.group(2)) * 60 + float(d.group(3)) if d else 0,
            'lossless': codec in ('flac', 'alac') or codec.startswith('pcm_')}


def crc_of(path):
    c = 0
    with open(path, 'rb') as f:
        while b := f.read(1 << 20):
            c = zlib.crc32(b, c)
    return c & 0xffffffff


def fingerprint(path):
    """What a file is recognised by: its size, a hash of its first and last megabyte, and a checksum of the whole file.
    The checksum is what tells apart files of equal length that begin and end alike (stems of one track, with silence
    at both ends). The same as fingerprint() in public/static/upload.js."""
    st = path.stat()
    h = hashlib.sha1()
    with open(path, 'rb') as f:
        h.update(f.read(1 << 20))
        if st.st_size > 2 << 20:
            f.seek(-(1 << 20), 2)
            h.update(f.read())
    return f'{st.st_size}-{h.hexdigest()[:16]}-{crc_of(path):08x}'


def short_print(fp):
    """A fingerprint as it was before the whole-file checksum: sites still hold these for files uploaded earlier."""
    return '-'.join(fp.split('-')[:2])


def same_file(stored, fp):
    """Is the stored fingerprint this file's? An earlier, short one counts when size and both ends match."""
    return bool(stored) and stored in (fp, short_print(fp))


def among(fp, prints):
    """Is this file's fingerprint, in today's form or the earlier one, in a set (or dict) of stored ones?"""
    return fp in prints or short_print(fp) in prints


def nice_title(path, tags):
    if tags.get('title'):
        return tags['title']
    return re.sub(r'\s+', ' ', re.sub(r'[_]+', ' ', path.stem)).strip() or 'Untitled'


def folder_name(path, root):
    d = path.parent if path.parent != root else root
    return re.sub(r'\s+', ' ', d.name.strip('_ ').replace('_', ' ')) or 'Inbox'


def process(src, info, d, artist):
    """→ dict of produced files + metadata."""
    tags = info['tags']
    out = {'mp3': Path(d, 'a.mp3')}
    meta = []
    for k, v in (('title', nice_title(src, tags)), ('artist', tags.get('artist') or artist), ('TBPM', tags.get('tbpm') or tags.get('bpm')),
                 ('TKEY', tags.get('initialkey') or tags.get('tkey')), ('TSRC', tags.get('isrc') or tags.get('tsrc'))):
        if v:
            meta += ['-metadata', f'{k}={v}']
    args = ['-y', '-i', src]
    if info['lossless']:
        out['flac'] = Path(d, 'a.flac')
        flac_meta = [x.replace('TBPM=', 'BPM=').replace('TKEY=', 'INITIALKEY=').replace('TSRC=', 'ISRC=') for x in meta]
        fmt = ['-sample_fmt', 's16'] if info['bits'] <= 16 and not info['float'] else ['-sample_fmt', 's32', '-bits_per_raw_sample', '24']
        args += ['-map', '0:a:0', '-map_metadata', '-1', *flac_meta, '-c:a', 'flac', *fmt, '-compression_level', '8', out['flac']]
    if src.suffix.lower() == '.mp3':
        shutil.copyfile(src, out['mp3'])  # already MP3: keep it as it is
    else:
        pic = ['-map', '0:v:0', '-c:v', 'copy', '-disposition:v:0', 'attached_pic'] if info['pic'] else []
        args += ['-map', '0:a:0', *pic, '-map_metadata', '-1', *meta, '-c:a', 'libmp3lame', '-b:a', '320k', '-id3v2_version', '3', out['mp3']]
    args += ['-map', '0:a:0', '-ac', '1', '-ar', '4000', '-f', 's16le', 'pipe:1']
    raw, _ = ffmpeg(*args)
    a = array.array('h')
    a.frombytes(raw[:len(raw) // 2 * 2])
    per = max(1, len(a) // 600)
    peaks = [max(max(s), -min(s)) for s in (a[i:i + per] for i in range(0, len(a), per))][:600] if a else []
    top = max(peaks or [1]) or 1
    out['peaks'] = [round(v * 100 / top) for v in peaks]
    out['duration'] = len(a) / 4000
    if info['pic']:
        try:
            ffmpeg('-y', '-i', src, '-an', '-map', '0:v:0', '-frames:v', '1', '-c:v', 'mjpeg', Path(d, 'p.jpg'))
            for suffix, px in (('', 1400), ('_s', 480)):
                ffmpeg('-y', '-i', Path(d, 'p.jpg'), '-frames:v', '1', '-vf', f'scale={px}:{px}:force_original_aspect_ratio=decrease',
                       '-q:v', '3', Path(d, f'c{suffix}.jpg'))
            out['cover'] = True
        except RuntimeError:
            pass
    return out


# ---------------------------------------------------------------- sync

def scan(folders):
    for root in folders:
        root = Path(os.path.expanduser(root))
        if not root.is_dir():
            say(f'  (folder not found: {root})')
            continue
        for dirpath, dirnames, files in os.walk(root):
            dirnames[:] = sorted(n for n in dirnames if not (n.lower() in ('samples', 'backup', 'ableton project info')
                                                             or 'stem' in n.lower() or n.startswith('.')))
            for f in sorted(files):
                p = Path(dirpath, f)
                if p.suffix.lower() in AUDIO and not f.startswith('.'):
                    yield root, p


def push(site, p, rel, fp, old, state, folder=None, release=None, title=None, artist=None, stage=None):
    """Convert one file, upload FLAC + MP3 (+ cover) and register it. Returns False if it was skipped."""
    info = probe(p)
    if not info or info['duration'] < MIN_SECONDS:
        state[fp] = 'skipped: no audio' if not info else f"skipped: only {info['duration']:.0f}s"
        say('  ' + state[fp])
        return False
    tid = old['id'] if old else secrets.token_urlsafe(6)
    tags = dict(info['tags'])
    if title:
        tags['title'] = title
    if artist:
        tags['artist'] = artist
    info['tags'] = tags
    with tempfile.TemporaryDirectory() as d:
        try:
            out = process(p, info, d, site.artist())
        except RuntimeError as e:
            state[fp] = 'skipped: ffmpeg failed'
            say('  could not convert:', str(e).splitlines()[-1] if str(e) else e)
            return False
        body = {'id': tid, 'path': rel, 'fingerprint': fp, 'folder': folder, 'release': release, 'title': nice_title(p, tags), 'stage': stage,
                'artist': tags.get('artist'), 'remixer': tags.get('remixer') or tags.get('tpe4'), 'bpm': tags.get('tbpm') or tags.get('bpm'), 'key': tags.get('initialkey') or tags.get('tkey'),
                'isrc': tags.get('isrc') or tags.get('tsrc'), 'year': (tags.get('date') or '')[:4] or None, 'genre': tags.get('genre'),
                'lyrics': tags.get('lyrics'), 'duration': out['duration'], 'src_ext': p.suffix.lower().lstrip('.').replace('wave', 'wav'),
                'codec': info['codec'], 'bits': 24 if info['float'] or info['bits'] > 24 else info['bits'], 'rate': info['rate'], 'peaks': out['peaks']}
        for fmt, ctype in (('flac', 'audio/flac'), ('mp3', 'audio/mpeg')):
            if fmt in out:
                size = out[fmt].stat().st_size
                say(f'  uploading {fmt.upper()} ({size / 1e6:.1f} MB)')
                site.upload(f'audio/{tid}.{fmt}', out[fmt], ctype)
                body[f'{fmt}_crc'] = crc_of(out[fmt])
        if out.get('cover'):
            name = secrets.token_urlsafe(8)
            for suffix in ('', '_s'):
                site.upload(f'covers/{name}{suffix}.jpg', Path(d, f'c{suffix}.jpg'), 'image/jpeg')
            body['cover'] = name
        r = site.call('POST', '/api/tool/track', body=body)
        where = release or folder
        say(f"  {'replaced the audio' if r.get('updated') else 'added' + (' to “' + where + '”' if where else '')}  ({out['duration'] / 60:.1f} min)")
    return True


def working_title(path):
    """'05_InitiationReset_160BPM_OZONE.wav' → 'Initiation Reset'. Only used for a track's first upload; rename it on the site."""
    words = re.sub(r'^\d{1,3}[\s_.-]+', '', path.stem)
    words = re.sub(r'(Mix)?LivePrep', ' ', words)
    words = re.sub(r'([a-z])(v\d+)([a-z]*)', r'\1 \2 \3', words)
    words = re.sub(r'([a-z])([A-Z])', r'\1 \2', words.replace('_', ' '))
    drop = re.compile(r'^(ozone\w*|mix|mixliveprep|liveprep|master|mstr|wip\d*|v\d+|\d{6}|\d+(\.\d+)?(bpm\w*|mix))$', re.I)
    kept = [w for w in words.split() if not drop.match(w)]
    return ' '.join(kept).replace(' 3-4', ' (3/4)').replace(' 5-4', ' (5/4)').strip() or path.stem


def album_jobs(cfg, by_path, state, gone=frozenset()):
    """Album folders: each numbered file (01_…, 02 …) is one track slot on a release. A newer file with the same number
    replaces that track's audio — whatever it is called — and keeps its title, badge and place on the site."""
    jobs = []
    for alb in cfg.get('albums', []):
        root = Path(os.path.expanduser(alb['path']))
        if not root.is_dir():
            say(f"  (album folder not found: {root})")
            continue
        slots = {}
        for p in root.iterdir():
            m = re.match(r'^(\d{1,3})[\s_.-]', p.name)
            if m and p.is_file() and p.suffix.lower() in AUDIO:
                n = int(m.group(1))
                if n not in slots or p.stat().st_mtime > slots[n].stat().st_mtime:
                    slots[n] = p
        for n, p in sorted(slots.items()):
            if time.time() - p.stat().st_mtime < SETTLE_SECONDS:
                continue
            key = f"{alb['release']}#{n:02d}"
            fp = fingerprint(p)
            old = by_path.get(key)
            if (old and same_file(old['fingerprint'], fp) and old['mp3_size']) or among(fp, state) or key in gone or among(fp, gone):
                continue
            stage = (alb.get('stages') or {}).get(str(n), alb.get('stage'))
            jobs.append({'p': p, 'rel': key, 'fp': fp, 'old': old, 'release': alb['release'], 'title': working_title(p), 'stage': stage})
    return jobs


def state_io():
    f = CONFIG.with_name('state.json')
    return f, (json.loads(f.read_text()) if f.is_file() else {})


def sync(cfg, folders, dry):
    site = Site(cfg)
    state_file, state = state_io()
    known = site.call('GET', '/api/tool/known')
    gone = [k for k in known if k.get('removed')]          # deleted on the site: never upload these again
    known = [k for k in known if not k.get('removed')]
    by_path = {k['path']: k for k in known}
    prints = {k['fingerprint'] for k in known if k['mp3_size']} | {g['fingerprint'] for g in gone if g['fingerprint']}
    gone_paths = {g['path'] for g in gone if g['path']}
    todo, total = [], 0
    for root, p in scan(folders or cfg['folders']):
        if time.time() - p.stat().st_mtime < SETTLE_SECONDS:
            continue
        rel = f'{root.name}/{p.relative_to(root)}'
        if rel in gone_paths:
            continue
        fp = fingerprint(p)
        if among(fp, prints) or among(fp, state):
            continue
        todo.append((root, p, rel, fp, by_path.get(rel)))
        total += p.stat().st_size
    albums = album_jobs(cfg, by_path, state, gone_paths | {g['fingerprint'] for g in gone if g['fingerprint']})
    if not todo and not albums:
        return say('Nothing new.')
    total += sum(j['p'].stat().st_size for j in albums)
    say(f'{len(todo) + len(albums)} new or changed file(s), {total / 1e9:.2f} GB of source audio:')
    for _, p, rel, _, old in todo:
        say(f"  {'update' if old else 'new   '}  {rel}")
    for j in albums:
        say(f"  {'replace' if j['old'] else 'new    '}  {j['rel']}  ← {j['p'].name}" + ('' if j['old'] else f"  “{j['title']}” [{j['stage'] or 'no badge'}]"))
    if dry:
        return say('(dry run — nothing uploaded)')
    n = len(todo) + len(albums)
    for i, (root, p, rel, fp, old) in enumerate(todo, 1):
        say(f'[{i}/{n}] {rel}')
        push(site, p, rel, fp, old, state, folder=folder_name(p, root))
        state_file.write_text(json.dumps(state))
    for i, j in enumerate(albums, len(todo) + 1):
        say(f"[{i}/{n}] {j['rel']}  ← {j['p'].name}")
        push(site, j['p'], j['rel'], j['fp'], j['old'], state, release=j['release'], title=j['title'], stage=j['stage'])
        state_file.write_text(json.dumps(state))
    say('Done.')


def import_list(cfg, manifest, dry):
    """Upload a hand-picked list of masters onto release pages, in order. The list is JSON: {"base": folder,
    "groups": [{"release" or "folder": name, "files": ["path", {"file": "a.zip::inner.aif", "title": ..., "artist": ...}]}]}"""
    m = json.loads(Path(manifest).read_text())
    base = Path(os.path.expanduser(m.get('base', '~')))
    unzip_dir = CONFIG.parent / 'unzipped'
    site = Site(cfg)
    state_file, state = state_io()
    known = [k for k in site.call('GET', '/api/tool/known') if not k.get('removed')]   # import is deliberate: removed files may come back
    by_path = {k['path']: k for k in known}
    prints = {k['fingerprint'] for k in known if k['mp3_size']}
    jobs, total, missing = [], 0, []
    for g in m['groups']:
        for e in g['files']:
            e = {'file': e} if isinstance(e, str) else e
            rel = e['file']
            src, _, member = rel.partition('::')  # "archive.zip::folder/file.aif" reads one file out of a zip
            path = Path(os.path.expanduser(src)) if src.startswith(('~', '/')) else base / src
            if not path.is_file():
                missing.append(rel)
                continue
            if member:
                out = unzip_dir / Path(member).name
                if not out.is_file():
                    if not dry:
                        unzip_dir.mkdir(parents=True, exist_ok=True)
                        with zipfile.ZipFile(path) as z, z.open(member) as r, open(out, 'wb') as w:
                            shutil.copyfileobj(r, w)
                    size = zipfile.ZipFile(path).getinfo(member).file_size
                else:
                    size = out.stat().st_size
                path = out
            else:
                size = path.stat().st_size
            fp = fingerprint(path) if path.is_file() else None
            if fp and (among(fp, prints) or among(fp, state)):
                continue
            jobs.append((g, e, rel, path, fp))
            total += size
    for rel in missing:
        say(f'  missing: {rel}')
    if not jobs:
        return say('Everything in the list is already on the site.')
    say(f'{len(jobs)} file(s) to upload, {total / 1e9:.2f} GB of source audio (stored as FLAC + MP3, usually 60–80% of that).')
    last = None
    for g, e, rel, path, fp in jobs:
        where = g.get('release') or g.get('folder')
        if where != last:
            say(f'  → {where}')
            last = where
        say(f"      {e.get('artist') or site.artist()} — {e.get('title') or path.stem}")
    if dry:
        return say('(dry run — nothing uploaded)')
    for i, (g, e, rel, path, fp) in enumerate(jobs, 1):
        say(f'[{i}/{len(jobs)}] {rel}')
        push(site, path, rel, fp, by_path.get(rel), state, folder=g.get('folder'), release=g.get('release'),
             title=e.get('title'), artist=e.get('artist'))
        state_file.write_text(json.dumps(state))
    say('Done.')


BACKUP_DIR = '~/Documents/Site backups'   # or "backup_dir" in the config file


def backup(cfg, keep=12):
    """Save everything the site stores (releases, chat, notes, votes, stats, contacts, mailing list) as one JSON file
    in the backup folder. The audio is already on your laptop; this covers the rest. Keeps the newest `keep` files."""
    d = Path(os.path.expanduser(cfg.get('backup_dir', BACKUP_DIR)))
    d.mkdir(parents=True, exist_ok=True)
    data = Site(cfg).call('GET', '/api/admin/backup')
    f = d / f"site-{time.strftime('%Y-%m-%d')}.json"
    f.write_text(json.dumps(data, ensure_ascii=False))
    for old in sorted(d.glob('site-*.json'))[:-keep]:
        old.unlink()
    n = sum(len(v) for v in data['tables'].values())
    say(f'Backup: {n} rows → {f} ({f.stat().st_size // 1024} KB)')


UNITS = {
    'mycel-sync.service': '[Unit]\nDescription=Mycel site: upload new bounces\n\n[Service]\nType=oneshot\nExecStart={py} {tool} sync\n',
    'mycel-sync.timer': '[Unit]\nDescription=Mycel site: sync every 15 minutes\n\n[Timer]\nOnBootSec=5min\nOnUnitActiveSec=15min\n\n[Install]\nWantedBy=timers.target\n',
    'mycel-backup.service': '[Unit]\nDescription=Mycel site: weekly data backup\n\n[Service]\nType=oneshot\nExecStart={py} {tool} backup\n',
    'mycel-backup.timer': '[Unit]\nDescription=Mycel site: backup every week\n\n[Timer]\nOnCalendar=weekly\nPersistent=true\n\n[Install]\nWantedBy=timers.target\n',
}


def install_timers():
    """Run sync every 15 minutes and a backup every week in the background (systemd user timers; no sudo).
    Persistent=true catches up a missed weekly backup when the laptop was off."""
    d = Path.home() / '.config/systemd/user'
    d.mkdir(parents=True, exist_ok=True)
    for name, text in UNITS.items():
        (d / name).write_text(text.format(py=sys.executable, tool=Path(__file__).resolve()))
    subprocess.run(['systemctl', '--user', 'daemon-reload'], check=True)
    subprocess.run(['systemctl', '--user', 'enable', '--now', 'mycel-sync.timer', 'mycel-backup.timer'], check=True)
    say('Timers on. Check with: systemctl --user list-timers mycel-*   ·   logs: journalctl --user -u mycel-sync')


# ---------------------------------------------------------------- tags for sold downloads

def tag_release(cfg, slug, dry):
    """Write full tags and the cover into the stored FLAC and MP3 of every track of a release (audio untouched).
    No longer needed: the site puts fresh tags into every download by itself. Kept for a while."""
    say('Not needed any more: the site puts fresh tags and the cover into every download by itself, and Shop shows "Tags OK" on its own.')
    site = Site(cfg)
    p = site.call('GET', '/api/p/' + urllib.parse.quote(slug))
    tracks = [t for t in p['tracks'] if t['status'] == 'ready']
    year = (p.get('date') or '')[:4]
    say(f"{p['title']} — {len(tracks)} tracks, cover {'yes' if p.get('cover') else 'NO'}")
    with tempfile.TemporaryDirectory() as d:
        cover = None
        if p.get('cover'):
            cover = Path(d, 'cover.jpg')
            site.fetch(f"/media/c/{p['cover']}.jpg", cover)
        for n, t in enumerate(tracks, 1):
            artist = t.get('artist') or p.get('artist') or site.artist()
            tags = {'title': t['title'], 'artist': artist, 'album': p['title'], 'album_artist': p.get('artist') or site.artist(),
                    'track': f'{n}/{len(tracks)}', 'date': t.get('year') or year, 'genre': t.get('genre'), 'comment': p.get('credit')}
            say(f"  {n:02d} {artist} - {t['title']}" + ('' if not dry else '  ' + ' | '.join(f'{k}={v}' for k, v in {**tags, 'remixer': t.get('remixer')}.items() if v)))
            if dry:
                continue
            crcs = {}
            for fmt in ('flac', 'mp3'):
                if fmt == 'flac' and 'flac' not in t['formats']:
                    continue
                src, out = Path(d, f'in.{fmt}'), Path(d, f'out.{fmt}')
                site.fetch(f"/dl/{t['id']}?p={urllib.parse.quote(slug)}&fmt={fmt}&as=retag", src)
                # remixer: ID3 frame TPE4 in the MP3 (what Traktor shows as Remixer), REMIXER in the FLAC
                extra = ({'LABEL': p.get('label'), 'ORGANIZATION': p.get('label'), 'CATALOGNUMBER': p.get('catno'), 'ISRC': t.get('isrc'), 'BPM': t.get('bpm'), 'INITIALKEY': t.get('key'), 'REMIXER': t.get('remixer')}
                         if fmt == 'flac' else {'publisher': p.get('label'), 'CATALOGNUMBER': p.get('catno'), 'TSRC': t.get('isrc'), 'TBPM': t.get('bpm'), 'TKEY': t.get('key'), 'TPE4': t.get('remixer')})
                meta = [x for k, v in {**tags, **extra}.items() if v for x in ('-metadata', f'{k}={v}')]
                pic = ['-i', cover] if cover else []
                maps = ['-map', '0:a:0'] + (['-map', '1:v:0', '-c:v', 'copy', '-disposition:v:0', 'attached_pic', '-metadata:s:v', 'title=Album cover', '-metadata:s:v', 'comment=Cover (front)'] if cover else [])
                ffmpeg('-y', '-i', src, *pic, *maps, '-map_metadata', '-1', *meta, '-c:a', 'copy', *(['-id3v2_version', '3'] if fmt == 'mp3' else []), out)
                site.upload(f"audio/{t['id']}.{fmt}", out, 'audio/flac' if fmt == 'flac' else 'audio/mpeg')
                crcs[fmt + '_crc'] = crc_of(out)
            site.call('POST', '/api/tool/retag', body={'id': t['id'], **crcs})
    if not dry:
        say('done — tags written into the stored files')


BRAND = {'favicon.svg': 'image/svg+xml', 'favicon.ico': 'image/x-icon', 'apple-touch-icon.png': 'image/png', 'icon-192.png': 'image/png',
         'icon-512.png': 'image/png', 'icon-maskable-512.png': 'image/png', 'og.png': 'image/png'}
QR_TYPES = {'.svg': 'image/svg+xml', '.pdf': 'application/pdf', '.png': 'image/png'}


def brand(cfg, folder, qr):
    """Upload the site's icons and link preview (made by tools/icons.py) and, with --qr, the QR sticker files.
    The site serves them from R2 brand/ instead of the neutral ones it ships with."""
    site, n = Site(cfg), 0
    if folder:
        d = Path(os.path.expanduser(folder))
        for name, ctype in BRAND.items():
            if (d / name).is_file():
                site.upload('brand/' + name, d / name, ctype)
                say('  ' + name)
                n += 1
    if qr:
        for f in sorted(Path(os.path.expanduser(qr)).iterdir()):
            if f.suffix.lower() in QR_TYPES and re.fullmatch(r'[\w.-]+', f.name):
                site.upload('brand/qr/' + f.name, f, QR_TYPES[f.suffix.lower()])
                say('  qr/' + f.name)
                n += 1
    say(f'{n} file(s) uploaded. Browsers keep icons for a while; a reload or a day later shows the new ones.')


def main():
    ap = argparse.ArgumentParser(description='Sync audio from your folders to your Mycel site.')
    sub = ap.add_subparsers(dest='cmd', required=True)
    sub.add_parser('setup')
    s = sub.add_parser('sync')
    s.add_argument('folders', nargs='*')
    s.add_argument('--dry-run', action='store_true')
    im = sub.add_parser('import')
    im.add_argument('list', help='the JSON list of releases and files')
    im.add_argument('--dry-run', action='store_true')
    w = sub.add_parser('watch')
    w.add_argument('--every', type=float, default=10, help='minutes between runs')
    tg = sub.add_parser('tag', help='(no longer needed: downloads get fresh tags by themselves) write tags into the stored files of a release')
    tg.add_argument('release', help='the address of the release, e.g. b-sides')
    tg.add_argument('--dry-run', action='store_true')
    sub.add_parser('backup', help='save the site data to the backup folder')
    br = sub.add_parser('brand', help='upload icons and link preview, and QR sticker files')
    br.add_argument('folder', nargs='?', help='the folder tools/icons.py wrote')
    br.add_argument('--qr', help='a folder with QR sticker files (SVG, PDF, PNG)')
    sub.add_parser('install-timers', help='sync every 15 min and back up weekly, in the background')
    a = ap.parse_args()
    if a.cmd == 'install-timers':
        return install_timers()
    if a.cmd == 'backup':
        return backup(load_config())
    if a.cmd == 'brand':
        return brand(load_config(), a.folder, a.qr)
    if not shutil.which('ffmpeg'):
        sys.exit('ffmpeg is needed: brew install ffmpeg (Mac) or sudo apt install ffmpeg (Linux)')
    if a.cmd == 'setup':
        return setup()
    cfg = load_config()
    if a.cmd == 'sync':
        return sync(cfg, a.folders, a.dry_run)
    if a.cmd == 'tag':
        return tag_release(cfg, a.release, a.dry_run)
    if a.cmd == 'import':
        return import_list(cfg, a.list, a.dry_run)
    while True:
        try:
            sync(cfg, [], False)
        except SystemExit as e:
            say('error:', e)
        time.sleep(a.every * 60)


if __name__ == '__main__':
    main()
