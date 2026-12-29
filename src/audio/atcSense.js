// The controller's grip on the situation. Three things that hold whatever is said on the radio:
//  - sync(): where the aircraft really is decides what stage the flight is at. If you took off, landed, taxied away or went
//    around without the words for it, the controller goes by what the sim shows, not by what he last cleared you for;
//  - station(): the controller responsible for where you are is the one who answers, and your radio goes to him;
//  - guide(): there is always a right next instruction. A call nobody can make sense of gets that, never a dead end.
// And the everyday calls that had no answer of their own: local flights, the nearest runway, a gate you would like, holding
// short of a runway on the way, when to go down and how fast, somebody too close in front.
import { H, AtcBrain, BANK, cityIn, lvl, nm, metres, mins, understand, firstAlt } from './atcBrain.js';
import './atcDesk.js';
import { dig, rwy, S, freq, plain, GROUND, TOWER, DEPARTURE } from './atcPhrases.js';
import { PLACE, RUNWAYS, STANDS, OWN_STAND, DEP, ARR, APT } from '../world/airport.js';
import { runway, runwayEnd, angDiff, hdgOf, dist, twy, miles, HOLD } from './control.js';

const LANDED = ['landed', 'taxiIn', 'rejected'], PRE = ['new', 'cleared', 'startup', 'push', 'taxi', 'tower', 'handoff', 'holdShort', 'luw'], APPR = ['vector', 'inbound', 'final', 'land'];
const say = (b, stn, what) => ({ say: b.line('dist', b.vars(stn, { what })) });
const span = (s) => { const h = Math.round(s / 1800) / 2; return s < 5400 ? mins(s) : `${dig(Math.floor(h))}${h % 1 ? ' and a half' : ''} hours`; };
const low = () => Math.ceil(((PLACE.elev || 0) + 1900) / 500) * 500;
export const FREQ = { ground: () => GROUND, tower: () => TOWER, approach: () => DEPARTURE };
// one sentence out of two: what had to be settled first, then what he asked for
const join = (b, pre, r) => { if (!pre || !r?.say) return r; const cs = b.f.cs?.say || '', rest = r.say.startsWith(cs) ? r.say.slice(cs.length).replace(/^[, ]+/, '') : r.say; return { ...r, say: `${cs}, ${pre}, ${rest}` }; };
// said on another frequency than usual: he does not call himself by the other station's name
const plainStn = (r) => { if (r?.say) for (const n of [PLACE.ground, PLACE.tower]) r.say = r.say.replace(`, ${n}, `, ', '); return r; };

// ------------------------------------------------------------------ where he is, as far as it matters to a controller
export function spot(b) {
  const x = b.c; if (!x?.onGround || !x.p) return {}; const on = b.onRwy(); if (on) return { on }; let near = null;
  for (const r of RUNWAYS) { const [s, d] = r.S(x.p); if (s < -150 || s > r.len + 150) continue; const gap = Math.abs(d) - HOLD(r); if (gap < 75 && (!near || gap < near.gap)) near = { r, gap, s, d }; }
  return { near };
}
// the end of that runway he would leave from, standing where he is
const endHere = (n) => (n.s < n.r.len / 2 ? n.r.le : n.r.he);

AtcBrain.prototype.sync = function (x = this.c) {
  const f = this.f; if (!x?.p) return; this.c = x;
  if (!x.onGround) { if (x.alt > 15) { f.air = true; f.vacT = 0; } return; }
  if (f.air && !LANDED.includes(f.phase)) {   // he is down, whatever he was cleared for
    const on = this.onRwy(25); if (on) { const E = [on.r.le, on.r.he].map(runwayEnd).sort((p, q) => Math.abs(angDiff(x.hdg, p.hdg)) - Math.abs(angDiff(x.hdg, q.hdg)))[0]; if (E.end !== f.rwy && Math.abs(angDiff(x.hdg, E.hdg)) < 30) f.rwy = f.arr = E.end; }
    if (!['land', 'final', 'vector'].includes(f.phase)) f.phase = f.visual ? 'land' : 'final';
  }
};
// down and slow: from here on he is an arrival on the ground
AtcBrain.prototype.touched = function () { const f = this.f, x = this.c; this.sync(x); if (!x.onGround || !f.air || x.v * 0.5144 >= 34) return; const on = this.onRwy(25); Object.assign(f, { phase: 'landed', air: false, rt: null, pending: null, res: on ? on.r.id : null, visual: false }); };

// ------------------------------------------------------------------ who answers
AtcBrain.prototype.need = function (t = '') {
  const f = this.f, x = this.c; if (!x?.p) return null;
  if (!x.onGround && x.vs < 300 && !(f.gaT && Date.now() - f.gaT < 60000)) for (const r of RUNWAYS) for (const e of [r.le, r.he]) { const { D: d, y } = this.final(e); if (d > 300 && d < 9500 && Math.abs(y) < 120 + d * 0.035 && Math.abs(angDiff(x.hdg, runwayEnd(e).hdg)) < 14 && x.alt < 300 + d * 0.065) return 'tower'; }   // on short final it is Tower, whatever was arranged
  if (x.onGround) {
    if (LANDED.includes(f.phase) || f.air) return this.onRwy(10)?.r === this.R() ? 'tower' : 'ground';
    if (['holdShort', 'luw', 'takeoff'].includes(f.phase) || this.onRwy(10)) return 'tower'; if (x.gate) return 'ground';
    const a = f.rt && this.along(), k = f.rt?.cross.find((q) => !q.done), n = spot(this).near;
    if (a && !k && a.left < 170 && a.off < 90) return 'tower';
    if (!f.rt && n && n.gap < 50 && /\b(hold\w*|short|ready|depart\w*|takeoff|line up|lined up)\b/.test(t) && !/\btaxi\b/.test(t)) return 'tower';
    return 'ground';
  }
  if (f.phase === 'takeoff' || (PRE.includes(f.phase) && !f.arrv)) return x.alt > 250 ? 'approach' : 'tower';
  if (['inbound', 'final', 'land'].includes(f.phase)) { const { D } = this.final(f.arr || f.rwy); return D < 17500 ? 'tower' : 'approach'; }
  return 'approach';
};
const words = (s) => String(s || '').toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 2 && !/^(ground|tower|departure|approach|radar)$/.test(w));
const HELLO = /^(hello|hi|hey|good|morning|evening|afternoon|day|and|ok|okay|yes|roger|to|the|namaste|sir|maam|this|is|ma)$/;
// "Miami Approach, good evening": the station he calls by name -> { stn } or { away: city } when it belongs to another airport
export function named(t, b) {
  const W = t.split(' ').slice(0, 7), here = new Set([PLACE.name, PLACE.city, PLACE.departure, PLACE.ground, PLACE.tower].flatMap(words)), to = b.c?.to, there = new Set(to && to.icao !== APT ? words(to.city) : []); let far = false;
  for (const w of W) { const s = { ground: 'ground', delivery: 'ground', tower: 'tower', departure: 'approach', approach: 'approach', control: 'approach' }[w]; if (s) return far ? { away: to.city, stn: s } : { stn: s }; if (there.has(w) && !here.has(w)) { far = true; continue; } if (!here.has(w) && !HELLO.test(w)) return null; }
  return null;
}
AtcBrain.prototype.station = function (raw, pos, x) {
  this.touched0(x); const t = understand(raw) || '', n = named(t, this), need = this.need(t); if ((!this.f.cs && !n) || /^(\w+ \d+ )?(ok |okay )?(roger|wilco|copy|copied|yes|yeah|ok|okay|thanks|thank you)( that| you)?( \w+)?( \d+)?$/.test(t)) return pos; const air = !x.onGround;
  if (n && !n.away && !(air && n.stn === 'ground') && !(!air && n.stn === 'approach')) { if (n.stn === need || n.stn === pos || (air && n.stn === 'approach')) return n.stn; }
  return need || pos;
};
AtcBrain.prototype.touched0 = function (x) { this.c = x; if (x?.p) this.touched(); };
// a frequency change he has acknowledged: the radio goes there (atcPilot.js)
const accept0 = AtcBrain.prototype.accept; AtcBrain.prototype.accept = function (p) { if (p?.kind === 'freq') this.f.tuneTo = { [TOWER]: 'tower', [GROUND]: 'ground', [DEPARTURE]: 'approach' }[p.keys[0].val] || null; return accept0.call(this, p); };
const readback0 = H.readback; H.readback = function (t, stn) { const p = this.f.pending, r = readback0.call(this, t, stn); if (p?.kind === 'freq' && !this.f.pending) this.f.tuneTo = { [TOWER]: 'tower', [GROUND]: 'ground', [DEPARTURE]: 'approach' }[p.keys[0].val] || null; return r; };

