// Procedural surface finishes, computed from each point's position in the world, so the
// grain is the same size on a tiny button and a large panel (no stretched textures).
//   paint   – fine orange-peel texture of painted aluminium panels
//   matte   – anti-glare glareshield finish
//   fabric  – woven seat cloth
//   carpet  – dense cut-pile carpet
//   rubber  – knobs, sidestick grips
//   brushed – metal levers and rails (grain along one direction)
//   leather – pebbled soft-touch covering of the consoles, glareshield roll and seat shells
//   cloth   – the pinstriped navy seat cushions
//   gloss   – polished black plastic of the levers and trim wheels, with fine scratches and finger marks
import * as THREE from 'three';

const NOISE = /* glsl */`
varying vec3 vGrainPos;
uniform highp sampler3D uGrain3;
float gNoise(vec3 x){ vec3 i=floor(x), f=fract(x); f=f*f*(3.0-2.0*f); return textureLod(uGrain3, (i + f + 0.5) / 64.0, 0.0).r; }   // value noise, its lattice read from a 64-cell tile: one read instead of eight hashes
float gFbm(vec3 p){ float a=0.5, s=0.0; for(int k=0;k<4;k++){ s+=a*gNoise(p); p*=2.03; a*=0.5; } return s; }
vec3 gPerturb(vec3 pos, vec3 n, vec2 dH, float fd){
  vec3 vSigmaX = normalize(dFdx(pos)); vec3 vSigmaY = normalize(dFdy(pos));
  vec3 R1 = cross(vSigmaY, n); vec3 R2 = cross(n, vSigmaX);
  float det = dot(vSigmaX, R1) * fd;
  vec3 g = sign(det) * (dH.x * R1 + dH.y * R2);
  return normalize(abs(det) * n - g);
}
`;

// the noise lattice: random numbers on a 64 x 64 x 64 grid, repeating
const GRAIN = { value: null };
function grainTile() {
  if (GRAIN.value) return GRAIN; const N = 64, d = new Uint16Array(N * N * N); let a = 0x2f6e2b1;
  for (let i = 0; i < d.length; i++) { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; d[i] = THREE.DataUtils.toHalfFloat(((t ^ (t >>> 14)) >>> 0) / 4294967296); }
  const T = new THREE.Data3DTexture(d, N, N, N); T.format = THREE.RedFormat; T.type = THREE.HalfFloatType; T.minFilter = T.magFilter = THREE.LinearFilter; T.wrapS = T.wrapT = T.wrapR = THREE.RepeatWrapping; T.unpackAlignment = 1; T.needsUpdate = true;
  GRAIN.value = T; return GRAIN;
}

const PRESETS = {
  paint:   { scale: 380,  rough: 0.10, bump: 0.0046, tint: 0.05, broad: 0.07, wear: 0.42, dust: 0.06, peel: 1.0 },
  plastic: { scale: 700,  rough: 0.08, bump: 0.0016, tint: 0.04, broad: 0.08, wear: 0.10, dust: 0.05, peel: 1.0 },
  matte:   { scale: 1400, rough: 0.06, bump: 0.0025, tint: 0.02,  broad: 0.03, wear: 0.03, dust: 0.22 },
  fabric:  { scale: 760,  rough: 0.08, bump: 0.014,  tint: 0.20,  broad: 0.05, weave: 1.0 },
  carpet:  { scale: 650,  rough: 0.04, bump: 0.02,   tint: 0.16,  broad: 0.08 },
  rubber:  { scale: 1600, rough: 0.08, bump: 0.002,  tint: 0.03,  broad: 0.0 },
  brushed: { scale: 1200, rough: 0.12, bump: 0.002,  tint: 0.05,  broad: 0.0, stretch: 1.0 },
  leather: { scale: 760,  rough: 0.16, bump: 0.0075, tint: 0.10, broad: 0.10, wear: 0.16, dust: 0.06, pebble: 1.0 },
  cloth:   { scale: 760,  rough: 0.06, bump: 0.010,  tint: 0.10, broad: 0.05, weave: 1.0, stripe: 1.0 },
  gloss:   { scale: 1500, rough: 0.03, bump: 0.0002, tint: 0.0, broad: 0.02, scratch: 1.0 },
  lining:  { scale: 900,  rough: 0.05, bump: 0.0028,  tint: 0.04,  broad: 0.05, wear: 0.02, dust: 0.05 },
};

