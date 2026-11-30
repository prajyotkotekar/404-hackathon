// Blood for the opening, drawn on the globe's canvas.
//   draw(ctx, dt)  behind the dots: the pool, the drips, the falling drops, the splashes, the floor
// (the red glow under the pool and the dark closing in from the corners are still CSS layers on #intro, haunt.css)
//
// What happens: blood pours in along the top of the screen and keeps throbbing, faintly, like a pulse. Under it,
// drips form one at a time (never all at once): a pear-shaped bead swells where the pool sags, wobbles, stretches
// down on a thin neck and lets go. The neck snaps and throws off a droplet or two, and what's left springs back up.
// Every so often one gushes. A few long runs crawl down the wall and keep dripping from their tips. Each drop
// stretches as it speeds up and bursts on the floor into splashes that land in a growing puddle.
//
// Cost: the pool is one stretched image; round things are plain ellipses, each neck and drop tail a small path, glints
// and rims stamped images, the wet streaks thin rectangles (see draw()). No blur, no shadows, no filters.

const rnd = (a, b) => a + Math.random() * (b - a);
const easeOut = (k) => 1 - Math.pow(1 - k, 3);
const easeOutBack = (k) => 1 + 2.2 * Math.pow(k - 1, 3) + 1.2 * Math.pow(k - 1, 2);

const RED = 'rgb(138, 9, 28)';
const GLINT = 'rgba(255, 196, 204, 0.55)';

