// Copied from portal-demo/public/portal.js (the prototype where it was designed). Edit it there, then copy it here.
// EXCEPT one line: the thought bubble's font (look for the "haunted-demo" comment) and redo it after copying.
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

}

// The prologue (t < 0). His feet are planted exactly where the walk starts (the first frame of runner()), and
// everything else is solved around them, so nothing slides when he stands and sets off:
// - bent over, feet nearly together: hips dropped and pushed back, knees bent (two-bone IK to the feet), torso
//   folded forward, hands braced just above the knees (IK for the arms too), panting: quick heaves of the back;
// - he lifts his head to look down the road, takes one deep breath, then pushes up off his knees: legs first,
//   the back straightens a beat later, the hands leave the knees and fall to his sides, and he steps forward
//   onto the walk's front foot (the back foot never moves);
// - the last frame is exactly the walk's first frame.
const R0 = runner(0), J0 = joints(0, 0, R0.pose), H0 = GROUND - R0.y;
const FEET0 = J0.legs.map((L) => L[2]);                 // relative to the hip, y down
function ik2(ax, ay, tx, ty, l1, l2, flip) {            // two-bone IK: [first angle, second angle], from straight down
  const d = Math.min(Math.hypot(tx - ax, ty - ay), (l1 + l2) * 0.999), base = Math.atan2(tx - ax, ty - ay);
  const a = Math.acos(clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * Math.max(d, 1e-6)), -1, 1)), u = base + flip * a;
  const ex = ax + Math.sin(u) * l1, ey = ay + Math.cos(u) * l1;
  return [u, Math.atan2(tx - ex, ty - ey)];
}
// Bent-over posture: hips sit back behind the heels, back at ~45°, so the shoulders are about over the knees and
// the arms hang nearly straight down onto them (a winded runner's rest). Rising: he presses on his thighs (hands
// sliding up them) while the hips come forward over the feet and the back rolls up; then the hands let go and
// swing to his sides, and he steps out. Hands move along a path and the arms are solved by IK, so they never
// swing through odd angles.
const HUNCH = { back: 0.18 * LEG, drop: 0.06 * LEG, lean: 0.72 }; // shoulders over the knees, arms nearly straight
const SH_LEN = LIMB.spine - 6, ARM = LIMB.upper + LIMB.fore;
const shoulderOf = (hx, hy, lean) => [hx + Math.sin(lean) * SH_LEN, hy - Math.cos(lean) * SH_LEN];
const HAND0 = J0.arms.map((A) => [A[2][0] - A[0][0], A[2][1] - A[0][1]]); // standing hands, relative to the shoulder
function tired(t) {
  const T = t + PRO;                                       // 0 .. PRO
  const s = clamp((T - (PRO - RISE)) / RISE);              // the stand-up, 0..1
  const eHip = smoother(s / 0.85), eBack = smoother((s - 0.05) / 0.9), eArm = smoother((s - 0.38) / 0.5);
  // panting, slowing down; then one deep breath just before he rises (inhale lifts the chest)
  const pant = Math.sin(2 * Math.PI * 2.1 * T) * (1 - 0.35 * clamp(T / 1.1)) * (1 - ss((T - (PRO - RISE - 0.3)) / 0.2));
  const deep = Math.sin(Math.PI * clamp((T - (PRO - RISE - 0.35)) / 0.45));
  const breath = (pant * 0.6 + deep) * (1 - eHip);
  // feet nearly together; the front one steps out to the walk's front foot once he's up
  const F0 = [FEET0[1][0] + 0.18 * LEG, FEET0[1][1]], w = smoother((s - 0.55) / 0.45);
  const feet = [[lerp(F0[0], FEET0[0][0], w), lerp(F0[1], FEET0[0][1], w) - 0.08 * LEG * Math.sin(Math.PI * w)], FEET0[1]];
  const mid = (F0[0] + FEET0[1][0]) / 2;
  const hx = lerp(mid - HUNCH.back, 0, eHip), hy = HUNCH.drop * (1 - eHip) - 1.2 * breath;
  const lean = lerp(HUNCH.lean, R0.pose.lean, eBack) - 0.05 * breath;
  const look = ss((T - 0.7) / 0.45);                       // lifts his head to look down the road
  const headTilt = lerp(lerp(0.45, -0.35, look) + 0.03 * breath, R0.pose.headTilt, eBack);
  const p = { lean, headTilt, thigh: [0, 0], shin: [0, 0], upper: [0, 0], fore: [0, 0] };
  const knees = [];
  for (let i = 0; i < 2; i++) {
    const [th, sh] = ik2(hx, hy, feet[i][0], feet[i][1], LIMB.thigh, LIMB.shin, 1); // the knee points forward
    p.thigh[i] = th; p.shin[i] = sh;
    knees.push([hx + Math.sin(th) * LIMB.thigh, hy + Math.cos(th) * LIMB.thigh]);
  }
  const [sx, sy] = shoulderOf(hx, hy, lean);
  for (let i = 0; i < 2; i++) {
    // resting: on the kneecap with the arm locked nearly straight (where a 98.5% arm lands on the line to the knee);
    // pressing up: sliding up the thigh, so the elbows give as he pushes
    const dx = knees[i][0] - sx, dy = knees[i][1] - sy, dl = Math.hypot(dx, dy), reach = Math.min(dl + 3, ARM * 0.985);
    const slide = ss(s / 0.45), ux = lerp(hx, knees[i][0], 0.68), uy = lerp(hy, knees[i][1], 0.68) - 2;
    const gx = lerp(sx + (dx / dl) * reach, ux, slide), gy = lerp(sy + (dy / dl) * reach, uy, slide);
    // then the hand travels from there to where it hangs when he stands
    const tx = lerp(gx, sx + HAND0[i][0], eArm), ty = lerp(gy, sy + HAND0[i][1], eArm);
    const [u, f] = ik2(sx, sy, tx, ty, LIMB.upper, LIMB.fore, -1); // the elbow bows back
    const k2 = ss((eArm - 0.85) / 0.15);                   // land exactly on the walk's arms
    p.upper[i] = lerp(u, R0.pose.upper[i], k2); p.fore[i] = lerp(f, R0.pose.fore[i], k2);
  }
  return { scene: 1, x: R0.x + hx, y: GROUND - H0 + hy, pose: p, rot: 0, scale: 1, alpha: 1, b: 0 };
}

// ---------- styles ----------
// sketch: black ink on paper, boiling lines, ink speed lines.
// neon:   our frontend: black-navy, ice-blue glow, white-hot cores.
// hybrid: chalk lines that boil like the sketch, on the dark page, with ice-blue neon for the magic
//         (portal, trails, sparks). The best of both.
export const STYLES = {
  sketch: { soil: ['#ece5d3', '#f6f3ea'], bg: '#f6f3ea', ink: '#141414', soft: 'rgba(20,20,20,.18)', fig: '#111', accent: '#141414', glowFig: null, glowFx: null, boil: 1.25, paper: true },
  neon: { soil: ['#0c2142', '#01040c'], bg: '#01040c', ink: '#bfe3ff', soft: 'rgba(124,196,255,.16)', fig: '#eef8ff', accent: '#7cc4ff', glowFig: '70,170,255', glowFx: '70,170,255', boil: 0, paper: false },
  hybrid: { soil: ['#101826', '#05080f'], bg: '#05080f', ink: '#e8edf3', soft: 'rgba(232,237,243,.16)', fig: '#f2f5f8', accent: '#7cc4ff', glowFig: null, glowFx: '70,170,255', boil: 1.0, paper: true },
};

// ---------- drawing primitives ----------
let BF = 0; // boil frame: lines re-jitter 12 times a second, like hand-drawn animation
let CHALK = false; // hybrid: every stroke gets a second, offset, lighter pass, like chalk
function pathOf(pts, id, amp, close, P = new Path2D()) {
  for (let k = 0; k < pts.length; k++) {
    const [x, y] = pts[k];
    const jx = amp ? n(id + k * 31, BF) * amp * 2 : 0, jy = amp ? n(id + k * 31 + 7, BF) * amp * 2 : 0;
    k ? P.lineTo(x + jx, y + jy) : P.moveTo(x + jx, y + jy);
  }
  if (close) P.closePath();
  return P;
}
// Many small marks that look alike, collected into one path per width and drawn with one stroke each (they were one
// ink() call apiece: ~110 strokes a frame for the road's cracks, ~100 for the gate's debris, each a separate path for
// the GPU). Only for widths the GPU draws as hairlines (under 2.5 px); wider marks still go through ink().
function batch() {
  const m = new Map();
  return {
    add(pts, id, amp, w, extra = '') { const k = (w < 1 ? Math.round(w * 8) / 8 : Math.round(w * 4) / 4) + '|' + extra; let P = m.get(k); if (!P) m.set(k, (P = new Path2D())); pathOf(pts, id, amp, false, P); },
    each(f) { for (const [k, P] of m) { const [w, extra] = k.split('|'); f(P, +w, extra); } },
  };
}
// Stroke P at width w (device pixels). Lines up to 1 px wide take the GPU's fast hairline path; anything wider is
// tessellated, or (for long, screen-wide paths) rasterised on the CPU, and those thin-but-not-hairline lines were
// most of the road scene's cost (measured: 39 -> 70 fps). So a line under 2.5 px is drawn as one 1 px hairline,
// or two when it should look heavier, the second nudged half a pixel: the same weight on screen, a fraction of the work.
function strokeW(ctx, P, w) {
  if (w <= 1 || w >= 2.5) { ctx.lineWidth = w; ctx.stroke(P); return; }
  ctx.lineWidth = 1; ctx.stroke(P);
  if (w >= 1.5) { ctx.translate(0.5, 0.5); ctx.stroke(P); ctx.translate(-0.5, -0.5); }
}
// Stroke a polyline. glow = "r,g,b": wide faint passes under a bright core (cheaper than shadowBlur).
// lite = one glow pass instead of two, for small, numerous marks (dashes, dust, wind).
function ink(ctx, pts, { id = 0, w = 3, color, amp = 0, glow = null, close = false, alpha = 1, fill = null, lite = false }) {
  if (alpha <= 0.01) return;
  ctx.globalAlpha = alpha;
  const P = pathOf(pts, id, amp, close);
  if (fill) { ctx.fillStyle = fill; ctx.fill(P); }
  if (glow && lite) { ctx.strokeStyle = `rgba(${glow},.24)`; strokeW(ctx, P, w * 3); }
  else if (glow) {
    ctx.strokeStyle = `rgba(${glow},.13)`; strokeW(ctx, P, w * 5);
    ctx.strokeStyle = `rgba(${glow},.3)`; strokeW(ctx, P, w * 2.4);
  }
  ctx.strokeStyle = color; strokeW(ctx, P, w);
  if (CHALK && amp && !glow && w >= 2.4) { // main strokes only; thin detail lines don't need the second pass
    ctx.globalAlpha = alpha * 0.45; strokeW(ctx, pathOf(pts, id + 5, amp * 1.6, close), w * 0.55);
  }
  ctx.globalAlpha = 1;
}
const ring = (cx, cy, rx, ry, seg = 40, rot = 0) => Array.from({ length: seg + 1 }, (_, i) => {
  const a = (i / seg) * Math.PI * 2;
  const x = Math.cos(a) * rx, y = Math.sin(a) * ry;
  return [cx + x * Math.cos(rot) - y * Math.sin(rot), cy + x * Math.sin(rot) + y * Math.cos(rot)];
});

// ---------- scene 1: a 3D world seen through a moving camera ----------
// World axes: x along the road (he runs toward +x), y up (the road surface is y = 0), z across the road
// (+z is the side the camera starts on). The figure's side-view pose is lifted into 3D: left and right
// limbs, hips and shoulders get their own depth, so he reads correctly from the side, from behind and from
// everywhere in between.
const NEAR = 12, FAR = 3400;
const D_SIDE = 1500, D_BACK = 430, H_SIDE = 115, H_BACK = 165, GLIDE = 0.5;

