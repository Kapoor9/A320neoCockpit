import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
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
import { applySkyOcclusion, NIGHT_U, DAYLIFT } from './skyocc.js';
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
import { footstep } from '../world/walk.js';
import { Car } from '../world/car.js';
import { Convoy } from '../world/escort.js';
import { Guide } from '../world/guide.js';
import { Recover } from './recover.js';
import { TaxiMap } from './taxiMap.js';
import { AtcChat } from './atcChat.js';
import { openAtcTest } from './atcTest.js';
import { Replay } from './replay.js';
import { Warm } from './warm.js';
import { PerfLog } from './perf.js';
import { makeSeeThrough } from './seeThrough.js';
import { Wipers, RAIN_GLASS, rainPane, PANES } from './wipers.js';
import { makeOccluder, makeWindowOccluder } from './occlude.js';
import { Drops, flatPane, curvedPane } from './drops.js';
import { Stick } from './stick.js';
import { makeFlyPanel } from './flyPanel.js';
import { FLEX, CABIN_LT, BRAKE_T } from '../world/ownModel.js';
import { LIGHT, checkFloatLinear, duskExposure } from '../world/atmosphere.js';
import { GLASS_U } from './glass.js';
import { RAIN_U, WX, rainName, groundName } from '../world/weather.js';
import { WW, WH, rainFace, SEATS } from '../world/cabin.js';
import { U as WU } from '../world/shade.js';
const flexState = { x: 0, v: 0, g: 0 };
import { FlightMap } from './map.js';
import { Handover } from '../world/handover.js';
import { SimRate } from './simRate.js';
import { menuStyle, makeMenu } from './menu.js';
menuStyle();
import { BUILDINGS } from '../world/airport.js';
import { TOWER_AT as T_TOWER } from '../world/terminals.js';

await loadFonts();

// Phones and small screens get a lighter setup; laptops get soft contact shadows (GTAO).
const LITE = matchMedia('(pointer: coarse)').matches || Math.min(innerWidth, innerHeight) < 600;

const canvas = document.getElementById('view');
// ?diag: a self-test that turns the picture on one piece at a time and notes each step, so if the graphics card
// resets, the page (and the next visit) says exactly which piece did it
const DIAG = /[?&]diag\b/.test(location.search);
const diagBox = DIAG ? document.body.appendChild(Object.assign(document.createElement('div'), { id: 'diag-box' })) : null;
if (diagBox) diagBox.style.cssText = 'position:fixed;left:50%;top:40%;transform:translate(-50%,-50%);z-index:99;font:600 15px system-ui;color:#fff;background:rgba(0,0,0,.8);padding:14px 20px;border-radius:10px;white-space:pre-line;text-align:center;pointer-events:none';
const diagSay = (t) => { if (diagBox) diagBox.textContent = t; };
if (DIAG) { let last = null; try { last = JSON.parse(localStorage.getItem('a320diag') || 'null'); } catch (e) { /* none */ } if (last) diagSay(`Last self-test stopped at step ${last.i}: ${last.name}` + (last.lost ? '\n(the graphics card reset there)' : '')); }
let renderer;
try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }); }
catch (e) { if (DIAG) diagSay((diagBox.textContent ? diagBox.textContent + '\n\n' : '') + 'Chrome has 3D switched off right now: quit Chrome (Cmd+Q), reopen, open this link again.'); throw e; }

if (DIAG) canvas.addEventListener('webglcontextlost', () => { let d = null; try { d = JSON.parse(localStorage.getItem('a320diag') || 'null'); if (d) { d.lost = true; localStorage.setItem('a320diag', JSON.stringify(d)); } } catch (e) { /* none */ }
  diagSay(d ? `GRAPHICS CARD RESET at step ${d.i}: ${d.name}\n\nPlease send me a screenshot of this.` : 'GRAPHICS CARD RESET before the self-test started.\nPlease send me a screenshot of this.'); });
// quality presets (remembered on this device): High = everything, Medium = lower resolution, Low = no AO/bloom
// a lamp that is switched off (or out of reach) sheds no light: don't work its reflections out for every pixel anyway
if (THREE.ShaderChunk.lights_fragment_begin.includes('RE_Direct( directLight, geometryPosition')) THREE.ShaderChunk.lights_fragment_begin = THREE.ShaderChunk.lights_fragment_begin.replaceAll('RE_Direct( directLight, geometryPosition', 'if ( directLight.visible ) RE_Direct( directLight, geometryPosition');
for (const k of ['point', 'spot']) { const K = k[0].toUpperCase() + k.slice(1), a = `get${K}LightInfo( ${k}Light, geometryPosition, directLight );`; THREE.ShaderChunk.lights_fragment_begin = THREE.ShaderChunk.lights_fragment_begin.replace(a, `directLight.visible = false; if ( ${k}Light.color.r + ${k}Light.color.g + ${k}Light.color.b > 0.0 ) ${a}`); }
const QUALITY = { high: { dpr: 1.5, move: 1.0, fx: true }, medium: { dpr: 1.0, move: 0.75, fx: true }, low: { dpr: 0.8, move: 0.6, fx: false } };
try { if (!localStorage.getItem('a320q-reset1')) { localStorage.removeItem('a320q'); localStorage.setItem('a320q-reset1', '1'); } } catch (e) { /* no storage */ }   // undo the forced Low quality of builds 20-Dec-t..v
let qName = 'high'; try { qName = localStorage.getItem('a320q') || (LITE ? 'medium' : 'high'); } catch (e) { qName = LITE ? 'medium' : 'high'; }
{ const q = new URLSearchParams(location.search).get('q'); if (q && ['high', 'medium', 'low'].includes(q)) qName = q; }   // ?q=low|medium|high for this visit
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
const envDay = scene.environment;
// at night the cockpit reflects itself: a black room with the warm lamps under the glareshield, the glowing screens
// ahead and the faint sky in the windows. Glossy parts (trim wheels, thrust levers, knobs, glass) pick up tight
// highlights from it while everything matt stays dark
const envNight = (() => {
  const s = new THREE.Scene(), box = (w, h, x, y, z, r, g, b) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(r, g, b), side: THREE.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); s.add(m); };
  s.background = new THREE.Color().setRGB(0.006, 0.0055, 0.006);
  for (const x of [-1.6, -0.55, 0.55, 1.6]) box(0.5, 0.1, x, 1.15, -2.2, 22, 14.5, 9.5);          // glareshield lamps
  for (const x of [-2.0, -1.2, 0, 1.2, 2.0]) box(0.55, 0.55, x, 0.5, -2.3, 0.35, 0.5, 0.85);      // screens
  for (const x of [-1, 1]) { box(1.5, 0.5, x * 1.1, 2.2, -2.2, 0.05, 0.06, 0.09); box(0.16, 0.16, x * 0.7, 3, 0.4, 14, 11.5, 9); }   // windshield; reading lamps overhead, turned right down
  return pmrem.fromScene(s, 0.012).texture;
})();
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
const drone = new Drone(world, canvas, { onToggle: (on) => { scene.visible = !on; world.showOwn(on); document.getElementById('drone-btn')?.classList.toggle('sel', on); const h = document.getElementById('drone-help'); if (h) h.style.display = on && !drone?.mode && !drone?.cab ? 'block' : 'none'; } });
world.drone = drone;
renderer.autoClear = false;
const seeThrough = makeSeeThrough(scene, world);   // the flight deck, seen through the windshield from outside
const controls = new CockpitCamera(camera, canvas, scene);
if (window.__world) window.__cam = controls;   // test hook

