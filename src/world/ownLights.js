// Your own aircraft's exterior lights, as the overhead switches set them (sim/systems.js -> env.setExterior):
//  - lamps: glowing points with a soft halo sized by distance so they stay visible
//    from far away; seen day and night, much brighter at night
//  - A320 flash cycle (1.2 s): the red beacons flash once, then the white strobes give their double flash - never
//    at the same time
//  - light on the ground: landing, taxi / take-off and runway-turnoff lights throw pools of light on the ground ahead
//    (they stretch and fade with height); beacon and strobe flashes wash the ground under the aircraft when it's low
//  - light on the aircraft itself: flashes and nav lights light up its skin (OWN_LIGHTS in ownModel.js)
import * as THREE from 'three';
import { U } from './shade.js';
import { OWN_LIGHTS } from './ownModel.js';

// positions on the aircraft (x right, y up, z aft; metres; the same frame as the model)
const LAMPS = {
  navL: [-16.35, 4.72, 15.3], navR: [16.35, 4.72, 15.3], tail: [0, 5.24, 32.6],
  strobeL: [-17.07, 5.06, 15.82], strobeR: [17.07, 5.06, 15.82], strobeT: [0, 5.3, 32.62],
  beaconT: [0, 6.42, 12.4], beaconB: [0, 1.76, 13.4],
  landL: [-4.7, 2.72, 10.3], landR: [4.7, 2.72, 10.3], taxi: [0, 1.5, -0.25], turnL: [-0.25, 1.62, -0.2], turnR: [0.25, 1.62, -0.2],
  wingL: [-1.95, 4.75, 7.6], wingR: [1.95, 4.75, 7.6],
};
export const CYCLE = 1.2;   // s: beacon at 0, strobe double flash at 0.5 / 0.62
export const flashes = (t) => { const c = t % CYCLE; return { beacon: c < 0.09 ? 1 - c / 0.09 * 0.4 : 0, strobe: (c > 0.5 && c < 0.545) || (c > 0.62 && c < 0.665) ? 1 : 0 }; };

const VS = /* glsl */`
  attribute vec3 aCol; attribute float aSize; attribute float aOn; attribute float aStar;
  uniform float pxScale, night; varying vec3 vCol; varying float vStar, vOn;
  void main(){
    vec4 mv = modelViewMatrix * vec4(position, 1.0); float d = -mv.z;
    vCol = aCol; vStar = aStar; vOn = aOn;
    float k = mix(0.45, 1.0, night);
    gl_PointSize = aOn <= 0.0 ? 0.0 : clamp(aSize * pxScale / max(d, 1.0) * k, 3.0 * aOn, 160.0) * (1.0 + aStar * 1.6);
    gl_Position = projectionMatrix * mv;
  }`;
const FS = /* glsl */`
  varying vec3 vCol; varying float vStar, vOn; uniform float night;
  void main(){
    vec2 p = gl_PointCoord * 2.0 - 1.0; float r = length(p);
    float core = exp(-r * r * 60.0 * (1.0 + vStar * 1.5)), halo = exp(-r * r * 6.0) * 0.35, rim = exp(-r * 3.2) * 0.12;
    float star = vStar * (exp(-abs(p.x) * 40.0) + exp(-abs(p.y) * 40.0)) * (1.0 - r) * 0.9;
    float a = (core * 2.2 + (halo + rim) * mix(0.35, 1.0, night) + star) * vOn;
    if (a < 0.003) discard;
    gl_FragColor = vec4(vCol * a + vec3(core * 0.6 * vOn), 1.0);
  }`;

