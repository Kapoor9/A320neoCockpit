// The sky, rebuilt as a physical atmosphere (the method Unreal and Frostbite use, after Hillaire, "A Scalable and
// Production Ready Sky and Atmosphere Rendering Technique", EGSR 2020): air (Rayleigh), haze (Mie) and ozone scatter
// and absorb sunlight along every view ray. Nothing is painted: the sun's colour, the blue of the sky, the white
// haze at the horizon, the orange of sunset, the pink Earth-shadow band and the blue hour all come out of the same
// numbers. Everything is worked out on the CPU into small tables (no float render targets, so it runs on any
// laptop GPU), and only again when the sun moves or you climb:
//   - transmittance table: how much sunlight survives a path up through the air, by height and angle
//   - multiple-scattering table: light bounced more than once in the air (Hillaire's isotropic approximation),
//     which is what keeps twilight and the shadowed side of clouds from going black
//   - sky-view table: the sky's radiance in every direction from where you are, relative to the sun; the sky dome
//     shader and the aerial perspective (haze on every surface) read it
// From the same tables come the light every material uses: the sun's colour after the air (sunCol), the sky's light
// on an upward face (skyCol), the ground's bounce light (gndCol) and the horizon colour (fogCol).
// The sun's position comes from the time of day at the airport (its latitude and today's date), so a December
// afternoon at JFK has the low, warm winter sun it really has.
import * as THREE from 'three';

const RG = 6360, RT = 6460;   // km: ground and top of the atmosphere
const RAY = [5.802e-3, 13.558e-3, 33.1e-3], RAY_H = 8.0;   // Rayleigh scattering per km at sea level, scale height
const MIE_S0 = 3.996e-3, MIE_A0 = 0.444e-3, MIE_H = 1.2, MIE_G = 0.8;   // clean-air Mie; haze multiplies it
const OZ = [0.65e-3, 1.881e-3, 0.085e-3];   // ozone absorption at its peak (25 km)
export const SUN_E = 2.15;   // the sun's illuminance above the air, in the scene's light units (noon sunCol ~1.7)
const SUN_RADIUS = 0.00465;   // radians

export const ATMO = {   // uniforms for the sky dome and the aerial perspective
  skyTex: { value: null }, trTex: { value: null }, sunAz: { value: 0 }, camH: { value: 0 }, exposureSky: { value: 1 },
  mieK: { value: 14 }, fogE: { value: 0 }, fogH: { value: 0.12 }, sunDisc: { value: new THREE.Vector3(1, 1, 1) },
  ovc: { value: 0 }, ovcCol: { value: new THREE.Color(0.4, 0.42, 0.45) },   // under a solid cloud deck: how grey, and which grey (weather.js)
  cloudSun: { value: new THREE.Color(1.6, 1.4, 1.1) },   // sunlight at cloud height (above most of the haze): brighter and later at sunset
};

// ------------------------------------------------------------------ the medium
let mieK = 14;   // haze: x the clean-air Mie (25 ~ 35 km visibility, a normal hazy summer day)
export function setVisibility(km) {   // Koschmieder: extinction 3.912 / visibility, minus the clean air's own part
  const ext = 3.912 / Math.max(0.3, km) - 0.0115; mieK = Math.max(1, ext / (MIE_S0 + MIE_A0)); ATMO.mieK.value = mieK; dirty = true;
}
// fog: a shallow layer of droplets (scale height 120 m) - white, it scatters and hardly absorbs; above it the sun
let fogE = 0, FOG_H = 0.12;
export function setFog(visKm) { FOG_H = ATMO.fogH.value = 0.12; fogE = visKm > 0 ? Math.max(0, 3.912 / visKm - 0.05) : 0; ATMO.fogE.value = fogE; dirty = true; }
// heavy rain: drops scatter light and hardly swallow any, so a downpour is pale grey, not dark. What it takes from the view
// beyond a wet haze (4 km) goes into the same white layer, as deep as the rain below the cloud
export function setRainVis(km) { FOG_H = ATMO.fogH.value = 0.55; fogE = km < 4 ? 3.912 / Math.max(0.3, km) - 3.912 / 4 : 0; ATMO.fogE.value = fogE; setVisibility(Math.max(4, km)); }
const fogAt = (h) => (fogE ? fogE * Math.exp(-Math.max(0, h) / FOG_H) : 0);
function ext(h, out) {   // extinction per km at height h (km), per colour
  const r = Math.exp(-h / RAY_H), m = Math.exp(-h / MIE_H) * mieK, o = Math.max(0, 1 - Math.abs(h - 25) / 15), f = fogAt(h);
  for (let i = 0; i < 3; i++) out[i] = RAY[i] * r + (MIE_S0 + MIE_A0) * m + OZ[i] * o + f;
  return out;
}
// distance along a ray from radius r with cosine mu to the sphere of radius R (-1: missed)
function toSphere(r, mu, R) { const b = r * mu, c = r * r - R * R, d = b * b - c; if (d < 0) return -1; const s = Math.sqrt(d); const t1 = -b - s, t2 = -b + s; return t1 >= 0 ? t1 : t2 > 0 ? t2 : -1; }

