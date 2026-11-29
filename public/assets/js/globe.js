// The opening: dots are born, become a spinning globe, scatter, and form "404".
// Ported from prototype-3/index.html (page 1). Here it plays once and then hands over to the game:
// playGlobe() resolves after "404" has held for CONFIG.timing.handoff ms, or as soon as the visitor
// presses a key or clicks.

export const CONFIG = {
  dotCount: 1300,
  dotRadius: 2,
  opacityMin: 0.55,
  opacityMax: 1,
  // White dots on black, warming into the page's ice-blue accent at the end.
  colors: { background: '#000', dot: '255, 255, 255' },
  timing: {
    birth: 1500, birthFade: 380, toGlobe: 1300, globe: 3000,
    scatter: 1500, form: 1700, handoff: 1500, stagger: 260,
  },
  globe: {
    radius: 0.3, perspective: 2.6, spin: 0.38, tilt: 0.32,
    backOpacity: 0.22, backSize: 0.55, frontSize: 1.3, birthSpread: 0.5,
  },
  text: {
    value: '404',
    font: "900 {size}px 'Arial Black', 'Helvetica Neue', Arial, sans-serif",
    widthFill: 0.76, heightFill: 0.42, spacing: 6, alphaThreshold: 128,
  },
  // the burst: how far past the screen edges the dots may land (fraction of the window), how many angular
  // slices pair dots with targets, and the dots' size range while spread out (some nearer, some farther)
  scatter: { overscan: 0.015, slices: 64, sizeMin: 0.7, sizeMax: 1.35 },
  maxFrameStep: 50,
};

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const lerp = (a, b, k) => a + (b - a) * k;
const easeOutCubic = (k) => 1 - Math.pow(1 - k, 3);
const easeInOutCubic = (k) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
const rand = (a, b) => a + Math.random() * (b - a);

export function playGlobe(canvas) {
  return new Promise((resolve) => {
    const ctx = canvas.getContext('2d');
    let W = 0, H = 0, cx = 0, cy = 0, R = 0;

    function measure() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      W = window.innerWidth; H = window.innerHeight;
      cx = W / 2; cy = H / 2;
      R = Math.min(W, H) * CONFIG.globe.radius;
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    // Particles on a Fibonacci sphere; each stores from (f*), to (t*), delay and current state.
    const N = CONFIG.dotCount;
    const golden = Math.PI * (3 - Math.sqrt(5));
    const particles = [];
    for (let i = 0; i < N; i++) {
      const gy = 1 - ((i + 0.5) / N) * 2;
      const r = Math.sqrt(1 - gy * gy);
      const th = golden * i;
      particles.push({
        gx: Math.cos(th) * r, gy, gz: Math.sin(th) * r,
        base: rand(CONFIG.opacityMin, CONFIG.opacityMax),
        x: 0, y: 0, a: 0, s: 0, fx: 0, fy: 0, fa: 0, fs: 0, tx: 0, ty: 0, ta: 0, ts: 0,
        delay: 0, target: -1, birthRank: 0,
      });
    }
    particles.map((p, i) => [Math.hypot(p.gx, p.gy), i]).sort((a, b) => a[0] - b[0])
      .forEach(([, i], rank) => { particles[i].birthRank = rank / N; });

    const G = { x: 0, y: 0, a: 0, s: 0 };
    function globePoint(p, angle) {
      const g = CONFIG.globe;
      const cosA = Math.cos(angle), sinA = Math.sin(angle);
      const x1 = p.gx * cosA + p.gz * sinA;
      const z1 = -p.gx * sinA + p.gz * cosA;
      const cosT = Math.cos(g.tilt), sinT = Math.sin(g.tilt);
      const y2 = p.gy * cosT - z1 * sinT;
      const z2 = p.gy * sinT + z1 * cosT;
      const scale = g.perspective / (g.perspective - z2);
      const depth = (z2 + 1) / 2;
      G.x = cx + x1 * R * scale;
      G.y = cy + y2 * R * scale;
      G.a = p.base * (g.backOpacity + (1 - g.backOpacity) * depth);
      G.s = CONFIG.dotRadius * lerp(g.backSize, g.frontSize, depth) * scale;
      return G;
    }