// ------------------------------------------------------------------ the paperwork never stands in the way
// no clearance yet, but he wants to go: he gets one there and then, to the airport in his flight plan, else as a local flight
AtcBrain.prototype.autoClear = function () {
  const f = this.f, to = this.c.to; if (f.clr) return ''; if (f.pending?.kind === 'clearance') { this.accept(f.pending); return ''; }
  if (!f.dest && !f.local && to && to.icao !== APT && to.city) f.dest = to.city; if (!f.dest || f.local) { f.local = true; f.dest = PLACE.city; }
  const [fx, n, l] = this.gen.sid(); f.sidSay = [fx, dig(n), l].filter(Boolean).join(' '); f.alt = lvl(f.local ? low() + 1000 : firstAlt()); f.sq = String(1 + ((Math.random() * 6) | 0)) + [0, 0, 0].map(() => (Math.random() * 8) | 0).join('');
  f.clr = true; f.askedDest = false; if (f.phase === 'new') f.phase = 'cleared'; this.atRunway();
  return f.local ? `I have you as a local flight, squawk ${dig(f.sq)}` : `cleared to ${S(f.dest)} as filed, climb ${f.alt}, squawk ${dig(f.sq)}`;
};
// standing at a runway he can use: that one is his, not another across the airport
AtcBrain.prototype.atRunway = function () { const f = this.f, n = this.c.onGround && !this.c.gate && !f.rt ? spot(this).near : null; if (!n || n.gap > 60) return false; const j = this.ctl.judge(endHere(n)); if (j.ok && !j.against) { f.rwy = j.end; return true; } return false; };
const clearance0 = H.clearance; H.clearance = function (t, stn) {
  const f = this.f, city = cityIn(t), home = city && PLACE.city.toLowerCase().includes(city.toLowerCase()); if (LANDED.includes(f.phase) || !this.c.onGround) return this.guide(t, stn);
  if (city && !home && f.clr && f.dest !== city && this.c.v < 25) { f.clr = false; f.local = false; f.dest = city; }   // another destination than before: a new clearance
  if (!f.clr) { if (!f.rt) this.atRunway(); if (!city && !f.dest) { const to = this.c.to; if (to && to.icao !== APT && to.city) f.dest = to.city; } }
  if (!f.clr && !f.dest && f.askedDest) { const pre = this.autoClear(); return say(this, stn, `${pre}, tell me your destination whenever you have it, ${this.c.gate ? 'call for push back' : 'call for taxi'}`); }   // asked once already
  return plainStn(clearance0.call(this, t, 'ground'));
};
const push0 = H.push; H.push = function (t) { if (LANDED.includes(this.f.phase) || !this.c.onGround) return this.guide(t, 'ground'); const pre = this.c.gate ? this.autoClear() : ''; if (!this.c.gate) return H.taxi.call(this, t, 'ground'); return join(this, pre, push0.call(this, t, 'ground')); };
const startup0 = H.startup; H.startup = function (t) { if (!this.c.onGround || LANDED.includes(this.f.phase)) return this.guide(t, 'ground'); const pre = this.autoClear(); return join(this, pre, startup0.call(this, t, 'ground')); };
const taxi0 = H.taxi; H.taxi = function (t, stn) {
  const f = this.f, x = this.c; if (!x.onGround) return this.guide(t, stn); if (LANDED.includes(f.phase)) return H.arrival.call(this, t, 'ground');
  if (x.gate && !f.pushOk) return H.push.call(this, t, 'ground'); const pre = this.autoClear(), n = spot(this).near;
  if (!f.rt && n && n.gap < 45 && n.r === this.R() && x.v < 3 && !/\b(another|different|other)\b/.test(t)) return join(this, pre, H.readyDep.call(this, t, 'tower'));   // already there
  return plainStn(join(this, pre, taxi0.call(this, t, 'ground')));
};
const ready0 = H.readyDep; H.readyDep = function (t, stn) {
  const f = this.f, x = this.c; if (!x.onGround || LANDED.includes(f.phase)) return this.guide(t, stn); if (x.gate) return H.push.call(this, t, 'ground');
  const pre = this.autoClear(), quiet = x.xpdr === 0 && f.sq && !f.xpSaid; f.xpdrTold = Date.now(); if (x.engines < 1 && this.onRwy()) return join(this, pre, say(this, stn, 'I show your engines off, call me when both are running'));
  const n = !f.rt && spot(this).near; if (n && n.gap < 60 && n.r !== this.R()) { const e = endHere(n), j = this.ctl.judge(e); if (j.ok && !j.against) f.rwy = j.end; else return join(this, pre, this.giveTaxi(f.rwy)); }
  if (!f.rt && !this.onRwy() && !n) return join(this, pre, this.giveTaxi(f.rwy));
  const r = plainStn(ready0.call(this, t, 'tower')); if (quiet && r?.say && f.phase !== 'takeoff') { f.xpSaid = true; r.say = r.say.replace(/\.$/, `, and switch your transponder on, squawk ${dig(f.sq)}.`); } return join(this, pre, r);
};
const lined0 = H.linedUp; H.linedUp = function (t) { this.autoClear(); return lined0.call(this, t, 'tower'); };

