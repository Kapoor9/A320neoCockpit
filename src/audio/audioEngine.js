// A320neo cockpit audio engine
// - Ambience runs endlessly underneath everything (sample-accurate loop).
// - Every event sound is a clean layer on top; no second ambience is ever added.
// - Engine thrust: four steady recordings (idle, 45 % N1, CL, FLX/MCT) blended continuously by the engines' N1
//   (EngineBlend, below).

const SOUND_DIR = new URL('../../public/sounds/', import.meta.url).href;

// Engine sound: N1-driven blend of four steady recordings (MSFS / Wwise "blend track" style). The recordings are
// points on one continuous power spectrum, placed at the N1 the sim's engine (LEAP-1A model in sim/systems.js)
// actually runs at for them:
//   IDLE  19.6 % N1  (ground idle)
//   N45   45   % N1  (the "45 %" recording; its fan blade-pass tone, ~527 Hz, is what a LEAP-1A fan with 18 blades
//                     makes at 45 % N1: 0.45 x 3856 rpm / 60 x 18 = 521 Hz)
//   CL    80.6 % N1  (levers in the CL detent)
//   FLX   87   % N1  (FLX/MCT detent; TOGA, 93 %, carries on from it)
// Between two neighbours the pair is equal-power crossfaded across the whole gap, so there is never a switch, and
// only those two are heard; the others keep running silently in step (all four loops are the same length and
// started together, so their playback positions never drift apart and nothing restarts when weights change).
const ENG_POINTS = [['IDLE', 19.6], ['N45', 45], ['CL', 80.6], ['FLX', 87]];
const LOOP_FILE = { IDLE: 'eng_idle_loop', N45: 'eng_n45_loop', CL: 'eng_cl_loop', FLX: 'eng_flx_loop' };
const PITCH_EXP = 0.3, PITCH_MIN = 0.9, PITCH_MAX = 1.1;   // pitch = (N1 / the recording's N1)^0.3, held within +-10 %
const SEAM = 0.03;                                         // loop seam crossfade (s), baked in at load

const CLICK_TYPES = [
  'pushbutton', 'toggle', 'guard_open', 'guard_close', 'knob_detent', 'knob_pushpull',
  'selector', 'eng_master', 'thrust_detent', 'mcdu_key', 'sidestick_btn', 'lever_heavy', 'korry',
];

export class CockpitAudio {
  constructor() {
    this.ctx = null;
    this.buffers = new Map();
    this.ready = false;
    this.listeners = new Set();
  }

  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit(ev, data) { for (const fn of this.listeners) fn(ev, data); }

