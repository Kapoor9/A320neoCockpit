import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { Pass } from 'three/addons/postprocessing/Pass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { buildCockpit, makeSky, SUN_DIR } from './build.js';
import { CockpitCamera, VIEWS } from './camera.js';
import { preloadVoice } from '../audio/radio.js';
import { AtcPilot } from '../audio/atcPilot.js';
import { Checklist } from './checklist.js';
import { paintDisplays } from './displays.js';
import { loadFonts } from './labels.js';
import { applySkyOcclusion } from './skyocc.js';
import { Sim } from './sim/sim.js';
import { Systems } from './sim/systems.js';
import { Interaction } from './sim/interact.js';
import { registerPhysical } from './sim/physical.js';
import { makeLighting } from './sim/lighting.js';
import { PRESETS, applyPreset } from './sim/presets.js';
import { CockpitSound } from './sim/sound.js';
import { batchStatic, batchControls } from './batch.js';
import { World } from '../world/world.js';
import { photoPrefs } from '../world/photo.js';
import { Ownship } from '../world/ownship.js';
import { Drone } from '../world/drone.js';
import { Stick } from './stick.js';
import { makeFlyPanel } from './flyPanel.js';
import { FLEX, BRAKE_T } from '../world/ownModel.js';
import { LIGHT, checkFloatLinear } from '../world/atmosphere.js';
import { GLASS_U } from './glass.js';
import { RAIN_U, WX } from '../world/weather.js';
import { WW, WH } from '../world/cabin.js';
import { U as WU } from '../world/shade.js';
const flexState = { x: 0, v: 0, g: 0 };
import { FlightMap } from './map.js';
import { APT, AIRPORTS } from '../world/airport.js';

await loadFonts();

// Phones and small screens get a lighter setup; laptops get soft contact shadows (GTAO).
const LITE = matchMedia('(pointer: coarse)').matches || Math.min(innerWidth, innerHeight) < 600;

const canvas = document.getElementById('view');
// if the graphics card resets (WebGL context lost) step the quality down and reload, rather than leave a dead page;
// and if the browser has switched 3D off for this site after such resets, say how to get it back
const say = (msg) => { const l = document.getElementById('loading') || document.body.appendChild(document.createElement('div')); l.id = 'loading'; l.style.cssText += ';white-space:pre-line;text-align:center;padding:24px'; l.textContent = msg; };
let renderer;
try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }); }
catch (e) { say('3D graphics are switched off for this page.\nThe browser does this after the graphics card has reset.\n\nQuit the browser completely (Cmd+Q on a Mac) and open it again, then reload this page.'); throw e; }
canvas.addEventListener('webglcontextlost', (e) => {
  e.preventDefault(); try { localStorage.setItem('a320q', 'low'); } catch (er) {}
  say('The graphics card reset while drawing the cockpit.\nQuality has been set to Low.');
  const l = document.getElementById('loading'), b = document.createElement('button'); b.textContent = 'Reload'; b.style.cssText = 'display:block;margin:14px auto 0;padding:8px 18px;font:600 13px system-ui;cursor:pointer';
  b.onclick = () => location.reload(); l?.appendChild(b);
}, false);
// shaders are compiled off the main GPU thread before the first frame (renderer.compileAsync, KHR_parallel_shader_compile):
// compiling ~70 large programs in one go inside the first frame can stall the GPU long enough for the browser's
// watchdog to reset it (seen on Apple M-series with Chrome); error checks only in ?debug (they force a wait per program)
renderer.debug.checkShaderErrors = /[?&]debug\b/.test(location.search);
let gfxReady = false, frameNo = 0;
// quality presets (remembered on this device): High = everything, Medium = lower resolution, Low = no AO/bloom
const QUALITY = { high: { dpr: 1.5, move: 1.0, fx: true }, medium: { dpr: 1.0, move: 0.75, fx: true }, low: { dpr: 0.85, move: 0.6, fx: false } };
let qName = 'high'; try { qName = localStorage.getItem('a320q') || (LITE ? 'medium' : 'high'); } catch (e) { qName = LITE ? 'medium' : 'high'; }
if (!QUALITY[qName]) qName = 'high';
let DPR_FULL = Math.min(window.devicePixelRatio, QUALITY[qName].dpr), DPR_MOVE = QUALITY[qName].move;
renderer.setPixelRatio(DPR_FULL);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NeutralToneMapping;   // neutral, sim-like colour response
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
checkFloatLinear(renderer);
renderer.shadowMap.type = LITE ? THREE.PCFSoftShadowMap : THREE.VSMShadowMap;   // VSM: wide soft sun penumbras on laptops

const scene = new THREE.Scene();

// Reflections come from the same sky the crew sees through the windows
const envScene = new THREE.Scene(); envScene.add(makeSky(10));
const ground = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.MeshBasicMaterial({ color: 0x6d706e }));
ground.rotation.x = -Math.PI / 2; ground.position.y = -1.2; envScene.add(ground);
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(envScene, 0.02).texture;
scene.environmentIntensity = 0.5;   // satin panels: soft reflections, no plastic shine

// Sunlight through the windshield, sky fill, and a faint warm dome light
const sun = new THREE.DirectionalLight(0xfff1dd, 3.0);
sun.position.copy(SUN_DIR).multiplyScalar(12).add(new THREE.Vector3(0, 0.8, 0.5));
sun.target.position.set(0, 0.8, 0.5);
sun.castShadow = true; sun.shadow.mapSize.set(LITE ? 1024 : 2048, LITE ? 1024 : 2048);
Object.assign(sun.shadow.camera, { left: -2.0, right: 2.0, top: 2.0, bottom: -2.0, near: 2, far: 30 });
sun.shadow.bias = -0.0003; sun.shadow.normalBias = 0.015; sun.shadow.radius = 6; sun.shadow.blurSamples = 12;
// the cockpit and the sun do not move: draw the shadow map once, not every frame
renderer.shadowMap.autoUpdate = false; renderer.shadowMap.needsUpdate = true;
scene.add(sun, sun.target);
// ground colour = light bouncing back up off the panels, floor and seats onto the overhead
scene.add(new THREE.HemisphereLight(0xdde3e8, 0x8c877f, 1.0));
const hemi = scene.children[scene.children.length - 1];
const dome = new THREE.PointLight(0xfff0da, 0.45, 3.2, 2); dome.position.set(0, 1.85, 1.3); scene.add(dome);
// soft upward bounce from the sunlit pedestal and panels, so the overhead is never pitch black
const bounce = new THREE.PointLight(0xe9e3d8, 0.8, 2.6, 2); bounce.position.set(0, 0.75, 0.75); scene.add(bounce);

