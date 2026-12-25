// A320neo cockpit audio engine
// - Ambience runs endlessly underneath everything (sample-accurate loop).
// - Every event sound is a clean layer on top; no second ambience is ever added.
// - Engine thrust: the synthesised CFM LEAP-1A pair (leapEngine.js), driven by the engines' N1 and reverser position;
//   the recorded start sequence hands over to it, and the run-down after shutdown is the synth itself (LeapSound).

const SOUND_DIR = new URL('../../public/sounds/', import.meta.url).href;
const START_SILENCE = 3.45;                                 // the start recording's first 3.45 s are digital silence                                         // loop seam crossfade (s), baked in at load

const CLICK_TYPES = [
  'pushbutton', 'toggle', 'guard_open', 'guard_close', 'knob_detent', 'knob_pushpull',
  'selector', 'eng_master', 'thrust_detent', 'mcdu_key', 'sidestick_btn', 'lever_heavy', 'korry', 'korry_dn', 'korry_up', 'toggle_heavy', 'pushbutton_up',
];

import { buildEngines } from './leapEngine.js';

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
    this.ctx = new AC({ latencyHint: 'playback' });   // larger audio buffers: no crackle while the 3D view is busy
    const c = this.ctx;
    this.out = c.createGain(); this.out.gain.value = 0.9;
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -10; comp.ratio.value = 3; comp.attack.value = 0.01; comp.release.value = 0.25;
    this.talk = c.createGain(); this.talk.connect(c.destination);   // everything passes here: turned down while you talk on the radio
    this.out.connect(comp).connect(this.talk);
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
      'eng_start',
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
    this.startGain = 1;   // (the start recording is level-matched to the synthesised idle in LeapSound.playStart)
    this.ready = true;
    this.thrust = new LeapSound(this);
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
  // n = 1 or 2. Start: the recorded start sequence (its 3.45 s of leading silence skipped, so it begins the moment the
  // start begins), faded in on an S-curve over 4 s while the AC air gives way (sound.js), then at its end an equal-power
  // crossfade (5 s) into the synthesised engine, which by then is at the engine's own idle N1.
  engineStart(n) {
    this.eng ??= { 1: 'off', 2: 'off' };
    if (this.eng[n] !== 'off') return;
    const buf = this.buffers.get('eng_start');
    this.eng[n] = 'starting'; this.emit('engine', { n, state: 'starting' });
    const side = n === 2 ? 1 : 0.8, run = buf.duration - START_SILENCE, xf = 5.0;
    this[`engStartVoice${n}`] = this.thrust.playStart(buf, side, START_SILENCE, xf);
    this[`engTimer${n}`] = setTimeout(() => {
      this.eng[n] = 'running';
      this.thrust.setRunning(this.runningCount(), xf);
      this.emit('engine', { n, state: 'running' });
    }, (run - xf) * 1000);
  }
  // fuel off: no recording - the synthesised engine itself runs down with the engine's N1 (roar gone in ~2 s, the fan
  // and core tones falling in pitch, fading to silence once the fan tone passes ~60 Hz)
  engineStop(n) {
    if (!this.eng || this.eng[n] === 'off') return;
    clearTimeout(this[`engTimer${n}`]);
    this.fadeOut(this[`engStartVoice${n}`], 0.8);
    this.eng[n] = 'off';
    this.thrust.setRunning(this.runningCount(), 1.0, true);
    this.emit('engine', { n, state: 'off' });
  }
  runningCount() { return this.eng ? Object.values(this.eng).filter((s) => s === 'running').length : 0; }

  // The engines' N1 (%), as the sim computes it; the sound follows it continuously (see EngineBlend)
  setN1(n1, rev = 0) { this.thrust.setN1(n1, rev); }
}

