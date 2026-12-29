// The airport as data, shared by the 3D world, the traffic and ATC: New York JFK (the default), Singapore Changi, Delhi and
// 25 more in the United States (apt/k*.js, made from FlightGear's data by tools/world/us_airports/). The Airport menu picks
// where you start (?apt=XXXX); in flight, useAirport() makes the airport you are coming to the new 'home': every module that
// worked something out from the airport does it again (onAirport), and world.js builds it (handover.js). All give the same things: runways, the taxi network (nodes at junctions,
// edges between, holding points), stands / gates, the session's runway flow and the radio names and frequencies.
// Units: metres. Planar frame: E (east), N (north) from the airport reference point. In three.js: x = E, z = -N, y = up.
import KJFK from './apt/kjfk-data.js';
import { STATION, placeStation } from './apt/jfk-station.js';
import WSSS from './apt/wsss-data.js';
// which airport: ?apt=WSSS in the address, else the last one picked in the Airport menu (kept in this browser), else JFK
// key, name, state / country, roughly how far the geoid lies above the ellipsoid there (m; the photo scenery's heights)
export const AIRPORTS = [['KJFK', 'New York JFK', 'New York', -32.8], ['KLGA', 'New York LaGuardia', 'New York', -32], ['KEWR', 'Newark', 'New Jersey', -32.5], ['KPHL', 'Philadelphia', 'Pennsylvania', -34], ['KBOS', 'Boston', 'Massachusetts', -28], ['KBDL', 'Hartford', 'Connecticut', -30],
  ['KDCA', 'Washington Reagan', 'Washington DC', -33], ['KIAD', 'Washington Dulles', 'Washington DC', -33], ['KBWI', 'Baltimore', 'Maryland', -33], ['KMIA', 'Miami', 'Florida', -26.5], ['KFLL', 'Fort Lauderdale', 'Florida', -26.5], ['KMCO', 'Orlando', 'Florida', -29], ['KTPA', 'Tampa', 'Florida', -25],
  ['KATL', 'Atlanta', 'Georgia', -30.5], ['KCLT', 'Charlotte', 'North Carolina', -31], ['KSTL', 'St. Louis', 'Missouri', -32], ['KMSP', 'Minneapolis', 'Minnesota', -28], ['KDFW', 'Dallas Fort Worth', 'Texas', -27], ['KIAH', 'Houston', 'Texas', -28], ['KDEN', 'Denver', 'Colorado', -17], ['KPHX', 'Phoenix', 'Arizona', -30.5],
  ['KLAX', 'Los Angeles', 'California', -36], ['KSAN', 'San Diego', 'California', -35], ['KSFO', 'San Francisco', 'California', -32.5], ['KPDX', 'Portland', 'Oregon', -22.5], ['KSEA', 'Seattle', 'Washington', -20], ['WSSS', 'Singapore Changi', 'Singapore', 7], ['VIDP', 'Delhi', 'India', -54]];
