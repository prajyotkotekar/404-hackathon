// Regression checks for the 404 page. Run with the server up: npm start, then npm run check.
// Screenshots of each stage go to shots/ (gitignored).
//
// 1. Fresh files. An edited CSS file must show on the very next reload, even with the service worker on.
//    (Once, a stale-while-revalidate worker plus a 1-hour max-age kept an old 404.css alive after a fix.)
// 2. Every unknown route is a real 404, with no console errors, on a laptop and a phone. The old room is gone,
//    the game draws, and nothing thin and wide sits on top of it (a neon seam once cut across the room).
// 3. Winning: finding the page opens the found dialog with the route guess and a countdown; "Stay here"
//    cancels it; left alone it takes you to the guessed page through the portal (full screen, then the vortex
//    drains away on the destination and cleans up). Any key skips it; reduced motion goes straight there.
// 4. Losing: walking into the seeker in "You hide" ends in the caught dialog.
// 5. The guide: offered once, 8 steps, each on screen with its ring; Esc closes it.
// 6. Characters: each one animates on hover inside its own tile. Hindi reaches the game's own words.
import { createRequire } from 'node:module';
const { chromium } = createRequire(new URL('../scripts/package.json', import.meta.url))('playwright');
import { writeFile, rm, mkdtemp, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const BASE = process.env.BASE || 'http://localhost:4040';
const PUBLIC = process.env.PUBLIC_DIR ? new URL('file:///' + path.resolve(process.env.PUBLIC_DIR).split(path.sep).join('/') + '/') : new URL('../public/', import.meta.url);
const SHOTS = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', 'shots');
await mkdir(SHOTS, { recursive: true });
const cached = process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'ms-playwright/chromium-1248/chrome-win64/chrome.exe');
const launchOpts = cached && existsSync(cached) ? { executablePath: cached } : {};
const failures = [];
const fail = (msg) => { failures.push(msg); console.log('  FAIL', msg); };
const pass = (msg) => console.log('  ok  ', msg);
const ok = (c, msg) => (c ? pass(msg) : fail(msg));

// ---------- 1. fresh files ----------
console.log('1. Edited files show on the next reload');
{
  const r = await fetch(BASE + '/assets/css/404.css');
  const cc = r.headers.get('cache-control') || '', etag = r.headers.get('etag');
  /no-cache|no-store/.test(cc) ? pass(`404.css Cache-Control: ${cc}`) : fail(`404.css Cache-Control is "${cc}", must be no-cache`);
  if (!etag) fail('404.css has no ETag');
  else {
    const r2 = await fetch(BASE + '/assets/css/404.css', { headers: { 'If-None-Match': etag } });
    r2.status === 304 ? pass('unchanged file revalidates as 304') : fail(`If-None-Match gave ${r2.status}, expected 304`);
  }
  const probe = new URL('__check-probe.css', PUBLIC);
  const profile = await mkdtemp(path.join(os.tmpdir(), 'orix-check-'));
  const ctx = await chromium.launchPersistentContext(profile, { ...launchOpts, viewport: { width: 1280, height: 800 } });
  try {
    await writeFile(probe, '.probe { --v: 1; }');
    const page = ctx.pages()[0] || await ctx.newPage();
    const read = () => page.evaluate(async () => (await fetch('/__check-probe.css')).text());
    await page.goto(BASE + '/check-fresh?notour');
    await page.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 15000 });
    await read();
    await writeFile(probe, '.probe { --v: 2; }');
    await page.reload();
    await page.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 15000 });
    const text = await read();
    text.includes('--v: 2') ? pass('service worker serves the edited file at once') : fail(`service worker served a stale file: ${text}`);
  } finally {
    await ctx.close();
    await rm(probe, { force: true });
    await rm(profile, { recursive: true, force: true });
  }
}

const browser = await chromium.launch(launchOpts);
async function open(route, { viewport = { width: 1440, height: 900 }, touch = false, rm: reduced = false, dpr = 1 } = {}) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: dpr, hasTouch: touch, isMobile: touch, serviceWorkers: 'block', reducedMotion: reduced ? 'reduce' : 'no-preference' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    // Chrome logs the document's own 404 status; that one is the point.
    const own = m.location().url && new URL(m.location().url).pathname === new URL(BASE + route).pathname;
    if (m.type() === 'error' && !own) errors.push(m.text());
  });
  page.on('requestfailed', (r) => { if (!/fonts\.g/.test(r.url())) errors.push('failed ' + r.url()); });
  const res = await page.goto(BASE + route, { waitUntil: 'networkidle' });
  await page.keyboard.press('Escape'); // skip the globe opening
  await page.waitForFunction(() => window.__game && !document.querySelector('#g-start').hidden, null, { timeout: 8000 }).catch(() => {});
  // The start card shows as the opening hands over; the game paints its first frame on the next animation frame
  // (under the fading opening, so nobody sees the gap). Wait for it before reading pixels.
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  return { ctx, page, errors, res };
}
const dbg = (page) => page.evaluate(() => window.__game.debug());
const shot = (page, name, sel = '#stage-wrap') => page.locator(sel).screenshot({ path: path.join(SHOTS, name + '.png') }).catch(() => {});

