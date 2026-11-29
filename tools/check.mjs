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
{
  const { ctx, page, errors } = await open('/pricng?test&notour');
  await findIt(page);
  await page.waitForSelector('.portal-ov', { timeout: 12000 }).catch(() => {});
  await page.waitForTimeout(1500);
  const on = await page.evaluate(() => ({ cls: document.documentElement.classList.contains('portal-on'), game: getComputedStyle(document.querySelector('#game')).visibility }));
  const px = await lit(page, '.portal-ov canvas');
  await page.screenshot({ path: path.join(SHOTS, 'portal-play.png') });
  ok(on.cls && on.game === 'hidden' && px > 20, `left alone, the countdown opens the portal full screen and it draws (lit ${px}, page under it ${on.game})`);
  await page.waitForURL('**/pricing', { timeout: 20000, waitUntil: 'commit' }).catch(() => {});
  ok(new URL(page.url()).pathname === '/pricing', `then it takes you to /pricing (${new URL(page.url()).pathname})`);
  const arrived = await page.waitForSelector('.portal-arrive', { state: 'attached', timeout: 4000 }).then(() => true, () => false);
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(SHOTS, 'portal-arrive.png') });
  const gone = await page.waitForFunction(() => !document.querySelector('.portal-arrive') && !document.documentElement.classList.contains('arriving'), null, { timeout: 6000 }).then(() => true, () => false);
  const left = await page.evaluate(() => ({ handoff: sessionStorage.getItem('orix-portal'), h1: !!document.querySelector('h1') }));
  ok(arrived && gone && left.handoff === null && left.h1, `on /pricing the vortex drains away, then cleans up (arrived ${arrived}, removed ${gone}, handoff ${left.handoff})`);
  ok(!errors.length, 'no console errors (portal, both pages): ' + errors.join(' | '));
  await ctx.close();
}
{
  const { ctx, page, errors } = await open('/pricng?test&notour');
  await findIt(page);
  await page.click('#take-me');
  await page.waitForSelector('.portal-ov', { timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(800);
  const t = Date.now();
  await page.keyboard.press('Space');
  await page.waitForURL('**/pricing', { timeout: 5000 }).catch(() => {});
  const quick = Date.now() - t;
  await page.waitForTimeout(400);
  const s = await page.evaluate(() => ({ canvas: !!document.querySelector('.portal-arrive'), arriving: document.documentElement.classList.contains('arriving'), handoff: sessionStorage.getItem('orix-portal') }));
  ok(new URL(page.url()).pathname === '/pricing' && quick < 3000 && !s.canvas && !s.arriving && s.handoff === null, `"Take me" opens the portal; any key skips straight to /pricing (${quick} ms, no vortex there)`);
  ok(!errors.length, 'no console errors (portal skip): ' + errors.join(' | '));
  await ctx.close();
}
{
  const { ctx, page, errors } = await open('/pricng?test&notour', { rm: true });
  await findIt(page);
  const t = Date.now();
  await page.click('#take-me');
  await page.waitForURL('**/pricing', { timeout: 5000 }).catch(() => {});
  const quick = Date.now() - t;
  const s = await page.evaluate(() => ({ canvas: !!document.querySelector('.portal-arrive, .portal-ov'), arriving: document.documentElement.classList.contains('arriving') }));
  ok(new URL(page.url()).pathname === '/pricing' && quick < 3000 && !s.canvas && !s.arriving, `reduced motion: "Take me" goes straight to /pricing, no portal (${quick} ms)`);
  ok(!errors.length, 'no console errors (reduced motion, take me): ' + errors.join(' | '));
  await ctx.close();
}
// Every other way out to a real page goes through the portal too (no route label over the animation).
const portalTo = async (page) => {
  const up = await page.waitForSelector('.portal-ov', { timeout: 6000 }).then(() => true, () => false);
  await page.waitForTimeout(1000);
  return { up, pill: up && !!(await page.$('.portal-route, .portal-ov b')), px: up ? await lit(page, '.portal-ov canvas') : 0 };
};
{
  const { ctx, page, errors } = await open('/pricng?test&notour');
  await page.click('.ctas a.cta');
  const p = await portalTo(page);
  await page.screenshot({ path: path.join(SHOTS, 'portal-home.png') });
  ok(p.up && !p.pill && p.px > 20, 'the Home button opens the portal, with no route label over it');
  await page.waitForURL((u) => u.pathname === '/', { timeout: 20000, waitUntil: 'commit' }).catch(() => {});
  const arrived = await page.waitForSelector('.portal-arrive', { state: 'attached', timeout: 4000 }).then(() => true, () => false);
  const gone = await page.waitForFunction(() => !document.querySelector('.portal-arrive') && !document.documentElement.classList.contains('arriving'), null, { timeout: 6000 }).then(() => true, () => false);
  ok(new URL(page.url()).pathname === '/' && arrived && gone, `then it arrives home and the vortex drains away (arrived ${arrived}, removed ${gone})`);
  ok(!errors.length, 'no console errors (Home through the portal): ' + errors.join(' | '));
  await ctx.close();
}
for (const [what, sel, route] of [['the nav link About', 'header nav a[href="/about"]', '/about'], ['EXIT in the game box, mid-game', '#exit', '/'], ['a search result', null, '/blog']]) {
  const { ctx, page, errors } = await open('/pricng?test&notour');
  if (sel === '#exit') { await page.click('.g-card [data-mode="seek"]'); await page.waitForFunction(() => window.__game.phase === 'play', null, { timeout: 8000 }); }
  if (sel) await page.click(sel);
  else { await page.click('#search-link'); await page.fill('#q', 'blog'); await page.click('#results a[href="/blog"]'); }
  const p = await portalTo(page);
  await page.keyboard.press('Enter');
  await page.waitForURL((u) => u.pathname === route, { timeout: 5000 }).catch(() => {});
  ok(p.up && !p.pill && new URL(page.url()).pathname === route, `${what} opens the portal to ${route} (no route label), a key skips there`);
  ok(!errors.length, `no console errors (${what}): ` + errors.join(' | '));
  await ctx.close();
}
{
  // Back: arrive on the 404 from /pricing's broken link, press the page's Back button, land on /pricing through it.
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(BASE + '/pricing', { waitUntil: 'networkidle' });
  await page.click('a[href="/broken-link-on-purpose"]');
  await page.waitForURL('**/broken-link-on-purpose');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('#g-start').hidden || document.querySelector('.tour, .g-tour-offer'), null, { timeout: 8000 }).catch(() => {});
  await page.keyboard.press('Escape');
  await page.click('#back');
  const p = await portalTo(page);
  await page.waitForURL('**/pricing', { timeout: 20000, waitUntil: 'commit' }).catch(() => {});
  const arrived = await page.waitForSelector('.portal-arrive', { state: 'attached', timeout: 4000 }).then(() => true, () => false);
  ok(p.up && !p.pill && new URL(page.url()).pathname === '/pricing' && arrived, `Back goes through the portal to the page you came from (no route label, arrived ${arrived})`);
  await page.waitForTimeout(2500);
  await page.goBack();
  await page.waitForTimeout(1500);
  const fresh = await page.evaluate(() => ({ ov: !!document.querySelector('.portal-ov'), on: document.documentElement.classList.contains('portal-on') }));
  ok(!fresh.ov && !fresh.on, 'the browser\'s back to the 404 afterwards shows a fresh page, not a frozen vortex');
  ok(!errors.length, 'no console errors (Back): ' + errors.join(' | '));
  await ctx.close();
}
{
  const { ctx, page } = await open('/zzqqx-nothing?test&notour');
  await findIt(page);
  ok((await page.isHidden('#found-redirect')) && (await page.getAttribute('#take-me', 'href')) === '/', 'no guess: no countdown, the dialog offers Home');
  await ctx.close();
}

// ---------- 4. losing in "You hide" ----------
console.log('4. You hide: walking into the seeker ends in the caught dialog');
{
  const { ctx, page, errors } = await open('/blgo?test&notour');
  await page.click('.g-card [data-mode="hide"]');
  await page.waitForTimeout(1500);
  await shot(page, 'hide-count');
  let caught = false;
  for (let k = 0; k < 80 && !caught; k++) {
    await page.evaluate(() => { const d = window.__game.debug(); window.__game.walkTo(d.page.x, d.page.y); });
    await page.waitForTimeout(300);
    caught = await page.isVisible('#dlg-swap[open]');
  }
  await page.waitForTimeout(300);
  await shot(page, 'caught-dialog', '#dlg-swap');
  ok(caught && /Found you/.test(await page.textContent('#swap-title')), 'caught: ' + (await page.textContent('#swap-title')));
  ok(await page.isHidden('#swap-redirect'), 'losing does not redirect');
  ok(!errors.length, 'no console errors (hide): ' + errors.join(' | '));
  await ctx.close();
}

// ---------- 5. the guide ----------
console.log('5. The guide');
for (const [w, h, tag] of [[1440, 900, 'laptop'], [390, 844, 'phone']]) {
  const { ctx, page, errors } = await open('/pricng?test', { viewport: { width: w, height: h } });
  await page.waitForSelector('.tour-pop:not([hidden])', { timeout: 4000 }).catch(() => {});
  ok(!(await page.isHidden('.tour-pop')), `${tag}: first visit offers the guide`);
  await page.screenshot({ path: path.join(SHOTS, `guide-offer-${tag}.png`) });
  await page.click('#tour-next');
  let steps = 0;
  for (; steps < 12; steps++) {
    await page.waitForTimeout(900);
    const r = await page.evaluate(() => {
      const p = document.querySelector('.tour-pop').getBoundingClientRect();
      return { inView: p.left >= 0 && p.top >= 0 && p.right <= innerWidth && p.bottom <= innerHeight, ring: !document.querySelector('.tour-ring').hidden, label: document.querySelector('#tour-label').textContent, last: document.querySelector('#tour-next').textContent === 'Done' };
    });
    ok(r.inView && r.ring, `${tag}: ${r.label} on screen with its ring`);
    if (tag === 'laptop') await page.screenshot({ path: path.join(SHOTS, `guide-step${steps + 1}.png`) });
    await page.click('#tour-next');
    if (r.last) break;
  }
  ok(steps === 7 && (await page.isHidden('.tour-pop')), `${tag}: 8 steps, Done closes it`);
  await page.click('#guide-btn');
  await page.waitForTimeout(600);
  await page.keyboard.press('Escape');
  ok(await page.isHidden('.tour-pop'), `${tag}: the Guide button reopens it and Escape closes it`);
  await page.reload({ waitUntil: 'networkidle' });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(1500);
  ok(await page.isHidden('.tour-pop'), `${tag}: the offer is not repeated`);
  ok(!errors.length, `no console errors (${tag} guide): ` + errors.join(' | '));
  await ctx.close();
}

// ---------- 6. characters, language, reduced motion ----------
console.log('6. Characters, Hindi, reduced motion');
{
  const { ctx, page, errors } = await open('/pricng?test&notour', { dpr: 2 });
  await page.click('#cast summary');
  const ids = await page.$$eval('#pick-you .g-char', (bs) => bs.map((b) => b.dataset.id));
  for (const id of ids) {
    const sel = `#pick-you .g-char[data-id="${id}"]`;
    const size = (b) => { const r = b.getBoundingClientRect(); return `${r.width}x${r.height}`; };
    const before = await page.$eval(sel, size);
    await page.hover(sel);
    const r = await page.$eval(sel + ' canvas', async (cv) => {
      const x = cv.getContext('2d'); let edge = 0, changes = 0, frames = 0, last = '';
      const end = performance.now() + 1500;
      while (performance.now() < end) {
        await new Promise((res) => requestAnimationFrame(res));
        const d = x.getImageData(0, 0, cv.width, cv.height).data, W = cv.width, H = cv.height;
        for (let y = 0; y < H; y++) for (const xx of [0, W - 1]) if (d[(y * W + xx) * 4 + 3] > 8) edge++;
        for (let xx = 0; xx < W; xx++) if (d[xx * 4 + 3] > 8) edge++;
        const sig = d.filter((_, i) => i % 97 === 3).join(','); if (sig !== last) changes++; last = sig; frames++;
      }
      return { edge, changes, frames };
    });
    const after = await page.$eval(sel, size);
    ok(r.edge === 0 && before === after && r.changes > r.frames / 2, `${id} animates on hover inside its tile (edge pixels ${r.edge}, size ${before === after ? 'unchanged' : before + ' -> ' + after})`);
  }
  await page.click('#pick-you .g-char[data-id="bat"]');
  await page.screenshot({ path: path.join(SHOTS, 'panel-characters.png') });
  await page.selectOption('#lang', 'hi');
  await page.click('.g-card [data-mode="seek"]');
  await page.waitForFunction(() => window.__game.phase === 'play', null, { timeout: 8000 });
  await page.waitForTimeout(800);
  const room = await page.textContent('#g-room');
  ok(/[ऀ-ॿ]/.test(room), `Hindi room name in the game: ${room}`);
  await shot(page, 'seek-hindi');
  ok(!errors.length, 'no console errors (characters, Hindi): ' + errors.join(' | '));
  await ctx.close();
}
{
  const { ctx, page, errors } = await open('/pricng?test&notour', { rm: true });
  ok(!(await page.isHidden('#g-start')), 'reduced motion: no opening, the start card shows at once');
  await page.click('.g-card [data-mode="seek"]');
  await page.waitForFunction(() => window.__game.phase === 'play', null, { timeout: 8000 });
  ok(!errors.length, 'no console errors (reduced motion): ' + errors.join(' | '));
  await ctx.close();
}
{
  const { ctx, page, errors } = await open('/pricng?test&notour', { viewport: { width: 390, height: 844 }, touch: true, dpr: 2 });
  await page.tap('.g-card [data-mode="seek"]');
  await page.waitForFunction(() => window.__game.phase === 'play', null, { timeout: 8000 });
  await page.waitForTimeout(600);
  await shot(page, 'phone-play');
  const overlap = await page.evaluate(() => { const a = document.querySelector('#g-meter').getBoundingClientRect(), b = document.querySelector('#exit').getBoundingClientRect(); return a.right > b.left && a.bottom > b.top; });
  ok(!overlap, 'phone: the meter and EXIT do not overlap');
  ok(!errors.length, 'no console errors (phone play): ' + errors.join(' | '));
  await ctx.close();
}

// ---------- 7. the Old Computer world ----------
console.log('7. Old Computer: the look, the critical-error box, RECOVER');
{
  // The look: the card's font is loaded for the text; the big 404 is the Tilt Neon sign (only its glyphs come
  // from Google Fonts); the game room draws in its own ice-blue colours (no filter).
  const requests = [];
  const { ctx, page, errors } = await open('/pricng?test&notour');
  page.on('request', (r) => requests.push(r.url()));
  await page.reload({ waitUntil: 'networkidle' });
  await page.keyboard.press('Escape');
  const look = await page.evaluate(async () => {
    await document.fonts.load("100px 'Tilt Neon'", '404');
    return {
      font: document.fonts.check("16px 'IBM MDA'"),
      family: getComputedStyle(document.body).fontFamily,
      neon: document.fonts.check("100px 'Tilt Neon'", '404'),
      digits: getComputedStyle(document.querySelector('.digits')).fontFamily,
      filter: getComputedStyle(document.querySelector('#game')).filter,
      bg: getComputedStyle(document.documentElement).getPropertyValue('--bg').trim(),
      text: getComputedStyle(document.documentElement).getPropertyValue('--text').trim(),
    };
  });
  ok(look.font && /IBM MDA/.test(look.family), `the text-mode font is loaded and used (${look.family.split(',')[0]})`);
  ok(look.neon && /^"?Tilt Neon/.test(look.digits), `the big 404 is the Tilt Neon sign (${look.digits.split(',')[0]})`);
  const gf = requests.filter((u) => /fonts\.googleapis/.test(u));
  ok(gf.length === 1 && /family=Tilt\+Neon&text=404/.test(gf[0]), `Google Fonts: one request, Tilt Neon's 4 and 0 only (${gf.length})`);
  ok(look.bg === '#000000' && look.text === '#7cc4ff', `ice-blue phosphor on black (${look.text} on ${look.bg})`);
  ok(look.filter === 'none', `the game room draws in its own ice-blue colours (filter: ${look.filter})`);

  // Contrast: every text colour on the screen, and reverse video, measured from the page's own tokens.
  const pairs = await page.evaluate(() => {
    const v = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
    const lum = (hex) => {
      const c = hex.replace('#', '').match(/../g).map((x) => parseInt(x, 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
      return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    };
    const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
    const bg = v('--bg');
    return [['normal text', v('--text'), bg], ['intense text', v('--intense'), bg], ['dim text', v('--muted'), bg],
      ['reverse video (menu bar, buttons)', bg, v('--text')], ['focus and hover', bg, v('--intense')]].map(([n, f, b]) => [n, f, b, ratio(f, b)]);
  });
  for (const [n, f, b, r] of pairs) ok(r >= 4.5, `contrast, ${n}: ${f} on ${b} = ${r.toFixed(2)}:1 (AA needs 4.5)`);

  // RECOVER: the files that survived, the operator's note, the bad sector.
  await page.locator('#recover').scrollIntoViewIfNeeded();
  const rows = await page.$$eval('#rec-files .rec-file', (bs) => bs.map((b) => b.getAttribute('aria-label')));
  ok(rows.length === 7 && rows.some((r) => /README\.TXT/.test(r)) && /PRICNG\.HTM, the page you asked for/.test(rows.at(-1)), `DIR lists 5 pages, README and the missing file (${rows.length} rows)`);
  await page.getByRole('button', { name: /README\.TXT/ }).focus();
  await page.keyboard.press('Enter');
  const win = page.locator('#dlg-win');
  ok(await win.isVisible() && /A:\\PRICNG\.HTM/.test(await win.innerText()), "the operator's README remembers the missing file's name");
  await page.keyboard.press('Escape');
  ok(!(await win.isVisible()) && await page.evaluate(() => /README/.test(document.activeElement.getAttribute('aria-label') || '')), 'Esc closes it and focus returns to the row');
  await page.click('#rec-inspect');
  await page.waitForSelector('#dlg-win .result p', { timeout: 6000 });
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(SHOTS, 'recover-inspect.png') });
  const res = await win.innerText();
  ok(/RECOVER read \d+ of 10/.test(res) && /PRICING\.HTM/.test(res), 'inspecting sector 404 rebuilds the name and finds PRICING.HTM');
  // About a third of the bytes are lost, so look for any 3 characters in a row from what the sector held.
  const held = 'You asked for /pricng<TITLE>PRICNG.HTM';
  const runs = [...Array(held.length - 2).keys()].filter((i) => res.includes(held.slice(i, i + 3)));
  ok(runs.length >= 3, `the hex dump holds the visitor's own URL and file name (${runs.length} readable 3-letter runs)`);
  await page.keyboard.press('Escape');
  ok(!errors.length, 'no console errors (RECOVER): ' + errors.join(' | '));
  await ctx.close();
}
{
  // A nested missing path: DOS's "Path not found", then the working directory. The critical-error box's ways out
  // are on a phone's first screen and named for screen readers.
  const { ctx, page, errors } = await open('/deep/lost/page?test&notour', { viewport: { width: 360, height: 740 }, dpr: 2 });
  ok(/Path not found: A:\\DEEP\\LOST/.test(await page.textContent('#rec-path')) && !(await page.isHidden('#rec-path')), 'nested path: "Path not found: A:\\DEEP\\LOST"');
  const ways = await page.evaluate(() => [...document.querySelectorAll('.crit-way')].map((b) => {
    const r = b.getBoundingClientRect();
    const name = [...b.childNodes].filter((n) => n.nodeType === 3 || n.getAttribute('aria-hidden') !== 'true').map((n) => n.textContent).join('');
    return { name, inView: r.width > 0 && r.top >= 0 && r.bottom <= innerHeight + 260 };
  }));
  ok(ways.map((w) => w.name).join(',') === 'Home,Back,Search', `the error box offers (H)ome (B)ack (S)earch, read as ${ways.map((w) => w.name).join(', ')}`);
  ok(ways.every((w) => w.inView), 'phone 360 px: they sit just under the explanation, near the first screen');
  ok(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 0, 'phone 360 px: no sideways scroll');
  await page.screenshot({ path: path.join(SHOTS, 'phone-360-nested.png'), fullPage: true });
  ok(!errors.length, 'no console errors (nested, 360 px): ' + errors.join(' | '));
  await ctx.close();
}
{
  // No JavaScript: still a 404 that explains itself, with Home and the surviving files as plain links.
  const ctx = await browser.newContext({ javaScriptEnabled: false });
  const page = await ctx.newPage();
  const res = await page.goto(BASE + '/ghost');
  ok(res.status() === 404, 'JavaScript off: status 404');
  ok(/sector 404/.test(await page.textContent('#explain')) && await page.locator('.crit-way[href="/"]').isVisible() && await page.locator('#rec-files a').count() === 5,
    'JavaScript off: the explanation, Home, and the five surviving files as links');
  await ctx.close();
}
{
  // Reduced motion: the disk map is drawn at once and the sector reads at once.
  const { ctx, page } = await open('/pricng?test&notour', { rm: true });
  const swept = await page.$$eval('#rec-map i', (cs) => cs.every((c) => c.className === 'read' || c.className === 'bad'));
  ok(swept, 'reduced motion: the disk map is drawn at once, no sweep');
  const t0 = Date.now();
  await page.click('#rec-inspect');
  await page.waitForSelector('#dlg-win .result p', { timeout: 3000 });
  ok(Date.now() - t0 < 1500, `reduced motion: the sector reads at once (${Date.now() - t0} ms)`);
  ok(await page.evaluate(() => getComputedStyle(document.querySelector('.hiding'), '::after').animationName) === 'none', 'reduced motion: the block cursor does not blink');
  await ctx.close();
}

await browser.close();
console.log(failures.length ? `\n${failures.length} check(s) failed.` : '\nAll checks passed.');
process.exit(failures.length ? 1 : 0);
