# Working on Mycel

How the parts fit is in [README.md](README.md). These are the rules that come from slips we already made; follow them
in every change.

## Shipping

- **In a site's own repository, a push to `main` usually goes live by itself** (Cloudflare Workers Builds, about 30
  seconds). Ask the site's owner before pushing there.
- **In the framework repository (`mycel-site`), a push deploys nothing.** Its changes reach the sites through updates,
  so check them as if they were going live.
- **Database changes are numbered migrations** (`MIGRATIONS` in `worker/index.js`). Each one runs once per site. Add
  a new function at the end; never edit or reorder one that has shipped, because sites that already ran it will not
  run it again.
- **Migrations only add** (tables, columns, settings). Never drop or rename something in the same version that stops
  using it: a site that goes back to the version before must still run on the new database.
- **`updates.json` is the version and what it brings** (B2). Its first entry is the version of this code; a site shows
  it in Admin → Set-up → Updates and sends it in `/api/site` and `/.well-known/mycel`. A change an artist would notice
  gets a line there, in plain words, in the first entry. When `stable` moves, that entry gets its date and a new one
  starts above it for what follows. The version is in the files, never the commit: a site made with the Deploy button
  has a commit of its own.
- **`code-mark.json` is a hash of what a build ships**: after any change to `worker/`, `templates/`, `public/`,
  `seed.json` or `updates.json`, run `node tools/codemark.mjs` and commit it with the change; kept public answers carry it,
  so an update never meets copies older code made. `node tools/upload_test/mark.mjs` (or `node tools/codemark.mjs --check`)
  fails when it is out of date or leaves out something that ships; it runs before every push to `main` and before `stable` moves.
