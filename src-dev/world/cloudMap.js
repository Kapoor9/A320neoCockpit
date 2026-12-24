// The clouds themselves: a tile of 32.8 x 32.8 x 3.8 km, repeating, holding about 500 individual clouds, no two alike.
// Each is grown the way a cumulus is: thermals rise side by side in a wandering line or clump, each one a pile of
// bubbles that leans with the wind and shrinks as it climbs; every bubble sprouts smaller ones, and those smaller ones
// again (the cauliflower). Vigour, lean, width and number are drawn per thermal, so a cloud is lopsided, forked, holed,
// thick here and thin there. Kinds, as in a real sky:
//   (each stands on a base at its own height, too: like its neighbours', drifting over the region, a few far above the rest)
//   shreds (torn, thin, see-through) - flat ragged ones - heaps - towers, one to four of them - dying ones: hollow, broken up
// Many small, few big (the power law satellites find), gathered in groups with open sky between.
// Kept as distances to the surface in a 3D table; a small 2D one says how far the next cloud is, so empty air costs nothing.
import * as THREE from 'three';
export const SPAN = 32768, VN = 512, VH = 80, LAYER = 3800, RNG = 256, FAR_M = 3000;
const PX = SPAN / VN, PY = LAYER / VH;

export class CloudMap {
  constructor(seed = 7741) {
    let s = seed; const R = this.R = () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    this.vol = new Uint8Array(VN * VN * VH); this.puffs = []; this.done = false; this.k = 0;
    const lat = {}, vn = (x, y, p) => { const L = (lat[p] ??= Float32Array.from({ length: p * p }, R)), i = Math.floor(x), j = Math.floor(y), a = x - i, b = y - j, u = a * a * (3 - 2 * a), w = b * b * (3 - 2 * b), q = (I, J) => L[((J % p) + p) % p * p + ((I % p) + p) % p]; return (q(i, j) * (1 - u) + q(i + 1, j) * u) * (1 - w) + (q(i, j + 1) * (1 - u) + q(i + 1, j + 1) * u) * w; };
    this.fb = (x, y, f, o) => { let v = 0, a = 0.5, n = 0; for (let k = 0; k < o; k++) { v += a * vn(x * f, y * f, f); n += a; a *= 0.5; f *= 2; } return v / n; };
    this.plan();
    const T = (t) => { t.minFilter = t.magFilter = THREE.LinearFilter; t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; };
    this.tex3 = T(new THREE.Data3DTexture(this.vol, VN, VN, VH)); this.tex3.format = THREE.RedFormat; this.tex3.unpackAlignment = 1; this.tex3.wrapR = THREE.ClampToEdgeWrapping;
    this.px = new Uint8Array(VN * VN * 4); this.tex = T(new THREE.DataTexture(this.px, VN, VN, THREE.RGBAFormat));
  }
  plan() {
    const R = this.R, rr = (a, b) => a + (b - a) * R(), nn = () => (R() + R() + R() - 1.5) * 0.9, P = this.puffs, placed = [];
    let foot = 0; const puff = (x, y, z, r, q = 1) => { if (r > 38 && y + foot - r * q < LAYER - 60) P.push([x, y + foot, z, r, q, foot]); };   // q: squashed (< 1) or not
    const bud = (x, y, z, r, q, n, lev) => { puff(x, y, z, r, q); if (lev <= 0 || r < 70) return; for (let k = 0; k < n; k++) { const a = R() * 6.283, u = rr(-0.25, 1), c = Math.sqrt(1 - u * u), d = r * rr(0.72, 1.02), r2 = r * rr(0.30, 0.62); bud(x + Math.cos(a) * c * d, y + u * d * q, z + Math.sin(a) * c * d, r2, Math.min(1, q * 1.2), n - 1, lev - 1); } };
    const thermal = (x, z, r, H, lx, lz, q, lev) => { let y = r * rr(0.10, 0.35) * q, i = 0, wx = 0, wz = 0; do { const u = y / Math.max(H, 1), rad = r * (1 - 0.40 * Math.pow(Math.min(1, u), 1.6)) * rr(0.78, 1.18); wx += nn() * r * 0.30; wz += nn() * r * 0.30; bud(x + lx * y + wx, y, z + lz * y + wz, rad, q, y > r * 0.4 || H < r ? 3 : 2, lev); y += rad * q * rr(0.55, 0.95); } while (y < H && y + foot + rr(0.7, 1.3) * r < LAYER - 200 && ++i < 14); };
    const grow = (x, z, size) => {
      const t = R(), big = size > 1050; let kind = size < 470 ? (t < 0.6 ? 0 : 1) : big ? (t < 0.62 ? 3 : t < 0.86 ? 2 : 4) : t < 0.13 ? 0 : t < 0.38 ? 1 : t < 0.78 ? 2 : t < 0.90 ? 3 : 4;
      const lean = R() * 6.283, sh = rr(0, 0.55), lx = Math.cos(lean) * sh, lz = Math.sin(lean) * sh; let a = R() * 6.283, px = x, pz = z;
      const n = [rr(3, 8), rr(4, 10), rr(4, 9), rr(4, 9), rr(6, 11)][kind] | 0, curl = nn() * 0.9, vig = Array.from({ length: n }, () => Math.pow(R(), 1.7)), peak = (R() * n) | 0; vig[peak] = 1; if (kind === 3 && R() < 0.6) vig[(R() * n) | 0] = rr(0.6, 1);
      for (let k = 0; k < n; k++) {
        const w = 1 - 0.45 * Math.abs(k - peak) / n, r = size * [rr(0.16, 0.34), rr(0.26, 0.50), rr(0.28, 0.56), rr(0.26, 0.50), rr(0.18, 0.40)][kind] * w, H0 = [size * 0.25, size * rr(0.18, 0.45), size * (0.35 + 1.05 * vig[k]), size * (0.5 + 1.9 * vig[k]) * rr(0.85, 1.2), size * (0.2 + 0.9 * vig[k])][kind], H = Math.min(H0, r * 5.0), q = [0.50, 0.58, 0.88, 1, 0.8][kind];
        if (kind === 0) puff(px, rr(40, 200), pz, r, q); else if (kind === 4) { const y = rr(60, Math.max(80, H)); bud(px + lx * y, y, pz + lz * y, r, q, 2, 2); } else thermal(px, pz, r, Math.min(H, 3000), lx, lz, q, 2);
        // the next thermal: beside this one, in a line that wanders, now and then starting a new arm
        a += curl + nn() * 1.3; const d = r * (kind === 0 || kind === 4 ? rr(1.0, 2.1) : rr(0.75, 1.35)); px += Math.cos(a) * d; pz += Math.sin(a) * d; if (R() < 0.22) { a += rr(1.2, 2.6) * (R() < 0.5 ? -1 : 1); px = x + (px - x) * 0.4; pz = z + (pz - z) * 0.4; }
      }
      // scraps torn off round it
      for (let k = (R() * 4) | 0; k > 0; k--) { const b = R() * 6.283, d = size * rr(1.0, 2.0); puff(x + Math.cos(b) * d, rr(30, 260), z + Math.sin(b) * d, rr(60, 150), rr(0.4, 0.8)); }
    };
    for (let n = 0, tries = 0; n < 460 && tries < 60000; tries++) {
      const x = R() * SPAN, z = R() * SPAN, g = this.fb(x / SPAN, z / SPAN, 3, 3); if (R() > Math.min(1, Math.max(0.03, (g - 0.35) * 4.8))) continue;
      const size = 400 * Math.pow(1 - R() * 0.985, -0.40);   // 400 m .. ~2.1 km
      if (placed.some(([a, b, c]) => { let dx = Math.abs(a - x), dz = Math.abs(b - z); dx = Math.min(dx, SPAN - dx); dz = Math.min(dz, SPAN - dz); return Math.hypot(dx, dz) < (c + size) * 0.92; })) continue;
      placed.push([x, z, size]); n++; const w = this.fb(x / SPAN + 0.37, z / SPAN + 0.61, 4, 3); foot = Math.max(0, (w - 0.32) * 1500 + nn() * 160) + (R() < 0.20 ? rr(350, 1700) * (size > 900 ? 0.4 : 1) : 0); grow(x, z, size); }
    this.clouds = placed.length;
    // thin sheets between and above them, at heights of their own: torn, see-through, a few kilometres across
    for (let n = 0; n < 34; n++) { let x = R() * SPAN, z = R() * SPAN, a = R() * 6.283; const y = rr(350, 3500), w = rr(220, 480), k = rr(8, 46) | 0, x0 = x, z0 = z, st = 1 + R() * 1.6; for (let i = 0; i < k; i++) { P.push([x, y + nn() * 60, z, w * rr(0.5, 1.2), rr(0.10, 0.20), -1e4]); a += nn() * 2; const d = w * rr(0.7, 1.7); x += Math.cos(a) * d * st; z += Math.sin(a) * d; if (R() < 0.3) { x = x0 + (x - x0) * R(); z = z0 + (z - z0) * R(); } } }
  }
  // a few milliseconds of it at a time (it runs while the cockpit is already up); true when finished
  work(ms) {
    if (this.done) return true; const t0 = performance.now(), V = this.vol, P = this.puffs, W = VN - 1;
    while (this.k < P.length) {
      const [cx, cy, cz, r, q, foot] = P[this.k++], m = r + RNG, i0 = Math.ceil((cx - m) / PX - 0.5), i1 = Math.floor((cx + m) / PX - 0.5), k0 = Math.ceil((cz - m) / PX - 0.5), k1 = Math.floor((cz + m) / PX - 0.5), my = r * q + RNG, j0 = Math.max(0, Math.ceil((cy - my) / PY - 0.5)), j1 = Math.min(VH - 1, Math.floor((cy + my) / PY - 0.5)), fq = 127.5 / RNG;
      for (let j = j0; j <= j1; j++) { const dy = ((j + 0.5) * PY - cy) / q, yy = dy * dy, far = q < 1 && dy * dy > r * r ? 1 : 0, floor = ((j + 0.5) * PY - foot) * 1.3; for (let k = k0; k <= k1; k++) { const dz = (k + 0.5) * PX - cz, zz = yy + dz * dz; if (zz > (m / q) * (m / q)) continue; const o = (j * VN + ((k + 4 * VN) & W)) * VN; for (let i = i0; i <= i1; i++) { const dx = (i + 0.5) * PX - cx, e = r - Math.sqrt(zz + dx * dx); const v = 127.5 + Math.min(e * (far || q < 0.3 ? q : 1), floor) * fq; if (v > V[o + ((i + 4 * VN) & W)]) V[o + ((i + 4 * VN) & W)] = v; } } }
      if ((this.k & 15) === 0 && performance.now() - t0 > ms) return false;
    }
    this.flat(); this.tex3.needsUpdate = this.tex.needsUpdate = true; this.done = true; return true;
  }
  flat() {   // the 2D table. R: metres to the nearest column with cloud (of FAR_M), G: the highest cloud within 500 m, B: slow waves for a closed deck
    const N = VN, V = this.vol, top = new Float32Array(N * N), d = new Float32Array(N * N), INF = 1e12; for (let j = 0; j < VH; j++) for (let i = 0, o = j * N * N; i < N * N; i++) if (V[o + i] > 0) top[i] = j + 1;
    const edt = (get, set) => { const M = 2 * N, f = new Float64Array(M), v = new Int32Array(M), z = new Float64Array(M + 1); for (let q = 0; q < M; q++) f[q] = get((q + N / 2) % N); let k = 0; z[0] = -INF; z[1] = INF;
      for (let q = 1; q < M; q++) { let t = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]); while (t <= z[k]) { k--; t = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]); } k++; v[k] = q; z[k] = t; z[k + 1] = INF; } k = 0; for (let q = 0; q < M; q++) { while (z[k + 1] < q) k++; if (q >= N / 2 && q < N * 1.5) set((q + N / 2) % N, (q - v[k]) ** 2 + f[v[k]]); } };
    for (let i = 0; i < N * N; i++) d[i] = top[i] > 0 ? 0 : 1e7; for (let i = 0; i < N; i++) edt((q) => d[q * N + i], (q, w) => { d[q * N + i] = w; }); for (let j = 0; j < N; j++) edt((q) => d[j * N + q], (q, w) => { d[j * N + q] = w; });
    const w = 8, t1 = new Float32Array(N * N), near = new Float32Array(N * N); for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { let m = 0; for (let k = -w; k <= w; k++) m = Math.max(m, top[j * N + ((i + k + N) % N)]); t1[j * N + i] = m; } for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) { let m = 0; for (let k = -w; k <= w; k++) m = Math.max(m, t1[((j + k + N) % N) * N + i]); near[j * N + i] = m; }
    let lo = 9, hi = -9; const sh = new Float32Array(N * N); for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const v = this.fb(i / N, j / N, 9, 5); sh[j * N + i] = v; lo = Math.min(lo, v); hi = Math.max(hi, v); }
    let c = 0; for (let i = 0; i < N * N; i++) { this.px[i * 4] = Math.min(255, Math.floor((Math.max(0, Math.sqrt(d[i]) - 1) * PX / FAR_M) * 255)); this.px[i * 4 + 1] = Math.min(255, Math.ceil(near[i] / VH * 255)); this.px[i * 4 + 2] = 255 * (sh[i] - lo) / (hi - lo); this.px[i * 4 + 3] = 255; let m = 0; for (let j = 2; j < VH; j += 2) m = Math.max(m, V[j * N * N + i]); if (m > 128) c++; } this.cover = c / (N * N); this.puffs = null;
  }
  // metres inside the clouds at a height h (0..1) over (u, v) of the tile
  at(u, h, v) {
    if (!this.done || h <= -0.05 || h >= 1) return -RNG; const N = VN, x = u * N - 0.5, z = v * N - 0.5, y = Math.max(0, h * VH - 0.5), i = Math.floor(x), k = Math.floor(z), j = Math.floor(y), a = x - i, b = z - k, c = y - j, V = this.vol, W = N - 1, f = (I, J, K) => V[(Math.min(VH - 1, J) * N + ((K + N) & W)) * N + ((I + N) & W)], l = (J) => (f(i, J, k) * (1 - a) + f(i + 1, J, k) * a) * (1 - b) + (f(i, J, k + 1) * (1 - a) + f(i + 1, J, k + 1) * a) * b; return (l(j) * (1 - c) + l(j + 1) * c - 127.5) * (RNG / 127.5); }
}
