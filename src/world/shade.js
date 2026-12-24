// Shared lighting for everything outside: one sun with real shadows (two shadow-map cascades: sharp near you,
// coarser out to a few km), sky and ground bounce light, sun glints on smooth surfaces (GGX specular with Fresnel),
// and Delhi's haze (aerial perspective, thicker low down). Materials are small ShaderMaterials, cheap on any GPU;
// the quality preset decides the shadow resolution (or no shadows on Low).
import * as THREE from 'three';
import { ATMO, ATMO_GLSL } from './atmosphere.js';

export const U = {   // shared uniforms (one object: every material sees the same values)
  sunDir: { value: new THREE.Vector3(0.32, 0.62, 0.72).normalize() },
  sunCol: { value: new THREE.Color(1.0, 0.95, 0.86).multiplyScalar(1.6) },
  skyCol: { value: new THREE.Color(0.38, 0.44, 0.52) },
  gndCol: { value: new THREE.Color(0.22, 0.2, 0.17) },
  fogCol: { value: new THREE.Color(0.66, 0.69, 0.72) },
  fogDen: { value: 0.00019 },
  night: { value: 0 },
  dusk: { value: 0 },   // 0 in daylight -> 1 from just after sunset: lamps fade in with the dusk (sun 12 deg up -> 2 deg down)
  time: { value: 0 },
  camPos: { value: new THREE.Vector3() },
  // your aircraft's lamps, lighting the real surfaces round it at night (set by ownLights.js): point lamps (strobes,
  // beacons, nav, wing) and spot beams (landing, taxi, take-off, turn-off)
  olOn: { value: 0 },
  cloudSh: { value: 1 }, volClouds: { value: 0 },   // sunlight left under / inside the clouds (clouds.js); the 3D clouds are on
  olPos: { value: Array.from({ length: 10 }, () => new THREE.Vector3(0, -1e4, 0)) }, olCol: { value: Array.from({ length: 10 }, () => new THREE.Vector3()) },
  spPos: { value: Array.from({ length: 6 }, () => new THREE.Vector3(0, -1e4, 0)) }, spDir: { value: Array.from({ length: 6 }, () => new THREE.Vector3(0, -1, 0)) },
  spCol: { value: Array.from({ length: 6 }, () => new THREE.Vector3()) }, spCone: { value: Array.from({ length: 6 }, () => new THREE.Vector2(0.99, 0.98)) },
  shMap0: { value: null }, shMap1: { value: null }, shMap2: { value: null },
  shMat0: { value: new THREE.Matrix4() }, shMat1: { value: new THREE.Matrix4() }, shMat2: { value: new THREE.Matrix4() },
  shOn: { value: 0 }, shTex0: { value: 1 / 2048 }, shTex1: { value: 1 / 2048 }, shTex2: { value: 1 / 2048 },
  photoLight: { value: new THREE.Vector3(1, 1, 1) },
  wet: { value: 0 }, pool: { value: 0 }, rain: { value: 0 },   // the ground: how soaked, how much water stands on it; the rain's strength (1: moderate)
  fMap: { value: null },   // apron floodlight masts (floods.js)
  reflTex: { value: null }, reflMat: { value: new THREE.Matrix4() }, reflOn: { value: 0 }, reflPass: { value: 0 },   // wet-ground mirror (reflect.js)
  cMap: { value: null }, cParams: { value: new THREE.Vector4(1300, 32768, 0, 0) }, camMed: { value: null }, inMed: { value: 0 }, cOn: { value: 0 },   // cloud cover map (clouds.js) for their shadows   // weather: how wet the ground is (dries slowly), how hard it is raining   // the light now vs the light the photo scenery was taken in
  ...ATMO,
};

