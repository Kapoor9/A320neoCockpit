// Moving traffic with real logic.
// Aircraft: departures push back from a stand, taxi the shortest real route to the holding point of a departure
// runway, wait there until the runway is clear (nobody on it, no arrival within 6 km), line up, take off and climb
// out; arrivals fly a 3-degree final to the arrival runway, touch down, roll out, leave by the first suitable exit and
// taxi to a free stand, where they later turn round and depart. Aircraft keep their distance from each other and
// from you while taxiing, and hold short of every runway they cross until it is free.
// Cars: drive the highways and roads in their lanes at road speeds, keeping a gap to the car in front.
// Lights at night: navigation lights, red beacons, white strobes on the runway, taxi and landing lights, car lights.
import * as THREE from 'three';
import { Fleet } from './fleet.js';
const A320L = { x: 17.7, y: 4.2, z: 17.9, tz: 32.4, ty: 5.1, top: 5.95, topz: 12.5 }, _col = new THREE.Color();
import { NET, STANDS, OWN_STAND, ROADS, route, pathPoints, nearestNode, nearestTaxiNode, departureHold, runwayEnd, DEP, ARR, FLOW, TAXI_RULES, APT } from './airport.js';
import { LIVERIES } from './models.js';
import { LightSet } from './lights.js';
import { worldMaterial } from './shade.js';

