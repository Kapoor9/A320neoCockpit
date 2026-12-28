// Flight replay. Everything that makes up the flight is recorded all the time, from the moment the page opens:
//  - the aircraft's motion, control surfaces, gear and engines, 20 times a second (drawn smoothly in between);
//  - every switch, lever and knob, and the state of every system, whenever something changes;
//  - the other aircraft, the time of day and the weather.
// Playing it back puts these into the same model that draws the live flight, so everything is as it was - outside and in,
// the displays, the lights, the engine sound, the callouts, the tyre smoke - from any camera. The live flight waits,
// untouched, and carries on from where it was when you leave.
import * as THREE from 'three';
import { U } from '../world/shade.js';

const HZ = 20, N = 48, ROWS = HZ * 60, KEEP = 240;   // a chunk is a minute; four hours are kept
const FM = ['flaps', 'gear', 'spoil', 'gndSpl', 'da', 'de', 'dr', 'ih', 'nz', 'buffet', 'aProt', 'aMaxD', 'blend', 'airT', 'stall'];
const SKIP = new Set(['nav', 'mcdu', 'calls']);      // (the MCDUs keep their live pages; nav follows from the position)
const enc = (v) => JSON.stringify(v, (k, x) => (x instanceof Set ? { __set: [...x] } : x)), dec = (s) => (s === undefined ? undefined : JSON.parse(s, (k, x) => (x && x.__set ? new Set(x.__set) : x)));
const hms = (s) => { s = Math.max(0, Math.round(s)); const h = (s / 3600) | 0, m = ((s / 60) | 0) % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s % 60).padStart(2, '0'); };

// a list of changes per name: [time, value], found by time
class Log {
  constructor() { this.m = new Map(); }
  put(k, t, v) { let L = this.m.get(k); if (!L) this.m.set(k, (L = { t: [], v: [], i: 0 })); if (L.t.length && L.v[L.v.length - 1] === v) return; L.t.push(t); L.v.push(v); }
  at(L, t) { let i = L.i; if (i >= L.t.length || L.t[i] > t) i = 0; if (L.t[i] > t) return undefined; if (L.t.length - i > 40 && L.t[Math.min(L.t.length - 1, i + 20)] <= t) { let a = i, b = L.t.length - 1; while (a < b) { const c = (a + b + 1) >> 1; if (L.t[c] <= t) a = c; else b = c - 1; } i = a; } while (i + 1 < L.t.length && L.t[i + 1] <= t) i++; L.i = i; return L.v[i]; }
  trim(t) { for (const L of this.m.values()) { let n = 0; while (n + 1 < L.t.length && L.t[n + 1] <= t) n++; if (n) { L.t.splice(0, n); L.v.splice(0, n); L.i = 0; } } }
}

export class Replay {
  constructor({ own, systems, sim, world, drone, setTime }) {
    Object.assign(this, { own, systems, sim, world, drone, setTime }); this.on = false; this.t = 0; this.my = {}; this.chunks = []; this.first = 0; this.n = 0; this.acc = 0; this.k = 0;
    this.ctl = new Log(); this.sys = new Log(); this.env = new Log(); this.ap = new Log(); this.traf = { t: [], v: [], i: 0 }; this.marks = []; this.touches = []; this.speed = 1; this.play = true; this.q0 = new THREE.Quaternion(); this.q1 = new THREE.Quaternion();
    this.ui(); const rt = own.resetTo; own.resetTo = (w) => { this.close(); return rt.call(own, w); };   // a new start ends the replay
  }
  get t0() { return this.first * 60; } get end() { return (this.first * ROWS + this.n - 1) / HZ; }

