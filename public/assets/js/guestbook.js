// "Scratched into the wall": a guestbook of the lost.
// Shared when the page is served by server.mjs (it fills in the meta tag). Otherwise it stays in this browser.
import { state, persist } from './store.js';

const meta = document.querySelector('meta[name="guestbook-api"]');
const API = meta && meta.content ? meta.content : null;

const clean = (s, max) => String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);

export async function list() {
  const local = (state.wall || []).slice(-14).reverse();
  if (!API) return local;
  try {
    const r = await fetch(API, { headers: { accept: 'application/json' } });
    if (!r.ok) return local;
    const j = await r.json();
    return Array.isArray(j) ? j.slice(0, 14) : local;
  } catch {
    return local;
  }
}

export async function add(e) {
  const entry = {
    name: clean(e.name, 24),
    note: clean(e.note, 60),
    time: Math.round(Math.min(3600, Math.max(0, Number(e.time) || 0)) * 10) / 10,
    path: clean(e.path, 80),
    d: Date.now(),
  };
  if (!entry.name) return false;
  state.wall = [...(state.wall || []), entry].slice(-30);
  persist();
  if (API) {
    try {
      await fetch(API, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(entry) });
    } catch { /* offline: it's still on this browser's wall */ }
  }
  return true;
}
