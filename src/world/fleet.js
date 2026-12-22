// The other aircraft of the outside world (parked and moving): A320neo, Boeing 737 MAX 8, Boeing 777-300ER and Airbus
// A350-900. Real airframes from open-source FlightGear projects (GPL v2, credited in the README), reduced in Blender by
// tools/fleet/build_fleet.py into assets/models/fleet.bin: three versions of each - near (12-16,000 triangles, the real
// nose, cockpit windows and wings), middle, and a simple far one. Everything painted - cabin windows, doors, fan blades,
// colours - is drawn by one shared shader, so there are no textures to load. Generic colour schemes, no airline logos.
// Frame: nose-wheel contact point at the origin, nose towards -z, right wing +x, up +y, metres.
import * as THREE from 'three';
import { worldMaterial } from './shade.js';

let data = null;
// -> { type: { lods: [near, middle, far], info } }; loaded once
export function loadFleet() {
  return data || (data = fetch('./assets/models/fleet.bin').then((r) => { if (!r.ok) throw new Error('fleet.bin ' + r.status); return r.arrayBuffer(); }).then((b) => {
    const n = new DataView(b).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, n))), o = 4 + n, out = {};
    for (const [type, info] of Object.entries(head)) {
      const lods = info.lods.map((l) => {
        const q = new Int16Array(b, o + l.p, l.n * 3), pos = new Float32Array(l.n * 3); for (let i = 0; i < pos.length; i++) pos[i] = q[i] / 400;
        const nr = new Int8Array(b, o + l.nr, l.n * 3), nor = new Float32Array(l.n * 3); for (let i = 0; i < nor.length; i++) nor[i] = nr[i] / 127;
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
        g.setAttribute('reg', new THREE.BufferAttribute(Float32Array.from(new Uint8Array(b, o + l.r, l.n)), 1)); g.setIndex(new THREE.BufferAttribute(new Uint16Array(b, o + l.ix, l.i), 1)); g.computeBoundingSphere(); return g;
      });
      out[type] = { lods, info };
    }
    return out;
  }));
}