- **What the build tells the site** (B2): `npm run deploy` is `tools/update/deploy.mjs`, which runs `wrangler deploy`
  with `--define MYCEL_STAMP:{…}`: the repository (`owner/name` only, never the login in the clone's address), whether
  the updates workflow is there, `mycel-update.json`'s channel and pause, and the last update commit. Admin → Updates
  reads it from `/api/site` (admins only); without it (`wrangler dev`, an older build) the page shows the version only.
  Nothing in it may stop a deploy. Test: `node tools/upload_test/updatespage.mjs`.
- **How a site updates** (B2): the workflow `tools/update/mycel-update.yml`, which the artist adds to their repository
  once, runs `tools/update/update.mjs` of the newest version every day. It takes every file except `wrangler.jsonc`,
  `.github/` and `mycel-update.json`, keeps the `name` in `package.json`, and deletes files Mycel once had and no
  longer has. The version number moves only with `stable`, so a site that follows `main` or another branch also gets
  newer files of the same version; each update commit names the Mycel commit it brought (`Mycel commit <sha>.`), and a
  channel that is behind it never takes a site back. **A change to `wrangler.jsonc` never reaches an existing site by itself**: a version that needs one adds
  a step, `tools/update/steps/<version>.mjs`, that is safe to run twice. **The workflow file can never be updated on a
  site** (GitHub does not let a workflow change workflow files), so keep it short and put the work in `update.mjs`.
  After a change to either, run `node tools/upload_test/update.mjs`.

## Styles: the design system in `public/static/style.css`

- The file is in layers, written at its top: tokens, base, atoms, components and pages, helpers. Read the header
  before adding styles.
- **Every value is a token**: font sizes (`--fs-*`), spacing (`--sp-*`, 4 px steps), radii (`--r-*`), colours,
  shadows, layers, durations. A raw number is only for one component's own geometry (a column width, a cover size).
- **No inline styles.** `app.js` passes only values that come from data, as `--v` (0–100, bar lengths) and `--pc`
  (a person's colour); the stylesheet turns them into a width or a colour. Live measurements in script (a textarea
  growing as you type, a card following a finger) are the only exception.
- **Before adding a class name, search both files for it**:
  `grep -n "\.name\b" public/static/style.css` and `grep -n "name" public/static/app.js`. Short names are taken:
  `.back` is the round back button and `.mc-l` a scroll box. Reusing them broke the message cards twice. Prefix a
  new component's classes with its own name (`.mail`, `.mail-face`, …).

- **One component per pattern, in one place.** Before drawing something new, look for what already does it. Every admin
  section is made with `section()` (a smaller part inside it with `subSection()`), and its look is `.panel.sec`: do not
  write headings, counts, cards or their buttons by hand, and give no page its own version. If something is missing, add
  an option to the component, so all pages get it.
- **Fields side by side go into `.two` or `.three`**, which line the fields up even if one label needs two lines. A form
  in a section uses `form: true`, so its fields keep a comfortable width.
- **Every dropdown opens the same list** (`openList()` in `app.js`, `.dd` in `style.css`): `select()` to choose one,
  `suggest()` for a text field that offers names. Never use a plain `<select>` or `<datalist>`: they open the
  browser's own list. For releases and playlists use `plOpt()`, which adds the cover.
- **A slider is `range()`** (`app.js`, `.range` in `style.css`): the site's own line and knob, a finger high. Never a bare
  `<input type=range>`, which each browser draws its own way.
- **Something set up outside the site** (Cloudflare secrets, PayPal, email, phone push) is shown with `checkList()` and
  `checkRow()` (`app.js`, `.checks` in `style.css`): a drawn tick or cross, what is missing, and quieter, what to do. Never
  a typed ✓ or ✗, and never "see the README": the artist doesn't have it in front of them.
- **The way through another service** (PayPal, Resend, the ntfy app, a domain) is numbered steps, `howSteps()` and `howStep()`:
  one action per step, the explanation under it. The Cloudflare part is `cfOpenSteps()` and `cfSaveStep()`. Email is set up
  in one place, Set-up → Email & alerts (`mailSteps()`); other pages point there with `mailHow()`.
- **Every admin section says what it is for** (`about:`), and an empty list says what to do to fill it.
- **Putting tracks somewhere has two dialogs:** `choosePlaylist()` for where they go and `chooseTracks()` for which
  ones. Both draw their rows with `choList()`. Use them instead of making another list.

## Script: `public/static/app.js`

- **The player is its own file, `public/static/player.js`**, loaded before `app.js` (`mycelPlayer()`; its head says
  what a page hands it). Mycel's own site takes this file and plays with it too, so it must not reach for anything in
  `app.js`: what only an artist's site has (embedded players, listening stats, notes, chapters) stays in `app.js`.
  After a change to either, run `PLAYWRIGHT=<folder of playwright-core> node tools/upload_test/player.mjs`.
- **The mycelium simulator is its own file, `public/static/mycelium.js`**, loaded before `app.js`
  (`templates/index.html`). It knows nothing about the site: `/why`, the lab and the upload window draw with it, and
  Mycel's own site takes this very file. Change the simulator there and never copy it. A colony enters from the edges,
  or starts anywhere with `C.sow(x, y, angle)`.
- **`/.well-known/mycel` is the one answer other websites may read** (`mycelHello()` in the worker): `{mycel: 1, name, version}`
  with `Access-Control-Allow-Origin: *`. Mycel's setup guide asks it from the artist's own browser to see that a new
  site is up, and the Mycel network reads it after a site has said hello: `sayHello()` sends the site's own address,
  and only that, to `MYCEL_HUB`, at most once a day, after an ordinary request is answered (test:
  `node tools/upload_test/hello.mjs`). What a site sends there is named on its privacy page and in Admin → Set-up →
  Domain: change those texts in the same commit as the code. It never carries more than every visitor sees, and nothing else on a site sends that header
  (`tools/upload_test/firstrun.mjs` checks both).
- `h()` drops `false`, `null` and `undefined` children; **`replaceChildren` and `append` do not** and print `false`,
  `null` or `0` as text. Filter the list first (`.filter(Boolean)`) or build it with `h()`.
- Never send people to a bare file (`target: '_blank'` to an SVG, PDF or image): in the home-screen app there is no
  way back. Show it in the page, or save it (`saveBlob`).
- **The browser remembers every private link it opened**, per release (`keyOf`), and sends it again later. A
  signed-in person must never become the link's owner: identity comes from the session first (see `visible()` in the
  worker).
