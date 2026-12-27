// Flight model of the A320neo: a rigid body in six degrees of freedom, on its landing gear or in the air.
//
//  * Aerodynamics: lift, drag and side force from angle of attack, sideslip, flaps / slats, spoilers and gear, with
//    stall (lift falls off past the critical angle, buffet before it), ground effect and the damping of the airframe in
//    pitch, roll and yaw. Moments from elevator, stabiliser trim, ailerons + roll spoilers and rudder; under-wing
//    engines pitch the nose up with thrust and yaw it with uneven thrust. ISA air density with height.
//  * Landing gear: nose and two main legs as springs with dampers (oleos) touching the ground, tyres with rolling
//    friction (more to break away), side grip up to the friction limit, brakes on the main wheels and nose-wheel
//    steering. The ground has a little roughness, felt through the oleos as the ride on the runway and taxiways.
//  * Fly-by-wire (Airbus normal law): the sidestick asks for load factor in pitch (neutral stick holds the flight
//    path, trim is automatic) and roll rate in roll (neutral stick holds the bank up to 33 degrees); protections for
//    pitch attitude (+30 / -15), bank (67), angle of attack and overspeed; turn coordination and a yaw damper. On the
//    ground the stick moves the surfaces directly, then asks for a pitch rate to rotate, blending into flight mode in the air.
//
// Numbers are of the A320 class (64 t, wing 122.6 m², span 35.8 m, chord 4.19 m), chosen so the aircraft rotates
// near 140 kt with CONF 1+F, climbs about 2500-3500 ft/min at take-off thrust and approaches at about 135 kt in CONF FULL.
// Frames: physics in NED (north, east, down) about the centre of gravity; body axes x forward, y right, z down.

const G = 9.81, S = 122.6, B = 35.8, CBAR = 4.19, MASS = 64000;
const IXX = 1.9e6, IYY = 4.1e6, IZZ = 5.6e6;
const KT = 1.94384, FT = 3.28084, D2R = Math.PI / 180;
// landing gear contact points (body, m, from the centre of gravity) with the airframe resting on them
const NOSE = [11.04, 0, 3.67], MAINL = [-1.6, -3.8, 3.6], MAINR = [-1.6, 3.8, 3.6];
const BELLY = [[14, 0, 2.2], [-12, 0, 2.0], [-1, -15, 1.0], [-1, 15, 1.0]];   // when there is no gear (or it is up)
export const REF = NOSE;   // the reference point of the cockpit camera and the outside model: the nose-wheel contact
const LEGS = [
  { r: NOSE, k: 2.6e5, c: 5.0e4, nose: true, travel: 0.45 },
  { r: MAINL, k: 1.15e6, c: 2.3e5, travel: 0.55 },
  { r: MAINR, k: 1.15e6, c: 2.3e5, travel: 0.55 },
];
// flaps lever position -> CL0 increment, critical angle, drag; CONF 0, 1+F, 2, 3, FULL
const CONF = [
  { cl: 0.0, amax: 13.5, cd: 0.0 }, { cl: 0.42, amax: 15.5, cd: 0.012 }, { cl: 0.66, amax: 15.5, cd: 0.024 },
  { cl: 0.82, amax: 15.0, cd: 0.036 }, { cl: 1.0, amax: 14.5, cd: 0.065 },
];

// ------------------------------------------------------------------ small vector / quaternion helpers
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const qmul = (a, b) => [a[0] * b[0] - a[1] * b[1] - a[2] * b[2] - a[3] * b[3], a[0] * b[1] + a[1] * b[0] + a[2] * b[3] - a[3] * b[2],
  a[0] * b[2] - a[1] * b[3] + a[2] * b[0] + a[3] * b[1], a[0] * b[3] + a[1] * b[2] - a[2] * b[1] + a[3] * b[0]];
