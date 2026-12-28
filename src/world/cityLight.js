// Daylight for the photo city. The photo tiles arrive as a picture glued on a mesh: no idea where the sun is, every wall as
// bright as the next. Here each pixel gets its own light, from the same sun, sky and clouds that light the airport:
//   - which way the surface faces, from the mesh itself; ground and roofs are levelled and walls set upright, so the lumps
//     of the scan do not show up as dents in the light
//   - the shadows baked into the pictures are lifted and the picture is sharpened, then the real sun and sky go on
//   - buildings throw real shadows on the streets, on each other and on the airfield (world.js SunShadows, layer 3)
//   - glass on tall buildings mirrors the sky and flashes in the sun, water glitters, and rain leaves roads and roofs shining
// Weather needs nothing extra: sunCol, skyCol, ovc, the cloud shadows, wet and pool are the ones the whole world uses.
import * as THREE from 'three';
import { U } from './shade.js';

export const PHOTO_LAYER = 3;
const get = () => { try { return localStorage.getItem('a320-citysun') !== '0'; } catch (e) { return true; } };
export const CITY_SUN = { value: get() ? 1 : 0 };
export function setCitySun(on) { CITY_SUN.value = on ? 1 : 0; try { localStorage.setItem('a320-citysun', on ? '1' : '0'); } catch (e) { /* storage unavailable */ } }
export const cityUniforms = () => ({ citySun: CITY_SUN, sunCol: U.sunCol, skyCol: U.skyCol, gndCol: U.gndCol, wet: U.wet, pool: U.pool, ovc: U.ovc, ovcCol: U.ovcCol,
  shMap1: U.shMap1, shMap2: U.shMap2, shMat1: U.shMat1, shMat2: U.shMat2, shTex1: U.shTex1, shTex2: U.shTex2, shOn: U.shOn });