- **Safari:**
  - A file made in the browser is saved through a `blob:` link, which counts as this site's origin: the site's
    link handler must let it through (`download` attribute).
  - Tapping a field whose text is under 16 px zooms the page in, and it then pans sideways. On touch screens every
    field is 16 px (the `pointer: coarse` rule at the end of `style.css`); a new field type goes into the field atom.
  - On touch, holding a link lifts it as a drag preview: anything swipeable gets `draggable: false` and
    `-webkit-user-drag: none` / `-webkit-touch-callout: none`.
- Every write request sends `X-Site: 1`; the worker rejects others with "forbidden".

## Checking a change

- Look at it at **390 px wide and on a laptop, in light and dark**, before calling it done.
- Check in **WebKit** (Playwright), not only Chromium: the people using the site are mostly on iPhones.
- `npx wrangler dev -c wrangler.example.jsonc --persist-to .wrangler/test --port 8788` runs an empty local site;
  seed it with `npx wrangler d1 execute DB --local --persist-to
  .wrangler/test -c wrangler.example.jsonc`. The live site can be tested with local files by serving
  `public/static/*` in place of the live ones.
- After a change to what a page shows, scan every page (admin pages too, signed in and out) for text nodes that read
  `false`, `null`, `undefined` or `NaN`.
- **Before every change to the upload engine** (`static/upload*.js`, `static/vendor/`, the `/api/admin/upload/` routes), run
  `node tools/upload_test/pcm.mjs` and `PLAYWRIGHT=<folder of playwright-core> node tools/upload_test/run.mjs`. The
  second one compares each browser with `tools/mycel.py` and breaks the connection on purpose. The libraries in
  `static/vendor/` keep exactly their versions: another one changes the bytes, the self-test fails, and it has to be
  tested again, also on a real iPhone.
- **After a change to the upload popup** (the "Add music" part of `app.js`, the `.up-` styles), run
  `PLAYWRIGHT=<folder of playwright-core> node tools/upload_test/popup.mjs`: it uploads for real to an empty local site
  in WebKit, Chromium and Firefox, at both sizes, light and dark. The site knows a file it has seen, so a test that uploads the
  same file twice gets "already on your site" the second time.
- **Dates that people type** go through `dateField()` (`app.js`): it keeps `2025`, `2025-12` or `2025-12-01`, writes what it
  understood into the field, and asks when a date could be two days. Never save such a field as it was typed: the lists sort
  by it. After a change, run `PLAYWRIGHT=<folder of playwright-core> node tools/upload_test/dates.mjs`.
- **After a change to an admin page** (the sidebar, a page, the editor of a release or playlist, Add music from that editor), run
  `PLAYWRIGHT=<folder of playwright-core> node tools/upload_test/admin.mjs`: an empty local site in WebKit and Chromium, every
  page at both sizes, light and dark, the sidebar (search, old addresses, the list on a phone), and the forms that were
  reworked (Merch, Live, the editor, the set-up lists).
- **Admin pages are listed once, in `ADM_GROUPS`** (`app.js`): group, address, name, one line about it, who sees it, and
  extra words the search finds. A new page goes there and into `TABS` in `admin.mjs`. An address that is renamed goes into
  `ADM_OLD`, so old links and bookmarks keep working. To point from one page to another, use `admSee()`.
- **A new site starts with the first steps and a folded admin menu** (`fsCard()`, `fsName()` and the `.adm-fold` rows in
  `app.js`; the owner-only settings `first_steps` and `adm_menu`). A step is done when the site's own data says so, never
  because someone clicked it; a new step goes into `FS_STEPS` and `fsSteps()`. A site that existed before never gets the
  first steps unasked (migration 8). The menu starts folded on every site (migration 14) and keeps what its button over the list
  or Set-up → Features last said. The other tests put both away (`startSite()` without `fresh`), so after a change to the Overview,
  the sidebar, Set-up → Features or the start of Add music, also run
  `PLAYWRIGHT=<folder of playwright-core> node tools/upload_test/firststeps.mjs`: a site as the button makes it.
