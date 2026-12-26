// The undercover car's hidden lights. Red (driver's side) and blue (passenger's side) lightheads (small smoked LED modules) you
// only notice when they fire: behind both windscreens, in the grille and on the faces of the door mirrors. And the airport's
// amber light bar: switched off, it lifts off the roof, a hatch opens under it, it sinks in and the hatch closes over it.
import * as THREE from 'three';
import { worldMaterial, U } from './shade.js';

export const POL = { a: { value: 0 }, b: { value: 0 }, cab: { value: new THREE.Vector3() } }, AMB = { a: { value: 0 }, b: { value: 0 } };
const roofY = (x) => 1.546 - 0.116 * x * x;   // the roof skin, as measured on the model
const black = (name) => worldMaterial({ name: 'car-in-' + name, defines: { NO_OWNLIGHT: 1 }, frag: 'alb = vec3(0.012); rough = 0.5; ao = 0.6;', side: THREE.DoubleSide });
// a row of n LEDs, each in its own cup behind clear glass: dark when off; when it fires every chip is a hard white-hot
// point in its colour, thrown forward by the cup
const led = (n, col, on, asp) => worldMaterial({ name: 'car-led', varyings: 'varying vec2 vUv;', vert: 'vUv = uv;', uniforms: { on, col: { value: new THREE.Color(...col) } }, decl: 'uniform float on; uniform vec3 col;', defines: { NO_OWNLIGHT: 1 }, frag: `
  vec2 g = vec2(fract(vUv.x * ${n.toFixed(1)}) - 0.5, (vUv.y - 0.5) * ${asp.toFixed(3)}); float d = length(g), px = fwidth(vUv.x) * ${n.toFixed(1)}, near = 1.0 - smoothstep(0.25, 0.9, px), face = max(dot(nrm, normalize(camPos - vW)), 0.0);
  float chip = exp(-d * d * 60.0), cup = 1.0 - smoothstep(0.40, 0.47, d); alb = mix(vec3(0.02), vec3(0.16) + col * 0.05, cup * (1.0 - 0.6 * d)); rough = 0.12;
  emis += on * (0.25 + 0.75 * face) * mix(col * 16.0, col * (cup * 9.0 + 1.2) + (col * 0.5 + 0.5) * chip * 42.0, near);` });

