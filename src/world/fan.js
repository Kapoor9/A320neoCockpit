// The engine's fan as the eye sees it. LEAP-1A: 18 wide blades, 100 % N1 = 3,894 turns a minute.
//  - At start-up the blades are plain to see and turn at exactly their true speed, a little faster every second.
//  - From some 40 turns a minute each blade begins to smear along its path, and by about 140 (N1 near 4 %, a quarter of a
//    minute into the start) single blades can no longer be told apart: at idle 229 of them pass every second.
//  - Then they are only a veil: you look through them at the vanes and the core behind, with a faint trace of the blades in
//    it. The veil is not a painted disc: it is the twisted blades themselves, smeared over the space they sweep, so it keeps
//    their depth and catches the light as they do. It thins a little with thrust.
//  - The white swirl on the spinner turns true too, and washes out into soft rings.
// A screen shows a limited number of pictures a second, and a fan turning faster than that would seem to stand still or run
// backwards (the cartwheels in old films). What is still visible never moves more than a third of a blade gap per picture.
import * as THREE from 'three';

export const FAN = { NB: 18, RPS: 0.649, COPIES: 8 };   // blades, turns a second per % N1, copies that make the smear
const PITCH = (2 * Math.PI) / FAN.NB, step = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// what the eye makes of a fan at n1 (%): w true speed (rad/s), smear (rad), solid: how much of the plain blades is left,
// veil: strength of each smeared copy, swirl: the angle over which the spinner's mark is washed out
export function fanLook(n1) {
  const w = Math.max(0, n1) * FAN.RPS * 2 * Math.PI, sm = Math.min(PITCH, w * 0.024), solid = 1 - step(4.2, 14.5, w), fast = 1 - solid;
  return { w, smear: sm, solid, fast, veil: step(2.5, 7, w) * (0.10 - 0.03 * fast - 0.018 * step(25, 95, n1)), swirl: Math.min(2 * Math.PI, w / 24) };
}
// how far the visible pattern moves in this picture: the true angle, but never so far that it could be taken for standing
// still or turning back; the traces in the veil lie closer together than the blades, so they get smaller steps
export const fanStep = (L, dt) => Math.min(L.w * dt, L.solid > 0.01 ? PITCH / 3 : PITCH / 3 / FAN.COPIES);

export function buildFan(mesh, src, shade) {   // mesh: blades and spinner in one, centred on its own axis; src: its material in the file
  const g = mesh.geometry, P = g.attributes.position, I = g.index.array, n = P.count, up = new Int32Array(n).map((_, i) => i), find = (i) => { while (up[i] !== i) { up[i] = up[up[i]]; i = up[i]; } return i; };
  // blades and spinner are separate shells: the spinner is the one that reaches the axis
  const at = new Map(), id = Array.from({ length: n }, (_, i) => { const k = `${P.getX(i).toFixed(4)},${P.getY(i).toFixed(4)},${P.getZ(i).toFixed(4)}`; if (!at.has(k)) at.set(k, i); return at.get(k); });
  for (let i = 0; i < I.length; i += 3) { const a = find(id[I[i]]); up[find(id[I[i + 1]])] = a; up[find(id[I[i + 2]])] = find(a); }
  const rMin = new Map(); for (let i = 0; i < n; i++) { const k = find(id[i]), r = Math.hypot(P.getX(i), P.getY(i)); if (!(rMin.get(k) <= r)) rMin.set(k, r); }
  const blade = [], hub = []; for (let i = 0; i < I.length; i += 3) (rMin.get(find(id[I[i]])) < 0.05 ? hub : blade).push(I[i], I[i + 1], I[i + 2]);
  const part = (idx) => { const q = new THREE.BufferGeometry(); for (const k in g.attributes) q.setAttribute(k, g.attributes[k]); q.setIndex(idx); q.computeBoundingSphere(); return q; }, gb = part(blade), gh = part(hub);
  const veiled = () => { const m = shade(src, false, 0); m.uniforms.fanA = { value: 1 }; m.fragmentShader = 'uniform float fanA;\n' + m.fragmentShader.replace('gl_FragColor = vec4(c, alpha);', 'gl_FragColor = vec4(c, fanA);'); m.transparent = true; return m; };
  const mSolid = mesh.material, mFade = veiled(), mVeil = veiled(); mVeil.depthWrite = false;
  // the spinner's mark, averaged along its circle in the picture
  const uv = g.attributes.uv, lo = [1, 1], hi = [0, 0]; for (const i of hub) { lo[0] = Math.min(lo[0], uv.getX(i)); hi[0] = Math.max(hi[0], uv.getX(i)); lo[1] = Math.min(lo[1], uv.getY(i)); hi[1] = Math.max(hi[1], uv.getY(i)); }
  const mHub = shade(src, false, 0), take = 'cc *= texture2D(map, vUv).rgb;'; mHub.uniforms.swirl = { value: 0 }; mHub.uniforms.hubC = { value: new THREE.Vector2((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2) };
  if (mHub.fragmentShader.includes(take)) mHub.fragmentShader = 'uniform float swirl; uniform vec2 hubC;\n' + mHub.fragmentShader.replace(take, `if (swirl < 0.05) { cc *= texture2D(map, vUv).rgb; } else {
          vec2 hd = vUv - hubC, gx = dFdx(vUv), gy = dFdy(vUv); vec3 sum = vec3(0.0);
          for (int i = 0; i < 16; i++) { float an = (float(i) / 15.0 - 0.5) * swirl * 0.94, sa = sin(an), ca = cos(an); sum += textureGrad(map, hubC + vec2(hd.x * ca - hd.y * sa, hd.x * sa + hd.y * ca), gx, gy).rgb; }
          cc *= sum / 16.0; }`);
  const like = (geo, m) => { const o = new THREE.Mesh(geo, m); o.position.copy(mesh.position); o.quaternion.copy(mesh.quaternion); o.scale.copy(mesh.scale); o.layers.mask = mesh.layers.mask; o.frustumCulled = false; mesh.parent.add(o); return o; };
  const h = like(gh, mHub); h.name = 'spinner'; mesh.geometry = gb;
  const veil = Array.from({ length: FAN.COPIES }, () => { const o = like(gb, mVeil); o.visible = false; o.renderOrder = 1; return o; }); mesh.renderOrder = 0;
  // behind the fixed vanes the duct bends away: dark, no daylight from the back of the engine
  { const r = like(new THREE.RingGeometry(0.27, 1.02, 48), shade(new THREE.MeshStandardMaterial({ name: 'duct', color: 0x07080a, roughness: 0.9 }), false, 0)); r.material.side = THREE.DoubleSide; r.position.z += 8.32; }
  const F = { a: Math.random() * 6, h: Math.random() * 6, look: null };
  F.set = (n1, dt) => {
    const L = (F.look = fanLook(n1)); F.a = (F.a + fanStep(L, dt)) % (2 * Math.PI); F.h = (F.h + L.w * dt) % (2 * Math.PI);
    mesh.rotation.z = -F.a; h.rotation.z = -F.h; mHub.uniforms.swirl.value = L.swirl;
    const m = L.solid > 0.995 ? mSolid : mFade; if (mesh.material !== m) mesh.material = m; mFade.uniforms.fanA.value = L.solid; mFade.depthWrite = L.solid > 0.6; mesh.visible = L.solid > 0.01;
    mVeil.uniforms.fanA.value = L.veil; for (let i = 0; i < veil.length; i++) { const o = veil[i]; o.visible = L.veil > 0.004; o.rotation.z = -F.a - ((i + 0.5) / veil.length - 0.5) * L.smear; }
  };
  F.set(0, 0); return F;
}
