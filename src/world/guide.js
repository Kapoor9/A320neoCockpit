// The guide map for getting about in person, on foot or in the car: where you are, the way to your aircraft or back to
// the ground station (or to any place you click), the next turn, and - only if you switch it on - a line on the ground.
// The way is found on a grid of the airport (A*): pavement is easy, grass slower, runways to be avoided, buildings and
// parked aircraft gone round; then the corners are pulled straight. The map picture is drawn once for the area round you
// and only turned and moved after that, ten times a second.
import * as THREE from 'three';
import { APT, RUNWAYS, NET } from './airport.js';
import { STATION, BLD } from './apt/jfk-station.js';
import { airportPaths } from './car.js';
import { worldMaterial } from './shade.js';

const D = Math.PI / 180, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), wrap = (a) => ((a % 360) + 540) % 360 - 180, FONT = 'B612, system-ui, sans-serif', DPR = () => Math.min(2, devicePixelRatio || 1);
const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d', { willReadFrequently: true })]; };
const CSS = `
#guide{position:fixed;left:16px;top:16px;z-index:59;width:300px;display:none;flex-direction:column;background:var(--glass);border:1px solid var(--ln);border-radius:10px;overflow:hidden;color:var(--tx);font:13px/1.4 var(--ui);user-select:none;box-shadow:0 8px 28px rgba(0,0,0,.35)}
body.in-person #guide{display:flex}body.rp-on #guide{display:none!important}#guide.big{width:min(760px,calc(100vw - 32px))}
#guide .hd{display:flex;align-items:center;gap:11px;padding:11px 12px}#guide .hd svg{flex:none;width:34px;height:34px;color:var(--cy);transition:transform .2s}#guide .hd div{flex:1;min-width:0}#guide .hd b{display:block;font:700 15px/1.3 var(--ui)}#guide .hd i{font-style:normal;color:var(--tx2)}
#guide button{all:unset;box-sizing:border-box;cursor:pointer;font:13px/1.2 var(--ui);color:var(--tx);border-radius:6px;background:var(--sf2);min-height:34px;padding:7px 10px;display:flex;align-items:center;justify-content:center;gap:7px;transition:background .12s}#guide button:hover{background:#2b3b48}#guide button:focus-visible{outline:2px solid var(--cy);outline-offset:-2px}#guide button::before{width:16px;height:16px}#guide button:not([data-ic])::before{display:none}
#guide .sq{width:34px;padding:0;flex:none}#guide .map{position:relative;border-block:1px solid var(--ln);cursor:pointer;line-height:0}#guide canvas{width:100%;height:auto;display:block}#guide .tip{position:absolute;left:10px;bottom:9px;font:12px/1.3 var(--ui);color:var(--tx2);pointer-events:none;display:none}#guide.big .tip{display:block}
#guide .to{display:grid;grid-template-columns:1fr 1fr;gap:6px;padding:10px 10px 6px}#guide .to.one{grid-template-columns:1fr}#guide .to button.sel{background:var(--cy);color:#06222d;font-weight:700}
#guide .ln{margin:0 10px 10px;justify-content:space-between;background:none;border:1px solid var(--ln);color:var(--tx2)}#guide .ln u{text-decoration:none;font-weight:700}#guide .ln.sel{color:var(--tx)}#guide .ln.sel u{color:var(--gn)}
#guide.min :is(.map,.to,.ln){display:none}
@media (max-width:600px){#guide{width:230px}#guide.big{width:calc(100vw - 32px)}}`;
const ARROW = { on: 'M12 21V4M5.5 10.5L12 4l6.5 6.5', left: 'M18 21v-8a4 4 0 0 0-4-4H4.5M9.5 4L4.5 9l5 5', right: 'M6 21v-8a4 4 0 0 1 4-4h9.5M14.5 4l5 5-5 5', back: 'M18 21V9.5a5 5 0 0 0-10 0V17M3.5 12.5L8 17l4.5-4.5', here: 'M5 12.5l4.5 4.5L19 7.5' };