export function fleetMaterial(I) {
  const v4 = (a) => new THREE.Vector4(...a), pad = (a, n, z) => [...a, ...Array(n - a.length).fill(z)].slice(0, n);
  return worldMaterial({
    name: 'fleet', side: THREE.DoubleSide, attributes: 'attribute float reg;', varyings: 'varying float vReg; varying vec3 vLoc; varying vec3 vLiv;',
    uniforms: {
      fBody: { value: v4([I.ax, I.H, I.W, I.mask ? 1 : 0]) }, fLen: { value: v4([I.nose, I.nose + I.len, I.tl, 0]) }, fWin: { value: v4([I.ax + I.win.y * I.H, I.win.h, I.win.z0, I.win.z1]) }, fPitch: { value: I.win.p },
      fDoor: { value: pad(I.doors.map((d) => new THREE.Vector3(...d)), 5, new THREE.Vector3(-999, 1, 1)) }, fExit: { value: pad(I.exits.map((d) => new THREE.Vector3(...d)), 2, new THREE.Vector3(-999, 1, 1)) },
      fEng: { value: v4([I.eng.x, I.eng.y, I.eng.R, I.eng.z]) },
    },
    decl: `uniform vec4 fBody, fLen, fWin, fEng; uniform float fPitch; uniform vec3 fDoor[5]; uniform vec3 fExit[2];
      float rbox(vec2 p, vec2 b, float r){ vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
      float inside(float d, float w){ return 1.0 - smoothstep(-w, w, d); }`,
    vert: `vReg = reg; vLoc = position;
      #ifdef USE_INSTANCING_COLOR
        vLiv = instanceColor;
      #else
        vLiv = vec3(0.1, 0.2, 0.5);
      #endif`,
    frag: `
      vec3 L = vLoc, white = vec3(0.85, 0.86, 0.87), wing = vec3(0.56, 0.58, 0.60), cc = white; float R = floor(vReg + 0.5), y = L.y - fBody.x, sx = abs(L.x), glow = 0.0;
      float px = max(length(fwidth(L)), 1e-4) * 0.7, scheme = fract(vLiv.r * 7.31 + vLiv.g * 3.7 + vLiv.b * 5.13);   // three paint schemes, picked by the colour
      rough = 0.3;
      if (R < 0.5) {
        // ---- paint: the airline colour runs from the fin down round the rear body, or as a coloured belly, or a cheat line
        float tz = L.z - (fLen.y - fLen.z), wv = inside(-(tz + y * 1.15 - fBody.y * 0.9), 0.02 + px);
        if (scheme < 0.45) cc = mix(cc, vLiv, wv);
        else if (scheme < 0.7) { float ln = -fBody.y * 0.34 + 0.5 * fBody.y * smoothstep(-fLen.z * 0.6, fLen.z, tz); cc = mix(cc, vLiv, inside(y - ln, 0.02 + px)); }
        else cc = mix(cc, vLiv, inside(abs(y + fBody.y * 0.12) - 0.05 * fBody.y, 0.01 + px) * inside(-(L.z - fLen.x - 1.5), 0.1) * inside(tz - fLen.z * 0.55, 0.1));
        if (scheme >= 0.7 || scheme < 0.45) cc = mix(cc, wing * 1.05, inside(y + fBody.y * 0.68, 0.05 + px));   // grey belly
        float side = step(fBody.z * 0.5, sx);
        // ---- doors: a thin outline, and a small round window
        float dr = 0.0, skip = 0.0;
        for (int i = 0; i < 5; i++) { vec3 D = fDoor[i]; vec2 q = vec2(L.z - D.x, y - (-0.19 * fBody.y + D.z * 0.5)); float d = rbox(q, vec2(D.y, D.z) * 0.5, 0.16);
          dr = max(dr, inside(abs(d) - 0.012, px) * min(1.0, 0.02 / px)); skip = max(skip, inside(abs(q.x) - D.y * 0.5 - 0.22, 0.01)); glow += 0.0; }
        for (int i = 0; i < 2; i++) { vec3 D = fExit[i]; float d = rbox(vec2(L.z - D.x, y - 0.12 * fBody.y), vec2(D.y, D.z) * 0.5, 0.08); dr = max(dr, inside(abs(d) - 0.01, px) * min(1.0, 0.02 / px)); }
        cc = mix(cc, cc * 0.45, dr * side);
        // ---- cabin windows: rounded panes with a pale frame; from far away they melt into a soft grey line
        float row = step(fWin.z, L.z) * step(L.z, fWin.w) * side * (1.0 - skip), k = (fract((L.z - fWin.z) / fPitch) - 0.5) * fPitch;
        float d = rbox(vec2(k, L.y - fWin.x), vec2(fWin.y * 0.68, fWin.y), fWin.y * 0.5), pane = inside(d, px), far = smoothstep(0.12, 0.35, px), band1 = inside(abs(L.y - fWin.x) - fWin.y, px) * 0.42;
        pane = mix(pane, band1, far) * row; cc = mix(cc, cc * 0.8, inside(d - 0.035, px) * row * (1.0 - far));
        float shut = step(0.72, fract(sin(floor((L.z - fWin.z) / fPitch) * 12.99 + sign(L.x) * 4.1) * 437.5));   // some blinds are down
        cc = mix(cc, mix(vec3(0.035, 0.045, 0.06), vec3(0.5, 0.5, 0.48), shut * (1.0 - far)), pane); glow = pane * (1.0 - shut * 0.8);
      }
      else if (R < 1.5) { cc = vLiv; }
      else if (R < 2.5) { cc = scheme < 0.45 ? vLiv : white; float jz = L.z - fEng.w; cc = mix(cc, cc * 0.6, inside(abs(jz - fEng.z * 1.15) - 0.012, px) * min(1.0, 0.02 / px)); }
      else if (R < 3.5) { cc = vec3(0.70, 0.71, 0.73); rough = 0.2; }
      else if (R < 4.5) { cc = wing; rough = 0.42; }
      else if (R < 5.5) { cc = vec3(0.035); rough = 0.9; }
      else if (R < 6.5) { vec2 q = vec2(sx - fEng.x, L.y - fEng.y); float r = length(q) / fEng.z, a = atan(q.y, q.x), b = sin(a * 18.0 + r * 5.0), aa = smoothstep(0.35, 0.05, px / fEng.z * 9.0);
        cc = mix(vec3(0.07), mix(vec3(0.035), vec3(0.17, 0.18, 0.2), 0.5 + 0.5 * b), aa); if (r < 0.28) { cc = vec3(0.09); cc = mix(cc, vec3(0.75), inside(abs(r - 0.13 - 0.035 * a / 3.14159) - 0.018, 0.012) * aa); } rough = 0.35; }
      else if (R < 7.5) { cc = vec3(0.62, 0.63, 0.64); rough = 0.5; }
      else if (R < 8.5) { cc = vec3(0.23, 0.215, 0.20); rough = 0.4; }
      else if (R > 10.5) { cc = fBody.w > 0.5 ? vec3(0.014) : vec3(0.34, 0.35, 0.37); rough = fBody.w > 0.5 ? 0.18 : 0.4; }   // window frames; the A350's black mask
      else if (R > 9.5) { cc = fBody.w > 0.5 ? vec3(0.05, 0.062, 0.075) : vec3(0.022, 0.03, 0.038); rough = 0.05; glow = 0.12; }   // cockpit glass
      else { cc = vec3(0.10, 0.105, 0.11); rough = 0.7; }
      alb = cc; ao = 0.7 + 0.3 * smoothstep(-fBody.y * 1.2, fBody.y * 0.3, y);
      emis = vec3(1.0, 0.85, 0.55) * 0.9 * night * glow;`,
  });
}

