// The ground handling and the jet bridge as real models (tools/blender/build_gse.py -> assets/models/gse.glb):
// bevelled panels, tyres with tread and rims with lug nuts, cab glass, roll cages, hydraulic rams, belt cleats,
// handrails, bags of different shapes. Each item is merged into one mesh (one draw call) with its materials carried as
// vertex data: colour, roughness, metalness and a kind - beacon (flashes amber), headlight, tail light, glass
// (mirrors the sky), retro-reflective tape (lights up in your landing lights).
// Placed in the aircraft's frame at its stand (x right, y up, z aft; nose gear at 0), as gse.js laid them out.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { worldMaterial } from './shade.js';

export const GSE_U = { beat: { value: 0 } };
const KIND = [[/Beacon/, 1], [/^Head/, 2], [/^Tail/, 3], [/Glass/, 4], [/Reflective|HivisVest|HivisOrange/, 5]];
let MAT = null;
function material() {
  if (MAT) return MAT;
  MAT = worldMaterial({ name: 'gse model', attributes: 'attribute vec3 color; attribute vec3 gm;', varyings: 'varying vec3 vC; varying vec3 vM;', vert: 'vC = color; vM = gm;',
    uniforms: GSE_U, decl: 'uniform float beat;',
    frag: `alb = vC; rough = vM.x; float metal = vM.y; float kind = vM.z;
      vec3 vv = normalize(camPos - vW), rr = reflect(-vv, nrm); float nv = max(dot(nrm, vv), 0.0);
      vec3 envR = (rr.y > 0.0 ? skyRad(rr) * (0.45 + 0.55 * cloudSh) : gndCol * 1.2) * (1.0 - night * 0.9);
      // working equipment: dust low down, a little grime everywhere
      alb *= (0.84 + 0.16 * smoothstep(0.0, 1.2, vW.y)) * (0.9 + 0.1 * n21(vW.xz * 3.0 + vW.y * 2.0));
      if (metal > 0.5) { emis += envR * alb * (0.35 + 0.65 * (1.0 - rough)) * 0.9; alb *= 0.3; }
      if (kind > 3.5 && kind < 4.5) {   // glass: a dark interior and the sky mirrored, stronger at a slant
        alb = vec3(0.02, 0.025, 0.03); rough = 0.05; emis += envR * (0.08 + 0.6 * pow(1.0 - nv, 3.0)) + vec3(0.03, 0.025, 0.02) * night; }
      else if (kind > 0.5 && kind < 1.5) { float f = step(0.5, fract(beat + h21(floor(vW.xz * 0.3)) * 0.5)); emis = vec3(1.0, 0.5, 0.06) * (0.3 + 8.0 * f) * (0.3 + night); }
      else if (kind > 1.5 && kind < 2.5) emis = vec3(1.0, 0.95, 0.85) * (0.6 + 7.0 * night);
      else if (kind > 2.5 && kind < 3.5) emis = vec3(0.9, 0.05, 0.02) * (0.4 + 3.0 * night);
      else if (kind > 4.5) emis += ownLight(vec3(1.0), nrm, 0.9, vW) * 1.5;   // retro-reflective tape and vests catch your lights` });
  return MAT;
}

// one item's meshes (relative to 'base') merged into a single geometry with the material data as vertex attributes
function merge(rootObj, base, skip) {
  base.updateMatrixWorld(true); const inv = new THREE.Matrix4().copy(base.matrixWorld).invert(), parts = [];
  rootObj.traverse((o) => {
    if (skip && skip(o)) return;
    if (!o.isMesh) return;
    let under = false; for (let p = o; p; p = p.parent) if (skip && skip(p)) under = true; if (under) return;
    const g = o.geometry.clone(); for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld));
    const m = o.material, n = g.attributes.position.count, c = m.color || new THREE.Color(1, 1, 1);
    let kind = 0; for (const [re, k] of KIND) if (re.test(m.name)) { kind = k; break; }
    const col = new Float32Array(n * 3), gm = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { col.set([c.r, c.g, c.b], i * 3); gm.set([m.roughness ?? 0.5, m.metalness ?? 0, kind], i * 3); }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('gm', new THREE.BufferAttribute(gm, 3));
    parts.push(g.index ? g.toNonIndexed() : g);
  });
  const g = mergeGeometries(parts, false); g.computeBoundingSphere();
  const mesh = new THREE.Mesh(g, material()); mesh.castShadow = true; mesh.receiveShadow = true; return mesh;
}

