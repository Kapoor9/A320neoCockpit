// The passenger terminals at JFK and Changi (outlines: apt/terminals.js, grown from the airport's own gates), built the
// way real concourses are: a ramp level of concrete with baggage halls and roller doors, the gate lounge above it behind
// a curtain wall of glass (lit at night, seats and people as shadows), a white metal fascia under an overhanging roof,
// the high check-in halls set back on top, roofs full of air-conditioning units, car parks and the control tower on the
// land side. Every contact gate has its jet bridge with its number on the rotunda: docked while an aircraft is parked,
// pulled back while the stand is empty; your own bridge gets the fixed corridor that joins it to the building.
import * as THREE from 'three';
import { TERMINALS } from './apt/terminals.js';
import { STANDS, OWN_STAND, APT, TERMINAL, onAirport } from './airport.js';
import { worldMaterial } from './shade.js';
import { buildStation } from './station.js';
import { STATION } from './apt/jfk-station.js';

let T = null; const H0 = 11.4, H1 = 20.5;   // m: roof of the gate level, roof of the halls
export let POLYS = [], LAND = null, OURS = null, TOWER_AT = null;
let LAND_CCW = false, ROT = 0.52, TOWER_H = 78;
const polysOf = () => T ? T.polys.map(([lv, f]) => { const p = []; for (let i = 0; i < f.length; i += 2) p.push([f[i], f[i + 1]]);
  let a = 0; p.forEach((q, i) => { const r = p[(i + 1) % p.length]; a += q[0] * r[1] - r[0] * q[1]; }); if (a < 0) p.reverse(); return { lv, p }; }) : [];   // counter-clockwise seen from above
const inside = (p, x, y) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > y) !== (p[j][1] > y) && x < ((p[j][0] - p[i][0]) * (y - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) c = !c; return c; };
export const inTerminal = (e, n) => POLYS.some((P) => !P.lv && inside(P.p, e, n));
// how far ahead (m) along direction d the terminal's wall is
function wallAhead(o, d, max = 90) { let best = max; for (const P of POLYS) if (!P.lv) P.p.forEach((a, i) => { const b = P.p[(i + 1) % P.p.length], ex = b[0] - a[0], ey = b[1] - a[1], k = d[0] * ey - d[1] * ex; if (Math.abs(k) < 1e-6) return;
  const t = ((a[0] - o[0]) * ey - (a[1] - o[1]) * ex) / k, u = ((a[0] - o[0]) * d[1] - (a[1] - o[1]) * d[0]) / k; if (t > 0 && t < best && u >= 0 && u <= 1) best = t; }); return best; }
// the land side (between the terminals), and the whole terminal area: there the photo scenery's half-melted buildings and
// aircraft are cut away and these stand instead (photo.js, airfieldMask.js)
const pairs = (f) => { const p = []; for (let i = 0; i < f.length; i += 2) p.push([f[i], f[i + 1]]); return p; };
onAirport(() => {
  T = TERMINAL || TERMINALS[APT] || null; POLYS = polysOf(); LAND = T?.land?.length > 5 ? pairs(T.land) : null;
  OURS = T ? { polys: [...(LAND ? [LAND] : []), ...POLYS.filter((P) => !P.lv).map((P) => P.p)], stands: STANDS.filter((s) => s.bridge) } : null;
  TOWER_H = APT === 'KJFK' ? 97 : 78; ROT = APT === 'KJFK' ? 0.52 : APT === 'WSSS' ? -1.16 : T?.parks?.[0]?.[5] ?? 0; TOWER_AT = T?.tower ? [...T.tower, TOWER_H + 4] : null;   // where the tower camera sits
  LAND_CCW = !!LAND && LAND.reduce((s, q, i) => { const r = LAND[(i + 1) % LAND.length]; return s + q[0] * r[1] - r[0] * q[1]; }, 0) > 0;
});
const hash = (a, b) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };

