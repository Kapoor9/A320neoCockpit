// What a controller can do for you beyond the everyday clearances, and the authority to do it: he stops and moves the other
// aircraft, sends arrivals around, keeps a runway free, turns you round weather, slows you down, lets you hold, clears a visual
// approach, handles an emergency. Every "yes" here really happens (trafficSim.js obeys); every "no" has its true reason and,
// where there is one, the other way to get it. The language model (atcMind.js) says it; this decides what is so.
//   parse(t, brain, x) -> { acts: [[intent, text]], asks: [intent] }   what the pilot wants, everything in the call
//   facts(...)         -> the true answers to what he asks, and what an expert knows about it, for the model to talk about
import { H, AtcBrain, BANK, cityIn, lvl, nm, metres, understand } from './atcBrain.js';
import { dig, rwy, S, plain } from './atcPhrases.js';
import { PLACE, RUNWAYS, STANDS, OWN_STAND, NET, DEP, ARR } from '../world/airport.js';
import { runway, runwayEnd, angDiff, hdgOf, dist, twy, compass, miles, HOLD } from './control.js';

const NATO = Object.fromEntries('alpha bravo charlie delta echo foxtrot golf hotel india juliet kilo lima mike november oscar papa quebec romeo sierra tango uniform victor whiskey xray yankee zulu'.split(' ').map((w) => [w, w[0].toUpperCase()]));
const h3 = (h) => dig(String(((Math.round(h) + 719) % 360) + 1).padStart(3, '0')), norm = (h) => ((Math.round(h / 5) * 5 + 719) % 360) + 1;
const M = 60000;
const say = (b, stn, what) => ({ say: b.line('dist', b.vars(stn, { what })) });
const clock = (hdg, brg) => ((Math.round((((brg - hdg + 360) % 360) / 30)) + 11) % 12) + 1;
const isAir = (b) => !b.c.onGround;

// ------------------------------------------------------------------ who he means: "that Delta", "the guy ahead", "the one on final"
function target(b, t) {
  const c = b.ctl, L = c.around(b.c.p, b.c.hdg, isAir(b) ? 30000 : 2500); if (!L.length) return null;
  const by = L.find((q) => { const n = c.id(q.a).name.toLowerCase().split(' ')[0]; return n.length > 3 && t.includes(n); }); if (by) return by;
  const side = /\bbehind\b/.test(t) ? 'behind you' : /\bleft\b/.test(t) ? 'on your left' : /\bright\b/.test(t) ? 'on your right' : /\b(ahead|front)\b/.test(t) ? 'ahead' : null;
  return (side && L.find((q) => q.side === side)) || L[0];
}
// the taxiways named in a call: "via bravo and kilo" -> ['B', 'K']
const ways = (t) => { const own = new Set(NET.edges.map((e) => String(e.name || '').replace(/ ?\d+$/, ''))), W = t.split(' '), out = []; for (let i = 0; i < W.length; i++) { const a = NATO[W[i]]; if (!a) continue; const b = NATO[W[i + 1]]; if (b && own.has(a + b) && (a === b || !own.has(a))) { out.push(a + b); i++; } else if (own.has(a)) out.push(a); } return [...new Set(out)]; };

// ------------------------------------------------------------------ the weather as the sim has it (ownship.js: rough inside cloud, livelier below 8000 ft)
export function ride(b) {
  const e = b.ctl.env(), el = PLACE.elev || 0, base = Math.round((e.base * 3.281 + el) / 100) * 100, tops = Math.round(((e.top ?? 1500) * 3.281 + el) / 500) * 500, cov = e.cov ?? 0.3, sky = cov < 0.12 ? 'clear skies' : cov < 0.45 ? 'scattered cloud' : cov < 0.8 ? 'broken cloud' : 'overcast';
  const smooth = Math.ceil((Math.max(cov > 0.1 ? tops + 500 : 0, 8000)) / 1000) * 1000; return { base, tops, cov, sky, smooth, rain: e.mmh > 0.2 };
}

