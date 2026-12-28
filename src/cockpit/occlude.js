// What the cockpit hides, the world need not draw. The big solid parts of the flight deck (panels, glareshield, pedestal,
// overhead) cover more than half the picture; before the world is drawn they are laid into its depth buffer right at the
// front, so the card throws away every bit of ground, sky, cloud and aircraft behind them before shading it. The cockpit is
// then drawn over them as ever: the picture is the same, only cheaper.
import * as THREE from 'three';

export function makeOccluder(scene, camera, world) {
  const clip = new THREE.Matrix4(), M = new THREE.Matrix4(), group = new THREE.Group(); group.name = 'cockpit occluder'; let parts = null, rt = null; const key = new Float64Array(18); const solo = new THREE.Scene(), white = new THREE.Color(0, 0, 0);
  const mat = (color) => new THREE.ShaderMaterial({ uniforms: { m: { value: new THREE.Matrix4() } }, side: THREE.DoubleSide, colorWrite: color, depthTest: !color, depthWrite: !color, depthFunc: THREE.AlwaysDepth,
    vertexShader: 'uniform mat4 m; void main(){ gl_Position = m * vec4(position, 1.0); if (gl_Position.w > 0.0) gl_Position.z = -0.9999 * gl_Position.w; }', fragmentShader: 'void main(){ gl_FragColor = vec4(1.0); }' });
  const collect = () => { parts = []; const list = []; scene.updateMatrixWorld(true);
    scene.traverse((o) => { if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || !o.visible) return; const ms = Array.isArray(o.material) ? o.material : [o.material]; if (ms.some((m) => m.transparent || m.alphaTest > 0 || m.opacity < 1 || !m.colorWrite || m.polygonOffset && false || /open-/.test(m.customProgramCacheKey?.() || '') || m.isShaderMaterial)) return;
      for (let p = o.parent; p; p = p.parent) if (!p.visible) return; if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere(); const R = o.geometry.boundingSphere.radius * o.matrixWorld.getMaxScaleOnAxis(); const tris = (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3; if (R < 0.22 || tris > 9000) return;   // big and simple only: a helper that is work itself helps nobody
      list.push([R * R / (400 + tris), tris, o]); });
    list.sort((a, b) => b[0] - a[0]); let sum = 0; for (const [, tris, o] of list) { if (parts.length >= 26 || sum + tris > 30000) continue; sum += tris;
      const mk = (c) => { const q = new THREE.Mesh(o.geometry, mat(c)); q.frustumCulled = false; q.matrixAutoUpdate = false; return q; }; const a = mk(false), b = mk(true); a.renderOrder = -1000; a.material.uniforms.m.value = b.material.uniforms.m.value; group.add(a); solo.add(b); parts.push([o, a.material.uniforms.m.value, a, b]); }
    world.scene.add(group); };
  return {
    get parts() { return parts?.length || 0; }, group,
    update(renderer, on) {   // -> the mask for the clouds (null: nothing hidden)
      if (!on) { group.visible = false; return null; } if (!parts) collect(); group.visible = true;
      // the mask for the clouds: again only when you look elsewhere (it is coarse, a hair's breadth does not show)
      const e = camera.matrixWorld.elements; let d = 0; for (let i = 0; i < 16; i++) d = Math.max(d, Math.abs(e[i] - key[i])); d = Math.max(d, Math.abs(camera.projectionMatrix.elements[0] - key[16]), Math.abs(camera.projectionMatrix.elements[5] - key[17])); const redo = d > 0.002 || !rt; if (redo) { for (let i = 0; i < 16; i++) key[i] = e[i]; key[16] = camera.projectionMatrix.elements[0]; key[17] = camera.projectionMatrix.elements[5]; }
      clip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); for (const [o, m, a, b] of parts) { a.visible = b.visible = o.visible; m.multiplyMatrices(clip, o.matrixWorld); }
      if (!redo) return rt.texture; if (!rt) rt = new THREE.WebGLRenderTarget(320, 240, { depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
      const old = renderer.getRenderTarget(), ac = renderer.autoClear, al = renderer.getClearAlpha(), c = renderer.getClearColor(new THREE.Color()); renderer.autoClear = true; renderer.setClearColor(white, 0); renderer.setRenderTarget(rt); renderer.render(solo, camera); renderer.setRenderTarget(old); renderer.autoClear = ac; renderer.setClearColor(c, al); return rt.texture; },
  };
}

// The same at a window seat: the cabin wall round the window hides a good part of the picture. Its real outline goes into the
// world's depth buffer first, and into a mask for the clouds, so nothing is worked out behind it.
export function makeWindowOccluder(world) {
  let parts = null, rt = null, was = null; const clip = new THREE.Matrix4(), solo = new THREE.Scene(), cam = new THREE.Camera(), group = new THREE.Group(); group.name = 'window occluder';
  const mat = (color) => new THREE.ShaderMaterial({ uniforms: { m: { value: null } }, side: THREE.DoubleSide, colorWrite: color, depthTest: !color, depthWrite: !color, depthFunc: THREE.AlwaysDepth,
    vertexShader: 'uniform mat4 m; void main(){ gl_Position = m * vec4(position, 1.0); if (gl_Position.w > 0.0) gl_Position.z = -0.9999 * gl_Position.w; }', fragmentShader: 'void main(){ gl_FragColor = vec4(1.0); }' });
  const collect = () => { parts = world.winFrame.children.filter((o) => o.isMesh && /^cabin wall|^window bevel/.test(o.material?.name || '')).map((o) => { const m = new THREE.Matrix4(), mk = (c) => { const q = new THREE.Mesh(o.geometry, mat(c)); q.material.uniforms.m.value = m; q.frustumCulled = false; q.matrixAutoUpdate = false; return q; }, a = mk(false); a.renderOrder = -1000; group.add(a); solo.add(mk(true)); return [o, m]; }); world.scene.add(group); };
  return { group, get parts() { return parts?.length || 0; }, update(renderer) {
    if (!world.cabinView || !world.winFrame.visible) { group.visible = false; return null; } if (!parts) collect(); if (!parts.length) return null; group.visible = true;
    const c = world.nearCam; clip.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse); for (const [o, m] of parts) m.multiplyMatrices(clip, o.matrixWorld);
    const e = parts[0][1].elements; let d = 1; if (was) { d = 0; for (let i = 0; i < 16; i++) d = Math.max(d, Math.abs(e[i] - was[i])); } if (d < 0.004) return rt.texture; was = [...e];
    rt ??= new THREE.WebGLRenderTarget(320, 240, { depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    const old = renderer.getRenderTarget(), ac = renderer.autoClear, al = renderer.getClearAlpha(), k = renderer.getClearColor(new THREE.Color()); renderer.autoClear = true; renderer.setClearColor(0x000000, 0); renderer.setRenderTarget(rt); renderer.render(solo, cam); renderer.setRenderTarget(old); renderer.autoClear = ac; renderer.setClearColor(k, al); return rt.texture; } };
}
