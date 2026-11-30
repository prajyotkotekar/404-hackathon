# Ready or Not

A haunted 404 page you can play. The page you were looking for isn't gone. It's hiding somewhere in a dark house, and it doesn't want to be found.

Live: <https://404-hackathon-coral.vercel.app>. Try a broken link such as <https://404-hackathon-coral.vercel.app/prie>, which is a typo for `/pricing`.

It's plain HTML, CSS and JavaScript with a small Node server. The app has no dependencies and no build step.

## The story

You typed an address and nothing lives there. That's the 404. But the page you meant is still in the house, hiding in the furniture of a dark room, and it will only come out if you find it. If you'd rather not play, the way home is right under the explanation.

## What happens on the page

1. **The opening.** Blood seeps along the top of the screen and drips down. A skull made of dots turns slowly in the dark, its eyes light up, then it bursts apart and the dots settle into "404". Any key or tap skips it.
2. **The way out.** The big 404 flickers like a red neon sign. Under the explanation are **Home**, **Back** and **Search**. When your address looks like a typo, a "Did you mean /pricing?" link appears too, so you never have to play to get where you were going.
3. **The game.** Three rooms, two corridors and a hallway. You carry a small light, and walls block it.
   - **You seek:** find the page in its hiding spot. A meter tells you how warm you are. Press E or tap the furniture. Hard mode lets the page sneak away once.
   - **You hide:** the page counts to ten, then hunts you for 45 seconds with its own light. It hears your footsteps and checks the furniture.
4. **The reward.** Win and the page guesses where you meant to go (`/prie` becomes `/pricing`), then takes you there through a portal: a runner sprints down a broken road, dives into a gate and the vortex drains away into the page. "Stay here" cancels it, and any key skips it.

Around it: red eyes that open in the dark and follow your cursor, rain with ripples, the sign's reflection on the wet floor, 8 characters to play as, a short guide, a guestbook wall, English, Hindi and Japanese, a candle mode when you go offline, and a few secrets.

## Sound

The page is silent until you press **Sound**. Then you hear rain on the roof and a low room tone. In "You hide" the music tightens as the hunter gets closer, you hear its footsteps from the side it's on, and getting caught has its own sting. Every sound is made in the browser with the Web Audio API. There are no audio files.

## 404 routing

Every path that doesn't exist returns a real `404` status, nested paths included. The real pages return `200`.

```bash
curl -I https://404-hackathon-coral.vercel.app/ghost             # 404
curl -I https://404-hackathon-coral.vercel.app/deep/lost/page    # 404
curl -I https://404-hackathon-coral.vercel.app/pricing           # 200
```

On Vercel, `vercel.json` serves the `public/` folder with clean URLs, and any unknown route gets `public/404.html` with a 404 status. Locally, `server.mjs` does the same. The page never redirects to a 200 page.

## Run it locally

You need Node.js 20 or newer.

```bash
npm start
```

Then open <http://localhost:4040/prie>. To use another port, run `PORT=4044 npm start`.

## Accessibility

- Silent by default, with a visible Sound button.
- With reduced motion turned on, the opening, the blinking, the rain and the portal are skipped, and the eyes stay still.
- Works with a keyboard only, with a visible focus mark at every stop. The game has a list of hiding spots for keyboard and screen-reader players.
- Fits a 360 px screen with no sideways scrolling.
- Home, Back and the page links still work with JavaScript off, and Back goes home when the tab has no history.

## Project layout

| Path | Contents |
|---|---|
| `public/404.html` | The 404 page |
| `public/*.html` | Home, about, pricing, blog and contact |
| `public/assets/js/` | Skull and blood opening, game, portal, route guesser, haunted effects, sound, guide, guestbook and translations |
| `public/assets/css/` | Styles for the 404 page, the haunted look and the other pages |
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
npm run check    # status codes, every page, the game, the portal, keyboard, contrast, phone, reduced motion
npm run perf     # frame rate and memory
```

## Deploy

Vercel deploys the site from this repository on every push to `main`. On a static host the guestbook is saved in the visitor's browser, because the shared API only exists in `server.mjs`.

GitHub Actions runs on every push and pull request to `main`. It checks the JavaScript syntax, starts the server, tests the status codes and runs the browser checks.

## Environment files and API keys

The app needs no API keys. If you add one, keep it in `.env`, which git ignores, and commit a `.env.example` with empty values.

## Fonts

All from Google Fonts, under the [SIL Open Font License](https://openfontlicense.org):

- [IM Fell English and IM Fell English SC](https://fonts.google.com/specimen/IM+Fell+English) by Igino Marini, for the text
- [Courier Prime](https://fonts.google.com/specimen/Courier+Prime) by Alan Dague-Greene, for the game's labels
- [Tilt Neon](https://fonts.google.com/specimen/Tilt+Neon) by Andy Clymer, for the big 404
- [Nosifer](https://fonts.google.com/specimen/Nosifer) by Typomondo, for Home, Back and Search
- [Noto Serif Devanagari](https://fonts.google.com/noto/specimen/Noto+Serif+Devanagari) and [Noto Serif JP](https://fonts.google.com/noto/specimen/Noto+Serif+JP) by Google, for Hindi and Japanese

The characters, rooms, skull, blood, portal and sounds are drawn or synthesised in code for this project.
