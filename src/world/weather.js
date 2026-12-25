// Weather: clear, overcast or rain. Each sets the cloud deck (cover, base, tops), the visibility (the haze in the
// physical atmosphere), and the rain.
// Rain is one number, millimetres an hour, on the meteorologists' scale (light under 2.6, moderate to 7.6, heavy to 50,
// a downpour above). Everything follows from it: how many drops and how big (they grow with the rate, and bigger ones
// fall faster), how far you see through them (V = 10.7 R^-0.63 km), how gusty and dark it is, how fast the ground
// darkens, and how much water stands on it once the drains can't keep up.
// The falling rain, its splashes and the tyre spray are in rain.js, the water on the windshield in cockpit/wipers.js.
import { U } from './shade.js';
import { CLOUD } from './clouds.js';
import { setVisibility, setFog, setRainVis, LIGHT } from './atmosphere.js';
import { Rain } from './rain.js';
import { PLACE, FLOW, onAirport } from './airport.js';

export const WX = {
  clear: { cov: 0.30, base: 1150, top: 4950, vis: 70, rain: 0, wkt: 8, gust: 2, label: 'Clear' },
  cloudy: { cov: 0.66, base: 1000, top: 4800, vis: 60, rain: 0, wkt: 11, gust: 4, label: 'Cloudy' },   // broken cloud in layers: heaps, sheets and gaps
  overcast: { cov: 0.90, base: 900, top: 4100, vis: 22, rain: 0, wkt: 14, gust: 5, label: 'Overcast' },
  rain: { cov: 0.97, base: 550, top: 4200, vis: 6, rain: 1, wkt: 18, gust: 9, label: 'Rain' },
  fog: { cov: 0.0, base: 1150, top: 4950, vis: 25, fog: 0.35, rain: 0, wkt: 3, gust: 1, label: 'Fog (CAT III)' },   // 350 m: the approach lights before the runway
};
let WIND1 = null, WIND0 = null;   // where it blows from here; the wind you are in, turning towards it over a few minutes when you come to another airport
onAirport(() => { WIND1 = PLACE.flows[FLOW].wind.reduce((a, b) => a + b, 0) / 2; WIND0 ??= WIND1; });
export const RAIN_U = { rainAmt: { value: 0 }, mmh: { value: 0 } };   // for the windshield drops: strength (1 at 7 mm/h, 0.35 drizzle .. 3 downpour)

// ---- the two sliders' scales
export const rainRate = (s) => (s <= 0.01 ? 0 : 0.4 * Math.pow(300, Math.min(1, s)));   // 0..1 -> mm/h, 0.4 .. 120
export const rainName = (R) => (R <= 0 ? 'none' : R < 1 ? 'drizzle' : R < 2.6 ? 'light' : R < 7.6 ? 'moderate' : R < 50 ? 'heavy' : 'downpour');
export const groundName = (g) => (g < 0.04 ? 'dry' : g < 0.33 ? 'damp' : g < 0.46 ? 'wet' : g < 0.74 ? 'puddles' : 'standing water');
const strength = (R) => (R > 0 ? Math.min(3, Math.pow(R / 7, 0.39)) : 0), clamp01 = (x) => Math.min(1, Math.max(0, x));
// ground 0..1 <-> how dark the surface is (wet) and how much water lies on it (pool)
const WETTEST = 0.42, toWet = (g) => clamp01(g / WETTEST), toPool = (g) => clamp01((g - 0.36) / 0.64);
const soakOf = (R) => (R > 0 ? Math.min(1, 0.55 + 0.32 * Math.sqrt(R / 2.5)) : 0), lieOf = (R) => (R > 0 ? clamp01(0.52 * Math.pow(R / 7, 0.33) - 0.13) : 0);

