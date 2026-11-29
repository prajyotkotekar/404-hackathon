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

  // ---------- the window: TYPE a file, or read the bad sector ----------
  let lastFocus = null;
  function openWin(title, build) {
    $('#win-title').textContent = title;
    const body = $('#win-body');
    body.replaceChildren();
    // Open first: the hex dump measures the window, and the read loop stops if the window is closed.
    if (!win.open) { lastFocus = document.activeElement; win.showModal(); }
    $('#win-close').focus();
    build(body);
  }
  $('#win-close').addEventListener('click', () => win.close());
  win.addEventListener('close', () => { led?.classList.remove('on'); if (lastFocus?.isConnected) lastFocus.focus(); });
  win.addEventListener('click', (e) => { if (e.target === win) win.close(); });
  const lines = (arr, cls = '') => arr.map((x) => el('p', { className: cls, textContent: x }));
  const actions = (...kids) => el('div', { className: 'actions' }, ...kids);
  const link = (href, text) => el('a', { className: 'link-serif', href, textContent: text });
  const button = (text, fn) => { const b = el('button', { type: 'button', className: 'cta cta-ghost', textContent: text }); b.addEventListener('click', fn); return b; };

  function openFile(f) {
    openWin(`TYPE A:\\${f.name}.${f.ext}`, (body) => {
      if (!f.route) {
        body.append(...lines(t('rec.readme', { missing: 'A:' + dos.full, date: DATE }).split('\n')));
        body.append(actions(button(t('rec.inspect'), () => openSector()), link('/', t('rec.home'))));
        return;
      }
      body.append(...lines([`<TITLE>${f.route.title}</TITLE>`, f.route.blurb, '']), ...lines([t('rec.fine', { size: f.size })], 'dim'));
      body.append(actions(link(f.route.path, t('rec.open', { file: `${f.name}.${f.ext}`, route: f.route.path }))));
    });
  }

  // How many bytes fit on one hex row in this window: '0000  3C 21 ..  <!..' is 7 + 4 per byte.
  function bytesPerRow(body) {
    const probe = body.appendChild(el('span', { textContent: '0'.repeat(10), style: 'position:absolute;visibility:hidden;white-space:pre' }));
    const ch = probe.getBoundingClientRect().width / 10 || 10;
    probe.remove();
    const cols = Math.floor((body.clientWidth - 48) / ch);
    return [16, 8, 6, 4].find((n) => 7 + 4 * n <= cols) || 4;
  }

  let reading = 0;
  function openSector() {
    const run = ++reading;
    openWin(`Sector ${BAD.lba} (track ${BAD.track}, side ${BAD.side}, sector ${BAD.sector})`, async (body) => {
      body.append(el('p', { textContent: t('rec.reading', { n: sector.bytes.length }) }), el('p', { className: 'sr-only', textContent: t('rec.dumpSr') }));
      const pre = body.appendChild(el('pre', { className: 'hex' }));
      pre.setAttribute('aria-hidden', 'true');
      const rows = hexRows(sector, bytesPerRow(body)).map((r) => {
        const rowEl = el('span', { className: 'row pending' });
        rowEl.append(el('span', { className: 'off', textContent: r.off + '  ' }));
        r.hex.forEach((h) => rowEl.append(el('span', { className: h === '??' ? 'lost' : '', textContent: h + ' ' })));
        rowEl.append(' ');
        r.asc.forEach((a) => rowEl.append(a.lost ? el('span', { className: 'lost', textContent: a.ch }) : a.ch));
        return pre.appendChild(rowEl);
      });
      const result = body.appendChild(el('div', { className: 'result' }));
      result.setAttribute('aria-live', 'polite');
      led?.classList.add('on');
      s('seek', 14);
      for (const r of rows) {
        if (run !== reading || !win.open) return;
        r.classList.remove('pending');
        s('step');
        await wait(70);
      }
      s('retry');
      await wait(380);
      led?.classList.remove('on');
      if (run !== reading || !win.open) return;
      result.append(el('p'), el('p', { textContent: t('rec.read', { got: sector.got, total: sector.total }) }), el('p', { className: 'hi', textContent: '  ' + sector.rebuilt }), el('p'));
      if (guess) {
        const file = fileName(guess) + '.HTM';
        result.append(el('p', { textContent: t('rec.closest', { file }) }), actions(link(guess.path, t('rec.open', { file, route: guess.path })), link('/', t('rec.home'))));
      } else {
        s('beep');
        result.append(el('p', { className: 'hi', textContent: t('rec.none') }), el('p', { textContent: t('rec.noneSub') }),
          actions(link('/', t('rec.home')), button(t('search'), () => { win.close(); document.querySelector('#q')?.focus(); })));
      }
      result.append(el('p', { className: 'dim', textContent: t('rec.esc') }));
    });
  }

  // Called by main.js after a language change.
  function apply() { renderPath(); renderDir(); }
  apply();
  return { apply, openSector, missing, dos };
}
