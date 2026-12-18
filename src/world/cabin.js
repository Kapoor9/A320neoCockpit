// A simple passenger cabin around the two window-seat cameras (in front of the wing, row 3; behind the wing): walls
// with window cut-outs, overhead bins, seats, floor and ceiling lights. Built once, hidden unless you sit in it.
// Frame: the aircraft's (x right, y up, z aft); the left-side window seats look out over the left wing / engine.
import * as THREE from 'three';
import { worldMaterial } from './shade.js';

export const SEATS = [
  // the eye sits in the window opening itself, at the A320's window height (no cabin drawn, just the view out); look: yaw from straight ahead (90 = left)
  // your eye a hand's width from the window, as when you lean to look out; ahead of the engine you look back at its
  // intake, behind the wing you look along it
  { name: 'Window seat, ahead of the engine', pos: [-1.74, 4.22, 3.98], yaw: 120, pitch: -16, win: 4.05 },
  { name: 'Window seat, behind the wing', pos: [-1.74, 4.22, 17.86], yaw: 100, pitch: -12, win: 17.89 },
];
const CY = 3.86, R = 1.86, Z0 = -0.5, Z1 = 22.5, PITCH = 0.533, WIN_Y = 4.24;

// one window bay (0.533 m long, all the way round), repeated along the cabin: sharp window edges at little cost
function wallTexture() {
  const W = 256, H = 4096, cv = document.createElement('canvas'); cv.width = W; cv.height = H; const c = cv.getContext('2d');
  const g = c.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#efece6'); g.addColorStop(0.5, '#d9d4ca'); g.addColorStop(1, '#efece6');
  c.fillStyle = g; c.fillRect(0, 0, W, H);
  const th = Math.acos((WIN_Y - CY) / R), circ = 2 * Math.PI * R, w = (0.23 / PITCH) * W, hh = (0.33 / circ) * H;
  for (const side of [1, -1]) {
    const v = (side > 0 ? th / (2 * Math.PI) : 1 - th / (2 * Math.PI)) * H, u = W / 2;
    c.fillStyle = '#c9c3b8'; roundRect(c, u - w * 0.82, v - hh * 0.78, w * 1.64, hh * 1.56, 38); c.fill();   // bezel
    c.fillStyle = '#b8b1a5'; roundRect(c, u - w * 0.62, v - hh * 0.62, w * 1.24, hh * 1.24, 30); c.fill();
    c.globalCompositeOperation = 'destination-out'; roundRect(c, u - w / 2, v - hh / 2, w, hh, 26); c.fill(); c.globalCompositeOperation = 'source-over';
  }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.wrapS = THREE.RepeatWrapping; return t;
}
function roundRect(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }

