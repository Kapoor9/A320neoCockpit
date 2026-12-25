// Everything around the pavement: the ground (airport grass, Delhi's built-up land, parks), the sky with haze and a
// night sky, Terminal 3 (processor, pier, jet bridges), Terminal 1, the control tower, hangars, cargo and fuel farm,
// the city (thousands of buildings with windows lit at night), Aerocity's towers, trees, roads with lane markings,
// the perimeter fence, airfield signs and parked aircraft. Instanced and merged so the whole lot is a few dozen draws.
import { NL, NL_GLSL } from './nightLights.js';
import * as THREE from 'three';
import { buildTerminals } from './terminals.js';
import { BOUNDARY, ROADS, BUILDINGS, STANDS, T3, NET, RUNWAYS, OWN_STAND } from './airport.js';
import { worldMaterial, U } from './shade.js';
import { ATMO_GLSL } from './atmosphere.js';
import { AF, AF_GLSL, airfieldMask } from './airfieldMask.js';
import { SHORT } from './pavement.js';
import { LIVERIES } from './models.js';
import { Fleet } from './fleet.js';

let seed = 12345; const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
const rr = (a, b) => a + rnd() * (b - a);
const inPoly = (p, poly) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
const segDist = (p, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)); return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t); };
const nearRoad = (p, m) => ROADS.some((r) => { for (let i = 0; i < r.pts.length - 1; i++) if (segDist(p, r.pts[i], r.pts[i + 1]) < r.w / 2 + m) return true; if (r.loop && segDist(p, r.pts[r.pts.length - 1], r.pts[0]) < r.w / 2 + m) return true; return false; });
const EXT = 13000;   // scenery radius (m)

