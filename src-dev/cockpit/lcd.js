// The instrument screens' drawing surfaces, and the cheap way of handing a drawing to the graphics card.
// A page canvas is copied (and turned over, and colour converted) on its way to a texture, which stalls the frame it
// happens in; an OffscreenCanvas gives its picture away as a bitmap, about three times cheaper. The canvases are
// kept and used again. The picture arrives upside down for a texture, so the texture is read from the bottom up.
import * as THREE from 'three';

const OFF = typeof OffscreenCanvas !== 'undefined' && !!OffscreenCanvas.prototype.transferToImageBitmap;
const free = new Map();   // size: canvases waiting to be drawn on
export function surface(w, h = w) {
  const l = free.get(w + 'x' + h); if (l?.length) { const cv = l.pop(), c = cv.getContext('2d'); c.reset ? c.reset() : (cv.width = w); return cv; }
  if (OFF) return new OffscreenCanvas(w, h); const cv = document.createElement('canvas'); cv.width = w; cv.height = h; return cv;
}
function picture(cv) {
  if (!OFF || !(cv instanceof OffscreenCanvas)) return cv;
  const b = cv.transferToImageBitmap(), k = cv.width + 'x' + cv.height; if (!free.has(k)) free.set(k, []); const l = free.get(k); if (l.length < 2) l.push(cv); return b;
}
export function screenTexture(cv) {
  const tx = new THREE.Texture(picture(cv)); tx.colorSpace = THREE.SRGBColorSpace; tx.anisotropy = 8; tx.userData.waiting = true;
  if (OFF) { tx.flipY = false; tx.repeat.y = -1; tx.offset.y = 1; }
  tx.onUpdate = () => { tx.userData.waiting = false; }; tx.needsUpdate = true; return tx;
}
export function setPicture(tx, cv) {
  const old = tx.image; tx.image = picture(cv); tx.userData.waiting = true; tx.needsUpdate = true; if (old !== tx.image) old?.close?.();
}