function camAt(t, W, H) {
  const viewW = clamp((900 * W) / H, 560, 1250);
  const a = smoother((t - T_ORB0) / ORBIT);                      // 0 = side-on, 1 = behind him
  const at = a * a;                                              // the aim stays on him through the turn, then looks down the road
  let ax = runner(Math.min(t, T_TAKE)).x;
  if (t > T_TAKE) { const d = t - T_TAKE; ax = X_TAKE + V_TAKE * GLIDE * (1 - Math.exp(-d / GLIDE)); } // glides to a stop, no jolt
  const fSide = (W * D_SIDE) / viewW, fBack = Math.max(0.71 * Math.min(W, 1.3 * H), 0.5 * H);
  const f = Math.exp(lerp(Math.log(fSide), Math.log(fBack), a)); // long lens side-on, wide lens behind
  const dist = Math.exp(lerp(Math.log(D_SIDE), Math.log(D_BACK), a));
  const phi = lerp(Math.PI / 2, 0.32 * Math.min(1, (W / H) * 1.2), a); // ends off his shoulder: him left, the portal clear
  const lead = 0.12 * viewW * (1 - a);                             // side-on he sits left of centre, facing the space
  const h = lerp(H_SIDE, H_BACK, a) - 45 * Math.sin(Math.PI * a);  // swoops low through the turn
  const hand = 0.3 + 0.7 * a;                                      // handheld drift, more once we're running with him
  let px = ax + lead - dist * Math.cos(phi) + hand * (2.2 * Math.sin(t * 1.7) + 1.2 * Math.sin(t * 3.1 + 1));
  let py = h + hand * (1.8 * Math.sin(t * 2.3 + 2) + Math.sin(t * 4.7));
  let pz = dist * Math.sin(phi) + hand * 2 * Math.sin(t * 1.3 + 4);
  if (t > T_V0) { // then flies in after him, straight at the eye, until the opening fills the screen: the opening's
    // size on screen goes ~1/distance, so the distance shrinks on the same curve the vortex grows on (see vortexAt)
    const dx = px - PX, dy = py - PH, dz = pz, d0 = Math.hypot(dx, dy, dz);
    const fill = (f * OPEN_R) / (d0 * Math.hypot(W, H) / 2 * 1.04 * 1.1); // distance ratio at which the opening fills
    const k = fill ** smoother((t - T_V0) / GROW);
    px = PX + dx * k; py = PH + dy * k; pz = dz * k;
  }
  let tx = lerp(ax + lead, ax + 1000, at), ty = lerp(lerp(H_SIDE, 105, a), 95, at);
  if (t > T_TAKE) { const g = smoother((t - T_TAKE) / 0.8); tx = lerp(tx, PX, g); ty = lerp(ty, PH, g); } // settle on the portal
  const roll = 0.045 * Math.sin(Math.PI * a) + hand * (0.005 * Math.sin(t * 1.1) + 0.003 * Math.sin(t * 2.9 + 1));
  const F = unit3(tx - px, ty - py, -pz), R = unit3(-F[2], 0, F[0]), U = [R[1] * F[2] - R[2] * F[1], R[2] * F[0] - R[0] * F[2], R[0] * F[1] - R[1] * F[0]];
  return { px, py, pz, F, R, U, f, cr: Math.cos(roll), sr: Math.sin(roll), cx: W / 2, cy: H / 2, a, ax, viewW };
}
function unit3(x, y, z) { const l = Math.hypot(x, y, z) || 1; return [x / l, y / l, z / l]; }
function camPt(c, x, y, z) {
  const dx = x - c.px, dy = y - c.py, dz = z - c.pz;
  return [dx * c.R[0] + dy * c.R[1] + dz * c.R[2], dx * c.U[0] + dy * c.U[1] + dz * c.U[2], dx * c.F[0] + dy * c.F[1] + dz * c.F[2]];
}
function scr(c, q) { const x = q[0] * c.cr - q[1] * c.sr, y = q[0] * c.sr + q[1] * c.cr; return [c.cx + (c.f * x) / q[2], c.cy - (c.f * y) / q[2]]; }
const P3 = (c, p) => { const q = camPt(c, p[0], p[1], p[2]); return q[2] > NEAR ? scr(c, q) : null; };
const ppu = (c, p) => c.f / Math.max(NEAR, camPt(c, p[0], p[1], p[2])[2]); // screen pixels per world unit at p
// A 3D polyline as screen polylines, cut at the near plane.
function lines(c, pts) {
  const runs = []; let cur = null, prev = null;
  for (const p of pts) {
    const q = camPt(c, p[0], p[1], p[2]);
    if (prev) {
      const ain = prev[2] > NEAR, bin = q[2] > NEAR;
      if (ain && bin) { if (!cur) { cur = [scr(c, prev)]; runs.push(cur); } cur.push(scr(c, q)); }
      else if (ain || bin) {
        const k = (NEAR - prev[2]) / (q[2] - prev[2]), m = [lerp(prev[0], q[0], k), lerp(prev[1], q[1], k), NEAR];
        if (ain) { if (!cur) { cur = [scr(c, prev)]; runs.push(cur); } cur.push(scr(c, m)); cur = null; }
        else { cur = [scr(c, m), scr(c, q)]; runs.push(cur); }
      } else cur = null;
    }
    prev = q;
  }
  return runs;
}
// A 3D polygon as a screen polygon, cut at the near plane.
function poly(c, pts) {
  const qs = pts.map((p) => camPt(c, p[0], p[1], p[2])), out = [];
  for (let i = 0; i < qs.length; i++) {
    const a = qs[i], b = qs[(i + 1) % qs.length], ain = a[2] > NEAR, bin = b[2] > NEAR;
    if (ain) out.push(scr(c, a));
    if (ain !== bin) { const k = (NEAR - a[2]) / (b[2] - a[2]); out.push(scr(c, [lerp(a[0], b[0], k), lerp(a[1], b[1], k), NEAR])); }
  }
  return out;
}
function fillPoly(ctx, pts, fill) {
  if (pts.length < 3) return;
  ctx.beginPath(); pts.forEach(([x, y], k) => (k ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath();
  ctx.fillStyle = fill; ctx.fill();
}
// Long lines (road edges) in chunks, each as thick as its distance allows: thinner as they recede.
function chunked(ctx, c, pts, wWorld, opts, chunk = 6) {
  for (let i = 0; i < pts.length - 1; i += chunk) {
    const seg = pts.slice(i, i + chunk + 1), z = camPt(c, ...seg[seg.length >> 1])[2];
    if (z > FAR * 1.4) continue;
    const w = clamp((wWorld * c.f) / Math.max(z, 50), 0.6, 6);
    for (const run of lines(c, seg)) ink(ctx, run, { ...opts, w, id: (opts.id || 0) + i * 3 });
  }
}

// ---- the land ----
const ASPH = 34, RW = 75;                   // the road: a broken slab 34 high and 150 wide, on an open plain
const RX0 = -900, RX1 = PX + 260;
const EDGES = [1, -1].map((side) => {
  const pts = [];
  for (let x = RX0, i = 0; x <= RX1; x += 30, i++) {
    const bite = r01(i, side > 0 ? 1 : 7) > 0.85 ? 6 + r01(i, side > 0 ? 2 : 8) * 12 : 0; // chipped edge
    pts.push([x, n(i, side > 0 ? 3 : 9) * 2, side * (RW - bite)]);
  }
  return pts;
});
const BOTTOMS = [1, -1].map((side) => EDGES[side > 0 ? 0 : 1].map(([x], i) => [x, -ASPH, side * (RW + 2 + n(i, side > 0 ? 4 : 10) * 3)]));
const CRACKS = Array.from({ length: 56 }, (_, i) => {
  const side = i % 2 ? 1 : -1, x0 = RX0 + 140 + (i * (RX1 - RX0 - 280)) / 56 + n(i, 9) * 40, pts = [[x0, 0.5, side * (RW - 2)]];
  let x = x0, z = side * (RW - 2);
  for (let k = 0; k < 3; k++) { x += n(i * 9 + k, 10) * 26; z -= side * (8 + r01(i * 5 + k, 11) * 12); pts.push([x, 0.5, z]); }
  return pts;
});
const HOLES = Array.from({ length: 16 }, (_, i) => {
  const x = RX0 + 300 + (i * (RX1 - RX0 - 500)) / 16 + n(i, 12) * 80, z = n(i, 13) * 70, r = 10 + r01(i, 14) * 13;
  return Array.from({ length: 9 }, (_, k) => { const a = (k / 9) * Math.PI * 2; return [x + Math.cos(a) * r * 1.4 * (1 + n(i * 9 + k, 15) * 0.3), 0.6, z + Math.sin(a) * r * (1 + n(i * 9 + k, 16) * 0.3)]; });
});
// stones and grass flicks scattered over the plain: they rush past and sell the speed
const STONES = Array.from({ length: 240 }, (_, i) => {
  const x = RX0 - 600 + r01(i, 40) * (RX1 - RX0 + 1400), z = (i % 2 ? 1 : -1) * (RW + 40 + r01(i, 41) ** 1.6 * 1500), r = 5 + r01(i, 42) * 12;
  return Array.from({ length: 7 }, (_, k) => { const a = (k / 7) * Math.PI * 2 + n(i, 43); return [x + Math.cos(a) * r * 1.3, -ASPH + 0.5, z + Math.sin(a) * r]; });
});
const TUFTS = Array.from({ length: 220 }, (_, i) => {
  const x = RX0 - 600 + r01(i, 44) * (RX1 - RX0 + 1400), z = (i % 2 ? -1 : 1) * (RW + 25 + r01(i, 45) ** 1.4 * 1200), h = 9 + r01(i, 46) * 12;
  return [[x - 5, -ASPH, z], [x - 7, -ASPH + h, z], [x, -ASPH, z], [x + 1, -ASPH + h * 1.2, z], [x + 5, -ASPH, z], [x + 8, -ASPH + h * 0.9, z]];
});
const PLAIN = { sketch: ['#efe9dc', '#f6f3ea'], neon: ['#071a36', '#01040c'], hybrid: ['#0e1522', '#05080f'] };
const ROADC = { sketch: ['#e7e0d0', '#dbd2bf'], neon: ['#0c2449', '#06142b'], hybrid: ['#1a2333', '#101724'] }; // top, side face

// Hills on the horizon, far enough to count as infinitely far: they turn with the camera but never slide.
const hillAt = (az) => 0.012 + 0.024 * Math.max(0, 0.5 * Math.sin(az * 3) + 0.32 * Math.sin(az * 7 + 1) + 0.18 * Math.sin(az * 13 + 2) + 0.12);
function drawLand(ctx, c, t, S, style, W, H) {
  const dark = style !== 'sketch';
  const yaw = Math.atan2(c.F[2], c.F[0]), half = Math.atan(W / 2 / c.f) + 0.35;
  const top = [], base = [];
  for (let i = 0; i <= 72; i++) {
    const az = yaw - half + (2 * half * i) / 72, e = hillAt(az);
    const far = 1e5, cp = Math.cos(e);
    const a = P3(c, [c.px + Math.cos(az) * cp * far, c.py + Math.sin(e) * far, c.pz + Math.sin(az) * cp * far]);
    const b = P3(c, [c.px + Math.cos(az) * far, c.py, c.pz + Math.sin(az) * far]);
    if (a && b) { top.push(a); base.push(b); }
  }
  if (base.length > 1 && base[0][0] > base.at(-1)[0]) { top.reverse(); base.reverse(); }
  const hy = base.length ? base[base.length >> 1][1] : H / 2;
  if (!S.paper) { // neon: a glow along the horizon
    const g = ctx.createLinearGradient(0, hy - H * 0.35, 0, hy + H * 0.15);
    g.addColorStop(0, 'rgba(70,170,255,0)'); g.addColorStop(0.7, 'rgba(70,170,255,.13)'); g.addColorStop(1, 'rgba(70,170,255,0)');
    ctx.fillStyle = g; ctx.fillRect(0, hy - H * 0.35, W, H * 0.5);
  }
  fillPoly(ctx, [...top, ...base.slice().reverse()], dark ? 'rgba(124,196,255,.04)' : 'rgba(20,20,20,.04)');
  ink(ctx, top, { id: 14000, w: 1.6, color: S.ink, amp: S.boil * 0.6, alpha: dark ? 0.32 : 0.38 });
  // the plain, from the horizon to the bottom of the frame
  const g = ctx.createLinearGradient(0, hy, 0, Math.max(hy + 1, H));
  g.addColorStop(0, PLAIN[style][1]); g.addColorStop(1, PLAIN[style][0]);
  fillPoly(ctx, [...base, [base.at(-1)[0] + W, H * 3], [base[0][0] - W, H * 3]], g);
  ink(ctx, base, { id: 0, w: 1, color: S.ink, alpha: dark ? 0.18 : 0.22 });
  // stones and tufts, fading into the distance (grouped by distance so each group is one stroke)
  const bands = [[0, 700, 0.55], [700, 1400, 0.42], [1400, 2200, 0.28], [2200, FAR, 0.15]];
  // Flat ends and mitred corners: with round ones, these screen-wide paths made the GPU spend 2-3x as long on
  // the land (measured), and the round state leaked into everything drawn after them.
  ctx.lineCap = 'butt'; ctx.lineJoin = 'miter';
  for (const [z0, z1, al] of bands) {
    const B = new Path2D();
    let any = false;
    for (const st of STONES) {
      const z = camPt(c, ...st[0])[2];
      if (z < Math.max(z0, NEAR + 30) || z >= z1) continue;
      const pts = st.map((p) => P3(c, p));
      if (pts.some((p) => !p || p[0] < -60 || p[0] > W + 60)) continue;
      pts.forEach(([x, y], k) => (k ? B.lineTo(x, y) : B.moveTo(x, y))); B.closePath(); any = true;
    }
    for (const tf of TUFTS) {
      const z = camPt(c, ...tf[0])[2];
      if (z < Math.max(z0, NEAR + 30) || z >= z1) continue;
      const pts = tf.map((p) => P3(c, p));
      if (pts.some((p) => !p || p[0] < -60 || p[0] > W + 60)) continue;
      for (let k = 0; k < 6; k += 2) { B.moveTo(...pts[k]); B.lineTo(...pts[k + 1]); } any = true;
    }
    if (!any) continue;
    ctx.globalAlpha = al; ctx.strokeStyle = S.ink; strokeW(ctx, B, clamp((1.6 * c.f) / ((z0 + Math.min(z1, 2600)) / 2 + 200), 0.7, 2.2));
  }
  ctx.globalAlpha = 1;
  // the road slab: side faces that face the camera, then the top
  const [eR, eL] = EDGES, [bR, bL] = BOTTOMS;
  if (c.pz > RW) fillPoly(ctx, poly(c, [...eR, ...bR.slice().reverse()]), ROADC[style][1]);
  if (c.pz < -RW) fillPoly(ctx, poly(c, [...eL, ...bL.slice().reverse()]), ROADC[style][1]);
  fillPoly(ctx, poly(c, [...eR, ...eL.slice().reverse()]), ROADC[style][0]);
  if (c.pz > RW) chunked(ctx, c, bR, 1.8, { id: 5100, color: S.ink, amp: S.boil * 0.6, alpha: 0.55 });
  if (c.pz < -RW) chunked(ctx, c, bL, 1.8, { id: 5150, color: S.ink, amp: S.boil * 0.6, alpha: 0.55 });
  HOLES.forEach((h, i) => { const sp = poly(c, h); if (sp.length > 2) ink(ctx, sp, { id: 5600 + i * 30, w: clamp(1.6 * ppu(c, h[0]), 0.6, 3), color: S.ink, amp: S.boil * 0.6, alpha: 0.7, close: true, fill: PLAIN[style][0] }); });
  const cracks = batch();
  CRACKS.forEach((cr, i) => {
    const z = camPt(c, ...cr[0])[2];
    if (z <= NEAR || z >= FAR) return;
    const w = clamp(1.4 * ppu(c, cr[0]), 0.5, 3);
    for (const run of lines(c, cr)) {
      if (w < 2.5) cracks.add(run, 6000 + i * 40, S.boil * 0.5, w);
      else ink(ctx, run, { id: 6000 + i * 40, w, color: S.ink, amp: S.boil * 0.5, alpha: 0.6 });
    }
  });
  ctx.globalAlpha = 0.6; ctx.strokeStyle = S.ink; cracks.each((P, w) => strokeW(ctx, P, w)); ctx.globalAlpha = 1;
  // the edges: the lines that glow in neon
  for (const [e, id] of [[eR, 5000], [eL, 5050]]) chunked(ctx, c, e, 3, { id, color: S.ink, amp: S.boil, glow: S.glowFx && !S.paper ? S.glowFx : null, lite: true });
}

// ---- the portal: a dark gate standing across the road (the plane x = PX) ----
// A jagged stone arch twice his height around a void: black at the heart, thin spiral arms turning into a
// faint eye, a cold electric rim that beats like a heart, lightning crawling round the rim, debris pulled in
// from outside, and cracks in the road at its feet. It should look like it could swallow him.
const OPEN_R = 140;                          // the round heart of the opening, where the vortex starts
const PW = 360, PHT = 520;                   // frame width and height (he's ~210 tall)
const OPEN_W = 290, OPEN_H = 470;            // the opening
function archLine(w, h, lift, jag, seed, n0 = 22) {
  const r = w / 2, pts = [];
  const push = (z, y, i) => pts.push([PX, y + (jag ? n(i, seed) * jag : 0), z + (jag ? n(i, seed + 1) * jag : 0)]);
  push(-r, lift, 0);
  for (let i = 1; i <= 6; i++) push(-r, lift + ((h - r) * i) / 6, i);
  for (let i = 0; i <= n0; i++) { const a = Math.PI + (i / n0) * Math.PI; push(Math.cos(a) * r, lift + h - r - Math.sin(a) * r * 0.95, 10 + i); }
  for (let i = 5; i >= 0; i--) push(r, lift + ((h - r) * i) / 6, 40 + i);
  return pts;
}
const FRAME_OUT = archLine(PW, PHT + ASPH, -ASPH, 9, 70), FRAME_IN = archLine(OPEN_W, OPEN_H, 6, 4, 72); // pillars go down to the plain
const ARCH_IN = archLine(OPEN_W, OPEN_H, 6, 0, 0); // smooth opening, for the clip and the rim
// Is the world point [PX, y, z] inside the opening (ARCH_IN: straight sides up to the spring of the arch, then a
// half-ellipse 0.95 as tall as it is wide)? Pulled in by the arms' half width, so they end just inside the rim.
const SPRING = 6 + OPEN_H - OPEN_W / 2;
function inOpening([, y, z]) {
  const r = OPEN_W / 2 - 3;
  if (Math.abs(z) > r || y < 9) return false;
  if (y <= SPRING) return true;
  const dy = (y - SPRING) / (0.95 * r), dz = z / r;
  return dy * dy + dz * dz < 1;
}
// cracks across the stone (inner edge to outer edge), and in the road at its feet
const FRAME_CRACKS = Array.from({ length: 9 }, (_, i) => {
  const k = Math.round(3 + (i / 8) * (FRAME_IN.length - 7)), a = FRAME_IN[k], b = FRAME_OUT[Math.min(FRAME_OUT.length - 1, Math.round((k / FRAME_IN.length) * FRAME_OUT.length))];
  return [a, ...[0.35, 0.7].map((u, j) => [PX, lerp(a[1], b[1], u) + n(i * 3 + j, 74) * 10, lerp(a[2], b[2], u) + n(i * 3 + j, 75) * 10]), b];
});
const ROAD_CRACKS = Array.from({ length: 9 }, (_, i) => {
  const z0 = -OPEN_W / 2 + 10 + (i / 8) * (OPEN_W - 20), pts = [[PX - 2, 0.7, z0]];
  let x = PX - 2, z = z0;
  for (let k = 0; k < 4; k++) { x -= 22 + r01(i * 7 + k, 76) * 30; z += n(i * 7 + k, 77) * 26; pts.push([x, 0.7, z]); }
  return pts;
});
// jagged stone teeth jutting from the crown of the arch
const SHARDS = Array.from({ length: 9 }, (_, i) => {
  const a = Math.PI * (0.12 + (i / 8) * 0.76), r = PW / 2 + 2, cy = PHT - PW / 2, len = 34 + r01(i, 78) * 50, half = 0.07 + r01(i, 79) * 0.05;
  const pt = (ang, rr) => [PX, cy + Math.sin(ang) * rr * 0.95, Math.cos(ang) * rr];
  return [pt(a - half, r - 6), pt(a + n(i, 83) * 0.08, r + len), pt(a + half, r - 6)];
});
const STONE = { sketch: '#f6f3ea', neon: '#050b17', hybrid: '#0a0e16' };
const VOID = { sketch: ['#050505', '#1a1a1a'], neon: ['#000000', '#03102a'], hybrid: ['#000000', '#07101e'] };
// a heartbeat: two quick beats, then a pause
function beat(ts) { const m = frac(ts / 1.15) * 1.15; return Math.exp(-m / 0.09) + 0.65 * (m > 0.24 ? Math.exp(-(m - 0.24) / 0.09) : 0); }
const scaleAbout = (k) => ([x, y, z]) => [x, PH + (y - PH) * k, z * k];

function drawPortal(ctx, c, ts, S, style, k, surge, hand = 0) {
  if (k <= 0.001 || camPt(c, PX, PH, 0)[2] < NEAR) return;
  const sc = scaleAbout(k), pu = ppu(c, [PX, PH, 0]) * k, amp = S.boil, dark = style !== 'sketch';
  // Line weight stays drawn-looking when the camera flies in (like anime line art), and huge strokes would cost a lot
  const lw = Math.min(pu, 2.2 * c.cx / 640);
  // hand: 0..1, how far the vortex has taken over. Its swirl replaces the gate's arms, and once the camera is close
  // the frame (rushing past by then) drops its glow and chalk passes: up close every stroke spans the whole screen,
  // and the extra passes were what made the fly-through stutter.
  const near = hand >= 1 && pu > 2 * c.cx / 640, GF = near ? null : S.glowFx, chalk0 = CHALK;
  // Once the gate is big on screen (the run-up and the dive), its long glowing lines get one glow pass instead of
  // two: those passes are strokes 2.4x and 5x the line's width, and up close they were the gate's main cost.
  const big = pu > 1.1 * c.cx / 640;
  // ...and its small marks (cracks, shards, debris) glow only from afar, and the chalk's second pass is dropped: up
  // close each of them is a wide stroke, and there are dozens.
  const GS = big ? null : GF;
  if (big) CHALK = false;
  if (near) CHALK = false;
  const pulse = beat(ts), hot = Math.min(1, 0.55 + 0.45 * pulse + surge);
  const rimRGB = S.glowFx || '124,196,255', col = S.glowFx ? S.accent : S.ink;
  const L = (pts) => lines(c, pts.map(sc)), Pg = (pts) => poly(c, pts.map(sc)), Pt = (p) => P3(c, sc(p));
  if (dark) { // a cold halo bleeding round the gate
    const [hx, hy] = Pt([PX, PH + 40, 0]) || [0, 0], hg = ctx.createRadialGradient(hx, hy, 120 * pu, hx, hy, 460 * pu);
    hg.addColorStop(0, `rgba(${rimRGB},${0.1 * hot})`); hg.addColorStop(1, `rgba(${rimRGB},0)`);
    ctx.fillStyle = hg; ctx.fillRect(hx - 470 * pu, hy - 470 * pu, 940 * pu, 940 * pu);
  }
  // cold light spilled on the road in front of it
  if (dark) {
    const spill = poly(c, ring(PX - 150, 0, 260, OPEN_W * 0.75, 24).map(([x, z]) => [Math.min(x, PX), 0.4, z]).map(sc));
    const [gx, gy] = Pt([PX - 60, 0, 0]) || [0, 0];
    const g = ctx.createRadialGradient(gx, gy, 0, gx, gy, 330 * pu);
    g.addColorStop(0, `rgba(${rimRGB},${0.16 * hot})`); g.addColorStop(1, `rgba(${rimRGB},0)`);
    fillPoly(ctx, spill, g);
  }
  for (const [i, cr] of ROAD_CRACKS.entries()) for (const run of L(cr)) ink(ctx, run, { id: 7800 + i * 20, w: 1.8 * lw, color: dark ? S.accent : S.ink, amp: amp * 0.5, alpha: dark ? 0.35 + 0.5 * pulse : 0.7, glow: GS, lite: true });
  // the void
  const inner = Pg(ARCH_IN), [vx, vy] = Pt([PX, PH, 0]);
  const vg = ctx.createRadialGradient(vx, vy, 0, vx, vy, 260 * pu);
  vg.addColorStop(0, VOID[style][0]); vg.addColorStop(0.6, VOID[style][0]); vg.addColorStop(1, VOID[style][1]);
  fillPoly(ctx, inner, vg);
  const armCol = dark ? S.accent : '#f6f3ea';
  if (hand < 1) {
  // spiral arms turning inward, and the eye. Each arm starts where it enters the opening (found exactly), rather
  // than being clipped to it: a clip to the arch made the GPU mask every stroke under it (measured: 60 -> 67 fps).
  const spin = ts * (0.9 + surge * 3);
  const armPt = (a, j) => { const r = 300 * (1 - j / 34) ** 1.4 + 6, th = spin + (a * Math.PI) / 3 + 2.6 * Math.log(300 / r); return [PX, PH + Math.sin(th) * r, Math.cos(th) * r * 0.9]; };
  for (let a = 0; a < 6; a++) {
    let j0 = 0; while (j0 < 34 && !inOpening(armPt(a, j0))) j0++;
    if (j0 >= 34) continue;
    let lo = j0 - 1, hi = j0; // the arm crosses the rim between j0 - 1 and j0
    if (j0 > 0) for (let b = 0; b < 8; b++) { const m = (lo + hi) / 2; if (inOpening(armPt(a, m))) hi = m; else lo = m; }
    const pts = [armPt(a, hi)];
    for (let j = j0 + (hi === j0 ? 1 : 0); j <= 34; j++) pts.push(armPt(a, j));
    for (const run of L(pts)) ink(ctx, run, { id: 7900 + a * 50, w: (a % 2 ? 1.4 : 2.4) * lw, color: armCol, amp: amp * 0.6, alpha: (a % 2 ? 0.22 : 0.4) * (0.7 + 0.3 * hot) * (1 - hand), glow: a % 2 ? null : GF, lite: true });
  }
  const eyeR = (10 + 5 * pulse) * pu, [ex, ey] = Pt([PX, PH, 0]);
  ink(ctx, ring(ex, ey, eyeR, eyeR, 20), { id: 0, w: 1.6 * lw, color: armCol, alpha: (0.5 + 0.5 * pulse) * (1 - hand), glow: GF, lite: true });
  }
  // the stone frame
  const frame = Pg([...FRAME_OUT, ...FRAME_IN.slice().reverse()]);
  for (const [i, sh] of SHARDS.entries()) ink(ctx, Pg(sh), { id: 8700 + i * 9, w: 2.4 * lw, color: S.ink, amp, close: true, fill: STONE[style], glow: GS && !S.paper ? GS : null, lite: true });
  fillPoly(ctx, frame, STONE[style]);
  if (!dark) { // ink hatching on the stone
    ctx.save(); ctx.beginPath(); frame.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath(); ctx.clip();
    ctx.globalAlpha = 0.35; ctx.strokeStyle = S.ink; ctx.lineWidth = Math.max(0.8, 1.2 * lw); ctx.beginPath();
    for (let i = 0; i < 46; i++) { const y = (i / 46) * (PHT + 20), a = Pt([PX, y, -PW / 2 - 10]), b = Pt([PX, y + 40, PW / 2 + 10]); if (a && b) { ctx.moveTo(...a); ctx.lineTo(...b); } }
    ctx.stroke(); ctx.globalAlpha = 1; ctx.restore();
  }
  for (const run of L(FRAME_OUT)) ink(ctx, run, { id: 8200, w: 4 * lw, color: S.ink, amp, glow: GF && !S.paper ? GF : null, lite: big });
  for (const run of L(FRAME_IN)) ink(ctx, run, { id: 8400, w: 2.4 * lw, color: S.ink, amp, alpha: 0.85 });
  for (const [i, cr] of FRAME_CRACKS.entries()) for (const run of L(cr)) ink(ctx, run, { id: 8500 + i * 20, w: 1.6 * lw, color: dark ? S.accent : S.ink, amp: amp * 0.6, alpha: dark ? 0.3 + 0.6 * pulse : 0.75, glow: GS, lite: true });
  // debris sucked in from outside the frame: specks spiralling down into the eye, faster as they fall
  // (grouped by brightness into a few strokes: see batch())
  const debris = batch(), dw = 1.6 * lw;
  for (let i = 0; i < (hand < 1 ? 34 : 0); i++) {
    const life = frac(ts * (0.35 + r01(i, 80) * 0.25 + surge * 0.6) + r01(i, 81)), r = 320 * (1 - life) ** 1.6 + 4;
    const th = r01(i, 82) * 6.28 + 3.2 / (r / 120 + 0.25), dth = 0.06 + 0.25 * life;
    const p = Pt([PX, PH + Math.sin(th) * r, Math.cos(th) * r * 0.9]), q = Pt([PX, PH + Math.sin(th - dth) * (r + 14), Math.cos(th - dth) * (r + 14) * 0.9]);
    const al = Math.sin(life * Math.PI) * 0.7 * (1 - hand);
    if (!p || !q || al <= 0.01) continue;
    if (dw < 2.5) debris.add([p, q], 0, 0, dw, Math.round(al * 10) / 10);
    else ink(ctx, [p, q], { id: 0, w: dw, color: armCol, alpha: al, glow: GS, lite: true });
  }
  debris.each((P, w, al) => {
    ctx.globalAlpha = +al;
    if (GS) { ctx.strokeStyle = `rgba(${GS},.24)`; strokeW(ctx, P, w * 3); }
    ctx.strokeStyle = armCol; strokeW(ctx, P, w);
  });
  ctx.globalAlpha = 1;
  // the rim: a cold electric edge that beats
  for (const run of L(ARCH_IN)) ink(ctx, run, { id: 0, w: (1.6 + 1.4 * hot) * lw, color: dark ? '#eaf6ff' : S.ink, glow: dark && !near ? rimRGB : null, lite: big, alpha: dark ? 0.55 + 0.45 * hot : 0.9 });
  // lightning crawling round the rim: a fresh bolt every 0.3 s, flickering at 12 fps
  for (let s = 0; s < 2; s++) {
    const win = Math.floor(ts / 0.3 + s * 0.5), life = frac(ts / 0.3 + s * 0.5);
    if (r01(win, 90 + s) > 0.62 + surge * 0.35 || life > 0.45) continue;
    const a0 = Math.floor(r01(win, 92 + s) * (ARCH_IN.length - 6)), span = 3 + Math.floor(r01(win, 94 + s) * 4), bolt = [];
    for (let j = 0; j <= span * 2; j++) {
      const t0 = a0 + j / 2, i0 = Math.floor(t0), f = t0 - i0, A = ARCH_IN[i0], B = ARCH_IN[Math.min(i0 + 1, ARCH_IN.length - 1)];
      const off = j === 0 || j === span * 2 ? 0 : n(j * 17 + win, BF) * 26;
      bolt.push([PX, lerp(A[1], B[1], f) + off, lerp(A[2], B[2], f) + off * 0.6]);
    }
    for (const run of L(bolt)) ink(ctx, run, { id: 0, w: 1.8 * lw, color: dark ? '#ffffff' : S.ink, glow: dark && !near ? rimRGB : null, lite: big, alpha: 1 - life / 0.45 });
  }
  // the threshold under the opening, and footing stones: the gate stands on the ground
  ink(ctx, Pg([[PX, -ASPH, -OPEN_W / 2], [PX, 6, -OPEN_W / 2], [PX, 6, OPEN_W / 2], [PX, -ASPH, OPEN_W / 2]]), { id: 8050, w: 2 * lw, color: S.ink, amp, close: true, fill: STONE[style], alpha: 0.95 });
  for (const sz of [-(PW + OPEN_W) / 4, (PW + OPEN_W) / 4]) ink(ctx, Pg([[PX, -ASPH, sz - 40], [PX, -ASPH + 26, sz - 32], [PX, -ASPH + 26, sz + 32], [PX, -ASPH, sz + 40]]), { id: 8100 + Math.round(sz), w: 3 * lw, color: S.ink, amp, close: true, fill: STONE[style] });
  CHALK = chalk0;
}

// ---- the runner in 3D ----
const HIPZ = 8, SHZ = 15;
// ---- figures with a body: white, muscled builds on the same skeleton ----
// Each limb segment is a capsule whose radius follows a profile along it (swelling for the muscle, tapering into
// the joint), so knees, elbows, wrists and ankles stay slim and read as proper joints. A whole limb (thigh, shin,
// foot) is one path: stroked with a dark outline, then filled white, so it reads as one smooth limb while
// overlapping limbs stay separate. Parts are depth-sorted like the stick figure, so it works from any camera angle.
// Profiles are [u, radius] keys in world units (the thigh is 54 long, the head's radius 19).
export const FIGURES = ['classic', 'lean', 'buff', 'brute', 'mannequin', 'comic'];
// Profiles are [u, radius] keys in world units (the thigh is 54 long, the head's radius 19). A limb can have one
// profile, or { f, b }: the front and back of it, since muscle is lopsided (quads, biceps and pecs bulge in front;
// hamstrings, calves, triceps and lats behind). Seen side-on the bulges sit on their own side; from behind, where
// front and back face away from the camera, they blend to the average.
const BUILDS = {
  lean: {
    thigh: { f: [[0, 7.5], [0.35, 9], [0.85, 5.6], [1, 4.6]], b: [[0, 7.5], [0.5, 8], [1, 4.6]] },
    shin: { f: [[0, 4.8], [0.5, 4.2], [1, 2.8]], b: [[0, 5.2], [0.28, 7.2], [0.65, 4.2], [1, 2.8]] },
    upper: { f: [[0, 5], [0.55, 5.8], [1, 3.5]], b: [[0, 5], [0.38, 5.4], [1, 3.5]] },
    fore: { f: [[0, 4], [0.3, 4.4], [1, 2.6]], b: [[0, 4.2], [0.22, 5], [1, 2.6]] },
    torso: { f: [[0, 7.5], [0.35, 6.5], [0.78, 10], [1, 7]], b: [[0, 8.5], [0.35, 7.5], [0.68, 9.5], [1, 7.5]] },
    neck: 3.6, shoulders: 6, pelvis: 7, head: 1, hand: 3.4, foot: [13, 3], delt: 6.2, hipZ: 8.5,
    body: { w: [[-0.24, 2.5], [-0.16, 6.5], [-0.06, 9.5], [0.03, 10], [0.3, 8.5], [0.72, 12.5], [0.87, 13.2], [0.95, 10.5], [1, 4.5]], f: [[-0.24, 2], [-0.14, 4], [0, 6], [0.4, 5.5], [0.78, 8.5], [1, 4]], b: [[-0.24, 2], [-0.13, 6], [0.03, 8], [0.3, 6], [0.68, 7.5], [1, 4]] } },
  buff: {
    thigh: { f: [[0, 10], [0.36, 13.5], [0.86, 8], [1, 6]], b: [[0, 10.5], [0.5, 11.5], [1, 6]] },
    shin: { f: [[0, 6], [0.5, 5.4], [1, 3.6]], b: [[0, 6.8], [0.26, 10.5], [0.62, 6.2], [1, 3.6]] },
    upper: { f: [[0, 8.6], [0.56, 10.6], [1, 5.2]], b: [[0, 8.6], [0.36, 9.6], [1, 5.2]] },
    fore: { f: [[0, 6.6], [0.25, 7.6], [1, 3.8]], b: [[0, 7], [0.2, 8.8], [1, 3.8]] },
    torso: { f: [[0, 9], [0.3, 7.5], [0.5, 8.5], [0.78, 17], [1, 9.5]], b: [[0, 10.5], [0.32, 9], [0.66, 14.5], [1, 10.5]] },
    neck: 6.8, shoulders: 10, pelvis: 9, head: 0.9, hand: 5, foot: [13, 3.8], delt: 11, hipZ: 10,
    body: { w: [[-0.24, 3], [-0.17, 8], [-0.08, 11.5], [0.02, 12.5], [0.28, 10.5], [0.48, 12], [0.74, 17], [0.86, 18], [0.93, 15.5], [0.97, 11], [1, 7]], f: [[-0.24, 2], [-0.15, 5], [0, 7], [0.32, 7], [0.52, 8], [0.78, 12.5], [0.93, 9], [1, 6]], b: [[-0.24, 2.5], [-0.14, 7.5], [0.02, 10.5], [0.22, 8], [0.42, 7.5], [0.68, 10.5], [0.9, 9], [1, 6]] } },
  brute: {
    thigh: { f: [[0, 11.5], [0.4, 14.5], [0.86, 9], [1, 7.5]], b: [[0, 12], [0.5, 13], [1, 7.5]] },
    shin: { f: [[0, 7.5], [0.5, 7], [1, 5]], b: [[0, 8], [0.3, 12], [0.65, 8], [1, 5]] },
    upper: { f: [[0, 10], [0.55, 12], [1, 7]], b: [[0, 10], [0.4, 11], [1, 7]] },
    fore: { f: [[0, 8.5], [0.3, 11], [1, 6]], b: [[0, 9], [0.28, 12], [1, 6]] },
    torso: { f: [[0, 11], [0.3, 11], [0.55, 12], [0.78, 17], [1, 12]], b: [[0, 12.5], [0.35, 12], [0.68, 17], [1, 13.5]] },
    neck: 10, shoulders: 13, pelvis: 11, head: 0.8, hand: 7.5, foot: [14, 4.6], delt: 13.5, hipZ: 11,
    body: { w: [[-0.24, 4], [-0.16, 10], [-0.06, 13.5], [0.03, 14], [0.3, 14], [0.55, 15], [0.76, 19.5], [0.87, 20], [0.94, 17.5], [0.98, 13], [1, 10]], f: [[-0.24, 3], [-0.14, 6], [0, 9], [0.32, 11], [0.55, 11], [0.8, 14], [1, 9]], b: [[-0.24, 3], [-0.13, 8.5], [0.03, 12], [0.3, 10], [0.66, 13.5], [0.9, 12], [1, 9]] } },
  mannequin: { thigh: [[0, 7], [0.3, 7.6], [1, 5]], shin: [[0, 5], [0.3, 5.6], [1, 3.6]], upper: [[0, 5], [0.5, 5.3], [1, 4]], fore: [[0, 4.2], [0.5, 4.5], [1, 3.2]],
    torso: [[0, 9], [0.3, 7], [0.42, 5.5], [0.55, 9.5], [0.85, 11], [1, 8]], neck: 3.4, shoulders: 6, pelvis: 8, head: 1, hand: 4.2, foot: [12, 3.4], balls: true, oval: true },
  comic: {
    thigh: { f: [[0, 9.5], [0.36, 13], [0.86, 7.6], [1, 5.6]], b: [[0, 10], [0.5, 11], [1, 5.6]] },
    shin: { f: [[0, 5.8], [0.5, 5.2], [1, 3.4]], b: [[0, 6.5], [0.26, 10], [0.62, 6], [1, 3.4]] },
    upper: { f: [[0, 8.2], [0.56, 10.2], [1, 5]], b: [[0, 8.2], [0.36, 9.2], [1, 5]] },
    fore: { f: [[0, 6.2], [0.25, 7.2], [1, 3.6]], b: [[0, 6.6], [0.2, 8.4], [1, 3.6]] },
    torso: { f: [[0, 8.5], [0.3, 7.2], [0.5, 8.2], [0.78, 16.5], [1, 9]], b: [[0, 10], [0.32, 8.6], [0.66, 14], [1, 10]] },
    neck: 6.4, shoulders: 9.5, pelvis: 8.5, head: 0.92, hand: 4.8, foot: [13, 3.6], delt: 10.5, hipZ: 10, hollow: true,
    body: { w: [[-0.24, 3], [-0.17, 8], [-0.08, 11.5], [0.02, 12.5], [0.28, 10.5], [0.48, 12], [0.74, 17], [0.86, 18], [0.93, 15.5], [0.97, 11], [1, 7]], f: [[-0.24, 2], [-0.15, 5], [0, 7], [0.32, 7], [0.52, 8], [0.78, 12.5], [0.93, 9], [1, 6]], b: [[-0.24, 2.5], [-0.14, 7.5], [0.02, 10.5], [0.22, 8], [0.42, 7.5], [0.68, 10.5], [0.9, 9], [1, 6]] } },
};
let BUILD = null; // the current figure's build (null = the classic stick figure); set per frame by render()
const lerp2 = (a, b, k) => [lerp(a[0], b[0], k), lerp(a[1], b[1], k)];
const profile = (keys, u) => { let i = 0; while (i < keys.length - 2 && u > keys[i + 1][0]) i++; const [u0, r0] = keys[i], [u1, r1] = keys[i + 1]; return lerp(r0, r1, ss((u - u0) / (u1 - u0))); };
// A disc as a polygon, with more sides the bigger it is on screen: arcs became far more path for the GPU (measured).
function addDisc(P, x, y, r) {
  const k = Math.max(8, Math.min(28, Math.round(r * 0.9)));
  P.moveTo(x + r, y); for (let i = 1; i < k; i++) { const a = (i / k) * Math.PI * 2; P.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); } P.closePath();
}
// A capsule from A to B (3D world points) added to Path2D P. keys: a constant radius, one profile, or { f, b }.
// fw: the figure's forward direction on screen at this segment ([x, y], length 0..1 = how side-on we see it).
// Every subpath winds the same way, so overlapping pieces join into one shape.
const radiusAt = (keys, u) => (typeof keys === 'number' ? keys : Array.isArray(keys) ? profile(keys, u) : null);
function addSeg(P, c, A, B, keys, k, fw = [0, 0]) {
  const a = P3(c, A), b = P3(c, B); if (!a || !b) return;
  const pa = ppu(c, A) * k, pb = ppu(c, B) * k;
  const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1e-6, nx = -dy / L, ny = dx / L;
  const lop = keys.f ? clamp(nx * fw[0] + ny * fw[1], -1, 1) : 0; // +: the left side (+n) is the front
  const rs = (u, sgn) => {
    const sc = lerp(pa, pb, u), one = radiusAt(keys, u);
    if (one !== null) return one * sc;
    const f = profile(keys.f, u), bk = profile(keys.b, u), m = (f + bk) / 2, w = lop * sgn;
    return (w > 0 ? lerp(m, f, w) : lerp(m, bk, -w)) * sc;
  };
  const left = [], right = [];
  const NS = Math.max(3, Math.min(12, Math.round(L / 14))); // steps along the limb: one per ~14 px on screen
  for (let j = 0; j <= NS; j++) { const u = j / NS, x = a[0] + dx * u, y = a[1] + dy * u, rl = rs(u, 1), rr = rs(u, -1); left.push([x + nx * rl, y + ny * rl]); right.push([x - nx * rr, y - ny * rr]); }
  const poly = [...left, ...right.reverse()];
  let area = 0; for (let j = 0; j < poly.length; j++) { const p = poly[j], q = poly[(j + 1) % poly.length]; area += p[0] * q[1] - q[0] * p[1]; }
  if (area < 0) poly.reverse();
  P.moveTo(poly[0][0], poly[0][1]); for (let j = 1; j < poly.length; j++) P.lineTo(poly[j][0], poly[j][1]); P.closePath();
  addDisc(P, a[0], a[1], (rs(0, 1) + rs(0, -1)) / 2); addDisc(P, b[0], b[1], (rs(1, 1) + rs(1, -1)) / 2);
}
// A body lofted along the spine from hip to neck: at each u a cross-section, an oval whose half-width (sideways,
// z) and front and back depths (along the body's forward) follow profiles. Every ring and every band between
// neighbouring rings is added as a positively wound polygon, so together they fill the body's true silhouette from
// any camera angle: broad back and narrow waist from behind, chest and glutes side-on.
const LOFT_U = [-0.24, -0.2, -0.15, -0.08, 0.02, 0.14, 0.26, 0.38, 0.5, 0.62, 0.72, 0.8, 0.87, 0.93, 0.97, 1];
function addPoly(P, poly) {
  let area = 0; for (let j = 0; j < poly.length; j++) { const p = poly[j], q = poly[(j + 1) % poly.length]; area += p[0] * q[1] - q[0] * p[1]; }
  if (Math.abs(area) < 1e-3) return;
  if (area < 0) poly = poly.slice().reverse();
  P.moveTo(poly[0][0], poly[0][1]); for (let j = 1; j < poly.length; j++) P.lineTo(poly[j][0], poly[j][1]); P.closePath();
}
function addLoft(P, c, w3, hip, neck, body, yaw = () => 0) {
  const dx = neck[0] - hip[0], dy = neck[1] - hip[1], L = Math.hypot(dx, dy) || 1, fx = -dy / L, fy = dx / L; // forward, across the spine
  const rings = LOFT_U.map((u) => {
    const cx = hip[0] + dx * u, cy = hip[1] + dy * u, w = profile(body.w, u), df = profile(body.f, u), db = profile(body.b, u), ring = [];
    for (let j = 0; j < 14; j++) {
      const a = (j / 14) * Math.PI * 2, ca = Math.cos(a), d = ca >= 0 ? df : db, F0 = ca * d, Z0 = Math.sin(a) * w;
      const cs = Math.cos(yaw(u)), sn = Math.sin(yaw(u)), F = F0 * cs - Z0 * sn, Z = F0 * sn + Z0 * cs; // twisted about the spine
      const q = P3(c, w3([cx + fx * F, cy + fy * F], Z)); if (!q) return null;
      ring.push(q);
    }
    return ring;
  });
  if (rings.some((r) => !r)) return;
  // Each stretch between two neighbouring rings is the convex hull of both: the same silhouette as every ring and
  // band added one by one, in 15 convex pieces instead of over 400, which is what made the outline pass slow.
  for (let i = 0; i + 1 < rings.length; i++) addPoly(P, hull([...rings[i], ...rings[i + 1]]));
}
// Convex hull of 2D points (monotone chain), counter-clockwise.
function hull(pts) {
  const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]), cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const q of p) { while (lo.length > 1 && cross(lo.at(-2), lo.at(-1), q) <= 0) lo.pop(); lo.push(q); }
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (up.length > 1 && cross(up.at(-2), up.at(-1), q) <= 0) up.pop(); up.push(q); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}
const endR = (keys, at) => (typeof keys === 'number' ? keys : Array.isArray(keys) ? keys.at(at)[1] : (keys.f.at(at)[1] + keys.b.at(at)[1]) / 2);
function drawBuild(ctx, c, f, S, B, { alpha = 1, ghost = false }) {
  const J = joints(0, 0, f.pose), cr = Math.cos(f.rot), sr = Math.sin(f.rot), k = f.scale;
  const w3 = ([lx, ly], z) => [f.x + (lx * cr - ly * sr) * k, GROUND - f.y - (lx * sr + ly * cr) * k, z * k];
  const hip = w3(J.hip, 0); if (camPt(c, ...hip)[2] < NEAR * 2) return;
  const pu = ppu(c, hip) * k, side = (i) => (i ? -1 : 1);
  // Counter-rotation, as in a real stride: the shoulders turn with the arm swing and the hips the other way with
  // the legs (right arm forward = right shoulder forward, left hip forward), the body twisting smoothly between.
  // Derived from the pose itself, so it follows the walk, the sprint, the stand-up and the dive alike.
  const yawS = B.body ? clamp(-0.1 * (f.pose.upper[0] - f.pose.upper[1]), -0.2, 0.2) : 0;
  const yawH = B.body ? clamp(-0.06 * (f.pose.thigh[0] - f.pose.thigh[1]), -0.1, 0.1) : 0;
  const twist = (zz, yw) => [-zz * Math.sin(yw), zz * Math.cos(yw) - zz]; // how a point zz to the side moves (forward, sideways)
  // the figure's forward (+x of its pose) on screen, near a point: full length side-on, ~0 seen from behind
  const fwAt = (lp, z) => { const a = P3(c, w3(lp, z)), b = P3(c, w3([lp[0] + 6, lp[1]], z)); if (!a || !b) return [0, 0]; const l = Math.hypot(b[0] - a[0], b[1] - a[1]), full = 6 * ppu(c, w3(lp, z)) * k; return l > 1e-6 ? [(b[0] - a[0]) / l * clamp(l / full), (b[1] - a[1]) / l * clamp(l / full)] : [0, 0]; };
  const paper = S.bg === '#f6f3ea';
  const fill = ghost ? S.accent : B.hollow ? S.bg : '#ffffff';
  const line = B.hollow ? (paper ? S.ink : '#ffffff') : paper ? S.ink : S.bg;
  const o = B.hollow ? clamp(2.1 * pu, 1.4, 4.5) : clamp(1.3 * pu, 1, 3.5);
  const parts = [];
  for (let i = 0; i < 2; i++) { // legs: thigh, shin, foot (the ankle sits above the sole)
    const z0 = side(i) * (B.hipZ || HIPZ), [tx, tz] = twist(z0, yawH), z = z0 + tz, mv = ([x, y]) => [x + tx, y];
    const [h, kn, ft] = J.legs[i].map(mv), fr = B.foot[1], ank = [ft[0], ft[1] - fr * 1.1];
    const fw = fwAt(kn, z);
    parts.push({ at: w3(kn, z), hipAt: w3(h, z), leg: true, segs: [[w3(B.body ? lerp2(h, kn, 0.12) : h, z), w3(kn, z), B.thigh, fw], [w3(kn, z), w3(ank, z), B.shin, fw], [w3([ft[0] - 3, ft[1] - fr], z), w3([ft[0] + B.foot[0], ft[1] - fr], z), fr]],
      balls: [[w3(kn, z), endR(B.shin, 0) * 1.2], [w3(ank, z), endR(B.shin, -1) * 1.25]] });
  }
  for (let i = 0; i < 2; i++) { // arms: upper, forearm, fist
    const z0 = side(i) * SHZ, [tx, tz] = twist(z0, yawS), mv = ([x, y]) => [x + tx, y];
    const [s, e, h] = J.arms[i].map(mv), z = z0 + tz, ze = z + side(i) * 3, zh = z + side(i) * 2;
    const fw = fwAt(e, ze);
    const delt = B.delt ? [[w3(lerp2(s, e, 0.12), z), B.delt]] : [];                // a rounded deltoid cap on the shoulder
    parts.push({ at: w3(e, ze), segs: [[w3(s, z), w3(e, ze), B.upper, fw], [w3(e, ze), w3(h, zh), B.fore, fw]], discs: [[w3(h, zh), B.hand], ...delt],
      balls: [[w3(s, z), endR(B.upper, 0) * 1.15], [w3(e, ze), endR(B.fore, 0) * 1.2], [w3(h, zh), endR(B.fore, -1) * 1.3]] });
  }
  const neckTop = lerp2(J.neck, J.head, 0.55);
  parts.push({ at: w3(lerp2(J.hip, J.neck, 0.5), 0), loft: B.body ? [J.hip, J.neck, B.body, (u) => lerp(yawH, yawS, ss(u / 0.86))] : null,
    segs: B.body ? [[w3(J.neck, 0), w3(neckTop, 0), B.neck]] : [[w3(J.hip, -HIPZ * 0.9), w3(J.hip, HIPZ * 0.9), B.pelvis], [w3(J.hip, 0), w3(J.neck, 0), B.torso, fwAt(lerp2(J.hip, J.neck, 0.6), 0)], [w3(J.arms[0][0], SHZ), w3(J.arms[1][0], -SHZ), B.shoulders], [w3(J.neck, 0), w3(neckTop, 0), B.neck]],
    balls: [[w3(J.hip, HIPZ), endR(B.thigh, 0) * 1.1], [w3(J.hip, -HIPZ), endR(B.thigh, 0) * 1.1], [w3(lerp2(J.hip, J.neck, 0.42), 0), 5.5 * 1.25]], torso: true });
  parts.push({ at: w3(J.head, 0), head: w3(J.head, 0), neck: w3(J.neck, 0) });
  for (const p of parts) p.z = camPt(c, ...p.at)[2];
  const torso = parts.find((p) => p.torso), tz = camPt(c, ...w3(J.hip, 0))[2];
  for (const p of parts) if (p.leg) p.z = camPt(c, ...p.hipAt)[2] < tz - 4 ? Math.min(p.z, torso.z - 0.01) : Math.max(p.z, torso.z + 0.01);
  parts.sort((a, b) => b.z - a.z);                                  // far side first
  // the head sits on the neck: always straight after the torso, so the neck's outline never cuts into it
  const hp = parts.findIndex((p) => p.head), head = parts.splice(hp, 1)[0];
  parts.splice(parts.findIndex((p) => p.torso) + 1, 0, head);
  ctx.globalAlpha = alpha; ctx.lineJoin = 'bevel'; ctx.lineCap = 'butt'; // round joins cost the GPU far more, for no visible gain here
  const paint = (P) => {
    if (ghost) { ctx.fillStyle = fill; ctx.fill(P); return; }
    if (S.glowFig) { ctx.strokeStyle = `rgba(${S.glowFig},.28)`; ctx.lineWidth = 2 * o + clamp(6 * pu, 3, 14); ctx.stroke(P); }
    ctx.strokeStyle = line; ctx.lineWidth = 2 * o; ctx.stroke(P); ctx.fillStyle = fill; ctx.fill(P);
  };
  for (const p of parts) {
    if (p.head) {
      const h = P3(c, p.head), n = P3(c, p.neck); if (!h) continue;
      const r = LIMB.head * B.head * ppu(c, p.head) * k, P = new Path2D();
      if (B.oval && n) { const rot = Math.atan2(h[1] - n[1], h[0] - n[0]) + Math.PI / 2; P.ellipse(h[0], h[1], r * 0.82, r * 1.08, rot, 0, Math.PI * 2); }
      else addDisc(P, h[0], h[1], r);
      paint(P); continue;
    }
    const P = new Path2D();
    if (p.loft) addLoft(P, c, w3, ...p.loft);
    for (const [A, Bp, keys, fw] of p.segs) addSeg(P, c, A, Bp, keys, k, fw);
    for (const [A, r] of p.discs || []) { const a = P3(c, A); if (a) addDisc(P, a[0], a[1], r * ppu(c, A) * k); }
    paint(P);
    if (B.balls && !ghost) for (const [A, r] of p.balls) { const a = P3(c, A); if (!a) continue; const Q = new Path2D(); addDisc(Q, a[0], a[1], r * ppu(c, A) * k); paint(Q); }
  }
  ctx.globalAlpha = 1;
}

