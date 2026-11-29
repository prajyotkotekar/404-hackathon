// Zero-dependency dev server for the prototype.
// - Serves public/ with clean URLs (/pricing -> pricing.html)
// - Any missing route gets 404.html with a REAL 404 status and clue headers
// - /api/guestbook keeps the shared "scratched into the wall" guestbook in data/guestbook.json
import http from 'node:http';
import { readFile, writeFile, mkdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hash, normalizePath } from './public/assets/js/seed.js';
import { hideSpotFor } from './public/assets/js/game.js';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(DIR, 'public');
const DATA = path.join(DIR, 'data', 'guestbook.json');
const PORT = Number(process.env.PORT) || 4040;

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain; charset=utf-8',
  '.woff': 'font/woff', '.woff2': 'font/woff2',
};

const BASE_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
};

async function resolveFile(urlPath) {
  let p;
  try { p = decodeURIComponent(urlPath); } catch { return null; }
  if (p.includes('\0')) return null;
  const candidates = p.endsWith('/') ? [p + 'index.html'] : [p, p + '.html', p + '/index.html'];
  for (const c of candidates) {
    const full = path.normalize(path.join(ROOT, c));
    if (!full.startsWith(ROOT + path.sep)) continue;
    try {
      const s = await stat(full);
      if (s.isFile()) return full;
    } catch { /* try next */ }
  }
  return null;
}

// Which room the game hides the page in for this URL (first round), as a clue header.
function side(urlPath) {
  const area = hideSpotFor(hash(normalizePath(urlPath))).area;
  return 'somewhere-in-' + ({ server: 'the-server-room', lost: 'lost-and-found', office: 'the-office', hall: 'the-hallway' }[area] || 'the-dark');
}

// ---- guestbook ----
let book = null;
async function loadBook() {
  if (book) return book;
  try { book = JSON.parse(await readFile(DATA, 'utf8')); } catch { book = []; }
  if (!Array.isArray(book)) book = [];
  return book;
}
const clean = (s, max) => String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);
const lastPost = new Map();

async function guestbook(req, res) {
  const send = (code, body) => {
    res.writeHead(code, { ...BASE_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(body));
  };
  if (req.method === 'GET') return send(200, (await loadBook()).slice(-30).reverse());
  if (req.method !== 'POST') return send(405, { error: 'GET or POST' });
  const ip = req.socket.remoteAddress || '?';
  if (Date.now() - (lastPost.get(ip) || 0) < 8000) return send(429, { error: 'slow down, the wall is soft' });
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 2048) return send(413, { error: 'too long' });
  }
  let body;
  try { body = JSON.parse(raw); } catch { return send(400, { error: 'bad json' }); }
  const entry = {
    name: clean(body.name, 24),
    note: clean(body.note, 60),
    time: Math.round(Math.min(3600, Math.max(0, Number(body.time) || 0)) * 10) / 10,
    path: clean(body.path, 80),
    d: Date.now(),
  };
  if (!entry.name) return send(400, { error: 'name needed' });
  lastPost.set(ip, Date.now());
  const b = await loadBook();
  b.push(entry);
  if (b.length > 300) b.splice(0, b.length - 300);
  await mkdir(path.dirname(DATA), { recursive: true });
  await writeFile(DATA, JSON.stringify(b, null, 1));
  return send(201, entry);
}

// ---- server ----
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname === '/api/guestbook') return await guestbook(req, res);
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { ...BASE_HEADERS, Allow: 'GET, HEAD' });
      return res.end();
    }
    const file = await resolveFile(url.pathname);
    if (file) {
      const ext = path.extname(file);
      // Every file is 'no-cache' (the browser must check with us before reusing it) with an ETag, so an
      // unchanged file costs a 304 and an edited one is never served stale. A long max-age here once kept
      // an old 404.css alive for an hour after a fix.
      const info = await stat(file);
      const etag = `W/"${info.size.toString(16)}-${Math.floor(info.mtimeMs).toString(16)}"`;
      const headers = { ...BASE_HEADERS, 'Content-Type': TYPES[ext] || 'application/octet-stream', 'Cache-Control': 'no-cache', ETag: etag };
      if (req.headers['if-none-match'] === etag) {
        res.writeHead(304, headers);
        return res.end();
      }
      const body = await readFile(file);
      res.writeHead(200, headers);
      return res.end(req.method === 'HEAD' ? undefined : body);
    }
    // The 404: real status, plus clues for anyone who opens DevTools.
    let html = await readFile(path.join(ROOT, '404.html'), 'utf8');
    html = html.replace('<meta name="guestbook-api" content="">', '<meta name="guestbook-api" content="/api/guestbook">');
    res.writeHead(404, {
      ...BASE_HEADERS,
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Seeker': 'you',
      'X-Hiding-Spot': side(url.pathname),
      'X-Count': '404, 403, 402... no peeking',
      'X-Disk': 'ORIX, 360K, 5.25in, 1986',
      'X-Bad-Sector': '404 (track 22, side 0, sector 9)',
      'Retry-After': 'never',
    });
    return res.end(req.method === 'HEAD' ? undefined : html);
  } catch (err) {
    console.error(err);
    res.writeHead(500, { 'Content-Type': 'text/plain' });
    res.end('500. Even the hiding place broke.');
  }
});

server.listen(PORT, () => {
  console.log(`Ready or not: http://localhost:${PORT}/this-does-not-exist`);
});
