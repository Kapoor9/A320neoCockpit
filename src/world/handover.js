// Flying from one airport to another. The sim is built round one airport at a time: its runways, taxiways, gates, lights,
// traffic and controllers, in a flat frame with that airport at the middle. When you come to another airport it knows
// (airport.js AIRPORTS), that one takes over, some 60 km out, long before you can see it:
//   1. the frame moves: the aircraft, the clouds, the photo scenery and the recording of the flight are carried over, so
//      nothing you see or feel changes;
//   2. the old airport is taken down (only one is ever in memory) and the new one built, a few milliseconds of it in each
//      picture, its heavy maps drawn by a worker in the background (masksWorker.js).
// Everything then works there as it did at the first: gates, jet bridges, ground traffic, ATC, the car, pushing back again.
import * as THREE from 'three';
import { AIRPORTS, APT, ORIGIN, PLACE, BUILDINGS, STANDS, OWN_STAND, airportData, useAirport, hasAirport, toEN, ARR } from './airport.js';
import { dist } from './nav.js';
import { pavementSteps } from './pavement.js';
import { lightSteps, LightSet } from './lights.js';
import { buildFence, buildSigns, buildParked } from './scenery.js';
import { terminalSteps, GateBridges, TOWER_AT } from './terminals.js';
import { buildFloods } from './floods.js';
import { ApronProps } from './apronProps.js';
import { maskData, setAirfieldMask, AF } from './airfieldMask.js';

const SLICE = 2.5;   // ms of building in one picture
const TEX = ['atlas', 'tex', 'sg', 'dm', 'scr'];   // the pictures an airport makes for itself (runway numbers, stand numbers, signs, the land side)
const free = (o) => { if (!o) return; o.parent?.remove(o); o.traverse((m) => { if (o.name !== 'fleet') m.geometry?.dispose?.();   // (the aircraft models are shared with the moving traffic)
  for (const q of [].concat(m.material || [])) { for (const k of TEX) { const v = q.uniforms?.[k]?.value; if (v?.isTexture) v.dispose(); } q.dispose?.(); } if (m.isInstancedMesh) m.dispose(); }); };

