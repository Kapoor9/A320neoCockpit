// Your own aircraft, seen from outside: the A320neo model (assets/models/a320neo.glb; see assets/models/README.md)
// drawn with the world's lighting, haze and night, plus:
//  - a glossy clear-coated paint: the sky and horizon reflect in it (stronger at grazing angles), the sun leaves a
//    tight highlight - reflections only, it never glows
//  - the aircraft's own lights light up its skin: beacon and strobe flashes, nav lights (see ownLights.js)
//  - gear that swings up about its real hinge lines
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { worldMaterial } from './shade.js';

export const CABIN_CUT = { on: { value: 0 }, inv: { value: new THREE.Matrix4() } };   // hide the model's parts that poke into the cabin while you sit there
export const OWN_LIGHTS = { pos: { value: Array.from({ length: 8 }, () => new THREE.Vector3(0, -1e4, 0)) }, col: { value: Array.from({ length: 8 }, () => new THREE.Vector3()) } };

function shadeFrom(m) {
  const map = m.map || null, col = (m.color || new THREE.Color(1, 1, 1)).clone(), em = m.emissive || new THREE.Color(0, 0, 0);
  const glow = (m.emissiveIntensity || 0) * Math.max(em.r, em.g, em.b) > 0.01;
  const glass = /^glass/.test(m.name), paint = !!map && !glass;
  if (glass) col.setRGB(0.03, 0.04, 0.055);
  const rough = glass ? 0.06 : paint ? 0.24 : m.roughness ?? 0.5;
  return worldMaterial({
    name: 'own-' + m.name, varyings: 'varying vec2 vUv;', vert: 'vUv = uv;',
    uniforms: { map: { value: map }, baseCol: { value: col }, emCol: { value: em.clone() }, rgh: { value: rough }, mtl: { value: m.metalness ?? 0 }, coat: { value: glass ? 1.0 : paint ? 0.75 : 0.3 }, plPos: OWN_LIGHTS.pos, plCol: OWN_LIGHTS.col, cabOn: CABIN_CUT.on, cabInv: CABIN_CUT.inv },
    decl: 'uniform float cabOn; uniform mat4 cabInv; uniform sampler2D map; uniform vec3 baseCol, emCol; uniform float rgh, mtl, coat; uniform vec3 plPos[8]; uniform vec3 plCol[8];',
    defines: map ? { USE_OWNMAP: 1 } : {},
    frag: `
      if (cabOn > 0.5) { vec3 lp = (cabInv * vec4(vW, 1.0)).xyz; if (lp.x * lp.x + (lp.y - 3.86) * (lp.y - 3.86) < 3.35 && lp.z > -0.6 && lp.z < 22.6) discard; }
      vec3 cc = baseCol;
      #ifdef USE_OWNMAP
        cc *= texture2D(map, vUv).rgb;
      #endif
      alb = cc * (1.0 - 0.35 * mtl); rough = rgh; ao = 1.0;
      ${glow ? 'emis = emCol * 2.5;' : ''}
      // clear coat: the environment mirrored in the paint (bright horizon, sky above, ground below), Fresnel-weighted
      vec3 vv = normalize(camPos - vW); vec3 rr = reflect(-vv, nrm); float fres = 0.05 + 0.95 * pow(1.0 - max(dot(nrm, vv), 0.0), 5.0);
      vec3 envc = rr.y > 0.0 ? mix(fogCol * 1.15 + skyCol * 0.4, skyCol * 1.7, smoothstep(0.0, 0.5, rr.y)) : mix(fogCol * 0.9, gndCol * 1.3, smoothstep(0.0, 0.3, -rr.y));
      emis += envc * fres * coat * (1.0 - 0.85 * night);
      // the aircraft's own lights on its skin
      for (int i = 0; i < 8; i++) {
        vec3 L = plPos[i] - vW; float d2 = dot(L, L); vec3 ln = L * inversesqrt(max(d2, 1e-4));
        float att = 1.0 / (1.0 + d2 * 0.12);                                   // inverse-square, softened near the bulb
        float nl = max(dot(nrm, ln), 0.0);
        emis += alb * plCol[i] * (nl * 0.9 + 0.04) * att;                     // diffuse: the paint lit by the flash
        vec3 hh = normalize(ln + vv); float nh = max(dot(nrm, hh), 0.0);        // glossy highlight: the bulb mirrored in the clear coat
        float sp = pow(nh, mix(40.0, 600.0, coat)) * (2.0 + 10.0 * coat) * (0.25 + 0.75 * fres * 4.0);
        emis += plCol[i] * sp * nl * att * 0.15;
      }`,
  });
}

