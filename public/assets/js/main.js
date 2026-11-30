// Ready or Not (prototype 3): the 404 page hides somewhere in three rooms and plays hide and seek with you.
// Find it (or survive its hunt) and it walks you to the page you meant to visit.
//
// game.js draws and runs the game inside #stage-wrap. This file wires it to the rest of the page:
// the globe opening, the panel (modes, hard mode, characters, hint), the HUD, the dialogs, the reward
// redirect, the guide, search, the guestbook wall, the attic, languages, sound and offline mode.
import { state as store, persist } from './store.js';
import { normalizePath, hash, personalityOf } from './seed.js';
import { createGame, gameText, CHARACTERS, CHARACTER_IDS, drawPreview, hideSpotFor } from './game.js';
import { playGlobe, prepareSkull, freeGlobe } from './globe.js';
import { t, setLang, getLang, detectLang, fmtNum, LANGS } from './i18n.js';
import * as sound from './sound.js';
import { guessRoute, searchSite } from './guess.js';
import * as wall from './guestbook.js';
import { initTour } from './tour.js';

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
    sound.dread('none', m); // the drone comes in under the count
    el.count.hidden = false;
    el.count.classList.toggle('g-small', m === 'hide');
    el.countN.textContent = fmtNum(n);
    el.countCap.textContent = t(m === 'seek' ? 'countSeek' : 'countHide');
    if (n === (m === 'seek' ? 3 : 10)) announce(el.countCap.textContent);
  },
  go() {
    el.count.hidden = true;
    sound.dread(heatLevel, mode);
    characterTip();
  },
  heat({ level, mode: m }) {
    heatLevel = level;
    sound.dread(level, m); // closer = thicker drone, nearer footsteps, breathing (sound.js)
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
    sound.dreadStop();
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
  sound.dreadStop(true);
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
// navigate: how to get there once the vortex covers the screen (Back passes history.back; left out, portal-go.js
// goes to the route itself, through a page it has loaded in the background where the browser can)
async function go(route, navigate) {
  if (going) return;
  going = true;
  stopRedirect();
  const plain = navigate || (() => location.assign(route));
  if (RM) { plain(); return; }
  let m;
  try { m = await loadPortal(); } catch { plain(); return; }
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
// Warm the portal up once the opening is over, so the first click starts it at once: one frame per idle moment,
// and never while a round is being played (it used to stall the game for ~100 ms mid-round).
function warmPortal() {
  if (RM) return;
  const idle = (f) => (window.requestIdleCallback || setTimeout)(f, { timeout: 3000 });
  const run = (steps) => {
    if (!steps.length) return;
    if (game.phase === 'play' || game.phase === 'count') { setTimeout(() => run(steps), 1500); return; }
    idle(() => { steps.shift()(); run(steps); });
  };
  setTimeout(() => idle(() => loadPortal().then((m) => run(m.warmSteps?.() || [])).catch(() => {})), 1500);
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
function nameCharacters() {
  document.querySelectorAll('.g-char').forEach((b) => {
    b.querySelector('span').textContent = t('ch.' + b.dataset.id);
    b.setAttribute('aria-label', `${t('ch.' + b.dataset.id)}: ${t('chb.' + b.dataset.id)}`);
  });
}
const paintPreviews = () => document.querySelectorAll('.g-char').forEach((b) => drawPreview(b.querySelector('canvas'), b.dataset.id));
// Hover or focus a character: it walks in place inside its tile, turning every two seconds.
let anim = null;
function animate(b) {
  if (RM || anim?.b === b) return;
  if (anim) still(anim.b);
  const cv = b.querySelector('canvas'), id = b.dataset.id, t0 = performance.now();
  anim = { b, raf: 0 };
  const tick = (now) => {
    const s = (now - t0) / 1000;
    drawPreview(cv, id, { moving: true, t: s, phase: s * 14, face: Math.floor(s / 2) % 2 ? -1 : 1 });
    anim.raf = requestAnimationFrame(tick);
  };
  anim.raf = requestAnimationFrame(tick);
}
function still(b) {
  if (anim?.b !== b) return;
  cancelAnimationFrame(anim.raf);
  anim = null;
  drawPreview(b.querySelector('canvas'), b.dataset.id);
}
el.cast.addEventListener('toggle', paintPreviews); // previews are 0-sized while folded

// ---------- text ----------
function fillWithCode(node, template, code) {
  node.textContent = '';
  const [a, b = ''] = template.split(/\{path\}|\{route\}/);
  const c = document.createElement('code');
  c.textContent = code;
  node.append(a, c, b);
}

function applyText() {
  el.html.lang = getLang();
  document.title = t('docTitle');
  document.querySelectorAll('[data-i18n]').forEach((n) => { n.textContent = t(n.dataset.i18n); });
  document.querySelectorAll('[data-i18n-ph]').forEach((n) => { n.placeholder = t(n.dataset.i18nPh); });
  document.querySelectorAll('[data-i18n-label]').forEach((n) => n.setAttribute('aria-label', t(n.dataset.i18nLabel)));
  el.crumb.textContent = shownPath;
  el.label.textContent = t('label', { n: fmtNum(visit, 2) });
  fillWithCode(el.explain, t('explain'), shownPath);
  el.sound.textContent = sound.isOn() ? t('soundOn') : t('soundOff');
  el.sound.setAttribute('aria-pressed', String(sound.isOn()));
  $('#start-keys').textContent = t(coarse ? 'startKeysTouch' : 'startKeys');
  el.meterLabel.textContent = t(mode === 'seek' ? 'meterSeek' : 'meterHide');
  if (heatLevel !== 'none') el.heat.textContent = t((mode === 'seek' ? 'm.' : 'd.') + heatLevel);
  el.useLabel.textContent = t('act.' + (mode === 'seek' ? 'look' : 'hide'));
  setHint();
  renderSpots();
  nameCharacters();
  applyLook();
  renderBand();
  renderCritWays();
  if (getLang() !== 'en') loadScriptFont(getLang());
}

// The error box's ways out, in the bleeding font: just the words, "Home Back Search" (the DOS brackets are gone).
function renderCritWays() {
  for (const b of document.querySelectorAll('[data-crit]')) b.textContent = t(b.dataset.crit);
  if (guess) $('#crit-guess').textContent = t('critGuess', { route: guess.path });
}
// "Did you mean /pricing?": the route guesser's best match, right under the ways out, so nobody has to win the game
// to be pointed at the page they meant. Like every link to a real page, it goes through the portal.
const critGuess = $('#crit-guess');
if (guess) { critGuess.href = guess.path; critGuess.hidden = false; }
$('#crit-back').hidden = false;
$('#crit-search').hidden = false;
$('#crit-back').addEventListener('click', () => el.back.click());
$('#crit-search').addEventListener('click', () => openSearch());

function loadScriptFont(l) {
  const id = 'font-' + l;
  if (document.getElementById(id)) return;
  const fam = l === 'hi' ? 'Noto+Serif+Devanagari:wght@300..500' : 'Noto+Serif+JP:wght@300;400;500';
  const link = document.createElement('link');
  link.id = id;
  link.rel = 'stylesheet';
  link.href = `https://fonts.googleapis.com/css2?family=${fam}&display=swap`;
  document.head.append(link);
}

// ---------- hint behind a redaction bar ----------
function markPeek() {
  if (game.phase !== 'play' || peeked || mode !== 'seek') return;
  peeked = true;
  toast(t('peekedSay'));
}
el.redact.addEventListener('pointerenter', markPeek);
el.redact.addEventListener('focus', markPeek);
el.redact.addEventListener('click', () => {
  el.redact.setAttribute('aria-expanded', 'true');
  markPeek();
  announce(el.redactText.textContent);
});

// ---------- the guide ----------
const tour = initTour({
  t,
  offer: !params.has('notour'),
  steps: () => ['.g-modes', '.g-hard', '#cast summary', '.hint-row', '#stage-wrap', '#g-meter', '#g-use', '.ctas'].map((sel, i) => ({
    el: sel, title: t(`tour.t${i + 1}`), text: t(`tour.x${i + 1}`), inBox: i >= 4 && i <= 6,
  })),
});

// ---------- opening: the globe forms "404", then the room appears ----------
async function runIntro() {
  if (RM) { el.intro.classList.add('gone'); return; }
  game.pause(true); // nothing to draw under the globe, and no long tasks to stall it
  // A hair see-through for the first moments (.prime, while little moves): the browser rasterises the page under it
  // now, instead of all at once when the opening fades (that was a ~100-180 ms freeze at 2x). Opaque again once the
  // skull forms, so the GPU stops drawing what's underneath.
  el.intro.classList.add('prime');
  // Let the page's fonts arrive first, so the page under the globe is ready when it hands over (never wait more than 1.5 s).
  // A key or tap during that wait skips the whole opening, as it would once the globe is playing.
  // A key or tap before this script ran (404.html's head notes it in __skipIntro) counts too.
  let skipped = false, onSkip;
  const skip = new Promise((r) => { onSkip = () => { skipped = true; r(); }; });
  if (window.__skipIntro) onSkip();
  addEventListener('keydown', onSkip);
  addEventListener('pointerdown', onSkip);
  setTimeout(prepareSkull, 0); // work out the skull during the wait (globe.js)
  await Promise.race([document.fonts?.ready, new Promise((r) => setTimeout(r, 1500)), skip]);
  removeEventListener('keydown', onSkip);
  removeEventListener('pointerdown', onSkip);
  if (skipped) {
    game.pause(false);
    el.intro.classList.remove('prime');
    el.intro.classList.add('gone');
    freeGlobe($('#globe'));
    return;
  }
  await playGlobe($('#globe'), {
    onPhase(p) {
      if (p === 'toGlobe') el.intro.classList.remove('prime');
      // "404" has formed and holds still: the page underneath starts moving now, so the fade only fades
      if (p === 'handoff') { el.intro.classList.add('ready'); game.pause(false); }
    },
  });
  sound.click();
  game.pause(false);
  el.intro.classList.remove('prime'); // still there if the opening was skipped before the skull formed
  el.intro.classList.add('out');
  setTimeout(() => {
    el.intro.classList.add('gone');
    freeGlobe($('#globe')); // free the screen-sized backing stores (~18 MB each at 2x)
  }, 750);
}

// ---------- input ----------
let typed = '';
addEventListener('keydown', (e) => {
  sound.wake();
  // preventDefault: in the search field Chrome would also clear it, and that 'input' reopened the results
  if (e.key === 'Escape' && !el.results.hidden) { e.preventDefault(); closeResults(); return; }
  const inField = e.target.closest?.('input, textarea, select');
  if (inField) return;
  if (game.key(e.code, true)) { e.preventDefault(); return; }
  const playing = game.phase === 'play' || game.phase === 'count';
  if (playing && (e.code === 'KeyE' || ((e.code === 'Space' || e.code === 'Enter') && (e.target === el.canvas || e.target === document.body)))) {
    e.preventDefault();
    game.act();
  }
  if (e.key === '/') { e.preventDefault(); el.q.focus(); renderResults(el.q.value); return; }
  // The secret: type "peekaboo" anywhere.
  if (e.key.length === 1) {
    typed = (typed + e.key.toLowerCase()).slice(-8);
    if (typed === 'peekaboo') { typed = ''; openAttic(); }
  }
});
addEventListener('keyup', (e) => game.key(e.code, false));
addEventListener('blur', () => ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'KeyW', 'KeyA', 'KeyS', 'KeyD'].forEach((k) => game.key(k, false)));
addEventListener('pointerdown', () => sound.wake(), { passive: true });
// Every button and link knocks somewhere in the house (sound on only). Not the Sound button (it has its own knock)
// and not the game box (the game makes its own sounds).
addEventListener('click', (e) => {
  const c = e.target.closest?.('button, a[href], summary, select, input[type="checkbox"]');
  if (c && c !== el.sound && !c.closest('#stage-wrap')) sound.tap();
}, true);

document.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => { sound.wake(); startRound(b.dataset.mode); }));
el.use.addEventListener('click', () => { game.act(); el.canvas.focus({ preventScroll: true }); });