// ------------------------------------------------------------------ on the ground
const arrival0 = H.arrival; H.arrival = function (t, stn) {
  const f = this.f; if (!this.c.onGround) return this.guide(t, stn); if (!LANDED.includes(f.phase)) { if (f.air) this.touched(); else return H.returnStand.call(this, t, stn); }
  if (this.c.gate) return say(this, stn, `you are at ${this.gen.stand(OWN_STAND)}, welcome to ${PLACE.city}`);
  const r = arrival0.call(this, t, 'ground'), k = f.rt?.cross.find((q) => !q.done), a = f.rt && this.along();
  if (k && a && k.hold - a.s < 90) { const c = H.cross.call(this, '', 'ground'); if (c?.say && !/hold short/.test(c.say)) return { say: r.say.replace(/, hold short of runway [^,.]*/, '').replace(/\.$/, `, ${c.say.replace(this.f.cs.say, '').replace(/^[, ]+/, '')}`) }; }   // already standing at it
  return stn === 'ground' ? r : plainStn(r);
};
const return0 = H.returnStand; H.returnStand = function (t, stn) { if (!this.c.onGround) return this.guide(t, stn); if (this.c.gate) return say(this, stn, `you are still at ${this.gen.stand(OWN_STAND)}`); return plainStn(return0.call(this, t, 'ground')); };
const cross0 = H.cross; H.cross = function (t, stn) {
  const f = this.f, x = this.c; if (!x.onGround || x.gate) return this.guide(t, stn); if (LANDED.includes(f.phase) && !f.rt) this.taxiIn();
  let k = f.rt?.cross.find((q) => !q.done); const n = spot(this).near, on = this.onRwy(5), a = f.rt && this.along();
  if (k && on && on.r.id === k.id && !k.ok) { k.ok = true; return say(this, stn, `continue across runway ${rwy(k.end)}, no delay`); }
  if (!k && n && n.gap < 60 && !(n.r === this.R() && !LANDED.includes(f.phase))) { const e = this.ctl.near(n.r, x.p), u = this.ctl.user(n.r, 5200); return { say: this.line(u ? 'crossHold' : 'crossOk', this.vars(stn, { x: rwy(e), why: u ? this.ctl.reason(u, e, true) : '' })) }; }
  if (k?.ok && /\bcrossing\b/.test(t) && !/\brequest/.test(t)) return say(this, stn, `roger, continue${f.route ? ` via ${f.route}` : ''}`); if (!k && !f.rt) return H.taxi.call(this, t, stn); void a; return plainStn(cross0.call(this, t, 'ground'));
};
const id0 = (...L) => L.map((q) => String(q || '').toUpperCase().replace(/([A-Z]*)0*(\d+)/, '$1$2'));
const D = {
  // "holding short of ...": which runway he stands at is looked up, not taken from his words
  holding(t, stn) {
    const f = this.f, x = this.c; if (!x.onGround) return this.guide(t, stn); if (x.gate) return this.guide(t, stn);
    if (LANDED.includes(f.phase)) { if (!f.rt) { const r = H.arrival.call(this, t, stn); return r; } const k = f.rt.cross.find((q) => !q.done), a = this.along(); return k && k.hold - a.s < 140 ? H.cross.call(this, t, stn) : H.arrival.call(this, t, stn); }
    const k = f.rt?.cross.find((q) => !q.done), a = f.rt && this.along(); if (k && a && k.hold - a.s < 140 && a.off < 90) return H.cross.call(this, 'request to cross', stn);
    return H.readyDep.call(this, t, 'tower');
  },
  // a local flight: up, round and back in
  local(t, stn) {
    const f = this.f, x = this.c; if (!x.onGround) { f.local = true; return APPR.includes(f.phase) ? H.option.call(this, t, stn) : H.vectors.call(this, 'request vectors ' + PLACE.city.toLowerCase(), 'approach'); }
    if (LANDED.includes(f.phase)) Object.assign(f, { phase: 'cleared', clr: false, rt: null, taxiOk: false, gate: null, plan: null, arr: null, req: null, visual: false, air: false }); const q = this.asked(t); if (q?.end) f.rwy = q.end; f.clr = false; f.local = true; f.dest = PLACE.city; f.pending = null; this.autoClear();
    return say(this, stn, `cleared for a local flight, runway ${rwy(f.rwy)}, maintain ${f.alt}, squawk ${dig(f.sq)}, ${x.gate ? 'call for push back when ready' : 'call for taxi when ready'}`);
  },
  nearest(t, stn) {
    const f = this.f, x = this.c; if (!x.onGround) return H.vectors.call(this, t, stn); let best = null;
    for (const r of RUNWAYS) for (const e of [r.le, r.he]) { const j = this.ctl.judge(e); if (!j.ok || j.against) continue; const rt = this.ctl.taxiTo(x.p, x.hdg, e); if (rt && (!best || rt.len < best.len)) best = { e: j.end, len: rt.len, note: j.note }; }
    if (!best) return H.status.call(this, t, stn); const was = f.rwy; f.rwy = best.e; if (f.taxiOk && f.rt && !LANDED.includes(f.phase) && was !== best.e) return this.giveTaxi(best.e);
    return say(this, stn, `runway ${rwy(best.e)} is the nearest for you, ${metres(best.len)} of taxi${best.note ? `, ${best.note}` : ''}, ${x.gate ? 'call for push back when ready' : 'call for taxi when ready'}`);
  },
  copyReady(t, stn) { const f = this.f; if (!this.c.onGround || LANDED.includes(f.phase)) return this.guide(t, stn); if (!f.clr) return H.clearance.call(this, t, stn); return (f.rt || !this.c.gate) && !/\bclearance\b/.test(t) ? H.taxi.call(this, t, stn) : { say: this.line('clearanceAgain', this.vars(stn, this.clrVars())) }; },
  // the way to go, however he asks for it
  routeAsk(t, stn) {
    const f = this.f, x = this.c; if (!x.onGround) return this.guide(t, stn); if (LANDED.includes(f.phase)) return H.arrival.call(this, t, stn); const a = f.rt && this.along();
    if (f.rt && a.off < 65 && a.left > 90) { const k = f.rt.cross.find((q) => !q.ok); return say(this, stn, `runway ${rwy(f.rwy)}, taxi via ${f.route}${k ? `, hold short of runway ${rwy(k.end)}` : ''}`); } return H.taxi.call(this, t, stn);
  },
  gate(t, stn) {
    const f = this.f, x = this.c, m = /\b(?:gate|stand|bay|spot|parking|park(?: (?:us|me))?(?: at)?)\s+(?:number |at |on )?([a-z]+ ?)??(\d{1,3})([a-z])?\b/.exec(t) || /\b([a-z]) ?(\d{1,3})([a-z])?\b(?=.*\b(?:gate|stand|bay|park\w*)\b)/.exec(t), L = m && m[1] ? m[1].trim()[0].toUpperCase() : '', want = m ? L + +m[2] + (m[3] || '').toUpperCase() : null;
    const arr = () => (x.onGround && (LANDED.includes(f.phase) || f.air) ? H.arrival.call(this, t, stn) : null); if (x.onGround && !LANDED.includes(f.phase) && !f.air) return H.returnStand.call(this, t, stn);
    if (x.gate && x.v < 1) return say(this, stn, want && !id0(OWN_STAND).includes(want) ? `you are already parked at ${this.gen.stand(OWN_STAND)}, stay there, call for push back when you want to move` : `you are at ${this.gen.stand(OWN_STAND)}`);
    if (!want) return arr() || say(this, stn, `${this.gen.stand(OWN_STAND)} is waiting for you, tell me if you would like another one`);
    const id = (s) => id0(s.id, s.num), own = STANDS.find((s) => s.id === OWN_STAND), near = (p, q) => dist(p.stop, own.stop) - dist(q.stop, own.stop), C = STANDS.filter((s) => id(s).includes(want)).sort(near);
    if (!C.length) return say(this, stn, `there is no gate ${twy(want)} here, ${this.gen.stand(OWN_STAND)} is yours`); if (C.some((s) => s.id === OWN_STAND)) return arr() || say(this, stn, `affirm, ${this.gen.stand(OWN_STAND)} is yours`);
    const free = C.find((s) => this.ctl.sim.standFree(s)); if (!free) { const o = this.ctl.sim.freeStands().sort((p, q) => dist(p.stop, C[0].stop) - dist(q.stop, C[0].stop))[0]; return say(this, stn, `unable ${this.gen.stand(C[0].id)}, it is occupied, ${o ? `${this.gen.stand(o.id)} next to it is free, or ` : ''}${this.gen.stand(OWN_STAND)} is still yours`); }
    this.onGate?.(free.id); f.rt = LANDED.includes(f.phase) ? null : f.rt; if (f.phase === 'taxiIn') f.phase = 'landed'; f.plan = f.gate = null; f.planT = 0; const r = arr(); return r ? join(this, `${this.gen.stand(free.id)} approved`, { say: r.say.replace(/, welcome to [^,]+/, '') }) : say(this, stn, `roger, ${this.gen.stand(free.id)} is yours`);
  },
  // ---------------------------------------------------------------- in the air
  descentAsk(t, stn) {
    const f = this.f, x = this.c; if (x.onGround) return this.guide(t, stn); if (APPR.includes(f.phase)) return H.status.call(this, t, stn); const to = x.to && x.to.icao !== APT ? x.to : null; if (!to) return H.vectors.call(this, 'request vectors', 'approach');
    const d = to.d / 1852, need = Math.max(0, x.ft - 10000) / 318 + 38, rate = Math.round((x.v * 5.3) / 100) * 100; if (d > need + 12) return say(this, stn, `not yet, start down in ${dig(Math.round(d - need))} miles, that is ${dig(Math.round(need))} miles from ${S(to.city)}, about ${dig(rate)} feet per minute`);
    if (x.ft < 12000) return say(this, stn, `maintain ${lvl(Math.round(x.ft / 1000) * 1000)}, ${S(to.city)} is ${nm(to.d)} ahead`); f.tod = true; f.up = 11000; this.expect('alt', [['altitude', '11000', '\\b11000\\b|level 110\\b', 'num']]); return say(this, stn, `descend now and maintain ${lvl(11000)}, about ${dig(rate)} feet per minute, ${S(to.city)} is ${nm(to.d)} ahead`);
  },
  rateAsk(t, stn) {
    const f = this.f, x = this.c; if (x.onGround) return this.guide(t, stn); const gs = Math.max(120, x.v), three = Math.round((gs * 5.3) / 100) * 100; if (['final', 'land', 'inbound'].includes(f.phase)) return say(this, stn, `about ${dig(three)} feet per minute at your speed, that keeps you on the three degree glide slope`);
    const to = f.phase === 'vector' ? f.va : f.up; if (to && to > x.ft + 300) return say(this, stn, `your choice, climb to ${lvl(to)} as you like`); return say(this, stn, `about ${dig(three)} feet per minute at your speed${to ? `, down to ${lvl(to)}` : ''}`);
  },
  handoffAsk(t, stn) {
    const f = this.f, x = this.c, to = x.to; if (x.onGround) return this.guide(t, stn); const min = (m) => span(m / Math.max(60, x.v * 0.5144)); { const c = cityIn(t); if (c && c !== PLACE.city && APPR.includes(f.phase) && !f.arrv && to && to.icao !== APT) return this.moveOn(stn); }
    if (APPR.includes(f.phase)) { const { D: d } = this.final(f.arr || f.rwy); if ((d > 0 && d < 17500 && f.phase !== 'vector') || f.phase === 'final' || f.phase === 'land') { this.expect('freq', [['frequency', TOWER, `\\b${TOWER.replace('.', '\\.?')}|\\btower\\b`, false]]); return { say: this.line('toTwrAir', this.vars(stn, { mi: nm(d) })) }; } return say(this, stn, `you are with the right one, Tower takes you at about nine miles, ${nm(Math.max(0, f.phase === 'vector' ? this.vector().run : d))} to touchdown`); }
    if (to && to.icao !== APT) { const m = to.d - 65000; return m > 4000 ? say(this, stn, `stay with me for now, ${S(to.city)} Approach takes you in ${dig(Math.round(m / 1852))} miles, about ${min(m)}`) : say(this, stn, `${S(to.city)} Approach is taking you over any moment now`); }
    if (stn !== 'approach') { this.expect('freq', [['frequency', DEPARTURE, `\\b${DEPARTURE.replace('.', '\\.?')}|\\bapproach\\b|\\bdeparture\\b`, false]]); return { say: this.line('toDep', this.vars(stn)) }; } return this.guide(t, stn);
  },
  // somebody too close in front, or behind: looked at, and dealt with
  tooClose(t, stn) {
    const f = this.f, x = this.c, c = this.ctl, s = c.sim; if (x.onGround) return H.traffic.call(this, t, stn); const L = c.around(x.p, x.hdg, 14000).filter((q) => q.a.alt > 25 && ['final', 'goaround'].includes(q.a.state)), q = L.find((o) => o.side === 'ahead') || L[0];
    if (!q && f.nobodyT && Date.now() - f.nobodyT < 90000) { f.nobodyT = Date.now(); return say(this, stn, `there is still nobody within nine miles of you on my radar${['final', 'land', 'inbound'].includes(f.phase) ? `, the runway stays yours, if you are not happy with it go around and I bring you back in` : ', tell me his position and colour and I will look again'}`); }
    if (!q) { f.nobodyT = Date.now(); const g = c.finals(null)[0]; return say(this, stn, g ? `I show nothing close to you in the air, the nearest is the ${c.who(g)} on ${miles(g.d)} final for runway ${rwy(g.E.end)}` : 'I show nobody else on the approach, tell me what you see'); }
    if (q.a.state === 'goaround') return say(this, stn, `traffic in sight, the ${c.who(q.a)} ${miles(q.d)} ${q.side} is going around, climbing away from you, continue`);
    if (q.d < 7500 && s.breakOff(q.a)) return say(this, stn, `you are right, the ${c.who(q.a)} ${miles(q.d)} ${q.side} is too close, I am sending him around, you are number one${f.phase === 'land' ? `, still cleared to land runway ${rwy(f.rwy)}` : ', continue'}`);
    return say(this, stn, `I have him, the ${c.who(q.a)} ${miles(q.d)} ${q.side}, ${c.doing(q.a)}${q.d < 7500 ? ', he is about to touch down, be ready to go around' : ', that is enough room, continue'}`);
  },
  // "on final": he is dealt with where he is, whatever was arranged before
  onFinal(t, stn) {
    const f = this.f, x = this.c; if (x.onGround) return this.guide(t, stn); if (f.phase === 'land') return H.land.call(this, t, 'tower'); const said = this.asked(t, true)?.end, E = [said, f.arr, f.rwy, ...ARR].filter(Boolean).find((e) => { const { D: d, y } = this.final(e); return d > 300 && d < 24000 && Math.abs(y) < 250 + d * 0.06 && Math.abs(angDiff(x.hdg, runwayEnd(e).hdg)) < 35; });
    if (!E) return APPR.includes(f.phase) ? H.status.call(this, t, stn) : H.vectors.call(this, 'request vectors', 'approach'); Object.assign(f, { arr: E, rwy: E, ils: true, leg: 'final' }); if (!['final', 'land'].includes(f.phase)) { f.phase = 'final'; f.pending = null; } return plainStn(H.land.call(this, '', 'tower'));
  },
  early(t, stn) { return H.handoffAsk.call(this, t, stn); },
};
Object.assign(H, D);
const traffic0 = H.traffic; H.traffic = function (t, stn) {
  const x = this.c; if (x.onGround) return traffic0.call(this, t, stn); const want = /\b(ahead|front)\b/.test(t) ? 'ahead' : /\bbehind\b/.test(t) ? 'behind you' : /\bleft\b/.test(t) ? 'on your left' : /\bright\b/.test(t) ? 'on your right' : null;   // in the air only those in the air matter
  const q = this.ctl.around(x.p, x.hdg, 16000).filter((o) => o.a.alt > 25 && (!want || o.side === want))[0]; if (q) return { say: this.line('seen', this.vars(stn, { w: this.ctl.who(q.a), what: this.ctl.doing(q.a), dist: miles(q.d), side: q.side })) };
  const r = APPR.includes(this.f.phase) && this.R(), u = r && this.ctl.user(r, 0); return say(this, stn, `nobody in the air ${want === 'behind you' ? 'behind you' : want === 'ahead' ? 'ahead of you' : 'near you'}${u ? `, ${this.ctl.reason(u, this.f.rwy)}` : ''}`);
};
const contact0 = H.contact; H.contact = function (t, stn) {
  const f = this.f, x = this.c; if (x.onGround && !f.air && ['new', 'cleared'].includes(f.phase) && x.gate) return contact0.call(this, t, 'ground');
  if (!x.onGround) { if (['takeoff', ...PRE].includes(f.phase) && !f.arrv && stn === 'tower') { this.expect('freq', [['frequency', DEPARTURE, `\\b${DEPARTURE.replace('.', '\\.?')}|\\bapproach\\b|\\bdeparture\\b`, false]]); return { say: this.line('toDep', this.vars(stn)) }; } if (stn === 'tower' && !['final', 'land', 'inbound', 'vector'].includes(f.phase)) return H.land.call(this, t, stn); return stn === 'tower' ? H.land.call(this, t, stn) : H.radar.call(this, t, 'approach'); }
  return f.phase === 'new' ? contact0.call(this, t, stn) : this.guide(t, stn);
};
const radar0 = H.radar; H.radar = function (t, stn) { const f = this.f, x = this.c; if (x.onGround) return this.guide(t, stn); if (PRE.includes(f.phase) && !f.arrv) f.phase = 'departed'; if (f.local && f.phase === 'departed' && !f.req) f.req = { kind: 'approach', rwy: null }; return radar0.call(this, t, 'approach'); };
const vectors0 = H.vectors; H.vectors = function (t, stn) { const f = this.f, x = this.c; if (x.onGround) return this.guide(t, stn); if (stn === 'tower') { const { D: d, y } = this.final(f.arr || f.rwy || ARR[0]), lined = d > 0 && d < 15000 && Math.abs(y) < 1500 && Math.abs(angDiff(x.hdg, runwayEnd(f.arr || f.rwy || ARR[0]).hdg)) < 40; if (!lined) stn = 'approach'; } return plainStn(vectors0.call(this, t, stn)); };
// going around: once. After that it is about getting him back in
const around0 = H.goAround; H.goAround = function (t, stn) { const f = this.f, now = Date.now(); if (this.c.onGround) return this.guide(t, stn); if (f.gaT && now - f.gaT < 240000 && ['departed', 'vector'].includes(f.phase)) return H.vectors.call(this, 'request vectors', 'approach'); f.gaT = now; const r = around0.call(this, t, stn); this.expect('freq', [['frequency', DEPARTURE, `\\b${DEPARTURE.replace('.', '\\.?')}|\\bapproach\\b|\\bdeparture\\b|\\bheading\\b|\\b${f.up}\\b`, false]]); return r; };
const land0 = H.land; H.land = function (t, stn) { const f = this.f; if (this.c.onGround) return this.guide(t, stn); if (['takeoff', ...PRE].includes(f.phase) && !f.arrv) return H.contact.call(this, t, 'tower'); return land0.call(this, t, stn); };
// was he going around, or only talking about it?
export const goingAround = (t, b) => { if (b.c?.onGround || !/\b(go|going|went) around\b|\bmissed approach\b/.test(t)) return false; if (/\b(due to|because of|after|post|since|from|the|that|a|another|last|previous|his|him|he|send|tell|why|did|if) (the |a |our |my |that |last |previous )?(go|going|missed)\b/.test(t) && !/\b(we|i|indigo \d+)( are| re| am| m)? going around\b/.test(t)) return false; return !(b.f.gaT && Date.now() - b.f.gaT < 60000); };