function rot(q, v) {   // body -> NED
  const [w, x, y, z] = q, tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]);
  return [v[0] + w * tx + y * tz - z * ty, v[1] + w * ty + z * tx - x * tz, v[2] + w * tz + x * ty - y * tx];
}
const irot = (q, v) => rot([q[0], -q[1], -q[2], -q[3]], v);   // NED -> body
function fromEuler(psi, th, ph) {
  const cy = Math.cos(psi / 2), sy = Math.sin(psi / 2), cp = Math.cos(th / 2), sp = Math.sin(th / 2), cr = Math.cos(ph / 2), sr = Math.sin(ph / 2);
  return [cr * cp * cy + sr * sp * sy, sr * cp * cy - cr * sp * sy, cr * sp * cy + sr * cp * sy, cr * cp * sy - sr * sp * cy];
}
function toEuler(q) {
  const [w, x, y, z] = q;
  return { phi: Math.atan2(2 * (w * x + y * z), 1 - 2 * (x * x + y * y)), theta: Math.asin(Math.max(-1, Math.min(1, 2 * (w * y - z * x)))), psi: Math.atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z)) };
}
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const approach = (v, t, rate, dt) => v + clamp(t - v, -rate * dt, rate * dt);
// the ground: a little roughness (stronger off the runways), slab joints on aprons and taxiways
export function groundHeight(n, e, rough = 1) {
  return rough * (0.0035 * Math.sin(n * 0.71 + e * 0.37) + 0.0025 * Math.sin(n * 1.93 - e * 1.21) + 0.0018 * Math.sin(n * 4.3 + e * 3.1));
}

// share of the engine's rated static thrust at a given N1. Up to ~58 % it follows the taxi and approach settings; above, the
// LEAP's climb, flex and take-off ratings (about 90 kN at the CL detent, 100 kN flex, 113 kN TOGA)
export function thrustFrac(n1) {
  const b = Math.max(0, Math.min(1, (n1 - 58) / 18)); return (0.035 + 0.965 * Math.pow(Math.max(0, (n1 - 19.6) / 80.4), 1.75)) * (1 + 0.25 * b * b * (3 - 2 * b));
}
export class FlightModel {
  // pos: nose-wheel contact point (E, N) on the ground and true heading (degrees)
  constructor(e, n, hdg) { this.reset(e, n, hdg); }
  reset(e, n, hdg) {
    this.q = fromEuler(hdg * D2R, 0.3 * D2R, 0);
    const r = rot(this.q, NOSE); this.pos = [n - r[0], e - r[1], -3.25];
    this.vel = [0, 0, 0]; this.w = [0, 0, 0];
    this.de = 0; this.da = 0; this.dr = 0; this.ih = 0; this.iq = 0; this.ip = 0; this.flaps = 0; this.gear = 1; this.spoil = 0; this.gndSpl = 0;
    this.mode = 'ground'; this.blend = 0; this.phiRef = 0; this.airT = 0; this.wow = [true, true, true]; this.crashed = null;
    this.nz = 1; this.load = [0, 0, 0]; this.touch = null; this.buffet = 0; this.stall = false; this.lastLoad = [0, 0, 0];
    this.settle();
  }
  // start in the air: nose-wheel point over (e, n), heading, height (ft), airspeed (kt), flight path (deg), flaps lever, gear
  airStart(e, n, hdg, altFt, kt, gamDeg = 0, flaps = 0, gear = 0, groundY = 0) {
    const V = kt / KT, g = gamDeg * D2R, a = 4 * D2R;
    this.q = fromEuler(hdg * D2R, g + a, 0); const r = rot(this.q, NOSE);
    this.pos = [n - r[0], e - r[1], -(altFt / FT + 3.25 + groundY)];
    this.vel = [Math.cos(hdg * D2R) * V * Math.cos(g), Math.sin(hdg * D2R) * V * Math.cos(g), -V * Math.sin(g)]; this.w = [0, 0, 0];
    this.flaps = flaps; this.gear = gear; this.mode = 'flight'; this.blend = 1; this.airT = 10; this.wow = [false, false, false]; this.wasDown = [false, false, false];
    this.gamRef = g; this.iq = 0; this.ih = -2 * D2R; this.crashed = null; this.phiRef = 0;
  }
  // let the oleos settle onto the ground before the first frame
  settle() { const inp = { stickX: 0, stickY: 0, pedal: 0, steer: 0, brakeL: 1, brakeR: 1, thrust: [0, 0], flapsLever: 0, gearLever: 1, sbLever: 0, sbArmed: false, rough: 0 };
    for (let i = 0; i < 480; i++) this.sub(1 / 240, inp); this.vel = [0, 0, 0]; this.w = [0, 0, 0]; }

