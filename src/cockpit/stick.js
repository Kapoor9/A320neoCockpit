// The sidestick. Mouse mode (V, or the Stick button): the pointer is the stick, from the centre of the screen;
// move it up (away from you) to push, down to pull, left / right to roll; a small circle shows the stick's position.
// While it is on, the mouse does not turn the view or work cockpit switches (press V or Esc to get the mouse back).
// The arrow keys also work as a stick (up = push, down = pull), springing back to the centre when let go.
// The output is in the Airbus sense: x right +, y pull +, each -1 ... 1.
export class Stick {
  constructor(canvas, { onToggle } = {}) {
    this.canvas = canvas; this.on = false; this.mx = 0; this.my = 0; this.kx = 0; this.ky = 0; this.keys = new Set(); this.onToggle = onToggle;
    this.x = 0; this.y = 0;
    const o = document.createElement('div'); o.id = 'stick-ov';
    o.style.cssText = 'display:none;position:fixed;left:50%;top:50%;width:0;height:0;z-index:4;pointer-events:none';
    o.innerHTML = '<div style="position:absolute;left:-90px;top:-90px;width:180px;height:180px;border:1.5px solid rgba(255,255,255,.35);border-radius:50%"></div>'
      + '<div style="position:absolute;left:-12px;top:-0.5px;width:24px;height:1px;background:rgba(255,255,255,.5)"></div><div style="position:absolute;top:-12px;left:-0.5px;height:24px;width:1px;background:rgba(255,255,255,.5)"></div>'
      + '<div id="stick-dot" style="position:absolute;left:-7px;top:-7px;width:14px;height:14px;border-radius:50%;background:#ffd23a;box-shadow:0 0 6px #000"></div>'
      + '<div style="position:absolute;left:-120px;top:100px;width:240px;text-align:center;font:11px system-ui;color:#dfe6ee;text-shadow:0 0 3px #000">SIDESTICK · V or Esc to release the mouse</div>';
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
    addEventListener('pointermove', (e) => {
      if (!this.on) return; const R = Math.min(innerWidth, innerHeight) * 0.32;
      this.mx = Math.max(-1, Math.min(1, (e.clientX - innerWidth / 2) / R)); this.my = Math.max(-1, Math.min(1, (e.clientY - innerHeight / 2) / R));
      block(e);
    }, { capture: true });
    for (const t of ['pointerdown', 'pointerup', 'click', 'dblclick', 'wheel', 'contextmenu']) addEventListener(t, block, { capture: true, passive: false });
  }
  toggle(on = !this.on) {
    this.on = on; this.ov.style.display = on ? 'block' : 'none'; if (!on) { this.mx = this.my = 0; }
    document.body.style.cursor = on ? 'crosshair' : ''; this.onToggle?.(on);
  }
  // each frame: the stick position with a small dead zone and a gentle curve (fine control near the centre)
  update(dt) {
    const K = this.keys, tx = (K.has('arrowright') ? 1 : 0) - (K.has('arrowleft') ? 1 : 0), ty = (K.has('arrowdown') ? 1 : 0) - (K.has('arrowup') ? 1 : 0);
    const rate = (cur, tgt) => cur + Math.sign(tgt - cur) * Math.min(Math.abs(tgt - cur), dt * (tgt ? 2.2 : 4));
    this.kx = rate(this.kx, tx * 0.7); this.ky = rate(this.ky, ty * 0.6);
    const shape = (v) => { const a = Math.abs(v), d = 0.06; if (a < d) return 0; const n = (a - d) / (1 - d); return Math.sign(v) * (0.45 * n + 0.55 * n * n * n); };
    this.x = Math.max(-1, Math.min(1, (this.on ? shape(this.mx) : 0) + this.kx));
    this.y = Math.max(-1, Math.min(1, (this.on ? shape(this.my) : 0) + this.ky));
    if (this.on) this.dot.style.transform = `translate(${this.mx * 90}px, ${this.my * 90}px)`;
    return this;
  }
}
