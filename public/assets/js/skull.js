// A skull as a cloud of points, for the opening (globe.js uses it in place of the sphere).
// The skull is a signed distance field built from simple shapes: a cranium, a brow, cheekbones, the upper jaw,
// the jaw, two rows of teeth, with the eye sockets and the nose cut out. The dots are placed by stippling (see
// skullPoints) so the face reads with only ~1,300 of them.
// Output: [{ x, y, z, nx, ny, nz, shade }] (n: the surface's outward direction, so the far side can fade), y down (screen), z towards the viewer, fitted to about -1..1 vertically.
// pts.sockets: the two eye sockets' centres in the same space (for the glow).

const len3 = (x, y, z) => Math.sqrt(x * x + y * y + z * z);
function ellipsoid(x, y, z, a, b, c) {
  const k0 = len3(x / a, y / b, z / c), k1 = len3(x / (a * a), y / (b * b), z / (c * c));
  return k1 === 0 ? -Math.min(a, b, c) : (k0 * (k0 - 1)) / k1;
}
function roundBox(x, y, z, bx, by, bz, r) {
  const qx = Math.abs(x) - bx + r, qy = Math.abs(y) - by + r, qz = Math.abs(z) - bz + r;
  return len3(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0) - r;
}
function smin(a, b, k) { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; }
const cut = (a, b, k) => -smin(-a, b, k); // a minus b, softened

// teeth along the curve of the jaw
const TEETH = [];
for (let i = 0; i < 8; i++) {
  const x = -0.245 + i * 0.07;
  TEETH.push([x, 0.6 - x * x * 1.6]);
}

// y up inside, z forward
function skull(x, y, z) {
  const ax = Math.abs(x);
  let d = ellipsoid(x, y - 0.36, z + 0.1, 0.8, 0.78, 0.92);                                  // cranium
  d = smin(d, ellipsoid(x, y - 0.02, z - 0.6, 0.6, 0.12, 0.17), 0.12);                       // brow ridge
  d = smin(d, roundBox(x, y + 0.27, z - 0.3, 0.47, 0.3, 0.36, 0.18), 0.16);                  // mid-face
  d = smin(d, ellipsoid(ax - 0.5, y + 0.2, z - 0.3, 0.19, 0.14, 0.27), 0.1);                 // cheekbones
  d = smin(d, roundBox(x, y + 0.64, z - 0.36, 0.31, 0.11, 0.25, 0.08), 0.1);                 // upper jaw
  d = smin(d, roundBox(x, y + 1.0, z - 0.27, 0.3, 0.075, 0.25, 0.07), 0.08);                 // jaw
  d = smin(d, roundBox(ax - 0.33, y + 0.72, z - 0.2, 0.07, 0.26, 0.17, 0.06), 0.14);          // the jaw's sides, up to the cheeks
  d = smin(d, ellipsoid(x, y + 1.06, z - 0.5, 0.12, 0.07, 0.07), 0.08);                      // chin
  // the mouth: a dark slot behind the teeth
  d = cut(d, roundBox(x, y + 0.83, z - 0.55, 0.27, 0.03, 0.2, 0.02), 0.03);
  // the teeth only matter near the mouth (they're 16 of the ~30 shapes, so skip them elsewhere)
  if (Math.abs(y + 0.83) < 0.16 && z > 0.2 && ax < 0.36) for (const [tx, tz] of TEETH) {
    d = Math.min(d, roundBox(x - tx, y + 0.775, z - tz, 0.03, 0.05, 0.045, 0.014));          // upper teeth
    d = Math.min(d, roundBox(x - tx * 0.95, y + 0.885, z - tz + 0.02, 0.028, 0.042, 0.04, 0.014)); // lower teeth
  }
  d = cut(d, ellipsoid(ax - 0.28, y + 0.12, z - 0.6, 0.215, 0.2, 0.36), 0.04);              // eye sockets, deep
  d = cut(d, ellipsoid(ax - 0.05, y + 0.45, z - 0.64, 0.075, 0.12, 0.3), 0.03);             // nose: two lobes and a
  d = cut(d, ellipsoid(x, y + 0.34, z - 0.66, 0.045, 0.1, 0.3), 0.03);                       //  point, an upside-down heart
  d = cut(d, ellipsoid(ax - 0.62, y + 0.08, z - 0.05, 0.12, 0.3, 0.35), 0.12);               // temples
  return d;
}

const SOCKETS = [[-0.28, 0.12, 0.42], [0.28, 0.12, 0.42]]; // y down, like the points