- **The page's look** (presets, accents, own colours, background, type, order of the home sections) is all in
  `public/static/look.js`. The worker and the editor both import that one file, so what the editor shows is what the
  worker writes into the page's `<head>`. Everything in the editor is a draft in its one preview (the home page in a frame, which asks as a
  visitor: `PREVIEW` in `app.js` sends `X-Preview: 1`, and the worker answers it without the session):
  nothing a visitor sees changes until Make it live, which sends every changed setting in one request, and a picture upload
  changes no setting (`brand/back-<v>.jpg`, served as `/back.jpg?v=<v>`). The background is a base (the colour or a picture, with
  its strength, blur and reach) and a texture over it (`look_tex`: Grain, Grid or Noise, with their sliders, each a setting of its
  own with its range in `TEX`). A site from before textures has `look_back` set to `grain`: that reads as the texture Grain and
  writes the very CSS it always did. Noise is one tile of whole pixels with the noise stitched to it, drawn at its own size,
  so it wraps without a seam; look.mjs measures that across the tile's edge. The code view (Controls / Code, on a laptop) lists the values the
  page is built from: the own colours, the heading type, and the tokens in `TOKENS` (`look_tokens`: three colours per mode,
  corners, heading spacing, bold weight), each with its range; the CSS they make is shown under them, to read. There is no
  free CSS: `look_tokens` is rewritten from what passes its rules, and a box colour the text could not be read on is not used. Leaving with changes asks once (`S.hold`). The first preset, Original, with nothing changed writes nothing: the page is
  then exactly `style.css`. Colours that people choose never reach the page unchecked: text needs 4.5 : 1 and the accent
  3 : 1 against the background (`fixed()`). After a change to `look.js`, the editor (`lookPage()`), the `.le-` styles
  or a colour token, run `PLAYWRIGHT=<folder of playwright-core> node tools/upload_test/look.mjs`. The presets an artist
  saves are in their own table (`look_presets`, migration 24: twelve palettes and twelve whole looks at most, each name once),
  read and written only by the owner's routes (`/api/admin/presets`), never by a visitor's page; a whole look keeps the version
  of its picture, and uploads spare it. Before the table they were settings (`look_themes`, `look_custom`), which stay as they
  were and are no longer written. After a change there, run `node tools/upload_test/presets.mjs` (it also prints the rows). No artist's own
  look belongs in the presets.
- **The page's design** (Today, Field, Signal, Tape, Blueprint; `DESIGNS` in `look.js`, the setting `look_design`, chosen in
  Admin → Look with `lookPage()`; Flyer is retired: `retired` in its entry keeps it on a page that has it and out of
  everyone else's row, `offered()`) is separate from its colours, which go with every design. Today writes nothing:
  the page is then exactly as before, pixel for pixel. Another design is a stylesheet and a script of its own,
  `static/looks/<name>.css` and `.js`, which the worker loads only when it is chosen (`designed()`), on top of
  `static/looks/base.css` and `base.js`. They never change what `app.js` draws: `base.js` names the page's parts
  (`data-part`, listed at its head) and hands the design the playing position; a design arranges and restyles those
  parts, adds only drawings of its own (`data-look-own`) and never hides text. Every rule is under `.lk-on`, so the
  admin keeps its own look. A design's drawing grows from the artist's key (`look_key`, `keyOf()`), kept in the site.
  `?look=<name>&lkey=<n>` previews any page in a design. After a change to any of this, to `app.js`'s public pages or
  to a colour token, run `PLAYWRIGHT=<folder of playwright-core> node tools/upload_test/looks.mjs`: a made-up artist with
  real music (`demo.mjs`), every public page in every design, light and dark, four sizes, WebKit and Chromium, with
  Today compared pixel for pixel to pictures made before the change (`BEFORE=<folder>`; make them with `SHOTS` first).
- **Two sessions testing at once** need different ports: `TEST_PORT=<number>` (the tests use that one and the next).
- **After a change to the storage meter or its cost** (`r2…`, `r2Shares()` for the sizes in Releases & playlists and Storage, and `storageSection()` in `app.js`, the `.r2-` styles,
  `storage_bytes`), run `PLAYWRIGHT=<folder of playwright-core> node tools/upload_test/storage.mjs`. What Cloudflare gives
  for free and what it charges are only in `R2_FREE_GB` and `R2_USD_PER_GB`, with the date of the last check. When they
  change, work out the test's expected values again by hand.
