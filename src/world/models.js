// A generic twin-engine narrow-body airliner, modelled from simple shapes (fuselage of revolution, swept wings,
// tailplane, fin, under-wing engines, gear), for parked and moving traffic. Plain generic colour schemes, no logos.
// Local frame: nose wheel contact point at the origin, nose towards -z, right wing +x, up +y (metres, A320-sized).
import * as THREE from 'three';
import { worldMaterial } from './shade.js';

function mergeParts(parts) {
  let n = 0; for (const p of parts) n += p.g.attributes.position.count;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), reg = new Float32Array(n), idx = []; let o = 0;
  for (const { g, r } of parts) {
    const gi = g.index ? g : g; const c = gi.attributes.position.count;
    pos.set(gi.attributes.position.array, o * 3); nor.set(gi.attributes.normal.array, o * 3); reg.fill(r, o, o + c);
    if (gi.index) for (const i of gi.index.array) idx.push(i + o); else for (let i = 0; i < c; i++) idx.push(i + o);
    o += c;
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('reg', new THREE.BufferAttribute(reg, 1)); g.setIndex(idx);
  g.computeBoundingSphere(); return g;
}
const X = (g, m) => { g.applyMatrix4(m); return g; };
const M = () => new THREE.Matrix4();

// a wing-like slab: root chord at (x0, z0), tip at (x1, z1 swept), thickness t; mirrored by caller
function panel(rootX, rootZ, rootC, tipX, tipZ, tipC, y0, y1, t0, t1) {
  const sh = [
    [rootX, y0, rootZ], [rootX, y0, rootZ + rootC], [tipX, y1, tipZ + tipC], [tipX, y1, tipZ],
  ];
  const v = [], push = (a) => v.push(...a);
  const up = (p, t) => [p[0], p[1] + t, p[2]], dn = (p, t) => [p[0], p[1] - t, p[2]];
  const T = [t0, t0, t1, t1];
  const top = sh.map((p, i) => up(p, T[i] * 0.5)), bot = sh.map((p, i) => dn(p, T[i] * 0.5));
  const quad = (a, b, c, d) => { push(a); push(b); push(c); push(a); push(c); push(d); };
  quad(top[0], top[3], top[2], top[1]); quad(bot[0], bot[1], bot[2], bot[3]);
  quad(top[0], bot[0], bot[3], top[3]); quad(top[1], top[2], bot[2], bot[1]); quad(top[2], top[3], bot[3], bot[2]); quad(top[0], top[1], bot[1], bot[0]);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.computeVertexNormals(); return g;
}

export function airlinerGeometry() {
  const parts = [];
  // fuselage: radius profile along the body (nose tip at z = -5, tail cone to z = 32.6)
  const prof = [[0, -5.0], [0.55, -4.8], [1.15, -4.2], [1.65, -3.2], [1.9, -2.0], [1.98, -0.5], [1.98, 24], [1.75, 27], [1.3, 29.5], [0.75, 31.6], [0.25, 32.6]];
  const lathe = new THREE.LatheGeometry(prof.map(([r, z]) => new THREE.Vector2(r, z)), 32);
  parts.push({ g: X(lathe, M().makeRotationX(Math.PI / 2).premultiply(M().makeTranslation(0, 3.75, 0)).multiply(M().makeRotationY(0))), r: 0 });
  // lathe makes y the axis; rotate so the axis lies along z (done above), then fix the orientation (nose at -z)
  // wings (swept, dihedral), horizontal tail, fin
  for (const s of [-1, 1]) {
    parts.push({ g: X(panel(s * 1.6, 9.8, 6.4, s * 17.9, 17.6, 1.6, 2.55, 3.95, 0.7, 0.18), M()), r: 4 });
    parts.push({ g: X(panel(s * 0.7, 28.4, 3.6, s * 6.25, 31.2, 1.4, 4.9, 5.25, 0.3, 0.1), M()), r: 4 });
    // engine nacelle and pylon
    const nac = new THREE.CylinderGeometry(1.02, 0.8, 4.4, 20, 1, false); parts.push({ g: X(nac, M().makeTranslation(s * 5.75, 2.25, 9.6).multiply(M().makeRotationX(Math.PI / 2))), r: 2 });
    // sharklet at the wing tip, intake lip
    { const sk = panel(0, 16.6, 2.4, 2.3, 18.2, 0.9, 0, 0, 0.12, 0.06); X(sk, M().makeRotationZ(s > 0 ? Math.PI / 2 - 0.15 : Math.PI / 2 + 0.15)); X(sk, M().makeTranslation(s * 17.9, 3.9, 0)); parts.push({ g: sk, r: 1 }); }
    parts.push({ g: X(new THREE.TorusGeometry(0.95, 0.09, 8, 20), M().makeTranslation(s * 5.75, 2.25, 7.42)), r: 4 });
    const fan = new THREE.CircleGeometry(0.88, 14); parts.push({ g: X(fan, M().makeTranslation(s * 5.75, 2.25, 7.39).multiply(M().makeRotationY(Math.PI))), r: 5 });
    parts.push({ g: X(new THREE.BoxGeometry(0.3, 0.9, 3.0), M().makeTranslation(s * 5.75, 3.0, 10.6)), r: 4 });
    // main gear: strut and two wheels
    const gr = s < 0 ? 6 : 7;   // left / right main leg (they fold in, see the material)
    parts.push({ g: X(new THREE.CylinderGeometry(0.13, 0.13, 2.0, 6), M().makeTranslation(s * 3.8, 1.5, 12.64)), r: gr });
    for (const w of [-0.45, 0.45]) parts.push({ g: X(new THREE.CylinderGeometry(0.58, 0.58, 0.4, 12), M().makeTranslation(s * 3.8 + w, 0.58, 12.64).multiply(M().makeRotationZ(Math.PI / 2))), r: gr });
  }
  // the fin: a slab standing up (built flat, then turned)
  { const fin = panel(0, 25.2, 6.4, 6.2, 30.4, 2.6, 0, 0, 0.4, 0.15); X(fin, M().makeRotationZ(Math.PI / 2)); X(fin, M().makeTranslation(0, 5.55, 0)); parts.push({ g: fin, r: 1 }); }
  // nose gear
  parts.push({ g: X(new THREE.CylinderGeometry(0.1, 0.1, 1.8, 6), M().makeTranslation(0, 1.25, 0)), r: 8 });
  for (const w of [-0.25, 0.25]) parts.push({ g: X(new THREE.CylinderGeometry(0.38, 0.38, 0.25, 10), M().makeTranslation(w, 0.38, 0).multiply(M().makeRotationZ(Math.PI / 2))), r: 8 });
  // non-indexed and indexed geometries mixed: make all non-indexed for a simple merge
  return mergeParts(parts.map(({ g, r }) => ({ g: g.index ? g.toNonIndexed() : g, r })));
}

