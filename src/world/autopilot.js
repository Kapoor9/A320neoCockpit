// Autopilot, flight director and autothrust, driven from the FCU on the glareshield, as on the A320.
//
// FCU (glareshield; click a knob to PUSH, right-click to PULL, wheel or drag to turn):
//   SPD knob   pull: selected speed (the window) · push: managed speed (take-off V2+10, 250 kt below 10 000 ft, 290 above,
//              flap speeds on the approach, VAPP with the landing flaps)
//   HDG knob   pull: HDG (fly the selected heading) · push: NAV (follow the flight plan from the map)
//   ALT knob   turn: target altitude · pull: OP CLB / OP DES (climb or descend to it, speed on the elevator,
//              thrust CLB or IDLE) · push: CLB / DES (managed; needs NAV or LOC: DES follows the 3 degree descent path)
//   V/S knob   pull: V/S (hold the selected vertical speed) · push: level off (V/S 0)
//   LOC        arm the localizer · APPR: arm the localizer and the glideslope (an ILS approach, then autoland)
//   AP 1 / AP 2  engage / disengage (sidestick moved hard, or its red button, also disengages) · A/THR · FD
// Take-off: thrust levers to FLX or TOGA with flaps out gives SRS (hold V2+10) and RWY; at 30 ft NAV or RWY TRK, at 1500 ft
// LVR CLB (bring the levers to CL) and SRS hands over to CLB / OP CLB. Go-around: levers to TOGA with flaps out: SRS, GA TRK.
// Modes: lateral RWY, RWY TRK, GA TRK, HDG, NAV, LOC*, LOC, ROLL OUT; vertical SRS, ALT, ALT*, V/S, OP CLB, OP DES, CLB,
// DES, G/S*, G/S, LAND, FLARE; autothrust SPEED, THR CLB, THR IDLE, RETARD, A.FLOOR / TOGA LK.
// The autopilot flies through the fly-by-wire (it asks for a flight path and a bank); the flight director shows the same
// orders as bars. Speed on the elevator uses the aircraft's energy: the climb the thrust can pay for, less what the
// speed change needs, so it neither hunts nor dives for speed.
import { angDiff, wrap, dist } from './nav.js';

const D2R = Math.PI / 180, FT = 3.28084, KT = 1.94384, NM = 1852, G = 9.81;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
// characteristic speeds at the model's 64 t (kt), as shown on the PFD
export const SPD = { V1: 136, VR: 139, V2: 143, O: 208, S: 186, F: 152, VLS: [184, 142, 134, 130, 127], VFE: [350, 215, 200, 185, 177], VAPP: 132 };

