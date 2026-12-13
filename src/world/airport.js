// Delhi Indira Gandhi International (VIDP / DEL): the airport as data, shared by the 3D world, the traffic and ATC.
// Runway ends, lengths, widths and displaced thresholds are the published ones (OurAirports, public domain).
// Taxiways, stands, buildings and roads are laid out to resemble the real airport (four runways, Terminal 3 between
// 10/28 and 11L/29R, Terminal 1 to the east, NH-48 along the east side); they are not a survey.
// Units: metres. Planar frame: E (east), N (north) from the airport reference point 28.55563 N, 77.09519 E.
// In three.js: x = E, z = -N, y = up.
export const ORIGIN = { lat: 28.55563, lon: 77.09519 };
const KX = 111320 * Math.cos((ORIGIN.lat * Math.PI) / 180), KY = 110574;
export const toEN = (lat, lon) => [(lon - ORIGIN.lon) * KX, (lat - ORIGIN.lat) * KY];
export const FT = 0.3048;
// runway direction in use this session (the radio, ATC and the traffic all follow it): west = 29R/28 departures,
// 29L/27 arrivals; east = 11L/10 departures, 11R/09 arrivals
export const FLOW = Math.random() < 0.5 ? 'west' : 'east';
export const DEP = FLOW === 'west' ? ['29R', '28'] : ['11L', '10'], ARR = FLOW === 'west' ? ['29L', '27'] : ['11R', '09'];

