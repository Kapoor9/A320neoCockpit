// The overhead's panels and controls, modelled part by part from photographs of the aircraft.
//
// A panel is one painted plate. Its engraving lives in a two-channel mask (white lettering, green flow lines, and
// where both are full the amber light leaking round a pushbutton), drawn at about 5 px per mm. The shader takes four
// samples per pixel and re-sharpens the edges when the camera is close, so letters stay crisp at any distance; the
// paint itself, the grime and the soft contact shadows come from the shader and a small second texture.
// Units: metres. Panels face +Z, +Y = top as read. Sizes marked mm are millimetres.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/RoundedBoxGeometry.js';
import { addGrain } from '../surface.js';
import { CONTROLS, INTEGRAL, KORRY } from './panel.js';

const MM = 0.001, PPM = 5200, AO = 900;
export const ENGRAVED = '"Engraved", "Panel", Arial, sans-serif';
const CAP = 736 / 1024;   // capital height of the font, as a part of its size
const shared = {};
const once = (k, f) => (shared[k] ??= f());
const std = (o) => new THREE.MeshStandardMaterial(o);
const mesh = (g, m, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.castShadow = true; o.receiveShadow = true; return o; };

export const PAINT = 0x5e6879;   // the blue-grey of the panels

// By day the overhead is lit mostly by light that has bounced off the sunlit seats, floor and glareshield, coming up from
// ahead and below. The scene's lamps cannot do that; skyocc.js adds it, and this marks the materials that hang up there
export function dayLift(mat, gloss = 1) {
  mat.userData.lift = true; if (gloss >= 1) return mat;
  const prev = mat.onBeforeCompile, key = mat.customProgramCacheKey ? mat.customProgramCacheKey() : '';   // lenses: hardly any glint from the lamps
  mat.onBeforeCompile = (sh, r) => { prev?.call(mat, sh, r); sh.fragmentShader = sh.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        reflectedLight.directSpecular *= ${gloss.toFixed(2)};`); };
  mat.customProgramCacheKey = () => key + '|gloss' + gloss; return mat;
}

// ------------------------------------------------------------------ materials
const mats = () => once('mats', () => {
  const m = {
    black: std({ color: 0x141619, roughness: 0.34 }),                       // pushbutton housings, guards' hinges
    rubber: std({ color: 0x131416, roughness: 0.62 }),
    white: addGrain(std({ color: 0xa9a8a2, roughness: 0.46 }), 'plastic'),                       // moulded grey-white selector knobs
    skirt: addGrain(std({ color: 0x97979a, roughness: 0.42 }), 'plastic'),
    steel: std({ color: 0x9aa1a6, roughness: 0.33, metalness: 0.85 }),      // fasteners
    slot: std({ color: 0x08090a, roughness: 0.9 }),
    nickel: std({ color: 0xb4aca1, roughness: 0.33, metalness: 0.6 }),     // switch levers: satin nickel
    red: std({ color: 0xa8231c, roughness: 0.42 }),
    flap: std({ color: 0xc23b30, roughness: 0.5 }),                         // red plastic guards, a little paler
    index: std({ color: 0xe9e4da, roughness: 0.5, emissive: 0x000000 }),    // lit index lines on the knobs
    indexMain: std({ color: 0xe9e4da, roughness: 0.5, emissive: 0x000000 }), clear: new THREE.MeshPhysicalMaterial({ color: 0xc9cfd2, roughness: 0.12, transparent: true, opacity: 0.28, depthWrite: false }),
    brown: std({ color: 0x2a2522, roughness: 0.7 }),
    plug: std({ color: 0x737c82, roughness: 0.6 }),
  };
  INTEGRAL.add(m.index); INTEGRAL.add(m.indexMain);
  for (const k in m) dayLift(m[k]);
  return m;
});

// ------------------------------------------------------------------ the painted, engraved plate
function faceMaterial(mask, W, H, ao) {
  const mat = std({ color: PAINT, roughness: 0.52, emissive: 0x000000 }); addGrain(mat, 'paint');
  const grain = mat.onBeforeCompile;
  const U = { uMask: { value: mask }, uAo: { value: ao }, uTexel: { value: new THREE.Vector2(1 / W, 1 / H) } };
  mat.onBeforeCompile = (sh, r) => {
    grain(sh, r); Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vFace;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvFace = uv;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec2 vFace; uniform sampler2D uMask, uAo; uniform vec2 uTexel; vec3 ink;
        vec3 inkAt() {   // x: white, y: green, z: amber rim
          vec2 dx = dFdx(vFace), dy = dFdy(vFace);
          vec2 m = 0.25 * (texture2D(uMask, vFace + dx * 0.125 + dy * 0.375, -1.0).rg + texture2D(uMask, vFace - dx * 0.125 - dy * 0.375, -1.0).rg
                         + texture2D(uMask, vFace + dx * 0.375 - dy * 0.125, -1.0).rg + texture2D(uMask, vFace - dx * 0.375 + dy * 0.125, -1.0).rg);
          float tpp = max(length(dx / uTexel), length(dy / uTexel));                 // mask texels per screen pixel
          m = clamp((m - 0.5) * clamp(1.0 / max(tpp, 0.15), 1.15, 5.0) + 0.5, 0.0, 1.0);   // close up: re-cut the edge
          float rim = min(m.r, m.g); return vec3(m.r - rim, m.g - rim, rim); }
        float haloAt() { vec2 g = texture2D(uMask, vFace, 4.6).rg * 0.6 + texture2D(uMask, vFace, 6.2).rg * 0.4; return g.r + g.g * 0.35; }`)
      .replace('#include <color_fragment>', `ink = inkAt(); float soft = texture2D(uAo, vFace).r;
        #include <color_fragment>
        diffuseColor.rgb *= soft;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.80, 0.80, 0.77), ink.x);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.60, 0.20), ink.y);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.80, 0.50, 0.27), ink.z);`)
      .replace('#include <emissivemap_fragment>', `
        totalEmissiveRadiance = emissive * (ink.x + ink.z * 0.9) + emissive.r * vec3(0.10, 0.52, 0.16) * ink.y + vec3(0.20, 0.095, 0.035) * ink.z
          + emissive * vec3(1.0, 0.92, 0.8) * diffuseColor.rgb * haloAt() * 0.55;   // light bleeding through the acrylic round every legend`);
  };
  mat.customProgramCacheKey = () => 'overhead-face';
  dayLift(mat); INTEGRAL.add(mat); return mat;
}

