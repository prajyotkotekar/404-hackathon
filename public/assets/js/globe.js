// The opening: dots are born, become a skull (haunted-demo; it was a spinning globe), scatter, and form "404".
// Ported from prototype-3/index.html (page 1). Here it plays once and then hands over to the game:
// playGlobe() resolves after "404" has held for CONFIG.timing.handoff ms, or as soon as the visitor
// presses a key or clicks.

export const CONFIG = {
  dotCount: 1500,
  dotRadius: 2,
  opacityMin: 0.55,
  opacityMax: 1,
  // White dots on black, warming into the page's ice-blue accent at the end.
  colors: { background: '#000', dot: '255, 255, 255' },
  timing: {
    birth: 1500, birthFade: 380, toGlobe: 1300, globe: 3000,
    scatter: 1500, form: 1700, handoff: 1500, stagger: 260,
  },
  // haunted-demo: the "globe" is a skull now. It doesn't spin: it turns slowly to one side and back (sway, in
  // radians, over swayPeriod ms) and nods a little, so it always faces you. Its size is a share of the height.
  globe: {
    radius: 0.3, perspective: 2.6, spin: 0.38, tilt: -0.05, sway: 0.48, swayPeriod: 8400, height: 0.33,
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

import { createBlood } from './blood.js';
import { skullPoints } from './skull.js';

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const lerp = (a, b, k) => a + (b - a) * k;
const easeOutCubic = (k) => 1 - Math.pow(1 - k, 3);
const easeInOutCubic = (k) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
const rand = (a, b) => a + Math.random() * (b - a);

// The skull's points take ~0.1 s to work out: main.js calls this while it waits for the fonts (nothing moves
// then), so the opening's first frames don't stall.
// The skull's dots take ~0.1-0.3 s to work out, so a worker does it (skull-worker.js) while main.js waits for the
// fonts. If workers fail, it's done here instead.
let skullCache = null;
export function prepareSkull() {
  if (skullCache) return skullCache;
  prepareDots(); // compile the dots' GPU program during the same wait
  const here = () => skullPoints(CONFIG.dotCount);
  skullCache = new Promise((resolve) => {
    let w;
    try { w = new Worker(new URL('./skull-worker.js', import.meta.url), { type: 'module' }); } catch { resolve(here()); return; }
    const t = setTimeout(() => { w.terminate(); resolve(here()); }, 4000);
    w.onmessage = (e) => { clearTimeout(t); w.terminate(); const pts = e.data.pts; pts.sockets = e.data.sockets; resolve(pts); };
    w.onerror = () => { clearTimeout(t); w.terminate(); resolve(here()); };
    w.postMessage(CONFIG.dotCount);
  });
  return skullCache;
}

// ---------- the dots on the GPU ----------
// All 1,500 dots in one WebGL draw call: each is a point whose fragment shader cuts a round, anti-aliased disc.
// (Stamping a sprite 1,500 times with drawImage cost ~5.5 ms a frame on a 2x screen: the opening ran at ~108 fps
// uncapped. With this it's the blood that costs most.) The canvas sits over the 2D one (blood and embers), under
// #intro's vignette. Without WebGL, draw() stamps the sprite as before.
let dotsGL = null;
function prepareDots() {
  if (dotsGL !== null) return dotsGL;
  dotsGL = false;
  try {
    const c = document.createElement('canvas');
    c.className = 'globe-dots'; c.width = c.height = 1;
    const gl = c.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: false });
    if (!gl) return dotsGL;
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
    const prog = gl.createProgram();
    // a = x, y (CSS px), radius (CSS px), alpha. The point is the disc plus a pixel for the soft edge.
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, `attribute vec4 a; uniform vec2 res; uniform float dpr; varying float vR; varying float vA;
      void main() { gl_Position = vec4(a.x / res.x * 2.0 - 1.0, 1.0 - a.y / res.y * 2.0, 0.0, 1.0);
        vR = a.z * dpr; vA = a.w; gl_PointSize = 2.0 * vR + 2.0; }`));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, `precision mediump float; uniform vec3 col; varying float vR; varying float vA;
      void main() { float d = length(gl_PointCoord - 0.5) * (2.0 * vR + 2.0);
        float cov = clamp(vR - d + 0.5, 0.0, 1.0) * min(1.0, vR * 2.0) * vA;
        gl_FragColor = vec4(col * cov, cov); }`));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return dotsGL;
    gl.useProgram(prog);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    const loc = gl.getAttribLocation(prog, 'a');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 4, gl.FLOAT, false, 0, 0);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.clearColor(0, 0, 0, 0);
    const u = { res: gl.getUniformLocation(prog, 'res'), dpr: gl.getUniformLocation(prog, 'dpr'), col: gl.getUniformLocation(prog, 'col') };
    const maxPt = gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE)?.[1] || 1;
    if (maxPt < 24) return dotsGL;
    // one invisible point now, so the driver builds the program here and not in the opening's first frame
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0]), gl.DYNAMIC_DRAW);
    gl.uniform2f(u.res, 1, 1); gl.uniform1f(u.dpr, 1); gl.uniform3f(u.col, 1, 1, 1);
    gl.drawArrays(gl.POINTS, 0, 1);
    let lost = false;
    c.addEventListener('webglcontextlost', (e) => { e.preventDefault(); lost = true; });
    let data = new Float32Array(0), cap = 0;
    dotsGL = {
      canvas: c,
      get ok() { return !lost; },
      size(w, h, dpr) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); gl.viewport(0, 0, c.width, c.height); gl.uniform2f(u.res, w, h); gl.uniform1f(u.dpr, dpr); },
      // pts: [{x, y, s, a}], rgb 0..255
      draw(pts, rgb) {
        if (pts.length * 4 > cap) { cap = pts.length * 4; data = new Float32Array(cap); gl.bufferData(gl.ARRAY_BUFFER, data.byteLength, gl.DYNAMIC_DRAW); }
        let n = 0;
        for (const p of pts) {
          if (p.a <= 0.01 || p.s <= 0.05) continue;
          const o = n * 4; data[o] = p.x; data[o + 1] = p.y; data[o + 2] = p.s * 0.94; data[o + 3] = p.a; n++; // 0.94: the old sprite's disc
        }
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.uniform3f(u.col, rgb[0] / 255, rgb[1] / 255, rgb[2] / 255);
        if (n) { gl.bufferSubData(gl.ARRAY_BUFFER, 0, data.subarray(0, n * 4)); gl.drawArrays(gl.POINTS, 0, n); }
      },
      free() { c.remove(); c.width = c.height = 1; gl.getExtension('WEBGL_lose_context')?.loseContext(); },
    };
  } catch { dotsGL = false; }
  return dotsGL;
}