// ------------------------------------------------------------------ transmittance table (height x angle)
const TW = 128, TH = 32, trans = new Float32Array(TW * TH * 3);
const _e = [0, 0, 0];
function buildTransmittance() {
  for (let j = 0; j < TH; j++) {
    const h = ((j / (TH - 1)) ** 2) * (RT - RG), r = RG + h;
    for (let i = 0; i < TW; i++) {
      const mu = (i / (TW - 1)) * 2 - 1, L = toSphere(r, mu, RT), n = 40, dt = L / n, od = [0, 0, 0];
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) * dt, rr = Math.sqrt(r * r + t * t + 2 * r * t * mu); ext(rr - RG, _e);
        od[0] += _e[0] * dt; od[1] += _e[1] * dt; od[2] += _e[2] * dt;
      }
      const o = (j * TW + i) * 3; trans[o] = Math.exp(-od[0]); trans[o + 1] = Math.exp(-od[1]); trans[o + 2] = Math.exp(-od[2]);
    }
  }
}
function T(r, mu, out) {   // transmittance to the top of the air from radius r along cosine mu (0 if the Earth is in the way)
  const h = Math.max(0, Math.min(RT - RG, r - RG));
  if (mu < 0 && r * r * (1 - mu * mu) < RG * RG) { out[0] = out[1] = out[2] = 0; return out; }
  const y = Math.sqrt(h / (RT - RG)) * (TH - 1), x = ((Math.max(-1, Math.min(1, mu)) + 1) / 2) * (TW - 1);
  const j0 = Math.min(TH - 2, Math.floor(y)), i0 = Math.min(TW - 2, Math.floor(x)), fy = y - j0, fx = x - i0;
  for (let c = 0; c < 3; c++) {
    const a = trans[(j0 * TW + i0) * 3 + c], b = trans[(j0 * TW + i0 + 1) * 3 + c], d = trans[((j0 + 1) * TW + i0) * 3 + c], e = trans[((j0 + 1) * TW + i0 + 1) * 3 + c];
    out[c] = (a * (1 - fx) + b * fx) * (1 - fy) + (d * (1 - fx) + e * fx) * fy;
  }
  return out;
}

