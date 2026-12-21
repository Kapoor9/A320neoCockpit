// Your own aircraft, seen from outside: the A320neo model (assets/models/a320neo.glb; see assets/models/README.md)
// drawn with the world's lighting, haze and night, plus:
//  - a glossy clear-coated paint: the sky and horizon reflect in it (stronger at grazing angles), the sun leaves a
//    tight highlight - reflections only, it never glows
//  - the aircraft's own lights light up its skin: beacon and strobe flashes, nav lights (see ownLights.js)
//  - gear that swings up about its real hinge lines
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { worldMaterial } from './shade.js';

export const CABIN_CUT = { on: { value: 0 }, inv: { value: new THREE.Matrix4() }, win: { value: 0 } };   // + the window you look out of: a hole through the skin   // hide the model's parts that poke into the cabin while you sit there
// the strobe flash (0/1), set by ownLights: the white light glass on each sharklet - the little triangle - IS the
// strobe bulb and lights up with every flash
export const STROBE = { value: 0 }, NAVON = { value: 0 }, BEACON = { value: 0 }, BRAKE_T = { value: 0 };
export const OWN_LIGHTS = { pos: { value: Array.from({ length: 8 }, () => new THREE.Vector3(0, -1e4, 0)) }, col: { value: Array.from({ length: 8 }, () => new THREE.Vector3()) } };

