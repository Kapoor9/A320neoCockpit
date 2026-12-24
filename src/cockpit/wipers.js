// Windshield wipers and the rain on the cockpit glass.
//  - Two wipers, as on the real aircraft: each turns on a spindle at the lower inner corner of its windshield, parks
//    flat along the lower edge pointing outboard and sweeps up towards the centre post. A tapered sprung arm carries a
//    blade in a clip: a steel bridge over a black rubber lip. The same wiper is built twice, outside the glass of the
//    cockpit you sit in and on the aircraft model you see from outside, and both follow the WIPER selectors.
//  - The water remembers the wipers: for every angle of the sweep we keep the moment the blade last passed, so drops
//    are wiped off exactly where the blade is and land again behind it, over the next second or two.
//  - Every drop is a small lens: it shows the real view outside, bent and upside down, as water on glass does.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { worldMaterial } from '../world/shade.js';
import { GLASS_U } from './glass.js';
import * as D from './dims.js';

const WS = D.WINDSHIELD, V = (p, s) => new THREE.Vector3(s * p[0], p[1], p[2]);
const PIVOT = [0.085, -0.036], R0 = 0.15, R1 = 0.685;   // the spindle in the pane's own axes (m along / above the lower inner corner), the blade's inner and outer ends
const PARK = -0.012, LOW = 0.05, HIGH = 1.075;   // sweep (rad from the lower edge)
const NB = 256, A0 = -0.06, A1 = 1.16;   // the sweep's memory: 256 steps of angle

// the pane's own axes: origin at the lower inner corner, U outboard along the lower edge, N out of the aircraft, W up the glass
export function paneAxes(s) {
  const A = V(WS.innerBottom, s), U = V(WS.outerBottom, s).sub(A).normalize(), up = V(WS.innerTop, s).sub(A);
  const N = new THREE.Vector3().crossVectors(U, up).normalize(); if (N.z > 0) N.negate();
  const W = up.clone().addScaledVector(U, -up.dot(U)).normalize(); return { A, U, W, N };
}

