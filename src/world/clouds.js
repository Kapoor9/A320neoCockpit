// Volumetric clouds, real volumes you fly past, over, into and through.
//
// Where they are: a 32.8 km tile of some 500 individual clouds grown in 3D (cloudMap.js) - shreds, flat ragged ones,
// heaps, leaning towers, dying ones - and in bad weather a solid deck with the big ones growing out of its top.
// Their surface: that shape pushed in and out by 3D noise - billows, cauliflower, wisps of a few metres close by. The noise
// only MOVES the surface (as much out as in), so a cloud is the same cloud at 20 km and at 20 m.
// Their light: how much cloud lies towards the sun and overhead is kept in a 3D table for the whole tile (rebuilt a few
// layers a frame when the sun or the weather changes), refined with two short steps at the sample. So towers shade each
// other, bases are grey, edges against the sun shine, and the same table shades the ground.
// How they stay cheap: about one pixel in twenty-five is marched each frame; the others come from the frames before, moved to
// where that cloud is now (temporal reprojection). Empty air is crossed in long strides that can't step over a cloud
// (the map knows how far the nearest one is), and the march always reaches its end: nothing is cut off with distance.
//   Low quality: off (the sky's flat clouds stay). Medium: fewer steps and pixels. High: full.
import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { U } from './shade.js';
import { ATMO, ATMO_GLSL } from './atmosphere.js';
import { NL, NL_GLSL } from './nightLights.js';
import { SPAN, FAR_M, RNG, VN, CloudMap } from './cloudMap.js';
export const CLOUD = { base: 1150, top: 4950, coverage: 0.30, on: true };

const N3 = 128, LV = 256, LH = 32, SM = 512, TAU = 0.06;   // noise cube, light table, ground shadow map; optical depth is stored as exp(-0.06 tau)
const f1 = (x) => (Number.isInteger(x) ? x + '.0' : String(x));
const VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

// ------------------------------------------------------------------ the noise cube, drawn by the graphics card, tiling
const NOISE_FS = /* glsl */`precision highp float; varying vec2 vUv; uniform float z;
vec3 h33(vec3 p){ uvec3 q = uvec3(ivec3(p)) * uvec3(1597334673U, 3812015801U, 2798796415U); q = (q.x ^ q.y ^ q.z) * uvec3(1597334673U, 3812015801U, 2798796415U); return vec3(q) / 4294967295.0; }
float worley(vec3 u, float f){ vec3 p = u * f, i = floor(p), w = p - i; float d = 9.0; for (int a = -1; a <= 1; a++) for (int b = -1; b <= 1; b++) for (int c = -1; c <= 1; c++) { vec3 o = vec3(float(a), float(b), float(c)), r = o + h33(mod(i + o, f) + f * 7.0) - w; d = min(d, dot(r, r)); } return 1.0 - clamp(sqrt(d), 0.0, 1.0); }
float grad(vec3 u, float f){ vec3 p = u * f, i = floor(p), w = p - i, s = w * w * w * (w * (w * 6.0 - 15.0) + 10.0); float r = 0.0;
  for (int k = 0; k < 8; k++) { vec3 o = vec3(float(k & 1), float((k >> 1) & 1), float((k >> 2) & 1)); vec3 g = h33(mod(i + o, f) + f * 13.0) * 2.0 - 1.0; vec3 t = mix(1.0 - s, s, o); r += t.x * t.y * t.z * dot(g, w - o); } return r; }
void main(){ vec3 u = vec3(vUv, z);
  float per = 0.0, a = 1.0, f = 4.0; for (int k = 0; k < 4; k++) { per += a * grad(u, f); a *= 0.5; f *= 2.0; }
  float w4 = worley(u, 4.0), w8 = worley(u, 8.0), w16 = worley(u, 16.0), w32 = worley(u, 32.0);
  float bil = w4 * 0.60 + w8 * 0.27 + w16 * 0.13, det = w8 * 0.50 + w16 * 0.32 + w32 * 0.18;
  // R: big round billows with creases between them, broken up; G: the finer cauliflower; B: wisps; A: plain soft noise
  gl_FragColor = clamp(vec4(0.5 + (bil - 0.50) * 1.55 + per * 0.34, 0.5 + (det - 0.49) * 1.8, 0.5 + per * 0.75 + (0.49 - det) * 0.9, 0.5 + per * 0.9), 0.0, 1.0); }`;

