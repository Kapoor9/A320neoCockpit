// Real grass round the camera: clumps of blades on the airport's grass areas (never on pavement, buildings or
// outside the fence), placed on a grid that moves with the camera, swaying a little in the wind, fading out with
// distance into the ground's own grass colour. One draw call. Quality: High 55 m radius, Medium 35 m, Low none.
import * as THREE from 'three';
import { OURS } from './terminals.js';
import { RUNWAYS, NET, BOUNDARY, ROADS, BUILDINGS, APRONS } from './airport.js';
import { worldMaterial } from './shade.js';

const SPAN = 12000, MS = 2048;   // mask: 12 km square, ~5.9 m per pixel
function grassMask() {
  const cv = document.createElement('canvas'); cv.width = cv.height = MS; const c = cv.getContext('2d');
  const X = (e) => ((e + SPAN / 2) / SPAN) * MS, Y = (n) => ((SPAN / 2 - n) / SPAN) * MS, S = MS / SPAN;
  c.fillStyle = '#fff'; c.fillRect(0, 0, MS, MS);
  c.fillStyle = '#000'; c.beginPath(); BOUNDARY.forEach(([e, n], i) => (i ? c.lineTo(X(e), Y(n)) : c.moveTo(X(e), Y(n)))); c.closePath(); c.fill();   // grass inside the fence
  c.strokeStyle = '#fff'; c.fillStyle = '#fff'; c.lineCap = 'round';
  const line = (pts, w) => { c.lineWidth = w * S; c.beginPath(); pts.forEach(([e, n], i) => (i ? c.lineTo(X(e), Y(n)) : c.moveTo(X(e), Y(n)))); c.stroke(); };
  for (const r of RUNWAYS) line([r.P(-60), r.P(r.len + 60)], r.w + 16);
  for (const e of NET.edges) line(e.pts, e.kind === 'runway' ? 0 : 34);
  for (const r of ROADS) line(r.pts, r.w + 6);
  for (const poly of APRONS) { c.beginPath(); poly.forEach(([e, n], i) => (i ? c.lineTo(X(e), Y(n)) : c.moveTo(X(e), Y(n)))); c.closePath(); c.fill(); }   // aprons
  if (OURS) for (const poly of OURS.polys) { c.beginPath(); poly.forEach(([e, n], i) => (i ? c.lineTo(X(e), Y(n)) : c.moveTo(X(e), Y(n)))); c.closePath(); c.fill(); }   // terminals and their land side
  const B = BUILDINGS; if (B) { c.fillRect(X(B.T3.c[0] - 300), Y(B.T3.c[1] + 160), 600 * S, 560 * S);   // Delhi: terminals, hangars, cargo
    for (const [e, n, w, d] of [...B.hangars, ...B.cargo]) c.fillRect(X(e - w / 2 - 20), Y(n + d / 2 + 20), (w + 40) * S, (d + 40) * S);
    c.fillRect(X(-2900), Y(1400), 200 * S, 160 * S); }   // fuel farm
  const t = new THREE.CanvasTexture(cv); t.minFilter = THREE.LinearFilter; t.generateMipmaps = false; return t;
}

export class Grass {
  constructor(scene) {
    this.scene = scene; this.mask = grassMask(); this.mesh = null;
  }
  setQuality(q) {
    if (this.mesh) { this.scene.remove(this.mesh); this.mesh.geometry.dispose(); this.mesh = null; }
    if (q === 'low') return;
    const R = q === 'high' ? 42 : 26, SP = 0.5, K = Math.ceil(R / SP);
    // a clump: seven blades (thin tapered triangles) leaning a little
    const pos = [], hgt = [];
    for (let b = 0; b < 12; b++) {
      const a = (b / 12) * Math.PI * 2 + b * 0.7, r = 0.04 + (b % 4) * 0.07, x = Math.cos(a) * r, z = Math.sin(a) * r, w = 0.012 + (b % 3) * 0.006, lean = 0.18 * Math.cos(a * 3), ang = a * 1.7;
      const dx = Math.cos(ang) * w, dz = Math.sin(ang) * w;
      pos.push(x - dx, 0, z - dz, x + dx, 0, z + dz, x + lean * Math.cos(a), 1, z + lean * Math.sin(a)); hgt.push(0, 0, 1);
    }
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(pos.length).fill(0).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    g.setAttribute('ht', new THREE.Float32BufferAttribute(hgt, 1));
    const cells = []; for (let i = -K; i <= K; i++) for (let j = -K; j <= K; j++) if (i * i + j * j <= K * K) cells.push(i, j);
    g.setAttribute('aCell', new THREE.InstancedBufferAttribute(new Float32Array(cells), 2)); g.instanceCount = cells.length / 2;
    const mat = worldMaterial({
      name: 'grass blades', side: THREE.DoubleSide, attributes: 'attribute vec2 aCell; attribute float ht; uniform sampler2D gMask; uniform float gR, gSp;', varyings: 'varying float vHt; varying float vFade;',
      uniforms: { gMask: { value: this.mask }, gR: { value: R }, gSp: { value: SP } },
      vert: `
        vec2 base = (floor(camPos.xz / gSp) + aCell) * gSp;
        float hh = fract(sin(dot(base, vec2(12.9898, 78.233))) * 43758.5453), hj = fract(hh * 91.7);
        vec2 wp = base + (vec2(hh, hj) - 0.5) * gSp * 0.9;
        vec2 muv = vec2((wp.x + ${SPAN / 2}.0) / ${SPAN}.0, 1.0 - (${SPAN / 2}.0 - wp.y) / ${SPAN}.0);
        float onPave = texture2D(gMask, vec2(muv.x, 1.0 - muv.y)).r;
        float d = length(wp - camPos.xz); float fade = smoothstep(gR, gR * 0.6, d) * (1.0 - step(0.5, onPave));
        float h = (0.1 + 0.22 * hh) * fade;
        float rot = hj * 6.2832; float cs = cos(rot), sn = sin(rot);
        vec3 lp = vec3(position.x * cs - position.z * sn, position.y * h, position.x * sn + position.z * cs) * (0.8 + 0.5 * hj);
        lp.xz += ht * h * 0.12 * vec2(sin(time * 1.6 + wp.x * 0.35), cos(time * 1.3 + wp.y * 0.3));
        w = vec4(wp.x + lp.x, lp.y, wp.y + lp.z, 1.0);
        vHt = ht; vFade = fade; vN = normalize(vec3(0.0, 1.0, 0.0) + vec3(lp.x, 0.0, lp.z) * 0.6);`,
      frag: `if (vFade < 0.02) discard;
        vec2 p = vW.xz; float m1 = fbm(p * 0.006), m2 = fbm(p * 0.045);
        vec3 gc = mix(vec3(0.2, 0.29, 0.1), vec3(0.46, 0.42, 0.24), smoothstep(0.32, 0.78, m1 * 0.65 + m2 * 0.35));
        alb = gc * mix(0.7, 1.12, vHt) * (0.85 + 0.3 * h21(floor(p * 3.0))); ao = mix(0.65, 1.0, vHt); rough = 0.8;
        nrm = normalize(vec3(0.0, 1.0, 0.0) + (vN - vec3(0.0, 1.0, 0.0)) * 0.4);   // lit like the turf it stands in, both sides alike`,
    });
    this.mesh = new THREE.Mesh(g, mat); this.mesh.frustumCulled = false; this.mesh.name = 'grass blades'; this.mesh.position.y = -0.15;   // the ground sits just under the pavement this.scene.add(this.mesh);
  }
}