function drawFigure3D(ctx, c, f, S, { alpha = 1, ghost = false } = {}) {
  if (BUILD) return drawBuild(ctx, c, f, S, BUILD, { alpha, ghost });
  const J = joints(0, 0, f.pose), cr = Math.cos(f.rot), sr = Math.sin(f.rot), k = f.scale;
  const w3 = ([lx, ly], z) => [f.x + (lx * cr - ly * sr) * k, GROUND - f.y - (lx * sr + ly * cr) * k, z * k];
  const hip = w3(J.hip, 0), pu = ppu(c, hip);
  if (camPt(c, ...hip)[2] < NEAR * 2) return;
  const side = (i) => (i ? -1 : 1);
  const parts = [
    ...[0, 1].map((i) => ({ pts: [w3(J.legs[i][0], side(i) * HIPZ), w3(J.legs[i][1], side(i) * (HIPZ + 1)), w3(J.legs[i][2], side(i) * (HIPZ + 1))], id: 100 + i * 150 })),
    ...[0, 1].map((i) => ({ pts: [w3(J.arms[i][0], side(i) * SHZ), w3(J.arms[i][1], side(i) * (SHZ + 4)), w3(J.arms[i][2], side(i) * (SHZ + 3))], id: 150 + i * 150 })),
    { pts: [w3(J.hip, 0), w3(J.neck, 0)], id: 200, extra: [[w3(J.hip, -HIPZ), w3(J.hip, HIPZ)], [w3(J.arms[0][0], SHZ), w3(J.arms[1][0], -SHZ)]] },
    { head: w3(J.head, 0), id: 900 },
  ];
  for (const p of parts) p.z = camPt(c, ...(p.head || p.pts[1] || p.pts[0]))[2];
  parts.sort((a, b) => b.z - a.z);                                  // far side first
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const w = clamp(4.2 * k * pu, 0.8, 16), amp = ghost ? 0 : S.boil * clamp(pu * 0.9, 0.5, 2.2);
  const col = ghost ? S.accent : S.fig, glow = ghost ? null : S.glowFig;
  for (const p of parts) {
    if (p.head) {
      const [hx, hy] = P3(c, p.head) || [0, 0], r = LIMB.head * k * ppu(c, p.head);
      ink(ctx, ring(hx, hy, r, r, 18), { id: 900, w, color: col, amp, glow, alpha, fill: ghost ? null : S.bg });
      continue;
    }
    for (const run of lines(c, p.pts)) ink(ctx, run, { id: p.id, w, color: col, amp, glow, alpha });
    for (const ex of p.extra || []) for (const run of lines(c, ex)) ink(ctx, run, { id: p.id + 7, w, color: col, amp, glow, alpha });
  }
}

