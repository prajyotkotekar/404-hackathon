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

function startRound(m) {
  mode = m;
  round++;
  stopRedirect();
  for (const d of [el.dlgFound, el.dlgSwap]) if (d.open) d.close();
  el.start.hidden = true;
  el.again.hidden = true;
  el.wrap.classList.add('playing');
  document.querySelectorAll('.g-mode').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === m)));
  el.meterLabel.textContent = t(m === 'seek' ? 'meterSeek' : 'meterHide');
  el.meterBox.classList.toggle('danger', m === 'hide');
  el.meterBox.dataset.level = 'none';
  bars.forEach((b) => b.classList.remove('on'));
  el.heat.textContent = '';
  el.timer.hidden = m !== 'hide';
  el.timer.textContent = fmtNum(45) + 's';
  el.timer.classList.remove('urgent');
  peeked = false;
  el.redact.setAttribute('aria-expanded', 'false');
  // The first round hides where this URL says; later rounds pick somewhere new.
  game.start(m, { sneaky: el.sneaky.checked && m === 'seek', seed: round === 1 ? seed : Math.floor(Math.random() * 2 ** 31) });
  setHint();
  renderSpots();
  toast(m === 'hide' ? t('runHide') : '');
}

function setHint() {
  const room = game.hint();
  el.redactText.textContent = mode === 'seek' && room ? t('side.room', { room }) : t('hideHint');
}

function showStart() {
  if (game.phase === 'play' || game.phase === 'count') return;
  el.start.hidden = false;
  el.start.querySelectorAll('.g-big').forEach((b) => b.classList.toggle('suggested', b.dataset.mode === mode));
}

// One short line inside the box, above the room name; it fades after a few seconds.
let toastT = 0;
function toast(text) {
  clearTimeout(toastT);
  el.say.textContent = text;
  el.say.classList.toggle('show', !!text);
  if (text) toastT = setTimeout(() => el.say.classList.remove('show'), 4200);
}

// First round only: characters can be swapped while playing.
function characterTip() {
  if (store.tipChars) return;
  store.tipChars = true;
  persist();
  setTimeout(() => toast(t('tipChars', { where: t(narrow.matches ? 'tipBelow' : 'tipLeft') })), 5000);
}

function renderSpots() {
  el.spotList.textContent = '';
  for (const s of game.spots) {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button';
    b.append((s.exit ? t('exitDoor') : mode === 'seek' ? tr('look.' + s.key) : t('hideAt', { where: s.where })) + ' ');
    const sm = document.createElement('small');
    sm.textContent = s.room;
    b.append(sm);
    b.addEventListener('click', () => {
      if (game.phase !== 'play' && game.phase !== 'count') startRound(mode);
      game.goToSpot(s.i, true);
      el.canvas.focus({ preventScroll: true });
    });
    li.append(b);
    el.spotList.append(li);
  }
}

// ---------- every way out to a real page goes through the portal ----------
// The reward redirect, "Take me to …", Home, the nav and footer links, search results, EXIT, Back: the runner
// stands up, sprints through the gate, the camera flies in after him, and the vortex drains away on the real
// page (portal-go.js here, arrive.js there). With reduced motion, or if the module can't load, it's a plain
// navigation.
const REAL = new Set(['/', '/about', '/pricing', '/blog', '/contact']);
const realPath = (href) => {
  try {
    const u = new URL(href, location.href);
    const p = u.pathname.replace(/\.html$/, '').replace(/\/index$/, '/').replace(/(.)\/+$/, '$1');
    return u.origin === location.origin && REAL.has(p) ? p : null;
  } catch { return null; }
};
let portal = null, going = false;
const loadPortal = () => (portal ||= import('./portal-go.js'));
// navigate: how to get there once the vortex covers the screen (Back passes history.back)
async function go(route, navigate = () => location.assign(route)) {
  if (going) return;
  going = true;
  stopRedirect();
  if (RM) { navigate(); return; }
  let m;
  try { m = await loadPortal(); } catch { navigate(); return; }
  for (const d of [el.dlgFound, el.dlgSwap, el.dlgAttic]) if (d?.open) d.close();
  announce(t('portalGo', { route }));
  m.goThrough(route, { navigate, text: { skip: t('portalSkip') }, onStart: () => { game.destroy(); sound.setOn(false); } });
}
document.addEventListener('click', (e) => {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; // new tab etc.: the plain link
  const a = e.target.closest?.('a[href]');
  if (!a || (a.target && a.target !== '_self') || a.hasAttribute('download')) return;
  const route = realPath(a.href);
  if (!route) return;
  e.preventDefault();
  go(route);
});
// Warm the portal up once the opening is over and the page is idle, so the first click starts it at once (not
// during the opening: loading it there stalled the globe).
function warmPortal() {
  if (RM) return;
  setTimeout(() => (window.requestIdleCallback || setTimeout)(() => loadPortal().then((m) => m.warm?.()).catch(() => {}), { timeout: 3000 }), 1500);
}
// Coming back here with the browser's Back button after the portal: the page may be restored as it was left
// (vortex on, game stopped). Start it fresh instead.
addEventListener('pageshow', (e) => { if (e.persisted && going) location.reload(); });
let redirectTimer = 0;
function startRedirect(which) {
  if (!guess) return;
  const box = $(`#${which}-redirect`), span = box.querySelector('span'), stay = box.querySelector('button');
  stopRedirect();
  let n = 8;
  box.hidden = false;
  stay.hidden = false;
  const tick = () => {
    span.textContent = t('redirectIn', { route: guess.path, n: fmtNum(n) });
    if (n-- <= 0) { stopRedirect(); go(guess.path); }
  };
  tick();
  announce(span.textContent);
  redirectTimer = setInterval(tick, 1000);
  stay.onclick = () => cancelRedirect(which);
}
function stopRedirect() { clearInterval(redirectTimer); redirectTimer = 0; }
function cancelRedirect(which) {
  const box = $(`#${which}-redirect`);
  if (!redirectTimer || box.hidden) return;
  stopRedirect();
  box.querySelector('span').textContent = t('redirectOff');
  box.querySelector('button').hidden = true;
}

