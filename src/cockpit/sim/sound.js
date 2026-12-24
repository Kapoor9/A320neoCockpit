// Connects the cockpit systems to the audio engine (src/audio/audioEngine.js, the owner's recordings).
// Power-up follows the owner's sim-cockpit recording (assets/raw-audio/sim_power_up.flac):
// - BAT 1 and BAT 2 on: about 0.9 s later the electrical power-up thump (~0.5 s), then the cockpit stays quiet.
// - AC power arrives (EXT PWR, APU GEN or an engine generator): the relays close and the air (avionics
//   ventilation) builds up over ~1.5 s and holds - recorded ramp, then a seamless loop of the same air.
// - APU start: the recorded start fades over its last 2 s into the same air (no separate APU running roar).
// - Engine start: the air dies away within ~1.5 s (packs and ventilation give way to the start), the start
//   recording takes over (no delay) on the same 4 s S-curve and blends into the synthesised engine. AC lost: the air runs down.
// Every control makes its own click (Korry pushbuttons use the recorded click); APU, engines, master warning /
// caution and the signs chime follow the systems. Sound starts on the first click anywhere (browser rule).
import { CockpitAudio } from '../../audio/audioEngine.js';
import { RadioChatter, STATIONS } from '../../audio/radio.js';

import { Callouts } from './callouts.js';
import { RAIN_U } from '../../world/weather.js';

// rain on the metal and glass over your head: single drops, each a short dull tick (a few big ones, many small), not a hiss
function patterBuffer(c, sec = 5, rate = 210) {
  const sr = c.sampleRate, n = Math.floor(sr * sec), b = c.createBuffer(2, n, sr);
  for (let ch = 0; ch < 2; ch++) { const d = b.getChannelData(ch), drops = Math.floor(sec * rate);
    for (let i = 0; i < drops; i++) { const big = Math.random() < 0.12, t0 = Math.floor(Math.random() * n), f = big ? 260 + Math.random() * 420 : 900 + Math.pow(Math.random(), 1.6) * 2600, tau = (big ? 0.011 : 0.0028) * (0.6 + 0.9 * Math.random()), a = (big ? 0.34 : 0.13) * Math.pow(Math.random(), 1.5), L = Math.floor(tau * 7 * sr), w = 2 * Math.PI * f / sr;
      for (let k = 0; k < L; k++) { const e = Math.exp(-k / (tau * sr)) * Math.min(1, k / 12); d[(t0 + k) % n] += a * e * (Math.sin(w * k * (1 - 0.12 * k / L)) * 0.75 + (Math.random() - 0.5) * 0.5); } } }
  return b;
}
export class CockpitSound {
  constructor(sim, systems) {
    this.sim = sim; this.sys = systems; this.audio = new CockpitAudio(); this.enabled = true;
    this.prev = { both: false, ac: false, apuStarting: false, apuRun: false, apuStop: false, mc: false, eng: [false, false], engRun: false };
    const start = () => { if (this.enabled) this.init(); };
    window.addEventListener('pointerdown', start, { capture: true });
    window.addEventListener('keydown', start, { capture: true });
    document.addEventListener('visibilitychange', () => { if (!document.hidden && this.audio.ctx) this.init(); });   // Safari pauses audio in background tabs
    window.addEventListener('keydown', start, { capture: true });
    sim.on((c, ev, data) => this.onControl(c, ev, data));
  }
  init() {
    if (this.audio.ctx) { const st = this.audio.ctx.state; if (this.enabled && st !== 'running' && st !== 'closed') this.audio.ctx.resume().catch(() => {}); return; }
    this.audio.init().catch((e) => console.warn('audio', e));   // creates the context now (inside the gesture), loads in the background
    const c = this.audio.ctx; if (!c) return;
    // air (AC ventilation) chain and engine-running ambience chain, each with its own level
    this.airLevel = c.createGain(); this.airLevel.gain.value = 0;
    this.airTone = c.createBiquadFilter(); this.airTone.type = 'lowpass'; this.airTone.frequency.value = 12000; this.airTone.Q.value = 0.4;
    // the recorded air is ~95 % below 250 Hz, which laptop / phone speakers hardly play: lift its upper part and its
    // level so the rush is heard on any speaker. The EXT PWR build-up goes through the same tone so it joins seamlessly.
    this.airHi = c.createBiquadFilter(); this.airHi.type = 'highshelf'; this.airHi.frequency.value = 600; this.airHi.gain.value = 9;
    this.airMake = c.createGain(); this.airMake.gain.value = 1.0;
    this.airLevel.connect(this.airTone).connect(this.airHi).connect(this.airMake);
    this.rampIn = c.createGain(); this.rampIn.gain.value = 1; this.rampIn.connect(this.airHi);
    this.ambLevel = c.createGain(); this.ambLevel.gain.value = 0;
    const hookBus = () => { if (this.audio.bus) { this.airMake.connect(this.audio.bus.ambience); this.ambLevel.connect(this.audio.bus.ambience); } else setTimeout(hookBus, 30); }; hookBus();
  }
  setEnabled(on) { this.enabled = on; const c = this.audio.ctx; if (!c) { if (on) this.init(); return; } on ? c.resume() : c.suspend(); }