// ------------------------------------------------------------------ pushbutton legends
const LEG = { FAULT: '#ffae2e', DISCH: '#ffae2e', SQUIB: '#eceee8', SMOKE: '#ff4a30', FIRE: '#ff4a30', AVAIL: '#5fe07a', OPEN: '#5fe07a', 'SYS ON': '#eceee8', ON: '#78b8ff', CALL: '#ffae2e', EVAC: '#ff4a30' };
const legendTex = new Map();
function legendTextures(top, bot, aspect, style, cols) {
  const key = [top, bot, aspect.toFixed(2), style, cols].join('|'); if (legendTex.has(key)) return legendTex.get(key);
  const H = 192, W = Math.round(H * aspect), fire = style === 'fire', key1 = style.startsWith('key'), bar = style === 'keybar';
  const draw = (sT, sB, lit) => {
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const c = cv.getContext('2d');
    c.fillStyle = lit ? '#000' : fire ? '#2c0a0c' : '#0a0b0c'; c.fillRect(0, 0, W, H);
    if (!lit && !fire && !key1) { const g = c.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#1c1e21'); g.addColorStop(0.49, '#131517'); g.addColorStop(0.51, '#0d0e10'); g.addColorStop(1, '#15171a'); c.fillStyle = g; c.fillRect(0, 0, W, H); c.fillStyle = '#2a2d30'; c.fillRect(W * 0.04, H * 0.495, W * 0.92, H * 0.012); }
    c.textAlign = 'center'; c.textBaseline = 'alphabetic'; c.lineJoin = c.lineCap = 'round';
    const put = (s, y, cap, col, maxW) => { let z = cap / CAP; c.font = `400 ${z}px ${ENGRAVED}`; const tw = c.measureText(s).width; const sx = Math.min(1, maxW / tw); c.save(); c.translate(W / 2, y + cap / 2); c.scale(sx, 1); c.fillStyle = c.strokeStyle = col; c.lineWidth = cap * 0.07; c.fillText(s, 0, 0); c.strokeText(s, 0, 0); c.restore(); return tw * sx; };
    const dim = fire ? '#120405' : key1 ? '#d5d8d3' : '#46494a';
    if (key1) { if (top) { const L = String(top).split('\n'), ch = H * (L.length > 1 ? 0.25 : bar ? 0.3 : 0.36); L.forEach((q, i) => put(q, H * ((bar ? 0.66 : 0.5) + (i - (L.length - 1) / 2) * 0.36), ch, lit ? '#ffc46a' : dim, W * 0.84)); } return cv; }
    if (top && sT) put(top, H * (bot ? (fire ? 0.42 : 0.27) : 0.5), H * (fire ? 0.3 : key1 ? 0.34 : 0.19), lit ? cols?.[0] || LEG[top] || '#ffae2e' : dim, W * (fire ? 0.5 : 0.8));
    if (bot && sB) { const col = lit ? cols?.[1] || LEG[bot] || '#f2f4ee' : dim; const tw = put(bot, H * (fire ? 0.76 : 0.73), H * (fire ? 0.13 : 0.18), col, W * 0.62);
      if (!fire && !cols) { const bw = Math.max(W * 0.5, tw + H * 0.16); c.strokeStyle = col; c.lineWidth = H * (lit ? 0.024 : 0.014); c.strokeRect(W / 2 - bw / 2, H * 0.585, bw, H * 0.29); } }
    return cv; };
  const tex = (cv) => { const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 16; return t; };
  const T = { dim: tex(draw(true, true, false)), both: tex(draw(true, true, true)) };   // keys glow amber with the panel, legends in their own colour
  T.top = top && bot ? tex(draw(true, false, true)) : T.both; T.bot = top && bot ? tex(draw(false, true, true)) : T.both;
  legendTex.set(key, T); return T;
}
function legendFace(top, bot, aspect, style = '', cols = null) {
  const T = legendTextures(top, bot, aspect, style, cols);
  const m = std({ map: T.dim, roughness: style === 'fire' ? 0.22 : 0.36, emissiveMap: T.both, emissive: 0x000000 });
  Object.assign(m.userData, { legendTex: T, hasTop: !!top, hasBot: !!bot, nightK: style.startsWith('key') ? 1 : 0.07 }); KORRY.add(m); return dayLift(m, 0.12);
}

// ------------------------------------------------------------------ geometry (made once, shared by every control)
// a moulded block with bevelled edges whose front carries the legend: the picture is laid flat over the whole block
const capGeo = (w, h, d, r) => once(`cap${w}|${h}|${d}|${r}`, () => { const g = new RoundedBoxGeometry(w, h, d, 2, r); const p = g.attributes.position, uv = g.attributes.uv; for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / w + 0.5, p.getY(i) / h + 0.5); return g; });
const boxGeo = (w, h, d, r) => once(`box${w}|${h}|${d}|${r}`, () => new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.05, h / 2.05, d / 2.05)));
const box = (w, h, d, r, m, x, y, z) => mesh(boxGeo(w, h, d, r), m, x, y, z);
const rrect = (S, w, h, r, x = 0, y = 0) => { S.moveTo(x - w / 2 + r, y - h / 2); S.lineTo(x + w / 2 - r, y - h / 2); S.quadraticCurveTo(x + w / 2, y - h / 2, x + w / 2, y - h / 2 + r); S.lineTo(x + w / 2, y + h / 2 - r); S.quadraticCurveTo(x + w / 2, y + h / 2, x + w / 2 - r, y + h / 2); S.lineTo(x - w / 2 + r, y + h / 2); S.quadraticCurveTo(x - w / 2, y + h / 2, x - w / 2, y + h / 2 - r); S.lineTo(x - w / 2, y - h / 2 + r); S.quadraticCurveTo(x - w / 2, y - h / 2, x - w / 2 + r, y - h / 2); return S; };
const ext = (S, d, b = 0.0003, seg = 6) => new THREE.ExtrudeGeometry(S, { depth: d, bevelEnabled: b > 0, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: 1, curveSegments: seg });
const frameGeo = (w, h, wall, d) => once(`fr${w}|${h}|${wall}|${d}`, () => { const S = rrect(new THREE.Shape(), w, h, 0.0011); S.holes.push(rrect(new THREE.Path(), w - 2 * wall, h - 2 * wall, 0.0006)); return ext(S, d, 0.0003, 3); });
const lathe = (key, pts, seg = 40) => once(key, () => new THREE.LatheGeometry([...pts].reverse().map(([r, z]) => new THREE.Vector2(Math.max(r, 0), z)), seg).rotateX(Math.PI / 2));

