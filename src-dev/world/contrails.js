// High traffic overhead: airliners cruising at 33-38,000 ft, tiny glinting specks drawing contrails across the sky.
// Each trail is a ribbon built in the vertex shader: sharp and narrow right behind the aircraft, spreading and fading
// over a few kilometres (the ice crystals spreading in the wind), lit by the sun at that height - white by day, pink
// and orange at sunset while the ground is already in shade. Only in clear weather.
import * as THREE from 'three';
import { U } from './shade.js';
import { ATMO } from './atmosphere.js';

export class Contrails {
  constructor(scene) {
    const SEG = 48, pos = [], idx = [];
    for (let i = 0; i <= SEG; i++) for (const s of [-1, 1]) pos.push(i / SEG, s, 0);
    for (let i = 0; i < SEG; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    this.trails = [];
    const defs = [[30, 10400, 235, 0.0], [118, 11200, 240, 0.37], [252, 10900, 230, 0.71]];   // heading, height m, speed m/s, phase
    for (const [hdg, h, v, ph] of defs) {
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
      const u = { camPos: U.camPos, sunDir: U.sunDir, sunCol: ATMO.cloudSun, skyCol: U.skyCol, night: U.night, time: U.time, fogCol: U.fogCol,
        dir: { value: new THREE.Vector3(Math.sin((hdg * Math.PI) / 180), 0, -Math.cos((hdg * Math.PI) / 180)) }, h: { value: h }, v: { value: v }, ph: { value: ph }, vis: { value: 1 } };
      const m = new THREE.ShaderMaterial({ uniforms: u, transparent: true, depthWrite: false,
        vertexShader: /* glsl */`uniform vec3 camPos, dir; uniform float h, v, ph, time; varying float vA; varying float vS; varying vec3 vP;
          void main(){
            float span = 50000.0, run = fract(ph + time * v / span) * span - span * 0.5;   // crossing the sky, then again
            vec3 head = vec3(camPos.x, h, camPos.z) + dir * run + vec3(dir.z, 0.0, -dir.x) * (ph - 0.5) * 20000.0;
            float s = position.x * 4500.0;                   // metres behind the aircraft
            vec3 p = head - dir * s; vec3 toC = normalize(camPos - p), side = normalize(cross(dir, toC));
            float w = 3.0 + s * 0.018;                        // spreading
            p += side * position.y * w;
            vA = smoothstep(0.0, 0.02, position.x) * (1.0 - smoothstep(0.35, 1.0, position.x)); vS = position.y; vP = p;
            gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
          }`,
        fragmentShader: /* glsl */`uniform vec3 sunCol, skyCol, sunDir, camPos; uniform float night, vis; varying float vA; varying float vS; varying vec3 vP;
          void main(){
            float edge = 1.0 - vS * vS; vec3 v = normalize(vP - camPos);
            float fwd = pow(max(dot(v, sunDir), 0.0), 6.0);   // brighter towards the sun (forward scattering by ice)
            vec3 c = sunCol * (0.55 + 1.6 * fwd) * max(sunDir.y + 0.12, 0.0) * 4.0 + skyCol * 1.2;
            float a = vA * edge * 0.55 * vis * (1.0 - night);
            gl_FragColor = vec4(c * a, a);
          }`,
        premultipliedAlpha: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
      const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = -1; scene.add(mesh); this.trails.push({ mesh, u });
    }
  }
  update(clearSky) { for (const t of this.trails) { t.u.vis.value += ((clearSky ? 1 : 0) - t.u.vis.value) * 0.02; t.mesh.visible = t.u.vis.value > 0.01; } }
}