// ------------------------------------------------------------------ the right next thing, whatever was said
AtcBrain.prototype.guide = function (t, stn) {
  const f = this.f, x = this.c; if (this._g) return { say: this.line('isNow', this.vars(stn, { now: this.nowFull() })) }; this._g = true;
  try {
    if (!x.onGround) {
      if (['takeoff', ...PRE].includes(f.phase) && !f.arrv) return H.contact.call(this, t, x.alt > 250 ? 'approach' : 'tower');
      if (APPR.includes(f.phase)) return ['final', 'inbound'].includes(f.phase) && stn === 'tower' ? H.land.call(this, '', 'tower') : H.status.call(this, t, stn);
      if (f.req || f.arrv) return H.vectors.call(this, 'request vectors', 'approach');
      const to = x.to && x.to.icao !== APT ? x.to : null; return say(this, stn, `${f.up ? `maintain ${lvl(f.up)}` : 'continue as you are'}, own navigation${to ? `, ${S(to.city)} is ${nm(to.d)} ahead` : ''}`);
    }
    if (f.air) this.touched();
    if (LANDED.includes(f.phase)) { if (x.gate) return say(this, stn, `you are at ${this.gen.stand(OWN_STAND)}, welcome to ${PLACE.city}`); if (this.onRwy(5)) return say(this, stn, f.plan?.exit?.name ? `exit ${f.plan.exit.dir} on ${twy(f.plan.exit.name)}, then I have your way to the gate` : 'take the next exit, then I have your way to the gate'); const k = f.rt?.cross.find((q) => !q.done), a = f.rt && this.along(); return k && k.hold - a.s < 140 ? H.cross.call(this, '', stn) : H.arrival.call(this, t, stn); }
    if (x.gate) return f.pushOk ? say(this, stn, `push back is approved, facing ${f.face}, call for taxi when you are off the gate`) : f.clr ? say(this, stn, `you are cleared to ${S(f.dest)}, runway ${rwy(f.rwy)}, call for push back when ready`) : say(this, stn, `you are at ${this.gen.stand(OWN_STAND)}, tell me where you are going, or call for push back and I will sort out the rest`);
    if (this.onRwy() || ['holdShort', 'luw', 'takeoff'].includes(f.phase)) return H.readyDep.call(this, '', 'tower');
    if (f.rt) { const a = this.along(), k = f.rt.cross.find((q) => !q.done); if (k && k.hold - a.s < 140) return H.cross.call(this, '', stn); if (a.left < 120) return H.readyDep.call(this, '', 'tower'); return a.off < 65 ? H.routeAsk.call(this, t, stn) : this.giveTaxi(f.rwy); }
    return H.taxi.call(this, '', stn);
  } finally { this._g = false; }
};
H.guide = function (t, stn) { return this.guide(t, stn); };
const howLong0 = H.howLong; H.howLong = function (t, stn) { const f = this.f, x = this.c, to = x.to; if (!x.onGround && !APPR.includes(f.phase)) { if (!to || to.icao === APT) return this.guide(t, stn); return say(this, stn, `${S(to.city)} is ${nm(to.d)} ahead, about ${span(to.d / Math.max(60, x.v * 0.5144))} at your speed`); } if (x.onGround && LANDED.includes(f.phase)) { const r = this.reasonNow(); return r ? howLong0.call(this, t, stn) : this.guide(t, stn); } return howLong0.call(this, t, stn); };
H.unknown = ((base) => function (t, stn) { const c = cityIn(t); return c && this.f.askedDest && !this.f.clr ? base.call(this, t, stn) : this.guide(t, stn); })(H.unknown);

