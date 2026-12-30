// Photo scenery: Google Photorealistic 3D Tiles (streamed through Cesium ion) for everything outside the airport fence.
// The real airport buildings (terminals, tower, hangars) come from the photo too; only where our own runways,
// taxiways and aprons lie is the photo ground pressed flat just under them, so the pavement, paint and lights stay
// sharp and the taxi logic still matches what you see. The Scenery button switches it off.
// If the tiles cannot load (no internet, token refused), nothing changes: the hand-built scenery stays.
import { settle } from './tileRun.js';
import * as THREE from 'three';
import { CITY_MAP, CITY_SPAN, loadCityRoads } from './cityRoads.js';
import { ORIGIN, toEN, RUNWAYS, APT, geoid, BOUNDARY } from './airport.js';
import { U, CLOUD_SH_GLSL } from './shade.js';
import { ATMO_GLSL } from './atmosphere.js';
import { airfieldMask } from './airfieldMask.js';
import { NL, NL_GLSL } from './nightLights.js';
import { CITY_GLSL, CITY_SUN, PHOTO_LAYER, cityDepth, cityUniforms } from './cityLight.js';

// Cesium ion token for kapoor9.github.io only, read-only. A token pasted in the settings box replaces it.
const DEFAULT_TOKEN = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJub25jZSI6ImhqSm1qWTIxTS1VWVlKS28iLCJqdGkiOiJlNzY3MmQxOC00N2UzLTRiYWUtOTIyNC1jNmM4Zjc5NzRhYzEiLCJpZCI6NTY3ODMzLCJzdWIiOiJhYWthcnNoX2thcG9vcjkiLCJpc3MiOiJodHRwczovL2FwaS5jZXNpdW0uY29tIiwiYXVkIjoiQTMyMENvY2twaXQiLCJpYXQiOjE3OTcxNzAxNTJ9.vPjIP31kU9jdhTausSrJ_hZOXD05fNWHRQztBE0I6c4';
const ASSET = 2275207;   // Google Photorealistic 3D Tiles in Cesium ion
const store = {
  get(k, d) { try { return localStorage.getItem(k) ?? d; } catch (e) { return d; } },
  set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) { /* storage unavailable */ } },
};
export const photoPrefs = {
  get token() { return store.get('a320-ion-token', '') || DEFAULT_TOKEN; },
  set token(v) { store.set('a320-ion-token', v ? v.trim() : null); },
  get on() { if (/[?&]nophoto\b/.test(location.search)) return false; return store.get('a320-photo', '1') === '1'; },   // ?nophoto: built scenery only, for this visit
  set on(v) { store.set('a320-photo', v ? '1' : '0'); },
};