export function buildCabin() {
  const g = new THREE.Group(); g.name = 'cabin'; const L = Z1 - Z0;
  // wall: an inward-facing tube with the windows cut out of its texture
  const seg = 160, rows = 240, pos = [], uv = [], idx = [];
  for (let i = 0; i <= rows; i++) for (let j = 0; j <= seg; j++) {
    const z = Z0 + (L * i) / rows, th = (2 * Math.PI * j) / seg;
    pos.push(R * Math.sin(th), CY + R * Math.cos(th), z); uv.push((z - 1.9) / PITCH + 0.5, 1 - j / seg);
  }
  for (let i = 0; i < rows; i++) for (let j = 0; j < seg; j++) { const a = i * (seg + 1) + j, b = a + seg + 1; idx.push(a, a + 1, b, a + 1, b + 1, b); }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(idx); geo.computeVertexNormals();
  const tex = wallTexture();
  g.add(new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 0.45, side: THREE.DoubleSide, alphaTest: 0.5, color: 0xffffff, roughness: 0.8 })));
  const mats = {}; const box = (w, h, d, x, y, z, col) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mats[col] || (mats[col] = new THREE.MeshStandardMaterial({ color: col, roughness: col === 0xfff8e6 ? 0.3 : 0.85, emissive: col === 0xfff8e6 ? 0xfff2d8 : 0x000000, emissiveIntensity: 1.5 }))); m.position.set(x, y, z); g.add(m); return m; };
  // floor, ceiling panel, overhead bins with their lower lip, end bulkheads
  box(3.4, 0.05, L, 0, 2.86, Z0 + L / 2, 0x3a3f4a);
  box(1.2, 0.04, L, 0, 5.52, Z0 + L / 2, 0xf3f1ec);
  for (const s of [-1, 1]) { box(0.62, 0.5, L, s * 1.22, 5.08, Z0 + L / 2, 0xe9e6df); box(0.64, 0.05, L, s * 1.2, 4.82, Z0 + L / 2, 0xbfbab1); box(0.06, 0.04, L, s * 0.9, 5.36, Z0 + L / 2, 0xfff8e6); }
  for (const z of [Z0 + 0.02, Z1 - 0.02]) box(3.8, 3.8, 0.05, 0, CY, z, 0xd8d3ca);
  // seats: 3 + 3 per row, 31-inch pitch; back cushions and headrests in dark blue
  for (let z = 1.6; z < Z1 - 0.6; z += 0.79) for (const s of [-1, 1]) for (let k = 0; k < 3; k++) {
    const x = s * (0.42 + k * 0.47 + 0.0);
    box(0.44, 0.62, 0.1, x, 3.55, z + 0.32, 0x1f2b4d); box(0.44, 0.12, 0.46, x, 3.22, z + 0.08, 0x23305a); box(0.28, 0.16, 0.06, x, 3.94, z + 0.33, 0x2a3a6b);
    box(0.05, 0.22, 0.46, x + 0.22, 3.33, z + 0.08, 0x8d8f94);
  }
  // cabin lighting: warm ceiling lights along the aisle and soft fill (only on while you sit here)
  g.add(new THREE.HemisphereLight(0xfff6ea, 0x4a4038, 1.1));
  for (const z of [SEATS[0].pos[2], SEATS[1].pos[2]]) for (const dz of [-2.4, 0, 2.4]) { const l = new THREE.PointLight(0xfff1dc, 5, 7, 1.6); l.position.set(0, 5.3, z + dz); g.add(l); }
  g.visible = false; return g;
}

