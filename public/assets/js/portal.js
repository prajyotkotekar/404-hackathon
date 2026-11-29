// Copied from portal-demo/public/portal.js (the prototype where it was designed). Edit it there, then copy it here.
// EXCEPT one line: the thought bubble's font (look for the "prototype-3" comment) and redo it after copying.
// The portal transition: plays after a visitor says "yes, take me to the page you guessed".
//
// Scene 1: a stick figure walks along a crumbling road and breaks into a sprint; in one unbroken camera move
//          the view swings from side-on round to behind him (slow motion through the turn), he runs at the
//          portal and dives in. Scene 1 is a real 3D world projected through a moving camera.
// Finale: streaks of blue light pour out of the gate's eye into a vortex that fills the screen, then the vortex
//          unwinds and the destination page appears (three ways to unwind: see ENDINGS).
//
// Everything is a pure function of time: render(ctx, t, opts) draws frame t from scratch. Nothing
// accumulates between frames, so a slow frame can't snowball, any moment can be scrubbed to, and the
// three styles share one performance. One canvas, no libraries, no blur filters (glow is layered strokes).
//
// Motion notes
// - Walk and run follow the classic cycle (contact, down, passing, up): thighs swing from the hip, the knee
//   folds through the forward swing, the run adds a heel kick, more lean and arms bent at 90 degrees.
// - The hip height is solved so the lowest foot touches the road, which gives the natural bob for free.
// - Stride length is derived from the leg swing, so the planted foot travels back at exactly the body's
//   forward speed: no foot sliding at any speed between walk and sprint.

// ---------- helpers ----------
const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, k) => a + (b - a) * k;
const ss = (k) => { k = clamp(k); return k * k * (3 - 2 * k); };
const easeOut = (k) => 1 - (1 - clamp(k)) ** 3;
const easeIn = (k) => clamp(k) ** 3;
const easeOutBack = (k) => { k = clamp(k); const c = 1.7; return 1 + (c + 1) * (k - 1) ** 3 + c * (k - 1) ** 2; };
const easeInBack = (k) => { k = clamp(k); const c = 1.7; return (c + 1) * k ** 3 - c * k ** 2; };
const frac = (v) => v - Math.floor(v);
// Deterministic noise in [-0.5, 0.5): same inputs, same jitter, every run.
function n(a, b) {
  let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ 0x5bd1e995;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296 - 0.5;
}
const r01 = (i, s = 0) => n(i * 7 + 3, s * 13 + 11) + 0.5;

// ---------- the figure ----------
const FIG = 1.22; // overall figure size
const LIMB = Object.fromEntries(Object.entries({ thigh: 44, shin: 44, spine: 54, neck: 7, head: 15.5, upper: 33, fore: 31 }).map(([k, v]) => [k, v * FIG]));
const LEG = LIMB.thigh + LIMB.shin;
const GROUND = 640;

// Angles are measured from straight down, positive toward where the figure faces (+x). Torso lean is from
// straight up. joints() turns a pose into points around the hip.
function joints(hx, hy, p) {
  const dn = ([x, y], a, l) => [x + Math.sin(a) * l, y + Math.cos(a) * l];
  const up = ([x, y], a, l) => [x + Math.sin(a) * l, y - Math.cos(a) * l];
  const hip = [hx, hy];
  const neck = up(hip, p.lean, LIMB.spine);
  const head = up(neck, p.lean + p.headTilt, LIMB.neck + LIMB.head);
  const sh = up(hip, p.lean, LIMB.spine - 6);
  const legs = [0, 1].map((i) => { const k = dn(hip, p.thigh[i], LIMB.thigh); return [hip, k, dn(k, p.shin[i], LIMB.shin)]; });
  const arms = [0, 1].map((i) => { const e = dn(sh, p.upper[i], LIMB.upper); return [sh, e, dn(e, p.fore[i], LIMB.fore)]; });
  return { hip, neck, head, legs, arms };
}
const footDrop = (p, i) => Math.cos(p.thigh[i]) * LIMB.thigh + Math.cos(p.shin[i]) * LIMB.shin;

// ---------- the gait: feet first ----------
// Walk (b = 0) to sprint (b = 1). Each foot follows a path, and two-bone IK finds the knee:
// - stance: the foot is planted on the road while it carries him, so it never slides;
// - swing: it lifts off softly, loops back and up behind him (the sprint's heel kick), drives forward, then
//   reaches back toward the road and lands already moving backward at his speed: zero speed at touchdown,
//   so it meets the road instead of stamping on it;
// - the hips ride one smooth wave on top: highest over the planted foot when walking, lowest when the leg
//   compresses in the sprint, with a flight phase between running strides.
// Numbers are from real gaits: a foot is down ~62% of the cycle walking and ~32% sprinting; ~5 steps a
// second at full sprint; arms swing against the legs, a beat behind them, elbows bending more going forward.
// The phase is in cycles; leg 1 runs half a cycle behind leg 0.
const GAIT = (b) => ({
  beta: lerp(0.62, 0.32, b),          // share of the cycle each foot spends on the road
  cf: lerp(0.33, 0.42, b) * LEG,      // how far ahead of the hip a foot lands...
  cb: lerp(0.5, 0.42, b) * LEG,       // ...and how far behind it, it pushes off (walking: further, heel up)
  hr: lerp(0.12, 0.06, b) * LEG,      // the heel peels up through late stance (walking), the push off the toes
  h0: lerp(0.956, 0.86, b) * LEG,     // mean hip height: walking tall on a nearly straight leg; a sprinter runs lower
  bob: lerp(0.029, -0.05, b) * LEG,   // + highest over the planted foot (walk, ~5 cm), - lowest there (run)
  lift: lerp(0.12, 0.52, b) * LEG,    // swing clearance: a scuff when walking, a high heel kick sprinting
});
