# Guide for AI assistants

A static page for a TV, built with Astro and plain JavaScript, published to GitHub Pages. There is no server and no API key.

## Rules

- Most requests need only `src/config/site.js` and `src/config/colors.js`. Read the comment above a block before you change it.
- Run `pnpm test` after every change. The messages name the entry that is wrong. After a change to the page or the maps, also run `pnpm build` and `pnpm check`, which opens the page in a real browser.
- The repository is public. Never add a street address, exact coordinates, a password or a key.
- Storm warnings cannot be turned off, and a failed alert check must never look like "no alerts". Keep both true.
- The page loads silent. Audio starts only from a button press.
- It has to run on TV browsers from about 2022 (Chromium 94). Avoid newer features such as `color-mix()` and `AbortSignal.timeout()` in page code.
- Text is at least `1rem`, which is about 19 pixels on a 1080p TV. Everything must work with the arrow keys and Enter.
- A new web address has to be listed in `policy()` in `src/lib/look.js`, or the browser blocks it. Radio hosts are added from `STATIONS` by themselves.

## Where things are

| Path | What it holds |
| --- | --- |
| `src/config/` | Everything meant to be edited |
| `src/pages/` | The page and Settings |
| `src/scripts/` | Code that runs on the page. `main.js` starts it, `rotation.js` picks what the main frame shows, `places.js` has the pictures and charts, `cards.js` the sidebar cards |
| `src/lib/` | Rules without page or network code, all tested. `place.js` holds the current place, `findplace.js` turns a ZIP code into one, `settings.js` lists every switch |
| `src/worker/` | Loaders for headlines, scores, climate records and the space station |
| `scripts/get-news.mjs` | Saves headlines to `public/data/news.json` before each build, because news sites do not let other pages read their feeds |
| `public/zips/` | ZIP code positions from the Census Bureau, one file for each first two digits |
| `.github/workflows/publish.yml` | Tests, builds and publishes, on every change and once an hour |

## Common jobs

- **Fixed place:** set `HOME_ZIP`. For a hand-made place, such as several counties of alerts, fill in `HOME` with the fields its comment lists.
- **ZIP links:** `?zip=80202` opens that place and saves it on the device. `linkZip()` in `src/lib/place.js` reads it. `HOME` turns it off.
- **New card:** add an element with the card's id to the `#news` section of `src/pages/index.astro`, a draw function to `CARDS` in `src/scripts/cards.js`, and a switch in `src/lib/settings.js`.
- **New picture or chart:** add an entry to `slides()` in `src/scripts/places.js`. An entry with `src` is a photo, one with `element` is a chart, and the two kinds take turns. `weathercharts.js` has two examples.
- **Main frame or sidebar:** the main frame is for a shape, a range or a picture. The sidebar is for what matters at every look-up, and for words and short facts. Show each fact in one place.
- **Try it:** `pnpm install`, `pnpm news`, `pnpm dev`. The offline copy works only in a build: `pnpm build`, then `pnpm preview`.
