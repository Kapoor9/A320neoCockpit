// Shared lighting for everything outside: one sun with real shadows (two shadow-map cascades: sharp near you,
// coarser out to a few km), sky and ground bounce light, sun glints on smooth surfaces (GGX specular with Fresnel),
// and Delhi's haze (aerial perspective, thicker low down). Materials are small ShaderMaterials, cheap on any GPU;
// the quality preset decides the shadow resolution (or no shadows on Low).
import * as THREE from 'three';

export const U = {   // shared uniforms (one object: every material sees the same values)
  sunDir: { value: new THREE.Vector3(0.32, 0.62, 0.72).normalize() },
  sunCol: { value: new THREE.Color(1.0, 0.95, 0.86).multiplyScalar(1.6) },
  skyCol: { value: new THREE.Color(0.38, 0.44, 0.52) },
  gndCol: { value: new THREE.Color(0.22, 0.2, 0.17) },
  fogCol: { value: new THREE.Color(0.66, 0.69, 0.72) },
  fogDen: { value: 0.00019 },
  night: { value: 0 },
  time: { value: 0 },
  camPos: { value: new THREE.Vector3() },
  shMap0: { value: null }, shMap1: { value: null }, shMap2: { value: null },
  shMat0: { value: new THREE.Matrix4() }, shMat1: { value: new THREE.Matrix4() }, shMat2: { value: new THREE.Matrix4() },
  shOn: { value: 0 }, shTex0: { value: 1 / 2048 }, shTex1: { value: 1 / 2048 }, shTex2: { value: 1 / 2048 },
};

export const COMMON = /* glsl */`
uniform vec3 sunDir, sunCol, skyCol, gndCol, fogCol, camPos; uniform float fogDen, night, time;
uniform sampler2D shMap0, shMap1, shMap2; uniform mat4 shMat0, shMat1, shMat2; uniform float shOn, shTex0, shTex1, shTex2;
float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n21(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
float fbm(vec2 p){ float a = 0.5, s = 0.0; for (int k = 0; k < 4; k++) { s += a * n21(p); p = p * 2.03 + 17.1; a *= 0.5; } return s; }
// anti-aliased band: 1 inside [a, b] along x
float band(float x, float a, float b){ float w = max(fwidth(x) * 0.75, 1e-4); return smoothstep(a - w, a + w, x) * (1.0 - smoothstep(b - w, b + w, x)); }
// fine detail fades out where it would shimmer (its scale under about a pixel)
float detailFade(vec2 p, float scale){ float w = length(fwidth(p)) / scale; return 1.0 - smoothstep(0.35, 1.2, w); }
// sun shadow: three cascades round you (sharp ~5 cm texels near the camera and your aircraft, then medium, then far
// out to the terminals and the city). Each is filtered with 16 rotated taps and a smooth falloff, so edges are soft
// like a real sun's penumbra instead of stair-stepped blocks, and cascades blend into each other (no seams)
vec2 shadowIn(sampler2D m, mat4 M, vec3 wp, float tx, float bias, float soft){
  vec4 q = M * vec4(wp, 1.0); vec3 c = q.xyz / q.w * 0.5 + 0.5;
  if (c.x < 0.0 || c.x > 1.0 || c.y < 0.0 || c.y > 1.0 || c.z > 1.0) return vec2(1.0, 0.0);
  float s = 0.0, ang = h21(floor(c.xy / tx)) * 6.2832; mat2 R = mat2(cos(ang), sin(ang), -sin(ang), cos(ang));
  for (int i = 0; i < 16; i++) {
    float r = sqrt((float(i) + 0.5) / 16.0), t = float(i) * 2.39996;   // golden-angle spiral
    vec2 o = R * vec2(cos(t), sin(t)) * r * soft * tx;
    s += smoothstep(c.z - bias - tx * 0.5, c.z - bias + tx * 0.5, texture2D(m, c.xy + o).r);
  }
  float w = smoothstep(0.0, 0.08, min(min(c.x, 1.0 - c.x), min(c.y, 1.0 - c.y)));
  return vec2(s / 16.0, w);
}
#ifndef SH_OFF
#define SH_OFF 1.0
#endif
float sunShadow(vec3 wp, vec3 n){
  if (shOn < 0.5) return 1.0;
  float nl = max(dot(n, sunDir), 0.0), g = 1.0 - nl;
  vec2 a = shadowIn(shMap0, shMat0, wp + n * (0.03 + 0.07 * g) * SH_OFF, shTex0, 0.00008 * SH_OFF, 2.2);
  if (a.y >= 1.0) return a.x;
  vec2 b = shadowIn(shMap1, shMat1, wp + n * (0.15 + 0.35 * g) * SH_OFF, shTex1, 0.00015 * SH_OFF, 1.8);
  float sb = b.x;
  if (b.y < 1.0) { vec2 c = shadowIn(shMap2, shMat2, wp + n * (1.0 + 2.0 * g) * SH_OFF, shTex2, 0.0005 * SH_OFF, 1.5); sb = mix(mix(1.0, c.x, c.y), b.x, b.y); }
  return mix(sb, a.x, a.y);
}
// lit colour: sun (shadowed) with a GGX glint, sky light from above, ground bounce from below, sky reflection
vec3 lit(vec3 alb, vec3 n, float ao, float rough, vec3 wp){
  vec3 v = normalize(camPos - wp);
  float nl = max(dot(n, sunDir), 0.0), sh = nl > 0.0 ? sunShadow(wp, n) : 1.0;
  vec3 h = normalize(sunDir + v); float nh = max(dot(n, h), 0.0), nv = max(dot(n, v), 1e-3);
  float a = max(rough * rough, 0.02), a2 = a * a, d = nh * nh * (a2 - 1.0) + 1.0, D = a2 / (3.14159 * d * d);
  float F = 0.04 + 0.96 * pow(1.0 - max(dot(h, v), 0.0), 5.0), k = a * 0.5;
  float G = (nl / (nl * (1.0 - k) + k)) * (nv / (nv * (1.0 - k) + k));
  vec3 spec = sunCol * min(D * F * G / max(4.0 * nl * nv, 1e-3), 30.0) * nl;
  vec3 amb = mix(gndCol, skyCol, n.y * 0.5 + 0.5) * ao;
  float fr = 0.04 + 0.96 * pow(1.0 - nv, 5.0);
  vec3 env = (reflect(-v, n).y > 0.0 ? skyCol * 1.4 : gndCol) * fr * (1.0 - rough) * ao;
  return alb * (sunCol * nl * sh * (1.0 - night) + amb) + spec * sh * (1.0 - night) + env;
}
// haze: exponential with distance (thicker low down), brighter towards the sun
vec3 haze(vec3 c, vec3 wp){
  vec3 v = wp - camPos; float d = length(v);
  float hf = exp(-max(0.0, min(wp.y, camPos.y)) / 1800.0);
  float f = 1.0 - exp(-pow(d * fogDen, 1.45) * (0.45 + 0.55 * hf));
  float sunAmt = pow(max(dot(v / max(d, 1e-3), sunDir), 0.0), 8.0) * (1.0 - night);
  return mix(c, fogCol + vec3(0.18, 0.13, 0.05) * sunAmt, clamp(f, 0.0, 1.0));
}
`;