document.addEventListener('visibilitychange', () => {
  const playing = game.phase === 'play';
  if (document.hidden) { if (playing) document.title = t('titleAway'); return; }
  document.title = t('docTitle');
});

// ---------- ways out ----------
// Back: through the portal when the previous page is one of ours, plainly when it's another site.
el.back.addEventListener('click', () => {
  if (history.length > 1 && document.referrer) {
    const from = realPath(document.referrer);
    if (from) go(from, () => history.back());
    else history.back();
  } else go('/');
});

el.giveup.addEventListener('click', () => {
  toast(t('sulk'));
  announce(t('sulk'));
  el.giveup.disabled = true;
  setTimeout(() => go('/'), 1500);
});

function renderResults(q) {
  const list = searchSite(q);
  el.results.hidden = false;
  el.results.textContent = '';
  const head = document.createElement('div');
  head.className = 'results-head';
  const h = document.createElement('p');
  h.className = 'label';
  h.textContent = t('results');
  const x = document.createElement('button');
  x.type = 'button';
  x.className = 'x';
  x.textContent = t('close');
  x.addEventListener('click', closeResults);
  head.append(h, x);
  el.results.append(head);
  if (!list.length) {
    const p = document.createElement('p');
    p.textContent = t('noResults');
    el.results.append(p);
    return;
  }
  const ul = document.createElement('ul');
  for (const r of list) {
    const li = document.createElement('li');
    const a = document.createElement('a');
    a.href = r.path;
    const name = document.createElement('span');
    name.textContent = r.title;
    const c = document.createElement('code');
    c.textContent = r.path;
    a.append(name, c);
    li.append(a);
    ul.append(li);
  }
  el.results.append(ul);
}
function closeResults() { el.results.hidden = true; }