// ------------------------------------------------------------------ multiple scattering (Hillaire's psi_ms)
const MW = 32, MH = 32, ms = new Float32Array(MW * MH * 3);
function buildMultiScatter() {
  const dirs = []; const N = 64;
  for (let k = 0; k < N; k++) { const z = 1 - (2 * (k + 0.5)) / N, rr = Math.sqrt(1 - z * z), p = k * 2.39996; dirs.push([rr * Math.cos(p), z, rr * Math.sin(p)]); }
  const tS = [0, 0, 0], e = [0, 0, 0], ALB = 0.3;
  for (let j = 0; j < MH; j++) {
    const h = 0.002 + (j / (MH - 1)) * (RT - RG - 0.012), r = RG + h;
    for (let i = 0; i < MW; i++) {
      const muS = (i / (MW - 1)) * 2 - 1, sun = [Math.sqrt(1 - muS * muS), muS, 0];
      const L2 = [0, 0, 0], F = [0, 0, 0];
      for (const d of dirs) {
        const mu = d[1], tg = toSphere(r, mu, RG), tt = toSphere(r, mu, RT), L = tg > 0 ? tg : tt, n = 20, dt = L / n;
        const thr = [1, 1, 1];
        for (let k = 0; k < n; k++) {
          const t = (k + 0.5) * dt, px = d[0] * t, py = r + d[1] * t, pz = d[2] * t, rr = Math.hypot(px, py, pz), hh = rr - RG;
          ext(hh, e); const sr = Math.exp(-hh / RAY_H), sm = Math.exp(-hh / MIE_H) * MIE_S0 * mieK + fogAt(hh) * 0.985;
          const muSp = (px * sun[0] + py * sun[1] + pz * sun[2]) / rr; T(rr, muSp, tS);
          for (let c = 0; c < 3; c++) {
            const sc = RAY[c] * sr + sm, st = Math.exp(-e[c] * dt), w = (1 - st) / Math.max(e[c], 1e-9);
            L2[c] += thr[c] * sc * tS[c] * w / (4 * Math.PI); F[c] += thr[c] * sc * w; thr[c] *= st;
          }
        }
        if (tg > 0) {   // ground below: its sunlit bounce
          const muG = sun[1] * ((r + d[1] * tg) / RG); T(RG, muG, tS);
          for (let c = 0; c < 3; c++) L2[c] += thr[c] * tS[c] * Math.max(muG, 0) * ALB / Math.PI;
        }
      }
      const o = (j * MW + i) * 3;
      for (let c = 0; c < 3; c++) { const l = L2[c] / N, f = F[c] / N; ms[o + c] = l / Math.max(1e-4, 1 - Math.min(f, 0.999)); }
    }
  }
}
function MS(r, muS, out) {
  const y = Math.max(0, Math.min(1, (r - RG) / (RT - RG - 0.01))) * (MH - 1), x = ((Math.max(-1, Math.min(1, muS)) + 1) / 2) * (MW - 1);
  const j0 = Math.min(MH - 2, Math.floor(y)), i0 = Math.min(MW - 2, Math.floor(x)), fy = y - j0, fx = x - i0;
  for (let c = 0; c < 3; c++) {
    const a = ms[(j0 * MW + i0) * 3 + c], b = ms[(j0 * MW + i0 + 1) * 3 + c], d = ms[((j0 + 1) * MW + i0) * 3 + c], e = ms[((j0 + 1) * MW + i0 + 1) * 3 + c];
    out[c] = (a * (1 - fx) + b * fx) * (1 - fy) + (d * (1 - fx) + e * fx) * fy;
  }
  return out;
}

