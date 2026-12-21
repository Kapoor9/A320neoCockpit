// CFM LEAP-1A engine sound, synthesised in the browser (no recordings): the sound model the owner tuned version by
// version in leap1a-sound.html - this file is that model, copied unchanged from version 37 (BASE = version 25).
// buildEngines(ctx) makes the engine pair; .set(n1, t, tc, rate, dt, rev, fuel) drives it; .setPosition(seat).
// spoolStep() is the engine's own spool (used by the systems model so gauges and sound agree).
const FAN_HZ_100 = 3894 / 60, BLADES = 18;
const n2Of = (n1) => 58 + 0.42 * n1;                    // the core turns ~ 66 % at idle, ~100 % at take-off
const s = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const dB = (d) => Math.pow(10, d / 20);

function noiseBuffer(ctx, seconds, kind) {
  const n = Math.floor(ctx.sampleRate * seconds), b = ctx.createBuffer(2, n, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch); let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, br = 0;
    for (let i = 0; i < n; i++) {
      const w = Math.random() * 2 - 1;
      if (kind === 'brown') { br = (br + 0.02 * w) / 1.02; d[i] = br * 3.5; }
      else { // pink (Paul Kellet)
        b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852;
        b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
        d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11; b6 = w * 0.115926;
      }
    }
  }
  return b;
}