// ------------------------------------------------------------------ calls he understands without thinking about them: [intent, words, when]
const Q = /\b(why|how come|who|did|does|usually|normally|ever|was|were)\b/;
const air = (b) => !b.c.onGround, gnd = (b) => b.c.onGround, dep = (b) => b.c.onGround && !LANDED.includes(b.f.phase) && !b.f.air, arr = (b) => b.c.onGround && (LANDED.includes(b.f.phase) || b.f.air);
const ASKS = /\b(request\w*|assign\w*|give|need|want|wanna|get|please|pls|ready|can|could|may|confirm|say|what|which|proper|clear)\b/;
const RULES = [
  ['tooClose', (t) => /\b(plane|aircraft|traffic|jet|guy|airbus|boeing|737|320|someone|somebody|another|he|him)\b/.test(t) && /\b(right in front|in front of (me|us)|ahead of (me|us)|too close|very close|so close|less than|les than|on (the )?final|on (my|our) (path|way|approach)|same (runway|approach|path)|about to (hit|crash)|collision|gonna hit|going to hit|(1|2|half a?) miles?)\b/.test(t) && !/\b(who is|which|what is that|follow\w*|behind (him|the))\b/.test(t), (b) => air(b) && b.ctl.sim.ac.some((a) => a.alt > 25)],
  ['onFinal', (t) => /\b(on|turning) (the |a |our |long |short |\w+ mile )*(final|finals)\b|\bestablished\b|\b(on|flying) (the )?(ils|i l s|localizer|glide ?slope)\b|\b(request\w*|need|want|waiting for|ready for) (the |our |a )?(landing clearance|clearance to land|to land clearance)\b|\bready to land\b/.test(t) && !/\b(who|which|how|why|where|when|not|plane|aircraft|traffic|until|when)\b/.test(t), air],
  ['holding', (t) => /\b(holding|hold|held) (short|at|position short)\b|\bshort of (the )?(runway )?\d|\bat the (holding|hold) (point|line)\b|\bwaiting (at|short|for (clear\w*|departure|takeoff|line up))\b/.test(t) && !/\b(why|where|which|how long|until|till when)\b/.test(t), gnd],
  ['arrival', (t) => /\b(already|just|have|ve|we) (just |already )?(landed|vacated)\b|\bclear of (the )?runway\b|\boff the runway\b|\bon the ground (now|already|here)\b|\bvacated\b/.test(t), arr],
  ['gate', (t) => /\b(gate|stand|parking|park)\b/.test(t) && (/\d/.test(t.replace(/^\w+ \d{2,5}\b/, '').replace(/\b(indigo|jetblue|american|delta|united|airbus) \d+\b/g, '')) || /\b(request\w*|need|want|which|where|what|assign\w*|give|to the|our|my)\b/.test(t)), (b) => arr(b) || air(b)],
  ['cross', (t) => /\bcross(ing)?\b/.test(t) && !Q.test(t), gnd],
  ['clearance', (t, b) => { const c = cityIn(t); return (/\bclearances?\b/.test(t) && /\b(request\w*|need|get|give|want|ready|looking|copy|like)\b/.test(t) && !b.f.clr) || (c && !PLACE.city.toLowerCase().includes(c.toLowerCase()) && c !== b.f.dest && /\b(to|for|destination|going|fly\w*|clearance|route)\b/.test(t) && !Q.test(t) && !/\btake ?off\b/.test(t)); }, (b) => dep(b) && !/\b(circuits?|pattern|local|touch and go s?|taxi\w*|hold\w*|line up|cross\w*|runway \d+)\b/.test(b._t || '')],
  ['local', (t) => /\b(circuits?|traffic pattern|closed traffic|local (flight|area|flying)|pattern work|touch and go s?|training flight|round and back)\b/.test(t) && !Q.test(t), gnd],
  ['nearest', (t) => /\b(nearest|closest|closer|shortest)\b.*\brunway\b|\brunway\b.*\b(nearest|closest|closer)\b|\bany (available |other )?runway\b/.test(t), dep],
  ['copyReady', (t, b) => (b.f.clr && /\bclearance\b/.test(t) && /\b(request\w*|need|get|give|want|confirm|check|have|route)\b/.test(t) && !/\b(further|more|next|take ?off|landing|land|taxi|approach|push\w*|line up|depart\w*|cross\w*)\b/.test(t)) || /\bready to copy\b|\bgo ahead with (the |our |my )?clearance\b|^(\w+ \d+ )?ready( indigo \d+)?$/.test(t), dep],
  ['routeAsk', (t) => (/\b(taxi|taxiways?)\b/.test(t) && /\b(route|routing|taxiways?|path|way|directions?|via|instructions?|clear\w*)\b/.test(t) && ASKS.test(t) && !/\b(alpha|bravo|charlie|delta|echo|foxtrot|golf|hotel|juliet|kilo|lima|mike|november|papa|quebec|romeo|sierra|tango|uniform|victor|whiskey|yankee|zulu)\b/.test(t)) || /\b(assign|give|need|get)\b.*\b(route|taxiways?|routing)\b/.test(t), gnd],
  ['taxi', (t) => /\btaxi\b/.test(t) && /\b(ready|request\w*|want|wanna|need|can|could|may|permission|clear\w*|lets|let us)\b/.test(t) && !Q.test(t) && !/\b(via|avoid|speed|slow|fast)\b/.test(t), gnd],
  ['handoffAsk', (t, b) => (/\b(hand ?off|handover|hand over|hand us|switch (us )?(over )?to|frequency change|transfer us)\b/.test(t) && !/\b(copy|copied|roger)\b/.test(t)) || (/\b(contact|talk to|speak (to|with)|call|over to)\b.*\b(tower|approach|departure|ground)\b/.test(t) && /\b(request\w*|want|wanna|can|could|may|when|should|like|need)\b/.test(t)) || !!named(t, b)?.away, air],
  ['descentAsk', (t) => /\b(top of descent|tod|t o d)\b|\bwhen\b.*\b(descend|descent|go(ing)? down|start down)\b|\b(request\w*|ready for|start|begin|can we|could we|like) (the |our |to |a |to start |to begin )*(descent|descend|go down)\b(?!.*\d{3})/.test(t), (b) => air(b) && !APPR.includes(b.f.phase)],
  ['rateAsk', (t) => /\b(v s|vs|vertical speed|descent rate|rate of (descent|climb)|sink rate|feet per minute|fpm|how (fast|quickly) (should|do|can) we (descend|go down|come down))\b/.test(t) && !/\bv1\b/.test(t), air],
  ['status', (t) => /\bwhat (are|am) (we|i) (supposed|cleared|meant) to\b|\bwhat (do|should|shall) (we|i) do\b|\b(say|confirm|repeat) (my|our|the) (clearance|instructions?)\b|\bfurther (clear\w*|instructions?)\b|\bnext (step|instructions?)\b/.test(t), () => true],
  // the first call to Departure: he checks in, whatever words he finds for it
  ['contact', (t, b) => !b.f.radar && !b.f.tng && !/\b(request\w*|want|wanna|need|can|could|why|what|how|when|where|who|mayday|pan|vectors?|land|approach clearance|contact|hand ?off|expect)\b/.test(t) && (t.split(' ').length < 14), (b) => air(b) && b.c.ft < 13000 + (PLACE.elev || 0) && b.f.stn === 'approach' && !APPR.includes(b.f.phase)],
];
export function sense(t, b) { b._t = t; for (const [k, re, when] of RULES) if (when(b) && re(t, b)) return k; return null; }
const status0 = H.status; H.status = function (t, stn) { const f = this.f, x = this.c; if (/\b(say|confirm|repeat)\b/.test(t) && !['new'].includes(f.phase)) return status0.call(this, t, stn); return x.onGround || !APPR.includes(f.phase) ? this.guide(t, stn) : status0.call(this, t, stn); };