// ------------------------------------------------------------------ sky-view table (from where you are)
// u: azimuth from the sun, 0..180 deg (the sky is symmetric about the sun's vertical); v: elevation, squeezed so
// the rows crowd around the horizon where the colour changes fastest. RGB radiance per unit sun, A unused; a second
// table holds the transmittance of the whole view ray (what the aerial perspective needs).
export const SW = 64, SH = 72;
const sky = new Float32Array(SW * SH * 4), skyT = new Float32Array(SW * SH * 4);
const skyA = new Float32Array(SW * SH * 4), skyTA = new Float32Array(SW * SH * 4);   // built here a few rows a frame, then swapped in
const phaseR = (c) => (3 / (16 * Math.PI)) * (1 + c * c);
const phaseM = (c) => { const g = MIE_G, k = (3 / (8 * Math.PI)) * ((1 - g * g) * (1 + c * c)) / ((2 + g * g) * Math.pow(1 + g * g - 2 * g * c, 1.5)); return k; };   // Cornette-Shanks
export const elevOf = (v) => { const l = v * 2 - 1; return Math.sign(l) * l * l * (Math.PI / 2); };
function buildSkyView(hKm, muS, j0 = 0, j1 = SH, sky = skyA, skyT = skyTA) {
  const r = RG + Math.max(0.002, hKm), sun = [Math.sqrt(Math.max(0, 1 - muS * muS)), muS, 0], tS = [0, 0, 0], e = [0, 0, 0], m = [0, 0, 0];
  const deg = Math.asin(muS) * 57.2958, tk = Math.max(0, Math.min(1, (4 - deg) / 5)), tw = tk * tk * (3 - 2 * tk), tq = [0, 0, 0];   // the day's sky hands over to the evening's in the minutes round sunset
  for (let j = j0; j < j1; j++) {
    const el = elevOf((j + 0.5) / SH), ce = Math.cos(el), se = Math.sin(el);
    for (let i = 0; i < SW; i++) {
      const az = ((i + 0.5) / SW) * Math.PI, d = [ce * Math.cos(az), se, ce * Math.sin(az)];
      const tg = toSphere(r, se, RG), tt = toSphere(r, se, RT), L = Math.min(tg > 0 ? tg : 1e9, tt > 0 ? tt : 0);
      const cosT = d[0] * sun[0] + d[1] * sun[1], pr = phaseR(cosT), pm = phaseM(cosT);
      const Lr = [0, 0, 0], thr = [1, 1, 1]; const n = 22;
      for (let k = 0; k < n; k++) {
        const t0 = L * (k / n) ** 1.6, t1 = L * ((k + 1) / n) ** 1.6, t = (t0 + t1) / 2, dt = t1 - t0;   // denser steps near you, where the haze is
        const px = d[0] * t, py = r + d[1] * t, pz = d[2] * t, rr = Math.hypot(px, py, pz), hh = rr - RG;
        ext(hh, e); const sr = Math.exp(-hh / RAY_H), sm = Math.exp(-hh / MIE_H) * MIE_S0 * mieK + fogAt(hh) * 0.985;
        const muSp = (px * sun[0] + py * sun[1]) / rr; T(rr, muSp, tS); MS(rr, muSp, m);
        for (let c = 0; c < 3; c++) {
          const sR = RAY[c] * sr, S = tS[c] * (sR * pr + sm * pm) + m[c] * (sR + sm), st = Math.exp(-e[c] * dt);
          Lr[c] += thr[c] * S * (1 - st) / Math.max(e[c], 1e-9); thr[c] *= st;
        }
      }
      if (tw > 0) { twilight(az, el, deg, hKm, tq); for (let c = 0; c < 3; c++) Lr[c] = Lr[c] * (1 - tw) + tq[c] * tw * (el < 0 ? 1 - thr[c] : 1); }   // (towards the ground: only as much as there is air in the way)
      const o = (j * SW + i) * 4; sky[o] = Lr[0]; sky[o + 1] = Lr[1]; sky[o + 2] = Lr[2]; sky[o + 3] = 1;
      skyT[o] = thr[0]; skyT[o + 1] = thr[1]; skyT[o + 2] = thr[2]; skyT[o + 3] = L;
    }
  }
}
// ---- after sunset. What is left then is sunlight that has grazed the ozone layer for hundreds of kilometres: ozone takes the
// yellow and red out of it (Chappuis bands), and the whole vault turns the deep blue of evening - not the pale blue of day,
// which is Rayleigh's. It is strongest with the sun 4 to 8 degrees down, deepens for an hour or more, and ends as the navy of
// night about 17 degrees down. Over the place where the sun went the horizon glows orange, lower and fainter all the time;
// opposite, for the first quarter of an hour, stands the pink belt over the Earth's own shadow. The single-scattering sky
// above knows none of this (it just goes out), so here are the colours themselves, as the eye sees them (sRGB), by the
// sun's height: [sun deg, zenith, horizon, sunset glow, its strength, its height deg, the pink belt's strength]
const TWI = [
  [4.0, [84, 126, 182], [172, 186, 206], [255, 196, 122], 0.55, 12, 0.1],
  [1.0, [70, 110, 168], [150, 166, 192], [255, 178, 100], 0.80, 10, 0.4],
  [-2.0, [54, 92, 150], [126, 148, 182], [255, 166, 92], 0.90, 9, 0.5],
  [-4.5, [34, 69, 126], [86, 118, 163], [240, 140, 82], 0.85, 7.5, 0.25],
  [-8.0, [20, 48, 98], [54, 88, 138], [172, 102, 80], 0.60, 5.0, 0],
  [-11.0, [13, 34, 74], [35, 63, 109], [88, 74, 94], 0.32, 4.5, 0],
  [-14.0, [9, 22, 51], [24, 42, 76], [38, 47, 76], 0.10, 4, 0],
  [-17.5, [7, 13, 31], [16, 26, 49], [16, 26, 49], 0, 4, 0]];
