/* A made-up artist with real, playable music on a local test site: four releases (one with a cover like a photograph,
   one loud and badly cropped, one nearly empty, a single without a cover), a mix, a superfan release with locked tracks,
   a private release with a private link, dates, merch, a bio and the shop open in sandbox. The sound is made here with
   ffmpeg (chords, a few seconds to a minute), so nothing is fetched from anywhere.
   The names are invented. Used by looks.mjs; `SERVE=1 node tools/upload_test/looks.mjs` keeps such a site running. */
import { spawnSync } from 'node:child_process';
import { readFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

export const ARTIST = 'Spore Lantern', SHARE = 'demo-private-link-0001';
/* [slug, title, kind, visibility, date, price (cents) or null, cover style or null, notes, [title, seconds, track price]…] */
const RELEASES = [
  ['under-the-orchard', 'Under the Orchard', 'release', 'public', '2026-10', 800, 'photo', 'Recorded under the apple trees on two summer nights, with the windows open.',
    [['Windfall', 74, null], ['Cellar Stairs', 52, null], ['Moth Light', 66, null], ['Root Talk', 48, null], ['Orchard at Four', 81, null]]],
  ['damp-light', 'Damp Light', 'release', 'public', '2025-11', null, 'loud', 'Three pieces for a wet November.',
    [['Damp Light', 58, 150], ['Gutter Choir', 44, 150], ['Fog Lamp', 63, null]]],
  ['hyphae', 'Hyphae', 'release', 'public', '2025-03', null, null, 'A first recording from the cellar.', [['Hyphae', 55, null]]],
  ['nearly-nothing', 'Nearly Nothing', 'release', 'public', '2024-06', 500, 'bare', 'Quiet tapes, mostly hiss and one piano.',
    [['Hiss', 40, null], ['One Piano', 61, null]]],
  ['cellar-session', 'Cellar Session', 'mix', 'public', '2026-08', null, 'type', 'A live set from the cellar, one take.', [['Cellar Session', 95, null]]],
  ['night-walks', 'Night Walks', 'playlist', 'public', '2026-09', null, null, 'For walking home late.', [['Lamplighter', 45, null], ['Last Ferry', 50, null]]],
  ['spore-prints','Spore Prints', 'release', 'fan', '2026-12', null, 'loud', 'Sketches for superfans.', [['Print One', 42, null], ['Print Two', 38, null]]],
  ['greenhouse-demos', 'Greenhouse Demos', 'release', 'private', '2026-11', null, 'photo', 'Unfinished, for the people with the link.', [['Greenhouse', 47, null], ['Glass Roof', 51, null]]],
];
const COVERS = {   // ffmpeg filters, 1000 x 1000
  photo: "gradients=s=1000x1000:c0=0x526d7d:c1=0xffc880:c2=0x762d13:c3=0x142622:x0=0:y0=0:x1=0:y1=1000:nb_colors=4:seed=3,drawbox=x=560:y=300:w=110:h=110:color=0xfff8c4:t=fill,boxblur=2,noise=alls=10:all_seed=7",
  loud: "testsrc2=s=1600x1600,crop=1000:1000:430:170,hue=h=140:s=2.5,noise=alls=60:all_seed=7",
  bare: "color=c=0xd9d8cd:s=1000x1000,drawbox=x=495:y=540:w=10:h=10:color=0x272925:t=fill,noise=alls=8:all_seed=7",
  type: "color=c=0x153eeb:s=1000x1000,drawgrid=w=1000:h=190:t=70:color=0xe6fdff",
};
const ROOTS = [220, 196, 174.6, 207.7, 233.1, 164.8, 185, 246.9];

const ff = args => { const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], { encoding: 'utf8' }); if (r.status) throw new Error('ffmpeg: ' + r.stderr); };

