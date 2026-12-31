// Your own paint on the aircraft: a picture you made on one of the two paint sheets (body or engines), chosen from your
// computer. It is kept in this browser only (IndexedDB) and never leaves it: nothing is uploaded, nobody else sees it.
// The see-through parts of a PNG keep the paint that was there, so a picture may be a finished sheet or only a layer.
const SHEET = { body: /Fuse-Main/, engine: /engine-leap1a/ };
const S = { root: null, tex: {}, house: {}, own: {} };   // tex: the textures in use; house: the paint in the file; own: true where yours is on
const box = (mode, f) => new Promise((res, rej) => {
  const rq = indexedDB.open('a320-paint', 1); rq.onupgradeneeded = () => rq.result.createObjectStore('f'); rq.onerror = () => rej(rq.error);
  rq.onsuccess = () => { const db = rq.result, t = db.transaction('f', mode), q = f(t.objectStore('f')); t.oncomplete = () => { db.close(); res(q.result); }; t.onerror = t.onabort = () => { db.close(); rej(t.error); }; };
});
const swap = (k, image) => { for (const t of S.tex[k] || []) { t.dispose(); t.image = image; t.needsUpdate = true; } };   // (dispose: the new picture may have another size)
const sheet = (k, over) => {   // the house paint, with yours over it
  const h = S.house[k], n = Math.min(8192, Math.max(h.width, over?.width || 0)), c = document.createElement('canvas'); c.width = c.height = n; const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(h, 0, 0, n, n); if (over) x.drawImage(over, 0, 0, n, n); return c;
};
async function show(k, blob) { const b = await createImageBitmap(blob); try { swap(k, sheet(k, b)); S.own[k] = true; } finally { b.close(); } }

export const paint = {
  listen: new Set(), has: (k) => !!S.own[k], ready: () => !!S.root,
  async attach(root) {   // the model has just been loaded
    const found = { body: new Set(), engine: new Set() }; root.traverse((o) => { const t = o.material?.uniforms?.map?.value; if (t) for (const k in SHEET) if (SHEET[k].test(t.name)) found[k].add(t); });
    for (const k in SHEET) { S.tex[k] = [...found[k]]; S.house[k] = S.tex[k][0]?.image; } S.root = root;
    for (const k in SHEET) try { const b = S.house[k] && await box('readonly', (f) => f.get(k)); if (b) await show(k, b); } catch (e) { console.warn('paint', k, e); }
    for (const f of this.listen) f();
  },
  async load(k, file) {   // returns what went wrong, in words, or nothing
    let b; try { b = await createImageBitmap(file); } catch (e) { return 'That file is not a picture the browser can read. Save it as PNG or JPG.'; }
    const w = b.width, h = b.height; b.close(); if (Math.abs(w - h) > 0.01 * Math.max(w, h)) return `That picture is ${w} x ${h}. It has to be the whole square paint sheet: save the sheet, paint on it, and load that.`;
    if (S.root) await show(k, file);
    try { await box('readwrite', (f) => f.put(file, k)); } catch (e) { console.warn('paint', e); for (const f of this.listen) f(); return 'Your paint is on, but this browser would not keep it: load it again next time.'; }
    for (const f of this.listen) f(); return '';
  },
  async clear() { for (const k in SHEET) { if (S.own[k]) swap(k, S.house[k]); S.own[k] = false; } for (const f of this.listen) f(); await box('readwrite', (f) => f.clear()); },
  save(k) { if (!S.house[k]) return false; sheet(k).toBlob((b) => { const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = `a320neo-${k}-sheet.png`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000); }, 'image/png'); return true; },
};