el.searchForm.addEventListener('submit', (e) => {
  e.preventDefault();
  renderResults(el.q.value);
  el.results.querySelector('a')?.focus();
});
el.q.addEventListener('input', () => { if (el.q.value || !el.results.hidden) renderResults(el.q.value); }); // clearing a closed search keeps it closed
el.q.addEventListener('focus', () => renderResults(el.q.value));
document.addEventListener('pointerdown', (e) => {
  if (!el.results.hidden && !e.target.closest('#results, #search, #search-link')) closeResults();
});
function openSearch() {
  el.q.scrollIntoView({ block: 'nearest' });
  el.q.focus();
  renderResults(el.q.value);
}
el.searchLink.addEventListener('click', openSearch);

// ---------- language, sound ----------
for (const [code, name] of LANGS) {
  const o = document.createElement('option');
  o.value = code;
  o.textContent = name;
  el.lang.append(o);
}
el.lang.value = getLang();
el.lang.addEventListener('change', () => {
  setLang(el.lang.value);
  store.lang = el.lang.value;
  persist();
  applyText();
  el.room.classList.remove('show'); // the room name on screen was in the old language; the next room shows in the new one
});

el.sound.addEventListener('click', () => {
  sound.setOn(!sound.isOn());
  store.sound = sound.isOn();
  persist();
  applyText();
  if (sound.isOn()) sound.click();
});