export class Weather {
  constructor(world) {
    this.world = world; this.mode = 'clear'; this.cur = { ...WX.clear }; this.rainVis = 0; this.rainS = 0.47; this.groundSet = null; this.I = 0;   // rainS: the Rain slider (0.47: a moderate 6 mm/h); groundSet: the Ground slider when you hold it yourself
    this.fallRain = new Rain(world);   // streaks, splashes and tyre spray (rain.js)
  }
  set(mode) { if (WX[mode]) { this.mode = mode; this.cover = null; } }
  // how much cloud, 0..1, over the preset's own (null: the preset's). It can't rain from an open sky: never under 0.8 then
  setCover(v) { this.cover = v === null ? null : Math.min(1, Math.max(0, v)); }
  // how hard it rains, 0..1. From dry weather, asking for rain brings the rain clouds with it; none stops it
  setRain(s) { if (s > 0.01) { this.rainS = Math.min(1, s); if (!WX[this.mode].rain) this.set('rain'); } else if (WX[this.mode].rain) this.set('overcast'); }
  get rainNow() { return WX[this.mode].rain ? this.rainS : 0; }
  get rateNow() { return rainRate(this.rainNow); }
  // how wet the ground is, 0..1: yours, or (null) as the rain leaves it
  setGround(g) { this.groundSet = g === null ? null : clamp01(g); }
  get groundNow() { const w = U.wet.value, p = U.pool.value; return Math.max(w * WETTEST, p > 0.05 ? 0.36 + 0.64 * p : 0); }
  get coverNow() { const c = this.cover ?? WX[this.mode].cov; return WX[this.mode].rain ? Math.max(0.8, c) : c; }
  // at once as this weather would leave it (choosing the conditions of a replay: no waiting for the ground to soak or dry)
  settle() { const R = this.rateNow; this.I = strength(R); const T = WX[this.mode]; Object.assign(this.cur, { cov: this.coverNow, base: R > 0 ? 640 - 90 * Math.min(2, this.I) : T.base, top: T.top }); if (this.groundSet === null) { U.wet.value = soakOf(R); U.pool.value = lieOf(R); } else { U.wet.value = toWet(this.groundSet); U.pool.value = toPool(this.groundSet); } }
  update(dt, speed = 0, own = null) {
    const T = { ...WX[this.mode], cov: this.coverNow }, R = this.rateNow, I0 = strength(R);
    if (R > 0) { T.vis = Math.min(9, Math.max(0.6, 10.7 * Math.pow(R, -0.63))); T.wkt = 9 + 4.5 * I0; T.gust = 3 + 5 * I0; T.base = 640 - 90 * Math.min(2, I0); }
    const c = this.cur, k = Math.min(1, dt / 6);   // change over a few seconds
    for (const key of ['cov', 'base', 'top', 'vis', 'rain', 'wkt', 'gust']) c[key] += (T[key] - c[key]) * k;
    CLOUD.coverage = c.cov; CLOUD.base = c.base; CLOUD.top = c.top;
    // haze and fog change the atmosphere tables (a costly rebuild): only in a few steps, not every frame
    // rain falls out of the bottom of the cloud: it thins as you climb into it, and above there is none, and the air is clear
    const y0 = U.camPos.value.y, up = Math.min(1, Math.max(0, (y0 - c.base) / Math.max(150, (c.top - c.base) * 0.30))), wet = this.I * (1 - up * up * (3 - 2 * up));
    this.above = this.above ? y0 > c.base + (c.top - c.base) * 0.25 : y0 > c.base + (c.top - c.base) * 0.35;   // (the change of air happens out of sight, in the thick of the cloud)
    if (this.above !== this._ab) { this._ab = this.above; if (T.vis < 60 && T.cov > 0.8) { c.vis = this.above ? 60 : T.vis; } }
    const visT = this.above && T.cov > 0.8 ? 60 : T.vis; if (visT !== T.vis) c.vis = visT;
    if (Math.abs(c.vis - visT) < 0.05) c.vis = visT;   // arrived. (Left creeping up on it, the whole sky was rebuilt every frame for minutes: 90 ms each)
    if (Math.abs(c.vis - (this._vis ?? -1)) > Math.max(0.3, c.vis * 0.25) || (Math.abs(c.vis - visT) < 0.05 && this._vis !== visT)) { this._vis = c.vis; if (T.fog) setVisibility(c.vis); else if (R > 0 && !this.above) { setRainVis(c.vis); this._rv = true; } else { if (this._rv) { this._rv = false; setFog(0); } setVisibility(c.vis); } }
    const fogT = T.fog || 0; if (this._fog !== fogT) { this._fog = fogT; if (R > 0 && !this.above) { setRainVis(c.vis); this._rv = true; } else { setFog(fogT); this._rv = false; } U.fogDen.value = fogT ? 2.13 / (fogT * 1000) : 0.00019; }   // fog arrives at once (and lights glow in it at night)
    // it never falls evenly: it swells and eases over half a minute or so
    { const t = this.t || 0, puls = 1 + 0.16 * Math.sin(t * 0.21) + 0.10 * Math.sin(t * 0.53 + 1.3); this.I += (I0 * puls - this.I) * Math.min(1, dt / 2.5); if (this.I < 0.004) this.I = 0; }
    // the ground. The surface soaks through in seconds under a downpour, in minutes of drizzle (which never gets further
    // than damp); water then stands in the low spots, deeper and wider the harder it rains, and drains when it eases
    if (this.groundSet !== null) { const k2 = 1 - Math.exp(-dt / 0.8); U.wet.value += (toWet(this.groundSet) - U.wet.value) * k2; U.pool.value += (toPool(this.groundSet) - U.pool.value) * k2; }
    else {
      const soak = soakOf(R), lie = lieOf(R), W = U.wet.value, P = U.pool.value;
      if (W < soak) U.wet.value = Math.min(soak, W + dt / Math.min(400, 60 * Math.pow(7 / R, 0.7))); else if (P < 0.06) U.wet.value = Math.max(soak, W - dt / 420);
      const k2 = P < lie ? (W > 0.6 ? 1 - Math.exp(-dt / Math.min(300, 75 * Math.pow(7 / R, 0.6))) : 0) : 1 - Math.exp(-dt / 110); U.pool.value = P + (lie - P) * k2; if (U.pool.value < 0.004) U.pool.value = 0;
    }
    // wind from the direction of today's runways (airport.js: aircraft take off and land into it), with smooth gusts and
    // a slow wander in direction; NED velocity of the air for the flight model. Weaker near the ground.
    this.t = (this.t || 0) + dt; const t = this.t;
    if (WIND0 !== WIND1) { const e = ((WIND1 - WIND0 + 540) % 360) - 180, m = dt * 0.9 * (this.fast || 1); WIND0 = Math.abs(e) <= m ? WIND1 : WIND0 + Math.sign(e) * m; }
    const g = (Math.sin(t * 0.31) * 0.5 + Math.sin(t * 0.83 + 1.7) * 0.3 + Math.sin(t * 1.9 + 0.4) * 0.2) * 0.5 + 0.5;
    const kt = (c.wkt ?? 8) + (c.gust ?? 2) * g, dirFrom = (WIND0 + 12 * Math.sin(t * 0.05)) * Math.PI / 180, ms = kt * 0.5144;
    const hAgl = Math.max(0, U.camPos.value.y), shear = Math.min(1, 0.55 + 0.45 * Math.log10(1 + hAgl / 10) / 2);
    this.windNED = [-Math.cos(dirFrom) * ms * shear, -Math.sin(dirFrom) * ms * shear, 0]; this.windKt = kt; this.windFrom = dirFrom * 180 / Math.PI;
    U.rain.value = this.I; RAIN_U.rainAmt.value = wet; RAIN_U.mmh.value = R;
    // under a thick deck there is no sun in the sky and no golden glow in the haze: an even grey, a little brighter overhead
    // (above the clouds it is the open sky again)
    { const y = U.camPos.value.y, ab = Math.min(1, Math.max(0, (y - c.base) / Math.max(200, c.top - c.base))), L = LIGHT.sky, l = (0.2126 * L[0] + 0.7152 * L[1] + 0.0722 * L[2]) * (1 - LIGHT.night) * (1 - Math.min(0.40, 0.10 + 0.11 * this.I) * Math.min(1, this.I * 3));
      U.ovc.value = Math.min(1, Math.max(0, (c.cov - 0.8) / 0.16)) * 0.96 * (1 - ab) * (1 - LIGHT.night); U.ovcCol.value.setRGB(l * 0.58, l * 0.615, l * 0.655); }
    this.fallRain.update(dt, wet, this.windNED, own);
  }
}