export async function seedDemo(site, dir) {
  const tmp = join(dir, 'demo'); mkdirSync(tmp, { recursive: true });
  const auth = { authorization: 'Bearer ' + site.secrets.ADMIN_TOKEN };
  const put = async (key, file, type) => { const body = readFileSync(file);
    const r = await fetch(`${site.base}/api/tool/put?key=${encodeURIComponent(key)}`, { method: 'PUT', headers: { ...auth, 'content-type': type, 'content-length': String(body.length) }, body });
    if (!r.ok) throw new Error(`put ${key}: ${r.status} ${await r.text()}`); };
  const post = async (path, b) => { const r = await fetch(site.base + path, { method: 'POST', headers: { ...auth, 'X-Site': '1', 'content-type': 'application/json' }, body: JSON.stringify(b) });
    if (!r.ok) throw new Error(`${path}: ${r.status} ${await r.text()}`); return r.json(); };
  const now = Date.now() / 1000, q = s => `'${String(s).replace(/'/g, "''")}'`;
  site.sql(`INSERT INTO playlists(id, slug, title, kind, artist, date, notes, links, visibility, download, created, updated) VALUES ${RELEASES.map(([slug, title, kind, vis, date, , , notes], i) =>
    `(${q('pl-' + slug)}, ${q(slug)}, ${q(title)}, ${q(kind)}, ${q(ARTIST)}, ${q(date)}, ${q(notes)}, '[]', ${q(vis)}, 'off', ${now - i}, ${now - i})`).join(', ')}`);
  let k = 0;
  for (const [slug, , , , , price, style, , tracks] of RELEASES) {
    for (const [title, secs, tp] of tracks) {
      const id = 'demo' + String(++k).padStart(4, '0'), root = ROOTS[k % ROOTS.length], file = join(tmp, id + '.mp3');
      /* a chord that breathes, a pulse, a little noise: enough to hear that something plays, and a waveform with a shape */
      const expr = `(0.22*sin(2*PI*${root}*t)+0.16*sin(2*PI*${root * 1.25}*t)+0.13*sin(2*PI*${root * 1.5}*t)+0.08*sin(2*PI*${root * 2}*t))*(0.55+0.45*sin(2*PI*t/${(5 + k % 4).toFixed(1)}))*(0.7+0.3*lt(mod(t,0.5),0.08))`;
      ff(['-f', 'lavfi', '-i', `aevalsrc='${expr}':s=44100:d=${secs}`, '-ac', '2', '-b:a', '128k', file]);
      await put(`audio/${id}.mp3`, file, 'audio/mpeg');
      const peaks = Array.from({ length: 400 }, (_, i) => { const t = i / 400 * secs; return Math.round(30 + 60 * Math.abs(0.55 + 0.45 * Math.sin(2 * Math.PI * t / (5 + k % 4))) * (0.75 + 0.25 * Math.sin(i * 1.7))); });
      await post('/api/tool/track', { id, title, artist: ARTIST, duration: secs, peaks, codec: 'mp3', release: slug, path: `demo/${slug}/${title}.wav` });
      if (tp != null) site.sql(`UPDATE tracks SET sale=1, price=${tp} WHERE id=${q(id)}`);
    }
    if (price) site.sql(`UPDATE playlists SET price=${price} WHERE slug=${q(slug)}`);
    if (style) {
      const name = 'cv-' + slug.slice(0, 30), big = join(tmp, name + '.jpg'), small = join(tmp, name + '_s.jpg');
      ff(['-f', 'lavfi', '-i', COVERS[style], '-frames:v', '1', '-q:v', '4', big]);
      ff(['-i', big, '-vf', 'scale=480:480', '-q:v', '5', small]);
      await put(`covers/${name}.jpg`, big, 'image/jpeg'); await put(`covers/${name}_s.jpg`, small, 'image/jpeg');
      site.sql(`UPDATE playlists SET cover=${q(name)} WHERE slug=${q(slug)}`);
    }
  }
  /* fixed dates, so a picture taken today is the picture taken tomorrow: the coming ones far ahead, the past ones long gone */
  const day = d => new Date(Date.UTC(d >= 0 ? 2031 : 2021, 0, 1) + d * 864e5).toISOString().slice(0, 10);
  site.sql(`INSERT INTO shows(date, venue, city, url, note) VALUES (${q(day(12))}, 'The Boiler Room Cellar', 'Northhaven', '', 'with a choir'), (${q(day(40))}, 'Greenhouse Hall', 'Lindenford', '', ''),
    (${q(day(75))}, 'Old Pump House', 'Saltmere', '', 'seated'), (${q(day(-30))}, 'Moss Street Church', 'Northhaven', '', ''), (${q(day(-200))}, 'Ferry Shed', 'Kesterby', '', '');
    INSERT INTO merch(title, price, image, url) VALUES ('Under the Orchard on cassette', '12 €', NULL, ''), ('Spore shirt', '25 €', NULL, '');
    INSERT INTO shares(token, playlist_id, label, download, created) VALUES (${q(SHARE)}, 'pl-greenhouse-demos', 'For a friend', 0, ${now});`);
  await site.api('POST', '/api/admin/settings', { artist: ARTIST, tagline: 'Songs from cellars, greenhouses and stairwells',
    bio: 'Spore Lantern records in cellars, greenhouses and stairwells: a small organ, a tape machine and whatever the room adds. The songs grow slowly and are played live in the town where they were made that afternoon.',
    contact: 'hello@example.com', socials: [{ label: 'Newsletter', url: 'https://example.com/letters' }],
    shop: 'on', shop_env: 'sandbox', shop_track_price: '150' });
}