// ------------------------------------------------------------------ the clouds as a density: shared by every pass. Positions are in "cloud space": metres, drifting with the wind
const FIELD = /* glsl */`
uniform highp sampler3D nTex, vTex; uniform sampler2D wTex; uniform vec4 cl;   // base height, thickness, how much cumulus, how much deck
float gDeck = 1e9;   // metres above the closed deck
const float SPAN = ${f1(SPAN)};
// The noise tile is laid in tilted: a level slice through it then never meets the same spot twice in a row (laid straight, the
// billows came back every 1.5 km, north and east, and small clouds stood in rows). Whole numbers in the x and z columns: it
// still fits together at the edge of the 32 km tile.
const mat3 N11 = mat3(4.0, 9.0, 4.0, -8.6, 0.8, 6.8, 5.0, -6.0, 7.0), N21 = mat3(11.0, 16.0, -8.0, -5.3, 12.2, 16.2, 17.0, -6.0, 10.0),
  N66 = mat3(42.0, 41.0, 30.0, -43.6, 9.3, 48.7, 26.0, -51.0, 33.0), N31 = mat3(7.0, 29.0, -7.0, -9.1, 8.9, 28.3, 29.0, -4.0, 11.0);
const float A1 = 100.0, OUT = ${f1(RNG)};
// metres to the grown shape's surface (positive inside; -OUT: further than the table knows)
float outline(vec3 p){
  float h = (p.y - cl.x) / cl.y, e = -OUT; if (cl.z > 0.01) e = (textureLod(vTex, vec3(p.x / SPAN, p.z / SPAN, h), 0.0).r * 2.0 - 1.0) * OUT - (1.0 - cl.z) * 330.0;
  gDeck = 1e9; if (cl.w > 0.001) { float s = textureLod(wTex, p.xz / SPAN, 0.0).b, d = ((0.13 + 0.25 * s) * smoothstep(0.0, 0.3, cl.w * 1.45 - 0.18 - (1.0 - s) * 0.75) - h) * cl.y; gDeck = -d; e = max(e, d); }
  return e;
}
// bent and torn on the scale of hundreds of metres: no round balls, no two sides alike
vec3 torn(vec3 p, float lod){ vec4 n = textureLod(nTex, N11 * (p / SPAN) + 0.37, lod); return p + (n.abr - 0.5) * vec3(330.0, 190.0, 330.0) * smoothstep(-40.0, 420.0, p.y - cl.x); }
float gThick = 1.0;   // the inside is never even: thick here, thin there, light coming through
float body(vec3 p, float v, float lod){   // with the billows
  float b = p.y - cl.x; vec4 n = textureLod(nTex, N21 * (p / SPAN), lod); float w = n.r - 0.5 + (n.a - 0.5) * 0.45; gThick = 0.03 + 1.25 * smoothstep(0.36, 0.64, n.a * 0.65 + n.r * 0.35);
  return min(v + w * 2.0 * A1, b * 1.3 + (n.a - 0.5) * 110.0);   // the base is nearly flat: that is where the rising air reaches its dew point
}
float fine(vec3 p, float e, float t){   // and the small ones, down to wisps next to you
  float h = clamp((p.y - cl.x) / 600.0, 0.0, 1.0), lod = clamp(log2(t * 0.0030 / 3.9), 0.0, 5.0); vec4 n = textureLod(nTex, N66 * (p / SPAN), lod);
  e += (mix(n.b, n.g, 0.35 + 0.65 * h) - 0.5) * mix(100.0, 34.0, smoothstep(2500.0, 16000.0, t));   // torn wisps low down, firm cauliflower above
  gThick *= 0.10 + 1.7 * smoothstep(0.40, 0.64, n.a * 0.5 + n.b * 0.5);   // knots and hollows inside
  if (t < 1600.0) { vec4 k = textureLod(nTex, p.zxy / ${f1(SPAN / 220)}, clamp(log2(t * 0.0018 / 1.16), 0.0, 6.0)); e += (mix(k.b, k.g, 0.5) - 0.5) * 52.0 * (1.0 - smoothstep(500.0, 1600.0, t)); }
  return e;
}
float extinction(float e, float y, float soft){ return smoothstep(0.0, soft, e) * mix(0.018, 0.044, clamp((y - cl.x) / 700.0, 0.0, 1.0)) * mix(1.0, 0.75 * gThick, smoothstep(15.0, 80.0, e)); }   // per metre: 100-400 m of sight, thicker higher up, a firm skin round an uneven inside
`;
const LIGHTTAB = /* glsl */`uniform highp sampler3D lTex; uniform vec3 sunDir;
vec2 depthTo(vec3 p){ vec3 u = vec3(p.xz / SPAN, (p.y - cl.x) / cl.y); vec2 a = textureLod(lTex, vec3(u.xy, clamp(u.z, 0.0, 1.0)), 0.0).rg; return -log(max(a, vec2(0.004))) / ${f1(TAU)}; }`;   // cloud towards the sun, cloud overhead (optical depth)
const BAKE_FS = /* glsl */`precision highp float; varying vec2 vUv; uniform float lay; uniform vec3 sunDir; ${FIELD}
float thick(vec3 p){ if (p.y <= cl.x || p.y >= cl.x + cl.y) return 0.0; float v = outline(p); if (v < -A1 * 1.6 - 150.0) return 0.0; v = outline(torn(p, 1.0)); if (v < -A1 * 1.6) return 0.0; return extinction(body(p, v, 1.5), p.y, 90.0); }
void main(){
  vec3 p = vec3(vUv.x * SPAN, cl.x + max(lay, 0.0) * cl.y, vUv.y * SPAN), s = normalize(vec3(sunDir.x, max(sunDir.y, 0.02), sunDir.z)); float a = 0.0, b = 0.0, d = 36.0, t = 0.0;
  for (int i = 0; i < 15; i++) { a += thick(p + s * (t + d * 0.5)) * d; t += d; d *= 1.36; }
  if (lay < 0.0) { gl_FragColor = vec4(0.20 + 0.80 * exp(-a * 0.10)); return; }   // the ground's share of the sun
  d = 60.0; t = 0.0; for (int i = 0; i < 7; i++) { b += thick(p + vec3(0.0, t + d * 0.5, 0.0)) * d; t += d; d *= 1.5; }
  gl_FragColor = vec4(exp(-a * ${f1(TAU)}), exp(-b * ${f1(TAU)}), 0.0, 1.0); }`;

