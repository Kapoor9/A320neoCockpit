// Apron floodlight masts: 28 m poles with a crown of lamps, beside the stands, as on every big apron. Their light is
// real light in the shading (shade.js floodLight): it pools on the concrete, lights the aircraft, the vehicles and the
// jet bridges from above, and glints on wet ground - some sodium (orange), more modern LED (cool white), the mix most
// airports have today. The masts sit on a 110 m grid (one texel per cell holds where in the cell the mast stands and
// its lamp type), so the shader finds the few masts near any point with a handful of texture reads.
import * as THREE from 'three';
import { STANDS } from './airport.js';
import { inTerminal } from './terminals.js';
import { U, worldMaterial } from './shade.js';

export const FL_CELL = 110, FL_N = 110, FL_ORG = -(FL_CELL * FL_N) / 2;
export function buildFloods() {
  const data = new Uint8Array(FL_N * FL_N * 4), masts = [];
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const used = new Set();
  for (const st of STANDS) {
    // a mast behind the stand (towards the terminal side), offset to one side, roughly every second stand
    const h = ((st.hdg || 0) * Math.PI) / 180, fx = Math.sin(h), fy = Math.cos(h);
    const e = st.stop[0] - fx * 8 + fy * 28, n = st.stop[1] - fy * 8 - fx * 28;
    if (inTerminal(e, n)) continue;
    const ci = Math.floor((e - FL_ORG) / FL_CELL), cj = Math.floor((-n - FL_ORG) / FL_CELL);   // cells in (x, z)
    if (ci < 0 || cj < 0 || ci >= FL_N || cj >= FL_N || used.has(ci + ',' + cj)) continue;
    used.add(ci + ',' + cj);
    const ox = (e - FL_ORG) / FL_CELL - ci, oz = (-n - FL_ORG) / FL_CELL - cj, led = rnd() < 0.65;
    const k = (cj * FL_N + ci) * 4; data[k] = Math.round(ox * 255); data[k + 1] = Math.round(oz * 255); data[k + 2] = led ? 255 : 128; data[k + 3] = 255;
    masts.push([FL_ORG + (ci + data[k] / 255) * FL_CELL, FL_ORG + (cj + data[k + 1] / 255) * FL_CELL, led]);
  }
  const tex = new THREE.DataTexture(data, FL_N, FL_N, THREE.RGBAFormat); tex.magFilter = tex.minFilter = THREE.NearestFilter; tex.generateMipmaps = false; tex.needsUpdate = true;
  U.fMap.value = tex;
  // the masts: galvanised pole, a platform and a ring of lamp heads facing down
  const parts = []; const col = [], gr = [];
  const add = (geo, x, y, z, c, emis) => { geo.translate(x, y, z); const n = geo.attributes.position.count; parts.push(geo); for (let i = 0; i < n; i++) { col.push(c.r, c.g, c.b); gr.push(emis); } };
  for (const [x, z, led] of masts) {
    add(new THREE.CylinderGeometry(0.18, 0.32, 28, 8).translate(0, 14, 0), x, 0, z, new THREE.Color(0x9a9ea2), 0);
    add(new THREE.CylinderGeometry(1.6, 1.6, 0.25, 12).translate(0, 28.2, 0), x, 0, z, new THREE.Color(0x6e7275), 0);
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; const g = new THREE.BoxGeometry(0.7, 0.32, 0.55); g.rotateY(-a); add(g, x + Math.cos(a) * 1.3, 27.8, z + Math.sin(a) * 1.3, new THREE.Color(led ? 0xe6ecf2 : 0xffb060), led ? 2 : 1); }
  }
  const merged = new THREE.BufferGeometry();
  let total = 0; for (const p of parts) total += p.attributes.position.count;
  const P = new Float32Array(total * 3), N = new Float32Array(total * 3); const I = []; let o = 0;
  for (const p of parts) { P.set(p.attributes.position.array, o * 3); N.set(p.attributes.normal.array, o * 3); const ix = p.index.array; for (let i = 0; i < ix.length; i++) I.push(ix[i] + o); o += p.attributes.position.count; }
  merged.setAttribute('position', new THREE.BufferAttribute(P, 3)); merged.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  merged.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); merged.setAttribute('lamp', new THREE.Float32BufferAttribute(gr, 1)); merged.setIndex(I);
  const m = worldMaterial({ name: 'flood masts', attributes: 'attribute vec3 color; attribute float lamp;', varyings: 'varying vec3 vC; varying float vLamp;', vert: 'vC = color; vLamp = lamp;',
    frag: `alb = vC * 0.6; rough = 0.5; if (vLamp > 0.5) { emis = (vLamp > 1.5 ? vec3(0.9, 0.95, 1.0) : vec3(1.0, 0.62, 0.25)) * 9.0 * dusk * step(nrm.y, -0.5); alb *= 1.0 - dusk * 0.5; }` });
  const mesh = new THREE.Mesh(merged, m); mesh.name = 'flood masts';
  return mesh;
}
