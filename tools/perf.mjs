// Frame pacing and memory, phase by phase, on the GPU. Run with the server up: npm start, then npm run perf.
// For each phase: frames drawn, late frames (a gap over 1.5x the refresh interval), the worst gap, and how busy
// the main thread was (script, style, layout, paint all included). Then the renderer's memory.
//
// Phases: the globe opening; the mouse sweeping over the page (flashlight, hidden lines, cursor ring); the mouse
// over the game box; playing (walking with the arrow keys); the portal on the 404 page; the arrival on /.
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
const { chromium } = createRequire(new URL('../scripts/package.json', import.meta.url))('playwright');

const BASE = process.env.BASE || 'http://localhost:4040';
const W = +(process.env.W || 1440), H = +(process.env.H || 900), DPR = +(process.env.DPR || 1.5);
const cached = process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'ms-playwright/chromium-1248/chrome-win64/chrome.exe');
const browser = await chromium.launch({
  ...(cached && existsSync(cached) ? { executablePath: cached } : {}),
  args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11', '--enable-precise-memory-info'],
});
const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: DPR, serviceWorkers: 'block' });
const page = await ctx.newPage();
const cdp = await ctx.newCDPSession(page);
await cdp.send('Performance.enable');
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));

const startGaps = () => page.evaluate(() => {
  window.__gaps = []; let last = 0;
  const f = (n) => { if (last) window.__gaps.push(n - last); last = n; window.__raf = requestAnimationFrame(f); };
  window.__raf = requestAnimationFrame(f);
});
const metrics = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
const rows = [];
async function phase(name, run) {
  await startGaps();
  const m0 = await metrics(), t0 = Date.now();
  await run();
  const m1 = await metrics(), secs = (Date.now() - t0) / 1000;
  const gaps = await page.evaluate(() => { cancelAnimationFrame(window.__raf); return window.__gaps; }).catch(() => []);
  const sorted = [...gaps].sort((a, b) => a - b), med = sorted[sorted.length >> 1] || 16.7;
  const late = gaps.filter((g) => g > med * 1.5).length;
  const busy = (m1.TaskDuration - m0.TaskDuration) / secs;
  const part = (k) => (((m1[k] || 0) - (m0[k] || 0)) / secs * 1000).toFixed(0);
  rows.push({ phase: name, frames: gaps.length, fps: (gaps.length / secs).toFixed(0), late: `${late} (${(100 * late / Math.max(1, gaps.length)).toFixed(1)}%)`, worst: Math.max(0, ...gaps).toFixed(0) + 'ms', busy: (busy * 100).toFixed(0) + '%', 'script ms/s': part('ScriptDuration'), 'style ms/s': part('RecalcStyleDuration'), 'layout ms/s': part('LayoutDuration') });
}
// The renderer's private memory, the closest thing to the "Memory footprint" column in Chrome's task manager.
async function memory(label) {
  await cdp.send('HeapProfiler.collectGarbage').catch(() => {});
  const m = await metrics();
  const b = await browser.newBrowserCDPSession();
  const info = (await b.send('SystemInfo.getProcessInfo')).processInfo;
  const out = { label, jsHeap: (m.JSHeapUsedSize / 1048576).toFixed(1) + ' MB', nodes: m.Nodes };
  for (const type of ['renderer', 'GPU']) {
    const ids = info.filter((p) => p.type === type).map((p) => p.id);
    let mb = 0;
    for (const id of ids) {
      try { mb += +execFileSync('powershell', ['-NoProfile', '-Command', `(Get-Process -Id ${id}).PrivateMemorySize64`]).toString().trim() / 1048576; } catch { /* gone */ }
    }
    out[type] = mb.toFixed(0) + ' MB' + (ids.length > 1 ? ` (${ids.length} processes)` : '');
  }
  return out;
}

const route = process.env.ROUTE || '/pricng?notour';
// Visit a tiny file first. The first navigation out of a blank tab makes Chrome tear down that tab's
// compositor on the main thread (LayerTreeHost::~LayerTreeHost, 0.5 s on this laptop). That isn't the page's
// work, and depending on load timing it used to land inside the opening's measurement.
await page.goto(BASE + '/favicon.svg');
await page.waitForTimeout(1200);
await page.goto(BASE + route);
await phase('globe opening (7 s)', () => page.waitForTimeout(7000));
await page.keyboard.press('Escape');
await page.waitForFunction(() => !document.querySelector('#g-start').hidden, null, { timeout: 8000 });
await page.waitForTimeout(800);
const box = await page.locator('#stage-wrap').boundingBox();
const mem1 = await memory('after the opening');
await phase('mouse over the page (4 s)', async () => {
  for (let i = 0; i < 240; i++) { const a = i / 18; await page.mouse.move(W * 0.25 + Math.cos(a) * W * 0.18, H * 0.45 + Math.sin(a) * H * 0.3); }
});
await phase('mouse over the game box (3 s)', async () => {
  for (let i = 0; i < 180; i++) { const a = i / 15; await page.mouse.move(box.x + box.width * (0.5 + Math.cos(a) * 0.35), box.y + box.height * (0.5 + Math.sin(a) * 0.35)); }
});
await page.click('.g-card [data-mode="seek"]');
await page.waitForTimeout(3600); // count-in
await phase('playing: walking (5 s)', async () => {
  for (const k of ['ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowDown', 'ArrowLeft']) { await page.keyboard.down(k); await page.waitForTimeout(1000); await page.keyboard.up(k); }
});
const mem2 = await memory('while playing');
await page.mouse.move(10, 10);
await phase('portal on the 404 page (9.5 s)', async () => {
  await page.click('.ctas a.cta');
  await page.waitForTimeout(9500);
});
await page.waitForURL((u) => u.pathname === '/', { timeout: 15000, waitUntil: 'commit' });
await phase('arrival on / (2 s)', () => page.waitForTimeout(2000));
console.table(rows);
console.table([mem1, mem2]);
if (errors.length) console.log('errors:', errors);
await browser.close();