function shadeFrom(m, lens = false) {   // lens: the clear strobe cover on the sharklet (the triangle) - it IS the strobe light
  const map = m.map || null, col = (m.color || new THREE.Color(1, 1, 1)).clone(), em = m.emissive || new THREE.Color(0, 0, 0);
  const glow = (m.emissiveIntensity || 0) * Math.max(em.r, em.g, em.b) > 0.01;
  const glass = /^glass/.test(m.name), paint = !!map && !glass;
  if (glass) col.setRGB(0.03, 0.04, 0.055);
  const rough = glass ? 0.06 : paint ? 0.4 : m.roughness ?? 0.5;   // the paint's base is satin; the gloss comes from the clear coat below
  return worldMaterial({
    name: 'own-' + m.name + (lens ? '-lens' : ''), varyings: 'varying vec2 vUv; varying vec3 vLp;', attributes: 'uniform mat4 flexInv; uniform vec3 flexUp; uniform float flexTip;',
    vert: `vUv = uv;
      { vec3 lp = (flexInv * w).xyz; vLp = lp; float ax = abs(lp.x);
        // the engine and its pylon ride the wing as one rigid piece (bent as at the pylon, x 5.6): they never bend themselves
        if (lp.y < 3.15 && abs(ax - 5.6) < 1.35 && lp.z < 12.0) ax = 5.6;
        float sx = max(ax - 2.0, 0.0) / 15.0; float inW = smoothstep(3.0, 4.5, lp.z) * (1.0 - smoothstep(20.5, 22.0, lp.z));
        w.xyz += flexUp * flexTip * sx * sx * inW; }`,
    uniforms: { map: { value: map }, baseCol: { value: col }, emCol: { value: em.clone() }, rgh: { value: rough }, mtl: { value: m.metalness ?? 0 }, coat: { value: glass ? 1.0 : paint ? 0.75 : 0.3 }, plPos: OWN_LIGHTS.pos, plCol: OWN_LIGHTS.col, flexInv: FLEX.inv, flexUp: FLEX.up, flexTip: FLEX.tip, strobe: STROBE, beacon: BEACON, navOn: NAVON, brakeT: BRAKE_T, cabOn: CABIN_CUT.on, cabInv: CABIN_CUT.inv, cabWin: CABIN_CUT.win },
    decl: 'uniform float strobe, navOn, beacon, brakeT; uniform float cabOn, cabWin; uniform mat4 cabInv; uniform sampler2D map; uniform vec3 baseCol, emCol; uniform float rgh, mtl, coat; uniform vec3 plPos[8]; uniform vec3 plCol[8];',
    defines: { ...(map ? { USE_OWNMAP: 1 } : {}), SH_OFF: 3.5, NO_OWNLIGHT: 1 },   // shadows on the curved skin: offset further so they never break into facets
    frag: `
      if (cabOn > 0.5) { vec3 lp = (cabInv * vec4(vV, 1.0)).xyz; if (lp.x * lp.x + (lp.y - 3.86) * (lp.y - 3.86) < 3.35 && lp.z > -0.6 && lp.z < 22.6) discard;
        // the window opening through the fuselage skin (a rounded rectangle, a touch smaller than the inner pane)
        if (lp.x < -1.7) { vec2 q = abs(vec2(lp.z - cabWin, lp.y - 4.22)) - vec2(0.115, 0.17) + 0.1; if (length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) < 0.1) discard; } }
      vec3 cc = baseCol;
      #ifdef USE_OWNMAP
        cc *= texture2D(map, vUv).rgb;
      #endif
      alb = cc * (1.0 - 0.35 * mtl) * (coat > 0.5 && coat < 0.9 ? 0.84 : 1.0); rough = rgh; ao = 1.0;   // real white paint isn't a 100 % white
      ${paint ? `{ // a working airliner's wear (own frame: x right, y up, z aft, nose gear at 0): belly streaks from the
        // drains and gear bays, running aft; soot round the APU exhaust in the tail cone; grime and bug strikes on the
        // wing leading edges; exhaust staining under the wings behind the engines; the darker walkways on the wings;
        // and the skin's slight waviness between frames ("oil-canning"), which breaks up the reflections
        vec3 q = vLp; float ax = abs(q.x);
        float belly = smoothstep(2.7, 1.7, q.y) * step(ax, 2.2) * smoothstep(-2.0, 14.0, q.z);
        float streak = smoothstep(0.45, 0.9, fbm(vec2(q.x * 7.0, q.z * 0.12))) * (0.6 + 0.4 * fbm(vec2(q.x * 2.0, q.z * 0.6)));
        float apu = smoothstep(30.2, 32.4, q.z) * (0.55 + 0.45 * fbm(vec2(atan(q.x, q.y - 5.0) * 3.0, q.z * 2.0)));
        float le = 7.7 + (ax - 4.0) * 0.47, onWing = step(2.5, q.y) * step(q.y, 5.0) * step(4.0, ax) * step(ax, 17.5);
        float edge = onWing * smoothstep(0.55, 0.05, q.z - le) * step(le - 0.4, q.z) * (0.4 + 0.6 * smoothstep(0.55, 0.85, n21(q.xz * vec2(9.0, 30.0))));
        float exh = smoothstep(1.4, 0.4, abs(ax - 5.6)) * smoothstep(11.5, 13.0, q.z) * (1.0 - smoothstep(15.5, 18.0, q.z)) * smoothstep(3.6, 2.9, q.y);
        float walk = step(3.2, q.y) * step(2.3, ax) * step(ax, 6.0) * step(11.2, q.z) * step(q.z, 13.6) * step(0.6, nrm.y);
        alb *= 1.0 - 0.16 * belly * streak - 0.42 * apu - 0.2 * edge - 0.22 * exh * (0.6 + 0.4 * streak);
        alb = mix(alb, vec3(0.16, 0.165, 0.17), walk * 0.85); rough = mix(rough, 0.85, walk);
        rough = mix(rough, 0.7, max(belly * streak * 0.5, apu));
        nrm = normalize(nrm + vec3(0.0, (n21(q.zy * vec2(1.9, 1.1)) - 0.5) * 0.02, (n21(q.zy * vec2(1.9, 1.1) + 7.0) - 0.5) * 0.02)); }` : ''}
      ${glow ? 'emis = emCol * 2.5;' : ''}
      ${/engine-LEAP@/.test(m.name) ? `{ // the nacelle's inlet lip: bare polished aluminium (anti-ice), a bright mirror ring - real metal, so it
        // takes its colour from what it reflects (the sky above, the ground below) instead of from paint
        vec2 rc = vec2(abs(vLp.x) - 5.6, vLp.y - 2.1); float lip = (1.0 - smoothstep(6.62, 6.85, vLp.z)) * smoothstep(0.9, 1.02, length(rc));
        if (lip > 0.0) { vec3 vv2 = normalize(camPos - vW), r2 = reflect(-vv2, nrm);
          vec3 refl = r2.y > 0.0 ? skyRad(r2) * (0.45 + 0.55 * cloudSh) : gndCol * 1.4;
          alb = mix(alb, alb * 0.25, lip); rough = mix(rough, 0.18, lip); emis += refl * 0.75 * lip * (1.0 - 0.9 * night); } }` : ''}
      // hot brakes: the carbon stack inside each main wheel glows through the hub (own frame, main gear x 3.85, z 12.5)
      if (brakeT > 0.3 && !${glass}) { vec2 hb = vec2(abs(vLp.x) - 3.85, vLp.z - 12.55); float rr2 = length(vec2(hb.y, vLp.y - 0.55));
        if (abs(hb.x) < 0.7 && rr2 < 0.42) { float hot = smoothstep(0.3, 1.2, brakeT) * (1.0 - smoothstep(0.22, 0.42, rr2)); emis += vec3(1.0, 0.22, 0.04) * hot * 3.0 * (0.4 + 0.6 * night); } }
      ${lens ? 'emis += vec3(1.0, 1.0, 1.05) * strobe * 22.0; alb *= 1.0 - strobe * 0.9;' : ''}
      ${/^glass\.white/.test(m.name) ? 'emis += vec3(1.0, 1.0, 1.05) * strobe * 60.0;   // the strobe bulb: brighter than anything else on the aircraft, the bloom spreads its glare' : ''}
      ${/^glass\.red/.test(m.name) ? `if (vLp.z < 12.0) emis += vec3(1.0, 0.05, 0.03) * beacon * 40.0;   // the beacons on the fuselage, top and belly: they flash
      else emis += vec3(1.0, 0.05, 0.03) * navOn * 9.0;   // the red nav light on the left sharklet: steady` : ''}
      ${/^glass\.green/.test(m.name) ? 'emis += vec3(0.05, 1.0, 0.3) * navOn * 9.0;' : ''}
      // clear coat, as on a real polished airliner: the world mirrored in the paint - sky above, a bright horizon, the
      // dark ground below - Fresnel-weighted (strong at grazing angles, faint face-on), darker where the skin faces
      // down or is in shadow, plus the sun as a small, sharp glint
      vec3 vv = normalize(camPos - vW); vec3 rr = reflect(-vv, nrm); float nv = max(dot(nrm, vv), 0.0), fres = 0.04 + 0.96 * pow(1.0 - nv, 5.0);
      vec3 envc = rr.y > 0.0 ? skyRad(rr) * (0.45 + 0.55 * cloudSh) * 0.85 : mix(fogCol * 0.5, gndCol * 0.3, smoothstep(0.0, 0.25, -rr.y));   // the real sky (sunset colours too) mirrored in the paint
      float occ = mix(0.3, 1.0, smoothstep(-0.6, 0.4, nrm.y));
      float shc = (1.0 - night) > 0.0 ? sunShadow(vW, nrm) : 1.0;
      // satin paint (rough) blurs and dims its mirror: only glass and bare metal turn into a full mirror at a glancing
      // angle - the painted nacelles and wings had become blue chrome that shimmered with every small move of the view
      fres *= 1.0 - 0.65 * smoothstep(0.12, 0.45, rough);
      emis += envc * fres * coat * occ * mix(0.55, 1.0, shc) * (1.0 - 0.85 * night);
      // energy kept: what the coat reflects, the paint underneath no longer shows - so glancing surfaces turn into a
      // mirror of the sky or the dark ground instead of getting brighter (gloss, not glow)
      alb *= 1.0 - fres * coat * 0.9;
      { vec3 hs = normalize(sunDir + vv); float nhs = max(dot(nrm, hs), 0.0), nls = max(dot(nrm, sunDir), 0.0);
        float a = mix(0.0022, 0.02, smoothstep(0.12, 0.45, rough)), d = nhs * nhs * (a - 1.0) + 1.0, D = a / (3.14159 * d * d);   // a wider, softer glint on paint: a pin-sharp one sparkled on and off between frames
        emis += sunCol * min(D * (0.04 + 0.96 * pow(1.0 - max(dot(hs, vv), 0.0), 5.0)) * 0.2, 2.5) * nls * shc * coat * (1.0 - night); }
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
// wing flex: the wings (and everything on them) bend up with lift, more under g, droop a little on the ground, and
// keep moving in rough air; bending grows with the square of the distance from the wing root
export const FLEX = { inv: { value: new THREE.Matrix4() }, up: { value: new THREE.Vector3(0, 1, 0) }, tip: { value: 0 } };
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
      const m = o.material, lens = /^navglass[._]?sharklet/i.test(o.name) || /^navglass[._]?sharklet/i.test(o.parent?.name || ''), key = lens ? m.name + '#lens' : m;
      if (!mats.has(key)) mats.set(key, shadeFrom(m, lens));
      o.material = mats.get(key); o.frustumCulled = false; o.layers.set(1);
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
        m.geometry.translate(-c.x, -c.y, 0); m.position.add(c.clone().multiply(m.scale).applyQuaternion(m.quaternion));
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
        f.app += (wa - f.app) * Math.min(1, dt * 1.5);           // eased between the folds: smooth, never jumpy
        f.a += f.app * dt;
        f.bm.rotation.z = -f.a;
      }
    };
    root.userData.setFans(0, 0, 0);
    root.userData.setSurfaces = surfaces(root);
    resolve(root);
  }, reject)));
}

