// Sidestick, thrust quadrant and pitch trim wheels, modelled to the A320's shapes.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/RoundedBoxGeometry.js';

const rbox = (w, h, d, r, mat) => { const m = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2, h / 2, d / 2) * 0.98), mat); m.castShadow = true; m.receiveShadow = true; return m; };
const shade = (m) => { m.castShadow = true; m.receiveShadow = true; return m; };
// A curved strip: points at angle a (forward of vertical) on radius r about a pivot on the x axis.
function curvedStrip(x0, x1, r, a0, a1, pivotZ, seg = 48) {
  const pos = [], idx = [], uv = [];
  for (let i = 0; i <= seg; i++) {
    const a = a0 + (a1 - a0) * (i / seg);
    for (const [j, x] of [[0, x0], [1, x1]]) { pos.push(x, Math.sin(a) * r, pivotZ + Math.cos(a) * r); uv.push(j, i / seg); }
    if (i < seg) { const b = i * 2; idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
}

// ------------------------------------------------------------------ sidestick
// Ergonomic grip leaning forward, flattened at the sides, flared under the palm, domed top
// with the red takeover pushbutton under the thumb and the radio trigger at the front.
// Built for the captain (left console); side = +1 mirrors it for the first officer.
// Sculpted grip, swept along a curved spine. A320 sidestick form (measured from the reference):
// a slender neck (~3 cm) rising from the base and curving strongly forward (~6 cm) into a large
// rounded head (~5 cm long, ~4.5 cm wide) that points forward; the head ends in a rounded nose.
function gripGeometry() {
  // spine [t, y, z]  (z negative = forward)
  const spine = [[0, 0, 0], [0.3, 0.05, 0.002], [0.55, 0.086, -0.006], [0.72, 0.106, -0.024], [0.86, 0.114, -0.046], [1, 0.110, -0.068]];  // nose dips at the end
  const sm = (k) => k * k * (3 - 2 * k);
  const lerp = (t, arr, cols) => { for (let i = 1; i < arr.length; i++) if (t <= arr[i][0]) { const k = sm((t - arr[i - 1][0]) / (arr[i][0] - arr[i - 1][0])); return cols.map((c) => arr[i - 1][c] + (arr[i][c] - arr[i - 1][c]) * k); } return cols.map((c) => arr[arr.length - 1][c]); };
  // half-width (side to side) and half-thickness (perpendicular to the spine, in the y-z plane)
  const S = [[0, 0.0175, 0.0165], [0.15, 0.016, 0.015], [0.45, 0.0165, 0.0158], [0.62, 0.0195, 0.0185], [0.8, 0.0235, 0.022], [0.92, 0.021, 0.02], [1, 0.0165, 0.0175]];  // neck widens into the head, which tapers to the nose
  const rings = 64, seg = 48; const pos = []; const idx = [];
  const thumb = (t) => Math.max(0, Math.min(1, (t - 0.62) / 0.2));   // thumb shelf grows out on the inboard side of the head
  const frame = (t) => {
    const [y, z] = lerp(t, spine, [1, 2]);
    const [y2, z2] = lerp(Math.min(1, t + 0.008), spine, [1, 2]); const [y1, z1] = lerp(Math.max(0, t - 0.008), spine, [1, 2]);
    const l = Math.hypot(y2 - y1, z2 - z1); return { y, z, ty: (y2 - y1) / l, tz: (z2 - z1) / l };
  };
  const section = (t, scale = 1, adv = 0) => {
    const { y, z, ty, tz } = frame(t); const [w, d] = lerp(t, S, [1, 2]);
    for (let j = 0; j < seg; j++) {
      const a = (j / seg) * Math.PI * 2; const cx = Math.cos(a), cn = Math.sin(a);
      const head = Math.max(0, Math.min(1, (t - 0.6) / 0.2));
      const ex = cn > 0 ? 0.85 - 0.4 * head : 0.85;   // the top of the head is flatter (pad seat)
      const sx = Math.sign(cx) * Math.pow(Math.abs(cx), ex), sn = Math.sign(cn) * Math.pow(Math.abs(cn), ex);
      // normal in the y-z plane, perpendicular to the spine: (-tz, ty) points up/back on the curve
      let rn = sn * d; if (cn < 0 && t > 0.62) rn *= 1 - 0.3 * head * Math.pow(-cn, 2);   // hollowed underside of the head
      const inb = cx > 0 ? 1 + 0.45 * thumb(t) * Math.pow(cx, 1.5) : 1;   // +x = inboard for the captain's stick
      const px = (sx * w * inb + 0.004 * thumb(t)) * scale, pn = rn * scale;
      pos.push(px, y + (-tz) * pn + ty * adv, z + ty * pn + tz * adv);
    }
  };
  for (let i = 0; i <= rings; i++) section(i / rings);
  // rounded nose: sections shrink while advancing along the spine direction
  const caps = 9, noseLen = 0.017;
  for (let r = 1; r <= caps; r++) { const k = r / caps; section(1, Math.cos(k * Math.PI / 2) * 0.999 + 0.001, Math.sin(k * Math.PI / 2) * noseLen); }
  const total = rings + caps;
  for (let i = 0; i < total; i++) for (let j = 0; j < seg; j++) {
    const a = i * seg + j, b = i * seg + (j + 1) % seg, c = (i + 1) * seg + (j + 1) % seg, d = (i + 1) * seg + j;
    idx.push(a, d, b, b, d, c);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}

export function makeSidestick(M, side = -1) {
  const g = new THREE.Group();
  // base: five thin square plates, widely spaced and widening downwards (rubber gaiter), with a collar on top
  const plateMat = new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.75 });   // black stepped rubber boot
  const sizes = [0.13, 0.112, 0.094, 0.077, 0.06];
  const core = shade(new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.04, 0.04, 24), M.rubber)); core.position.y = 0.02; g.add(core);
  let yy = 0; sizes.forEach((w) => { const p = rbox(w, 0.009, w, 0.004, plateMat); p.position.y = yy + 0.0045; g.add(p); yy += 0.0085; });   // stacked stepped rubber boot
  const top = rbox(0.046, 0.004, 0.046, 0.002, M.rubber); top.position.y = yy + 0.002; g.add(top); yy += 0.004;
  const gripMat = new THREE.MeshStandardMaterial({ color: 0x0c0d0e, roughness: 0.16, metalness: 0.1 });   // glossy black grip
  // everything above the boot moves with the stick: built in a group pivoting at the boot top
  const stick = new THREE.Group(); stick.position.y = yy; g.add(stick); g.userData.stick = stick;
  const grip = shade(new THREE.Mesh(gripGeometry(), gripMat)); stick.add(grip);
  // find surface points on the head to mount the button and the pad exactly on the grip
  const gp = grip.geometry.attributes.position, gn = grip.geometry.attributes.normal;
  let inb = null, topP = null; const vtx = new THREE.Vector3();
  for (let i = 0; i < gp.count; i++) {
    vtx.fromBufferAttribute(gp, i);
    const score = vtx.y + 0.45 * (-side * vtx.x);   // high up, leaning to the inboard edge
    if (vtx.z < -0.05 && vtx.z > -0.066 && (!inb || score > inb.s)) inb = { s: score, p: vtx.clone(), n: new THREE.Vector3().fromBufferAttribute(gn, i) };
    if (vtx.z < -0.035 && vtx.z > -0.06 && (!topP || vtx.y > topP.p.y)) topP = { p: vtx.clone(), n: new THREE.Vector3().fromBufferAttribute(gn, i) };
  }
  const btnMat = new THREE.MeshStandardMaterial({ color: 0xc0281e, roughness: 0.4 });
  const btn = shade(new THREE.Mesh(new THREE.CylinderGeometry(0.0055, 0.0055, 0.006, 28), btnMat)); g.userData.apBtn = btn;   // autopilot disconnect / takeover pushbutton
  btn.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), inb.n.clone().normalize());
  btn.position.copy(inb.p).addScaledVector(inb.n, 0.0015); stick.add(btn);
  const pad = rbox(0.026, 0.005, 0.026, 0.005, gripMat);
  const up = topP.n.clone().normalize(); pad.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), up); pad.rotateY(Math.PI / 4);
  pad.position.copy(topP.p).addScaledVector(up, -0.0012); stick.add(pad);   // seated into the top
  for (const k of [-1, 1]) {
    const sc = new THREE.Mesh(new THREE.CylinderGeometry(0.0016, 0.0016, 0.001, 10), M.screw);
    sc.quaternion.copy(pad.quaternion); sc.position.copy(pad.position).addScaledVector(up, 0.0027).add(new THREE.Vector3(0, 0, k * 0.008).applyQuaternion(pad.quaternion)); stick.add(sc);
  }
  // radio transmit trigger under the head, for the index finger
  const trig = rbox(0.012, 0.012, 0.014, 0.004, gripMat); trig.position.set(0, 0.098, -0.05); trig.rotation.x = -0.5; stick.add(trig);
  g.userData.button = btn;
  return g;
}

