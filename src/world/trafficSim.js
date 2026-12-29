// Airport movements, without any drawing (traffic.js draws them; tools/world/test_traffic.mjs runs hours of it and counts faults).
// Rules, as at a real airport:
//  - the nose wheel follows the taxiway centreline, the main wheels trail behind it: nobody leaves the pavement;
//  - a route is booked before the aircraft moves, and no taxiway is ever booked in both directions at once;
//  - where two routes meet, one aircraft is told to give way and holds short of the junction;
//  - push-back only when the taxilane behind is clear; engines are started before taxi;
//  - one user at a time on a runway (you count too): line-ups, take-offs, landings and crossings wait for it, and an
//    arrival that finds it occupied goes around;
//  - an arrival has its exit, its route and its gate before it is allowed to land.
import { NET, STANDS, OWN_STAND, RUNWAYS, runwayEnd, DEP, ARR, APT, onAirport } from './airport.js';

const rnd = Math.random, rr = (a, b) => a + rnd() * (b - a), pick = (a) => a[(rnd() * a.length) | 0], RAD = Math.PI / 180;
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]), clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const fwd = (h) => [Math.sin(h * RAD), Math.cos(h * RAD)];
export const hdgOf = (dx, dy) => ((Math.atan2(dx, dy) / RAD) + 360) % 360;
export const angDiff = (a, b) => ((b - a + 540) % 360) - 180;
export const WB = 12.64;                 // nose wheel to main wheels
export const HOLD = (r) => r.hold ?? (r.w > 50 ? 107 : 90);   // holding point distance from the runway centreline
const GAP = 46;                          // stop this far short of whatever is on the path ahead