function drawSpeedLines3D(ctx, c, ts, S, f, fade) {
  if (!f || f.b < 0.15 || fade <= 0.01) return;
  const hgt = GROUND - f.y;
  for (let i = 0; i < 9; i++) {
    const y = hgt + 90 - r01(i, 40) * 150, len = (40 + r01(i, 41) * 70) * f.b, ph = frac(ts * 3 + r01(i, 42));
    const x = f.x - 60 - ph * 160, z = n(i, 47) * 40;
    for (const run of lines(c, [[x, y, z], [x - len, y, z]])) ink(ctx, run, { id: 9500 + i, w: clamp(2 * ppu(c, [x, y, z]), 0.6, 4), color: S.glowFx ? S.accent : S.ink, alpha: 0.6 * f.b * (1 - ph) * fade, glow: S.glowFx, lite: true });
  }
}
function drawDust3D(ctx, c, ts, S) {
  for (const s of STRIKES) {
    const a = ts - s.st;
    if (a < 0 || a > 0.5) continue;
    const k = a / 0.5;
    for (let j = 0; j < 3; j++) {
      const p = [s.x - 10 - j * 14 - k * 26, 6 + j * 3 + k * 10, (s.side ? -1 : 1) * HIPZ], sp = P3(c, p);
      if (!sp) continue;
      const r = (4 + k * 10 + j * 2) * ppu(c, p), near = clamp((camPt(c, ...p)[2] - 140) / 160); // puffs right by the lens fade out
      const w = clamp(1.8 * ppu(c, p), 0.6, 4); // big puffs (by the lens) skip the glow: a 3x-wide ring that size is costly
      ink(ctx, ring(sp[0], sp[1], r, r * 0.8, 12), { id: 9700 + j * 20, w, color: S.glowFx ? S.accent : S.ink, amp: S.boil * 0.8, alpha: (1 - k) * 0.8 * near, glow: w < 2.5 ? S.glowFx : null, lite: true });
    }
  }
}
// Behind him at full speed: anime speed lines streaming out of the vanishing point, redrawn 12 times a second.
function drawRush(ctx, c, S, W, H, amt) {
  if (amt <= 0.01) return;
  const vp = P3(c, [c.px + 1e5, 95, c.pz]) || [W / 2, H / 2], R = Math.hypot(W, H) * 0.6;
  ctx.globalAlpha = 0.32 * amt; ctx.strokeStyle = S.glowFx ? S.accent : S.ink; ctx.lineCap = 'butt';
  const P = new Path2D();
  for (let i = 0; i < 34; i++) {
    const a = i * 2.399 + n(i, BF) * 0.1, r0 = R * (0.55 + r01(i + BF * 37, 93) * 0.3);
    P.moveTo(vp[0] + Math.cos(a) * r0, vp[1] + Math.sin(a) * r0); P.lineTo(vp[0] + Math.cos(a) * R * 1.3, vp[1] + Math.sin(a) * R * 1.3);
  }
  strokeW(ctx, P, Math.max(1, W / 900)); ctx.globalAlpha = 1;
}

