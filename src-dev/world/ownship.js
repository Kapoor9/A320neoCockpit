// Your A320: the flight model (flight.js) on its gear and in the air, driven by the cockpit's controls.
// Thrust from each engine's real N1, brakes and parking brake, nose-wheel steering (tiller up to 75 degrees at low
// speed, rudder pedals +/-6 degrees at speed; needs the yellow hydraulic system and the A/SKID & N/W STRG switch ON),
// the sidestick (mouse or arrow keys, stick.js), flaps, gear and speed brake levers, and a push-back tug.
// Keyboard: Q / A thrust levers (on the ground Q steps 25 % -> 45 % -> FLX, double-tap: 45 % / TOGA; R hold = max reverse) · B brakes (hold) · Shift+B parking
// brake · Z / X tiller on the ground, rudder pedals in the air (hold) · F / Shift+F flaps down / up · G gear ·
// / speed brake · P push-back · V mouse sidestick · arrow keys sidestick.
// It also gives the cockpit its feel: the ride through the oleos, a shake that grows with speed on the ground,
// buffet, the touchdown, tyre rumble, runway-light thumps and the wind.
import { STANDS, OWN_STAND, RUNWAYS, ARR, DEP, PLACE, pushFace, runwayEnd } from './airport.js';
import { FlightModel, REF, thrustFrac } from './flight.js';
import { Nav, dist } from './nav.js';
import { Autopilot } from './autopilot.js';
import { applyPreset } from '../cockpit/sim/presets.js';

const WB = 12.64, TMAX = 110000, KT = 1.94384;
const ROLL_DRAG = 0.012 * 64000 * 9.81;   // the flight model's rolling friction once moving (flight.js)
let TAXI_PUSH = 22000;                    // extra push at 25 % N1 on the ground (both engines), see engineThrust
// lever angles that give 25 % and 45 % N1 (systems.js: N1 = 19.6 + TLA / 22 x 61 below the CL detent); FLX/MCT = 33
const TLA25 = (25 - 19.6) / 61 * 22, TLA45 = (45 - 19.6) / 61 * 22, GROUND_STOPS = [TLA25, TLA45, 33];
const rad = (d) => (d * Math.PI) / 180, deg = (r) => (r * 180) / Math.PI, clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const fwd = (h) => [Math.sin(rad(h)), Math.cos(rad(h))];   // unit vector (E, N) for a true heading

