// The controllers' eyes. They look at the same airport you do (src/world/trafficSim.js): where every aircraft is, who is
// on or about to touch each runway, who waits where, the wind and the rain. Two jobs:
//  - the radio you overhear is real: every push, taxi, crossing, line-up, take-off and landing is cleared on the
//    frequency as the simulation decides it, to the aircraft that then does it;
//  - the questions atcBrain.js asks before it answers you (is the runway free, who is ahead, which way to taxi...).
import { AtcGen, crewVoice, dig, rwy, freq, S, GROUND, TOWER, DEPARTURE } from './atcPhrases.js';
import { crossesAt, HOLD, Path, findRoute, routePts, entries, laneNodeOf, standOf, rwyNodes, fwd, hdgOf, angDiff } from '../world/trafficSim.js';
import { NET, STANDS, RUNWAYS, OWN_STAND, runwayEnd, runway, DEP, ARR, PLACE, routeNames, APT, onAirport } from '../world/airport.js';

let US; onAirport(() => { US = PLACE.style === 'us'; });
const NM = 1852, RAD = Math.PI / 180;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]), pick = (a) => a[(Math.random() * a.length) | 0], chance = (p) => Math.random() < p;
const NATO = Object.fromEntries('Alpha Bravo Charlie Delta Echo Foxtrot Golf Hotel India Juliet Kilo Lima Mike November Oscar Papa Quebec Romeo Sierra Tango Uniform Victor Whiskey X-ray Yankee Zulu'.split(' ').map((w) => [w[0], w]));
export const twy = (n) => S(/^[A-Z]{1,2}\d*$/.test(n) ? n.replace(/^([A-Z]+)(\d*)$/, (_, l, d) => [...l].map((c) => NATO[c]).join(' ') + (d ? ' ' + dig(d).slice(1, -1) : '')) : n.replace(/ (\d+)$/, (_, d) => ' ' + dig(d).slice(1, -1)));
const COMPASS = ['north', 'north east', 'east', 'south east', 'south', 'south west', 'west', 'north west'];
export const compass = (h) => COMPASS[Math.round((((h % 360) + 360) % 360) / 45) % 8];
export const cardinal = (h) => ['north', 'east', 'south', 'west'][Math.round((((h % 360) + 360) % 360) / 90) % 4];
const MILES = ['less than one', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
export const miles = (m) => MILES[Math.max(0, Math.min(10, Math.round(m / NM)))] + (m < 1.5 * NM && m >= 0.5 * NM ? ' mile' : ' miles');
const fin = AtcGen.fin;

// where a runway is entered from a taxiway asked for by name (an intersection take-off), with enough of it left for an A320
const goalsAt = (E, name) => NET.nodes.map((n) => { const [s, d] = E.r.S(n.p); return { id: n.id, along: (s - E.sStart) * E.dir, d: Math.abs(d), n }; }).filter((g) => g.d < 8 && g.along > -130 && E.r.len - g.along > 1500 && g.n.edges.some((e) => String(NET.edges[e].name || '').replace(/ ?\d+$/, '') === name && NET.edges[e].kind !== 'runway')).map((g) => ({ id: g.id, cost: 0, left: E.r.len - g.along }));
export class Control {
  // env(): { from, kt, gust, vis (km), base (m), mmh, wet 0..1 }
  constructor(sim, gen, env) { this.gen = gen; this.env = env; this.ids = new WeakMap(); this.attach(sim); }
  // the traffic he looks at. An airport's traffic starts afresh when it is built (handover.js), so this is asked for again: a
  // controller left with the last airport's list would be blind here, and the aircraft here would not know of you
  attach(sim) { if (this.sim === sim) return; if (this.sim && this.sim.on === this.ear) this.sim.on = null; this.sim = sim; this.q = { ground: [], tower: [], approach: [] }; this.exits = null; this.ear = (ev, a, x) => this.heard(ev, a, x); sim.on = this.ear; }

  // ------------------------------------------------------------------ who is who
  id(a) {
    let i = this.ids.get(a); if (i) return i;
    const used = new Set(this.sim.ac.map((o) => this.ids.get(o)?.say)); let cs; do cs = this.gen.callsign(); while (used.has(cs.say));
    i = { say: cs.say, name: cs.name, crew: crewVoice(cs.grp), type: a.id % 2 ? 'A three twenty' : 'seven three seven' }; this.ids.set(a, i); return i;
  }
  who(a) { const i = this.id(a); return `${S(i.name)} ${S(i.type)}`; }
  windNow() { const e = this.env(); return { d: ((Math.round(e.from / 10) * 10 + 359) % 360) + 1, kt: Math.round(e.kt), gust: Math.round(e.gust || 0) }; }
  wind() { const w = this.windNow(); if (w.kt < 3) return 'wind calm'; const d = dig(String(w.d).padStart(3, '0')); return US ? `wind ${d} at ${dig(w.kt)}${w.gust > 6 ? ` gusts ${dig(w.kt + w.gust)}` : ''}` : `wind ${d} degrees, ${dig(w.kt)} knots`; }
  // tailwind on a runway end, knots (negative: a headwind)
  tail(end) { const w = this.windNow(), E = runwayEnd(end); return -Math.cos((w.d - E.hdg) * RAD) * w.kt; }

  // ------------------------------------------------------------------ the radio you overhear: real clearances, as they are given
  put(st, a, kind, lines, keep = 22) { const i = this.id(a); this.q[st].push({ t: performance.now(), keep: keep * 1000, a, kind, crew: i.crew, lines: lines.map(([w, t]) => [w, fin(t)]) }); if (this.q[st].length > 6) this.q[st].shift(); }
  next(st) {   // the next thing said on this frequency, or null (a quiet moment)
    const q = this.q[st]; while (q.length) { const x = q.shift(); if (performance.now() - x.t < x.keep) return x; } return null;
  }
  // a quiet moment on Ground: an aircraft still at its gate picks up its clearance
  idle(st) {
    if (st !== 'ground') return null; const L = this.sim.ac.filter((a) => a.state === 'parked' && !this.id(a).clr); if (!L.length) return null; const a = pick(L), i = this.id(a), c = i.say, e = rwy(DEP[0]); i.clr = true;
    const to = S(pick(PLACE.style === 'us' ? ['Boston', 'Chicago', 'Miami', 'Los Angeles', 'Atlanta', 'Seattle'] : PLACE.icao === 'WSSS' ? ['Bangkok', 'Hong Kong', 'Jakarta', 'Perth', 'Tokyo'] : ['Mumbai', 'Bengaluru', 'Goa', 'Chennai', 'Dubai'])), [fx, n, l] = this.gen.sid(), sid = `${fx} ${dig(n)}${l ? ' ' + l : ''} departure`, sq = dig([1, 2, 3, 4].map(() => (Math.random() * 8) | 0).join('')), alt = US ? 'five thousand' : 'six thousand feet';
    return { a, kind: 'clr', crew: i.crew, lines: [['plt', `${PLACE.ground}, ${c}, ${this.gen.stand(a.stand)}, request clearance to ${to}`], ['atc', `${c}, cleared to ${to}, ${sid}, runway ${e}, climb and maintain ${alt}, squawk ${sq}`], ['plt', `Cleared to ${to}, ${sid}, ${alt}, squawk ${sq}, ${c}`], ['atc', `${c}, readback correct`]].map(([w, t]) => [w, fin(t)]) };
  }
  names(a) { return a.route ? routeNames(a.route).map(twy) : []; }
  heard(ev, a, x) {
    const i = this.id(a), c = i.say, G = PLACE.ground, T = PLACE.tower, r = a.E?.end && rwy(a.E.end); const A = (t) => ['atc', t], P = (t) => ['plt', t];
    if (ev === 'push') {
      const face = cardinal(a.pushPath.hdg(a.pushPath.len) + 180), g = this.gen.stand(a.stand);
      this.put('ground', a, ev, [P(`${pick([G, 'Ground'])}, ${c}, ${g}, ` + pick(['request push back and start up', 'ready for push and start'])), A(`${c}, ` + pick([`push back and start up approved, facing ${face}`, `push and start approved, face ${face}, expect runway ${r}`])), P(pick([`Push back and start approved, facing ${face}, ${c}`, `Push and start, face ${face}, ${c}`]))]);
    } else if (ev === 'taxi') {
      const n = this.names(a), via = n.length ? ` via ${n.join(', ')}` : '', xs = a.cross?.[0], hs = xs ? `, hold short of runway ${rwy(this.near(xs.r, a.m))}` : '';
      this.put('ground', a, ev, [P(`${pick(['Ground', G])}, ${c}, ` + pick(['request taxi', 'ready to taxi'])), A(US ? `${c}, runway ${r}, taxi${via}${hs}` : `${c}, taxi to holding point runway ${r}${via}${hs}`), P((US ? `Runway ${r}, taxi${via}` : `Holding point runway ${r}${via}`) + `${hs}, ${c}`)]);
    } else if (ev === 'giveway') {
      const key = Math.min(a.id, x.id) + '|' + Math.max(a.id, x.id); this.gaveT ??= new Map(); if (performance.now() - (this.gaveT.get(key) ?? -1e9) < 120000) return; this.gaveT.set(key, performance.now());
      if (x.state === 'rollout' || a.state === 'rollout' || a.why === 'crossing') return; const w = this.who(x), side = this.side(a.m, a.hdg, x.m);
      this.put('ground', a, ev, [A(`${c}, give way to the ${w} ${side}`), P(pick([`Give way to the ${S(this.id(x).name)}, ${c}`, `Traffic in sight, giving way, ${c}`]))], 10);
    } else if (ev === 'cross') {
      const e = rwy(this.near(x, a.m)); this.put(a.kind === 'arr' ? 'ground' : 'ground', a, ev, [A(`${c}, cross runway ${e}`), P(`Cross runway ${e}, ${c}`)], 10);
    } else if (ev === 'toTower') this.put('ground', a, ev, [A(`${c}, ` + pick([`contact Tower ${freq(TOWER)}`, `monitor Tower ${freq(TOWER)}`]) + `, ${this.gen.bye()}`), P(`${freq(TOWER, true)}, ${c}, ${this.gen.pbye()}`)]);
    else if (ev === 'ready') {
      const u = this.user(a.E.r, 7500, a); if (!u && !chance(0.4)) return; const why = u ? this.reason(u, a.E.end) : null;
      this.put('tower', a, ev, [P(`${pick([T, 'Tower'])}, ${c}, ` + (US ? `holding short runway ${r}, ready` : `holding point runway ${r}, ready for departure`)), A(why ? `${c}, ${T}, hold short runway ${r}, ${why}` : `${c}, ${T}, roger, number one`), ...(why ? [P(`Hold short ${r}, ${c}`)] : [])], 14);
    } else if (ev === 'lineup') this.put('tower', a, ev, [A(`${c}, runway ${r}, line up and wait`), P(pick([`Line up and wait runway ${r}, ${c}`, `Lining up ${r}, ${c}`]))], 14);
    else if (ev === 'takeoff') this.put('tower', a, ev, [A(`${c}, ${this.wind()}, runway ${r}, cleared for take off`), P(pick([`Cleared for take off runway ${r}, ${c}`, `Cleared take off ${r}, ${c}`]))], 14);
    else if (ev === 'final') { const n = this.sequence(a); this.put('tower', a, ev, [P(`${T}, ${c}, ` + pick([`established I L S runway ${r}`, `${miles(a.d)} final runway ${r}`])), A(`${c}, ${T}, continue approach, number ${dig(n)}, ${this.wind()}`), P(`Continue approach, ${c}`)], 18); }
    else if (ev === 'land') this.put('tower', a, ev, [A(`${c}, ${this.wind()}, runway ${r}, cleared to land`), P(pick([`Cleared to land runway ${r}, ${c}`, `Cleared to land ${r}, ${c}`]))], 25);
    else if (ev === 'goaround') { const w = x === 'near' ? 'traffic ahead of you on the approach' : x === 'atc' ? 'priority traffic has the runway' : x === 'you' ? 'traffic on the runway' : x ? 'preceding traffic has not vacated' : 'no stand available'; this.q.tower.length = 0; this.put('tower', a, ev, [A(`${c}, go around, I say again, go around, ${w}`), P(`Going around, ${c}`), A(`${c}, climb ${US ? 'and maintain two thousand' : 'four thousand feet'}, runway heading`), P(`Runway heading, climbing, ${c}`)]); }
    else if (ev === 'vacated') {
      const st = this.gen.stand(a.stand), n = this.names(a), via = n.length ? ` via ${n.join(', ')}` : '', v = n[0];
      this.put('ground', a, ev, [P(`${pick([G, 'Ground'])}, ${c}, clear of runway ${r}${v ? ` on ${v}` : ''}`), A(`${c}, taxi to ${st}${via}`), P(`${st}${via}, ${c}`)]);
    } else if (ev === 'airborne') this.put('tower', a, ev, [A(`${c}, contact Departure ${freq(DEPARTURE)}, ${this.gen.bye()}`), P(`${freq(DEPARTURE, true)}, ${c}, ${this.gen.pbye()}`)]);
    if (ev === 'airborne') { const alt = US ? 'five thousand' : 'six thousand feet'; this.put('approach', a, ev, [P(`Departure, ${c}, passing one thousand two hundred`), A(`${c}, radar contact, climb and maintain ${alt}`), P(`Climb ${alt}, ${c}`)], 40); }
  }

  // ------------------------------------------------------------------ what the controller sees
  // the runway end nearest to a point: how a runway is named to someone about to cross it
  near(r, p) { return r.S(p)[0] < r.len / 2 ? r.le : r.he; }
  side(p, hdg, q) { const b = angDiff(hdg, hdgOf(q[0] - p[0], q[1] - p[1])); return Math.abs(b) < 30 ? 'ahead' : Math.abs(b) > 140 ? 'behind you' : b < 0 ? 'on your left' : 'on your right'; }
  finals(r) { return this.sim.ac.filter((a) => a.state === 'final' && (!r || a.E.r === r)).sort((x, y) => x.d - y.d); }
  sequence(a) { return 1 + this.finals(a.E.r).filter((o) => o !== a && o.d < a.d).length; }
  // who else has the runway (not you), with landings closer than `arr` metres
  user(r, arr, me = null) {
    for (const o of this.sim.ac) { if (o === me) continue; if (o.lock === r.id || o.lockX?.includes(r.id)) return o;
      if (o.state === 'final') { if (o.E.r === r && o.d < arr) return o; continue; } if (o.state === 'goaround' || o.state === 'parked' || o.alt > 90) continue;
      // on it, or not yet clear of it with the tail. Beside it, on a taxiway next to it or at its holding point, he is not in your way
      const f = fwd(o.hdg); for (const k of [16, 0, -21]) { const [s, d] = r.S([o.m[0] + f[0] * k, o.m[1] + f[1] * k]); if (s > -60 && s < r.len + 60 && Math.abs(d) < r.w / 2 + 14) return o; } }
    // a runway that crosses this one: somebody rolling on it, or about to touch down
    for (const q of RUNWAYS) if (q !== r && crossesAt(r, q)) for (const o of this.sim.ac) if (o !== me && o.E?.r === q && ((o.state === 'takeoff' && o.alt < 60) || (o.state === 'lineup' && o.tko) || (o.state === 'rollout' && o.v > 12) || (o.state === 'final' && o.d < 2200))) { const [s] = q.S(o.m), k = (crossesAt(q, r) - s) * o.E.dir; if (o.state === 'final' || k > -60) return o; }
    return null;
  }
  // that aircraft, as a reason to wait
  reason(o, end, crossing = false) {
    const ah = crossing ? '' : ' ahead of you';
    if (!o) return null; const w = this.who(o);
    switch (o.state) {
      case 'final': return `landing traffic, ${w} on ${miles(o.d)} final`;
      case 'rollout': case 'taxiIn': return `the ${w} just landed is still vacating`;
      case 'lineup': return `the ${w} is lined up${ah}`;
      case 'takeoff': return `the ${w} is departing${ah}`;
      case 'taxi': return `the ${w} is crossing the runway`;
      default: return `traffic on the runway, ${w}`;
    }
  }
  // aircraft waiting for the same runway before you
  waiting(r, since) { return this.sim.ac.filter((a) => a.state === 'taxi' && a.E?.r === r && (a.held || 0) > since); }
  // departures already rolling to the same runway, nearer to it than `left` metres of taxiing
  aheadFor(r, left) { return this.sim.ac.filter((a) => a.state === 'taxi' && a.E?.r === r && a.holdS - a.s < left).sort((x, y) => (y.holdS - y.s) - (x.holdS - x.s)); }
  sinceDep(r) { return this.sim.t - (this.sim.lastDep[r.id] ?? -999); }

  // can this runway end be used? -> { end, ok, why, note }
  judge(end, landing = false, force = false) {
    const r = runway(end); if (!r) return { ok: false, why: `there is no runway ${rwy(end)} at ${PLACE.name}` };
    const E = runwayEnd(end), t = this.tail(E.end), use = landing ? ARR : DEP, active = [...DEP, ...ARR];
    if (r.len < 1700) return { ok: false, end: E.end, why: `runway ${rwy(E.end)} is too short for you` };
    if (use.includes(E.end)) return { ok: true, end: E.end };
    const opp = E.fromLe ? r.he : r.le;
    if (t > 10) return { ok: false, end: E.end, why: `you would have ${dig(Math.round(t))} knots of tailwind` };
    if (active.includes(opp)) {   // against the flow: possible when nobody is coming the other way, and then the others are kept off it
      const L = this.sim.ac.filter((a) => (a.state === 'final' && a.E.r === r && a.d < 22000) || (['lineup', 'takeoff', 'goaround'].includes(a.state) && a.E?.r === r)), last = L.filter((a) => a.state === 'final').at(-1);
      if (!L.length || force) { if (force) for (const a of L) this.sim.breakOff(a); return { ok: true, end: E.end, against: true, note: `that is against the flow, I am stopping the traffic for runway ${rwy(opp)}` }; }
      const far = L.reduce((m, a) => Math.max(m, a.d || 0), 0), min = Math.max(1, Math.round((far / 72 + 60) / 60));
      return { ok: false, end: E.end, min, why: `${rwy(opp)} is in use and ${last ? `${this.who(last)} is coming the other way on ${miles(last.d)} final` : `${this.who(L[0])} is departing the other way`}, it could work in about ${dig(min)} ${min > 1 ? 'minutes' : 'minute'}` };
    }
    const f = this.finals(r).length; return { ok: true, end: E.end, note: f || active.includes(E.end) ? (landing ? 'expect a departure ahead of you' : 'expect a short delay for landing traffic') : '' };
  }
  // which runway end did the pilot say? "two two right" -> '22R'; "22" -> the parallel in use, else the first
  runwayOf(num, side) {
    const all = RUNWAYS.flatMap((r) => [r.le, r.he]), n = +num, L = all.filter((e) => parseInt(e) === n && (!side || e.endsWith(side)));
    if (!L.length) return null; return L.find((e) => DEP.includes(e) || ARR.includes(e)) || L[0];
  }

  // ------------------------------------------------------------------ taxi routes for you, from wherever you are
  // -> { names, pts, holdS, len, cross:[{id,end,hold,clear}], end }
  taxiTo(p, hdg, end, via = {}) {
    const E = runwayEnd(end), r = E.r; let goals = entries(E); if (!goals.length) goals = this.sideEntries(E);
    if (via.entry) { const g = goalsAt(E, via.entry); if (!g.length) return null; goals = g; } return this.plan(p, hdg, goals, r, E, [], via);
  }
  // some mapped entries stop at the runway's edge, or leave a little less than the traffic likes: good enough for you
  sideEntries(E) {
    const L = NET.nodes.map((n) => { const [s, d] = E.r.S(n.p); return { id: n.id, along: (s - E.sStart) * E.dir, d: Math.abs(d), n }; }).filter((g) => g.d < 42 && g.along > -130 && E.r.len - g.along > 1650 && g.n.edges.some((e) => !['runway', 'stand'].includes(NET.edges[e].kind)));
    const m = Math.min(...L.map((g) => g.along)); return L.filter((g) => g.along < m + 150).map((g) => ({ id: g.id, cost: Math.max(0, g.along) * 1.6 + g.d }));
  }
  freeStand(p) {   // back to your own gate if it is yours still, else the nearest free one
    const own = STANDS.find((s) => s.id === OWN_STAND); return own || this.sim.freeStands().sort((a, b) => dist(a.stop, p) - dist(b.stop, p))[0] || STANDS[0];
  }
  taxiToStand(p, hdg, id) { const st = standOf.get(id), g = [{ id: laneNodeOf(st) }]; const P = this.plan(p, hdg, g, null, null, [st.stop]); if (P) P.stand = id; return P; }
  // the taxiways he stands on or beside, and along them to either end: a route starts there, never straight across stands and grass
  joins(p, hdg) {
    const L = []; for (const e of NET.edges) { if (e.kind === 'stand' || e.kind === 'runway') continue; let b = null, s = 0; for (let i = 1; i < e.pts.length; i++) { const a = e.pts[i - 1], q = e.pts[i], dx = q[0] - a[0], dy = q[1] - a[1], l = Math.hypot(dx, dy), t = clamp(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (l * l || 1), 0, 1), x = [a[0] + dx * t, a[1] + dy * t], d = dist(x, p); if (!b || d < b.d) b = { e, i, x, d, s: s + l * t }; s += l; } if (b && b.d < 75) L.push(b); }
    const m = Math.min(...L.map((b) => b.d)), out = []; for (const b of L.filter((q) => q.d < m + 6)) for (const fwdWay of [true, false]) {
      const P = b.e.pts, pre = fwdWay ? P.slice(b.i) : P.slice(0, b.i).reverse(), pts = [b.x, ...pre].filter((q, i, A) => dist(q, i ? A[i - 1] : p) > 2), n = NET.nodes[fwdWay ? b.e.b : b.e.a], run = fwdWay ? b.e.len - b.s : b.s, a = b.x, z = pre[0] || n.p, out0 = dist(a, z) > 4 ? hdgOf(z[0] - a[0], z[1] - a[1]) : hdg, u = P.at(fwdWay ? -2 : 1), w = n.p, turn = Math.abs(angDiff(hdg, out0));
      out.push({ n, pts, e: b.e, run, w: b.d + run + (run > 25 && turn > 100 ? 160 + turn : 0), h: run > 8 && dist(u, w) > 1 ? hdgOf(w[0] - u[0], w[1] - u[1]) : hdg, back: run > 25 && turn > 118 });
    }
    return out.sort((a, b) => a.w - b.w);
  }
  plan(p, hdg, goals, r, E, tail = [], { like = null, avoid = null } = {}) {
    if (!goals.length) return null;
    // where to join: the junctions around, the ones ahead first
    const N = NET.nodes.filter((n) => n.edges.some((e) => !['stand', 'runway'].includes(NET.edges[e].kind)) && dist(n.p, p) < 700).map((n) => { const d = dist(n.p, p), b = Math.abs(angDiff(hdg, hdgOf(n.p[0] - p[0], n.p[1] - p[1]))); return { n, w: d + (d > 25 && b > 70 ? 160 + b : 0), h: d > 25 ? hdgOf(n.p[0] - p[0], n.p[1] - p[1]) : hdg }; }).sort((a, b) => a.w - b.w);
    const booked = this.sim.booked(), block = (e, from) => booked.has(e) && booked.get(e) !== from; let best = null;
    const J = this.joins(p, hdg), G = new Map(goals.map((g) => [g.id, g.cost || 0]));
    for (const [strict, C, any] of [[true, J.filter((c) => !c.back)], [false, J], [true, J.length ? [] : N.slice(0, 5)], [false, N.slice(0, 5)], [false, N.slice(0, 60)], [false, N.slice(0, 8), true]]) { for (const c of C) { if (c.pts && G.has(c.n.id) && (!best || c.w + G.get(c.n.id) < best.len)) best = { len: c.w + G.get(c.n.id), R: [], c }; const R = findRoute(c.n.id, goals, { h0: strict ? c.h : null, block: strict ? block : null, like, avoid, ...(any && { any, maxTurn: 178 }) }); if (!R) continue; const len = c.w + R.reduce((s, x) => s + NET.edges[x.edge].len, 0) + (G.get(R.at(-1).to) || 0); if (!best || len < best.len) best = { len, R, c }; } if (best) break; }
    if (!best) return null;
    const { c } = best, first = c.pts && c.run > 40 ? routeNames([{ edge: c.e.id }])[0] : null, out = this.build(best.R, [p, ...(c.pts || []), ...routePts(best.R), ...tail], r, E); if (first && out.names[0] !== first) { out.names = [first, ...out.names]; if (out.steps[0]?.name !== first) out.steps.unshift({ s: 0, name: first, dir: 'straight ahead' }); } return out;
  }
  // the way off the runway for an A320 that is at p (or will touch down there) at v m/s, and on to its gate: the first exit it
  // can comfortably make - braking gently, more gently on a wet runway, slower still for a sharp turn. The crew may take another
  // one: called again further along, this picks the next. -> the same as plan(), with exit { name, dir, s (along the runway), left (m) }
  exitPlan(end, p, v, id = OWN_STAND, warm = false) {
    const E = runwayEnd(end), r = E.r, st = standOf.get(id); if (!st) return null; const s0 = r.S(p)[0], dec = this.env().wet > 0.3 ? 1.25 : 1.6, goal = [{ id: laneNodeOf(st) }];
    const L = (rwyNodes[r.id] || []).map((n) => ({ ...n, k: (n.s - s0) * E.dir })).filter((n) => n.k > 30).sort((a, b) => a.k - b.k); let last = null;
    const C = this.exits?.key === end + id + PLACE.icao ? this.exits : (this.exits = { key: end + id + PLACE.icao, m: new Map() });
    for (const n of L) {
      let q = C.m.get(n.id); if (q === undefined) { const R = findRoute(n.id, goal, { h0: E.hdg, maxTurn: 125 }); if (R?.length) { const pts = routePts(R), P = new Path(pts); q = { R, pts, t: angDiff(E.hdg, P.hdg(Math.min(P.len, 70))) }; } else q = null; C.m.set(n.id, q); if (warm) return null; } if (!q) continue;
      const { R, pts, t } = q, fast = Math.abs(t) < 50, vx = fast ? 20 : 8, need = Math.max(0, (v * v - vx * vx) / (2 * dec)) + 40;
      if (Math.abs(t) < 8) continue; const name = R.map((q) => NET.edges[q.edge]).find((q) => q.name && !['runway', 'stand'].includes(q.kind))?.name || null;
      const x = { R, pts, name, dir: t < 0 ? 'left' : 'right', s: n.s, left: n.k }; last = x; if (n.k >= need && name) break;
    }
    if (!last || warm) return null; const out = this.build(last.R, [p, ...last.pts, st.stop], null, null, r); out.stand = id; out.exit = { name: last.name, dir: last.dir, s: last.s, left: last.left }; return out;
  }
  build(R, pts, r, E, off = null) {
    if (pts.every((q) => dist(q, pts[0]) < 0.6)) { const [x, y] = pts[0], g = r ? r.P(r.S(pts[0])[0], 0) : [x + 1, y], d = dist(g, pts[0]) || 1; pts = [pts[0], [x + (g[0] - x) / d || x + 1, y + (g[1] - y) / d]]; }   // already there: a route of one step
    const path = new Path(pts), out = { id: Math.random(), names: routeNames(R), pts, len: path.len, end: E?.end || null, cross: [] };
    out.holdS = path.len; if (r) { let h = path.len; while (h > 0 && Math.abs(r.S(path.at(h))[1]) < HOLD(r)) h -= 4; out.holdS = Math.max(0, h); }
    for (const x of RUNWAYS) { if (x === r || x === off) continue; let last = null;
      for (let q = 0; q <= path.len; q += 8) { const [rs, d] = x.S(path.at(q)), inX = rs > -40 && rs < x.len + 40;
        if (last != null && inX && Math.sign(d) !== Math.sign(last) && Math.abs(d) < 60) { let h = q, c = q; while (h > 0 && Math.abs(x.S(path.at(h))[1]) < HOLD(x)) h -= 5; while (c < path.len && Math.abs(x.S(path.at(c))[1]) < HOLD(x)) c += 5; out.cross.push({ id: x.id, end: this.near(x, path.at(q)), hold: Math.max(0, h), clear: c + 30 }); }
        last = d; } }
    if (r) out.cross = out.cross.filter((k) => k.hold < out.holdS - 1);   // what lies behind the holding point belongs to the take-off, not to the taxi
    if (r) for (const k of out.cross) k.clear = Math.min(k.clear, out.holdS - 5);   // two runways close together: he is across the first when he holds short of the second
    out.cross.sort((a, b) => a.hold - b.hold); for (let i = 1; i < out.cross.length; i++) { const u = out.cross.slice(0, i).reverse().find((k) => k.id === out.cross[i].id), v = out.cross[i]; if (u && v.hold <= u.clear + 5) { u.clear = Math.max(u.clear, v.clear); out.cross.splice(i--, 1); } }   // along a runway for a while: one crossing, not several
    out.steps = this.steps(R, path); return out;
  }
  // the turns along a route: { s, name, dir }
  steps(R, path) { const out = []; let s = 0, prev = null; for (const st of R) { const n = NET.nodes[st.from].p; s = path.nearest(n, s); const nm = routeNames([st])[0]; if (nm && nm !== prev) { const d = angDiff(path.hdg(Math.max(0, s - 35)), path.hdg(Math.min(path.len, s + 45))); out.push({ s, name: nm, dir: Math.abs(d) < 25 ? 'straight ahead' : d < 0 ? 'left' : 'right' }); prev = nm; } } return out; }
  // the taxiway you are on
  whereAmI(p) {
    for (const r of RUNWAYS) { const [s, d] = r.S(p); if (s > -40 && s < r.len + 40 && Math.abs(d) < r.w / 2 + 8) return `runway ${rwy(this.near(r, p))}`; }
    let b = null, bd = 60; for (const e of NET.edges) { if (e.kind === 'runway' || e.kind === 'stand') continue; for (let i = 1; i < e.pts.length; i++) { const a = e.pts[i - 1], q = e.pts[i], dx = q[0] - a[0], dy = q[1] - a[1], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1))), d = Math.hypot(a[0] + dx * t - p[0], a[1] + dy * t - p[1]); if (d < bd) { bd = d; b = e; } } }
    const n = b && routeNames([{ edge: b.id }])[0]; return n ? `taxiway ${twy(n)}` : 'the apron';
  }
  // somebody whose taxi path meets yours just ahead, and who gets there first
  conflict(path, s, v) {
    let best = null;
    for (const a of this.sim.ac) { if (!a.path || !['taxi', 'taxiIn'].includes(a.state) || a.v < 1.5) continue;
      for (let q = 30; q < 230; q += 15) { if (s + q > path.len) break; const p = path.at(s + q); if (dist(p, a.m) > 320) continue; const o = a.path.nearest(p, a.s), d = dist(a.path.at(o), p); if (d > 14 || o - a.s < 12 || o - a.s > 260) continue;
        const h1 = path.hdg(s + q), h2 = a.path.hdg(o), same = Math.abs(angDiff(h1, h2)) < 30 && Math.abs(angDiff(path.hdg(s), a.hdg)) < 30; if (same) break;
        const tA = (o - a.s) / Math.max(3, a.v), tU = q / Math.max(3, v); if (tA < tU + 6 && (!best || q < best.q)) best = { a, q }; break; } }
    return best;
  }
  // anyone who would be in the way of your push-back
  pushBlock() {
    const st = standOf.get(OWN_STAND); for (const a of this.sim.ac) { if (['push', 'start'].includes(a.state) && dist(a.m, st.laneAt) < 110) return a;
      if (!a.path || !['taxi', 'taxiIn'].includes(a.state)) continue; for (let q = a.s; q < Math.min(a.path.len, a.s + 260); q += 15) if (dist(a.path.at(q), st.laneAt) < 45) return a; } return null;
  }
  // moving or waiting traffic near you, nearest first
  around(p, hdg, max = 900) { return this.sim.ac.filter((a) => a.alt < 300 && a.state !== 'parked' && dist(a.m, p) < max).map((a) => ({ a, d: dist(a.m, p), side: this.side(p, hdg, a.m) })).sort((x, y) => x.d - y.d); }
  doing(a) { return ({ push: 'pushing back', start: 'starting engines', taxi: `taxiing for runway ${a.E ? rwy(a.E.end) : ''}`, taxiIn: 'taxiing to the gate', dock: 'parking', lineup: 'lining up', takeoff: a.alt > 8 ? 'climbing out' : 'on the take off roll', final: `landing runway ${a.E ? rwy(a.E.end) : ''}`, rollout: 'just landed', goaround: 'going around' })[a.state] || 'parked'; }
}
export { DEP, ARR, runwayEnd, runway, RUNWAYS, HOLD, Path, fwd, hdgOf, angDiff, dist };
