// Real grass round the camera: clumps of blades on the airport's grass areas (never on pavement, buildings or
// outside the fence), placed on a grid that moves with the camera, swaying a little in the wind, fading out with
// distance into the ground's own grass colour. One draw call. Quality: High 55 m radius, Medium 35 m, Low none.
import * as THREE from 'three';
import { maskData, canvasCtx } from './airfieldMask.js';
import { grassPixels, MASK_SPAN as SPAN, MASK_N as MS } from './masks.js';
import { worldMaterial } from './shade.js';

export class Grass {
  constructor(scene) {
    this.scene = scene; this.mesh = null; const t = (this.mask = new THREE.DataTexture(grassPixels(maskData(), canvasCtx), MS, MS, THREE.RedFormat)); t.minFilter = t.magFilter = THREE.LinearFilter; t.generateMipmaps = false; t.flipY = true; t.unpackAlignment = 1; t.needsUpdate = true;
  }
  setMask(px) { this.mask.image.data = px; this.mask.needsUpdate = true; }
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
