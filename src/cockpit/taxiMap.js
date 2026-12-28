// The airport map for the flight deck: where your aircraft is, the taxiways by name, the other traffic, and - as soon as
// Ground clears you - your taxi route with the next turn and every place to hold short. It shows what the controllers
// themselves hold (atcBrain.js f.rt), so it can never disagree with what they said. Same picture and look as the guide map
// (src/world/guide.js), which draws the airport once and then only turns and moves it.
import { APT, RUNWAYS, NET } from '../world/airport.js';
import { Path } from '../world/trafficSim.js';
import { Guide } from '../world/guide.js';
import { plain } from '../audio/atcPhrases.js';
import { Control } from '../audio/control.js';

const D = Math.PI / 180, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), FONT = 'B612, system-ui, sans-serif', DPR = () => Math.min(2, devicePixelRatio || 1);
const CSS = `
#tmap{position:fixed;left:16px;top:80px;z-index:28;width:300px;display:none;flex-direction:column;background:var(--glass);border:1px solid var(--ln);border-radius:10px;overflow:hidden;color:var(--tx);font:13px/1.4 var(--ui);user-select:none;box-shadow:0 8px 28px rgba(0,0,0,.35)}
#tmap.on{display:flex}body.in-person #tmap,body.rp-on #tmap{display:none!important}#tmap.big{width:min(860px,calc(100vw - 32px));z-index:32}
#tmap .hd{display:flex;align-items:center;gap:11px;padding:11px 12px}#tmap .hd svg{flex:none;width:32px;height:32px;color:var(--cy)}#tmap .hd.stop svg,#tmap .hd.stop b{color:#ff6a5e}#tmap .hd.warn svg,#tmap .hd.warn b{color:var(--am)}#tmap .hd div{flex:1;min-width:0}#tmap .hd b{display:block;font:700 15px/1.3 var(--ui)}#tmap .hd i{font-style:normal;color:var(--tx2)}
#tmap button{all:unset;box-sizing:border-box;cursor:pointer;font:13px/1.2 var(--ui);color:var(--tx);border-radius:6px;background:var(--sf2);min-height:32px;padding:6px 10px;display:flex;align-items:center;justify-content:center;gap:7px}#tmap button:hover{background:#2b3b48}#tmap button:focus-visible{outline:2px solid var(--cy);outline-offset:-2px}#tmap .sq{width:32px;padding:0;flex:none;font-size:18px}
#tmap .map{border-top:1px solid var(--ln);cursor:zoom-in;line-height:0}#tmap.big .map{cursor:zoom-out}#tmap canvas{width:100%;height:auto;display:block}
#tmap .rt{padding:8px 12px;border-top:1px solid var(--ln);color:var(--tx2)}#tmap .rt b{color:var(--cy);font-weight:700}#tmap .rt em{font-style:normal;color:#ff8a80}#tmap .rt:empty{display:none}
#tmap .ln{margin:0 10px 10px;justify-content:space-between;background:none;border:1px solid var(--ln);color:var(--tx2)}#tmap .ln u{text-decoration:none;font-weight:700}#tmap .ln.sel{color:var(--tx)}#tmap .ln.sel u{color:var(--gn)}
@media (max-width:600px){#tmap{width:230px}}`;
const ICON = { on: 'M12 21V4M5.5 10.5L12 4l6.5 6.5', left: 'M18 21v-8a4 4 0 0 0-4-4H4.5M9.5 4L4.5 9l5 5', right: 'M6 21v-8a4 4 0 0 1 4-4h9.5M14.5 4l5 5-5 5', stop: 'M8 3h8l5 5v8l-5 5H8l-5-5V8zM8 12h8', here: 'M12 21.5s7-6.7 7-11.8a7 7 0 1 0-14 0c0 5.1 7 11.8 7 11.8M12 12.3a2.6 2.6 0 1 0 0-5.2 2.6 2.6 0 0 0 0 5.2' };
const PLANE = [[0, -18], [1.9, -14], [1.9, -5], [17, 4], [17, 6.4], [1.9, 2.6], [1.3, 13], [6, 16.4], [6, 18], [0, 16.8], [-6, 18], [-6, 16.4], [-1.3, 13], [-1.9, 2.6], [-17, 6.4], [-17, 4], [-1.9, -5], [-1.9, -14]];
const far = (d) => (d < 95 ? Math.max(10, Math.round(d / 10) * 10) + ' m' : d < 950 ? Math.round(d / 50) * 50 + ' m' : (d / 1000).toFixed(1) + ' km');

