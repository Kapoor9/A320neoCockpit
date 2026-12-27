// The airport ground station at JFK: a garage of four bays and an operations room you can walk into, with a marked yard in
// front where your car and its escorts wait (escort.js). Everything solid is one mesh; the glass, the paint on the ground
// and the pictures (signs, the wall map) are a few more. Its own frame: x to the right, z back (apt/jfk-station.js).
import * as THREE from 'three';
import { worldMaterial, U } from './shade.js';
import { NET, RUNWAYS, STANDS } from './airport.js';
import { STATION, YARD, ROAD, BLD } from './apt/jfk-station.js';

const FONT = '"B612", system-ui, sans-serif', [F0, F1, R0, R1] = BLD, H = 5.6, DIV = 2, BAY = [-20.75, -14.25, -7.75, -1.25], BW = 2.5, BH = 4.1;
// what a face is made of: 0 plain, 1 indoors (lit by the room's own lamps), 2 a lamp, 3 ribbed metal cladding, 4 roller door, 5 a screen
const WHITE = [0.70, 0.71, 0.71], DARK = [0.075, 0.09, 0.105], GREY = [0.34, 0.35, 0.36], YEL = [0.72, 0.48, 0.03], BLUE = [0.03, 0.16, 0.30];

class Solid {
  constructor() { this.p = []; this.n = []; this.c = []; this.i = []; }
  quad(a, b, c, d, n, col, k) { const o = this.p.length / 3; for (const q of [a, b, c, d]) { this.p.push(...q); this.n.push(...n); this.c.push(...col, k); } this.i.push(o, o + 1, o + 2, o, o + 2, o + 3); }
  // a box from f0 to f1 along, r0 to r1 across, y0 to y1 up
  box(f0, f1, r0, r1, y0, y1, col, k = 0) {
    const [x0, x1, z0, z1] = [r0, r1, -f1, -f0], q = (a, b, c, d, n) => this.quad(a, b, c, d, n, col, k);
    q([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1]); q([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1]);
    q([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0]); q([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0]);
    q([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0]); q([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0]);
  }
  tube(f, r, y0, y1, rad, col, k = 0, n = 14, rad1 = rad) { for (let i = 0; i < n; i++) { const a = (i / n) * 6.2832, b = ((i + 1) / n) * 6.2832, P = (t, y, R) => [r + Math.cos(t) * R, y, -f + Math.sin(t) * R], m = (a + b) / 2; this.quad(P(b, y0, rad), P(a, y0, rad), P(a, y1, rad1), P(b, y1, rad1), [Math.cos(m), 0, Math.sin(m)], col, k); this.quad(P(a, y1, rad1), [r, y1, -f], [r, y1, -f], P(b, y1, rad1), [0, 1, 0], col, k); } }
  mesh(mat) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3)); g.setAttribute('acol', new THREE.Float32BufferAttribute(this.c, 4)); g.setIndex(this.i); return new THREE.Mesh(g, mat); }
}
const solidMat = () => worldMaterial({ name: 'station', side: THREE.DoubleSide, attributes: 'attribute vec4 acol;', varyings: 'varying vec4 vC; varying vec3 vL, vLN;', vert: 'vC = acol; vL = position; vLN = normal;', frag: `
  float k = floor(vC.a + 0.5), fd = 1.0 - smoothstep(60.0, 220.0, distance(vW, camPos)); alb = vC.rgb; rough = 0.7;
  if (k == 1.0) {   // indoors: the lamps on the ceiling, softer into the corners
    vec3 warm = vec3(1.0, 0.95, 0.88); ao = 0.22; rough = 0.55; if (vLN.y > 0.5 && vL.y < 0.2) { alb *= 0.93 + 0.14 * n21(vL.xz * 3.0); rough = 0.25; }
    float low = 0.72 + 0.28 * smoothstep(0.0, 2.6, vL.y); emis = alb * warm * mix(0.16, 0.58, dusk) * low * (0.85 + 0.15 * abs(vLN.x));
  } else if (k == 2.0) { emis = alb * mix(1.5, 3.2, dusk); alb *= 0.3; }
  else if (k == 3.0) { float u = abs(vLN.x) > 0.5 ? vL.z : vL.x, r = fract(u / 0.30); alb *= 1.0 - 0.16 * fd * smoothstep(0.30, 0.42, abs(r - 0.5)); alb *= 0.94 + 0.06 * n21(vec2(u * 0.7, vL.y * 1.3)); alb *= mix(0.80, 1.0, smoothstep(0.1, 1.2, vL.y)); rough = 0.45; }
  else if (k == 4.0) { alb *= 0.86 + 0.14 * sin(vL.y * 42.0) * fd; rough = 0.5; }
  else if (k == 5.0) { emis = alb * mix(0.55, 0.9, dusk); alb *= 0.1; rough = 0.15; }
  else { alb *= 0.95 + 0.05 * n21(vL.xz * 2.0 + vL.y); ao = 0.8 + 0.2 * smoothstep(0.0, 0.8, vL.y); }` });