// ------------------------------------------------------------------ the window you look out of
// An A320 cabin window as you see it from your seat: the moulded sidewall panel round it, the deep bevelled reveal of
// the window shade housing, the scratched inner plastic pane, and the outer pane set back in the fuselage skin. Only
// this window and the wall round it are drawn (you never look anywhere else from the seat).
const WW = 0.235, WH = 0.335, WR = 0.085;   // window opening (m), corner radius
function rr(ctx, w, h, r) { ctx.moveTo(-w / 2 + r, -h / 2); ctx.lineTo(w / 2 - r, -h / 2); ctx.quadraticCurveTo(w / 2, -h / 2, w / 2, -h / 2 + r); ctx.lineTo(w / 2, h / 2 - r); ctx.quadraticCurveTo(w / 2, h / 2, w / 2 - r, h / 2); ctx.lineTo(-w / 2 + r, h / 2); ctx.quadraticCurveTo(-w / 2, h / 2, -w / 2, h / 2 - r); ctx.lineTo(-w / 2, -h / 2 + r); ctx.quadraticCurveTo(-w / 2, -h / 2, -w / 2 + r, -h / 2); }
function shapeRR(w, h, r) { const sh = new THREE.Shape(); rr(sh, w, h, r); return sh; }
function paneTexture() {
  const S = 512, cv = document.createElement('canvas'); cv.width = cv.height = S; const c = cv.getContext('2d'), R = (a, b) => a + Math.random() * (b - a);
  c.fillStyle = 'rgba(210,222,230,0.06)'; c.fillRect(0, 0, S, S);
  for (let i = 0; i < 40; i++) { const x = R(0, S), y = R(0, S), r = R(15, 90), g = c.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, `rgba(240,240,235,${R(0.03, 0.07)})`); g.addColorStop(1, 'rgba(240,240,235,0)'); c.fillStyle = g; c.fillRect(x - r, y - r, 2 * r, 2 * r); }
  c.lineCap = 'round';
  for (let i = 0; i < 160; i++) { c.strokeStyle = `rgba(245,245,245,${R(0.06, 0.18)})`; c.lineWidth = R(0.3, 1); c.beginPath(); const x = R(0, S), y = R(0, S), a = R(0, 6.28), l = R(4, 40); c.moveTo(x, y); c.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); c.stroke(); }
  for (let i = 0; i < 900; i++) { c.fillStyle = `rgba(235,232,220,${R(0.08, 0.25)})`; const r = R(0.4, 1.4); c.fillRect(R(0, S), R(0, S), r, r); }
  // the tiny breather hole near the bottom of the inner pane
  c.fillStyle = 'rgba(40,40,40,0.5)'; c.beginPath(); c.arc(S / 2, S * 0.86, 3, 0, 7); c.fill();
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
}
export function buildWindowFrame() {
  const g = new THREE.Group(); g.name = 'cabin window';
  // cabin plastics, lit by the daylight through the window and the cabin's own warm ceiling light
  const cabinMat = (hex, rough, name) => { const c = new THREE.Color(hex); return worldMaterial({ name, side: THREE.DoubleSide, uniforms: { pc: { value: new THREE.Vector3(c.r, c.g, c.b) } }, decl: 'uniform vec3 pc;',
    frag: `alb = pc; rough = ${rough.toFixed(2)}; nrm = normalize(nrm); emis = pc * mix(vec3(0.26, 0.25, 0.23), vec3(0.09, 0.075, 0.06), night) * (0.85 + 0.15 * h21(floor(vW.yz * 900.0)));` }); };
  const plastic = cabinMat(0xdcd8cf, 0.62, 'cabin wall'), plasticDark = cabinMat(0xbdb7ac, 0.7, 'window shade');
  // sidewall panel with the window opening (a big sheet so nothing else shows round the edges)
  const wall = shapeRR(2.4, 2.0, 0.02); const hole = new THREE.Path(); rr(hole, WW + 0.09, WH + 0.11, WR + 0.04); wall.holes.push(hole);
  const wallG = new THREE.ShapeGeometry(wall, 24);
  const wallM = new THREE.Mesh(wallG, plastic); g.add(wallM);
  // the bevelled reveal: from the wide opening in the wall down to the inner pane, ~9 cm deep
  const N = 48, ring = (w, h, r) => { const pts = []; const sh = shapeRR(w, h, r); const p = sh.getSpacedPoints(N); for (let i = 0; i < N; i++) pts.push(p[i]); return pts; };
  const a = ring(WW + 0.09, WH + 0.11, WR + 0.04), b = ring(WW, WH, WR), pos = [], idx = [];
  for (let i = 0; i < N; i++) { pos.push(a[i].x, a[i].y, 0, b[i].x, b[i].y, -0.09); }
  for (let i = 0; i < N; i++) { const j = (i + 1) % N, A = i * 2, B = i * 2 + 1, C = j * 2, D = j * 2 + 1; idx.push(A, C, B, B, C, D); }
  const rev = new THREE.BufferGeometry(); rev.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); rev.setIndex(idx); rev.computeVertexNormals();
  g.add(new THREE.Mesh(rev, cabinMat(0xc8c3b8, 0.66, 'window reveal')));
  // the window shade, pulled up, its lower edge just showing at the top
  const shade = new THREE.Mesh(new THREE.PlaneGeometry(WW + 0.02, 0.05), plasticDark); shade.position.set(0, WH / 2 - 0.005, -0.085); g.add(shade);
  // inner pane (scratched plastic) and outer pane, a few cm further out
  const paneM = new THREE.MeshPhysicalMaterial({ map: paneTexture(), transparent: true, roughness: 0.05, depthWrite: false, side: THREE.DoubleSide });
  const inner = new THREE.Mesh(new THREE.ShapeGeometry(shapeRR(WW, WH, WR), 16), paneM); inner.position.z = -0.092;
  const uv = inner.geometry.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / WW + 0.5, uv.getY(i) / WH + 0.5);
  g.add(inner);
  const outer = new THREE.Mesh(new THREE.ShapeGeometry(shapeRR(WW * 0.92, WH * 0.92, WR * 0.9), 16), new THREE.MeshPhysicalMaterial({ color: 0xd8e4ea, transparent: true, opacity: 0.05, roughness: 0.02, depthWrite: false }));
  outer.position.z = -0.16; g.add(outer);
  inner.renderOrder = outer.renderOrder = 20;
  // the frame is built facing +z (towards you); turn it to face into the cabin from the left wall
  g.rotation.y = Math.PI / 2; g.visible = false;
  return g;
}
