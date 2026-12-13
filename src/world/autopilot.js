// Autopilot, flight director modes and autothrust, driven from the FCU on the glareshield, as on the A320.
//
// FCU (glareshield; click a knob to PUSH, right-click to PULL, wheel or drag to turn):
//   SPD knob   pull: selected speed (the window) · push: managed speed (250 kt below 10 000 ft, 290 above,
//              flap speeds with flaps out, 140 kt with FULL)
//   HDG knob   pull: HDG (fly the selected heading) · push: NAV (follow the flight plan from the map)
//   ALT knob   turn: target altitude · pull: OP CLB / OP DES (climb or descend to it, speed on the elevator,
//              thrust CLB or IDLE) · push: CLB / DES (the same, managed)
//   V/S knob   pull: V/S (hold the selected vertical speed) · push: level off (V/S 0)
//   LOC        arm the localizer · APPR: arm the localizer and the glideslope (an ILS approach, then autoland)
//   AP 1 / AP 2  engage / disengage (sidestick moved hard, or its red button, also disengages) · A/THR
// Modes: lateral HDG, NAV, LOC*, LOC, ROLL OUT; vertical ALT, ALT*, V/S, OP CLB, OP DES, CLB, DES, G/S*, G/S,
// LAND, FLARE; autothrust SPEED, THR CLB, THR IDLE, RETARD. Armed modes (blue) engage by themselves: ALT when the
// target altitude is reached, NAV, LOC when the localizer comes alive, G/S once on the localizer.
// The autopilot flies through the fly-by-wire (it asks for a flight path and a bank); A/THR sets N1 between idle
// and the climb detent (thrust levers in CL, as in the real aircraft).
import { angDiff, wrap } from './nav.js';

