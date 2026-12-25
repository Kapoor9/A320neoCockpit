// Runways, taxiways, aprons and their paint, built from the airport data (airport.js).
// Runway markings follow ICAO Annex 14 (threshold "piano keys", designators, touchdown zone and aiming point,
// centreline 30 m / gap 20 m, side stripes, displaced-threshold arrows); they are drawn per pixel in the runway's own
// frame, so they stay sharp at any distance. Taxiways: yellow centreline and edge lines, holding-position markings
// (two solid, two dashed lines) at every runway holding point, stand lead-in lines, stop bars and stand numbers.
import * as THREE from 'three';
import { RUNWAYS, NET, STANDS, APRONS } from './airport.js';
import { worldMaterial } from './shade.js';
import { AF, AF_GLSL, airfieldMask } from './airfieldMask.js';
import { standDecal, SD_GLSL } from './standDecal.js';

const V = (e, n, y = 0) => new THREE.Vector3(e, y, -n);
export const SHORT = (name) => name.replace(/^(Echo|Bravo|Charlie|Papa|Delta|Kilo|Golf|Mike|Tango|Sierra|Juliet|Romeo|X-ray|Yankee)\b ?/, (m, w) => ({ 'X-ray': 'X' })[w] || w[0]).replace(' ', '');

// ------------------------------------------------------------------ runway designators, drawn once into a texture
function designatorAtlas() {
  const ends = RUNWAYS.flatMap((r) => [r.le, r.he]), cw = 128, ch = 224;
  const cv = document.createElement('canvas'); cv.width = cw * ends.length; cv.height = ch; const c = cv.getContext('2d');
  c.fillStyle = '#000'; c.fillRect(0, 0, cv.width, cv.height); c.fillStyle = '#fff'; c.textAlign = 'center'; c.textBaseline = 'middle';
  const cells = {};
  ends.forEach((e, i) => {
    const num = e.slice(0, 2), let_ = e.slice(2), x = i * cw + cw / 2;
    c.font = "600 110px 'Barlow Semi Condensed', 'Arial Narrow', sans-serif";
    c.save(); c.translate(x, 52); c.scale(0.95, 1.0); c.fillText(num, 0, 0); c.restore();   // number: far side (top of the cell)
    if (let_) { c.save(); c.translate(x, 172); c.fillText(let_, 0, 0); c.restore(); }      // letter: nearer the threshold
    cells[e] = [i / ends.length, 1 / ends.length];
  });
  const t = new THREE.CanvasTexture(cv); t.anisotropy = 8; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter;
  return { tex: t, cells };
}

