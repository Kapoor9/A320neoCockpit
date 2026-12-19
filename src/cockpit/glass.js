// Glass built from how the real panes are made, not a tinted sheet:
//  - thickness: light crossing a pane bends (refraction, index 1.5 for glass, 1.49 acrylic) and runs sideways
//    through it, so near the frame at an angle you look into the pane's edge - a band that goes green (glass) or
//    clear-blue (acrylic) and darker, exactly where a real thick pane shows its edge. Worked out per pixel from the
//    view angle, the pane's thickness and where the ray leaves the far face.
//  - two surfaces, two reflections: whatever reflects in the glass (at night the lit displays) shows twice, the
//    second image a few millimetres off - the double image every real cockpit windshield gives
//  - Fresnel: reflections grow strongly towards grazing angles (Schlick, F0 0.04)
//  - the A320's windshield heating film (indium tin oxide, deliberately uneven in thickness) adds faint
//    thin-film interference fringes - colour bands in the reflections at some angles, seen on the real aircraft
//  - dirt, smudges, wiper arcs and scratches scatter light: almost invisible until the sun is ahead, then they
//    glow (forward scattering), the glare that washes a real windshield when you fly into the sun
import * as THREE from 'three';

export const GLASS_GLSL = /* glsl */`
float fresnel(float c){ return 0.04 + 0.96 * pow(1.0 - clamp(c, 0.0, 1.0), 5.0); }
// thin film (n 1.9, d in nm) seen at cos c: reflected colour bands, 1 = none
vec3 thinFilm(float d, float c){
  float ct = sqrt(max(0.0, 1.0 - (1.0 - c * c) / (1.9 * 1.9))), opd = 2.0 * 1.9 * d * ct;
  return 0.5 + 0.5 * cos(6.2831853 * opd / vec3(650.0, 532.0, 450.0));
}
`;

const _tex = {};
function dirtTexture() {
  if (_tex.dirt) return _tex.dirt;
  const S = 1024, cv = document.createElement('canvas'); cv.width = cv.height = S; const c = cv.getContext('2d'), R = (a, b) => a + Math.random() * (b - a);
  c.fillStyle = '#000'; c.fillRect(0, 0, S, S);
  // R: haze and smudges (soft), G: scratches and wiper arcs (fine), B: dust specks
  c.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 40; i++) { const x = R(0, S), y = R(0, S), r = R(20, 160), g = c.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, `rgba(${R(30, 80) | 0},0,0,1)`); g.addColorStop(1, 'rgba(0,0,0,1)'); c.fillStyle = g; c.fillRect(x - r, y - r, 2 * r, 2 * r); }
  { const ge = c.createLinearGradient(0, S, 0, S * 0.78); ge.addColorStop(0, 'rgba(90,0,0,1)'); ge.addColorStop(1, 'rgba(0,0,0,1)'); c.fillStyle = ge; c.fillRect(0, S * 0.78, S, S * 0.22); }   // grime along the bottom
  c.lineCap = 'round';
  for (let i = 0; i < 34; i++) { c.strokeStyle = `rgba(0,${R(25, 70) | 0},0,1)`; c.lineWidth = R(1, 2.5); c.beginPath(); const r = R(380, 1000); c.arc(S * 0.5, S * 1.15, r, Math.PI * 1.2, Math.PI * 1.8); c.stroke(); }   // wiper arcs
  for (let i = 0; i < 90; i++) { c.strokeStyle = `rgba(0,${R(60, 160) | 0},0,1)`; c.lineWidth = R(0.4, 1.0); c.beginPath(); const x = R(0, S), y = R(0, S), a = R(0, 6.28), l = R(6, 70); c.moveTo(x, y); c.quadraticCurveTo(x + Math.cos(a + 0.3) * l * 0.5, y + Math.sin(a + 0.3) * l * 0.5, x + Math.cos(a) * l, y + Math.sin(a) * l); c.stroke(); }
  for (let i = 0; i < 900; i++) { c.fillStyle = `rgba(0,0,${R(80, 255) | 0},1)`; const r = R(0.6, 2.0); c.fillRect(R(0, S), R(0, S), r, r); }
  const t = new THREE.CanvasTexture(cv); t.anisotropy = 8; _tex.dirt = t; return t;
}

// the cockpit's shared light on the glass (set each frame from the atmosphere): sun direction in the cockpit frame,
// sun colour, sky and horizon colours, night
export const GLASS_U = {
  gSun: { value: new THREE.Vector3(0, 0.5, -1) }, gSunCol: { value: new THREE.Color(1.6, 1.4, 1.1) },
  gSky: { value: new THREE.Color(0.3, 0.4, 0.6) }, gHz: { value: new THREE.Color(0.6, 0.6, 0.6) }, gNight: { value: 0 },
  gRain: { value: 0 }, gSpeed: { value: 0 }, gTime: { value: 0 }, gWipe: { value: 0 },
};