  // ------------------------------------------------------------------ control clicks
  onControl(c, ev) {
    const a = this.audio; if (!a.ctx || !a.buffers.size || !this.enabled) return;
    const id = c.id, k = c.kind;
    let type = null;
    if (ev === 'guard') type = c.guardOpen ? 'guard_open' : 'guard_close';
    else if (ev === 'push' || ev === 'pull') type = 'knob_pushpull';
    else if (ev === 'turn') type = 'knob_detent';
    else if (ev === 'down') type = id.startsWith('mcdu') ? 'mcdu_key' : c.ctl?.kind === 'pb' ? 'korry_dn' : 'pushbutton';
    else if (ev === 'up') type = id.startsWith('mcdu') ? null : c.ctl?.kind === 'pb' ? 'korry_up' : 'pushbutton_up';   // the button springs back
    else if (ev === 'change') {
      if (id.startsWith('engPanel.master')) type = 'eng_master';
      else if (id.startsWith('thrust.')) type = Number.isInteger(c.value) && [-14, 0, 22, 33, 45].includes(c.value) ? 'thrust_detent' : null;
      else if (/^(flaps|speedbrake|gear\.lever|parkBrake)/.test(id)) type = 'lever_heavy';
      else if (k === 'alt' || k === 'latch' || k === 'radio') type = c.ctl?.kind === 'pb' ? 'korry' : 'pushbutton';
      else if (k === 'tog') type = /ribbed|tbar|lock/.test(c.ctl?.style || '') ? 'toggle_heavy' : 'toggle';
      else if (k === 'sel') type = 'selector';
      else if (k === 'rx') type = 'knob_pushpull';
      if (/signsIntLt\.(seatBelts|noSmoking)$/.test(id) && this.sys.s.elec.dcEss) setTimeout(() => a.signsChime?.(), 350);
    }
    if (type && a.buffers.has(`click_${type}_1`)) a.click(type);
  }

