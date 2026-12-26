// Where the ground station stands at JFK: the open ground between Terminal 4's outer pier and taxiways A and B, 300 m
// from your gate at Terminal 5. Its own frame: f metres along the building (heading 31 degrees, like the taxiways), r
// metres to the right of that, towards the taxiways. The yard and the road are ordinary pavement (airport.js adds them to
// the aprons), so the grass, the photo scenery and the car's map all know about them.
const H = 31.1, h = (H * Math.PI) / 180, O = [505, 392], u = [Math.sin(h), Math.cos(h)], v = [Math.cos(h), -Math.sin(h)];
const at = (f, r) => [O[0] + u[0] * f + v[0] * r, O[1] + u[1] * f + v[1] * r];
const box = (f0, f1, r0, r1) => [at(f0, r0), at(f0, r1), at(f1, r1), at(f1, r0)];   // counter-clockwise from above
export const YARD = [-38, 38, -27, 21], ROAD = [37, 128, -3, 8], BLD = [-24, 22, -25, -11];
export const STATION = {
  O, hdg: H, at, pave: [box(...YARD), box(...ROAD)], building: box(...BLD),
  line: [12, 4.6, -2.8, -10.2].map((f) => ({ p: at(f, 2.5), hdg: H })),   // the convoy: your car, then the escorts
  start: { p: at(21.5, 11.5), look: at(-1, -3.5) },                        // where you stand when you arrive on foot
  has: (e, n) => { const x = e - O[0], y = n - O[1], f = x * u[0] + y * u[1], r = x * v[0] + y * v[1]; return (f > YARD[0] && f < YARD[1] && r > YARD[2] && r < YARD[3]) || (f > ROAD[0] && f < ROAD[1] - 10 && r > ROAD[2] && r < ROAD[3]); },
};