export class CarLights {
  constructor(body, K = { POL, AMB }) {
    const { POL, AMB } = (this.K = K);
    this.police = false; this.bar = false; this.q = 0; this.t = 0; this.fr = this.fb = 0;
    const R = [1, 0.02, 0.015], B = [0.02, 0.10, 1], mBox = black('box');
    const unit = (w, h, n, col, on, x, y, z, ry, dep = 0.022) => { const g = new THREE.Group(), box = new THREE.Mesh(new THREE.BoxGeometry(w + 0.012, h + 0.012, dep), mBox), f = new THREE.Mesh(new THREE.PlaneGeometry(w, h), led(n, col, on, n * h / w)); box.position.z = -dep / 2 - 0.0015; g.add(box, f); g.position.set(x, y, z); g.rotation.y = ry; body.add(g); return g; };
    for (const [s, c, on, low] of [[1, R, POL.a, POL.b], [-1, B, POL.b, POL.a]]) {   // grille and mirrors fire against the windscreens
      unit(0.128, 0.036, 6, c, on, s * 0.300, 1.376, 0.478, s * 0.22);                     // single six-LED heads, as unmarked cars have: high behind the windscreen,
      unit(0.128, 0.036, 6, c, on, s * 0.360, 1.290, -1.655, Math.PI - s * 0.20);          // behind the rear window,
      unit(0.128, 0.036, 6, c, low, s * 0.300, 0.682, 2.273, s * 0.04, 0.014);               // on the black grille panel
      unit(0.084, 0.024, 4, c, low, s * 0.985, 1.062, 0.760, s * 0.52, 0.012);              // on the face of the door mirror
    }
    // the light bar: a slim base, a clear amber lens with eight modules facing forward and eight aft
    const W = 0.88, H = 0.046, Dp = 0.15, bar = (this.barG = new THREE.Group()); const base = new THREE.Mesh(new THREE.BoxGeometry(W, 0.014, Dp), mBox); base.position.y = 0.007; bar.add(base);
    for (const f of [1, -1]) for (let i = 0; i < 8; i++) { const m = new THREE.Mesh(new THREE.PlaneGeometry(W / 8 - 0.008, H - 0.018), led(3, [1, 0.30, 0.01], (i >> 1) & 1 ? AMB.a : AMB.b, 3 * (H - 0.018) / (W / 8 - 0.008))); m.position.set((i - 3.5) * W / 8, 0.014 + (H - 0.014) / 2, f * (Dp / 2 - 0.012)); m.rotation.y = f > 0 ? 0 : Math.PI; bar.add(m); }
    const lens = new THREE.Mesh(new THREE.BoxGeometry(W, H - 0.014, Dp - 0.008), worldMaterial({ name: 'car-lens', transparent: true, defines: { NO_OWNLIGHT: 1 }, uniforms: { a: AMB.a, b: AMB.b }, decl: 'uniform float a, b;', frag: 'vec3 vv = normalize(camPos - vW); float fr = 0.04 + 0.96 * pow(1.0 - max(dot(nrm, vv), 0.0), 5.0); alb = vec3(0.55, 0.17, 0.01); rough = 0.08; emis += skyRad(reflect(-vv, nrm)) * fr * (1.0 - 0.9 * night); emis += vec3(1.0, 0.30, 0.01) * (a + b) * 0.55; alpha = 0.42 + fr * 0.4;' })); lens.material.depthWrite = false; lens.position.y = 0.014 + (H - 0.014) / 2; lens.renderOrder = 23; bar.add(lens); bar.position.set(0, 0, -0.5); bar.visible = false; body.add(bar);
    // the hatch: the dark opening, following the curve of the roof
    { const P = [], n = 16, w = 0.47, d = 0.092; for (let i = 0; i < n; i++) { const a = -w + 2 * w * i / n, b = -w + 2 * w * (i + 1) / n, y = (x) => roofY(x) + 0.0028; P.push(a, y(a), d, b, y(b), d, b, y(b), -d, a, y(a), d, b, y(b), -d, a, y(a), -d); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.computeVertexNormals(); this.hatch = new THREE.Mesh(g, worldMaterial({ name: 'car-in-hatch', defines: { NO_OWNLIGHT: 1 }, frag: 'alb = vec3(0.004); ao = 0.2; rough = 0.9;', side: THREE.DoubleSide, polygonOffset: 2 })); this.hatch.position.z = -0.5; this.hatch.visible = false; body.add(this.hatch); }
  }
  step(dt) {
    const { POL, AMB } = this.K; this.t += dt; const T = this.t;
    // the left-right split of a New York patrol car: one side fires a rapid burst of four, then the other, without a pause
    const HALF = 0.30, c = (T % (HALF * 2)) / HALF, ph = (c % 1) * HALF, on = this.police && ph < 0.27 && ph % 0.07 < 0.042, k = 1 - Math.exp(-dt / 0.010), fade = (v, x) => (x ? 1 : Math.max(0, v * (1 - k) - 0.002));
    this.fr = on && c < 1 ? 1 : 0; this.fb = on && c >= 1 ? 1 : 0;   // LEDs: hard on, hard off, never both sides at once
    POL.a.value = this.fr; POL.b.value = this.fb; POL.cab.value.set(this.fr + this.fb * 0.04, (this.fr + this.fb) * 0.04, this.fb);
    // the bar. q: 0 packed away .. 1 up and running (about two seconds each way)
    const go = this.bar ? 1 : 0; this.q += Math.max(-dt / 2, Math.min(dt / 2, go - this.q)); const q = this.q, e = (a, b) => { const u = Math.max(0, Math.min(1, (q - a) / (b - a))); return u * u * (3 - 2 * u); };
    const LIFT = 0.055, LOW = -0.078, y = q > 0.75 ? LIFT * (1 - e(0.78, 1)) : LOW + (LIFT - LOW) * e(0.2, 0.75);   // closing: it pops up off the roof, then goes down through the hatch
    this.barG.position.y = roofY(0) + 0.004 + y; this.barG.visible = q > 0.2; this.hatch.visible = q > 0.01 && q < 0.95; this.hatch.scale.z = Math.max(0.001, e(0.0, 0.2) * (1 - e(0.76, 0.93)));
    const f = q > 0.985 ? T % 0.9 : 9, A = f < 0.07 || (f > 0.14 && f < 0.21) || (f > 0.28 && f < 0.35), Bb = (f > 0.45 && f < 0.52) || (f > 0.59 && f < 0.66) || (f > 0.73 && f < 0.80); AMB.a.value = fade(AMB.a.value, A); AMB.b.value = fade(AMB.b.value, Bb);
  }
  // what they throw on the ground and everything round the car: two of the lamp places in ownLights.js
  light(M) {
    const am = (AMB.a.value + AMB.b.value) * 15, r = this.fb, b = this.fr, k = 20, side = r >= b ? 1 : -1; if (am + r + b < 0.01) return false;
    U.olPos.value[8].set(side * 0.55 * Math.min(1, r + b), 0.75, 3.0).applyMatrix4(M); U.olCol.value[8].set(r * k + b * k * 0.02 + am, r * k * 0.02 + b * k * 0.12 + am * 0.32, b * k * 1.15 + am * 0.01); return true;
  }
  light2(M, brake, k) { const am = (AMB.a.value + AMB.b.value) * 15, r = this.fr * 14, b = this.fb * 14; U.olPos.value[9].set(0, 0.9, -2.9).applyMatrix4(M); U.olCol.value[9].set(r + b * 0.02 + am + brake * k, r * 0.02 + b * 0.12 + am * 0.32 + brake * k * 0.03, b * 1.15 + brake * k * 0.02); }
}