const SPAN = 12000;   // the airfield map (airfieldMask.js): where the photo ground is pressed flat under our pavement
const MASK = { value: null };
const VERT_HEAD = /* glsl */`
varying vec3 vTW;
uniform vec3 camPos;
uniform sampler2D flatMask;
float onPavement(vec2 xz) {   // x = east, z = -north
  vec2 uv = vec2((xz.x + ${SPAN / 2}.0) / ${SPAN}.0, (xz.y + ${SPAN / 2}.0) / ${SPAN}.0);
  if (any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) return 0.0;
  return texture2D(flatMask, uv).r;
}`;
const VERT_BODY = /* glsl */`
vec4 wp = modelMatrix * vec4(transformed, 1.0);
if (onPavement(wp.xz) > 0.5) wp.y = -(0.25 + 0.0005 * distance(wp.xyz, camPos));   // flat, a little under our pavement
vTW = wp.xyz;
vec4 mvPosition = viewMatrix * wp;
gl_Position = projectionMatrix * mvPosition;`;
const FRAG_HEAD = /* glsl */`
varying vec3 vTW;
uniform vec3 camPos, fogCol, photoLight;
uniform sampler2D flatMask;
uniform float fogDen, night, photoGain, cloudSh, time;
uniform vec3 sunDir;
${ATMO_GLSL}
${CLOUD_SH_GLSL}
// ---- the city at night, as it looks from an aircraft: the street lighting draws the city - long glowing orange and
// white lines along every real road (OpenStreetMap, cityRoads.js), brightest on the main roads and motorways - with a
// warm glow over the built-up blocks between them (homes, shops, car parks, signs), lit windows on the walls of taller
// buildings, and dark parks, woods and water. Bright areas bloom a little, as they do through a window or a camera.
uniform sampler2D cityMap; uniform float cityOn;
${NL_GLSL}
float h1(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
vec3 cityLights(vec3 base, vec3 wp){
  vec3 n = normalize(cross(dFdx(wp), dFdy(wp))); if (n.y < 0.0) n = -n;
  float lum = dot(base, vec3(0.3, 0.59, 0.11));
  float veg = smoothstep(0.015, 0.05, base.g - max(base.r, base.b) * 0.95);
  float water = smoothstep(0.03, 0.09, base.b - base.r) * (1.0 - smoothstep(0.35, 0.5, lum));
  float built = (1.0 - veg * 0.85) * (1.0 - water);
  vec4 cm = nightMap(wp.xz);   // anywhere on Earth (nightLights.js); round the home airport a finer map takes over
  if (cityOn > 0.5) { vec2 uv = vec2(wp.x / ${CITY_SPAN}.0 + 0.5, wp.z / ${CITY_SPAN}.0 + 0.5); float hw = smoothstep(0.0, 0.08, min(min(uv.x, uv.y), min(1.0 - uv.x, 1.0 - uv.y))); if (hw > 0.0) cm = mix(cm, texture2D(cityMap, uv), hw); }
  vec3 warm = vec3(1.0, 0.72, 0.42);
  float pxm = length(fwidth(wp)) + 1e-3;
  // street lights: on the ground they light the roads; roofs and walls next to a road catch some of it
  float ground = smoothstep(0.6, 0.9, n.y);
  // the street light falls on the real ground: the road surface, kerbs and pavements show in its colour
  vec2 gx = dFdx(wp.xz), gy = dFdy(wp.xz); float gpx = max(sqrt(abs(gx.x * gy.y - gx.y * gy.x)), 0.3 * max(length(gx), length(gy)));
  vec3 e = nightPaint(cm, wp.xz, mix(pxm, gpx, ground)) * mix(0.35, 1.0, ground) * (1.0 - water) * (0.9 + base * 1.6);
  // traffic on the lit roads: red tail lights and white headlights, sparse, softly blended into the street glow
  if (cm.r > 0.3 && ground > 0.5) {
    vec2 g = wp.xz / 14.0, c = floor(g); float hh = h1(c + 31.0);
    float car = step(0.82, hh) * (1.0 - smoothstep(0.08, 0.32, length(fract(g) - 0.5)));
    vec3 cc = h1(c + 7.0) < 0.5 ? vec3(1.0, 0.08, 0.04) : vec3(1.0, 0.95, 0.85);
    e += cc * car * cm.r * 1.6 * (1.0 - smoothstep(4.0, 14.0, pxm));
    // traffic signals at junctions along the main roads: red, amber, green, each on its own cycle
    vec2 jc = floor(wp.xz / 95.0); float js = h1(jc + 3.0);
    if (cm.r > 0.6 && js > 0.55) {
      vec2 jp = (jc + 0.5) * 95.0; float dj = length(wp.xz - jp);
      float ph = fract(time / 40.0 + js * 7.0); vec3 sig = ph < 0.45 ? vec3(1.0, 0.05, 0.03) : ph < 0.5 ? vec3(1.0, 0.6, 0.05) : vec3(0.1, 1.0, 0.45);
      e += sig * exp(-dj * dj / 18.0) * 1.2;
    }
  }
  // the built-up glow: windows, porches, yards, car parks - warm, mottled block to block
  float blocks = 0.6 + 0.8 * h1(floor(wp.xz / 45.0));
  e += warm * cm.g * built * 0.16 * blocks * (1.0 - ground);
  // taller buildings: lit windows on their walls (resolved near, an even glow far away)
  if (abs(n.y) < 0.3 && wp.y > 0.8) {   // walls - houses and towers alike
    vec2 t = normalize(vec2(-n.z, n.x)); float u = dot(wp.xz, t), v = wp.y;
    vec2 cell = vec2(floor(u / 3.0), floor(v / 3.3)), q = vec2(fract(u / 3.0), fract(v / 3.3));
    float on = step(0.62, h1(cell + floor(wp.xz * 0.004) * 13.7));
    float win = smoothstep(0.16, 0.22, q.x) * (1.0 - smoothstep(0.78, 0.84, q.x)) * smoothstep(0.28, 0.34, q.y) * (1.0 - smoothstep(0.8, 0.86, q.y));
    float k = h1(cell * 1.7 + 3.0); vec3 tint = k < 0.5 ? vec3(1.0, 0.7, 0.42) : k < 0.85 ? vec3(1.0, 0.9, 0.74) : vec3(0.78, 0.88, 1.0);
    float fine = 1.0 - smoothstep(0.4, 1.1, pxm / 1.2);
    float tall = smoothstep(8.0, 20.0, wp.y);   // towers: offices and flats, many lit; low houses: a few windows and porch lights
    e += tint * mix(mix(0.035, 0.09, tall), win * on * mix(0.6, 0.85, tall), fine) * built;
    // shop fronts and signs in busy areas: the colours of a city at night - red, magenta, cyan, green, blue, amber
    if (cm.g > 0.45 && wp.y < 14.0) {
      vec2 sc = floor(vec2(u / 9.0, 0.0)); float sh = h1(sc + floor(wp.xz / 400.0) * 3.1);
      if (sh > 0.7) {
        float k2 = h1(sc + 5.0); vec3 neon = k2 < 0.2 ? vec3(1.0, 0.1, 0.15) : k2 < 0.4 ? vec3(1.0, 0.15, 0.8) : k2 < 0.55 ? vec3(0.1, 0.9, 1.0) : k2 < 0.7 ? vec3(0.2, 1.0, 0.4) : k2 < 0.85 ? vec3(0.25, 0.4, 1.0) : vec3(1.0, 0.65, 0.1);
        float band = smoothstep(3.0, 3.4, v) * (1.0 - smoothstep(5.2, 5.6, v)) * smoothstep(0.05, 0.15, fract(u / 9.0)) * (1.0 - smoothstep(0.85, 0.95, fract(u / 9.0)));
        e += neon * band * mix(0.15, 1.0, 1.0 - smoothstep(1.0, 6.0, pxm)) * 0.9;
      }
    }
  }
  return e;
}
${CITY_GLSL}`;
const FRAG_BODY = /* glsl */`
#ifndef CITY_FAR
// inside the fence the photo mesh's ground goes (our own graded airfield is under it); its buildings stay: walls
// (steep faces) and anything well above the ground. A dithered edge, so there is no seam line at the fence
{ vec2 uv = vec2((vTW.x + ${SPAN / 2}.0) / ${SPAN}.0, (vTW.z + ${SPAN / 2}.0) / ${SPAN}.0);
  float fence = (any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) ? 0.0 : texture2D(flatMask, uv).g;
  if (fence > 0.0 && texture2D(flatMask, uv).a > 0.5) discard;   // our own terminals stand here (terminals.js)
  if (fence > 0.0) {
    vec3 fn = normalize(cross(dFdx(vTW), dFdy(vTW)));
    bool building = abs(fn.y) < 0.55 || vTW.y > 9.0;
    float dz = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    if (!building && fence > dz) discard;
    if (building && vTW.y < 1.2 && fence > 0.5) discard;   // the walls' feet in the old lumpy ground
  } }
#endif
{ vec3 base = gl_FragColor.rgb;
  // the photos' baked sunlight: dimmed under clouds; at night only moonlight and skyglow remain (cool, faint) - enough to
  // make out roofs, streets and blocks, as from a real aircraft on a moonlit night
  vec3 moon = base * photoGain * vec3(0.06, 0.068, 0.09), col; float cs = cloudShadowAt(vTW, sunDir, time, cloudSh);
  if (citySun > 0.5) col = night < 0.995 ? mix(cityDay(base, vTW, cs), moon, night) : moon;   // real daylight (cityLight.js)
  else col = mix(base * photoGain * min(photoLight, vec3(1.6)), moon, night) * mix(0.62, 1.0, cs);
  col = mix(vec3(dot(col, vec3(0.3, 0.59, 0.11))), col, citySun > 0.5 ? 0.90 : 1.12);
  if (night > 0.01) col += cityLights(base, vTW) * night;
  // the photos already carry some of their own haze: the physical aerial perspective at 60%, plus the old dark haze
  // with the city's orange glow in it at night
  col = mix(col, aerial(col, vTW, camPos), 0.6);
  float d = distance(vTW, camPos), hk = exp(-max(vTW.y, 0.0) / 1400.0);
  float f = 0.85 * (1.0 - exp(-d * fogDen * 0.18 * (0.35 + 0.65 * hk) * min(1.0, 1500.0 / max(camPos.y, 1.0)))) * night;   // (the haze lies low: from high up you look through little of it)
  vec3 fc = fogCol + vec3(0.016, 0.013, 0.012) * night;
  gl_FragColor.rgb = mix(col, fc, clamp(f, 0.0, 0.9)); }`;