// One ray: where it lands on the skull, the surface direction there, and how lit it is (0..1). null: a miss.
function cast(u, v, ang) {
  const ca = Math.cos(ang), sa = Math.sin(ang), e = 0.003;
  const ox = u * ca + 2 * sa, oz = -u * sa + 2 * ca, dx = -sa, dz = -ca;
  let t = 0, hit = false;
  for (let i = 0; i < 80; i++) { const d = skull(ox + dx * t, v, oz + dz * t); if (d < 0.0015) { hit = true; break; } t += d; if (t > 4) break; }
  if (!hit) return null;
  const px = ox + dx * t, py = v, pz = oz + dz * t;
  let nx = skull(px + e, py, pz) - skull(px - e, py, pz), ny = skull(px, py + e, pz) - skull(px, py - e, pz), nz = skull(px, py, pz + e) - skull(px, py, pz - e);
  const l = len3(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
  const ao = Math.max(0, Math.min(1, skull(px + nx * 0.1, py + ny * 0.1, pz + nz * 0.1) / 0.1));
  // light from the front, a little above and to the left, plus a faint rim so the outline holds
  const lam = Math.max(0, nx * -0.3 + ny * 0.22 + nz * 0.93), rim = Math.pow(1 - Math.abs(nx * -sa + nz * -ca), 3) * 0.35;
  const shade = Math.min(1, (0.08 + 0.92 * lam) * ao * ao + rim);
  // the dome is a big plain surface: it gets fewer dots, the face more
  return { x: px, y: -py, z: pz, nx, ny: -ny, nz, shade, want: Math.pow(shade, 1.5) * (py > 0.3 ? 0.45 : 1) };
}

export function skullPoints(n, rand = Math.random) {
  // Stippling, like a printed halftone or a dot portrait. Rays go out on a jittered grid (one per small cell), mostly
  // from the front, some from either side so the skull has a side when it turns. A hit is kept where its lighting
  // beats a smooth threshold pattern (the R2 sequence), so the dots come out evenly spaced, never clumped, dense on
  // lit bone (brow, cheekbones, teeth) and absent in the holes (sockets, nose, mouth). The cut-off is tuned to
  // land on exactly n dots.
  const views = [[0, 0.033, 0.78], [-0.78, 0.05, 0.11], [0.78, 0.05, 0.11]]; // [yaw, cell size, share]
  const pool = [];
  for (const [ang, cell, share] of views) {
    const cols = Math.round(1.9 / cell), rows = Math.round(2.44 / cell);
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      const u = -0.95 + (i + 0.5 + (rand() - 0.5) * 0.85) * cell, v = -1.28 + (j + 0.5 + (rand() - 0.5) * 0.85) * cell;
      const h = cast(u, v, ang);
      if (!h) continue;
      h.thr = (0.7548777 * i + 0.5698403 * j + rand() * 0.08) % 1; // R2: a low-discrepancy threshold per cell
      h.view = share;
      pool.push(h);
    }
  }
  // find the cut-off that keeps n dots (front and sides in their shares)
  const pick = [];
  for (const [, , share] of views) {
    const mine = pool.filter((h) => h.view === share), want = Math.round(n * share);
    let lo = 0, hi = 8;
    for (let k = 0; k < 24; k++) { const mid = (lo + hi) / 2; if (mine.filter((h) => h.want * mid > h.thr).length > want) hi = mid; else lo = mid; }
    const keep = mine.filter((h) => h.want * hi > h.thr);
    while (keep.length > want) keep.splice(Math.floor(rand() * keep.length), 1);
    pick.push(...keep);
  }
  while (pick.length < n && pool.length) pick.push(pool[Math.floor(rand() * pool.length)]); // never short
  const pts = pick.slice(0, n).map((h) => ({ x: h.x, y: h.y, z: h.z, nx: h.nx, ny: h.ny, nz: h.nz, shade: 0.45 + 0.55 * h.shade, size: 0.78 + 0.42 * h.shade }));
  // fit to about -1..1 vertically
  let lo = Infinity, hi = -Infinity;
  for (const p of pts) { lo = Math.min(lo, p.y); hi = Math.max(hi, p.y); }
  const mid = (lo + hi) / 2, k = 2 / (hi - lo);
  for (const p of pts) { p.x *= k; p.y = (p.y - mid) * k; p.z *= k; }
  pts.sockets = SOCKETS.map(([x, y, z]) => ({ x: x * k, y: (y - mid) * k, z: z * k }));
  return pts;
}

export { skull as skullField }; // for previews
