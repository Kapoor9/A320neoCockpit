// On foot round the airport (key 9): your eyes 1.72 m above the ground, W A S D to walk, Shift to run, drag to look.
// You can't walk through things. What stands between knee and head height is drawn once into a plan, cell by cell:
// your own aircraft in its own frame (it moves), the vehicles and the jet bridge at the stand, and the buildings.
import * as THREE from 'three';
import { APT } from './airport.js';
import { STATION } from './apt/jfk-station.js';

const EYE = 1.72, LOW = 0.35, HIGH = 1.62, BODY = 0.32;
const key = (x, z) => (x + 32768) * 65536 + (z + 32768);
// every surface of an object that lies between knee and head height, marked on a plan with cells of size s
function plan(roots, s, inv = null, lo = LOW, hi = HIGH) {
  const cells = new Set(), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), M = new THREE.Matrix4(), I = new THREE.Matrix4();
  const seg = (x0, z0, x1, z1) => { const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / (s * 0.7))); if (n > 4000) return; for (let i = 0; i <= n; i++) cells.add(key(Math.floor((x0 + (x1 - x0) * i / n) / s), Math.floor((z0 + (z1 - z0) * i / n) / s))); };
  const tri = () => { const y0 = Math.min(a.y, b.y, c.y), y1 = Math.max(a.y, b.y, c.y); if (y1 < lo || y0 > hi) return;
    for (const h of [lo, (lo + hi) / 2, hi]) { const p = []; for (const [u, v] of [[a, b], [b, c], [c, a]]) if ((u.y - h) * (v.y - h) <= 0 && u.y !== v.y) { const k = (h - u.y) / (v.y - u.y); p.push(u.x + (v.x - u.x) * k, u.z + (v.z - u.z) * k); } if (p.length >= 4) seg(p[0], p[1], p[2], p[3]); }
    if (y0 >= lo && y1 <= hi) { seg(a.x, a.z, b.x, b.z); seg(b.x, b.z, c.x, c.z); } };
  for (const root of roots) { if (!root) continue; root.updateWorldMatrix(true, true); root.traverse((o) => {
    if (!o.isMesh || !o.geometry?.attributes.position) return; const P = o.geometry.attributes.position, ix = o.geometry.index?.array, N = ix ? ix.length : P.count, C = o.isInstancedMesh ? o.count : 1;
    if (N * C > 6e6) return;
    for (let q = 0; q < C; q++) { M.copy(o.matrixWorld); if (o.isInstancedMesh) { o.getMatrixAt(q, I); M.multiply(I); } if (inv) M.premultiply(inv);
      for (let i = 0; i + 2 < N; i += 3) { const at = (k) => (ix ? ix[i + k] : i + k); a.fromBufferAttribute(P, at(0)).applyMatrix4(M); b.fromBufferAttribute(P, at(1)).applyMatrix4(M); c.fromBufferAttribute(P, at(2)).applyMatrix4(M); tri(); } }
  }); }
  return { cells, s, hit: (x, z) => cells.has(key(Math.floor(x / s), Math.floor(z / s))) };
}

export class Obstacles {
  constructor(world) { this.w = world; this.v = new THREE.Vector3(); this.m = new THREE.Matrix4(); }
  // made when you step out (a fraction of a second, once); the aircraft's own part again if its model has arrived since
  ready() {
    const W = this.w; if (!this.site) { this.site = plan([W.buildings], 0.5); }
    if (!this.stand && W.gse?.children.length) this.stand = plan([W.gse], 0.2);
    if (this.model !== W.ownModel && W.ownModel) { this.model = W.ownModel; W.own.updateWorldMatrix(true, true); this.own = plan([W.ownModel], 0.2, new THREE.Matrix4().copy(W.own.matrixWorld).invert()); }
    this.inv = this.m.copy(W.own.matrixWorld).invert();
  }
  at(e, n, noCar = false) {   // is something solid here?
    const W = this.w; if (!noCar && W.car?.solid(e, n)) return true; if (W.convoy?.solid(e, n)) return true; if (this.site?.hit(e, -n)) return true; if (W.gse?.visible && this.stand?.hit(e, -n)) return true;
    const v = this.v.set(e, W.own.position.y, -n).applyMatrix4(this.inv); if (Math.abs(v.x) < 20 && v.z > -8 && v.z < 36 && this.own?.hit(v.x, v.z)) return true;
    for (const a of W.traffic?.sim?.ac || []) { if (a.alt > 3 || !a.m) continue; const dx = e - a.m[0], dy = n - a.m[1]; if (dx * dx + dy * dy > 3600) continue; const h = (a.hdg * Math.PI) / 180, l = dx * Math.sin(h) + dy * Math.cos(h), t = dx * Math.cos(h) - dy * Math.sin(h);   // others: their wheels and engines
      if (Math.hypot(l, Math.abs(t) - 3.8) < 1 || Math.hypot(l - 12.6, t) < 0.6 || (Math.abs(Math.abs(t) - 5.8) < 1.15 && l > 1 && l < 6)) return true; }
    return false;
  }
  // an aircraft here? (for the escort's drivers: wings pass over a car, wheels, engines and fuselage don't)
  moving(e, n) {
    const W = this.w, v = this.v.set(e, W.own.position.y, -n).applyMatrix4(this.inv); if (Math.abs(v.x) < 20 && v.z > -8 && v.z < 36 && this.own?.hit(v.x, v.z)) return true;
    for (const a of W.traffic?.sim?.ac || []) { if (a.alt > 12 || !a.m) continue; const dx = e - a.m[0], dy = n - a.m[1]; if (dx * dx + dy * dy > 2500) continue; const h = (a.hdg * Math.PI) / 180, l = dx * Math.sin(h) + dy * Math.cos(h), t = Math.abs(dx * Math.cos(h) - dy * Math.sin(h)); if ((t < 3.2 && Math.abs(l) < 24) || (t < 8 && l > -3 && l < 8)) return true; }
    return false;
  }
  round(e, n, r) { for (let k = 0; k < 8; k++) if (this.at(e + Math.cos(k * 0.7854) * r, n + Math.sin(k * 0.7854) * r)) return true; return false; }
}

