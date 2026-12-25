// The LEAP-1A's thrust reversers. The rear half of the nacelle (the translating sleeve) slides back about 0.64 m and
// uncovers the cascade: a drum of curved vanes held between lengthwise strongbacks. Ten blocker doors swing down
// across the fan duct behind it, so the fan's air is thrown out through the vanes and forward.
// Everything here is in the aircraft's own frame (x right, y up, z aft); nothing is drawn while the sleeve is closed.
import * as THREE from 'three';

const CX = 5.63, CY = 2.066, Z0 = 8.47, STROKE = 0.64, D = Math.PI / 180;   // measured on the model
const TOP = 16, BOT = 173;   // the drum runs from the pylon beam at the top to the latch beam at the bottom, both sides

function builder() {
  const P = [], N = [], UV = [];
  const quad = (a, b, c, d) => {   // counter-clockwise seen from the front
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [d[0] - a[0], d[1] - a[1], d[2] - a[2]], n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...n) || 1;
    for (const p of [a, b, c, a, c, d]) { P.push(...p); N.push(n[0] / l, n[1] / l, n[2] / l); UV.push(0, 0); } };
  return { quad, geo() { const g = new THREE.BufferGeometry(); for (const [k, a, n] of [['position', P, 3], ['normal', N, 3], ['uv', UV, 2]]) g.setAttribute(k, new THREE.Float32BufferAttribute(a, n)); return g; } };
}
const at = (r, deg, z) => [Math.sin(deg * D) * r, Math.cos(deg * D) * r, z];   // round the engine's axis, 0 at the top
// a profile [[r, z], ...] turned about the axis from a0 to a1
function turn(B, prof, a0, a1, n) { for (let i = 0; i < n; i++) { const p = a0 + (a1 - a0) * i / n, q = a0 + (a1 - a0) * (i + 1) / n; for (let k = 0; k + 1 < prof.length; k++) B.quad(at(prof[k][0], p, prof[k][1]), at(prof[k][0], q, prof[k][1]), at(prof[k + 1][0], q, prof[k + 1][1]), at(prof[k + 1][0], p, prof[k + 1][1])); } }

const RO = 1.168, RI = 1.075;   // the drum's outer and inner face
function cascade() {
  const B = builder(), za = Z0 + 0.03, zb = Z0 + STROKE - 0.025, rows = 13, step = (zb - za) / rows;
  for (const s of [-1, 1]) {
    const a0 = s * TOP, a1 = s * BOT;
    // the vanes: the air comes from inside flowing aft and leaves leaning forward, so each one is curled that way
    for (let i = 0; i <= rows; i++) { const z = za + i * step, e = i === 0 || i === rows; turn(B, e ? [[RI, z], [RO, z], [RO, z + 0.014], [RI, z + 0.014]] : [[RI, z + 0.012], [RI + 0.035, z + 0.016], [RI + 0.066, z + 0.008], [RO - 0.004, z - 0.012], [RO - 0.004, z - 0.0075], [RI + 0.066, z + 0.0125]], a0, a1, 44); }
    // the strongbacks: five openings to a basket, a double wall where two baskets meet
    const bays = 40; for (let i = 0; i <= bays; i++) { const a = a0 + (a1 - a0) * i / bays, joint = i % 5 === 0, w = (joint ? 0.011 : 0.0032) / RO / D, h = RO + (joint ? 0.004 : 0);
      B.quad(at(h, a - w, za), at(h, a + w, za), at(h, a + w, zb), at(h, a - w, zb)); for (const q of [-1, 1]) B.quad(at(RI, a + q * w, za), at(h, a + q * w, za), at(h, a + q * w, zb), at(RI, a + q * w, zb)); }
  }
  return B.geo();
}
// the end of the fixed cowl: the rounded lip that turns the air outwards; and the sleeve's own front face
function lip() { const B = builder(); turn(B, [[1.236, Z0 - 0.012], [1.225, Z0 + 0.010], [1.2, Z0 + 0.02], [RO - 0.01, Z0 + 0.03], [1.09, Z0 + 0.02], [1.03, Z0 - 0.02], [0.99, Z0 - 0.09]], TOP - 4, 360 - TOP + 4, 96); return B.geo(); }
function sleeveFace() { const B = builder(); turn(B, [[1.232, Z0 + 0.010], [1.196, Z0 + 0.03], [1.18, Z0 + 0.12], [1.1, Z0 + 0.125], [1.0, Z0 + 0.03], [0.985, Z0 + 0.02]], TOP - 4, 360 - TOP + 4, 96); return B.geo(); }
function door() {   // one blocker door, hinged at the origin, lying aft along the duct when stowed; r is measured down from the hinge
  const B = builder(), L = 0.36, n = 4, half = (k, a) => Math.sin(a * D) * (0.985 - 0.72 * k * L), row = (k) => { const o = []; for (let i = 0; i <= n; i++) { const a = -14.6 + 29.2 * i / n; o.push([half(k, a), (Math.cos(a * D) - 1) * 0.9 * (1 - 0.3 * k), k * L]); } return o; };
  for (let j = 0; j < 4; j++) { const p = row(j / 4), q = row((j + 1) / 4); for (let i = 0; i < n; i++) B.quad(p[i], p[i + 1], q[i + 1], q[i]); }
  return B.geo();
}