// ------------------------------------------------------------------ sky
export function buildSky() {
  const m = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, uniforms: { ...U, ...NL },
    vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); vec4 p = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * p; gl_Position.z = gl_Position.w * 0.99999; }',
    fragmentShader: /* glsl */`uniform vec3 sunDir, fogCol, camPos, sunCol, skyCol, gndCol, sunDisc; uniform float night, time, volClouds, rain, fogDen; varying vec3 vD;
      ${NL_GLSL}
      ${ATMO_GLSL}
      float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float n21(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
      float fbm(vec2 p){ float a = 0.5, s = 0.0; for (int k = 0; k < 5; k++) { s += a * n21(p); p = p * 2.03 + 17.1; a *= 0.5; } return s; }
      float h(vec3 p){ return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
      void main(){ vec3 d = normalize(vD); float y = d.y;
        // the physical sky (atmosphere.js): the sky table in this direction; below the horizon, the haze in front of
        // the ground plus the ground itself seen through it
        vec3 c = skyRad(d), hz = fogCol;
        if (y < 0.0) c += texture2D(trTex, skyUV(d)).rgb * gndCol;
        // the sun: its disc (limb-darkened, reddened by the air it shines through) and a tight bright aureole
        float sd = max(dot(d, sunDir), 0.0), ang = acos(min(sd, 1.0)); vec3 sunC = sunDisc * (1.0 - ovc);
        float sdisc = 1.0 - smoothstep(0.0040, 0.0050, ang), mu = sqrt(max(0.0, 1.0 - pow(ang / 0.0047, 2.0)));
        c += sunC * sdisc * 70.0 * (1.0 - 0.6 * (1.0 - mu)) * step(-0.01, y);
        c += sunC * (pow(sd, 900.0) * 1.6 + pow(sd, 90.0) * 0.12) * step(-0.01, y);
        // clouds: scattered fair-weather cumulus at 1.8 km and a thin high veil, lit from the sun's side
        if (y > 0.015) {
          vec2 q = camPos.xz + d.xz * ((1800.0 - camPos.y) / y); vec2 w = q / 2200.0 + vec2(time * 0.0015, 0.0);
          float cov = fbm(w) * 0.7 + fbm(w * 3.1 + 7.0) * 0.3; float cl = smoothstep(0.55, 0.78, cov) * smoothstep(0.015, 0.12, y) * (1.0 - volClouds);   // (the 3D clouds replace these)
          float lit = 0.75 + 0.35 * fbm(w * 3.1 + sunDir.xz * 0.4);
          vec3 cc = (sunCol * max(sunDir.y, 0.0) * mix(0.55, 1.0, lit) * 0.8 + skyCol * 1.1) * (1.0 + 0.6 * pow(sd, 6.0));
          cc = mix(cc, ovcCol * (0.80 + 0.30 * lit), ovc);
          c = mix(c, mix(cc, hz, smoothstep(0.25, 0.015, y) * 0.75), cl * 0.92);
          vec2 q2 = camPos.xz + d.xz * ((9000.0 - camPos.y) / y); float ci = smoothstep(0.5, 0.85, fbm(q2 / vec2(9000.0, 2500.0))) * smoothstep(0.03, 0.3, y);
          c = mix(c, sunCol * max(sunDir.y, 0.05) * 0.7 + skyCol, ci * 0.35 * (1.0 - ovc));
          // ice crystals in the cirrus: the 22-degree halo round the sun (reddish inside, fading out to white-blue) and
          // the two sun dogs beside it at the sun's height - only where the veil is, only with the sun up
          if (sunDir.y > -0.02 && ci > 0.0) {
            float a = acos(clamp(dot(d, sunDir), -1.0, 1.0)), x = (a - 0.3840) / 0.010;
            vec3 halo = vec3(1.0, 0.55, 0.35) * exp(-x * x * 1.2) * step(-1.5, x) + vec3(0.85, 0.9, 1.0) * exp(-max(x, 0.0) * 0.35) * step(0.0, x) * 0.35;
            float de = abs(asin(clamp(d.y, -1.0, 1.0)) - asin(clamp(sunDir.y, -1.0, 1.0)));
            float az = abs(atan(d.z, d.x) - atan(sunDir.z, sunDir.x)); az = min(az, 6.2832 - az);
            float dogAz = 0.384 / max(cos(asin(clamp(sunDir.y, -1.0, 1.0))), 0.3), xd = (az * cos(asin(clamp(d.y, -1.0, 1.0))) - 0.384) / 0.012;
            vec3 dog = mix(vec3(1.0, 0.45, 0.25), vec3(0.9, 0.95, 1.0), smoothstep(-1.0, 2.5, xd)) * exp(-xd * xd * 0.25) * exp(-de * de / 0.0004) * step(-2.0, xd);
            c += sunCol * (halo * 0.05 + dog * 0.22) * ci * (1.0 - night);
          }
        }
        // night sky, built like the real one seen from a city airport or an airliner:
        //  - deep navy, a little lighter towards the horizon (atmosphere.js: twilight()), after more than an hour of evening
        //    blue; the city's own glow is only a thin pale band low on the horizon, and hides the faintest stars there
        //  - airglow: a faint green band ~10 degrees above the horizon (the upper atmosphere's own light)
        //  - stars at their real spread of brightness (a few bright ones, many faint), with their colours (blue-white
        //    to orange), a gentle twinkle near the horizon, dimmed by the thicker air low down
        //  - the Milky Way as a faint, dusty band across the sky, washed out by the city glow
        //  - the Moon: a small sharp disc with its phase and a soft halo
        float yy = max(y, 0.0);
        vec3 nc = vec3(0.0); float dark = 1.0 - smoothstep(-0.265, -0.115, sunDir.y);   // stars: the first few with the sun 7 degrees down, all of them at 15
        float glow = exp(-yy * 9.0) * (1.0 - 0.8 * rain);   // skyglow from the city below, strongest at the horizon
        c += vec3(0.020, 0.017, 0.016) * exp(-yy * 24.0) * (1.0 - 0.8 * rain) * night * exp(-max(camPos.y, 0.0) / 2500.0);
        nc += vec3(0.0010, 0.0028, 0.0020) * dark * exp(-pow((yy - 0.17) / 0.07, 2.0));   // airglow
        float ext = smoothstep(0.0, 0.25, yy);   // atmospheric extinction low down
        // stars: two grids of cells, each may hold one star at a random spot; brightness from a magnitude law
        for (int L = 0; L < 2; L++) {
          float N = L == 0 ? 260.0 : 640.0;
          vec3 q = d * N, cell = floor(q), f = fract(q) - 0.5;
          float r = h(cell + float(L) * 17.0);
          if (r > (L == 0 ? 0.92 : 0.86)) {
            vec3 off = (vec3(h(cell + 1.3), h(cell + 2.7), h(cell + 4.1)) - 0.5) * 0.7;
            float dist = length(f - off);
            float mag = pow(h(cell + 9.0), L == 0 ? 2.2 : 1.2) * 6.0 + (L == 0 ? -1.0 : 2.0);   // brighter few, many faint
            float lum = pow(10.0, -0.4 * mag) * 2.2 * ext * (1.0 - 0.75 * glow) * mix(step(mag, 1.2) * smoothstep(0.0, 0.25, dark) * 0.7, 1.0, dark * dark);
            float tw = 1.0 + 0.35 * (1.0 - smoothstep(0.05, 0.35, yy)) * sin(time * (9.0 + 9.0 * h(cell + 5.0)) + 40.0 * h(cell));
            float k = h(cell + 6.0); vec3 sc = k < 0.15 ? vec3(0.7, 0.8, 1.0) : k < 0.7 ? vec3(1.0, 0.98, 0.95) : k < 0.9 ? vec3(1.0, 0.9, 0.72) : vec3(1.0, 0.72, 0.5);
            float core = exp(-dist * dist * (L == 0 ? 60.0 : 140.0));
            nc += sc * lum * tw * core;
          }
        }
        // the Milky Way
        vec3 mwN = normalize(vec3(0.35, 0.55, 0.76)); float b = dot(d, mwN);
        float band = exp(-b * b / 0.018) * (0.55 + 0.45 * fbm(d.xz * 9.0 + d.y * 4.0)) * (1.0 - 0.8 * smoothstep(0.6, 0.85, fbm(d.xy * 14.0 + 3.0)));
        nc += vec3(0.010, 0.011, 0.016) * dark * band * ext * (1.0 - 0.8 * glow);
        // the Moon (a waxing gibbous) and its halo
        vec3 mDir = normalize(vec3(-0.42, 0.38, -0.82)); float md = acos(clamp(dot(d, mDir), -1.0, 1.0));
        vec3 mU = normalize(cross(mDir, vec3(0.0, 1.0, 0.0))); float mx = dot(d - mDir, mU) / 0.0048;
        float disc = 1.0 - smoothstep(0.0042, 0.0048, md), phase = smoothstep(-0.55, -0.35, mx);
        nc += vec3(0.95, 0.93, 0.86) * disc * mix(0.035, 1.6, phase) + vec3(0.06, 0.065, 0.08) * exp(-md * 22.0) + vec3(0.02, 0.022, 0.03) * exp(-md * 4.0);
        c += nc * night * exp(-fogE * 0.4);   // no stars through fog
        // the ground is drawn to 40 km; past that a line of sight that meets the Earth shows the lights it falls on there
        float eH = max(camPos.y, 2.0), eR = 6371000.0, eB = (eR + eH) * min(y, -1e-5), eQ = eH * (2.0 * eR + eH), ds = eB * eB - eQ, eT = eQ / (-eB + sqrt(max(ds, 0.0)));
        vec2 eG = camPos.xz + d.xz * eT, gx = dFdx(eG), gy = dFdy(eG); float gpx = max(sqrt(abs(gx.x * gy.y - gx.y * gy.x)), 0.3 * max(length(gx), length(gy)));
        if (night > 0.01 && nlOn > 0.5) {
          vec3 eL = nightFar(eG, gpx);
          c += eL * night * step(0.0, ds) * step(y, 0.0) * (1.0 - nightHaze(eT, camPos.y, fogDen)) * (1.0 - 0.9 * rain) * exp(-fogE * 0.4);
        }
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const s = new THREE.Mesh(new THREE.SphereGeometry(30000, 32, 16), m); s.frustumCulled = false; s.renderOrder = -10; s.name = 'sky';
  return s;
}

// ------------------------------------------------------------------ ground
export function buildGround() {
  // land use painted once into a texture (12 m per pixel): grass inside the airport, built-up land, parks, fields
  const S = 2048, span = EXT * 2, cv = document.createElement('canvas'); cv.width = cv.height = S; const c = cv.getContext('2d');
  const px = (e, n) => [((e + EXT) / span) * S, ((EXT - n) / span) * S];
  c.fillStyle = 'rgb(112,100,84)'; c.fillRect(0, 0, S, S);
  for (let i = 0; i < 2600; i++) { const [x, y] = px(rr(-EXT, EXT), rr(-EXT, EXT)); c.fillStyle = `rgba(${rr(95, 135) | 0},${rr(88, 118) | 0},${rr(72, 98) | 0},0.5)`; c.fillRect(x, y, rr(3, 14), rr(3, 14)); }
  for (let i = 0; i < 160; i++) { const [x, y] = px(rr(-EXT, EXT), rr(-EXT, EXT)); c.fillStyle = `rgba(${rr(70, 95) | 0},${rr(95, 120) | 0},${rr(50, 70) | 0},0.85)`; c.beginPath(); c.ellipse(x, y, rr(4, 26), rr(4, 22), rr(0, 3), 0, 7); c.fill(); }   // parks
  // the ridge forest to the east (Delhi Ridge) and fields far west
  c.fillStyle = 'rgba(78,96,58,0.8)'; { const [x, y] = px(6500, 1500); c.beginPath(); c.ellipse(x, y, 120, 260, 0.3, 0, 7); c.fill(); }
  c.fillStyle = 'rgba(130,122,82,0.7)'; { const [x, y] = px(-10000, -2000); c.beginPath(); c.ellipse(x, y, 160, 500, 0, 0, 7); c.fill(); }
  c.fillStyle = 'rgb(104,114,70)'; c.beginPath(); BOUNDARY.forEach(([e, n], i) => { const [x, y] = px(e, n); i ? c.lineTo(x, y) : c.moveTo(x, y); }); c.closePath(); c.fill();
  const tex = new THREE.CanvasTexture(cv); tex.anisotropy = 8; tex.colorSpace = THREE.SRGBColorSpace;
  const g = new THREE.PlaneGeometry(EXT * 6, EXT * 6, 1, 1); g.rotateX(-Math.PI / 2); g.translate(0, -0.15, 0);   // just under the pavement: no depth fight
  AF.afMask.value = airfieldMask();
  const R0 = RUNWAYS.reduce((a, b) => (b.len > a.len ? b : a)), md = new THREE.Vector2(R0.u[0], -R0.u[1]);   // the longest runway's direction (x east, z south)
  const m = worldMaterial({ name: 'ground', uniforms: { ...NL, land: { value: tex }, ext: { value: EXT }, mowD: { value: md }, mowN: { value: new THREE.Vector2(-md.y, md.x) }, ...AF }, decl: 'uniform sampler2D land; uniform float ext; uniform float photoOn; uniform vec2 mowD, mowN;' + AF_GLSL + NL_GLSL,
    post: 'if (night > 0.01 && nlOn > 0.5) { vec2 gx = dFdx(vW.xz), gy = dFdy(vW.xz); float en = 1.0 - smoothstep(0.0, 0.05, airfield(vW.xz).g), gpx = max(sqrt(abs(gx.x * gy.y - gx.y * gy.x)), 0.3 * max(length(gx), length(gy))); if (en > 0.0) c += nightFar(vW.xz, gpx) * en * night * (1.0 - nightHaze(distance(vW, camPos), camPos.y, fogDen)) * (1.0 - 0.72 * min(rain, 1.0)); }',
    frag: `vec2 p = vW.xz; if (photoOn > 0.5 && airfield(p).g < 0.03) discard;   // photo scenery outside the fence, ours inside
      vec2 uv = vec2((p.x + ext) / (2.0 * ext), 1.0 - (ext + p.y) / (2.0 * ext));
      vec3 base = texture2D(land, uv).rgb;
      float grass = smoothstep(0.02, 0.06, base.g - base.r);
      float f1 = detailFade(p, 0.12), f2 = detailFade(p, 0.6), f3 = detailFade(p, 2.5);
      float m1 = fbm(p * 0.006), m2 = fbm(p * 0.045), m3 = n21(p * 1.3) * f2, m4 = n21(p * 6.0) * f1, m5 = h21(floor(p * 18.0)) * f1;
      // airport grass: green and dry straw in patches, clumps, mowing stripes along the runways, bare soil here and there
      vec3 gGreen = vec3(0.2, 0.29, 0.1), gDry = vec3(0.46, 0.42, 0.24), soil = vec3(0.4, 0.34, 0.25);
      vec3 gc = mix(gGreen, gDry, smoothstep(0.3, 0.72, m1 * 0.55 + m2 * 0.3 + fbm(p * 0.0021 + 2.0) * 0.25));
      gc *= 0.82 + 0.3 * fbm(p * 0.013 + 9.0);   // big soft patches: wetter, lusher hollows and thin dry rises
      float m6 = fbm(p * 0.25) * detailFade(p, 3.0);
      gc *= 0.74 + 0.22 * m3 + 0.16 * m4 + 0.1 * m5 + 0.14 * m6;
      gc = mix(gc, gc * vec3(1.12, 1.05, 0.8), smoothstep(0.55, 0.75, fbm(p * 0.11 + 4.0)) * 0.6);   // sun-bleached tufts
      // mower stripes along the main runway, ~5 m wide: the blades lie one way then the other, so a stripe is light
      // seen with the grain and dark against it - which one swaps as you look from the other side
      { float sd = fract(dot(p, mowN) / 10.0); float sgn = sd < 0.5 ? 1.0 : -1.0; vec3 vd = normalize(camPos - vW);
        float grain = dot(normalize(vec2(vd.x, vd.z) + 1e-4), mowD) * sgn;
        float edgeS = smoothstep(0.0, 0.04, sd) * smoothstep(0.5, 0.46, abs(sd - 0.5) + 0.0);
        gc *= 1.0 + 0.2 * grain * detailFade(p, 1.2) * (0.7 + 0.3 * m3); }
      gc = mix(gc, soil * (0.85 + 0.25 * m4), smoothstep(0.68, 0.82, fbm(p * 0.018 + 11.0)) * 0.75);
      // the city's ground: dusty earth, compacted, with litter-grey patches
      vec3 city = base * (0.78 + 0.3 * (m2 * 0.6 + fbm(p * 0.3) * 0.4)) * (0.9 + 0.14 * m4);
      alb = mix(city, gc, grass); rough = 0.96;
      nrm = normalize(vec3((m4 - 0.5) * 0.35 * f1, 1.0, (n21(p * 6.0 + 3.1) - 0.5) * 0.35 * f1));` });
  const mesh = new THREE.Mesh(g, m); mesh.name = 'ground'; mesh.renderOrder = -5;
  mesh.userData.turn = () => { const R1 = RUNWAYS.reduce((a, b) => (b.len > a.len ? b : a)); md.set(R1.u[0], -R1.u[1]); m.uniforms.mowN.value.set(-md.y, md.x); };   // mown along the longest runway of the airport you come to
  return mesh;
}

// ------------------------------------------------------------------ roads
export function buildRoads() {
  const pos = [], at = [], idx = [];
  for (const r of ROADS) {
    const pts = r.loop ? [...r.pts, r.pts[0]] : r.pts;
    const dense = []; for (let i = 0; i < pts.length - 1; i++) { const a = pts[i], b = pts[i + 1], n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 40); for (let k = 0; k < n; k++) dense.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]); }
    dense.push(pts[pts.length - 1]);
    let along = 0; const base = pos.length / 3;
    dense.forEach((p, i) => {
      const a = dense[Math.max(0, i - 1)], b = dense[Math.min(dense.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / l, ny = (b[0] - a[0]) / l;
      if (i) along += Math.hypot(p[0] - dense[i - 1][0], p[1] - dense[i - 1][1]);
      for (const sd of [-1, 1]) { pos.push(p[0] + nx * sd * r.w / 2, 0.03, -(p[1] + ny * sd * r.w / 2)); at.push(along, sd * r.w / 2, r.lanes); }
      if (i) { const k = base + i * 2; idx.push(k - 2, k, k - 1, k - 1, k, k + 1); }
    });
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('ra', new THREE.Float32BufferAttribute(at, 3)); g.setIndex(idx);
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(pos.length).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  const m = worldMaterial({ name: 'roads', attributes: 'attribute vec3 ra;', varyings: 'varying vec3 vRa;', vert: 'vRa = ra;', polygonOffset: 2,
    frag: `float al = vRa.x, ac = vRa.y, lanes = vRa.z; float hw = 0.0;
      vec3 col = vec3(0.23, 0.23, 0.235) * (0.85 + 0.25 * fbm(vW.xz * 0.3));
      float divided = step(3.5, lanes); float med = divided * 1.2;
      float aac = abs(ac); float W = 3.5; float paint = 0.0;
      // median (kerb) on divided roads, edge lines, dashed lane lines
      vec3 kerb = vec3(0.62, 0.6, 0.55);
      col = mix(col, kerb, divided * band(aac, 0.0, med));
      paint += band(aac, med + 0.1, med + 0.25) * divided;
      float lanesSide = max(1.0, lanes * 0.5); float edge = med + lanesSide * W;
      paint += band(aac, edge - 0.3, edge - 0.15);
      for (int i = 1; i < 4; i++) { float x = med + float(i) * W; if (float(i) < lanesSide) paint += band(aac, x - 0.08, x + 0.08) * band(mod(al, 12.0), 0.0, 4.0); }
      if (lanes < 3.5) paint += band(aac, 0.0, 0.1) * band(mod(al, 12.0), 0.0, 5.0);
      col = mix(col, vec3(0.85), clamp(paint, 0.0, 1.0) * 0.85);
      alb = col;` });
  return new THREE.Mesh(g, m);
}

// ------------------------------------------------------------------ buildings
const FACADE = /* glsl */`
  // windows on walls (floors 3.3 m, bays 3 m), plain roofs; per-building colour; lit windows at night
  float up = abs(nrm.y);
  vec3 base = vCol;
  if (up < 0.5) {
    float u = abs(nrm.x) > 0.5 ? vW.z : vW.x;
    vec2 cell = vec2(u / 3.0, (vW.y - 0.6) / 3.3); vec2 f = fract(cell);
    float win = band(f.x, 0.18, 0.82) * band(f.y, 0.3, 0.85) * step(1.2, vW.y) * step(vW.y, vH - 1.0);
    // glazing mirrors the real sky (physical sky table), more so at a slant (Fresnel), over a dark interior
    vec3 gv = normalize(camPos - vW), grv = reflect(-gv, nrm); float gnv = max(dot(nrm, gv), 0.0);
    vec3 glass = vec3(0.035, 0.045, 0.055), gref = (grv.y > 0.0 ? skyRad(grv) : gndCol) * (0.1 + 0.55 * pow(1.0 - gnv, 3.0)) * (1.0 - night * 0.9);
    if (vGlz > 1.5) {   // terminal curtain wall: tall glass panes, thin mullions, a solid band at each floor
      vec2 cw = vec2(u / 1.6, (vW.y - 0.5) / 4.5); vec2 cf = fract(cw);
      float pane = band(cf.x, 0.04, 0.96) * band(cf.y, 0.08, 0.97) * step(0.8, vW.y) * step(vW.y, vH - 1.4);
      float fres = 0.3 + 0.5 * smoothstep(0.0, 14.0, vW.y);
      base = mix(base, vec3(0.03, 0.04, 0.05), pane); rough = mix(0.8, 0.08, pane);
      gref *= fres * 1.6 * (0.9 + 0.2 * n21(vec2(u * 0.05, vW.y * 0.1)));   // each pane a slightly different mirror
      win = pane * 0.7;
    } else base = mix(base, glass, win * vGlz);
    vec3 glassRefl = gref * (vGlz > 1.5 ? win / 0.7 : win * vGlz);
    float lit = step(vGlz > 1.5 ? 0.35 : 0.62, h21(floor(cell) + vSeed * 13.1)) * win;
    emis = vec3(1.0, 0.8, 0.5) * lit * night * (vGlz > 1.5 ? 0.9 : 0.7) + glassRefl;
    ao = 0.8 + 0.2 * smoothstep(0.0, 6.0, vW.y);
  } else { base = mix(base * 0.7, vec3(0.5, 0.48, 0.45), 0.5) * (0.8 + 0.2 * n21(vW.xz * 0.7)) * (0.92 + 0.08 * h21(floor(vW.xz / 4.0))); rough = 0.95; }
  alb = base;`;
function boxes(list, glazing = 1) {   // list of [e, n, w, d, h, rot, color]
  const g = new THREE.BoxGeometry(1, 1, 1); g.translate(0, 0.5, 0);
  const m = worldMaterial({ name: 'buildings', attributes: 'attribute float aH; attribute float aSeed; attribute float aGlz;', varyings: 'varying vec3 vCol; varying float vH; varying float vSeed; varying float vGlz;',
    vert: `vH = aH; vSeed = aSeed; vGlz = aGlz;
      #ifdef USE_INSTANCING_COLOR
        vCol = instanceColor;
      #else
        vCol = vec3(0.6);
      #endif`, frag: FACADE });
  const mesh = new THREE.InstancedMesh(g, m, list.length); const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), col = new THREE.Color();
  const H = new Float32Array(list.length), Sd = new Float32Array(list.length), Gz = new Float32Array(list.length);
  list.forEach(([e, n, w, d, h, rot, c], i) => {
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rot || 0); m4.compose(new THREE.Vector3(e, 0, -n), q, new THREE.Vector3(w, h, d)); mesh.setMatrixAt(i, m4);
    mesh.setColorAt(i, col.setRGB(...c)); H[i] = h; Sd[i] = rnd() * 100; Gz[i] = Array.isArray(glazing) ? glazing[i] : glazing;
  });
  g.setAttribute('aH', new THREE.InstancedBufferAttribute(H, 1)); g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(Sd, 1)); g.setAttribute('aGlz', new THREE.InstancedBufferAttribute(Gz, 1));
  mesh.frustumCulled = false; return mesh;
}