const GAIN = { value: 0.92 };
const CITY_ON = { value: 0 };   // the street map has arrived
let cityAsked = false;
export function startCityLights() {   // fetch the city's roads once (first time it gets dark with photo scenery on)
  if (cityAsked) return; cityAsked = true;
  loadCityRoads(toEN, ORIGIN).then((n) => { CITY_ON.value = 1; console.info('city lights: ' + n + ' roads'); }).catch((e) => console.warn('city lights', e));
}   // photos already hold their light; this undoes the brightening of the tone mapping
const matCache = new WeakMap();
// How sharp each tile has to be, in a fraction of the library's time (it tested every tile against every camera, seven of them,
// in every picture). One camera stands for the whole circle round you: for it only the distance counts. The view itself is
// inside that circle and just as sharp, so it is tested only when you zoom in.
function quickErrors(t) {
  t.calculateTileViewError = function (tile, out) {
    const B = tile.engineData.boundingVolume, C = this.cameras, I = this.cameraInfo, ge = tile.geometricError; let all = -1; for (let i = 0; i < C.length; i++) if (C[i].userData.all) { all = i; break; }
    let inV = false, err = 0, dist = Infinity, e0 = 0, d0 = Infinity;
    for (let i = 0; i < C.length; i++) {
      const Q = I[i]; if (i !== all && all >= 0 && !C[i].userData.ahead && Q.sseDenominator >= I[all].sseDenominator * 0.98) continue;
      const d = B.distanceToPoint(Q.position), e = d === 0 ? Infinity : ge / (d * Q.sseDenominator); if (e > e0) e0 = e; if (d < d0) d0 = d;
      if (i === all ? d < C[i].far : B.intersectsFrustum(Q.frustum)) { inV = true; if (e > err) err = e; if (d < dist) dist = d; }
    }
    out.inView = inV; out.error = inV ? err : e0; out.distanceFromCamera = inV ? dist : d0;
  };
}
function photoMaterial(src) {
  if (matCache.has(src)) return matCache.get(src);
  if (!MASK.value) MASK.value = airfieldMask();
  if (src.map) src.map.anisotropy = 8;   // streets seen at a low angle stay sharp
  const m = new THREE.MeshBasicMaterial({ map: src.map || null, color: src.map ? 0xffffff : (src.color || 0x888888), vertexColors: !!src.vertexColors });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, cityUniforms(), { flatMask: MASK, camPos: U.camPos, fogCol: U.fogCol, photoLight: U.photoLight, skyTex: U.skyTex, trTex: U.trTex, sunAz: U.sunAz, camH: U.camH, mieK: U.mieK, fogE: U.fogE, fogH: U.fogH, fogDen: U.fogDen, night: U.night, photoGain: GAIN, ...NL, cityMap: CITY_MAP, cityOn: CITY_ON, cloudSh: U.cloudSh, time: U.time, sunDir: U.sunDir, cMap: U.cMap, cParams: U.cParams, cOn: U.cOn });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + VERT_HEAD).replace('#include <project_vertex>', VERT_BODY);
    sh.fragmentShader = sh.fragmentShader.replace('#include <clipping_planes_pars_fragment>', '#include <clipping_planes_pars_fragment>\n' + FRAG_HEAD).replace('#include <opaque_fragment>', '#include <opaque_fragment>\n' + FRAG_BODY);
  };
  m.customProgramCacheKey = () => 'a320-photo'; m.defines = {};
  matCache.set(src, m); return m;
}