// Frees the opening's canvases once it has faded out (their backing stores are screen-sized).
export function freeGlobe(canvas) {
  if (canvas) canvas.width = canvas.height = 0;
  if (dotsGL) { dotsGL.free(); dotsGL = false; }
}

// onPhase(name) is told when each phase starts (main.js uses it to get the page ready under the opening).
export async function playGlobe(canvas, { onPhase } = {}) {
  const skull = await prepareSkull();
  return new Promise((resolve) => {
    const ctx = canvas.getContext('2d');
    const gpu = prepareDots() || null;
    if (gpu) canvas.after(gpu.canvas);
    let W = 0, H = 0, cx = 0, cy = 0, R = 0, frameDt = 0, dotK = 1;
    // haunted-demo: blood seeps along the top of the screen and drips behind the dots (blood.js)
    const blood = createBlood();

    function measure() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      W = window.innerWidth; H = window.innerHeight;
      cx = W / 2; cy = H / 2;
      R = Math.min(W * 0.4, H * CONFIG.globe.height);
      dotK = Math.max(0.6, Math.min(1, R / 290)); // smaller skull, finer dots, so its face stays readable
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      gpu?.size(W, H, dpr);
      blood.layout(ctx, W, H);
    }

    // Particles on the skull (skull.js: stippled, so the face reads); each stores from (f*), to (t*), delay and
    // current state, and its surface direction (n*) so the far side fades as the skull turns.
    const N = CONFIG.dotCount;
    const particles = [];
    for (let i = 0; i < N; i++) {
      const k = skull[i % skull.length];
      particles.push({
        gx: k.x, gy: k.y, gz: k.z, nx: k.nx, nz: k.nz,
        base: rand(CONFIG.opacityMin, CONFIG.opacityMax) * k.shade, size: k.size || 1,
        x: 0, y: 0, a: 0, s: 0, fx: 0, fy: 0, fa: 0, fs: 0, tx: 0, ty: 0, ta: 0, ts: 0,
        delay: 0, target: -1, birthRank: 0,
      });
    }
    particles.map((p, i) => [Math.hypot(p.gx, p.gy), i]).sort((a, b) => a[0] - b[0])
      .forEach(([, i], rank) => { particles[i].birthRank = rank / N; });

    const G = { x: 0, y: 0, a: 0, s: 0 };
    // the skull's slow turn and nod
    let tiltNow = CONFIG.globe.tilt, angleNow = 0;
    function sway() {
      const g = CONFIG.globe, ph = (clock / g.swayPeriod) * Math.PI * 2;
      tiltNow = g.tilt + 0.045 * Math.sin(ph * 2 + 1);
      return (angleNow = g.sway * Math.sin(ph));
    }
    function globePoint(p, angle) {
      const g = CONFIG.globe;
      const cosA = Math.cos(angle), sinA = Math.sin(angle);
      const x1 = p.gx * cosA + p.gz * sinA;
      const z1 = -p.gx * sinA + p.gz * cosA;
      const cosT = Math.cos(tiltNow), sinT = Math.sin(tiltNow);
      const y2 = p.gy * cosT - z1 * sinT;
      const z2 = p.gy * sinT + z1 * cosT;
      const scale = g.perspective / (g.perspective - z2);
      const depth = (z2 + 1) / 2;
      G.x = cx + x1 * R * scale;
      G.y = cy + y2 * R * scale;
      const facing = -p.nx * sinA + p.nz * cosA; // turned away from you: fade (there's no real hidden-surface test)
      G.a = p.base * (g.backOpacity + (1 - g.backOpacity) * depth) * (facing > 0 ? 1 : Math.max(0.05, 1 + facing * 3));
      G.s = CONFIG.dotRadius * dotK * p.size * lerp(g.backSize, g.frontSize, depth) * scale;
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
    // The page's look can set the opening's colours (--globe-bg, --globe-dot as "r, g, b").
    const css = getComputedStyle(document.documentElement);
    const gBg = css.getPropertyValue('--globe-bg').trim(), gDot = css.getPropertyValue('--globe-dot').trim();
    if (gBg) CONFIG.colors.background = gBg;
    if (/^\d+\s*,\s*\d+\s*,\s*\d+$/.test(gDot)) CONFIG.colors.dot = gDot;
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
      onPhase?.(phase);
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
      const angle = sway();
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

    // the dot: a soft-edged disc drawn once (again only when the colour changes, during the hand-over)
    const sprite = document.createElement('canvas'), sctx = sprite.getContext('2d');
    sprite.width = sprite.height = 32;
    let spriteCol = '';
    function paintSprite(col) {
      spriteCol = col;
      sctx.clearRect(0, 0, 32, 32); sctx.fillStyle = col;
      sctx.beginPath(); sctx.arc(16, 16, 15, 0, Math.PI * 2); sctx.fill();
    }
    function draw() {
      // the background, the glow under the blood and the dark corners are still CSS layers on #intro (haunt.css),
      // so the canvas only clears and draws what moves
      ctx.clearRect(0, 0, W, H);
      blood.draw(ctx, frameDt / 1000);
      embers();
      const k = phase === 'handoff' ? Math.min(1, (clock - phaseStart) / 700) : 0;
      const rgb = accent.map((c, i) => Math.round(base[i] + (c - base[i]) * k));
      if (gpu?.ok) { gpu.draw(particles, rgb); return; }
      if (gpu) { gpu.canvas.remove(); } // the GPU dropped the context: stamp them below instead
      ctx.fillStyle = `rgb(${rgb.join(',')})`;
      // Every dot is the same small round image, stamped (drawImage) at its size and alpha: the GPU batches those.
      // (Arcs filled one by one cost more, and many arcs in one path made Chrome draw in software.)
      const col = ctx.fillStyle;
      if (col !== spriteCol) paintSprite(col);
      for (const p of particles) {
        if (p.a <= 0.01 || p.s <= 0.05) continue;
        ctx.globalAlpha = p.a;
        ctx.drawImage(sprite, p.x - p.s, p.y - p.s, p.s * 2, p.s * 2);
      }
      ctx.globalAlpha = 1;
    }

    // Two embers in the eye sockets: a red glow that fades in once the skull has formed, flickers like a coal, and goes
    // out as the dots scatter. Drawn behind the dots, so it looks lit from inside.
    const sockets = skull.sockets.map((k) => ({ gx: k.x, gy: k.y, gz: k.z, nx: 0, nz: 1, base: 1 }));
    // The glow is painted once into a small image and stamped with the flicker as its alpha (the same picture: every
    // stop's alpha was multiplied by it). A new gradient each frame cost a GPU program build the first time the eyes
    // lit, a ~170 ms freeze mid-opening on a cold start. It's stamped once, invisibly, at the start for the same reason.
    const ember = document.createElement('canvas');
    ember.width = ember.height = 128;
    {
      const e = ember.getContext('2d'), grd = e.createRadialGradient(64, 64, 0, 64, 64, 64);
      grd.addColorStop(0, 'rgba(255, 70, 90, .75)');
      grd.addColorStop(0.18, 'rgba(230, 20, 52, .45)');
      grd.addColorStop(0.55, 'rgba(150, 0, 28, .16)');
      grd.addColorStop(1, 'rgba(120, 0, 20, 0)');
      e.fillStyle = grd; e.fillRect(0, 0, 128, 128);
    }
    let emberWarm = false;
    function embers() {
      const t = clock - phaseStart;
      const k = phase === 'globe' ? clamp01((t - 150) / 900) : phase === 'scatter' ? 1 - clamp01(t / 350) : 0; // only once the skull has formed
      if (!emberWarm) { emberWarm = true; ctx.globalAlpha = 0.004; ctx.drawImage(ember, 0, 0, 4, 4); ctx.globalAlpha = 1; }
      if (k <= 0) return;
      const flick = 0.78 + 0.14 * Math.sin(clock * 0.0047) + 0.08 * Math.sin(clock * 0.0131 + 2);
      ctx.globalAlpha = Math.min(1, k * flick);
      for (const so of sockets) {
        const g = globePoint(so, angleNow), r = R * 0.2;
        ctx.drawImage(ember, g.x - r, g.y - r, r * 2, r * 2);
      }
      ctx.globalAlpha = 1;
    }

    function frame(now) {
      if (finished) return;
      const dt = last ? Math.min(now - last, CONFIG.maxFrameStep) : 0;
      last = now;
      clock += dt;
      frameDt = dt;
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
