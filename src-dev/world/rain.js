// Rain in the air and on the ground, all moved in the shaders (three draw calls):
// How many, how thick and how fast follows the rain's rate: a drizzle is a few fine slow drops, a downpour a curtain of fat
// fast ones (median size grows as rate^0.21, fall speed with size).
//  - falling rain: thin streaks in three boxes round the camera (dense close by, thinner further out), each as long as the
//    drop moves in one camera exposure - so they lengthen and lean as you speed up - never thinner than a pixel, just
//    fainter; none inside your own aircraft
//  - splashes: every drop that hits the ground near you throws up a few droplets
//  - tyre spray: each tyre throws up water where it runs through a puddle, and a thin low mist off a merely wet surface
//  - touchdown smoke: burnt rubber where the wheels first meet the runway (on a wet one, less of it: a puff of steam and mist) (yours and the other aircraft's)
import * as THREE from 'three';
import { U } from './shade.js';

const BIG = 56, MID = 28, SMALL = 8;   // m: the three boxes, one inside the other (the drift wraps at the big one: a multiple of the others)
const quad = () => { const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); return g; };
const seeds = (g, n) => { const a = new Float32Array(n * 4); for (let i = 0; i < a.length; i++) a[i] = Math.random(); g.setAttribute('seed', new THREE.InstancedBufferAttribute(a, 4)); g.instanceCount = n; return g; };
// What makes a falling drop visible is light: by day the grey sky, faintly; in the dark ONLY your aircraft's own lamps,
// each in its own colour, and only where their light really falls - the white shafts of the landing, taxi and turn-off
// lights, red round the beacon and the left wingtip, green round the right one, white at every strobe flash. Outside the
// beams there is nothing to see.
const LAMPS = /* glsl */`uniform float olOn, dusk; uniform vec3 olPos[10]; uniform vec3 olCol[10]; uniform vec3 spPos[6]; uniform vec3 spCol[6]; uniform vec3 spDir[6]; uniform vec2 spCone[6];
  vec3 lamps(vec3 p, vec3 eye){ vec3 c = vec3(0.0); if (olOn < 0.5) return c; vec3 v = normalize(eye - p);
    for (int i = 0; i < 6; i++) { vec3 L = p - spPos[i]; float d2 = dot(L, L) + 4.0; vec3 l = L * inversesqrt(d2); float f = smoothstep(spCone[i].y, spCone[i].x, dot(l, spDir[i])); if (f <= 0.0) continue;
      float fw = max(dot(l, v), 0.0); c += spCol[i] * f * f / d2 * (1.1 + 2.2 * fw * fw * fw); }   // drops throw most of the light onwards: brightest looking into the beam
    c *= 0.012; for (int i = 0; i < 10; i++) { vec3 L = p - olPos[i]; float d2 = dot(L, L) + 0.6, k = (i > 4 && i < 8) ? 0.55 : 0.10; c += olCol[i] * k / d2 * exp(-d2 * 0.004); }
    c *= mix(0.05, 1.0, dusk); return c / (1.0 + 0.55 * max(c.r, max(c.g, c.b))); }`;   // strong light keeps its colour instead of burning out to white
const DAY = `uniform vec3 skyCol, ovcCol; uniform float night; uniform vec3 sunCol, sunDir; uniform float cloudSh; vec3 mist(){ return ((sunCol * (0.30 + 0.45 * max(sunDir.y, 0.0)) * smoothstep(-0.02, 0.06, sunDir.y) * cloudSh + skyCol) * 0.80) * (1.0 - night) + vec3(0.004); }
  vec3 dayCol(){ return (skyCol * 0.42 + ovcCol * 0.62) * (1.0 - night); }`;
const OWN = 'uniform mat4 ownInv; bool inOwn(vec3 p, float r){ vec3 q = (ownInv * vec4(p, 1.0)).xyz; return length(q.xy - vec2(0.0, 3.95)) < r && q.z > -5.2 && q.z < 31.0; }';