export function buildBuildings() {
  const grp = new THREE.Group(); grp.name = 'buildings';
  if (!BUILDINGS) { buildTerminals(grp); return grp; }   // JFK, Changi: terminals.js (with the photo scenery on: Google's own)
  const L = [];
  const B = BUILDINGS;
  // Terminal 3: processor, connector, pier (glazed), and the multi-storey car park in front
  L.push([B.T3.c[0], B.T3.c[1], B.T3.w, B.T3.d, B.T3.h, 0, [0.72, 0.74, 0.76]]);
  L.push([-938, 257, 90, 254, 20, 0, [0.7, 0.72, 0.74]]);
  L.push([(T3.pierE[0] + T3.pierE[1]) / 2, 410, T3.pierE[1] - T3.pierE[0] + 40, 52, 14, 0, [0.42, 0.44, 0.47]]);
  L.push([-938, -330, 300, 110, 14, 0, [0.56, 0.55, 0.52]]);
  // Terminal 1, the control tower base, cargo and hangars, the fire station, the old Palam buildings north
  L.push([B.T1.c[0], B.T1.c[1], B.T1.w, B.T1.d, B.T1.h, 0, [0.74, 0.72, 0.68]]);
  L.push([B.tower.c[0], B.tower.c[1], 40, 30, 10, 0, [0.7, 0.7, 0.68]]);
  for (const [e, n, w, d] of B.cargo) L.push([e, n, w, d, 16, 0, [0.62, 0.62, 0.6]]);
  L.push([300, 1500, 60, 30, 9, 0, [0.7, 0.36, 0.3]]);
  for (let i = 0; i < 14; i++) L.push([rr(-1500, 1800), rr(2050, 2180), rr(30, 70), rr(20, 40), rr(6, 12), 0, [0.66, 0.63, 0.56]]);
  const special = new THREE.Group(); grp.add(boxes(L, 0.85));

  // hangars: arched roofs over boxes
  const hm = worldMaterial({ name: 'hangar', frag: 'alb = vec3(0.7, 0.72, 0.74) * (0.9 + 0.1 * n21(vW.xz * 0.3)); ao = 0.85 + 0.15 * smoothstep(0.0, 10.0, vW.y);' });
  for (const [e, n, w, d] of B.hangars) {
    const roof = new THREE.Mesh(new THREE.CylinderGeometry(d / 2, d / 2, w, 20, 1, true, 0, Math.PI), hm);
    roof.rotation.z = Math.PI / 2; roof.scale.set(1, 1, 0.45); roof.position.set(e, 12, -n); special.add(roof);
    const wall = new THREE.Mesh(new THREE.BoxGeometry(w, 12, d), hm); wall.position.set(e, 6, -n); special.add(wall);
  }
  // control tower: shaft, flared cab with dark glass, roof and mast (obstacle light on top: lights.js)
  { const tm = worldMaterial({ name: 'tower', frag: 'alb = vec3(0.78, 0.77, 0.74); if (vW.y > 88.0 && vW.y < 96.0) { alb = vec3(0.08, 0.1, 0.12) + skyCol * 0.25 * max(nrm.z, 0.0); emis = vec3(0.4, 0.5, 0.45) * night; }' });
    const [e, n] = B.tower.c, H = B.tower.h;
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(5, 7, H - 14, 16), tm); shaft.position.set(e, (H - 14) / 2, -n); special.add(shaft);
    const cab = new THREE.Mesh(new THREE.CylinderGeometry(13, 9, 10, 20), tm); cab.position.set(e, H - 9, -n); special.add(cab);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(9, 13, 3, 20), tm); cap.position.set(e, H - 2.5, -n); special.add(cap);
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.6, 12, 6), tm); mast.position.set(e, H + 5, -n); special.add(mast); }
  // fuel farm: tanks
  { const fm = worldMaterial({ name: 'tanks', frag: 'alb = vec3(0.86, 0.86, 0.84); ao = 0.85 + 0.15 * smoothstep(0.0, 12.0, vW.y);' });
    for (let i = 0; i < 6; i++) { const t = new THREE.Mesh(new THREE.CylinderGeometry(14, 14, 15, 20), fm); t.position.set(-2800 + (i % 3) * 40, 7.5, -(1300 + Math.floor(i / 3) * 40)); special.add(t); } }
  // jet bridges from the pier and Terminal 1 to each contact stand's front door
  { const jm = worldMaterial({ name: 'jet bridges', frag: 'alb = vec3(0.66, 0.68, 0.7) * (0.9 + 0.1 * n21(vW.xz)); if (abs(nrm.y) < 0.5) { float w = band(fract(vW.y / 2.6), 0.4, 0.75); alb = mix(alb, vec3(0.12, 0.14, 0.16), w * 0.6); }' });
    const ib = STANDS.filter((s) => s.bridge && s.id !== OWN_STAND), geo = new THREE.BoxGeometry(1, 1, 1), mesh = new THREE.InstancedMesh(geo, jm, ib.length * 3), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0); let k = 0;
    for (const s of ib) {
      const south = s.hdg === 180, face = s.term === 'T1' ? 50 : south ? 436 : 384, door = [s.stop[0] + (south ? 2.4 : -2.4), s.stop[1] + (south ? 1.0 : -1.0)];
      const root = [s.stop[0] + (south ? 11 : -11), face + (south ? 2 : -2)];
      const dx = door[0] - root[0], dy = door[1] - root[1], len = Math.hypot(dx, dy), ang = Math.atan2(-dy, dx);
      q.setFromAxisAngle(Y, ang); m4.compose(new THREE.Vector3((root[0] + door[0]) / 2, 3.4, -(root[1] + door[1]) / 2), q, new THREE.Vector3(len, 2.8, 3.0)); mesh.setMatrixAt(k++, m4);
      m4.compose(new THREE.Vector3(root[0], 2.5, -root[1]), q.identity(), new THREE.Vector3(5, 5, 5)); mesh.setMatrixAt(k++, m4);   // rotunda
      m4.compose(new THREE.Vector3(door[0] + (south ? 4 : -4), 1.0, -(door[1])), q.identity(), new THREE.Vector3(0.6, 2.0, 0.6)); mesh.setMatrixAt(k++, m4);   // drive column
    }
    special.add(mesh); }
  grp.add(special);

  // the city: blocks of buildings outside the airport, Aerocity's towers by NH-48
  const city = [];
  const AC = B.aerocity;
  for (let i = 0; i < 26; i++) city.push([AC.c[0] + rr(-AC.w / 2, AC.w / 2), AC.c[1] + rr(-AC.d / 2, AC.d / 2), rr(40, 80), rr(30, 60), rr(35, 85), rr(-0.2, 0.2), [rr(0.45, 0.7), rr(0.5, 0.72), rr(0.55, 0.78)]]);
  const BL = 110;
  for (let e = -EXT; e < EXT; e += BL) for (let n = -EXT; n < EXT; n += BL) {
    const r = Math.hypot(e, n); if (r > EXT) continue;
    const cx = e + BL / 2, cy = n + BL / 2;
    if (inPoly([cx, cy], BOUNDARY.map((p) => [p[0] * 1.08, p[1] * 1.08])) || nearRoad([cx, cy], 60)) continue;
    if (Math.hypot(cx - AC.c[0], cy - AC.c[1]) < 600) continue;
    const dens = 0.55 + 0.4 * Math.sin(e * 0.0007) * Math.cos(n * 0.0009); if (rnd() > dens) continue;
    const dwarka = cx < -4500 && cx > -11000 && cy > -6000 && cy < 3000;
    const k = 1 + (rnd() * 3) | 0;
    for (let j = 0; j < k; j++) {
      const w = rr(14, 40), d = rr(14, 36), h = dwarka ? rr(12, 45) : rr(6, 20) * (rnd() < 0.08 ? 2.2 : 1);
      const pal = [[0.78, 0.7, 0.56], [0.74, 0.66, 0.6], [0.62, 0.42, 0.33], [0.82, 0.78, 0.7], [0.66, 0.64, 0.6], [0.76, 0.6, 0.52], [0.86, 0.82, 0.72], [0.58, 0.56, 0.52]];
      const c0 = pal[(rnd() * pal.length) | 0], k2 = rr(0.82, 1.05);
      city.push([cx + rr(-BL / 2 + w / 2 + 8, BL / 2 - w / 2 - 8), cy + rr(-BL / 2 + d / 2 + 8, BL / 2 - d / 2 - 8), w, d, h, 0, [c0[0] * k2, c0[1] * k2, c0[2] * k2]]);
    }
  }
  { const cm = boxes(city, 1); cm.name = 'city'; grp.add(cm); }
  console.info('city buildings', city.length);
  return grp;
}

