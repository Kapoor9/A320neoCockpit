// Looking into the flight deck from outside. The cockpit is its own scene, so when the free camera is near your aircraft
// it is drawn once more from out there, into a texture, exactly where it sits behind the windows; the glass of the
// aircraft model (ownModel.js, kind 7) then shows that texture under its reflections. Only the part of the screen the
// windows cover is drawn, only within 70 m, and only while the windows face the camera: nothing is spent otherwise.
import * as THREE from 'three';
import { DECK_GLASS } from '../world/ownModel.js';

const NEAR = 42, FAR = 70;   // m: the real view in, fading to the plain tinted glass
const FIT = new THREE.Matrix4().makeTranslation(0, 3.81, -3.48);   // cockpit frame -> aircraft model, from the corners of all three windows (within 2 cm)
const BOX = []; for (const x of [-1.65, 1.65]) for (const y of [4.55, 5.27]) for (const z of [-3.8, -1.8]) BOX.push(new THREE.Vector3(x, y, z));
export function makeSeeThrough(scene, world) {
  const cam = new THREE.PerspectiveCamera(60, 1, 0.3, 120); cam.matrixAutoUpdate = false;
  const inv = new THREE.Matrix4(), mvp = new THREE.Matrix4(), v = new THREE.Vector4(), p = new THREE.Vector3(), size = new THREE.Vector2(), cc = new THREE.Color();
  let rt = null, panes = null, small = null;
  return (renderer, target) => {
    DECK_GLASS.on.value = 0;
    if (scene.visible || world.cabinView || !world.ownModel || !world.ownShown) return;
    const wc = world.camera; inv.copy(world.own.matrixWorld).invert(); p.setFromMatrixPosition(wc.matrixWorld).applyMatrix4(inv);
    const d = Math.hypot(p.x, p.y - 4.9, p.z + 2.8), k = Math.min(1, Math.max(0, (FAR - d) / (FAR - NEAR)));
    if (k <= 0 || p.z > 1.5) return;   // too far, or behind the windows
    let W = size.x, H = size.y; if (target) { W = target.width; H = target.height; } else { renderer.getDrawingBufferSize(size); W = size.x; H = size.y; }
    // the windows' rectangle on the screen
    mvp.multiplyMatrices(wc.projectionMatrix, wc.matrixWorldInverse).multiply(world.own.matrixWorld);
    let x0 = 1, x1 = -1, y0 = 1, y1 = -1, all = false;
    for (const b of BOX) { v.set(b.x, b.y, b.z, 1).applyMatrix4(mvp); if (v.w < 0.05) { all = true; break; } x0 = Math.min(x0, v.x / v.w); x1 = Math.max(x1, v.x / v.w); y0 = Math.min(y0, v.y / v.w); y1 = Math.max(y1, v.y / v.w); }
    if (all) { x0 = y0 = -1; x1 = y1 = 1; }
    x0 = Math.max(-1, x0); y0 = Math.max(-1, y0); x1 = Math.min(1, x1); y1 = Math.min(1, y1); if (x1 <= x0 || y1 <= y0 || (y1 - y0) * H < 8) return;
    if (!rt) rt = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples: 0 }); else if (rt.width !== W || rt.height !== H) rt.setSize(W, H);
    const X = Math.floor((x0 * 0.5 + 0.5) * W) - 2, Y = Math.floor((y0 * 0.5 + 0.5) * H) - 2;
    rt.scissorTest = true; rt.scissor.set(Math.max(0, X), Math.max(0, Y), Math.ceil((x1 - x0) * 0.5 * W) + 5, Math.ceil((y1 - y0) * 0.5 * H) + 5);
    // the outside camera, carried into the cockpit's frame, its window openings exactly behind the model's glass
    cam.matrix.multiplyMatrices(world.own.matrixWorld, FIT).invert().multiply(wc.matrixWorld); cam.matrixWorld.copy(cam.matrix); cam.matrixWorldInverse.copy(cam.matrix).invert(); cam.matrixWorldAutoUpdate = false;
    cam.fov = wc.fov; cam.aspect = wc.aspect; cam.near = Math.max(0.05, d - 3); cam.updateProjectionMatrix();
    // the cockpit's own window panes carry the pilots' reflections: not seen from out here
    if (!panes) { panes = []; scene.traverse((o) => { if (o.isMesh && (o.renderOrder === 10 && o.material.transparent || o.userData.rainPane) || o.name === 'wipers') panes.push(o); }); }   // (the wipers are drawn on the aircraft model)
    // nor the 1,300 smallest parts (switch caps, screws, legends): under a pixel or two from outside, and most of the cost
    if (!small) { small = []; scene.updateMatrixWorld(true); scene.traverse((o) => { if (!o.isMesh || o.isInstancedMesh) return; if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere(); const R = o.geometry.boundingSphere.radius * o.matrixWorld.getMaxScaleOnAxis(); if (R < 0.03) small.push([R, o]); }); }
    const lim = Math.min(0.03, Math.max(0.014, d * 0.005)), off = []; for (const [R, o] of small) if (R < lim && o.visible) { o.visible = false; off.push(o); }
    const vis = panes.map((o) => o.visible); panes.forEach((o) => (o.visible = false)); scene.visible = true;
    const old = renderer.getRenderTarget(), ac = renderer.autoClear, a = renderer.getClearAlpha(); renderer.getClearColor(cc);
    renderer.setClearColor(0x000000, 0); renderer.autoClear = true; renderer.setRenderTarget(rt); renderer.render(scene, cam);
    renderer.setRenderTarget(old); renderer.autoClear = ac; renderer.setClearColor(cc, a);
    scene.visible = false; off.forEach((o) => (o.visible = true)); panes.forEach((o, i) => (o.visible = vis[i]));
    DECK_GLASS.on.value = k; DECK_GLASS.tex.value = rt.texture; DECK_GLASS.rt = rt; DECK_GLASS.res.value.set(W, H);
  };
}