// ------------------------------------------------------------------ walls and roofs
function wallGeometry() {
  const pos = [], nor = [], at = [], quad = (a, b, y0, y1, n, u0, u1, k) => { const v = [[a[0], y0, -a[1], u0], [b[0], y0, -b[1], u1], [b[0], y1, -b[1], u1], [a[0], y0, -a[1], u0], [b[0], y1, -b[1], u1], [a[0], y1, -a[1], u0]]; for (const q of v) { pos.push(q[0], q[1], q[2]); nor.push(...n); at.push(q[3], k); } };
  const flat = (p, y, k, up) => { const tri = THREE.ShapeUtils.triangulateShape(p.map((q) => new THREE.Vector2(...q)), []); for (const t of tri) for (const i of up ? t : [t[0], t[2], t[1]]) { pos.push(p[i][0], y, -p[i][1]); nor.push(0, up ? 1 : -1, 0); at.push(0, k); } };
  for (const { lv, p } of POLYS) {
    const N = p.length, y0 = lv ? H0 - 0.2 : 0, y1 = lv ? H1 : H0; let u = hash(p[0][0], p[0][1]) * 40;
    const en = p.map((a, i) => { const b = p[(i + 1) % N], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[1] - a[1]) / l, -(b[0] - a[0]) / l]; });   // outward
    const out = p.map((a, i) => { const m = en[(i + N - 1) % N], n = en[i], x = m[0] + n[0], y = m[1] + n[1], q = Math.max(0.5, (x * x + y * y) / 2), w = 1.3 / q; return [a[0] + x * w, a[1] + y * w]; });   // the roof's edge
    p.forEach((a, i) => { const b = p[(i + 1) % N], l = Math.hypot(b[0] - a[0], b[1] - a[1]), n = [en[i][0], 0, -en[i][1]]; quad(a, b, y0, y1, n, u, u + l, lv); quad(out[i], out[(i + 1) % N], y1 - 0.45, y1 + 0.55, n, u, u + l, 2); u += l; });
    flat(out, y1 + 0.55, 3, true);
    p.forEach((a, i) => { const j = (i + 1) % N, V = [a, p[j], out[j], a, out[j], out[i]]; for (const q of V) { pos.push(q[0], y1 - 0.45, -q[1]); nor.push(0, -1, 0); at.push(0, 4); } });   // soffit
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('at', new THREE.Float32BufferAttribute(at, 2)); return g;
}
const wallMaterial = () => worldMaterial({ name: 'terminal', side: THREE.DoubleSide, attributes: 'attribute vec2 at;', varyings: 'varying vec2 vU;', vert: 'vU = at;', frag: /* glsl */`
  float u = vU.x, k = vU.y, y = vW.y, fd = detailFade(vec2(u, y), 0.12);
  if (k > 3.5) { alb = vec3(0.60); rough = 0.7; float s = band(fract(u / 6.0), 0.4, 0.6); emis = vec3(1.0, 0.93, 0.82) * 0.05 * dusk; }
  else if (k > 2.5) {   // roof: pale membrane in welded strips, walkways, ponding stains
    vec2 r = vW.xz; float seam = 1.0 - smoothstep(0.02, 0.06, abs(fract(r.x / 2.4) - 0.5) * 2.4 - 1.12 + 0.0); alb = vec3(0.60, 0.61, 0.61) * (0.82 + 0.18 * n21(r * 0.12)) * (0.93 + 0.07 * n21(r * 1.7)); alb *= mix(1.0, 0.93 + 0.07 * step(0.04, fract(r.x / 2.4)), fd); rough = 0.8; }
  else if (k > 1.5) { alb = vec3(0.80, 0.81, 0.82) * (0.95 + 0.05 * n21(vec2(u * 0.1, 1.0))); alb *= mix(1.0, 0.72 + 0.28 * step(0.012, fract(u / 3.0)), fd); rough = 0.38; }   // fascia: white metal panels
  else {
    float hall = step(0.5, k), f0 = mix(4.9, 12.4, hall), f1 = mix(10.4, 19.3, hall);   // the glazed storey: floor and ceiling
    if (y < f0) {
      float bay = floor(u / 9.0), bx = fract(u / 9.0) * 9.0, h = h21(vec2(bay, 3.0)), h2 = h21(vec2(bay, 8.0));
      alb = vec3(0.50, 0.495, 0.48) * (0.88 + 0.12 * n21(vec2(u * 0.35, y * 0.7))) * (0.93 + 0.07 * n21(vec2(u * 3.0, y * 0.4))); rough = 0.85;
      alb *= mix(1.0, 0.8 + 0.2 * step(0.05, min(bx, 9.0 - bx)), fd);   // panel joints
      if (hall < 0.5) {
        alb *= 0.72 + 0.28 * smoothstep(0.0, 1.4, y + n21(vec2(u * 1.3, 0.0)) * 0.7);   // splash dirt
        float door = band(bx, 2.4, 6.6) * step(y, 3.7) * step(0.30, h), open = step(0.72, h);
        if (door > 0.5) { float sl = 0.86 + 0.14 * sin(y * 40.0) * fd; alb = mix(vec3(0.52, 0.54, 0.56) * sl, vec3(0.05), open); rough = 0.55;
          emis += vec3(1.0, 0.88, 0.68) * open * (0.05 + 0.50 * dusk) * (0.35 + 0.65 * smoothstep(0.0, 3.0, y)) * (0.6 + 0.4 * step(0.4, h21(floor(vec2(u * 0.8, y * 0.9))))); }   // a lit baggage hall behind the open ones
        float frame = band(bx, 2.15, 6.85) * step(y, 3.95) * (1.0 - band(bx, 2.4, 6.6) * step(y, 3.7)) * step(0.30, h); alb = mix(alb, mix(vec3(0.72, 0.58, 0.08), vec3(0.06), step(0.5, fract((u + y) * 1.4))), frame * step(y, 1.6)); alb = mix(alb, vec3(0.30), frame * step(1.6, y));
        float lamp = smoothstep(0.32, 0.05, length(vec2(bx - 4.5, (y - 4.25) * 1.6))); emis += vec3(1.0, 0.86, 0.62) * lamp * 3.0 * dusk * step(0.3, h); alb += vec3(0.0);
        emis += alb * vec3(1.0, 0.82, 0.56) * dusk * 0.55 * exp(-length(vec2(bx - 4.5, y - 4.1)) * 0.55) * step(0.3, h);   // its light washing down the wall
        ao = 0.75 + 0.25 * smoothstep(0.0, 3.0, y);
      }
    } else if (y < f1) {
      float w = 1.5, pu = u / w, H = f1 - f0, v = (y - f0) / H, rows = mix(2.0, 3.0, hall), pv = v * rows, fu = fract(pu), fv = fract(pv);
      float mu = mix(0.06, 1.0 - smoothstep(0.02, 0.05, min(fu, 1.0 - fu)), fd), mv = mix(0.05, 1.0 - smoothstep(0.015, 0.04, min(fv, 1.0 - fv)), fd), mull = max(mu, mv);
      vec3 vv = normalize(camPos - vW), rv = reflect(-vv, nrm); float nv = max(dot(nrm, vv), 0.0), F = 0.10 + 0.70 * pow(1.0 - nv, 4.0); vec2 pane = floor(vec2(pu, pv)); 
      rv = normalize(rv + (vec3(h21(pane), h21(pane + 7.1), h21(pane + 3.7)) - 0.5) * 0.02);   // no two panes hang quite true
      vec3 refl = (rv.y > 0.0 ? skyRad(rv) * (0.35 + 0.65 * max(cloudSh, ovc)) : mix(vec3(dot(gndCol, vec3(0.333))), skyCol * 0.30, 0.6)) * F * (1.0 - 0.8 * night);
      // the lounge behind the glass, found by following the view in: ceiling lights, the back wall, rows of seats
      vec3 dirI = -vv; vec3 tu = normalize(vec3(-nrm.z, 0.0, nrm.x)); float into = max(dot(dirI, -nrm), 0.12), dep = 11.0, iu = u + dot(dirI, tu) / into * dep, iy = y + dirI.y / into * dep;
      float room = floor(iu / 12.0), rl = 0.65 + 0.55 * h21(vec2(room, 5.0 + hall)); vec3 in3; vec3 warm = mix(vec3(1.0, 0.84, 0.62), vec3(0.95, 0.97, 1.0), step(0.6, h21(vec2(room, 2.0))));
      if (iy > f1 - 0.3) { float t = (f1 - 0.3 - y) / max(dirI.y / into, 1e-3), cu = u + dot(dirI, tu) / into * t; in3 = vec3(0.42) + 2.4 * band(fract(cu / 3.0), 0.40, 0.60) * band(fract(t / 2.6), 0.2, 0.8); }
      else if (iy < f0) { in3 = vec3(0.20, 0.19, 0.18) * (0.7 + 0.3 * n21(vec2(iu, iy) * 0.8)); }
      else { in3 = vec3(0.46, 0.43, 0.40) * (0.55 + 0.45 * step(0.35, h21(vec2(floor(iu / 4.0), room)))); in3 = mix(in3, vec3(0.9, 0.95, 1.1) * 1.3, band(fract(iu / 9.0), 0.3, 0.52) * band((iy - f0) / H, 0.48, 0.74) * step(0.5, h21(vec2(floor(iu / 9.0), 4.0)))); }
      float t2 = 3.0, su = u + dot(dirI, tu) / into * t2, sy = y + dirI.y / into * t2 - f0; float seat = step(sy, 0.85) * step(0.12, fract(su / 0.62)) * step(0.25, fract(su / 7.0)); float ppl = step(length(vec2((fract(su / 3.7) - 0.5) * 3.7, (sy - 0.75) * 0.42)), 0.33) * step(0.68, h21(vec2(floor(su / 3.7), 1.0)));
      in3 *= 1.0 - 0.82 * max(seat, ppl) * step(0.0, sy);
      emis = (in3 * warm * rl * mix(0.045, 0.62, dusk) + refl) * (1.0 - mull);
      alb = mix(vec3(0.022, 0.034, 0.040), vec3(0.42, 0.43, 0.44), mull); rough = mix(0.08, 0.45, mull);
    } else { alb = vec3(0.70, 0.71, 0.72); rough = 0.5; alb *= mix(1.0, 0.8 + 0.2 * step(0.012, fract(u / 3.0)), fd); ao = 0.7; }
  }` });

