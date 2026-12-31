// The world outside the cockpit: Delhi IGI and its surroundings, drawn with its own camera behind the cockpit.
// The cockpit stays at its own origin (so nothing inside it changes); this world is drawn from the cockpit camera's
// pose carried through the aircraft's position and heading, then the cockpit is drawn over it.
import * as THREE from 'three';
import { PhotoScenery } from './photo.js';
import { U } from './shade.js';
import { LIGHT_PX, buildAirfieldLights, LightSet } from './lights.js';
import { buildPavement } from './pavement.js';
import { buildSky, buildGround, buildRoads, buildBuildings, buildTrees, buildFence, buildSigns, buildParked } from './scenery.js';
import { airlinerGeometry, airlinerMaterial } from './models.js';
import { loadOwnModel, CABIN_CUT, FLEX } from './ownModel.js';
import { paint } from './paint.js';
import { Clouds } from './clouds.js';
import { OwnLights } from './ownLights.js';
import { buildCabin, buildWindowFrame, SEATS, WIN_C, FROST } from './cabin.js';
import { Traffic } from './traffic.js';
import { NightLights } from './nightLights.js';
import { Grass } from './grass.js';
import { BUILDINGS, STANDS, OWN_STAND, ORIGIN, APT } from './airport.js';
import { AF } from './airfieldMask.js';
import { buildGse } from './gse.js';
import { loadGse, placeGse, placeBridge, trafficMesh, GSE_U } from './gseModels.js';
import { GateBridges } from './terminals.js';
import { buildJetBridge } from './jetbridge.js';
import { Weather } from './weather.js';
import { buildFloods } from './floods.js';
import { ApronProps } from './apronProps.js';
import { Contrails } from './contrails.js';
import { WetReflections } from './reflect.js';
import { updateAtmosphere, sunFromTime, TZ, LIGHT, SUN_E } from './atmosphere.js';