// is he doing what he was told?
// numbers in his callsign are not a height, a heading or a speed ("top of descent, Indigo 2398" is no request for 2400 feet)
for (const k of ['level', 'climb', 'speed', 'turn', 'heading', 'visual', 'vectors', 'land', 'taxi', 'readyDep']) { const h = H[k]; if (h) H[k] = function (t, stn) { const n = this.f.cs?.num; return h.call(this, n ? String(t).replace(new RegExp(`(\\b[a-z]+ )?\\b${n}\\b`, 'gi'), ' ').replace(/\s+/g, ' ').trim() : t, stn); }; }
// a circuit or an approach here is over: he goes on to the airport in his flight plan
AtcBrain.prototype.moveOn = function (stn = 'approach') {
  const f = this.f, to = this.c.to; Object.assign(f, { phase: 'departed', local: false, dest: to.city || f.dest, req: null, arr: null, leg: null, ils: false, visual: false, vh: null, va: null, pending: null, radar: true, res: null, ownNav: true, offN: 0 });
  f.up = Math.max(f.up || 0, Math.ceil((this.c.ft + 500) / 1000) * 1000, 10000 + (PLACE.elev || 0) * (PLACE.elev > 3000)); f.up = Math.ceil(f.up / 1000) * 1000;
  this.expect('alt', [['altitude', String(f.up), `\\b${f.up}\\b|level ${f.up / 100}\\b`, 'num']]); return say(this, stn, `roger, approach cancelled, continue to ${S(to.city)}, own navigation, climb and maintain ${lvl(f.up)}, ${S(to.city)} is ${nm(to.d)} ahead`);
};
AtcBrain.prototype.doing = function (p, x) {
  const f = this.f, a = f.rt && x.onGround ? this.along() : null; switch (p.kind) {
    case 'taxi': case 'stand': case 'cross': return x.onGround && x.v > 3 && !!a && a.off < 60; case 'push': return x.onGround && !x.gate; case 'crossHold': case 'holdShort': return x.onGround && x.v < 1; case 'freq': return !!x.tuned && FREQ[x.tuned]?.() === p.keys[0].val;
    case 'alt': return !x.onGround && f.up && (Math.abs(x.ft - f.up) < 400 || (x.vs > 300) === (f.up > x.ft) && Math.abs(x.vs) > 300); case 'hdg': return !x.onGround && f.hd != null && Math.abs(angDiff(x.hdg, f.hd)) < 12;
    case 'vec': return !x.onGround && f.phase === 'vector' && f.vh != null && Math.abs(angDiff(x.hdg, f.vh)) < 15 && (Math.abs(x.ft - f.va) < 400 || ((x.vs > 0) === (f.va > x.ft) && Math.abs(x.vs) > 300)); case 'tko': return x.thrustTO || !x.onGround; case 'luw': return !!this.onRwy(); case 'land': return !x.onGround; default: return false;
  }
};

