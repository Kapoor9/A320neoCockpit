// Weather: clear, overcast or rain. Each sets the cloud deck (cover, base, tops), the visibility (the haze in the
// physical atmosphere), and the rain. The ground gets wet over a minute of rain and dries over a few minutes after.
// The falling rain, its splashes and the tyre spray are in rain.js, the water on the windshield in cockpit/wipers.js.
import { U } from './shade.js';
import { CLOUD } from './clouds.js';
import { setVisibility, setFog, LIGHT } from './atmosphere.js';
import { Rain } from './rain.js';

export const WX = {
  clear: { cov: 0.42, base: 1600, top: 3300, vis: 70, rain: 0, wkt: 8, gust: 2, label: 'Clear' },
  overcast: { cov: 0.88, base: 900, top: 2700, vis: 22, rain: 0, wkt: 14, gust: 5, label: 'Overcast' },
  rain: { cov: 0.97, base: 550, top: 3200, vis: 6, rain: 1, wkt: 18, gust: 9, label: 'Rain' },
  fog: { cov: 0.0, base: 1600, top: 3300, vis: 25, fog: 0.35, rain: 0, wkt: 3, gust: 1, label: 'Fog (CAT III)' },   // 350 m: the approach lights before the runway
};
export const RAIN_U = { rainAmt: { value: 0 } };   // for the windshield drops

export class Weather {
  constructor(world) {
    this.world = world; this.mode = 'clear'; this.cur = { ...WX.clear }; this.rainVis = 0;
    this.fallRain = new Rain(world);   // streaks, splashes and tyre spray (rain.js)
  }
  set(mode) { if (WX[mode]) this.mode = mode; }
  update(dt, speed = 0, own = null) {
    const T = WX[this.mode], c = this.cur, k = Math.min(1, dt / 6);   // change over a few seconds
    for (const key of ['cov', 'base', 'top', 'vis', 'rain', 'wkt', 'gust']) c[key] += (T[key] - c[key]) * k;
    CLOUD.coverage = c.cov; CLOUD.base = c.base; CLOUD.top = c.top;
    const cu = this.world.clouds?.u; if (cu) { cu.cCov.value = c.cov; cu.cBase.value = c.base; cu.cTop.value = c.top; }
    // haze and fog change the atmosphere tables (a costly rebuild): only in a few steps, not every frame
    if (Math.abs(c.vis - (this._vis ?? -1)) > Math.max(0.3, c.vis * 0.25) || (Math.abs(c.vis - T.vis) < 0.05 && this._vis !== T.vis)) { this._vis = c.vis; setVisibility(c.vis); }
    const fogT = T.fog || 0; if (this._fog !== fogT) { this._fog = fogT; setFog(fogT); U.fogDen.value = fogT ? 2.13 / (fogT * 1000) : 0.00019; }   // fog arrives at once (and lights glow in it at night)
    // the ground: wet in about a minute of rain, dry in about four
    U.wet.value = Math.max(0, Math.min(1, U.wet.value + (c.rain > 0.5 ? dt / 60 : -dt / 240)));
    // wind from about 300 degrees (the usual for these airports' main runways is near), with smooth gusts and
    // a slow wander in direction; NED velocity of the air for the flight model. Weaker near the ground.
    this.t = (this.t || 0) + dt; const t = this.t;
    const g = (Math.sin(t * 0.31) * 0.5 + Math.sin(t * 0.83 + 1.7) * 0.3 + Math.sin(t * 1.9 + 0.4) * 0.2) * 0.5 + 0.5;
    const kt = (c.wkt ?? 8) + (c.gust ?? 2) * g, dirFrom = (300 + 12 * Math.sin(t * 0.05)) * Math.PI / 180, ms = kt * 0.5144;
    const hAgl = Math.max(0, U.camPos.value.y), shear = Math.min(1, 0.55 + 0.45 * Math.log10(1 + hAgl / 10) / 2);
    this.windNED = [-Math.cos(dirFrom) * ms * shear, -Math.sin(dirFrom) * ms * shear, 0]; this.windKt = kt; this.windFrom = dirFrom * 180 / Math.PI;
    U.rain.value = c.rain; RAIN_U.rainAmt.value = c.rain;
    // under a thick deck there is no sun in the sky and no golden glow in the haze: an even grey, a little brighter overhead
    // (above the clouds it is the open sky again)
    { const y = U.camPos.value.y, ab = Math.min(1, Math.max(0, (y - c.base) / Math.max(200, c.top - c.base))), L = LIGHT.sky, l = (0.2126 * L[0] + 0.7152 * L[1] + 0.0722 * L[2]) * (1 - LIGHT.night) * (1 - 0.25 * c.rain);
      U.ovc.value = Math.min(1, Math.max(0, (c.cov - 0.8) / 0.16)) * 0.96 * (1 - ab) * (1 - LIGHT.night); U.ovcCol.value.setRGB(l * 0.58, l * 0.615, l * 0.655); }
    this.fallRain.update(dt, c.rain, this.windNED, own);
  }
}