- **Tags at download** (`tagEntries()`, `serveTagged()` and the zips in `worker/index.js`): the worker puts fresh tags in
  front of the stored audio and never reads the audio itself (10 ms of CPU). After a change there, or to how files are
  registered, run `PLAYWRIGHT=<folder of playwright-core> node tools/upload_test/tags.mjs`: browser uploads and files from
  `mycel.py`, every tag read back with ffprobe, the audio byte for byte, range requests, every zip through Python's
  `zipfile.testzip()`, a title edit, files from before the tags existed, and the tagged FLAC decoded in WebKit and Chromium.
  WAV and AIFF are made in the visitor's browser from the FLAC (`convertDownload()` in `app.js`, `static/pcm-worker.js`): it
  asks with `tags=id3`, the worker sends the ID3 block in front of the FLAC, and the page writes it into the file (`id3 ` and
  LIST/INFO in WAV, `ID3 ` in AIFF). `pcm-worker.js` decodes the FLAC block by block with libFLAC (whole numbers, so the master's
  exact samples) and writes each block as it comes into the browser's storage on disk (the origin private file system), so
  a 90-minute mix never sits in memory; a private window has no such storage, so there it is a Blob, refused on a phone
  above 600 MB. It asks for the FLAC in 16 MB pieces (range requests; the first, whole answer counts the download and is
  stopped after its first piece): Safari takes in a whole answer as fast as the line brings it, however slowly the page
  reads (600 MB for 90 minutes on a 65 MB/s line). Never go back to `decodeAudioData()` for this: it needs the whole file
  plus four bytes per sample in memory.
  `tags.mjs` checks tags and samples in WebKit, Chromium and Firefox; after a change to `pcm-worker.js` also run
  `PLAYWRIGHT=<folder of playwright-core> node tools/upload_test/longpcm.mjs` (a 90-minute file, the browsers' memory), and once
  with `RATE=80e6` (a fast line).
- **Zips are made in the visitor's browser** (`zipInPage()` in `app.js`, `zipList()` in the worker): the page asks for the list,
  fetches each file as a single download and zips them. The worker's CPU stays per file; a zip made by the worker costs about
  0.6 ms per file, too much for big releases on the free plan. The worker's zip stays for old pages, links without the page and
  zips too big for the device (`ZIP_PAGE_MAX`). A zip counts once (`?list=2`); its files carry a pass (`z`) so they are not
  counted again. After a change there, run `PLAYWRIGHT=<folder of playwright-core> node tools/upload_test/zippage.mjs`.
- **Keep my originals** (one site setting, `keep_originals`, shown in Admin → Storage and in the upload popup): the uploaded WAV
  or AIFF is stored untouched in `originals/<id>.<ext>`, and the track knows its format, size and CRC-32 (`orig_*`). It goes out
  as it was uploaded with only three changes: the size in bytes 4–7, tag chunks it came with renamed to `JUNK` (players skip
  them, so only the fresh tags count), and fresh tags as chunks after its end (`origPart()`, `origTail()`). The worker still
  never reads the audio. A WAV or AIFF zip is offered only when every track of the release has its original in that format.
  Originals count in `storage_bytes`, and in the upload's progress from its first message (`copy`). After a change there, run `PLAYWRIGHT=<folder of playwright-core> node tools/upload_test/originals.mjs`.
  The site's zip switches to zip64 above 4 GB; `originals.mjs` checks that code with its limit set to 0.
- **Before a release becomes downloadable or goes on sale**, the page lists what is missing or looks unfinished
  (`offerIssues()` and `offerCheck()` in `app.js`): from the release editor's Downloads field, Shop (a price or a ticked
  track) and the popup's "Listen and download". It never blocks: "Offer it anyway". Each line jumps to its field
  (`jumpTo()`). Shop's "Tags OK" is worked out from the same list; nobody ticks it. A new place that offers music calls
  `offerCheck()`, and a new thing to check goes into `offerIssues()`, so all places get it.
- **What the artist keeps** (`kept()` and `PP_FEE` in `app.js`): wherever an artist sets a price, the page says what is left
  of it after PayPal's fee, always as "about". A new price field gets that too (`feeTable()`), and a new payment provider
  its own figures. The real fee is in `orders.fee`, written by `settle()` when PayPal names it in the same answer that takes
  the payment; nothing asks PayPal for it afterwards. It may be missing: a payment never waits for it, and Sales then says "about".
