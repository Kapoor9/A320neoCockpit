// Which gates have an aircraft on them, and which are empty: worked out once for an airport, the same in the menu's map and in the
// sim (scenery.js builds them, trafficSim.js keeps off them). Your gate is one of the empty ones.
import { APT, STANDS, OWN_STAND, HOME_STAND } from './airport.js';

// how much room two parked aircraft leave each other: closest distance between their bodies and wings, seen from above
const SIZE = { a320: [32.5, 17.9, 18, 2], b737: [35.5, 18, 20.5, 2], a350: [61.9, 32.4, 39, 3], b777: [67.3, 32.4, 41, 3.1] };   // tail z, half span, wing-tip z, body radius
export function planLines(s, type) {
  const [tail, half, tz, r] = SIZE[type], a = (s.hdg * Math.PI) / 180, f = [Math.sin(a), Math.cos(a)], at = (x, z) => [s.stop[0] - f[0] * z + f[1] * x, s.stop[1] - f[1] * z - f[0] * x], root = at(0, tz * 0.5);
  return { r, L: [[at(0, -5), at(0, tail)], [root, at(half, tz)], [root, at(-half, tz)]] };
}
function clearance(A, B) {
  const pd = (p, [a, b]) => { const dx = b[0] - a[0], dy = b[1] - a[1], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy))); return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t); };
  const side = (a, b, p) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]); let m = 1e9;
  for (const u of A.L) for (const v of B.L) { if (side(u[0], u[1], v[0]) * side(u[0], u[1], v[1]) < 0 && side(v[0], v[1], u[0]) * side(v[0], v[1], u[1]) < 0) return 0; m = Math.min(m, pd(u[0], v), pd(u[1], v), pd(v[0], u), pd(v[1], u)); }
  return m - 2;
}

const cache = new Map();
// -> { put: [{ s, type, P }] who stands where, closed: gates kept empty beside a wide-body }
export function parkedPlan() {
  const own = STANDS.find((s) => s.id === OWN_STAND), home = STANDS.find((s) => s.id === HOME_STAND) || own; let all = cache.get(APT);
  if (!all || all.S !== STANDS[0]?.stop) {
    // parked aircraft: A320neos and 737 MAXs, and a few A350s and 777s where they fit. A wide-body needs more room than one
    // stand: the stands beside it that it would touch are kept empty (for the moving traffic too).
    let seed = [...APT].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 2147483647, 7) || 1; const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646, put = [], closed = new Set(), wanted = Math.max(2, Math.min(8, Math.round(STANDS.length * 0.09))), ownPlan = home && planLines(home, 'a320');
    const near = (s) => (home ? Math.hypot(s.stop[0] - home.stop[0], s.stop[1] - home.stop[1]) : 0);
    // the nearest stands to yours first, so there is a wide-body or two in sight
    let big = 0; for (const s of STANDS.filter((x) => x !== home).sort((a, b) => near(a) - near(b))) {
      if (big >= wanted) break; if (closed.has(s.id)) continue; const type = big % 2 ? 'b777' : 'a350', P = planLines(s, type), back = Math.hypot(s.laneAt[0] - s.stop[0], s.laneAt[1] - s.stop[1]);
      if (back < SIZE[type][0] + 20 || (ownPlan && clearance(P, ownPlan) < 6) || put.some((o) => clearance(P, o.P) < 5)) continue;
      const beside = STANDS.filter((o) => o !== s && o !== home && Math.hypot(o.stop[0] - s.stop[0], o.stop[1] - s.stop[1]) < 130 && clearance(P, planLines(o, 'b737')) < 4); if (beside.length > 2) continue;
      if (put.length && Math.min(...put.map((o) => Math.hypot(o.s.stop[0] - s.stop[0], o.s.stop[1] - s.stop[1]))) < 150 && big > 1) continue;
      put.push({ s, type, P }); beside.forEach((o) => closed.add(o.id)); closed.add(s.id); big++;
    }
    STANDS.forEach((s) => { if (s === home || closed.has(s.id) || rnd() >= 0.62) return; put.push({ s, type: rnd() < 0.5 ? 'a320' : 'b737' }); });
    cache.set(APT, (all = { S: STANDS[0]?.stop, put, closed }));
  }
  return { put: all.put.filter((o) => o.s !== own), closed: all.closed };
}
// the gates you can have: nobody on them, nothing beside them that would touch your wings
export function freeGates() { const { put, closed } = parkedPlan(), taken = new Set(put.map((o) => o.s.id)), B = put.map((o) => [o, o.P || planLines(o.s, o.type)]); return STANDS.filter((s, i) => { if (STANDS.findIndex((o) => o.id === s.id) !== i || taken.has(s.id) || closed.has(s.id) || s.laneNode == null && !s.lane) return false; const P = planLines(s, 'a320'); return !B.some(([o, Q]) => Math.hypot(o.s.stop[0] - s.stop[0], o.s.stop[1] - s.stop[1]) < 110 && clearance(P, Q) < 1.5); }); }
