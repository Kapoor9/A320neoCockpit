// The jet bridge at your stand, docked to the front left door (L1), built the way the real ones are: a rotunda on a
// column at the terminal, a telescoping tunnel of three nested sections (ribbed steel sides with a strip of windows),
// the drive bogie with its two big wheels and lift columns under the outer section, and the cab at the door with its
// dark rubber bellows canopy pressed against the fuselage. In the aircraft's frame at its stand (x right, y up,
// z aft, nose gear at 0; door L1 sill ~3.8 m, at z ~ -0.1 on the left side x ~ -1.98).
// When you start the engines or move, it swings back clear of the aircraft, as before a pushback.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/RoundedBoxGeometry.js';
import { worldMaterial } from './shade.js';

export function buildJetBridge() {
  const g = new THREE.Group(); g.name = 'jet bridge';
  const root = new THREE.Vector3(-13.5, 0, -21.0), cabFace = new THREE.Vector3(-2.05, 0, -0.1), floor = 3.78;
  const cabBack = new THREE.Vector3(-5.4, 0, -0.6);
  const dir = new THREE.Vector3().subVectors(cabBack, root); const L = dir.length(); dir.normalize();
  const yaw = Math.atan2(-dir.z, dir.x);
  // the tunnel material: steel panels ribbed along the length, a strip of tinted windows, a little grime low down
  const tunnelM = (w, h) => worldMaterial({ name: 'bridge tunnel', uniforms: { ax: { value: new THREE.Vector3(dir.x, 0, dir.z) } }, decl: 'uniform vec3 ax;',
    frag: `float along = dot(vW, ax);
      bool side = abs(nrm.y) < 0.5;
      alb = vec3(0.78, 0.79, 0.8) * (0.92 + 0.08 * n21(vW.xz * 0.7)); rough = 0.45;
      if (side) {
        float rib = sin(along * 6.2832 / 0.32);   // corrugation every 32 cm
        nrm = normalize(nrm + ax * rib * 0.35 * detailFade(vec2(along, vW.y), 0.04));
        float win = band(vW.y, ${(floor + 1.05).toFixed(2)}, ${(floor + 1.75).toFixed(2)}) * step(0.18, fract(along / 1.6));
        alb = mix(alb, vec3(0.04, 0.05, 0.06), win); rough = mix(rough, 0.05, win);
        emis = vec3(1.0, 0.86, 0.62) * win * 0.6 * night;   // lit inside at night
        alb *= 0.85 + 0.15 * smoothstep(${floor.toFixed(2)}, ${(floor + 0.6).toFixed(2)}, vW.y);
      } else if (nrm.y < -0.5) alb *= 0.5;` });
  const steel = worldMaterial({ name: 'bridge steel', frag: 'alb = vec3(0.42, 0.43, 0.44); rough = 0.5;' });
  const rubber = worldMaterial({ name: 'bridge bellows', varyings: 'varying vec3 vL;', vert: 'vL = position;', frag: 'alb = vec3(0.05, 0.05, 0.055); rough = 0.85; nrm = normalize(nrm + vec3(0.0, sin(vL.y * 22.0) * 0.4, 0.0));' });
  const tyre = worldMaterial({ name: 'bridge tyres', frag: 'alb = vec3(0.04); rough = 0.85;' });
  const bridge = new THREE.Group(); g.add(bridge); bridge.position.copy(root);
  // three nested tunnel sections, each a bit bigger than the one inside it
  const secs = [[0.0, 0.42, 3.1, 3.0], [0.36, 0.72, 2.95, 2.85], [0.66, 1.0, 2.8, 2.7]];
  const rise = floor + 0.05 - 4.9;   // the floor slopes from the rotunda (4.9 m) down to the door sill
  for (const [a, b, w, h] of secs) {
    const len = (b - a) * L + 0.4, mid = ((a + b) / 2) * L, y = 4.9 + rise * ((a + b) / 2);
    const m = new THREE.Mesh(new RoundedBoxGeometry(len, h, w, 2, 0.08), tunnelM(w, h));
    m.position.set(dir.x * mid, y + h / 2, dir.z * mid); m.rotation.set(0, yaw, Math.atan2(rise, L)); bridge.add(m); m.castShadow = true;
  }
  // rotunda and its column
  const rot = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.6, 3.3, 20), tunnelM(3, 3)); rot.position.set(0, 4.9 + 1.65, 0); bridge.add(rot);
  const col = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.55, 4.9, 12), steel); col.position.set(0, 2.45, 0); bridge.add(col);
  // drive bogie under the outer section: lift columns, axle beam, two wheels
  const bp = L * 0.8, by = 4.9 + rise * 0.8;
  for (const s of [-1, 1]) {
    const c = new THREE.Mesh(new THREE.BoxGeometry(0.35, by, 0.35), steel); const o = new THREE.Vector3(-dir.z, 0, dir.x).multiplyScalar(s * 1.1);
    c.position.set(dir.x * bp + o.x, by / 2, dir.z * bp + o.z); bridge.add(c);
    const wh = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.45, 18), tyre); wh.rotation.set(Math.PI / 2, 0, 0); wh.rotation.y = yaw;
    wh.position.set(dir.x * bp + o.x * 1.15, 0.55, dir.z * bp + o.z * 1.15); bridge.add(wh);
  }
  { const beam = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.4, 2.8), steel); beam.position.set(dir.x * bp, 0.9, dir.z * bp); beam.rotation.y = yaw; bridge.add(beam); }
  // the cab at the door, square to the fuselage, and the bellows canopy against it
  const cabW = 3.4, cabH = 2.9, cab = new THREE.Mesh(new RoundedBoxGeometry(cabBack.distanceTo(cabFace) + 1.2, cabH, cabW, 2, 0.08), tunnelM(cabW, cabH));
  const cc = cabBack.clone().add(cabFace).multiplyScalar(0.5); cab.position.set(cc.x - root.x - 0.3, floor - 0.12 + cabH / 2, cc.z - root.z); bridge.add(cab);
  const bel = new THREE.Mesh(new THREE.BoxGeometry(0.5, cabH + 0.2, cabW + 0.2), rubber); bel.position.set(cabFace.x - root.x - 0.25, floor - 0.12 + cabH / 2, cabFace.z - root.z); bridge.add(bel);
  g.userData.swing = (k) => { bridge.rotation.y = -0.32 * k; };   // 0 docked, 1 swung clear
  g.traverse((o) => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });
  return g;
}
