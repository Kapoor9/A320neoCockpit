// Drone view: a free camera to fly around the airport.
// C (or the Drone button) toggles it. W A S D / arrows move, R / F (or E / Q) up and down, drag to look, mouse wheel
// changes speed, Shift goes fast. Your own aircraft is drawn outside while the drone is up; the cockpit's own mouse and
// Follow camera (6): outside, tied to your aircraft like a flight simulator's chase view: drag to swing round it, wheel to
// come closer or back off; it swings gently behind you in turns, and you go on flying. 7: a camera beside your path that
// lets you fly past, 8: from the tower.
// keys are paused meanwhile (so nothing in the cockpit is clicked by accident).
import { Walker, Obstacles } from './walk.js';
import { APT } from './airport.js';
import { STATION } from './apt/jfk-station.js';
export class Drone {
  constructor(world, canvas, { onToggle } = {}) {
    this.world = world; this.canvas = canvas; this.onToggle = onToggle; this.active = false; globalThis.__a320drone = this;   // the engine sound reads the view from it (cockpit / window seat / outside)
    this.p = { e: 0, n: 0, y: 30, yaw: 0, pitch: -15 }; this.speed = 25; this.keys = new Set(); this.drag = null;
    this.mode = null; this.orb = { yaw: 24, pitch: 9, dist: 62 };
    const pass = () => (this.cab || this.mode) && this.passPointer?.();   // window seat flying with the mouse sidestick: the stick takes the pointer
    const block = (e) => { if (!this.active || !this.onCanvas(e) || pass()) return; e.stopImmediatePropagation(); };
    addEventListener('keydown', (e) => {
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName) || e.target?.isContentEditable || e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === 'c' && !e.repeat) { this.toggle(); e.preventDefault(); return; }
      if (/^[0-9]$/.test(k) && !e.shiftKey) { if (!e.repeat) this.view(+k); e.preventDefault(); e.stopImmediatePropagation(); return; }   // 1 cockpit, 2-5 the window seats
      if (!this.active) return;
      if (k === 'escape') { this.toggle(false); return; }
      if (k === 'e' && (this.foot || this.ride)) { if (!e.repeat) { if (this.ride) this.walk(this.car.door()); else if (this.car?.near(this.p)) this.drive(); } e.preventDefault(); e.stopImmediatePropagation(); return; }
      if (k === 'b' && !e.shiftKey && (this.foot || this.ride)) { if (!e.repeat && this.car?.ready && (this.ride || this.car.near(this.p))) this.car.lt.bar = !this.car.lt.bar; e.preventDefault(); e.stopImmediatePropagation(); return; }
      if (k === 'p' && (this.foot || this.ride)) { if (!e.repeat && this.car?.ready && (this.ride || this.car.near(this.p))) this.car.lt.police = !this.car.lt.police; e.preventDefault(); e.stopImmediatePropagation(); return; }
      if ((k === 'n' || k === 'm') && (this.foot || this.ride)) { if (!e.repeat && this.car?.ready && (this.ride || this.car.near(this.p))) { const s = k === 'n' ? 'wail' : 'rumb'; this.car.siren = this.car.siren === s ? null : s; } e.preventDefault(); e.stopImmediatePropagation(); return; }
      if (k === 'x' && this.ride) { if (!e.repeat) this.seat(!this.car.out); e.preventDefault(); e.stopImmediatePropagation(); return; }
      if (this.cab || this.mode) return;   // at a window the flying keys (thrust, flaps, arrows...) go to the aircraft
      if (['w', 'a', 's', 'd', 'r', 'f', 'e', 'q', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'shift'].includes(k)) { this.keys.add(k); e.preventDefault(); e.stopImmediatePropagation(); }
    }, { capture: true });
    addEventListener('keyup', (e) => this.keys.delete(e.key.toLowerCase()), { capture: true });
    addEventListener('blur', () => this.keys.clear());
    addEventListener('pointerdown', (e) => { if (!this.active || !this.onCanvas(e) || pass()) return; this.drag = { x: e.clientX, y: e.clientY }; block(e); }, { capture: true });
    addEventListener('pointermove', (e) => {
      if (!this.active || pass()) return;
      if (this.drag) {
        if (this.mode) { const o = this.orb; o.yaw += (e.clientX - this.drag.x) * 0.3; o.pitch = Math.max(-25, Math.min(88, o.pitch + (e.clientY - this.drag.y) * 0.25)); this.drag = { x: e.clientX, y: e.clientY }; block(e); return; }
        if (this.ride) { const o = this.car.look; o.yaw += (e.clientX - this.drag.x) * -0.2; o.pitch += (e.clientY - this.drag.y) * 0.16; this.drag = { x: e.clientX, y: e.clientY }; block(e); return; }
        const P = this.cab || this.p, sg = this.cab ? -1 : 1;
        P.yaw += sg * (e.clientX - this.drag.x) * 0.18; P.pitch = Math.max(-89, Math.min(89, P.pitch - (e.clientY - this.drag.y) * 0.18)); this.drag = { x: e.clientX, y: e.clientY };
      }
      block(e);
    }, { capture: true });
    addEventListener('pointerup', (e) => { if (this.active && !pass()) { this.drag = null; block(e); } }, { capture: true });
    for (const t of ['click', 'dblclick', 'contextmenu']) addEventListener(t, block, { capture: true });
    addEventListener('wheel', (e) => { if (!this.active || !this.onCanvas(e) || this.cab) return;   // at a window the wheel zooms (the cockpit camera's zoom)
      if (this.mode) { const o = this.orb; o.dist = Math.max(24, Math.min(1500, o.dist * Math.exp(Math.max(-60, Math.min(60, e.deltaY)) * 0.004))); e.preventDefault(); e.stopImmediatePropagation(); return; }
      if (this.ride) { const s = this.car.scr; if (s) s.zoom = Math.max(140, Math.min(5200, s.zoom * Math.exp(Math.max(-60, Math.min(60, e.deltaY)) * 0.006))); e.preventDefault(); e.stopImmediatePropagation(); return; }
      if (this.foot) { e.preventDefault(); e.stopImmediatePropagation(); return; }
      this.speed = Math.max(3, Math.min(400, this.speed * (e.deltaY > 0 ? 0.85 : 1.18))); e.preventDefault(); e.stopImmediatePropagation(); }, { capture: true, passive: false });
  }
  onCanvas(e) { return e.target === this.canvas; }
  // keys 1-5: 1 back to the cockpit; 2, 3 the left window seats (ahead of the engine, behind the wing), 4, 5 the same
  // two on the right; drag to look
  view(n) { if (this.ride && (n === 1 || n === 2)) this.seat(n === 2); else if (n === 9) this.walk(this.ride ? this.car.door() : null); else if (n === 0) this.drive(); else if (n === 1) { if (this.active) this.toggle(false); } else if (n > 5) this.watch(['chase', 'flyby', 'tower'][n - 6]); else this.sit(n - 2); }
  get obs() { return (this._obs ??= new Obstacles(this.world)); }
  getCar() { const c = this.car; if (c?.away && c.ready) { c.away = false; c.group.visible = true; c.park(); c.pose(0); } if (c && !c.loading) { c.obs = this.obs; this.world.car = c; this.world.convoy = this.convoy; c.load(); } return c; }
  drive() {   // at the wheel (car.js)
    if (this.ride || !this.car) return; const c = this.getCar(); if (!c.ready) { this.onNote?.('Bringing the car round...'); c.loading?.then(() => { if (c.ready) this.drive(); }); return; }
    if (this.mode) { this.mode = null; this.world.viewFov = 0; } this.cab = null; this.world.cabinView = null; this.foot = false; const was = this.active; this.active = true; this.p = { ...this.p, pitch: 0 }; delete this.p.near; c.look = { yaw: 0, pitch: -4 }; c.out = false; this.ride = true; this.world.debugView = this.p; if (!was) this.onToggle?.(true); this.keys.clear(); this.drag = null; c.pose(0, true); c.camera(this.p, 0); this.onView?.();
  }
  seat(out) { const c = this.car; if (c.out === out) return; c.out = out; c.look = { yaw: 0, pitch: out ? 0 : -4 }; c._h = undefined; this.onView?.(); }   // in the car: 1 inside, 2 following it from outside
  leave() { if (!this.ride) return; this.ride = false; this.car.pose(0, false); delete this.p.matrix; delete this.p.near; this.p.pitch = 0; }   // out of the car, whatever comes next
  walk(at = null) {   // on foot (walk.js)
    this.getCar(); if (this.foot) return; this.leave(); if (this.mode) { this.mode = null; this.world.viewFov = 0; } this.cab = null; this.world.cabinView = null; const was = this.active; this.active = true; this.p = { ...this.p };
    this.walker ??= Object.assign(new Walker(this.world, this.obs), { onStep: (v) => this.onStep?.(v) }); this.walker.start(this.p); if (!at && STATION.here && this.car?.ready && Math.hypot(this.car.e - this.p.e, this.car.n - this.p.n) > 60) { this.car.park(); this.car.pose(0); } if (at) { this.p.e = at[0]; this.p.n = at[1]; this.p.yaw = (Math.atan2(this.car.e - at[0], this.car.n - at[1]) * 180) / Math.PI; this.p.pitch = -6; } this.p.near = 0.3; this.foot = true; this.world.debugView = this.p; if (!was) this.onToggle?.(true); this.keys.clear(); this.drag = null; this.walker.move(0, this.p, this.keys, this.groundY?.() || 0); this.onView?.();
  }
  watch(mode) {
    this.leave();     this.foot = false; delete this.p.near;
    this.cab = null; this.world.cabinView = null; this.mode = mode; this.fly = null; this._h = undefined; this.world.debugView = this.p = { ...this.p }; if (!this.active) this.active = true; this.onToggle?.(true); this.keys.clear(); this.drag = null; this.follow(0); this.onView?.();
  }
  sit(seat) {
    const S = this.world.cabinSeats?.[seat]; if (!S || this.cab?.seat === seat) return;
    this.leave(); this.foot = false; this.mode = null; this.world.viewFov = 0; this.cab = { seat, yaw: S.yaw, pitch: S.pitch }; this.world.cabinView = this.cab; this.world.debugView = null;
    if (!this.active) { this.active = true; this.onToggle?.(true); }
    this.keys.clear(); this.drag = null; this.onView?.();
  }
  toggle(on = !this.active) {
    this.leave();
    if (this.foot) { this.foot = false; delete this.p.near; }
    if (this.mode) { this.mode = null; this.world.viewFov = 0; this.active = false; if (!on) { this.world.debugView = null; this.onToggle?.(false); this.onView?.(); return; } }
    if (this.cab) { this.cab = null; this.world.cabinView = null; if (!on) { this.active = false; this.onToggle?.(false); this.onView?.(); return; } this.active = false; }
    if (on === this.active) return; this.active = on;
    if (on) {   // start just behind and above your aircraft, looking at it
      const P = this.world.pose, h = (P.hdg * Math.PI) / 180;
      this.p = { e: P.e - Math.sin(h) * 70 + Math.cos(h) * 25, n: P.n - Math.cos(h) * 70 - Math.sin(h) * 25, y: 22, yaw: P.hdg + 15, pitch: -12 };
    }
    this.world.debugView = on ? this.p : null; this.keys.clear(); this.drag = null;
    this.onToggle?.(on); this.onView?.();
  }
  // after the aircraft has moved this frame: put the camera (step() runs before, which left it one frame behind: shaking)
  follow(dt) {
    if (!this.active || !this.mode) return; const W = this.world, M = W.own?.matrixWorld?.elements; if (!M) return; const p = this.p, P = W.pose, D = Math.PI / 180;
    const at = (x, y, z) => [M[0] * x + M[4] * y + M[8] * z + M[12], M[1] * x + M[5] * y + M[9] * z + M[13], M[2] * x + M[6] * y + M[10] * z + M[14]], c = at(0, 3.4, 15.5), look = (e, y, n) => { const dx = c[0] - e, dy = c[1] - y, dz = -c[2] - n; p.e = e; p.y = y; p.n = n; p.yaw = Math.atan2(dx, dz) / D; p.pitch = Math.atan2(dy, Math.hypot(dx, dz)) / D; };
    const gy = this.groundY?.() || 0; W.viewFov = 0;
    if (this.mode === 'chase') {
      const o = this.orb, d = ((P.hdg - (this._h ?? P.hdg) + 540) % 360) - 180; this._h = (this._h ?? P.hdg) + d * (1 - Math.exp(-dt / 0.55)); const g = Math.max(-20, Math.min(20, P.pitch || 0)); this._g = (this._g ?? 0) + (g * 0.45 - (this._g ?? 0)) * (1 - Math.exp(-dt / 0.9));
      const y = (this._h + 180 + o.yaw) * D, el = (o.pitch - this._g) * D, ch = Math.cos(el) * o.dist; look(c[0] + Math.sin(y) * ch, Math.max(gy + 1.3, c[1] + Math.sin(el) * o.dist), -c[2] + Math.cos(y) * ch);
    } else if (this.mode === 'flyby') {
      const v = this.speedOf?.() || 0, h = P.hdg * D, f = this.fly, far = Math.max(260, v * 4.5); let q = f && Math.hypot(f.e - c[0], f.n + c[2]);
      if (!f || (q > far * 1.6 && (f.e - c[0]) * Math.sin(h) + (f.n + c[2]) * Math.cos(h) < 0) || q > far * 4) { const s = this.fly && this.fly.s > 0 ? -1 : 1, a = Math.max(90, v * 4.5), b = 55 + v * 0.35; this.fly = { s, e: c[0] + Math.sin(h) * a + Math.cos(h) * b * s, n: -c[2] + Math.cos(h) * a - Math.sin(h) * b * s, y: Math.max(gy + 2.2, c[1] - 9) }; q = Math.hypot(a, b); }
      look(this.fly.e, this.fly.y, this.fly.n); W.viewFov = Math.max(9, Math.min(60, 2 * Math.atan(34 / Math.max(40, q)) / D * (this.orb.dist / 62)));
    } else { const T = this.tower || { e: 0, n: 0, y: 70 }, q = Math.hypot(T.e - c[0], T.n + c[2]); look(T.e, T.y + gy, T.n); W.viewFov = Math.max(1.2, Math.min(60, 2 * Math.atan(46 / Math.max(60, q)) / D * (this.orb.dist / 62))); }
  }
  step(dt) {
    const c = this.car; if (c?.ready) { c.watching = this.active && !this.cab; c.drive(dt, this.ride ? this.keys : null); c.pose(dt, this.ride); this.convoy?.step(dt, !!this.ride); if (this.ride) c.camera(this.p, dt); }
    if (this.ride) return;
    if (!this.active || this.cab || this.mode) return;
    if (this.foot) { this.walker.move(dt, this.p, this.keys, this.groundY?.() || 0); return; }
    const K = this.keys, v = this.speed * (K.has('shift') ? 4 : 1) * dt, y = (this.p.yaw * Math.PI) / 180;
    const f = (K.has('w') || K.has('arrowup') ? 1 : 0) - (K.has('s') || K.has('arrowdown') ? 1 : 0);
    const r = (K.has('d') || K.has('arrowright') ? 1 : 0) - (K.has('a') || K.has('arrowleft') ? 1 : 0);
    const u = (K.has('r') || K.has('e') ? 1 : 0) - (K.has('f') || K.has('q') ? 1 : 0);
    const cp = Math.cos((this.p.pitch * Math.PI) / 180), sp = Math.sin((this.p.pitch * Math.PI) / 180);
    this.p.e += (Math.sin(y) * cp * f + Math.cos(y) * r) * v; this.p.n += (Math.cos(y) * cp * f - Math.sin(y) * r) * v;
    this.p.y = Math.max(1.6, Math.min(3000, this.p.y + (sp * f + u) * v));
  }
}