const NP = 420;   // puffs of tyre smoke in the air at once, at most
const NF = 34000, NH = 7000;   // the most there can be; only as many as it takes are drawn
export class Rain {
  constructor(world) {
    this.world = world; this.group = new THREE.Group(); this.group.name = 'rain'; world.scene.add(this.group); this.drift = new THREE.Vector3(); this.last = new THREE.Vector3(1e9, 0, 0);
    this.u = { time: U.time, camPos: U.camPos, skyCol: U.skyCol, sunCol: U.sunCol, sunDir: U.sunDir, cloudSh: U.cloudSh, fogCol: U.fogCol, ovcCol: U.ovcCol, night: U.night, dusk: U.dusk, olOn: U.olOn, olPos: U.olPos, olCol: U.olCol, spPos: U.spPos, spCol: U.spCol, spDir: U.spDir, spCone: U.spCone,
      amt: { value: 0 }, drift: { value: this.drift }, rel: { value: new THREE.Vector3(0, -9, 0) }, pxA: { value: 0.001 }, ownInv: { value: new THREE.Matrix4() }, own: { value: new THREE.Matrix4() }, spd: { value: 0 }, wetS: { value: 0 }, wnd: { value: new THREE.Vector2() }, fat: { value: 1 }, pool: U.pool };
    const mat = (vs, fs) => new THREE.ShaderMaterial({ uniforms: this.u, transparent: true, depthWrite: false, side: THREE.DoubleSide, premultipliedAlpha: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, vertexShader: vs, fragmentShader: fs });
    const mesh = (g, m, order) => { const o = new THREE.Mesh(g, m); o.frustumCulled = false; o.renderOrder = order; o.visible = false; this.group.add(o); return o; };
    this.fall = mesh(seeds(quad(), NF), mat(`attribute vec4 seed; uniform float amt, pxA, fat; uniform vec3 camPos, drift, rel; varying float vA; varying float vX; varying vec3 vL; varying float vY; ${OWN} ${LAMPS}
      void main(){
        float B = seed.w < 0.30 ? ${SMALL}.0 : seed.w < 0.66 ? ${MID}.0 : ${BIG}.0; vec3 b = mod(seed.xyz * B + drift - camPos, B) - B * 0.5; vec3 base = camPos + b;
        float sp = length(rel); vec3 dir = rel / max(sp, 0.1); float size = (0.6 + 0.8 * fract(seed.w * 37.0)) * fat;
        float len = clamp(sp * 0.021 * (0.8 + 0.4 * size), 0.05, 3.2); vec3 wp = base - dir * len * position.y;
        float d = max(length(b), 0.05), hw = max(0.00085 * size, 0.55 * pxA * d); vec3 side = normalize(cross(dir, wp - camPos)); wp += side * hw * position.x;
        vA = min(1.0, amt * 5.0) * min(1.0, 0.0024 * size / hw) * (1.0 - smoothstep(B * 0.32, B * 0.5, d)) * smoothstep(0.6, 2.4, d) * step(0.0, base.y);
        if (inOwn(base, 2.25)) vA = 0.0;
        vX = position.x; vY = position.y; vL = vA > 0.001 ? lamps(base - dir * len * 0.5, camPos) : vec3(0.0); if (dusk > 0.98 && max(vL.r, max(vL.g, vL.b)) < 0.004) vA = 0.0; gl_Position = vA > 0.001 ? projectionMatrix * viewMatrix * vec4(wp, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
      }`, `${DAY} varying float vA; varying float vX; varying vec3 vL; varying float vY;
      void main(){ float a = vA * (1.0 - vX * vX * 0.8) * smoothstep(0.0, 0.3, vY) * smoothstep(1.0, 0.4, vY), d = a * 0.40 * (1.0 - night); gl_FragColor = vec4(dayCol() * 1.18 * d + vL * a * 0.85, d); }`), 30);
    this.hit = mesh(seeds(quad(), NH), mat(`attribute vec4 seed; uniform float amt, time, pxA, fat; uniform vec3 camPos; varying vec2 vQ; varying float vA; varying float vT; varying vec3 vL; varying float vS; varying float vR; ${OWN} ${LAMPS}
      float h(float x){ return fract(sin(x * 12.9898) * 43758.5453); }
      void main(){
        float T = 0.34 + 0.2 * seed.z, t = time / T + seed.w * 9.0, k = floor(t); vT = (t - k); float B = seed.z < 0.45 ? 14.0 : 44.0;
        vec2 o = vec2(h(seed.x * 57.0 + mod(k, 977.0) * 1.37), h(seed.y * 91.0 + mod(k, 991.0) * 2.11)) * B; vec2 b = mod(o - camPos.xz, B) - B * 0.5; vec3 g = vec3(camPos.x + b.x, 0.012, camPos.z + b.y);
        float s = (0.035 + 0.05 * fract(seed.w * 31.0)) * fat, d = length(g - camPos); vS = s; vR = fract(seed.x * 13.7 + mod(k, 977.0) * 0.618); vec3 r = normalize(cross(vec3(0.0, 1.0, 0.0), camPos - g));
        vec3 wp = g + r * position.x * s + vec3(0.0, position.y * s * 1.5, 0.0);
        vA = min(1.0, amt * 4.0) * step(camPos.y, 40.0) * (1.0 - smoothstep(B * 0.35, B * 0.5, length(b))) * smoothstep(0.5, 1.0, d) * min(1.0, s * 0.12 / (pxA * d));
        if (inOwn(vec3(g.x, 3.95, g.z), 1.9)) vA = 0.0;
        vQ = position.xy; vL = vA > 0.002 ? lamps(g + vec3(0.0, 0.05, 0.0), camPos) : vec3(0.0); if (dusk > 0.98 && max(vL.r, max(vL.g, vL.b)) < 0.004) vA = 0.0; gl_Position = vA > 0.002 ? projectionMatrix * viewMatrix * vec4(wp, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
      }`, `${DAY} varying vec2 vQ; varying float vA; varying float vT; varying vec3 vL; varying float vS; varying float vR;
      void main(){
        float a = 0.0; for (int i = 0; i < 5; i++) { vec2 q = fract(sin(vec2(float(i) * 12.99 + vR * 78.2, float(i) * 39.3 + vR * 41.7)) * 43758.5); float x = (q.x - 0.5) * 1.7 * vT, y = max(0.0, 4.0 * (0.25 + 0.7 * q.y) * vT * (1.0 - vT)), r = 0.022 + 0.035 * q.x * q.y; vec2 d = vQ - vec2(x, y); d.y *= 0.8; a += smoothstep(r * r * 2.0, 0.0, dot(d, d)); }
        a += smoothstep(0.16, 0.0, abs(vQ.y - 0.05)) * smoothstep(0.75, 0.2, abs(vQ.x)) * (1.0 - vT) * 0.35; a = min(1.0, a) * (1.0 - vT * 0.7) * vA * 0.6;
        if (a < 0.004) discard; float d = a * 0.55 * (1.0 - night); gl_FragColor = vec4(dayCol() * 1.2 * d + vL * a * 0.7, d);
      }`), 29);
    // tyre spray: every drop belongs to one tyre and one moment; it exists only if that tyre was running through standing
    // water just then - the same water the ground shader draws (shade.js wetten: level against the pavement's height)
    this.spray = mesh(seeds(quad(), 1900), mat(`attribute vec4 seed; uniform float time, spd, wetS, pool; uniform mat4 own; varying vec2 vQ; varying float vA; varying float vS; varying float vH; varying vec3 vL; uniform vec3 camPos; ${LAMPS}
      float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float n21(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
      float fbm(vec2 p){ float a = 0.5, s = 0.0; for (int k = 0; k < 4; k++) { s += a * n21(p); p = p * 2.03 + 17.1; a *= 0.5; } return s; }
      float deep(vec2 p){ return 0.300 + 0.42 * pool - (fbm(p * 0.085 + 3.0) * 0.60 + fbm(p * 0.40 + 11.0) * 0.28 + n21(p * 1.9) * 0.07 + 0.0125); }
      void main(){
        float T = 1.1 / (0.8 + 0.4 * seed.w), a = fract(time / T + seed.x), age = a * T, gear = seed.y < 0.42 ? -1.0 : seed.y < 0.84 ? 1.0 : 0.0, ty = fract(seed.z * 17.3) < 0.5 ? -1.0 : 1.0;
        vec3 w = vec3(gear * 3.8 + ty * (gear == 0.0 ? 0.25 : 0.46), 0.05, gear == 0.0 ? 0.4 : 12.9), fw = -normalize(own[2].xyz);
        vec2 at = (own * vec4(w, 1.0)).xz - fw.xz * spd * age;   // where the tyre was when it threw this drop up
        float k = smoothstep(5.0, 50.0, spd) * max(smoothstep(0.0, 0.05, deep(at)) * smoothstep(0.0, 0.04, pool), 0.42 * smoothstep(0.12, 0.75, wetS)), out_ = ty * (0.6 + 2.4 * fract(seed.w * 5.1)), up = (1.0 + 3.6 * fract(seed.w * 7.3)) * (0.35 + 0.65 * k);
        vec3 q = vec3(w.x + out_ * age * (0.5 + 0.5 * k) + (seed.z - 0.5) * 0.4, max(0.04, 0.08 + up * age - 3.2 * age * age), w.z + 0.45 + spd * age * 0.72);
        float s = 0.05 + 0.75 * a * (0.5 + seed.w); vec4 mv = viewMatrix * (own * vec4(q, 1.0)); vQ = vec2(position.x, position.y * 2.0 - 1.0);
        vec3 al = (viewMatrix * vec4(-fw + vec3(0.0, 0.25 - 0.35 * a, 0.0), 0.0)).xyz; float sl = length(al.xy); vec2 ad = al.xy / max(sl, 1e-3); mv.xy += ad * vQ.x * s * (1.0 + 2.6 * sl) + vec2(-ad.y, ad.x) * vQ.y * s; /* drawn out along the way it flies */ vH = q.y / (0.05 + 0.3 * s); vS = seed.w; vL = k > 0.0 ? lamps((own * vec4(q, 1.0)).xyz, camPos) : vec3(0.0);
        vA = k * 0.34 * smoothstep(0.0, 0.05, a) * (1.0 - a) * (1.0 - a); gl_Position = vA > 0.002 ? projectionMatrix * mv : vec4(2.0, 2.0, 2.0, 1.0);
      }`, `${DAY} varying vec2 vQ; varying float vA; varying float vS; varying float vH; varying vec3 vL; void main(){ float r = dot(vQ, vQ); if (r > 1.0) discard; float g = 0.5 + 0.5 * sin(vQ.y * (9.0 + 14.0 * vS) + vS * 40.0) * sin(vQ.x * 5.0 + vS * 71.0); float a = vA * (1.0 - r) * (1.0 - r) * (0.55 + 0.9 * g) * smoothstep(0.0, 1.0, vH); gl_FragColor = vec4(mist() * 1.2 * a + vL * a * 0.8, a * mix(1.0, 0.25, night)); }`), 28);
    // touchdown smoke: a tyre meets the ground standing still and scuffs up to speed in a few tenths of a second, burning
    // rubber. The puffs are left where they were made, swell, roll and thin out in the wind
    const g = quad(); this.pf = { n: NP, i: 0, p: new THREE.InstancedBufferAttribute(new Float32Array(NP * 4).fill(-99), 4), v: new THREE.InstancedBufferAttribute(new Float32Array(NP * 4), 4), burn: [] }; g.setAttribute('aP', this.pf.p); g.setAttribute('aV', this.pf.v); g.instanceCount = NP;
    this.smoke = mesh(g, mat(`attribute vec4 aP, aV; uniform float time; uniform vec2 wnd; varying vec2 vQ; varying float vA; varying float vS; varying float vT; varying float vH; varying vec3 vL; uniform vec3 camPos; ${LAMPS}
      void main(){
        float t = time - aP.w, L = 2.6 + 1.6 * aV.w, a = t / L; vec3 w = vec3(aP.x, aP.y, aP.z); float gl = 0.4 * (1.0 - exp(-t / 0.4));
        w.xz += aV.xy * gl + wnd * max(0.0, t - gl) * 0.8; w.y += 0.25 + 0.95 * (1.0 - exp(-t * 1.3)) * (0.5 + aV.w) + 0.10 * t; float s = 0.45 + 2.1 * sqrt(max(t, 0.0)) * (0.7 + 0.6 * aV.w);
        vec4 mv = viewMatrix * vec4(w, 1.0); vQ = vec2(position.x, position.y * 2.0 - 1.0); float r = aV.w * 6.28 + t * (aV.w - 0.5) * 1.4; mv.xy += mat2(cos(r), sin(r), -sin(r), cos(r)) * vQ * s; vH = (w.y - aP.y + (mat2(cos(r), sin(r), -sin(r), cos(r)) * vQ).y * s) / (0.35 + 0.35 * s); vS = aV.w; vT = t; vL = lamps(w, camPos);
        vA = (a > 0.0 && a < 1.0) ? aV.z * smoothstep(0.0, 0.03, t) * (1.0 - a) * (1.0 - a) / (1.0 + 0.45 * t) : 0.0; gl_Position = vA > 0.003 ? projectionMatrix * mv : vec4(2.0, 2.0, 2.0, 1.0);
      }`, `${DAY} varying vec2 vQ; varying float vA; varying float vS; varying float vT; varying float vH; varying vec3 vL;
      float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); } float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
      void main(){ float r = length(vQ); if (r > 1.0) discard; vec2 q = vQ * 2.3 + vS * 40.0; float b = n(q + vT * 0.35) * 0.6 + n(q * 2.3 - vT * 0.3) * 0.4, a = vA * smoothstep(1.0, 0.15, r + (b - 0.5) * 0.9) * (0.45 + b); a = min(a, 0.62) * smoothstep(0.0, 1.0, vH); if (a < 0.003) discard;
        vec3 c = mist() * vec3(0.96, 0.98, 1.02) * (0.78 + 0.34 * b + 0.18 * vQ.y); gl_FragColor = vec4(c * a + vL * a * 0.9, a * mix(1.0, 0.6, night)); }`), 27);
  }
  // burning rubber, frame by frame, while the wheels spin up
  touchdowns(dt, own, wind) {
    const P = this.pf, F = own?.fm, t = U.time.value; this.u.wnd.value.set((wind?.[1] || 0), -(wind?.[0] || 0));
    const dry = Math.max(0.5, 1 - U.wet.value * 0.8), start = (k, spd, src) => { if (spd > 25 && k * dry > 0.05) P.burn.push({ t: 0, dur: 0.10 + 0.30 * Math.min(1, spd / 75), k: k * dry, src }); };
    if (F?.touch && F.touch !== this.lastT) { const T = this.lastT = F.touch; if (performance.now() - T.at < 1500) start(Math.min(1, 0.4 + T.v * 0.45) * (T.i ? 1 : 0.6), own.spd, { leg: T.i }); }
    for (const a of this.world.traffic?.ac || []) { if (a.state !== 'rollout') a.smk = false; else if (!a.smk) { a.smk = true; if (a.alt < 0.2 && a.v > 40) for (const leg of [1, 2]) start(0.8, a.v, { a, leg }); } }
    if (!P.burn.length) { this.smoke.visible = t - (this.lastPuff ?? -99) < 5; return; }
    const M = this.world.own?.matrixWorld, w = this._w ??= new THREE.Vector3();
    for (const b of P.burn) {
      const n = Math.max(1, Math.min(18, Math.round(dt * 300))), L = b.src.leg, x0 = L === 0 ? 0 : L === 1 ? -3.8 : 3.8, z0 = L === 0 ? 0.4 : 12.9; let vx, vz;
      for (let i = 0; i < n; i++) {
        const ty = (i & 1 ? 1 : -1) * (L ? 0.46 : 0.25), back = Math.random() * dt; w.set(x0 + ty, 0, z0 + 0.35);
        if (b.src.a) { const a = b.src.a, h = (a.hdg * Math.PI) / 180, fx = Math.sin(h), fz = -Math.cos(h); vx = fx * a.v; vz = fz * a.v; w.set(a.m[0] + Math.cos(h) * (x0 + ty), 0, -a.m[1] + Math.sin(h) * (x0 + ty)); } else { if (!M) break; w.applyMatrix4(M); vx = F.vel[1]; vz = -F.vel[0]; w.y = own.groundY || 0; }
        const k = P.i = (P.i + 1) % P.n; P.p.setXYZW(k, w.x - vx * back, w.y, w.z - vz * back, t - back); P.v.setXYZW(k, vx * (0.25 + 0.3 * Math.random()), vz * (0.25 + 0.3 * Math.random()), b.k * (0.6 + 0.45 * Math.random()) * (1 - 0.6 * b.t / b.dur), Math.random());
      }
      b.t += dt;
    }
    P.burn = P.burn.filter((b) => b.t < b.dur); P.p.needsUpdate = P.v.needsUpdate = true; this.lastPuff = t; this.smoke.visible = true;
  }
  // windNED: the air's velocity; own: { spd (m/s over the ground), onGround }
  update(dt, amt, wind, own) {
    const u = this.u, cam = this.world.camera, on = amt > 0.02; this.fall.visible = on; this.hit.visible = on && U.camPos.value.y < 40; u.amt.value = amt; { const f = u.fat.value = Math.min(1.65, Math.max(0.55, Math.pow(Math.max(amt, 0.1), 0.52))); this.vt = 8.2 * Math.pow(f, 0.55); this.fall.geometry.instanceCount = Math.min(NF, Math.round(15000 * Math.pow(amt, 0.80))); this.hit.geometry.instanceCount = Math.min(NH, Math.round(2600 * amt)); }
    const O = this.world.own; if (O) { u.own.value.copy(O.matrixWorld); u.ownInv.value.copy(O.matrixWorld).invert(); }
    this.touchdowns(dt, own, wind);
    const spd = own?.onGround ? Math.abs(own.spd || 0) : 0, wetS = Math.min(1, U.wet.value * 1.6); this.spray.visible = (U.pool.value > 0.01 || wetS > 0.12) && spd > 5; u.spd.value = spd; u.wetS.value = wetS;
    if (!on) { this.last.x = 1e9; return; }
    // the drops fall at ~8 m/s and drift with the wind (north-east-down -> x east, z south)
    const v = this._v ??= new THREE.Vector3(); v.set((wind?.[1] || 0) * 0.85, -this.vt, -(wind?.[0] || 0) * 0.85); this.drift.addScaledVector(v, dt); for (const k of 'xyz') this.drift[k] = ((this.drift[k] % BIG) + BIG) % BIG;
    // how fast they pass the camera (a jump to another view is no movement)
    const c = U.camPos.value; if (dt > 1e-3) { const m = this._m ??= new THREE.Vector3(); m.copy(c).sub(this.last).divideScalar(dt); if (m.length() < 160) (this.cv ??= new THREE.Vector3()).lerp(m, Math.min(1, dt * 8)); else (this.cv ??= new THREE.Vector3()).set(0, 0, 0); this.last.copy(c); }
    u.rel.value.copy(v).sub(this.cv || v.clone().set(0, 0, 0)); u.pxA.value = (2 * Math.tan((cam.fov * Math.PI) / 360)) / (this.world.viewH || 900);
  }
}