// ------------------------------------------------------------------ paths: a polyline with rounded corners, by distance
export class Path {
  constructor(pts, marks = []) {
    const P = [pts[0]]; for (let i = 1; i < pts.length; i++) { const p = pts[i], q = P[P.length - 1]; if (dist(p, q) > 3 || i === pts.length - 1) { if (dist(p, q) < 0.5) continue; if (i === pts.length - 1 && dist(p, q) <= 3 && P.length > 1) P.pop(); P.push(p); } }
    const out = [P[0]];
    for (let i = 1; i < P.length - 1; i++) {
      const a = P[i - 1], b = P[i], c = P[i + 1], la = dist(a, b), lc = dist(b, c), ua = [(a[0] - b[0]) / la, (a[1] - b[1]) / la], uc = [(c[0] - b[0]) / lc, (c[1] - b[1]) / lc];
      const turn = Math.acos(clamp(-(ua[0] * uc[0] + ua[1] * uc[1]), -1, 1)); if (turn < 0.05) { out.push(b); continue; }
      const t = Math.min(32 * Math.tan(turn / 2), la * 0.48, lc * 0.48), n = Math.max(2, Math.ceil(turn / 0.12)), s = [b[0] + ua[0] * t, b[1] + ua[1] * t], e = [b[0] + uc[0] * t, b[1] + uc[1] * t];
      for (let k = 0; k <= n; k++) { const u = k / n, v = 1 - u; out.push([v * v * s[0] + 2 * u * v * b[0] + u * u * e[0], v * v * s[1] + 2 * u * v * b[1] + u * u * e[1]]); }
    }
    if (P.length > 1) out.push(P[P.length - 1]);
    this.p = out; this.cum = [0]; for (let i = 1; i < out.length; i++) this.cum.push(this.cum[i - 1] + dist(out[i - 1], out[i])); this.len = this.cum[this.cum.length - 1]; this.k = 1;
    this.marks = marks;
  }
  seg(s) { let i = this.k; if (i >= this.p.length || this.cum[i - 1] > s) i = 1; while (i < this.p.length - 1 && this.cum[i] < s) i++; this.k = i; return i; }
  at(s) { const i = this.seg(s), a = this.p[i - 1], b = this.p[i], l = this.cum[i] - this.cum[i - 1] || 1, t = (s - this.cum[i - 1]) / l; return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; }
  hdg(s) { const i = this.seg(s), a = this.p[i - 1], b = this.p[i]; return hdgOf(b[0] - a[0], b[1] - a[1]); }
  nearest(q, from = 0) { let best = Infinity, bs = from; for (let i = 1; i < this.p.length; i++) { if (this.cum[i] < from) continue; const a = this.p[i - 1], b = this.p[i], dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1, t = clamp(((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / l2, 0, 1), d = Math.hypot(a[0] + dx * t - q[0], a[1] + dy * t - q[1]); if (d < best - 0.01) { best = d; bs = this.cum[i - 1] + Math.sqrt(l2) * t; } } return bs; }
}

// ------------------------------------------------------------------ the network, prepared once
const ptsOf = (e, from) => (from === e.a ? e.pts : [...e.pts].reverse());
const hd = (p, q) => hdgOf(q[0] - p[0], q[1] - p[1]);
let ends, alongRwy; export let standOf, rwyNodes;
const endsOf = () => NET.edges.map((e) => { const p = e.pts, n = p.length, q = (i, d) => { let j = i; while (j + d >= 0 && j + d < n && dist(p[i], p[j]) < 12) j += d; return p[j]; }; return { ab: [hd(p[0], q(0, 1)), hd(q(n - 1, -1), p[n - 1])], ba: [hd(p[n - 1], q(n - 1, -1)), hd(q(0, 1), p[0])] }; });
const dirOf = (e, from) => (from === e.a ? ends[e.id].ab : ends[e.id].ba);   // [heading at the start, heading at the end]
const rwyD = (r, p) => r.S(p);
const onStrip = (r, p, m = 0) => { const [s, d] = r.S(p); return s > -60 && s < r.len + 60 && Math.abs(d) < m; };
// taxi edges that run along a runway rather than across it are not used as taxiways
// (JFK and Changi: the short 'runway' edges are the lead-on / lead-off curves)
const alongOf = () => NET.edges.map((e) => (e.kind === 'runway' ? APT === 'VIDP' || e.len > 260 : RUNWAYS.some((r) => { let n = 0, len = 0; for (let i = 1; i < e.pts.length; i++) { const l = dist(e.pts[i - 1], e.pts[i]), m = [(e.pts[i][0] + e.pts[i - 1][0]) / 2, (e.pts[i][1] + e.pts[i - 1][1]) / 2]; const a = Math.abs(((e.pts[i][0] - e.pts[i - 1][0]) * r.u[0] + (e.pts[i][1] - e.pts[i - 1][1]) * r.u[1]) / (l || 1)); if (onStrip(r, m, r.w / 2 + 8) && a > 0.94) n += l; len += l; } return n > 160 && n > len * 0.5; })));
export const laneNodeOf = (s) => { if (s.laneNode != null) return s.laneNode; let b = null, bd = 1e9; for (const n of NET.nodes) { const d = dist(n.p, s.laneAt); if (d < bd) { bd = d; b = n.id; } } return (s.laneNode = b); };
// junctions on a runway centreline, with the taxiway edges leaving them
onAirport(() => { ends = endsOf(); alongRwy = alongOf(); standOf = new Map(STANDS.map((s) => [s.id, s])); rwyNodes = {}; for (const r of RUNWAYS) rwyNodes[r.id] = NET.nodes.filter((n) => { const [s, d] = r.S(n.p); return Math.abs(d) < 6 && s > -130 && s < r.len + 130 && n.edges.some((e) => !alongRwy[e] && NET.edges[e].kind !== 'stand'); }).map((n) => ({ id: n.id, s: r.S(n.p)[0], p: n.p })); });

// where a departure can enter a runway: the junctions in its first 900 m, else (JFK 31L / 13R: the mapped taxiways start
// further along) the first ones there are, with at least 2000 m left ahead
export const entries = (E) => { const L = rwyNodes[E.r.id].map((n) => ({ id: n.id, along: (n.s - E.sStart) * E.dir })).filter((g) => g.along > -130 && E.r.len - g.along > 2000), m = Math.min(...L.map((g) => g.along)), top = Math.max(900, Math.min(m, 1500) + 120); return L.filter((g) => g.along < top).map((g) => ({ id: g.id, cost: Math.max(0, g.along) * 1.6 })); };
// a taxiway you asked for counts as shorter than it is, one to keep off as longer
const bias = (e, like, avoid) => { const n = String(e.name || '').replace(/ ?\d+$/, ''); return like?.includes(n) ? 0.3 : avoid?.includes(n) ? 8 : 1; };
// shortest route by edges and directions (so that no turn is sharper than an aircraft can make)
// block(edge, from): true = may not be used in that direction. start: heading on entry (or null)
export function findRoute(from, goals, { h0 = null, block = null, maxTurn = 118, like = null, avoid = null, any = false } = {}) {   // any: along a runway too, when there is no other way
  const E = NET.edges, N = NET.nodes, D = new Map(), prev = new Map(), Q = [], shut = new Set(); const goal = new Map(goals.map((g) => [g.id, g.cost || 0]));
  const key = (e, f) => e * 2 + (E[e].a === f ? 0 : 1); let done = null, dc = Infinity;
  // the nearest one comes out first (a heap): the same answer as looking through all of them, many times faster
  const put = (k, w) => { let i = Q.length; Q.push([w, k]); while (i) { const p = (i - 1) >> 1; if (Q[p][0] <= w) break; Q[i] = Q[p]; i = p; Q[i] = [w, k]; } }, take = () => { const top = Q[0], x = Q.pop(); if (Q.length) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= Q.length) break; if (c + 1 < Q.length && Q[c + 1][0] < Q[c][0]) c++; if (Q[c][0] >= x[0]) break; Q[i] = Q[c]; i = c; } Q[i] = x; } return top; };
  const relax = (ei, f, c, pk) => { const e = E[ei]; if ((alongRwy[ei] && !any) || e.kind === 'stand') return; if (block && block(ei, f)) return; const k = key(ei, f), w = c + e.len * (alongRwy[ei] ? 4 : e.kind === 'cross' ? 1.5 : 1) * (like || avoid ? bias(e, like, avoid) : 1) + (e.runway && e.kind !== 'cross' ? 30 : 0); if (w < (D.get(k) ?? Infinity)) { D.set(k, w); prev.set(k, pk); put(k, w); } };
  // two points drawn on the same spot are joined by a piece without length, and so without a direction: it is no way to turn round
  const tiny = (ei) => E[ei].len < 1.5, came = (k) => { while (k !== -1 && tiny(k >> 1)) k = prev.get(k); return k === -1 ? h0 : dirOf(E[k >> 1], k & 1 ? E[k >> 1].b : E[k >> 1].a)[1]; };
  for (const ei of N[from].edges) { if (h0 != null && !tiny(ei) && Math.abs(angDiff(h0, dirOf(E[ei], from)[0])) > maxTurn) continue; relax(ei, from, 0, -1); }
  while (Q.length) {
    const [c, k] = take(); if (shut.has(k)) continue; shut.add(k); if (c >= dc) break;
    const e = E[k >> 1], f = k & 1 ? e.b : e.a, t = k & 1 ? e.a : e.b, h = came(k);
    if (goal.has(t) && c + goal.get(t) < dc && !(goals.h != null && h != null && Math.abs(angDiff(h, goals.h)) > maxTurn)) { dc = c + goal.get(t); done = k; }
    for (const ei of N[t].edges) { if (ei === e.id) continue; if (h != null && !tiny(ei) && Math.abs(angDiff(h, dirOf(E[ei], t)[0])) > maxTurn) continue; relax(ei, t, c, k); }
  }
  if (done == null) return null; const path = []; for (let k = done; k !== -1; k = prev.get(k)) { const e = E[k >> 1]; path.unshift({ edge: e.id, from: k & 1 ? e.b : e.a, to: k & 1 ? e.a : e.b }); }
  return path;
}
export const routePts = (R) => { const out = []; for (const st of R) { const p = ptsOf(NET.edges[st.edge], st.from); for (let i = out.length ? 1 : 0; i < p.length; i++) out.push(p[i]); } return out; };

// where a runway crosses another: metres along the first, or 0 when they do not meet
const XS = new Map(); onAirport(() => XS.clear());
export function crossesAt(r, q) {
  const k = r.id + '|' + q.id; if (XS.has(k)) return XS.get(k); const [s0, d0] = r.S(q.P(0, 0)), [s1, d1] = r.S(q.P(q.len, 0)); let v = 0; if (Math.sign(d0) !== Math.sign(d1) && Math.abs(d1 - d0) > 200) { const t = d0 / (d0 - d1), s = s0 + (s1 - s0) * t; if (s > 30 && s < r.len - 30) v = s; } XS.set(k, v); return v;
}

