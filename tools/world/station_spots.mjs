// Finds where the ground station can stand at every airport and prints the table for src/world/apt/jfk-station.js.
//   node tools/world/station_spots.mjs [picture directory]   (then look at the pictures)
import { writeFileSync } from 'node:fs';
globalThis.location = { search: '' }; globalThis.sessionStorage = { getItem: () => null, setItem() {} };
const A = await import('../../src/world/airport.js'), { TERMINALS } = await import('../../src/world/apt/terminals.js'), { YARD, ROAD, BLD } = await import('../../src/world/apt/jfk-station.js');
// Open ground for the yard and its road. Between taxiways and runways there are no buildings, so the place has to be shut in by
// pavement on (nearly) every side; the road ends on a taxiway; everything else keeps its distance.
export function findSpot({ NET, STANDS, RUNWAYS, APRONS, own, keep = [], fence = null }, easy = false) {
  const seg = (p, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t); };
  const inside = (p, P) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) if (P[i][1] > p[1] !== P[j][1] > p[1] && p[0] < ((P[j][0] - P[i][0]) * (p[1] - P[i][1])) / (P[j][1] - P[i][1]) + P[i][0]) c = !c; return c; };
  const c0 = own.stop, SEG = []; for (const e of NET.edges) { if (e.kind === 'stand') continue; for (let i = 1; i < e.pts.length; i++) { const a = e.pts[i - 1], b = e.pts[i]; if (Math.min(Math.hypot(a[0] - c0[0], a[1] - c0[1]), Math.hypot(b[0] - c0[0], b[1] - c0[1])) < 3200) SEG.push([a, b, e.kind === 'runway']); } }
  const cross = (p, q, a, b) => { const s = (o, x, y) => (x[0] - o[0]) * (y[1] - o[1]) - (x[1] - o[1]) * (y[0] - o[0]); return s(p, q, a) * s(p, q, b) < 0 && s(a, b, p) * s(a, b, q) < 0; };
  const FAR = SEG.concat(RUNWAYS.map((r) => [r.a, r.b, true]));
  // from the centre outwards, does every direction meet pavement?
  const shutIn = (p) => { let n = 0; for (let k = 0; k < 12; k++) { const a = (k * Math.PI) / 6, q = [p[0] + Math.sin(a) * 900, p[1] + Math.cos(a) * 900]; if (FAR.some(([x, y]) => cross(p, q, x, y))) n++; } return n; };
  const tries = []; for (const e of NET.edges) { if (['stand', 'runway', 'cross'].includes(e.kind) || e.len < 40) continue;
    for (let i = 1; i < e.pts.length; i++) { const a = e.pts[i - 1], b = e.pts[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 20) continue; const hd = (Math.atan2(b[0] - a[0], b[1] - a[1]) * 180) / Math.PI;
      for (let s = 15; s < L; s += 45) { const p = [a[0] + ((b[0] - a[0]) * s) / L, a[1] + ((b[1] - a[1]) * s) / L], d = Math.hypot(p[0] - c0[0], p[1] - c0[1]); if (d < 160 || d > 2600) continue;
        for (const turn of [90, -90, 65, -65, 115, -115]) tries.push({ p, hdg: (hd + turn + 720) % 360, d }); } } }
  tries.sort((x, y) => x.d - y.d); let best = null, n = 0;
  for (const t of tries) { if (best && t.d > best.d + 250) break; if (++n > 26000) break;
    const a = (t.hdg * Math.PI) / 180, U = [Math.sin(a), Math.cos(a)], V = [Math.cos(a), -Math.sin(a)], O1 = [t.p[0] - U[0] * 122 - V[0] * 2.5, t.p[1] - U[1] * 122 - V[1] * 2.5], P = (f, r) => [O1[0] + U[0] * f + V[0] * r, O1[1] + U[1] * f + V[1] * r];   // (the road's end lies on the taxiway)
    const mid = P(0, -3); if (STANDS.some((s) => Math.hypot(s.stop[0] - mid[0], s.stop[1] - mid[1]) < (easy ? 80 : 105))) continue;
    const pts = []; for (let f = -42; f <= 42; f += 14) for (let r = -31; r <= 25; r += 14) pts.push(P(f, r)); const road = []; for (let f = 45; f <= 96; f += 8) road.push(P(f, 2.5));
    if (RUNWAYS.some((r) => pts.concat(road).some((q) => { const [s, d] = r.S(q); return s > -(easy ? 200 : 320) && s < r.len + (easy ? 200 : 320) && Math.abs(d) < (easy ? 100 : 115); }))) continue;
    if (SEG.some(([x, y]) => pts.some((q) => seg(q, x, y) < (easy ? 27 : 34)) || road.some((q) => seg(q, x, y) < 17))) continue;
    if (APRONS.some((A) => pts.some((q) => inside(q, A))) || keep.some((K) => pts.concat(road).some((q) => inside(q, K))) || (fence?.length > 3 && !pts.every((q) => inside(q, fence)))) continue;
    const k = shutIn(mid); if (k < (easy ? 7 : 11)) continue; const score = t.d - (k === 12 ? 150 : 0); if (!best || score < best.score) best = { O: O1, hdg: t.hdg, d: t.d, score, k }; }
  return best;
}