export class Autopilot {
  constructor(own) {
    this.own = own; this.lat = null; this.latArm = null; this.vert = null; this.vertArm = new Set(); this.athr = null;
    this.thr = 0.5; this.prev = {}; this.cmd = null; this.stickT = 0; this.fma = {}; this.phase = 'gnd'; this.acc = 0; this.vsF = 0;
  }
  get S() { return this.own.sys?.s; }
  get F() { return this.S?.fcuS; }
  apOn() { const P = this.S?.ap; return !!(P && (P.ap1 || P.ap2)); }
  fdOn() { const s = this.own.sim; return !!(s.val('EFIS1.FD') || s.val('EFIS2.FD')); }
  reset() { this.lat = this.latArm = this.vert = null; this.vertArm.clear(); this.phase = 'gnd'; this.floor = 0; this.holdIdle = false; this.clbArm = false; }
  disconnect(why) { const P = this.S?.ap; if (P && (P.ap1 || P.ap2)) { P.ap1 = P.ap2 = false; P.onceT = this.own.sys.t; this.own.sys.sound?.apOnce?.(); if (why) this.own.say(why); } }
  // the speed the flight management aims for by itself
  managedSpeed(I, alt, ra) {
    const lev = this.own.sim.val('flaps.lever') ?? Math.round(I.flaps), fl = Math.max(lev, Math.round(I.flaps - 0.4));
    if (this.vert === 'SRS') return this.phase === 'ga' ? this.gaSpd : SPD.V2 + 10;
    if (this.exped) return this.vert === 'OP CLB' ? SPD.O : fl > 0 ? SPD.VFE[fl] - 7 : 340;
    if (this.phase === 'appr') return [SPD.O, SPD.S, SPD.F, 145, SPD.VAPP][lev];
    const m = alt < 10000 ? 250 : 290;   // (climbing: held below the flaps' limit until you raise them)
    return fl > 0 ? Math.min(m, SPD.VFE[fl] - 7) : m;
  }
  // the managed descent path: height above sea level (ft) here, its slope (radians) and the distance to go (m). From the
  // threshold out: the 3 degree glideslope for 9 NM, a shallow stretch to slow down in, an idle descent (2.4 degrees), and
  // near 10 000 ft a few miles to lose the speed above 250 kt
  profile(nav) {
    const P = nav.plan; if (!P || !P.rw) return null; const d = Math.max(0, nav.remaining()), el = P.dest.elev ?? 0; let h = el + 50, x = 0, slope = 0;
    for (const [len, deg] of [[9, 3], [9, 0.7], [Math.max(0, (9800 - el - 3580) / 254.7), 2.4], [6, 0.6], [400, 2.4]]) { const L = len * NM, k = Math.min(L, d - x); slope = deg * D2R; if (k <= 0) break; h += k * Math.tan(slope) * FT; x += k; if (k < L) break; }
    return { alt: h, d, slope };
  }
  // ------------------------------------------------------------------ every frame
  update(dt, I, nav, onGround) {
    const S = this.S, F = this.F; if (!S || !F) return (this.cmd = null);
    const own = this.own, sim = own.sim, alt = I.alt + (own.elev || 0), ra = I.alt - (own.groundFt || 0), trueHdg = nav.trueHdg(I.hdg), trueTrk = I.gs > 30 ? nav.trueHdg(I.track) : trueHdg;
    const ils = nav.ilsDev(alt), lnav = nav.plan ? nav.lnav(I.gs) : null, P = S.ap;
    const edge = (k, v) => { const had = k in this.prev, was = this.prev[k]; this.prev[k] = v; return had && was !== v; };
    const V = Math.max(60, I.tas) / KT, gam = Math.asin(clamp(I.vs / FT / 60 / V, -0.5, 0.5)), flLev = sim.val('flaps.lever') ?? 0;
    // acceleration along the path, smoothed (m/s2), from the airspeed
    if (dt > 0) { const a = ((I.ias - (this.lastIas ?? I.ias)) / KT) / dt; this.acc += (clamp(a, -6, 6) - this.acc) * Math.min(1, dt / 0.6); } this.lastIas = I.ias;
    const tla = S.tla || [0, 0], inCl = tla.every((t) => t >= 0 && t <= 25), toga = tla.some((t) => t > 38), flx = tla.some((t) => t > 31);
    // ---- take-off and go-around: the thrust levers start them
    if (onGround && flx && flLev > 0 && this.phase !== 'to') {
      this.phase = 'to'; this.vert = 'SRS'; this.lat = 'RWY'; this.vertArm.clear(); this.latArm = nav.plan && !F.hdgSel ? 'NAV' : null; this.clbArm = true; this.rwyTrk = trueHdg; P.athr = true;
      if (F.spdSel) F.spdSel = false;
      if (F.hdgSel) { this.toHdg = true; }
    } else if (onGround && this.phase === 'to' && !flx && I.ias < 90) { this.reset(); P.athr = false; }   // rejected
    if (edge('toga', toga) && toga && !onGround && flLev > 0 && this.phase !== 'to') {
      this.phase = 'ga'; this.vert = 'SRS'; this.lat = 'GA TRK'; this.latArm = nav.plan ? 'NAV' : null; this.vertArm.clear(); this.clbArm = true; this.rwyTrk = trueTrk; this.gaSpd = clamp(I.ias, SPD.VAPP, SPD.VAPP + 20); P.athr = true; F.spdSel = false; this.gaElev = own.groundFt || 0;
      for (const id of ['FCU.APPR', 'FCU.LOC']) if (sim.val(id)) sim.set(id, false); own.say('Go-around: SRS, GA TRK. Flaps one step up, then gear up.');
    }
    // ---- AP engagement: in flight only, above 100 ft
    if (this.apOn() && !this.wasAp && (onGround || ra < 100)) { P.ap1 = P.ap2 = false; own.say('Autopilot: engage it in flight, above 100 ft.'); }
    const apNow = this.apOn(), fd = this.fdOn(), guide = apNow || fd || this.vert === 'SRS';
    if (apNow && !this.wasAp) { own.say('Autopilot engaged.'); if (tla.every((t) => t > 3)) P.athr = true; }   // (the autothrust comes along, as it would be from the take-off)
    if ((apNow && !this.wasAp) || (fd && !this.wasFd && !onGround && !this.vert)) {   // basic modes when nothing is engaged: V/S and HDG as you fly
      if (!this.lat) { if (nav.plan && !F.hdgSel) this.lat = 'NAV'; else { this.lat = 'HDG'; F.hdg = Math.round(trueHdg) % 360; F.hdgSel = true; } }
      if (!this.vert) { this.vert = 'V/S'; F.vs = Math.round(I.vs / 100) * 100; F.vsSel = true; }
    }
    this.wasAp = apNow; this.wasFd = fd;
    if (!onGround && !apNow && !fd && this.vert && this.vert !== 'SRS') { this.vert = this.lat = null; this.vertArm.clear(); }
    // sidestick moved hard while the AP flies: instinctive disconnect
    const st = own.stick; if (apNow && (Math.abs(st.x) > 0.3 || Math.abs(st.y) > 0.3)) { this.stickT += dt; if (this.stickT > 0.15) this.disconnect('Autopilot disconnected by the sidestick.'); } else this.stickT = 0;
    // ---- FCU knobs and buttons
    const air = !onGround; const revert = (m) => { this.vert = m; };
    if (edge('hdgSel', F.hdgSel) && (air || !F.hdgSel)) {
      if (F.hdgSel) { this.lat = 'HDG'; if (this.latArm === 'NAV') this.latArm = null; if (['CLB', 'DES'].includes(this.vert)) revert(this.vert === 'CLB' ? 'OP CLB' : 'V/S'), F.vs = this.vert === 'V/S' ? Math.round(I.vs / 100) * 100 : F.vs; }   // managed climb / descent need NAV
      else if (nav.plan) { if (air) this.lat = 'NAV'; else if (this.phase === 'to') this.latArm = 'NAV'; } else { if (air) own.say('NAV needs a flight plan: open the Map (M) and choose a destination.'); if (air && this.lat) { F.hdgSel = this.prev.hdgSel = true; F.hdg = Math.round(trueHdg) % 360; this.lat = 'HDG'; } } }
    const up = F.alt > alt + 30, dn = F.alt < alt - 30, mgd = this.lat === 'NAV' || this.lat === 'LOC' || this.lat === 'LOC*';
    if (edge('altPull', F.altPullT) && air) { this.vert = up ? 'OP CLB' : dn ? 'OP DES' : 'ALT'; this.vertArm.delete('G/S'); this.clbArm = false; }
    if (edge('altPush', F.altPushT) && air) { this.vert = up ? (mgd ? 'CLB' : 'OP CLB') : dn ? (mgd && this.profile(nav) ? 'DES' : 'OP DES') : 'ALT'; this.vertArm.delete('G/S'); this.clbArm = false; }
    if (edge('vsSel', F.vsSel) && F.vsSel && air && this.vert !== 'V/S') { this.vert = 'V/S'; this.clbArm = false; if (!F.vs) F.vs = Math.round(I.vs / 100) * 100; }
    if (edge('vsVal', F.vs) && F.vsSel && air && this.vert !== 'V/S') this.vert = 'V/S';
    if (edge('spdSel', F.spdSel) && F.spdSel) { if (!this.spdSet) F.spd = Math.round(I.ias); if (this.vert === 'SRS' && air) { revert(up ? 'OP CLB' : 'V/S'); if (this.vert === 'V/S') F.vs = Math.round(I.vs / 100) * 100; this.clbArm = false; } }
    this.spdSet = F.spdSel || (this.spdWas !== undefined && F.spd !== this.spdWas) || (this.spdSet && F.prevSpd > own.sys.t); this.spdWas = F.spd;
    if (edge('altVal', F.alt) && (this.vert === 'ALT*')) { revert('V/S'); F.vs = Math.round(I.vs / 100) * 100; }   // turning the altitude away during the capture: reverts to V/S
    if (['OP CLB', 'CLB'].includes(this.vert) && F.alt < alt - 250) { revert('V/S'); F.vs = Math.round(I.vs / 100) * 100; }
    if (['OP DES', 'DES'].includes(this.vert) && F.alt > alt + 250) { revert('V/S'); F.vs = Math.round(I.vs / 100) * 100; }
    // EXPED: climb at green dot, descend at 340 kt, until the altitude is captured
    const ex = !!sim.val('FCU.EXPED'); if (edge('exped', ex) && ex && air) { if (up) this.vert = 'OP CLB'; else if (dn) this.vert = 'OP DES'; else sim.set('FCU.EXPED', false); }
    if (ex && !['OP CLB', 'OP DES'].includes(this.vert)) sim.set('FCU.EXPED', false); this.exped = ex && ['OP CLB', 'OP DES'].includes(this.vert);
    const locBtn = !!sim.val('FCU.LOC'), apprBtn = !!sim.val('FCU.APPR'), onLoc = this.lat === 'LOC' || this.lat === 'LOC*';
    if (edge('locBtn', locBtn)) { if (locBtn) { if (!onLoc) this.latArm = 'LOC'; if (apprBtn) sim.set('FCU.APPR', false); } else if (this.latArm === 'LOC') this.latArm = null; }
    if (edge('apprBtn', apprBtn)) { if (apprBtn) { if (!onLoc) this.latArm = 'LOC'; this.vertArm.add('G/S'); if (locBtn) sim.set('FCU.LOC', false); if (this.phase !== 'appr') this.phase = 'appr'; } else { this.vertArm.delete('G/S'); if (this.latArm === 'LOC') this.latArm = null; } }
    // the approach phase also starts by itself near the destination, low enough
    if (air && ['clb', 'gnd', 'crz'].includes(this.phase)) { const pr = this.profile(nav); if (pr && pr.d < 16 * NM && ra < 7200 && !['CLB', 'OP CLB'].includes(this.vert)) this.phase = 'appr'; }
    if (air && ['clb', 'gnd', 'crz'].includes(this.phase) && flLev >= 2 && this.vert !== 'SRS') this.phase = 'appr';
    if (this.phase === 'gnd' && air && ra > 1500) this.phase = 'clb';
    // ---- take-off and go-around sequence
    const field = this.phase === 'ga' ? this.gaElev || 0 : 0, agl = I.alt - field;
    if (this.vert === 'SRS' && air) {
      if (this.lat === 'RWY' && ra > 30) { this.rwyTrk = trueTrk; if (this.toHdg && F.hdgSel) this.lat = 'HDG'; else this.lat = 'RWY TRK'; this.toHdg = false; }
      if ((this.lat === 'RWY TRK' && ra > 30) || (this.lat === 'GA TRK' && ra > 400)) if (this.latArm === 'NAV' && lnav) { this.lat = 'NAV'; this.latArm = null; }
      if (agl > (S.fms?.acc && this.phase === 'to' ? S.fms.acc - own.elev : 1500) && ra > 400) { this.vert = F.alt > alt + 30 ? (this.lat === 'NAV' ? 'CLB' : 'OP CLB') : 'V/S'; if (this.vert === 'V/S') F.vs = clamp(Math.round(I.vs / 100) * 100, 0, 1500); this.clbArm = false; this.phase = 'clb'; }
    }
    const lvrClb = air && agl > (S.fms?.red ? S.fms.red - own.elev : 1500) && flx && this.vert !== null;
    // ---- lateral
    let bank = null, pedal = null;
    if (this.latArm === 'LOC' && ils && ils.along > 0 && Math.abs(angDiff(trueTrk, ils.crs)) < 115 && (Math.abs(ils.locDots) < 2.2 || Math.abs(ils.lat) < V * V / (G * 0.42) * (1 - Math.cos(angDiff(trueTrk, ils.crs) * D2R)) + 60)) { this.lat = 'LOC*'; this.latArm = null; this.prevLat = null; own.say(`LOC* - capturing the localizer for runway ${ils.id}.`); }
    if (this.lat === 'LOC*' && ils && Math.abs(ils.locDots) < 0.4 && Math.abs(angDiff(trueTrk, ils.crs)) < 4) this.lat = 'LOC';
    if ((this.lat === 'LOC' || this.lat === 'LOC*') && !ils) { this.lat = 'HDG'; F.hdg = Math.round(trueHdg) % 360; F.hdgSel = this.prev.hdgSel = true; }
    if (this.lat === 'NAV' && !lnav) { this.lat = 'HDG'; F.hdg = Math.round(trueHdg) % 360; F.hdgSel = this.prev.hdgSel = true; }
    // bank for a track error: a turn that rolls out on the line without overshooting (rate of turn proportional to the error)
    const lim = this.vert === 'SRS' && ra < 400 ? 15 : this.lat === 'LOC' ? 15 : I.ias < SPD.VLS[Math.min(4, Math.round(I.flaps))] + 5 ? 20 : 25;
    const turn = (err, tau, l = lim) => clamp(Math.atan((V * (err * D2R) / tau) / G) / D2R, -l, l) * D2R;
    if (this.lat === 'HDG') { let e = angDiff(F.hdg, F.trk ? trueTrk : trueHdg); if (Math.abs(e) > 150) { this.dirH ??= Math.sign(e); if (Math.sign(e) !== this.dirH) e = this.dirH * 180; } else this.dirH = undefined; bank = turn(e, 5.5); }
    else if (this.lat === 'RWY TRK' || this.lat === 'GA TRK') bank = turn(angDiff(this.rwyTrk, trueTrk), 6);
    else if (this.lat === 'RWY') bank = 0;
    else if (this.lat === 'NAV') bank = turn(angDiff(lnav.trk, trueTrk), 5.5);
    else if (this.lat === 'LOC*' || this.lat === 'LOC') {
      // intercept angle from the lateral offset; it shrinks as the square root far out (constant-bank capture), linear close in
      const L = ils.lat, a = Math.abs(L), lin = 180, cap = 0.42 * G * 0.55, kv = 0.085;   // cap: the sideways deceleration of the capture turn
      const vy = Math.sign(L) * (a < lin ? kv * a : Math.min(V * 0.6, Math.sqrt(Math.max(0, (kv * lin) ** 2 + 2 * cap * 0.55 * (a - lin)))));
      if (this.lat === 'LOC' && a < 60) this.latI = clamp((this.latI || 0) + L * dt * 0.0015, -2, 2); else this.latI = (this.latI || 0) * (1 - Math.min(1, dt));
      const want = wrap(ils.crs - Math.asin(clamp(vy / V, -0.75, 0.75)) / D2R - this.latI), nowA = Math.abs(angDiff(trueTrk, ils.crs));
      // approaching at an angle, not yet at the turn point: hold the intercept course
      bank = this.lat === 'LOC*' && nowA > 8 && Math.sign(angDiff(trueTrk, ils.crs)) === -Math.sign(L) && Math.abs(angDiff(want, ils.crs)) > nowA ? 0 : turn(angDiff(want, trueTrk), 4, this.lat === 'LOC' ? 15 : 25);
      if (ra < 30 && this.vert === 'FLARE') bank = clamp(bank, -2 * D2R, 2 * D2R);
    }
    // ---- vertical
    let vsCmd = null, gammaCmd = null;
    const vls = SPD.VLS[clamp(Math.round(I.flaps), 0, 4)], spdT = clamp(F.spdSel && this.vert !== 'SRS' ? F.spd : this.managedSpeed(I, alt, ra), 100, 350);
    // speed on the elevator: the path the energy allows, with part of it spent on the speed error
    const potential = gam + this.acc / G, spdPath = (vt, gmin, gmax, aMax = 0.06) => { const want = clamp((vt - I.ias) / KT * 0.09, -aMax * G, aMax * G) / G; return clamp(potential - want, gmin, gmax); };
    const vsG = (fpm) => Math.asin(clamp(fpm / FT / 60 / V, -0.4, 0.4));
    if (['V/S', 'OP CLB', 'OP DES', 'CLB', 'DES', 'SRS'].includes(this.vert)) {
      const d = F.alt - alt, vfs = Math.abs(I.vs) / 60, dir = Math.sign(d), moving = this.vert === 'V/S' ? Math.sign(F.vs) : this.vert === 'SRS' || this.vert.includes('CLB') ? 1 : -1;
      if (dir === moving && dir !== 0) { if (!(this.vert === 'SRS' && this.clbArm && F.alt > alt + 1500)) this.vertArm.add('ALT'); else this.vertArm.delete('ALT');
        if (air && ra > 200 && Math.sign(I.vs) === dir && Math.abs(d) < capture(vfs) + vfs * 0.8) { this.vert = 'ALT*'; this.vertArm.delete('ALT'); this.clbArm = false; if (this.phase === 'to' || this.phase === 'ga') this.phase = 'clb'; } }
      else this.vertArm.delete('ALT');
    } else this.vertArm.delete('ALT');
    if (this.vertArm.has('G/S') && ils && (this.lat === 'LOC' || this.lat === 'LOC*') && ils.gsDots > -1.5 && ils.gsDots < (I.vs < -300 ? 1.8 : 0.35) && ils.along > 300) { this.vert = 'G/S*'; this.vertArm.delete('G/S'); own.say('G/S* - capturing the glideslope.'); }
    if (this.vert === 'G/S*' && ils && Math.abs(ils.gsDots) < 0.3) this.vert = 'G/S';
    if ((this.vert === 'G/S' || this.vert === 'G/S*') && ra < 400 && (this.lat === 'LOC' || (this.lat === 'LOC*' && Math.abs(ils?.locDots ?? 9) < 1)) && air) { this.vert = 'LAND'; this.lat = 'LOC'; }
    if (this.vert === 'LAND' && ra < 50) { this.vert = 'FLARE'; this.fl0 = Math.max(300, -I.vs); this.flRa = ra; }
    if (['G/S', 'G/S*', 'LAND'].includes(this.vert) && !ils) { this.vert = 'V/S'; F.vs = Math.round(I.vs / 100) * 100; }
    let descIdle = false;
    switch (this.vert) {
      case 'SRS': gammaCmd = onGround ? null : spdPath(spdT, Math.max(vsG(120), 0.5 * potential), 12.5 * D2R + 0.03); if (gammaCmd != null) gammaCmd = Math.min(gammaCmd, (18 - I.alpha) * D2R); break;   // at least half the energy into height, never above 18 degrees of pitch
      case 'ALT': case 'ALT*': { const d = F.altHold ?? F.alt; const e = d - alt; vsCmd = Math.sign(e) * profileVs(Math.abs(e)) * 60; if (this.vert === 'ALT*' && Math.abs(e) < 20 && Math.abs(I.vs) < 300) { this.vert = 'ALT'; if (alt > 20000) this.phase = 'crz'; } break; }
      case 'V/S': { gammaCmd = F.trk ? clamp(F.vs / 1000, -9.9, 9.9) * D2R : vsG(F.vs);   // the speed limits still win: it will not climb itself into the stall or dive past the limit
        const lo = spdPath(vls - 2, -20 * D2R, 20 * D2R), hi = spdPath(Math.min(345, SPD.VFE[clamp(Math.round(I.flaps), 0, 4)] + 2), -20 * D2R, 20 * D2R);
        if (F.vs > 0 && I.ias < vls + 8) gammaCmd = Math.min(gammaCmd, lo); if (F.vs < 0 && I.ias > SPD.VFE[clamp(Math.round(I.flaps), 0, 4)] - 8) gammaCmd = Math.max(gammaCmd, hi); break; }
      case 'OP CLB': case 'CLB': gammaCmd = spdPath(spdT, Math.max(vsG(300), I.ias < spdT - 5 ? 0.3 * potential : -1), 15 * D2R); break;   // accelerating: about a third of the energy keeps climbing
      case 'OP DES': gammaCmd = spdPath(spdT, vsG(-5000), I.ias > spdT + 5 ? vsG(-500) : vsG(-300)); descIdle = true; break;
      case 'DES': { const pr = this.profile(nav), T = F.alt; if (!pr) { this.vert = 'OP DES'; break; }
        const e = alt - pr.alt;   // + = above the path
        if (e < -100) { vsCmd = -1000; }                               // early: 1000 ft/min until the path comes down to you
        else { gammaCmd = -pr.slope * (I.gs / Math.max(60, I.tas)) - clamp(e * 0.00009, -0.02, 0.035); descIdle = e > 100; const sp = spdPath(spdT + 15, -8 * D2R, 0); if (I.ias > spdT + 8) gammaCmd = Math.max(gammaCmd, sp); }
        if (e > 1500 && !this.saidHigh) { this.saidHigh = true; own.say('High on the descent path: use the speed brake (S).'); } if (e < 500) this.saidHigh = false; break; }
      case 'G/S*': case 'G/S': case 'LAND': {
        const hGs = Math.max(0, ils.along + 300) * Math.tan(3 * D2R), e = ils.h - hGs, ed = clamp((I.vs / FT / 60 + (I.gs / KT) * Math.tan(3 * D2R)), -6, 6);
        gammaCmd = -3 * D2R - clamp((e * 0.14 + ed * 0.35) / V, -0.05, 0.05); break; }
      case 'FLARE': vsCmd = -Math.max(120, this.fl0 * Math.pow(clamp(ra / Math.max(20, this.flRa), 0, 1), 0.75)); break;
    }
    if (vsCmd != null) gammaCmd = vsG(vsCmd);
    // ---- on the ground after an autoland: roll out on the centreline, then the autopilot lets go at taxi speed
    if (onGround && (this.vert === 'FLARE' || this.lat === 'ROLL OUT')) { this.lat = 'ROLL OUT'; this.vert = 'ROLL OUT'; gammaCmd = null; bank = null;
      if (ils) pedal = clamp(-ils.lat * 0.015 - angDiff(trueTrk, ils.crs) * 0.06 - (own.fm.w[2] * 57.3) * 0.12, -1, 1);
      this.rollBrake = I.gs > 60 ? 0.38 : 0;   // braked down to 60 kt, like the autobrake; from there the brakes are yours
      if (I.gs < 15 || (I.gs < 60 && Math.abs(own.pedal || 0) > 0.3)) { this.disconnect('Autoland complete: autopilot off. Thrust levers to IDLE (A), then taxi clear.'); this.reset(); this.holdIdle = true; } }
    if (this.lat !== 'ROLL OUT') this.rollBrake = 0;
    if (onGround && this.lat !== 'ROLL OUT' && this.phase !== 'to') { if (this.apOn()) this.disconnect('Autopilot off: on the ground.'); if (this.vert || this.lat) this.reset(); }
    F.vsSel = this.vert === 'V/S'; this.prev.vsSel = F.vsSel; this.prev.vsVal = F.vs;   // the V/S window follows the mode
    // ---- autothrust
    this.athr = null;
    const fl0 = clamp(Math.round(I.flaps), 0, 4), aFloor = [9.5, 13, 13, 12.5, 12][fl0];
    if (air && ra > 100 && I.alpha > aFloor && !toga && own.sys.s.eng?.some((e) => e.running)) this.floor = 1;   // alpha floor: full thrust by itself
    if (this.floor && (onGround || !P.athr && !this.floorA)) this.floor = 0;
    if (this.floor === 1) { this.floorA = true; P.athr = true; if (I.alpha < aFloor - 2) this.floor = 2; }
    if (this.floor === 2 && (I.ias > spdT + 3 || toga)) { this.floor = 0; this.floorA = false; this.thr = 1; }
    if (P.athr) {
      if (this.floor) { this.athr = this.floor === 1 ? 'A.FLOOR' : 'TOGA LK'; this.thr = 1; }
      else if (flx) this.athr = toga ? 'MAN TOGA' : 'MAN FLX';
      else if (inCl && !onGround || this.vert === 'ROLL OUT' || this.vert === 'FLARE') {
        if ((this.vert === 'FLARE' && ra < 35) || this.vert === 'ROLL OUT') this.athr = 'RETARD';
        else if (['OP CLB', 'CLB', 'SRS'].includes(this.vert)) this.athr = 'THR CLB';
        else if (this.vert === 'OP DES' || descIdle) this.athr = 'THR IDLE';
        else this.athr = 'SPEED';
        // flying by hand and not following the climb or descent order: thrust goes back to holding the speed
        if (!apNow && ((this.athr === 'THR CLB' && I.ias > spdT + 8) || (this.athr === 'THR IDLE' && I.ias < spdT - 8))) this.handSpd = true;
        if (apNow || !['THR CLB', 'THR IDLE'].includes(this.athr)) this.handSpd = false; if (this.handSpd) this.athr = 'SPEED';
        const tgt = this.athr === 'THR CLB' ? 1 : this.athr === 'THR IDLE' || this.athr === 'RETARD' ? 0 : null;
        if (tgt != null) this.thr += clamp(tgt - this.thr, -0.2 * dt, 0.2 * dt);
        else { // SPEED: the wanted acceleration against the real one; the path change is fed forward so a level-off does not overspeed
          const want = clamp((spdT - I.ias) / KT * 0.1, -0.7, 0.7), ff = gammaCmd != null ? clamp((gammaCmd - (this.gcF ?? gammaCmd)) / Math.max(dt, 1e-3), -0.03, 0.03) : 0;
          this.thr = clamp(this.thr + dt * 0.16 * (want - this.acc) + ff * dt * 2.2, 0, 1); }
      }
    }
    this.gcF = gammaCmd;
    // after an autoland the autothrust holds idle until the thrust levers are brought back to IDLE
    if (this.holdIdle) { if (tla.every((t) => t <= 1)) { this.holdIdle = false; P.athr = false; } else { this.athr = 'RETARD'; this.thr = 0; } }
    if (onGround && this.phase === 'gnd' && P.athr && tla.every((t) => t <= 1) && !this.holdIdle && I.gs < 60) P.athr = false;   // levers at idle: A/THR off
    if (this.athr === 'RETARD' && tla.some((t) => t > 1) && (this.lastSaid || 0) < own.sys.t - 8 && onGround) { this.lastSaid = own.sys.t; own.say('RETARD - thrust levers to IDLE (hold A).'); }
    S.athrCmd = this.athr && !this.athr.startsWith('MAN') ? this.thr : null; S.athrToga = !!this.floor;
    if (S.athrCmd == null) this.thr = clamp((((S.eng?.[0]?.n1 ?? 20) - 19.6) / 61), 0, 1);   // follow the engines so engaging is smooth
    // ---- what the fly-by-wire gets
    this.cmd = apNow ? { gamma: gammaCmd, bank, pedal, brake: this.rollBrake || 0, gRate: this.vert === 'FLARE' ? 3 : this.vert === 'SRS' ? 1.2 : 1.0 } : null;
    // ---- flight director bars: how far (degrees) to pitch and roll to follow the orders, smoothed
    if (fd && gammaCmd != null && bank != null && air) { const k = Math.min(1, dt / 0.35), pB = clamp((gammaCmd - gam) / D2R, -8, 8), rB = clamp(bank / D2R - I.roll, -30, 30); this.fdP = (this.fdP ?? pB) + (pB - (this.fdP ?? pB)) * k; this.fdR = (this.fdR ?? rB) + (rB - (this.fdR ?? rB)) * k; }
    else if (fd && this.vert === 'SRS' && onGround && I.ias > SPD.VR - 8) { this.fdP = 12.5 - I.pitch; this.fdR = 0; } else this.fdP = this.fdR = null;
    // ---- flight mode annunciator (PFD top and the panel)
    const vArm = [...this.vertArm]; if (this.clbArm) vArm.unshift(this.latArm === 'NAV' || this.lat === 'NAV' ? 'CLB' : 'OP CLB');
    if (guide || !air) this.fma = { athr: this.athr || (P.athr ? 'A/THR' : ''), athrArmed: P.athr && (!this.athr || this.athr.startsWith('MAN')), lvrClb,
      vert: this.vert === 'V/S' ? (F.trk ? `FPA ${(F.vs / 1000).toFixed(1)}` : `V/S ${F.vs > 0 ? '+' : ''}${F.vs}`) : this.vert || '', lat: this.lat || '', armed: (vArm.join(' ') + (this.latArm ? ' ' + this.latArm : '')).trim(), vArm: vArm.join(' '), lArm: this.latArm || '',
      ap: apNow ? (P.ap1 ? 'AP1' : 'AP2') : '', spdT, spdM: !F.spdSel, altT: F.alt, ils, lnav, loc: this.lat === 'LOC' || this.lat === 'LOC*', gs: ['G/S', 'G/S*', 'LAND', 'FLARE'].includes(this.vert) };
    else this.fma = { athr: this.athr || (P.athr ? 'A/THR' : ''), athrArmed: P.athr && (!this.athr || this.athr.startsWith('MAN')), lvrClb: false, vert: '', lat: '', armed: '', vArm: '', lArm: '', ap: '', spdT, spdM: !F.spdSel, altT: F.alt, ils, lnav };
    Object.assign(this.fma, { fdP: this.fdP, fdR: this.fdR, fd: fd ? (sim.val('EFIS1.FD') ? '1' : '-') + ' FD ' + (sim.val('EFIS2.FD') ? '2' : '-') : '', acc: this.acc * KT, phase: this.phase });
    return this.cmd;
  }
}
// altitude capture: a constant gentle pull (0.05 g) that fades into an exponential over the last feet
const ACAP = 1.6, TAU = 6, DL = ACAP * TAU * TAU;   // ft/s2, s, ft
function profileVs(e) { return e < DL ? e / TAU : Math.sqrt(2 * ACAP * (e - DL / 2)); }          // ft/s for a height error e (ft)
function capture(v) { return v < ACAP * TAU ? v * TAU : (v * v) / (2 * ACAP) + DL / 2; }        // ft before the altitude where the capture starts at v ft/s