// Every tile differs only in its picture. With a material each, some eighty settings (sun, sky, clouds, shadows ...) went to
// the graphics chip again for every one of the hundreds of tiles; now they share one, sent once a pass, and only the picture is
// changed between them. They are drawn from the nearest outwards too, so what is hidden is not painted first.
const SHARED = {}, sharedMat = (far) => SHARED[far] ??= (() => { const t = new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1); t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; const m = photoMaterial(new THREE.MeshBasicMaterial({ map: t })); if (far) m.defines.CITY_FAR = 1; m.name = 'city' + (far ? ' far' : ''); m.userData.shared = true; return m; })();
function bindTile(r, s, c, g, m) {   // (three calls this just before it draws the tile)
  if (!m.userData.shared) return; const t = m.map = this.userData.pic, q = r.properties.get(t), u = r.properties.get(m).currentProgram?.getUniforms().map.map?.cache?.[0];
  if (u === undefined) return; const gl = r.getContext();   // (the very first one: three sends everything itself)
  if (!q.__webglTexture || q.__version !== t.version) { r.state.activeTexture(gl.TEXTURE0); const was = gl.getParameter(gl.TEXTURE_BINDING_2D); r.initTexture(t); r.state.bindTexture(gl.TEXTURE_2D, was, gl.TEXTURE0); }   // its first time on the chip: that goes through slot 0, which is then put back
  if (q.__webglTexture) r.state.bindTexture(gl.TEXTURE_2D, q.__webglTexture, gl.TEXTURE0 + u);
}
export function shareTile(o, r) {
  const src = o.material; if (Array.isArray(src) || !src.map || src.vertexColors || src.map.channel) { o.material = photoMaterial(src); return; }
  src.map.anisotropy = 8; o.userData.pic = src.map; o.material = sharedMat(false); o.onBeforeRender = bindTile;
}

export class PhotoScenery {
  constructor(world) {
    this.world = world; this.tiles = null; this.state = 'off'; this.msg = 'Off';
    this.holder = new THREE.Group(); this.holder.name = 'photo'; this.holder.visible = false; world.scene.add(this.holder);   // shown once lined up
    this.calib = { n: 0, last: -1e9, done: false }; this.loaded = 0; this.listeners = new Set();
    this.ray = new THREE.Raycaster(); this.ray.firstHitOnly = true;
    // ground points on the runways to measure the photo ground's height against ours (y = 0)
    this.probe(); this.lift = 0;   // lift: metres the photo ground is still to move (eased in flight, so it never jumps)
  }
  probe() {
    this.probes = []; for (const r of RUNWAYS) for (const k of [0.2, 0.5, 0.8]) { const [e, n] = r.P(r.len * k); this.probes.push([e, n]); }
  }
  on(fn) { this.listeners.add(fn); fn(this.state, this.msg); }
  set(state, msg) { this.state = state; this.msg = msg; for (const fn of this.listeners) fn(state, msg); }