// where the cockpit sits on the aircraft: the nose wheel is 2.7 m below and 3.2 m behind the cockpit origin
// Sun shadows: three orthographic depth maps along the sun: sharp near you (~5 cm per texel), medium (~0.4 m), and
// coarse out to a few km for terminals, hangars, the city and aircraft further off. Only shadow casters (layer 1)
// are drawn into them.
class SunShadows {
  constructor() { this.maps = []; this.n = 0; this.depthMat = new THREE.MeshDepthMaterial(); this.depthMat.side = THREE.DoubleSide; }
  setup(size0, size1) {
    for (const m of this.maps) { m.rt.dispose(); }
    this.maps = [[size0, 48], [size1, 420], [size1, 3200]].map(([size, R]) => {
      const rt = new THREE.WebGLRenderTarget(size, size, { depthTexture: new THREE.DepthTexture(size, size), samples: 0 });
      const cam = new THREE.OrthographicCamera(-R, R, R, -R, 10, 12000); cam.layers.set(1);
      return { rt, cam, R, size, last: null };
    });
    U.shMap0.value = this.maps[0].rt.depthTexture; U.shMap1.value = this.maps[1].rt.depthTexture; U.shMap2.value = this.maps[2].rt.depthTexture;
    U.shTex0.value = 1 / size0; U.shTex1.value = 1 / size1; U.shTex2.value = 1 / size1;
  }
  place(m, c) {   // the camera along the sun, its centre snapped to whole texels so shadows do not crawl
    const sd = U.sunDir.value, texel = (2 * m.R) / m.size;
    const z = sd.clone(), x = new THREE.Vector3(0, 1, 0).cross(z).normalize(), y = z.clone().cross(x);
    const a = Math.round(c.dot(x) / texel) * texel, b = Math.round(c.dot(y) / texel) * texel, d = c.dot(z);
    const cen = x.multiplyScalar(a).add(y.multiplyScalar(b)).add(z.multiplyScalar(d));
    m.cam.position.copy(cen).addScaledVector(sd, 6000); m.cam.lookAt(cen); m.cam.updateMatrixWorld(); m.cam.matrixWorldInverse.copy(m.cam.matrixWorld).invert();
  }
  update(renderer, scene, camPos, fwd, photo, outside) {
    const q = this.lastCam ??= new THREE.Vector3(), still = q.distanceToSquared(camPos) < 1e-4; q.copy(camPos);
    if (!this.maps.length || U.night.value > 0.5) { U.shOn.value = 0; return; }
    this.n++; const fly = camPos.y > 40;
    const prevT = renderer.getRenderTarget(), ov = scene.overrideMaterial;
    this.maps.forEach((m, i) => {
      const c = new THREE.Vector3(camPos.x + fwd.x * m.R * 0.55, 0, camPos.z + fwd.z * m.R * 0.55);
      // from high up nobody can see the fine shadows on the ground (the near map covers 48 m, the middle one 420 m)
      if (m.last && (i === 0 && camPos.y > 350 || i === 1 && camPos.y > 1400 || i === 2 && camPos.y > 1400 && m.last.distanceTo(c) < 600)) return;
      if (i === 0 && still && m.last && m.last.distanceTo(c) < 0.5 && this.n % 4) return;   // standing still: the shadows close by stand still too (a passing cart's every fourth frame)
      if (i && m.last && fly && this.n - m.at < (i === 1 ? 10 : 40) && m.last.distanceTo(c) < m.R * 0.5) return;   // in the air they are redrawn a few times a second, one at a time, not whenever you turn your head
      // rolling: by the way covered and the time gone, not so many pictures apart (every fourth picture was dearer than the others:
      // a steady stutter from touchdown to the gate)
      const now = performance.now(), D = m.last ? m.last.distanceTo(c) : 1e9, T = now - (m.t || 0);
      if (i === 1 && !fly && !outside && m.last && (D / T > 0.025 ? D < 90 && T < 260 : D < 30 && T < 120)) return;
      if (i === 1 && outside && !fly && m.last && D < 30 && this.n % 4) return;     // (from outside your own aircraft's shadow is in this one: it has to keep up)
      if (i === 2 && !fly && m.last && D < 450 && T < 4000) return;
      if (i === 2 && fly && m.last && D < 250 && this.n % 90) return;   // the far map: now and then
      if (i === 1 && fly && m.last && D < 30 && this.n % 4) return;     // the middle one: every few frames
      if (i === 2 && m.last && this.maps[1].at === this.n && D < 1200) return;   // never both in one picture
      m.last = c.clone(); m.at = this.n; m.t = performance.now(); this.place(m, c);
      renderer.setRenderTarget(m.rt); renderer.clear(); scene.overrideMaterial = this.depthMat; renderer.render(scene, m.cam); if (i) photo?.cast(renderer, scene, m.cam);
      [U.shMat0, U.shMat1, U.shMat2][i].value.multiplyMatrices(m.cam.projectionMatrix, m.cam.matrixWorldInverse);
    });
    scene.overrideMaterial = ov; renderer.setRenderTarget(prevT); U.shOn.value = 1;
  }
}

const _up = new THREE.Vector3(0, 1, 0);
export const COCKPIT_FROM_NOSEGEAR = new THREE.Vector3(0, 2.7, -3.2);