// the selector knob: a round skirt with a tall grip on it. The grip is a wedge at the index end (its narrow edge
// starts at the rim of the skirt and rises to the top) and a broad, rounded block at the other
function gripGeo(R) {
  return once('grip' + R, () => {
    const s = R / 10.6, k = s * MM; const N = 16; const low = [], top = [], in2 = [];
    const arc = (a, w, yb, r, z, L) => { for (let i = 0; i <= N; i++) { const t = -Math.PI * (i / N); L.push([Math.cos(t) * w, yb + Math.sin(t) * r, z]); } };
    // outlines run: right side front -> right shoulder -> round the back -> left shoulder -> left front
    low.push([0.9, 10.0, 2.6], [6.9, 1.6, 2.6]); arc(0, 7.2, -3.2, 5.6, 2.6, low); low.push([-6.9, 1.6, 2.6], [-0.9, 10.0, 2.6]);
    top.push([3.4, 4.0, 18.6], [6.1, 2.2, 18.6]); arc(0, 6.3, -3.0, 5.0, 18.6, top); top.push([-6.1, 2.2, 18.6], [-3.4, 4.0, 18.6]);
    in2.push([2.9, 3.2, 19.4], [5.4, 1.7, 19.4]); arc(0, 5.5, -3.0, 4.2, 19.4, in2); in2.push([-5.4, 1.7, 19.4], [-2.9, 3.2, 19.4]);
    const P = [], push = (...q) => q.forEach((v) => P.push(v[0] * k, v[1] * k, v[2] * k)); const n = low.length;
    const quad = (A, B) => { for (let i = 0; i < n; i++) { const j = (i + 1) % n; push(A[i], B[i], B[j], A[i], B[j], A[j]); } };
    quad(low, top); quad(top, in2); for (let i = 1; i < n - 1; i++) push(in2[0], in2[i + 1], in2[i]);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); crease(g, 0.6);
    // outward faces: flip when the winding came out inside-out
    return g;
  });
}
// smooth normals inside a surface, sharp ones across edges steeper than `ang`
function crease(g, ang) {
  const p = g.attributes.position, n = p.count, c = new THREE.Vector3(); for (let i = 0; i < n; i++) c.add(new THREE.Vector3().fromBufferAttribute(p, i)); c.multiplyScalar(1 / n);
  const fn = [], a = new THREE.Vector3(), b = new THREE.Vector3(), d = new THREE.Vector3(); const at = new Map();
  for (let i = 0; i < n; i += 3) { a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); d.fromBufferAttribute(p, i + 2);
    let nn = b.clone().sub(a).cross(d.clone().sub(a)); const mid = a.clone().add(b).add(d).multiplyScalar(1 / 3).sub(c);
    if (nn.dot(mid) < 0) { p.setXYZ(i + 1, d.x, d.y, d.z); p.setXYZ(i + 2, b.x, b.y, b.z); nn.negate(); }
    fn.push(nn); for (let q = 0; q < 3; q++) { const key = [p.getX(i + q), p.getY(i + q), p.getZ(i + q)].map((v) => Math.round(v * 1e6)).join(); (at.get(key) || at.set(key, []).get(key)).push(i / 3); } }
  const N = new Float32Array(n * 3), cs = Math.cos(ang), u = fn.map((v) => v.clone().normalize());
  for (let i = 0; i < n; i++) { const f = (i / 3) | 0; const s = new THREE.Vector3(); for (const o of at.get([p.getX(i), p.getY(i), p.getZ(i)].map((v) => Math.round(v * 1e6)).join())) if (u[o].dot(u[f]) > cs) s.add(fn[o]); s.normalize(); N.set([s.x, s.y, s.z], i * 3); }
  g.setAttribute('normal', new THREE.BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
}
// a flat strip that follows a line of [y, z] points (the slot and the lit index on a knob)
const stripGeo = (key, w, pts) => once(key, () => { const P = [], I = []; pts.forEach(([y, z], i) => { P.push(-w / 2, y, z, w / 2, y, z); if (i) { const q = i * 2; I.push(q - 2, q, q - 1, q - 1, q, q + 1); } }); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(P.length / 3 * 2), 2)); g.setIndex(I); g.computeVertexNormals(); return g; });