const pairs = (P) => { const o = []; for (let i = 0; i + 1 < (P || []).length; i += 2) o.push([P[i], P[i + 1]]); return o; }, out = {}, dir = process.argv[2];
for (const [k] of A.AIRPORTS) {
  A.useAirport(k, await A.airportData(k)); const T = A.TERMINAL || TERMINALS[k], own = A.STANDS.find((s) => s.id === A.OWN_STAND), parks = (T?.parks || []).map(([x, y, w, d, , rot = 0]) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => { const a = i * (w / 2 + 12), b = j * (d / 2 + 12); return [x + a * Math.cos(rot) - b * Math.sin(rot), y + a * Math.sin(rot) + b * Math.cos(rot)]; }));
  const q = { NET: A.NET, STANDS: A.STANDS, RUNWAYS: A.RUNWAYS, APRONS: A.APRONS.filter((p) => p.length !== 4 || k === 'VIDP' ? true : !(k in out)), own, keep: [T?.land ? pairs(T.land) : null, ...parks].filter((x) => x?.length > 2), fence: A.BOUNDARY };
  const b = k === 'KJFK' ? { O: [505, 392], hdg: 31.1, k: 0, d: 0 } : findSpot(q) || findSpot(q, true); if (b) out[k] = [Math.round(b.O[0]), Math.round(b.O[1]), Math.round(b.hdg * 10) / 10]; console.error(k, b ? `shut in ${b.k}/12, ${Math.round(b.d)} m from the gate` : 'NONE');
  if (dir && b) { const R = 700, X = (p) => (p[0] - b.O[0] + R).toFixed(1), Y = (p) => (R - (p[1] - b.O[1])).toFixed(1), pt = (L) => L.map((p) => X(p) + ',' + Y(p)).join(' '), h = (b.hdg * Math.PI) / 180, at = (f, r) => [b.O[0] + Math.sin(h) * f + Math.cos(h) * r, b.O[1] + Math.cos(h) * f - Math.sin(h) * r], bx = ([a, c, d, e]) => pt([at(a, d), at(a, e), at(c, e), at(c, d)]);
    writeFileSync(`${dir}/${k}.svg`, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1400 1400" width="700" height="700"><rect width="1400" height="1400" fill="#24331f"/>` + A.APRONS.map((p) => `<polygon points="${pt(p)}" fill="#555"/>`).join('') + (T?.land ? `<polygon points="${pt(pairs(T.land))}" fill="#8a6d3b"/>` : '') + A.RUNWAYS.map((r) => `<line x1="${X(r.a)}" y1="${Y(r.a)}" x2="${X(r.b)}" y2="${Y(r.b)}" stroke="#111" stroke-width="${r.w}"/>`).join('') + A.NET.edges.filter((e) => e.kind !== 'stand').map((e) => `<polyline points="${pt(e.pts)}" fill="none" stroke="#6b6b6b" stroke-width="23"/>`).join('') + A.STANDS.map((s) => `<circle cx="${X(s.stop)}" cy="${Y(s.stop)}" r="16" fill="#39f"/>`).join('') + `<polygon points="${bx(YARD)}" fill="#dd3"/><polygon points="${bx(ROAD)}" fill="#dd3"/><polygon points="${bx(BLD)}" fill="#d33"/><text x="20" y="60" font-size="50" fill="#fff">${k}</text></svg>`); }
}
console.log('export const SPOTS = {\n' + Object.entries(out).map(([k, v]) => `  ${k}: [${v.join(', ')}],`).join('\n') + '\n};');