const D2R = Math.PI / 180, FT = 3.28084, KT = 1.94384;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export class Autopilot {
  constructor(own) {
    this.own = own; this.lat = null; this.latArm = null; this.vert = null; this.vertArm = new Set(); this.athr = null;
    this.thr = 0.5; this.lastIas = 0; this.prev = {}; this.cmd = null; this.altCapVs = 0; this.stickT = 0; this.fma = {};
  }
  get S() { return this.own.sys?.s; }
  get F() { return this.S?.fcuS; }
  apOn() { const P = this.S?.ap; return !!(P && (P.ap1 || P.ap2)); }
  disconnect(why) { const P = this.S?.ap; if (P && (P.ap1 || P.ap2)) { P.ap1 = P.ap2 = false; P.onceT = this.own.sys.t; this.own.sys.sound?.apOnce?.(); if (why) this.own.say(why); } }
  managedSpeed(I, alt) {
    const fl = Math.round(I.flaps);
    if (fl > 0) return [0, 200, 180, 160, 140][fl];
    return alt < 10000 ? 250 : 290;
  }
  // ------------------------------------------------------------------ every frame
  update(dt, I, nav, onGround) {
    const S = this.S, F = this.F; if (!S || !F) return (this.cmd = null);
    const sim = this.own.sim, alt = I.alt + (this.own.elev || 0), ra = I.alt - (this.own.groundFt || 0), trueHdg = nav.trueHdg(I.hdg), trueTrk = I.gs > 30 ? nav.trueHdg(I.track) : trueHdg;
    const ils = nav.ilsDev(alt), lnav = nav.plan ? nav.lnav(I.gs) : null;
    const ap = this.apOn(), P = S.ap, edge = (k, v) => { const was = this.prev[k]; this.prev[k] = v; return was !== undefined && was !== v; };
    // AP may engage only in flight, 100 ft above the ground and 5 s after lift-off
    if (ap && (onGround || ra < 100) && !this.wasAp) { P.ap1 = P.ap2 = false; this.own.say('Autopilot: engage it in flight, above 100 ft.'); }
    const apNow = this.apOn();
    // engaging: keep what the aircraft is doing (HDG or NAV, V/S) unless a mode is already active
    if (apNow && !this.wasAp) {
      if (!this.lat) { if (nav.plan && !F.hdgSel) this.lat = 'NAV'; else { this.lat = 'HDG'; F.hdg = Math.round(trueHdg); F.hdgSel = true; } }
      if (!this.vert) { this.vert = 'V/S'; F.vs = Math.round(I.vs / 100) * 100; F.vsSel = true; }
      this.own.say('Autopilot engaged.');
    }
    this.wasAp = apNow;
    // sidestick moved hard while the AP flies: instinctive disconnect
    const st = this.own.stick; if (apNow && (Math.abs(st.x) > 0.45 || Math.abs(st.y) > 0.45)) { this.stickT += dt; if (this.stickT > 0.15) this.disconnect('Autopilot disconnected by the sidestick.'); } else this.stickT = 0;
    // ---- FCU knobs and buttons
    if (edge('hdgSel', F.hdgSel)) { if (F.hdgSel) { this.lat = this.lat === 'LOC' || this.lat === 'LOC*' ? 'HDG' : 'HDG'; this.latArm = this.latArm === 'NAV' ? null : this.latArm; } else if (nav.plan) { if (this.lat === 'HDG' || !this.lat) this.lat = 'NAV'; } else this.own.say('NAV: no flight plan - make one on the map (M).'); }
    if (edge('altPull', F.altPullT)) { this.vert = F.alt > alt + 30 ? 'OP CLB' : F.alt < alt - 30 ? 'OP DES' : 'ALT'; this.vertArm.delete('G/S'); }
    if (edge('altPush', F.altPushT)) { this.vert = F.alt > alt + 30 ? 'CLB' : F.alt < alt - 30 ? 'DES' : 'ALT'; }
    if (edge('vsSel', F.vsSel) && F.vsSel) this.vert = 'V/S';
    if (edge('vsVal', F.vs) && this.vert !== 'V/S' && F.vsSel) this.vert = 'V/S';
    const locBtn = !!sim.val('FCU.LOC'), apprBtn = !!sim.val('FCU.APPR');
    if (edge('locBtn', locBtn)) { if (locBtn) { this.latArm = 'LOC'; if (apprBtn) sim.set('FCU.APPR', false); } else if (this.latArm === 'LOC') this.latArm = null; }
    if (edge('apprBtn', apprBtn)) { if (apprBtn) { this.latArm = this.lat === 'LOC' ? null : 'LOC'; this.vertArm.add('G/S'); if (locBtn) sim.set('FCU.LOC', false); } else { this.vertArm.delete('G/S'); if (this.latArm === 'LOC') this.latArm = null; } }
    // ---- lateral
    let bank = null, pedal = null;
    if (this.latArm === 'LOC' && ils && ils.along > 0 && Math.abs(ils.locDots) < 2.2) { this.lat = 'LOC*'; this.latArm = null; this.own.say(`LOC* - capturing the localizer for runway ${ils.id}.`); }
    if (this.lat === 'LOC*' && ils && Math.abs(ils.locDots) < 0.5 && Math.abs(angDiff(trueHdg, ils.crs)) < 15) this.lat = 'LOC';
    if ((this.lat === 'LOC' || this.lat === 'LOC*') && !ils) this.lat = 'HDG';
    if (this.lat === 'NAV' && !lnav) { this.lat = 'HDG'; F.hdg = Math.round(trueHdg); F.hdgSel = true; }
    if (this.lat === 'HDG') bank = clamp(angDiff(F.hdg, trueHdg) * 2, -25, 25) * D2R;
    else if (this.lat === 'NAV') bank = clamp(angDiff(lnav.trk, trueTrk) * 2, -25, 25) * D2R;
    else if (this.lat === 'LOC*' || this.lat === 'LOC') {
      // intercept angle from the lateral offset, damped by how fast the offset changes
      const dLat = this.prevLat != null ? (ils.lat - this.prevLat) / Math.max(dt, 1e-3) : 0; this.prevLat = ils.lat;
      if (this.lat === 'LOC' && Math.abs(ils.lat) < 60) this.latI = clamp((this.latI || 0) * (1 - dt * 0.05) + ils.lat * dt * 0.002, -1.5, 1.5); else this.latI = 0;
      const want = wrap(ils.crs - clamp(ils.lat * 0.05 + dLat * 0.9 + this.latI, -35, 35)); bank = clamp(angDiff(want, trueTrk) * 1.8, this.lat === 'LOC' ? -15 : -25, this.lat === 'LOC' ? 15 : 25) * D2R;
      if (ra < 30 && this.vert === 'FLARE') bank = clamp(bank, -2 * D2R, 2 * D2R);
    }
    // ---- vertical
    let vsCmd = null, gammaCmd = null; const V = Math.max(60, I.tas) / KT;
    const spdT = F.spdSel ? F.spd : this.managedSpeed(I, alt);
    const armAlt = ['V/S', 'OP CLB', 'OP DES', 'CLB', 'DES'].includes(this.vert);
    if (armAlt) {
      const dir = Math.sign(F.alt - alt), moving = this.vert === 'V/S' ? Math.sign(F.vs) : this.vert.includes('CLB') ? 1 : -1;
      if (dir === moving && dir !== 0) { this.vertArm.add('ALT'); if (Math.abs(F.alt - alt) < Math.max(60, Math.abs(I.vs) / 7)) { this.vert = 'ALT*'; this.altCapVs = Math.max(300, Math.abs(I.vs)); this.vertArm.delete('ALT'); } }
      else this.vertArm.delete('ALT');
    } else this.vertArm.delete('ALT');
    if (this.vertArm.has('G/S') && ils && (this.lat === 'LOC' || this.lat === 'LOC*') && ils.gsDots > -1.5 && ils.gsDots < (I.vs < -300 ? 2.0 : 0.8) && ils.along > 300) { this.vert = 'G/S*'; this.vertArm.delete('G/S'); this.own.say('G/S* - capturing the glideslope.'); }
    if (this.vert === 'G/S*' && ils && Math.abs(ils.gsDots) < 0.3) this.vert = 'G/S';
    if ((this.vert === 'G/S' || this.vert === 'G/S*') && ra < 400 && (this.lat === 'LOC' || (this.lat === 'LOC*' && Math.abs(ils?.locDots ?? 9) < 1)) && !onGround) { this.vert = 'LAND'; this.lat = 'LOC'; }
    if (this.vert === 'LAND' && ra < 45) this.vert = 'FLARE';
    if ((this.vert === 'G/S' || this.vert === 'G/S*' || this.vert === 'LAND') && !ils) { this.vert = 'V/S'; F.vs = Math.round(I.vs / 100) * 100; F.vsSel = true; }
    switch (this.vert) {
      case 'ALT': vsCmd = clamp((F.alt - alt) * 4, -1000, 1000); break;
      case 'ALT*': vsCmd = clamp((F.alt - alt) * 4, -this.altCapVs, this.altCapVs); if (Math.abs(F.alt - alt) < 25 && Math.abs(I.vs) < 250) this.vert = 'ALT'; break;
      case 'V/S': vsCmd = F.vs; break;
      case 'OP CLB': case 'CLB': case 'OP DES': case 'DES': {   // speed on the elevator
        const up = this.vert.includes('CLB'), g0 = Math.asin(clamp(I.vs / FT / 60 / V, -0.5, 0.5));
        gammaCmd = g0 + clamp((I.ias - spdT) * 0.0022, -0.035, 0.035);
        const vmin = up ? 400 : -6000, vmax = up ? 6000 : -500; gammaCmd = clamp(gammaCmd, Math.asin(clamp(vmin / FT / 60 / V, -0.5, 0.5)), Math.asin(clamp(vmax / FT / 60 / V, -0.5, 0.5)));
        break; }
      case 'G/S*': case 'G/S': case 'LAND': {
        const hGs = Math.max(0, ils.along + 300) * Math.tan(3 * D2R), e = ils.h - hGs;
        gammaCmd = -3 * D2R - clamp(e * 0.004, -0.045, 0.045); break; }
      case 'FLARE': vsCmd = -Math.max(110, ra * 11); break;
    }
    if (vsCmd != null) gammaCmd = Math.asin(clamp(vsCmd / FT / 60 / V, -0.4, 0.4));
    // on the ground after an autoland: roll out on the centreline, then the autopilot lets go at taxi speed
    if (onGround && (this.vert === 'FLARE' || this.lat === 'ROLL OUT')) { this.lat = 'ROLL OUT'; this.vert = 'ROLL OUT'; gammaCmd = null; bank = null;
      if (ils) pedal = clamp(-ils.lat * 0.015 - angDiff(trueTrk, ils.crs) * 0.06 - (this.own.fm.w[2] * 57.3) * 0.12, -1, 1);
      this.rollBrake = I.gs > 12 ? 0.38 : 0;   // autobrake (MED) until taxi speed
      if (I.gs < 15) { this.disconnect('Autoland complete: autopilot off. Thrust levers to IDLE (A), then taxi clear.'); this.lat = this.vert = null; this.holdIdle = true; } }
    if (this.lat !== 'ROLL OUT') this.rollBrake = 0;
    if (onGround && this.lat !== 'ROLL OUT') { if (this.apOn()) this.disconnect('Autopilot off: on the ground.'); this.lat = null; this.vert = null; this.vertArm.clear(); this.latArm = null; }
    // FCU windows follow the modes: V/S shown only in V/S
    F.vsSel = this.vert === 'V/S';
    // ---- autothrust
    const tla = this.S.tla || [0, 0], inCl = tla.every((t) => t >= 0 && t <= 25), toga = tla.some((t) => t > 25);
    this.athr = null;
    if (P.athr) {
      if (toga) this.athr = tla.some((t) => t > 38) ? 'MAN TOGA' : 'MAN FLX';
      else if (inCl) {
        if ((this.vert === 'FLARE' && ra < 25) || this.vert === 'ROLL OUT') this.athr = 'RETARD';
        else if (this.vert === 'OP CLB' || this.vert === 'CLB') this.athr = 'THR CLB';
        else if (this.vert === 'OP DES' || this.vert === 'DES') this.athr = 'THR IDLE';
        else this.athr = 'SPEED';
        const acc = (I.ias - (this.lastIas || I.ias)) / Math.max(dt, 1e-3);
        const tgt = this.athr === 'THR CLB' ? 1 : this.athr === 'THR IDLE' || this.athr === 'RETARD' ? 0 : null;
        this.thr = tgt != null ? this.thr + clamp(tgt - this.thr, -0.25 * dt, 0.25 * dt) : clamp(this.thr + dt * (0.008 * (spdT - I.ias) - 0.07 * acc), 0, 1);
      }

    }
    this.lastIas = I.ias;
    // after an autoland the autothrust holds idle until the thrust levers are brought back to IDLE
    if (this.holdIdle) { if (tla.every((t) => t <= 1)) { this.holdIdle = false; P.athr = false; } else { this.athr = 'RETARD'; this.thr = 0; } }
    if (this.athr === 'RETARD' && (this.lastSaid || 0) < this.own.sys.t - 8 && onGround) { this.lastSaid = this.own.sys.t; this.own.say('RETARD - thrust levers to IDLE (hold A).'); }
    S.athrCmd = this.athr && !this.athr.startsWith('MAN') ? this.thr : null;
    if (!S.athrCmd) this.thr = clamp((((S.eng?.[0]?.n1 ?? 20) - 19.6) / 61), 0, 1);   // follow the engines so engaging is smooth
    // ---- what the fly-by-wire gets
    this.cmd = apNow ? { gamma: gammaCmd, bank, pedal, brake: this.rollBrake || 0, gRate: this.vert === 'FLARE' ? 3 : 1.4 } : null;
    // ---- flight mode annunciator (PFD top and the panel)
    const blue = [...this.vertArm].join(' ') + (this.latArm ? ' ' + this.latArm : '');
    this.fma = { athr: this.athr || (P.athr ? 'A/THR' : ''), athrArmed: P.athr && (!this.athr || this.athr.startsWith('MAN')),
      vert: this.vert === 'V/S' ? `V/S ${F.vs > 0 ? '+' : ''}${F.vs}` : this.vert || '', lat: this.lat || '', armed: blue.trim(),
      ap: apNow ? (P.ap1 ? 'AP1' : 'AP2') : '', spdT, altT: F.alt, ils, lnav, loc: this.lat === 'LOC' || this.lat === 'LOC*', gs: this.vert === 'G/S' || this.vert === 'G/S*' || this.vert === 'LAND' || this.vert === 'FLARE' };
    return this.cmd;
  }
}