// a ShaderMaterial in world space with the shared lighting; `frag` sets vec3 alb, vec3 nrm, float ao, float rough,
// vec3 emis, float alpha; `decl` holds the fragment shader's own uniform declarations
export function worldMaterial({ name, uniforms = {}, vert = '', varyings = '', attributes = '', decl = '', frag, side = THREE.FrontSide, transparent = false, polygonOffset = 0, defines = {} }) {
  const m = new THREE.ShaderMaterial({
    name, side, transparent, defines,
    uniforms: { ...U, ...uniforms },
    vertexShader: /* glsl */`
      ${attributes}
      uniform float time; uniform vec3 camPos;
      varying vec3 vW; varying vec3 vN; ${varyings}
      void main(){
        vec4 p = vec4(position, 1.0); vec3 nn = normal;
        #ifdef USE_INSTANCING
          p = instanceMatrix * p; nn = mat3(instanceMatrix) * nn;
        #endif
        vec4 w = modelMatrix * p; vN = normalize(mat3(modelMatrix) * nn);
        ${vert}
        vW = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */`
      ${COMMON}
      ${decl}
      varying vec3 vW; varying vec3 vN; ${varyings}
      void main(){
        vec3 alb = vec3(0.5); vec3 nrm = normalize(vN); float ao = 1.0; float rough = 0.85; vec3 emis = vec3(0.0); float alpha = 1.0;
        if (!gl_FrontFacing) nrm = -nrm;
        ${frag}
        vec3 c = lit(alb, nrm, ao, rough, vW) + emis;
        gl_FragColor = vec4(haze(c, vW), alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  if (polygonOffset) { m.polygonOffset = true; m.polygonOffsetFactor = -polygonOffset * 2; m.polygonOffsetUnits = -polygonOffset * 8; }
  return m;
}