export class TrafficSim {
  constructor({ n = 12, busy = [] } = {}) {
    this.N = n; this.t = 0; this.uid = 0; this.ac = []; this.busy = new Set([OWN_STAND, ...busy]); this.own = null; this.lastDep = {}; this.lastArr = {}; this.yields = new Map(); this.stats = { dep: 0, arr: 0, goAround: 0, removed: 0 };
    this.on = null;         // (event, aircraft, detail): the controller's radio (src/audio/control.js) speaks each decision as it is taken
    this.shut = new Map();  // runway id -> until when (sim time) the controller keeps everybody else off it
    this.ownRes = null;     // id of the runway you have been cleared onto (line up, take-off, landing, crossing): nobody else gets it
    for (let i = 0; i < 5; i++) this.addParked(i < 2 ? rr(2, 25) : rr(60, 300));
    this.nextArr = 1; this.addArrival(5200); this.nextArr = rr(110, 160);
  }
  tell(ev, a, x = null) { if (this.on) { try { this.on(ev, a, x); } catch (e) { console.warn('atc', e); } } }
  // ------------------------------------------------------------------ the controller's orders (src/audio/atcDesk.js): what he says, the traffic does
  // stop where you are for so many seconds (0: carry on)
  order(a, sec) { a.hold = sec > 0 ? this.t + sec : 0; if (a.state === 'parked') a.wait = Math.max(a.wait || 0, sec); return ['parked', 'push', 'start', 'taxi', 'taxiIn'].includes(a.state); }
  held(a) { return a.hold > this.t; }
  // an arrival is sent around: from far out it simply turns away
  breakOff(a) { if (a.state !== 'final' || a.d < 700) return false; this.goAround(a, 'atc'); return true; }
  // a runway kept for one aircraft: nobody else lines up, crosses or lands on it, and no new arrival is taken
  close(id, sec) { if (sec > 0) this.shut.set(id, Math.max(this.shut.get(id) || 0, this.t + sec)); else this.shut.delete(id); }
  isShut(id) { return (this.shut.get(id) || -1) > this.t; }
  slot() { const u = new Set(this.ac.map((a) => a.slot)); for (let i = 0; i < this.N; i++) if (!u.has(i)) return i; return -1; }
  mk(o) { const a = { id: ++this.uid, slot: this.slot(), v: 0, alt: 0, pitch: 0, stuck: 0, ...o }; this.ac.push(a); return a; }
  standFree(s) { return !this.busy.has(s.id) && !this.ac.some((a) => a.stand === s.id) && (APT !== 'VIDP' || s.term === 'T3'); }
  freeStands() { return STANDS.filter((s) => this.standFree(s)); }
  addParked(wait) { const L = this.freeStands(); if (this.ac.length >= this.N || !L.length) return; const s = pick(L), f = fwd(s.hdg); this.mk({ kind: 'dep', state: 'parked', stand: s.id, wait, hdg: s.hdg, m: [s.stop[0] - f[0] * WB, s.stop[1] - f[1] * WB] }); }

