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
// Swing-foot height through the swing (u = 0..1), as a share of the clearance. Walking it's a simple arc;
// sprinting: an early heel kick, the knee driving through, the foot held off the road while the leg reaches
// forward (or it would overreach), then pawed down to land with no downward speed.
const RUN_KEYS = [[0, 0], [0.12, 0.55], [0.32, 1], [0.55, 0.78], [0.78, 0.36], [0.9, 0.17], [1, 0]];
function runLift(u) {
  const K = RUN_KEYS;
  let i = 0; while (i < K.length - 2 && u > K[i + 1][0]) i++;
  const [u0, h0] = K[i], [u1, h1] = K[i + 1], dU = u1 - u0;
  const tan = (j) => (j === 0 || j === K.length - 1 ? 0 : (K[j + 1][1] - K[j - 1][1]) / (K[j + 1][0] - K[j - 1][0]));
  const x = clamp((u - u0) / dU), x2 = x * x, x3 = x2 * x;
  return Math.max(0, (2 * x3 - 3 * x2 + 1) * h0 + (x3 - 2 * x2 + x) * tan(i) * dU + (-2 * x3 + 3 * x2) * h1 + (x3 - x2) * tan(i + 1) * dU);
}
const strideOf = (b) => { const g = GAIT(b); return (g.cf + g.cb) / g.beta; }; // ground covered per cycle
// at (optional): the run's foot anchors from the sim, and the hip's world x.
function gait(ph, b, at = null) {
  const g = GAIT(b), S = (g.cf + g.cb) / g.beta, mid = (g.beta * g.cf) / (g.cf + g.cb); // mid-stance: the foot right under him
  const wave = Math.cos(4 * Math.PI * (ph - mid));
  const lean = lerp(0.06, 0.24, b) + 0.012 * b * wave;
  const p = { lean, headTilt: lerp(0.02, -0.1, b) - 0.012 * b * wave, thigh: [0, 0], shin: [0, 0], upper: [0, 0], fore: [0, 0] };
  const hip = g.h0 + g.bob * wave;
  const armAmp = lerp(0.36, 0.9, b), elbow = lerp(0.3, 1.4, b);
  for (let i = 0; i < 2; i++) {
    const q = frac(ph + i * 0.5);
    let fx, fy; // the foot relative to the hip: fx forward, fy height above the road
    // between two sim steps a foot can be landing or lifting: take the anchor from whichever step has it
    const plant = at ? (Number.isNaN(at.plant[i]) ? at.plantN[i] : at.plant[i]) : NaN;
    const toe = at ? (Number.isNaN(at.plant[i]) ? at.toe[i] : at.toeN[i]) : -g.cb;
    if (q < g.beta) { fx = Number.isNaN(plant) ? g.cf - (g.cf + g.cb) * (q / g.beta) : plant - at.x; fy = g.hr * ss((q / g.beta - 0.55) / 0.45); }
    else {
      const u = (q - g.beta) / (1 - g.beta), m = -(1 - g.beta) * S, u2 = u * u, u3 = u2 * u;
      const runX = (2 * u3 - 3 * u2 + 1) * toe + (u3 - 2 * u2 + u) * m + (-2 * u3 + 3 * u2) * g.cf + (u3 - u2) * m; // Hermite: leaves and lands moving back at his speed
      // walking, the swing foot whips through and passes under him a third of the way through the swing (as the
      // other leg stands tall), then slows as it reaches for the heel strike
      const UP = 0.33, sp = 1.45 * (g.cf - toe), herm = (a, ma, c2, mc, x, dU) => { const x2 = x * x, x3 = x2 * x; return (2 * x3 - 3 * x2 + 1) * a + (x3 - 2 * x2 + x) * ma * dU + (-2 * x3 + 3 * x2) * c2 + (x3 - x2) * mc * dU; };
      const walkX = u < UP ? herm(toe, m, 0, sp, u / UP, UP) : herm(0, sp, g.cf, m, (u - UP) / (1 - UP), 1 - UP);
      fx = b >= 1 ? runX : lerp(walkX, runX, b);
      fy = g.hr * (1 - ss(u)) + g.lift * lerp(Math.sin(Math.PI * u) ** 2, runLift(u), b);                   // off the toes, soft landing
    }
    const ty = hip - fy, d = Math.min(Math.hypot(fx, ty), LEG * 0.999);
    const base = Math.atan2(fx, ty), bend = Math.acos(clamp(d / (2 * LIMB.thigh), -1, 1)); // thigh and shin are equal
    p.thigh[i] = base + bend;                                          // the knee points forward
    p.shin[i] = base - bend;
    const sw = Math.cos(2 * Math.PI * (q - 0.99));                   // arm i is furthest back as leg i reaches forward
    p.upper[i] = lean * 0.3 - armAmp * sw;
    p.fore[i] = p.upper[i] + elbow + 0.35 * b * (1 - sw) / 2;
  }
  return { p, hip };
}
// At rest: arms loose, torso upright (the legs come from the gait's stance).
const STAND = { lean: 0.02, headTilt: 0.02, thigh: [0, 0], shin: [0, 0], upper: [0.06, -0.06], fore: [0.16, 0.04] };