// ------------------------------------------------------------------ runways (le = the lower designator end)
const RWY = [
  { id: '09/27', le: '09', he: '27', a: toEN(28.570499, 77.087997), b: toEN(28.569799, 77.116997), w: 148 * FT, dLe: 0, dHe: 499 * FT },
  { id: '10/28', le: '10', he: '28', a: toEN(28.5672, 77.084801), b: toEN(28.5585, 77.122498), w: 148 * FT, dLe: 0, dHe: 0 },
  { id: '11L/29R', le: '11L', he: '29R', a: toEN(28.550125, 77.068176), b: toEN(28.540747, 77.111877), w: 148 * FT, dLe: 0, dHe: 0 },
  { id: '11R/29L', le: '11R', he: '29L', a: toEN(28.547171, 77.065491), b: toEN(28.537729, 77.109528), w: 197 * FT, dLe: 2116 * FT, dHe: 2133 * FT },
];
for (const r of RWY) {
  const dx = r.b[0] - r.a[0], dy = r.b[1] - r.a[1]; r.len = Math.hypot(dx, dy); r.u = [dx / r.len, dy / r.len]; r.n = [-r.u[1], r.u[0]];   // n: left of le->he (north side)
  r.hdg = ((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360;   // true heading le -> he
  r.P = (s, d = 0) => [r.a[0] + r.u[0] * s + r.n[0] * d, r.a[1] + r.u[1] * s + r.n[1] * d];
  r.S = (p) => [(p[0] - r.a[0]) * r.u[0] + (p[1] - r.a[1]) * r.u[1], (p[0] - r.a[0]) * r.n[0] + (p[1] - r.a[1]) * r.n[1]];   // point -> (s, d)
}
export const RUNWAYS = RWY;
export const runway = (end) => RWY.find((r) => r.le === end || r.he === end);
// a runway end as a direction of use: where the take-off / landing starts, its threshold and the heading
export function runwayEnd(end) {
  const r = runway(end), fromLe = r.le === end;
  return { r, end, fromLe, sStart: fromLe ? 0 : r.len, sThr: fromLe ? r.dLe : r.len - r.dHe, sStop: fromLe ? r.len : 0, dir: fromLe ? 1 : -1, hdg: fromLe ? r.hdg : (r.hdg + 180) % 360 };
}
const R = Object.fromEntries(RWY.map((r) => [r.id, r]));
const r10 = R['10/28'], r11L = R['11L/29R'], r11R = R['11R/29L'], r09 = R['09/27'];

// ------------------------------------------------------------------ taxiways (named polylines; the network is built from their crossings)
const ALONG = (r, d, s0, s1, n = 2) => Array.from({ length: n }, (_, i) => r.P(s0 + ((s1 - s0) * i) / (n - 1), d));
const T3 = { c: [-938, 52], pierN: 430, pierE: [-1400, -480], laneN: 560, southLaneN: 250 };
const echoW = r10.P(0, -190), echoE = r10.P(r10.len, -190), bravoW = r11L.P(0, 200), bravoE = r11L.P(r11L.len, 200);
const TAXI = [
  // parallels
  { name: 'Echo', pts: ALONG(r10, -190, 0, r10.len) },
  { name: 'Bravo', pts: ALONG(r11L, 200, 0, r11L.len) },
  { name: 'Charlie', pts: ALONG(r11L, -190, 100, r11L.len - 260) },
  { name: 'Papa', pts: ALONG(r09, -150, 0, r09.len) },
  // links between the parallels and round Terminal 3
  { name: 'Delta', pts: [echoW, [-1650, 900], [-1650, -400], r11L.P(r11L.S([-1650, -400])[0] + 60, 200)] },
  { name: 'Kilo', pts: [r10.P(r10.S([-150, 1200])[0], -190), [-150, 700], [-150, -500], r11L.P(r11L.S([-150, -500])[0], 200)] },
  { name: 'Golf', pts: [r10.P(r10.S([700, 900])[0], -190), [700, 400], [760, -600], r11L.P(r11L.S([760, -600])[0], 200)] },
  { name: 'Mike', pts: [echoE, [2500, -300], bravoE] },
  // Terminal 3 apron taxilanes (north and south of the pier) and Terminal 1
  { name: 'Tango', pts: [[-1650, T3.laneN], [-150, T3.laneN]], apron: 'T3' },
  { name: 'Sierra', pts: [[-1650, T3.southLaneN], [-150, T3.southLaneN]], apron: 'T3' },
  { name: 'Juliet', pts: [[1850, 175], [2450, 175]], apron: 'T1' },
  { name: 'Juliet 1', pts: [[1850, 175], r10.P(r10.S([1850, 175])[0], -190)] },
  { name: 'Juliet 2', pts: [[2450, 175], r10.P(r10.S([2450, 175])[0], -190)] },
];
// connectors to runways (each with its holding point), runway crossings and rapid exits
const CONN = [];
const conn = (name, r, sR, park, sP = sR, dP, holdSide = null) => CONN.push({ name, runway: r.id, pts: [r.P(sR, 0), park.P(sP, dP)], hold: holdSide });
// Echo <-> 10/28 (south side)
[['Echo 1', 0], ['Echo 2', 950], ['Echo 3', 1900], ['Echo 4', 2850], ['Echo 5', r10.len]].forEach(([n, s]) => conn(n, r10, s, r10, s, -190));
// Bravo <-> 11L/29R (north side)
[['Bravo 1', 0], ['Bravo 2', 900], ['Bravo 3', 1800], ['Bravo 4', 2700], ['Bravo 5', 3600], ['Bravo 6', r11L.len]].forEach(([n, s]) => conn(n, r11L, s, r11L, s, 200));
// Charlie <-> 11R/29L: end connectors and angled rapid exits (westbound for 29L landings, eastbound for 11R)
const cS = (rw, s) => r11L.S(rw.P(s, 0))[0];
conn('Romeo 1', r11R, 0, r11L, cS(r11R, 0) + 40, -190);
conn('Romeo 6', r11R, r11R.len, r11L, cS(r11R, r11R.len) - 40, -190);
[['Romeo 2', 2350], ['Romeo 3', 1850], ['Romeo 4', 1350]].forEach(([n, s]) => conn(n, r11R, s, r11L, cS(r11R, s) - 230, -190));
[['Romeo 5', 2800], ['Romeo 7', 3200]].forEach(([n, s]) => conn(n, r11R, s, r11L, cS(r11R, s) + 230, -190));
// crossings of 11L/29R between Charlie and Bravo, and of 10/28 between Papa and Echo
[['X-ray 1', 1300], ['X-ray 2', 2400], ['X-ray 3', 3500]].forEach(([n, s]) => CONN.push({ name: n, runway: r11L.id, cross: true, pts: [r11L.P(s, -190), r11L.P(s, 200)] }));
[['Yankee 1', 600], ['Yankee 2', 1500]].forEach(([n, e]) => { const a = r09.P(r09.S([e, 1500])[0], -150), b = r10.P(r10.S([e, 600])[0], -190); CONN.push({ name: n, runway: r10.id, cross: true, pts: [a, b] }); });
// Papa <-> 09/27
[['Papa 1', 0], ['Papa 3', 1400], ['Papa 5', r09.len]].forEach(([n, s]) => conn(n, r09, s, r09, s, -150));
// rapid exits off 27 (westbound) and 09 (eastbound)
conn('Papa 2', r09, 1250, r09, 1000, -150); conn('Papa 4', r09, 1700, r09, 1950, -150);

// ------------------------------------------------------------------ stands
// Terminal 3: pier with contact stands on both faces (1-20 north, 30-49 south); Terminal 1: 50-58.
// A stand: where the nose wheel stops, the heading parked, and the taxilane point behind it for push-back.
const STANDS = [];
for (let i = 0; i < 20; i++) { const e = T3.pierE[0] + 30 + i * 46; STANDS.push({ id: String(i + 1), term: 'T3', stop: [e, T3.pierN + 18], hdg: 180, lane: 'Tango', laneAt: [e, T3.laneN], bridge: true }); }
for (let i = 0; i < 20; i++) { const e = T3.pierE[0] + 30 + i * 46; STANDS.push({ id: String(i + 30), term: 'T3', stop: [e, T3.pierN - 58], hdg: 0, lane: 'Sierra', laneAt: [e, T3.southLaneN], bridge: true }); }
for (let i = 0; i < 9; i++) { const e = 1890 + i * 62; STANDS.push({ id: String(i + 50), term: 'T1', stop: [e, 82], hdg: 180, lane: 'Juliet', laneAt: [e, 175], bridge: i % 3 !== 2 }); }
export { STANDS, T3 };
export const OWN_STAND = '12';

// ------------------------------------------------------------------ the network: nodes at every junction, edges between
function segX(p, q, r, s) {   // segment intersection -> [t, u] or null
  const d = (q[0] - p[0]) * (s[1] - r[1]) - (q[1] - p[1]) * (s[0] - r[0]); if (Math.abs(d) < 1e-9) return null;
  const t = ((r[0] - p[0]) * (s[1] - r[1]) - (r[1] - p[1]) * (s[0] - r[0])) / d, u = ((r[0] - p[0]) * (q[1] - p[1]) - (r[1] - p[1]) * (q[0] - p[0])) / d;
  return t >= -1e-6 && t <= 1 + 1e-6 && u >= -1e-6 && u <= 1 + 1e-6 ? [t, u] : null;
}
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
function buildNetwork() {
  // every line: taxiways, connectors, runway centrelines, stand lead-ins
  const lines = [...TAXI.map((t) => ({ kind: 'taxi', ...t })), ...CONN.map((c) => ({ kind: c.cross ? 'cross' : 'conn', ...c })),
    ...RWY.map((r) => ({ kind: 'runway', name: r.id, runway: r.id, pts: [r.a, r.b] })),
    ...STANDS.map((s) => ({ kind: 'stand', name: 'Stand ' + s.id, stand: s.id, pts: [s.stop, s.laneAt] }))];
  for (const L of lines) { L.cut = [0, L.pts.length - 1]; L.cum = [0]; for (let i = 1; i < L.pts.length; i++) L.cum.push(L.cum[i - 1] + dist(L.pts[i - 1], L.pts[i])); }
  const at = (L, f) => { const i = Math.min(Math.floor(f), L.pts.length - 2), t = f - i, p = L.pts[i], q = L.pts[i + 1]; return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]; };
  // crossings and touching ends (an end within 12 m of another line is joined to it)
  for (let a = 0; a < lines.length; a++) for (let b = a + 1; b < lines.length; b++) {
    const A = lines[a], B = lines[b];
    if (A.kind === 'runway' && B.kind === 'runway') continue;
    for (let i = 0; i < A.pts.length - 1; i++) for (let j = 0; j < B.pts.length - 1; j++) {
      const x = segX(A.pts[i], A.pts[i + 1], B.pts[j], B.pts[j + 1]); if (x) { A.cut.push(i + x[0]); B.cut.push(j + x[1]); }
    }
    for (const [P, Q] of [[A, B], [B, A]]) for (const end of [0, P.pts.length - 1]) {
      const e = P.pts[end]; let best = null;
      for (let j = 0; j < Q.pts.length - 1; j++) {
        const p = Q.pts[j], q = Q.pts[j + 1], dx = q[0] - p[0], dy = q[1] - p[1], l2 = dx * dx + dy * dy;
        const t = Math.max(0, Math.min(1, ((e[0] - p[0]) * dx + (e[1] - p[1]) * dy) / l2)), c = [p[0] + dx * t, p[1] + dy * t], d = dist(c, e);
        if (d < 12 && (!best || d < best.d)) best = { d, f: j + t, c };
      }
      if (best) { Q.cut.push(best.f); P.pts[end] = best.c; }
    }
  }
  const nodes = [], edges = [];
  const node = (p) => { for (const n of nodes) if (dist(n.p, p) < 3) return n; const n = { id: nodes.length, p: [p[0], p[1]], edges: [] }; nodes.push(n); return n; };
  for (const L of lines) {
    const cuts = [...new Set(L.cut.map((c) => Math.round(c * 1e4) / 1e4))].sort((x, y) => x - y);
    for (let k = 0; k < cuts.length - 1; k++) {
      const f0 = cuts[k], f1 = cuts[k + 1], pts = [at(L, f0)]; for (let i = Math.ceil(f0 + 1e-6); i < f1; i++) pts.push(L.pts[i]); pts.push(at(L, f1));
      let len = 0; for (let i = 1; i < pts.length; i++) len += dist(pts[i - 1], pts[i]); if (len < 1) continue;
      const a = node(pts[0]), b = node(pts[pts.length - 1]);
      const e = { id: edges.length, a: a.id, b: b.id, pts, len, name: L.name, kind: L.kind, runway: L.runway, stand: L.stand }; edges.push(e); a.edges.push(e.id); b.edges.push(e.id);
    }
  }
  // holding points: on each connector, 90 m from the runway centreline (107 m for the 60 m runway)
  const holds = [];
  for (const L of lines) {
    if (L.kind !== 'conn' && L.kind !== 'cross') continue;
    const r = R[L.runway], hd = r.w > 50 ? 107 : 90;
    for (const e of edges.filter((x) => x.name === L.name)) {
      for (let i = 0; i < e.pts.length - 1; i++) {
        const d0 = r.S(e.pts[i])[1], d1 = r.S(e.pts[i + 1])[1];
        for (const side of [-hd, hd]) if ((d0 - side) * (d1 - side) < 0) {
          const t = (side - d0) / (d1 - d0), p = [e.pts[i][0] + (e.pts[i + 1][0] - e.pts[i][0]) * t, e.pts[i][1] + (e.pts[i + 1][1] - e.pts[i][1]) * t];
          let off = 0; for (let k = 0; k < i; k++) off += dist(e.pts[k], e.pts[k + 1]); off += dist(e.pts[i], p);
          holds.push({ name: L.name, runway: r.id, p, edge: e.id, at: off, dir: [Math.sign(side) * r.n[0], Math.sign(side) * r.n[1]] });
        }
      }
    }
  }
  return { nodes, edges, holds };
}
export const NET = buildNetwork();

// ------------------------------------------------------------------ routes: shortest path along taxiways (runways are not taxiways)
// One-way taxi flows for the traffic (as standard taxi routes at a busy airport keep departures and arrivals apart):
// per runway flow and per kind, the direction allowed on each taxiway (E/W/N/S), '-' = not used, missing = either way.
const EW = new Set(['Echo', 'Bravo', 'Charlie', 'Papa', 'Tango', 'Sierra', 'Juliet']);
export const TAXI_RULES = {
  west: { dep: { Tango: 'E', Sierra: 'E', Kilo: 'S', Bravo: 'E', Mike: 'N', Delta: '-', Golf: '-', Charlie: '-', 'X-ray': '-', Yankee: '-', Papa: '-' },
          arr: { 'X-ray 1': 'N', 'X-ray 2': '-', 'X-ray 3': '-', Bravo: 'W', Papa: 'W', 'Yankee 1': 'S', 'Yankee 2': '-', Echo: 'W', Tango: 'E', Sierra: 'E', Kilo: '-', Mike: '-', Golf: '-' } },
  east: { dep: { Tango: 'W', Sierra: 'W', Bravo: 'W', Kilo: '-', Mike: '-', Golf: '-', Charlie: '-', 'X-ray': '-', Yankee: '-', Papa: '-' },
          arr: { 'X-ray 3': 'N', 'X-ray 1': '-', 'X-ray 2': '-', Bravo: 'W', Kilo: 'N', Papa: 'E', 'Yankee 2': 'S', 'Yankee 1': '-', Echo: 'W', Tango: 'W', Sierra: 'W', Delta: '-', Mike: '-', Golf: '-' } },
};
function allowed(rules, e, from) {
  if (!rules) return true;
  const r = rules[e.name] ?? rules[e.name.replace(/ \d+$/, '')]; if (r === undefined) return true; if (r === '-') return false;
  const p = from === e.a ? e.pts : [...e.pts].reverse(), dx = p[p.length - 1][0] - p[0][0], dy = p[p.length - 1][1] - p[0][1];
  const base = e.name.replace(/ \d+$/, ''), dir = EW.has(base) && base === e.name ? (dx >= 0 ? 'E' : 'W') : (dy >= 0 ? 'N' : 'S');
  return dir === r;
}
export function route(fromNode, toNode, { useRunway = null, rules = null } = {}) {
  const N = NET.nodes, E = NET.edges, dist2 = new Float64Array(N.length).fill(Infinity), prev = new Int32Array(N.length).fill(-1);
  dist2[fromNode] = 0; const open = new Set([fromNode]);
  while (open.size) {
    let u = -1, best = Infinity; for (const v of open) if (dist2[v] < best) { best = dist2[v]; u = v; }
    open.delete(u); if (u === toNode) break;
    for (const ei of N[u].edges) {
      const e = E[ei]; if (e.kind === 'runway' && e.runway !== useRunway) continue;
      if (e.kind === 'stand' && e.a !== fromNode && e.b !== fromNode && e.a !== toNode && e.b !== toNode) continue;
      if (!allowed(rules, e, u)) continue;
      const v = e.a === u ? e.b : e.a, w = dist2[u] + e.len * (e.kind === 'cross' ? 1.5 : 1);
      if (w < dist2[v]) { dist2[v] = w; prev[v] = ei; open.add(v); }
    }
  }
  if (!isFinite(dist2[toNode])) return null;
  const path = []; let v = toNode;
  while (v !== fromNode) { const e = E[prev[v]], u = e.a === v ? e.b : e.a; path.unshift({ edge: e.id, from: u, to: v }); v = u; }
  return path;
}
// a path as points (with the taxiway name of every stretch)
export function pathPoints(path) {
  const out = [];
  for (const st of path) { const e = NET.edges[st.edge], pts = st.from === e.a ? e.pts : [...e.pts].reverse(); for (let i = out.length ? 1 : 0; i < pts.length; i++) out.push({ p: pts[i], name: e.name, kind: e.kind, edge: e.id }); }
  return out;
}
export const nearestNode = (p, filter = () => true) => { let best = null, bd = Infinity; for (const n of NET.nodes) { if (!filter(n)) continue; const d = dist(n.p, p); if (d < bd) { bd = d; best = n; } } return best; };
// the nearest junction that is not on a runway (where a taxi route can end)
export const nearestTaxiNode = (p) => nearestNode(p, (n) => !n.edges.some((e) => NET.edges[e].kind === 'runway'));
export const standNode = (id) => { const s = STANDS.find((x) => x.id === id); return nearestNode(s.stop); };
export const standLaneNode = (id) => { const s = STANDS.find((x) => x.id === id); return nearestNode(s.laneAt); };
// the holding point where a departure from a runway end lines up (the connector at the start of the runway)
export function departureHold(end) {
  const E2 = runwayEnd(end), r = E2.r, sEnd = E2.sStart;
  let best = null; for (const h of NET.holds) { if (h.runway !== r.id) continue; const e = NET.edges[h.edge]; if (e.kind !== 'conn') continue; const s = r.S(h.p)[0], d = Math.abs(s - sEnd); if (d < 150 && (!best || d < best.d)) best = { ...h, d }; }
  return best;
}
// taxi names a controller would read out for a path (each name once, in order; stands and runways left out)
export const routeNames = (path) => { const out = []; for (const st of path) { const e = NET.edges[st.edge]; if (e.kind === 'stand' || e.kind === 'runway') continue; const nm = e.name.replace(/ \d$/, ''); if (out[out.length - 1] !== nm && out[out.length - 1] !== e.name) out.push(e.name); } return out; };

// ------------------------------------------------------------------ land side: boundary fence, roads, terminals
export const BOUNDARY = [[-3700, -2450], [2000, -2650], [2750, -1500], [2950, 400], [2750, 2150], [-1500, 2250], [-3700, 100]];
export const ROADS = [
  { name: 'NH-48', lanes: 8, w: 32, pts: [[4600, 5200], [3700, 2600], [3250, 900], [3050, -500], [2450, -2500], [1200, -4600], [-300, -7200]] },
  { name: 'T3 access', lanes: 4, w: 18, pts: [[3110, -900], [1800, -700], [400, -380], [-500, -180], [-938, -170], [-1500, -180], [-2300, -900], [-4200, -1500]] },
  { name: 'T1 access', lanes: 4, w: 16, pts: [[3200, 300], [2700, -150], [2133, -170], [1700, -150]] },
  { name: 'Airport perimeter', lanes: 2, w: 7, loop: true, pts: BOUNDARY.map((p) => [p[0] * 1.03 + 10, p[1] * 1.03 + 10]) },
  { name: 'Dwarka road', lanes: 6, w: 24, pts: [[-4200, 6000], [-4300, 2000], [-4300, -1500], [-4500, -6000]] },
  { name: 'Palam road', lanes: 6, w: 22, pts: [[-6500, 3100], [-1500, 3000], [1800, 2900], [3600, 2700], [6500, 2400]] },
  { name: 'Mahipalpur road', lanes: 4, w: 16, pts: [[3080, -400], [4500, -600], [6800, -900]] },
];
export const BUILDINGS = {
  T3: { c: [-938, 30], w: 520, d: 200, h: 28 },
  T1: { c: [2140, -10], w: 420, d: 120, h: 18 },
  tower: { c: [-60, -20], h: 102 },
  hangars: [[-2600, 600, 110, 90], [-2450, 450, 80, 70], [2400, 1100, 120, 80], [2150, 1180, 90, 70], [-3000, -1700, 120, 80]],
  cargo: [[1000, 250, 260, 90], [-2200, -200, 220, 80]],
  aerocity: { c: [3600, -1200], w: 900, d: 700 },
};
