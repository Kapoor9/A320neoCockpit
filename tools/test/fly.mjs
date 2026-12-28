// Flies the real flight model, autopilot and navigation without a browser: node tools/test/fly.mjs [scenario]
import { FlightModel, thrustFrac } from '../../src/world/flight.js';
import { Autopilot } from '../../src/world/autopilot.js';
import { Nav } from '../../src/world/nav.js';
import { spoolStep } from '../../src/audio/leapEngine.js';
import { runwayEnd, ARR, DEP, PLACE } from '../../src/world/airport.js';
globalThis.performance ??= { now: () => 0 };
export class Rig {
  constructor() {
    this.v = { 'EFIS1.FD': true, 'EFIS2.FD': true, 'flaps.lever': 1, 'gear.lever': 1 }; this.tla = 0; this.t = 0; this.stick = { x: 0, y: 0 }; this.log = [];
    this.fm = new FlightModel(0, 0, 0); this.nav = new Nav(); this.elev = PLACE.elev ?? 13; this.groundFt = 0;
    this.s = { ap: { ap1: false, ap2: false, athr: false }, fcuS: { spd: 100, hdg: 0, alt: 5000, vs: 0, spdSel: false, hdgSel: false, vsSel: false, prevSpd: 0 }, tla: [0, 0], eng: [0, 1].map(() => ({ n1: 19.6, running: true, sp: { v: 0 } })) };
    this.sys = { s: this.s, t: 0, sound: null }; const v = this.v; this.sim = { val: (k) => v[k], set: (k, x) => { v[k] = x; } };
    this.ap = new Autopilot(this); this.fpk = 0;
  }
  say(m) { this.log.push(`${this.t.toFixed(0)}s: ${m}`); if (this.verbose) console.log('   >', m); }
  runway(end = DEP[0]) { const E = runwayEnd(end), p = E.r.P(E.sStart + E.dir * 45); this.fm.reset(p[0], p[1], E.hdg); this.nav.place(p[0], p[1]); this.E = E; this.fm.flaps = 1; }
  air(alt, kt, hdg = 0, flaps = 0, gear = 0, e = 0, n = 0, gam = 0) { this.fm.airStart(e, n, hdg, alt - this.elev, kt, gam, flaps, gear); this.nav.place(e, n); this.v['flaps.lever'] = flaps; this.v['gear.lever'] = gear; this.tla = 22; for (const x of this.s.eng) x.n1 = 55; }
  step(dt) {
    this.t += dt; this.sys.t = this.t; const S = this.s; S.tla = [this.tla, this.tla]; const tla = this.tla;
    for (const E of S.eng) { let n = 19.6 + (tla <= 22 ? tla / 22 * 61 : tla <= 33 ? 80.6 - 19.6 + 0 : 0); n = tla <= 22 ? 19.6 + tla / 22 * 61 : tla <= 33 ? 80.6 + (tla - 22) / 11 * 6.4 : 87 + (tla - 33) / 12 * 6;
      if (S.athrCmd != null && tla >= 0 && tla <= 25) n = 19.6 + S.athrCmd * 61; if (S.athrToga) n = 93; E.n1 = spoolStep(E.sp, E.n1, n, dt, false); }
    const T = S.eng.map((E) => 110000 * thrustFrac(E.n1));
    const c = this.ap.cmd, pull = this.stick.y;
    this.fm.step(dt, { stickX: this.stick.x, stickY: pull, pedal: c?.pedal ?? 0, steer: (c?.pedal ?? 0) * 6, brakeL: c?.brake || 0, brakeR: c?.brake || 0, thrust: T, flapsLever: this.v['flaps.lever'], gearLever: this.v['gear.lever'], sbLever: 0, sbArmed: true, rough: 0, ap: c });
    const I = this.fm.info(); this.I = I; this.nav.step(dt, I.vel, this.fm.pose()); this.ap.update(dt, I, this.nav, I.onGround); this.alt = I.alt + this.elev; return I;
  }
  run(sec, each, every = 5) { let nx = 0; const t0 = this.t; while (this.t - t0 < sec) { const I = this.step(1 / 60); if (each?.(I, this) === false) break; if (this.print && this.t - t0 >= nx) { nx += every; this.line(); } if (this.fm.crashed) { console.log('CRASH', this.fm.crashed); break; } } }
  line() { const I = this.I, F = this.ap.fma; console.log(`${this.t.toFixed(0).padStart(4)}s alt ${this.alt.toFixed(0).padStart(5)} ias ${I.ias.toFixed(0)}/${F.spdT?.toFixed(0)} vs ${I.vs.toFixed(0).padStart(5)} pit ${I.pitch.toFixed(1)} rol ${I.roll.toFixed(1).padStart(5)} hdg ${this.nav.trueHdg(I.hdg).toFixed(1)} n1 ${this.s.eng[0].n1.toFixed(0)} | ${F.athr} | ${F.vert} | ${F.lat} | ${F.armed} | ${F.ap}${F.lvrClb ? ' LVR CLB' : ''}${F.ils && F.loc ? ` loc ${F.ils.lat.toFixed(1)}m gs ${(F.ils.h - Math.max(0, F.ils.along + 300) * Math.tan(Math.PI / 60)).toFixed(1)}m` : ''}`); }
}
const want = process.argv[2] || 'all', is = (n) => want === 'all' || want === n, head = (s) => console.log('\n=== ' + s);
if (process.argv[1]?.endsWith('fly.mjs')) {
  if (is('to')) { head('take-off, follow SRS by hand to 300 ft, then AP, LVR CLB, climb to 5000'); const r = new Rig(); r.runway(); r.print = true; r.tla = 33; let cleaned = 0;
    r.run(170, (I) => { if (I.ias > 139 && I.onGround) r.stick.y = 0.25; else if (!I.onGround && !r.ap.apOn()) r.stick.y = Math.max(-0.2, Math.min(0.3, (r.ap.fdP ?? 0) * 0.06)); if (r.I.alt > 300 && !r.s.ap.ap1 && !r.done) { r.s.ap.ap1 = r.done = true; r.stick.y = 0; } if (I.alt > 100) r.v['gear.lever'] = 0; if (r.ap.fma.lvrClb) r.tla = 22; if (I.ias > 190) r.v['flaps.lever'] = 0; }, 8); }
  if (is('modes')) { head('level 5000, HDG +90, OP CLB 9000, OP DES 4000, V/S'); const r = new Rig(); r.air(5000, 250, 0); r.s.ap.ap1 = true; r.s.fcuS.alt = 5000; r.print = true; r.run(3); r.s.fcuS.altPullT = 1; r.run(20);
    r.s.fcuS.hdg = 90; r.s.fcuS.hdgSel = true; r.run(1); console.log('-- hdg'); let mx = 0, mb = 0; r.run(45, (I) => { mx = Math.max(mx, I.hdg < 180 ? I.hdg - 90 : 0); mb = Math.max(mb, Math.abs(I.roll)); }, 6); console.log('heading overshoot', mx.toFixed(2), 'max bank', mb.toFixed(1));
    console.log('-- OP CLB'); r.s.fcuS.alt = 9000; r.s.fcuS.altPullT = 2; let am = 0, sm = 0; r.run(150, (I) => { am = Math.max(am, r.alt - 9000); sm = Math.max(sm, Math.abs(I.ias - 250)); }, 10); console.log('alt overshoot', am.toFixed(0), 'speed error max', sm.toFixed(1));
    console.log('-- OP DES'); r.s.fcuS.alt = 4000; r.s.fcuS.altPullT = 3; am = sm = 0; r.run(220, (I) => { am = Math.max(am, 4000 - r.alt); sm = Math.max(sm, Math.abs(I.ias - 250)); }, 15); console.log('alt undershoot', am.toFixed(0), 'speed error max', sm.toFixed(1));
    console.log('-- V/S +1500 to 6000, speed 220'); r.s.fcuS.alt = 6000; r.s.fcuS.vs = 1500; r.s.fcuS.vsSel = true; r.s.fcuS.spd = 220; r.s.fcuS.spdSel = true; am = 0; r.run(130, (I) => { am = Math.max(am, r.alt - 6000); }, 10); console.log('alt overshoot', am.toFixed(0)); }
  if (is('ils')) for (const [off, hd] of [[2600, -30], [-3500, 40], [700, 0]]) { head(`ILS ${ARR[0]}: ${off} m off, ${hd} deg intercept, autoland`); const r = new Rig(), E = runwayEnd(ARR[0]), h = E.hdg * Math.PI / 180, thr = E.r.P(E.sThr), b = 13 * 1852;
    r.air(3000, 200, E.hdg + hd, 1, 0, thr[0] - Math.sin(h) * b + Math.cos(h) * off, thr[1] - Math.cos(h) * b - Math.sin(h) * off); r.groundFt = 0; r.s.ap.ap1 = true; r.s.ap.athr = true; r.s.fcuS.alt = 3000; r.s.fcuS.hdg = (E.hdg + hd + 360) % 360; r.s.fcuS.hdgSel = true; r.run(2); r.s.fcuS.altPullT = 1; r.run(1); r.v['FCU.APPR'] = true; r.print = true; let ov = 0, td = null, side = 0;
    r.run(520, (I, q) => { const d = q.ap.fma.ils; if (d) { if (d.along < 7.5 * 1852) q.v['flaps.lever'] = Math.max(2, q.v['flaps.lever']); if (d.along < 6 * 1852) { q.v['gear.lever'] = 1; q.v['flaps.lever'] = Math.max(q.v['flaps.lever'], I.ias < 172 ? 3 : 2); } if (d.along < 4.7 * 1852 && I.ias < 160) q.v['flaps.lever'] = 4;
      if (Math.abs(d.lat) < 60) q.cap = true; if (q.cap) ov = Math.max(ov, Math.abs(d.lat)); if (I.onGround && !td) { td = { v: q.fm.touch?.v * 197, along: d.along, lat: d.lat, ias: I.ias, pitch: I.pitch }; q.tla = 0; } }
      if (td && I.gs < 5) return false; }, 25); console.log('worst offset after capture', ov.toFixed(0), 'm; touchdown', td && Object.fromEntries(Object.entries(td).map(([k, x]) => [k, +x.toFixed(1)])), r.log.slice(-2)); }
  if (is('ga')) { head('go-around from 300 ft'); const r = new Rig(), E = runwayEnd(ARR[0]), h = E.hdg * Math.PI / 180, thr = E.r.P(E.sThr), b = 4 * 1852; r.air(1325, 135, E.hdg, 4, 1, thr[0] - Math.sin(h) * b, thr[1] - Math.cos(h) * b, -3); r.s.fcuS.hdg = E.hdg; r.s.fcuS.hdgSel = true; r.run(1); r.s.ap.ap1 = r.s.ap.athr = true; r.run(1); r.v['FCU.APPR'] = true; r.print = true; r.run(300, (I) => { if (I.alt < 300 && !r.g) { r.g = 1; r.tla = 45; r.v['flaps.lever'] = 3; r.s.fcuS.alt = 3000; } if (r.g && I.vs > 300) r.v['gear.lever'] = 0; if (r.g && r.ap.fma.lvrClb) { r.tla = 22; } if (r.g && r.ap.phase === 'clb') r.v['flaps.lever'] = I.ias > 190 ? 0 : 1; if (r.g && r.t > 220) return false; }, 10); }
  if (is('nav')) { head('NAV along a plan with a side wind, managed CLB, DES down the path, ILS, autoland at another airport'); const { readFileSync } = await import('node:fs'); globalThis.fetch = async (u) => ({ json: async () => JSON.parse(readFileSync(u)) });
    const r = new Rig(); r.air(4000, 250, 40); await r.nav.loadAirports(); const ap = r.nav.airports.find((a) => a.icao === 'KBOS'); r.nav.makePlan(ap); r.fm.wind = [0, 12, 0]; r.s.ap.ap1 = r.s.ap.athr = true; r.s.fcuS.alt = 12000; r.print = true; r.run(2); r.s.fcuS.altPushT = 1; let mx = 0;
    r.run(1900, (I, q) => { const l = q.ap.fma.lnav, d = q.nav.remaining() / 1852; if (l && q.t > 200) mx = Math.max(mx, Math.abs(l.xtk) * (l.togo > 9000 && q.t - (q.lt ?? 0) > 60 ? 1 : 0)); if (q.nav.leg !== q.lg) { q.lg = q.nav.leg; q.lt = q.t; }; if (d < 44 && !q.d1) { q.d1 = 1; q.s.fcuS.alt = 3000; q.s.fcuS.altPushT = 2; console.log('-- DES at', d.toFixed(0), 'NM'); } const gy = (ap.elev - q.elev) / 3.28; if (d < 15) q.groundFt = ap.elev - q.elev;
      if (d < 17 && !q.d2) { q.d2 = 1; q.v['flaps.lever'] = 1; } if (d < 13 && !q.d3 && I.ias < 212) { q.d3 = 1; q.v['FCU.APPR'] = true; } if (d < 8) q.v['flaps.lever'] = Math.max(2, q.v['flaps.lever']); if (d < 6) { q.v['gear.lever'] = 1; if (I.ias < 172) q.v['flaps.lever'] = Math.max(3, q.v['flaps.lever']); if (I.ias < 158) q.v['flaps.lever'] = 4; } if (I.alt - q.groundFt < 60) return false; }, 60); r.line(); console.log('worst cross-track in cruise', mx.toFixed(0), 'm', r.log.slice(-4)); }
  if (is('slow')) { head('stall protection: idle, full back stick, then alpha floor'); const r = new Rig(); r.air(6000, 180, 0); r.v['EFIS1.FD'] = r.v['EFIS2.FD'] = false; r.tla = 0; r.print = true; r.stick.y = 0.5; let am = 0; r.run(60, (I) => { am = Math.max(am, I.alpha); }, 5); console.log('max alpha', am.toFixed(1)); }
}