// generic colour schemes (tail and engines); body white
export const LIVERIES = [[0.06, 0.16, 0.42], [0.7, 0.08, 0.07], [0.92, 0.45, 0.05], [0.05, 0.42, 0.45], [0.55, 0.06, 0.25], [0.12, 0.12, 0.14], [0.78, 0.62, 0.18], [0.18, 0.4, 0.75], [0.35, 0.36, 0.38]];

// gear: { value: 0 (up) ... 1 (down) } - the legs swing about their pivots: the mains inwards into the wing root,
// the nose leg forwards into its bay (only for your own aircraft; traffic keeps it at 1)
export function airlinerMaterial(gear = { value: 1 }) {
  return worldMaterial({
    name: 'airliner', attributes: 'attribute float reg; uniform float gearDown;', varyings: 'varying float vReg; varying vec3 vLoc; varying vec3 vLiv;', uniforms: { gearDown: gear },
    vert: `vReg = min(reg, 5.0); vLoc = position;
      if (reg > 5.5 && gearDown < 0.999) {
        vec3 lp = position, ln = normal; float u = 1.0 - gearDown;
        if (reg < 7.5) { float sg = reg < 6.5 ? -1.0 : 1.0, a = -sg * 1.5 * u, c = cos(a), s = sin(a); vec2 pv = vec2(sg * 3.8, 2.55);
          vec2 d = lp.xy - pv; lp.xy = pv + vec2(d.x * c - d.y * s, d.x * s + d.y * c); ln.xy = vec2(ln.x * c - ln.y * s, ln.x * s + ln.y * c); }
        else { float a = 1.6 * u, c = cos(a), s = sin(a); vec2 pv = vec2(2.2, 0.0);
          vec2 d = lp.yz - pv; lp.yz = pv + vec2(d.x * c - d.y * s, d.x * s + d.y * c); ln.yz = vec2(ln.y * c - ln.z * s, ln.y * s + ln.z * c); }
        w = modelMatrix * vec4(lp, 1.0); vN = normalize(mat3(modelMatrix) * ln);
      }
      #ifdef USE_INSTANCING_COLOR
        vLiv = instanceColor;
      #else
        vLiv = vec3(0.1, 0.2, 0.5);
      #endif`,
    frag: `
      vec3 body = vec3(0.86, 0.87, 0.88), grey = vec3(0.62, 0.64, 0.66);
      vec3 cc = body;
      if (vReg > 0.5 && vReg < 1.5) cc = vLiv;
      else if (vReg > 1.5 && vReg < 2.5) cc = mix(vLiv, vec3(0.8), 0.25);
      else if (vReg > 3.5 && vReg < 4.5) cc = grey;
      else if (vReg > 4.5) cc = vec3(0.08);
      if (vReg < 0.5) {
        // cabin windows, cockpit windows, a cheat line and a grey belly
        float win = band(vLoc.y, 3.95, 4.3) * step(1.2, abs(vLoc.x)) * band(vLoc.z, -1.0, 25.0) * band(fract(vLoc.z / 0.53), 0.0, 0.45);
        float ck = band(vLoc.z, -4.1, -2.9) * band(vLoc.y, 4.3, 4.85) * step(0.25, abs(vLoc.x));
        cc = mix(cc, vec3(0.05, 0.06, 0.08), max(win, ck));
        cc = mix(cc, vLiv, band(vLoc.y, 3.45, 3.62) * band(vLoc.z, -3.0, 27.0) * 0.9);
        cc = mix(cc, grey * 0.85, smoothstep(2.6, 2.3, vLoc.y));
      }
      alb = cc; ao = 0.75 + 0.25 * smoothstep(1.0, 3.5, vLoc.y); rough = vReg < 1.5 ? 0.32 : vReg < 4.5 ? 0.45 : 0.7;
      emis = vec3(1.0, 0.85, 0.55) * 0.9 * night * band(vLoc.y, 3.95, 4.3) * step(1.2, abs(vLoc.x)) * band(vLoc.z, -1.0, 25.0) * band(fract(vLoc.z / 0.53), 0.0, 0.45) * step(vReg, 0.5);`,
  });
}