// surfaces, per pixel: asphalt (aggregate, mottling, sealed repairs, fine cracks), concrete (slabs of slightly
// different tone, sealant joints, dirt along joints, stains); fine detail fades out before it can shimmer
export const PAVE = /* glsl */`
float asTar = 0.0;
vec3 asphalt(vec2 p){
  float f1 = detailFade(p, 0.05), f2 = detailFade(p, 0.25);
  vec3 c = vec3(0.185, 0.19, 0.2) * (0.8 + 0.24 * fbm(p * 0.05) + 0.12 * fbm(p * 0.6));
  c += vec3(0.07) * (h21(floor(p * 28.0)) - 0.5) * f1 + vec3(0.05) * (n21(p * 8.0) - 0.5) * f2;
  vec2 cell = floor(p / vec2(34.0, 15.0)), q = fract(p / vec2(34.0, 15.0));
  if (h21(cell) > 0.84) { vec2 lo = vec2(0.1 + 0.3 * h21(cell + 1.0), 0.15 + 0.3 * h21(cell + 2.0)), hi = lo + vec2(0.25 + 0.35 * h21(cell + 3.0), 0.3);
    float r = band(q.x, lo.x, hi.x) * band(q.y, lo.y, min(hi.y, 0.95)); c = mix(c, c * (0.68 + 0.1 * h21(cell + 4.0)), r);
    float edge = r * (1.0 - band(q.x, lo.x + 0.006, hi.x - 0.006) * band(q.y, lo.y + 0.012, min(hi.y, 0.95) - 0.012)); c = mix(c, vec3(0.07), edge * 0.8 * f2); }
  float cr = abs(fbm(p * 0.05 + 3.0) - 0.5) + (1.0 - f2); c *= 1.0 - 0.4 * (1.0 - smoothstep(0.003, 0.01, cr));
  // sealed cracks ("tar snakes"): wavy black bands of crack sealant, a few cm wide, glossier than the asphalt
  float sn = abs(fbm(p * 0.021 + 17.0) - 0.5), snd = sn * length(fwidth(p)) / max(fwidth(sn), 1e-6), snw = 0.045 + 0.04 * n21(p * 0.3);   // snd: metres from the crack
  float tar = (1.0 - smoothstep(snw, snw + max(length(fwidth(p)) * 0.7, 0.012), snd)) * smoothstep(0.55, 0.6, fbm(p * 0.008 + 3.3)) * f2;
  c = mix(c, vec3(0.03, 0.03, 0.032), tar * 0.9); asTar = tar;
  return c;
}
float pvRough; vec3 pvN;   // set by concrete(): per-pixel roughness and surface normal
vec3 concrete(vec2 p, float slab){
  vec2 pp = p / slab, cl = floor(pp), q = fract(pp);
  float f1 = detailFade(p, 0.03), f2 = detailFade(p, 0.12), f3 = detailFade(p, 0.5);
  float sh = h21(cl), sh2 = h21(cl + 5.3);
  // each slab poured on a different day: its own tone and a slight warm / cool cast; big weathered patches over it
  vec3 c = vec3(0.5, 0.495, 0.47) * (0.86 + 0.18 * sh) * mix(vec3(1.0), vec3(1.035, 1.0, 0.93), sh2);
  c *= 0.84 + 0.28 * fbm(p * 0.011) ;
  c *= 0.93 + 0.12 * fbm(p * 0.085 + sh * 9.0);
  // broom finish: fine streaks across each slab, direction alternating slab to slab
  float dir = step(0.5, h21(cl + 2.1));
  float broom = n21(vec2(mix(p.x, p.y, dir) * 38.0, mix(p.y, p.x, dir) * 1.4));
  c *= 1.0 + (broom - 0.5) * 0.07 * f1;
  // aggregate: light and dark stones in the surface
  float ag = h21(floor(p * 55.0));
  c += vec3(0.07) * (ag - 0.5) * f1; c *= 1.0 - 0.35 * step(0.982, ag) * f1;
  c += vec3(0.035) * (n21(p * 6.5) - 0.5) * f2;
  // joints: dirt gathered along them, chipped edges here and there, a dark sealant line of uneven width
  float dj = min(min(q.x, 1.0 - q.x), min(q.y, 1.0 - q.y)) * slab;
  float jw = 0.006 + 0.006 * n21(p * 2.7);
  float joint = 1.0 - smoothstep(jw, jw + max(fwidth(dj), 0.004), dj);
  c *= 0.85 + 0.15 * smoothstep(0.0, 0.45 + 0.5 * n21(p * 1.3), dj);
  float chip = step(0.74, n21(p * 3.6)) * (1.0 - smoothstep(0.0, 0.07, dj));
  c = mix(c, c * 0.62, chip * f2);
  c = mix(c, vec3(0.12, 0.12, 0.125), joint * mix(0.15, 0.6, f3));
  // hairline cracks across some slabs
  float hasCr = step(0.72, h21(cl + 11.0));
  float cr = abs(n21(p * 0.8 + cl * 3.1) - 0.5) + abs(n21(p * 2.6 + cl) - 0.5) * 0.35;
  c *= 1.0 - hasCr * 0.5 * (1.0 - smoothstep(0.004, 0.018, cr)) * f2;
  // stains: oil and hydraulic fluid (darker, a touch glossy), rust streaks, rubber smears
  float oil = smoothstep(0.64, 0.84, fbm(p * 0.33 + 9.0)) * (0.5 + 0.5 * n21(p * 1.7));
  c *= 1.0 - 0.42 * oil * f3;
  float rust = smoothstep(0.74, 0.9, fbm(p * 0.19 + 21.0)); c = mix(c, c * vec3(1.06, 0.9, 0.74), rust * 0.45);
  pvRough = clamp(0.7 - 0.3 * oil - 0.06 * broom * f1 + 0.08 * joint, 0.32, 0.88);   // worn concrete has a dull sheen: a soft glare towards a low sun
  // surface: grain from the aggregate and broom marks, edges of each slab rounded off slightly
  vec2 g = vec2(n21(p * 8.0) - 0.5, n21(p * 8.0 + 3.7) - 0.5) * 0.14 * f2 + vec2(broom - 0.5) * 0.05 * f1 * vec2(1.0 - dir, dir);
  vec2 e = vec2(q.x < 0.5 ? 1.0 : -1.0, q.y < 0.5 ? 1.0 : -1.0) * (1.0 - smoothstep(0.0, 0.05, dj)) * 0.25 * f2;
  pvN = normalize(vec3(g.x + (min(q.x, 1.0 - q.x) < min(q.y, 1.0 - q.y) ? e.x : 0.0), 1.0, g.y + (min(q.y, 1.0 - q.y) <= min(q.x, 1.0 - q.x) ? e.y : 0.0)));
  return c;
}
// apron floodlight masts on a rough grid: pools of warm light at night, dark between them
float floods(vec2 p){ vec2 c = floor(p / 110.0), f = fract(p / 110.0) - 0.5 - (vec2(h21(c), h21(c + 4.0)) - 0.5) * 0.35; return exp(-dot(f, f) * 22.0); }
vec3 bump(vec2 p, float k){ float f = detailFade(p, 0.15) * k; return normalize(vec3((n21(p * 6.0) - 0.5) * f, 1.0, (n21(p * 6.0 + 3.7) - 0.5) * f)); }
`;

