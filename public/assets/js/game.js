// Ready or Not: a top-down hide-and-seek game that fits the 404 box.
//
// The map is a tile grid: three rooms (Server Room, Lost & Found, Office) joined by two corridors and
// a hallway that loops underneath. Each player carries a light. Walls stop light, so you only see what a
// light reaches; everything else stays dark, and players in the dark are not drawn.
//
// You are the cursor. The other player is the page itself (the "404").
//   mode "seek": the page hides inside a piece of furniture, you walk around and look inside things.
//   mode "hide": you hide (in furniture or just in the dark), the page counts to ten and hunts you.
//
// One requestAnimationFrame loop, no libraries. The map is painted once to an offscreen canvas; each
// frame draws the visible part of it, the players, then a fog layer with the lights cut out of it.
import * as sound from './sound.js';
import { tintMatrix, tintContext } from './tint.js';

// ---------- world ----------
const T = 40;                    // tile size, world units
const GW = 46, GH = 23;          // grid size, tiles
const WW = GW * T, WH = GH * T;  // world size
const NAV = 20;                  // path-finding cell
const NW = WW / NAV, NH = WH / NAV;

const SPEED = 190;               // your walking speed, units per second
const R_YOU = 200, R_SEEKER = 185, R_PEEK = 62, R_SNEAK = 72, R_HIDDEN = 92;
const HUNT_SECONDS = 45, HIDE_COUNT = 10, SEEK_COUNT = 3;
const HEAR = 220;                // how far the seeker hears your footsteps, through walls

// [area, x, y, w, h] in tiles. Areas never overlap.
const AREAS = [
  ['server', 2, 3, 12, 12], ['lost', 18, 2, 12, 14], ['office', 34, 4, 11, 12],
  ['corr', 14, 7, 4, 3], ['corr', 30, 9, 4, 3],
  ['hall', 6, 15, 3, 3], ['hall', 22, 16, 3, 2], ['hall', 38, 16, 3, 2], ['hall', 5, 18, 37, 3],
];
export const ROOM_NAMES = { server: 'Server Room', lost: 'Lost & Found', office: 'Office', hall: 'Hallway', corr: 'Corridor' };

// Everything the game says, in English. A host page can pass opts.t(key, vars) to translate; any key it
// doesn't know falls back to these. The page speaks in the first person: it is the other player.
export const GAME_TEXT = {
  'room.server': 'Server Room', 'room.lost': 'Lost & Found', 'room.office': 'Office', 'room.hall': 'Hallway', 'room.corr': 'Corridor',
  'where.rack': 'behind the server rack', 'where.hatch': 'under the floor hatch', 'where.cables': 'in the cable cupboard',
  'where.counter': 'behind the counter', 'where.exit': 'at the exit', 'where.table': 'under the big table',
  'where.boxes': 'behind the lost-property boxes', 'where.coat': 'behind the coat stand', 'where.terminal': 'under the desk',
  'where.cabinet': 'in the filing cabinet', 'where.copier': 'behind the copier', 'where.plant': 'behind the plant',
  'where.cooler': 'behind the water cooler', 'where.open': 'out in the open',
  'wrong.rack': "Just servers, humming. They don't know where I am either.",
  'wrong.hatch': 'Under the floor: dust, one lost packet. No page.',
  'wrong.cables': 'Cables. So many cables. None of them lead to me.',
  'wrong.counter': 'Behind the counter: a bell, a lost umbrella, a ticket for page 403.',
  'wrong.table': 'Under the table: crumbs. I am not a crumb.',
  'wrong.boxes': "Lost-property boxes. Every one says 'misc'.",
  'wrong.coat': 'A coat. Someone left it in 2019.',
  'wrong.terminal': 'Under the desk: one cable, one cold coffee, no page.',
  'wrong.cabinet': "Paperwork from 1993, alphabetised. I'm not filed under P.",
  'wrong.copier': 'The copier. Jammed, as always. Not me.',
  'wrong.plant': 'A plant. Thriving, unlike your URL.',
  'wrong.cooler': "The water cooler. Everyone talks here. Nobody's seen me.",
  'game.nothing': 'Nothing to look at here. Walk up to some furniture.',
  'game.hiding': "You're hiding {where}. Keep still and keep quiet.",
  'game.out': 'You came out.',
  'game.seekGo': 'Find me. Walk up to furniture and press E, or tap it, to look inside.',
  'game.hunt': 'Ready or not, here I come.',
  'game.seen': 'I see you. Run!',
  'game.lost': 'Lost you. Checking nearby.',
  'game.heard': 'I heard footsteps.',
  'game.checking': 'Checking {where}…',
  'game.moved': 'I heard you coming. I slipped out. Listen for footsteps.',
  'game.movedAway': 'I moved while you were gone.',
};
export function gameText(key, vars, t) {
  let out = t ? t(key, vars) : key;
  if (out === key || out == null) {
    out = GAME_TEXT[key] ?? key;
    if (vars) for (const k in vars) out = out.split(`{${k}}`).join(String(vars[k]));
  }
  return out;
}

const grid = new Uint8Array(GW * GH); // 0 = solid, otherwise area index + 1
AREAS.forEach(([, x, y, w, h], i) => {
  for (let ty = y; ty < y + h; ty++) for (let tx = x; tx < x + w; tx++) grid[ty * GW + tx] = i + 1;
});
const isFloor = (tx, ty) => tx >= 0 && ty >= 0 && tx < GW && ty < GH && grid[ty * GW + tx] > 0;
const areaAt = (x, y) => {
  const tx = Math.floor(x / T), ty = Math.floor(y / T);
  return isFloor(tx, ty) ? AREAS[grid[ty * GW + tx] - 1][0] : null;
};
const nearFloor = (tx, ty) => {
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) if (isFloor(tx + i, ty + j)) return true;
  return false;
};

// Furniture. r = rect [x, y, w, h], c = circle [cx, cy, radius]. Most of it is solid; light passes over it.
// A `spot` can be looked into (seek) or hidden in (hide). `use` = where you stand, `peek` = where eyes show.
const PROPS = [
  // Server Room
  { draw: 'console', r: [120, 124, 150, 44] },
  { draw: 'rack', r: [150, 230, 50, 240] },
  { draw: 'rack', r: [300, 230, 50, 240], spot: { key: 'rack', name: 'Server rack', where: 'behind the server rack', use: [276, 350], peek: [325, 242] } },
  { draw: 'rack', r: [440, 150, 50, 110] },
  { draw: 'hatch', r: [400, 380, 56, 56], solid: false, spot: { key: 'hatch', name: 'Floor hatch', where: 'under the floor hatch', use: [428, 408], peek: [428, 402] } },
  { draw: 'cupboard', r: [470, 480, 74, 100], spot: { key: 'cables', name: 'Cable cupboard', where: 'in the cable cupboard', use: [507, 458], peek: [507, 494] } },
  // Lost & Found
  { draw: 'counter', r: [760, 92, 150, 50], spot: { key: 'counter', name: 'Counter', where: 'behind the counter', use: [835, 164], peek: [800, 102] } },
  { draw: 'door', r: [1118, 40, 54, 42], solid: false, spot: { key: 'exit', name: 'Exit door', where: 'at the exit', use: [1145, 106], peek: [1145, 70], exit: true } },
  { draw: 'table', c: [850, 300, 60] },
  { draw: 'table', c: [1070, 330, 60] },
  { draw: 'cloth', c: [905, 505, 60], spot: { key: 'table', name: 'Big table', where: 'under the big table', use: [905, 584], peek: [905, 476] } },
  { draw: 'boxes', r: [735, 560, 80, 72], spot: { key: 'boxes', name: 'Lost-property boxes', where: 'behind the lost-property boxes', use: [775, 542], peek: [760, 570] } },
  { draw: 'coat', c: [1168, 606, 18], spot: { key: 'coat', name: 'Coat stand', where: 'behind the coat stand', use: [1130, 592], peek: [1168, 594] } },
  // Office
  { draw: 'rug', c: [1580, 430, 1], solid: false },
  { draw: 'desk', r: [1400, 176, 130, 52], spot: { key: 'terminal', name: 'Desk', where: 'under the desk', use: [1508, 258], peek: [1440, 222] } },
  { draw: 'chair', c: [1450, 254, 14] },
  { draw: 'desk', r: [1600, 176, 130, 52] },
  { draw: 'chair', c: [1665, 254, 14] },
  { draw: 'cabinet', r: [1744, 330, 50, 110], spot: { key: 'cabinet', name: 'Filing cabinet', where: 'in the filing cabinet', use: [1716, 385], peek: [1752, 348] } },
  { draw: 'copier', r: [1390, 540, 84, 70], spot: { key: 'copier', name: 'Copier', where: 'behind the copier', use: [1432, 522], peek: [1468, 552] } },
  { draw: 'plant', c: [1768, 604, 20], spot: { key: 'plant', name: 'Plant', where: 'behind the plant', use: [1728, 592], peek: [1768, 592] } },
  // Hallway
  { draw: 'vending', r: [600, 722, 64, 30] },
  { draw: 'cooler', c: [1250, 744, 17], spot: { key: 'cooler', name: 'Water cooler', where: 'behind the water cooler', use: [1250, 784], peek: [1250, 736] } },
];

const SOLIDS = PROPS.filter((p) => p.solid !== false);
// The spot the page hides in on the first round for a given seed (the hash of the broken URL).
export function hideSpotFor(seed) { const s = HIDE_SPOTS_OF(seed); return { key: s.key, area: s.area }; }
const HIDE_SPOTS_OF = (seed) => HIDE_SPOTS[(seed >>> 0) % HIDE_SPOTS.length];
export const SPOTS = PROPS.filter((p) => p.spot).map((p, i) => ({
  i, prop: p, key: p.spot.key, name: p.spot.name, where: p.spot.where, exit: !!p.spot.exit,
  use: { x: p.spot.use[0], y: p.spot.use[1] }, peek: { x: p.spot.peek[0], y: p.spot.peek[1] },
  area: areaAt(p.spot.use[0], p.spot.use[1]),
}));
const HIDE_SPOTS = SPOTS.filter((s) => !s.exit);

// Where the seeker wanders between spot checks.
const WAYPOINTS = [[250, 180], [420, 330], [260, 540], [960, 170], [960, 410], [1150, 470], [790, 440], [1570, 300], [1600, 500],
  [1420, 420], [300, 780], [700, 790], [1100, 790], [1500, 790], [640, 340], [1280, 420]].map(([x, y]) => ({ x, y }));

// ---------- geometry ----------
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
function rectDist(x, y, rx, ry, rw, rh) {
  const dx = Math.max(rx - x, 0, x - (rx + rw)), dy = Math.max(ry - y, 0, y - (ry + rh));
  return Math.hypot(dx, dy);
}
function shapeDist(p, x, y) {
  return p.c ? Math.max(0, Math.hypot(x - p.c[0], y - p.c[1]) - p.c[2]) : rectDist(x, y, ...p.r);
}
function shapeHas(p, x, y, pad = 0) { return shapeDist(p, x, y) <= pad; }

function isFree(x, y, r) {
  const x0 = Math.floor((x - r) / T), x1 = Math.floor((x + r) / T), y0 = Math.floor((y - r) / T), y1 = Math.floor((y + r) / T);
  for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) {
    if (!isFloor(tx, ty) && rectDist(x, y, tx * T, ty * T, T, T) < r) return false;
  }
  for (const p of SOLIDS) if (shapeDist(p, x, y) < r) return false;
  return true;
}

// Push a round body out of walls and furniture. Called after every move, so you slide along walls.
function pushOutRect(c, rx, ry, rw, rh) {
  const nx = clamp(c.x, rx, rx + rw), ny = clamp(c.y, ry, ry + rh);
  const dx = c.x - nx, dy = c.y - ny, d2 = dx * dx + dy * dy;
  if (d2 >= c.r * c.r) return;
  if (d2 > 1e-6) {
    const d = Math.sqrt(d2);
    c.x += (dx / d) * (c.r - d); c.y += (dy / d) * (c.r - d);
  } else {
    const opts = [[c.x - rx + c.r, -1, 0], [rx + rw - c.x + c.r, 1, 0], [c.y - ry + c.r, 0, -1], [ry + rh - c.y + c.r, 0, 1]];
    opts.sort((a, b) => a[0] - b[0]);
    c.x += opts[0][1] * opts[0][0]; c.y += opts[0][2] * opts[0][0];
  }
}
function resolve(c) {
  for (let k = 0; k < 2; k++) {
    const x0 = Math.floor((c.x - c.r) / T), x1 = Math.floor((c.x + c.r) / T), y0 = Math.floor((c.y - c.r) / T), y1 = Math.floor((c.y + c.r) / T);
    for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) if (!isFloor(tx, ty)) pushOutRect(c, tx * T, ty * T, T, T);
    for (const p of SOLIDS) {
      if (p.r) pushOutRect(c, ...p.r);
      else {
        const dx = c.x - p.c[0], dy = c.y - p.c[1], d = Math.hypot(dx, dy), min = p.c[2] + c.r;
        if (d < min && d > 1e-6) { c.x += (dx / d) * (min - d); c.y += (dy / d) * (min - d); }
      }
    }
  }
}

