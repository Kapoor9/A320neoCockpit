// Ground handling round your aircraft at the gate (the second reference: a real turnaround), built from simple
// solids but with the parts that make them read as the real thing: cab glass, wheels and tyres, hi-vis paint,
// amber beacons, the conveyor of the belt loaders, bags on the carts, the catering box lifted to the rear door.
// Placed in the aircraft's own frame at its stand (x right, y up, z aft; nose gear at 0, measured from the model):
//   forward hold door right side z 2-4, aft hold z 16.6-18.4 (sills ~2.2 m), rear door R4 z 24.5 (sill 3.8 m),
//   engines x +-5.6 z 6.4-11.6, main gear x +-3.85 z 12.5, wingtips x +-17.9, tail z 32.5.
// They stay while the aircraft is parked with the engines off and go once you start the engines or move.
import * as THREE from 'three';
import { worldMaterial } from './shade.js';
import { RoundedBoxGeometry } from 'three/addons/RoundedBoxGeometry.js';

const P = [], C = [], R = [], E = [], N = [], I = [];
let base = 0;
function add(geo, m, col, rough = 0.6, emis = 0) {
  const g = geo.index ? geo : geo; g.applyMatrix4(m);
  const pos = g.attributes.position, nor = g.attributes.normal, idx = g.index;
  const c = new THREE.Color(col);
  for (let i = 0; i < pos.count; i++) { P.push(pos.getX(i), pos.getY(i), pos.getZ(i)); N.push(nor.getX(i), nor.getY(i), nor.getZ(i)); C.push(c.r, c.g, c.b); R.push(rough); E.push(emis); }
  if (idx) for (let i = 0; i < idx.count; i++) I.push(base + idx.getX(i)); else for (let i = 0; i < pos.count; i++) I.push(base + i);
  base += pos.count;
}
const M = (x, y, z, ry = 0, rx = 0, rz = 0) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), new THREE.Vector3(1, 1, 1));
// a box w (x) by h (y) by d (z), its bottom centre at (x, y, z), turned ry about the vertical
const FOOT = [];   // footprints of everything low enough to darken the ground under it (contact shadows)
const box = (w, h, d, x, y, z, col, rough, ry = 0, emis = 0, rx = 0) => { if (y < 0.7 && !rx) FOOT.push([x, z, w, d, ry, y < 0.25 ? 0.75 : 0.45]); const rr = Math.min(0.09, Math.min(w, h, d) * 0.22); const g = rr > 0.015 ? new RoundedBoxGeometry(w, h, d, 2, rr) : new THREE.BoxGeometry(w, h, d);   /* rounded edges catch the light like real panels */ g.translate(0, h / 2, 0); add(g, M(x, y, z, ry, rx), col, rough, emis); };
const wheel = (r, w, x, y, z, ry = 0) => {   // tyre and hub, axle along the local x
  FOOT.push([x, z, w * 1.1, r * 1.3, ry, 0.95]);
  const t = new THREE.CylinderGeometry(r, r, w, 14); t.rotateZ(Math.PI / 2); add(t, M(x, y + r, z, ry), 0x1a1a1b, 0.85);
  const h = new THREE.CylinderGeometry(r * 0.55, r * 0.55, w * 1.04, 10); h.rotateZ(Math.PI / 2); add(h, M(x, y + r, z, ry), 0x8a8d90, 0.45);
};
// local frame helper: everything for one vehicle is placed relative to its own origin and heading
function vehicle(x, z, ry, build) { const c = Math.cos(ry), s = Math.sin(ry); build((lx, lz) => [x + lx * c + lz * s, z - lx * s + lz * c], ry); }

const HI = 0xc8dc2a, ORANGE = 0xf26b1d, WHITE = 0xe9ebe8, GLASS = 0x1c2730, YEL = 0xf0b419, GREY = 0x6a6e70, DARK = 0x2a2c2e, BEACON = 0xff9a10;