export class Walker {
  constructor(world, obs) { this.world = world; this.obs = obs || new Obstacles(world); this.v = [0, 0]; this.ph = 0; this.step = 0; this.eye = EYE; }
  // where you step out: ahead of the right wing (the jet bridge is on the left), looking at the aircraft
  start(p) {
    if (APT === 'KJFK') { const { p: a, look: l } = STATION.start; this.obs.ready(); p.e = a[0]; p.n = a[1]; p.yaw = (Math.atan2(l[0] - a[0], l[1] - a[1]) * 180) / Math.PI; p.pitch = -3; this.v = [0, 0]; return; }   // at JFK: at the ground station
    this.obs.ready(); const P = this.world.pose, h = (P.hdg * Math.PI) / 180, W = (r, f) => [P.e + Math.cos(h) * r + Math.sin(h) * f, P.n - Math.sin(h) * r + Math.cos(h) * f]; let at = null;
    for (let k = 0; k < 40 && !at; k++) { const q = W(12 + (k % 8) * 0.9, 8 - Math.floor(k / 8) * 3); if (!this.obs.round(q[0], q[1], 0.6)) at = q; } at ??= W(13, 12);
    p.e = at[0]; p.n = at[1]; const t = W(0, -12); p.yaw = (Math.atan2(t[0] - p.e, t[1] - p.n) * 180) / Math.PI; p.pitch = 4; this.v = [0, 0];
  }
  move(dt, p, K, gy) {
    this.obs.inv = this.obs.m.copy(this.world.own.matrixWorld).invert(); if (this.obs.model !== this.world.ownModel || (!this.obs.stand && this.world.gse?.children.length)) this.obs.ready();
    const f = (K.has('w') || K.has('arrowup') ? 1 : 0) - (K.has('s') || K.has('arrowdown') ? 1 : 0), r = (K.has('d') || K.has('arrowright') ? 1 : 0) - (K.has('a') || K.has('arrowleft') ? 1 : 0), run = K.has('shift');
    const y = (p.yaw * Math.PI) / 180, l = Math.hypot(f, r) || 1, sp = run ? 5.2 : 1.7, a = 1 - Math.exp(-dt / 0.12);
    this.v[0] += (((Math.sin(y) * f + Math.cos(y) * r) / l) * sp - this.v[0]) * a; this.v[1] += (((Math.cos(y) * f - Math.sin(y) * r) / l) * sp - this.v[1]) * a;
    const free = (e, n) => !this.obs.round(e, n, BODY), stuck = !free(p.e, p.n), n = Math.max(1, Math.ceil(Math.hypot(...this.v) * dt / 0.15));
    for (let i = 0; i < n; i++) { const de = this.v[0] * dt / n, dn = this.v[1] * dt / n; if (stuck || free(p.e + de, p.n + dn)) { p.e += de; p.n += dn; } else if (free(p.e + de, p.n)) p.e += de; else if (free(p.e, p.n + dn)) p.n += dn; else { this.v[0] = this.v[1] = 0; break; } }   // along a wall you slide
    const s = Math.hypot(...this.v); this.ph += (s * dt) / (run ? 1.15 : 0.74); const k = Math.min(1, s / 1.5), foot = Math.floor(this.ph); if (foot !== this.step) { this.step = foot; if (s > 0.5) this.onStep?.(run ? 1 : 0.55); }
    p.y = gy + EYE - Math.abs(Math.cos(this.ph * Math.PI)) * (run ? 0.05 : 0.024) * k;   // the head rises and falls a little with every step
  }
}

// one footstep on concrete (or a splash on a wet one): made on the spot
export function footstep(audio, vol, wet) {
  const c = audio?.ctx; if (!c || c.state !== 'running') return; const L = 0.16, b = c.createBuffer(1, Math.ceil(c.sampleRate * L), c.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) { const t = i / c.sampleRate; d[i] = (Math.random() * 2 - 1) * (Math.exp(-t / 0.012) + 0.35 * Math.exp(-Math.abs(t - 0.055) / 0.018) + wet * 0.7 * Math.exp(-t / 0.06)); }
  const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); s.buffer = b; f.type = 'bandpass'; f.frequency.value = (wet > 0.3 ? 1900 : 620) * (0.9 + Math.random() * 0.2); f.Q.value = 0.6; g.gain.value = 0.10 * vol; s.connect(f).connect(g).connect(audio.talk || c.destination); s.start();
}