// Nosewheel steering tiller: round base with a handle pointing forward and a grip knob at its end
export function makeTiller(M) {
  const g = new THREE.Group();
  const base = shade(new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.038, 0.006, 48), M.metal)); base.position.y = 0.003; g.add(base);
  const arm = new THREE.Group(); g.add(arm); g.userData.arm = arm;   // the handle turns, the base stays
  const hub = shade(new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.016, 0.018, 32), M.rubber)); hub.position.y = 0.014; arm.add(hub);
  // curved loop handle lying almost flat, open towards the pilot
  const loop = shade(new THREE.Mesh(new THREE.TorusGeometry(0.036, 0.0075, 14, 48, Math.PI * 1.15), M.rubber));
  loop.rotation.set(-Math.PI / 2 + 0.12, 0, Math.PI * 0.43); loop.position.set(0, 0.024, -0.018); arm.add(loop);
  const knob = shade(new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.008, 0.022, 20), M.rubber)); knob.position.set(0.0, 0.034, -0.054); arm.add(knob);
  return g;
}

// ------------------------------------------------------------------ thrust quadrant
// Local frame: +x right, +y forward, +z up (the pedestal's flat panel frame).
// Lever angles in degrees forward of vertical. A320 detents: REV, IDLE, CL, FLX/MCT, TOGA.
export const DETENT_DEG = { REV: -14, IDLE: 0, N45: 11, CL: 22, FLX: 33, TOGA: 45 };
export function makeThrustQuadrant(M, atlas) {
  const g = new THREE.Group();
  // measured: the lever gates are a tight drum, radius ~7.8 cm about a pivot at deck level, top ~9.5 cm up
  const pivotZ = 0.0, armLen = 0.098, A0 = -1.35, A1 = 1.35;   // handle seated just above the drum
  // central housing with two curved lever slots
  const base = rbox(0.16, 0.26, 0.012, 0.004, new THREE.MeshStandardMaterial({ color: 0x2c3034, roughness: 0.6 })); base.position.set(0, 0.04, 0.0); g.add(base);
  // raised centre divider between the two lever tracks
  const divShape = new THREE.Shape(); divShape.moveTo(0, 0);
  for (let i = 0; i <= 32; i++) { const a = A0 + (A1 - A0) * (i / 32); divShape.lineTo(Math.sin(a) * (armLen - 0.03), Math.cos(a) * (armLen - 0.03) + pivotZ); }
  divShape.lineTo(Math.sin(A1) * (armLen - 0.03), pivotZ); divShape.lineTo(Math.sin(A0) * (armLen - 0.03), pivotZ); divShape.closePath();
  const div = shade(new THREE.Mesh(new THREE.ExtrudeGeometry(divShape, { depth: 0.02, bevelEnabled: true, bevelSize: 0.002, bevelThickness: 0.002, bevelOffset: -0.002, bevelSegments: 2 }).rotateY(Math.PI / 2), M.module));
  div.material = new THREE.MeshStandardMaterial({ color: 0x34393e, roughness: 0.55 }); div.position.x = -0.01; g.add(div);
  // curved top over which the levers travel (a cylinder segment)
  const rArc = 0.078, a0 = A0, a1 = A1;
  const ccv = document.createElement('canvas'); ccv.width = 64; ccv.height = 1024; { const cc = ccv.getContext('2d'); cc.fillStyle = '#34393e'; cc.fillRect(0, 0, 64, 1024);
    const yv = (deg) => (1 - (THREE.MathUtils.degToRad(deg) - A0) / (A1 - A0)) * 1024; cc.fillStyle = '#d8dad6';
    for (let d = 0; d <= 45; d += 2.5) { const y = yv(d); const w = d % 5 === 0 ? 30 : 16; cc.fillRect(32 - w / 2, y - 1.5, w, 3); } }
  const ctex = new THREE.CanvasTexture(ccv); ctex.colorSpace = THREE.SRGBColorSpace;
  const arcMat = new THREE.MeshStandardMaterial({ map: ctex, roughness: 0.6, side: THREE.DoubleSide });
  // the arc surface, interrupted by the two lever slots
  const edges = [-0.074, -0.0335, -0.0225, 0.0225, 0.0335, 0.074];
  // printed scale: graduations, green A/THR arc (IDLE..CL), yellow/black hatched reverse zone
  const scaleMatFor = (mir) => { const cv = document.createElement('canvas'); cv.width = 128; cv.height = 1024; const c = cv.getContext('2d');
  const X = (x) => (mir ? 128 - x : x);
  c.fillStyle = '#3a3f44'; c.fillRect(0, 0, 128, 1024);
  const vOf = (deg) => (THREE.MathUtils.degToRad(deg) - a0) / (a1 - a0);           // 0..1 along the arc
  const yOf = (deg) => (1 - vOf(deg)) * 1024;
  // reverse zone: orange chevrons below IDLE, REV lettering, FULL at the end (as on the aircraft)
  c.strokeStyle = '#e0702a'; c.lineWidth = 5; c.fillStyle = '#e0702a';
  for (let k = 0; k < 6; k++) { const y = yOf(DETENT_DEG.IDLE - 2) + 14 + k * 20; c.beginPath(); c.moveTo(X(40), y); c.lineTo(X(72), y + 16); c.lineTo(X(104), y); c.stroke(); }
  c.font = '600 22px Arial'; c.textAlign = 'center'; c.fillText('FULL', X(72), Math.min(1010, yOf(DETENT_DEG.IDLE - 2) + 150));
  // A/THR range bracket (IDLE to CL) and detent index lines
  c.strokeStyle = '#d8dad6'; c.lineWidth = 3; c.beginPath(); c.moveTo(X(108), yOf(DETENT_DEG.CL)); c.lineTo(X(118), yOf(DETENT_DEG.CL)); c.lineTo(X(118), yOf(DETENT_DEG.IDLE)); c.lineTo(X(108), yOf(DETENT_DEG.IDLE)); c.stroke();
  c.fillStyle = '#d8dad6'; c.font = '600 20px Arial';
  ['A', '/', 'T', 'H', 'R'].forEach((ch, i) => c.fillText(ch, X(96), yOf(DETENT_DEG.CL) + 40 + i * 30));
  c.fillStyle = '#e8ebe6';
  for (const d of [DETENT_DEG.TOGA, DETENT_DEG.FLX, DETENT_DEG.CL, DETENT_DEG.IDLE]) { c.beginPath(); c.moveTo(X(8), yOf(d) - 8); c.lineTo(X(20), yOf(d)); c.lineTo(X(8), yOf(d) + 8); c.fill(); }
  // thin green line along the outer edge (as on the aircraft)
  c.fillStyle = '#2f6a3a'; c.fillRect(mir ? 123 : 2, 0, 3, 1024);
  const scaleTex = new THREE.CanvasTexture(cv); scaleTex.colorSpace = THREE.SRGBColorSpace; scaleTex.anisotropy = 8;
  return new THREE.MeshStandardMaterial({ map: scaleTex, roughness: 0.6, side: THREE.DoubleSide }); };
  const scaleMat = scaleMatFor(false), scaleMatR = scaleMatFor(true);
  for (let k = 0; k < edges.length; k += 2) {
    const outer = k !== 2; const geo = curvedStrip(edges[k], edges[k + 1], rArc, a0, a1, pivotZ);
    g.add(shade(new THREE.Mesh(geo, outer ? (edges[k] > 0 ? scaleMatR : scaleMat) : arcMat)));
  }
  const slotMat = new THREE.MeshStandardMaterial({ color: 0x0c0d0e, roughness: 1, side: THREE.DoubleSide });
  for (const x of [-0.028, 0.028]) g.add(new THREE.Mesh(curvedStrip(x - 0.0055, x + 0.0055, rArc - 0.012, a0, a1, pivotZ), slotMat));
  // side cheeks of the quadrant
  for (const x of [-0.074, 0.074]) {
    const sh = new THREE.Shape(); sh.moveTo(0, 0);
    for (let i = 0; i <= 24; i++) { const a = a0 + (a1 - a0) * (i / 24); sh.lineTo(Math.sin(a) * rArc, Math.cos(a) * rArc + pivotZ); }
    sh.lineTo(Math.sin(a1) * rArc, pivotZ); sh.lineTo(Math.sin(a0) * rArc, pivotZ); sh.closePath();
    const cheek = shade(new THREE.Mesh(new THREE.ExtrudeGeometry(sh, { depth: 0.006, bevelEnabled: false }).rotateY(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x2c3034, roughness: 0.6 })));
    cheek.position.x = x - 0.003; g.add(cheek);
  }
  // detent scale on the arc's outer edges, with white index lines
  const tickMat = new THREE.MeshStandardMaterial({ color: 0xe8ebe6, roughness: 0.6 });
  const names = [['TOGA', 'TO\nGA'], ['FLX', 'FLX\nMCT'], ['CL', 'CL'], ['IDLE', '0'], ['REV', 'REV']];
  for (const s of [-1, 1]) {
    for (const [k, txt] of names) {
      const a = THREE.MathUtils.degToRad(DETENT_DEG[k]);
      const r = armLen - 0.044;
      const y = Math.sin(a) * r, z = pivotZ + Math.cos(a) * r;
      const tick = new THREE.Mesh(new THREE.PlaneGeometry(0.012, 0.0016), tickMat);
      tick.position.set(s * 0.064, y, z + 0.0007); tick.rotation.x = -a; g.add(tick);
      if (k === 'REV') continue;
      const lab = atlas.mesh(txt.split('\n'), 0.013, { px: 34, weight: 600 }, 0.022);
      lab.position.set(s * 0.047, y, z + 0.0009); lab.rotation.x = -a; g.add(lab);
    }
  }
  // the two levers
  const levers = [];
  const btnMat = new THREE.MeshStandardMaterial({ color: 0x9a2b22, roughness: 0.45 });
  for (const s of [-1, 1]) {
    const pivot = new THREE.Group(); pivot.position.set(s * 0.0285, 0, pivotZ); g.add(pivot);
    const arm = rbox(0.009, 0.03, armLen, 0.004, M.metal);   // broad lever blade running in the gate slot arm.position.set(0, 0, armLen / 2); arm.rotation.x = 0; pivot.add(arm);
    // handle: a broad rounded paddle; the two meet in the middle to form one bar
    const blk = new THREE.MeshStandardMaterial({ color: 0x111315, roughness: 0.3, metalness: 0.1 });
    // longer neck rising from the blade to the handle
    const gz = armLen + 0.04;   // handle position along the lever
    const neck = rbox(0.016, 0.02, 0.072, 0.004, blk); neck.position.set(0, -0.004, armLen + 0.004); pivot.add(neck);
    // handle: the two halves meet in the middle with only a thin seam, reading as one bar with a border line;
    // flat inner end, rounded outer end
    const HL = 0.044, R = 0.0125; const cx = s * (0.0006 + HL / 2) - s * 0.0285;   // inner end 0.6 mm from the centre line
    const body = new THREE.Mesh(new THREE.CylinderGeometry(R, R, HL, 32).rotateZ(Math.PI / 2), blk); body.position.set(cx, 0, gz); body.castShadow = true; pivot.add(body);
    const cap = new THREE.Mesh(new THREE.SphereGeometry(R, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2).rotateZ(-s * Math.PI / 2), blk); cap.position.set(cx + s * HL / 2, 0, gz); cap.castShadow = true; pivot.add(cap);
    const seam = new THREE.Mesh(new THREE.CylinderGeometry(R * 1.002, R * 1.002, 0.0012, 32).rotateZ(Math.PI / 2), M.panelDark); seam.position.set(cx - s * (HL / 2 - 0.0006), 0, gz); pivot.add(seam);
    for (const k of [0.3, 0.75]) { const band = new THREE.Mesh(new THREE.TorusGeometry(R + 0.0001, 0.0009, 8, 32).rotateY(Math.PI / 2), M.panelDark); band.position.set(cx + s * (k - 0.5) * HL, 0, gz); pivot.add(band); }
    // A/THR instinctive disconnect pushbutton: red, set into the outboard end of the handle
    const b = shade(new THREE.Mesh(new THREE.CylinderGeometry(0.0048, 0.0048, 0.004, 20).rotateZ(Math.PI / 2), btnMat));
    b.position.set(cx + s * (HL / 2 + R - 0.0012), 0, gz); pivot.add(b); pivot.userData.athrBtn = b;
    // reverse thrust latch lever in front of the handle
    const latch = rbox(0.028, 0.006, 0.018, 0.0025, M.metal); latch.position.set(0, 0.02, gz - 0.03); latch.rotation.x = 0.5; pivot.add(latch);
    pivot.rotation.x = 0; levers.push(pivot);
  }
  const set = (deg) => levers.forEach((l) => (l.rotation.x = -THREE.MathUtils.degToRad(deg)));
  set(DETENT_DEG.IDLE);
  return { group: g, levers, set };
}