// ------------------------------------------------------------------ trees
export function buildTrees() {
  const pts = [];
  const tryAdd = (e, n) => { if (inPoly([e, n], BOUNDARY) || nearRoad([e, n], 4)) return; pts.push([e, n]); };
  // along the roads (both sides), round the airport fence, in the parks and the city
  for (const r of ROADS) for (let i = 0; i < r.pts.length - 1; i++) {
    const a = r.pts[i], b = r.pts[i + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]), nx = -(b[1] - a[1]) / l, ny = (b[0] - a[0]) / l;
    for (let s = 0; s < l; s += rr(9, 16)) for (const sd of [-1, 1]) if (rnd() < 0.75) tryAdd(a[0] + ((b[0] - a[0]) * s) / l + nx * sd * (r.w / 2 + rr(5, 12)), a[1] + ((b[1] - a[1]) * s) / l + ny * sd * (r.w / 2 + rr(5, 12)));
  }
  for (let i = 0; i < BOUNDARY.length; i++) { const a = BOUNDARY[i], b = BOUNDARY[(i + 1) % BOUNDARY.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]); for (let s = 0; s < l; s += rr(10, 22)) { const t = s / l, o = rr(1.06, 1.1); tryAdd((a[0] + (b[0] - a[0]) * t) * o, (a[1] + (b[1] - a[1]) * t) * o); } }
  for (let i = 0; i < 9000; i++) { const r = Math.sqrt(rnd()) * EXT, a = rnd() * 7; tryAdd(Math.cos(a) * r, Math.sin(a) * r); }
  for (let i = 0; i < 1600; i++) { const e = 6500 + rr(-1400, 1400), n = 1500 + rr(-3000, 3000); tryAdd(e, n); }   // the Ridge forest
  const crown = (det) => {   // a crown of three overlapping lobes, roughened
    const parts = [[0, 0, 0, 1], [0.45, -0.15, 0.2, 0.75], [-0.35, -0.1, -0.3, 0.7], [0.05, 0.45, -0.1, 0.6]].map(([x, y, z, r]) => { const g = new THREE.IcosahedronGeometry(r, det); g.translate(x, y, z); return g; });
    const pos = [], nor = []; for (const g of parts) { const ng = g.toNonIndexed(); pos.push(...ng.attributes.position.array); nor.push(...ng.attributes.normal.array); }
    for (let i = 0; i < pos.length; i += 3) { const k = 1 + 0.12 * Math.sin(pos[i] * 9.1 + pos[i + 1] * 7.3 + pos[i + 2] * 5.7); pos[i] *= k; pos[i + 1] *= k; pos[i + 2] *= k; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); return g;
  };
  const canopy = crown(2), canopyFar = crown(0);
  const canopyTiny = new THREE.OctahedronGeometry(1.12, 0); { const p = canopyTiny.attributes.position, n = canopyTiny.attributes.normal; for (let i = 0; i < p.count; i++) { const v = new THREE.Vector3().fromBufferAttribute(p, i).normalize(); n.setXYZ(i, v.x, v.y, v.z); } canopyTiny.deleteAttribute('uv'); }
  const trunk = new THREE.CylinderGeometry(0.12, 0.2, 1, 6); trunk.translate(0, 0.5, 0);
  const cm = worldMaterial({ name: 'tree crowns', varyings: 'varying vec3 vC;', vert: `
      #ifdef USE_INSTANCING_COLOR
        vC = instanceColor;
      #else
        vC = vec3(0.2, 0.3, 0.15);
      #endif`, frag: `float leaf = n21(vW.xz * 4.0 + vW.y * 3.0) * 0.6 + n21(vW.xy * 9.0) * 0.4;
      alb = vC * (0.6 + 0.6 * leaf); ao = 0.45 + 0.55 * clamp(nrm.y * 0.5 + 0.5, 0.0, 1.0); rough = 0.9;
      emis = vC * 0.25 * pow(max(dot(normalize(camPos - vW), -sunDir), 0.0), 3.0) * sunCol * (1.0 - night);` });
  const tm = worldMaterial({ name: 'tree trunks', frag: 'alb = vec3(0.3, 0.24, 0.18);' });
  // PERFORMANCE: 11,000+ trees at 720 triangles each (8 million) were all drawn every frame, in every pass, wherever you
  // looked - the graphics card fell behind and the picture froze for 50-150 ms every second (take-off roll stutter).
  // Now in 1.2 km squares: squares out of view are skipped, and beyond ~900 m a square uses a 60-triangle crown, no trunks.
  const CELL = 1200, cells = new Map(), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), col = new THREE.Color();
  pts.forEach((p) => { const k = Math.floor(p[0] / CELL) + ',' + Math.floor(p[1] / CELL); (cells.get(k) || cells.set(k, []).get(k)).push(p); });
  const g = new THREE.Group();
  for (const list of cells.values()) {
    const ce = list.reduce((s, p) => s + p[0], 0) / list.length, cn = list.reduce((s, p) => s + p[1], 0) / list.length, N = list.length;
    const C = new THREE.InstancedMesh(canopy, cm, N), T = new THREE.InstancedMesh(trunk, tm, N), F = new THREE.InstancedMesh(canopyFar, cm, N), Y = new THREE.InstancedMesh(canopyTiny, cm, N);
    list.forEach(([e, n], i) => {
      const h = rr(5, 13), r = h * rr(0.28, 0.42);
      m4.compose(new THREE.Vector3(e - ce, h - r * 0.7, -(n - cn)), q, new THREE.Vector3(r * rr(0.9, 1.2), r * rr(0.8, 1.05), r * rr(0.9, 1.2))); C.setMatrixAt(i, m4); F.setMatrixAt(i, m4);
      m4.compose(new THREE.Vector3(e - ce, 0, -(n - cn)), q, new THREE.Vector3(r * 0.9, h - r, r * 0.9)); T.setMatrixAt(i, m4);
      col.setRGB(rr(0.17, 0.3), rr(0.26, 0.36), rr(0.11, 0.18)); C.setColorAt(i, col); F.setColorAt(i, col);
    });
    Y.instanceMatrix = F.instanceMatrix; Y.instanceColor = F.instanceColor;   // beyond ~3.5 km a tree is a pixel or two: 8 triangles
    for (const M of [C, T, F, Y]) M.computeBoundingSphere();
    const near = new THREE.Group(); near.add(C, T);
    const lod = new THREE.LOD(); lod.position.set(ce, 0, -cn); lod.addLevel(near, 0); lod.addLevel(F, 900 + CELL * 0.7); lod.addLevel(Y, 3500); g.add(lod);
  }
  console.info('trees', pts.length, 'in', cells.size, 'squares'); return g;
}