// cloud shadows on everything below: the sunlight left where the sun's line to this point leaves the clouds' base (clouds.js)
export const CLOUD_SH_GLSL = /* glsl */`
uniform sampler2D cMap; uniform vec4 cParams; uniform float cOn;
float cloudShadowAt(vec3 wp, vec3 sd, float tm, float fallback){
  if (cOn < 0.5 || sd.y < 0.04) return fallback;
  if (wp.y > cParams.x) return wp.y > cParams.x + 200.0 ? fallback : 1.0;
  vec2 p = wp.xz + sd.xz * (cParams.x - wp.y) / sd.y + cParams.zw;
  return texture2D(cMap, p / cParams.y).r;
}
`;
export const COMMON = /* glsl */`
uniform vec3 sunDir, sunCol, skyCol, gndCol, fogCol, camPos; uniform float fogDen, night, time, wet, pool, rain;
uniform float olOn, cloudSh, dusk; uniform vec3 olPos[10]; uniform vec3 olCol[10]; uniform vec3 spPos[6]; uniform vec3 spDir[6]; uniform vec3 spCol[6]; uniform vec2 spCone[6];
uniform sampler2D shMap0, shMap1, shMap2; uniform mat4 shMat0, shMat1, shMat2; uniform float shOn, shTex0, shTex1, shTex2;
${ATMO_GLSL}
${CLOUD_SH_GLSL}
uniform sampler2D camMed; uniform float inMed;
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
// the light your aircraft's lamps put on a surface: irradiance (inverse square, the angle the light meets the surface
// at, each beam's profile) times the surface's own colour, plus a soft glint on smooth surfaces - so the concrete
// keeps its slabs, joints, paint and stains inside the beam, walls and other aircraft catch it too
vec3 ownLight(vec3 alb, vec3 n, float rough, vec3 wp){
  if (olOn < 0.5) return vec3(0.0);
  vec3 v = normalize(camPos - wp), e = vec3(0.0), sp = vec3(0.0);
  for (int i = 0; i < 10; i++) {
    vec3 L = olPos[i] - wp; float d2 = dot(L, L) + 0.5; vec3 l = L * inversesqrt(d2); float nl = max(dot(n, l), 0.0);
    e += olCol[i] * nl / d2;
  }
  for (int i = 0; i < 6; i++) {
    vec3 L = spPos[i] - wp; float d2 = dot(L, L) + 1.0; vec3 l = L * inversesqrt(d2); float nl = max(dot(n, l), 0.0);
    float c = dot(-l, spDir[i]), prof = smoothstep(spCone[i].y, spCone[i].x, c); prof *= prof;
    vec3 E = spCol[i] * prof * nl / d2; e += E;
    vec3 h = normalize(l + v); sp += E * pow(max(dot(n, h), 0.0), mix(8.0, 90.0, 1.0 - rough)) * (1.0 - rough) * 0.5;
  }
  return (alb * e + sp) * mix(0.12, 1.0, dusk);   // the same lamps, but the brighter the day the less they show
}
// apron floodlights (floods.js): the few masts round this point, each a bright lamp cluster 28 m up - real light
// pooling on the concrete and lighting aircraft and vehicles from above, glinting on wet or shiny surfaces
uniform sampler2D fMap;
vec3 floodLight(vec3 alb, vec3 n, float rough, vec3 wp){
  if (dusk < 0.03) return vec3(0.0);
  vec2 g = (wp.xz + 6050.0) / 110.0, ci = floor(g); vec3 e = vec3(0.0), sp = vec3(0.0), v = normalize(camPos - wp);
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 c = ci + vec2(float(i), float(j)); if (c.x < 0.0 || c.y < 0.0 || c.x > 109.0 || c.y > 109.0) continue;
    vec4 t = texture2D(fMap, (c + 0.5) / 110.0); if (t.a < 0.5) continue;
    vec3 L = vec3(-6050.0 + (c.x + t.r) * 110.0, 27.6, -6050.0 + (c.y + t.g) * 110.0) - wp; float d2 = dot(L, L); vec3 l = L * inversesqrt(d2);
    vec3 E = (t.b > 0.75 ? vec3(0.85, 0.92, 1.0) : vec3(1.0, 0.6, 0.26)) * 520.0 * max(dot(n, l), 0.0) / (d2 + 60.0) * smoothstep(0.15, 0.55, l.y);
    e += E; vec3 h = normalize(l + v); sp += E * pow(max(dot(n, h), 0.0), mix(8.0, 220.0, 1.0 - rough)) * (1.0 - rough) * 0.8;
  }
  return (alb * e + sp) * dusk;   // photocell floods: on as the light goes, their throw growing as the sky dims
}
// lit colour: sun (shadowed) with a GGX glint, sky light from above, ground bounce from below, sky reflection
// rain on the ground: porous surfaces (concrete, asphalt, grass) darken as they soak, everything gets glossier,
// water gathers in the low spots (puddles: a thin mirror over the darkened surface) and the raindrops ring them
uniform sampler2D reflTex; uniform mat4 reflMat; uniform float reflOn, reflPass;
float gPud = 0.0, gWet = 0.0;
float wetMask(vec3 wp, vec3 n){ return wet * smoothstep(0.55, 0.85, n.y) * step(wp.y, 30.0); }
// rings: in every cell a drop lands now and then, its ring spreads and fades; the slope of the water (xz)
vec2 rings(vec2 p, float s, float rate, float sd){
  vec2 c = floor(p / s), f = p / s - c; float h = h21(c + sd), t = time * rate * (0.7 + 0.6 * h) + h * 13.0, k = floor(t), a = t - k; if (h21(c * 1.31 + k * 0.37 + sd) > 0.10 + 0.75 * rain) return vec2(0.0); /* in a drizzle only here and there */ vec2 o = 0.5 + (vec2(h21(c + k * 1.7 + sd + 3.1), h21(c + k * 2.3 + sd + 7.7)) - 0.5) * 0.36;
  vec2 d = f - o; float r = length(d), x = (r - a * 0.31) * 46.0; return d / max(r, 1e-3) * sin(x) * exp(-x * x * 0.10) * (1.0 - a) * (1.0 - a) * smoothstep(0.0, 0.05, a);
}
vec3 wetten(inout vec3 alb, inout vec3 n, inout float rough, vec3 wp){
  float w = wetMask(wp, n); if (w <= 0.0) return n;
  float porous = smoothstep(0.45, 0.8, rough), soil = smoothstep(1.04, 1.16, alb.g / max(alb.r, 1e-3)), ground = (1.0 - soil) * smoothstep(0.6, 0.2, abs(wp.y)) * smoothstep(0.93, 0.98, n.y);   // grass drinks it up; a wing sheds it
  // the pavement is never quite level: shallow dishes fill first. Water level against a height map of the ground
  float hgt = fbm(wp.xz * 0.085 + 3.0) * 0.60 + fbm(wp.xz * 0.40 + 11.0) * 0.28 + n21(wp.xz * 1.9) * 0.07 + n21(wp.xz * 7.0) * 0.025 * detailFade(wp.xz, 0.15);
  w *= mix(1.0, smoothstep(0.0, 0.35, wet * 1.40 - (hgt - 0.28) * 1.6), ground);   // it darkens in patches, and dries in patches: the low spots stay wet longest
  float level = 0.300 + 0.42 * pool, dep = (level - hgt) * ground, px = max(fwidth(hgt), 0.0008);
  float pm = smoothstep(-px, 0.007 + px, dep) * smoothstep(0.0, 0.03, pool), damp = smoothstep(-0.10, 0.0, dep) * smoothstep(0.0, 0.10, pool);   // the water's edge is sharp; round it a soaked margin
  alb *= mix(1.0, mix(0.46, 0.30, damp * ground), w * porous); rough = mix(rough, mix(0.40, 0.26, damp), w * (1.0 - 0.75 * soil)); n = normalize(mix(n, vec3(0.0, 1.0, 0.0), w * 0.35 * ground));
  alb *= mix(vec3(1.0), vec3(0.62, 0.64, 0.62) * mix(1.0, 0.75, smoothstep(0.0, 0.08, dep)), pm); rough = mix(rough, 0.03, pm); n = normalize(mix(n, vec3(0.0, 1.0, 0.0), pm));   // standing water is flat: a clean mirror
  if (pm > 0.0) { float f = detailFade(wp.xz, 0.035), dst = distance(wp, camPos); vec2 r = vec2(0.0);
    if (rain > 0.0 && f > 0.0) r = (rings(wp.xz, 0.23, 1.5, 0.0) + rings(wp.xz + 0.11, 0.37, 1.1, 5.0) * 0.9 + rings(wp.xz + 0.29, 0.16, 1.9, 9.0) * 0.6) * 0.16 * f * (0.75 + 0.30 * min(rain, 2.6));
    vec2 q = wp.xz * 1.3 + time * vec2(0.35, 0.2); r += (vec2(n21(q), n21(q + 5.3)) - 0.5) * 0.010 + (vec2(n21(wp.xz * 9.0 + time * 3.0), n21(wp.xz * 9.0 + 7.0 - time * 3.0)) - 0.5) * 0.05 * min(rain, 2.2) * (1.0 - f) / (1.0 + dst * 0.02);   // the wind's ruffle; far off the rings blend into a shimmer
    n = normalize(n + vec3(r.x, 0.0, r.y) * pm); }
  gPud = pm; gWet = w * (1.0 - 0.8 * soil); return n;
}
vec3 lit(vec3 alb, vec3 n, float ao, float rough, vec3 wp){
  if (wet > 0.0) n = wetten(alb, n, rough, wp);
  vec3 v = normalize(camPos - wp);
  float nl = max(dot(n, sunDir), 0.0), sh = nl > 0.0 ? sunShadow(wp, n) : 1.0;
  vec3 h = normalize(sunDir + v); float nh = max(dot(n, h), 0.0), nv = max(dot(n, v), 1e-3);
  float a = max(rough * rough, 0.02), a2 = a * a, d = nh * nh * (a2 - 1.0) + 1.0, D = a2 / (3.14159 * d * d);
  float F = 0.04 + 0.96 * pow(1.0 - max(dot(h, v), 0.0), 5.0), k = a * 0.5;
  float G = (nl / (nl * (1.0 - k) + k)) * (nv / (nv * (1.0 - k) + k));
  vec3 spec = sunCol * min(D * F * G / max(4.0 * nl * nv, 1e-3), 30.0) * nl;
  // sky light from the direction the surface faces (a wall facing the sunset glows warm, the other side stays blue):
  // the physical sky's radiance a little above the normal, kept near the sky's average so the sun's halo can't flare
  vec3 skyN = skyCol;
  if (night < 0.99) { vec3 sd2 = normalize(vec3(n.x, max(n.y, 0.0) + 0.55, n.z)); skyN = mix(skyCol, clamp(skyRad(sd2) * 0.85, skyCol * 0.45, skyCol * 1.8), 0.65 * (1.0 - night)); }
  vec3 amb = mix(gndCol, skyN, n.y * 0.5 + 0.5) * ao;
  float fr = 0.04 + 0.96 * pow(1.0 - nv, 5.0);
  // reflections of the real sky (the physical sky table) - a wet runway mirrors the sunset; below the horizon the ground
  vec3 rv = reflect(-v, n);
  vec3 envL = rv.y > 0.0 ? mix(skyCol * 1.4, skyRad(rv) * (0.4 + 0.6 * max(cloudSh, ovc)), (1.0 - rough) * (1.0 - night)) : gndCol;
  float glossy = 1.0 - rough;
  // the mirror image of what stands on the wet ground (reflect.js) hides the sky behind it: sharp in a puddle, smeared
  // downwards and broken up on merely wet concrete
  if (reflOn > 0.5 && reflPass < 0.5 && gWet > 0.0) {
    vec4 rp = reflMat * vec4(wp, 1.0); vec2 uv = rp.xy / rp.w + n.xz * vec2(0.55, 0.9) * min(1.0, 6.0 / rp.w + 0.12) * mix(0.35, 1.0, gPud); vec4 a = vec4(0.0), b = vec4(0.0);
    if (gPud > 0.0) a = textureLod(reflTex, clamp(uv, 0.001, 0.999), 0.0);
    if (gPud < 1.0) { float j = h21(floor(gl_FragCoord.xy)) - 0.5; for (int i = 0; i < 5; i++) b += textureLod(reflTex, clamp(uv + vec2(0.0, (float(i) - 2.0 + j) * 0.016), 0.001, 0.999), 2.6); b *= 0.2; }
    vec4 r = mix(b, a, gPud); r.a = clamp(r.a, 0.0, 1.0); envL = envL * (1.0 - r.a * gWet) + r.rgb * gWet; glossy = mix(glossy, mix(0.42, 1.0, gPud), gWet); }
  fr = mix(fr, 0.04 + 0.96 * pow(1.0 - nv, 3.4), gWet * mix(0.25, 1.0, gPud));   // a film of water over a rough surface mirrors from steeper angles than smooth glass would
  vec3 env = envL * fr * glossy * ao;
  float cs = cloudShadowAt(wp, sunDir, time, cloudSh) * (1.0 - 0.85 * ovc);   // under a cloud the sun's direct light goes, the sky's soft light mostly stays
  vec3 col = alb * (sunCol * nl * sh * cs * (1.0 - night) + amb * mix(0.8, 1.0, cs)) + spec * sh * cs * (1.0 - night) + env * mix(0.75, 1.0, cs);
  #ifndef NO_OWNLIGHT
    col += ownLight(alb, n, rough, wp);
  #endif
  col += floodLight(alb, n, rough, wp);
  return col;
}
// haze: the physical aerial perspective (atmosphere.js) - blue and white veiling of distance, warm towards a low
// sun, and the light it takes away; at night the old dark haze over the lit city takes over
vec3 haze(vec3 c, vec3 wp){
  c = aerial(c, wp, camPos);
  if (night > 0.0) {
    vec3 v = wp - camPos; float d = length(v);
    float hf = exp(-max(0.0, min(wp.y, camPos.y)) / 1800.0);
    float f = 1.0 - exp(-pow(d * fogDen, 1.45) * (0.45 + 0.55 * hf));
    c = mix(c, fogCol * (1.0 - 0.72 * min(rain, 1.0)), clamp(f, 0.0, 1.0) * night);   // (heavy rain swallows most of the city's glow)
  }
  return c;
}
`;

