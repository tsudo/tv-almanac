# TV Fern

A web page for a TV you leave on: live weather radar, the forecast, storm warnings, tonight's sky, Earth and space pictures, headlines and a clock you can read from the couch. It is free to run, needs no account or API key, and works with a TV remote.

**Try it:** <https://tvfern.com/>. Enter a ZIP code. It works for the lower 48 states.

## Ways to use it

- **Use the page above.** Open it in your TV's browser, enter your ZIP code and pick your settings. Nothing to install. The ZIP code stays on your TV.
- **Share a place.** A link such as <https://tvfern.com/?zip=80202> opens straight to that area. The ZIP code is in the address, so the web host can see it.
- **Make your own copy.** Do this to change the name, colors, radio stations, news sources, stocks or teams. The steps are below and take a GitHub account and a browser.

## Make your own copy

1. On this page, press **Use this template**, then **Create a new repository**. Choose **Public**: free GitHub accounts can publish only public repositories. Name it, for example, `my-tv`.
2. In your new repository, open **Settings**, then **Pages**. Under **Source**, choose **GitHub Actions**.
3. Open the **Actions** tab, choose **Publish**, then **Run workflow**. The first run that started by itself failed because Pages was still off. That is expected.
4. When the run turns green, your page is at `https://YOUR-NAME.github.io/my-tv/`.

To change something, open the file on GitHub, press the pencil, edit and commit. The page updates itself a few minutes later. If you make a mistake, the run turns red, says which entry to fix, and leaves the old page up.

## What to change, and where

Each file explains itself: a comment above every block says what it does, what values work and how to add one.

| To change | Edit |
| --- | --- |
| Name, ZIP code, news, stocks, teams, radio, live video, world clock, night hours | `src/config/site.js` |
| Colors and color schemes | `src/config/colors.js` |
| Daily and seasonal pictures | `src/config/pictures.js`, and the files in `public/pictures` |
| Word of the day | `src/config/words.js` |
| Christmas facts and lore | `src/config/christmas.js` |
| Icon | In `public`: `favicon.ico`, `favicon-16.png`, `favicon-32.png`, `icon-192.png`, `icon-512.png`, `icon-maskable-512.png` and `apple-touch-icon.png`. The drawings are in `brand` |
| Picture that shows when somebody shares your link | `public/card.png`, 1200 by 630. This one names TV Fern, so your page leaves it out until you put in your own and your address in `src/config/card.js` |
| How often headlines update | `.github/workflows/publish.yml` |

Three common changes:

- **Your town for everyone who opens it.** In `site.js`, set `HOME_ZIP = '80202'`. Your repository is public, so your ZIP code will be too. Leave it empty to be asked on each screen instead.
- **A radio station.** In `site.js`, copy a line in `STATIONS` and change it. The address must be the stream itself.
- **A color scheme.** In `colors.js`, copy a line in `BACKGROUNDS` and change the colors. It appears in Settings by itself. For one more accent color, do the same in `ACCENTS`. The tests check that the text stays readable.

## Set it up with an AI assistant

Paste the prompt in [SETUP-PROMPT.md](SETUP-PROMPT.md) into an assistant that can edit GitHub repositories, such as Claude Code. It asks what you want, edits the two config files and walks you through publishing. [AGENTS.md](AGENTS.md) tells the assistant how the code is laid out.

## Run it on your computer

This is optional. It needs [Node.js](https://nodejs.org/) 24 and [pnpm](https://pnpm.io/installation) 10.

```sh
pnpm install
pnpm news
pnpm dev
```

Run `pnpm test` before you commit. `pnpm build`, then `pnpm check`, opens the built page in your Chrome or Edge and looks at the maps. GitHub runs both before it publishes.

## Limits

- **Do not rely on it for warnings.** It can be late or wrong. Use phone alerts and a weather radio.
- Weather covers the lower 48 states.
- Headlines are often 4 to 6 hours old. The job asks to run every hour, and GitHub skips most of those.
- GitHub turns off the hourly job after 60 days without a change to the repository, and emails you first. Press **Enable workflow** in the Actions tab, or commit anything.
- Weather, sky and space data come straight from the agencies to your screen, so they see your TV's internet address and roughly which area you ask about. There are no analytics.
- Radio, video, headlines and the stock ticker belong to their owners. Keep your copy personal and noncommercial, or check their terms first.

## License

The code is under the [MIT License](LICENSE). Pictures, star data and feeds have their own terms: see [NOTICE.md](NOTICE.md) and the credits at the bottom of the Settings page.
