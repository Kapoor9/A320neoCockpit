// The live map and flight planner (M, or the Map button), in the spirit of Infinite Flight's:
//  * a world map (land outlines, airports) that follows your aircraft, with its trail; drag to pan, wheel to zoom,
//    "Follow" to snap back to the aircraft
//  * search an airport by ICAO / IATA code, city or name, pick it, choose the runway (or let it choose), "Fly to":
//    a great-circle flight plan appears (magenta), the ILS of that runway is tuned, and NAV (HDG knob push on the FCU)
//    follows it
//  * distance to go, time en route, next waypoint, the tuned ILS
import { dist, bearing } from '../world/nav.js';

const CSS = `
#map-p{position:fixed;left:12px;top:52px;bottom:calc(78px + var(--bh,0px));width:min(720px,calc(100vw - 24px));z-index:7;display:none;flex-direction:column;background:rgba(10,14,20,.94);border:1px solid #2a3442;border-radius:10px;color:#dfe6ee;font:12px system-ui,sans-serif;overflow:hidden}
#map-p .bar{display:flex;gap:6px;align-items:center;padding:8px;border-bottom:1px solid #222c38;flex-wrap:wrap}
#map-p input{flex:1;min-width:160px;background:#0b1118;color:#e8eef4;border:1px solid #334152;border-radius:6px;padding:6px 8px;font:13px system-ui}
#map-p button{background:#1c2633;color:#dfe6ee;border:1px solid #344456;border-radius:6px;padding:5px 9px;font:12px system-ui;cursor:pointer}
#map-p button.go{background:#7a1f86;border-color:#a33ab3}
#map-p select{background:#0b1118;color:#e8eef4;border:1px solid #334152;border-radius:6px;padding:4px}
#map-r{position:absolute;left:8px;top:46px;width:calc(100% - 16px);max-height:260px;overflow:auto;background:#0e151e;border:1px solid #2d3a4a;border-radius:6px;display:none;z-index:2}
#map-r div{padding:6px 9px;cursor:pointer;border-bottom:1px solid #18212b}#map-r div:hover{background:#1b2735}
#map-c{flex:1;cursor:grab;display:block;width:100%;min-height:0}
#map-i{padding:6px 10px;border-top:1px solid #222c38;line-height:1.5;min-height:34px}
`;

