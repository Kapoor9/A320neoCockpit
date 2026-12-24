// Windshield wipers and the rain on the cockpit glass.
//  - Two wipers, as on the real aircraft: each turns on a spindle below the lower edge of its windshield, towards the centre, parks
//    flat along the lower edge pointing outboard and sweeps up past the vertical, almost to the centre post. A tapered sprung arm carries a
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
import { Drops, flatPane, DROP_VS, DROP_FS } from './drops.js';

const WS = D.WINDSHIELD, V = (p, s) => new THREE.Vector3(s * p[0], p[1], p[2]);
const PIVOT = [0.40, -0.055], R0 = 0.10, R1 = 0.570;   // the spindle in the pane's own axes (m along / above the lower inner corner), the blade's inner and outer ends
const PARK = -0.012, LOW = 0.045, HIGH = 1.84;   // sweep (rad from the lower edge): worked out to clear the most glass a single arm can on this pane (just over half of it, nearly its full height) without leaving it
const NB = 384, A0 = -0.06, A1 = 1.94;   // the sweep's memory: 384 steps of angle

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
  barG(0.12, 0.25, 0.0145, 0.0105, 0.0205, 0.0245, 0.0065, 0.0048, ARM, 0.45, 8); barG(0.25, 0.347, 0.0105, 0.0095, 0.0245, 0.0205, 0.0048, 0.0045, ARM, 0.45, 5);
  // the washer hose clipped along the arm
  { const c = new THREE.CatmullRomCurve3([[0.0, 0.012, 0.004], [0.05, 0.0135, 0.018], [0.13, 0.0095, 0.0225], [0.20, 0.008, 0.0255], [0.28, 0.0065, 0.0245]].map((p) => new THREE.Vector3(...p))); paint(new THREE.TubeGeometry(c, 26, 0.0021, 7), BLK, 0.6); }
  for (const x of [0.145, 0.20, 0.262]) barG(x - 0.004, x + 0.004, 0.0175, 0.017, 0.0225, 0.0225, 0.0058, 0.0058, BLK, 0.6, 1);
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
export const RAIN_GLASS = { gScene: { value: null }, gSceneOn: { value: 0 }, gRes: { value: new THREE.Vector2(1, 1) }, gWetG: { value: 0 }, gPour: { value: 0 } };
const WATER = /* glsl */`
uniform float gRain, gTime, gFast, gHit, gClock, gRun, gWetG, gPour, gSceneOn, gNight; uniform vec2 gRes, flow; uniform sampler2D gScene, wiped; uniform vec3 gSky, gHz; uniform vec4 pivot; uniform vec2 sweep; uniform float seed;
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
  sitting(p, 0.0085, 0.0004, 0.0011, 0.80, 4.5, tw, seed + 1.0, 1.0 - 1.15 * gFast);   // the finest drops; every bigger one is a body of its own (drops.js)
  // the thin sheet of water over everything, streaked by the rubber just after the blade has passed
  float smear = exp(-tw / 0.22) * gWetG, film = smoothstep(0.15 - 0.10 * gPour, 2.5 - 1.7 * gPour, tw) * gWetG * (1.0 + 0.55 * gPour);   // in a downpour the sheet is thicker, and back almost as soon as the blade has gone by
  vec2 sl = vec2(0.0);
  if (smear > 0.01) { vec2 rd = normalize(vQ - pivot.xy); sl += rd * (vn(vec2(rr * 900.0, 3.0)) - 0.5) * 1.1 * smear; }
  { float n0 = vn(p * 34.0), nx = vn(p * 34.0 + vec2(0.35, 0.0)), ny = vn(p * 34.0 + vec2(0.0, 0.35)); vec2 a = vec2(nx - n0, ny - n0);
    if (gFast > 0.01) { vec2 T = vec2(flow.y, -flow.x), f = vec2(dot(p, T) * 110.0, (dot(p, flow) - gRun) * 7.0); float m0 = vn(f); a = mix(a, T * (vn(f + vec2(0.35, 0.0)) - m0) * 0.8, gFast); }   // at speed the sheet is combed into fine ripples along the wind
    if (gPour > 0.01 && gFast < 0.99) { vec2 f = vec2(p.x * 95.0, (p.y + gTime * 0.42) * 9.0); f.x += (vn(vec2(p.x * 20.0, (p.y + gTime * 0.3) * 6.0)) - 0.5) * 3.0; float m0 = vn(f); a += vec2(vn(f + vec2(0.35, 0.0)) - m0, (vn(f + vec2(0.0, 0.35)) - m0) * 0.4) * 1.7 * gPour * (1.0 - gFast); }   // and it runs down the glass in ropes
    sl += a * (0.9 * film + 1.6 * blade * gWetG); }
  film *= 1.0 - (0.80 - 0.22 * gPour) * gFast;   // the wind keeps the sheet thin: at speed you look through nearly clear glass
  float sheet = clamp(0.36 * film + 0.75 * smear + 0.6 * blade * gWetG, 0.0, 0.85);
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

function lastPass() { const t = new THREE.DataTexture(new Float32Array(NB).fill(-1e4), NB, 1, THREE.RedFormat, THREE.FloatType); t.needsUpdate = true; return t; }
// one pane of rain: `clip` is GLSL for bool visible(vec3) (which part of the mesh is window)
export function rainPane(geometry, { wiped, wiper = false, phys, maps, edges, seed = 0, clip = 'bool visible(vec3 p){ return true; }' }) {
  const m = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
    name: 'rain on glass', transparent: true, depthWrite: false, side: THREE.DoubleSide, premultipliedAlpha: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    uniforms: { ...GLASS_U, ...RAIN_GLASS, wiped: { value: wiped || NONE }, flow: { value: phys.flow }, gFast: phys.fast, gHit: phys.hit, gClock: phys.clock, gRun: phys.run, seed: { value: seed }, pivot: { value: new THREE.Vector4(PIVOT[0], PIVOT[1], R0, wiper ? R1 : 0) }, sweep: { value: new THREE.Vector2(A0, A1) } },
    vertexShader: 'attribute vec2 pq; varying vec2 vQ; varying vec3 vPos; void main(){ vQ = pq; vPos = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying vec3 vPos;\n${clip}\n${WATER}` }));
  m.renderOrder = 11; m.visible = false; m.userData.rainPane = true; m.userData.outsideView = false; m.castShadow = m.receiveShadow = false; PANES.push(m);
  // the drops themselves, on the same glass
  for (const map of maps) { const d = new THREE.Mesh(phys.geo, new THREE.ShaderMaterial({ name: 'drops on glass', transparent: true, depthWrite: false, side: THREE.DoubleSide, premultipliedAlpha: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    uniforms: { ...GLASS_U, ...RAIN_GLASS, ...map, edge: { value: edges || [0, 1, 2, 3].map(() => new THREE.Vector3(0, 0, 1)) } }, vertexShader: DROP_VS,
    fragmentShader: `varying vec2 vQ; varying vec3 vPos; uniform sampler2D gScene; uniform vec2 gRes; uniform vec3 gSky, gHz; uniform float gSceneOn, gNight;\n${clip}\n${DROP_FS}` }));
    d.frustumCulled = false; d.renderOrder = m.renderOrder + 0.5; d.castShadow = d.receiveShadow = false; m.add(d); }
  return m;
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
      const q4 = c.map((v) => { const d = v.clone().sub(A); return [d.dot(U), d.dot(W)]; }), xs = q4.map((v) => v[0]), ys = q4.map((v) => v[1]);
      const phys = new Drops({ box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], g: [-U.y, -W.y], w: [U.z * 0.5, W.z], spread: 0.45, share: 0.80, rake: 1.0, n: 1000 });   // the air climbs the raked pane and spreads outboard
      const edges = q4.map((a, i) => { const b = q4[(i + 1) % 4], e = new THREE.Vector3(a[1] - b[1], b[0] - a[0], 0); e.z = -(e.x * a[0] + e.y * a[1]); return e; });
      const S = { s, phase: 0, on: 0, th: PARK, tex, phys, arms: [], strokes: 0, spd: 0 };
      scene.add(rainPane(g, { wiped: tex, wiper: true, phys: S.phys, maps: [flatPane(A, U, W)], edges, seed: s * 2 + 3 }));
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
    let moved = false; const wetK = Math.min(1, Math.max(rain, GLASS_WET.v - dt / 25)); RAIN_GLASS.gPour.value = Math.min(1, Math.max(0, (rain - 1) / 1.6)); GLASS_WET.v = wetK; RAIN_GLASS.gWetG.value = wetK;
    this.sides.forEach((S, i) => {
      if (S.phys) S.phys.slick = (globalThis.__rainRepel?.[i] ?? 0) > performance.now() / 1000;   // rain repellent: the drops hardly hold on
      const want = pwr ? sel[i] || 0 : 0, two = Math.PI * 2, prev = S.th;
      // OFF: it finishes the stroke and lies down at the bottom; without power it stops where it is
      const goal = want === 2 ? two / 0.92 : want === 1 ? two / 1.45 : pwr && S.phase % two > 1e-3 ? two / 1.45 : 0;
      S.spd += (goal - S.spd) * Math.min(1, dt * 9); if (!want && goal) S.spd = Math.max(S.spd, 2.5); if (!goal) S.spd = 0;
      let ph = S.phase + S.spd * dt; const lap = Math.floor(ph / two) > Math.floor(S.phase / two), half = Math.floor(ph / Math.PI) !== Math.floor(S.phase / Math.PI);
      if (lap && !want) { ph = 0; S.spd = 0; } S.phase = ph % two; if (half) S.strokes++;
      S.on += ((want || S.phase > 1e-3 ? 1 : 0) - S.on) * Math.min(1, dt * 5);
      const c = (1 - Math.cos(S.phase)) / 2; S.blade = null; S.th = (PARK + (LOW - PARK) * S.on) * (1 - c) + HIGH * c; S.rate = (S.th - prev) / Math.max(dt, 1e-3);
      if (Math.abs(S.th - prev) > 1e-6) { moved = true; for (const m of S.arms) m.rotation.z = S.th; S.blade = [PIVOT[0], PIVOT[1], R0, R1, Math.min(prev, S.th), Math.max(prev, S.th)];
        // note the time in every step of angle the rubber has just crossed
        const d = S.tex.image.data, k0 = ((Math.min(prev, S.th) - 0.004 - A0) / (A1 - A0)) * NB, k1 = ((Math.max(prev, S.th) + 0.004 - A0) / (A1 - A0)) * NB, up = S.th > prev;
        for (let k = Math.max(0, Math.floor(k0)); k <= Math.min(NB - 1, Math.ceil(k1)); k++) { const f = Math.min(1, Math.max(0, (k - k0) / Math.max(1e-3, k1 - k0))); d[k] = t - (up ? 1 - f : f) * dt; }
        S.tex.needsUpdate = true; }
    });
    // the water on every pane: the windshields, the side windows, the cabin window
    if (wetK > 0.01) { const d = Math.min(dt, 0.1), cab = !!this.cabOn; this.wetT = (this.wetT || 0) + d;
      const run = (P, blade) => { if (!P) return; if (t - (P.last ?? t) > 2 && this.wetT > 8 && rain > 0.1) P.warm(ias, rain); P.last = t; P.step(d, ias, rain, blade); };   // only the panes you can see
      if (cab) { if (this.cabPhys) { this.cabPhys.w[0] = this.cabPhys.flow.x = this.cabSide || 1; run(this.cabPhys); } } else { for (const S of this.sides) run(S.phys, S.blade); run(this.sidePhys); } }
    const vis = wetK > 0.01; for (const p of PANES) p.visible = vis; if (!vis) this.wetT = 0; this.wet = vis; return moved || vis;
  }
}
const GLASS_WET = { v: 0 };