function roofPlant() {
  const L = []; for (const { lv, p } of POLYS) { const xs = p.map((q) => q[0]), ys = p.map((q) => q[1]), y = (lv ? H1 : H0) + 0.55;
    for (let e = Math.min(...xs); e < Math.max(...xs); e += 13) for (let n = Math.min(...ys); n < Math.max(...ys); n += 13) { const h = hash(e, n); if (h > 0.42) continue; const x = e + h * 9, z = n + hash(n, e) * 9;
      if (![[-6, -6], [6, -6], [6, 6], [-6, 6]].every(([a, b]) => inside(p, x + a, z + b)) || (!lv && POLYS.some((Q) => Q.lv && inside(Q.p, x, z)))) continue; const big = h < 0.16; L.push([x, y, -z, big ? 7.5 : 3.2, big ? 2.5 : 1.5, big ? 2.8 : 2.4, h * 40]); } }
  const g = new THREE.BoxGeometry(1, 1, 1); g.translate(0, 0.5, 0); const m = new THREE.InstancedMesh(g, worldMaterial({ name: 'roof plant', varyings: 'varying vec3 vL;', vert: 'vL = position;', frag: 'alb = vec3(0.62, 0.63, 0.63) * (0.85 + 0.15 * n21(vW.xz)); rough = 0.5; if (abs(nrm.y) < 0.5) alb *= 0.62 + 0.38 * step(0.35, fract(vW.y * 7.0)) + 0.1 * step(abs(vL.x), 0.1); else alb *= mix(0.45, 1.0, step(0.32, length(vec2(fract(vL.x * 2.0) - 0.5, vL.z))));' }), L.length);
  const M = new THREE.Matrix4(), q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0); const a = ROT; L.forEach(([x, y, z, w, h, d, r], i) => m.setMatrixAt(i, M.compose(new THREE.Vector3(x, y, z), q.setFromAxisAngle(Y, a + (r % 2 > 1 ? Math.PI / 2 : 0)), new THREE.Vector3(w, h, d)))); m.frustumCulled = false; return m;
}
function carParks() {
  const g = new THREE.BoxGeometry(1, 1, 1); g.translate(0, 0.5, 0); const m = new THREE.InstancedMesh(g, worldMaterial({ name: 'car park', frag: `rough = 0.85; alb = vec3(0.56, 0.55, 0.53) * (0.88 + 0.12 * n21(vW.xz * 0.4 + vW.y));
    if (abs(nrm.y) < 0.5) { float f = fract(vW.y / 3.2), o = band(f, 0.36, 0.86), u = dot(vW.xz, vec2(-nrm.z, nrm.x)); o *= step(0.05, fract(u / 8.0)); alb = mix(alb, vec3(0.05), o); emis = vec3(1.0, 0.9, 0.72) * o * dusk * (0.10 + 0.5 * band(fract(u / 8.0), 0.45, 0.55) * step(0.74, f)); }
    else { vec2 c = vec2(vW.x * 0.87 + vW.z * 0.5, -vW.x * 0.5 + vW.z * 0.87), id = floor(c / vec2(2.7, 5.6)); vec2 q = fract(c / vec2(2.7, 5.6)); float car = band(q.x, 0.14, 0.86) * band(q.y, 0.1, 0.9) * step(0.45, h21(id)) * step(0.34, fract(c.y / 16.8)); alb = mix(alb * 0.6, vec3(0.08) + 0.7 * vec3(h21(id + 3.0)) * mix(vec3(1.0), vec3(1.0, 0.4, 0.3), step(0.85, h21(id + 5.0))), car); rough = mix(0.85, 0.35, car); }` }), T.parks.length);
  const M = new THREE.Matrix4(), q = new THREE.Quaternion(); T.parks.forEach(([e, n, w, d, h, a], i) => m.setMatrixAt(i, M.compose(new THREE.Vector3(e, 0, -n), q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), a), new THREE.Vector3(w, h, d)))); m.frustumCulled = false; return m;
}
function tower() {
  const g = new THREE.Group(), [e, n] = T.tower, H = TOWER_H, tm = worldMaterial({ name: 'tower', side: THREE.DoubleSide, uniforms: { hh: { value: H } }, decl: 'uniform float hh;',
    frag: `alb = vec3(0.74, 0.73, 0.70) * (0.92 + 0.08 * n21(vec2(vW.y * 0.4, vW.x))); alb *= 0.9 + 0.1 * step(0.03, fract(vW.y / 4.0)); rough = 0.8;
      if (vW.y > hh - 13.0 && vW.y < hh - 7.0 && abs(nrm.y) < 0.8) { vec3 vv = normalize(camPos - vW), rv = reflect(-vv, nrm); alb = vec3(0.03, 0.045, 0.045); rough = 0.08; emis = (rv.y > 0.0 ? skyRad(rv) : gndCol) * (0.12 + 0.6 * pow(1.0 - max(dot(nrm, vv), 0.0), 4.0)) + vec3(0.25, 0.32, 0.28) * 0.25 * night; }` });
  const lathe = new THREE.LatheGeometry([[5.2, 0], [4.4, 12], [4.2, H - 26], [7.5, H - 20], [8.6, H - 14], [8.6, H - 13], [10, H - 7], [10.6, H - 6.6], [10.6, H - 5.6], [6, H - 4], [6, H - 2.5], [0, H - 2.5]].map((p) => new THREE.Vector2(...p)), 28);
  g.add(new THREE.Mesh(lathe, tm)); const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.4, 12, 6), tm); mast.position.y = H + 3; g.add(mast); const base = new THREE.Mesh(new THREE.BoxGeometry(24, 9, 20).translate(0, 4.5, 0), tm); g.add(base); g.position.set(e, 0, -n); g.userData.top = [e, n, H + 9]; return g;
}