export function addGrain(material, kind) {
  const P = PRESETS[kind]; if (!P) return material;
  const tile = grainTile();
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uGrain3 = tile;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGrainPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGrainPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    const pos = P.stretch ? `vec3(vGrainPos.x*${P.scale.toFixed(1)}*0.08, vGrainPos.y*${P.scale.toFixed(1)}, vGrainPos.z*${P.scale.toFixed(1)})`
      : `vGrainPos*${P.scale.toFixed(1)}`;
    // cloth is laid flat on whichever way the surface faces, so cushions and upright headrests are woven alike
    const w = (P.scale * 2.6).toFixed(1);
    const height = P.weave
      ? `vec3 gN = abs(normalize(cross(dFdx(vGrainPos), dFdy(vGrainPos)))); vec2 gW = (gN.y > gN.x && gN.y > gN.z ? vGrainPos.xz : gN.x > gN.z ? vGrainPos.zy : vGrainPos.xy) * ${w};
         float gFine = clamp(1.6 - length(fwidth(gW)) * 0.9, 0.0, 1.0);
         float gA = abs(sin(gW.x)), gB = abs(sin(gW.y)), gOver = step(0.0, sin(gW.x * 0.5) * sin(gW.y * 0.5));
         float gh = mix(0.5, mix(gA * (0.6 + 0.4 * gB), gB * (0.6 + 0.4 * gA), gOver), gFine) + 0.25 * (gNoise(vGrainPos * 900.0) - 0.5);`
      : P.pebble ? `float gFine = clamp(1.7 - length(fwidth(${pos})) * 0.9, 0.0, 1.0);
         float gh = mix(0.62, smoothstep(0.0, 0.2, abs(gNoise(${pos}) - 0.5)) * 0.7 + smoothstep(0.0, 0.14, abs(gNoise(${pos} * 0.53 + 7.0) - 0.5)) * 0.3, gFine);`
      : P.peel ? `float gFine = clamp(1.7 - length(fwidth(${pos})) * 0.75, 0.0, 1.0);   // powder coat: a tight orange peel, two millimetres across
         float gh = mix(0.5, 0.68 * gNoise(${pos}) + 0.32 * gNoise(${pos} * 2.7 + 5.0), gFine);
         float gMot = 0.5 * gNoise(vGrainPos * 17.0) + 0.3 * gNoise(vGrainPos * 52.0) + 0.2 * gNoise(vGrainPos * 140.0);   // years of hands, cleaning cloths and light
         float gScuff = smoothstep(0.90, 0.97, gNoise(vec3(vGrainPos.x * 70.0 + vGrainPos.y * 240.0, vGrainPos.y * 640.0 - vGrainPos.x * 150.0, vGrainPos.z * 420.0))) * smoothstep(0.5, 0.75, gNoise(vGrainPos * 9.0 + 4.0));`
      : `float gh = gFbm(${pos});`;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + NOISE)
      .replace('#include <color_fragment>', `#include <color_fragment>
        ${height}
        float gBroad = gNoise(vGrainPos*7.0);
        diffuseColor.rgb *= 1.0 + (gh-0.5)*${P.tint.toFixed(3)} + (gBroad-0.5)*${P.broad.toFixed(3)};
        ${P.peel ? 'diffuseColor.rgb *= 0.90 + 0.20 * gMot; diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.42, 0.45, 0.48), gScuff * 0.30);' : ''}
        ${P.stripe ? `{ float sx = abs(fract(vGrainPos.x * 62.0) - 0.5), sw = fwidth(vGrainPos.x * 62.0); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.30, 0.38, 0.52), (1.0 - smoothstep(0.035, 0.035 + sw + 0.02, sx)) * (0.55 + 0.45 * gh)); }` : ''}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = clamp(roughnessFactor + (gh-0.5)*${P.rough.toFixed(3)} + (gBroad-0.5)*0.12${P.peel ? ' + (gMot - 0.5) * 0.30 - gScuff * 0.12' : ''}, 0.04, 1.0);
        ${P.wear ? `{ float hand = smoothstep(0.58, 0.8, gNoise(vGrainPos * 26.0 + 3.0)); roughnessFactor = max(0.12, roughnessFactor - hand * 0.10); }   // satin patches polished by hands and sleeves` : ''}
        ${P.scratch ? `{ float a1 = gNoise(vec3(vGrainPos.x * 900.0, vGrainPos.y * 60.0, vGrainPos.z * 60.0)), a2 = gNoise(vec3(vGrainPos.x * 50.0, vGrainPos.y * 700.0, vGrainPos.z * 90.0) + 11.0);
          float scr = smoothstep(0.86, 0.93, a1) + smoothstep(0.88, 0.94, a2); float finger = smoothstep(0.45, 0.75, gNoise(vGrainPos * 45.0)); roughnessFactor = clamp(roughnessFactor + scr * 0.22 + finger * 0.09, 0.04, 1.0); }` : ''}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        vec3 gN0 = normal;   // the part's own shape, before the texture
        { vec2 dH = vec2(dFdx(gh), dFdy(gh)) * ${P.bump.toFixed(4)} * 60.0;
          normal = gPerturb(-vViewPosition, normal, dH, faceDirection); }
        ${P.wear ? `{ // use and age: rubbed, slightly polished edges; a film of dust on upward-facing surfaces; grime in low corners
          vec3 wn = inverseTransformDirection(normal, viewMatrix);
          float edge = clamp(length(fwidth(gN0)) * 2.4 - 0.12, 0.0, 1.0) * smoothstep(0.45, 0.8, gNoise(vGrainPos * 38.0) * 0.6 + gNoise(vGrainPos * 310.0) * 0.4) * clamp(1.55 - length(fwidth(vGrainPos)) * 700.0, 0.0, 1.0);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.50, 0.53, 0.56), edge * ${P.wear.toFixed(3)}); roughnessFactor = mix(roughnessFactor, roughnessFactor * 0.5, edge);
          float dust = smoothstep(0.7, 0.97, wn.y) * (0.45 + 0.55 * gNoise(vGrainPos * 35.0));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.56, 0.55, 0.52), dust * ${(P.dust || 0).toFixed(3)}); roughnessFactor = min(1.0, roughnessFactor + dust * 0.12);
          float low = 1.0 - smoothstep(0.05, 0.5, vGrainPos.y); diffuseColor.rgb *= 1.0 - low * 0.10 * gNoise(vGrainPos * 12.0); }` : ''}`);
  };
  material.customProgramCacheKey = () => 'grain-' + kind;
  return material;
}
