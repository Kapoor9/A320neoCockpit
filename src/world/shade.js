// Shared lighting for everything outside: one sun, sky light, and Delhi's haze (aerial perspective), so pavement,
// grass, buildings, trees and aircraft all sit in the same air. Materials are small ShaderMaterials (cheap on any GPU).
import * as THREE from 'three';

export const U = {   // shared uniforms (one object: every material sees the same values)
  sunDir: { value: new THREE.Vector3(0.32, 0.62, 0.72).normalize() },
  sunCol: { value: new THREE.Color(1.0, 0.95, 0.86).multiplyScalar(1.45) },
  skyCol: { value: new THREE.Color(0.40, 0.45, 0.52) },
  gndCol: { value: new THREE.Color(0.24, 0.22, 0.19) },
  fogCol: { value: new THREE.Color(0.66, 0.69, 0.72) },
  fogDen: { value: 0.00019 },
  night: { value: 0 },
  time: { value: 0 },
  camPos: { value: new THREE.Vector3() },
};

export const COMMON = /* glsl */`
uniform vec3 sunDir, sunCol, skyCol, gndCol, fogCol, camPos; uniform float fogDen, night, time;
float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n21(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
float fbm(vec2 p){ float a = 0.5, s = 0.0; for (int k = 0; k < 4; k++) { s += a * n21(p); p = p * 2.03 + 17.1; a *= 0.5; } return s; }
// lit colour: sun (with a soft wrap so nothing goes black) + sky from above + ground bounce from below
vec3 lit(vec3 alb, vec3 n, float ao){
  float s = max(dot(n, sunDir), 0.0);
  vec3 amb = mix(gndCol, skyCol, n.y * 0.5 + 0.5) * ao;
  return alb * (sunCol * s * (1.0 - night) + amb);
}
// haze: exponential-squared with distance, brighter towards the sun
vec3 haze(vec3 c, vec3 wp){
  vec3 v = wp - camPos; float d = length(v);
  float f = 1.0 - exp(-pow(d * fogDen, 1.55));
  float sunAmt = pow(max(dot(v / max(d, 1e-3), sunDir), 0.0), 8.0) * (1.0 - night);
  return mix(c, fogCol + vec3(0.18, 0.13, 0.05) * sunAmt, clamp(f, 0.0, 1.0));
}
// anti-aliased band: 1 inside [a, b] along x
float band(float x, float a, float b){ float w = max(fwidth(x) * 0.75, 1e-4); return smoothstep(a - w, a + w, x) * (1.0 - smoothstep(b - w, b + w, x)); }
`;

// a ShaderMaterial in world space with the shared lighting; `frag` sets vec3 alb, vec3 nrm, float ao, vec3 emis, float alpha;
// `decl` holds the fragment shader's own uniform declarations
export function worldMaterial({ name, uniforms = {}, vert = '', varyings = '', attributes = '', decl = '', frag, side = THREE.FrontSide, transparent = false, polygonOffset = 0, instanced = false, defines = {} }) {
  const m = new THREE.ShaderMaterial({
    name, side, transparent, defines,
    uniforms: { ...U, ...uniforms },
    vertexShader: /* glsl */`
      ${attributes}
      varying vec3 vW; varying vec3 vN; ${varyings}
      ${instanced ? '' : ''}
      void main(){
        vec4 p = vec4(position, 1.0); vec3 nn = normal;
        #ifdef USE_INSTANCING
          p = instanceMatrix * p; nn = mat3(instanceMatrix) * nn;
        #endif
        vec4 w = modelMatrix * p; vW = w.xyz; vN = normalize(mat3(modelMatrix) * nn);
        ${vert}
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */`
      ${COMMON}
      ${decl}
      varying vec3 vW; varying vec3 vN; ${varyings}
      void main(){
        vec3 alb = vec3(0.5); vec3 nrm = normalize(vN); float ao = 1.0; vec3 emis = vec3(0.0); float alpha = 1.0;
        ${frag}
        vec3 c = lit(alb, nrm, ao) + emis;
        gl_FragColor = vec4(haze(c, vW), alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  if (polygonOffset) { m.polygonOffset = true; m.polygonOffsetFactor = -polygonOffset; m.polygonOffsetUnits = -polygonOffset * 4; }
  return m;
}
