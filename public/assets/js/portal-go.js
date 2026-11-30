// The reward's journey: after the visitor wins and the page walks them to the route it guessed, the portal
// transition plays full screen (portal.js: the tired runner stands up, sprints and dives through the gate, and
// the camera flies in after him until the vortex fills the screen). Then the browser navigates to the real
// page, and arrive.js finishes the vortex there: it drains away and the real page is underneath.
//
// The handoff is a sessionStorage entry (the route, the look, the wall-clock moment the animation started) plus a
// snapshot of the hand-off frame, so the destination carries on from exactly where this page left off. The page is
// loaded in the background while the animation plays (prerendered in Chrome, prefetched elsewhere), and we
// navigate only once the vortex covers the whole screen, so the swap is never seen.
// Any key, click or tap skips straight to the page. Reduced motion never gets here (main.js navigates directly).
import { render, canvasScale, pacer, DURATION, MARKS } from './portal.js';

export const LOOK = { style: 'hybrid', ending: 'drain', figure: 'buff' };
export const HANDOFF = 'orix-portal';
export const SHOT = 'orix-portal-shot'; // the last frame drawn here, as a JPEG: the next page's cover until its canvas runs
export const HANDOFF_AT = MARKS.veiled + 0.05; // animation time when this page navigates
// The destination's address carries ?portal, so its head script knows a load in the background is the portal's
// (and then removes it from the address bar).
const via = (route) => route + (route.includes('?') ? '&' : '?') + 'portal';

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
// (Back passes history.back). Left out, it goes to the route, and where the browser can (Chrome's speculation
// rules), that page is loaded and drawn in the background while this plays: when the vortex covers the screen the
// swap is instant, and that page already shows the vortex where this one leaves it (arrive.js prime()).
// Without that the next page took 200-300 ms to show, and its plain cover read as a blink.
export function goThrough(route, { text = {}, onStart = () => {}, navigate } = {}) {
  const target = navigate ? null : via(route);
  if (target && HTMLScriptElement.supports?.('speculationrules')) {
    const rules = document.createElement('script');
    rules.type = 'speculationrules';
    rules.textContent = JSON.stringify({ prerender: [{ source: 'list', urls: [target] }] });
    document.head.append(rules);
  } else prefetch(target || route, 'document');
  prefetch('/assets/js/arrive.js', 'script');
  prefetch('/assets/js/portal.js', 'script');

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
  let t0 = 0, raf = 0, left = false, covered = false, shot = null;
  const pace = pacer(); // fewer pixels if this machine can't keep up
  const size = () => {
    const r = canvas.getBoundingClientRect(), d = canvasScale(r.width, r.height, pace.max);
    const w = Math.max(1, Math.round(r.width * d)), h = Math.max(1, Math.round(r.height * d));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  };
  // The hand-off frame, drawn by a worker while this plays: if the next page has to load the usual way, it covers its
  // first paint with this, the very frame this page stops on, and carries on from it. No blink, no jump.
  try {
    const k = Math.min(1, 1280 / innerWidth), w = Math.max(1, Math.round(innerWidth * k)), h = Math.max(1, Math.round(innerHeight * k));
    const worker = new Worker(new URL('./portal-shot.js', import.meta.url), { type: 'module' });
    worker.onmessage = (e) => { shot = e.data; worker.terminate(); };
    worker.onerror = () => worker.terminate();
    worker.postMessage({ t: HANDOFF_AT, w, h, look: LOOK });
  } catch { /* no worker: the cover is the plain veil */ }
  // at: the animation time to carry on from on the next page (null: just go, no animation there)
  const leave = (at) => {
    if (left) return;
    left = true;
    removeEventListener('keydown', skipNow, true);
    ov.removeEventListener('pointerdown', skipNow);
    if (at !== null) {
      try {
        sessionStorage.setItem(HANDOFF, JSON.stringify({ route, start: Date.now() - at * 1000, max: pace.max, ...LOOK }));
        if (shot) sessionStorage.setItem(SHOT, JSON.stringify(shot));
      } catch { /* private mode or full: arrive without it */ }
    }
    if (navigate) navigate();
    else location.assign(at !== null && target ? target : route); // a skip goes to the plain address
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
    let t = Math.min((now - t0) / 1000, DURATION);
    const handing = !left && t >= HANDOFF_AT;
    if (handing) t = HANDOFF_AT; // the hand-off frame is exactly the one the next page starts from
    pace.tick(now);
    size();
    render(ctx, t, { ...LOOK, W: canvas.width, H: canvas.height });
    if (!covered) { covered = true; document.documentElement.classList.add('portal-on'); onStart(); } // the overlay is painted
    // Hand over once the vortex fills the screen. With the snapshot handed on, hold that frame (the next page shows
    // the same one); without it, keep the vortex turning until the next page replaces this one.
    if (handing) { leave(t); if (shot) return; }
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);
  return () => { cancelAnimationFrame(raf); ov.remove(); document.documentElement.classList.remove('portal-on'); };
}
