// Turns a broken URL into a seed: the same URL hides the page in the same spot, every time.
// Shared by the browser (main.js) and the dev server (server.mjs), so keep it DOM-free.

export function normalizePath(p) {
  let s = String(p || '/').split(/[?#]/)[0];
  try { s = decodeURIComponent(s); } catch { /* keep the raw string */ }
  s = s.toLowerCase().replace(/\/+$/, '');
  return s || '/';
}

// FNV-1a, 32-bit
export function hash(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

// mulberry32
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// How the page talks when you find it. Same URL, same personality.
export const PERSONALITIES = ['shy', 'smug', 'dramatic'];
export function personalityOf(path) {
  return PERSONALITIES[Math.floor(rng(hash(normalizePath(path)) ^ 0x9e3779b9)() * PERSONALITIES.length)];
}
