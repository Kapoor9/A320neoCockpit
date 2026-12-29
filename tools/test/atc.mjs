// Flies a whole visit through the controllers without drawing: clearance, push, taxi, crossings, wait for real traffic,
// take-off, vectors, landing, taxi in. Prints everything said (yours and theirs). node tools/test/atc.mjs [KJFK|WSSS|VIDP] [seed] [quiet]
const [, , apt = 'KJFK', seed = '1', quiet = ''] = process.argv;
let sd = +seed * 7919 + 13; Math.random = () => { sd = (sd * 1664525 + 1013904223) >>> 0; return sd / 4294967296; };
globalThis.location = { search: '?apt=' + apt }; let T = 1e6; Date.now = () => T; performance.now = () => T;
globalThis.sessionStorage = { getItem: () => null, setItem() {} };
const { TrafficSim, fwd, angDiff } = await import('../../src/world/trafficSim.js'), A = await import('../../src/world/airport.js');
const { Control } = await import('../../src/audio/control.js'), { AtcGen, plain } = await import('../../src/audio/atcPhrases.js'), { AtcBrain } = await import('../../src/audio/atcBrain.js'); await import('../../src/audio/atcSense.js');
const w0 = A.PLACE.flows[A.FLOW].wind.reduce((a, b) => a + b, 0) / 2, sim = new TrafficSim({ n: 12 }), gen = new AtcGen(A.FLOW), env = () => ({ from: w0, kt: 9, gust: 2, vis: 20, base: 1200, mmh: 0, wet: 0 });
const ctl = new Control(sim, gen, env), brain = new AtcBrain(gen, ctl);
const st = A.STANDS.find((s) => s.id === A.OWN_STAND); const me = { p: [...st.stop], hdg: st.hdg, alt: 0, v: 0, on: true, eng: 0, to: false, xp: 0, sq: '7000' };
const bugs = []; let chat = 0; const log = (w, t) => { if (!quiet) console.log(((T - 1e6) / 1000).toFixed(0).padStart(5) + 's', w, plain(t)); };
const ctx = () => ({ p: me.p, hdg: me.hdg, alt: me.alt, ft: me.alt * 3.281, onGround: me.on, v: me.v / 0.5144, engines: me.eng, thrustTO: me.to, xpdr: me.xp, sq: me.sq, gate: me.on && Math.hypot(me.p[0] - st.stop[0], me.p[1] - st.stop[1]) < 15 });
const all = []; const own = () => ({ p: me.p, hdg: me.hdg, alt: me.alt, onGround: me.on });
function step(dt = 0.25, move = null) {
  T += dt * 1000; if (move) move(dt); sim.step(dt, own());
  if (Math.round(T / 250) % 2 === 0) { const r = brain.tick(ctx()); if (r?.say) { all.push(plain(r.say)); if (/undefined|NaN|null/.test(r.say)) bugs.push(r.say); log(`   ${r.stn.toUpperCase()} >`, r.say); return r; } }
  if (Math.round(T / 250) % 24 === 0) for (const q of ['ground', 'tower', 'approach']) { const x = ctl.next(q); if (x) for (const [who, t] of x.lines) { chat++; if (/undefined|NaN|null/.test(t)) bugs.push(t); log(`        (${q} ${who})`, t); } }
  return null;
}
const say = (t, stn = 'ground') => { log('YOU  >', t); const r = brain.handle(t, stn, ctx()); if (r?.say) { all.push(plain(r.say)); if (/undefined|NaN|null/.test(r.say)) bugs.push(r.say); log(`   ${stn.toUpperCase()} >`, r.say); } for (let i = 0; i < 12; i++) step(); return r ? plain(r.say) : ''; };
const rb = (stn) => brain.f.pending && say(brain.goodReadback(), stn);
const waitFor = (f, max = 600, move = null) => { for (let i = 0; i < max * 4; i++) { const r = step(0.25, move); if (f(r)) return r || true; } bugs.push('timed out: ' + f); return null; };
const follow = (vmax = 9) => (dt) => { brain.c = ctx(); const P = brain.path(), a = brain.along(); if (!P) return; let lim = brain.f.phase === 'taxiIn' ? P.len : brain.f.rt.holdS + 2; const k = brain.f.rt.cross.find((q) => !q.ok); if (k) lim = Math.min(lim, k.hold); if (brain.f.gave && !brain.f.gave.done) lim = a.s;
  me.v = Math.min(vmax, Math.sqrt(Math.max(0, lim - a.s))); const s = Math.min(lim, a.s + me.v * dt), q = P.at(Math.max(s, a.s)); if (s > a.s) { me.hdg = P.hdg(s); me.p = q; } else me.v = 0; };
export { sim, ctl, brain, me, step, say, rb, waitFor, follow, T, bugs, all, A, angDiff, fwd };

