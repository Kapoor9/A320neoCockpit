// Drone view: a free camera to fly around the airport.
// C (or the Drone button) toggles it. W A S D / arrows move, R / F (or E / Q) up and down, drag to look, mouse wheel
// changes speed, Shift goes fast. Your own aircraft is drawn outside while the drone is up; the cockpit's own mouse and
// keys are paused meanwhile (so nothing in the cockpit is clicked by accident).
export class Drone {
  constructor(world, canvas, { onToggle } = {}) {
    this.world = world; this.canvas = canvas; this.onToggle = onToggle; this.active = false; globalThis.__a320drone = this;   // the engine sound reads the view from it (cockpit / window seat / outside)
    this.p = { e: 0, n: 0, y: 30, yaw: 0, pitch: -15 }; this.speed = 25; this.keys = new Set(); this.drag = null;
    const pass = () => this.cab && this.passPointer?.();   // window seat flying with the mouse sidestick: the stick takes the pointer
    const block = (e) => { if (!this.active || !this.onCanvas(e) || pass()) return; e.stopImmediatePropagation(); };
    addEventListener('keydown', (e) => {
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName) || e.target?.isContentEditable || e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === 'c' && !e.repeat) { this.toggle(); e.preventDefault(); return; }
      if (k === 'b' && !e.repeat && !e.shiftKey) { this.cabinNext(); e.preventDefault(); return; }
      if (!this.active) return;
      if (k === 'escape') { this.toggle(false); return; }
      if (this.cab) return;   // at a window the flying keys (thrust, flaps, arrows...) go to the aircraft
      if (['w', 'a', 's', 'd', 'r', 'f', 'e', 'q', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'shift'].includes(k)) { this.keys.add(k); e.preventDefault(); e.stopImmediatePropagation(); }
    }, { capture: true });
    addEventListener('keyup', (e) => this.keys.delete(e.key.toLowerCase()), { capture: true });
    addEventListener('blur', () => this.keys.clear());
    addEventListener('pointerdown', (e) => { if (!this.active || !this.onCanvas(e) || pass()) return; this.drag = { x: e.clientX, y: e.clientY }; block(e); }, { capture: true });
    addEventListener('pointermove', (e) => {
      if (!this.active || pass()) return;
      if (this.drag) {
        const P = this.cab || this.p, sg = this.cab ? -1 : 1;
        P.yaw += sg * (e.clientX - this.drag.x) * 0.18; P.pitch = Math.max(-89, Math.min(89, P.pitch - (e.clientY - this.drag.y) * 0.18)); this.drag = { x: e.clientX, y: e.clientY };
      }
      block(e);
    }, { capture: true });
    addEventListener('pointerup', (e) => { if (this.active && !pass()) { this.drag = null; block(e); } }, { capture: true });
    for (const t of ['click', 'dblclick', 'contextmenu']) addEventListener(t, block, { capture: true });
    addEventListener('wheel', (e) => { if (!this.active || !this.onCanvas(e) || this.cab) return;   // at a window the wheel zooms (the cockpit camera's zoom)
      this.speed = Math.max(3, Math.min(400, this.speed * (e.deltaY > 0 ? 0.85 : 1.18))); e.preventDefault(); e.stopImmediatePropagation(); }, { capture: true, passive: false });
  }
  onCanvas(e) { return e.target === this.canvas; }
  // window-seat views in the cabin (B cycles: ahead of the wing -> behind the wing -> back to the cockpit); drag to look
  cabinNext() {
    const next = this.cab ? (this.cab.seat + 1 < 2 ? this.cab.seat + 1 : null) : 0;
    if (next === null) { this.cab = null; this.world.cabinView = null; this.active = false; this.onToggle?.(false); return; }
    if (this.active && !this.cab) { this.world.debugView = null; }
    const S = this.world.cabinSeats?.[next] || {}; this.cab = { seat: next, yaw: S.yaw ?? 90, pitch: S.pitch ?? -10 }; this.world.cabinView = this.cab; this.world.debugView = null;
    if (!this.active) { this.active = true; this.onToggle?.(true); }
    this.keys.clear(); this.drag = null;
  }
  toggle(on = !this.active) {
    if (this.cab) { this.cab = null; this.world.cabinView = null; if (!on) { this.active = false; this.onToggle?.(false); return; } this.active = false; }
    if (on === this.active) return; this.active = on;
    if (on) {   // start just behind and above your aircraft, looking at it
      const P = this.world.pose, h = (P.hdg * Math.PI) / 180;
      this.p = { e: P.e - Math.sin(h) * 70 + Math.cos(h) * 25, n: P.n - Math.cos(h) * 70 - Math.sin(h) * 25, y: 22, yaw: P.hdg + 15, pitch: -12 };
    }
    this.world.debugView = on ? this.p : null; this.keys.clear(); this.drag = null;
    this.onToggle?.(on);
  }
  step(dt) {
    if (!this.active || this.cab) return;
    const K = this.keys, v = this.speed * (K.has('shift') ? 4 : 1) * dt, y = (this.p.yaw * Math.PI) / 180;
    const f = (K.has('w') || K.has('arrowup') ? 1 : 0) - (K.has('s') || K.has('arrowdown') ? 1 : 0);
    const r = (K.has('d') || K.has('arrowright') ? 1 : 0) - (K.has('a') || K.has('arrowleft') ? 1 : 0);
    const u = (K.has('r') || K.has('e') ? 1 : 0) - (K.has('f') || K.has('q') ? 1 : 0);
    const cp = Math.cos((this.p.pitch * Math.PI) / 180), sp = Math.sin((this.p.pitch * Math.PI) / 180);
    this.p.e += (Math.sin(y) * cp * f + Math.cos(y) * r) * v; this.p.n += (Math.cos(y) * cp * f - Math.sin(y) * r) * v;
    this.p.y = Math.max(1.6, Math.min(3000, this.p.y + (sp * f + u) * v));
  }
}
