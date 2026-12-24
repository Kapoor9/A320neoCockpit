// The cockpit sides, both hands: windshield corner post, side-window surrounds, sill, moulded side panel with the
// grab-handle recess and map pocket, loudspeaker panel, side console, tiller surround and the stowage beside the seat.
// Everything is written for the right side (x > 0) and mirrored with `s`.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/RoundedBoxGeometry.js';
import * as D from '../dims.js';
import { hullHW } from '../build.js';
import { addGrain } from '../surface.js';
import { makeSidestick, makeTiller } from './levers.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const ss = THREE.MathUtils.smoothstep, lerp = THREE.MathUtils.lerp, clamp = THREE.MathUtils.clamp;
const rrPlate = (w, h, d, r, mat) => { const b = Math.min(d * 0.35, 0.0016), s = new THREE.Shape(), x = w / 2, y = h / 2; r = Math.min(r, x * 0.999, y * 0.999);   // thin plate with properly rounded corners
  s.moveTo(-x + r, -y); s.lineTo(x - r, -y); s.absarc(x - r, -y + r, r, -Math.PI / 2, 0); s.lineTo(x, y - r); s.absarc(x - r, y - r, r, 0, Math.PI / 2); s.lineTo(-x + r, y); s.absarc(-x + r, y - r, r, Math.PI / 2, Math.PI); s.lineTo(-x, -y + r); s.absarc(-x + r, -y + r, r, Math.PI, Math.PI * 1.5);
  const g = new THREE.ExtrudeGeometry(s, { depth: d - 2 * b, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: 2, curveSegments: 10 }).translate(0, 0, -d / 2 + b); const m = new THREE.Mesh(g, mat); m.castShadow = m.receiveShadow = true; return m; };
const rbox = (w, h, d, r, mat, seg = 3) => { if (r > d * 0.55 && d < w && d < h) return rrPlate(w, h, d, r, mat); const m = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w / 2, h / 2, d / 2) * 0.98), mat); m.castShadow = m.receiveShadow = true; return m; };
const cyl = (r0, r1, h, mat, n = 32) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(r0, r1, h, n), mat); m.castShadow = m.receiveShadow = true; return m; };
const hull = (s, z, y, inset = 0) => V(s * (hullHW(z, y) - inset), y, z);
// surface through a grid of points; one smooth piece
function grid(rows, mat) {
  const m = rows[0].length, p = [], ix = []; rows.forEach((r) => r.forEach((q) => p.push(q.x, q.y, q.z)));
  for (let i = 0; i < rows.length - 1; i++) for (let k = 0; k < m - 1; k++) { const a = i * m + k, b = a + m; ix.push(a, b, b + 1, a, b + 1, a + 1); }
  // every surface faces the cabin on both sides of the aircraft (the contact-shadow pass draws front faces only)
  { let k = 0; const u = new THREE.Vector3(), v = new THREE.Vector3(), c = new THREE.Vector3(), w = new THREE.Vector3(); const at = (i, o) => o.set(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]);
    for (let i = 0; i < ix.length; i += 3) { at(ix[i], c); at(ix[i + 1], u).sub(c); at(ix[i + 2], v).sub(c); k += u.cross(v).dot(w.set(0, 1.15, 0.95).sub(c)); } if (k < 0) for (let i = 0; i < ix.length; i += 3) [ix[i + 1], ix[i + 2]] = [ix[i + 2], ix[i + 1]]; }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(ix); g.computeVertexNormals();
  const o = new THREE.Mesh(g, mat); o.castShadow = o.receiveShadow = true; return o;
}
const place = (o, p, x, y, z) => { o.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z)); o.position.copy(p); return o; };
// signed distance to a polygon in (z, y): positive inside
function polyDist(poly, z, y) {
  let d = 1e9, c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, ay] = poly[j], [bx, by] = poly[i]; const ex = bx - ax, ey = by - ay; const t = clamp(((z - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey), 0, 1);
    d = Math.min(d, Math.hypot(z - ax - ex * t, y - ay - ey * t));
    if ((by > y) !== (ay > y) && z < ((ax - bx) * (y - by)) / (ay - by) + bx) c = !c;
  }
  return c ? d : -d;
}
// polyline with rounded corners: returns points and their outward normals ([z, y] plane)
function rounded(poly, r, closed, step = 0.012) {
  const n = poly.length, P = [], N = []; const area = poly.reduce((a, p, i) => { const q = poly[(i + 1) % n]; return a + p[0] * q[1] - q[0] * p[1]; }, 0); const sg = area > 0 ? 1 : -1;
  const push = (z, y, nz, ny) => { P.push([z, y]); N.push([nz, ny]); };
  const seg = (a, b) => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l < 1e-6) return; const nz = sg * (b[1] - a[1]) / l, ny = -sg * (b[0] - a[0]) / l; const k = Math.max(1, Math.ceil(l / step)); for (let i = 0; i <= k; i++) push(lerp(a[0], b[0], i / k), lerp(a[1], b[1], i / k), nz, ny); };
  const cor = (i) => { const p = poly[i], a = poly[(i - 1 + n) % n], b = poly[(i + 1) % n]; const u = [a[0] - p[0], a[1] - p[1]], w = [b[0] - p[0], b[1] - p[1]]; const lu = Math.hypot(...u), lw = Math.hypot(...w); u[0] /= lu; u[1] /= lu; w[0] /= lw; w[1] /= lw;
    const an = Math.acos(clamp(u[0] * w[0] + u[1] * w[1], -1, 1)); const t = Math.min(r / Math.tan(an / 2), lu * 0.45, lw * 0.45), rr = t * Math.tan(an / 2); const bi = [u[0] + w[0], u[1] + w[1]], lb = Math.hypot(...bi); const c = [p[0] + bi[0] / lb * rr / Math.sin(an / 2), p[1] + bi[1] / lb * rr / Math.sin(an / 2)];
    return { s: [p[0] + u[0] * t, p[1] + u[1] * t], e: [p[0] + w[0] * t, p[1] + w[1] * t], c, rr }; };
  const arc = (k) => { const a0 = Math.atan2(k.s[1] - k.c[1], k.s[0] - k.c[0]); let a1 = Math.atan2(k.e[1] - k.c[1], k.e[0] - k.c[0]); while (a1 - a0 > Math.PI) a1 -= 2 * Math.PI; while (a1 - a0 < -Math.PI) a1 += 2 * Math.PI; for (let i = 1; i < 10; i++) { const a = lerp(a0, a1, i / 10); push(k.c[0] + Math.cos(a) * k.rr, k.c[1] + Math.sin(a) * k.rr, Math.cos(a), Math.sin(a)); } };
  if (closed) { const K = poly.map((_, i) => cor(i)); for (let i = 0; i < n; i++) { arc(K[i]); seg(K[i].e, K[(i + 1) % n].s); } P.push(P[0]); N.push(N[0]); }
  else { let a = poly[0]; for (let i = 1; i < n - 1; i++) { const k = cor(i); seg(a, k.s); arc(k); a = k.e; } seg(a, poly[n - 1]); }
  return [P, N];
}

