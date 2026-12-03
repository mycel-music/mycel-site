# Mycel

An artist's own music site: listening room, private promo links, team, download shop and superfan pass, running on
the artist's own Cloudflare account, mostly inside the free plan. Every artist runs the same code; nothing in it is
about one artist. The name, texts, music, brand and switches live in the site's settings, its storage and one config
file.

Licence: [AGPL-3.0](LICENSE). Running your own copy is unaffected; if you run it as a service for others, share your
changes.

The upload in the browser uses LAME, FLAC and other people's software, each with its own licence. Credits and all licence
texts are in the [third-party notices](public/third-party.html), which every site shows at `/third-party`.

Rules for changing the code are in [CONTRIBUTING.md](CONTRIBUTING.md).

## How it fits together

| Part | Where | What it does |
|---|---|---|
| Site + API | **Cloudflare Worker** (`worker/index.js`) | pages, player, access gate, private links, team, shop, superfan pass, stats, admin |
| Data | **Cloudflare D1** (SQLite) | releases, tracks, links, team, roles, orders, listens, chat, settings |
| Audio, covers, brand | **Cloudflare R2** | one FLAC + one MP3 320 per track (and the uploaded WAV or AIFF with *Keep my originals*), covers, the artist's icons (`brand/`) |
| Page files | `public/static/`, `templates/` | the single-page app; `public/` also holds the neutral icons used until the artist uploads theirs |
| Adding music | **the artist's laptop** (`tools/mycel.py`) | reads synced folders, converts with ffmpeg, uploads |
| Config | `wrangler.jsonc` | this site's Worker name, database, bucket, domain and a few vars |

**WAV and AIFF downloads are made in the visitor's browser from the FLAC**, unless the artist chose *Keep my originals*
(Admin → Storage): then their own WAV or AIFF goes out as it was uploaded, with fresh tags. The site never converts audio
itself, so it stays inside the free plan's 10 ms of CPU per request. R2 charges nothing for streams or downloads; 10 GB (about 150
tracks of 7 minutes) is free.

## What belongs to the artist, and where it lives

The code is never edited for an artist. That keeps every site on the same code, so updates never collide.

| What | Where | Set by |
|---|---|---|
| Name, tagline, aliases, genres, bio, links, legal details, footer credit | D1 settings | Admin → Your page (Profile, Legal page) |
| Module switches: superfan pass, team, promo pool, chat and notes, QR stickers | D1 settings | Admin → Set-up → Features |
| Shop (off / only you / everyone), prices, PayPal sandbox or live | D1 settings | Admin → Shop |
| Icons, link-preview image, QR sticker files | R2 `brand/` | `tools/icons.py` + `tools/mycel.py brand` |
| Worker name, D1 + R2 names, domain, `ARTIST`, `TAGLINE`, `SITE_URL` | `wrangler.jsonc` | once, at setup |
| Passwords and keys | Worker secrets | Cloudflare dashboard |

**Aliases** (comma-separated) are other names the artist releases under. Tracks under the name or an alias count as
the artist's own: they are preset "for sale" (remixes by others are not), stand out in written tracklists, and can be
picked for mixes.

**Modules** that are off disappear from the site and their API answers "switched off"; nothing is deleted. With the
superfan pass off, superfan releases are hidden from the public.

## Set up a new site

The pilot does this by hand with each artist; the steps become a deploy button and a setup command later.