function blendPose(a, b, k) {
  const m = (x, y) => lerp(x, y, k);
  return {
    lean: m(a.lean, b.lean), headTilt: m(a.headTilt, b.headTilt),
    thigh: [m(a.thigh[0], b.thigh[0]), m(a.thigh[1], b.thigh[1])], shin: [m(a.shin[0], b.shin[0]), m(a.shin[1], b.shin[1])],
    upper: [m(a.upper[0], b.upper[0]), m(a.upper[1], b.upper[1])], fore: [m(a.fore[0], b.fore[0]), m(a.fore[1], b.fore[1])],
  };
}
// Diving into the portal: arms reach ahead, knees tuck.
const DIVE = { lean: 0.2, headTilt: 0.15, thigh: [1.15, 0.55], shin: [-0.45, -0.5], upper: [2.55, 2.35], fore: [2.75, 2.6] };
// ---------- the run, simulated once at load (240 steps a second), then sampled by time ----------
// The run lives in "story time". Real time maps onto it through a speed ramp: during the camera's swing
// around him, story time slows to SLOW (anime slow motion), then snaps back to full speed.
const START_X = 150, SPRINT_AT = 560, WALK = 170, RUN = 700, ACC0 = 0.35, ACC1 = 0.8, RAMP = 0.7;
const DT = 1 / 240;
const PHASE0 = 0.06; // he starts in the walk's double-support stance: one foot ahead, one behind, both down
const SIM = (() => {
  const x = [], phi = [], b = [], plant = [[], []], toe = [[], []];
  let px = START_X, pphi = PHASE0, t = 0, ramp = null;
  // Where each foot is planted (world x) while it's down, and where it left the road (relative to the hip)
  // once it's swinging. A planted foot is locked to its spot, so it can't slide even while the stride grows.
  const g0 = GAIT(0), pl = [0, 1].map((i) => { const q = frac(PHASE0 + i * 0.5); return START_X + g0.cf - ((g0.cf + g0.cb) * q) / g0.beta; }), tr = [-g0.cb, -g0.cb];
  while (t < 14) {
    let v = t < ACC0 ? 0 : t < ACC1 ? WALK * ss((t - ACC0) / (ACC1 - ACC0)) : WALK, bb = 0;
    if (ramp === null && px >= SPRINT_AT) ramp = t;
    if (ramp !== null) { bb = ss((t - ramp) / RAMP); v = lerp(WALK, RUN, bb); }
    const g = GAIT(bb), S = strideOf(bb);
    for (let i = 0; i < 2; i++) {
      const q = frac(pphi + i * 0.5), down = q < g.beta;
      // back-dated to the exact instant (the hip has moved q*S since touchdown, (q - beta)*S since lift-off)
      if (down && pl[i] === null) pl[i] = px + g.cf - q * S;                            // touchdown
      if (!down && pl[i] !== null) { tr[i] = pl[i] - px + (q - g.beta) * S; pl[i] = null; } // lift-off
      plant[i].push(pl[i] === null ? NaN : pl[i]); toe[i].push(tr[i]);
    }
    x.push(px); phi.push(pphi); b.push(bb);
    px += v * DT; pphi += (v * DT) / strideOf(bb); t += DT;
  }
  return { x, phi, b, ramp, plant, toe };
})();
function simAt(t) {
  const f = clamp(t / DT, 0, SIM.x.length - 1), i = Math.floor(f), k = f - i, j = Math.min(i + 1, SIM.x.length - 1);
  return { x: lerp(SIM.x[i], SIM.x[j], k), phi: lerp(SIM.phi[i], SIM.phi[j], k), b: lerp(SIM.b[i], SIM.b[j], k), plant: [0, 1].map((l) => SIM.plant[l][i]), plantN: [0, 1].map((l) => SIM.plant[l][j]), toe: [0, 1].map((l) => SIM.toe[l][i]), toeN: [0, 1].map((l) => SIM.toe[l][j]) };
}

// ---------- the camera move, in real time ----------
// One take: side-on while he walks; as he breaks into the sprint the camera swings round him (dipping low,
// closing in, a slight dutch tilt) and settles behind him; he runs for the portal; the camera glides to a
// stop as he leaps in.
const ORBIT = 2.3, HOLD = 1.05, SLOW = 0.38;
const T_ORB0 = SIM.ramp - 0.2, T_ORB1 = T_ORB0 + ORBIT, T_TAKE = T_ORB1 + HOLD;
const smoother = (k) => { k = clamp(k); return k * k * k * (k * (k * 6 - 15) + 10); }; // zero speed and acceleration at both ends
function rate(t) { return 1 - (1 - SLOW) * ss((t - T_ORB0 - 0.3) / 0.35) * (1 - ss((t - T_ORB0 - 1.35) / 0.6)); }
const WARP = (() => { const a = [0]; for (let i = 1; i * DT < 30; i++) a.push(a[i - 1] + DT * rate((i - 0.5) * DT)); return a; })();
function tau(t) { // real time -> story time
  if (t <= 0) return t;
  const f = t / DT, i = Math.floor(f);
  return i >= WARP.length - 1 ? WARP.at(-1) + (t - (WARP.length - 1) * DT) : lerp(WARP[i], WARP[i + 1], f - i);
}

