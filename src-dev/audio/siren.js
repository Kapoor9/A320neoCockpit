// The car's police siren: the tones picked from the siren page (1 Wail, 7 Heavy Yelp with Rumbler). Each is computed once as a
// loop, then played through a 100 W horn speaker with the echo of the buildings round you.
const SR = 44100;
const SW = {
  wail: { T: 5.2, f: (t) => { const up = 2.0; return t < up ? 680 + 900 * (1 - Math.exp(-2.6 * t / up)) / (1 - Math.exp(-2.6)) : 680 + 900 * (Math.exp(-2.2 * (t - up) / 3.2) - Math.exp(-2.2)) / (1 - Math.exp(-2.2)); } },
};
function wave(kind) {
  const S = SW[kind], n = Math.round(S.T * SR), d = new Float32Array(n); let tot = 0; for (let i = 0; i < n; i++) tot += S.f(i / SR) / SR;
  const fit = Math.round(tot) / tot; let ph = 0;   // whole turns in each repeat, so it loops without a click
  for (let i = 0; i < n; i++) { const f = S.f(i / SR) * fit; ph += f / SR; const w = 6.28318530718 * ph; let v = 0; for (let k = 1; k * f < 9500; k++) v += Math.sin(w * k) / k * (k % 2 ? 1 : 0.45); d[i] = Math.tanh(v * 1.5) * 0.8; }
  return d;
}
// 7: the yelp of a 100 W Federal Signal unit (725-1600 Hz, 180 a minute) and, under it, its Rumbler: the same tone at a
// quarter of the pitch (182-400 Hz) from two woofers, beating in bursts twelve times a second
function heavy() {
  const T = 2, n = T * SR, d = new Float32Array(n), low = new Float32Array(n), per = 1 / 3; let f = 725, tot = 0; const F = new Float32Array(n);
  for (let pass = 0; pass < 2; pass++) for (let i = 0; i < n; i++) { const p = ((i / SR) % per) / per, tgt = p < 0.6 ? 1790 : 560; f += (tgt - f) * (1 - Math.exp(-1 / SR / (p < 0.6 ? 0.088 : 0.062))); F[i] = f; }   // the sweep charges and drains like the real circuit
  let lo = 1e9, hi = 0; for (const x of F) { lo = Math.min(lo, x); hi = Math.max(hi, x); } for (let i = 0; i < n; i++) { F[i] = 725 + (F[i] - lo) / (hi - lo) * 875; tot += F[i] / SR; }
  const fit = Math.round(tot / 8) * 8 / tot; let ph = 0;
  for (let i = 0; i < n; i++) { const t = i / SR, g = F[i] * fit; ph += g / SR; const w = 6.28318530718 * ph; let v = 0; for (let k = 1; k * g < 9000; k++) v += Math.sin(w * k) / Math.pow(k, 1.55) * (k % 2 ? 1 : 0.35); d[i] = Math.tanh(v * 1.15) * 0.62;
    const q = w / 4, b = Math.pow(0.5 + 0.5 * Math.cos(6.28318530718 * (t * 12 - 0.12)), 1.4), a2 = 0.5 + 0.5 * Math.cos(6.28318530718 * t * 20), s = Math.sin(q) + 0.42 * Math.sin(3 * q + 0.4) + 0.2 * Math.sin(5 * q) + 0.55 * Math.sin(q / 2 + 0.7); low[i] = Math.tanh(s * (1.1 + 1.9 * b)) * (0.22 + 0.78 * b) * (0.82 + 0.18 * a2); }
  return [d, low];
}
const BUF = {};
export class Siren {
  constructor(audio) {
    const c = (this.c = audio.ctx), F = (t, f, q = 0.7, g) => { const n = c.createBiquadFilter(); n.type = t; n.frequency.value = f; n.Q.value = q; if (g !== undefined) n.gain.value = g; return n; }, G = (v) => { const n = c.createGain(); n.gain.value = v; return n; };
    const comp = c.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4; this.out = G(0); this.wall = F('lowpass', 16000, 0.5); this.wall.connect(comp).connect(this.out).connect(audio.talk || c.destination);
    const a = F('highpass', 480, 0.8), b = F('peaking', 1250, 1.1, 6), d = F('peaking', 2700, 1.6, 6), e = F('lowpass', 5600), dry = G(0.8); a.connect(b).connect(d).connect(e).connect(dry).connect(this.wall); this.horn = a;
    for (const [t, g, f] of [[0.085, 0.20, 2600], [0.19, 0.15, 1900], [0.34, 0.10, 1400], [0.55, 0.06, 1000]]) { const l = c.createDelay(1); l.delayTime.value = t; e.connect(l).connect(F('lowpass', f)).connect(G(g)).connect(this.wall); }
    this.low = F('lowpass', 1100, 0.6); this.low.connect(F('peaking', 230, 0.9, 5)).connect(F('highpass', 62, 0.8)).connect(G(2.3)).connect(this.wall);   // the two woofers under the bumper
    const ir = c.createBuffer(2, c.sampleRate * 1.6, c.sampleRate); for (let k = 0; k < 2; k++) { const q = ir.getChannelData(k); let z = 0; for (let i = 0; i < q.length; i++) { const t = i / c.sampleRate; z += (Math.random() * 2 - 1 - z) * (0.10 + 0.45 * Math.exp(-t * 5)); q[i] = t < 0.02 ? 0 : z * Math.exp(-t * 4.2); } } this.street = c.createConvolver(); this.street.buffer = ir; this.street.connect(G(0.55)).connect(this.wall); this.kind = null;
  }
  set(kind, vol, inside, rate) {   // kind: 'wail', 'rumb' or null; rate: the pitch as you hear it (it drops as the car goes away from you)
    const t = this.c.currentTime;
    if (kind !== this.kind) { this.kind = kind; if (this.v) { const { s, g } = this.v; g.gain.setTargetAtTime(0, t, 0.03); s.stop(t + 0.3); this.v = null; }
      if (kind) { if (!BUF[kind]) { const d = kind === 'rumb' ? heavy() : [wave(kind)], b = this.c.createBuffer(d.length, d[0].length, SR); d.forEach((x, i) => b.copyToChannel(x, i)); BUF[kind] = b; } const s = this.c.createBufferSource(), g = this.c.createGain(); s.buffer = BUF[kind]; s.loop = true; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(1, t + 0.03); s.connect(g); if (kind === 'rumb') { const sp = this.c.createChannelSplitter(2), hi = this.c.createGain(); hi.gain.value = 0.62; g.connect(sp); sp.connect(hi, 0); hi.connect(this.horn); hi.connect(this.street); sp.connect(this.low, 1); sp.connect(this.street, 1); } else g.connect(this.horn); s.start(); this.v = { s, g }; } }
    this.out.gain.setTargetAtTime(vol, t, 0.08); this.wall.frequency.setTargetAtTime(inside ? 1300 : 16000, t, 0.08); this.v?.s.playbackRate.setTargetAtTime(rate, t, 0.08);
  }
}