// ---- his thought, as he stands and sets off: "Here we go again…" ----
// A comic thought bubble: three little dots rise from his head, the cloud pops open with a springy overshoot, and
// the words arrive one at a time, like a sigh. It rides along above his head through his first steps, then drifts
// up and fades before the sprint. Drawn in the scene's own line style (boiling ink, chalk, or neon glow).
const THOUGHT = ['Here', 'we', 'go', 'again…'];
const TH_DOTS = -0.3, TH_POP = -0.08, TH_WORDS = [0.08, 0.26, 0.42, 0.64], TH_OUT = 2.0; // internal time (walk = 0)
export const THOUGHT_TEXT = 'Here we go again…';
function drawThought(ctx, c, t, S, style, W, H, f) {
  if (!f || t < TH_DOTS || t > TH_OUT + 0.45) return;
  const J = joints(0, 0, f.pose), head = P3(c, [f.x + J.head[0] * f.scale, GROUND - f.y - J.head[1] * f.scale, 0]);
  if (!head) return;
  const hr = LIMB.head * ppu(c, [f.x, GROUND - f.y, 0]);                 // his head's radius on screen
  const out = ss((t - TH_OUT) / 0.45), alpha = 1 - out, lift = out * hr * 1.2;
  // haunted-demo: the thought is in the Seance look's serif; portal-demo uses Instrument Serif italic.
  const fs = clamp(hr * 1.15, H * 0.038, H * 0.06), font = `italic 400 ${fs.toFixed(1)}px 'IM Fell English', Georgia, serif`;
  ctx.font = font;
  const gap = fs * 0.28, widths = THOUGHT.map((w) => ctx.measureText(w).width), tw = widths.reduce((a, b) => a + b, 0) + gap * (THOUGHT.length - 1);
  const rx = tw / 2 + fs * 1.05, ry = fs * 1.3, lobes = Math.round(rx / ry * 2.6) + 4;
  // above his head and a little ahead of it (he faces right), kept inside the frame
  let bx = head[0] + hr * 0.5 + rx * 0.5, by = head[1] - hr * 3.3 - ry - lift;
  bx = clamp(bx, rx * 1.12 + 8, W - rx * 1.12 - 8); by = Math.max(by, ry * 1.15 + 8);
  const dark = style !== 'sketch', line = style === 'neon' ? S.accent : S.fig, glow = style === 'neon' ? S.glowFig : null;
  const w = clamp(hr * 0.16, 1.2, 4), amp = S.boil * 0.8;
  // the dots, from just above his head toward the cloud
  const ax = head[0] + hr * 0.75, ay = head[1] - hr * 1.25, ex = bx - rx * 0.5, ey = by + ry * 0.95;
  [0.12, 0.45, 0.78].forEach((k, i) => {
    const sc = easeOutBack((t - TH_DOTS - i * 0.07) / 0.2); if (sc <= 0) return;
    const r = hr * (0.16 + 0.12 * i) * sc, x = lerp(ax, ex, k), y = lerp(ay, ey, k);
    ink(ctx, ring(x, y, r, r, 14), { id: 9500 + i * 20, w: w * 0.85, color: line, amp: amp * 0.5, glow, alpha, close: true, fill: S.bg, lite: true });
  });
  // the cloud: scalloped lobes round an ellipse, popping open from its middle
  const sc = easeOutBack((t - TH_POP) / 0.3);
  if (sc <= 0.01) return;
  const pts = [];
  for (let j = 0; j <= 80; j++) {
    const a = (j / 80) * Math.PI * 2, r = 1 + 0.15 * Math.abs(Math.sin(a * lobes / 2 + 0.4));
    pts.push([bx + Math.cos(a) * rx * r * sc, by + Math.sin(a) * ry * r * sc]);
  }
  ink(ctx, pts, { id: 9600, w, color: line, amp, glow, alpha, close: true, fill: S.bg });
  // the words, one at a time
  ctx.save(); ctx.translate(bx, by); ctx.scale(sc, sc);
  ctx.font = font; ctx.textBaseline = 'middle'; ctx.textAlign = 'left'; ctx.fillStyle = dark ? '#eef8ff' : S.ink;
  if (style === 'neon') { ctx.shadowColor = 'rgba(70,170,255,.9)'; ctx.shadowBlur = fs * 0.35; }
  let x = -tw / 2;
  THOUGHT.forEach((word, i) => {
    const k = clamp((t - TH_WORDS[i]) / 0.18);
    if (k > 0) { ctx.globalAlpha = alpha * k; ctx.fillText(word, x, fs * 0.04 + (1 - easeOut(k)) * fs * 0.25); }
    x += widths[i] + gap;
  });
  ctx.restore(); ctx.globalAlpha = 1;
}

