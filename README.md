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

## Start your own site

**Before you press the button** (once, about ten minutes):

1. A **Cloudflare** account (free).
2. In that account, **switch on the storage**: in the Cloudflare dashboard open *R2 Object Storage* and add the R2
   subscription. It asks for a payment method and costs nothing up to 10 GB a month (about 150 tracks of 7 minutes).
   Do this first: without it the button stops with an error that is easy to miss at the top of its page.
3. A **GitHub** account (free). Your copy of the code will live there.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/mycel-music/mycel-site/tree/stable)

**What happens when you press it:**

1. Cloudflare asks you to sign in, and shows a page called “Set up your application”.
2. **Connect GitHub** (the first time only): under *Git account* choose *New GitHub connection*. GitHub asks which
   repositories Cloudflare may use; “All repositories” is the simple answer for a new account. Afterwards Cloudflare
   may show a page called “Select a repository” instead of bringing you back. If it does, leave it and press the
   button above again: your GitHub account is now offered under *Git account*.
3. On “Set up your application”:
   - **the names:** the site, its database and its storage are each filled in as `my-music-site`. Put your own in
     all three, like `your-name`: small letters, digits and dashes. The site's name becomes part of your first address;
   - tick **Create private Git repository**, unless you want your copy to be public;
   - **one question: an admin password** (`ADMIN_PASSWORD`). Choose a long one that you use nowhere else. It is the
     only key to your site;
   - leave everything else as it is.
4. Press **Deploy**. If nothing seems to happen, scroll to the top of the page: errors are shown there.
5. Cloudflare copies this code into your own GitHub account, creates the database and the storage in your own
   Cloudflare account, and puts the site online. That takes a minute or two; the address can need another minute
   before it answers.
6. Your site is at `<name>.<your account>.workers.dev`. It calls itself “My music” until you name it. Open
   `/admin` there, log in with your password, and start with **Your page → Profile**.

(Cloudflare's and GitHub's pages as they were on 5 December 2026; they change their wording from time to time.)

Nothing else has to be set. The site makes its other keys itself on its first start and keeps them in its own
database. Your own domain, email, PayPal and bot protection can be added later, in any order; Admin → Set-up says how
for each.

Everything is yours: the code copy in your GitHub, the site, the database and the music in your Cloudflare account.
Nobody else has access, Mycel included.

## How it fits together

| Part | Where | What it does |
|---|---|---|
| Site + API | **Cloudflare Worker** (`worker/index.js`) | pages, player, access gate, private links, team, shop, superfan pass, stats, admin |
| Data | **Cloudflare D1** (SQLite) | releases, tracks, links, team, roles, orders, listens, chat, settings |
| Audio, covers, brand | **Cloudflare R2** | one FLAC + one MP3 320 per track (and the uploaded WAV or AIFF with *Keep my originals*), covers, the artist's icons (`brand/`) |
| Page files | `public/static/`, `templates/` | the single-page app; `public/` also holds the neutral icons used until the artist uploads theirs |
| Adding music | **the artist's laptop** (`tools/mycel.py`) | reads synced folders, converts with ffmpeg, uploads |
| Config | `wrangler.jsonc` | this site's Worker name, database and bucket; nothing about the artist |

**WAV and AIFF downloads are made in the visitor's browser from the FLAC**, unless the artist chose *Keep my originals*
(Admin → Storage): then their own WAV or AIFF goes out as it was uploaded, with fresh tags. The site never converts audio
itself, so it stays inside the free plan's 10 ms of CPU per request. R2 charges nothing for streams or downloads; 10 GB (about 150
tracks of 7 minutes) is free.

## What belongs to the artist, and where it lives

The code is never edited for an artist. That keeps every site on the same code, so updates never collide.

| What | Where | Set by |
|---|---|---|
| Name, tagline, aliases, genres, bio, links, legal details | D1 settings | Admin → Your page (Profile, Legal page) |
| Module switches: superfan pass, team, promo pool, chat and notes, QR stickers | D1 settings | Admin → Set-up → Features |
| Shop (off / only you / everyone), prices, real or play money | D1 settings | Admin → Money → Sell your music |
| Icons, link-preview image, QR sticker files | R2 `brand/` | `tools/icons.py` + `tools/mycel.py brand` |
| Main address (the one search engines list) | D1 settings | fills itself on the first visit through the site's own domain; Admin → Set-up → Domain |
| Worker name, D1 + R2 names | `wrangler.jsonc` | once, by the Deploy button |
| Admin password (`ADMIN_PASSWORD`) | Worker secret | once, asked by the Deploy button; changed in the Cloudflare dashboard |
| Signing secret and the laptop tool's sync key | D1, table `site_keys` | made by the site on its first request; the sync key is shown in Admin → Set-up → Password & sync key |
| Keys of other services (PayPal, Resend, Turnstile, ntfy) | Worker secrets | Cloudflare dashboard, when wanted |

A site that already has `SECRET`, `ADMIN_TOKEN` or `SITE_URL` in Cloudflare or its config keeps using them: they win
over what the site would make or find itself.