// ------------------------------------------------------------------ the controls
const RIM = 18.6;   // outside of the lit rim round a pushbutton (mm)
function selectorKnob(R, ix = mats().index) {
  const m = mats(), k = new THREE.Group(), s = R / 10.6 * MM;
  k.add(mesh(lathe('sk' + R, [[0, 2.7 * s], [9.6 * s, 2.7 * s], [10.3 * s, 2.3 * s], [10.6 * s, 0.3 * s], [10.6 * s, 0]], 48), m.skirt));
  k.add(mesh(gripGeo(R), m.white));
  // (they lie just proud of the wedge, its bevelled top edge and the flat top)
  const line = [[10.1 * s, 2.75 * s], [4.12 * s, 18.7 * s], [3.3 * s, 19.5 * s], [-3.6 * s, 19.5 * s]].map(([y, z]) => [y + 0.00008, z + 0.00008]);
  k.add(mesh(stripGeo('sl' + R, 1.75 * s, line), m.slot)); k.add(mesh(stripGeo('ix' + R, 0.62 * s, line.map(([y, z]) => [y + 0.00007, z + 0.00007])), ix));
  return k;
}
function rheostat(R) {   // fluted lighting knob with a dot and a line on its top
  const m = mats(), k = new THREE.Group(), s = R / 7 * MM;
  const g = once('fl' + R, () => { const S = new THREE.Shape(); const n = 12; for (let i = 0; i <= n * 10; i++) { const a = (i / (n * 10)) * Math.PI * 2, u = Math.cos(a * n); const r = (6.35 + 0.45 * Math.sign(u) * Math.pow(Math.abs(u), 0.5)) * s; i ? S.lineTo(Math.cos(a) * r, Math.sin(a) * r) : S.moveTo(Math.cos(a) * r, Math.sin(a) * r); } return ext(S, 12.5 * s, 0.0005); });
  k.add(mesh(g, m.white, 0, 0, 1.5 * s)); k.add(mesh(lathe('flb' + R, [[0, 2 * s], [7.4 * s, 2 * s], [7.9 * s, 1.4 * s], [7.9 * s, 0]], 40), m.skirt));
  k.add(mesh(once('flc' + R, () => new THREE.CircleGeometry(5.3 * s, 32)), m.skirt, 0, 0, 14.55 * s));
  k.add(mesh(stripGeo('fll' + R, 0.6 * s, [[5.6 * s, 14.62 * s], [2.2 * s, 14.62 * s]]), m.slot)); return k;
}
function rxKnob(R = 5) {   // audio reception knob: black collar, grey cap, white index
  const m = mats(), k = new THREE.Group(), s = R / 5 * MM;
  k.add(mesh(lathe('rx' + R, [[0, 8.2 * s], [4.3 * s, 8.2 * s], [4.7 * s, 7.8 * s], [5 * s, 0]], 28), m.black)); k.add(mesh(lathe('rxc' + R, [[0, 9 * s], [3.1 * s, 9 * s], [3.6 * s, 8.5 * s], [3.6 * s, 7.8 * s]], 24), m.skirt));
  k.add(mesh(stripGeo('rxl' + R, 0.7 * s, [[3.3 * s, 9.1 * s], [0, 9.1 * s]]), m.slot)); return k;
}
const WELL = 3.6;   // how deep the switches' black wells go into the plate (mm)
const dish = (g, x, y, r = 8.2) => { const m = mats(); g.add(mesh(lathe('dish' + r, [[0, -WELL * MM], [r * 0.5 * MM, -WELL * MM], [r * 0.74 * MM, -WELL * 0.8 * MM], [r * 0.88 * MM, -0.5 * MM], [r * 0.95 * MM, 0.12 * MM], [r * MM, 0.02 * MM]], 44), m.black, x, y, 0)); };
function lever(style, sc = 1) {
  const m = mats(), t = new THREE.Group(); t.scale.setScalar(sc);
  t.add(mesh(lathe('nut', [[0, 3.6 * MM], [2.6 * MM, 3.6 * MM], [3.3 * MM, 3 * MM], [3.5 * MM, 0]], 20), m.steel, 0, 0, -WELL * MM));
  const bat = new THREE.Group(); bat.position.z = (2.6 - WELL) * MM; t.add(bat); t.userData.bat = bat; const n = m.nickel;
  if (style === 'ribbed') {   // strobe, beacon, nav, dome: a flat blade that widens, with a stepped grip on its lower half
    const S = once('blade', () => { const q = new THREE.Shape(); q.moveTo(-1.6 * MM, 0); q.lineTo(1.6 * MM, 0); q.lineTo(4.4 * MM, 9 * MM); q.lineTo(4.4 * MM, 22 * MM); q.lineTo(-4.4 * MM, 22 * MM); q.lineTo(-4.4 * MM, 9 * MM); q.closePath(); return ext(q, 1.7 * MM, 0.0003).translate(0, 0, -0.85 * MM).rotateX(Math.PI / 2); });
    bat.add(mesh(S, n)); for (let i = 0; i < 6; i++) bat.add(box(8.9 * MM, 0.9 * MM, 1.25 * MM, 0.0003, n, 0, -1.1 * MM, (11 + i * 1.95) * MM), box(8.9 * MM, 0.9 * MM, 1.25 * MM, 0.0003, n, 0, 1.1 * MM, (11 + i * 1.95) * MM));
  } else if (style === 'tbar') {   // landing lights: a stem that flares into an oval crosshead
    bat.add(mesh(lathe('tst', [[0, 0], [2 * MM, 0], [1.7 * MM, 9 * MM], [2.4 * MM, 13 * MM], [3.6 * MM, 16.4 * MM], [0, 17 * MM]], 20), n));
    bat.add(mesh(once('tb', () => ext(rrect(new THREE.Shape(), 14 * MM, 5.2 * MM, 2.5 * MM), 4.2 * MM, 0.0006)), n, 0, 0, 16 * MM));
    for (const x of [-3.6, 0, 3.6]) bat.add(mesh(once('pin', () => new THREE.CircleGeometry(0.6 * MM, 10)), m.slot, x * MM, 0, 20.9 * MM));
  } else if (style === 'lock') {   // emergency exit light: lift-to-move lever with a knurled collar
    bat.add(mesh(lathe('lk', [[0, 0], [2.1 * MM, 0], [1.75 * MM, 15 * MM], [3.5 * MM, 15.4 * MM], [3.7 * MM, 16 * MM], [3.7 * MM, 21.6 * MM], [3.2 * MM, 22.3 * MM], [0, 22.4 * MM]], 24), n)); for (const z of [17, 18.4, 19.8]) bat.add(mesh(once('rg', () => new THREE.TorusGeometry(3.72 * MM, 0.28 * MM, 6, 24)), n, 0, 0, z * MM));
  } else bat.add(mesh(lathe('bat', [[0, 0], [2 * MM, 0], [1.65 * MM, 6 * MM], [2.2 * MM, 17 * MM], [2.55 * MM, 20 * MM], [2.3 * MM, 21.8 * MM], [1.4 * MM, 22.9 * MM], [0, 23.2 * MM]], 20), n));
  return t;
}
function smallButton(g, x, y, r) {   // round momentary button sunk in a black dish
  const m = mats(); dish(g, x, y, r); const b = new THREE.Group(), cap = new THREE.Group(); b.add(cap); b.userData.cap = cap;
  cap.add(mesh(lathe('rb' + r, [[0, 5.2 * MM], [r * 0.3 * MM, 5.1 * MM], [r * 0.46 * MM, 4.6 * MM], [r * 0.52 * MM, 3.8 * MM], [r * 0.52 * MM, 0]], 28), m.rubber)); cap.position.z = -5.0 * MM; return b;
}
// guards: everything that lifts hangs from a hinge along the top edge
function guard(b, kind, w, h) {
  const m = mats(), hinge = new THREE.Group(); const zo = -1.7 * MM; hinge.position.set(0, h / 2 - 0.8 * MM, 4.6 * MM); b.add(hinge); b.userData.guard = hinge;
  const add = (o) => { o.position.y -= hinge.position.y; o.position.z -= hinge.position.z; hinge.add(o); return o; };
  const ear = (mm) => { for (const s of [-1, 1]) b.add(box(2 * MM, 4.4 * MM, 5.4 * MM, 0.0005, mm, s * (w / 2 - 1.2 * MM), h / 2 - 1.8 * MM, 2.7 * MM + zo)); };
  if (kind === 'cage' || kind === 'redcage') {
    const q = kind === 'cage' ? m.black : m.red; ear(q); const t = 1.15 * MM, z = 5.4 * MM;
    add(mesh(once('pin' + w, () => new THREE.CylinderGeometry(0.75 * MM, 0.75 * MM, w - 4 * MM, 10).rotateZ(Math.PI / 2)), m.steel, 0, h / 2 - 0.8 * MM, 4.6 * MM));
    add(box(w - 4.6 * MM, 3.6 * MM, 1.5 * MM, 0.0005, q, 0, h / 2 - 2.4 * MM, z));
    for (const [bw, bh, x, y] of [[w, t * 1.2, 0, -h / 2 + 0.7 * MM], [w, t, 0, -0.6 * MM], [t * 1.2, h - 2 * MM, w / 2 - 0.7 * MM, -0.8 * MM], [t * 1.2, h - 2 * MM, -w / 2 + 0.7 * MM, -0.8 * MM], [t, h - 3 * MM, 0, -1.3 * MM]]) add(box(bw, bh, 1.5 * MM, 0.0004, q, x, y, z));
    for (const s of [-1, 1]) add(box(1.2 * MM, h - 5 * MM, 3.6 * MM, 0.0004, q, s * (w / 2 - 0.7 * MM), -1.8 * MM, 3.4 * MM)); add(box(w * 0.42, 2.6 * MM, 1.3 * MM, 0.0004, q, 0, -h / 2 - 0.9 * MM, z));
  } else if (kind === 'red' || kind === 'black') {
    const q = kind === 'red' ? m.flap : m.black; ear(m.black);
    const S = once('flapS' + w, () => { const a = w / 2 - 2.6 * MM, c = w / 2 - 0.9 * MM, tp = h / 2 + 0.2 * MM, bt = -h / 2 - 0.4 * MM; const s = new THREE.Shape(); s.moveTo(-a, tp); s.lineTo(a, tp); s.lineTo(a, tp - 5.4 * MM); s.lineTo(c, tp - 8 * MM); s.lineTo(c, bt); s.lineTo(c * 0.48, bt); s.lineTo(c * 0.44, bt - 2.2 * MM); s.lineTo(-c * 0.44, bt - 2.2 * MM); s.lineTo(-c * 0.48, bt); s.lineTo(-c, bt); s.lineTo(-c, tp - 8 * MM); s.lineTo(-a, tp - 5.4 * MM); s.closePath(); return ext(s, 1.2 * MM, 0.0005); });
    add(mesh(S, q, 0, 0, 5.0 * MM)); for (const s of [-1, 1]) add(box(1.3 * MM, h - 7 * MM, 4 * MM, 0.0004, q, s * (w / 2 - 1.6 * MM), -3 * MM, 3.6 * MM));
    add(mesh(once('pin' + w, () => new THREE.CylinderGeometry(0.75 * MM, 0.75 * MM, w - 4 * MM, 10).rotateZ(Math.PI / 2)), m.steel, 0, h / 2 - 0.8 * MM, 4.6 * MM));
  } else if (kind === 'clear' || kind === true) {   // see-through hood: the finger reaches in under it
    const o = box(w + 3 * MM, h + 3 * MM, 6 * MM, 0.0015, m.clear, 0, 0, 3 * MM); o.renderOrder = 5; o.castShadow = false; b.add(o); b.remove(hinge); delete b.userData.guard; return;
  } else {   // fire: a red frame round the lens, black hinge barrel between two red lugs, an eyelet at the bottom
    const S = once('fireS', () => { const s = rrect(new THREE.Shape(), w, h, 1.2 * MM); s.holes.push(rrect(new THREE.Path(), w - 7.4 * MM, h - 9.2 * MM, 0.8 * MM, 0, -1.4 * MM)); return ext(s, 1.8 * MM, 0.0005); });
    add(mesh(S, m.red, 0, 0, 5.2 * MM)); for (const s of [-1, 1]) { add(box(1.8 * MM, h - 1.5 * MM, 4.8 * MM, 0.0006, m.red, s * (w / 2 - 0.9 * MM), 0, 3 * MM)); add(box(w * 0.17, 4.6 * MM, 3.4 * MM, 0.0012, m.red, s * w * 0.375, h / 2 - 1.8 * MM, 7 * MM)); }
    add(box(w - 1 * MM, 1.7 * MM, 4.8 * MM, 0.0006, m.red, 0, -h / 2 + 0.9 * MM, 3 * MM));
    add(mesh(once('barrel', () => new THREE.CylinderGeometry(1.9 * MM, 1.9 * MM, w * 0.56, 16).rotateZ(Math.PI / 2)), m.black, 0, h / 2 - 1.6 * MM, 7 * MM));
    const T = once('eyelet', () => { const s = new THREE.Shape(); s.moveTo(-8 * MM, 0); s.quadraticCurveTo(-3.6 * MM, -1 * MM, -3.3 * MM, -4.8 * MM); s.absarc(0, -5 * MM, 3.3 * MM, Math.PI, 0, false); s.quadraticCurveTo(3.6 * MM, -1 * MM, 8 * MM, 0); s.closePath(); const o = new THREE.Path(); o.absarc(0, -4.4 * MM, 1.5 * MM, 0, Math.PI * 2, true); s.holes.push(o); return ext(s, 1.4 * MM, 0.0003, 14); });
    add(mesh(T, m.red, 0, -h / 2 + 0.5 * MM, 5.4 * MM));
  }
  hinge.position.z += zo;
}
const dzusGeo = () => lathe('dz', [[0, 1.0 * MM], [2.2 * MM, 0.95 * MM], [2.75 * MM, 0.5 * MM], [2.9 * MM, 0]], 24);
const cupGeo = () => lathe('dzc', [[2.85 * MM, 0.12 * MM], [3.5 * MM, 0.12 * MM], [4.0 * MM, 0.75 * MM], [4.35 * MM, 0.45 * MM], [4.4 * MM, 0]], 28);
export function fastener(g, x, y, cup = true, ang = 0.4) {
  const m = mats(); if (cup) g.add(mesh(cupGeo(), m.black, x, y, 0)); g.add(mesh(dzusGeo(), m.steel, x, y, 0.1 * MM));
  const s = mesh(once('dzs', () => new THREE.PlaneGeometry(5.0 * MM, 0.85 * MM)), m.slot, x, y, 1.14 * MM); s.rotation.z = ang; g.add(s);
}

