// The escort: three black airport cars, light bars on, that go wherever you drive your own (JFK, from the ground station).
// Each one follows the car ahead of it as a driver does. It steers along the tracks that car has left, looking a little
// further ahead the faster it goes; it keeps a time gap (the "intelligent driver" model used in traffic research), sets
// off a moment after the car in front, brakes for bends, for each other and for aircraft that cross the road, and backs
// up when the car ahead backs into it.
// The same model as your car (car.js) in black with blacked-out windows, without the interior nobody can see; geometry
// and shaders are shared with it.
import * as THREE from 'three';
import { U } from './shade.js';
import { APT } from './airport.js';
import { STATION } from './apt/jfk-station.js';
import { material, EvSound, SRC } from './car.js';
import { CarLights } from './carLights.js';

const D = Math.PI / 180, L = 2.999, LEN = 4.75, STEP = 0.25, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), wrap = (a) => ((a % 360) + 540) % 360 - 180;

// do two cars touch t seconds from now, each going on as it goes? (separating axes of the two boxes)
const box = (c, t) => { const w = (c.v / L) * Math.tan((c.steer * (c.own ? -1 : 1)) * D), h = c.hdg * D + w * t, m = c.hdg * D + (w * t) / 2; return [c.e + Math.sin(m) * c.v * t, c.n + Math.cos(m) * c.v * t, Math.sin(h), Math.cos(h)]; };
function touch(a, b, t) { const A = box(a, t), B = box(b, t), dx = B[0] - A[0], dy = B[1] - A[1], c = Math.abs(A[2] * B[2] + A[3] * B[3]), s = Math.abs(A[2] * B[3] - A[3] * B[2]), HL = 2.42, HW = 1.05;
  for (const q of [A, B]) if (Math.abs(dx * q[2] + dy * q[3]) > HL + HL * c + HW * s || Math.abs(dx * q[3] - dy * q[2]) > HW + HW * c + HL * s) return false; return true; }

// the tracks a car leaves: a point every 25 cm, with the distance along; reversing takes them back
class Track {
  constructor() { this.P = []; this.cut = 0; }
  start(pts) { this.P = []; this.cut = 0; for (const [e, n] of pts) this.add(e, n); }
  add(e, n) { const l = this.P[this.P.length - 1]; this.P.push([e, n, l ? l[2] + Math.hypot(e - l[0], n - l[1]) : 0]); }
  follow(c) {
    const P = this.P, h = c.hdg * D; if (!P.length) return this.add(c.e, c.n);
    if (c.v < -0.02) { while (P.length > 40 && (P[P.length - 1][0] - c.e) * Math.sin(h) + (P[P.length - 1][1] - c.n) * Math.cos(h) > 0) P.pop(); return; }
    const l = P[P.length - 1], dx = c.e - l[0], dy = c.n - l[1], d = Math.hypot(dx, dy); if (d < STEP || dx * Math.sin(h) + dy * Math.cos(h) < 0) return;
    for (let k = STEP; k < d; k += STEP) this.add(l[0] + (dx * k) / d, l[1] + (dy * k) / d); if (P.length > 4200) { P.splice(0, 1200); this.cut += 1200; }
  }
}

