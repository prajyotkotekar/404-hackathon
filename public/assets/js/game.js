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

