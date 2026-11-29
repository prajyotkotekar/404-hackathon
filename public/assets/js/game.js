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