const D = {
  // ---------------------------------------------------------------- his place in the queue, and the others
  goFirst(t, stn) {
    const f = this.f, c = this.ctl, s = c.sim; if (isAir(this)) return D.priorityAir.call(this, t, stn);
    const a = this.along(), W = f.rt ? s.ac.filter((o) => o.state === 'taxi' && o.E?.r === this.R() && ((o.held || 0) > 0 || o.holdS - o.s < (a?.left ?? 0))) : [];
    if (!W.length) return say(this, stn, `nobody is ahead of you for runway ${rwy(f.rwy)}, ${this.nowSay()}`);
    // somebody standing between him and the runway cannot be passed
    const block = W.find((o) => { const P = this.path(), q = P && P.nearest(o.m); return P && q > (a?.s ?? 0) + 20 && dist(P.at(q), o.m) < 22; });
    if (block && a && a.left < 900) return say(this, stn, `I would, but the ${c.who(block)} is on the taxiway in front of you and there is no room to pass, you are next right behind it`);
    for (const o of W) s.order(o, 240); f.first = true;
    return say(this, stn, `approved, you go first, I am holding the ${c.who(W[0])}${W.length > 1 ? ` and ${dig(W.length - 1)} more` : ''} for you, ${a && a.left < 120 ? 'call ready' : 'continue taxi'}`);
  },
  stopTraffic(t, stn) {
    const q = target(this, t), c = this.ctl; if (!q) return say(this, stn, 'there is nobody close to you to stop');
    if (q.a.state === 'final') { if (/\b(around|break|away|cancel)\b/.test(t) && !(this.f.emg || this.f.prio)) return say(this, stn, `unable, the ${c.who(q.a)} is on ${miles(q.a.d)} final and has the runway, you are after it`); return c.sim.breakOff(q.a) ? say(this, stn, `the ${c.who(q.a)} is going around for you`) : say(this, stn, `too late, the ${c.who(q.a)} is over the threshold`); }
    if (!c.sim.order(q.a, 90)) return say(this, stn, `unable, the ${c.who(q.a)} is ${c.doing(q.a)}`);
    return say(this, stn, `the ${c.who(q.a)} ${q.side} is holding position for you, go ahead`);
  },
  moveTraffic(t, stn) {   // "tell him to move": he is let go, and gets out of the way
    const q = target(this, t), c = this.ctl; if (!q) return say(this, stn, 'I do not see anybody in your way');
    c.sim.order(q.a, 0); q.a.push = 14; const w = q.a.why === 'you' || (q.a.why && typeof q.a.why === 'object');
    return say(this, stn, q.a.v > 0.5 ? `the ${c.who(q.a)} is moving, ${c.doing(q.a)}, it will be clear of you shortly` : `the ${c.who(q.a)} is ${c.doing(q.a)}${w ? ' and waiting for traffic itself' : ''}, I have told him to keep it moving`);
  },
  // ---------------------------------------------------------------- his own way across the airport
  route(t, stn) {
    const f = this.f, c = this.ctl; if (isAir(this) || !f.taxiOk) return H.taxi.call(this, t, stn); if (stn === 'tower' && !f.rt) return H.taxi.call(this, t, stn);
    const W = ways(t), no = /\b(avoid|not|instead of|closed|without|except)\b/.test(t), rt = f.rt?.stand ? null : c.taxiTo(this.c.p, this.c.hdg, f.rwy, no ? { avoid: W } : { like: W });
    if (!W.length || !rt) return say(this, stn, f.route ? `unable, continue via ${f.route}` : 'unable that routing');
    const got = rt.names.map((n) => String(n).replace(/ ?\d+$/, '')), ok = no ? !W.some((w) => got.includes(w)) : W.some((w) => got.includes(w));
    if (!ok) return say(this, stn, `unable, ${no ? `there is no way round ${W.map(twy).join(', ')}` : `${W.map(twy).join(', ')} does not lead to runway ${rwy(f.rwy)} from where you are`}, continue via ${f.route}`);
    return this.giveTaxi(f.rwy, no ? { avoid: W } : { like: W });
  },
  intersection(t, stn) {
    const f = this.f, W = ways(t); if (isAir(this) || !f.clr) return H.taxi.call(this, t, stn); if (!W.length) return say(this, stn, 'which intersection would you like');
    const E = runwayEnd(f.rwy), rt = this.ctl.taxiTo(this.c.p, this.c.hdg, f.rwy, { entry: W[0] });
    if (!rt) return say(this, stn, `unable, ${twy(W[0])} does not leave you enough of runway ${rwy(f.rwy)}, full length is available`);
    const left = E.r.len - (E.r.S(rt.pts.at(-1))[0] - E.sStart) * E.dir, r = this.giveTaxi(f.rwy, { entry: W[0] }); return { say: r.say.replace(/\.$/, `, ${dig(Math.round(left * 3.281 / 100) * 100)} feet available from ${twy(W[0])}.`) };
  },
  waitHere(t, stn) { const f = this.f, m = +(t.match(/\b(\d{1,2}) (more )?minutes?\b/)?.[1] || 0); f.waitT = Date.now() + (m || 3) * M; if (f.phase === 'holdShort' || f.readyT) { f.readyT = null; if (['holdShort', 'luw'].includes(f.phase) && !this.onRwy()) f.phase = 'tower'; } return say(this, stn, `roger, hold position${m ? ` for ${dig(m)} minutes` : ''}, traffic goes around you, call me when you are ready`); },
  cancelGo(t, stn) {
    const f = this.f; if (isAir(this)) return say(this, stn, 'you are airborne already'); if (!['takeoff', 'luw', 'holdShort', 'tower'].includes(f.phase)) return say(this, stn, 'roger, nothing to cancel, say your intentions');
    const on = this.onRwy(); f.phase = 'tower'; f.res = on ? on.r.id : null; f.readyT = null; f.pending = null; return say(this, stn, `take-off clearance cancelled, ${on ? 'hold position on the runway, say when you are ready or if you want to vacate' : 'hold short of the runway, say your intentions'}`);
  },
  deice(t, stn) { const f = this.f; return say(this, stn, f.temp > 3 ? `no de-icing needed today, it is ${dig(f.temp)} degrees` : 'de-icing trucks are coming to your gate, about five minutes'); },
  // ---------------------------------------------------------------- turning, climbing, slowing down
  turn(t, stn) {
    const f = this.f, c = this.c; if (c.onGround) return H.unknown.call(this, t, stn);
    if (['land', 'final'].includes(f.phase) && this.final().D < 11000) return say(this, stn, `unable a turn this close in, continue the approach or go around if you need to`);
    const now = f.hd && f.hdT > Date.now() - 4 * M ? f.hd : c.hdg, abs = t.match(/\bheading (?:of )?(\d{1,3})\b/) || t.match(/\b(?:turn|fly)(?: \w+)? (?:to |on )?(\d{3})\b/), wx = /\b(weather|cloud|clouds|cell|storm|rain|turbulence|bumpy|rough|buildup|build ups?|cb)\b/.test(t);
    let side = /\bleft\b/.test(t) ? -1 : /\bright\b/.test(t) ? 1 : 0; const deg = +(t.match(/\b(\d{1,2}) (?:more )?degrees?\b/)?.[1] || t.match(/\b(\d{1,2}) (?:to the )?(?:left|right)\b/)?.[1] || t.match(/\b(?:left|right) (?:by )?(\d{1,2})\b/)?.[1] || 0);
    let to; if (abs && +abs[1] <= 360 && !(deg && !/heading/.test(t))) to = +abs[1] || 360;
    else {
      const traffic = (k) => this.ctl.around(c.p, c.hdg, 9000).some((q) => q.a.alt > 60 && Math.abs(q.a.alt * 3.281 - c.alt * 3.281) < 1500 && Math.sign(angDiff(c.hdg, hdgOf(q.a.m[0] - c.p[0], q.a.m[1] - c.p[1]))) === k);
      if (!side) side = traffic(1) ? -1 : 1; else if (traffic(side)) return say(this, stn, `unable ${side < 0 ? 'left' : 'right'} right now, traffic on that side, I can give you ${side < 0 ? 'right' : 'left'} or a different altitude`);
      to = norm(now + side * (deg || (/\b(bit|little|slight|slightly)\b/.test(t) ? 10 : wx ? 20 : 20)));
    }
    if (c.ft < (PLACE.elev || 0) + 1000) return say(this, stn, `unable below one thousand feet, continue climb, then ask me again`);
    const turnBy = Math.abs(angDiff(c.hdg, to)); f.hd = to; f.hdT = Date.now(); f.hdWhy = wx ? 'weather' : ''; if (f.phase === 'inbound') Object.assign(f, { phase: 'vector', ils: false, leg: null }); if (f.phase === 'vector') { f.dev = Date.now() + 5 * M; f.vh = to; f.pending = null; }
    f.ownNav = true; this.expect('hdg', [['heading', String(to).padStart(3, '0'), `\\b0?${to}\\b`, 'num']]);
    return say(this, stn, `${wx ? `deviation ${side || angDiff(c.hdg, to) > 0 ? (side || 1) < 0 ? 'left' : 'right' : 'left'} approved` : 'approved'}, ${turnBy < 4 ? `fly heading ${h3(to)}` : `turn ${angDiff(c.hdg, to) < 0 ? 'left' : 'right'} heading ${h3(to)}`}${wx ? `, advise clear of weather` : ''}`);
  },
  back(t, stn) {   // clear of the weather, back on course
    const f = this.f; if (this.c.onGround) return H.unknown.call(this, t, stn); f.hd = null; f.dev = 0; f.orbit = 0;
    if (f.phase === 'vector') { const v = this.vector(); this.give(v); return say(this, stn, `roger, ${this.turnSay(v.hdg)}, ${this.altSay(v.alt)}, vectors I L S runway ${rwy(f.arr)}`); }
    if (f.req?.rwy) return this.startVectors(f.req.rwy);
    return say(this, stn, `roger, resume own navigation${this.c.to && this.c.to.city ? `, direct ${S(this.c.to.city)}` : ''}`);
  },
  climb(t, stn) {   // "a bit higher", "1000 up", "somewhere smoother", "flight level 240"
    const f = this.f, c = this.c; if (c.onGround) return H.unknown.call(this, t, stn); const rough = /\b(smooth\w*|turbulen\w*|bumpy|rough|bumps|chop\w*|ride)\b/.test(t), up = !/\b(descend|descent|lower|down|below|under)\b/.test(t), rel = t.match(/\b(\d{3,4}) (?:feet |ft )?(?:higher|lower|up|down|more|less)\b/) || t.match(/\b(?:higher|lower|up|down) (?:by )?(\d{3,4})\b/);
    if (/\bblock\b/.test(t)) { const n = (t.match(/\d{4,5}/g) || []).map(Number); if (n.length === 2) { f.up = Math.max(...n); return say(this, stn, `approved, block altitude ${lvl(Math.min(...n))} to ${lvl(Math.max(...n))}`); } }
    let to = 0; if (rel) to = Math.round(((f.phase === 'vector' ? f.va : f.up) || c.ft) / 100) * 100 + (up ? 1 : -1) * +rel[1]; else if (rough && !/\d{4,5}|level \d/.test(t)) { const r = ride(this); to = c.ft < r.smooth - 300 ? r.smooth : Math.ceil((c.ft + 2000) / 1000) * 1000; }
    if (f.phase === 'inbound' || f.phase === 'final' || f.phase === 'land') return say(this, stn, `unable, you are on the approach, tell me if you want to break it off`);
    if (to > 39000) return say(this, stn, `unable, that is above what an A three twenty can do at your weight`);
    const r = H.level.call(this, to ? `${to > c.ft ? 'climb' : 'descend'} ${to}` : t, stn); if (f.phase === 'vector') f.dev = Date.now() + 2 * M;
    return rough && to ? { say: r.say.replace(/\.$/, `, it is smoother up there, above the cloud.`) } : r;
  },
  speed(t, stn) {
    const f = this.f, c = this.c, v = +(t.match(/\b(\d{3})\b(?! ?(feet|degrees))/)?.[1] || 0); if (c.onGround) return say(this, stn, 'taxi at your own speed, keep it safe'); const fast = /\b(fast|faster|high speed|speed up|more speed|expedite|increase)\b/.test(t), slow = /\b(slow|slower|slow down|reduce|minimum)\b/.test(t);
    const want = v || (fast ? (c.ft < 10000 ? 250 : 320) : slow ? Math.max(160, Math.round((c.ias || 220) / 10) * 10 - 30) : 0); if (!want) return say(this, stn, 'say the speed you would like');
    if (c.ft < 10000 && want > 250) { f.spdA = 250; return say(this, stn, `unable above two five zero knots below ten thousand, maintain two five zero until ten thousand, then your speed`); }
    if (want < 130) return say(this, stn, `unable, that is slower than an A three twenty flies`); f.spdA = want; f.spd = 180; return say(this, stn, `speed ${dig(want)} knots approved`);
  },
  orbit(t, stn) {
    const f = this.f, c = this.c; if (c.onGround) return D.waitHere.call(this, t, stn); if (['final', 'land'].includes(f.phase) && this.final().D < 9000) return say(this, stn, `unable a turn on short final, go around if you are not ready`);
    const one = /\b(360|orbit|one turn|circle)\b/.test(t) && !/\bhold(ing)?\b/.test(t), side = /\bleft\b/.test(t) ? 'left' : 'right', alt = f.phase === 'vector' ? f.va : f.up || Math.max(3000, Math.round(c.ft / 1000) * 1000);
    if (['final', 'land', 'inbound'].includes(f.phase)) Object.assign(f, { phase: 'vector', ils: false, leg: null, res: null, arr: f.arr || f.rwy, va: alt, vh: Math.round(c.hdg) }); f.orbit = Date.now(); f.dev = Date.now() + (one ? 2.5 : 15) * M; f.up = alt; f.hd = null;
    const e = new Date(Date.now() + 15 * M), efc = dig(String(e.getUTCHours()).padStart(2, '0') + String(e.getUTCMinutes()).padStart(2, '0'));
    return say(this, stn, one ? `approved, make one full turn to the ${side}, maintain ${lvl(alt)}, then I will turn you back in` : `hold at your present position, ${side} turns, maintain ${lvl(alt)}, expect further clearance at ${efc}, say when you want to leave the hold`);
  },
  direct(t, stn) { const f = this.f, c = this.c, m = t.match(/\bdirect (?:to )?(?:the )?([a-z]{4,})/), city = cityIn(t) || c.to?.city; if (c.onGround) return H.unknown.call(this, t, stn); if (f.phase === 'vector' || /\b(field|airport|runway)\b/.test(t)) return D.shorter.call(this, t, stn); f.hd = null; f.ownNav = true; return say(this, stn, `cleared direct ${S(city || (m ? m[1][0].toUpperCase() + m[1].slice(1) : 'as filed'))}, resume own navigation`); },
  // ---------------------------------------------------------------- the approach the way he wants it
  shorter(t, stn) {
    const f = this.f; if (f.phase !== 'vector') return H.vectors.call(this, t, stn); if (stn !== 'approach') return H.vectors.call(this, t, stn); const q = this.seq();
    if (q.a && q.a.d > 6000 && !f.prio) return say(this, stn, `unable for now, you are number ${dig(q.n)} behind the ${this.ctl.who(q.a)} on ${miles(q.a.d)} final, I will turn you in as soon as there is room`);
    f.tight = 1; f.leg = null; const v = this.vector(); this.give(v); return say(this, stn, `sure, I will keep it short, ${this.turnSay(v.hdg)}, ${this.altSay(v.alt)}, ${nm(Math.max(0, v.run))} to touchdown`);
  },
  longer(t, stn) { const f = this.f; if (this.c.onGround) return D.waitHere.call(this, t, stn); if (f.phase !== 'vector') return say(this, stn, `roger, tell me when you are ready for the approach`); f.tight = -1; f.leg = null; const v = this.vector(); this.give(v); return say(this, stn, `no problem, extended vectors, ${this.turnSay(v.hdg)}, ${this.altSay(v.alt)}, say when you are ready to turn in`); },
  visual(t, stn) {
    const f = this.f, c = this.c, e = this.ctl.env(), r = ride(this); if (c.onGround) return H.unknown.call(this, t, stn); const q = this.asked(t, true); if (q?.bad) return say(this, stn, `unable runway ${rwy(q.bad)}, ${q.why}, runway ${rwy(ARR[0])} is available`);
    const end = q?.end || f.arr || f.req?.rwy || ARR[0], ceil = r.cov > 0.6 ? r.base - (PLACE.elev || 0) : 9999, far = Math.hypot(...c.p);
    if (e.vis < 8 || ceil < 1000) return say(this, stn, `unable a visual, ${e.vis < 8 ? `visibility is only ${dig(Math.max(1, Math.round(e.vis)))} kilometres` : `the ceiling is ${dig(Math.round(ceil / 100) * 100)} feet`}, I can offer the I L S runway ${rwy(end)}`);
    if (far > 40000) return say(this, stn, `you are ${nm(far)} out, too far for a visual yet, I will clear you for it closer in, expect the visual runway ${rwy(end)}`);
    Object.assign(f, { arr: end, rwy: end, phase: 'inbound', visual: true, ils: true, radar: true, res: null, hd: null, req: { kind: 'approach', rwy: end } }); const n = this.seq(); this.expect('land', [['runway', end, `\\b0?${parseInt(end)}\\b`, false]]);
    return say(this, stn, `cleared visual approach runway ${rwy(end)}${n.a ? `, number ${dig(n.n)}, follow the ${this.ctl.who(n.a)} on ${miles(n.a.d)} final` : ''}`);
  },
  option(t, stn) { const f = this.f; if (this.c.onGround) return H.unknown.call(this, t, stn); if (f.phase === 'vector' || !['final', 'land', 'inbound'].includes(f.phase)) { f.tng = true; const r = f.phase === 'vector' ? null : H.vectors.call(this, t, stn); return r?.say ? { say: r.say.replace(/\.$/, ', touch and go approved.') } : say(this, stn, 'touch and go approved, continue the approach, Tower has it'); } f.tng = true; return say(this, stn, `touch and go approved runway ${rwy(f.rwy)}, after it fly runway heading, climb and maintain ${lvl(Math.ceil(((PLACE.elev || 0) + 2900) / 500) * 500)}`); },
  divert(t, stn) { const f = this.f, city = cityIn(t); if (this.c.onGround) return H.returnStand.call(this, t, stn); if (!city || PLACE.city.toLowerCase().includes(city.toLowerCase())) return H.vectors.call(this, `${t} request vectors ${PLACE.city.toLowerCase()}`, stn); f.dest = city; Object.assign(f, { phase: 'departed', req: null, ils: false, hd: null }); const alt = f.up || Math.max(5000, Math.round(this.c.ft / 1000) * 1000); f.up = alt; return say(this, stn, `diversion to ${S(city)} approved, cleared direct, maintain ${lvl(alt)}, say the reason and if you need any help`); },
  priorityAir(t, stn) {
    const f = this.f, q = this.seq(); f.prio = true; if (q.a && q.a.d > 3500 && this.ctl.sim.breakOff(q.a)) return say(this, stn, `priority approved, I am breaking the ${this.ctl.who(q.a)} off, you are number one`);
    return say(this, stn, q.a ? `you have priority, the ${this.ctl.who(q.a)} is about to land, you are next` : 'you have priority and you are number one, no delay');
  },
  // ---------------------------------------------------------------- when something is wrong
  mayday(t, stn) {
    const f = this.f, c = this.ctl, s = c.sim, x = this.c, kind = nature(t), first = !f.emg; f.emg = { t: Date.now(), kind: kind || f.emg?.kind || null, pan: /\bpan\b/.test(t) }; f.prio = true; f.pending = null;
    const what = kind ? `${kind}, ` : '', ask = kind ? 'when able say souls on board and fuel remaining' : 'say the nature of your emergency';
    if (x.onGround) {
      for (const a of s.ac) if (dist(a.m, x.p) < 1800) s.order(a, 180); const on = this.onRwy(); if (on) { s.close(on.r.id, 600); for (const a of c.finals(on.r)) s.breakOff(a); f.res = on.r.id; }
      return say(this, stn, `roger ${f.emg.pan ? 'pan pan' : 'mayday'}, ${what}hold position, the fire trucks are on their way to ${x.gate ? 'your stand' : c.whereAmI(x.p)}, all other traffic is stopped, ${kind ? 'say if you are evacuating' : ask}`);
    }
    const end = ['vector', 'inbound', 'final', 'land'].includes(f.phase) ? f.arr || f.rwy : c.judge(f.arr || ARR[0], true).ok ? f.arr || ARR[0] : ARR[0], r = runway(end); s.close(r.id, 900); for (const a of c.finals(r)) s.breakOff(a);
    let go = `runway ${rwy(end)} is yours, all other traffic is out of your way`; f.stn = stn;
    if (!['final', 'land', 'inbound'].includes(f.phase) && x.ft > (PLACE.elev || 0) + 700) { f.tight = 1; Object.assign(f, { arr: end, rwy: end, phase: 'vector', leg: null, side: null, wide: false, res: null, ils: false, va: null, radar: true, dev: 0, hd: null, req: { kind: 'approach', rwy: end } }); const v = this.vector(); this.give(v); f.pending = null; go += `, ${this.turnSay(v.hdg)}, ${this.altSay(v.alt)} when able`; }
    return say(this, stn, `roger ${f.emg.pan ? 'pan pan' : 'mayday'}, ${what}${go}, emergency services are standing by, ${first ? ask : 'tell me anything you need'}`);
  },
  calm(t, stn) { const f = this.f; if (!f.emg) return say(this, stn, 'I have no emergency for you, all good'); f.emg = null; f.prio = false; this.ctl.sim.shut.clear(); return say(this, stn, 'roger, emergency cancelled, glad to hear it, normal traffic resumes'); },
  // ---------------------------------------------------------------- plain answers: only facts, the model does the talking
  ride(t, stn) { const r = ride(this); return say(this, stn, `${r.sky}, base ${dig(r.base)}, tops ${dig(r.tops)} feet${r.rain ? ', rain below' : ''}, light chop low down and in the cloud, smooth above ${dig(r.smooth)}`); },
  queue(t, stn) { const c = this.ctl, L = c.sim.ac, n = (q) => L.filter(q).length, W = L.filter((a) => a.state === 'taxi'), F = c.finals(null); return say(this, stn, `${dig(W.length)} taxiing out${W[0] ? ` led by the ${c.who(W[0])}` : ''}, ${dig(n((a) => a.state === 'push' || a.state === 'start'))} pushing back, ${dig(F.length)} inbound${F[0] ? `, first the ${c.who(F[0])} on ${miles(F[0].d)} final for runway ${rwy(F[0].E.end)}` : ''}`); },
  field(t, stn) { return say(this, stn, `${PLACE.name}, elevation ${dig(PLACE.elev || 0)} feet, ` + RUNWAYS.map((r) => `runway ${rwy(r.le)} ${rwy(r.he)} ${dig(Math.round(r.len * 3.281 / 100) * 100)} feet`).join(', ')); },
};
const nature = (t) => (/\bfire\b/.test(t) ? (/\bengines?\b/.test(t) ? 'engine fire' : 'fire') : /\bsmoke\b/.test(t) ? 'smoke' : /\bengines?\b/.test(t) ? 'engine failure' : /\b(medical|heart|passenger|sick|unconscious)\b/.test(t) ? 'medical emergency' : /\bfuel\b/.test(t) ? 'fuel emergency' : /\b(pressur\w*|decompression)\b/.test(t) ? 'loss of cabin pressure' : /\bhydraulics?\b/.test(t) ? 'hydraulic failure' : /\bgear\b/.test(t) ? 'landing gear problem' : /\b(bird|birds)\b/.test(t) ? 'bird strike' : /\b(control|flight controls|rudder|elevator|flaps?)\b/.test(t) ? 'flight control problem' : /\b(bomb|hijack\w*)\b/.test(t) ? 'security threat' : null);
Object.assign(H, { ...D, mayday: D.mayday });