  // ------------------------------------------------------------------ recording
  record(dt) {
    if (this.on || !this.own?.fm) return; this.t += dt; this.acc += dt; const fm = this.own.fm;
    if (fm.touch && fm.touch !== this.lt) { this.lt = fm.touch; this.touches.push({ t: this.now(), v: fm.touch.v, i: fm.touch.i }); }
    if (this.acc < 1 / HZ) return; this.acc = Math.min(this.acc - 1 / HZ, 1 / HZ);
    const t = (this.first * ROWS + this.n) / HZ, r = this.n % ROWS, c = (this.n / ROWS) | 0; if (!this.chunks[c]) this.chunks[c] = new Float64Array(ROWS * N);
    const A = this.chunks[c], S = this.systems.s, nav = this.own.nav, wow = (fm.wow[0] ? 1 : 0) + (fm.wow[1] ? 2 : 0) + (fm.wow[2] ? 4 : 0); let o = r * N;
    for (const v of [...fm.pos, ...fm.q, ...fm.vel, ...fm.w]) A[o++] = v; for (const f of FM) A[o++] = +fm[f] || 0;
    A[o++] = wow; A[o++] = nav.lat; A[o++] = nav.lon; A[o++] = nav.gamma || 0; A[o++] = this.own.groundY || 0; A[o++] = this.own.brakeT || 0; for (const E of S.eng) { A[o++] = E.n1; A[o++] = E.n2; } A[o++] = fm.wind?.[0] || 0; A[o++] = fm.wind?.[1] || 0;
    this.n++; const w = this.wow; this.wow = wow; if (w !== undefined && t - (this.markT ?? -9) > 4) { if (!wow && w && fm.info().ias > 80) this.mark(t, 'Take-off'); else if (wow && !w) this.mark(t, 'Touchdown'); }
    if (this.p0 && Math.hypot(fm.pos[0] - this.p0[0], fm.pos[1] - this.p0[1]) > 400) this.mark(t, 'New start'); this.p0 = [...fm.pos];
    const k = this.k++; if (k % 2 === 0) this.controls(t); if (k % 5 === 0) this.state(t); if (k % 8 === 0) this.traffic(t); if (k % 20 === 0) this.weather(t);
    if (this.chunks.length > KEEP) { const d = 30; this.chunks.splice(0, d); this.first += d; this.n -= d * ROWS; const a = this.t0; for (const L of [this.ctl, this.sys, this.env, this.ap]) L.trim(a); const T = this.traf; let i = 0; while (i < T.t.length && T.t[i] < a) i++; T.t.splice(0, i); T.v.splice(0, i); T.i = 0; this.marks = this.marks.filter((m) => m.t >= a); this.touches = this.touches.filter((m) => m.t >= a); }
  }
  // the middle of the map has moved (handover.js): what is recorded so far moves with it, a minute of flight at a time
  moveFrame(M) {
    const rows = this.n, C = this.chunks, one = (c, r) => { const A = C[c], o = r * N, [n, e] = M.map(A[o], A[o + 1]), [vn, ve] = M.vec(A[o + 7], A[o + 8]), q = M.quat([A[o + 3], A[o + 4], A[o + 5], A[o + 6]]); A[o] = n; A[o + 1] = e; A[o + 2] -= M.dy; for (let k = 0; k < 4; k++) A[o + 3 + k] = q[k]; A[o + 7] = vn; A[o + 8] = ve; const g = 13 + FM.length + 1; A[o + g + 2] -= M.g; A[o + g + 3] += M.dy; const w = N - 1; void w; };
    for (let i = 0; i < rows; i++) one((i / ROWS) | 0, i % ROWS); for (let i = 0; i < this.traf.v.length; i++) this.traf.v[i] = []; if (this.p0) this.p0 = [...this.own.fm.pos];
  }
  now() { return (this.first * ROWS + this.n) / HZ; }
  mark(t, name) { this.markT = t; this.marks.push({ t, name }); }
  controls(t) { for (const c of this.sim.controls.values()) { if (c.kind === 'ind') continue; const v = c.value; this.ctl.put(c.id, t, v !== null && typeof v === 'object' ? enc(v) : v); } }
  state(t) {
    const S = this.systems.s; for (const k of Object.keys(S)) { if (SKIP.has(k)) continue; let s; try { s = enc(S[k]); } catch { SKIP.add(k); continue; } this.sys.put(k, t, s); }
    const P = this.own.ap; for (const k of Object.keys(P)) { const v = P[k]; if (k === 'own' || typeof v === 'function' || (v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Set) && Object.getPrototypeOf(v) !== Object.prototype)) continue; let s; try { s = typeof v === 'number' ? enc(+v.toFixed(4)) : enc(v); } catch { continue; } if (s && s.length < 3000) this.ap.put(k, t, s); }
  }
  traffic(t) { const T = this.world.traffic?.sim; if (!T) return; this.traf.t.push(t); const L = (this.kept ??= new Map()), old = this.traf.v[this.traf.v.length - 1]; let same = old?.length === T.ac.length; const N = T.ac.map((a, i) => { const p = L.get(a.id); if (p && p.m[0] === a.m[0] && p.m[1] === a.m[1] && p.hdg === a.hdg && p.alt === a.alt && p.pitch === a.pitch && p.v === a.v && p.state === a.state && p.slot === a.slot && p.stand === a.stand) { if (old?.[i] !== p) same = false; return p; } same = false; const q = { id: a.id, slot: a.slot, state: a.state, stand: a.stand, m: [a.m[0], a.m[1]], alt: a.alt, hdg: a.hdg, pitch: a.pitch, v: a.v, kind: a.kind }; L.set(a.id, q); return q; }); this.traf.v.push(same ? old : N); }
  weather(t) { const w = this.world.weather; this.env.put('hours', t, Math.round(this.world.hours * 1000) / 1000); for (const k of ['mode', 'cover', 'rainS', 'groundSet']) this.env.put(k, t, w[k] ?? null); this.env.put('wet', t, Math.round(U.wet.value * 200) / 200); this.env.put('pool', t, Math.round(U.pool.value * 200) / 200); }

  // ------------------------------------------------------------------ playing back
  // (the live flight's own objects are set aside, not changed: playing back puts fresh ones in their place)
  open() {
    if (this.on || this.n < HZ * 3) return; const o = this.own, fm = o.fm, S = this.systems.s, T = this.world.traffic?.sim, w = this.world.weather; this.controls(this.end); this.state(this.end);
    this.live = { fm: { ...fm, pos: [...fm.pos], vel: [...fm.vel], w: [...fm.w], q: [...fm.q] }, nav: { lat: o.nav.lat, lon: o.nav.lon, gamma: o.nav.gamma }, groundY: o.groundY, brakeT: o.brakeT, t: this.systems.t, touch: fm.touch, ac: T?.ac, own: T?.own, hours: this.world.hours, wx: [w.mode, w.cover, w.rainS, w.groundSet], wet: [U.wet.value, U.pool.value], S: Object.fromEntries(Object.keys(S).filter((k) => !SKIP.has(k)).map((k) => [k, S[k]])), C: new Map([...this.sim.controls.values()].filter((c) => c.kind !== 'ind').map((c) => [c, c.value !== null && typeof c.value === 'object' ? enc(c.value) : c.value])), ap: { ...o.ap }, view: [this.drone.active, this.drone.mode, this.drone.cab?.seat] };
    this.my = {}; this.rowIn(true); this.on = true; this.systems.replaying = true; this.play = true; this.speed = 1; const last = this.marks.filter((m) => m.name === 'New start').pop(); this.pt = Math.max(this.t0, last && this.end - last.t > 20 ? last.t + 0.2 : this.t0); this.last = this.pt; this.bar.style.display = 'flex'; document.body.classList.add('rp-on'); this.btn?.classList.add('sel'); if (!this.drone.active) this.drone.view(6); this.apply(this.pt, true); this.show(true);
  }
  close() {
    if (!this.on) return; const L = this.live, o = this.own, fm = o.fm, S = this.systems.s, T = this.world.traffic?.sim, w = this.world.weather; this.on = false; this.systems.replaying = false; this.mute(false); this.rowIn(false);
    Object.assign(fm, L.fm); fm.touch = L.touch; o.lastTouch = L.touch; this.world.weather.fallRain.lastT = L.touch; Object.assign(o.nav, L.nav); o.groundY = L.groundY; o.groundFt = o.groundY * 3.28084; o.brakeT = L.brakeT; for (const k in L.S) S[k] = L.S[k]; this.systems.t = L.t; Object.assign(o.ap, L.ap);
    for (const [c, v] of L.C) this.setCtl(c, v); if (T) { T.ac = L.ac; T.own = L.own; } this.setTime(L.hours); [w.mode, w.cover, w.rainS, w.groundSet] = L.wx; [U.wet.value, U.pool.value] = L.wet; o._vis = null; o.sync();
    this.bar.style.display = 'none'; document.body.classList.remove('rp-on'); this.btn?.classList.remove('sel'); if (!L.view[0]) this.drone.view(1); this.sim.dirty = true;
  }
  setCtl(c, v) { const obj = typeof v === 'string' && /^[[{]/.test(v), cur = c.value !== null && typeof c.value === 'object' ? enc(c.value) : c.value; if (v === undefined || cur === v) return; c.value = obj ? dec(v) : v; try { this.sim.visual(c); } catch { /* a control without a moving part */ } this.sim.dirty = true; }
  row(i) { i = Math.max(0, Math.min(this.n - 1, i)); return [this.chunks[(i / ROWS) | 0], (i % ROWS) * N]; }
  apply(t, jump = false) {
    const o = this.own, fm = o.fm, f = (t - this.t0) * HZ, i = Math.max(0, Math.min(this.n - 2, Math.floor(f))), u0 = Math.max(0, Math.min(1, f - i)), [A, a] = this.row(i), [B, b] = this.row(i + 1);
    const u = Math.hypot(B[b] - A[a], B[b + 1] - A[a + 1]) > 60 ? 0 : u0, L = (k) => A[a + k] + (B[b + k] - A[a + k]) * u, h = 1 / HZ, u2 = u * u, u3 = u2 * u;   // (a jump to another start is not flown through)
    for (let k = 0; k < 3; k++) fm.pos[k] = u ? (2 * u3 - 3 * u2 + 1) * A[a + k] + (u3 - 2 * u2 + u) * h * A[a + 7 + k] + (3 * u2 - 2 * u3) * B[b + k] + (u3 - u2) * h * B[b + 7 + k] : A[a + k];   // along the flown curve, not from point to point
    { const s = A[a + 3] * B[b + 3] + A[a + 4] * B[b + 4] + A[a + 5] * B[b + 5] + A[a + 6] * B[b + 6] < 0 ? -1 : 1, q = [3, 4, 5, 6].map((k) => A[a + k] * (1 - u) + s * B[b + k] * u), l = Math.hypot(...q) || 1; fm.q = q.map((x) => x / l); }
    for (let k = 0; k < 3; k++) { fm.vel[k] = L(7 + k); fm.w[k] = L(10 + k); } let k = 13; for (const n of FM) fm[n] = L(k++); fm.stall = A[a + k - 1] > 0.5;
    const wow = A[a + k++]; fm.wow = [!!(wow & 1), !!(wow & 2), !!(wow & 4)]; fm.crashed = null; o.nav.lat = L(k++); o.nav.lon = L(k++); o.nav.gamma = L(k++); o.groundY = L(k++); o.groundFt = o.groundY * 3.28084; o.brakeT = L(k++); const S = this.systems.s; this.eng = [L(k), L(k + 1), L(k + 2), L(k + 3)]; fm.wind = [L(k + 4), L(k + 5), 0];
    o.m = fm.mainGear(); { const I = fm.info(); o.hdg = I.hdg; o.u = I.u; }
    for (const [id, X] of this.ctl.m) { const c = this.sim.get(id); if (c) this.setCtl(c, this.ctl.at(X, t)); }
    this.setState(t); for (const [n, X] of this.ap.m) { const v = this.ap.at(X, t); if (v !== undefined && X.s !== v) { X.s = v; o.ap[n] = dec(v); } } if (!(o.ap.vertArm instanceof Set)) o.ap.vertArm = new Set();
    for (const [n, X] of this.env.m) { if (n === 'hours' ? this.my.time : this.my.wx) continue; const v = this.env.at(X, t); if (v === undefined) continue; if (n === 'hours') { if (Math.abs(v - this.world.hours) > 0.002) this.setTime(v); } else if (n === 'wet' || n === 'pool') U[n].value = v; else this.world.weather[n] = v; }
    { const T = this.traf, sim = this.world.traffic?.sim; if (sim && T.t.length) { let j = T.i; if (T.t[j] > t) j = 0; while (j + 1 < T.t.length && T.t[j + 1] <= t) j++; T.i = j; const X = T.v[j], Y = T.v[j + 1], g = Y ? Math.min(1, Math.max(0, (t - T.t[j]) / (T.t[j + 1] - T.t[j]))) : 0; this.sm ??= new Map();
      sim.ac = X.map((x) => { const y = Y?.find((q) => q.id === x.id), z = this.sm.get(x.id) || {}; this.sm.set(x.id, z); const smk = z.state === x.state ? z.smk : false; Object.assign(z, x); z.smk = smk; if (y && Math.hypot(y.m[0] - x.m[0], y.m[1] - x.m[1]) < 300) { z.m = [x.m[0] + (y.m[0] - x.m[0]) * g, x.m[1] + (y.m[1] - x.m[1]) * g]; z.alt = x.alt + (y.alt - x.alt) * g; z.pitch = x.pitch + (y.pitch - x.pitch) * g; z.hdg = (x.hdg + (((y.hdg - x.hdg + 540) % 360) - 180) * g + 360) % 360; } return z; }); } }
    if (!jump && this.play && t > this.last) for (const m of this.touches) if (m.t > this.last && m.t <= t) fm.touch = { v: m.v, i: m.i, at: performance.now() };
    if (jump) { o._vis = null; this.drone.fly = null; this.world.weather.fallRain.pf.p.array.fill(-99); this.world.weather.fallRain.pf.p.needsUpdate = true; for (const X of this.sys.m.values()) X.s = undefined; } this.last = t;
  }
  // the systems' state: again after every tick of the live logic, which would drift away from it
  setState(t = this.pt) { const S = this.systems.s; for (const [n, X] of this.sys.m) { const v = this.sys.at(X, t); if (v !== undefined) S[n] = dec(v); } if (S.t !== undefined) this.systems.t = S.t; if (this.eng) { S.eng[0].n1 = this.eng[0]; S.eng[0].n2 = this.eng[1]; S.eng[1].n1 = this.eng[2]; S.eng[1].n2 = this.eng[3]; } }
  mute(on) { const a = this.systems.sound?.audio; if (this.muted === on || !a?.talk) return; this.muted = on; a.talk.gain.setTargetAtTime(on ? 0 : 1, a.ctx.currentTime, 0.08); }
  step(dt) {
    if (!this.on) return; if (this.play && !this.drag) { this.pt += dt * this.speed; if (this.pt >= this.end) { this.pt = this.end; this.play = false; } }
    const jump = Math.abs(this.pt - this.last) > 1.2 * Math.max(1, this.speed) || this.pt < this.last; if (jump || this.play || this.redo) { this.apply(this.pt, jump); this.redo = false; }
    this.mute(!this.play); const o = this.own; try { if (this.play) { o.t = (o.t || 0) + dt; o.feel(dt, true); } } catch { /* no shake */ } this.world.photo?.follow(o.nav, o.fm.pose().e, o.fm.pose().n); o.sync(); this.show();
  }
  seek(t) { this.pt = Math.max(this.t0, Math.min(this.end, t)); this.redo = true; this.show(true); }

  // ------------------------------------------------------------------ the bar: play, speed, timeline with take-offs and landings
  ui() {
    const st = document.createElement('style'); st.textContent = `body.rp-on #atc-hud,body.rp-on #fma-strip,body.rp-on #menu-btn,body.rp-on #views,body.rp-on #sim-rate,body.rp-on #toast,body.rp-on #gnd-hud button,body.rp-on #fp-tab,body.rp-on #fp{display:none!important}
#rp{position:fixed;left:50%;transform:translateX(-50%);bottom:calc(var(--bh,0px) + 92px);z-index:8;display:none;align-items:center;gap:8px;background:rgba(14,18,24,.86);color:#e6ecf2;font:13px system-ui,sans-serif;padding:8px 12px;border-radius:10px;width:min(860px,calc(100vw - 24px));box-sizing:border-box;user-select:none}
#rp{flex-wrap:wrap}#rp .cr{display:none;flex-basis:100%;flex-wrap:wrap;align-items:center;gap:8px 6px;border-top:1px solid #47515a;padding-top:8px}#rp.open .cr{display:flex}#rp button.sel{background:#4a5661;border-color:#ffb74a}
#rp button{background:#2b333b;color:#e6ecf2;border:1px solid #47515a;border-radius:6px;font:600 13px system-ui;padding:6px 10px;cursor:pointer;min-width:36px}#rp button:hover{background:#3a444d}#rp select{background:#2b333b;color:#e6ecf2;border:1px solid #47515a;border-radius:6px;padding:5px;font:13px system-ui}
#rp .tl{position:relative;flex:1;min-width:160px;height:30px;cursor:pointer;touch-action:none}#rp .tl .ln{position:absolute;left:0;right:0;top:13px;height:4px;border-radius:2px;background:#47515a}#rp .tl .dn{position:absolute;left:0;top:13px;height:4px;border-radius:2px;background:#ffb74a}#rp .tl .hd{position:absolute;top:7px;width:16px;height:16px;margin-left:-8px;border-radius:50%;background:#fff;box-shadow:0 1px 4px #0008}
#rp .mk{position:absolute;top:9px;width:3px;height:12px;margin-left:-1px;background:#7fd3ff;border-radius:1px}#rp .mk.d{background:#8be28b}#rp .mk.n{background:#8a949d}#rp .tm{font-variant-numeric:tabular-nums;white-space:nowrap}`; document.head.appendChild(st);
    const b = (this.bar = document.createElement('div')); b.id = 'rp'; b.innerHTML = '<button data-a="start" title="To the start">⏮</button><button data-a="back" title="10 s back (←)">−10</button><button data-a="play" title="Play / pause (Space)">❚❚</button><button data-a="fwd" title="10 s on (→)">+10</button><div class="tl" title="Drag through the flight. Blue: take-off, green: touchdown"><div class="ln"></div><div class="dn"></div><div class="hd"></div></div><span class="tm"></span><select title="Speed"><option value="0.25">¼×</option><option value="0.5">½×</option><option value="1" selected>1×</option><option value="2">2×</option><option value="4">4×</option><option value="8">8×</option><option value="16">16×</option></select><button data-a="cond" title="Watch this flight at another time of day, in other weather, on a wet or dry runway">Time &amp; weather</button><button data-a="exit" title="Back to the live flight (Esc)">Exit</button>';
    // the same sliders as in the bar below come up here, and act on the replay alone: leaving it, the live flight has its own weather back
    const cr = (this.cr = document.createElement('div')); cr.className = 'cr'; cr.innerHTML = '<button data-a="rec" title="Back to the time and weather of the flight itself">As flown</button>'; b.appendChild(cr);
    const mine = (e) => { const id = e.target.id; if (e.type === 'click' ? e.target.tagName !== 'BUTTON' || e.target.dataset.a : false) return; if (id === 'tod' || id === 'night-btn') this.my.time = true; else { this.my.wx = true; this.world.weather.settle(); } this.said(); if (e.type !== 'input') e.target.blur?.(); };
    for (const t of ['input', 'change', 'click']) cr.addEventListener(t, mine);
    document.body.appendChild(b); for (const t of ['pointerdown', 'pointermove', 'pointerup', 'wheel', 'click', 'dblclick']) b.addEventListener(t, (e) => e.stopPropagation());
    const act = { start: () => this.seek(this.t0), back: () => this.seek(this.pt - 10), fwd: () => this.seek(this.pt + 10), play: () => { if (!this.play && this.pt >= this.end - 0.1) this.seek(this.t0); this.play = !this.play; this.show(true); }, exit: () => this.close(), cond: () => this.bar.classList.toggle('open'), rec: () => { this.my = {}; this.redo = true; this.said(); } };
    b.addEventListener('click', (e) => { act[e.target.dataset?.a]?.(); e.target.blur?.(); }); this.sel = b.querySelector('select'); this.sel.onchange = () => { this.speed = +this.sel.value; this.sel.blur(); };
    const tl = (this.tl = b.querySelector('.tl')), at = (e) => { const r = tl.getBoundingClientRect(); this.seek(this.t0 + ((e.clientX - r.left) / r.width) * (this.end - this.t0)); }; tl.addEventListener('pointerdown', (e) => { tl.setPointerCapture(e.pointerId); this.drag = true; at(e); }); tl.addEventListener('pointermove', (e) => { if (this.drag) at(e); }); for (const t of ['pointerup', 'pointercancel']) tl.addEventListener(t, () => { this.drag = false; });
    addEventListener('keydown', (e) => {
      if (!this.on || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName) || e.metaKey || e.ctrlKey || (this.drone.active && !this.drone.mode && !this.drone.cab && /^Arrow/.test(e.key))) return;
      const f = { ' ': act.play, ArrowLeft: act.back, ArrowRight: act.fwd, Escape: act.exit }[e.key]; if (f) { f(); } else if (/^[0-9cCdDmMiIhH]$/.test(e.key) || (this.drone.active && !this.drone.mode && !this.drone.cab)) return; e.preventDefault(); e.stopImmediatePropagation();
    }, { capture: true });
  }
  said() { this.cr.querySelector('[data-a=rec]').classList.toggle('sel', !this.my.time && !this.my.wx); }
  rowIn(on) {   // the time, weather, cloud, rain and ground controls move between the bar and the replay
    if (on) { this.home = []; for (const n of [document.getElementById('tod')?.parentElement, document.getElementById('night-btn'), ...['wx', 'cloud-box', 'rain-amt-box', 'ground-wet-box'].map((i) => document.getElementById(i))]) { if (!n) continue; const m = document.createComment(''); n.replaceWith(m); this.home.push([n, m]); this.cr.appendChild(n); } this.said(); }
    else { for (const [n, m] of this.home || []) m.replaceWith(n); this.home = []; }
  }
  show(all = false) {
    const k = Math.floor(this.pt * 4); if (!all && k === this._k) return; this._k = k; const L = Math.max(0.1, this.end - this.t0), p = ((this.pt - this.t0) / L) * 100, q = (s) => this.bar.querySelector(s); q('.dn').style.width = p + '%'; q('.hd').style.left = p + '%'; q('.tm').textContent = `${hms(this.pt - this.t0)} / ${hms(L)}`; q('[data-a=play]').textContent = this.play ? '❚❚' : '▶'; this.sel.value = String(this.speed);
    if (all) { this.tl.querySelectorAll('.mk').forEach((m) => m.remove()); for (const m of this.marks) { const d = document.createElement('div'); d.className = 'mk ' + (m.name === 'Touchdown' ? 'd' : m.name === 'New start' ? 'n' : ''); d.title = m.name + ' ' + hms(m.t - this.t0); d.style.left = ((m.t - this.t0) / L) * 100 + '%'; this.tl.insertBefore(d, this.tl.querySelector('.hd')); } }
  }
}