export class World {
  constructor({ lite = false } = {}) {
    this.scene = new THREE.Scene(); this.scene.name = 'world';
    this.camera = new THREE.PerspectiveCamera(68, 1, 1.5, 40000); this.camera.matrixAutoUpdate = false;
    const st = STANDS.find((x) => x.id === OWN_STAND); this.pose = { e: st.stop[0], n: st.stop[1], hdg: st.hdg, pitch: 0 };
    this.setTime(13);
    // the turnaround round your aircraft at its stand (gse.js), placed in the aircraft's frame at the stand
    // the turnaround round your aircraft (Blender models, gseModels.js); the old simple layout (gse.js) still gives the
    // contact-shadow map
    this.gse = new THREE.Group(); this.gse.name = 'ground handling'; this.gse.position.set(this.pose.e, 0, -this.pose.n); this.gse.rotation.y = (-this.pose.hdg * Math.PI) / 180; this.scene.add(this.gse);
    this.gseHome = { e: this.pose.e, n: this.pose.n };
    { const old = buildGse(); AF.aoTex.value = old.userData.ao; old.geometry.dispose(); }
    this.gse.updateMatrixWorld(); AF.aoInv.value.copy(this.gse.matrixWorld).invert();
    // apron traffic on the service road behind the stand: a group in the stand frame, vehicles sliding along x
    this.trafGroup = new THREE.Group(); this.trafGroup.position.copy(this.gse.position); this.trafGroup.rotation.y = this.gse.rotation.y; this.scene.add(this.trafGroup);
    this.apronTraffic = [];
    this.bridge = new THREE.Group(); this.bridge.userData.swing = () => {}; this.bridge.position.copy(this.gse.position); this.bridge.rotation.y = this.gse.rotation.y; this.scene.add(this.bridge); this.bridgeK = 0;
    loadGse().then((by) => {
      placeGse(this.gse, by); placeBridge(this.bridge, by);
      for (const [names, speed, lane, off] of [[['tug', 'cart1', 'cart2'], 6.5, 0, 0], [['van'], 8.5, 1, 50], [['tug', 'cart3'], 7, 1, 120]]) {
        const mesh = trafficMesh(by, names); this.trafGroup.add(mesh); this.apronTraffic.push({ mesh, speed, lane, off }); }
    }).catch((e) => console.warn('gse models', e));
    this.sky = buildSky(); this.scene.add(this.sky);
    this.clouds = new Clouds(this.scene);   // volumetric cumulus you can fly through
    this.nightLights = new NightLights();   // the lights of the Earth, wherever you fly (nightLights.js)
    this.weather = new Weather(this);   // clear / overcast / rain (weather.js)
    this.floodMasts = buildFloods(); this.scene.add(this.floodMasts);   // apron floodlight masts
    this.reflections = new WetReflections(this);
    this.props = new ApronProps(this);   // windsocks, the docking guidance board
    this.contrails = new Contrails(this.scene);   // traffic at cruise drawing contrails overhead
    this.ground = buildGround(); this.roads = buildRoads(); this.scene.add(this.ground, this.roads, (this.pavement = buildPavement()), (this.fence = buildFence()), (this.signs = buildSigns()));
    const bld = buildBuildings(); this.buildings = bld; this.city = bld.getObjectByName('city'); this.trees = buildTrees(); this.scene.add(bld, this.trees);
    this.airliner = { geo: airlinerGeometry(), mat: airlinerMaterial() };
    this.parked = buildParked(this); this.scene.add(this.parked); if (!BUILDINGS) { this.gateBridges = new GateBridges(this.parked.userData.types); bld.add(this.gateBridges.group); }
    this.lights = buildAirfieldLights(); this.scene.add(this.lights);
    this.traffic = new Traffic(this, this.parked);
    // your own aircraft, seen from outside (drone view); it always casts its shadow
    this.ownGear = { value: 1 }; this.own = new THREE.Group(); this.ownSimple = new THREE.Mesh(this.airliner.geo, airlinerMaterial(this.ownGear)); this.ownSimple.frustumCulled = false; this.ownSimple.layers.set(1); this.own.add(this.ownSimple); this.scene.add(this.own);
    this.ownShown = false;
    this.ownLights = new OwnLights(this); this.cabin = buildCabin(); this.cabinSeats = SEATS; this.own.add(this.cabin); this.winFrame = buildWindowFrame(); this.own.add(this.winFrame);
    // the window frame inches from your eye is drawn in a pass of its own (nearCam, layer 2): one camera spanning 1 cm to
    // 40 km left the depth buffer so coarse that the apron and the ground under it fought (whole aprons flashing dark)
    this.winFrame.traverse((o) => o.layers.set(2)); this.nearCam = new THREE.PerspectiveCamera(68, 1, 0.012, 30); this.nearCam.matrixAutoUpdate = false; this.nearCam.layers.set(2); this.extState = {};
    // what casts shadows: buildings, the terminal and tower, jet bridges, trees, aircraft (yours too, also from the cockpit)
    this.scene.traverse((o) => { if (o.isMesh && !/^(ground|sky)$/.test(o.name) && (o.isInstancedMesh || o.parent?.name === 'buildings' || o.parent?.parent?.name === 'buildings' || o === this.parked)) o.layers.enable(1); });
    for (const o of [this.parked, this.traffic.mesh]) o.layers.enable(1);
    this.shadows = new SunShadows(); this.quality = null;
    this.grass = new Grass(this.scene);
    // obstacle lights: control tower and terminal roofs (steady red), tall Aerocity towers
    if (BUILDINGS) { const L = new LightSet(); const [te, tn] = BUILDINGS.tower.c; L.add(te, tn, BUILDINGS.tower.h + 11, 'red', 1.2, null, 0, 0, 0, 0, 2);
      for (const [e, n] of [[-1190, 30], [-690, 30], [1940, -10], [2340, -10]]) L.add(e, n, 30, 'red', 0.8, null, 0, 0, 0, 0, 1);
      this.scene.add(L.build()); }
    else if (this.buildings.userData.tower) { const L = new LightSet(), [e, n, h] = this.buildings.userData.tower; L.add(e, n, h, 'red', 1.2, null, 0, 0, 0, 0, 2); this.scene.add((this.towerLight = L.build())); }
    this.photo = new PhotoScenery(this); this.photoOn = false;
    this.hemiDirty = true;
    this.M = new THREE.Matrix4(); this._e = new THREE.Euler(); this._q = new THREE.Quaternion(); this._v = new THREE.Vector3(); this._v2 = new THREE.Vector3(); this._Y = new THREE.Vector3(0, 1, 0);
  }
  // cockpit frame -> world, from the nose wheel position (E, N) and true heading
  cockpitToWorld(out = this.M) {
    const p = this.pose, k = p.shake || [0, 0, 0, 0, 0];
    this._q.setFromEuler(this._e.set((((p.pitch || 0) + k[3]) * Math.PI) / 180, (-p.hdg * Math.PI) / 180, (-((p.roll || 0) + k[4]) * Math.PI) / 180, 'YXZ'));
    const off = this._v.copy(COCKPIT_FROM_NOSEGEAR).add(this._v2.set(k[0], k[1], k[2])).applyQuaternion(this._q);
    out.compose(new THREE.Vector3(p.e + off.x, (p.h || 0) + off.y + (p.heave || 0), -p.n + off.z), this._q, new THREE.Vector3(1, 1, 1));
    return out;
  }
  // the sun as seen from inside the cockpit (for the cockpit's own sunlight and shadows)
  sunInCockpit(out = new THREE.Vector3()) {   // the world's sun turned into the aircraft's frame (heading, pitch and bank)
    const p = this.pose; this._qs = this._qs || new THREE.Quaternion(); this._es = this._es || new THREE.Euler();
    this._qs.setFromEuler(this._es.set(((p.pitch || 0) * Math.PI) / 180, (-p.hdg * Math.PI) / 180, (-(p.roll || 0) * Math.PI) / 180, 'YXZ')).invert();
    return out.copy(U.sunDir.value).applyQuaternion(this._qs);
  }
  // moving things: other aircraft and cars (`own`: your aircraft, so traffic keeps clear of you and off the runway you are using)
  step(dt, own) { const rp = dt.replay; if (rp) dt = dt.dt; this.traffic.replay = !!rp; this.parked.userData.fleet?.refresh(); this.traffic.step(dt, own || { p: [this.pose.e, this.pose.n], hdg: this.pose.hdg || 0, alt: 0, onGround: true }); this.gateBridges?.update(dt, this.traffic.sim); this.placeOwn(); }
  showOwn(on) {
    this.ownShown = on; this.own.traverse((o) => { if (o.isMesh) on ? o.layers.enable(0) : o.layers.disable(0); });
    if (on) this.loadOwn();
  }
  // the detailed A320neo (7 MB): starts loading in the background right after the cockpit is up (from the browser's
  // cache after the first visit), so it's ready before you step outside; the simple shape stands in only until then
  loadOwn() {
    if (this.ownLoading) return; this.ownLoading = true;
    loadOwnModel('./assets/models/a320neo.glb').then((m) => { this.ownModel = m; this.own.remove(this.ownSimple); this.own.add(m); this.placeOwn(); this.showOwn(!!this.ownShown); paint.attach(m); }).catch((e) => { console.warn('own model', e); this.ownLoading = false; });
  }
  // quality preset: shadow map sizes (none on Low) and the 3D grass
  setQuality(q) {
    if (q === this.quality) return; this.quality = q;
    if (q === 'low') { this.shadows.setup(1, 1); this.shadows.maps = []; U.shOn.value = 0; }
    else this.shadows.setup(q === 'high' ? 2048 : 1024, q === 'high' ? 2048 : 1024);
    this.grass?.setQuality(q); this.clouds.setQuality(q); this.photoReady(this.photoOn); this.photo.setQuality(q);
  }
  // photo scenery lined up (or gone): our own ground, roads, cars, buildings, trees and grass give way to the real ones
  photoReady(on) {
    this.photoOn = on;
    for (const o of [this.roads, this.buildings, this.trees, this.traffic?.cars?.mesh]) if (o) o.visible = !on || (o === this.buildings && !BUILDINGS);   // JFK, Changi: our terminals stay, the photo's melted ones are cut away
    AF.photoOn.value = on ? 1 : 0;   // our ground and grass stay inside the fence; the photo mesh's lumpy airfield ground is cut away
  }
  // before the frame is drawn: shadow maps for the current view
  renderShadows(renderer) { if (!this.quality) this.setQuality('high'); const e = this.camera.matrixWorld.elements; this.shadows.update(renderer, this.scene, U.camPos.value, new THREE.Vector3(-e[8], 0, -e[10]).normalize(), this.photo, !!this.debugView); }
  placeOwn() {
    const p = this.pose; this.ownGear.value = p.gear ?? 1; this.ownModel?.userData.setGear(this.ownGear.value); this.own.position.set(p.e, (p.h || 0) + (p.heave || 0), -p.n);
    this.own.rotation.set(((p.pitch || 0) * Math.PI) / 180, (-p.hdg * Math.PI) / 180, (-(p.roll || 0) * Math.PI) / 180, 'YXZ'); this.own.updateMatrixWorld();
    // the skin shader works in aircraft coordinates (wing bend, engine lip, wear, cabin window): its matrix must be this
    // frame's pose - set before the aircraft moved, it lagged by speed x frame time (a metre at approach speed), so in
    // flight the engine lip, streaks and wing bend slid about on the model every frame
    FLEX.inv.value.copy(this.own.matrixWorld).invert(); FLEX.up.value.setFromMatrixColumn(this.own.matrixWorld, 1).normalize();
  }
  // the time of day at the airport (local clock hours): the sun goes where it really is today, and the physical
  // atmosphere (atmosphere.js) gives the light, sky and haze for it - day, golden hour, dusk, blue hour, night
  setTime(h) { this.hours = ((h % 24) + 24) % 24; const a = this.sunAt || [ORIGIN.lat, ORIGIN.lon, 0]; U.sunDir.value.copy(sunFromTime(a[0], a[1], this.hours, this.zone(APT))); if (a[2]) U.sunDir.value.applyAxisAngle(_up, a[2]); }
  zone(k) { return TZ[k] ?? -5; }
  // the sun as it stands where you are (gamma: how far the map's north is turned from true north there); far from home it moves with you
  sunFrom(lat, lon, gamma = 0) { this.sunAt = [lat, lon, gamma]; this.setTime(this.hours); }
  // the turnaround, the jet bridge and the traffic behind it go to your gate at the airport you are at now
  moveHome() {
    const st = STANDS.find((x) => x.id === OWN_STAND); this.gseHome = { e: st.stop[0], n: st.stop[1] };
    for (const g of [this.gse, this.trafGroup, this.bridge]) { g.position.set(st.stop[0], 0, -st.stop[1]); g.rotation.y = (-st.hdg * Math.PI) / 180; g.updateMatrixWorld(true); } AF.aoInv.value.copy(this.gse.matrixWorld).invert();
  }
  // another gate than before (the controller gave it to you): ground crew, your jet bridge and the ones beside it move over
  newGate() {
    this.moveHome(); const G = this.gateBridges, at = G?.group.parent; if (!at) return; const N = new GateBridges(this.parked?.userData.types);
    N.group.traverse((m) => { if (m.isMesh) { const o = G.group.children.find((q) => q.isMesh); m.castShadow = !!o?.castShadow; m.receiveShadow = !!o?.receiveShadow; m.layers.enable(1); } }); at.add(N.group); at.remove(G.group); G.group.traverse((m) => m.geometry?.dispose?.()); this.gateBridges = N;
  }
  setNight(on) { this.setTime(on ? 22 : 13); }
  get nightNow() { return U.night.value; }
  // before drawing a frame: carry the cockpit camera into the world
  frame(cockpitCam, t, viewportH) {
    const c = this.camera;
    this.ownLights.update(this.extState, t); this.cabin.visible = false;   // window views: just the window you sit by and the view out
    { const v = this.cabinView, S = v && (SEATS[v.seat] || SEATS[0]); this.winFrame.visible = !!S; if (S) { const sd = Math.sign(S.pos[0]); this.winFrame.position.set(1.83 * sd, 4.22, S.win); this.winFrame.rotation.y = (-sd * Math.PI) / 2; this.winFrame.updateMatrix(); this.winFrame.updateMatrixWorld(); WIN_C.value.set(0, 0, -0.095).applyMatrix4(this.winFrame.matrixWorld); } }
    CABIN_CUT.on.value = this.cabinView ? 1 : 0; if (this.cabinView) { const S = SEATS[this.cabinView.seat] || SEATS[0]; CABIN_CUT.win.value = S.win; CABIN_CUT.side.value = Math.sign(S.pos[0]); }
    let near = this.cabinView ? 0.45 : this.carIn ? 0.9 : 1.5;
    if (this.debugView && (this.ownModel || this.debugView.near)) { const d = this.debugView, p = this._np ??= new THREE.Vector3(); p.set(d.e, d.y, -d.n).applyMatrix4(FLEX.inv.value); if (Math.abs(p.x) < 22 && p.y < 16 && p.z > -12 && p.z < 40) near = 0.3; if (d.near) near = d.near; }   // close to the aircraft: don't slice through its skin
     if (c.near !== near) { c.near = near; c.updateProjectionMatrix(); }   // the cabin wall is inches away
    const fv = (this.debugView && this.viewFov) || cockpitCam.fov; if (c.fov !== fv || c.aspect !== cockpitCam.aspect) { c.fov = fv; c.aspect = cockpitCam.aspect; c.updateProjectionMatrix(); }
    cockpitCam.updateMatrixWorld();
    if (this.cabinView) {   // a window seat in the cabin: { seat, yaw, pitch } relative to the aircraft
      // the head follows the drag with a little weight, and rides the aircraft: the same bumps, g and lag the
      // pilots feel (ownship.feel), a bit stronger back in the cabin, plus a slow sway
      const v = this.cabinView, S = SEATS[v.seat] || SEATS[0], dt = Math.min(0.1, Math.max(0, t - (this._ct ?? t))); this._ct = t;
      if (v._y === undefined || v._seat !== v.seat) { v._y = v.yaw; v._p = v.pitch; v._seat = v.seat; }
      const sd = -Math.sign(S.pos[0]); v.yaw = sd * Math.max(55, Math.min(140, sd * v.yaw)); v.pitch = Math.max(-40, Math.min(30, v.pitch));   // stay looking out of the window: past these you'd see round the edge of the cabin wall
      const a = 1 - Math.exp(-dt / 0.16); v._y += (v.yaw - v._y) * a; v._p += (v.pitch - v._p) * a;
      // the head stays at the window: thrust, braking and bumps come through as tilt and a few millimetres of movement
      // (the full head travel, up to ~19 cm, pushed the eye out of the window opening into the cabin wall)
      const cl = (x) => Math.max(-0.006, Math.min(0.006, x));
      const k = this.pose.shake || [0, 0, 0, 0, 0], g = 1.35, sw = [Math.sin(t * 0.29) * 0.06 + Math.sin(t * 0.71) * 0.03, Math.sin(t * 0.21 + 2) * 0.05];
      c.matrix.copy(this.own.matrixWorld).multiply(new THREE.Matrix4().compose(new THREE.Vector3(S.pos[0] + cl(k[0] * g), S.pos[1] + cl(k[1] * g), S.pos[2] + cl(k[2] * g)),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(((v._p + k[3] * g + sw[1]) * Math.PI) / 180, ((v._y + sw[0]) * Math.PI) / 180, (-k[4] * g * Math.PI) / 180, 'YXZ')), new THREE.Vector3(1, 1, 1)));
    } else if (this.debugView) {   // a free camera for checking the scenery: { e, n, y, yaw (deg true), pitch (deg) }
      const d = this.debugView; if (d.matrix) c.matrix.copy(d.matrix); else c.matrix.compose(new THREE.Vector3(d.e, d.y, -d.n), new THREE.Quaternion().setFromEuler(new THREE.Euler((d.pitch * Math.PI) / 180, (-d.yaw * Math.PI) / 180, 0, 'YXZ')), new THREE.Vector3(1, 1, 1));
    } else c.matrix.copy(this.cockpitToWorld()).multiply(cockpitCam.matrixWorld);
    c.updateMatrixWorld(true);
    c.matrixWorldInverse.copy(c.matrixWorld).invert();
    { const n = this.nearCam; if (n.fov !== c.fov || n.aspect !== c.aspect) { n.fov = c.fov; n.aspect = c.aspect; n.updateProjectionMatrix(); }
      n.matrix.copy(c.matrix); n.matrixWorld.copy(c.matrixWorld); n.matrixWorldInverse.copy(c.matrixWorldInverse); }
    if (this.cabinView) CABIN_CUT.inv.value.copy(this.own.matrixWorld).invert().multiply(c.matrixWorld);   // eye space -> aircraft, in double precision
    U.camPos.value.setFromMatrixPosition(c.matrixWorld); U.time.value = t;
    updateAtmosphere(U, U.sunDir.value, Math.max(0, U.camPos.value.y) / 1000); U.night.value = LIGHT.night; { const y = U.sunDir.value.y, k = Math.min(1, Math.max(0, (0.208 - y) / 0.243)); U.dusk.value = k * k * (3 - 2 * k); }
    this.props?.update(t); this.contrails?.update(this.weather?.mode === 'clear');
    if (this.apronTraffic) for (const v of this.apronTraffic) {   // drive the road behind the stand: 160 m, wrapping out of sight
      const L = 160, x = ((v.off + t * v.speed) % L) - L / 2, dir = v.lane ? -1 : 1;
      v.mesh.position.set(dir * x, 0, v.lane ? 46.5 : 43.0);   // the tail-of-stand road, just behind the parked tails
      v.mesh.rotation.y = dir > 0 ? -Math.PI / 2 : Math.PI / 2;   // face the way they drive (models point down -z)
      v.mesh.visible = Math.abs(x) < L / 2 - 6;
    }
    FROST.value = Math.max(0, Math.min(1, (U.camPos.value.y - 6500) / 3500));   // frost in the window above ~21,000 ft
    if (this.gse) { const p = this.pose, at = Math.hypot(p.e - this.gseHome.e, p.n - this.gseHome.n) < 2.5;
      this.gse.visible = at && !this.enginesRunning; GSE_U.beat.value = t * 1.15;
      const dtb = Math.min(0.1, Math.max(0, t - (this._bt ?? t))); this._bt = t;   // the bridge pulls back (~20 s) when you start up or move
      this.bridgeK += ((this.gse.visible ? 0 : 1) - this.bridgeK) * Math.min(1, dtb / 6); this.bridge.userData.swing(this.bridgeK); AF.aoK.value = this.gse.visible ? 1 : 0; }
    { const k = Math.max(0, U.sunDir.value.y), P = U.photoLight.value, R = 1 / (SUN_E * 0.62 + 0.55);   // the photos' baked light ~ a clear midday
      P.set((LIGHT.sun[0] * k + LIGHT.sky[0]) * R, (LIGHT.sun[1] * k + LIGHT.sky[1]) * R, (LIGHT.sun[2] * k + LIGHT.sky[2]) * R); }
    this.sky.position.copy(U.camPos.value); this.sky.updateMatrixWorld();
    { const dt = Math.min(0.1, Math.max(0, t - (this._clt ?? t))); this._clt = t; this.clouds.update(dt); }
    LIGHT_PX.value = viewportH / (2 * Math.tan((c.fov * Math.PI) / 360));
    this.photo.update(Math.round(viewportH * c.aspect), viewportH);
  }
}
