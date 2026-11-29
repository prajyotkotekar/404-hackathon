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

    // "404" targets from an offscreen canvas that is never shown.
    let textTargets = [];
    const off = document.createElement('canvas');
    const offCtx = off.getContext('2d', { willReadFrequently: true });
    function computeTextTargets() {
      const T = CONFIG.text;
      off.width = Math.max(1, Math.floor(W));
      off.height = Math.max(1, Math.floor(H));
      offCtx.clearRect(0, 0, off.width, off.height);
      offCtx.font = T.font.replace('{size}', 100);
      const w100 = offCtx.measureText(T.value).width || 1;
      const size = Math.max(24, Math.min((100 * W * T.widthFill) / w100, H * T.heightFill));
      offCtx.font = T.font.replace('{size}', size.toFixed(1));
      offCtx.fillStyle = '#fff';
      offCtx.textAlign = 'center';
      offCtx.textBaseline = 'middle';
      offCtx.fillText(T.value, cx, cy);
      const ow = off.width, oh = off.height, data = offCtx.getImageData(0, 0, ow, oh).data;
      off.width = off.height = 1; // read once; don't keep a screen-sized software canvas around
      let spacing = T.spacing;
      let pts;
      do {
        pts = [];
        const half = spacing / 2;
        for (let y = half; y < oh; y += spacing) {
          const row = Math.floor(y) * ow;
          for (let x = half; x < ow; x += spacing) {
            if (data[(row + Math.floor(x)) * 4 + 3] > T.alphaThreshold) pts.push({ x, y });
          }
        }
        spacing += 0.5;
      } while (pts.length > N && spacing < 40);
      textTargets = pts;
    }

    function assignTextTargets() {
      const order = particles.map((_, i) => i);
      for (let i = order.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [order[i], order[j]] = [order[j], order[i]];
      }
      particles.forEach((p) => { p.target = -1; });
      textTargets.forEach((_, ti) => { particles[order[ti]].target = ti; });
      for (const p of particles) {
        if (p.target >= 0) {
          const t = textTargets[p.target];
          p.tx = t.x; p.ty = t.y; p.ta = p.base; p.ts = CONFIG.dotRadius;
        } else {
          p.tx = p.x; p.ty = p.y; p.ta = 0; p.ts = p.s;
        }
      }
    }

    // The globe bursts outward and fills the whole window, corners included. Targets are an even, jittered spread
    // over the screen plus a little past every edge (so there's no border line), and each dot gets the target in
    // its own direction: dots and targets are both sorted by angle around the centre, cut into the same thin
    // slices, and paired inner-to-inner, outer-to-outer within each slice. So the globe expands like a shell
    // instead of dots criss-crossing to random places.
    function setScatterTargets() {
      const S = CONFIG.scatter;
      const ox = W * S.overscan, oy = H * S.overscan;
      const x0 = -ox, y0 = -oy, w = W + 2 * ox, h = H + 2 * oy;
      const cols = Math.max(1, Math.round(Math.sqrt((N * w) / h))), rows = Math.ceil(N / cols);
      const cw = w / cols, ch = h / rows;
      const cells = [];
      for (let i = 0; i < cols * rows; i++) cells.push(i);
      for (let i = cells.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [cells[i], cells[j]] = [cells[j], cells[i]]; }
      const polar = (x, y) => ({ x, y, a: Math.atan2(y - cy, x - cx), r: Math.hypot(x - cx, y - cy) });
      const pts = [];
      for (let k = 0; k < N; k++) {
        const c = cells[k % cells.length];
        pts.push(polar(x0 + ((c % cols) + Math.random()) * cw, y0 + (Math.floor(c / cols) + Math.random()) * ch));
      }
      const dots = particles.map((p) => ({ p, ...polar(p.x, p.y) }));
      const byAngle = (u, v) => u.a - v.a, byRadius = (u, v) => u.r - v.r;
      pts.sort(byAngle); dots.sort(byAngle);
      const slice = Math.max(1, Math.round(N / S.slices));
      for (let s = 0; s < N; s += slice) {
        const ds = dots.slice(s, s + slice).sort(byRadius), ps = pts.slice(s, s + slice).sort(byRadius);
        ds.forEach((d, i) => {
          const q = ps[i], p = d.p;
          p.tx = q.x; p.ty = q.y;
          p.ta = p.base * 0.85;
          p.ts = CONFIG.dotRadius * rand(S.sizeMin, S.sizeMax);
        });
      }
    }

    const NEXT = { birth: 'toGlobe', toGlobe: 'globe', globe: 'scatter', scatter: 'form', form: 'handoff', handoff: 'done' };
    let phase = 'birth', phaseStart = 0, clock = 0, last = 0, raf = 0, finished = false;
    // As "404" holds, the dots warm from their own colour into the page's accent colour.
    const base = CONFIG.colors.dot.split(',').map(Number);
    let accent = base.slice();

    function captureFrom(stagger) {
      for (const p of particles) {
        p.fx = p.x; p.fy = p.y; p.fa = p.a; p.fs = p.s;
        p.delay = stagger ? Math.random() * CONFIG.timing.stagger : 0;
      }
    }

    function enter(next) {
      phase = next;
      phaseStart = clock;
      if (phase === 'toGlobe') captureFrom(false);
      if (phase === 'scatter') { captureFrom(true); setScatterTargets(); }
      if (phase === 'form') { captureFrom(true); assignTextTargets(); }
      if (phase === 'handoff') {
        const v = getComputedStyle(document.documentElement).getPropertyValue('--accent-rgb').split(',').map(Number);
        if (v.length === 3 && v.every((n) => n >= 0)) accent = v;
      }
      if (phase === 'done') finish();
    }

    function update() {
      const T = CONFIG.timing;
      const t = clock - phaseStart;
      const angle = (clock / 1000) * CONFIG.globe.spin;
      if (phase === 'birth') {
        const lag = T.birth - T.birthFade;
        const spread = R * CONFIG.globe.birthSpread;
        for (const p of particles) {
          const k = easeOutCubic(clamp01((t - p.birthRank * lag) / T.birthFade));
          p.x = cx + p.gx * spread; p.y = cy + p.gy * spread;
          p.a = p.base * k; p.s = CONFIG.dotRadius * k;
        }
      } else if (phase === 'toGlobe') {
        const k = easeInOutCubic(clamp01(t / T.toGlobe));
        for (const p of particles) {
          const g = globePoint(p, angle);
          p.x = lerp(p.fx, g.x, k); p.y = lerp(p.fy, g.y, k); p.a = lerp(p.fa, g.a, k); p.s = lerp(p.fs, g.s, k);
        }
      } else if (phase === 'globe') {
        for (const p of particles) {
          const g = globePoint(p, angle);
          p.x = g.x; p.y = g.y; p.a = g.a; p.s = g.s;
        }
      } else if (phase === 'scatter' || phase === 'form') {
        const ease = phase === 'form' ? easeInOutCubic : easeOutCubic;
        const span = Math.max(1, T[phase] - T.stagger);
        for (const p of particles) {
          const k = ease(clamp01((t - p.delay) / span));
          p.x = lerp(p.fx, p.tx, k); p.y = lerp(p.fy, p.ty, k); p.a = lerp(p.fa, p.ta, k); p.s = lerp(p.fs, p.ts, k);
        }
      }
      if (phase !== 'done' && t >= T[phase]) {
        if (phase === 'form') for (const p of particles) { p.x = p.tx; p.y = p.ty; p.a = p.ta; p.s = p.ts; }
        enter(NEXT[phase]);
      }
    }

    function draw() {
      ctx.fillStyle = CONFIG.colors.background;
      ctx.fillRect(0, 0, W, H);
      const k = phase === 'handoff' ? Math.min(1, (clock - phaseStart) / 700) : 0;
      ctx.fillStyle = `rgb(${accent.map((c, i) => Math.round(base[i] + (c - base[i]) * k)).join(',')})`;
      for (const p of particles) {
        if (p.a <= 0.01 || p.s <= 0.05) continue;
        ctx.globalAlpha = p.a;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.s, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    function frame(now) {
      if (finished) return;
      const dt = last ? Math.min(now - last, CONFIG.maxFrameStep) : 0;
      last = now;
      clock += dt;
      update();
      if (!finished) { draw(); raf = requestAnimationFrame(frame); }
    }

    let resizeTimer = 0;
    function onResize() {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        const oldW = W, oldH = H;
        measure();
        const sx = W / (oldW || W), sy = H / (oldH || H);
        for (const p of particles) { p.x *= sx; p.y *= sy; p.fx *= sx; p.fy *= sy; p.tx *= sx; p.ty *= sy; }
        computeTextTargets();
        if (phase === 'form' || phase === 'handoff') {
          for (const p of particles) { p.fx = p.x; p.fy = p.y; p.fa = p.a; p.fs = p.s; }
          assignTextTargets();
          if (phase === 'handoff') for (const p of particles) { p.x = p.tx; p.y = p.ty; p.a = p.ta; p.s = p.ts; }
          else phaseStart = clock;
        }
      }, 120);
    }

    function onSkip(e) {
      if (e.type === 'keydown' && e.key === 'Tab') return; // let Tab reach the page
      finish();
    }

    function finish() {
      if (finished) return;
      finished = true;
      cancelAnimationFrame(raf);
      clearTimeout(resizeTimer);
      removeEventListener('resize', onResize);
      removeEventListener('keydown', onSkip, true);
      removeEventListener('pointerdown', onSkip, true);
      resolve();
    }

    measure();
    computeTextTargets();
    addEventListener('resize', onResize);
    addEventListener('keydown', onSkip, true);
    addEventListener('pointerdown', onSkip, true);
    enter('birth');
    raf = requestAnimationFrame(frame);
  });
}