class Escort {
  constructor(i) { this.i = i; this.e = this.n = this.hdg = this.v = this.a = this.steer = this.spin = 0; this.tilt = [0, 0, 0, 0]; this.track = new Track(); this.q = 0; this.side = i % 2 ? -0.18 : 0.18; this.S = { on: { value: 0 }, brake: { value: 0 }, inside: { value: 0 } }; this.MAT = { value: new THREE.Matrix4() }; this.group = new THREE.Group(); }
  build(car) {
    const K = { S: this.S, MAT: this.MAT, POL: { a: { value: 0 }, b: { value: 0 }, cab: { value: new THREE.Vector3() } }, AMB: { a: { value: 0 }, b: { value: 0 } }, paint: [0.0065, 0.0068, 0.0075], tint: 1 }, mats = new Map(), mat = (o) => { const g = o.userData.g, k = g + SRC.get(o.geometry).name; if (!mats.has(k)) mats.set(k, material(SRC.get(o.geometry), g, K)); return mats.get(k); };
    const copy = (o) => { const m = new THREE.Mesh(o.geometry, mat(o)); m.position.copy(o.position); m.quaternion.copy(o.quaternion); m.scale.copy(o.scale); m.frustumCulled = false; if (m.material.transparent) m.renderOrder = 22; else m.layers.enable(1); return m; };
    const body = (this.body = new THREE.Group()); this.group.add(body); for (const o of car.body.children) if (o.isMesh && SRC.has(o.geometry) && o.userData.g === 'body') body.add(copy(o));
    this.wheels = car.wheels.map((W) => { const p = new THREE.Group(), q = new THREE.Group(), w = new THREE.Group(); p.position.copy(W.p.position); if (W.r) q.rotation.y = Math.PI; W.w.traverse((o) => { if (o.isMesh && SRC.has(o.geometry)) w.add(copy(o)); }); q.add(w); p.add(q); this.group.add(p); return { p, w, front: W.front, r: W.r }; });
    for (const o of [car.pf, car.pr]) { const m = new THREE.Mesh(o.geometry, o.material); m.position.copy(o.position); m.rotation.copy(o.rotation); body.add(m); }
    this.lt = new CarLights(body, K); this.lt.bar = true; this.lt.q = 1; this.lt.t = this.i * 0.31; this.glow = glow(this.S, K); this.group.add(this.glow); body.traverse((o) => { o.frustumCulled = false; });
  }
  set(p, hdg) { this.e = p[0]; this.n = p[1]; this.hdg = hdg; this.v = this.a = this.steer = 0; this.tilt = [0, 0, 0, 0]; this.q = 0; this.cut = 0; const h = hdg * D; this.track.start([...Array(48)].map((_, k) => [p[0] - Math.sin(h) * (47 - k) * STEP, p[1] - Math.cos(h) * (47 - k) * STEP])); }
  drive(dt, P, others, obs, active, wet) {   // P: the car ahead
    const T = P.track.P, h = this.hdg * D, sn = Math.sin(h), cs = Math.cos(h), v = this.v, s = Math.abs(v), grip = 1 - 0.3 * wet; if (!T.length) return;
    // where it is on those tracks
    if (P.track.cut !== this.cut) { this.q -= Math.max(0, P.track.cut - this.cut); this.cut = P.track.cut; } let q = clamp(this.q, 0, T.length - 1); const d2 = (i) => (T[i][0] - this.e) ** 2 + (T[i][1] - this.n) ** 2; { let best = d2(q), w = q; for (let i = Math.max(0, q - 12); i <= Math.min(T.length - 1, q + 48); i++) { const x = d2(i); if (x < best) { best = x; w = i; } } q = w; this.q = q; this.lost = best > 196 ? (this.lost || 0) + dt : 0; }
    if (this.lost > 2.5 && T.length > 60) { const k = Math.max(4, Math.min(q, T.length - 60)), a = T[k], b = T[k - 4]; this.set([a[0], a[1]], ((Math.atan2(a[0] - b[0], a[1] - b[1]) / D) + 360) % 360); this.q = k; this.cut = P.track.cut; this.lost = 0; return; }   // knocked off the road: back onto it
    const end = T[T.length - 1], ph = P.hdg * D, gap = end[2] - T[q][2] + Math.max(0, (P.e - end[0]) * Math.sin(ph) + (P.n - end[1]) * Math.cos(ph)) - LEN;
    const point = (m) => { const i = Math.round(q + m / STEP); if (i < T.length) return T[i]; const over = (i - T.length + 1) * STEP; return [end[0] + Math.sin(ph) * over, end[1] + Math.cos(ph) * over]; };
    // ---- how fast
    const V = P.v, back = (V < -0.05 && gap < 2.0) || (gap < 0.7 && V < 0.3); let a;
    if (back) { const tgt = -Math.min(4, Math.max(0, -V) + (gap < 1.2 ? 0.7 : 0)); a = clamp((tgt - v) * 4, -4, 4); }
    else {
      const want = 2.6 + Math.max(0, v * 0.85 + (v * (v - V)) / (2 * Math.sqrt(3.4 * 4.5))); a = 4.3 * grip * (1 - (Math.max(0, v) / 61) ** 4 - (want / Math.max(0.4, gap)) ** 2);
      {   // the bend it is in and the ones it sees coming: no faster than they allow, and power only once it is through
        const b = Math.max(4, Math.min(s * 1.5, 50)), Q = [0, 0.3, 0.65, 1].map((k) => point(b * k)), dir = (i) => Math.atan2(Q[i + 1][0] - Q[i][0], Q[i + 1][1] - Q[i][1]) / D; let bend = Math.tan(Math.max(0, Math.min(33, Math.abs(this.need || 0)) - 2.2) * D) / L; for (const i of [0, 1]) bend = Math.max(bend, (Math.max(0, Math.abs(wrap(dir(i + 1) - dir(i))) - 2.5) * D) / (b * 0.34));
        const lim = Math.sqrt((5.8 * grip) / Math.max(1e-4, bend)); if (v > lim) a = Math.min(a, (lim - v) * 2.6); else if (s > 3) a = Math.min(a, (lim - v) * 1.4); }
      // anything right in front: another car, or an aircraft on the road
      for (const o of others) { if (o === this) continue; const dx = o.e - this.e, dy = o.n - this.n, y = dx * sn + dy * cs, x = dx * cs - dy * sn; if (y < 1 || y > 6 + (v * v) / 9 + s * 0.4 || Math.abs(x) > 1.95) continue; const g = y - (Math.abs(wrap(o.hdg - this.hdg)) > 50 && Math.abs(wrap(o.hdg - this.hdg)) < 130 ? 3.4 : LEN), dv = v - o.v * Math.cos((o.hdg - this.hdg) * D); if (g < 1.3) a = Math.min(a, v > 0.05 ? -8 : 0); else if (dv > 0) a = Math.min(a, -(dv * dv) / (2 * Math.max(0.3, g - 1.3))); }
      // and nobody clips anybody: where will the two cars be in a third and two thirds of a second?
      if (v > 0.1) for (const o of others) { if (o === this || Math.abs(o.e - this.e) + Math.abs(o.n - this.n) > 14 ) continue; if (touch(this, o, 0) ? (o.e - this.e) * sn + (o.n - this.n) * cs > 0 : touch(this, o, 0.33) || touch(this, o, 0.66) || touch(this, o, 0.95)) a = Math.min(a, -8.5); }
      if (obs && s + gap > 4) for (const m of [4.2, 5.5 + (v * v) / 10 + s * 0.3]) { if (m > gap + 2) break; const p = point(m); if (obs.moving(p[0], p[1])) { a = Math.min(a, v > 0.1 ? -(v * v) / (2 * Math.max(0.4, m - 3.6)) - 0.5 : 0); break; } }
      if (s < 0.06 && gap < 3.6 && V < 0.4) a = Math.min(a, 0);   // standing: it moves off once there is room, not inch by inch
    }
    a = clamp(a, -8.6 * grip, 4.4 * grip); this.a0 = (this.a0 || 0) + (a - (this.a0 || 0)) * (1 - Math.exp(-dt / (a < this.a0 ? 0.10 : 0.28)));   // a foot, not a computer
    let nv = v + this.a0 * dt; if (!back && nv < 0) nv = v < -0.05 ? Math.min(0, v + 5 * dt) : 0; if (back && nv > 0 && v <= 0) nv = 0; if (!back && a <= 0 && s < 0.12) nv = 0; this.v = nv;
    // ---- where to
    const rx = this.e - sn * 1.5, ry = this.n - cs * 1.5, look = clamp(3.4 + 0.46 * s, 3.6, 24); let tgt;
    if (nv < -0.02) { const O = this.track.P, p = O[Math.max(0, O.length - 1 - Math.round(5 / STEP))], x = (p[0] - rx) * cs - (p[1] - ry) * sn, y = (p[0] - rx) * sn + (p[1] - ry) * cs, al = Math.atan2(x, -y); tgt = Math.atan((2 * L * Math.sin(al)) / Math.max(2.5, Math.hypot(x, y))) / D; }
    else { const p = point(look), p0 = point(Math.max(0, look - 1.5)), pa = Math.atan2(p[0] - p0[0], p[1] - p0[1]), k = this.side * clamp((s - 3) / 5, 0, 1), tx = p[0] + Math.cos(pa) * k - rx, ty = p[1] - Math.sin(pa) * k - ry, x = tx * cs - ty * sn, y = tx * sn + ty * cs, dd = Math.hypot(x, y); tgt = s < 0.05 ? this.steer : Math.atan((2 * L * (x / Math.max(0.5, dd))) / Math.max(2.5, dd)) / D; }
    this.need = tgt; const lim = Math.min(33, (Math.atan((L * 7.8 * grip) / Math.max(1, nv * nv)) / D) * 1.05); this.steer += clamp(clamp(tgt, -lim, lim) - this.steer, -70 * dt, 70 * dt);
    const w = ((nv / L) * Math.tan(this.steer * D)) / D, h0 = (this.hdg + (w * dt) / 2) * D, ds = nv * dt, off = nv * Math.tan(this.steer * D) * 0.5 * dt; this.e += Math.sin(h0) * ds + Math.cos(h0) * off; this.n += Math.cos(h0) * ds - Math.sin(h0) * off; this.hdg = (this.hdg + w * dt + 360) % 360; this.spin += ds / 0.363; this.track.follow(this);
    { const X = this.tilt, acc = (nv - v) / Math.max(dt, 1e-3), lat = nv * w * D, sp = (i, x) => { X[i + 2] += ((x - X[i]) * 110 - X[i + 2] * 13) * dt; X[i] += X[i + 2] * dt; }; this.a += (clamp(acc, -9, 6) - this.a) * Math.min(1, dt * 8); sp(0, this.a * 0.28 * D); sp(1, lat * 0.34 * D); }
    this.gap = gap; this.S.brake.value += ((active && (this.a0 < -0.7 || s < 0.15) ? 1 : 0) - this.S.brake.value) * Math.min(1, dt * 16);
  }
  pose(dt, on) {
    const G = this.group, B = this.body; this.S.on.value += ((on ? 1 : 0.35) - this.S.on.value) * Math.min(1, dt * 4 + 0.02); this.lt.step(dt); G.position.set(this.e, 0.005, -this.n); G.rotation.set(0, Math.PI - this.hdg * D, 0); B.rotation.set(-this.tilt[0], 0, -this.tilt[1]);
    for (const W of this.wheels) { W.p.rotation.y = W.front ? -this.steer * D : 0; W.w.rotation.x = W.r ? -this.spin : this.spin; } G.updateMatrixWorld(true); this.MAT.value.copy(B.matrixWorld).invert();
  }
}
// what the head lamps and the bar throw on the ground (the world's own lamp places are taken by your aircraft and your car)
let glowGeo = null; function glow(S, K) {
  glowGeo ??= new THREE.PlaneGeometry(18, 46, 1, 1).rotateX(-Math.PI / 2).translate(0, 0, 14);
  const m = new THREE.Mesh(glowGeo, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -20, uniforms: { on: S.on, bk: S.brake, a: K.AMB.a, b: K.AMB.b, r: K.POL.a, u: K.POL.b, dusk: U.dusk },
    vertexShader: 'varying vec3 p; void main(){ p = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying vec3 p; uniform float on, bk, a, b, r, u, dusk; vec3 pt(vec3 l, vec3 c){ vec3 d = l - p; float q = dot(d, d) + 0.4; return c * max(d.y, 0.0) / (q * sqrt(q)); }
      vec3 beam(vec3 l, float s){ vec3 d = p - l; float q = dot(d, d) + 0.5, c = dot(d / sqrt(q), normalize(vec3(s * 0.02, -0.055, 1.0))); return vec3(1.0, 0.97, 0.92) * 560.0 * smoothstep(cos(0.45), cos(0.12), c) * l.y / (q * sqrt(q)); }
      void main(){ if (dusk < 0.01) discard; vec3 e = (beam(vec3(0.72, 0.72, 2.45), 1.0) + beam(vec3(-0.72, 0.72, 2.45), -1.0)) * on; vec3 am = vec3(1.0, 0.30, 0.01) * (a + b) * 15.0; e += pt(vec3(0.0, 0.9, 3.0), am + vec3(0.02, 0.1, 1.1) * r * 14.0 + vec3(1.0, 0.02, 0.02) * u * 14.0) + pt(vec3(0.0, 0.9, -2.9), am + vec3(1.0, 0.03, 0.02) * (0.5 + 3.0 * bk) * on);
        float ed = smoothstep(9.0, 5.5, abs(p.x)) * smoothstep(37.0, 26.0, p.z) * smoothstep(-9.0, -5.5, p.z); gl_FragColor = vec4(e * 0.10 * ed * dusk, 1.0); }` })); m.position.y = 0.055; m.renderOrder = 4; m.name = 'escort lamplight'; return m;
}

export class Convoy {
  constructor(world, car, audio) { this.w = world; this.getCar = car; this.audio = audio; this.cars = []; this.track = new Track(); this.on = false; }
  // your car stands at the head of the line at the station, the escorts behind it
  place() { const c = this.getCar(); if (!c) return; c.track = this.track; const at = (k) => STATION.line[k], h = STATION.hdg * D; this.track.start([...Array(110)].map((_, k) => [at(0).p[0] - Math.sin(h) * (109 - k) * STEP, at(0).p[1] - Math.cos(h) * (109 - k) * STEP])); this.cars.forEach((E, i) => { E.set(at(i + 1).p, at(i + 1).hdg); E.track.start([...Array(110)].map((_, k) => [E.e - Math.sin(h) * (109 - k) * STEP, E.n - Math.cos(h) * (109 - k) * STEP])); }); }
  solid(e, n) { if (!this.on) return false; for (const c of this.cars) { const dx = e - c.e, dy = n - c.n; if (dx * dx + dy * dy > 9) continue; const h = c.hdg * D; if (Math.abs(dx * Math.sin(h) + dy * Math.cos(h)) < 2.4 && Math.abs(dx * Math.cos(h) - dy * Math.sin(h)) < 1.0) return true; } return false; }
  step(dt, riding) {
    const c = this.getCar(), here = APT === 'KJFK' && c?.ready && !c.away;
    if (!here) { if (this.on) { this.on = false; for (const E of this.cars) E.group.visible = false; this.snd?.set(0, 0, 0, true, 0); } return; }
    if (this.cars.length < 3) {   // made one per picture, once
      const E = new Escort(this.cars.length); E.build(c); this.w.scene.add(E.group); const p = STATION.line[this.cars.length + 1]; this.cars.push(E); E.set(p.p, p.hdg); if (this.cars.length < 3) { E.pose(0, false); return; } this.place(); }
    if (!this.on) { this.on = true; for (const E of this.cars) E.group.visible = true; if (c.track !== this.track) this.place(); }
    this.track.follow(c); const all = [c, ...this.cars], wet = U.wet.value, n = Math.min(6, Math.max(1, Math.ceil(dt / 0.034))), obs = c.obs, cp = U.camPos.value; let near = null, nd = 1e9;
    if (dt > 0) for (let k = 0; k < n; k++) this.cars.forEach((E, i) => E.drive(dt / n, all[i], all, k ? null : obs, riding, wet));
    for (const E of this.cars) { const d = Math.hypot(cp.x - E.e, cp.z + E.n, cp.y - 1); if (d < nd) { nd = d; near = E; } E.group.visible = d < 2500; E.lt.police = !!c.lt?.police; E.pose(dt, riding || Math.abs(E.v) > 0.1); E.glow.visible = d < 700; }
    const a = this.audio?.(); if (near && a?.ctx?.state === 'running' && (this.snd || Math.abs(near.v) > 0.2)) { this.snd ??= new EvSound(a); const ins = riding && !c.out; this.snd.set(near.v, clamp(near.a / 4.4, -1, 1), wet, ins, c.watching ? clamp(8 / (5 + nd), 0, 1) * (ins ? 0.3 : 0.9) : 0); }
  }
}
