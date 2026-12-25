// The two maps of the airfield as plain pixels, drawn from plain data: used directly at start, and by masksWorker.js in
// the background when another airport comes up ahead in flight (a quarter of a second of drawing the flight never notices).
//   airfield (RGBA): R our pavement, G inside the fence (soft), B stains at the stands, A the terminal area we build ourselves
//   grass (one channel): 255 where no grass grows
export const MASK_SPAN = 12000, MASK_N = 2048;
const MS = MASK_N, SPAN = MASK_SPAN, S = MS / SPAN;
const X = (e) => ((e + SPAN / 2) / SPAN) * MS, Y = (n) => ((SPAN / 2 - n) / SPAN) * MS;
const line = (c, pts, w) => { c.lineWidth = w * S; c.beginPath(); pts.forEach(([e, n], i) => (i ? c.lineTo(X(e), Y(n)) : c.moveTo(X(e), Y(n)))); c.stroke(); };
const poly = (c, P) => { c.beginPath(); P.forEach(([e, n], i) => (i ? c.lineTo(X(e), Y(n)) : c.moveTo(X(e), Y(n)))); c.closePath(); };

export function afPixels(d, make) {
  const layer = (draw, blur) => { const c = make(MS, MS); c.globalAlpha = 1; c.fillStyle = '#000'; c.fillRect(0, 0, MS, MS); c.strokeStyle = c.fillStyle = '#fff'; c.lineCap = 'round'; c.lineJoin = 'round'; if (blur) c.filter = `blur(${blur}px)`; draw(c); return c.getImageData(0, 0, MS, MS).data; };
  const out = new Uint8Array(MS * MS * 4), put = (px, k) => { for (let i = 0, n = MS * MS; i < n; i++) out[i * 4 + k] = px[i * 4]; };
  put(layer((c) => {
    for (const r of d.runways) line(c, [r.p80, r.q80], r.w + 40);
    for (const e of d.edges) if (e.k !== 'runway') line(c, e.pts, e.k === 'stand' ? 46 : 40);
    for (const P of d.aprons) { poly(c, P); c.fill(); c.lineWidth = 20 * S; c.stroke(); }
    for (const s of d.stands) { c.beginPath(); c.arc(X(s.stop[0]), Y(s.stop[1]), 40 * S, 0, Math.PI * 2); c.fill(); }
  }, 0), 0);
  put(layer((c) => { poly(c, d.boundary); c.fill(); c.lineWidth = 30 * S; c.stroke(); }, 4), 1);
  // stains where aircraft stand: drips under the gear and engines at each stop point, the lead-in track
  put(layer((c) => {
    for (const st of d.stands) {
      const h = ((st.hdg || 0) * Math.PI) / 180, fx = Math.sin(h), fy = Math.cos(h), rx = fy, ry = -fx;   // nose direction, right
      const at = (a, r) => [st.stop[0] + fx * a + rx * r, st.stop[1] + fy * a + ry * r];
      const blob = (p, rad, a) => { c.globalAlpha = a; c.beginPath(); c.arc(X(p[0]), Y(p[1]), Math.max(1.2, rad * S), 0, 7); c.fill(); };
      blob(at(0, 0), 3, 0.7); blob(at(-12.6, 3.8), 4, 0.8); blob(at(-12.6, -3.8), 4, 0.8); blob(at(-9, 5.8), 4, 0.6); blob(at(-9, -5.8), 4, 0.6);
      blob(at(-16, 9), 5, 0.35);   // by the fuel point on the wing
      if (st.laneAt) { c.globalAlpha = 0.3; line(c, [st.laneAt, st.stop], 6); }
    }
    c.globalAlpha = 1;
  }, 1.5), 2);
  // the terminal area we build ourselves (terminals.js): there everything of the photo mesh goes, buildings and parked aircraft too
  if (d.ours) put(layer((c) => { for (const P of d.ours.polys) { poly(c, P); c.fill(); c.lineWidth = 110 * S; c.stroke(); } for (const s of d.ours.stands) { c.beginPath(); c.arc(X(s[0]), Y(s[1]), 95 * S, 0, 7); c.fill(); } }, 0), 3);
  return out;
}
export function grassPixels(d, make) {
  const c = make(MS, MS); c.fillStyle = '#fff'; c.fillRect(0, 0, MS, MS); c.fillStyle = '#000'; poly(c, d.boundary); c.fill();   // grass inside the fence
  c.strokeStyle = '#fff'; c.fillStyle = '#fff'; c.lineCap = 'round';
  for (const r of d.runways) line(c, [r.p60, r.q60], r.w + 16);
  for (const e of d.edges) line(c, e.pts, e.k === 'runway' ? 0 : 34);
  for (const r of d.roads) line(c, r.pts, r.w + 6);
  for (const P of d.aprons) { poly(c, P); c.fill(); }
  if (d.ours) for (const P of d.ours.polys) { poly(c, P); c.fill(); }   // terminals and their land side
  for (const [x0, n1, w, h] of d.rects) c.fillRect(X(x0), Y(n1), w * S, h * S);
  const px = c.getImageData(0, 0, MS, MS).data, out = new Uint8Array(MS * MS); for (let i = 0; i < out.length; i++) out[i] = px[i * 4]; return out;
}