const SHADE = /* glsl */`
uniform vec3 sunCol, skyCol, gndCol, fogCol; uniform float night; uniform vec2 toWorld;
${NL_GLSL}
float gNear = 1.0;   // 1 inside and close by, 0 for a cloud seen from outside (its shaded side is slate grey)
float hg(float c, float g){ float g2 = g * g; return (1.0 - g2) / (12.566 * pow(max(1.0 + g2 - 2.0 * g * c, 1e-3), 1.5)); }
// the light a bit of cloud sends to the eye. od: cloud between it and the sun, up: cloud above it (optical depths).
// Water drops hardly absorb: the light bounces on and on, each time weaker, spread wider and reaching deeper - summed here
// in four steps, so a cloud glows from inside and its shaded side is soft grey-blue, never black
vec3 glow(vec3 p, float mu, float od, float up, float edge){ od *= 0.25 + 0.75 * min(gThick, 1.6); up *= 0.4 + 0.6 * min(gThick, 1.6);   // light finds its way in through the thin places
  vec3 sun = mix(sunCol, vec3(dot(sunCol, vec3(0.25, 0.60, 0.15))), 0.28 + 0.57 * smoothstep(0.06, 0.30, sunDir.y)) * (1.0 - night) + vec3(0.040, 0.050, 0.080) * (1.0 - smoothstep(-0.29, -0.17, sunDir.y));   // (moonlight tells only once the evening is over: until then clouds stand dark against it)
  float s = 0.0, a = 1.0, b = 1.0, g = 1.0;
  for (int o = 0; o < 4; o++) { s += b * exp(-od * a) * mix(hg(mu, -0.20 * g), hg(mu, 0.77 * g), 0.52); a *= 0.30; b *= 0.60; g *= 0.55; }
  // and what has bounced so often that it has lost its direction: the soft light deep inside, and between the clouds
  s += (mix(0.085, 0.24, gNear) / (1.0 + 0.085 * od) * (1.0 - exp(-0.25 * od)) + mix(0.020, 0.045, gNear) * exp(-0.02 * od)) * (0.9 + 0.2 * mu); s /= 1.0 + 0.85 * s;   // (film-like shoulder: the glare round the sun keeps its shapes)
  float h = clamp((p.y - cl.x) / cl.y, 0.0, 1.0), low = clamp(1.0 - (p.y - cl.x) / 700.0, 0.0, 1.0);
  vec3 L = sun * s * 3.3 * mix(0.55, 1.0, edge);
  L += (skyCol * (0.13 + 0.42 * exp(-up * 0.13)) + fogCol * 0.05 + gndCol * 0.26 * exp(-(p.y - cl.x) * 0.0022)) * (1.0 - 0.30 * night);
  L += (vec3(0.014, 0.018, 0.030) * (0.35 + 0.65 * exp(-up * 0.10)) + vec3(0.010, 0.009, 0.010) * low * low) * night * (1.0 - 0.7 * smoothstep(-0.29, -0.17, sunDir.y));   // moonlight on the tops; a city's glow on the bases
  if (night > 0.5 && nlOn > 0.5) { float c = nightLit(p.xz - toWorld) * 0.6; L += vec3(1.0, 0.80, 0.62) * c * 0.035 * low; }
  return L; }
`;
const RAY = /* glsl */`uniform vec3 ro; uniform mat4 rays; uniform float frame; vec3 rayAt(vec2 uv){ vec4 q = rays * vec4(uv * 2.0 - 1.0, 1.0, 1.0); return normalize(q.xyz / q.w); }
float ign(vec2 p){ return fract(52.9829189 * fract(dot(p + 5.588238 * mod(frame, 64.0), vec2(0.06711056, 0.00583715)))); }`;
const MARCH_FS = /* glsl */`precision highp float; varying vec2 vUv; layout(location = 0) out vec4 oC; layout(location = 1) out vec4 oD;
${FIELD} ${LIGHTTAB} ${SHADE} ${ATMO_GLSL} ${RAY}
uniform vec2 full, sub; uniform float steps, reach, maskOn; uniform vec3 camPos; uniform sampler2D mask;
void main(){
  oC = vec4(0.0); oD = vec4(0.0);
  vec2 px = floor(gl_FragCoord.xy) * 3.0 + sub + 0.5; vec3 rd = rayAt(px / full);
  float lo = cl.x - 40.0, hi = cl.x + cl.y, t0 = 0.0, t1 = reach;
  if (abs(rd.y) < 1e-5) { if (ro.y < lo || ro.y > hi) return; }
  else { float a = (lo - ro.y) / rd.y, b = (hi - ro.y) / rd.y; t0 = max(min(a, b), 0.0); t1 = min(max(a, b), reach); }
  if (t1 <= t0) return;
  if (maskOn > 0.5 && texture2D(mask, px / full).r > 0.996) return;   // behind the instrument panel: nobody sees it
  float j = ign(gl_FragCoord.xy), T = 1.0, D = 0.0, mu = dot(rd, sunDir), t = t0 + j * (4.0 + t0 * 0.004), t9 = t; vec3 L = vec3(0.0); bool in9 = false; vec2 q = vec2(0.0); float crisp = 0.0;
  for (int i = 0; i < 160; i++) {
    float left = steps - float(i), jj = fract(j + float(i) * 0.61803); if (left < 1.0 || t > t1 || T < 0.015) break;
    // the shortest step worth taking at this distance; should the steps run low, they stretch, so the far end is always reached
    float least = max(6.0 + t * 0.0045, (t1 - t) / left * smoothstep(0.40, 0.05, left / steps)), loose = A1 * 1.6 + 130.0; vec3 p = ro + rd * t; float v = outline(p);
    // clear air: stride on, as far as the nearest cloud allows
    if (v < -loose) { in9 = false; t9 = t; float s = (-v - loose + 15.0) * 0.9;
      if (v < -OUT + 3.0) { vec4 m = textureLod(wTex, p.xz / SPAN, 0.0); s = max(s, min(gDeck * 0.6 - 150.0, max(m.r * ${f1(FAR_M)} - 60.0, min(420.0, ((p.y - cl.x) / cl.y - m.g) * cl.y)))); }
      t += max(least, s * (0.82 + 0.18 * jj)); continue; }
    float lod = clamp(log2(t * 0.0026 / 12.0), 0.0, 5.0); vec3 sh = torn(p, lod) - p; float e = body(p, outline(p + sh), lod);
    if (e < -130.0) { in9 = false; t9 = t; t += max(least * (0.7 + 0.6 * jj), (-e - 110.0) * 0.7); continue; }
    float mist = e; e = fine(p, e, t);
    // just crossed the skin on a long stride: home in on it (no slices, no speckle)
    if (e > 0.0) { if (!in9 && t - t9 > 14.0) { float a = t9, b = t; for (int k = 0; k < 3; k++) { float c = 0.5 * (a + b); vec3 pc = ro + rd * c; if (fine(pc, body(pc, outline(pc + sh), lod), c) > 0.0) b = c; else a = c; } t = b; p = ro + rd * t; e = 4.0; } in9 = true; } else { in9 = false; t9 = t; }
    // far off, a cloud is thinner than a step: its edge is spread as wide as the step, or one ray would hit it and the next miss (speckle)
    float soft = 26.0 + min(t * 0.005, 60.0), wd = clamp(t * 0.0026 - 8.0, 0.0, 60.0), x = extinction(e + wd, p.y, soft + 2.0 * wd) * mix(1.0, 1.7, smoothstep(1500.0, 7000.0, t));
    // the veil: thin torn mist hanging round the firm cloud
    if (e < 40.0 && T > 0.15) { float k = smoothstep(-130.0, 10.0, mist); k *= k; if (k > 0.02) { vec4 n = textureLod(nTex, N31 * (p / SPAN), lod); x += k * smoothstep(0.50, 0.74, n.b * 0.6 + n.a * 0.4) * 0.010; } }
    if (x < 0.0002) { t += max(least, 16.0 + t * 0.005 + max(-e * 0.4, 0.0)) * (0.7 + 0.6 * jj); continue; }
    float dt = max(least, min(0.45 / x, e < 0.0 ? 40.0 : 7.0 + e * 0.5)) * (0.7 + 0.6 * jj);   // in cloud: short steps through its skin, then about 0.45 of an optical depth each
    q = depthTo(p + sunDir * 130.0); gNear = 1.0 - smoothstep(250.0, 1500.0, t);
    // the last metres towards the sun, with the real surface: crisp little shadows in every fold (only on what the eye really sees)
    if (T > 0.35 && q.x < 9.0) { if (t < 20000.0) { vec3 s1 = p + sunDir * 36.0; crisp = extinction(fine(s1, body(s1, outline(s1 + sh), lod), max(t * 1.8, 1700.0)), s1.y, soft) * 60.0; if (t < 7000.0 && T > 0.6) { s1 = p + sunDir * 98.0; crisp += extinction(body(s1, outline(s1 + sh), lod + 1.0), s1.y, soft) * 70.0; } else crisp *= 2.0; } else crisp = x * 90.0; }
    gThick = mix(1.0, gThick, smoothstep(10.0, 90.0, e)); vec3 S = glow(p, mu, q.x + crisp, q.y, 1.0 - exp(-x * 90.0)); float tr = exp(-x * dt), w = T * (1.0 - tr); L += S * w; D += w * t; T *= tr;
    t += dt;
  }
  float A = 1.0 - T; if (A < 0.003) return; D /= A;
  // the glory: coloured rings on the cloud tops round the point straight away from the sun, where your shadow falls
  { float ga = acos(clamp(-mu, -1.0, 1.0)); if (ga < 0.09 && sunDir.y > 0.0 && rd.y < 0.0) L += sunCol * (0.5 + 0.5 * cos(ga * vec3(140.0, 165.0, 195.0) + vec3(0.0, 0.6, 1.2))) * (1.0 - smoothstep(0.02, 0.09, ga)) * 0.05 * A * (1.0 - night); }
  // a solid deck from below: the sun is spread evenly through it
  L = mix(L, ovcCol * (0.72 + 0.36 * clamp(rd.y * 1.6, 0.0, 1.0) + 0.20 * clamp(dot(L, vec3(0.333)) / A / max(ovcCol.g, 1e-3) - 0.9, -0.6, 0.8)) * A, min(ovc, 0.95) * (1.0 - night));
  L = aerial(L / A, camPos + rd * D, camPos) * A;   // the haze between you and it
  { float f = clamp(1.0 - exp(-D * (0.00006 + 0.00010 * night)), 0.0, 0.92); L = mix(L, fogCol * A, f * night); }
  { float f = smoothstep(reach * 0.55, reach, D); L *= 1.0 - f; A *= 1.0 - f; }   // the furthest melt into the horizon
  if (!(dot(L, vec3(1.0)) < 1e6)) { L = fogCol * A; }
  oC = vec4(min(L, vec3(60.0)), A); oD = vec4(D * A, 0.0, 0.0, 1.0);
}`;
const ACC_FS = /* glsl */`precision highp float; varying vec2 vUv; layout(location = 0) out vec4 oC; layout(location = 1) out vec4 oD; uniform sampler2D mC, mD, hC, hD; uniform vec2 full, sub; uniform mat4 was; uniform vec3 moved; uniform float keep; ${RAY}
void main(){
  ivec2 hp = ivec2(gl_FragCoord.xy), q = hp / 3, sz = textureSize(mC, 0); bool fresh = all(equal(hp - q * 3, ivec2(sub + 0.5)));
  vec4 a, b, c = texelFetch(mC, min(q, sz - 1), 0); float dd = 0.0, da = 0.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { ivec2 i = clamp(q + ivec2(x, y), ivec2(0), sz - 1); dd += texelFetch(mD, i, 0).r; da += texelFetch(mC, i, 0).a; }
  vec2 mu = (gl_FragCoord.xy - sub - 0.5) / 3.0 / vec2(sz) + 0.5 / vec2(sz); vec4 soft = texture(mC, mu); float softD = texture(mD, mu).r;
  float d = da > 0.01 ? dd / da : 20000.0; vec3 rel = rayAt(gl_FragCoord.xy / full) * d + moved; vec4 k = was * vec4(rel, 1.0); vec2 uv = k.xy / k.w * 0.5 + 0.5;
  if (keep < 0.5 || k.w <= 0.0 || any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) { oC = fresh ? c : soft; oD = vec4(fresh ? texelFetch(mD, min(q, sz - 1), 0).r : softD); return; }
  vec4 h = texture(hC, uv); float hd = texture(hD, uv).r; 
  // what the past may look like here: within the spread of this frame's rays round this very pixel (smoothly from pixel to pixel, no 3 x 3 blocks)
  { vec4 m0 = vec4(0.0), m1 = vec4(0.0); vec2 z = 1.0 / vec2(sz); for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec4 s = texture(mC, mu + vec2(float(x), float(y)) * z); m0 += s; m1 += s * s; } m0 /= 9.0; vec4 sd = sqrt(max(m1 / 9.0 - m0 * m0, 0.0)); a = min(m0 - 1.5 * sd, soft); b = max(m0 + 1.5 * sd, soft); }
  vec4 g = (b - a) * 0.10 + 0.006; vec4 hh = clamp(h, a - g, b + g); if (h.a > 0.01) hd *= hh.a / h.a;
  float n = fresh ? mix(0.22, 0.11, smoothstep(2500.0, 9000.0, d)) : mix(0.24, 0.025, smoothstep(120.0, 1100.0, d)); 
  { vec4 z = abs(h - hh); float rj = smoothstep(0.03, 0.22, max(z.a, max(z.r, max(z.g, z.b)) * 0.7)); n = max(n, rj * 0.75); if (rj > 0.3) fresh = false; }   // just uncovered: the past knows nothing about it
  oC = mix(hh, fresh ? c : soft, n); oD = vec4(mix(hd, fresh ? texelFetch(mD, min(q, sz - 1), 0).r : softD, n)); }`;