  // ------------------------------------------------------------------ bookings
  // the direction every taxiway is booked in: edge -> from-node (an aircraft's edges behind its tail are released)
  booked(me = null) { const M = new Map(); for (const a of this.ac) { if (a === me || !a.route) continue; for (const st of a.route) if (a.path && (st.s1 ?? 1e9) + 45 > (a.s || 0)) M.set(st.edge, st.from); } return M; }
  // your way ahead (atcBrain.js: [{ p, h }] along the route you were given): nobody is sent along it towards you
  yours(e, from) {
    const W = this.ownWay; if (!W?.length || !this.own?.onGround) return false; const P = ptsOf(NET.edges[e], from);
    for (let i = 1; i < P.length; i++) { const a = P[i - 1], b = P[i], l = dist(a, b); if (l < 6) continue; const h = hdgOf(b[0] - a[0], b[1] - a[1]); for (let q = Math.min(20, l / 2); q < l; q += 40) { const m = [lerp(a[0], b[0], q / l), lerp(a[1], b[1], q / l)]; for (const w of W) if (Math.abs(w.p[0] - m[0]) < 26 && Math.abs(w.p[1] - m[1]) < 26 && Math.abs(angDiff(w.h, h)) > 120) return true; } }
    return false;
  }
  setOwnWay(W) { this.ownWay = W; if (W) for (const a of this.ac) if (['taxi', 'taxiIn'].includes(a.state) && a.route?.some((st) => st.s1 > a.s + 30 && this.yours(st.edge, st.from))) this.detour(a); }
  // are you standing on the first part of this way?
  onWay(pts, far) { const u = this.own; if (!u || !u.onGround || u.gate || u.v > 6) return false; let s = 0; for (let i = 1; i < pts.length && s < far; i++) { const l = dist(pts[i - 1], pts[i]); for (let q = 0; q < l && s + q < far; q += 15) if (dist([lerp(pts[i - 1][0], pts[i][0], q / l), lerp(pts[i - 1][1], pts[i][1], q / l)], u.p) < 62) return true; s += l; } return false; }
  // another way for somebody already taxiing, from a junction he can still reach
  detour(a) {
    if (a.lockX || (a.reT ?? -99) > this.t - 12) return false; a.reT = this.t; const L = a.route, i0 = L.findIndex((st) => st.s1 > a.s), k0 = L.findIndex((st) => st.s1 > a.s + 25 + (a.v * a.v) / 1.4); if (i0 < 0 || k0 < 0) return false; const block = this.blocker(a), st = standOf.get(a.stand);
    for (let k = k0; k < Math.min(L.length, k0 + 4); k++) {
      if (k > k0 && this.yours(L[k].edge, L[k].from)) break; const from = L[k].to, h0 = dirOf(NET.edges[L[k].edge], L[k].from)[1]; let g; if (a.state === 'taxiIn') { if (!st) return false; g = [{ id: laneNodeOf(st) }]; g.h = hdgOf(st.stop[0] - st.laneAt[0], st.stop[1] - st.laneAt[1]); } else g = entries(a.E);
      const R = findRoute(from, g, { h0, block }); if (!R) continue; const head = a.path.p.filter((_, i) => a.path.cum[i] > a.s + 1 && a.path.cum[i] < L[k].s1 - 1), pts = [a.path.at(a.s), ...head, ...routePts(R)]; if (this.onWay(pts, 260)) continue; const w = a.why;
      this.setRoute(a, [...L.slice(i0, k + 1), ...R], a.state === 'taxiIn' ? [...pts, st.stop] : pts); a.s = 0; a.why = w; if (a.state === 'taxi') { const r = a.E.r; let h = a.path.len; while (h > 0 && Math.abs(r.S(a.path.at(h))[1]) < HOLD(r)) h -= 4; a.holdS = h; } this.stats.detour = (this.stats.detour || 0) + 1; return true;
    }
    return false;
  }
  // you stand where he meant to leave the runway: he rolls on to the next exit
  nextExit(a) {
    if ((a.nxT ?? -99) > this.t - 3) return false; a.nxT = this.t; const E = a.E, r = E.r, s0 = r.S(a.path.at(a.s))[0], block = this.blocker(a), st = standOf.get(a.stand); if (!st) return false; const g = [{ id: laneNodeOf(st) }]; g.h = hdgOf(st.stop[0] - st.laneAt[0], st.stop[1] - st.laneAt[1]);
    for (const way of a.v < 1 ? [1, -1] : [1]) for (const n of rwyNodes[r.id].map((n) => ({ ...n, k: (n.s - s0) * E.dir * way })).filter((n) => n.k > Math.max(110, (a.v * a.v) / 3.2 + 90)).sort((p, q) => p.k - q.k).slice(0, 8)) { const R = findRoute(n.id, g, { h0: way > 0 ? E.hdg : (E.hdg + 180) % 360, block, maxTurn: 125 }); if (!R) continue; const pts = routePts(R); if (this.onWay(pts, 300)) continue; this.setRoute(a, R, [a.path.at(a.s), r.P(s0 + E.dir * way * 45, 0), r.P(s0 + E.dir * way * 80, 0), ...pts, st.stop]); a.s = 0; a.jam = 0; return true; }
    return false;
  }
  blocker(me) { const M = this.booked(me); const u = this.own, Y = new Map(), mine = (e, from) => { const k = e * 2 + (NET.edges[e].a === from ? 0 : 1); let v = Y.get(k); if (v === undefined) Y.set(k, (v = this.yours(e, from))); return v; }; return (e, from) => { if (M.has(e) && M.get(e) !== from) return true; if (mine(e, from)) return true; if (u && u.onGround && u.still > 25 && !u.gate) { for (const p of NET.edges[e].pts) if (dist(p, u.p) < 45) return true; } return false; }; }
  setRoute(a, R, pts) {   // remember where on the path each edge ends
    a.route = R; a.path = new Path(pts); let s = 0; for (const st of R) { const e = NET.nodes[st.to].p; s = a.path.nearest(e, s); st.s1 = s; st.node = st.to; }
    // runways this path crosses: where to hold short, and where the tail is clear again
    a.cross = []; for (const r of RUNWAYS) { const own = r.id === a.ownRwy; let last = null; for (let q = 0; q <= a.path.len; q += 8) { const [rs, d] = r.S(a.path.at(q)); const inX = rs > -40 && rs < r.len + 40; if (last != null && inX && Math.sign(d) !== Math.sign(last) && Math.abs(d) < 60) { let h = q; while (h > 0 && Math.abs(r.S(a.path.at(h))[1]) < HOLD(r)) h -= 5; let c = q; while (c < a.path.len && Math.abs(r.S(a.path.at(c))[1]) < HOLD(r)) c += 5; if (!own || (h > 0 && c < a.path.len - 60)) a.cross.push({ r, hold: Math.max(0, h), clear: c + 38, ok: false }); } last = d; } }
    // in the order they come; runways so close together that there is no room to wait between them are crossed as one
    a.cross.sort((x, y) => x.hold - y.hold); const X = []; for (const c of a.cross) { const g = X[X.length - 1]; if (g && c.hold < g.clear + 12) { if (!g.rs.includes(c.r)) g.rs.push(c.r); g.clear = Math.max(g.clear, c.clear); } else X.push({ ...c, rs: [c.r] }); } a.cross = X; a.lockX = null;
  }
  // departure: gate -> push back -> runway. Returns null when no route is free just now
  planDep(a) {
    const s = standOf.get(a.stand), ln = laneNodeOf(s), end = pick(DEP), E = runwayEnd(end), r = E.r, lane = NET.nodes[ln].p;
    const goals = entries(E);
    const R = findRoute(ln, goals, { block: this.blocker(a) }); if (!R) return null;
    const pts = routePts(R); let q = pts[1]; for (const p of pts) if (dist(p, lane) > 30) { q = p; break; } const l = dist(q, lane) || 1, u = [(q[0] - lane[0]) / l, (q[1] - lane[1]) / l];
    // the tail goes straight back, then round onto the taxilane, away from the way it will leave
    let back = [lane[0] - u[0] * 40, lane[1] - u[1] * 40]; const start = a.m, bh = hdgOf(-u[0], -u[1]);
    { let bd = 65; for (const ei of NET.nodes[ln].edges) { const e = NET.edges[ei]; if (e.kind === 'stand' || e.kind === 'runway' || ei === R[0].edge) continue; const d = Math.abs(angDiff(bh, dirOf(e, ln)[0])); if (d > bd || e.len < 25) continue; bd = d; const p = ptsOf(e, ln); let left = 40, i = 1; while (i < p.length - 1 && dist(p[i - 1], p[i]) < left) { left -= dist(p[i - 1], p[i]); i++; } const l2 = dist(p[i - 1], p[i]) || 1, k = Math.min(1, left / l2); back = [lerp(p[i - 1][0], p[i][0], k), lerp(p[i - 1][1], p[i][1], k)]; } }
    const push = new Path([start, lane, back]);
    return { R, E, push, pts: [back, lane, ...pts.slice(1)] };
  }
  addArrival(D0 = 15500) {
    if (this.ac.length >= this.N) return null; const end = pick(ARR), E = runwayEnd(end); if (this.isShut(E.r.id)) return null; const thr = E.r.P(E.sThr, 0), dir = [E.r.u[0] * E.dir, E.r.u[1] * E.dir];
    for (const o of this.ac) if (o.state === 'final' && o.E.r === E.r && Math.abs(o.d - D0) < 9000) return null;
    for (const u of [this.ownArr, this.coming(E.r)]) if (u && u.r === E.r.id && u.run > D0 - 9500 && u.run < D0 + 14000) return null;   // your place in the landing order: nobody is put just in front of you or on your tail
    if (this.own && !this.own.onGround && dist(this.own.p, [thr[0] - dir[0] * D0, thr[1] - dir[1] * D0]) < 8000 && this.own.alt < 1900) return null;   // nor where you can see it happen
    const a = this.mk({ kind: 'arr', state: 'final', E, thr, dir, d: D0, v: 72, hdg: E.hdg, pitch: 2.5, ownRwy: E.r.id }); a.m = [thr[0] - dir[0] * D0, thr[1] - dir[1] * D0]; a.alt = D0 * Math.tan(3 * RAD); this.tell('final', a); return a;
  }
  // you, on the way in to this runway -> { r, run: metres to touchdown }, or null. Seen, not asked for
  coming(r) {
    const u = this.own; if (!u || u.onGround || u.alt > 2600) return null; let best = null;
    for (const end of [r.le, r.he]) { if (!ARR.includes(end)) continue; const E = runwayEnd(end), [s, d] = r.S(u.p), D = (E.sThr - s) * E.dir, q = Math.abs(d), turn = Math.abs(angDiff(u.hdg, E.hdg)); if (D < -200 || D > 42000 || q > 1200 + D * 0.7) continue; if (turn > 100 || (turn > 40 && q < 1500)) continue; const run = D + q * 0.6; if (!best || run < best.run) best = { r: r.id, run, D }; }
    return best;
  }
  // nobody on final comes closer to you than some three miles, in front or behind, whoever got there first: he is sent around
  // while there is room for it (looked at once a second)
  apart(dt) {
    if ((this.apT = (this.apT || 0) - dt) > 0) return; this.apT = 1; const u = this.own; if (!u || u.onGround || u.alt < 12) return;
    for (const a of this.ac) { if (a.state !== 'final' || a.d < 900) continue; const c = this.coming(a.E.r), up = Math.abs(a.alt - u.alt); if (!c) { if (dist(a.m, u.p) < 1800 && up < 200) this.goAround(a, 'near'); continue; } const gap = c.run - a.d; if (gap > 0 ? gap < 4600 && (c.run / Math.max(55, u.v || 72)) - (a.d / 72) < 62 : gap > -4200) this.goAround(a, 'near'); }
  }
  // exit, taxi route and gate, booked on the approach
  planArr(a) {
    const E = a.E, r = E.r, td = E.sThr + E.dir * 380, land = r.P(td, 0), block = this.blocker(a);
    let ex = rwyNodes[r.id].map((n) => ({ ...n, k: (n.s - td) * E.dir })).filter((n) => n.k > 950).sort((x, y) => x.k - y.k); if (!ex.length) ex = rwyNodes[r.id].map((n) => ({ ...n, k: (n.s - td) * E.dir })).filter((n) => n.k > 500).sort((x, y) => y.k - x.k);
    const S = this.freeStands().filter((s) => !this.ac.some((o) => o !== a && o.stand && dist(standOf.get(o.stand).stop, s.stop) < 75 && ['push', 'start', 'taxiIn'].includes(o.state))); if (!S.length) return false;
    for (const x of ex.slice(0, 16)) for (let t = 0; t < 2; t++) {
      const st = pick(S), ln = laneNodeOf(st), g = [{ id: ln }]; g.h = hdgOf(st.stop[0] - st.laneAt[0], st.stop[1] - st.laneAt[1]);
      const R = findRoute(x.id, g, { h0: E.hdg, block, maxTurn: 125 }); if (!R) continue;
      const pts = routePts(R); if (this.onWay(pts, 300)) continue; a.stand = st.id; a.exitS = x.k; this.setRoute(a, R, [land, ...pts, st.stop]); a.s = 0; return true;
    }
    return false;
  }

