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
- **Putting tracks somewhere has two dialogs:** `choosePlaylist()` for where they go and `chooseTracks()` for which
  ones. Both draw their rows with `choList()`. Use them instead of making another list.

## Script: `public/static/app.js`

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
- After a change to what a page shows, scan every page (admin tabs too, signed in and out) for text nodes that read
  `false`, `null`, `undefined` or `NaN`.
- Touch gestures: replay them with `PointerEvent`s of `pointerType: 'touch'`, then check the element's size and
  position after letting go.
