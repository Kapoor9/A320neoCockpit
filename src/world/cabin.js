// A simple passenger cabin around the two window-seat cameras (in front of the wing, row 3; behind the wing): walls
// with window cut-outs, overhead bins, seats, floor and ceiling lights. Built once, hidden unless you sit in it.
// Frame: the aircraft's (x right, y up, z aft); the left-side window seats look out over the left wing / engine.
import * as THREE from 'three';
import { GLASS_GLSL } from '../cockpit/glass.js';
import { worldMaterial, U } from './shade.js';

export const SEATS = [
  // the eye sits in the window opening itself, at the A320's window height (no cabin drawn, just the view out); look: yaw from straight ahead (90 = left)
  // your face right at the window, as when you press close to look out: the window fills the view and its frame only
  // curves in round the edges; ahead of the engine you look back at its intake, behind the wing along the wing
  { name: 'Window seat, ahead of the engine', pos: [-1.86, 4.215, 4.05], yaw: 134, pitch: -12, win: 4.05 },
  { name: 'Window seat, behind the wing', pos: [-1.79, 4.215, 17.89], yaw: 100, pitch: -11, win: 17.89 },
];
// the same two seats on the right-hand side, mirrored exactly
for (const S of SEATS.slice(0, 2)) SEATS.push({ ...S, name: S.name.replace('seat,', 'seat, right side,'), pos: [-S.pos[0], S.pos[1], S.pos[2]], yaw: -S.yaw });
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
// An A320 cabin window as you see it with your face close to it: the moulded sidewall panel, the soft cushioned bevel
// that curves from the panel down to the window (lit by the daylight coming in - bright at the glass, falling off
// into the cabin's shade), a thin dark seal, the scratched inner plastic pane, the outer pane set back in the skin.
export const WW = 0.245, WH = 0.355, WR = 0.11;   // the clear opening (m) and its corner radius: an A320 window is nearly oval at the corners
export const WIN_C = { value: new THREE.Vector3() };   // the window's centre in the world (set each frame)
function rr(ctx, w, h, r) { ctx.moveTo(-w / 2 + r, -h / 2); ctx.lineTo(w / 2 - r, -h / 2); ctx.quadraticCurveTo(w / 2, -h / 2, w / 2, -h / 2 + r); ctx.lineTo(w / 2, h / 2 - r); ctx.quadraticCurveTo(w / 2, h / 2, w / 2 - r, h / 2); ctx.lineTo(-w / 2 + r, h / 2); ctx.quadraticCurveTo(-w / 2, h / 2, -w / 2, h / 2 - r); ctx.lineTo(-w / 2, -h / 2 + r); ctx.quadraticCurveTo(-w / 2, -h / 2, -w / 2 + r, -h / 2); }
export function shapeRR(w, h, r) { const sh = new THREE.Shape(); rr(sh, w, h, r); return sh; }
function paneTexture() {
  const S = 512, cv = document.createElement('canvas'); cv.width = cv.height = S; const c = cv.getContext('2d'), R = (a, b) => a + Math.random() * (b - a);
  c.fillStyle = 'rgba(210,222,230,0.025)'; c.fillRect(0, 0, S, S);
  for (let i = 0; i < 12; i++) { const x = R(0, S), y = R(0, S), r = R(15, 90), g = c.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, `rgba(240,240,235,${R(0.005, 0.015)})`); g.addColorStop(1, 'rgba(240,240,235,0)'); c.fillStyle = g; c.fillRect(x - r, y - r, 2 * r, 2 * r); }
  c.lineCap = 'round';
  for (let i = 0; i < 40; i++) { c.strokeStyle = `rgba(245,245,245,${R(0.02, 0.06)})`; c.lineWidth = R(0.3, 1); c.beginPath(); const x = R(0, S), y = R(0, S), a = R(0, 6.28), l = R(4, 40); c.moveTo(x, y); c.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); c.stroke(); }
  for (let i = 0; i < 150; i++) { c.fillStyle = `rgba(235,232,220,${R(0.03, 0.08)})`; const r = R(0.4, 1.4); c.fillRect(R(0, S), R(0, S), r, r); }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
}
// the panes' shading: kind 0 scratch, 1 middle (breather hole, frost at altitude), 2 outer
export const FROST = { value: 0 };
function paneMaterials(kind, thick, w, h, r) {
  const face = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, premultipliedAlpha: true,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    uniforms: { sunDir: U.sunDir, sunCol: U.sunCol, skyCol: U.skyCol, fogCol: U.fogCol, night: U.night, winC: WIN_C, frost: FROST, scratches: { value: paneTexture() },
      kind: { value: kind }, thick: { value: thick }, paneHalf: { value: new THREE.Vector2(w / 2, h / 2) }, rad: { value: r } },
    vertexShader: /* glsl */`varying vec3 vL; varying vec3 vVL; varying vec3 vW; varying vec3 vNL;
      void main(){ vL = position; vNL = normal; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz;
        vVL = transpose(mat3(modelMatrix)) * (cameraPosition - w.xyz);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */`uniform vec3 sunDir, sunCol, skyCol, fogCol, winC; uniform float night, frost, kind, thick, rad; uniform vec2 paneHalf; uniform sampler2D scratches;
      varying vec3 vL; varying vec3 vVL; varying vec3 vW; varying vec3 vNL;
      ${GLASS_GLSL}
      float sdRR(vec2 p, vec2 b, float r){ vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
      float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float n21(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
      void main(){
        if (abs(vNL.z) < 0.5) discard;   // (the side walls have their own material)
        vec3 v = normalize(vVL); vec3 n = vec3(0.0, 0.0, sign(v.z)); float c = abs(v.z), F = fresnel(c);
        // through the thickness: where the ray leaves the far face; past the pane's outline it runs into the edge
        vec3 rr = refract(-v, n, 1.0 / 1.49); vec2 ex = vL.xy + rr.xy / max(abs(rr.z), 0.05) * thick;
        float edge = smoothstep(-0.0008, 0.0012, sdRR(ex, paneHalf, rad));
        // the panes look the same at every hour, as at night: clear, with only a faint neutral sheen - no wash of
        // sky colour or sunlight over the view (by day it fogged the window milky white, at dawn orange)
        vec3 daylight = vec3(0.045);
        // reflections: the lit cabin wall and bevel round the window, faint, more at a slant; two surfaces
        vec3 refl = vec3(0.03) * F * 2.0;
        vec3 col = refl, scat = vec3(0.0); float a = F * 1.6 + 0.012 + thick * 1.5;
        // the edge: light travelling the long way through acrylic - a clear, faintly blue-green, glossy band
        // (no visible edge band: seen at a slant the pane edges drew dark double lines across the view)
        vec2 uv = vL.xy / (paneHalf * 2.0) + 0.5;
        float toward = max(dot(normalize(winC - cameraPosition), sunDir), 0.0);
        if (kind < 0.5) {   // scratch pane: scuffs and fine scratches that light up against the bright view
          vec4 sc = texture2D(scratches, uv); float s = dot(sc.rgb, vec3(0.33)) * sc.a * 9.0;
          scat += s * daylight * 0.5; a += s * 0.02;
        } else if (kind < 1.5) {   // middle pane: the breather hole (~2 mm) near the bottom, frost creeping in from the edge
          float d = length(vL.xy - vec2(0.0, -paneHalf.y * 0.8));
          float ring = smoothstep(0.0022, 0.0016, d) * (1.0 - smoothstep(0.0009, 0.0013, d));
          col += ring * daylight * 0.5 + smoothstep(0.0013, 0.0, d) * daylight * 0.15; a += ring * 0.6;
          if (frost > 0.0) {
            float e = -sdRR(vL.xy, paneHalf, rad);   // distance in from the edge
            float fr = n21(vL.xy * 900.0) * 0.5 + n21(vL.xy * 260.0) * 0.35 + n21(vL.xy * 60.0) * 0.15;
            float grow = smoothstep(0.03 * frost + 0.003, 0.0, e - fr * 0.02 * frost);
            float cry = grow * (0.4 + 0.6 * abs(fract(fr * 6.0) - 0.5) * 2.0);
            col += cry * daylight * 0.8; a += cry * 0.45;
          }
        } else {   // outer pane: weathered outside - fine crazing that only shows against the sun
          float cz = smoothstep(0.82, 1.0, n21(vL.xy * vec2(300.0, 40.0)));
          scat += cz * daylight * 0.1;
        }
        col += scat;
        // each pane fades out over its last 3 cm, so seen at a slant the panes' outlines never draw lines over the view
        float inEdge = smoothstep(0.0, 0.03, -sdRR(vL.xy, paneHalf, rad));
        gl_FragColor = vec4(col, clamp(a, 0.0, 0.95) * inEdge);
      }`,
  });
  const side = new THREE.ShaderMaterial({ visible: false, transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { skyCol: U.skyCol, fogCol: U.fogCol, night: U.night },
    vertexShader: 'void main(){ gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'uniform vec3 skyCol, fogCol; uniform float night; void main(){ gl_FragColor = vec4(vec3(0.004, 0.005, 0.005), 0.1); }' });
  return [face, side];
}
// the outer face of the outer pane: where the rain lands (cockpit/wipers.js draws it)
export const rainFace = () => { const g = new THREE.ShapeGeometry(shapeRR(WW * 1.08, WH * 1.08, WR * 1.08), 24), P = g.attributes.position, q = new Float32Array(P.count * 2); for (let i = 0; i < P.count; i++) q.set([P.getX(i), P.getY(i)], i * 2); g.setAttribute('pq', new THREE.BufferAttribute(q, 2)); g.translate(0, 0, -0.1672); return g; };
export function buildWindowFrame() {
  const g = new THREE.Group(); g.name = 'cabin window';
  // cabin plastics: lit softly by the daylight through this window (bright close to the glass, fading out over
  // ~40 cm), a little warm cabin light, ambient occlusion deep in the bevel; fine moulded grain
  const cabinMat = (hex, name, inner = 0) => { const c = new THREE.Color(hex); return worldMaterial({ name, side: THREE.DoubleSide,
    uniforms: { pc: { value: new THREE.Vector3(c.r, c.g, c.b) }, winC: WIN_C, inner: { value: inner } }, decl: 'uniform vec3 pc, winC; uniform float inner;',
    frag: `vec3 toW = winC - vW; float d = length(toW); toW /= max(d, 1e-4);
      // light from the window: how much of the bright opening this bit of plastic faces, and how close it is - so the
      // curved bevel shades smoothly from bright at the glass to dim where it turns away into the cabin
      float face = clamp(dot(nrm, toW), 0.0, 1.0);
      float day = (1.0 - night) * (0.3 + 0.7 * cloudSh);
      vec3 sky = mix(vec3(0.92, 0.95, 1.0), fogCol * 1.1, 0.35);
      float wl = (0.18 + 0.82 * face) * (0.35 + 1.1 / (1.0 + d * d * 28.0));
      float occ = mix(1.0, 0.8 + 0.2 * smoothstep(0.125, 0.16, d), inner);
      vec3 grain = vec3(0.985 + 0.03 * h21(floor(vW.yz * 1400.0)));
      alb = pc * grain * 0.12; rough = 0.62;
      emis = pc * grain * occ * (sky * wl * day * 0.95 + vec3(0.2, 0.17, 0.13) * (0.3 + 0.7 * night) * 0.35);` }); };
  const wallM = cabinMat(0xd6d8d8, 'cabin wall'), bevelM = cabinMat(0xd6d8d8, 'window bevel', 1), sealM = cabinMat(0x2a2a2a, 'window seal', 1);   // one moulding, one colour: a cool light grey
  // the sidewall panel round the window (big enough that nothing else ever shows)
  const outerW = WW + 0.46, outerH = WH + 0.5, outerR = WR + 0.24;   // the moulding is a wide shallow dish round the window, as on the real sidewall
  const wall = shapeRR(9, 5, 0.02); const hole = new THREE.Path(); rr(hole, outerW, outerH, outerR); wall.holes.push(hole);
  g.add(new THREE.Mesh(new THREE.ShapeGeometry(wall, 40), wallM));
  // the cushioned bevel: rings from the panel opening curving smoothly in and down to the pane (quarter-round profile)
  const N = 128, K = 16, ring = (w, h, r) => shapeRR(w, h, r).getSpacedPoints(N).slice(0, N);
  const rings = [];
  for (let k = 0; k <= K; k++) {
    const t = k / K, f = Math.pow(1 - t, 1.6), dz = -Math.pow(t, 2.2) * 0.085;   // a long gentle slope that steepens into the window
    rings.push({ p: ring(WW + (outerW - WW) * f, WH + (outerH - WH) * f, WR + (outerR - WR) * f), z: dz - (t > 0.999 ? 0.01 : 0) });
  }
  const pos = [], idx = [];
  rings.forEach((R) => R.p.forEach((q) => pos.push(q.x, q.y, R.z)));
  for (let k = 0; k < K; k++) for (let i = 0; i < N; i++) { const j = (i + 1) % N, A = k * N + i, B = k * N + j, C = (k + 1) * N + i, D = (k + 1) * N + j; idx.push(A, B, C, B, D, C); }
  const bev = new THREE.BufferGeometry(); bev.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); bev.setIndex(idx); bev.computeVertexNormals();
  g.add(new THREE.Mesh(bev, bevelM));
  // thin dark rubber seal round the pane
  const seal = shapeRR(WW + 0.012, WH + 0.012, WR + 0.006); const sh = new THREE.Path(); rr(sh, WW - 0.004, WH - 0.004, WR - 0.002); seal.holes.push(sh);
  const sealMesh = new THREE.Mesh(new THREE.ShapeGeometry(seal, 24), sealM); sealMesh.position.z = -0.094; g.add(sealMesh);
  // the shade, pulled almost all the way up: its lip just shows at the top
  const shade = new THREE.Mesh(new THREE.ShapeGeometry(shapeRR(WW - 0.01, 0.07, 0.03), 16), cabinMat(0xcac7bf, 'window shade', 1)); shade.position.set(0, WH / 2 - 0.012, -0.091); g.add(shade);
  // the window itself: three stretched-acrylic panes with air gaps, as airliner windows are built - the inner
  // "scratch" pane you can touch (3 mm, scuffed), the middle pane (9 mm) with its tiny breather hole near the
  // bottom, and the outer structural pane (12 mm) out in the skin. Each is a real slab with thickness and edges
  // (see paneMaterial: refraction through the thickness shows the edges at an angle, two reflections per pane)
  const panes = [['scratch', 0.003, -0.098, 1.0], ['middle', 0.009, -0.135, 1.04], ['outer', 0.012, -0.166, 1.08]];   // the deeper panes are larger: their edges sit in the seals
  panes.forEach(([kind, t, z, k], i) => {
    const geo = new THREE.ExtrudeGeometry(shapeRR(WW * k, WH * k, WR * k), { depth: t, bevelEnabled: true, bevelThickness: 0.0006, bevelSize: 0.0006, bevelSegments: 1, curveSegments: 28 });
    const mats = paneMaterials(i, t, WW * k, WH * k, WR * k);
    const m = new THREE.Mesh(geo, mats); m.position.z = z; m.renderOrder = 22 - i; g.add(m);
  });
  g.rotation.y = Math.PI / 2; g.visible = false;   // built facing +z; turned to face into the cabin from the left wall
  return g;
}
