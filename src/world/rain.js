// Rain in the air and on the ground, all moved in the shaders (three draw calls):
//  - falling rain: thin streaks in three boxes round the camera (dense close by, thinner further out), each as long as the
//    drop moves in one camera exposure - so they lengthen and lean as you speed up - never thinner than a pixel, just
//    fainter; none inside your own aircraft
//  - splashes: every drop that hits the ground near you throws up a few droplets
//  - tyre spray: on wet ground at speed the wheels throw up plumes that hang behind the aircraft
import * as THREE from 'three';
import { U } from './shade.js';

const BIG = 56, MID = 28, SMALL = 8;   // m: the three boxes, one inside the other (the drift wraps at the big one: a multiple of the others)
const quad = () => { const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); return g; };
const seeds = (g, n) => { const a = new Float32Array(n * 4); for (let i = 0; i < a.length; i++) a[i] = Math.random(); g.setAttribute('seed', new THREE.InstancedBufferAttribute(a, 4)); g.instanceCount = n; return g; };
const LIT = /* glsl */`uniform vec3 skyCol, fogCol, ovcCol; uniform float night, olOn, dusk; uniform vec3 spPos[6]; uniform vec3 spCol[6]; uniform vec3 spDir[6];
  vec3 beams(vec3 p){ vec3 c = vec3(0.0); if (olOn > 0.5) for (int i = 0; i < 6; i++) { vec3 L = spPos[i] - p; float d2 = dot(L, L) + 1.0; float cs = dot(-L * inversesqrt(d2), spDir[i]); c += spCol[i] * smoothstep(0.86, 0.99, cs) / d2; } return c; }
  vec3 waterCol(){ return (skyCol * 0.45 + ovcCol * 0.65) * (1.0 - night) + vec3(0.030, 0.027, 0.024) * dusk; }`;   // the soft light of a grey sky; at night the glow of the apron lights
const OWN = 'uniform mat4 ownInv; bool inOwn(vec3 p, float r){ vec3 q = (ownInv * vec4(p, 1.0)).xyz; return length(q.xy - vec2(0.0, 3.95)) < r && q.z > -5.2 && q.z < 31.0; }';