export const CITY_GLSL = /* glsl */`
uniform float citySun, wet, pool, shOn, shTex1, shTex2; uniform vec3 sunCol, skyCol, gndCol;
uniform sampler2D shMap1, shMap2; uniform mat4 shMat1, shMat2;
float cnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h1(i), h1(i + vec2(1, 0)), f.x), mix(h1(i + vec2(0, 1)), h1(i + vec2(1, 1)), f.x), f.y); }
vec2 cityShIn(sampler2D m, mat4 M, vec3 p, float tx, float bias){
  vec4 q = M * vec4(p, 1.0); vec3 c = q.xyz / q.w * 0.5 + 0.5; float e = min(min(c.x, 1.0 - c.x), min(c.y, 1.0 - c.y));
  if (e < 0.0 || c.z > 1.0) return vec2(1.0, 0.0);
  float s = 0.0, a = h1(floor(c.xy / tx)) * 6.2832; mat2 R = mat2(cos(a), sin(a), -sin(a), cos(a));
  for (int i = 0; i < 8; i++) { float r = sqrt((float(i) + 0.5) / 8.0), t = float(i) * 2.39996; s += smoothstep(c.z - bias - tx * 0.5, c.z - bias + tx * 0.5, texture2D(m, c.xy + R * vec2(cos(t), sin(t)) * r * 1.6 * tx).r); }
  return vec2(s / 8.0, smoothstep(0.0, 0.08, e));
}
float cityShadow(vec3 wp, vec3 n, float d){   // the two wide shadow maps; past ~5 km only the picture's own shadows are left
  if (shOn < 0.5 || d > 6500.0) return 1.0;
  vec2 b = d < 1100.0 ? cityShIn(shMap1, shMat1, wp + n * 0.8, shTex1, 0.00008) : vec2(1.0, 0.0);
  if (b.y >= 1.0) return b.x;
  vec2 c = cityShIn(shMap2, shMat2, wp + n * 4.0, shTex2, 0.0002);
  return mix(mix(1.0, c.x, c.y), b.x, b.y);
}
vec3 cityDay(vec3 base, vec3 wp, float cs){
  vec3 vv = camPos - wp; float d = length(vv); vec3 v = vv / max(d, 1e-3);
  float px = length(fwidth(wp)) + 1e-3, near = 1.0 - smoothstep(500.0, 2600.0, d);
  vec3 fn = normalize(cross(dFdx(wp), dFdy(wp))); if (dot(fn, v) < 0.0) fn = -fn;   // the side you see
  vec3 soft = base;
  #ifdef USE_MAP
    vec3 b1 = near > 0.0 ? texture2D(map, vMapUv, 2.0).rgb : base; soft = texture2D(map, vMapUv, 4.5).rgb;
    base = clamp(base + (base - b1) * 0.28 * near, base * 0.55, base * 1.7);
  #endif
  const vec3 LW = vec3(0.3, 0.59, 0.11); float lum = dot(base, LW), la = dot(soft, LW);
  float veg = smoothstep(0.004, 0.03, base.g - max(base.r, base.b) * 0.98);
  // level ground and roofs, upright walls; slopes and trees stay as they are
  float up = smoothstep(0.72, 0.90, fn.y), wall = 1.0 - smoothstep(0.22, 0.45, abs(fn.y));
  vec3 n = normalize(mix(vec3(fn.x, fn.y * (1.0 - wall), fn.z), vec3(0.0, 1.0, 0.0), max(up, veg * 0.45)));
  // the shadows in the pictures: raised towards what lies round them, the deepest blacks opened up
  base *= mix(pow(clamp(la / max(lum, 0.004), 1.0, 4.0), 0.30), 1.0, veg * 0.7) * (1.0 + 0.5 * exp(-lum * 16.0)) * 1.22;
  float level = up * (1.0 - veg);
  // water: level, bluish or dark green, and all of one colour
  float water = up * smoothstep(-0.008, 0.002, max(base.g, base.b) - base.r - 0.012 * smoothstep(4000.0, 9000.0, d)) * (1.0 - smoothstep(0.07, 0.13, la)) * (1.0 - smoothstep(0.012, 0.04, abs(lum - la))) * (1.0 - smoothstep(6.0, 14.0, wp.y));
  // grain the pictures are too coarse to hold: asphalt and roofing close by
  if (d < 700.0) { float f = (1.0 - smoothstep(250.0, 700.0, d)); float g = (cnoise(wp.xz * 2.1) - 0.5) * (1.0 - smoothstep(0.15, 0.5, px)) + (cnoise(wp.xz * 0.55) - 0.5) * 0.7 * (1.0 - smoothstep(0.6, 2.0, px)); base *= 1.0 + g * 0.24 * f * up * (1.0 - water); }
  float w = wet * up * (1.0 - 0.8 * veg) * (1.0 - water), pud = 0.0;
  if (w > 0.0) { pud = smoothstep(0.62 - 0.22 * pool, 0.72 - 0.22 * pool, cnoise(wp.xz * 0.11) * 0.65 + cnoise(wp.xz * 0.43) * 0.35) * pool; base *= mix(1.0, 0.56, w); }
  float direct = cs * (1.0 - 0.85 * ovc), nl = max(dot(n, sunDir), 0.0), sh = nl > 0.0 && direct > 0.02 ? cityShadow(wp, n, d) : 1.0;
  float s = sh * direct;
  vec3 amb = mix(gndCol * 1.15, skyCol, n.y * 0.5 + 0.5) * mix(0.85, 1.0, direct);
  // the sky's blue is mixed by a city's own walls and streets, and the sunlit ones light the shaded ones across the road
  amb = mix(amb, vec3(dot(amb, LW)), 0.45) * 1.25 + sunCol * max(sunDir.y, 0.0) * direct * vec3(0.20, 0.19, 0.17) * (1.0 - 0.6 * n.y); amb *= 1.0 + 0.3 * ovc;
  vec3 col = base * (sunCol * nl * s + amb);
  // mirrors
  vec3 rv = reflect(-v, n); float open = 0.4 + 0.6 * max(cs, ovc), nv = max(dot(n, v), 0.0);
  float glass = wall * smoothstep(9.0, 26.0, wp.y) * (1.0 - veg) * clamp(smoothstep(-0.01, 0.05, base.b - base.r) * 0.75 + 0.35 * (1.0 - smoothstep(0.08, 0.28, lum)), 0.0, 1.0);
  if (glass > 0.02) {
    vec2 t = normalize(vec2(-n.z, n.x) + 1e-5), pc = floor(vec2(dot(wp.xz, t) / 1.8, wp.y / 3.6)); float fine = 1.0 - smoothstep(0.8, 2.6, px);   // every pane sits a hair differently in its frame
    vec3 gn = normalize(n + vec3(t.x, 0.0, t.y) * (h1(pc) - 0.5) * 0.05 * fine + vec3(0.0, (h1(pc + 9.0) - 0.5) * 0.04 * fine, 0.0)); vec3 gr = reflect(-v, gn);
    vec3 env = gr.y > 0.0 ? skyRad(vec3(gr.x, max(gr.y, 0.03), gr.z)) * open : gndCol * 0.6; float F = 0.14 + 0.86 * pow(1.0 - nv, 5.0);
    col = mix(col, env, glass * F * 0.9); vec3 h = normalize(sunDir + v);
    col += sunCol * s * glass * min(pow(max(dot(gn, h), 0.0), 900.0) * 14.0 + pow(max(dot(gn, h), 0.0), 60.0) * 0.35, 8.0);
  }
  if (water > 0.02) {
    vec2 q = wp.xz * 0.22 + time * vec2(0.25, 0.14), q2 = wp.xz * 0.05 - time * vec2(0.05, 0.07); float ff = 1.0 - smoothstep(2.0, 9.0, px);
    vec2 r = (vec2(cnoise(q), cnoise(q + 17.3)) - 0.5) * 0.10 * ff + (vec2(cnoise(q2), cnoise(q2 + 5.1)) - 0.5) * 0.05; vec3 wn = normalize(vec3(r.x, 1.0, r.y)), wr = reflect(-v, wn);
    vec3 env = skyRad(vec3(wr.x, max(wr.y, 0.03), wr.z)) * open; float F = 0.02 + 0.98 * pow(1.0 - max(dot(wn, v), 0.0), 5.0); float g = max(dot(wn, normalize(sunDir + v)), 0.0);
    col = mix(col, mix(col * 0.8, env, min(F, 0.75)) + sunCol * s * (pow(g, 700.0) * 5.0 + pow(g, 90.0) * 0.35), water);
  }
  if (w > 0.0) { float F = 0.04 + 0.96 * pow(1.0 - nv, mix(4.2, 5.0, pud)); vec3 env = skyRad(vec3(rv.x, max(rv.y, 0.05), rv.z)) * open; col = mix(col, env, w * F * mix(0.45, 0.95, pud)); }
  return col;
}`;

// what the photo buildings write into the shadow maps: the mesh as it is drawn (its ground pressed flat under the pavement),
// without the parts that are cut away inside the airport's fence
export const cityDepth = (mask, head, span) => new THREE.ShaderMaterial({ name: 'city-depth', side: THREE.DoubleSide, uniforms: { flatMask: mask, camPos: U.camPos },
  vertexShader: head + /* glsl */`
    void main(){ vec4 wp = modelMatrix * vec4(position, 1.0); if (onPavement(wp.xz) > 0.5) wp.y = -0.5; vTW = wp.xyz; gl_Position = projectionMatrix * viewMatrix * wp; }`,
  fragmentShader: /* glsl */`
    varying vec3 vTW; uniform sampler2D flatMask;
    void main(){ vec2 uv = vTW.xz / ${span}.0 + 0.5; if (uv.x > 0.0 && uv.y > 0.0 && uv.x < 1.0 && uv.y < 1.0) { vec4 m = texture2D(flatMask, uv); if (m.g > 0.0 && (m.a > 0.5 || vTW.y < 4.0)) discard; } gl_FragColor = vec4(1.0); }` });