// Post-processing: multisampled render + ambient occlusion + tone mapping
let occluder = null, winOcc = null; const NO_OCC = /[?&]noocc\b/.test(location.search);   // occlude.js
let wipers = null;   // windshield wipers and the water on the glass (wipers.js)
const AO = { moved: true, age: 1e9, w: 0, h: 0 };   // the contact shadows kept from the last time anything moved
let composer = null, gtao = null, bloom = null, airPass = null, gradePass = null, cleanPass = null, slowGpu = false;   // cleanPass: only where the air pass, which does the same as it reads the picture, is off
if (!LITE) {
  const OFF = (k) => new RegExp('[?&]no' + k + '\\b').test(location.search);   // ?nomsaa ?nogtao ?nobloom ?noair ?noshadow: switch one thing off (to find what a graphics card can't take)
  // Chrome (ANGLE on Metal) on Apple-chip Macs shuts the 3D down in the first second when the multisampled half-float
  // screen buffers come in (the user's logs: every reset lands exactly there; Safari takes them fine). Chrome gets
  // plain buffers; the edges are smoothed by an FXAA pass at the end instead.
  const CHROME_MAC = /[?&]fxaa\b/.test(location.search) || /Mac/.test(navigator.platform || navigator.userAgent) && /Chrome\//.test(navigator.userAgent) && !/[?&]msaa\b/.test(location.search);
  const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: OFF('msaa') || CHROME_MAC ? 0 : 4 });
  if (CHROME_MAC) console.info('Chrome on a Mac: no MSAA buffers, FXAA instead');
  // the cockpit's depth, kept: the contact shadows are worked out from it (drawing the whole cockpit a second time for them
  // was the heaviest thing in the frame whenever the aircraft shook)
  const DEPTH = rt.samples === 0; if (DEPTH) { rt.depthTexture = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType); rt.depthTexture.format = THREE.DepthFormat; }
  composer = new EffectComposer(renderer, rt);
  composer.addPass(new RenderPass(world.scene, world.camera));
  // the view outside, at half size, for the drops on the windshield to bend (only while the glass is wet)
  { const vp = new Pass(); vp.needsSwap = false; let rt2 = null; const q = new FullScreenQuad(new THREE.ShaderMaterial({ uniforms: { t: { value: null } }, depthTest: false, depthWrite: false, vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: 'uniform sampler2D t; varying vec2 vUv; void main(){ gl_FragColor = vec4(min(max(texture2D(t, vUv).rgb, 0.0), 40.0), 1.0); }' }));
    vp.render = (r, w, read) => { const on = (scene.visible || world.cabinView) && wipers?.wet; RAIN_GLASS.gSceneOn.value = on ? 1 : 0; if (!on) return; const W2 = read.width >> 1, H2 = read.height >> 1;
      if (!rt2) { rt2 = new THREE.WebGLRenderTarget(W2, H2, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }); RAIN_GLASS.gScene.value = rt2.texture; } else if (rt2.width !== W2 || rt2.height !== H2) rt2.setSize(W2, H2);
      RAIN_GLASS.gRes.value.set(read.width, read.height); q.material.uniforms.t.value = read.texture; r.setRenderTarget(rt2); q.render(r); r.setRenderTarget(read); };   // (the cockpit pass clears the depth of whatever is bound: hand it back the picture)
    composer.addPass(vp); }
  // the cabin window frame, in its own depth range (world.nearCam): drawn over the view out, never fighting it
  { const np = new Pass(); np.needsSwap = false; np.render = (r, w, read) => { if (!world.cabinView && !world.carIn) return; r.setRenderTarget(np.renderToScreen ? null : read);
      const bg = world.scene.background; world.scene.background = null; const ac = r.autoClear; r.autoClear = false; r.clearDepth();
      // only what this pass shows (and the lights): the rest of the world need not be gone through again
      const S = world.scene, all = S.children, t = performance.now(); if (!np.kids || np.n !== all.length || t - np.t > 500) { np.t = t; np.n = all.length; np.kids = all.filter((o) => { let k = !!o.isLight; if (!k) o.traverse((q) => { if (q.isLight || q.layers.mask & 4) k = true; }); return k; }); }
      S.children = np.kids; try { r.render(S, world.nearCam); } finally { S.children = all; } r.autoClear = ac; world.scene.background = bg; };
    composer.addPass(np); }
  { const cp = new RenderPass(scene, camera); cp.clear = false; cp.clearDepth = true; { const d0 = cp.render.bind(cp); cp.render = (...a) => { if (scene.visible) d0(...a); }; }   // (at a window seat or outside there is no cockpit to draw)
    if (DEPTH) { const d = cp.render.bind(cp); cp.render = (r, w, read, ...a) => { AO.depth = read.depthTexture; d(r, w, read, ...a); }; } composer.addPass(cp); }
  // a bad pixel (not a number, or infinite) would be smeared into a black square by the bloom and AO passes: zero it
  composer.addPass(cleanPass = new ShaderPass({ uniforms: { tDiffuse: { value: null } }, vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'uniform sampler2D tDiffuse; varying vec2 vUv; void main() { vec4 c = texture2D(tDiffuse, vUv); if (any(isnan(c)) || any(isinf(c))) c = vec4(0.0, 0.0, 0.0, 1.0); gl_FragColor = vec4(clamp(c.rgb, 0.0, 64.0), c.a); }' }));
  gtao = new GTAOPass(scene, camera, 1, 1);
  gtao.updateGtaoMaterial({ radius: 0.13, distanceExponent: 1.4, thickness: 0.8, scale: 1.15, samples: 12 });   // contact shadows in every panel gap and around every control
  gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 8 });
  gtao.blendIntensity = 1.0;
  if (DEPTH) { gtao.setGBuffer(rt.depthTexture); const z = gtao.setSize.bind(gtao); gtao.setSize = (w, h) => z(Math.round(w * 0.8), Math.round(h * 0.8)); }   // (soft by nature: four fifths of the resolution is plenty)
  // the water on the glass is not a surface for shadows to lie on (counted as one, it turned the first officer's window black)
  // ... and they only change when something in the cockpit moves or you look elsewhere: until then the finished ones are
  // laid over the new picture (drawing the whole cockpit again for them, every frame, was a fifth of all the work)
  { const draw = gtao.render.bind(gtao), was = [], key = new Float64Array(24); gtao.render = (r, w, read, ...a) => {
      const e = camera.matrixWorld.elements, p = camera.projectionMatrix.elements; let d = 0; for (let i = 0; i < 16; i++) d = Math.max(d, Math.abs(key[i] - e[i])); let same = AO.age++ < 240 && AO.w === read.width && AO.h === read.height && (d < 0.0005 || d < 0.003 && AO.age < 3);   // (the head's slight sway: under half a pixel nothing is redone; a small shake every third frame)
      for (let i = 0; i < 2; i++) if (key[16 + i] !== p[i * 5]) same = false;
      if (same && !AO.moved) { const c = gtao.copyMaterial, b = gtao.blendMaterial; c.uniforms.tDiffuse.value = read.texture; c.blending = THREE.NoBlending; gtao.renderPass(r, c, w); b.uniforms.intensity.value = gtao.blendIntensity; b.uniforms.tDiffuse.value = gtao.pdRenderTarget.texture; gtao.renderPass(r, b, w); return; }
      for (let i = 0; i < 16; i++) key[i] = e[i]; key[16] = p[0]; key[17] = p[5]; AO.moved = false; AO.age = 0; AO.w = read.width; AO.h = read.height;
      if (AO.depth) { gtao.depthTexture = AO.depth; gtao.gtaoMaterial.uniforms.tDepth.value = gtao.pdMaterial.uniforms.tDepth.value = AO.depth; }
      PANES.forEach((q, i) => { was[i] = q.visible; q.visible = false; }); draw(r, w, read, ...a); PANES.forEach((q, i) => { q.visible = was[i]; }); }; }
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
      vec3 rd(vec2 p){ vec3 c = texture2D(tDiffuse, p).rgb; return any(isnan(c)) || any(isinf(c)) ? vec3(0.0) : clamp(c, 0.0, 64.0); }   // (a bad pixel would be smeared into a black square by the bloom)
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
        vec3 c = rd(uv);
        // window seat: your eye focuses on the view outside, so the frame and the wall inches away go soft (depth
        // of field), sharp again inside the window opening (projected each frame)
        if (dofOn > 0.5) {
          vec2 p = vUv * vec2(aspect, 1.0), A = wq0.xy * vec2(aspect, 1.0), B = wq0.zw * vec2(aspect, 1.0), C = wq1.xy * vec2(aspect, 1.0), D = wq1.zw * vec2(aspect, 1.0);
          float s1 = edgeD(A, B, p), s2 = edgeD(B, C, p), s3 = edgeD(C, D, p), s4 = edgeD(D, A, p), sg = sign(s1 + s2 + s3 + s4);
          float inside = min(min(s1 * sg, s2 * sg), min(s3 * sg, s4 * sg));
          float k = 1.0 - smoothstep(-0.01, 0.025, inside);
          if (k > 0.0) { vec3 acc = vec3(0.0); float r = 3.5 * k;
            for (int i = 0; i < 12; i++) { float a = float(i) * 2.39996, rr = sqrt((float(i) + 0.5) / 12.0) * r; acc += rd(uv + vec2(cos(a), sin(a)) * rr * px); }
            c = mix(c, acc / 12.0, k); }
        }
        if (sunUV.z > 0.0) {
          // light shafts: the bright sky streaming past whatever stands in front of it (cockpit posts, clouds, the
          // tail), smeared towards the sun - the beams you see in haze at a low sun
          { vec2 st = (sunUV.xy - vUv) / 24.0; vec2 sp2 = vUv; float acc = 0.0, wgt = 1.0;
            for (int i = 0; i < 24; i++) { sp2 += st; float l = dot(rd(sp2), vec3(0.2126, 0.7152, 0.0722)); acc += max(l - 1.1, 0.0) * wgt; wgt *= 0.95; }
            float fall = exp(-length((vUv - sunUV.xy) * vec2(aspect, 1.0)) * 2.2);
            c += vec3(1.0, 0.86, 0.66) * acc / 24.0 * 0.22 * fall * sunUV.z; }
          vec2 sp = sunUV.xy; float vis = 0.0;
          for (int i = 0; i < 5; i++) { vec2 o = vec2(float(i % 3) - 1.0, float(i / 3) - 0.5) * 0.004; vis += smoothstep(6.0, 20.0, dot(rd(sp + o), vec3(0.33))); }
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
  if (CHROME_MAC) {   // FXAA: smooths the stair-steps on edges, in place of the multisampled buffers
    const fxaa = new ShaderPass({ uniforms: { tDiffuse: { value: null }, px: { value: new THREE.Vector2(1 / 1024, 1 / 768) } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform sampler2D tDiffuse; uniform vec2 px; varying vec2 vUv;
        float L(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
        void main() {
          vec3 m = texture2D(tDiffuse, vUv).rgb, nw = texture2D(tDiffuse, vUv + vec2(-1.0, -1.0) * px).rgb, ne = texture2D(tDiffuse, vUv + vec2(1.0, -1.0) * px).rgb,
               sw = texture2D(tDiffuse, vUv + vec2(-1.0, 1.0) * px).rgb, se = texture2D(tDiffuse, vUv + vec2(1.0, 1.0) * px).rgb;
          float lm = L(m), lnw = L(nw), lne = L(ne), lsw = L(sw), lse = L(se);
          float lo = min(lm, min(min(lnw, lne), min(lsw, lse))), hi = max(lm, max(max(lnw, lne), max(lsw, lse)));
          vec3 crisp = clamp(m + (m - 0.25 * (nw + ne + sw + se)) * 0.42, min(m, min(min(nw, ne), min(sw, se))) - 0.02, max(m, max(max(nw, ne), max(sw, se))) + 0.02);   // brings back the texture and lettering the smoothing takes
          if (hi - lo < max(0.0312, hi * 0.125)) { gl_FragColor = vec4(crisp, 1.0); return; }
          vec2 dir = vec2(-((lnw + lne) - (lsw + lse)), (lnw + lsw) - (lne + lse));
          float rd = 1.0 / (min(abs(dir.x), abs(dir.y)) + max((lnw + lne + lsw + lse) * 0.03125, 0.0078125));
          dir = clamp(dir * rd, -8.0, 8.0) * px;
          vec3 a = 0.5 * (texture2D(tDiffuse, vUv - dir / 6.0).rgb + texture2D(tDiffuse, vUv + dir / 6.0).rgb);
          vec3 b = a * 0.5 + 0.25 * (texture2D(tDiffuse, vUv - dir * 0.5).rgb + texture2D(tDiffuse, vUv + dir * 0.5).rgb);
          float lb = L(b); gl_FragColor = vec4((lb < lo || lb > hi) ? a : b, 1.0);
        }` });
    composer.addPass(fxaa); window.__fxaa = fxaa;
  }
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
// a sensible night set-up when it gets dark (as a crew sets it in flight, to keep their eyes used to the dark): dome
// off, the floor lights DIM, a touch of flood, the amber lettering and the screens turned down. Only knobs still at their daytime settings are touched; anything you set yourself is kept.
const NIGHT_SET = [   // [control, night, day]
  ['floodLt-1.floodMain', 0.24, 0], ['floodLt1.floodPed', 0.2, 0], ['floodLt-1.integMain', 0.6, 1], ['signsIntLt.ovhdInteg', 0.75, 1], ['lighting-1.console-1', 1, 2], ['lighting1.console1', 1, 2],
  ...['lighting-1.pfdBrt', 'lighting-1.ndBrt', 'lighting1.pfdBrt', 'lighting1.ndBrt', 'ecamCP.upperBrt', 'ecamCP.lowerBrt'].map((id) => [id, 0.5, 0.8])];
function nightLightsPreset(force) {
  if (!sim) return; const set = (id, v, day) => { const cur = sim.val(id); if (cur === undefined) return; if (force || cur === day) sim.set(id, v); };
  for (const [id, v, day] of NIGHT_SET) set(id, v, day);
  sim.dirty = true; dirty = 3;
}
function cockpitNight(on) {
  night = on; if (on) nightLightsPreset(false); else if (sim) for (const [id, v, day] of NIGHT_SET) if (sim.val(id) === v) sim.set(id, day);   // back to the day settings in the morning, unless you changed them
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
  const cs = WU.cloudSh.value, ks = (ls / 1.55) * cs, kk = (lk / 0.42) * (1 - 0.3 * WU.ovc.value);   // under cloud the sun's direct light goes
  sun.intensity = 3.0 * ks * (1 - n); if (ls > 1e-4) sun.color.setRGB(LIGHT.sun[0] / ls, LIGHT.sun[1] / ls, LIGHT.sun[2] / ls).multiplyScalar(1).lerp(new THREE.Color(1, 0.945, 0.865), 0.15);
  hemi.intensity = Math.max(0.007 + 0.13 * (lighting?.spill || 0), 1.0 * Math.min(1.3, kk)); if (lk > 1e-4) hemi.color.setRGB(LIGHT.sky[0] / lk, LIGHT.sky[1] / lk, LIGHT.sky[2] / lk).lerp(new THREE.Color(0xdde3e8), 0.5);
  NIGHT_U.value = night ? 1 : 0; const ev = night ? envNight : envDay; if (scene.environment !== ev) scene.environment = ev;
  // the reflections follow the lamps that make them: none in a dark, unpowered aircraft
  scene.environmentIntensity = night ? 0.02 + 0.5 * (lighting?.glow || 0) : Math.max(0.03, 0.5 * Math.min(1.3, kk)); bounce.color.setHex(night ? 0xe8c9a6 : 0xe9e3d8); bounce.position.set(0, night ? 1.18 : 0.75, night ? 1.04 : 0.75); bounce.distance = night ? 1.3 : 2.6;   // night: the panels' own glow on the overhead
  DAYLIFT.value = night ? 0.06 * (lighting?.glow || 0) : 2.75 * Math.min(1.15, kk);
  bounce.intensity = Math.max(night ? 0.15 * (lighting?.glow || 0) + 0.002 : 0.05, 0.8 * Math.min(1.2, 0.6 * ks + 0.4 * kk));
  // exposure: adapt partly to the scene's brightness (full adaptation would make dusk look like noon)
  const target = n > 0.999 ? 1.25 : Math.max(0.85, Math.min(4.5, Math.pow(0.62 / Math.max(LIGHT.lum * (1 - 0.42 * WU.ovc.value), 1e-4), 0.6))) * (1 - n) + 1.25 * n;
  // (from sunset on the sky's colours are written for a set opening of the eye: atmosphere.js, twilight())
  const dg = LIGHT.elev * 57.2958, dq = Math.max(0, Math.min(1, (4 - dg) / 5)), dk = dq * dq * (3 - 2 * dq), tgt = target + (duskExposure(dg) - target) * dk;
  expo += (tgt - expo) * (1 - Math.exp(-dt / 1.5)); renderer.toneMappingExposure = expo;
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
    if (airPass.uniforms.dofOn.value) {
      // a window corner behind the eye (looking hard to the side, face at the glass) flips its projection and the whole
      // view used to be blurred as if it were cabin wall: then the window fills the view, so no wall blur at all
      const behind = [[-1, -1], [1, -1], [1, 1], [-1, 1]].some(([a, b]) => _fl.set(a * WW * 0.5, b * WH * 0.5, -0.095).applyMatrix4(wf.matrixWorld).applyMatrix4(wc.matrixWorldInverse).z > -wc.near);
      if (behind) airPass.uniforms.dofOn.value = 0; }
    if (airPass.uniforms.dofOn.value) { const pc = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => { const v = _fl.set(a * WW * 0.5, b * WH * 0.5, -0.095).applyMatrix4(wf.matrixWorld).project(wc); return [v.x * 0.5 + 0.5, v.y * 0.5 + 0.5]; });
      airPass.uniforms.wq0.value.set(pc[0][0], pc[0][1], pc[1][0], pc[1][1]); airPass.uniforms.wq1.value.set(pc[2][0], pc[2][1], pc[3][0], pc[3][1]); airPass.uniforms.px.value.set(1 / W2, 1 / H2); }
  }
  if (gradePass) { const e = LIGHT.elev * 57.3, sm = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
    gradePass.uniforms.warmG.value = sm(-2, 2, e) * (1 - sm(6, 14, e)) * WU.cloudSh.value; gradePass.uniforms.blueG.value = sm(1, -3, e) * (1 - sm(-8, -12, e)); gradePass.uniforms.seed.value = Math.random() * 100; gradePass.uniforms.nightG.value = LIGHT.night; }
  { const ias = own ? (own.fm.info().ias || 0) * 0.5144 : 0; world.viewH = renderer.domElement.height; { const I = own?.fm.info(); world.weather.update(dt, ias, I ? { fm: own.fm, groundY: own.groundY, spd: I.u, onGround: I.onGround } : null); } if (own) { if (!replay?.on) own.fm.wind = world.weather.windNED; own.fm.wet = WU.wet.value; own.fm.pool = WU.pool.value; BRAKE_T.value = own.brakeT || 0; } GLASS_U.gRain.value = RAIN_U.rainAmt.value; GLASS_U.gSpeed.value = ias; GLASS_U.gTime.value = performance.now() / 1000;
    if (wipers) wipers.cabOn = !!world.cabinView; if (wipers && world.cabinView) wipers.cabSide = Math.sign(SEATS[world.cabinView.seat]?.pos[0] || 1);
    if (wipers && sim) { const sel = [sim.val('callsWiper.wiperL') || 0, sim.val('wiperR.wiperR') || 0]; wipers.sel = sel; wipers.step(dt, GLASS_U.gTime.value, sel, systems?.s?.elec?.dcEss !== false && !!systems?.s?.elec?.ac, RAIN_U.rainAmt.value, ias); if (!wipers.outside && world.ownModel) wipers.addOutside(world); } }
}
const stick = new Stick(canvas, { onToggle: (on) => document.getElementById('stick-btn')?.classList.toggle('sel', on) }); stick.blocked = () => drone.active && !drone.cab && !drone.mode;
// hold-to-look while flying turns your head in the cockpit, or at a window seat; the wheel zooms either way
stick.cam = { look: (dx, dy) => { if (drone.cab) { drone.cab.yaw -= dx * 0.18; drone.cab.pitch = Math.max(-89, Math.min(89, drone.cab.pitch - dy * 0.18)); } else if (drone.mode) { const o = drone.orb; o.yaw += dx * 0.3; o.pitch = Math.max(-25, Math.min(88, o.pitch + dy * 0.25)); } else controls.look(dx, dy); }, zoom: (d) => { if (drone.mode) drone.orb.dist = Math.max(24, Math.min(1500, drone.orb.dist * Math.exp(d * 3))); else controls.zoom(d); } };
{ const t = BUILDINGS ? [...BUILDINGS.tower.c, BUILDINGS.tower.h + 4] : T_TOWER; if (t) drone.tower = { e: t[0], n: t[1], y: t[2] }; }
drone.groundY = () => own?.groundY || 0; drone.speedOf = () => (own?.fm.info().gs || 0) * 0.5144;
drone.passPointer = () => stick.on; drone.onStep = (v) => footstep(systems?.sound?.audio, v, WU.wet.value);
drone.engDist = () => { const v = _fl.set(drone.p.e, drone.p.y, -drone.p.n).applyMatrix4(FLEX.inv.value); return Math.hypot(Math.max(0, Math.abs(v.x) - 5.6), v.y - 2, Math.max(0, 6 - v.z, v.z - 12)); };
{ const b = document.createElement('button'); b.id = 'stick-btn'; b.textContent = 'Stick (V)'; b.title = 'Fly with the mouse: the pointer is the sidestick (V or Esc to release)'; b.onclick = () => stick.toggle(); bar.appendChild(b); }
// the views on keys 1 to 9
const HELP = 'Drone: W A S D / arrows move · R / F up, down · drag to look · wheel speed · Shift fast · C or Esc back to the cockpit';
{ const V = [['1', 'Cockpit', 'Back to your seat in the cockpit'], ['2', 'Left engine', 'Left window, ahead of the engine; drag to look'], ['3', 'Left wing', 'Left window, behind the wing; drag to look'], ['4', 'Right engine', 'Right window, ahead of the engine; drag to look'], ['5', 'Right wing', 'Right window, behind the wing; drag to look'],
    ['6', 'Follow', 'Outside, following your aircraft: drag to swing round it, wheel for the distance; keep flying'], ['7', 'Fly-by', 'A camera beside your path: you fly past it'], ['8', 'Tower', 'From the control tower; wheel to zoom'], ['9', 'On foot', 'On foot round your aircraft and the airport: W A S D to walk, Shift to run, drag to look'], ['0', 'Airport car', 'The airport car: W A S D to drive, 1 inside, 2 outside, E to get out, wheel zooms its map']];
  const bs = V.map(([k, n, tip], i) => { const b = document.createElement('button'); b.className = 'view-btn'; b.dataset.key = k; b.textContent = n; b.title = `${tip} (key ${k})`; b.onclick = () => drone.view((i + 1) % 10); bar.appendChild(b); return b; });
  const show = () => bs.forEach((b, i) => b.classList.toggle('sel', i === 0 ? !drone.active : i === 8 ? !!drone.foot : i === 9 ? !!drone.ride : i > 4 ? drone.mode === ['chase', 'flyby', 'tower'][i - 5] : drone.cab?.seat === i - 1));
  drone.onView = () => { show(); const h = document.getElementById('drone-help'); if (!h) return; const f = !!drone.foot, r = !!drone.ride; h.style.display = drone.active && !drone.cab && !drone.mode ? 'block' : 'none'; h.textContent = r ? 'Car: W go · S brake / reverse · A D steer · drag to look · 1 inside · 2 outside · wheel: map zoom · P police lights · N M siren · B light bar · E get out · Esc back to the plane' : f ? 'On foot: W A S D / arrows walk · Shift run · drag to look · E gets into the silver car (0: straight to it) · 1 or Esc back to the plane' : HELP; document.getElementById('drone-btn')?.classList.toggle('sel', drone.active && !drone.cab && !drone.mode && !f && !r); };
  // on foot or driving there is nothing on the screen but two small buttons: back to the plane (and the bar), and the car's beacon
  { const st = document.createElement('style'); st.textContent = `body.in-person :is(#views,#gnd-hud,#fp-tab,#fp,#fma-strip,#atc-hud,#cl-card,#map-p){display:none!important}#ip{position:fixed;right:14px;bottom:14px;z-index:60;display:none;gap:8px;flex-wrap:wrap;justify-content:flex-end;max-width:calc(100vw - 28px);pointer-events:auto}body.in-person #ip{display:flex}#ip button{font:600 13px system-ui;color:#eef3f8;background:rgba(20,26,33,.62);border:1px solid rgba(255,255,255,.22);border-radius:18px;padding:8px 14px;cursor:pointer;backdrop-filter:blur(5px)}#ip button:hover{background:rgba(40,50,62,.8)}#ip .on{border-color:#ff9a2a;color:#ffc27a}#drone-help{transition:opacity .8s}`; document.head.appendChild(st);
    const ip = document.createElement('div'); ip.id = 'ip'; const back = document.createElement('button'), bc = document.createElement('button'); back.textContent = '✈ Back to plane'; back.title = 'Back to your seat (Esc)'; bc.className = 'bc'; bc.title = 'The airport\'s orange light bar: comes up out of the roof, or sinks back in and disappears (B)'; const mk = (t, tip, f) => { const b = document.createElement('button'); b.textContent = t; b.title = tip; b.onclick = () => { b.blur(); f(); }; ip.appendChild(b); return b; }, vi = mk('1 Inside', 'From the driver\'s seat (1)', () => drone.view(1)), vo = mk('2 Outside', 'Follow the car from behind (2)', () => drone.view(2)), go = mk('Get in (E)', 'Sit in the car (E)', () => drone.drive()), ot = mk('Get out (E)', 'Step out beside the car (E or 9)', () => drone.view(9)); const tone = (s) => { drone.car.siren = drone.car.siren === s ? null : s; }, pl = mk('Police lights', 'Hidden red and blue lights: windscreens, grille and mirrors (P)', () => { const l = drone.car.lt; if (l) l.police = !l.police; }), s1 = mk('Siren: Wail', 'Police siren, long rise and fall (N)', () => tone('wail')), s2 = mk('Siren: Yelp', 'Police siren, quick yelp with the deep Rumbler (M)', () => tone('rumb')); ip.append(bc, back); document.body.appendChild(ip); back.onclick = () => { back.blur(); drone.toggle(false); }; bc.onclick = () => { bc.blur(); const l = drone.car.lt; if (l) l.bar = !l.bar; };
    let was = '', hid = 0; setInterval(() => { const f = !!drone.foot, r = !!drone.ride, now = r ? 'r' : f ? 'f' : '', C = drone.car; document.body.classList.toggle('in-person', !!now); { const by = f && C?.near(drone.p), S = (b, v) => { b.style.display = v ? '' : 'none'; }; S(bc, r || by); S(pl, r || by); pl.classList.toggle('on', !!C?.lt?.police); S(s1, r || by); S(s2, r || by); s1.classList.toggle('on', C?.siren === 'wail'); s2.classList.toggle('on', C?.siren === 'rumb'); S(vi, r); S(vo, r); S(ot, r); S(go, by); vi.classList.toggle('on', !C?.out); vo.classList.toggle('on', !!C?.out); } bc.classList.toggle('on', !!C?.lt?.bar); bc.textContent = 'Airport light bar';
      const h = document.getElementById('drone-help'); if (now !== was) { was = now; clearTimeout(hid); if (h) h.style.opacity = '1'; if (now && h) hid = setTimeout(() => { h.style.opacity = '0'; }, 9000); } }, 120); }
  drone.guide = new Guide(world, drone); drone.convoy = new Convoy(world, () => drone.car, () => systems?.sound?.audio); drone.car = new Car(world, { audio: () => systems?.sound?.audio }); drone.onNote = (t) => { const h = document.getElementById('drone-help'); if (h) { h.style.display = 'block'; h.textContent = t; } };
  show(); }
{ const b = document.createElement('button'); b.id = 'drone-btn'; b.textContent = 'Drone (C)'; b.title = 'Fly a free camera round the airport'; b.onclick = () => drone.toggle(); bar.appendChild(b);
  const h = document.createElement('div'); h.id = 'drone-help'; h.style.cssText = 'display:none;position:fixed;left:50%;top:64px;transform:translateX(-50%);z-index:6;background:rgba(14,18,24,.78);color:#dfe6ee;font:12px system-ui;padding:6px 12px;border-radius:8px;pointer-events:none';
  h.textContent = HELP; document.body.appendChild(h); }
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
  bar.appendChild(sel);
  // how much cloud: from an open sky to a closed blanket. Each weather brings its own; the slider changes it from there
  const box = document.createElement('label'), tx = document.createElement('span'), sl = document.createElement('input'); box.id = 'cloud-box'; box.title = 'How much cloud: none, few, scattered, broken, overcast'; box.style.cssText = 'display:inline-flex;align-items:center;gap:6px;font:12px system-ui;color:#dfe6ee;margin:0 6px';
  sl.type = 'range'; sl.id = 'cloud-amt'; sl.min = '0'; sl.max = '100'; sl.step = '1'; sl.style.width = '110px'; box.append(tx, sl); bar.appendChild(box);
  const show = () => { const v = Math.round(world.weather.coverNow * 100); sl.value = String(v); tx.textContent = 'Clouds: ' + (v < 4 ? 'none' : v < 22 ? 'few' : v < 50 ? 'scattered' : v < 84 ? 'broken' : 'overcast'); };
  sl.oninput = () => { world.weather.setCover(sl.value / 100); show(); dirty = 3; }; sel.onchange = () => { world.weather.set(sel.value); show(); dirty = 3; }; show();
  // how hard it rains (drizzle .. downpour), and how wet the ground is. The ground follows the rain by itself; move its slider
  // and it stays where you put it, 'auto' hands it back
  const mk = (id, title, w) => { const b = document.createElement('label'), t = document.createElement('span'), i = document.createElement('input'); b.id = id + '-box'; b.title = title; b.style.cssText = box.style.cssText; i.type = 'range'; i.id = id; i.min = '0'; i.max = '100'; i.step = '1'; i.style.width = '110px'; t.style.cssText = `display:inline-block;min-width:${w}px`; b.append(t, i); bar.appendChild(b); return [b, t, i]; };
  const W = world.weather, [, rt, rs] = mk('rain-amt', 'How hard it rains: none, drizzle, light, moderate, heavy, downpour (millimetres an hour)', 146), [gb, gt, gs] = mk('ground-wet', 'How wet the ground is: dry, damp, wet, puddles, standing water. It follows the rain by itself; move it to hold it yourself', 128);
  const au = document.createElement('button'); au.id = 'ground-auto'; au.textContent = 'auto'; au.title = 'Let the ground get wet and dry by itself, as the rain has it'; au.style.cssText = 'padding:3px 8px;font-size:11px'; gb.appendChild(au);
  let held = false;
  const wx = () => { const R = W.rateNow; if (document.activeElement !== rs || !held) rs.value = String(Math.round(W.rainNow * 100)); rt.textContent = 'Rain: ' + rainName(R) + (R ? ` · ${R < 10 ? R.toFixed(1) : Math.round(R)} mm/h` : '');
    const g = W.groundSet ?? W.groundNow; if (W.groundSet === null) gs.value = String(Math.round(g * 100)); gt.textContent = 'Ground: ' + groundName(g); au.classList.toggle('sel', W.groundSet === null); if (sel.value !== W.mode) { sel.value = W.mode; show(); } };
  rs.onpointerdown = () => (held = true); addEventListener('pointerup', () => (held = false));
  rs.oninput = () => { W.setRain(rs.value / 100); wx(); show(); dirty = 3; }; gs.oninput = () => { W.setGround(gs.value / 100); wx(); dirty = 3; };
  au.onclick = (e) => { e.preventDefault(); W.setGround(W.groundSet === null ? W.groundNow : null); wx(); dirty = 3; };
  wx(); setInterval(wx, 500); }
// both wipers at once (the real selectors are on the overhead: WIPER, one for each pilot)
{ const b = document.createElement('button'); b.id = 'wiper-btn'; b.title = 'Windshield wipers: off, slow, fast (the same as the two WIPER selectors on the overhead panel)';
  const show = () => { const w = wipers?.sel?.[0] || 0; b.textContent = 'Wipers: ' + ['off', 'slow', 'fast'][w]; b.classList.toggle('sel', w > 0); }; show(); setInterval(show, 300);
  b.onclick = () => { if (!sim) return; const v = ((wipers?.sel?.[0] || 0) + 1) % 3; sim.set('callsWiper.wiperL', v); sim.set('wiperR.wiperR', v); if (wipers) wipers.sel = [v, v]; show(); dirty = 3; }; bar.appendChild(b); }
const mark = (key) => bar.querySelectorAll('button[data-view]').forEach((b) => b.classList.toggle('sel', b.dataset.view === key));
mark('cpt');

let handover = null, simRate = null;
let dirty = 3; let sim = null, lighting = null, systems = null, own = null, replay = null;
function resize() {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
  if (composer) { composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(w, h); window.__fxaa?.uniforms.px.value.set(1 / (w * renderer.getPixelRatio()), 1 / (h * renderer.getPixelRatio())); }
  dirty = 3;
}
window.addEventListener('resize', resize); resize();

// Render only when something changes: saves battery on laptops and phones
let lastKey = '';
// Quality never drops: the chosen resolution, ambient occlusion and bloom are used for every frame, moving or not.
// Smoothness comes from drawing less (static parts merged into batches, see batch.js) and only when something changes.
const contentChanged = () => { dirty = Math.max(dirty, 1); };
let dynScale = 1, dynT = 0, dynUp = 0, dynCap = 1, dynCapT = 0;   // dynamic resolution (see the render loop)
const setQuality = (full) => {
  const pr = Math.round((full ? DPR_FULL : DPR_MOVE) * dynScale * 100) / 100; if (renderer.getPixelRatio() !== pr) { renderer.setPixelRatio(pr); resize(); }
  const fx = full && QUALITY[qName].fx; if (gtao) gtao.enabled = fx && !slowGpu; if (bloom) bloom.enabled = fx; if (airPass) airPass.enabled = fx; if (cleanPass) cleanPass.enabled = !fx;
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
let slowFor = 0, dynMin = 0.85, tPrev = performance.now(), sysAcc = 0, frameMs = 16;
const _sun = new THREE.Vector3(), _sunLast = new THREE.Vector3(), _sunOff = new THREE.Vector3(0, 0.8, 0.5);
// While the smart ATC thinks (a second or two) it shares the graphics chip with the picture. Pictures piled up in the chip's queue
// make every word wait behind them, so meanwhile the next one is begun only when the last is really finished, with a short gap.
let aiFence = null, aiDrew = 0; const aiGl = renderer.getContext(); const perf = new PerfLog(); let warm = null;
renderer.setAnimationLoop((shown) => {
  const thinking = !!systems?.atc?.mind?.thinking;
  if (thinking && aiFence) { const st = aiGl.clientWaitSync(aiFence, 0, 0); if (st === aiGl.TIMEOUT_EXPIRED && performance.now() - aiDrew < 250) return; aiGl.deleteSync(aiFence); aiFence = null; }
  // (standing still it gets the bigger share, for a quick answer; moving, the picture does: 30 a second instead of 20)
  if (thinking && performance.now() - aiDrew < (window.__aiGap ?? (replay?.on || own && Math.abs(own.fm.info().gs) > 2 ? 14 : 40))) return;
  // time is counted from picture to picture on the screen, not from when this code got its turn: that comes a little
  // early or late each time, and at flying speed the ground then moves in uneven steps
  const now = performance.now(), at = shown > now - 250 && shown <= now ? shown : now, dt = Math.max(0, Math.min(0.1, (at - tPrev) / 1000)); tPrev = at; perf.begin(now);
  // a slow computer: the contact-shadow pass (the costliest) is dropped so the world keeps moving smoothly
  if (!thinking) frameMs = frameMs * 0.97 + dt * 1000 * 0.03;   // (these slower moments say nothing about the picture: its sharpness stays)
  if (gtao && gtao.enabled && frameMs > 48 && now > 8000) { gtao.enabled = false; slowGpu = true; console.info('slow frames: contact shadows off'); }
  // dynamic resolution, as console games do: when frames get slow (heavy clouds, a big window, a weak laptop) the
  // picture is drawn at fewer pixels until it is smooth again (~45+ fps), and sharpened back up when there is room
  // still slow at the smallest size: the clouds, the costliest thing in the picture, are worked out a little coarser (they are soft anyway)
  if (diag?.done && !thinking && dynScale <= dynMin + 0.001 && frameMs > 21.5 && dynMin > 0.73) { slowFor += dt; if (slowFor > 4) { slowFor = 0; if (world.clouds && !world.clouds.eased) world.clouds.ease(); else if (frameMs > 24) dynMin = 0.72; } } else slowFor = 0;   // (and last, a slightly softer picture: still more than one pixel per point on a retina screen)
  if (diag?.done && now - dynT > 700) { dynT = now; // aim for smooth: under about 47 frames a second, straight to the size that brings it back (never below 85 %). It grows
    // again only while there is time to spare, and not straight back to a size that has just proved too much
    let want = dynScale; if (frameMs > 21.5 && dynScale > dynMin + 0.001) { dynCap = dynScale - 0.01; dynCapT = now + 45000; want = Math.max(dynMin, Math.round(dynScale * Math.sqrt(17 / frameMs) * 50) / 50); }
    else if (frameMs < 17.6 && dynScale < 1 && now - dynUp > 6000) { if (now > dynCapT) dynCap = 1; want = Math.min(dynCap, dynScale + 0.05); if (want < dynScale + 0.03) want = dynScale; dynUp = now; }
    if (want !== dynScale) { dynScale = want; if (world.clouds) world.clouds.grow = 1 / dynScale; setQuality(true); } }
  const rate = own && !replay?.on ? simRate?.now(dt) || 1 : 1;   // the simulation's speed (autopilot flying only): so many steps in each picture
  if (systems) { sysAcc += dt * rate; while (sysAcc >= 0.1) { try { systems.tick(0.1); if (replay?.on) replay.setState(); } catch (e) { if (!window._sysErr) { window._sysErr = true; console.error('systems', e); } } sysAcc -= 0.1; } }
  perf.mark('systems');
  try { screens?.paint?.(); } catch (e) { if (!window._scErr) { window._scErr = true; console.error('screens', e); } }
  if (sim && sim.update(dt)) { contentChanged(); AO.moved = true; } if (stick.on || stick.x || stick.y) AO.moved = true;
  drone.step(dt); stick.update(dt); if (own) { own.stick.x = stick.x; own.stick.y = stick.y; }
  if (own && refs.gearInd) {   // LDG GEAR lights: green down & locked, red in transit, off up & locked (needs DC power)
    const gp = own.fm.gear, lev = sim.val('gear.lever') ?? 1, pwr = systems?.s?.elec?.dcEss !== false;
    const g = refs.gearInd, down = pwr && gp > 0.99, unl = pwr && !(lev ? gp > 0.99 : gp < 0.01), st = (down ? 1 : 0) + (unl ? 2 : 0);
    if (st !== g.st) { g.st = st; for (const [m, on] of [[g.tri, down], [g.unlk, unl]]) { m.emissiveIntensity = on ? 1.6 : 0; m.color.setScalar(on ? 1 : 0.10); } dirty = Math.max(dirty, 1); }
  }
  world.extState = lighting?.ext || {}; CABIN_LT.value = systems?.s?.elec?.dcEss === false ? 0 : 1;   // dark aircraft: no light in its windows
  { const E = systems?.s?.eng, f = world.ownModel?.userData.setFans; if (E && f) { f(E[0].n1, E[1].n1, dt); world.ownModel.userData.setReversers?.(E[0].revPos, E[1].revPos, dt); } if (E) world.enginesRunning = Math.max(E[0].n1 || 0, E[1].n1 || 0) > 12; }   // engine fans turn with N1
  if (own && world.ownModel?.userData.setSurfaces) {   // control surfaces, flaps, slats, spoilers, wheels and wing flex follow the flight model
    const fm = own.fm, I = fm.info();
    world.ownModel.userData.setSurfaces({ da: fm.da, de: fm.de, dr: fm.dr, flaps: fm.flaps, spoil: Math.max(fm.spoil || 0, fm.gndSpl || 0), speed: I.u || 0, onGround: I.onGround, gearUp: (sim.val('gear.lever') ?? 1) === 0 }, dt);
    // wing flex: a spring with little damping (~1.3 Hz), pushed by lift x load factor, gusts in the air
    const F = flexState, lift = I.onGround ? Math.max(0, Math.min(1, (I.ias - 60) / 80)) : 1;
    // load factor smoothed over ~0.8 s: the flight model's frame-to-frame g wobble made the wings and engines flap
    F.nz = F.nz === undefined ? (I.nz ?? 1) : F.nz + ((I.nz ?? 1) - F.nz) * (1 - Math.exp(-dt / 0.8)); const nz = Math.max(0.3, Math.min(2.5, F.nz));
    // slow gusts: smooth noise (a few seconds per swell), not per-frame random - the wing must never jitter
    F.t = (F.t || 0) + dt; const gust = Math.sin(F.t * 0.9) * 0.5 + Math.sin(F.t * 1.7 + 1.3) * 0.3 + Math.sin(F.t * 0.37 + 4.1) * 0.2;
    const tgt = -0.12 * (1 - lift) + lift * (0.55 * nz + (I.onGround ? 0 : gust * 0.06 * Math.min(1, (I.ias || 0) / 200))), om = 2 * Math.PI * 1.3;
    F.v += (om * om * (tgt - F.x) - 2 * 0.35 * om * F.v) * dt; F.x += F.v * dt;   // damped: a real wing settles after a bump, it doesn't keep flapping
    FLEX.tip.value = F.x;   // (its frame matrices are set in world.update, after the aircraft has moved this frame)
  }
  if (refs.sidestickCpt && (stick.on || stick.x || stick.y)) {   // the captain's sidestick follows your mouse / arrow-key stick
    const c = sim.get('sidestick.capt'), v = [stick.x * 0.3, stick.y * 0.28];
    if (c && (Math.abs(c.value[0] - v[0]) > 0.002 || Math.abs(c.value[1] - v[1]) > 0.002)) sim.set(c, v);
  }
  perf.mark('cockpit');
  if (replay?.on) { try { replay.step(dt); } catch (e) { console.error('replay', e); replay.close(); } }
  try { world.step(replay?.on ? { replay: true, dt } : dt, own ? own.forTraffic() : null); } catch (e) { if (!window._wErr) { window._wErr = true; console.error('traffic', e); } }
  if (own && !replay?.on) { try { for (let i = 1; i <= rate; i++) { own.step(dt, i < rate); replay?.record(dt); } handover?.update(dt); } catch (e) { if (!window._ownErr) { window._ownErr = true; console.error('ownship', e); } } }
  perf.mark('fly'); drone.follow(dt);
  if (lighting && lighting.frame(now / 1000)) dirty = Math.max(dirty, 1);
  controls.update();
  const key = camera.position.toArray().concat(camera.quaternion.toArray(), [camera.fov]).map((v) => v.toFixed(5)).join();
  if (key !== lastKey) { lastKey = key; dirty = Math.max(dirty, 1); }
  // the world moves (traffic, your own aircraft): draw every frame
  world.frame(camera, now / 1000, renderer.domElement.height); { const v = own?.nav, q = world.pose; if (v) world.nightLights.update(renderer, v, q.e, q.n, world.nightNow); } lightCockpit(dt);
  if (!diag?.done) diagFrame(now);   // staged start (see the end of this file)
  perf.mark('scene'); if (diag?.done && composer) (warm ??= new Warm({ renderer, world, target: () => composer.renderTarget1 })).step(now, !thinking && dt < 0.045);
  world.scene.updateMatrixWorld(); world.scene.matrixWorldAutoUpdate = false;   // where everything is, once for all the passes of this picture (each used to work it out again: thousands of parts, five times)
  world.reflections?.render(renderer, world.camera, qName);
  occluder ??= makeOccluder(scene, camera, world); const hide = diag?.done && scene.visible && !world.cabinView && !world.debugView && !NO_OCC ? (winOcc && (winOcc.group.visible = false), occluder.update(renderer, true)) : (occluder.update(renderer, false), winOcc ??= makeWindowOccluder(world), diag?.done && !NO_OCC ? winOcc.update(renderer) : null);
  world.clouds?.render(renderer, world.camera, hide);
  const sd = world.sunInCockpit(_sun); if (sd.distanceToSquared(_sunLast) > 1e-5) { _sunLast.copy(sd); sun.position.copy(sd).multiplyScalar(12).add(_sunOff); renderer.shadowMap.needsUpdate = true; }
  perf.mark('sky'); if (diag?.shadows && !/[?&]noshadow\b/.test(location.search)) world.renderShadows(renderer);   // shadows join the staged start as one of its steps
  seeThrough(renderer, composer ? composer.renderTarget1 : null); perf.mark('shadows');
  if (composer) composer.render();
  else { renderer.clear(); renderer.render(world.scene, world.camera); if (world.cabinView || world.carIn) { const bg = world.scene.background; world.scene.background = null; renderer.clearDepth(); renderer.render(world.scene, world.nearCam); world.scene.background = bg; } renderer.clearDepth(); renderer.render(scene, camera); }
  world.scene.matrixWorldAutoUpdate = true; perf.mark('draw');
  if (thinking) { aiFence = aiGl.fenceSync(aiGl.SYNC_GPU_COMMANDS_COMPLETE, 0); aiGl.flush(); aiDrew = performance.now(); }
  dirty = Math.max(0, dirty - 1);
  perf.end(thinking, () => { const I = own?.fm.info(), P = world.photo, L = P?.tiles?.lruCache, s = P?.tiles?.stats; return { gnd: I?.onGround ? 1 : 0, kt: Math.round(I?.gs || 0), ft: Math.round(I?.alt || 0), view: drone.mode || (world.cabinView ? 'window' : drone.active ? 'outside' : 'cockpit'), rp: replay?.on ? 1 : 0, res: dynScale, tiles: s?.visible || 0, unpack: s?.parsing || 0, up: P?.up?.length || 0, mb: L ? Math.round(L.cachedBytes / 1048576) : 0, warm: warm ? warm.q.length + warm.t.length : -1, calls: renderer.info.render.calls }; });
});
if (!window.__boot) { const l = document.getElementById('loading'); if (l) { l.classList.add('gone'); setTimeout(() => l.remove(), 700); } }

window.cockpit = { THREE, scene, camera, controls, renderer, refs, lite: LITE, setNight, setTime, composer, world, invalidate: () => (dirty = 3) };
if (/[?&]debug/.test(location.search)) setTimeout(() => { window.cockpit.systems = systems; }, 0);
let screens = null; try { screens = paintDisplays(scene, refs); dirty = 3; } catch (e) { console.error('displays', e); }
applySkyOcclusion(scene);
// cockpit state, systems and interaction: every control is operable, the aircraft logic drives every light and screen
sim = new Sim(); sim.attachPanels(); registerPhysical(sim, refs);
// merge everything that never moves into batches (after every control is registered, before light pools exist)
{ const keep = [...sim.controls.values()].map((c) => c.obj).concat(Object.values(refs.screens || {}), refs.dcdu || [], refs.clock ? [refs.clock] : [], refs.gearIndMeshes || []);
  const rc = batchControls([...sim.controls.values()].map((c) => c.obj));
  const r = batchStatic(scene, { keep }); console.info(`batched ${r.merged} static + ${rc.merged} control meshes into ${r.made + rc.made}`); renderer.shadowMap.needsUpdate = true; }
wipers = new Wipers(scene);
// the side windows get the rain too (no wipers there)
if (refs.sideGlass) { const g = refs.sideGlass.geometry.clone(), P = g.attributes.position, q = new Float32Array(P.count * 2); for (let i = 0; i < P.count; i++) q.set([P.getZ(i), P.getY(i)], i * 2);
  g.setAttribute('pq', new THREE.BufferAttribute(q, 2)); const z0 = 0.27, z1 = 1.63, y0 = 0.80, y1 = 1.40, pts = []; for (const i of new Set(g.index.array)) { const z = P.getZ(i), y = P.getY(i); if (z > z0 - 0.12 && z < z1 + 0.12 && y > y0 - 0.12 && y < y1 + 0.12) pts.push([z, y, Math.abs(P.getX(i))]); }
  const L = curvedPane(pts, new THREE.Vector3(-1, 0, 0)), Rr = curvedPane(pts, new THREE.Vector3(1, 0, 0)); wipers.sideFit = [L.err, pts.length];
  wipers.sidePhys = new Drops({ box: [z0, y0, z1, y1], g: [0, -0.95], w: [1, 0.10], share: 0.62, rake: 0.25, n: 1000 }); scene.add(rainPane(g, { phys: wipers.sidePhys, maps: [L.u, Rr.u], seed: 21, clip: refs.sideGlass.userData.clip })); }
// and so does the cabin window you look out of
{ const f = rainFace(); f.computeBoundingBox(); const b = f.boundingBox; wipers.cabPhys = new Drops({ box: [b.min.x, b.min.y, b.max.x, b.max.y], g: [0, -0.98], w: [1, 0], share: 0.46, rake: 0.10, n: 420 });
  const m = rainPane(f, { phys: wipers.cabPhys, maps: [flatPane(new THREE.Vector3(0, 0, b.min.z), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0))], seed: 33 }); m.renderOrder = 19; m.layers.set(2); for (const c of m.children) { c.renderOrder = 19.5; c.layers.set(2); } world.winFrame.add(m); }
window.cockpit.wipers = wipers;
lighting = makeLighting(scene, { dome, flood, invalidate: () => (dirty = Math.max(dirty, 2)) });
if (screens) screens.onChange = contentChanged;
systems = new Systems(sim, { ...lighting, screens }); sim.systems = systems;
const interaction = new Interaction(sim, camera, canvas, scene);
systems.sound = new CockpitSound(sim, systems);
systems.atc = new AtcPilot(sim, systems, world);   // hold SPACE to talk to Ground / Tower
own = new Ownship(world, sim, systems); systems.own = own;
try { window.cockpit.chat = new AtcChat(systems.atc); } catch (e) { console.error('atc chat', e); }   // the transcript, and typing to ATC (Y)
let taxiMap = null; try { taxiMap = window.cockpit.taxiMap = new TaxiMap(world, own, systems.atc); } catch (e) { console.error('taxi map', e); }   // the airport map with your cleared route (T)
try { replay = new Replay({ own, systems, sim, world, drone, setTime }); window.cockpit.replay = replay; const b = document.createElement('button'); b.id = 'replay-btn'; b.textContent = 'Replay'; b.title = 'Watch your flight again, from any camera: play, pause, rewind, speed'; b.onclick = () => (replay.on ? replay.close() : replay.open()); document.getElementById('drone-btn')?.after(b); replay.btn = b; } catch (e) { console.error('replay', e); }
try { handover = window.cockpit.handover = new Handover({ world, own, systems, replay, drone }); simRate = window.cockpit.simRate = new SimRate({ own, handover }); } catch (e) { console.error('handover', e); }
try { const rec = window.cockpit.recover = new Recover({ canvas, renderer, world, sim, systems, own, frame: () => frameMs }); rec.back(); } catch (e) { console.error('recover', e); }   // the graphics stopped: your flight comes back
let flyPanel = null; try { flyPanel = makeFlyPanel({ sim, systems, own, stick, drone }); } catch (e) { console.error('fly panel', e); }
// the live map / flight planner, and a small flight-mode strip at the bottom of the screen (FMA: LOC / G/S go green)
const fmap = new FlightMap(own);
{ const b = document.createElement('button'); b.textContent = 'Map (M)'; b.title = 'Live map and flight plan: type a destination, Fly to'; b.onclick = () => fmap.toggle(); bar.appendChild(b); }
{ const d = document.createElement('div'); d.id = 'fma-strip'; d.style.cssText = 'position:fixed;left:50%;bottom:calc(86px + var(--bh,0px));transform:translateX(-50%);z-index:5;font:600 11px system-ui;letter-spacing:.5px;color:#cfd8e2;background:rgba(8,12,16,.6);padding:3px 10px;border-radius:6px;pointer-events:none;white-space:nowrap';
  document.body.appendChild(d);
  // laid out like the top of the PFD: thrust, climb or descent, direction, approach, what is engaged
  const cell = (name, a, on, b = '') => `<div class="${on ? 'on' : ''}"><b>${a}</b><i>${b || '&nbsp;'}</i><span>${name}</span></div>`; let was = '';
  setInterval(() => { const F = own.ap.fma || {}, D = F.ils, n = (x) => (x ? Math.round(x) : '');
    const h = cell('Thrust', F.athr || (own.sys?.s?.ap?.athr ? 'A/THR' : 'Manual'), F.athr && !F.athrArmed, F.athr === 'SPEED' && F.spdT ? n(F.spdT) + ' kt' : '')
      + cell('Vertical', F.vert || '&ndash;', F.vert, F.armed || (F.vert && F.altT && !['G/S', 'G/S*', 'LAND', 'FLARE', 'ROLL OUT'].includes(F.vert) ? n(F.altT) + ' ft' : '')) + cell('Lateral', F.lat || '&ndash;', F.lat)
      + cell('Approach', F.gs ? 'LOC G/S' : F.loc ? 'LOC' : D ? 'ILS ' + D.id : '&ndash;', F.loc, D ? `${D.locDots.toFixed(1)} / ${D.gsDots.toFixed(1)}` : '') + cell('Autopilot', F.ap || 'Off', F.ap);
    if (h !== was) d.innerHTML = was = h; }, 250); }   // your aircraft rolling on the ground
stick.airTime = () => own.fm.airT; stick.pitchNow = () => own.fm.info().pitch; stick.apOn = () => own.ap.apOn();
applyPreset(sim, systems, 'cold');
if (!window.__boot) setTimeout(preloadVoice, 20000);   // (after the graphics have settled: on later visits the voice comes from the browser's storage at once)   // the radio voice loads in the background from the start, so it is ready when the batteries go on
Object.assign(window.cockpit, { sim, systems, interaction, own, preset: (n) => applyPreset(sim, systems, n) });
window.cockpit.drone = drone; window.cockpit.frameMs = () => frameMs; window.cockpit.start = () => (diag ? { i: diag.i + 1, n: diag.steps.length, done: !!diag.done } : null);   // for the loading screen (home.js)
const BUILD = '28-Dec-zb'; perf.build = BUILD;
{ const st = document.getElementById('state') || bar;
  const checklist = new Checklist(sim, systems, controls);
  const cl = document.createElement('button'); cl.textContent = 'Checklist'; cl.title = 'A320 normal checklist and start-up procedure'; cl.onclick = () => checklist.toggle(); st.appendChild(cl);
  const b = document.createElement('button'); b.textContent = 'Cold & dark'; b.title = 'Everything off, ground power available'; b.onclick = () => { applyPreset(sim, systems, 'cold'); systems.atc.newFlight(); renderer.shadowMap.needsUpdate = true; }; st.appendChild(b);
  const snd = document.createElement('button'); snd.textContent = 'Sound: on'; snd.onclick = () => { const on = !systems.sound.enabled; systems.sound.setEnabled(on); snd.textContent = 'Sound: ' + (on ? 'on' : 'off'); }; st.appendChild(snd);
  const er = document.createElement('button'); er.textContent = 'Engines running'; er.title = 'Both engines at idle, parked'; er.onclick = () => { applyPreset(sim, systems, 'running'); renderer.shadowMap.needsUpdate = true; };
  const r = document.createElement('button'); r.textContent = 'Ready for start'; r.title = 'APU running, IRS aligned'; r.onclick = () => { applyPreset(sim, systems, 'ready'); renderer.shadowMap.needsUpdate = true; }; st.appendChild(r); st.appendChild(er); }

// build label + live scenery readout (press I): shows exactly what the scenery loader is doing in THIS browser
{ const box = document.createElement('div'); box.id = 'scn-info';
  box.style.cssText = 'position:fixed;left:8px;bottom:70px;z-index:50;font:11px/1.35 ui-monospace,Menlo,monospace;color:#cfe3d0;background:rgba(10,14,18,.72);padding:4px 7px;border-radius:5px;pointer-events:none;white-space:pre';
  document.body.appendChild(box);
  let on = false;
  addEventListener('keydown', (e) => { if ((e.key === 'i' || e.key === 'I') && !e.metaKey && !e.ctrlKey && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '')) on = !on; });
  setInterval(() => {
    const ph = world.photo, t = ph?.tiles;
    box.classList.toggle('off', !on); if (!on || !t) { box.textContent = 'build ' + BUILD + '  scenery off'; return; }
    const s = t.stats, mb = Math.round(t.lruCache.cachedBytes / 1048576), max = Math.round(t.lruCache.maxBytesSize / 1048576);
    box.textContent = `build ${BUILD} · scenery ${ph.state} · quality ${ph.quality}\n` +
      `tiles ready ${s.loaded} · shown ${s.visible} · needed ${t.lruCache.usedSet.size}\n` +
      `downloading ${s.downloading + s.queued} · unpacking ${s.parsing} · refused ${s.refused}\n` +
      `memory ${mb} / ${max} MB · cameras ${t.cameras.length} (all-round x${ph.scoutK})`;
  }, 500);
}

if (/[?&]atctest\b/.test(location.search)) setTimeout(() => openAtcTest(systems.atc), 1500);
try { window.cockpit.menu = makeMenu({ own, drone, simRate, fmap, flyPanel, handover, taxiMap, atc: systems.atc, build: BUILD }); } catch (e) { console.error('menu', e); }
// ---- staged start: the cockpit first, then the effects and the world one piece every 0.15 s (~7 s in all), so the
// graphics card never gets every texture, model and shader of the whole airport in its first few frames. All at once,
// Chrome on Apple M-series Macs reset the GPU ("context lost") within a second of loading and then blocked 3D for the
// site; switched on piece by piece, the same scene runs. ?diag does the same slowly (2.5 s a step) and shows each step.
// ---- the ?diag self-test: everything off, then each piece on in turn (about 2.5 s each), each step noted first
let diag = null;
function diagFrame(now) {
  if (!diag) {
    const kids = world.scene.children.filter((o) => o !== world.sky);
    diag = { t: now, i: -1, shadows: false, hidden: new Set(kids), init: new Map(kids.map((o) => [o, o.visible])), steps: [] };
    const fx = [['ambient occlusion', () => gtao && (gtao.enabled = true)], ['bloom', () => bloom && (bloom.enabled = true)], ['lens and air effects', () => airPass && (airPass.enabled = true)], ['colour grade', () => gradePass && (gradePass.enabled = true)]];
    for (const p of [gtao, bloom, airPass, gradePass]) if (p) p.enabled = false;
    diag.steps.push(['cockpit and sky only', () => {}], ...fx, ['world shadows', () => (diag.shadows = true)]);
    kids.forEach((o, k) => diag.steps.push([`world: ${o.name || o.type + ' ' + k} (${o.children.length} parts)`, () => { diag.hidden.delete(o); o.visible = o === world.photo.holder ? world.photoOn : diag.init.get(o); if (world.photoOn) world.photoReady(true); }]));
    diag.steps.push(['everything on', () => {}]);
  }
  for (const o of diag.hidden) o.visible = false;
  // the next piece goes on only once the graphics card has caught up: a few frames since the last one, the last of
  // them quick (each new piece's shaders are built on its first frame, which can take a second or more on a Mac;
  // going on regardless piled them all up into one frame and the GPU reset)
  const fdt = now - (diag.pn ?? now); diag.pn = now; diag.f = (diag.f || 0) + 1;
  if (diag.f > 1) diag.base = Math.min(fdt, (diag.base ?? fdt) * 1.1 + 1);   // this computer's normal frame time (slow laptops too)
  const ready = DIAG ? diag.i < Math.floor((now - diag.t) / 2500) : (diag.f - (diag.lf || 0) >= 3 && ((fdt < Math.max(70, (diag.base ?? fdt) * 1.6) && now - (diag.lt || 0) > 450) || now - (diag.lt || 0) > 2500));
  const want = Math.min(diag.steps.length - 1, ready ? diag.i + 1 : diag.i);
  if (diag.i < want) { diag.lf = diag.f; diag.lt = now; }
  while (diag.i < want) {
    diag.i++; const [name, on] = diag.steps[diag.i];
    try { localStorage.setItem('a320diag', JSON.stringify({ i: diag.i, name, of: diag.steps.length })); } catch (e) { /* no storage */ }
    console.info(`diag step ${diag.i}/${diag.steps.length - 1}: ${name}`); on(); dirty = 3;
    if (!DIAG && diag.i === diag.steps.length - 1) { diag.done = true; diag.shadows = true; setQuality(true); if (gradePass) gradePass.enabled = true; }
    for (const [k, p] of [['gtao', gtao], ['bloom', bloom], ['air', airPass]]) if (p && new RegExp('[?&]no' + k + '\\b').test(location.search)) p.enabled = false;
    diagSay(diag.i === diag.steps.length - 1 ? 'Self-test finished: everything is on and the graphics card did not reset.\nPlease send me a screenshot of this.' : `Self-test step ${diag.i} of ${diag.steps.length - 1}\n${name}`);
  }
}
