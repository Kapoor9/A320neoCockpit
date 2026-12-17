// The city's streets at night, from OpenStreetMap: every road round the airport is drawn into a light map that the
// photo scenery reads at night (photo.js cityLights). From the air a city at night is its street lighting - long
// glowing lines of sodium-orange and LED-white lamps along every road, brightest on the main roads and motorways,
// melting into a warm glow over the built-up blocks between them - so this is drawn as such:
//   R: the street lights themselves (sharp lines, width by road class, a little bloom round them)
//   G: the glow of the built-up area (all roads, heavily blurred): lit windows, porches, car parks, signs
//   B: share of white LED lighting (newer main roads) vs orange sodium
// Downloaded once per airport from the Overpass API and kept in the browser's cache; until then (or offline) the
// city simply stays darker.
import * as THREE from 'three';
import { APT } from './airport.js';

export const CITY_SPAN = 36000, CITY_RES = 4096;   // 36 km square round the airport, ~8.8 m per pixel (one 64 MB texture)
export const CITY_MAP = { value: null };
const URL_API = 'https://overpass-api.de/api/interpreter';

const CLASS = {   // line width (m), brightness, LED share
  motorway: [26, 1.0, 0.6], trunk: [22, 1.0, 0.5], primary: [18, 0.95, 0.35], secondary: [15, 0.85, 0.3], tertiary: [12, 0.75, 0.25],
  motorway_link: [12, 0.85, 0.6], trunk_link: [11, 0.85, 0.5], primary_link: [10, 0.8, 0.35], secondary_link: [9, 0.75, 0.3],
  residential: [8, 0.55, 0.15], unclassified: [8, 0.5, 0.1], living_street: [6, 0.45, 0.2],
};

async function fetchRoads(lat, lon) {
  const key = `${URL_API}?city-roads-v1-${APT}`;
  const big = 0.17, small = 0.11, k = Math.cos((lat * Math.PI) / 180);   // degrees: ~18 km / ~12 km half-width
  const bb = (d) => `${(lat - d).toFixed(4)},${(lon - d / k).toFixed(4)},${(lat + d).toFixed(4)},${(lon + d / k).toFixed(4)}`;
  const q = `[out:json][timeout:90];(way["highway"~"^(motorway|trunk|primary|secondary|tertiary|motorway_link|trunk_link|primary_link|secondary_link)$"](${bb(big)});way["highway"~"^(residential|unclassified|living_street)$"](${bb(small)}););out geom qt;`;
  let cache = null; try { cache = await caches.open('a320-city'); const hit = await cache.match(key); if (hit) return hit.json(); } catch { /* no cache storage */ }
  const r = await fetch(URL_API, { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
  if (!r.ok) throw new Error('overpass ' + r.status);
  const txt = await r.text();
  try { await cache?.put(key, new Response(txt, { headers: { 'Content-Type': 'application/json' } })); } catch { /* ignore */ }
  return JSON.parse(txt);
}

export async function loadCityRoads(toEN, origin) {
  const data = await fetchRoads(origin.lat, origin.lon);
  const S = CITY_RES, half = CITY_SPAN / 2, px = S / CITY_SPAN;
  const X = (e) => (e + half) * px, Y = (n) => (half - n) * px;
  const layer = () => { const c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, S, S); g.lineCap = g.lineJoin = 'round'; return [c, g]; };
  const [cl, gl] = layer(), [cd, gd] = layer(), [cw, gw] = layer();
  const ways = (data.elements || []).filter((w) => w.type === 'way' && w.geometry && CLASS[w.tags?.highway]);
  // biggest roads last, so they draw over the small ones
  ways.sort((a, b) => CLASS[b.tags.highway][0] < CLASS[a.tags.highway][0] ? 1 : -1);
  for (const w of ways) {
    const [wid, br, led] = CLASS[w.tags.highway], pts = w.geometry.map((p) => toEN(p.lat, p.lon));
    const path = (g) => { g.beginPath(); pts.forEach(([e, n], i) => (i ? g.lineTo(X(e), Y(n)) : g.moveTo(X(e), Y(n)))); };
    const v = Math.round(255 * br);
    gl.strokeStyle = `rgb(${v},${v},${v})`; gl.lineWidth = Math.max(1, wid * px); path(gl); gl.stroke();
    gd.strokeStyle = `rgba(255,255,255,${0.35 * br})`; gd.lineWidth = Math.max(2, 70 * px); path(gd); gd.stroke();
    const lv = Math.round(255 * led); gw.strokeStyle = `rgb(${lv},${lv},${lv})`; gw.lineWidth = Math.max(1, wid * px * 1.4); path(gw); gw.stroke();
  }
  // bloom round the street lights, and the wide soft glow of the built-up area
  const blur = (src, r, gain = 1) => { const [c, g] = layer(); g.filter = `blur(${r}px)`; g.globalAlpha = gain; g.drawImage(src, 0, 0); return c; };
  const lines = blur(cl, 0.6), bloom = blur(cl, 2.2, 0.9), dens = blur(cd, 18);
  // pack the layers into one texture's channels with canvas compositing (no per-pixel loops: fast even on weak laptops)
  const tint = (src, col) => { const [c, g] = layer(); g.drawImage(src, 0, 0); g.globalCompositeOperation = 'multiply'; g.fillStyle = col; g.fillRect(0, 0, S, S); return c; };
  const out = document.createElement('canvas'); out.width = out.height = S; const o = out.getContext('2d');
  o.fillStyle = '#000'; o.fillRect(0, 0, S, S); o.globalCompositeOperation = 'lighter';
  o.drawImage(tint(lines, '#f00'), 0, 0); o.globalAlpha = 0.45; o.drawImage(tint(bloom, '#f00'), 0, 0); o.globalAlpha = 1;
  o.drawImage(tint(dens, '#0f0'), 0, 0); o.drawImage(tint(cw, '#00f'), 0, 0);
  const tex = new THREE.CanvasTexture(out); tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.magFilter = THREE.LinearFilter; tex.anisotropy = 8; tex.flipY = false;
  CITY_MAP.value = tex;
  return ways.length;
}
