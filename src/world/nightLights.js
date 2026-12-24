// The lights of the Earth at night, everywhere you fly. Three maps move along with the aircraft:
//   A  the streets within ~22 km: every real road drawn as its line of lamps (OpenStreetMap, 14 m per pixel)
//   B  the main roads out to ~70 km
//   C  how bright every place on Earth really is at night, to the horizon (NASA Black Marble, 460 m per pixel)
// C also dims A and B, so country roads and empty land stay as dark as they really are, and the sea is black.
// Each map is a ring of tiles in one texture: flying on, only the tiles that come into view are fetched and painted
// (in a worker, nightWorker.js) and one is handed to the graphics card per frame, so nothing ever stops the picture.
// Read by the photo ground (photo.js), our own ground (scenery.js) and, beyond the drawn ground, the sky's shader:
// a line of sight that ends on the Earth shows the lights there (scenery.js buildSky).
import * as THREE from 'three';

const D2R = Math.PI / 180, R = 6371000;
const LV = [   // zoom, tiles across, pixels per tile
  { u: 'nlA', kind: 'roads', z: 12, n: 8, S: 512 }, { u: 'nlB', kind: 'roads', z: 9, n: 4, S: 512 }, { u: 'nlC', kind: 'glow', z: 8, n: 8, S: 256 },
];
export const NL = {
  nlA: { value: null }, nlB: { value: null }, nlC: { value: null }, nlOn: { value: 0 },
  nlRef: { value: new THREE.Vector4(0, 0, 1, 0) },            // frame point (x, z) under which the maps are centred; cos, sin of the frame's turn against true north
  nlLat: { value: new THREE.Vector2(1 / (R * 2 * Math.PI), 0) },   // world fraction per metre there; tan(latitude) / R
  nlT: { value: LV.map(() => new THREE.Vector3()) },         // per map: tile position of that point (within the ring), tiles across
};
export const NL_GLSL = /* glsl */`
uniform sampler2D nlA, nlB, nlC; uniform float nlOn; uniform vec4 nlRef; uniform vec2 nlLat; uniform vec3 nlT[3];
// frame x, z -> offset on the web map (fraction of the world), good to a few hundred metres 300 km away
vec2 nlOff(vec2 xz){ vec2 d = xz - nlRef.xy; float e = d.x * nlRef.z - d.y * nlRef.w, n = -d.y * nlRef.z - d.x * nlRef.w; n -= 0.5 * e * e * nlLat.y; return vec2(e * (1.0 + nlLat.y * n), -n * (1.0 + 0.5 * nlLat.y * n)) * nlLat.x; }
// -> street lamps, built-up glow, LED share, how lit the place is
vec4 nightMap(vec2 xz){
  vec2 m = nlOff(xz), a = m * ${2 ** LV[0].z}.0, b = m * ${2 ** LV[1].z}.0, c = m * ${2 ** LV[2].z}.0;
  vec4 A = texture2D(nlA, (nlT[0].xy + a) / nlT[0].z), B = texture2D(nlB, (nlT[1].xy + b) / nlT[1].z); vec4 C = texture2D(nlC, (nlT[2].xy + c) / nlT[2].z);
  float wa = A.a * (1.0 - smoothstep(2.6, 3.3, max(abs(a.x), abs(a.y)))), wb = B.a * (1.0 - smoothstep(1.05, 1.4, max(abs(b.x), abs(b.y)))), wc = 1.0 - smoothstep(3.0, 3.4, max(abs(c.x), abs(c.y)));
  float lit = clamp((C.r - 0.09) * 1.5, 0.0, 1.0) * wc;
  vec3 far = vec3(lit * lit * 0.3, 0.35, 0.3);   // no street map there: the satellite's own picture
  vec3 near = mix(mix(far, vec3(B.r * 0.75, B.g * 0.8, B.b), wb), A.rgb, wa);
  float road = smoothstep(0.0, 0.32, lit) * (0.6 + 0.4 * lit) + 0.025;   // country roads: hardly a lamp, a few headlights
  return vec4(near.r * road, clamp(lit * (0.25 + near.g), 0.0, 1.0), near.b, lit) * nlOn;
}
// just how lit a place is (for the glow under the clouds)
float nightLit(vec2 xz){ vec2 c = nlOff(xz) * ${2 ** LV[2].z}.0; return clamp((textureLod(nlC, (nlT[2].xy + c) / nlT[2].z, 1.0).r - 0.09) * 1.5, 0.0, 1.0) * (1.0 - smoothstep(3.0, 3.4, max(abs(c.x), abs(c.y)))) * nlOn; }
float nlH(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
// single lamps, one to a cell, each with its own brightness and place: x strength (1 on average), y a number of its own
vec2 nlLamps(vec2 xz, float s){ vec2 g = xz / s, c = floor(g); float a = nlH(c), b = nlH(c + 71.7); vec2 q = g - c - 0.5 - 0.5 * (vec2(a, b) - 0.5); return vec2(exp(-dot(q, q) * 26.0) * 8.3 * (b < 0.3 ? 0.0 : 0.45 + 1.96 * a * a), fract(a * 7.3 + b)); }
// the lights as they look from an aircraft: thousands of points strung along the streets and scattered over the blocks,
// with a little light on the ground between them. px: metres of ground per pixel (the points merge as they get closer
// together than the eye can part, and the pattern keeps its brightness)
vec3 nightPaint(vec4 q, vec2 xz, float px){
  float lv = max(0.0, log2(max(px, 0.01) * 3.4 / 30.0)), k = floor(lv), f = lv - k, s = 30.0 * exp2(k);
  vec2 A = nlLamps(xz, s), B = nlLamps(xz + 13.7, s * 2.0); float pt = mix(A.x, B.x, smoothstep(0.25, 0.75, f)), id = f < 0.5 ? A.y : B.y;
  vec3 sod = vec3(1.0, 0.55, 0.2), led = vec3(0.95, 0.94, 0.9), avg = mix(sod, led, 0.25 + 0.6 * q.b);
  vec3 one = id < 0.05 ? vec3(0.7, 1.0, 0.85) : id < 0.08 ? vec3(1.0, 0.2, 0.12) : id < 0.35 ? vec3(1.0, 0.8, 0.55) : id < 0.4 + 0.6 * q.b ? led : sod;
  vec3 street = avg * 0.24 + one * pt * 0.66, block = vec3(1.0, 0.7, 0.4) * 0.35 + one * pt * 0.75;
  return street * q.r * 0.9 + block * q.g * q.g * 0.085;
}
vec3 nightFar(vec2 xz, float px){ return nightPaint(nightMap(xz), xz, px); }
// haze over the ground at night: it lies low, so from high up you look through little of it
float nightHaze(float d, float camY, float den){ return 0.85 * (1.0 - exp(-d * den * 0.18 * min(1.0, 1500.0 / max(camY, 1.0)))); }
`;