  // Must be called from a user gesture (tap/click) so browsers allow sound.
  async init(onProgress) {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    this.ctx = new AC({ latencyHint: 'interactive' });
    const c = this.ctx;
    this.out = c.createGain(); this.out.gain.value = 0.9;
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -10; comp.ratio.value = 3; comp.attack.value = 0.01; comp.release.value = 0.25;
    this.out.connect(comp).connect(c.destination);
    const bus = (v) => { const g = c.createGain(); g.gain.value = v; g.connect(this.out); return g; };
    // engines: the takeoff recording has idle ~10 dB under CL / FLX and sits low overall - lifted ~8 dB, with a gentle
    // compressor of their own so idle is clearly heard and the high-thrust modes stay clean (still ~6 dB louder)
    const engComp = c.createDynamicsCompressor();
    engComp.threshold.value = -14; engComp.ratio.value = 2; engComp.knee.value = 8; engComp.attack.value = 0.05; engComp.release.value = 0.4;
    engComp.connect(this.out);
    const engines = c.createGain(); engines.gain.value = 2.6; engines.connect(engComp);
    this.bus = {
      ambience: bus(0.55), engines, apu: bus(0.55),
      warnings: bus(0.75), chimes: bus(0.7), clicks: bus(0.6),
    };

    const names = [
      'ambience_loop', 'ac_air_loop', 'bat_power_up', 'ext_pwr_on', 'apu_start', 'apu_run_loop', 'apu_stop',
      'eng_start', 'eng_shutdown',
      ...Object.values(LOOP_FILE),
      'master_warning_loop', 'master_caution', 'fire_test_full',
      'ap_disconnect', 'ap_disconnect_cycle', 'chime_signs',
      ...CLICK_TYPES.flatMap((t) => [1, 2, 3].map((v) => `click_${t}_${v}`)),
    ];
    // The cockpit's own sounds first (air, batteries, ground power, clicks), then the big recordings. A file that fails
    // is retried; one missing file never stops the rest of the sound from working.
    const first = (n) => /^(ambience_loop|ac_air_loop|bat_power_up|ext_pwr_on|click_)/.test(n);
    let done = 0;
    const load = async (n) => {
      const ext = n.endsWith('_loop') ? 'wav' : 'mp3';   // loops are WAV so they join with no gap; everything else is MP3
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const res = await fetch(`${SOUND_DIR}${n}.${ext}`); if (!res.ok) throw new Error(`sound ${n}: ${res.status}`);
          this.buffers.set(n, await c.decodeAudioData(await res.arrayBuffer())); break;
        } catch (e) { if (attempt === 2) console.warn('audio', e); else await new Promise((r) => setTimeout(r, 800 * (attempt + 1))); }
      }
      done++; onProgress?.(done / names.length);
    };
    await Promise.all(names.filter(first).map(load));
    await Promise.all(names.filter((n) => !first(n)).map(load));

    // Level-match the end of the start sequence to the idle loop.
    this.startGain = this.buffers.has('eng_idle_loop') && this.buffers.has('eng_start') ? this._rms('eng_idle_loop') / this._rms('eng_start', -3) : 1;
    this.ready = true;
    this.thrust = new EngineBlend(this);
    this.emit('ready');
  }

  _rms(name, fromSec = 0) {
    const b = this.buffers.get(name); const d = b.getChannelData(0);
    const start = fromSec < 0 ? Math.max(0, d.length + fromSec * b.sampleRate) : fromSec * b.sampleRate;
    let s = 0, n = 0;
    for (let i = start | 0; i < d.length; i += 4) { s += d[i] * d[i]; n++; }
    return Math.sqrt(s / Math.max(1, n));
  }

  // Generic player: returns {src, gain}
  play(name, { bus = 'warnings', gain = 1, loop = false, offset = 0, duration, when = 0, rate = 1, fadeIn = 0 } = {}) {
    const c = this.ctx; const buf = this.buffers.get(name);
    if (!buf) return null;
    const src = c.createBufferSource(); src.buffer = buf; src.loop = loop; src.playbackRate.value = rate;
    const g = c.createGain();
    const t = when || c.currentTime;
    if (fadeIn > 0) { g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + fadeIn); }
    else g.gain.value = gain;
    src.connect(g).connect(this.bus[bus]);
    if (duration != null && !loop) src.start(t, offset, duration); else src.start(t, offset);
    return { src, gain: g };
  }

  fadeOut(voice, sec = 0.3) {
    if (!voice) return;
    const t = this.ctx.currentTime; const g = voice.gain.gain;
    g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(0, t + sec);
    try { voice.src.stop(t + sec + 0.05); } catch { /* already stopped */ }
  }

  // ---------------- Ambience (never stops)
  startAmbience() {
    if (this.amb) return;
    this.amb = this.play('ambience_loop', { bus: 'ambience', loop: true, fadeIn: 2 });
    // Very slow, small level drift so hours of listening never feel mechanical.
    const drift = () => {
      if (!this.amb) return;
      const g = this.amb.gain.gain; const t = this.ctx.currentTime;
      g.setTargetAtTime(0.88 + Math.random() * 0.24, t, 3);
      this._ambTimer = setTimeout(drift, 6000 + Math.random() * 6000);
    };
    setTimeout(drift, 3000);
  }
  stopAmbience() { clearTimeout(this._ambTimer); this.fadeOut(this.amb, 1.5); this.amb = null; }

  // ---------------- Clicks (each control type has its own sound)
  click(type) {
    const v = 1 + Math.floor(Math.random() * 3);
    this.play(`click_${type}_${v}`, { bus: 'clicks', rate: 0.97 + Math.random() * 0.06, gain: 0.9 + Math.random() * 0.1 });
  }

  // ---------------- Warnings & chimes
  masterWarning(on) {   // continuous repetitive chime (fire / master warning)
    if (on && !this.mw) this.mw = this.play('master_warning_loop', { bus: 'warnings', loop: true });
    if (!on && this.mw) { this.fadeOut(this.mw, 0.05); this.mw = null; }
  }
  masterCaution() { this.play('master_caution', { bus: 'chimes' }); }
  signsChime() { this.play('chime_signs', { bus: 'chimes' }); }
  // Instinctive disconnect (sidestick button): the owner's full recording, all six tones.
  // A second press stops it at once.
  apDisconnect() {
    if (this.apOnce) { this.fadeOut(this.apOnce, 0.03); this.apOnce = null; return; }
    const v = this.play('ap_disconnect', { bus: 'warnings' });
    this.apOnce = v; v.src.onended = () => { if (this.apOnce === v) this.apOnce = null; };
  }
  // Involuntary disconnect: cavalry charge repeats until cancelled.
  apDisconnectContinuous(on) {
    if (on && !this.apc) this.apc = this.play('ap_disconnect', { bus: 'warnings', loop: true });
    if (!on && this.apc) { this.fadeOut(this.apc, 0.05); this.apc = null; }
  }

  // ---------------- APU
  // runLoop false: the start recording fades out over its last 2 s and the caller blends in its own air
  // (the cockpit uses the ventilation air rather than a separate APU running loop)
  apuStart({ runLoop = true } = {}) {
    if (this.apuState === 'starting' || this.apuState === 'running') return;
    this.fadeOut(this.apuVoice, 0.5);
    const c = this.ctx; const buf = this.buffers.get('apu_start');
    this.apuState = 'starting'; this.emit('apu', 'starting');
    const start = this.apuVoice = this.play('apu_start', { bus: 'apu', fadeIn: 0.3 });
    const xf = 2.0; const tEnd = c.currentTime + buf.duration;
    let run = null;
    if (runLoop) { run = this.play('apu_run_loop', { bus: 'apu', loop: true, when: tEnd - xf, gain: 0 }); run.gain.gain.setValueAtTime(0, tEnd - xf); run.gain.gain.linearRampToValueAtTime(1, tEnd); }
    this._apuTimer = setTimeout(() => {
      if (!runLoop) this.fadeOut(start, xf);
      this.apuVoice = run; this.apuState = 'running'; this.emit('apu', 'avail');
    }, (buf.duration - xf) * 1000);
    return tEnd;
  }
  apuStop() {
    if (!this.apuState || this.apuState === 'off') return;
    clearTimeout(this._apuTimer);
    this.fadeOut(this.apuVoice, 1.5);
    this.apuVoice = this.play('apu_stop', { bus: 'apu', fadeIn: 1.0 });
    this.apuState = 'off'; this.emit('apu', 'off');
  }

  // ---------------- Engines
  // n = 1 or 2. Start: the recorded start sequence, then hand over to idle.
  engineStart(n) {
    this.eng ??= { 1: 'off', 2: 'off' };
    if (this.eng[n] !== 'off') return;
    const c = this.ctx; const buf = this.buffers.get('eng_start');
    this.eng[n] = 'starting'; this.emit('engine', { n, state: 'starting' });
    // Engine 1 is on the far side from the recording position: slightly quieter/duller.
    const side = n === 2 ? 1 : 0.8;
    const v = this.play('eng_start', { bus: 'engines', gain: this.startGain * side * 1.15 });
    this[`engStartVoice${n}`] = v;
    const xf = 3.0;
    this[`engTimer${n}`] = setTimeout(() => {
      this.eng[n] = 'running';
      this.thrust.setRunning(this.runningCount(), xf);
      this.fadeOut(v, xf);
      this.emit('engine', { n, state: 'running' });
    }, (buf.duration - xf) * 1000);
  }
  engineStop(n) {
    if (!this.eng || this.eng[n] === 'off') return;
    clearTimeout(this[`engTimer${n}`]);
    this.fadeOut(this[`engStartVoice${n}`], 0.8);
    const wasRunning = this.eng[n] === 'running';
    this.eng[n] = 'off';
    if (wasRunning) {
      const side = n === 2 ? 1 : 0.8;
      this.play('eng_shutdown', { bus: 'engines', gain: side * this.thrust.levelGain(), fadeIn: 0.8 });
    }
    this.thrust.setRunning(this.runningCount(), 1.0);
    this.emit('engine', { n, state: 'off' });
  }
  runningCount() { return this.eng ? Object.values(this.eng).filter((s) => s === 'running').length : 0; }

  // The engines' N1 (%), as the sim computes it; the sound follows it continuously (see EngineBlend)
  setN1(n1) { this.thrust.setN1(n1); }
}

