// Photo scenery: Google Photorealistic 3D Tiles (streamed through Cesium ion) for everything outside the airport fence.
// The real airport buildings (terminals, tower, hangars) come from the photo too; only where our own runways,
// taxiways and aprons lie is the photo ground pressed flat just under them, so the pavement, paint and lights stay
// sharp and the taxi logic still matches what you see. The Scenery button switches it off.
// If the tiles cannot load (no internet, token refused), nothing changes: the hand-built scenery stays.
import * as THREE from 'three';
import { ORIGIN, RUNWAYS, NET, APRONS, STANDS } from './airport.js';
import { U } from './shade.js';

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
  get on() { return store.get('a320-photo', '1') === '1'; },
  set on(v) { store.set('a320-photo', v ? '1' : '0'); },
};

// where to press the photo ground flat: our pavement (runway strips, taxiways, aprons), a little wider
const SPAN = 12000, MS = 2048;
function flatMask() {
  const cv = document.createElement('canvas'); cv.width = cv.height = MS; const c = cv.getContext('2d');
  const X = (e) => ((e + SPAN / 2) / SPAN) * MS, Y = (n) => ((SPAN / 2 - n) / SPAN) * MS, S = MS / SPAN;
  c.fillStyle = '#000'; c.fillRect(0, 0, MS, MS); c.strokeStyle = c.fillStyle = '#fff'; c.lineCap = 'round'; c.lineJoin = 'round';
  const line = (pts, w) => { c.lineWidth = w * S; c.beginPath(); pts.forEach(([e, n], i) => (i ? c.lineTo(X(e), Y(n)) : c.moveTo(X(e), Y(n)))); c.stroke(); };
  for (const r of RUNWAYS) line([r.P(-80), r.P(r.len + 80)], r.w + 40);
  for (const e of NET.edges) if (e.kind !== 'runway') line(e.pts, e.kind === 'stand' ? 46 : 40);
  for (const poly of APRONS) { c.beginPath(); poly.forEach(([e, n], i) => (i ? c.lineTo(X(e), Y(n)) : c.moveTo(X(e), Y(n)))); c.closePath(); c.fill(); c.lineWidth = 20 * S; c.stroke(); }
  for (const s of STANDS) { c.beginPath(); c.arc(X(s.stop[0]), Y(s.stop[1]), 40 * S, 0, Math.PI * 2); c.fill(); }   // photo aircraft parked at our gates
  const t = new THREE.CanvasTexture(cv); t.minFilter = THREE.LinearFilter; t.generateMipmaps = false; t.flipY = false; return t;
}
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
uniform vec3 camPos, fogCol;
uniform float fogDen, night, photoGain;
// ---- the city at night, on the real 3D photo city. From the air a real city at night is mostly dark, picked out by
// countless small, sharp points of light - street lamps along the roads (sodium orange and LED white), lit windows
// on the walls of taller buildings - not a wash of glow. So: lamps are tiny bright dots (each at least about a pixel
// across, so they stay visible far away and twinkle into a fine carpet), set on a jittered grid on paved ground; a
// lamp lights only a small patch of street round its foot; windows appear only on clearly vertical walls; grass,
// trees and water stay dark.
float h1(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
vec3 cityLights(vec3 base, vec3 wp){
  vec3 n = normalize(cross(dFdx(wp), dFdy(wp))); if (n.y < 0.0) n = -n;
  float lum = dot(base, vec3(0.3, 0.59, 0.11)), sat = max(base.r, max(base.g, base.b)) - min(base.r, min(base.g, base.b));
  float veg = smoothstep(0.015, 0.05, base.g - max(base.r, base.b) * 0.95);
  float water = smoothstep(0.03, 0.09, base.b - base.r) * (1.0 - smoothstep(0.35, 0.5, lum));
  float built = (1.0 - veg) * (1.0 - water);
  float pxm = length(fwidth(wp)) + 1e-3;                                    // metres per pixel here
  vec3 e = vec3(0.0);
  if (abs(n.y) < 0.22 && wp.y > 3.0) {   // a wall: windows, sharp, only some lit
    vec2 t = normalize(vec2(-n.z, n.x)); float u = dot(wp.xz, t), v = wp.y;
    float bay = 3.0, fl = 3.3;
    vec2 cell = vec2(floor(u / bay), floor(v / fl)), q = vec2(fract(u / bay), fract(v / fl));
    float on = step(0.72, h1(cell + floor(wp.xz * 0.004) * 13.7));
    float win = smoothstep(0.18, 0.24, q.x) * (1.0 - smoothstep(0.76, 0.82, q.x)) * smoothstep(0.3, 0.36, q.y) * (1.0 - smoothstep(0.78, 0.84, q.y));
    float k = h1(cell * 1.7 + 3.0);
    vec3 tint = k < 0.5 ? vec3(1.0, 0.68, 0.38) : k < 0.85 ? vec3(1.0, 0.88, 0.7) : vec3(0.75, 0.86, 1.0);
    float fine = 1.0 - smoothstep(0.35, 1.0, pxm / 1.2);                     // windows resolvable?
    e += tint * on * mix(0.012, win * 0.9, fine) * built;
  } else if (n.y > 0.85) {   // flat ground and roofs: street / car-park lamps as small sharp points, a little light round each
    float paved = built * (1.0 - smoothstep(0.1, 0.24, sat)) * (1.0 - smoothstep(0.55, 0.75, lum));
    vec2 g = wp.xz / 28.0, c = floor(g);
    vec2 lp = (c + 0.5 + (vec2(h1(c), h1(c + 5.0)) - 0.5) * 0.7) * 28.0;     // the lamp's foot
    float d = length(wp.xz - lp), has = step(0.35, h1(c + 2.0));
    vec3 lamp = h1(c + 8.0) < 0.65 ? vec3(1.0, 0.55, 0.18) : vec3(0.92, 0.95, 1.0);
    float r = max(0.5, pxm * 0.9), dot_ = (1.0 - smoothstep(r * 0.5, r, d)) * min(1.0, 0.25 / (r * r)) * 6.0;   // >= ~1 px, energy kept
    float pool = exp(-d * d / 60.0) * 0.12 * (1.0 - smoothstep(1.5, 6.0, pxm));                                  // lit street round the pole, near only
    e += lamp * paved * has * (dot_ + pool);
  }
  return e;
}`;
const FRAG_BODY = /* glsl */`
{ vec3 base = gl_FragColor.rgb;
  vec3 col = base * photoGain * mix(1.0, 0.045, night); col = mix(vec3(dot(col, vec3(0.3, 0.59, 0.11))), col, 1.12);
  if (night > 0.01) col += cityLights(base, vTW) * night;
  float d = distance(vTW, camPos), hk = exp(-max(vTW.y, 0.0) / 1400.0);
  float f = 0.85 * (1.0 - exp(-d * fogDen * 0.18 * (0.35 + 0.65 * hk)));   // light haze only: far scenery stays clearly visible (the photos carry their own)
  gl_FragColor.rgb = mix(col, fogCol, clamp(f, 0.0, 0.9)); }`;

const GAIN = { value: 0.92 };   // photos already hold their light; this undoes the brightening of the tone mapping
const matCache = new WeakMap();
function photoMaterial(src) {
  if (matCache.has(src)) return matCache.get(src);
  if (!MASK.value) MASK.value = flatMask();
  const m = new THREE.MeshBasicMaterial({ map: src.map || null, color: src.map ? 0xffffff : (src.color || 0x888888), vertexColors: !!src.vertexColors });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { flatMask: MASK, camPos: U.camPos, fogCol: U.fogCol, fogDen: U.fogDen, night: U.night, photoGain: GAIN });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + VERT_HEAD).replace('#include <project_vertex>', VERT_BODY);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + FRAG_HEAD).replace('#include <dithering_fragment>', '#include <dithering_fragment>\n' + FRAG_BODY);
  };
  m.customProgramCacheKey = () => 'a320-photo';
  matCache.set(src, m); return m;
}

export class PhotoScenery {
  constructor(world) {
    this.world = world; this.tiles = null; this.state = 'off'; this.msg = 'Off';
    this.holder = new THREE.Group(); this.holder.name = 'photo'; this.holder.visible = false; world.scene.add(this.holder);   // shown once lined up
    this.calib = { n: 0, last: -1e9, done: false }; this.loaded = 0; this.listeners = new Set();
    this.ray = new THREE.Raycaster(); this.ray.firstHitOnly = true;
    // ground points on the runways to measure the photo ground's height against ours (y = 0)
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
      this.lib = lib; this.tiles = tiles; this.frameAt(ORIGIN.lat, ORIGIN.lon, 0, 0, 0);
      tiles.addEventListener('load-model', ({ scene }) => {
        scene.traverse((c) => { if (c.material) { c.material = photoMaterial(c.material); c.castShadow = c.receiveShadow = false; } });
        if (++this.loaded === 1) this.set('loading', 'Streaming scenery…');
      });
      tiles.addEventListener('load-error', (e) => { this.errors = (this.errors || 0) + 1; if (this.errors === 6 && !this.loaded) this.fail('Tiles not loading (' + (e?.error?.message || 'network') + ')'); });
      tiles.addEventListener('load-root-tileset', () => this.setQuality(this.quality));
      tiles.setCamera(this.world.camera);
      this.holder.add(tiles.group); this.setQuality(quality);
      this.t0 = performance.now();
      // the token is checked on the first request: a refusal shows up as an error event or as nothing loading
      this.watch = setTimeout(() => { if (!this.loaded && this.tiles) this.fail('No scenery after 25 s — check the internet or the token'); }, 25000);
    } catch (e) { this.fail(String(e?.message || e)); }
  }
  // place the tiles so that the Earth at (lat, lon) lies under the frame point (e, n), turned by gamma (the flat
  // frame's north against true north there). Re-done every 15 km on long flights, so the curved Earth stays under
  // the aircraft (the flat frame alone would let it fall away below the horizon).
  frameAt(lat, lon, e, n, gamma) {
    const t = this.tiles, lib = this.lib; if (!t || !lib) return;
    const enu = new THREE.Matrix4(); lib.WGS84_ELLIPSOID.getEastNorthUpFrame(lat * THREE.MathUtils.DEG2RAD, lon * THREE.MathUtils.DEG2RAD, 180, enu);
    const m = new THREE.Matrix4().makeTranslation(e, 0, -n).multiply(new THREE.Matrix4().makeRotationY(gamma)).multiply(new THREE.Matrix4().makeRotationX(-Math.PI / 2)).multiply(enu.invert());
    t.group.matrixAutoUpdate = false; t.group.matrix.copy(m); m.decompose(t.group.position, t.group.quaternion, t.group.scale); t.group.matrixAutoUpdate = true; t.group.updateMatrixWorld(true);
    this.at = { lat, lon };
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
    this.scouts = [0, 90, 180, 270].map((y) => mk(y, -8));
    if (spec.down) this.scouts.push(mk(0, -90));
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
        const d = Math.min(9000, sp * 40); c.position.x += Math.sin(dir) * d; c.position.z -= Math.cos(dir) * d; yaw = dir;
      } else yaw += hdg;
      c.rotation.set(0, 0, 0); c.rotateY(-yaw); c.rotateX((u.pitch * Math.PI) / 180);
      c.updateMatrixWorld(true);
      t.setResolution(c, side, side);
    }
  }
  // each frame, after the world camera is placed
  update(viewW, viewH) {
    const t = this.tiles; if (!t) return;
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
    t.update();
    const now = performance.now();
    if (this.loaded && now - this.calib.last > (this.calib.done ? 15000 : 1500)) { this.calib.last = now; this.calibrate(); }
  }
  // measure where the photo ground is at the runways and shift it so it lines up with our ground (y = 0)
  calibrate() {
    const hs = [], down = new THREE.Vector3(0, -1, 0), o = new THREE.Vector3(), cam = U.camPos.value;
    this.holder.updateMatrixWorld(true);
    for (const [e, n] of this.probes) {
      if (Math.hypot(e - cam.x, -n - cam.z) > 4500) continue;
      this.ray.set(o.set(e, 2500, -n), down); this.ray.far = 6000;
      const hit = this.ray.intersectObject(this.tiles.group, true)[0];
      if (hit) hs.push(hit.point.y);
    }
    if (hs.length < 2) return;
    // the photo ground sits 0.3 m below our own runways, taxiways and aprons, so they never fight for the same depth
    // (that flickered: pavement, grass, pavement as you moved)
    hs.sort((a, b) => a - b); const med = hs[hs.length >> 1] + 0.3;
    if (Math.abs(med) > 0.05) this.holder.position.y -= med;
    if (++this.calib.n >= 3 && Math.abs(med) < 0.5) {
      if (!this.calib.done) { this.calib.done = true; clearTimeout(this.watch); this.holder.visible = true; this.world.photoReady(true); this.set('on', 'On'); }
    }
  }
  // credits the data providers require on screen (Google logo and copyright lines)
  attributions() { const out = []; try { this.tiles?.getAttributions(out); } catch (e) { /* none yet */ } return out; }
}
export { photoMaterial };   // (tests)