- **Sell your music** (`sellPage()` in `app.js`, `.sell-*` in `style.css`): one admin page, four steps (Prices, Try it,
  PayPal, Open) that the site ticks off itself from what is true (`done`). A step opens without a request to the server
  (`stepTo()`); while one types or a price is saved, the page is changed in place (`marks()`, a release's `_draw()`), so a
  press is never lost. The old address `/admin/payments` opens the PayPal step.
- **A release whole or track by track**: `twoWays()` in `app.js` is the one place that compares the two. Only tracks that are
  for sale and have a price count. The bars, the written sum and the filter "Worth a look" all read it.
- **What lossless costs** (`shop_lossless`): `extra` is the standard 1,00 € more, `same` nothing, digits are cents. The
  worker (`llExtra()`) decides the price; `losslessExtra()` in `app.js` only shows it.
- **The tip card** (`tipCard()`): one function draws it for listeners and for the preview under Tips & donations. An artist's
  words are plain text. Empty settings mean the standard words and amounts (`TIP`, `tipOf()`).
- After a change to any of these, to Sales or to the Buy window, run `homebuy.mjs`, `admin.mjs` and
  `PLAYWRIGHT=<folder of playwright-core> node tools/upload_test/sell.mjs`.
- **What is for sale** (`autoSale()`, `forSale()`, `offerOf()` in the worker): after a change, run `node tools/upload_test/shop.mjs`.
  It also covers what an order delivers (`orderTracks()`: the track ids kept in the order's `items`). A buy button is
  offered through `shopReady()`, never `shopOpen()` alone: the shop is open for this visitor and the money in use has
  its keys (`tools/upload_test/homebuy.mjs`).
  The price buttons in the home page's lists are an option that starts off (`shop_home_buy`, `buyPill()` in `app.js`); after a
  change to them or to `card()`, run `PLAYWRIGHT=<folder of playwright-core> node tools/upload_test/homebuy.mjs`.
- **The cart** (`/cart`, setting `shop_cart`, on from the start): the browser keeps only which things are in it
  (`site.cart` in localStorage) and what they cost when they were put in, to be able to say that a price changed. The worker works out every price
  again, when the cart opens and when somebody pays (`cartRows()`, `cartSum()`); a total the buyer has not seen is never
  charged. What one thing is and costs comes from `itemOf()`, for the cart and for buying one thing straight away. A cart
  with one thing in it becomes an ordinary order. One with several has the kind `cart` and its things in `orders.lines`
  (migration 15); `cartOf()` and `orderParts()` read them, and each thing keeps its own format, tracks and zip. Orders
  with one thing are still read by `orderTracks()` alone. The moon (`moonCard()`) shows what reaches the artist after
  the fee, from the same `kept()` as Prices. After a change run
  `PLAYWRIGHT=<folder of playwright-core> node tools/upload_test/cart.mjs`, `shop.mjs`, `homebuy.mjs` and `sell.mjs`.
- **Paying goes through three functions** in the worker, whoever takes the money: `payStart()`, `payTake()` and
  `payLook()`. No download opens unless `payTake()` says that exactly this amount was paid. `tools/upload_test/paypal.mjs`
  stands in for PayPal in the checks (`PAYPAL_STANDIN`, which takes no address but 127.0.0.1). It proves our code, not PayPal's answers.
- **Card payments go through SumUp**, beside PayPal or alone (`payWays()`: whoever has both secrets for the money in use).
  Secrets: `SUMUP_API_KEY` and `SUMUP_MERCHANT_CODE`, for play money `SUMUP_SANDBOX_API_KEY` and
  `SUMUP_SANDBOX_MERCHANT_CODE`. They never leave the worker: no setting, no answer, no log holds them. A key says by itself
  whether it is a test account's, so `suCheck()` refuses a test key for real money and the other way round. `orders.provider`
  (migration 16) says who took an order; empty means PayPal. SumUp's call to `/shop/sumup` is never believed: `payTake()`
  asks SumUp whether exactly this order was paid. An address a buyer typed is not proof of who they are, so a pass signs in
  only to an account that this order made. On the pages `payBox()` is the one place with the buttons that pay.
- **Nothing costs less than 1 €** (`PRICE_MIN`, the same in the worker and in app.js). The worker refuses a lower price
  when it is saved and a lower card payment when it starts. A price from before the rule stays until the artist changes
  it: PayPal still sells it, and without PayPal it is not offered (`lowOk()`). After a change to any of this run
  `PLAYWRIGHT=<folder of playwright-core> node tools/upload_test/cards.mjs`, which has stand-ins for both, and `cart.mjs`.
- **Sell only as a whole**: `whole_only` on a release (migration 17); `inWhole()` and `mayWhole()` in the worker decide
  what the whole holds. After a change run `PLAYWRIGHT=<folder of playwright-core> node tools/upload_test/wholeonly.mjs`; it starts
  the version before from git (`OLD_REF`, default `c140a21`).
- **Mail a buyer is promised**: the pages say that a link or receipt comes by email only when the site can send mail
  (`settings.mail`, from `mailer()`), and the order page names a receipt only once it went out: `orders.mailed`
  (migration 18) holds when, 0 when sending failed. `MAIL_STANDIN` stands in for Resend in the checks, like
  `PAYPAL_STANDIN`. After a change run `PLAYWRIGHT=<folder of playwright-core> node tools/upload_test/ordermail.mjs`.
- **MP3 only**: a track without a lossless file comes as MP3 whatever format is chosen, and the page says so (`mp3Slot()`,
  `mp3Note()`). After a change run `PLAYWRIGHT=<folder of playwright-core> node tools/upload_test/mp3only.mjs`.
- **Replace audio** (`replaceAudio()` in a track's Details) uses Add music's engine with its `replace` option; it has no upload
  code of its own. After a change to it, run `PLAYWRIGHT=<folder of playwright-core> node tools/upload_test/replace.mjs`.
- **Where a mix was recorded** (`static/places.js`, one file for the worker and the page, like `look.js`): `event`, `venue`,
  `venue_city` and `venue_country` (an ISO 3166-1 code; names from `Intl.DisplayNames`) are used only while the kind is `mix`,
  and `label` is a record label for every kind (for a mix: a series or podcast it came out in). Add music never fills a mix's
  label or catalogue number from its file's tags (`UP_MIX_EMPTY`). Turned into a release, it gets them from the tags
  where the fields are still empty (`U.tagged`, `upKind()`). A mix from before these fields asks once in its editor what its label is
  (`place_ask`, migration 11; `placeFlds()` in `app.js`): nothing is moved without that click, and the site never guesses.
  After a change there, run `PLAYWRIGHT=<folder of playwright-core> node tools/upload_test/venue.mjs`.
- **Copying** goes through `copyText(text, what, button)`: the toast names what was copied and the button reads “Copied” for
  two seconds. Never call the clipboard directly for a link.
- **The code to scan** (`static/qr.js`, used by “Open it on your phone” after an upload) is written out, no library. After a
  change, run `PLAYWRIGHT=<folder of playwright-core> node tools/upload_test/qr.mjs` on a Mac: macOS's own reader reads the
  pictures back, and its own encoder is compared square by square.
- **Alerts for notes** (`apiFeedback()` in the worker): one per person and release in half an hour, and Admin → Email & alerts
  says so. After a change, run `node tools/upload_test/alerts.mjs`. In the browser checks, click through `press()` from `site.mjs`
  where WebKit's click has been caught by the page.
- **The sound fingerprint** (`static/sound.js`, `listener()` and `listen()` in `static/upload-worker.js`, `SOUND` and the
  `sound…` handlers in the worker, `soundCard()` in `app.js`): 512 numbers per track, made in the owner's browser from the
  sound the upload already decodes, stored in the table `sound`. It is an extra and must never fail an upload: every
  error in it ends in "no fingerprint". The model (78 MB, over Cloudflare's 25 MB per file) is not in the repository: the
  worker fetches it once into the site's R2 from huggingface.co, pinned by commit and SHA-256, when the owner asks in
  Admin → Storage. The browser never asks another website: the library's own defaults (huggingface.co, cdn.jsdelivr.net)
  are switched off in `sound.js`, and only the plain runtime is in `static/vendor/` (the default one has 27 MB). No
  public answer carries a fingerprint; sending them anywhere is a new decision and needs its line on the privacy page.
  The numbers must stay the same as the reference run: a change to the model, its size or the steps in `sound.js` needs a
  new `ID` there and in `SOUND`. One of the steps is loudness: every track is brought to one level first (`LEVEL`, one
  gain for the whole track, at most `MAX_GAIN`), so a quiet and a loud master of the same music get the same numbers. Phones and tablets skip it (memory is unmeasured there). After a change to any of it, run
  `PLAYWRIGHT=<folder of playwright-core> SOUND_MODEL=<folder with the model> node tools/upload_test/sound.mjs`, and the
  upload engine's tests above.
- **A mix's tracklist** is edited as rows (`mixTracklist()` in `app.js`, `.mtl-` styles) but saved as the same lines of
  text `chaptersOf()` reads, so nothing is converted and "Text" shows the same list. Pasting goes through `tlPaste()`.
  Times come from the site's own player. Rows need the mix to be one file. After a change run
  `tools/upload_test/tracklist.mjs`. Not covered: a real export file from DJ software (the table form is assumed).
- **Sharing a track** is one menu behind the Share icon of its row (`shareBtn()` in `app.js`, opened with `openList()` and
  its `menu` name): Copy link on public releases, Story video… where `canStory()` allows it, Private link… for the artist
  and team members who may share. What does not apply is left out; with nothing left there is no icon. The copied link is
  the release's address with `?play=<track>`: the release opens there with the track marked, and nothing starts to play.
  The home page's short rows have no Share icon, so their Details keep the story video. On a phone, a release whose
  rows have three icons or a price (`.buy-t`) puts them on a second line; the price is never hidden there
  (`homebuy.mjs` checks it at 320, 375 and 390 px). After a change run
  `PLAYWRIGHT=<folder of playwright-core> node tools/upload_test/share.mjs`.
- **The story video** (`static/story.js`, `storyVideo()` in `app.js`, the `.story-` styles; Share in a track's row → Story
  video…): a part of a track as an upright video, made in the browser from the site's own MP3. The artist gets it for
  every track, a visitor only on a public release (`canStory()`), from the stream their player gets anyway. `story.js` knows
  nothing about the page. It reads only the part it needs, cut where an MP3 frame starts (Safari decodes nothing else),
  encodes with WebCodecs and writes the file with `static/vendor/mp4-muxer.mjs`; a browser without WebCodecs records the
  canvas instead. A file over five minutes gets a close-up to choose on, drawn from the sound (`storyPeaks()`, read at
  8 kHz and only for what the close-up shows). A website cannot post into another app: the video leaves through the share sheet or is saved. After a
  change, run `PLAYWRIGHT=<folder of playwright-core> node tools/upload_test/story.mjs`, which looks at the finished
  file with ffprobe. Not covered by it: the recording way, and the share sheet on a real phone.
- **The third-party notices** (`public/third-party.html`) and the source download (`static/vendor/encoder-source.tar.gz`)
  always go with `static/vendor/`: never send those files without them. After a change to any of them, run
  `node tools/upload_test/notices.mjs`. The instructions and build script in the download are in `tools/source_kit/`;
  after a change there, `make.py` packs it again (it needs the checkouts named in it), and the script in the new
  download must still build exactly our `mp3.wasm`. Never add anything that stops people from using their own
  `mp3.wasm`: the self-test checks the MP3 of another build instead of its bytes.
- **A new site needs one secret, the admin password** (`.dev.vars.example`; the Deploy to Cloudflare button asks for what
  that file lists). Never add a second one that a site needs to start: a key the site can make itself is made on its first
  request (`siteKeys()` in the worker) and kept in the table `site_keys`, never in `settings`, which go to pages and into
  backups. A secret that is set in Cloudflare wins over the site's own. `wrangler.jsonc` is what the button reads: no vars, no
  names, no routes; the main address is the setting `site_url`, which fills itself (`ownAddress()`). After a change to any of
  this, to signing in, or to Set-up → Domain or Password & sync key, run
  `PLAYWRIGHT=<folder of playwright-core> node tools/upload_test/firstrun.mjs`: a site started as the button makes it.
- Touch gestures: replay them with `PointerEvent`s of `pointerType: 'touch'`, then check the element's size and
  position after letting go.