const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
// how far the eye has opened (main.js uses the same, so the colours above come out as they are written)
export const nightOf = (deg) => Math.max(0, Math.min(1, (-deg - 1) / 9));
export function duskExposure(deg) { const n = nightOf(deg); return 2.0 * (1 - n) + 1.25 * n; }
const _tc = [0, 0, 0];
function twilight(az, el, deg, hKm, out) {
  const k = Math.max(-17.5, Math.min(4, deg)); let i = 0; while (i < TWI.length - 2 && TWI[i + 1][0] > k) i++; const A = TWI[i], B = TWI[i + 1], t = (A[0] - k) / (A[0] - B[0]), mx = (a, b) => a + (b - a) * t;
  const e = Math.max(0, el) * 57.2958, hw = Math.exp(-e * (1 + hKm / 14) / 20), g = mx(A[4], B[4]) * Math.exp(-e / mx(A[5], B[5])) * Math.exp(-((az / 1.15) ** 2)) * (el < 0 ? Math.exp(el * 57.2958 / 5) : 1), pk = mx(A[6], B[6]) * Math.max(0, -Math.cos(az)) * Math.exp(-(((e - 11) / 5) ** 2)), sh = mx(A[6], B[6]) * 0.6 * Math.max(0, -Math.cos(az)) * Math.exp(-(((e - 2) / 5) ** 2));
  const PINK = [206, 150, 170];
  for (let c = 0; c < 3; c++) { const z = mx(lin(A[1][c]), lin(B[1][c])), h = mx(lin(A[2][c]), lin(B[2][c])), w = mx(lin(A[3][c]), lin(B[3][c])); let v = z + (h - z) * hw; v *= 1 - 0.45 * sh; v += (lin(PINK[c]) * 0.6 - v) * pk * 0.6; _tc[c] = v + (w - v) * g; }
  // undo the picture's own processing (three.js' neutral tone mapping darkens the shadows), and the exposure
  const m = Math.min(_tc[0], _tc[1], _tc[2]), m1 = m < 0.04 ? Math.sqrt(m / 6.25) : m + 0.04, q = (1 - 0.4 * Math.min(1, Math.max(0, -el * 57.2958 / 9))) / (duskExposure(k) * SUN_E * Math.PI); for (let c = 0; c < 3; c++) out[c] = (_tc[c] - m + m1) * q; return out;
}
// read the sky table on the CPU (for the lighting numbers)
function skyAt(az, el, out) {
  const v = 0.5 + Math.sign(el) * Math.sqrt(Math.abs(el) / (Math.PI / 2)) / 2;
  const i = Math.max(0, Math.min(SW - 1, Math.floor((az / Math.PI) * SW))), j = Math.max(0, Math.min(SH - 1, Math.floor(v * SH)));
  const o = (j * SW + i) * 4; out[0] = sky[o]; out[1] = sky[o + 1]; out[2] = sky[o + 2]; return out;
}

