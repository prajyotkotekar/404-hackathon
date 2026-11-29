// Arriving through the portal: the 404 page played the transition until the vortex filled the screen, then
// navigated here. This finishes it: the vortex carries on from exactly where it was (the handoff holds the
// wall-clock start) and drains away, and this page is underneath.
//
// Loaded only when a handoff exists: the inline script in each page's <head> checks sessionStorage, covers the
// first paint in the vortex's navy (html.arriving, in site.css) and calls run(). It calls run() again when the
// browser's Back restores this page from its cache (the 404 page's Back button goes through the portal too).
import { render, canvasScale, pacer, DURATION } from './portal.js';

const KEY = 'orix-portal';
const root = document.documentElement;
const done = () => root.classList.remove('arriving');
const clean = (p) => (p || '/').replace(/\.html$/, '').replace(/\/index$/, '/').replace(/(.)\/+$/, '$1') || '/';

export function run() {
  let h = null;
  try { h = JSON.parse(sessionStorage.getItem(KEY)); sessionStorage.removeItem(KEY); } catch { h = null; }
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const t0 = h ? (Date.now() - h.start) / 1000 : Infinity;
  if (!h || reduced || clean(h.route) !== clean(location.pathname) || !(t0 < DURATION)) { done(); return; }

  document.querySelector('canvas.portal-arrive')?.remove();
  const canvas = document.createElement('canvas');
  canvas.className = 'portal-arrive';
  canvas.setAttribute('aria-hidden', 'true');
  (document.body || root).append(canvas);
  const ctx = canvas.getContext('2d');
  const look = { style: h.style, ending: h.ending, figure: h.figure };
  // carry on at the resolution the 404 page settled on, and keep adapting from there
  const pace = pacer([2.4e6, 1.7e6, 1.2e6].filter((m) => !(h.max < m)));
  const size = () => {
    const d = canvasScale(innerWidth, innerHeight, pace.max);
    const w = Math.max(1, Math.round(innerWidth * d)), hh = Math.max(1, Math.round(innerHeight * d));
    if (canvas.width !== w || canvas.height !== hh) { canvas.width = w; canvas.height = hh; }
  };
  let first = true;
  const frame = () => {
    const t = (Date.now() - h.start) / 1000;
    if (t >= DURATION) { canvas.remove(); done(); return; }
    pace.tick(performance.now());
    size();
    render(ctx, t, { ...look, W: canvas.width, H: canvas.height });
    if (first) { first = false; done(); } // the canvas has taken over from the CSS cover
    requestAnimationFrame(frame);
  };
  frame();
}
