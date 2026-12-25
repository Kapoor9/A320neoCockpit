// Airfield lighting as one cloud of light points (one draw call): runway edge, centreline, threshold, end and
// touchdown-zone lights, approach lights with sequenced flashers, PAPI (red/white by your own glide angle), taxiway
// centreline (green), apron edge (blue), stop bars (red) and runway guard lights (flashing yellow) at every holding
// point, obstacle lights, apron flood masts and the city's street lights. Directional lights are seen only from the
// side they face, as on a real airfield; colours follow ICAO (edge yellow over the last 600 m, centreline red/white
// over the last 900 m, red over the last 300 m).
import * as THREE from 'three';
import { APT, RUNWAYS, NET, STANDS, ROADS, runwayEnd } from './airport.js';
import { TAXI_EDGE } from './pavement.js';
import { U } from './shade.js';

const VS = /* glsl */`
  attribute vec3 aCol; attribute float aSize; attribute vec3 aDir; attribute vec4 aMode; attribute float aKind;
  uniform vec3 camPos; uniform float night, time, pxScale, fogDen;
  varying vec3 vCol; varying float vA;
  void main(){
    vec4 w = modelMatrix * vec4(position, 1.0); vec3 v = camPos - w.xyz; float d = max(length(v), 0.5);
    float k = 1.0;
    if (dot(aDir, aDir) > 0.0) { float c = dot(v / d, aDir); k *= smoothstep(aMode.x - 0.12, aMode.x + 0.05, c); }
    vec3 col = aCol;
    if (aMode.w > 0.0) {   // PAPI: white above the unit's angle, red below
      float el = degrees(atan(v.y, length(v.xz)));
      col = el > aMode.w ? vec3(4.0, 3.8, 3.4) : vec3(4.5, 0.25, 0.12);
    }
    if (aMode.y > 0.0) {   // flashing: sequenced flashers (short) and wig-wags (long)
      float ph = fract(time * aMode.y + aMode.z);
      k *= aMode.y > 1.5 ? step(ph, 0.08) * 2.5 : step(ph, 0.5);
    }
    float onK = aKind < 0.5 ? mix(0.18, 1.0, night) : (aKind < 1.5 ? night : 1.0);
    float px = aSize * pxScale / d;
    float sz = max(px, 2.2);
    float energy = min(1.0, px / 2.2); energy = mix(energy * energy, 1.0, 0.35 * night + 0.1);
    float atm = exp(-pow(d * fogDen * 0.55, 1.4));
    vCol = col; vA = k * onK * energy * atm;
    gl_PointSize = min(sz * (1.0 + 0.6 * night), 48.0);
    gl_Position = projectionMatrix * viewMatrix * w;
    if (vA < 0.003) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  }`;
