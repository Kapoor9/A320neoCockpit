// Analytic sky occlusion for the flight deck.
// Sim cockpits look real largely because each point only receives the sky light that can actually reach it
// through the windows (MSFS bakes this as "sky occlusion"). Without it every surface picks up the full blue
// sky as ambient light and reflections, which flattens the cockpit and leaks light into footwells.
// Here every cockpit material gets a small shader hook that estimates, per pixel, how much of the sky is
// visible through the windshield and side windows (a form-factor sum over the window openings, with the
// glareshield and sills as occluders), and scales the ambient/environment light and reflections by it.
import * as THREE from 'three';

// 0 by day .. 1 at night. At night the reflections are of the cockpit's own lamps and screens (main.js nightEnv), which
// reach everywhere, so the window-sky occlusion lets go of them
export const NIGHT_U = { value: 0 };
// daylight that has bounced round the flight deck (0 at night), and the two ceiling dome lamps (captain's, first officer's)
export const DAYLIFT = { value: 0 }, DOME_U = { value: new THREE.Vector2() };
const GLSL = /* glsl */`
#ifndef NIGHT_K
#define NIGHT_K
uniform float uNightK;
#endif
varying vec3 vSkyP;
float aperture(vec3 p, vec3 n, vec3 c, vec3 m, float A) {
  vec3 d = c - p; float r2 = dot(d, d); d *= inversesqrt(r2);
  return A * max(dot(n, d), 0.0) * max(dot(m, -d), 0.0) / (3.14159 * r2 + A);
}
float glareBlock(vec3 p, vec3 c) {   // the glareshield cap (y ~0.95, rear edge z ~0.33) shades everything below it
  float t = (0.95 - p.y) / max(c.y - p.y, 1e-3); float zc = p.z + t * (c.z - p.z); float xc = abs(p.x + t * (c.x - p.x));
  return mix(mix(smoothstep(0.26, 0.4, zc), 1.0, smoothstep(0.82, 0.94, xc)), 1.0, smoothstep(0.9, 0.95, p.y));
}
float skyVis(vec3 p, vec3 n) {
  if (length(p - vec3(0.0, 1.0, 0.6)) > 4.0) return 1.0;   // outside world: unoccluded
  float F = 0.0;
  for (int s = -1; s <= 1; s += 2) {
    float sx = float(s);
    vec3 cw = vec3(sx * 0.437, 1.129, 0.167), mw = normalize(vec3(-sx * 0.35, -0.55, 0.76));
    F += aperture(p, n, cw, mw, 0.45) * glareBlock(p, cw);
    float sill = smoothstep(0.55, 0.82, p.y) * 0.8 + 0.2 * step(abs(p.x), 0.6);
    F += aperture(p, n, vec3(sx * 0.98, 1.1, 0.72), vec3(-sx, 0.0, 0.0), 0.25) * sill;
    F += aperture(p, n, vec3(sx * 0.98, 1.1, 1.33), vec3(-sx, 0.0, 0.0), 0.25) * sill;
  }
  // surfaces facing down (overhead, glareshield underside) see the sunlit pedestal, seats and floor: bounce light
  return clamp(F * 4.5 + max(-n.y, 0.0) * 0.85 * smoothstep(1.0, 1.35, p.y), 0.0, 1.0);
}
// what a satin or glossy surface mirrors: does the reflected ray leave through a window (blurred by the roughness)?
float softBox(vec3 p, vec3 r, vec3 c, vec3 u, vec3 v, float hu, float hv, float b) {
  vec3 n = cross(u, v); float d = dot(r, n), t = dot(c - p, n) / (abs(d) < 1e-3 ? 1e-3 : d); if (t < 0.0) return 0.0;
  vec3 q = p + r * t - c; float k = 0.012 + b * t; vec2 a = vec2(hu, hv) - abs(vec2(dot(q, u), dot(q, v)));
  vec2 s = smoothstep(vec2(-k), vec2(k), a); return s.x * s.y * min(1.0, (hu * hv) / (k * k * 0.6 + hu * hv * 0.6)); }
float windowMirror(vec3 p, vec3 r, float rough) { float o = 0.0, b = rough * rough * 1.15;
  for (int s = -1; s <= 1; s += 2) { float sx = float(s); o += softBox(p, r, vec3(sx * 0.4372, 1.1288, 0.1670), vec3(sx * 0.8538, 0.0500, 0.5183), vec3(sx * -0.3729, 0.7535, 0.5415), 0.4747, 0.2706, b); o += softBox(p, r, vec3(sx * 1.0200, 1.0960, 0.7280), vec3(sx * 0.5270, -0.0909, 0.8450), vec3(sx * -0.2822, 0.9191, 0.2749), 0.2660, 0.2700, b); o += softBox(p, r, vec3(sx * 1.2620, 1.0780, 1.3080), vec3(sx * 0.2734, -0.0189, 0.9617), vec3(sx * -0.3639, 0.9235, 0.1216), 0.2480, 0.2660, b); }
  return min(o, 1.0); }
uniform float uRoom; uniform vec2 uDome;
float underHood(vec3 p, vec3 n) { return smoothstep(0.1, 0.5, n.z) * (1.0 - smoothstep(0.17, 0.27, p.z)) * (1.0 - smoothstep(0.72, 0.84, abs(p.x))) * (1.0 - smoothstep(0.93, 0.97, p.y)); }
float roomLight(vec3 p, vec3 n) {   // broad light from the windscreen and side windows after a bounce or two; dim low down and up under the hood
  vec3 a = normalize(vec3(p.x * 0.4, 1.25, 0.0) - p), l = normalize(vec3(-1.0, 1.2, 0.95) - p), r = normalize(vec3(1.0, 1.2, 0.95) - p);
  float k = 0.12 + 0.36 * max(0.0, dot(n, a)) + 0.40 * (max(0.0, dot(n, l)) + max(0.0, dot(n, r))) + 0.08 * n.y;
  k *= mix(0.2, 1.0, smoothstep(0.08, 0.6, p.y));                                                            // floor
  k *= mix(0.3, 1.0, smoothstep(0.1, 0.42, p.z + max(0.0, p.y - 0.42) * 2.2));                               // footwells
  k *= 1.0 - 0.62 * underHood(p, n) * smoothstep(0.66, 0.9, p.y);                    // under the glareshield
  return max(0.0, k);
}
float overheadLight(vec3 n) {   // the overhead faces down and forward: it sees the sunlit seats, floor and glareshield
  float k = max(0.0, 0.5 + 0.34 * dot(n, normalize(vec3(0.0, -0.55, -0.8))) - 0.2 * n.y); return k * k * 0.85;
}
vec3 domeLight(vec3 p, vec3 n) {   // two frosted lamps in the ceiling each side of the overhead: wide, soft, almost shadowless
  float e = 0.0;
  for (int s = 0; s < 2; s++) { float lv = s == 0 ? uDome.x : uDome.y; if (lv <= 0.0) continue;
    vec3 d = vec3(s == 0 ? -0.46 : 0.46, 1.74, 1.29) - p; float r2 = dot(d, d); d *= inversesqrt(r2 + 1e-4);
    e += lv * (max(0.0, dot(n, d) * 0.8 + 0.2) * max(0.0, d.y * 0.85 + 0.15) / (0.42 + r2) + 0.10 + 0.05 * max(0.0, -n.y)); }   // direct, then what comes back off walls, seats and floor
  e *= 1.0 - 0.45 * underHood(p, n) * smoothstep(0.76, 0.92, p.y);
  return e * mix(0.35, 1.0, smoothstep(0.05, 0.5, p.y)) * vec3(1.0, 0.90, 0.74);
}`;