// Grid ray march (DDA). Returns how far a ray travels before it enters a wall tile.
let hitFront = false;
function cast(x0, y0, dx, dy, maxD) {
  let tx = Math.floor(x0 / T), ty = Math.floor(y0 / T), stepY = false;
  hitFront = false;
  if (!isFloor(tx, ty)) return 0;
  const sx = dx > 0 ? 1 : -1, sy = dy > 0 ? 1 : -1;
  const ddx = dx !== 0 ? Math.abs(T / dx) : Infinity, ddy = dy !== 0 ? Math.abs(T / dy) : Infinity;
  let mx = dx !== 0 ? (dx > 0 ? (tx + 1) * T - x0 : x0 - tx * T) / Math.abs(dx) : Infinity;
  let my = dy !== 0 ? (dy > 0 ? (ty + 1) * T - y0 : y0 - ty * T) / Math.abs(dy) : Infinity;
  for (;;) {
    let t;
    if (mx < my) { t = mx; mx += ddx; tx += sx; stepY = false; } else { t = my; my += ddy; ty += sy; stepY = true; }
    if (t >= maxD) return maxD;
    if (!isFloor(tx, ty)) { hitFront = stepY && dy < 0 && isFloor(tx, ty + 1); return t; }
  }
}
function los(ax, ay, bx, by) {
  const d = Math.hypot(bx - ax, by - ay);
  if (d < 1) return true;
  return cast(ax, ay, (bx - ax) / d, (by - ay) / d, d) >= d - 0.5;
}

// The shape a light makes: rays out to its radius, stopped by walls. North walls are lit across their
// whole face (that's the side you're looking at), other walls only along their edge.
const RAYS = 220;
function lightPoly(x, y, r) {
  const pts = new Float32Array(RAYS * 2);
  for (let i = 0; i < RAYS; i++) {
    const a = (i / RAYS) * Math.PI * 2, dx = Math.cos(a), dy = Math.sin(a);
    let d = cast(x, y, dx, dy, r);
    if (d < r) d = Math.min(r, d + (hitFront ? T - 4 : 12));
    pts[i * 2] = x + dx * d; pts[i * 2 + 1] = y + dy * d;
  }
  return pts;
}

// ---------- path finding on a 20-unit grid ----------
const walk = new Uint8Array(NW * NH);
for (let j = 0; j < NH; j++) for (let i = 0; i < NW; i++) walk[j * NW + i] = isFree(i * NAV + NAV / 2, j * NAV + NAV / 2, 15) ? 1 : 0;
const cellAt = (x, y) => clamp(Math.floor(y / NAV), 0, NH - 1) * NW + clamp(Math.floor(x / NAV), 0, NW - 1);
const cellPt = (c) => ({ x: (c % NW) * NAV + NAV / 2, y: Math.floor(c / NW) * NAV + NAV / 2 });

function nearestWalk(x, y) {
  const c0 = cellAt(x, y);
  if (walk[c0]) return c0;
  const ci = c0 % NW, cj = Math.floor(c0 / NW);
  let best = -1, bd = Infinity;
  for (let rad = 1; rad < 10 && best < 0; rad++) {
    for (let j = cj - rad; j <= cj + rad; j++) for (let i = ci - rad; i <= ci + rad; i++) {
      if (i < 0 || j < 0 || i >= NW || j >= NH || !walk[j * NW + i]) continue;
      const p = cellPt(j * NW + i), d = Math.hypot(p.x - x, p.y - y);
      if (d < bd) { bd = d; best = j * NW + i; }
    }
  }
  return best;
}

const NB = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]];
function neighbours(c, fn) {
  const i = c % NW, j = Math.floor(c / NW);
  for (const [di, dj, w] of NB) {
    const ni = i + di, nj = j + dj;
    if (ni < 0 || nj < 0 || ni >= NW || nj >= NH) continue;
    const n = nj * NW + ni;
    if (!walk[n]) continue;
    if (di && dj && (!walk[j * NW + ni] || !walk[nj * NW + i])) continue; // no cutting corners
    fn(n, w);
  }
}

// Small binary heap keyed by f.
function heap() {
  const a = [];
  return {
    get size() { return a.length; },
    push(v, f) {
      a.push([f, v]); let i = a.length - 1;
      while (i > 0) { const p = (i - 1) >> 1; if (a[p][0] <= a[i][0]) break; [a[p], a[i]] = [a[i], a[p]]; i = p; }
    },
    pop() {
      const top = a[0], last = a.pop();
      if (a.length) {
        a[0] = last; let i = 0;
        for (;;) {
          const l = i * 2 + 1, r = l + 1; let m = i;
          if (l < a.length && a[l][0] < a[m][0]) m = l;
          if (r < a.length && a[r][0] < a[m][0]) m = r;
          if (m === i) break;
          [a[m], a[i]] = [a[i], a[m]]; i = m;
        }
      }
      return top[1];
    },
  };
}

function astar(from, to) {
  if (from < 0 || to < 0) return null;
  const g = new Float32Array(NW * NH).fill(Infinity), came = new Int32Array(NW * NH).fill(-1), done = new Uint8Array(NW * NH);
  const ti = to % NW, tj = Math.floor(to / NW);
  const h = (c) => { const dx = Math.abs(c % NW - ti), dy = Math.abs(Math.floor(c / NW) - tj); return Math.max(dx, dy) + (Math.SQRT2 - 1) * Math.min(dx, dy); };
  const open = heap();
  g[from] = 0; open.push(from, h(from));
  while (open.size) {
    const c = open.pop();
    if (c === to) break;
    if (done[c]) continue;
    done[c] = 1;
    neighbours(c, (n, w) => {
      const ng = g[c] + w;
      if (ng < g[n]) { g[n] = ng; came[n] = c; open.push(n, ng + h(n)); }
    });
  }
  if (from !== to && came[to] < 0) return null;
  const cells = [to];
  while (cells[cells.length - 1] !== from) cells.push(came[cells[cells.length - 1]]);
  cells.reverse();
  return smooth(cells.map(cellPt));
}

function clearLine(a, b) {
  const d = dist(a, b), n = Math.ceil(d / 8);
  for (let k = 1; k < n; k++) if (!walk[cellAt(a.x + ((b.x - a.x) * k) / n, a.y + ((b.y - a.y) * k) / n)]) return false;
  return true;
}
function smooth(pts) {
  if (pts.length < 3) return pts.slice(1).length ? pts.slice(1) : pts;
  const out = [];
  let anchor = pts[0], i = 1;
  while (i < pts.length) {
    let j = pts.length - 1;
    while (j > i && !clearLine(anchor, pts[j])) j--;
    out.push(pts[j]); anchor = pts[j]; i = j + 1;
  }
  return out;
}

// Walking distance from one cell to every other (for the hot/cold meter).
function distField(from) {
  const d = new Float32Array(NW * NH).fill(Infinity), q = heap();
  if (from < 0) return d;
  d[from] = 0; q.push(from, 0);
  while (q.size) {
    const c = q.pop();
    neighbours(c, (n, w) => { const nd = d[c] + w * NAV; if (nd < d[n]) { d[n] = nd; q.push(n, nd); } });
  }
  return d;
}

// ---------- palette (flat cartoon colours, thick dark outlines, ice-blue light) ----------
const C = {
  ink: '#0b1626', void: '#03060f',
  wallTop: '#1c2b43', wallRim: '#2b4062', wallFace: '#3a5475', wallSeam: '#2f4766', wallBase: '#22344e', trim: '#bfe3ff',
  chkA: '#d3dce6', chkB: '#c0ccd9',
  metalA: '#4c5a6d', metalB: '#57677c', metalSeam: '#3a4657',
  woodA: '#ad7f52', woodB: '#a17549', woodSeam: '#7c5534',
  corrA: '#8399b0', corrB: '#7287a0', hallA: '#76899f', hallB: '#687b91',
  ice: '#7cc4ff', iceDeep: '#2f78c4', paper: '#eef4ff',
};
const FOG = 'rgba(1, 5, 14, 0.88)';