1. **Cloudflare account** (the artist's own). R2 asks for a payment method once, even on the free plan.
2. **Fill in the config:** in `wrangler.jsonc`, set `name`, the D1 and R2 names, and
   `ARTIST` / `TAGLINE` (only the first-run defaults; later they are changed in Admin → Your page → Profile).
3. **Create storage:** `npx wrangler d1 create <name>` (paste the ID into `wrangler.jsonc`) and
   `npx wrangler r2 bucket create <name>`.
4. **Secrets:** `npx wrangler secret put` for each:

   | Name | Value |
   |---|---|
   | `ADMIN_PASSWORD` | the password for /admin |
   | `ADMIN_TOKEN` | a long random string, used by the upload tool |
   | `SECRET` | another long random string (signs download links and the stats address) |

   Make a random string with `python3 -c "import secrets; print(secrets.token_urlsafe(32))"`.
5. **Deploy:** `npx wrangler deploy`. The first request creates the tables (see *Database changes*). The site runs at
   `<name>.<account>.workers.dev` until it has a domain.
6. **Domain:** add `routes` with `custom_domain: true` and `SITE_URL` in `wrangler.jsonc`, then deploy again. Keep
   `workers_dev: true` so the workers.dev address and links sent from it keep working. If the domain already serves
   something else (a portfolio), check those DNS records stay as they are.
7. **Brand:** `python3 tools/icons.py logo.svg --out brand/`, then `python3 tools/mycel.py brand brand/`.
   QR sticker files go up with `--qr <folder>`.
8. **Settings:** log in at `/admin`: Your page (name, bio, links, legal details, the look), Set-up → Features, then Money → Shop for PayPal.
9. **Music:** on the artist's laptop, `python3 tools/mycel.py setup`, then `sync`.

Optional: email through Resend (`RESEND_API_KEY`, `MAIL_FROM`, `NOTIFY_TO`), phone pushes
(`NTFY_TOPIC`), bot protection with Turnstile (site key in Set-up → Bot protection, secret `TURNSTILE_SECRET`), PayPal
(`PAYPAL_CLIENT_ID` / `PAYPAL_SECRET`, and the `PAYPAL_SANDBOX_…` pair for test money).

## Adding music

```
python3 tools/mycel.py setup             # once: site address, ADMIN_TOKEN, which folders to watch
python3 tools/mycel.py sync --dry-run    # see what would be uploaded
python3 tools/mycel.py sync              # do it
python3 tools/mycel.py watch             # keep going, every 10 minutes
python3 tools/mycel.py backup            # everything except the audio, as JSON (set "backup_dir" in the config)
```

Each folder becomes a private playlist; move tracks into releases from the admin. Export again with the same file name
and the next sync replaces the audio and keeps everything edited on the site. Files without an artist tag get the
site's artist name. The config lives in `~/.config/mycel/config.json`. Needs only `python3` and `ffmpeg`.

## Brand

`tools/icons.py` makes the tab icon, home-screen icons and the 1200 × 630 link preview from any SVG logo, light on
the site's dark ink (`--keep` keeps the logo's own colours; `--small` takes a simpler mark for 16–48 px). Without a
logo it draws the neutral Mycel mark, which is what `public/` ships with. Uploaded files win over the neutral ones;
the app manifest (home-screen name) is made from the artist's name.

## Database changes

`MIGRATIONS` in `worker/index.js` is a numbered list. Each site remembers the last one it ran (setting `schema`) and
runs the newer ones, in order and once, on the first request after a deploy. To change the schema, **add a function at
the end; never edit or reorder one that has shipped.** Every site runs the same list from wherever it is.

## Working on the code

```
npm install
npx wrangler dev -c wrangler.example.jsonc --persist-to .wrangler/test   # a fresh "Test Artist" site on http://localhost:8787
```

Secrets for local runs go in `.dev.vars` (not committed): `ADMIN_PASSWORD`, `ADMIN_TOKEN`, `SECRET`. Point the upload
tool at `http://localhost:8787` to test uploads. Before changing anything about access, run
`python3 tools/access_test.py` against the local server.

## Limits worth knowing

- **10 ms of CPU per request on the free plan.** Audio is only passed through and database calls are batched. If
  Cloudflare shows "exceeded CPU" errors, Workers Paid ($5/month) lifts the limit.
- **WAV/AIFF are made in the visitor's browser.** They are written piece by piece into the browser's own storage, so the
  phone needs free space for the file. In a private window on a phone, files above 600 MB are refused; FLAC and MP3 always work.
- **The promo check trusts the typed email.** Anyone who knows a pool member's address can use it.
- **Donations are an honour system.** The site doesn't check that a payment arrived.
- **The legal page is written for Germany** (Impressum, § 19 UStG note). Other countries need their own text for now.