// A loop with its seam made seamless: the last SEAM seconds are equal-power crossfaded into the first SEAM seconds
// and the start is trimmed by the same amount, so the end flows straight into the beginning. The recording itself is
// otherwise untouched (no gain change, no processing). Built once at load.
function seamless(ctx, buf) {
  const L = Math.round(SEAM * buf.sampleRate), N = buf.length - L;
  const out = ctx.createBuffer(buf.numberOfChannels, N, buf.sampleRate);
  for (let ch = 0; ch < buf.numberOfChannels; ch++) {
    const x = buf.getChannelData(ch), y = out.getChannelData(ch);
    y.set(x.subarray(L, N));   // y[i] = x[L + i]; at the wrap y[N-1] ~ x[L-1] runs into y[0] = x[L]
    for (let j = 0; j < L; j++) { const k = (j + 0.5) / L; y[N - L + j] = x[N + j] * Math.cos(k * Math.PI / 2) + x[j] * Math.sin(k * Math.PI / 2); }
  }
  return out;
}

// The engine sound for the aircraft (both engines together), driven by N1. Runs on its own 25 Hz control timer,
// independent of the 3D rendering; all nodes are made once, when the engines first run.
class EngineBlend {
  constructor(audio) {
    this.a = audio; this.c = audio.ctx;
    this.out = this.c.createGain(); this.out.gain.value = 0;
    this.out.connect(audio.bus.engines);
    this.bufs = ENG_POINTS.map(([k]) => audio.buffers.get(LOOP_FILE[k])).map((b) => (b ? seamless(this.c, b) : null));
    // headroom: two neighbours at equal power can sum to sqrt(pA^2 + pB^2) in the worst case; scale so that never
    // passes -1 dBFS (CL + FLX peak at about -0.1 dBFS together otherwise)
    const pk = this.bufs.map((b) => { if (!b) return 0; let m = 0; for (let ch = 0; ch < b.numberOfChannels; ch++) { const d = b.getChannelData(ch); for (let i = 0; i < d.length; i += 2) { const v = Math.abs(d[i]); if (v > m) m = v; } } return m; });
    let worst = 0; for (let i = 0; i + 1 < pk.length; i++) worst = Math.max(worst, Math.hypot(pk[i], pk[i + 1]));
    this.trim = Math.min(1, 0.891 / Math.max(1e-6, worst));
    this.running = 0; this.voices = null;
    this.n1In = ENG_POINTS[0][1]; this.n1 = this.n1In; this.n1Prev = this.n1; this.acc = 0;
  }
  levelGain() { return 1; }
  setN1(n1) { if (Number.isFinite(n1)) this.n1In = n1; }