// the air right at your eye: what the cloud you are in looks like close by, and how thick it is. One pixel; the aircraft's
// own shading (shade.js) reads it, so the wing fades into the cloud and comes out again
const HERE_FS = /* glsl */`precision highp float; varying vec2 vUv; ${FIELD} ${LIGHTTAB} ${SHADE} uniform vec3 ro; uniform float ovc; uniform vec3 ovcCol;
void main(){ float x = 0.0; for (int i = 0; i < 6; i++) { float a = float(i) * 1.047; vec3 p = ro + vec3(cos(a) * 9.0, (mod(float(i), 2.0) - 0.5) * 5.0, sin(a) * 9.0); x += extinction(fine(p, body(p, outline(torn(p, 0.0)), 0.0), 1.0), p.y, 26.0) / 6.0; }
  vec2 q = depthTo(ro); gThick = 1.0; vec3 L = glow(ro, 0.1, q.x + x * 60.0, q.y, 1.0); L = mix(L, ovcCol * 0.9, min(ovc, 0.95) * (1.0 - night)); gl_FragColor = vec4(L, x); }`;
// your lamps in the cloud: the landing-light beams standing in it, the red and white flashes filling it. Drawn afresh every
// frame (a flash lasts a few), at a quarter of the size: light in cloud has no sharp edges
const LAMP_FS = /* glsl */`precision highp float; varying vec2 vUv; ${FIELD} ${RAY} uniform vec3 camPos; uniform float far, dusk; uniform vec3 olPos[10], olCol[10], spPos[6], spDir[6], spCol[6]; uniform vec2 spCone[6];
void main(){
  vec3 rd = rayAt(vUv), L = vec3(0.0); float j = ign(gl_FragCoord.xy), T = 1.0, t = 0.0;
  for (int i = 0; i < 18; i++) { float a = (float(i) + j) / 18.0, t1 = far * a * a + 2.0, dt = max(t1 - t, 0.5); t = t1; vec3 p = ro + rd * t; float v = outline(p); if (v < -A1 * 1.6 - 150.0) continue; float x = extinction(fine(p, body(p, outline(torn(p, 0.0)), 0.0), t), p.y, 26.0); if (x < 0.0003) continue;
    vec3 w = camPos + rd * t, e = vec3(0.0);
    for (int k = 0; k < 6; k++) { vec3 l = w - spPos[k]; float d2 = dot(l, l) + 9.0, d = sqrt(d2); l /= d; float f = smoothstep(spCone[k].y, spCone[k].x, dot(l, spDir[k])); if (f > 0.0) { float c = dot(l, -rd); e += spCol[k] * f * f / d2 * exp(-x * d * 0.55) * (0.35 + 1.1 * pow(max(c, 0.0), 4.0) + 0.25 * max(-c, 0.0)); } }
    for (int k = 0; k < 10; k++) { vec3 l = w - olPos[k]; float d2 = dot(l, l) + 6.0; e += olCol[k] / d2 * exp(-x * sqrt(d2) * 0.55) * 0.45; }
    float tr = exp(-x * dt); L += e * (1.0 - tr) * T; T *= tr; if (T < 0.02) break; }
  gl_FragColor = vec4(min(L * mix(0.05, 0.45, dusk), vec3(20.0)), 1.0); }`;
