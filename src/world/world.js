// The world outside the cockpit: Delhi IGI and its surroundings, drawn with its own camera behind the cockpit.
// The cockpit stays at its own origin (so nothing inside it changes); this world is drawn from the cockpit camera's
// pose carried through the aircraft's position and heading, then the cockpit is drawn over it.
import * as THREE from 'three';
import { U } from './shade.js';
import { LIGHT_PX, buildAirfieldLights, LightSet } from './lights.js';
import { buildPavement } from './pavement.js';
import { buildSky, buildGround, buildRoads, buildBuildings, buildTrees, buildFence, buildSigns, buildParked } from './scenery.js';
import { airlinerGeometry, airlinerMaterial } from './models.js';
import { Traffic } from './traffic.js';
import { BUILDINGS, STANDS, OWN_STAND } from './airport.js';

// where the cockpit sits on the aircraft: the nose wheel is 2.7 m below and 3.2 m behind the cockpit origin
export const COCKPIT_FROM_NOSEGEAR = new THREE.Vector3(0, 2.7, -3.2);

export class World {
  constructor({ lite = false } = {}) {
    this.scene = new THREE.Scene(); this.scene.name = 'world';
    this.camera = new THREE.PerspectiveCamera(68, 1, 1.5, 40000); this.camera.matrixAutoUpdate = false;
    const st = STANDS.find((x) => x.id === OWN_STAND); this.pose = { e: st.stop[0], n: st.stop[1], hdg: st.hdg, pitch: 0 };
    this.sky = buildSky(); this.scene.add(this.sky);
    this.scene.add(buildGround(), buildRoads(), buildPavement(), buildFence(), buildSigns());
    this.scene.add(buildBuildings(), buildTrees());
    this.airliner = { geo: airlinerGeometry(), mat: airlinerMaterial() };
    this.parked = buildParked(this.airliner.geo, this.airliner.mat); this.scene.add(this.parked);
    this.lights = buildAirfieldLights(); this.scene.add(this.lights);
    this.traffic = new Traffic(this, this.parked);
    // obstacle lights: control tower and terminal roofs (steady red), tall Aerocity towers
    { const L = new LightSet(); const [te, tn] = BUILDINGS.tower.c; L.add(te, tn, BUILDINGS.tower.h + 11, 'red', 1.2, null, 0, 0, 0, 0, 2);
      for (const [e, n] of [[-1190, 30], [-690, 30], [1940, -10], [2340, -10]]) L.add(e, n, 30, 'red', 0.8, null, 0, 0, 0, 0, 1);
      this.scene.add(L.build()); }
    this.hemiDirty = true;
    this.M = new THREE.Matrix4(); this._e = new THREE.Euler(); this._q = new THREE.Quaternion(); this._v = new THREE.Vector3(); this._Y = new THREE.Vector3(0, 1, 0);
  }
  // cockpit frame -> world, from the nose wheel position (E, N) and true heading
  cockpitToWorld(out = this.M) {
    const p = this.pose;
    this._q.setFromEuler(this._e.set(((p.pitch || 0) * Math.PI) / 180, (-p.hdg * Math.PI) / 180, 0, 'YXZ'));
    const off = this._v.copy(COCKPIT_FROM_NOSEGEAR).applyQuaternion(this._q);
    out.compose(new THREE.Vector3(p.e + off.x, off.y + (p.heave || 0), -p.n + off.z), this._q, new THREE.Vector3(1, 1, 1));
    return out;
  }
  // the sun as seen from inside the cockpit (for the cockpit's own sunlight and shadows)
  sunInCockpit(out = new THREE.Vector3()) { return out.copy(U.sunDir.value).applyAxisAngle(this._Y, (this.pose.hdg * Math.PI) / 180); }
  // moving things: other aircraft and cars (`ownNose`: your nose wheel position, so taxiing traffic keeps clear)
  step(dt, ownNose) { this.traffic.step(dt, ownNose || [this.pose.e, this.pose.n]); }
  setNight(on) {   // night: no sun, dark haze and sky light, every light on
    U.night.value = on ? 1 : 0;
    U.fogCol.value.setRGB(...(on ? [0.035, 0.04, 0.055] : [0.66, 0.69, 0.72])); U.skyCol.value.setRGB(...(on ? [0.03, 0.035, 0.05] : [0.40, 0.45, 0.52]));
    U.gndCol.value.setRGB(...(on ? [0.03, 0.025, 0.02] : [0.24, 0.22, 0.19]));
  }
  // before drawing a frame: carry the cockpit camera into the world
  frame(cockpitCam, t, viewportH) {
    const c = this.camera;
    if (c.fov !== cockpitCam.fov || c.aspect !== cockpitCam.aspect) { c.fov = cockpitCam.fov; c.aspect = cockpitCam.aspect; c.updateProjectionMatrix(); }
    cockpitCam.updateMatrixWorld();
    if (this.debugView) {   // a free camera for checking the scenery: { e, n, y, yaw (deg true), pitch (deg) }
      const d = this.debugView; c.matrix.compose(new THREE.Vector3(d.e, d.y, -d.n), new THREE.Quaternion().setFromEuler(new THREE.Euler((d.pitch * Math.PI) / 180, (-d.yaw * Math.PI) / 180, 0, 'YXZ')), new THREE.Vector3(1, 1, 1));
    } else c.matrix.copy(this.cockpitToWorld()).multiply(cockpitCam.matrixWorld);
    c.updateMatrixWorld(true);
    c.matrixWorldInverse.copy(c.matrixWorld).invert();
    U.camPos.value.setFromMatrixPosition(c.matrixWorld); U.time.value = t;
    this.sky.position.copy(U.camPos.value); this.sky.updateMatrixWorld();
    LIGHT_PX.value = viewportH / (2 * Math.tan((c.fov * Math.PI) / 360));
  }
}
