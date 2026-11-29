// One shared, memory-safe localStorage record. Every module mutates `state`
// and calls persist(), so nobody overwrites anybody else's keys.
const KEY = 'orix404.p2';

function read() {
  try {
    const v = JSON.parse(localStorage.getItem(KEY));
    return v && typeof v === 'object' ? v : {};
  } catch {
    return {};
  }
}

export const state = read();

export function persist() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* private mode: play on, forget later */ }
}