const OUT_VS = 'varying vec2 vUv; void main(){ vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const OUT_FS = /* glsl */`precision highp float; varying vec2 vUv; uniform sampler2D cC, cD, lamp; uniform float lampOn; uniform mat4 rays; uniform vec3 fwd; uniform vec2 pz;
vec4 cub(sampler2D s, vec2 uv){ vec2 z = vec2(textureSize(s, 0)), p = uv * z, c = floor(p - 0.5) + 0.5, f = p - c, w0 = f * (-0.5 + f * (1.0 - 0.5 * f)), w1 = 1.0 + f * f * (-2.5 + 1.5 * f), w2 = f * (0.5 + f * (2.0 - 1.5 * f)), w3 = f * f * (-0.5 + 0.5 * f), w = w1 + w2, a = (c - 1.0) / z, b = (c + w2 / w) / z, d = (c + 2.0) / z;   // Catmull-Rom: keeps edges crisp
  vec4 r = texture2D(s, vec2(b.x, a.y)) * w.x * w0.y + texture2D(s, vec2(a.x, b.y)) * w0.x * w.y + texture2D(s, b) * w.x * w.y + texture2D(s, vec2(d.x, b.y)) * w3.x * w.y + texture2D(s, vec2(b.x, d.y)) * w.x * w3.y; return max(r / (w.x * w0.y + w0.x * w.y + w.x * w.y + w3.x * w.y + w.x * w3.y), 0.0); }
