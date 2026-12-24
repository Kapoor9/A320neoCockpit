// The drops on the glass, each one a body of its own (no pattern that moves as a whole).
//  - Pinned: a drop that lands sticks. Its edge grips the glass (contact-angle hysteresis) with 2 r sigma H, H a little
//    different for each, and it does not move at all until its weight plus the wind's push beat that grip. So in a parked
//    aircraft nearly everything sits perfectly still; now and then one that has grown by merging lets go and runs down,
//    swallowing what it meets and leaving a track of small beads.
//  - Blown: the push of the air grows with speed squared. From ~50 kt drops let go upwind of their weight and run back,
//    in stumbles, not smoothly.
//  - Drawn out: air at speed tears a drop flat (its size is held by surface tension: r ~ sigma / (rho v^2)), so a fat drop
//    cannot exist at 100 kt. It thins to a fraction of a millimetre and its water goes into length: fine lines, not beads.
// Pane coordinates in metres. One draw call per pane; the work per drop is a few additions, on the CPU.
import * as THREE from 'three';

const SIG = 0.072, RHO = 1.22, H0 = 0.66, CELL = 0.010;
export class Drops {
  // box: [x0, y0, x1, y1]; g: gravity along the pane; w: the wind's direction on it; spread: how it fans out sideways (1/m, from x = 0);
  // share: air speed close to the glass / true; rake: how squarely the pane meets the rain; n: most drops at once
  constructor({ box, g, w, spread = 0, share, rake, n = 900 }) {
    Object.assign(this, { box, g, w, spread, share, rake, n }); this.area = (box[2] - box[0]) * (box[3] - box[1]);
    for (const k of ['x', 'y', 'tx', 'ty', 'vx', 'vy', 'r', 'wd', 'life', 'grip', 'sd', 'trail', 'age', 'bend']) this[k] = new Float32Array(n);
    this.on = new Uint8Array(n); this.move = new Uint8Array(n); this.free = Array.from({ length: n }, (_, i) => n - 1 - i); this.gone = []; this.acc = 0; this.t = 0; this.wetFor = 0;
    this.nx = Math.ceil((box[2] - box[0]) / CELL) + 2; this.ny = Math.ceil((box[3] - box[1]) / CELL) + 2; this.head = new Int32Array(this.nx * this.ny); this.next = new Int32Array(n);
    this.A = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4); this.B = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4); this.A.setUsage(THREE.DynamicDrawUsage); this.B.setUsage(THREE.DynamicDrawUsage);
    const q = new THREE.InstancedBufferGeometry(); q.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3)); q.setIndex([0, 1, 2, 0, 2, 3]); q.setAttribute('iA', this.A); q.setAttribute('iB', this.B); q.instanceCount = 0; this.geo = q;
    // for the thin sheet of water behind them (wipers.js)
    this.flow = new THREE.Vector2(w[0], w[1]).normalize(); this.fast = { value: 0 }; this.hit = { value: 1 }; this.clock = { value: 0 }; this.run = { value: 0 };
  }
  cell(x, y) { const i = Math.floor((x - this.box[0]) / CELL) + 1, j = Math.floor((y - this.box[1]) / CELL) + 1; return i < 0 || j < 0 || i >= this.nx || j >= this.ny ? -1 : j * this.nx + i; }
  kill(i) { if (!this.on[i]) return; this.on[i] = 0; this.gone.push(i); }   // (its place is given away next step: this step's lists still point at it)
  // a stuck drop within reach of (x, y)
  near(x, y, r, not) {
    const c = this.cell(x, y); if (c < 0) return -1; const nx = this.nx, N = this.head.length;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const k = c + dj * nx + di; if (k < 0 || k >= N) continue;
      for (let i = this.head[k]; i >= 0; i = this.next[i]) { if (i === not || !this.on[i] || this.move[i]) continue; const dx = this.x[i] - x, dy = this.y[i] - y, R = (this.r[i] + r) * 0.92; if (dx * dx + dy * dy < R * R) return i; } }
    return -1;
  }
  add(x, y, r, life) {
    const m = this.near(x, y, r, -1); if (m >= 0) { this.r[m] = Math.min(0.0042, Math.cbrt(this.r[m] ** 3 + r ** 3)); this.life[m] = Math.max(this.life[m], life); return; }   // it lands on another: one bigger drop
    const i = this.free.pop(); if (i === undefined) return;
    this.on[i] = 1; this.move[i] = 0; this.x[i] = this.tx[i] = x; this.y[i] = this.ty[i] = y; this.vx[i] = this.vy[i] = 0; this.r[i] = r; this.wd[i] = r * 0.4; this.life[i] = life; this.grip[i] = H0 * (0.7 + 0.6 * Math.random()); this.sd[i] = Math.random(); this.trail[i] = 0.01; this.age[i] = 0; this.bend[i] = 0;
    const c = this.cell(x, y); if (c >= 0) { this.next[i] = this.head[c]; this.head[c] = i; }
  }
  step(dt, V, rain, blade) {
    this.wetFor += dt; const S = V * this.share, q = 0.5 * RHO * S * S, b = this.box, R = Math.random; this.t += dt;
    const fast = Math.min(1, Math.max(0, (S - 10) / 17)); this.fast.value = fast; this.hit.value = 1 + this.rake * Math.min(3, V / 22); this.clock.value = (this.clock.value + dt * this.hit.value) % 20000; this.run.value = (this.run.value + dt * fast * 0.30) % 1000;
    // which cell each stuck drop is in
    while (this.gone.length) this.free.push(this.gone.pop());
    this.head.fill(-1); for (let i = 0; i < this.n; i++) if (this.on[i] && !this.move[i]) { const c = this.cell(this.x[i], this.y[i]); if (c >= 0) { this.next[i] = this.head[c]; this.head[c] = i; } }
    // rain: you fly into it, so a raked pane meets more drops a second
    const pour = Math.min(1, Math.max(0, (rain - 1) / 1.6)), big = 0.72 + 0.28 * Math.min(rain, 1) + 0.45 * pour;   // harder rain: more drops, and bigger
    this.acc += dt * Math.min(3.2, rain * rain) * 130 * (this.area / 0.5) * (1 + 0.6 * this.rake * Math.min(1.5, V / 35)); let k = Math.min(90, Math.floor(this.acc)); this.acc -= Math.floor(this.acc);
    while (k-- > 0) { const u = R(); this.add(b[0] + R() * (b[2] - b[0]), b[1] + R() * (b[3] - b[1]), (0.0007 + 0.0016 * u * u * u + 0.0003 * R()) * big, (5 + 9 * R()) * (1 - 0.45 * pour)); }
    const wide = Math.max(0.00030, 5.5 * SIG / (RHO * Math.max(S * S, 1)));   // the widest half-width the air leaves standing
    for (let i = 0; i < this.n; i++) {
      if (!this.on[i]) continue; let r = this.r[i]; this.age[i] += dt;
      const W = 1000 * 9.81 * 2.0944 * r * r * r, D = q * 0.55 * r * r; let wx = this.w[0] + this.spread * this.x[i], wy = this.w[1];
      const fx = this.g[0] * W + wx * D, fy = this.g[1] * W + wy * D, F = Math.hypot(fx, fy), grip = 2 * r * SIG * this.grip[i] * (this.slick ? 0.3 : 1);
      if (!this.move[i]) {
        if (F > grip) { this.move[i] = 1; this.bend[i] = 0; }
        else if ((this.life[i] -= dt) <= 0) { this.kill(i); continue; }
      }
      if (this.move[i]) {
        const over = F - grip * 0.55;   // once it slides it holds on less
        if (over <= 0) { this.move[i] = 0; this.vx[i] = this.vy[i] = 0; this.life[i] = 4 + 5 * R(); }
        else {
          const stumble = 0.62 + 0.38 * Math.sin(this.t * (7 + 9 * this.sd[i]) + this.sd[i] * 40) + 0.25 * Math.sin(this.t * (19 + 13 * this.sd[i])), sp = Math.min(3.4, over / (0.62 * r)) * Math.max(0.12, stumble), kk = 1 - Math.exp(-dt / 0.10);
          // small faults in the glass turn a slow drop a little, now this way, now that; a fast one goes straight
          const turn = this.bend[i] * (1 - 0.92 * fast), ux = fx / F, uy = fy / F; this.vx[i] += ((ux - uy * turn) * sp - this.vx[i]) * kk; this.vy[i] += ((uy + ux * turn) * sp - this.vy[i]) * kk;
          const dx = this.vx[i] * dt, dy = this.vy[i] * dt, ds = Math.hypot(dx, dy); this.x[i] += dx; this.y[i] += dy; const x = this.x[i], y = this.y[i];
          // it swallows the drops in its way
          for (let g = 0; g < 3; g++) { const m = this.near(x, y, Math.max(this.wd[i], 0.0006), i); if (m < 0) break; r = this.r[i] = Math.min(0.0042, Math.cbrt(r ** 3 + this.r[m] ** 3)); this.kill(m); }
          // and leaves some of itself behind: beads on its track while it is slow
          this.trail[i] -= ds; if (this.trail[i] < 0) { this.trail[i] = 0.007 + 0.018 * R(); this.bend[i] = (R() - 0.5) * 0.45;
            if (fast < 0.5 && r > 0.0013) { const s = r * (0.17 + 0.16 * R()); this.add(this.tx[i] + (R() - 0.5) * r * 0.5, this.ty[i], s, 2 + 4 * R()); r = this.r[i] = Math.cbrt(Math.max(1e-11, r ** 3 - 2 * s ** 3)); } }
          if (this.tx[i] < b[0] - 0.01 && x < b[0] || this.tx[i] > b[2] + 0.01 && x > b[2] || this.ty[i] < b[1] - 0.01 && y < b[1] || this.ty[i] > b[3] + 0.01 && y > b[3]) { this.kill(i); continue; }
        }
      }
      // the tail follows the head: nothing at rest, a long thin line at speed
      const lag = (0.05 + 0.07 * this.sd[i]) * (1 + 0.9 * fast), kt = 1 - Math.exp(-dt / lag); this.tx[i] += (this.x[i] - this.tx[i]) * kt; this.ty[i] += (this.y[i] - this.ty[i]) * kt;
      const len = Math.hypot(this.x[i] - this.tx[i], this.y[i] - this.ty[i]), vol = Math.sqrt((r * r * r) / (r * r + 0.35 * r * len)) * Math.sqrt(r), goal = Math.min(vol, wide * (0.7 + 0.6 * this.sd[i])) * (this.move[i] ? 1 : Math.min(1, this.life[i] / 0.7));   // its water goes into length
      this.wd[i] += (goal - this.wd[i]) * (1 - Math.exp(-dt / (this.age[i] < 0.1 ? 0.03 : 0.09)));
      if (blade && this.swept(i, blade)) this.kill(i);
    }
    this.pack();
  }
  swept(i, B) {   // B: pivot x, y, inner and outer radius, the two angles the rubber has just moved between
    for (let e = 0; e < 2; e++) { const dx = (e ? this.tx[i] : this.x[i]) - B[0], dy = (e ? this.ty[i] : this.y[i]) - B[1], rr = Math.hypot(dx, dy); if (rr < B[2] || rr > B[3]) continue; const a = Math.atan2(dy, dx), pad = 0.003 / rr; if (a > B[4] - pad && a < B[5] + pad) return true; }
    return false;
  }
  pack() {
    const a = this.A.array, c = this.B.array; let k = 0;
    for (let i = 0; i < this.n; i++) if (this.on[i]) { const o = k * 4; a[o] = this.x[i]; a[o + 1] = this.y[i]; a[o + 2] = this.tx[i]; a[o + 3] = this.ty[i]; c[o] = this.wd[i]; c[o + 1] = this.sd[i]; c[o + 2] = c[o + 3] = 0; k++; }
    this.geo.instanceCount = k; for (const t of [this.A, this.B]) { t.clearUpdateRanges(); t.addUpdateRange(0, Math.max(4, k * 4)); t.needsUpdate = true; }
  }
  // a pane you were not looking at: let it fill up as if you had been
  warm(V, rain) { for (let i = 0; i < 90; i++) this.step(0.1, V, rain); }
}