// ------------------------------------------------------------------ the panel
// spec: { shape: [[x, y], ...] outline in metres (counter-clockwise), items: [...], fasteners: [[x, y, cup, angle], ...] }
// every item may carry `p`, the system panel it belongs to (the first half of the control's id)
export function buildRealPanel(spec) {
  const g = new THREE.Group(); g.name = spec.name || 'overhead panel'; const m = mats(); const items = spec.items;
  const xs = spec.shape.map((q) => q[0]), ys = spec.shape.map((q) => q[1]); const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), w = x1 - x0, h = y1 - y0;
  const ixm = spec.zone === 'main' ? m.indexMain : m.index, depth = spec.depth || 5.9; g.userData.controls = {}; g.userData.size = [w, h];
  // keep captions clear of the button under them: a caption that belongs to a button sits just above its lit rim
  const pbs = items.filter((i) => i.t === 'pb' && i.guard !== 'fire');
  const texts = items.filter((i) => i.t === 'text').sort((a, b) => a.y - b.y);
  for (const t of texts) { if (t.free) continue; const half = t.cap / 2 * MM; for (const b of pbs) { const top = b.y + (b.h || RIM) / 2 * MM + half + 0.75 * MM; if (Math.abs(t.x - b.x) < 8.5 * MM && t.y > b.y + 4 * MM && t.y < top) t.y = top; } }
  for (let i = 0; i < texts.length; i++) for (let j = 0; j < i; j++) { const a = texts[i], b = texts[j]; if (a.free || b.free) continue; const need = (a.cap + b.cap) / 2 * MM + 0.65 * MM; if (Math.abs(a.x - b.x) < 6 * MM && a.y >= b.y && a.y - b.y < need && a.y - b.y > 0.4 * MM) a.y = b.y + need; }

  // ---- engraving mask
  const W = Math.ceil(w * PPM), H = Math.ceil(h * PPM); const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const c = cv.getContext('2d', { willReadFrequently: true });
  c.fillStyle = '#000'; c.fillRect(0, 0, W, H); const X = (x) => (x - x0) * PPM, Y = (y) => (y1 - y) * PPM, u = MM * PPM; const WHITE = '#f00', GREEN = '#0f0', AMBER = '#ff0'; c.lineCap = 'butt'; c.lineJoin = 'miter';
  const poly = (pts, lw, col) => { c.strokeStyle = col; c.lineWidth = lw * u; c.beginPath(); pts.forEach(([x, y], i) => (i ? c.lineTo(X(x), Y(y)) : c.moveTo(X(x), Y(y)))); c.stroke(); };
  const write = (t) => { const cap = t.cap * u; c.font = `400 ${cap / CAP}px ${ENGRAVED}`; const tw = c.measureText(t.s).width; if (t.was) { const f0 = c.font; c.font = `600 ${t.was * PPM}px "Panel", "Arial Narrow", Arial, sans-serif`; t.mw = c.measureText(t.s).width * 1.1 / u; c.font = f0; } const mw = t.mw ? Math.min(1, t.mw * u / tw) : 1; t._w = tw * mw / PPM;
    c.save(); c.translate(X(t.x), Y(t.y) + cap / 2); c.scale(mw, 1); c.fillStyle = c.strokeStyle = WHITE; c.lineJoin = c.lineCap = 'round'; c.lineWidth = cap * (t.bold || 0.075); c.textAlign = t.align || 'center'; c.textBaseline = 'alphabetic'; c.fillText(t.s, 0, 0); c.strokeText(t.s, 0, 0); c.restore();
    if (t.boxed) { const bw = tw * mw + 2.6 * u, bh = cap + 1.9 * u; c.strokeStyle = WHITE; c.lineWidth = 0.42 * u; c.strokeRect(X(t.x) - bw / 2, Y(t.y) - bh / 2, bw, bh); } };
  // lines first, so that boxes and letters cut them
  for (const i of items) {
    if (i.t === 'line') poly(i.pts, i.w || 0.5, i.g ? GREEN : WHITE);
    else if (i.t === 'circ') { c.strokeStyle = i.g ? GREEN : WHITE; c.lineWidth = (i.w || 0.9) * u; c.beginPath(); c.arc(X(i.x), Y(i.y), i.r * u, (i.a0 || 0) * Math.PI / 180, (i.a1 ?? 360) * Math.PI / 180); c.stroke(); }
    else if (i.t === 'arrow') { c.save(); c.translate(X(i.x), Y(i.y)); c.rotate({ up: 0, right: Math.PI / 2, down: Math.PI, left: -Math.PI / 2 }[i.dir]); c.fillStyle = i.g === false ? WHITE : GREEN; c.beginPath(); c.moveTo(0, -1.5 * u); c.lineTo(1.35 * u, 1.3 * u); c.lineTo(-1.35 * u, 1.3 * u); c.fill(); c.restore(); }
  }
  for (const i of items) if (i.t === 'text' && i.boxed) { c.font = `400 ${i.cap * u / CAP}px ${ENGRAVED}`; const bw = c.measureText(i.s).width + 2.6 * u, bh = (i.cap + 1.9) * u; c.fillStyle = '#000'; c.fillRect(X(i.x) - bw / 2, Y(i.y) - bh / 2, bw, bh); }
  for (const i of items) {
    if (i.t === 'text') write(i);
    else if (i.t === 'pb') { const rw = (i.w || RIM) * u, rh = (i.h || RIM) * u; c.fillStyle = AMBER; c.beginPath(); c.roundRect(X(i.x) - rw / 2, Y(i.y) - rh / 2, rw, rh, 1.5 * u); c.fill(); }
    else if ((i.t === 'toggle' || i.t === 'rbtn') && i.rim !== false) { c.fillStyle = AMBER; c.beginPath(); c.arc(X(i.x), Y(i.y), ((i.r || 8.2) + 0.75) * u, 0, 7); c.fill(); }
    else if (i.t === 'knob' && i.ticks) {   // white scale round a selector
      const R = (i.r || 10.6) + 2.0; c.strokeStyle = WHITE; c.lineWidth = 0.55 * u; if (i.arc) { c.beginPath(); c.arc(X(i.x), Y(i.y), R * u, (-90 - i.arc) * Math.PI / 180, (-90 + i.arc) * Math.PI / 180); c.stroke(); }
      for (const a of i.ticks) { const q = (a - 90) * Math.PI / 180; c.lineWidth = (i.ticks.length < 4 ? 1.1 : 0.55) * u; c.beginPath(); c.moveTo(X(i.x) + Math.cos(q) * (R - 0.25) * u, Y(i.y) + Math.sin(q) * (R - 0.25) * u); c.lineTo(X(i.x) + Math.cos(q) * (R + 1.9) * u, Y(i.y) + Math.sin(q) * (R + 1.9) * u); c.stroke(); }
      c.strokeStyle = AMBER; c.lineWidth = 0.7 * u; c.beginPath(); c.arc(X(i.x), Y(i.y), ((i.r || 10.6) + 0.25) * u, -2.6, -0.55); c.stroke(); }
  }
  const src = c.getImageData(0, 0, W, H).data, two = new Uint8Array(W * H * 2);
  for (let y = 0; y < H; y++) { let a = y * W * 4, b = (H - 1 - y) * W * 2; for (let x = 0; x < W; x++, a += 4, b += 2) { two[b] = src[a]; two[b + 1] = src[a + 1]; } }
  cv.width = cv.height = 1;
  const mask = new THREE.DataTexture(two, W, H, THREE.RGFormat, THREE.UnsignedByteType); mask.minFilter = THREE.LinearMipmapLinearFilter; mask.magFilter = THREE.LinearFilter; mask.generateMipmaps = true; mask.anisotropy = 16; mask.unpackAlignment = 2; mask.needsUpdate = true;
  mask.onUpdate = () => { mask.image.data = null; mask.onUpdate = null; };   // the picture is on the graphics card now: free the copy
  // ---- soft shadows where parts meet the plate, a little grime toward the edges
  const aw = Math.max(8, Math.ceil(w * AO)), ah = Math.max(8, Math.ceil(h * AO)); const av = document.createElement('canvas'); av.width = aw; av.height = ah; const q = av.getContext('2d'); q.fillStyle = '#fff'; q.fillRect(0, 0, aw, ah);
  { let sd = 7; for (const ch of g.name) sd = (sd * 31 + ch.charCodeAt(0)) >>> 0; const rnd = () => ((sd = (sd * 1664525 + 1013904223) >>> 0) / 4294967296);
    for (let i = 0; i < 9; i++) { const gx = rnd() * aw, gy = rnd() * ah, gr = (0.2 + rnd() * 0.5) * Math.max(aw, ah), k = q.createRadialGradient(gx, gy, 0, gx, gy, gr); k.addColorStop(0, `rgba(20,24,28,${0.05 + rnd() * 0.05})`); k.addColorStop(1, 'rgba(20,24,28,0)'); q.fillStyle = k; q.fillRect(0, 0, aw, ah); }
    q.filter = 'blur(2.2px)'; q.fillStyle = 'rgba(0,0,0,0.72)'; const ax = (x) => (x - x0) * AO, ay = (y) => (y1 - y) * AO, au = MM * AO;
    for (const i of items) { if (i.t === 'pb') { const s1 = ((i.w || RIM) + 1.2) * au, s2 = ((i.h || RIM) + 1.6) * au; q.fillRect(ax(i.x) - s1 / 2, ay(i.y) - s2 / 2 + 0.5 * au, s1, s2); } else if (['toggle', 'rbtn', 'knob', 'round'].includes(i.t)) { q.beginPath(); q.arc(ax(i.x), ay(i.y) + 0.8 * au, ((i.r || (i.t === 'knob' ? 10.6 : 8.2)) + 1.6) * au, 0, 7); q.fill(); } }
    for (const [fx, fy] of spec.fasteners || []) { q.beginPath(); q.arc(ax(fx), ay(fy), 5 * au, 0, 7); q.fill(); }
    q.strokeStyle = 'rgba(0,0,0,0.5)'; q.lineWidth = 2.2 * au; q.beginPath(); spec.shape.forEach(([x, y], i) => (i ? q.lineTo(ax(x), ay(y)) : q.moveTo(ax(x), ay(y)))); q.closePath(); q.stroke(); q.filter = 'none'; }
  const ao = new THREE.CanvasTexture(av); ao.anisotropy = 4;
  // ---- the plate: a real sheet with rounded edges, painted all over
  { const S = new THREE.Shape(); const n = spec.shape.length, r = 1.6 * MM; spec.shape.forEach((p, i) => { const a = spec.shape[(i + n - 1) % n], b = spec.shape[(i + 1) % n]; const d1 = Math.hypot(a[0] - p[0], a[1] - p[1]), d2 = Math.hypot(b[0] - p[0], b[1] - p[1]); const s = [p[0] + (a[0] - p[0]) / d1 * r, p[1] + (a[1] - p[1]) / d1 * r], e = [p[0] + (b[0] - p[0]) / d2 * r, p[1] + (b[1] - p[1]) / d2 * r]; i ? S.lineTo(...s) : S.moveTo(...s); S.quadraticCurveTo(p[0], p[1], ...e); }); S.closePath();
    for (const i of items) {   // every button and switch sits in an opening cut through the sheet; the chamfer of the cut is its lit edge
      let hx, hy; const P = new THREE.Path();
      if (i.t === 'pb') { hx = (i.w || RIM) - 1.2; hy = (i.h || RIM) - 1.2; } else if (i.t === 'key') { hx = i.w; hy = i.h; } else if (i.t === 'toggle' || i.t === 'rbtn') hx = hy = 2 * ((i.t === 'toggle' ? i.r || 8.2 : i.r || 6.6) - 0.1); else continue;
      if (i.x - (hx / 2 + 0.6) * MM < x0 || i.x + (hx / 2 + 0.6) * MM > x1 || i.y - (hy / 2 + 0.6) * MM < y0 || i.y + (hy / 2 + 0.6) * MM > y1) { console.warn('opening over the edge', g.name, i.id); continue; }
      if (i.t === 'pb' || i.t === 'key') rrect(P, hx * MM, hy * MM, 0.9 * MM, i.x, i.y); else P.absarc(i.x, i.y, hx / 2 * MM, 0, Math.PI * 2, true);
      S.holes.push(P); }
    const bv = 0.6 * MM, geo = new THREE.ExtrudeGeometry(S, { depth: depth * MM - bv, bevelEnabled: true, bevelThickness: bv, bevelSize: bv, bevelOffset: -bv, bevelSegments: 2, curveSegments: 12 }).translate(0, 0, -depth * MM); const p = geo.attributes.position, uv = geo.attributes.uv; for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) - x0) / w, (p.getY(i) - y0) / h);
    const plate = new THREE.Mesh(geo, faceMaterial(mask, W, H, ao)); plate.receiveShadow = true; plate.name = 'plate'; g.add(plate); }
  for (const [fx, fy, cup, ang] of spec.fasteners || []) fastener(g, fx, fy, cup, ang ?? 0.5 + (fx * 977 + fy * 613) % 1.6);

  // ---- controls
  const cap4 = (it) => { let best = null, bs = 1; for (const t of texts) { const dx = Math.abs(t.x - it.x), dy = t.y - it.y; if (dx > 0.012 || dy <= 0.002 || dy > 0.03) continue; const s = dy + dx * 0.6; if (s < bs) { bs = s; best = t; } } return best ? best.s : ''; };
  const reg = (obj, it, x = it.x, y = it.y) => { obj.position.set(x, y, 0); g.add(obj); const ctl = { obj, kind: it.t, style: it.style, panel: it.p, caption: cap4(it), item: it }; obj.userData.ctl = ctl; if (it.id) { CONTROLS.push(ctl); g.userData.controls[it.id] = obj; } };
  for (const it of items) {
    const { x, y } = it;
    if (it.t === 'pb') {
      const fire = it.guard === 'fire', rw = (it.w || RIM) * MM, rh = (it.h || RIM) * MM, hw = rw - 1.2 * MM, hh = rh - 1.2 * MM;
      const b = new THREE.Group(), cap = new THREE.Group(); b.add(cap); b.userData.cap = cap;
      // housing, floor and lens all lie below the face of the panel: released, the lens is half a millimetre down; pushed in, two
      g.add(mesh(frameGeo(hw - 0.1 * MM, hh - 0.1 * MM, (fire ? 1.5 : 1.0) * MM, 4.9 * MM), m.black, x, y, -5.35 * MM)); g.add(mesh(once('fl' + hw + '|' + hh, () => new THREE.PlaneGeometry(hw, hh)), m.slot, x, y, -5.6 * MM));
      const cw = hw - (fire ? 3.6 : 2.5) * MM, ch = hh - (fire ? 3.6 : 2.5) * MM, d = 3.2 * MM; const [top, bot] = it.legends || [];
      const face = mesh(capGeo(cw, ch, d, 0.55 * MM), legendFace(top, bot, cw / ch, fire ? 'fire' : '', it.cols), 0, 0, -0.55 * MM - d / 2); cap.add(face); b.userData.face = face; b.userData.deep = 1.5 * MM;
      if (fire) for (const s of [-1, 1]) { const f = new THREE.Group(); f.position.set(s * cw * 0.36, -1.4 * MM, -0.5 * MM); f.scale.setScalar(0.62); fastener(f, 0, 0, false, 0.2); cap.add(f); }
      if (it.guard) guard(b, it.guard, hw + (fire ? 1.2 : 0.4) * MM, hh + (fire ? 1.2 : 0.4) * MM);
      reg(b, it);
    } else if (it.t === 'toggle') { dish(g, x, y, it.r || 8.2); reg(lever(it.style, (it.r || 8.2) / 8.2), it); }
    else if (it.t === 'rbtn') reg(smallButton(g, x, y, it.r || 6.6), it);
    else if (it.t === 'knob') reg(it.style === 'knurl' ? rheostat(it.r || 7) : it.style === 'round' ? rxKnob(it.r) : selectorKnob(it.r || 10.6, ixm), it);
    else if (it.t === 'key') {   // small key: flush with the panel, sinks when pressed or latched
      const kw = it.w * MM, kh = it.h * MM, b = new THREE.Group(), cap = new THREE.Group(); b.add(cap); b.userData.cap = cap; b.userData.deep = 1.3 * MM;
      g.add(mesh(frameGeo(kw - 0.1 * MM, kh - 0.1 * MM, 0.55 * MM, 4.9 * MM), m.black, x, y, -5.3 * MM)); g.add(mesh(once('fl' + kw + '|' + kh, () => new THREE.PlaneGeometry(kw, kh)), m.slot, x, y, -5.6 * MM));
      const lw = kw - 1.5 * MM, lh = kh - 1.5 * MM; const face = mesh(capGeo(lw, lh, 3.6 * MM, 0.5 * MM), legendFace(it.s, '', lw / lh, it.bar ? 'keybar' : 'key'), 0, 0, -2.0 * MM); cap.add(face); b.userData.face = face;
      if (it.bar) { const bm = std({ color: 0x0f2414, roughness: 0.6, emissive: 0x000000 }); b.userData.bar = []; for (const q of [-1, 0, 1]) { const o = new THREE.Mesh(once('bar' + kw + kh, () => new THREE.PlaneGeometry(lw * 0.24, lh * 0.15)), bm); o.position.set(q * lw * 0.28, lh * 0.25, -0.15 * MM); cap.add(o); b.userData.bar.push(o); } }
      reg(b, it); }
    else if (it.t === 'annun') {
      const aw2 = it.w * MM, ah2 = it.h * MM; g.add(mesh(frameGeo(aw2 + 2.4 * MM, ah2 + 2.4 * MM, 1.2 * MM, 0.9 * MM), m.black, x, y, 0.3 * MM));
      if (it.lcd) { const lc = document.createElement('canvas'); lc.width = 384; lc.height = Math.round(384 * ah2 / aw2); const tx = new THREE.CanvasTexture(lc); tx.colorSpace = THREE.SRGBColorSpace; tx.anisotropy = 16;
        const a = new THREE.Mesh(once('lc' + aw2, () => new THREE.PlaneGeometry(aw2, ah2)), std({ color: 0x060606, roughness: 0.16, emissiveMap: tx, emissive: 0xffffff })); a.position.z = 0; let last = null;
        a.userData.setText = (s) => { if (s === last) return; last = s; const k = lc.getContext('2d'); k.fillStyle = '#000'; k.fillRect(0, 0, lc.width, lc.height); if (s) segments(k, s, lc.width, lc.height); tx.needsUpdate = true; }; a.userData.setText(''); reg(a, it); a.position.z = 0.5 * MM; }
      else { const a = new THREE.Mesh(once('an' + aw2 + ah2, () => new THREE.PlaneGeometry(aw2, ah2)), legendFace(it.s, '', aw2 / ah2)); a.userData.face = a; reg(a, it); a.position.z = 0.5 * MM; }
    } else if (it.t === 'round') {   // air outlet or reading light: a deep black bellows in a rubber ring
      const R = it.r * MM; g.add(mesh(lathe('rd' + it.r, [[R * 0.52, 0.2 * MM], [R * 0.6, 3 * MM], [R * 0.68, 2 * MM], [R * 0.74, 5 * MM], [R * 0.82, 4 * MM], [R * 0.88, 7 * MM], [R * 0.97, 6.4 * MM], [R, 4.6 * MM], [R, 0]], 56), m.rubber, x, y, 0)); g.add(mesh(once('rdc' + it.r, () => new THREE.CircleGeometry(R * 0.53, 40)), new THREE.MeshBasicMaterial({ color: 0x020203 }), x, y, 0.25 * MM));
    } else if (it.t === 'speaker') { g.add(mesh(lathe('spk', [[0, 1.3 * MM], [16.5 * MM, 1.3 * MM], [17.6 * MM, 0.8 * MM], [18 * MM, 0]], 48), m.white, x, y, 0)); const dg = once('hole', () => new THREE.CircleGeometry(0.75 * MM, 8)); for (let r = 0; r < 5; r++) for (let k = 0; k < Math.max(1, r * 6); k++) { const a = k / Math.max(1, r * 6) * Math.PI * 2 + r; g.add(mesh(dg, m.slot, x + Math.cos(a) * r * 2.9 * MM, y + Math.sin(a) * r * 2.9 * MM, 1.4 * MM)); } }
    else if (it.t === 'placard') { const cw = it.w * MM, ch = it.h * MM, cv2 = document.createElement('canvas'); cv2.width = 1024; cv2.height = Math.round(1024 * ch / cw); const k = cv2.getContext('2d'); k.fillStyle = '#a5211b'; k.fillRect(0, 0, cv2.width, cv2.height); k.fillStyle = k.strokeStyle = '#f2efe8'; k.lineWidth = 5; k.textAlign = 'center'; k.textBaseline = 'middle'; k.font = `400 ${cv2.height * 0.62}px ${ENGRAVED}`; k.fillText(it.s, 512, cv2.height * 0.53, 940); k.strokeText(it.s, 512, cv2.height * 0.53, 940);
      const t = new THREE.CanvasTexture(cv2); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 16; g.add(mesh(new THREE.PlaneGeometry(cw, ch), dayLift(std({ map: t, roughness: 0.5 })), x, y, 0.35 * MM)); }
    else if (it.t === 'plate') g.add(box(it.w * MM, it.h * MM, (it.d || 1) * MM, 0.0004, m[it.m], x, y, (it.d || 1) / 2 * MM - 0.2 * MM));
    else if (it.t === 'breakers') breakers(g, it);
  }
  return g;
}