void main(){ vec4 c = cub(cC, vUv);
  // no lone grains: a pixel brighter or darker than all of its neighbours is noise, not cloud
  { vec2 z = 1.5 / vec2(textureSize(cC, 0)); vec4 lo = vec4(1e3), hi = vec4(0.0); for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) if (i != 0 || j != 0) { vec4 q = texture2D(cC, vUv + vec2(float(i), float(j)) * z); lo = min(lo, q); hi = max(hi, q); } c = clamp(c, lo, hi); }
  vec3 g = vec3(0.0); if (lampOn > 0.5) { vec2 z = 1.0 / vec2(textureSize(lamp, 0)); for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) g += texture2D(lamp, vUv + vec2(float(i), float(j)) * z * 1.34).rgb * (i == 0 ? 0.5 : 0.25) * (j == 0 ? 0.5 : 0.25); } if (c.a < 0.003 && dot(g, vec3(1.0)) < 0.0005) discard;
  // drawn at the cloud's own distance: whatever is nearer (your wing, a tower, another aircraft) stands in front of it
  float d = max(texture2D(cD, vUv).r / max(c.a, 0.003), 70.0); if (c.a < 0.02) d = max(d, 200.0); vec4 q = rays * vec4(vUv * 2.0 - 1.0, 1.0, 1.0); float zv = d * dot(normalize(q.xyz / q.w), fwd);
  gl_FragDepth = clamp((pz.x * zv + pz.y) / zv * 0.5 + 0.5, 0.0, 1.0); gl_FragColor = vec4(c.rgb + g, clamp(c.a, 0.0, 1.0)); }`;

export class Clouds {
  constructor(scene) {
    this.map = new CloudMap(); this.wind = new THREE.Vector2(); this.cl = new THREE.Vector4(CLOUD.base, CLOUD.top - CLOUD.base, 1, 0); this.ready = 0; this.frame = 0; this.shade = 1; this.inCloud = 0; this.near = false;
    const T3 = (w, d) => { const r = new THREE.WebGL3DRenderTarget(w, w, d, { depthBuffer: false }), t = r.texture; t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType; t.minFilter = t.magFilter = THREE.LinearFilter; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.wrapR = THREE.ClampToEdgeWrapping; t.generateMipmaps = false; return r; };
    this.nRT = T3(N3, N3); { const t = this.nRT.texture; t.wrapR = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; }
    this.lRT = T3(LV, LH); this.sRT = new THREE.WebGLRenderTarget(SM, SM, { depthBuffer: false, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping });
    this.hereRT = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false, type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }); U.camMed.value = this.hereRT.texture;
    const field = { nTex: { value: this.nRT.texture }, vTex: { value: this.map.tex3 }, wTex: { value: this.map.tex }, cl: { value: this.cl } };
    const light = { lTex: { value: this.lRT.texture }, sunDir: U.sunDir, sunCol: ATMO.cloudSun, skyCol: U.skyCol, gndCol: U.gndCol, fogCol: U.fogCol, night: U.night, ...NL, toWorld: { value: this.wind }, ovc: U.ovc, ovcCol: U.ovcCol };
    const air = { skyTex: U.skyTex, trTex: U.trTex, sunAz: U.sunAz, camH: U.camH, mieK: U.mieK, fogE: ATMO.fogE, fogH: ATMO.fogH };
    this.ro = new THREE.Vector3(); this.rays = new THREE.Matrix4(); this.was = new THREE.Matrix4(); this.vp = new THREE.Matrix4(); this.full = new THREE.Vector2(1, 1); this.sub = new THREE.Vector2(); this.moved = new THREE.Vector3(); this.lastCam = new THREE.Vector3(1e9, 0, 0); this.fr = { value: 0 };
    const ray = { ro: { value: this.ro }, rays: { value: this.rays }, frame: this.fr };
    const quad = (fs, uniforms, g3) => new FullScreenQuad(new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: fs, uniforms, depthTest: false, depthWrite: false, blending: THREE.NoBlending, ...(g3 ? { glslVersion: THREE.GLSL3 } : {}) }));
    this.qNoise = quad(NOISE_FS, { z: { value: 0 } }); this.qBake = quad(BAKE_FS, { ...field, sunDir: { value: new THREE.Vector3(0, 1, 0) }, lay: { value: 0 } });
    this.qMarch = quad(MARCH_FS, { ...field, ...light, ...air, ...ray, full: { value: this.full }, sub: { value: this.sub }, steps: { value: 96 }, reach: { value: 60000 }, camPos: U.camPos, mask: { value: null }, maskOn: { value: 0 } }, true);
    this.qAcc = quad(ACC_FS, { ...ray, mC: { value: null }, mD: { value: null }, hC: { value: null }, hD: { value: null }, full: { value: this.full }, sub: { value: this.sub }, was: { value: this.was }, moved: { value: this.moved }, keep: { value: 0 } }, true);
    this.qHere = quad(HERE_FS, { ...field, ...light, ro: ray.ro });
    this.qLamp = quad(LAMP_FS, { ...field, ...ray, camPos: U.camPos, far: { value: 260 }, dusk: U.dusk, olPos: U.olPos, olCol: U.olCol, spPos: U.spPos, spDir: U.spDir, spCol: U.spCol, spCone: U.spCone });
    this.uOut = { cC: { value: null }, cD: { value: null }, lamp: { value: null }, lampOn: { value: 0 }, rays: ray.rays, fwd: { value: new THREE.Vector3() }, pz: { value: new THREE.Vector2() } };
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ name: 'clouds', vertexShader: OUT_VS, fragmentShader: OUT_FS, uniforms: this.uOut, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 20; this.mesh.name = 'clouds'; scene.add(this.mesh);
  }
  ease() { this.eased = true; this.setQuality(this.q || 'high'); }
  setQuality(q) { this.q = q; const on = CLOUD.on && q !== 'low', hi = q === 'high'; this.mesh.visible = on; this.on = on; this.scale = (hi ? 0.72 : 0.48) * (this.eased ? 0.8 : 1); this.qMarch.material.uniforms.steps.value = (hi ? 128 : 84) * (this.eased ? 0.8 : 1); U.volClouds.value = on ? 1 : 0; if (!on) { U.cOn.value = 0; U.inMed.value = 0; this.near = false; } }

  // ---- the same outline on the CPU: for the aircraft (rough air, shade), the rain and to know whether a cloud is near
  at(x, y, z) {   // metres inside (negative: outside), and how far the nearest one is
    const w = (q) => ((q / SPAN) % 1 + 1) % 1, u = w(x + this.wind.x), v = w(z + this.wind.y), c = this.cl, h = (y - c.x) / c.y, N = VN, o = (Math.floor(v * N) * N + Math.floor(u * N)) * 4, px = this.map.px; let e = c.z > 0.01 ? this.map.at(u, h, v) - (1 - c.z) * 330 : -RNG, dist = Math.max(-e, px[o] / 255 * FAR_M, c.x - y);
    if (c.w > 0.001) { const s = px[o + 2] / 255, q = Math.min(1, Math.max(0, (c.w * 1.45 - 0.18 - (1 - s) * 0.75) / 0.3)), es = ((0.13 + 0.25 * s) * q * q * (3 - 2 * q) - h) * c.y; e = Math.max(e, es); dist = Math.min(dist, Math.max(-es, c.x - y)); }
    this.dist = dist; return Math.min(e, (y - c.x) * 1.4);
  }
  update(dt) {
    const c = U.camPos.value, S = U.sunDir.value, cov = CLOUD.coverage, sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
    { const o = this.off ??= new THREE.Vector2(), m = (v) => ((v % SPAN) + SPAN) % SPAN; this.wind.set(m(U.time.value * 6 + o.x), m(U.time.value * 2 + o.y)); }   // (off: the map's origin moves when another airport becomes home; the clouds stay where they are)
    this.cl.set(CLOUD.base, CLOUD.top - CLOUD.base, Math.min(1, Math.max(0, cov / 0.5)) ** 0.7, sm(0.5, 0.94, cov));
    U.cParams.value.set(CLOUD.base, SPAN, this.wind.x, this.wind.y); let s = 1, inside = 0; const live = this.mesh.visible && this.on && cov > 0.01; this.near = false;
    if (live) {
      const e = this.at(c.x, c.y, c.z); this.near = this.dist < 420; inside = sm(-60, 120, e);
      if (S.y > 0.02 && c.y < CLOUD.top) { let od = 0, d = 60, t = Math.max(0, (CLOUD.base - c.y) / Math.max(S.y, 0.05)); for (let i = 0; i < 12; i++) { const k = t + d / 2; od += Math.min(1, Math.max(0, this.at(c.x + S.x * k, c.y + S.y * k, c.z + S.z * k) / 90)) * 0.06 * d; t += d; d *= 1.35; } s = 0.20 + 0.80 * Math.exp(-od * 0.10); this.at(c.x, c.y, c.z); }
    }
    this.shade += (s - this.shade) * Math.min(1, dt * 1.5); U.cloudSh.value = this.shade; this.inCloud += (inside - this.inCloud) * Math.min(1, dt * 2.5);
  }
  // before the world is drawn: this frame's share of the marching, and the tables that need it
  render(r, cam, mask = null) {   // mask: where something close (the cockpit) hides the view
    { const m = this.qMarch.material.uniforms; m.mask.value = mask; m.maskOn.value = mask ? 1 : 0; }
    if (!this.mesh.visible || !this.on || CLOUD.coverage <= 0.01) { U.cOn.value = 0; U.inMed.value = 0; this.uOut.cC.value = this.uOut.cC.value || this.blank(); return; }
    const old = r.getRenderTarget(), ac = r.autoClear; r.autoClear = false; const done = () => { r.setRenderTarget(old); r.autoClear = ac; };
    this.frame++; this.fr.value = this.frame;
    if (!this.map.work(7)) { this.uOut.cC.value = this.uOut.cC.value || this.blank(); U.cOn.value = 0; return done(); }   // the clouds are still growing
    if (this.ready < N3) {   // the noise, a few slices a frame while you are still settling in
      for (let k = 0; k < 8 && this.ready < N3; k++) { const z = this.ready++; this.qNoise.material.uniforms.z.value = (z + 0.5) / N3; if (z === 1) this.nRT.texture.generateMipmaps = false; if (z === N3 - 1) this.nRT.texture.generateMipmaps = true; r.setRenderTarget(this.nRT, z); this.qNoise.render(r); }
      this.lay = 0; this.uOut.cC.value = this.uOut.cC.value || this.blank(); U.cOn.value = 0; return done(); }
    // the light table: all of it the first time, then a few layers a frame whenever the sun or the weather has moved on
    { const key = [this.cl.x / 20, this.cl.y / 20, this.cl.z * 50, this.cl.w * 50, U.sunDir.value.x * 90, U.sunDir.value.y * 90, U.sunDir.value.z * 90].map(Math.round).join(); if (key !== this.key && this.lay >= LH) this.lay = 0; if (this.lay === 0) { this.key = key; this.qBake.material.uniforms.sunDir.value.copy(U.sunDir.value); }
      const all = !this.baked, u = this.qBake.material.uniforms; for (let k = 0; k < (all ? 6 : 2) && this.lay < LH; k++) { u.lay.value = (this.lay + 0.5) / LH; r.setRenderTarget(this.lRT, this.lay); this.qBake.render(r); this.lay++; if (this.lay === LH) { u.lay.value = -1; r.setRenderTarget(this.sRT); this.qBake.render(r); this.baked = true; } }
      if (!this.baked) { this.uOut.cC.value = this.uOut.cC.value || this.blank(); return done(); } U.cMap.value = this.sRT.texture; U.cOn.value = 1; }
    // sizes: kept through small changes of the screen's own resolution (nothing here needs them to match)
    { const g = this.scale * (this.grow || 1), W = r.domElement.width * g, H = r.domElement.height * g;   // (grow: the screen's own resolution may drop to keep up; the clouds' does not)
      if (!this.A || Math.abs(W / this.full.x - 1) > 0.12 || Math.abs(H / this.full.y - 1) > 0.12 || Math.abs(W / H - this.full.x / this.full.y) > 0.02) {
      const w = Math.max(16, Math.round(W / 3)), h = Math.max(16, Math.round(H / 3)), O = { type: THREE.HalfFloatType, depthBuffer: false, count: 2 }; for (const t of [this.M, this.A, this.B, this.lRT2]) t?.dispose();
      this.full.set(w * 3, h * 3); this.M = new THREE.WebGLRenderTarget(w, h, O); this.A = new THREE.WebGLRenderTarget(w * 3, h * 3, O); this.B = new THREE.WebGLRenderTarget(w * 3, h * 3, O); this.lRT2 = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false }); this.keep = 0; } }
    // the camera, always as if it stood at the origin: kilometres out, nothing jitters
    const c = U.camPos.value, R = this._r ??= new THREE.Matrix4(); this.ro.set(c.x + this.wind.x, c.y, c.z + this.wind.y); R.extractRotation(cam.matrixWorld); this.rays.copy(R).multiply(cam.projectionMatrixInverse);
    this.was.copy(this.vp); this.vp.copy(R).transpose().premultiply(cam.projectionMatrix);
    const w = this._w ??= new THREE.Vector2(); this.moved.copy(c).sub(this.lastCam); this.moved.x += this.wind.x - w.x; this.moved.z += this.wind.y - w.y; w.copy(this.wind); this.lastCam.copy(c); if (this.moved.length() > 400) this.keep = 0;
    const k = [4, 0, 8, 2, 6, 1, 7, 3, 5][this.frame % 9]; this.sub.set(k % 3, Math.floor(k / 3));
    r.setRenderTarget(this.M); this.qMarch.render(r);
    const a = this.qAcc.material.uniforms; a.mC.value = this.M.textures[0]; a.mD.value = this.M.textures[1]; a.hC.value = this.A.textures[0]; a.hD.value = this.A.textures[1]; a.keep.value = this.keep; this.keep = 1;
    r.setRenderTarget(this.B); this.qAcc.render(r); { const t = this.A; this.A = this.B; this.B = t; }
    const o = this.uOut; o.cC.value = this.A.textures[0]; o.cD.value = this.A.textures[1]; { const e = cam.projectionMatrix.elements, m = cam.matrixWorld.elements; o.fwd.value.set(-m[8], -m[9], -m[10]).normalize(); o.pz.value.set(-e[10], e[14]); }
    U.inMed.value = this.near ? 1 : 0; if (this.near) { r.setRenderTarget(this.hereRT); this.qHere.render(r); }
    let lit = 0; for (const v of U.spCol.value) lit += v.x + v.y; for (const v of U.olCol.value) lit += v.x + v.y; const lamps = this.near && lit > 0.5 && (U.dusk.value > 0.02 || this.inCloud > 0.3);
    o.lampOn.value = lamps ? 1 : 0; if (lamps) { r.setRenderTarget(this.lRT2); this.qLamp.render(r); o.lamp.value = this.lRT2.texture; }
    done();
  }
  blank() { const t = new THREE.DataTexture(new Uint8Array(4), 1, 1); t.needsUpdate = true; this.uOut.cD.value = this.uOut.lamp.value = t; return t; }
}