function baggageTug(x, z, ry) {
  vehicle(x, z, ry, (L, r) => {
    let [a, b] = L(0, 0); box(1.5, 0.75, 2.6, a, 0.35, b, YEL, 0.5, r);                         // body
    [a, b] = L(0, 0.55); box(1.3, 1.05, 1.1, a, 1.1, b, YEL, 0.5, r);                           // cab
    [a, b] = L(0, 0.0); box(1.32, 0.62, 0.05, a, 1.42, b, GLASS, 0.08, r);                       // windscreen
    [a, b] = L(0, 0.55); box(1.4, 0.06, 1.25, a, 2.15, b, YEL, 0.5, r);                          // roof
    [a, b] = L(0, 0.55); box(0.16, 0.1, 0.16, a, 2.21, b, BEACON, 0.3, r, 1);                    // beacon
    for (const [lx, lz] of [[-0.72, -0.85], [0.72, -0.85], [-0.72, 0.85], [0.72, 0.85]]) { [a, b] = L(lx, lz); wheel(0.32, 0.26, a, 0, b, r); }
    [a, b] = L(0, 1.45); box(0.12, 0.12, 0.5, a, 0.35, b, DARK, 0.6, r);                         // tow bar
  });
}
function bagCart(x, z, ry, seed) {
  vehicle(x, z, ry, (L, r) => {
    let [a, b] = L(0, 0); box(1.45, 0.12, 2.5, a, 0.45, b, GREY, 0.6, r);                          // bed
    for (const lx of [-0.7, 0.7]) for (const lz of [-1.2, 1.2]) { [a, b] = L(lx, lz); box(0.05, 1.45, 0.05, a, 0.57, b, 0xc9cbcc, 0.4, r); }   // posts
    [a, b] = L(0, 0); box(1.5, 0.06, 2.55, a, 2.0, b, 0x3d5a8a, 0.7, r);                             // canvas roof
    [a, b] = L(-0.74, 0); box(0.02, 1.2, 2.5, a, 0.8, b, 0x3d5a8a, 0.75, r);                          // curtain on the far side
    // bags: hard cases and soft holdalls in the usual colours
    const cols = [0x202022, 0x3b3f46, 0x6b1d1d, 0x1d3b6b, 0x5a5a5a, 0x7a5a32, 0x1b4a3a, 0x8a8f96];
    let k = seed;
    for (let ly = 0; ly < 3; ly++) for (let i = 0; i < 4; i++) { k = (k * 9301 + 49297) % 233280; const rnd = k / 233280;
      if (ly === 2 && rnd < 0.4) continue;
      const w = 0.5 + 0.25 * rnd, d = 0.35 + 0.2 * ((k >> 3) % 7) / 7, h = 0.3 + 0.18 * rnd;
      [a, b] = L(-0.3 + (i % 2) * 0.6 + (rnd - 0.5) * 0.1, -0.85 + i * 0.55); box(w, h, d, a, 0.57 + ly * 0.42, b, cols[(k >> 5) % cols.length], 0.55, r + (rnd - 0.5) * 0.4); }
    for (const [lx, lz] of [[-0.6, -0.95], [0.6, -0.95], [-0.6, 0.95], [0.6, 0.95]]) { [a, b] = L(lx, lz); wheel(0.2, 0.14, a, 0, b, r); }
    [a, b] = L(0, -1.55); box(0.08, 0.08, 0.6, a, 0.4, b, DARK, 0.6, r);
  });
}
// a belt loader with its conveyor raised to a hold door sill at height sh, x0 = the fuselage side
function beltLoader(x0, z, sh) {
  const len = 7.2, rise = sh - 0.7, ang = Math.atan2(rise, len - 1.2);
  // chassis running out from the fuselage (+x), the belt sloping down away from the door
  box(6.4, 0.55, 1.8, x0 + 0.6 + 3.2 + 0.4, 0.35, z, WHITE, 0.55, 0);
  box(1.4, 1.35, 1.6, x0 + 6.8, 0.9, z + 0.0, WHITE, 0.55, 0);                         // driver's seat and canopy at the outer end
  box(1.5, 0.06, 1.7, x0 + 6.8, 2.25, z, WHITE, 0.55, 0); box(0.16, 0.1, 0.16, x0 + 6.8, 2.31, z, BEACON, 0.3, 0, 1);
  const rail = new THREE.BoxGeometry(len, 0.32, 0.06); rail.translate(len / 2, 0.15, 0);
  for (const dz of [-0.5, 0.5]) add(rail.clone(), M(x0 + 0.05, sh - 0.02, z + dz, 0, 0, -ang), 0xd6d9dc, 0.5);
  add(new THREE.BoxGeometry(len, 0.18, 0.95).translate(len / 2, 0, 0), M(x0 + 0.05, sh - 0.02, z, 0, 0, -ang), 0x232425, 0.8);   // the belt (dark rubber)
  box(0.25, rise * 0.7, 0.25, x0 + 2.5, 0.8, z, GREY, 0.5);                            // lift strut
  for (const [dx, dz] of [[1.6, -0.75], [1.6, 0.75], [6.3, -0.75], [6.3, 0.75]]) wheel(0.33, 0.24, x0 + dx, 0, z + dz, Math.PI / 2);
  box(0.4, 0.25, 0.3, x0 + 0.4, sh - 0.3, z - 0.2, 0x2a2b2c, 0.7);                     // bags on the belt
  box(0.5, 0.3, 0.35, x0 + 2.2, sh - 0.85, z + 0.1, 0x6b1d1d, 0.6);
}
function cateringTruck(x0, z, sill) {   // high-loader: cab and chassis out from the aircraft, the box lifted to the door
  const boxL = 5.6, bx = x0 + 0.25 + boxL / 2;
  box(boxL, 2.5, 2.4, bx, sill - 0.05, z, WHITE, 0.45, 0);
  box(boxL + 0.02, 0.18, 2.42, bx, sill + 1.9, z, 0xc8102e, 0.5, 0);   // a plain red band (no caterer's name)
  box(1.2, 0.08, 2.6, x0 + 0.65, sill - 0.12, z, 0xb9bcbf, 0.4, 0);    // the platform bridging to the door
  box(7.0, 0.7, 2.3, x0 + 4.0, 0.5, z, 0x3a3c3e, 0.6, 0);             // chassis
  { const dx = 4.0, dy = sill - 1.3, l = Math.hypot(dx, dy), a = Math.atan2(dy, dx);   // scissor arms, crossed, both sides
    for (const sz of [-0.9, 0.9]) for (const sa of [-1, 1]) add(new THREE.BoxGeometry(l, 0.12, 0.12), M(x0 + 3.2, 1.25 + dy / 2, z + sz, 0, 0, a * sa), 0x8a8d90, 0.4); }
  box(2.1, 2.3, 2.35, x0 + 8.4, 0.75, z, WHITE, 0.45, 0);              // cab
  box(0.05, 0.9, 2.1, x0 + 9.46, 1.85, z, GLASS, 0.08, 0);
  box(0.16, 0.1, 0.16, x0 + 8.4, 3.05, z, BEACON, 0.3, 0, 1);
  for (const [dx, dz] of [[1.2, -1.0], [1.2, 1.0], [5.0, -1.0], [5.0, 1.0], [8.4, -1.0], [8.4, 1.0]]) wheel(0.48, 0.32, x0 + dx, 0, z + dz, Math.PI / 2);
}
function hydrantDispenser(x, z) {   // JFK and Changi refuel from hydrants: a small dispenser truck with a lifting deck
  box(2.3, 1.1, 6.2, x, 0.55, z, WHITE, 0.5, 0);
  box(2.25, 1.6, 1.9, x, 0.9, z - 2.4, WHITE, 0.5, 0); box(2.1, 0.8, 0.05, x, 1.65, z - 3.36, GLASS, 0.08, 0);
  box(2.1, 0.12, 2.6, x, 2.6, z + 1.3, 0xb9bcbf, 0.4, 0);   // deck
  for (const dx of [-1, 1]) box(0.05, 0.9, 2.6, x + dx * 1.02, 2.7, z + 1.3, 0xb9bcbf, 0.45, 0);   // deck rails
  box(0.16, 0.1, 0.16, x, 2.5, z - 2.4, BEACON, 0.3, 0, 1);
  const hose = new THREE.CylinderGeometry(0.07, 0.07, 3.4, 8); hose.rotateZ(Math.PI / 2); add(hose, M(x + 2.6, 0.1, z + 1.0), 0x111111, 0.6);   // to the hydrant pit
  box(0.7, 0.04, 0.7, x + 4.4, 0.0, z + 1.0, 0x55585a, 0.4, 0);   // pit lid
  for (const [dx, dz] of [[-1.0, -2.2], [1.0, -2.2], [-1.0, 2.0], [1.0, 2.0]]) wheel(0.45, 0.3, x + dx, 0, z + dz);
}
function pushbackTug(x, z) {   // a big low tug parked in front of the nose, waiting
  box(2.9, 1.2, 6.2, x, 0.35, z, YEL, 0.55, 0);
  box(1.4, 0.7, 1.5, x - 0.6, 1.55, z + 2.0, YEL, 0.55, 0); box(1.3, 0.5, 0.05, x - 0.6, 1.65, z + 1.26, GLASS, 0.08, 0);
  box(0.16, 0.1, 0.16, x - 0.6, 2.27, z + 2.0, BEACON, 0.3, 0, 1);
  box(2.95, 0.3, 0.25, x, 0.35, z - 3.15, DARK, 0.7, 0);   // bumper
  for (const [dx, dz] of [[-1.35, -2.2], [1.35, -2.2], [-1.35, 2.2], [1.35, 2.2]]) wheel(0.55, 0.45, x + dx, 0, z + dz);
}
function gpu(x, z) {   // ground power unit and its cable to the receptacle under the nose
  box(1.3, 1.15, 2.2, x, 0.3, z, 0x2d6a3e, 0.55, 0); box(1.32, 0.12, 2.22, x, 1.45, z, DARK, 0.6, 0);
  for (const [dx, dz] of [[-0.6, -0.8], [0.6, -0.8], [-0.6, 0.8], [0.6, 0.8]]) wheel(0.25, 0.16, x + dx, 0, z + dz);
  const c = new THREE.CylinderGeometry(0.04, 0.04, Math.hypot(x, z + 2.6), 6); c.rotateX(Math.PI / 2); add(c, M(x / 2, 0.08, (z - 2.6) / 2, Math.atan2(x, z + 2.6)), 0x111111, 0.6);
}
function van(x, z, ry) {
  vehicle(x, z, ry, (L, r) => {
    let [a, b] = L(0, 0); box(2.0, 1.9, 5.2, a, 0.4, b, WHITE, 0.4, r);
    [a, b] = L(0, -2.62); box(1.8, 0.75, 0.04, a, 1.35, b, GLASS, 0.06, r);
    for (const s of [-1, 1]) { [a, b] = L(s * 1.01, -1.6); box(0.03, 0.6, 1.0, a, 1.45, b, GLASS, 0.06, r); }
    [a, b] = L(0, 0); box(2.02, 0.2, 5.22, a, 0.7, b, HI, 0.5, r);   // reflective band
    [a, b] = L(0, -0.5); box(0.9, 0.1, 0.2, a, 2.3, b, BEACON, 0.3, r, 1);
    for (const [lx, lz] of [[-0.9, -1.7], [0.9, -1.7], [-0.9, 1.7], [0.9, 1.7]]) { [a, b] = L(lx, lz); wheel(0.36, 0.24, a, 0, b, r); }
  });
}
function cone(x, z) {
  const g = new THREE.ConeGeometry(0.17, 0.62, 10); g.translate(0, 0.33, 0); add(g, M(x, 0, z), ORANGE, 0.55);
  const b = new THREE.CylinderGeometry(0.115, 0.135, 0.1, 10); b.translate(0, 0.31, 0); add(b, M(x, 0, z), 0xe8e8e2, 0.3);   // reflective collar
  box(0.42, 0.04, 0.42, x, 0, z, ORANGE, 0.6);
}
function chocks(x, z) { for (const dz of [-0.55, 0.55]) box(0.35, 0.18, 0.2, x, 0, z + dz, YEL, 0.6); }
function person(x, z, ry, vest = HI) {   // ground crew: dark trousers, hi-vis vest with silver bands, ear defenders
  vehicle(x, z, ry, (L, r) => {
    let [a, b] = L(0, 0);
    for (const s of [-1, 1]) { [a, b] = L(s * 0.1, 0); box(0.14, 0.82, 0.16, a, 0.04, b, 0x1f2328, 0.8, r); }
    [a, b] = L(0, 0); box(0.42, 0.6, 0.25, a, 0.86, b, vest, 0.6, r);
    box(0.43, 0.05, 0.26, a, 1.0, b, 0xd7dadc, 0.25, r); box(0.43, 0.05, 0.26, a, 1.25, b, 0xd7dadc, 0.25, r);
    for (const s of [-1, 1]) { [a, b] = L(s * 0.27, 0); box(0.1, 0.55, 0.12, a, 0.88, b, vest, 0.6, r); }
    const h = new THREE.SphereGeometry(0.11, 10, 8); [a, b] = L(0, 0); add(h, M(a, 1.6, b), 0x8d6a52, 0.6);
    box(0.26, 0.1, 0.06, a, 1.58, b, 0x202020, 0.5, r + Math.PI / 2);   // ear defenders
    box(0.05, 0.04, 0.05, a, 0.0, b, 0x111111, 0.8, r);
  });
}