let loading = null;
export function loadGse() {
  if (!loading) loading = fetch('./assets/models/gse.glb').then((r) => r.arrayBuffer()).then((buf) => new Promise((res, rej) => new GLTFLoader().parse(buf, '', (gl) => {
    const S = gl.scene, by = {}; S.updateMatrixWorld(true);
    for (const name of ['tug', 'cart1', 'cart2', 'cart3', 'beltloader', 'catering', 'dispenser', 'pushback', 'gpu', 'van', 'crew1', 'crew2', 'cone', 'chock']) {
      const o = S.getObjectByName(name); if (o) by[name] = merge(o, o).geometry;
    }
    const jb = S.getObjectByName('jetbridge'), sw = S.getObjectByName('jb_swing');
    if (jb && sw) { by.jbStatic = merge(jb, jb, (o) => o === sw).geometry; by.jbSwing = merge(sw, sw).geometry; by.jbPivot = sw.position.clone(); }
    res(by);
  }, rej)));
  return loading;
}

// the layout round the parked aircraft (positions in the stand frame; rotation about y; models face -z)
export const LAYOUT = [
  ['beltloader', 1.95, 3.0, 0], ['beltloader', 1.95, 17.5, 0],
  ['tug', 9.6, 7.0, 0], ['cart1', 9.6, 10.6, 0], ['cart2', 9.6, 13.8, 0], ['cart3', 9.6, 17.0, 0],
  ['catering', 1.8, 24.5, 0], ['dispenser', 11.4, 13.5, 0], ['pushback', 0, -11.5, Math.PI], ['gpu', -2.8, -4.6, Math.PI / 2],
  ['van', -9.5, 26.0, 0.25],
  ['crew1', 7.2, 2.4, Math.PI / 2], ['crew2', 7.6, 18.8, Math.PI / 2 + 0.4], ['crew2', 0.9, -5.8, 0], ['crew1', 8.4, 12.2, 0.3], ['crew1', 10.4, 5.6, Math.PI * 0.8],
  ...[[-17.2, 13.8], [17.2, 13.8], [-5.6, 4.6], [5.6, 4.6], [0, 34.5], [-6.2, 12.6], [6.2, 12.6]].map(([x, z]) => ['cone', x, z, 0]),
  ['chock', 0, -0.55, Math.PI / 2], ['chock', 0, 0.55, -Math.PI / 2], ['chock', -3.85, 11.9, Math.PI / 2], ['chock', 3.85, 11.9, Math.PI / 2], ['chock', -3.85, 13.1, -Math.PI / 2], ['chock', 3.85, 13.1, -Math.PI / 2],
];
// fill a group with the layout once the models are in
export function placeGse(group, by) {
  for (const [name, x, z, ry] of LAYOUT) { if (!by[name]) continue; const m = new THREE.Mesh(by[name], material()); m.position.set(x, 0, z); m.rotation.y = ry; m.castShadow = m.receiveShadow = true; group.add(m); }
}
export function placeBridge(group, by) {
  if (!by.jbStatic) return;
  const st = new THREE.Mesh(by.jbStatic, material()); st.castShadow = st.receiveShadow = true; group.add(st);
  const piv = new THREE.Group(); piv.position.copy(by.jbPivot); group.add(piv);
  const sw = new THREE.Mesh(by.jbSwing, material()); sw.castShadow = sw.receiveShadow = true; piv.add(sw);
  group.userData.swing = (k) => { piv.rotation.y = -0.32 * k; };   // pulled back clear of the aircraft
}
export function trafficMesh(by, names) {   // a moving vehicle (or a tug and its carts) as one group
  const g = new THREE.Group(); let z = 0;
  for (const n of names) { if (!by[n]) continue; const m = new THREE.Mesh(by[n], material()); m.position.z = z; m.castShadow = true; g.add(m); z += n === 'tug' ? 3.6 : 3.2; }
  return g;
}
