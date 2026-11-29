// Ready or Not (prototype 3): the 404 page hides somewhere in three rooms and plays hide and seek with you.
// Find it (or survive its hunt) and it walks you to the page you meant to visit.
//
// game.js draws and runs the game inside #stage-wrap. This file wires it to the rest of the page:
// the globe opening, the panel (modes, hard mode, characters, hint), the HUD, the dialogs, the reward
// redirect, the guide, search, the guestbook wall, the attic, languages, sound and offline mode.
import { state as store, persist } from './store.js';
import { normalizePath, hash, personalityOf } from './seed.js';
import { createGame, gameText, CHARACTERS, CHARACTER_IDS, drawPreview, hideSpotFor } from './game.js';
import { playGlobe } from './globe.js';
import { t, setLang, getLang, detectLang, fmtNum, LANGS } from './i18n.js';
import * as sound from './sound.js';
import { guessRoute, searchSite } from './guess.js';
import * as wall from './guestbook.js';
import { initTour } from './tour.js';
import { initRecover } from './recover.js';

const $ = (s) => document.querySelector(s);
const el = {
  html: document.documentElement, body: document.body,
  wrap: $('#stage-wrap'), canvas: $('#game'), intro: $('#intro'),
  label: $('#label'), crumb: $('#crumb-path'), explain: $('#explain'),
  start: $('#g-start'), count: $('#g-count'), countN: $('#g-count-n'), countCap: $('#g-count-cap'),
  meterBox: $('#g-meter'), meter: $('#meter'), meterLabel: $('#meter-label'), heat: $('#heat'), timer: $('#timer'),
  room: $('#g-room'), say: $('#say'), use: $('#g-use'), useLabel: $('#g-use-label'), spotList: $('#spot-list'),
  sneaky: $('#sneaky'), cast: $('#cast'), castNow: $('#cast-now'), blurb: $('#pick-blurb'),
  offline: $('#offline'), again: $('#again'), sr: $('#sr'), redact: $('#redact'), redactText: $('#redact-text'),
  band: $('#band'), headers: $('#headers'),
  back: $('#back'), giveup: $('#giveup'), lang: $('#lang'), sound: $('#sound'), atticBtn: $('#attic-btn'),
  searchForm: $('#search'), q: $('#q'), searchLink: $('#search-link'), results: $('#results'),
  dlgFound: $('#dlg-found'), dlgSwap: $('#dlg-swap'), dlgAttic: $('#dlg-attic'),
};

// ---------- setup ----------
const motionQuery = matchMedia('(prefers-reduced-motion: reduce)');
let RM = motionQuery.matches;
motionQuery.addEventListener?.('change', (e) => { RM = e.matches; });
const coarse = matchMedia('(pointer: coarse)').matches;
const narrow = matchMedia('(max-width: 860px)');

const params = new URLSearchParams(location.search);
const path = normalizePath(location.pathname);
const shownPath = location.pathname.length > 48 ? location.pathname.slice(0, 45) + '…' : location.pathname;
const seed = hash(path);
const personality = personalityOf(path);
const guess = guessRoute(path);

const forced = parseInt(params.get('visit'), 10);
if (!forced) { store.visits = (store.visits || 0) + 1; persist(); }
const visit = forced > 0 ? forced : store.visits;
// Visits 1 and 2 suggest seeking (visit 2 in hard mode); every third visit suggests swapping roles.
const suggested = visit % 3 === 0 ? 'hide' : 'seek';
el.sneaky.checked = visit % 3 === 2;

setLang(store.lang || detectLang());
sound.setOn(!!store.sound);
const tr = (key, vars) => gameText(key, vars, t); // game words: our translations first, the game's English after

let mode = suggested;
let round = 0;
let peeked = false;
let heatLevel = 'none';
let wallEntries = [];
const look = { you: 'ghost', them: 'bot', ...(store.look || {}) };
for (const k of ['you', 'them']) if (!CHARACTERS[look[k]]) look[k] = k === 'you' ? 'ghost' : 'bot';

const say = (msg) => toast(msg);
function announce(msg) {
  el.sr.textContent = '';
  setTimeout(() => { el.sr.textContent = msg; }, 40);
}

// ---------- the game ----------
el.meter.innerHTML = '<i></i>'.repeat(10);
const bars = [...el.meter.children];
const LEVELS = { none: 0, cold: 2, cool: 4, warm: 6, hot: 8, burning: 10 };

const game = createGame(el.canvas, {
  count({ n, mode: m }) {
    el.count.hidden = false;
    el.count.classList.toggle('g-small', m === 'hide');
    el.countN.textContent = fmtNum(n);
    el.countCap.textContent = t(m === 'seek' ? 'countSeek' : 'countHide');
    if (n === (m === 'seek' ? 3 : 10)) announce(el.countCap.textContent);
  },
  go() {
    el.count.hidden = true;
    characterTip();
  },
  heat({ level, mode: m }) {
    heatLevel = level;
    bars.forEach((b, i) => b.classList.toggle('on', i < LEVELS[level]));
    el.meterBox.dataset.level = level;
    el.heat.textContent = level === 'none' ? '' : t((m === 'seek' ? 'm.' : 'd.') + level);
  },
  timer({ left }) {
    el.timer.textContent = fmtNum(left) + 's';
    el.timer.classList.toggle('urgent', left <= 10);
  },
  room({ name }) {
    el.room.textContent = name;
    el.room.classList.remove('show'); void el.room.offsetWidth; el.room.classList.add('show');
  },
  act({ kind }) {
    el.useLabel.textContent = t('act.' + (kind || (mode === 'seek' ? 'look' : 'hide')));
    el.use.disabled = !kind;
  },
  say({ text, loud }) {
    say(text);
    if (loud) announce(text);
  },
  end(r) {
    el.count.hidden = true;
    el.wrap.classList.remove('playing');
    toast('');
    heatLevel = 'none';
    if (r.result === 'found') found(r.secs, r.key);
    else endSwap(r.result === 'survived', r.where);
  },
  exit() { announce(t('sulk')); go('/'); },
}, { t });

