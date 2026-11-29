// The reward's journey: after the visitor wins and the page walks them to the route it guessed, the portal
// transition plays full screen (portal.js: the tired runner stands up, sprints and dives through the gate, and
// the camera flies in after him until the vortex fills the screen). Then the browser navigates to the real
// page, and arrive.js finishes the vortex there: it drains away and the real page is underneath.
//
// The handoff is one sessionStorage entry: the route, the look, and the wall-clock moment the animation started,
// so the destination carries on from exactly where this page left off. The page is prefetched while the
// animation plays, and we navigate only once the vortex covers the whole screen, so the swap is never seen.
// Any key, click or tap skips straight to the page. Reduced motion never gets here (main.js navigates directly).
import { render, canvasScale, pacer, DURATION, MARKS } from './portal.js';

export const LOOK = { style: 'hybrid', ending: 'drain', figure: 'buff' };
export const HANDOFF = 'orix-portal';

function prefetch(href, as) {
  const l = document.createElement('link');
  l.rel = 'prefetch'; l.href = href; if (as) l.as = as;
  document.head.append(l);
}

// Draw a few representative frames into a small canvas nobody sees, while the page is idle: the browser compiles
// the GPU programs and the JIT warms up now, instead of in the portal's first frames.
// Returned as one step per frame, so the caller can spread them over idle moments (all five at once was a
// ~100 ms stall, and it used to land in the middle of a game).
export function warmSteps() {
  const c = document.createElement('canvas'); c.width = 480; c.height = 300;
  const ctx = c.getContext('2d');
  const steps = [MARKS.rest + 0.5, MARKS.walk + 0.5, MARKS.behind + 0.3, MARKS.enter + 0.2, MARKS.burst + 0.5]
    .map((t) => () => render(ctx, t, { ...LOOK, W: c.width, H: c.height }));
  steps.push(() => { c.width = c.height = 0; });
  return steps;
}
export function warm() { for (const s of warmSteps()) s(); }

// route: where to go. text: { skip } label already translated. onStart: called once the overlay
// covers the page (main.js stops the game there, so nothing else draws underneath). navigate: how to get there
// (Back passes history.back; the default goes to route).
export function goThrough(route, { text = {}, onStart = () => {}, navigate = () => location.assign(route) } = {}) {
  prefetch(route, 'document');
  prefetch('/assets/js/arrive.js', 'script');

  const ov = document.createElement('div');
  ov.className = 'portal-ov';
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  const skip = document.createElement('p');
  skip.className = 'portal-skip';
  skip.textContent = text.skip || 'Any key or tap skips';
  ov.append(canvas, skip);
  document.body.append(ov);

  const ctx = canvas.getContext('2d');
  let t0 = 0, raf = 0, left = false, covered = false;
  const pace = pacer(); // fewer pixels if this machine can't keep up
  const size = () => {
    const r = canvas.getBoundingClientRect(), d = canvasScale(r.width, r.height, pace.max);
    const w = Math.max(1, Math.round(r.width * d)), h = Math.max(1, Math.round(r.height * d));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  };
  // at: the animation time to carry on from on the next page (null: just go, no animation there)
  const leave = (at) => {
    if (left) return;
    left = true;
    removeEventListener('keydown', skipNow, true);
    ov.removeEventListener('pointerdown', skipNow);
    if (at !== null) {
      try { sessionStorage.setItem(HANDOFF, JSON.stringify({ route, start: Date.now() - at * 1000, max: pace.max, ...LOOK })); } catch { /* private mode: arrive without it */ }
    }
    navigate();
  };
  function skipNow(e) {
    if (e.type === 'keydown' && ['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) return;
    e.preventDefault();
    leave(null);
  }
  addEventListener('keydown', skipNow, true);
  ov.addEventListener('pointerdown', skipNow);

  const frame = (now) => {
    if (!t0) t0 = now;
    const t = Math.min((now - t0) / 1000, DURATION);
    pace.tick(now);
    size();
    render(ctx, t, { ...LOOK, W: canvas.width, H: canvas.height });
    if (!covered) { covered = true; document.documentElement.classList.add('portal-on'); onStart(); } // the overlay is painted
    // Hand over once the vortex fills the screen. Keep drawing until the next page replaces this one, so the
    // vortex keeps turning while it loads.
    if (!left && t >= MARKS.veiled + 0.05) leave(t);
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);
  return () => { cancelAnimationFrame(raf); ov.remove(); document.documentElement.classList.remove('portal-on'); };
}
