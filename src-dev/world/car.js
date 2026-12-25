// The airport's own car: a silver Hyundai Ioniq 5 N you can walk up to and drive (key 0, or E next to it).
// Model: "2024_hyundai_ioniq_5_n" by 007 (sketchfab.com/tangwang920), CC BY 4.0, repainted and repacked
// (tools/model/car). Added here: the amber beacon, the plates, and two working screens - the airport map, heading up
// with the traffic on it, and the speed display.
// From inside, the car is drawn in the close-up pass (world.nearCam, layer 2), so the wheel in front of you and the
// far end of the runway are both sharp; from outside it is part of the world.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { worldMaterial, U } from './shade.js';
import { NET, RUNWAYS, APRONS, STANDS, BUILDINGS, BOUNDARY, OWN_STAND } from './airport.js';
import { POLYS } from './terminals.js';
import { Siren } from '../audio/siren.js';
import { surface, screenTexture, setPicture } from '../cockpit/lcd.js';

const D = Math.PI / 180, L = 2.985, HUB = [0.79, 0.363, 1.483], EYE = [0.375, 1.095, 0.01], ROOF = [0, 1.431, -0.55], STEER_AT = [0.375, 0.841, 0.476], STEER_AX = new THREE.Vector3(0, -0.474, 0.88).normalize();
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), FONT = '"B612", system-ui, sans-serif';
const S = { on: { value: 0 }, bcn: { value: 1 }, brake: { value: 0 }, inside: { value: 0 }, beam: { value: 0 }, camL: { value: new THREE.Vector3() } };