// ------------------------------------------------------------------ the wiper itself (x along the arm, y across, z off the glass)
function wiperGeometry() {
  const parts = [], paint = (g, c, r) => { const n = g.attributes.position.count, a = new Float32Array(n * 4), k = new THREE.Color(c); for (let i = 0; i < n; i++) a.set([k.r, k.g, k.b, r], i * 4);
    g.setAttribute('tint', new THREE.BufferAttribute(a, 4)); g.deleteAttribute('uv'); parts.push(g.index ? g.toNonIndexed() : g); return g; };
  // a bar from x0 to x1: width and height change along it, with a rounded back
  const barG = (x0, x1, w0, w1, z0, z1, h0, h1, c, r, n = 8) => { const sh = [[-0.5, 0], [0.5, 0], [0.5, 0.62], [0.28, 1], [-0.28, 1], [-0.5, 0.62]], P = [], I = [], m = sh.length;
    for (let i = 0; i <= n; i++) { const t = i / n, x = x0 + (x1 - x0) * t, w = w0 + (w1 - w0) * t, h = h0 + (h1 - h0) * t, z = z0 + (z1 - z0) * t; for (const [a, b] of sh) P.push(x, a * w, z + b * h); }
    for (let i = 0; i < n; i++) for (let k = 0; k < m; k++) { const a = i * m + k, b = i * m + (k + 1) % m; I.push(a, a + m, b, b, a + m, b + m); }
    for (let k = 1; k < m - 1; k++) { I.push(0, k, k + 1); const e = n * m; I.push(e, e + k + 1, e + k); }
    for (let i = 0; i < I.length; i += 3) { const t = I[i + 1]; I[i + 1] = I[i + 2]; I[i + 2] = t; }
    let g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(I); g = g.toNonIndexed(); g.computeVertexNormals(); g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2)); return paint(g, c, r); };
  const cyl = (r0, r1, h, x, z, c, r, seg = 20) => { const g = new THREE.CylinderGeometry(r0, r1, h, seg); g.rotateX(Math.PI / 2); g.translate(x, 0, z + h / 2); return paint(g, c, r); };
  const ARM = 0x2b2e31, BLK = 0x131416, STEEL = 0x6a6e72, RUB = 0x08090a;
  // spindle: sealed boot on the skin, splined head, dome nut
  cyl(0.017, 0.023, 0.012, 0, -0.012, BLK, 0.8); cyl(0.0145, 0.0155, 0.032, 0, 0.0, ARM, 0.45); cyl(0.0075, 0.0085, 0.007, 0, 0.032, STEEL, 0.35, 6); cyl(0.004, 0.0065, 0.004, 0, 0.039, STEEL, 0.3, 12);
  // arm: the root clamp, the channel over its tension spring, the long tapered blade of steel, bent down to the clip
  barG(-0.021, 0.036, 0.026, 0.024, 0.008, 0.012, 0.022, 0.018, ARM, 0.45, 4); barG(0.03, 0.125, 0.0205, 0.0175, 0.014, 0.0195, 0.0155, 0.0115, ARM, 0.45, 6);
  { const pin = new THREE.CylinderGeometry(0.0028, 0.0028, 0.026, 10); pin.translate(0.04, 0, 0.021); paint(pin, STEEL, 0.35); }
  barG(0.12, 0.33, 0.0145, 0.0105, 0.0205, 0.0245, 0.0065, 0.0048, ARM, 0.45, 8); barG(0.33, 0.43, 0.0105, 0.0095, 0.0245, 0.0205, 0.0048, 0.0045, ARM, 0.45, 5);
  // the washer hose clipped along the arm
  { const c = new THREE.CatmullRomCurve3([[0.0, 0.012, 0.004], [0.05, 0.0135, 0.018], [0.13, 0.0095, 0.0225], [0.27, 0.008, 0.0255], [0.36, 0.0065, 0.0245]].map((p) => new THREE.Vector3(...p))); paint(new THREE.TubeGeometry(c, 26, 0.0021, 7), BLK, 0.6); }
  for (const x of [0.15, 0.245, 0.335]) barG(x - 0.004, x + 0.004, 0.0175, 0.017, 0.0225, 0.0225, 0.0058, 0.0058, BLK, 0.6, 1);
  // clip and blade: the bridge, two yokes and their claws, the backing strip, the rubber lip on the glass
  const m = (R0 + R1) / 2; barG(m - 0.026, m + 0.026, 0.0125, 0.0125, 0.0145, 0.0145, 0.0115, 0.0115, BLK, 0.55, 3); { const pin = new THREE.CylinderGeometry(0.0023, 0.0023, 0.0165, 10); pin.translate(m, 0, 0.0205); paint(pin, STEEL, 0.3); }
  barG(m, m + 0.135, 0.0085, 0.0062, 0.0155, 0.0108, 0.0066, 0.0045, BLK, 0.5, 6); barG(m, m - 0.135, 0.0085, 0.0062, 0.0155, 0.0108, 0.0066, 0.0045, BLK, 0.5, 6);
  for (const s of [-1, 1]) { const c = m + s * 0.135; barG(c, c + 0.095, 0.0068, 0.0052, 0.0098, 0.0072, 0.0052, 0.0036, BLK, 0.5, 4); barG(c, c - 0.075, 0.0068, 0.0052, 0.0098, 0.0072, 0.0052, 0.0036, BLK, 0.5, 4);
    for (const x of [c + 0.093, c - 0.073]) barG(x - 0.004, x + 0.004, 0.0085, 0.0085, 0.0048, 0.0048, 0.0052, 0.0052, BLK, 0.5, 1); }
  barG(R0, R1, 0.0062, 0.0062, 0.0055, 0.0055, 0.0024, 0.0024, STEEL, 0.4, 4); barG(R0 - 0.004, R1 + 0.004, 0.0078, 0.0078, 0.0036, 0.0036, 0.0028, 0.0028, RUB, 0.75, 4); barG(R0 - 0.004, R1 + 0.004, 0.0022, 0.0022, 0.0002, 0.0002, 0.0042, 0.0042, RUB, 0.75, 4);
  const g = mergeGeometries(parts.map((p) => { for (const k of Object.keys(p.attributes)) if (!['position', 'normal', 'tint'].includes(k)) p.deleteAttribute(k); return p; }), false);
  { const T = g.attributes.tint, n = T.count, c = new Float32Array(n * 3), r = new Float32Array(n); for (let i = 0; i < n; i++) { c.set([T.getX(i), T.getY(i), T.getZ(i)], i * 3); r[i] = T.getW(i); }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3)); g.setAttribute('gr', new THREE.BufferAttribute(r, 1)); g.deleteAttribute('tint'); }
  g.computeBoundingSphere(); return g;
}