export class NightLights {
  constructor() { this.jobs = new Map(); this.ready = []; this.seq = 0; this.busy = 0; this.lit = 0; this.stat = { loaded: 0, failed: 0 }; }
  start(renderer) {
    this.gl = renderer; const col = new THREE.Color(), cc = renderer.getClearColor(col).clone(), ca = renderer.getClearAlpha(), old = renderer.getRenderTarget(); renderer.setClearColor(0x000000, 0);
    this.lv = LV.map((L) => { const s = L.n * L.S, rt = new THREE.WebGLRenderTarget(s, s, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, depthBuffer: false, anisotropy: 8 });
      NL[L.u].value = rt.texture; renderer.setRenderTarget(rt); renderer.clear(true, false, false); return { ...L, rt, cell: new Array(L.n * L.n).fill(null) }; });
    renderer.setRenderTarget(old); renderer.setClearColor(cc, ca);
    this.w = new Worker(new URL('./nightWorker.js', import.meta.url), { type: 'module' });
    this.w.onmessage = ({ data: d }) => { const j = this.jobs.get(d.id); if (!j) return; this.jobs.delete(d.id); this.busy--; if (d.err) { this.stat.failed++; j.L.cell[j.i] = { key: j.key, bad: performance.now() }; if (this.stat.failed < 4) console.warn('night lights', d.err); return; } this.ready.push({ ...j, ...d }); };
    this.w.onerror = (e) => { console.warn('night lights', e.message); this.dead = true; };
  }
  clear(L) { const g = this.gl, old = g.getRenderTarget(), cc = g.getClearColor(new THREE.Color()).clone(), ca = g.getClearAlpha(); g.setClearColor(0, 0); g.setRenderTarget(L.rt); g.clear(true, false, false); g.setRenderTarget(old); g.setClearColor(cc, ca); L.cell.fill(null); }
  // every frame at night: P = where the aircraft is { lat, lon, gamma }, (e, n) the same point in the drawing frame
  update(renderer, P, e, n, night) {
    if (night < 0.02 || this.dead) return; if (!this.w) { try { this.start(renderer); } catch (err) { console.warn('night lights', err); this.dead = true; return; } }
    const la = P.lat * D2R, X = (P.lon + 180) / 360, Y = 0.5 - Math.asinh(Math.tan(la)) / (2 * Math.PI);
    NL.nlRef.value.set(e, -n, Math.cos(P.gamma || 0), Math.sin(P.gamma || 0)); NL.nlLat.value.set(1 / (2 * Math.PI * R * Math.cos(la)), Math.tan(la) / R); NL.nlOn.value = 1;
    const want = [];
    this.lv.forEach((L, li) => {
      const N = 2 ** L.z, tx = X * N, ty = Y * N, bx = Math.floor(tx - L.n / 2 + 0.5), by = Math.floor(ty - L.n / 2 + 0.5), mod = (a) => ((a % L.n) + L.n) % L.n; NL.nlT.value[li].set(mod(bx) + tx - bx, mod(by) + ty - by, L.n);
      if (L.bx === undefined || Math.abs(bx - L.bx) + Math.abs(by - L.by) > L.n / 2) { this.clear(L); this.ready = this.ready.filter((r) => r.L !== L); for (const [id, j] of this.jobs) if (j.L === L) j.key = ''; }   // moved somewhere else altogether
      L.bx = bx; L.by = by; if (this.busy >= 6) return;
      for (let j = 0; j < L.n; j++) for (let i = 0; i < L.n; i++) { const x = bx + i, y = by + j; if (y < 0 || y >= N) continue; const k = mod(y) * L.n + mod(x), key = x + '/' + y, c = L.cell[k]; if (c && c.key === key && !(c.bad && performance.now() - c.bad > 20000)) continue; want.push({ L, i: k, key, x: ((x % N) + N) % N, y, w: (2 - li) * 4 + Math.hypot(x + 0.5 - tx, y + 0.5 - ty) }); }
    });
    want.sort((a, b) => a.w - b.w);
    for (const j of want) { if (this.busy >= 6) break; const id = ++this.seq; j.L.cell[j.i] = { key: j.key }; this.jobs.set(id, j); this.busy++; this.w.postMessage({ id, kind: j.L.kind, z: j.L.z, x: j.x, y: j.y, S: j.L.S }); }
    const r = this.ready.shift(); if (r) {   // one tile a frame to the graphics card
      if (r.L.cell[r.i]?.key === r.key) { const t = this.src ??= new THREE.Texture(); t.image = r.bmp; t.generateMipmaps = false; t.flipY = false; renderer.copyTextureToTexture(t, r.L.rt.texture, null, new THREE.Vector2((r.i % r.L.n) * r.L.S, Math.floor(r.i / r.L.n) * r.L.S)); r.L.cell[r.i].mean = r.mean; this.stat.loaded++; }
      r.bmp.close();
    }
    if (((this.fr = (this.fr || 0) + 1) & 31) === 0) { const L = this.lv[2], N = 2 ** L.z, tx = X * N, ty = Y * N, x = Math.floor(tx), y = Math.floor(ty), c = L.cell[(((y % L.n) + L.n) % L.n) * L.n + (((x % L.n) + L.n) % L.n)]; if (c?.mean) this.lit = c.mean[Math.floor((ty - y) * 16) * 16 + Math.floor((tx - x) * 16)] / 255; }   // how lit the ground below is (for the glow on the clouds)
  }
}