export function buildSides(M, refs) {
  const root = new THREE.Group(); root.name = 'sides';
  const two = (m) => { const c = m.clone(); c.side = THREE.DoubleSide; c.onBeforeCompile = m.onBeforeCompile; c.customProgramCacheKey = m.customProgramCacheKey; return c; };
  const paint = addGrain(new THREE.MeshStandardMaterial({ color: 0x626c7d, roughness: 0.5, side: THREE.DoubleSide }), 'paint');
  const paintDk = addGrain(new THREE.MeshStandardMaterial({ color: 0x454d5a, roughness: 0.55, side: THREE.DoubleSide }), 'paint');
  const navy = addGrain(new THREE.MeshStandardMaterial({ color: 0x353e50, roughness: 0.5, side: THREE.DoubleSide }), 'leather');
  const navyDk = addGrain(new THREE.MeshStandardMaterial({ color: 0x272e3a, roughness: 0.6, side: THREE.DoubleSide }), 'paint');
  const blk = new THREE.MeshStandardMaterial({ color: 0x111316, roughness: 0.45 });
  const hole = new THREE.MeshStandardMaterial({ color: 0x050607, roughness: 1, side: THREE.DoubleSide });
  const seal = new THREE.MeshStandardMaterial({ color: 0x17191c, roughness: 0.75, side: THREE.DoubleSide });
  const satin = addGrain(new THREE.MeshStandardMaterial({ color: 0xaab1b5, roughness: 0.38, metalness: 0.55 }), 'brushed');
  const chrome = new THREE.MeshStandardMaterial({ color: 0xc6cacb, roughness: 0.22, metalness: 0.9 });
  const screw = (r = 0.0034) => { const g = new THREE.Group(); const h = cyl(r, r, 0.0012, satin, 18); h.rotation.x = Math.PI / 2; g.add(h); for (const a of [0, Math.PI / 2]) { const c = rbox(r * 1.3, r * 0.26, 0.0004, 0.0001, blk, 1); c.position.z = 0.0007; c.rotation.z = a + 0.4; g.add(c); } return g; };
  const WS = D.WINDSHIELD, SW = D.SIDE_WINDOWS;
  // sill line under the sliding window, and the inboard edge of the sill: straight in plan, as on the aircraft
  const yTop = (z) => (z < 0.308 ? 0.935 : z < 0.79 ? lerp(0.935, 0.81, (z - 0.308) / 0.482) : 0.81);
  const xEdge = (z) => 0.795 + (z - 0.262) * 0.5;

  for (const s of [-1, 1]) {
    const S = new THREE.Group(); root.add(S);
    const m3 = (x, y, z) => V(s * x, y, z);

    // ------------------------------------------------ moulded side panel: sill, rolled edge, sculpted face
    const Z0 = 0.312, Z1 = 1.03;
    const yLow = (z) => (z < 0.41 ? lerp(0.79, 0.685, clamp((z - 0.292) / 0.118, 0, 1)) : lerp(0.685, 0.632, (z - 0.41) / 0.62));
    const nOut = V(0.894, 0, -0.447);                                        // outboard, square to the face
    const PK = [[0.392, 0.872], [0.352, 0.838], [0.465, 0.738], [0.575, 0.728], [0.60, 0.74], [0.52, 0.842]];   // grab-handle recess
    const face = (z, y) => { const yt = yTop(z) - 0.012;
      let d = 0; const q = polyDist(PK, z, y); if (q > 0) d = Math.min(0.044, q * 1.35);
      // map pocket: the face eases inwards towards a hard ledge
      const zt = clamp((z - 0.53) / 0.06, 0, 1) * clamp((0.995 - z) / 0.02, 0, 1), yb = lerp(0.722, 0.690, (z - 0.55) / 0.45), h = 0.075;
      if (zt > 0 && y < yb + h && y > yb - 0.004) d = Math.max(d, 0.026 * zt * clamp((yb + h - y) / h, 0, 1) * clamp((y - yb + 0.004) / 0.005, 0, 1));
      const x = xEdge(z) + (yt - y) * 0.3; return V(x + nOut.x * d, y, z + nOut.z * d); };
    { const nz = 140, rows = [], nv = 52;
      for (let i = -3; i <= nz + 3; i++) { const u = clamp(i / nz, 0, 1), row = []; const end = i < 0 ? -i : i > nz ? i - nz : 0;
        const zt = lerp(Z0, Z1, u); const yt = yTop(zt); const xh = hullHW(zt, yt), xe = xEdge(zt); const y1 = yt - 0.012;
        row.push(V(xh + 0.02, yt - 0.001, zt), V(xh - 0.004, yt - 0.003, zt), V(xh - 0.016, yt - 0.009, zt), V(xh - 0.024, yt - 0.0105, zt), V(lerp(xh - 0.024, xe + 0.02, 0.5), y1 + 0.0008, zt), V(xe + 0.02, y1, zt));
        for (let k = 1; k <= 6; k++) { const a = k / 6 * 1.28; row.push(V(xe + 0.02 - Math.sin(a) * 0.02, y1 - (1 - Math.cos(a)) * 0.017, zt)); }
        for (let j = 1; j <= nv; j++) { const v = j / nv; const zl = lerp(lerp(Z0, 0.292, v), Z1, u); const yl = yLow(zl); row.push(face(zl, lerp(yTop(zl) - 0.026, yl, v))); }
        const e = row[row.length - 1]; row.push(V(e.x + 0.004, e.y - 0.007, e.z), V(e.x + 0.014, e.y - 0.011, e.z), V(e.x + 0.06, e.y - 0.004, e.z), V(e.x + 0.16, e.y + 0.02, e.z));
        if (end) { const o = [0, 0.004, 0.02, i < 0 ? 0.045 : 0.17][end], zz = [0, 0.004, 0.006, 0.006][end] * (i < 0 ? -1 : 1); row.forEach((p, k) => { if (k > 5) { p.x += nOut.x * o; p.z += nOut.z * o + zz; } else { p.y -= o * 0.6; p.z += zz; } }); }
        row.forEach((p) => { p.x *= s; }); rows.push(row); }
      S.add(grid(rows, paint)); }
    // padded grab handle set diagonally across the recess
    { const a = V(xEdge(0.385) + 0.004, 0.868, 0.382), b = V(xEdge(0.485) + 0.036, 0.746, 0.488); a.addScaledVector(nOut, 0.004); b.addScaledVector(nOut, 0.004); a.x *= s; b.x *= s;
      const y = a.clone().sub(b).normalize(), o = V(-s * nOut.x, 0, -nOut.z), x = y.clone().cross(o).normalize(), z = x.clone().cross(y);
      const hd = rbox(0.044, a.distanceTo(b) + 0.012, 0.034, 0.012, navy, 5); S.add(place(hd, a.clone().lerp(b, 0.5), x, y, z)); }
    // on the sill: satin plate with the demist slot, four screws; folding latch in front of it
    const onSill = (z, k, up = 0) => { const yt = yTop(z); const xh = hullHW(z, yt) - 0.024, xe = xEdge(z) + 0.02; return m3(lerp(xh, xe, k), yt - 0.012 + (1 - k) * 0.0012 + up, z); };
    const sillFrame = (z, k, up) => { const f = onSill(z + 0.04, k).sub(onSill(z - 0.04, k)).normalize(); const c = onSill(z, 1).sub(onSill(z, 0)).normalize(); const n = f.clone().cross(c).normalize(); if (n.y < 0) n.negate(); const g = new THREE.Group(); const x = f, yy = n.clone().cross(x).normalize(); return place(g, onSill(z, k, up), x, yy, n); };
    { const g = sillFrame(0.62, 0.28, 0.002); g.add(rbox(0.21, 0.058, 0.003, 0.006, satin)); const sl = rbox(0.15, 0.013, 0.0014, 0.003, hole, 2); sl.position.set(-0.008, 0.004, 0.0013); g.add(sl); const br = rbox(0.146, 0.003, 0.0022, 0.001, blk, 1); br.position.set(-0.008, 0.004, 0.0014); g.add(br);
      for (const x of [-0.095, 0.095]) for (const y of [-0.021, 0.021]) { const c = screw(); c.position.set(x, y, 0.0019); g.add(c); } S.add(g); }
    { const g = sillFrame(0.545, 0.86, 0.001); g.add(rbox(0.026, 0.05, 0.002, 0.003, satin)); for (const x of [-0.0095, 0.0095]) { const b = rbox(0.003, 0.046, 0.006, 0.0014, chrome); b.position.set(x, 0, 0.004); g.add(b); } for (const y of [-0.019, 0.002, 0.021]) { const b = rbox(0.021, 0.004, 0.005, 0.0015, y === 0.002 ? blk : chrome); b.position.set(0, y, 0.0055); g.add(b); } S.add(g); }

    // ------------------------------------------------ corner post between windshield and sliding window
    const P = (a) => m3(a[0], a[1], a[2]); const A = P(WS.innerBottom), B = P(WS.innerTop), C = P(WS.outerTop), E = P(WS.outerBottom);
    const nIn = E.clone().sub(A).cross(B.clone().sub(A)).normalize(); if (nIn.z < 0) nIn.negate();
    { const F0 = hull(s, SW.w2[0][0], SW.w2[0][1], -0.008), F1 = hull(s, SW.w2[4][0], SW.w2[4][1], -0.008);
      const m0 = E.clone().lerp(F0, 0.5), m1 = C.clone().lerp(F1, 0.5); const ua = m1.clone().sub(m0).normalize();
      const nb = V(s * 0.5, 1.15, 0.92).sub(m0.clone().lerp(m1, 0.4)); nb.addScaledVector(ua, -nb.dot(ua)).normalize();
      const wv = ua.clone().cross(nb).normalize(); if (wv.dot(E.clone().sub(F0)) < 0) wv.negate();
      const HW = 0.043, DP = 0.062, rows = [], T0 = -0.06, T1 = 1.27, n = 74; const ctr = [];
      for (let i = 0; i <= n; i++) { const t = lerp(T0, T1, i / n), tc = clamp(t, 0, 1); const c = m0.clone().lerp(m1, t).addScaledVector(nb, DP - 0.13 * Math.pow(clamp((t - 1.02) / 0.25, 0, 1), 1.6));   // (and turns in behind the header lining)
        ctr.push(c);
        const fl = 1 - ss(t, -0.02, 0.2), fr = HW + 0.05 * fl * fl, fd = -0.03 * fl * fl;          // foot flares aft onto the sill
        const top = 0.03 * ss(t, 0.90, 1.10);                                                    // and widens a little into the header
        const at = (w, d) => c.clone().addScaledVector(wv, w).addScaledVector(nb, d);
        const L = E.clone().lerp(C, tc).addScaledVector(nIn, 0.004), R = F0.clone().lerp(F1, tc); { const x = t < 0 ? t * 0.6 : t > 1 ? (t - 1) * 0.65 : 0; L.addScaledVector(ua, x); R.addScaledVector(ua, x); }
        const row = [L, L.clone().lerp(at(HW, -0.022), 0.55), at(HW + 0.002, -0.024), at(HW, -0.010), at(HW - 0.0012, -0.0045), at(HW - 0.0045, -0.0012), at(HW - 0.010, 0), at(0, 0.0004), at(-fr * 0.45, fd * 0.2), at(-fr + 0.012 - top, fd * 0.8), at(-fr + 0.0055 - top, fd - 0.0014), at(-fr + 0.0014 - top, fd - 0.0055), at(-fr - top, fd - 0.012), at(-fr - 0.002 - top, fd - 0.024).lerp(R, 0.15), R.clone().lerp(at(-fr, fd - 0.02), 0.3), R];
        { const sink = 0.09 * (1 - ss(t, -0.03, 0.045)); for (let k = 7; k < 16; k++) { const p = row[k]; p.y -= sink * Math.min(1, (k - 6) / 5) * (t < 0 && k < 10 ? 0 : 1); if (t < 0.3) p.x = s * Math.min(Math.abs(p.x), hullHW(p.z, p.y) - 0.002); } }
        rows.push(row); }
      S.add(grid(rows, paint));
      // dark step along the windshield side
      S.add(grid(rows.slice(0, 61).map((r) => [r[0].clone().addScaledVector(nb, 0.002), r[1].clone().addScaledVector(nb, 0.002), r[2].clone().addScaledVector(wv, 0.0012)]), navyDk));
      // sliding-window seal
      S.add(grid(rows.filter((_, i) => i > 8 && i < 60).map((r) => { const q = r[15]; return [q.clone(), q.clone().addScaledVector(wv, -0.008).addScaledVector(nb, 0.003), q.clone().addScaledVector(wv, -0.012).addScaledVector(nb, -0.01)]; }), seal));
      const cAt = (t, w = 0, d = 0) => m0.clone().lerp(m1, t).addScaledVector(nb, DP + d).addScaledVector(wv, w); const xa = ua.clone().cross(nb).normalize();
      // recessed reading-light control plate: knurled dimmer with its arc, sensor, ON / OFF switch
      { const g = place(new THREE.Group(), cAt(0.8, 0, 0.0008), xa, ua, nb); S.add(g);
        g.add(rbox(0.052, 0.142, 0.0026, 0.013, paint)); const w = rbox(0.045, 0.134, 0.002, 0.011, paintDk); w.position.z = 0.0006; g.add(w); const f = rbox(0.040, 0.129, 0.002, 0.009, navyDk); f.position.z = 0.0009; g.add(f);
        const kn = cyl(0.0085, 0.0092, 0.012, blk, 28); kn.rotation.x = Math.PI / 2; kn.position.set(0, 0.026, 0.0075); g.add(kn); for (let i = 0; i < 20; i++) { const a = i / 20 * Math.PI * 2; const r = rbox(0.0012, 0.002, 0.011, 0.0004, blk, 1); r.position.set(Math.cos(a) * 0.0092, 0.026 + Math.sin(a) * 0.0092, 0.0075); r.rotation.z = a; g.add(r); }
        const cap = cyl(0.0062, 0.0062, 0.0006, satin, 24); cap.rotation.x = Math.PI / 2; cap.position.set(0, 0.026, 0.0138); g.add(cap);
        const wh = new THREE.MeshStandardMaterial({ color: 0xdfe3e4, roughness: 0.6 }); const arc = new THREE.Mesh(new THREE.RingGeometry(0.0145, 0.0162, 28, 1, 0.6, 1.9), wh); arc.position.set(0, 0.026, 0.0022); g.add(arc);
        const sn = cyl(0.0032, 0.0032, 0.001, hole, 20); sn.rotation.x = Math.PI / 2; sn.position.set(0, -0.004, 0.0022); g.add(sn);
        const sb = rbox(0.012, 0.02, 0.003, 0.0015, blk); sb.position.set(0, -0.036, 0.003); g.add(sb); const rk = rbox(0.0085, 0.0165, 0.004, 0.001, blk); rk.position.set(0, -0.036, 0.004); rk.rotation.x = 0.16; g.add(rk);
        for (const [tx, y] of [['ON', -0.0215], ['OFF', -0.0505]]) { const l = refs.atlas.mesh(tx, 0.0042, { px: 32, weight: 600, color: '#dfe3e4' }, 0.014); l.position.set(0, y, 0.0024); g.add(l); }
        for (const y of [-0.058, 0.058]) { const c = screw(0.0026); c.position.set(0, y, 0.0024); g.add(c); } }
      { const b = cyl(0.0068, 0.0072, 0.003, paint, 28); b.rotation.x = Math.PI / 2; const g = place(new THREE.Group(), cAt(0.5, 0, 0.0012), xa, ua, nb); g.add(b); S.add(g); }
      { const g = place(new THREE.Group(), cAt(0.03, 0.012, 0.0003), xa, ua, nb); const r = new THREE.Mesh(new THREE.RingGeometry(0.0085, 0.0125, 28), paintDk); r.position.z = 0.0006; g.add(r); const h = new THREE.Mesh(new THREE.CircleGeometry(0.0088, 28), hole); h.position.z = 0.0008; g.add(h); const k = cyl(0.002, 0.002, 0.013, chrome, 12); k.position.z = 0.0015; g.add(k); S.add(g); }
    }

    // ------------------------------------------------ window surrounds: one splayed reveal with rounded corners each
    const FI = 0.045;
    const surround = (poly, r, closed, wid, mat = paint) => {
      const [Q, N] = rounded(poly, r, closed);
      const PROF = [[-0.004, -0.02], [-0.004, 0.004], [-0.001, 0.007], [0.002, 0.009], [0.012, FI - 0.012], [0.0145, FI - 0.005], [0.018, FI - 0.0015], [0.024, FI]];
      const rows = Q.map(([z, y], i) => { const [nz, ny] = N[i]; const W = wid(nz, ny); const pr = PROF.concat([[W * 0.6, FI], [W - 0.009, FI], [W - 0.004, FI - 0.0014], [W - 0.001, FI - 0.0055], [W, FI - 0.014], [W + 0.004, -0.01]]);
        return pr.map(([o, d]) => hull(s, z + nz * o, y + ny * o, d)); });
      S.add(grid(rows, mat));
      S.add(grid(Q.map(([z, y], i) => { const [nz, ny] = N[i]; return [[-0.011, -0.004], [-0.0105, 0.0045], [-0.006, 0.0075], [0.001, 0.0085]].map(([o, d]) => hull(s, z + nz * o, y + ny * o, d)); }), seal)); };
    surround([[0.592, 1.3595], [0.965, 1.352], [0.965, 0.76]], 0.055, false, (nz) => lerp(0.055, 0.0435, nz * nz));
    surround(SW.w3, 0.05, true, (nz, ny) => 0.06 - 0.0165 * (nz < 0 ? nz * nz : 0) + 0.012 * (ny < 0 ? ny * ny : 0));
    const nWall = (z, y) => { const a = hull(1, z, y - 0.03), b = hull(1, z, y + 0.03), c = hull(1, z - 0.03, y), d = hull(1, z + 0.03, y); const n = b.sub(a).cross(d.sub(c)).normalize(); if (n.x > 0) n.negate(); n.x *= s; return n; };
    const onWall = (o, z, y, inset, dir = [1, 0]) => { const n = nWall(z, y); const t = V(0, dir[1], dir[0]); t.addScaledVector(n, -t.dot(n)).normalize(); return place(o, hull(s, z, y, inset), t.clone().cross(n), t, n); };   // local y runs along dir
    { const g = new THREE.Group(); g.add(rbox(0.048, 0.098, 0.004, 0.023, paintDk, 4)); const c = rbox(0.043, 0.093, 0.007, 0.0205, blk, 4); c.position.z = 0.001; g.add(c); const d = cyl(0.0035, 0.0035, 0.001, hole, 16); d.rotation.x = Math.PI / 2; d.position.set(0, -0.012, 0.005); g.add(d); S.add(onWall(g, 1.02, 1.17, FI + 0.001, [0, 1])); }   // oval cover on the rear post
    { const sl = rbox(0.012, 0.12, 0.003, 0.005, hole); S.add(onWall(sl, 0.8, 1.381, FI + 0.0002)); }                                                  // demist slot in the header
    { const g = new THREE.Group(); const b = rbox(0.018, 0.06, 0.007, 0.004, satin); g.add(b); const c = rbox(0.01, 0.045, 0.004, 0.002, blk); c.position.z = 0.003; g.add(c); S.add(onWall(g, 1.31, 0.778, FI + 0.002)); }   // latch under the fixed window
    for (const [z, y] of [[1.03, 0.88], [1.01, 1.33], [1.61, 0.92], [1.612, 1.17]]) S.add(onWall(screw(), z, y, FI + 0.0008));
    // sliding-window operating handle, folded against the rear post
    { const g = new THREE.Group(); const pl = rbox(0.03, 0.075, 0.006, 0.006, navyDk); g.add(pl); const pv = cyl(0.011, 0.012, 0.016, blk, 24); pv.rotation.x = Math.PI / 2; pv.position.set(0, 0.02, 0.01); g.add(pv);
      const ar = rbox(0.016, 0.1, 0.011, 0.005, blk, 4); ar.position.set(0, -0.028, 0.02); g.add(ar); const gr = rbox(0.022, 0.03, 0.017, 0.007, blk, 4); gr.position.set(0, -0.073, 0.021); g.add(gr); S.add(onWall(g, 1.0, 0.965, FI + 0.002, [0, 1])); }

    // ------------------------------------------------ padded leather band over the windows
    { const rows = []; for (let i = 0; i <= 60; i++) { const z = lerp(0.655, 1.72, i / 60); const row = []; for (let k = 0; k <= 12; k++) { const a = k / 12; row.push(hull(s, z, lerp(1.428, 1.535, a), 0.004 + 0.034 * Math.pow(Math.sin(Math.PI * clamp(a, 0.02, 0.98)), 0.45))); } rows.push(row); } S.add(grid(rows, navy));
      for (const z of [0.98, 1.36]) { const g = rbox(0.002, 0.104, 0.002, 0.0008, hole, 1); S.add(onWall(g, z, 1.482, 0.0385, [0, 1])); } }

    // ------------------------------------------------ dark filler between glareshield end, main panel and side panel
    { const a = [m3(0.72, 0.915, 0.285), m3(0.80, 0.915, 0.285), m3(0.835, 0.86, 0.306), m3(0.86, 0.79, 0.292), m3(0.88, 0.745, 0.33), m3(0.93, 0.688, 0.405)];
      const b = [m3(0.70, 0.90, 0.06), m3(0.795, 0.872, 0.036), m3(0.812, 0.85, 0.046), m3(0.855, 0.79, 0.11), m3(0.90, 0.735, 0.19), m3(0.965, 0.675, 0.31)];
      const rows = []; const n = 24; const cu = (q) => { const c = new THREE.CatmullRomCurve3(q, false, 'catmullrom', 0.2); return c.getPoints(n); }; const ca = cu(a), cb = cu(b); for (let i = 0; i <= n; i++) rows.push([0, 0.2, 0.5, 0.8, 1].map((k) => ca[i].clone().lerp(cb[i], k)));
      S.add(grid(rows, navy)); }

    // ------------------------------------------------ loudspeaker panel, standing on the console beside the main panel
    { const Pn = D.PANEL, tn = Math.tan(THREE.MathUtils.degToRad(Pn.tiltDeg)); const yt = (y) => Pn.faceZ - (y - Pn.baseY) * tn; const y0 = 0.528, y1 = 0.862;
      const a = m3(Pn.halfWidth, y0, yt(y0)), b = m3(Pn.halfWidth, y1, yt(y1)), c = m3(1.12, y0, 0.492);
      const x = c.clone().sub(a).normalize(), up = b.clone().sub(a).normalize(); let z = x.clone().cross(up).normalize(); if (z.z < 0) z.negate(); const y = z.clone().cross(x).normalize(); if (y.y < 0) y.negate(); const xx = y.clone().cross(z).normalize(); const k = Math.sign(xx.dot(x));   // k: which way local x runs outboard
      const g = place(new THREE.Group(), a, xx, y, z); S.add(g); const w = a.distanceTo(c), h = b.clone().sub(a).dot(y), lean = b.clone().sub(a).dot(xx) * k;
      const sh = new THREE.Shape([[0, 0], [w, 0], [w, 0.15], [0.12, h * 0.93], [lean + 0.03, h], [lean, h]].map(([px, py]) => new THREE.Vector2(k * px, py)));
      const pl = new THREE.Mesh(new THREE.ExtrudeGeometry(sh, { depth: 0.012, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelOffset: -0.004, bevelSegments: 4 }), paint); pl.position.z = -0.016; pl.castShadow = pl.receiveShadow = true; g.add(pl);
      const oct = (r, mat, zz) => { const o = new THREE.Mesh(new THREE.CircleGeometry(r, 8).rotateZ(Math.PI / 8), mat); o.position.z = zz; return o; };
      const sp = new THREE.Group(); sp.position.set(k * 0.115, 0.09, 0); g.add(sp); const rim = new THREE.Mesh(new THREE.TorusGeometry(0.0505, 0.0035, 8, 8).rotateZ(Math.PI / 8), paintDk); rim.position.z = 0.0002; sp.add(rim); sp.add(oct(0.049, speakerMesh(), 0.0008));
      for (const [px, py] of [[0.03, 0.03], [0.21, 0.03], [0.045, 0.175]]) { const c2 = screw(0.0042); c2.position.set(k * px, py, 0.0006); g.add(c2); }
      // eyeball air outlet
      const v = new THREE.Group(); v.position.set(k * 0.075, 0.222, 0); g.add(v); const ring = new THREE.Mesh(new THREE.TorusGeometry(0.0265, 0.0045, 12, 40), blk); v.add(ring); const well = new THREE.Mesh(new THREE.CircleGeometry(0.026, 36), hole); well.position.z = 0.0006; v.add(well);
      const ball = new THREE.Mesh(new THREE.SphereGeometry(0.019, 28, 18), blk); ball.scale.z = 0.55; ball.position.z = 0.0005; ball.castShadow = true; v.add(ball); const noz = new THREE.Mesh(new THREE.TorusGeometry(0.0085, 0.0014, 8, 28), paintDk); noz.position.set(k * -0.004, 0.003, 0.0098); v.add(noz); const nh = new THREE.Mesh(new THREE.CircleGeometry(0.0085, 24), hole); nh.position.copy(noz.position); v.add(nh); }

    // ------------------------------------------------ side console: a padded block with soft edges on a recessed base
    const TOP = 0.532, PAD = 0.085;
    { const xo = 1.36; const plan = [[0.742, 0.10], [xo, 0.10], [xo, 0.80], [0.815, 0.80], [0.742, 0.655]];
      const ext = (pl, y0, h, r, mat, seg = 5) => { const sh = new THREE.Shape(); const n = pl.length; const q = pl.map(([x, z]) => [s * x, -z]);
        for (let i = 0; i < n; i++) { const p = q[i], a = q[(i - 1 + n) % n], b = q[(i + 1) % n]; const rr = 0.018; const da = Math.hypot(a[0] - p[0], a[1] - p[1]), db = Math.hypot(b[0] - p[0], b[1] - p[1]); const p0 = [p[0] + (a[0] - p[0]) / da * rr, p[1] + (a[1] - p[1]) / da * rr], p1 = [p[0] + (b[0] - p[0]) / db * rr, p[1] + (b[1] - p[1]) / db * rr]; if (i) sh.lineTo(...p0); else sh.moveTo(...p0); sh.quadraticCurveTo(p[0], p[1], ...p1); } sh.closePath();
        const g = new THREE.ExtrudeGeometry(sh, { depth: h - 2 * r, bevelEnabled: true, bevelThickness: r, bevelSize: r, bevelOffset: -r, bevelSegments: seg, curveSegments: 6 }).rotateX(-Math.PI / 2); const m = new THREE.Mesh(g, mat); m.position.y = y0 + r; m.castShadow = m.receiveShadow = true; S.add(m); return m; };
      ext(plan, TOP - PAD, PAD, 0.014, navy);
      const base = plan.map(([x, z]) => [x > 1.3 ? x : x + 0.022, z > 0.7 ? z - 0.02 : z]); ext(base, 0, TOP - PAD + 0.004, 0.003, navyDk, 2);
      // stitched seam near the inner edge of the lid, end seams, small folding ring
      const st = (x0, z0, x1, z1) => { const l = Math.hypot(x1 - x0, z1 - z0); const g = rbox(0.0016, 0.0012, l, 0.0005, hole, 1); g.position.set(s * (x0 + x1) / 2, TOP + 0.0001, (z0 + z1) / 2); g.rotation.y = s * Math.atan2(x1 - x0, z1 - z0); S.add(g); };
      st(0.775, 0.16, 0.775, 0.645); st(0.775, 0.645, 0.84, 0.775); st(0.775, 0.645, 1.25, 0.645);
      { const rg = new THREE.Mesh(new THREE.TorusGeometry(0.0125, 0.0014, 8, 24), satin); rg.rotation.y = Math.PI / 2; rg.position.set(s * 0.7405, TOP - 0.05, 0.42); S.add(rg); const pl = rbox(0.003, 0.012, 0.022, 0.001, blk); pl.position.set(s * 0.7415, TOP - 0.036, 0.42); S.add(pl); }
      // base: vertical panel joints and the round access hole low in the footwell
      for (const z of [0.24, 0.56]) { const j = rbox(0.0015, 0.4, 0.002, 0.0005, hole, 1); j.position.set(s * 0.7638, 0.23, z); S.add(j); }
      { const h = new THREE.Mesh(new THREE.CircleGeometry(0.036, 36), hole); h.rotation.y = -s * Math.PI / 2; h.position.set(s * 0.7632, 0.27, 0.40); S.add(h); const r = new THREE.Mesh(new THREE.TorusGeometry(0.037, 0.0028, 10, 40), navyDk); r.rotation.y = Math.PI / 2; r.position.copy(h.position); S.add(r); } }
    // the skin below the windows keeps the sun out (seen by the shadows only)
    { const rows = []; for (let i = 0; i <= 44; i++) { const z = lerp(-0.4, 2.05, i / 44); const top = Math.min(yTop(z), 0.905) - 0.012; rows.push([0, 0.2, 0.4, 0.6, 0.75, 1].map((k) => hull(s, z, k * top, -0.03))); } const m = grid(rows, new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: THREE.DoubleSide })); m.receiveShadow = false; m.renderOrder = -5; S.add(m); }
    // pale lining on the wall behind the console, under the side panel
    { const rows = []; for (let i = 0; i <= 30; i++) { const z = lerp(0.12, 0.86, i / 30); rows.push([0.53, 0.6, 0.67, 0.74].map((y) => hull(s, z, y, 0.022))); } S.add(grid(rows, paint)); }
    // sidestick straight on the console top, tiller outboard and a little behind it
    const st = makeSidestick(M, s); st.position.set(s * D.SIDESTICK.x, TOP, D.SIDESTICK.z); S.add(st); refs[s < 0 ? 'sidestickCpt' : 'sidestickFo'] = st;
    const ti = makeTiller(M); ti.position.set(s * 1.03, TOP, 0.55); S.add(ti); refs[s < 0 ? 'tillerCpt' : 'tillerFo'] = ti;
    // smoke-hood style dish and pen tray on the outboard top, as fitted
    { const tr = rbox(0.05, 0.003, 0.15, 0.008, navyDk); tr.position.set(s * 1.14, TOP + 0.0006, 0.36); S.add(tr); const dn = rbox(0.042, 0.002, 0.142, 0.006, hole); dn.position.set(s * 1.14, TOP + 0.0016, 0.36); S.add(dn); }

    // ------------------------------------------------ stowage beside and behind the seat
    { const xi = 0.90, z0 = 0.815, z1 = 1.70, H = 0.47; const xo = (z) => hullHW(z, 0.4) + 0.03; const W = xo(1.1) - xi;
      const box = (x0, x1, y0, y1, za, zb, mat, r = 0.006) => { const m = rbox(x1 - x0, y1 - y0, zb - za, r, mat); m.position.set(s * (x0 + x1) / 2, (y0 + y1) / 2, (za + zb) / 2); S.add(m); return m; };
      // oxygen-mask stowage: lid with two flaps and a red strip
      box(xi, xi + W, 0, H, z0, 1.13, navyDk, 0.012); box(xi + 0.008, xi + W, H - 0.002, H + 0.012, z0 + 0.008, 1.122, navy, 0.006);
      box(xi + 0.05, xi + 0.053 + 0.16, H + 0.0105, H + 0.0135, 0.87, 1.06, navyDk, 0.004); box(xi + 0.13, xi + 0.1315, H + 0.0125, H + 0.0145, 0.875, 1.055, hole, 0.0004); { const f = box(xi + 0.075, xi + 0.19, H + 0.013, H + 0.0145, 0.955, 0.972, new THREE.MeshStandardMaterial({ color: 0x9a261f, roughness: 0.5 }), 0.0006); f.userData.k = 1; const l = refs.atlas.mesh('OXY MASK', 0.009, { px: 32, weight: 600, color: '#f2efe8' }, 0.09); l.rotation.set(-Math.PI / 2, 0, s < 0 ? Math.PI / 2 : -Math.PI / 2); l.rotation.set(-Math.PI / 2, 0, 0); l.position.set(s * (xi + 0.1325), H + 0.0149, 0.9635); S.add(l); }
      // open bin with a cup holder
      const by = 0.30; box(xi, xi + W, 0, by, 1.13, 1.46, navyDk); box(xi, xi + 0.014, by - 0.01, H + 0.008, 1.13, 1.46, navy, 0.005); box(xi, xi + W, by - 0.01, H + 0.008, 1.446, 1.46, navy, 0.005); box(xi + W - 0.03, xi + W, by - 0.01, H + 0.008, 1.13, 1.46, navy, 0.005);
      { const r = new THREE.Mesh(new THREE.TorusGeometry(0.041, 0.0035, 10, 40), satin); r.rotation.x = Math.PI / 2; r.position.set(s * (xi + 0.062), H - 0.02, 1.19); S.add(r); const c = new THREE.Mesh(new THREE.CylinderGeometry(0.0385, 0.036, 0.08, 32, 1, true), blk); c.material = c.material.clone(); c.material.side = THREE.DoubleSide; c.position.set(s * (xi + 0.062), H - 0.06, 1.19); S.add(c); }
      box(xi, xi + W, 0, H, 1.46, z1, navyDk, 0.01); box(xi + 0.006, xi + W, H - 0.002, H + 0.01, 1.466, z1 - 0.006, navy, 0.005);
      // inboard faces: door with a flush latch, two mesh vents, joints
      const fx = xi - 0.001; box(fx - 0.002, fx + 0.004, 0.05, 0.40, 0.86, 1.10, navy, 0.002); { const l = rbox(0.005, 0.014, 0.034, 0.002, satin); l.position.set(s * (fx - 0.004), 0.33, 1.06); S.add(l); const c = cyl(0.005, 0.005, 0.004, blk, 18); c.rotation.z = Math.PI / 2; c.position.set(s * (fx - 0.007), 0.33, 1.052); S.add(c); }
      for (const y of [0.10, 0.20]) { const v = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.08), speakerMesh(2.4, 1)); v.rotation.y = -s * Math.PI / 2; v.position.set(s * (fx - 0.0012), y, 1.295); S.add(v); const fr = box(fx - 0.001, fx + 0.004, y - 0.046, y + 0.046, 1.189, 1.401, navy, 0.002); fr.position.x += s * 0.0008; }
    }
    // ------------------------------------------------ rudder pedals and their adjustment unit
{ const bk = rbox(1.0, 0.66, 0.01, 0.002, navyDk); bk.position.set(s * 0.5, 0.33, -0.275); S.add(bk); }
    { const F = new THREE.Group(); F.position.set(s * D.SEAT_X, 0, 0); S.add(F); const cast = addGrain(new THREE.MeshStandardMaterial({ color: 0x23262c, roughness: 0.5 }), 'paint'); const rubberM = addGrain(new THREE.MeshStandardMaterial({ color: 0x4a515c, roughness: 0.7 }), 'rubber');
      // ribbed plate: real ridges running across, lying in x-y, facing +z
      const ribbed = (w, h, n) => { const sh = new THREE.Shape(); const st = h / n; sh.moveTo(-0.004, -h / 2); for (let i = 0; i < n; i++) { const y = -h / 2 + i * st; sh.lineTo(0, y + st * 0.12); sh.lineTo(0.0019, y + st * 0.3); sh.lineTo(0.0019, y + st * 0.68); sh.lineTo(0, y + st * 0.86); } sh.lineTo(-0.004, h / 2); sh.closePath(); const g = new THREE.ExtrudeGeometry(sh, { depth: w, bevelEnabled: false }).translate(0, 0, -w / 2).rotateY(-Math.PI / 2); const m = new THREE.Mesh(g, rubberM); m.castShadow = m.receiveShadow = true; return m; };
      for (const q of [-1, 1]) {
        const P2 = new THREE.Group(); P2.position.set(q * 0.146, 0.215, 0.0); P2.rotation.x = -0.52; F.add(P2);     // pedal: a dished, rimmed plate with a ribbed tread
        P2.add(rbox(0.102, 0.25, 0.014, 0.022, cast)); const rm = rbox(0.092, 0.24, 0.003, 0.018, rubberM); rm.position.z = 0.0062; P2.add(rm); const rb = ribbed(0.078, 0.205, 30); rb.position.z = 0.0092; P2.add(rb);
        for (const [x, y] of [[-0.034, 0.108], [0.034, 0.108], [-0.034, -0.108], [0.034, -0.108]]) { const c = screw(0.0032); c.position.set(x, y, 0.0082); P2.add(c); }
        const arm = rbox(0.03, 0.2, 0.026, 0.008, cast); arm.position.set(q * 0.146, 0.36, -0.085); arm.rotation.x = 0.35; F.add(arm); const hinge = cyl(0.014, 0.014, 0.07, satin, 24); hinge.rotation.z = Math.PI / 2; hinge.position.set(q * 0.146, 0.262, -0.045); F.add(hinge);
        const R = new THREE.Group(); R.position.set(q * 0.047, 0.135, 0.085); R.rotation.x = -0.92; F.add(R);            // foot rest running down towards the seat
        R.add(rbox(0.066, 0.29, 0.014, 0.008, cast)); const rr = ribbed(0.054, 0.225, 34); rr.position.set(0, 0.018, 0.0085); R.add(rr); const kick = rbox(0.06, 0.04, 0.003, 0.004, satin); kick.position.set(0, -0.12, 0.0078); R.add(kick); for (const x of [-0.022, 0.022]) { const c = screw(0.003); c.position.set(x, -0.12, 0.0098); R.add(c); } }
      // cast housing: broad shoulders narrowing to the adjuster, a centre web between the rests
      { const sh = new THREE.Shape([[-0.088, 0.0], [0.088, 0.0], [0.088, 0.05], [0.04, 0.15], [0.03, 0.185], [-0.03, 0.185], [-0.04, 0.15], [-0.088, 0.05]].map((v) => new THREE.Vector2(...v))); const m = new THREE.Mesh(new THREE.ExtrudeGeometry(sh, { depth: 0.05, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.008, bevelOffset: -0.008, bevelSegments: 4 }), cast); m.castShadow = m.receiveShadow = true; const H = new THREE.Group(); H.position.set(0, 0.205, -0.055); H.rotation.x = -0.62; H.add(m); F.add(H);
        for (const [x, y] of [[-0.066, 0.028], [0.066, 0.028], [-0.028, 0.105], [0.028, 0.105]]) { const c = screw(0.0036); c.position.set(x, y, 0.0586); H.add(c); }
        const web = rbox(0.022, 0.3, 0.026, 0.006, cast); web.position.set(0, 0.13, 0.08); web.rotation.x = -0.92; F.add(web); const base = rbox(0.2, 0.05, 0.14, 0.012, cast); base.position.set(0, 0.025, 0.12); F.add(base);
        const dk = cyl(0.036, 0.038, 0.008, blk, 40); dk.rotation.x = Math.PI / 2; dk.position.set(0, 0.145, 0.061); H.add(dk);     // PULL TO ADJUST handle on its disc
        const stem = rbox(0.019, 0.078, 0.009, 0.004, blk); stem.position.set(0, 0.15, 0.07); H.add(stem); const bar = rbox(0.074, 0.024, 0.011, 0.005, blk); bar.position.set(0, 0.197, 0.071); H.add(bar);
        for (const [tx, y, sz] of [['PULL', 0.2015, 0.0068], ['TO ADJUST', 0.1935, 0.0052], ...'PEDALS'.split('').map((c, i) => [c, 0.178 - i * 0.0098, 0.0072])]) { const l = refs.atlas.mesh(tx, sz, { px: 32, weight: 600, color: '#dfe3e4' }, 0.06); l.position.set(0, y, y > 0.185 ? 0.0772 : 0.0752); H.add(l); }
        const wn = rbox(0.02, 0.026, 0.003, 0.003, satin); wn.position.set(0, 0.075, 0.059); H.add(wn); const w2 = rbox(0.012, 0.016, 0.003, 0.0015, new THREE.MeshStandardMaterial({ color: 0xd9dbd6, roughness: 0.5 })); w2.position.set(0, 0.075, 0.0602); H.add(w2); const dg = refs.atlas.mesh('12', 0.009, { px: 32, weight: 600, color: '#15181a' }, 0.012); dg.position.set(0, 0.075, 0.0622); H.add(dg); } }
    // ------------------------------------------------ headset recess in the ceiling lining above the rear window
    { const g = new THREE.Group(); g.add(rbox(0.115, 0.25, 0.006, 0.02, paint, 4)); const h = rbox(0.098, 0.232, 0.007, 0.014, hole, 4); h.position.z = 0.0004; g.add(h); const hs = headsetFlat(blk); hs.position.set(0, 0, 0.012); g.add(hs); S.add(onWall(g, 1.27, 1.625, 0.006)); }
  }
  return root;
}