  async start(renderer, quality = 'high') {
    if (this.tiles || this.state === 'loading') return;
    this.renderer = renderer; this.set('loading', 'Connecting…');
    try {
      const lib = await import('../../vendor/tiles/tiles.module.js');
      const { DRACOLoader } = await import('three/addons/loaders/DRACOLoader.js');
      const test = new URLSearchParams(location.search).get('phototest');   // a local tileset, for testing offline
      const tiles = new lib.TilesRenderer(test || undefined);
      if (!test) tiles.registerPlugin(new lib.CesiumIonAuthPlugin({ apiToken: photoPrefs.token, assetId: ASSET, autoRefreshToken: true }));
      const draco = new DRACOLoader(); draco.setWorkerLimit(Math.max(2, Math.min(6, (navigator.hardwareConcurrency || 4) - 2))); draco.setDecoderPath(new URL('../../vendor/three/addons/libs/draco/gltf/', import.meta.url).href);
      tiles.registerPlugin(new lib.GLTFExtensionsPlugin({ dracoLoader: draco }));
      // ECEF -> our frame: east = +x, up = +y, north = -z, origin at the airport reference point
      tiles.autoDisableRendererCulling = false;   // the scouts keep the tiles all the way round loaded; only the ones in view are drawn
      quickErrors(tiles); this._up = null;
      tiles.lruCache.unloadUnusedContent = () => {};   // (what is no longer needed goes a few tiles in each picture: _trim)
      // a new tile's picture goes to the graphics chip before the tile is shown, a few in each picture (_upload); they used to go
      // all at once in the very picture that first showed them, which held that picture up
      this.up = []; tiles.registerPlugin({ name: 'A320_SMOOTH', processTileModel: (scene) => new Promise((done) => { const maps = []; scene.traverse((o) => { const m = o.material; if (o.isMesh && m && !Array.isArray(m) && m.map) maps.push(m.map); }); if (maps.length) this.up.push({ maps, done }); else done(); }) });
      // and the unpacking of downloaded tiles starts a few at a time (up to 32 began in one picture)
      { const Q = tiles.parseQueue, run = Q._run ??= Q.tryRunJobs; Q.tryRunJobs = () => { const m = Q.maxJobs; Q.maxJobs = Math.min(m, Q.currJobs + (this.calib.done && !(performance.now() < this.rush) ? 3 : 32)); try { run.call(Q); } finally { Q.maxJobs = m; } if (Q.items.length && Q.currJobs < m) Q.scheduleJobRun(); }; }
      this.lib = lib; this.tiles = tiles; this.frameAt(ORIGIN.lat, ORIGIN.lon, 0, 0, 0);
      tiles.addEventListener('load-model', ({ scene }) => {
        scene.traverse((c) => { if (c.material) { c.isMesh ? shareTile(c, renderer) : c.material = photoMaterial(c.material); c.castShadow = c.receiveShadow = false; c.layers.enable(PHOTO_LAYER); } });
        if (++this.loaded === 1) this.set('loading', 'Streaming scenery…');
      });
      tiles.addEventListener('load-error', (e) => { this.errors = (this.errors || 0) + 1; if (this.errors === 6 && !this.loaded) this.fail('Tiles not loading (' + (e?.error?.message || 'network') + ')'); });
      tiles.addEventListener('load-root-tileset', () => this.setQuality(this.quality));
      tiles.setCamera(this.world.camera);
      this.holder.add(tiles.group); this.setQuality(quality);
      this.t0 = performance.now();
      // the token is checked on the first request: a refusal shows up as an error event or as nothing loading
      this.watch = setTimeout(() => { if (!this.loaded && this.tiles) this.fail('No scenery after 25 s — check the internet or the token'); }, test ? 120000 : 25000);
    } catch (e) { this.fail(String(e?.message || e)); }
  }
  // place the tiles so that the Earth at (lat, lon) lies under the frame point (e, n), turned by gamma (the flat
  // frame's north against true north there). Re-done every 15 km on long flights, so the curved Earth stays under
  // the aircraft (the flat frame alone would let it fall away below the horizon).
  frameAt(lat, lon, e, n, gamma) {
    const t = this.tiles, lib = this.lib; if (!t || !lib) return;
    const enu = new THREE.Matrix4(); lib.WGS84_ELLIPSOID.getEastNorthUpFrame(lat * THREE.MathUtils.DEG2RAD, lon * THREE.MathUtils.DEG2RAD, 180, enu);
    const m = new THREE.Matrix4().makeTranslation(e, 0, -n).multiply(new THREE.Matrix4().makeRotationY(gamma)).multiply(new THREE.Matrix4().makeRotationX(-Math.PI / 2)).multiply(enu.invert());
    for (const x of t.activeTiles) if (!x.engineData?.scene) t.activeTiles.delete(x);   // an emptied tile in the list would stop the move half way, and your aircraft with it
    t.group.matrixAutoUpdate = false; t.group.matrix.copy(m); m.decompose(t.group.position, t.group.quaternion, t.group.scale); t.group.matrixAutoUpdate = true; t.group.updateMatrixWorld(true);
    this.at = { lat, lon }; this.cal = null;
  }
  // another airport is home (handover.js): the same Earth, laid under the aircraft in the new frame; the old one's street map goes
  turn(nav, e, n, dy, from) {
    this.probe(); CITY_ON.value = 0; cityAsked = true; this.prevP = null; this.vel = null; this.calib.last = performance.now() + 8000; this.lift = 0; if (!this.tiles) return;
    this.holder.position.y += dy - (geoid(APT) - geoid(from)); this.frameAt(nav.lat, nav.lon, e, n, 0); this.holder.updateMatrixWorld(true);
  }
  // the city into a sun shadow map (world.js): only the tiles that lie in it
  cast(renderer, scene, cam) {
    if (!this.tiles || !this.holder.visible || !CITY_SUN.value || !MASK.value) return;
    this.depth ??= cityDepth(MASK, VERT_HEAD, SPAN); const off = [], ov = scene.overrideMaterial, au = scene.matrixWorldAutoUpdate, ac = renderer.autoClear;
    this.tiles.group.traverse((o) => { if (o.isMesh && !o.frustumCulled) { o.frustumCulled = true; off.push(o); } });   // (the tiles library switches three's own culling off)
    const mask = cam.layers.mask; cam.layers.set(PHOTO_LAYER); scene.overrideMaterial = this.depth; scene.matrixWorldAutoUpdate = false; renderer.autoClear = false;
    renderer.render(scene, cam);
    cam.layers.mask = mask; scene.overrideMaterial = ov; scene.matrixWorldAutoUpdate = au; renderer.autoClear = ac; for (const o of off) o.frustumCulled = false;
  }
  follow(nav, e, n) {
    if (!this.tiles || !this.at) return;
    const R = 6371000, d = Math.hypot((nav.lat - this.at.lat) * R * Math.PI / 180, (nav.lon - this.at.lon) * R * Math.cos(nav.lat * Math.PI / 180) * Math.PI / 180);
    const dHome = Math.hypot((nav.lat - ORIGIN.lat) * R * Math.PI / 180, (nav.lon - ORIGIN.lon) * R * Math.cos(nav.lat * Math.PI / 180) * Math.PI / 180);
    if (dHome < 12000) { if (this.at.lat !== ORIGIN.lat || this.at.lon !== ORIGIN.lon) this.frameAt(ORIGIN.lat, ORIGIN.lon, 0, 0, 0); return; }   // home: the exact frame
    if (d > 15000) this.frameAt(nav.lat, nav.lon, e, n, nav.gamma);
  }
  fail(why) {
    console.warn('photo scenery:', why); this.stop(); this.set('failed', why);
  }
  stop() {
    clearTimeout(this.watch);
    if (this.tiles) { this.holder.remove(this.tiles.group); try { this.tiles.dispose(); } catch (e) { /* already gone */ } }
    for (const j of this.up || []) j.done(); this.up = []; this.drop = this.cal = null;
    this.tiles = null; this.loaded = 0; this.calib = { n: 0, last: -1e9, done: false }; this.holder.position.y = 0; this.holder.visible = false;
    this.world.photoReady(false); if (this.state !== 'failed') this.set('off', 'Off');
  }
  setQuality(q) {
    this.quality = q; const t = this.tiles; if (!t) return;
    // lower error target = sharper; cache limits keep weak laptops from running out of memory
    // the error target is in CSS pixels (see update): ~8 keeps buildings sharp near you and still loads the city
    // miles away; the cache must be big enough for the whole view, or far tiles are refused
    t.errorTarget = { high: 8, medium: 12, low: 20 }[q] ?? 12;
    const mb = { high: 1800, medium: 1000, low: 450 }[q] ?? 1000;
    t.lruCache.maxBytesSize = mb * 1048576; t.lruCache.minBytesSize = mb * 0.92 * 1048576;   // keep tiles until the cache is really full
    t.lruCache.maxSize = { high: 14000, medium: 8000, low: 3000 }[q] ?? 8000; t.lruCache.minSize = Math.round(t.lruCache.maxSize * 0.92);
    // parsing (decoding the downloaded tiles) was the bottleneck, not the network: with 8 at a time a Mac decoded ~8
    // tiles a second and hundreds sat waiting, so the city looked half-loaded; 32 at a time decoded ~29 a second
    const cores = navigator.hardwareConcurrency || 4;
    t.downloadQueue.maxJobs = { high: 30, medium: 22, low: 14 }[q] ?? 20;
    t.parseQueue.maxJobs = Math.min({ high: 32, medium: 20, low: 10 }[q] ?? 20, Math.max(6, cores * 3));
    this._scouts(q);
  }
  // Scout cameras: the tiles load for every camera they are given, not only where you look. Four cameras look all the
  // way round the aircraft (90 degrees each) and one straight down, and one sits ahead on the flight path looking
  // forward, so the whole area round the aircraft is loaded - and the area it is flying into before it gets there -
  // whichever way your head is turned. They are never drawn; their resolution (a share of the screen's) sets how
  // sharp that all-round detail is: when you turn to look, the view is already there and only sharpens.
  _scouts(q) {
    const t = this.tiles; if (!t) return;
    for (const c of this.scouts || []) t.deleteCamera(c);
    // k = the scouts' sharpness as a share of what you see when you look (1 = the same): at 1 nothing changes
    // when you turn your head - the tiles there are already the ones you need, and the ones you looked at before stay
    // in use, so they are not dropped (tiles nobody needs are what the cache throws away, and their pending loads)
    const spec = { high: { k: 1, down: true, ahead: true }, medium: { k: 0.75, down: true, ahead: true }, low: { k: 0.45, down: false, ahead: true } }[q] ?? { k: 0.75, down: true, ahead: true };
    const far = this.world.camera.far, mk = (yaw, pitch, fov = 90) => { const c = new THREE.PerspectiveCamera(fov, 1, 1.5, far); c.userData = { yaw, pitch }; return c; };
    { const c = mk(0, -8); c.userData.all = true; this.scouts = [c]; }   // all the way round and down in one (quickErrors)
    if (spec.ahead) { const a = mk(0, -12, 75); a.userData.ahead = true; this.scouts.push(a); }
    this.scoutK = spec.k;
    for (const c of this.scouts) t.setCamera(c);
  }
  _placeScouts(viewW, viewH) {
    const t = this.tiles, cam = this.world.camera; if (!this.scouts) return;
    const p = new THREE.Vector3().setFromMatrixPosition(cam.matrixWorld), P = this.world.pose || {};
    // where the aircraft is heading, from how it moved: the look-ahead camera sits ~40 s ahead (up to 9 km)
    const now = performance.now();
    if (this.prevP && now > this.prevT) { const dt = (now - this.prevT) / 1000; const v = p.clone().sub(this.prevP).divideScalar(dt); v.y = 0; this.vel = this.vel ? this.vel.lerp(v, Math.min(1, dt * 2)) : v; }
    this.prevP = p.clone(); this.prevT = now;
    // same pixels per degree as the main view (at its normal 68 degree field, not zoomed): a 90 degree camera needs
    // viewH / tan(34 deg) = 1.48 x the screen height for that
    const hdg = ((P.hdg ?? 0) * Math.PI) / 180, side = Math.max(256, Math.round((viewH / Math.tan((34 * Math.PI) / 180)) * this.scoutK));
    for (const c of this.scouts) {
      const u = c.userData; let yaw = (u.yaw * Math.PI) / 180;
      c.position.copy(p);
      if (u.ahead) {
        const v = this.vel || new THREE.Vector3(), sp = Math.hypot(v.x, v.z);
        const dir = sp > 5 ? Math.atan2(v.x, -v.z) : hdg;   // track over the ground, else heading
        const d = Math.min(sp > 400 ? 24000 : 9000, sp * 40); c.position.x += Math.sin(dir) * d; c.position.z -= Math.cos(dir) * d; yaw = dir;
      } else yaw += hdg;
      c.rotation.set(0, 0, 0); c.rotateY(-yaw); c.rotateX((u.pitch * Math.PI) / 180);
      c.updateMatrixWorld(true);
      t.setResolution(c, side, side);
    }
  }
  // tiles well away from the airfield need no holes cut in them; without that the graphics chip can skip whatever is hidden
  // behind other buildings instead of painting it all
  _sortFar() {
    const v = new THREE.Vector3(), F = [1e9, -1e9, 1e9, -1e9]; for (const [e, n] of BOUNDARY || []) { F[0] = Math.min(F[0], e); F[1] = Math.max(F[1], e); F[2] = Math.min(F[2], n); F[3] = Math.max(F[3], n); } if (F[1] < F[0]) F.splice(0, 4, -6000, 6000, -6000, 6000);
    this.tiles.group.traverse((o) => { if (!o.isMesh || o.userData.farAt === this.at.lat) return; const g = o.geometry; if (!g.boundingSphere) g.computeBoundingSphere(); o.userData.farAt = this.at.lat;
      v.copy(g.boundingSphere.center).applyMatrix4(o.matrixWorld); const R = g.boundingSphere.radius * o.matrixWorld.getMaxScaleOnAxis() + 400, far = v.x - R > F[1] || v.x + R < F[0] || -v.z - R > F[3] || -v.z + R < F[2], m = o.material; if (m.userData.shared) { o.material = sharedMat(far); return; } if (!m.defines || !!m.defines.CITY_FAR === far) return;
      if (far) m.defines.CITY_FAR = 1; else delete m.defines.CITY_FAR; m.needsUpdate = true; });
  }
  // the pictures of new tiles, to the graphics chip: a few in each picture. The copy in the computer's memory is then let go
  // (the city was held twice, some 1.5 GB more than needed)
  _upload() {
    const U = this.up; if (!U?.length) return; const t0 = performance.now(); const calm = this.calib.done && !(t0 < this.rush); let n = calm ? (U.length > 40 ? 5 : 3) : 16;   // (after a leap to somewhere else, as in a replay, the new place comes first)
    while (U.length && n > 0 && performance.now() - t0 < (calm ? 3 : 12)) {
      const j = U.shift(); for (const m of j.maps) { try { m.anisotropy = 8; this.renderer.initTexture(m); const b = m.image; if (typeof ImageBitmap !== 'undefined' && b instanceof ImageBitmap) { m.source.data = { width: b.width, height: b.height }; b.close(); } } catch (e) { console.warn('tile picture', e); } n--; } j.done();
    }
  }
  // tiles nobody needs any more, once the store is full: a few in each picture. (All were sorted and up to 80 MB of them
  // thrown away in one go, several times a second on a real flight: that was a stutter of its own)
  _trim() {
    const t = this.tiles, L = t.lruCache; if (t._busy) return; const over = () => L.cachedBytes > L.minBytesSize || L.itemList.length > L.minSize; if (!over()) { this.drop = null; return; }
    if (!this.drop?.length || performance.now() - this.dropT > 4000) { const now = performance.now(); if (now - (this.dropT || 0) < 1200) return; this.dropT = now; const g = L.unloadPriorityCallback, S = L.loadedSet; this.drop = L.itemList.filter((x) => !L.isUsed(x)).sort((a, b) => { const p = S.has(a); return p === S.has(b) ? -g(a, b) : p ? 1 : -1; }).slice(0, 500).reverse(); }
    const t0 = performance.now(); const hurry = t0 < this.rush; for (let i = 0; i < (hurry ? 40 : 8) && this.drop.length && over() && performance.now() - t0 < (hurry ? 6 : 2);) { const x = this.drop.pop(); if (!L.has(x) || L.isUsed(x) || t.visibleTiles.has(x)) continue; L.remove(x); t.activeTiles.delete(x); i++; }   // (the library can still list a tile it has just let go of)
  }
  // each frame, after the world camera is placed
  update(viewW, viewH) {
    if (U.night.value > 0.5 && this.tiles) startCityLights();   // night over the photo city: fetch its streets (once)
    const t = this.tiles; if (!t) return; this._upload(); this._trim();
    if (this.lift) { const s = Math.sign(this.lift) * Math.min(Math.abs(this.lift), 0.03); this.holder.position.y += s; this.lift -= s; if (Math.abs(this.lift) < 0.01) this.lift = 0; }
    const k = 1 / Math.max(1, devicePixelRatio || 1);   // CSS pixels: the same detail on a retina screen
    // zoom memory: zooming in loads finer tiles; zooming back out used to drop straight back to the coarse ones (the
    // "melting"). The detail now follows the most zoomed-in view of the last ~30 s, easing back slowly after that, so
    // what you zoomed into stays sharp when you zoom out again.
    const fov = this.world.camera.fov || 68, tz = performance.now(), dtz = Math.min(0.5, (tz - (this.zT || tz)) / 1000); this.zT = tz;
    if (!this.lodFov || fov < this.lodFov) { this.lodFov = fov; this.lodHold = tz; }
    else if (tz - this.lodHold > 30000) this.lodFov = Math.min(fov, this.lodFov + 2 * dtz);
    const zs = Math.min(2, Math.tan((fov * Math.PI) / 360) / Math.tan((this.lodFov * Math.PI) / 360));
    t.setResolution(this.world.camera, viewW * k * zs, viewH * k * zs);
    this._placeScouts(viewW * k, viewH * k);
    // choosing the tiles (thousands of boxes to measure) is work for the processor: 10 times a second is plenty, as the ones
    // all round you are loaded anyway; at once when you zoom or jump
    { const c = this.world.camera, P = this._up ??= { n: 0, fov: 0, p: new THREE.Vector3() }, q = new THREE.Vector3().setFromMatrixPosition(c.matrixWorld), jump = q.distanceToSquared(P.p) > 90000 || Math.abs(c.fov - P.fov) > 4;
      if (jump || tz - (P.t || 0) > 180) { P.t = tz; P.fov = c.fov; (P.was ??= new THREE.Vector3()).copy(P.p); P.p.copy(q); if (jump || !t.root) { settle(P.run); P.run = null; t._busy = false; if (jump && P.t && q.distanceToSquared(P.was ?? q) > 4e6) this.rush = tz + 10000; t.update(); } else if (!P.run) { P.run = t.updateParts(); t._busy = true; } }
      if (P.run && P.run.next().done) { P.run = null; t._busy = false; } }   // (a fifth of the work in each picture: no hitch)
    const now = performance.now(); if (this.at && now - (this.farT || 0) > 700) { this.farT = now; this._sortFar(); }
    if (this.loaded && !this.lift && (this.cal || now - this.calib.last > (this.calib.done ? 15000 : 1500))) { this.calib.last = now; this.calibrate(); }
  }
  // measure where the photo ground is at the runways and shift it so it lines up with our ground (y = 0)
  calibrate() {
    const down = new THREE.Vector3(0, -1, 0), o = new THREE.Vector3(), cam = U.camPos.value;
    if (!this.cal) { this.cal = { q: this.probes.filter(([e, n]) => Math.hypot(e - cam.x, -n - cam.z) <= 4500), hs: [] }; this.holder.updateMatrixWorld(!this.calib.done); }
    const hs = this.cal.hs;
    for (let k = this.calib.done ? 1 : 99; k > 0 && this.cal.q.length; k--) {   // (one point in each picture)
      const [e, n] = this.cal.q.shift(); this.ray.set(o.set(e, 2500, -n), down); this.ray.far = 6000;
      const hit = this.ray.intersectObject(this.tiles.group, true)[0];
      if (hit) hs.push(hit.point.y);
    }
    if (this.cal.q.length) return; this.cal = null;
    if (hs.length < 2) return;
    // the photo ground sits 0.3 m below our own runways, taxiways and aprons, so they never fight for the same depth
    // (that flickered: pavement, grass, pavement as you moved)
    hs.sort((a, b) => a - b); const med = hs[hs.length >> 1] + 0.3;
    if (Math.abs(med) > 0.05) { if (this.calib.done && cam.y > 40) this.lift = -med; else this.holder.position.y -= med; }
    if (++this.calib.n >= 3 && Math.abs(med) < 0.5) {
      if (!this.calib.done) { this.calib.done = true; clearTimeout(this.watch); this.holder.visible = true; this.world.photoReady(true); this.set('on', 'On'); }
    }
  }
  // credits the data providers require on screen (Google logo and copyright lines)
  attributions() { const out = []; try { this.tiles?.getAttributions(out); } catch (e) { /* none yet */ } if (CITY_ON.value || NL.nlOn.value) out.push({ type: 'string', value: 'Street lights: OpenFreeMap © OpenMapTiles, © OpenStreetMap contributors · NASA Black Marble' }); return out; }
}
export { photoMaterial };   // (tests)