// a pane's surface: O + U p + W q + N (quadratic in p, q), for the gently curved side windows
export function flatPane(O, U, W) { return { mO: { value: O }, mU: { value: U }, mW: { value: W }, mN: { value: new THREE.Vector3() }, k0: { value: new THREE.Vector3() }, k1: { value: new THREE.Vector3() } }; }
export function curvedPane(P, N) {   // P: [p, q, height][]: least squares, twice more without the points that are not on the surface (edges, returns)
  let k = null; for (let pass = 0; pass < 8; pass++) k = fit(P, k); const e = P.map((a) => Math.abs(at(k, a) - a[2])).sort((a, b) => a - b);
  return { u: { mO: { value: new THREE.Vector3() }, mU: { value: new THREE.Vector3(0, 0, 1) }, mW: { value: new THREE.Vector3(0, 1, 0) }, mN: { value: N }, k0: { value: new THREE.Vector3(k[0], k[1], k[2]) }, k1: { value: new THREE.Vector3(k[3], k[4], k[5]) } }, err: [e[e.length >> 1], e[Math.floor(e.length * 0.9)]] };
}
const at = (k, [p, q]) => k[0] + k[1] * p + k[2] * q + k[3] * p * p + k[4] * p * q + k[5] * q * q;
function fit(P, was) {
  const M = Array.from({ length: 6 }, () => new Float64Array(7)); for (const [p, q, h] of P) { const f = [1, p, q, p * p, p * q, q * q], w = was ? 1 / (0.002 + Math.abs(at(was, [p, q]) - h)) : 1; for (let i = 0; i < 6; i++) { for (let j = 0; j < 6; j++) M[i][j] += w * f[i] * f[j]; M[i][6] += w * f[i] * h; } }
  for (let i = 0; i < 6; i++) { let m = i; for (let j = i + 1; j < 6; j++) if (Math.abs(M[j][i]) > Math.abs(M[m][i])) m = j; [M[i], M[m]] = [M[m], M[i]]; for (let j = 0; j < 6; j++) if (j !== i) { const f = M[j][i] / M[i][i]; for (let k = i; k < 7; k++) M[j][k] -= f * M[i][k]; } }
  return M.map((r, i) => r[6] / r[i]);
}
export const DROP_VS = /* glsl */`attribute vec4 iA, iB; uniform vec3 mO, mU, mW, mN, k0, k1; varying vec2 vQ; varying vec3 vPos; varying vec4 vA; varying vec2 vB;
void main(){
  vec2 d = iA.xy - iA.zw; float L = length(d); vec2 f = L > 1e-5 ? d / L : vec2(0.0, 1.0); float h = iB.x * 1.4 + 0.0016;
  vec2 c = mix(iA.zw - f * h, iA.xy + f * h, position.y) + vec2(f.y, -f.x) * position.x * h; vQ = c; vA = iA; vB = iB.xy;
  vec3 p = mO + mU * c.x + mW * c.y + mN * (k0.x + k0.y * c.x + k0.z * c.y + k1.x * c.x * c.x + k1.y * c.x * c.y + k1.z * c.y * c.y);
  vPos = (modelMatrix * vec4(p, 1.0)).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;
export const DROP_FS = /* glsl */`varying vec4 vA; varying vec2 vB; uniform vec3 edge[4];
void main(){
  vec2 gx = dFdx(vQ), gy = dFdy(vQ); float det = gx.x * gy.y - gx.y * gy.x, px = sqrt(max(abs(det), 1e-12));
  if (!visible(vPos)) discard; for (int i = 0; i < 4; i++) if (dot(edge[i], vec3(vQ, 1.0)) < 0.0) discard;
  vec2 ax = vA.xy - vA.zw; float L = length(ax), w = vB.x, back = L > 1e-5 ? clamp(dot(vA.xy - vQ, ax) / (L * L), 0.0, 1.0) : 0.0, line = smoothstep(1.5, 8.0, L / max(w, 1e-5));   // 0 a bead .. 1 a drawn-out line
  vec2 d = vQ - (vA.xy - ax * back); float s = vB.y * 6.283, an = atan(d.y, d.x);
  float R = w * mix(1.0, mix(0.55, 0.30, line), back);
  R *= mix(1.0 + 0.10 * sin(an * 2.0 + s) + 0.06 * sin(an * 3.0 + s * 5.0), 1.0 + 0.22 * sin(back * L * 310.0 + s * 9.0) + 0.14 * sin(back * L * 730.0 + s * 4.0), line);   // never a perfect circle, never an even line
  float q = length(d) / max(R, 1e-6), e = px / max(R, 1e-6), m = (1.0 - smoothstep(1.0 - min(e, 1.0), 1.0 + e, q)) * min(1.0, R / (px * 0.8)) * (1.0 - 0.75 * line * back * back); if (m < 0.004) discard;
  vec2 sl = d / max(R, px * 0.8); float len = min(length(sl), 1.0);
  mat2 inv = mat2(gy.y, -gx.y, -gy.x, gx.x) / (abs(det) < 1e-12 ? 1e-12 : det) * px; vec2 dS = inv * sl, uv = gl_FragCoord.xy / gRes, asp = vec2(gRes.y / gRes.x, 1.0);
  vec3 cd = gSceneOn > 0.5 ? textureLod(gScene, clamp(uv - dS * (0.10 + 0.20 * len * len) * mix(1.0, 0.7, line) * asp, 0.002, 0.998), 1.0).rgb : mix(gSky * 0.9 + gHz * 0.3, gHz * 0.3, smoothstep(-0.7, 0.7, dS.y));   // the lens turns the view over, bending more towards its rim
  cd *= 1.0 - mix(0.72, 0.0, line) * smoothstep(0.62, 1.0, len);   // light leaving through the rim never reaches the eye: the dark edge
  cd += (gSky * 0.5 + gHz * 0.5) * (1.0 - 0.96 * gNight) * mix(0.55, 0.22, line) * (1.0 - smoothstep(0.0, 0.30, length(dS - vec2(-0.22, 0.48))));   // the sky's small highlight
  // a drawn-out line is a sliver of water with the light running along it: brighter than what is behind, and mostly see-through
  cd += line * (1.0 - smoothstep(0.0, 0.7, len)) * (cd * 0.55 + (gSky + gHz) * 0.10 * (1.0 - 0.97 * gNight)); m *= mix(1.0, 0.68, line);
  gl_FragColor = vec4(cd * m, m);
}`;
