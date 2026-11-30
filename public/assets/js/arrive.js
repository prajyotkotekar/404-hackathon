// Arriving through the portal: the 404 page played the transition until the vortex filled the screen, then
// navigated here. This finishes it: the vortex carries on from where it was and drains away, and this page is
// underneath.
//
// Two ways in, both from the inline script in each page's <head>:
// - Chrome loads this page in the background while the portal plays (speculation rules in portal-go.js). Then
//   prime() draws the vortex as it will be at the hand-off, so the instant swap shows no change, and run() takes
//   over the moment the page is shown.
// - Otherwise (other browsers, or Chrome declined): the head script covers the first paint with the 404 page's
//   last frame (SHOT, set as --arrive-bg) and run() carries on from that frame.
// run() is also called when the browser's Back restores this page from its cache.
import { render, canvasScale, pacer, DURATION } from './portal.js';
import { LOOK, HANDOFF, SHOT, HANDOFF_AT } from './portal-go.js';

const root = document.documentElement;
const done = () => { root.classList.remove('arriving', 'arriving-shot'); root.style.removeProperty('--arrive-bg'); }; // and drop the snapshot
const clean = (p) => (p || '/').replace(/\.html$/, '').replace(/\/index$/, '/').replace(/(.)\/+$/, '$1') || '/';
const sizeTo = (canvas, max) => {
  const d = canvasScale(innerWidth, innerHeight, max);
  const w = Math.max(1, Math.round(innerWidth * d)), h = Math.max(1, Math.round(innerHeight * d));
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
};
function canvasEl() {
  let c = document.querySelector('canvas.portal-arrive');
  if (!c) {
    c = document.createElement('canvas');
    c.className = 'portal-arrive';
    c.setAttribute('aria-hidden', 'true');
    (document.body || root).append(c);
  }
  return c;
}

// While loading in the background: draw the frame the 404 page will be showing when it hands over.
export function prime() {
  const canvas = canvasEl();
  sizeTo(canvas, 2.4e6);
  render(canvas.getContext('2d'), HANDOFF_AT, { ...LOOK, W: canvas.width, H: canvas.height });
}

// primed: this page was loaded in the background for the portal and has just been shown, which only happens when
// the portal hands over. If its session storage doesn't have the handoff (yet), the moment is known anyway.
export function run(primed = false) {
  let h = null, shot = null;
  try { h = JSON.parse(sessionStorage.getItem(HANDOFF)); shot = JSON.parse(sessionStorage.getItem(SHOT)); } catch { /* none */ }
  try { sessionStorage.removeItem(HANDOFF); sessionStorage.removeItem(SHOT); } catch { /* fine */ }
  if (!h && primed) h = { route: location.pathname, start: Date.now() - (HANDOFF_AT + 0.02) * 1000, ...LOOK };
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const t0 = h ? (Date.now() - h.start) / 1000 : Infinity;
  if (!h || reduced || clean(h.route) !== clean(location.pathname) || !(t0 < DURATION)) {
    document.querySelector('canvas.portal-arrive')?.remove();
    done();
    return;
  }
  // Carry on from the last frame the visitor saw (the 404 page's, or the one drawn in the background), not from
  // the wall clock: a page that took a moment to show would otherwise skip ahead.
  const from = Math.min(t0, shot?.t > 0 ? shot.t : t0);
  const canvas = canvasEl();
  const ctx = canvas.getContext('2d');
  const look = { style: h.style, ending: h.ending, figure: h.figure };
  // carry on at the resolution the 404 page settled on, and keep adapting from there
  const pace = pacer([2.4e6, 1.7e6, 1.2e6].filter((m) => !(h.max < m)));
  let start = 0, first = true;
  const frame = (now) => {
    if (!start) start = now;
    const t = from + (now - start) / 1000;
    if (t >= DURATION) { canvas.remove(); done(); return; }
    pace.tick(now);
    sizeTo(canvas, pace.max);
    render(ctx, t, { ...look, W: canvas.width, H: canvas.height });
    if (first) { first = false; done(); } // the canvas has taken over from the CSS cover
    requestAnimationFrame(frame);
  };
  frame(performance.now());
}