const RUNWAY_FRAG = /* glsl */`
  float s = vRs.x, d = vRs.y, h = W * 0.5, ad = abs(d);
  // asphalt: grain, darker rubber along the touchdown zones, a slightly lighter, worn centre
  vec3 asph = asphalt(vec2(s, d) + vec2(L * 0.37));
  asph *= 0.97 + 0.06 * band(fract(d / 0.04), 0.0, 0.5) * detailFade(vec2(s, d), 0.06);   // transverse grooving shows as fine texture
  float tdz = max(band(s, dLe + 250.0, dLe + 1300.0), band(s, L - dHe - 1300.0, L - dHe - 250.0)) + 0.35 * band(s, dLe, L - dHe);
  float rub = clamp(tdz, 0.0, 1.0) * smoothstep(14.0, 2.5, ad) * (0.55 + 0.45 * fbm(vec2(s * 0.02, d * 0.9)));
  rub *= 0.5 + 0.5 * smoothstep(0.3, 0.7, n21(vec2(s * 0.004, d * 0.35)));
  asph = mix(asph, vec3(0.05, 0.05, 0.055), rub * 0.75);
  vec3 col = asph; float pad = 1.0 - band(s, 0.0, L);   // blast pads beyond the ends
  float paint = 0.0, yel = 0.0;
  // side stripes
  paint += band(ad, h - 0.9, h) * (1.0 - pad);
  // both ends: local coordinates from each threshold looking down the runway
  for (int k = 0; k < 2; k++) {
    float sl = k == 0 ? s : L - s, dl = k == 0 ? d : -d, thr = k == 0 ? dLe : dHe;
    vec4 cell = k == 0 ? cellLe : cellHe;
    float t = sl - thr;
    // threshold piano keys
    float nk = W > 50.0 ? 8.0 : 6.0, ka = abs(dl) - 1.8;
    paint += band(t, 6.0, 36.0) * band(ka, 0.0, nk * 3.6 - 1.8) * band(fract(ka / 3.6), 0.0, 0.5);
    // designator (number and letter) from the atlas
    if (t > 48.0 && t < 69.0 && abs(dl) < 6.0) {
      vec2 uv = vec2(cell.x + cell.y * ((-dl + 6.0) / 12.0), (t - 48.0) / 21.0);
      paint += texture2D(atlas, uv).r;
    }
    // aiming point and touchdown zone bars
    float ap0 = W > 50.0 ? 11.25 : 9.0;
    paint += band(t, 400.0, 460.0) * band(abs(dl), ap0, ap0 + 10.0);
    for (int j = 0; j < 6; j++) {
      float at = j < 2 ? 150.0 + float(j) * 150.0 : 600.0 + float(j - 2) * 150.0;
      float nbar = j < 2 ? 3.0 : (j < 4 ? 2.0 : 1.0);
      float bx = abs(dl) - ap0;
      paint += band(t, at, at + 22.5) * band(bx, 0.0, nbar * 3.3 - 1.5) * band(fract(bx / 3.3), 0.0, 0.545);
    }
    // displaced threshold: transverse bar and arrows on the centreline before it
    if (thr > 1.0) {
      paint += band(t, -1.8, 0.0) * band(abs(dl), 0.0, h - 1.0);
      float a = mod(t + 1000.0, 60.0), cl = band(abs(dl), 0.0, 0.45) * band(a, 20.0, 50.0) * band(t, -thr, -2.0);
      float head = band(a, 50.0, 60.0) * band(abs(dl), max(0.0, (a - 50.0) * 0.45 - 0.5), (a - 50.0) * 0.45 + 0.5) * band(t, -thr, -2.0);
      paint += cl + head;
    }
    // blast pad chevrons (yellow)
    if (sl < 0.0) yel += band(fract((-sl + abs(dl) * 0.6) / 30.0), 0.0, 0.1) * band(abs(dl), 0.0, h - 1.0);
  }
  // centreline: 30 m stripes, 20 m gaps, between the designators
  float c0 = dLe + 75.0, c1 = L - dHe - 75.0;
  paint += band(ad, 0.0, 0.45) * band(s, c0, c1) * band(mod(s - c0, 50.0), 0.0, 30.0);
  paint = clamp(paint, 0.0, 1.0) * (0.78 + 0.22 * fbm(vec2(s, d) * 1.7)) * (1.0 - rub * 0.7);
  col = mix(col, vec3(0.82, 0.83, 0.82), paint);
  col = mix(col, vec3(0.78, 0.6, 0.12), clamp(yel, 0.0, 1.0) * 0.85);
  alb = col; rough = mix(mix(0.7, 0.48, rub), 0.55, paint);   // polished by tyres: the runway glares into the sun
  nrm = bump(vec2(s, d), 0.12);
  // the glass beads in the paint: retroreflective, they sparkle back at you in your own landing and taxi lights
  if (paint > 0.1 && olOn > 0.5) { float bead = step(0.93, h21(floor(vec2(s, d) * 55.0))) * detailFade(vec2(s, d), 0.03);
    emis += ownLight(vec3(1.0), vec3(0.0, 1.0, 0.0), 0.9, vW) * bead * paint * 2.5; }
  // inset lights, flush in the surface (by day: a polished steel rim round a dark prism lens): the centreline
  // every 15 m (0.6 m off the painted line), and the touchdown-zone barrettes - three lights each side, every 30 m
  // over the first 900 m from each threshold
  { float fade = detailFade(vec2(s, d), 0.08);
    float cs = mod(s + 7.5, 15.0) - 7.5, r1 = length(vec2(cs, d - 0.6));
    float lamp = r1;
    for (int k = 0; k < 2; k++) {
      float t = (k == 0 ? s - dLe : L - dHe - s), dd = k == 0 ? d : -d;
      if (t > 0.0 && t < 900.0) { float rs = mod(t, 30.0) - 15.0, ax = abs(dd) - 9.0;
        if (ax > -0.4 && ax < 3.4) { float bx = mod(ax + 0.75, 1.5) - 0.75; lamp = min(lamp, length(vec2(rs, bx))); } }
    }
    float rim = band(lamp, 0.13, 0.2) * fade, lens = (1.0 - smoothstep(0.12, 0.135, lamp)) * fade;
    alb = mix(alb, vec3(0.5, 0.51, 0.52), rim); rough = mix(rough, 0.28, rim);
    alb = mix(alb, vec3(0.03, 0.035, 0.04), lens); rough = mix(rough, 0.08, lens); }
`;