// ------------------------------------------------------------------ jet bridges
const HW = { a320: 1.98, b737: 1.88, a350: 2.98, b777: 3.1 }, SILL = { a320: 3.75, b737: 3.1, a350: 4.9, b777: 4.9 };
export class GateBridges {
  constructor(parkedTypes) {
    this.group = new THREE.Group(); this.group.name = 'gate bridges'; this.parked = parkedTypes || {}; this.g = []; this.acc = 0;
    for (const s of STANDS) { if (!s.bridge) continue; const h = (s.hdg * Math.PI) / 180, f = [Math.sin(h), Math.cos(h)], r = [f[1], -f[0]], own = s.id === OWN_STAND, X = -13.5;
      const o = [s.stop[0] + r[0] * X, s.stop[1] + r[1] * X], w = wallAhead(o, f); if (own) { this.own = { o, f, r, w, h }; continue; } if (w > 80 || w < 9.5) continue;
      const z = -Math.min(21, w - 3.0); this.g.push({ s, f, r, h, X, z, w, k: this.parked[s.id] ? 1 : 0, type: this.parked[s.id] || 'a320', dirty: true }); }
    const box = new THREE.BoxGeometry(1, 1, 1), n = this.g.length;
    const skin = worldMaterial({ name: 'gate bridge', attributes: 'attribute float kind;', varyings: 'varying vec3 vL; varying float vK; varying vec3 vS;',
      vert: 'vL = position; vK = kind; vS = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));', frag: /* glsl */`
      vec3 q = (vL + 0.5) * vS; float along = q.x, sd = step(abs(nrm.y), 0.5), fd = detailFade(vec2(along, q.y), 0.05);
      if (vK > 0.5 && vK < 1.5) { alb = vec3(0.045); rough = 0.9; alb *= 0.7 + 0.3 * sin(q.y * 30.0) * fd; }                // the rubber canopy
      else if (vK > 1.5) { alb = vK > 2.5 ? vec3(0.035) : vec3(0.40, 0.41, 0.42); rough = vK > 2.5 ? 0.9 : 0.5; }            // tyres, steel
      else { alb = vec3(0.74, 0.75, 0.76) * (0.9 + 0.1 * n21(vW.xz * 0.8)); rough = 0.42;
        if (sd > 0.5 && abs(vL.z) > 0.49) { alb *= mix(0.9, 0.78 + 0.22 * smoothstep(0.1, 0.3, abs(fract(along / 0.34) - 0.5)), fd); float win = band(q.y, 1.25, 2.05) * step(0.16, fract(along / 1.7)); alb = mix(alb, vec3(0.03), win); rough = mix(rough, 0.07, win); emis = vec3(1.0, 0.87, 0.64) * win * 0.55 * dusk; }
        if (nrm.y < -0.5) alb *= 0.45; alb *= 0.88 + 0.12 * smoothstep(0.0, 0.5, q.y); }` });
    const mk = (geo, per, kinds) => { const m = new THREE.InstancedMesh(geo, skin, Math.max(1, n * per)); const k = new Float32Array(Math.max(1, n * per)); for (let i = 0; i < k.length; i++) k[i] = kinds[i % per]; m.geometry.setAttribute('kind', new THREE.InstancedBufferAttribute(k, 1)); m.frustumCulled = false; m.count = n * per; this.group.add(m); return m; };
    this.boxes = mk(box, 8, [0, 0, 0, 0, 1, 2, 2, 2]);   // link, two tunnel sections, cab, canopy, two lift columns, axle
    this.cyl = mk(new THREE.CylinderGeometry(0.5, 0.5, 1, 18), 4, [0, 2, 3, 3]);   // rotunda, its column, two wheels
    this.signs(); this.link(skin); this.update(0, null, true);
  }
  // the fixed corridor from your own bridge's rotunda to the building
  link(skin) { const O = this.own; if (!O || O.w > 80) return; const len = O.w - 21 + 0.8; if (len < 1) return; const g = new THREE.BoxGeometry(1, 1, 1); g.setAttribute('kind', new THREE.InstancedBufferAttribute(new Float32Array(1), 1)); const m = new THREE.InstancedMesh(g, skin, 1), c = 21 + len / 2 - 0.4;
    m.setMatrixAt(0, new THREE.Matrix4().compose(new THREE.Vector3(O.o[0] + O.f[0] * c, 6.4, -(O.o[1] + O.f[1] * c)), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2 - O.h), new THREE.Vector3(len + 2.4, 2.9, 3.0))); m.frustumCulled = false; this.group.add(m); }
  signs() {   // gate numbers: black on yellow, on the rotunda towards the aircraft
    const all = [...this.g.map((G) => ({ n: G.s.num, o: this.at(G, G.X, G.z + 2.72), h: G.h })), ...(this.own && this.own.w < 80 ? [{ n: STANDS.find((s) => s.id === OWN_STAND).num, o: [this.own.o[0] + this.own.f[0] * 18.2, this.own.o[1] + this.own.f[1] * 18.2], h: this.own.h }] : [])];
    if (!all.length) return; const C = 16, R = Math.ceil(all.length / C), cv = document.createElement('canvas'); cv.width = C * 96; cv.height = R * 64; const c = cv.getContext('2d'); c.textAlign = 'center'; c.textBaseline = 'middle';
    const P = [], N = [], UV = []; all.forEach((G, i) => { const cx = i % C, cy = (i / C) | 0; c.fillStyle = '#f2c211'; c.fillRect(cx * 96, cy * 64, 96, 64); c.fillStyle = '#15161a'; c.font = `bold ${String(G.n).length > 3 ? 32 : 46}px Arial, sans-serif`; c.fillText(G.n, cx * 96 + 48, cy * 64 + 35, 88);
      const rx = Math.cos(G.h), rz = Math.sin(G.h), fx = Math.sin(G.h), fz = -Math.cos(G.h), v = (a, b) => [G.o[0] + rx * a, 8.75 + b, -G.o[1] + rz * a], q = [v(1.05, -0.7), v(-1.05, -0.7), v(-1.05, 0.7), v(1.05, 0.7)], t = [[0, 1], [1, 1], [1, 0], [0, 0]];   // read from the cockpit, looking forward
      for (const k of [0, 1, 2, 0, 2, 3]) { P.push(...q[k]); N.push(-fx, 0, -fz); UV.push((cx + (1 - t[k][0])) / C, 1 - (cy + t[k][1]) / R); } });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2)); const tx = new THREE.CanvasTexture(cv); tx.colorSpace = THREE.SRGBColorSpace; tx.anisotropy = 8;
    const m = new THREE.Mesh(g, worldMaterial({ name: 'gate signs', side: THREE.DoubleSide, uniforms: { sg: { value: tx } }, decl: 'uniform sampler2D sg;', varyings: 'varying vec2 vT;', vert: 'vT = uv;', frag: 'alb = texture2D(sg, vT).rgb; rough = 0.5; emis = alb * 0.9 * dusk;' })); m.frustumCulled = false; this.group.add(m);
  }
  at(G, x, z) { return [G.s.stop[0] + G.r[0] * x - G.f[0] * z, G.s.stop[1] + G.r[1] * x - G.f[1] * z]; }
  place(G, i) {
    const M = this._m ??= new THREE.Matrix4(), Q = this._q ??= new THREE.Quaternion(), Y = this._y ??= new THREE.Vector3(0, 1, 0), P = this._p ??= new THREE.Vector3(), S = this._s ??= new THREE.Vector3(), E = this._e ??= new THREE.Euler();
    const k = G.k * G.k * (3 - 2 * G.k), fl = 4.9, sill = SILL[G.type] ?? 3.75, hw = HW[G.type] ?? 1.98, dock = [-(hw + 2.3), G.type === 'a350' || G.type === 'b777' ? 1.2 : -0.1], back = [Math.max(-10.5, G.X), G.z + 8.5];
    const cx = back[0] + (dock[0] - back[0]) * k, cz = back[1] + (dock[1] - back[1]) * k, cy = sill - 0.12, dx = cx - G.X, dz = cz - G.z, L = Math.hypot(dx, dz), ux = dx / L, uz = dz / L, yaw = Math.atan2(-dz, dx) - G.h, pitch = Math.atan2(cy - fl, L);
    const put = (m, id, x, y, z, ry, w, h, d, rz = 0) => { const [e, n] = this.at(G, x, z); m.setMatrixAt(id, M.compose(P.set(e, y, -n), Q.setFromEuler(E.set(0, ry, rz, 'YXZ')), S.set(w, h, d))); };
    const b = i * 8, c = i * 4, ln = G.w + G.z + 0.6;
    put(this.boxes, b, G.X, 6.4, G.z - ln / 2 - 0.2, Math.PI / 2 - G.h, Math.max(0.1, ln + 1.0), 2.9, 3.0);
    const sec = (id, a0, a1, w, h) => { const m = (a0 + a1) / 2; put(this.boxes, b + id, G.X + ux * L * m, fl + (cy - fl) * m + 1.42, G.z + uz * L * m, yaw, (a1 - a0) * L / Math.cos(pitch), h, w, pitch); };
    sec(1, 0.0, 0.62, 3.0, 2.95); sec(2, 0.38, 1.0, 2.75, 2.7);
    const cabYaw = -G.h + (yaw + G.h) * (1 - k); put(this.boxes, b + 3, cx, cy + 1.4, cz, cabYaw, 3.4, 2.85, 3.3); { const c0 = Math.cos(cabYaw + G.h), s0 = Math.sin(cabYaw + G.h); put(this.boxes, b + 4, cx + c0 * 1.85, cy + 1.45, cz - s0 * 1.85, cabYaw, 0.8, 3.0, 3.35); }
    const bm = 0.78, bx = G.X + ux * L * bm, bz = G.z + uz * L * bm, by = fl + (cy - fl) * bm; for (const s of [-1, 1]) { put(this.boxes, b + 5 + (s > 0 ? 1 : 0), bx - uz * s * 1.25, by / 2 + 0.3, bz + ux * s * 1.25, yaw, 0.32, by - 0.4, 0.32); const wx = bx - uz * s * 1.0, wz = bz + ux * s * 1.0, [e, n] = this.at(G, wx, wz); this.cyl.setMatrixAt(c + 2 + (s > 0 ? 1 : 0), M.compose(P.set(e, 0.55, -n), Q.setFromEuler(E.set(Math.PI / 2, yaw, 0, 'YXZ')), S.set(1.1, 0.42, 1.1))); }
    put(this.boxes, b + 7, bx, 0.85, bz, yaw, 0.5, 0.35, 2.7);
    put(this.cyl, c, G.X, fl + 1.55, G.z, 0, 5.2, 3.3, 5.2); put(this.cyl, c + 1, G.X, fl / 2, G.z, 0, 1.0, fl, 1.0);
  }
  // sim: the ground traffic. A bridge docks once its aircraft has stopped, and pulls back before it leaves
  update(dt, sim, all = false) {
    this.acc += dt; if (!all && this.acc < 0.05) return; const d = this.acc; this.acc = 0; const at = {}; if (sim) for (const a of sim.ac) if (a.stand && a.state === 'parked' && !(a.kind === 'dep' && a.wait < 26)) at[a.stand] = a.type || 'a320';
    let ch = false; this.g.forEach((G, i) => { const ty = this.parked[G.s.id] || at[G.s.id]; if (ty && G.k < 0.01) G.type = HW[ty] ? ty : 'a320'; const want = ty ? 1 : 0; if (G.k !== want || all) { G.k = all ? want : want > G.k ? Math.min(1, G.k + d / 22) : Math.max(0, G.k - d / 18); this.place(G, i); ch = true; } });
    if (ch) this.boxes.instanceMatrix.needsUpdate = this.cyl.instanceMatrix.needsUpdate = true;
  }
}
// the ground there: a pavement and a four-lane road along the terminals' fronts, a planted strip, then car parks in rows
// with trees between them, and access roads. Distance from the edge comes from a small map (4 m a texel)
function landside() {
  const xs = LAND.map((q) => q[0]), ys = LAND.map((q) => q[1]), x0 = Math.min(...xs) - 8, y0 = Math.min(...ys) - 8, C = 4, W = Math.ceil((Math.max(...xs) + 8 - x0) / C), H = Math.ceil((Math.max(...ys) + 8 - y0) / C), d = new Uint8Array(W * H * 4);
  const seg = LAND.map((a, i) => { const b = LAND[(i + 1) % LAND.length], ex = b[0] - a[0], ey = b[1] - a[1]; return [a[0], a[1], ex, ey, ex * ex + ey * ey || 1]; });
  // distance to the outline (up to 85 m, all the picture can hold), edge by edge and only near it
  const D = new Float32Array(W * H).fill(1e9), R = 86, cl = (v, m) => Math.max(0, Math.min(m, v));
  for (const [ax, ay, ex, ey, l] of seg) { const i0 = cl(Math.floor((Math.min(ax, ax + ex) - R - x0) / C), W), i1 = cl(Math.ceil((Math.max(ax, ax + ex) + R - x0) / C), W), j0 = cl(Math.floor((Math.min(ay, ay + ey) - R - y0) / C), H), j1 = cl(Math.ceil((Math.max(ay, ay + ey) + R - y0) / C), H);
    for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) { const dx = x0 + (i + 0.5) * C - ax, dy = y0 + (j + 0.5) * C - ay, t = Math.min(1, Math.max(0, (dx * ex + dy * ey) / l)), u = dx - ex * t, v = dy - ey * t, q = u * u + v * v, k = j * W + i; if (q < D[k]) D[k] = q; } }
  for (let k = 0; k < W * H; k++) { d[k * 4] = Math.min(255, Math.sqrt(D[k]) * 3); d[k * 4 + 3] = 255; }
  const tx = new THREE.DataTexture(d, W, H, THREE.RGBAFormat); tx.minFilter = tx.magFilter = THREE.LinearFilter; tx.needsUpdate = true;
  const tri = THREE.ShapeUtils.triangulateShape(LAND.map((q) => new THREE.Vector2(...q)), []), P = []; for (const t of tri) { const [a, b, c] = t.map((i) => LAND[i]), up = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) > 0; for (const q of up ? [a, b, c] : [a, c, b]) P.push(q[0], 0.05, -q[1]); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(P.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  const a = ROT, m = new THREE.Mesh(g, worldMaterial({ name: 'land side', polygonOffset: 1, uniforms: { dm: { value: tx }, db: { value: new THREE.Vector4(x0, y0, W * C, H * C) }, rot: { value: new THREE.Vector2(Math.cos(a), Math.sin(a)) } }, decl: 'uniform sampler2D dm; uniform vec4 db; uniform vec2 rot; float dE(vec2 p){ return texture2D(dm, (p - db.xy) / db.zw).r * 85.0; }', frag: /* glsl */`
    vec2 p = vec2(vW.x, -vW.z); float d = dE(p), fd = detailFade(p, 0.15), fm = detailFade(p, 0.5); vec2 q = vec2(p.x * rot.x - p.y * rot.y, p.x * rot.y + p.y * rot.x);
    vec3 asph = vec3(0.115, 0.115, 0.118) * (0.82 + 0.3 * n21(p * 0.07)) * (0.92 + 0.08 * n21(p * 3.0)), conc = vec3(0.42, 0.41, 0.39) * (0.9 + 0.1 * n21(p * 0.6)), green = vec3(0.075, 0.115, 0.04) * (0.7 + 0.6 * n21(p * 0.5)); rough = 0.9;
    // access roads on a 150 m grid between the car parks
    vec2 rc = (fract(q / 150.0) - 0.5) * 150.0; float rd = min(abs(rc.x), abs(rc.y)), road = 1.0 - smoothstep(6.6, 6.9, rd), kerb = band(rd, 6.9, 9.4);
    // parking: rows of bays 16 m apart, cars in most of them, tree islands
    vec2 b = vec2(q.x / 2.6, q.y / 16.5), id = floor(b), bf = fract(b); float side = step(0.5, bf.y), by = (side > 0.5 ? 1.0 - bf.y : bf.y) * 16.5; vec2 cid = vec2(id.x, id.y * 2.0 + side);
    vec3 lot = asph * 1.25; float inBay = step(by, 5.0); lot = mix(lot, vec3(0.62), inBay * (1.0 - smoothstep(0.05, 0.09, min(bf.x, 1.0 - bf.x) * 2.6)) * fd);
    float isl = step(0.93, h21(floor(vec2(q.x / 26.0, q.y / 16.5 + 0.5)))) * step(by, 5.0) * step(fract(q.x / 26.0), 0.22); 
    float car = step(length(max(abs(vec2((bf.x - 0.5) * 2.6, by - 2.6)) - vec2(0.55, 1.85), 0.0)), 0.35) * step(0.36, h21(cid)); float hc = h21(cid + 9.0); vec3 paint = hc < 0.28 ? vec3(0.72) : hc < 0.5 ? vec3(0.05) : hc < 0.68 ? vec3(0.30, 0.31, 0.33) : hc < 0.8 ? vec3(0.35, 0.04, 0.04) : hc < 0.92 ? vec3(0.05, 0.10, 0.26) : vec3(0.45, 0.42, 0.34);
    float glassC = band(by, 1.5, 2.1) + band(by, 3.4, 3.9); lot = mix(lot, mix(paint, vec3(0.03), glassC), car * mix(0.55, 1.0, fm)); rough = mix(rough, 0.35, car); lot = mix(lot, green, isl);
    alb = mix(mix(lot, conc, kerb), asph, road); alb = mix(alb, vec3(0.65, 0.55, 0.14), road * band(rd, 0.10, 0.26) * fd);
    // along the terminals: pavement, four lanes, a planted strip
    if (d < 34.0) { alb = d < 7.0 ? conc * (0.9 + 0.1 * step(0.03, fract(p.x / 1.5)) * step(0.03, fract(p.y / 1.5))) : d < 23.0 ? asph : d < 24.0 ? conc : d < 32.5 ? green : conc; rough = 0.88;
      vec2 gr = vec2(dE(p + vec2(6.0, 0.0)) - dE(p - vec2(6.0, 0.0)), dE(p + vec2(0.0, 6.0)) - dE(p - vec2(0.0, 6.0))); vec2 tg = normalize(vec2(-gr.y, gr.x) + 1e-4); float along = dot(p, tg);
      float ln = (abs(d - 11.0) < 0.09 || abs(d - 15.0) < 0.09 || abs(d - 19.0) < 0.09 ? step(fract(along / 9.0), 0.4) : 0.0) + (abs(d - 7.5) < 0.09 || abs(d - 22.5) < 0.09 ? 1.0 : 0.0); alb = mix(alb, vec3(0.62), ln * fd); }
    vec2 lp = (fract(q / 37.5) - 0.5) * 37.5; emis = alb * vec3(1.0, 0.84, 0.60) * dusk * (0.20 + 1.1 * exp(-dot(lp, lp) * 0.012));` })); m.name = 'ground'; m.frustumCulled = false; return m;
}
// trees along the planted strip and on the islands
function landTrees() {
  const L = []; const N = LAND.length; let run = 0; for (let i = 0; i < N; i++) { const a = LAND[i], b = LAND[(i + 1) % N], ex = b[0] - a[0], ey = b[1] - a[1], l = Math.hypot(ex, ey); for (; run < l; run += 13) { const t = run / l, k = LAND_CCW ? 1 : -1, x = a[0] + ex * t - (ey / l) * 28 * k, y = a[1] + ey * t + (ex / l) * 28 * k; if (inside(LAND, x, y) && !LAND.some((q) => Math.hypot(q[0] - x, q[1] - y) < 24) && !T.parks.some((c) => Math.hypot(c[0] - x, c[1] - y) < 70)) L.push([x, y, 0.8 + hash(x, y) * 0.6]); } run -= l; }
  const crown = new THREE.IcosahedronGeometry(1, 2), P = crown.attributes.position; for (let i = 0; i < P.count; i++) { const k = 0.82 + 0.36 * hash(Math.round(P.getX(i) * 50), Math.round(P.getY(i) * 50 + P.getZ(i) * 90)); P.setXYZ(i, P.getX(i) * k * 2.7, P.getY(i) * k * 3.1 + 5.6, P.getZ(i) * k * 2.7); } crown.computeVertexNormals();
  const trunk = new THREE.CylinderGeometry(0.16, 0.24, 4, 6); trunk.translate(0, 2, 0); const g = new THREE.BufferGeometry(), A = crown.index ? crown.toNonIndexed() : crown, B = trunk.toNonIndexed(); for (const n of ['position', 'normal']) { const u = A.attributes[n].array, v = B.attributes[n].array, w = new Float32Array(u.length + v.length); w.set(u); w.set(v, u.length); g.setAttribute(n, new THREE.BufferAttribute(w, 3)); }
  const m = new THREE.InstancedMesh(g, worldMaterial({ name: 'street trees', frag: 'float lf = n21(vW.xz * 2.3 + vW.y * 1.7); alb = vW.y < 2.9 ? vec3(0.16, 0.12, 0.09) : vec3(0.055, 0.095, 0.03) * (0.55 + 0.9 * lf); rough = 0.95; ao = 0.6 + 0.4 * smoothstep(3.0, 8.0, vW.y);' }), L.length), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0); L.forEach(([x, y, k], i) => m.setMatrixAt(i, M.compose(new THREE.Vector3(x, 0, -y), Q.setFromAxisAngle(Y, k * 9), new THREE.Vector3(k, k, k)))); m.frustumCulled = false; return m;
}
export function buildTerminals(grp) {
  for (const step of terminalSteps(grp)) step(); return grp.userData.tower;
}
// the same in pieces, each a few milliseconds (handover.js builds the airport ahead one piece a frame)
export const stationSteps = (grp) => (STATION.here ? [() => grp.add(buildStation())] : []);
export function terminalSteps(grp) {
  if (!T) return stationSteps(grp); const add = (f) => () => { const m = f(); if (m) grp.add(m); };
  return [...stationSteps(grp), add(() => LAND && landside()), add(() => { const w = new THREE.Mesh(wallGeometry(), wallMaterial()); w.name = 'terminals'; w.frustumCulled = false; return w; }), add(roofPlant), add(carParks), add(() => LAND && landTrees()), add(() => { const tw = tower(); grp.userData.tower = tw.userData.top; return tw; })];
}