  // ------------------------------------------------------------------ derived values
  get euler() { return toEuler(this.q); }
  air() {   // airspeed, angle of attack, sideslip, density
    const w = this.wind || [0, 0, 0], vb = irot(this.q, [this.vel[0] - w[0], this.vel[1] - w[1], this.vel[2] - w[2]]), V = Math.hypot(...vb), h = -this.pos[2];   // air-relative: the wind (NED, the air mass's velocity)
    const T = 288.15 - 0.0065 * Math.max(0, h), rho = 1.225 * Math.pow(T / 288.15, 4.256);
    return { vb, V, alpha: V > 1 ? Math.atan2(vb[2], vb[0]) : 0, beta: V > 1 ? Math.asin(clamp(vb[1] / V, -1, 1)) : 0, rho, ias: V * Math.sqrt(rho / 1.225) };
  }
  // ------------------------------------------------------------------ one frame (sub-stepped for the stiff gear)
  step(dt, inp) {
    if (this.crashed) return;
    const n = Math.max(1, Math.ceil(dt * 240)), h = dt / n;
    for (let i = 0; i < n; i++) this.sub(h, inp);
  }
  sub(dt, inp) {
    const A = this.air(), { V, alpha, beta, rho } = A, E = toEuler(this.q), qbar = 0.5 * rho * V * V;
    const onGround = this.wow[1] || this.wow[2];
    // ---- surfaces that move by themselves: flaps (about 6 s a notch), gear (10 s), spoilers
    this.flaps = approach(this.flaps, inp.flapsLever, 1 / 6, dt);
    this.gear = onGround ? 1 : approach(this.gear, inp.gearLever ? 1 : 0, 0.1, dt);
    const gs = Math.hypot(this.vel[0], this.vel[1]);
    // ground spoilers: armed (or any reverse) and both mains down with the thrust at idle
    const idle = inp.thrust.every((t) => t <= 0.06 * 110000) || inp.reverse;
    if ((this.wow[1] && this.wow[2] && (inp.sbArmed || inp.reverse) && idle && gs > 20) || (this.gndSpl > 0 && onGround && gs > 3 && idle)) this.gndSpl = approach(this.gndSpl, 1, 3, dt);
    else this.gndSpl = approach(this.gndSpl, 0, 1, dt);
    this.spoil = Math.max(this.gndSpl, inp.sbLever / 2 * (onGround ? 1 : 0.6) * (this.secs ?? 1));
    // ---- flight controls
    this.laws(dt, inp, A, E, onGround);
    // ---- aerodynamics (body axes)
    const fi = Math.min(4, Math.floor(this.flaps)), ff = this.flaps - fi, C0 = CONF[fi], C1 = CONF[Math.min(4, fi + 1)];
    const cl0f = C0.cl + (C1.cl - C0.cl) * ff, amax = (C0.amax + (C1.amax - C0.amax) * ff) * D2R, cdf = C0.cd + (C1.cd - C0.cd) * ff;
    const hw = Math.max(0.5, -this.pos[2] - (inp.groundY || 0) - 1.2), ge = 1 + 0.32 * Math.exp(-hw / (0.22 * B));   // ground effect
    let CL = 0.2 + cl0f + 5.3 * alpha + 0.32 * (-this.de);
    const clmax = 0.2 + cl0f + 5.3 * amax;
    this.stall = alpha > amax;
    if (alpha > amax) CL = clmax - 3.2 * (alpha - amax);                         // past the critical angle: lift falls away
    if (alpha < -12 * D2R) CL = 0.2 + cl0f + 5.3 * -12 * D2R + 2 * (alpha + 12 * D2R);
    CL = CL * ge - this.spoil * 0.45 * Math.max(0.3, CL);
    const CD = 0.021 + 0.044 * CL * CL / ge + cdf + 0.017 * this.gear + 0.06 * this.spoil + (alpha > amax ? 0.9 * Math.sin(alpha - amax) : 0);
    const CY = -0.85 * beta - 0.17 * this.dr;
    const ca = Math.cos(alpha), sa = Math.sin(alpha);
    const F = V > 1 ? [qbar * S * (CL * sa - CD * ca), qbar * S * CY, qbar * S * (-CL * ca - CD * sa)] : [0, 0, 0];
    const [p, q, r] = this.w, pb = V > 5 ? (p * B) / (2 * V) : 0, qc = V > 5 ? (q * CBAR) / (2 * V) : 0, rb = V > 5 ? (r * B) / (2 * V) : 0;
    const Cl = -0.09 * beta - 0.48 * pb + 0.12 * rb + 0.11 * this.da - 0.012 * this.dr + (this.stall ? 0.01 * Math.sin(this.airT * 9) : 0);
    const Cm = -0.02 - 1.05 * alpha - 21 * qc - 1.6 * this.de - 2.4 * this.ih - 0.06 * this.flaps / 4 + 0.03 * this.spoil;
    const Cn = 0.11 * beta - 0.17 * rb - 0.04 * pb + 0.075 * this.dr - 0.005 * this.da;
    const M = V > 1 ? [qbar * S * B * Cl, qbar * S * CBAR * Cm, qbar * S * B * Cn] : [0, 0, 0];
    // ---- engines: under the wings, below the centre of gravity
    const T1 = inp.thrust[0] * this.lapse(A), T2 = inp.thrust[1] * this.lapse(A);
    // the nose wheel stays planted while the thrust comes up and through the take-off roll, until you pull to rotate
    this.arm = approach(this.arm ?? 1, this.wow[0] && inp.stickY < 0.015 ? 0.08 : 1, 1.2, dt);
    F[0] += T1 + T2; M[1] += 1.1 * this.arm * (T1 + T2); M[2] += 5.75 * (T1 - T2);
    // ---- landing gear and the ground
    const Fn = [0, 0, MASS * G], Mb = [...M];
    const fb = irot(this.q, Fn); for (let i = 0; i < 3; i++) F[i] += fb[i];
    const legs = this.gear > 0.98 ? LEGS : null;
    this.wow = [false, false, false];
    if (legs) legs.forEach((L, i) => this.contact(L, i, inp, F, Mb, dt));
    else for (const r0 of BELLY) this.contact({ r: r0, k: 3e6, c: 6e5, belly: true }, -1, inp, F, Mb, dt);
    this.wasDown = [...this.wow];
    this.nz = -(F[2] - fb[2]) / (MASS * G);   // load factor felt in the seat
    this.fs = [(F[0] - fb[0]) / MASS, (F[1] - fb[1]) / MASS, (F[2] - fb[2]) / MASS];   // specific force (what the body feels), m/s², body axes
    // ---- integrate
    const ab = [F[0] / MASS, F[1] / MASS, F[2] / MASS], an = rot(this.q, ab);
    for (let i = 0; i < 3; i++) this.vel[i] += an[i] * dt;
    const Iw = [IXX * p, IYY * q, IZZ * r], gy = cross(this.w, Iw);
    this.w = [p + ((Mb[0] - gy[0]) / IXX) * dt, q + ((Mb[1] - gy[1]) / IYY) * dt, r + ((Mb[2] - gy[2]) / IZZ) * dt];
    for (let i = 0; i < 3; i++) this.pos[i] += this.vel[i] * dt;
    const dq = qmul(this.q, [0, this.w[0], this.w[1], this.w[2]]); for (let i = 0; i < 4; i++) this.q[i] += 0.5 * dq[i] * dt;
    const qn = Math.hypot(...this.q); for (let i = 0; i < 4; i++) this.q[i] /= qn;
    // ---- what the crew feels: load factor, buffet
    this.buffet = (alpha > amax - 2.5 * D2R ? clamp((alpha - amax + 2.5 * D2R) / (3 * D2R), 0, 1) : 0) * clamp((V - 25) / 20, 0, 1) +   // (no airflow, no buffet: at rest the angle of attack means nothing)
       this.spoil * Math.min(1, V / 120) * 0.25 + (1 - this.gear) * this.gear * 4 * 0.15;
    if (!this.wow.some(Boolean)) this.airT += dt; else this.airT = 0;
  }
  lapse(A) { const sig = A.rho / 1.225; return Math.max(0.55, 1 - 0.0021 * A.V) * Math.pow(sig, 0.75); }