// ------------------------------------------------------------------ the rain on the glass
export const RAIN_GLASS = { gScene: { value: null }, gSceneOn: { value: 0 }, gRes: { value: new THREE.Vector2(1, 1) }, gWetG: { value: 0 } };
const WATER = /* glsl */`
uniform float gRain, gTime, gFast, gHit, gClock, gWetG, gSceneOn, gNight; uniform vec4 c0, c1, c2; uniform vec2 gRes, flow; uniform sampler2D gScene, wiped; uniform vec3 gSky, gHz; uniform vec4 pivot; uniform vec2 sweep; uniform float seed;
varying vec2 vQ;
float h1(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec3 h3(vec2 p){ vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yxz + 33.33); return fract((q.xxy + q.yzz) * q.zyx); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h1(i), h1(i + vec2(1, 0)), f.x), mix(h1(i + vec2(0, 1)), h1(i + vec2(1, 1)), f.x), f.y); }
vec3 W;   // the water at this pixel: slope of its surface (xy, -1..1 to the rim) and how much of the pixel it covers (z)
float px;
void bead(vec2 d, float r){ float q = length(d) / r; if (q > 1.3) return; float e = px / r, m = 1.0 - smoothstep(1.0 - e, 1.0 + e, q); m *= min(1.0, r / (px * 0.7)); if (m > W.z) W = vec3(d / r, m); }
// drops that landed and sit there: each cell gets a new one every few seconds, at a new place and size
void sitting(vec2 p, float s, float rMin, float rMax, float dens, float life, float tw, float sd, float held){   // held: the share the wind has not torn loose yet
  if (held < 0.02) return;
  vec2 c = floor(p / s); vec3 a = h3(c + sd); float T = life * (0.6 + 0.8 * a.x), tt = gClock / T + a.y * 17.0, k = floor(tt), age = (tt - k) * T / gHit;
  if (age > tw) return;   // it lay here when the blade came by
  vec3 b = h3(c * 1.7 + vec2(k * 3.1, k * 1.3) + sd + 5.0); if (b.z > dens * gWetG) return; if (h1(c + sd * 1.7) > held && age > 0.05) return;   // torn loose: it lands, and is gone downstream
  float r = mix(rMin, rMax, a.z * a.z) * smoothstep(0.0, 0.05, age) * (1.0 - smoothstep(0.9, 1.0, age / T)) ; if (r < 1e-5) return;
  vec2 o = (0.5 + (b.xy - 0.5) * max(0.0, 1.0 - 2.4 * rMax / s)) * s, d = p - c * s - o;
  float ang = atan(d.y, d.x); r *= 1.0 + 0.10 * sin(ang * 2.0 + a.x * 6.3) + 0.06 * sin(ang * 3.0 + a.y * 6.3);   // never a perfect circle
  { float k = dot(d, flow); d -= flow * k * 0.35 * gFast * (k < 0.0 ? 1.0 : 0.3); }   // the wind leans on it: a bulge ahead, a tail behind
  bead(d, r);
}
// drops on the move, one size class at a time. cls: x the direction's angle on the glass, y how far they have run (m),
// z their speed now (m/s), w how much of this class has broken loose (0..1) - worked out by the force balance on the CPU
// (dropPhysics below). Each keeps its lane and weaves a little; it leaves a wet track that beads up, and gathers what it meets
void running(vec2 p, vec4 cls, float w, float L, float r0, float dens, float tw, float sd){
  if (cls.w < 0.02) return;
  vec2 fl = vec2(cos(cls.x), sin(cls.x)), T = vec2(fl.y, -fl.x), q = vec2(dot(p, T), dot(p, fl)); float ci = floor(q.x / w), a = h1(vec2(ci, sd)), sp = 0.62 + 0.76 * a, fast = smoothstep(0.15, 1.2, cls.z);
  float run = cls.y * sp + a * 7.0, st = run + 0.030 * sin(run * 9.0 + a * 40.0) * (1.0 - fast);   // stick and slip while it creeps
  float len = L, y = q.y - st, cj = floor(y / len); vec3 b = h3(vec2(ci * 1.3 + sd, cj)); if (b.z > min(0.96, dens * (1.0 + 0.6 * fast)) * cls.w * gWetG) return;
  float fy = y - cj * len, head = len * (0.62 + 0.3 * b.x), r = r0 * mix(0.78, 1.22, b.y);
  float weave = mix(0.32, 0.07, fast), wx = (ci + 0.5 + (b.x - 0.5) * 0.4) * w + (sin(q.y * 23.0 + a * 30.0) * 0.35 + sin(q.y * 61.0 + b.y * 9.0) * 0.12) * w * weave;
  float dx = q.x - wx, back = head - fy, speed = max(cls.z * sp, 0.004); if (tw < 0.12) return;
  if (back > 0.0 && back / speed < tw) {   // the track behind it, as long as the blade has not been by since
    float f = 1.0 - back / head, tr = r * (0.5 * f + 0.10) * mix(1.0, 0.95, fast), m = (1.0 - smoothstep(tr - px, tr + px, abs(dx))) * mix(0.55, 0.85, fast) * sqrt(f) * min(1.0, tr / px);
    if (m > W.z) W = vec3(T * (dx / tr) * 0.55, m);
    float bs = 0.0105 * (1.0 + 1.5 * fast), by = floor(q.y / bs); vec3 e = h3(vec2(by, ci + sd * 3.0)); vec2 bd = vec2(dx - (e.x - 0.5) * r * 0.9, q.y - (by + 0.5) * bs);
    if (e.z < (0.7 * f + 0.1) * (1.0 - 0.6 * fast)) bead(T * bd.x + fl * bd.y, r * mix(0.24, 0.5, e.y));
  }
  if (head / speed > tw * 6.0 && tw < 0.6) return;
  float dy = fy - head; dy *= dy < 0.0 ? mix(0.6, 0.30, fast) : mix(1.0, 0.85, fast);   // a blunt front, a tail drawn out by the wind
  bead(T * dx + fl * dy, r * mix(1.0, 0.82, fast));
}
void main(){
  if (!visible(vPos)) discard;
  vec2 p = vQ + seed * 3.7, gx = dFdx(vQ), gy = dFdy(vQ); float det = gx.x * gy.y - gx.y * gy.x; px = sqrt(max(abs(det), 1e-12));
  // when did the blade last pass here?
  float tw = 1e4, blade = 0.0, rr = 0.0;
  if (pivot.w > 0.0) { vec2 d = vQ - pivot.xy; rr = length(d); float an = atan(d.y, d.x), k = (an - sweep.x) / (sweep.y - sweep.x);
    float in01 = smoothstep(pivot.z - 0.002, pivot.z + 0.002, rr) * (1.0 - smoothstep(pivot.w - 0.002, pivot.w + 0.002, rr)); if (k > 0.0 && k < 1.0 && in01 > 0.5) tw = max(0.0, gTime - texture2D(wiped, vec2(k, 0.5)).r);
    // the ridge of water the blade pushes to the ends of its sweep and past its tip
    blade = exp(-abs(rr - pivot.w - 0.006) / 0.005) * smoothstep(-0.05, 0.1, k) * (1.0 - smoothstep(0.95, 1.1, k)); }
  W = vec3(0.0);
  sitting(p, 0.0085, 0.0005, 0.0014, 0.85, 3.2, tw, seed + 1.0, 1.0 - 0.80 * c0.w);
  sitting(p + 0.31, 0.0170, 0.0014, 0.0032, 0.62, 5.0, tw, seed + 2.0, 1.0 - c1.w);
  sitting(p + 0.77, 0.0400, 0.0032, 0.0070, 0.42, 7.0, tw, seed + 3.0, 1.0 - c2.w);
  running(p, c2, 0.036, 0.36, 0.0042, 0.60, tw, seed + 4.0); running(p + 0.013, c1, 0.021, 0.27, 0.0025, 0.62, tw, seed + 9.0); running(p + 0.029, c0, 0.0115, 0.17, 0.0012, 0.55, tw, seed + 14.0);
  // the thin sheet of water over everything, streaked by the rubber just after the blade has passed
  float smear = exp(-tw / 0.22) * gWetG, film = smoothstep(0.15, 2.5, tw) * gWetG;
  vec2 sl = vec2(0.0);
  if (smear > 0.01) { vec2 rd = normalize(vQ - pivot.xy); sl += rd * (vn(vec2(rr * 900.0, 3.0)) - 0.5) * 1.1 * smear; }
  { vec2 f = p * mix(34.0, 26.0, gFast); f -= flow * dot(f, flow) * 0.72 * gFast; f -= flow * c1.y * 14.0; float n0 = vn(f), ny = vn(f + vec2(0.0, 0.35)), nx = vn(f + vec2(0.35, 0.0)); sl += vec2(nx - n0, ny - n0) * (0.9 * film + 1.6 * blade * gWetG); }
  float sheet = clamp(0.42 * film + 0.75 * smear + 0.6 * blade * gWetG, 0.0, 0.85);
  // a direction on the glass -> a direction on the screen
  vec2 s = W.xy; float S = 1.0 / px; mat2 inv = mat2(gy.y, -gx.y, -gy.x, gx.x) / (abs(det) < 1e-12 ? 1e-12 : det) * px;
  vec2 dS = inv * s, dF = inv * sl; float len = length(s); vec2 uv = gl_FragCoord.xy / gRes, asp = vec2(gRes.y / gRes.x, 1.0);
  vec3 cd, cf;
  if (gSceneOn > 0.5) {
    vec2 o = -dS * (0.10 + 0.20 * len * len) * asp;   // the drop's lens turns the view over, bending more towards its rim
    cd = textureLod(gScene, clamp(uv + o, 0.002, 0.998), 1.0).rgb; cf = textureLod(gScene, clamp(uv + dF * 0.03 * asp, 0.002, 0.998), 1.4 * film + 0.4).rgb;
  } else { cd = mix(gSky * 0.9 + gHz * 0.3, gHz * 0.3, smoothstep(-0.7, 0.7, dS.y)); cf = gHz * 0.8; }
  vec3 amb = (gSky * 0.5 + gHz * 0.5) * (1.0 - 0.96 * gNight);
  cd *= 1.0 - 0.72 * smoothstep(0.62, 1.0, len);   // light leaving through the rim never reaches the eye: the dark edge
  cd += amb * 0.55 * smoothstep(0.30, 0.0, length(dS - vec2(-0.22, 0.48)));   // the sky's small highlight
  float a = mix(sheet, 1.0, W.z); vec3 col = mix(cf * sheet, cd, W.z);
  gl_FragColor = vec4(col, a);
}`;