// ------------------------------------------------------------------ the sun from the clock
const tzOf = { WSSS: 8, VIDP: 5.5, KATL: -5, KSTL: -6, KMSP: -6, KDFW: -6, KIAH: -6, KDEN: -7, KPHX: -7, KLAX: -8, KSAN: -8, KSFO: -8, KPDX: -8, KSEA: -8 };   // (the others: US Eastern, -5)
export function sunFromTime(latDeg, lonDeg, localHours, tz, date = new Date()) {
  const start = Date.UTC(date.getUTCFullYear(), 0, 0), doy = Math.floor((date.getTime() - start) / 864e5);
  const g = ((2 * Math.PI) / 365) * (doy - 1 + (localHours - 12) / 24);
  const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const eqt = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const tst = localHours * 60 + eqt + 4 * lonDeg - 60 * tz, ha = ((tst / 4 - 180) * Math.PI) / 180, lat = (latDeg * Math.PI) / 180;
  const cz = Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * Math.cos(decl) * Math.cos(ha), zen = Math.acos(Math.max(-1, Math.min(1, cz)));
  let az = Math.acos(Math.max(-1, Math.min(1, (Math.sin(lat) * Math.cos(zen) - Math.sin(decl)) / (Math.cos(lat) * Math.sin(zen) + 1e-9))));
  az = ha > 0 ? az + Math.PI : Math.PI - az;   // from north, clockwise
  const elv = Math.PI / 2 - zen;
  return new THREE.Vector3(Math.sin(az) * Math.cos(elv), Math.sin(elv), -Math.cos(az) * Math.cos(elv));   // x east, y up, z = -north
}

// ------------------------------------------------------------------ textures and the update loop
let dirty = true, lastMuS = 9, lastH = -9, lastAz = 9, built = false, job = null;
const tex = new THREE.DataTexture(sky, SW, SH, THREE.RGBAFormat, THREE.FloatType);
const texT = new THREE.DataTexture(skyT, SW, SH, THREE.RGBAFormat, THREE.FloatType);
for (const t of [tex, texT]) { t.magFilter = t.minFilter = THREE.LinearFilter; t.wrapS = THREE.ClampToEdgeWrapping; t.wrapT = THREE.ClampToEdgeWrapping; t.generateMipmaps = false; t.needsUpdate = true; }
ATMO.skyTex.value = tex; ATMO.trTex.value = texT;
let linearFloatOK = true;
export function checkFloatLinear(renderer) {   // half the old laptops can't filter float textures: fall back to half floats
  const gl = renderer.getContext(); linearFloatOK = !!gl.getExtension('OES_texture_float_linear');
  if (!linearFloatOK) {
    for (const [t, src] of [[tex, sky], [texT, skyT]]) { t.image.data = new Uint16Array(src.length); t.type = THREE.HalfFloatType; t._src = src; t.needsUpdate = true; }
  }
}
function upload() {
  for (const t of [tex, texT]) {
    if (t._src) { const d = t.image.data; for (let i = 0; i < d.length; i++) d[i] = THREE.DataUtils.toHalfFloat(t._src[i]); }
    t.needsUpdate = true;
  }
}