// ---------- 2. status, console, the game draws, the old room is gone ----------
console.log('2. Real 404, no console errors, the game draws, no line over the room');
for (const [w, h] of [[1440, 900], [390, 844]]) {
  for (const route of ['/pricng', '/abuot-us', '/blog/old-post', '/a/b/c?x=1']) {
    const sep = route.includes('?') ? '&' : '?';
    const { ctx, page, errors, res } = await open(route + sep + 'test&notour', { viewport: { width: w, height: h } });
    const tag = `${w}px ${route}`;
    const r = await page.evaluate(() => {
      const wrap = document.querySelector('#stage-wrap').getBoundingClientRect();
      const top = document.querySelector('.stage-top');
      const thin = [];
      for (const el of [top, ...top.querySelectorAll('*')]) {
        const b = el.getBoundingClientRect();
        if (el !== top && b.width >= wrap.width * 0.5 && b.height > 0 && b.height <= 6) thin.push(el.className);
        for (const p of ['::before', '::after']) {
          const s = getComputedStyle(el, p);
          if (s.content !== 'none' && s.display !== 'none' && parseFloat(s.width) >= wrap.width * 0.5 && parseFloat(s.height) > 0 && parseFloat(s.height) <= 6) thin.push(el.className + p);
        }
      }
      const cv = document.querySelector('#game'), x = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
      let lit = 0; for (let i = 0; i < x.length; i += 400) if (x[i] + x[i + 1] + x[i + 2] > 120) lit++;
      const old = document.querySelectorAll('.spot, .floor, .wall, #dark, #page-char, .hud-cam, .scratches').length;
      return { thin, lit, old, over: document.documentElement.scrollWidth > innerWidth };
    });
    const problems = [];
    if (res.status() !== 404) problems.push(`status ${res.status()}`);
    if (r.old) problems.push(`${r.old} old room elements left`);
    if (r.lit < 20) problems.push('the game canvas is blank');
    if (r.thin.length) problems.push('line over the room: ' + r.thin.join(', '));
    if (r.over) problems.push('sideways scroll');
    if (errors.length) problems.push('console: ' + errors.join(' | '));
    problems.length ? fail(`${tag}: ${problems.join('; ')}`) : pass(tag);
    if (route === '/pricng') await shot(page, `start-${w}`);
    await ctx.close();
  }
}

// ---------- 3. winning: found dialog, route guess, redirect ----------
console.log('3. Find the page: the dialog offers the guessed route and counts down');
async function findIt(page) {
  await page.click('.g-card [data-mode="seek"]');
  await page.waitForFunction(() => window.__game.phase === 'play', null, { timeout: 8000 });
  const d = await dbg(page);
  await page.evaluate((i) => window.__game.goToSpot(i, true), d.page.spot);
  await page.waitForSelector('#dlg-found[open]', { timeout: 25000 });
  await page.waitForTimeout(300);
}
{
  const { ctx, page, errors } = await open('/pricng?test&notour');
  await page.click('.g-card [data-mode="seek"]');
  await page.waitForFunction(() => window.__game.phase === 'play', null, { timeout: 8000 });
  await page.waitForTimeout(400);
  await shot(page, 'seek-play');
  await page.keyboard.down('ArrowLeft'); await page.waitForTimeout(700); await page.keyboard.up('ArrowLeft');
  const moved = await dbg(page);
  ok(moved.you.x < 900, `arrow keys walk (x ${moved.you.x | 0})`);
  await page.evaluate((i) => window.__game.goToSpot(i, true), moved.page.spot);
  await page.waitForSelector('#dlg-found[open]', { timeout: 25000 });
  await page.waitForTimeout(400);
  await shot(page, 'found-dialog', '#dlg-found');
  ok((await page.getAttribute('#take-me', 'href')) === '/pricing', 'found dialog links to the guessed route /pricing');
  ok(/\/pricing/.test(await page.textContent('#found-redirect span')), 'a countdown to /pricing is showing: ' + (await page.textContent('#found-redirect span')));
  await page.click('#found-redirect button');
  await page.waitForTimeout(1500);
  ok(new URL(page.url()).pathname === '/pricng' && /Staying/.test(await page.textContent('#found-redirect span')), '"Stay here" cancels the redirect');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  ok(!(await page.isHidden('#g-start')), 'closing the dialog brings back the start card');
  ok(!errors.length, 'no console errors (seek): ' + errors.join(' | '));
  await ctx.close();
}
// The way there is the portal: full screen until the vortex covers it, then /pricing, where the vortex drains away.
const lit = (page, sel) => page.evaluate((s) => {
  const c = document.querySelector(s); if (!c) return -1;
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0;
  for (let i = 0; i < d.length; i += 4 * 97) if (d[i] + d[i + 1] + d[i + 2] > 60) n++;
  return n;
}, sel);