export class Ownship {
  constructor(world, sim, systems) {
    this.world = world; this.sim = sim; this.sys = systems;
    const st = STANDS.find((s) => s.id === OWN_STAND); this.stand = st;
    const f = fwd(st.hdg); this.m = [st.stop[0] - f[0] * WB, st.stop[1] - f[1] * WB];   // main gear centre
    this.hdg = st.hdg; this.u = 0; this.tiller = 0; this.steer = 0; this.brake = 0; this.keys = new Set(); this.tug = null; this.t = 0;
    this.fm = new FlightModel(st.stop[0], st.stop[1], st.hdg); this.pedal = 0; this.shake = [0, 0, 0, 0, 0]; this.touchK = 0; this.kick = 0; this.lastTouch = null;
    this.stick = { x: 0, y: 0 };   // set by the sidestick (stick.js) every frame
    world.ownship = this;
    this.nav = new Nav(); this.ap = new Autopilot(this); this.elev = PLACE.elev ?? 13; this.groundY = 0; this.groundFt = 0; this.nav.place(st.stop[0], st.stop[1]);
    addEventListener('keydown', (e) => this.key(e, true)); addEventListener('keyup', (e) => this.key(e, false));
    addEventListener('blur', () => { this.keys.clear(); this.shiftDown = false; });
    this.hud = this.makeHud();
    this.sync();
  }
  key(e, down) {
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName) || e.target?.isContentEditable || e.metaKey || e.ctrlKey || e.altKey) return;
    const D = this.world.drone; if (D?.active && !D.cab) return;   // the keys fly the drone camera then (a window seat still flies)
    const k = e.key.toLowerCase();
    // Shift alone, held, is the toe brakes: the longer you hold it the harder they press (light to full over ~3.5 s);
    // Shift used with another key (Shift+B park brake, Shift+F, Shift+A ...) is just a modifier and doesn't brake
    if (k === 'shift') { if (down && !e.repeat) { this.shiftDown = true; this.shiftUsed = false; this.shiftHold = 0; } if (!down) this.shiftDown = false; return; }
    if (down && e.shiftKey) this.shiftUsed = true;
    if (!['q', 'a', 'r', 'b', 'z', 'x', 'p', 'f', 'g', 's', '/', '?'].includes(k)) return;
    if (k === 'r' && e.shiftKey) return;   // Shift+R is 'back to the gate' (handled elsewhere)
    e.preventDefault();
    if (down && !e.repeat) {
      if (k === 'r' && e.shiftKey) return;
      if (k === 'f') { const v = this.sim.val('flaps.lever') ?? 0, n = Math.max(0, Math.min(4, v + (e.shiftKey ? -1 : 1))); this.sim.set('flaps.lever', n); this.say(`Flaps ${['0 (UP)', '1', '2', '3', 'FULL'][n]}.`); return; }
      if (k === 'g') { const v = this.sim.val('gear.lever') ?? 1; if (v && this.fm.info().onGround) return this.say('Gear: it stays down on the ground.'); this.sim.set('gear.lever', v ? 0 : 1); this.say(`Gear ${v ? 'UP' : 'DOWN'}.`); return; }
      if (k === '/' || k === '?') { const c = this.sim.get('speedbrake.lever'); if (e.shiftKey || k === '?') { if (c) c.armed = !c.armed; this.say(`Ground spoilers ${c?.armed ? 'ARMED' : 'disarmed'}.`); return; } const v = this.sim.val('speedbrake.lever') ?? 0, n = (v + 1) % 3; this.sim.set('speedbrake.lever', n); this.say(`Speed brake ${['RETRACTED', 'HALF', 'FULL'][n]}.`); return; }
      if (k === 's') {   // speed brake: S extends one step (RET -> 1/2 -> FULL), Shift+S retracts one step
        const v = this.sim.val('speedbrake.lever') ?? 0, n = Math.max(0, Math.min(2, v + (e.shiftKey ? -1 : 1))); this.sim.set('speedbrake.lever', n); this.say(`Speed brake ${['RETRACTED', '1/2', 'FULL'][n]}.`); return; }
      if (k === 'b' && e.shiftKey) { this.sim.set('parkBrake.handle', this.sim.val('parkBrake.handle') ? 0 : 1); return; }
      if (k === 'p') { this.tug ? this.stopTug('Push-back stopped.') : this.startPush(); return; }
      if (k === 'q' || k === 'a') this.leverKey(k);
      if (k === 'r') this.reverseKey(true);
    }
    if (!down && (k === 'q' || k === 'a')) this.lev = null;
    if (!down && k === 'r') this.reverseKey(false);
    if (down) this.keys.add(k); else this.keys.delete(k);
  }
  // ---------------- thrust levers from the keyboard
  // ON THE GROUND (Q): hold Q and the levers run up to the spool-up setting (25 % N1) and stop; release and hold again:
  // 45 % N1; again: FLX/MCT (CL is skipped). Double-tap Q below 45 %: straight to 45 %, the engines spooling at their
  // quick (25-45 %) pace the whole way; double-tap at 45 % or above: TOGA. A brings the levers down smoothly to idle.
  // IN THE AIR: hold A at FLX/MCT or TOGA and the levers come back to CL and stop; between idle and CL, Q and A move
  // them up and down smoothly (as before).
  // R (on the ground): hold for maximum reverse - the levers go to max reverse, the reversers open, then the engines
  // spool up; release R and the levers return to idle by themselves (the reversers stow once the engines are near idle).
  leverKey(k) {
    const onG = this.fm.info().onGround, v = this.sim.val('thrust.lever1') ?? 0, now = performance.now();
    if (k === 'q' && onG) {
      const dbl = this._qT && now - this._qT < 350; this._qT = dbl ? 0 : now;
      if (dbl) {
        const to45 = v < TLA45 - 0.05;
        if (to45 && ((this.sys.s?.eng || []).some((E) => E.running && E.n1 < 25.5))) (this.sys.s.eng || []).forEach((E) => { if (E.running) E.fast = true; });
        this.lev = null; this.setLevers(to45 ? TLA45 : 45); return;
      }
      const stop = GROUND_STOPS.find((d) => d > v + 0.05); if (stop == null) return;
      this.lev = { dir: 1, to: stop, held: 0, pause: 0 }; return;
    }
    if (k === 'a' && !onG && v > 22.05) { this.lev = { dir: -1, to: 22, held: 0, pause: 0 }; return; }   // FLX/TOGA -> CL, then stop
    this.lev = { dir: k === 'q' ? 1 : -1, rev: false, held: 0, pause: 0 }; this.leverMove(this.lev, 1.5);
  }
  reverseKey(on) {
    if (on) { if (!this.fm.info().onGround) return; this.lev = null; this.revHeld = true; this.setLevers(-14); }
    else if (this.revHeld) { this.revHeld = false; this.setLevers(0); }
  }
  setLevers(v) { for (const id of ['thrust.lever1', 'thrust.lever2']) this.sim.set(id, v); }
  // thrust levers (degrees: REV -14 ... IDLE 0, CL 22, FLX 33, TOGA 45). A tap moves 1.5 degrees; held, they move at
  // 30 degrees a second after a short delay and rest a moment at each detent. A stops at IDLE: reverse only with
  // Shift+A (the reverse latches), and Q brings reverse back to IDLE.
  leverMove(L, amount) {
    for (const id of ['thrust.lever1', 'thrust.lever2']) {
      const v = this.sim.val(id) ?? 0; let n = v + L.dir * amount;
      if (L.dir < 0 && v >= 0 && !L.rev) n = Math.max(0, n);                  // idle stop
      if (L.dir < 0 && v > 0 && L.rev) n = Math.max(0, n);                    // Shift+A from forward thrust: first to idle
      if (L.dir > 0 && v < 0) n = Math.min(0, n);                             // out of reverse: back to idle, then stop
      for (const d of [0, 22, 33, 45]) if ((v < d && n > d) || (v > d && n < d)) { n = d; L.pause = 0.35; }   // rest at the detent
      this.sim.set(id, Math.max(-14, Math.min(45, Math.round(n * 10) / 10)));
    }
  }
  engineThrust() {   // newtons per engine at rest at sea level, from its N1 (negative in reverse)
    const T = [0, 1].map((i) => { const E = this.sys.s?.eng?.[i]; if (!E || (!E.running && E.n1 < 15)) return 0;
      const rv = (E.revPos ?? 0) >= 0.99, f = rv ? 0.035 + 0.965 * Math.pow(Math.max(0, (E.n1 - 19.6) / 80.4), 1.75) : thrustFrac(E.n1); return (rv ? -0.35 : 1) * TMAX * f; });
    // TAXI (on the ground, below ~40 kt, forward thrust): (1) idle holds the taxi speed - whatever runs, one engine or
    // two, idle just balances the tyres' rolling drag once moving; (2) a push to the spool-up setting (25 % N1) eases the
    // aircraft off gently and reaches ~20 kt in ~35 s on both engines (~40 s on one). Fades out by 40 kt, so take-off,
    // flight and landing thrust are untouched. (Tuned for feel.)
    const I = this.fm.info(), run = (this.sys.s?.eng || []).filter((E) => E.running && (E.revPos ?? 0) < 0.02);
    if (I.onGround && run.length) {
      const fade = 1 - Math.max(0, Math.min(1, (I.gs - 30) / 10)), n = run.length;
      const hold = Math.max(0, ROLL_DRAG - T[0] - T[1]) * Math.max(0, Math.min(1, (I.gs - 0.5) / 1.5));   // idle neutral when rolling (eased in, no on/off step)
      const n1 = Math.max(...run.map((E) => E.n1)), g = Math.max(0, Math.min(1, I.gs / 8)), soft = 0.5 + 0.5 * g * g * (3 - 2 * g),   // gentle at first, building over the first ~8 kt
        push = TAXI_PUSH * (n === 2 ? 1 : 1.05) * Math.max(0, Math.min(1, (n1 - 19.6) / 5.4)) * soft;
      const add = (hold + push) * fade;
      (this.sys.s.eng || []).forEach((E, i) => { if (E.running && (E.revPos ?? 0) < 0.02) T[i] += add / n; });
    }
    return T;
  }
  thrust() { const t = this.engineThrust(); return t[0] + t[1]; }
  steeringAvailable() {
    const H = this.sys.s?.hyd || {}; return (H.Y ?? 0) > 1450 && (this.sim.val('gearBrake.askid') ?? 0) === 0;
  }
  // ------------------------------------------------------------------ push-back
  startPush(face = null) {
    if (Math.abs(this.u) > 0.3) return this.say('Push-back: the aircraft must be stopped.');
    if (this.sim.val('parkBrake.handle')) return this.say('Push-back: release the parking brake first (Shift+B).');
    // the tug moves the main gear along this path (the fuselage stays tangent to it): straight back towards the
    // taxilane, then a quarter turn that swings the tail away from the way the aircraft is to face, ending on the
    // taxilane centreline
    face = face || this.sys.atc?.brain?.f?.face || pushFace(OWN_STAND, this.sys.atc?.brain?.f?.rwy);   // as ATC approved, else towards the departure runway
    const st = this.stand, f = fwd(this.hdg), M0 = [...this.m], back = [-f[0], -f[1]], R = 34;
    const fv = face === 'east' ? [1, 0] : face === 'west' ? [-1, 0] : face === 'north' ? [0, 1] : [0, -1], perp = [-back[1], back[0]];
    const sgn = perp[0] * -fv[0] + perp[1] * -fv[1] >= 0 ? 1 : -1, tail = [perp[0] * sgn, perp[1] * sgn];   // the tail swings away from the facing
    const toLane = Math.abs((st.laneAt[0] - M0[0]) * back[0] + (st.laneAt[1] - M0[1]) * back[1]);
    const straight = Math.max(0, toLane - R), pts = [M0];
    for (let s2 = 1; s2 <= straight; s2 += 1) pts.push([M0[0] + back[0] * s2, M0[1] + back[1] * s2]);
    const A = pts[pts.length - 1];
    for (let a = 2; a <= 90; a += 2) { const t = rad(a); pts.push([A[0] + back[0] * R * Math.sin(t) + tail[0] * R * (1 - Math.cos(t)), A[1] + back[1] * R * Math.sin(t) + tail[1] * R * (1 - Math.cos(t))]); }
    this.tug = { pts, i: 0, v: 0, face };
    this.say(`Push-back started, facing ${face}. Engines can be started. P stops the tug.`);
  }
  stopTug(msg) { this.tug = null; this.u = 0; if (msg) this.say(msg); }
  // ------------------------------------------------------------------ one step
  step(dt) {
    this.t += dt;
    if (this.lev) { const L = this.lev; L.held += dt;
      if (L.to != null) {   // a run to a stop (ground Q, air A to CL): moves while held, rests there
        const v = this.sim.val('thrust.lever1') ?? 0, n = L.dir > 0 ? Math.min(L.to, v + 24 * dt) : Math.max(L.to, v - 24 * dt);
        this.setLevers(Math.round(n * 100) / 100); if (n === L.to) this.lev = null;
      } else if (L.pause > 0) L.pause -= dt; else if (L.held > 0.3) this.leverMove(L, 30 * dt); }
    const park = !!this.sim.val('parkBrake.handle');
    const pedal = (this.shiftDown && !this.shiftUsed) || this.keys.has('brake');
    if (pedal) this.shiftHold = (this.shiftHold || 0) + dt; else this.shiftHold = 0;
    const x = Math.min(1, (this.shiftHold || 0) / 3.5), tgt = pedal ? 0.06 + 0.94 * x * x * (3 - 2 * x) : 0;   // smooth ramp, a light touch at first
    this.brake += (tgt - this.brake) * Math.min(1, dt * (pedal ? 8 : 5));
    const fm = this.fm, info0 = fm.info(), kt = info0.gs, onG = info0.onGround;
    // Z / X: tiller on the ground (authority falls off with speed), rudder pedals always
    const zx = (this.keys.has('z') ? -1 : 0) + (this.keys.has('x') ? 1 : 0);
    this.pedal = zx ? Math.max(-1, Math.min(1, this.pedal + zx * dt * 2.5)) : this.pedal - Math.sign(this.pedal) * Math.min(Math.abs(this.pedal), dt * 3);
    const maxT = kt < 20 ? 75 : kt < 70 ? 75 - (kt - 20) * (69 / 50) : 6;
    if (zx && onG) this.tiller = Math.max(-maxT, Math.min(maxT, this.tiller + zx * dt * (kt < 20 ? 45 : 15)));
    else this.tiller -= Math.sign(this.tiller) * Math.min(Math.abs(this.tiller), dt * 70);
    this.tiller = Math.max(-maxT, Math.min(maxT, this.tiller));
    const target = this.steeringAvailable() ? (kt > 130 ? 0 : Math.max(-75, Math.min(75, this.tiller + this.pedal * 6))) : 0;
    this.steer += (target - this.steer) * Math.min(1, dt * 4);
    const nose = this.nose(), onRwy = RUNWAYS.some((r) => { const [s2, d] = r.S(nose); return s2 > 0 && s2 < r.len && Math.abs(d) < r.w / 2; });
    const sb = this.sim.get('speedbrake.lever');
    const inp = { stickX: this.stick.x, stickY: this.stick.y, pedal: this.pedal, steer: this.steer, brakeL: park ? 1 : this.brake, brakeR: park ? 1 : this.brake,
      thrust: this.engineThrust(), reverse: (this.sys.s?.eng || []).some((E) => E.rev), flapsLever: this.sim.val('flaps.lever') ?? 0, gearLever: this.sim.val('gear.lever') ?? 1,
      sbLever: this.sim.val('speedbrake.lever') ?? 0, sbArmed: !!sb?.armed && this.fm.gndSplOk !== false, rough: onRwy ? 1.0 : 1.3, groundY: this.groundY, ap: this.ap.cmd };
    if (this.ap.cmd?.pedal != null) { inp.pedal = this.ap.cmd.pedal; inp.steer = this.ap.cmd.pedal * 6; }
    if (this.ap.cmd?.brake) { inp.brakeL = Math.max(inp.brakeL, this.ap.cmd.brake); inp.brakeR = Math.max(inp.brakeR, this.ap.cmd.brake); }
    if (this.autoBrake) { inp.brakeL = Math.max(inp.brakeL, this.autoBrake); inp.brakeR = Math.max(inp.brakeR, this.autoBrake); }
    if (this.tug) { this.stepTug(dt, park); fm.step(dt, { ...inp, thrust: [0, 0], brakeL: 0, brakeR: 0 }); fm.setGroundPose(this.m[0], this.m[1], this.hdg, this.u); }
    else {
      fm.step(dt, inp);
      this.m = fm.mainGear(); const I = fm.info(); this.hdg = I.hdg; this.u = I.u;
      // carbon brakes heat with the energy they absorb (brake pressure x wheel speed, on the ground) and cool over
      // minutes: after a hard stop from landing speed they glow dull red in the dark
      const bw = I.onGround ? Math.max(inp.brakeL, inp.brakeR) * Math.abs(I.u || 0) : 0;
      this.brakeT = Math.max(0, (this.brakeT || 0) + bw * dt * 0.0009 - (this.brakeT || 0) * dt / 420);
    }
    // where on the Earth; the ground level near the destination (its elevation); the autopilot for the next frame
    const I2 = fm.info(); this.nav.step(dt, I2.vel);
    const P = this.nav.plan, near = P && dist(this.nav.lat, this.nav.lon, P.dest.lat, P.dest.lon) < 30000;
    const gy = near ? ((P.dest.elev ?? 0) - this.elev) / 3.28084 : this.nav.ils && !this.nav.ils.home && dist(this.nav.lat, this.nav.lon, this.nav.ils.lat, this.nav.ils.lon) < 30000 ? ((this.nav.ils.elev ?? 0) - this.elev) / 3.28084 : 0;
    if (I2.onGround) this.groundY = this.groundY; else this.groundY += Math.max(-dt * 20, Math.min(dt * 20, gy - this.groundY));
    this.groundFt = this.groundY * 3.28084;
    this.ap.update(dt, I2, this.nav, I2.onGround);
    { const pp = fm.pose(); this.world.photo?.follow(this.nav, pp.e, pp.n); }
    if (fm.crashed && !this.crashSaid) { this.crashSaid = true; this.say(fm.crashed + ' Press Shift+R or the Reset button to start again at the gate.'); }
    this.feel(dt, onRwy);
    this.sync();
  }
  // where to start: 'gate' (cold & dark, parked), 'runway' (lined up on the departure runway, engines running,
  // take-off lights and flaps 1, parking brake set) or 'final' (4 NM final, engines running at approach thrust,
  // landing lights on, gear down, flaps FULL)
  resetTo(where = 'gate') {
    this.tug = null; this.crashSaid = false; this.stick.x = this.stick.y = 0; this.pedal = 0; this.tiller = 0; this.steer = 0; this.lev = null;
    const S = this.sys, T = this.sim;
    const running = (n1, tla) => {
      if (S) applyPreset(T, S, 'running');
      T.set('thrust.lever1', tla); T.set('thrust.lever2', tla);
      if (S?.s?.eng) for (const E of S.s.eng) { E.n1 = n1; E.n2 = 60.2 + (n1 - 19.6) * 0.47; E.egt = 460 + (n1 - 19.6) * 4.5; E.ff = 240 + Math.pow(Math.max(0, n1 - 19.6) / 74, 1.7) * 5200; }
      for (const [k, v] of Object.entries({ 'extLt.strobe': 0, 'extLt.beacon': 0, 'extLt.navLogo': 1, 'extLt.landL': 0, 'extLt.landR': 0, 'extLt.nose': 0, 'extLt.rwyTurnOff': 0, 'signsIntLt.seatBelts': 0 })) T.set(k, v);
    };
    if (where === 'final') {
      const E = runwayEnd(ARR[0]), thr = E.r.P(E.sThr), back = 4 * 1852, h = E.hdg * Math.PI / 180;
      const e = thr[0] - Math.sin(h) * back, n = thr[1] - Math.cos(h) * back;
      running(55, 12.8);   // ~55 % N1: the thrust that holds 140 kt on a 3 degree path with flaps FULL and gear down
      T.set('flaps.lever', 4); T.set('gear.lever', 1); T.set('parkBrake.handle', 0); T.set('speedbrake.lever', 0);
      this.fm.airStart(e, n, E.hdg, Math.tan(3 * Math.PI / 180) * back * 3.28084 + 50, 140, -3, 4, 1);
      this.say(`On a 4 NM final for runway ${ARR[0]}, 1300 ft, 140 kt, flaps FULL, gear down, engines at about 55% N1.`);
    } else if (where === 'runway') {
      const E = runwayEnd(DEP[0]), p = E.r.P(E.sStart + E.dir * 45);
      this.fm.reset(p[0], p[1], E.hdg);
      running(19.6, 0);
      T.set('flaps.lever', 1); T.set('gear.lever', 1); T.set('parkBrake.handle', 1); T.set('speedbrake.lever', 0);
      this.say(`Lined up on runway ${DEP[0]}, engines at idle, flaps 1, parking brake ON. Release the brake and set thrust to take off.`);
    } else {
      const st = this.stand; this.fm.reset(st.stop[0], st.stop[1], st.hdg);
      if (S) { applyPreset(T, S, 'cold'); S.ac_?.reset(); }   // at the gate: cold & dark
      T.set('flaps.lever', 0); T.set('gear.lever', 1); T.set('thrust.lever1', 0); T.set('thrust.lever2', 0); this.say('Back at the gate, cold & dark.');
    }
    this.m = this.fm.mainGear(); this.hdg = this.fm.info().hdg; this.u = 0; this.groundY = 0;
    const pp = this.fm.pose(); this.nav.place(pp.e, pp.n); this.ap.reset();
  }
  // what you feel and hear: a shake that grows with speed on the ground (runway smoother than taxiways), a kick at
  // touchdown, buffet near the stall and with speed brakes or the gear in transit; tyre rumble, light thumps, wind
  feel(dt, onRwy) {
    const I = this.fm.info(), sp = I.onGround ? Math.abs(I.u) : 0, t = this.t;
    if (this.fm.touch && this.fm.touch !== this.lastTouch) { this.lastTouch = this.fm.touch; this.touchK = Math.min(1, this.fm.touch.v / 2.5); this.thump(0.25 + this.touchK * 0.6, 55); }
    this.touchK = Math.max(0, this.touchK - dt * 2.2);
    // ground shake: the runway is smooth but fast (fine, quick vibration growing with speed, a kick at each centreline
    // light), taxiways and aprons are rougher and slower (slab joints); in the air only buffet and turbulence-free calm
    const buf = Math.min(1, I.buffet);
    let a = 0, f = 1;
    if (I.onGround && sp > 0.3) {
      if (onRwy) { const k = Math.min(1, sp / 75); a = 0.0018 + 0.0085 * k * k + 0.002 * k; f = 1.4 + k * 0.6; }
      else { const k = Math.min(1, sp / 15); a = 0.0008 + 0.0022 * k; f = 0.7; }
    }
    a += 0.005 * buf + 0.016 * this.touchK + this.kick;
    this.kick = Math.max(0, this.kick - dt * 0.12);
    const n = (k) => Math.sin(t * (31 + k * 7.3) * f) * 0.45 + Math.sin(t * (53.7 + k * 11.1) * f) * 0.3 + Math.sin(t * (17.1 + k * 3.7) * f) * 0.25 + (Math.random() - 0.5) * 0.3;
    this.shake = [n(0) * a * 0.45, n(1) * a, n(2) * a * 0.3, n(3) * a * 9, n(4) * a * 7];   // x, y, z (m), pitch, roll (deg)
    // in the air: light chop - slow, uneven bumps (stronger low down and fast, calmer up high), felt as a heave of the
    // seat and small rolls; never at rest, never repetitive
    if (!I.onGround) {
      const T = this.chop || (this.chop = { y: 0, vy: 0, r: 0, vr: 0 }), lvl = Math.min(1, I.ias / 220) * (I.alt < 8000 ? 1 : 0.4) * 0.9 * (1 + 2.2 * (this.world.clouds?.inCloud || 0));   // rougher inside a cloud
      T.vy += ((Math.random() - 0.5) * 9 - T.y * 14 - T.vy * 3.2) * dt; T.y += T.vy * dt;
      T.vr += ((Math.random() - 0.5) * 6 - T.r * 9 - T.vr * 2.6) * dt; T.r += T.vr * dt;
      this.shake[1] += T.y * 0.035 * lvl; this.shake[3] += T.y * 0.35 * lvl; this.shake[4] += T.r * 0.9 * lvl;
    }
    // the pilot's head on its neck, a spring with damping, pushed by what the body feels: back into the seat when
    // the engines spool up, forward under braking, down into the seat when pulling g (rotation, a turn, the flare),
    // up out of it over the top of a push-over or a bump, sideways in a skid; it also lags the aircraft's rotation a
    // little, so a roll or a pitch-up is felt before it is seen
    { const fs = this.fm.fs || [0, 0, -9.81], H = this.head || (this.head = { p: [0, 0, 0, 0, 0], v: [0, 0, 0, 0, 0] }), w = this.fm.w;
      // surge (speeding up / slowing down) is felt through the seat back or the harness: the body settles into it over
      // a few tenths of a second, not instantly, so it's low-passed first; then the head rides it on a soft, well-damped
      // neck - pushed gently back and tilted up a touch on the take-off roll, eased forward under braking and reverse
      H.ax = (H.ax ?? 0) + (fs[0] - (H.ax ?? 0)) * Math.min(1, dt / 0.3);
      H.ay = (H.ay ?? 0) + (fs[1] - (H.ay ?? 0)) * Math.min(1, dt / 0.25);
      // vertical g and the rotation rates are low-passed too: at rest the gear springs' buzz must not reach the head
      H.az = (H.az ?? fs[2]) + (fs[2] - (H.az ?? fs[2])) * Math.min(1, dt / 0.15);
      H.w0 = (H.w0 ?? 0) + (w[0] - (H.w0 ?? 0)) * Math.min(1, dt / 0.12); H.w1 = (H.w1 ?? 0) + (w[1] - (H.w1 ?? 0)) * Math.min(1, dt / 0.12);
      const still = I.onGround && sp < 0.3 ? 0 : 1;
      const tgt = [clamp(-H.ay * 0.012, -0.05, 0.05) * still, clamp((H.az + 9.81) * 0.0042, -0.07, 0.07) * still, clamp(H.ax * 0.045, -0.14, 0.14),
        clamp(H.ax * 0.5 - (H.w1 * 57.3) * 0.06 * still, -3, 3), clamp(-(H.w0 * 57.3) * 0.07 * still - H.ay * 0.12 * still, -2.5, 2.5)];   // x, y, z (m), pitch, roll (deg)
      const OM = [6, 7, 3.8, 3.8, 6], ZE = [0.7, 0.65, 0.5, 0.5, 0.7];   // fore-aft: a little under-damped, so when the push or the braking ends the body eases back past centre and settles
      // touchdown: the mains hit and the whole airframe jolts - the seat drops out and pushes back up, the nose dips,
      // a slight sideways rock, a short shudder through the structure; a firmer landing jolts harder. A second,
      // smaller thump when the nose wheel comes down.
      const TD = this.td || (this.td = { air: !I.onGround, vs: 0, sh: 0, a: 0, nose: false });
      if (!I.onGround) { TD.vs = I.vs; TD.air = true; TD.nose = false; }
      else if (TD.air) {
        TD.air = false; const k = Math.max(0.2, Math.min(1.6, Math.abs(TD.vs) / 550));   // ~ -150 fpm gentle ... -900 fpm firm
        H.v[1] -= 0.75 * k; H.v[3] += 7 * k; H.v[4] += (Math.random() < 0.5 ? -1 : 1) * 3.5 * k; H.v[2] += 0.12 * k;
        TD.sh = 0.4; TD.a = k; TD.nose = I.pitch > 1.2;
      } else if (TD.nose && I.pitch < 0.6) { TD.nose = false; H.v[1] -= 0.3 * TD.a; H.v[3] -= 4 * TD.a; TD.sh = 0.25; TD.a *= 0.5; }
      if (TD.sh > 0) { TD.sh -= dt; const e = Math.max(0, TD.sh) * TD.a; H.v[1] += (Math.random() - 0.5) * 3.5 * e; H.v[4] += (Math.random() - 0.5) * 30 * e; }
      for (let i = 0; i < 5; i++) { const om = OM[i], ze = ZE[i]; H.v[i] += (om * om * (tgt[i] - H.p[i]) - 2 * ze * om * H.v[i]) * dt; H.p[i] += H.v[i] * dt; this.shake[i] += H.p[i]; } }
    this.rollSound(dt, sp, onRwy, I);
  }
  thump(gain, f) {
    const A = this.sys.sound?.audio, c = A?.ctx, bus = A?.bus?.ambience; if (!c || !bus || c.state !== 'running') return;
    const t0 = c.currentTime, o = c.createOscillator(), g = c.createGain(); o.frequency.setValueAtTime(f + 20, t0); o.frequency.exponentialRampToValueAtTime(f * 0.5, t0 + 0.25);
    g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(gain, t0 + 0.01); g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.4); o.connect(g).connect(bus); o.start(t0); o.stop(t0 + 0.45);
  }
  stepTug(dt, park) {
    const T = this.tug;
    if (park) { this.stopTug('Push-back stopped: parking brake set.'); return; }
    T.v = Math.min(1.3, T.v + dt * 0.4);   // ~2.5 kt, gently
    let d = T.v * dt, m = this.m, dir = null;
    while (d > 0 && T.i < T.pts.length - 1) {
      const p = T.pts[T.i + 1], l = Math.hypot(p[0] - m[0], p[1] - m[1]);
      if (l > 1e-6) dir = [(p[0] - m[0]) / l, (p[1] - m[1]) / l];
      if (l <= d) { d -= l; m = p; T.i++; } else { m = [m[0] + dir[0] * d, m[1] + dir[1] * d]; d = 0; }
    }
    this.m = [...m];
    if (dir) this.hdg = (deg(Math.atan2(-dir[0], -dir[1])) + 360) % 360;   // moving backwards: the nose points against the motion
    this.u = -T.v;
    if (T.i >= T.pts.length - 1) { this.stopTug(`Push-back complete, facing ${T.face}. Set the parking brake, then the tug disconnects.`); }
  }
  // rolling: tyre rumble that rises with speed, and a thump each time the nose wheel crosses a slab joint or a
  // runway centreline light (every 7.5 m on the apron, every 15 m on the runway)
  rollSound(dt, sp, onRwy, I) {
    const A = this.sys.sound?.audio, c = A?.ctx, bus = A?.bus?.ambience; if (!c || !bus || c.state !== 'running') return;
    if (!this.wind) {   // airflow over the windshield: filtered noise rising with airspeed
      const n = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), d = n.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      const src = c.createBufferSource(); src.buffer = n; src.loop = true; const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 0.6; bp.frequency.value = 500;
      const g = c.createGain(); g.gain.value = 0; src.connect(bp).connect(g).connect(bus); src.start(); this.wind = { g, bp };
    }
    { const v = Math.min(1, (I?.ias ?? 0) / 300); this.wind.g.gain.setTargetAtTime(v * v * 0.22 + (I?.buffet ?? 0) * 0.15, c.currentTime, 0.3); this.wind.bp.frequency.setTargetAtTime(300 + v * 900, c.currentTime, 0.3); }
    if (!this.rs) {
      const n = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), d = n.getChannelData(0); let b = 0;
      for (let i = 0; i < d.length; i++) { b = b * 0.985 + (Math.random() * 2 - 1) * 0.015; d[i] = b * 6; }
      const src = c.createBufferSource(); src.buffer = n; src.loop = true;
      const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 220; const g = c.createGain(); g.gain.value = 0;
      src.connect(lp).connect(g).connect(bus); src.start();
      this.rs = { g, lp, dist: 0 };
    }
    const k = Math.min(1, sp / 40); this.rs.g.gain.setTargetAtTime(sp > 0.2 ? 0.08 + k * 0.5 : 0, c.currentTime, 0.15); this.rs.lp.frequency.setTargetAtTime(160 + k * 500, c.currentTime, 0.2);
    this.rs.dist += sp * dt; const step = onRwy ? 15 : 7.5;
    if (sp > 1 && this.rs.dist > step) {
      this.rs.dist %= step; this.kick = Math.min(0.004, this.kick + (onRwy ? 0.0012 : 0.0006) * Math.min(1, sp / 30));
      const t = c.currentTime, o = c.createOscillator(), g = c.createGain(); o.frequency.setValueAtTime(70 + Math.random() * 20, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.08);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.12 + k * 0.25, t + 0.005); g.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
      o.connect(g).connect(bus); o.start(t); o.stop(t + 0.15);
    }
  }
  nose() { const p = this.fm.pose(); return [p.e, p.n]; }
  forTraffic() { const p = this.fm.pose(), g = !!this.fm.info().onGround; return { p: [p.e, p.n], hdg: p.hdg, alt: g ? 0 : Math.max(0.1, p.h), onGround: g }; }
  sync() {
    const P = this.fm.pose(), I = this.fm.info(), p = this.world.pose;
    // what you see: parked or creeping, the oleos' tiny numerical buzz (a few mm, a few hundredths of a degree at the
    // physics step) is smoothed away - from the cabin window, inches from your eye, it showed as the frame shaking
    { const now = performance.now() / 1000, dt = Math.min(0.1, Math.max(0, now - (this._st ?? now))); this._st = now;
      const slow = I.onGround && Math.abs(I.gs) < 3, a = slow ? 1 - Math.exp(-dt / 0.35) : 1, V = this._vis || (this._vis = { h: P.h, pitch: P.pitch, roll: P.roll });
      V.h += (P.h - V.h) * a; V.pitch += (P.pitch - V.pitch) * a; V.roll += (P.roll - V.roll) * a;
      p.e = P.e; p.n = P.n; p.h = V.h; p.hdg = P.hdg; p.pitch = V.pitch; p.roll = V.roll; p.heave = 0; p.shake = this.shake; p.gear = I.gear; }
    const nav = { hdg: I.hdg, gs: I.gs, ias: I.ias, alt: I.alt, vs: I.vs, pitch: I.pitch, roll: I.roll, onGround: I.onGround, alpha: I.alpha, beta: I.beta, mode: I.mode, flaps: I.flaps, gear: I.gear, gearLever: this.sim.val('gear.lever') ?? 1,
      trueHdg: this.nav.trueHdg(I.hdg), ra: I.alt - this.groundFt, fma: this.ap.fma, lat: this.nav.lat, lon: this.nav.lon, ls: !!this.sim.val('EFIS1.LS') };
    nav.hdg = nav.trueHdg;
    if (this.sys) { this.sys.nav = nav; if (this.sys.s) { this.sys.s.nav = nav; if (!this.sys.s.ownRef) Object.defineProperty(this.sys.s, 'ownRef', { value: this, enumerable: false }); } }   // the displays read it from the systems' state
    this.showHud();
  }
  // ------------------------------------------------------------------ the small ground panel
  makeHud() {
    const d = document.createElement('div'); d.id = 'gnd-hud';
    d.style.cssText = 'position:fixed;right:12px;top:64px;z-index:5;background:rgba(14,18,24,.78);color:#dfe6ee;font:12px/1.45 system-ui,sans-serif;padding:8px 11px;border-radius:8px;min-width:190px;pointer-events:auto;user-select:none';
    d.innerHTML = '<div id="gnd-v" style="font:600 13px system-ui"></div><div id="gnd-s"></div><div id="gnd-m" style="color:#ffd27a;max-width:260px"></div><div id="gnd-k" style="opacity:.75;margin-top:4px;cursor:pointer">Keys ▸</div><div id="gnd-h" style="display:none;opacity:.85">1 cockpit · 2 / 3 left windows · 4 / 5 right windows · C drone<br>V mouse sidestick (on / off) · arrow keys stick (up = nose up)<br>Q / A thrust levers · on the ground hold Q: 25 % → 45 % → FLX (release between), double-tap Q: 45 % / TOGA · in the air hold A: back to CL · hold R: max reverse (release: idle)<br>F / Shift+F flaps down / up · G gear · S / Shift+S speed brake out / in · / ground spoilers arm<br>hold Shift brakes (harder the longer you hold, ~3.5 s to full) · Shift+B parking brake<br>Z / X steer, rudder (hold) · P push-back<br>SPACE talk to ATC · Shift+R back to the gate</div><div style="margin-top:5px;display:flex;gap:6px"><button id="gnd-r1" style="font:11px system-ui">Reset to gate</button><button id="gnd-r3" style="font:11px system-ui">On runway</button><button id="gnd-r2" style="font:11px system-ui">Start on final</button></div>';
    document.body.appendChild(d);
    // out of the way of the bottom bar: top right, below the aircraft-state buttons; drag the grip to move it anywhere
    // (remembered), click the grip's arrow to fold it down to one line
    const grip = document.createElement('div'); grip.title = 'Drag to move · click the arrow to fold';
    grip.style.cssText = 'display:flex;justify-content:space-between;align-items:center;margin:-4px -4px 3px;padding:0 2px;cursor:grab;opacity:.6;font:11px system-ui;letter-spacing:2px';
    grip.innerHTML = '<span>⋮⋮</span><span id="gnd-fold" style="cursor:pointer;padding:0 4px;letter-spacing:0">▾</span>'; d.prepend(grip);
    const body = [...d.children].filter((c) => c !== grip && c.id !== 'gnd-v');
    const fold = (on) => { body.forEach((c) => (c.style.display = on ? 'none' : (c.id === 'gnd-h' ? 'none' : ''))); grip.querySelector('#gnd-fold').textContent = on ? '▸' : '▾'; try { localStorage.setItem('a320-hud-fold', on ? '1' : '0'); } catch (e) { /* no storage */ } };
    grip.querySelector('#gnd-fold').onclick = (e) => { e.stopPropagation(); fold(grip.querySelector('#gnd-fold').textContent === '▾'); };
    try { if (localStorage.getItem('a320-hud-fold') === '1') fold(true); const p = JSON.parse(localStorage.getItem('a320-hud-pos') || 'null'); if (p) { d.style.left = p.x + 'px'; d.style.top = p.y + 'px'; d.style.right = 'auto'; } } catch (e) { /* no storage */ }
    grip.addEventListener('pointerdown', (e) => {
      if (e.target.id === 'gnd-fold') return; e.preventDefault(); e.stopPropagation(); grip.setPointerCapture(e.pointerId);
      const r = d.getBoundingClientRect(), ox = e.clientX - r.left, oy = e.clientY - r.top; grip.style.cursor = 'grabbing';
      const mv = (ev) => { const x = Math.max(0, Math.min(innerWidth - r.width, ev.clientX - ox)), y = Math.max(0, Math.min(innerHeight - 40, ev.clientY - oy)); d.style.left = x + 'px'; d.style.top = y + 'px'; d.style.right = 'auto'; };
      const up = () => { grip.removeEventListener('pointermove', mv); grip.style.cursor = 'grab'; try { localStorage.setItem('a320-hud-pos', JSON.stringify({ x: parseInt(d.style.left), y: parseInt(d.style.top) })); } catch (er) { /* no storage */ } };
      grip.addEventListener('pointermove', mv); grip.addEventListener('pointerup', up, { once: true });
    });
    d.querySelector('#gnd-k').onclick = () => { const h = d.querySelector('#gnd-h'); h.style.display = h.style.display === 'none' ? 'block' : 'none'; };
    d.querySelector('#gnd-r1').onclick = () => this.resetTo('gate'); d.querySelector('#gnd-r2').onclick = () => this.resetTo('final'); d.querySelector('#gnd-r3').onclick = () => this.resetTo('runway');
    addEventListener('keydown', (e) => { if (e.key === 'R' && e.shiftKey && !this.world.drone?.active && !/^(INPUT|TEXTAREA)$/.test(e.target?.tagName)) this.resetTo('gate'); });
    return d;
  }
  say(msg) { this.msg = msg; this.msgT = this.t; this.hud.querySelector('#gnd-m').textContent = msg; }
  showHud() {
    if (!this.hud || (this.t - (this._hudT || -1) < 0.15)) return; this._hudT = this.t;
    const gs = Math.abs(this.u) * KT, park = !!this.sim.val('parkBrake.handle');
    const I = this.fm.info();
    this.hud.querySelector('#gnd-v').textContent = I.onGround && I.ias < 40 ? `GS ${gs.toFixed(0)} kt · HDG ${String(Math.round(this.hdg) % 360).padStart(3, '0')}°`
      : `IAS ${I.ias.toFixed(0)} kt · ALT ${Math.round(I.alt / 10) * 10} ft · V/S ${Math.round(I.vs / 50) * 50} · HDG ${String(Math.round(I.hdg) % 360).padStart(3, '0')}°`;
    const steer = this.steeringAvailable() ? `steer ${this.steer > 0.5 ? 'R' : this.steer < -0.5 ? 'L' : ''}${Math.abs(Math.round(this.steer))}°` : 'no nose-wheel steering (yellow hyd / A-SKID)';
    const conf = ['0', '1+F', '2', '3', 'FULL'][Math.round(I.flaps)] + (Math.abs(I.flaps - Math.round(I.flaps)) > 0.02 ? '…' : ''), gr = I.gear > 0.99 ? 'gear DN' : I.gear < 0.01 ? 'gear UP' : 'gear …';
    this.hud.querySelector('#gnd-s').textContent = I.onGround ? `${park ? 'PARK BRAKE' : this.brake > 0.1 ? 'BRAKES' : 'brakes off'} · ${this.tug ? 'tug pushing' : steer} · flaps ${conf}`
      : `flaps ${conf} · ${gr}${I.spoil > 0.05 ? ' · SPEED BRK' : ''} · pitch ${I.pitch.toFixed(0)}° bank ${I.roll.toFixed(0)}°${I.stall ? ' · STALL' : ''}`;
    if (this.msg && this.t - this.msgT > 12) { this.msg = null; this.hud.querySelector('#gnd-m').textContent = ''; }
  }
}