// He starts at rest in a split stance taken from the gait itself, so the legs never blend between poses
// (that would slide the planted foot); only the arms and torso ease in from rest over the first steps.
function runner(t) {
  const st = tau(t), s = simAt(st), g = gait(s.phi, s.b, s), k = ss((st - ACC0) / 0.6);
  const up = blendPose(STAND, g.p, k), breathe = Math.sin(st * 5) * 0.6 * (1 - k);
  return { x: s.x, y: GROUND - g.hip - breathe * 0, pose: { ...g.p, lean: up.lean, headTilt: up.headTilt + breathe * 0.01, upper: up.upper, fore: up.fore }, b: s.b, phi: s.phi };
}
// Foot strikes while sprinting (story time), for the dust puffs: leg 0 lands as the phase passes a whole
// number, leg 1 half a cycle later.
const STRIKES = (() => {
  const out = [], end = tau(T_TAKE);
  for (let i = 1; i < SIM.phi.length && i * DT < end; i++) {
    const a = Math.floor(SIM.phi[i - 1] * 2), c = Math.floor(SIM.phi[i] * 2);
    if (c > a && SIM.b[i] > 0.2) out.push({ st: i * DT, x: SIM.x[i] + GAIT(SIM.b[i]).cf, side: c & 1 });
  }
  return out;
})();

// ---------- timeline ----------
const X_TAKE = runner(T_TAKE).x, V_TAKE = (runner(T_TAKE).x - runner(T_TAKE - 0.01).x) / 0.01;
const JUMP = 0.7, PX = X_TAKE + 560, PH = 250; // the portal stands across the road at PX; PH = swirl centre height
const T_ENTER = T_TAKE + JUMP;
const T_V0 = T_ENTER - 0.12, GROW = 1.0, T_VEILED = T_V0 + 0.8; // the gate's swirl grows out of it until it fills the screen
const T_BURST = T_V0 + 1.35, DISPERSE = 1.6, T_END = T_BURST + DISPERSE; // the vortex wheels ~0.8 s, then unwinds into the page
// Before all of that, a prologue: he's bent over, hands on his knees, catching his breath, then pushes up off
// his knees and stands. Internally the prologue is negative time (-PRO..0) so the rest of the timeline keeps its
// numbers; render(), probe() and MARKS take and give public time, which starts at the prologue.
const PRO = 2.2, RISE = 1.15;                  // the whole prologue; the last RISE seconds of it are the stand-up
export const DURATION = PRO + T_END + 0.05;
export const MARKS = Object.fromEntries(Object.entries({ rest: -PRO, rise: -RISE, walk: ACC0, sprint: SIM.ramp, orbit: T_ORB0, behind: T_ORB1, takeoff: T_TAKE, enter: T_ENTER, vortex: T_V0, veiled: T_VEILED, burst: T_BURST, end: T_END }).map(([k, v]) => [k, v + PRO]));

// Where the figure is and how it's posed at time t: the walk and run, then the dive into the gate.
// x and y are side-view coordinates (y down, the road at GROUND); the 3D scene lifts them into 3D.
function figureAt(t) {
  if (t < 0) return tired(t);
  if (t < T_TAKE) { const r = runner(t); return { scene: 1, x: r.x, y: r.y, pose: r.pose, rot: 0, scale: 1, alpha: 1, b: r.b }; }
  if (t < T_ENTER) {
    const u = (t - T_TAKE) / JUMP, r0 = runner(T_TAKE - 1e-4);
    // Hermite curve: leaves the road at running speed, arrives at the portal centre
    const m0 = V_TAKE * JUMP, m1 = m0 * 0.8, u2 = u * u, u3 = u2 * u;
    const x = (2 * u3 - 3 * u2 + 1) * r0.x + (u3 - 2 * u2 + u) * m0 + (-2 * u3 + 3 * u2) * PX + (u3 - u2) * m1;
    const h = lerp(GROUND - r0.y, PH - 10, ss(u)) + 120 * 4 * u * (1 - u) * ss(u / 0.18); // the push-off builds over ~0.1 s, no pop
    return {
      scene: 1, x, y: GROUND - h, pose: blendPose(r0.pose, DIVE, ss(u / 0.4)), rot: lerp(0, 1.3, ss(u)),
      scale: u < 0.55 ? 1 : lerp(1, 0.06, easeIn((u - 0.55) / 0.45)), alpha: u < 0.8 ? 1 : 1 - (u - 0.8) / 0.2 * 0.7, b: 1, clip: u > 0.5,
    };
  }
  return null; // through the gate