// ------------------------------------------------------------------ twice a second, before everything else he watches
const watch1 = AtcBrain.prototype.watch;
AtcBrain.prototype.watch = function (now, x) {
  const f = this.f, once = (k, ms) => { f.said ||= {}; if (now - (f.said[k] || 0) < ms) return false; f.said[k] = now; return true; }, on = (r) => (r ? { ...plainStn(r), stn: x.tuned || r.stn || f.stn || 'ground' } : null);
  if (x.tuned) f.stn = x.tuned; this.sync(x); const landing = x.onGround && ['land', 'final', 'vector'].includes(f.phase) && f.air;
  // off the runway after landing: his way to the gate comes without asking
  if (f.phase === 'landed' && !landing && !x.gate) { const own = this.onRwy(20), dead = own && x.v < 0.6 ? (f.deadT ||= now, now - f.deadT > (own.r === this.R() ? 14000 : 5000)) : (f.deadT = 0, false); if (own && !dead) f.vacT = 0; else { f.vacT ||= now; if (now - f.vacT > 6000 && x.v < 26 && !f.rt && !f.emg && once('in', 20000)) { f.pending = null; const r = H.arrival.call(this, '', x.tuned === 'ground' ? 'ground' : 'tower'); if (r?.say) return on(r); } } }
  // taxiing about without a route: he gets one
  if (x.onGround && !f.air && ['new', 'cleared', 'startup', 'push'].includes(f.phase) && !f.rt && !x.gate && x.engines > 0 && x.v > 5) { const st = STANDS.find((s) => s.id === OWN_STAND); f.roamT = (f.roamT || 0) + 0.5; f.roam = dist(x.p, st.laneAt || st.stop) > 170 && !this.onRwy(10) ? (f.roam || 0) + 0.5 : 0; if ((f.roam > 6 || (f.roamT > 25 && !this.onRwy(10))) && once('roam', 90000)) { const pre = this.autoClear(), r = this.giveTaxi(f.rwy); if (f.rt) return on(join(this, pre, r)); } }
  // standing at the runway with nothing said: he does not have to call twice
  if (x.onGround && !f.air && ['taxi', 'tower', 'handoff'].includes(f.phase) && f.rt && x.v < 0.5 && !(f.waitT > now)) { const a = this.along(), k = f.rt.cross.find((q) => !q.done); f.still = !k && a.left < 60 && a.off < 60 ? (f.still || 0) + 0.5 : 0; if (f.still > 12 && once('still', 60000)) { f.pending = null; return on(H.readyDep.call(this, '', 'tower')); } } else f.still = 0;
  if (!x.onGround && ['inbound', 'vector'].includes(f.phase) && f.ils && f.stn === 'tower') { const { D: d, y } = this.final(f.arr || f.rwy); if (d > 0 && d < 16500 && Math.abs(y) < 2500) { f.phase = 'final'; f.rwy = f.arr || f.rwy; } }   // Tower cleared the approach himself: he goes on with it
  // he is lined up and coming down, whatever was arranged: he is on final, and is dealt with as such
  if (!x.onGround && ['vector', 'departed'].includes(f.phase) && (f.phase === 'vector' || f.arrv || f.req) && !(f.gaT && now - f.gaT < 60000) && x.vs < 200) { let E = null; for (const r of RUNWAYS) for (const e of [r.le, r.he]) { const { D: d, y } = this.final(e); if (d > 900 && d < 9500 && Math.abs(y) < 90 + d * 0.035 && Math.abs(angDiff(x.hdg, runwayEnd(e).hdg)) < 14 && x.alt < 260 + d * 0.065 && (!E || Math.abs(y) < E.y)) E = { e, y: Math.abs(y) }; } f.lined = E ? (f.lined || 0) + 0.5 : 0; if (E && f.lined > 4) { Object.assign(f, { phase: 'final', rwy: E.e, arr: E.e, leg: 'final', ils: true, pending: null }); } }
  // the hand-over to Tower never answered: he is not left without a landing clearance
  if (!x.onGround && f.phase === 'final' && f.stn !== 'tower' && !f.tng) { const { D: d } = this.final(); if (d > 700 && d < 6500) { const L = this.landing(); if (L.ok && once('ldg', 15000)) return on(this.clearLand()); } }
  // held at the runway for minutes: the arrivals are spread out for him, he does not wait for a gap by luck
  if (f.phase === 'holdShort' && x.onGround) { f.holdT ||= now; if (now - f.holdT > 210000 && once('gap', 100000)) { const s = this.ctl.sim, a = this.ctl.finals(this.R()).find((q) => q.d > 4200 && q.d < 16000); s.nextArr = Math.max(s.nextArr || 0, 170); if (a && s.breakOff(a)) { f.pending = null; return on(say(this, 'tower', `thanks for your patience, I am sending the ${this.ctl.who(a)} around to make a gap, you are next`)); } } } else f.holdT = 0;
  // what he is already doing needs no reading back; and he is reminded of the rest once in a while, not after every call
  const p = f.pending; if (p && p.t0 && now - p.t0 > 5000 && this.doing(p, x)) this.accept(p); else if (p && !p.asked && now - (f.nagT || 0) < 150000) p.asked = true;
  const r = watch1.call(this, now, x); if (!r) return null;
  // vectors he does not follow, again and again: he is flying somewhere else, and is asked, not nagged
  if (f.last?.key === 'offHdg') { f.offN = (f.offN || 0) + 1; if (f.offN >= 3) { const to = x.to && x.to.icao !== APT ? x.to : null; if (to && !f.arrv) return on(this.moveOn(x.tuned || 'approach')); if (f.offN > 3) { if (f.offN > 9) f.offN = 2; return null; } return on(say(this, 'approach', 'you are not on the heading I gave you, say your intentions, I can give you new vectors or a visual approach')); } } else if (/heading/.test(plain(r.say))) f.offN = Math.max(0, (f.offN || 0) - 0.4); if (/did you copy/.test(r.say)) f.nagT = now;
  if (f.last?.key === 'xpdr' && /squawk/.test(plain(r.say)) && !/clear/.test(plain(r.say)) && (f.xpN = (f.xpN || 0) + 1) > 1) return null;   // told once: that will do
  // on the frequency he has in front of him, or he would never hear it
  if (x.tuned && r.stn !== x.tuned) return on(r); return r;
};
