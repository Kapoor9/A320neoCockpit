// The car's police siren: the tones picked from the siren page (1 Wail, 4 Yelp with Rumbler). Each is computed once as a
// loop, then played through a 100 W horn speaker with the echo of the buildings round you.
const SR = 44100, lerp = (a, b, k) => a + (b - a) * k;
const SW = {
  wail: { T: 5.2, f: (t) => { const up = 2.0; return t < up ? 680 + 900 * (1 - Math.exp(-2.6 * t / up)) / (1 - Math.exp(-2.6)) : 680 + 900 * (Math.exp(-2.2 * (t - up) / 3.2) - Math.exp(-2.2)) / (1 - Math.exp(-2.2)); } },
  rumb: { T: 2.56, f: (t) => { const p = (t % 0.32) / 0.32; return p < 0.55 ? lerp(690, 1560, 1 - Math.pow(1 - p / 0.55, 1.8)) : lerp(1560, 690, 1 - Math.pow(1 - (p - 0.55) / 0.45, 1.8)); } },
};
function wave(kind) {
  const rum = kind === 'rumb', S = SW[kind], n = Math.round(S.T * SR), d = new Float32Array(n); let tot = 0; for (let i = 0; i < n; i++) tot += S.f(i / SR) / SR;
  const q = rum ? 4 : 1, fit = Math.round(tot / q) * q / tot; let ph = 0;   // whole turns in each repeat, so it loops without a click
  for (let i = 0; i < n; i++) { const f = S.f(i / SR) * fit; ph += f / SR; const w = 6.28318530718 * ph; let v = 0; for (let k = 1; k * f < 9500; k++) v += Math.sin(w * k) / k * (k % 2 ? 1 : 0.45); v = Math.tanh(v * 1.5); d[i] = rum ? v * 0.42 + Math.tanh((Math.sin(w / 4) + 0.35 * Math.sin(w / 2)) * 1.6) * 0.75 : v * 0.8; }
  return d;
}
const BUF = {};
export class Siren {
  constructor(audio) {
    const c = (this.c = audio.ctx), F = (t, f, q = 0.7, g) => { const n = c.createBiquadFilter(); n.type = t; n.frequency.value = f; n.Q.value = q; if (g !== undefined) n.gain.value = g; return n; }, G = (v) => { const n = c.createGain(); n.gain.value = v; return n; };
    const comp = c.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4; this.out = G(0); this.wall = F('lowpass', 16000, 0.5); this.wall.connect(comp).connect(this.out).connect(audio.talk || c.destination);
    const a = F('highpass', 480, 0.8), b = F('peaking', 1250, 1.1, 6), d = F('peaking', 2700, 1.6, 6), e = F('lowpass', 5600), dry = G(0.8); a.connect(b).connect(d).connect(e).connect(dry).connect(this.wall); this.horn = a;
    for (const [t, g, f] of [[0.085, 0.20, 2600], [0.19, 0.15, 1900], [0.34, 0.10, 1400], [0.55, 0.06, 1000]]) { const l = c.createDelay(1); l.delayTime.value = t; e.connect(l).connect(F('lowpass', f)).connect(G(g)).connect(this.wall); }
    this.sub = F('lowpass', 420, 0.8); this.sub.connect(G(1.1)).connect(this.wall); this.kind = null;
  }
  set(kind, vol, inside, rate) {   // kind: 'wail', 'rumb' or null; rate: the pitch as you hear it (it drops as the car goes away from you)
    const t = this.c.currentTime;
    if (kind !== this.kind) { this.kind = kind; if (this.v) { const { s, g } = this.v; g.gain.setTargetAtTime(0, t, 0.03); s.stop(t + 0.3); this.v = null; }
      if (kind) { if (!BUF[kind]) { const d = wave(kind), b = this.c.createBuffer(1, d.length, SR); b.copyToChannel(d, 0); BUF[kind] = b; } const s = this.c.createBufferSource(), g = this.c.createGain(); s.buffer = BUF[kind]; s.loop = true; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(1, t + 0.03); s.connect(g); g.connect(this.horn); if (kind === 'rumb') g.connect(this.sub); s.start(); this.v = { s, g }; } }
    this.out.gain.setTargetAtTime(vol, t, 0.08); this.wall.frequency.setTargetAtTime(inside ? 1300 : 16000, t, 0.08); this.v?.s.playbackRate.setTargetAtTime(rate, t, 0.08);
  }
}