// windshield: laminated glass ~32 mm (faceply 3 mm + structural plies 8 mm + interlayers); refl = night display map
export function windshieldMaterial(reflMap) {
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, premultipliedAlpha: true,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    uniforms: { ...GLASS_U, dirt: { value: dirtTexture() }, refl: { value: reflMap }, thick: { value: 0.032 }, paneSize: { value: new THREE.Vector2(0.85, 0.62) } },
    vertexShader: /* glsl */`varying vec2 vUv; varying vec3 vP; varying vec3 vN; varying vec3 vV;
      void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vP = w.xyz; vN = normalize(mat3(modelMatrix) * normal); vV = cameraPosition - w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */`uniform sampler2D dirt, refl; uniform vec3 gSun, gSunCol, gSky, gHz; uniform float gNight, thick, gRain, gSpeed, gTime, gWipe; uniform vec2 paneSize;
      varying vec2 vUv; varying vec3 vP; varying vec3 vN; varying vec3 vV;
      ${GLASS_GLSL}
      void main(){
        vec3 v = normalize(vV), n = normalize(vN); if (dot(n, v) < 0.0) n = -n;
        float c = dot(n, v), F = fresnel(c);
        // the pane's frame (u, v directions in space) from the screen-space derivatives
        vec3 dpx = dFdx(vP), dpy = dFdy(vP); vec2 dux = dFdx(vUv), duy = dFdy(vUv);
        vec3 T = normalize(dpx * duy.y - dpy * dux.y), B = normalize(dpy * dux.x - dpx * duy.x);
        // refraction through the thickness: where the view ray leaves the outer face, in pane coordinates
        vec3 r = refract(-v, n, 1.0 / 1.52); float rn = max(abs(dot(r, n)), 0.05);
        vec2 slide = vec2(dot(r, T), dot(r, B)) / rn * thick / paneSize;
        vec2 ex = vUv + slide;
        float inside = smoothstep(0.0, 0.004, ex.x) * smoothstep(0.0, 0.004, ex.y) * smoothstep(0.0, 0.004, 1.0 - ex.x) * smoothstep(0.0, 0.004, 1.0 - ex.y);
        // looking into the edge: the glass's own green, darker (light runs the long way through it)
        vec3 edgeCol = vec3(0.16, 0.26, 0.22) * (gHz * 0.6 + gSky * 0.4) * (1.0 - gNight * 0.9);
        float edgeA = (1.0 - inside) * 0.75;
        // tint of the laminate, stronger at an angle (longer path)
        float path = thick / rn, absorb = 1.0 - exp(-path * 2.2);
        // reflections: inside the cockpit there's little to reflect by day (dark glareshield, panel); at night the
        // displays and panel lights - twice, the second image off by the thickness
        vec3 rc = vec3(0.012, 0.013, 0.015) * (gSky + gHz) * (1.0 - gNight);
        vec2 ghost = slide * 0.9;
        vec3 dr = texture2D(refl, vUv).rgb * 0.75 + texture2D(refl, vUv + ghost).rgb * 0.45;
        rc += dr * gNight;
        // the heating film's colour bands in what reflects (film thickness varies across the pane on purpose)
        float d = 180.0 + 140.0 * (vUv.x * 0.7 + vUv.y * 0.3) + 25.0 * sin(vUv.x * 9.0 + vUv.y * 5.0);
        rc *= mix(vec3(1.0), thinFilm(d, c) * 1.6, 0.35);
        // dirt and scratches: dull in shade, glowing when the sun is ahead through them (forward scattering)
        vec3 dt = texture2D(dirt, vUv).rgb;
        float sunAhead = pow(max(dot(-v, gSun), 0.0), 6.0), sunSide = max(dot(-v, gSun), 0.0);
        float sc = dt.r * 0.35 + dt.g * 0.6 + dt.b * 0.5;
        vec3 scat = sc * (gSunCol * (0.035 * sunSide + 0.8 * sunAhead) * (1.0 - gNight) + (gSky + gHz) * 0.018);
        vec3 col = rc * F * 4.0 + scat + edgeCol * edgeA;
        float a = clamp(absorb * 0.12 + F * 0.25 + sc * 0.04 + edgeA, 0.0, 1.0);
        // rain on the glass: beads of water, each a tiny lens showing the world upside down (sky at its bottom,
        // ground at its top) with a glint; parked they sit and slowly run down, with speed they're blown back and up
        if (gRain > 0.01) {
          float run = clamp(gSpeed / 40.0, 0.0, 1.0);
          for (int L = 0; L < 2; L++) {
            float sz = L == 0 ? 34.0 : 70.0;
            vec2 q = vUv * vec2(paneSize.x / paneSize.y, 1.0) * sz;
            q.y += gTime * mix(-0.15, 9.0, run) * (L == 0 ? 1.0 : 0.6);   // down when parked, up and back when moving
            vec2 ci = floor(q), cf = fract(q) - 0.5;
            float h1 = fract(sin(dot(ci, vec2(12.9898, 78.233)) + float(L) * 3.1) * 43758.5453);
            if (h1 < gRain * (L == 0 ? 0.55 : 0.8)) {
              vec2 o = (vec2(fract(h1 * 13.7), fract(h1 * 71.3)) - 0.5) * 0.5; float rad = 0.12 + 0.2 * fract(h1 * 5.3);
              vec2 dq = (cf - o) * vec2(1.0, mix(1.0, 0.55, run)); float dd = length(dq) / rad;
              float drop = 1.0 - smoothstep(0.82, 1.0, dd);
              // wiped clean where the blade just passed
              drop *= 1.0 - gWipe;
              vec3 inside = mix(gSky * 1.3 + gHz * 0.5, gHz * 0.35, smoothstep(-1.0, 1.0, dq.y / rad)) * (1.0 - gNight * 0.85) + vec3(0.02) * gNight;
              float rim = smoothstep(0.6, 0.95, dd) * drop, glint = smoothstep(0.35, 0.0, length(dq / rad - vec2(-0.3, 0.35)));
              col += (inside * 0.9 + gSunCol * glint * 0.6 * (1.0 - gNight) + vec3(0.3) * glint * gNight) * drop - inside * rim * 0.4;
              a = max(a, drop * (0.55 + 0.3 * rim));
              // the wet trail a running drop leaves behind it
              if (run > 0.2) { float tr = smoothstep(rad * 0.6, 0.0, abs(cf.x - o.x)) * step(cf.y, o.y) * 0.25 * run; col += inside * tr * 0.3; a = max(a, tr * 0.3); }
            }
          }
          a = max(a, 0.06 * gRain);   // the whole pane filmed with water
        }
        gl_FragColor = vec4(col, a);
      }`,
  });
  return m;
}

// display cover glass: wiped, but never perfectly - smears from cleaning cloths, a thumb print or two near the edges
// where the bezel buttons are, dust; only visible as a faint haze where daylight glances off it
function smudgeTexture() {
  if (_tex.smudge) return _tex.smudge;
  const S = 256, cv = document.createElement('canvas'); cv.width = cv.height = S; const c = cv.getContext('2d'), R = (a, b) => a + Math.random() * (b - a);
  c.fillStyle = '#000'; c.fillRect(0, 0, S, S); c.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 6; i++) { c.strokeStyle = `rgba(255,255,255,${R(0.08, 0.18)})`; c.lineWidth = R(10, 26); c.lineCap = 'round'; c.beginPath(); const x = R(0, S), y = R(0, S); c.moveTo(x, y); c.bezierCurveTo(x + R(-80, 80), y + R(-40, 40), x + R(-80, 80), y + R(-40, 40), x + R(-120, 120), y + R(-60, 60)); c.stroke(); }
  for (let f = 0; f < 3; f++) {   // finger prints: rings of ridges in a soft oval
    const x = R(0.05, 0.95) * S, y = (Math.random() < 0.5 ? R(0.05, 0.2) : R(0.8, 0.95)) * S, a = R(0, 3);
    c.save(); c.translate(x, y); c.rotate(a); c.scale(1, 1.35);
    for (let r = 2; r < 16; r += 1.6) { c.strokeStyle = `rgba(255,255,255,${0.22 * (1 - r / 16)})`; c.lineWidth = 0.8; c.beginPath(); c.arc(R(-0.6, 0.6), R(-0.6, 0.6), r, R(0, 1), R(4.5, 6.2)); c.stroke(); }
    c.restore();
  }
  for (let i = 0; i < 200; i++) { c.fillStyle = `rgba(255,255,255,${R(0.1, 0.4)})`; c.fillRect(R(0, S), R(0, S), 1, 1); }
  const t = new THREE.CanvasTexture(cv); _tex.smudge = t; return t;
}
export function displayCoverMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, premultipliedAlpha: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    uniforms: { ...GLASS_U, smudge: { value: smudgeTexture() } },
    vertexShader: 'varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vN = normalize(mat3(modelMatrix) * normal); vV = cameraPosition - w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `uniform sampler2D smudge; uniform vec3 gSky, gHz, gSunCol; uniform float gNight; varying vec2 vUv; varying vec3 vN; varying vec3 vV;
      ${GLASS_GLSL}
      void main(){ vec3 v = normalize(vV); float F = fresnel(abs(dot(normalize(vN), v)));
        float sm = texture2D(smudge, vUv).r; vec3 day = (gSky * 1.2 + gHz * 0.6) * (1.0 - gNight * 0.95);
        vec3 col = day * (F * 0.6 + sm * (0.05 + 0.6 * F)) + vec3(0.002) * sm;
        gl_FragColor = vec4(col, clamp(sm * 0.04 + F * 0.15, 0.0, 0.3)); }`,
  });
}
