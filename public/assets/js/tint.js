// Tints a 2D canvas the way a CSS colour filter would (sepia, hue-rotate, saturate, brightness, grayscale), but by
// changing the colours as they're set, so the browser doesn't run a filter pass over the whole canvas every frame.
// Those filters are linear maps of the (sRGB) colour with no offset, so tinting each colour before it's drawn gives
// the same picture as tinting the finished canvas: blends and additive light add up the same way.
//
// tintMatrix('sepia(.25) hue-rotate(138deg)') -> the steps (3x3 matrices), or null for 'none' / anything it can't do.
// tintContext(ctx, m) wraps fillStyle, strokeStyle, shadowColor and gradient stops on that one context.

function step(name, v) {
  if (name === 'sepia') {
    const a = 1 - Math.min(1, v);
    return [[0.393 + 0.607 * a, 0.769 - 0.769 * a, 0.189 - 0.189 * a],
      [0.349 - 0.349 * a, 0.686 + 0.314 * a, 0.168 - 0.168 * a],
      [0.272 - 0.272 * a, 0.534 - 0.534 * a, 0.131 + 0.869 * a]];
  }
  if (name === 'grayscale') {
    const a = 1 - Math.min(1, v);
    return [[0.2126 + 0.7874 * a, 0.7152 - 0.7152 * a, 0.0722 - 0.0722 * a],
      [0.2126 - 0.2126 * a, 0.7152 + 0.2848 * a, 0.0722 - 0.0722 * a],
      [0.2126 - 0.2126 * a, 0.7152 - 0.7152 * a, 0.0722 + 0.9278 * a]];
  }
  if (name === 'saturate') {
    const s = v;
    return [[0.213 + 0.787 * s, 0.715 - 0.715 * s, 0.072 - 0.072 * s],
      [0.213 - 0.213 * s, 0.715 + 0.285 * s, 0.072 - 0.072 * s],
      [0.213 - 0.213 * s, 0.715 - 0.715 * s, 0.072 + 0.928 * s]];
  }
  if (name === 'hue-rotate') {
    const c = Math.cos(v), s = Math.sin(v);
    return [[0.213 + c * 0.787 - s * 0.213, 0.715 - c * 0.715 - s * 0.715, 0.072 - c * 0.072 + s * 0.928],
      [0.213 - c * 0.213 + s * 0.143, 0.715 + c * 0.285 + s * 0.14, 0.072 - c * 0.072 - s * 0.283],
      [0.213 - c * 0.213 - s * 0.787, 0.715 - c * 0.715 + s * 0.715, 0.072 + c * 0.928 + s * 0.072]];
  }
  if (name === 'brightness') return [[v, 0, 0], [0, v, 0], [0, 0, v]];
  return undefined;
}
export function tintMatrix(filter) {
  const s = String(filter || '').trim();
  if (!s || s === 'none') return null;
  const m = [];
  const re = /([a-z-]+)\(\s*([-\d.]+)\s*(deg|rad|turn|%)?\s*\)/g;
  let hit, n = 0;
  while ((hit = re.exec(s))) {
    let v = parseFloat(hit[2]);
    if (hit[3] === '%') v /= 100;
    if (hit[1] === 'hue-rotate') v = hit[3] === 'rad' ? v : hit[3] === 'turn' ? v * 2 * Math.PI : (v * Math.PI) / 180;
    const k = step(hit[1], v);
    if (!k) return null; // a filter this can't reproduce: leave the CSS filter on
    m.push(k); // each filter applies after the ones before it, clamped in between (as Chrome does)
    n++;
  }
  return n ? m : null;
}

// any CSS colour string -> [r, g, b, a] (0..255, 0..1), via a 1x1 canvas the first time (then cached)
let probe = null;
function parse(str) {
  probe ||= document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  probe.fillStyle = '#000'; probe.fillStyle = str;
  const v = probe.fillStyle; // normalised: '#rrggbb' or 'rgba(r, g, b, a)'
  if (v[0] === '#') return [parseInt(v.slice(1, 3), 16), parseInt(v.slice(3, 5), 16), parseInt(v.slice(5, 7), 16), 1];
  const p = v.match(/[\d.]+/g).map(Number);
  return [p[0], p[1], p[2], p[3] ?? 1];
}
export function tintColor(str, m) {
  const [r, g, b, a] = parse(str);
  let o = [r, g, b];
  for (const k of m) o = k.map((row) => Math.max(0, Math.min(255, row[0] * o[0] + row[1] * o[1] + row[2] * o[2])));
  o = o.map(Math.round);
  return `rgba(${o[0]}, ${o[1]}, ${o[2]}, ${a})`;
}

export function tintContext(ctx, m) {
  if (!m) return ctx;
  const cache = new Map();
  const t = (v) => {
    if (typeof v !== 'string') return v; // gradients (already tinted stops) and patterns pass through
    let o = cache.get(v);
    if (o === undefined) { o = tintColor(v, m); if (cache.size < 4000) cache.set(v, o); }
    return o;
  };
  const proto = CanvasRenderingContext2D.prototype;
  for (const prop of ['fillStyle', 'strokeStyle', 'shadowColor']) {
    const d = Object.getOwnPropertyDescriptor(proto, prop);
    Object.defineProperty(ctx, prop, { configurable: true, get() { return d.get.call(this); }, set(v) { d.set.call(this, t(v)); } });
  }
  for (const fn of ['createLinearGradient', 'createRadialGradient', 'createConicGradient']) {
    const f = proto[fn];
    if (!f) continue;
    ctx[fn] = function (...args) {
      const g = f.apply(this, args), add = g.addColorStop;
      g.addColorStop = (o, c) => add.call(g, o, t(c));
      return g;
    };
  }
  return ctx;
}