// a ribbon along a polyline (E/N points) at height y; per-vertex (along, across, junction distance)
function ribbon(pts, w, y, extra = () => 0) {
  const pos = [], tw = [], idx = []; let along = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    let tx = b[0] - a[0], ty = b[1] - a[1]; const tl = Math.hypot(tx, ty) || 1; tx /= tl; ty /= tl;
    let nx = -ty, ny = tx, mit = 1;
    if (i > 0 && i < pts.length - 1) {   // mitred join
      const ux = p[0] - a[0], uy = p[1] - a[1], ul = Math.hypot(ux, uy) || 1, n1 = [-uy / ul, ux / ul];
      mit = 1 / Math.max(0.5, n1[0] * nx + n1[1] * ny);
    }
    if (i > 0) along += Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]);
    for (const sd of [-1, 1]) { pos.push(p[0] + nx * sd * w * 0.5 * mit, y, -(p[1] + ny * sd * w * 0.5 * mit)); tw.push(along, sd * w * 0.5, extra(i, along)); }
    if (i > 0) { const k = i * 2; idx.push(k - 2, k, k - 1, k - 1, k, k + 1); }
  }
  return { pos, tw, idx, len: along };
}
// Many strips into one mesh, straight into its final arrays (a generator: it can pause between strips)
function* mergeSteps(parts) {
  let nv = 0, ni = 0; for (const p of parts) { nv += p.pos.length; ni += p.idx.length; }
  const pos = new Float32Array(nv), at = new Float32Array(nv), nor = new Float32Array(nv), idx = nv / 3 > 65535 ? new Uint32Array(ni) : new Uint16Array(ni); let v = 0, k = 0, w = 0;
  yield; for (const p of parts) { pos.set(p.pos, v); at.set(p.tw, v); const o = v / 3, I = p.idx; for (let i = 0; i < I.length; i++) idx[k++] = I[i] + o; v += p.pos.length; if ((w += p.pos.length) > 60000) { w = 0; yield; } }
  for (let i = 1; i < nv; i += 3) nor[i] = 1; yield;
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (let i = 0; i < nv; i += 3) { const x = pos[i], z = pos[i + 2]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z; }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('tw', new THREE.BufferAttribute(at, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3((x0 + x1) / 2, 0, (z0 + z1) / 2), nv ? Math.hypot(x1 - x0, z1 - z0) / 2 + 1 : 0); yield; return g;
}

// Flat layers on the ground: always painted in the same order, right after the ground itself (renderOrder -5), and none of
// them writes depth, so two of them can never fight over a pixel, near or far. Everything that stands on them is drawn later.
// (the offset only has to beat the ground 15 cm below, at any distance; blend: soft-edged paint, still in this order)
function flat(mesh, layer, blend = false) {
  const m = mesh.material; mesh.renderOrder = -4.9 + layer * 0.1; m.depthWrite = false; m.polygonOffset = true; m.polygonOffsetFactor = -6; m.polygonOffsetUnits = -48;
  if (blend) { m.blending = THREE.CustomBlending; m.blendSrc = THREE.SrcAlphaFactor; m.blendDst = THREE.OneMinusSrcAlphaFactor; }
  return mesh;
}
export const TAXI_EDGE = [];   // where the blue edge lights stand: along the outline of the paved area (lights.js)

export function buildPavement() { AF.afMask.value = airfieldMask(); const g = new THREE.Group(); g.name = 'pavement'; for (const _ of pavementSteps(g)); return g; }
// the same in small pieces (handover.js takes a few milliseconds of it a frame)
export function* pavementSteps(group) {
  TAXI_EDGE.length = 0;
  // ---------------- runways (with 60 m blast pads), one mesh each, markings in the shader
  const atlas = designatorAtlas();
  for (const r of RUNWAYS) {
    const pad = 60, pos = [], rs = [], idx = [], h = r.w / 2 + 1.5, N = 80;
    for (let i = 0; i <= N; i++) {
      const s = -pad + ((r.len + 2 * pad) * i) / N;
      for (const d of [-h, h]) { const p = r.P(s, d); pos.push(p[0], 0.06, -p[1]); rs.push(s, d); }
      if (i) { const k = i * 2; idx.push(k - 2, k, k - 1, k - 1, k, k + 1); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('rs', new THREE.Float32BufferAttribute(rs, 2)); g.setIndex(idx);
    g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(pos.length).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    const m = worldMaterial({ name: 'runway ' + r.id, attributes: 'attribute vec2 rs;', varyings: 'varying vec2 vRs;', vert: 'vRs = rs;', polygonOffset: 3,
      uniforms: { L: { value: r.len }, W: { value: r.w }, dLe: { value: r.dLe }, dHe: { value: r.dHe }, atlas: { value: atlas.tex },
        cellLe: { value: new THREE.Vector4(...atlas.cells[r.le], 0, 0) }, cellHe: { value: new THREE.Vector4(...atlas.cells[r.he], 0, 0) } },
      decl: 'uniform float L, W, dLe, dHe; uniform sampler2D atlas; uniform vec4 cellLe, cellHe;' + PAVE, frag: RUNWAY_FRAG });
    const mesh = new THREE.Mesh(g, m); mesh.name = 'runway ' + r.id; group.add(flat(mesh, 3));
  }
  yield;

  // ---------------- taxiways. Everything flat is laid in a fixed order (see flat() above): paved shoulders, then the
  // asphalt, then the runways, then the paint. Overlapping pieces are the same asphalt in the same order every frame, so
  // junctions neither flicker nor cut each other's lines; the edge lines follow only the outline of the whole paved area.
  const taxiParts = [], shParts = [], paintTaxi = [], apronParts = [];
  const inPoly = (p, P) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) if ((P[i][1] > p[1]) !== (P[j][1] > p[1]) && p[0] < ((P[j][0] - P[i][0]) * (p[1] - P[i][1])) / (P[j][1] - P[i][1]) + P[i][0]) c = !c; return c; };
  const boxes = APRONS.map((P) => [Math.min(...P.map((q) => q[0])), Math.max(...P.map((q) => q[0])), Math.min(...P.map((q) => q[1])), Math.max(...P.map((q) => q[1]))]);
  const onApron = (p) => APRONS.some((P, i) => p[0] > boxes[i][0] && p[0] < boxes[i][1] && p[1] > boxes[i][2] && p[1] < boxes[i][3] && inPoly(p, P));
  const onRunway = (p, m = 1.5) => RUNWAYS.some((r) => { const [s, d] = r.S(p); return s > -60 && s < r.len + 60 && Math.abs(d) < r.w / 2 + m; });
  const HW = 11.5, SH = 9;   // half width of the taxiway (75 ft and a bit), width of the paved shoulder beside it
  const dense = (P, step) => { const out = []; for (let i = 0; i < P.length - 1; i++) { const a = P[i], b = P[i + 1], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step)); for (let k = 0; k < n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]); } out.push(P[P.length - 1]); return out; };
  // round the corners a polyline has (the data turns sharply in places; tyres do not)
  const soften = (P) => { if (P.length < 3) return P; const o = [P[0]]; for (let i = 1; i < P.length - 1; i++) { const a = P[i - 1], b = P[i], c = P[i + 1], u = [b[0] - a[0], b[1] - a[1]], v = [c[0] - b[0], c[1] - b[1]], lu = Math.hypot(...u) || 1, lv = Math.hypot(...v) || 1, cs = (u[0] * v[0] + u[1] * v[1]) / (lu * lv);
      if (cs > 0.996) { o.push(b); continue; } const t = Math.min(lu * 0.45, lv * 0.45, 26), p0 = [b[0] - (u[0] / lu) * t, b[1] - (u[1] / lu) * t], p1 = [b[0] + (v[0] / lv) * t, b[1] + (v[1] / lv) * t]; for (let k = 0; k <= 6; k++) { const q = k / 6, w = 1 - q; o.push([w * w * p0[0] + 2 * w * q * b[0] + q * q * p1[0], w * w * p0[1] + 2 * w * q * b[1] + q * q * p1[1]]); } } o.push(P[P.length - 1]); return o; };
  const lines = [];   // every centreline: { pts, taxi }
  const isTaxi = (e) => e.kind !== 'stand' && e.kind !== 'runway';
  for (const e of NET.edges) if (isTaxi(e)) lines.push({ pts: soften(e.pts), name: e.name });
  // curved turn-offs at the junctions: an arc between every pair of taxiways that meet at an angle
  for (const n of NET.nodes) {
    const es = n.edges.map((i) => NET.edges[i]).filter(isTaxi); if (es.length < 3) continue;
    const out = es.map((e) => { const P = e.a === n.id ? e.pts : [...e.pts].reverse(), q = P[1], l = Math.hypot(q[0] - P[0][0], q[1] - P[0][1]) || 1; return { u: [(q[0] - P[0][0]) / l, (q[1] - P[0][1]) / l], l }; });
    for (let i = 0; i < out.length; i++) for (let j = i + 1; j < out.length; j++) {
      const a = out[i], b = out[j], ang = Math.acos(Math.max(-1, Math.min(1, a.u[0] * b.u[0] + a.u[1] * b.u[1]))), defl = Math.PI - ang; if (defl < 0.35 || defl > 2.3) continue;
      const t = Math.min(38 * Math.tan(defl / 2), a.l * 0.9, b.l * 0.9, 60); if (t < 9) continue;
      const p0 = [n.p[0] + a.u[0] * t, n.p[1] + a.u[1] * t], p1 = [n.p[0] + b.u[0] * t, n.p[1] + b.u[1] * t], pts = []; for (let k = 0; k <= 10; k++) { const q = k / 10, w = 1 - q; pts.push([w * w * p0[0] + 2 * w * q * n.p[0] + q * q * p1[0], w * w * p0[1] + 2 * w * q * n.p[1] + q * q * p1[1]]); }
      lines.push({ pts, name: 'turn', turn: true });
    }
  }
  // segment grid, to ask how far a point is from the nearest taxiway centreline
  const CELL = 40, grid = new Map(), key = (x, y) => x * 100003 + y;
  lines.forEach((L, li) => { if (L.turn) L.pts.t = true; for (let i = 0; i < L.pts.length - 1; i++) { const a = L.pts[i], b = L.pts[i + 1], x0 = Math.floor((Math.min(a[0], b[0]) - 14) / CELL), x1 = Math.floor((Math.max(a[0], b[0]) + 14) / CELL), y0 = Math.floor((Math.min(a[1], b[1]) - 14) / CELL), y1 = Math.floor((Math.max(a[1], b[1]) + 14) / CELL);
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) { const k = key(x, y); let g = grid.get(k); if (!g) grid.set(k, (g = [])); g.push(li, a, b); } } });
  const inside = (p, own, r) => { const g = grid.get(key(Math.floor(p[0] / CELL), Math.floor(p[1] / CELL))); if (!g) return false; for (let i = 0; i < g.length; i += 3) { if (g[i] === own) continue; const a = g[i + 1], b = g[i + 2], dx = b[0] - a[0], dy = b[1] - a[1], q = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1))); if (Math.hypot(p[0] - a[0] - dx * q, p[1] - a[1] - dy * q) < r) return true; } return false; };
  const strip = (pts, side, o0, o1) => {   // the band between two offsets beside a line
    const pos = [], tw = [], idx = []; let al = 0;
    for (let i = 0; i < pts.length; i++) { const p = pts[i], a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / l, ny = (b[0] - a[0]) / l; if (i) al += Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]);
      for (const o of side > 0 ? [o0, o1] : [-o1, -o0]) { pos.push(p[0] + nx * o, 0.05, -(p[1] + ny * o)); tw.push(al, o, 0); } if (i) { const k = i * 2; idx.push(k - 2, k, k - 1, k - 1, k, k + 1); } }
    return { pos, tw, idx };
  };
  const runsOf = (pts, ok) => { const out = []; let cur = []; for (const p of pts) { if (ok(p)) cur.push(p); else { if (cur.length > 1) out.push(cur); cur = []; } } if (cur.length > 1) out.push(cur); return out; };
  yield; const lay = (L, li) => {
    const lane = /^(Tango|Sierra|Juliet)$/.test(L.name); if (lane) { apronParts.push(ribbon(dense(L.pts, 25), 26, 0.05, () => 1e4)); return; }
    const P = dense(L.pts, L.turn ? 4 : 8);
    for (const run of runsOf(P, (p) => !onApron(p))) { taxiParts.push(ribbon(run, HW * 2, 0.05)); for (const sd of [-1, 1]) shParts.push(strip(run, sd, HW - 0.5, HW + SH)); }
    for (const run of runsOf(dense(L.pts, 3), (p) => !onRunway(p, 0.5))) paintTaxi.push(ribbon(run, 0.62, 0.05, (i) => (onApron(run[i]) ? 1 : 0)));   // centreline, with a black border on concrete
    // double yellow edge line, only where no other taxiway, apron or runway continues beyond it
    const F = dense(L.pts, 3), side = (sd) => { let cur = []; const flush = () => { if (cur.length > 1) paintTaxi.push(ribbon(cur, 0.62, 0.05, () => 2)); cur = []; };
      for (let i = 0; i < F.length; i++) { const p = F[i], a = F[Math.max(0, i - 1)], b = F[Math.min(F.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, o = sd * (HW - 0.7), q = [p[0] - ((b[1] - a[1]) / l) * o, p[1] + ((b[0] - a[0]) / l) * o];
        if (onApron(q) || onRunway(q, 6) || inside(q, li, HW - 0.4)) flush(); else { cur.push(q); eg += 3; if (eg >= 45) { eg = 0; const k = (HW + 1.6) / (HW - 0.7), x = [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k]; if (!inside(x, li, HW + 2)) TAXI_EDGE.push(x); } } } flush(); };
    let eg = 20; side(1); eg = 20; side(-1);
  };
  for (let i = 0; i < lines.length; i++) { lay(lines[i], i); if (i % 3 === 2) yield; }
  for (const n of NET.nodes) {   // the middle of a junction
    const k3 = n.edges.filter((e) => isTaxi(NET.edges[e])).length; if (k3 < 3 || onApron(n.p)) continue;
    const pos = [n.p[0], 0.05, -n.p[1]], tw = [0, 99, 0], idx = [], K = 24;
    for (let k = 0; k <= K; k++) { const a = (k / K) * Math.PI * 2; pos.push(n.p[0] + Math.cos(a) * 14, 0.05, -(n.p[1] + Math.sin(a) * 14)); tw.push(0, 99, 0); if (k) idx.push(0, k, k + 1); }
    taxiParts.push({ pos, tw, idx });
  }
  const TAXI_FRAG = /* glsl */`
    float al = vTw.x, ac = vTw.y, jd = vTw.z, aac = abs(ac);
    vec3 col = asphalt(vW.xz) * 1.08;
    // where the wheels actually run: the nose gear on the centreline, the main gears ~3.8 m either side (A320/737
    // track 7.6 m) and wider bodies further out; rubber gum and polish build up in those bands, patchily
    float wob = (n21(vec2(al * 0.011, 3.0)) - 0.5) * 0.9;   // pilots never sit exactly on the line
    float tyre = smoothstep(1.3, 0.2, abs(ac - wob)) * 0.9 + smoothstep(1.1, 0.25, abs(aac - 3.8 - wob * 0.5)) + 0.55 * smoothstep(1.1, 0.25, abs(aac - 5.6 - wob * 0.5));
    tyre = min(tyre, 1.0) * (0.45 + 0.55 * n21(vec2(al * 0.05, ac * 1.3))) * step(ac, 90.0);
    col = mix(col, vec3(0.06, 0.06, 0.065), tyre * 0.42);
    // centreline lights (green at night) flush every 30 m: a steel rim round the lens
    float lp = length(vec2(mod(al + 15.0, 30.0) - 15.0, ac)) + (ac > 90.0 ? 99.0 : 0.0), lf = detailFade(vW.xz, 0.08);
    col = mix(col, vec3(0.5, 0.51, 0.52), band(lp, 0.1, 0.16) * lf); col = mix(col, vec3(0.04, 0.06, 0.05), (1.0 - smoothstep(0.09, 0.1, lp)) * lf);
    alb = col; rough = mix(0.72, 0.5, tyre); nrm = bump(vW.xz, 0.12);`;
  // the paved shoulders: thinner, paler, older asphalt, never driven on; dust and grass creep in from the outside
  const SHOULDER_FRAG = /* glsl */`
    float o = (abs(vTw.y) - 11.0) / 9.5; vec3 col = asphalt(vW.xz + 37.0) * vec3(1.32, 1.29, 1.22);
    float dirt = smoothstep(0.55, 1.0, o + 0.35 * (fbm(vW.xz * 0.35) - 0.5)); col = mix(col, vec3(0.2, 0.185, 0.13), dirt * 0.55);
    col *= 1.0 - 0.25 * smoothstep(0.08, 0.0, o);   // the joint against the taxiway
    alb = col; rough = 0.85; nrm = bump(vW.xz, 0.16);`;
  // the paint on its own: centreline (0; 1 = on concrete, with a black border) and double edge line (2)
  const LINE_FRAG = /* glsl */`
    float a = abs(vTw.y), px = max(fwidth(vTw.y), 1e-4), k = vTw.z, y;
    if (k > 1.5) y = smoothstep(px, -px, abs(a - 0.19) - 0.075); else y = smoothstep(px, -px, a - 0.075);
    float far = smoothstep(0.05, 0.5, px), blk = k > 0.5 && k < 1.5 ? smoothstep(px, -px, a - 0.24) * (1.0 - far) : 0.0;
    y = mix(y, k > 1.5 ? 0.48 : 0.24, far);   // far off the line is thinner than a pixel: its average, not a crawl of dots
    float w = 0.8 + 0.2 * fbm(vW.xz * 1.3); alpha = max(y * w, blk * 0.85); if (alpha < 0.01) discard;
    alb = mix(vec3(0.045), vec3(0.78, 0.6, 0.12), y / max(max(y, blk), 0.001)); rough = 0.55; nrm = bump(vW.xz, 0.08);
    if (olOn > 0.5) { float bead = step(0.93, h21(floor(vW.xz * 55.0))) * detailFade(vW.xz, 0.03); emis += ownLight(vec3(1.0, 0.85, 0.4), vec3(0.0, 1.0, 0.0), 0.9, vW) * bead * y * 2.5; }`;
  const tm = (name, frag, o = {}) => worldMaterial({ name, attributes: 'attribute vec3 tw;', varyings: 'varying vec3 vTw;', vert: 'vTw = tw;', polygonOffset: 2, decl: PAVE, frag, ...o });
  yield; if (shParts.length) group.add(flat(new THREE.Mesh(yield* mergeSteps(shParts), tm('taxiway shoulder', SHOULDER_FRAG)), 0));
  yield; group.add(flat(new THREE.Mesh(yield* mergeSteps(taxiParts), tm('taxiway', TAXI_FRAG)), 1));
  yield; group.add(flat(new THREE.Mesh(yield* mergeSteps(paintTaxi), tm('taxi lines', LINE_FRAG)), 4, true));

  yield;
  // ---------------- aprons: concrete slabs with joints, oil stains; floodlit at night
  const apronGeo = [];   // convex outlines (airport.js), drawn as fans
  for (const poly of APRONS) { const pos = [], tw = [], idx = []; poly.forEach(([e, n], i) => { pos.push(e, 0.035, -n); tw.push(0, 0, 0); if (i >= 2) idx.push(0, i - 1, i); }); apronGeo.push({ pos, tw, idx }); }
  const CONCRETE_FRAG = /* glsl */`
    vec2 p = vW.xz; vec3 col = concrete(p, 7.5);
    float yel = 0.0, tyre = 0.0;
    float blk = 0.0;
    if (vTw.y < 90.0 && abs(vTw.y) > 0.0) { float a = abs(vTw.y);
      yel = band(a, 0.0, 0.15) * (0.75 + 0.25 * fbm(p * 1.3));
      blk = band(a, 0.15, 0.3);   // FAA practice on light concrete: a black border so the yellow reads
      tyre = (smoothstep(1.2, 0.2, a) * 0.8 + smoothstep(1.0, 0.25, abs(a - 3.8))) * 0.3 * (0.5 + 0.5 * n21(p * 0.07)); }
    // what aircraft leave at the stands: oil and hydraulic drips under the engines and gear at the stop points,
    // the dark track of the lead-in line, fuel spill rings by the wing (airfieldMask.js, blue channel)
    { float sm = texture2D(afMask, afUV(p)).b;
      float blot = sm * (0.55 + 0.45 * fbm(p * 0.6)) * smoothstep(0.25, 0.75, fbm(p * 0.21 + 5.0) + sm * 0.4);
      col *= 1.0 - 0.55 * blot; pvRough = mix(pvRough, 0.35, blot); }
    col = mix(col, col * 0.55, tyre);
    col = mix(col, vec3(0.05), blk * 0.85);
    col = mix(col, vec3(0.78, 0.6, 0.12), yel);
    // our own stand at 6 cm a pixel (standDecal.js): rubber, paint, pit lids and the drain channel
    { vec4 sd = standLayer(vW); float gr = fbm(p * 2.3), wear = 0.7 + 0.3 * smoothstep(0.3, 0.7, fbm(p * 0.9 + 3.0));
      col *= 1.0 - 0.75 * sd.r * (0.7 + 0.3 * gr); pvRough = mix(pvRough, 0.42, sd.r * 0.8);
      float wp = sd.g * wear * (0.85 + 0.15 * gr), yp = sd.b * wear * (0.85 + 0.15 * gr);
      col = mix(col, vec3(0.8, 0.8, 0.78), wp); col = mix(col, vec3(0.8, 0.6, 0.11), yp); yel = max(yel, max(wp, yp));
      if (sd.a > 0.02) { vec2 dp = fract(p * 9.0) - 0.5; float dia = step(abs(dp.x) + abs(dp.y), 0.22);   // checker-plate steel
        vec3 st = vec3(0.3, 0.3, 0.31) * (0.75 + 0.35 * gr) * (1.0 + 0.25 * dia);
        col = mix(col, mix(vec3(0.03), st, smoothstep(0.55, 0.9, sd.a)), smoothstep(0.02, 0.4, sd.a)); pvRough = mix(pvRough, mix(0.9, 0.38, dia), sd.a); } }
    alb = col; rough = mix(pvRough, 0.6, yel); nrm = pvN; ao = contactAO(vW); emis = col * vec3(1.0, 0.84, 0.6) * 0.03 * night;   // (the floodlights are real lights now: shade.js floodLight)`;
  group.add(flat(new THREE.Mesh(yield* mergeSteps(apronGeo), worldMaterial({ name: 'apron', attributes: 'attribute vec3 tw;', varyings: 'varying vec3 vTw;', vert: 'vTw = tw;', polygonOffset: 1, uniforms: { ...AF, sdTex: { value: standDecal() } }, decl: PAVE + AF_GLSL + SD_GLSL, frag: CONCRETE_FRAG })), 2));
  if (apronParts.length) group.add(flat(new THREE.Mesh(yield* mergeSteps(apronParts), worldMaterial({ name: 'apron lanes', attributes: 'attribute vec3 tw;', varyings: 'varying vec3 vTw;', vert: 'vTw = tw;', polygonOffset: 2, uniforms: { ...AF, sdTex: { value: standDecal() } }, decl: PAVE + AF_GLSL + SD_GLSL, frag: CONCRETE_FRAG })), 2.5));

  yield;
  // ---------------- paint: holding-position markings, stand lead-in lines, stop bars
  const paint = { pos: [], col: [], idx: [] };
  const quad = (a, b, w, color) => {   // a line from a to b (E/N), w wide
    const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1, nx = (-dy / l) * w * 0.5, ny = (dx / l) * w * 0.5, k = paint.pos.length / 3;
    for (const [x, y] of [[a[0] + nx, a[1] + ny], [a[0] - nx, a[1] - ny], [b[0] - nx, b[1] - ny], [b[0] + nx, b[1] + ny]]) { paint.pos.push(x, 0.08, -y); paint.col.push(...color); }
    paint.idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
  };
  const YEL = [0.82, 0.63, 0.12], WHT = [0.86, 0.86, 0.85], RED = [0.62, 0.08, 0.06];
  for (const h of NET.holds) {
    const d = h.dir, t = [-d[1], d[0]], hw = 11.5;   // d: from the runway towards the taxiway side
    for (let k = 0; k < 4; k++) {
      const off = (k - 1.5) * 0.45, c = [h.p[0] + d[0] * off, h.p[1] + d[1] * off];
      if (k >= 2) quad([c[0] - t[0] * hw, c[1] - t[1] * hw], [c[0] + t[0] * hw, c[1] + t[1] * hw], 0.3, YEL);   // solid: taxiway side
      else for (let s = -hw; s < hw; s += 1.8) quad([c[0] + t[0] * s, c[1] + t[1] * s], [c[0] + t[0] * (s + 0.9), c[1] + t[1] * (s + 0.9)], 0.3, YEL);   // dashed: runway side
    }
    // mandatory instruction marking (red box) on the taxiway before the hold line
    const m0 = [h.p[0] + d[0] * 6, h.p[1] + d[1] * 6], m1 = [h.p[0] + d[0] * 9.5, h.p[1] + d[1] * 9.5];
    quad([m0[0] - t[0] * 4, m0[1] - t[1] * 4], [m0[0] + t[0] * 4, m0[1] + t[1] * 4], 0.6, RED); quad([m1[0] - t[0] * 4, m1[1] - t[1] * 4], [m1[0] + t[0] * 4, m1[1] + t[1] * 4], 0.6, RED);
  }
  for (const s of STANDS) {
    quad(s.laneAt, s.stop, 0.3, YEL);
    const dir = [s.stop[0] - s.laneAt[0], s.stop[1] - s.laneAt[1]], l = Math.hypot(...dir), u = [dir[0] / l, dir[1] / l], t = [-u[1], u[0]];
    quad([s.stop[0] - t[0] * 2.5, s.stop[1] - t[1] * 2.5], [s.stop[0] + t[0] * 2.5, s.stop[1] + t[1] * 2.5], 0.45, YEL);   // stop bar for the nose wheel
    for (const off of [-23, 23]) quad([s.stop[0] + t[0] * off, s.stop[1] + t[1] * off], [s.stop[0] + t[0] * off + u[0] * -45, s.stop[1] + t[1] * off + u[1] * -45], 0.25, RED);   // stand safety lines
    quad([s.stop[0] + u[0] * 3, s.stop[1] + u[1] * 3], [s.stop[0] + u[0] * 3 + t[0] * 0.01, s.stop[1] + u[1] * 3 + t[1] * 0.01], 0.01, WHT);
  }
  const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.Float32BufferAttribute(paint.pos, 3)); pg.setAttribute('color', new THREE.Float32BufferAttribute(paint.col, 3)); pg.setIndex(paint.idx);
  pg.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(paint.pos.length).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  group.add(flat(new THREE.Mesh(pg, worldMaterial({ name: 'paint', attributes: 'attribute vec3 color;', varyings: 'varying vec3 vC;', vert: 'vC = color;', polygonOffset: 4, frag: 'alb = vC * (0.72 + 0.28 * fbm(vW.xz * 1.5)); rough = 0.6;' })), 5));

  yield;
  // ---------------- stand numbers painted on the apron (yellow on black), one texture
  const sn = STANDS.length, cw = 64, ch = 48, cols = 32, rows = Math.ceil(sn / cols), cv = document.createElement('canvas'); cv.width = cw * cols; cv.height = ch * rows; const c = cv.getContext('2d');
  c.fillStyle = '#111'; c.fillRect(0, 0, cv.width, cv.height); c.fillStyle = '#d6a21c'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = "600 34px 'Barlow Semi Condensed', sans-serif";
  STANDS.forEach((s, i) => c.fillText(s.num || s.id, (i % cols) * cw + cw / 2, Math.floor(i / cols) * ch + 26));
  const tex = new THREE.CanvasTexture(cv); tex.anisotropy = 8;
  const npos = [], nuv = [], nidx = [];
  STANDS.forEach((s, i) => {
    const dir = [s.stop[0] - s.laneAt[0], s.stop[1] - s.laneAt[1]], l = Math.hypot(...dir), u = [dir[0] / l, dir[1] / l], t = [-u[1], u[0]];
    const c0 = [s.laneAt[0] + u[0] * 22, s.laneAt[1] + u[1] * 22], hw = 2.6, hh = 2.0, k = npos.length / 3;
    // readable for a pilot taxiing in (text upright when facing the stand)
    for (const [a, b, uu, vv] of [[-1, -1, 0, 0], [1, -1, 1, 0], [1, 1, 1, 1], [-1, 1, 0, 1]]) { const x = c0[0] + t[0] * -a * hw + u[0] * b * hh, y = c0[1] + t[1] * -a * hw + u[1] * b * hh; npos.push(x, 0.085, -y); nuv.push(((i % cols) + uu) / cols, 1 - (Math.floor(i / cols) + 1 - vv) / rows); }
    nidx.push(k, k + 1, k + 2, k, k + 2, k + 3);
  });
  const ng = new THREE.BufferGeometry(); ng.setAttribute('position', new THREE.Float32BufferAttribute(npos, 3)); ng.setAttribute('uv', new THREE.Float32BufferAttribute(nuv, 2)); ng.setIndex(nidx);
  ng.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(npos.length).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  group.add(flat(new THREE.Mesh(ng, worldMaterial({ name: 'stand numbers', varyings: 'varying vec2 vUv;', vert: 'vUv = uv;', uniforms: { tex: { value: tex } }, decl: 'uniform sampler2D tex;', polygonOffset: 5, frag: 'alb = texture2D(tex, vUv).rgb;' })), 6));
}