export const geoid = (k) => AIRPORTS.find((a) => a[0] === k)?.[3] ?? -30;
// (put back after the graphics stopped, recover.js: the same runways in use as before, so your clearance still holds)
let backFlow = null; try { const b = JSON.parse(sessionStorage.getItem('a320-back') || 'null'); if (b && Date.now() - b.t < 300000) backFlow = b.flow; } catch (e) { /* no storage */ }
export let APT = (() => {
  let q = ''; try { q = (new URLSearchParams(location.search).get('apt') || localStorage.getItem('a320-apt') || '').toUpperCase(); } catch (e) { /* no storage */ }
  return AIRPORTS.some(([k]) => k === q) ? q : 'KJFK';
})();
// the gate picked in the menu, for that airport only: { apt, stand }
let choice = null; try { const s = new URLSearchParams(location.search).get('stand'); if (s) choice = { apt: APT, stand: s }; } catch (e) { /* none */ }
export const chooseStand = (apt, stand) => { choice = stand ? { apt, stand } : null; };
// the gate chosen for the airport that is already loaded (before anything is built from it)
export const settleStand = () => { if (choice?.apt === APT && STANDS.some((s) => s.id === choice.stand)) { OWN_STAND = A.OWN_STAND = choice.stand; for (const fn of listeners) fn(); } };
// another gate than the one planned, given by the controller on the way in (atcSense.js)
export const takeStand = (id) => { if (STANDS.some((s) => s.id === id)) OWN_STAND = A.OWN_STAND = id; };
export const FT = 0.3048;
// metres per degree at the latitude itself (WGS84): the US airports, whose data was made with the same
const enWgs = (o) => { const f = (o.lat * Math.PI) / 180, KY = 111132.92 - 559.82 * Math.cos(2 * f) + 1.175 * Math.cos(4 * f), KX = 111412.84 * Math.cos(f) - 93.5 * Math.cos(3 * f) + 0.118 * Math.cos(5 * f); return (lat, lon) => [(lon - o.lon) * KX, (lat - o.lat) * KY]; };
const enFrom = (o) => { const KX = 111320 * Math.cos((o.lat * Math.PI) / 180), KY = 110574; return (lat, lon) => [(lon - o.lon) * KX, (lat - o.lat) * KY]; };
// runway frame helpers: P(s, d) = point at s metres along from the le end, d to its left; S(p) = (s, d) of a point
function finishRunways(RWY) {
  for (const r of RWY) {
    const dx = r.b[0] - r.a[0], dy = r.b[1] - r.a[1]; r.len = Math.hypot(dx, dy); r.u = [dx / r.len, dy / r.len]; r.n = [-r.u[1], r.u[0]];
    r.hdg = ((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360;   // true heading le -> he
    r.P = (s, d = 0) => [r.a[0] + r.u[0] * s + r.n[0] * d, r.a[1] + r.u[1] * s + r.n[1] * d];
    r.S = (p) => [(p[0] - r.a[0]) * r.u[0] + (p[1] - r.a[1]) * r.u[1], (p[0] - r.a[0]) * r.n[0] + (p[1] - r.a[1]) * r.n[1]];
  }
}
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
// convex hull of points, pushed out by `pad` metres (apron outlines round a terminal's gates)
function hull(pts, pad = 0) {
  const P = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]), cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = []; for (const p of P) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (const p of P.reverse()) { while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
  const H = lo.slice(0, -1).concat(up.slice(0, -1)); if (!pad) return H;
  const c = [H.reduce((a, p) => a + p[0], 0) / H.length, H.reduce((a, p) => a + p[1], 0) / H.length];
  return H.map((p) => { const d = dist(p, c) || 1; return [p[0] + ((p[0] - c[0]) / d) * pad, p[1] + ((p[1] - c[1]) / d) * pad]; });
}
// ================================================================== Delhi Indira Gandhi International (VIDP / DEL)
// Runway ends, lengths, widths and displaced thresholds are the published ones (OurAirports, public domain).
// Taxiways, stands, buildings and roads are laid out to resemble the real airport (four runways, Terminal 3 between
// 10/28 and 11L/29R, Terminal 1 to the east, NH-48 along the east side); they are not a survey.
function delhi() {
  const ORIGIN = { lat: 28.55563, lon: 77.09519 }, toEN = enFrom(ORIGIN);
  // runway direction in use this session: west = 29R/28 departures, 29L/27 arrivals; east = 11L/10 departures, 11R/09 arrivals
  const FLOW = backFlow || (Math.random() < 0.5 ? 'west' : 'east');
  const DEP = FLOW === 'west' ? ['29R', '28'] : ['11L', '10'], ARR = FLOW === 'west' ? ['29L', '27'] : ['11R', '09'];
  // ------------------------------------------------------------------ runways (le = the lower designator end)
  const RWY = [
    { id: '09/27', le: '09', he: '27', a: toEN(28.570499, 77.087997), b: toEN(28.569799, 77.116997), w: 148 * FT, dLe: 0, dHe: 499 * FT },
    { id: '10/28', le: '10', he: '28', a: toEN(28.5672, 77.084801), b: toEN(28.5585, 77.122498), w: 148 * FT, dLe: 0, dHe: 0 },
    { id: '11L/29R', le: '11L', he: '29R', a: toEN(28.550125, 77.068176), b: toEN(28.540747, 77.111877), w: 148 * FT, dLe: 0, dHe: 0 },
    { id: '11R/29L', le: '11R', he: '29L', a: toEN(28.547171, 77.065491), b: toEN(28.537729, 77.109528), w: 197 * FT, dLe: 2116 * FT, dHe: 2133 * FT },
  ];
  finishRunways(RWY);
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

  // ------------------------------------------------------------------ the network: nodes at every junction, edges between
  function segX(p, q, r, s) {   // segment intersection -> [t, u] or null
    const d = (q[0] - p[0]) * (s[1] - r[1]) - (q[1] - p[1]) * (s[0] - r[0]); if (Math.abs(d) < 1e-9) return null;
    const t = ((r[0] - p[0]) * (s[1] - r[1]) - (r[1] - p[1]) * (s[0] - r[0])) / d, u = ((r[0] - p[0]) * (q[1] - p[1]) - (r[1] - p[1]) * (q[0] - p[0])) / d;
    return t >= -1e-6 && t <= 1 + 1e-6 && u >= -1e-6 && u <= 1 + 1e-6 ? [t, u] : null;
  }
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
  const NET = buildNetwork();

  const EW = new Set(['Echo', 'Bravo', 'Charlie', 'Papa', 'Tango', 'Sierra', 'Juliet']);
  const TAXI_RULES = {
    west: { dep: { Tango: 'E', Sierra: 'E', Kilo: 'S', Bravo: 'E', Mike: 'N', Delta: '-', Golf: '-', Charlie: '-', 'X-ray': '-', Yankee: '-', Papa: '-' },
            arr: { 'X-ray 1': 'N', 'X-ray 2': '-', 'X-ray 3': '-', Bravo: 'W', Papa: 'W', 'Yankee 1': 'S', 'Yankee 2': '-', Echo: 'W', Tango: 'E', Sierra: 'E', Kilo: '-', Mike: '-', Golf: '-' } },
    east: { dep: { Tango: 'W', Sierra: 'W', Bravo: 'W', Kilo: '-', Mike: '-', Golf: '-', Charlie: '-', 'X-ray': '-', Yankee: '-', Papa: '-' },
            arr: { 'X-ray 3': 'N', 'X-ray 1': '-', 'X-ray 2': '-', Bravo: 'W', Kilo: 'N', Papa: 'E', 'Yankee 2': 'S', 'Yankee 1': '-', Echo: 'W', Tango: 'W', Sierra: 'W', Delta: '-', Mike: '-', Golf: '-' } },
  };
  // ------------------------------------------------------------------ land side: boundary fence, roads, terminals
  const BOUNDARY = [[-3700, -2450], [2000, -2650], [2750, -1500], [2950, 400], [2750, 2150], [-1500, 2250], [-3700, 100]];
  const ROADS = [
    { name: 'NH-48', lanes: 8, w: 32, pts: [[4600, 5200], [3700, 2600], [3250, 900], [3050, -500], [2450, -2500], [1200, -4600], [-300, -7200]] },
    { name: 'T3 access', lanes: 4, w: 18, pts: [[3110, -900], [1800, -700], [400, -380], [-500, -180], [-938, -170], [-1500, -180], [-2300, -900], [-4200, -1500]] },
    { name: 'T1 access', lanes: 4, w: 16, pts: [[3200, 300], [2700, -150], [2133, -170], [1700, -150]] },
    { name: 'Airport perimeter', lanes: 2, w: 7, loop: true, pts: BOUNDARY.map((p) => [p[0] * 1.03 + 10, p[1] * 1.03 + 10]) },
    { name: 'Dwarka road', lanes: 6, w: 24, pts: [[-4200, 6000], [-4300, 2000], [-4300, -1500], [-4500, -6000]] },
    { name: 'Palam road', lanes: 6, w: 22, pts: [[-6500, 3100], [-1500, 3000], [1800, 2900], [3600, 2700], [6500, 2400]] },
    { name: 'Mahipalpur road', lanes: 4, w: 16, pts: [[3080, -400], [4500, -600], [6800, -900]] },
  ];
  const BUILDINGS = {
    T3: { c: [-938, 30], w: 520, d: 200, h: 28 },
    T1: { c: [2140, -10], w: 420, d: 120, h: 18 },
    tower: { c: [-60, -20], h: 102 },
    hangars: [[-2600, 600, 110, 90], [-2450, 450, 80, 70], [2400, 1100, 120, 80], [2150, 1180, 90, 70], [-3000, -1700, 120, 80]],
    cargo: [[1000, 250, 260, 90], [-2200, -200, 220, 80]],
    aerocity: { c: [3600, -1200], w: 900, d: 700 },
  };
  const PLACE = { icao: 'VIDP', name: 'Delhi', city: 'Delhi', elev: 777, style: 'icao', gate: 'stand', hello: 'namaste', ground: 'Delhi Ground', tower: 'Delhi Tower', departure: 'Delhi Departure',
    freq: { ground: '121.8', tower: '118.7', departure: '126.35' }, voices: 'in', fixes: ['PARVA', 'SIPRA', 'BUBIM', 'NIKAS', 'GUDUM', 'LUMAN', 'AKBAN', 'TELAP', 'RIDAV', 'OSKAN', 'MOLAD', 'KAMRI'],
    flows: { west: { wind: [250, 310], atis: ['Kilo', 'Lima', 'Mike'] }, east: { wind: [60, 130], atis: ['Papa', 'Quebec', 'Romeo'] } } };
  const APRONS = [[-1720, -90, 140, 640], [1810, 2500, 40, 205]].map(([e0, e1, n0, n1]) => [[e0, n0], [e1, n0], [e1, n1], [e0, n1]]);
  return { ORIGIN, toEN, FLOW, DEP, ARR, RWY, STANDS, T3, OWN_STAND: '12', HOME_STAND: '12', NET, TAXI_RULES, EW, BOUNDARY, ROADS, BUILDINGS, PLACE, APRONS, holdNear: 150 };
}

// ================================================================== New York John F. Kennedy International (KJFK / JFK)
// Runway ends, displaced thresholds, the taxi network and the gates with their push-back points come from FlightGear's
// TerraSync airport data (GPL-2.0-or-later), converted by tools/world/kjfk_from_flightgear.py into apt/kjfk-data.js.
// Taxiway names are not in that data: the two rings round the terminals are A and B as at the real airport, the other
// letters are labels. The buildings are Google's (photo scenery); there are no hand-built ones here.
function kennedy() {
  // session flow: west = depart 31L, land 31R; east = depart 13R, land 13L (the usual JFK pairs)
  const PLACE = { icao: 'KJFK', name: 'Kennedy', city: 'New York', elev: 13, style: 'us', gate: 'gate', ground: 'Kennedy Ground', tower: 'Kennedy Tower', departure: 'New York Departure',
    freq: { ground: '121.9', tower: '119.1', departure: '135.9' }, voices: 'us', sid: 'Kennedy', hello: 'good day', fixes: ['MERIT', 'BETTE', 'COATE', 'DEEZZ', 'GREKI', 'HAPIE', 'SKORR', 'RNGRR', 'WAVEY', 'DIXIE', 'BDR', 'GAYEL'],
    flows: { west: { wind: [280, 330], atis: ['Kilo', 'Lima', 'Mike'] }, east: { wind: [100, 150], atis: ['Papa', 'Quebec', 'Romeo'] } } };
  return fromFlightGear(KJFK, { PLACE, dep: { west: '31L', east: '13R' }, arr: { west: '31R', east: '13L' }, own: (s) => s.term === 'T5' && s.num === '17', ownTerm: 'T5' });
}

// ================================================================== Singapore Changi (WSSS / SIN)
// Same source as JFK (FlightGear TerraSync, GPL-2.0-or-later; tools/world/apt_from_flightgear.py WSSS -> apt/wsss-data.js).
// Gates are the real pier letters and numbers (A-G, e.g. B6), remote stands are the 200-400 numbers. FlightGear's
// network joins the runways in few places, so the flows use the ends it does join: north = depart 02L, land 02C;
// south = depart 20C, land 20R. Radio: Singapore Ground 124.3, Singapore Tower 118.6, Singapore Departure 120.3.
function changi() {
  const PLACE = { icao: 'WSSS', name: 'Changi', city: 'Singapore', elev: 22, style: 'icao', gate: 'gate', ground: 'Singapore Ground', tower: 'Singapore Tower', departure: 'Singapore Departure',
    freq: { ground: '124.3', tower: '118.6', departure: '120.3' }, voices: 'gb', hello: 'good day', fixes: ['ANITO', 'LAVAX', 'SAMKO', 'REMES', 'BOBAG', 'PASPU', 'KILOT', 'BIDUS', 'MASBO', 'NYLON', 'VENIX', 'TOKIM'],
    flows: { west: { wind: [180, 250], atis: ['Kilo', 'Lima', 'Mike'] }, east: { wind: [10, 70], atis: ['Papa', 'Quebec', 'Romeo'] } } };
  return fromFlightGear(WSSS, { PLACE, dep: { west: '20C', east: '02L' }, arr: { west: '20R', east: '02C' }, own: (s) => s.id === 'B6', ownTerm: 'B' });
}

// ================================================================== the airports of the United States (apt/k*.js)
// The runways in use: for each of the two flows (landing westerly or easterly) the longest pair that suits it, arrivals on
// one and departures on another where there are two. `end`: the runway you are planned to land on; the airport then uses it.
function american(D, end = null) {
  const P = D.place, RW = D.runways.map((r) => ({ ...r })); finishRunways(RW);
  const ends = RW.flatMap((r) => [{ end: r.le, r, h: r.hdg }, { end: r.he, r, h: (r.hdg + 180) % 360 }]), off = (a, b) => Math.abs(((a - b + 540) % 360) - 180);
  const c = D.stands.reduce((s, x) => [s[0] + x.stop[0] / D.stands.length, s[1] + x.stop[1] / D.stands.length], [0, 0]);
  // where the taxi network meets a runway: an end is good for departures when there is a holding point near its start, for arrivals when there are ways off further down
  const reach = (e) => { const s0 = e.end === e.r.le ? 0 : e.r.len, H = D.holds.filter((h) => h.runway === e.r.id).map((h) => Math.abs(e.r.S(h.p)[0] - s0)); return { dep: H.some((s) => s < 700), arr: H.some((s) => s > 1500) }; };
  for (const e of ends) { Object.assign(e, reach(e)); e.w = e.r.len - 0.12 * Math.hypot((e.r.a[0] + e.r.b[0]) / 2 - c[0], (e.r.a[1] + e.r.b[1]) / 2 - c[1]); }
  const main = ends.filter((e) => e.r.len > 2000 && e.dep && e.arr).sort((a, b) => b.w - a.w)[0] || ends.sort((a, b) => b.w - a.w)[0], west = main.h >= 180 ? main.h : (main.h + 180) % 360;
  const pick = (h, want) => { const L = ends.filter((e) => off(e.h, h) < 50 && e.r.len > (want ? 1400 : 1800)); const A = (want && ends.find((e) => e.end === want)) || L.filter((e) => e.arr).sort((a, b) => b.w - a.w)[0] || L[0] || main;
    const Dp = L.filter((e) => e.dep && e.r !== A.r && off(e.h, A.h) < 50 && e.r.len > 2000).sort((a, b) => b.w - a.w)[0] || (A.dep ? A : L.filter((e) => e.dep).sort((a, b) => b.w - a.w)[0]) || A; return [Dp.end, A.end]; };
  const wE = end && ends.find((e) => rwKey(e.end) === rwKey(end)), W = pick(wE ? (off(wE.h, west) < 90 ? wE.h : (wE.h + 180) % 360) : west, wE && off(wE.h, west) < 90 ? wE.end : null), Ea = pick(wE ? (off(wE.h, west) < 90 ? (wE.h + 180) % 360 : wE.h) : (west + 180) % 360, wE && off(wE.h, west) >= 90 ? wE.end : null);
  const hd = (e) => ends.find((x) => x.end === e).h, wind = (e) => [hd(e) - 25, hd(e) + 25], up = P.menu;
  const PLACE = { icao: D.icao, name: P.name, city: P.city, elev: D.elev, style: 'us', gate: 'gate', ground: P.name + ' Ground', tower: P.name + ' Tower', departure: P.departure, freq: { ground: P.ground, tower: P.tower, departure: P.dep }, voices: 'us', sid: P.name, hello: 'good day', menu: up,
    fixes: ['MERIT', 'HAPIE', 'DEEZZ', 'BLZZR', 'PATSS', 'CELTK', 'WINCO', 'JONEZ', 'SCOTT', 'TARTY', 'BRUWN', 'GLYDE'], flows: { west: { wind: wind(W[1]), atis: ['Kilo', 'Lima', 'Mike'] }, east: { wind: wind(Ea[1]), atis: ['Papa', 'Quebec', 'Romeo'] } } };
  return fromFlightGear(D, { PLACE, wgs: true, dep: { west: W[0], east: Ea[0] }, arr: { west: W[1], east: Ea[1] }, own: (s) => s.id === D.own, ownTerm: D.stands[0].term, flow: wE ? (off(wE.h, west) < 90 ? 'west' : 'east') : null, terminal: D.terminal });
}

// an airport made from FlightGear data (apt/*-data.js): the taxi network with a lead-in edge for every gate, aprons round the gates
function fromFlightGear(D, cfg) {
  const ORIGIN = D.origin, toEN = (cfg.wgs ? enWgs : enFrom)(ORIGIN), PLACE = cfg.PLACE;
  const FLOW = cfg.flow || (backFlow || (Math.random() < 0.5 ? 'west' : 'east'));
  const DEP = [cfg.dep[FLOW]], ARR = [cfg.arr[FLOW]];
  const RWY = D.runways.map((r) => ({ ...r, hold: 85 })); finishRunways(RWY);   // (hold lines 85 m from the centreline: apt_from_flightgear.py)
  const nodes = D.nodes.map((p, id) => ({ id, p, edges: [] }));
  const edges = D.edges.map((e, id) => { let len = 0; for (let i = 1; i < e.pts.length; i++) len += Math.hypot(e.pts[i][0] - e.pts[i - 1][0], e.pts[i][1] - e.pts[i - 1][1]); return { id, ...e, len }; });
  for (const e of edges) { nodes[e.a].edges.push(e.id); nodes[e.b].edges.push(e.id); }
  // gates: a lead-in edge from the stop point to its push-back node on the network
  const STANDS = [];
  for (const s of D.stands) {
    if (s.laneNode == null || !s.laneAt) continue;
    const stand = { ...s, lane: null }; STANDS.push(stand);
    const n = { id: nodes.length, p: s.stop, edges: [] }; nodes.push(n);
    const e = { id: edges.length, a: n.id, b: s.laneNode, pts: [s.stop, s.laneAt], len: Math.hypot(s.stop[0] - s.laneAt[0], s.stop[1] - s.laneAt[1]), name: 'Gate ' + s.num, kind: 'stand', stand: s.id };
    edges.push(e); n.edges.push(e.id); nodes[s.laneNode].edges.push(e.id);
  }
  const NET = { nodes, edges, holds: D.holds };
  // aprons: per terminal, round its gates (nose, tail and push-back points), split where gates are far apart
  const APRONS = [];
  for (const term of [...new Set(STANDS.map((s) => s.term))]) {
    const gs = STANDS.filter((s) => s.term === term), groups = [];
    for (const g of gs) { let grp = groups.find((G) => G.some((h) => dist(h.stop, g.stop) < 160)); if (!grp) groups.push((grp = [])); grp.push(g); }
    for (const G of groups) {
      const pts = []; for (const g of G) { const f = [Math.sin((g.hdg * Math.PI) / 180), Math.cos((g.hdg * Math.PI) / 180)]; pts.push(g.stop, [g.stop[0] + f[0] * 4, g.stop[1] + f[1] * 4], [g.stop[0] - f[0] * 36, g.stop[1] - f[1] * 36], g.laneAt); }
      APRONS.push(hull(pts, 28));
    }
  }
  const own = STANDS.find(cfg.own) || STANDS.find((s) => s.term === cfg.ownTerm) || STANDS[0];
  return { ORIGIN, toEN, FLOW, DEP, ARR, RWY, STANDS, T3: null, OWN_STAND: own.id, HOME_STAND: own.id, NET, TAXI_RULES: { west: { dep: null, arr: null }, east: { dep: null, arr: null } }, EW: new Set(),
    BOUNDARY: D.fence, ROADS: [], BUILDINGS: null, PLACE, APRONS, holdNear: 700, TERMINAL: cfg.terminal || null };
}

let A, EW;
export let ORIGIN, toEN, FLOW, DEP, ARR, RUNWAYS, STANDS, T3, HOME_STAND, OWN_STAND, NET, TAXI_RULES, BOUNDARY, ROADS, BUILDINGS, PLACE, APRONS, TERMINAL;
const listeners = [];
// fn() now, and again whenever another airport takes over (in the order the modules asked)
export function onAirport(fn) { listeners.push(fn); fn(); }
export const hasAirport = (k) => AIRPORTS.some(([x]) => x === k);
const own = new Set(['KJFK', 'WSSS', 'VIDP']);
export const airportData = (k) => (own.has(k) ? Promise.resolve(null) : import(`./apt/${k.toLowerCase()}.js`).then((m) => m.default));
// make this airport the one everything is about. D: its data (airportData); end: the runway you mean to land on
export function useAirport(k, D = null, end = null) {
  A = k === 'VIDP' ? delhi() : k === 'WSSS' ? changi() : k === 'KJFK' ? kennedy() : american(D, end); APT = k; EW = A.EW; { const c = choice; if (c && c.apt === k && A.STANDS.some((s) => s.id === c.stand)) A.OWN_STAND = c.stand; }
  if (placeStation(k)) A.APRONS.push(...STATION.pave);   // the ground station: its yard and road are pavement like the rest
  if (end && own.has(k)) { const r = A.RWY.find((x) => rwKey(x.le) === rwKey(end) || rwKey(x.he) === rwKey(end)); if (r) A.ARR = [rwKey(r.le) === rwKey(end) ? r.le : r.he]; }
  ({ ORIGIN, toEN, FLOW, DEP, ARR, RWY: RUNWAYS, STANDS, T3, HOME_STAND, OWN_STAND, NET, TAXI_RULES, BOUNDARY, ROADS, BUILDINGS, PLACE, APRONS } = A); TERMINAL = A.TERMINAL || null;
  for (const fn of listeners) fn();
}
function rwKey(e) { return String(e).replace(/^0+/, ''); }   // '04L' and '4L' are the same runway end
useAirport(APT, await airportData(APT)); backFlow = null;
export const runway = (end) => RUNWAYS.find((r) => r.le === end || r.he === end) || RUNWAYS.find((r) => rwKey(r.le) === rwKey(end) || rwKey(r.he) === rwKey(end));
// a runway end as a direction of use: where the take-off / landing starts, its threshold and the heading
export function runwayEnd(end) {
  const r = runway(end); end = rwKey(r.le) === rwKey(end) ? r.le : r.he; const fromLe = r.le === end;
  return { r, end, fromLe, sStart: fromLe ? 0 : r.len, sThr: fromLe ? r.dLe : r.len - r.dHe, sStop: fromLe ? r.len : 0, dir: fromLe ? 1 : -1, hdg: fromLe ? r.hdg : (r.hdg + 180) % 360 };
}
// ------------------------------------------------------------------ routes: shortest path along taxiways (runways are not taxiways)
// One-way taxi flows for the traffic (as standard taxi routes at a busy airport keep departures and arrivals apart):
// per runway flow and per kind, the direction allowed on each taxiway (E/W/N/S), '-' = not used, missing = either way.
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
  let best = null; for (const h of NET.holds) { if (h.runway !== r.id) continue; const e = NET.edges[h.edge]; if (e.kind !== 'conn' && APT === 'VIDP') continue; const s = r.S(h.p)[0], d = Math.abs(s - sEnd); if (d < A.holdNear && (!best || d < best.d)) best = { ...h, d }; }
  return best;
}
// taxi names a controller would read out for a path (each name once, in order; stands and runways left out)
export const routeNames = (path) => {
  // JFK: a name is read out only for a stretch of at least 120 m (short bits through junctions are not named)
  const runs = []; for (const st of path) { const e = NET.edges[st.edge]; if (e.kind === 'stand' || e.kind === 'runway') continue; const nm = APT === 'VIDP' ? e.name.replace(/ \d$/, '') : e.name.replace(/\d+$/, ''), say = APT === 'VIDP' ? e.name : nm;
    const last = runs[runs.length - 1]; if (last && (last.nm === nm || last.say === say)) last.len += e.len; else runs.push({ nm, say, len: e.len }); }
  const keep = APT === 'VIDP' ? runs : runs.filter((r, i) => r.len >= 120 || i === runs.length - 1);
  const out = []; for (const r of keep) if (out[out.length - 1] !== r.say) out.push(r.say); return out;
};


