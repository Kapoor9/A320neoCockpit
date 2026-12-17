// A simple passenger cabin around the two window-seat cameras (in front of the wing, row 3; behind the wing): walls
// with window cut-outs, overhead bins, seats, floor and ceiling lights. Built once, hidden unless you sit in it.
// Frame: the aircraft's (x right, y up, z aft); the left-side window seats look out over the left wing / engine.
import * as THREE from 'three';

export const SEATS = [
  // the eye sits in the window opening itself, at the A320's window height (no cabin drawn, just the view out); look: yaw from straight ahead (90 = left)
  { name: 'Window seat, row 3 (ahead of the wing)', pos: [-1.99, 4.24, 3.499], yaw: 68, pitch: -16 },
  { name: 'Window seat, behind the wing', pos: [-1.99, 4.24, 17.89], yaw: 98, pitch: -14 },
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
