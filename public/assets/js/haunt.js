// The moving horror for the haunted looks (haunt.css has the colours and the restyle). Everything here is
// decoration: aria-hidden, click-through, behind the content or (the lamp) faint on top of it.
// Nothing flashes: the 404's sputter is a jump, not a flash.
// Reduced motion: no rain, no sputter; the eyes stay still and the lamp stays put.

const root = document.documentElement;
const look = root.dataset.look;
const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
const FINE = matchMedia('(pointer: fine)').matches;

const div = (cls, parent) => { const d = document.createElement('div'); d.className = cls; parent.appendChild(d); return d; };
let seed = [...location.pathname].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 404) || 404;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

export function initHaunt() {
  if (look !== 'seance') return;
  const back = document.createElement('div');
  back.className = 'haunt-fx'; back.setAttribute('aria-hidden', 'true');
  document.body.prepend(back); // first in the body, so every positioned section paints over it
  const top = div('haunt-fx haunt-top', document.body); top.setAttribute('aria-hidden', 'true');

  div('haunt-candle', back);
  rain(back);
  div('haunt-fog', back); div('haunt-fog b', back);
  eyes(back, 13);
  lamp(top);
  sputter(15000, 26000);
}

// ---------- the lamp: darkness that follows the cursor ----------
// A small canvas (a quarter of the screen's resolution) stretched over the screen: the gradient is soft, so it
// looks the same. (It was a 300vmax square moved by a transform: a 4,320 px layer, up to ~160 MB of GPU tiles.)
// Redrawn only when the cursor moves, at most once a frame.
function lamp(parent) {
  if (!FINE) return;
  const l = document.createElement('canvas');
  l.className = 'haunt-lamp'; parent.appendChild(l);
  const c = l.getContext('2d');
  const Q = 4; // canvas pixels per CSS pixel: 1/Q
  let x = innerWidth / 2, y = innerHeight * 0.4, pend = false;
  const put = () => {
    pend = false;
    const w = Math.ceil(innerWidth / Q), h = Math.ceil(innerHeight / Q);
    if (l.width !== w || l.height !== h) { l.width = w; l.height = h; }
    // the same stops as before, on a radius of 150vmax: clear in the middle, at most 36% dark
    const R = 1.5 * Math.max(innerWidth, innerHeight) / Q, g = c.createRadialGradient(x / Q, y / Q, 0, x / Q, y / Q, R);
    g.addColorStop(0, 'rgba(8, 1, 3, 0)'); g.addColorStop(0.09, 'rgba(8, 1, 3, 0)');
    g.addColorStop(0.15, 'rgba(8, 1, 3, .14)'); g.addColorStop(0.24, 'rgba(8, 1, 3, .3)'); g.addColorStop(1, 'rgba(8, 1, 3, .36)');
    c.clearRect(0, 0, w, h); c.fillStyle = g; c.fillRect(0, 0, w, h);
  };
  put();
  addEventListener('resize', () => { if (!pend) { pend = true; requestAnimationFrame(put); } }, { passive: true });
  addEventListener('pointermove', (e) => { x = e.clientX; y = e.clientY; l.style.opacity = ''; if (!pend) { pend = true; requestAnimationFrame(put); } }, { passive: true });
  // keyboard users get the whole page lit
  addEventListener('keydown', (e) => { if (e.key === 'Tab') l.style.opacity = '0'; });
}

