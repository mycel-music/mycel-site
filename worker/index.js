/*
 * Mycel — Cloudflare Worker: an artist's site, its API, streaming and downloads.
 *
 * Every artist runs the same code. Everything about the artist lives in D1 settings (the admin's pages), R2
 * (music, covers, brand files under brand/) and the site's own wrangler.jsonc (names and IDs). A new site needs
 * no vars at all; these are read when they are there:
 *   ARTIST, TAGLINE   a first-run name and tagline (the local test site's); without them a site is "My music"
 *   SITE_URL          the one public address search engines should index; without it the setting site_url, which
 *                     fills itself the first time the site is opened through its own domain
 *   LEGACY_COOKIE     an older session cookie name to carry over, so nobody is signed out by a rename
 *
 *   D1 (env.DB)      releases, playlists, tracks, promo pool, feedback, gigs, merch, settings
 *   R2 (env.BUCKET)  audio/<id>.flac   lossless (only for lossless sources)
 *                    audio/<id>.mp3    MP3 320 — streamed by the player and offered as a download
 *                    covers/<name>.jpg, covers/<name>_s.jpg
 *   Secrets          ADMIN_PASSWORD (admin login): the only one a site needs. ADMIN_TOKEN (sync tool) and SECRET
 *                    (signs download grants) win when they are set; without them the site makes its own on its
 *                    first request and keeps them in D1 (table site_keys, see siteKeys())
 *
 * Audio is converted on the laptop by tools/mycel.py (ffmpeg); WAV/AIFF downloads are made in the visitor's
 * browser from the FLAC. The free plan allows 10 ms CPU and 50 D1/R2 calls per request, so every handler
 * does a handful of queries (batched where possible) and only pipes audio bytes, never touches them.
 */
import TEMPLATE from '../templates/index.html';
import { lookOf, lookCss, themeColors, sectionsOf, checkSetting, DESIGNS, keyOf, themeOf, sameTheme, presetOf, presetBody, MAX_THEMES, PRESET_BODY } from '../public/static/look.js';   // the page's look: one file for the Worker and the editor
import { PLACE_FIELDS, countryCode, placeOf } from '../public/static/places.js';   // where a mix was recorded: one file for the Worker and the page
import SEED from '../seed.json';
import UPDATES from '../updates.json';
import CODE_MARK from '../code-mark.json';   // a hash of what the build ships (tools/codemark.mjs), for PUB_CODE
import { EmailMessage } from 'cloudflare:email';

const enc = new TextEncoder();
/* The version of Mycel this code is: the newest entry of updates.json (B2). It is part of the files, not the commit:
   a site made with the Deploy button has a commit of its own, so its commit number says nothing about the version. */
const VERSION = UPDATES.versions[0];
/* What the build saw of this site (tools/update/deploy.mjs): its repository on GitHub, whether updates are on, paused,
   or last undone. Not set when the site runs with `wrangler dev` or was built before B2's step four. */
const STAMP = typeof MYCEL_STAMP === 'undefined' ? null : MYCEL_STAMP;   // eslint-disable-line no-undef
/* Modules: switched in Admin → Set-up → Features. Off hides the feature and closes its API; data stays.
   The shop has its own switch (off / only you / everyone) in Admin → Sell your music. */
const MODULES = {
  superfan: { label: 'Superfan pass', about: 'a 12-month pass that opens superfan releases', paths: /^\/api\/(shop\/pass|fan\/|admin\/fan\/)/ },
  team: { label: 'Team', about: 'team accounts with roles, sign-in links, playlists and sends', paths: /^\/api\/(team\/|admin\/(team|role|send)\b)/ },
  promo: { label: 'Promo pool', about: 'DJs, labels and press apply for promo links', paths: /^\/api\/(apply|request|admin\/contacts?)\b/ },
  chat: { label: 'Chat and notes', about: 'team chat and timed notes on private links, and the superfan chat', paths: /^\/api\/(thread|msg|fanchat)\b/ },
  qr: { label: 'QR stickers', about: 'count scans of printed stickers that point at /q', paths: /^\/api\/admin\/scans$/ },
};
const DEFAULTS = { artist: 'My music', tagline: '', aliases: '', genres: '', credit_name: '', credit_url: '', bio: '', contact: '', socials: '[]', donation_url: '', donation_note: '',
  legal_name: '', legal_address: '', legal_email: '', analytics_token: '', contact_name: '', turnstile_site_key: '',
  shop: 'off', shop_env: 'sandbox', shop_track_price: '', shop_tax_note: '', shop_home_buy: 'off', shop_lossless: 'extra', shop_cart: 'on', tip_after: '5', tip_title: '', tip_text: '', tip_amounts: '',   // the tip card's own words and amounts (in cents, '300,500,1000'); empty: the standard ones (TIP in app.js)
  fan_price: '', fan_text: '',
  look_preset: 'original', look_accent: 'ember', look_mine: '', look_back: 'none', look_back_v: '', look_type: 'swiss', look_order: '', look_hidden: '', look_dim: '14', look_tex: '', look_tokens: '', look_tex_a: '35', look_tex_s: '3', look_grid_w: '1', look_grid_s: '32', look_blur: '0', look_fade: '100', look_custom: '', look_themes: '', look_design: '', look_key: '', look_design_was: '', look_machine: '', look_paper: '', look_species: '', look_water: '', look_glow: '', look_flyer_note: '',   // Admin → Your page → Look (static/look.js)
  home_pick: '',   // “Picked for you” at the top of the home page (Admin → Sections): '' a different release on each visit, 'off' none, or one playlist's id
  keep_originals: 'off',   // Admin → Storage: what a browser upload keeps of a WAV or AIFF (on: the file itself too); the popup starts from it
  site_url: '',   // the main address (Admin → Set-up → Domain); fills itself, see ownAddress()
  /* the admin of a new site (B3): first_steps is a list of words: 'off' (put away), 'seen' (the welcome window was shown),
     and the steps that were skipped; adm_menu is how the list of admin pages is shown. A site that existed before these
     has 'off' (migration 8); the menu starts folded everywhere (migration 14) */
  first_steps: '', adm_menu: 'fold',
  intro: '', why: 'on',   // the text under the tagline (empty = the standard one), the /why page
  ...Object.fromEntries(Object.keys(MODULES).map(m => ['mod_' + m, 'on'])) };
let SITE = DEFAULTS;   // this site's settings, as last loaded (one Worker is one site)
const PUBLIC_SETTINGS = Object.keys(DEFAULTS);
/* The footer says "Made with Mycel" on every site. A site whose own config sets FOOTER_CREDIT to "editable" may put its
   own "Made by …" credit there instead (Profile → "Also you"); on every other site the two settings don't exist. */
const CREDIT_KEYS = ['credit_name', 'credit_url'];
const creditOn = env => env.FOOTER_CREDIT === 'editable';
const withCredit = (env, settings) => { if (creditOn(env)) settings.credit_editable = true; else for (const k of CREDIT_KEYS) delete settings[k]; return settings; };
const OWNER_SETTINGS = ['look_custom', 'look_themes', 'look_design_was', 'look_flyer_note', 'keep_originals', 'first_steps', 'adm_menu'];   // saved with the others, sent to the owner's browser only
const COOKIE = 'site_s';   // the session cookie
const P_FIELDS = ['title', 'slug', 'kind', 'artist', 'label', 'catno', 'date', 'notes', 'links', 'visibility', 'download', 'stems', 'soon', 'blurb', 'mood', 'tracklist', 'credit', ...PLACE_FIELDS];
const T_FIELDS = ['title', 'artist', 'remixer', 'bpm', 'key', 'isrc', 'year', 'genre', 'notes', 'lyrics', 'links', 'stage'];

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS settings(k TEXT PRIMARY KEY, v TEXT)`,
  `CREATE TABLE IF NOT EXISTS tracks(id TEXT PRIMARY KEY, title TEXT, artist TEXT, bpm TEXT, key TEXT, isrc TEXT, year TEXT, genre TEXT,
     notes TEXT, lyrics TEXT, links TEXT, duration REAL, src_ext TEXT, codec TEXT, lossless INT, bits INT, rate INT, peaks TEXT, cover TEXT,
     path TEXT, fingerprint TEXT, flac_size INT, flac_crc INT, mp3_size INT, mp3_crc INT, plays INT DEFAULT 0, created REAL, updated REAL)`,
  `CREATE TABLE IF NOT EXISTS playlists(id TEXT PRIMARY KEY, slug TEXT UNIQUE, title TEXT, kind TEXT, artist TEXT, label TEXT, catno TEXT,
     date TEXT, notes TEXT, cover TEXT, links TEXT, visibility TEXT, download TEXT, created REAL, updated REAL)`,
  `CREATE TABLE IF NOT EXISTS playlist_tracks(playlist_id TEXT, track_id TEXT, pos INT, PRIMARY KEY(playlist_id, track_id))`,
  `CREATE TABLE IF NOT EXISTS contacts(email TEXT PRIMARY KEY, name TEXT, role TEXT, status TEXT, note TEXT, created REAL)`,
  `CREATE TABLE IF NOT EXISTS feedback(id INTEGER PRIMARY KEY, playlist_id TEXT, track_id TEXT, email TEXT, name TEXT, text TEXT, created REAL)`,   // + at, share, who_kind, who_ref (migrations)
  `CREATE TABLE IF NOT EXISTS shares(token TEXT PRIMARY KEY, playlist_id TEXT, label TEXT, download INT, hits INT DEFAULT 0, created REAL)`,
  `CREATE TABLE IF NOT EXISTS shows(id INTEGER PRIMARY KEY, date TEXT, venue TEXT, city TEXT, url TEXT, note TEXT)`,
  `CREATE TABLE IF NOT EXISTS merch(id INTEGER PRIMARY KEY, title TEXT, price TEXT, image TEXT, url TEXT)`,
  `CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, created REAL)`,
  `CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, email TEXT UNIQUE, name TEXT, role TEXT, color TEXT, created REAL, last REAL)`,
  `CREATE TABLE IF NOT EXISTS user_access(user_id TEXT, playlist_id TEXT, PRIMARY KEY(user_id, playlist_id))`,
  `CREATE TABLE IF NOT EXISTS roles(name TEXT PRIMARY KEY, rights TEXT, created REAL)`,
  `CREATE TABLE IF NOT EXISTS removed(id INTEGER PRIMARY KEY, fingerprint TEXT, path TEXT, title TEXT, reason TEXT, removed REAL)`,
  `CREATE TABLE IF NOT EXISTS signins(token TEXT PRIMARY KEY, user_id TEXT, expires REAL)`,
  `CREATE TABLE IF NOT EXISTS downloads(id INTEGER PRIMARY KEY, track_id TEXT, playlist_id TEXT, email TEXT, fmt TEXT, via TEXT, created REAL)`,
  `CREATE TABLE IF NOT EXISTS listens(id TEXT PRIMARY KEY, playlist_id TEXT, track_id TEXT, share TEXT, seconds REAL, maxpos REAL, dur REAL,
     done INT, created REAL, updated REAL)`,
  `CREATE INDEX IF NOT EXISTS listens_pl ON listens(playlist_id, share)`,
  `CREATE TABLE IF NOT EXISTS votes(playlist_id TEXT, track_id TEXT, voter TEXT, v TEXT, updated REAL, PRIMARY KEY(playlist_id, track_id, voter))`,
  `CREATE INDEX IF NOT EXISTS pt_track ON playlist_tracks(track_id)`,
  `CREATE TABLE IF NOT EXISTS subscribers(email TEXT PRIMARY KEY, status TEXT, token TEXT, source TEXT, created REAL, confirmed REAL)`,
  `CREATE TABLE IF NOT EXISTS throttle(k TEXT, t REAL)`,
  `CREATE INDEX IF NOT EXISTS throttle_k ON throttle(k, t)`,
  `CREATE TABLE IF NOT EXISTS scans(day TEXT, tag TEXT, n INT, PRIMARY KEY(day, tag))`,
  `CREATE TABLE IF NOT EXISTS sends(id INTEGER PRIMARY KEY, user_id TEXT, playlist_id TEXT, track_id TEXT, note TEXT, created REAL, seen REAL, token TEXT)`,
  `CREATE TABLE IF NOT EXISTS supporters(playlist_id TEXT, email TEXT, name TEXT, text TEXT, fav TEXT, pic TEXT, created REAL, updated REAL, PRIMARY KEY(playlist_id, email))`,
  `CREATE TABLE IF NOT EXISTS fan_msgs(id INTEGER PRIMARY KEY, playlist_id TEXT, track_id TEXT, user_id TEXT, aud TEXT, text TEXT, created REAL, edited REAL)`,
  `CREATE INDEX IF NOT EXISTS fan_msgs_p ON fan_msgs(playlist_id, created)`,
  `CREATE TABLE IF NOT EXISTS share_devs(token TEXT, dev TEXT, first REAL, last REAL, PRIMARY KEY(token, dev))`,
  `CREATE TABLE IF NOT EXISTS orders(id INTEGER PRIMARY KEY, token TEXT UNIQUE, paypal_id TEXT, status TEXT, env TEXT, kind TEXT, playlist_id TEXT, track_id TEXT,
     title TEXT, tier TEXT, cents INT, currency TEXT, email TEXT, name TEXT, country TEXT, capture_id TEXT, dl TEXT, waiver REAL, created REAL, paid REAL, expires REAL)`,
  `CREATE TABLE IF NOT EXISTS media(id INTEGER PRIMARY KEY, kind TEXT, title TEXT, by TEXT, date TEXT, url TEXT, provider TEXT, embed TEXT,
     thumb TEXT, note TEXT, artist TEXT, created REAL)`,
];

class Err extends Error {
  constructor(code, msg) { super(msg); this.code = code; }
}

const now = () => Date.now() / 1000;
const nil = v => (v === undefined ? null : v);
const rid = (n = 6) => b64u(crypto.getRandomValues(new Uint8Array(n)));
function b64u(bytes) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
const slugify = s => (s || '').toLowerCase().replace(/ß/g, 'ss').replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'untitled';
const safeName = s => (s || '').replace(/[\\/:*?"<>|\x00-\x1f]+/g, ' ').trim().slice(0, 150) || 'track';
const disposition = name => `attachment; filename="${name.replace(/[^\x20-\x7e]/g, '_').replace(/"/g, "'")}"; filename*=UTF-8''${encodeURIComponent(name)}`;
const json = (o, code = 200, headers = {}) =>
  new Response(JSON.stringify(o), { status: code, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers } });
/* a link to store: https, http or mailto; one without a scheme gets https://, one with another scheme (javascript:) is dropped */
const cleanUrl = v => { const t = String(v ?? '').trim().slice(0, 1000); return !t ? '' : /^(https?:\/\/|mailto:)/i.test(t) ? t : /^[a-z][a-z0-9+.-]*:/i.test(t) ? '' : 'https://' + t.replace(/^\/+/, ''); };
const cleanLinks = v => JSON.stringify((Array.isArray(v) ? v : []).filter(l => l && cleanUrl(l.url))
  .map(l => ({ label: String(l.label || '').slice(0, 80), url: cleanUrl(l.url) })));
const formatsFor = t => (t.lossless && t.flac_size ? ['flac', 'wav', 'aiff', 'mp3'] : ['mp3']);
function normEmail(e) {
  e = String(e || '').trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e) || e.length > 200) throw new Err(400, 'That email address does not look right.');
  return e;
}

/* ---------------------------------------------------------------- crc32 (only for the small cover in zips) */
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(bytes) { let c = 0xffffffff; for (let i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

/* ---------------------------------------------------------------- request context */
/* your sessions carry a mark of the admin password they were made with (sessions.pw): a new password in Cloudflare ends
   them all. A session from before the mark gets it the first time it is used */
let PW_MARK = null;
async function pwMark(env) { const p = String(env.ADMIN_PASSWORD || ''); if (PW_MARK?.p !== p) PW_MARK = { p, v: (await sign(env, 'pw', p)).slice(0, 16) }; return PW_MARK.v; }
async function pwOk(c, tok, pw) {
  const v = await pwMark(c.env);
  if (pw == null) { c.ex.waitUntil(c.run('UPDATE sessions SET pw=? WHERE token=? AND pw IS NULL', v, tok).catch(() => {})); return true; }
  return pw === v;
}
class Ctx {
  constructor(req, env, ex) {
    this.req = req; this.env = env; this.ex = ex;
    this.url = new URL(req.url);
    this.q = this.url.searchParams;
    this.db = env.DB;
  }
  st(sql, ...a) { return this.db.prepare(sql).bind(...a.map(nil)); }
  async all(sql, ...a) { return (await this.st(sql, ...a).all()).results; }
  first(sql, ...a) { return this.st(sql, ...a).first(); }
  run(sql, ...a) { return this.st(sql, ...a).run(); }
  async batch(list) { return (await this.db.batch(list)).map(r => r.results); }
  async body() {
    if (this._body !== undefined) return this._body;
    const t = await this.req.text();
    if (t.length > 2e6) throw new Err(413, 'too large');
    try { this._body = t ? JSON.parse(t) : {}; } catch { throw new Err(400, 'bad json'); }
    if (!this._body || typeof this._body !== 'object') throw new Err(400, 'bad json');
    return this._body;
  }
  /* the session token: the current cookie, or one under the site's old name (LEGACY_COOKIE) that fetch() then renames */
  /* the Look editor's preview asks with X-Preview: 1 and is answered as a visitor (less, never more) */
  sess() { if (this.req.headers.get('x-preview') === '1') return null; return this.cookie(COOKIE) || (this.env.LEGACY_COOKIE && /^\w+$/.test(this.env.LEGACY_COOKIE) ? this.cookie(this.env.LEGACY_COOKIE) : null); }
  cookie(name) { const m = (this.req.headers.get('cookie') || '').match(new RegExp('(?:^|;\\s*)' + name + '=([\\w-]+)')); return m && m[1]; }
  /* who is signed in: the owner (admin password, or the sync tool's token) or a team member (email sign-in link) */
  async who() {
    if (this._who === undefined) {
      const tok = this.sess();
      const bearer = (this.req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
      let w = null;
      const key = bearer && (this.env.ADMIN_TOKEN || await syncKey(this.env));   // read fresh: a new key counts at once
      if (bearer && key && await same(bearer, key)) w = { owner: true };
      else if (tok) {
        let r = await this.first(`SELECT s.user_id, s.pw, u.id, u.name, u.nick, u.role, COALESCE((SELECT r.color FROM roles r WHERE r.name = u.role), u.color) AS color, u.email, u.fan_until, u.seen, u.seen_prev, u.visit_start FROM sessions s LEFT JOIN users u ON u.id = s.user_id
          WHERE s.token=? AND s.created>?`, tok, now() - 90 * 86400);
        if (r && !r.user_id && !await pwOk(this, tok, r.pw)) r = null;   // made with an admin password that has changed since
        if (r) w = !r.user_id ? { owner: true } : r.id ? { id: r.id, name: r.name, nick: r.nick, seen: r.seen, seen_prev: r.seen_prev, visit_start: r.visit_start, role: r.role, color: r.color, email: r.email, fan_until: r.fan_until || 0 } : null;
      }
      this._who = w;
    }
    return this._who;
  }
  async admin() { return !!(await this.who())?.owner; }
  async member() { const w = await this.who(); return w && !w.owner ? w : null; }
  /* a superfan pass that has not run out; says nothing about team rights */
  async fan() { const w = await this.who(); return !!(w && !w.owner && w.fan_until > now()); }
  async settings() {
    if (!this._settings) {
      const rows = this._ver != null && KEPT?.ver === this._ver ? KEPT.rows : await this.all('SELECT k, v FROM settings');
      if (this._ver != null) KEPT = { ver: this._ver, rows };
      SITE = this._settings = { ...DEFAULTS, artist: this.env.ARTIST || DEFAULTS.artist, tagline: this.env.TAGLINE || DEFAULTS.tagline, ...Object.fromEntries(rows.map(r => [r.k, r.v])) };
    }
    return this._settings;
  }
  /* the artist's name, for messages; fetch() loads the settings before any handler runs */
  get artist() { return this._settings?.artist || this.env.ARTIST || DEFAULTS.artist; }
  async on(mod) { return (await this.settings())['mod_' + mod] !== 'off'; }
}

async function same(a, b) {
  const [x, y] = await Promise.all([a, b].map(s => crypto.subtle.digest('SHA-256', enc.encode(String(s)))));
  return crypto.subtle.timingSafeEqual(x, y);
}

/* The site's own keys. A site set up with the button has one secret, the admin password. The other two are made here on
   the first request and kept in D1, in a table of their own that no page, setting or backup reads:
     secret   signs download grants and the stats address; never shown, never changed
     sync     the key of the laptop tool; shown in Admin → Set-up → Password, where a new one can be made
   A secret set in Cloudflare (SECRET, ADMIN_TOKEN) wins, and then nothing is made or read for it. */
let SECRET = '';   // this site's own signing secret, read once per start (see init())
const newKey = () => rid(32);
async function siteKeys(env) {
  const need = [!env.SECRET && 'secret', !env.ADMIN_TOKEN && 'sync'].filter(Boolean);
  if (!need.length) return;
  const read = async () => Object.fromEntries((await env.DB.prepare('SELECT k, v FROM site_keys').all()).results.map(r => [r.k, r.v]));
  let have = await read();
  if (need.some(k => !have[k])) {   // the first request; two at once: the first one's keys stay
    await env.DB.batch(need.map(k => env.DB.prepare('INSERT OR IGNORE INTO site_keys(k, v, created) VALUES(?, ?, ?)').bind(k, newKey(), now())));
    have = await read();
  }
  SECRET = have.secret || '';
}
const secretOf = env => { const s = env.SECRET || SECRET; if (!s) throw new Error('no signing secret'); return s; };
const syncKey = async env => (await env.DB.prepare("SELECT v FROM site_keys WHERE k='sync'").first())?.v || '';

async function sign(env, ...parts) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secretOf(env)), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, enc.encode(parts.join('|')))).slice(0, 40);
}

async function makeGrant(env, email, pid, via) {
  const payload = b64u(enc.encode(JSON.stringify([email, pid, via, Math.floor(now()) + 30 * 86400])));
  return payload + '.' + await sign(env, 'grant', payload);
}

async function readGrant(c, g, pid) {
  try {
    const [payload, sig] = g.split('.');
    if (!await same(sig, await sign(c.env, 'grant', payload))) return null;
    const [email, gpid, via, exp] = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/')));
    if (gpid !== pid || exp < now()) return null;
    if (via === 'promo') {
      const r = await c.first('SELECT status FROM contacts WHERE email=?', email);
      if (!r || r.status !== 'promo') return null;
    }
    return { email, via };
  } catch { return null; }
}

/* ---------------------------------------------------------------- setup: numbered migrations + first-run import of seed.json
   The database remembers the last migration it ran (settings k='schema'). On the first request after a deploy, the
   ones after it run in order, once. To change the schema, add a function at the end of MIGRATIONS and never edit
   or reorder one that has shipped: every site runs the same list, from wherever it is. */
const MIGRATIONS = [
  /* 1: the schema as it was before numbered migrations; every step checks first, so older databases catch up too */
  async env => {
    await env.DB.batch(SCHEMA.map(s => env.DB.prepare(s)));
    // columns added after the first deploy
    const cols = (await env.DB.prepare('PRAGMA table_info(tracks)').all()).results.map(r => r.name);
    const add = [['stage', 'TEXT'], ['audio_at', 'REAL'], ['sale', 'INT'], ['price', 'INT'], ['remixer', 'TEXT']].filter(([n]) => !cols.includes(n));
    if (add.length) await env.DB.batch(add.map(([n, t]) => env.DB.prepare(`ALTER TABLE tracks ADD COLUMN ${n} ${t}`)));
    const want = { roles: [['releases', 'TEXT']], sends: [['token', 'TEXT']], sessions: [['user_id', 'TEXT'], ['ua', 'TEXT']], users: [['fan_until', 'REAL'], ['nick', 'TEXT'], ['seen', 'REAL'], ['seen_prev', 'REAL'], ['visit_start', 'REAL']], orders: [['user_id', 'TEXT'], ['own', 'INT']], feedback: [['at', 'REAL'], ['share', 'TEXT'], ['edited', 'REAL']], shares: [['user_id', 'TEXT'], ['track_id', 'TEXT'], ['note', 'TEXT'], ['role', 'TEXT'], ['color', 'TEXT'], ['avatar', 'TEXT'], ['stems', 'INT'], ['expires', 'REAL'], ['created_by', 'TEXT']], playlists: [['owner', 'TEXT'], ['made_by', 'TEXT'], ['made_how', 'TEXT'], ['stems', 'TEXT'], ['soon', 'TEXT'], ['blurb', 'TEXT'], ['mood', 'TEXT'], ['tracklist', 'TEXT'], ['credit', 'TEXT'], ['price', 'INT'], ['tags_ok', 'INT']] };
    for (const [tbl, cs] of Object.entries(want)) {   // at: seconds into the track; share: which link wrote it; role/color/avatar: who that is
      const have = (await env.DB.prepare(`PRAGMA table_info(${tbl})`).all()).results.map(r => r.name);
      const add = cs.filter(([n]) => !have.includes(n));
      if (add.length) await env.DB.batch(add.map(([n, t]) => env.DB.prepare(`ALTER TABLE ${tbl} ADD COLUMN ${n} ${t}`)));
    }
    await env.DB.prepare("UPDATE playlists SET made_how='team', made_by=owner WHERE made_how IS NULL AND owner IS NOT NULL").run();
    if (!await env.DB.prepare("SELECT 1 FROM settings WHERE k='mig_trackpages'").first()) await foldTrackPages(env.DB);
    if (!await env.DB.prepare("SELECT 1 FROM settings WHERE k='mig_linkpeople'").first()) {   // once: links named like a team member belong to them
      const r = await env.DB.prepare(`UPDATE shares SET user_id = (SELECT u.id FROM users u WHERE LOWER(TRIM(u.name)) = LOWER(TRIM(shares.label)) AND u.role != 'superfan' LIMIT 1)
        WHERE user_id IS NULL AND EXISTS (SELECT 1 FROM users u WHERE LOWER(TRIM(u.name)) = LOWER(TRIM(shares.label)) AND u.role != 'superfan')`).run();
      await env.DB.prepare("INSERT OR REPLACE INTO settings(k, v) VALUES('mig_linkpeople', ?)").bind(String(r.meta?.changes ?? '')).run();
    }
    if (!(await env.DB.prepare('SELECT COUNT(*) AS n FROM roles').first()).n)   // a site with no roles yet gets the starting set, with the rights every member had
      await env.DB.batch(TEAM_ROLES.map(r => env.DB.prepare('INSERT OR IGNORE INTO roles(name, rights, created) VALUES(?,?,?)').bind(r, JSON.stringify(RIGHT_DEFAULT), now())));
  },
  /* 2: keep the name and tagline a site already shows (from ARTIST / TAGLINE), so they no longer depend on the vars */
  async env => {
    const keep = [['artist', env.ARTIST], ['tagline', env.TAGLINE]].filter(([, v]) => v);
    if (keep.length) await env.DB.batch(keep.map(([k, v]) => env.DB.prepare('INSERT OR IGNORE INTO settings(k, v) VALUES(?, ?)').bind(k, v)));
  },
  /* 3: requests from artists who want a Mycel site of their own (the form on /why); MYCEL_INVITE=on shows that form */
  async env => {
    await env.DB.prepare('CREATE TABLE IF NOT EXISTS mycel_leads(id INTEGER PRIMARY KEY, name TEXT, email TEXT, link TEXT, note TEXT, created REAL)').run();
    if (env.MYCEL_INVITE === 'on') await env.DB.prepare("INSERT OR IGNORE INTO settings(k, v) VALUES('mycel_invite', 'on')").run();
  },
  /* 4: a team member files what you sent them: read, archived, deleted (for them). What they opened before counts as read. */
  async env => {
    const have = (await env.DB.prepare('PRAGMA table_info(sends)').all()).results.map(r => r.name);
    const add = ['read', 'archived', 'gone'].filter(n => !have.includes(n));
    if (add.length) await env.DB.batch(add.map(n => env.DB.prepare(`ALTER TABLE sends ADD COLUMN ${n} REAL`)));
    await env.DB.prepare('UPDATE sends SET read = seen WHERE read IS NULL AND seen IS NOT NULL').run();
  },
  /* 5: tags at download (A5): where the audio starts in each stored file, the CRC-32 of the audio part alone, the FLAC's
     STREAMINFO, and each cover's CRC-32. Found once per file (see audioPart()), so a download never reads the audio. */
  async env => {
    const have = (await env.DB.prepare('PRAGMA table_info(tracks)').all()).results.map(r => r.name);
    const add = [['mp3_at', 'INT'], ['mp3_acrc', 'INT'], ['flac_at', 'INT'], ['flac_acrc', 'INT'], ['flac_info', 'TEXT']].filter(([n]) => !have.includes(n));
    if (add.length) await env.DB.batch(add.map(([n, t]) => env.DB.prepare(`ALTER TABLE tracks ADD COLUMN ${n} ${t}`)));
    await env.DB.prepare('CREATE TABLE IF NOT EXISTS cover_crc(name TEXT PRIMARY KEY, crc INT)').run();
  },
  /* 6: Keep my originals (A8): the uploaded WAV or AIFF, stored as it is in originals/<id>.<ext>. Its format, size and CRC-32,
     and as for the other files: where the part after the container's first 8 bytes starts (8, or -1: goes out as stored),
     the places of tag chunks it came with (renamed on the way out), and the CRC of that part as it goes out (see origPart()). */
  async env => {
    const have = (await env.DB.prepare('PRAGMA table_info(tracks)').all()).results.map(r => r.name);
    const add = [['orig_ext', 'TEXT'], ['orig_size', 'INT'], ['orig_crc', 'INT'], ['orig_at', 'INT'], ['orig_acrc', 'INT'], ['orig_old', 'TEXT']].filter(([n]) => !have.includes(n));
    if (add.length) await env.DB.batch(add.map(([n, t]) => env.DB.prepare(`ALTER TABLE tracks ADD COLUMN ${n} ${t}`)));
  },
  /* 7: the keys a site makes for itself (B1, see siteKeys()): apart from settings, so no page and no backup carries them */
  async env => {
    await env.DB.prepare('CREATE TABLE IF NOT EXISTS site_keys(k TEXT PRIMARY KEY, v TEXT, created REAL)').run();
  },
  /* 8: the first steps and the folded admin menu (B3a, B3c) are for new sites. A site that has answered a request before
     ('seeded' is written on the first one) keeps the admin it knows: no first steps unasked, every page open. */
  async env => {
    if (!await env.DB.prepare("SELECT 1 FROM settings WHERE k='seeded'").first()) return;
    await env.DB.batch([['first_steps', 'off'], ['adm_menu', 'open']].map(([k, v]) => env.DB.prepare('INSERT OR IGNORE INTO settings(k, v) VALUES(?, ?)').bind(k, v)));
  },
  /* 9: a role decides which releases its people open, and it counts at once (before, a role's releases were only
     copied to a person when they were added). scope: 'pick' = the releases in roles.releases, 'all' = every release
     that is not public; pub: what the role may do also holds on public releases; color: the role's colour, worn by
     its people. team_access is what a person can open: their own ticks (user_access) and what their role gives. */
  async env => {
    const have = (await env.DB.prepare('PRAGMA table_info(roles)').all()).results.map(r => r.name);
    const add = [['scope', 'TEXT'], ['pub', 'INT'], ['color', 'TEXT']].filter(([n]) => !have.includes(n));
    if (add.length) await env.DB.batch(add.map(([n, t]) => env.DB.prepare(`ALTER TABLE roles ADD COLUMN ${n} ${t}`)));
    await env.DB.prepare("UPDATE roles SET releases='[]' WHERE releases IS NULL OR NOT json_valid(releases)").run();
    const names = (await env.DB.prepare('SELECT name FROM roles WHERE color IS NULL ORDER BY created, name').all()).results.map(r => r.name);
    if (names.length) await env.DB.batch(names.map((n, i) => env.DB.prepare('UPDATE roles SET color=? WHERE name=?').bind(ROLE_COLORS[i % ROLE_COLORS.length], n)));
    await env.DB.batch([env.DB.prepare('DROP VIEW IF EXISTS team_access'), env.DB.prepare(TEAM_ACCESS)]);
  },
  /* 10: sound fingerprints (static/sound.js): per track and per measure, the 512 numbers as stored bytes (32-bit floats),
     how many 10 s windows the track has and how many of them were silent. A fingerprint belongs to the audio it was
     made from: new audio replaces or removes it (upTrack()). */
  async env => {
    await env.DB.prepare('CREATE TABLE IF NOT EXISTS sound(track_id TEXT NOT NULL, model TEXT NOT NULL, vec BLOB NOT NULL, windows INT, silent INT, made REAL, PRIMARY KEY(track_id, model))').run();
  },
  /* 11: where a mix was recorded (static/places.js): the party or night, the venue, its city and country, apart from
     `label`, which is a record label again. Before, Add music called `label` "Recorded at, or label" for a mix, so a
     mix that has one may hold a venue or a party there: place_ask marks those, and the mix's editor asks once which it
     is. Nothing is moved here; the site cannot know. */
  async env => {
    const have = (await env.DB.prepare('PRAGMA table_info(playlists)').all()).results.map(r => r.name);
    const add = [...PLACE_FIELDS.map(n => [n, 'TEXT']), ['place_ask', 'INT']].filter(([n]) => !have.includes(n));
    if (add.length) await env.DB.batch(add.map(([n, t]) => env.DB.prepare(`ALTER TABLE playlists ADD COLUMN ${n} ${t}`)));
    await env.DB.prepare(`UPDATE playlists SET place_ask=1 WHERE kind='mix' AND TRIM(COALESCE(label, '')) != ''
      AND TRIM(COALESCE(event, '')) = '' AND TRIM(COALESCE(venue, '')) = ''`).run();
  },
  /* 12: an order remembers the tracks it bought (items: a JSON list of track ids). Before, a whole-release order
     delivered whatever was ticked for sale on the day of the download, so unticking a track took it from people who
     had paid. Orders from before have none and keep the old rule. */
  async env => {
    const have = (await env.DB.prepare('PRAGMA table_info(orders)').all()).results.map(r => r.name);
    if (!have.includes('items')) await env.DB.prepare('ALTER TABLE orders ADD COLUMN items TEXT').run();
  },
  /* 13: what PayPal kept of an order, in cents, when its answer to the payment named it (ppFee). Empty for orders from
     before, and whenever PayPal says nothing: Sales then shows the fee as "about". */
  async env => {
    const have = (await env.DB.prepare('PRAGMA table_info(orders)').all()).results.map(r => r.name);
    if (!have.includes('fee')) await env.DB.prepare('ALTER TABLE orders ADD COLUMN fee INT').run();
  },
  /* 14: the admin menu starts folded on every site. Migration 8 had set "every page open" on sites from before; that was
     never anyone's choice, so it goes. first_steps is exactly 'off' only where migration 8 wrote both; a choice made on
     any other site stays. */
  async env => {
    await env.DB.prepare("DELETE FROM settings WHERE k='adm_menu' AND v='open' AND EXISTS (SELECT 1 FROM settings WHERE k='first_steps' AND v='off')").run();
  },
  /* 15: one payment for several things (the cart): lines is a JSON list, one entry per thing bought. The row stays one
     order with one number and one total (kind 'cart'). It also fills items and tier, so a site that goes back a version
     still delivers every track. Orders of one thing have no lines. */
  async env => {
    const have = (await env.DB.prepare('PRAGMA table_info(orders)').all()).results.map(r => r.name);
    if (!have.includes('lines')) await env.DB.prepare('ALTER TABLE orders ADD COLUMN lines TEXT').run();
  },
  /* 16: who took the money of an order: 'sumup', or empty for PayPal (every order from before). paypal_id and capture_id
     keep their names and hold that provider's ids: for SumUp the checkout and the transaction code its own pages show. */
  async env => {
    const have = (await env.DB.prepare('PRAGMA table_info(orders)').all()).results.map(r => r.name);
    if (!have.includes('provider')) await env.DB.prepare('ALTER TABLE orders ADD COLUMN provider TEXT').run();
  },
  /* 17: a release the artist sells only as a whole (Admin → Money → Prices): its tracks have no price of their own, also
     with a standard track price. Empty on every release from before, so each stays as it was. */
  async env => {
    const have = (await env.DB.prepare('PRAGMA table_info(playlists)').all()).results.map(r => r.name);
    if (!have.includes('whole_only')) await env.DB.prepare('ALTER TABLE playlists ADD COLUMN whole_only INT').run();
  },
  /* 18: when the receipt of an order went out, so its page says so only when it did. Empty on every order from before. */
  async env => {
    const have = (await env.DB.prepare('PRAGMA table_info(orders)').all()).results.map(r => r.name);
    if (!have.includes('mailed')) await env.DB.prepare('ALTER TABLE orders ADD COLUMN mailed REAL').run();
  },
  /* 19: few rows read (see ROWS below). ver: one number that every change made in the admin raises, so a Worker keeps
     the settings and the public pages until it moves (pubCache). stat_days: each finished day of the statistics,
     counted once and kept (siteStats). The indexes come after the migrations, in their own step that may fail. */
  async env => {
    await env.DB.batch([env.DB.prepare('CREATE TABLE IF NOT EXISTS ver(k TEXT PRIMARY KEY, v INT)'), env.DB.prepare("INSERT OR IGNORE INTO ver(k, v) VALUES('site', 1)"), env.DB.prepare("INSERT OR IGNORE INTO ver(k, v) VALUES('orders', 1)"),
      env.DB.prepare('CREATE TABLE IF NOT EXISTS stat_days(day TEXT, k TEXT, v TEXT, PRIMARY KEY(day, k))'), ...VER_TRIGGERS.map(t => env.DB.prepare(t))]);
  },
  /* 20: when a person's address was last shown to be theirs: a sign-in link mailed there was opened, or a new address
     was confirmed from it. Until then an address that was only typed (into a payment, or as a new address) counts for
     nothing it would open. People who had signed in before count as confirmed: there is no telling how. */
  async env => {
    const have = (await env.DB.prepare('PRAGMA table_info(users)').all()).results.map(r => r.name);
    if (!have.includes('email_ok')) await env.DB.batch([env.DB.prepare('ALTER TABLE users ADD COLUMN email_ok REAL'), env.DB.prepare('UPDATE users SET email_ok=last WHERE last IS NOT NULL')]);
  },
  /* 21: a link opens the stems only by its own switch, which only the artist sets. Before, every link with the role
     "mastering" opened them, a team member's too. The artist's mastering links from before the switch get it on. */
  async env => {
    await env.DB.prepare("UPDATE shares SET stems=1 WHERE role='mastering' AND created_by IS NULL AND stems IS NULL").run();
  },
  /* 22: the mark of the admin password a session of yours was made with (pwOk) */
  async env => {
    const have = (await env.DB.prepare('PRAGMA table_info(sessions)').all()).results.map(r => r.name);
    if (!have.includes('pw')) await env.DB.prepare('ALTER TABLE sessions ADD COLUMN pw TEXT').run();
  },
  /* 23: who wrote a note, as an author (authorOf): its kind and the id behind it; the name stays in name. Older notes
     get it from the tag they were written with: '' was you, 'u:<id>' a team member, a link's token a guest; the rest
     were visitors (a superfan's note from before looks like a visitor's: nothing tells them apart) */
  async env => {
    const have = (await env.DB.prepare('PRAGMA table_info(feedback)').all()).results.map(r => r.name);
    if (!have.includes('who_kind')) await env.DB.batch([env.DB.prepare('ALTER TABLE feedback ADD COLUMN who_kind TEXT'), env.DB.prepare('ALTER TABLE feedback ADD COLUMN who_ref TEXT'),
      env.DB.prepare(`UPDATE feedback SET who_kind = CASE WHEN share = '' THEN 'owner' WHEN share LIKE 'u:%' THEN 'member' WHEN share IS NOT NULL THEN 'guest' ELSE 'visitor' END,
        who_ref = CASE WHEN share LIKE 'u:%' THEN substr(share, 3) WHEN share != '' THEN share ELSE '' END`)]);
  },
  /* 24: the owner's presets in a table of their own (Admin → Look): a palette or a whole look, each name once (any case),
     at most twelve of each kind. The ones kept in the settings before move in: the list (look_themes) and the last mix of
     one's own (look_custom), when it is not in the list already. The two settings stay as they were. */
  async env => {
    await env.DB.prepare("CREATE TABLE IF NOT EXISTS look_presets (id INTEGER PRIMARY KEY, kind TEXT NOT NULL CHECK (kind IN ('palette', 'look')), name TEXT NOT NULL COLLATE NOCASE UNIQUE, body TEXT NOT NULL, created REAL NOT NULL)").run();
    /* the list in its order and the count of a kind each read only their own rows (without, D1 counts a sort twice) */
    await env.DB.batch(['look_presets_created ON look_presets(created)', 'look_presets_kind ON look_presets(kind)'].map(x => env.DB.prepare('CREATE INDEX IF NOT EXISTS ' + x)));
    await movePresets(env);
  },
];
/* the presets of look_themes and look_custom into look_presets (migration 24), in their order */
async function movePresets(env) {
  const s = Object.fromEntries((await env.DB.prepare("SELECT k, v FROM settings WHERE k IN ('look_themes', 'look_custom')").all()).results.map(r => [r.k, r.v]));
  let list = []; try { const a = JSON.parse(s.look_themes || '[]'); if (Array.isArray(a)) list = a.map(themeOf).filter(t => t.name); } catch {}
  try { const o = JSON.parse(s.look_custom || 'null'), t = o && typeof o === 'object' && themeOf({ ...o, name: 'My colours', more: undefined });
    if (t && (t.mine.light || t.mine.dark) && !list.some(x => !x.more && sameTheme(x, t))) list.push(t); } catch {}
  const n = { palette: 0, look: 0 }, names = new Set(), at = now(), add = [];
  for (const t of list) { const kind = t.more ? 'look' : 'palette'; let name = t.name;
    for (let i = 2; names.has(name.toLowerCase()); i++) name = `${t.name.slice(0, 36)} ${i}`;
    if (n[kind]++ >= MAX_THEMES) continue; names.add(name.toLowerCase());
    add.push(env.DB.prepare('INSERT OR IGNORE INTO look_presets(kind, name, body, created) VALUES(?, ?, ?, ?)').bind(kind, name, presetBody(t), at + add.length / 1000)); }
  if (add.length) await env.DB.batch(add);
}

/* ---------------------------------------------------------------- rows read and written
   Every artist's site runs on its own free Cloudflare account: 5,000,000 rows read and 100,000 written a day, and
   past that the database refuses until 00:00 UTC. So a request reads what it shows and little more: a public page
   or a play counts in tens of rows, an admin page in thousands at most, the statistics keep finished days. The check
   tools/upload_test/rows.mjs holds every kind of request to a budget on a busy site and fails when one goes over.
   The indexes are made here, after the migrations and apart from them: on a site with years of plays one may take a
   while or fail, and then the pages go on without it and the next Worker tries again (IF NOT EXISTS, so twice is fine). */
const INDEXES = [
  'downloads_created ON downloads(created)', 'listens_created ON listens(created)', 'throttle_t ON throttle(t)',
  'orders_status ON orders(status, created)', 'orders_paid ON orders(status, paid)', 'users_role ON users(role)', 'users_fan ON users(fan_until)',
  'subscribers_created ON subscribers(created)', 'subscribers_token ON subscribers(token)', 'subscribers_status ON subscribers(status)', 'shares_by ON shares(created_by)', 'feedback_created ON feedback(created)',
];
const INDEX_SET = String(INDEXES.length);   // settings.indexes: how many of the list this database has
let indexWait = 0;
function makeIndexes(c) {
  if (c._settings?.indexes === INDEX_SET || now() < indexWait) return;
  indexWait = now() + 600;   // one try per Worker every ten minutes, beside the request, never in its way
  c.ex.waitUntil((async () => {
    for (const ix of INDEXES) await c.run('CREATE INDEX IF NOT EXISTS ' + ix);
    await c.run("INSERT INTO settings(k, v) VALUES('indexes', ?) ON CONFLICT(k) DO UPDATE SET v=excluded.v", INDEX_SET);
  })().catch(e => console.error('indexes', e && e.message || e)));
}
/* ver: raised by every change made in the admin (fetch below: the team, roles and links have no trigger) and by the triggers below */
const bump = c => c.run("UPDATE ver SET v=v+1 WHERE k='site'").catch(() => {});
/* …and by the database itself, so that a change made any other way (the dashboard, a script) counts too: every
   setting (the daily hello too, once a day), what a public page shows, and for the kept statistics the orders and the mailing list. A track's
   own bookkeeping (where its audio starts, its play count) changes nothing on a page and raises nothing. */
const VER_UP = (tbl, ev, when = '', k = 'site') => `CREATE TRIGGER IF NOT EXISTS ver_${tbl}_${ev.split(' ')[0].toLowerCase()} AFTER ${ev} ON ${tbl}${when ? ' WHEN ' + when : ''} BEGIN UPDATE ver SET v=v+1 WHERE k='${k}'; END`;
const TRACK_SHOWN = 'title, artist, remixer, bpm, key, isrc, year, genre, notes, lyrics, links, duration, src_ext, codec, lossless, bits, rate, peaks, cover, flac_size, mp3_size, orig_ext, orig_size, stage, sale, price';
const ORDER_COUNTED = 'status, env, kind, cents, title, country, lines, user_id, own, paid, created';
const VER_TRIGGERS = [
  ...['settings', 'playlists', 'playlist_tracks', 'shows', 'merch', 'media'].flatMap(t => ['INSERT', 'UPDATE', 'DELETE'].map(ev => VER_UP(t, ev))),
  VER_UP('tracks', 'INSERT'), VER_UP('tracks', 'DELETE'), VER_UP('tracks', 'UPDATE OF ' + TRACK_SHOWN),
  VER_UP('orders', 'INSERT', "NEW.status = 'paid'", 'orders'), VER_UP('orders', 'DELETE', "OLD.status = 'paid'", 'orders'), VER_UP('orders', 'UPDATE OF ' + ORDER_COUNTED, '', 'orders'),
  "CREATE TRIGGER IF NOT EXISTS subs_moved_update AFTER UPDATE OF status ON subscribers BEGIN DELETE FROM stat_days WHERE k='subs'; END",
  "CREATE TRIGGER IF NOT EXISTS subs_moved_delete AFTER DELETE ON subscribers BEGIN DELETE FROM stat_days WHERE k='subs'; END",
];
let KEPT = null;   // { ver, rows }: this Worker's copy of the settings, good while ver has not moved
/* Only "done" is kept between requests, never the work's promise: a request that ends before its work is done (the
   visitor leaves) leaves a promise Cloudflare can never settle, and every later request that waited on it would answer
   500 until the Worker is replaced (torn.mjs). Until done, each request does the work itself, so two at once may: every
   step can run twice (IF NOT EXISTS, a migration another request finished is passed over, the demo content goes in once). */
let initDone = false;
const schemaAt = async env => +((await env.DB.prepare("SELECT v FROM settings WHERE k='schema'").first())?.v || 0);
async function init(env) {
  if (initDone) return;
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS settings(k TEXT PRIMARY KEY, v TEXT)').run();
  /* a new site starts simple: its database has never been set up (no migration ran on it). A site that was, even one
     with nothing on it yet, keeps every feature as it had it; 'seeded' below makes it happen once */
  const born = await schemaAt(env) === 0;
  for (let n = await schemaAt(env) + 1; n <= MIGRATIONS.length; n++) {
    try { await MIGRATIONS[n - 1](env); }
    catch (e) {   // another request may be making the same migration: wait for it, and go on if it is done
      await new Promise(r => setTimeout(r, 400));
      const at = await schemaAt(env);
      if (at < n) throw e;
      n = at; continue;
    }
    await env.DB.prepare("INSERT INTO settings(k, v) VALUES('schema', ?) ON CONFLICT(k) DO UPDATE SET v=MAX(CAST(v AS INT), CAST(excluded.v AS INT))").bind(String(n)).run();
  }
  await siteKeys(env);
  if (!await env.DB.prepare("SELECT 1 FROM settings WHERE k='seeded'").first()) {
    const n = await env.DB.prepare('SELECT (SELECT COUNT(*) FROM playlists) + (SELECT COUNT(*) FROM shows) AS n').first();
    /* one batch is one transaction: each demo row goes in only while 'seeded' is not there, and 'seeded' comes last */
    await env.DB.batch([...(n.n ? [] : seedStatements(env.DB, env.ARTIST || DEFAULTS.artist)), ...(born && !n.n ? startSimple(env.DB) : []), env.DB.prepare("INSERT OR IGNORE INTO settings(k, v) VALUES('seeded', '1')")]);
  }
  initDone = true;
}

/* a new site starts with the extra features switched off (Admin → Set-up → Features), so it opens on what every artist
   needs: the music. They come on one at a time when they become useful; a site set up before keeps what it has */
const SIMPLE_OFF = ['superfan', 'team', 'promo', 'chat', 'qr'];
const startSimple = db => SIMPLE_OFF.map(m => db.prepare("INSERT OR IGNORE INTO settings(k, v) SELECT ?, 'off' WHERE NOT EXISTS (SELECT 1 FROM settings WHERE k='seeded')").bind('mod_' + m));

function seedStatements(db, artist) {
  const t = now(), used = new Set(), out = [];
  for (const r of SEED.releases || []) {
    let slug = slugify(r.title), i = 2;
    while (used.has(slug)) slug = slugify(r.title) + '-' + i++;
    used.add(slug);
    out.push(db.prepare(`INSERT INTO playlists(id, slug, title, kind, artist, label, catno, date, notes, links, visibility, download, created, updated)
      SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM settings WHERE k='seeded')`).bind(rid(), slug, r.title, 'release', r.artist || artist, r.label || '', r.catno || '', r.date || '',
      r.notes || '', cleanLinks(r.links), r.visibility || 'public', 'off', t, t));
  }
  for (const s of SEED.shows || []) {
    out.push(db.prepare("INSERT INTO shows(date, venue, city, url, note) SELECT ?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM settings WHERE k='seeded')").bind(s.date, s.venue || '', s.city || '', s.url || '', s.note || ''));
  }
  return out;
}

async function uniqueSlug(c, base, skipId) {
  base = slugify(base).slice(0, 60).replace(/-+$/, '');   // D1 caps LIKE patterns at 50 bytes, so compare prefixes instead
  const taken = new Set((await c.all('SELECT id, slug FROM playlists WHERE slug=? OR substr(slug, 1, ?)=?', base, base.length + 1, base + '-'))
    .filter(r => r.id !== skipId).map(r => r.slug));
  let slug = base, n = 2;
  while (taken.has(slug)) slug = `${base}-${n++}`;
  return slug;
}

/* ---------------------------------------------------------------- json shapes */
/* What a playlist row can be: a release, a mix or live set the artist uploaded (one long file with a tracklist; the home
   page lists it under Mixes), or a playlist. A mix is its file's album, as a release is. */
const PL_KINDS = ['release', 'mix', 'playlist'], isRel = r => r.kind === 'release' || r.kind === 'mix';
const PL_COLS = ['id', 'slug', 'title', 'kind', 'artist', 'label', 'catno', 'date', 'notes', 'cover', 'visibility', 'download', 'soon', 'credit'];
/* the place of a mix (event, venue, venue_city, venue_country): always sent, empty for any other kind (a mix that became
   a release keeps them in the database, unshown). label_unsure: a mix from before these fields whose `label` may be a
   venue or a party; nobody has said yet (migration 11) */
const placeBrief = p => ({ ...Object.fromEntries(PLACE_FIELDS.map(k => [k, p.kind === 'mix' ? p[k] || '' : ''])), ...(p.kind === 'mix' && p.place_ask ? { label_unsure: true } : {}) });
const PL_AGG = `SELECT p.*, COUNT(t.id) AS n, SUM(CASE WHEN t.mp3_size > 0 THEN 1 ELSE 0 END) AS np, COALESCE(SUM(t.duration), 0) AS d FROM playlists p
  LEFT JOIN playlist_tracks pt ON pt.playlist_id = p.id LEFT JOIN tracks t ON t.id = pt.track_id`;
const plBrief = p => ({ ...Object.fromEntries(PL_COLS.map(k => [k, p[k]])), ...placeBrief(p), links: JSON.parse(p.links || '[]'), count: p.n || 0, playable: p.np || 0, duration: p.d || 0 });
/* A teaser: an unreleased release shown publicly without its music. Visitors without a share link get only this —
   no tracks (so no audio ids), no internal notes; the blurb stands in for the notes. */
const lockedOf = p => ({ ...teaserOf(p), locked: 1 });
const teaserOf = p => ({ ...plBrief(p), notes: p.blurb || '', count: 0, playable: 0, duration: 0, blurb: p.blurb || '',
  mood: String(p.mood || '').split(',').filter(Boolean), tracklist: p.tracklist || '', teaser: 1, tracks: [], can_download: false });

/* a stored file whose audio start could not be found goes out with the tags it was uploaded with (audioPart) */
const noTags = t => (t.mp3_size > 0 && t.mp3_at === -1) || (t.flac_size > 0 && t.flac_at === -1) || (t.orig_size > 0 && t.orig_at === -1);
/* the original (Keep my originals, A8): 'wav' or 'aiff' when one is stored and known, else null */
const origOf = t => (t.orig_size > 0 && ORIG_EXTS.includes(t.orig_ext) ? t.orig_ext : null);
const ORIG_EXTS = ['wav', 'aiff'];
const sizeOf = (t, fmt) => (ORIG_EXTS.includes(fmt) ? (origOf(t) === fmt ? t.orig_size : 0) : t[fmt + '_size']) || 0;
function trackJson(t, admin) {
  const d = { id: t.id, title: t.title, artist: t.artist, remixer: t.remixer, bpm: t.bpm, key: t.key, isrc: t.isrc, year: t.year, genre: t.genre, notes: t.notes,
    lyrics: t.lyrics, duration: t.duration, cover: t.cover, status: t.mp3_size ? 'ready' : 'processing', ext: t.src_ext, lossless: t.lossless,
    bits: t.bits, rate: t.rate, links: JSON.parse(t.links || '[]'), formats: formatsFor(t), orig: origOf(t), stage: t.stage || null, audio_at: t.audio_at || t.created || null, created: t.created || null };
  if (t.peaks !== undefined) d.peaks = JSON.parse(t.peaks || '[]');
  if (admin) Object.assign(d, { size: (t.flac_size || 0) + (t.mp3_size || 0) + (t.orig_size || 0), orig_size: t.orig_size || 0, codec: t.codec, name: t.path, plays: t.plays, notag: noTags(t) });
  return d;
}

/* ---------------------------------------------------------------- R2 → response, with Range support */
async function serveObject(c, key, { name, cache = 'private, max-age=86400', type } = {}) {
  const head = c.req.method === 'HEAD';
  const m = /^bytes=(\d*)-(\d*)$/.exec((c.req.headers.get('range') || '').trim());
  let range;
  if (m && (m[1] || m[2])) range = m[1] ? { offset: +m[1], ...(m[2] ? { length: +m[2] - +m[1] + 1 } : {}) } : { suffix: +m[2] };
  const obj = head ? await c.env.BUCKET.head(key) : await c.env.BUCKET.get(key, range ? { range } : {});
  if (!obj) throw new Err(404, 'not found');
  const h = new Headers();
  obj.writeHttpMetadata(h);
  if (type) h.set('content-type', type);
  h.set('etag', obj.httpEtag);
  h.set('accept-ranges', 'bytes');
  h.set('cache-control', cache);
  if (name) h.set('content-disposition', disposition(name));
  if (range && !head) {
    const start = range.suffix !== undefined ? Math.max(0, obj.size - range.suffix) : range.offset;
    const end = range.length !== undefined ? Math.min(start + range.length, obj.size) - 1 : obj.size - 1;
    if (start >= obj.size) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${obj.size}` } });
    h.set('content-range', `bytes ${start}-${end}/${obj.size}`);
    h.set('content-length', String(end - start + 1));
    return new Response(obj.body, { status: 206, headers: h });
  }
  h.set('content-length', String(obj.size));
  return new Response(head ? null : obj.body, { headers: h });
}

/* ---------------------------------------------------------------- notifications
   Email through Cloudflare Email Routing (binding MAIL + vars MAIL_FROM / MAIL_TO), and/or a push to the ntfy app
   (secret NTFY_TOPIC). The push carries no personal data — names, emails and messages only go by email. */
function mimeWord(s) { return /^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${b64(enc.encode(s))}?=`; }
function b64(bytes) { let s = ''; for (const b of bytes) s += String.fromCharCode(b); return btoa(s); }
/* Mail to any address (subscription confirmations) goes through Resend: secret RESEND_API_KEY, var MAIL_FROM. */
const mailName = n => /^[\w .'-]+$/.test(n) ? n : `"${String(n).replace(/["\\\r\n]/g, '')}"`;
const mailer = env => !!(env.RESEND_API_KEY && env.MAIL_FROM);
async function sendMail(c, to, subject, text) {
  const env = c.env;
  const r = await fetch((standIn(env.MAIL_STANDIN) || 'https://api.resend.com') + '/emails', { method: 'POST',   // MAIL_STANDIN: the checks, like PayPal's
    headers: { authorization: 'Bearer ' + env.RESEND_API_KEY, 'content-type': 'application/json' },
    body: JSON.stringify({ from: `${mailName(c.artist)} <${env.MAIL_FROM}>`, to: [to], subject, text }) });
  if (!r.ok) throw new Error('resend ' + r.status + ' ' + (await r.text()).slice(0, 200));
}
function notify(c, subject, detail, push = subject) {
  const env = c.env, jobs = [];
  if (mailer(env) && env.NOTIFY_TO) jobs.push(sendMail(c, env.NOTIFY_TO, subject, detail + `\n\n— ${c.url.origin}/admin`));
  else
  if (env.MAIL && env.MAIL_FROM && env.MAIL_TO) {
    const raw = [`From: ${mimeWord(c.artist + ' site')} <${env.MAIL_FROM}>`, `To: <${env.MAIL_TO}>`, `Subject: ${mimeWord(subject)}`, `Date: ${new Date().toUTCString()}`,
      `Message-ID: <${rid(12)}@${env.MAIL_FROM.split('@')[1]}>`, 'MIME-Version: 1.0', 'Content-Type: text/plain; charset=utf-8',
      'Content-Transfer-Encoding: base64', '', b64(enc.encode(detail + `\n\n— ${c.url.origin}/admin`)).replace(/.{76}/g, '$&\r\n')].join('\r\n');
    jobs.push(env.MAIL.send(new EmailMessage(env.MAIL_FROM, env.MAIL_TO, raw)));
  }
  if (env.NTFY_TOPIC) jobs.push(fetch(`https://ntfy.sh/${env.NTFY_TOPIC}?title=${encodeURIComponent(c.artist + ' · ' + push)}`,
    { method: 'POST', body: `${c.url.origin}/admin`, headers: { Click: `${c.url.origin}/admin` } }));
  if (jobs.length) c.ex.waitUntil(Promise.allSettled(jobs).then(r => r.forEach(x => x.status === 'rejected' && console.error('notify', x.reason))));
}

/* ---------------------------------------------------------------- bot protection for every public form
   1. honeypot: a hidden field people never see and bots fill in
   2. throttle: at most 8 sends per visitor in 10 minutes (30 for timestamped notes) (by a daily-salted hash of the IP, an
      IPv6 /64 as one, kept for a day). A send is written down before it is counted, so sends side by side all count
   3. Cloudflare Turnstile, when TURNSTILE_SECRET is set (mostly invisible, no puzzles) */
/* who is sending, without knowing who: a hash of the IP that changes every day and only this site can make */
const visitorKey = async c => hex(await crypto.subtle.digest('SHA-256', enc.encode(ipOf(c) + new Date().toISOString().slice(0, 10) + secretOf(c.env)))).slice(0, 16);
async function guard(c, b, max = 8, human = true) {
  if (b.website) throw new Err(400, 'Something went wrong — please reload the page.');
  const ip = c.req.headers.get('cf-connecting-ip') || '', k = await visitorKey(c);
  const [, [n]] = await c.batch([c.st('INSERT INTO throttle VALUES(?, ?)', k, now()), c.st('SELECT COUNT(*) AS n FROM throttle WHERE k=? AND t>?', k, now() - 600)]);
  c.ex.waitUntil(c.run('DELETE FROM throttle WHERE t<?', now() - 86400).catch(() => {}));
  if (n.n > max) throw new Err(429, 'Too many attempts — please try again in a few minutes.');
  if (human && c.env.TURNSTILE_SECRET) {
    const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify',
      { method: 'POST', body: new URLSearchParams({ secret: c.env.TURNSTILE_SECRET, response: String(b.ts || ''), remoteip: ip }) });
    const d = await r.json().catch(() => ({}));
    if (!d.success) throw new Err(400, 'Please complete the check above the button, then send again.');
  }
}

/* mailing list with double opt-in: an address only counts once its owner clicked the link in the confirmation mail */
const SUB_DAY = 100;
async function apiSubscribe(c) {
  const b = await c.body();
  await guard(c, b);
  const email = normEmail(b.email);
  const old = await c.first('SELECT status, created FROM subscribers WHERE email=?', email);
  if (old && old.status === 'confirmed') return json({ status: 'confirmed' });
  const canMail = mailer(c.env);
  /* the form must not become a way to mail strangers: one confirmation mail per address a day, and SUB_DAY in all */
  if (canMail && old && old.status === 'pending' && old.created > now() - 86400) return json({ status: 'check-inbox' });
  if (canMail && (await c.first("SELECT COUNT(*) AS n FROM subscribers WHERE created > ? AND status='pending'", now() - 86400)).n >= SUB_DAY)
    throw new Err(429, 'Many people signed up today. Please try again tomorrow.');
  const token = rid(18);
  await c.run(`INSERT INTO subscribers(email, status, token, source, created) VALUES(?,?,?,?,?)
    ON CONFLICT(email) DO UPDATE SET status=excluded.status, token=excluded.token, created=excluded.created`, email, canMail ? 'pending' : 'unconfirmed', token, String(b.source || 'site').slice(0, 40), now());
  if (!canMail) return json({ status: 'added' });
  const s = await c.settings();
  await sendMail(c, email, `Please confirm: ${s.artist} mailing list`,
    `Hi,\n\nplease confirm that you want news from ${s.artist} — new releases and dates, a few times a year:\n\n${c.url.origin}/api/confirm?t=${token}\n\n` +
    `If you didn't ask for this, just ignore this email and nothing happens.\n\n${s.artist}\n${c.url.origin}`).catch(e => { console.error(e); throw new Err(502, 'Could not send the confirmation email — please try again later.'); });
  return json({ status: 'check-inbox' });
}

async function apiConfirm(c, what) {
  const t = c.q.get('t') || '';
  const row = t && await c.first('SELECT email, status FROM subscribers WHERE token=?', t);
  if (!row) return Response.redirect(`${c.url.origin}/?list=invalid`, 302);
  if (what === 'confirm' && row.status !== 'confirmed') {
    await c.run("UPDATE subscribers SET status='confirmed', confirmed=? WHERE token=?", now(), t);
    notify(c, `New subscriber: ${row.email}`, `${row.email} confirmed the mailing list.`, 'New mailing list subscriber');
  }
  if (what === 'unsubscribe') await c.run("UPDATE subscribers SET status='unsubscribed' WHERE token=?", t);
  return Response.redirect(`${c.url.origin}/?list=${what === 'confirm' ? 'confirmed' : 'unsubscribed'}`, 302);
}

/* applying for the promo pool: lands as "requested" in Admin → Promo pool; nothing unlocks until you approve */
async function apiApply(c) {
  const b = await c.body();
  await guard(c, b);
  const email = normEmail(b.email);
  const name = String(b.name || '').trim().slice(0, 200), role = String(b.role || '').slice(0, 100);
  const note = [String(b.links || '').trim(), String(b.note || '').trim()].filter(Boolean).join('\n\n').slice(0, 2000);
  if (!name) throw new Err(400, 'Please tell us your name or alias.');
  await c.batch([
    c.st('INSERT OR IGNORE INTO contacts VALUES(?,?,?,?,?,?)', email, name, role, 'requested', note, now()),
    c.st("UPDATE contacts SET status='requested', name=?, role=?, note=? WHERE email=? AND status IN ('donor', 'requested')", name, role, note, email)]);
  notify(c, `Promo pool application: ${name}`, `${name} <${email}>${role ? ' — ' + role : ''}\n\n${note}`, 'New promo pool application');
  return json({ ok: true });
}

/* ---------------------------------------------------------------- handlers: public */
/* a team member who was given this release (Admin → Team) */
async function memberOf(c, pid) {
  const u = await c.member();
  if (!u || !await c.first('SELECT 1 AS ok FROM team_access WHERE user_id=? AND playlist_id=?', u.id, pid)) return null;
  if (!u.rights) u.rights = await rightsOf(c, u.role);
  return u;
}
/* what a role may do on the releases its members were given (Admin → Team → Roles); unknown role = nothing */
async function rightsOf(c, role) {
  const r = await c.first('SELECT rights FROM roles WHERE name=?', role || '');
  let v = {}; try { v = JSON.parse(r ? r.rights : '{}') || {}; } catch {}
  return Object.fromEntries(RIGHTS.map(k => [k, !!v[k]]));
}
/* how a message or vote is tagged: '' = you, a share token, or 'u:<id>' for a team member; null = not on the team */
async function tagOf(c, p) { return p._only ? null : await c.admin() ? '' : p._me ? 'u:' + p._me.id : p._share ? p._share.token : p._member && p._member.rights.chat ? 'u:' + p._member.id : null; }
async function visible(c, slug, teaser = false) {
  const p = await c.first('SELECT * FROM playlists WHERE slug=?', slug);
  if (!p) throw new Err(404, 'Nothing here.');
  const k = c.q.get('k');
  p._share = k ? await c.first('SELECT * FROM shares WHERE token=? AND playlist_id=?', k, p.id) : null;
  const expired = p._share && p._share.expires && p._share.expires < now();   // an expired link counts as no link
  if (expired) p._share = null;
  /* a team member's link opens only what its maker may still give: it ends with their access to the release (taken
     away, their role changed, they left the team) and comes back with it, and downloads only while their role has them */
  if (p._share && p._share.created_by) {
    const by = await c.first('SELECT u.role FROM users u JOIN team_access a ON a.user_id = u.id WHERE u.id=? AND a.playlist_id=?', p._share.created_by, p.id);
    const may = by && await rightsOf(c, by.role);
    if (!may || !may.share) p._share = null;
    else if (!may.download) p._share.download = 0;
  }
  /* a browser keeps every private link it opened; a team member's link left there must not make the next person who
     signs in on it speak as that member */
  const signed = p._share && !await c.admin() ? await c.member() : null;
  if (signed && p._share.user_id && signed.id !== p._share.user_id) p._share = null;
  /* a track link opens just one track of the release; you, and team members who have the whole release, ignore it */
  if (p._share && p._share.track_id && (await c.admin() || await memberOf(c, p.id))) p._share = null;
  /* a guest's link (tied to no account) opens what it opens, but what a signed-in team member does there goes under
     their own name. Their own link stays as it is, so older messages and votes made through it remain theirs. */
  p._me = p._share && !p._share.user_id && signed && signed.role !== FAN_ROLE ? signed : null;
  p._only = p._share && p._share.track_id ? String(p._share.track_id).split(',') : null;   // a track link: the tracks it opens (one or several)
  if (!p._share && !await c.admin()) p._member = await memberOf(c, p.id);
  if (p._member && !p._member.rights.listen) p._member = null;   // their role may not open releases
  if (p.visibility === 'private' && !p._share && !p._member && !await c.admin())
    throw new Err(expired ? 410 : 404, expired ? `This link has expired. Ask ${c.artist} for a new one.` : 'Nothing here.');
  if (p.visibility === 'teaser' && !p._share && !p._member && !await c.admin()) {   // only the page itself; no music, chat or downloads
    if (!teaser) throw new Err(404, 'Nothing here yet.');
    p._teaser = true;
  }
  if (p.visibility === 'fan' && !p._share && !p._member && !await c.admin()) {   // superfans listen; everyone else gets the locked page
    if (!await c.on('superfan')) throw new Err(404, 'Nothing here.');   // the module is off: superfan releases are private
    if (await c.fan()) p._fan = true;
    else { if (!teaser) throw new Err(404, 'Nothing here.'); p._teaser = true; p._locked = true; }
  }
  return p;
}

/* may this request play this track? The player names the playlist it plays from (?p=slug, plus ?k= for a private
   link) and the same gate as the playlist page decides. Tracks on a public playlist play without it. */
async function canStream(c, id) {
  if (await c.admin()) return true;
  const slug = c.q.get('p');
  if (slug) {
    try { const p = await visible(c, slug); if ((!p._only || p._only.includes(id)) && await c.first('SELECT 1 AS x FROM playlist_tracks WHERE playlist_id=? AND track_id=?', p.id, id)) return true; } catch {}
  }
  return !!await c.first("SELECT 1 AS x FROM playlist_tracks pt JOIN playlists p ON p.id = pt.playlist_id WHERE pt.track_id=? AND p.visibility='public' LIMIT 1", id);
}

async function dlVia(c, p) {
  if (await c.admin()) return { via: 'admin', email: '' };
  if (p._member && p._member.rights.download) return { via: 'team:' + p._member.name, email: '' };
  if (p._share && p._share.download) return { via: p._me ? 'team:' + p._me.name : 'share:' + (p._share.label || ''), email: '' };
  if (p.download === 'free') return { via: 'free', email: '' };
  if (p.download === 'promo' && c.q.get('g')) return readGrant(c, c.q.get('g'), p.id);
  return null;
}

async function apiSite(c) {
  const admin = await c.admin();
  const [pls, shows, merch, media] = await c.batch([
    c.st(PL_AGG + (admin ? '' : " WHERE p.visibility IN ('public', 'teaser', 'fan')") + " GROUP BY p.id ORDER BY COALESCE(NULLIF(p.date,''),'0') DESC, p.created DESC"),
    c.st('SELECT * FROM shows ORDER BY date'), c.st('SELECT * FROM merch ORDER BY id DESC'),
    c.st("SELECT * FROM media ORDER BY COALESCE(NULLIF(date,''),'0') DESC, id DESC")]);
  const s = await c.settings();
  const settings = withCredit(c.env, Object.fromEntries(PUBLIC_SETTINGS.filter(k => admin || !OWNER_SETTINGS.includes(k)).map(k => [k, s[k]])));
  if (!admin && settings.shop === 'on' && !await shopReady(c)) settings.shop = 'off';   // open, but the money in use has no keys: a visitor is offered nothing that would fail (tip ask, pass, buy texts)
  settings.pay_by = await payWays(c);   // who takes the money: the buttons under a purchase
  settings.mail = mailer(c.env);   // whether the site can send mail: a purchase promises the link by email only then
  settings.fan_low = !!(+s.fan_price && +s.fan_price < PRICE_MIN && !settings.pay_by.includes('paypal'));   // a pass from before the 1 € rule, and nobody to take it
  settings.socials = JSON.parse(settings.socials || '[]');
  const mb = await c.member(), fan = await c.fan(), team = mb && mb.role !== FAN_ROLE;
  if (!admin && s.mod_superfan === 'off') for (let i = pls.length - 1; i >= 0; i--) if (pls[i].visibility === 'fan') pls.splice(i, 1);
  /* team members see the superfan playlists they were given as normal cards (their role decides listen/download) */
  const given = team && (await rightsOf(c, mb.role)).listen ? new Set((await c.all('SELECT playlist_id FROM team_access WHERE user_id=?', mb.id)).map(r => r.playlist_id)) : new Set();
  /* team visits, for the greeting: a visit starts after two hours away; it remembers when the one before ended */
  let visit = null;
  if (team) {
    const t = now();
    if (!mb.seen || t - mb.seen > 7200) { visit = { start: t, prev: mb.seen || null }; c.ex.waitUntil(c.run('UPDATE users SET seen=?, seen_prev=?, visit_start=? WHERE id=?', t, mb.seen || null, t, mb.id)); }
    else { visit = { start: mb.visit_start || t, prev: mb.seen_prev || null }; if (t - mb.seen > 300) c.ex.waitUntil(c.run('UPDATE users SET seen=? WHERE id=?', t, mb.id)); }
  }
  /* price buttons in the home page's lists, only when the artist switched them on (Admin → Sell your music): what each public
     release or mix costs whole, or what its cheapest track costs */
  const buy = new Map();
  if (s.shop_home_buy === 'on' && await shopReady(c)) {
    const low = await lowOk(c);
    const ts = await c.all('SELECT pt.playlist_id, t.id, t.title, t.artist, t.sale, t.price, t.mp3_size, t.lossless, t.flac_size FROM playlist_tracks pt JOIN tracks t ON t.id=pt.track_id ORDER BY pt.pos');
    for (const p of pls) { if (p.visibility !== 'public') continue;
      const o = offerOf(p, ts.filter(t => t.playlist_id === p.id), s, low);
      if (o) buy.set(p.id, o.whole ? { whole: o.whole.mp3 } : { from: Math.min(...Object.values(o.tracks).map(x => x.mp3)) }); }
  }
  const brief = p => buy.has(p.id) ? { ...plBrief(p), buy: buy.get(p.id) } : plBrief(p);
  const inbox = team ? (await c.first('SELECT COUNT(*) AS n FROM sends WHERE user_id=? AND read IS NULL AND archived IS NULL AND gone IS NULL', mb.id)).n : 0;
  return json({ settings, admin, member: team ? { name: mb.name, role: mb.role, color: mb.color, visit, inbox } : null,
    fan: mb && mb.fan_until ? { active: fan, until: mb.fan_until, email: mb.email } : null, setup: false,
    known: admin ? { kind: 'owner' } : mb ? (({ kind, name }) => ({ kind, name }))(signedAuthor(mb)) : null,   // who a note goes out as (authorOf)
    /* a team member's private and unlisted releases, which the public lists leave out */
    shared: given.size ? (await c.all(PL_AGG + ` WHERE p.id IN (${[...given].map(() => '?').join(',')}) AND p.visibility IN ('private', 'unlisted') GROUP BY p.id ORDER BY p.created DESC`, ...given)).map(plBrief) : [],
    playlists: pls.map(p => admin ? brief(p) : p.visibility === 'teaser' ? teaserOf(p) : p.visibility === 'fan' && !fan && !given.has(p.id) ? lockedOf(p) : brief(p)), shows, merch, media, today: new Date().toISOString().slice(0, 10),
    mycel: admin ? { ...VERSION, older: UPDATES.versions.slice(1, 6), stamp: STAMP } : { version: VERSION.version } });
}

/* how many different browsers opened a private link: each browser sends a random id of its own (no IP, no name).
   Four or more usually means the link was passed on, so you get one notification when it reaches that. */
const SHARE_DEVS = 4;
async function shareDev(c, p) {
  const d = c.q.get('d') || '';
  if (!/^[\w-]{8,40}$/.test(d)) return;
  const dev = hex(await crypto.subtle.digest('SHA-256', enc.encode(d + p._share.token))).slice(0, 16), tok = p._share.token;
  const known = await c.first('SELECT 1 AS x FROM share_devs WHERE token=? AND dev=?', tok, dev);
  await c.run('INSERT INTO share_devs(token, dev, first, last) VALUES(?,?,?,?) ON CONFLICT(token, dev) DO UPDATE SET last=excluded.last', tok, dev, now(), now());
  if (!known && (await c.first('SELECT COUNT(*) AS n FROM share_devs WHERE token=?', tok)).n === SHARE_DEVS)
    notify(c, `“${p._share.label || 'A private link'}” is open on ${SHARE_DEVS} devices`, `The private link “${p._share.label || 'untitled'}” for “${p.title}” has now been opened in ${SHARE_DEVS} different browsers. It may have been passed on. You can set an end date or delete it in the release’s share panel.`, `A private link for “${p.title}” is widely used`);
}
async function apiPlaylist(c, slug) {
  /* old one-track pages were folded into track links on their release: their links still work and move there */
  if (c.q.get('k')) {   // a link whose track moved on (or an old one-track page): it lives on another playlist now
    const m = await c.first('SELECT p.slug FROM shares s JOIN playlists p ON p.id = s.playlist_id WHERE s.token=?', c.q.get('k'));
    if (m && m.slug !== slug) {
      /* only for someone who needs the link: you, a team member with this playlist, or anyone on a public page stay here
         (a browser can remember an old link for a page it now opens without one) and are told to forget the key */
      const own = await c.first('SELECT id, visibility FROM playlists WHERE slug=?', slug);
      if (!own || !(own.visibility === 'public' || await c.admin() || await memberOf(c, own.id))) return json({ moved: m.slug });
      c._staleKey = true;
    }
  }
  const p = await visible(c, slug, true);
  if (p._locked) {
    const ts = await c.all('SELECT t.title, t.duration, t.notes FROM tracks t JOIN playlist_tracks pt ON pt.track_id=t.id WHERE pt.playlist_id=? ORDER BY pt.pos', p.id);
    return json({ ...lockedOf(p), count: ts.length, duration: ts.reduce((a, t) => a + (t.duration || 0), 0),
      shape: ts.map(t => ({ len: Math.min(40, String(t.title || '').length || 12), d: Math.round(t.duration || 0), note: String(t.notes || '').trim().slice(0, 1200) })) });   // lengths and the track notes, a teaser the artist writes for it (the admin says so)
  }
  if (p._teaser) return json(teaserOf(p));
  const admin = await c.admin();
  if (p._share && !admin) {
    c.ex.waitUntil(c.run('UPDATE shares SET hits=hits+1 WHERE token=?', p._share.token));
    c.ex.waitUntil(shareDev(c, p).catch(() => {}));
    if (!p._share.hits) notify(c, `${p._share.label || 'A private link'} opened “${p.title}”`, `The share link “${p._share.label || 'untitled'}” for “${p.title}” was opened for the first time.`, `A private link for “${p.title}” was opened`);
  }
  const [agg, tracks, appears, shares] = await c.batch([
    c.st(PL_AGG + ' WHERE p.id=? GROUP BY p.id', p.id),
    c.st('SELECT t.* FROM tracks t JOIN playlist_tracks pt ON pt.track_id=t.id WHERE pt.playlist_id=? ORDER BY pt.pos', p.id),
    c.st(`SELECT pt.track_id, p.slug, p.title FROM playlist_tracks pt JOIN playlists p ON p.id=pt.playlist_id
          WHERE pt.track_id IN (SELECT track_id FROM playlist_tracks WHERE playlist_id=?) AND p.id!=?` + (admin ? '' : " AND p.visibility='public'"), p.id, p.id),
    admin ? c.st(`SELECT s.*, u.name AS by_name, m.name AS person, m.color AS person_color, m.role AS person_role, (SELECT COUNT(*) FROM share_devs d WHERE d.token = s.token) AS devs
        FROM shares s LEFT JOIN users u ON u.id = s.created_by LEFT JOIN users m ON m.id = s.user_id WHERE s.playlist_id=? ORDER BY s.created`, p.id)
      : p._member ? c.st('SELECT s.*, (SELECT COUNT(*) FROM share_devs d WHERE d.token = s.token) AS devs FROM shares s WHERE s.playlist_id=? AND s.created_by=? ORDER BY s.created', p.id, p._member.id) : c.st('SELECT 1 WHERE 0=?', 1)]);
  const d = plBrief(agg[0]);
  Object.assign(d, { blurb: p.blurb || '', mood: String(p.mood || '').split(',').filter(Boolean), tracklist: p.tracklist || '' });
  if (p._only) {   // a track link: only its tracks, and the line you wrote for them instead of the release notes
    const keep = tracks.filter(t => p._only.includes(t.id)), all = keep.length === tracks.length; tracks.length = 0; tracks.push(...keep);
    if (!keep.length) throw new Err(410, p._only.length > 1 ? `These tracks aren’t here anymore. Ask ${c.artist} for a new link.` : `This track isn’t here anymore. Ask ${c.artist} for a new link.`);
    /* the written tracklist names tracks the link does not open, unless it opens all of them (one track: its chapters) */
    Object.assign(d, { notes: p._share.note || '', tracklist: all ? d.tracklist : '', count: keep.length, duration: keep.reduce((a, t) => a + (t.duration || 0), 0), only: p._only });
  }
  d.tracks = tracks.map(t => ({ ...trackJson(t, admin), appears: appears.filter(a => a.track_id === t.id).map(({ slug, title }) => ({ slug, title })) }));
  d.can_download = !!await dlVia(c, p);
  d.viewer = admin ? 'admin' : p._member ? 'member' : p._share ? 'link' : p._fan ? 'fan' : 'visitor';   // who is looking, for the "only for you" marks
  if ((p.visibility === 'public' || admin || p._fan) && await shopReady(c)) d.shop = offerOf(p, tracks, await c.settings(), await lowOk(c));
  const s = await c.settings();
  d.donation = s.donation_url ? { url: s.donation_url, note: s.donation_note } : null;
  if (admin || (p._share && p._share.stems) || (p._member && p._member.rights.stems)) d.stems = p.stems || '';   // only the artist hands out stems
  {   // what the artist sent this team member here (also when they came through a track link)
    const mb = p._member || (p._share && await c.member());
    if (mb && mb.role !== FAN_ROLE) {
      d.sent = await c.all('SELECT id, track_id, note, created FROM sends WHERE user_id=? AND playlist_id=? AND created>? ORDER BY created DESC', mb.id, p.id, now() - 14 * 86400);
      if (d.sent.length) c.ex.waitUntil(c.batch([c.st('UPDATE sends SET seen=? WHERE user_id=? AND playlist_id=? AND seen IS NULL', now(), mb.id, p.id),
        c.st('UPDATE sends SET read=? WHERE user_id=? AND playlist_id=? AND read IS NULL', now(), mb.id, p.id)]));
    }
  }
  if (p._member) {
    d.member = { name: p._member.name, role: p._member.role, rights: p._member.rights, owner: p.owner === p._member.id && p._member.rights.playlists };
    d.shares = p._member.rights.share ? shares : [];
    d.listens = !p._member.rights.stats ? [] : await c.all(`SELECT share, track_id, COUNT(*) AS plays, SUM(seconds) AS secs, MAX(CASE WHEN dur>0 THEN maxpos/dur ELSE 0 END) AS reach,
      MAX(done) AS done, MAX(updated) AS last FROM listens WHERE playlist_id=? AND share IN (SELECT token FROM shares WHERE created_by=?) GROUP BY share, track_id`, p.id, p._member.id);
  }
  d.access = await accessNote(c, p, admin, d.can_download, !!d.shop);
  if (p.made_how && d.access && (admin || p._member)) {
    const by = p.made_by ? await c.first('SELECT name FROM users WHERE id=?', p.made_by) : null;
    const me = admin ? p.made_by === '' : p._member && p.made_by === p._member.id;
    const who = me ? 'You' : by ? by.name : c.artist;
    const when = new Date(p.created * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
    const sendTo = p.made_how === 'send' ? (await c.first('SELECT u.name FROM sends s JOIN users u ON u.id = s.user_id WHERE s.playlist_id=? LIMIT 1', p.id))?.name : null;
    const how = { share: `${who} made this page with “Share this track” on ${when}.`, team: `${who} made this playlist on ${when}.`,
      send: `${who} made this page on ${when} to send the track${sendTo ? ` to ${me || admin ? sendTo : 'you'}` : ''}.` }[p.made_how];
    if (how) d.access.who = how + ' ' + d.access.who;
  }
  if (admin) {
    d.shares = shares;
    // per link and track: plays, seconds heard, furthest point, finished, last time
    d.listens = await c.all(`SELECT share, track_id, COUNT(*) AS plays, SUM(seconds) AS secs, MAX(CASE WHEN dur>0 THEN maxpos/dur ELSE 0 END) AS reach,
      MAX(done) AS done, MAX(updated) AS last FROM listens WHERE playlist_id=? GROUP BY share, track_id`, p.id);
    d.people = Object.fromEntries((await c.all(`SELECT id, name, color FROM users WHERE role != ? AND ('u:' || id IN (SELECT share FROM listens WHERE playlist_id=?)
      OR id IN (SELECT user_id FROM shares WHERE playlist_id=?))`, FAN_ROLE, p.id, p.id)).map(u => [u.id, { name: u.name, color: u.color }]));
  }
  if (c._staleKey) d.stale_key = 1;
  return json(d);
}

/* "Who sees this": two short lines on a release page, written for whoever is looking — who can open and play it,
   and who can download. Team members and link holders get counts, never other people's names; you get the names. */
async function accessNote(c, p, admin, canDl, forSale) {
  const pl = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
  /* only you and the team are told who else can open it; a visitor or a link holder reads none of this. The team
     comes from the roles (users_role index) and their own ticks, not from the team_access view, which builds
     everybody's access before it can pick one release */
  const open = p.owner == null ? 1 : 0, vis = p.visibility === 'public' ? 1 : 0;
  const [team, links] = admin || p._member ? await c.batch([
    c.st(`SELECT u.id, u.name, u.role FROM roles r JOIN users u ON u.role = r.name WHERE u.role != ? AND (EXISTS (SELECT 1 FROM json_each(r.releases) j WHERE j.value = ?)
          OR (r.scope = 'all' AND ? = 0 AND ? = 1) OR (r.pub = 1 AND ? = 1 AND ? = 1))
        UNION SELECT u.id, u.name, u.role FROM user_access a JOIN users u ON u.id = a.user_id WHERE a.playlist_id = ? AND u.role != ? ORDER BY 2`,
      FAN_ROLE, p.id, vis, open, vis, open, p.id, FAN_ROLE),
    c.st('SELECT token, label, download, created_by FROM shares WHERE playlist_id=? AND (expires IS NULL OR expires > ?)', p.id, now())]) : [[], []];
  const dlTeam = [];
  for (const u of team) if ((await rightsOf(c, u.role)).download) dlTeam.push(u);
  const dlLinks = links.filter(l => l.download);
  const pubDl = p.download === 'free' ? 'Everyone can download it.' : p.download === 'promo' ? 'Promo-pool DJs can download it after leaving feedback.' : forSale ? 'Downloads are for sale.' : '';
  const v = p.visibility;
  if (admin) {
    const who = { public: 'Public — on the home page, everyone can listen.', unlisted: 'Unlisted — anyone with the address can listen; not on the home page.',
      teaser: 'Teaser — everyone sees the page, nobody else hears the music.', fan: 'Superfans can play it; everyone else sees it locked.',
      private: 'Private — not on the site.' }[v] || '';
    const extra = [team.length && `team: ${team.map(u => u.name).join(', ')}`, links.length && pl(links.length, 'private link')].filter(Boolean).join(' · ');
    const dl = [p.download === 'free' ? 'everyone' : p.download === 'promo' ? 'the promo pool' : '', dlTeam.length && dlTeam.map(u => u.name).join(', '),
      dlLinks.length && pl(dlLinks.length, 'link')].filter(Boolean);
    return { who: who + (extra ? ` Also open to ${extra}.` : ''), dl: dl.length ? `Downloads: ${dl.join(', ')}.` : 'Nobody else can download it.', mode: v };
  }
  let who = '', dl = '';
  const me = p._member, share = p._share;
  if (me) {
    const others = team.filter(u => u.id !== me.id).length, mine = links.filter(l => l.created_by === me.id).length, theirs = links.length - mine;
    if (v === 'private') {
      const rest = [others && `${pl(others, 'other team member')}`, mine && (mine === 1 ? 'the person you sent a link to' : `the ${mine} people you sent links to`), theirs && pl(theirs, 'other private link')].filter(Boolean);
      who = rest.length ? `Not on the public site. Besides you and ${c.artist}, it is open to ${rest.join(', ')}.` : `Only you and ${c.artist} can open this. It is not on the public site.`;
    } else who = { public: 'Everyone can listen to this — it is on the home page.', unlisted: 'Anyone with the address can listen; it is not listed on the site.',
      teaser: 'The public only sees the announcement. You hear the music because you are on the team.',
      fan: 'Superfans can play this; everyone else sees it locked. You have it through the team.' }[v] || '';
    const otherTeam = dlTeam.filter(u => u.id !== me.id).length, myDl = dlLinks.filter(l => l.created_by === me.id).length, alsoN = otherTeam + dlLinks.length - myDl;
    const pub = v === 'fan' ? ' Superfans can only listen.' : v === 'public' || v === 'unlisted' ? ' Visitors can only listen.' : '';
    const and = xs => xs.length < 2 ? xs.join('') : xs.slice(0, -1).join(', ') + ' and ' + xs[xs.length - 1];
    if (p.download === 'free') dl = 'Everyone can download it.';
    else if (!canDl) dl = 'You can listen; your role does not include downloads.';
    else if (!alsoN) dl = `Only ${and(['you', c.artist, ...(myDl ? [myDl === 1 ? 'the link you made with “can download”' : `the ${myDl} links you made with “can download”`] : [])])} can download it.` + pub;
    else dl = `You can download it, and so can ${pl(alsoN, 'other person', 'others')} on the team or with a link.` + pub;
  } else if (share) {
    who = v === 'public' ? 'Everyone can listen to this.' : `This link was made for you${share.label ? ` (${share.label})` : ''}. ${v === 'private' ? 'This page is not on the public site.' : v === 'fan' ? 'Otherwise only superfans can play it.' : v === 'teaser' ? 'The public only sees the announcement.' : 'It is not listed on the site.'}`;
    dl = canDl ? (p.download === 'free' ? 'Everyone can download it.' : 'Your link can download it — the public cannot.') : 'Your link is for listening; downloads are not included.';
  } else if (p._fan) {
    who = 'Only superfans can play this. Everyone else sees it locked.';
    dl = canDl ? pubDl : 'Streaming only — no downloads.';
  } else {
    who = v === 'unlisted' ? 'You have the address — it is not listed on the site.' : '';
    dl = canDl ? pubDl : forSale ? '' : '';
  }
  return who || dl ? { who, dl, mode: v } : null;
}

/* Feedback on a release. Three kinds, one table:
   - a general message ("Leave feedback" on a public release);
   - a timestamped note on a track ("at 3:10 in Gaza…");
   - team chat: on a release opened through a private share link (or by you), messages go to a thread per track or
     for the whole release, and everyone on the team sees them. The share link already says who they are, so there
     is no bot check, and an email address is optional.
   Notes and chat come in bursts, so they get a higher limit and only the first message from someone in half an hour
   sends you an email. */
/* Who wrote a note: an author (kind, ref, name; never an email), taken from the sign-in and never from the request.
   Only a visitor's name is typed, and a visitor is never shown as anyone else. A guest of a private link is named as
   before: what they typed, else the link's label. email is what feedback.email keeps: nothing for you and your team
   on their releases (their messages belong to the team chat), the sign-in's own address for anyone else signed in,
   and a visitor's typed one. The first use of an author for everything people write (local-docs/mycel/network-plan.md). */
async function authorOf(c, p, b) {
  if (await c.admin()) return { kind: 'owner', ref: '', name: c.artist, email: '' };
  const mb = p._me || p._member;   // a team member whose role has no chat writes to you alone, as a stranger's feedback does
  if (mb) return { kind: 'member', ref: mb.id, name: mb.name, email: p._me || mb.rights.chat ? '' : mb.email || '' };
  if (p._share) return { kind: 'guest', ref: p._share.token, name: String(b.name || '').trim().slice(0, 200) || p._share.label || '', email: b.email ? normEmail(b.email) : '' };
  const w = await c.member();
  if (w) return signedAuthor(w);
  return { kind: 'visitor', ref: '', name: String(b.name || '').trim().slice(0, 200), email: normEmail(b.email) };
}
const KNOWN = ['owner', 'member', 'fan'];
/* someone signed in, apart from any release: a superfan by their role (whether or not their pass has a date), else a
   team member. The page's knownAs() gets the same from apiSite's known, so both agree on who is known */
const signedAuthor = w => ({ kind: w.role === FAN_ROLE ? 'fan' : 'member', ref: w.id, name: w.name || String(w.email || '').split('@')[0], email: w.email || '' });   // signed in: no typed address, no human check, nothing of the promo pool

async function apiFeedback(c) {
  const b = await c.body();
  const admin = await c.admin();
  const p = await visible(c, String(b.slug || ''));
  const team = admin || !!p._share || !!(p._member && p._member.rights.chat);
  const track = String(b.track || '').slice(0, 40), at = b.at === '' || b.at == null || !Number.isFinite(+b.at) ? null : Math.max(0, +b.at);
  const note = (!!track && at !== null) || (team && b.chat);
  const who = await authorOf(c, p, b), known = KNOWN.includes(who.kind);
  if (!admin) await guard(c, b, note ? 30 : 8, who.kind === 'visitor');
  const email = who.email;
  const text = String(b.text || '').trim().slice(0, 5000);
  if (text.length < 1 || (!note && text.length < 2)) throw new Err(400, note ? 'Please write the message.' : 'Please write a line of feedback.');
  let t = null;
  if (track) {
    t = await c.first('SELECT t.title FROM playlist_tracks pt JOIN tracks t ON t.id=pt.track_id WHERE pt.playlist_id=? AND pt.track_id=?', p.id, track);
    if (!t) throw new Err(400, 'That track is not on this release.');
  }
  const name = who.name;
  /* one alert per person and release in half an hour. A person is a name or an email; someone who gave neither is told
     apart from the next such visitor by visitorKey() (kept in throttle, which forgets after a day) */
  const anon = !admin && !email && !name ? `note|${p.id}|${await visitorKey(c)}` : '';
  const [contact, recent] = await c.batch([
    c.st('SELECT status FROM contacts WHERE email=?', email),
    anon ? c.st('SELECT COUNT(*) AS n FROM throttle WHERE k=? AND t>?', anon, now() - 1800)
      : c.st("SELECT COUNT(*) AS n FROM feedback WHERE playlist_id=? AND email=? AND name=? AND (at IS NOT NULL OR track_id!='' OR ?) AND created>?", p.id, email, name, team ? 1 : 0, now() - 1800)]);
  const row = b.website ? null : await c.first('INSERT INTO feedback(playlist_id, track_id, email, name, text, created, at, share, who_kind, who_ref) VALUES(?,?,?,?,?,?,?,?,?,?) RETURNING id, created',
    p.id, track, email, name, text, now(), at, await tagOf(c, p), who.kind, who.ref);
  if (row && anon && note) c.ex.waitUntil(c.run('INSERT INTO throttle VALUES(?, ?)', anon, now()));
  /* the answer says nothing about the address: it would tell anyone who is in the promo pool, and hand out its download
     to whoever typed it. Someone in the pool gets the download link by mail, so only the address's owner opens it */
  const status = contact[0] ? contact[0].status : 'unknown', out = { id: row && row.id, created: row && row.created, name, as: who.kind };
  if (!note && !known && status === 'promo' && p.download === 'promo' && mailer(c.env)) {
    const s = await c.settings(), link = `${canonBase(c)}/p/${encodeURIComponent(p.slug)}?g=${await makeGrant(c.env, email, p.id, 'promo')}`;
    c.ex.waitUntil(sendMail(c, email, `Your download: “${p.title}”`, `Hi,\n\nthank you for your feedback on “${p.title}”. You are in ${s.artist}'s promo pool, so here is your download (the link works for 30 days):\n${link}\n\n${s.artist}`).catch(e => console.error(e)));
  }
  const from = `${name ? name + ' ' : ''}${email ? `<${email}>` : ''}`.trim() || 'Someone';
  const where = t ? `${t.title}${at !== null ? ' @ ' + fmtSec(at) : ''}` : (team ? 'the whole release' : '');
  if (row && !admin && !(note && recent[0].n > 0))
    notify(c, note ? `${team ? 'Team chat' : 'Notes'} on “${p.title}”` : `Feedback on “${p.title}”`,
      `${from}${team ? '' : ' — ' + (who.kind === 'fan' ? 'superfan' : who.kind === 'member' ? 'team member, signed in' : status === 'unknown' ? 'not in the promo pool' : status)}\n\n${where ? where + ':\n' : ''}${text}` +
      (note ? '\n\nMore from them in the next half hour shows up on the release page without another email.' : ''),
      note ? `New messages on “${p.title}” (one alert per person in half an hour)` : `New feedback on “${p.title}”`);
  return json(out);
}

/* Listening stats. The player reports each play of a track on a release: seconds actually heard, how far in it got,
   whether it reached the end. A report is updated as the play goes on (same random id). Plays through a private
   link carry that link, so you see what "maya" played; a signed-in team member's plays carry their account
   ('u:<id>'); other plays (visitors, superfans) count without any personal data. Your own listening is not recorded. */
async function apiListen(c) {
  const b = await c.body();
  const w = await c.who();
  if (w && w.owner) return json({ ok: true });   // your own listening isn't counted
  const tag = w && w.id && w.role !== FAN_ROLE ? 'u:' + w.id : null;   // a team member: under their name (superfans count without one)
  const id = String(b.id || ''), sec = Math.max(0, Math.min(+b.sec || 0, 7200)), max = Math.max(0, +b.max || 0), dur = Math.max(0, +b.dur || 0);
  if (!/^[\w-]{12,40}$/.test(id) || sec < 3) return json({ ok: true });
  if (often(c, 'listen', 120, 3600) || often(c, 'listen:' + id, 40, 3600) || fresh(c, id)) return json({ ok: true });   // a brake, see often()
  const p = await visible(c, String(b.slug || ''));
  await c.run(`INSERT INTO listens(id, playlist_id, track_id, share, seconds, maxpos, dur, done, created, updated)
    SELECT ?,?,?,?,?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM playlist_tracks WHERE playlist_id=? AND track_id=?)
    ON CONFLICT(id) DO UPDATE SET seconds=max(seconds, excluded.seconds), maxpos=max(maxpos, excluded.maxpos), done=max(done, excluded.done), updated=excluded.updated`,
    id, p.id, String(b.track || ''), p._share && !p._me ? p._share.token : tag || '', sec, Math.min(max, dur || max), dur, b.done ? 1 : 0, now(), now(), p.id, String(b.track || ''));
  return json({ ok: true });
}

/* Supporters, as on Bandcamp: under a release, the people who bought it (or hold a superfan pass) and chose to be
   shown there, with a line and a favourite track if they like, and a small picture or their initials. Nobody is shown
   without asking: a row exists only once they add themselves, and they can take it away. They are known by the order
   link in their browser (?o=: that one order, if it is of this release), or by their sign-in, when their address was
   confirmed (users.email_ok). An address that was only typed opens nothing, and no other order is ever handed out
   because its address matches: the email itself never leaves the server, and neither does another order's link. */
const COVERS = `(playlist_id=? OR track_id IN (SELECT track_id FROM playlist_tracks WHERE playlist_id=?)
  OR json_valid(lines) AND EXISTS (SELECT 1 FROM json_each(lines) l WHERE json_extract(l.value, '$.playlist_id')=? OR json_extract(l.value, '$.track_id') IN (SELECT track_id FROM playlist_tracks WHERE playlist_id=?)))`;
async function supporterOf(c, p) {
  const first = n => String(n || '').split(/\s+/)[0];
  const o = c.q.get('o') ? await c.first(`SELECT token, kind, tier, email, name FROM orders WHERE token=? AND status='paid' AND kind != 'pass' AND kind != 'tip' AND ${COVERS}`, c.q.get('o'), p.id, p.id, p.id, p.id) : null;
  if (o && o.email) return { email: o.email.toLowerCase(), bought: o, fan: false, can: true, name: first(o.name) };
  const w = await c.who(), u = w && !w.owner && w.email ? await c.first('SELECT email, email_ok, fan_until, nick, name FROM users WHERE id=?', w.id) : null;
  if (!u || !u.email_ok) return { email: '' };
  const email = u.email.toLowerCase();
  const bought = await c.first(`SELECT kind, tier FROM orders WHERE status='paid' AND LOWER(email)=? AND kind != 'pass' AND kind != 'tip' AND ${COVERS}
    ORDER BY kind='release' DESC, paid DESC LIMIT 1`, email, p.id, p.id, p.id, p.id);   // what they own, never the link: that stays with whoever holds it
  const fan = u.fan_until > now();
  return { email, bought, fan, can: !!bought || fan, name: u.nick || first(u.name) };
}
async function apiSupporters(c, slug) {
  const p = await visible(c, slug, true), admin = await c.admin(), me = await supporterOf(c, p);
  const rows = await c.all('SELECT email, name, text, fav, pic, created FROM supporters WHERE playlist_id=? ORDER BY (text IS NOT NULL AND text != \'\') DESC, created', p.id);
  const fans = new Set((await c.all('SELECT email AS e FROM users WHERE email IN (SELECT value FROM json_each(?)) AND fan_until > ?', JSON.stringify(rows.map(r => r.email)), now())).map(r => r.e));   // their own accounts, not every superfan
  const mine = rows.find(r => r.email === me.email);
  return json({ list: rows.map(r => ({ id: admin ? r.email : undefined, name: r.name, text: r.text || '', fav: r.fav || '', pic: r.pic ? '/media/sup/' + r.pic + '.jpg' : '',
      fan: fans.has(r.email), me: r.email === me.email })),
    me: { can: !!me.can, fan: !!me.fan, own: me.bought ? { order: me.bought.token || undefined, kind: me.bought.kind, tier: me.bought.tier } : null, name: mine?.name || me.name,
      row: mine ? { text: mine.text || '', fav: mine.fav || '', pic: mine.pic ? '/media/sup/' + mine.pic + '.jpg' : '' } : null } }, 200, { 'cache-control': 'no-store' });
}
async function apiSupporterSet(c, slug) {
  const p = await visible(c, slug, true), me = await supporterOf(c, p), b = await c.body();
  if (!me.can) throw new Err(403, 'Only people who bought this, or superfans, can add themselves here.');
  const old = await c.first('SELECT pic FROM supporters WHERE playlist_id=? AND email=?', p.id, me.email);
  const dropPic = async () => { if (old?.pic) await c.env.BUCKET.delete('supporters/' + old.pic + '.jpg'); };
  if (b.remove) { await dropPic(); await c.run('DELETE FROM supporters WHERE playlist_id=? AND email=?', p.id, me.email); return json({ ok: true }); }
  const name = String(b.name || '').trim().slice(0, 40);
  if (!name) throw new Err(400, 'Please give a name to show.');
  const text = String(b.text || '').trim().slice(0, 300), fav = String(b.fav || '').slice(0, 40);
  let pic = old?.pic || null;
  if (b.pic === '') { await dropPic(); pic = null; }
  else if (typeof b.pic === 'string' && b.pic.startsWith('data:image/jpeg;base64,')) {
    const bytes = Uint8Array.from(atob(b.pic.slice(23)), ch => ch.charCodeAt(0));
    if (bytes.length > 60000) throw new Err(400, 'That picture is too big.');
    await dropPic(); pic = rid(16);
    await c.env.BUCKET.put('supporters/' + pic + '.jpg', bytes, { httpMetadata: { contentType: 'image/jpeg' } });
  }
  await c.run(`INSERT INTO supporters(playlist_id, email, name, text, fav, pic, created, updated) VALUES(?,?,?,?,?,?,?,?)
    ON CONFLICT(playlist_id, email) DO UPDATE SET name=excluded.name, text=excluded.text, fav=excluded.fav, pic=excluded.pic, updated=excluded.updated`, p.id, me.email, name, text, fav, pic, now(), now());
  return json({ ok: true });
}
/* you: take away someone's picture, or the whole entry */
async function admSupporter(c, slug) {
  const p = await c.first('SELECT id FROM playlists WHERE slug=?', slug), b = await c.body();
  if (!p) throw new Err(404, 'Nothing here.');
  const r = await c.first('SELECT pic FROM supporters WHERE playlist_id=? AND email=?', p.id, String(b.id || ''));
  if (!r) throw new Err(404, 'Not found.');
  if (r.pic) await c.env.BUCKET.delete('supporters/' + r.pic + '.jpg');
  if (b.what === 'pic') await c.run('UPDATE supporters SET pic=NULL WHERE playlist_id=? AND email=?', p.id, b.id);
  else await c.run('DELETE FROM supporters WHERE playlist_id=? AND email=?', p.id, b.id);
  return json({ ok: true });
}

/* Search across tracks for the search box: titles and artists of tracks on public releases (you: on every release).
   Releases, mixes, dates and merch the page already has and searches itself. */
/* search: visitors search the public tracks, read once per Worker and change (ver) and kept, so a search reads no rows
   however often it is asked; the admin searches everything, live */
let SEARCH = null;
async function apiSearch(c) {
  const q = String(c.q.get('q') || '').trim().toLowerCase().slice(0, 60);
  if (q.length < 2) return json({ tracks: [] });
  const admin = await c.admin(), like = '%' + q.replace(/[%_\\]/g, m => '\\' + m) + '%';
  const sql = `SELECT t.id, t.title, t.artist, t.duration, t.cover, p.slug, p.title AS ptitle, p.cover AS pcover FROM tracks t
    JOIN playlist_tracks pt ON pt.track_id = t.id JOIN playlists p ON p.id = pt.playlist_id`;
  let rows;
  if (admin) rows = await c.all(`${sql} WHERE (LOWER(t.title) LIKE ? ESCAPE '\\' OR LOWER(COALESCE(t.artist, '')) LIKE ? ESCAPE '\\')
    ORDER BY (LOWER(t.title) LIKE ? ESCAPE '\\') DESC, p.created DESC LIMIT 60`, like, like, q.replace(/[%_\\]/g, m => '\\' + m) + '%');
  else {
    if (!SEARCH || SEARCH.ver !== c._ver || c._ver == null) SEARCH = { ver: c._ver, rows: await c.all(`${sql} WHERE p.visibility = 'public' ORDER BY p.created DESC`) };
    const low = r => String(r.title || '').toLowerCase(), hit = r => low(r).includes(q) || String(r.artist || '').toLowerCase().includes(q);
    const found = SEARCH.rows.filter(hit);
    rows = [...found.filter(r => low(r).startsWith(q)), ...found.filter(r => !low(r).startsWith(q))].slice(0, 60);
  }
  const seen = new Set();
  return json({ tracks: rows.filter(r => !seen.has(r.id) && seen.add(r.id)).slice(0, 20) });
}

/* the team's threads for a release: everyone who opened it through a share link, and you */
async function apiThread(c, slug) {
  const p = await visible(c, slug);
  const own = await tagOf(c, p);
  if (own === null) return json({ team: false, messages: [] });
  const rows = await c.all(`SELECT f.id, f.track_id, f.at, f.name, f.text, f.created, f.edited, COALESCE(s.color, u.color) AS color, s.avatar,
    COALESCE(s.role, u.role) AS role, f.share = '' AS host, f.share IS NOT NULL AND f.share = ? AS mine
    FROM feedback f LEFT JOIN shares s ON s.token = f.share LEFT JOIN users u ON f.share = 'u:' || u.id WHERE f.playlist_id=?
    AND (f.track_id!='' OR f.at IS NOT NULL OR f.email='') ORDER BY f.created`, own, p.id);
  const votes = await c.all(`SELECT v.track_id, v.v, v.voter, COALESCE(s.label, u.name) AS label, COALESCE(s.color, u.color) AS color FROM votes v
    LEFT JOIN shares s ON 's:' || s.token = v.voter LEFT JOIN users u ON 'u:' || u.id = v.voter WHERE v.playlist_id=?`, p.id);
  const me = await voterOf(c, p);
  const sh = me === 'admin' || p._me ? null : p._share, mb = me === 'admin' ? null : p._me || p._member;
  return json({ team: true, me: sh ? sh.label : mb ? mb.name : c.artist, meta: sh ? { color: sh.color, avatar: sh.avatar, role: sh.role } : mb ? { color: mb.color, role: mb.role } : { host: 1 }, messages: rows,
    votes: votes.map(v => ({ track_id: v.track_id, v: v.v, who: v.voter === 'admin' ? c.artist : v.label || 'Someone', host: v.voter === 'admin' || undefined, color: v.color, mine: v.voter === me })) });
}

/* Superfan chat: one thread per superfan playlist (a message can point at one of its tracks). Superfans see each
   other and the messages you mark for superfans; your messages marked "team only" are seen by you alone. Everyone
   else gets only the thread's shape — how many messages, how long, whether yours, how old — so the locked page can
   show it blurred; the text never leaves the server for them. The team chat of private links is a different table. */
const fanName = u => (u.nick || String(u.name || '').trim().split(/\s+/)[0] || 'Superfan').slice(0, 40);
async function fanChatOf(c, slug) {
  const p = await visible(c, slug, true);
  if (p.visibility !== 'fan') throw new Err(404, 'Nothing here.');
  const admin = await c.admin(), w = await c.who();
  return { p, admin, fan: !admin && !!p._fan && !!w && !!w.id ? w : null };
}
async function apiFanChat(c, slug) {
  const { p, admin, fan } = await fanChatOf(c, slug);
  const rows = await c.all(`SELECT m.id, m.track_id, m.user_id, m.aud, m.text, m.created, m.edited, u.nick, u.name FROM fan_msgs m
    LEFT JOIN users u ON u.id = m.user_id WHERE m.playlist_id=?${admin ? '' : " AND m.aud='fans'"} ORDER BY m.created`, p.id);
  if (!admin && !fan)
    return json({ open: false, n: rows.length, shape: rows.slice(-12).map(m => ({ len: Math.min(240, m.text.length), host: !m.user_id, created: m.created })) });
  const me = admin ? '' : fan.id;
  return json({ open: true, admin, me: admin ? c.artist : fanName(fan), nick: admin ? '' : fan.nick || '',
    messages: rows.map(m => ({ id: m.id, track_id: m.track_id || '', aud: admin ? m.aud : undefined, text: m.text, created: m.created, edited: m.edited,
      name: m.user_id ? fanName(m) : c.artist, host: !m.user_id, mine: m.user_id === me })) });
}
async function apiFanPost(c) {
  const b = await c.body();
  const { p, admin, fan } = await fanChatOf(c, String(b.slug || ''));
  if (!admin && !fan) throw new Err(403, 'The superfan chat is for superfans.');
  const text = String(b.text || '').trim().slice(0, 2000);
  if (!text) throw new Err(400, 'Please write the message.');
  const track = String(b.track || '').slice(0, 40);
  if (track && !await c.first('SELECT 1 AS x FROM playlist_tracks WHERE playlist_id=? AND track_id=?', p.id, track)) throw new Err(400, 'That track is not on this playlist.');
  const uid = admin ? '' : fan.id, aud = admin && b.aud === 'team' ? 'team' : 'fans';
  if (!admin) {
    const r = await c.first('SELECT COUNT(*) AS n, MAX(created) AS last FROM fan_msgs WHERE user_id=? AND created>?', uid, now() - 600);
    if (r.n >= 15) throw new Err(429, 'That’s a lot of messages at once — please wait a few minutes.');
    if (r.last && now() - r.last < 3) throw new Err(429, 'One moment — that was quick.');
  }
  const recent = admin ? null : await c.first('SELECT COUNT(*) AS n FROM fan_msgs WHERE playlist_id=? AND user_id!=\'\' AND created>?', p.id, now() - 1800);
  const row = await c.first('INSERT INTO fan_msgs(playlist_id, track_id, user_id, aud, text, created) VALUES(?,?,?,?,?,?) RETURNING id, created', p.id, track, uid, aud, text, now());
  if (!admin && !recent.n) notify(c, `Superfan chat on “${p.title}”`, `${fanName(fan)} <${fan.email}>\n\n${text}\n\nMore from superfans in the next half hour shows up on the page without another email.`, `New superfan message on “${p.title}”`);
  return json({ id: row.id, created: row.created, name: admin ? c.artist : fanName(fan), aud: admin ? aud : undefined });
}
/* change or delete a superfan chat message: your own; you can delete anyone's and switch your own between team only and superfans */
async function apiFanMsg(c, id, del) {
  const b = del ? {} : await c.body();
  const { p, admin, fan } = await fanChatOf(c, String(del ? c.q.get('slug') || '' : b.slug || ''));
  if (!admin && !fan) throw new Err(403, 'The superfan chat is for superfans.');
  const m = await c.first('SELECT id, user_id FROM fan_msgs WHERE id=? AND playlist_id=?', +id, p.id);
  if (!m) throw new Err(404, 'That message is gone.');
  const own = admin ? m.user_id === '' : m.user_id === fan.id;
  if (!own && !(del && admin)) throw new Err(403, 'You can only change your own messages.');
  if (del) { await c.run('DELETE FROM fan_msgs WHERE id=?', m.id); return json({ ok: true }); }
  if (admin && (b.aud === 'team' || b.aud === 'fans') && b.text == null) { await c.run('UPDATE fan_msgs SET aud=? WHERE id=?', b.aud, m.id); return json({ ok: true, aud: b.aud }); }
  const text = String(b.text || '').trim().slice(0, 2000);
  if (!text) throw new Err(400, 'Please write the message.');
  const t = now();
  await c.run('UPDATE fan_msgs SET text=?, edited=? WHERE id=?', text, t, m.id);
  return json({ ok: true, text, edited: t });
}
/* a superfan's name in the chat (their PayPal name stays private) */
async function apiFanName(c) {
  const w = await c.who();
  if (!w || !w.id || !await c.fan()) throw new Err(403, 'Only for superfans.');
  const nick = String((await c.body()).name || '').trim().replace(/\s+/g, ' ').slice(0, 40);
  if (nick.length < 2) throw new Err(400, 'Please write a name with two letters or more.');
  if (artistNames(await c.settings()).some(n => n.toLowerCase() === nick.toLowerCase())) throw new Err(400, 'Please pick another name.');
  await c.run('UPDATE users SET nick=? WHERE id=?', nick, w.id);
  return json({ ok: true, nick });
}

/* Edit or delete a chat message: everyone can change their own; you can also delete anyone's. */
async function apiMsg(c, id, del) {
  const b = del ? {} : await c.body();
  const p = await visible(c, String(del ? c.q.get('slug') || '' : b.slug || ''));
  const admin = await c.admin();
  const m = await c.first('SELECT id, share FROM feedback WHERE id=? AND playlist_id=?', +id, p.id);
  if (!m) throw new Err(404, 'That message is gone.');
  const tag = await tagOf(c, p), own = m.share != null && tag !== null && m.share === tag;
  if (!own && !(del && admin)) throw new Err(403, 'You can only change your own messages.');
  if (del) { await c.run('DELETE FROM feedback WHERE id=?', m.id); return json({ ok: true }); }
  const text = String(b.text || '').trim().slice(0, 5000);
  if (!text) throw new Err(400, 'Please write the message.');
  const t = now();
  await c.run('UPDATE feedback SET text=?, edited=? WHERE id=?', text, t, m.id);
  return json({ ok: true, text, edited: t });
}

/* Tracklist votes: everyone on the team (each private link, and you) says in / maybe / out per track. */
const voterOf = async (c, p) => p._only ? null : await c.admin() ? 'admin' : p._me ? 'u:' + p._me.id : p._share ? 's:' + p._share.token : p._member && p._member.rights.vote ? 'u:' + p._member.id : null;
async function apiVote(c) {
  const b = await c.body();
  const p = await visible(c, String(b.slug || ''));
  if (!await voterOf(c, p)) throw new Err(403, 'Only the team can vote.');
  const track = String(b.track || ''), v = String(b.v || '');
  if (!['in', 'maybe', 'out', ''].includes(v)) throw new Err(400, 'bad vote');
  if (!await c.first('SELECT 1 FROM playlist_tracks WHERE playlist_id=? AND track_id=?', p.id, track)) throw new Err(400, 'That track is not on this release.');
  const voter = await voterOf(c, p);
  await (v ? c.run('INSERT INTO votes VALUES(?,?,?,?,?) ON CONFLICT(playlist_id, track_id, voter) DO UPDATE SET v=excluded.v, updated=excluded.updated', p.id, track, voter, v, now())
    : c.run('DELETE FROM votes WHERE playlist_id=? AND track_id=? AND voter=?', p.id, track, voter));
  return json({ ok: true });
}
const fmtSec = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

async function apiRequest(c) {
  const b = await c.body();
  await guard(c, b);
  const email = normEmail(b.email);
  await c.batch([
    c.st('INSERT OR IGNORE INTO contacts VALUES(?,?,?,?,?,?)', email, String(b.name || '').slice(0, 200), String(b.role || '').slice(0, 200),
      'requested', String(b.note || '').slice(0, 1000), now()),
    c.st("UPDATE contacts SET status='requested' WHERE email=? AND status='donor'", email)]);
  notify(c, `Promo pool request: ${email}`, `${b.name || ''} <${email}> asked to join the promo pool.${b.role ? '\nRole: ' + b.role : ''}${b.note ? '\n\n' + b.note : ''}`, 'Someone asked to join the promo pool');
  return json({ ok: true });
}

async function apiClaim(c) {
  const b = await c.body();
  await guard(c, b);
  const p = await visible(c, String(b.slug || ''));
  const email = normEmail(b.email);
  if (p.download !== 'promo' || !(await c.settings()).donation_url) throw new Err(400, 'Not available.');
  await c.batch([
    c.st('INSERT OR IGNORE INTO contacts VALUES(?,?,?,?,?,?)', email, String(b.name || '').slice(0, 200), '', 'donor', '', now()),
    c.st('INSERT INTO downloads(track_id, playlist_id, email, fmt, via, created) VALUES(?,?,?,?,?,?)', '', p.id, email, '', 'donation-claimed', now())]);
  notify(c, `Download after donation: “${p.title}”`, `<${email}> said they donated and unlocked “${p.title}”.`, `Download unlocked after a donation: “${p.title}”`);
  return json({ grant: await makeGrant(c.env, email, p.id, 'donation') });
}

/* ---------------------------------------------------------------- tags at download (A5)
   Stored files keep whatever tags they came with (browser uploads have none). On the way out, the worker puts fresh tags
   from the database in front of the stored audio: an ID3v2.3 block before an MP3's frames; "fLaC", the stored STREAMINFO,
   a new comment block and the cover before a FLAC's frames. A title edited a minute ago is in the next download.
   The worker never reads or loops over the audio (the free plan gives 10 ms of CPU per request). What it needs is found
   once per stored file with a few small range reads and saved on the track: where the audio starts (`mp3_at`, `flac_at`;
   -1 if the file can't be read that way, then it goes out as stored), the FLAC's STREAMINFO (`flac_info`) and the CRC-32
   of the audio part alone (`mp3_acrc`, `flac_acrc`). A zip's CRC of header + audio is combined from the two CRCs. */

/* CRC-32 arithmetic as zlib's crc32_combine does it: no reading of the data, a few hundred operations */
const CRC_POLY = 0xedb88320;
const crcMul = (a, b) => { let p = 0; for (let m = 0x80000000; m; m >>>= 1) { if (a & m) p ^= b; b = b & 1 ? (b >>> 1) ^ CRC_POLY : b >>> 1; } return p >>> 0; };
const CRC_X2N = (() => { const t = [1 << 30]; for (let n = 1; n < 32; n++) t.push(crcMul(t[n - 1], t[n - 1])); return t; })();
const crcShift = len => { let p = 0x80000000; for (let k = 3; len > 0; len = Math.floor(len / 2), k++) if (len % 2) p = crcMul(CRC_X2N[k & 31], p); return p; };
/* CRC of A + B from CRC(A), CRC(B) and B's length; and CRC(B) back from CRC(A + B), CRC(A) and B's length */
const crcJoin = (a, b, lenB) => (crcMul(crcShift(lenB), a) ^ b) >>> 0;
const crcTail = (whole, a, lenB) => (whole ^ crcMul(crcShift(lenB), a)) >>> 0;

const fromB64 = s => Uint8Array.from(atob(s), ch => ch.charCodeAt(0));
function cat(parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
const be32 = n => new Uint8Array([n >>> 24, n >>> 16 & 255, n >>> 8 & 255, n & 255]);
const le32 = n => new Uint8Array([n & 255, n >>> 8 & 255, n >>> 16 & 255, n >>> 24]);

/* Where the audio starts in a stored file, and the CRC of the audio part; saved on the track. `budget` limits the range
   reads and the bytes before the audio whose CRC this request may work out ({ reads, bytes }). → null: send the file as stored */
const HEAD_READ = 65536;
async function audioPart(c, t, fmt, budget, wantCrc) {
  const size = t[fmt + '_size'], key = `audio/${t.id}.${fmt}`;
  if (!size || t[fmt + '_at'] === -1) return null;
  const known = t[fmt + '_at'] != null && (fmt === 'mp3' || t.flac_info);
  if (known && (!wantCrc || t[fmt + '_acrc'] != null)) return { at: t[fmt + '_at'], acrc: t[fmt + '_acrc'], info: t.flac_info };
  const read = async (offset, length) => {
    if (budget.reads-- < 1) return null;
    const o = await c.env.BUCKET.get(key, { range: { offset, length } });
    return o && o.size === size ? new Uint8Array(await o.arrayBuffer()) : null;
  };
  const head = await read(0, Math.min(HEAD_READ, size));
  if (!head) return null;
  const at4 = async o => (o + 4 <= head.length ? head.subarray(o, o + 4) : await read(o, 4));
  let at = 0, info = null, ok = true;
  if (fmt === 'mp3') {   // ID3v2 tags at the front, maybe more than one; the LAME Info frame is part of the audio
    for (let i = 0; i < 8; i++) {
      const b = at + 10 <= head.length ? head.subarray(at, at + 10) : await read(at, 10);
      if (!b) return null;
      if (b.length < 10 || b[0] !== 0x49 || b[1] !== 0x44 || b[2] !== 0x33) break;
      at += 10 + ((b[6] & 127) << 21 | (b[7] & 127) << 14 | (b[8] & 127) << 7 | (b[9] & 127)) + (b[5] & 16 ? 10 : 0);
    }
  } else if (String.fromCharCode(...head.subarray(0, 4)) === 'fLaC' && (head[4] & 127) === 0 && head.length >= 42) {
    info = b64(head.subarray(8, 42));
    let o = 4, last = 0;
    for (let i = 0; i < 64 && !last; i++) {   // the header blocks, one after the other
      const b = await at4(o);
      if (!b) return null;
      last = b[0] & 128;
      o += 4 + (b[1] << 16 | b[2] << 8 | b[3]);
    }
    ok = !!last; at = o;
  } else ok = false;
  if (!ok || at >= size) { at = -1; info = null; }
  let acrc = null;
  if (at >= 0) {   // the bytes before the audio: already here if they are few, read only for a zip
    const before = at <= head.length ? head.subarray(0, at) : wantCrc && at <= budget.bytes && budget.reads > 0 ? await read(0, at) : null;
    if (before) { budget.bytes -= before.length; acrc = crcTail(t[fmt + '_crc'] >>> 0, crc32(before), size - at); }
  }
  if (acrc == null && t[fmt + '_acrc'] != null && t[fmt + '_at'] === at) acrc = t[fmt + '_acrc'];
  const same = t[fmt + '_at'] === at && t[fmt + '_acrc'] === acrc && (fmt === 'mp3' || t.flac_info === info);
  Object.assign(t, { [fmt + '_at']: at, [fmt + '_acrc']: acrc }, fmt === 'flac' && { flac_info: info });
  if (!same) c.ex.waitUntil(c.run(`UPDATE tracks SET ${fmt}_at=?, ${fmt}_acrc=?${fmt === 'flac' ? ', flac_info=?' : ''} WHERE id=? AND ${fmt}_size=? AND ${fmt}_crc=?`,
    at, acrc, ...(fmt === 'flac' ? [info] : []), t.id, size, t[fmt + '_crc']).catch(() => {}));
  return at < 0 ? null : { at, acrc, info };
}
/* An original WAV or AIFF goes out as it was uploaded, with fresh tags as chunks at its end (origTail()). The size in bytes 4–7
   changes, so the worker sends 8 new bytes, then the stored file from byte 8, then the tags. Tag chunks the file came with
   (WAV: LIST/INFO, id3; AIFF: ID3, NAME, AUTH, ANNO, (c)) would be read before the fresh ones, so each goes out renamed to
   "JUNK", which players skip: its own bytes stay as they are. That needs a file whose container says its own size truly
   ("RIFF" … "WAVE" or "FORM" … "AIFF"/"AIFC") and whose chunks end where the file ends; anything else (RF64 above 4 GB, a
   wrong size, more data after the end) goes out as stored: orig_at -1. Found once, saved on the track: orig_old (the places
   of the old tag chunks) and orig_acrc (the CRC of the file from byte 8 as it goes out, with the renames). */
const JUNK = enc.encode('JUNK'), OLD_TAGS = { wav: ['id3 ', 'ID3 ', 'LIST:INFO'], aiff: ['ID3 ', 'id3 ', 'NAME', 'AUTH', 'ANNO', '(c) '] };
async function origPart(c, t, budget) {
  const ext = origOf(t), size = t.orig_size, key = `originals/${t.id}.${ext}`;
  if (!ext || t.orig_at === -1) return null;
  if (t.orig_at != null && t.orig_acrc != null) return { at: t.orig_at, acrc: t.orig_acrc, old: JSON.parse(t.orig_old || '[]') };
  const read = async (offset, length) => {
    if (budget.reads-- < 1) return null;
    const o = await c.env.BUCKET.get(key, { range: { offset, length } });
    return o ? new Uint8Array(await o.arrayBuffer()) : null;
  };
  const head = await read(0, Math.min(HEAD_READ, size));
  if (!head) return null;
  const aiff = ext === 'aiff', str = (b, i) => String.fromCharCode(...b.subarray(i, i + 4));
  const u32 = (b, i) => new DataView(b.buffer, b.byteOffset, b.byteLength).getUint32(i, !aiff);
  let ok = t.orig_crc != null && head.length >= 12 && (aiff ? str(head, 0) === 'FORM' && ['AIFF', 'AIFC'].includes(str(head, 8)) : str(head, 0) === 'RIFF' && str(head, 8) === 'WAVE') && u32(head, 4) === size - 8;
  const old = [];
  let o = 12;
  for (let i = 0; ok && o + 8 <= size; i++) {   // the chunks, one after the other: a header is 4 letters and a size
    const b = o + 12 <= head.length ? head.subarray(o, o + 12) : await read(o, Math.min(12, size - o));
    if (!b || b.length < 8 || i > 200) { ok = false; break; }
    const id = str(b, 0), n = u32(b, 4), what = id === 'LIST' && b.length >= 12 ? 'LIST:' + str(b, 8) : id;
    if (OLD_TAGS[ext].includes(what)) old.push(o);
    o += 8 + n + (n % 2);
  }
  ok = ok && (o === size || o === size + 1);   // the last chunk may lack its pad byte
  let acrc = null;
  if (ok) {
    acrc = crcTail(t.orig_crc >>> 0, crc32(head.subarray(0, 8)), size - 8);
    for (const at of old) {   // CRC-32 is linear: renaming 4 bytes changes it by the CRC of the difference, moved to its place
      const was = at + 4 <= head.length ? head.subarray(at, at + 4) : await read(at, 4);
      if (!was) { ok = false; break; }
      const diff = was.map((x, i) => x ^ JUNK[i]);
      acrc = (acrc ^ crcMul(crcShift(size - at - 4), (crc32(diff) ^ crc32(new Uint8Array(4))) >>> 0)) >>> 0;
    }
  }
  if (!ok && budget.reads < 0) return null;   // not enough reads in this request: try again another time
  const at = ok ? 8 : -1, olds = ok && old.length ? JSON.stringify(old) : null;
  if (!ok) acrc = null;
  Object.assign(t, { orig_at: at, orig_acrc: acrc, orig_old: olds });
  c.ex.waitUntil(c.run('UPDATE tracks SET orig_at=?, orig_acrc=?, orig_old=? WHERE id=? AND orig_size=? AND orig_crc=?', at, acrc, olds, t.id, size, t.orig_crc).catch(() => {}));
  return ok ? { at, acrc, old } : null;
}
/* The tags at the end of an original: for a WAV a LIST/INFO chunk (what Windows Explorer shows; UTF-8, as ffmpeg writes it)
   and an "id3 " chunk (iTunes, Traktor, Rekordbox, Serato), for an AIFF an "ID3 " chunk: the same as a WAV or AIFF made in the
   browser (tagChunks() in app.js). A pad byte first if the stored file ends on an odd byte. → [bytes before the cover, the
   cover's place, bytes after it]: the cover's own bytes are not copied */
function origTail(f, cover, aiff, odd) {
  const parts = odd ? [new Uint8Array(1)] : [];
  const chunk = (id, len) => { const hd = new Uint8Array(8), v = new DataView(hd.buffer); hd.set(enc.encode(id)); v.setUint32(4, len, !aiff); return hd; };
  if (!aiff) {
    const info = [['INAM', f.title], ['IART', f.artist], ['IPRD', f.album], ['ITRK', f.n ? (f.total ? `${f.n}/${f.total}` : String(f.n)) : ''],
      ['ICRD', (/^\d{4}/.exec(clean(f.date)) || [''])[0]], ['IGNR', f.genre], ['ICMT', f.comment]].map(([k, v]) => [k, clean(v)]).filter(([, v]) => v)
      .flatMap(([k, v]) => { const t = enc.encode(v + '\0'); return [chunk(k, t.length), t, ...(t.length % 2 ? [new Uint8Array(1)] : [])]; });
    if (info.length) { const body = cat([enc.encode('INFO'), ...info]); parts.push(chunk('LIST', body.length), body); }
  }
  const id3 = id3Head(f, cover), n = id3.length + (cover ? cover.length : 0);
  parts.push(chunk(aiff ? 'ID3 ' : 'id3 ', n), id3);
  return [cat(parts), cover, n % 2 ? new Uint8Array(1) : null];
}

/* a new file was registered: find its layout now, while nothing else is going on in this request */
async function prepTrack(c, id) {
  try {
    const t = await c.first('SELECT * FROM tracks WHERE id=?', id), budget = { reads: 8, bytes: 2e6 };
    if (t) for (const fmt of ['mp3', 'flac']) if (t[fmt + '_size']) await audioPart(c, t, fmt, budget, true);
    if (t && origOf(t)) await origPart(c, t, budget);
  } catch {}
}
const FRESH_LAYOUT = { mp3_at: null, mp3_acrc: null, flac_at: null, flac_acrc: null, flac_info: null, orig_at: null, orig_acrc: null, orig_old: null };

/* The album each track is tagged with: the release being downloaded; from a playlist, the release the track first came out
   on (as "Where your storage goes" counts it: the earliest date, without dates the one made first), else the playlist.
   Only public releases count there, so a file never names a release that is not out yet.
   Number and total count the release's tracks that have audio. → Map(track id → album) */
async function albumsFor(c, ids, ctx) {
  const rows = await c.all(`SELECT pt.track_id AS tid, p.id, p.kind, p.title, p.artist, p.label, p.catno, p.date, p.cover, p.credit, p.created,
      (SELECT COUNT(*) FROM playlist_tracks x JOIN tracks y ON y.id=x.track_id WHERE x.playlist_id=p.id AND y.mp3_size>0 AND x.pos<pt.pos) + 1 AS n,
      (SELECT COUNT(*) FROM playlist_tracks x JOIN tracks y ON y.id=x.track_id WHERE x.playlist_id=p.id AND y.mp3_size>0) AS total
    FROM playlist_tracks pt JOIN playlists p ON p.id=pt.playlist_id WHERE pt.track_id IN (SELECT value FROM json_each(?)) AND (p.id=? OR (p.kind IN ('release','mix') AND p.visibility='public'))`,
  JSON.stringify(ids), ctx?.id || '');
  const rank = r => [r.id === ctx?.id && isRel(r) ? 0 : 1, isRel(r) ? 0 : 1, r.date ? 0 : 1, r.date || '', r.created || 0];
  const before = (a, b) => { const x = rank(a), y = rank(b); for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] < y[i]; return false; };
  const out = new Map();
  for (const r of rows) if (!out.has(r.tid) || before(r, out.get(r.tid))) out.set(r.tid, r);
  return out;
}

/* what goes into the tags, the same fields as `mycel.py tag` */
function tagFields(t, a, s, home) {
  a = a || {};
  return { title: t.title, artist: t.artist || a.artist || s.artist, album: a.title, albumArtist: a.artist || s.artist, n: a.n, total: a.total,
    date: t.year || a.date || '', label: a.label, catno: a.catno, isrc: t.isrc, bpm: t.bpm, key: t.key, remixer: t.remixer, genre: t.genre,
    comment: a.credit, url: home };
}
const clean = v => (v == null ? '' : String(v).replace(/\0/g, '').trim());

/* ID3v2.3 (read by Windows, Traktor, Serato and Rekordbox): text in Latin-1 when it is plain ASCII, else UTF-16 with a BOM.
   The cover's bytes are not copied: the block is returned without them, they follow it. */
function id3Head(f, cover) {
  const plain = s => /^[\x20-\x7e]*$/.test(s);
  const str = (s, wide) => (wide ? cat([new Uint8Array([0xff, 0xfe]), new Uint8Array(new Uint16Array([...s].flatMap(ch => { const x = ch.codePointAt(0); return x > 0xffff ? [0xd800 + ((x - 0x10000) >> 10), 0xdc00 + ((x - 0x10000) & 1023)] : [x]; })).buffer)]) : enc.encode(s));
  const frame = (id, body, extra = 0) => cat([enc.encode(id), be32(body.length + extra), new Uint8Array(2), body]);
  const frames = [];
  const text = (id, v) => { v = clean(v); if (v) { const w = !plain(v); frames.push(frame(id, cat([new Uint8Array([w ? 1 : 0]), str(v, w)]))); } };
  const txxx = (d, v) => { v = clean(v); if (v) { const w = !plain(v); frames.push(frame('TXXX', cat([new Uint8Array([w ? 1 : 0]), str(d, w), new Uint8Array(w ? 2 : 1), str(v, w)]))); } };
  text('TIT2', f.title); text('TPE1', f.artist); text('TALB', f.album); text('TPE2', f.albumArtist);
  if (f.n) text('TRCK', f.total ? `${f.n}/${f.total}` : f.n);
  const d = /^(\d{4})(?:-(\d\d)-(\d\d))?/.exec(clean(f.date));
  if (d) { text('TYER', d[1]); if (d[2]) text('TDAT', d[3] + d[2]); }
  text('TPUB', f.label); txxx('CATALOGNUMBER', f.catno); text('TSRC', f.isrc); text('TBPM', f.bpm); text('TKEY', f.key);
  text('TPE4', f.remixer); text('TCON', f.genre);
  const note = clean(f.comment);
  if (note) { const w = !plain(note); frames.push(frame('COMM', cat([new Uint8Array([w ? 1 : 0]), enc.encode('eng'), str('', w), new Uint8Array(w ? 2 : 1), str(note, w)]))); }
  if (f.url) frames.push(frame('WOAR', enc.encode(f.url.replace(/[^\x21-\x7e]/g, ch => encodeURIComponent(ch)))));
  if (cover) frames.push(frame('APIC', cat([new Uint8Array([0]), enc.encode('image/jpeg'), new Uint8Array([0, 3, 0])]), cover.length));
  const body = cat(frames), n = body.length + (cover ? cover.length : 0);
  return cat([enc.encode('ID3'), new Uint8Array([3, 0, 0, n >>> 21 & 127, n >>> 14 & 127, n >>> 7 & 127, n & 127]), body]);
}

/* FLAC: "fLaC", the stored STREAMINFO, Vorbis comments, and the cover as a PICTURE block (front cover) whose bytes follow */
function flacHead(f, info, cover) {
  const block = (type, last, len) => new Uint8Array([(last ? 128 : 0) | type, len >>> 16 & 255, len >>> 8 & 255, len & 255]);
  const kv = Object.entries({ TITLE: f.title, ARTIST: f.artist, ALBUM: f.album, ALBUMARTIST: f.albumArtist, TRACKNUMBER: f.n, TRACKTOTAL: f.n && f.total,
    DATE: f.date, LABEL: f.label, ORGANIZATION: f.label, CATALOGNUMBER: f.catno, ISRC: f.isrc, BPM: f.bpm, INITIALKEY: f.key, REMIXER: f.remixer,
    GENRE: f.genre, COMMENT: f.comment, URL: f.url }).map(([k, v]) => [k, clean(v)]).filter(([, v]) => v).map(([k, v]) => enc.encode(`${k}=${v}`));
  const vendor = enc.encode('Mycel');
  const vc = cat([le32(vendor.length), vendor, le32(kv.length), ...kv.flatMap(b => [le32(b.length), b])]);
  const parts = [enc.encode('fLaC'), block(0, false, 34), fromB64(info), block(4, !cover, vc.length), vc];
  if (cover) {
    const [w, h] = jpegSize(cover), mime = enc.encode('image/jpeg');
    const pic = cat([be32(3), be32(mime.length), mime, be32(0), be32(w), be32(h), be32(24), be32(0), be32(cover.length)]);
    parts.push(block(6, true, pic.length + cover.length), pic);
  }
  return cat(parts);
}
/* width and height from a JPEG's frame header: a walk over its markers, not over the picture */
function jpegSize(b) {
  for (let o = 2; o + 9 < b.length && b[o] === 0xff;) {
    const m = b[o + 1];
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return [b[o + 7] << 8 | b[o + 8], b[o + 5] << 8 | b[o + 6]];
    o += 2 + (b[o + 2] << 8 | b[o + 3]);
  }
  return [0, 0];
}

/* the CRC-32 of each cover, worked out once per cover (a cover's name never gets other bytes) → Map(name → crc) */
async function coverCrcs(c, covers) {
  const names = [...covers.keys()], out = new Map();
  if (!names.length) return out;
  for (const r of await c.all('SELECT name, crc FROM cover_crc WHERE name IN (SELECT value FROM json_each(?))', JSON.stringify(names))) out.set(r.name, r.crc >>> 0);
  const fresh = names.filter(n => !out.has(n));
  for (const n of fresh) out.set(n, crc32(covers.get(n)));
  if (fresh.length) c.ex.waitUntil(c.batch(fresh.map(n => c.st('INSERT OR REPLACE INTO cover_crc(name, crc) VALUES(?, ?)', n, out.get(n)))).catch(() => {}));
  return out;
}

/* Each file of a download: { key, from, head: [bytes, ...], size, crc }. `head` goes out first, then the stored file from
   byte `from`. A file whose layout is not known (yet) goes out as stored: head empty, from 0. crc only with wantCrc (zips).
   ctx: the release or playlist being downloaded. At most COVER_MAX covers per request; further tracks get none.
   withId3: each entry also gets `id3` (the ID3 block and the cover after it), whatever the layout: for WAV and AIFF made in
   the browser. */
const COVER_MAX = 8;
async function tagEntries(c, list, ctx, wantCrc, withId3) {   // list: [{ t, fmt }]
  const s = await c.settings(), home = canonBase(c) + '/';
  const albums = await albumsFor(c, [...new Set(list.map(x => x.t.id))], ctx);
  const budget = { reads: wantCrc ? 8 : 6, bytes: 1e6 };
  const parts = await Promise.all(list.map(x => (ORIG_EXTS.includes(x.fmt) ? origPart(c, x.t, budget) : audioPart(c, x.t, x.fmt, budget, wantCrc)).catch(() => null)));
  const coverOf = x => { const a = albums.get(x.t.id); return a && isRel(a) ? a.cover || x.t.cover : x.t.cover || a?.cover || ctx?.cover; };
  const names = [...new Set(list.filter((x, i) => withId3 || parts[i] && (!wantCrc || parts[i].acrc != null)).map(coverOf).filter(Boolean))].slice(0, COVER_MAX);
  const covers = new Map((await Promise.all(names.map(async n => {
    const o = await c.env.BUCKET.get(`covers/${n}.jpg`);
    return o && [n, new Uint8Array(await o.arrayBuffer())];
  }))).filter(Boolean));
  const crcs = wantCrc ? await coverCrcs(c, covers) : new Map();
  const out = list.map((x, i) => {
    const { t, fmt } = x, p = parts[i], stored = sizeOf(t, fmt);
    const name = coverOf(x), cover = covers.get(name) || null, f = tagFields(t, albums.get(t.id), s, home);
    if (ORIG_EXTS.includes(fmt)) {   // the original: 8 new bytes (its size), the stored file from byte 8 with old tag chunks renamed, the tags (origPart())
      const key = `originals/${t.id}.${fmt}`, crc = t.orig_crc == null ? null : t.orig_crc >>> 0;
      if (!p) return { key, segs: [{ offset: 0, length: stored }], size: stored, crc, tag: 'stored' };
      const [t1, cv, t2] = origTail(f, cover, fmt === 'aiff', stored % 2), tail = [t1, cv, t2].filter(Boolean);
      const tlen = tail.reduce((n, b) => n + b.length, 0), size = stored + tlen, top = cat([enc.encode(fmt === 'wav' ? 'RIFF' : 'FORM'), new Uint8Array(4)]);
      new DataView(top.buffer).setUint32(4, size - 8, fmt === 'wav');
      const segs = [top];
      let at = 8;
      for (const o of p.old) { if (o > at) segs.push({ offset: at, length: o - at }); segs.push(JUNK); at = o + 4; }
      segs.push({ offset: at, length: stored - at }, ...tail);
      const e = { key, segs, size, tag: `o${crc32(t1).toString(16)}${p.old.length ? 'j' + p.old.length : ''}-${cover ? name : ''}` };
      if (wantCrc) {
        let tc = crc32(t1);
        if (cv) tc = crcJoin(tc, crcs.get(name), cv.length);
        if (t2) tc = crcJoin(tc, crc32(t2), t2.length);
        e.crc = crcJoin(crcJoin(crc32(top), p.acrc >>> 0, stored - 8), tc, tlen);
      }
      return e;
    }
    const key = `audio/${t.id}.${fmt}`;
    const id3 = withId3 && (cover ? [id3Head(f, cover), cover] : [id3Head(f, null)]);
    if (!p || (wantCrc && p.acrc == null)) return { key, segs: [{ offset: 0, length: stored }], size: stored, crc: t[fmt + '_crc'] >>> 0, id3, tag: 'stored' };
    const pre = fmt === 'mp3' ? id3Head(f, cover) : flacHead(f, p.info, cover), head = cover ? [pre, cover] : [pre];
    const hlen = pre.length + (cover ? cover.length : 0), alen = stored - p.at, pcrc = crc32(pre);
    const e = { key, segs: [...head, { offset: p.at, length: alen }], size: hlen + alen, tag: `${pcrc.toString(16)}-${cover ? name : ''}`, id3 };
    if (wantCrc) e.crc = crcJoin(cover ? crcJoin(pcrc, crcs.get(name), cover.length) : pcrc, p.acrc >>> 0, alen);
    return e;
  });
  out.covers = covers; out.crcs = crcs;   // the zip's cover.jpg is usually one of them: no second read
  return out;
}

/* One file with fresh tags, with range requests (resume) mapped onto tags + stored audio. ?as=retag gives the stored file
   as it is (for `mycel.py tag`). ?tags=id3 (with a FLAC, for a WAV or AIFF made in the browser) puts the ID3 block the
   page writes into that file in front of the FLAC; the page takes it off again before it decodes the FLAC. */
async function serveTagged(c, t, fmt, ctx, name) {
  const orig = ORIG_EXTS.includes(fmt), key = orig ? `originals/${t.id}.${fmt}` : `audio/${t.id}.${fmt}`;
  const raw = () => serveObject(c, key, { name, cache: 'no-store' });
  if (c.q.get('as') === 'retag') return raw();
  const withId3 = fmt === 'flac' && c.q.get('tags') === 'id3';
  const [e] = await tagEntries(c, [{ t, fmt }], ctx, false, withId3);
  if (withId3) { e.size += e.id3.reduce((n, b) => n + b.length, 0); e.segs = [...e.id3, ...e.segs]; e.tag = 'id3-' + e.tag; }
  if (e.tag === 'stored') return raw();   // nothing in front: R2's own answer
  const total = e.size;
  const type = withId3 ? 'application/octet-stream' : { flac: 'audio/flac', mp3: 'audio/mpeg', wav: 'audio/wav', aiff: 'audio/aiff' }[fmt];
  const h = new Headers({ 'content-type': type, 'accept-ranges': 'bytes', 'cache-control': 'no-store',
    'content-disposition': disposition(name), etag: `"${e.tag}-${((orig ? t.orig_crc : t[fmt + '_crc']) >>> 0).toString(16)}"` });
  if (c.req.method === 'HEAD') { h.set('content-length', String(total)); return new Response(null, { headers: h }); }
  let start = 0, end = total - 1, status = 200;
  const m = /^bytes=(\d*)-(\d*)$/.exec((c.req.headers.get('range') || '').trim());
  if (m && (m[1] || m[2])) {
    if (m[1]) { start = +m[1]; if (m[2]) end = Math.min(+m[2], total - 1); } else start = Math.max(0, total - +m[2]);
    if (start >= total || end < start) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${total}` } });
    status = 206; h.set('content-range', `bytes ${start}-${end}/${total}`);
  }
  /* the pieces of the asked range, in order: bytes made here, and ranges of the stored file */
  const len = end - start + 1, pieces = [];
  for (let o = 0, i = 0; i < e.segs.length && o <= end; i++) {
    const g = e.segs[i], n = g.length, a = Math.max(start, o), z = Math.min(end + 1, o + n);
    if (z > a) pieces.push(g instanceof Uint8Array ? g.subarray(a - o, z - o) : { offset: g.offset + a - o, length: z - a });
    o += n;
  }
  h.set('content-length', String(len));
  if (pieces.length === 1 && !(pieces[0] instanceof Uint8Array)) {   // only audio: R2's own stream, untouched
    const o = await c.env.BUCKET.get(e.key, { range: pieces[0] });
    if (!o) throw new Err(404, 'not found');
    return new Response(o.body, { status, headers: h });
  }
  const { readable, writable } = new FixedLengthStream(len);
  c.ex.waitUntil((async () => {
    let w = writable.getWriter();
    for (const p of pieces) {
      if (p instanceof Uint8Array) { await w.write(p); continue; }
      w.releaseLock();
      const o = await c.env.BUCKET.get(e.key, { range: p });
      if (!o) throw new Error('stored file missing');
      await o.body.pipeTo(writable, { preventClose: true });
      w = writable.getWriter();
    }
    await w.close();
  })().catch(err => writable.abort(err).catch(() => {})));
  return new Response(readable, { status, headers: h });
}

async function dlContext(c) {
  const p = await visible(c, c.q.get('p') || '');
  const via = await dlVia(c, p);
  if (!via) throw new Err(403, 'Downloads for this release are locked.');
  const tracks = (await c.all('SELECT t.* FROM tracks t JOIN playlist_tracks pt ON pt.track_id=t.id WHERE pt.playlist_id=? AND t.mp3_size>0 ORDER BY pt.pos', p.id)).filter(t => !p._only || p._only.includes(t.id));
  return { p, via, tracks, artist: p.artist || (await c.settings()).artist };
}
/* the format a download asks for, if this track has it: WAV or AIFF only as its stored original (else the page makes them
   from the FLAC, see convertDownload() in app.js), FLAC where there is one, else MP3 */
const pickFmt = (t, want) => (ORIG_EXTS.includes(want) && origOf(t) === want ? want : (want === 'flac' || ORIG_EXTS.includes(want)) && t.flac_size ? 'flac' : 'mp3');
/* a zip in the originals' format: each track's original where it has one in that format (and its CRC is known), else its FLAC */
const zipFmt = (t, want) => (ORIG_EXTS.includes(want) && origOf(t) === want && t.orig_crc != null ? want : pickFmt(t, want === 'mp3' ? 'mp3' : 'flac'));
const logDownload = (c, track, p, via, fmt) => c.ex.waitUntil(c.run('INSERT INTO downloads(track_id, playlist_id, email, fmt, via, created) VALUES(?,?,?,?,?,?)',
  track, p.id, via.email, fmt, via.via, now()));

async function dlTrack(c, tid) {
  const { p, via, tracks, artist } = await dlContext(c);
  const t = tracks.find(t => t.id === tid);
  if (!t) throw new Err(404, 'not found');
  const fmt = pickFmt(t, c.q.get('fmt'));
  if (dlStart(c) && c.q.get('as') !== 'retag' && !await zipPassOk(c, 'p:' + p.id)) logDownload(c, tid, p, via, c.q.get('as') || fmt);
  return serveTagged(c, t, fmt, p, safeName(`${t.artist || artist} - ${t.title}`) + '.' + fmt);
}

/* A stored (uncompressed) zip streamed straight from R2, each file with fresh tags in front (tagEntries). The CRCs are
   combined from saved ones, so the Worker never reads the audio. */
async function dlZip(c) {
  const { p, via, tracks, artist } = await dlContext(c);
  if (!tracks.length) throw new Err(404, 'Nothing to download yet.');
  const fmt = ['flac', ...ORIG_EXTS].includes(c.q.get('fmt')) ? c.q.get('fmt') : 'mp3';  // FLAC (or the original) where the source was lossless, MP3 otherwise
  const list = tracks.map((t, i) => ({ t, fmt: zipFmt(t, fmt), name: safeName(`${String(i + 1).padStart(2, '0')} ${t.artist || artist} - ${t.title}`) }));
  const filename = safeName(`${artist} - ${p.title}`) + '.zip';
  if (c.q.has('list')) return zipList(c, 'p:' + p.id, list, p.cover, filename, () => logDownload(c, '*', p, via, fmt), (x, z) => {
    const q = new URLSearchParams(c.q); q.delete('list'); q.set('fmt', x.fmt); q.set('z', z);
    return `/dl/${x.t.id}?${q}`;
  });
  const tagged = await tagEntries(c, list, p, true);
  const entries = list.map((x, i) => ({ ...tagged[i], name: x.name + '.' + x.fmt }));
  logDownload(c, '*', p, via, fmt);
  return zipResponse(c, entries, p.cover, filename, tagged);
}

/* The zip made in the visitor's browser (zipInPage() in app.js): each file is fetched like a single download, so the
   worker's CPU stays per file, not per zip. ?list=1 gives names and sizes and counts nothing, so the page can choose (too big
   for this device: the worker's zip below, as before). ?list=2 counts the download once, like the worker's zip, and gives
   each file's address with a pass (z, signed, for this release or order only, ZIP_PASS_H hours), so the files themselves
   are not counted again. Without a valid pass a file counts as always. */
const ZIP_PASS_H = 6;
async function zipPassOk(c, scope) {
  const [exp, sig] = String(c.q.get('z') || '').split('.');
  return +exp > now() && !!sig && await same(sig, await sign(c.env, 'zip', scope, exp));
}
async function zipList(c, scope, list, cover, filename, count, url) {   // list: [{ t, fmt, name }]
  let z = null;
  if (c.q.get('list') === '2') {
    await count();
    const exp = Math.floor(now()) + ZIP_PASS_H * 3600;
    z = exp + '.' + await sign(c.env, 'zip', scope, exp);
  }
  return json({ file: filename, cover: cover ? `/media/c/${cover}.jpg` : null,
    files: list.map(x => ({ name: x.name + '.' + x.fmt, size: sizeOf(x.t, x.fmt), ...(z && { url: url(x, z) }) })) });
}

async function zipResponse(c, entries, cover, filename, known) {
  if (cover) {
    let bytes = known?.covers.get(cover), crc = known?.crcs.get(cover);
    if (!bytes) { const obj = await c.env.BUCKET.get(`covers/${cover}.jpg`); bytes = obj && new Uint8Array(await obj.arrayBuffer()); }
    if (bytes && crc == null) crc = (await coverCrcs(c, new Map([[cover, bytes]]))).get(cover);
    if (bytes) entries.push({ name: 'cover.jpg', bytes, size: bytes.length, crc });
  }
  /* Zip64 when the zip passes 4 GB (a release of originals can): then every entry carries its sizes and place as 64-bit
     numbers in an extra field, and a zip64 end record comes before the usual one. Below 4 GB the bytes are as before. */
  const total0 = entries.reduce((n, e) => n + 30 + 46 + 2 * enc.encode(e.name).length + e.size, 22);
  const z64 = total0 > 0xfffffffe, M = 0xffffffff;
  const u64 = (v, o, n) => { v.setUint32(o, n % 2 ** 32, true); v.setUint32(o + 4, Math.floor(n / 2 ** 32), true); };
  let offset = 0;
  const central = [];
  for (const e of entries) {
    const name = enc.encode(e.name), lx = z64 ? 20 : 0, cx = z64 ? 28 : 0;
    e.header = new Uint8Array(30 + name.length + lx);
    const v = new DataView(e.header.buffer);
    v.setUint32(0, 0x04034b50, true); v.setUint16(4, z64 ? 45 : 20, true); v.setUint16(6, 0x0800, true); v.setUint16(12, 0x21, true);
    v.setUint32(14, e.crc, true); v.setUint32(18, z64 ? M : e.size, true); v.setUint32(22, z64 ? M : e.size, true); v.setUint16(26, name.length, true);
    v.setUint16(28, lx, true);
    e.header.set(name, 30);
    if (z64) { const o = 30 + name.length; v.setUint16(o, 1, true); v.setUint16(o + 2, 16, true); u64(v, o + 4, e.size); u64(v, o + 12, e.size); }
    const cd = new Uint8Array(46 + name.length + cx), w = new DataView(cd.buffer);
    w.setUint32(0, 0x02014b50, true); w.setUint16(4, z64 ? 45 : 20, true); w.setUint16(6, z64 ? 45 : 20, true); w.setUint16(8, 0x0800, true); w.setUint16(14, 0x21, true);
    w.setUint32(16, e.crc, true); w.setUint32(20, z64 ? M : e.size, true); w.setUint32(24, z64 ? M : e.size, true); w.setUint16(28, name.length, true);
    w.setUint16(30, cx, true);
    w.setUint32(42, z64 ? M : offset, true);
    cd.set(name, 46);
    if (z64) { const o = 46 + name.length; w.setUint16(o, 1, true); w.setUint16(o + 2, 24, true); u64(w, o + 4, e.size); u64(w, o + 12, e.size); u64(w, o + 20, offset); }
    central.push(cd);
    offset += e.header.length + e.size;
  }
  const cdSize = central.reduce((n, b) => n + b.length, 0), ends = [];
  if (z64) {
    const r = new Uint8Array(56 + 20), rv = new DataView(r.buffer);
    rv.setUint32(0, 0x06064b50, true); u64(rv, 4, 44); rv.setUint16(12, 45, true); rv.setUint16(14, 45, true);
    u64(rv, 24, entries.length); u64(rv, 32, entries.length); u64(rv, 40, cdSize); u64(rv, 48, offset);
    rv.setUint32(56, 0x07064b50, true); u64(rv, 64, offset + cdSize); rv.setUint32(72, 1, true);
    ends.push(r);
  }
  const end = new Uint8Array(22), ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, z64 ? 0xffff : entries.length, true); ev.setUint16(10, z64 ? 0xffff : entries.length, true);
  ev.setUint32(12, z64 ? M : cdSize, true); ev.setUint32(16, z64 ? M : offset, true);
  ends.push(end);
  const total = offset + cdSize + ends.reduce((n, b) => n + b.length, 0);
  const { readable, writable } = new FixedLengthStream(total);
  /* CPU per file counts on the free plan, not bytes: per file one writer for the bytes before the audio (written one after
     the other, only the last one waited for), then R2's stream piped straight through (an original: a few ranges, with
     bytes between them and its tags after them); the end of the zip in one write */
  const put = async parts => {
    const w = writable.getWriter();
    for (let i = 0; i < parts.length - 1; i++) w.write(parts[i]).catch(() => {});
    await w.write(parts[parts.length - 1]);
    w.releaseLock();
  };
  c.ex.waitUntil((async () => {
    for (const e of entries) {
      let bytes = [e.header];
      for (const g of e.bytes ? [e.bytes] : e.segs) {
        if (g instanceof Uint8Array) { bytes.push(g); continue; }
        await put(bytes); bytes = [];
        const o = await c.env.BUCKET.get(e.key, g.offset ? { range: g } : {});
        if (!o) throw new Error('stored file missing');
        await o.body.pipeTo(writable, { preventClose: true });
      }
      if (bytes.length) await put(bytes);
    }
    const w = writable.getWriter(); await w.write(cat([...central, ...ends])); await w.close();
  })().catch(err => writable.abort(err).catch(() => {})));
  return new Response(readable, { headers: { 'content-type': 'application/zip', 'cache-control': 'no-store',
    'content-disposition': disposition(filename) } });
}

/* ---------------------------------------------------------------- shop: digital downloads paid with SumUp or PayPal
   Admin → Sell your music switches it: off, only you (signed in as admin), or everyone; payments go to the PayPal sandbox or the
   live account. Secrets (pasted into Cloudflare): PAYPAL_CLIENT_ID + PAYPAL_SECRET (live),
   PAYPAL_SANDBOX_CLIENT_ID + PAYPAL_SANDBOX_SECRET (test money); for SumUp SUMUP_API_KEY + SUMUP_MERCHANT_CODE (live),
   SUMUP_SANDBOX_API_KEY + SUMUP_SANDBOX_MERCHANT_CODE (test money). Either provider is enough, both work side by side.
   A release has an MP3 price; a track has its own price or the default one. Lossless costs LOSSLESS_EXTRA more ('extra', as every site starts), the same
   ('same'), or what the artist set (shop_lossless holds cents, '150').
   Only tracks with the "for sale" tick are sold: preset on for the artist's own tracks and remixes (the name or an alias in
   Admin → Your page → Profile), off for other
   artists' tracks and their remixes, and off for a mix or live set (kind 'mix': mostly other people's music), which the
   default price never puts on sale: only its own tick or a price of its own does. The buyer is sent to PayPal, comes back to /shop/return, and the Worker captures
   the payment with PayPal itself before any download opens. Each order gets a personal link (/order/<token>). */
/* Nothing in the shop costs less than 1 €, whoever takes the payment: SumUp takes none below it. Prices from before this
   rule are never changed by themselves; they go on selling through PayPal (offerOf, payMode) until the artist raises them. */
const PRICE_MIN = 100;
const LOSSLESS_EXTRA = 100, ORDER_DAYS = 30, DL_MAX = 10;
const LL_MAX = 10000, LL_OK = v => v === 'same' || v === 'extra' || (/^[1-9]\d{0,4}$/.test(v) && +v <= LL_MAX);
const llExtra = s => { const v = String(s.shop_lossless); return v === 'same' ? 0 : v !== 'extra' && LL_OK(v) ? +v : LOSSLESS_EXTRA; };   // anything unreadable counts as the standard amount
/* the artist's name and aliases (Admin → Your page → Profile), as one regex alternative for whole-word matches */
const artistNames = s => [s.artist, ...String(s.aliases || '').split(',')].map(x => x.trim()).filter(Boolean);
const namesRx = s => artistNames(s).map(n => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') || '(?!)';
function autoSale(t, p, s) {   // yours: your track, or the release artist's own track (an alias of yours) unless it is a various-artists release
  if (p.kind === 'mix') return p.price > 0 || t.price > 0;   // a mix is sold only when the artist priced it (or ticks it: then sale is set and this is not asked)
  const title = t.title || '', who = t.artist || p.artist || s.artist, me = namesRx(s);
  if (new RegExp(`\\b(?:${me})\\b[^()]*\\b(remix|rework|version|edit)\\b`, 'i').test(title)) return true;   // also (Name Other Remix)
  if (new RegExp(`\\((?![^)]*\\b(?:${me})\\b)[^)]*\\b(remix|rework)\\b[^)]*\\)`, 'i').test(title)) return false;
  return new RegExp(`\\b(?:${me})\\b`, 'i').test(who) || (!!p.artist && who === p.artist && !/^(various|va\b|v\.a\.)/i.test(p.artist));
}
const forSale = (t, p) => t.mp3_size > 0 && (t.sale == null ? autoSale(t, p, SITE) : !!t.sale);
/* may this track go out in the whole release? Ticked, or the artist's own: a track taken off sale only to sell the whole
   counts, somebody else's remix does not (it is not the artist's to sell) */
const mayWhole = (t, p) => t.mp3_size > 0 && (!!t.sale || autoSale(t, p, SITE));
/* what the whole release holds when it is sold: with "Sell only as a whole" (whole_only) every track that may go out in
   it, else every track for sale */
const inWhole = (t, p) => p.whole_only ? mayWhole(t, p) : forSale(t, p);
const softEmail = e => { try { return e ? normEmail(e) : ''; } catch { return ''; } };
const hasLossless = t => !!(t.lossless && t.flac_size);
const FMT_NAME = { flac: 'FLAC', wav: 'WAV', aiff: 'AIFF', mp3: 'MP3' };
const euro = cents => (cents / 100).toFixed(2).replace('.', ',') + ' €';
const orderNo = o => `${new Date(o.created * 1000).getUTCFullYear()}-${String(o.id).padStart(4, '0')}`;
/* "open to everyone" holds with real money only: on test money anyone can pay with a sandbox account or test card of
   their own, and would get the real files. So on test money the shop is the artist's alone, as "only me" is, unless
   every way to pay goes to a stand-in on this computer (the checks in tools/upload_test), where no stranger can pay */
async function shopOpen(c) { const s = await c.settings(); return s.shop === 'on' && (s.shop_env === 'live' || localMoney(c.env)) || (s.shop !== 'off' && await c.admin()); }
const localMoney = env => !!(standIn(env.PAYPAL_STANDIN) || standIn(env.SUMUP_STANDIN)) && (!ppKeys(env, 'sandbox')[0] || !!standIn(env.PAYPAL_STANDIN)) && (!suKeys(env, 'sandbox')[0] || !!standIn(env.SUMUP_STANDIN));
/* an order paid with test money (or made by hand to try the shop) opens its files and its pass for the artist alone */
const realOrder = async (c, o) => o.env === 'live' || localMoney(c.env) || await c.admin();
/* may a buy button show? The shop is open for this visitor AND the money in use has its two keys. Without them every
   purchase would end in "Payments are not set up yet", so nothing is offered. Whether PayPal accepts the keys is asked
   in the admin (ppCheck), not on every page a visitor opens. */
async function shopReady(c) { return await shopOpen(c) && (await payWays(c)).length > 0; }
/* low: prices from before the 1 € rule may be sold (PRICE_MIN). Only PayPal takes them, so without it they are not offered */
function offerOf(p, tracks, s, low = true) {
  if (p.visibility === 'fan') return null;   // superfan playlists are unreleased music: streaming only, never sold (26 Nov)
  const base = +s.shop_track_price || 0, items = {}, extra = llExtra(s);
  for (const t of tracks) {
    const cents = t.price > 0 ? t.price : base;
    if (!p.whole_only && forSale(t, p) && cents >= (low ? 1 : PRICE_MIN)) items[t.id] = { mp3: cents, lossless: hasLossless(t) ? cents + extra : null };
  }
  const whole = p.price >= (low ? 1 : PRICE_MIN) && tracks.length && tracks.every(t => inWhole(t, p))
    ? { mp3: p.price, lossless: tracks.some(hasLossless) ? p.price + extra : null, count: tracks.length } : null;
  return whole || Object.keys(items).length ? { currency: 'EUR', whole, tracks: items, test: s.shop_env !== 'live', tax: s.shop_tax_note || '' } : null;
}
const plTracks = (c, pid) => c.all('SELECT t.* FROM tracks t JOIN playlist_tracks pt ON pt.track_id=t.id WHERE pt.playlist_id=? ORDER BY pt.pos', pid);

const ppKeys = (env, mode) => (mode === 'live' ? [env.PAYPAL_CLIENT_ID, env.PAYPAL_SECRET] : [env.PAYPAL_SANDBOX_CLIENT_ID, env.PAYPAL_SANDBOX_SECRET]).map(v => String(v || '').trim());
/* PAYPAL_STANDIN: the checks (tools/upload_test) answer for PayPal's sandbox on this computer. Only an address of this
   computer counts, and never for real money: on a site in the cloud it leads nowhere */
const standIn = v => /^http:\/\/127\.0\.0\.1:\d+$/.test(v || '') ? v : '';
const ppBase = (mode, env) => mode === 'live' ? 'https://api-m.paypal.com' : standIn(env?.PAYPAL_STANDIN) || 'https://api-m.sandbox.paypal.com';
/* does PayPal accept a key pair? never returns the keys, only PayPal's verdict */
async function ppToken(base, id, secret) {
  const r = await fetch(base + '/v1/oauth2/token', { method: 'POST', body: 'grant_type=client_credentials',
    headers: { authorization: 'Basic ' + btoa(id + ':' + secret), 'content-type': 'application/x-www-form-urlencoded' } }).catch(() => null);
  if (!r) return { ok: false, error: 'unreachable' };
  const d = await r.json().catch(() => ({}));
  return { ok: !!d.access_token, status: r.status, error: d.access_token ? '' : String(d.error || '') + (d.error_description ? ': ' + d.error_description : '') };
}
async function ppCheck(env, mode) {
  const [id, secret] = ppKeys(env, mode);
  if (!id || !secret) return { ok: false, error: 'missing' };
  const res = { ...await ppToken(ppBase(mode, env), id, secret), id_len: id.length, secret_len: secret.length };
  if (!res.ok) {   // say what would have worked, so the mix-up is obvious
    const other = mode === 'live' ? 'sandbox' : 'live';
    if ((await ppToken(ppBase(mode, env), secret, id)).ok) res.hint = 'ID and secret are swapped';
    else if ((await ppToken(ppBase(other, env), id, secret)).ok) res.hint = `these are ${other} keys`;
    else if ((await ppToken(ppBase(other, env), secret, id)).ok) res.hint = `these are ${other} keys, and swapped`;
  }
  return res;
}
/* SumUp: one key and the merchant code. Live and test money share one address; which one a key moves depends on the
   account alone, so the account is asked (sandbox: true or false). SUMUP_STANDIN is for the checks, like PayPal's. */
const suKeys = (env, mode) => (mode === 'live' ? [env.SUMUP_API_KEY, env.SUMUP_MERCHANT_CODE] : [env.SUMUP_SANDBOX_API_KEY, env.SUMUP_SANDBOX_MERCHANT_CODE]).map(v => String(v || '').trim());
async function sumup(env, mode, path, body) {
  const [key] = suKeys(env, mode), r = await fetch((mode !== 'live' && standIn(env.SUMUP_STANDIN) || 'https://api.sumup.com') + path, { method: body ? 'POST' : 'GET', body: body ? JSON.stringify(body) : undefined,
    headers: { authorization: 'Bearer ' + key, accept: 'application/json', ...(body ? { 'content-type': 'application/json' } : {}) } }).catch(() => null);
  if (!r) return { ok: false, status: 0, d: {} };
  const d = await r.json().catch(() => ({}));
  if (!r.ok) console.error('sumup', path.split('?')[0], r.status, String(d.error_code || d.title || d.message || '').slice(0, 200));   // never the request: it holds the key
  return { ok: r.ok, status: r.status, d };
}
/* does SumUp know this key and code, and do they move the money they are meant for? */
async function suCheck(env, mode) {
  const [key, code] = suKeys(env, mode);
  if (key && !code) {   // SumUp shows the code in no obvious place, but tells it to whoever has the key
    const { d } = await sumup(env, mode, '/v0.1/memberships?resource.type=merchant&limit=10');
    return { ok: false, error: 'missing', hint: 'the merchant code is missing', codes: (Array.isArray(d.items) ? d.items : []).filter(x => x.type === 'merchant' && /^\w{4,20}$/.test(x.resource_id || '')).map(x => ({ code: x.resource_id, name: String(x.resource?.name || '').slice(0, 60) })) }; }
  if (!key || !code) return { ok: false, error: 'missing', hint: code ? 'the key is missing' : '' };
  const { ok, status, d } = await sumup(env, mode, '/v1/merchants/' + encodeURIComponent(code));
  if (!status || status >= 500 || status === 429) return { ok: false, error: 'unreachable' };
  if (!ok) return { ok: false, error: 'rejected', hint: status === 401 ? 'it does not know this key' : 'the merchant code does not belong to this key' };
  if ((d.sandbox === true) !== (mode !== 'live')) return { ok: false, error: 'rejected', hint: mode === 'live' ? 'these are from a test account' : 'these are from your real account' };
  if (d.default_currency && d.default_currency !== 'EUR') return { ok: false, error: 'rejected', hint: `this account is in ${String(d.default_currency).slice(0, 3)}, the shop sells in euro` };
  return { ok: true };
}
async function admShopCheck(c) { return json({ sandbox: await ppCheck(c.env, 'sandbox'), live: await ppCheck(c.env, 'live') }); }
async function paypal(c, mode, path, body, reqId) {
  const [id, secret] = ppKeys(c.env, mode);
  if (!id || !secret) throw new Err(503, 'Payments are not set up yet.');
  const base = ppBase(mode, c.env);
  const tr = await fetch(base + '/v1/oauth2/token', { method: 'POST', body: 'grant_type=client_credentials',
    headers: { authorization: 'Basic ' + btoa(id + ':' + secret), 'content-type': 'application/x-www-form-urlencoded' } });
  const tok = (await tr.json().catch(() => ({}))).access_token;
  if (!tok) { console.error('paypal token', tr.status); throw new Err(502, tr.status === 401 && await c.admin() ? 'PayPal rejects the shop’s keys — see Admin → Money → Sell your music, under PayPal.' : 'PayPal did not answer — please try again.'); }
  const r = await fetch(base + path, { method: body ? 'POST' : 'GET', body: body ? JSON.stringify(body) : undefined,
    headers: { authorization: 'Bearer ' + tok, 'content-type': 'application/json', 'paypal-request-id': reqId } });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) console.error('paypal', path, r.status, JSON.stringify(d).slice(0, 600));
  return { ok: r.ok, d };
}

/* The way to the payment provider, the same for every kind of order: payWays() says who can take the money in use,
   payMode() what this buyer chose (and refuses what cannot work), payStart() makes the payment and gives the address to send the buyer to, payTake() takes the money when
   they are back, payLook() only asks where a payment stands. Nothing else in the shop speaks to the provider. */
const payEnv = async c => (await c.settings()).shop_env === 'live' ? 'live' : 'sandbox';
async function payWays(c) { const m = await payEnv(c); return [suKeys(c.env, m).every(Boolean) && 'sumup', ppKeys(c.env, m).every(Boolean) && 'paypal'].filter(Boolean); }
const lowOk = async c => (await payWays(c)).includes('paypal');
/* b.by: the button the buyer pressed. A page opened before there were two sends nothing and said PayPal, so PayPal comes
   first. PayPal tells us the buyer's address; SumUp does not, so it is asked for: whoever closes the window after paying
   would never get the download. A tip has none, so there it may stay empty. */
async function payMode(c, b, cents, mailFree) {
  const ways = await payWays(c), by = b.by ? ways.find(w => w === b.by) : ways.includes('paypal') ? 'paypal' : ways[0];
  if (!ways.length) throw new Err(503, 'Payments are not set up yet.');
  if (!by) throw new Err(400, 'This way to pay is not available any more. Please load the page again.');
  if (by === 'paypal') return { env: await payEnv(c), by, email: '' };
  if (cents < PRICE_MIN) throw new Err(400, `Card payments start at ${euro(PRICE_MIN)}.`);
  const email = softEmail(b.email);
  if (!email && (!mailFree || String(b.email || '').trim())) throw new Err(400, mailer(c.env) ? 'Please type your email address: your download link goes there.' : 'Please type your email address, so the artist can reach you about this order.');
  return { env: await payEnv(c), by, email };
}
/* SumUp's checkout: paid on its own page. Its page has a button back to us, but nobody has to press it, so SumUp also
   calls /shop/sumup when something changes. Neither is believed: payTake() asks SumUp itself. */
const suRef = o => `${orderNo(o)}-${o.token.slice(-6)}`;
async function suStart(c, o, words) {
  const ok = await suCheck(c.env, o.env);
  if (!ok.ok) { console.error('sumup keys', ok.error, ok.hint || ''); throw new Err(502, ok.error === 'rejected' && await c.admin() ? 'SumUp rejects the shop’s key — see Admin → Money → Sell your music, under Payments.' : 'SumUp did not answer — please try again.'); }
  const back = `${c.url.origin}/shop/return?o=${o.token}`;
  const r = await sumup(c.env, o.env, '/v0.1/checkouts', { checkout_reference: suRef(o), amount: o.cents / 100, currency: 'EUR', merchant_code: suKeys(c.env, o.env)[1], description: words.slice(0, 127),
    redirect_url: back, return_url: `${c.url.origin}/shop/sumup?o=${o.token}`, valid_until: new Date((now() + 1800) * 1000).toISOString(), hosted_checkout: { enabled: true } });
  if (!r.ok || !r.d.id || !/^https?:/.test(r.d.hosted_checkout_url || '')) throw new Err(502, 'SumUp could not start the payment — please try again.');
  await c.run('UPDATE orders SET paypal_id=? WHERE id=?', r.d.id, o.id);
  return r.d.hosted_checkout_url;
}
async function suTake(c, o) {
  const d = (await sumup(c.env, o.env, '/v0.1/checkouts/' + encodeURIComponent(o.paypal_id))).d, code = suKeys(c.env, o.env)[1], cents = v => Math.round(+v * 100);
  const right = x => x.currency === 'EUR' && cents(x.amount) === o.cents && (x.merchant_code == null || x.merchant_code === code);
  const t = (d.transactions || []).find(x => x.status === 'SUCCESSFUL' && right(x));
  if (d.id !== o.paypal_id || d.status !== 'PAID' || d.checkout_reference !== suRef(o) || !right(d) || !t)
    return { ok: false, wait: d.status === 'PENDING', why: `checkout ${d.status || 'unknown'}`, text: '' };
  return { ok: true, paid: true, id: t.transaction_code || t.id, name: '', country: '', email: '',
    fee: async () => { const x = (await sumup(c.env, o.env, `/v2.1/merchants/${encodeURIComponent(code)}/transactions?id=${encodeURIComponent(t.id)}`)).d, n = typeof x.fee_amount === 'number' ? cents(x.fee_amount) : NaN;
      return n > 0 && n <= o.cents ? n : null; } };   // 0 would mean "not worked out yet" rather than free
}
/* SumUp says that a checkout changed. Answered with 200 unless SumUp could not be asked: then it tries again later */
async function shopSumup(c) {
  const b = await c.body().catch(() => ({})), o = await c.first('SELECT * FROM orders WHERE token=?', c.q.get('o') || '');
  if (o && o.provider === 'sumup' && o.status === 'new' && o.paypal_id && b.id === o.paypal_id) { const r = await settle(c, o); if (!r.ok && r.why === 'checkout unknown') return new Response(null, { status: 503 }); }
  return new Response(null, { status: 200 });
}
async function payStart(c, o, words, back) {   // back: the page for a buyer who cancels (SumUp's page has no such button)
  if (o.provider === 'sumup') return suStart(c, o, words);
  const { ok, d } = await paypal(c, o.env, '/v2/checkout/orders', { intent: 'CAPTURE',
    purchase_units: [{ custom_id: String(o.id), description: words.slice(0, 127), amount: { currency_code: 'EUR', value: (o.cents / 100).toFixed(2) } }],
    payment_source: { paypal: { experience_context: { brand_name: c.artist.slice(0, 127), shipping_preference: 'NO_SHIPPING', user_action: 'PAY_NOW', landing_page: 'GUEST_CHECKOUT',
      return_url: `${c.url.origin}/shop/return?o=${o.token}`, cancel_url: c.url.origin + back } } } }, 'new-' + o.token);
  const url = ok && (d.links || []).find(l => l.rel === 'payer-action' || l.rel === 'approve')?.href;
  if (!url) throw new Err(502, 'PayPal could not start the payment — please try again.');
  await c.run('UPDATE orders SET paypal_id=? WHERE id=?', d.id, o.id);
  return url;
}
const payLook = async (c, o) => o.provider === 'sumup' ? (await sumup(c.env, o.env, '/v0.1/checkouts/' + encodeURIComponent(o.paypal_id))).d : (await paypal(c, o.env, `/v2/checkout/orders/${o.paypal_id}`, null, 'chk-' + o.token)).d;

/* what is being bought, priced on the server: { slug, track?, tier: 'mp3' | 'lossless' } */
async function shopItem(c, b) {
  const p = await c.first('SELECT * FROM playlists WHERE slug=?', String(b.slug || ''));
  if (!p || (p.visibility !== 'public' && !await c.admin() && !(p.visibility === 'fan' && await c.fan()))) throw new Err(404, 'Nothing here.');
  const it = itemOf(p, await plTracks(c, p.id), b, await c.settings(), await lowOk(c));
  if (!it) throw new Err(400, 'This is not for sale.');
  return it;
}
/* one thing for sale, or null: the release p or (b.track) a track on it, in the wanted format, at today's price */
function itemOf(p, all, b, s, low) {
  const offer = offerOf(p, all, s, low), tier = b.tier === 'lossless' ? 'lossless' : 'mp3', o = b.track ? offer?.tracks[b.track] : offer?.whole;
  if (!o || !o[tier]) return null;
  const t = b.track ? all.find(x => x.id === b.track) : null, artist = (t && t.artist) || p.artist || s.artist;
  return { p, kind: t ? 'track' : 'release', track: t ? t.id : null, tier, cents: o[tier], mp3: o.mp3, lossless: o.lossless,
    items: t ? [t.id] : all.filter(x => inWhole(x, p)).map(x => x.id),   // what this order buys, kept with it (orderTracks)
    title: `${artist} – ${t ? t.title : p.title}` };
}
const newOrder = (c, it, pay, status) => c.first(`INSERT INTO orders(token, status, env, kind, playlist_id, track_id, title, tier, cents, currency, dl, waiver, created, items, lines, provider, email)
  VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) RETURNING *`, rid(18), status, pay.env, it.kind, it.p.id, it.track, it.title, it.tier, it.cents, 'EUR', '{}', now(), now(), it.items ? JSON.stringify(it.items) : null, it.lines ? JSON.stringify(it.lines) : null, pay.by === 'sumup' ? 'sumup' : null, pay.email || null);

/* "pay more if you like": the buyer may name a price, never below ours */
function namedPrice(v, min) {
  if (v == null || v === '') return min;
  const n = Math.round(+v);
  if (!(n >= min)) throw new Err(400, `The price is ${euro(min)} or more.`);
  if (n > min + 100000) throw new Err(400, 'That is very generous, but more than this form takes. Write to us instead.');
  return n;
}
async function shopOrder(c) {
  const b = await c.body();
  if (!await shopOpen(c)) throw new Err(403, 'The shop is closed.');
  if (!b.waiver) throw new Err(400, 'Please tick the box about immediate delivery first.');
  await guard(c, b, 12, false);
  const it = await shopItem(c, b);
  it.cents = namedPrice(b.cents, it.cents);
  const o = await newOrder(c, it, await payMode(c, b, it.cents), 'new');
  return json({ order: o.token, url: await payStart(c, o, `${it.title} (${it.tier === 'lossless' ? 'lossless + MP3' : 'MP3'})`, `/p/${encodeURIComponent(it.p.slug)}`) });
}

/* ---- the cart: several things, one payment. What is in it lives in the visitor's browser; the site prices it afresh
   every time the cart opens and again at pay, and nobody is charged a total they have not seen. A track is paid for once:
   a whole release in the cart covers its tracks, also when a track sits on two releases. */
const CART_MAX = 30;
async function cartRows(c, list) {
  if (!Array.isArray(list) || !list.length) throw new Err(400, 'The cart is empty.');
  if (list.length > CART_MAX) throw new Err(400, `Up to ${CART_MAX} items fit in one cart.`);
  const want = list.map(x => ({ id: String(x?.id || ''), track: x?.track ? String(x.track) : null, tier: x?.tier === 'lossless' ? 'lossless' : 'mp3' }));
  const ids = JSON.stringify([...new Set(want.map(w => w.id))]), s = await c.settings(), admin = await c.admin(), low = await lowOk(c);
  const [pls, tr] = await c.batch([c.st('SELECT * FROM playlists WHERE id IN (SELECT value FROM json_each(?))', ids),   // two questions for any cart: a site on Cloudflare's free plan may ask 50 per visit
    c.st(`SELECT pt.playlist_id AS on_pl, t.id, t.title, t.artist, t.sale, t.price, t.lossless, t.flac_size, t.mp3_size FROM playlist_tracks pt JOIN tracks t ON t.id=pt.track_id
      WHERE pt.playlist_id IN (SELECT value FROM json_each(?)) ORDER BY pt.pos`, ids)]);
  const rows = want.map(w => {
    const p = pls.find(x => x.id === w.id && (x.visibility === 'public' || admin)); if (!p) return { w };
    const all = tr.filter(t => t.on_pl === p.id), it = itemOf(p, all, w, s, low) || itemOf(p, all, { ...w, tier: 'mp3' }, s, low);   // a format that is gone falls back to MP3, and the page says so
    return it ? { w, it, all, whole: offerOf(p, all, s, low).whole } : { w };
  });
  const had = new Set();
  for (const r of rows) if (r.it && !r.w.track) { if (had.has('r' + r.w.id)) r.covered = true; else { had.add('r' + r.w.id); r.it.items.forEach(id => had.add(id)); } }
  for (const r of rows) if (r.it && r.w.track) { if (had.has(r.w.track)) r.covered = true; else had.add(r.w.track); }
  return rows;
}
const cartSum = rows => rows.reduce((a, r) => a + (r.it && !r.covered ? r.it.cents : 0), 0);
const cartJson = (rows, s) => ({ total: cartSum(rows), test: s.shop_env !== 'live', tax: s.shop_tax_note || '', max: CART_MAX, one_track: +s.shop_track_price || 0,
  items: rows.map(({ w, it, all, whole, covered }) => it ? { id: w.id, track: w.track, tier: it.tier, cents: it.cents, mp3: it.mp3, lossless: it.lossless, covered: !!covered, name: w.track ? all.find(t => t.id === w.track).title : it.p.title,
    rel: { title: it.p.title, slug: it.p.slug, cover: it.p.cover, whole } } : { id: w.id, track: w.track, gone: true }) });
async function cartOpen(c) { const s = await c.settings(); return s.shop_cart === 'off' ? 'off' : await shopReady(c) ? '' : 'closed'; }
async function shopCartPrice(c) {
  const shut = await cartOpen(c); if (shut) return json({ shut });
  return json(cartJson(await cartRows(c, (await c.body()).items), await c.settings()));
}
async function shopCart(c) {
  const b = await c.body(), shut = await cartOpen(c);
  if (shut) throw new Err(403, shut === 'off' ? 'The cart is switched off.' : 'The shop is closed.');
  if (!b.waiver) throw new Err(400, 'Please tick the box about immediate delivery first.');
  await guard(c, b, 12, false);
  const rows = await cartRows(c, b.items), min = cartSum(rows);
  if (rows.some(r => !r.it || r.covered || r.it.tier !== r.w.tier) || min !== Math.round(+b.seen)) return json({ changed: true, cart: cartJson(rows, await c.settings()) });
  const cents = namedPrice(b.cents, min), it = { ...cartItem(rows.map(r => r.it)), cents };
  const o = await newOrder(c, it, await payMode(c, b, cents), 'new');
  return json({ url: await payStart(c, o, it.title, '/cart?back=1'), order: o.token });
}
/* what an order of several things is made of; one thing alone is an order as it always was */
function cartItem(its) {
  if (its.length === 1) return its[0];
  return { kind: 'cart', p: { id: null }, track: null, tier: its.some(i => i.tier === 'lossless') ? 'lossless' : 'mp3', cents: its.reduce((a, i) => a + i.cents, 0),
    title: `${its.length} items: ${its.map(i => i.title).join(', ')}`.slice(0, 300), items: [...new Set(its.flatMap(i => i.items))],
    lines: its.map(i => ({ kind: i.kind, playlist_id: i.p.id, track_id: i.track, tier: i.tier, cents: i.cents, title: i.title, items: i.items })) };
}

/* a tip ("buy me a drink"): a PayPal payment with nothing to download. The card's words are the artist's own (Admin →
   Money → Tips & donations), plain text with room for this many characters */
const TIP_MIN = 100, TIP_MAX = 100000, TIP_WORDS = [['tip_title', 60, 'The headline'], ['tip_text', 300, 'The text']];
async function shopTip(c) {
  const b = await c.body(), cents = Math.round(+b.cents || 0);
  if (!await shopOpen(c)) throw new Err(403, 'The shop is closed.');
  if (!(cents >= TIP_MIN && cents <= TIP_MAX)) throw new Err(400, 'Tips start at 1 € (up to 1000 €).');
  await guard(c, b, 12, false);
  const o = await newOrder(c, { kind: 'tip', p: { id: null }, track: null, title: `Support for ${c.artist}`, tier: '', cents }, await payMode(c, b, cents, true), 'new');
  return json({ order: o.token, url: await payStart(c, o, o.title, '/') });
}

/* ---- superfan pass: one payment, 12 months, no renewal. The pass sits on a user (role "superfan" unless they are on the team) */
const FAN_ROLE = 'superfan', FAN_DAYS = 365;
async function shopPass(c) {
  const b = await c.body(), s = await c.settings(), ask = +s.fan_price || 0;
  if (!await shopOpen(c) || !ask || (ask < PRICE_MIN && !await lowOk(c))) throw new Err(403, 'The superfan pass is not on sale right now.');
  const cents = namedPrice(b.cents, ask);
  if (!b.waiver) throw new Err(400, 'Please tick the box about immediate access first.');
  await guard(c, b, 12, false);
  const o = await newOrder(c, { kind: 'pass', p: { id: null }, track: null, title: `${s.artist} superfan pass — 12 months`, tier: '', cents }, await payMode(c, b, cents), 'new');
  return json({ order: o.token, url: await payStart(c, o, o.title, '/') });
}
/* give (or lengthen) a pass for an address; a year is added on top of what is left */
async function grantFan(c, email, name, order) {   // order: grant only while this order has granted nothing yet, all in one step
  email = softEmail(email);
  if (!email) return null;
  const open = order ? ' AND EXISTS (SELECT 1 FROM orders WHERE id=? AND user_id IS NULL)' : '', who = 'SELECT id FROM users WHERE email=? LIMIT 1';
  await c.batch([c.st(`INSERT INTO users(id, email, name, role, color, created, fan_until) SELECT ?,?,?,?,?,?,0 WHERE NOT EXISTS (${who})`, rid(), email, String(name || '').trim().slice(0, 80) || 'Superfan', FAN_ROLE, '', now(), email),
    c.st(`UPDATE users SET fan_until=MAX(COALESCE(fan_until, 0), ?)+? WHERE id=(${who})${open}`, now(), FAN_DAYS * 86400, email, ...(order ? [order] : [])),
    ...(order ? [c.st(`UPDATE orders SET user_id=(${who}) WHERE id=? AND user_id IS NULL`, email, order)] : [])]);
  return c.first('SELECT * FROM users WHERE email=?', email);
}
/* a paid pass order becomes a pass exactly once (orders.user_id marks it) */
async function passOf(c, o) {
  if (o.kind !== 'pass') return null;
  o = await c.first('SELECT * FROM orders WHERE id=?', o.id);   // read it fresh: the copy in hand may predate the grant, and a year must be given once
  if (!o || o.status !== 'paid') return null;
  if (o.user_id) return c.first('SELECT * FROM users WHERE id=?', o.user_id);
  if (!await realOrder(c, o)) return null;   // test money makes no superfan; the artist trying it, signed in, gets the pass
  const u = await grantFan(c, o.email, o.name, o.id);   // SumUp's call and the buyer's return can arrive together
  return u && c.first('SELECT * FROM users WHERE id=(SELECT user_id FROM orders WHERE id=?)', o.id);
}
/* a pass is for one person: at most FAN_DEVICES signed-in browsers, the oldest is signed out when one more signs in */
const FAN_DEVICES = 5;
const capSessions = (c, uid) => c.run('DELETE FROM sessions WHERE user_id=? AND token NOT IN (SELECT token FROM sessions WHERE user_id=? ORDER BY created DESC LIMIT ?)', uid, uid, FAN_DEVICES);
async function fanSession(c, uid) {
  const tok = rid(24);
  await c.batch([c.st('INSERT INTO sessions(token, created, user_id, ua) VALUES(?,?,?,?)', tok, now(), uid, uaLabel(c)), c.st('UPDATE users SET last=? WHERE id=?', now(), uid)]);
  await capSessions(c, uid);
  return sessCookie(c, tok);
}
const sessCookie = (c, tok) => `${COOKIE}=${tok}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${tok ? 90 * 86400 : 0}${c.url.protocol === 'https:' ? '; Secure' : ''}`;
/* "Firefox on Android": enough to tell your own devices apart, nothing more is kept of the browser */
function uaLabel(c) {
  const u = c.req.headers.get('user-agent') || '';
  const b = /Edg\//.test(u) ? 'Edge' : /OPR\//.test(u) ? 'Opera' : /Firefox\//.test(u) ? 'Firefox' : /Chrome\//.test(u) ? 'Chrome' : /Safari\//.test(u) ? 'Safari' : 'Browser';
  const o = /iPhone/.test(u) ? 'iPhone' : /iPad/.test(u) ? 'iPad' : /Android/.test(u) ? 'Android' : /Mac OS X/.test(u) ? 'Mac' : /Windows/.test(u) ? 'Windows' : /Linux/.test(u) ? 'Linux' : 'a device';
  return `${b} on ${o}`;
}
const sessId = async tok => hex(await crypto.subtle.digest('SHA-256', enc.encode('sess' + tok))).slice(0, 12);
/* a superfan's signed-in devices: see them, sign one out (or all others). Signing in again is a new sign-in link. */
async function apiFanDevices(c) {
  const u = await c.member();
  if (!u || !u.fan_until) throw new Err(401, 'Please sign in.');
  const cur = c.sess() || '', rows = await c.all('SELECT token, created, ua FROM sessions WHERE user_id=? AND created>? ORDER BY created DESC', u.id, now() - 90 * 86400);
  if (c.req.method === 'POST') {
    const b = await c.body();
    for (const r of rows) if (r.token !== cur && (b.others || await sessId(r.token) === b.id)) await c.run('DELETE FROM sessions WHERE token=?', r.token);
    return json({ ok: true });
  }
  return json({ max: FAN_DEVICES, devices: await Promise.all(rows.map(async r => ({ id: await sessId(r.token), label: r.ua || 'A device', since: r.created, current: r.token === cur }))) });
}
/* a signed-in superfan corrects the address their sign-in links go to (PayPal addresses are often old ones). The new
   address is taken only once a link mailed to it is opened: typed, it would make anyone the owner of any address */
async function apiFanEmail(c) {
  const b = await c.body(), u = await c.member();
  if (!u || !u.fan_until || u.role !== FAN_ROLE) throw new Err(401, 'Please sign in.');
  await guard(c, b, 6, false);
  const email = normEmail(b.email);
  if (email === u.email) return json({ ok: true, email });
  if (await c.first('SELECT 1 AS x FROM users WHERE email=?', email)) throw new Err(409, 'That address is already in use here.');
  if (!mailer(c.env)) throw new Err(409, 'This site can’t send email yet, so a new address can’t be confirmed. Please ask the artist to change it for you.');
  const s = await c.settings(), x = Math.floor(now()) + 86400, sig = await sign(c.env, 'email', u.id, u.email, email, x);
  const link = `${canonBase(c)}/api/fan/email/confirm?u=${encodeURIComponent(u.id)}&e=${encodeURIComponent(email)}&x=${x}&s=${sig}`;
  await sendMail(c, email, `Confirm your new address for the ${s.artist} site`, `Hi ${u.name},\n\nTo have your sign-in links for the ${s.artist} site sent here from now on, open this link (it works for 24 hours):\n${link}\n\nIf you didn't ask for this, ignore this mail: nothing changes.`);
  return json({ ok: true, sent: true, email });
}
/* the link in that mail: signed for this person, their old address and the new one, so it works once and only as sent */
async function apiFanEmailConfirm(c) {
  const id = c.q.get('u') || '', email = normEmail(c.q.get('e') || ''), x = +c.q.get('x') || 0, back = q => Response.redirect(`${c.url.origin}/?list=${q}`, 302);
  const u = await c.first('SELECT id, email FROM users WHERE id=? AND role=?', id, FAN_ROLE);
  if (!u || x < now() || !await same(c.q.get('s') || '', await sign(c.env, 'email', u.id, u.email, email, x))) return back('invalid');
  if (await c.first('SELECT 1 AS x FROM users WHERE email=?', email)) return back('invalid');
  await c.run('UPDATE users SET email=?, email_ok=? WHERE id=? AND email=?', email, now(), u.id, u.email);
  return back('email');
}
async function admFan(c, id) {
  const b = await c.body();
  if (id === 'new') {   // a pass as a gift, or to try it out
    const u = await grantFan(c, normEmail(b.email), b.name);
    let mailed = false;
    if (b.nomail) return json({ ok: true, mailed, id: u.id, until: u.fan_until, link: await signinLink(c, u.id, 30 * 1440) });   // you send it yourself: the link works once, for 30 days
    if (mailer(c.env)) { const s = await c.settings(); mailed = true;
      await sendMail(c, u.email, `Your ${s.artist} superfan pass`, `Hi ${u.name},\n\nYou have a superfan pass for the ${s.artist} site until ${dmy(u.fan_until)}.\n\nSign in here (the link works once, for 7 days):\n${await signinLink(c, u.id, 7 * 1440)}\n\nNew device or cleared cookies? Ask for a fresh link any time: ${canonBase(c)}/signin`); }
    return json({ ok: true, mailed, id: u.id, ...(mailed ? {} : { link: await signinLink(c, u.id, 7 * 1440) }) });
  }
  const u = await c.first('SELECT * FROM users WHERE id=?', id);
  if (!u || !u.fan_until) throw new Err(404, 'not found');
  if (b.action === 'extend') await c.run('UPDATE users SET fan_until=? WHERE id=?', Math.max(now(), u.fan_until) + FAN_DAYS * 86400, u.id);
  else if (b.action === 'set' && +b.until > 0) await c.run('UPDATE users SET fan_until=? WHERE id=?', +b.until, u.id);   // correct an end date by hand
  else if (b.action === 'revoke') await c.batch([c.st('UPDATE users SET fan_until=? WHERE id=?', now() - 1, u.id), ...(u.role === FAN_ROLE ? [c.st('DELETE FROM sessions WHERE user_id=?', u.id)] : [])]);
  else throw new Err(400, 'unknown action');
  return json({ ok: true });
}
const dmy = t => new Date(t * 1000).toISOString().slice(0, 10).split('-').reverse().join('.');

const payName = o => o.provider === 'sumup' ? 'SumUp' : 'PayPal';
const paidWith = o => o.capture_id ? `Paid with ${payName(o)} (transaction ${o.capture_id}).` : '';
function receiptText(o, s, origin) {
  const d = t => new Date(t * 1000).toISOString().slice(0, 10).split('-').reverse().join('.');
  if (o.kind === 'pass') return ['Thank you — you are a superfan now.', '', `Order ${orderNo(o)} · ${d(o.paid || o.created)}`, '',
    `${o.title}   ${euro(o.cents)}`, s.shop_tax_note || '', paidWith(o), '',
    o._until ? `Your pass runs until ${d(o._until)}. It does not renew by itself and nothing more is charged.` : '', '',
    o._link ? `Sign in on this or any other device (the link works once, for 7 days):\n${o._link}` : '', '',
    `New phone or cleared cookies? Ask for a fresh sign-in link with this address: ${origin}/signin`, '',
    'You asked for access right away and agreed that your right of withdrawal ends once access is given.', '',
    'Seller:', s.legal_name, s.legal_address, s.legal_email || s.contact].filter(x => x != null).join('\n').replace(/\n{3,}/g, '\n\n');
  if (o.kind === 'tip') return ['Thank you for your support — it goes straight into the music.', '', `Receipt ${orderNo(o)} · ${d(o.paid || o.created)}`, '',
    `${o.title} (voluntary payment)   ${euro(o.cents)}`, s.shop_tax_note || '', paidWith(o), '',
    'Received by:', s.legal_name, s.legal_address, s.legal_email || s.contact].filter(x => x != null).join('\n').replace(/\n{3,}/g, '\n\n');
  const what = l => `${l.title} (${l.kind === 'release' ? 'release' : 'track'}, ${l.tier === 'lossless' ? 'lossless + MP3' : 'MP3 320'})   ${euro(l.cents)}`, lines = cartOf(o), more = lines ? o.cents - lines.reduce((a, l) => a + l.cents, 0) : 0;
  return ['Thank you for your purchase.', '', `Order ${orderNo(o)} · ${d(o.paid || o.created)}`, '', ...(lines || [o]).map(what), ...(more > 0 ? [`Added by you   ${euro(more)}`] : []), `Total   ${euro(o.cents)}`,
    s.shop_tax_note || '', paidWith(o), '',
    `Your download${lines ? 's' : ''} (work${lines ? '' : 's'} until ${d(o.expires)}, up to ${DL_MAX} downloads per file and format):`, `${origin}/order/${o.token}`, '',
    'You asked for delivery right away and agreed that your right of withdrawal ends once the download is provided.', '',
    'Seller:', s.legal_name, s.legal_address, s.legal_email || s.contact].filter(x => x != null).join('\n').replace(/\n{3,}/g, '\n\n');
}
async function sendReceipt(c, o) {
  if (!o.email || !mailer(c.env)) return false;
  const s = await c.settings();
  if (o.kind === 'pass') { const u = await passOf(c, o); if (!u) return false;
    o = { ...o, email: u.email, _until: u.fan_until, _link: await signinLink(c, u.id, 7 * 1440) }; }
  try { await sendMail(c, o.email, o.kind === 'pass' ? `Your ${s.artist} superfan pass` : o.kind === 'tip' ? `Thank you — your support for ${s.artist}` : `Your ${s.artist} download${cartOf(o) ? 's' : ''} — order ${orderNo(o)}`, receiptText(o, s, canonBase(c))); }
  catch (e) { await c.run('UPDATE orders SET mailed=0 WHERE id=?', o.id).catch(() => {}); throw e; }
  /* the order page says a receipt went out only once it has: mailed is its time, 0 when it failed, empty before it is tried */
  await c.run('UPDATE orders SET mailed=? WHERE id=?', now(), o.id);
  return true;
}

/* back from the provider: make sure of the money (PayPal: take it, SumUp: ask for it) and only then open the download */
async function shopReturn(c) {
  let o = await c.first('SELECT * FROM orders WHERE token=?', c.q.get('o') || '');
  const to = q => new Response(null, { status: 302, headers: { location: `/order/${o ? o.token : 'none'}${q}`, 'cache-control': 'no-store' } });
  if (!o || !o.paypal_id) return to('?e=1');
  const su = o.provider === 'sumup', was = o.status;
  if (was === 'paid' && !su) return to('');
  if (!su && c.q.get('token') && c.q.get('token') !== o.paypal_id) return to('?e=1');
  if (was !== 'paid') { const r = await settle(c, o); if (!r.ok) return to(r.wait ? '?w=1' : '?e=1'); }
  o = await c.first('SELECT * FROM orders WHERE id=?', o.id);
  const u = await passOf(c, o);
  if (!u || u.role !== FAN_ROLE) return to('');   // a team member who bought a pass keeps signing in the usual way
  /* the address came from the payment: typed at SumUp, and at PayPal too when they pay as a guest. So a payment opens no
     account that was there before (its owner gets the sign-in link by email), and the one it makes is signed in only
     on the way back from paying, not later. That account's address is not confirmed until a sign-in link is opened */
  if (u.created < o.created || o.paid < now() - 1800) return to('');
  const res = to(''); res.headers.append('set-cookie', await fanSession(c, u.id));
  return res;
}
/* what PayPal kept, in cents, from its answer to a capture (seller_receivable_breakdown), or null when it does not say
   so plainly: another currency, no number, less than nothing or more than was paid */
function ppFee(cap, cents) {
  const f = cap?.seller_receivable_breakdown?.paypal_fee, n = f?.currency_code === 'EUR' && /^\d+(\.\d+)?$/.test(String(f.value)) ? Math.round(+f.value * 100) : NaN;
  return n >= 0 && n <= cents ? n : null;
}
/* take the money of an approved payment: exactly the order's amount, in euros, or nothing counts. fee() is asked later, on its own */
async function payTake(c, o) {
  if (o.provider === 'sumup') return suTake(c, o);
  const { ok, d } = await paypal(c, o.env, `/v2/checkout/orders/${o.paypal_id}/capture`, {}, 'cap-' + o.token);
  const cap = d.purchase_units?.[0]?.payments?.captures?.[0];
  const right = cap && cap.amount?.currency_code === 'EUR' && Math.round(+cap.amount.value * 100) === o.cents;
  if (!ok || !right || !['COMPLETED', 'PENDING'].includes(cap.status))
    return { ok: false, why: d.details?.[0]?.issue || d.name || (cap ? `capture ${cap.status} ${cap.amount?.value} ${cap.amount?.currency_code}` : 'no capture'), text: d.details?.[0]?.description || d.message || '' };
  return { ok: true, paid: cap.status === 'COMPLETED', id: cap.id, fee: () => ppFee(cap, o.cents), email: d.payer?.email_address,
    name: [d.payer?.name?.given_name, d.payer?.name?.surname].filter(Boolean).join(' '), country: d.payer?.address?.country_code || '' };
}
/* finish an approved order and open the download; says why when it cannot */
async function settle(c, o) {
  const got = await payTake(c, o);
  if (!got.ok) return got;
  const { paid, name } = got, t = now();
  /* once only: the buyer's return and SumUp's call can arrive together, and an order closed by hand stays closed */
  const won = await c.run("UPDATE orders SET status=?, email=?, name=?, country=?, capture_id=?, paid=?, expires=? WHERE id=? AND status IN ('new', 'pending')", paid ? 'paid' : 'pending',
    softEmail(got.email) || o.email || '', name, got.country, got.id, t, t + ORDER_DAYS * 86400, o.id);
  if (won?.meta && !won.meta.changes) return { ok: true, status: paid ? 'paid' : 'pending' };
  /* only for the figures in Sales, so on its own and after the payment is written: whatever goes wrong here, the buyer has paid and gets the download */
  try { const fee = await got.fee(); if (fee != null) await c.run('UPDATE orders SET fee=? WHERE id=?', fee, o.id); } catch (e) { console.error('fee', e); }
  const fresh = await c.first('SELECT * FROM orders WHERE id=?', o.id);
  if (paid) await passOf(c, fresh);
  if (paid) c.ex.waitUntil(sendReceipt(c, fresh).catch(e => console.error('receipt', e)));
  notify(c, `${o.kind === 'tip' ? 'Tip' : 'Sale'}: ${o.title} — ${euro(o.cents)}${o.env === 'live' ? '' : ' (sandbox)'}`, `${name || 'Someone'} ${o.kind === 'pass' ? `became a superfan (${euro(o.cents)})` : o.kind === 'tip' ? `sent a tip of ${euro(o.cents)}` : o.kind === 'cart' ? `bought ${o.title}, for ${euro(o.cents)}` : `bought ${o.title} (${o.tier}) for ${euro(o.cents)}`}.${paid ? '' : '\nPayPal marks the payment as pending: the download opens once you set the order to paid in Admin → Shop.'}`, 'New sale');
  return { ok: true, status: paid ? 'paid' : 'pending' };
}

async function orderOf(c, token, paidOnly = true) {
  const o = await c.first('SELECT * FROM orders WHERE token=?', token);
  if (!o) throw new Err(404, 'No such order.');
  if (paidOnly && o.status !== 'paid') throw new Err(403, 'This order is not paid.');
  if (paidOnly && o.expires && o.expires < now()) throw new Err(410, 'This download link has expired. Write to us and we send a new one.');
  if (paidOnly && !await realOrder(c, o)) throw new Err(403, 'This order was paid with test money: its downloads open only for the artist, signed in.');
  return o;
}
/* the ids an order bought, or null for an order from before they were kept (migration 12) */
const orderItems = o => { try { const v = JSON.parse(o.items || 'null'); return Array.isArray(v) && v.length ? v.map(String) : null; } catch { return null; } };
/* what an order delivers: the tracks it bought, in the release's order, even when one was unticked or taken off the
   release since (it stays the buyer's as long as the file exists). An order without a list keeps the old rule: for a
   release, what is for sale on it today. */
async function orderTracks(c, o) {
  const p = await c.first('SELECT * FROM playlists WHERE id=?', o.playlist_id);
  const all = p ? await plTracks(c, p.id) : [], ids = orderItems(o);
  let tracks;
  if (ids) {
    const gone = ids.filter(id => !all.some(t => t.id === id));
    const rest = gone.length ? await c.all(`SELECT * FROM tracks WHERE id IN (${gone.map(() => '?').join(',')})`, ...gone) : [];
    tracks = [...all.filter(t => ids.includes(t.id)), ...gone.map(id => rest.find(t => t.id === id)).filter(Boolean)];
  } else tracks = o.kind === 'track' ? (all.find(t => t.id === o.track_id) ? all.filter(t => t.id === o.track_id) : await c.all('SELECT * FROM tracks WHERE id=?', o.track_id))
    : all.filter(t => forSale(t, p));
  return { p: p || { title: o.title, artist: '' }, tracks: tracks.filter(t => t.mp3_size > 0), pos: Object.fromEntries(all.map((t, i) => [t.id, i + 1])) };
}
/* the things in an order of several (migration 15), or null for an order of one thing */
function cartOf(o) { try { const v = JSON.parse(o.lines || 'null'); return Array.isArray(v) && v.length ? v : null; } catch { return null; } }
/* what an order delivers, thing by thing: { line, p, tracks, pos }. An order of one thing has one part, read as it always
   was (orderTracks). The parts of a cart are fetched together, and a track taken off its release since is still there. */
async function orderParts(c, o) {
  const lines = cartOf(o);
  if (!lines) return [{ line: o, ...await orderTracks(c, o) }];
  const pids = JSON.stringify([...new Set(lines.map(l => l.playlist_id))]), tids = JSON.stringify([...new Set(lines.flatMap(l => l.items))]);
  const [pls, on, tr] = await c.batch([c.st('SELECT * FROM playlists WHERE id IN (SELECT value FROM json_each(?))', pids),
    c.st('SELECT playlist_id, track_id FROM playlist_tracks WHERE playlist_id IN (SELECT value FROM json_each(?)) ORDER BY pos', pids),
    c.st('SELECT * FROM tracks WHERE id IN (SELECT value FROM json_each(?))', tids)]);
  return lines.map(line => {
    const order = on.filter(x => x.playlist_id === line.playlist_id).map(x => x.track_id), at = id => order.includes(id) ? order.indexOf(id) : order.length + line.items.indexOf(id);
    return { line, p: pls.find(p => p.id === line.playlist_id) || { title: line.title, artist: '' }, pos: Object.fromEntries(order.map((id, i) => [id, i + 1])),
      tracks: tr.filter(t => line.items.includes(t.id) && t.mp3_size > 0).sort((a, b) => at(a.id) - at(b.id)) };
  });
}
async function apiOrder(c, token) {
  let o = await orderOf(c, token, false); const s = await c.settings();
  if (c.q.has('ask') && o.provider === 'sumup' && o.status === 'new' && o.paypal_id && (await settle(c, o)).ok) o = await orderOf(c, token, false);   // the page waits for SumUp's word
  const d = { no: orderNo(o), status: o.status, title: o.title, kind: o.kind, tier: o.tier, cents: o.cents, test: o.env !== 'live', by: o.env === 'test' ? '' : o.provider || 'paypal', created: o.created,
    paid: o.paid, expires: o.expires, expired: !!(o.expires && o.expires < now()), email: o.email ? o.email.replace(/^(.).*(@.*)$/, '$1…$2') : '', max: DL_MAX, contact: s.legal_email || s.contact,
    mail: mailer(c.env), mailed: o.mailed > 0, mailing: o.mailed == null };   // mail: the site can send it; mailed: this order's receipt went out; mailing: not tried yet
  if (o.status !== 'paid' && !cartOf(o) && o.playlist_id) d.slug = (await c.first('SELECT slug FROM playlists WHERE id=?', o.playlist_id))?.slug || '';   // a payment not completed: back to the release
  if (o.kind === 'pass') { d.expired = false;
    const u = o.user_id ? await c.first('SELECT email, fan_until FROM users WHERE id=?', o.user_id) : null, me = await c.member();
    d.pass = u ? { until: u.fan_until, mine: !!(me && me.id === o.user_id), email: me && me.id === o.user_id ? u.email : '' } : null;
    return json(d, 200, { 'cache-control': 'no-store' }); }
  if (o.status === 'paid' && !d.expired && o.kind !== 'tip') {
    const parts = (await orderParts(c, o)).map(({ line, p, tracks }) => ({ kind: line.kind, title: line.title, tier: line.tier, cents: line.cents, playlist: { title: p.title, slug: p.slug, artist: p.artist, cover: p.cover },
      tracks: tracks.map(t => ({ ...trackJson(t, false), formats: line.tier === 'lossless' ? formatsFor(t) : ['mp3'] })) }));
    if (cartOf(o)) { d.lines = parts; d.tracks = parts.flatMap(x => x.tracks); d.extra = Math.max(0, o.cents - parts.reduce((a, x) => a + x.cents, 0)); }
    else Object.assign(d, { playlist: parts[0].playlist, tracks: parts[0].tracks });
  }
  return json(d, 200, { 'cache-control': 'no-store' });
}
/* the ten downloads of a file: a request counts when it starts at the beginning, with no Range or a Range from byte 0.
   A resumed download (a Range from further on) counts apart, up to DL_MAX × 20 pieces, so a passed-on link cannot fetch
   the file without end in pieces. Counted in one step in SQL, so downloads side by side all count */
const dlStart = c => { const m = /^bytes=(\d*)-/.exec(c.req.headers.get('range') || ''); return !m || m[1] === '' || +m[1] === 0; };
async function countDl(c, o, key) {
  const first = dlStart(c), path = `$."${first ? key : key + '+'}"`, cur = "CASE WHEN json_valid(dl) THEN dl ELSE '{}' END";
  const r = await c.first(`UPDATE orders SET dl=json_set(${cur}, ?, COALESCE(json_extract(${cur}, ?), 0) + 1) WHERE id=? AND COALESCE(json_extract(${cur}, ?), 0) < ? RETURNING id`,
    path, path, o.id, path, first ? DL_MAX : DL_MAX * 20);
  if (!r) throw new Err(429, `This file was already downloaded ${DL_MAX} times. Write to us if you need it again.`);
}
const orderFmt = (c, o, t) => o.tier !== 'lossless' ? 'mp3' : !t ? (['flac', ...ORIG_EXTS].includes(c.q.get('fmt')) ? c.q.get('fmt') : 'mp3')
  : ORIG_EXTS.includes(c.q.get('fmt')) || c.q.get('fmt') === 'flac' ? pickFmt(t, c.q.get('fmt')) : 'mp3';
async function dlOrderTrack(c, token, tid) {
  const o = await orderOf(c, token), with_ = (await orderParts(c, o)).filter(x => x.tracks.some(t => t.id === tid));
  const part = with_.find(x => x.line.tier === 'lossless') || with_[0];   // bought twice in two formats: the better one counts
  if (!part) throw new Err(404, 'not found');
  const p = part.p, t = part.tracks.find(t => t.id === tid), fmt = orderFmt(c, part.line, t), as = ['wav', 'aiff'].includes(c.q.get('as')) && fmt === 'flac' ? c.q.get('as') : fmt;
  if (!await zipPassOk(c, 'o:' + o.token)) await countDl(c, o, `${tid}:${as}`);
  return serveTagged(c, t, fmt, p, safeName(`${t.artist || p.artist || c.artist} - ${t.title}`) + '.' + fmt);
}
/* the bought release as one zip: MP3s, or FLAC + MP3 + cover for a lossless order. An order of several things has one zip
   for each of them (?line=), with counts of their own */
async function dlOrderZip(c, token) {
  const o = await orderOf(c, token), nth = cartOf(o) ? Math.max(0, parseInt(c.q.get('line')) || 0) : 0, part = (await orderParts(c, o))[nth];
  if (!part || !part.tracks.length) throw new Err(404, 'Nothing to download.');
  const { line, p, tracks, pos } = part, count = `zip${nth || ''}:`;
  const fmt = orderFmt(c, line), artist = p.artist || (await c.settings()).artist;
  const entry = (t, f, dir) => ({ t, fmt: f, name: dir + safeName(`${String(pos[t.id] || 1).padStart(2, '0')} ${t.artist || artist} - ${t.title}`) });
  const lossless = fmt !== 'mp3', LL = FMT_NAME[fmt];
  let list = tracks.map(t => entry(t, 'mp3', lossless ? 'MP3/' : ''));
  if (lossless) {   // FLAC, or the originals (each track's FLAC where it has none)
    const flac = tracks.map(t => entry(t, hasLossless(t) ? zipFmt(t, fmt) : 'mp3', LL + '/'));
    const both = [...flac, ...list];   // a Worker may open about 50 files per request, and a zip holds 4 GB
    list = both.length <= 44 && both.reduce((n, e) => n + sizeOf(e.t, e.fmt), 0) < 3.9e9 ? both : flac;
  }
  const filename = safeName(`${artist} - ${line.kind === 'track' ? tracks[0].title : p.title}${lossless ? ` (${LL} + MP3)` : ' (MP3)'}`) + '.zip';
  if (c.q.has('list')) return zipList(c, 'o:' + o.token, list, p.cover, filename, () => countDl(c, o, count + fmt), (x, z) => `/dl/order/${token}/t/${x.t.id}?fmt=${x.fmt}&z=${z}`);
  const tagged = await tagEntries(c, list, p, true), entries = list.map((x, i) => ({ ...tagged[i], name: x.name + '.' + x.fmt }));
  await countDl(c, o, count + fmt);
  return zipResponse(c, entries, p.cover, filename, tagged);
}

async function admShop(c) {
  const [pls, tracks, orders] = await c.batch([
    c.st("SELECT id, slug, title, kind, artist, visibility, cover, price, date, whole_only FROM playlists ORDER BY COALESCE(NULLIF(date,''),'0') DESC, created DESC"),
    c.st('SELECT pt.playlist_id, t.id, t.title, t.artist, t.sale, t.price, t.lossless, t.flac_size, t.mp3_size, t.mp3_at, t.flac_at FROM playlist_tracks pt JOIN tracks t ON t.id=pt.track_id ORDER BY pt.pos'),
    c.st('SELECT * FROM orders ORDER BY id DESC LIMIT 300')]);
  const s = await c.settings(), e = c.env;
  // abandoned checkouts (never approved at PayPal) drop out after two days
  // …but SumUp is asked first: its buyer has paid before anybody here knows
  for (const o of await c.all("SELECT * FROM orders WHERE status='new' AND provider='sumup' AND paypal_id IS NOT NULL AND created < ? ORDER BY id LIMIT 5", now() - 2 * 86400))
    if (!(await settle(c, o)).ok && ['EXPIRED', 'FAILED', 'PENDING'].includes((await payLook(c, o)).status)) await c.run("DELETE FROM orders WHERE id=? AND status='new'", o.id);
  await c.run("DELETE FROM orders WHERE status='new' AND created < ? AND (provider IS NULL OR paypal_id IS NULL OR created < ?)", now() - 2 * 86400, now() - 30 * 86400);
  const [ks, kl, us, ul] = await Promise.all([ppCheck(e, 'sandbox'), ppCheck(e, 'live'), suCheck(e, 'sandbox'), suCheck(e, 'live')]);
  const key = k => k.ok ? 'ok' : k.error === 'missing' ? 'missing' + (k.hint ? ' (' + k.hint + ')' : '') : k.error === 'unreachable' ? 'unreachable' : 'rejected' + (k.hint ? ' (' + k.hint + ')' : '');
  return json({ settings: { shop: s.shop, shop_env: s.shop_env, shop_track_price: s.shop_track_price, shop_tax_note: s.shop_tax_note, shop_home_buy: s.shop_home_buy, shop_lossless: s.shop_lossless, shop_cart: s.shop_cart, tip_after: s.tip_after, tip_title: s.tip_title, tip_text: s.tip_text, tip_amounts: s.tip_amounts, fan_price: s.fan_price, fan_text: s.fan_text },
    fans: await c.all('SELECT id, email, name, role, fan_until, last, created FROM users WHERE fan_until IS NOT NULL ORDER BY fan_until DESC, id'),
    min: PRICE_MIN,
    /* live, sandbox: somebody can take this money. keys: what PayPal and SumUp say about theirs */
    ready: { live: kl.ok || ul.ok, sandbox: ks.ok || us.ok, keys: { live: key(kl), sandbox: key(ks) }, sumup: { live: key(ul), sandbox: key(us) }, codes: { live: ul.codes || [], sandbox: us.codes || [] }, by: await payWays(c), mail: mailer(e), legal: !!(s.legal_name && s.legal_address) },
    extra: llExtra(s),
    playlists: pls.map(p => ({ ...p, tracks: tracks.filter(t => t.playlist_id === p.id).map(t => ({ id: t.id, title: t.title, artist: t.artist, price: t.price, lossless: hasLossless(t), sale: forSale(t, p), whole_ok: mayWhole(t, p), auto: t.sale == null, notag: noTags(t) })) })),
    orders: orders.map(o => ({ ...o, lines: cartOf(o), no: orderNo(o), dl: Object.entries(JSON.parse(o.dl || '{}')).reduce((a, [k, n]) => k.endsWith('+') ? a : a + n, 0) })) });
}
const toCents = v => v === '' || v == null ? null : Math.max(0, Math.round(parseFloat(String(v).replace(',', '.')) * 100)) || 0;
const tooLow = v => v > 0 && v < PRICE_MIN, PRICE_LOW = 'The lowest price is 1 €.';
/* every price from before the 1 € rule becomes 1 €: one click in the admin, never by itself */
async function admShopRaise(c) {
  const low = `price > 0 AND price < ${PRICE_MIN}`;
  await c.batch([c.st(`UPDATE tracks SET price=${PRICE_MIN} WHERE ${low}`), c.st(`UPDATE playlists SET price=${PRICE_MIN} WHERE ${low}`),
    c.st(`UPDATE settings SET v='${PRICE_MIN}' WHERE k IN ('shop_track_price', 'fan_price') AND CAST(v AS INTEGER) > 0 AND CAST(v AS INTEGER) < ${PRICE_MIN}`)]);
  return json({ ok: true });
}
async function admShopItem(c) {
  const b = await c.body(), tbl = b.kind === 'track' ? 'tracks' : 'playlists', set = {};
  if ('price' in b) { set.price = toCents(b.price); if (tooLow(set.price) && set.price !== (await c.first(`SELECT price FROM ${tbl} WHERE id=?`, String(b.id || '')))?.price) throw new Err(400, PRICE_LOW); }
  if ('sale' in b && tbl === 'tracks') set.sale = b.sale == null ? null : b.sale ? 1 : 0;
  if ('whole_only' in b && tbl === 'playlists') set.whole_only = b.whole_only ? 1 : 0;   // "Sell only as a whole"
  if ('tags_ok' in b && tbl === 'playlists') set.tags_ok = b.tags_ok ? 1 : 0;   // no longer shown ("Tags OK" is worked out in Shop); older laptop tools still send it
  if (!Object.keys(set).length) throw new Err(400, 'nothing to change');
  await c.run(`UPDATE ${tbl} SET ${Object.keys(set).map(k => k + '=?').join(', ')} WHERE id=?`, ...Object.values(set), String(b.id || ''));
  return json({ ok: true });
}
/* a paid order without PayPal, to try the download page and the receipt mail */
async function admShopTest(c) {
  const b = await c.body(), t = now();   // items: an order of several things, as from the cart
  const it = b.items ? cartItem((await cartRows(c, b.items)).filter(r => r.it && !r.covered).map(r => r.it)) : await shopItem(c, b);
  const o = await newOrder(c, it, { env: 'test' }, 'paid');
  await c.run('UPDATE orders SET email=?, name=?, paid=?, expires=? WHERE id=?', softEmail(b.email), 'Test order', t, t + ORDER_DAYS * 86400, o.id);
  const fresh = await c.first('SELECT * FROM orders WHERE id=?', o.id);
  const mailed = await sendReceipt(c, fresh).catch(e => (console.error('receipt', e), false));
  return json({ token: o.token, mailed });
}
async function admOrder(c, id) {
  const b = await c.body(), o = await c.first('SELECT * FROM orders WHERE id=?', +id);
  if (!o) throw new Err(404, 'not found');
  // your own test purchase: real money, but left out of the sales figures (it stays in the list and your tax records)
  if (b.action === 'own') { await c.run('UPDATE orders SET own=? WHERE id=?', b.own ? 1 : 0, o.id); return json({ ok: true }); }
  if (b.action === 'renew') await c.run("UPDATE orders SET dl='{}', expires=? WHERE id=?", now() + ORDER_DAYS * 86400, o.id);
  else if (b.action === 'paid') await c.run("UPDATE orders SET status='paid', paid=COALESCE(paid, ?), expires=? WHERE id=?", now(), now() + ORDER_DAYS * 86400, o.id);
  else if (b.action === 'check') {   // ask PayPal where this order stands; finish it if the buyer had approved
    if (!o.paypal_id || !['sandbox', 'live'].includes(o.env)) return json({ ok: true, paypal: 'none' });
    const d = await payLook(c, o);
    const res = { ok: true, paypal: d.status || d.name || 'unknown', by: payName(o), ours: o.status, payer_is_seller: !!(d.payer?.payer_id && d.payer.payer_id === d.purchase_units?.[0]?.payee?.merchant_id) };
    if (b.capture && d.status === (o.provider === 'sumup' ? 'PAID' : 'APPROVED') && o.status === 'new') Object.assign(res, { settle: await settle(c, o) });
    return json(res);
  }
  else if (b.action === 'void') { await c.run("UPDATE orders SET status='void' WHERE id=?", o.id);
    if (o.kind === 'pass' && o.user_id) await c.run('UPDATE users SET fan_until=fan_until-? WHERE id=?', FAN_DAYS * 86400, o.user_id); }
  else if (b.action === 'delete') { if (o.env === 'live' && o.status === 'paid') throw new Err(400, 'Paid orders are kept for your tax records.'); await c.run('DELETE FROM orders WHERE id=?', o.id); }
  if (b.action === 'resend' || b.action === 'renew' || b.action === 'paid') {
    const fresh = await c.first('SELECT * FROM orders WHERE id=?', o.id);
    if (fresh.status === 'paid' && !await sendReceipt(c, fresh)) return json({ ok: true, mailed: false });
  }
  return json({ ok: true, mailed: true });
}
async function toolRetag(c) {   // the tag tool replaced the stored files: take over their new sizes and checksums
  const b = await c.body(), id = /^[\w-]{4,40}$/.test(b.id || '') ? b.id : null;
  if (!id) throw new Err(400, 'bad id');
  const [flac, mp3] = await Promise.all([c.env.BUCKET.head(`audio/${id}.flac`), c.env.BUCKET.head(`audio/${id}.mp3`)]);
  if (!mp3) throw new Err(400, 'MP3 missing');
  await c.run(`UPDATE tracks SET flac_size=?, flac_crc=?, mp3_size=?, mp3_crc=?, updated=?, ${Object.keys(FRESH_LAYOUT).map(k => k + '=NULL').join(', ')} WHERE id=?`, flac ? flac.size : 0, flac ? (b.flac_crc >>> 0) : 0, mp3.size, b.mp3_crc >>> 0, now(), id);
  await prepTrack(c, id);
  return json({ ok: true });
}

/* ---------------------------------------------------------------- handlers: auth */
/* Password guesses. Each try is written down before the password is compared, so tries sent side by side all count:
   at most LOGIN_IP from one address (an IPv6 /64 is one address) in 15 minutes, and LOGIN_ALL from everywhere in an
   hour. Only a try at the password writes anything, never a page view. The cap for everywhere could let a stranger
   with many addresses keep the artist out, so a browser that signed in before (site_d, a signed mark kept 400 days)
   is never held by it, only by its own address's ten; a new browser waits an hour at most. */
const LOGIN_IP = 10, LOGIN_ALL = 200, DEVICE = 'site_d';
const ipOf = c => { const ip = c.req.headers.get('cf-connecting-ip') || ''; return ip.includes(':') ? ip.toLowerCase().split(':').slice(0, 4).join(':') : ip; };   // IPv6: its /64
const ipKey = async (c, what) => what + ':' + hex(await crypto.subtle.digest('SHA-256', enc.encode(ipOf(c) + '|' + secretOf(c.env)))).slice(0, 16);
async function knownDevice(c) {
  const v = (c.req.headers.get('cookie') || '').split(/;\s*/).find(x => x.startsWith(DEVICE + '='))?.slice(DEVICE.length + 1) || '', [id, sig] = v.split('.');
  return !!(id && sig && await same(sig, await sign(c.env, 'device', id)));
}
async function apiLogin(c) {
  const b = await c.body();
  if (!c.env.ADMIN_PASSWORD) throw new Err(401, 'This site has no admin password yet. In Cloudflare, open Compute → Workers & Pages → this site → Settings → Variables and Secrets and add a secret named ADMIN_PASSWORD.');
  const k = await ipKey(c, 'login'), t = now();
  const [, , [mine], [all]] = await c.batch([c.st('INSERT INTO throttle VALUES(?, ?)', k, t), c.st("INSERT INTO throttle VALUES('login:*', ?)", t),
    c.st('SELECT COUNT(*) AS n FROM throttle WHERE k=? AND t>?', k, t - 900), c.st("SELECT COUNT(*) AS n FROM throttle WHERE k='login:*' AND t>?", t - 3600)]);
  if (mine.n > LOGIN_IP) throw new Err(429, 'Too many tries from here. Please wait 15 minutes, then try again.');
  if (all.n > LOGIN_ALL && !await knownDevice(c)) throw new Err(429, 'Too many wrong passwords on this site just now. Please wait an hour, or sign in on a device you have signed in on before.');
  if (!await same(String(b.password || ''), c.env.ADMIN_PASSWORD)) {
    await new Promise(r => setTimeout(r, 800));
    throw new Err(401, 'Wrong password.');
  }
  const tok = rid(24), dev = rid(12);
  await c.batch([c.st('INSERT INTO sessions(token, created, pw) VALUES(?, ?, ?)', tok, now(), await pwMark(c.env)), c.st('DELETE FROM throttle WHERE k=?', k)]);   // the right password clears this address's tries
  const res = json({ ok: true }, 200, { 'set-cookie': sessCookie(c, tok) });
  res.headers.append('set-cookie', `${DEVICE}=${dev}.${await sign(c.env, 'device', dev)}; Path=/api/login; HttpOnly; SameSite=Strict; Max-Age=${400 * 86400}${c.url.protocol === 'https:' ? '; Secure' : ''}`);
  return res;
}

async function apiLogout(c) {
  const w = await c.who();
  if (w && w.owner) await c.run('DELETE FROM sessions WHERE user_id IS NULL');   // you: every device
  else await c.run('DELETE FROM sessions WHERE token=?', c.sess() || '');
  return json({ ok: true }, 200, { 'set-cookie': sessCookie(c, '') });
}

/* Team: people who get their own sign-in (a collaborator, a label, press). No passwords — they sign in with a
   one-time link sent by email (or one you copy and send them), then stay signed in for 90 days on that device.
   A member sees only the releases you gave them; there they can make and revoke their own private links, see who
   listened to those, join the team chat and download. They can't edit anything else. Removing them signs them out. */
const TEAM_ROLES = ['collaborator', 'label', 'press'];   // what a new site starts with: people you make music with, the business side, the media. Sites from before keep theirs; more are added in Admin → Team → Roles
const RIGHTS = ['listen', 'download', 'share', 'stats', 'chat', 'vote', 'stems', 'playlists'];
/* What a person on the team can open: what was ticked for them alone, what was picked for their role, every release
   that is not public when their role gets everything, and the public ones when the role's rights hold there too.
   A member's own playlists (owner) are theirs alone and never come through a role. */
const TEAM_ACCESS = `CREATE VIEW team_access AS
  SELECT user_id, playlist_id FROM user_access
  UNION SELECT u.id, j.value FROM users u JOIN roles r ON r.name = u.role, json_each(r.releases) j
  UNION SELECT u.id, p.id FROM users u JOIN roles r ON r.name = u.role AND r.scope = 'all' JOIN playlists p ON p.visibility != 'public' AND p.owner IS NULL
  UNION SELECT u.id, p.id FROM users u JOIN roles r ON r.name = u.role AND r.pub = 1 JOIN playlists p ON p.visibility = 'public' AND p.owner IS NULL`;
const ROLE_COLORS = ['#b07cc6', '#5b9bd5', '#7fb069', '#d4a53c', '#4fb3a6', '#d9738f', '#8a9a5b', '#d0694a'];   // the palette of the links, starting away from the accent colour
const RIGHT_DEFAULT = { listen: 1, download: 1, share: 1, stats: 1, chat: 1, vote: 1, stems: 0, playlists: 0 };
const roleNames = async c => (await c.all('SELECT name FROM roles ORDER BY created, name')).map(r => r.name);
async function signinLink(c, uid, minutes) {
  const t = rid(24);
  await c.run('INSERT INTO signins(token, user_id, expires) VALUES(?,?,?)', t, uid, now() + minutes * 60);
  return `${c.url.origin}/signin?t=${t}`;
}
async function admTeam(c) {
  const [users, access, pls] = await c.batch([c.st("SELECT u.*, (SELECT COUNT(*) FROM shares s WHERE s.created_by = u.id) AS links FROM users u WHERE u.role != 'superfan' ORDER BY u.created"), c.st('SELECT * FROM user_access'),
    c.st(`SELECT p.id, p.slug, p.title, p.visibility, p.kind, p.cover, p.date, p.owner, (SELECT COUNT(*) FROM playlist_tracks pt WHERE pt.playlist_id = p.id) AS n
      FROM playlists p ORDER BY CASE p.visibility WHEN 'public' THEN 1 ELSE 0 END, COALESCE(NULLIF(p.date,''),'0') DESC, p.created DESC`)]);
  const ids = new Set(pls.map(p => p.id));
  const roles = (await c.all('SELECT name, rights, releases, scope, pub, color FROM roles ORDER BY created, name')).map(r => ({ name: r.name, rights: JSON.parse(r.rights || '{}'), releases: relsOf(r).filter(id => ids.has(id)),
    all: r.scope === 'all', pub: !!r.pub, color: r.color || ROLE_COLORS[0] }));
  /* access: what is ticked for this person alone; what their role gives comes on top (see TEAM_ACCESS) */
  return json({ roles: roles.map(r => r.name), role_rights: roles, rights: RIGHTS, colors: ROLE_COLORS, users: users.map(u => ({ ...u, access: access.filter(a => a.user_id === u.id).map(a => a.playlist_id) })), playlists: pls });
}
/* The releases picked for a role: everyone who has the role can open them, at once. */
const relsOf = r => { try { const v = JSON.parse(r && r.releases || '[]'); return Array.isArray(v) ? v.map(String) : []; } catch { return []; } };
async function admRoleReleases(c) {
  const b = await c.body(), name = String(b.name || '');
  if (!await c.first('SELECT 1 AS x FROM roles WHERE name=?', name)) throw new Err(404, 'No such role.');
  const ids = Array.isArray(b.releases) ? [...new Set(b.releases.map(String))].slice(0, 300) : [];
  const ok = new Set((await c.all('SELECT id FROM playlists WHERE owner IS NULL')).map(r => r.id));
  await c.run('UPDATE roles SET releases=? WHERE name=?', JSON.stringify(ids.filter(id => ok.has(id))), name);
  return json({ ok: true });
}
/* The same store from the release's side ("Who can hear this?"): give this release to a whole role, or to one person
   on top of their role, or take it back. */
async function admAccess(c) {
  const b = await c.body(), pid = String(b.playlist || '');
  if (!await c.first('SELECT 1 AS x FROM playlists WHERE id=? AND owner IS NULL', pid)) throw new Err(404, 'No such release.');
  if (b.role !== undefined) {
    const r = await c.first('SELECT releases FROM roles WHERE name=?', String(b.role));
    if (!r) throw new Err(404, 'No such role.');
    const ids = relsOf(r).filter(id => id !== pid);
    await c.run('UPDATE roles SET releases=? WHERE name=?', JSON.stringify(b.on ? [...ids, pid] : ids), String(b.role));
  } else {
    const u = await c.first('SELECT id FROM users WHERE id=? AND role != ?', String(b.user || ''), FAN_ROLE);
    if (!u) throw new Err(404, 'That person is not on the team.');
    await c.run(b.on ? 'INSERT OR IGNORE INTO user_access(user_id, playlist_id) VALUES(?,?)' : 'DELETE FROM user_access WHERE user_id=? AND playlist_id=?', u.id, pid);
  }
  return json({ ok: true });
}
async function admTeamAdd(c) {
  const b = await c.body();
  const email = normEmail(b.email), name = String(b.name || '').trim().slice(0, 100);
  if (!name) throw new Err(400, 'Add their name.');
  if (await c.first('SELECT 1 AS ok FROM users WHERE email=?', email)) throw new Err(400, 'They are already on the team.');
  const id = rid(8), n = (await c.first('SELECT COUNT(*) AS n FROM users')).n;
  const names = await roleNames(c), role = names.includes(b.role) ? b.role : names.includes('other') ? 'other' : null;   // 'other': the catch-all of sites from before
  if (!role) throw new Err(400, 'Choose a role for them.');
  await c.run('INSERT INTO users(id, email, name, role, color, created) VALUES(?,?,?,?,?,?)', id, email, name, role, PALETTE[(n + 3) % PALETTE.length], now());   // what they open comes from the role, live
  return admTeamInvite(c, id);
}
async function admTeamInvite(c, id) {
  const u = await c.first('SELECT * FROM users WHERE id=?', id);
  if (!u) throw new Err(404, 'not found');
  const link = await signinLink(c, u.id, 7 * 24 * 60), s = await c.settings();
  let sent = false;
  if (mailer(c.env)) {
    await sendMail(c, u.email, `Your access to the ${s.artist} site`,
      `Hi ${u.name},\n\n${s.artist} added you to the team on ${c.url.host} as ${u.role}.\n\nSign in with this link (it works once, for 7 days):\n${link}\n\n` +
      `After that you stay signed in for 90 days on that device. Later, ask for a new link at ${c.url.origin}/admin with this email address.`);
    sent = true;
  }
  return json({ ok: true, id: u.id, link, sent });
}
async function admTeamEdit(c, id) {
  const b = await c.body();
  if (!await c.first('SELECT 1 AS ok FROM users WHERE id=?', id)) throw new Err(404, 'not found');
  const st = [];
  if ('name' in b && String(b.name).trim()) st.push(c.st('UPDATE users SET name=? WHERE id=?', String(b.name).trim().slice(0, 100), id),
    c.st('UPDATE shares SET label=? WHERE user_id=?', String(b.name).trim().slice(0, 100), id));   // their links carry their name
  if ('role' in b && (await roleNames(c)).includes(b.role)) st.push(c.st('UPDATE users SET role=? WHERE id=?', b.role, id));
  if ('color' in b && /^#[0-9a-f]{6}$/i.test(b.color)) st.push(c.st('UPDATE users SET color=? WHERE id=?', b.color, id));
  if (Array.isArray(b.access)) {
    st.push(c.st('DELETE FROM user_access WHERE user_id=?', id));
    for (const pid of b.access.slice(0, 200)) st.push(c.st('INSERT OR IGNORE INTO user_access(user_id, playlist_id) SELECT ?, id FROM playlists WHERE id=?', id, String(pid)));
    st.push(c.st('INSERT OR IGNORE INTO user_access(user_id, playlist_id) SELECT ?, id FROM playlists WHERE owner=?', id, id));   // their own playlists stay theirs
  }
  if (st.length) await c.batch(st);
  return json({ ok: true });
}
async function admRoleSave(c) {
  const b = await c.body(), name = String(b.name || '').trim().toLowerCase().slice(0, 40);
  if (!/^[\p{L}\p{N} _-]+$/u.test(name)) throw new Err(400, 'Give the role a name (letters, numbers, spaces).');
  if (name === FAN_ROLE) throw new Err(400, 'That name is taken by the superfan pass. Pick another.');
  const old = await c.first('SELECT name FROM roles WHERE name=?', name);
  if ('to' in b) {   // a new name for the role: its people, rights, releases and colour stay
    const to = String(b.to || '').trim().toLowerCase().slice(0, 40);
    if (!old) throw new Err(404, 'No such role');
    if (!/^[\p{L}\p{N} _-]+$/u.test(to)) throw new Err(400, 'Give the role a name (letters, numbers, spaces).');
    if (to === name) return json({ ok: true, name });
    if (to === FAN_ROLE) throw new Err(400, 'That name is taken by the superfan pass. Pick another.');
    if (await c.first('SELECT 1 AS x FROM roles WHERE name=?', to)) throw new Err(409, `There is already a role “${to}”.`);
    await c.batch([c.st('UPDATE roles SET name=? WHERE name=?', to, name), c.st('UPDATE users SET role=? WHERE role=?', to, name)]);
    return json({ ok: true, name: to });
  }
  if (!old) {   // a new role starts with "only what I pick", nothing on public releases, and a colour no other role has
    const used = (await c.all('SELECT color FROM roles')).map(r => r.color);
    await c.run("INSERT INTO roles(name, rights, releases, scope, pub, color, created) VALUES(?,?,'[]','pick',0,?,?)", name, JSON.stringify(RIGHT_DEFAULT), ROLE_COLORS.find(x => !used.includes(x)) || ROLE_COLORS[used.length % ROLE_COLORS.length], now());
  }
  const st = [];
  if (b.rights && typeof b.rights === 'object') st.push(c.st('UPDATE roles SET rights=? WHERE name=?', JSON.stringify(Object.fromEntries(RIGHTS.map(k => [k, b.rights[k] ? 1 : 0]))), name));
  if ('all' in b) st.push(c.st('UPDATE roles SET scope=? WHERE name=?', b.all ? 'all' : 'pick', name));
  if ('pub' in b) st.push(c.st('UPDATE roles SET pub=? WHERE name=?', b.pub ? 1 : 0, name));
  if ('color' in b && ROLE_COLORS.includes(b.color)) st.push(c.st('UPDATE roles SET color=? WHERE name=?', b.color, name));
  if (st.length) await c.batch(st);
  return json({ ok: true });
}
async function admRoleDel(c, name) {
  name = decodeURIComponent(name);
  const n = (await c.first('SELECT COUNT(*) AS n FROM users WHERE role=?', name)).n;
  if (n) throw new Err(400, `${n} team member${n > 1 ? 's have' : ' has'} this role. Give them another role first.`);
  await c.run('DELETE FROM roles WHERE name=?', name);
  return json({ ok: true });
}
async function admTeamDel(c, id) {
  if (c.q.get('links') === '1') await c.batch([c.st('DELETE FROM share_devs WHERE token IN (SELECT token FROM shares WHERE created_by=?)', id), c.st('DELETE FROM shares WHERE created_by=?', id)]);   // the links they made stop working too
  await c.batch([c.st('DELETE FROM users WHERE id=?', id), c.st('DELETE FROM user_access WHERE user_id=?', id), c.st('UPDATE shares SET user_id=NULL WHERE user_id=?', id),
    c.st('DELETE FROM sessions WHERE user_id=?', id), c.st('DELETE FROM signins WHERE user_id=?', id)]);
  return json({ ok: true });
}
/* signing in with a link: ask for one by email, then open it (a page with a button, so mail scanners that open
   links can't use it up) */
async function apiSigninRequest(c) {
  const b = await c.body();
  await guard(c, b, 5, false);
  const u = await c.first('SELECT * FROM users WHERE email=?', normEmail(b.email));
  if (u && mailer(c.env)) {
    const s = await c.settings();
    await sendMail(c, u.email, `Sign in to the ${s.artist} site`, `Hi ${u.name},\n\nHere is your sign-in link (it works once, for 30 minutes):\n${await signinLink(c, u.id, 30)}\n\nIf you didn't ask for it, ignore this mail.`);
  }
  return json({ ok: true });   // the same answer either way, so nobody can test which addresses are on the team
}
async function signinRow(c, t) {
  return /^[\w-]{20,40}$/.test(t || '') ? c.first('SELECT s.user_id, u.name, u.role FROM signins s JOIN users u ON u.id = s.user_id WHERE s.token=? AND s.expires>?', t, now()) : null;
}
async function apiSigninPeek(c) {
  const r = await signinRow(c, c.q.get('t'));
  if (!r) throw new Err(410, 'This sign-in link has expired or was already used.');
  return json({ name: r.name, fan: r.role === FAN_ROLE });
}
async function apiSignin(c) {
  const b = await c.body();
  const r = await signinRow(c, String(b.t || ''));
  if (!r) throw new Err(410, 'This sign-in link has expired or was already used.');
  const tok = rid(24), first = !(await c.first('SELECT last FROM users WHERE id=?', r.user_id)).last;
  await c.batch([c.st('DELETE FROM signins WHERE token=?', String(b.t)), c.st('INSERT INTO sessions(token, created, user_id, ua) VALUES(?,?,?,?)', tok, now(), r.user_id, uaLabel(c)),
    c.st('UPDATE users SET last=?, email_ok=? WHERE id=?', now(), now(), r.user_id)]);   // the link went to their address: it is theirs
  const isFan = !!(await c.first('SELECT 1 AS x FROM users WHERE id=? AND role=?', r.user_id, FAN_ROLE));
  if (isFan) await capSessions(c, r.user_id);
  if (first && !isFan) notify(c, `${r.name} joined the team`, `${r.name} signed in to the site for the first time.`);
  const secure = c.url.protocol === 'https:' ? '; Secure' : '';
  return json({ ok: true, name: r.name }, 200, { 'set-cookie': sessCookie(c, tok) });
}
/* a team member's start page: the releases they can share, with their links */
async function apiTeamHome(c) {
  const u = await c.member();
  if (!u || u.role === FAN_ROLE) throw new Err(401, 'Please sign in.');
  const rel = await c.all(`SELECT p.id, p.slug, p.title, p.cover, p.visibility, p.kind, p.date, p.owner = ? AS own,
      (SELECT COUNT(*) FROM playlist_tracks pt WHERE pt.playlist_id = p.id) AS n,
      (SELECT COUNT(*) FROM shares s WHERE s.playlist_id = p.id AND s.created_by = ?) AS links
    FROM team_access a JOIN playlists p ON p.id = a.playlist_id WHERE a.user_id=? ORDER BY p.created DESC`, u.id, u.id, u.id);
  const sent = await sentOf(c, u, false, 30);
  if (sent.some(x => !x.seen)) c.ex.waitUntil(c.run('UPDATE sends SET seen=? WHERE user_id=? AND seen IS NULL', now(), u.id));
  const archived = (await c.first('SELECT COUNT(*) AS n FROM sends WHERE user_id=? AND archived IS NOT NULL AND gone IS NULL', u.id)).n;
  return json({ name: u.name, role: u.role, color: u.color, rights: await rightsOf(c, u.role), releases: rel, sent, archived });
}
/* what the artist sent a team member: the inbox (not archived) or the archive; deleted ones never come back */
const sentOf = (c, u, archived, n) => c.all(`SELECT s.id, s.track_id, s.note, s.created, s.seen, s.read, s.archived, s.token, p.slug, p.title AS playlist, t.title, t.cover, p.cover AS pcover
  FROM sends s JOIN playlists p ON p.id = s.playlist_id JOIN tracks t ON t.id = s.track_id
  WHERE s.user_id=? AND s.gone IS NULL AND s.archived IS ${archived ? 'NOT ' : ''}NULL ORDER BY ${archived ? 's.archived' : 's.created'} DESC LIMIT ${n}`, u.id);
async function teamMember(c) { const u = await c.member(); if (!u || u.role === FAN_ROLE) throw new Err(401, 'Please sign in.'); return u; }
const apiSentArchive = async c => json({ sent: await sentOf(c, await teamMember(c), true, 200) });
/* the recipient files a message: read or unread, archived or back in the inbox, or deleted for good (for them; you keep your record) */
async function apiSentEdit(c, id) {
  const u = await teamMember(c), b = await c.body(), t = now();
  const s = await c.first('SELECT id FROM sends WHERE id=? AND user_id=? AND gone IS NULL', Number(id), u.id);
  if (!s) throw new Err(404, 'That message is gone.');
  const set = [];
  if ('read' in b) set.push(['read', b.read ? t : null]);
  if ('archived' in b) set.push(['archived', b.archived ? t : null]);
  if (b.gone) set.push(['gone', t]);
  if (set.length) await c.run(`UPDATE sends SET ${set.map(([k]) => k + '=?').join(', ')} WHERE id=?`, ...set.map(x => x[1]), s.id);
  return json({ ok: true });
}

/* ---------------------------------------------------------------- handlers: admin */
async function admAll(c) {
  const [tracks, member, contacts, feedback, shows, merch, downloads] = await c.batch([
    c.st(`SELECT id, title, artist, remixer, bpm, key, isrc, year, genre, notes, lyrics, links, duration, src_ext, codec, lossless, bits, rate, cover, path,
          flac_size, mp3_size, orig_ext, orig_size, plays, stage, audio_at, created FROM tracks ORDER BY created DESC`),
    c.st('SELECT pt.track_id, p.slug, p.title FROM playlist_tracks pt JOIN playlists p ON p.id=pt.playlist_id'),
    c.st("SELECT * FROM contacts ORDER BY status='requested' DESC, created DESC"),
    c.st('SELECT * FROM feedback ORDER BY created DESC LIMIT 301'),   // the newest 300 (feedback_created); the CSV has all
    c.st('SELECT * FROM shows ORDER BY date DESC'), c.st('SELECT * FROM merch ORDER BY id DESC'),
    c.st('SELECT * FROM downloads ORDER BY created DESC LIMIT 200')]);   // downloads_created: the newest 200, not all of them sorted
  /* names of releases, tracks and promo people from the lists in hand: a join would read three more rows per line */
  const pls = new Map((await c.all('SELECT id, slug, title FROM playlists')).map(p => [p.id, p])), trs = new Map(tracks.map(t => [t.id, t.title])), cts = new Map(contacts.map(x => [x.email, x.status]));
  const feedbackMore = feedback.length > 300; if (feedbackMore) feedback.length = 300;
  for (const f of feedback) Object.assign(f, { playlist: pls.get(f.playlist_id)?.title ?? null, slug: pls.get(f.playlist_id)?.slug ?? null, status: cts.get(f.email) ?? null, track: trs.get(f.track_id) ?? null });
  for (const d of downloads) Object.assign(d, { playlist: pls.get(d.playlist_id)?.title ?? null, track: trs.get(d.track_id) ?? null });
  const s = await c.settings();
  const settings = withCredit(c.env, Object.fromEntries(PUBLIC_SETTINGS.map(k => [k, s[k]])));
  settings.socials = JSON.parse(settings.socials || '[]');
  /* real sales this month (UTC, like Money → Sales), for the Overview: from the site's own orders, PayPal is not asked */
  const d0 = new Date(), month = await c.first("SELECT COALESCE(SUM(cents), 0) AS cents, COUNT(*) AS n FROM orders WHERE paid >= ? AND status='paid' AND env='live' AND COALESCE(own, 0)=0", Math.floor(Date.UTC(d0.getUTCFullYear(), d0.getUTCMonth(), 1) / 1000));
  const bytes = tracks.reduce((n, t) => n + (t.flac_size || 0) + (t.mp3_size || 0) + (t.orig_size || 0), 0) + (+s.sound_model || 0);   // the listening model lies in the same storage
  return json({
    tracks: tracks.map(t => ({ ...trackJson(t, true), appears: member.filter(m => m.track_id === t.id).map(({ slug, title }) => ({ slug, title })) })),
    settings, contacts, feedback, feedback_more: feedbackMore, shows, merch, downloads, storage_bytes: bytes, sound_model: +s.sound_model || 0,   // > 0: the listening model is in storage, uploads make sound fingerprints
    sales_month: { cents: month?.cents || 0, n: month?.n || 0 },
    // what is set up in Cloudflare, for Settings → Notifications (only whether, never the values)
    notify: { mail: mailer(c.env), to: !!c.env.NOTIFY_TO, push: !!c.env.NTFY_TOPIC },
    // Set-up → Domain: where the site is open now, and whether its main address is fixed in the config (SITE_URL)
    address: { here: c.url.origin, main: canonBase(c), fixed: !!c.env.SITE_URL, own: ownAddress(c.url.hostname) },
    hello: { at: +s.hello_at || 0, to: s.hello_to || '', from: helloAddress(c) },   // "I'm here" (sayHello()): what the Mycel network was last told, and whether this address says it
  });
}

/* a copy of a playlist: same tracks, order, cover and texts; private, not for sale, without share links or chat */
async function admPlaylistDup(c, pid) {
  const p = await c.first('SELECT * FROM playlists WHERE id=?', pid);
  if (!p) throw new Err(404, 'not found');
  const id = rid(), t = now(), title = `${p.title} (copy)`.slice(0, 300);
  const row = { ...p, id, slug: await uniqueSlug(c, title), title, visibility: 'private', created: t, updated: t };
  if ('price' in row) row.price = null;
  if ('tags_ok' in row) row.tags_ok = 0;
  const k = Object.keys(row);
  await c.batch([c.st(`INSERT INTO playlists(${k.join(',')}) VALUES(${k.map(() => '?').join(',')})`, ...Object.values(row)),
    c.st('INSERT INTO playlist_tracks(playlist_id, track_id, pos) SELECT ?, track_id, pos FROM playlist_tracks WHERE playlist_id=?', id, pid)]);
  return json({ slug: row.slug });
}
async function admPlaylistNew(c) {
  const b = await c.body();
  const id = rid(), t = now(), title = String(b.title || 'Untitled').slice(0, 300);
  const kind = PL_KINDS.includes(b.kind) ? b.kind : 'playlist';
  await c.run(`INSERT INTO playlists(id, slug, title, kind, artist, links, visibility, download, created, updated) VALUES(?,?,?,?,?,?,?,?,?,?)`,
    id, await uniqueSlug(c, title), title, kind, (await c.settings()).artist, '[]', 'private', 'off', t, t);
  return json(plBrief(await c.first(PL_AGG + ' WHERE p.id=? GROUP BY p.id', id)));
}

/* Track links follow their track. After tracks leave a playlist (moved, removed, the playlist deleted), its track
   links move to another playlist that still has the track: one of yours before a team member's own list, the most
   recently changed first (so a "Move to…" lands them where the track went). Sends to team members follow too. The
   old address forwards (see apiPlaylist and shell). A link only ends when its track is nowhere anymore. */
async function rehomeTrackLinks(c, pid) {
  const here = new Set((await c.all('SELECT track_id FROM playlist_tracks WHERE playlist_id=?', pid)).map(r => r.track_id));
  /* a link with several tracks moves when none of them is here anymore, to the playlist that has the most of them */
  const gone = (await c.all(`SELECT token, track_id FROM shares WHERE playlist_id=? AND COALESCE(track_id, '') != ''`, pid))
    .filter(s => !String(s.track_id).split(',').some(id => here.has(id)));
  const lost = await c.all(`SELECT id, user_id, track_id FROM sends s WHERE s.playlist_id=? AND s.token IS NULL
    AND NOT EXISTS (SELECT 1 FROM playlist_tracks pt WHERE pt.playlist_id = s.playlist_id AND pt.track_id = s.track_id)`, pid);
  const homeOf = tids => { const ids = String(tids).split(','); return c.first(`SELECT p.id FROM playlist_tracks pt JOIN playlists p ON p.id = pt.playlist_id
    WHERE pt.track_id IN (${ids.map(() => '?').join(',')}) AND p.id != ? GROUP BY p.id ORDER BY COUNT(*) DESC, p.owner IS NOT NULL, p.updated DESC LIMIT 1`, ...ids, pid); };
  const st = [];
  for (const g of gone) {
    const home = await homeOf(g.track_id); if (!home) continue;
    st.push(c.st('UPDATE shares SET playlist_id=? WHERE token=?', home.id, g.token), c.st('UPDATE sends SET playlist_id=? WHERE token=?', home.id, g.token),
      c.st('UPDATE listens SET playlist_id=? WHERE share=?', home.id, g.token));
  }
  for (const l of lost) {   // a send without a link: follow the track to a playlist this person can open
    const home = await c.first(`SELECT p.id FROM playlist_tracks pt JOIN playlists p ON p.id = pt.playlist_id JOIN team_access a ON a.playlist_id = p.id AND a.user_id = ?
      WHERE pt.track_id=? AND p.id != ? ORDER BY p.updated DESC LIMIT 1`, l.user_id, l.track_id, pid);
    if (home) st.push(c.st('UPDATE sends SET playlist_id=? WHERE id=?', home.id, l.id));
  }
  if (st.length) await c.batch(st);
  return gone.length;
}
async function setTracks(c, pid, ids) {
  const seen = [...new Set(ids.map(String))];
  /* the ids go in as one JSON value: D1 takes at most 100 values per query, and a playlist can be longer */
  const exist = new Set((await c.all('SELECT id FROM tracks WHERE id IN (SELECT value FROM json_each(?))', JSON.stringify(seen))).map(r => r.id));
  const list = seen.filter(id => exist.has(id));
  await c.batch([c.st('DELETE FROM playlist_tracks WHERE playlist_id=?', pid),
    ...list.map((tid, i) => c.st('INSERT INTO playlist_tracks VALUES(?,?,?)', pid, tid, i + 1)),
    c.st('UPDATE playlists SET updated=? WHERE id=?', now(), pid)]);
  await rehomeTrackLinks(c, pid);
}

async function admPlaylist(c, pid) {
  const b = await c.body();
  const p = await c.first('SELECT * FROM playlists WHERE id=?', pid);
  if (!p) throw new Err(404, 'not found');
  const upd = {}, mix = (PL_KINDS.includes(b.kind) ? b.kind : p.kind) === 'mix';
  for (const k of P_FIELDS) {
    if (!(k in b)) continue;
    let v = b[k];
    if (PLACE_FIELDS.includes(k)) {   // only a mix has a place
      if (!mix) continue;
      v = k === 'venue_country' ? countryCode(v) : String(v ?? '').trim();
      if (v === null) throw new Err(400, 'Choose the country from the list.');
    }
    if (k === 'links') v = cleanLinks(v);
    else if (k === 'stems') v = cleanUrl(v);
    else if (k === 'slug') v = await uniqueSlug(c, String(v), pid);
    else if ((k === 'visibility' && !['private', 'unlisted', 'teaser', 'fan', 'public'].includes(v)) || (k === 'download' && !['off', 'promo', 'free'].includes(v)) ||
             (k === 'kind' && !PL_KINDS.includes(v))) continue;
    upd[k] = String(v).slice(0, 20000);
  }
  if ('title' in upd && !('slug' in upd) && /^new-(release|playlist)(-\d+)?$/.test(p.slug)) upd.slug = await uniqueSlug(c, upd.title, pid);
  /* the old mix's question (migration 11) is answered by place_ask: 0, or by writing its label, party or venue yourself */
  if (p.place_ask && (b.place_ask === 0 || ['label', 'event', 'venue'].some(k => k in upd))) upd.place_ask = 0;
  if (Object.keys(upd).length) {
    upd.updated = now();
    await c.run(`UPDATE playlists SET ${Object.keys(upd).map(k => k + '=?').join(', ')} WHERE id=?`, ...Object.values(upd), pid);
  }
  if (Array.isArray(b.tracks)) await setTracks(c, pid, b.tracks);
  return json(plBrief(await c.first(PL_AGG + ' WHERE p.id=? GROUP BY p.id', pid)));
}

async function admPlaylistDel(c, pid) {
  await c.run('DELETE FROM playlist_tracks WHERE playlist_id=?', pid);
  await rehomeTrackLinks(c, pid);   // its track links live on where their tracks are; the rest of its links end
  await c.batch([c.st('DELETE FROM shares WHERE playlist_id=?', pid),
    c.st('DELETE FROM user_access WHERE playlist_id=?', pid), c.st('DELETE FROM playlists WHERE id=?', pid)]);
  return json({ ok: true });
}

/* Team members' own playlists (right "Make playlists"): private, made from the tracks of the releases they were
   given, never anything else from the library. They can rename, write notes, order, share and delete them; only you
   can make them public. Your own changes go through the normal admin editor. */
async function teamMaker(c) {
  const u = await c.member();
  if (!u || u.role === FAN_ROLE || !(await rightsOf(c, u.role)).playlists) throw new Err(403, 'Your role can’t make playlists.');
  return u;
}
/* the tracks a member may put into their playlists: everything on the releases they can open (own playlists included) */
const TEAM_TRACKS = `SELECT DISTINCT pt.track_id FROM playlist_tracks pt JOIN team_access a ON a.playlist_id = pt.playlist_id WHERE a.user_id=?`;
async function teamLibrary(c) {
  const u = await teamMaker(c);
  const rows = await c.all(`SELECT p.id AS pid, p.title AS ptitle, p.owner, t.id, t.title, t.artist, t.remixer, t.duration FROM team_access a
    JOIN playlists p ON p.id = a.playlist_id JOIN playlist_tracks pt ON pt.playlist_id = p.id JOIN tracks t ON t.id = pt.track_id
    WHERE a.user_id=? ORDER BY p.created DESC, pt.pos`, u.id);
  const out = new Map();
  for (const r of rows) {
    if (r.owner === u.id) continue;   // their own playlists only hold tracks from the others
    if (!out.has(r.pid)) out.set(r.pid, { id: r.pid, title: r.ptitle, tracks: [] });
    out.get(r.pid).tracks.push({ id: r.id, title: r.title, artist: r.artist, remixer: r.remixer, duration: r.duration });
  }
  return json({ releases: [...out.values()] });
}
async function teamMine(c) {
  const u = await teamMaker(c), tid = String(c.q.get('track') || '');
  return json({ playlists: await c.all(`SELECT p.id, p.slug, p.title, (SELECT COUNT(*) FROM playlist_tracks pt WHERE pt.playlist_id = p.id) AS n,
    EXISTS (SELECT 1 FROM playlist_tracks pt WHERE pt.playlist_id = p.id AND pt.track_id = ?) AS has FROM playlists p WHERE p.owner=? ORDER BY p.updated DESC`, tid, u.id) });
}
async function teamPlaylistNew(c) {
  const u = await teamMaker(c), b = await c.body();
  const title = String(b.title || '').trim().slice(0, 300) || 'Untitled playlist';
  if ((await c.first('SELECT COUNT(*) AS n FROM playlists WHERE owner=?', u.id)).n >= 100) throw new Err(400, 'That’s a lot of playlists — delete a few old ones first.');
  const id = rid(), t = now(), slug = await uniqueSlug(c, title);
  await c.batch([
    c.st(`INSERT INTO playlists(id, slug, title, kind, artist, links, visibility, download, created, updated, owner, made_by, made_how) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      id, slug, title, 'playlist', (await c.settings()).artist, '[]', 'private', 'off', t, t, u.id, u.id, 'team'),
    c.st('INSERT OR IGNORE INTO user_access(user_id, playlist_id) VALUES(?,?)', u.id, id)]);
  if (b.add && await c.first(TEAM_TRACKS + ' AND a.playlist_id != ? AND pt.track_id=?', u.id, id, String(b.add)))
    await c.run('INSERT INTO playlist_tracks(playlist_id, track_id, pos) VALUES(?,?,0)', id, String(b.add));
  return json({ id, slug, title });
}
async function teamOwned(c, pid) {
  const u = await teamMaker(c);
  const p = await c.first('SELECT * FROM playlists WHERE id=? AND owner=?', pid, u.id);
  if (!p) throw new Err(404, 'That is not one of your playlists.');
  return { u, p };
}
async function teamPlaylistEdit(c, pid) {
  const { u, p } = await teamOwned(c, pid), b = await c.body(), st = [];
  if ('title' in b) {
    const title = String(b.title || '').trim().slice(0, 300);
    if (!title) throw new Err(400, 'Give it a name.');
    st.push(c.st('UPDATE playlists SET title=?, slug=?, updated=? WHERE id=?', title, title === p.title ? p.slug : await uniqueSlug(c, title, p.id), now(), p.id));
  }
  if ('notes' in b) st.push(c.st('UPDATE playlists SET notes=?, updated=? WHERE id=?', String(b.notes || '').slice(0, 5000), now(), p.id));
  if (b.add) {   // the quick way: one track onto the end
    const tid = String(b.add);
    if (!await c.first(TEAM_TRACKS + ' AND a.playlist_id != ? AND pt.track_id=?', u.id, p.id, tid)) throw new Err(403, 'That track isn’t on a release you were given.');
    const n = (await c.first('SELECT COUNT(*) AS n, MAX(pos) AS m FROM playlist_tracks WHERE playlist_id=?', p.id));
    if (n.n >= 300) throw new Err(400, 'This playlist is full (300 tracks).');
    st.push(c.st('INSERT OR IGNORE INTO playlist_tracks(playlist_id, track_id, pos) VALUES(?,?,?)', p.id, tid, (n.m ?? -1) + 1), c.st('UPDATE playlists SET updated=? WHERE id=?', now(), p.id));
  }
  if (b.remove) st.push(c.st('DELETE FROM playlist_tracks WHERE playlist_id=? AND track_id=?', p.id, String(b.remove)));
  if (Array.isArray(b.tracks)) {
    const ids = [...new Set(b.tracks.map(String))].slice(0, 300);
    const ok = new Set((await c.all(TEAM_TRACKS + ' AND a.playlist_id != ?', u.id, p.id)).map(r => r.track_id));
    const have = new Set((await c.all('SELECT track_id FROM playlist_tracks WHERE playlist_id=?', p.id)).map(r => r.track_id));
    const bad = ids.filter(id => !ok.has(id) && !have.has(id));
    if (bad.length) throw new Err(403, 'Some of those tracks aren’t on a release you were given.');
    st.push(c.st('DELETE FROM playlist_tracks WHERE playlist_id=?', p.id));
    ids.forEach((id, i) => st.push(c.st('INSERT INTO playlist_tracks(playlist_id, track_id, pos) VALUES(?,?,?)', p.id, id, i)));
    st.push(c.st('UPDATE playlists SET updated=? WHERE id=?', now(), p.id));
  }
  if (st.length) await c.batch(st);
  if (b.remove || Array.isArray(b.tracks)) await rehomeTrackLinks(c, p.id);
  const r = await c.first('SELECT slug, title FROM playlists WHERE id=?', p.id);
  return json({ ok: true, slug: r.slug, title: r.title });
}
async function teamPlaylistDel(c, pid) {
  const { p } = await teamOwned(c, pid);
  if (p.visibility !== 'private') throw new Err(403, `${c.artist} has published this one, so only ${c.artist} can delete it.`);
  await c.run('DELETE FROM playlist_tracks WHERE playlist_id=?', p.id);
  await rehomeTrackLinks(c, p.id);
  await c.batch([c.st('DELETE FROM share_devs WHERE token IN (SELECT token FROM shares WHERE playlist_id=?)', p.id), c.st('DELETE FROM shares WHERE playlist_id=?', p.id),
    c.st('DELETE FROM user_access WHERE playlist_id=?', p.id), c.st('DELETE FROM playlists WHERE id=?', p.id)]);
  return json({ ok: true });
}

async function admTrack(c, tid) {
  const b = await c.body();
  const upd = {};
  for (const k of T_FIELDS) if (k in b) upd[k] = k === 'links' ? cleanLinks(b[k]) : String(b[k]).slice(0, 50000);
  if (Object.keys(upd).length) {
    upd.updated = now();
    await c.run(`UPDATE tracks SET ${Object.keys(upd).map(k => k + '=?').join(', ')} WHERE id=?`, ...Object.values(upd), tid);
  }
  const t = await c.first('SELECT * FROM tracks WHERE id=?', tid);
  if (!t) throw new Err(404, 'not found');
  return json(trackJson(t, true));
}

/* Deleting a track removes its audio and every trace on the site, and writes it into the "removed" log: what it was,
   where it came from, why. The sync tool reads that log and never uploads the same file (by fingerprint or by path)
   again — until you click "Allow again" in Admin → Removed. */
async function admTrackDel(c, tid) {
  const t = await c.first('SELECT title, artist, path, fingerprint FROM tracks WHERE id=?', tid);
  await c.env.BUCKET.delete([`audio/${tid}.flac`, `audio/${tid}.mp3`, ...originalKeys(tid)]);
  const st = [c.st('DELETE FROM playlist_tracks WHERE track_id=?', tid), c.st('DELETE FROM tracks WHERE id=?', tid),
    c.st('DELETE FROM votes WHERE track_id=?', tid), c.st('DELETE FROM listens WHERE track_id=?', tid), c.st('DELETE FROM sound WHERE track_id=?', tid)];
  if (t) st.push(c.st('INSERT INTO removed(fingerprint, path, title, reason, removed) VALUES(?,?,?,?,?)', t.fingerprint || '', t.path || '',
    [t.artist && t.artist !== c.artist ? t.artist : '', t.title].filter(Boolean).join(' – '), String(c.q.get('reason') || '').slice(0, 300), now()));
  await c.batch(st);
  return json({ ok: true });
}

/* covers: the browser (or sync tool) makes both sizes and stores them here, then links one to a playlist / track / merch item */
async function admImg(c, name) {
  if (!/^[\w-]{6,40}(_s)?\.jpg$/.test(name)) throw new Err(400, 'bad name');
  const n = +c.req.headers.get('content-length');
  if (!(n > 0 && n < 8e6)) throw new Err(400, 'Image missing or too large.');
  await c.env.BUCKET.put('covers/' + name, c.req.body, { httpMetadata: { contentType: 'image/jpeg' } });
  return json({ ok: true });
}

async function admCover(c) {
  const b = await c.body();
  if (!/^[\w-]{6,40}$/.test(b.name || '')) throw new Err(400, 'bad name');
  const [table, col] = { playlist: ['playlists', 'cover'], track: ['tracks', 'cover'], merch: ['merch', 'image'] }[b.kind] || [];
  if (!table) throw new Err(400, 'bad kind');
  await c.run(`UPDATE ${table} SET ${col}=?${b.kind === 'merch' ? '' : ', updated=' + now()} WHERE id=?`, b.name, b.kind === 'merch' ? +b.id : b.id);
  return json({ cover: b.name });
}

async function admContacts(c) {
  const b = await c.body();
  const status = ['promo', 'requested', 'donor', 'blocked'].includes(b.status) ? b.status : 'promo';
  const st = [];
  for (const line of String(b.text || '').split(/[\n;]+/)) {
    const m = /[^\s<>,"]+@[^\s<>,"]+\.[^\s<>,"]+/.exec(line);
    if (!m) continue;
    st.push(c.st(`INSERT INTO contacts VALUES(?,?,?,?,?,?) ON CONFLICT(email) DO UPDATE SET status=excluded.status,
      name=CASE WHEN excluded.name!='' THEN excluded.name ELSE contacts.name END`,
      m[0].toLowerCase(), line.slice(0, m.index).replace(/[<>",]/g, ' ').trim().slice(0, 200), String(b.role || '').slice(0, 200), status, '', now()));
  }
  if (st.length) await c.batch(st);
  return json({ added: st.length });
}

async function admContact(c) {
  const b = await c.body();
  const email = normEmail(b.email);
  const sets = ['name', 'role', 'status', 'note'].filter(k => k in b);
  if (sets.length) await c.run(`UPDATE contacts SET ${sets.map(k => k + '=?').join(', ')} WHERE email=?`, ...sets.map(k => String(b[k]).slice(0, 1000)), email);
  return json({ ok: true });
}

async function admRow(c, table) {
  const b = await c.body();
  const [name, cols] = { show: ['shows', ['date', 'venue', 'city', 'url', 'note']], merch: ['merch', ['title', 'price', 'url']] }[table];
  const vals = cols.map(k => k === 'url' ? cleanUrl(b[k]) : String(b[k] || '').slice(0, 1000));
  if (b.id) {
    await c.run(`UPDATE ${name} SET ${cols.map(k => k + '=?').join(', ')} WHERE id=?`, ...vals, +b.id);
    return json({ id: +b.id });
  }
  const r = await c.first(`INSERT INTO ${name}(${cols.join(',')}) VALUES(${cols.map(() => '?').join(',')}) RETURNING id`, ...vals);
  return json({ id: r.id });
}

/* Admin → Look: the artist's own background picture, a JPEG the page made. Each upload is a file of its own,
   brand/back-<v>.jpg, served as /back.jpg?v=<v>, and changes no setting: the editor shows it in its preview, and the page
   gets it only when the look with it is made live (look_back_v). Pictures neither live nor kept in a saved look go.
   A site from before keeps its brand/back.jpg, which /back.jpg serves for a version without a file of its own. */
async function admLookBack(c) {
  const n = +c.req.headers.get('content-length');
  if (!(n > 0 && n < 8e6)) throw new Err(400, 'Image missing or too large.');
  const buf = await c.req.arrayBuffer(), head = new Uint8Array(buf, 0, Math.min(3, buf.byteLength));
  if (buf.byteLength >= 8e6 || head[0] !== 0xff || head[1] !== 0xd8 || head[2] !== 0xff) throw new Err(400, 'That is not a JPEG picture, or it is too large.');
  const v = String(Date.now());
  await c.env.BUCKET.put(`brand/back-${v}.jpg`, buf, { httpMetadata: { contentType: 'image/jpeg' } });
  const keep = new Set([v, ...await backsKept(c)]), names = (await c.env.BUCKET.list({ prefix: 'brand/back-' })).objects.map(o => o.key);
  const gone = names.filter(k => !keep.has(/^brand\/back-(\d+)\.jpg$/.exec(k)?.[1]));
  if (gone.length) await c.env.BUCKET.delete(gone);
  return json({ ok: true, v });
}
/* the picture versions still needed: the live one and those of the saved looks */
async function backsKept(c) { const s = await c.settings(); return [s.look_back_v, ...(await presetsOf(c)).map(p => p.more?.look_back_v)].filter(x => /^\d{1,16}$/.test(x || '')); }
/* Presets (Admin → Look), the owner's only: no visitor's page reads them. Listing reads at most 24 rows; saving one
   reads the count of its kind and the list again (at most 36 rows) and writes the row and its three indexes; renaming
   and deleting read the list again. Measured by tools/upload_test/presets.mjs. */
const presetsOf = async c => (await c.all('SELECT id, kind, name, body, created FROM look_presets ORDER BY created LIMIT ?', 2 * MAX_THEMES)).map(presetOf).filter(Boolean);
const presetsNow = async c => json({ presets: await presetsOf(c) });
const PRESET_TAKEN = 'You have one with this name. Choose another.';
async function admPresetAdd(c) {
  const b = await c.body(), kind = ['palette', 'look'].includes(b.kind) ? b.kind : null, body = b.body && typeof b.body === 'object' ? b.body : {};
  if (!kind) throw new Err(400, 'A preset is a palette or a whole look.');
  const t = themeOf({ ...body, name: b.name, more: kind === 'look' ? body.more || {} : undefined }), keep = presetBody(t);
  if (!t.name) throw new Err(400, 'Give it a name.');
  if (keep.length > PRESET_BODY) throw new Err(400, 'This preset is too large to keep.');
  if ((await c.first('SELECT COUNT(*) AS n FROM look_presets WHERE kind=?', kind)).n >= MAX_THEMES) throw new Err(400, `You have ${MAX_THEMES} ${kind === 'look' ? 'saved looks' : 'palettes'} already, the most there can be. Delete one first.`);
  const created = +b.created > 0 && +b.created <= now() ? +b.created : now();   // Undo puts a deleted one back where it was
  try { await c.run('INSERT INTO look_presets(kind, name, body, created) VALUES(?, ?, ?, ?)', kind, t.name, keep, created); }
  catch (e) { if (/UNIQUE/i.test(String(e.message))) throw new Err(400, PRESET_TAKEN); throw e; }
  return presetsNow(c);
}
async function admPresetName(c, id) {
  const name = themeOf({ name: (await c.body()).name }).name;
  if (!name) throw new Err(400, 'Give it a name.');
  try { await c.run('UPDATE look_presets SET name=? WHERE id=?', name, +id); } catch (e) { if (/UNIQUE/i.test(String(e.message))) throw new Err(400, PRESET_TAKEN); throw e; }
  return presetsNow(c);
}
async function admPresetDel(c, id) { await c.run('DELETE FROM look_presets WHERE id=?', +id); return presetsNow(c); }
const FIRST_STEPS = ['off', 'seen', 'name', 'music', 'look', 'profile', 'legal'];
async function admSettings(c) {
  const b = await c.body();
  for (const k in b) if (k.startsWith('look_') && PUBLIC_SETTINGS.includes(k)) { try { b[k] = checkSetting(k, b[k]); } catch (e) { throw new Err(400, e.message); } }
  if ('home_pick' in b && !/^[\w-]{0,40}$/.test(String(b.home_pick ?? ''))) throw new Err(400, 'Choose a release, a different one on each visit, or none.');
  for (const k of ['shop_track_price', 'fan_price']) if (k in b && tooLow(+b[k]) && String(b[k]) !== String((await c.settings())[k])) throw new Err(400, PRICE_LOW);
  if ('shop_cart' in b && !['on', 'off'].includes(b.shop_cart)) throw new Err(400, 'The cart is either on or off.');
  if ('shop_home_buy' in b && !['on', 'off'].includes(b.shop_home_buy)) throw new Err(400, 'Price buttons on the home page are either on or off.');
  if ('shop_lossless' in b && !LL_OK(b.shop_lossless = String(b.shop_lossless))) throw new Err(400, `Lossless costs the same as the MP3s, or up to ${euro(LL_MAX)} more.`);
  for (const [k, n, what] of TIP_WORDS) if (k in b && (b[k] = String(b[k] ?? '').replace(/\s+/g, ' ').trim()).length > n) throw new Err(400, `${what} has room for ${n} characters.`);
  if ('tip_amounts' in b) {   // up to three, small to large, each within what shopTip takes
    const list = String(b.tip_amounts || '').split(',').map(x => x.trim()).filter(Boolean);
    if (list.length > 3 || list.some(x => !/^\d{1,6}$/.test(x) || +x < TIP_MIN || +x > TIP_MAX)) throw new Err(400, `Up to three amounts, each from ${euro(TIP_MIN)} to ${euro(TIP_MAX)}.`);
    b.tip_amounts = [...new Set(list.map(Number))].sort((x, y) => x - y).join(',');
  }
  if ('adm_menu' in b && !['fold', 'open'].includes(b.adm_menu)) throw new Err(400, 'The admin menu is either fold or open.');
  if ('first_steps' in b) b.first_steps = [...new Set(String(b.first_steps || '').split(/\s+/).filter(w => FIRST_STEPS.includes(w)))].join(' ');
  if (!creditOn(c.env)) for (const k of CREDIT_KEYS) delete b[k];
  if ('credit_url' in b && b.credit_url && !/^https?:\/\/[^\s]+$/i.test(String(b.credit_url).trim())) throw new Err(400, 'The credit link must start with https://.');
  if ('site_url' in b) {   // empty, or one https address without a path
    const t = String(b.site_url || '').trim();
    let u = null;
    try { u = t && new URL(/^https?:\/\//i.test(t) ? t : 'https://' + t); } catch {}
    if (t && (!u || !u.hostname.includes('.') || u.username || u.password)) throw new Err(400, 'That doesn’t look like an address. Write it like music.example.com.');
    b.site_url = u ? 'https://' + u.host : '';
  }
  const st = PUBLIC_SETTINGS.filter(k => k in b).map(k => c.st('INSERT INTO settings(k, v) VALUES(?, ?) ON CONFLICT(k) DO UPDATE SET v=excluded.v',
    k, k === 'socials' ? cleanLinks(b[k]) : k === 'donation_url' ? cleanUrl(b[k]) : String(b[k]).slice(0, 20000)));
  if (st.length) await c.batch(st);
  return json({ ok: true });
}

async function canShare(c, pid) {
  if (!await c.first('SELECT 1 AS ok FROM playlists WHERE id=?', pid)) throw new Err(404, 'not found');
  if (await c.admin()) return { owner: true };
  const u = await memberOf(c, pid);
  if (!u || !u.rights.share) throw new Err(403, 'You can’t make links for this release.');
  return u;
}
async function canEditShare(c, tok) {
  const sh = await c.first('SELECT playlist_id, created_by FROM shares WHERE token=?', tok);
  if (!sh) throw new Err(404, 'That link is gone.');
  const who = await canShare(c, sh.playlist_id);
  if (!who.owner && sh.created_by !== who.id) throw new Err(403, 'Only the person who made a link can change it.');
  return who;
}
/* the team member a link is for, when its name is a team member's name */
const personOf = async (c, label) => String(label || '').trim() ? (await c.first('SELECT id FROM users WHERE LOWER(TRIM(name)) = LOWER(TRIM(?)) AND role != ? LIMIT 1', String(label), FAN_ROLE))?.id || null : null;
async function admShare(c) {
  const b = await c.body();
  const who = await canShare(c, b.playlist);
  const tok = rid(9), role = ROLES.includes(b.role) ? b.role : 'other';
  const n = (await c.first('SELECT COUNT(*) AS n FROM shares WHERE playlist_id=?', b.playlist)).n;
  await c.run('INSERT INTO shares(token, playlist_id, label, download, created, role, color, avatar, stems, expires, created_by, user_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)', tok, b.playlist,
    String(b.label || '').slice(0, 200), b.download && (who.owner || who.rights.download) ? 1 : 0, now(), role, PALETTE.includes(b.color) ? b.color : PALETTE[n % PALETTE.length], '', who.owner && role === 'mastering' ? 1 : 0, expiry(b.expires),
    who.owner ? null : who.id, await personOf(c, b.label));
  return json({ token: tok });
}
/* People you have made private links for (a team member: the ones they made), newest first, with the role and
   colour of their latest link and the releases they have links to; plus the team, for you. For "Who is it for?". */
async function teamPeople(c) {
  const admin = await c.admin(), u = admin ? null : await c.member();
  if (!admin && (!u || u.role === FAN_ROLE)) throw new Err(401, 'Please sign in.');
  const rows = await c.all(`SELECT s.label, s.role, s.color, s.created, p.title FROM shares s JOIN playlists p ON p.id = s.playlist_id
    WHERE TRIM(COALESCE(s.label, '')) != ''${admin ? '' : ' AND s.created_by = ?'} ORDER BY s.created DESC LIMIT 500`, ...(admin ? [] : [u.id]));
  const people = new Map();
  for (const r of rows) {
    const k = r.label.trim().toLowerCase();
    if (!people.has(k)) people.set(k, { label: r.label.trim(), role: r.role || 'other', color: r.color, on: [] });
    const pr = people.get(k); if (!pr.on.includes(r.title) && pr.on.length < 4) pr.on.push(r.title);
  }
  const team = admin ? (await c.all("SELECT id, name, role FROM users WHERE role != ? ORDER BY name", FAN_ROLE)) : [];
  return json({ people: [...people.values()], team });
}

/* Everything this person may hear, release by release in the home page's order: for "keep playing" (the next
   release when one ends) and "shuffle" (random across all of it). Visitors get the public music, superfans also the
   superfan playlists, team members also what they were given; you get everything. Only playable tracks.
   The list leaves the waveforms out (600 numbers a track); ?peaks=<track id> answers one track's, for the same person. */
async function apiRadio(c) {
  const admin = await c.admin(), w = await c.who(), fan = await c.fan();
  const team = w && !w.owner && w.role !== FAN_ROLE && (await rightsOf(c, w.role)).listen;
  const given = team ? new Set((await c.all('SELECT playlist_id FROM team_access WHERE user_id=?', w.id)).map(r => r.playlist_id)) : new Set();
  const pls = (await c.all(`SELECT id, slug, title, artist, cover, kind, visibility, tracklist FROM playlists
      ORDER BY CASE kind WHEN 'release' THEN 0 ELSE 1 END, COALESCE(NULLIF(date,''),'0') DESC, created DESC`))
    .filter(p => admin || given.has(p.id) || p.visibility === 'public' || (p.visibility === 'fan' && fan));
  const ids = new Set(pls.map(p => p.id)), by = new Map(pls.map(p => [p.id, []]));
  const one = c.url.searchParams.get('peaks');
  if (one) {
    const t = (await c.all('SELECT pt.playlist_id, t.peaks FROM playlist_tracks pt JOIN tracks t ON t.id = pt.track_id WHERE t.id=? AND t.mp3_size > 0', one)).find(r => ids.has(r.playlist_id));
    if (!t) throw new Err(404, 'not found');
    return json({ peaks: JSON.parse(t.peaks || '[]') });
  }
  for (const t of await c.all(`SELECT pt.playlist_id, t.id, t.title, t.artist, t.remixer, t.duration, t.cover FROM playlist_tracks pt JOIN tracks t ON t.id = pt.track_id
      WHERE t.mp3_size > 0 ORDER BY pt.pos`)) if (ids.has(t.playlist_id)) by.get(t.playlist_id).push({ id: t.id, title: t.title, artist: t.artist, remixer: t.remixer, duration: t.duration, cover: t.cover });
  return json({ playlists: pls.map(p => ({ slug: p.slug, id: p.id, title: p.title, artist: p.artist, cover: p.cover, kind: p.kind, tracklist: p.tracklist || '', tracks: by.get(p.id) })).filter(p => p.tracks.length) });
}

/* Once: the one-track pages that "Share this track" and "Send to the team" used to make become track links on the
   release the track came from. Their links keep their token, so links already sent still work (the old address
   moves to the release). Then the pages go. */
async function foldTrackPages(db) {
  const pages = (await db.prepare(`SELECT p.id, p.notes FROM playlists p WHERE ((p.title LIKE '% – for %' AND p.owner IS NULL) OR p.made_how IN ('share', 'send'))
    AND (SELECT COUNT(*) FROM playlist_tracks pt WHERE pt.playlist_id = p.id) = 1
    AND (EXISTS (SELECT 1 FROM shares s WHERE s.playlist_id = p.id) OR EXISTS (SELECT 1 FROM sends s WHERE s.playlist_id = p.id))`).all()).results;
  for (const pg of pages) {
    const tid = (await db.prepare('SELECT track_id FROM playlist_tracks WHERE playlist_id=?').bind(pg.id).first()).track_id;
    const home = await db.prepare(`SELECT p.id FROM playlists p JOIN playlist_tracks pt ON pt.playlist_id = p.id WHERE pt.track_id=? AND p.id != ?
      AND NOT ((p.title LIKE '% – for %' OR p.made_how IN ('share', 'send')) AND (SELECT COUNT(*) FROM playlist_tracks x WHERE x.playlist_id = p.id) = 1) ORDER BY p.owner IS NOT NULL, p.created LIMIT 1`).bind(tid, pg.id).first();
    if (!home) continue;
    const st = [db.prepare("UPDATE shares SET playlist_id=?, track_id=?, note=COALESCE(NULLIF(note, ''), ?) WHERE playlist_id=?").bind(home.id, tid, pg.notes || '', pg.id),
      db.prepare('UPDATE listens SET playlist_id=? WHERE playlist_id=?').bind(home.id, pg.id)];
    for (const sd of (await db.prepare('SELECT s.id, s.user_id, s.note, u.name, u.color FROM sends s JOIN users u ON u.id = s.user_id WHERE s.playlist_id=?').bind(pg.id).all()).results) {
      const has = await db.prepare('SELECT 1 AS x FROM user_access WHERE user_id=? AND playlist_id=?').bind(sd.user_id, home.id).first();
      const tok = has ? null : rid(9);
      if (tok) st.push(db.prepare('INSERT INTO shares(token, playlist_id, label, download, created, role, color, avatar, stems, expires, created_by, track_id, note) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)')
        .bind(tok, home.id, sd.name, 0, now(), 'other', sd.color || PALETTE[0], '', 0, null, null, tid, sd.note || ''));
      st.push(db.prepare('UPDATE sends SET playlist_id=?, token=? WHERE id=?').bind(home.id, tok, sd.id));
    }
    st.push(db.prepare('DELETE FROM playlist_tracks WHERE playlist_id=?').bind(pg.id), db.prepare('DELETE FROM user_access WHERE playlist_id=?').bind(pg.id),
      db.prepare('DELETE FROM playlists WHERE id=?').bind(pg.id));
    await db.batch(st);
  }
  await db.prepare("INSERT OR REPLACE INTO settings(k, v) VALUES('mig_trackpages', ?)").bind(String(pages.length)).run();
}

/* One track for one person: a private link to that track on its release. The person sees only that track and the
   line you wrote for them; nothing else from the release, no chat. No new playlist is made: the link sits in the
   release's share panel, marked with its track. */
async function trackShare(c) {
  const b = await c.body();
  const who = await canShare(c, String(b.playlist || ''));
  const src = await c.first('SELECT * FROM playlists WHERE id=?', String(b.playlist));
  const want = [...new Set((Array.isArray(b.tracks) ? b.tracks : [b.track]).map(String))].slice(0, 100);
  const on = new Set((await c.all('SELECT track_id FROM playlist_tracks WHERE playlist_id=?', src.id)).map(r => r.track_id));
  if (!want.length || want.some(id => !on.has(id))) throw new Err(400, want.length > 1 ? 'Some of those tracks are not on this playlist.' : 'That track is not on this playlist.');
  const t = { id: want.join(',') };
  const label = String(b.label || '').trim().slice(0, 200);
  if (!label) throw new Err(400, 'Who is it for? Write a name.');
  const tok = rid(9), n = (await c.first('SELECT COUNT(*) AS n FROM shares WHERE playlist_id=?', src.id)).n;
  await c.run('INSERT INTO shares(token, playlist_id, label, download, created, role, color, avatar, stems, expires, created_by, track_id, note, user_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
    tok, src.id, label, b.download && (who.owner || who.rights.download) ? 1 : 0, now(), ROLES.includes(b.role) ? b.role : 'other', PALETTE.includes(b.color) ? b.color : PALETTE[n % PALETTE.length], '', 0,
    expiry(b.expires), who.owner ? null : who.id, t.id, String(b.note || '').trim().slice(0, 4000), await personOf(c, label));
  return json({ slug: src.slug, token: tok, url: `${c.url.origin}/p/${src.slug}?k=${tok}` });
}
/* "Hey, look at this": you send one track to someone on the team. If they can already open its release, the
   message points there; if not, they get a track link to just that track (never the whole release, no new page). They
   get a mail with a sign-in link that lands on the track, and it waits under "Sent to you" on their team page. */
async function admSend(c) {
  const b = await c.body();
  const p = await c.first('SELECT * FROM playlists WHERE id=?', String(b.playlist || ''));
  const t = p && await c.first('SELECT t.id, t.title, t.cover FROM playlist_tracks pt JOIN tracks t ON t.id = pt.track_id WHERE pt.playlist_id=? AND pt.track_id=?', p.id, String(b.track || ''));
  if (!t) throw new Err(400, 'That track is not on this playlist.');
  const u = await c.first('SELECT * FROM users WHERE id=? AND role != ?', String(b.to || ''), FAN_ROLE);
  if (!u) throw new Err(404, 'Who should get it? That person is not on the team.');
  if (!(await rightsOf(c, u.role)).listen) throw new Err(400, `${u.name}’s role can’t open releases. Change it in Team → Roles first.`);
  const note = String(b.note || '').trim().slice(0, 2000);
  let tok = null, own = false;
  if (!await c.first('SELECT 1 AS x FROM team_access WHERE user_id=? AND playlist_id=?', u.id, p.id)) {
    own = true; tok = rid(9);
    const n = (await c.first('SELECT COUNT(*) AS n FROM shares WHERE playlist_id=?', p.id)).n;
    await c.run('INSERT INTO shares(token, playlist_id, label, download, created, role, color, avatar, stems, expires, created_by, track_id, note, user_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
      tok, p.id, u.name, (await rightsOf(c, u.role)).download ? 1 : 0, now(), 'other', u.color || PALETTE[n % PALETTE.length], '', 0, null, null, t.id, note, u.id);
  }
  await c.run('INSERT INTO sends(user_id, playlist_id, track_id, note, created, token) VALUES(?,?,?,?,?,?)', u.id, p.id, t.id, note, now(), tok);
  const slug = p.slug, path = `/p/${slug}?${tok ? `k=${tok}&` : ''}play=${t.id}`;
  let mailed = false;
  if (b.mail !== false && mailer(c.env) && u.email) {
    const s = await c.settings(), first = String(u.name || '').trim().split(/\s+/)[0] || 'there';
    const link = (await signinLink(c, u.id, 7 * 1440)) + '&next=' + encodeURIComponent(path);
    await sendMail(c, u.email, `${s.artist} sent you “${t.title}”`,
      `Hi ${first},\n\n${s.artist} sent you a track: “${t.title}”${own ? '' : ` from “${p.title}”`}.\n\n${note ? `“${note}”\n\n` : ''}` +
      `Listen here (it also signs you in on this device; the link works once, for 7 days):\n${link}\n\n` +
      `Already signed in? It waits under “Sent to you” on ${c.url.origin}/admin`);
    mailed = true;
  }
  return json({ ok: true, mailed, own, slug, path, name: u.name });
}
async function admShareDel(c, tok) {
  await canEditShare(c, tok);
  await c.batch([c.st('DELETE FROM shares WHERE token=?', tok), c.st('DELETE FROM share_devs WHERE token=?', tok)]);
  return json({ ok: true });
}
/* who a link is for: role, colour (from a palette that reads in dark and light mode), avatar (one character; initials when empty) */
/* a link can stop working after a date: the admin page sends the end of that day in your time zone */
const expiry = v => Number.isFinite(+v) && +v > 0 ? +v : null;
const ROLES = ['agent', 'label', 'mastering', 'press', 'promoter', 'friend', 'other'];
const PALETTE = ['#d0694a', '#5b9bd5', '#7fb069', '#b07cc6', '#d4a53c', '#4fb3a6', '#d9738f', '#8a9a5b'];
async function admShareEdit(c, tok) {
  const who = await canEditShare(c, tok);
  const b = await c.body(), upd = {};
  if ('label' in b) { upd.label = String(b.label || '').slice(0, 200); upd.user_id = await personOf(c, upd.label); }
  if ('download' in b) upd.download = b.download && (who.owner || who.rights.download) ? 1 : 0;   // the same rights as when it was made
  if ('stems' in b && who.owner) upd.stems = b.stems ? 1 : 0;   // only you hand out the stems
  if ('role' in b && ROLES.includes(b.role)) upd.role = b.role;
  if (upd.role === 'mastering' && who.owner && !('stems' in b)) upd.stems = 1;   // as when you make a mastering link
  if ('color' in b && /^#[0-9a-f]{6}$/i.test(b.color)) upd.color = b.color;
  if ('expires' in b) upd.expires = expiry(b.expires);
  if ('avatar' in b) upd.avatar = [...String(b.avatar || '').trim()].slice(0, 2).join('');
  if (Object.keys(upd).length) await c.run(`UPDATE shares SET ${Object.keys(upd).map(k => k + '=?').join(', ')} WHERE token=?`, ...Object.values(upd), tok);
  return json({ ok: true });
}

/* a spreadsheet cell: quoted when it must be, and a cell that starts like a formula (= + - @) gets a ' in front, so a
   spreadsheet shows it as text instead of running it (anyone can write feedback or a name) */
const csvCell = v => { let t = String(v ?? ''); if (/^[=+\-@\t\r]/.test(t)) t = "'" + t; return /[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
async function admCsv(c, what) {
  const rows = what === 'contacts'
    ? await c.all('SELECT email, name, role, status, note FROM contacts ORDER BY email')
    : (await c.all('SELECT f.created, p.title AS release, f.email, f.name, f.text FROM feedback f LEFT JOIN playlists p ON p.id=f.playlist_id ORDER BY f.created DESC'))
      .map(r => ({ date: new Date(r.created * 1000).toISOString().slice(0, 16).replace('T', ' '), release: r.release, email: r.email, name: r.name, text: r.text }));
  const csv = rows.length ? [Object.keys(rows[0]), ...rows.map(Object.values)].map(r => r.map(csvCell).join(',')).join('\r\n') : '';
  return new Response(csv, { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="${fileSlug(c)}-${what}.csv"`, 'cache-control': 'no-store' } });
}

/* ---------------------------------------------------------------- mixes, videos, press (external links) */
// A pasted link is recognised as YouTube / SoundCloud / Mixcloud (played through the site's own player bar via their
// embed players) or a plain link (press). Title, author and thumbnail come from the platform's oEmbed when not given.
function detect(url) {
  const u = String(url || '').trim();
  let m;
  if ((m = /(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|live\/|shorts\/)|youtu\.be\/)([\w-]{11})/.exec(u)))
    return { provider: 'youtube', embed: m[1], url: `https://www.youtube.com/watch?v=${m[1]}`, oembed: 'https://www.youtube.com/oembed?format=json&url=' };
  if ((m = /^https?:\/\/(?:www\.|m\.)?soundcloud\.com\/([^?#]+)/.exec(u))) {
    const clean = `https://soundcloud.com/${m[1].replace(/\/$/, '')}`;
    return { provider: 'soundcloud', embed: clean, url: clean, oembed: 'https://soundcloud.com/oembed?format=json&url=' };
  }
  if ((m = /^https?:\/\/(?:www\.)?mixcloud\.com(\/[^/?#]+\/[^/?#]+\/?)/.exec(u))) {
    const path = m[1].endsWith('/') ? m[1] : m[1] + '/';
    return { provider: 'mixcloud', embed: path, url: 'https://www.mixcloud.com' + path, oembed: 'https://www.mixcloud.com/oembed/?format=json&url=' };
  }
  if (!/^https?:\/\//.test(u)) throw new Err(400, 'Paste a full link starting with https://');
  return { provider: 'link', embed: '', url: u };
}

async function admMedia(c) {
  const b = await c.body();
  let d = detect(b.url);
  if (d.provider === 'link') {   // a short link (on.soundcloud.com/…, share links): follow one redirect to see where it really points
    try {
      const loc = (await fetch(d.url, { redirect: 'manual', headers: { 'user-agent': 'mycel-site' } })).headers.get('location');
      const real = loc && detect(new URL(loc, d.url).href);
      if (real && real.provider !== 'link') d = real;
    } catch {}
  }
  let title = String(b.title || '').trim(), by = String(b.by || '').trim(), thumb = /^https:\/\//.test(b.thumb || '') ? String(b.thumb).slice(0, 500) : '';
  if (d.oembed) {
    try {
      const r = await fetch(d.oembed + encodeURIComponent(d.url), { headers: { 'user-agent': 'mycel-site' } });
      if (r.ok) {
        const o = await r.json();
        by = by || o.author_name || '';
        title = title || String(o.title || '').replace(new RegExp(` by ${(o.author_name || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`), '');
        thumb = thumb || o.thumbnail_url || '';
      }
    } catch {}
  }
  if (!title) throw new Err(400, 'Could not read a title for this link — please type one.');
  const kind = b.kind === 'press' || d.provider === 'link' ? 'press' : 'listen';
  const row = { kind, title: title.slice(0, 300), by: by.slice(0, 200), date: String(b.date || '').slice(0, 10), url: d.url, provider: d.provider,
    embed: d.embed, thumb, note: String(b.note || '').slice(0, 2000), artist: String(b.artist || '').trim().slice(0, 80) || c.artist };   // the artist or an alias, or another act a mix is under
  if (b.id) {   // keep the old picture only if the link is the same and it had one
    const old = await c.first('SELECT url, thumb FROM media WHERE id=?', +b.id);
    if (b.keep_thumb && old && old.thumb && old.url === d.url) delete row.thumb;
    await c.run(`UPDATE media SET ${Object.keys(row).map(k => k + '=?').join(', ')} WHERE id=?`, ...Object.values(row), +b.id);
    return json({ id: +b.id, ...row });
  }
  const r = await c.first(`INSERT INTO media(${Object.keys(row).join(',')}, created) VALUES(${Object.keys(row).map(() => '?').join(',')}, ?) RETURNING id`,
    ...Object.values(row), now());
  return json({ id: r.id, ...row });
}

/* ---------------------------------------------------------------- handlers: sync tool (tools/mycel.py) */
const AUDIO_KEY = /^audio\/[\w-]{4,40}\.(flac|mp3)$/;
const KEY_OK = k => AUDIO_KEY.test(k) || /^covers\/[\w-]{6,40}(_s)?\.jpg$/.test(k) || /^brand\/(favicon\.(svg|ico)|apple-touch-icon\.png|icon-(192|512|maskable-512)\.png|og\.png|qr\/[\w.-]{1,60}\.(svg|pdf|png))$/.test(k);

async function toolKnown(c) {   // removed files come back as { removed: 1 } so the sync skips them
  const [tracks, gone] = await c.batch([c.st('SELECT id, path, fingerprint, mp3_size FROM tracks WHERE path IS NOT NULL'),
    c.st('SELECT path, fingerprint FROM removed')]);
  return json([...tracks, ...gone.map(g => ({ id: null, path: g.path, fingerprint: g.fingerprint, mp3_size: 0, removed: 1 }))]);
}

async function toolPut(c) {
  const key = c.q.get('key') || '';
  if (!KEY_OK(key)) throw new Err(400, 'bad key');
  if (!c.req.headers.get('content-length')) throw new Err(411, 'length required');
  await c.env.BUCKET.put(key, c.req.body, { httpMetadata: { contentType: c.req.headers.get('content-type') || 'application/octet-stream' } });
  return json({ ok: true });
}

async function toolMpu(c, step) {
  const key = c.q.get('key') || '';
  if (!AUDIO_KEY.test(key)) throw new Err(400, 'bad key');
  if (step === 'create') {
    const ct = key.endsWith('.flac') ? 'audio/flac' : 'audio/mpeg';
    const u = await c.env.BUCKET.createMultipartUpload(key, { httpMetadata: { contentType: ct } });
    return json({ uploadId: u.uploadId });
  }
  const u = c.env.BUCKET.resumeMultipartUpload(key, c.q.get('uploadId'));
  if (step === 'part') {
    if (!c.req.headers.get('content-length')) throw new Err(411, 'length required');
    const part = await u.uploadPart(+c.q.get('n'), c.req.body);
    return json(part);
  }
  if (step === 'abort') { await u.abort(); return json({ ok: true }); }
  await u.complete((await c.body()).parts || []);
  return json({ ok: true });
}

/* where a synced track goes: onto a release page (b.release = its slug), or into a private playlist named after its folder */
async function addToPlaylist(c, b, id, t) {
  let p = null;
  const st = [];
  if (b.release) {
    p = await c.first('SELECT id FROM playlists WHERE slug=?', String(b.release));
    if (!p) throw new Err(400, `No release with the address "${b.release}".`);
  } else if (b.folder) {
    p = await c.first("SELECT id FROM playlists WHERE title=? AND kind='playlist'", String(b.folder));
    if (!p) {
      p = { id: rid() };
      st.push(c.st(`INSERT INTO playlists(id, slug, title, kind, artist, links, visibility, download, created, updated) VALUES(?,?,?,?,?,?,?,?,?,?)`,
        p.id, await uniqueSlug(c, String(b.folder)), String(b.folder), 'playlist', (await c.settings()).artist, '[]', 'private', 'off', t, t));
    }
  }
  if (!p) return st;
  st.push(c.st('INSERT OR IGNORE INTO playlist_tracks VALUES(?, ?, (SELECT COALESCE(MAX(pos), 0) + 1 FROM playlist_tracks WHERE playlist_id=?))', p.id, id, p.id));
  st.push(c.st('UPDATE playlists SET updated=? WHERE id=?', t, p.id));
  return st;
}

/* register a processed file, or a new version of one: { id?, path, fingerprint, folder, title, ..., flac_crc, mp3_crc } */
async function toolTrack(c) {
  const b = await c.body();
  const id = /^[\w-]{4,40}$/.test(b.id || '') ? b.id : null;
  if (!id) throw new Err(400, 'bad id');
  const [flac, mp3] = await Promise.all([c.env.BUCKET.head(`audio/${id}.flac`), c.env.BUCKET.head(`audio/${id}.mp3`)]);
  if (!mp3) throw new Err(400, 'MP3 not uploaded');
  const t = now();
  const audio = { duration: +b.duration || 0, src_ext: String(b.src_ext || ''), codec: String(b.codec || ''), lossless: flac ? 1 : 0, bits: +b.bits || 0,
    rate: +b.rate || 0, peaks: JSON.stringify((b.peaks || []).slice(0, 1000)), path: String(b.path || ''), fingerprint: String(b.fingerprint || ''),
    flac_size: flac ? flac.size : 0, flac_crc: flac ? (b.flac_crc >>> 0) : 0, mp3_size: mp3.size, mp3_crc: b.mp3_crc >>> 0, updated: t, audio_at: t, ...FRESH_LAYOUT,
    // the original, checked by upTrack(); new audio from anywhere else (the sync tool) no longer matches an earlier one
    orig_ext: c.orig?.ext || null, orig_size: c.orig?.size || null, orig_crc: c.orig ? c.orig.crc : null };
  const old = await c.first('SELECT id, cover, orig_ext FROM tracks WHERE id=?', id);
  if (old?.orig_ext && !c.orig) await c.env.BUCKET.delete(originalKeys(id));
  if (old) {  // new bounce of a known file: swap the audio, keep the title, notes and everything you edited on the site
    if (b.cover && !old.cover) audio.cover = b.cover;
    await c.run(`UPDATE tracks SET ${Object.keys(audio).map(k => k + '=?').join(', ')} WHERE id=?`, ...Object.values(audio), id);
    if (b.release) await c.batch(await addToPlaylist(c, b, id, t));
    await prepTrack(c, id);
    return json({ id, updated: true });
  }
  const meta = Object.fromEntries(['title', 'artist', 'remixer', 'bpm', 'key', 'isrc', 'year', 'genre', 'lyrics', 'stage'].map(k => [k, b[k] ? String(b[k]).slice(0, 50000) : null]));
  const row = { id, ...meta, links: '[]', cover: b.cover || null, plays: 0, created: t, ...audio };
  const st = [c.st(`INSERT INTO tracks(${Object.keys(row).join(',')}) VALUES(${Object.keys(row).map(() => '?').join(',')})`, ...Object.values(row))];
  st.push(...await addToPlaylist(c, b, id, t));
  await c.batch(st);
  await prepTrack(c, id);
  return json({ id, created: true });
}

/* ---------------------------------------------------------------- handlers: upload in the browser (static/upload.js)
   The same steps as the sync tool, but for the signed-in owner's browser. The tool's key is never in the page, so these
   have their own addresses and checks: the owner's session and X-Site: 1 (for reading too), and never a key. */
const UP_PART = 10 * 1024 * 1024;   // the engine's part size, and the most one request may carry
const ORIG_KEY = /^originals\/[\w-]{4,40}\.(wav|aiff)$/;
const UP_TYPES = { flac: 'audio/flac', mp3: 'audio/mpeg', wav: 'audio/wav', aiff: 'audio/aiff', jpg: 'image/jpeg' };
const originalKeys = id => ['wav', 'aiff'].map(x => `originals/${id}.${x}`);
const fromBrowser = fn => (c, ...a) => {
  const h = c.req.headers, site = h.get('sec-fetch-site');   // browsers set this themselves, a page cannot change it
  if (h.get('authorization') || h.get('x-site') !== '1' || (site && site !== 'same-origin')) throw new Err(403, 'forbidden');
  return fn(c, ...a);
};
function upKey(c, cover) {
  const key = c.q.get('key') || '';
  if (!AUDIO_KEY.test(key) && !ORIG_KEY.test(key) && !(cover && /^covers\/[\w-]{6,40}(_s)?\.jpg$/.test(key))) throw new Err(400, 'bad key');
  return key;
}
function upLength(c) {
  const n = +c.req.headers.get('content-length');
  if (!(n > 0)) throw new Err(411, 'length required');
  if (n > UP_PART) throw new Err(413, 'too large');
}
const upMeta = (c, key) => ({ httpMetadata: { contentType: UP_TYPES[key.split('.').pop()] }, customMetadata: { up: String(c.q.get('up') || '').slice(0, 40) } });

async function upPut(c) {
  const key = upKey(c, true);
  upLength(c);
  await c.env.BUCKET.put(key, c.req.body, upMeta(c, key));
  return json({ ok: true });
}

/* An upload R2 no longer knows (finished, aborted or older than a week) answers 410: the browser starts that file again. */
async function upMpu(c, step) {
  const key = upKey(c);
  if (step === 'create') return json({ uploadId: (await c.env.BUCKET.createMultipartUpload(key, upMeta(c, key))).uploadId });
  const id = c.q.get('uploadId'), n = +c.q.get('n'), up = c.q.get('up');
  if (!id) throw new Err(400, 'bad upload');
  if (step === 'part') {
    upLength(c);
    if (!(Number.isInteger(n) && n > 0 && n <= 10000)) throw new Err(400, 'bad part');
  }
  const u = c.env.BUCKET.resumeMultipartUpload(key, id);
  try {
    if (step === 'part') return json(await u.uploadPart(n, c.req.body));
    if (step === 'abort') await u.abort();
    else await u.complete((await c.body()).parts || []);
  } catch (e) {
    if (e instanceof Err || !/10024|does not exist|NoSuchUpload/i.test(String(e && e.message))) throw e;
    if (step === 'abort') return json({ ok: true });
    // the answer to an earlier "complete" may have been lost: it is done if the stored file carries this upload's mark
    const have = step === 'complete' && up && await c.env.BUCKET.head(key);
    if (!have || have.customMetadata?.up !== up) throw new Err(410, 'This upload has expired.');
  }
  return json({ ok: true });
}

/* registers like the sync tool, after checking that what is stored is what the browser made; files of an older version that
   this one does not replace (a FLAC when the new file is an MP3, an earlier original) would no longer match, so they go */
async function upTrack(c) {
  const b = await c.body(), id = /^[\w-]{4,40}$/.test(b.id || '') ? b.id : null;
  if (!id) throw new Err(400, 'bad id');
  const orig = b.original && originalKeys(id).find(k => k.endsWith('.' + b.original.ext));
  if (b.original && !orig) throw new Err(400, 'bad original');
  // its CRC-32 comes from the browser, like the FLAC's and the MP3's (a page from before A8 sends none: then it goes out as stored)
  if (orig) c.orig = { ext: b.original.ext, size: +b.original.size, crc: Number.isInteger(b.original.crc) ? b.original.crc >>> 0 : null };
  const want = [[`audio/${id}.mp3`, b.mp3_size], ...(b.flac_size ? [[`audio/${id}.flac`, b.flac_size]] : []), ...(orig ? [[orig, b.original.size]] : [])];
  const have = await Promise.all(want.map(([k]) => c.env.BUCKET.head(k)));
  if (want.some(([, size], i) => !have[i] || have[i].size !== size)) throw new Err(409, 'A file is missing or not complete.');
  const keep = new Set(want.map(([k]) => k));
  await c.env.BUCKET.delete([`audio/${id}.flac`, ...originalKeys(id)].filter(k => !keep.has(k)));
  const r = await toolTrack(c);
  // the fingerprint of the old audio no longer fits; a missing or unusable new one never stops the upload
  const snd = soundRow(b.sound);
  await (snd ? soundSave(c, id, snd) : c.run('DELETE FROM sound WHERE track_id=?', id)).catch(() => {});
  return r;
}

/* ---------------------------------------------------------------- sound fingerprints (static/sound.js)
   The artist's browser listens to each track while it uploads and sends 512 numbers; the site keeps them with the
   track. Nothing here sends them anywhere, and no public answer carries them.
   The model that listens (78 MB) is too big for a site's own files, so it lies in the site's storage (R2, models/…).
   It gets there once, when the owner asks for it in Admin → Storage: this Worker fetches the three files from
   huggingface.co, where the model is published, and R2 only takes each one if it is exactly the file named here
   (sha256). The request to Hugging Face carries no cookie and nothing about the music; Cloudflare adds the site's own
   address to every request a Worker makes (the CF-Worker header), so Hugging Face sees that. The setting sound_model holds
   the model's size while it is in storage; like hello_at it is not sent to pages. */
/* id names the measure: the model, its size, and the loudness every track is brought to first (sound.js says how) */
const SOUND = { id: 'Xenova/larger_clap_music_and_speech@q8-level-14dB', dim: 512, repo: 'Xenova/larger_clap_music_and_speech', rev: 'e9fd5ac1dbf3280936a7fc3ec8a020453ff184db',
  files: [['config.json', 596, '82a388031546d4dd20069ed73a39990baf033fa5f3b057386bc05ed09ece3322', 'application/json'],
    ['preprocessor_config.json', 541, '9739f58296aa6f9ac18008fd0150fb2649bc554985fbde86d0a4041c882ac753', 'application/json'],
    ['onnx/audio_model_quantized.onnx', 78155433, '021dd4fb962b4ed20cc3a6730b09e0ccf9f9c49931047032118a3b64828513a6', 'application/octet-stream']] };
const SOUND_BYTES = SOUND.files.reduce((n, f) => n + f[1], 0), SOUND_FROM = 'https://huggingface.co';
const soundKey = path => `models/${SOUND.repo}/${path}`;
const setSetting = (c, k, v) => c.run('INSERT INTO settings(k, v) VALUES(?, ?) ON CONFLICT(k) DO UPDATE SET v=excluded.v', k, String(v));

/* what a browser sent → what is stored, or null: this site's measure, 512 finite numbers of length 1 */
function soundRow(o) {
  if (!o || o.model !== SOUND.id || typeof o.vec !== 'string' || o.vec.length > 4096) return null;
  let bytes;
  try { bytes = Uint8Array.from(atob(o.vec), ch => ch.charCodeAt(0)); } catch { return null; }
  if (bytes.length !== SOUND.dim * 4) return null;
  const v = new Float32Array(bytes.buffer);
  let len = 0;
  for (const x of v) { if (!Number.isFinite(x)) return null; len += x * x; }
  if (Math.abs(Math.sqrt(len) - 1) > 0.01) return null;
  const whole = n => (Number.isInteger(n) && n >= 0 && n < 1e6 ? n : 0);
  return { bytes, windows: whole(o.windows), silent: whole(o.silent) };
}
const soundSave = (c, id, r) => c.run(`INSERT INTO sound(track_id, model, vec, windows, silent, made) VALUES(?,?,?,?,?,?)
  ON CONFLICT(track_id, model) DO UPDATE SET vec=excluded.vec, windows=excluded.windows, silent=excluded.silent, made=excluded.made`, id, SOUND.id, r.bytes.buffer, r.windows, r.silent, now());

/* Admin → Storage: is the model here, and which tracks have their fingerprint */
async function soundState(c) {
  const [heads, rows] = await Promise.all([Promise.all(SOUND.files.map(f => c.env.BUCKET.head(soundKey(f[0])))), c.all('SELECT track_id FROM sound WHERE model=?', SOUND.id)]);
  const ready = heads.every((h, i) => h && h.size === SOUND.files[i][1]);
  if (ready !== !!+(await c.settings()).sound_model) await setSetting(c, 'sound_model', ready ? SOUND_BYTES : 0);   // the storage meter counts it
  return json({ id: SOUND.id, model: { ready, bytes: SOUND_BYTES, from: new URL(SOUND_FROM).hostname }, have: rows.map(r => r.track_id) }, 200, { 'cache-control': 'no-store' });
}
async function soundModelGet(c) {
  for (const [path, size, sha256, contentType] of SOUND.files) {
    const key = soundKey(path), have = await c.env.BUCKET.head(key);
    if (have && have.size === size) continue;
    let r;
    try { r = await fetch(`${c.env.SOUND_FROM || SOUND_FROM}/${SOUND.repo}/resolve/${SOUND.rev}/${path}`, { headers: { 'user-agent': 'mycel-site' } }); } catch { r = null; }
    if (!r || !r.ok || !r.body) throw new Err(502, 'The model could not be fetched right now. Try again later.');
    // R2 refuses the file unless it has exactly this length and these contents
    try { await c.env.BUCKET.put(key, r.body.pipeThrough(new FixedLengthStream(size)), { sha256, httpMetadata: { contentType } }); }
    catch { throw new Err(502, 'The model did not arrive whole, so it was not stored. Try again.'); }
  }
  await setSetting(c, 'sound_model', SOUND_BYTES);
  return json({ ok: true, bytes: SOUND_BYTES });
}
async function soundModelDrop(c) {
  await c.env.BUCKET.delete(SOUND.files.map(f => soundKey(f[0])));
  await setSetting(c, 'sound_model', 0);
  return json({ ok: true });
}
/* the model's files, for the owner's browser only; anything else under that address does not exist */
function soundFile(c, path) {
  const f = path.startsWith(SOUND.repo + '/') && SOUND.files.find(x => x[0] === path.slice(SOUND.repo.length + 1));
  if (!f) throw new Err(404, 'not found');
  return serveObject(c, soundKey(f[0]), { cache: 'private, max-age=31536000, immutable', type: f[3] });
}
/* a fingerprint made later, from the stored stream, for a track that has none */
async function soundPut(c, id) {
  if (!await c.first('SELECT 1 FROM tracks WHERE id=?', id)) throw new Err(404, 'No such track.');
  const row = soundRow(await c.body());
  if (!row) throw new Err(400, 'This fingerprint can’t be used.');
  await soundSave(c, id, row);
  return json({ ok: true });
}

/* ---------------------------------------------------------------- the page shell, with search and link-preview tags
   One public address counts for search engines: every page names it as canonical, and the same pages on any other
   address (the …workers.dev one, which old share links use) are marked noindex. It is SITE_URL when the config has one,
   else the setting site_url, else the address the request came to. The setting fills itself (fetch()): a request can
   only arrive under a name that the owner added to this Worker in Cloudflare, so the first one that is not a
   workers.dev name or a local one is the site's own domain. Admin → Set-up → Domain changes it. */
const canonBase = c => (c.env.SITE_URL || c._settings?.site_url || c.url.origin).replace(/\/$/, '');
const ownAddress = host => host.includes('.') && !/(\.workers\.dev|\.localhost|\.local|\.test)$|^[\d.]+$|:/.test(host);
const fileSlug = c => slugify(c.artist);
const isCanon = c => c.url.hostname === new URL(canonBase(c)).hostname || /^(localhost|127\.0\.0\.1)$/.test(c.url.hostname);
const esc = v => String(v ?? '').replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
const clip = (t, n) => { t = String(t || '').replace(/\s+/g, ' ').trim(); return t.length <= n ? t : t.slice(0, t.lastIndexOf(' ', n - 1)) + '…'; };

/* What crawlers get before JavaScript runs: schema.org data (Google's rich results for the band, releases and
   upcoming gigs) and the same facts as plain HTML inside <main>, which the app replaces as soon as it starts. */
const iso = sec => { sec = Math.round(sec || 0); return `PT${Math.floor(sec / 60)}M${sec % 60}S`; };
const ldScript = o => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, '\\u003c')}</script>`;
function band(s, base) {
  const socials = (() => { try { return JSON.parse(s.socials || '[]'); } catch { return []; } })();
  return { '@type': 'MusicGroup', '@id': base + '/#band', name: s.artist, url: base + '/', genre: String(s.genres || '').split(',').map(g => g.trim()).filter(Boolean),
    description: clip(s.bio, 300) || s.tagline, image: base + '/icon-512.png', sameAs: socials.map(x => x.url).filter(Boolean),
    ...(s.contact ? { contactPoint: { '@type': 'ContactPoint', contactType: 'booking', email: s.contact, name: s.contact_name || undefined } } : {}) };
}
/* a written tracklist (mixes and sets): one line per track, leading numbers dropped */
const tlLines = t => String(t || '').split('\n').map(l => l.replace(/^\s*\d+[.)]?\s+/, '').trim()).filter(Boolean);
const tlHtml = t => tlLines(t).length ? `<ol>${tlLines(t).map(l => `<li>${esc(l)}</li>`).join('')}</ol>` : '';
/* a mix's place (static/places.js) is a Place where it was made; its label is a record label, unless it is a mix from
   before the place had fields of its own and nobody has said yet what the text is (place_ask) */
const ldLabel = p => p.label && !(p.kind === 'mix' && p.place_ask) ? { '@type': 'Organization', name: p.label } : undefined;
const ldPlace = p => p.kind !== 'mix' || !(p.venue || p.venue_city || p.venue_country) ? undefined : { '@type': 'Place', name: p.venue || undefined,
  address: p.venue_city || p.venue_country ? { '@type': 'PostalAddress', addressLocality: p.venue_city || undefined, addressCountry: p.venue_country || undefined } : undefined };
const factsHtml = p => [placeOf(p), p.label].filter(Boolean).map(x => ' · ' + esc(x)).join('');
async function crawlerView(c, s, base, p) {
  const fmtDate = d => d ? d.split('-').reverse().join('.') : '';
  if (p && p.visibility === 'teaser') {   // coming soon: metadata and blurb, never the tracklist
    const ld = { '@context': 'https://schema.org', '@type': 'MusicAlbum', name: p.title, url: `${base}/p/${encodeURIComponent(p.slug)}`,
      byArtist: { '@type': 'MusicGroup', name: p.artist || s.artist, '@id': base + '/#band' }, image: p.cover ? `${base}/media/c/${p.cover}.jpg` : undefined,
      recordLabel: ldLabel(p), locationCreated: ldPlace(p) };
    const html = `<div class="ssr wrap"><h1>${esc(p.title)}</h1><p>${esc(p.artist || s.artist)}${factsHtml(p)}${p.soon ? ' · ' + esc(p.soon) : ''}</p>` +
      (p.blurb ? `<p>${esc(p.blurb)}</p>` : '') + tlHtml(p.tracklist) + `<p><a href="/">${esc(s.artist)}</a></p></div>`;
    return { ld: ldScript(ld), html };
  }
  if (p) {   // a public release
    const tracks = await c.all(`SELECT t.title, t.duration FROM playlist_tracks pt JOIN tracks t ON t.id = pt.track_id
      WHERE pt.playlist_id = ? ORDER BY pt.pos`, p.id);
    const ld = { '@context': 'https://schema.org', '@type': 'MusicAlbum', name: p.title, url: `${base}/p/${encodeURIComponent(p.slug)}`,
      byArtist: !p.artist || p.artist === s.artist ? { '@type': 'MusicGroup', name: s.artist, '@id': base + '/#band' } : { '@type': 'MusicGroup', name: p.artist }, datePublished: p.date || undefined,
      image: p.cover ? `${base}/media/c/${p.cover}.jpg` : undefined, numTracks: tracks.length || undefined,
      recordLabel: ldLabel(p), locationCreated: ldPlace(p),
      track: tracks.map((t, i) => ({ '@type': 'MusicRecording', position: i + 1, name: t.title, duration: t.duration ? iso(t.duration) : undefined })) };
    const html = `<div class="ssr wrap"><h1>${esc(p.title)}</h1><p>${esc(p.artist || s.artist)}${factsHtml(p)}${p.catno ? ' · ' + esc(p.catno) : ''}${p.date ? ' · ' + fmtDate(p.date) : ''}</p>` +
      (p.notes ? `<p>${esc(p.notes)}</p>` : '') + tlHtml(p.tracklist) + (tracks.length ? `<ol>${tracks.map(t => `<li>${esc(t.title)}</li>`).join('')}</ol>` : '') +
      `<p><a href="/">${esc(s.artist)}</a></p></div>`;
    return { ld: ldScript(ld), html };
  }
  const today = new Date().toISOString().slice(0, 10);
  const [rels, shows] = await c.batch([
    c.st("SELECT slug, title, artist, label, date, soon, visibility, kind, event, venue, venue_city, venue_country FROM playlists WHERE visibility IN ('public', 'teaser') ORDER BY COALESCE(NULLIF(date,''),'0') DESC"),
    c.st('SELECT date, venue, city, url, note FROM shows WHERE date >= ? ORDER BY date LIMIT 10', today)]);
  const events = shows.map(g => ({ '@type': 'MusicEvent', name: `${s.artist} at ${g.venue}`, startDate: g.date,
    eventStatus: 'https://schema.org/EventScheduled', eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
    location: { '@type': 'Place', name: g.venue, address: { '@type': 'PostalAddress', addressLocality: g.city } },
    performer: { '@id': base + '/#band' }, url: g.url || base + '/#live', image: base + '/og.png' }));
  const ld = { '@context': 'https://schema.org', '@graph': [band(s, base),
    { '@type': 'WebSite', '@id': base + '/#site', name: s.artist, url: base + '/' }, ...events] };
  /* the same sections in the same order as the page people see (Admin → Look); a hidden one is left out here too */
  const parts = { live: (shows.length ? `<h2>Live</h2><ul>${shows.map(g => `<li>${fmtDate(g.date)} — ${esc(g.city)} — ${g.url ? `<a href="${esc(g.url)}">${esc(g.venue)}</a>` : esc(g.venue)}</li>`).join('')}</ul>` : ''),
    music: (rels.length ? `<h2>Releases</h2><ul>${rels.map(r => `<li><a href="/p/${encodeURIComponent(r.slug)}">${esc(r.title)}</a>${r.label || placeOf(r) ? ' — ' + esc([placeOf(r), r.label].filter(Boolean).join(' · ')) : ''}${r.visibility === 'teaser' ? ' (' + esc(r.soon || 'coming soon') + ')' : r.date ? ' (' + r.date.slice(0, 4) + ')' : ''}</li>`).join('')}</ul>` : ''),
    bio: (s.bio ? `<p>${esc(s.bio)}</p>` : '') + (s.contact ? `<h2>Booking</h2><p>${esc(s.contact_name || '')} <a href="mailto:${esc(s.contact)}">${esc(s.contact)}</a></p>` : '') };
  const html = `<div class="ssr wrap"><h1>${esc(s.artist)}</h1>${s.tagline ? `<p>${esc(s.tagline)}</p>` : ''}` + sectionsOf(s).map(k => parts[k] || '').join('') + '</div>';
  return { ld: ldScript(ld), html };
}

/* A design other than Today (static/looks/): its name on <html>, its stylesheet after style.css and its script, with what
   they share (base.css, base.js), before app.js. Today writes nothing, so the page stays exactly as it was. */
const designed = (html, d, key) => d === 'today' ? html : html.replace('<html lang="en">', () => `<html lang="en" data-look="${d}" data-look-key="${+key}">`)
  .replace('<link rel="stylesheet" href="/static/style.css">', () => `<link rel="stylesheet" href="/static/style.css">\n<link rel="stylesheet" href="/static/looks/base.css">\n<link rel="stylesheet" href="/static/looks/${d}.css">`)
  .replace('<script src="/static/app.js"></script>', () => `<script src="/static/looks/base.js"></script>\n<script src="/static/looks/${d}.js"></script>\n<script src="/static/app.js"></script>`);

async function shell(c) {
  const s = await c.settings(), base = canonBase(c), path = c.url.pathname;
  const onCanon = isCanon(c);
  let title = s.tagline ? `${s.artist} — ${s.tagline}` : s.artist, desc = clip(s.bio, 160) || s.tagline, type = 'website';
  let img = `${base}/og.png`, imgWH = [1200, 630], index = true, status = 200, extra = '';
  const m = /^\/p\/([^/]+)\/?$/.exec(path);
  let view = null;
  if (m) {
    const p = await c.first('SELECT * FROM playlists WHERE slug=?', decodeURIComponent(m[1]));
    if (c.q.get('k')) {   // a link that lives on another playlist now (its track moved, or an old one-track page): send it there
      const mv = await c.first('SELECT p.slug FROM shares s JOIN playlists p ON p.id = s.playlist_id WHERE s.token=?', c.q.get('k'));
      if (mv && mv.slug !== decodeURIComponent(m[1])) return new Response(null, { status: 302, headers: { location: `/p/${mv.slug}${c.url.search}` } });
    }
    const teaser = p && p.visibility === 'teaser' && !c.q.get('k');   // with a share link it previews like a private release
    if (p && (p.visibility === 'public' || teaser)) view = await crawlerView(c, s, base, p);
    if (p && p.visibility !== 'private' && (p.visibility !== 'teaser' || teaser)) {
      title = `${p.title} — ${p.artist || s.artist}`;
      desc = p.visibility === 'fan' ? clip(p.blurb, 160) || `For superfans of ${s.artist}.` : teaser ? clip([p.soon, p.blurb].filter(Boolean).join(' — '), 160) || `New music from ${s.artist}, coming soon.`
        : clip(p.notes, 160) || [p.kind === 'album' ? 'Album' : '', placeOf(p), p.label, p.catno, p.date].filter(Boolean).join(' · ') || desc;
      type = 'music.album';
      if (p.cover) { img = `${base}/media/c/${p.cover}_s.jpg`; imgWH = [480, 480]; }   // the 480 px cover: WhatsApp drops images over ~600 KB
      extra = `<meta property="music:musician" content="${base}/">` + (/^\d{4}-\d{2}-\d{2}$/.test(p.date || '') ? `<meta property="music:release_date" content="${p.date}">` : '');
    }
    else if (p && c.q.get('k')) {   // a private link: a friendly preview that gives nothing away without the link
      const sh = await c.first('SELECT label FROM shares WHERE token=? AND playlist_id=? AND (expires IS NULL OR expires > ?)', c.q.get('k'), p.id, now());
      if (sh) {
        title = `Private listening — ${p.artist || s.artist}`;
        desc = `${sh.label ? `Shared with ${sh.label}. ` : ''}A private link to unreleased music — please don't forward it.`;
      }
    }
    if (!p || p.visibility === 'private' && !c.q.get('k') && !await c.who()) status = 404;   // a stranger can't tell a private release from none
    if (!p || !(p.visibility === 'public' || teaser)) index = false;
  } else if (path === '/legal') title = `Impressum & privacy — ${s.artist}`;
  else if (path === '/cart') { title = `Your cart — ${s.artist}`; index = false; }
  else if (path === '/why' && s.why !== 'off') { title = `Why this page exists — ${s.artist}`; desc = `Everything ${s.artist} has released streams here, free and in full. Buy the download to own it. No platform in between.`; }
  else if (path.startsWith('/admin') || path === '/signin' || path.startsWith('/order/')) index = false;
  else if (path !== '/') { status = 404; index = false; }
  else if (path === '/') view = await crawlerView(c, s, base, null);
  const url = base + (m || path === '/legal' || path === '/why' ? path : '/');
  const meta = (k, v, attr = 'property') => v ? `<meta ${attr}="${k}" content="${esc(v)}">` : '';
  const head = [
    meta('description', desc, 'name'),
    index && onCanon ? `<link rel="canonical" href="${esc(url)}">` : '<meta name="robots" content="noindex">',
    meta('og:site_name', s.artist), meta('og:type', type), meta('og:title', title), meta('og:description', desc), meta('og:url', url),
    meta('og:image', img), imgWH ? meta('og:image:width', imgWH[0]) + meta('og:image:height', imgWH[1]) : '', meta('og:image:alt', img.endsWith('/og.png') ? `${s.artist} logo` : `Cover of ${title}`),
    meta('twitter:card', img.endsWith('/og.png') ? 'summary_large_image' : 'summary', 'name'), extra, view ? view.ld : '',
  ].join('');
  // Cloudflare Web Analytics: cookie-free, no personal profiles; only when a token is set in Admin → Activity → Visitors
  const beacon = /^[\w-]{10,64}$/.test(s.analytics_token || '') ? `<script defer src="https://static.cloudflareinsights.com/beacon.min.js" data-cf-beacon='{"token": "${s.analytics_token}"}'></script>` : '';
  /* the look: its colours are in the page itself, after the stylesheet, so no visitor sees the standard colours first */
  /* ?look= (with ?lkey=, a key not drawn yet): the owner's previews in Admin → Look show the page in another design */
  const tryLook = DESIGNS[c.q.get('look')] ? c.q.get('look') : null, tryKey = /^\d{1,9}$/.test(c.q.get('lkey') || '') ? c.q.get('lkey') : null;
  /* trying a design (Admin → Look) may also try Blueprint's machine and paper, Abyss's creature, water and glow: lookOf keeps only values it knows */
  const look = lookOf(tryLook ? { ...s, look_design: tryLook, look_machine: c.q.get('lmach') ?? s.look_machine, look_paper: c.q.get('lpaper') ?? s.look_paper,
    look_species: c.q.get('lspec') ?? s.look_species, look_water: c.q.get('lwater') ?? s.look_water, look_glow: c.q.get('lglow') ?? s.look_glow } : s), css = lookCss(look), [tl, td] = themeColors(look);
  return new Response(designed(TEMPLATE, look.design, tryKey || keyOf(s)).replace("'#e9e8e0':'#121311'", () => `'${tl}':'${td}'`).replace('</head>', () => `<style id="look">${css}</style>\n</head>`).replace('<!--og-->', () => head).replace('<main id="app"></main>', () => `<main id="app">${view ? view.html : ''}</main>`).replace('<title>Mycel</title>', () => `<title>${esc(title)}</title>`).replace('content="Mycel"', () => `content="${esc(s.artist)}"`).replace('</body>', () => beacon + '</body>'),
    { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' } });
}

/* QR stickers point at /q (or /q/<batch>, e.g. /q/fest, for a separate count). A scan adds one to today's count
   for that batch and forwards to the home page. Nothing about the person is stored: no IP, no cookie, no device.
   Bots and link previews are forwarded without counting. */
const BOTS = /bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|telegram|slack|discord|curl|wget|python|headless/i;
/* Brakes that cost no rows: what one address (an IPv6 /64 as one) did lately, kept in this Worker's memory. A play counts
   once per track and address in half an hour, a QR scan once per batch in an hour; one address sends at most 120 play
   reports an hour and starts at most NEW_LISTENS new ones. A Worker forgets on restart and others keep their own count,
   so it is a brake on one address flooding the site, not an exact count. */
const HITS = new Map(), NEW_LISTENS = 30, QR_TAGS = 20;
function often(c, what, max, secs) {
  const k = what + '|' + ipOf(c), t = now();
  let e = HITS.get(k);
  if (!e || e.until < t) { if (HITS.size > 50000) for (const [x, v] of HITS) if (v.until < t || HITS.size > 40000) HITS.delete(x); e = { n: 0, until: t + secs }; HITS.set(k, e); }
  return ++e.n > max;
}
function fresh(c, id) {   // a listen id this address has not sent before: at most NEW_LISTENS an hour
  const k = 'ids|' + ipOf(c), t = now();
  let e = HITS.get(k);
  if (!e || e.until < t) { e = { ids: new Set(), until: t + 3600 }; HITS.set(k, e); }
  if (e.ids.has(id)) return false;
  if (e.ids.size >= NEW_LISTENS) return true;
  e.ids.add(id); return false;
}
async function qrScan(c, tag) {
  tag = String(tag || 'sticker').toLowerCase().slice(0, 30);
  const day = new Date().toISOString().slice(0, 10);   // a new batch name counts while the day has fewer than QR_TAGS, else as "other"
  if (await c.on('qr') && !BOTS.test(c.req.headers.get('user-agent') || '') && !often(c, 'q:' + tag, 1, 3600) && !often(c, 'q', 10, 3600)) c.ex.waitUntil(c.run(
    `INSERT INTO scans(day, tag, n) SELECT ?, CASE WHEN EXISTS (SELECT 1 FROM scans WHERE day=? AND tag=?) OR (SELECT COUNT(*) FROM scans WHERE day=?) < ${QR_TAGS} THEN ? ELSE 'other' END, 1
     ON CONFLICT(day, tag) DO UPDATE SET n = n + 1`, day, day, tag, day, tag).catch(() => {}));
  return new Response(null, { status: 302, headers: { location: '/', 'cache-control': 'no-store' } });
}
/* Every play of a release for its stats panel: when, which track, who (a team member or a link holder by name,
   everyone else as visitors), seconds heard, how far, finished. The page groups and charts these itself. */
async function admPlays(c, slug) {
  const p = await c.first('SELECT id FROM playlists WHERE slug=?', slug);
  if (!p) throw new Err(404, 'Nothing here.');
  const rows = await c.all('SELECT created AS t, track_id AS k, share AS w, seconds AS sec, CASE WHEN dur > 0 THEN maxpos / dur ELSE 0 END AS r, done AS f FROM listens WHERE playlist_id=? ORDER BY created', p.id);
  /* a link that belongs to someone on the team counts as them: the links come once, not joined to every play */
  const own = new Map((await c.all("SELECT token, user_id FROM shares WHERE token IN (SELECT value FROM json_each(?)) AND user_id IS NOT NULL AND user_id != ''",
    JSON.stringify([...new Set(rows.map(r => r.w).filter(w => w && !w.startsWith('u:')))]))).map(x => [x.token, 'u:' + x.user_id]));
  for (const r of rows) if (own.has(r.w)) r.w = own.get(r.w);
  const who = {}, ws = [...new Set(rows.map(r => r.w).filter(Boolean))];   // who listened, from the plays in hand: no second pass over them
  for (const u of await c.all('SELECT id, name, color FROM users WHERE id IN (SELECT value FROM json_each(?))', JSON.stringify(ws.filter(w => w.startsWith('u:')).map(w => w.slice(2))))) who['u:' + u.id] = { name: u.name, color: u.color, team: 1 };
  for (const s of await c.all('SELECT token, label FROM shares WHERE token IN (SELECT value FROM json_each(?))', JSON.stringify(ws.filter(w => !w.startsWith('u:'))))) who[s.token] ||= { name: s.label || 'Untitled link' };
  return json({ rows, who });
}

/* Kept figures. A finished day does not change, so the statistics count it once and keep it (stat_days); only today is
   read live. Sales are kept until an order changes (ver 'orders', raised by a trigger), the mailing list's counts for the day. Days run on
   Berlin time; the scans table keeps its own days (UTC), as it always did. */
const berlinDay = t => new Date(t * 1000).toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
function dayStart(day) {   // 00:00 in Berlin on that day, in seconds
  const g = Date.parse(day + 'T00:00:00Z') / 1000;
  return g - (Date.parse(new Date(g * 1000).toLocaleString('sv-SE', { timeZone: 'Europe/Berlin' }).replace(' ', 'T') + 'Z') / 1000 - g);
}
const nextDay = day => new Date(Date.parse(day + 'T12:00:00Z') + 864e5).toISOString().slice(0, 10);
const keptPut = (c, day, k, v) => c.st('INSERT OR REPLACE INTO stat_days(day, k, v) VALUES(?,?,?)', day, k, JSON.stringify(v));
/* plays per day: count, finished, through private links, seconds, and per release and track */
function playSum(rows) {
  const d = { n: 0, done: 0, shared: 0, secs: 0, rel: {}, trk: {} };
  for (const x of rows) { d.n++; if (x.done) d.done++; if (x.share) d.shared++; d.secs += x.seconds || 0; d.rel[x.p] = (d.rel[x.p] || 0) + 1; d.trk[x.t] = (d.trk[x.t] || 0) + 1; }
  return d;
}
const PLAYS_OF = 'SELECT created AS at, seconds, done, share, playlist_id AS p, track_id AS t FROM listens WHERE created >= ? AND created < ?';
async function keptPlays(c, keys) {
  const today = keys.at(-1), t0 = dayStart(today);
  const have = new Map((await c.all("SELECT day, v FROM stat_days WHERE k='plays' AND day >= ? AND day < ?", keys[0], today)).map(r => [r.day, JSON.parse(r.v)]));
  const miss = keys.slice(0, -1).filter(d => !have.has(d)), st = [];
  if (miss.length) {   // the first look of a day: yesterday (and any day not yet kept) counted once
    const by = Object.fromEntries(miss.map(d => [d, []]));
    for (const x of await c.all(PLAYS_OF, dayStart(miss[0]), t0)) by[berlinDay(x.at)]?.push(x);
    for (const d of miss) { have.set(d, playSum(by[d])); st.push(keptPut(c, d, 'plays', have.get(d))); }
  }
  /* all time: the total up to some day, kept, plus the days after it */
  const last = await c.first("SELECT day, v FROM stat_days WHERE k='total' ORDER BY day DESC LIMIT 1");
  let total = last ? JSON.parse(last.v) : 0;
  const prev = keys.at(-2);
  if (!last || last.day < prev) {
    total += (await c.first('SELECT COUNT(*) AS n FROM listens WHERE created >= ? AND created < ?', last ? dayStart(nextDay(last.day)) : 0, t0)).n;
    st.push(keptPut(c, prev, 'total', total));
  }
  if (st.length) await c.batch(st);
  const live = playSum(await c.all(PLAYS_OF, t0, now() + 86400));
  return { days: keys.map(d => d === today ? live : have.get(d)), total: total + live.n };
}
/* sales: every paid live order that is not your own test, kept until an order changes and made again each day */
async function keptSales(c, keys, since) {
  const ver = (await c.first("SELECT v FROM ver WHERE k='orders'"))?.v ?? 0, today = keys.at(-1);
  const kept = await c.first("SELECT v FROM stat_days WHERE day='orders' AND k='sales'"), k = kept && JSON.parse(kept.v);
  if (k && k.ver === ver && k.day === today) return k;
  const orders = await c.all("SELECT kind, tier, cents, COALESCE(paid, created) AS at, title, country, lines, user_id, own FROM orders WHERE status='paid' AND env='live'");
  const real = orders.filter(o => !+o.own), music = ['release', 'track', 'cart'], me = (await c.settings()).artist, clean = t => String(t || '?').replace(me + ' – ', '');
  const sum = (list, kinds) => list.filter(o => !kinds || kinds.includes(o.kind)).reduce((a, o) => a + (o.cents || 0), 0);
  const tally = (list, key) => { const m = {}; for (const x of list) { const q = key(x); m[q] = (m[q] || 0) + 1; } return m; };
  const recent = real.filter(o => o.at >= since), sold = real.filter(o => music.includes(o.kind)), perDay = {};
  for (const o of recent) { const d = berlinDay(o.at); perDay[d] = (perDay[d] || 0) + (o.cents || 0) / 100; }
  const out = { ver, day: today, n: real.length, all: sum(real), recent: { n: recent.length, cents: sum(recent) }, music: { n: sold.length, cents: sum(sold, music) },
    pass: sum(real, ['pass']), tip: sum(real, ['tip']), perDay, best: tally(sold.flatMap(o => cartOf(o) || [o]), o => clean(o.title)), country: tally(real, o => o.country || '?'),
    ownPass: [...new Set(orders.filter(o => +o.own && o.kind === 'pass' && o.user_id).map(o => o.user_id))] };
  await keptPut(c, 'orders', 'sales', out).run();
  return out;
}
/* the mailing list by status: counted at the first look of a day, then the sign-ups since (subscribers_created); a status
   that changes or a row taken away clears the kept count (triggers subs_moved_*), so the next look counts again */
async function keptSubs(c) {
  const today = berlinDay(now()), kept = await c.first("SELECT v FROM stat_days WHERE day=? AND k='subs'", today);
  let k = kept && JSON.parse(kept.v);
  if (!k) {
    k = { at: now(), by: Object.fromEntries((await c.all('SELECT status, COUNT(*) AS n FROM subscribers GROUP BY status')).map(r => [r.status, r.n])) };
    await c.batch([c.st("DELETE FROM stat_days WHERE k='subs'"), keptPut(c, today, 'subs', k)]);
  }
  const by = { ...k.by };
  for (const r of await c.all('SELECT status FROM subscribers WHERE created >= ?', k.at)) by[r.status] = (by[r.status] || 0) + 1;   // grouped here: in SQL the status index would win and read them all
  return { by, total: Object.values(by).reduce((a, n) => a + n, 0) };
}
/* QR scans: the totals up to yesterday kept, today and the last 30 days read (the scans table is already one row a day) */
async function keptScans(c, since) {
  const today = new Date().toISOString().slice(0, 10);
  const last = await c.first("SELECT day, v FROM stat_days WHERE k='scans' ORDER BY day DESC LIMIT 1");
  let k = last ? JSON.parse(last.v) : { total: 0, tags: {} };
  const yest = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
  if (!last || last.day < yest) {
    for (const r of await c.all('SELECT tag, SUM(n) AS n, MAX(day) AS last FROM scans WHERE day > ? AND day < ? GROUP BY tag', last ? last.day : '', today)) {
      const t = k.tags[r.tag] ||= { n: 0, last: '' };
      t.n += r.n; if (r.last > t.last) t.last = r.last; k.total += r.n;
    }
    await keptPut(c, yest, 'scans', k).run();
  }
  const recent = await c.all('SELECT day, tag, n FROM scans WHERE day >= ?', since < today ? since : today);
  const tags = JSON.parse(JSON.stringify(k.tags));
  let total = k.total;
  for (const r of recent) if (r.day === today) { const t = tags[r.tag] ||= { n: 0, last: '' }; t.n += r.n; t.last = today; total += r.n; }
  const days = {};
  for (const r of recent) days[r.day] = (days[r.day] || 0) + r.n;
  return { total, days, tags: Object.entries(tags).map(([tag, t]) => ({ tag, n: t.n, last: t.last })).sort((a, b) => b.n - a.n) };
}

async function admScans(c) {
  const since = new Date(Date.now() - 29 * 864e5).toISOString().slice(0, 10), k = await keptScans(c, since);
  return json({ total: k.total, since, days: Object.entries(k.days).filter(([d]) => d >= since).sort().map(([day, n]) => ({ day, n })), tags: k.tags });
}

/* Site numbers for dashboards: totals only, no emails, names or link holders. Sales count paid live orders that
   aren't marked as your own test purchase; plays are the player's listen reports (your own listening isn't recorded);
   scans are QR sticker scans (/q). Days run on Berlin time. Finished days are kept (see above): after the first look of
   a day, a look reads today's plays and a few hundred rows more, however long the site has been running. */
async function siteStats(c) {
  const DAYS = 30, t = now(), since = t - DAYS * 86400;
  const keys = Array.from({ length: DAYS }, (_, i) => berlinDay(t - (DAYS - 1 - i) * 86400));
  const [plays, sales, subs, scan] = [await keptPlays(c, keys), await keptSales(c, keys, since), await keptSubs(c), await keptScans(c, keys[0])];
  const [fanRows, team, rels] = await c.batch([c.st('SELECT id FROM users WHERE fan_until > ?', t),
    c.st('SELECT COUNT(*) AS n FROM users WHERE role IN (SELECT name FROM roles) AND role != ?', FAN_ROLE),
    c.st("SELECT COUNT(*) AS n FROM playlists WHERE kind='release' AND visibility='public'")]);
  const eur = cents => { const v = cents / 100; return (Number.isInteger(v) ? String(v) : v.toFixed(2)) + ' €'; };
  const many = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const top = m => Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([label, n]) => ({ label, n }));
  const add = (days, f) => { const m = {}; for (const d of days) for (const [q, n] of Object.entries(f(d) || {})) m[q] = (m[q] || 0) + n; return m; };
  const P = plays.days.reduce((a, d) => ({ n: a.n + d.n, done: a.done + d.done, shared: a.shared + d.shared, secs: a.secs + d.secs }), { n: 0, done: 0, shared: 0, secs: 0 });
  const rel = add(plays.days, d => d.rel), trk = add(plays.days, d => d.trk);
  const topRel = top(rel), topTrk = top(trk);
  const names = await c.batch([c.st('SELECT id, title FROM playlists WHERE id IN (SELECT value FROM json_each(?))', JSON.stringify(topRel.map(x => x.label))),
    c.st('SELECT id, title FROM tracks WHERE id IN (SELECT value FROM json_each(?))', JSON.stringify(topTrk.map(x => x.label)))]);
  const nm = (list, i, other) => { const m = new Map(names[i].map(r => [r.id, r.title])); return list.map(x => ({ label: m.get(x.label) || other, n: x.n })); };
  const own = new Set(sales.ownPass), fans = fanRows[0] ? fanRows.filter(u => !own.has(u.id)).length : 0;
  const scans30 = Object.entries(scan.days).filter(([d]) => d >= keys[0]).reduce((a, [, n]) => a + n, 0);
  return {
    updatedAt: new Date().toISOString(),
    source: new URL(canonBase(c)).host + ' · live sales without your test purchases · your own listening is not recorded',
    kpis: [
      { k: 'Revenue', v: eur(sales.all), sub: many(sales.n, 'live order') + ', all time' },
      { k: `Revenue · ${DAYS} d`, v: eur(sales.recent.cents), sub: many(sales.recent.n, 'order') },
      { k: 'Music sales', v: eur(sales.music.cents), sub: many(sales.music.n, 'order') },
      { k: 'Passes · tips', v: `${eur(sales.pass)} · ${eur(sales.tip)}`, sub: `${fans} active superfan${fans === 1 ? '' : 's'}` },
      { k: `Plays · ${DAYS} d`, v: String(P.n), sub: `${P.done} finished · ${P.shared} via private links` },
      { k: `Heard · ${DAYS} d`, v: (P.secs / 3600).toFixed(1) + ' h', sub: many(plays.total, 'play') + ' all time' },
      { k: 'QR scans', v: String(scan.total), sub: `${scans30} in ${DAYS} d · stickers → /q` },
      { k: 'Mailing list', v: String(subs.by.confirmed || 0), sub: `confirmed · ${subs.by.pending || 0} pending · ${team[0].n} team, ${rels[0].n} public releases` },
    ],
    charts: [
      { title: `Plays per day · ${DAYS} d`, unit: 'plays', days: keys.map((d, i) => ({ d, n: plays.days[i].n })) },
      { title: `Sales per day · ${DAYS} d`, unit: '€', days: keys.map(d => ({ d, n: Math.round((sales.perDay[d] || 0) * 100) / 100 })) },
      { title: `QR scans per day · ${DAYS} d`, unit: 'scans', days: keys.map(d => ({ d, n: scan.days[d] || 0 })) },
    ],
    tops: [
      { title: `Most played releases · ${DAYS} d`, rows: nm(topRel, 0, 'Other') },
      { title: `Most played tracks · ${DAYS} d`, rows: nm(topTrk, 1, '?') },
      { title: 'Best sellers · all time', rows: top(sales.best) },
      { title: 'Buyers by country', rows: top(sales.country) },
      { title: 'QR scans by sticker batch', rows: scan.tags.slice(0, 6).map(x => ({ label: x.tag === 'sticker' ? 'sticker (first batch)' : x.tag, n: x.n })) },
    ],
  };
}

/* A small MCP server (Streamable HTTP, stateless, JSON answers) so a connected dashboard can read siteStats:
   add https://<your site>/mcp/<key> as a custom connector. GET /api/admin/statslink (admin) gives the address.
   The key is derived from SECRET, so changing SECRET changes the address. */
const statsKey = env => sign(env, 'mcp-stats');
async function mcpStats(c, key) {
  if (!await same(key, await statsKey(c.env))) throw new Err(404, 'not found');
  if (c.req.method !== 'POST') return new Response('Use POST (MCP Streamable HTTP).', { status: 405, headers: { allow: 'POST' } });
  let body; try { body = await c.req.json(); } catch { return json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }, 400); }
  const tools = [{ name: 'site_stats', title: `${c.artist} site stats`,
    description: `Totals for ${new URL(canonBase(c)).host}: sales and revenue (live, without test purchases), plays and hours heard, QR sticker scans, mailing list, superfans and catalogue, with 30-day charts and top lists. No personal data.`,
    inputSchema: { type: 'object', properties: {} }, annotations: { readOnlyHint: true, openWorldHint: false } }];
  const answer = async m => {
    if (m.method === 'initialize') return { protocolVersion: m.params?.protocolVersion || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'mycel-site', version: '1.0.0' } };
    if (m.method === 'ping') return {};
    if (m.method === 'tools/list') return { tools };
    if (m.method === 'tools/call') {
      if (m.params?.name !== 'site_stats') throw Object.assign(new Error('Unknown tool'), { rpc: -32602 });
      const s = await siteStats(c);
      return { content: [{ type: 'text', text: JSON.stringify(s) }], structuredContent: s };
    }
    throw Object.assign(new Error('Method not found'), { rpc: -32601 });
  };
  const one = async m => {
    if (!m || m.id === undefined || m.id === null) return null;   // notifications get no answer
    try { return { jsonrpc: '2.0', id: m.id, result: await answer(m) }; }
    catch (e) { if (!e.rpc) console.error(e); return { jsonrpc: '2.0', id: m.id, error: { code: e.rpc || -32603, message: e.rpc ? e.message : 'Internal error' } }; }
  };
  const out = Array.isArray(body) ? (await Promise.all(body.map(one))).filter(Boolean) : await one(body);
  if (!out || (Array.isArray(out) && !out.length)) return new Response(null, { status: 202 });
  return json(out);
}

/* robots.txt and sitemap.xml: only the canonical address is open to crawlers */
async function robots(c) {
  const base = canonBase(c);
  const body = !isCanon(c) ? 'User-agent: *\nDisallow: /\n'
    : `User-agent: *\nDisallow: /admin\nDisallow: /api/\nDisallow: /dl/\nDisallow: /media/s/\n\nSitemap: ${base}/sitemap.xml\n`;
  return new Response(body, { headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=3600' } });
}
/* "I am a Mycel site": the one answer any other page may read (it allows every origin). Mycel's setup guide asks it from
   the artist's own browser, to see that the new address answers, and the Mycel network reads it after this site has said
   hello (sayHello() below). It says only what every visitor can already read: that this is a Mycel site, its name, and
   the version of Mycel it runs (which /api/site gives too). No cookies are read, nothing is counted. */
async function mycelHello(c) {
  const s = await c.settings();
  return json({ mycel: 1, name: s.artist || DEFAULTS.artist, version: VERSION.version }, 200, { 'access-control-allow-origin': '*', 'cache-control': 'public, max-age=60' });
}
/* "I'm here": the site tells the Mycel network that it exists, so the network knows who is part of it. It sends one
   thing, its own address. Mycel then reads the name and the version from /.well-known/mycel above, as anyone can, so
   nobody can announce a site that is not theirs. Nothing about music, releases or listeners is sent, and Mycel shows
   nothing of a site before it has looked at it once.
   When: at most once a day, set off by an ordinary request and sent after that request is answered (a site has no
   timer of its own). Sooner when the address has changed. A site nobody visits says nothing that day.
   From where: only the address the site counts as its own. That is its main address when it has one, else its
   …workers.dev address. Never a computer, a test name, or the preview of a single version.
   There is no setting for it in the admin; Admin → Set-up → Domain says what was sent and when. MYCEL_HUB in the
   config names another network (the tests use it). */
const MYCEL_HUB = 'https://mycelhub.com', HELLO_EVERY = 86400, HELLO_RETRY = 3600;
let helloWait = 0;   // this copy of the Worker says nothing before this time: one hello at a time, and an hour's pause after one that failed
function helloAddress(c) {
  const host = c.url.hostname, main = c.env.SITE_URL || c._settings?.site_url;
  if (main) return host === new URL(main).hostname ? main.replace(/\/$/, '') : '';
  return /^(?![0-9a-f]{8}-)[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev$/.test(host) ? 'https://' + host : '';
}
function sayHello(c) {
  const s = c._settings || {}, address = helloAddress(c), t = now();
  if (!address || t < helloWait) return;
  if (s.hello_to === address && t - (+s.hello_at || 0) < HELLO_EVERY) return;
  helloWait = t + HELLO_RETRY;
  c.ex.waitUntil((async () => {
    const r = await fetch((c.env.MYCEL_HUB || MYCEL_HUB).replace(/\/$/, '') + '/api/hello', { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ address }), signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error('the Mycel network answered ' + r.status);
    await c.batch(['hello_at', 'hello_to'].map((k, i) => c.st('INSERT INTO settings(k, v) VALUES(?, ?) ON CONFLICT(k) DO UPDATE SET v=excluded.v', k, i ? address : String(Math.floor(t)))));
    helloWait = 0;
  })().catch(e => console.error('hello', e && e.message || e)));
}
async function sitemap(c) {
  const base = canonBase(c);
  const rows = await c.all("SELECT slug, updated, created FROM playlists WHERE visibility IN ('public', 'teaser') ORDER BY date DESC");
  const day = t => t ? new Date(t * 1000).toISOString().slice(0, 10) : '';
  const newest = Math.max(0, ...rows.map(r => r.updated || r.created || 0));
  const u = (loc, mod) => `<url><loc>${esc(loc)}</loc>${mod ? `<lastmod>${mod}</lastmod>` : ''}</url>`;
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    [u(base + '/', day(newest)), ...rows.map(r => u(`${base}/p/${encodeURIComponent(r.slug)}`, day(r.updated || r.created)))].join('\n') + '\n</urlset>\n';
  return new Response(xml, { headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=3600' } });
}

/* ---------------------------------------------------------------- the artist's brand files
   Icons, the link-preview image and QR sticker files come from R2 (brand/<name>), put there by
   `tools/mycel.py brand`; until then the neutral ones in public/ are served. The app manifest is made from settings. */
const BRAND_FILES = /^\/(back\.jpg|favicon\.(svg|ico)|apple-touch-icon\.png|icon-(192|512|maskable-512)\.png|og\.png|manifest\.webmanifest|qr\/[\w.-]+\.(svg|pdf|png))$/;
async function brandFile(c, path) {
  const name = path.slice(1);
  if (name === 'manifest.webmanifest') {
    const s = await c.settings(), short = s.artist.length > 12 ? s.artist.split(/\s+/)[0].slice(0, 12) : s.artist, dark = themeColors(lookOf(s))[1];
    return new Response(JSON.stringify({ name: s.artist, short_name: short, description: s.tagline || undefined, start_url: '/', scope: '/', display: 'standalone',
      background_color: dark, theme_color: dark, icons: [{ src: '/icon-192.png', sizes: '192x192', type: 'image/png' }, { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
        { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }] }, null, 1),
      { headers: { 'content-type': 'application/manifest+json', 'cache-control': 'public, max-age=3600' } });
  }
  /* sent like the covers, with their size and in parts if asked: apps that show link previews may look at the size first */
  const v = name === 'back.jpg' && /^\d{1,16}$/.test(c.q.get('v') || '') ? c.q.get('v') : '';   // a background picture of its own version (admLookBack)
  if (c.env.BUCKET && v) try { return await serveObject(c, `brand/back-${v}.jpg`, { cache: 'public, max-age=31536000, immutable' }); } catch (e) { if (e.code !== 404) throw e; }
  if (c.env.BUCKET) try { return await serveObject(c, 'brand/' + name, { cache: 'public, max-age=3600' }); } catch (e) { if (e.code !== 404) throw e; }
  if (c.env.ASSETS) return c.env.ASSETS.fetch(c.req);
  throw new Err(404, 'not found');
}
/* a session still under the site's old cookie name (LEGACY_COOKIE) moves to the new one on its next request */
function renameCookie(c, res) {
  const old = c.env.LEGACY_COOKIE, tok = old && !c.cookie(COOKIE) && c.cookie(old);
  if (!tok || !(res instanceof Response) || res.headers.has('set-cookie')) return res;
  const r = new Response(res.body, res);
  r.headers.append('set-cookie', sessCookie(c, tok));
  r.headers.append('set-cookie', `${old}=; Path=/; Max-Age=0`);
  return r;
}

/* ---------------------------------------------------------------- routing */
const R = (method, pattern, fn, admin = false) => [method, new RegExp('^' + pattern + '$'), fn, admin];
const ROUTES = [
  R('GET', '/robots\\.txt', robots),
  R('GET', '/\\.well-known/mycel', mycelHello),
  R('GET', '/sitemap\\.xml', sitemap),
  R('GET', '/[qQ](?:/([\\w-]{1,30}))?/?', qrScan),
  R('GET', '/api/admin/scans', async c => { const r = await admScans(c), d = await r.json();
    const ls = c.env.BUCKET ? await c.env.BUCKET.list({ prefix: 'brand/qr/' }) : { objects: [] };
    return json({ ...d, files: ls.objects.map(o => o.key.slice('brand/qr/'.length)).filter(Boolean) }); }, true),
  R('GET', '/api/admin/stats', async c => json(await siteStats(c)), true),
  R('GET', '/api/admin/statslink', async c => json({ url: `${c.url.origin}/mcp/${await statsKey(c.env)}` }), true),
  R('GET', '/api/admin/plays/([^/]+)', (c, s) => admPlays(c, decodeURIComponent(s)), true),
  R('GET', '/api/site', apiSite),
  R('GET', '/api/p/([^/]+)', (c, s) => apiPlaylist(c, decodeURIComponent(s))),
  R('POST', '/api/feedback', apiFeedback),
  R('POST', '/api/listen', apiListen),
  R('POST', '/api/vote', apiVote),
  R('GET', '/api/thread/([^/]+)', (c, s) => apiThread(c, decodeURIComponent(s))),
  R('POST', '/api/msg/(\\d+)', (c, id) => apiMsg(c, id, false)),
  R('DELETE', '/api/msg/(\\d+)', (c, id) => apiMsg(c, id, true)),
  R('POST', '/api/request', apiRequest),
  R('POST', '/api/claim', apiClaim),
  R('POST', '/api/subscribe', apiSubscribe),
  R('POST', '/api/apply', apiApply),
  R('GET', '/api/(confirm|unsubscribe)', apiConfirm),
  /* the newest 500 (subscribers_created) and the counts of all; Export CSV has everybody */
  R('GET', '/api/admin/subscribers', async c => json({ ...await keptSubs(c), rows: await c.all('SELECT email, status, source, created, confirmed, token FROM subscribers ORDER BY created DESC LIMIT 500') }), true),
  R('DELETE', '/api/admin/subscriber', async c => { await c.run('DELETE FROM subscribers WHERE email=?', c.q.get('email') || ''); return json({ ok: true }); }, true),
  R('GET', '/api/admin/subscribers\\.csv', async c => {
    const rows = await c.all("SELECT email, confirmed, token FROM subscribers WHERE status='confirmed' ORDER BY confirmed");
    const csv = ['email,confirmed,unsubscribe_link', ...rows.map(r => [r.email, new Date(r.confirmed * 1000).toISOString().slice(0, 10), `${c.url.origin}/api/unsubscribe?t=${r.token}`].map(csvCell).join(','))].join('\r\n');
    return new Response(csv, { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="${fileSlug(c)}-mailing-list.csv"`, 'cache-control': 'no-store' } });
  }, true),
  R('POST', '/api/play/([\\w-]+)', async (c, id) => { if (!often(c, 'play:' + id, 1, 1800) && !often(c, 'play', 60, 3600)) c.ex.waitUntil(c.run('UPDATE tracks SET plays=plays+1 WHERE id=?', id)); return json({ ok: true }); }),
  R('GET', '/media/s/([\\w-]+)', async (c, id) => { if (!await canStream(c, id)) throw new Err(404, 'not found'); return serveObject(c, `audio/${id}.mp3`, { type: 'audio/mpeg' }); }),
  R('GET', '/media/sup/([\\w-]+)\\.jpg', (c, n) => serveObject(c, `supporters/${n}.jpg`, { cache: 'public, max-age=31536000, immutable', type: 'image/jpeg' })),
  R('GET', '/api/search', apiSearch),
  R('GET', '/api/supporters/([^/]+)', (c, s) => apiSupporters(c, decodeURIComponent(s))),
  R('POST', '/api/supporters/([^/]+)', (c, s) => apiSupporterSet(c, decodeURIComponent(s))),
  R('POST', '/api/admin/supporter/([^/]+)', (c, s) => admSupporter(c, decodeURIComponent(s)), true),
  R('GET', '/media/c/([\\w-]+)\\.jpg', (c, n) => serveObject(c, `covers/${n}.jpg`, { cache: 'public, max-age=31536000, immutable', type: 'image/jpeg' })),
  R('GET', '/dl/zip', dlZip),
  R('GET', '/dl/order/([\\w-]+)/zip', dlOrderZip),
  R('GET', '/dl/order/([\\w-]+)/t/([\\w-]+)', dlOrderTrack),
  R('POST', '/api/shop/order', shopOrder),
  R('POST', '/api/shop/cart', shopCart),
  R('POST', '/api/shop/cart/price', shopCartPrice),
  R('POST', '/api/shop/tip', shopTip),
  R('POST', '/api/shop/pass', shopPass),
  R('POST', '/api/fan/email', apiFanEmail),
  R('GET', '/api/fan/email/confirm', apiFanEmailConfirm),
  R('POST', '/api/fan/name', apiFanName),
  R('GET', '/api/fanchat/([^/]+)', (c, s) => apiFanChat(c, decodeURIComponent(s))),
  R('POST', '/api/fanchat', apiFanPost),
  R('POST', '/api/fanchat/(\\d+)', (c, id) => apiFanMsg(c, id, false)),
  R('DELETE', '/api/fanchat/(\\d+)', (c, id) => apiFanMsg(c, id, true)),
  R('GET', '/api/fan/devices', apiFanDevices),
  R('POST', '/api/fan/devices', apiFanDevices),
  R('POST', '/api/admin/fan/([\\w-]+)', admFan, true),
  R('GET', '/shop/return', shopReturn),
  R('POST', '/shop/sumup', shopSumup),
  R('GET', '/api/order/([\\w-]+)', apiOrder),
  R('GET', '/api/admin/shop', admShop, true),
  R('POST', '/api/admin/shop/item', admShopItem, true),
  R('POST', '/api/admin/shop/test', admShopTest, true),
  R('POST', '/api/admin/shop/raise', admShopRaise, true),
  R('GET', '/api/admin/shop/check', admShopCheck, true),
  R('POST', '/api/admin/order/(\\d+)', admOrder, true),
  R('POST', '/api/tool/retag', toolRetag, true),
  R('GET', '/dl/([\\w-]+)', dlTrack),
  R('POST', '/api/login', apiLogin),
  R('POST', '/api/logout', apiLogout),
  R('POST', '/api/signin/request', apiSigninRequest),
  R('GET', '/api/signin/peek', apiSigninPeek),
  R('POST', '/api/signin', apiSignin),
  R('GET', '/api/team/home', apiTeamHome),
  R('GET', '/api/team/sent', apiSentArchive),
  R('POST', '/api/team/sent/(\\d+)', apiSentEdit),
  R('POST', '/api/team/share', admShare),
  R('POST', '/api/team/track-share', trackShare),
  R('POST', '/api/admin/send', admSend, true),
  R('GET', '/api/team/library', teamLibrary),
  R('GET', '/api/team/people', teamPeople),
  R('GET', '/api/radio', apiRadio),
  R('GET', '/api/team/mine', teamMine),
  R('POST', '/api/team/playlist', teamPlaylistNew),
  R('POST', '/api/team/playlist/([\\w-]+)', teamPlaylistEdit),
  R('DELETE', '/api/team/playlist/([\\w-]+)', teamPlaylistDel),
  R('POST', '/api/team/share/([\\w-]+)', admShareEdit),
  R('DELETE', '/api/team/share/([\\w-]+)', admShareDel),
  R('GET', '/api/admin/team', admTeam, true),
  R('GET', '/api/admin/removed', async c => json(await c.all('SELECT * FROM removed ORDER BY removed DESC')), true),
  R('DELETE', '/api/admin/removed/(\\d+)', async (c, id) => { await c.run('DELETE FROM removed WHERE id=?', +id); return json({ ok: true }); }, true),
  R('POST', '/api/admin/role', admRoleSave, true),
  R('POST', '/api/admin/role-releases', admRoleReleases, true),
  R('POST', '/api/admin/access', admAccess, true),
  R('DELETE', '/api/admin/role/([^/]+)', (c, n) => admRoleDel(c, n), true),
  R('POST', '/api/admin/team', admTeamAdd, true),
  R('POST', '/api/admin/team/([\\w-]+)/invite', (c, id) => admTeamInvite(c, id), true),
  R('POST', '/api/admin/team/([\\w-]+)', admTeamEdit, true),
  R('DELETE', '/api/admin/team/([\\w-]+)', admTeamDel, true),
  R('GET', '/api/admin/all', admAll, true),
  // everything the site knows except logins and the bot throttle: the laptop saves it weekly (mycel.py backup)
  R('GET', '/api/admin/backup', async c => {
    const names = ['settings', 'playlists', 'tracks', 'playlist_tracks', 'shares', 'feedback', 'votes', 'listens', 'contacts', 'subscribers', 'shows', 'merch', 'media', 'downloads', 'users', 'user_access', 'removed', 'roles', 'orders', 'supporters'];
    const rows = await c.batch(names.map(n => c.st(`SELECT * FROM ${n}`)));
    return json({ site: c.url.origin, saved: new Date().toISOString(), tables: Object.fromEntries(names.map((n, i) => [n, rows[i]])) });
  }, true),
  R('POST', '/api/admin/playlist', admPlaylistNew, true),
  R('POST', '/api/admin/playlist/([\\w-]+)/duplicate', admPlaylistDup, true),
  R('POST', '/api/admin/playlist/([\\w-]+)', admPlaylist, true),
  R('DELETE', '/api/admin/playlist/([\\w-]+)', admPlaylistDel, true),
  R('POST', '/api/admin/track/([\\w-]+)', admTrack, true),
  R('DELETE', '/api/admin/track/([\\w-]+)', admTrackDel, true),
  R('PUT', '/api/admin/img/([\\w-]+(?:_s)?\\.jpg)', admImg, true),
  R('POST', '/api/admin/cover', admCover, true),
  R('POST', '/api/admin/contacts', admContacts, true),
  R('POST', '/api/admin/contact', admContact, true),
  R('DELETE', '/api/admin/contact', async c => { await c.run('DELETE FROM contacts WHERE email=?', c.q.get('email') || ''); return json({ ok: true }); }, true),
  R('POST', '/api/admin/(show|merch)', admRow, true),
  R('DELETE', '/api/admin/(show|merch|feedback)/(\\d+)', async (c, t, id) => { await c.run(`DELETE FROM ${{ show: 'shows', merch: 'merch', feedback: 'feedback' }[t]} WHERE id=?`, +id); return json({ ok: true }); }, true),
  R('POST', '/api/admin/media', admMedia, true),
  R('DELETE', '/api/admin/media/(\\d+)', async (c, id) => { await c.run('DELETE FROM media WHERE id=?', +id); return json({ ok: true }); }, true),
  R('POST', '/api/admin/settings', admSettings, true),
  // the laptop tool's key: shown to, and made new by, the owner's own browser only (a key can't read or replace itself)
  R('GET', '/api/admin/synckey', fromBrowser(async c => json(c.env.ADMIN_TOKEN ? { cloudflare: true } : { key: await syncKey(c.env) })), true),
  R('POST', '/api/admin/synckey', fromBrowser(async c => {
    if (c.env.ADMIN_TOKEN) throw new Err(400, 'This site’s sync key is kept in Cloudflare (ADMIN_TOKEN). Change it there.');
    const key = newKey();
    await c.run("INSERT INTO site_keys(k, v, created) VALUES('sync', ?, ?) ON CONFLICT(k) DO UPDATE SET v=excluded.v, created=excluded.created", key, now());
    return json({ key });
  }), true),
  R('PUT', '/api/admin/look/back', admLookBack, true),
  R('GET', '/api/admin/presets', presetsNow, true),
  R('POST', '/api/admin/presets', admPresetAdd, true),
  R('POST', '/api/admin/presets/(\\d{1,12})', admPresetName, true),
  R('DELETE', '/api/admin/presets/(\\d{1,12})', admPresetDel, true),
  R('POST', '/api/admin/share', admShare, true),
  R('POST', '/api/admin/share/([\\w-]+)', admShareEdit, true),
  R('DELETE', '/api/admin/share/([\\w-]+)', admShareDel, true),
  R('GET', '/api/admin/(contacts|feedback)\\.csv', admCsv, true),
  R('GET', '/api/tool/known', toolKnown, true),
  R('PUT', '/api/tool/put', toolPut, true),
  R('POST', '/api/tool/mpu/(create|complete|abort)', toolMpu, true),
  R('PUT', '/api/tool/mpu/(part)', toolMpu, true),
  R('POST', '/api/tool/track', toolTrack, true),
  R('GET', '/api/admin/upload/known', fromBrowser(toolKnown), true),
  R('PUT', '/api/admin/upload/put', fromBrowser(upPut), true),
  R('POST', '/api/admin/upload/mpu/(create|complete|abort)', fromBrowser(upMpu), true),
  R('PUT', '/api/admin/upload/mpu/(part)', fromBrowser(upMpu), true),
  R('POST', '/api/admin/upload/track', fromBrowser(upTrack), true),
  R('GET', '/api/admin/sound', fromBrowser(soundState), true),
  R('POST', '/api/admin/sound/model', fromBrowser(soundModelGet), true),
  R('DELETE', '/api/admin/sound/model', fromBrowser(soundModelDrop), true),
  R('PUT', '/api/admin/sound/track/([\\w-]{4,40})', fromBrowser(soundPut), true),
  R('GET', '/media/model/([\\w./-]+)', soundFile, true),
];

/* Public pages and their data, kept while ver has not moved: a visitor without a session reads one row (ver) and gets
   the page this Worker or this data centre already made. In this Worker's memory first, then in Cloudflare's cache
   (which does nothing on a *.workers.dev address, only on the artist's own domain). A copy of each page's last good
   version stays a week, for the day the database refuses (dbDown below). Plays, scans, orders and links are never kept. */
const PUB_Q = ['g', 'look', 'lkey', 'lmach', 'lpaper', 'lspec', 'lwater', 'lglow', 'peaks'];   // read by apiPlaylist (a promo grant), shell (a look tried out, Blueprint's machine and paper, Abyss's creature, water and glow too) and apiRadio
const PUB = new Map(), PUB_MAX = 300, PUB_FRESH = 600, PUB_LAST = 7 * 86400;
/* which code made a kept copy: the version, the code mark (a hash of what the build ships, kept in the repository and
   renewed with every change, tools/codemark.mjs) and, when the site was built with `npm run deploy`, the build's time.
   The mark makes the name change with the code on every site, also one that Cloudflare builds with a plain `wrangler
   deploy`, which has no stamp. It is part of every kept copy's name, so after an update no visitor gets an answer the
   older code made (the new scripts would meet it), and the week-long copy for a refusing database is always this
   code's own. Copies under another code's name are never read again and go when their time is up (ten minutes, a
   week); the first visits after an update make each page once, as after a change in the admin. */
const PUB_CODE = encodeURIComponent(VERSION.version + '.' + CODE_MARK.mark + (STAMP && STAMP.built ? '@' + STAMP.built : ''));
/* not kept: /back.jpg?v=<v> is a file of its own for each version (brandFile), sent to be kept a year by the browser */
const pubPaths = /^\/(?:api\/(?:site|radio|p\/[^/]+)|(?!api\/|media\/|dl\/|static\/|mcp\/|back\.jpg$|[qQ](?:\/|$)|shop\/|admin(?:\/|$)).*)$/;
function pubKey(c, method) {
  if (method !== 'GET' || c.sess() || c.req.headers.get('authorization') || !pubPaths.test(c.url.pathname)) return null;
  const q = c.url.searchParams;
  if (q.has('k') || q.has('o')) return null;
  /* only what a public page reads makes it another page; anything else (?fbclid=…, or made up to miss the kept page
     and read the database every time) is left out, also for the page itself, so the kept page is its answer */
  const u = new URL(c.url), keep = PUB_Q.filter(k => q.has(k)).map(k => [k, q.get(k)]);
  u.search = keep.length ? '?' + new URLSearchParams(keep) : '';
  c.url = u; c.q = u.searchParams;
  return u.href;
}
const pubReq = (key, tag) => new Request(key + (key.includes('?') ? '&' : '?') + '__kept=' + tag);
const pubOut = e => new Response(e.body, { status: e.status, headers: e.headers });
async function pubGet(c, key) {
  const m = PUB.get(key);
  if (m && m.ver === c._ver && now() - m.at < PUB_FRESH) return pubOut(m);
  try {
    const r = await caches.default.match(pubReq(key, 'v' + c._ver + '-' + PUB_CODE));
    if (r) { const e = { ver: c._ver, at: now(), status: r.status, headers: [...r.headers].filter(([k]) => k !== 'cache-control' && k !== 'age'), body: await r.arrayBuffer() }; PUB.set(key, e); return pubOut(e); }
  } catch {}
  return null;
}
async function pubPut(c, key, res) {
  if (res.status !== 200 || res.headers.has('set-cookie')) return res;
  const e = { ver: c._ver, at: now(), status: 200, headers: [...res.headers], body: await res.arrayBuffer() };
  PUB.delete(key); PUB.set(key, e);
  if (PUB.size > PUB_MAX) PUB.delete(PUB.keys().next().value);
  const put = (tag, age) => caches.default.put(pubReq(key, tag), new Response(e.body, { status: 200, headers: [...e.headers.filter(([k]) => k !== 'cache-control'), ['cache-control', 'public, max-age=' + age]] }));
  c.ex.waitUntil(Promise.all([put('v' + c._ver + '-' + PUB_CODE, PUB_FRESH), put('last-' + PUB_CODE, PUB_LAST)]).catch(() => {}));
  return pubOut(e);
}
async function pubLast(key) {
  const m = PUB.get(key);
  if (m) return pubOut(m);
  try { return await caches.default.match(pubReq(key, 'last-' + PUB_CODE)) || null; } catch { return null; }
}
/* the database refused (most likely the free plan's reads for the day): what still works is said in dbDown() */
const dbErr = e => !(e instanceof Err) && /D1|SQLITE|database|rows|limit/i.test(String(e && e.message || e));

export default {
  async fetch(req, env, ex) {
    const c = new Ctx(req, env, ex);
    const method = req.method === 'HEAD' ? 'GET' : req.method, path = c.url.pathname;
    let key = null;
    try {
      await init(env);
      try { c._ver = (await c.first("SELECT v FROM ver WHERE k='site'"))?.v ?? null; } catch (e) { if (dbErr(e)) throw e; c._ver = null; }
      key = c._ver != null ? pubKey(c, method) : null;
      if (key) { const hit = await pubGet(c, key); if (hit) return hit; }
      const res = await route(c, method, path);
      if (method !== 'GET' && res.status < 400 && /^\/api\/(admin|tool|team)\//.test(path)) await bump(c);
      return key ? await pubPut(c, key, res) : res;
    } catch (e) {
      if (e instanceof Err) return json({ error: e.message }, e.code);
      console.error(e && e.stack || e);
      if (dbErr(e)) return await dbDown(c, method, path, key || pubKey(c, method));
      return json({ error: 'server error' }, 500);
    }
  },
};

async function route(c, method, path) {
  const req = c.req, env = c.env;
  const tool = path.startsWith('/api/tool/');
  const mcp = /^\/mcp\/([0-9a-f]{40})$/.exec(path);   // the stats connector: its own key, no browser involved
  if (mcp) return await mcpStats(c, mcp[1]);
  // SumUp's own call cannot send the header; shopSumup() changes nothing on its word alone
  // simple CSRF guard: the site's own scripts always send this header; the sync tool uses its bearer token instead
  if (method !== 'GET' && req.headers.get('x-site') !== '1' && !tool && path !== '/shop/sumup') throw new Err(403, 'forbidden');
  const s = await c.settings();
  if (!s.site_url && !env.SITE_URL && method === 'GET' && ownAddress(c.url.hostname)) {   // the first visit through the site's own domain
    s.site_url = 'https://' + c.url.host;
    await c.run("INSERT INTO settings(k, v) VALUES('site_url', ?) ON CONFLICT(k) DO UPDATE SET v=excluded.v WHERE settings.v=''", s.site_url);
  }
  sayHello(c);
  makeIndexes(c);
  for (const [m, d] of Object.entries(MODULES)) if (s['mod_' + m] === 'off' && d.paths.test(path)) throw new Err(404, `${d.label} is switched off on this site.`);
  if (BRAND_FILES.test(path)) return await brandFile(c, path);
  for (const [m, rx, fn, admin] of ROUTES) {
    const mo = m === method && rx.exec(path);
    if (!mo) continue;
    if (admin && !await c.admin()) throw new Err(401, 'Please log in.');
    if (tool && !(req.headers.get('authorization') || '').startsWith('Bearer ')) throw new Err(401, 'Token required.');
    return renameCookie(c, await fn(c, ...mo.slice(1)));
  }
  if (method === 'GET' && !/^\/(api|media|dl|static)\//.test(path)) return renameCookie(c, await shell(c));
  throw new Err(404, 'not found');
}

/* The database said no. Public pages and their data come from the last copy kept (pubPut); everything else gets one
   plain sentence: as JSON for the site's own scripts, as a small page for a browser. */
const DB_DOWN = 'The site has used up its database allowance for today, on Cloudflare’s free plan. Music and public pages carry on from a kept copy where there is one; signing in, buying and counting plays wait until the allowance starts again at 00:00 UTC.';
async function dbDown(c, method, path, key) {
  const kept = key && await pubLast(key);
  if (kept) return kept;
  /* music: a track on a release whose kept data lists it (or on the kept radio, which is all the public tracks) plays on */
  const s = method === 'GET' && /^\/media\/s\/([\w-]+)$/.exec(path);
  if (s) {
    const listed = async k => { const r = await pubLast(c.url.origin + k); if (!r) return false; try { const d = await r.json(); return !d.locked && !d.teaser && JSON.stringify(d).includes(`"id":"${s[1]}"`); } catch { return false; } };
    const slug = c.url.searchParams.get('p');
    if ((slug && await listed('/api/p/' + encodeURIComponent(slug))) || await listed('/api/radio')) return serveObject(c, `audio/${s[1]}.mp3`, { type: 'audio/mpeg' });
  }
  if (path.startsWith('/api/') || path.startsWith('/media/') || path.startsWith('/dl/') || method !== 'GET') return json({ error: DB_DOWN, db_down: 1 }, 503);
  return new Response(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Back soon</title>
<body style="font:16px/1.5 system-ui,sans-serif;max-width:34em;margin:4em auto;padding:0 1em"><h1 style="font-size:1.3em">Back soon</h1><p>${DB_DOWN}</p></body>`,
    { status: 503, headers: { 'content-type': 'text/html; charset=utf-8', 'retry-after': String(86400 - Math.floor(Date.now() / 1000) % 86400) } });
}