export class FlightMap {
  constructor(own) {
    this.own = own; this.open = false; this.zoom = 5; this.center = null; this.follow = true; this.land = null; this.sel = null;
    const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    const p = document.createElement('div'); p.id = 'map-p';
    p.innerHTML = `<div class="bar"><input id="map-q" placeholder="Fly to… airport (KBOS, LHR), city, or a landmark (Singapore Flyer, Statue of Liberty)" autocomplete="off"><select id="map-rw" style="display:none"></select><button id="map-go" class="go" style="display:none">Fly to</button><button id="map-clr">Clear plan</button><button id="map-f">Follow</button><button id="map-x">✕</button><div id="map-r"></div></div><canvas id="map-c"></canvas><div id="map-i"></div>`;
    document.body.appendChild(p); this.p = p; this.c = p.querySelector('#map-c'); this.info = p.querySelector('#map-i');
    const q = p.querySelector('#map-q'), res = p.querySelector('#map-r'), rwSel = p.querySelector('#map-rw'), go = p.querySelector('#map-go');
    q.addEventListener('input', async () => {
      await this.own.nav.loadAirports(); const L = this.own.nav.search(q.value);
      res.innerHTML = L.map((a, i) => `<div data-i="${i}"><b>${a.icao}</b>${a.iata ? ' / ' + a.iata : ''} · ${a.name} <span style="opacity:.6">${a.city}, ${a.cc} · ${Math.round(dist(this.own.nav.lat, this.own.nav.lon, a.lat, a.lon) / 1852)} NM</span></div>`).join('');
      res.style.display = L.length ? 'block' : 'none';
      res.querySelectorAll('div').forEach((d) => (d.onclick = () => this.pick(L[+d.dataset.i])));
    });
    q.addEventListener('keydown', (e) => { if (e.key === 'Enter') res.querySelector('div')?.click(); e.stopPropagation(); });
    go.onclick = () => { if (!this.sel) return; const plan = this.own.nav.makePlan(this.sel, rwSel.value || null);
      if (plan.dest.spot) this.own.say(`Flight plan to ${plan.dest.name}, ${Math.round(this.own.nav.remaining() / 1852)} NM. Push the HDG knob for NAV: the aircraft flies there and circles it. Keep 1500 ft or more.`); else this.own.say(`Flight plan to ${plan.dest.icao} (${plan.dest.name}), runway ${plan.rw.id}, ${Math.round(this.own.nav.remaining() / 1852)} NM. ILS ${plan.rw.id} tuned. After take-off: AP on, then push the HDG knob for NAV.`);
      this.follow = true; this.draw(); };
    p.querySelector('#map-clr').onclick = () => { this.own.nav.clearPlan(); this.sel = null; go.style.display = rwSel.style.display = 'none'; q.value = ''; this.draw(); };
    p.querySelector('#map-f').onclick = () => { this.follow = true; this.draw(); };
    p.querySelector('#map-x').onclick = () => this.toggle(false);
    // pan and zoom
    let drag = null;
    this.c.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, c: this.centerPx() }; this.c.setPointerCapture(e.pointerId); this.c.style.cursor = 'grabbing'; e.stopPropagation(); });
    this.c.addEventListener('pointermove', (e) => { if (!drag) return; this.follow = false; this.setCenterPx(drag.c[0] - (e.clientX - drag.x), drag.c[1] - (e.clientY - drag.y)); this.draw(); });
    this.c.addEventListener('pointerup', () => { drag = null; this.c.style.cursor = 'grab'; });
    this.c.addEventListener('wheel', (e) => { e.preventDefault(); e.stopPropagation(); const c = this.centerPx(), k = e.deltaY < 0 ? 1 : -1; this.zoom = Math.max(2, Math.min(13, this.zoom + k * 0.5)); this.setCenterPx(c[0] * 2 ** (k * 0.5), c[1] * 2 ** (k * 0.5)); this.draw(); }, { passive: false });
    addEventListener('keydown', (e) => { if (e.key.toLowerCase() === 'm' && !/^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName) && !e.metaKey && !e.ctrlKey && !this.own.world.drone?.active) { this.toggle(); e.preventDefault(); } });
    setInterval(() => { if (this.open) this.draw(); }, 500);
  }
  pick(a) {
    this.sel = a; const rwSel = this.p.querySelector('#map-rw'), go = this.p.querySelector('#map-go');
    this.p.querySelector('#map-q').value = a.spot ? a.name : `${a.icao} ${a.name}`; this.p.querySelector('#map-r').style.display = 'none';
    if (a.spot) { rwSel.style.display = 'none'; go.style.display = 'inline-block'; this.follow = false; this.zoom = Math.max(this.zoom, 9); const p = this.px(a.lat, a.lon); this.setCenterPx(p[0], p[1]); this.draw(); return; }
    const inbound = bearing(this.own.nav.lat, this.own.nav.lon, a.lat, a.lon), best = this.own.nav.pickRunway(a, inbound);
    rwSel.innerHTML = a.rw.map((r) => `<option value="${r.id}" ${r === best ? 'selected' : ''}>RWY ${r.id} · ${Math.round(r.len * 3.28084)} ft</option>`).join('');
    rwSel.style.display = go.style.display = 'inline-block';
    this.follow = false; this.zoom = Math.max(this.zoom, 6); const p = this.px(a.lat, a.lon); this.setCenterPx(p[0], p[1]); this.draw();
  }
  toggle(on = !this.open) {
    this.open = on; this.p.style.display = on ? 'flex' : 'none';
    if (on) { this.own.nav.loadAirports().then(() => this.draw()); if (!this.land) fetch(new URL('../../vendor/geo/land.json', import.meta.url)).then((r) => r.json()).then((L) => { this.land = L; this.draw(); }); this.draw(); }
  }
  // Web Mercator pixels at the current zoom
  px(lat, lon) { const s = 256 * 2 ** this.zoom, x = ((lon + 180) / 360) * s, sl = Math.sin((Math.max(-85, Math.min(85, lat)) * Math.PI) / 180); return [x, (0.5 - Math.log((1 + sl) / (1 - sl)) / (4 * Math.PI)) * s]; }
  centerPx() { return this.center || this.px(this.own.nav.lat, this.own.nav.lon); }
  setCenterPx(x, y) { this.center = [x, y]; }
  draw() {
    if (!this.open) return;
    const cv = this.c, r = cv.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1); if (r.width < 10) return;
    if (cv.width !== Math.round(r.width * dpr) || cv.height !== Math.round(r.height * dpr)) { cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr); }
    const g = cv.getContext('2d'), W = r.width, H = r.height, nav = this.own.nav; g.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (this.follow) this.center = this.px(nav.lat, nav.lon);
    const [cx, cy] = this.center, S = 256 * 2 ** this.zoom, P = (lat, lon) => { const p = this.px(lat, lon); let x = p[0] - cx; if (x > S / 2) x -= S; if (x < -S / 2) x += S; return [x + W / 2, p[1] - cy + H / 2]; };
    g.fillStyle = '#0d2238'; g.fillRect(0, 0, W, H);
    // land
    if (this.land) { g.fillStyle = '#26352a'; g.strokeStyle = '#3d5442'; g.lineWidth = 1;
      for (const ring of this.land) { g.beginPath(); let px = null; for (let i = 0; i < ring.length; i += 2) { const p = P(ring[i + 1], ring[i]); if (px && Math.abs(p[0] - px[0]) > W) { g.moveTo(p[0], p[1]); } else if (i) g.lineTo(p[0], p[1]); else g.moveTo(p[0], p[1]); px = p; } g.closePath(); g.fill(); g.stroke(); } }
    // grid
    g.strokeStyle = 'rgba(255,255,255,.06)'; g.lineWidth = 1; const step = this.zoom < 4 ? 30 : this.zoom < 6 ? 10 : this.zoom < 8 ? 5 : 1;
    for (let la = -80; la <= 80; la += step) { const a = P(la, -180), b = P(la, 180); g.beginPath(); g.moveTo(0, a[1]); g.lineTo(W, a[1]); g.stroke(); }
    // airports
    if (nav.airports) { g.font = '10px system-ui'; for (const a of nav.airports) { const big = a.rw.length >= 6 || a.rw.some((r) => r.len > 3300); if (!big && this.zoom < 6.5) continue; const p = P(a.lat, a.lon); if (p[0] < -20 || p[0] > W + 20 || p[1] < -20 || p[1] > H + 20) continue;
      g.fillStyle = a === this.sel ? '#ff6bf1' : '#8fb4d8'; g.beginPath(); g.arc(p[0], p[1], big ? 2.6 : 1.8, 0, 7); g.fill(); if (this.zoom >= 6 || a === this.sel) { g.fillStyle = 'rgba(200,220,240,.75)'; g.fillText(a.icao, p[0] + 4, p[1] - 3); } } }
    // trail
    if (nav.trail.length > 1) { g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = 1.5; g.beginPath(); nav.trail.forEach(([la, lo], i) => { const p = P(la, lo); i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]); }); const p = P(nav.lat, nav.lon); g.lineTo(p[0], p[1]); g.stroke(); }
    // flight plan
    const pl = nav.plan;
    if (pl) { g.strokeStyle = '#e04de8'; g.lineWidth = 2.2; g.beginPath(); let p = P(pl.from[0], pl.from[1]); g.moveTo(p[0], p[1]);
      for (const w of pl.wps) { const q = P(w.lat, w.lon); g.lineTo(q[0], q[1]); } g.stroke();
      g.font = '10px system-ui'; pl.wps.forEach((w, i) => { const q = P(w.lat, w.lon); g.fillStyle = i === nav.leg ? '#fff' : '#e04de8'; g.beginPath(); g.arc(q[0], q[1], 3, 0, 7); g.fill(); if (this.zoom >= 5 || w.rwy) g.fillText(w.name, q[0] + 5, q[1] + 11); }); }
    // ILS course (cyan) of the tuned runway
    if (nav.ils) { const I = nav.ils, a = P(I.lat, I.lon), b = (() => { const d = 15 * 1852, br = ((I.crs + 180) * Math.PI) / 180, la = I.lat + (d * Math.cos(br)) / 111320, lo = I.lon + (d * Math.sin(br)) / (111320 * Math.cos((I.lat * Math.PI) / 180)); return P(la, lo); })();
      g.strokeStyle = 'rgba(80,220,255,.8)'; g.setLineDash([5, 4]); g.lineWidth = 1.5; g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke(); g.setLineDash([]); }
    // the aircraft
    { const p = P(nav.lat, nav.lon), h = ((this.own.sys?.nav?.trueHdg ?? 0) * Math.PI) / 180; g.save(); g.translate(p[0], p[1]); g.rotate(h);
      g.fillStyle = '#ffd23a'; g.strokeStyle = '#000'; g.lineWidth = 1; g.beginPath();
      g.moveTo(0, -11); g.lineTo(2, -4); g.lineTo(10, 1); g.lineTo(10, 3); g.lineTo(2, 1); g.lineTo(1.5, 7); g.lineTo(4, 9); g.lineTo(4, 10.5); g.lineTo(0, 9.5); g.lineTo(-4, 10.5); g.lineTo(-4, 9); g.lineTo(-1.5, 7); g.lineTo(-2, 1); g.lineTo(-10, 3); g.lineTo(-10, 1); g.lineTo(-2, -4); g.closePath(); g.fill(); g.stroke(); g.restore(); }
    // scale
    { const mpp = (40075016 * Math.cos((nav.lat * Math.PI) / 180)) / S, nm = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000].find((n) => (n * 1852) / mpp > 70) || 2000, w = (nm * 1852) / mpp;
      g.strokeStyle = '#cfd8e2'; g.lineWidth = 2; g.beginPath(); g.moveTo(12, H - 14); g.lineTo(12 + w, H - 14); g.stroke(); g.fillStyle = '#cfd8e2'; g.font = '11px system-ui'; g.fillText(`${nm} NM`, 16 + w, H - 10); }
    // info
    const I = this.own.sys?.nav, gs = Math.max(1, I?.gs ?? 0), F = this.own.ap?.fma || {};
    if (pl) { const rem = nav.remaining() / 1852, h = rem / gs, w = pl.wps[Math.min(nav.leg, pl.wps.length - 1)];
      this.info.innerHTML = `<b style="color:#e48cff">${pl.dest.icao}</b> ${pl.dest.name}${pl.rw ? ' · RWY ' + pl.rw.id : ' · then circle it'} · <b>${Math.round(rem)} NM</b> to go · ETE ${Math.floor(h)}h${String(Math.round((h % 1) * 60)).padStart(2, '0')} at ${Math.round(gs)} kt · next ${w.name} ${Math.round(dist(nav.lat, nav.lon, w.lat, w.lon) / 1852)} NM`
        + `<br>ILS ${nav.ils?.id ?? '-'} ${nav.ils?.apt ?? ''} tuned · lateral mode <b style="color:#4be36a">${F.lat || '—'}</b>${F.armed ? ` <span style="color:#46c8ff">${F.armed}</span>` : ''} · after take-off: AP on, push the HDG knob (NAV); for the approach press APPR`;
    } else this.info.innerHTML = `No flight plan. Type a destination above (code, city or name), pick it, then <b>Fly to</b>.<br>ILS tuned: ${nav.ils?.apt ?? ''} RWY ${nav.ils?.id ?? '-'} · position ${nav.lat.toFixed(3)}, ${nav.lon.toFixed(3)}`;
  }
}