let _mesh = null;
function speakerMesh(rx = 1, ry = 1) {   // black perforated grille
  if (!_mesh) { const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d'); g.fillStyle = '#23262b'; g.fillRect(0, 0, 256, 256); const d = 256 / 20; for (let j = 0; j < 24; j++) for (let i = -1; i < 21; i++) { const x = (i + (j % 2) * 0.5 + 0.5) * d, y = (j + 0.5) * d * 0.866; const q = g.createRadialGradient(x, y, 1, x, y, d * 0.42); q.addColorStop(0, '#020203'); q.addColorStop(0.75, '#050607'); q.addColorStop(1, '#3a3f46'); g.fillStyle = q; g.beginPath(); g.arc(x, y, d * 0.4, 0, 7); g.fill(); } _mesh = new THREE.CanvasTexture(c); _mesh.colorSpace = THREE.SRGBColorSpace; _mesh.anisotropy = 8; _mesh.wrapS = _mesh.wrapT = THREE.RepeatWrapping; }
  const t = rx === 1 && ry === 1 ? _mesh : _mesh.clone(); if (t !== _mesh) t.repeat.set(rx, ry); return new THREE.MeshStandardMaterial({ map: t, roughness: 0.55 });
}
function headsetFlat(blk) {
  const g = new THREE.Group(); const b = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.005, 10, 32, Math.PI), blk); b.rotation.z = Math.PI / 2; g.add(b);
  for (const y of [-0.05, 0.05]) { const c = cyl(0.026, 0.026, 0.022, blk, 28); c.rotation.x = Math.PI / 2; c.position.set(0.012, y, 0.004); g.add(c); }
  const w = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([V(0.03, 0.05, 0), V(0.03, 0.09, 0.004), V(-0.02, 0.1, 0.002), V(-0.034, 0.06, 0.004), V(-0.03, -0.08, 0.002)]), 32, 0.002, 6), blk); g.add(w); return g;
}