export const LIGHT = { sun: [1, 1, 1], sky: [0.4, 0.45, 0.52], elev: 0.5, night: 0, lum: 0.4 };
const NIGHT_SKY = [0.016, 0.021, 0.036], NIGHT_FOG = [0.010, 0.014, 0.026], NIGHT_GND = [0.015, 0.015, 0.018];
// sunDir: where the sun is (world frame); hKm: the camera's height. Rebuilds what changed, then sets the shared
// lighting numbers. Cheap when nothing moved.
export function updateAtmosphere(U, sunDir, hKm) {
  if (!Number.isFinite(hKm)) hKm = 0;
  if (!built) { buildTransmittance(); buildMultiScatter(); built = true; }
  if (dirty) { buildTransmittance(); buildMultiScatter(); }
  const muS = Math.max(-1, Math.min(1, sunDir.y)), az = Math.atan2(sunDir.z, sunDir.x);
  ATMO.sunAz.value = az; ATMO.camH.value = hKm;
  // the sky table is rebuilt in slices of rows over several frames (a few ms each, no hitch on slow laptops); the
  // first build, a big jump (time slider, weather) is done at once
  const want = dirty || Math.abs(muS - lastMuS) > 0.0025 || Math.abs(hKm - lastH) > Math.max(0.08, lastH * 0.08);
  const big = !job && (dirty || Math.abs(muS - lastMuS) > 0.03 || lastH < -1);
  let moved = false;
  if (big) { buildSkyView(hKm, muS); sky.set(skyA); skyT.set(skyTA); upload(); lastMuS = muS; lastH = hKm; moved = true; }
  else if (want && !job) job = { hKm, muS, j: 0 };
  if (job) { const j1 = Math.min(SH, job.j + 12); buildSkyView(job.hKm, job.muS, job.j, j1); job.j = j1;
    if (j1 >= SH) { sky.set(skyA); skyT.set(skyTA); upload(); lastMuS = job.muS; lastH = job.hKm; job = null; moved = true; } }
  dirty = false; lastAz = az;
  if (!moved) return false;
  // the light every material uses
  const r = RG + Math.max(0.002, hKm), tS = T(r, muS, [0, 0, 0]);
  const elev = Math.asin(muS), soft = Math.max(0, Math.min(1, (elev + 0.0093) / 0.0186));   // the disc sinking below the horizon
  // irradiance from the sky on an upward face (and the horizontal glow for the haze colour)
  const E = [0, 0, 0], H = [0, 0, 0], s = [0, 0, 0]; let wsum = 0;
  for (let j = 0; j < 12; j++) {
    const el = ((j + 0.5) / 12) * (Math.PI / 2), w = Math.cos(el) * Math.sin(el);   // cos-weighted, solid-angle
    for (let i = 0; i < 16; i++) { skyAt(((i + 0.5) / 16) * Math.PI, el, s); for (let c = 0; c < 3; c++) E[c] += s[c] * w; }
    wsum += w * 16;
  }
  { const i0 = Math.round(7 * Math.max(0, Math.min(1, (2 - elev * 57.2958) / 4)));   // (in the evening the haze has the colour of the sky away from the sunset: blue all round, not pink)
    for (let i = i0; i < 16; i++) { skyAt(((i + 0.5) / 16) * Math.PI, 0.02, s); for (let c = 0; c < 3; c++) H[c] += s[c] / (16 - i0); } }
  const night = nightOf(elev * 180 / Math.PI);   // the lamps' world: from 1 deg below the horizon to 10
  for (let c = 0; c < 3; c++) {
    const sun = SUN_E * tS[c] * soft, skyE = SUN_E * Math.PI * (E[c] / wsum);
    LIGHT.sun[c] = sun; LIGHT.sky[c] = skyE + NIGHT_SKY[c] * night;
  }
  // what the evening sky lights turns blue-grey, not blue: the eye, used to the blue all round, takes half of it away again
  { const q = Math.max(0, Math.min(1, (4 - elev * 57.2958) / 5)) * 0.55, g = 0.2126 * LIGHT.sky[0] + 0.7152 * LIGHT.sky[1] + 0.0722 * LIGHT.sky[2]; for (let c = 0; c < 3; c++) LIGHT.sky[c] += (g * [0.97, 1.0, 1.10][c] - LIGHT.sky[c]) * q; }
  U.sunCol.value.setRGB(...LIGHT.sun); U.skyCol.value.setRGB(...LIGHT.sky);
  // the ground's bounce: its albedo times the light falling on it
  U.gndCol.value.setRGB(...[0, 1, 2].map((c) => 0.2 * (LIGHT.sun[c] * Math.max(0, muS) + LIGHT.sky[c]) + NIGHT_GND[c] * night));
  U.fogCol.value.setRGB(...[0, 1, 2].map((c) => SUN_E * Math.PI * H[c] + NIGHT_FOG[c] * night));
  ATMO.sunDisc.value.set(tS[0] * soft, tS[1] * soft, tS[2] * soft);
  { const rc = RG + Math.max(2.4, hKm), tc = T(rc, muS, [0, 0, 0]), dip = Math.acos(RG / rc), sc = Math.max(0, Math.min(1, (elev + dip + 0.0093) / 0.0186));
    ATMO.cloudSun.value.setRGB(SUN_E * tc[0] * sc, SUN_E * tc[1] * sc, SUN_E * tc[2] * sc); }
  LIGHT.elev = elev; LIGHT.night = night;
  LIGHT.lum = 0.2126 * (LIGHT.sun[0] * Math.max(0, muS) + LIGHT.sky[0]) + 0.7152 * (LIGHT.sun[1] * Math.max(0, muS) + LIGHT.sky[1]) + 0.0722 * (LIGHT.sun[2] * Math.max(0, muS) + LIGHT.sky[2]);
  return true;
}
export const TZ = tzOf;

