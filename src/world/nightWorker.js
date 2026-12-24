// Off the main thread: fetches one map tile and paints it as night lighting (see nightLights.js).
//  roads: OpenStreetMap streets and land use (vector tiles from OpenFreeMap) -> R street lamps, G how built-up, B share of white LED lamps
//  glow:  NASA Black Marble (the Earth's real lights seen by the VIIRS satellite) as it comes, plus its mean brightness
let base = null;
const roadsUrl = async () => (base ??= fetch('https://tiles.openfreemap.org/planet').then((r) => r.json()).then((j) => j.tiles[0]).catch((e) => { base = null; throw e; }));
const GLOW = 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_Black_Marble/default/2016-01-01/GoogleMapsCompatible_Level8/';

// ---- a small reader for Mapbox vector tiles (protocol buffers)
function reader(b) {
  let p = 0; const v = () => { let r = 0, s = 1, x; do { x = b[p++]; r += (x & 127) * s; s *= 128; } while (x > 127); return r; };
  return { get p() { return p; }, set p(q) { p = q; }, v, skip(w) { if (w === 0) v(); else if (w === 1) p += 8; else if (w === 2) { const n = v(); p += n; } else p += 4; } };
}
const td = new TextDecoder();
export function layers(buf, want) {
  const b = new Uint8Array(buf), r = reader(b), out = {};
  while (r.p < b.length) {
    const t = r.v(); if (t >> 3 !== 3) { r.skip(t & 7); continue; } const end = r.v() + r.p, L = { extent: 4096, keys: [], vals: [], feats: [] };
    while (r.p < end) {
      const q = r.v(), f = q >> 3; if ((q & 7) !== 2) { const x = r.v(); if (f === 5) L.extent = x; continue; } const n = r.v(), a = r.p, z = a + n;
      if (f === 1) { L.name = td.decode(b.subarray(a, z)); if (!want.includes(L.name)) { r.p = end; break; } } else if (f === 2) L.feats.push([a, z]); else if (f === 3) L.keys.push(td.decode(b.subarray(a, z)));
      else if (f === 4) { const k = r.v(); if (k >> 3 === 1) { const m = r.v(); L.vals.push(td.decode(b.subarray(r.p, r.p + m))); } else L.vals.push((k & 7) === 0 ? r.v() : 0); }
      r.p = z;
    }
    r.p = end; if (want.includes(L.name)) out[L.name] = L;
  }
  const feature = (L, [a, z]) => {   // -> { cls, type, draw(path, k) }
    r.p = a; let type = 0, cls = '', tun = false, g = null;
    while (r.p < z) { const q = r.v(), f = q >> 3; if (f === 2) { const e = r.v() + r.p; while (r.p < e) { const k = L.keys[r.v()], v = L.vals[r.v()]; if (k === 'class') cls = v; else if (k === 'brunnel' && v === 'tunnel') tun = true; } } else if (f === 3) type = r.v(); else if (f === 4) { const e = r.v() + r.p; g = [r.p, e]; r.p = e; } else r.skip(q & 7); }
    return { cls, type, tun, draw(path, k) { if (!g) return; r.p = g[0]; let x = 0, y = 0; while (r.p < g[1]) { const c = r.v(), id = c & 7, n = c >> 3; if (id === 7) { path.closePath(); continue; } for (let i = 0; i < n; i++) { const dx = r.v(), dy = r.v(); x += dx % 2 ? -(dx + 1) / 2 : dx / 2; y += dy % 2 ? -(dy + 1) / 2 : dy / 2; if (id === 1) path.moveTo(x * k, y * k); else path.lineTo(x * k, y * k); } } } };
  };
  return { out, feature };
}

//            width m, brightness, LED share
const ROAD = { motorway: [26, 1, 0.6], trunk: [22, 1, 0.5], primary: [18, 0.95, 0.35], secondary: [15, 0.85, 0.3], tertiary: [12, 0.75, 0.25], minor: [8, 0.55, 0.15] };
const LAND = { commercial: 235, retail: 245, industrial: 215, railway: 170, residential: 150, suburb: 150, neighbourhood: 150, quarter: 160, hospital: 220, school: 130, university: 170, college: 150, kindergarten: 120, stadium: 240, bus_station: 220, military: 90, cemetery: 15, pitch: 60, playground: 60, zoo: 60 };
const cv = (S, bg) => { const c = new OffscreenCanvas(S, S), g = c.getContext('2d'); g.fillStyle = bg; g.fillRect(0, 0, S, S); g.lineCap = g.lineJoin = 'round'; return [c, g]; };
const gray = (v) => `rgb(${v},${v},${v})`;

