// The sidestick. Mouse mode (V, or the Stick button): the pointer is the stick and the whole screen is its travel,
// as in a training simulator: the centre of the screen is neutral, the edges are full deflection; move it up (away from
// you) for nose up, down for nose down, left / right to roll. A cross marks the centre and a dot shows the stick position.
// While it is on, the mouse does not work cockpit switches (press V or Esc to get the mouse back), but you can still look
// around: press and hold (click / press the touchpad) and drag to turn your head - the stick holds where it was the whole
// time - and the wheel / pinch or = and - zoom. When you let go the stick carries on from the same deflection (the
// pointer's new place is taken as that deflection and eases back to the screen centre over a few seconds), so looking
// never moves the controls.
// The arrow keys also work as a stick (up = nose up, down = nose down), springing back to the centre when let go.
// The output is in the Airbus sense: x right +, y pull +, each -1 ... 1.
const GAIN = 0.5;   // overall mouse sensitivity (full screen edge = half stick)
export class Stick {
  constructor(canvas, { onToggle } = {}) {
    this.canvas = canvas; this.on = false; this.mx = 0; this.my = 0; this.kx = 0; this.ky = 0; this.keys = new Set(); this.onToggle = onToggle;
    this.x = 0; this.y = 0;
    const o = document.createElement('div'); o.id = 'stick-ov';
    o.style.cssText = 'display:none;position:fixed;left:50%;top:50%;width:0;height:0;z-index:4;pointer-events:none';
    o.innerHTML = '<div style="position:absolute;left:-16px;top:-0.5px;width:32px;height:1px;background:rgba(255,255,255,.55)"></div><div style="position:absolute;top:-16px;left:-0.5px;height:32px;width:1px;background:rgba(255,255,255,.55)"></div>'
      + '<div style="position:absolute;left:-24px;top:-24px;width:48px;height:48px;border:1px dashed rgba(255,255,255,.3);border-radius:50%"></div>'
      + '<div id="stick-dot" style="position:fixed;left:0;top:0;width:12px;height:12px;margin:-6px 0 0 -6px;border-radius:50%;background:#ffd23a;box-shadow:0 0 5px #000"></div>'
      + '<div style="position:fixed;left:50%;bottom:150px;transform:translateX(-50%);font:11px system-ui;color:#dfe6ee;text-shadow:0 0 3px #000;white-space:nowrap">SIDESTICK · the whole screen is the stick · hold + drag to look around · wheel or = / − to zoom · V or Esc to release the mouse</div>';
    document.body.appendChild(o); this.ov = o; this.dot = o.querySelector('#stick-dot');
    const typing = (e) => /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName) || e.target?.isContentEditable;
    addEventListener('keydown', (e) => {
      if (typing(e) || e.metaKey || e.ctrlKey || e.altKey || this.blocked?.()) return;
      const k = e.key.toLowerCase();
      if (k === 'v' && !e.repeat) { this.toggle(); e.preventDefault(); return; }
      if (k === 'escape' && this.on) { this.toggle(false); return; }
      if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) { this.keys.add(k); e.preventDefault(); }
    });
    addEventListener('keyup', (e) => this.keys.delete(e.key.toLowerCase()));
    addEventListener('blur', () => this.keys.clear());
    // mouse: position relative to the centre; while on, pointer events on the 3D view are kept from the cockpit
    const block = (e) => { if (this.on && e.target === canvas) { e.stopImmediatePropagation(); e.preventDefault?.(); } };
    const raw = (e) => [(e.clientX - innerWidth / 2) / (innerWidth * 0.46), (e.clientY - innerHeight / 2) / (innerHeight * 0.44)];
    this.ox = 0; this.oy = 0; this.look = null;
    addEventListener('pointermove', (e) => {
      if (!this.on) return;
      if (this.look && e.pointerId === this.look.id) {   // looking around: turn the head, the stick stays put
        const cam = this.cam, dx = e.clientX - this.look.x, dy = e.clientY - this.look.y; this.look.x = e.clientX; this.look.y = e.clientY;
        if (cam) cam.look(dx, dy);
        block(e); return;
      }
      this.px = e.clientX; this.py = e.clientY; const [x, y] = raw(e);
      this.mx = Math.max(-1, Math.min(1, x + this.ox)); this.my = Math.max(-1, Math.min(1, y + this.oy));
      block(e);
    }, { capture: true });
    addEventListener('pointerdown', (e) => {
      if (this.on && e.target === canvas && !this.look) { this.look = { id: e.pointerId, x: e.clientX, y: e.clientY }; this.ov.classList.add('looking'); }
      block(e);
    }, { capture: true, passive: false });
    const endLook = (e) => {
      if (this.look && e.pointerId === this.look.id) {   // carry on from the held deflection: no jump in the controls
        const [x, y] = raw(e); this.ox = this.mx - x; this.oy = this.my - y; this.px = e.clientX; this.py = e.clientY;
        this.look = null; this.ov.classList.remove('looking');
      }
      block(e);
    };
    addEventListener('pointerup', endLook, { capture: true }); addEventListener('pointercancel', endLook, { capture: true });
    // zoom with the wheel / touchpad pinch while flying (the controls under the pointer are not turned)
    addEventListener('wheel', (e) => { if (this.on && e.target === canvas && this.cam) this.cam.zoom(e.deltaY * 0.0012); block(e); }, { capture: true, passive: false });
    for (const t of ['click', 'dblclick', 'contextmenu']) addEventListener(t, block, { capture: true, passive: false });
  }
  toggle(on = !this.on) {
    this.on = on; this.ov.style.display = on ? 'block' : 'none'; if (!on) { this.mx = this.my = 0; } this.ox = this.oy = 0; this.look = null;
    document.body.style.cursor = on ? 'crosshair' : ''; this.onToggle?.(on);
  }
  // each frame: the stick position with a small dead zone and a gentle curve (fine control near the centre)
  update(dt) {
    // after a look-around the pointer's offset eases away (~4 s), so the screen centre becomes neutral again
    if (!this.look && (this.ox || this.oy)) { const k = Math.exp(-dt / 4), dx = this.ox * (1 - k), dy = this.oy * (1 - k); this.ox -= dx; this.oy -= dy; this.mx = Math.max(-1, Math.min(1, this.mx - dx)); this.my = Math.max(-1, Math.min(1, this.my - dy)); if (Math.abs(this.ox) + Math.abs(this.oy) < 1e-4) this.ox = this.oy = 0; }
    const K = this.keys, tx = (K.has('arrowright') ? 1 : 0) - (K.has('arrowleft') ? 1 : 0), ty = (K.has('arrowup') ? 1 : 0) - (K.has('arrowdown') ? 1 : 0);
    const rate = (cur, tgt) => cur + Math.sign(tgt - cur) * Math.min(Math.abs(tgt - cur), dt * (tgt ? 2.2 : 4));
    this.kx = rate(this.kx, tx * 0.4); this.ky = rate(this.ky, ty * 0.35);
    const shape = (v) => { const a = Math.abs(v), d = 0.035; if (a < d) return 0; const n = (a - d) / (1 - d); return Math.sign(v) * GAIN * (0.15 * n + 0.85 * n * n * n); };   // very fine near the centre, stronger only near the edges
    // A real stick springs back when your hand relaxes; a mouse pointer does not. So just after lift-off, and while the
    // autopilot flies, a pointer left where it is counts as a relaxed hand: its deflection fades out and the aircraft holds
    // the pitch and bank it has. Move the pointer and you fly on from there; past the centre it is the plain stick again.
    const R = this.rest || (this.rest = { x: 0, y: 0, still: 0, px: 0, py: 0 }), mvd = Math.abs(this.mx - R.px) + Math.abs(this.my - R.py) > 0.012;
    if (mvd) { R.still = 0; R.px = this.mx; R.py = this.my; } else R.still += dt;
    if (!this.on) R.x = R.y = 0;
    else {
      const ap = !!this.apOn?.(), air = this.airTime?.() ?? 0;
      if (ap && !this._ap) { R.x = this.mx; R.y = this.my; }
      else if (air > 0.8 && air < 25 && R.still > 0.7 && ((this.pitchNow?.() ?? 99) > 12.5 || air > 6))   // (once the rotation is done: about 13 degrees up, or after 6 s)
        { const k = 1 - Math.exp(-dt / 0.8); R.x += (this.mx - R.x) * k; R.y += (this.my - R.y) * k; }
      this._ap = ap;
      if (!ap) for (const [a, m] of [['x', this.mx], ['y', this.my]]) if (R[a] * m <= 0) R[a] = 0; else if (Math.abs(R[a]) > Math.abs(m)) R[a] = m;
    }
    this.x = Math.max(-1, Math.min(1, (this.on ? shape(this.mx - R.x) : 0) + this.kx));
    this.y = Math.max(-1, Math.min(1, (this.on ? shape(-(this.my - R.y)) : 0) + this.ky));
    if (this.on && this.px != null) this.dot.style.transform = `translate(${this.px}px, ${this.py}px)`;
    return this;
  }
}