// GLSL shared by the sky dome and the aerial perspective
export const ATMO_GLSL = /* glsl */`
uniform sampler2D skyTex, trTex; uniform float sunAz, camH, mieK, fogE, fogH;
vec2 skyUV(vec3 d){
  float el = asin(clamp(d.y, -1.0, 1.0)), az = abs(atan(d.z, d.x) - sunAz); az = az > 3.14159265 ? 6.2831853 - az : az;
  float v = 0.5 + sign(el) * sqrt(abs(el) / 1.5707963) * 0.5;
  return vec2(az / 3.14159265 * (1.0 - 1.0 / ${SW}.0) + 0.5 / ${SW}.0, v * (1.0 - 1.0 / ${SH}.0) + 0.5 / ${SH}.0);
}
uniform float ovc; uniform vec3 ovcCol;
vec3 deck(vec3 c, vec3 d){ return ovc > 0.0 ? mix(c, ovcCol * (0.82 + 0.38 * max(d.y, 0.0)), ovc) : c; }
vec3 skyRad(vec3 d){ return deck(texture2D(skyTex, skyUV(d)).rgb * ${(SUN_E * Math.PI).toFixed(4)}, d); }
// aerial perspective: the haze and blue between you and a surface. The sky table holds the light scattered into
// the whole view ray and that ray's transmittance; a surface d km away gets the share of it that lies in front of
// it, worked out from the air's density along the slant (exponential in height, Rayleigh and haze separately)
vec3 odSlant(float h0, float dy, float d){   // optical depth (per colour) over d km from height h0 km, climbing dy per km
  vec3 R = vec3(${RAY.map((x) => x.toFixed(6)).join(', ')});
  float ma = ${(MIE_S0 + MIE_A0).toFixed(6)} * mieK;
  float kr = abs(dy) > 1e-4 ? ${RAY_H.toFixed(1)} * (1.0 - exp(-dy * d / ${RAY_H.toFixed(1)})) / dy : d;
  float km = abs(dy) > 1e-4 ? ${MIE_H.toFixed(1)} * (1.0 - exp(-dy * d / ${MIE_H.toFixed(1)})) / dy : d;
  float kf = abs(dy) > 1e-4 ? fogH * (1.0 - exp(-dy * d / fogH)) / dy : d;
  return R * exp(-h0 / ${RAY_H.toFixed(1)}) * kr + vec3(ma) * exp(-h0 / ${MIE_H.toFixed(1)}) * km + vec3(fogE * exp(-h0 / fogH) * kf);
}
vec3 aerial(vec3 c, vec3 wp, vec3 cam){
  vec3 v = wp - cam; float dm = length(v); vec3 d = v / max(dm, 1e-3); float dk = dm * 0.001;
  vec2 uv = skyUV(d); vec4 tr = texture2D(trTex, uv); vec3 Lfull = deck(texture2D(skyTex, uv).rgb * ${(SUN_E * Math.PI).toFixed(4)}, d);
  vec3 Td = exp(-odSlant(max(camH, 0.0), d.y, dk)), Tf = tr.rgb;
  vec3 share = clamp((1.0 - Td) / max(1.0 - Tf, vec3(1e-4)), 0.0, 1.0);
  return c * Td + Lfull * share;
}
`;