  setRunning(count, fade = 1.0) {
    this.running = count;
    const g = (count === 2 ? 1 : count === 1 ? 0.72 : 0) * this.trim;
    const t = this.c.currentTime, p = this.out.gain;
    p.cancelScheduledValues(t); p.setValueAtTime(p.value, t); p.linearRampToValueAtTime(g, t + fade);
    if (count > 0 && !this.voices) this._start();
    if (count === 0 && this.voices) { const vs = this.voices; this.voices = null; clearInterval(this.timer); setTimeout(() => vs.forEach((v) => { try { v.src.stop(); } catch { /* stopped */ } }), fade * 1000 + 100); }
  }

  _start() {
    const t = this.c.currentTime + 0.05;
    this.n1 = this.n1Prev = this.n1In;
    // every loop starts at the same moment and the same offset, so they stay in step for good
    const off = Math.random() * 6;
    this.voices = this.bufs.map((buf) => {
      if (!buf) return null;
      const src = this.c.createBufferSource(); src.buffer = buf; src.loop = true;
      const g = this.c.createGain(); g.gain.value = 0;
      src.connect(g).connect(this.out); src.start(t, off % buf.duration);
      return { src, gain: g };
    });
    this._apply(0.02);
    this.last = performance.now();
    this.timer = setInterval(() => this._tick(), 40);
  }

