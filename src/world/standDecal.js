// The ground right round our own aircraft, painted at ~6 cm a pixel: what you actually see from the cockpit and the
// cabin window on a real stand. Lives in the stand frame (the same frame as the ground handling: x right, z aft,
// nose wheel at 0), 64 m wide x 120 m long.
//   R: rubber and grime (main- and nose-gear tracks along the lead-in, scuffs where tyres turned, drips)
//   G: white paint (stand number, "A320" stop text, safety boxes, walkway)
//   B: yellow paint (lead-in arrow, stop text, equipment boxes)
//   A: steel (hydrant pit lids, manhole covers, slotted drain channel) - 1 = steel, 0.5 = rim/slot (dark)
import * as THREE from 'three';
import { OWN_STAND, onAirport } from './airport.js';

export const SD_BOX = [-32, -45, 64, 120];   // x0, z0, width, length (m)
let tex = null;

function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

export function standDecal() {
  if (tex) return tex;
  const W = 1024, H = 1920, S = W / SD_BOX[2];
  const X = (x) => (x - SD_BOX[0]) * S, Z = (z) => (z - SD_BOX[1]) * S;
  const mk = () => { const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, W, H); g.fillStyle = g.strokeStyle = '#fff'; return g; };
  const r = rng(907);

  // ---- R: rubber. Each arrival leaves a slightly different line, so draw a few hundred faint passes.
  const Rg = mk(); Rg.lineCap = 'round';
  for (let k = 0; k < 260; k++) {
    const off = (r() - 0.5) * 1.1 + (r() - 0.5) * 0.6, curl = (r() - 0.5) * 0.9, a = 0.03 + r() * 0.04;
    for (const [gx, w] of [[0, 0.55], [-3.8, 0.9], [3.8, 0.9]]) {
      Rg.globalAlpha = a * (gx ? 1 : 0.8); Rg.lineWidth = w * S; Rg.beginPath();
      for (let z = 76; z >= (gx ? 12.5 : 0); z -= 2) { const t = Math.max(0, z - 10) / 66; Rg.lineTo(X(gx + off + curl * t * t * 6), Z(z)); }
      Rg.stroke();
    }
  }
  // scrub marks where the nose wheel was steered in the last metres, and blotches where tyres stood
  for (let k = 0; k < 40; k++) { Rg.globalAlpha = 0.04 + r() * 0.05; Rg.lineWidth = (0.2 + r() * 0.3) * S; Rg.beginPath();
    const z0 = r() * 12, x0 = (r() - 0.5) * 0.8; Rg.moveTo(X(x0), Z(z0)); Rg.quadraticCurveTo(X(x0 + (r() - 0.5) * 1.5), Z(z0 - 2), X(x0 + (r() - 0.5) * 2.5), Z(z0 - 4)); Rg.stroke(); }
  const blot = (x, z, rad, a, n = 14) => { for (let i = 0; i < n; i++) { Rg.globalAlpha = a * (0.3 + r() * 0.7); Rg.beginPath();
    Rg.ellipse(X(x + (r() - 0.5) * rad), Z(z + (r() - 0.5) * rad), (0.2 + r() * rad * 0.5) * S, (0.2 + r() * rad * 0.4) * S, r() * 3, 0, 7); Rg.fill(); } };
  for (const s of [-1, 1]) { blot(3.8 * s, 12.5, 1.6, 0.35); blot(5.6 * s, 9.5, 2.4, 0.22, 22); }   // gear, engines
  blot(0, 0.3, 1.0, 0.3); blot(0, 30.5, 2.2, 0.18, 18); blot(9.5, 10.5, 2.0, 0.12);   // nose wheel, APU, fuel point
  // the general dirt of a working apron: lighter grain everywhere, heavier near the terminal end
  for (let i = 0; i < 900; i++) { Rg.globalAlpha = 0.015 + r() * 0.03; Rg.beginPath(); Rg.arc(r() * W, r() * H, (0.3 + r() * 1.8) * S, 0, 7); Rg.fill(); }

  // ---- G and B: paint
  const Gg = mk(), Bg = mk();
  const text = (g, str, x, z, size, rot = 0) => { g.save(); g.translate(X(x), Z(z)); g.rotate(rot); g.font = `bold ${size * S}px "Arial Narrow", Arial, sans-serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.scale(0.78, 1.55); g.fillText(str, 0, 0); g.restore(); };
  const rect = (g, x, z, w, l, lw) => { g.lineWidth = lw * S; g.strokeRect(X(x), Z(z), w * S, l * S); };
  const num = (OWN_STAND.match(/(\d+)[A-Z]*$/) || ['', '7'])[1].replace(/^0+/, '') || '7';
  // stand number ahead of the stop line, read by the pilot coming in (so upside down from the aircraft's tail)
  Bg.globalAlpha = 1; text(Bg, num, 0, -11, 3.0);
  // "A320" by the A320 stop bar, a slimmer "A321" a bit further on, read from the cockpit
  text(Bg, 'A320', 3.6, -0.2, 0.9); text(Bg, 'A321', 3.6, -3.1, 0.9);
  Bg.lineWidth = 0.3 * S; Bg.beginPath(); Bg.moveTo(X(1.4), Z(-3)); Bg.lineTo(X(2.4), Z(-3)); Bg.stroke();   // the A321 stop mark
  // lead-in arrows every 25 m on the line
  for (const z of [22, 47, 72]) { Bg.beginPath(); Bg.moveTo(X(0), Z(z - 2.6)); Bg.lineTo(X(-0.7), Z(z)); Bg.lineTo(X(0.7), Z(z)); Bg.closePath(); Bg.fill(); }
  // equipment restraint area: dashed yellow boxes for the belt loader, catering and the GPU, hatched "no parking"
  Bg.setLineDash([0.9 * S, 0.6 * S]);
  rect(Bg, 6.5, 1.0, 6, 5, 0.15); rect(Bg, 6.5, 14.5, 6, 6, 0.15); rect(Bg, -14, 22, 7, 6, 0.15);
  Bg.setLineDash([]);
  Bg.save(); Bg.beginPath(); Bg.rect(X(-3), Z(-30), 6 * S, 7 * S); Bg.clip(); Bg.lineWidth = 0.25 * S;
  for (let k = -12; k < 12; k++) { Bg.beginPath(); Bg.moveTo(X(-3 + k), Z(-30)); Bg.lineTo(X(4 + k), Z(-23)); Bg.stroke(); }
  Bg.restore(); rect(Bg, -3, -30, 6, 7, 0.2);
  // white: the pedestrian walkway from the terminal edge to the L1 door, and the wing-walker safety lines
  Gg.globalAlpha = 1;
  for (let x = -12; x <= -6; x += 1.0) { Gg.fillRect(X(x), Z(-6), 0.5 * S, 4 * S); }
  Gg.lineWidth = 0.15 * S; Gg.setLineDash([1.2 * S, 0.8 * S]);
  for (const s of [-1, 1]) { Gg.beginPath(); Gg.moveTo(X(21 * s), Z(-10)); Gg.lineTo(X(21 * s), Z(40)); Gg.stroke(); }
  Gg.setLineDash([]); text(Gg, 'NO PARKING', 0, -26.5, 0.8);
  text(Gg, 'BAGGAGE', 9.5, 3.5, 0.55); text(Gg, 'CATERING', 9.5, 17.5, 0.6);

  // ---- A: steel. Hydrant pits under the right wing, manholes, a slotted drain channel across the stand
  const Ag = mk();
  const lid = (x, z, rad) => { Ag.fillStyle = '#808080'; Ag.beginPath(); Ag.arc(X(x), Z(z), (rad + 0.08) * S, 0, 7); Ag.fill();
    Ag.fillStyle = '#fff'; Ag.beginPath(); Ag.arc(X(x), Z(z), rad * S, 0, 7); Ag.fill();
    Ag.fillStyle = '#808080'; Ag.fillRect(X(x - 0.05), Z(z - rad * 0.6), 0.1 * S, rad * 1.2 * S); };   // hinge bar
  lid(9.8, 9.6, 0.42); lid(9.8, 12.2, 0.42); lid(-9.8, 9.6, 0.42); lid(-16, -4, 0.35); lid(14, 33, 0.35); lid(-7, 44, 0.35);
  Ag.fillStyle = '#fff'; Ag.fillRect(X(-31), Z(-15.2), 62 * S, 0.3 * S);   // drain grate
  Ag.fillStyle = '#808080'; for (let x = -31; x < 31; x += 0.12) Ag.fillRect(X(x), Z(-15.15), 0.05 * S, 0.2 * S);
  Ag.fillStyle = '#808080'; Ag.fillRect(X(-31), Z(-15.3), 62 * S, 0.1 * S);
  for (const [x, z] of [[9.8, 9.6], [9.8, 12.2], [-9.8, 9.6]]) {   // the yellow ring painted round each fuel pit
    Bg.lineWidth = 0.15 * S; Bg.beginPath(); Bg.arc(X(x), Z(z), 0.75 * S, 0, 7); Bg.stroke(); }

  const get = (g) => g.getImageData(0, 0, W, H).data;
  const R = get(Rg), G = get(Gg), B = get(Bg), A = get(Ag), out = new Uint8Array(W * H * 4);
  for (let i = 0; i < W * H; i++) { out[i * 4] = R[i * 4]; out[i * 4 + 1] = G[i * 4]; out[i * 4 + 2] = B[i * 4]; out[i * 4 + 3] = A[i * 4]; }
  tex = new THREE.DataTexture(out, W, H, THREE.RGBAFormat); tex.flipY = false; tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter; tex.magFilter = THREE.LinearFilter; tex.anisotropy = 4; tex.needsUpdate = true;
  return tex;
}

// GLSL, for the apron shader: mixes the stand layer into col/rough. Needs aoInv (stand frame) from airfieldMask.js
export const SD_GLSL = /* glsl */`
uniform sampler2D sdTex;
vec4 standLayer(vec3 wp){ vec2 l = (aoInv * vec4(wp, 1.0)).xz; vec2 uv = (l - vec2(${SD_BOX[0]}.0, ${SD_BOX[1]}.0)) / vec2(${SD_BOX[2]}.0, ${SD_BOX[3]}.0);
  if (any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) return vec4(0.0); return texture2D(sdTex, uv); }
`;