// a ShaderMaterial in world space with the shared lighting; `frag` sets vec3 alb, vec3 nrm, float ao, float rough,
// vec3 emis, float alpha; `decl` holds the fragment shader's own uniform declarations
export function worldMaterial({ name, uniforms = {}, vert = '', varyings = '', attributes = '', decl = '', frag, post = '', side = THREE.FrontSide, transparent = false, polygonOffset = 0, defines = {} }) {
  const m = new THREE.ShaderMaterial({
    name, side, transparent, defines,
    uniforms: { ...U, ...uniforms },
    vertexShader: /* glsl */`
      ${attributes}
      uniform float time; uniform vec3 camPos;
      varying vec3 vW; varying vec3 vN; varying vec3 vV; ${varyings}
      void main(){
        vec4 p = vec4(position, 1.0); vec3 nn = normal;
        #ifdef USE_INSTANCING
          p = instanceMatrix * p; nn = mat3(instanceMatrix) * nn;
        #endif
        vec4 w = modelMatrix * p; vN = normalize(mat3(modelMatrix) * nn); vec3 w0 = w.xyz;
        ${vert}
        vW = w.xyz;
        // project from the camera's own frame (modelViewMatrix is built in double precision on the CPU): world
        // coordinates kilometres from the origin only keep ~half a millimetre in float32, which made anything a
        // few cm from the eye (the cabin window) shake and its edges crawl
        vec4 mv = modelViewMatrix * p; mv.xyz += mat3(viewMatrix) * (w.xyz - w0); vV = mv.xyz;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      ${COMMON}
      ${decl}
      varying vec3 vW; varying vec3 vN; varying vec3 vV; ${varyings}
      void main(){
        vec3 alb = vec3(0.5); vec3 nrm = normalize(vN); float ao = 1.0; float rough = 0.85; vec3 emis = vec3(0.0); float alpha = 1.0;
        if (!gl_FrontFacing) nrm = -nrm;
        ${frag}
        vec3 c = lit(alb, nrm, ao, rough, vW) + emis;
        c = haze(c, vW);
        ${post}
        if (inMed > 0.5) { float dm = distance(vW, camPos); if (dm < 160.0) { vec4 md = texture2D(camMed, vec2(0.5)); c = mix(c, md.rgb, (1.0 - exp(-md.a * dm)) * (1.0 - smoothstep(60.0, 160.0, dm))); } }   // in a cloud: your own wing fades into it
        gl_FragColor = vec4(c, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  if (polygonOffset) { m.polygonOffset = true; m.polygonOffsetFactor = -polygonOffset * 2; m.polygonOffsetUnits = -polygonOffset * 8; }
  return m;
}