export class Rain {
  constructor(world) {
    this.world = world; this.group = new THREE.Group(); this.group.name = 'rain'; world.scene.add(this.group); this.drift = new THREE.Vector3(); this.last = new THREE.Vector3(1e9, 0, 0);
    this.u = { time: U.time, camPos: U.camPos, skyCol: U.skyCol, fogCol: U.fogCol, ovcCol: U.ovcCol, night: U.night, dusk: U.dusk, olOn: U.olOn, spPos: U.spPos, spCol: U.spCol, spDir: U.spDir,
      amt: { value: 0 }, drift: { value: this.drift }, rel: { value: new THREE.Vector3(0, -9, 0) }, pxA: { value: 0.001 }, ownInv: { value: new THREE.Matrix4() }, own: { value: new THREE.Matrix4() }, spd: { value: 0 }, wetS: { value: 0 } };
    const mat = (vs, fs) => new THREE.ShaderMaterial({ uniforms: this.u, transparent: true, depthWrite: false, side: THREE.DoubleSide, premultipliedAlpha: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, vertexShader: vs, fragmentShader: fs });
    const mesh = (g, m, order) => { const o = new THREE.Mesh(g, m); o.frustumCulled = false; o.renderOrder = order; o.visible = false; this.group.add(o); return o; };
    this.fall = mesh(seeds(quad(), 15000), mat(`attribute vec4 seed; uniform float amt, pxA; uniform vec3 camPos, drift, rel; varying float vA; varying float vX; varying vec3 vP; varying float vY; ${OWN}
      void main(){
        float B = seed.w < 0.30 ? ${SMALL}.0 : seed.w < 0.66 ? ${MID}.0 : ${BIG}.0; vec3 b = mod(seed.xyz * B + drift - camPos, B) - B * 0.5; vec3 base = camPos + b;
        float sp = length(rel); vec3 dir = rel / max(sp, 0.1); float size = 0.6 + 0.8 * fract(seed.w * 37.0);
        float len = clamp(sp * 0.021 * (0.8 + 0.4 * size), 0.10, 3.2); vec3 wp = base - dir * len * position.y;
        float d = max(length(b), 0.05), hw = max(0.00085 * size, 0.55 * pxA * d); vec3 side = normalize(cross(dir, wp - camPos)); wp += side * hw * position.x;
        vA = step(fract(seed.w * 91.7), amt) * min(1.0, 0.0024 * size / hw) * (1.0 - smoothstep(B * 0.32, B * 0.5, d)) * smoothstep(0.6, 2.4, d) * step(0.0, base.y);
        if (inOwn(base, 2.25)) vA = 0.0;
        vX = position.x; vY = position.y; vP = wp; gl_Position = vA > 0.001 ? projectionMatrix * viewMatrix * vec4(wp, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
      }`, `${LIT} varying float vA; varying float vX; varying vec3 vP; varying float vY;
      void main(){ float a = vA * (1.0 - vX * vX * 0.8) * smoothstep(0.0, 0.25, vY) * smoothstep(1.0, 0.45, vY) * 0.85; gl_FragColor = vec4(waterCol() * 1.5 * a + beams(vP) * 0.030 * vA, a * 0.75); }`), 30);
    this.hit = mesh(seeds(quad(), 2600), mat(`attribute vec4 seed; uniform float amt, time, pxA; uniform vec3 camPos; varying vec2 vQ; varying float vA; varying float vT; varying vec3 vP; varying float vS; varying float vR; ${OWN}
      float h(float x){ return fract(sin(x * 12.9898) * 43758.5453); }
      void main(){
        float T = 0.34 + 0.2 * seed.z, t = time / T + seed.w * 9.0, k = floor(t); vT = (t - k); float B = seed.z < 0.45 ? 14.0 : 44.0;
        vec2 o = vec2(h(seed.x * 57.0 + mod(k, 977.0) * 1.37), h(seed.y * 91.0 + mod(k, 991.0) * 2.11)) * B; vec2 b = mod(o - camPos.xz, B) - B * 0.5; vec3 g = vec3(camPos.x + b.x, 0.012, camPos.z + b.y);
        float s = (0.035 + 0.05 * fract(seed.w * 31.0)), d = length(g - camPos); vS = s; vR = fract(seed.x * 13.7 + mod(k, 977.0) * 0.618); vec3 r = normalize(cross(vec3(0.0, 1.0, 0.0), camPos - g));
        vec3 wp = g + r * position.x * s + vec3(0.0, position.y * s * 1.5, 0.0);
        vA = step(seed.x, amt) * step(camPos.y, 40.0) * (1.0 - smoothstep(B * 0.35, B * 0.5, length(b))) * smoothstep(0.5, 1.0, d) * min(1.0, s * 0.12 / (pxA * d));
        if (inOwn(vec3(g.x, 3.95, g.z), 1.9)) vA = 0.0;
        vQ = position.xy; vP = wp; gl_Position = vA > 0.002 ? projectionMatrix * viewMatrix * vec4(wp, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
      }`, `${LIT} varying vec2 vQ; varying float vA; varying float vT; varying vec3 vP; varying float vS; varying float vR;
      void main(){
        float a = 0.0; for (int i = 0; i < 5; i++) { vec2 q = fract(sin(vec2(float(i) * 12.99 + vR * 78.2, float(i) * 39.3 + vR * 41.7)) * 43758.5); float x = (q.x - 0.5) * 1.7 * vT, y = max(0.0, 4.0 * (0.25 + 0.7 * q.y) * vT * (1.0 - vT)), r = 0.022 + 0.035 * q.x * q.y; vec2 d = vQ - vec2(x, y); d.y *= 0.8; a += smoothstep(r * r * 2.0, 0.0, dot(d, d)); }
        a += smoothstep(0.16, 0.0, abs(vQ.y - 0.05)) * smoothstep(0.75, 0.2, abs(vQ.x)) * (1.0 - vT) * 0.35; a = min(1.0, a) * (1.0 - vT * 0.7) * vA * 0.6;
        if (a < 0.004) discard; gl_FragColor = vec4(waterCol() * 1.35 * a + beams(vP) * 0.05 * a, a * 0.8);
      }`), 29);
    this.spray = mesh(seeds(quad(), 260), mat(`attribute vec4 seed; uniform float time, spd, wetS; uniform mat4 own; varying vec2 vQ; varying float vA; varying vec3 vP;
      void main(){
        float L = 1.1, a = fract(time / L * (0.8 + 0.4 * seed.w) + seed.x), k = smoothstep(12.0, 55.0, spd) * wetS, gear = seed.y < 0.42 ? -1.0 : seed.y < 0.84 ? 1.0 : 0.0;
        vec3 q = vec3(gear * 3.8 + (seed.z - 0.5) * (0.7 + 3.2 * a), 0.25 + (0.6 + 2.6 * fract(seed.w * 7.3)) * a * (1.25 - 0.6 * a) * (0.5 + 0.5 * k), (gear == 0.0 ? 0.4 : 12.9) + spd * L * a * 0.72);
        float s = 0.30 + 2.1 * a; vec4 mv = viewMatrix * (own * vec4(q, 1.0)); mv.xy += vec2(position.x, position.y * 2.0 - 1.0) * s; vQ = vec2(position.x, position.y * 2.0 - 1.0); vP = q;
        vA = k * 0.26 * smoothstep(0.0, 0.06, a) * (1.0 - a) * (1.0 - a); gl_Position = vA > 0.002 ? projectionMatrix * mv : vec4(2.0, 2.0, 2.0, 1.0);
      }`, `${LIT} varying vec2 vQ; varying float vA; varying vec3 vP; void main(){ float r = dot(vQ, vQ); if (r > 1.0) discard; float a = vA * (1.0 - r) * (1.0 - r); gl_FragColor = vec4(waterCol() * 1.25 * a, a); }`), 28);
  }
  // windNED: the air's velocity; own: { spd (m/s over the ground), onGround }
  update(dt, amt, wind, own) {
    const u = this.u, cam = this.world.camera, on = amt > 0.02; this.fall.visible = on; this.hit.visible = on && U.camPos.value.y < 40; u.amt.value = amt;
    const O = this.world.own; if (O) { u.own.value.copy(O.matrixWorld); u.ownInv.value.copy(O.matrixWorld).invert(); }
    const spd = own?.onGround ? Math.abs(own.spd || 0) : 0, wetS = Math.min(1, U.wet.value * 1.6); this.spray.visible = wetS > 0.1 && spd > 12; u.spd.value = spd; u.wetS.value = wetS;
    if (!on) { this.last.x = 1e9; return; }
    // the drops fall at ~8 m/s and drift with the wind (north-east-down -> x east, z south)
    const v = this._v ??= new THREE.Vector3(); v.set((wind?.[1] || 0) * 0.85, -8.2, -(wind?.[0] || 0) * 0.85); this.drift.addScaledVector(v, dt); for (const k of 'xyz') this.drift[k] = ((this.drift[k] % BIG) + BIG) % BIG;
    // how fast they pass the camera (a jump to another view is no movement)
    const c = U.camPos.value; if (dt > 1e-3) { const m = this._m ??= new THREE.Vector3(); m.copy(c).sub(this.last).divideScalar(dt); if (m.length() < 160) (this.cv ??= new THREE.Vector3()).lerp(m, Math.min(1, dt * 8)); else (this.cv ??= new THREE.Vector3()).set(0, 0, 0); this.last.copy(c); }
    u.rel.value.copy(v).sub(this.cv || v.clone().set(0, 0, 0)); u.pxA.value = (2 * Math.tan((cam.fov * Math.PI) / 360)) / (this.world.viewH || 900);
  }
}