export class Handover {
  constructor({ world, own, systems, replay, drone }) { Object.assign(this, { world, own, systems, replay, drone }); this.t = 0; this.q = null; this.state = ''; this.listen = new Set(); this.pos = null; this.max = 0; }
  get busy() { return !!this.q || !!this.loading; }
  // where every airport is (from the world's airport list, loaded in the background)
  places() { if (this.pos || this.asked) return this.pos; this.asked = true; this.own.nav.loadAirports().then((L) => { this.pos = new Map(L.filter((a) => hasAirport(a.icao) && a.icao !== 'VIDP').map((a) => [a.icao, a])); }).catch(() => { this.asked = false; }); return null; }
  // each picture, after the aircraft has moved
  update(dt) {
    if (this.q) return this.work();
    this.t += dt; if (this.t < 1.5 || this.loading || this.replay?.on) return; this.t = 0; const P = this.places(); if (!P) return;
    const I = this.own.fm.info(), N = this.own.nav; if (I.onGround || this.own.fm.crashed) return;
    const d = (k) => { const a = P.get(k); return a ? dist(N.lat, N.lon, a.lat, a.lon) : 1e9; }, want = N.plan?.dest?.icao, home = d(APT);
    // the airport you have planned; without a plan, whichever you come close to
    if (want === APT && home < 90000) return;   // this is the one you are flying to
    let k = want && want !== APT && P.has(want) ? want : null, D = k ? d(k) : 1e9;
    if (!k) { for (const x of P.keys()) { if (x === APT) continue; const q = d(x); if (q < D) { D = q; k = x; } } if (D > 32000) return; }
    if (D < 200000 && this.pre !== k) { this.pre = k; airportData(k).catch(() => { this.pre = null; }); }   // its data, early
    if (!(D < 65000 && home > 45000 || D < home * (k === want ? 0.75 : 0.5))) return;
    this.go(k);
  }
  async go(k) {
    this.loading = true;
    try { const D = await airportData(k); if (this.own.fm.info().onGround || this.replay?.on) return; this.turn(k, D); } catch (e) { console.warn('airport', k, e); this.pre = null; } finally { this.loading = false; }
  }
  // the moment itself: from here on the new airport is home
  turn(k, D) {
    const O = this.own, N = O.nav, W = this.world, fm = O.fm, from = PLACE, g = N.gamma || 0, pp = fm.pose(), I = fm.info(), plan = N.plan, end = plan?.dest?.icao === k ? plan.rw?.id : null, t0 = performance.now();
    const cam = new THREE.Vector3().copy(W.camera.position), oldP = [pp.e, pp.n], elev0 = O.elev;
    W.camera.getWorldPosition(cam); useAirport(k, D, end);
    const e2 = ((((N.lon - ORIGIN.lon + 540) % 360) - 180) * Math.PI / 180) * 6371000 * Math.cos(ORIGIN.lat * Math.PI / 180), n2 = (N.lat - ORIGIN.lat) * Math.PI / 180 * 6371000, dy = (elev0 - (PLACE.elev ?? 0)) / 3.28084;
    const cg = Math.cos(g), sg = Math.sin(g), M = { g, dy, map: (n, e) => { const a = n - oldP[1], b = e - oldP[0]; return [n2 + a * cg - b * sg, e2 + a * sg + b * cg]; }, vec: (vn, ve) => [vn * cg - ve * sg, vn * sg + ve * cg], quat: (q) => { const w = Math.cos(g / 2), z = Math.sin(g / 2); return [w * q[0] - z * q[3], w * q[1] - z * q[2], w * q[2] + z * q[1], w * q[3] + z * q[0]]; } };
    O.moveFrame(M); N.rehome(k); this.replay?.moveFrame?.(M);
    { const [n, e] = M.map(-cam.z, cam.x); const c = W.clouds.off ??= new THREE.Vector2(); c.x += cam.x - e; c.y += cam.z + n; W.clouds.lastCam?.set(e, cam.y + dy, -n); }   // the clouds stay where they are
    if (this.drone?.active && !this.drone.mode && !this.drone.cab) { const p = this.drone.p, [n, e] = M.map(p.n, p.e); p.n = n; p.e = e; p.y += dy; } if (this.drone) this.drone.fly = null;
    W.hours = (W.hours + (W.zone(k) - W.zone(from.icao)) + 24) % 24; W.sunFrom(N.lat, N.lon, 0); O.sync(); W.photo?.turn(N, e2, n2, dy, from.icao);
    this.systems.atc?.turn?.(from); { const V = this.systems.s?.rmp?.[0]?.freq?.VHF1; if (V) V[1] = PLACE.freq.departure.padEnd(7, '0'); }
    this.build(k); this.state = k; this.first = performance.now() - t0;
    O.say(`${PLACE.city} ahead${end ? ', landing runway ' + ARR[0] : ''}. ${PLACE.departure} ${PLACE.freq.departure} is on standby on your radio.`); for (const f of this.listen) f(k);
    console.info(`airport ${k}: taken over in ${this.first.toFixed(1)} ms`);
  }
  // the new airport, as a list of small jobs
  build(k) {
    const W = this.world, sc = W.scene, old = [W.pavement, W.fence, W.signs, W.buildings, W.trees, W.roads, W.parked, W.gateBridges?.group, W.lights, W.floodMasts, W.props?.group, W.towerLight].filter(Boolean);
    for (const o of old) o.visible = false; W.gateBridges = W.props = W.trees = W.roads = W.towerLight = W.city = null; W.traffic.turn({ userData: {} }); W.traffic.sim.ac.length = 0;
    const cast = (o) => { o.traverse((m) => { if (m.isMesh && m.name !== 'ground') m.layers.enable(1); }); return o; }, late = (o) => { sc.add(o); return o; };
    const Q = this.q = [], me = this; this.sum = 0; this.jobs = 0; this.max = 0; this.t0 = performance.now();
    // the maps, in the background; nothing waits for them
    try { const w = new Worker(new URL('./masksWorker.js', import.meta.url), { type: 'module' }), stop = () => w.terminate(); w.onmessage = ({ data: d }) => { if (me.state !== k) return stop(); if (d.af) { setAirfieldMask(d.af); return; } if (d.gr) W.grass.setMask(d.gr); if (d.err) console.warn('masks', d.err); me.masks = k; stop(); }; w.onerror = (e) => { console.warn('masks', e.message); stop(); }; w.postMessage(maskData()); } catch (e) { console.warn('masks', e); }
    const ng = new THREE.Group(); ng.name = 'pavement'; ng.visible = false;
    Q.push(() => { W.ground.userData.turn?.(); W.moveHome(); });
    Q.push(pavementSteps(ng)); Q.push(() => { W.pavement = ng; for (const m of ng.children) m.visible = false; ng.visible = true; sc.add(ng); });
    Q.push((function* () { for (const m of ng.children) { m.visible = true; yield; } })());   // to the graphics card one by one
    Q.push(() => { W.fence = late(buildFence()); }); Q.push(() => { W.signs = late(buildSigns()); });
    const grp = new THREE.Group(); grp.name = 'buildings'; Q.push(() => { W.buildings = late(grp); if (this.drone && TOWER_AT) this.drone.tower = { e: TOWER_AT[0], n: TOWER_AT[1], y: TOWER_AT[2] }; for (const f of terminalSteps(grp)) this.q.splice(1, 0, () => { f(); cast(grp); }); });
    Q.push(() => { W.parked = late(cast(buildParked(W))); W.traffic.turn(W.parked); }); Q.push(() => { W.gateBridges = new GateBridges(W.parked.userData.types); grp.add(cast(W.gateBridges.group)); });
    Q.push(() => { W.floodMasts = late(buildFloods()); }); Q.push(() => { W.props = new ApronProps(W); });
    { const L = lightSteps(); let r = null; Q.push({ next() { r = L.next(); if (r.done) { W.lights = late(r.value); } return r; } }); }
    Q.push(() => { const t = grp.userData.tower; if (t) { const L = new LightSet(); L.add(t[0], t[1], t[2], 'red', 1.2, null, 0, 0, 0, 0, 2); W.towerLight = late(L.build()); } });
    Q.push(() => { W.reflections?.renew?.(); if (this.drone?._obs) { this.drone._obs.site = this.drone._obs.stand = null; } const C = W.car; if (C?.ready) { C.scr?.plan(); C.obs = this.drone?._obs || C.obs; C.away = true; C.group.visible = false; } });
    Q.push((function* () { for (const o of old) { free(o); yield; } })());   // last, so the shaders they share stay compiled
  }
  work() {
    const t0 = performance.now(); let t = t0;
    while (this.q.length) {
      const j = this.q[0]; try { if (typeof j === 'function') { this.q.shift(); j(); } else if (j.next().done) this.q.splice(this.q.indexOf(j), 1); } catch (e) { console.error('airport build', e); const i = this.q.indexOf(j); if (i >= 0) this.q.splice(i, 1); }
      const n = performance.now(); if (n - t > this.max) { this.max = n - t; this.maxAt = this.jobs; } t = n; this.jobs++; if (t - t0 > SLICE) break;
    }
    this.sum += t - t0; if (!this.q.length) { this.q = null; this.stats = { ms: +this.sum.toFixed(1), jobs: this.jobs, longest: +this.max.toFixed(1), at: this.maxAt, took: Math.round(performance.now() - this.t0) }; console.info('airport built', JSON.stringify(this.stats)); }
  }
}