// light thrown on the ground around the aircraft by its point-like lamps (strobes, beacons, nav, wing lights):
// irradiance from a lamp at height h is I*h/(h^2+r^2)^1.5 - a bright spot right under the bulb that fades smoothly
// outward - times the ground's colour, added on top of the scenery
const GVS = /* glsl */`varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
const GFS = /* glsl */`
  uniform vec3 gPos[10]; uniform vec3 gCol[10]; varying vec3 vW;
  void main(){
    vec3 e = vec3(0.0);
    for (int i = 0; i < 10; i++) {
      vec3 L = gPos[i] - vW; float h = max(L.y, 0.3); float d2 = dot(L, L) + 0.6;
      e += gCol[i] * h / (d2 * sqrt(d2));
    }
    e *= vec3(0.42, 0.41, 0.39);                         // concrete reflects ~40%
    e = e / (1.0 + e * 0.6);                             // soft roll-off so the hot spot doesn't clip flat
    if (max(e.r, max(e.g, e.b)) < 0.002) discard;
    gl_FragColor = vec4(e, 1.0);
  }`;

function poolTexture() {   // a soft elliptical pool, brightest a little way in from the near edge
  const cv = document.createElement('canvas'); cv.width = 64; cv.height = 128; const c = cv.getContext('2d');
  const img = c.createImageData(64, 128);
  for (let y = 0; y < 128; y++) for (let x = 0; x < 64; x++) {
    const u = (x - 31.5) / 32, v = (y - 63.5) / 64, r = Math.hypot(u, v * 1.0);
    const along = 1 - Math.abs(v + 0.25) * 0.9, a = Math.max(0, 1 - r) ** 1.6 * Math.max(0.2, along);
    const i = (y * 64 + x) * 4; img.data[i] = img.data[i + 1] = img.data[i + 2] = 255; img.data[i + 3] = Math.round(255 * Math.min(1, a));
  }
  c.putImageData(img, 0, 0); const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export class OwnLights {
  constructor(world) {
    this.world = world; this.names = Object.keys(LAMPS);
    const COL = { navL: [0.55, 0.04, 0.03], navR: [0.05, 0.55, 0.17], tail: [0.6, 0.6, 0.6], strobeL: [1, 1, 1], strobeR: [1, 1, 1], strobeT: [1, 1, 1], beaconT: [1, 0.06, 0.02], beaconB: [1, 0.06, 0.02], landL: [1, 0.96, 0.88], landR: [1, 0.96, 0.88], taxi: [1, 0.95, 0.85], turnL: [1, 0.95, 0.85], turnR: [1, 0.95, 0.85], wingL: [1, 0.97, 0.9], wingR: [1, 0.97, 0.9] };
    const SIZE = { navL: 0.7, navR: 0.7, tail: 0.65, strobeL: 1.3, strobeR: 1.3, strobeT: 1.1, beaconT: 1.8, beaconB: 1.8, landL: 1.3, landR: 1.3, taxi: 0.9, turnL: 0.8, turnR: 0.8, wingL: 1.0, wingR: 1.0 };
    const g = new THREE.BufferGeometry(), n = this.names.length;
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.names.flatMap((k) => LAMPS[k]), 3));
    g.setAttribute('aCol', new THREE.Float32BufferAttribute(this.names.flatMap((k) => COL[k]), 3));
    g.setAttribute('aSize', new THREE.Float32BufferAttribute(this.names.map((k) => SIZE[k]), 1));
    g.setAttribute('aStar', new THREE.Float32BufferAttribute(this.names.map(() => 0), 1));   // no star flare: a real lamp is a bright core with a soft round glow
    this.on = new THREE.Float32BufferAttribute(new Float32Array(n), 1); g.setAttribute('aOn', this.on);
    this.points = new THREE.Points(g, new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: FS, uniforms: { pxScale: { value: 900 }, night: U.night }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.points.frustumCulled = false; this.points.renderOrder = 6;
    world.own.add(this.points);
    // pools of light on the ground (world space)
    const tex = poolTexture();
    const pool = (col) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: tex, color: col, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 })); m.rotation.order = 'YXZ'; m.frustumCulled = false; m.renderOrder = 4; m.visible = false; world.scene.add(m); return m; };
    this.pools = { landL: pool(0xfff3e2), landR: pool(0xfff3e2), taxi: pool(0xfff0dc), to: pool(0xfff4e6), turnL: pool(0xfff0dc), turnR: pool(0xfff0dc), flash: pool(0xffffff) };
    this.gU = { gPos: { value: Array.from({ length: 10 }, () => new THREE.Vector3(0, -1e4, 0)) }, gCol: { value: Array.from({ length: 10 }, () => new THREE.Vector3()) } };
    this.ground = new THREE.Mesh(new THREE.PlaneGeometry(140, 140), new THREE.ShaderMaterial({ vertexShader: GVS, fragmentShader: GFS, uniforms: this.gU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 }));
    this.ground.rotation.x = -Math.PI / 2; this.ground.frustumCulled = false; this.ground.renderOrder = 4; this.ground.visible = false; world.scene.add(this.ground);
    this.v = new THREE.Vector3(); this.d = new THREE.Vector3();
  }
  // ext: switch states; t: seconds
  update(ext = {}, t = 0) {
    const W = this.world, M = W.own.matrixWorld, night = U.night.value > 0.5, f = flashes(t), A = this.on.array;
    const st = { navL: ext.nav, navR: ext.nav, tail: ext.nav, strobeL: ext.strobe && f.strobe, strobeR: ext.strobe && f.strobe, strobeT: ext.strobe && f.strobe, beaconT: ext.beacon && f.beacon, beaconB: ext.beacon && f.beacon,
      landL: ext.land?.[0], landR: ext.land?.[1], taxi: ext.nose === 'taxi' || ext.nose === 'to', turnL: ext.turnoff, turnR: ext.turnoff, wingL: ext.wing, wingR: ext.wing };
    this.names.forEach((k, i) => { A[i] = st[k] ? (k.startsWith('beacon') ? f.beacon : 1) : 0; });
    this.on.needsUpdate = true;
    // skin lighting (8 slots): strobes, beacons, nav
    const P = OWN_LIGHTS.pos.value, C = OWN_LIGHTS.col.value, k = night ? 1 : 0.15;
    const put = (i, name, col, s) => { P[i].set(...LAMPS[name]).applyMatrix4(M); C[i].set(col[0] * s * k, col[1] * s * k, col[2] * s * k); };
    put(0, 'strobeL', [1, 1, 1], st.strobeL ? 5 : 0); put(1, 'strobeR', [1, 1, 1], st.strobeR ? 5 : 0); put(2, 'strobeT', [1, 1, 1], st.strobeT ? 4 : 0);
    put(3, 'beaconT', [1, 0.08, 0.03], st.beaconT ? 7 * f.beacon : 0); put(4, 'beaconB', [1, 0.08, 0.03], st.beaconB ? 7 * f.beacon : 0);
    put(5, 'navL', [1, 0.1, 0.05], ext.nav ? 0.45 : 0); put(6, 'navR', [0.1, 1, 0.3], ext.nav ? 0.45 : 0); put(7, 'wingL', [1, 0.97, 0.9], ext.wing ? 1.5 : 0);
    // ground pools: aim each beam, find where it meets the ground (y = 0 at the airport), size and fade it
    const agl = (W.pose.h || 0), hdg = (-W.pose.hdg * Math.PI) / 180;
    const beam = (m, lamp, dir, spread, gain) => {
      if (!night || !gain) { m.visible = false; return; }
      const o = this.v.set(...LAMPS[lamp]).applyMatrix4(M), d = this.d.set(...dir).transformDirection(M);
      if (d.y > -0.01) { m.visible = false; return; }
      const s = -o.y / d.y; if (s > 900) { m.visible = false; return; }
      const gx = o.x + d.x * s, gz = o.z + d.z * s, graze = Math.max(0.05, -d.y);
      const w = 2 * s * Math.tan(spread) + 2, len = Math.min(w / graze, s * 1.2 + 6);
      m.position.set(gx, 0.06, gz); m.rotation.set(-Math.PI / 2, 0, Math.atan2(-d.x, -d.z)); m.scale.set(w, len, 1);
      m.material.opacity = Math.min(1, gain * 900 / (60 + s * s * 0.35)); m.visible = m.material.opacity > 0.01;
    };
    beam(this.pools.landL, 'landL', [-0.02, -0.075, -1], 0.13, ext.land?.[0] ? 0.95 : 0);
    beam(this.pools.landR, 'landR', [0.02, -0.075, -1], 0.13, ext.land?.[1] ? 0.95 : 0);
    beam(this.pools.taxi, 'taxi', [0, -0.16, -1], 0.22, ext.nose === 'taxi' || ext.nose === 'to' ? 0.7 : 0);
    beam(this.pools.to, 'taxi', [0, -0.08, -1], 0.12, ext.nose === 'to' ? 0.8 : 0);
    beam(this.pools.turnL, 'turnL', [-0.55, -0.2, -0.8], 0.3, ext.turnoff ? 0.55 : 0);
    beam(this.pools.turnR, 'turnR', [0.55, -0.2, -0.8], 0.3, ext.turnoff ? 0.55 : 0);
    // the lamps light the ground around the aircraft: strobe flashes under the wingtips and tail, the red beacon
    // under the belly, red / green nav and the wing lights - fading with height like real light
    const GP = this.gU.gPos.value, GC = this.gU.gCol.value;
    const gput = (i, name, col, s) => { GP[i].set(...LAMPS[name]).applyMatrix4(M); GC[i].set(col[0] * s, col[1] * s, col[2] * s); };
    gput(0, 'strobeL', [1, 1, 1], st.strobeL ? 90 : 0); gput(1, 'strobeR', [1, 1, 1], st.strobeR ? 90 : 0); gput(2, 'strobeT', [1, 1, 1], st.strobeT ? 70 : 0);
    gput(3, 'beaconB', [1, 0.07, 0.02], st.beaconB ? 160 * f.beacon : 0); gput(4, 'beaconT', [1, 0.07, 0.02], st.beaconT ? 60 * f.beacon : 0);
    gput(5, 'navL', [1, 0.08, 0.04], ext.nav ? 3 : 0); gput(6, 'navR', [0.08, 1, 0.3], ext.nav ? 3 : 0); gput(7, 'tail', [1, 1, 1], ext.nav ? 2 : 0);
    gput(8, 'wingL', [1, 0.97, 0.9], ext.wing ? 40 : 0); gput(9, 'wingR', [1, 0.97, 0.9], ext.wing ? 40 : 0);
    const gl = this.ground, gv = night && agl < 120;
    if (gv) { const o = this.v.set(0, 0, 14).applyMatrix4(M); gl.position.set(o.x, 0.07, o.z); }
    gl.visible = gv; this.pools.flash.visible = false;
  }
}