function picture(w, h, draw, lit, day = 0.05) {   // a painted or lit panel
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const c = cv.getContext('2d'); draw(c, w, h); const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return worldMaterial({ name: 'station picture', varyings: 'varying vec2 vUv;', vert: 'vUv = uv;', transparent: true, polygonOffset: 1, uniforms: { map: { value: t }, lt: { value: new THREE.Vector2(day, lit) } }, decl: 'uniform sampler2D map; uniform vec2 lt;', frag: 'vec4 t = texture2D(map, vUv); alb = t.rgb * 0.85; alpha = t.a; if (alpha < 0.01) discard; rough = 0.6; emis = t.rgb * mix(lt.x, lt.y, dusk);' });
}
const panel = (w, h, mat, f, r, y, turn) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat); m.position.set(r, y, -f); m.rotation.y = turn; m.renderOrder = 6; return m; };

function yardPaint() {   // everything painted on the yard, 4 cm to a dot
  const [f0, f1, r0, r1] = YARD, W = 2048, S = W / (f1 - f0), Hh = Math.round((r1 - r0) * S);
  const mat = picture(W, Hh, (c) => {
    const X = (f) => (f - f0) * S, Y = (r) => (r - r0) * S, line = (P, w, col, dash = []) => { c.strokeStyle = col; c.lineWidth = w * S; c.setLineDash(dash.map((x) => x * S)); c.beginPath(); P.forEach(([f, r], i) => (i ? c.lineTo(X(f), Y(r)) : c.moveTo(X(f), Y(r)))); c.stroke(); c.setLineDash([]); };
    const y = 'rgba(226,170,30,.93)', w = 'rgba(232,232,226,.9)'; c.lineJoin = 'miter';
    for (const s of [-1, 1]) line([[f0 + 2, 2.5 + s * 2.1], [f1 + 1, 2.5 + s * 2.1]], 0.14, w); line([[f0 + 2, 9.4], [f1 + 1, 9.4]], 0.12, w, [1.5, 1.5]);   // the convoy's lane, the way in
    const T = (s, f, r, px, col, rot = 0) => { c.save(); c.translate(X(f), Y(r)); c.rotate(rot); c.fillStyle = col; c.font = `700 ${px * S}px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(s, 0, 0); c.restore(); };
    [['LEAD', 12], ['ESCORT 1', 4.6], ['ESCORT 2', -2.8], ['ESCORT 3', -10.2]].forEach(([s, f]) => { line([[f - 3, 0.75], [f + 3, 0.75], [f + 3, 4.25], [f - 3, 4.25], [f - 3, 0.75]], 0.10, y); T(s, f, 5.75, 0.72, y); });
    BAY.forEach((f, i) => { for (const s of [-1, 1]) line([[f + s * BW, -11], [f + s * BW, -4.2]], 0.12, y); T(String(i + 1), f, -6.2, 1.7, y); });
    c.save(); c.beginPath(); c.rect(X(3.2), Y(-9.1), 18.6 * S, 2.6 * S); c.clip(); for (let f = 0; f < 28; f += 1.1) line([[f, -5.5], [f + 5, -10.5]], 0.14, y); c.restore(); line([[3.2, -9.1], [21.8, -9.1], [21.8, -6.5], [3.2, -6.5], [3.2, -9.1]], 0.12, y);   // keep clear, in front of the door
    for (const f of [26, -18]) { c.fillStyle = w; c.beginPath(); for (const [a, b] of [[f + 3, 2.5], [f + 1, 1.7], [f + 1, 2.3], [f - 2, 2.3], [f - 2, 2.7], [f + 1, 2.7], [f + 1, 3.3]]) c.lineTo(X(a), Y(b)); c.fill(); }
    for (let i = 0; i < 7; i++) line([[-22 + i * 3.1, 14.2], [-22 + i * 3.1, 19.8]], 0.10, w); line([[-22, 19.8], [-3.4, 19.8]], 0.10, w); T('VISITORS', -12.7, 13.1, 0.8, w);
    c.globalCompositeOperation = 'destination-out'; for (let i = 0; i < 900; i++) { c.fillStyle = `rgba(0,0,0,${0.15 + Math.random() * 0.5})`; c.fillRect(Math.random() * W, Math.random() * Hh, 1 + Math.random() * 5, 1 + Math.random() * 3); }   // worn
  }, 0.0, 0.0);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(f1 - f0, r1 - r0), mat); m.rotation.set(-Math.PI / 2, 0, Math.PI / 2); m.position.set((r0 + r1) / 2, 0.058, -(f0 + f1) / 2); m.renderOrder = 3; return m;
}
function roadPaint() {
  const [f0, f1, r0, r1] = ROAD, L = f1 - f0 - 6, W = 2048, S = W / L, Hh = Math.round((r1 - r0) * S * 2);
  const mat = picture(W, Hh, (c) => { const X = (f) => f * S, Y = (r) => (r - r0) * S * 2, y = 'rgba(226,170,30,.93)', w = 'rgba(232,232,226,.9)', bar = (a, b, r, q, col) => { c.fillStyle = col; c.fillRect(X(a), Y(r), (b - a) * S, (q - r) * S * 2); };
    for (const r of [r0 + 0.35, r1 - 0.5]) bar(1, L, r, r + 0.15, w); for (let f = 2; f < L - 12; f += 6) bar(f, f + 3, 2.43, 2.57, y);
    bar(L - 9, L - 8.5, 2.7, r1 - 0.5, w); for (let i = 0; i < 9; i++) bar(L - 7.6, L - 7.1, r0 + 0.5 + i * 1.15, r0 + 1.05 + i * 1.15, '#c81f16');
    c.save(); c.translate(X(L - 14), Y(5.1)); c.scale(1, 2); c.rotate(Math.PI / 2); c.fillStyle = w; c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = `700 ${1.05 * S}px ${FONT}`; c.fillText('YIELD', 0, 1.4 * S); c.fillText('TO', 0, 0); c.font = `700 ${0.78 * S}px ${FONT}`; c.fillText('AIRCRAFT', 0, -1.3 * S); c.restore(); }, 0, 0);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(L, r1 - r0), mat); m.rotation.set(-Math.PI / 2, 0, Math.PI / 2); m.position.set((r0 + r1) / 2, 0.058, -(f0 + L / 2)); m.renderOrder = 3; return m;
}
function wallMap(c, W, Hh) {   // the ops room's map of the airport
  c.fillStyle = '#071219'; c.fillRect(0, 0, W, Hh); const all = RUNWAYS.flatMap((r) => [r.a, r.b]).concat(STANDS.map((s) => s.stop), [STATION.O]), lo = [0, 1].map((k) => Math.min(...all.map((p) => p[k]))), hi = [0, 1].map((k) => Math.max(...all.map((p) => p[k]))), z = Math.min((W - 80) / (hi[0] - lo[0] || 1), (Hh - 70) / (hi[1] - lo[1] || 1)), mx = (lo[0] + hi[0]) / 2, my = (lo[1] + hi[1]) / 2, X = (p) => W / 2 + (p[0] - mx) * z, Y = (p) => Hh / 2 - (p[1] - my) * z, ln = (P, w, col) => { c.strokeStyle = col; c.lineWidth = w; c.beginPath(); P.forEach((p, i) => (i ? c.lineTo(X(p), Y(p)) : c.moveTo(X(p), Y(p)))); c.stroke(); };
  for (const e of NET.edges) if (e.kind !== 'runway') ln(e.pts, e.kind === 'stand' ? 0.8 : 2, e.kind === 'stand' ? '#23465a' : '#2f6d8c'); for (const r of RUNWAYS) ln([r.a, r.b], 7, '#dfe9ee'); const s = STATION.O; c.fillStyle = '#46dd80'; c.beginPath(); c.arc(X(s), Y(s), 9, 0, 7); c.fill();
  c.font = `700 30px ${FONT}`; c.fillText('Ground station', X(s) + 18, Y(s) + 10); c.fillStyle = '#e8eef1'; c.font = `700 40px ${FONT}`; c.fillText(`${STATION.name} airfield`, 36, 64);
}

export function buildStation() {
  const g = new THREE.Group(); g.name = 'station'; g.position.set(STATION.O[0], 0, -STATION.O[1]); g.rotation.y = (-STATION.hdg * Math.PI) / 180; const S = new Solid(), B = S.box.bind(S), IN = R0 + 0.22, OUT = R1 - 0.22;
  // ---- the shell: walls, roof, parapet
  B(F0, F1, R0, R0 + 0.2, 0, H, WHITE, 3); B(F0, F0 + 0.2, R0, R1, 0, H, WHITE, 3); B(F1 - 0.2, F1, R0, R1, 0, H, WHITE, 3); B(DIV - 0.1, DIV + 0.1, IN, OUT, 0, H - 0.4, [0.62, 0.63, 0.63], 1);
  B(F0, F1, R0, R1, H - 0.35, H, GREY); B(F0 - 0.15, F1 + 0.15, R0 - 0.15, R0 + 0.15, H, H + 0.55, DARK); B(F0 - 0.15, F1 + 0.15, R1 - 0.1, R1 + 0.25, H - 0.05, H + 0.55, DARK); for (const f of [F0, F1]) B(f - 0.15, f + 0.15, R0, R1, H, H + 0.55, DARK);
  B(F0 - 0.16, F1 + 0.16, R1 + 0.25, R1 + 0.27, H + 0.02, H + 0.10, [0.05, 0.62, 0.85], 2);   // a thin blue line of light along the front
  // linings: what you see from indoors
  for (const [a, b, col] of [[F0 + 0.2, DIV - 0.1, [0.60, 0.61, 0.60]], [DIV + 0.1, F1 - 0.2, [0.62, 0.61, 0.58]]]) { B(a, b, IN - 0.02, IN, 0, H - 0.6, col, 1); B(a, b, IN, OUT, 0.03, 0.07, a < 0 ? [0.30, 0.31, 0.32] : [0.24, 0.25, 0.27], 1); B(a, b, IN, OUT, H - 0.62, H - 0.6, a < 0 ? [0.30, 0.31, 0.32] : [0.66, 0.66, 0.65], 1); }
  B(F0 + 0.2, F0 + 0.22, IN, OUT, 0, H - 0.6, [0.60, 0.61, 0.60], 1); B(F1 - 0.22, F1 - 0.2, IN, OUT, 0, H - 0.6, [0.62, 0.61, 0.58], 1); B(F0 + 0.22, DIV - 0.1, IN, IN + 0.02, 1.1, 1.45, BLUE, 1);
  // ---- the garage front: piers, header, one door down and three up
  let e = F0; for (const f of [...BAY, null]) { const to = f === null ? DIV + 0.3 : f - BW; B(e, to, R1 - 0.3, R1, 0, BH, WHITE, 3); e = f === null ? e : f + BW; } B(F0, DIV + 0.3, R1 - 0.3, R1, BH, H, WHITE, 3);
  BAY.forEach((f, i) => { if (!i) { B(f - BW, f + BW, R1 - 0.24, R1 - 0.18, 0, BH, [0.42, 0.44, 0.46], 4); B(f - 0.6, f + 0.6, R1 - 0.17, R1 - 0.16, 1.45, 1.75, [0.05, 0.07, 0.08]); } else B(f - BW, f + BW, R1 - 0.75, R1 - 0.32, BH - 0.05, BH + 0.42, [0.42, 0.44, 0.46], 4);
    for (const s of [-1, 1]) { const q = f + s * (BW + 0.18); B(q - 0.09, q + 0.09, R1, R1 + 0.02, 0, BH, YEL); S.tube(q, R1 + 0.75, 0.05, 1.05, 0.085, YEL); S.tube(q, R1 + 0.75, 0.78, 0.90, 0.088, [0.05, 0.05, 0.05]); }
    B(f - 0.35, f + 0.35, R1 + 0.02, R1 + 0.22, BH + 0.28, BH + 0.42, DARK); B(f - 0.3, f + 0.3, R1 + 0.04, R1 + 0.2, BH + 0.26, BH + 0.28, [1, 0.93, 0.80], 2);
    for (const r of [-22.4, -18, -13.6]) B(f - 1.6, f + 1.6, r - 0.07, r + 0.07, H - 0.68, H - 0.63, [1, 0.97, 0.92], 2); });
  // in the garage: chargers on the back wall, tool chests, a bench, shelves with boxes, tyres
  for (const f of BAY) { B(f - 0.22, f + 0.22, IN, IN + 0.24, 1.0, 1.75, [0.78, 0.79, 0.79], 1); B(f - 0.14, f + 0.14, IN + 0.24, IN + 0.25, 1.45, 1.62, [0.1, 0.75, 0.95], 5); S.tube(f + 0.32, IN + 0.1, 0.9, 1.35, 0.03, [0.03, 0.03, 0.03], 1, 6); }
  for (const f of [-17.5, -4.5]) { B(f - 0.55, f + 0.55, IN + 0.05, IN + 0.65, 0.12, 1.02, [0.42, 0.035, 0.025], 1); for (let y = 0.24; y < 0.95; y += 0.17) B(f - 0.5, f + 0.5, IN + 0.65, IN + 0.665, y, y + 0.02, [0.5, 0.5, 0.5], 1); B(f - 0.58, f + 0.58, IN + 0.03, IN + 0.68, 1.02, 1.06, [0.05, 0.05, 0.05], 1); }
  B(-12.2, -9.8, IN + 0.05, IN + 0.75, 0.86, 0.92, [0.36, 0.24, 0.13], 1); for (const f of [-12.1, -9.95]) B(f, f + 0.06, IN + 0.1, IN + 0.7, 0.06, 0.86, GREY, 1); B(-12.2, -9.8, IN + 0.01, IN + 0.03, 1.5, 2.6, [0.16, 0.18, 0.20], 1); for (let i = 0; i < 9; i++) B(-12 + i * 0.24, -11.94 + i * 0.24, IN + 0.03, IN + 0.05, 1.75, 2.0 + (i * 37 % 5) * 0.1, [0.6, 0.6, 0.6], 1);
  for (const y of [0.15, 0.95, 1.75, 2.55]) { B(-23.75, -23.15, -23.5, -13, y, y + 0.05, [0.10, 0.20, 0.34], 1); for (let i = 0; i < 11; i++) { const q = (i * 53 + y * 100) % 7; if (q > 1.4) B(-23.68, -23.24, -23.3 + i * 0.92, -22.75 + i * 0.92, y + 0.05, y + 0.2 + q * 0.05, i % 3 ? [0.44, 0.33, 0.20] : [0.12, 0.14, 0.16], 1); } } for (const r of [-23.5, -18.3, -13.1]) for (const f of [-23.75, -23.2]) B(f, f + 0.05, r, r + 0.05, 0, 3, [0.10, 0.20, 0.34], 1);
  for (const [f, r, n] of [[0.9, -23.9, 4], [0.9, -23.1, 3], [0.9, -22.3, 4]]) for (let i = 0; i < n; i++) S.tube(f, r, 0.08 + i * 0.27, 0.32 + i * 0.27, 0.36, [0.03, 0.03, 0.032], 1, 18);
  // ---- the operations room: a glass front with an open doorway, desks, screens
  const D0 = 10.8, D1 = 13.4, GH = 3.5; B(DIV + 0.3, F1, R1 - 0.3, R1, GH, H, WHITE, 3); for (const [a, b] of [[DIV + 0.3, D0], [D1, F1 - 0.2]]) { B(a, b, R1 - 0.22, R1 - 0.06, 0, 0.4, DARK); const n = Math.round((b - a) / 1.7); for (let i = 0; i <= n; i++) { const f = a + ((b - a) * i) / n; B(f - 0.04, f + 0.04, R1 - 0.2, R1 - 0.08, 0.4, GH, DARK); } }
  B(DIV + 0.6, F1 - 0.6, R1, R1 + 0.06, 3.98, 5.26, DARK);   // the band the name stands on
  B(D0 - 0.9, D1 + 0.9, R1, R1 + 1.7, GH - 0.45, GH - 0.28, DARK); for (const f of [D0 + 0.4, (D0 + D1) / 2, D1 - 0.4]) B(f - 0.1, f + 0.1, R1 + 0.7, R1 + 0.9, GH - 0.47, GH - 0.45, [1, 0.95, 0.85], 2);   // a canopy over the door
  for (const r of [-23, -19.6, -16.2, -12.8]) for (const f of [5, 9, 13, 17, 20.2]) B(f - 0.6, f + 0.6, r - 0.3, r + 0.3, H - 0.68, H - 0.63, [1, 0.98, 0.94], 2);
  for (const [f, r] of [[6.2, -20.4], [9.4, -20.4], [15, -20.4], [18.2, -20.4], [6.2, -17], [18.2, -17]]) { B(f - 0.8, f + 0.8, r - 0.38, r + 0.38, 0.71, 0.75, [0.52, 0.42, 0.30], 1); for (const s of [-0.74, 0.7]) B(f + s, f + s + 0.04, r - 0.35, r + 0.35, 0.07, 0.71, [0.12, 0.13, 0.14], 1);
    for (const s of [-0.36, 0.36]) { B(f + s - 0.31, f + s + 0.31, r - 0.24, r - 0.21, 0.92, 1.28, [0.03, 0.03, 0.035], 1); B(f + s - 0.29, f + s + 0.29, r - 0.21, r - 0.205, 0.94, 1.26, s < 0 ? [0.05, 0.30, 0.42] : [0.08, 0.34, 0.20], 5); B(f + s - 0.03, f + s + 0.03, r - 0.24, r - 0.2, 0.75, 0.94, [0.03, 0.03, 0.035], 1); }
    B(f - 0.25, f + 0.25, r + 0.62, r + 1.08, 0.44, 0.52, [0.04, 0.07, 0.11], 1); B(f - 0.24, f + 0.24, r + 1.04, r + 1.1, 0.52, 1.02, [0.04, 0.07, 0.11], 1); S.tube(f, r + 0.85, 0.08, 0.44, 0.04, [0.2, 0.2, 0.2], 1, 8); }
  B(3.4, 4.2, -13.8, -12, 0.07, 1.05, [0.30, 0.31, 0.33], 1); for (let i = 0; i < 6; i++) B(F1 - 0.75, F1 - 0.24, -23.6 + i * 0.62, -23.02 + i * 0.62, 0.1, 2.0, i % 2 ? [0.08, 0.20, 0.32] : [0.10, 0.23, 0.36], 1);
  // ---- outside: the kerb, plant on the roof, the mast, two light poles, chargers beside the lane
  B(DIV, F1, R1, R1 + 1.7, 0.0, 0.13, [0.42, 0.42, 0.40]); for (const f of [-19, -9, 9]) { B(f - 1.3, f + 1.3, -20.5, -18.6, H, H + 1.25, [0.55, 0.56, 0.56], 3); B(f - 0.5, f + 0.5, -20, -19.1, H + 1.25, H + 1.3, DARK); }
  S.tube(19, -23, H, H + 10, 0.09, GREY, 0, 8, 0.05); for (const y of [2.5, 5, 7.5]) B(18.5, 19.5, -23.03, -22.97, H + y, H + y + 0.05, GREY); S.tube(19, -23, H + 10, H + 10.22, 0.09, [1, 0.03, 0.02], 2, 10); S.tube(15.5, -22, H, H + 1.1, 0.5, [0.75, 0.75, 0.74], 0, 20, 0.42);
  for (const f of [-30, 30]) { S.tube(f, 11.8, 0, 9, 0.11, GREY, 0, 10, 0.07); B(f - 0.9, f + 0.9, 11.2, 11.6, 8.95, 9.1, DARK); B(f - 0.85, f + 0.85, 11.22, 11.58, 8.93, 8.95, [1, 0.96, 0.88], 2); B(f - 0.3, f + 0.3, 11.5, 12.1, 0, 0.5, [0.45, 0.45, 0.43]); }
  for (const f of [8.3, 0.9, -6.5]) { B(f - 0.2, f + 0.2, -0.75, -0.45, 0, 1.55, [0.74, 0.75, 0.75]); B(f - 0.13, f + 0.13, -0.45, -0.44, 1.12, 1.36, [0.1, 0.8, 0.45], 5); }
  const solid = S.mesh(solidMat()); solid.name = 'station building'; g.add(solid);
  // ---- glass
  const P = []; for (const [a, b] of [[DIV + 0.3, D0], [D1, F1 - 0.2]]) P.push(R1 - 0.14, 0.4, -a, R1 - 0.14, 0.4, -b, R1 - 0.14, GH, -b, R1 - 0.14, 0.4, -a, R1 - 0.14, GH, -b, R1 - 0.14, GH, -a); const gg = new THREE.BufferGeometry(); gg.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); gg.computeVertexNormals();
  const gm = worldMaterial({ name: 'station glass', transparent: true, side: THREE.DoubleSide, frag: 'vec3 vv = normalize(camPos - vW), rv = reflect(-vv, nrm); float F = 0.05 + 0.75 * pow(1.0 - max(dot(nrm, vv), 0.0), 4.0); alb = vec3(0.01); rough = 0.06; emis = (rv.y > 0.0 ? skyRad(rv) : gndCol * 0.4) * F * (1.0 - 0.85 * night); alpha = clamp(0.14 + F, 0.0, 0.9);' }); gm.depthWrite = false; const glass = new THREE.Mesh(gg, gm); glass.renderOrder = 21; glass.name = 'station glass'; g.add(glass);
  // ---- the signs and the wall map
  const E = Math.PI / 2, sign = (w, s, px, col = '#f3f6f8') => picture(Math.round(w * 110), 132, (c, W, h) => { c.fillStyle = col; c.font = `700 ${px}px ${FONT}`; c.textAlign = 'left'; c.textBaseline = 'middle'; c.fillText(s, 6, h / 2 + 4); }, 1.9, 0.35);
  g.add(panel(16.5, 1.2, sign(16.5, `${STATION.name} Ground Station`, 104), 11.4, R1 + 0.08, 4.62, E)); BAY.forEach((f, i) => g.add(panel(0.9, 0.9, picture(128, 128, (c) => { c.fillStyle = '#e2aa1e'; c.font = `700 104px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(String(i + 1), 64, 70); }, 0.8), f, R1 + 0.03, 5.02, E)));
  g.add(panel(7.6, 3.1, picture(1240, 506, wallMap, 0.95, 0.6), 12, IN + 0.05, 2.75, E)); g.add(yardPaint(), roadPaint(), pools());
  g.traverse((o) => { if (o.isMesh) o.frustumCulled = true; }); return g;
}
// the lamps' light on the yard at night: under the poles, in front of the open bays and the glass
function pools() {
  const [f0, f1, , r1] = YARD, r0 = R1, m = new THREE.Mesh(new THREE.PlaneGeometry(r1 - r0, f1 - f0).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -12, uniforms: { dusk: U.dusk },
    vertexShader: 'varying vec3 vL; void main(){ vL = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying vec3 vL; uniform float dusk; float lamp(vec3 p, vec3 l, float i){ vec3 d = l - p; float q = dot(d, d); return i * d.y / (q * sqrt(q)); }
      void main(){ if (dusk < 0.01) discard; vec3 p = vec3(vL.x + ${((r0 + r1) / 2).toFixed(2)}, 0.0, -vL.z + ${((f0 + f1) / 2).toFixed(2)}); float e = 0.0; for (int i = 0; i < 2; i++) e += lamp(p, vec3(11.4, 9.0, i == 0 ? -30.0 : 30.0), 110.0);
        e += lamp(p, vec3(-10.9, 4.4, -20.75), 14.0) + lamp(p, vec3(-10.9, 4.4, -14.25), 14.0) + lamp(p, vec3(-10.9, 4.4, -7.75), 14.0) + lamp(p, vec3(-10.9, 4.4, -1.25), 14.0) + lamp(p, vec3(-10.6, 3.0, 12.0), 16.0) + lamp(p, vec3(-11.0, 2.2, 6.5), 8.0) + lamp(p, vec3(-11.0, 2.2, 17.5), 8.0);
        vec2 q = min(vec2(p.x + 11.0, 38.0 - abs(p.z)), vec2(21.0 - p.x, 1e3)); e *= smoothstep(0.0, 4.0, min(q.y, 21.0 - p.x)); gl_FragColor = vec4(vec3(1.0, 0.92, 0.78) * e * 0.12 * dusk, 1.0); }` }));
  m.position.set((r0 + r1) / 2, 0.062, -(f0 + f1) / 2); m.renderOrder = 4; m.name = 'station lamplight'; return m;
}