// Heartbeat: faster as you get warmer (seek) or as the seeker gets closer (hide).
const BEAT = { none: 0, cold: 1400, cool: 1100, warm: 800, hot: 550, burning: 380 };
(function beat() {
  const ms = BEAT[heatLevel];
  if (ms && sound.isOn() && !document.hidden && game.phase === 'play') sound.beat();
  setTimeout(beat, ms || 500);
})();

// ---------- the wall (guestbook) ----------
function renderOthers() {
  const ul = $('#others');
  ul.textContent = '';
  if (!wallEntries.length) {
    const li = document.createElement('li');
    li.textContent = t('nobody');
    ul.append(li);
    return;
  }
  for (const e of wallEntries.slice(0, 6)) {
    const li = document.createElement('li');
    const meta = document.createElement('span');
    meta.textContent = `${fmtNum(e.time)}s${e.note ? ' · ' + e.note : ''}`;
    li.append(e.name, meta);
    ul.append(li);
  }
}

function renderBand() {
  el.band.textContent = '';
  const items = wallEntries.length ? wallEntries.slice(0, 12) : [{ name: t('nobody') }];
  // Twice, so the marquee loops without a seam.
  const copies = wallEntries.length ? 2 : 1;
  el.band.parentElement.classList.toggle('static', !wallEntries.length);
  for (let c = 0; c < copies; c++) {
    for (const e of items) {
      const s = document.createElement('span');
      if (c) s.setAttribute('aria-hidden', 'true');
      s.append(e.name);
      if (e.path) {
        const sm = document.createElement('small');
        sm.textContent = `${e.time ? fmtNum(e.time) + 's · ' : ''}${e.path}`;
        s.append(sm);
      }
      el.band.append(s);
    }
  }
}