const rnd = Math.random, rr = (a, b) => a + rnd() * (b - a), pick = (a) => a[(rnd() * a.length) | 0];
const fwd = (h) => [Math.sin((h * Math.PI) / 180), Math.cos((h * Math.PI) / 180)];
const hdgOf = (dx, dy) => ((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360;
const angDiff = (a, b) => ((b - a + 540) % 360) - 180;
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const N_AC = 12;

export class Traffic {
  constructor(world, parked) {
    this.world = world; this.t = 0;
    this.busy = new Set([OWN_STAND, ...(parked.userData.stands || [])]);
    // moving traffic: A320s and 737 MAXs (they use any stand; wide-bodies stay on the big stands, see buildParked)
    this.fleet = new Fleet(world, { a320: N_AC, b737: N_AC }); this.mesh = this.fleet.group;
    world.scene.add(this.mesh);
    this.ac = []; this.runwayBusy = {};   // runway id -> aircraft using it
    // aircraft lights: 7 per aircraft (nav L/R, tail, beacon, strobe L/R, landing/taxi)
    const L = new LightSet(); for (let i = 0; i < N_AC * 7; i++) L.add(0, 0, -100, 'white', 0.6);
    this.acLights = L.build(); world.scene.add(this.acLights);
    this.cars = new Cars(world);
    // a few departures waiting at stands to start with, and an arrival on final
    for (let i = 0; i < 4; i++) this.spawnDeparture(rr(5, 140));
    this.spawnArrival(rr(0.3, 0.7));
    this.nextArr = rr(70, 120); this.nextDep = rr(60, 120);
  }
  freeStand() { const free = STANDS.filter((s) => (APT === 'VIDP' ? s.term === 'T3' : true) && !this.busy.has(s.id) && !this.ac.some((a) => a.stand === s.id)); return free.length ? pick(free) : null; }
  // ------------------------------------------------------------------ departures
  spawnDeparture(delay = 0) {
    if (this.ac.length >= N_AC) return;
    const st = this.freeStand(); if (!st) return;
    const f = fwd(st.hdg), m = [st.stop[0] - f[0] * 12.64, st.stop[1] - f[1] * 12.64];
    const a = { id: this.uid = (this.uid || 0) + 1, kind: 'dep', state: 'parked', wait: delay, stand: st.id, standObj: st, m, hdg: st.hdg, v: 0, alt: 0, pitch: 0, slot: this.slot() };
    this.ac.push(a);
  }
  slot() { const used = new Set(this.ac.map((a) => a.slot)); for (let i = 0; i < N_AC; i++) if (!used.has(i)) return i; return -1; }
  planTaxiOut(a) {
    a.rwy = pick(DEP); const h = departureHold(a.rwy); const E = runwayEnd(a.rwy);
    const lane = nearestTaxiNode(a.standObj.laneAt), hold = nearestTaxiNode(h.p);
    const p = route(lane.id, hold.id, { rules: TAXI_RULES[FLOW].dep }) || route(lane.id, hold.id); if (!p) { a.state = 'done'; return; }
    const pts = pathPoints(p).map((x) => x.p);
    // past the holding point: onto the runway centreline at its start, then the take-off run
    const rwyStart = E.r.P(E.sStart + E.dir * 25, 0);
    a.path = [...pts, h.p, rwyStart]; a.pi = 0; a.holdAt = pts.length; a.state = 'taxi'; a.E = E;
    a.crossings = this.crossingsOn(a.path, a.rwy);
  }
  // runway crossings on a path (other than the runway of departure / arrival): where to stop and which runway
  crossingsOn(path, own) {
    const out = [];
    for (const h of NET.holds) { if (h.runway === own || (own && runwayEnd(own).r.id === h.runway)) continue; for (let i = 0; i < path.length; i++) if (dist(path[i], h.p) < 6) { out.push({ i, runway: h.runway }); break; } }
    return out;
  }
  // ------------------------------------------------------------------ arrivals
  spawnArrival(frac = 0) {
    if (this.ac.length >= N_AC) return;
    const end = pick(ARR), E = runwayEnd(end), r = E.r, thr = r.P(E.sThr, 0), dir = [r.u[0] * E.dir, r.u[1] * E.dir];
    const D0 = 14000 * (1 - frac) + 2500 * frac;
    const a = { id: this.uid = (this.uid || 0) + 1, kind: 'arr', state: 'final', E, end, thr, dir, d: D0, v: 72, hdg: E.hdg, pitch: 2.5, slot: this.slot() };
    a.m = [thr[0] - dir[0] * D0, thr[1] - dir[1] * D0]; a.alt = Math.tan((3 * Math.PI) / 180) * D0 + 15;
    this.ac.push(a); this.runwayBusy[r.id] = this.runwayBusy[r.id] || null;
  }
  planTaxiIn(a) {
    const st = this.freeStand(); if (!st) { a.state = 'done'; return; }
    a.stand = st.id; a.standObj = st;
    const p = route(a.exitNode, nearestTaxiNode(st.laneAt).id, { rules: TAXI_RULES[FLOW].arr }) || route(a.exitNode, nearestTaxiNode(st.laneAt).id); if (!p) { a.state = 'done'; return; }
    a.path = [...pathPoints(p).map((x) => x.p), st.laneAt, st.stop]; a.pi = 0; a.state = 'taxiIn'; a.holdAt = -1;
    a.crossings = this.crossingsOn(a.path, a.end);
  }
  // runway free for a departure or a crossing: nobody rolling on it and no arrival within `km` of touchdown
  runwayFree(rid, km = 6, me = null) {
    for (const o of this.ac) {
      if (o === me) continue;
      if ((o.state === 'takeoff' || o.state === 'lineup' || o.state === 'rollout') && o.E?.r.id === rid) return false;
      if (o.kind === 'arr' && o.state === 'final' && o.E.r.id === rid && o.d < km * 1000) return false;
    }
    return true;
  }
  // ------------------------------------------------------------------ per frame
  step(dt, own) {
    this.t += dt;
    if ((this.nextArr -= dt) < 0) { this.spawnArrival(); this.nextArr = rr(90, 170); }
    if ((this.nextDep -= dt) < 0) { this.spawnDeparture(rr(10, 60)); this.nextDep = rr(80, 160); }
    for (const a of this.ac) this.move(a, dt, own);
    this.ac = this.ac.filter((a) => a.state !== 'done');
    this.draw(); this.cars.step(dt);
  }
  // following a path on the ground: pure pursuit with the main gear, slowing for turns, keeping a gap
  taxi(a, dt, own, vmax) {
    if (a.pi >= a.path.length - 1) return true;
    const f = fwd(a.hdg), nose = [a.m[0] + f[0] * 12.64, a.m[1] + f[1] * 12.64];
    let target = a.path[a.pi + 1];
    while (dist(nose, target) < 14 && a.pi < a.path.length - 2) { a.pi++; target = a.path[a.pi + 1]; }
    const turn = Math.abs(angDiff(a.hdg, hdgOf(target[0] - nose[0], target[1] - nose[1])));
    let v = vmax * (turn > 30 ? 0.35 : turn > 12 ? 0.6 : 1);
    // stop at the holding point (departure) and at runway crossings until the runway is free
    const stopAt = (i) => { const d = dist(nose, a.path[i]); v = Math.min(v, Math.max(0, (d - 4) * 0.4)); return d < 6; };
    if (!a.cleared && a.holdAt >= 0 && a.pi < a.holdAt + 1 && a.pi >= a.holdAt - 3 && stopAt(a.holdAt)) a.atHold = true;
    for (const c of a.crossings || []) if (a.pi < c.i + 1 && a.pi >= c.i - 3 && !this.runwayFree(c.runway, 5, a) && !c.ok) stopAt(c.i); else if (a.pi >= c.i - 3 && a.pi < c.i + 1) c.ok = true;
    // keep 70 m from anything ahead (other aircraft, your aircraft)
    const ahead = (p) => { const dx = p[0] - nose[0], dy = p[1] - nose[1], d = Math.hypot(dx, dy); return d < 90 && (dx * f[0] + dy * f[1]) / (d || 1) > 0.6 ? d : Infinity; };
    let gap = ahead(own), headOn = false; for (const o of this.ac) if (o !== a && o.alt < 5) { const g = ahead(o.m); if (g < gap) { gap = g; headOn = Math.abs(angDiff(a.hdg, o.hdg)) > 120; } }
    if (gap < 90 && !(a.ghost > 0)) v = Math.min(v, Math.max(0, (gap - 50) * 0.25));
    a.blocked = gap < 60 && a.v < 0.2 && headOn ? (a.blocked || 0) + dt : 0;   // nose to nose (a queue behind someone is normal)
    if (a.blocked > 25) { a.ghost = 15; a.blocked = 0; } if (a.ghost > 0) a.ghost -= dt;
    a.v += Math.max(-2, Math.min(0.8, (v - a.v) * 1.5)) * dt;
    const want = hdgOf(target[0] - a.m[0], target[1] - a.m[1]);
    const dh = angDiff(a.hdg, want), rate = Math.min(25, (a.v / 12.64) * 57.3 * 1.2);
    a.hdg = (a.hdg + Math.max(-rate * dt, Math.min(rate * dt, dh)) + 360) % 360;
    const g = fwd(a.hdg); a.m[0] += g[0] * a.v * dt; a.m[1] += g[1] * a.v * dt;
    return false;
  }
  move(a, dt, own) {
    switch (a.state) {
      case 'parked': if ((a.wait -= dt) < 0) { a.state = 'push'; a.pushed = 0; } break;
      case 'push': {   // straight back to the taxilane, then a quick turn to face along it
        const back = fwd((a.hdg + 180) % 360), lane = a.standObj.laneAt;
        const toLane = Math.abs((lane[0] - a.m[0]) * back[0] + (lane[1] - a.m[1]) * back[1]);
        if (toLane > 2) { a.v = 1.2; a.m[0] += back[0] * a.v * dt; a.m[1] += back[1] * a.v * dt; }
        else { a.v = 0; a.hdg = FLOW === 'west' ? 90 : 270; this.planTaxiOut(a); }
        break;
      }
      case 'taxi':
        this.taxi(a, dt, own, 9);
        if (a.atHold && !a.cleared) { if (a.v < 0.3 && this.runwayFree(a.E.r.id, 7, a) && !this.runwayBusy[a.E.r.id]) { a.cleared = true; a.state = 'lineup'; this.runwayBusy[a.E.r.id] = a; } }
        break;
      case 'lineup':
        if (this.taxi(a, dt, own, 6) || a.pi >= a.path.length - 1 || dist(a.m, a.path[a.path.length - 1]) < 20) {
          a.hdg += Math.max(-15 * dt, Math.min(15 * dt, angDiff(a.hdg, a.E.hdg)));
          if (Math.abs(angDiff(a.hdg, a.E.hdg)) < 2) { a.hdg = a.E.hdg; a.state = 'takeoff'; a.v = Math.max(a.v, 2); }
        }
        break;
      case 'takeoff': {
        const f = fwd(a.hdg); a.v += (a.v < 75 ? 2.3 : 1.2) * dt;
        if (a.v > 75) { a.pitch = Math.min(8, a.pitch + 3 * dt); a.alt += a.v * Math.sin((a.pitch * Math.PI) / 180) * dt * 0.9; }
        a.m[0] += f[0] * a.v * dt; a.m[1] += f[1] * a.v * dt;
        if (a.alt > 300 && this.runwayBusy[a.E.r.id] === a) this.runwayBusy[a.E.r.id] = null;
        if (a.alt > 1500 || dist(a.m, [0, 0]) > 16000) { a.state = 'done'; if (this.runwayBusy[a.E.r.id] === a) this.runwayBusy[a.E.r.id] = null; }
        break;
      }
      case 'final': {
        a.d -= a.v * dt; a.m = [a.thr[0] - a.dir[0] * a.d, a.thr[1] - a.dir[1] * a.d];
        const gs = Math.tan((3 * Math.PI) / 180) * Math.max(a.d + 300, 0) + 0.0;
        a.alt = Math.max(0, gs); a.pitch = a.d < 250 ? 4 : 2.5;   // flare
        if (a.d < 120) a.v = Math.max(68, a.v - 1.5 * dt);
        if (a.alt <= 0.2 || a.d < -350) { a.alt = 0; a.state = 'rollout'; this.runwayBusy[a.E.r.id] = a; a.exit = this.pickExit(a); }
        break;
      }
      case 'rollout': {
        const f = fwd(a.hdg); a.pitch = Math.max(0, a.pitch - 2 * dt);
        const toExit = a.exit ? (a.E.r.S(a.exit.p)[0] - a.E.r.S(a.m)[0]) * a.E.dir : 1e9;
        const vt = toExit < 200 ? 12 : 30; a.v = Math.max(vt, a.v - 2.4 * dt);
        a.m[0] += f[0] * a.v * dt; a.m[1] += f[1] * a.v * dt;
        if (a.exit && toExit < 40) { a.exitNode = a.exit.node; this.planTaxiIn(a); if (this.runwayBusy[a.E.r.id] === a) this.runwayBusy[a.E.r.id] = null; }
        if (!a.exit && a.v <= 31) { a.state = 'done'; this.runwayBusy[a.E.r.id] = null; }
        break;
      }
      case 'taxiIn':
        if (this.taxi(a, dt, own, 9) || (a.pi >= a.path.length - 2 && dist(a.m, a.standObj.stop) < 14)) {
          a.v = 0; a.state = 'parked'; a.kind = 'dep'; a.wait = rr(240, 500);
          const f = fwd(a.standObj.hdg); a.hdg = a.standObj.hdg; a.m = [a.standObj.stop[0] - f[0] * 12.64, a.standObj.stop[1] - f[1] * 12.64];
        }
        break;
    }
  }
  // the first exit far enough down the runway, leaving in the direction of travel
  pickExit(a) {
    const r = a.E.r, sTd = a.E.sThr + a.E.dir * 400, need = sTd + a.E.dir * 1300;
    let best = null;
    for (const n of NET.nodes) {
      const [s, d] = r.S(n.p); if (Math.abs(d) > 2) continue;
      const conn = n.edges.map((e) => NET.edges[e]).find((e) => e.kind === 'conn' && e.runway === r.id); if (!conn) continue;
      if ((s - need) * a.E.dir < 0) continue;
      const other = conn.a === n.id ? NET.nodes[conn.b] : NET.nodes[conn.a];
      const along = (r.S(other.p)[0] - s) * a.E.dir; if (along < -30) continue;   // an exit that turns back is not taken
      const k = (s - need) * a.E.dir; if (!best || k < best.k) best = { k, node: other.id, p: n.p };
    }
    return best;
  }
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
      const moving = a.v > 0.5 || a.state === 'final', onRwy = ['takeoff', 'final', 'rollout', 'lineup'].includes(a.state);
      L(0, -TL.x, TL.y, TL.z, [3.6, 0.1, 0.05]); L(1, TL.x, TL.y, TL.z, [0.2, 3.4, 0.6]); L(2, 0, TL.ty, TL.tz, [3, 3, 3]);
      L(3, 0, TL.top, TL.topz, a.state === 'parked' ? [0, 0, 0] : [4, 0.15, 0.05], 1.0, a.id * 0.37);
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