  // ------------------------------------------------------------------ runways
  // who is on (or about to touch) a runway. km: how close an arrival may be
  busyRwy(r, me, arr = 0) { if (this.isShut(r.id) && me && me.lock !== r.id && !me.lockX?.includes(r.id)) return 'atc'; return (this.ownRes === r.id ? 'you' : this.busyOwn(r) || this.crossOwn(r)) || this.busyAc(r, me, arr); }
  // you are about to take off from, or to land on, a runway that crosses this one
  crossOwn(r) { const u = this.own, q = this.ownRes && u && RUNWAYS.find((k) => k.id === this.ownRes); if (!q || !crossesAt(q, r) || u.gate) return null; const [s, d] = q.S(u.p); if (Math.abs(d) > 1500 || (u.onGround && Math.abs(d) > HOLD(q) + 30)) return null; const out = Math.max(-s, s - q.len, 0), x = crossesAt(q, r), f = fwd(u.hdg), to = (x - s) * (f[0] * q.u[0] + f[1] * q.u[1] > 0 ? 1 : -1); return out < 6500 && to > -80 && u.alt < 700 ? 'you' : null; }
  busyOwn(r) {
    const zone = HOLD(r) - 12, u = this.own;
    if (u) { if (onStrip(r, u.p, zone) && u.alt < 120 && !u.gate) return 'you';
      if (!u.onGround && u.alt < 900) for (const end of [r.le, r.he]) { const E = runwayEnd(end), [s, d] = r.S(u.p), D = (E.sThr - s) * E.dir; if (D > -200 && D < 9000 && Math.abs(d) < 60 + D * 0.12 && Math.abs(angDiff(u.hdg, E.hdg)) < 25) return 'you'; } }
    return null;
  }
  busyAc(r, me, arr = 0) {
    const zone = HOLD(r) - 12;
    for (const o of this.ac) { if (o === me) continue;
      if (o.lock === r.id || o.lockX?.includes(r.id)) return o;
      if (o.state === 'final' || o.state === 'goaround') { if (o.state === 'final' && o.E.r === r && o.d < arr) return o; continue; }
      if (o.state === 'parked' || o.alt > 90) continue; const f = fwd(o.hdg); for (const k of [WB, -6, -24]) if (onStrip(r, [o.m[0] + f[0] * k, o.m[1] + f[1] * k], zone - 6)) return o; }
    return null;
  }

  // ------------------------------------------------------------------ separation on the ground
  body(o) { const f = fwd(o.hdg), m = o.m, q = (a, b) => [m[0] + f[0] * a + f[1] * b, m[1] + f[1] * a - f[0] * b]; return [q(15, 0), q(2, 0), q(-10, 0), q(-22, 0), q(-4, 17), q(-4, -17)]; }
  // free distance ahead of the nose along its own path
  ahead(a, look) {
    let free = Infinity, who = null; const near = []; const nose = a.path.at(a.s);
    for (const o of this.ac) { if (o === a || o.state === 'parked' || o.alt > 3 || o.state === 'final' || o.state === 'goaround') continue; if (dist(o.m, nose) < look + 60) near.push([o, this.body(o)]); }
    if (this.own && this.own.alt < 5 && !this.own.gate && dist(this.own.p, nose) < look + 60) near.push(['you', this.body({ m: this.own.m, hdg: this.own.hdg })]);
    if (!near.length) return [free, who];
    for (let q = 4; q < look && free === Infinity; q += 6) { const sp = a.s + q; if (sp > a.path.len) break; const p = a.path.at(sp);
      for (const [o, B] of near) if (B.some((b, i) => dist(b, p) < (i < 4 ? 25 : 21))) { free = q; who = o; break; } }
    return [free, who];
  }
  // junctions ahead shared with another moving aircraft: the one further away holds short
  giveWay(a) {
    let stop = Infinity, who = null; if (!a.route) return [stop, who];
    const mine = a.route.filter((st) => st.s1 > a.s - 5 && st.s1 < a.s + 260);
    for (const o of this.ac) { if (o === a || !o.route || !o.path || !['taxi', 'taxiIn', 'rollout'].includes(o.state) || (o.holding && o.v < 0.1)) continue; if (dist(a.m, o.m) > 600) continue;
      let hit = null; for (const st of mine) { const ot = o.route.find((x) => x.node === st.node && x.s1 > o.s - 5 && x.s1 < o.s + 260); if (ot) { hit = [st, ot]; break; } } const key = a.id < o.id ? a.id + '|' + o.id : o.id + '|' + a.id;
      if (!hit) { this.yields.delete(key); continue; }
      const da = hit[0].s1 - a.s, dn = hit[1].s1 - o.s; let y = this.yields.get(key);
      // already one behind the other on the same edge: keeping the distance is enough
      const ea = a.route.find((x) => x.s1 >= a.s), eo = o.route.find((x) => x.s1 >= o.s); if (ea && eo && ea.edge === eo.edge) { this.yields.delete(key); continue; }
      if (!y || y.node !== hit[0].node) { let loser = o.state === 'rollout' ? a.id : a.state === 'rollout' ? o.id : da > dn || (da === dn && a.id > o.id) ? a.id : o.id; const dl = loser === a.id ? da : dn; if (dl < 40) loser = loser === a.id && dn > 60 ? o.id : loser === o.id && da > 60 ? a.id : loser; y = { node: hit[0].node, loser }; this.yields.set(key, y); const L = y.loser === a.id ? a : o; this.tell('giveway', L, L === a ? o : a); }
      if (y.loser === a.id && da - 52 < stop && da > 8) { stop = da - 52; who = o; } }
    return [stop, who];
  }