export async function roads(z, x, y, S) {
  const u = (await roadsUrl()).replace('{z}', z).replace('{x}', x).replace('{y}', y), r = await fetch(u); if (!r.ok && r.status !== 404 && r.status !== 204) throw new Error('tile ' + r.status);
  const buf = r.ok ? await r.arrayBuffer() : new ArrayBuffer(0); return paint(buf, z, y, S);
}
export function paint(buf, z, y, S) {
  const { out, feature } = layers(buf, ['transportation', 'landuse', 'landcover', 'water', 'park']);
  const lat = Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + 0.5)) / 2 ** z))), mpp = (40075017 * Math.cos(lat)) / 2 ** z / S;   // metres per pixel
  const [cr, gr] = cv(S, '#000'), [cg, gg] = cv(S, gray(95)), [cb, gb] = cv(S, gray(60)); let n = 0;
  const fill = (L, col) => { if (!L) return; const k = S / L.extent; for (const q of L.feats) { const f = feature(L, q); if (f.type !== 3) continue; const v = col(f.cls); if (v == null) continue; const p = new Path2D(); f.draw(p, k); gg.fillStyle = gray(v); gg.fill(p, 'evenodd'); } };
  fill(out.landcover, (c) => (/wood|grass|wetland|ice|sand|farmland|rock/.test(c) ? 22 : null)); fill(out.landuse, (c) => LAND[c]); fill(out.park, () => 20); fill(out.water, () => 0);
  if (out.transportation) {
    const L = out.transportation, k = S / L.extent, by = {}; for (const q of L.feats) { const f = feature(L, q); if (f.type !== 2 || f.tun) continue; const c = f.cls.replace(/_construction$/, ''); if (!ROAD[c]) continue; f.draw((by[c] ??= new Path2D()), k); n++; }
    for (const c of ['minor', 'tertiary', 'secondary', 'primary', 'trunk', 'motorway']) { if (!by[c]) continue; const [w, br, led] = ROAD[c], px = w / mpp, W = Math.max(1, px), v = Math.round(255 * br * Math.min(1, 0.35 + 0.65 * Math.sqrt(px)));   // thinner than a pixel: dimmer, not thinner
      gr.strokeStyle = gray(v); gr.lineWidth = W; gr.stroke(by[c]); gb.strokeStyle = gray(Math.round(255 * led)); gb.lineWidth = W * 1.6 + 1; gb.stroke(by[c]); }
  }
  // the lamps' light spreads a little round every street
  const [co, o] = cv(S, '#000'), [ct, t] = cv(S, '#000'); const tint = (src, col) => { t.globalCompositeOperation = 'copy'; t.filter = 'none'; t.drawImage(src, 0, 0); t.globalCompositeOperation = 'multiply'; t.fillStyle = col; t.fillRect(0, 0, S, S); };
  o.globalCompositeOperation = 'lighter'; tint(cr, '#f00'); o.drawImage(ct, 0, 0); o.globalAlpha = 0.45; o.filter = 'blur(2px)'; o.drawImage(ct, 0, 0); o.filter = 'none'; o.globalAlpha = 1; tint(cg, '#0f0'); o.drawImage(ct, 0, 0); tint(cb, '#00f'); o.drawImage(ct, 0, 0);
  return { bmp: co.transferToImageBitmap(), n };
}
async function glow(z, x, y, S) {
  const r = await fetch(`${GLOW}${z}/${y}/${x}.png`); if (!r.ok) throw new Error('glow ' + r.status);
  const src = await createImageBitmap(await r.blob()), c = new OffscreenCanvas(S, S), g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, S, S); g.drawImage(src, 0, 0, S, S);
  const m = new OffscreenCanvas(16, 16), h = m.getContext('2d', { willReadFrequently: true }); h.drawImage(src, 0, 0, 16, 16); const d = h.getImageData(0, 0, 16, 16).data, mean = []; for (let i = 0; i < 256; i++) mean.push(d[i * 4]);
  return { bmp: c.transferToImageBitmap(), mean };
}
if (typeof WorkerGlobalScope !== 'undefined') onmessage = async (e) => {
  const { id, kind, z, x, y, S } = e.data;
  try { const r = kind === 'glow' ? await glow(z, x, y, S) : await roads(z, x, y, S); postMessage({ id, ...r }, [r.bmp]); } catch (err) { postMessage({ id, err: String(err?.message || err) }); }
};