  // one gear leg (or a point of the belly) against the ground
  contact(L, i, inp, F, Mb, dt) {
    const pc = rot(this.q, L.r); const P = [this.pos[0] + pc[0], this.pos[1] + pc[1], this.pos[2] + pc[2]];
    const gh = -(inp.groundY || 0) - groundHeight(P[0], P[1], inp.rough ?? 1);   // ground at D = -height (groundY: local ground level, m)
    const pen = P[2] - gh; if (pen <= 0) { if (i >= 0) this.load[i] = 0; return; }
    const vc = this.vel.map((v, k) => v + rot(this.q, cross(this.w, L.r))[k]);
    let N = L.k * Math.min(pen, (L.travel ?? 1) * 1.2) + L.c * vc[2]; if (pen > (L.travel ?? 1)) N += (pen - (L.travel ?? 1)) * 2e7;   // bottoming out
    N = Math.max(0, N);
    if (i >= 0) { this.wow[i] = true; this.load[i] = N; }
    // tyre: rolling direction (nose wheel steered), side grip, rolling friction and brakes
    const E = toEuler(this.q), psi = E.psi + (L.nose ? inp.steer * D2R : 0), fw = [Math.cos(psi), Math.sin(psi)], lt = [-Math.sin(psi), Math.cos(psi)];
    const vl = vc[0] * fw[0] + vc[1] * fw[1], vs = vc[0] * lt[0] + vc[1] * lt[1];
    // water on the runway: wet costs grip; once it stands more than ~3 mm deep braking is poor, the tyres ride up on it above
    // about 125 kt (9 x the root of the tyre pressure in psi), and ploughing through it drags
    const deep = clamp(((this.pool || 0) - 0.55) / 0.35, 0, 1), aqua = deep * clamp((Math.abs(vl) - 52) / 13, 0, 1);
    const mu = L.belly ? 0.5 : (0.85 - 0.33 * (this.wet || 0) - 0.17 * deep) * (1 - 0.72 * aqua), roll = L.belly ? 0.5 : (Math.abs(vl) < 0.3 ? 0.022 : 0.012) + 0.022 * deep * Math.min(1, (vl / 60) ** 2);
    const brake = L.belly ? 0 : L.nose ? 0 : (L.r[1] < 0 ? inp.brakeL : inp.brakeR);
    const fLat = -clamp(vs * (N / 0.08), -mu * N, mu * N);
    const bk = roll + Math.min(0.55, mu * 0.7) * brake;   // braking limited by the grip (a wet runway stops you later)
    const fLong = -clamp(vl * (N / 0.05), -bk * N, bk * N);
    const Fned = [fLong * fw[0] + fLat * lt[0], fLong * fw[1] + fLat * lt[1], -N];
    const fb = irot(this.q, Fned); for (let k = 0; k < 3; k++) F[k] += fb[k];
    const m = cross(L.r, fb); for (let k = 0; k < 3; k++) Mb[k] += m[k];
    // a hard touchdown, a wing tip or the belly on the ground
    if (L.belly && N > 1e5 && !this.crashed) this.crashed = 'The aircraft hit the ground (gear up or a wing tip).';
    if (i >= 0 && !this.wasDown?.[i] && vc[2] > 0.3) { this.touch = { v: vc[2], i, at: performance.now?.() ?? 0 };
      if (vc[2] > 4.2 && !this.crashed) this.crashed = `Very hard landing: ${Math.round(vc[2] * FT * 60)} ft/min at touchdown.`; }
  }