async function refreshWall() {
  wallEntries = await wall.list();
  // The newest names go on the notice board in Lost & Found.
  if (wallEntries.length) game.setNotes(wallEntries.slice(0, 4).map((e) => e.name));
  renderBand();
  if (el.dlgFound.open) renderOthers();
}

$('#scratch').addEventListener('focusin', () => cancelRedirect('found')); // writing on the wall: don't whisk them away
$('#scratch').addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = $('#s-name').value;
  const status = $('#scratch-status');
  if (!name.trim()) { status.textContent = t('nameNeeded'); $('#s-name').focus(); return; }
  const ok = await wall.add({ name, note: $('#s-note').value, time: store.lastTime, path });
  if (!ok) { status.textContent = t('nameNeeded'); return; }
  status.textContent = t('scratched');
  $('#s-name').value = '';
  $('#s-note').value = '';
  await refreshWall();
});

// ---------- dialogs ----------
$('#elsewhere').addEventListener('click', () => { el.dlgFound.close(); openSearch(); });
$('#again-dlg').addEventListener('click', () => startRound(mode));
el.again.addEventListener('click', () => startRound(mode));
$('#retry').addEventListener('click', () => startRound('hide'));
for (const d of [el.dlgFound, el.dlgSwap]) {
  d.addEventListener('close', () => {
    stopRedirect();
    if (game.phase === 'over') { el.again.hidden = false; el.again.textContent = t(d === el.dlgSwap && mode === 'hide' ? 'retry' : 'playAgain'); showStart(); }
  });
}
$('#open-attic').addEventListener('click', () => { el.dlgSwap.close(); openAttic(); });
el.atticBtn.addEventListener('click', openAttic);