// which way an aircraft on this stand should face after push-back: along its taxilane, towards the departure runway
// (Delhi: the session flow, as the pier faces north / south). Returns 'north' | 'east' | 'south' | 'west'.
export function pushFace(standId, depEnd = DEP[0]) {
  if (APT === 'VIDP') return FLOW === 'west' ? 'east' : 'west';
  const st = STANDS.find((s) => s.id === standId), h = departureHold(depEnd); if (!st || !h) return 'north';
  const p = route(st.laneNode, nearestTaxiNode(h.p).id), pts = p ? pathPoints(p).map((x) => x.p) : [];
  let v = [h.p[0] - st.laneAt[0], h.p[1] - st.laneAt[1]];
  for (const q of pts) { const d = [q[0] - st.laneAt[0], q[1] - st.laneAt[1]]; if (Math.hypot(...d) > 25) { v = d; break; } }
  const back = [st.laneAt[0] - st.stop[0], st.laneAt[1] - st.stop[1]], bl = Math.hypot(...back) || 1, perp = [-back[1] / bl, back[0] / bl];
  const along = v[0] * perp[0] + v[1] * perp[1] >= 0 ? perp : [-perp[0], -perp[1]];   // the way along the taxilane
  return Math.abs(along[0]) > Math.abs(along[1]) ? (along[0] > 0 ? 'east' : 'west') : (along[1] > 0 ? 'north' : 'south');
}