export function createBlood() {
  let W = 0, H = 0, u = 1, step = 4, depth = 30;
  let edge = new Float32Array(0), anchors = [], drops = [], specks = [], puddles = [];
  let fillGrad = null, clock = 0, gushAt = 6, mul = 1;

  // how far the pool hangs down at x, right now (pours in, throbs, and sags under a heavy bead)
  const edgeAt = (x) => edge[Math.max(0, Math.min(edge.length - 1, Math.round(x / step)))] * mul;
  // a bead moving down this fast is pulled this long (0 round .. 1 fully stretched); a drop starts with the same
  const stretchOf = (vel) => Math.max(0, Math.min(1, (vel || 0) / (170 * u)));
  // one shape for a hanging bead and a falling drop, so letting go never changes it: w = wobble, e = stretch
  const blob = (ctx, x, y, r, w, e) => { ctx.beginPath(); ctx.ellipse(x, y, r * (1 + w) * (1 - 0.12 * e), r * (1 - w) * 1.08 * (1 + 0.24 * e), 0, 0, Math.PI * 2); ctx.fill(); };

  function layout(ctx, w, h) {
    const first = !W;
    W = w; H = h; u = Math.max(0.8, Math.min(1.6, Math.min(W, H) / 720));
    depth = Math.max(30, H * 0.075);
    edge = new Float32Array(Math.ceil(W / step) + 2);
    const ph = [rnd(0, 6), rnd(0, 6), rnd(0, 6)];
    for (let i = 0; i < edge.length; i++) {
      const x = i * step;
      edge[i] = depth * (0.68 + 0.22 * Math.sin(x * 0.0072 + ph[0]) + 0.14 * Math.sin(x * 0.019 + ph[1]) + 0.07 * Math.sin(x * 0.053 + ph[2]));
    }
    const n = Math.max(6, Math.round(W / 85));
    const old = anchors;
    anchors = [];
    for (let k = 0; k < n; k++) {
      const x = ((k + 0.5) / n + rnd(-0.28, 0.28) / n) * W;
      const run = Math.random() < 0.22;
      const r = rnd(4.2, 7.2) * u;
      anchors.push({
        x, r, r0: r, run, bead: 0, len: 0, bend: rnd(-0.05, 0.05), sq: 0, sqv: 0, gush: false,
        maxLen: run ? rnd(0.12, 0.34) * H : rnd(12, 42) * u, state: 'wait', t: 0,
        wait: first ? 0.9 + Math.random() * n * 0.3 : (old[k]?.wait ?? rnd(0.5, 3)),
      });
      for (let i = Math.max(0, Math.floor((x - r * 6) / step)); i <= Math.min(edge.length - 1, Math.ceil((x + r * 6) / step)); i++) {
        const d = (i * step - x) / (r * 2.8);
        edge[i] += r * 2.2 * Math.exp(-d * d);
      }
    }
    drops = []; specks = []; puddles = [];
    const grad = (c) => {
      const g = c.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, '#250004');
      g.addColorStop(0.045, '#5e0211');
      g.addColorStop(0.09, '#86081b');
      g.addColorStop(0.5, '#8f0b1e');
      g.addColorStop(1, '#6a0514');
      return g;
    };
    fillGrad = grad(ctx);
    paintPool(ctx.getTransform().a || 1, grad);
    sprites(ctx.getTransform().a || 1);
  }

  // The pool along the top, its dark lip and its sheen are painted once into a small image (the screen's width, the
  // pool's depth) and stretched to the pulse every frame: the pool only ever changes height. Stroking and filling that
  // long edge every frame was most of the opening's cost (two ~360-point strokes with round joins and a big fill).
  let pool = null, poolH = 0;
  function paintPool(dpr, grad) {
    let max = 0;
    for (const v of edge) max = Math.max(max, v);
    poolH = Math.ceil(max + 4 * u + 2);
    pool ||= document.createElement('canvas');
    pool.width = Math.ceil(W * dpr); pool.height = Math.ceil(poolH * dpr);
    const p = pool.getContext('2d');
    p.setTransform(dpr, 0, 0, dpr, 0, 0);
    p.fillStyle = grad(p);
    p.beginPath();
    p.moveTo(0, -2);
    for (let i = 0; i < edge.length; i++) p.lineTo(i * step, edge[i]);
    p.lineTo(W, -2);
    p.closePath();
    p.fill();
    p.lineJoin = 'round';
    p.strokeStyle = 'rgba(28, 0, 5, 0.6)';
    p.lineWidth = 2.4 * u;
    p.beginPath();
    for (let i = 0; i < edge.length; i += 2) { const y = edge[i] - 1; if (i) p.lineTo(i * step, y); else p.moveTo(0, y); }
    p.stroke();
    p.strokeStyle = 'rgba(255, 130, 142, 0.22)';
    p.lineWidth = 1.2 * u;
    p.beginPath();
    for (let i = 0; i < edge.length; i += 2) { const y = edge[i] - 5 * u; if (i) p.lineTo(i * step, y); else p.moveTo(0, y); }
    p.stroke();
  }

  function release(a) {
    const top = edgeAt(a.x), x2 = a.x + a.bend * a.len, y = top + a.len;
    // The drop leaves exactly where the bead was, the same size, already moving as fast as the bead was stretching:
    // no jump, no stop-then-fall. It keeps a little of the bead's stretch and wobbles round as it falls (age).
    const v = Math.max(24 * u, a.vel || 0);
    drops.push({ x: x2, y, r: a.bead, vy: v, big: a.gush, age: 0, st0: stretchOf(a.vel) });
    // the thread snaps: a droplet or two break off behind the drop, slower, so they trail it
    const sats = a.gush ? 3 : 1 + (Math.random() < 0.5 ? 1 : 0);
    for (let s = 0; s < sats; s++) drops.push({ x: x2 + rnd(-0.6, 0.6), y: y - a.bead * (1 + s * 0.9), r: a.bead * rnd(0.2, 0.34), vy: v * rnd(0.3, 0.55), sat: true, age: 0 });
    a.sqv -= 2.2; // what's left wobbles
    a.bead = 0; a.t = 0; a.vel = 0;
    if (a.gush) { a.gush = false; a.r = a.r0; }
    if (a.run) { a.state = 'wait'; a.wait = rnd(1.2, 3.4); }
    else { a.state = 'retract'; a.from = a.len; a.dur = rnd(0.45, 0.7); }
  }

  function splash(x, r, big) {
    const n = (big ? 9 : 4) + Math.floor(Math.random() * 4);
    for (let i = 0; i < n; i++) {
      const dir = Math.random() < 0.5 ? -1 : 1;
      specks.push({ x, y: H - 2, r: r * rnd(0.14, 0.36), vx: dir * rnd(60, big ? 380 : 260) * u, vy: -rnd(120, big ? 480 : 340) * u });
    }
    // the puddle: grows where it lands, joins a neighbour if it's close
    const near = puddles.find((p) => Math.abs(p.x - x) < p.w + r * 2);
    if (near) { near.w = Math.min(130 * u, near.w + r * 1.3); near.h = Math.min(14 * u, near.h + r * 0.18); near.x += (x - near.x) * 0.15; }
    else { puddles.push({ x, w: r * (big ? 5 : 3.2), h: r * 0.9, ww: 0 }); if (puddles.length > 28) puddles.shift(); }
  }

  function update(dt) {
    clock += dt;
    // pour in over the first 1.3 s, then a faint double throb every 1.6 s, like a pulse
    const p = clock % 1.6, pulse = Math.exp(-Math.pow(p / 0.11, 2)) + 0.55 * Math.exp(-Math.pow((p - 0.27) / 0.11, 2));
    mul = easeOut(Math.min(1, clock / 1.3)) * (1 + 0.045 * pulse);
    // now and then one drip gushes: a fat bead, fast, a big drop and a big splash
    if (clock > gushAt) {
      gushAt = clock + rnd(5, 9);
      const free = anchors.filter((a) => !a.run && a.state === 'wait');
      const a = free[Math.floor(Math.random() * free.length)];
      if (a) { a.gush = true; a.r = a.r0 * 1.7; a.wait = a.t; }
    }
    for (const a of anchors) {
      a.t += dt;
      const len0 = a.len;
      // the bead's wobble: a damped spring, about 5 Hz, a few swings to rest (small steps keep it steady on a slow frame)
      for (let s = dt; s > 1e-6; s -= 1 / 240) {
        const h = Math.min(s, 1 / 240);
        a.sqv += (-1000 * a.sq - 13 * a.sqv) * h; a.sq += a.sqv * h;
      }
      if (a.state === 'wait') {
        if (a.t >= a.wait && clock > 0.9) { a.state = 'swell'; a.t = 0; a.dur = a.gush ? rnd(0.5, 0.8) : rnd(1.2, 2.4); }
      } else if (a.state === 'swell') {
        const k = Math.min(1, a.t / a.dur);
        a.bead = a.r * easeOut(k) * (1 + 0.06 * Math.sin(a.t * 9) * (1 - k));
        if (!a.run || a.len < a.maxLen) a.len = Math.max(a.len, a.r * 1.5 * k);
        if (k >= 1) {
          a.state = 'creep'; a.t = 0; a.from = a.len;
          a.crawl = a.run && a.len < a.maxLen;
          a.dur = a.crawl ? rnd(4, 9) : a.gush ? rnd(0.3, 0.45) : rnd(0.7, 1.3);
          a.sqv += 0.9;
        }
      } else if (a.state === 'creep') {
        const k = Math.min(1, a.t / a.dur), to = a.gush ? a.maxLen * 1.6 : a.maxLen;
        // A drip doesn't slow down before it falls: the bead sags, the neck thins and it goes faster and faster until
        // it lets go (k², so it leaves at full speed). A long run crawls down the wall evenly instead.
        a.len = a.from + (to - a.from) * (a.crawl ? k * k * (3 - 2 * k) : k * k);
        if (k >= 1) release(a);
      } else if (a.state === 'retract') {
        // what's left of the thread springs back into the pool: quick, then settles
        const k = Math.min(1, a.t / a.dur);
        a.len = Math.max(0, a.from * (1 - easeOutBack(k)));
        if (k >= 1) { a.state = 'wait'; a.t = 0; a.len = 0; a.wait = rnd(0.9, 4); }
      }
      if (a.state !== 'retract') a.vel = dt > 0 ? (a.len - len0) / dt : 0; // how fast the bead is moving down
    }
    const g = 1500 * u, floor = H - 2;
    for (const d of drops) {
      d.age += dt;
      d.y += (d.vy + g * dt * 0.5) * dt; d.vy += g * dt; // exact for constant gravity, so it falls the same at any frame rate
      if (d.y + d.r >= floor && !d.dead) { d.dead = true; if (!d.sat || d.r > 2 * u) splash(d.x, d.r, d.big); }
    }
    drops = drops.filter((d) => !d.dead);
    for (const s of specks) {
      s.vy += g * dt; s.x += s.vx * dt; s.y += s.vy * dt;
      if (s.vy > 0 && s.y >= floor) { s.dead = true; if (s.r > 1.6 * u && puddles.length < 28) puddles.push({ x: s.x, w: s.r * 2.2, h: s.r * 0.7, ww: 0 }); }
    }
    specks = specks.filter((s) => !s.dead && s.x > -20 && s.x < W + 20);
    for (const p of puddles) p.ww += (p.w - p.ww) * Math.min(1, dt * 6);
  }

  function draw(ctx, dt) {
    if (!W) return;
    update(Math.min(dt, 0.05));
    // Shapes are drawn as many small, simple pieces. Every round thing (beads, specks, puddles, the drops' heads) is its
    // own ellipse, each neck and each drop's tail its own small path. Glints and rims are stamped images. (It was one big path of necks, beads, specks and puddles, plus
    // stroked arcs and ellipses: Chrome re-triangulated them on the CPU every frame, ~7 ms a frame at 2x, which is
    // what made the opening stutter once the floor filled up.) The fills are opaque, so drawing the pieces one by one
    // gives the same union as the single path did.
    const oval = (x, y, rx, ry) => { ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); ctx.fill(); };
    // ---- the pool (painted once, stretched to the pulse), then the hanging drips, specks and puddles ----
    if (mul > 0.01) ctx.drawImage(pool, 0, 0, pool.width, pool.height, 0, 0, W, poolH * mul);
    ctx.fillStyle = fillGrad;
    for (const a of anchors) {
      if (a.len < 0.5 && a.bead < 0.3) continue;
      const top = edgeAt(a.x) - 4, tip = top + 4 + a.len, x2 = a.x + a.bend * a.len;
      const b = Math.max(a.bead, 1.3 * u), neck = Math.max(1.2 * u, (a.run ? 0.34 : 0.42) * a.r * (a.gush ? 1.5 : 1)), wTop = a.r * 1.7;
      // the neck flares out of the pool, thins, then swells into the bead (pear shape)
      ctx.beginPath();
      ctx.moveTo(a.x - wTop, top);
      ctx.bezierCurveTo(a.x - wTop * 0.35, top + 3, a.x - neck, top + a.len * 0.25, x2 - neck, tip - b * 0.9);
      ctx.lineTo(x2 + neck, tip - b * 0.9);
      ctx.bezierCurveTo(a.x + neck, top + a.len * 0.25, a.x + wTop * 0.35, top + 3, a.x + wTop, top);
      ctx.closePath();
      ctx.fill();
      const sq = Math.max(-0.25, Math.min(0.25, a.sq));
      blob(ctx, x2, tip, b, sq, a.state === 'creep' ? stretchOf(a.vel) : 0);
    }
    for (const s of specks) oval(s.x, s.y, s.r, s.r);
    for (const p of puddles) if (p.ww >= 0.5) oval(p.x, H + 1, p.ww, p.h); // its lower half is below the screen

    // ---- falling drops: a round head and a tail that grows and fades with speed ----
    for (const d of drops) {
      const s = Math.min(1, d.vy / (900 * u)), r = d.r, tail = r * (0.9 + (d.sat ? 1.5 : 4.5) * s);
      const tg = ctx.createLinearGradient(0, d.y - tail, 0, d.y);
      tg.addColorStop(0, 'rgba(140, 9, 28, 0)');
      tg.addColorStop(0.55, 'rgba(140, 9, 28, 0.8)');
      tg.addColorStop(1, RED);
      ctx.fillStyle = tg;
      ctx.beginPath(); // the tail: a convex teardrop from the head's widest point up to its tip
      ctx.moveTo(d.x + r * 0.96, d.y);
      ctx.bezierCurveTo(d.x + r * 0.9, d.y - r * 0.9, d.x + r * 0.25, d.y - tail * 0.7, d.x, d.y - tail);
      ctx.bezierCurveTo(d.x - r * 0.25, d.y - tail * 0.7, d.x - r * 0.9, d.y - r * 0.9, d.x - r * 0.96, d.y);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = RED;
      // leaves as stretched as the bead was, pulls round, wobbling a few times as it settles (surface tension)
      const e = Math.max((d.st0 || 0) * Math.exp(-d.age * 7), s * 0.7);
      const w = d.sat ? 0 : 0.11 * Math.exp(-d.age * 5) * Math.sin(d.age * 38);
      blob(ctx, d.x, d.y, r, w, e);
    }

    // ---- wet: light down the left of each neck (the pool's lip and sheen are in its image): thin rectangles ----
    ctx.fillStyle = 'rgba(255, 130, 142, 0.22)';
    const lw = 1.2 * u;
    for (const a of anchors) {
      if (a.len < 6 * u) continue;
      const top = edgeAt(a.x), x2 = a.x + a.bend * a.len, n = (a.run ? 0.34 : 0.42) * a.r;
      const x0 = a.x - n * 0.45, y0 = top + 2, x1 = x2 - n * 0.45, y1 = top + a.len - a.bead * 1.2;
      const len = Math.hypot(x1 - x0, y1 - y0);
      if (len < 0.5) continue;
      ctx.save(); ctx.translate(x0, y0); ctx.rotate(Math.atan2(x0 - x1, y1 - y0));
      ctx.fillRect(-lw / 2, 0, lw, len);
      ctx.restore();
    }
    // glints on every bead, every drop, every puddle; a rim of reflected light low on each bead
    for (const a of anchors) if (a.bead > 1.5 * u) stamp(ctx, glintImg, a.x + a.bend * a.len - a.bead * 0.36, edgeAt(a.x) + a.len - a.bead * 0.38, a.bead * 0.26);
    for (const d of drops) if (d.r > 1.5 * u) stamp(ctx, glintImg, d.x - d.r * 0.34, d.y - d.r * 0.2, d.r * 0.25);
    for (const p of puddles) if (p.ww > 4 * u) stamp(ctx, glintImg, p.x - p.ww * 0.3, H - p.h * 0.55, Math.min(p.ww * 0.18, 5 * u));
    for (const a of anchors) if (a.bead >= 2.5 * u) stamp(ctx, rimImg, a.x + a.bend * a.len, edgeAt(a.x) + a.len, a.bead * 0.75 * RIM_PAD);
  }

  // The glint (an ellipse, 0.7 as tall as wide, tilted) and the rim (an arc from 0.3 to 1.5 rad) as small images,
  // drawn once per size of screen. stamp() centres one on (x, y), r = its radius.
  const RIM_PAD = 1.25; // the rim image has room around the arc for its stroke
  let glintImg = null, rimImg = null;
  function sprites(dpr) {
    const S = Math.ceil(48 * dpr);
    glintImg = document.createElement('canvas'); glintImg.width = glintImg.height = S;
    let x = glintImg.getContext('2d');
    x.fillStyle = GLINT; x.beginPath(); x.ellipse(S / 2, S / 2, S / 2 - 1, (S / 2 - 1) * 0.7, -0.6, 0, Math.PI * 2); x.fill();
    rimImg = document.createElement('canvas'); rimImg.width = rimImg.height = S;
    x = rimImg.getContext('2d');
    const R = S / 2 / RIM_PAD, k = R / (0.75 * 6 * u); // drawn for a typical bead (6u); the line scales with the bead
    x.strokeStyle = 'rgba(255, 70, 90, 0.35)'; x.lineWidth = Math.max(0.8, 0.9 * u) * k;
    x.beginPath(); x.arc(S / 2, S / 2, R, 0.3, 1.5); x.stroke();
  }
  function stamp(ctx, img, x, y, r) { if (img && r > 0.2) ctx.drawImage(img, x - r, y - r, r * 2, r * 2); }

  return { layout, draw };
}
