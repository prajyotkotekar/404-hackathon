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

