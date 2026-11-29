// RECOVER 1.04: what survived on the disk (the Old Computer world's "inspect what survived").
// The whole site lives on one 1986 floppy, volume ORIX, one file per page. The page the visitor asked for was in
// sector 404, and sector 404 is bad. This section lists the files that survived (DIR), opens each one (TYPE),
// keeps the night operator's note that remembers the missing file's name, sweeps the disk surface once, and
// shows the bad sector as a hex dump with the visitor's own URL in it. RECOVER rebuilds what it can of the name
// and points at the closest real page (the same route guess the game's reward uses).
//
// Links it creates are plain <a href>s: main.js's click handler sends them through the portal like every other
// way out. Without JavaScript the section is a list of plain links.
import { normalizePath, hash, rng } from './seed.js';
import { ROUTES, guessRoute } from './guess.js';

const DATE = '11-29-86';
export const BAD = { lba: 404, track: 22, side: 0, sector: 9 }; // 404 = 22*18 + 0*9 + (9-1) on a 360K disk
const TRACKS = 40, SIDES = 2, BAD_CELL = BAD.track * SIDES + BAD.side;

// The files that survived, in DIR order. Sizes and times are made up but plausible for 1986.
const fileName = (r) => (r.path === '/' ? 'INDEX' : r.title.toUpperCase().slice(0, 8));
const META = { '/': [1986, ' 4:02p'], '/about': [2304, ' 4:19p'], '/pricing': [1088, ' 4:31p'], '/blog': [3712, ' 4:58p'], '/contact': [640, ' 5:06p'] };
export const FILES = [
  ...ROUTES.map((r) => ({ name: fileName(r), ext: 'HTM', size: META[r.path]?.[0] ?? 1024, time: META[r.path]?.[1] ?? ' 5:00p', route: r })),
  { name: 'README', ext: 'TXT', size: 512, time: ' 5:16p', route: null },
];

