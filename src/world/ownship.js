// Your A320 on the ground: rolls on its wheels with the engines' real thrust (from N1), brakes, parking brake,
// nose-wheel steering (tiller up to 75 degrees at low speed, rudder pedals +/-6 degrees at speed) and a push-back tug.
// Model: bicycle / trailer kinematics about the main gear (wheelbase 12.64 m); longitudinal forces: thrust (lapse
// with speed), rolling friction (more to break away), brakes, aerodynamic drag. A320neo-like numbers: 64 t, two
// engines of ~110 kN static take-off thrust. Steering needs the yellow hydraulic system and the A/SKID & N/W STRG
// switch ON; brakes always work (accumulator).
// Keyboard: Q / A thrust levers up / down (A stops at idle; Shift+A for reverse) · B brakes (hold) · Shift+B parking
// brake · Z / X steer left / right
// (hold; the tiller centres when let go) · P push-back (the tug pushes you onto the taxilane, facing the way ATC said).
import { STANDS, OWN_STAND, RUNWAYS, pushFace } from './airport.js';

const WB = 12.64, MASS = 64000, G = 9.81, TMAX = 110000, KT = 1.94384;
const rad = (d) => (d * Math.PI) / 180, deg = (r) => (r * 180) / Math.PI;
const fwd = (h) => [Math.sin(rad(h)), Math.cos(rad(h))];   // unit vector (E, N) for a true heading