export function reversers(root, shade) {
  const mat = (name, c, rough, kind) => { const m = shade(new THREE.MeshStandardMaterial({ name, color: new THREE.Color(c, c, c * 1.03), roughness: rough, metalness: 0 }), false, kind); m.side = THREE.DoubleSide; return m; };
  const mCas = mat('rev-cascade', 0.30, 0.45, 8), mLip = mat('rev-lip', 0.34, 0.5, 9), mDoor = mat('rev-door', 0.10, 0.6, 9);
  const gC = cascade(), gL = lip(), gF = sleeveFace(), gD = door();
  const add = (g, m, p) => { const o = new THREE.Mesh(g, m); o.frustumCulled = false; o.layers.set(1); p.add(o); return o; };
  const units = ['L', 'R'].map((k, i) => {
    const sleeve = []; root.traverse((o) => { if (new RegExp(`^Reverser${k}DoorLEAP`).test(o.name) && !sleeve.includes(o.parent)) sleeve.push(o); });
    const fixed = new THREE.Group(), moving = new THREE.Group(); for (const g of [fixed, moving]) { g.position.set(i ? CX : -CX, CY, 0); g.visible = false; root.add(g); }
    add(gC, mCas, fixed); add(gL, mLip, fixed); add(gF, mLip, moving); const doors = [];
    for (const s of [-1, 1]) for (let d = 0; d < 5; d++) { const h = new THREE.Group(); h.rotation.z = -s * (TOP + 15.5 + d * 31) * D; moving.add(h); const o = add(gD, mDoor, h); o.position.set(0, 0.985, Z0 + 0.04); doors.push(o); }
    return { sleeve: sleeve.map((o) => [o, o.position.z]), fixed, moving, doors, p: 0, drawn: -1 };
  });
  return (l, r, dt) => units.forEach((U, i) => {
    const want = Math.max(0, Math.min(1, (i ? r : l) || 0)); U.p += Math.max(-dt / 1.4, Math.min(dt / 1.4, want - U.p)); if (Math.abs(U.p - U.drawn) < 1e-4) return; U.drawn = U.p;
    const e = U.p * U.p * (3 - 2 * U.p), z = e * STROKE;   // the actuators start and stop gently
    for (const [o, z0] of U.sleeve) o.position.z = z0 + z; U.moving.position.z = z; U.fixed.visible = U.moving.visible = U.p > 0.002;
    const a = Math.max(0, Math.min(1, (e - 0.25) / 0.7)) * 68 * D; for (const d of U.doors) d.rotation.x = a;   // the links pull the doors down over the last part of the travel
  });
}