// DOS 8.3 rules: upper case, no spaces or dots in the name, 8 characters, a 3-character extension.
const dosPart = (s, max) => s.toUpperCase().replace(/[^A-Z0-9_$~!#%&@^(){}'`-]/g, '').slice(0, max);

// '/deep/lost/page' -> { dirs: ['DEEP','LOST'], dir: '\DEEP\LOST', name: 'PAGE', ext: 'HTM', full: '\DEEP\LOST\PAGE.HTM' }
export function dosPath(urlPath) {
  const segs = normalizePath(urlPath).split('/').filter(Boolean);
  const last = segs.pop() || '';
  const dot = last.lastIndexOf('.');
  const name = dosPart(dot > 0 ? last.slice(0, dot) : last, 8) || 'NONAME';
  const ext = (dot > 0 && dosPart(last.slice(dot + 1), 3)) || 'HTM';
  const dirs = segs.map((s) => dosPart(s, 8) || '_');
  const dir = dirs.length ? '\\' + dirs.join('\\') : '\\';
  return { dirs, dir, name, ext, full: (dirs.length ? dir + '\\' : '\\') + name + '.' + ext };
}

// What is left of sector 404: the first 128 bytes of the missing file, with the visitor's own path in them.
// About a third can't be read. The same URL always loses the same bytes.
export function readSector(urlPath) {
  const p = normalizePath(urlPath);
  const d = dosPath(urlPath);
  const r = rng(hash(p) ^ 0x404);
  const nameText = d.name + '.' + d.ext;
  const text = '<!-- ' + d.full + ' -->\r\n<TITLE>' + nameText + '</TITLE>\r\n<P>You asked for ' + p.slice(0, 60) + '\r\n';
  const bytes = [];
  for (let i = 0; i < 128; i++) bytes.push(i < text.length ? text.charCodeAt(i) & 0xff : (r() < 0.5 ? 0xf6 : Math.floor(r() * 256)));
  const nameAt = text.indexOf('<TITLE>') + 7;
  const lost = bytes.map((_, i) => i !== nameAt && r() < 0.34); // never the first letter of the name: always a clue
  let got = 0;
  const rebuilt = [...nameText].map((ch, i) => (lost[nameAt + i] ? '?' : (got++, ch))).join('');
  return { bytes, lost, rebuilt, got, total: nameText.length, guess: guessRoute(p), dos: d };
}

// One hex dump row per `per` bytes: '0000  3C 21 2D ...  <!-...'
export function hexRows(sector, per = 16) {
  const rows = [];
  for (let off = 0; off < sector.bytes.length; off += per) {
    const hex = [], asc = [];
    for (let i = off; i < Math.min(off + per, sector.bytes.length); i++) {
      if (sector.lost[i]) { hex.push('??'); asc.push({ ch: '\u00b7', lost: true }); continue; }
      const b = sector.bytes[i];
      hex.push(b.toString(16).toUpperCase().padStart(2, '0'));
      asc.push({ ch: b >= 0x20 && b < 0x7f ? String.fromCharCode(b) : '.', lost: false });
    }
    rows.push({ off: off.toString(16).toUpperCase().padStart(4, '0'), hex, asc });
  }
  return rows;
}

// opts: { t, rm: () => boolean, sound, path }
export function initRecover({ t, rm, sound, path = location.pathname }) {
  const $ = (s, root = document) => root.querySelector(s);
  const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.filter((k) => k != null)); return n; };
  const wait = (ms) => new Promise((r) => setTimeout(r, rm() ? 0 : ms));
  const dos = dosPath(path);
  const sector = readSector(path);
  const guess = sector.guess;
  const missing = dos.name + '.' + dos.ext;
  const win = $('#dlg-win'), led = $('#led');
  // The drive's sounds in sound.js: s('step') plays diskStep, s('beep') diskBeep, and so on. Silent unless sound is on.
  const s = (fn, ...a) => { try { sound?.['disk' + fn[0].toUpperCase() + fn.slice(1)]?.(...a); } catch { /* sound is optional */ } };

  // ---------- nested paths: DOS's own message, then the working directory ----------
  function renderPath() {
    const box = $('#rec-path');
    box.hidden = !dos.dirs.length;
    if (dos.dirs.length) box.textContent = t('rec.pathNotFound', { dir: 'A:' + dos.dir });
  }

  // ---------- DIR ----------
  function row(cells, label, onClick, cls = '') {
    const b = el('button', { type: 'button', className: 'rec-file ' + cls });
    b.setAttribute('aria-label', label);
    for (const [k, v] of cells) b.append(el('span', { className: 'f-' + k, textContent: v }));
    b.addEventListener('click', onClick);
    return b;
  }
  function renderDir() {
    const list = $('#rec-files');
    list.replaceChildren();
    for (const f of FILES) {
      const label = f.route ? t('rec.labelPage', { file: `${f.name}.${f.ext}`, title: f.route.path === '/' ? t('home') : f.route.title })
        : t('rec.labelReadme', { file: `${f.name}.${f.ext}` });
      list.append(el('li', {}, row([['name', f.name.padEnd(8) + ' '], ['ext', f.ext.padEnd(3)], ['size', String(f.size).padStart(6)], ['date', DATE.padStart(10)], ['time', f.time]],
        label, () => openFile(f))));
    }
    const bad = row([['name', dos.name.padEnd(8) + ' '], ['ext', dos.ext.padEnd(3)], ['size', '  ????'], ['date', '  sector 404'], ['note', 'BAD']],
      t('rec.labelBad', { file: missing }), () => openSector(), 'bad');
    $('.f-note', bad).classList.add('rec-blink');
    list.append(el('li', {}, bad));
    $('#rec-sum').textContent = `       ${FILES.length + 1} File(s)    404 bytes free`;
  }

  // ---------- the disk surface: one block per track side, swept once by the read head ----------
  const map = $('#rec-map');
  const cells = [];
  for (let i = 0; i < TRACKS * SIDES; i++) cells.push(map.appendChild(el('i', { textContent: '\u2591' })));
  const markBad = () => { cells[BAD_CELL].className = 'bad'; cells[BAD_CELL].textContent = 'B'; };
  let swept = false;
  async function sweep() {
    if (swept) return;
    swept = true;
    if (rm()) { cells.forEach((c) => { c.className = 'read'; c.textContent = '\u2593'; }); markBad(); return; }
    led?.classList.add('on');
    for (let i = 0; i < cells.length; i++) {
      cells[i].className = 'head';
      if (i % 2 === 0) s('step');
      if (i === BAD_CELL) { s('retry'); await wait(420); markBad(); s('beep'); continue; }
      await wait(18);
      cells[i].className = 'read';
      cells[i].textContent = '\u2593';
    }
    led?.classList.remove('on');
  }
  // Sweep when the section first comes into view (it sits below the game), or at once with reduced motion.
  if (rm() || !('IntersectionObserver' in window)) sweep();
  else {
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); sweep(); } }, { threshold: 0.4 });
    io.observe(map);
  }
  const inspectBtn = $('#rec-inspect');
  inspectBtn.hidden = false;
  inspectBtn.addEventListener('click', () => openSector());