// instanced aircraft of every type: begin(), put(type, matrix, colour) ..., end(). Each one is drawn with the near or
// the far model by its distance (and your zoom). Nothing is shown until the models have loaded (a moment after start).
const STEP = [150, 480],   // m: near model -> middle -> far
  _p = new THREE.Vector3(), _c = new THREE.Vector3();
export class Fleet {
  constructor(world, counts) {
    this.world = world; this.group = new THREE.Group(); this.group.name = 'fleet'; this.m = {}; this.info = {}; this.list = null;
    this.ready = loadFleet().then((D) => {
      for (const [type, n] of Object.entries(counts)) {
        const d = D[type]; if (!n || !d) continue; const mat = fleetMaterial(d.info); this.info[type] = d.info;
        this.m[type] = d.lods.map((g) => { const s = new THREE.InstancedMesh(g, mat, n); s.count = 0; s.frustumCulled = false; s.layers.enable(1); s.setColorAt(0, new THREE.Color(1, 1, 1)); this.group.add(s); return s; });
      }
      if (this.list) this.refresh(true);
    }).catch((e) => console.warn('fleet', e));
  }
  begin() { for (const k in this.m) for (const s of this.m[k]) s.count = 0; const c = this.world.camera; _c.setFromMatrixPosition(c.matrixWorld); this.zoom = Math.tan(((c.fov || 60) * Math.PI) / 360) / 0.67; }
  put(type, m4, col) {
    const p = this.m[type]; if (!p) return; const d = _p.setFromMatrixPosition(m4).distanceTo(_c) * this.zoom, k = this.info[type].len > 50 ? 1.6 : 1, s = p[d > STEP[1] * k ? 2 : d > STEP[0] * k ? 1 : 0];
    if (s.count < s.instanceMatrix.count) { s.setMatrixAt(s.count, m4); s.setColorAt(s.count, col); s.count++; }
  }
  end() { for (const k in this.m) for (const s of this.m[k]) if (s.count) { s.instanceMatrix.needsUpdate = true; s.instanceColor.needsUpdate = true; } }
  // aircraft that stay put: list = [{ type, m4, col }]; near / far is looked at again about once a second
  setList(list) { this.list = list; this.refresh(true); }
  refresh(force) { const t = performance.now(); if (!this.list || (!force && t - (this._t || 0) < 900)) return; this._t = t; this.begin(); for (const a of this.list) this.put(a.type, a.m4, a.col); this.end(); }
}
