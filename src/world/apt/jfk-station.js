// Where the airport's ground station stands. At JFK: the open ground between Terminal 4's outer pier and taxiways A and B, 300 m
// from your gate at Terminal 5. At every other airport a place was looked for (tools/world/station_spots.mjs): open ground between
// the taxiways, near the usual gate, with its road reaching the pavement, and nothing in the way. Its own frame: f metres along the building, r
// metres to the right of that, towards the taxiways. The yard and the road are ordinary pavement (airport.js adds them to
// the aprons), so the grass, the photo scenery and the car's map all know about them.
let H, h, O, u, v; const at = (f, r) => [O[0] + u[0] * f + v[0] * r, O[1] + u[1] * f + v[1] * r];
const box = (f0, f1, r0, r1) => [at(f0, r0), at(f0, r1), at(f1, r1), at(f1, r0)];   // counter-clockwise from above
export const YARD = [-38, 38, -27, 21], ROAD = [37, 128, -3, 8], BLD = [-24, 22, -25, -11];
export const STATION = { at, here: false,
  has: (e, n) => { if (!STATION.here) return false; const x = e - O[0], y = n - O[1], f = x * u[0] + y * u[1], r = x * v[0] + y * v[1]; return (f > YARD[0] && f < YARD[1] && r > YARD[2] && r < YARD[3]) || (f > ROAD[0] && f < ROAD[1] - 10 && r > ROAD[2] && r < ROAD[3]); },
};
export function placeStation(apt) {
  const q = SPOTS[apt]; STATION.here = !!q; if (!q) return null; H = q[2]; h = (H * Math.PI) / 180; O = [q[0], q[1]]; u = [Math.sin(h), Math.cos(h)]; v = [Math.cos(h), -Math.sin(h)];
  return Object.assign(STATION, { O, hdg: H, pave: [box(...YARD), box(...ROAD)], building: box(...BLD), name: apt[0] === 'K' ? apt.slice(1) : { WSSS: 'Changi', VIDP: 'Delhi' }[apt] || apt,
    line: [12, 4.6, -2.8, -10.2].map((f) => ({ p: at(f, 2.5), hdg: H })),   // the convoy: your car, then the escorts
    start: { p: at(21.5, 11.5), look: at(-1, -3.5) } });                      // where you stand when you arrive on foot
}
// east, north, heading
export const SPOTS = {
  KJFK: [505, 392, 31.1],
  KLGA: [-616, 205, 212.1],
  KEWR: [98, 908, 242.2],
  KPHL: [-72, -282, 75.3],
  KBOS: [145, 657, 264.7],
  KBDL: [312, -91, 311.7],
  KDCA: [-260, 929, 131],
  KIAD: [962, -164, 0.7],
  KBWI: [408, 65, 302.7],
  KMIA: [1401, 340, 170.3],
  KFLL: [243, -31, 340.4],
  KMCO: [802, 861, 97.2],
  KTPA: [-335, -333, 359.9],
  KATL: [-1314, 1123, 180],
  KCLT: [235, 555, 334.7],
  KSTL: [852, 327, 187.2],
  KMSP: [963, 1073, 289.9],
  KDFW: [327, 1248, 227.4],
  KIAH: [-1471, 516, 62.1],
  KDEN: [620, 245, 205.9],
  KPHX: [390, -156, 90],
  KLAX: [-128, 17, 50.5],
  KSAN: [-319, -135, 351],
  KSFO: [-1440, -587, 171.1],
  KPDX: [-164, -489, 29],
  KSEA: [-343, -666, 215.7],
  WSSS: [-260, 1729, 188.3],
  VIDP: [-984, 682, 180],
};

