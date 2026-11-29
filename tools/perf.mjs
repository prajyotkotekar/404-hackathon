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