export class TaxiMap {
  constructor(world, own, atc) {
    this.w = world; this.own = own; this.atc = atc; this.big = false; this.span = 700; this.line = false; try { this.want = localStorage.getItem('a320tmap') !== 'off'; } catch { this.want = true; }
    const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    const el = (this.el = document.createElement('div')); el.id = 'tmap'; el.setAttribute('aria-label', 'Airport map');
    el.innerHTML = '<div class="hd"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path/></svg><div role="status"><b></b><i></i></div><button class="sq" title="Hide the airport map (T)" aria-label="Hide the airport map">×</button></div><div class="map" title="Click to enlarge, scroll to zoom"><canvas></canvas></div><div class="rt"></div><button class="ln" aria-pressed="false"><span>Taxi line on the ground</span><u>Off</u></button>';
    document.body.appendChild(el); const $ = (s) => el.querySelector(s); this.cv = $('canvas'); this.c = this.cv.getContext('2d'); [this.hd, this.b, this.i, this.ic, this.rt, this.lb] = [$('.hd'), $('.hd b'), $('.hd i'), $('svg path'), $('.rt'), $('.ln')];
    for (const t of ['pointerdown', 'pointermove', 'pointerup', 'dblclick', 'contextmenu']) el.addEventListener(t, (e) => e.stopPropagation());
    $('.sq').onclick = () => this.toggle(false); this.lb.onclick = () => { this.lb.blur(); this.line = !this.line; this.lb.classList.toggle('sel', this.line); this.lb.setAttribute('aria-pressed', String(this.line)); this.lb.querySelector('u').textContent = this.line ? 'On' : 'Off'; this.ribbon(); };
    $('.map').onclick = () => { this.big = !this.big; el.classList.toggle('big', this.big); this.size(); this.step(); };
    $('.map').addEventListener('wheel', (e) => { e.preventDefault(); e.stopPropagation(); this.span = clamp(this.span * Math.exp(clamp(e.deltaY, -60, 60) * 0.006), 200, 3000); this.draw(); }, { passive: false });
    addEventListener('keydown', (e) => { if (e.metaKey || e.ctrlKey || e.altKey || e.repeat || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName)) return; if (e.key.toLowerCase() === 't') this.toggle(); });
    addEventListener('resize', () => this.size()); this.size(); setInterval(() => { try { this.step(); } catch (e) { if (!this.bad) { this.bad = true; console.warn('taxi map', e); } } }, 150);
  }
  toggle(on = !(this.want && this.shown)) { this.want = on; if (!on) this.auto = false; if (on && !this.ground) this.force = true; if (!on) this.force = false; try { localStorage.setItem('a320tmap', on ? '' : 'off'); } catch { /* no storage */ } this.step(); }
  size() { const u = DPR(), W = Math.round((this.big ? Math.min(860, innerWidth - 32) : innerWidth <= 600 ? 228 : 298) * u), H = Math.round(this.big ? Math.min(W * 0.66, (innerHeight - 330) * u) : 230 * u); this.cv.width = W; this.cv.height = Math.max(120, H); }
  base(e, n, w) { return Guide.prototype.base.call(this, e, n, w); }
  ribbon() { this.me = { car: true }; Guide.prototype.ribbon.call(this); if (this.mesh) this.mesh.visible = this.line && !!this.path; }

  step() {
    const p = this.w.pose, h = p.hdg * D; this.ground = !this.own || !!this.own.fm.info().onGround; if (this.ground) this.force = false;
    if (this.apt !== APT) { this.apt = APT; this.auto = this.air = false; this.paths = null; this.pic = null; this.rid = null; }
    // the cleared route, as the controller has it
    const B = this.atc?.brain, f = B?.f; let R = this.ground && f?.rt?.pts && ['taxi', 'handoff', 'tower', 'holdShort', 'taxiIn', 'push'].includes(f.phase) ? f.rt : null;
    // coming in: the exit and the way to your gate, as the controllers have planned it (f.plan); the map opens on the approach
    const pl = !R && f?.plan?.pts && (this.ground ? f.phase !== 'vector' : ['inbound', 'final', 'land'].includes(f.phase)) ? f.plan : null; this.plan = pl; if (pl) R = pl;
    { const air = !!pl && !this.ground; if (air !== this.air) { this.air = air; this.auto = air; } }
    const on = this.want && (this.ground || !!this.force || !!this.auto); if (on !== this.shown) { this.shown = on; this.el.classList.toggle('on', on); }
    if ((R?.id ?? null) !== this.rid) { this.rid = R?.id ?? null; this.P = R && new Path(R.pts); this.s = 0; this.path = R && R.pts.map((q, i) => [q[0], q[1], this.P.cum[i]]); this.ribbon();
      this.mine = new Set(); if (R) for (const E of NET.edges) { if (!E.name) continue; const q = E.pts[E.pts.length >> 1], o = this.P.at(this.P.nearest(q)); if (Math.hypot(o[0] - q[0], o[1] - q[1]) < 8) this.mine.add(E.id); } }
    this.R = R; const m = (this.m = [p.e - Math.sin(h) * 8, p.n - Math.cos(h) * 8]); this.at = null; if (this.air) { const q = R.pts, i = Math.min(q.length - 1, 1), e = [(q[0][0] + q[q.length - 1][0]) / 2, (q[0][1] + q[q.length - 1][1]) / 2]; this.at = { m: e, hdg: (Math.atan2(q[i][0] - q[0][0], q[i][1] - q[0][1]) / D + 360) % 360, span: clamp(Math.max(...q.map((o) => Math.hypot(o[0] - e[0], o[1] - e[1]))) * 2.5, 900, 6000) }; }
    if (R) { this.s = this.P.nearest(m); const a = this.P.at(this.s); this.off = Math.hypot(a[0] - m[0], a[1] - m[1]); }
    if (this.mesh) { this.mesh.visible = this.line && !!R; this.mesh.material.uniforms.s0.value = this.s || 0; }
    if (!on) return; this.words(f, B); this.draw();
  }
  words(f, B) {
    const R = this.R, s = this.s; let ic = 'here', b, i, cl = '';
    const here = plain(Control.prototype.whereAmI(this.m)), Here = 'You are on ' + here;
    if (this.plan && R.exit && (this.air || s < 5 || Control.prototype.whereAmI(this.m).startsWith('runway'))) { const x = R.exit, l = this.air ? 0 : R.steps[0]?.s - s; ic = x.dir; b = `Exit ${x.dir}${x.name ? ' on ' + x.name : ''}` + (l > 30 ? ` in ${far(l)}` : ''); i = `${this.air ? `Landing ${R.rwy}. ` : ''}${plain(f.gate || '')}`.replace(/(^|\. )(gate|stand)/, (q) => q.replace(/[gs]/, (z) => z.toUpperCase())); }
    else if (!R) { b = this.ground ? Here : 'Airport map'; i = f?.taxiOk || !this.ground ? '' : 'Your route appears here when Ground clears you to taxi'; }
    else {
      const x = R.cross.find((k) => !k.done && k.clear > s), end = R.end ? R.holdS - s : R.len - s, t = R.steps.find((q) => q.s > s + 12 && q.dir !== 'straight ahead'), wait = f.phase === 'holdShort';
      i = Here.replace('You are on', 'On');
      if (this.off > 45 && s > 5) { ic = 'here'; cl = 'warn'; b = 'Off your route'; i = `${Here.replace('You are on', 'On')}. Ground will re-route you`; }
      else if (x && !x.ok && x.hold - s < (t ? Math.min(400, t.s - s) : 400)) { ic = 'stop'; cl = 'stop'; b = `Hold short of ${x.end}` + (x.hold - s > 25 ? ` in ${far(x.hold - s)}` : ''); }
      else if (x && x.ok && x.hold - s < 250) { ic = 'on'; b = `Cross runway ${x.end}`; }
      else if (R.end && (end < 300 || wait) && !(t && t.s < R.holdS && t.s - s > 0)) { ic = 'stop'; cl = 'stop'; b = `Hold short of ${R.end}` + (end > 25 ? ` in ${far(end)}` : ''); }
      else if (t && t.s < s + end) { ic = t.s - s < 220 ? (t.dir === 'left' ? 'left' : 'right') : 'on'; const T = `${t.dir === 'left' ? 'Left' : 'Right'} on ${t.name}`; b = t.s - s < 35 ? T : `${T} in ${far(t.s - s)}`; }
      else { ic = 'on'; b = R.stand ? `Gate in ${far(end)}` : `Straight on for ${far(Math.max(0, end))}`; }
    }
    if (this._i !== ic) this.ic.setAttribute('d', ICON[(this._i = ic)]); if (this.hd.className !== 'hd ' + cl) this.hd.className = 'hd ' + cl; if (this.b.textContent !== b) this.b.textContent = b; if (this.i.textContent !== i) this.i.textContent = i;
    const key = R ? R.id + '|' + R.cross.map((k) => +!!k.ok).join('') : ''; if (key !== this._k) { this._k = key; this.rt.replaceChildren(); if (R) { const B1 = document.createElement('b'), hs = R.cross.filter((k) => !k.ok).map((k) => k.end); B1.textContent = R.names.join(', ') || 'the apron'; this.rt.append(R.end ? `Runway ${R.end} via ` : 'To the gate via ', B1); if (hs.length) { const e = document.createElement('em'); e.textContent = `, hold short of ${hs.join(', ')}`; this.rt.append(e); } } }
  }

  draw() {
    if (!this.m) return; const { c, cv, big } = this, W = cv.width, H = cv.height, u = DPR(), p = this.w.pose, at = this.at, sp = at ? at.span : this.span, w = big ? sp * 1.7 * (at ? 1 : 2) : sp, z = W / w, rot = big ? 0 : -(at ? at.hdg : p.hdg) * D, cy = big || at ? H / 2 : H * 0.68; let [e, n] = at ? at.m : this.m;
    if (big && this.path) { const x = this.path.map((q) => q[0]), y = this.path.map((q) => q[1]), ce = (Math.min(...x) + Math.max(...x)) / 2, cn = (Math.min(...y) + Math.max(...y)) / 2; if (Math.abs(ce - e) < w * 0.42 && Math.abs(cn - n) < (w * H) / W * 0.42) { e = ce; n = cn; } }
    const B = this.base(e, n, w), k = z / B.z; c.setTransform(1, 0, 0, 1, 0, 0); c.fillStyle = '#121b22'; c.fillRect(0, 0, W, H); c.translate(W / 2, cy); c.rotate(rot); c.save(); c.scale(k, k); c.drawImage(B.cv, (B.e - e) * B.z - B.px / 2, -(B.n - n) * B.z - B.px / 2); c.restore();
    const X = (a, b) => [(a - e) * z, -(b - n) * z], shape = (a, b, h, col, l, min) => { const [x, y] = X(a, b); c.save(); c.translate(x, y); c.rotate(h * D); const s = Math.max(l * z, min * u) / 36; c.scale(s, s); c.fillStyle = col; c.beginPath(); for (const q of PLANE) c.lineTo(q[0], q[1]); c.fill(); c.restore(); };
    const R = this.R, bars = [];
    if (R) {
      const P = this.P, run = (a, b, q, col) => { if (b <= a) return; c.strokeStyle = col; c.lineWidth = q * u; c.beginPath(); c.moveTo(...X(...P.at(a))); for (let i = 0; i < P.p.length; i++) if (P.cum[i] > a && P.cum[i] < b) c.lineTo(...X(P.p[i][0], P.p[i][1])); c.lineTo(...X(...P.at(b))); c.stroke(); }, end = R.end ? R.holdS : P.len;
      c.lineJoin = c.lineCap = 'round'; run(this.s, end, 8, '#06222d'); run(this.s, end, 4.5, '#35c8f5');
      for (const x of R.cross) if (x.clear > this.s) bars.push([x.hold, x.ok ? '#46dd80' : '#ff4d40', x.ok ? `Cross ${x.end}` : `Hold short ${x.end}`]); if (R.end && R.holdS > this.s - 5) bars.push([R.holdS, '#ff4d40', `Hold short ${R.end}`]);
      c.lineCap = 'butt'; for (const [s, col] of bars) { const q = X(...P.at(s)), h = P.hdg(s) * D, l = Math.max(24 * z, 9 * u); c.strokeStyle = col; c.lineWidth = 4 * u; c.beginPath(); c.moveTo(q[0] - Math.cos(h) * l, q[1] - Math.sin(h) * l); c.lineTo(q[0] + Math.cos(h) * l, q[1] + Math.sin(h) * l); c.stroke(); }
    }
    for (const a of this.w.traffic?.sim?.ac || []) if (a.m && (a.alt || 0) < 300) shape(a.m[0], a.m[1], a.hdg, a.v > 1 ? '#e8eef1' : '#7f93a1', 38, 9);
    shape(p.e - Math.sin(p.hdg * D) * 14, p.n - Math.cos(p.hdg * D) * 14, p.hdg, '#46dd80', 38, 24);
    // names stay upright; the taxiways of your route first and in cyan
    c.setTransform(1, 0, 0, 1, W / 2, cy); c.textAlign = 'center'; c.textBaseline = 'middle'; const sn = Math.sin(rot), cs = Math.cos(rot), used = [], me = X(...this.m); used.push([me[0] * cs - me[1] * sn, me[0] * sn + me[1] * cs, 15 * u]);
    const tag = (t, a, b, col, bg, px = 11, dy = 0) => { const [x0, y0] = X(a, b), x = x0 * cs - y0 * sn, y = x0 * sn + y0 * cs + dy * u; c.font = `700 ${px * u}px ${FONT}`; const q = c.measureText(t).width / 2 + 5 * u; if (x < -W / 2 + q || x > W / 2 - q || y < -cy + 10 * u || y > H - cy - 10 * u || used.some((o) => Math.abs(o[0] - x) < o[2] + q && Math.abs(o[1] - y) < px * 1.7 * u)) return; used.push([x, y, q]); c.fillStyle = bg; c.beginPath(); c.roundRect(x - q, y - px * 0.8 * u, q * 2, px * 1.6 * u, 4 * u); c.fill(); c.fillStyle = col; c.fillText(t, x, y + u); };
    for (const [s, col, t] of bars) tag(t, ...this.P.at(s), '#fff', col === '#46dd80' ? '#1c7a41' : '#b3261e', 11, -18);
    for (const r of RUNWAYS) for (let l = 60; l < r.len; l += w * 0.5) tag(r.id, r.a[0] + r.u[0] * l, r.a[1] + r.u[1] * l, '#fff', '#5b1a16', 11);
    for (const pass of [1, 0]) for (const E of NET.edges) { if (!E.name || E.name.length > 4 || E.kind === 'stand' || E.kind === 'runway') continue; const on = !!this.mine?.has(E.id); if (on !== !!pass || E.len < w * (on ? 0.02 : 0.05)) continue; const q = E.pts[E.pts.length >> 1]; tag(E.name, q[0], q[1], on ? '#06222d' : '#ffd23a', on ? '#35c8f5' : '#10181e', 11); }
  }
}