// What a drop on the glass does. For each size (radius 0.9, 2.2, 3.8 mm) the forces along the pane are added up:
//  - its weight along the glass, rho V g
//  - the drag of the air on it, 1/2 rho_a v^2 Cd A, with v the speed close to the glass (the raked windshield sees the
//    stream almost whole, a cabin window sits in the fuselage's thick, slow boundary layer)
//  - the grip of its edge on the glass, 2 r sigma (cos receding - cos advancing): until the pull beats it, the drop stays
// What is left over drives it against the friction in the thin layer under it, and sets its speed and direction. So when
// you are parked only the heavy drops run down; at 20-30 kt the wind holds them up and they hang almost still; from
// ~50 kt they climb and stream back, the finest last of all, and by rotation they shoot off the glass at metres a second.
const SIZE = [0.0009, 0.0022, 0.0038];
class DropPhysics {
  constructor(gx, gy, wx, wy, share, rake) {   // gravity and wind directions in the pane's axes (length: how much of each lies along it); share: air speed at the drop / true; rake: how squarely the pane meets the rain
    this.g = [gx, gy]; this.w = [wx, wy]; this.share = share; this.rake = rake; this.dir = new THREE.Vector2(gx, gy).normalize(); this.fast = { value: 0 }; this.hit = { value: 1 }; this.clock = { value: 0 }; this.c = SIZE.map(() => new THREE.Vector4(Math.atan2(gy, gx), 0, 0, 0)); this.v = SIZE.map(() => [0, 0]);
  }
  step(dt, V) {
    const q = 0.5 * 1.22 * (V * this.share) ** 2; let S = [0, 0];
    SIZE.forEach((r, i) => {
      const W = 1000 * 9.81 * (2 / 3) * Math.PI * r ** 3, D = q * 0.35 * 0.5 * Math.PI * r * r, fx = this.g[0] * W + this.w[0] * D, fy = this.g[1] * W + this.w[1] * D, F = Math.hypot(fx, fy) || 1e-12, grip = 2 * r * 0.072 * 0.45;
      const free = Math.min(1, Math.max(0, (F / grip - 0.75) / 0.9)), over = Math.max(0, F - grip * 0.8), sp = Math.min(3.6, over / (1.0e-3 * r * 620)), c = this.c[i], v = this.v[i], k = Math.min(1, dt / 0.25);   // (0.25 s: they gather way)
      v[0] += ((fx / F) * sp - v[0]) * k; v[1] += ((fy / F) * sp - v[1]) * k; const s = Math.hypot(v[0], v[1]);
      if (s > 1e-3) { const A = Math.atan2(v[1], v[0]); let d = A - c.x; d = Math.atan2(Math.sin(d), Math.cos(d)); c.x += d * Math.min(1, dt / 0.5); }
      c.z = s; c.y = (c.y + s * dt) % 600; c.w += (free - c.w) * Math.min(1, dt / 0.6); S[0] += fx / grip; S[1] += fy / grip;
    });
    const n = Math.hypot(S[0], S[1]) || 1; this.dir.set(S[0] / n, S[1] / n); this.fast.value = this.c[1].w * Math.min(1, this.c[1].z / 0.8); this.hit.value = 1 + this.rake * Math.min(3, V / 22); this.clock.value = (this.clock.value + dt * this.hit.value) % 20000;   // you fly into the rain: more drops a second on a raked pane
  }
}
export { DropPhysics };
function lastPass() { const t = new THREE.DataTexture(new Float32Array(NB).fill(-1e4), NB, 1, THREE.RedFormat, THREE.FloatType); t.needsUpdate = true; return t; }
// one pane of rain: `clip` is GLSL for bool visible(vec3) (which part of the mesh is window)
export function rainPane(geometry, { wiped, wiper = false, phys, seed = 0, clip = 'bool visible(vec3 p){ return true; }' }) {
  const m = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
    name: 'rain on glass', transparent: true, depthWrite: false, side: THREE.DoubleSide, premultipliedAlpha: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    uniforms: { ...GLASS_U, ...RAIN_GLASS, wiped: { value: wiped || NONE }, flow: { value: phys.dir }, gFast: phys.fast, gHit: phys.hit, gClock: phys.clock, c0: { value: phys.c[0] }, c1: { value: phys.c[1] }, c2: { value: phys.c[2] }, seed: { value: seed }, pivot: { value: new THREE.Vector4(PIVOT[0], PIVOT[1], R0, wiper ? R1 : 0) }, sweep: { value: new THREE.Vector2(A0, A1) } },
    vertexShader: 'attribute vec2 pq; varying vec2 vQ; varying vec3 vPos; void main(){ vQ = pq; vPos = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying vec3 vPos;\n${clip}\n${WATER}` }));
  m.renderOrder = 11; m.visible = false; m.userData.rainPane = true; m.userData.outsideView = false; m.castShadow = m.receiveShadow = false; PANES.push(m); return m;
}
export const PANES = []; const NONE = lastPass();

