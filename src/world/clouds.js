// Volumetric cumulus clouds you can fly into and through.
// Ray-marched in the browser every frame (no pre-made images): the light is computed through the cloud the way it
// works in real air - sunlight is absorbed on its way in (Beer-Lambert), scattered forward far more than back (a
// bright silver lining when you look towards the sun, the "powder" glow at thin edges), the bases are grey because
// light has crossed the whole cloud to get there, and the sky and ground light the sides. Far clouds fade into the
// haze. Inside a cloud the view turns into a grey-white wall that thins and thickens as you fly through, and the sun
// on the ground and on the aircraft dims under the clouds and inside them.
//   Low quality: off (the sky's flat clouds stay). Medium: lighter march. High: full.
import * as THREE from 'three';
import { U } from './shade.js';
import { ATMO, ATMO_GLSL } from './atmosphere.js';
import { CITY_MAP, CITY_SPAN } from './cityRoads.js';
export const CITY_LIT = { value: 0 };   // set by photo.js once the street map is in

const W_SPAN = 26000;          // weather map: one coverage tile every 26 km
const W_RES = 256, N_RES = 64;
// a few hundred cumulus 1.6-3.2 km up over 26 km tiles: about a third of the sky
export const CLOUD = { base: 1600, top: 3300, coverage: 0.42, on: true };

function hash3(x, y, z) { let h = (x * 374761393 + y * 668265263 + z * 2147483647) | 0; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967295; }
// tileable 3D noise (value-noise fbm + inverted Worley cells: puffy, billowing structure)
function noise3D() {
  const S = N_RES, out = new Uint8Array(S * S * S);
  const v = (x, y, z, p) => {   // tiling value noise with period p
    const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z), fx = x - xi, fy = y - yi, fz = z - zi;
    const s = (t) => t * t * (3 - 2 * t), u = s(fx), w = s(fy), q = s(fz), m = (a) => ((a % p) + p) % p;
    const c = (a, b, d) => hash3(m(xi + a), m(yi + b), m(zi + d));
    const l = (a, b, t) => a + (b - a) * t;
    return l(l(l(c(0, 0, 0), c(1, 0, 0), u), l(c(0, 1, 0), c(1, 1, 0), u), w), l(l(c(0, 0, 1), c(1, 0, 1), u), l(c(0, 1, 1), c(1, 1, 1), u), w), q);
  };
  const cells = 6, pts = [];   // Worley feature points, one per cell, tiling
  for (let i = 0; i < cells; i++) for (let j = 0; j < cells; j++) for (let k = 0; k < cells; k++) pts.push([i + hash3(i, j, k), j + hash3(j, k, i), k + hash3(k, i, j)]);
  const worley = (x, y, z) => {
    const cx = Math.floor(x), cy = Math.floor(y), cz = Math.floor(z); let d = 9;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) {
      const ix = cx + a, iy = cy + b, iz = cz + c, m = (t) => ((t % cells) + cells) % cells;
      const p = pts[(m(ix) * cells + m(iy)) * cells + m(iz)];
      const px = p[0] - m(ix) + ix, py = p[1] - m(iy) + iy, pz = p[2] - m(iz) + iz;
      d = Math.min(d, (px - x) ** 2 + (py - y) ** 2 + (pz - z) ** 2);
    }
    return 1 - Math.min(1, Math.sqrt(d));
  };
  for (let z = 0; z < S; z++) for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const X = x / S, Y = y / S, Z = z / S;
    const f = v(X * 4, Y * 4, Z * 4, 4) * 0.5 + v(X * 8, Y * 8, Z * 8, 8) * 0.3 + v(X * 16, Y * 16, Z * 16, 16) * 0.2;
    const wv = worley(X * cells, Y * cells, Z * cells) * 0.65 + worley(X * cells * 2, Y * cells * 2, Z * cells * 2) * 0.35;
    out[(z * S + y) * S + x] = Math.round(255 * Math.min(1, Math.max(0, f * 0.45 + wv * 0.65 - 0.05)));
  }
  const t = new THREE.Data3DTexture(out, S, S, S); t.format = THREE.RedFormat; t.minFilter = t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.unpackAlignment = 1; t.needsUpdate = true; return t;
}
// weather: where the clouds are (cumulus fields, gaps, clusters); kept on the CPU too, to shade the sun under them
function weather() {
  const S = W_RES, a = new Float32Array(S * S), px = new Uint8Array(S * S);
  const vn = (x, y, p) => { const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, s = (t) => t * t * (3 - 2 * t), m = (q) => ((q % p) + p) % p;
    const c = (i, j) => hash3(m(xi + i), m(yi + j), 7); const u = s(fx), w = s(fy); return (c(0, 0) * (1 - u) + c(1, 0) * u) * (1 - w) + (c(0, 1) * (1 - u) + c(1, 1) * u) * w; };
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const X = x / S, Y = y / S; let f = 0, amp = 0.5, fr = 6;
    for (let o = 0; o < 5; o++) { f += amp * vn(X * fr, Y * fr, fr); amp *= 0.5; fr *= 2; }
    a[y * S + x] = f; px[y * S + x] = Math.round(255 * Math.min(1, f));
  }
  const t = new THREE.DataTexture(px, S, S, THREE.RedFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true;
  return { tex: t, a };
}