// ------------------------------------------------------------------ flight controls, high-lift devices, wheels
// Each moving part turns about its real hinge line, found from its own shape: ailerons, elevators, rudder and
// spoilers hinge on their front edge; the slats swing down and forward about their back edge; the flaps run aft and
// down on their tracks (Fowler) while turning down; the wheels roll with the ground speed about their axles.
const D2R = Math.PI / 180;
function hinge(m, span, edge) {   // span: 'x' (wing / tail surfaces) or 'y' (rudder); edge: 'front' or 'back'
  // The surface's own span direction is found from its shape (principal axis in the x-z or y-z plane), so the hinge
  // follows the swept hinge line exactly; the hinge sits on the front (or back) edge along that line.
  const P = m.geometry.attributes.position.array, n = P.length / 3, a = span === 'x' ? 0 : 1;   // span coordinate index
  let ma = 0, mz = 0, my = 0; for (let i = 0; i < n; i++) { ma += P[i * 3 + a]; mz += P[i * 3 + 2]; my += P[i * 3 + (a === 0 ? 1 : 0)]; } ma /= n; mz /= n; my /= n;
  let saa = 0, szz = 0, saz = 0; for (let i = 0; i < n; i++) { const da = P[i * 3 + a] - ma, dz = P[i * 3 + 2] - mz; saa += da * da; szz += dz * dz; saz += da * dz; }
  const th = 0.5 * Math.atan2(2 * saz, saa - szz); let ua = Math.cos(th), uz = Math.sin(th);   // major axis
  if (ua < 0) { ua = -ua; uz = -uz; }
  let ca = -uz, cz = ua; if (cz < 0) { ca = -ca; cz = -cz; }   // chord direction, pointing aft
  // spanwise slope of the third coordinate (dihedral for wings, sideways lean for the rudder)
  let sxy = 0, sxx = 0; for (let i = 0; i < n; i++) { const s = (P[i * 3 + a] - ma) * ua + (P[i * 3 + 2] - mz) * uz, o = P[i * 3 + (a === 0 ? 1 : 0)] - my; sxy += s * o; sxx += s * s; }
  const slope = sxx > 1e-6 ? sxy / sxx : 0;
  let best = edge === 'front' ? Infinity : -Infinity; for (let i = 0; i < n; i++) { const c = (P[i * 3 + a] - ma) * ca + (P[i * 3 + 2] - mz) * cz; best = edge === 'front' ? Math.min(best, c) : Math.max(best, c); }
  let ho = 0, k = 0; for (let i = 0; i < n; i++) { const c = (P[i * 3 + a] - ma) * ca + (P[i * 3 + 2] - mz) * cz; if (Math.abs(c - best) < 0.04) { const s = (P[i * 3 + a] - ma) * ua + (P[i * 3 + 2] - mz) * uz; ho += P[i * 3 + (a === 0 ? 1 : 0)] - my - slope * s; k++; } }
  ho = k ? ho / k : 0;
  const A = new THREE.Vector3(), axis = new THREE.Vector3();
  if (a === 0) { A.set(ma + ca * best, my + ho, mz + cz * best); axis.set(ua, slope, uz).normalize(); }
  else { A.set(mx0(P, n) + ho, ma + ca * best, mz + cz * best); axis.set(slope, ua, uz).normalize(); }
  m.geometry.translate(-A.x, -A.y, -A.z); m.position.add(A.clone().multiply(m.scale).applyQuaternion(m.quaternion)); m.geometry.computeBoundingSphere();
  return { m, p0: m.position.clone(), axis, q: new THREE.Quaternion() };
}
function mx0(P, n) { let s = 0; for (let i = 0; i < n; i++) s += P[i * 3]; return s / n; }
function surfaces(root) {
  const mesh = (n) => { const o = root.getObjectByName(n); return o?.isMesh ? o : o?.getObjectByProperty('isMesh', true); };
  const H = (n, span, edge) => { const m = mesh(n); return m ? hinge(m, span, edge) : null; };
  const ail = { L: H('AileronL', 'x', 'front'), R: H('AileronR', 'x', 'front') }, elev = { L: H('ElevatorL', 'x', 'front'), R: H('ElevatorR', 'x', 'front') }, rud = H('Rudder', 'y', 'front');
  const spl = { L: [1, 2, 3, 4, 5].map((i) => H('SpoilerL' + i, 'x', 'front')), R: [1, 2, 3, 4, 5].map((i) => H('SpoilerR' + i, 'x', 'front')) };
  const flp = ['FlapL1', 'FlapL2', 'FlapR1', 'FlapR2'].map((n) => H(n, 'x', 'front'));
  // flap track fairings (the "canoes" under the wing) and the flap mechanism are fixed to the flap above them, so
  // they move with it as one piece
  for (const n of ['FairingL1', 'FairingL2', 'FairingL3', 'FairingR1', 'FairingR2', 'FairingR3', 'FlapMechanismL', 'FlapMechanismR']) {
    const m = mesh(n); if (!m) continue; m.geometry.computeBoundingBox(); const bx = m.geometry.boundingBox, cx = (bx.min.x + bx.max.x) / 2;
    const f = flp.filter(Boolean).map((h) => { h.m.geometry.computeBoundingBox(); const b = h.m.geometry.boundingBox; return { h, d: cx < b.min.x + h.p0.x ? b.min.x + h.p0.x - cx : cx > b.max.x + h.p0.x ? cx - b.max.x - h.p0.x : 0 }; }).sort((a, b) => a.d - b.d)[0];
    if (!f || f.d > 1.5) continue;
    m.geometry.translate(-f.h.p0.x, -f.h.p0.y, -f.h.p0.z); m.position.set(0, 0, 0); m.quaternion.identity(); f.h.m.add(m);
  }
  const slt = ['SlatL1', 'SlatL2', 'SlatR1', 'SlatR2'].map((n) => H(n, 'x', 'back'));
  // wheels: axle = the aircraft's sideways axis seen in the wheel's own frame (gear down)
  root.updateMatrixWorld(true); const rootInv = root.matrixWorld.clone().invert();
  const wheels = ['MLGWheelsL', 'MLGWheelsR', 'NLGWheels'].map((n) => {
    const m = mesh(n); if (!m) return null; m.geometry.computeBoundingBox(); const bb = m.geometry.boundingBox, c = bb.getCenter(new THREE.Vector3()), sz = bb.getSize(new THREE.Vector3());
    m.geometry.translate(-c.x, -c.y, -c.z); m.position.add(c.clone().multiply(m.scale).applyQuaternion(m.quaternion));   // the pivot in the parent's frame (the wheel meshes carry their own rotation / scale)
    const rel = new THREE.Matrix4().multiplyMatrices(rootInv, m.matrixWorld), q = new THREE.Quaternion(); rel.decompose(new THREE.Vector3(), q, new THREE.Vector3());
    const axle = new THREE.Vector3(1, 0, 0).applyQuaternion(q.invert()).normalize();
    return { m, q0: m.quaternion.clone(), axle, r: Math.max(0.3, Math.min(sz.x, sz.y, sz.z) > 0 ? Math.max(...[sz.x, sz.y, sz.z].sort((a, b) => a - b).slice(1, 2)) / 2 : 0.55), a: 0, w: 0 };
  }).filter(Boolean);
  const lerpT = (tab, x) => { const i = Math.max(0, Math.min(tab.length - 2, Math.floor(x))), f = Math.max(0, Math.min(1, x - i)); return tab[i] + (tab[i + 1] - tab[i]) * f; };
  const rot = (h, ang) => { if (h) h.m.quaternion.setFromAxisAngle(h.axis, ang); };
  const tmp = new THREE.Quaternion();
  return (S, dt) => {   // S: { da, de, dr (rad), flaps 0..4, spoil 0..1, speed (m/s along), onGround }
    rot(ail.L, S.da); rot(ail.R, -S.da);
    rot(elev.L, S.de); rot(elev.R, S.de); rot(rud, S.dr);
    const roll = Math.max(-1, Math.min(1, S.da / (25 * D2R)));
    for (const side of ['L', 'R']) spl[side].forEach((h, i) => {
      const rs = side === 'L' ? Math.max(0, -roll) : Math.max(0, roll);   // roll spoilers rise on the down-going wing (panels 2-5)
      // hydraulic actuators: the panels travel at about 40 deg/s, never jump
      if (!h) return; const tgt = Math.min(50, S.spoil * 50 + (i ? rs * 35 : 0)) * D2R; h.cur = h.cur ?? 0;
      h.cur += Math.sign(tgt - h.cur) * Math.min(Math.abs(tgt - h.cur), 40 * D2R * dt); rot(h, -h.cur);
    });
    const fa = lerpT([0, 10, 15, 20, 32], S.flaps) * D2R, ft = lerpT([0, 0.08, 0.13, 0.17, 0.22], S.flaps);   // the leading edge stays tucked under the wing's trailing edge: no open gap
    for (const h of flp) if (h) { h.m.position.set(h.p0.x, h.p0.y - ft * 0.25, h.p0.z + ft); rot(h, fa); }
    const sa = lerpT([0, 18, 22, 22, 27], S.flaps) * D2R, st = Math.min(1, S.flaps) * 0.08;
    for (const h of slt) if (h) { h.m.position.set(h.p0.x, h.p0.y - st * 0.4, h.p0.z - st); rot(h, -sa); }
    for (const W of wheels) {
      const target = S.onGround ? S.speed / W.r : W.w * Math.exp(-dt * (S.gearUp ? 3 : 0.15));   // rolling; spinning down in the air (braked as they retract)
      W.w = target; W.a -= W.w * dt;   // rolling forward = the top of the tyre moving forward (-z): a negative turn about the axle (+x)
      W.m.quaternion.copy(W.q0).multiply(tmp.setFromAxisAngle(W.axle, W.a));
    }
  };
}