const camera = new THREE.PerspectiveCamera(68, 1, 0.01, 60);
const { refs } = buildCockpit(scene);
// the outside world (New York JFK, or Delhi with ?apt=VIDP), drawn first with its own camera; the cockpit is drawn over it
const world = new World({ lite: LITE });
setTimeout(() => (window.requestIdleCallback || setTimeout)(() => world.loadOwn(), { timeout: 3000 }), 3000);   // fetch the detailed aircraft in the background (once per browser, then from cache)
if (/[?&](phototest|debug)\b/.test(location.search)) { window.__world = world; }   // test hook
// drone view: fly around the airport (C); the cockpit is hidden and your aircraft is drawn outside meanwhile
const drone = new Drone(world, canvas, { onToggle: (on) => { scene.visible = !on; world.showOwn(on); document.getElementById('drone-btn')?.classList.toggle('sel', on); const h = document.getElementById('drone-help'); if (h) h.style.display = on ? 'block' : 'none'; } });
world.drone = drone;
renderer.autoClear = false;
const controls = new CockpitCamera(camera, canvas, scene);
if (window.__world) window.__cam = controls;   // test hook

// Post-processing: multisampled render + ambient occlusion + tone mapping
// the world in two depth ranges: past ~400 m, then clear the depth and draw the near part. One range from 1.5 m to
// 40 km left a 24-bit depth buffer only ~4 cm deep at 1 km, so every runway, taxiway, apron and marking (a few cm
// above the ground under it) fought the ground and flickered as you moved. Nothing is moved or raised: the wheels
// still sit exactly on the pavement. The sky, clouds and contrails are drawn only in the far range, rain only near.
const SPLIT = 400, NOSPLIT = !/[?&]split\b/.test(location.search);   // off by default for now: on some Macs (Apple M4, Chrome) the double draw reset the GPU
function drawWorld(r) {
  const c = world.camera, sc = world.scene, n0 = c.near, f0 = c.far, bg = sc.background, ac = r.autoClear; r.autoClear = false;
  r.clear();
  if (NOSPLIT) { r.render(sc, c); r.autoClear = ac; return; }
  const farOnly = [world.sky, world.clouds?.mesh, ...(world.contrails?.trails || []).map((t) => t.mesh)].filter(Boolean), nearOnly = [world.weather?.mesh].filter(Boolean);
  const nv = nearOnly.map((o) => o.visible); nearOnly.forEach((o) => (o.visible = false));
  c.near = SPLIT * 0.97; c.updateProjectionMatrix(); r.render(sc, c);
  const fv = farOnly.map((o) => o.visible); farOnly.forEach((o) => (o.visible = false)); nearOnly.forEach((o, i) => (o.visible = nv[i]));
  r.clearDepth(); sc.background = null; c.near = n0; c.far = SPLIT; c.updateProjectionMatrix(); r.render(sc, c);
  farOnly.forEach((o, i) => (o.visible = fv[i])); sc.background = bg; c.far = f0; c.updateProjectionMatrix(); r.autoClear = ac;
}
let composer = null, gtao = null, bloom = null, airPass = null, gradePass = null, slowGpu = false;
if (!LITE) {
  const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
  composer = new EffectComposer(renderer, rt);
  { const wp = new Pass(); wp.needsSwap = false; wp.render = (r, w, read) => { r.setRenderTarget(wp.renderToScreen ? null : read); drawWorld(r); }; composer.addPass(wp); }
  // the cabin window frame, in its own depth range (world.nearCam): drawn over the view out, never fighting it
  { const np = new Pass(); np.needsSwap = false; np.render = (r, w, read) => { if (!world.cabinView) return; r.setRenderTarget(np.renderToScreen ? null : read);
      const bg = world.scene.background; world.scene.background = null; const ac = r.autoClear; r.autoClear = false; r.clearDepth(); r.render(world.scene, world.nearCam); r.autoClear = ac; world.scene.background = bg; };
    composer.addPass(np); }
  { const cp = new RenderPass(scene, camera); cp.clear = false; cp.clearDepth = true; composer.addPass(cp); }
  // a bad pixel (not a number, or infinite) would be smeared into a black square by the bloom and AO passes: zero it
  composer.addPass(new ShaderPass({ uniforms: { tDiffuse: { value: null } }, vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'uniform sampler2D tDiffuse; varying vec2 vUv; void main() { vec4 c = texture2D(tDiffuse, vUv); if (any(isnan(c)) || any(isinf(c))) c = vec4(0.0, 0.0, 0.0, 1.0); gl_FragColor = vec4(clamp(c.rgb, 0.0, 64.0), c.a); }' }));
  gtao = new GTAOPass(scene, camera, 1, 1);
  gtao.updateGtaoMaterial({ radius: 0.13, distanceExponent: 1.4, thickness: 0.8, scale: 1.15, samples: 12 });   // contact shadows in every panel gap and around every control
  gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 8 });
  gtao.blendIntensity = 1.0;
  composer.addPass(gtao);
  // glow around lit lights and displays only (threshold above anything the daylight scene reaches, the sun disc aside)
  // the air and the lens, in HDR before the bloom: heat shimmer in the engines' exhaust (seen from the cabin window
  // or the drone), and the sun's lens flare - ghosts along the line through the centre and a soft starburst - only
  // when the sun disc itself is actually visible (read from the image, so the cockpit frame or a cloud hides it)
  airPass = new ShaderPass({ uniforms: { tDiffuse: { value: null }, sunUV: { value: new THREE.Vector3(0, 0, 0) }, aspect: { value: 1 }, time: { value: 0 },
      hz0: { value: new THREE.Vector4() }, hz1: { value: new THREE.Vector4() }, hzW: { value: new THREE.Vector2() }, hzK: { value: 0 },
      dofOn: { value: 0 }, wq0: { value: new THREE.Vector4() }, wq1: { value: new THREE.Vector4() }, px: { value: new THREE.Vector2(1 / 1280, 1 / 720) } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform sampler2D tDiffuse; uniform vec3 sunUV; uniform float aspect, time, hzK, dofOn; uniform vec4 hz0, hz1, wq0, wq1; uniform vec2 hzW, px; varying vec2 vUv;
      float edgeD(vec2 a, vec2 b, vec2 p){ vec2 e = b - a; vec2 n = normalize(vec2(e.y, -e.x)); return dot(p - a, n); }
      float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float n21(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
      float plume(vec4 seg, float w, out float along){ vec2 a = seg.xy, b = seg.zw, pa = vUv - a, ba = b - a; float t = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-6), 0.0, 1.0); along = t;
        vec2 d = (pa - ba * t) * vec2(aspect, 1.0); return 1.0 - smoothstep(0.0, w * (0.6 + 1.4 * t), length(d)); }
      void main(){
        vec2 uv = vUv;
        if (hzK > 0.0) {   // shimmer: the hot gas bends the light behind it, strongest just aft of the nozzle
          float t0, t1; float m = plume(hz0, hzW.x, t0) * (1.0 - t0) + plume(hz1, hzW.y, t1) * (1.0 - t1);
          if (m > 0.0) { vec2 q = uv * vec2(aspect, 1.0) * 180.0; uv += (vec2(n21(q + vec2(0.0, time * 9.0)), n21(q + vec2(5.2, time * 11.0))) - 0.5) * 0.0045 * m * hzK; }
        }
        vec3 c = texture2D(tDiffuse, uv).rgb;
        // window seat: your eye focuses on the view outside, so the frame and the wall inches away go soft (depth
        // of field), sharp again inside the window opening (projected each frame)
        if (dofOn > 0.5) {
          vec2 p = vUv * vec2(aspect, 1.0), A = wq0.xy * vec2(aspect, 1.0), B = wq0.zw * vec2(aspect, 1.0), C = wq1.xy * vec2(aspect, 1.0), D = wq1.zw * vec2(aspect, 1.0);
          float s1 = edgeD(A, B, p), s2 = edgeD(B, C, p), s3 = edgeD(C, D, p), s4 = edgeD(D, A, p), sg = sign(s1 + s2 + s3 + s4);
          float inside = min(min(s1 * sg, s2 * sg), min(s3 * sg, s4 * sg));
          float k = 1.0 - smoothstep(-0.01, 0.025, inside);
          if (k > 0.0) { vec3 acc = vec3(0.0); float r = 3.5 * k;
            for (int i = 0; i < 12; i++) { float a = float(i) * 2.39996, rr = sqrt((float(i) + 0.5) / 12.0) * r; acc += texture2D(tDiffuse, uv + vec2(cos(a), sin(a)) * rr * px).rgb; }
            c = mix(c, acc / 12.0, k); }
        }
        if (sunUV.z > 0.0) {
          // light shafts: the bright sky streaming past whatever stands in front of it (cockpit posts, clouds, the
          // tail), smeared towards the sun - the beams you see in haze at a low sun
          { vec2 st = (sunUV.xy - vUv) / 24.0; vec2 sp2 = vUv; float acc = 0.0, wgt = 1.0;
            for (int i = 0; i < 24; i++) { sp2 += st; float l = dot(texture2D(tDiffuse, sp2).rgb, vec3(0.2126, 0.7152, 0.0722)); acc += max(l - 1.1, 0.0) * wgt; wgt *= 0.95; }
            float fall = exp(-length((vUv - sunUV.xy) * vec2(aspect, 1.0)) * 2.2);
            c += vec3(1.0, 0.86, 0.66) * acc / 24.0 * 0.22 * fall * sunUV.z; }
          vec2 sp = sunUV.xy; float vis = 0.0;
          for (int i = 0; i < 5; i++) { vec2 o = vec2(float(i % 3) - 1.0, float(i / 3) - 0.5) * 0.004; vis += smoothstep(6.0, 20.0, dot(texture2D(tDiffuse, sp + o).rgb, vec3(0.33))); }
          vis = vis / 5.0 * sunUV.z;
          if (vis > 0.0) {
            vec2 d = (vUv - sp) * vec2(aspect, 1.0); float r = length(d), an = atan(d.y, d.x);
            float star = pow(abs(cos(an * 3.0)), 60.0) * exp(-r * 9.0) * 0.6 + exp(-r * 22.0) * 0.5;   // six soft rays (a six-blade aperture)
            vec3 fl = vec3(1.0, 0.92, 0.8) * star;
            // ghosts: reflections between the lens elements, on the line from the sun through the centre
            for (int k = 0; k < 5; k++) { float f = k == 0 ? -0.35 : k == 1 ? -0.7 : k == 2 ? 0.45 : k == 3 ? -1.25 : 0.9;
              vec2 g = 0.5 + (sp - 0.5) * f; float gr = length((vUv - g) * vec2(aspect, 1.0)), sz = 0.02 + 0.035 * float(k % 3);
              vec3 tint = k == 0 ? vec3(0.4, 0.8, 0.5) : k == 1 ? vec3(0.8, 0.5, 0.9) : k == 2 ? vec3(0.9, 0.7, 0.4) : k == 3 ? vec3(0.4, 0.6, 1.0) : vec3(1.0, 0.6, 0.4);
              fl += tint * (smoothstep(sz, sz * 0.7, gr) * 0.09 + smoothstep(sz * 1.05, sz, gr) * 0.05); }
            c += fl * vis * 1.6;
          }
        }
        gl_FragColor = vec4(c, 1.0);
      }` });
  composer.addPass(airPass);
  bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.32, 0.45, 1.05);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  // colour grade, after tone mapping (display colours), as a camera / MSFS image is graded: a touch more contrast in
  // the mids, blacks lifted a hair and cooled, highlights warmed, saturation nudged up in the mids but held back in the
  // brights, and a soft lens vignette towards the corners
  composer.addPass(gradePass = new ShaderPass({ uniforms: { tDiffuse: { value: null }, nightG: { value: 0 }, warmG: { value: 0 }, blueG: { value: 0 }, seed: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform sampler2D tDiffuse; uniform float nightG, warmG, blueG, seed; varying vec2 vUv;
      void main() {
        vec3 c = texture2D(tDiffuse, vUv).rgb;
        float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
        c = mix(c, smoothstep(0.0, 1.0, c), 0.22);                                    // gentle S-curve
        c = c * (1.0 - 0.018) + vec3(0.010, 0.012, 0.018) * (1.0 - l);                // lifted, cool blacks
        c *= mix(vec3(1.0), vec3(1.025, 1.0, 0.965), smoothstep(0.45, 1.0, l));       // warm highlights
        float sat = mix(1.08, 0.97, smoothstep(0.6, 1.0, l)); c = mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), c, sat);
        // time of day: golden hour warms the mids and highlights, the blue hour cools the shadows
        c *= mix(vec3(1.0), vec3(1.06, 1.0, 0.9), warmG * smoothstep(0.1, 0.7, l));
        c = mix(c, c * vec3(0.9, 0.97, 1.1), blueG * (1.0 - smoothstep(0.2, 0.8, l)));
        vec2 d = vUv - 0.5; c *= 1.0 - dot(d, d) * mix(0.28, 0.4, nightG);            // vignette
        // fine film grain, only noticeable in the dark
        float gn = fract(sin(dot(vUv * 1000.0 + seed, vec2(12.9898, 78.233))) * 43758.5453) - 0.5; c += gn * 0.018 * nightG * (1.0 - l);
        gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
      }` }));
}