// ------------------------------------------------------------------ pitch trim wheel
// Large black wheel, half set into the pedestal side, white index marks on the rim.
export function makeTrimWheel(M, side = -1) {
  // A rounded rim (like a thick ring) with wide white bands; the web is set back inside the pedestal.
  const g = new THREE.Group();
  const R = 0.136, tube = 0.0115;   // sized against the reference model
  // polished black plastic, the white marks lacquered over: both take a tight, bright highlight
  const black = new THREE.MeshStandardMaterial({ color: 0x0e1012, roughness: 0.2 });
  const white = new THREE.MeshStandardMaterial({ color: 0xb9b5ab, roughness: 0.24 });
  const rim = shade(new THREE.Mesh(new THREE.TorusGeometry(R, tube, 20, 160).rotateY(Math.PI / 2), black)); g.add(rim);
  for (let k = 0; k < 12; k++) {   // short white marks, black between (about one third white)
    const band = shade(new THREE.Mesh(new THREE.TorusGeometry(R, tube + 0.0004, 20, 16, 0.17).rotateY(Math.PI / 2), white));
    band.rotation.x = (k / 12) * Math.PI * 2; g.add(band);
  }
  const web = shade(new THREE.Mesh(new THREE.CylinderGeometry(R - tube * 0.6, R - tube * 0.6, 0.008, 96).rotateZ(Math.PI / 2), black)); web.position.x = -side * 0.004; g.add(web);
  g.userData.radius = R;
  return g;
}

// Pitch trim scale beside the wheel: UP/DN and a pointer
export function makeTrimScale(M, atlas) {
  const g = new THREE.Group();
  const plate = rbox(0.03, 0.075, 0.006, 0.003, M.panelDark); g.add(plate);
  const lab = atlas.mesh(['UP', '', '0', '', 'DN'], 0.06, { px: 28, weight: 600 }, 0.016); lab.position.set(-0.004, 0, 0.0035); g.add(lab);
  const ptr = new THREE.Mesh(new THREE.PlaneGeometry(0.008, 0.0025), new THREE.MeshStandardMaterial({ color: 0xe6e8e3 })); ptr.position.set(0.009, 0.006, 0.0036); g.add(ptr); g.userData.ptr = ptr;
  return g;
}
