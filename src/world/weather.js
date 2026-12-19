// Weather: clear, overcast or rain. Each sets the cloud deck (cover, base, tops), the visibility (the haze in the
// physical atmosphere), and the rain. The ground gets wet over a minute of rain and dries over a few minutes after.
// Rain itself: streaks falling round the camera, slanted by the wind and by your speed, lit by the sky and, at
// night, by your landing and taxi lights; drops on the windshield (glass.js) running back as you speed up.
import * as THREE from 'three';
import { U } from './shade.js';
import { CLOUD } from './clouds.js';
import { setVisibility, setFog } from './atmosphere.js';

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
    // rain streaks: a box of short lines round the camera, moved in the shader (one draw call)
    const n = 2600, pos = new Float32Array(n * 2 * 3), seed = new Float32Array(n * 2 * 4);
    for (let i = 0; i < n; i++) { const s = [Math.random(), Math.random(), Math.random(), Math.random()];
      for (let e = 0; e < 2; e++) { pos.set([0, e, 0], (i * 2 + e) * 3); seed.set(s, (i * 2 + e) * 4); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('seed', new THREE.BufferAttribute(seed, 4));
    this.u = { time: U.time, camPos: U.camPos, amt: { value: 0 }, wind: { value: new THREE.Vector3(3, -9, 1) }, skyCol: U.skyCol, fogCol: U.fogCol, night: U.night,
      olPos: U.olPos, olCol: U.olCol, spPos: U.spPos, spCol: U.spCol, spDir: U.spDir, olOn: U.olOn };
    const m = new THREE.ShaderMaterial({ uniforms: this.u, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */`attribute vec4 seed; uniform float time, amt; uniform vec3 camPos, wind; varying float vA; varying vec3 vP;
        void main(){
          float B = 26.0;   // a 52 m box round the camera
          vec3 p = vec3(seed.x, fract(seed.y - time * (-wind.y) / (2.0 * B) * (0.85 + 0.3 * seed.w)), seed.z) * 2.0 * B - B;
          vec3 base = camPos + mod(p - camPos, 2.0 * B) - B;   // wrapped round the camera
          vec3 dir = normalize(wind); float len = 0.55 + 0.35 * seed.w;
          vec3 wp = base + dir * len * position.y;
          vA = step(seed.w, amt) * (1.0 - smoothstep(10.0, B, distance(base, camPos))) * (0.35 + 0.65 * position.y);
          vP = wp; gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
        }`,
      fragmentShader: /* glsl */`uniform vec3 skyCol, fogCol; uniform float night, olOn; uniform vec3 spPos[6]; uniform vec3 spCol[6]; uniform vec3 spDir[6];
        varying float vA; varying vec3 vP;
        void main(){
          vec3 c = (skyCol * 0.5 + fogCol * 0.35) * 0.35;
          // the landing / taxi beams light the drops in them (bright streaks in the beam, as on a night approach)
          if (olOn > 0.5) for (int i = 0; i < 6; i++) { vec3 L = spPos[i] - vP; float d2 = dot(L, L) + 1.0; float cs = dot(-L * inversesqrt(d2), spDir[i]); c += spCol[i] * smoothstep(0.9, 0.99, cs) / d2 * 0.02; }
          gl_FragColor = vec4(c * vA, 1.0);
        }` });
    this.mesh = new THREE.LineSegments(g, m); this.mesh.frustumCulled = false; this.mesh.visible = false; this.mesh.renderOrder = 30;
    world.scene.add(this.mesh);
  }
  set(mode) { if (WX[mode]) this.mode = mode; }
  update(dt, speed = 0) {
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
    this.u.amt.value = c.rain; this.mesh.visible = c.rain > 0.02;
    // the streaks slant with the wind and stream past as you move
    const f = this.world.own?.matrixWorld; if (f) { const fwd = new THREE.Vector3().setFromMatrixColumn(f, 2).multiplyScalar(-1); this.u.wind.value.set(2.5, -9.0, 0.8).addScaledVector(fwd, -Math.min(speed, 90) * 0.9); }
  }
}