// ------------------------------------------------------------------ everything he wants, in one call
const ASK = /\b(request\w*|want|wanna|need|like|give|get|gimme|can|could|may|let|lets|possible|any chance|please|would|requesting|prefer|rather|take us|bring us|put us|turn us|approve\w*|permission|how about|what about|mind if|ok(ay)? (if|to)|shall|should we|have|de do|chahiye|do)\b/;
const RUL = [   // [intent, when, on the ground / in the air / anywhere, must be a request]
  ['calm', /\bcancel(l?ing|led)?\b.*\b(emergency|mayday|pan)\b|\b(emergency|mayday|pan pan) (is )?(cancel\w*|over)\b|\bno longer (an )?emergency\b/, 0, 0],
  ['cancelGo', /\bcancel\w*\b.*\b(takeoff|departure|clearance|line up)\b|\b(don t|do not|not) (want|ready) to (go|depart|takeoff|take off)\b|\bnot ready (for|to) (departure|takeoff|depart)\b/, 1, 0],
  ['goFirst', /\b(go|get in|squeeze in|sneak in|depart|leave|takeoff|let us|let me|put us)\b.*\b(first|ahead of|before|in front of|next)\b.*|\b(skip|jump|cut) the (queue|line)\b|\bpriority\b|\bin a (hurry|rush)\b|\bnumber 1 please\b|\bmake us (first|number 1|next)\b|\b(have|got) a slot\b/, 1, 0],
  ['stopTraffic', /\b(stop|hold|pause|halt)\b.*\b(him|her|them|that|the|other|all|this)\b.*\b(traffic|aircraft|plane|planes|guy|jet|\w+ \d{3}|737|320|delta|jetblue|american|united|indigo)\b|\b(send|tell|ask|make|have)\b.*\b(him|them|that|the)\b.*\b(go around|stop|hold|wait|give way|break off)\b/, 0, 0],
  ['moveTraffic', /\b(tell|ask|make|get|have)\b.*\b(him|them|that|the)\b.*\b(move|hurry|speed up|faster|expedite|out of (my|our|the) way|get going)\b|\b(he|that plane|that aircraft|the (guy|plane|aircraft|traffic)) .*\b(blocking|in (my|our|the) way|not moving)\b/, 0, 0],
  ['intersection', /\b(intersection|depart from|departure from|takeoff from)\b.*\b(alpha|bravo|charlie|delta|echo|foxtrot|golf|hotel|juliet|kilo|lima|mike|november|papa|quebec|romeo|sierra|tango|uniform|victor|whiskey|yankee|zulu)\b|\bintersection (departure|takeoff)\b/, 1, 1],
  ['route', /\b(via|use|take|taxi on|through|avoid|instead of|different (route|way|taxiway)|another (route|way))\b.*\b(alpha|bravo|charlie|delta|echo|foxtrot|golf|hotel|juliet|kilo|lima|mike|november|papa|quebec|romeo|sierra|tango|uniform|victor|whiskey|yankee|zulu)\b/, 1, 1],
  ['waitHere', /\b(hold|stop|wait|stay|stand)\b.*\b(here|position|minute|minutes|moment|few)\b|\bneed (a|some|1|2|3|5|more) (more )?(minute|minutes|moment|time)\b/, 1, 1],
  ['deice', /\b(de ?ic(e|ing)|anti ?ice)\b/, 1, 0],
  ['back', /\bclear of (the )?(weather|cloud|clouds|cell|storm|turbulence)\b|\bback on (course|heading|track)\b|\b(leave|leaving|exit) the hold\b|\b(resume|own) nav\w*\b|\bready to turn (back )?in\b|\bready for the approach\b/, 2, 0],
  ['divert', /\bdivert\w*\b|\breturn to (the )?(field|airport)\b|\b(come|coming|go|going|turn|turning|head|heading) back (to|and) land\b/, 2, 0],
  ['orbit', /\b(orbit|orbits|holding pattern|360|do a circle|circle (here|around))\b|\b(request|like|want|need|can we|could we|enter|enter a) (to )?(a )?hold(ing)?\b(?! short)/, 2, 0],
  ['longer', /\b(not ready|more time|extend\w*|longer (final|vectors|approach)|too high|too fast|few more miles|need time|delay (the|our|my) approach)\b/, 2, 0],
  ['shorter', /\b(short ?cut|shorter|tight\w*|short (final|approach|vectors)|turn us in|turn in now|sooner|early turn|cut the corner|direct (to )?(the )?(field|runway|airport|final))\b/, 2, 0],
  ['visual', /\b(visual|field in sight|runway in sight|airport in sight)\b/, 2, 0],
  ['option', /\b(touch and go|low (pass|approach)|the option|stop and go|circuits?|traffic pattern)\b/, 2, 0],
  ['speed', /\b(speed|faster|slower|slow down|speed up|knots)\b/, 2, 1],
  ['climb', /\b(climb|descend|descent|higher|lower|flight level|altitude|smoother|\d{3,5} (feet )?(up|down)|block)\b/, 2, 1],
  ['climb', /\b(turbulen\w*|bumpy|rough|choppy|bumps)\b.*\b(higher|lower|altitude|level|above|climb|descend|smooth\w*)\b/, 2, 0],
  ['turn', /\b(deviat\w*|heading \d{1,3}|turn (left|right)|(\d{1,2}|more|bit|little|slightly|go|come|further)( degrees?)?( to the)? (left|right)|(left|right) (turn|heading|by|of course|deviation|\d{1,2})|avoid\w*|around (the|that|this|some) (weather|cloud|clouds|storm|cell|rain|turbulence))\b/, 2, 0],
  ['direct', /\bdirect\b/, 2, 1],
];
export function parse(t, b, x) {
  const acts = [], air = !x.onGround, why = /^(why|how come|did you|do you know|have you|who|what is|what s|what are|is there|are there|when)\b/.test(t) || /\b(usually|normally|ever)\b/.test(t), asks = ASK.test(t) || /\b(turn|climb|descend|deviating|avoiding|reduce|slow|hold)\b/.test(t);
  if (!why) for (const [k, re, where, must] of RUL) { if ((where === 1 && air) || (where === 2 && !air) || !re.test(t) || (must && !asks) || acts.some(([q]) => q === k)) continue; acts.push([k, t]); }
  const has = (k) => acts.some(([q]) => q === k), drop = (k) => { const i = acts.findIndex(([q]) => q === k); if (i >= 0) acts.splice(i, 1); };
  if (has('orbit') || has('back') || has('divert')) for (const k of ['turn', 'climb', 'speed', 'direct', 'longer']) if (!(k === 'climb' && /\b\d{4,5}\b/.test(t))) drop(k); if (has('shorter')) { drop('direct'); drop('turn'); } if (has('visual')) { drop('shorter'); drop('climb'); } if (has('intersection')) drop('route'); if (has('stopTraffic') || has('moveTraffic')) { drop('waitHere'); drop('turn'); drop('speed'); }
  if (has('turn') && /\b(land|landing|approach|runway|ils)\b/.test(t) && !/\b(degrees|heading|cloud|weather|storm|turn (left|right))\b/.test(t)) drop('turn'); if (has('turn') && has('climb') && !/\b(climb|descend|higher|lower|level \d|\d{4,5})\b/.test(t)) drop('climb'); if (has('route') && /\brunway\b.*\bvia\b/.test(t) && !/\b(request\w*|can|could|want|like|instead|prefer|avoid)\b/.test(t)) drop('route');
  if (has('goFirst') && /\b(who|what|which|is he|are they)\b.*\b(first|next|before)\b/.test(t)) drop('goFirst');
  return acts;
}
// what he asks about (more than one thing at a time is fine)
const TOPIC = [
  ['info', /\b(weather|atis|metar|visibility|temperature|how is it (outside|looking)|how (is|s) (it|the \w+|the feel like|things) (like )?(there|down there|over there|their|in \w+)|(what|how) (is|s) it like|feel(s|ing)? like|raining)\b/], ['ride', /\b((?<!wake )turbulen\w*|bumpy|ride|rides|smooth\w*|chop\w*|cloud|clouds|tops|ceiling|storm\w*|cell)\b/], ['windCheck', /\bwinds?\b/], ['qnh', /\b(qnh|altimeter|pressure setting)\b/], ['braking', /\b(braking|slippery|runway condition|wet)\b/],
  ['howLong', /\b(how long|till when|until when|how soon|how many minutes|how much longer|delay|what number|which number|when (can|will|do|are)|how many (ahead|before)|our turn|waiting|kitna time|kitni der)\b/], ['why', /\b(why|how come|what s the (hold|problem|delay|reason)|kyu|kyun)\b/], ['traffic', /\b(who is|who s|which (plane|aircraft|airline)|what (plane|aircraft|type)|that (plane|aircraft|guy|jet)|behind us|ahead of us|in front|on (my|our) (left|right)|anyone|anybody|traffic|who else|around us|near us|nearby)\b/],
  ['onWay', /\b(our|my) (route|taxiway|way)\b|\bon the taxiway\b/], ['arrivals', /\b(arrivals?|on final|landing (traffic|aircraft|planes?)|inbound|who is landing)\b/], ['queue', /\b(busy|how many (planes|aircraft)|traffic (like|situation|flow)|what s going on|quiet (night|today|tonight))\b/], ['nextTurn', /\b(which way|next turn|where (do|should|to) (we|i)|lost|left or right|directions?|kidhar|kaha)\b/], ['where', /\b(where (am i|are we)|our position|my position|what taxiway)\b/],
  ['distance', /\b(how far|how many miles|miles (to|left)|distance)\b/], ['status', /\b(cleared|clearance|my (heading|altitude|instructions?)|assigned|what did you (say|tell|give)|what (are|were) (we|i) (supposed|told)|what now|what (do|should) (we|i) do|what s next|next step|ab kya)\b/], ['freq', /\b(frequency|frequencies|what channel|contact (who|whom))\b/], ['time', /\b(what time|time check|the time)\b/], ['field', /\b(how long is|runway length|elevation|longest|runways do you have|length of)\b/],
];
// what an experienced controller knows, told only when it comes up
const KNOW = [
  [/\b(read ?back|repeat it back)\b/, 'A pilot must read back runway, hold short, altitude, heading, squawk and frequency; the controller corrects wrong readbacks.'], [/\bsquawk\w*|transponder\b/, 'Squawk: four-digit transponder code identifying one aircraft; 7700 emergency, 7600 radio failure, 7500 hijack. Transponder goes on before the runway.'],
  [/\b(wake|heavy|super)\b/, 'Wake turbulence: behind a heavy, a departure waits about two minutes and an arrival keeps four to six miles.'], [/\bline up and wait\b/, 'Line up and wait: enter the runway and stop, no take-off until cleared, used while the previous traffic clears.'], [/\bcat (3|iii|2|ii)\b|\blow vis\w*|\bfog\b/, 'Low visibility: CAT I needs 200 ft and 550 m, CAT III nearly nothing; spacing doubles and taxi is slow.'],
  [/\bgo around|missed\b/, 'Go-around: full thrust, runway heading, climb, tell Tower; it is normal, nobody is blamed, you get vectors for another approach.'], [/\bminimum fuel|low fuel\b/, 'Minimum fuel is advisory: no undue delay; Mayday fuel is an emergency and gives priority.'], [/\bnoise|curfew|night flights?\b/, 'Noise rules: preferred runways at night and reduced thrust over homes.'],
  [/\b(flow|ground stop|edct|slot|ctot)\b/, 'Flow control: departures get a slot time when the destination or airspace is full; the slot window is a few minutes.'], [/\btailwind|crosswind\b/, 'A320 limits: about 10 kt tailwind for take-off and landing and 38 kt crosswind; runways are chosen into the wind.'], [/\bstabili[sz]ed?|unstable\b/, 'Stable approach: gear and landing flaps set, on speed and on the glide by 1000 ft, else go around.'],
  [/\b(ils|localizer|glide ?slope|glide path)\b/, 'ILS: localizer for left and right, glide slope 3 degrees for up and down; intercept the glide from below at about 2000 to 3000 ft, 10 miles out.'], [/\brnav|rnp\b/, 'RNAV approach: satellite guided, no ground beam, same runway.'], [/\bvfr|ifr\b/, 'IFR: flown on instruments under ATC separation; VFR: see and avoid. Airliners fly IFR.'], [/\btransition (altitude|level)|flight level\b/, `Above the transition altitude (18000 ft in the US) everybody sets standard pressure 1013 / 29.92 and flies flight levels.`],
  [/\b(sid|star|departure procedure)\b/, 'SID: published route out; STAR: published route in; ATC may cancel either and give vectors.'], [/\b250\b|\bspeed limit\b/, 'Speed limit: 250 knots below 10,000 ft.'], [/\bv1|rotate|vr\b/, 'V1: last speed to stop; VR: pull up; V2: safe climb with one engine. An A320 rotates around 140 knots.'], [/\bbirds?\b/, 'Birds: crews are told, the wildlife car chases them, a strike means a runway inspection.'],
  [/\bstand ?by\b/, 'Standby means wait, I will call you; it is not an approval.'], [/\b(slow|speed) .*taxi|taxi .*speed\b/, 'Taxi speed: up to about 30 knots straight, 10 in turns.'], [/\bdelivery\b/, 'Clearance is given by Ground here.'], [/\b(center|centre)\b/, 'En route control: Departure hands you on when you leave the area; here Departure keeps you.'], [/\b(controller|your job|become|training|shift|coffee|tired|break)\b/, 'You: controller for fourteen years, night shift, bad coffee, next break in an hour, likes the A320 because they do what they are told.'],
];
// the true answers to what he asks: short lines for the model
export function facts(t, b, stn, x) {
  const out = [], air = !x.onGround, own = (k) => plain(b.peek(k, t, stn, x)).replace(plain(b.f.cs?.say || ''), '').replace(/^[, ]+/, '').replace(/\.$/, '');
  for (const [k, re] of TOPIC) { if (out.length > 3 || !re.test(t) || (air && ['onWay', 'nextTurn', 'braking'].includes(k) && k !== 'braking') || (!air && k === 'distance' && !b.f.rt)) continue; if (k === 'nextTurn' && !b.f.rt) continue; const q = own(k); if (q && !out.some((o) => o.includes(q)) && !/say again|you were broken/.test(q)) out.push(`${{ info: 'Weather', ride: 'Ride', windCheck: 'Wind', howLong: 'His delay', why: 'Reason he waits', traffic: 'That traffic', arrivals: 'Arrivals', queue: 'Traffic now', nextTurn: 'His next turn', where: 'Where he is', status: 'His instructions now', field: 'Airport', onWay: 'On his route' }[k] || k[0].toUpperCase() + k.slice(1)}: ${q}`); }
  for (const [re, k] of KNOW) if (out.length < 5 && re.test(t)) out.push('You know: ' + k);
  return out;
}