// ------------------------------------------------------------------ both wipers and both windshields
export class Wipers {
  constructor(scene) {
    this.geo = wiperGeometry(); this.sides = [];
    this.inside = new THREE.Group(); this.inside.name = 'wipers'; scene.add(this.inside);
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.15, envMapIntensity: 0.5, transparent: true });   // 'transparent' only to be drawn after the water film (which shows the view without the wiper)
    for (const s of [-1, 1]) {
      const { A, U, W, N } = paneAxes(s), tex = lastPass();
      // the pane's outer face
      const c = [WS.innerBottom, WS.outerBottom, WS.outerTop, WS.innerTop].map((p) => V(p, s)), g = new THREE.BufferGeometry().setFromPoints([0, 1, 2, 0, 2, 3].map((i) => c[i]));
      g.setAttribute('pq', new THREE.Float32BufferAttribute([0, 1, 2, 0, 2, 3].flatMap((i) => { const d = c[i].clone().sub(A); return [d.dot(U), d.dot(W)]; }), 2));
const phys = new DropPhysics(-U.y, -W.y, U.z * 0.75, W.z, 0.80, 1.0);   // the air climbs the raked pane and spreads outboard
      const S = { s, phase: 0, on: 0, th: PARK, tex, phys, arms: [], strokes: 0, spd: 0 };
      scene.add(rainPane(g, { wiped: tex, wiper: true, phys: S.phys, seed: s * 2 + 3 }));
      // a frame on the glass at the spindle: x outboard, y up the glass, z outwards (the captain's side is its mirror image)
      S.frame = new THREE.Matrix4().makeBasis(U, W, N).setPosition(A.clone().addScaledVector(U, PIVOT[0]).addScaledVector(W, PIVOT[1]).addScaledVector(N, 0.002));
      this.arm(this.inside, S, mat); this.sides.push(S);
    }
  }
  arm(parent, S, mat, setup) {
    const f = new THREE.Group(); f.matrixAutoUpdate = false; f.matrix.copy(S.frame); f.matrixWorldNeedsUpdate = true;
    // (the first officer's frame is a mirror image of the captain's: three.js turns the triangles round by itself)
    const m = new THREE.Mesh(this.geo, mat); m.frustumCulled = false; m.renderOrder = 12; m.rotation.z = S.th; m.castShadow = false; m.receiveShadow = false; f.add(m); parent.add(f); S.arms.push(m); setup?.(m); return m;
  }
  // the same pair on the aircraft model, seen from outside
  addOutside(world) {
    const m = worldMaterial({ name: 'wipers', attributes: 'attribute vec3 color; attribute float gr;', varyings: 'varying vec3 vC; varying float vG;', vert: 'vC = color; vG = gr;', side: THREE.DoubleSide,
      frag: 'alb = vC; rough = vG; { vec3 vv = normalize(camPos - vW); float nv = max(dot(nrm, vv), 0.0); emis += skyCol * (0.03 + 0.35 * pow(1.0 - nv, 4.0)) * (1.0 - rough) * (1.0 - night); }' });
    const g = new THREE.Group(); g.name = 'wipers'; g.position.set(0, 3.81, -3.48); world.own.add(g); this.outside = g;
    for (const S of this.sides) this.arm(g, S, m, (o) => { o.layers.set(1); if (world.ownShown) o.layers.enable(0); });
  }
  // sel: [captain, first officer] 0 off / 1 slow / 2 fast; pwr: electrical power; t: seconds, the glass's clock
  step(dt, t, sel, pwr, rain, ias) {
    let moved = false; const wetK = Math.max(rain, GLASS_WET.v - dt / 25); GLASS_WET.v = wetK; RAIN_GLASS.gWetG.value = wetK;
    this.sides.forEach((S, i) => {
      const want = pwr ? sel[i] || 0 : 0, two = Math.PI * 2, prev = S.th;
      // OFF: it finishes the stroke and lies down at the bottom; without power it stops where it is
      const goal = want === 2 ? two / 0.92 : want === 1 ? two / 1.45 : pwr && S.phase % two > 1e-3 ? two / 1.45 : 0;
      S.spd += (goal - S.spd) * Math.min(1, dt * 9); if (!want && goal) S.spd = Math.max(S.spd, 2.5); if (!goal) S.spd = 0;
      let ph = S.phase + S.spd * dt; const lap = Math.floor(ph / two) > Math.floor(S.phase / two), half = Math.floor(ph / Math.PI) !== Math.floor(S.phase / Math.PI);
      if (lap && !want) { ph = 0; S.spd = 0; } S.phase = ph % two; if (half) S.strokes++;
      S.on += ((want || S.phase > 1e-3 ? 1 : 0) - S.on) * Math.min(1, dt * 5);
      const c = (1 - Math.cos(S.phase)) / 2; S.th = (PARK + (LOW - PARK) * S.on) * (1 - c) + HIGH * c; S.rate = (S.th - prev) / Math.max(dt, 1e-3);
      if (Math.abs(S.th - prev) > 1e-6) { moved = true; for (const m of S.arms) m.rotation.z = S.th;
        // note the time in every step of angle the rubber has just crossed
        const d = S.tex.image.data, k0 = ((Math.min(prev, S.th) - 0.004 - A0) / (A1 - A0)) * NB, k1 = ((Math.max(prev, S.th) + 0.004 - A0) / (A1 - A0)) * NB, up = S.th > prev;
        for (let k = Math.max(0, Math.floor(k0)); k <= Math.min(NB - 1, Math.ceil(k1)); k++) { const f = Math.min(1, Math.max(0, (k - k0) / Math.max(1e-3, k1 - k0))); d[k] = t - (up ? 1 - f : f) * dt; }
        S.tex.needsUpdate = true; }
    });
    // the water on every pane: the windshields, the side windows, the cabin window
    if (wetK > 0.01) { for (const S of this.sides) S.phys.step(dt, ias); this.sidePhys?.step(dt, ias); if (this.cabPhys) { this.cabPhys.w[0] = this.cabSide || 1; this.cabPhys.step(dt, ias); } }
    const vis = wetK > 0.01; for (const p of PANES) p.visible = vis; this.wet = vis; return moved || vis;
  }
}
const GLASS_WET = { v: 0 };
