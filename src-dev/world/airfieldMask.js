// One map of the airfield, shared by the photo scenery and our own ground (12 km square, ~5.9 m a pixel):
//   R: our pavement (runway strips, taxiways, aprons, stands), where the photo ground is pressed flat
//   G: inside the airport fence, soft-edged (~40 m): here the photo mesh's ground is removed and our own graded
//      airfield (flat grass, pavement) shows instead - the photogrammetry's lumpy ground, melted vehicles and
//      half-aircraft are what made the airfield look uneven. Buildings (walls, roofs) of the photo mesh stay.
import * as THREE from 'three';
import { RUNWAYS, NET, APRONS, STANDS, BOUNDARY } from './airport.js';
import { OURS } from './terminals.js';

export const AF_SPAN = 12000, AF_MS = 2048;
let tex = null;
export function airfieldMask() {
  if (tex) return tex;
  const MS = AF_MS, SPAN = AF_SPAN;
  const X = (e) => ((e + SPAN / 2) / SPAN) * MS, Y = (n) => ((SPAN / 2 - n) / SPAN) * MS, S = MS / SPAN;
  const layer = (draw, blur) => {
    const cv = document.createElement('canvas'); cv.width = cv.height = MS; const c = cv.getContext('2d');
    c.fillStyle = '#000'; c.fillRect(0, 0, MS, MS); c.strokeStyle = c.fillStyle = '#fff'; c.lineCap = 'round'; c.lineJoin = 'round';
    if (blur) c.filter = `blur(${blur}px)`;
    draw(c); return c.getImageData(0, 0, MS, MS).data;
  };
  const line = (c, pts, w) => { c.lineWidth = w * S; c.beginPath(); pts.forEach(([e, n], i) => (i ? c.lineTo(X(e), Y(n)) : c.moveTo(X(e), Y(n)))); c.stroke(); };
  const poly = (c, P) => { c.beginPath(); P.forEach(([e, n], i) => (i ? c.lineTo(X(e), Y(n)) : c.moveTo(X(e), Y(n)))); c.closePath(); };
  const R = layer((c) => {
    for (const r of RUNWAYS) line(c, [r.P(-80), r.P(r.len + 80)], r.w + 40);
    for (const e of NET.edges) if (e.kind !== 'runway') line(c, e.pts, e.kind === 'stand' ? 46 : 40);
    for (const P of APRONS) { poly(c, P); c.fill(); c.lineWidth = 20 * S; c.stroke(); }
    for (const s of STANDS) { c.beginPath(); c.arc(X(s.stop[0]), Y(s.stop[1]), 40 * S, 0, Math.PI * 2); c.fill(); }
  }, 0);
  const G = layer((c) => { poly(c, BOUNDARY); c.fill(); c.lineWidth = 30 * S; c.stroke(); }, 4);
  // B: stains where aircraft stand: drips under the gear and engines at each stop point, the lead-in track
  const B = layer((c) => {
    for (const st of STANDS) {
      const h = ((st.hdg || 0) * Math.PI) / 180, fx = Math.sin(h), fy = Math.cos(h), rx = fy, ry = -fx;   // nose direction, right
      const at = (a, r) => [st.stop[0] + fx * a + rx * r, st.stop[1] + fy * a + ry * r];
      const blob = (p, rad, a) => { c.globalAlpha = a; c.beginPath(); c.arc(X(p[0]), Y(p[1]), Math.max(1.2, rad * S), 0, 7); c.fill(); };
      blob(at(0, 0), 3, 0.7); blob(at(-12.6, 3.8), 4, 0.8); blob(at(-12.6, -3.8), 4, 0.8); blob(at(-9, 5.8), 4, 0.6); blob(at(-9, -5.8), 4, 0.6);
      blob(at(-16, 9), 5, 0.35);   // by the fuel point on the wing
      if (st.laneAt) { c.globalAlpha = 0.3; line(c, [st.laneAt, st.stop], 6); }
    }
    c.globalAlpha = 1;
  }, 1.5);
  // A: the terminal area we build ourselves (terminals.js): there everything of the photo mesh goes, buildings and parked aircraft too
  const A = OURS && layer((c) => { for (const P of OURS.polys) { poly(c, P); c.fill(); c.lineWidth = 110 * S; c.stroke(); } for (const s of OURS.stands) { c.beginPath(); c.arc(X(s.stop[0]), Y(s.stop[1]), 95 * S, 0, 7); c.fill(); } }, 0);
  const out = new Uint8Array(MS * MS * 4);
  for (let i = 0; i < MS * MS; i++) { out[i * 4] = R[i * 4]; out[i * 4 + 1] = G[i * 4]; out[i * 4 + 2] = B[i * 4]; out[i * 4 + 3] = A ? A[i * 4] : 0; }
  tex = new THREE.DataTexture(out, MS, MS, THREE.RGBAFormat); tex.minFilter = tex.magFilter = THREE.LinearFilter; tex.generateMipmaps = false;
  tex.flipY = false; tex.needsUpdate = true;
  return tex;
}
// GLSL: x = east, z = -north. (getImageData rows run north to south, so row 0 is the north edge.)
export const AF_GLSL = /* glsl */`
uniform sampler2D afMask, aoTex; uniform mat4 aoInv; uniform float aoK; uniform vec4 aoBox;
// contact shadows round the parked aircraft and its ground handling (gse.js)
float contactAO(vec3 wp){ if (aoK <= 0.0) return 1.0; vec3 l = (aoInv * vec4(wp, 1.0)).xyz; vec2 uv = (l.xz - aoBox.xy) / aoBox.zw;
  if (any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) return 1.0; return 1.0 - aoK * texture2D(aoTex, uv).r; }
vec2 afUV(vec2 xz){ return vec2((xz.x + ${AF_SPAN / 2}.0) / ${AF_SPAN}.0, (xz.y + ${AF_SPAN / 2}.0) / ${AF_SPAN}.0); }
vec2 airfield(vec2 xz){ vec2 uv = afUV(xz); if (any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) return vec2(0.0); return texture2D(afMask, uv).rg; }
`;
export const AF = { afMask: { value: null }, photoOn: { value: 0 }, aoTex: { value: null }, aoInv: { value: new THREE.Matrix4() }, aoK: { value: 0 }, aoBox: { value: new THREE.Vector4(-25, -20, 50, 60) } };