// ------------------------------------------------------------------ what the controllers do of their own accord, besides atcBrain's watch()
const watch0 = AtcBrain.prototype.watch;
AtcBrain.prototype.watch = function (now, x) {
  const f = this.f, c = this.ctl, s = c.sim, once = (k, ms) => { f.said ||= {}; if (now - (f.said[k] || 0) < ms) return false; f.said[k] = now; return true; }, stn = f.stn || 'ground';
  // the runway you were promised against the flow, or in an emergency, stays yours while you need it
  if (f.against) { const r = runway(f.arr && !x.onGround ? f.arr : f.rwy), a = x.onGround && f.rt ? this.along() : null; if (r?.id !== f.against || ['departed', 'landed', 'taxiIn', 'new'].includes(f.phase)) { s.close(f.against, 0); f.against = null; } else if (!x.onGround || (a && a.left < 700) || ['holdShort', 'luw', 'takeoff'].includes(f.phase)) s.close(r.id, 25); }
  if (f.first && ['takeoff', 'departed', 'landed'].includes(f.phase)) { f.first = false; for (const a of s.ac) if (s.held(a)) s.order(a, 0); }
  if (f.prio && !x.onGround && ['final', 'land'].includes(f.phase) && once('clearway', 4000)) for (const a of c.finals(runway(f.rwy))) if (a.d < this.final().D + 4000 && a.d > 1500) s.breakOff(a);
  if (f.emg && ['landed', 'taxiIn'].includes(f.phase) && once('emgland', 1e9)) return { stn, ...say(this, stn, 'good landing, stop on the runway if you need to, the fire trucks are with you, say your intentions') };
  // codes that say it without words
  if (x.xpdr > 0 && f.cs) { if (x.sq === '7700' && !f.emg && once('s77', 90000)) return { stn, ...say(this, stn, 'I see you squawking seven seven zero zero, say the nature of your emergency') }; if (x.sq === '7600' && once('s76', 120000)) return { stn, ...say(this, stn, `I see you squawking seven six zero zero, if you read me, ident and continue${x.onGround ? ', hold position' : ', any runway is available'}`) }; if (x.sq === '7500' && once('s75', 120000)) return { stn, ...say(this, stn, 'confirm squawking seven five zero zero') }; }
  // the runway he wanted before is free now
  if (f.wants && now - f.wants.t < 12 * M && once('wants', 9000)) { const g = !f.wants.landing === !!x.onGround && !['holdShort', 'luw', 'takeoff', 'final', 'land', 'departed', 'landed'].includes(f.phase) ? c.judge(f.wants.end, f.wants.landing) : null; if (g?.ok) { const e = f.wants.end; f.wants = null; return { stn, ...say(this, stn, `runway ${rwy(e)} is possible now, do you still want it`) }; } if (!g) f.wants = null; }
  // an instruction he has not answered
  if (f.pending && f.pending.t0 && now - f.pending.t0 > 28000 && !f.pending.asked && ['clearance', 'taxi', 'alt', 'vec', 'hdg', 'freq', 'crossHold', 'push'].includes(f.pending.kind)) { f.pending.asked = true; return { stn: f.pending.stn || stn, ...say(this, stn, `did you copy, ${{ clearance: 'your clearance', taxi: 'the taxi instructions', alt: 'the altitude', vec: 'the heading and altitude', hdg: 'the heading', freq: 'the frequency change', crossHold: 'to hold short', push: 'the push back' }[f.pending.kind]}?`) }; }
  // traffic near you in the air: where to look, how far, how high
  if (!x.onGround && x.alt > 250 && f.radar && once('tfc', 7000)) for (const a of s.ac) { const d = dist(a.m, x.p); if (a.alt < 120 || d > 8500 || d < 400 || Math.abs(a.alt - x.alt) > 500 || Math.abs(angDiff(x.hdg, hdgOf(a.m[0] - x.p[0], a.m[1] - x.p[1]))) > 100 || (f.told ||= []).includes(a.id)) continue; f.told.push(a.id); if (f.told.length > 12) f.told.shift(); return { stn, ...say(this, stn, `traffic ${dig(clock(x.hdg, hdgOf(a.m[0] - x.p[0], a.m[1] - x.p[1])))} o'clock, ${miles(d)}, ${c.who(a)} at ${lvl(Math.max(100, Math.round((a.alt * 3.281 + (PLACE.elev || 0)) / 100) * 100))}, ${c.doing(a)}`) }; }
  // off course for the weather for a while: how is it going
  if (f.hd && f.hdWhy && now - f.hdT > 4 * M && once('hdback', 5 * M)) return { stn, ...say(this, stn, 'how is the weather looking now, say when you can go back on course') };
  if (f.tng && f.phase === 'land' && !x.onGround && x.vs > 500 && x.alt > 150) { Object.assign(f, { phase: 'departed', tng: false, res: null, radar: false, ils: false, up: Math.ceil(((PLACE.elev || 0) + 2900) / 500) * 500, req: null, arrv: false }); return { stn: 'tower', ...say(this, 'tower', `nice one, climb and maintain ${lvl(f.up)}, contact Departure ${this.vars('tower').dep}`) }; }
  return watch0.call(this, now, x);
};
const expect0 = AtcBrain.prototype.expect; AtcBrain.prototype.expect = function (...a) { expect0.apply(this, a); this.f.pending.t0 = Date.now(); this.f.pending.stn = this.f.stn; };
const full0 = AtcBrain.prototype.nowFull; AtcBrain.prototype.nowFull = function () { const f = this.f, b = full0.call(this); return b + (f.hd && !this.c.onGround ? `, heading ${h3(f.hd)} approved${f.hdWhy ? ' for weather' : ''}` : '') + (f.orbit && f.dev > Date.now() && !this.c.onGround ? ', holding' : '') + (f.spdA && !this.c.onGround ? `, speed ${dig(f.spdA)}` : '') + (f.first ? ', going first ahead of the others' : '') + (f.emg ? `, EMERGENCY${f.emg.kind ? ' ' + f.emg.kind : ''}` : f.prio ? ', priority' : '') + (f.visual && f.phase === 'inbound' ? ', visual approach' : ''); };