  // ------------------------------------------------------------------ fly-by-wire
  laws(dt, inp, A, E, onGround) {
    const { V, alpha, beta, ias } = A, { phi, theta } = E, [p, q, r] = this.w, Vs = Math.max(V, 40);
    const sx = inp.stickX, sy = inp.stickY;   // stick: x right +, y back (pull) +, -1 ... 1
    // mode: on the ground direct, then flight mode blended in over 5 s after lift-off; back to ground mode after touchdown
    if (onGround && this.airT < 0.5) { if (this.mode !== 'ground' && ias * KT < 70) this.mode = 'ground'; if (this.mode === 'flight' && this.wow[0]) this.mode = 'ground'; }
    if (!onGround && this.mode === 'ground' && this.airT > 0.2) this.mode = 'flight';
    this.blend = approach(this.blend, this.mode === 'flight' ? 1 : 0, 0.2, dt);
    // ---- pitch
    // Three laws, as in the neo:
    //  * on the ground at low speed the stick moves the elevator directly;
    //  * rotation law (from about 80 kt until just after lift-off): the stick asks for a pitch RATE, so the same pull gives
    //    the same rotation at any weight or speed; near the ground it eases off before the tail would touch;
    //  * in flight, C*: the stick asks for a mix of pitch rate (which dominates at low speed) and load factor (at high
    //    speed), with automatic trim. Let go and the nose stays where it is while the flight path catches up with it.
    // The C* demand is held through its integral: X = (V x flight path + VCO x attitude) / (V + VCO), so nothing sags.
    const deDirect = -sy * 30 * D2R;
    const gam = V > 5 ? Math.asin(clamp(-this.vel[2] / V, -1, 1)) : 0, VCO = 125 + 450 * (1 - this.blend);   // VCO: the crossover speed of C* (m/s); just after lift-off attitude rules
    const phc = Math.abs(phi) < 33 * D2R ? phi : Math.sign(phi) * 33 * D2R;
    const flyAp = inp.ap && inp.ap.gamma != null && this.mode === 'flight';
    const X = flyAp ? gam : (V * gam + VCO * theta) / (V + VCO);
    if (!flyAp && this.gamRef != null && this.vco) this.gamRef += X - (V * gam + this.vco * theta) / (V + this.vco); this.vco = VCO;   // (the mix changes as it blends: the error does not)
    if (flyAp !== this.wasAp || this.gamRef == null) { this.gamRef = X; this.wasAp = flyAp; }
    // on the ground: rotating (pulling) or not; after touchdown the nose is let down gently unless you hold it up
    const landed = this.mode === 'flight' && onGround, rollOut = landed || (onGround && this.derot);
    this.derot = rollOut && !this.wow[0];
    const rotOn = onGround && !rollOut && ias * KT > 80 && (sy > 0.015 || theta > 1.5 * D2R);
    const law = this.law || 'normal', direct = law === 'direct' || law === 'mech';   // alternate: no protections; direct: stick to surfaces, trim by hand
    const free = this.mode === 'ground' && !onGround;   // the first instant after lift-off
    this.fbw = approach(this.fbw ?? 0, !direct && (this.mode === 'flight' || rotOn || this.derot || free) ? 1 : 0, 4, dt);
    const dnz = sy >= 0 ? 1.5 * sy : 2.0 * sy;                                    // load factor demand: -1 ... +2.5 g
    const qRot = sy * 11 * D2R, qFly = (G * dnz) / Vs;                             // rotation: 3 deg/s at about a quarter of the travel
    let qStick = qRot + (qFly - qRot) * this.blend;                                // blended over 5 s after lift-off, continuous in the stick
    if (this.derot) qStick = sy > 0.02 ? sy * 8 * D2R : -1.6 * D2R + sy * 6 * D2R;
    let qCmd;
    if (flyAp) {   // autopilot: flies a flight path (its rate is fed forward so it tracks without lag)
      const was = this.gamRef; this.gamRef = approach(clamp(this.gamRef, gam - 4 * D2R, gam + 4 * D2R), inp.ap.gamma, (inp.ap.gRate ?? 1.4) * D2R, dt);
      const ff = clamp((this.gamRef - was) / Math.max(dt, 1e-4), -0.03, 0.03); qCmd = (0.8 * (this.gamRef - gam) + 0.6 * ff) * Math.cos(phi);
    } else if (onGround || free) { this.gamRef = X; qCmd = qStick; }                // rate only: nothing to hold yet
    else { this.gamRef = clamp(this.gamRef + qStick * dt, X - 5 * D2R, X + 5 * D2R); qCmd = (0.9 * (this.gamRef - X) + qStick) * Math.cos(phi); }
    if (!onGround) qCmd += (G / Vs) * Math.sin(phc) * Math.tan(phc);
    // protections: pitch attitude, angle of attack (alpha prot / alpha max), overspeed; while one acts the reference
    // follows the aircraft so nothing winds up
    let prot = false;
    const lim = (v) => { if (v < qCmd) { qCmd = v; prot = true; } }, limLo = (v) => { if (v > qCmd) { qCmd = v; prot = true; } };
    if (onGround && theta > 6 * D2R) lim((10.2 * D2R - theta) * 1.2);              // tail strike protection
    const thMax = (ias * KT < 160 && this.flaps < 3.5 ? 25 : this.flaps >= 3.5 ? 20 : 30) * D2R;   // pitch limit, less at low speed
    if (law === 'normal' && theta > thMax - 6 * D2R) lim((thMax - theta) * 0.8);
    if (law === 'normal' && theta < -9 * D2R) limLo((-15 * D2R - theta) * 0.8);
    const f0 = Math.min(4, Math.floor(this.flaps)), f1 = Math.min(4, f0 + 1), aStall = (CONF[f0].amax + (CONF[f1].amax - CONF[f0].amax) * (this.flaps - f0)) * D2R, aProt = aStall - 3 * D2R, aMax = aStall - 1 * D2R;
    if (!onGround && law === 'normal') {   // alpha protection: the stick then asks for an angle of attack, from alpha prot (neutral) to alpha max (full back)
      const aT = aProt + (aMax - aProt) * clamp(sy / 0.5, 0, 1), aDot = q - (G / Vs) * (this.nz - Math.cos(gam) * Math.cos(phi));
      if (alpha > aProt - 3 * D2R) { const v = (aT - alpha) * 0.9 - (aDot - q); if (v < qCmd) { qCmd = v; prot = alpha > aProt - 0.5 * D2R || prot; } }
    }
    this.aProt = aProt / D2R; this.aMaxD = aMax / D2R;
    if (ias * KT > 356) limLo((ias * KT - 356) * 0.002);
    if (prot) this.gamRef = X;
    const eq = qCmd - q;
    this.iq = clamp(this.iq + eq * dt * this.fbw, -0.6, 0.6);
    const deLaw = -(2.6 * eq + 2.2 * this.iq);
    // auto-trim: the stabiliser slowly takes over what the integrator holds (flight mode only)
    if (this.blend > 0.99 && !onGround && !direct) {
      const d = clamp(this.iq * 0.3 * dt, -0.004 * dt, 0.004 * dt), ihN = clamp(this.ih - (1.6 * 2.2 * d) / 2.4, -11 * D2R, 4 * D2R);
      this.iq -= ((this.ih - ihN) * 2.4) / (1.6 * 2.2); this.ih = ihN;
    }
    if (onGround && this.fbw < 0.01) { this.ih = approach(this.ih, 0.5 * D2R, 0.5 * D2R, dt); this.iq = 0; }   // take-off trim: the aircraft stays on its wheels until you rotate
    const soft = direct ? Math.min(1, (140 / Math.max(60, ias * KT)) ** 2) : 1;   // direct law: less surface the faster you go
    this.de = law === 'mech' ? approach(this.de, 0, 1, dt) : clamp(deDirect * soft * (1 - this.fbw) + deLaw * this.fbw, -30 * D2R, 17 * D2R);
    // ---- roll: rate demand, bank hold, 33 / 67 degree limits
    let pCmd = sx * 15 * D2R;
    if (inp.ap && inp.ap.bank != null && this.mode === 'flight') { this.phiRef = approach(this.phiRef, clamp(inp.ap.bank, -30 * D2R, 30 * D2R), 4 * D2R, dt); pCmd = clamp((this.phiRef - phi) * 1.0, -5 * D2R, 5 * D2R); }
    else if (Math.abs(sx) < 0.04) { if (Math.abs(this.phiRef) > 33 * D2R) this.phiRef = Math.sign(this.phiRef) * 33 * D2R; pCmd = clamp((this.phiRef - phi) * 1.0, -7 * D2R, 7 * D2R); }
    else this.phiRef = phi;
    if (Math.abs(phi) > 33 * D2R && Math.abs(sx) >= 0.04) pCmd -= Math.sign(phi) * (Math.abs(phi) - 33 * D2R) * 0.25;   // spiral stability past 33
    if (phi > 67 * D2R) pCmd = Math.min(pCmd, 0); if (phi < -67 * D2R) pCmd = Math.max(pCmd, 0);
    const ep = pCmd - p; this.ip = clamp(this.ip + ep * dt * this.blend, -0.3, 0.3);
    const daLaw = 2.2 * ep + 1.0 * this.ip, daDirect = sx * 25 * D2R;
    const rb = law === 'normal' ? this.blend : 0; this.da = law === 'mech' ? 0 : clamp(daDirect * (law === 'normal' ? 1 : 0.6 * Math.min(1, 180 / Math.max(60, ias * KT))) * (1 - rb) + daLaw * rb, -25 * D2R, 25 * D2R);   // roll is direct in every law but normal
    // ---- yaw: pedals, plus turn coordination and yaw damping in flight
    const rTurn = (G * Math.sin(clamp(phi, -67 * D2R, 67 * D2R))) / Vs;
    const drAuto = (2.0 * beta - 1.6 * (r - rTurn)) * this.blend * (this.yawDamper === false ? 0 : 1);
    const vmax = ias * KT < 160 ? 30 : Math.max(4, 30 - (ias * KT - 160) * 0.13);   // rudder travel limit falls with speed
    this.dr = clamp((inp.pedal * vmax + (this.rudTrim || 0) * 0.6) * D2R + drAuto, -vmax * D2R, vmax * D2R);
  }