// Builds the engine pair on ctx; returns { set(n1, t), out }
let HI_K = 7.76, FL0 = -42, FL1 = 20, RB0 = -12, RB1 = 12, SUB0 = -58;
function buildEngines(ctx) {
  // Real engine noise is almost all broadband: air. The "tones" are not pure notes but narrow bands of noise that
  // wander, so here every tone is noise squeezed through a resonant filter - never an oscillator - and the fan's
  // shaft-order rasp is noise through a comb (an echo one fan-turn long), which rings at every multiple of the shaft
  // speed the way the fan's shock pattern does. Most of the energy sits low (cabin noise is a 100-400 Hz roar).
  const out = ctx.createGain(); out.gain.value = 1;
  const pinkBuf = noiseBuffer(ctx, 8, 'pink'), brownBuf = noiseBuffer(ctx, 8, 'brown');
  const src = (buf, off) => { const b = ctx.createBufferSource(); b.buffer = buf; b.loop = true; b.start(0, off); return b; };
  const gain = (v = 0) => { const g = ctx.createGain(); g.gain.value = v; return g; };
  const filt = (type, f, q) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; };
  // slow random "breathing" of a level: two detuned slow sines summed (inflow turbulence, never periodic to the ear)
  const breathe = (target, depth, f1, f2) => { [f1, f2].forEach((f) => { const o = ctx.createOscillator(); o.frequency.value = f; const g = gain(depth); o.connect(g).connect(target); o.start(); }); };

  const engines = [0, 1].map((e) => {
    const bus = ctx.createStereoPanner(); bus.pan.value = e ? 0.4 : -0.4; bus.connect(out);
    const pink = src(pinkBuf, e * 3.1), pink2 = src(pinkBuf, 1.3 + e * 2.3), brown = src(brownBuf, e * 2.7);
    // 1. jet / core roar: the bulk of it - low, wide, rising steeply with thrust
    const roarLP = filt('lowpass', 200, 0.5), roarLP2 = filt('lowpass', 200, 0.5), roarG = gain();
    brown.connect(roarLP).connect(roarLP2).connect(roarG);
    const midLP = filt('lowpass', 600, 0.6), midHP = filt('highpass', 60, 0.5), midG = gain();
    pink.connect(midHP).connect(midLP).connect(midG);
    breathe(midG.gain, 0.0, 0.13, 0.31);
    // 2. fan broadband: a soft hump around and below the fan tone
    const fanBP = filt('bandpass', 400, 0.8), fanG = gain(); pink2.connect(fanBP).connect(fanG);
    // 3. fan tone (blade passing) + 2nd harmonic: noise through narrow resonances - a hum with a grain, not a beep
    // (pilots and passengers describe the LEAP as a hum and a harmonic resonance, not a hiss: so the tones are real
    //  tones, kept alive by a slow drift in pitch and level, and there is no noise in them at all)
    const tone = (ph) => { const o = ctx.createOscillator(); o.frequency.value = 234; o.start();
      [0.17 + ph, 0.53 + ph * 0.5].forEach((f, i) => { const l = ctx.createOscillator(); l.frequency.value = f; const lg = gain(i ? 4 : 7); l.connect(lg).connect(o.detune); l.start(); });
      return o; };
    const t1 = tone(e * 0.07), t1b = t1, t1G = gain(); const t1F = gain(1); t1.connect(t1F).connect(t1G);
    breathe(t1F.gain, 0.12, 0.23 + e * 0.05, 0.61);
    const ro = ctx.createOscillator(); ro.frequency.value = 5.3 + e * 0.6; const rough = gain(0); ro.connect(rough).connect(t1F.gain); ro.start();
    // a short, dense echo on the tone: the cabin and nacelle ringing with it - the 'reverberation'
    const rv1 = ctx.createDelay(0.1), rv2 = ctx.createDelay(0.1), rvF = gain(0.45), rvG = gain(0.6); rv1.delayTime.value = 0.023 + e * 0.004; rv2.delayTime.value = 0.037 + e * 0.003;
    t1G.connect(rv1); t1G.connect(rv2); rv1.connect(rvF); rv2.connect(rvF); rvF.connect(rv1); rvF.connect(rvG);
    const t2 = tone(0.11 + e * 0.05), t2G = gain(); t2.connect(t2G);
    // 3rd, 4th and 6th harmonics of the fan tone: measured in the real LEAP recordings above 45 % N1 (the 3rd grows
    // to almost match the fundamental by ~75 %, where the fan tips go supersonic)
    const t3 = tone(0.19 + e * 0.04), t3G = gain(); t3.connect(t3G);
    const t4 = tone(0.27 + e * 0.03), t4G = gain(); t4.connect(t4G);
    const t6 = tone(0.31 + e * 0.05), t6G = gain(); t6.connect(t6G);
    // 4. shaft-order rasp ("buzz-saw" at high power, the LEAP's rumbling growl while it spools through 20-40 %):
    //    noise into a comb tuned to one fan turn; feedback sets how strongly it rings
    const cIn = gain(1), cDel = ctx.createDelay(0.2), cFb = gain(0.0), cDamp = filt('lowpass', 900, -6), cG = gain(), cHP = filt('highpass', 170, 0.6);
    // excited mainly by the fan itself (its shaft-order pattern: every multiple of the fan speed, uneven, as no two
    // blades are alike) with only a trace of noise - so it growls and buzzes instead of rushing like air
    const NH = 40, re = new Float32Array(NH), im = new Float32Array(NH);
    for (let k = 1; k < NH; k++) { const a = (0.3 + Math.random() * 0.7) / Math.pow(k, 0.9), ph = Math.random() * 6.283; re[k] = a * Math.cos(ph); im[k] = a * Math.sin(ph); }
    const shaftO = ctx.createOscillator(); shaftO.setPeriodicWave(ctx.createPeriodicWave(re, im)); shaftO.frequency.value = 13;
    const vib = ctx.createOscillator(); vib.frequency.value = 4.3 + e; const vibG = gain(0.04); vib.connect(vibG).connect(shaftO.frequency); vib.start();
    const shaftG = gain(0.5); shaftO.connect(shaftG).connect(cIn); shaftO.start();
    const nIn = gain(0.0); pink2.connect(nIn).connect(cIn); cIn.connect(cDel); cDel.connect(cDamp).connect(cFb).connect(cDel); cDamp.connect(cHP).connect(cG);
    // the growl pulses: a slow throb on the comb's output
    const throb = gain(1); cG.disconnect(); cHP.connect(throb).connect(cG);
    const tl = ctx.createOscillator(); tl.frequency.value = 3.1 + e * 0.6; const tlG = gain(0); tl.connect(tlG).connect(throb.gain); tl.start();
    // 5. a little air hiss on top (inlet), well down
    const hiss = filt('highpass', 2200, 0.5), hissLP = filt('lowpass', 7000, 0.5), hissG = gain(); pink.connect(hiss).connect(hissLP).connect(hissG);
    // 6. core whine: barely there from inside - a faint, high, narrow band
    const cw = filt('bandpass', 6000, 40), cwG = gain(); pink2.connect(cw).connect(cwG);
    // 7. the roar: measured from real A320neo recordings, the body of the engine sound sits in the 125-500 Hz octaves
    //    (centre ~250 Hz) and grows ~11 dB from idle to FLX, while the octaves above stay ~15-20 dB down. So the roar
    //    is noise held inside that band (nothing above ~700 Hz: that is where 'air rush' lives), with a slow, rough
    //    unsteadiness (the jet mixing) so it rumbles rather than hisses
    const rbHP = filt('highpass', 165, 0.7), rbHP2 = filt('highpass', 165, 0.7), rbLP = filt('lowpass', 520, 0.6), rbLP2 = filt('lowpass', 430, 0.7);
    const rbPk = filt('peaking', 250, 1.1); rbPk.gain.value = 4;
    const rbAM = gain(1), rbG = gain(0);
    pink.connect(rbHP2).connect(rbHP); rbHP.connect(rbLP).connect(rbLP2).connect(rbPk).connect(rbAM).connect(rbG);
    { const m = src(brownBuf, 4.4 + e); const mLP = filt('lowpass', 9, 0.5); const mG = gain(0.35); m.connect(mLP).connect(mG).connect(rbAM.gain); }
    // 8. thrust flutter: the subtle, vibrating air of the jet - the real recordings carry it in the 1-4 kHz octaves,
    //    20-25 dB under the roar at idle and rising to within ~5 dB of it at FLX. Not a steady hiss: it shivers,
    //    modulated by fast random turbulence (tens of Hz), which is what makes it sound like thrust and not like wind
    const flHP = filt('highpass', 900, 0.6), flLP = filt('lowpass', 3500, 0.5), flAM = gain(0.5), flG = gain(0);
    pink2.connect(flHP).connect(flLP).connect(flAM).connect(flG);
    { const m = src(pinkBuf, 2.2 + e * 1.9); const mLP = filt('lowpass', 32, 0.5), mHP = filt('highpass', 6, 0.5); const mG = gain(1.6); m.connect(mHP).connect(mLP).connect(mG).connect(flAM.gain); }
    const dimLP = filt('lowpass', Math.min(20000, ctx.sampleRate * 0.45), 0.5), dimG = gain(1); dimLP.connect(dimG).connect(bus);
    const mix = gain(1); mix.connect(dimLP);
    // OUTSIDE ONLY: the raw jet air - broadband hiss and roar of the exhaust and inlet, gusting, painful at high power
    const jaHP = filt('highpass', 500, 0.6), jaLP = filt('lowpass', 9000, 0.5), jaAM = gain(0.7), jaG = gain(0);
    { const jn = src(pinkBuf, 6.6 + e * 0.9); jn.connect(jaHP).connect(jaLP).connect(jaAM).connect(jaG).connect(dimLP);
      const m = src(pinkBuf, 1.1 + e * 2.7), mLP = filt('lowpass', 5, 0.5), mG = gain(1.1); m.connect(mLP).connect(mG).connect(jaAM.gain); }
    let clkO, clkG;
    { const NH = 160, re = new Float32Array(NH), im = new Float32Array(NH); for (let k = 1; k < NH; k++) re[k] = 1;   // a click train
      clkO = ctx.createOscillator(); clkO.setPeriodicWave(ctx.createPeriodicWave(re, im)); clkO.frequency.value = 1;
      const cBP = filt('bandpass', 1900, 1.6), cKn = filt('lowpass', 260, 0.8), cAM = gain(0.6); clkG = gain(0);
      clkO.connect(cBP).connect(cAM); clkO.connect(cKn).connect(cAM); cAM.connect(clkG).connect(dimLP); clkO.start();
      const m = src(pinkBuf, 4.2 + e), mLP = filt('lowpass', 7, 0.5), mG = gain(1.2); m.connect(mLP).connect(mG).connect(cAM.gain); }   // uneven, blade by blade
    // ---- above the spool-up: the engine sound of versions 2-5 (the one that sounded like a LEAP): every tone is noise
    //      squeezed through narrow resonances, the buzz-saw is noise through a fan-turn comb, under a low roar.
    //      It takes over from ~32 % N1, once the spool-up resonance has passed, with an equal-power crossfade
    const hiMix = gain(0); hiMix.connect(dimLP);
    // ---- thrust reverser. With the cascades open the fan's air is thrown forward and outward into the oncoming
    //      air: from inside that is (1) gusting, rushing air - broad, 150 Hz-2 kHz, swelling and falling irregularly
    //      every second or so; (2) a deep shake through the floor (20-60 Hz) and a coarser buffet (60-150 Hz)
    //      pulsing ~9-13 times a second as the turned flow batters the nacelle and wing; (3) the engine itself
    //      dimmer, behind it. Deploying, the hydraulics whirr and the sleeve thuds into its stops
    const RV = {};
    { const pA = src(pinkBuf, 3.3 + e * 1.4), pB = src(pinkBuf, 5.1 + e * 0.8), bA = src(brownBuf, 3.7 + e * 1.6);
      const rHP = filt('highpass', 150, 0.6), rLP = filt('lowpass', 1800, 0.5), rPk = filt('peaking', 450, 0.8); rPk.gain.value = 4;
      const gustAM = gain(0.55); RV.rushG = gain(0);
      pA.connect(rHP).connect(rLP).connect(rPk).connect(gustAM).connect(RV.rushG).connect(bus);
      { const m = src(brownBuf, 6.1 + e * 2.3), mLP = filt('lowpass', 2.2, 0.5), mG = gain(1.1); m.connect(mLP).connect(mG).connect(gustAM.gain); }
      const sLP = filt('lowpass', 60, 0.7), sLP2 = filt('lowpass', 70, 0.7), sHP = filt('highpass', 18, 0.6); RV.shakeG = gain(0);
      bA.connect(sHP).connect(sLP).connect(sLP2).connect(RV.shakeG).connect(bus);
      const bBP = filt('bandpass', 95, 1.2), bAM = gain(0.5); RV.buffG = gain(0);
      pB.connect(bBP).connect(bAM).connect(RV.buffG).connect(bus);
      { const m = src(pinkBuf, 0.4 + e * 3.7), mBP = filt('bandpass', 11, 1.5), mG = gain(2.2); m.connect(mBP).connect(mG).connect(bAM.gain); }
      const wBP = filt('bandpass', 520, 3); RV.whirG = gain(0); pB.connect(wBP).connect(RV.whirG).connect(bus);
      const tLP = filt('lowpass', 140, 0.7); RV.thudG = gain(0); bA.connect(tLP).connect(RV.thudG).connect(bus);
      RV.dimLP = dimLP; RV.dimG = dimG; RV.last = 0; }
    // the sound above spool-up, built TWICE: two identical layers playing together (each reads its own stretch of the
    // same noise, so they stack into a fuller, louder sound instead of cancelling)
    const makeV5 = (o) => { const v5 = {};
    { const pA = src(pinkBuf, 0.7 + e * 2.9 + o), pB = src(pinkBuf, 2.6 + e * 1.1 + o), bR = src(brownBuf, 1.9 + e * 2.2 + o);
      v5.roarLP = filt('lowpass', 100, 0.5); v5.roarLP2 = filt('lowpass', 120, 0.5); v5.roarG = gain(0); bR.connect(v5.roarLP).connect(v5.roarLP2).connect(v5.roarG).connect(hiMix);
      const mLP = filt('lowpass', 380, 0.6), mHP = filt('highpass', 60, 0.5); v5.midG = gain(0); pA.connect(mHP).connect(mLP).connect(v5.midG).connect(hiMix);
      v5.t1 = filt('bandpass', 500, 28); v5.t1b = filt('bandpass', 500, 28); v5.t1G = gain(0); pA.connect(v5.t1).connect(v5.t1b).connect(v5.t1G).connect(hiMix);
      v5.t2 = filt('bandpass', 1000, 30); v5.t2G = gain(0); pB.connect(v5.t2).connect(v5.t2G).connect(hiMix);
      v5.cDel = ctx.createDelay(0.2); v5.cFb = gain(0.5); v5.cDamp = filt('lowpass', 900, -6); const cHP = filt('highpass', 45, 0.6); v5.cG = gain(0);
      const cIn = gain(1); pB.connect(cIn).connect(v5.cDel); v5.cDel.connect(v5.cDamp).connect(v5.cFb).connect(v5.cDel); v5.cDamp.connect(cHP).connect(v5.cG).connect(hiMix); }
      return v5; };
    const v5 = makeV5(0), v5b = makeV5(3.7);
    // the second layer without its air: its second-harmonic band gets a second filter stage (the tone stays, the hiss
    // around it goes) and its air parts - the soft mid wash and the noisy rasp - are not used (their gains stay 0)
    { const t2b2 = filt('bandpass', 1000, 30); v5b.t2.disconnect(); v5b.t2.connect(t2b2).connect(v5b.t2G); v5b.t2c = t2b2; v5b.noAir = true; }
    // first layer: its air at 25 % - the second-harmonic band is 25 % the wide (hissy) single stage + 75 % a clean
    // two-stage copy, so the tone keeps its level while the hiss around it drops to a quarter
    { const clean = filt('bandpass', 1000, 30), wide = gain(0.25), cl = gain(0.75); v5.t2.disconnect(); v5.t2.connect(wide).connect(v5.t2G); v5.t2.connect(clean).connect(cl).connect(v5.t2G); v5.t2c = clean; v5.air25 = true; }
    rvG.connect(mix); [t3G, t4G, t6G].forEach((n) => n.connect(mix));
    [flG, rbG, roarG, midG, fanG, t1G, t2G, cG].forEach((n) => n.connect(mix));
    [hissG, cwG].forEach((n) => n.connect(dimLP));   // outside only: the raw inlet hiss and core whine at every power
    return { jaG, jaLP, clkO, clkG, RV, mix, hiMix, v5, v5b, t3, t3G, t4, t4G, t6, t6G, rough, rvG, flG, flLP, rbG, rbLP, rbPk, shaftO, vibG, roarLP, roarLP2, roarG, midLP, midG, fanBP, fanG, t1, t1b, t1G, t2, t2G, cDel, cFb, cDamp, cG, tlG, tl, hissG, cw, cwG, mismatch: e ? 1.003 : 1, dN1: e ? 1 : 0, t1lvl: e ? 0.5 : 1 };
  });

  // where you sit: the fuselage strips the highs; in the cockpit you are far forward of the engines
  const posLP = filt('lowpass', 3000, 0.5), posLP2 = filt('lowpass', 3000, 0.5), body = filt('peaking', 120, 0.7);
  const master = gain(0.25), comp = ctx.createDynamicsCompressor(); comp.threshold.value = -12; comp.ratio.value = 2.5; comp.attack.value = 0.03; comp.release.value = 0.4;
  // a fast peak limiter at the very end, so the louder sound above spool-up never clips the speakers (it only acts on peaks)
  const lim = ctx.createDynamicsCompressor(); lim.threshold.value = -4; lim.knee.value = 2; lim.ratio.value = 20; lim.attack.value = 0.002; lim.release.value = 0.12;
  out.connect(posLP).connect(posLP2).connect(body).connect(master).connect(comp).connect(lim);
  const POS = {
    cockpit: { lp: 5000, body: 2, tone: 0.8, roar: 1.1, sub: 10, all: 0.8 },   // the cabin sound below, heard ~10 m further forward behind the flight-deck wall: a little duller and quieter, nothing added
    cabin:   { lp: 11000, body: 0, tone: 1.2, roar: 1.4, sub: 18, all: 1.1 },   // exactly the BASE file's 'outside, by the wing' sound, copied unchanged
    outside: { lp: 18000, body: -2, tone: 1.5, roar: 1.8, sub: 22, all: 1.8, harsh: 1 },   // standing by the engine: louder, raw, full of air - the only seat with the 'harsh' layers
  };
  const POS_REV = { cockpit: { rush: 0.45, shake: 0.6, mech: 0.25 }, cabin: { rush: 1.0, shake: 1.0, mech: 0.6 }, outside: { rush: 2.0, shake: 0.3, mech: 0.4 } };
  let pos = POS.cabin, posName = 'cabin';
  function setPosition(p, t) { pos = POS[p] || POS.cabin; posName = POS[p] ? p : 'cabin'; [posLP, posLP2].forEach((f) => f.frequency.setTargetAtTime(pos.lp, t, 0.1)); body.gain.setTargetAtTime(pos.body, t, 0.1); out.gain.setTargetAtTime(pos.all, t, 0.1); }
  setPosition('cabin', 0);

  let gAcc = 0, res = 0;
  let FU = 1;
  function set(n1, t, tc = 0.05, rate = 0, dt = 0.016, rev = 0, fuel = 1) {
    // fuel cut-off: the combustion and the air it drives (roar, rumble, rasp) die within ~2 s; what is left is the
    // fan and core freewheeling down - their tones falling in pitch and fading with speed
    FU += (fuel - FU) * (1 - Math.exp(-dt / 0.7)); const TK = s(0.4, 16, n1), FK = FU * s(6, 18, n1) + (1 - FU) * 0;
    // spool-up resonance envelope: it builds (~1 s) while the fans accelerate off idle, peaks as N1 runs slightly
    // past the target, then sinks back and fades out over ~3 s even with the lever held still
    { const drive = s(0.1, 1.3, rate); res += (drive - res) * (1 - Math.exp(-dt / (drive > res ? 0.8 : 1.4))); }
    gAcc += (s(0.15, 2.5, rate) - gAcc) * (1 - Math.exp(-dt / (rate > 0.6 ? 0.3 : 1.2)));
    for (const E of engines) {
      { const R = E.RV, d = rev, x = s(19, 80, n1), r = (p, v) => p.setTargetAtTime(v, t, tc), REVP = POS_REV[posName] || POS_REV.cabin;
        // the engine dims behind the reverser: up to ~9 dB down and its top muffled
        // shutdown: once the fan tone falls below ~60 Hz (N1 ~5 %) the sound fades out to silence - nothing crackles at the bottom
        r(R.dimG.gain, dB(-9 * d) * (FU < 0.5 ? s(5.1, 6.8, n1) : 1)); r(R.dimLP.frequency, Math.min(20000, ctx.sampleRate * 0.45) * (1 - 0.94 * Math.pow(d, 0.6)));
        // rushing gusts: barely there at reverse idle, a roar at max reverse (grows ~ with fan airflow)
        r(R.rushG.gain, d * REVP.rush * dB(-24 + 34 * Math.pow(x, 0.9)));
        r(R.shakeG.gain, d * REVP.shake * dB(-10 + 20 * x)); r(R.buffG.gain, d * REVP.shake * dB(-22 + 26 * x));
        // sleeve in transit: hydraulic whirr; reaching the stop (deployed or stowed): a thud
        const moving = Math.abs(d - R.last) > 1e-4, ends = (R.last < 0.98 && d >= 0.98) || (R.last > 0.02 && d <= 0.02);
        r(R.whirG.gain, moving ? REVP.mech * dB(-30) : 0);
        if (ends) { R.thudG.gain.cancelScheduledValues(t); R.thudG.gain.setValueAtTime(REVP.mech * dB(-6), t); R.thudG.gain.setTargetAtTime(0, t + 0.02, 0.09); }
        R.last = d; }
      const N1 = n1 + E.dN1 * Math.max(0.12 + 1.45 * res * s(19.4, 21, n1) * (1 - s(30, 37, n1)), 0.12 + 0.55 * s(36, 45, n1) + 0.6 * s(48, 64, n1) - 0.3 * s(75, 95, n1)), fan = FAN_HZ_100 * N1 / 100, bpf = fan * BLADES, N2 = N1 >= 19.6 ? n2Of(N1) : n2Of(19.6) * N1 / 19.6, x = s(19, 102, N1);
      const r = (p, v) => p.setTargetAtTime(v, t, tc);
      { // version-5 layer above the spool-up (its own settings, unchanged from v5)
        const xx = s(19, 102, N1), buzz5 = s(76, 98, N1), w = s(32, 44, N1);
        r(E.mix.gain, Math.cos(w * Math.PI / 2)); r(E.hiMix.gain, HI_K * dB(2) * Math.sin(w * Math.PI / 2));   // two layers (+3 dB) and +2 dB more: louder
        for (const V of [E.v5, E.v5b]) {
        r(V.roarLP.frequency, 75 + 55 * xx); r(V.roarLP2.frequency, 95 + 70 * xx); r(V.roarG.gain, FU * dB(-30 + 14 * xx));
        r(V.midG.gain, FU * dB(-46 + 4 * xx));
        const tone5 = pos.tone * dB(-2 + 6 * s(19, 60, N1) - 6 * s(85, 102, N1));
        r(V.t1.frequency, bpf); r(V.t1b.frequency, bpf); r(V.t2.frequency, bpf * 2); r(V.t1G.gain, TK * tone5); r(V.t2G.gain, TK * tone5 * 0.25 * (0.5 + xx));
        if (V.air25) { V.t2c.frequency.setTargetAtTime(bpf * 2, t, tc); r(V.midG.gain, 0.25 * FU * dB(-46 + 4 * xx)); }
        if (V.noAir) { V.t2c.frequency.setTargetAtTime(bpf * 2, t, tc); r(V.midG.gain, 0); r(V.cG.gain, 0); continue; }
        r(V.cDel.delayTime, 1 / Math.max(fan, 10)); r(V.cFb.gain, 0.5 + 0.38 * buzz5 * 0.9); r(V.cDamp.frequency, 500 + 900 * buzz5); r(V.cG.gain, (V.air25 ? 0.25 : 1) * FU * pos.tone * dB(-34 + 20 * buzz5));
        }
      }
      const hump = s(19.4, 21, N1) * (1 - s(30, 37, N1)) * res;
      // roar
      // no rushing 'whoosh' swelling with the lever (an airliner doesn't do that): the power comes through as a deeper,
      // heavier rumble that stays low in pitch, plus the fan tones and the buzz-saw
      r(E.roarLP.frequency, 130 + 90 * x); r(E.roarLP2.frequency, 150 + 110 * x); r(E.roarG.gain, (0.25 + 0.75 * FU) * TK * dB(SUB0 + pos.sub + 9 * x + 8 * hump));
      r(E.midG.gain, 0);
      r(E.flLP.frequency, 2300 + 400 * x); r(E.flG.gain, FU * pos.roar * dB(FL0 + FL1 * Math.pow(x, 2.2)));
      const sl = Math.min(1, N1 / 19.6);   // below idle the roar's colour sinks with the engine
      r(E.rbLP.frequency, (470 - 130 * x) * (0.35 + 0.65 * sl)); r(E.rbPk.frequency, (230 + 40 * x) * (0.35 + 0.65 * sl)); r(E.rbG.gain, (0.04 + 0.96 * FU) * TK * TK * pos.roar * dB(RB0 + RB1 * Math.pow(x, 1.2) + 3 * hump));
      // fan broadband
      r(E.fanBP.frequency, bpf * 0.8); r(E.fanG.gain, 0);
      // fan tone: noticeable through the middle of the range, but under the roar
      r(E.t1.frequency, bpf); r(E.t1b.frequency, bpf); r(E.t2.frequency, bpf * 2);
      // the spool-up resonance (measured in a cabin recording of an A320neo spooling up): off idle the fan tone climbs
      // ~235 -> 295 Hz and stands 30-37 dB clear, the other engine's tone ~18 Hz beside it (so the two beat ~18 times
      // a second - the 'reverberation') with a slower 5-6 Hz wobble; by ~30 % N1 it melts into the rising roar
      const tone = pos.tone * E.t1lvl ** (hump) * dB(-27 - 5 * s(28, 37, N1) + 8 * s(37, 46, N1) + 5 * s(46, 82, N1) + 5 * s(50, 62, N1) * (1 - s(66, 76, N1)) - 4 * s(86, 102, N1) + 17 * hump);
      r(E.rough.gain, 0.28 * hump);
      // harmonic balance against the fundamental (dB), from the real recordings: 45 % / 64 % / 75 % N1
      const lerp3 = (a, b, c) => N1 <= 45 ? a : N1 <= 64 ? a + (b - a) * s(45, 64, N1) : b + (c - b) * s(64, 75, N1);
      const hi = s(36, 45, N1);
      const h2 = dB(-12 + hi * (4 + lerp3(-1, -14, -6))), h3 = dB(-10 + 4 * s(64, 75, N1) + lerp3(-24, -15, -2)) * s(40, 50, N1), h4 = dB(-12 + lerp3(-8, -22, -12)) * hi, h6 = dB(-20 + lerp3(-4, -26, -30)) * hi;
      r(E.t1G.gain, TK * tone); r(E.t2G.gain, TK * tone * h2); r(E.t3.frequency, bpf * 3); r(E.t3G.gain, tone * h3);
      r(E.t4.frequency, bpf * 4); r(E.t4G.gain, tone * h4); r(E.t6.frequency, bpf * 6); r(E.t6G.gain, tone * h6 * (pos === POS.cockpit ? 1 : 0.6));
      // comb: one fan turn long; rings softly at idle, growls 20-40 % while spooling, buzzes above ~80 %
      r(E.cDel.delayTime, 1 / Math.max(fan, 10));
      r(E.shaftO.frequency, fan); r(E.vibG.gain, fan * 0.003);
      const band = s(21, 25, N1) * (1 - s(37, 46, N1)), growl = band * (0.05 + 0.95 * gAcc), buzz = s(58, 98, N1);
      r(E.cFb.gain, 0.6 + 0.3 * growl - 0.25 * buzz);   // at high power a rasp spread over many orders, never one ringing note   // < 0.9 with the damping filter: always stable
      r(E.cDamp.frequency, 450 + 1100 * buzz + 120 * growl);
      r(E.cG.gain, (0.3 + 0.7 * FU) * TK * pos.tone * dB(-34 + 25 * growl + 12 * buzz + 9 * hump));
      r(E.tlG.gain, 0.5 * growl); r(E.tl.frequency, 2.6 + 0.09 * N1);
      r(E.hissG.gain, pos.harsh ? dB(-40 + 16 * x) : 0);
      r(E.jaG.gain, pos.harsh ? FU * dB(-30 + 26 * Math.pow(s(19, 102, N1), 1.3)) : 0); r(E.jaLP.frequency, 6000 + 6000 * x);
      r(E.cw.frequency, 16645 / 60 * N2 / 100 * 22); r(E.cwG.gain, (pos.harsh ? dB(-30 + 10 * x) : 0) + (1 - FU) * pos.tone * dB(-40) * s(3, 19, N1));
      // fan-blade rattle at the very end: below ~4 % N1 the blades sit loose in their dovetail slots and clack as they
      // come over the top - a soft ratchet at 18 clicks per fan turn, dying away as the fan stops
      r(E.clkO.frequency, Math.max(0.5, fan * BLADES)); r(E.clkG.gain, 0);   // (blade rattle removed: below 60 Hz the run-down fades to silence instead)
    }
  }
  return { set, setPosition, out: lim, master, input: out, _E: engines };
}