  // ------------------------------------------------------------------ follow the systems (called by Systems.tick, 10 Hz)
  update(S) {
    const a = this.audio, c = a.ctx; if (!c || !this.airLevel || !a.bus) return;
    const t = c.currentTime, P = this.prev; const ac = !!S.elec.ac;
    const both = !!(this.sim.val('elec.bat1') && this.sim.val('elec.bat2'));
    // batteries: the power-up thump ~0.9 s after both are on (as in the recording); nothing after it
    if (both && !P.both && a.buffers.has('bat_power_up')) this.batVoice = a.play('bat_power_up', { bus: 'ambience', when: t + 0.9 });   // scheduled on the audio clock
    if (!both && P.both && this.batVoice) { try { this.batVoice.src.stop(); } catch { /* already played */ } this.batVoice = null; }
    // the air: on with AC or a running APU, gone while an engine is starting or running
    const engOn = (S.eng || []).some((e) => e.starting || e.running);
    const apuAir = a.apuState === 'running';
    const want = (ac || apuAir) && !engOn;
    if (!this.air && a.buffers.has('ac_air_loop')) { const src = c.createBufferSource(); src.buffer = a.buffers.get('ac_air_loop'); src.loop = true; src.connect(this.airLevel); src.start(t, Math.random() * 12); this.air = src; }
    const g = this.airLevel.gain, f = this.airTone.frequency; if (Math.abs((this._ak ?? 1) - (S.airK ?? 1)) > 0.01) { this._ak = S.airK ?? 1; this.airMake.gain.setTargetAtTime(this._ak, t, 1.2); }   // PACK FLOW, fans and extract: how much air rushes in
    if (want && !this.airOn) {
      g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); f.cancelScheduledValues(t); f.setValueAtTime(12000, t);
      if (ac && !P.ac && !engOn) { const ramp = this.airSample('ext_pwr_on'); if (ramp) { g.setValueAtTime(0, t + 1.5); g.linearRampToValueAtTime(1, t + 2.1); } else g.setTargetAtTime(1, t, 0.5); }   // relays + recorded build-up, then the loop
      else if (apuAir && !P.apuAir) g.linearRampToValueAtTime(1, t + 2.0);   // APU start fading out over these same 2 s
      else g.setTargetAtTime(1, t, 0.6);
      this.airSettle = t + 2.6;
    }
    if (!want && this.airOn) {
      g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); f.cancelScheduledValues(t); f.setValueAtTime(f.value, t);
      if (engOn) {   // engine start: the air gives way on the same 4 s S-curve the start recording swells in on (audioEngine.engineStart)
        const a0 = g.value, f0 = f.value;
        for (let i = 0; i <= 48; i++) { const u = i / 48, e = u * u * (3 - 2 * u), tt = t + 0.02 + u * 4.0; g.setValueAtTime(a0 * Math.cos(e * Math.PI / 2), tt); f.setValueAtTime(f0 * Math.pow(600 / f0, e), tt); }
      }
      else { g.setTargetAtTime(0, t, 1.0); f.setTargetAtTime(400, t, 0.8); }          // power lost: fans run down
      this.airSettle = t + 4;
    }
    // self-check every tick: once a change has had time to settle, the air must be where it should be (a sound that was
    // still loading, a paused audio engine or an interrupted fade can no longer leave it silent or stuck on)
    if (want === this.airOn && t > (this.airSettle || 0)) {
      const target = want ? 1 : 0;
      if (Math.abs(g.value - target) > 0.08 || (want && f.value < 11000)) {
        g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.setTargetAtTime(target, t, 0.35);
        f.cancelScheduledValues(t); f.setValueAtTime(f.value, t); f.setTargetAtTime(want ? 12000 : 400, t, 0.3);
        this.airSettle = t + 1.5;
      }
    }
    this.airOn = want; P.apuAir = apuAir;
    const engRun = engOn;
    P.both = both; P.ac = ac; P.engRun = engRun;
    for (const f of [() => { if (a.bus) (this.co ??= new Callouts(a, this.sim, () => this.sys.own)).update(S); }, () => this.radioUpdate(S), () => this.rainUpdate(t)]) try { f(); } catch (e) { if (!this._extraErr) { this._extraErr = true; console.error('sound extra', e); } }   // neither may ever silence the engines
    if (!a.ready) return;
    // APU: start recording when the start begins, running loop if it is already running, wind-down when it stops
    const A = S.apu;
    if (A.starting && !P.apuStarting) a.apuStart({ runLoop: false });
    if (A.avail && !A.shutting && !P.apuRun && !A.starting && a.apuState !== 'running' && a.apuState !== 'starting') a.apuState = 'running';   // already running (preset): its sound is the air
    const winding = A.shutting && A.cool <= 0 && A.n > 0;
    if (winding && !P.apuStop) a.apuStop();
    P.apuStarting = A.starting; P.apuRun = A.avail; P.apuStop = winding;
    // engines: the recorded start sequence from start valve open, idle loop when running, shutdown spool-down
    (S.eng || []).forEach((E, i) => {
      const n = i + 1; const on = E.starting || E.running;
      if (on && !P.eng[i]) { if (E.running && !E.starting) { a.eng ??= { 1: 'off', 2: 'off' }; a.eng[n] = 'running'; a.thrust.setRunning(a.runningCount(), 2); } else a.engineStart(n); }
      if (!on && P.eng[i]) a.engineStop(n);
      P.eng[i] = on;
    });
    // engine sound follows N1 (the running engines' highest), not the lever: the blend does the rest
    // (with none running, the N1 still running down after a shutdown, which the run-down sound follows); reverser position too
    if (S.eng) { const run = S.eng.filter((E) => E.running), src = run.length ? run : S.eng; a.setN1(Math.max(...src.map((E) => E.n1)), Math.max(0, ...run.map((E) => E.revPos || 0))); }
    // master warning (continuous repetitive chime) and master caution (single chime)
    a.masterWarning(!!S.crc && !!S.elec.dcEss);
    if (S.masterCaut && !P.mc && S.elec.dcEss) a.masterCaution();
    P.mc = S.masterCaut;
  }
  // the rain on the shell and the wipers: the motor's low whirr, the rubber on the glass, a soft thump where it turns round
  rainUpdate(t) {
    const a = this.audio, c = a.ctx, W = window.cockpit?.wipers, inside = window.cockpit?.scene?.visible !== false, r = RAIN_U.rainAmt.value; if (!a.bus) return;
    if (r > 0.02 && !this.patter) { const s = c.createBufferSource(); s.buffer = patterBuffer(c); s.loop = true; const g = c.createGain(), lp = c.createBiquadFilter(); g.gain.value = 0; lp.type = 'lowpass'; lp.frequency.value = 3200; s.connect(lp).connect(g).connect(a.bus.ambience); s.start(); this.patter = { g, lp }; }
    // harder rain is not louder drops but many more of them: a second, much denser patter comes in over the first
    if (r > 1.05 && !this.patter2) { const s = c.createBufferSource(); s.buffer = patterBuffer(c, 4, 1300); s.loop = true; const g = c.createGain(), lp = c.createBiquadFilter(); g.gain.value = 0; lp.type = 'lowpass'; lp.frequency.value = 2600; s.connect(lp).connect(g).connect(a.bus.ambience); s.start(); this.patter2 = { g }; }
    if (this.patter2) this.patter2.g.gain.setTargetAtTime(Math.min(1, Math.max(0, (r - 1) / 1.6)) * (inside ? 0.62 : 0.4), t, 0.6);
    if (this.patter) { this.patter.g.gain.setTargetAtTime(Math.min(1.15, r) * (inside ? 0.8 : 0.45), t, 0.5); this.patter.lp.frequency.setTargetAtTime(2100 + 1100 * Math.min(1.4, r), t, 0.5); }
    if (!W) return; const run = W.sides.some((S) => Math.abs(S.rate) > 0.05) && inside;
    if (run && !this.wipe) { const g = c.createGain(); g.gain.value = 0; g.connect(a.bus.ambience); const mk = (f, v, type) => { const o = c.createOscillator(), k = c.createGain(), l = c.createBiquadFilter(); l.type = 'lowpass'; l.frequency.value = 420; o.type = type; o.frequency.value = f; k.gain.value = v; o.connect(l).connect(k).connect(g); o.start(); return o; };
      const oA = mk(74, 0.05, 'sawtooth'), oB = mk(149, 0.02, 'triangle'); this.wipe = { g, oA, oB, n: W.sides.map((S) => S.strokes) }; }
    if (this.wipe) { const w = this.wipe, sp = Math.max(...W.sides.map((S) => Math.abs(S.spd || 0))); w.g.gain.setTargetAtTime(run ? 1 : 0, t, 0.06); w.oA.frequency.setTargetAtTime(52 + sp * 6, t, 0.1); w.oB.frequency.setTargetAtTime(104 + sp * 12, t, 0.1);
      W.sides.forEach((S, i) => { if (S.strokes === w.n[i]) return; w.n[i] = S.strokes; if (!inside) return; const o = c.createOscillator(), g = c.createGain(), p = c.createStereoPanner ? c.createStereoPanner() : null; o.type = 'sine'; o.frequency.setValueAtTime(130, t); o.frequency.exponentialRampToValueAtTime(52, t + 0.09);
        g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.32, t + 0.006); g.gain.exponentialRampToValueAtTime(0.001, t + 0.16); if (p) { p.pan.value = S.s * 0.45; o.connect(g).connect(p).connect(a.bus.ambience); } else o.connect(g).connect(a.bus.ambience); o.start(t); o.stop(t + 0.2); }); }
  }
  // VHF reception: VHF 1 (DC ESS, so it works on batteries) tuned by RMP 1, VHF 2 (DC 2) by RMP 2. A station is heard
  // when a powered transceiver is on its frequency and that side's ACP has the reception knob out; the level is the
  // reception knob times the LOUD SPKR knob (captain: ACP 1 on DC ESS, F/O: ACP 2 on DC 2).
  radioUpdate(S) {
    const a = this.audio; if (!a.out) return;
    this.radio ??= new RadioChatter(a.ctx, a.out);
    const E = S.elec, R = S.rmp || [], gains = { ground: 0, tower: 0, approach: 0 };
    const vhf = [{ pw: E.dcEss, f: R[0]?.freq.VHF1[0], rx: 'rxVHF 1' }, { pw: E.dc2, f: R[1]?.freq.VHF2[0], rx: 'rxVHF 2' }];
    const sw = this.sim.val('audio.audioSw');   // AUDIO SWITCHING: that pilot uses the third panel overhead
    for (const [acp, loud, pw] of [[sw === 0 ? 'acp' : 'acpPed', 'lighting-1.loud', E.dcEss], [sw === 2 ? 'acp' : 'acpPed#2', 'lighting1.loud', E.dc2]]) {
      if (!pw) continue; const spk = this.sim.val(loud) ?? 0.5;
      for (const ch of vhf) {
        const st = ch.pw && STATIONS[String(parseFloat(ch.f))]; const rx = this.sim.val(acp + '.' + (acp === 'acp' ? ch.rx.replace('rx', 'acpV') : ch.rx));
        if (st && rx?.on) gains[st] = Math.max(gains[st], 1.6 * Math.pow(rx.vol * spk, 0.8));
      }
    }
    this.radio.set(gains);
  }
  callout(n, prio = 2) { this.co?.say(n, prio); }        // PRIORITY LEFT / RIGHT
  apOnce() { const a = this.audio; if (a.ready) a.apDisconnect(); }
  apWarning(on) { const a = this.audio; if (a.ready) a.apDisconnectContinuous(on); }
  airSample(name) { const a = this.audio, c = a.ctx; if (!a.buffers.has(name)) return null; const s = c.createBufferSource(); s.buffer = a.buffers.get(name); s.connect(this.rampIn); s.start(); return s; }   // through the air's tone
  sample(name, gain) { const a = this.audio; if (!a.buffers.has(name)) return null; return a.play(name, { bus: 'ambience', gain }); }
}