// one shader for the whole car; what a part is made of comes from its material's name
function material(m, group) {
  const n = m.name, map = m.map, nm = m.normalMap, glass = n === 'Window', red = n === 'red_glass', paint = n === 'Paint', inn = group === 'in' || group === 'steer', lamp = n === 'LightA', col = paint ? new THREE.Color(0.60, 0.615, 0.63) : n === 'red_paint' ? new THREE.Color(0.32, 0.01, 0.01) : (m.color || new THREE.Color(1, 1, 1)).clone();
  if (map) { map.anisotropy = 8; } const badge = n === 'BadgeA' || /CalliperBad/.test(n);
  const mat = worldMaterial({
    name: 'car-' + group + '-' + n, varyings: 'varying vec2 vUv; varying float vAo; varying vec3 vP;', attributes: 'attribute vec4 color; uniform mat4 carInv;', vert: 'vUv = uv; vAo = color.r; vP = (carInv * w).xyz;',
    uniforms: { map: { value: map || null }, nmap: { value: nm || null }, col: { value: col }, metal: { value: m.metalness ?? 0 }, rgh: { value: m.roughness ?? 0.6 }, carInv: MAT, onK: S.on, brakeK: S.brake, insideK: S.inside },
    decl: 'uniform sampler2D map, nmap; uniform vec3 col; uniform float metal, rgh, onK, brakeK, insideK;', defines: { SH_OFF: 1.6, NO_OWNLIGHT: 1, ...(map ? { MAP: 1 } : {}), ...(nm ? { NMAP: 1 } : {}) }, side: glass || red || inn ? THREE.DoubleSide : THREE.FrontSide, transparent: glass || red || badge,
    frag: `
      vec4 tx = vec4(1.0);
      #ifdef MAP
        tx = texture2D(map, vUv);
      #endif
      #ifdef NMAP
        { vec3 q0 = dFdx(vW), q1 = dFdy(vW); vec2 s0 = dFdx(vUv), s1 = dFdy(vUv); vec3 a1 = cross(q1, nrm), a0 = cross(nrm, q0), T = a1 * s0.x + a0 * s1.x, B = a1 * s0.y + a0 * s1.y; float mx = max(dot(T, T), dot(B, B)); if (mx > 0.0) { vec3 t = texture2D(nmap, vUv).xyz * 2.0 - 1.0; float k = inversesqrt(mx); nrm = normalize(T * k * t.x + B * k * t.y + nrm * max(t.z, 0.2)); } }
      #endif
      alb = col * tx.rgb; rough = rgh; ao = pow(vAo, 0.75);
      vec3 vv = normalize(camPos - vW), rr = reflect(-vv, nrm); float nv = max(dot(nrm, vv), 0.0), fres = 0.04 + 0.96 * pow(1.0 - nv, 5.0), dayk = 1.0 - 0.9 * night;
      vec3 envc = rr.y > 0.0 ? skyRad(rr) * (0.45 + 0.55 * cloudSh) : mix(fogCol * 0.5, gndCol * 0.35, smoothstep(0.0, 0.25, -rr.y));
      ${paint ? `{ // silver metallic: the flakes turn it brighter face-on and darker at the edges, under a clear coat
        alb = col * mix(0.42, 0.72, pow(nv, 0.8)); rough = 0.32; float sh = sunShadow(vW, nrm);
        emis += envc * (0.30 * col + fres * 0.75) * dayk * mix(0.45, 1.0, ao); vec3 hs = normalize(sunDir + vv); float nh = max(dot(nrm, hs), 0.0); emis += sunCol * (pow(nh, 900.0) * 3.0 + pow(nh, 40.0) * 0.10) * sh * cloudSh * (1.0 - night); alb *= 1.0 - fres * 0.8; }`
      : glass ? `{ // tinted glass: from outside a dark mirror of the sky, from inside almost nothing
        bool ins = insideK > 0.5; alb = vec3(0.01); ao = 1.0; rough = 0.05; float sh = sunShadow(vW, nrm); emis += envc * (ins ? 0.02 : 0.05 + fres * 0.85) * dayk; vec3 hs = normalize(sunDir + vv); if (!ins) emis += sunCol * pow(max(dot(nrm, hs), 0.0), 1400.0) * 4.0 * sh * (1.0 - night); alpha = ins ? 0.06 : clamp(0.42 + fres * 0.5, 0.0, 1.0); }`
      : red ? 'alb = vec3(0.16, 0.004, 0.004); rough = 0.08; emis += envc * fres * 0.6 * dayk; emis += vec3(1.0, 0.02, 0.01) * (onK * (0.12 + 0.5 * dusk) + brakeK * 3.2); alpha = 0.92;'
      : lamp ? `rough = 0.12; emis += envc * (fres * 0.6 + 0.04) * dayk; { float lum = max(tx.r, max(tx.g, tx.b)); if (vP.z > 1.7) emis += vec3(1.0, 0.98, 0.94) * tx.rgb * smoothstep(0.35, 0.9, lum) * onK * (0.5 + 3.5 * dusk); else if (vP.z < -1.6) emis += vec3(1.0, 0.03, 0.015) * smoothstep(0.25, 0.8, tx.r) * (onK * (0.10 + 0.8 * dusk) + brakeK * 2.6); }`
      : inn ? `ao = pow(vAo, 0.45) * 0.80 + 0.20; rough = max(rgh, 0.55); alb = alb * 1.35 + 0.012; emis += alb * mix(fogCol, gndCol, 0.4) * 0.22 * dayk * (0.4 + 0.6 * pow(vAo, 0.4));   // light bouncing about in the cabin emis += envc * fres * 0.10 * vAo * dayk;
        emis += alb * vec3(0.55, 0.75, 1.0) * onK * dusk * 0.045 * (0.35 + smoothstep(-0.6, 0.6, vP.z));   // the screens' glow on the dashboard at night`
      : `emis += envc * mix(vec3(fres * 0.35), alb * 0.55 + fres * 0.3, metal * (1.0 - rough)) * dayk * ao;`}
      ${badge ? 'alpha = tx.a; if (alpha < 0.05) discard;' : ''}`,
  });
  if (glass || red || badge) mat.depthWrite = false; return mat;
}
const MAT = { value: new THREE.Matrix4() };

function screenMaterial(tx, k = 1) {   // an LCD behind glass: its own light, a little of the sky on it
  return worldMaterial({ name: 'car-screen', varyings: 'varying vec2 vUv;', vert: `vUv = vec2(uv.x, ${tx.flipY ? 'uv.y' : '1.0 - uv.y'});`, uniforms: { map: { value: tx }, onK: S.on, sk: { value: k } }, decl: 'uniform sampler2D map; uniform float onK, sk;', defines: { NO_OWNLIGHT: 1 }, frag: 'alb = vec3(0.012); rough = 0.15; ao = 0.2; emis = texture2D(map, vUv).rgb * onK * sk * mix(0.95, 0.30, night) + skyRad(vec3(0.0, 1.0, 0.0)) * 0.006 * (1.0 - night);' });
}
function plate(w, h) {
  const cv = document.createElement('canvas'); cv.width = 1024; cv.height = Math.round(1024 * h / w); const c = cv.getContext('2d'), H = cv.height;
  c.fillStyle = '#f4f4ef'; c.fillRect(0, 0, 1024, H); c.strokeStyle = '#111'; c.lineWidth = 9; c.beginPath(); c.roundRect(11, 11, 1002, H - 22, 22); c.stroke(); c.fillStyle = '#0b0b0b'; c.textAlign = 'center'; c.textBaseline = 'middle';
  const fit = (s, y, px) => { let p = px; do { c.font = `700 ${p}px Arial, sans-serif`; p -= 2; } while (c.measureText(s).width > 940); c.fillText(s, 512, y); }; fit('AIRPORTS AUTHORITY', H * 0.35, H * 0.42); fit('OF INDIA', H * 0.70, H * 0.36);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), worldMaterial({ name: 'car-plate', varyings: 'varying vec2 vUv;', vert: 'vUv = uv;', uniforms: { map: { value: t }, onK: S.on }, decl: 'uniform sampler2D map; uniform float onK;', frag: 'alb = texture2D(map, vUv).rgb * 0.85; rough = 0.4; emis += alb * onK * dusk * 0.10;', side: THREE.DoubleSide }));
}
// the amber beacon: a lamp turning inside a ribbed dome, about 1.7 turns a second; it flashes as the beam passes you
function beacon() {
  const g = new THREE.Group(), base = new THREE.Mesh(new THREE.CylinderGeometry(0.082, 0.092, 0.035, 32), worldMaterial({ name: 'car-bbase', frag: 'alb = vec3(0.02); rough = 0.5;' })); base.position.y = 0.017;
  const pts = [[0.074, 0], [0.074, 0.075], [0.070, 0.095], [0.056, 0.112], [0.030, 0.121], [0, 0.123]].map(([x, y]) => new THREE.Vector2(x, y));
  const dome = new THREE.Mesh(new THREE.LatheGeometry(pts, 40), worldMaterial({ name: 'car-beacon', varyings: 'varying vec3 vP;', vert: 'vP = position;', uniforms: { beam: S.beam, onK: S.bcn, camL: S.camL }, decl: 'uniform float beam, onK; uniform vec3 camL;', frag: `
    vec3 vv = normalize(camPos - vW); float rib = 0.75 + 0.25 * cos(atan(vP.z, vP.x) * 40.0), nv = max(dot(nrm, vv), 0.0);
    float toCam = max(0.0, cos(atan(camL.x, camL.z) - beam)), here = max(0.0, cos(atan(vP.x, vP.z) - beam));
    alb = vec3(0.85, 0.26, 0.01) * rib; rough = 0.12; emis += alb * 0.10; emis += vec3(1.0, 0.36, 0.02) * onK * (0.35 * rib + pow(here, 10.0) * 5.0 + pow(toCam, 40.0) * 30.0 * pow(nv, 1.5));` })); dome.position.y = 0.034;
  g.add(base, dome); return g;
}

// ------------------------------------------------------------------ the map screen: drawn a few times a second
const MW = 1024, MH = 312, CW = 640, CH = 210;
class Screens {
  constructor(car) { this.car = car; this.zoom = 420; const ln = (P, pts, close) => { pts.forEach((p, i) => (i ? P.lineTo(p[0], -p[1]) : P.moveTo(p[0], -p[1]))); if (close) P.closePath(); };
    this.fence = new Path2D(); if (BOUNDARY?.length) ln(this.fence, BOUNDARY, true); this.apr = new Path2D(); for (const a of APRONS || []) ln(this.apr, a, true); this.taxi = new Path2D(); this.lane = new Path2D(); for (const e of NET.edges) { if (e.kind !== 'runway') ln(e.kind === 'stand' ? this.lane : this.taxi, e.pts); }
    this.bld = new Path2D(); for (const p of POLYS) if (!p.lv) ln(this.bld, p.p, true); const box = (c, w, d) => ln(this.bld, [[c[0] - w / 2, c[1] - d / 2], [c[0] + w / 2, c[1] - d / 2], [c[0] + w / 2, c[1] + d / 2], [c[0] - w / 2, c[1] + d / 2]], true); if (BUILDINGS) { for (const k of ['T3', 'T1']) if (BUILDINGS[k]) box(BUILDINGS[k].c, BUILDINGS[k].w, BUILDINGS[k].d); for (const h of [...(BUILDINGS.hangars || []), ...(BUILDINGS.cargo || [])]) box(h, h[2], h[3]); }
    this.map = screenTexture(this.draw()); this.dash = screenTexture(this.cluster()); this.t = 0; this.k = 0; }
  // the taxiway or runway you are on
  where(e, n) { for (const r of RUNWAYS) { const dx = e - r.a[0], dy = n - r.a[1], l = dx * r.u[0] + dy * r.u[1], t = dx * r.n[0] + dy * r.n[1]; if (l > -60 && l < r.len + 60 && Math.abs(t) < r.w / 2 + 8) return ['RUNWAY ' + r.id, true]; }
    let best = 34, nm = null; for (const E of NET.edges) { if (E.kind === 'stand' || E.kind === 'runway' || !E.name) continue; for (let i = 1; i < E.pts.length; i++) { const a = E.pts[i - 1], b = E.pts[i], ux = b[0] - a[0], uy = b[1] - a[1], q = clamp(((e - a[0]) * ux + (n - a[1]) * uy) / (ux * ux + uy * uy || 1), 0, 1), d = Math.hypot(e - a[0] - ux * q, n - a[1] - uy * q); if (d < best) { best = d; nm = E.name; } } }
    for (const s of STANDS) if (Math.hypot(s.stop[0] - e, s.stop[1] - n) < 32) return ['STAND ' + (s.num || s.id), false]; return [nm ? 'TAXIWAY ' + nm : 'APRON', false]; }
  draw() {
    const cv = surface(MW, MH), c = cv.getContext('2d'), K = this.car, W = K.world, cx = 560, cy = 205, z = (MH * 0.9) / this.zoom, h = K.hdg * D;
    c.fillStyle = '#0d1a16'; c.fillRect(0, 0, MW, MH); c.save(); c.beginPath(); c.rect(210, 0, MW - 210, MH); c.clip(); c.translate(cx, cy); c.rotate(-h); c.scale(z, z); c.translate(-K.e, K.n); c.lineJoin = c.lineCap = 'round';
    c.fillStyle = '#14251c'; c.fill(this.fence); c.fillStyle = '#39424c'; c.fill(this.apr); c.strokeStyle = '#46505b'; c.lineWidth = 24; c.stroke(this.taxi); c.strokeStyle = '#1c2127'; for (const r of RUNWAYS) { c.lineWidth = r.w; c.lineCap = 'butt'; c.beginPath(); c.moveTo(r.a[0], -r.a[1]); c.lineTo(r.b[0], -r.b[1]); c.strokeStyle = '#767f88'; c.lineWidth = r.w + 5 / z; c.stroke(); c.strokeStyle = '#15191e'; c.lineWidth = r.w; c.stroke(); c.strokeStyle = '#d9dee3'; c.setLineDash([30, 22]); c.lineWidth = Math.max(0.9, 1.4 / z); c.stroke(); c.setLineDash([]); }
    c.lineCap = 'round'; c.strokeStyle = '#d6a419'; c.lineWidth = Math.max(0.5, 1.6 / z); c.stroke(this.taxi); if (this.zoom < 900) { c.globalAlpha = 0.5; c.stroke(this.lane); c.globalAlpha = 1; } c.fillStyle = '#5b6f86'; c.fill(this.bld); c.strokeStyle = '#93abc6'; c.lineWidth = 1.4 / z; c.stroke(this.bld);
    // aircraft: yours in green, the others in blue
    const plane = (e, n, hd, col, l) => { c.save(); c.translate(e, -n); c.rotate(hd * D); const s = Math.max(l, 17 / z) / 36; c.scale(s, s); c.fillStyle = col; c.beginPath(); for (const [x, y] of [[0, -18], [1.9, -14], [1.9, -5], [17, 4], [17, 6.4], [1.9, 2.6], [1.3, 13], [6, 16.4], [6, 18], [0, 16.8]]) c.lineTo(x, y); for (const [x, y] of [[-6, 18], [-6, 16.4], [-1.3, 13], [-1.9, 2.6], [-17, 6.4], [-17, 4], [-1.9, -5], [-1.9, -14]]) c.lineTo(x, y); c.closePath(); c.fill(); c.restore(); };
    for (const a of W.traffic?.sim?.ac || []) if (a.m && Math.abs(a.m[0] - K.e) < this.zoom * 3 && Math.abs(a.m[1] - K.n) < this.zoom * 3) plane(a.m[0], a.m[1], a.hdg, a.v > 1 ? '#7cc4ff' : '#4f82ad', 38);
    { const p = W.pose, H = p.hdg * D; plane(p.e - Math.sin(H) * 12, p.n - Math.cos(H) * 12, p.hdg, '#5be38a', 38); } c.restore();
    // names stay upright
    const at = (e, n) => { const x = (e - K.e) * z, y = -(n - K.n) * z; return [cx + x * Math.cos(h) + y * Math.sin(h), cy - x * Math.sin(h) + y * Math.cos(h)]; }, used = [], tag = (s, e, n, px, col, bg) => { const [x, y] = at(e, n); if (x < 235 || x > MW - 20 || y < 14 || y > MH - 14) return; c.font = `700 ${px}px ${FONT}`; const w = c.measureText(s).width / 2 + 7; if (used.some((u) => Math.abs(u[0] - x) < u[2] + w && Math.abs(u[1] - y) < px * 1.5)) return; used.push([x, y, w]); c.fillStyle = bg; c.beginPath(); c.roundRect(x - w, y - px * 0.72, w * 2, px * 1.44, 4); c.fill(); c.fillStyle = col; c.fillText(s, x, y + 1); }; c.textAlign = 'center'; c.textBaseline = 'middle';
    for (const r of RUNWAYS) { tag(r.le, r.a[0] + r.u[0] * 40, r.a[1] + r.u[1] * 40, 17, '#fff', '#b3261e'); tag(r.he, r.b[0] - r.u[0] * 40, r.b[1] - r.u[1] * 40, 17, '#fff', '#b3261e'); if (this.zoom < 2600) for (let l = 250; l < r.len; l += this.zoom * 0.8) tag(r.id, r.a[0] + r.u[0] * l, r.a[1] + r.u[1] * l, 15, '#fff', '#b3261e'); }
    if (this.zoom < 1800) for (const E of NET.edges) if (E.name && E.kind !== 'stand' && E.kind !== 'runway' && E.len > this.zoom * 0.08) { const p = E.pts[E.pts.length >> 1], q = E.pts[(E.pts.length >> 1) - 1] || p; tag(E.name.length > 9 ? E.name.slice(0, 9) : E.name, (p[0] + q[0]) / 2, (p[1] + q[1]) / 2, 14, '#ffd23a', '#101418'); }
    if (this.zoom < 500) for (const s of STANDS) tag(s.num || s.id, s.stop[0], s.stop[1], 11, '#cfe0f2', '#22303f');
    c.fillStyle = '#ffffff'; c.strokeStyle = '#0b63c9'; c.lineWidth = 5; c.beginPath(); c.moveTo(cx, cy - 17); c.lineTo(cx + 12, cy + 13); c.lineTo(cx, cy + 6); c.lineTo(cx - 12, cy + 13); c.closePath(); c.stroke(); c.fillStyle = '#eaf3ff'; c.fill();
    // the strip on the left
    c.fillStyle = '#0a0f14'; c.fillRect(0, 0, 210, MH); c.fillStyle = '#1d2832'; c.fillRect(208, 0, 2, MH); c.textAlign = 'left'; const hrs = W.hours ?? 12, hh = String(Math.floor(hrs)).padStart(2, '0') + ':' + String(Math.floor((hrs % 1) * 60)).padStart(2, '0'); c.fillStyle = '#eef3f8'; c.font = `700 42px ${FONT}`; c.fillText(hh, 20, 42);
    const [wn, rw] = this.at || ['', false]; c.fillStyle = rw ? '#ff5b4d' : '#9fb0c0'; c.font = `700 15px ${FONT}`; const bits = wn.split(' '); c.fillText(bits[0] || '', 20, 92); c.fillStyle = rw ? '#ff5b4d' : '#ffffff'; let px = 38; const nm = bits.slice(1).join(' '); do { c.font = `700 ${px}px ${FONT}`; px -= 2; } while (c.measureText(nm).width > 175 && px > 12); c.fillText(nm, 20, 124);
    c.fillStyle = '#9fb0c0'; c.font = `600 15px ${FONT}`; const p = W.pose; c.fillText('YOUR AIRCRAFT', 20, 180); const dd = Math.hypot(p.e - K.e, p.n - K.n); c.fillStyle = '#5be38a'; c.font = `700 26px ${FONT}`; c.fillText(dd < 1000 ? `${Math.round(dd / 10) * 10} m` : `${(dd / 1000).toFixed(1)} km`, 20, 208); { const b = Math.atan2(p.e - K.e, p.n - K.n) - h; c.save(); c.translate(172, 206); c.rotate(b); c.beginPath(); c.moveTo(0, -15); c.lineTo(10, 11); c.lineTo(0, 5); c.lineTo(-10, 11); c.closePath(); c.fill(); c.restore(); }
    c.fillStyle = '#6f8191'; c.font = `600 13px ${FONT}`; c.fillText('AIRPORTS AUTHORITY', 20, 268); c.fillText('OF INDIA', 20, 286); return cv;
  }
  cluster() {
    const cv = surface(CW, CH), c = cv.getContext('2d'), K = this.car, v = Math.abs(K.v) * 3.6; c.fillStyle = '#05080b'; c.fillRect(0, 0, CW, CH); c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#f4f8fb'; c.font = `700 104px ${FONT}`; c.fillText(String(Math.round(v)), CW / 2, 88); c.fillStyle = '#8da0b0'; c.font = `600 21px ${FONT}`; c.fillText('km/h', CW / 2, 156);
    const g = K.gear, x0 = 78; for (const [i, s] of ['P', 'R', 'N', 'D'].entries()) { c.fillStyle = s === g ? '#46d0ff' : '#46525d'; c.font = `700 ${s === g ? 30 : 22}px ${FONT}`; c.fillText(s, x0 + i * 36 - 12, 186); }
    const arc = (x, k, col, lab) => { c.lineWidth = 12; c.lineCap = 'butt'; c.strokeStyle = '#1b252e'; c.beginPath(); c.arc(x, 92, 62, Math.PI * 0.75, Math.PI * 2.25); c.stroke(); c.strokeStyle = col; c.beginPath(); c.arc(x, 92, 62, Math.PI * 0.75, Math.PI * (0.75 + 1.5 * clamp(k, 0, 1))); c.stroke(); c.fillStyle = '#8da0b0'; c.font = `600 15px ${FONT}`; c.fillText(lab, x, 92); };
    arc(110, K.power >= 0 ? K.power : -K.power, K.power >= 0 ? '#46d0ff' : '#5be38a', K.power >= 0 ? 'POWER' : 'CHARGE'); arc(CW - 110, K.batt, '#5be38a', Math.round(K.batt * 100) + ' %'); c.fillStyle = '#8da0b0'; c.font = `600 17px ${FONT}`; c.fillText(`${Math.round(K.batt * 448)} km`, CW - 110, 186); return cv;
  }
  step(dt) { this.t += dt; if (this.t < 0.066) return; this.t = 0; const k = this.k++; if (k % 5 === 0) this.at = this.where(this.car.e, this.car.n);   // one screen at a time
    const tx = k & 1 ? this.dash : this.map; if (tx.userData.waiting && k > 4) return; setPicture(tx, k & 1 ? this.cluster() : this.draw()); }
}

// ------------------------------------------------------------------ how it sounds: motor, tyres, wind, and the hum an EV
// has to make at walking pace (standing still it is silent). Inside it is all quieter and duller; the tyres hiss on a wet road.
class EvSound {
  constructor(audio) {
    const c = (this.c = audio.ctx), g = (v) => { const n = c.createGain(); n.gain.value = v; return n; }, f = (t, q, Q = 0.7) => { const n = c.createBiquadFilter(); n.type = t; n.frequency.value = q; n.Q.value = Q; return n; };
    this.out = g(0); this.lp = f('lowpass', 1800, 0.5); this.lp.connect(this.out); this.out.connect(audio.talk || c.destination);
    const nb = c.createBuffer(1, c.sampleRate * 3, c.sampleRate), d = nb.getChannelData(0); let b0 = 0, b1 = 0, b2 = 0; for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; b0 = 0.997 * b0 + w * 0.03; b1 = 0.963 * b1 + w * 0.08; b2 = 0.57 * b2 + w * 0.3; d[i] = (b0 + b1 + b2) * 0.6; } const noise = (o) => { const s = c.createBufferSource(); s.buffer = nb; s.loop = true; s.start(0, o); return s; };
    const osc = (t) => { const o = c.createOscillator(); o.type = t; o.start(); return o; };
    this.m = [[8.2, 'sine', 1], [16.4, 'sine', 0.35], [24.6, 'sine', 0.55], [49.2, 'sine', 0.12]].map(([k, t, a]) => { const o = osc(t), q = g(0); o.connect(q).connect(this.lp); return { o, q, k, a }; });   // the motor's own orders, rising with speed
    this.hum = [[174.6, 1], [220, 0.7], [261.6, 0.55], [349.2, 0.25]].map(([hz, a]) => { const o = osc('triangle'), q = g(0); o.connect(q).connect(this.lp); return { o, q, hz, a }; });
    this.road = g(0); this.rlp = f('lowpass', 420); noise(0.3).connect(this.rlp).connect(this.road).connect(this.lp); this.wind = g(0); const wb = f('bandpass', 900, 0.4); noise(1.4).connect(wb).connect(this.wind).connect(this.lp); this.hiss = g(0); const hb = f('highpass', 1900, 0.5); noise(2.1).connect(hb).connect(this.hiss).connect(this.lp);
  }
  set(v, torque, wet, inside, vol) {
    const t = this.c.currentTime, r = (p, x) => p.setTargetAtTime(x, t, 0.06), s = Math.abs(v); r(this.out.gain, vol); r(this.lp.frequency, inside ? 1700 : 7000);
    const w = Math.min(1, s / 1.5), T = 0.25 + 0.75 * Math.abs(torque); for (const m of this.m) { r(m.o.frequency, 20 + s * m.k * 3.4); r(m.q.gain, 0.020 * m.a * w * T * (1 - Math.min(0.6, s / 60)) * (inside ? 1 : 1.3)); }
    const a = Math.min(1, Math.max(0, (s - 0.15) / 1.2)) * Math.max(0, 1 - s / 8.5) * (inside ? 0.35 : 1); for (const h of this.hum) { r(h.o.frequency, h.hz * (1 + s * 0.035) * (v < -0.1 ? 0.75 : 1)); r(h.q.gain, 0.017 * h.a * a); }
    r(this.rlp.frequency, 200 + s * 22); r(this.road.gain, Math.min(0.5, s * s * 0.0011 + s * 0.006)); r(this.wind.gain, Math.min(0.22, s * s * 0.00016)); r(this.hiss.gain, wet * Math.min(0.10, s * 0.006));
  }
}

export class Car {
  constructor(world, { audio } = {}) {
    this.world = world; this.audio = audio; this.e = 0; this.n = 0; this.hdg = 0; this.v = 0; this.steer = 0; this.power = 0; this.batt = 0.82; this.gear = 'P'; this.a = 0; this.tilt = [0, 0, 0, 0]; this.spin = 0; this.look = { yaw: 0, pitch: -4 }; this.group = new THREE.Group(); this.M = new THREE.Matrix4(); this.out = false; this.ph = 0; this.beaconOn = false; this.siren = null; this.bk = 0;
  }
  load() {
    return (this.loading ??= new GLTFLoader().loadAsync('./assets/models/ioniq5.glb').then((gl) => {
      const body = (this.body = new THREE.Group()), mats = new Map(); this.group.add(body); this.wheels = []; const wheel = new THREE.Group(); this.sw = new THREE.Group(); this.sw.position.set(...STEER_AT); body.add(this.sw);
      gl.scene.updateMatrixWorld(true); for (const o of [...gl.scene.children]) {
        const g = o.name.split(/[:_]/)[0].match(/^(body|in|steer|wheel)/)?.[0] || 'body', k = g + o.material.name; if (!mats.has(k)) mats.set(k, material(o.material, g)); o.material = mats.get(k); o.frustumCulled = false; o.userData.g = g; if (o.material.transparent) o.renderOrder = 22;
        (g === 'wheel' ? wheel : g === 'steer' ? this.sw : body).add(o); }
      for (const [s, z, r] of [[1, HUB[2], 0], [-1, HUB[2], 1], [1, -HUB[2] - 0.02, 0], [-1, -HUB[2] - 0.02, 1]]) { const p = new THREE.Group(), q = new THREE.Group(), w = wheel.clone(); w.traverse((o) => { o.frustumCulled = false; }); p.position.set(s * HUB[0], HUB[1], z); if (r) q.rotation.y = Math.PI; q.add(w); p.add(q); this.group.add(p); this.wheels.push({ p, w, front: z > 0, r }); }
      this.scr = new Screens(this); const scr = (w, h, x, y, tx) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), screenMaterial(tx, 1.15)); m.position.set(x, y - 0.114, 0.699 + (y - 0.935) * 0.158 - 0.0035); m.rotation.set(0, Math.PI, 0); m.rotation.order = 'YXZ'; m.rotation.x = 0.157; body.add(m); return m; };
      scr(0.335, 0.102, 0.036, 0.985, this.scr.map); scr(0.311, 0.102, 0.398, 0.985, this.scr.dash);
      const pf = plate(0.50, 0.12), pr = plate(0.42, 0.13); pf.position.set(0, 0.538 - 0.114, 2.366); pf.rotation.x = -0.10; pr.position.set(0, 0.553 - 0.114, -2.288); pr.rotation.y = Math.PI; pr.rotation.order = 'YXZ'; pr.rotation.x = -0.45; body.add(pf, pr); this.bc = beacon(); this.bc.position.set(...ROOF); body.add(this.bc);
      this.group.traverse((o) => { if (!o.isMesh) return; o.frustumCulled = false; const n = o.material.name; if (!o.material.transparent && !/^car-(in|steer|screen|plate)/.test(n)) o.layers.enable(1); });
      this.park(); this.ready = true; this.world.scene.add(this.group); this.pose(0); return this;
    }).catch((e) => { console.warn('car', e); this.loading = null; }));
  }
  // left standing beside your aircraft, clear of everything
  park() {
    const P = this.world.pose, h = P.hdg * D, O = this.obs; O?.ready(); this.hdg = (P.hdg + 180) % 360; for (let k = 0; k < 60; k++) { const r = 20 + (k % 6) * 2.2, f = 6 - Math.floor(k / 6) * 3.2; this.e = P.e + Math.cos(h) * r + Math.sin(h) * f; this.n = P.n - Math.sin(h) * r + Math.cos(h) * f; if (!O || (!O.round(this.e, this.n, 3) && !this.hits(this.e, this.n, this.hdg))) break; } this.v = 0;
  }
  hits(e, n, hdg) { if (!this.obs) return false; const h = hdg * D, s = Math.sin(h), c = Math.cos(h); for (const f of [-2.35, -1.2, 0, 1.2, 2.35]) for (const r of [-0.97, 0, 0.97]) if ((r || Math.abs(f) > 2) && this.obs.at(e + s * f + c * r, n + c * f - s * r, true)) return true; return false; }
  near(p) { return this.ready && Math.hypot(p.e - this.e, p.n - this.n) < 4.2; }
  // is this point inside the car? (for somebody walking)
  solid(e, n) { if (!this.ready) return false; const h = this.hdg * D, dx = e - this.e, dy = n - this.n; return Math.abs(dx * Math.sin(h) + dy * Math.cos(h)) < 2.4 && Math.abs(dx * Math.cos(h) - dy * Math.sin(h)) < 1.0; }
  // the driver's door
  door() { const h = this.hdg * D; for (const s of [-1, 1]) for (const f of [0.2, -1.6, 1.8]) { const e = this.e + Math.sin(h) * f + Math.cos(h) * 1.75 * s, n = this.n + Math.cos(h) * f - Math.sin(h) * 1.75 * s; if (!this.obs?.round(e, n, 0.32)) return [e, n]; } return [this.e - Math.cos(h) * 1.8, this.n + Math.sin(h) * 1.8]; }

  drive(dt, K) {   // K: keys held, or null when nobody is in it
    if (!this.ready) return; const f = K && (K.has('w') || K.has('arrowup')), b = K && (K.has('s') || K.has('arrowdown')), l = K && (K.has('a') || K.has('arrowleft')), r = K && (K.has('d') || K.has('arrowright')), wet = U.wet.value, grip = 1 - 0.3 * wet - 0.12 * U.pool.value, v = this.v, s = Math.abs(v); let a = 0, brake = false;
    if (!K) { brake = s > 0.05; a = -Math.sign(v) * Math.min(5, s / Math.max(dt, 1e-3)); }
    else if (f && v > -0.4) a = Math.min(4.6 * grip, 215000 / (2200 * Math.max(4, v))) * clamp((58 - v) / 8, 0, 1);
    else if (b && v > 0.4) { a = -8.2 * grip; brake = true; } else if (f) { a = 7 * grip; brake = true; } else if (b) a = -2.6 * clamp((7 + v) / 2, 0, 1); else a = -Math.sign(v) * Math.min(1.6, s / Math.max(dt, 1e-3));   // off the pedal the motor brakes and charges
    const drag = 0.00042 * v * s + 0.012 * Math.sign(v) * Math.min(1, s); let nv = v + (a - drag) * dt; if ((brake || (K && !f && !b)) && nv * v < 0) nv = 0; this.v = nv;
    this.power += ((K && f && v > -0.4 ? 0.12 + 0.88 * (a / 4.6) * Math.min(1, 0.4 + s / 22) : (K && !f && !b && s > 1) || (brake && s > 3) ? -Math.min(1, s / 22) : 0) - this.power) * Math.min(1, dt * 6); this.batt = clamp(this.batt - this.power * dt * 0.00001, 0.05, 1); this.gear = !K ? 'P' : nv < -0.05 || (b && s < 0.4) ? 'R' : 'D'; S.brake.value += ((brake && K ? 1 : 0) - S.brake.value) * Math.min(1, dt * 20);
    // steering: quick at walking pace, small at speed; the tyres hold about 0.8 g (less in the wet), then it runs wide
    const lim = Math.min(33, (Math.atan((L * 7.4 * grip) / Math.max(1, nv * nv)) / D) * 1.05), tgt = ((l ? 1 : 0) - (r ? 1 : 0)) * -lim, rate = (tgt === 0 ? 75 : 48) / (1 + s * 0.05); this.steer += clamp(tgt - this.steer, -rate * dt, rate * dt); this.steer = clamp(this.steer, -lim, lim);
    const w = ((nv / L) * Math.tan(this.steer * D)) / D, h0 = this.hdg + (w * dt) / 2, off = nv * Math.tan(this.steer * D) * 0.5 * dt, ds = nv * dt, e = this.e + Math.sin(h0 * D) * ds + Math.cos(h0 * D) * off, n = this.n + Math.cos(h0 * D) * ds - Math.sin(h0 * D) * off, h = (this.hdg + w * dt + 360) % 360;
    if (nv && !this.hits(this.e, this.n, this.hdg) && this.hits(e, n, h)) { this.bump = Math.min(1, s / 8); this.v = -nv * 0.18; } else { this.e = e; this.n = n; this.hdg = h; }
    this.spin += ds / 0.363; this.a += (clamp((this.v - v) / Math.max(dt, 1e-3), -9, 6) - this.a) * Math.min(1, dt * 8);
    // the body leans on its springs: squat, dive and roll
    { const T = this.tilt, lat = (nv * w * D), sp = (i, x) => { T[i + 2] += ((x - T[i]) * 110 - T[i + 2] * 13) * dt; T[i] += T[i + 2] * dt; }; sp(0, this.a * 0.28 * D); sp(1, lat * 0.34 * D); }
    this.sw.rotation.set(0, 0, 0); this.sw.quaternion.setFromAxisAngle(STEER_AX, this.steer * 12 * D); this.scr.step(dt); this.sound(dt, !!K);
  }
  // the siren sounds wherever you listen from, in the car, beside it or across the field, until you switch it off
  wailing(dt) {
    const a = this.audio?.(); if (!a?.ctx || a.ctx.state !== 'running' || (!this.siren && !this.sn)) return; this.sn ??= new Siren(a); const cp = U.camPos.value, d = Math.hypot(cp.x - this.e, cp.z + this.n, cp.y - 1), ins = !!this.world.carIn, vd = ins || dt <= 0 ? 0 : clamp((d - (this._sd ?? d)) / dt, -70, 70); this._sd = d; this._sv = (this._sv || 0) + (vd - (this._sv || 0)) * Math.min(1, dt * 5);
    this.sn.set(this.siren, this.siren ? (ins ? 0.42 : clamp(13 / (9 + d), 0, 0.6) * (this.watching ? 1 : 0.35)) : 0, ins || !this.watching, 343 / (343 + this._sv));
  }
  sound(dt, driving) {
    this.wailing(dt); const a = this.audio?.(); if (!a?.ctx || a.ctx.state !== 'running') return; const cp = U.camPos.value, d = Math.hypot(cp.x - this.e, cp.z + this.n, cp.y - 1), vis = this.watching, vol = !vis ? 0 : driving && !this.out ? 1 : clamp(9 / (6 + d), 0, 1.2) * (driving ? 1 : 0); if (!this.snd) { if (!vol) return; this.snd = new EvSound(a); } this.snd.set(this.v, this.power, U.wet.value, driving && !this.out, vol);
    if (this.bump) { const c = a.ctx, b = c.createBufferSource(), n = c.createBuffer(1, c.sampleRate * 0.3, c.sampleRate), q = n.getChannelData(0); for (let i = 0; i < q.length; i++) q[i] = (Math.random() * 2 - 1) * Math.exp(-i / (c.sampleRate * 0.05)); b.buffer = n; const f = c.createBiquadFilter(), g = c.createGain(); f.type = 'lowpass'; f.frequency.value = 260; g.gain.value = 0.5 * this.bump; b.connect(f).connect(g).connect(a.talk || c.destination); b.start(); this.bump = 0; }
  }
  pose(dt, driving = false) {   // put everything where it is; the camera when you sit in it
    if (!this.ready) return; const G = this.group, B = this.body, on = driving || this.watching ? 1 : 0; S.on.value += (on - S.on.value) * Math.min(1, dt * 4 + 0.02); this.bk += ((this.beaconOn ? S.on.value : 0) - this.bk) * Math.min(1, dt * 9); S.bcn.value = this.bk; this.ph = (this.ph + dt * 10.7) % (Math.PI * 2); S.beam.value = this.ph;
    G.position.set(this.e, 0.02, -this.n); G.rotation.set(0, Math.PI - this.hdg * D, 0); B.rotation.set(-this.tilt[0], 0, -this.tilt[1]); for (const W of this.wheels) { W.p.rotation.y = W.front ? -this.steer * D : 0; W.w.rotation.x = W.r ? -this.spin : this.spin; } G.updateMatrixWorld(true); MAT.value.copy(B.matrixWorld).invert();
    this.bc.getWorldPosition(S.camL.value); S.camL.value.subVectors(U.camPos.value, S.camL.value).transformDirection(MAT.value); const ins = driving && !this.out; if (ins !== this._in) { this._in = ins; S.inside.value = ins ? 1 : 0; G.traverse((o) => { if (o.isMesh) { if (ins) { o.layers.enable(2); o.layers.disable(0); } else { o.layers.enable(0); o.layers.disable(2); } } }); } this.world.carIn = ins;
  }
  camera(p, dt) {
    const l = this.look, G = this.group;
    if (!this.out) { l.pitch = clamp(l.pitch, -55, 40); l.yaw = clamp(l.yaw, -165, 165); l._y = (l._y ?? 0) + (l.yaw - (l._y ?? 0)) * (1 - Math.exp(-dt / 0.07)); l._p = (l._p ?? 0) + (l.pitch - (l._p ?? 0)) * (1 - Math.exp(-dt / 0.07)); const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(l._p * D, Math.PI - l._y * D, 0, 'YXZ')), a = Math.abs(l._y) > 100 ? 0.1 : 0; p.matrix = this.M.copy(this.body.matrixWorld).multiply(new THREE.Matrix4().compose(new THREE.Vector3(EYE[0] - a * Math.sign(l._y) * 0.6, EYE[1], EYE[2] - clamp(this.a * 0.006, -0.03, 0.03)), q, new THREE.Vector3(1, 1, 1))); const e = this.M.elements; p.e = e[12]; p.y = e[13]; p.n = -e[14]; p.yaw = this.hdg + l._y; delete p.near; }
    else { delete p.matrix; this._h = (this._h ?? this.hdg) + (((this.hdg - (this._h ?? this.hdg) + 540) % 360) - 180) * (1 - Math.exp(-dt / 0.35)); const y = (this._h + l.yaw) * D, el = clamp(14 - l.pitch * 0.6, 3, 70) * D, d = 7.2; p.e = this.e - Math.sin(y) * Math.cos(el) * d; p.n = this.n - Math.cos(y) * Math.cos(el) * d; p.y = 1.0 + Math.sin(el) * d; p.yaw = y / D; p.pitch = -Math.atan2(p.y - 1.15, Math.cos(el) * d) / D; p.near = 0.4; }
  }
  // its lamps join the ones that light the ground (ownLights.js), in the places your aircraft isn't using
  lights(free) {
    if (!this.ready || S.on.value < 0.05) return; const M = this.body.matrixWorld, k = S.on.value; if (Math.hypot(U.camPos.value.x - this.e, U.camPos.value.z + this.n) > 900) return; U.olOn.value = 1;
    if (free.spot) for (const [i, s] of [[4, 1], [5, -1]]) { U.spPos.value[i].set(s * 0.72, 0.62, 2.45).applyMatrix4(M); U.spDir.value[i].set(s * 0.02, -0.055, 1).normalize().transformDirection(M); U.spCol.value[i].set(1, 0.97, 0.92).multiplyScalar(750 * k); U.spCone.value[i].set(Math.cos(7 * D), Math.cos(26 * D)); }
    if (free.wing) { U.olPos.value[8].set(ROOF[0] + Math.sin(this.ph) * 1.3, ROOF[1] + 0.12, ROOF[2] + Math.cos(this.ph) * 1.3).applyMatrix4(M); U.olCol.value[8].set(1, 0.34, 0.02).multiplyScalar(11 * this.bk); U.olPos.value[9].set(0, 0.6, -2.6).applyMatrix4(M); U.olCol.value[9].set(1, 0.03, 0.02).multiplyScalar((0.5 + 3 * S.brake.value) * k); }
  }
}