  // ------------------------------------------------------------------ rolling along a path
  // nose wheel on the line, main wheels trailing (a tractor-trailer curve)
  roll(a, dt, vmax) {
    a.v = clamp(a.v + clamp((vmax - a.v) * 1.6, -2.2, 0.7) * dt, 0, 90); if (vmax <= 0.02 && a.v < 0.15) a.v = 0;
    let left = a.v * dt; while (left > 0) { const h = Math.min(left, 0.6); left -= h; a.s = Math.min(a.path.len, a.s + h); this.trail(a); }
  }
  trail(a) { const n = a.path.at(a.s), dx = n[0] - a.m[0], dy = n[1] - a.m[1], l = Math.hypot(dx, dy) || 1; a.m = [n[0] - (dx / l) * WB, n[1] - (dy / l) * WB]; a.hdg = hdgOf(dx, dy); }
  curveSpeed(a, vmax) { let v = vmax; for (const q of [0, 8, 18, 32, 50]) { const s = a.s + q; if (s + 10 > a.path.len) break; const k = Math.abs(angDiff(a.path.hdg(Math.max(0, s - 5)), a.path.hdg(s + 10))) * RAD / 15; if (k > 0.002) v = Math.min(v, Math.sqrt(Math.max(3.2, 0.75 / k)) + q * 0.09); } return v; }
  taxi(a, dt, vmax) {
    let v = this.curveSpeed(a, vmax), why = null; const stopIn = (d, w) => { const x = d <= 1.5 ? 0 : Math.sqrt(2 * 0.7 * d) * 0.85; if (x < v) { v = x; why = w; } };
    a.holding = false; if (this.held(a)) stopIn(0, 'atc');
    if (a.holdS != null && !a.cleared) { stopIn(a.holdS - a.s, 'runway'); if (a.holdS - a.s < 4) a.holding = true; }
    for (const c of a.cross || []) { if (a.s > (a.holdS != null ? Math.min(c.clear, a.holdS - 8) : c.clear) && c.ok) { c.ok = 'done'; a.lockX = null; } if (c.ok === true && a.s < c.hold + 4 && a.v < 0.1 && (c.idle = (c.idle || 0) + dt) > 12) { c.ok = false; c.said = false; c.idle = 0; a.lockX = null; }   // cleared across, but he cannot get going: others may have the runway meanwhile
      if (c.ok) continue; const d = c.hold - a.s; if (d < -30) { c.ok = 'done'; continue; }
      if (d < 60 && !a.lockX && !(a.lock && !c.rs.some((r) => r.id === a.lock)) && !c.rs.some((r) => this.busyRwy(r, a, 5500))) { const [free] = this.ahead(a, Math.min(240, c.clear - a.s + 30)); if (free > c.clear - a.s) { if (!c.said) { c.said = true; this.tell('cross', a, c.r); } c.ok = true; a.lockX = c.rs.map((r) => r.id); continue; } } stopIn(d, 'crossing'); if (d < 6) a.holding = true; break; }
    const [free, who] = this.ahead(a, 110); if (free < Infinity) stopIn(free - GAP, who);
    if (!(a.push > 0)) { const [gw, w2] = this.giveWay(a); if (gw < Infinity) stopIn(gw, w2); }
    if (a.state === 'taxiIn') stopIn(a.path.len - a.s + 1.2, 'gate');
    a.why = why; this.roll(a, dt, v);
    a.stuck = a.v < 0.1 && why && why !== 'runway' && why !== 'crossing' && why !== 'gate' && why !== 'you' && why !== 'atc' ? a.stuck + dt : 0;
    if (a.push > 0) a.push -= dt; if (why === 'you' && a.v < 0.1 && this.own?.still > 12 && !this.detour(a) && a.state === 'taxiIn' && this.own.still > 20 && a.E && Math.abs(a.E.r.S(a.m)[1]) < HOLD(a.E.r) + 10 && !this.busyRwy(a.E.r, a, 4000) && this.nextExit(a)) { a.state = 'rollout'; a.lock = a.E.r.id; }   // nose to nose with you just off the runway: he goes back on it and takes another exit
    if (a.stuck > 45) { for (const [k, y] of this.yields) if (y.loser === a.id && k.split('|').includes(String(a.id))) y.loser = +k.split('|').find((x) => +x !== a.id); if (a.stuck > 70 && a.stuck < 70 + dt * 1.5) a.push = 12; if (a.stuck > 80 && a.stuck < 80 + dt * 1.5) this.detour(a); if (a.stuck > 100 && this.own && dist(a.m, this.own.p) > 1800) { a.state = 'done'; this.stats.removed++; } if (a.stuck > 150 && (!this.own || dist(a.m, this.own.p) > 700)) { a.state = 'done'; this.stats.removed++; } }
  }