function found(secs, key) {
  store.lastTime = secs;
  store.history = [...(store.history || []), { path, spot: key, t: secs, d: Date.now() }].slice(-60);
  persist();
  sound.giggle();
  const sayEl = $('#found-say');
  if (guess) fillWithCode(sayEl, t('found.' + personality), guess.path);
  else sayEl.textContent = t('foundNoGuess');
  $('#found-time').textContent = t('tookYou', { t: fmtNum(secs) }) + (peeked ? ' ' + t('peeked') : '');
  const take = $('#take-me');
  take.href = guess ? guess.path : '/';
  take.textContent = guess ? t('takeMe', { route: guess.path }) : t('home');
  $('#scratch-status').textContent = '';
  $('#found-redirect').hidden = true;
  renderOthers();
  const dp = $('#dlg-page');
  setTimeout(() => {
    el.dlgFound.showModal();
    drawPreview(dp, look.them);
    announce(sayEl.textContent);
    startRedirect('found');
  }, RM ? 0 : 700);
}

function endSwap(won, where) {
  if (won) {
    store.hasKey = true;
    persist();
    el.atticBtn.hidden = false;
  }
  $('#swap-title').textContent = won ? t('survived') : t('caught');
  $('#swap-sub').textContent = won ? (guess ? t('survivedRoute', { route: guess.path }) : '') : `${t('caughtWhere', { where })} ${t('caughtSub')}`;
  $('#swap-key').hidden = !won;
  $('#open-attic').hidden = !won;
  $('#swap-redirect').hidden = true;
  const take = $('#swap-take');
  take.href = guess ? guess.path : '/';
  take.textContent = guess ? t('takeMe', { route: guess.path }) : t('home');
  setTimeout(() => {
    el.dlgSwap.showModal();
    announce(`${$('#swap-title').textContent} ${$('#swap-sub').textContent}`);
    if (won) startRedirect('swap');
  }, RM ? 0 : 700);
}

// ---------- characters ----------
for (const who of ['you', 'them']) {
  const row = $('#pick-' + who);
  for (const id of CHARACTER_IDS) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'g-char'; b.dataset.id = id;
    const cv = document.createElement('canvas');
    cv.setAttribute('aria-hidden', 'true');
    const name = document.createElement('span');
    b.append(cv, name);
    const show = () => { el.blurb.textContent = `${t('ch.' + id)}: ${t('chb.' + id)}`; animate(b); };
    b.addEventListener('click', () => { look[who] = id; applyLook(); el.blurb.textContent = `${t('ch.' + id)}: ${t('chb.' + id)}`; });
    b.addEventListener('pointerenter', show);
    b.addEventListener('focus', show);
    b.addEventListener('pointerleave', () => still(b));
    b.addEventListener('blur', () => still(b));
    row.append(b);
  }
}
function applyLook() {
  game.setLook(look);
  store.look = { ...look };
  persist();
  for (const who of ['you', 'them']) $('#pick-' + who).querySelectorAll('.g-char').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.id === look[who])));
  el.castNow.textContent = t('castVs', { a: t('ch.' + look.you), b: t('ch.' + look.them) });
}