The footer says "Made with Mycel" on every site. A site whose config sets the variable `FOOTER_CREDIT` to `editable`
gets two more fields in Profile → "Also you" and may show its own "Made by …" credit there instead; left empty, the
footer stays "Made with Mycel".

**Aliases** (comma-separated) are other names the artist releases under. Tracks under the name or an alias count as
the artist's own: they are preset "for sale" (remixes by others are not), stand out in written tracklists, and can be
picked for mixes.

**Modules** that are off disappear from the site and their API answers "switched off"; nothing is deleted. With the
superfan pass off, superfan releases are hidden from the public.

## Set up a new site by hand

The button above does all of this. By hand, with [wrangler](https://developers.cloudflare.com/workers/wrangler/), it
is the same four steps:

1. **Names:** in `wrangler.jsonc`, set `name` and the D1 and R2 names.
2. **Storage:** `npx wrangler d1 create <name>` (paste the ID into `wrangler.jsonc`) and
   `npx wrangler r2 bucket create <name>`.
3. **Deploy:** `npm run deploy` (wrangler, plus what Admin → Updates needs to know about the site). The first request creates the tables (see *Database changes*) and the site's
   own keys. The site runs at `<name>.<account>.workers.dev`.
4. **Admin password:** `npx wrangler secret put ADMIN_PASSWORD`. Until it is set, nobody can log in.

Then, in any order:

- **Settings:** log in at `/admin`: Your page (name, bio, links, legal details, the look), Set-up → Features, then
  Money → Sell your music for prices and for SumUp (cards, Apple Pay, Google Pay) and PayPal.
- **Domain:** in the Cloudflare dashboard, Compute → Workers & Pages → the site → the Domains tab, and add a custom
  domain there. Nothing is edited in the config. Open the site once through the new address and it becomes the main one
  (Admin → Set-up → Domain shows and changes it). The workers.dev address and links sent from it keep working. The
  domain must be in the same Cloudflare account (a Custom Domain needs an active Cloudflare zone); a subdomain such as
  `music.yourlabel.com` works too. A domain bought elsewhere is onboarded in Cloudflare first: Cloudflare copies its
  DNS records and names two nameservers to set at the registrar. Its quick scan can miss records, so compare them with
  the old list before switching, or another website or email on that domain stops working; switch DNSSEC off at the
  registrar first. Nameserver changes can take up to a day.
- **Brand:** `python3 tools/icons.py logo.svg --out brand/`, then `python3 tools/mycel.py brand brand/`.
  QR sticker files go up with `--qr <folder>`.
- **Music:** in Admin, *Add music* uploads from the browser. Or, on the artist's laptop,
  `python3 tools/mycel.py setup`, then `sync` (see *Adding music*).

Optional: email through Resend (`RESEND_API_KEY`, `MAIL_FROM`, `NOTIFY_TO`), phone pushes
(`NTFY_TOPIC`), bot protection with Turnstile (site key in Set-up → Bot protection, secret `TURNSTILE_SECRET`), PayPal
(`PAYPAL_CLIENT_ID` / `PAYPAL_SECRET`, and the `PAYPAL_SANDBOX_…` pair for test money).

## Adding music

```
python3 tools/mycel.py setup             # once: site address, sync key (Admin → Set-up → Password & sync key), folders to watch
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

For local runs, copy `.dev.vars.example` to `.dev.vars` (not committed) and give `ADMIN_PASSWORD` a value; that is
the only secret. `wrangler.example.jsonc` is the test site's config (it only adds the name “Test Artist”);
`wrangler.jsonc` is the one real sites and the Deploy button use. Point the upload tool at `http://localhost:8787`
to test uploads. Before changing anything about access, run
`python3 tools/access_test.py` against the local server.

## Limits worth knowing

- **10 ms of CPU per request on the free plan.** Audio is only passed through and database calls are batched. If
  Cloudflare shows "exceeded CPU" errors, Workers Paid ($5/month) lifts the limit.
- **WAV/AIFF are made in the visitor's browser.** They are written piece by piece into the browser's own storage, so the
  phone needs free space for the file. In a private window on a phone, files above 600 MB are refused; FLAC and MP3 always work.
- **Every site says that it is a Mycel site.** `/.well-known/mycel` answers any page that asks with the site's name
  and the version of Mycel it runs, nothing else. Mycel's setup guide uses it to see that a new site is up; it holds
  nothing a visitor does not see.
- **Every site says hello to the Mycel network.** At most once a day, on a visit, a site sends its own address to
  mycelhub.com; the network then reads the name and the version from the answer above. Nothing about music,
  releases or listeners is sent, and the network shows nothing of a site before it has looked at it once. The admin
  has no switch for it; Admin → Set-up → Domain shows what was sent and when. A site on a computer, a test name or
  the preview of one version says nothing.
- **The promo check trusts the typed email.** Anyone who knows a pool member's address can use it.
- **Donations are an honour system.** The site doesn't check that a payment arrived.
- **The legal page is written for Germany** (Impressum, § 19 UStG note). Other countries need their own text for now.
