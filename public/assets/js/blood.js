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
// Cost: the pool is one stretched image; one fill for the hanging drips, one per falling drop (its tail fades), a
// handful of short strokes for the wet highlights. No blur, no shadows, no filters.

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
    drops.push({ x: x2, y: y + a.bead * 0.3, r: a.bead * 0.95, vy: 30 * u, big: a.gush });
    // the thread snaps: a droplet or two break off behind the drop
    const sats = a.gush ? 3 : 1 + (Math.random() < 0.5 ? 1 : 0);
    for (let s = 0; s < sats; s++) drops.push({ x: x2 + rnd(-0.6, 0.6), y: y - a.bead * (0.8 + s * 0.9), r: a.bead * rnd(0.2, 0.34), vy: 10 * u, sat: true });
    a.sqv -= 7; // what's left wobbles
    a.bead = 0; a.t = 0;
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
      // the bead's wobble: a damped spring
      a.sqv += (-90 * a.sq - 7 * a.sqv) * dt; a.sq += a.sqv * dt * 0.02;
      if (a.state === 'wait') {
        if (a.t >= a.wait && clock > 0.9) { a.state = 'swell'; a.t = 0; a.dur = a.gush ? rnd(0.5, 0.8) : rnd(1.2, 2.4); }
      } else if (a.state === 'swell') {
        const k = Math.min(1, a.t / a.dur);
        a.bead = a.r * easeOut(k) * (1 + 0.06 * Math.sin(a.t * 9) * (1 - k));
        if (!a.run || a.len < a.maxLen) a.len = Math.max(a.len, a.r * 1.5 * k);
        if (k >= 1) {
          a.state = 'creep'; a.t = 0; a.from = a.len;
          a.dur = a.run && a.len < a.maxLen ? rnd(4, 9) : a.gush ? rnd(0.25, 0.4) : rnd(0.55, 1.1);
          a.sqv += 3;
        }
      } else if (a.state === 'creep') {
        const k = Math.min(1, a.t / a.dur);
        a.len = a.from + ((a.gush ? a.maxLen * 1.6 : a.maxLen) - a.from) * easeOut(k);
        if (k >= 1) release(a);
      } else if (a.state === 'retract') {
        const k = Math.min(1, a.t / a.dur);
        a.len = Math.max(0, a.from * (1 - easeOutBack(k)));
        if (k >= 1) { a.state = 'wait'; a.t = 0; a.len = 0; a.wait = rnd(0.9, 4); }
      }
    }
    const g = 1500 * u, floor = H - 2;
    for (const d of drops) {
      d.vy += g * dt; d.y += d.vy * dt;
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
    // ---- the pool (painted once, stretched to the pulse), then the hanging drips, specks and puddles: one fill ----
    if (mul > 0.01) ctx.drawImage(pool, 0, 0, pool.width, pool.height, 0, 0, W, poolH * mul);
    ctx.fillStyle = fillGrad;
    ctx.beginPath();
    for (const a of anchors) {
      if (a.len < 0.5 && a.bead < 0.3) continue;
      const top = edgeAt(a.x) - 4, tip = top + 4 + a.len, x2 = a.x + a.bend * a.len;
      const b = Math.max(a.bead, 1.3 * u), neck = Math.max(1.2 * u, (a.run ? 0.34 : 0.42) * a.r * (a.gush ? 1.5 : 1)), wTop = a.r * 1.7;
      // the neck flares out of the pool, thins, then swells into the bead (pear shape)
      ctx.moveTo(a.x - wTop, top);
      ctx.bezierCurveTo(a.x - wTop * 0.35, top + 3, a.x - neck, top + a.len * 0.25, x2 - neck, tip - b * 0.9);
      ctx.lineTo(x2 + neck, tip - b * 0.9);
      ctx.bezierCurveTo(a.x + neck, top + a.len * 0.25, a.x + wTop * 0.35, top + 3, a.x + wTop, top);
      ctx.closePath();
      const sq = Math.max(-0.25, Math.min(0.25, a.sq));
      ctx.moveTo(x2 + b * (1 + sq), tip);
      ctx.ellipse(x2, tip, b * (1 + sq), b * (1 - sq) * 1.08, 0, 0, Math.PI * 2, true); // same winding as the neck
    }
    for (const s of specks) { ctx.moveTo(s.x + s.r, s.y); ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2, true); }
    for (const p of puddles) { if (p.ww < 0.5) continue; ctx.moveTo(p.x + p.ww, H + 1); ctx.ellipse(p.x, H + 1, p.ww, p.h, 0, 0, Math.PI, true); }
    ctx.fill();

    // ---- falling drops: a round bottom and a tail that grows and fades with speed ----
    for (const d of drops) {
      const s = Math.min(1, d.vy / (900 * u)), r = d.r, tail = r * (0.9 + (d.sat ? 1.5 : 4.5) * s);
      const tg = ctx.createLinearGradient(0, d.y - tail, 0, d.y);
      tg.addColorStop(0, 'rgba(140, 9, 28, 0)');
      tg.addColorStop(0.55, 'rgba(140, 9, 28, 0.8)');
      tg.addColorStop(1, RED);
      ctx.fillStyle = tg;
      ctx.beginPath();
      ctx.moveTo(d.x + r * 0.96, d.y);
      ctx.ellipse(d.x, d.y, r * (1 - 0.12 * s), r * (1 + 0.08 * s), 0, 0, Math.PI);
      ctx.bezierCurveTo(d.x - r * 0.9, d.y - r * 0.9, d.x - r * 0.25, d.y - tail * 0.7, d.x, d.y - tail);
      ctx.bezierCurveTo(d.x + r * 0.25, d.y - tail * 0.7, d.x + r * 0.9, d.y - r * 0.9, d.x + r * 0.96, d.y);
      ctx.fill();
    }

    // ---- wet: light down the left of each neck (the pool's lip and sheen are in its image) ----
    ctx.strokeStyle = 'rgba(255, 130, 142, 0.22)';
    ctx.lineWidth = 1.2 * u;
    ctx.beginPath();
    for (const a of anchors) {
      if (a.len < 6 * u) continue;
      const top = edgeAt(a.x), x2 = a.x + a.bend * a.len, n = (a.run ? 0.34 : 0.42) * a.r;
      ctx.moveTo(a.x - n * 0.45, top + 2); ctx.lineTo(x2 - n * 0.45, top + a.len - a.bead * 1.2);
    }
    ctx.stroke();
    // glints: on every bead, every drop, every puddle
    ctx.fillStyle = GLINT;
    ctx.beginPath();
    const glint = (x, y, r) => { ctx.moveTo(x + r, y); ctx.ellipse(x, y, r, r * 0.7, -0.6, 0, Math.PI * 2); };
    for (const a of anchors) if (a.bead > 1.5 * u) glint(a.x + a.bend * a.len - a.bead * 0.36, edgeAt(a.x) + a.len - a.bead * 0.38, a.bead * 0.26);
    for (const d of drops) if (d.r > 1.5 * u) glint(d.x - d.r * 0.34, d.y - d.r * 0.2, d.r * 0.25);
    for (const p of puddles) if (p.ww > 4 * u) glint(p.x - p.ww * 0.3, H - p.h * 0.55, Math.min(p.ww * 0.18, 5 * u));
    ctx.fill();
    // a rim of reflected light low on each bead
    ctx.strokeStyle = 'rgba(255, 70, 90, 0.35)';
    ctx.lineWidth = Math.max(0.8, 0.9 * u);
    ctx.beginPath();
    for (const a of anchors) {
      if (a.bead < 2.5 * u) continue;
      const x2 = a.x + a.bend * a.len, y = edgeAt(a.x) + a.len;
      ctx.moveTo(x2 + a.bead * 0.75 * Math.cos(0.3), y + a.bead * 0.75 * Math.sin(0.3));
      ctx.arc(x2, y, a.bead * 0.75, 0.3, 1.5);
    }
    ctx.stroke();
  }

  return { layout, draw };
}