const VS = /* glsl */`varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
const FS = /* glsl */ `
  precision highp float; precision highp sampler3D;
  uniform sampler3D nTex; uniform sampler2D wTex;
  uniform vec3 camPos, sunDir, sunCol, skyCol, gndCol, fogCol; uniform float night, time, fogDen;
  ${ATMO_GLSL}
  uniform float cBase, cTop, cCov, maxSteps, lightSteps, wSpan, cityOn; uniform sampler2D cityMap;
  varying vec3 vW;
  float hsh(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
  vec2 wind(){ return vec2(time * 6.0, time * 2.0); }   // drifting ~6 m/s
  float cov(vec2 xz){ float c = texture2D(wTex, (xz + wind()) / wSpan).r; return smoothstep(1.0 - cCov - 0.08, 1.0 - cCov + 0.22, c); }
  // cloud type, varying over tens of km: fair-weather cumulus (puffy, tall, gaps between) and stratocumulus
  // sheets (low, flat-topped, spread wide, joined into rolls with breaks)
  float ctype(vec2 xz){ return smoothstep(0.42, 0.62, texture2D(wTex, (xz + wind()) / (wSpan * 3.7) + 0.31).r); }
  float dens(vec3 p, float lod){
    float h = (p.y - cBase) / (cTop - cBase); if (h <= 0.0 || h >= 1.0) return 0.0;
    float sc = ctype(p.xz), c = mix(cov(p.xz), smoothstep(0.25, 0.55, texture2D(wTex, (p.xz + wind()) / (wSpan * 0.55)).r), sc);
    if (c < 0.01) return 0.0;
    float top = mix(0.35 + 0.65 * c, 0.42, sc);   // cumulus tops grow with coverage; stratocumulus stay low and level
    float prof = smoothstep(0.0, mix(0.08, 0.05, sc), h) * (1.0 - smoothstep(top * 0.55, top, h));
    vec3 q = p + vec3(wind().x, 0.0, wind().y);
    float n = texture(nTex, q / 1700.0 + vec3(0.0, time * 0.002, 0.0)).r;
    float d = c * prof - (1.0 - n) * 0.62;
    if (d <= 0.0) return 0.0;
    if (lod < 0.5) { float e = texture(nTex, q / 300.0 + vec3(time * 0.004, 0.0, 0.0)).r; d -= (1.0 - e) * 0.22 * (1.0 - h * 0.6); }   // wispy eroded edges up close
    return clamp(d * 2.2, 0.0, 1.0);
  }
  float hg(float c, float g){ float g2 = g * g; return (1.0 - g2) / (12.566 * pow(1.0 + g2 - 2.0 * g * c, 1.5)); }
  void main(){
    vec3 ro = camPos, rd = normalize(vW - camPos);
    // where the ray is inside the cloud layer
    float t0, t1;
    if (abs(rd.y) < 1e-4) { if (ro.y < cBase || ro.y > cTop) discard; t0 = 0.0; t1 = 30000.0; }
    else { float a = (cBase - ro.y) / rd.y, b = (cTop - ro.y) / rd.y; t0 = max(min(a, b), 0.0); t1 = max(a, b); }
    t1 = min(t1, 30000.0); if (t1 <= t0) discard;
    float T = 1.0; vec3 L = vec3(0.0);
    float mu = dot(rd, sunDir), ph = mix(hg(mu, -0.15), hg(mu, 0.65), 0.7) * 6.0;
    vec3 sun = sunCol * (1.0 - night) + vec3(0.06, 0.07, 0.1) * night;   // moonlight at night
    // every pixel starts its march a different fraction of a step in (interleaved-gradient noise, shifted each frame):
    // the steps no longer line up from pixel to pixel, so no contour bands - just a fine grain that averages out
    float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy + vec2(47.0, 17.0) * fract(time * 7.13), vec2(0.06711056, 0.00583715))));
    float t = t0 + ign * clamp(t0 * 0.022, 18.0, 420.0), tFirst = -1.0;
    for (int i = 0; i < 96; i++) {
      if (float(i) >= maxSteps || t > t1 || T < 0.02) break;
      float dt = clamp(t * 0.022, 18.0, 420.0);
      vec3 p = ro + rd * t; float d = dens(p, t > 6000.0 ? 1.0 : 0.0);
      if (d > 0.002) {
        if (tFirst < 0.0) tFirst = t;
        // light reaching this point from the sun, through the cloud towards it
        float od = 0.0; for (int j = 0; j < 6; j++) { if (float(j) >= lightSteps) break; float s = (float(j) + 0.5) * 110.0; od += dens(p + sunDir * s, 1.0) * 110.0; }
        // multiple scattering (octaves, as in production cloud renderers): each bounce is weaker, travels further
        // through the cloud and spreads out more - so clouds glow softly through, instead of going black inside
        vec3 Ls = vec3(0.0); float a = 1.0, b = 1.0, cc = 1.0;
        for (int o = 0; o < 3; o++) { Ls += b * exp(-od * 0.022 * a) * mix(hg(mu, -0.15 * cc), hg(mu, 0.65 * cc), 0.7) * 6.0; a *= 0.45; b *= 0.55; cc *= 0.5; }
        float powder = 1.0 - exp(-d * 6.0);
        float hgt = clamp((p.y - cBase) / (cTop - cBase), 0.0, 1.0);
        vec3 amb = mix(gndCol * 0.55 + fogCol * 0.2, skyCol * 0.9 + fogCol * 0.35, hgt) * (1.0 - 0.85 * night)
          // at night: soft moonlight on the tops, and from below the general glow of a city at night (warm, strongest
          // on the bases) - real night clouds over a city are never black, they glow dull orange-grey
          + (vec3(0.03, 0.034, 0.045) * (0.5 + 0.5 * hgt) + vec3(0.085, 0.05, 0.028) * (1.0 - hgt) * (1.0 - hgt)) * night;
        // at night the city's light reaches the cloud bases from below: a dull orange glow over the lit areas
        if (night > 0.5 && cityOn > 0.5) { vec2 uv = p.xz / ${CITY_SPAN}.0 + 0.5; float cg = (uv.x > 0.0 && uv.x < 1.0 && uv.y > 0.0 && uv.y < 1.0) ? texture2D(cityMap, uv, 3.0).g : 0.0; amb += vec3(1.0, 0.55, 0.25) * cg * 0.16 * (1.0 - hgt); }
        vec3 S = sun * Ls * mix(0.6, 1.0, powder) + amb;
        float ext = d * 0.07, tr = exp(-ext * dt);   // a cumulus core: you see 20-40 m inside
        L += T * S * (1.0 - tr); T *= tr;
      }
      t += dt;
    }
    if (tFirst < 0.0) discard;
    // the glory: coloured rings round the point straight away from the sun, on the cloud tops below you (where your
    // aircraft's shadow falls) - water droplets backscattering
    { float ga = acos(clamp(dot(rd, -sunDir), -1.0, 1.0));
      if (ga < 0.09 && camPos.y > cTop && sunDir.y > 0.0) { vec3 gl = 0.5 + 0.5 * cos(ga * vec3(140.0, 165.0, 195.0) * 1.0 + vec3(0.0, 0.6, 1.2));
        L += sunCol * gl * (1.0 - smoothstep(0.02, 0.09, ga)) * 0.18 * (1.0 - T); } }
    // a solid deck: the sun is spread evenly through it, grey from below whatever its height
    L = mix(L, ovcCol * (0.72 + 0.36 * clamp(rd.y * 1.6, 0.0, 1.0) + 0.20 * (dot(L, vec3(0.333)) / max(1.0 - T, 0.05) / max(ovcCol.g, 1e-3) - 0.9)) * (1.0 - T), min(ovc, 0.95) * (1.0 - night));
    // aerial perspective: far clouds sink into the haze
    // (the physical aerial perspective: the air between you and the cloud, scaled by how solid the cloud is)
    { vec3 pc = camPos + rd * tFirst; vec3 a = aerial(L / max(1.0 - T, 1e-3), pc, camPos); L = a * (1.0 - T); }
    if (night > 0.0) { float f = 1.0 - exp(-tFirst * fogDen * 0.55); L = mix(L, fogCol * (1.0 - T), clamp(f, 0.0, 0.92) * night); }
    gl_FragColor = vec4(L, 1.0 - T);   // premultiplied
  }`;

export class Clouds {
  constructor(scene) {
    const W = weather(); this.w = W;
    this.u = { nTex: { value: noise3D() }, wTex: { value: W.tex }, cBase: { value: CLOUD.base }, cTop: { value: CLOUD.top }, cCov: { value: CLOUD.coverage },
      maxSteps: { value: 64 }, lightSteps: { value: 5 }, wSpan: { value: W_SPAN }, cityMap: CITY_MAP, cityOn: CITY_LIT,
      camPos: U.camPos, sunDir: U.sunDir, sunCol: ATMO.cloudSun, skyTex: U.skyTex, ovc: U.ovc, ovcCol: U.ovcCol, trTex: U.trTex, sunAz: U.sunAz, camH: U.camH, mieK: U.mieK, skyCol: U.skyCol, gndCol: U.gndCol, fogCol: U.fogCol, night: U.night, time: U.time, fogDen: U.fogDen };
    this.mat = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: FS, uniforms: this.u, side: THREE.BackSide, transparent: true, depthWrite: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
    this.mesh = new THREE.Mesh(new THREE.BoxGeometry(60000, CLOUD.top - CLOUD.base + 40, 60000), this.mat);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 50; this.mesh.name = 'clouds'; scene.add(this.mesh);
    this.shade = 1;
  }
  setQuality(q) { this.mesh.visible = CLOUD.on && q !== 'low'; U.cMap.value = this.u.wTex.value; U.cOn.value = this.mesh.visible ? 1 : 0; this.u.maxSteps.value = q === 'high' ? 44 : 30; this.u.lightSteps.value = q === 'high' ? 3 : 2; U.volClouds.value = this.mesh.visible ? 1 : 0; }
  // coverage right above a point (same weather map and wind as the shader), 0..1
  coverAt(x, z) {
    const t = U.time.value, S = W_RES, u = (((x + t * 6) / W_SPAN) % 1 + 1) % 1, v = (((z + t * 2) / W_SPAN) % 1 + 1) % 1;
    const c = this.w.a[Math.floor(v * S) * S + Math.floor(u * S)], lo = 1 - CLOUD.coverage - 0.08, hi = 1 - CLOUD.coverage + 0.22;
    const k = Math.min(1, Math.max(0, (c - lo) / (hi - lo))); return k * k * (3 - 2 * k);
  }
  update(dt) {
    const c = U.camPos.value; this.mesh.visible = this.mesh.visible && CLOUD.on; U.cParams.value.set(CLOUD.base, CLOUD.top, CLOUD.coverage, W_SPAN);
    this.mesh.position.set(c.x, (CLOUD.base + CLOUD.top) / 2, c.z);
    // sunlight under and inside the clouds: the cloud between you and the sun dims it (sampled towards the sun),
    // and inside a cloud everything goes soft and grey
    let s = 1;
    if (this.mesh.visible) {
      const sd = U.sunDir.value, below = c.y < CLOUD.top;
      if (below && sd.y > 0.05) { const up = Math.max(0, (CLOUD.base + CLOUD.top) / 2 - c.y) / sd.y; s = 1 - 0.78 * this.coverAt(c.x + sd.x * up, c.z + sd.z * up); }
      if (c.y > CLOUD.base && c.y < CLOUD.top) s *= 1 - 0.5 * this.coverAt(c.x, c.z);
    }
    this.shade += (s - this.shade) * Math.min(1, dt * 1.5); U.cloudSh.value = this.shade;
    // how deep in a cloud the aircraft is (0..1): rougher air inside cumulus
    const inside = this.mesh.visible && c.y > CLOUD.base && c.y < CLOUD.top ? this.coverAt(c.x, c.z) : 0;
    this.inCloud = (this.inCloud || 0) + (inside - (this.inCloud || 0)) * Math.min(1, dt * 2);
  }
}