// view buttons
const bar = document.getElementById('views');
for (const [key, v] of Object.entries(VIEWS)) {
  const b = document.createElement('button'); b.textContent = v.label; b.dataset.view = key;
  b.onclick = () => { controls.goTo(key); mark(key); };
  bar.appendChild(b);
}
// day / night: at night the sun and sky go, the panel legends and lines glow (integral lighting), the dome and
// the flood lights under the glareshield light the panels softly
const flood = [-0.45, 0.45].map((x) => { const l = new THREE.SpotLight(0xffe2b8, 0, 1.6, 0.9, 0.8, 2); l.position.set(x, 0.86, 0.36); l.target.position.set(x, 0.55, 0.05); scene.add(l, l.target); return l; });
let night = false;
// the cockpit's own night switch-over (panel lighting, sky behind the windows) when it gets dark outside
// a sensible night set-up when it gets dark (as a crew would set it): dome DIM, floods and integral lighting up,
// console lights DIM. Only knobs still at their daytime settings are touched; anything you set yourself is kept.
function nightLightsPreset(force) {
  if (!sim) return; const set = (id, v, day) => { const cur = sim.val(id); if (cur === undefined) return; if (force || cur === day) sim.set(id, v); };
  set('signsIntLt.dome', 1, 2); set('floodLt-1.floodMain', 0.7, 0); set('floodLt1.floodPed', 0.65, 0); set('floodLt-1.integMain', 0.85, 1); set('signsIntLt.ovhdInteg', 0.85, 1);
  set('lighting-1.console-1', 1, 2); set('lighting1.console1', 1, 2); sim.dirty = true; dirty = 3;
}
function cockpitNight(on) {
  night = on; if (on) nightLightsPreset(false);
  lighting?.setNight(on); if (sim) { sim.night = on ? 0.16 : 0; sim.dirty = true; }
  scene.traverse((o) => { if (o.userData.isSky) o.visible = !on; if (o.userData.nightOnly) o.visible = on; });
  if (scene.fog) scene.fog.color.set(on ? 0x06080c : 0xdbe3e8);
  renderer.shadowMap.needsUpdate = true; dirty = 3;
  document.getElementById('night-btn')?.classList.toggle('sel', on);
}
// the time of day: the world's sun and atmosphere; the cockpit follows the light each frame (see lightCockpit)
function setTime(h) { world.setTime(h); const r = document.getElementById('tod'); if (r) { r.value = String(world.hours); updTod(); } dirty = 3; }
function setNight(on) { setTime(on ? 22 : 13); }
// sunlight and sky light in the cockpit, and the eye's exposure, from the physical atmosphere: noon is the
// reference; at dusk the light drops and reddens and the eye opens up (slowly, ~1.5 s, as eyes and cameras do)
const lum = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
let expo = 1.0; const _fl = new THREE.Vector3();
function lightCockpit(dt) {
  const ls = lum(LIGHT.sun), lk = lum(LIGHT.sky), n = LIGHT.night;
  lighting?.setSpill?.(n * Math.max(0, 1 - (world.pose.h || 0) / 150));
  if (n > 0.55 && !night) cockpitNight(true); else if (n < 0.45 && night) cockpitNight(false);
  const cs = WU.cloudSh.value, ks = (ls / 1.55) * cs, kk = lk / 0.42;   // under cloud the sun's direct light goes
  sun.intensity = 3.0 * ks * (1 - n); if (ls > 1e-4) sun.color.setRGB(LIGHT.sun[0] / ls, LIGHT.sun[1] / ls, LIGHT.sun[2] / ls).multiplyScalar(1).lerp(new THREE.Color(1, 0.945, 0.865), 0.15);
  hemi.intensity = Math.max(0.04 + 0.16 * (lighting?.spill || 0), 1.0 * Math.min(1.3, kk)); if (lk > 1e-4) hemi.color.setRGB(LIGHT.sky[0] / lk, LIGHT.sky[1] / lk, LIGHT.sky[2] / lk).lerp(new THREE.Color(0xdde3e8), 0.5);
  scene.environmentIntensity = Math.max(0.03, 0.5 * Math.min(1.3, kk)); bounce.intensity = Math.max(0.05, 0.8 * Math.min(1.2, 0.6 * ks + 0.4 * kk));
  // exposure: adapt partly to the scene's brightness (full adaptation would make dusk look like noon)
  const target = n > 0.999 ? 1.25 : Math.max(0.85, Math.min(4.5, Math.pow(0.62 / Math.max(LIGHT.lum, 1e-4), 0.6))) * (1 - n) + 1.25 * n;
  expo += (target - expo) * (1 - Math.exp(-dt / 1.5)); renderer.toneMappingExposure = expo;
  // the glass sees the same light: the sun in the cockpit frame, its colour, sky and horizon
  world.sunInCockpit(GLASS_U.gSun.value); GLASS_U.gSunCol.value.setRGB(...LIGHT.sun).multiplyScalar(WU.cloudSh.value); GLASS_U.gSky.value.setRGB(...LIGHT.sky);
  GLASS_U.gHz.value.copy(WU.fogCol.value); GLASS_U.gNight.value = n;
  if (airPass) {   // sun on screen (for the flare) and the engines' hot exhaust (for the shimmer)
    const wc = world.camera, el = LIGHT.elev * 57.3, W2 = renderer.domElement.width, H2 = renderer.domElement.height; airPass.uniforms.aspect.value = W2 / H2; airPass.uniforms.time.value = performance.now() / 1000;
    const sp = _fl.copy(WU.sunDir.value).multiplyScalar(20000).add(WU.camPos.value).project(wc), su = airPass.uniforms.sunUV.value;
    const onScr = sp.z < 1 && Math.abs(sp.x) < 1.3 && Math.abs(sp.y) < 1.3 && el > -1;
    su.set(sp.x * 0.5 + 0.5, sp.y * 0.5 + 0.5, onScr ? WU.cloudSh.value * (1 - LIGHT.night) * Math.min(1, (el + 1) / 3) : 0);
    const E = systems?.s?.eng, M = world.own.matrixWorld; let k = 0;
    if (E && (drone.active || drone.cab)) {
      const pr = (x, y, z) => _fl.set(x, y, z).applyMatrix4(M).project(wc).clone();
      const seg = (x, v, w) => { const a = pr(x, 2.0, 11.9), b = pr(x, 2.6, 26), c = pr(x + 0.9, 2.0, 11.9); if (a.z > 1 || b.z > 1) return false;
        v.set(a.x * 0.5 + 0.5, a.y * 0.5 + 0.5, b.x * 0.5 + 0.5, b.y * 0.5 + 0.5); w.v = Math.hypot((c.x - a.x) * 0.5 * (W2 / H2), (c.y - a.y) * 0.5); return true; };
      const wl = {}, wr = {}; const okL = seg(-5.6, airPass.uniforms.hz0.value, wl), okR = seg(5.6, airPass.uniforms.hz1.value, wr);
      airPass.uniforms.hzW.value.set(okL && (E[0].n1 || 0) > 15 ? wl.v : 0, okR && (E[1].n1 || 0) > 15 ? wr.v : 0);
      k = Math.max(E[0].n1 || 0, E[1].n1 || 0) > 15 ? 0.5 + 0.5 * Math.max(E[0].n1 || 0, E[1].n1 || 0) / 100 : 0;
    }
    airPass.uniforms.hzK.value = k;
    // the window opening on screen (its four corners), for the window-seat depth of field
    const wf = world.winFrame; airPass.uniforms.dofOn.value = drone.cab && wf?.visible ? 1 : 0;
    if (airPass.uniforms.dofOn.value) { const pc = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => { const v = _fl.set(a * WW * 0.5, b * WH * 0.5, -0.095).applyMatrix4(wf.matrixWorld).project(wc); return [v.x * 0.5 + 0.5, v.y * 0.5 + 0.5]; });
      airPass.uniforms.wq0.value.set(pc[0][0], pc[0][1], pc[1][0], pc[1][1]); airPass.uniforms.wq1.value.set(pc[2][0], pc[2][1], pc[3][0], pc[3][1]); airPass.uniforms.px.value.set(1 / W2, 1 / H2); }
  }
  if (gradePass) { const e = LIGHT.elev * 57.3, sm = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
    gradePass.uniforms.warmG.value = sm(-2, 2, e) * (1 - sm(6, 14, e)) * WU.cloudSh.value; gradePass.uniforms.blueG.value = sm(1, -3, e) * (1 - sm(-8, -12, e)); gradePass.uniforms.seed.value = Math.random() * 100; gradePass.uniforms.nightG.value = LIGHT.night; }
  { const ias = own ? (own.fm.info().ias || 0) * 0.5144 : 0; world.weather.update(dt, ias); if (own) { own.fm.wind = world.weather.windNED; own.fm.wet = WU.wet.value; BRAKE_T.value = own.brakeT || 0; } GLASS_U.gRain.value = RAIN_U.rainAmt.value; GLASS_U.gSpeed.value = ias; GLASS_U.gTime.value = performance.now() / 1000; }
}
const stick = new Stick(canvas, { onToggle: (on) => document.getElementById('stick-btn')?.classList.toggle('sel', on) }); stick.blocked = () => drone.active && !drone.cab;
// hold-to-look while flying turns your head in the cockpit, or at a window seat; the wheel zooms either way
stick.cam = { look: (dx, dy) => { if (drone.cab) { drone.cab.yaw -= dx * 0.18; drone.cab.pitch = Math.max(-89, Math.min(89, drone.cab.pitch - dy * 0.18)); } else controls.look(dx, dy); }, zoom: (d) => controls.zoom(d) };
drone.passPointer = () => stick.on;
{ const b = document.createElement('button'); b.id = 'stick-btn'; b.textContent = 'Stick (V)'; b.title = 'Fly with the mouse: the pointer is the sidestick (V or Esc to release)'; b.onclick = () => stick.toggle(); bar.appendChild(b); }
{ const b = document.createElement('button'); b.id = 'cabin-btn'; b.textContent = 'Cabin (B)'; b.title = 'Sit at a window: ahead of the wing, then behind it (B again); drag to look'; b.onclick = () => drone.cabinNext(); bar.appendChild(b); }
{ const b = document.createElement('button'); b.id = 'drone-btn'; b.textContent = 'Drone (C)'; b.title = 'Fly a free camera round the airport'; b.onclick = () => drone.toggle(); bar.appendChild(b);
  const h = document.createElement('div'); h.id = 'drone-help'; h.style.cssText = 'display:none;position:fixed;left:50%;top:64px;transform:translateX(-50%);z-index:6;background:rgba(14,18,24,.78);color:#dfe6ee;font:12px system-ui;padding:6px 12px;border-radius:8px;pointer-events:none';
  h.textContent = 'Drone: W A S D / arrows move · R / F up, down · drag to look · wheel speed · Shift fast · C or Esc back to the cockpit'; document.body.appendChild(h); }
{ const b = document.createElement('button'); b.id = 'ckpt-lt-btn'; b.textContent = 'Cockpit lights'; b.title = 'Night lighting: dome, panel floods, integral and console lights (needs aircraft power; again: all off)';
  b.onclick = () => { if (!sim) return; const on = !b.classList.contains('sel'); b.classList.toggle('sel', on);
    if (on) { nightLightsPreset(true); sim.set('signsIntLt.dome', 0); }
    else { for (const [id, v] of [['signsIntLt.dome', 2], ['floodLt-1.floodMain', 0], ['floodLt1.floodPed', 0], ['lighting-1.console-1', 2], ['lighting1.console1', 2]]) sim.set(id, v); }
    dirty = 3; }; bar.appendChild(b); }
{ const b = document.createElement('button'); b.id = 'night-btn'; b.textContent = 'Night'; b.title = 'Jump to 22:00 (again: back to 13:00)'; b.onclick = () => setNight(!night); bar.appendChild(b); }
// time of day: a slider in local time at the airport
var updTod = () => {};
{ const w = document.createElement('label'); w.className = 'tod'; w.title = 'Time of day at the airport (local)';
  w.style.cssText = 'display:inline-flex;align-items:center;gap:6px;font:12px system-ui;color:#dfe6ee;padding:0 8px';
  const r = document.createElement('input'); r.type = 'range'; r.id = 'tod'; r.min = '0'; r.max = '24'; r.step = '0.05'; r.value = '13'; r.style.width = '120px';
  const t = document.createElement('span'); t.style.minWidth = '38px';
  updTod = () => { const h = Number(r.value), hh = Math.floor(h) % 24, mm = Math.floor((h - Math.floor(h)) * 60); t.textContent = String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0'); };
  r.oninput = () => { world.setTime(Number(r.value)); updTod(); dirty = 3; };
  updTod(); w.append(t, r); bar.appendChild(w); }
// weather: clear, overcast, rain
{ const sel = document.createElement('select'); sel.id = 'wx'; sel.title = 'Weather';
  sel.style.cssText = 'font:12px system-ui;background:#1b2128;color:#dfe6ee;border:1px solid #3a434d;border-radius:6px;padding:4px 6px;margin:0 6px';
  for (const [k, v] of Object.entries(WX)) { const o = document.createElement('option'); o.value = k; o.textContent = v.label; sel.appendChild(o); }
  sel.onchange = () => { world.weather.set(sel.value); dirty = 3; }; bar.appendChild(sel); }
const mark = (key) => bar.querySelectorAll('button[data-view]').forEach((b) => b.classList.toggle('sel', b.dataset.view === key));
mark('cpt');

let dirty = 3; let sim = null, lighting = null, systems = null, own = null;
function resize() {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
  if (composer) { composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(w, h); }
  dirty = 3;
}
window.addEventListener('resize', resize); resize();

// Render only when something changes: saves battery on laptops and phones
let lastKey = '';
// Quality never drops: the chosen resolution, ambient occlusion and bloom are used for every frame, moving or not.
// Smoothness comes from drawing less (static parts merged into batches, see batch.js) and only when something changes.
const contentChanged = () => { dirty = Math.max(dirty, 1); };
const setQuality = (full) => {
  const pr = full ? DPR_FULL : DPR_MOVE; if (renderer.getPixelRatio() !== pr) { renderer.setPixelRatio(pr); resize(); }
  const fx = full && QUALITY[qName].fx; if (gtao) gtao.enabled = fx && !slowGpu; if (bloom) bloom.enabled = fx; if (airPass) airPass.enabled = fx;
  world.setQuality(qName);
};
{ const b = document.createElement('button'); const label = () => (b.textContent = 'Quality: ' + qName[0].toUpperCase() + qName.slice(1));
  label(); b.onclick = () => { qName = { high: 'medium', medium: 'low', low: 'high' }[qName]; try { localStorage.setItem('a320q', qName); } catch (e) { /* storage unavailable */ }
    DPR_FULL = Math.min(window.devicePixelRatio, QUALITY[qName].dpr); DPR_MOVE = QUALITY[qName].move; label(); setQuality(true); dirty = 3; };
  bar.appendChild(b); }
setQuality(true);
// Photo scenery (Google 3D tiles through Cesium ion): button cycles it on/off; the label shows its state.
// Shift+click the button to paste a different Cesium ion token. Credits the providers require sit bottom left.
{ const b = document.createElement('button'); b.title = 'Real 3D photo scenery around the airport (needs internet). Shift+click: set a Cesium ion token';
  const cred = document.createElement('div'); cred.id = 'photo-credits';
  cred.style.cssText = 'display:none;position:fixed;left:8px;bottom:6px;z-index:6;max-width:60vw;color:#e8edf2;font:10px system-ui;text-shadow:0 0 3px #000;pointer-events:auto;line-height:1.3';
  document.body.appendChild(cred);
  const label = (st, msg) => { b.textContent = 'Scenery: ' + (st === 'on' ? 'Photo' : st === 'loading' ? 'Photo…' : st === 'failed' ? 'Built (photo failed)' : 'Built'); b.classList.toggle('sel', st === 'on'); if (st === 'failed') b.title = 'Photo scenery failed: ' + msg + '. Click to retry.'; };
  world.photo.on(label);
  b.onclick = (ev) => {
    if (ev.shiftKey) { const t = prompt('Cesium ion access token (leave empty to use the built-in one):', ''); if (t === null) return; photoPrefs.token = t; world.photo.stop(); photoPrefs.on = true; world.photo.start(renderer, qName); return; }
    if (world.photo.state === 'on' || world.photo.state === 'loading') { photoPrefs.on = false; world.photo.stop(); }
    else { photoPrefs.on = true; world.photo.start(renderer, qName); }
    dirty = 3;
  };
  bar.appendChild(b);
  let credKey = '';
  setInterval(() => {   // refresh the credits twice a second (they change with what is in view)
    const on = world.photo.state === 'on' && !!world.photo.tiles; cred.style.display = on ? 'block' : 'none'; if (!on) return;
    const at = world.photo.attributions(); const key = at.map((a) => a.type + a.value).join('|'); if (key === credKey) return; credKey = key;
    cred.replaceChildren(...at.map((a) => { const s = document.createElement('span'); s.style.marginRight = '8px';
      if (a.type === 'html') s.innerHTML = a.value; else if (a.type === 'image') { const i = new Image(); i.src = a.value; i.style.cssText = 'height:16px;vertical-align:middle'; s.appendChild(i); } else s.textContent = a.value;
      s.querySelectorAll('img').forEach((i) => { i.style.height = '16px'; i.style.verticalAlign = 'middle'; }); s.querySelectorAll('a').forEach((x) => { x.target = '_blank'; x.style.color = '#cde'; });
      return s; }));
  }, 500);
  if (photoPrefs.on) world.photo.start(renderer, qName); }
let tPrev = performance.now(), sysAcc = 0, frameMs = 16;
const _sun = new THREE.Vector3(), _sunLast = new THREE.Vector3(), _sunOff = new THREE.Vector3(0, 0.8, 0.5);
renderer.setAnimationLoop(() => {
  if (!gfxReady) { tPrev = performance.now(); return; }
  if (++frameNo === 1 || frameNo === 30 || frameNo === 300) console.info(`frame ${frameNo} at ${Math.round(performance.now())} ms`);   // where a graphics reset happens, if one does
  const now = performance.now(), dt = Math.min(0.1, (now - tPrev) / 1000); tPrev = now;
  // a slow computer: the contact-shadow pass (the costliest) is dropped so the world keeps moving smoothly
  frameMs = frameMs * 0.97 + dt * 1000 * 0.03;
  if (gtao && gtao.enabled && frameMs > 48 && now > 8000) { gtao.enabled = false; slowGpu = true; console.info('slow frames: contact shadows off'); }
  if (systems) { sysAcc += dt; while (sysAcc >= 0.1) { try { systems.tick(0.1); } catch (e) { if (!window._sysErr) { window._sysErr = true; console.error('systems', e); } } sysAcc -= 0.1; } }
  if (sim && sim.update(dt)) contentChanged();
  drone.step(dt); stick.update(dt); if (own) { own.stick.x = stick.x; own.stick.y = stick.y; }
  if (own && refs.gearInd) {   // LDG GEAR lights: green down & locked, red in transit, off up & locked (needs DC power)
    const gp = own.fm.gear, lev = sim.val('gear.lever') ?? 1, pwr = systems?.s?.elec?.dcEss !== false;
    const col = !pwr || (gp < 0.01 && !lev) ? 0x000000 : gp > 0.99 && lev ? 0x16e35a : 0xff2a1a;
    for (const m of refs.gearInd) if (m.emissive.getHex() !== col) { m.emissive.setHex(col); m.color.setHex(col ? 0x101010 : 0x0b0d0e); dirty = Math.max(dirty, 1); }
  }
  world.extState = lighting?.ext || {};
  { const E = systems?.s?.eng, f = world.ownModel?.userData.setFans; if (E && f) f(E[0].n1, E[1].n1, dt); if (E) world.enginesRunning = Math.max(E[0].n1 || 0, E[1].n1 || 0) > 12; }   // engine fans turn with N1
  if (own && world.ownModel?.userData.setSurfaces) {   // control surfaces, flaps, slats, spoilers, wheels and wing flex follow the flight model
    const fm = own.fm, I = fm.info();
    world.ownModel.userData.setSurfaces({ da: fm.da, de: fm.de, dr: fm.dr, flaps: fm.flaps, spoil: Math.max(fm.spoil || 0, fm.gndSpl || 0), speed: I.u || 0, onGround: I.onGround, gearUp: (sim.val('gear.lever') ?? 1) === 0 }, dt);
    // wing flex: a spring with little damping (~1.3 Hz), pushed by lift x load factor, gusts in the air
    const F = flexState, lift = I.onGround ? Math.max(0, Math.min(1, (I.ias - 60) / 80)) : 1, nz = I.nz ?? 1;
    // slow gusts: smooth noise (a few seconds per swell), not per-frame random - the wing must never jitter
    F.t = (F.t || 0) + dt; const gust = Math.sin(F.t * 0.9) * 0.5 + Math.sin(F.t * 1.7 + 1.3) * 0.3 + Math.sin(F.t * 0.37 + 4.1) * 0.2;
    const tgt = -0.12 * (1 - lift) + lift * (0.55 * nz + (I.onGround ? 0 : gust * 0.06 * Math.min(1, (I.ias || 0) / 200))), om = 2 * Math.PI * 1.3;
    F.v += (om * om * (tgt - F.x) - 2 * 0.12 * om * F.v) * dt; F.x += F.v * dt;
    FLEX.tip.value = F.x; FLEX.inv.value.copy(world.own.matrixWorld).invert(); FLEX.up.value.setFromMatrixColumn(world.own.matrixWorld, 1).normalize();
  }
  if (refs.sidestickCpt && (stick.on || stick.x || stick.y)) {   // the captain's sidestick follows your mouse / arrow-key stick
    const c = sim.get('sidestick.capt'), v = [stick.x * 0.3, stick.y * 0.28];
    if (c && (Math.abs(c.value[0] - v[0]) > 0.002 || Math.abs(c.value[1] - v[1]) > 0.002)) sim.set(c, v);
  }
  try { world.step(dt, own?.nose()); } catch (e) { if (!window._wErr) { window._wErr = true; console.error('traffic', e); } }
  if (own) { try { own.step(dt); } catch (e) { if (!window._ownErr) { window._ownErr = true; console.error('ownship', e); } } }
  if (lighting && lighting.frame(now / 1000)) dirty = Math.max(dirty, 1);
  controls.update();
  const key = camera.position.toArray().concat(camera.quaternion.toArray(), [camera.fov]).map((v) => v.toFixed(5)).join();
  if (key !== lastKey) { lastKey = key; dirty = Math.max(dirty, 1); }
  // the world moves (traffic, your own aircraft): draw every frame
  world.frame(camera, now / 1000, renderer.domElement.height); lightCockpit(dt);
  world.reflections?.render(renderer, world.camera, qName);
  const sd = world.sunInCockpit(_sun); if (sd.distanceToSquared(_sunLast) > 1e-5) { _sunLast.copy(sd); sun.position.copy(sd).multiplyScalar(12).add(_sunOff); renderer.shadowMap.needsUpdate = true; }
  world.renderShadows(renderer);
  if (composer) composer.render();
  else { drawWorld(renderer); if (world.cabinView) { const bg = world.scene.background; world.scene.background = null; renderer.clearDepth(); renderer.render(world.scene, world.nearCam); world.scene.background = bg; } renderer.clearDepth(); renderer.render(scene, camera); }
  dirty = Math.max(0, dirty - 1);
});
say('Preparing graphics…');

window.cockpit = { THREE, scene, camera, controls, renderer, refs, lite: LITE, setNight, setTime, composer, world, invalidate: () => (dirty = 3) };
let screens = null; try { screens = paintDisplays(scene, refs); dirty = 3; } catch (e) { console.error('displays', e); }
applySkyOcclusion(scene);
// cockpit state, systems and interaction: every control is operable, the aircraft logic drives every light and screen
sim = new Sim(); sim.attachPanels(); registerPhysical(sim, refs);
// merge everything that never moves into batches (after every control is registered, before light pools exist)
{ const keep = [...sim.controls.values()].map((c) => c.obj).concat(Object.values(refs.screens || {}), refs.dcdu || [], refs.clock ? [refs.clock] : [], refs.gearIndMeshes || []);
  const rc = batchControls([...sim.controls.values()].map((c) => c.obj));
  const r = batchStatic(scene, { keep }); console.info(`batched ${r.merged} static + ${rc.merged} control meshes into ${r.made + rc.made}`); renderer.shadowMap.needsUpdate = true; }
lighting = makeLighting(scene, { dome, flood, invalidate: () => (dirty = Math.max(dirty, 2)) });
if (screens) screens.onChange = contentChanged;
systems = new Systems(sim, { ...lighting, screens }); sim.systems = systems;
const interaction = new Interaction(sim, camera, canvas, scene);
systems.sound = new CockpitSound(sim, systems);
systems.atc = new AtcPilot(sim, systems);   // hold SPACE to talk to Ground / Tower
own = new Ownship(world, sim, systems); systems.own = own; if (window.__world) window.__own = own;
try { makeFlyPanel({ sim, systems, own, stick, drone }); } catch (e) { console.error('fly panel', e); }
// the live map / flight planner, and a small flight-mode strip at the bottom of the screen (FMA: LOC / G/S go green)
const fmap = new FlightMap(own);
{ const b = document.createElement('button'); b.textContent = 'Map (M)'; b.title = 'Live map and flight plan: type a destination, Fly to'; b.onclick = () => fmap.toggle(); bar.appendChild(b); }
{ const d = document.createElement('div'); d.id = 'fma-strip'; d.style.cssText = 'position:fixed;left:50%;bottom:86px;transform:translateX(-50%);z-index:5;font:600 11px system-ui;letter-spacing:.5px;color:#cfd8e2;background:rgba(8,12,16,.6);padding:3px 10px;border-radius:6px;pointer-events:none;white-space:nowrap';
  document.body.appendChild(d);
  const span = (t, col) => `<span style="color:${col};margin:0 6px">${t}</span>`;
  setInterval(() => { const F = own.ap.fma || {}, D = F.ils;
    d.innerHTML = span(F.athr || 'A/THR off', F.athr && !F.athrArmed ? '#4be36a' : '#7d8a97') + '|' + span(F.vert || '—', '#4be36a') + '|' + span(F.lat || '—', '#4be36a') + (F.armed ? span(F.armed, '#46c8ff') : '') + '|'
      + span('LOC', F.loc ? '#4be36a' : D ? '#cfd8e2' : '#4a5560') + span('G/S', F.gs ? '#4be36a' : D ? '#cfd8e2' : '#4a5560') + (D ? span(`ILS ${D.id} ${D.locDots.toFixed(1)}/${D.gsDots.toFixed(1)}`, '#e48cff') : '') + '|' + span(F.ap || 'AP off', F.ap ? '#4be36a' : '#7d8a97'); }, 250); }   // your aircraft rolling on the ground
applyPreset(sim, systems, 'cold');
setTimeout(preloadVoice, 1500);   // the radio voice loads in the background from the start, so it is ready when the batteries go on
Object.assign(window.cockpit, { sim, systems, interaction, own, preset: (n) => applyPreset(sim, systems, n) });
{ const st = document.getElementById('state') || bar;
  // airport menu: picking one reloads the cockpit there (remembered in this browser; ?apt=XXXX in the address works too)
  const ap = document.createElement('select'); ap.title = 'Airport: where your aircraft starts'; ap.style.cssText = 'font:600 12px system-ui;padding:6px 8px;border-radius:6px;background:#1d242c;color:#e8edf2;border:1px solid #3a4652;cursor:pointer';
  for (const [k, n] of AIRPORTS) { const o = document.createElement('option'); o.value = k; o.textContent = '✈ ' + n; o.selected = k === APT; ap.appendChild(o); }
  ap.onchange = () => { try { localStorage.setItem('a320-apt', ap.value); } catch (e) { /* no storage */ } const u = new URL(location.href); u.searchParams.set('apt', ap.value); location.href = u.toString(); };
  st.appendChild(ap);
  const checklist = new Checklist(sim, systems, controls);
  const cl = document.createElement('button'); cl.textContent = 'Checklist'; cl.title = 'A320 normal checklist and start-up procedure'; cl.onclick = () => checklist.toggle(); st.appendChild(cl);
  const b = document.createElement('button'); b.textContent = 'Cold & dark'; b.title = 'Everything off, ground power available'; b.onclick = () => { applyPreset(sim, systems, 'cold'); systems.atc.newFlight(); renderer.shadowMap.needsUpdate = true; }; st.appendChild(b);
  const snd = document.createElement('button'); snd.textContent = 'Sound: on'; snd.onclick = () => { const on = !systems.sound.enabled; systems.sound.setEnabled(on); snd.textContent = 'Sound: ' + (on ? 'on' : 'off'); }; st.appendChild(snd);
  const er = document.createElement('button'); er.textContent = 'Engines running'; er.title = 'Both engines at idle, parked'; er.onclick = () => { applyPreset(sim, systems, 'running'); renderer.shadowMap.needsUpdate = true; };
  const r = document.createElement('button'); r.textContent = 'Ready for start'; r.title = 'APU running, IRS aligned'; r.onclick = () => { applyPreset(sim, systems, 'ready'); renderer.shadowMap.needsUpdate = true; }; st.appendChild(r); st.appendChild(er); }

// build label + live scenery readout (press I): shows exactly what the scenery loader is doing in THIS browser
{ const BUILD = '20-Dec-v';
  const box = document.createElement('div'); box.id = 'scn-info';
  box.style.cssText = 'position:fixed;left:8px;bottom:58px;z-index:50;font:11px/1.35 ui-monospace,Menlo,monospace;color:#cfe3d0;background:rgba(10,14,18,.72);padding:4px 7px;border-radius:5px;pointer-events:none;white-space:pre';
  document.body.appendChild(box);
  let on = false;
  addEventListener('keydown', (e) => { if ((e.key === 'i' || e.key === 'I') && !e.metaKey && !e.ctrlKey && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '')) on = !on; });
  setInterval(() => {
    const ph = world.photo, t = ph?.tiles;
    if (!on || !t) { box.textContent = 'build ' + BUILD + (on ? '  · scenery off' : '  · I = scenery info'); return; }
    const s = t.stats, mb = Math.round(t.lruCache.cachedBytes / 1048576), max = Math.round(t.lruCache.maxBytesSize / 1048576);
    box.textContent = `build ${BUILD} · scenery ${ph.state} · quality ${ph.quality}\n` +
      `tiles ready ${s.loaded} · shown ${s.visible} · needed ${t.lruCache.usedSet.size}\n` +
      `downloading ${s.downloading + s.queued} · unpacking ${s.parsing} · refused ${s.refused}\n` +
      `memory ${mb} / ${max} MB · cameras ${t.cameras.length} (all-round x${ph.scoutK})`;
  }, 500);
}

// compile every shader before drawing anything: the world (its sky, ground, buildings, aircraft) and the cockpit
(async () => {
  const t0 = performance.now();
  try { world.camera.updateMatrixWorld(); await renderer.compileAsync(world.scene, world.camera); await renderer.compileAsync(scene, camera); }
  catch (e) { console.warn('shader warm-up', e); }
  console.info(`shaders ready in ${Math.round(performance.now() - t0)} ms`);
  gfxReady = true; dirty = 3; document.getElementById('loading')?.remove();
})();
