// One engine, and the autobrake: the lines of the real systems, taken out and run. node tools/test/ground.mjs
import { readFileSync } from 'node:fs';
const src = (f) => readFileSync(new URL('../../src/cockpit/sim/' + f, import.meta.url), 'utf8'), cut = (s, a, b) => { const i = s.indexOf(a), j = s.indexOf(b, i); if (i < 0 || j < 0) throw new Error('moved: ' + a); return s.slice(i, j); };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), approach = (v, t, r, dt) => v + (t - v) * (1 - Math.exp(-r * dt)); let bad = 0; const ok = (n, c) => { if (!c) bad++; console.log((c ? 'ok   ' : 'WRONG ') + n); };
const hyd = new Function('S', 'E', 'dt', 'approach', cut(src('systems.js'), 'const H = S.hyd;', '// --- fuel'));
const run = (n2, sw = {}) => { const V = { 'hyd.eng1Pump': true, 'hyd.eng2Pump': true, 'hyd.ptu': true, 'hyd.blueElec': true, 'hyd.yellowElec': false, ...sw }, S = { hyd: { G: 0, B: 0, Y: 0 }, eng: n2.map((x) => ({ n2: x, running: x > 50 })) }; for (let i = 0; i < 1800; i++) hyd.call({ v: (k) => V[k] }, S, { ac1: true, ac2: true, dc2: true }, 1 / 60, approach); return S.hyd; };
for (const [n, e, f] of [['engine 1 only: green, blue and yellow (steering) all up', [60, 0], (H) => H.G > 2900 && H.B > 2900 && H.Y > 2800], ['engine 2 only: the same', [0, 60], (H) => H.G > 2800 && H.B > 2900 && H.Y > 2900], ['both', [60, 60], (H) => H.G > 2900 && H.Y > 2900 && !H.ptu], ['none', [0, 0], (H) => H.G < 1 && H.Y < 1]]) { const H = run(e); ok(`${n} (G ${H.G | 0} B ${H.B | 0} Y ${H.Y | 0})`, f(H)); }
{ const H = run([60, 0], { 'hyd.ptu': false }); ok('engine 1 only, PTU off: no yellow', H.Y < 1 && H.G > 2900); }
const code = cut(src('aircraft.js'), "const ab = this.v('gearBrake.abrkLO')", '// ---- pull up'), brk = new Function('S', 'own', 'N', 'fm', 'sim', 't', 'dt', 'clamp', code);
for (const m of ['LO', 'MED', 'MAX']) {
  const C = { abrkLO: { value: false }, abrkMED: { value: false }, abrkMAX: { value: false } }; C['abrk' + m].value = true; const sim = { get: (k) => C[k.split('.')[1]], set: (c, v) => { c.value = v; } }, A = { v: (k) => C[k.split('.')[1]]?.value, say() {} }, S = {}, own = {}, fm = { fs: [0], gndSpl: 0 };
  for (let i = 0; i < 60; i++) brk.call(A, S, own, { onGround: true, gs: 5 }, fm, sim, i / 60, 1 / 60, clamp); const armed = C['abrk' + m].value; let gs = 135, off = null, on = 0; fm.gndSpl = 1;
  for (let i = 60; i < 7200 && gs > 50; i++) { brk.call(A, S, own, { onGround: true, gs }, fm, sim, i / 60, 1 / 60, clamp); const d = Math.min(9, (own.autoBrake || 0) * 9) + 0.3; fm.fs[0] = -d; if (own.autoBrake > 0.05) on = 1; if (off === null && on && !C['abrk' + m].value) off = [gs, own.autoBrake]; gs -= (d / 60) * 1.944; }
  ok(`${m}: stays armed while taxiing, brakes, off at ${off?.[0].toFixed(1)} kt with brake ${off?.[1]}`, armed && on && off && off[0] <= 60 && off[0] > 59.5 && off[1] === 0);
}
process.exit(bad ? 1 : 0);