function renderScene1(ctx, t, S, style, W, H, f, gateHidden = false, hand = 0) {
  const c = camAt(t, W, H), ts = tau(t);
  drawLand(ctx, c, t, S, style, W, H);
  const surge = t > T_TAKE ? Math.exp(-Math.abs(t - T_ENTER) * 4) : 0;
  if (!gateHidden) drawPortal(ctx, c, ts, S, style, 1, surge, hand);
  if (f) { // a soft shadow on the road
    const sh = poly(c, ring(f.x, 0, 24, 13, 16).map(([x, z]) => [x, 0.8, z]));
    ctx.globalAlpha = 0.22 * clamp(1 - (GROUND - f.y - 100) / 200); fillPoly(ctx, sh, '#000'); ctx.globalAlpha = 1;
  }
  drawDust3D(ctx, c, ts, S);
  drawSpeedLines3D(ctx, c, ts, S, f, 1 - c.a);
  if (f) {
    const fast = (t > T_TAKE ? 1 : f.b) * (1 - c.a);                 // afterimages read side-on only
    if (fast > 0.3) for (const [d, a] of [[0.05, 0.22], [0.1, 0.1]]) { const g = figureAt(t - d); if (g && g.scene === 1) drawFigure3D(ctx, c, g, S, { alpha: a * fast, ghost: true }); }
    if (f.clip) { ctx.save(); const cl = poly(c, ARCH_IN); if (cl.length > 2) { ctx.beginPath(); cl.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath(); ctx.clip(); } }
    drawFigure3D(ctx, c, f, S, { alpha: f.alpha });
    if (f.clip) ctx.restore();
  }
  const rush = ss((t - T_ORB0 - 1.55) / 0.5) * (1 - ss((t - T_TAKE - 0.25) / 0.35)) * (f ? f.b : 0);
  drawRush(ctx, c, S, W, H, rush);
  drawThought(ctx, c, t, S, style, W, H, f);
  return c;
}

