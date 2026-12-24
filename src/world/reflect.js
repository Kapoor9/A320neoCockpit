// Wet-ground reflections (the GTA / Forza night-in-the-rain look): when the ground is wet, the things standing on it
// are rendered once more from a virtual camera mirrored in the ground plane (as three.js's Reflector and the planar
// reflections of racing games do) into a half-size HDR texture: your aircraft, the vehicles, the jet bridge, the
// floodlight masts and every runway, taxiway and approach light. The wet-ground shading (shade.js) looks that image
// up where it falls, blurred by the surface's roughness, rippled by the rain, strong at grazing angles (Fresnel) and
// in puddles: lights become long shimmering streaks on a wet runway, the aircraft stands on its own reflection.
// Only when wet, and on Medium and High quality.
import * as THREE from 'three';
import { U } from './shade.js';

export class WetReflections {
  constructor(world) {
    this.world = world; this.on = false;
    this.rt = new THREE.WebGLRenderTarget(16, 16, { type: THREE.HalfFloatType, depthBuffer: true, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    this.cam = new THREE.PerspectiveCamera(); this.cam.layers.set(1);
    U.reflTex.value = this.rt.texture;
    this.dummy = new THREE.DataTexture(new Uint8Array(4), 1, 1); this.dummy.needsUpdate = true;   // bound while drawing into the real one (no feedback loop)
    this._p = new THREE.Vector3(); this._t = new THREE.Vector3(); this._d = new THREE.Vector3(); this._u = new THREE.Vector3();
    this.bias = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
  }
  // what gets mirrored: put them (and everything inside them) on layer 1 as well
  tag() {
    const now = performance.now(); if (now - (this._t0 || -1e9) < 2000) return; this._t0 = now;   // every 2 s: models load late
    const W = this.world;
    for (const r of [W.own, W.gse, W.trafGroup, W.bridge, W.lights, W.floodMasts]) r?.traverse((o) => o.layers.enable(1));
    W.cabin?.traverse((o) => o.layers.disable(1)); W.winFrame?.traverse((o) => o.layers.disable(1));
  }
  render(renderer, camera, quality) {
    const want = (U.pool.value > 0.01 || U.wet.value > 0.45) && quality !== 'low';
    U.reflOn.value = want ? 1 : 0; if (!want) return;
    this.tag();
    const W = renderer.domElement.width, H = renderer.domElement.height, s = quality === 'high' ? 0.5 : 0.35;
    if (this.rt.width !== Math.round(W * s)) this.rt.setSize(Math.round(W * s), Math.round(H * s));
    // the mirrored camera: position, look target and up reflected in the ground plane (y = 0)
    const c = this.cam, p = this._p.setFromMatrixPosition(camera.matrixWorld);
    if (p.y < 0.05) { U.reflOn.value = 0; return; }
    const q = camera.getWorldQuaternion(this._q || (this._q = new THREE.Quaternion())), d = this._d.set(0, 0, -1).applyQuaternion(q), t = this._t.copy(p).add(d);
    c.position.set(p.x, -p.y, p.z); c.up.set(0, 1, 0).applyQuaternion(q); c.up.y = -c.up.y;
    c.lookAt(t.x, -t.y, t.z);
    c.projectionMatrix.copy(camera.projectionMatrix); c.projectionMatrixInverse.copy(camera.projectionMatrixInverse); c.near = camera.near; c.far = camera.far;
    c.updateMatrixWorld(); c.matrixWorldInverse.copy(c.matrixWorld).invert();
    U.reflMat.value.copy(this.bias).multiply(c.projectionMatrix).multiply(c.matrixWorldInverse);
    // render the tagged things only (layer 1) onto a transparent background
    const scene = this.world.scene, bg = scene.background, fog = scene.fog, old = renderer.getRenderTarget(), oc = renderer.getClearAlpha(), ocol = renderer.getClearColor(new THREE.Color());
    scene.background = null; scene.fog = null; U.reflPass.value = 1; U.reflTex.value = this.dummy;
    renderer.setRenderTarget(this.rt); renderer.setClearColor(0x000000, 0); renderer.clear(true, true, false);
    const own = this.world.own, hid = own && own.visible && !this.world.ownShown; if (hid) own.visible = false;   // from the flight deck your own aircraft's reflection is never in view: hundreds of parts not drawn
    renderer.render(scene, c); if (hid) own.visible = true;
    renderer.setRenderTarget(old); renderer.setClearColor(ocol, oc); scene.background = bg; scene.fog = fog; U.reflPass.value = 0; U.reflTex.value = this.rt.texture;
  }
}
