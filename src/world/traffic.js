// Moving traffic with real logic.
// Aircraft: the movements (push-back, taxi, runways, arrivals) come from trafficSim.js; this file draws them.
// Cars: drive the highways and roads in their lanes at road speeds, keeping a gap to the car in front.
// Lights at night: navigation lights, red beacons, white strobes on the runway, taxi and landing lights, car lights.
import * as THREE from 'three';
import { Fleet } from './fleet.js';
const A320L = { x: 17.7, y: 4.2, z: 17.9, tz: 32.4, ty: 5.1, top: 5.95, topz: 12.5 }, _col = new THREE.Color();
import { ROADS } from './airport.js';
import { TrafficSim } from './trafficSim.js';
import { LIVERIES } from './models.js';
import { LightSet } from './lights.js';
import { worldMaterial } from './shade.js';

const rnd = Math.random, pick = (a) => a[(rnd() * a.length) | 0];
const fwd = (h) => [Math.sin((h * Math.PI) / 180), Math.cos((h * Math.PI) / 180)];
const hdgOf = (dx, dy) => ((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360;
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const N_AC = 12;

export class Traffic {
  constructor(world, parked) {
    this.world = world; this.t = 0;
    this.sim = new TrafficSim({ n: N_AC, busy: parked.userData.stands || [] });   // who goes where, and when (trafficSim.js)
    // moving traffic: A320s and 737 MAXs (they use any stand; wide-bodies stay on the big stands, see buildParked)
    this.fleet = new Fleet(world, { a320: N_AC, b737: N_AC }); this.mesh = this.fleet.group;
    world.scene.add(this.mesh);
    // aircraft lights: 7 per aircraft (nav L/R, tail, beacon, strobe L/R, landing/taxi)
    const L = new LightSet(); for (let i = 0; i < N_AC * 7; i++) L.add(0, 0, -100, 'white', 0.6);
    this.acLights = L.build(); world.scene.add(this.acLights);
    this.cars = new Cars(world);
  }
  // another airport: its own movements (the aircraft themselves are the same few models)
  turn(parked) { this.sim = new TrafficSim({ n: N_AC, busy: parked.userData.stands || [] }); const C = this.cars; C.lanes = []; C.mesh.visible = C.lights.visible = false; C.gone = true; }
  get ac() { return this.sim.ac; }
  // own: your aircraft { p: nose wheel [e, n], hdg, alt (m above the ground), onGround }
  step(dt, own) { this.t += dt; if (!this.replay) this.sim.step(dt, own); this.draw(); this.cars.step(dt); }
  // ------------------------------------------------------------------ drawing: instances and lights
  draw() {
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), one = new THREE.Vector3(1, 1, 1), pos = new THREE.Vector3();
    const lp = this.acLights.geometry.attributes.position, lc = this.acLights.geometry.attributes.aCol, ld = this.acLights.geometry.attributes.aDir, lm = this.acLights.geometry.attributes.aMode, lk = this.acLights.geometry.attributes.aKind;
    let n = 0; this.fleet.begin();
    for (let i = 0; i < N_AC * 7; i++) lp.setXYZ(i, 0, -1000, 0);
    for (const a of this.ac) {
      if (a.slot < 0) continue;
      const f = fwd(a.hdg), nose = [a.m[0] + f[0] * 12.64, a.m[1] + f[1] * 12.64];
      e.set((a.pitch * Math.PI) / 180, (-a.hdg * Math.PI) / 180, 0, 'YXZ'); q.setFromEuler(e);
      pos.set(nose[0], a.alt + Math.sin((a.pitch * Math.PI) / 180) * 12.64, -nose[1]);   // pitching about the main wheels
      m4.compose(pos, q, one); const type = a.id % 2 ? 'a320' : 'b737', TL = this.fleet.info[type]?.li || A320L;
      this.fleet.put(type, m4, _col.setRGB(...LIVERIES[a.id % LIVERIES.length]));
      // lights, in aircraft axes: right, up, back
      const L = (k, x, y, z, col, flash = 0, phase = 0, dir = null) => {
        const v = new THREE.Vector3(x, y, z).applyQuaternion(q).add(pos), i = n * 7 + k;
        lp.setXYZ(i, v.x, v.y, v.z); lc.setXYZ(i, ...col); lm.setXYZ(i, 0, flash, phase); lm.setW(i, 0); lk.setX(i, 0);
        if (dir) { const d = new THREE.Vector3(...dir).applyQuaternion(q); ld.setXYZ(i, d.x, d.y, d.z); lm.setX(i, 0.85); } else ld.setXYZ(i, 0, 0, 0);
      };
      const moving = a.v > 0.5 && a.state !== 'push' || a.state === 'final', onRwy = ['takeoff', 'final', 'goaround', 'rollout', 'lineup'].includes(a.state);
      L(0, -TL.x, TL.y, TL.z, [3.6, 0.1, 0.05]); L(1, TL.x, TL.y, TL.z, [0.2, 3.4, 0.6]); L(2, 0, TL.ty, TL.tz, [3, 3, 3]);
      L(3, 0, TL.top, TL.topz, a.state === 'parked' || a.state === 'dock' ? [0, 0, 0] : [4, 0.15, 0.05], 1.0, a.id * 0.37);
      L(4, -TL.x - 0.1, TL.y, TL.z, onRwy ? [8, 8, 8] : [0, 0, 0], 1.0, a.id * 0.21); L(5, TL.x + 0.1, TL.y, TL.z, onRwy ? [8, 8, 8] : [0, 0, 0], 1.0, a.id * 0.21 + 0.05);
      L(6, 0, 2.0, -0.5, moving ? (onRwy ? [12, 11, 9] : [5, 4.6, 4]) : [0, 0, 0], 0, 0, [0, -0.1, -1]);
      n++;
    }
    this.fleet.end();
    lp.needsUpdate = lc.needsUpdate = ld.needsUpdate = lm.needsUpdate = lk.needsUpdate = true;
  }
}

// ------------------------------------------------------------------ cars
class Cars {
  constructor(world) {
    const roads = ROADS.filter((r) => r.name !== 'Airport perimeter');
    this.lanes = [];
    for (const r of roads) {
      const pts = r.pts, cum = [0]; for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + dist(pts[i - 1], pts[i]));
      const half = Math.max(1, r.lanes / 2), med = r.lanes >= 4 ? 1.2 : 0, len = cum[cum.length - 1];
      for (const sd of [1, -1]) for (let k = 0; k < half; k++) {
        const off = sd * (med + 1.75 + k * 3.5), n = Math.round((len / 1000) * (r.name === 'NH-48' ? 28 : 10) / half);
        const cars = Array.from({ length: n }, () => ({ s: rnd() * len, v: 0 }));
        cars.sort((a, b) => a.s - b.s);
        this.lanes.push({ pts, cum, len, off, dir: sd, cars, vmax: (r.name === 'NH-48' ? 22 : 15) * (1 - k * 0.12) });
      }
    }
    const total = this.lanes.reduce((a, l) => a + l.cars.length, 0);
    const body = new THREE.BoxGeometry(1.8, 1.0, 4.3); body.translate(0, 0.75, 0);
    const cabin = new THREE.BoxGeometry(1.6, 0.6, 2.2); cabin.translate(0, 1.5, 0.2);
    const geo = mergeBoxes([body, cabin]);
    const mat = worldMaterial({ name: 'cars', varyings: 'varying vec3 vC;', vert: `
        #ifdef USE_INSTANCING_COLOR
          vC = instanceColor;
        #else
          vC = vec3(0.5);
        #endif`, frag: 'alb = vC; if (vW.y > 1.25) alb = mix(vC, vec3(0.08, 0.1, 0.12), 0.75);' });
    this.mesh = new THREE.InstancedMesh(geo, mat, total); this.mesh.frustumCulled = false;
    const cols = [[0.85, 0.85, 0.86], [0.1, 0.1, 0.11], [0.55, 0.56, 0.58], [0.6, 0.08, 0.06], [0.1, 0.2, 0.45], [0.85, 0.72, 0.1], [0.2, 0.42, 0.2]];
    for (let i = 0; i < total; i++) this.mesh.setColorAt(i, new THREE.Color(...pick(cols)));
    world.scene.add(this.mesh);
    const L = new LightSet(); for (let i = 0; i < total * 2; i++) L.add(0, 0, -100, 'white', 0.35, null, 0, 0, 0, 0, 1);
    this.lights = L.build(); world.scene.add(this.lights); this.total = total;
  }
  at(l, s) {   // point and heading along a lane at distance s
    let i = 1; while (i < l.cum.length - 1 && l.cum[i] < s) i++;
    const a = l.pts[i - 1], b = l.pts[i], t = (s - l.cum[i - 1]) / (l.cum[i] - l.cum[i - 1] || 1), dx = b[0] - a[0], dy = b[1] - a[1], ln = Math.hypot(dx, dy) || 1;
    return [a[0] + dx * t + (-dy / ln) * l.off, a[1] + dy * t + (dx / ln) * l.off, hdgOf(dx * l.dir, dy * l.dir)];
  }
  step(dt) {
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3();
    const lp = this.lights.geometry.attributes.position, lc = this.lights.geometry.attributes.aCol; let n = 0;
    for (const l of this.lanes) {
      const cs = l.cars, N = cs.length;
      for (let i = 0; i < N; i++) {
        const c = cs[i], nxt = cs[(i + (l.dir > 0 ? 1 : N - 1)) % N];
        let gap = (nxt.s - c.s) * l.dir; if (gap <= 0) gap += l.len;
        const want = Math.min(l.vmax * (0.85 + 0.15 * Math.sin(i * 7.3)), Math.max(0, (gap - 9) * 0.6));
        c.v += Math.max(-4, Math.min(2, want - c.v)) * dt; c.s = (c.s + c.v * l.dir * dt + l.len) % l.len;
      }
      for (const c of cs) {
        const [e, nn, h] = this.at(l, c.s); q.setFromAxisAngle(Y, (-h * Math.PI) / 180 + Math.PI); p.set(e, 0, -nn); m4.compose(p, q, one); this.mesh.setMatrixAt(n, m4);
        const f = fwd(h);
        lp.setXYZ(n * 2, e + f[0] * 2.3, 0.7, -(nn + f[1] * 2.3)); lc.setXYZ(n * 2, 3.2, 3.0, 2.4);
        lp.setXYZ(n * 2 + 1, e - f[0] * 2.3, 0.8, -(nn - f[1] * 2.3)); lc.setXYZ(n * 2 + 1, 3.0, 0.15, 0.05);
        n++;
      }
    }
    this.mesh.instanceMatrix.needsUpdate = true; lp.needsUpdate = lc.needsUpdate = true;
  }
}
function mergeBoxes(gs) {
  const pos = [], nor = [], idx = []; let o = 0;
  for (const g of gs) { pos.push(...g.attributes.position.array); nor.push(...g.attributes.normal.array); idx.push(...g.index.array.map((i) => i + o)); o += g.attributes.position.count; }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx); return g;
}