  // ------------------------------------------------------------------ one step
  step(dt, own = null) {
    dt = Math.min(dt, 0.25); this.t += dt;
    if (own) { const f = fwd(own.hdg), still = this.own && dist(this.own.p, own.p) < 0.05 ? this.own.still + dt : 0; const g = standOf.get(OWN_STAND); this.own = { ...own, still, m: [own.p[0] - f[0] * WB, own.p[1] - f[1] * WB], gate: !!g && own.alt < 5 && dist(own.p, g.stop) < 12 }; } else this.own = null;
    if ((this.nextArr -= dt) < 0) { const sealed = this.busyRwy(runwayEnd(ARR[0]).r, null) === 'you'; this.nextArr = !sealed && this.ac.filter((a) => a.kind === 'arr' && a.state !== 'parked').length < 4 && this.addArrival() ? (ARR.some((e) => DEP.some((d) => runwayEnd(d).r === runwayEnd(e).r)) ? rr(215, 290) : rr(120, 185)) : 25; }
    if (this.ac.filter((a) => a.kind === 'dep').length < 5 && this.ac.length < this.N - 2) this.addParked(rr(60, 240));
    this.apart(dt); for (const a of this.ac) this.move(a, dt);
    this.ac = this.ac.filter((a) => a.state !== 'done');
  }
  move(a, dt) {
    switch (a.state) {
      case 'parked': {
        if ((a.wait -= dt) > 0) break; a.wait = rr(6, 12);
        const out = this.ac.filter((o) => o.kind === 'dep' && ['push', 'start', 'taxi', 'lineup'].includes(o.state)); if (out.length >= 4 || out.some((o) => o.state === 'push' && dist(o.m, a.m) < 220)) break;
        if (this.ac.some((o) => o.state === 'final' && !o.path)) break;   // an arrival still waiting for its exit and gate goes first
        const P = this.planDep(a); if (!P) break; if (!this.pushClear(a, P)) break;
        a.E = P.E; a.ownRwy = P.E.r.id; a.pushPath = P.push; a.ps = 0; a.state = 'push'; const R = P.R;
        this.setRoute(a, R, P.pts); a.s = 0; const r = a.E.r; let h = a.path.len; while (h > 0 && Math.abs(r.S(a.path.at(h))[1]) < HOLD(r)) h -= 4; a.holdS = h; a.cleared = false; a.pause = 8; this.tell('push', a); break; }
      case 'push': {   // the tail leads: main wheels along the push line, towed at walking pace
        if (this.held(a)) { a.v = 0; break; } if (a.pause > 0) { a.pause -= dt; break; }
        const L = a.pushPath.len; a.v = Math.min(a.v + 0.3 * dt, Math.max(0.25, Math.min(1.9, (L - a.ps) * 0.25))); if (this.own && !this.own.gate && this.own.alt < 5 && dist(this.own.m, a.m) < 62) a.v = 0;
        a.ps = Math.min(L, a.ps + a.v * dt); a.m = a.pushPath.at(a.ps); const want = (a.pushPath.hdg(a.ps) + 180) % 360; a.hdg = (a.hdg + clamp(angDiff(a.hdg, want), -5 * dt, 5 * dt) + 360) % 360;
        if (a.ps >= L - 0.05 && Math.abs(angDiff(a.hdg, want)) < 1) { a.v = 0; a.state = 'start'; a.wait = rr(35, 60); a.s = a.path.nearest([a.m[0] + fwd(a.hdg)[0] * WB, a.m[1] + fwd(a.hdg)[1] * WB]); } break; }
      case 'start': if ((a.wait -= dt) < 0) { a.state = 'taxi'; a.stand = null; a.pause = 9; this.tell('taxi', a); } break;
      case 'taxi': {
        if (a.pause > 0) { a.pause -= dt; a.v = 0; break; }
        this.taxi(a, dt, 10); if (!a.toTwr && a.holdS - a.s < 420) { a.toTwr = true; this.tell('toTower', a); }
        if (a.holding && a.holdS - a.s < 4 && a.v < 0.3) { if (!a.held) this.tell('ready', a); a.held = (a.held || 0) + dt; const r = a.E.r; if (a.held > 4 && !this.held(a) && this.t - (this.lastDep[r.id] ?? -999) > 75 && !this.busyRwy(r, a, 7500)) { a.cleared = true; a.lock = r.id; a.state = 'lineup'; a.pause = 5; this.tell('lineup', a); this.lastDep[r.id] = this.t; const E = a.E, n = a.path.at(a.path.len), s0 = r.S(n)[0]; this.setRouteRwy(a, s0); } } break; }
      case 'lineup': {
        if (a.pause > 0) { a.pause -= dt; a.v = 0; break; }
        const v = this.curveSpeed(a, 7); this.roll(a, dt, v); if (Math.abs(angDiff(a.hdg, a.E.hdg)) < 0.8 && Math.abs(a.E.r.S(a.m)[1]) < 1.5) { a.wait = (a.wait2 = (a.wait2 || 0) + dt); if (a.wait2 > 0.5 && !a.tko) { a.tko = true; this.tell('takeoff', a); } if (a.wait2 > (a.noWait ? 2 : 7)) { a.state = 'takeoff'; a.hdg = a.E.hdg; } } break; }
      case 'takeoff': {
        const r = a.E.r, f = fwd(a.E.hdg); a.v += (a.v < 78 ? 2.2 : 1.0) * dt * (a.v > 95 ? 0 : 1); if (a.v > 74) { a.pitch = Math.min(12, a.pitch + 2.8 * dt); if (a.pitch > 6) { a.climb = Math.min(13, (a.climb || 0) + 3.2 * dt); a.alt += a.climb * dt; } }
        const d = r.S(a.m)[1]; a.m = [a.m[0] + f[0] * a.v * dt - r.n[0] * d * Math.min(1, dt), a.m[1] + f[1] * a.v * dt - r.n[1] * d * Math.min(1, dt)];
        if (a.alt > 260 && !a.gone) { a.gone = true; this.tell('airborne', a); } if (a.lock && a.alt > 60) { a.lock = null; this.lastDep[r.id] = this.t - 30; } if (a.alt > 1500) { a.state = 'done'; this.stats.dep++; } break; }
      case 'final': {
        const r = a.E.r; if (!a.path && (a.try = (a.try || 0) - dt) < 0) { a.try = 3; this.planArr(a); }
        if (a.d < 1900 && a.d > 250 && (!a.path || (a.d < 900 && this.busyRwy(r, a)))) { this.goAround(a); break; }
        if (a.d < 3000 && a.path && !a.lock && !this.busyRwy(r, a)) a.lock = r.id;
        if (a.d < 9500 && a.d > 1000 && a.path && !a.ldg && !this.busyRwy(r, a, a.d - 1)) { a.ldg = true; this.tell('land', a); }
        a.v = a.d < 60 ? Math.max(66, a.v - 1.5 * dt) : a.v; a.d -= a.v * dt; a.m = [a.thr[0] - a.dir[0] * a.d, a.thr[1] - a.dir[1] * a.d];
        const gs = Math.tan(3 * RAD) * Math.max(0, a.d + 300); a.alt = a.d > -120 ? gs : Math.max(0, a.alt - Math.max(0.7, a.alt * 0.45) * dt); a.pitch = a.d < 100 ? Math.min(5, a.pitch + 1.2 * dt) : 2.5;
        if (a.alt < 0.05) { a.alt = 0; a.state = 'rollout'; a.lock = r.id; const f = fwd(a.hdg); a.s = a.path.nearest([a.m[0] + f[0] * WB, a.m[1] + f[1] * WB]); this.stats.arr++; } break; }
      case 'goaround': { a.pitch = Math.min(10, a.pitch + 3 * dt); a.climb = Math.min(11, (a.climb ?? -3) + 3 * dt); a.alt += a.climb * dt; a.v = Math.min(85, a.v + 1.2 * dt); if (a.off) { a.hdg = (a.hdg + clamp(angDiff(a.hdg, a.off), -3 * dt, 3 * dt) + 360) % 360; a.dir = fwd(a.hdg); } a.m = [a.m[0] + a.dir[0] * a.v * dt, a.m[1] + a.dir[1] * a.v * dt]; if (a.alt > 1100 && !(this.own && dist(a.m, this.own.p) < 2500)) a.state = 'done'; break; }
      case 'rollout': {
        a.pitch = Math.max(0, a.pitch - 1.6 * dt); const r = a.E.r, nose = a.path.at(a.s), ex = this.exitDist(a);
        const vt = ex > 0 ? Math.sqrt(100 + 2 * 1.9 * Math.max(0, ex - 45)) : 99; let v = Math.min(a.v, vt, 70); const dec = a.v > 28 ? 2.3 : 2.0; if (ex > 0) { const need = Math.min(vt, Math.max(ex > 500 ? 38 : 24, a.v - dec * dt)); v = need; }
        else v = this.curveSpeed(a, 10);
        if (this.own?.onGround && a.route && (ex > 60 ? this.onWay(routePts(a.route), 300) : ex <= 60 && a.v < 0.1 && (Math.abs(r.S(nose)[1]) < r.w / 2 + 6 || (a.jam = (a.jam || 0) + dt) > 25) && this.onWay(routePts(a.route), 300)) && this.nextExit(a)) break;
        const [free] = this.ahead(a, 200); if (free < 200) v = Math.min(v, Math.sqrt(Math.max(0, 2 * 1.5 * (free - GAP)))); if (ex > 0) { a.v = v; a.s = Math.min(a.path.len, a.s + a.v * dt); this.trail(a); } else this.roll(a, dt, v);
        const f = fwd(a.hdg), tail = [a.m[0] - f[0] * 24, a.m[1] - f[1] * 24]; if (Math.abs(r.S(nose)[1]) > 45 && Math.abs(r.S(tail)[1]) > r.w / 2 + 25) { a.lock = null; a.state = 'taxiIn'; this.tell('vacated', a); } break; }
      case 'taxiIn': {
        this.taxi(a, dt, 10); if (a.path.len - a.s < 0.8 && a.v < 0.5) { const s = standOf.get(a.stand), f = fwd(s.hdg), T = [s.stop[0] - f[0] * WB, s.stop[1] - f[1] * WB]; a.dock = { m: a.m, h: a.hdg, T, H: s.hdg, k: 0 }; a.state = 'dock'; a.v = 0; } break; }
      case 'dock': { const D = a.dock; D.k = Math.min(1, D.k + dt / 9); const e = D.k * D.k * (3 - 2 * D.k); a.hdg = (D.h + angDiff(D.h, D.H) * e + 360) % 360; a.m = [lerp(D.m[0], D.T[0], e), lerp(D.m[1], D.T[1], e)]; if (D.k >= 1) { a.state = 'parked'; a.kind = 'dep'; a.wait = rr(260, 620); a.route = a.path = a.lock = null; a.cross = null; a.E = null; a.ownRwy = null; a.holdS = null; a.cleared = false; a.held = 0; a.wait2 = 0; a.toTwr = a.tko = a.gone = a.ldg = a.noWait = false; } break; }
    }
  }
  // how far to where he really turns off. (Some routes follow the runway for a while first: he does not crawl along it)
  exitDist(a) { const r = a.E.r, E = a.E; if (a.offR !== a.route) { a.offR = a.route; const off = a.route.find((st) => Math.abs(r.S(NET.nodes[st.to].p)[1]) > r.w / 2 + 4) || a.route[0]; a.offS = r.S(NET.nodes[off.from].p)[0]; } const [s] = r.S(a.path.at(a.s)); return (a.offS - s) * E.dir - 34; }
  // line up: the entry taxiway, then the runway centreline
  setRouteRwy(a, s0) { const r = a.E.r, E = a.E; const cur = a.s, P = a.path; const pts = P.p.filter((_, i) => P.cum[i] > cur + 1); a.path = new Path([P.at(cur), ...pts, r.P(s0 + E.dir * 70, 0), r.P(s0 + E.dir * 400, 0)]); a.s = 0; a.route = null; a.cross = null; }
  goAround(a, why = null) { this.tell('goaround', a, why || this.busyRwy(a.E.r, a)); if (why === 'near' || why === 'atc') a.off = (a.E.hdg + (a.id % 2 ? 60 : 300)) % 360; a.state = 'goaround'; a.lock = a.path = a.route = a.stand = null; this.stats.goAround++; }
  // push-back only with nobody coming along the lane, nobody pushing next door and you well clear
  pushClear(a, P) {
    const Z = []; for (let q = 0; q <= P.push.len; q += 10) Z.push(P.push.at(q));
    if (this.own && !this.own.gate && this.own.alt < 5 && Z.some((z) => dist(z, this.own.m) < 115)) return false; if (this.own && this.own.gate && Z.some((z) => dist(z, this.own.m) < 30)) return false;
    for (const o of this.ac) { if (o === a) continue; if (o.state === 'parked') continue; if (o.alt < 3 && o.state !== 'final' && Z.some((z) => dist(z, o.m) < 90)) return false;
      if (o.path && !['lineup', 'takeoff'].includes(o.state) && !(o.state === 'final' && o.d > 5000)) { const s0 = o.state === 'final' ? 0 : o.s; for (let q = s0; q < Math.min(o.path.len, s0 + (o.state === 'final' ? 1e9 : 420)); q += 15) { const p = o.path.at(q); if (Z.some((z) => dist(z, p) < 42)) return false; } } }
    return true;
  }
}
const lerp = (a, b, t) => a + (b - a) * t;
