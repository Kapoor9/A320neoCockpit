// One map of the airfield, shared by the photo scenery and our own ground (12 km square, ~5.9 m a pixel):
//   R: our pavement (runway strips, taxiways, aprons, stands), where the photo ground is pressed flat
//   G: inside the airport fence, soft-edged (~40 m): here the photo mesh's ground is removed and our own graded
//      airfield (flat grass, pavement) shows instead - the photogrammetry's lumpy ground, melted vehicles and
//      half-aircraft are what made the airfield look uneven. Buildings (walls, roofs) of the photo mesh stay.
import * as THREE from 'three';
import { RUNWAYS, NET, APRONS, STANDS, BOUNDARY, ROADS, BUILDINGS } from './airport.js';
import { OURS } from './terminals.js';
import { afPixels, MASK_SPAN, MASK_N } from './masks.js';

export const AF_SPAN = MASK_SPAN, AF_MS = MASK_N;
let tex = null;
// the airport as the plain data masks.js draws from
export function maskData() {
  const B = BUILDINGS, rects = !B ? [] : [[B.T3.c[0] - 300, B.T3.c[1] + 160, 600, 560], ...[...B.hangars, ...B.cargo].map(([e, n, w, d]) => [e - w / 2 - 20, n + d / 2 + 20, w + 40, d + 40]), [-2900, 1400, 200, 160]];   // Delhi: terminals, hangars, cargo, the fuel farm
  return { runways: RUNWAYS.map((r) => ({ w: r.w, p80: r.P(-80), q80: r.P(r.len + 80), p60: r.P(-60), q60: r.P(r.len + 60) })), edges: NET.edges.map((e) => ({ k: e.kind, pts: e.pts })), aprons: APRONS, boundary: BOUNDARY, roads: ROADS.map((r) => ({ pts: r.pts, w: r.w })), rects,
    stands: STANDS.map((s) => ({ stop: s.stop, hdg: s.hdg, laneAt: s.laneAt })), ours: OURS && { polys: OURS.polys, stands: OURS.stands.map((s) => s.stop) } };
}
export const canvasCtx = (w, h) => { const cv = document.createElement('canvas'); cv.width = w; cv.height = h; return cv.getContext('2d', { willReadFrequently: true }); };
export function airfieldMask() {
  if (tex) return tex;
  tex = new THREE.DataTexture(afPixels(maskData(), canvasCtx), AF_MS, AF_MS, THREE.RGBAFormat); tex.minFilter = tex.magFilter = THREE.LinearFilter; tex.generateMipmaps = false;
  tex.flipY = false; tex.needsUpdate = true;
  return tex;
}
export function setAirfieldMask(px) { airfieldMask(); tex.image.data = px; tex.needsUpdate = true; }   // another airport's (masksWorker.js)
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