for (let i = 0; i < 240; i++) step();
say(`${A.PLACE.ground} indigo 245 good evening, request clearance to boston`); if (!brain.f.dest) say('mumbai'); rb('ground');
say('what runway in use'); say('request pushback');
if (brain.f.wantPush) { say('why are we waiting'); waitFor(() => brain.f.pushOk, 400); } rb('ground');
me.p = [...st.laneAt]; me.hdg = { north: 0, east: 90, south: 180, west: 270 }[brain.f.face]; me.eng = 2; for (let i = 0; i < 80; i++) step();
say('request taxi runway 5 left'); say('ground, request taxi'); rb('ground'); say('which way do we go next'); say('who is that ahead of us'); say('what number are we'); say('where are we');
waitFor((r) => { if (r) rb(r.stn); return ['handoff', 'tower'].includes(brain.f.phase); }, 900, follow()); rb('ground');
waitFor(() => me.v < 0.1, 300, follow()); me.xp = 0; say('tower indigo 245 holding short, ready for departure', 'tower'); me.xp = 1; me.sq = brain.f.sq;
if (/transponder/.test(all.at(-1)) || brain.f.phase === 'tower') say('transponder on, ready for departure', 'tower'); rb('tower');
if (brain.f.phase === 'holdShort') { say('why are we holding', 'tower'); say('how long', 'tower'); waitFor(() => brain.f.phase !== 'holdShort', 900); } rb('tower');
{ const E = A.runwayEnd(brain.f.rwy), [s] = E.r.S(me.p); me.p = E.r.P(s, 0); me.hdg = E.hdg; }
if (brain.f.phase === 'luw') { for (let i = 0; i < 20; i++) step(); say('ready to roll', 'tower'); waitFor(() => brain.f.phase === 'takeoff', 400); } rb('tower');
{ const u = ctl.user(brain.R(), 0); if (u) bugs.push('cleared for take-off with ' + ctl.reason(u)); }
me.to = true; waitFor(() => brain.f.phase === 'departed', 200, (dt) => { me.v = Math.min(80, me.v + 2 * dt); const f = fwd(me.hdg); me.p = [me.p[0] + f[0] * me.v * dt, me.p[1] + f[1] * me.v * dt]; if (me.v > 75) { me.on = false; me.alt += 10 * dt; } }); me.to = false;
let want = me.hdg, lvl = 1500; const fly = (dt) => { me.v = 85; const d = angDiff(me.hdg, want); me.hdg = (me.hdg + Math.max(-3 * dt, Math.min(3 * dt, d)) + 360) % 360; const f = fwd(me.hdg); me.p = [me.p[0] + f[0] * me.v * dt, me.p[1] + f[1] * me.v * dt]; me.alt += Math.max(-8 * dt, Math.min(8 * dt, lvl - me.alt)); };
say('departure indigo 245 passing 1500', 'approach'); say('request climb flight level 240', 'approach'); say('request vectors ils approach to land', 'approach');

let n = 0; waitFor(() => { if (brain.f.phase === 'vector') want = brain.f.vh; lvl = (brain.f.va || 3000) / 3.281; if (['inbound', 'final'].includes(brain.f.phase) || brain.f.leg === 'join') { const { D, y, E } = brain.final(), q = y * (E.r.n[0] * Math.cos(E.hdg * Math.PI / 180) - E.r.n[1] * Math.sin(E.hdg * Math.PI / 180) > 0 ? 1 : -1); if (Math.abs(q) < 1500) want = E.hdg - Math.max(-25, Math.min(25, q / 25)); lvl = Math.min(610, Math.max(5, D * 0.0524)); } return brain.f.phase === 'final'; }, 2500, fly);
const land = (dt) => { const { D, y, E } = brain.final(), q = y * (E.r.n[0] * Math.cos(E.hdg * Math.PI / 180) - E.r.n[1] * Math.sin(E.hdg * Math.PI / 180) > 0 ? 1 : -1); want = E.hdg - Math.max(-25, Math.min(25, q / 25)); lvl = Math.max(0, D * 0.0524); if (me.on) { me.v = Math.max(12, me.v - 2 * dt); const f = fwd(E.hdg); me.p = [me.p[0] + f[0] * me.v * dt, me.p[1] + f[1] * me.v * dt]; return; } fly(dt); me.v = 72; if (D < -300) { me.on = true; me.alt = 0; } };
const L = []; { const o = fly; } say(`tower indigo 245 established runway ${parseInt(brain.f.rwy)} ${{ L: 'left', R: 'right', C: 'center' }[brain.f.rwy.slice(-1)] || ''}`, 'tower'); rb('tower');
waitFor(() => { return ['landed', 'departed'].includes(brain.f.phase); }, 600, land);
if (brain.f.phase === 'landed') { rb('tower'); const E = A.runwayEnd(brain.f.rwy), x = ctl.sim.constructor; const N = A.nearestTaxiNode(me.p); me.p = [...N.p]; me.v = 0; say('ground indigo 245 clear of runway', 'ground'); rb('ground'); waitFor((r) => { if (r) rb(r.stn); const a = brain.along(); return !a || a.s > brain.path().len - 15; }, 1500, follow()); }
console.log(apt, A.FLOW, 'seed', seed, 'end phase', brain.f.phase, '| overheard lines', chat, '| problems', bugs.length ? bugs : 'none');