export function applySkyOcclusion(root, { floor = 0.3, spec = 0.12 } = {}) {
  const done = new Set();
  root.traverse((o) => {
    const mats = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
    for (const m of mats) {
      if (done.has(m) || !(m.isMeshStandardMaterial) || m.userData.skyocc) continue; done.add(m); m.userData.skyocc = true;
      const over = !!m.userData.lift, lift = !m.isMeshPhysicalMaterial; const prev = m.onBeforeCompile; const prevKey = m.customProgramCacheKey ? m.customProgramCacheKey.bind(m) : () => '';
      m.onBeforeCompile = (sh, r) => {
        if (prev) prev.call(m, sh, r); sh.uniforms.uNightK = NIGHT_U; sh.uniforms.uRoom = DAYLIFT; sh.uniforms.uDome = DOME_U;
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vSkyP;')
          .replace('#include <project_vertex>', `#include <project_vertex>
            { vec4 sp = vec4(transformed, 1.0);
              #ifdef USE_INSTANCING
                sp = instanceMatrix * sp;
              #endif
              vSkyP = (modelMatrix * sp).xyz; }`);
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + GLSL)
          .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
            { float sv = skyVis(vSkyP, inverseTransformDirection(normal, viewMatrix));
              irradiance *= mix(${floor.toFixed(3)}, 1.0, sv); iblIrradiance *= mix(${floor.toFixed(3)}, 1.0, sv); 
              vec3 rw = inverseTransformDirection(reflect(-geometryViewDir, normal), viewMatrix); float wm = windowMirror(vSkyP, rw, material.roughness);
              float ins = length(vSkyP - vec3(0.0, 1.0, 0.6)) > 4.0 ? 1.0 : ${spec.toFixed(3)} * 0.55 + 2.3 * wm;
              radiance *= mix(ins, 1.0, uNightK * 0.85); }`)
          .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
            { vec3 rn = inverseTransformDirection(normal, viewMatrix); vec3 add = domeLight(vSkyP, rn)${lift ? ' + uRoom * vec3(1.02, 1.0, 0.98) * mix(roomLight(vSkyP, rn) * 0.95, overheadLight(rn), ' + (over ? 'smoothstep(1.2, 1.32, vSkyP.y)' : '0.0') + ')' : ''};
              reflectedLight.indirectDiffuse += diffuseColor.rgb * add; }`);
      };
      m.customProgramCacheKey = () => prevKey() + '|skyocc' + (lift ? 'L' : '') + (over ? 'O' : '');
      m.needsUpdate = true;
    }
  });
}