// ---------- the finale: a vortex of light streaks, then the page ----------
// As he dives through the gate, streaks of light pour out of its eye and wheel round the screen while a dark veil
// settles over the road. A moment later the vortex unwinds and the veil clears to the page underneath.
// Blues only, in every style. No solid disc: only streaks on the veil. Three ways to unwind (`ending`):
//   spiral - the streaks spin faster and spiral outward off the screen; the page opens from the centre
//   warp   - the vortex draws in, stops turning, and the streaks shoot straight out past you; the page opens fast
//   drain  - the streaks spiral into the centre and wink out; the page closes in from the edges
// From the burst on, the canvas is transparent wherever the veil has gone: put the destination page underneath.
export const ENDINGS = ['spiral', 'warp', 'drain'];
const BLUES = ['#2f8fff', '#5aa8ff', '#7cc4ff', '#a8d8ff', '#dff1ff'];
const NP = 2600;
const PARTS = Array.from({ length: NP }, (_, i) => {
  const u = Math.sqrt(r01(i, 102)); // even density over the whole disc
  return { a: r01(i, 101) * Math.PI * 2, u, col: Math.floor(r01(i, 104) * BLUES.length), sp: r01(i, 105), dl: r01(i, 106),
    w: 2.4 + 3.2 * (1 - u), base: 0.55 + 0.45 * r01(i, 107) }; // w: turning speed (rad/s), faster near the centre
});
const rMax = (W, H) => Math.hypot(W, H) / 2 * 1.04;  // a circle this big covers the whole frame
const TRAIL = 0.05;                                   // each streak is where its particle was over the last 50 ms

// The vortex at time t: centre (cx, cy), radius rc, and how far it has grown (g, 0..1). It starts as the gate's
// own opening, exactly where the camera sees it (centre on the eye, radius the opening's), and grows on one smooth
// curve until it covers the screen, drifting to the middle as it goes: the gate's swirl becomes the vortex.
function vortexAt(t, W, H) {
  const R = rMax(W, H), g = smoother((t - T_V0) / GROW);
  if (g >= 1) return { cx: W / 2, cy: H / 2, rc: R, g: 1, gate: 0 };
  const c = camAt(t, W, H), eye = P3(c, [PX, PH, 0]) || [W / 2, H / 2], pu = ppu(c, [PX, PH, 0]), r0 = Math.min(R, pu * OPEN_R);
  const cx = lerp(eye[0], W / 2, g), cy = lerp(eye[1], H / 2, g);
  // gate: how far from the vortex centre the gate reaches on screen (it extends ~340 units from its eye)
  // rc: the opening's own size (the camera flying in does the growing), topped up to full only at the very end
  return { cx, cy, rc: lerp(r0, R, ss((g - 0.6) / 0.4)), g, gate: Math.hypot(eye[0] - cx, eye[1] - cy) + pu * 340 };
}

// Particle p at time t: [x, y, alpha] relative to the vortex centre; rc is the vortex's radius at t.
// Before the burst all endings share the same vortex; after it, each unwinds its own way. Every unwind keeps the
// position and speed continuous at the burst, so there's no jump. It turns the same way as the gate's swirl
// (counterclockwise on screen), so the hand-off reads as one motion.
function streak(p, t, ending, R, v) {
  const tb = t - T_BURST, rc = v.rc;
  let r = p.u * rc, th = p.a + p.w * tb, al = p.base * smoother((t - T_V0 - 0.08 * p.dl) / 0.35);
  if (v.g < 1) { // while it grows: as many streaks as the area holds at full density, and a soft rim (no bright ball)
    al *= clamp(((0.12 + 0.96 * (rc / R) ** 1.5) - p.dl) / 0.08) * (1 - (1 - v.g) * ss((p.u - 0.6) / 0.4));
  }
  if (tb > 0) {
    if (ending === 'warp') {
      const a = Math.max(0, tb - p.dl * 0.08), x = Math.max(0, a - 0.2);
      const pull = 0.12 * Math.sin(Math.PI * clamp(a / 0.3));            // draws in a little first...
      r = R * (p.u * (1 - pull) + (0.15 + p.u) * (2.5 + 2.5 * p.sp) * x * x * (1 + 4 * x)); // ...then shoots out
      th = p.a + p.w * (tb - a) + p.w * 0.18 * (1 - Math.exp(-a / 0.18)); // and stops turning: the streaks go straight
      al *= 1 - ss((tb - 1.2) / 0.35);
    } else if (ending === 'drain') {
      const a = tb, D = 0.75 + 0.55 * p.u + 0.1 * p.dl, s = smoother(a / D), f = 1 - s;
      r = p.u * R * f;
      th += 3 * Math.log(1.06 / (f + 0.06));                              // spins faster as it falls in
      al *= (1 - ss((s - 0.82) / 0.18)) * (0.8 + 0.4 * s);
    } else { // spiral
      const a = Math.max(0, tb - p.dl * 0.18);
      r = R * (p.u * (1 + (0.9 + 1.4 * p.sp) * 1.6 * a * a) + 0.5 * a * a);
      th += 1.2 * a * a;
      al *= (1 - clamp((a - 0.45 - 0.35 * p.u) / 0.75)) * (1 - ss((tb - 1.3) / 0.3));
    }
  }
  return [Math.cos(th) * r, -Math.sin(th) * r, al];
}

