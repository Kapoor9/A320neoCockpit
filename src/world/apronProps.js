// Small things a real airfield has that you notice when they're missing:
//  - windsocks by each runway end: an orange-and-white striped sock on a frame, swinging to point downwind and
//    filling out with the wind (fully stretched at ~15 kt), fluttering in the gusts
//  - the visual docking guidance board (VDGS) at your stand, high on a mast ahead of the nose: it shows the type and,
//    as you roll in, a closing-rate bar and the metres to go, then STOP and OK - as at JFK's and Changi's gates
import * as THREE from 'three';
import { RUNWAYS, STANDS, OWN_STAND } from './airport.js';
import { worldMaterial } from './shade.js';

export class ApronProps {
  constructor(world) {
    this.world = world; world.scene.add((this.group = new THREE.Group())); this.socks = [];
    const poleM = worldMaterial({ name: 'windsock pole', frag: 'alb = vec3(0.55, 0.56, 0.57); rough = 0.4;' });
    const sockM = worldMaterial({ name: 'windsock', side: THREE.DoubleSide, varyings: 'varying vec2 vUv;', vert: 'vUv = uv;',
      frag: `float b = floor(vUv.y * 5.0); alb = mod(b, 2.0) < 0.5 ? vec3(0.95, 0.32, 0.06) : vec3(0.88, 0.88, 0.86); rough = 0.8;
        emis = alb * 0.02 * night;` });
    for (const r of RUNWAYS) for (const end of [0, 1]) {
      const s = end ? r.len - 300 : 300, p = r.P(s, r.w / 2 + 110);
      const g = new THREE.Group(); g.position.set(p[0], 0, -p[1]);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, 6.2, 8).translate(0, 3.1, 0), poleM); g.add(pole);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.03, 6, 16), poleM); ring.position.set(0, 6.1, 0); ring.rotation.y = Math.PI / 2;
      // the sock: a tapered tube 3.6 m long along its own +x, bent down by a vertex shader-free trick: rebuilt each frame
      const sock = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.2, 3.6, 14, 8, true), sockM);
      const piv = new THREE.Group(); piv.position.set(0, 6.1, 0); piv.add(ring); g.add(piv);
      const swing = new THREE.Group(); piv.add(swing); swing.add(sock);
      sock.geometry.rotateZ(Math.PI / 2); sock.geometry.translate(1.8, 0, 0);   // along +x from the ring
      // uv.y along the length for the stripes
      const pos = sock.geometry.attributes.position, uv = sock.geometry.attributes.uv; for (let i = 0; i < pos.count; i++) uv.setY(i, pos.getX(i) / 3.6);
      this.socks.push({ swing, sock, base: sock.geometry.attributes.position.array.slice(), phase: Math.random() * 10 });
      this.group.add(g);
    }
    this.vdgs = this.buildVdgs();
  }
  buildVdgs() {
    const st = STANDS.find((s) => s.id === OWN_STAND) || STANDS[0]; if (!st) return null;
    const h = ((st.hdg || 0) * Math.PI) / 180, fx = Math.sin(h), fy = Math.cos(h);
    // the board: ~24 m ahead of the stop point, 7 m up, facing the aircraft
    const e = st.stop[0] + fx * 24, n = st.stop[1] + fy * 24;
    const cv = document.createElement('canvas'); cv.width = 256; cv.height = 384; const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    const mat = worldMaterial({ name: 'vdgs', uniforms: { scr: { value: tex } }, decl: 'uniform sampler2D scr;', varyings: 'varying vec2 vUv;', vert: 'vUv = uv;',
      frag: `vec3 s = texture2D(scr, vUv).rgb; alb = vec3(0.02); rough = 0.25; emis = s * 2.2;` });
    const caseM = worldMaterial({ name: 'vdgs case', frag: 'alb = vec3(0.12, 0.13, 0.14); rough = 0.5;' });
    const g = new THREE.Group(); g.position.set(e, 0, -n); g.rotation.y = -h;   // its face (+z) towards the arriving aircraft
    g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.2, 7, 8).translate(0, 3.5, 0), caseM));
    g.add(new THREE.Mesh(new THREE.BoxGeometry(1.5, 2.2, 0.4).translate(0, 8.0, 0), caseM));
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 1.95), mat); screen.position.set(0, 8.0, 0.21); g.add(screen);
    this.group.add(g);
    return { st, cv, ctx: cv.getContext('2d'), tex, fx, fy, last: '' };
  }
  drawVdgs() {
    const V = this.vdgs; if (!V) return;
    const p = this.world.pose, togo = (V.st.stop[0] - p.e) * V.fx + (V.st.stop[1] - p.n) * V.fy, off = (p.e - V.st.stop[0]) * V.fy - (p.n - V.st.stop[1]) * V.fx;
    const parked = Math.abs(togo) < 0.6, engines = this.world.enginesRunning;
    const state = !engines && parked ? 'OK' : togo < -0.6 ? 'STOP' : togo > 22 ? 'A320' : Math.max(0, togo).toFixed(1);
    const key = state + '|' + Math.round(off * 2);
    if (key === V.last) return; V.last = key;
    const c = V.ctx, W = 256, H = 384; c.fillStyle = '#000'; c.fillRect(0, 0, W, H);
    c.fillStyle = '#ffb020'; c.font = 'bold 54px monospace'; c.textAlign = 'center';
    if (state === 'OK' || state === 'STOP') { c.fillStyle = state === 'STOP' ? '#ff2a1a' : '#30ff60'; c.font = 'bold 84px monospace'; c.fillText(state, W / 2, H / 2 + 30); }
    else {
      c.fillText('A320', W / 2, 60);
      if (state !== 'A320') {
        const t = Math.min(1, Math.max(0, Number(state) / 20)), bh = 220 * t;   // the closing-rate bar shrinks to the stop
        c.fillStyle = '#ffb020'; c.fillRect(W / 2 - 14, 100 + (220 - bh), 28, bh); c.font = 'bold 46px monospace'; c.fillText(state + 'm', W / 2, H - 20);
        // azimuth arrows when you're off the centreline
        if (Math.abs(off) > 0.5) { c.fillStyle = '#ff2a1a'; c.font = 'bold 60px monospace'; c.fillText(off > 0 ? '◀' : '▶', off > 0 ? 50 : W - 50, 220); }
      } else { c.font = '28px monospace'; c.fillText('STAND ' + V.st.id.split(' ').pop(), W / 2, 130); }
    }
    V.tex.needsUpdate = true;
  }
  update(t) {
    const wx = this.world.weather; if (!wx) return;
    const kt = wx.windKt || 8, from = ((wx.windFrom ?? 300) * Math.PI) / 180;
    const fill = Math.min(1, kt / 15);   // stretched out at 15 kt
    for (const s of this.socks) {
      const fl = Math.sin(t * 3.1 + s.phase) * 0.06 + Math.sin(t * 7.3 + s.phase * 2) * 0.03;
      // downwind: the wind comes FROM 'from' (true), so the sock points the other way; x east, z south
      const to = from + Math.PI + fl; s.swing.rotation.y = Math.atan2(Math.cos(to), Math.sin(to));
      s.swing.rotation.z = -(1 - fill) * 1.25 - 0.05 + fl * 0.5;   // droops when the wind is light
    }
    if (this.vdgs && (this._vt = (this._vt || 0) + 1) % 6 === 0) this.drawVdgs();
  }
}