// ------------------------------------------------------------------ perimeter fence
export function buildFence() {
  const pos = [], uv = [], idx = []; let along = 0;
  const pts = [...BOUNDARY, BOUNDARY[0]];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]), k = pos.length / 3;
    pos.push(a[0], 0, -a[1], b[0], 0, -b[1], b[0], 3.2, -b[1], a[0], 3.2, -a[1]); uv.push(along, 0, along + l, 0, along + l, 3.2, along, 3.2); idx.push(k, k + 1, k + 2, k, k + 2, k + 3); along += l;
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  const m = worldMaterial({ name: 'fence', side: THREE.DoubleSide, varyings: 'varying vec2 vUv;', vert: 'vUv = uv;',
    frag: `vec2 q = vUv; float post = band(fract(q.x / 3.0), 0.0, 0.03); float wire = max(band(fract((q.x + q.y) / 0.25), 0.0, 0.12), band(fract((q.x - q.y) / 0.25), 0.0, 0.12));
      float top = band(q.y, 2.9, 3.2); float a = max(max(post, top), wire * 0.55); if (a < 0.3) discard; alb = vec3(0.55, 0.56, 0.56);` });
  return new THREE.Mesh(g, m);
}

// ------------------------------------------------------------------ signs: holding points (red, runway designators) and location signs
export function buildSigns() {
  const signs = [];
  for (const h of NET.holds) {
    const r = RUNWAYS.find((x) => x.id === h.runway), t = [-h.dir[1], h.dir[0]];
    // which runway end is to the left/right of a pilot facing the runway from this hold
    const face = [-h.dir[0], -h.dir[1]], leftEnd = (face[0] * -r.u[1] + face[1] * r.u[0]) > 0 ? r.le : r.he;   // runway direction to the pilot's left
    const txt = leftEnd === r.le ? `${r.he}-${r.le}` : `${r.le}-${r.he}`;
    const p = [h.p[0] + t[0] * 15 + h.dir[0] * 1.5, h.p[1] + t[1] * 15 + h.dir[1] * 1.5];
    signs.push({ p, face: h.dir, items: [{ t: txt, kind: 'mand' }, { t: SHORT(h.name), kind: 'loc' }] });
  }
  const atlasRows = []; for (const s of signs) for (const it of s.items) if (!atlasRows.some((r) => r.t === it.t && r.kind === it.kind)) atlasRows.push(it);
  const RW = 512, RH = 64, cv = document.createElement('canvas'); cv.width = RW; cv.height = RH * atlasRows.length; const c = cv.getContext('2d');
  c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = "600 50px 'Barlow Semi Condensed', sans-serif";
  atlasRows.forEach((r, i) => {
    const y = i * RH; const w = Math.min(RW, 40 + r.t.length * 30);
    r.w = w; c.fillStyle = r.kind === 'mand' ? '#b3141a' : '#111'; c.fillRect(0, y, w, RH);
    if (r.kind === 'mand') { c.strokeStyle = '#fff'; c.lineWidth = 4; c.strokeRect(4, y + 4, w - 8, RH - 8); }
    c.fillStyle = r.kind === 'mand' ? '#fff' : '#e6b21e'; c.fillText(r.t, w / 2, y + RH / 2 + 2);
    if (r.kind === 'loc') { c.strokeStyle = '#e6b21e'; c.lineWidth = 3; c.strokeRect(5, y + 5, w - 10, RH - 10); }
  });
  const tex = new THREE.CanvasTexture(cv); tex.anisotropy = 4;
  const pos = [], uv = [], nor = [], idx = [];
  for (const s of signs) {
    let off = 0; const tt = [-s.face[1], s.face[0]];
    const widths = s.items.map((it) => (atlasRows.find((r) => r.t === it.t && r.kind === it.kind).w / RH) * 1.0);
    const total = widths.reduce((a, b) => a + b, 0);
    s.items.forEach((it, j) => {
      const row = atlasRows.findIndex((r) => r.t === it.t && r.kind === it.kind), w = widths[j], v0 = 1 - (row + 1) / atlasRows.length, v1 = 1 - row / atlasRows.length, u1 = atlasRows[row].w / RW;
      const a = [s.p[0] + tt[0] * (off - total / 2), s.p[1] + tt[1] * (off - total / 2)], b = [a[0] + tt[0] * w, a[1] + tt[1] * w];
      for (const side of [1, -1]) {   // front (towards the taxiing pilot) and back
        const k = pos.length / 3, A = side > 0 ? a : b, Bq = side > 0 ? b : a, f = [s.face[0] * side * 0.15, s.face[1] * side * 0.15];
        for (const [P, y, u, v] of [[A, 0.4, side > 0 ? 0 : u1, v0], [Bq, 0.4, side > 0 ? u1 : 0, v0], [Bq, 1.4, side > 0 ? u1 : 0, v1], [A, 1.4, side > 0 ? 0 : u1, v1]]) { pos.push(P[0] + f[0], y, -(P[1] + f[1])); uv.push(u, v); nor.push(s.face[0] * side, 0, -s.face[1] * side); }
        idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
      }
      off += w;
    });
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx);
  const m = worldMaterial({ name: 'signs', side: THREE.DoubleSide, varyings: 'varying vec2 vUv;', vert: 'vUv = uv;', uniforms: { tex: { value: tex } }, decl: 'uniform sampler2D tex;',
    frag: 'vec3 t = texture2D(tex, vUv).rgb; alb = t; emis = t * 0.9 * night;' });
  return new THREE.Mesh(g, m);
}