// ---------- painting the map (once) ----------
function rr(m, x, y, w, h, r) { m.beginPath(); if (m.roundRect) m.roundRect(x, y, w, h, r); else m.rect(x, y, w, h); }
function drop(m, x, y, w, h) { m.fillStyle = 'rgba(4, 10, 22, .3)'; rr(m, x + 5, y + 7, w, h, 6); m.fill(); }
function block(m, x, y, w, h, d, top, face) {
  rr(m, x, y, w, h, 5); m.fillStyle = face; m.fill(); m.lineWidth = 3; m.strokeStyle = C.ink; m.stroke();
  rr(m, x, y, w, h - d, 5); m.fillStyle = top; m.fill(); m.lineWidth = 2; m.stroke();
}
function circle(m, x, y, r, fill, stroke = C.ink, lw = 3) {
  m.beginPath(); m.arc(x, y, r, 0, Math.PI * 2);
  if (fill) { m.fillStyle = fill; m.fill(); }
  if (stroke) { m.lineWidth = lw; m.strokeStyle = stroke; m.stroke(); }
}
function seeded(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

function paintFloors(m) {
  AREAS.forEach(([id, tx, ty, tw, th], idx) => {
    const X = tx * T, Y = ty * T, W = tw * T, H = th * T;
    m.save(); m.beginPath(); m.rect(X, Y, W, H); m.clip();
    if (id === 'lost') {
      m.fillStyle = C.chkA; m.fillRect(X, Y, W, H);
      m.translate(X + W / 2, Y + H / 2); m.rotate(Math.PI / 4);
      m.fillStyle = C.chkB;
      const s = 36;
      for (let i = -14; i < 14; i++) for (let j = -14; j < 14; j++) if ((i + j) & 1) m.fillRect(i * s, j * s, s, s);
    } else if (id === 'server') {
      for (let y = Y; y < Y + H; y += T) for (let x = X; x < X + W; x += T) {
        m.fillStyle = C.metalA; m.fillRect(x, y, T, T);
        m.fillStyle = C.metalB; m.fillRect(x + 3, y + 3, T - 6, T - 6);
        m.fillStyle = C.metalSeam;
        for (const [a, b] of [[7, 7], [T - 7, 7], [7, T - 7], [T - 7, T - 7]]) { m.beginPath(); m.arc(x + a, y + b, 1.6, 0, 7); m.fill(); }
      }
    } else if (id === 'office') {
      const ph = 16, len = 96;
      for (let row = 0, y = Y; y < Y + H; y += ph, row++) {
        m.fillStyle = row & 1 ? C.woodA : C.woodB; m.fillRect(X, y, W, ph);
        m.fillStyle = C.woodSeam; m.fillRect(X, y + ph - 1.5, W, 1.5);
        for (let x = X - ((row * 37) % len); x < X + W; x += len) m.fillRect(x, y, 1.5, ph);
      }
    } else {
      const hall = id === 'hall';
      m.fillStyle = hall ? C.hallA : C.corrA; m.fillRect(X, Y, W, H);
      m.fillStyle = hall ? C.hallB : C.corrB;
      const vertical = H > W;
      if (vertical) for (let y = Y; y < Y + H; y += 20) m.fillRect(X, y, W, 2);
      else for (let x = X; x < X + W; x += 20) m.fillRect(x, Y, 2, H);
      // rails along the long sides
      m.fillStyle = 'rgba(11, 22, 38, .25)';
      if (vertical) { m.fillRect(X, Y, 5, H); m.fillRect(X + W - 5, Y, 5, H); } else { m.fillRect(X, Y, W, 5); m.fillRect(X, Y + H - 5, W, 5); }
      if (idx === AREAS.length - 1) { // a faint guide line down the long hallway
        m.strokeStyle = 'rgba(191, 227, 255, .35)'; m.lineWidth = 2; m.setLineDash([16, 14]);
        m.beginPath(); m.moveTo(X + 10, Y + H / 2); m.lineTo(X + W - 10, Y + H / 2); m.stroke(); m.setLineDash([]);
      }
    }
    m.restore();
  });
}

function paintWalls(m) {
  for (let ty = 0; ty < GH; ty++) for (let tx = 0; tx < GW; tx++) {
    if (isFloor(tx, ty) || !nearFloor(tx, ty)) continue;
    const x = tx * T, y = ty * T;
    m.fillStyle = C.wallTop; m.fillRect(x, y, T + 0.5, T + 0.5);
    if (isFloor(tx, ty + 1)) { // the face you see: north walls
      m.fillStyle = C.wallFace; m.fillRect(x, y + 8, T + 0.5, T - 8);
      m.fillStyle = C.wallSeam; m.fillRect(x + T / 2 - 1, y + 14, 2, T - 20);
      m.fillStyle = C.wallBase; m.fillRect(x, y + T - 6, T + 0.5, 6);
      m.fillStyle = 'rgba(124, 196, 255, .22)'; m.fillRect(x, y + 8, T + 0.5, 6);
      m.fillStyle = C.trim; m.fillRect(x, y + 10, T + 0.5, 2);
    }
  }
  // Rim where the hull meets space, then the thick outline around every floor.
  m.lineCap = 'square';
  m.beginPath();
  for (let ty = 0; ty < GH; ty++) for (let tx = 0; tx < GW; tx++) {
    if (isFloor(tx, ty) || !nearFloor(tx, ty)) continue;
    const x = tx * T, y = ty * T, solidWall = (i, j) => !isFloor(i, j) && nearFloor(i, j);
    if (!solidWall(tx, ty - 1) && !isFloor(tx, ty - 1)) { m.moveTo(x, y); m.lineTo(x + T, y); }
    if (!solidWall(tx, ty + 1) && !isFloor(tx, ty + 1)) { m.moveTo(x, y + T); m.lineTo(x + T, y + T); }
    if (!solidWall(tx - 1, ty) && !isFloor(tx - 1, ty)) { m.moveTo(x, y); m.lineTo(x, y + T); }
    if (!solidWall(tx + 1, ty) && !isFloor(tx + 1, ty)) { m.moveTo(x + T, y); m.lineTo(x + T, y + T); }
  }
  m.strokeStyle = C.wallRim; m.lineWidth = 6; m.stroke();
  m.strokeStyle = C.ink; m.lineWidth = 2.5; m.stroke();
  m.beginPath();
  for (let ty = 0; ty < GH; ty++) for (let tx = 0; tx < GW; tx++) {
    if (!isFloor(tx, ty)) continue;
    const x = tx * T, y = ty * T;
    if (!isFloor(tx, ty - 1)) { m.moveTo(x, y); m.lineTo(x + T, y); }
    if (!isFloor(tx, ty + 1)) { m.moveTo(x, y + T); m.lineTo(x + T, y + T); }
    if (!isFloor(tx - 1, ty)) { m.moveTo(x, y); m.lineTo(x, y + T); }
    if (!isFloor(tx + 1, ty)) { m.moveTo(x + T, y); m.lineTo(x + T, y + T); }
  }
  m.strokeStyle = C.ink; m.lineWidth = 4; m.stroke();
}

function paintStars(m) {
  const r = seeded(404);
  for (let k = 0; k < 320; k++) {
    const x = r() * WW, y = r() * WH, s = 0.6 + r() * 1.4;
    const tx = Math.floor(x / T), ty = Math.floor(y / T);
    if (isFloor(tx, ty) || nearFloor(tx, ty)) continue;
    m.globalAlpha = 0.25 + r() * 0.6; m.fillStyle = r() < 0.2 ? C.ice : '#dfe9f5';
    m.beginPath(); m.arc(x, y, s, 0, 7); m.fill();
  }
  m.globalAlpha = 1;
}

function benches(m, x, y) {
  m.lineCap = 'round';
  for (let k = 0; k < 4; k++) {
    const a0 = (k * Math.PI) / 2 + 0.38, a1 = ((k + 1) * Math.PI) / 2 - 0.38;
    m.beginPath(); m.arc(x, y, 55, a0, a1); m.strokeStyle = C.ink; m.lineWidth = 15; m.stroke();
    m.beginPath(); m.arc(x, y, 55, a0, a1); m.strokeStyle = '#2f6aab'; m.lineWidth = 9; m.stroke();
  }
  m.lineCap = 'butt';
}

const PAINT = {
  rack(m, [x, y, w, h]) {
    drop(m, x, y, w, h); block(m, x, y, w, h, 16, '#2a3546', '#1b2330');
    for (let yy = y + 12, k = 0; yy < y + h - 24; yy += 15, k++) {
      m.fillStyle = '#3d4a5e'; m.fillRect(x + 6, yy, w - 12, 3);
      m.fillStyle = k % 3 ? C.ice : '#6ee7a0'; m.beginPath(); m.arc(x + 11, yy + 8, 2, 0, 7); m.fill();
      m.fillStyle = k % 2 ? '#ffd166' : C.ice; m.beginPath(); m.arc(x + 18, yy + 8, 2, 0, 7); m.fill();
    }
  },
  console(m, [x, y, w, h]) {
    drop(m, x, y, w, h); block(m, x, y, w, h, 12, '#3b4b62', '#283548');
    for (let i = 0; i < 3; i++) {
      rr(m, x + 10 + i * 46, y + 6, 38, 20, 3); m.fillStyle = '#0e2a4a'; m.fill(); m.lineWidth = 2; m.strokeStyle = C.ink; m.stroke();
      m.fillStyle = C.ice; m.fillRect(x + 15 + i * 46, y + 11, 18 + (i % 2) * 8, 2.5); m.fillRect(x + 15 + i * 46, y + 17, 12, 2.5);
    }
  },
  cupboard(m, [x, y, w, h]) {
    m.lineCap = 'round';
    for (const [col, dx, dy] of [['#e0d26a', -30, 30], [C.ice, -50, 6], ['#e07a7a', -18, 46]]) {
      m.beginPath(); m.moveTo(x + 6, y + h - 22); m.bezierCurveTo(x - 10, y + h, x + dx, y + h + dy - 30, x + dx - 10, y + h + dy - 10);
      m.strokeStyle = C.ink; m.lineWidth = 6; m.stroke(); m.strokeStyle = col; m.lineWidth = 3; m.stroke();
    }
    drop(m, x, y, w, h); block(m, x, y, w, h, 18, '#5d6e85', '#495a70');
    m.fillStyle = '#4b5b70'; for (let k = 0; k < 4; k++) m.fillRect(x + 12, y + 14 + k * 14, w - 24, 4);
    m.fillStyle = C.ink; m.fillRect(x + w / 2 - 1, y + h - 17, 2, 15);
    m.fillStyle = '#c9d2dc'; m.fillRect(x + w / 2 - 8, y + h - 11, 4, 5); m.fillRect(x + w / 2 + 4, y + h - 11, 4, 5);
  },
  hatch(m, [x, y, w, h]) {
    m.save(); rr(m, x, y, w, h, 4); m.fillStyle = '#e2b84c'; m.fill(); m.clip();
    m.strokeStyle = '#1d1d1d'; m.lineWidth = 4;
    for (let k = -h; k < w; k += 10) { m.beginPath(); m.moveTo(x + k, y + h); m.lineTo(x + k + h, y); m.stroke(); }
    m.restore();
    rr(m, x, y, w, h, 4); m.lineWidth = 3; m.strokeStyle = C.ink; m.stroke();
    rr(m, x + 7, y + 7, w - 14, h - 14, 3); m.fillStyle = '#3a4658'; m.fill(); m.lineWidth = 2; m.stroke();
    m.fillStyle = '#9aa8b8'; m.fillRect(x + w / 2 - 9, y + h / 2 - 2, 18, 4);
  },
  counter(m, [x, y, w, h]) {
    drop(m, x, y, w, h); block(m, x, y, w, h, 18, '#c59c6d', '#8f6a44');
    rr(m, x + w / 2 - 48, y + h - 15, 96, 12, 2); m.fillStyle = '#0e2a4a'; m.fill(); m.lineWidth = 1.5; m.strokeStyle = C.ink; m.stroke();
    m.fillStyle = '#bfe3ff'; m.font = '11px "Courier Prime", "IBM Plex Mono", monospace'; m.textAlign = 'center'; m.textBaseline = 'middle';
    m.fillText('LOST & FOUND', x + w / 2, y + h - 8.5);
    circle(m, x + w - 24, y + 15, 6, '#f0c150', C.ink, 2);
    m.strokeStyle = C.ink; m.lineWidth = 2; m.beginPath(); m.moveTo(x + 22, y + 22); m.lineTo(x + 46, y + 10); m.stroke();
    m.beginPath(); m.arc(x + 46, y + 10, 7, Math.PI * 0.9, Math.PI * 1.9); m.fillStyle = '#e07a7a'; m.fill(); m.stroke();
    rr(m, x + 64, y + 8, 20, 14, 2); m.fillStyle = '#eef4ff'; m.fill(); m.stroke();
  },
  door(m, [x, y]) {
    rr(m, x + 4, y + 18, 46, 24, 2); m.fillStyle = '#16243a'; m.fill(); m.lineWidth = 2.5; m.strokeStyle = C.ink; m.stroke();
    m.fillStyle = C.ink; m.fillRect(x + 26, y + 18, 2, 24);
    m.fillStyle = 'rgba(124, 196, 255, .55)'; m.fillRect(x + 10, y + 23, 10, 6); m.fillRect(x + 34, y + 23, 10, 6);
    rr(m, x + 2, y + 44, 50, 14, 3); m.fillStyle = '#2c3f58'; m.fill(); m.lineWidth = 2; m.stroke();
  },
  table(m, { c: [x, y] }) {
    drop(m, x - 40, y - 40, 80, 80); benches(m, x, y);
    circle(m, x, y, 38, '#3f86d0'); circle(m, x, y, 30, null, '#6aa9e6', 2);
    m.save(); m.translate(x - 8, y - 4); m.rotate(-0.3); rr(m, 0, 0, 16, 20, 1); m.fillStyle = C.paper; m.fill(); m.lineWidth = 1.5; m.strokeStyle = C.ink; m.stroke(); m.restore();
    circle(m, x + 14, y + 10, 5, '#f2f2f2', C.ink, 1.5);
  },
  cloth(m, { c: [x, y] }) {
    drop(m, x - 44, y - 44, 88, 88); benches(m, x, y);
    for (let k = 0; k < 20; k++) { const a = (k / 20) * Math.PI * 2; circle(m, x + Math.cos(a) * 42, y + Math.sin(a) * 42, 8, null, C.ink, 3); }
    circle(m, x, y, 42, null, C.ink, 3);
    for (let k = 0; k < 20; k++) { const a = (k / 20) * Math.PI * 2; circle(m, x + Math.cos(a) * 42, y + Math.sin(a) * 42, 8, '#e6edf6', null); }
    circle(m, x, y, 42, '#e6edf6', null);
    m.fillStyle = 'rgba(47, 120, 196, .35)';
    for (let k = 0; k < 9; k++) { const a = k * 2.4, r = 10 + (k % 3) * 9; m.beginPath(); m.arc(x + Math.cos(a) * r, y + Math.sin(a) * r, 2.5, 0, 7); m.fill(); }
  },
  boxes(m, [x, y]) {
    const box = (bx, by, w, h) => {
      drop(m, bx, by, w, h); block(m, bx, by, w, h, 10, '#d1a467', '#b0844c');
      m.fillStyle = '#ead09a'; m.fillRect(bx + w / 2 - 3, by + 2, 6, h - 13);
      m.fillStyle = '#7c5534'; m.font = '12px "Courier Prime", "IBM Plex Mono", monospace'; m.textAlign = 'center'; m.textBaseline = 'middle'; m.fillText('?', bx + w - 9, by + h - 5);
    };
    box(x, y + 22, 44, 50); box(x + 38, y + 30, 42, 42); box(x + 12, y, 40, 36);
  },
  coat(m, { c: [x, y] }) {
    circle(m, x, y, 18, '#5b4632');
    m.beginPath(); m.ellipse(x - 2, y - 2, 15, 11, -0.3, 0, 7); m.fillStyle = '#6e86a3'; m.fill(); m.lineWidth = 2.5; m.strokeStyle = C.ink; m.stroke();
    circle(m, x + 7, y - 9, 7, '#2b3a4f', C.ink, 2);
  },
  rug(m, { c: [x, y] }) {
    m.beginPath(); m.ellipse(x, y, 112, 70, 0, 0, 7); m.fillStyle = '#2d4a6b'; m.fill(); m.lineWidth = 3; m.strokeStyle = C.ink; m.stroke();
    m.beginPath(); m.ellipse(x, y, 96, 56, 0, 0, 7); m.lineWidth = 3; m.strokeStyle = '#4a6f99'; m.stroke();
  },
  desk(m, [x, y, w, h]) {
    drop(m, x, y, w, h); block(m, x, y, w, h, 14, '#b8895b', '#8a633e');
    rr(m, x + w / 2 - 24, y + 3, 48, 24, 3); m.fillStyle = '#1a2230'; m.fill(); m.lineWidth = 2; m.strokeStyle = C.ink; m.stroke();
    m.fillStyle = C.ice; m.globalAlpha = 0.9; m.fillRect(x + w / 2 - 20, y + 7, 40, 16); m.globalAlpha = 1;
    m.fillStyle = '#0e2a4a'; m.fillRect(x + w / 2 - 16, y + 11, 22, 2); m.fillRect(x + w / 2 - 16, y + 16, 14, 2);
    rr(m, x + 10, y + 8, 22, 26, 1); m.fillStyle = C.paper; m.fill(); m.lineWidth = 1.5; m.stroke();
  },
  chair(m, { c: [x, y] }) { circle(m, x, y, 14, '#2d3e55'); circle(m, x, y + 1, 8, '#3e5472', null); },
  cabinet(m, [x, y, w, h]) {
    drop(m, x, y, w, h); block(m, x, y, w, h, 16, '#a3aebb', '#7e8a99');
    m.fillStyle = '#7e8a99';
    for (let k = 1; k < 3; k++) m.fillRect(x + 3, y + ((h - 16) * k) / 3, w - 6, 2.5);
    m.fillStyle = C.ink; for (let k = 0; k < 3; k++) m.fillRect(x + 6, y + 12 + ((h - 16) * k) / 3, 4, 10);
  },
  copier(m, [x, y, w, h]) {
    rr(m, x + w - 6, y + 18, 18, 24, 2); m.fillStyle = C.paper; m.fill(); m.lineWidth = 2; m.strokeStyle = C.ink; m.stroke();
    drop(m, x, y, w, h); block(m, x, y, w, h, 16, '#cfd8e2', '#9da9b7');
    rr(m, x + 8, y + 7, w - 34, h - 32, 3); m.fillStyle = '#b5c1ce'; m.fill(); m.lineWidth = 2; m.stroke();
    rr(m, x + w - 22, y + 8, 14, 10, 2); m.fillStyle = '#0e2a4a'; m.fill(); m.stroke();
    circle(m, x + w - 15, y + 13, 2, C.ice, null);
  },
  plant(m, { c: [x, y] }) {
    circle(m, x, y + 2, 15, '#8d5b3d'); circle(m, x, y + 2, 11, '#4a3224', null);
    for (let k = 0; k < 7; k++) {
      const a = (k / 7) * Math.PI * 2 + 0.3;
      m.save(); m.translate(x + Math.cos(a) * 11, y + Math.sin(a) * 11 - 2); m.rotate(a);
      m.beginPath(); m.ellipse(0, 0, 14, 6, 0, 0, 7); m.fillStyle = k % 2 ? '#3e9b5f' : '#4fb070'; m.fill(); m.lineWidth = 2; m.strokeStyle = C.ink; m.stroke();
      m.fillStyle = '#2c7446'; m.fillRect(-10, -0.6, 20, 1.2);
      m.restore();
    }
  },
  vending(m, [x, y, w, h]) {
    drop(m, x, y, w, h); block(m, x, y, w, h, 12, '#34485f', '#233249');
    const cols = ['#e07a7a', '#ffd166', C.ice, '#8be3a1'];
    for (let k = 0; k < 8; k++) { m.fillStyle = cols[k % 4]; m.fillRect(x + 6 + (k % 4) * 14, y + 4 + Math.floor(k / 4) * 7, 9, 5); }
    m.fillStyle = 'rgba(124, 196, 255, .7)'; m.fillRect(x + 6, y + h - 9, w - 12, 5);
  },
  cooler(m, { c: [x, y] }) {
    rr(m, x - 15, y - 10, 30, 28, 4); m.fillStyle = '#d4dce5'; m.fill(); m.lineWidth = 3; m.strokeStyle = C.ink; m.stroke();
    circle(m, x, y - 2, 12, 'rgba(124, 196, 255, .85)', C.ink, 2.5);
    m.beginPath(); m.arc(x, y - 2, 7, Math.PI * 1.1, Math.PI * 1.6); m.strokeStyle = '#fff'; m.lineWidth = 2; m.stroke();
  },
};

function paintBoard(m, notes) {
  const x = 930, y = 48, w = 150, h = 28;
  rr(m, x, y, w, h, 2); m.fillStyle = '#b88a55'; m.fill(); m.lineWidth = 2; m.strokeStyle = C.ink; m.stroke();
  m.font = '9px "Courier Prime", "IBM Plex Mono", monospace'; m.textAlign = 'left'; m.textBaseline = 'middle';
  notes.slice(0, 4).forEach((n, k) => {
    const nx = x + 5 + k * 36, ny = y + 4;
    m.save(); m.translate(nx + 16, ny + 10); m.rotate(((k * 7) % 5 - 2) * 0.04);
    m.fillStyle = k % 2 ? '#fff4b8' : C.paper; m.fillRect(-16, -10, 32, 20);
    m.fillStyle = '#e07a7a'; m.beginPath(); m.arc(0, -8, 1.8, 0, 7); m.fill();
    m.fillStyle = '#1b2b44'; m.fillText(String(n).slice(0, 7), -14, 1);
    m.restore();
  });
}

// ---------- characters ----------
const CURSOR = [[0, 0], [0, 30], [8, 23], [13, 34], [19, 31], [14, 21], [24, 21]];
const PAGE = [[0, 0], [20, 0], [28, 8], [28, 36], [0, 36]];

function legs(m, x, y, phase, moving, rm) {
  const s = moving && !rm ? Math.sin(phase) * 3.5 : 0;
  m.fillStyle = '#1b2b44'; m.strokeStyle = C.ink; m.lineWidth = 2;
  rr(m, x - 9, y - 11 + s, 8, 10, 3); m.fill(); m.stroke();
  rr(m, x + 2, y - 11 - s, 8, 10, 3); m.fill(); m.stroke();
}
function poly(m, pts, ox, oy, flip, w) {
  m.beginPath();
  pts.forEach(([px, py], k) => { const X = ox + (flip ? w - px : px); k ? m.lineTo(X, oy + py) : m.moveTo(X, oy + py); });
  m.closePath();
}
function drawYou(m, c, rm, back) {
  const bob = c.moving && !rm ? Math.abs(Math.sin(c.phase)) * 2.5 : 0;
  m.fillStyle = 'rgba(0, 0, 0, .35)'; m.beginPath(); m.ellipse(c.x, c.y, 15, 5, 0, 0, 7); m.fill();
  legs(m, c.x, c.y, c.phase, c.moving, rm);
  const ox = c.x - 12, oy = c.y - 43 - bob, flip = c.face > 0;
  m.lineJoin = 'round';
  poly(m, CURSOR, ox, oy, flip, 24); m.fillStyle = '#f6faff'; m.fill(); m.lineWidth = 3.5; m.strokeStyle = C.ink; m.stroke();
  poly(m, [[3, 6], [3, 24], [8, 19]], ox, oy, flip, 24); m.fillStyle = 'rgba(124, 196, 255, .55)'; m.fill();
  if (back) { m.lineJoin = 'miter'; return; }
  const ex = (px) => ox + (flip ? 24 - px : px);
  for (const [px, py] of [[6, 14], [11.5, 16]]) {
    m.beginPath(); m.ellipse(ex(px), oy + py, 2, 3.2, 0, 0, 7); m.fillStyle = C.ink; m.fill();
    m.beginPath(); m.arc(ex(px) + (flip ? 0.6 : -0.6), oy + py - 1.2, 0.8, 0, 7); m.fillStyle = '#fff'; m.fill();
  }
  m.lineJoin = 'miter';
}
function drawPage(m, c, rm, back) {
  const bob = c.moving && !rm ? Math.abs(Math.sin(c.phase)) * 2.5 : 0;
  m.fillStyle = 'rgba(0, 0, 0, .35)'; m.beginPath(); m.ellipse(c.x, c.y, 16, 5, 0, 0, 7); m.fill();
  legs(m, c.x, c.y, c.phase, c.moving, rm);
  const ox = c.x - 14, oy = c.y - 45 - bob, flip = c.face < 0;
  m.lineJoin = 'round';
  poly(m, PAGE, ox, oy, flip, 28); m.fillStyle = back ? '#d9e4f2' : C.paper; m.fill(); m.lineWidth = 3.5; m.strokeStyle = C.ink; m.stroke();
  poly(m, [[20, 0], [20, 8], [28, 8]], ox, oy, flip, 28); m.fillStyle = '#bcd3ec'; m.fill(); m.lineWidth = 2; m.stroke();
  if (!back) {
    const look = c.face * 1.5;
    for (const px of [9, 18]) { m.beginPath(); m.ellipse(ox + px + look, oy + 14, 2, 3.2, 0, 0, 7); m.fillStyle = C.ink; m.fill(); }
    m.fillStyle = C.iceDeep; m.font = '13px "Courier Prime", "IBM Plex Mono", monospace'; m.textAlign = 'center'; m.textBaseline = 'middle';
    m.fillText('404', ox + 14, oy + 27);
  } else {
    m.fillStyle = 'rgba(11, 22, 38, .25)'; for (let k = 0; k < 3; k++) m.fillRect(ox + 6, oy + 12 + k * 6, 16, 2);
  }
  m.lineJoin = 'miter';
}
function tag(m, x, y, text, color) {
  m.font = '15px "Courier Prime", "IBM Plex Mono", monospace'; m.textAlign = 'center'; m.textBaseline = 'alphabetic';
  m.lineWidth = 3.5; m.strokeStyle = 'rgba(3, 8, 18, .9)'; m.strokeText(text, x, y);
  m.fillStyle = color; m.fillText(text, x, y);
}
function glowEyes(m, x, y, color, blink) {
  m.save(); m.shadowColor = color; m.shadowBlur = 14; m.fillStyle = color;
  const h = blink ? 0.6 : 3.4;
  for (const dx of [-5, 5]) { m.beginPath(); m.ellipse(x + dx, y, 2.4, h, 0, 0, 7); m.fill(); }
  m.restore();
}

// ---------- the cast: pick any of these for either player ----------
// Every draw(m, c, o) puts the character's feet at (c.x, c.y), about 45 units tall.
// o = { rm: reduced motion, back: seen from behind (counting, no face), t: seconds }.
function shade(m, x, y, w = 15) { m.fillStyle = 'rgba(0, 0, 0, .35)'; m.beginPath(); m.ellipse(x, y, w, 5, 0, 0, 7); m.fill(); }
function ovalEyes(m, x, y, gap, look, color = C.ink, h = 3.2) {
  for (const dx of [-gap, gap]) {
    m.beginPath(); m.ellipse(x + dx + look, y, 2.1, h, 0, 0, 7); m.fillStyle = color; m.fill();
    m.beginPath(); m.arc(x + dx + look - 0.6, y - 1.2, 0.8, 0, 7); m.fillStyle = '#fff'; m.fill();
  }
}
const bobOf = (c, o, k = 2.5) => (c.moving && !o.rm ? Math.abs(Math.sin(c.phase)) * k : 0);
const hoverOf = (c, o) => (o.rm ? 0 : Math.sin(o.t * 3 + c.x * 0.013) * 2.5);

export const CHARACTERS = {
  ghost: {
    name: 'Ghost', blurb: 'A lost sheet that floats instead of walking.',
    draw(m, c, o) {
      const hv = hoverOf(c, o), x = c.x, top = c.y - 48 + hv, bot = c.y - 12 + hv;
      shade(m, x, c.y, 12 - hv * 0.4);
      const w = o.rm ? 0 : Math.sin(o.t * 8) * 2;
      m.beginPath(); m.moveTo(x - 15, bot); m.lineTo(x - 15, top + 15); m.arc(x, top + 15, 15, Math.PI, 0); m.lineTo(x + 15, bot);
      for (let k = 0; k < 3; k++) { const x0 = x + 15 - k * 10; m.quadraticCurveTo(x0 - 5, bot + 7 + (k % 2 ? w : -w), x0 - 10, bot); }
      m.closePath(); m.fillStyle = '#f4f8ff'; m.fill(); m.lineWidth = 3.5; m.strokeStyle = C.ink; m.lineJoin = 'round'; m.stroke(); m.lineJoin = 'miter';
      if (o.back) return;
      const look = c.face * 2;
      ovalEyes(m, x, top + 16, 5, look);
      m.beginPath(); m.ellipse(x + look, top + 25, 2, 2.6, 0, 0, 7); m.fillStyle = C.ink; m.fill();
      m.fillStyle = 'rgba(124, 196, 255, .45)';
      for (const dx of [-9, 9]) { m.beginPath(); m.ellipse(x + dx + look, top + 21, 3, 1.6, 0, 0, 7); m.fill(); }
    },
  },
  bot: {
    name: 'Crawler', blurb: 'A little search bot that crawls the web for lost pages.',
    draw(m, c, o) {
      const b = bobOf(c, o, 1.5), x = c.x, y = c.y, look = c.face * 1.5;
      shade(m, x, y, 17);
      for (const dx of [-16, 4]) {
        rr(m, x + dx, y - 11, 12, 10, 3); m.fillStyle = '#1b2b44'; m.fill(); m.lineWidth = 2; m.strokeStyle = C.ink; m.stroke();
        m.fillStyle = '#5d6e85'; const off = c.moving && !o.rm ? (c.phase * 2) % 4 : 0;
        for (let k = 0; k < 3; k++) m.fillRect(x + dx + 2 + ((k * 4 + off) % 10), y - 9, 1.5, 6);
      }
      m.strokeStyle = C.ink; m.lineWidth = 2.5; m.beginPath(); m.moveTo(x, y - 41 - b); m.lineTo(x + c.face * 3, y - 52 - b); m.stroke();
      const blink = o.rm ? 1 : 0.55 + 0.45 * Math.sin(o.t * 5);
      circle(m, x + c.face * 3, y - 53 - b, 3.5, `rgba(124, 196, 255, ${blink})`, C.ink, 2);
      rr(m, x - 17, y - 42 - b, 34, 32, 8); m.fillStyle = '#a9bdd1'; m.fill(); m.lineWidth = 3.5; m.strokeStyle = C.ink; m.stroke();
      rr(m, x - 13, y - 39 - b, 26, 5, 2); m.fillStyle = '#cbdbeb'; m.fill();
      rr(m, x - 12, y - 33 - b, 24, 15, 3); m.fillStyle = '#0e2a4a'; m.fill(); m.lineWidth = 2; m.stroke();
      if (o.back) { m.fillStyle = '#2a3a50'; for (let k = 0; k < 3; k++) m.fillRect(x - 8, y - 30 - b + k * 4, 16, 1.5); return; }
      m.fillStyle = C.ice;
      m.fillRect(x - 7 + look, y - 29 - b, 4, 6); m.fillRect(x + 3 + look, y - 29 - b, 4, 6);
      m.fillRect(x - 3 + look, y - 21 - b, 6, 1.5);
    },
  },
  cat: {
    name: 'Night cat', blurb: 'Sees in the dark. Lands on its feet. Ignores your URL.',
    draw(m, c, o) {
      const b = bobOf(c, o, 1.8), x = c.x, y = c.y, f = c.face, fur = '#3b4559';
      shade(m, x, y, 18);
      const sway = o.rm ? 0 : Math.sin(o.t * 3) * 4;
      m.lineCap = 'round';
      m.beginPath(); m.moveTo(x - f * 11, y - 17 - b); m.quadraticCurveTo(x - f * 24, y - 20, x - f * 20 + sway, y - 38);
      m.strokeStyle = C.ink; m.lineWidth = 8; m.stroke(); m.strokeStyle = fur; m.lineWidth = 4.5; m.stroke();
      m.lineCap = 'butt';
      const s = c.moving && !o.rm ? Math.sin(c.phase) * 2.5 : 0;
      for (const [dx, ds] of [[-10, s], [-3, -s], [4, s], [10, -s]]) { rr(m, x + dx - 2.5, y - 10 + ds, 5, 9, 2.5); m.fillStyle = fur; m.fill(); m.lineWidth = 2; m.strokeStyle = C.ink; m.stroke(); }
      m.beginPath(); m.ellipse(x - f * 2, y - 16 - b, 15, 9.5, 0, 0, 7); m.fillStyle = fur; m.fill(); m.lineWidth = 3; m.strokeStyle = C.ink; m.stroke();
      const hx = x + f * 6, hy = y - 31 - b;
      for (const dx of [-7, 7]) {
        m.beginPath(); m.moveTo(hx + dx - 4, hy - 6); m.lineTo(hx + dx * 1.15, hy - 17); m.lineTo(hx + dx + 4 * Math.sign(dx), hy - 4); m.closePath();
        m.fillStyle = fur; m.fill(); m.lineWidth = 2.5; m.stroke();
        if (!o.back) { m.beginPath(); m.moveTo(hx + dx - 1.5, hy - 7); m.lineTo(hx + dx * 1.1, hy - 13); m.lineTo(hx + dx + 1.5 * Math.sign(dx), hy - 6); m.closePath(); m.fillStyle = '#e8a0a8'; m.fill(); }
      }
      circle(m, hx, hy, 11.5, fur, C.ink, 3);
      if (o.back) return;
      m.beginPath(); m.ellipse(hx + f * 1.5, hy + 5, 5.5, 3.5, 0, 0, 7); m.fillStyle = '#e9eef5'; m.fill();
      for (const dx of [-4.5, 4.5]) {
        m.save(); m.shadowColor = '#ffd166'; m.shadowBlur = 6;
        m.beginPath(); m.ellipse(hx + dx + f * 1.5, hy - 2, 2.8, 3.4, 0, 0, 7); m.fillStyle = '#ffd166'; m.fill(); m.restore();
        m.fillStyle = C.ink; m.fillRect(hx + dx + f * 1.5 - 0.7, hy - 4.5, 1.4, 5);
      }
      m.fillStyle = '#e8a0a8'; m.beginPath(); m.arc(hx + f * 1.5, hy + 3.5, 1.3, 0, 7); m.fill();
    },
  },
  moth: {
    name: 'Moth', blurb: 'Drawn to light, which is a problem in hide and seek.',
    draw(m, c, o) {
      const hv = hoverOf(c, o), x = c.x, y = c.y - 4 + hv;
      shade(m, x, c.y, 11);
      const flap = o.rm ? 1 : 0.6 + 0.4 * Math.abs(Math.sin(o.t * (c.moving ? 16 : 5)));
      for (const sd of [-1, 1]) {
        m.save(); m.translate(x + sd * 12 * flap, y - 30); m.rotate(sd * -0.35);
        m.beginPath(); m.ellipse(0, 0, 13 * flap, 9, 0, 0, 7); m.fillStyle = '#cdbb94'; m.fill(); m.lineWidth = 2.5; m.strokeStyle = C.ink; m.stroke();
        circle(m, sd * 3 * flap, 0, 3.2, C.ice, C.ink, 1.5);
        m.restore();
        m.save(); m.translate(x + sd * 9 * flap, y - 18); m.rotate(sd * 0.4);
        m.beginPath(); m.ellipse(0, 0, 8 * flap, 6, 0, 0, 7); m.fillStyle = '#b9a67e'; m.fill(); m.lineWidth = 2.5; m.strokeStyle = C.ink; m.stroke();
        m.restore();
      }
      m.beginPath(); m.ellipse(x, y - 22, 7.5, 13, 0, 0, 7); m.fillStyle = '#eadfc4'; m.fill(); m.lineWidth = 3; m.strokeStyle = C.ink; m.stroke();
      m.strokeStyle = 'rgba(11, 22, 38, .35)'; m.lineWidth = 1.5;
      for (let k = 0; k < 3; k++) { m.beginPath(); m.moveTo(x - 5, y - 18 + k * 5); m.lineTo(x + 5, y - 18 + k * 5); m.stroke(); }
      m.strokeStyle = C.ink; m.lineWidth = 1.8;
      for (const sd of [-1, 1]) { m.beginPath(); m.moveTo(x + sd * 3, y - 41); m.quadraticCurveTo(x + sd * 6, y - 50, x + sd * 11, y - 50); m.stroke(); }
      circle(m, x, y - 37, 7, '#eadfc4', C.ink, 2.5);
      if (!o.back) ovalEyes(m, x, y - 37, 3, c.face, C.ink, 2.6);
    },
  },
  floppy: {
    name: 'Floppy', blurb: 'A 1.44 MB disk that saved the page once and lost it.',
    draw(m, c, o) {
      const b = bobOf(c, o), x = c.x, y = c.y;
      shade(m, x, y); legs(m, x, y, c.phase, c.moving, o.rm);
      rr(m, x - 15, y - 44 - b, 30, 33, 3); m.fillStyle = '#2f6fb8'; m.fill(); m.lineWidth = 3.5; m.strokeStyle = C.ink; m.stroke();
      rr(m, x - 9, y - 44 - b, 17, 11, 1.5); m.fillStyle = '#c9d2dc'; m.fill(); m.lineWidth = 2; m.stroke();
      m.fillStyle = C.ink; m.fillRect(x + 2, y - 42 - b, 3.5, 7);
      rr(m, x - 11, y - 29 - b, 22, 15, 2); m.fillStyle = o.back ? '#1f4f86' : '#f2f2f2'; m.fill(); m.lineWidth = 1.5; m.stroke();
      if (o.back) return;
      ovalEyes(m, x, y - 22 - b, 4.5, c.face * 1.2, C.ink, 2.8);
    },
  },
  bat: {
    name: 'Bat', blurb: 'Lives in the dark, flaps its wings when it moves, and finds things by echo.',
    draw(m, c, o) {
      const hv = hoverOf(c, o), x = c.x, y = c.y - 6 + hv, f = c.face, fur = '#4a4260', belly = '#6f6690', skin = '#3a3350';
      shade(m, x, c.y, 13 - hv * 0.4);
      // Wings: wrapped against the body when still; spread and beating while it moves.
      const beat = c.moving && !o.rm ? Math.sin(o.t * 20) : 0;
      const spread = c.moving && !o.rm ? 1 : 0.42;
      const lift = c.moving && !o.rm ? 0.3 + 0.7 * Math.abs(beat) : 1;
      for (const sd of [-1, 1]) {
        m.save(); m.translate(x + sd * 8, y - 28); m.rotate(sd * (c.moving && !o.rm ? beat * 0.35 : 0.55));
        m.scale(sd * spread, lift);
        m.beginPath(); m.moveTo(0, -4);
        m.quadraticCurveTo(10, -15, 25, -10);
        m.quadraticCurveTo(18, -5, 18, 4);
        m.quadraticCurveTo(13, -1, 9, 6);
        m.quadraticCurveTo(5, 1, 1, 7);
        m.closePath();
        m.fillStyle = skin; m.fill(); m.lineWidth = 2.4 / Math.max(spread, 0.6); m.lineJoin = 'round'; m.strokeStyle = C.ink; m.stroke();
        m.strokeStyle = 'rgba(160, 150, 200, .55)'; m.lineWidth = 1.2;
        for (const [tx, ty] of [[18, 4], [9, 6]]) { m.beginPath(); m.moveTo(2, -3); m.lineTo(tx, ty); m.stroke(); }
        m.lineJoin = 'miter';
        m.restore();
      }
      // tiny feet tucked under
      m.fillStyle = C.ink; for (const dx of [-4, 4]) { m.beginPath(); m.ellipse(x + dx, y - 13, 2, 2.5, 0, 0, 7); m.fill(); }
      // ears
      for (const sd of [-1, 1]) {
        m.beginPath(); m.moveTo(x + sd * 3, y - 37); m.lineTo(x + sd * 10, y - 48); m.lineTo(x + sd * 11, y - 33); m.closePath();
        m.fillStyle = fur; m.fill(); m.lineWidth = 2.5; m.strokeStyle = C.ink; m.lineJoin = 'round'; m.stroke(); m.lineJoin = 'miter';
        if (!o.back) { m.beginPath(); m.moveTo(x + sd * 5, y - 37); m.lineTo(x + sd * 9.5, y - 44); m.lineTo(x + sd * 9.5, y - 36); m.closePath(); m.fillStyle = '#c98aa6'; m.fill(); }
      }
      // round body
      m.beginPath(); m.ellipse(x, y - 26, 12, 13, 0, 0, 7); m.fillStyle = fur; m.fill(); m.lineWidth = 3.2; m.strokeStyle = C.ink; m.stroke();
      if (o.back) return;
      m.beginPath(); m.ellipse(x + f, y - 21, 7, 7, 0, 0, 7); m.fillStyle = belly; m.fill();
      const lx = x + f * 1.8;
      for (const dx of [-4.5, 4.5]) {
        m.beginPath(); m.ellipse(lx + dx, y - 30, 3.4, 3.8, 0, 0, 7); m.fillStyle = '#ffffff'; m.fill(); m.lineWidth = 1.5; m.strokeStyle = C.ink; m.stroke();
        m.beginPath(); m.ellipse(lx + dx + f * 0.8, y - 29.5, 1.6, 2.2, 0, 0, 7); m.fillStyle = C.ink; m.fill();
      }
      m.fillStyle = '#ffffff'; m.strokeStyle = C.ink; m.lineWidth = 1;
      for (const dx of [-2.5, 2.5]) { m.beginPath(); m.moveTo(lx + dx - 1.4, y - 24); m.lineTo(lx + dx + 1.4, y - 24); m.lineTo(lx + dx, y - 20.5); m.closePath(); m.fill(); m.stroke(); }
    },
  },
  cursor: { name: 'Cursor', blurb: 'The pointer that clicked the broken link.', draw: (m, c, o) => drawYou(m, c, o.rm, o.back) },
  page: { name: '404 page', blurb: 'The missing page itself.', draw: (m, c, o) => drawPage(m, c, o.rm, o.back) },
};
export const CHARACTER_IDS = Object.keys(CHARACTERS);

// For the picker: draw one character into its small canvas, standing still or walking in place.
// SPAN = how far a character reaches sideways from its centre at its widest moment (wings open, tail out),
// so the preview is scaled once to fit that and nothing ever leaves the box or changes size mid-animation.
const SPAN = { ghost: 18, bot: 19, cat: 30, moth: 27, floppy: 17, bat: 38, cursor: 16, page: 17 };
// TOP = how far above its feet it reaches at its highest (antenna, ears, hovering).
const TOP = { bot: 64, bat: 64 };
export function drawPreview(canvas, id, pose = {}) {
  const m = canvas.getContext('2d'), d = Math.min(2, window.devicePixelRatio || 1);
  const w = canvas.clientWidth || 48, h = canvas.clientHeight || 56;
  if (canvas.width !== Math.round(w * d) || canvas.height !== Math.round(h * d)) { canvas.width = Math.round(w * d); canvas.height = Math.round(h * d); }
  m.setTransform(1, 0, 0, 1, 0, 0);
  m.clearRect(0, 0, canvas.width, canvas.height);
  const k = Math.min((h * d) / ((TOP[id] || 58) + 8), (w * d) / 2 / (SPAN[id] || 20));
  m.setTransform(k, 0, 0, k, (w * d) / 2, h * d - 6 * k);
  const c = { x: 0, y: 0, face: pose.face ?? 1, moving: !!pose.moving, phase: pose.phase || 0 };
  CHARACTERS[id].draw(m, c, { rm: !pose.moving, back: false, t: pose.t || 0 });
}

// ---------- the game ----------
export function createGame(canvas, cb = {}, opts = {}) {
  const emit = (name, data) => cb[name]?.(data);
  const tr = (key, vars) => gameText(key, vars, opts.t);
  const whereOf = (i) => tr('where.' + SPOTS[i].key);
  const ctx = canvas.getContext('2d');
  const mapC = document.createElement('canvas'), mctx = mapC.getContext('2d');
  const fogC = document.createElement('canvas'), fctx = fogC.getContext('2d');
  // The look's --screen filter (the red tint) is applied to the colours as they're set (tint.js), not as a CSS filter
  // on the canvas: that was a second full pass over the canvas on the GPU every frame. Same picture to within 1/255.
  const tint = tintMatrix(getComputedStyle(canvas).getPropertyValue('--screen'));
  if (tint) { tintContext(ctx, tint); tintContext(mctx, tint); tintContext(fctx, tint); canvas.style.filter = 'none'; }
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  let RM = motion.matches;
  motion.addEventListener?.('change', (e) => { RM = e.matches; });

  let dpr = 1, BW = 1, BH = 1, scale = 1, ms = 0, viewW = 760;
  let look = { you: 'ghost', them: 'bot' };
  let candle = false, notes = ['lost:', '1 sock', '/pricng', 'hello?'];
  const cam = { x: 960, y: 560 };
  const mk = () => ({ x: 0, y: 0, r: 14, face: 1, moving: false, phase: 0, path: null, hidden: false, spot: -1, light: 0, pending: -1 });
  const you = mk(), page = mk();
  page.r = 13;
  const g = {
    mode: 'seek', phase: 'idle', sneaky: false, seed: 0, t: 0, count: 0, countT: 0, elapsed: 0, left: 0,
    heat: 'none', field: null, room: null, reach: -1, act: '', idle: 0, idlePeeked: false, peekT: 0, nextPeek: 6,
    movedOnce: false, newSpot: -1, bubbles: [], stepT: 0, lastLeft: -1, icon: '', iconT: 0,
  };
  const ai = { state: 'idle', goal: -1, wait: 0, checkSpot: -1, queue: [], lastSeen: null, lostT: 0, heardT: 0, memo: new Map(), repath: 0, turnT: 0 };
  const keys = new Set();
  const stick = { id: null, x0: 0, y0: 0, x: 0, y: 0, vx: 0, vy: 0, t0: 0, moved: false, touch: false, on: false };

  // ----- sizing and the painted map -----
  function resize() {
    const r = canvas.getBoundingClientRect();
    if (!r.width || !r.height) return;
    // At most 1.5 canvas pixels per CSS pixel: on a 2x screen it looks the same (the room is soft-lit and filtered),
    // and it is 44% fewer pixels to fill every frame, with a painted map of 20 MB instead of 32.
    dpr = Math.min(1.5, window.devicePixelRatio || 1);
    BW = Math.round(r.width * dpr); BH = Math.round(r.height * dpr);
    canvas.width = BW; canvas.height = BH;
    fogC.width = Math.ceil(BW / 2); fogC.height = Math.ceil(BH / 2);
    viewW = r.width >= r.height ? 640 : 440; // world units across the box: bigger players, like a close top-down camera
    scale = BW / viewW;
    const want = Math.min(scale, 4096 / WW);
    if (Math.abs(want - ms) > 0.05) { ms = want; paintMap(); }
    buildGlass();
    snapCam();
  }
  function paintMap() {
    mapC.width = Math.ceil(WW * ms); mapC.height = Math.ceil(WH * ms);
    const m = mctx;
    m.setTransform(ms, 0, 0, ms, 0, 0);
    m.fillStyle = C.void; m.fillRect(0, 0, WW, WH);
    paintStars(m); paintFloors(m); paintWalls(m); paintBoard(m, notes);
    const order = PROPS.slice().sort((a, b) => (a.draw === 'rug' || a.draw === 'hatch' ? -1 : 0) - (b.draw === 'rug' || b.draw === 'hatch' ? -1 : 0)
      || ((a.r ? a.r[1] + a.r[3] : a.c[1] + a.c[2]) - (b.r ? b.r[1] + b.r[3] : b.c[1] + b.c[2])));
    for (const p of order) PAINT[p.draw](m, p.r || p, p);
  }
  // While paused (the opening plays on top), repainting the map waits: it's a long task that would stall the globe.
  let paused = false, mapDirty = false;
  const paintMapSoon = () => { if (paused) mapDirty = true; else paintMap(); };
  // Canvas text needs the pixel font loaded first; repaint once it is.
  document.fonts?.load('16px VT323').then(() => { if (ms) paintMapSoon(); }).catch(() => {});

  // ----- camera -----
  const viewH = () => BH / scale;
  function camTarget() {
    const vw = viewW, vh = viewH();
    return { x: clamp(you.x, vw / 2, WW - vw / 2), y: clamp(you.y - 10, Math.min(vh / 2, WH / 2), Math.max(WH - vh / 2, WH / 2)) };
  }
  function snapCam() { const c = camTarget(); cam.x = c.x; cam.y = c.y; }

  // ----- helpers -----
  const pathTo = (c, x, y) => astar(nearestWalk(c.x, c.y), nearestWalk(x, y));
  function follow(c, speed, dt) {
    if (!c.path || !c.path.length) { c.moving = false; return true; }
    const p = c.path[0], dx = p.x - c.x, dy = p.y - c.y, d = Math.hypot(dx, dy), step = speed * dt;
    if (Math.abs(dx) > 2) c.face = dx > 0 ? 1 : -1;
    if (d <= step) { c.x = p.x; c.y = p.y; c.path.shift(); } else { c.x += (dx / d) * step; c.y += (dy / d) * step; }
    c.moving = true; c.phase += dt * 14;
    return !c.path.length;
  }
  function lights() {
    const out = [];
    if (you.light > 2) out.push({ x: you.x, y: you.y - 6, r: you.light, who: 'you' });
    if (page.light > 2) out.push({ x: page.x, y: page.y - 6, r: page.light, who: 'page' });
    return out;
  }
  const litBy = (L, x, y) => Math.hypot(x - L.x, y - L.y) < L.r * 0.96 && los(L.x, L.y, x, y);
  const isLit = (x, y, ls) => ls.some((L) => litBy(L, x, y));
  function say(text, loud) { emit('say', { text, loud: !!loud }); }
  function bubble(s, text) { g.bubbles.push({ x: SPOTS[s].peek.x, y: SPOTS[s].peek.y - 26, text, t: 0 }); }
  function icon(ch) { g.icon = ch; g.iconT = 1.4; }

  // ----- reach and actions -----
  function findReach() {
    if (you.hidden) return you.spot;
    let best = -1, bd = Infinity;
    for (const s of SPOTS) {
      const du = dist(you, s.use), d = shapeDist(s.prop, you.x, you.y);
      const ok = s.exit ? du < 48 : d < 28 || du < 40;
      if (ok && Math.min(d, du) < bd) { bd = Math.min(d, du); best = s.i; }
    }
    return best;
  }
  function actKind() {
    if (you.hidden) return 'out';
    if (g.reach < 0) return '';
    if (SPOTS[g.reach].exit) return 'exit';
    return g.mode === 'seek' ? 'look' : 'hide';
  }
  const playable = () => g.phase === 'play' || (g.phase === 'count' && g.mode === 'hide');

  function act(i = g.reach) {
    if (!playable()) return;
    if (you.hidden) { comeOut(); return; }
    if (i < 0) { say(tr('game.nothing')); return; }
    const s = SPOTS[i];
    if (s.exit) { emit('exit'); return; }
    if (g.mode === 'seek') {
      if (g.phase !== 'play') return;
      if (page.hidden && page.spot === i) { found(); return; }
      bubble(i, '…'); sound.thud();
      say(tr('wrong.' + s.key), true);
    } else {
      you.hidden = true; you.spot = i; you.path = null; you.moving = false;
      you.x = s.use.x; you.y = s.use.y;
      sound.creak();
      say(tr('game.hiding', { where: whereOf(i) }), true);
    }
  }
  function comeOut() {
    you.hidden = false; you.spot = -1;
    say(tr('game.out'));
  }
  function goToSpot(i, andAct = true) {
    if (!playable() || you.hidden) return;
    const s = SPOTS[i];
    you.path = pathTo(you, s.use.x, s.use.y);
    you.pending = andAct ? i : -1;
    if (!you.path || !you.path.length) { you.path = null; you.pending = -1; if (andAct) act(i); }
  }
  function walkTo(x, y) {
    if (!playable()) return;
    if (you.hidden) { comeOut(); return; }
    const s = SPOTS.find((sp) => shapeHas(sp.prop, x, y, 10) || Math.hypot(sp.use.x - x, sp.use.y - y) < 16);
    if (s) { goToSpot(s.i, true); return; }
    you.path = pathTo(you, x, y); you.pending = -1;
  }

  // ----- starting a round -----
  function start(mode, { sneaky = false, seed = 0 } = {}) {
    Object.assign(g, { mode, sneaky, seed, phase: 'count', t: 0, elapsed: 0, heat: 'none', reach: -1, act: '', idle: 0, idlePeeked: false,
      peekT: 0, movedOnce: false, newSpot: -1, bubbles: [], lastLeft: -1, icon: '', iconT: 0, room: null }); // room: null re-announces it (in the current language)
    Object.assign(ai, { state: 'idle', goal: -1, wait: 0, checkSpot: -1, queue: [], lastSeen: null, lostT: 0, heardT: 0, memo: new Map(), repath: 0 });
    keys.clear(); stick.on = false; stick.vx = stick.vy = 0;
    for (const c of [you, page]) Object.assign(c, { path: null, hidden: false, spot: -1, moving: false, pending: -1 });
    if (mode === 'seek') {
      Object.assign(you, { x: 960, y: 600, face: 1 });
      const pick = HIDE_SPOTS_OF(seed);
      hidePage(pick.i);
      g.count = SEEK_COUNT; g.nextPeek = sneaky ? 12 : 7;
    } else {
      Object.assign(you, { x: 1010, y: 420, face: -1 });
      Object.assign(page, { x: 960, y: 172, face: 1, light: R_SEEKER });
      g.count = HIDE_COUNT; g.left = HUNT_SECONDS;
    }
    you.light = lightFor(you);
    g.countT = 1;
    snapCam();
    emit('count', { n: g.count, mode });
    sound.blip(false);
    canvas.focus({ preventScroll: true });
  }
  function hidePage(i) {
    const s = SPOTS[i];
    Object.assign(page, { hidden: true, spot: i, x: s.peek.x, y: s.peek.y + 6, light: 0, path: null, moving: false });
    g.field = distField(nearestWalk(s.use.x, s.use.y));
  }
  function go() {
    g.phase = 'play';
    emit('go', { mode: g.mode });
    sound.click();
    if (g.mode === 'hide') { say(tr('game.hunt'), true); nextGoal(); }
    else say(tr('game.seekGo'));
  }
  function end(result, extra = {}) {
    if (g.phase === 'over') return;
    g.phase = 'over';
    you.path = null; page.path = null; you.moving = page.moving = false;
    if (result === 'found') { page.hidden = false; const s = SPOTS[page.spot]; if (s) { page.x = s.use.x + 18; page.y = s.use.y; } }
    if (result === 'caught') you.hidden = false;
    emit('end', { result, mode: g.mode, secs: Math.round(g.elapsed * 10) / 10, ...extra });
  }
  function found() {
    sound.giggle();
    end('found', { key: SPOTS[page.spot]?.key || 'open', where: page.spot >= 0 ? whereOf(page.spot) : tr('where.open') });
  }
  function caught(spot) {
    sound.caught();
    end('caught', { key: spot >= 0 ? SPOTS[spot].key : 'open', where: spot >= 0 ? whereOf(spot) : tr('where.open') });
  }

  function lightFor(c) {
    if (g.phase === 'idle') return c === you ? R_YOU * (candle ? 0.62 : 1) : 0;
    if (c === you) {
      if (g.phase === 'over') return 900;
      return you.hidden ? R_HIDDEN : R_YOU * (candle ? 0.62 : 1);
    }
    if (g.mode === 'hide') return g.phase === 'over' ? 0 : R_SEEKER * (candle ? 0.75 : 1);
    if (!page.hidden) return g.phase === 'over' ? 0 : R_SNEAK;
    return g.peekT > 0 ? R_PEEK : 0;
  }

  // ----- the page hides (you seek) -----
  function heatLevel() {
    let d;
    if (page.hidden && g.field) d = g.field[nearestWalk(you.x, you.y)];
    else d = dist(you, page);
    if (!isFinite(d)) d = 9999;
    return d < 90 ? 'burning' : d < 220 ? 'hot' : d < 420 ? 'warm' : d < 700 ? 'cool' : 'cold';
  }
  function relocate(reason) {
    // Pick a spot in another room, as far from you as possible (one of the three farthest).
    const fromYou = distField(nearestWalk(you.x, you.y));
    const here = SPOTS[page.spot];
    const options = HIDE_SPOTS.filter((s) => s.i !== page.spot && s.area !== here.area)
      .map((s) => ({ s, d: fromYou[nearestWalk(s.use.x, s.use.y)] })).sort((a, b) => b.d - a.d).slice(0, 3);
    const next = options[Math.floor(Math.random() * options.length)].s;
    g.movedOnce = true;
    if (reason === 'away' || RM) { hidePage(next.i); say(tr('game.movedAway'), true); sound.scurry(); return; }
    page.hidden = false; page.x = here.use.x; page.y = here.use.y;
    page.path = pathTo(page, next.use.x, next.use.y); g.newSpot = next.i;
    sound.scurry();
    say(tr('game.moved'), true);
  }
  function hiderUpdate(dt) {
    if (page.hidden) {
      if (g.peekT > 0) g.peekT -= dt;
      else {
        g.nextPeek -= dt;
        const idlePeek = g.idle > 6 && !g.idlePeeked;
        if (g.nextPeek <= 0 || idlePeek) {
          g.peekT = 1.5; g.nextPeek = g.sneaky ? 11 + Math.random() * 4 : 7 + Math.random() * 3;
          if (idlePeek) g.idlePeeked = true;
        }
      }
      if (g.idle < 0.2) g.idlePeeked = false;
    } else {
      const arrived = follow(page, 215, dt);
      if (dist(you, page) < 34 && isLit(page.x, page.y, lights())) { found(); return; }
      if (arrived) hidePage(g.newSpot);
    }
    const lvl = heatLevel();
    if (lvl !== g.heat) { g.heat = lvl; emit('heat', { level: lvl, mode: 'seek' }); }
    if (g.sneaky && !g.movedOnce && page.hidden && (lvl === 'hot' || lvl === 'burning')) relocate('moved');
  }

  // ----- the page hunts (you hide) -----
  function spotsNear(p, radius, max) {
    return HIDE_SPOTS.filter((s) => dist(s.use, p) < radius).sort((a, b) => dist(a.use, p) - dist(b.use, p)).slice(0, max).map((s) => s.i);
  }
  function goSpot(i) {
    ai.goal = i; page.path = pathTo(page, SPOTS[i].use.x, SPOTS[i].use.y);
  }
  function nextGoal() {
    if (ai.queue.length) { ai.state = 'investigate'; goSpot(ai.queue.shift()); return; }
    ai.state = 'patrol';
    const cands = HIDE_SPOTS.filter((s) => g.t - (ai.memo.get(s.i) ?? -99) > 20);
    if (cands.length && Math.random() < 0.75) {
      // Nearby spots are likelier. After 15 s it starts to sense which room you're in.
      const sense = g.elapsed > 15 ? 1 + Math.min(3, (g.elapsed - 15) / 8) : 1;
      const yourArea = areaAt(you.x, you.y);
      const w = cands.map((s) => (s.area === yourArea ? sense : 1) / (dist(s.use, page) + 150));
      let r = Math.random() * w.reduce((a, b) => a + b, 0), k = 0;
      while (r > w[k] && k < w.length - 1) r -= w[k++];
      goSpot(cands[k].i);
    } else {
      const far = WAYPOINTS.filter((p) => dist(p, page) > 220);
      const p = far[Math.floor(Math.random() * far.length)];
      ai.goal = -1; page.path = pathTo(page, p.x, p.y);
    }
  }
  function seekerUpdate(dt) {
    const d = dist(page, you);
    const sees = !you.hidden && d < page.light * 0.92 && los(page.x, page.y - 6, you.x, you.y - 6);
    if (sees) {
      if (ai.state !== 'chase') { ai.state = 'chase'; icon('!'); sound.alert(); say(tr('game.seen'), true); }
      ai.lastSeen = { x: you.x, y: you.y }; ai.lostT = 0;
      if (d < 30) { caught(-1); return; }
      ai.repath -= dt;
      if (ai.repath <= 0 || !page.path || !page.path.length) { page.path = pathTo(page, you.x, you.y); ai.repath = 0.2; }
      follow(page, 182, dt);
      return;
    }
    if (ai.state === 'chase') {
      ai.lostT += dt;
      if (!page.path || !page.path.length) page.path = pathTo(page, ai.lastSeen.x, ai.lastSeen.y);
      const there = follow(page, 182, dt);
      if (ai.lostT > 0.7 || there) {
        ai.queue = spotsNear(ai.lastSeen, 320, 3);
        ai.state = 'investigate'; ai.goal = -1; page.path = pathTo(page, ai.lastSeen.x, ai.lastSeen.y);
        icon('?'); say(tr('game.lost'), true);
      }
      return;
    }
    ai.heardT -= dt;
    if (you.moving && !you.hidden && d < HEAR && ai.state !== 'check' && ai.heardT <= 0) {
      ai.heardT = 2.5; icon('?'); say(tr('game.heard'), true);
      ai.lastSeen = { x: you.x + (Math.random() - 0.5) * 80, y: you.y + (Math.random() - 0.5) * 80 };
      ai.queue = spotsNear(you, 220, 2);
      ai.state = 'investigate'; ai.goal = -1; page.path = pathTo(page, ai.lastSeen.x, ai.lastSeen.y);
    }
    if (ai.state === 'check') {
      ai.wait -= dt; page.moving = false;
      if (ai.wait <= 0) {
        ai.memo.set(ai.checkSpot, g.t);
        if (you.hidden && you.spot === ai.checkSpot) { caught(ai.checkSpot); return; }
        nextGoal();
      }
      return;
    }
    if (ai.state === 'look') {
      ai.wait -= dt; page.moving = false; ai.turnT -= dt;
      if (ai.turnT <= 0) { page.face *= -1; ai.turnT = 0.35; }
      if (ai.wait <= 0) nextGoal();
      return;
    }
    const arrived = follow(page, ai.state === 'investigate' ? 160 : 138, dt);
    if (arrived) {
      if (ai.goal >= 0) {
        ai.state = 'check'; ai.checkSpot = ai.goal; ai.wait = 0.75; ai.goal = -1;
        bubble(ai.checkSpot, '?!');
        if (d < 520) { sound.thud(); say(tr('game.checking', { where: whereOf(ai.checkSpot) })); }
      } else { ai.state = 'look'; ai.wait = 0.6; ai.turnT = 0; }
    }
  }

  // ----- per frame -----
  function update(dt) {
    g.t += dt;
    if (g.phase === 'count') {
      g.countT -= dt;
      if (g.countT <= 0) {
        g.count--; g.countT = 1;
        if (g.count <= 0) go(); else { emit('count', { n: g.count, mode: g.mode }); sound.blip(g.count <= 3); }
      }
    }
    // you
    let ix = 0, iy = 0;
    if (keys.has('left')) ix -= 1; if (keys.has('right')) ix += 1;
    if (keys.has('up')) iy -= 1; if (keys.has('down')) iy += 1;
    ix += stick.vx; iy += stick.vy;
    const mag = Math.hypot(ix, iy);
    you.moving = false;
    if (playable() && !(g.mode === 'seek' && g.phase === 'count')) {
      if (mag > 0.15) {
        if (you.hidden) comeOut();
        you.path = null; you.pending = -1;
        const k = (Math.min(1, mag) * SPEED * dt) / mag;
        you.x += ix * k; resolve(you); you.y += iy * k; resolve(you);
        you.moving = true; you.phase += dt * 14;
        if (Math.abs(ix) > 0.1) you.face = ix > 0 ? 1 : -1;
      } else if (you.path && !you.hidden) {
        const done = follow(you, SPEED, dt); resolve(you);
        if (done) {
          you.path = null;
          const s = you.pending; you.pending = -1;
          if (s >= 0) { g.reach = findReach(); act(s); }
        }
      }
    }
    if (you.moving) {
      g.idle = 0; g.stepT -= dt;
      if (g.stepT <= 0) { g.stepT = 0.3; sound.step(); }
    } else g.idle += dt;

    if (g.phase === 'play') {
      g.elapsed += dt;
      if (g.mode === 'seek') hiderUpdate(dt);
      else {
        const px = page.x, py = page.y;
        seekerUpdate(dt);
        // its footsteps, one per stride as it really walks: louder and drier the closer it is, on the side it's on
        if (g.phase === 'play') {
          g.hunterWalk = (g.hunterWalk || 0) + Math.hypot(page.x - px, page.y - py);
          if (g.hunterWalk >= 46) {
            g.hunterWalk = 0;
            const d = dist(page, you);
            if (d < 900) sound.hunterStep(1 - d / 900, (page.x - you.x) / 420);
          }
        }
        g.left -= dt;
        const L = Math.max(0, Math.ceil(g.left));
        if (L !== g.lastLeft) { g.lastLeft = L; emit('timer', { left: L, total: HUNT_SECONDS }); }
        const dd = dist(page, you);
        const lvl = dd < 120 ? 'burning' : dd < 220 ? 'hot' : dd < 360 ? 'warm' : dd < 560 ? 'cool' : 'cold';
        if (lvl !== g.heat) { g.heat = lvl; emit('heat', { level: lvl, mode: 'hide' }); }
        if (g.left <= 0 && g.phase === 'play') { sound.giggle(); end('survived'); }
      }
    }

    // lights ease toward where they should be
    const k = RM ? 1 : Math.min(1, dt * 5);
    you.light += (lightFor(you) - you.light) * k;
    page.light += (lightFor(page) - page.light) * k;

    // camera
    const ct = camTarget(), ck = RM ? 1 : 1 - Math.exp(-dt * 7);
    cam.x += (ct.x - cam.x) * ck; cam.y += (ct.y - cam.y) * ck;

    // HUD bits, only when they change
    const room = areaAt(you.x, you.y);
    if (room && room !== g.room) { g.room = room; emit('room', { id: room, name: tr('room.' + room) }); }
    g.reach = playable() ? findReach() : -1;
    const a = actKind();
    if (a !== g.act) { g.act = a; emit('act', { kind: a, spot: g.reach >= 0 ? SPOTS[g.reach] : null }); }
    for (const b of g.bubbles) b.t += dt;
    g.bubbles = g.bubbles.filter((b) => b.t < 1.1);
    if (g.iconT > 0) g.iconT -= dt;
  }

  // ----- drawing -----
  function render() {
    const vw = viewW, vh = viewH();
    const ox = cam.x - vw / 2, oy = cam.y - vh / 2;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = C.void; ctx.fillRect(0, 0, BW, BH);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(mapC, ox * ms, oy * ms, vw * ms, vh * ms, 0, 0, BW, BH);
    ctx.setTransform(scale, 0, 0, scale, -ox * scale, -oy * scale);

    const ls = lights();
    const polys = ls.map((L) => lightPoly(L.x, L.y, L.r));

    // what you can reach glows, like a usable object should
    if (g.reach >= 0 && playable() && !you.hidden) outline(SPOTS[g.reach].prop);
    // visit-1 tell: a paper corner sticking out of the hiding spot
    if (g.mode === 'seek' && !g.sneaky && page.hidden && g.phase !== 'idle') {
      const s = SPOTS[page.spot];
      if (isLit(s.peek.x, s.peek.y, ls)) corner(s.peek.x + 10, s.peek.y + 4);
    }
    // players, only where a light reaches them
    const showPage = g.phase !== 'idle' && !page.hidden && isLit(page.x, page.y - 10, ls);
    const showYou = !you.hidden;
    const actors = [];
    if (showYou) actors.push([you, () => CHARACTERS[look.you].draw(ctx, you, { rm: RM, back: false, t: g.t })]);
    if (showPage) actors.push([page, () => CHARACTERS[look.them].draw(ctx, page, { rm: RM, back: g.mode === 'hide' && g.phase === 'count', t: g.t })]);
    actors.sort((a, b) => a[0].y - b[0].y).forEach(([, fn]) => fn());

    // fog: dark everywhere, lights cut out of it
    fctx.setTransform(1, 0, 0, 1, 0, 0);
    fctx.globalCompositeOperation = 'source-over';
    fctx.clearRect(0, 0, fogC.width, fogC.height);
    fctx.fillStyle = candle ? 'rgba(0, 0, 0, .95)' : FOG; fctx.fillRect(0, 0, fogC.width, fogC.height);
    const fs = scale / 2;
    fctx.setTransform(fs, 0, 0, fs, -ox * fs, -oy * fs);
    fctx.globalCompositeOperation = 'destination-out';
    ls.forEach((L, i) => {
      const grad = fctx.createRadialGradient(L.x, L.y, 0, L.x, L.y, L.r);
      grad.addColorStop(0, 'rgba(0,0,0,1)'); grad.addColorStop(0.62, 'rgba(0,0,0,1)'); grad.addColorStop(1, 'rgba(0,0,0,0)');
      fctx.fillStyle = grad; fillPoly(fctx, polys[i]);
    });
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(fogC, 0, 0, BW, BH);

    // coloured light on top
    ctx.setTransform(scale, 0, 0, scale, -ox * scale, -oy * scale);
    ctx.globalCompositeOperation = 'lighter';
    ls.forEach((L, i) => {
      const grad = ctx.createRadialGradient(L.x, L.y, 0, L.x, L.y, L.r);
      const rgb = candle ? '255, 170, 80' : L.who === 'you' ? '70, 170, 255' : '200, 225, 255';
      grad.addColorStop(0, `rgba(${rgb}, .16)`); grad.addColorStop(1, `rgba(${rgb}, 0)`);
      ctx.fillStyle = grad; fillPoly(ctx, polys[i]);
    });
    ctx.globalCompositeOperation = 'source-over';

    // things that glow in the dark
    exitSign();
    if (g.mode === 'seek' && page.hidden && g.peekT > 0 && g.phase === 'play') {
      const s = SPOTS[page.spot];
      if (dist(you, s.peek) < 640 && los(you.x, you.y - 6, s.peek.x, s.peek.y)) glowEyes(ctx, s.peek.x, s.peek.y, C.ice, !RM && g.peekT < 0.25);
    }
    if (you.hidden) glowEyes(ctx, SPOTS[you.spot].peek.x, SPOTS[you.spot].peek.y, '#ffffff', false);
    for (const b of g.bubbles) speech(b.x, b.y - (RM ? 0 : b.t * 8), b.text, 1 - Math.max(0, b.t - 0.7) / 0.4);
    if (showYou) tag(ctx, you.x, you.y - 52, 'you', C.ice);
    else tag(ctx, SPOTS[you.spot].peek.x, SPOTS[you.spot].peek.y - 14, 'you', 'rgba(124, 196, 255, .7)');
    if (showPage) {
      tag(ctx, page.x, page.y - 54, '404', '#f2f2f2');
      if (g.iconT > 0 && g.mode === 'hide') tag(ctx, page.x + 18, page.y - 66, g.icon, g.icon === '!' ? '#ff8b8b' : '#ffd166');
    }
    // seek-mode count: your eyes are shut
    if (g.phase === 'count' && g.mode === 'seek') {
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = 'rgba(0, 0, 0, .94)'; ctx.fillRect(0, 0, BW, BH);
    }
    // touch joystick
    if (stick.on && stick.touch && stick.moved) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      const R = 46 * dpr;
      circle(ctx, stick.x0, stick.y0, R, 'rgba(124, 196, 255, .12)', 'rgba(191, 227, 255, .6)', 2 * dpr);
      circle(ctx, stick.x0 + stick.vx * R, stick.y0 + stick.vy * R, 18 * dpr, 'rgba(191, 227, 255, .55)', '#eaf6ff', 2 * dpr);
    }
    drawGlass();
  }

  // ----- the glass over the room -----
  // The tube's inner glow (.stage-top), its inner frame that hums (.stage-top::before), the vignette (.scan) and the
  // rolling scanlines (.scan::before) used to be four layers over this canvas. The canvas changes every frame, so the
  // GPU blended all four again every frame at the screen's full resolution. Now they're painted once (read from those
  // elements' CSS, which stays the source of truth) into one image drawn at the end of each frame, and the scanlines are
  // one pattern fill. The elements are hidden (.glass-drawn). Two images: with the frame, and without it for the
  // moments the tube hums (its flicker, 11 s apart).
  const wrap = canvas.closest('.stage-wrap');
  const stageTop = wrap?.querySelector('.stage-top'), scanEl = wrap?.querySelector('.scan');
  let glassOn = null, glassOff = null, scanPat = null, scanA = 0;
  const px = (v) => parseFloat(v) || 0;
  function shadows(str) { // computed box-shadow -> [{ color, x, y, blur, spread, inset }]
    if (!str || str === 'none') return [];
    return str.split(/,(?![^(]*\))/).map((s) => {
      const color = (s.match(/rgba?\([^)]*\)|#[0-9a-f]+/i) || ['transparent'])[0];
      const n = s.replace(color, '').match(/-?[\d.]+px/g)?.map(px) || [];
      return { color, x: n[0] || 0, y: n[1] || 0, blur: n[2] || 0, spread: n[3] || 0, inset: /inset/.test(s) };
    });
  }
  const radius = (cs) => { const v = cs.borderTopLeftRadius.split(' ').map(px); return { x: v[0], y: v[1] ?? v[0] }; };
  function rrPath(c, x, y, w, h, r) { c.beginPath(); c.roundRect(x, y, w, h, [{ x: r.x * dpr, y: r.y * dpr }]); }
  // box shadows of a rounded box (x, y, w, h in canvas pixels): outer ones outside it, inset ones inside it
  function boxShadows(c, list, x, y, w, h, r, inset) {
    const OFF = (BW + BH) * 2;
    for (const s of list) {
      if (s.inset !== inset) continue;
      c.save();
      // clip to where this shadow may show, then cast it from a shape drawn far off to the left
      c.beginPath();
      if (inset) c.roundRect(x, y, w, h, [{ x: r.x * dpr, y: r.y * dpr }]);
      else { c.rect(-BW, -BH, BW * 3, BH * 3); c.roundRect(x, y, w, h, [{ x: r.x * dpr, y: r.y * dpr }]); }
      c.clip('evenodd');
      c.shadowColor = s.color; c.shadowBlur = s.blur * dpr; c.shadowOffsetX = OFF + s.x * dpr; c.shadowOffsetY = s.y * dpr;
      c.fillStyle = '#000';
      c.beginPath();
      const sp = s.spread * dpr * (inset ? -1 : 1);
      if (inset) { c.rect(x - OFF - w, y - h, w * 3, h * 3); c.roundRect(x - OFF - sp, y - sp, w + 2 * sp, h + 2 * sp, [{ x: r.x * dpr, y: r.y * dpr }]); c.fill('evenodd'); }
      else { c.roundRect(x - OFF - sp, y - sp, w + 2 * sp, h + 2 * sp, [{ x: r.x * dpr, y: r.y * dpr }]); c.fill(); }
      c.restore();
    }
  }
  function buildGlass() {
    glassOn = glassOff = scanPat = null;
    if (!stageTop || !scanEl || !CanvasRenderingContext2D.prototype.roundRect) return;
    const top = getComputedStyle(stageTop), ring = getComputedStyle(stageTop, '::before');
    const scan = getComputedStyle(scanEl), lines = getComputedStyle(scanEl, '::before');
    const mk = () => { const c = document.createElement('canvas'); c.width = BW; c.height = BH; return c; };
    const paint = (withRing) => {
      const c = mk(), x = c.getContext('2d');
      const tr = radius(top), sh = shadows(top.boxShadow);
      boxShadows(x, sh, 0, 0, BW, BH, tr, true);
      if (withRing && ring.display !== 'none') {
        const ix = 0.014 * BW, iy = 0.014 * BH, rw = BW - 2 * ix, rh = BH - 2 * iy, rr = radius(ring), rs = shadows(ring.boxShadow);
        boxShadows(x, rs, ix, iy, rw, rh, rr, false);
        boxShadows(x, rs, ix, iy, rw, rh, rr, true);
        const bw = px(ring.borderTopWidth) * dpr;
        if (bw) { x.strokeStyle = ring.borderTopColor; x.lineWidth = bw; rrPath(x, ix + bw / 2, iy + bw / 2, rw - bw, rh - bw, { x: Math.max(0, rr.x - bw / dpr / 2), y: Math.max(0, rr.y - bw / dpr / 2) }); x.stroke(); }
      }
      // the vignette: radial-gradient(120% 90% at 50% 50%, transparent 58%, rgba(0, 0, 0, .6) 100%) at .scan's opacity
      x.save(); x.globalAlpha = px(scan.opacity);
      x.translate(BW / 2, BH / 2); x.scale(1.2 * BW, 0.9 * BH);
      const g = x.createRadialGradient(0, 0, 0, 0, 0, 1);
      g.addColorStop(0.58, 'rgba(0, 0, 0, 0)'); g.addColorStop(1, 'rgba(0, 0, 0, .6)');
      x.fillStyle = g; x.fillRect(-0.5 / 1.2, -0.5 / 0.9, 1 / 1.2, 1 / 0.9);
      x.restore();
      return c;
    };
    glassOn = paint(true);
    glassOff = ring.display === 'none' ? glassOn : paint(false);
    // scanlines: 2 px clear, 2 px dark (rgba(0, 0, 0, .32)), at .scan's and its ::before's opacity
    scanA = 0.32 * px(scan.opacity) * px(lines.opacity === '' ? 1 : lines.opacity);
    const p = Math.max(2, Math.round(4 * dpr)), t = document.createElement('canvas');
    t.width = 1; t.height = p;
    const tx = t.getContext('2d'); tx.fillStyle = `rgba(0, 0, 0, ${scanA})`; tx.fillRect(0, Math.round(p / 2), 1, p - Math.round(p / 2));
    scanPat = ctx.createPattern(t, 'repeat');
    wrap.classList.add('glass-drawn');
  }
  // the frame's hum (@keyframes hum, 11 s): 0-93% lit, 94% .55, 94.6% lit, 95.4% .7, 96% lit
  function humming(now) {
    if (RM) return false;
    const k = (now % 11000) / 11000;
    return (k > 0.935 && k < 0.946) || (k > 0.95 && k < 0.958);
  }
  function drawGlass() {
    if (!glassOn) return;
    const now = performance.now();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(humming(now) ? glassOff : glassOn, 0, 0);
    if (scanPat && scanA > 0) {
      // rolls down 100 px every 7 s (@keyframes roll); still under reduced motion
      const off = RM ? 0 : ((now % 7000) / 7000) * 100 * dpr;
      ctx.translate(0, off % Math.max(2, Math.round(4 * dpr)));
      ctx.fillStyle = scanPat; ctx.fillRect(0, -8 * dpr, BW, BH + 16 * dpr);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
    }
  }

  function fillPoly(c, pts) {
    c.beginPath(); c.moveTo(pts[0], pts[1]);
    for (let i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]);
    c.closePath(); c.fill();
  }
  function outline(p) {
    ctx.save(); ctx.shadowColor = C.ice; ctx.shadowBlur = 12 * dpr; ctx.strokeStyle = '#bfe3ff'; ctx.lineWidth = 2.5;
    ctx.beginPath();
    if (p.c) ctx.arc(p.c[0], p.c[1], p.c[2] + 4, 0, Math.PI * 2);
    else if (p.draw === 'door') ctx.rect(p.r[0] + 2, p.r[1] + 16, p.r[2] - 4, 44);
    else ctx.rect(p.r[0] - 4, p.r[1] - 4, p.r[2] + 8, p.r[3] + 8);
    ctx.stroke(); ctx.restore();
  }
  function corner(x, y) {
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 12, y - 3); ctx.lineTo(x + 6, y + 9); ctx.closePath();
    ctx.fillStyle = C.paper; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = C.ink; ctx.stroke();
  }
  function speech(x, y, text, alpha) {
    ctx.save(); ctx.globalAlpha = Math.max(0, alpha);
    rr(ctx, x - 16, y - 14, 32, 22, 8); ctx.fillStyle = '#f6faff'; ctx.fill(); ctx.lineWidth = 2.5; ctx.strokeStyle = C.ink; ctx.stroke();
    ctx.fillStyle = C.ink; ctx.font = '18px "Courier Prime", "IBM Plex Mono", monospace'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(text, x, y - 3);
    ctx.restore();
  }
  function exitSign() {
    const x = 1145, y = 49;
    ctx.save();
    rr(ctx, x - 20, y - 7, 40, 14, 2); ctx.fillStyle = '#04121f'; ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = C.ink; ctx.stroke();
    ctx.shadowColor = C.ice; ctx.shadowBlur = 10 * dpr; ctx.fillStyle = '#dff1ff';
    ctx.font = '13px "Courier Prime", "IBM Plex Mono", monospace'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('EXIT →', x, y + 1);
    ctx.restore();
  }

  // ----- input -----
  const KEYMAP = { ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down' };
  function key(code, down) {
    const k = KEYMAP[code];
    if (!k) return false;
    if (down) keys.add(k); else keys.delete(k);
    return playable();
  }
  function toWorld(cx, cy) {
    const r = canvas.getBoundingClientRect();
    const vw = viewW, vh = viewH();
    return { x: cam.x - vw / 2 + ((cx - r.left) * dpr) / scale, y: cam.y - vh / 2 + ((cy - r.top) * dpr) / scale };
  }
  canvas.addEventListener('pointerdown', (e) => {
    if (!playable()) return;
    sound.wake();
    canvas.setPointerCapture?.(e.pointerId);
    const r = canvas.getBoundingClientRect();
    Object.assign(stick, { id: e.pointerId, x0: (e.clientX - r.left) * dpr, y0: (e.clientY - r.top) * dpr, cx: e.clientX, cy: e.clientY, vx: 0, vy: 0,
      t0: performance.now(), moved: false, touch: e.pointerType !== 'mouse', on: true });
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!stick.on || e.pointerId !== stick.id) return;
    const r = canvas.getBoundingClientRect();
    const x = (e.clientX - r.left) * dpr, y = (e.clientY - r.top) * dpr;
    if (!stick.moved && Math.hypot(x - stick.x0, y - stick.y0) > 10 * dpr) stick.moved = true;
    if (!stick.moved) return;
    if (stick.touch) {
      // a joystick that appears wherever your thumb lands
      const R = 46 * dpr, dx = x - stick.x0, dy = y - stick.y0, d = Math.hypot(dx, dy) || 1, m = Math.min(1, d / R);
      stick.vx = (dx / d) * m; stick.vy = (dy / d) * m;
    } else {
      // mouse held down: walk toward the pointer
      const w = toWorld(e.clientX, e.clientY), dx = w.x - you.x, dy = w.y - (you.y - 20), d = Math.hypot(dx, dy) || 1;
      const m = Math.min(1, d / 60);
      stick.vx = (dx / d) * m; stick.vy = (dy / d) * m;
    }
  });
  const release = (e) => {
    if (!stick.on || e.pointerId !== stick.id) return;
    const tap = !stick.moved && performance.now() - stick.t0 < 400;
    stick.on = false; stick.vx = stick.vy = 0;
    if (tap) { const w = toWorld(e.clientX, e.clientY); walkTo(w.x, w.y); }
  };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', (e) => { if (e.pointerId === stick.id) { stick.on = false; stick.vx = stick.vy = 0; } });

  // ----- loop -----
  // The loop asks for no frames at all while the box is off screen or paused (every frame the page draws also
  // ticks every CSS animation on it), and draws at ~30 fps while nobody is playing (the start card, a result).
  let raf = 0, idleT = 0, last = performance.now(), onScreen = true;
  const io = new IntersectionObserver(([en]) => { onScreen = en.isIntersecting; wakeLoop(); });
  io.observe(canvas);
  function wakeLoop() {
    if (raf || idleT || !onScreen || paused) return;
    last = performance.now();
    raf = requestAnimationFrame(frame);
  }
  function frame(now) {
    raf = 0;
    if (!onScreen || paused) return; // wakeLoop() starts it again
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (BW > 1) { update(dt); render(); }
    const busy = g.phase === 'play' || g.phase === 'count' || stick.on || keys.size || you.path;
    if (busy) raf = requestAnimationFrame(frame);
    else idleT = setTimeout(() => { idleT = 0; raf = requestAnimationFrame(frame); }, 26);
  }
  const ro = new ResizeObserver(() => resize());
  ro.observe(canvas);
  Object.assign(you, { x: 960, y: 600 });
  resize();
  you.light = R_YOU;
  raf = requestAnimationFrame(frame);

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && g.phase === 'play' && g.mode === 'seek' && page.hidden) relocate('away');
  });

  return {
    start, act: () => act(), key, goToSpot, walkTo, resize,
    get spots() { return SPOTS.map(({ i, key: k, name, area, exit }) => ({ i, key: k, name, area, exit, where: tr('where.' + k), room: tr('room.' + area) })); },
    setCandle(v) { candle = !!v; buildGlass(); },
    setLook(v) { look = { ...look, ...v }; },
    setNotes(list) { notes = list; if (ms) paintMapSoon(); },
    // pause(true): stop drawing (nothing to see under the opening); pause(false): catch up and carry on
    pause(v) { paused = !!v; if (!paused && mapDirty) { mapDirty = false; paintMap(); } wakeLoop(); },
    reset() { g.phase = 'idle'; you.hidden = false; page.hidden = true; page.light = 0; Object.assign(you, { x: 960, y: 600, path: null }); snapCam(); },
    get phase() { return g.phase; },
    get mode() { return g.mode; },
    hint() { return g.mode === 'seek' && page.spot >= 0 ? tr('room.' + SPOTS[page.spot].area) : null; },
    debug: () => ({ phase: g.phase, mode: g.mode, you: { x: you.x, y: you.y, hidden: you.hidden }, page: { x: page.x, y: page.y, hidden: page.hidden, spot: page.spot, light: page.light }, ai: ai.state, heat: g.heat, reach: g.reach }),
    destroy() { cancelAnimationFrame(raf); clearTimeout(idleT); paused = true; io.disconnect(); ro.disconnect(); },
  };
}