const FS = /* glsl */`
  varying vec3 vCol; varying float vA;
  void main(){
    vec2 q = gl_PointCoord * 2.0 - 1.0; float r2 = dot(q, q); if (r2 > 1.0) discard;
    float a = exp(-r2 * 5.0) + 0.6 * exp(-r2 * 26.0);
    gl_FragColor = vec4(vCol * a * vA, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

const COL = { white: [3.2, 3.0, 2.6], yellow: [3.4, 2.4, 0.6], red: [3.6, 0.2, 0.1], green: [0.4, 3.2, 1.0], blue: [0.25, 0.6, 3.6], sodium: [3.2, 1.6, 0.45], flood: [3.0, 2.7, 2.2] };
export class LightSet {
  constructor() { this.p = []; this.c = []; this.s = []; this.d = []; this.m = []; this.k = []; }
  add(e, n, y, col, size = 0.5, dir = null, cone = 0.2, flash = 0, phase = 0, papi = 0, kind = 0) {
    this.p.push(e, y, -n); this.c.push(...(Array.isArray(col) ? col : COL[col])); this.s.push(size);
    if (dir) { const l = Math.hypot(dir[0], dir[1], dir[2] ?? 0) || 1; this.d.push(dir[0] / l, (dir[2] ?? 0) / l, -dir[1] / l); } else this.d.push(0, 0, 0);
    this.m.push(cone, flash, phase, papi); this.k.push(kind);
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('aCol', new THREE.Float32BufferAttribute(this.c, 3));
    g.setAttribute('aSize', new THREE.Float32BufferAttribute(this.s, 1)); g.setAttribute('aDir', new THREE.Float32BufferAttribute(this.d, 3));
    g.setAttribute('aMode', new THREE.Float32BufferAttribute(this.m, 4)); g.setAttribute('aKind', new THREE.Float32BufferAttribute(this.k, 1));
    g.computeBoundingSphere();
    const mat = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: FS, uniforms: { ...U, pxScale: LIGHT_PX }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    const pts = new THREE.Points(g, mat); pts.frustumCulled = false; pts.renderOrder = 5; return pts;
  }
}
export const LIGHT_PX = { value: 800 };

export function buildAirfieldLights() { const g = lightSteps(); let r; do r = g.next(); while (!r.done); return r.value; }
export function* lightSteps() {
  const L = new LightSet();
  // approach lights run 900 m out from the threshold and can cross taxiways, service roads and other runways. Real
  // ones there are flush inset lights you can roll over; elsewhere they stand on short masts. So: on any pavement an
  // approach light is flush with the surface, and none is put where a taxiway passes (the aircraft would drive
  // through it)
  const segs = []; for (const e of NET.edges) if (e.kind !== 'runway') for (let i = 0; i < e.pts.length - 1; i++) segs.push([e.pts[i], e.pts[i + 1]]);
  let close = segs; const nearTaxi = (p, d) => close.some(([a, b]) => { const vx = b[0] - a[0], vy = b[1] - a[1], l2 = vx * vx + vy * vy || 1; const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / l2)); return Math.hypot(a[0] + vx * t - p[0], a[1] + vy * t - p[1]) < d; });
  const onRunway = (p) => RUNWAYS.some((r) => { const [rs, rd] = r.S(p); return rs > -5 && rs < r.len + 5 && Math.abs(rd) < r.w / 2 + 1; });
  const als = (p, y, ...rest) => { if (nearTaxi(p, 32)) return; L.add(p[0], p[1], onRunway(p) ? 0.04 : y, ...rest); };
  for (const r of RUNWAYS) {
    const h = r.w / 2 + 1.5;
    for (const end of [r.le, r.he]) { yield;
      const E = runwayEnd(end), u = [r.u[0] * E.dir, r.u[1] * E.dir], back = [-u[0], -u[1], 0.03];   // lights face aircraft coming down this direction
      const toStop = (s) => Math.abs(E.sStop - s);
      { const p0 = E.r.P(E.sThr), p1 = E.r.P(E.sThr - 930 * E.dir), x0 = Math.min(p0[0], p1[0]) - 60, x1 = Math.max(p0[0], p1[0]) + 60, y0 = Math.min(p0[1], p1[1]) - 60, y1 = Math.max(p0[1], p1[1]) + 60;   // the taxiways anywhere near this approach
        close = segs.filter(([a, b]) => Math.max(a[0], b[0]) > x0 && Math.min(a[0], b[0]) < x1 && Math.max(a[1], b[1]) > y0 && Math.min(a[1], b[1]) < y1); }
      // edge lights (every 60 m; yellow over the last 600 m) and centreline lights (every 15 m)
      for (let s = E.sThr; E.dir > 0 ? s <= r.len : s >= 0; s += 60 * E.dir) for (const sd of [-1, 1]) { const p = r.P(s, sd * h); L.add(p[0], p[1], 0.4, toStop(s) < 600 ? 'yellow' : 'white', 0.55, back, 0.0); }
      for (let s = E.sThr + 7.5 * E.dir; E.dir > 0 ? s <= r.len : s >= 0; s += 15 * E.dir) {
        const ts = toStop(s), col = ts < 300 ? 'red' : ts < 900 ? (Math.round(s / 15) % 2 ? 'red' : 'white') : 'white', p = r.P(s, 0.6);
        L.add(p[0], p[1], 0.12, col, 0.4, back, 0.2);
      }
      // threshold (green, facing the approach) and runway end (red, facing down the runway towards it)
      for (let d = -h; d <= h + 0.1; d += 3) { const p = r.P(E.sThr - 0.5 * E.dir, d); L.add(p[0], p[1], 0.3, 'green', 0.6, back, 0.0); }
      for (const sd of [-1, 1]) for (let k = 0; k < 5; k++) { const p = r.P(E.sThr - 0.5 * E.dir, sd * (h + 3 + k * 1.5)); L.add(p[0], p[1], 0.3, 'green', 0.7, back, 0.0); }   // wing bars
      for (let d = -h; d <= h + 0.1; d += 3) { const p = r.P(E.sStop + 0.5 * E.dir, d); L.add(p[0], p[1], 0.3, 'red', 0.55, back, 0.0); }
      // touchdown zone barrettes (first 900 m)
      for (let t = 60; t <= 900; t += 30) for (const sd of [-1, 1]) for (let k = 0; k < 3; k++) { const p = r.P(E.sThr + t * E.dir, sd * (9 + k * 1.5)); L.add(p[0], p[1], 0.12, 'white', 0.35, back, 0.3); }
      // approach lights: centreline barrettes every 30 m for 900 m, crossbar at 300 m, sequenced flashers
      for (let t = 30; t <= 900; t += 30) {
        for (let k = -2; k <= 2; k++) { const p = r.P(E.sThr - t * E.dir, k * 1.05); als(p, 0.35, 'white', 0.55, back, 0.2); }   // on the ground, not on tall masts (none are drawn)
        if (t === 300) for (let k = -15; k <= 15; k += 1.5) { if (Math.abs(k) < 3) continue; const p = r.P(E.sThr - t * E.dir, k); als(p, 0.35, 'white', 0.55, back, 0.2); }
        if (t >= 330) { const p = r.P(E.sThr - t * E.dir, 0); als(p, 0.45, [6, 6, 6.5], 0.9, back, 0.1, 2, t / 1800); }
      }
      // PAPI: four units on the left, 330 m past the threshold; nearest the runway set highest
      for (let i = 0; i < 4; i++) { const p = r.P(E.sThr + 330 * E.dir, E.dir * (h + 15 + i * 9)); L.add(p[0], p[1], 0.5, 'white', 0.8, back, 0.3, 0, 0, [3.5, 3.17, 2.83, 2.5][i]); }
    }
  }
  // taxiway centreline lights (green, every 30 m) along taxiways, not on runways or stands
  let ne = 0; for (const e of NET.edges) {
    if (e.kind === 'runway' || e.kind === 'stand') continue; if (++ne % 60 === 0) yield;
    let carry = 15;
    for (let i = 0; i < e.pts.length - 1; i++) {
      const a = e.pts[i], b = e.pts[i + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      for (let s = carry; s < l; s += 30) {
        const p = [a[0] + ((b[0] - a[0]) * s) / l, a[1] + ((b[1] - a[1]) * s) / l];
        if (RUNWAYS.some((r) => { const [rs, rd] = r.S(p); return rs > -60 && rs < r.len + 60 && Math.abs(rd) < r.w / 2 + 2; })) continue;
        L.add(p[0], p[1], 0.1, 'green', 0.32);
      }
      carry = ((carry - l) % 30 + 30) % 30;
    }
  }
  yield;
  // stop bars and runway guard lights at holding points
  for (const h of NET.holds) {
    const t = [-h.dir[1], h.dir[0]];
    for (let s = -10.5; s <= 10.5; s += 3) L.add(h.p[0] + t[0] * s, h.p[1] + t[1] * s, 0.15, 'red', 0.4, [h.dir[0], h.dir[1], 0.05], 0.0);
    for (const sd of [-1, 1]) { const p = [h.p[0] + t[0] * sd * 14 + h.dir[0] * 2, h.p[1] + t[1] * sd * 14 + h.dir[1] * 2]; L.add(p[0], p[1], 0.6, 'yellow', 0.5, [h.dir[0], h.dir[1], 0.1], -0.2, 0.9, sd > 0 ? 0 : 0.5); }
  }
  for (const p of TAXI_EDGE) L.add(p[0], p[1], 0.35, 'blue', 0.35, null, 0, 0, 0, 0, 0);   // taxiway edge lights
  // apron edge lights (blue) and flood masts (Delhi's aprons)
  if (APT === 'VIDP') for (const [e0, e1, n0, n1] of [[-1720, -90, 140, 640], [1810, 2500, 50, 205]]) {
    for (let e = e0; e <= e1; e += 40) for (const n of [n0, n1]) L.add(e, n, 0.35, 'blue', 0.35, null, 0, 0, 0, 0, 0);
    for (let e = e0 + 60; e < e1; e += 160) for (const n of [n1 + 8]) for (let k = 0; k < 4; k++) L.add(e + (k - 1.5) * 1.2, n, 30, 'flood', 0.9, null, 0, 0, 0, 0, 1);
  }
  // street lights (sodium) along the roads, both sides, every 45 m
  for (const r of ROADS) {
    for (let i = 0; i < r.pts.length - 1; i++) {
      const a = r.pts[i], b = r.pts[i + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]), nx = -(b[1] - a[1]) / l, ny = (b[0] - a[0]) / l;
      for (let s = 0; s < l; s += 45) for (const sd of r.lanes > 2 ? [-1, 1] : [1]) L.add(a[0] + ((b[0] - a[0]) * s) / l + nx * sd * (r.w / 2 + 1), a[1] + ((b[1] - a[1]) * s) / l + ny * sd * (r.w / 2 + 1), 10, 'sodium', 0.6, null, 0, 0, 0, 0, 1);
    }
  }
  return L.build();
}
