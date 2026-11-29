# Insert Disk 404

A 404 page you can play. It looks like a 1986 PC running off a floppy, and the page you asked for sits on a bad sector. While it's missing, it plays hide and seek with you.

It's plain HTML, CSS and JavaScript with a small Node server. The app has no dependencies and no build step.

## Run it

You need Node.js 20 or newer.

```bash
npm start
```

Then open <http://localhost:4040/this-does-not-exist>. Nested paths such as `/deep/lost/page` work too. To use another port, run `PORT=4044 npm start`.

Every unknown path returns a real `404` status, and the real pages return `200`:

```bash
curl -I http://localhost:4040/ghost    # 404
curl -I http://localhost:4040/about    # 200
```

## What happens on the page

A cloud of dots turns into a globe, bursts across the screen and settles into "404". Any key or click skips it.

After that you get the error box, with ways to go home, go back or search, and the game under it. There are three rooms, two corridors and a hallway. You carry a light, and walls block it.

- As the seeker, you find the page in its hiding spot. Press E or tap the furniture. Hard mode lets it move once.
- As the hider, you have 45 seconds to survive after it counts to ten. It hears footsteps and checks furniture.

Win and the page guesses where you meant to go (`/pricng` becomes `/pricing`), then takes you there through a portal animation. You can cancel with "Stay here".

Further down, a disk recovery screen lists the files that survived. You can open the operator's note, look at the disk map and read the bad sector, where part of your broken URL is still visible.

There are also 8 characters, a short guide, a guestbook, and English, Hindi and Japanese text.

## Accessibility

The page is silent until you turn sound on. With reduced motion turned on, the opening, blinking and portal are skipped. It works with a keyboard only and fits a 360 px screen. The home and page links still work with JavaScript off.

## Project layout

| Path | Contents |
|---|---|
| `public/404.html` | The 404 page |
| `public/*.html` | Home, about, pricing, blog and contact |
| `public/assets/js/` | Game, globe, portal, disk recovery, guide, sound and translations |
| `public/assets/css/` | Styles for the 404 page and the other pages |
| `public/sw.js` | Offline support |
| `server.mjs` | Local server with real 404s and the guestbook API |
| `tools/` | Browser checks and a performance probe |
| `scripts/package.json` | Dependencies for the tools |

## Tests

The checks run in a real browser through Playwright. Install it once:

```bash
cd scripts
npm ci
npx playwright install chromium
cd ..
```

Start the server in one terminal, then run these in another:

```bash
npm run check    # pages, status codes, game, contrast, mobile
npm run perf     # frame pacing and memory
```

## Deploy

`vercel.json` serves the `public/` folder with clean URLs, so unknown routes get `404.html` with a 404 status. On a static host the guestbook is saved in the visitor's browser, because the shared API only exists in `server.mjs`.

GitHub Actions runs on every push and pull request to `main`. It checks the JavaScript syntax, starts the server, tests the status codes and runs the browser checks. A push to `main` also deploys to Vercel once these repository secrets are set:

- `VERCEL_TOKEN`
- `VERCEL_ORG_ID`
- `VERCEL_PROJECT_ID`

Without them the deploy step is skipped.

## Environment files and API keys

The app needs no API keys today. If you add one, keep it in `.env`, which git ignores, and commit a `.env.example` with empty values.

## Fonts

- [IBM MDA](https://int10h.org/oldschool-pc-fonts/) from The Ultimate Oldschool PC Font Pack by VileR, used unmodified under [CC BY-SA 4.0](public/assets/fonts/LICENSE-font-CC-BY-SA-4.0.txt).
- [Tilt Neon](https://fonts.google.com/specimen/Tilt+Neon) by Andy Clymer, from Google Fonts, under the [SIL Open Font License](https://openfontlicense.org).