  // weights of the four recordings at this N1: equal power between the two neighbours, zero for the rest
  static weights(n1) {
    const P = ENG_POINTS.map(([, v]) => v), w = P.map(() => 0);
    if (n1 <= P[0]) { w[0] = 1; return w; }
    if (n1 >= P[P.length - 1]) { w[P.length - 1] = 1; return w; }
    let i = 0; while (n1 > P[i + 1]) i++;
    const x = (n1 - P[i]) / (P[i + 1] - P[i]);
    w[i] = Math.cos(x * Math.PI / 2); w[i + 1] = Math.sin(x * Math.PI / 2);
    return w;
  }
  static rate(n1, ref) { return Math.min(PITCH_MAX, Math.max(PITCH_MIN, Math.pow(Math.max(1, n1) / ref, PITCH_EXP))); }

  _tick() {
    const now = performance.now(), dt = Math.min(0.2, (now - this.last) / 1000); this.last = now;
    // the sim's N1 already spools like the engine (it lags the levers); a little more smoothing here takes out the
    // steps of its 10 Hz updates, so no change ever arrives as a jump
    this.n1 += (this.n1In - this.n1) * (1 - Math.exp(-dt / 0.18));
    const rate = (this.n1 - this.n1Prev) / Math.max(dt, 1e-3); this.n1Prev = this.n1;
    this.acc += (rate - this.acc) * (1 - Math.exp(-dt / 0.35));   // smoothed spool rate, % N1 per second
    this._apply(0.08);
  }

  _apply(tc) {
    if (!this.voices) return;
    const t = this.c.currentTime, w = EngineBlend.weights(this.n1);
    // spooling: a touch more presence while accelerating (up to +1 dB) and a touch less while running down (to -0.7 dB),
    // with the fan tone leading by up to 1 % - progressive, never a jump
    const up = Math.max(0, Math.min(1, this.acc / 8)), down = Math.max(0, Math.min(1, -this.acc / 8));
    const dyn = 1 + 0.12 * up - 0.08 * down, lead = 1 + 0.01 * up - 0.006 * down;
    this.voices.forEach((v, i) => {
      if (!v) return;
      v.gain.gain.setTargetAtTime(w[i] * dyn, t, tc);
      v.src.playbackRate.setTargetAtTime(EngineBlend.rate(this.n1, ENG_POINTS[i][1]) * lead, t, tc);
    });
  }
}

export const CLICKS = CLICK_TYPES;