// Erase (destination-out) the veil inside radius `edge`, or outside it, with a soft edge `soft` wide.
function eraseRound(ctx, W, H, cx, cy, edge, soft, outside) {
  const r0 = edge - soft / 2, r1 = edge + soft / 2;
  ctx.save(); ctx.globalCompositeOperation = 'destination-out';
  if (r1 <= 0) { if (outside) ctx.fillRect(0, 0, W, H); ctx.restore(); return; }
  const g = ctx.createRadialGradient(cx, cy, Math.max(0, r0), cx, cy, r1);
  const a0 = r0 >= 0 ? 1 : r1 / soft; // the strength at the centre when the edge hasn't fully formed yet
  if (outside) { g.addColorStop(0, `rgba(0,0,0,${1 - a0})`); g.addColorStop(1, '#000'); }
  else { g.addColorStop(0, `rgba(0,0,0,${a0})`); g.addColorStop(1, 'rgba(0,0,0,0)'); }
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); ctx.restore();
}

// The veil: the gate's darkness spreading out with the vortex. Deep navy with a soft glow at the heart, opaque out
// to E and fading over a wide soft edge (no hard rim anywhere); once grown, E is past the corners.
// The veil stays inside the opening while we fly through it (the frame rushes past), then spreads past the corners.
const veilSpread = (v) => ss((v.g - 0.55) / 0.45);
const veilEdge = (v, R) => lerp(v.rc * 0.92, 1.3 * R, veilSpread(v)); // opaque out to here
const veilAlpha = (t) => smoother((t - T_V0) / 0.25);
function drawVeil(ctx, W, H, v, R, alpha) {
  const E = veilEdge(v, R), soft = lerp(0.1, 0.35, veilSpread(v)) * E + 0.02 * R, q = E / (E + soft);
  const g = ctx.createRadialGradient(v.cx, v.cy, 0, v.cx, v.cy, E + soft);
  g.addColorStop(0, '#16498a'); g.addColorStop(0.07 * q, '#0b2c5c'); g.addColorStop(0.35 * q, '#05132e'); g.addColorStop(q, '#020814'); g.addColorStop(1, 'rgba(2,8,20,0)');
  ctx.globalAlpha = alpha; ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); ctx.globalAlpha = 1;
}

function drawVortex(ctx, t, W, H, ending, v = vortexAt(t, W, H)) {
  const R = rMax(W, H), k = R / 850, { cx, cy } = v, tb = t - T_BURST;
  drawVeil(ctx, W, H, v, R, veilAlpha(t));
  if (tb > 0) { // the veil clears, each ending its own way
    if (ending === 'warp') eraseRound(ctx, W, H, cx, cy, -0.25 * R + 1.65 * R * smoother((tb - 0.22) / 0.8), 0.5 * R, false);
    else if (ending === 'drain') eraseRound(ctx, W, H, cx, cy, (R * 1.15 + 0.2 * R) * (1 - smoother(tb / 1.45)) - 0.2 * R, 0.4 * R, true);
    else eraseRound(ctx, W, H, cx, cy, -0.25 * R + 1.6 * R * smoother((tb - 0.05) / 1.35), 0.5 * R, false);
  }
  if (ending === 'warp' && tb > 0.15 && tb < 0.75) { // the jump to warp: a cold flash from the heart
    const f = (tb - 0.15) / 0.6, rr = R * (0.15 + 0.6 * easeOut(f));
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, rr);
    g.addColorStop(0, 'rgba(234,246,255,.85)'); g.addColorStop(0.3, 'rgba(124,196,255,.35)'); g.addColorStop(1, 'rgba(124,196,255,0)');
    ctx.globalAlpha = Math.sin(Math.PI * f) ** 2; ctx.fillStyle = g; ctx.fillRect(cx - rr, cy - rr, rr * 2, rr * 2); ctx.globalAlpha = 1;
  }
  // The streaks, sorted by colour and alpha band so style changes stay few. Each streak is its own stroke with flat
  // ends: Chrome draws a lone straight segment as a quick GPU quad, while one path holding hundreds of scattered
  // segments (or round caps) is rasterised in software over the whole screen, which halved the frame rate.
  const BANDS = 5, B = BLUES.map(() => Array.from({ length: BANDS }, () => []));
  const trail = ending === 'warp' ? TRAIL * (1 + 1.6 * ss((tb - 0.2) / 0.3)) : TRAIL; // warp: the streaks stretch
  const tp = Math.max(T_V0, t - trail), vp = vortexAt(tp, W, H);                  // the vortex a moment ago
  for (const p of PARTS) {
    const q = streak(p, t, ending, R, v); if (q[2] < 0.04) continue;
    const o = streak(p, tp, ending, R, vp);
    B[p.col][Math.min(BANDS - 1, Math.floor(Math.min(1, q[2]) * BANDS))].push(vp.cx + o[0], vp.cy + o[1], cx + q[0], cy + q[1]);
  }
  ctx.lineCap = 'butt';
  for (let c = 0; c < BLUES.length; c++) {
    ctx.strokeStyle = BLUES[c]; ctx.lineWidth = (2 + 0.15 * c) * k;
    for (let band = 0; band < BANDS; band++) {
      const L = B[c][band]; if (!L.length) continue;
      ctx.globalAlpha = (band + 0.5) / BANDS;
      for (let i = 0; i < L.length; i += 4) { ctx.beginPath(); ctx.moveTo(L[i], L[i + 1]); ctx.lineTo(L[i + 2] + 0.01, L[i + 3]); ctx.stroke(); }
    }
  }
  ctx.globalAlpha = 1;
  if (ending === 'drain' && tb > 1.05 && tb < 1.55) { // all of it gone down a pinhole: a last spark
    const f = clamp((tb - 1.05) / 0.5), rr = R * 0.07 * Math.sin(Math.PI * f) + 0.5;
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, rr);
    g.addColorStop(0, '#f4faff'); g.addColorStop(0.35, 'rgba(124,196,255,.7)'); g.addColorStop(1, 'rgba(124,196,255,0)');
    ctx.fillStyle = g; ctx.fillRect(cx - rr, cy - rr, rr * 2, rr * 2);
  }
}

// ---------- frame ----------
// Draws frame t into ctx. W and H are the canvas size in device pixels. ending: one of ENDINGS. From the burst on
// the canvas is transparent wherever the veil has cleared, so put the destination page underneath it.
export function render(ctx, tp, { style = 'hybrid', W, H, ending = 'spiral', figure = 'classic' }) {
  const S = STYLES[style], t = tp - PRO; // internal time: the prologue is negative
  BUILD = BUILDS[figure] || null;     // figure: one of FIGURES
  BF = Math.floor(t * 12);
  CHALK = style === 'hybrid';
  const f = figureAt(t);
  ctx.setTransform(1, 0, 0, 1, 0, 0); // a clean context: no state may leak from the previous frame
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; ctx.lineCap = 'butt'; ctx.lineJoin = 'miter';
  ctx.clearRect(0, 0, W, H);
  // During the hand-off, nothing the veil already hides is drawn: first the gate (the veil swallows it within
  // ~0.3 s), then the whole scene once the veil reaches past every corner.
  const v = t >= T_V0 ? vortexAt(t, W, H) : null;
  let gateHidden = false, sceneHidden = false;
  if (v && veilAlpha(t) >= 1) {
    const E = veilEdge(v, rMax(W, H));
    sceneHidden = E >= Math.max(Math.hypot(v.cx, v.cy), Math.hypot(W - v.cx, v.cy), Math.hypot(v.cx, H - v.cy), Math.hypot(W - v.cx, H - v.cy));
    gateHidden = E >= v.gate;
  }
  if (t < T_VEILED && !sceneHidden) { ctx.fillStyle = S.bg; ctx.fillRect(0, 0, W, H); renderScene1(ctx, t, S, style, W, H, f, gateHidden, v ? veilAlpha(t) : 0); }
  if (v) drawVortex(ctx, t, W, H, ending, v);
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1;
  const fadeIn = 1 - clamp(tp / 0.3);
  if (fadeIn > 0) { ctx.globalAlpha = fadeIn; ctx.fillStyle = S.bg; ctx.fillRect(0, 0, W, H); ctx.globalAlpha = 1; }
}

// For tests: where the figure's lowest foot is at time t (world units; the road surface is at GROUND).
export function probe(t) {
  const f = figureAt(t - PRO);
  if (!f) return null;
  const J = joints(0, 0, f.pose);
  const feet = J.legs.map((L) => [f.x + L[2][0] * f.scale, f.y + L[2][1] * f.scale]);
  return { scene: f.scene, ground: GROUND, foot: Math.max(feet[0][1], feet[1][1]), feet, x: f.x };
}

// Device pixels per CSS pixel for a canvas of this CSS size: sharp on high-DPI screens, but never more than
// about 2.4 million pixels, so a 4K or 3x screen doesn't triple the stroke cost of line art that can't use it.
export function canvasScale(cssW, cssH, max = 2.4e6) {
  const d = Math.min(2, window.devicePixelRatio || 1);
  return Math.max(0.5, Math.min(d, Math.sqrt(max / Math.max(1, cssW * cssH))));
}

// Dynamic resolution, as games do it: start sharp, and if this machine can't keep up (too many frames taking well
// over one refresh), draw fewer pixels: 2.4 then 1.7 then 1.2 million. Never steps back up, so it can't flicker
// between sizes. Call tick(now) once per frame with the rAF time; pass .max to canvasScale.
export function pacer(levels = [2.4e6, 1.7e6, 1.2e6]) {
  let level = 0, last = 0, base = Infinity, n = 0, slow = 0, hold = 0;
  return {
    get max() { return levels[level]; },
    get level() { return level; },
    tick(now) {
      if (last) {
        const dt = now - last;
        if (++n <= 12) base = Math.min(base, dt);  // the refresh interval: rAF never runs faster than the screen
        else {
          slow = slow * 0.92 + (dt > base * 1.6 ? 0.08 : 0);  // share of recent frames that missed a refresh
          if (hold > 0) hold--;
          else if (slow > 0.2 && level < levels.length - 1) { level++; hold = 45; slow = 0; }
        }
      }
      last = now;
    },
  };
}

// Plays the whole thing on a canvas. Any key, click or tap skips. Resolves when done (or skipped).
export function play(canvas, { style = 'hybrid', ending = 'spiral', figure = 'classic', speed = 1, onFrame } = {}) {
  return new Promise((resolve) => {
    const ctx = canvas.getContext('2d');
    let raf = 0, t0 = 0, done = false;
    const pace = pacer();
    const size = () => {
      const r = canvas.getBoundingClientRect(), d = canvasScale(r.width, r.height, pace.max);
      const w = Math.round(r.width * d), h = Math.round(r.height * d);
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    };
    const finish = () => {
      if (done) return;
      done = true;
      cancelAnimationFrame(raf);
      removeEventListener('keydown', finish); canvas.removeEventListener('pointerdown', finish);
      resolve();
    };
    const frame = (now) => {
      if (!t0) t0 = now;
      const t = ((now - t0) / 1000) * speed;
      pace.tick(now);
      size();
      render(ctx, Math.min(t, DURATION), { style, ending, figure, W: canvas.width, H: canvas.height });
      onFrame?.(t);
      if (t >= DURATION) finish(); else raf = requestAnimationFrame(frame);
    };
    addEventListener('keydown', finish);
    canvas.addEventListener('pointerdown', finish);
    raf = requestAnimationFrame(frame);
  });
}
