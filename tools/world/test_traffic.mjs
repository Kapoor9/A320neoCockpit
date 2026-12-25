// Runs hours of airport traffic without drawing and counts faults. node tools/world/test_traffic.mjs [KJFK|WSSS|VIDP] [hours] [scenario]
const [, , apt = 'KJFK', hours = '3', scen = 'none', seed = '1'] = process.argv;
let sd = +seed * 7919 + 13; Math.random = () => { sd = (sd * 1664525 + 1013904223) >>> 0; return sd / 4294967296; };
globalThis.location = { search: '?apt=' + apt };
const { TrafficSim, fwd, angDiff } = await import('../../src/world/trafficSim.js'); const A = await import('../../src/world/airport.js');
const sim = new TrafficSim(), dt = 0.1, dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const F = { offLine: 0, close: 0, incursion: 0, jump: 0, spin: 0, ownRwy: 0 }, ex = {}; const note = (k, s) => { F[k]++; (ex[k] ||= []).length < 4 && ex[k].push(s); };
const segD = (p, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(a[0] + dx * t - p[0], a[1] + dy * t - p[1]); };
const lineD = (p) => { let b = 1e9; for (const e of A.NET.edges) for (let i = 1; i < e.pts.length; i++) b = Math.min(b, segD(p, e.pts[i - 1], e.pts[i])); for (const r of A.RUNWAYS) b = Math.min(b, segD(p, r.a, r.b)); return b; };
const R = A.runwayEnd(A.DEP[0]); let own = null; if (scen === 'rwy') own = { p: R.r.P(R.sStart + R.dir * 60, 0), hdg: R.hdg, alt: 0, v: 0, onGround: true };
if (scen === 'gate') { const s = A.STANDS.find((x) => x.id === A.OWN_STAND); own = { p: s.stop, hdg: s.hdg, alt: 0, v: 0, onGround: true }; }
if (scen === 'taxiway') { const e = A.NET.edges.filter((x) => x.kind === 'taxi' && x.len > 150)[+seed * 7]; const m = e.pts[e.pts.length >> 1], q = e.pts[(e.pts.length >> 1) - 1]; own = { p: m, hdg: (Math.atan2(m[0] - q[0], m[1] - q[1]) * 57.3 + 360) % 360, alt: 0, v: 0, onGround: true }; }
let ownClose = 0; let taxiT = 0, waitT = 0, maxStuck = 0, maxQ = 0; const last = new Map(); const T = +hours * 3600;
for (let i = 0; i * dt < T; i++) {
  const o2 = scen === 'rwy' && i * dt > T / 2 ? null : own; sim.step(dt, o2);
  for (const a of sim.ac) { const L = last.get(a.id); if (L && dist(L.m, a.m) > Math.max(1, a.v * dt * 1.6 + 0.3)) note('jump', `${a.state} ${dist(L.m, a.m).toFixed(1)}m`); if (L && Math.abs(angDiff(L.h, a.hdg)) > 4 && a.alt < 1) note('spin', `${a.state} ${angDiff(L.h, a.hdg).toFixed(0)}`); last.set(a.id, { m: [...a.m], h: a.hdg }); }
  if (globalThis.process.env.TRACE && i % 600 === 0 && i * dt > +process.env.TRACE && i * dt < +process.env.TRACE + 900) console.log(Math.round(i * dt), sim.ac.filter((a) => a.state !== 'parked').map((a) => `#${a.id} ${a.state} v${a.v.toFixed(0)} s${a.s?.toFixed?.(0)}/${a.path?.len.toFixed(0)} why:${a.why?.id ? '#' + a.why.id : a.why} lock:${a.lock || ''} hold:${a.holdS?.toFixed(0) ?? ''} X:${(a.cross || []).map((c) => c.r.id + '@' + c.hold.toFixed(0) + '-' + c.clear.toFixed(0) + ':' + c.ok)}`).join('\n      '));
  if (i % 10) continue;
  const G = sim.ac.filter((a) => a.alt < 2 && a.state !== 'final' && a.state !== 'goaround'); maxQ = Math.max(maxQ, G.filter((a) => a.holding).length);
  for (const a of G) { if (a.state === 'parked' || a.state === 'dock') continue; taxiT++; if (a.v < 0.1) waitT++; maxStuck = Math.max(maxStuck, a.stuck);
    if (i % 50 === 0 && ['taxi', 'taxiIn', 'lineup', 'rollout'].includes(a.state)) { const d = lineD(a.m); if (d > 12 && a.s > 70) note('offLine', `#${a.id} ${a.state} ${d.toFixed(0)}m at ${a.m.map(Math.round)}`); }
    if (o2 && dist(a.m, o2.p) < 34) { ownClose++; note('close', `#${a.id} ${a.state} / YOU ${dist(a.m, o2.p).toFixed(0)}m v${a.v.toFixed(1)}`); }
    for (const b of G) if (b.id > a.id && b.state !== 'parked' && b.state !== 'dock') { const d = dist(a.m, b.m); if (d < 40) note('close', `#${a.id} ${a.state} / #${b.id} ${b.state} ${d.toFixed(0)}m t=${sim.t.toFixed(0)}`); } }
  for (const r of A.RUNWAYS) { const on = sim.ac.filter((a) => a.alt < 15 && a.state !== 'parked' && (() => { const [s, d] = r.S(a.m); return s > 0 && s < r.len && Math.abs(d) < r.w / 2 + 12; })()); if (on.length > 1) note('incursion', on.map((a) => `#${a.id} ${a.state} v${a.v.toFixed(0)}`).join(' + ') + ' ' + r.id);
    if (o2 && scen === 'rwy' && r === R.r && on.length) note('ownRwy', on.map((a) => a.state).join()); }
}
console.log(apt, A.FLOW, scen, 'h=' + hours, JSON.stringify(sim.stats), JSON.stringify(F), `waiting ${(100 * waitT / taxiT).toFixed(0)}% maxStuck ${maxStuck.toFixed(0)}s queue ${maxQ} now ${sim.ac.map((a) => a.state).join(',')}`); for (const k in ex) console.log('  ', k, ex[k].join(' | '));
