// Navigation display: ROSE LS / VOR / NAV, ARC and PLAN at 10 to 320 NM, with the flight plan, airports, beacons, wind, the
// ILS or VOR deviation, the ADF / VOR needles, and under it all either the terrain (TERR ON ND) or the weather radar.
//
//  * Terrain: real ground heights (AWS Terrain Tiles, "terrarium"), coloured against the aircraft's own height as the EGPWS
//    does: red more than 2000 ft above you, yellow, then green below you, black where it is far below; the sea is cyan.
//  * Weather radar: what the cloud map really holds. Rain rate decides the colour (green light, amber moderate, red strong),
//    magenta is turbulence within 40 NM (WX+T, TURB). GAIN and TILT work: tilted up you look over the rain, tilted down the
//    ground comes back. MAP mode paints the ground itself: sea black, land green, towns and hills amber.
//  * Both are painted by a sweep, a few degrees at a time, as the antenna goes round.
import { CLOUD } from '../world/clouds.js';
import { SPAN, VN } from '../world/cloudMap.js';
import { RUNWAYS, ORIGIN, onAirport } from '../world/airport.js';

const D2R = Math.PI / 180, NM = 1852, R_E = 6371000, FT = 3.28084;
const C = { w: '#f2f2f2', g: '#2ee86a', a: '#ff9a1e', c: '#22d3f2', m: '#ff4fd8', y: '#ffe23a', r: '#ff2a2a' };
const FONT = '"B612", "B612 Mono", sans-serif';
export const RANGES = [10, 20, 40, 80, 160, 320], MODES = ['LS', 'VOR', 'NAV', 'ARC', 'PLAN'];
const wrap = (a) => ((a % 360) + 360) % 360, dA = (a, b) => ((a - b + 540) % 360) - 180, clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// ------------------------------------------------------------------ ground heights, streamed and kept as metres
const tiles = new Map(); let busy = 0;
const TZ = (nm) => (nm <= 10 ? 10 : nm <= 20 ? 9 : nm <= 40 ? 8 : nm <= 80 ? 7 : nm <= 160 ? 6 : 5);
function tile(z, x, y) {
  const n = 2 ** z; x = ((x % n) + n) % n; if (y < 0 || y >= n) return null; const k = z * 1e10 + x * 1e5 + y; let t = tiles.get(k); if (t) { t.used = performance.now(); return t.h; }
  if (busy > 5) return null; busy++; t = { h: null, used: performance.now() }; tiles.set(k, t);
  (async () => {
    const r = await fetch(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`); if (!r.ok) throw new Error('terrain ' + r.status);
    const b = await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }), c = new OffscreenCanvas(256, 256), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(b, 0, 0);
    const d = g.getImageData(0, 0, 256, 256).data, h = new Int16Array(65536); for (let i = 0; i < 65536; i++) h[i] = d[i * 4] * 256 + d[i * 4 + 1] + d[i * 4 + 2] / 256 - 32768; t.h = h;
  })().catch(() => { setTimeout(() => tiles.delete(k), 20000); }).finally(() => { busy--; });
  if (tiles.size > 90) { let old = null; for (const [q, v] of tiles) if (v.h && (!old || v.used < old[1])) old = [q, v.used]; if (old) tiles.delete(old[0]); }
  return null;
}
// metres above the sea at a point; undefined while it is still loading
export function elevation(lat, lon, z) {
  const n = 2 ** z, sl = Math.sin(clamp(lat, -84, 84) * D2R), x = ((lon + 180) / 360) * n, y = (0.5 - Math.log((1 + sl) / (1 - sl)) / (4 * Math.PI)) * n, h = tile(z, Math.floor(x), Math.floor(y));
  return h ? h[(Math.floor((y % 1) * 256) << 8) + Math.floor(((x % 1) + 1) % 1 * 256)] : undefined;
}

// ------------------------------------------------------------------ rain, mm/h, over a point (E, N metres in the world's frame)
const hash = (i, j) => { const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return s - Math.floor(s); };
const noise = (x, y) => { const i = Math.floor(x), j = Math.floor(y), a = x - i, b = y - j, u = a * a * (3 - 2 * a), v = b * b * (3 - 2 * b); return (hash(i, j) * (1 - u) + hash(i + 1, j) * u) * (1 - v) + (hash(i, j + 1) * (1 - u) + hash(i + 1, j + 1) * u) * v; };
export function rainAt(world, e, n, dist = 0) {
  const W = world.weather, cl = world.clouds; if (!W || !cl?.map?.done) return [0, 0]; const cov = W.cur?.cov ?? 0.3, rate = W.rateNow || 0; if (cov < 0.05) return [0, 0];
  const w = (q) => ((q / SPAN) % 1 + 1) % 1, u = w(e + cl.wind.x), v = w(-n + cl.wind.y), i = (Math.floor(v * VN) * VN + Math.floor(u * VN)) * 4, px = cl.map.px;
  const near = px[i] / 255 * 3000, top = px[i + 1] / 255 * 3800, deck = px[i + 2] / 255;   // metres to the nearest cloud, how tall it is, the deck's slow waves
  const core = clamp((top - 1500) / 1700, 0, 1) * clamp(1 - near / 500, 0, 1);              // a tower overhead: its shower
  const far = dist < 25000 ? 1 : 1 + (smooth(0.36, 0.56, noise((e + 9e5) / 62000, (n + 7e5) / 62000)) - 1) * Math.min(1, (dist - 25000) / 30000);   // a rain area has an end somewhere
  // cells: a few kilometres of heavy rain inside tens of kilometres of light rain; near you the towers you can see decide
  const c1 = noise((e + 3e5) / 10500, (n - 2e5) / 10500), c2 = noise((e - 1e5) / 4200, (n + 4e5) / 4200), cell = smooth(0.42, 0.86, 0.68 * c1 + 0.32 * c2 + 0.22 * core * (dist < 25000 ? 1 : 0.4));
  let r = rate > 0 ? rate * (0.32 + 0.35 * deck + 3.4 * cell * cell) * far : 6 * core * core * clamp((cov - 0.38) / 0.3, 0, 1) * far;
  return [r, Math.max(core * 0.4, cell) * clamp(0.25 + r / 12, 0, 1)];
}
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// ------------------------------------------------------------------ one display's under-layer, painted by its sweep
const N = 256, TB = {};
// the pixels of the picture in order of their bearing from the aircraft, so a wedge is one short run of them
function table(arc, cx, cy, R) {
  if (TB[arc]) return TB[arc]; const L = [];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const dx = x + 0.5 - cx, dy = cy - y - 0.5; if (Math.hypot(dx, dy) <= R && (!arc || y > 30)) L.push([Math.atan2(dx, dy) / D2R, x, y]); }
  L.sort((a, b) => a[0] - b[0]); return (TB[arc] = { n: L.length, b: Float32Array.from(L, (l) => l[0]), x: Uint8Array.from(L, (l) => l[1]), y: Uint8Array.from(L, (l) => l[2]) });
}
export class NdLayer {
  constructor(side) { this.side = side; this.cv = document.createElement('canvas'); this.cv.width = this.cv.height = N; this.g = this.cv.getContext('2d'); this.im = this.g.createImageData(N, N); this.az = 0; this.dir = 1; this.key = ''; this.b = -89; }
  // cfg: { mode, range, terr, wx }; paints the next wedge; true if something was drawn
  sweep(cfg, st, dt) {
    const kind = cfg.terr ? 'terr' : cfg.wx ? 'wx' : null, arc = cfg.mode === 'ARC', key = [kind, cfg.range, arc, cfg.mode === 'PLAN', cfg.wx && cfg.wx.mode].join();
    if (key !== this.key) { this.key = key; this.im.data.fill(0); this.g.clearRect(0, 0, N, N); this.az = 0; this.b = -89; this.dir = 1; }
    if (!kind || cfg.mode === 'PLAN' || !st.world?.pose) { this.on = false; return false; } this.on = true; dt = Math.min(dt, 0.6);
    if (kind === 'terr') {   // opens from the middle to both sides
      const half = arc ? 64 : 180, a0 = this.az, a1 = Math.min(half, a0 + (half / 2.6) * dt); this.wedge(cfg, st, a0, a1); this.wedge(cfg, st, -a1, -a0); this.az = a1 >= half ? 0 : a1;
    } else {                 // the antenna swings from side to side
      const half = arc ? 64 : 90, b0 = clamp(this.b, -half, half), b1 = clamp(b0 + this.dir * 45 * dt, -half, half); this.wedge(cfg, st, Math.min(b0, b1), Math.max(b0, b1)); this.b = b1; if (Math.abs(b1) >= half) this.dir = b1 > 0 ? -1 : 1;
    }
    this.g.putImageData(this.im, 0, 0); return true;
  }
  wedge(cfg, st, b0, b1) {
    const { nav, own, world } = st, d = this.im.data, arc = cfg.mode === 'ARC', cx = N / 2, cy = arc ? N * 0.832 : N / 2, RP = arc ? N * 0.6445 : N * 0.3516, rng = cfg.range * NM, mpp = rng / RP;   // same geometry as draw()
    const h0 = st.hdg * D2R, ch = Math.cos(h0), sh = Math.sin(h0), clat = Math.cos(nav.lat * D2R), alt = st.alt, z = TZ(cfg.range), kM = 1 / (R_E * D2R), pose = world.pose, wx = cfg.wx, g0 = (st.hdgFrame ?? st.hdg) * D2R, cg = Math.cos(g0), sg = Math.sin(g0);
    const T = table(arc, cx, cy, RP); let lo = 0, hi = T.n; while (lo < hi) { const m = (lo + hi) >> 1; if (T.b[m] < b0 - 0.3) lo = m + 1; else hi = m; }
    for (let i = lo; i < T.n && T.b[i] <= b1 + 0.3; i++) {
      const x = T.x[i], y = T.y[i], dx = x + 0.5 - cx, dy = cy - y - 0.5, q = Math.hypot(dx, dy);
      const o = (y * N + x) * 4, D = q * mpp; let col = null;
      const lat = nav.lat + (dy * ch - dx * sh) * mpp * kM, lon = nav.lon + ((dy * sh + dx * ch) * mpp * kM) / clat;
      if (!wx || cfg.terr) {   // ---- terrain against our height
        const e = elevation(lat, lon, z); if (e === undefined) { col = [70, 20, 60, 0]; } else if (e <= 0) col = (x + y) & 1 ? [0, 120, 150] : null;
        else { const f = e * FT - alt + (st.gear ? 250 : 500), k = (x + y * 2) % 4;   // reference: 500 ft below you, 250 with the gear down
          col = f > 2000 ? [230, 20, 20] : f > 1000 ? [225, 200, 20] : f > 0 ? (k < 2 ? [210, 185, 20] : null) : f > -500 && e * FT > 60 ? (k < 2 ? [30, 200, 60] : null) : f > -1500 && e * FT > 60 ? (k === 0 ? [30, 170, 50] : null) : null; }
      } else {
        const tilt = wx.tilt, beam = alt / FT + D * Math.tan(tilt * D2R) - D * D / (2 * 8.5e6), wid = D * 0.03;   // where the 3.5 degree beam is at that distance (curved Earth)
        const el = elevation(lat, lon, z), gnd = el === undefined ? 0 : Math.max(0, el);
        const E = pose.e + (dy * sg + dx * cg) * mpp, Nn = pose.n + (dy * cg - dx * sg) * mpp;
        if (wx.mode === 3) {   // MAP: the ground itself; sea reflects away, towns and slopes come back strong
          if (el !== undefined && el > 0) { const e2 = elevation(lat + 0.012, lon + 0.012, z) ?? el, s = Math.abs(e2 - el) / 60 + 0.45 * noise(E / 2500, Nn / 2500) + (st.town?.(lat, lon) || 0); col = s > 0.85 ? [235, 140, 20] : [30, 190, 60]; }
        } else {
          const topM = CLOUD.base + 2600, ov = clamp((topM - (beam - wid)) / 700, 0, 1); let [r, tb] = rainAt(world, E, Nn, D); r *= ov * wx.gain;
          if (wx.mode !== 2) col = r > 11.5 ? [230, 20, 20] : r > 5.5 ? [235, 170, 20] : r > 1.2 ? [25, 200, 60] : null;
          if (wx.mode && D < 40 * NM && tb * ov > 0.6) col = [225, 60, 220];
          // the beam touches the ground: clutter, unless the ground clutter suppression takes it out
          if (!wx.gcs && !col && beam - wid < gnd && el > 0 && noise(E / 900, Nn / 900) > 0.45) col = [25, 170, 55];
        }
      }
      if (col) { d[o] = col[0]; d[o + 1] = col[1]; d[o + 2] = col[2]; d[o + 3] = col[3] ?? 235; } else d[o + 3] = 0;
    }
  }
}

// ------------------------------------------------------------------ beacons, loaded once
let NAVAIDS = null, asked = false;
export function loadNavaids() { if (!asked) { asked = true; fetch(new URL('../../vendor/geo/navaids.json', import.meta.url)).then((r) => r.json()).then((j) => { NAVAIDS = j; }).catch(() => { asked = false; }); } return NAVAIDS; }
const kLat = NM / (R_E * D2R);
function rel(la0, lo0, la, lo) { return [((((lo - lo0 + 540) % 360) - 180) * Math.cos((la0 + la) / 2 * D2R)) / kLat, (la - la0) / kLat]; }   // NM east, north
// the nearest VOR and NDB: what the radio management tunes by itself
let near = { t: -1e9 };
export function nearestAids(lat, lon) {
  const t = performance.now(); if (t - near.t < 4000) return near; const L = loadNavaids(); if (!L) return near; let v = [], n = [];
  for (const a of L) { if (Math.abs(a[2] - lat) > 2.5) continue; const [e, no] = rel(lat, lon, a[2], a[3]), d = Math.hypot(e, no); if (d > 130) continue; (a[1] < 2 ? v : n).push({ id: a[0], type: a[1], lat: a[2], lon: a[3], f: a[4], d, brg: wrap(Math.atan2(e, no) / D2R) }); }
  const by = (a, b) => a.d - b.d; v.sort(by); n.sort(by); return (near = { t, vor: v, ndb: n });
}

// ------------------------------------------------------------------ what this pilot's knobs ask for, and where the aircraft is
let HOME = null; onAirport(() => { HOME = null; });
export function ndSetup(sys, i) {   // i: 0 captain, 1 first officer
  const own = sys.ownRef, sim = own?.sim; if (!own) return null; const n = i + 1, E = 'EFIS' + n, v = (k) => sim.val(k), I = own.fm.info(), nav = own.nav, W = own.world, N1 = sys.nav || {}, F = sys.fcuS || {};
  if (!nav.airports && !nav._asked) { nav._asked = true; nav.loadAirports().catch(() => { nav._asked = false; }); }
  const near = nearestAids(nav.lat, nav.lon), opt = ['CSTR', 'WPT', 'VOR.D', 'NDB', 'ARPT'].find((k) => v(`${E}.${k}`)) || null;
  const T = sys.fms?.nav || {}, tuned = (a) => { if (!a) return null; const [e, n2] = rel(nav.lat, nav.lon, a.lat, a.lon); return { id: a.id, lat: a.lat, lon: a.lon, f: a.f, d: Math.hypot(e, n2), brg: wrap(Math.atan2(e, n2) / D2R) }; }, V1 = tuned(T.vor1) || near.vor?.[0], V2 = tuned(T.vor2) || near.vor?.[1], A1 = tuned(T.adf1) || near.ndb?.[0];   // tuned by hand on RAD NAV, or by itself
  const aid = (sel, k) => (sel === 0 ? { adf: false, ...((k ? V2 : V1) || {}) } : sel === 2 ? { adf: true, ...((k ? near.ndb?.[1] : A1) || {}) } : null);
  const alt = (N1.alt ?? 0) + (own.elev || 0), range = RANGES[v(E + '.ndRange') ?? 2], g = v('wxRadar.wxGain') ?? 0, sysOn = v('wxRadar.wxSys') !== 1 && sys.elec.ac1, auto = v('wxRadar.wxMulti') === 1;
  const tilt = auto ? clamp(-Math.atan(alt / FT / (Math.min(range, 60) * NM)) / D2R + 1.6, -12, 3) : ((v('wxRadar.wxTilt') ?? 0.5) - 0.5) * 30;
  const cfg = { mode: MODES[v(E + '.ndMode') ?? 3], range, opt, selHdg: F.hdgSel || F.prevHdg > sys.t ? F.hdg : null, vor: V1, vorCrs: V1 ? Math.round(V1.brg / 10) * 10 : null,
    needles: [aid(v(E + '.nav1'), 0), aid(v(E + '.nav2'), 1)], terr: !!v(`terr${i ? 1 : -1}.terrOnNd${i ? 1 : -1}`) && sys.elec.ac1 && v('gpws.gpws101') !== false && v('gpws.gpws228') !== false, wx: sysOn ? { mode: v('wxRadar.wxMode') ?? 0, tilt, gain: g < 0.03 ? 1 : 0.35 * Math.pow(9, g), manGain: g >= 0.03, gcs: v('wxRadar.wxGcs') === 1 } : null, chrono: sys.chrono?.[i] || null, sysMsg: sys.t - (sys.alignedT ?? -99) < 20 ? 'GPS PRIMARY' : null };
  if (cfg.terr) cfg.wx = null;
  HOME ??= RUNWAYS.flatMap((r) => [[r.a, r.hdg, r.le], [r.b, (r.hdg + 180) % 360, r.he]].map(([p, h, id]) => [ORIGIN.lat + p[1] / R_E / D2R, ORIGIN.lon + p[0] / (R_E * Math.cos(ORIGIN.lat * D2R)) / D2R, h, r.len, id]));
  const st = { nav, own, world: W, hdg: N1.trueHdg ?? 0, hdgFrame: I.hdg, trk: I.gs > 30 ? nav.trueHdg(I.track) : N1.trueHdg ?? 0, gs: I.gs, tas: I.tas, alt, gear: I.gear > 0.5, fma: N1.fma, ils: N1.fma?.ils, windKt: W.weather?.windKt ?? 0, windFrom: W.weather?.windFrom ?? 0, utc: Date.now(), homeRw: HOME,
    profileAt: (k) => { const w = nav.plan.wps, L = nav.leg; let d = 0; for (let q = k + 1; q < w.length; q++) d += Math.hypot(...rel(w[q - 1].lat, w[q - 1].lon, w[q].lat, w[q].lon)); const h = (nav.plan.dest.elev ?? 0) + d * 300; return h < 9900 && k >= w.length - 3 ? h : 0; }, tod: tod(own, alt) };
  return { cfg, st };
}
// the point on the plan where the descent path passes through the height you are at
function tod(own, alt) {
  const nav = own.nav, P = nav.plan; if (!P?.rw || alt < (P.dest.elev ?? 0) + 4500 || ['DES', 'OP DES', 'G/S', 'LAND'].includes(own.ap.vert)) return null;
  const togo = nav.remaining(), path = own.ap.profile(nav); if (!path || path.alt < alt) return null; let lo = 0, hi = togo; const at = (d) => own.ap.profile({ plan: P, remaining: () => d }).alt; for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if (at(m) < alt) lo = m; else hi = m; }
  let left = hi; const w = P.wps; for (let i = w.length - 1; i > 0; i--) { const [e, n] = rel(w[i].lat, w[i].lon, w[i - 1].lat, w[i - 1].lon), d = Math.hypot(e, n) * NM; if (left <= d || i <= nav.leg) { const A = i <= nav.leg ? { lat: nav.lat, lon: nav.lon } : w[i - 1], [e2, n2] = rel(w[i].lat, w[i].lon, A.lat, A.lon), dd = Math.hypot(e2, n2) * NM || 1, f = Math.min(1, left / dd); return { lat: w[i].lat + (A.lat - w[i].lat) * f, lon: w[i].lon + (A.lon - w[i].lon) * f }; } left -= d; }
  return null;
}

// ------------------------------------------------------------------ the picture (512 units)
export function drawNd(cv, c, st, cfg, layer) {
  const txt = (s, x, y, col, px, al = 'center') => { c.fillStyle = col; c.font = `600 ${px}px ${FONT}`; c.textAlign = al; c.textBaseline = 'middle'; c.fillText(s, x, y); };
  const line = (...p) => { c.beginPath(); for (let i = 0; i < p.length; i += 2) i ? c.lineTo(p[i], p[i + 1]) : c.moveTo(p[0], p[1]); c.stroke(); };
  const nav = st.nav, mode = cfg.mode, arc = mode === 'ARC', plan = mode === 'PLAN', P = nav?.plan, w = P?.wps, leg = nav ? Math.min(nav.leg, (w?.length || 1) - 1) : 0;
  const ox = 256, oy = arc ? 426 : 256, R = arc ? 330 : 180, H = plan ? 0 : st.hdg, ppn = R / cfg.range;   // R: the outer ring is the range
  const o = plan ? (w ? w[leg] : { lat: nav.lat, lon: nav.lon }) : { lat: nav.lat, lon: nav.lon }, ch = Math.cos(H * D2R), sh = Math.sin(H * D2R);
  const at = (la, lo) => { const [e, n] = rel(o.lat, o.lon, la, lo); return [ox + (e * ch - n * sh) * ppn, oy - (e * sh + n * ch) * ppn]; };
  const pol = (hd, r) => { const a = (hd - H - 90) * D2R; return [ox + Math.cos(a) * r, oy + Math.sin(a) * r]; };
  // ---- terrain or weather underneath
  if (layer?.on) { c.imageSmoothingEnabled = false; c.save(); c.beginPath(); c.arc(ox, oy, R, 0, 7); c.clip(); c.drawImage(layer.cv, 0, 0, 512, 512); c.restore(); c.imageSmoothingEnabled = true; }
  // ---- compass
  c.save(); c.beginPath(); c.rect(0, arc ? 62 : 0, 512, arc ? 424 : 512); c.clip(); c.strokeStyle = C.w; c.lineCap = 'butt';
  const span = arc ? 52 : 180; c.lineWidth = 2; c.beginPath(); const a0 = (-span - 90) * D2R, a1 = (span - 90) * D2R; c.arc(ox, oy, R, a0, a1); c.stroke();
  const hd0 = Math.ceil((H - span) / 5) * 5; for (let h = hd0; h <= H + span - (arc ? 0 : 1); h += 5) { const out = !arc, [x0, y0] = pol(h, R), [x1, y1] = pol(h, R + (out ? 1 : 1) * (h % 10 ? 7 : 13)); c.lineWidth = 1.8; line(x0, y0, x1, y1);
    if (((h % 30) + 30) % 30 === 0 || (arc && h % 10 === 0)) { const [tx, ty] = pol(h, R + 25), big = ((h % 30) + 30) % 30 === 0; c.save(); c.translate(tx, ty); c.rotate((h - H) * D2R); const n = wrap(h) / 10; txt(plan ? ({ 0: 'N', 9: 'E', 18: 'S', 27: 'W' }[n] ?? '') : String(n), 0, 0, C.w, big ? 18 : 12); c.restore(); } }
  c.setLineDash([8, 8]); c.lineWidth = 1.4; for (const f of arc ? [0.25, 0.5, 0.75] : [0.5]) { c.beginPath(); c.arc(ox, oy, R * f, a0, a1); c.stroke(); } c.setLineDash([]);
  const lbl = (v) => (v % 1 ? v.toFixed(1) : String(v)); for (const f of arc ? [0.5, 0.75] : [0.5, 1]) for (const s of arc ? [-1, 1] : [-1]) { const [x, y] = arc ? pol(H + s * 47, R * f) : pol(H - 130, R * f); txt(lbl(cfg.range * f), x, y, C.c, 14); }
  // ---- everything on the map stays inside the ring
  c.save(); c.beginPath(); c.arc(ox, oy, R - 1, 0, 7); c.clip(); const inside = (x, y) => Math.hypot(x - ox, y - oy) < R + 20;
  if (mode === 'NAV' || arc || plan) {
    const opt = cfg.opt;
    if (opt === 'ARPT' && nav.airports) for (const a of nav.airports) { if (Math.abs(a.lat - o.lat) > cfg.range * kLat * 1.2) continue; const [x, y] = at(a.lat, a.lon); if (!inside(x, y) || (cfg.range > 80 && !a.rw.some((r) => r.len > 2700))) continue; c.strokeStyle = C.m; c.lineWidth = 1.6; for (let k = 0; k < 4; k++) { const q = k * Math.PI / 4; line(x - Math.cos(q) * 6, y - Math.sin(q) * 6, x + Math.cos(q) * 6, y + Math.sin(q) * 6); } txt(a.icao, x + 10, y - 9, C.m, 13, 'left'); }
    if (opt === 'VOR.D' || opt === 'NDB') { const L = loadNavaids(); let n = 0; if (L) for (const a of L) { if ((opt === 'NDB') !== (a[1] === 2) || Math.abs(a[2] - o.lat) > cfg.range * kLat * 1.2) continue; const [x, y] = at(a[2], a[3]); if (!inside(x, y) || n++ > 60) continue; c.strokeStyle = C.m; c.lineWidth = 1.6;
        if (a[1] === 2) { c.beginPath(); c.moveTo(x, y - 6); c.lineTo(x + 6, y + 5); c.lineTo(x - 6, y + 5); c.closePath(); c.stroke(); } else { if (a[1] === 1) { c.beginPath(); c.arc(x, y, 5, 0, 7); c.stroke(); } line(x - 9, y, x + 9, y); line(x, y - 9, x, y + 9); } txt(a[0], x + 10, y - 9, C.m, 13, 'left'); } }
    if (opt === 'WPT' && w) w.forEach((q, i) => { const [x, y] = at(q.lat, q.lon); if (i > leg + 3 && inside(x, y)) { c.strokeStyle = C.m; c.lineWidth = 1.6; line(x, y - 6, x + 5, y + 4, x - 5, y + 4, x, y - 6); } });
    // the runways of the field below you and of the destination, when close enough to see them
    if (cfg.range <= 20) { const fields = [...(st.homeRw || [])]; if (P?.dest?.rw?.length) for (const r of P.dest.rw) fields.push([r.lat, r.lon, r.crs, r.len, r.id]); c.strokeStyle = C.w; c.lineWidth = 1.6; const seen = new Set(); for (const [la, lo, crs, len, id] of fields) { const [x, y] = at(la, lo); if (!inside(x, y)) continue; const L = (len / NM) * ppn, a = (crs - H - 90) * D2R, ux = Math.cos(a), uy = Math.sin(a), nx = -uy * 2.6, ny = ux * 2.6, k = (Math.round((x + ux * L / 2) / 5) + ',' + Math.round((y + uy * L / 2) / 5)); if (!seen.has(k)) { seen.add(k); line(x + nx, y + ny, x + ux * L + nx, y + uy * L + ny); line(x - nx, y - ny, x + ux * L - nx, y + uy * L - ny); } if (cfg.range === 10) txt(id, x - ux * 13, y - uy * 13, C.w, 11); } }
    // ---- the flight plan: green, solid when NAV follows it, dashed when it does not; the active waypoint white
    if (w) {
      const nvOn = st.fma?.lat === 'NAV' || st.fma?.lat === 'LOC' || st.fma?.lat === 'LOC*'; c.strokeStyle = C.g; c.lineWidth = 2.6; if (!nvOn) c.setLineDash([12, 8]);
      const me = at(nav.lat, nav.lon), A = leg === 0 ? { lat: P.from[0], lon: P.from[1] } : w[leg - 1]; c.beginPath(); { const p = at(A.lat, A.lon); if (Math.hypot(p[0] - me[0], p[1] - me[1]) < 4000) c.moveTo(p[0], p[1]); else c.moveTo(me[0], me[1]); } for (let i = leg; i < w.length; i++) { const p = at(w[i].lat, w[i].lon); c.lineTo(p[0], p[1]); } c.stroke(); c.setLineDash([]);
      w.forEach((q, i) => { if (i < leg) return; const [x, y] = at(q.lat, q.lon); if (!inside(x, y)) return; const col = i === leg ? C.w : C.g; c.strokeStyle = col; c.lineWidth = 2;
        if (q.rwy) { const a = ((P.rw?.crs ?? 0) - H - 90) * D2R, L = Math.max(14, ((P.rw?.len ?? 3000) / NM) * ppn), nx = -Math.sin(a) * 4, ny = Math.cos(a) * 4; c.strokeStyle = C.w; line(x + nx, y + ny, x + Math.cos(a) * L + nx, y + Math.sin(a) * L + ny); line(x - nx, y - ny, x + Math.cos(a) * L - nx, y + Math.sin(a) * L - ny); txt(P.dest.icao + (P.rw?.id ?? ''), x + 12, y - 12, C.w, 14, 'left'); }
        else { c.beginPath(); c.moveTo(x, y - 7); c.lineTo(x + 7, y); c.lineTo(x, y + 7); c.lineTo(x - 7, y); c.closePath(); c.stroke(); txt(q.name, x + 11, y - 11, col, 14, 'left'); }
        if (opt === 'CSTR' && !q.rwy && !q.spot) { const h = nav && st.profileAt?.(i); if (h) txt((h > 18000 ? 'FL' + Math.round(h / 100) : '+' + Math.round(h / 100) * 100), x + 11, y + 5, C.m, 12, 'left'); } });
      // top of descent: where the managed descent would begin from this height
      const td = st.tod; if (td) { const [x, y] = at(td.lat, td.lon); if (inside(x, y)) { c.strokeStyle = C.w; c.lineWidth = 2; line(x - 12, y - 6, x, y - 6, x + 7, y + 5); line(x + 7, y + 5, x + 7, y - 1); line(x + 7, y + 5, x + 1, y + 4); } }
    }
    // own path in HDG mode: the selected heading line
    if (!plan && st.fma?.lat === 'HDG') { const [x, y] = pol(cfg.selHdg, R); c.strokeStyle = C.c; c.lineWidth = 1.4; c.setLineDash([4, 6]); line(ox, oy, x, y); c.setLineDash([]); }
  }
  c.restore();
  c.restore();
  // ---- ROSE LS and VOR: course arrow and deviation bar
  if (mode === 'LS' || mode === 'VOR') {
    const I = mode === 'LS' ? st.ils : null, V = cfg.vor, crs = mode === 'LS' ? nav?.ils?.crs : cfg.vorCrs, col = mode === 'LS' ? C.m : C.c, dev = mode === 'LS' ? I && clamp(-I.locDots, -2.3, 2.3) : V ? clamp(-devOf(V.brg, crs) / 5, -2.3, 2.3) : null;
    if (crs != null) { c.save(); c.translate(ox, oy); c.rotate((crs - H) * D2R); c.strokeStyle = col; c.fillStyle = col; c.lineWidth = 3.4; line(0, -R + 6, 0, -R + 62); line(0, R - 6, 0, R - 62); c.beginPath(); c.moveTo(0, -R + 2); c.lineTo(-9, -R + 20); c.lineTo(9, -R + 20); c.closePath(); c.fill(); line(-16, -R + 44, 16, -R + 44);
      c.strokeStyle = C.w; c.lineWidth = 1.6; for (const k of [-2, -1, 1, 2]) { c.beginPath(); c.arc(k * 42, 0, 4, 0, 7); c.stroke(); } if (dev != null) { c.strokeStyle = col; c.lineWidth = 3.4; line(dev * 42, -R + 72, dev * 42, R - 72); } c.restore(); }
    if (mode === 'LS') { txt('ILS1', 498, 20, C.w, 15, 'right'); if (nav?.ils) { txt('CRS ' + String(Math.round(nav.ils.crs)).padStart(3, '0') + '°', 498, 40, C.m, 15, 'right'); txt((nav.ils.apt ? nav.ils.apt.slice(1) : 'I') + nav.ils.id, 498, 60, C.m, 15, 'right'); }
      if (I) { c.strokeStyle = C.w; c.lineWidth = 1.6; for (const k of [-2, -1, 1, 2]) { c.beginPath(); c.arc(488, 256 + k * 38, 4, 0, 7); c.stroke(); } c.strokeStyle = C.y; c.lineWidth = 3; line(478, 256, 498, 256); const y = 256 + clamp(I.gsDots, -2.3, 2.3) * 38;   // above the path: the diamond is below
         c.fillStyle = C.m; c.beginPath(); c.moveTo(488, y - 8); c.lineTo(495, y); c.lineTo(488, y + 8); c.lineTo(481, y); c.closePath(); c.fill(); } }
    else { txt('VOR1', 498, 20, C.w, 15, 'right'); if (V) { txt((V.f / 1000).toFixed(2), 498, 40, C.c, 15, 'right'); txt('CRS ' + String(Math.round(crs)).padStart(3, '0') + '°', 498, 60, C.c, 15, 'right'); txt(V.id, 498, 80, C.w, 15, 'right'); } }
  } else if (w) {   // ---- top right: the active waypoint, its course, distance and time
    const q = w[leg], [e, n] = rel(nav.lat, nav.lon, q.lat, q.lon), d = Math.hypot(e, n), eta = st.gs > 60 ? new Date(st.utc + (d / st.gs) * 3600e3) : null;
    txt(q.rwy ? P.dest.icao + P.rw.id : q.name, 442, 20, C.w, 16, 'right'); txt(String(Math.round(wrap(Math.atan2(e, n) / D2R))).padStart(3, '0') + '°', 500, 20, C.g, 16, 'right'); txt(d < 20 ? d.toFixed(1) : String(Math.round(d)), 472, 40, C.g, 16, 'right'); txt('NM', 500, 40, C.c, 13, 'right');
    if (eta) txt(String(eta.getUTCHours()).padStart(2, '0') + ':' + String(eta.getUTCMinutes()).padStart(2, '0'), 500, 60, C.g, 16, 'right');
    if (mode !== 'PLAN' && st.fma?.lnav && Math.abs(st.fma.lnav.xtk) > 185 && Math.abs(st.fma.lnav.xtk) < 60 * NM) txt((Math.abs(st.fma.lnav.xtk) / NM).toFixed(1) + (st.fma.lnav.xtk > 0 ? 'R' : 'L'), ox + 34, oy + 20, C.g, 14, 'left');
  }
  // ---- needles: single line for receiver 1, double for receiver 2
  c.save(); c.beginPath(); c.rect(0, arc ? 62 : 0, 512, arc ? 424 : 512); c.clip();
  if (!plan) cfg.needles.forEach((q, i) => { if (!q || q.brg == null) return; const col = q.adf ? C.g : C.w; c.save(); c.translate(ox, oy); c.rotate((q.brg - H) * D2R); c.strokeStyle = col; c.lineWidth = 2; const a = R - 4, b = R - 54;
      if (i === 0) { line(0, -a, 0, -b); line(-7, -a + 16, 0, -a, 7, -a + 16); line(0, a, 0, b); } else { line(-4, -a + 12, -4, -b); line(4, -a + 12, 4, -b); line(-9, -a + 14, 0, -a, 9, -a + 14); line(-4, a, -4, b); line(4, a, 4, b); line(-4, b, 4, b); } c.restore(); });
  c.restore();
  // ---- aircraft, lubber line, selected heading, track
  const sym = (x, y, r) => { c.save(); c.translate(x, y); c.rotate(r); c.strokeStyle = C.y; c.lineWidth = 4; line(0, -20, 0, 20); line(-22, -3, 22, -3); line(-9, 15, 9, 15); c.restore(); };
  if (plan) { const p = at(nav.lat, nav.lon); if (Math.hypot(p[0] - ox, p[1] - oy) < R) sym(p[0], p[1], st.hdg * D2R); }
  else { sym(ox, oy, 0); c.fillStyle = C.y; c.fillRect(ox - 2, oy - R - 14, 4, 26);
    if (cfg.selHdg != null) { const d = clamp(dA(cfg.selHdg, H), -span, span); if (Math.abs(dA(cfg.selHdg, H)) <= span) { const [x, y] = pol(H + d, R + 2); c.save(); c.translate(x, y); c.rotate(d * D2R); c.strokeStyle = C.c; c.lineWidth = 2.4; c.beginPath(); c.moveTo(0, 0); c.lineTo(-9, -14); c.lineTo(9, -14); c.closePath(); c.stroke(); c.restore(); } else if (arc) txt(String(Math.round(cfg.selHdg)).padStart(3, '0'), d < 0 ? 34 : 478, 118, C.c, 15); }
    if (st.gs > 30) { const [x, y] = pol(H + clamp(dA(st.trk, H), -span, span), R - 1); c.strokeStyle = C.g; c.lineWidth = 2; c.beginPath(); c.moveTo(x, y - 0); c.lineTo(x + 5, y + 8); c.lineTo(x, y + 16); c.lineTo(x - 5, y + 8); c.closePath(); c.stroke(); } }
  // ---- top left: speeds and wind
  txt('GS', 12, 20, C.w, 14, 'left'); txt(String(Math.round(st.gs)), 40, 20, C.g, 17, 'left'); txt('TAS', 84, 20, C.w, 14, 'left'); txt(st.tas > 60 ? String(Math.round(st.tas)) : '---', 120, 20, C.g, 17, 'left');
  if (st.windKt > 2 && st.tas > 100) { txt(`${String(Math.round(wrap(st.windFrom))).padStart(3, '0')}°/${Math.round(st.windKt)}`, 12, 41, C.g, 15, 'left'); c.save(); c.translate(28, 66); c.rotate((st.windFrom + 180 - (plan ? 0 : H)) * D2R); c.strokeStyle = C.g; c.lineWidth = 2.2; line(0, 13, 0, -13); line(-6, -5, 0, -13, 6, -5); c.restore(); } else txt('---°/---', 12, 41, C.g, 15, 'left');
  // ---- bottom: receivers, chrono, what the under-layer shows
  cfg.needles.forEach((q, i) => { if (!q) return; const x = i ? 498 : 14, al = i ? 'right' : 'left', col = q.adf ? C.g : C.w; txt((q.adf ? 'ADF' : 'VOR') + (i + 1), x, 452, col, 14, al); txt(q.id || '---', x, 470, col, 14, al); if (!q.adf && q.d != null) { txt(q.d.toFixed(1) + ' NM', x, 488, C.g, 14, al); } });
  if (cfg.chrono) { c.fillStyle = '#10151a'; c.fillRect(8, 404, 74, 24); c.strokeStyle = C.w; c.lineWidth = 1.2; c.strokeRect(8, 404, 74, 24); txt(cfg.chrono, 45, 417, C.g, 16); }
  if (layer?.on) { if (cfg.terr) txt('TERR', 498, 420, C.c, 15, 'right'); else { const t = cfg.wx.tilt; txt(`TILT ${t < 0 ? '-' : '+'}${Math.abs(t).toFixed(1)}`, 498, 402, C.c, 14, 'right'); txt(cfg.wx.manGain ? 'MAN GAIN' : ['WX', 'WX+T', 'TURB', 'MAP'][cfg.wx.mode], 498, 420, cfg.wx.manGain ? C.w : C.c, 14, 'right'); } }
  if (cfg.sysMsg) { c.strokeStyle = C.w; c.lineWidth = 1.4; c.strokeRect(166, 484, 180, 22); txt(cfg.sysMsg, 256, 496, C.g, 14); }
}
const devOf = (brg, crs) => { let d = dA(brg, crs); if (Math.abs(d) > 90) d = dA(180, d); return d; };   // the bar shows the course line, to or from