export class Ownship {
  constructor(world, sim, systems) {
    this.world = world; this.sim = sim; this.sys = systems;
    const st = STANDS.find((s) => s.id === OWN_STAND); this.stand = st;
    const f = fwd(st.hdg); this.m = [st.stop[0] - f[0] * WB, st.stop[1] - f[1] * WB];   // main gear centre
    this.hdg = st.hdg; this.u = 0; this.tiller = 0; this.steer = 0; this.brake = 0; this.keys = new Set(); this.tug = null; this.t = 0;
    this.heave = 0; this.pitch = 0;
    addEventListener('keydown', (e) => this.key(e, true)); addEventListener('keyup', (e) => this.key(e, false));
    addEventListener('blur', () => this.keys.clear());
    this.hud = this.makeHud();
    this.sync();
  }
  key(e, down) {
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName) || e.target?.isContentEditable || e.metaKey || e.ctrlKey || e.altKey) return;
    if (this.world.drone?.active) return;   // the keys fly the drone camera then
    const k = e.key.toLowerCase();
    if (!['q', 'a', 'b', 'z', 'x', 'p'].includes(k)) return;
    e.preventDefault();
    if (down && !e.repeat) {
      if (k === 'b' && e.shiftKey) { this.sim.set('parkBrake.handle', this.sim.val('parkBrake.handle') ? 0 : 1); return; }
      if (k === 'p') { this.tug ? this.stopTug('Push-back stopped.') : this.startPush(); return; }
      if (k === 'q' || k === 'a') { this.lev = { dir: k === 'q' ? 1 : -1, rev: k === 'a' && e.shiftKey, held: 0, pause: 0 }; this.leverMove(this.lev, 1.5); }
    }
    if (!down && (k === 'q' || k === 'a')) this.lev = null;
    if (down) this.keys.add(k); else this.keys.delete(k);
  }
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
  thrust() {   // newtons, from each engine's N1 (negative in reverse)
    let T = 0;
    for (const E of this.sys.s?.eng || []) {
      if (!E.running && E.n1 < 15) continue;
      const f = 0.035 + 0.965 * Math.pow(Math.max(0, (E.n1 - 19.6) / 80.4), 1.75);
      T += (E.rev ? -0.35 : 1) * TMAX * f * Math.max(0.6, 1 - 0.0021 * Math.abs(this.u));
    }
    return T;
  }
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
    if (this.lev) { const L = this.lev; L.held += dt; if (L.pause > 0) L.pause -= dt; else if (L.held > 0.3) this.leverMove(L, 30 * dt); }
    const park = !!this.sim.val('parkBrake.handle');
    const toe = this.keys.has('b'); this.brake += ((toe ? 1 : 0) - this.brake) * Math.min(1, dt * 6);
    if (this.tug) this.stepTug(dt, park);
    else {
      // steering: tiller (keys) with authority falling off with speed; pedals take over above ~40 kt
      const kt = Math.abs(this.u) * KT, steerKey = (this.keys.has('z') ? -1 : 0) + (this.keys.has('x') ? 1 : 0);
      const maxT = kt < 20 ? 75 : kt < 70 ? 75 - (kt - 20) * (69 / 50) : 6;
      if (steerKey) this.tiller = Math.max(-maxT, Math.min(maxT, this.tiller + steerKey * dt * (kt < 20 ? 45 : 15)));
      else this.tiller -= Math.sign(this.tiller) * Math.min(Math.abs(this.tiller), dt * 70);
      this.tiller = Math.max(-maxT, Math.min(maxT, this.tiller));
      const target = this.steeringAvailable() ? (kt > 130 ? 0 : this.tiller) : 0;
      this.steer += (target - this.steer) * Math.min(1, dt * 4);
      // forces along the fuselage
      const T = this.thrust(), N = MASS * G, moving = Math.abs(this.u) > 0.05;
      const roll = (moving ? 0.012 : 0.022) * N, brakeF = (park ? 1 : this.brake) * 0.42 * N, drag = 0.5 * 1.225 * this.u * this.u * 122.6 * 0.075;
      if (!moving && Math.abs(T) <= roll + brakeF) this.u = 0;
      else {
        const res = roll + brakeF + drag, a = (T - Math.sign(this.u || T) * res) / MASS;
        const nu = this.u + a * dt; this.u = moving && Math.sign(nu) !== Math.sign(this.u) && Math.abs(T) <= res ? 0 : nu;
      }
      const w = (this.u * Math.tan(rad(this.steer))) / WB;
      this.hdg = (this.hdg + deg(w) * dt + 360) % 360;
      const f = fwd(this.hdg); this.m[0] += f[0] * this.u * dt; this.m[1] += f[1] * this.u * dt;
      if (this.u * KT > 135 && !this.warnedVr) { this.warnedVr = true; this.say('Rotation speed. Flying comes in the next phase: bring the thrust levers to idle and brake.'); }
      if (this.u * KT < 60) this.warnedVr = false;
    }
    // ride: small bumps from the pavement and slab joints, nose dips when braking
    const sp = Math.abs(this.u), onRwy = RUNWAYS.some((r) => { const [s, d] = r.S(this.nose()); return s > 0 && s < r.len && Math.abs(d) < r.w / 2; });
    const bump = sp > 0.2 ? (Math.sin(this.t * 37) * 0.5 + Math.sin(this.t * 23.3) * 0.5) * Math.min(1, sp / 25) * (onRwy ? 0.012 : 0.02) : 0;
    this.heave += (bump - this.heave) * Math.min(1, dt * 20);
    const dec = this.brake * Math.min(1, sp / 3) + (park && sp > 0.1 ? 1 : 0);
    this.pitch += ((-dec * 0.6 + (this.thrust() / (2 * TMAX)) * 0.25) - this.pitch) * Math.min(1, dt * 3);
    this.rollSound(dt, sp, onRwy);
    this.sync();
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
  rollSound(dt, sp, onRwy) {
    const A = this.sys.sound?.audio, c = A?.ctx, bus = A?.bus?.ambience; if (!c || !bus || c.state !== 'running') return;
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
      this.rs.dist %= step;
      const t = c.currentTime, o = c.createOscillator(), g = c.createGain(); o.frequency.setValueAtTime(70 + Math.random() * 20, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.08);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.12 + k * 0.25, t + 0.005); g.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
      o.connect(g).connect(bus); o.start(t); o.stop(t + 0.15);
    }
  }
  nose() { const f = fwd(this.hdg); return [this.m[0] + f[0] * WB, this.m[1] + f[1] * WB]; }
  sync() {
    const n = this.nose(), p = this.world.pose; p.e = n[0]; p.n = n[1]; p.hdg = this.hdg; p.heave = this.heave; p.pitch = this.pitch;
    if (this.sys) this.sys.nav = { hdg: this.hdg, gs: Math.abs(this.u) * KT };
    this.showHud();
  }
  // ------------------------------------------------------------------ the small ground panel
  makeHud() {
    const d = document.createElement('div'); d.id = 'gnd-hud';
    d.style.cssText = 'position:fixed;right:12px;bottom:12px;z-index:5;background:rgba(14,18,24,.78);color:#dfe6ee;font:12px/1.45 system-ui,sans-serif;padding:8px 11px;border-radius:8px;min-width:190px;pointer-events:auto;user-select:none';
    d.innerHTML = '<div id="gnd-v" style="font:600 13px system-ui"></div><div id="gnd-s"></div><div id="gnd-m" style="color:#ffd27a;max-width:260px"></div><div id="gnd-k" style="opacity:.75;margin-top:4px;cursor:pointer">Keys ▸</div><div id="gnd-h" style="display:none;opacity:.85">Q / A thrust levers (A stops at idle)<br>Shift+A reverse thrust<br>B brakes (hold) · Shift+B parking brake<br>Z / X steer (hold)<br>P push-back · SPACE talk to ATC</div>';
    document.body.appendChild(d);
    d.querySelector('#gnd-k').onclick = () => { const h = d.querySelector('#gnd-h'); h.style.display = h.style.display === 'none' ? 'block' : 'none'; };
    return d;
  }
  say(msg) { this.msg = msg; this.msgT = this.t; this.hud.querySelector('#gnd-m').textContent = msg; }
  showHud() {
    if (!this.hud || (this.t - (this._hudT || -1) < 0.15)) return; this._hudT = this.t;
    const gs = Math.abs(this.u) * KT, park = !!this.sim.val('parkBrake.handle');
    this.hud.querySelector('#gnd-v').textContent = `GS ${gs.toFixed(0)} kt · HDG ${String(Math.round(this.hdg) % 360).padStart(3, '0')}°`;
    const steer = this.steeringAvailable() ? `steer ${this.steer > 0.5 ? 'R' : this.steer < -0.5 ? 'L' : ''}${Math.abs(Math.round(this.steer))}°` : 'no nose-wheel steering (yellow hyd / A-SKID)';
    this.hud.querySelector('#gnd-s').textContent = `${park ? 'PARK BRAKE' : this.brake > 0.1 ? 'BRAKES' : 'brakes off'} · ${this.tug ? 'tug pushing' : steer}`;
    if (this.msg && this.t - this.msgT > 12) { this.msg = null; this.hud.querySelector('#gnd-m').textContent = ''; }
  }
}
