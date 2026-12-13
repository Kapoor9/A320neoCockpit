// Navigation: where the aircraft is on the Earth, the flight plan, the ILS, and lateral guidance (LNAV / LOC).
//
//  * Position: the flight model works in a flat frame around the home airport; latitude / longitude are kept by
//    integrating the aircraft's velocity over the curved Earth, with the frame's north turned by the meridian
//    convergence (true heading = frame heading + gamma), so long flights end up in the right place.
//  * Flight plan: from where you are (or the departure runway) to a destination airport: great-circle points every
//    ~250 km, a final approach fix 10 NM out on the runway's centreline, the threshold. The runway is the longest one
//    that suits the inbound course; its ILS (localizer + 3 degree glideslope) is tuned automatically.
//  * ILS: localizer and glideslope deviations (degrees and dots) from the aircraft's position and height.
//  * LNAV: the track to fly for the active leg (with a cross-track correction), legs sequence as they are passed.
import { ORIGIN, toEN, PLACE, ARR, runwayEnd } from './airport.js';

const R = 6371000, D2R = Math.PI / 180, FT = 3.28084, NM = 1852;
export const wrap = (a) => ((a % 360) + 360) % 360, angDiff = (a, b) => ((a - b + 540) % 360) - 180;
export function bearing(la1, lo1, la2, lo2) {
  const y = Math.sin((lo2 - lo1) * D2R) * Math.cos(la2 * D2R), x = Math.cos(la1 * D2R) * Math.sin(la2 * D2R) - Math.sin(la1 * D2R) * Math.cos(la2 * D2R) * Math.cos((lo2 - lo1) * D2R);
  return wrap(Math.atan2(y, x) / D2R);
}
export function dist(la1, lo1, la2, lo2) {
  const a = Math.sin(((la2 - la1) * D2R) / 2) ** 2 + Math.cos(la1 * D2R) * Math.cos(la2 * D2R) * Math.sin(((lo2 - lo1) * D2R) / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}
export function dest(la, lo, brg, d) {   // point d metres from (la, lo) on true bearing brg
  const a = d / R, b = brg * D2R, p1 = la * D2R, l1 = lo * D2R;
  const p2 = Math.asin(Math.sin(p1) * Math.cos(a) + Math.cos(p1) * Math.sin(a) * Math.cos(b));
  const l2 = l1 + Math.atan2(Math.sin(b) * Math.sin(a) * Math.cos(p1), Math.cos(a) - Math.sin(p1) * Math.sin(p2));
  return [p2 / D2R, (((l2 / D2R) + 540) % 360) - 180];
}
function gcPoint(la1, lo1, la2, lo2, f) {   // fraction f along the great circle
  const p1 = la1 * D2R, l1 = lo1 * D2R, p2 = la2 * D2R, l2 = lo2 * D2R, d = dist(la1, lo1, la2, lo2) / R; if (d < 1e-9) return [la1, lo1];
  const A = Math.sin((1 - f) * d) / Math.sin(d), B = Math.sin(f * d) / Math.sin(d);
  const x = A * Math.cos(p1) * Math.cos(l1) + B * Math.cos(p2) * Math.cos(l2), y = A * Math.cos(p1) * Math.sin(l1) + B * Math.cos(p2) * Math.sin(l2), z = A * Math.sin(p1) + B * Math.sin(p2);
  return [Math.atan2(z, Math.hypot(x, y)) / D2R, Math.atan2(y, x) / D2R];
}
// a point near the aircraft in metres east / north of it (fine within a few hundred km)
const rel = (la0, lo0, la, lo) => [((((lo - lo0 + 540) % 360) - 180) * D2R) * R * Math.cos(la0 * D2R), (la - la0) * D2R * R];
const geoOfLocal = (e, n) => [ORIGIN.lat + (n / R) / D2R, ORIGIN.lon + (e / (R * Math.cos(ORIGIN.lat * D2R))) / D2R];

// the home airport's runways as ILS / plan runways (from airport.js)
function homeRunway(end) {
  const E = runwayEnd(end), thr = E.r.P(E.sThr), [lat, lon] = geoOfLocal(thr[0], thr[1]);
  return { id: end, lat, lon, crs: E.hdg, len: Math.abs(E.sStop - E.sThr), elev: PLACE.elev ?? 13, home: true };
}

export class Nav {
  constructor() { this.lat = ORIGIN.lat; this.lon = ORIGIN.lon; this.gamma = 0; this.plan = null; this.leg = 0; this.ils = homeRunway(ARR[0]); this.trail = []; this._tt = 0; this.airports = null; }
  // after a reset: position from the flat frame
  place(e, n) { [this.lat, this.lon] = geoOfLocal(e, n); this.gamma = 0; this.trail = []; }
  // each frame: integrate the velocity (NED, m/s, in the frame) over the Earth
  step(dt, vel) {
    this.gamma = ((this.lon - ORIGIN.lon) * D2R) * Math.sin(this.lat * D2R);
    const c = Math.cos(this.gamma), s = Math.sin(this.gamma), vN = vel[0] * c - vel[1] * s, vE = vel[0] * s + vel[1] * c;
    this.lat += ((vN * dt) / R) / D2R; this.lon += ((vE * dt) / (R * Math.cos(this.lat * D2R))) / D2R;
    if (this.lon > 180) this.lon -= 360; if (this.lon < -180) this.lon += 360;
    this._tt += dt; if (this._tt > 2) { this._tt = 0; this.trail.push([this.lat, this.lon]); if (this.trail.length > 3000) this.trail.splice(0, 1000); }
  }
  trueHdg(frameHdg) { return wrap(frameHdg + this.gamma / D2R); }
  frameHdg(trueHdg) { return wrap(trueHdg - this.gamma / D2R); }

  // ------------------------------------------------------------------ airports and the flight plan
  async loadAirports() {
    if (!this.airports) this.airports = (await (await fetch(new URL('../../vendor/geo/airports.json', import.meta.url))).json())
      .map(([icao, iata, name, city, cc, lat, lon, elev, rw]) => ({ icao, iata, name, city, cc, lat, lon, elev, rw: rw.map(([id, la, lo, crs, len, w, dth]) => ({ id, lat: la, lon: lo, crs, len, w, dth })) }));
    return this.airports;
  }
  search(q) {
    q = q.trim().toLowerCase(); if (!q || !this.airports) return [];
    const sc = (a) => (a.icao.toLowerCase() === q || a.iata.toLowerCase() === q ? 0 : a.icao.toLowerCase().startsWith(q) || a.iata.toLowerCase().startsWith(q) ? 1 : a.city.toLowerCase().startsWith(q) ? 2 : a.name.toLowerCase().includes(q) || a.city.toLowerCase().includes(q) ? 3 : 9);
    return this.airports.map((a) => [sc(a), a]).filter(([k]) => k < 9).sort((x, y) => x[0] - y[0] || y[1].rw.length - x[1].rw.length).slice(0, 12).map(([, a]) => a);
  }
  // the arrival runway: the longest one whose direction suits the inbound course (within 60 degrees), else the longest
  pickRunway(ap, inbound) {
    const ok = ap.rw.filter((r) => Math.abs(angDiff(r.crs, inbound)) < 60), pool = ok.length ? ok : ap.rw;
    return pool.slice().sort((a, b) => b.len - a.len)[0];
  }
  makePlan(ap, rwId = null) {
    const inbound = bearing(this.lat, this.lon, ap.lat, ap.lon);
    let rw = rwId ? ap.rw.find((r) => r.id === rwId) : this.pickRunway(ap, inbound); if (!rw) rw = this.pickRunway(ap, inbound);
    const thr = rw.dth ? dest(rw.lat, rw.lon, rw.crs, rw.dth) : [rw.lat, rw.lon];
    const faf = dest(thr[0], thr[1], wrap(rw.crs + 180), 10 * NM), iaf = dest(thr[0], thr[1], wrap(rw.crs + 180), 25 * NM);
    const wps = [];
    const total = dist(this.lat, this.lon, iaf[0], iaf[1]), n = Math.max(1, Math.round(total / 250000));
    for (let i = 1; i < n; i++) { const p = gcPoint(this.lat, this.lon, iaf[0], iaf[1], i / n); wps.push({ name: 'WPT' + String(i).padStart(2, '0'), lat: p[0], lon: p[1] }); }
    wps.push({ name: 'IAF', lat: iaf[0], lon: iaf[1] }, { name: 'FAF', lat: faf[0], lon: faf[1] }, { name: 'RW' + rw.id, lat: thr[0], lon: thr[1], rwy: true });
    this.plan = { dest: ap, rw, from: [this.lat, this.lon], wps };
    this.leg = 0;
    this.ils = { id: rw.id, apt: ap.icao, lat: thr[0], lon: thr[1], crs: rw.crs, len: rw.len, elev: ap.elev };
    return this.plan;
  }
  clearPlan() { this.plan = null; this.leg = 0; this.ils = homeRunway(ARR[0]); }
  tuneIls(apIcao, rwId) {
    if (apIcao === PLACE.icao || !apIcao) { try { this.ils = homeRunway(rwId); } catch (e) { /* unknown runway */ } return; }
    const ap = this.airports?.find((a) => a.icao === apIcao), rw = ap?.rw.find((r) => r.id === rwId); if (!rw) return;
    const thr = rw.dth ? dest(rw.lat, rw.lon, rw.crs, rw.dth) : [rw.lat, rw.lon];
    this.ils = { id: rw.id, apt: ap.icao, lat: thr[0], lon: thr[1], crs: rw.crs, len: rw.len, elev: ap.elev };
  }
  remaining() {   // distance to go along the plan (m)
    if (!this.plan) return 0; const w = this.plan.wps; let d = dist(this.lat, this.lon, w[this.leg].lat, w[this.leg].lon);
    for (let i = this.leg + 1; i < w.length; i++) d += dist(w[i - 1].lat, w[i - 1].lon, w[i].lat, w[i].lon); return d;
  }
  // ------------------------------------------------------------------ LNAV: the true track to fly now
  lnav(gsKt) {
    const P = this.plan; if (!P) return null; const w = P.wps;
    if (this.leg >= w.length) return null;
    const A = this.leg === 0 ? { lat: P.from[0], lon: P.from[1] } : w[this.leg - 1], B = w[this.leg];
    const a = rel(this.lat, this.lon, A.lat, A.lon), b = rel(this.lat, this.lon, B.lat, B.lon);
    const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1, ux = dx / L, uy = dy / L;
    const xtk = -a[0] * uy + a[1] * ux;   // cross-track, + = right of the leg (the aircraft is at the origin)
    const togo = b[0] * ux + b[1] * uy, dtk = wrap(Math.atan2(dx, dy) / D2R);
    // turn anticipation: about the turn radius at 25 degrees of bank, scaled by the track change to the next leg
    const C = w[this.leg + 1]; let antic = 0;
    if (C && !B.rwy) { const nxt = bearing(B.lat, B.lon, C.lat, C.lon), ch = Math.abs(angDiff(nxt, dtk)); const v = Math.max(80, gsKt) * 0.5144, rad = (v * v) / (9.81 * Math.tan(25 * D2R)); antic = rad * Math.tan(Math.min(ch, 120) * D2R / 2); }
    if (togo < Math.max(antic, 300) && this.leg < w.length - 1) this.leg++;
    const corr = Math.max(-30, Math.min(30, -xtk * 0.012));   // intercept the leg: up to 30 degrees
    return { trk: wrap(dtk + corr), dtk, xtk, togo, wp: B };
  }
  // ------------------------------------------------------------------ ILS deviations for the tuned runway
  ilsDev(altFtMsl) {
    const I = this.ils; if (!I) return null;
    const p = rel(I.lat, I.lon, this.lat, this.lon), c = I.crs * D2R, ux = Math.sin(c), uy = Math.cos(c);
    const along = -(p[0] * ux + p[1] * uy);              // metres before the threshold (on the approach side)
    const lat = p[0] * uy - p[1] * ux;                   // + = right of the centreline (looking along the approach)
    const locDist = along + I.len + 300, gsDist = along + 300;
    if (locDist < 50 || along > 25 * NM || along < -I.len) return null;
    const loc = Math.atan2(lat, locDist) / D2R, h = (altFtMsl - I.elev) / FT, gsAng = Math.atan2(h, Math.max(30, gsDist)) / D2R;
    if (Math.abs(loc) > 35) return null;
    return { loc, gs: gsAng - 3, locDots: Math.max(-2.5, Math.min(2.5, loc / 0.8)), gsDots: Math.max(-2.5, Math.min(2.5, (gsAng - 3) / 0.35)), along, lat, h, crs: I.crs, id: I.id, apt: I.apt || PLACE.icao };
  }
  // local frame position (E, N) of a geographic point near the aircraft, given the aircraft's frame position
  toFrame(lat, lon, acE, acN) { const p = rel(this.lat, this.lon, lat, lon), g = -this.gamma, c = Math.cos(g), s = Math.sin(g); return [acE + p[0] * c - p[1] * s, acN + p[0] * s + p[1] * c]; }
}
export { toEN };