export class Guide {
  constructor(world, drone) {
    this.w = world; this.dr = drone; this.to = null; this.path = null; this.line = false; this.big = false; this.span = 420; this.n = 0; try { this.min = localStorage.getItem('a320guide') === 'min'; } catch { this.min = false; }
    const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    const el = (this.el = document.createElement('div')); el.id = 'guide'; el.innerHTML = '<div class="hd"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path/></svg><div role="status"><b></b><i></i></div><button class="sq" data-ic="map"></button></div><div class="map"><canvas></canvas><span class="tip">Click any place to be guided there. Scroll to zoom.</span></div><div class="to"><button data-ic="plane">My aircraft</button><button data-ic="tower">Ground station</button></div><button class="ln"><span>Guide line on the ground</span><u></u></button>';
    document.body.appendChild(el); const $ = (s) => el.querySelector(s); this.cv = $('canvas'); this.c = this.cv.getContext('2d', { willReadFrequently: true }); [this.b, this.i, this.p] = [$('.hd b'), $('.hd i'), $('svg path')]; this.bs = [...el.querySelectorAll('.to button')]; this.lb = $('.ln'); this.sq = $('.sq');
    for (const t of ['pointerdown', 'pointermove', 'pointerup', 'dblclick', 'contextmenu']) el.addEventListener(t, (e) => e.stopPropagation());
    const f = (b, g) => (b.onclick = () => { b.blur(); g(); }); f(this.bs[0], () => this.go('plane')); f(this.bs[1], () => this.go('station')); f(this.lb, () => { this.line = !this.line; this.ui(); }); f(this.sq, () => { this.min = !this.min; this.big = false; try { localStorage.setItem('a320guide', this.min ? 'min' : ''); } catch { /* no storage */ } this.ui(); });
    $('.map').onclick = (e) => { if (!this.big) { this.big = true; this.ui(); return; } const r = this.cv.getBoundingClientRect(), V = this.view; this.go('spot', [V.e + ((e.clientX - r.left) / r.width - 0.5) * V.w, V.n - ((e.clientY - r.top) / r.height - 0.5) * V.h]); this.big = false; this.ui(); };
    $('.map').addEventListener('wheel', (e) => { e.preventDefault(); e.stopPropagation(); this.span = clamp(this.span * Math.exp(clamp(e.deltaY, -60, 60) * 0.006), 120, 5200); this.draw(); }, { passive: false });
    this.ui(); setInterval(() => this.step(), 100);
  }
  ui() {
    const el = this.el; el.classList.toggle('big', this.big && !this.min); el.classList.toggle('min', this.min); this.sq.title = this.min ? 'Show the map' : 'Hide the map'; this.sq.setAttribute('aria-label', this.sq.title); el.querySelector('.map').title = this.big ? '' : 'Make the map bigger';
    const st = APT === 'KJFK'; this.bs[1].style.display = st ? '' : 'none'; el.querySelector('.to').classList.toggle('one', !st); this.bs[0].classList.toggle('sel', this.to === 'plane'); this.bs[1].classList.toggle('sel', this.to === 'station'); this.lb.classList.toggle('sel', this.line); this.lb.querySelector('u').textContent = this.line ? 'On' : 'Off'; this.lb.setAttribute('aria-pressed', String(this.line));
    const W = Math.round((this.big ? Math.min(760, innerWidth - 32) : 298) * DPR()), H = Math.round(this.big ? Math.min(W * 0.72, (innerHeight - 230) * DPR()) : 210 * DPR()); if (this.cv.width !== W || this.cv.height !== H) { this.cv.width = W; this.cv.height = H; } this.ribbon(); if (this.me) this.draw();
  }
  get now() { const d = this.dr; return d.ride ? { e: d.car.e, n: d.car.n, h: d.car.hdg, car: true } : d.foot ? { e: d.p.e, n: d.p.n, h: d.p.yaw, car: false } : null; }
  // beside the aircraft, clear of it: where you walk up to it, or stop the car
  beside() {
    const P = this.w.pose, car = !!this.me?.car, K = this._bs; if (K && K.car === car && Math.hypot(K.P[0] - P.e, K.P[1] - P.n) < 2) return K.p; const h = P.hdg * D, O = this.dr.obs, me = this.me || { e: P.e, n: P.n }; O.ready(); let best = null, bd = 1e9;
    for (const r of car ? [20, 24, -20, -24] : [12, 15, -12, -15]) for (const f of [6, 2, -2, -8, -24, -30]) { const q = [P.e + Math.cos(h) * r + Math.sin(h) * f, P.n - Math.sin(h) * r + Math.cos(h) * f]; if ([0, 1.2, car ? 3.2 : 1.8].some((k) => O.round(q[0], q[1], k))) continue; const d = Math.hypot(q[0] - me.e, q[1] - me.n) + (f < -5 ? 14 : 0) + Math.abs(f - 2); if (d < bd) { bd = d; best = q; } }
    best ??= [P.e + Math.cos(h) * 20, P.n - Math.sin(h) * 20]; this._bs = { car, P: [P.e, P.n], p: best }; return best;
  }
  target() { return this.to === 'plane' ? this.beside() : this.to === 'station' ? (this.me?.car ? STATION.line[0].p : STATION.at(12.1, -6)) : this.spot; }
  go(to, spot = null) { this._bs = null; this.to = to; this.spot = spot; this.path = null; this.arr = false; this.me = this.now || this.me; if (this.me) this.route(); this.ui(); }

