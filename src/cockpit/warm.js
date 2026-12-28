// Everything the world can show is made ready for the graphics chip in the background, one small piece every few pictures.
// The shaders and pictures of a thing used to be prepared in the very picture that first showed it. On a Mac that can take a
// second: the whole outside of your aircraft when the replay opened, the terminal, signs and vehicles after touchdown.
const TEX = (t) => t?.isTexture && t.version > 0 && t.image && t.image.complete !== false && !t.isRenderTargetTexture && !t.isCubeTexture && !t.isData3DTexture && !t.isDataArrayTexture && !t.isCompressedArrayTexture && !t.isVideoTexture && !t.isDepthTexture && !t.isFramebufferTexture;

export class Warm {
  constructor({ renderer, world, target }) { Object.assign(this, { renderer, world, target }); this.seen = new Set(); this.q = []; this.t = []; this.at = -1e9; this.n = 0; this.made = 0; this.max = 0; }
  // what has not been prepared yet: your own aircraft first (the replay and the outside views show it at once)
  look() {
    const S = this.world.scene, photo = this.world.photo?.holder, add = (o) => {
      if (o === photo) return;
      if (o.material && (o.isMesh || o.isPoints || o.isLine || o.isSprite)) for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        const k = m.uuid + (o.isInstancedMesh ? 'i' : '') + (o.isSkinnedMesh ? 's' : '') + (o.instanceColor ? 'c' : ''); if (this.seen.has(k)) continue; this.seen.add(k); this.q.push(o);
        for (const v of [...Object.values(m), ...Object.values(m.uniforms || {}).map((u) => u?.value)]) if (TEX(v) && !this.seen.has(v.uuid)) { this.seen.add(v.uuid); this.t.push(v); }
      }
      for (const c of o.children) add(c);
    };
    if (this.world.own) add(this.world.own); add(S); this.q.reverse(); this.t.reverse();   // (taken from the end)
  }
  // once a picture; ok: there is time to spare
  step(now, ok) {
    if (!this.q.length && !this.t.length) { if (now - this.at > 30000) { this.at = now; this.look(); } return; }
    if (!ok || ++this.n % 4) return; const t0 = performance.now(), R = this.renderer;
    if (this.q.length && (this.n % 8 || !this.t.length)) {
      const o = this.q.pop(), kids = o.children, was = R.getRenderTarget(); if (!o.parent) return;
      o.children = []; R.setRenderTarget(this.target()); try { R.compile(o, this.world.camera, this.world.scene); } catch (e) { console.warn('warm', o.name, e); } finally { o.children = kids; R.setRenderTarget(was); }
    } else if (this.t.length) { const t = this.t.pop(); try { R.initTexture(t); } catch (e) { console.warn('warm picture', e); } }
    this.made++; this.max = Math.max(this.max, performance.now() - t0);
  }
}