// the model file is kept in the browser's Cache Storage under its version, so it downloads once per browser and
// loads from disk on every later visit (bump MODEL_VER when the .glb changes)
export const MODEL_VER = '656775f1';
async function cachedBytes(url) {
  const key = url + '?v=' + MODEL_VER;
  try {
    const c = await caches.open('a320-models');
    let r = await c.match(key);
    if (!r) {
      const net = await fetch(key); if (!net.ok) throw new Error('HTTP ' + net.status);
      await c.put(key, net.clone()); r = net;
      for (const k of await c.keys()) if (k.url.includes(url.replace('./', '')) && !k.url.endsWith('v=' + MODEL_VER)) c.delete(k);   // drop old versions
    }
    return await r.arrayBuffer();
  } catch (e) {   // no Cache Storage (private mode, file://): plain download
    const net = await fetch(key); return await net.arrayBuffer();
  }
}
export function loadOwnModel(url) {
  return cachedBytes(url).then((buf) => new Promise((resolve, reject) => new GLTFLoader().parse(buf, '', (gl) => {
    const root = gl.scene, mats = new Map();
    root.traverse((o) => {
      if (!o.isMesh) return;
      const m = o.material; if (!mats.has(m)) mats.set(m, shadeFrom(m));
      o.material = mats.get(m); o.frustumCulled = false; o.layers.set(1);
    });
    // gear: each leg hangs from a hinge node whose local X axis is the real hinge line; it swings about that axis
    const gear = ['gear_L', 'gear_R', 'gear_N'].map((n) => root.getObjectByName(n)).filter(Boolean).map((o) => ({ o, q0: o.quaternion.clone(), n: o.name }));
    const links = root.getObjectByName('gear_links');
    const SWING = { gear_N: Math.PI / 2, gear_L: (-81.11 * Math.PI) / 180, gear_R: (81.11 * Math.PI) / 180 };   // nose forward, mains inward (checked)
    const X = new THREE.Vector3(1, 0, 0), q = new THREE.Quaternion();
    root.userData.setGear = (g) => {   // 1 down ... 0 up
      const u = 1 - Math.max(0, Math.min(1, g));
      for (const G of gear) { q.setFromAxisAngle(X, SWING[G.n] * u); G.o.quaternion.copy(G.q0).multiply(q); }
      if (links) links.visible = u < 0.35;   // side stays and actuators: tucked away with the legs
    };
    root.userData.SWING = SWING;
    // engine fans: the blades turn about the engine's axis with N1 (100 % = 3,894 rpm on the LEAP-1A, 18 blades).
    // A screen shows the fan as a camera or your eye does: at start-up the blades visibly creep round and speed up;
    // past a few hundred rpm the 18 blades alias against the frame rate, so as the thrust rises the pattern slows,
    // stands still, runs backwards, then forwards again - the "wagon wheel" look of a real fan spooling up. It's
    // computed for a steady 30 Hz view so it looks the same on any screen, and a slight blur builds with speed.
    const fans = {};
    for (const side of ['L', 'R']) {
      const f = { blades: root.getObjectByName('FanLEAP' + side), disc: root.getObjectByName('FanSpinningLEAP' + side), a: Math.random() * 6, app: 0 };
      for (const o of [f.blades, f.disc]) {
        if (!o) continue; const m = o.isMesh ? o : o.getObjectByProperty('isMesh', true); if (!m) continue;
        m.geometry.computeBoundingBox(); const c = m.geometry.boundingBox.getCenter(new THREE.Vector3()); c.z = 0;
        m.geometry.translate(-c.x, -c.y, 0); m.position.add(c);
        if (o === f.blades) f.bm = m; else f.dm = m;
      }
      if (f.dm) f.dm.visible = false;
      fans[side] = f;
    }
    const NB = 18, FV = 30, PER = (2 * Math.PI) / NB, OM = PER * FV;   // blade pitch (rad) and the rate at which the pattern repeats
    root.userData.setFans = (n1L, n1R, dt) => {
      for (const [side, n1] of [['L', n1L], ['R', n1R]]) {
        const f = fans[side]; if (!f.bm) continue;
        const w = Math.max(0, n1) * 0.649 * 2 * Math.PI;        // true rad/s
        // apparent rate: true below ~1 blade step per view frame, folded (aliased) above it
        const wa = w < OM * 0.5 ? w : w - OM * Math.round(w / OM);
        f.app += (wa - f.app) * Math.min(1, dt * 6);             // eye / camera smoothing between the folds
        f.a += f.app * dt;
        f.bm.rotation.z = -f.a;
        // a faint shimmer at speed (blades never sit perfectly still on screen)
        if (w > OM * 0.5) f.bm.rotation.z += Math.sin(f.a * 7.3 + w) * 0.004 * Math.min(1, w / OM);
      }
    };
    root.userData.setFans(0, 0, 0);
    resolve(root);
  }, reject)));
}