  step() {
    const me = this.now; if (!me) { if (this.mesh) this.mesh.visible = false; this.me = null; return; } const first = !this.me; this.me = me;
    if (this.apt !== APT) { this.apt = APT; this.paths = null; this._bs = null; this.pic = null; this.to = null; }
    const P = this.w.pose; if (first || !this.to) { if (!this.to || this.arr) { const near = Math.hypot(P.e - me.e, P.n - me.n) < 70; this.go(APT === 'KJFK' && near ? 'station' : 'plane'); } else { this.route(); this.ui(); } }
    // off the way for a moment, or the aircraft has moved: find it again
    const t = this.target(); if (this.path) { this.along(); this.off = this.dist > (me.car ? 30 : 18) ? (this.off || 0) + 0.1 : 0; if (this.off > 1.2 || Math.hypot(t[0] - this.goal[0], t[1] - this.goal[1]) > 12) this.route(); }
    this.words(); if (!this.min) this.draw(); if (this.mesh) { this.mesh.visible = this.line && !!this.path && !this.arr; this.mesh.material.uniforms.s0.value = this.s || 0; }
  }
  // ---------------------------------------------------------------- the way
  route() {
    const T0 = performance.now(), me = this.me, g = (this.goal = this.target()); this.off = 0; let a = [me.e, me.n], pre = [];
    if (APT === 'KJFK') { const x = a[0] - STATION.O[0], y = a[1] - STATION.O[1], h = STATION.hdg * D, f = x * Math.sin(h) + y * Math.cos(h), r = x * Math.cos(h) - y * Math.sin(h); if (f > BLD[0] && f < BLD[1] && r > BLD[2] && r < BLD[3]) { const d = f > 2 ? 12.1 : [-14.25, -7.75, -1.25].reduce((p, q) => (Math.abs(q - f) < Math.abs(p - f) ? q : p)); pre = [a, STATION.at(d, -12.5)]; a = STATION.at(d, -7.5); } }   // out through a door
    const pad = 260, e0 = Math.min(a[0], g[0]) - pad, e1 = Math.max(a[0], g[0]) + pad, n0 = Math.min(a[1], g[1]) - pad, n1 = Math.max(a[1], g[1]) + pad, S = Math.max(4, Math.sqrt(((e1 - e0) * (n1 - n0)) / 52000)), W = Math.ceil((e1 - e0) / S), H = Math.ceil((n1 - n0) / S), C = this.cost(e0, n1, S, W, H, me.car);
    const ix = (p) => clamp(Math.floor((n1 - p[1]) / S), 0, H - 1) * W + clamp(Math.floor((p[0] - e0) / S), 0, W - 1), A = ix(a), B = ix(g), G = new Float32Array(W * H).fill(1e9), F = new Int32Array(W * H).fill(-1), done = new Uint8Array(W * H), bx = B % W, by = (B / W) | 0;
    const hk = [], hv = []; const push = (k, v) => { let i = hk.length; hk.push(k); hv.push(v); while (i) { const p = (i - 1) >> 1; if (hk[p] <= k) break; hk[i] = hk[p]; hv[i] = hv[p]; i = p; } hk[i] = k; hv[i] = v; }, pop = () => { const r = hv[0], k = hk.pop(), v = hv.pop(), n = hk.length; if (n) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && hk[c + 1] < hk[c]) c++; if (hk[c] >= k) break; hk[i] = hk[c]; hv[i] = hv[c]; i = c; } hk[i] = k; hv[i] = v; } return r; };
    G[A] = 0; push(0, A); const N8 = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [-1, -1, 1.414]];
    while (hk.length) { const u = pop(); if (done[u]) continue; done[u] = 1; if (u === B) break; const x = u % W, y = (u / W) | 0; for (const [dx, dy, l] of N8) { const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= W || Y >= H) continue; const v = Y * W + X; if (done[v]) continue; const q = G[u] + (l * (C[u] + C[v])) / 2; if (q < G[v]) { G[v] = q; F[v] = u; const ax = Math.abs(X - bx), ay = Math.abs(Y - by); push(q + Math.max(ax, ay) + 0.414 * Math.min(ax, ay), v); } } }
    const Q = []; for (let u = B; u >= 0; u = F[u]) Q.push(u); Q.reverse(); const pt = (u) => [e0 + ((u % W) + 0.5) * S, n1 - (((u / W) | 0) + 0.5) * S];
    // straight from corner to corner wherever that costs no more than the steps on the grid
    const lc = (i, j) => { const x0 = Q[i] % W, y0 = (Q[i] / W) | 0, x1 = Q[j] % W, y1 = (Q[j] / W) | 0, d = Math.hypot(x1 - x0, y1 - y0), m = Math.ceil(d * 1.5); let s = 0; for (let k = 0; k <= m; k++) s += C[Math.round(y0 + ((y1 - y0) * k) / m) * W + Math.round(x0 + ((x1 - x0) * k) / m)]; return (s / (m + 1)) * d; };
    const K = [0]; for (let i = 0, j = 2; j < Q.length; j++) if (lc(i, j) > (G[Q[j]] - G[Q[i]]) * 1.01 + 0.3) { i = j - 1; K.push(i); } if (Q.length > 1) K.push(Q.length - 1);
    let P = [...pre, a, ...K.slice(1, -1).map((i) => pt(Q[i])), g]; P = P.filter((p, i) => !i || Math.hypot(p[0] - P[i - 1][0], p[1] - P[i - 1][1]) > 1);
    // rounded corners for the eye; the corners themselves for the words
    const R = [P[0]]; for (let i = 1; i < P.length - 1; i++) { const [p, q, r] = [P[i - 1], P[i], P[i + 1]], l1 = Math.hypot(q[0] - p[0], q[1] - p[1]), l2 = Math.hypot(r[0] - q[0], r[1] - q[1]), k = Math.min(me.car ? 9 : 4, l1 / 2, l2 / 2), A1 = [q[0] + ((p[0] - q[0]) * k) / l1, q[1] + ((p[1] - q[1]) * k) / l1], A2 = [q[0] + ((r[0] - q[0]) * k) / l2, q[1] + ((r[1] - q[1]) * k) / l2]; for (let t = 0; t <= 5; t++) { const s = t / 5; R.push([0, 1].map((c) => (1 - s) ** 2 * A1[c] + 2 * s * (1 - s) * q[c] + s * s * A2[c])); } } R.push(P[P.length - 1]);
    let s = 0; this.path = R.map((p, i) => { if (i) s += Math.hypot(p[0] - R[i - 1][0], p[1] - R[i - 1][1]); return [p[0], p[1], s]; }); this.len = s; this.k = 0; this.along(true); this.ribbon(); this.ms = performance.now() - T0;
  }
  cost(e0, n1, S, W, H, car) {
    const [, c] = canvas(W, H), P = (this.paths ??= airportPaths()), f = (v) => `rgb(${v},0,0)`; c.fillStyle = f(car ? 90 : 60); c.fillRect(0, 0, W, H); c.setTransform(1 / S, 0, 0, 1 / S, -e0 / S, n1 / S); c.fillStyle = f(car ? 40 : 14); c.fill(P.fence); c.fillStyle = f(10); c.fill(P.apr); c.strokeStyle = f(11); c.lineWidth = 24; c.lineJoin = c.lineCap = 'round'; c.stroke(P.taxi);
    for (const r of RUNWAYS) { c.strokeStyle = f(110); c.lineWidth = r.w + 40; c.beginPath(); c.moveTo(r.a[0], -r.a[1]); c.lineTo(r.b[0], -r.b[1]); c.stroke(); } c.fillStyle = c.strokeStyle = f(255); c.fill(P.bld); c.lineWidth = 7; c.stroke(P.bld);
    const plane = (e, n, h, v) => { const s = Math.sin(h * D), k = Math.cos(h * D), q = (r, l) => [e + k * r + s * l, -(n - s * r + k * l)]; c.strokeStyle = f(v); c.lineCap = 'butt'; c.beginPath(); c.lineWidth = 8; c.moveTo(...q(0, 22)); c.lineTo(...q(0, -20)); c.stroke(); c.beginPath(); c.lineWidth = 9; c.moveTo(...q(-18, 0)); c.lineTo(...q(18, 0)); c.stroke(); };
    for (const a of this.w.traffic?.sim?.ac || []) if (a.m && (a.v || 0) < 0.5 && (a.alt || 0) < 3) plane(a.m[0], a.m[1], a.hdg, 150); { const p = this.w.pose, h = p.hdg * D; plane(p.e - Math.sin(h) * 14, p.n - Math.cos(h) * 14, p.hdg, 200); }
    const d = c.getImageData(0, 0, W, H).data, C = new Float32Array(W * H); for (let i = 0; i < C.length; i++) { const v = d[i * 4]; C[i] = v > 230 ? 60 : Math.max(1, v / 10); }
    // round your own stand: the vehicles, the jet bridge and the aircraft itself, as solid as they are when you walk into them
    { const O = this.dr.obs, p = this.w.pose, k = car ? 2.2 : 1.2, x0 = Math.floor((p.e - 60 - e0) / S), x1 = Math.ceil((p.e + 60 - e0) / S), y0 = Math.floor((n1 - p.n - 60) / S), y1 = Math.ceil((n1 - p.n + 60) / S); O.ready(); for (let y = Math.max(0, y0); y < Math.min(H, y1); y++) for (let x = Math.max(0, x0); x < Math.min(W, x1); x++) { const e = e0 + (x + 0.5) * S, n = n1 - (y + 0.5) * S; if (O.at(e, n, true) || O.round(e, n, k) || O.round(e, n, S * 0.5)) C[y * W + x] = 60; } }
    return C;
  }
  along(all = false) {   // how far along the way you are, and how far off it
    const P = this.path, { e, n } = this.me; let best = 1e9, bs = 0; for (let i = Math.max(1, all ? 1 : this.k - 3); i < Math.min(P.length, all ? P.length : this.k + 14); i++) { const a = P[i - 1], b = P[i], ux = b[0] - a[0], uy = b[1] - a[1], l = ux * ux + uy * uy || 1, t = clamp(((e - a[0]) * ux + (n - a[1]) * uy) / l, 0, 1), d = Math.hypot(e - a[0] - ux * t, n - a[1] - uy * t); if (d < best - 0.01) { best = d; bs = a[2] + Math.sqrt(l) * t; this.k = i; } } this.dist = best; this.s = bs;
  }
  at(s) { const P = this.path; let i = 1; while (i < P.length - 1 && P[i][2] < s) i++; const a = P[i - 1], b = P[i], t = clamp((s - a[2]) / Math.max(1e-6, b[2] - a[2]), 0, 1); return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; }
  dir(s) { const a = this.at(clamp(s - 3, 0, this.len)), b = this.at(clamp(s + 3, 0, this.len)); return Math.atan2(b[0] - a[0], b[1] - a[1]) / D; }
  words() {
    if (!this.path) return; const left = Math.max(0, this.len - this.s), me = this.me, m = (d) => (d < 95 ? Math.max(5, Math.round(d / 5) * 5) + ' m' : d < 950 ? Math.round(d / 10) * 10 + ' m' : (d / 1000).toFixed(1) + ' km'), P = this.goal, near = Math.hypot(P[0] - me.e, P[1] - me.n); let ic, b, i;
    if (near < (me.car ? 9 : 5) || (this.arr && near < 25)) { this.arr = true; ic = 'here'; b = this.to === 'plane' ? 'At your aircraft' : this.to === 'station' ? 'At the ground station' : 'You are there'; i = this.to === 'plane' ? 'Press 1 to take your seat' : me.car ? 'Press E to get out' : 'Choose where to go next'; }
    else {
      this.arr = false; const h0 = this.dir(Math.min(this.len, this.s + (me.car ? 7 : 4))), off = wrap(h0 - me.h); i = `${m(left)} left, ${this.time(left, me.car)}`;
      if (Math.abs(off) > 130) { ic = 'back'; b = 'Turn around'; } else if (Math.abs(off) > 48 && Math.abs(me.car ? this.dr.car.v : 0) < 4) { ic = off > 0 ? 'right' : 'left'; b = off > 0 ? 'Turn right' : 'Turn left'; }
      else { ic = 'on'; b = `Straight on for ${m(left)}`; const L = me.car ? 14 : 8; for (let s = this.s + 4; s < this.len - 6; s += 4) { const q = wrap(this.dir(Math.min(this.len, s + L)) - this.dir(Math.max(this.s, s - 4))); if (Math.abs(q) > 30) { const d = s + L / 2 - this.s; ic = d < (me.car ? 70 : 25) ? (q > 0 ? 'right' : 'left') : 'on'; b = `${q > 0 ? 'Right' : 'Left'} in ${m(d)}`; if (d < 12) b = q > 0 ? 'Turn right' : 'Turn left'; break; } } }
    }
    if (this._ic !== ic) this.p.setAttribute('d', ARROW[(this._ic = ic)]); if (this.b.textContent !== b) this.b.textContent = b; if (this.i.textContent !== i) this.i.textContent = i;
  }
  time(d, car) { const s = car ? d / 9 + 4 : d / 1.7; return s < 50 ? 'under 1 min' : `about ${Math.round(s / 60)} min` ; }

  // ---------------------------------------------------------------- the map
  base(e, n, w) {   // the airport round here, drawn once for an area 1.7 times what is shown
    const K = this.pic; if (K && K.apt === APT && Math.abs(Math.log(K.w / w)) < 0.02 && Math.hypot(K.e - e, K.n - n) < w * 0.3) return K; const px = 1500, z = px / (w * 1.9), P = (this.paths ??= airportPaths()), [cv, c] = canvas(px, px);
    c.fillStyle = '#121b22'; c.fillRect(0, 0, px, px); c.setTransform(z, 0, 0, z, px / 2 - e * z, px / 2 + n * z); c.lineJoin = c.lineCap = 'round'; c.fillStyle = '#1b2a2b'; c.fill(P.fence); c.fillStyle = '#3a4954'; c.fill(P.apr); c.strokeStyle = '#465763'; c.lineWidth = 24; c.stroke(P.taxi);
    for (const r of RUNWAYS) { c.lineCap = 'butt'; c.beginPath(); c.moveTo(r.a[0], -r.a[1]); c.lineTo(r.b[0], -r.b[1]); c.strokeStyle = '#0b1014'; c.lineWidth = r.w; c.stroke(); c.strokeStyle = '#8fa1ad'; c.lineWidth = Math.max(0.9, 1.2 / z); c.setLineDash([30, 22]); c.stroke(); c.setLineDash([]); }
    if (w < 1500) { c.strokeStyle = '#9c8130'; c.lineWidth = Math.max(0.4, 1.3 / z); c.stroke(P.taxi); c.globalAlpha = 0.6; c.stroke(P.lane); c.globalAlpha = 1; } c.fillStyle = '#6b8091'; c.fill(P.bld); c.strokeStyle = '#a9bcc9'; c.lineWidth = 1.3 / z; c.stroke(P.bld); return (this.pic = { cv, e, n, w, z, px, apt: APT });
  }
  draw() {
    const { c, cv, me } = this, W = cv.width, H = cv.height, u = DPR(), big = this.big, w = big ? Math.max(this.span * 2.6, 500) : this.span, z = W / w, rot = big ? 0 : -me.h * D, cy = big ? H / 2 : H * 0.66; if (!me) return; const V = (this.view = { e: me.e, n: me.n, w, h: (w * H) / W });
    if (big && this.path) { const x = this.path.map((p) => p[0]), y = this.path.map((p) => p[1]), ce = (Math.min(...x) + Math.max(...x)) / 2, cn = (Math.min(...y) + Math.max(...y)) / 2; if (Math.abs(ce - me.e) < w * 0.4 && Math.abs(cn - me.n) < V.h * 0.4) { V.e = ce; V.n = cn; } }
    const B = this.base(V.e, V.n, w), k = z / B.z; c.setTransform(1, 0, 0, 1, 0, 0); c.fillStyle = '#121b22'; c.fillRect(0, 0, W, H); c.translate(W / 2, cy); c.rotate(rot); c.save(); c.scale(k, k); c.drawImage(B.cv, (B.e - V.e) * B.z - B.px / 2, -(B.n - V.n) * B.z - B.px / 2); c.restore();
    const X = (e, n) => [(e - V.e) * z, -(n - V.n) * z], css = '#35c8f5', shape = (e, n, h, col, l, min = 15) => { const [x, y] = X(e, n); c.save(); c.translate(x, y); c.rotate(h * D); const s = Math.max(l * z, min * u) / 36; c.scale(s, s); c.fillStyle = col; c.beginPath(); for (const [a, b] of [[0, -18], [1.9, -14], [1.9, -5], [17, 4], [17, 6.4], [1.9, 2.6], [1.3, 13], [6, 16.4], [6, 18], [0, 16.8], [-6, 18], [-6, 16.4], [-1.3, 13], [-1.9, 2.6], [-17, 6.4], [-17, 4], [-1.9, -5], [-1.9, -14]]) c.lineTo(a, b); c.fill(); c.restore(); };
    for (const a of this.w.traffic?.sim?.ac || []) if (a.m && (a.alt || 0) < 40) shape(a.m[0], a.m[1], a.hdg, a.v > 1 ? '#c9d6de' : '#7f93a1', 38, 9);
    if (this.path && !this.arr) { const P = this.path; c.lineJoin = c.lineCap = 'round'; for (const [q, col] of [[8, '#06222d'], [4.5, css]]) { c.strokeStyle = col; c.lineWidth = q * u; c.beginPath(); c.moveTo(...X(...this.at(this.s))); for (const p of P) if (p[2] > this.s) c.lineTo(...X(p[0], p[1])); c.stroke(); } }
    { const p = this.w.pose, h = p.hdg * D; shape(p.e - Math.sin(h) * 14, p.n - Math.cos(h) * 14, p.hdg, '#46dd80', 38, 24); }
    const dot = (e, n, col, r) => { const [x, y] = X(e, n); c.beginPath(); c.arc(x, y, r * u, 0, 7); c.fillStyle = col; c.fill(); c.lineWidth = 2 * u; c.strokeStyle = '#0b1014'; c.stroke(); }; if (APT === 'KJFK') dot(...STATION.at(12, -14), '#ffb22e', 6); const C = this.dr.car; if (C?.ready && !me.car && !C.away) dot(C.e, C.n, '#dfe8ed', 4.5); if (this.to === 'spot') dot(...this.spot, css, 6);
    { const [x, y] = X(me.e, me.n); c.save(); c.translate(x, y); c.rotate(me.h * D); c.scale(u, u); c.beginPath(); c.moveTo(0, -13); c.lineTo(9.5, 10); c.lineTo(0, 5); c.lineTo(-9.5, 10); c.closePath(); c.fillStyle = '#fff'; c.strokeStyle = '#0b63c9'; c.lineWidth = 4; c.stroke(); c.fill(); c.restore(); }
    // names stay upright
    c.setTransform(1, 0, 0, 1, W / 2, cy); const at = (e, n) => { const [x, y] = X(e, n), s = Math.sin(rot), k = Math.cos(rot); return [x * k - y * s, x * s + y * k]; }, used = [], tag = (s, e, n, col, bg, px = 11, dy = 0) => { const [x, y0] = at(e, n), y = y0 + dy * u; c.font = `700 ${px * u}px ${FONT}`; const q = c.measureText(s).width / 2 + 6 * u; if (x < -W / 2 + q || x > W / 2 - q || y < -cy + 12 * u || y > H - cy - 12 * u || used.some((o) => Math.abs(o[0] - x) < o[2] + q && Math.abs(o[1] - y) < px * 1.7 * u)) return; used.push([x, y, q]); c.fillStyle = bg; c.beginPath(); c.roundRect(x - q, y - px * 0.8 * u, q * 2, px * 1.6 * u, 4 * u); c.fill(); c.fillStyle = col; c.fillText(s, x, y + u); }; c.textAlign = 'center'; c.textBaseline = 'middle';
    tag('Your aircraft', this.w.pose.e, this.w.pose.n, '#06240f', '#46dd80', 11, 24); if (APT === 'KJFK') tag('Ground station', ...STATION.at(12, -14), '#2b1c00', '#ffb22e', 11, -19); if (C?.ready && !me.car && !C.away && Math.hypot(C.e - me.e, C.n - me.n) > 25) tag('Your car', C.e, C.n, '#121b22', '#dfe8ed', 10, 17);
    for (const r of RUNWAYS) for (let l = 60; l < r.len; l += w * 0.7) tag(r.id, r.a[0] + r.u[0] * l, r.a[1] + r.u[1] * l, '#fff', '#b3261e', 10); if (w < 1400) for (const E of NET.edges) if (E.name && E.name.length < 4 && E.kind !== 'stand' && E.kind !== 'runway' && E.len > w * 0.08) { const p = E.pts[E.pts.length >> 1]; tag(E.name, p[0], p[1], '#ffd23a', '#10181e', 10); }
  }
  // ---------------------------------------------------------------- the line on the ground (only when switched on)
  ribbon() {
    if (!this.line || !this.path) { if (this.mesh) this.mesh.visible = false; this.made = null; return; } if (this.made === this.path) return; this.made = this.path;
    this.mesh ??= (() => { const m = new THREE.Mesh(new THREE.BufferGeometry(), worldMaterial({ name: 'guide line', transparent: true, polygonOffset: 4, attributes: 'attribute vec2 q;', varyings: 'varying vec2 vQ;', vert: 'vQ = q;', uniforms: { s0: { value: 0 } }, decl: 'uniform float s0;', frag: 'float a = vQ.x - s0, e = abs(vQ.y); if (a < 0.0) discard; float ch = fract((vQ.x + e * 0.55) / 3.0 - time * 0.5), v = smoothstep(0.0, 0.05, ch) * (1.0 - smoothstep(0.42, 0.47, ch)); vec3 col = vec3(0.03, 0.55, 0.92); alb = col * 0.3; emis = col * mix(0.85, 0.42, dusk) * (0.35 + 0.65 * v); alpha = (0.30 + 0.62 * v) * (1.0 - smoothstep(0.86, 1.0, e)) * smoothstep(0.0, 2.0, a) * (1.0 - smoothstep(180.0, 420.0, a));' })); m.material.depthWrite = false; m.frustumCulled = false; m.renderOrder = 7; m.name = 'guide line'; this.w.scene.add(m); return m; })();
    const P = this.path, w = this.me?.car ? 0.7 : 0.32, pos = [], q = [], nor = [], ix = []; P.forEach((p, i) => { const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = (b[1] - a[1]) / l, ny = -(b[0] - a[0]) / l; for (const s of [-1, 1]) { pos.push(p[0] + nx * w * s, 0.085, -(p[1] + ny * w * s)); q.push(p[2], s); nor.push(0, 1, 0); } if (i) { const o = i * 2; ix.push(o - 2, o - 1, o, o - 1, o + 1, o); } });
    const g = this.mesh.geometry; g.setIndex(ix); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('q', new THREE.Float32BufferAttribute(q, 2)); this.mesh.material.side = THREE.DoubleSide;
  }
}