// The engine sound: the synthesised LEAP-1A pair (leapEngine.js, tuned in leap1a-sound.html), driven by the sim's N1
// and reverser position on its own 25 Hz control timer. Its level is matched once to the old idle recording, so the
// start recording hands over at the same loudness. The listening position follows the view: cockpit, a cabin window
// seat, or outside (the drone camera).
class LeapSound {
  // Exactly as in the sound page (leap1a-sound-BASE.html): the engine pair's own output (its seat filter, master 0.25
  // and compressor) goes straight to the speakers - no extra gain, bus or compressor of the cockpit in between. The
  // start recording plays into the same input (so it gets the same seat sound) at the level of the synth's idle.
  constructor(audio) {
    this.a = audio; this.c = audio.ctx;
    this.running = 0; this.eng = null; this.fuel = 0; this.seat = 'cockpit';
    this.n1In = 0; this.n1 = 0; this.n1Prev = 0; this.revIn = 0; this.rev = 0; this.idle = {};
  }
  levelGain() { return 1; }
  setN1(n1, rev = 0) { if (Number.isFinite(n1)) this.n1In = n1; this.revIn = rev; }
  _build() {
    if (this.eng) return;
    const c = this.c; this.eng = buildEngines(c); this.eng.setPosition(this.seat, c.currentTime);
    this.synthG = c.createGain(); this.synthG.gain.value = 0;   // the engines' own sound, faded under the start recording
    this.eng._E.forEach((E) => { E.RV.dimG.disconnect(); E.RV.dimG.connect(this.synthG); });
    this.synthG.connect(this.eng.input);
    this.far = c.createGain(); this.eng.out.connect(this.far); this.far.connect(this.a.talk);   // (the level that goes down while you talk on the radio belongs to the audio engine, not to this class)
    this.n1 = this.n1Prev = this.n1In; this.last = performance.now();
    this.timer = setInterval(() => this._tick(), 40);
  }
  async _idleRms(seat) {   // the synth's idle at its input for this seat, rendered offline (as the sound page does)
    if (this.idle[seat]) return this.idle[seat];
    const SR = 22050, oc = new OfflineAudioContext(1, SR * 3, SR), e = buildEngines(oc), g = oc.createGain(); e.setPosition(seat, 0);
    e.input.disconnect(); e.input.gain.cancelScheduledValues(0); e.input.gain.value = 1; e.input.connect(g); g.connect(oc.destination);
    for (let t = 0; t < 3; t += 0.05) e.set(19.6, t, 0.02, 0, 0.05);
    const b = await oc.startRendering(), d = b.getChannelData(0); let q = 0; for (let i = SR; i < d.length; i++) q += d[i] * d[i];
    return (this.idle[seat] = Math.sqrt(q / (d.length - SR)));
  }
  playStart(buf, side, skip, xf) {
    this._build(); const c = this.c, g = c.createGain(); g.gain.value = 0;
    const src = c.createBufferSource(); src.buffer = buf; src.connect(g).connect(this.eng.input);
    const t0 = c.currentTime + 0.02, run = buf.duration - skip; src.start(t0, skip);
    const d = buf.getChannelData(0), i0 = Math.floor((buf.duration - 3) * buf.sampleRate); let q = 0; for (let i = i0; i < d.length; i++) q += d[i] * d[i];
    const tail = Math.sqrt(q / (d.length - i0));
    this._idleRms(this.seat).then((idle) => {
      const k = side * idle / tail, IN = 4.0, tX = t0 + run - xf, UP = 2.4, tD = tX - 13;   // the start stands ~7.5 dB above the idle it ends in, easing down onto it over its last 13 s
      for (let i = 0; i <= 48; i++) { const u = i / 48, e = u * u * (3 - 2 * u); g.gain.setValueAtTime(k * UP * Math.sin(e * Math.PI / 2), t0 + u * IN); }
      for (let i = 0; i <= 40; i++) { const u = i / 40, e = u * u * (3 - 2 * u); g.gain.setValueAtTime(k * Math.pow(UP, 1 - e), tD + u * 12.9); }
      for (let i = 0; i <= 40; i++) { const u = i / 40; g.gain.setValueAtTime(k * Math.cos(u * Math.PI / 2), tX + u * xf); }
    });
    return { src, gain: g };
  }
  setRunning(count, fade = 1.0, stopping = false) {
    if (count > 0) this._build();
    this.running = count;
    if (count > 0) this.fuel = 1; else if (stopping) this.fuel = 0;
    if (!this.synthG) return;
    const g = count === 2 ? 1 : count === 1 ? 0.72 : this.synthG.gain.value;   // all off: the run-down fades itself
    const t = this.c.currentTime, p = this.synthG.gain;
    p.cancelScheduledValues(t); p.setValueAtTime(p.value, t);
    if (fade >= 3) { const v0 = p.value; for (let i = 0; i <= 40; i++) { const u = i / 40; p.setValueAtTime(v0 + (g - v0) * Math.sin(u * Math.PI / 2), t + u * fade); } }
    else p.linearRampToValueAtTime(g, t + fade);
  }
  _tick() {
    const now = performance.now(), dt = Math.min(0.2, (now - this.last) / 1000); this.last = now;
    this.n1 += (this.n1In - this.n1) * (1 - Math.exp(-dt / 0.12));
    this.rev += (this.revIn - this.rev) * (1 - Math.exp(-dt / 0.1));
    const rate = (this.n1 - this.n1Prev) / Math.max(dt, 1e-3); this.n1Prev = this.n1;
    const d = globalThis.__a320drone, seat = d?.active ? (d.cab ? 'cabin' : 'outside') : 'cockpit';
    { const q = globalThis.__a320drone, w = q?.foot || q?.ride ? Math.min(1.5, 40 / (10 + (q.engDist?.() ?? 30))) * (q.ride && !q.car.out ? 0.35 : 1) : 1; if (Math.abs(w - (this._w ?? 1)) > 0.01) { this._w = w; this.far.gain.setTargetAtTime(w, this.c.currentTime, 0.15); } }   // on foot: louder close by, fading as you walk away
    if (seat !== this.seat) { this.seat = seat; this.eng.setPosition(seat, this.c.currentTime); }
    this.eng.set(Math.max(0, this.n1), this.c.currentTime, 0.05, rate, dt, this.rev, this.fuel);
  }
}

export const CLICKS = CLICK_TYPES;