export function buildGse() {
  P.length = C.length = R.length = E.length = N.length = I.length = 0; base = 0; FOOT.length = 0;
  const sh1 = 2.25, sh2 = 2.25;
  beltLoader(1.95, 3.0, sh1);              // forward hold
  beltLoader(1.95, 17.5, sh2);             // aft hold
  baggageTug(9.6, 8.5, Math.PI);           // the bag train waiting by the aft loader, along the fuselage
  bagCart(9.6, 12.0, Math.PI, 3); bagCart(9.6, 15.2, Math.PI, 11); bagCart(9.6, 18.4, Math.PI, 27);
  cateringTruck(1.8, 24.5, 3.75);          // rear right door
  hydrantDispenser(10.6, 13.5);            // under the right wing, by the refuel panel
  pushbackTug(0, -11.5);
  gpu(-2.6, -4.4);
  van(-9.5, 26.0, 0.25);
  for (const [cx, cz] of [[-17.2, 13.8], [17.2, 13.8], [-5.6, 4.6], [5.6, 4.6], [0, 34.5], [-6.2, 12.6], [6.2, 12.6]]) cone(cx, cz);
  chocks(0, 0); chocks(-3.85, 12.5); chocks(3.85, 12.5);
  person(7.0, 2.2, -Math.PI / 2); person(7.4, 18.6, -Math.PI / 2 - 0.4); person(0.9, -5.6, Math.PI, ORANGE); person(8.6, 12.0, -0.3); person(10.6, 9.6, Math.PI * 0.8, ORANGE);
  const g = takeGeometry();
  const m = gseMaterial();
  const mesh = new THREE.Mesh(g, m); mesh.name = 'ground handling'; mesh.castShadow = true; mesh.receiveShadow = true;
  mesh.userData.ao = aoTexture();
  return mesh;
}
function takeGeometry() {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.setAttribute('gr', new THREE.Float32BufferAttribute(R.map((r, i) => [r, E[i]]).flat(), 2));
  g.setIndex(I); g.computeBoundingSphere(); return g;
}
let _mat = null;
function gseMaterial() {
  if (_mat) return _mat;
  _mat = worldMaterial({ name: 'gse', attributes: 'attribute vec3 color; attribute vec2 gr;', varyings: 'varying vec3 vC; varying vec2 vGr;', vert: 'vC = color; vGr = gr;',
    uniforms: { beat: { value: 0 } }, decl: 'uniform float beat;',
    frag: `alb = vC * 0.92; rough = vGr.x;
      // grime: lower parts dustier, a little wear on edges
      alb *= 0.86 + 0.14 * smoothstep(0.0, 1.2, vW.y) * (0.8 + 0.2 * n21(vW.xz * 3.0 + vW.y));
      if (vGr.y > 1.5) emis = vec3(1.0, 0.95, 0.85) * 6.0 * (0.15 + night);   // headlights
      else if (vGr.y > 0.5) { float f = step(0.5, fract(beat + h21(floor(vW.xz * 0.5)) * 0.5)); emis = vec3(1.0, 0.55, 0.08) * (0.4 + 7.0 * f) * (0.3 + night); }` });
  return _mat;
}
// apron traffic: vehicles driving the service road behind the stand (two lanes, opposite ways), each its own mesh
// moved every frame by the world (x along the road in the stand frame)
export function buildTraffic() {
  const out = [];
  const make = (fn) => { P.length = C.length = R.length = E.length = N.length = I.length = 0; base = 0; FOOT.length = 0; fn(); const m = new THREE.Mesh(takeGeometry(), gseMaterial()); m.castShadow = true; return m; };
  const lights = (x, z, y = 0.75) => { for (const s of [-1, 1]) box(0.22, 0.14, 0.05, x + s * 0.55, y, z, 0xffffff, 0.2, 0, 2); };
  // a bag train: tug and two carts, built along -z (its nose at -z)
  out.push({ mesh: make(() => { baggageTug(0, 0, 0); lights(0, -1.33, 0.7); bagCart(0, 3.4, 0, 5); bagCart(0, 6.6, 0, 19); }), speed: 6.5, lane: 0, off: 0 });
  out.push({ mesh: make(() => { van(0, 0, 0); lights(0, -2.64, 0.9); }), speed: 8.5, lane: 1, off: 50 });
  out.push({ mesh: make(() => { baggageTug(0, 0, 0); lights(0, -1.33, 0.7); bagCart(0, 3.4, 0, 41); }), speed: 7, lane: 1, off: 120 });
  return out;
}
// contact shadows (ambient occlusion) on the apron under every wheel, vehicle, cone and person, and under the parked
// aircraft (its tyres, the long soft shade under the fuselage, the nacelles): what keeps things from looking pasted
// on, above all under an overcast sky. Stand frame, x -25..25, z -20..40 (0.1 m a pixel).
export const AO_BOX = [-25, -20, 50, 60];
function aoTexture() {
  const PX = 10, W = AO_BOX[2] * PX, H = AO_BOX[3] * PX, cv = document.createElement('canvas'); cv.width = W; cv.height = H; const c = cv.getContext('2d');
  c.fillStyle = '#000'; c.fillRect(0, 0, W, H);
  const X = (x) => (x - AO_BOX[0]) * PX, Z = (z) => (z - AO_BOX[1]) * PX;
  const rect = (x, z, w, d, ry, a, blur) => { c.save(); c.filter = `blur(${blur}px)`; c.globalAlpha = a; c.translate(X(x), Z(z)); c.rotate(-ry); c.fillStyle = '#fff'; c.fillRect(-w * PX / 2, -d * PX / 2, w * PX, d * PX); c.restore(); };
  const ell = (x, z, rx, rz, a, blur) => { c.save(); c.filter = `blur(${blur}px)`; c.globalAlpha = a; c.fillStyle = '#fff'; c.beginPath(); c.ellipse(X(x), Z(z), rx * PX, rz * PX, 0, 0, 7); c.fill(); c.restore(); };
  c.globalCompositeOperation = 'lighten';
  ell(0, 13, 2.6, 19, 0.38, 26);                                  // under the fuselage
  for (const s of [-1, 1]) { ell(s * 5.6, 9, 1.6, 3.4, 0.32, 14); ell(s * 10, 13, 6, 3.2, 0.14, 30); }   // nacelles, wing roots
  ell(0, 0, 0.5, 0.45, 0.9, 3); for (const s of [-1, 1]) { ell(s * 3.6, 12.5, 0.6, 0.75, 0.9, 3); ell(s * 4.1, 12.5, 0.6, 0.75, 0.9, 3); }   // tyres
  for (const [x, z, w, d, ry, a] of FOOT) rect(x, z, w * 1.08, d * 1.08, ry, a, Math.max(2, Math.min(w, d) * PX * 0.12));
  const t = new THREE.CanvasTexture(cv); t.flipY = false; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; return t;
}