// ---------- eyes in the dark ----------
function eyes(parent, n) {
  const pairs = [];
  for (let i = 0; i < n; i++) {
    const e = div('haunt-eye', parent);
    e.innerHTML = '<i></i><i></i>';
    e.style.setProperty('--d', `${(-rnd() * 7).toFixed(2)}s`);
    e.style.setProperty('--o', (0.7 + rnd() * 0.3).toFixed(2));
    // sizes from far away to uncomfortably close; every pair is red (the user's call: no blue eyes)
    const s = 0.75 + rnd() * rnd() * 1.9; e.style.scale = s.toFixed(2); e.style.gap = `${Math.round(10 + s * 6)}px`;
    rnd(); // keeps the same positions and sizes as before for every address
    pairs.push({ e, x: 0, y: 0 });
  }
  const place = (p) => {
    p.x = Math.round((0.04 + rnd() * 0.9) * innerWidth); p.y = Math.round((0.18 + rnd() * 0.74) * innerHeight);
    p.e.style.left = `${p.x}px`; p.e.style.top = `${p.y}px`;
  };
  pairs.forEach(place);
  if (RM) { pairs.forEach((p) => p.e.classList.add('open')); return; }
  // each pair opens after a while, watches, shuts, and turns up somewhere else
  pairs.forEach((p, i) => {
    const cycle = () => {
      p.e.classList.add('open');
      setTimeout(() => { p.e.classList.remove('open'); setTimeout(() => { place(p); cycle(); }, 2600 + rnd() * 6000); }, 9000 + rnd() * 9000);
    };
    // the first few open soon, the rest one by one, so the dark fills up while you read
    setTimeout(cycle, 2500 + i * (n > 6 ? 1700 : 3500) + rnd() * 3000);
  });
  // The eyes glance at the cursor about 8 times a second (the pupils' .4 s ease smooths it), only the open ones,
  // and only what changed is written. (Every pair on every mouse frame cost ~30 fps with 13 pairs.)
  let mx = -999, my = -999, timer = 0;
  const follow = () => {
    timer = 0;
    for (const p of pairs) {
      if (!p.e.classList.contains('open')) continue;
      const dx = mx - p.x, dy = my - p.y, d = Math.hypot(dx, dy) || 1;
      const shy = d < 150;
      if (shy !== p.shy) { p.shy = shy; p.e.classList.toggle('shy', shy); }
      const k = Math.min(1, d / 400);
      const px = Math.round((dx / d) * 4 * k * 2) / 2, py = Math.round((dy / d) * 1.5 * k * 2) / 2;
      if (px !== p.px) { p.px = px; p.e.style.setProperty('--px', `${px}px`); }
      if (py !== p.py) { p.py = py; p.e.style.setProperty('--py', `${py}px`); }
    }
  };
  addEventListener('pointermove', (e) => { mx = e.clientX; my = e.clientY; if (!timer) timer = setTimeout(follow, 120); }, { passive: true });
}

// ---------- the 404 sputters now and then ----------
function sputter(min, max) {
  if (RM) return;
  const d = document.querySelector('.digits');
  if (!d) return;
  const go = () => {
    if (!document.hidden) { d.classList.remove('sputter'); void d.offsetWidth; d.classList.add('sputter'); setTimeout(() => d.classList.remove('sputter'), 460); }
    setTimeout(go, min + Math.random() * (max - min));
  };
  setTimeout(go, min);
}

// ---------- rain on the glass ----------
// Two tiled layers of streaks (near and far), each slid down-and-right by exactly one tile, forever: the GPU moves
// them and nothing is redrawn. The tile's own shape is the wind: a tile w wide and h tall moves (w, h) per loop, and
// every streak leans by w/h, so streaks travel along their own length. The layers stay axis-aligned (a tilted
// full-screen layer is much slower to composite). Each streak is drawn with its wrapped copies, so tiles meet without
// a seam. (It was a canvas redrawn every frame, about 3 million pixels at 1.5x: Séance fell to 40-50 fps.)
function rain(parent) {
  if (RM) return;
  const wrap = div('haunt-rain', parent);
  const tile = (w, h, n, len, alpha, width) => {
    const k = w / h;
    let lines = '';
    for (let i = 0; i < n; i++) {
      const l = len[0] + rnd() * (len[1] - len[0]);
      const x = rnd() * w, y = rnd() * h;
      const a = (alpha[0] + rnd() * (alpha[1] - alpha[0])).toFixed(2);
      const c = rnd() < 0.2 ? '225,215,255' : '255,215,225'; // a few cold drops
      for (const ox of [-w, 0, w]) for (const oy of [-h, 0, h]) {
        const x1 = x + ox, y1 = y + oy;
        lines += `<line x1='${x1.toFixed(1)}' y1='${y1.toFixed(1)}' x2='${(x1 + k * l).toFixed(1)}' y2='${(y1 + l).toFixed(1)}' stroke='rgba(${c},${a})' stroke-width='${width}' stroke-linecap='round'/>`;
      }
    }
    return `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='${w}' height='${h}'>${lines}</svg>`)}")`;
  };
  // half-height tiles (and half the streaks, and half the loop time): the same rain, ~10 MB less layer memory
  const far = div('haunt-rain-layer far', wrap); far.style.backgroundImage = tile(90, 320, 11, [8, 18], [0.12, 0.24], 0.9);
  const near = div('haunt-rain-layer near', wrap); near.style.backgroundImage = tile(130, 465, 7, [18, 40], [0.18, 0.36], 1.3);
  const pool = div('haunt-ripples', parent);
  for (let i = 0; i < 12; i++) {
    const r = div('haunt-ripple', pool);
    r.style.left = `${(3 + rnd() * 94).toFixed(1)}%`; r.style.top = `${(78 + rnd() * 20).toFixed(1)}%`;
    r.style.animationDelay = `${(-rnd() * 2.4).toFixed(2)}s`; r.style.animationDuration = `${(1.6 + rnd() * 1.4).toFixed(2)}s`;
  }
}