  // ------------------------------------------------------------------ outputs
  // the reference point (nose-wheel contact) in E, N, height, and the attitude in degrees
  pose() {
    const rp = rot(this.q, REF), e = toEuler(this.q);
    return { e: this.pos[1] + rp[1], n: this.pos[0] + rp[0], h: -(this.pos[2] + rp[2]) + 0.3, hdg: ((e.psi / D2R) + 360) % 360, pitch: e.theta / D2R, roll: e.phi / D2R };
  }
  // main-gear centre on the ground (E, N), for the taxi logic and the push-back
  mainGear() { const r = rot(this.q, [-1.6, 0, 3.6]); return [this.pos[1] + r[1], this.pos[0] + r[0]]; }
  setGroundPose(mainE, mainN, hdg, u = 0) {   // the tug moves the aircraft: put it there, rolling at u (m/s, + forward)
    const E = toEuler(this.q); this.q = fromEuler(hdg * D2R, E.theta, E.phi);
    const r = rot(this.q, [-1.6, 0, 3.6]); this.pos[0] = mainN - r[0]; this.pos[1] = mainE - r[1];
    const h = hdg * D2R; this.vel[0] = Math.cos(h) * u; this.vel[1] = Math.sin(h) * u; this.w[2] = 0;
  }
  info() {
    const A = this.air(), e = toEuler(this.q), gsv = Math.hypot(this.vel[0], this.vel[1]);
    const hdgR = e.psi, along = this.vel[0] * Math.cos(hdgR) + this.vel[1] * Math.sin(hdgR);
    return { ias: A.ias * KT, tas: A.V * KT, gs: gsv * KT, u: along, alt: (-this.pos[2] - 3.25) * FT, vel: this.vel, vs: -this.vel[2] * FT * 60, alpha: A.alpha / D2R, beta: A.beta / D2R,
      pitch: e.theta / D2R, roll: e.phi / D2R, hdg: ((e.psi / D2R) + 360) % 360, track: ((Math.atan2(this.vel[1], this.vel[0]) / D2R) + 360) % 360, nz: this.nz,
      onGround: this.wow.some(Boolean), mode: this.mode, flaps: this.flaps, gear: this.gear, spoil: this.spoil, stall: this.stall, buffet: this.buffet, ih: this.ih / D2R };
  }
}