// ---------------------------------------------------------------------------------------------------------------

// the engine's own pace (from the sound page): N1 is driven toward its target like a lightly damped spring, slow and
// singing off idle (<25 %), quick above ~26 %; a small overshoot only in the spool-up; 'fast' = reverse or a
// double-tap on the ground (the 25-45 % pace all the way)
export function spoolStep(st, n1, target, dt, fast = false) {
  const q = fast ? Math.max(n1, 33) : n1;   // fast: behave as if already past the slow band
  const w = 0.85 + 1.5 * s(25.5, 33, q), z = 0.62 + 0.5 * s(28, 36, q);
  const maxUp = 1.7 + 17 * s(25.5, 32, q), maxDn = 6 + 5 * s(30, 60, n1), jerk = 1.6 + 22 * s(25.5, 32, q);
  const acc = w * w * (target - n1) - 2 * z * w * st.v;
  const dv = Math.max(-jerk * 2 * dt, Math.min(jerk * dt, acc * dt));
  st.v = Math.max(-maxDn, Math.min(maxUp, st.v + dv));
  const out = n1 + st.v * dt;
  if (out < 19.5 && st.v < 0 && target >= 19.5) { st.v = 0; return Math.max(out, 19.5); }   // never sags below idle
  return out;
}
export { buildEngines, noiseBuffer, n2Of };
