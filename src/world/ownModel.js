// Your own aircraft, seen from outside: the A320neo model (assets/models/a320neo.glb, built by
// tools/model/build_a320neo.py) drawn with the world's own lighting, haze and night, with gear that folds.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { worldMaterial } from './shade.js';

function shadeFrom(m) {
  const map = m.map || null, col = (m.color || new THREE.Color(1, 1, 1)).clone(), em = m.emissive || new THREE.Color(0, 0, 0);
  const glow = (m.emissiveIntensity || 0) * Math.max(em.r, em.g, em.b) > 0.01;
  if (/^glass$|^glass@/.test(m.name) || m.name === 'glass') col.setRGB(0.035, 0.045, 0.06);   // flight-deck windows: dark tinted glass
  return worldMaterial({
    name: 'own-' + m.name, varyings: 'varying vec2 vUv;', vert: 'vUv = uv;',
    uniforms: { map: { value: map }, baseCol: { value: col }, emCol: { value: em.clone() }, rgh: { value: /^glass/.test(m.name) ? 0.08 : m.roughness ?? 0.5 }, mtl: { value: m.metalness ?? 0 } },
    decl: 'uniform sampler2D map; uniform vec3 baseCol, emCol; uniform float rgh, mtl;',
    defines: map ? { USE_OWNMAP: 1 } : {},
    frag: `
      vec3 cc = baseCol;
      #ifdef USE_OWNMAP
        cc *= texture2D(map, vUv).rgb;
      #endif
      alb = cc * (1.0 - 0.35 * mtl); rough = rgh; ao = 1.0;
      ${glow ? 'emis = emCol * 2.5;' : ''}`,
  });
}

export function loadOwnModel(url) {
  return new Promise((resolve, reject) => new GLTFLoader().load(url, (gl) => {
    const root = gl.scene, mats = new Map();
    root.traverse((o) => {
      if (!o.isMesh) return;
      const m = o.material; if (!mats.has(m)) mats.set(m, shadeFrom(m));
      o.material = mats.get(m); o.frustumCulled = false; o.layers.set(1);
    });
    const gear = { L: root.getObjectByName('gear_L'), R: root.getObjectByName('gear_R'), N: root.getObjectByName('gear_N') };
    // gear: 1 down ... 0 up; the mains swing inwards about their hinge (fore-aft axis), the nose leg forwards
    root.userData.setGear = (g) => {
      const u = 1 - g;
      if (gear.L) gear.L.rotation.set(0, 0, 1.5 * u);
      if (gear.R) gear.R.rotation.set(0, 0, -1.5 * u);
      if (gear.N) gear.N.rotation.set(1.6 * u, 0, 0);
    };
    resolve(root);
  }, undefined, reject));
}