function openAttic() {
  for (const d of [el.dlgFound, el.dlgSwap]) if (d.open) d.close();
  const ul = $('#attic-list');
  ul.textContent = '';
  const seen = new Set();
  const list = (store.history || []).slice().reverse().filter((h) => {
    const k = h.path + '|' + h.spot;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  $('#attic-body').textContent = (store.hasKey ? t('atticKey') + ' ' : '') + (list.length ? t('atticBody') : t('atticEmpty'));
  for (const h of list.slice(0, 30)) {
    const li = document.createElement('li');
    const c = document.createElement('code');
    c.textContent = h.path;
    const s = document.createElement('span');
    s.textContent = `${tr('where.' + h.spot)} · ${fmtNum(h.t)}s`;
    li.append(c, s);
    ul.append(li);
  }
  el.dlgAttic.showModal();
}

// ---------- response headers (clues) ----------
function renderHeaders() {
  const area = { server: 'the-server-room', lost: 'lost-and-found', office: 'the-office', hall: 'the-hallway' }[hideSpotFor(seed).area] || 'somewhere';
  const lines = [['HTTP/1.1', '404 Not Found'], ['Content-Type:', 'text/html'], ['X-Seeker:', 'you'], ['X-Hiding-Spot:', 'somewhere-in-' + area], ['Retry-After:', 'never']];
  el.headers.textContent = '';
  lines.forEach(([k, v], i) => {
    const b = document.createElement('b');
    b.textContent = k;
    el.headers.append(b, ' ' + v + (i < lines.length - 1 ? '\n' : ''));
  });
}

// ---------- offline: candle mode ----------
function applyPower() {
  const off = !navigator.onLine;
  el.body.classList.toggle('candle', off);
  el.offline.hidden = !off;
  game.setCandle(off);
}
addEventListener('online', applyPower);
addEventListener('offline', applyPower);

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}

// ---------- flashlight, hidden text, cursor ring (hack404 style) ----------
const secretEl = $('#secret'), spotEl = $('#secret-spot'), heroEl = $('#main');
const cursorEl = $('#cursor');
const HOT = 'a, button, select, input, summary, [tabindex]:not([tabindex="-1"])';
// Mouse moves are applied once per frame, to three elements directly: the ring's transform, the hidden lines'
// mask position, and data-lit only when it changes. Positions of the game box and the hidden lines are cached and
// re-read only after a scroll or resize. (This used to set CSS variables on <body>, which restyled the whole page,
// and read layout twice, on every mouse event: 500+ ms of style work per second of moving the mouse.)
let mx = 0, my = 0, moveQueued = false, lit = false, rects = null;
const readRects = () => {
  if (rects) return rects;
  rects = { wrap: el.wrap.getBoundingClientRect(), hero: heroEl.getBoundingClientRect() };
  // the lines inside the spotlight are laid out over the whole hero, exactly as they'd sit on the page
  const w = Math.round(rects.hero.width) + 'px', h = Math.round(rects.hero.height) + 'px';
  if (secretEl.style.width !== w) secretEl.style.width = w;
  if (secretEl.style.height !== h) secretEl.style.height = h;
  return rects;
};
const dropRects = () => { rects = null; };
addEventListener('scroll', dropRects, { passive: true });
addEventListener('resize', dropRects, { passive: true });
new ResizeObserver(dropRects).observe(document.body);
function applyMove() {
  moveQueued = false;
  const { wrap: r, hero: s } = readRects();
  cursorEl.style.transform = `translate(${mx}px, ${my}px) translate(-50%, -50%)`;
  // the hidden lines show around the cursor, outside the game box (the players' own lights take over in there)
  const inFeed = mx >= r.left && mx <= r.right && my >= r.top && my <= r.bottom;
  if (lit === inFeed) { lit = !inFeed; el.body.toggleAttribute('data-lit', lit); }
  if (lit) {
    const x = Math.round(mx - s.left - 180), y = Math.round(my - s.top - 180);
    spotEl.style.transform = `translate(${x}px, ${y}px)`;
    secretEl.style.transform = `translate(${-x}px, ${-y}px)`;
  }
}
addEventListener('pointermove', (e) => {
  if (e.pointerType !== 'mouse') return;
  mx = e.clientX; my = e.clientY;
  if (!moveQueued) { moveQueued = true; requestAnimationFrame(applyMove); }
}, { passive: true });
let hotNow = false;
document.addEventListener('pointerover', (e) => {
  const hot = e.target.closest?.(HOT), on = !!hot && hot !== el.canvas;
  if (on !== hotNow) { hotNow = on; el.body.toggleAttribute('data-hot', on); }
  if (hot && cursorEl.dataset.label !== 'open') cursorEl.dataset.label = 'open';
});
document.documentElement.addEventListener('pointerleave', () => { lit = false; el.body.removeAttribute('data-lit'); });

// ---------- go ----------
async function boot() {
  applyText();
  applyPower();
  renderHeaders();
  el.atticBtn.hidden = !store.hasKey;
  refreshWall();
  paintPreviews();
  document.fonts?.ready.then(paintPreviews);
  await runIntro();
  warmPortal();
  showStart();
  setTimeout(() => tour.offerOnce(), RM ? 0 : 500);
  if (params.has('test')) { window.__game = game; window.__tour = tour; }
  const m = params.get('mode');
  if (m === 'seek' || m === 'hide') startRound(m);
}
boot();