// ------------------------------------------------------------------ parked aircraft at the stands (not yours)
// how much room two parked aircraft leave each other: closest distance between their bodies and wings, seen from above
const SIZE = { a320: [32.5, 17.9, 18, 2], b737: [35.5, 18, 20.5, 2], a350: [61.9, 32.4, 39, 3], b777: [67.3, 32.4, 41, 3.1] };   // tail z, half span, wing-tip z, body radius
function planLines(s, type) {
  const [tail, half, tz, r] = SIZE[type], a = (s.hdg * Math.PI) / 180, f = [Math.sin(a), Math.cos(a)], at = (x, z) => [s.stop[0] - f[0] * z + f[1] * x, s.stop[1] - f[1] * z - f[0] * x], root = at(0, tz * 0.5);
  return { r, L: [[at(0, -5), at(0, tail)], [root, at(half, tz)], [root, at(-half, tz)]] };
}
function clearance(A, B) {
  const pd = (p, [a, b]) => { const dx = b[0] - a[0], dy = b[1] - a[1], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy))); return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t); };
  const side = (a, b, p) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]); let m = 1e9;
  for (const u of A.L) for (const v of B.L) { if (side(u[0], u[1], v[0]) * side(u[0], u[1], v[1]) < 0 && side(v[0], v[1], u[0]) * side(v[0], v[1], u[1]) < 0) return 0; m = Math.min(m, pd(u[0], v), pd(u[1], v), pd(v[0], u), pd(v[1], u)); }
  return m - 2;
}
export function buildParked(world) {
  // parked aircraft: A320neos and 737 MAXs, and a few A350s and 777s where they fit. A wide-body needs more room than one
  // stand: the stands beside it that it would touch are kept empty (for the moving traffic too).
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1);
  const own = STANDS.find((s) => s.id === OWN_STAND), put = [], closed = new Set(), wanted = Math.max(2, Math.min(8, Math.round(STANDS.length * 0.09))), ownPlan = own && planLines(own, 'a320');
  const near = (s) => (own ? Math.hypot(s.stop[0] - own.stop[0], s.stop[1] - own.stop[1]) : 0);
  // the nearest stands to yours first, so there is a wide-body or two in sight
  let big = 0; for (const s of STANDS.filter((x) => x !== own).sort((a, b) => near(a) - near(b))) {
    if (big >= wanted) break; if (closed.has(s.id)) continue; const type = big % 2 ? 'b777' : 'a350', P = planLines(s, type), back = Math.hypot(s.laneAt[0] - s.stop[0], s.laneAt[1] - s.stop[1]);
    if (back < SIZE[type][0] + 20 || (ownPlan && clearance(P, ownPlan) < 6) || put.some((o) => clearance(P, o.P) < 5)) continue;
    const beside = STANDS.filter((o) => o !== s && o !== own && Math.hypot(o.stop[0] - s.stop[0], o.stop[1] - s.stop[1]) < 130 && clearance(P, planLines(o, 'b737')) < 4); if (beside.length > 2) continue;
    if (put.length && Math.min(...put.map((o) => Math.hypot(o.s.stop[0] - s.stop[0], o.s.stop[1] - s.stop[1]))) < 150 && big > 1) continue;
    put.push({ s, type, P }); beside.forEach((o) => closed.add(o.id)); closed.add(s.id); big++;
  }
  STANDS.forEach((s) => { if (s === own || closed.has(s.id) || rnd() >= 0.62) return; put.push({ s, type: rnd() < 0.5 ? 'a320' : 'b737' }); });
  const list = put.map(({ s, type }) => ({ type, m4: m4.compose(new THREE.Vector3(s.stop[0], 0, -s.stop[1]), q.setFromAxisAngle(Y, (-s.hdg * Math.PI) / 180), one).clone(), col: new THREE.Color(...LIVERIES[(rnd() * LIVERIES.length) | 0]) }));
  const counts = {}; for (const l of list) counts[l.type] = (counts[l.type] || 0) + 1;
  const fleet = new Fleet(world, counts); fleet.setList(list); fleet.group.userData.stands = [...new Set([...put.map((p) => p.s.id), ...closed])]; fleet.group.userData.fleet = fleet; fleet.group.userData.types = Object.fromEntries(put.map((p) => [p.s.id, p.type]));
  console.info('parked', JSON.stringify(counts)); return fleet.group;
}
export { inPoly, rr, rnd };