// battery voltage: seven-segment digits
function segments(k, s, W, H) {
  const D = { 0: 'abcdef', 1: 'bc', 2: 'abged', 3: 'abgcd', 4: 'fgbc', 5: 'afgcd', 6: 'afgedc', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg' }; k.strokeStyle = k.fillStyle = '#ffb030'; k.lineCap = 'round'; k.lineWidth = H * 0.085;
  const h = H * 0.62, w = h * 0.55; let n = 0; for (const c of s) n += c === '.' ? 0.28 : 1; let x = W / 2 - (n * w * 1.45) / 2 + w * 0.2; const y = (H - h) / 2;
  for (const c of s) { if (c === '.') { k.beginPath(); k.arc(x - w * 0.1, y + h, H * 0.055, 0, 7); k.fill(); x += w * 0.28; continue; }
    const P = { a: [0, 0, 1, 0], b: [1, 0, 1, 0.5], c: [1, 0.5, 1, 1], d: [0, 1, 1, 1], e: [0, 0.5, 0, 1], f: [0, 0, 0, 0.5], g: [0, 0.5, 1, 0.5] }, q = 0.07; const sl = (v) => (1 - v) * w * 0.12;
    if (D[c]) for (const o of D[c]) { const [a, b, e, f] = P[o]; const dx = Math.sign(e - a) * q * w, dy = Math.sign(f - b) * q * h; k.beginPath(); k.moveTo(x + a * w + dx + sl(b), y + b * h + dy); k.lineTo(x + e * w - dx + sl(f), y + f * h - dy); k.stroke(); }
    else { k.font = `400 ${H * 0.5}px ${ENGRAVED}`; k.textBaseline = 'middle'; k.textAlign = 'left'; k.fillText(c, x, H * 0.4); } x += w * 1.45; }
}

// circuit breakers: rows of black caps, the rating printed on top, a green collar on the monitored ones
const RATE = ['3', '5', '7½', '10', '15', ''];
function breakers(g, it) {
  const m = mats(); const mat = once('cbTop', () => { const cv = document.createElement('canvas'); cv.width = 768; cv.height = 256; const c = cv.getContext('2d'); c.textAlign = 'center'; c.textBaseline = 'middle';
    for (let r = 0; r < 2; r++) RATE.forEach((s, i) => { c.fillStyle = r ? '#17543a' : '#101113'; c.fillRect(i * 128, r * 128, 128, 128); c.fillStyle = c.strokeStyle = '#eceee8'; c.lineWidth = 4; c.font = `400 ${s.length > 1 ? 58 : 74}px ${ENGRAVED}`; c.fillText(s, i * 128 + 64, r * 128 + 68); c.strokeText(s, i * 128 + 64, r * 128 + 68); });
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return dayLift(std({ map: t, roughness: 0.5 })); });
  const body = lathe('cbb', [[3.6 * MM, 9 * MM], [4.4 * MM, 8.4 * MM], [4.6 * MM, 3 * MM], [5.4 * MM, 2.6 * MM], [5.6 * MM, 0]], 18);
  it.list.forEach(([x, y, code]) => {
    if (code === '-') return; if (code === 'o') { g.add(mesh(lathe('cbp', [[0, 0.9 * MM], [6.6 * MM, 0.9 * MM], [7.2 * MM, 0.4 * MM], [7.2 * MM, 0]], 24), m.plug, x, y, 0.8 * MM)); return; }
    const green = code.startsWith('g'), r = RATE.indexOf(green ? code.slice(1) : code); g.add(mesh(body, m.rubber, x, y, 0.6 * MM));
    const top = once('cbt' + r + green, () => { const q = new THREE.CircleGeometry(4.0 * MM, 20), uv = q.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, (Math.max(0, r) + 0.1 + uv.getX(i) * 0.8) / 6, (green ? 0 : 0.5) + (0.1 + uv.getY(i) * 0.8) / 2); return q; }); const t = mesh(top, mat, x, y, 9.7 * MM); g.add(t); });
}
