// VHF radio: Delhi Ground (121.800) and Delhi Tower (118.700).
// Background traffic: every exchange is made up on the spot (atcPhrases.js) and every reply to you comes from the
// controller logic (atcBrain.js). Both are spoken from the recorded voice library (voiceBank.js): pieces joined as
// they play, so speech starts at once and never stalls. Each transmission gets its own radio sound: carrier hiss and
// squelch, band-limited overdriven voice, signal strength, fading on weak signals, squelch tail.
// A station runs on its own timeline while somebody listens; while you and the controller talk, it waits.
import { AtcGen } from './atcPhrases.js';
import { VoiceBank, CONTROLLERS, PILOTS } from './voiceBank.js';

export const STATIONS = { '121.8': 'ground', '118.7': 'tower' };   // frequency (MHz, as the RMP shows it) -> position
const rnd = (a, b) => a + Math.random() * (b - a), pickOf = (a) => a[Math.floor(Math.random() * a.length)];
const TTS = new URL('../../vendor/tts/', import.meta.url).href;

// this session's controllers: two different voices for Ground and Tower
const ground = pickOf(CONTROLLERS);
export const SESSION_VOICES = { ground, tower: pickOf(CONTROLLERS.filter((c) => c !== ground)) };

// The voice library is fetched in the background as soon as the page opens (the controllers first), so it is there
// when the batteries go on. ~2 MB a voice.
let bank = null, readyState = 'off';
export const voiceState = () => readyState;
export const replyVoiceReady = () => readyState === 'ready';
export function preloadVoice(ctx) {
  if (bank) { if (ctx && !bank.ctx) bank.ctx = ctx; return bank; }
  bank = new VoiceBank(ctx || null); readyState = 'loading';   // fetching needs no audio yet; decoding waits for it
  Promise.all([bank.load(SESSION_VOICES.ground).ready, bank.load(SESSION_VOICES.tower).ready]).then((ok) => {
    readyState = ok.every(Boolean) ? 'ready' : 'failed';
    window.dispatchEvent(new Event('radio-voice-ready'));
    for (const id of Object.values(PILOTS).flat()) bank.load(id);   // then the pilots
  });
  return bank;
}

// Backup voice for a word the library has no recording of (only ever a callsign word you made up): the neural
// model, fetched only if that happens. Never waited on: until it has the word, the controller just leaves it out.
const neural = { w: null, ready: false, jobs: new Map(), seq: 0 };
function neuralSay(text, meta) {
  if (!neural.w) {
    try {
      neural.w = new Worker(new URL('./ttsWorker.js', import.meta.url), { type: 'module' });
      neural.w.onmessage = (e) => {
        const m = e.data;
        if (m.type === 'ready') { neural.ready = true; return; }
        if (m.type === 'error' && m.msg === 'warmup-stalled') { neural.w.terminate(); neural.w = null; neural.ready = false; neural.one = true; return; }
        const j = neural.jobs.get(m.id); if (!j) return; neural.jobs.delete(m.id); j(m.type === 'audio' ? m.pcm : null);
      };
      neural.w.postMessage({ type: 'init', base: TTS, threads: neural.one ? 1 : 2 });
    } catch { return Promise.resolve(null); }
  }
  const id = ++neural.seq;
  return new Promise((r) => { neural.jobs.set(id, r); neural.w.postMessage({ type: 'say', id, text, priority: 2, voice: { a: meta.mix[0], b: meta.mix[1], w: meta.mix[2] }, lang: meta.lang, speed: meta.speed }); });
}

export class RadioChatter {
  constructor(ctx, out) {
    this.ctx = ctx; this.flow = Math.random() < 0.5 ? 'west' : 'east'; this.gen = new AtcGen(this.flow);   // runway direction for this session
    this.bank = preloadVoice(ctx);
    this.bus = ctx.createGain(); this.bus.gain.value = 1.5;
    // cockpit loudspeaker: small cone, a little boxy
    const spk = ctx.createBiquadFilter(); spk.type = 'peaking'; spk.frequency.value = 950; spk.Q.value = 0.9; spk.gain.value = 2.5;
    this.bus.connect(spk).connect(out);
    this.stations = {}; this.started = false; this.extra = new Map();
    const n = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), d = n.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.noise = n;
  }

  // gains: { ground: 0..1, tower: 0..1 } - what the crew currently hears of each station
  set(gains) {
    if (!this.started && Object.values(gains).some((g) => g > 0)) this.start();
    for (const [pos, st] of Object.entries(this.stations)) {
      const g = gains[pos] ?? 0; if (Math.abs(g - st.g) < 0.005) continue;
      st.g = g; st.out.gain.setTargetAtTime(g, this.ctx.currentTime, 0.03);
    }
  }
  start() {
    if (this.started) return; this.started = true;
    for (const pos of ['ground', 'tower']) {
      const out = this.ctx.createGain(); out.gain.value = 0; out.connect(this.bus);
      const st = this.stations[pos] = { pos, out, g: 0, atc: SESSION_VOICES[pos], hold: 0, busy: false };
      this.run(st).catch((e) => console.warn('radio', e));
    }
  }
  start0() { this.start(); }
  // the frequency is busy with your own exchange: background traffic waits until the hold has passed (capped)
  async clear(st) { while (Date.now() < st.hold) await wait(150); }
  holdFor(pos, ms) {
    this.start(); const st = this.stations[pos]; if (!st) return;
    st.hold = Date.now() + Math.min(ms, 30000);
    // you keyed the mic: a background transmission still going is cut off, so the controller can answer you at once
    if (ms > 2000 && st.bg && st.bgUntil > this.ctx.currentTime) { st.bg.cut(); st.bg = null; }
  }

  crewFor(grp) { return pickOf(PILOTS[grp] || Object.values(PILOTS).flat()); }
  radioFor() { return { atc: { strength: rnd(0.8, 1), rate: rnd(1.0, 1.04) }, plt: { strength: Math.random() < 0.3 ? rnd(0.3, 0.65) : rnd(0.68, 1), rate: rnd(0.95, 1.06) } }; }

  // background traffic on one station
  async run(st) {
    for (;;) {
      try {
        if (st.g <= 0 || !this.bank.isReady(st.atc)) { await wait(500); continue; }   // nobody listening, or voice not here yet
        await this.clear(st);
        const ex = st.pos === 'ground' ? this.gen.ground() : this.gen.tower();
        const crew = this.crewFor(ex.cs.grp), radio = this.radioFor();
        const lines = await Promise.all(ex.lines.map(([who, text]) => this.bank.speech(who === 'atc' ? st.atc : crew, text).then((s) => ({ who, s }))));
        for (let i = 0; i < lines.length; i++) {
          await this.clear(st);   // you keyed the mic: the rest of this exchange waits
          const { who, s } = lines[i]; if (!s) continue;
          if (Date.now() < st.hold) continue;   // the frequency was taken meanwhile
          const dur = this.speak(st, s.parts, radio[who], true);
          await wait(dur * 1000 + (i < lines.length - 1 ? rnd(300, 1100) : 0));
        }
      } catch (e) { console.warn('radio', e); await wait(1000); }
      // a busy frequency: mostly short pauses, now and then a longer one
      await wait(Math.random() < 0.45 ? rnd(700, 2600) : rnd(2600, 9000));
    }
  }

  // pieces on one carrier; returns the transmission's length in seconds
  speak(st, parts, who, background = false) {
    const k = this.carrier(st, who);
    for (const p of parts) if (p.buf) k.voice(p.buf, p.gap);
    const dur = k.end();
    if (background) { st.bg = k; st.bgUntil = this.ctx.currentTime + dur; }
    return dur;
  }

  // a word the library has no recording of (a callsign you made up): voice it in the background for next time
  learn(pos, text) {
    const st = this.stations[pos] || { atc: SESSION_VOICES[pos] };
    this.bank.speech(st.atc, text).then((s) => {
      const meta = this.bank.voices.get(st.atc)?.meta; if (!s || !meta) return;
      for (const w of s.missing) {
        const key = st.atc + '|' + w.toLowerCase(); if (this.extra.has(key)) continue;
        this.extra.set(key, neuralSay(w, meta).then((pcm) => { if (!pcm) { this.extra.delete(key); return null; } const b = this.ctx.createBuffer(1, pcm.length, 24000); b.copyToChannel(pcm, 0); return b; }));
      }
    }).catch(() => {});
  }

  // the controller answers you: instant, from the library. Returns once the transmission has ended.
  async atcSay(pos, text) {
    this.start(); const st = this.stations[pos]; if (!st) return 0;
    st.hold = Date.now() + 20000;
    for (let i = 0; !this.bank.isReady(st.atc) && i < 40; i++) await wait(250);   // first seconds after page open only
    const t0 = performance.now(), s = await this.bank.speech(st.atc, text); if (!s) return 0;
    if (st.bg && st.bgUntil > this.ctx.currentTime) { st.bg.cut(); st.bg = null; }   // never talk over traffic
    // words without a recording: the backup voice if it already has them, otherwise left out (the subtitle shows them)
    for (const p of s.parts) if (p.missing) { const b = this.extra.get(st.atc + '|' + p.missing.toLowerCase()); p.buf = b ? await Promise.race([b, wait(1500).then(() => null)]) : null; }
    if (s.missing.length) this.learn(pos, text);
    const buildMs = Math.round(performance.now() - t0);
    const dur = this.speak(st, s.parts, { strength: rnd(0.85, 1), rate: rnd(1.02, 1.05) });
    this.timing = { spokeAt: performance.now(), buildMs, pieces: s.parts.length, voiced: s.parts.filter((p) => p.buf).length, missing: s.missing, seconds: +dur.toFixed(2) };   // last reply, for testing
    st.hold = Date.now() + dur * 1000 + 2000;
    await wait(dur * 1000); return dur;
  }

  // a carrier: opens with a squelch click and hiss, carries one or more pieces of voice, drops with a squelch tail.
  // Pieces can arrive while it is open (the controller's reply is spoken while the rest is still being generated).
  carrier(st, who) {
    const c = this.ctx, t0 = c.currentTime + 0.05, s = who.strength, nodes = [];
    const N = (n) => { nodes.push(n); return n; };
    const filt = (type, f, q, g) => { const b = N(c.createBiquadFilter()); b.type = type; b.frequency.value = f; b.Q.value = q; if (g != null) b.gain.value = g; return b; };
    // voice path: VHF AM audio is roughly 300 Hz - 3 kHz, compressed and a little driven
    const hp = filt('highpass', rnd(300, 460), 0.8), lp = filt('lowpass', rnd(2500, 3300), 0.9), mid = filt('peaking', rnd(1200, 2100), 1, rnd(3, 8));
    const sh = N(c.createWaveShaper()); sh.curve = curve(rnd(1.6, 3.4) + (1 - s) * 2.5); sh.oversample = '2x';
    const post = filt('lowpass', rnd(3200, 3800), 0.7), vg = N(c.createGain()); vg.gain.value = 0.55 * (0.55 + 0.45 * s);
    const tg = N(c.createGain()); tg.connect(st.out);   // the whole transmission, so it can be cut short
    hp.connect(lp).connect(mid).connect(sh).connect(post).connect(vg).connect(tg);
    let lfo = null;   // weak signals fade a little
    if (s < 0.7) { lfo = N(c.createOscillator()); const od = N(c.createGain()); lfo.frequency.value = rnd(3, 8); od.gain.value = (0.7 - s) * 0.5; lfo.connect(od).connect(vg.gain); lfo.start(t0); }
    // carrier hiss, louder on weak signals; squelch click at the start
    const ns = N(c.createBufferSource()); ns.buffer = this.noise; ns.loop = true;
    const nh = filt('highpass', 380, 0.7), nl = filt('lowpass', rnd(2600, 3400), 0.7), ng = N(c.createGain());
    const hiss = (0.012 + (1 - s) * 0.05) * rnd(0.7, 1.3), g = ng.gain;
    g.setValueAtTime(0, t0); g.linearRampToValueAtTime(hiss * 6, t0 + 0.004); g.linearRampToValueAtTime(hiss, t0 + 0.03);
    ns.connect(nh).connect(nl).connect(ng).connect(tg); ns.start(t0, rnd(0, 1.5));
    let cursor = t0 + rnd(0.08, 0.22);
    return {
      voice: (buf, gap = rnd(0.03, 0.1)) => {   // plays after whatever is already on this carrier, then `gap` of silence
        cursor = Math.max(cursor, c.currentTime + 0.03);
        const src = N(c.createBufferSource()); src.buffer = buf; src.playbackRate.value = who.rate; src.connect(hp); src.start(cursor);
        cursor += buf.duration / who.rate + gap; return cursor;
      },
      end: () => {   // squelch tail, then everything is released
        const tailAt = Math.max(cursor, c.currentTime + 0.02) + rnd(0.02, 0.1), end = tailAt + rnd(0.1, 0.22);
        g.cancelScheduledValues(tailAt); g.setValueAtTime(hiss, tailAt); g.linearRampToValueAtTime(hiss * rnd(5, 9), tailAt + 0.012);
        g.setValueAtTime(hiss * rnd(4, 7), end - 0.02); g.linearRampToValueAtTime(0, end); ns.stop(end + 0.01); lfo?.stop(end);
        setTimeout(() => nodes.forEach((n) => { try { n.disconnect(); } catch { /* already gone */ } }), (end - c.currentTime + 0.3) * 1000);
        return end - c.currentTime;
      },
      cut: () => {   // stopped mid-transmission (you keyed your mic over it)
        const t = c.currentTime; tg.gain.cancelScheduledValues(t); tg.gain.setValueAtTime(tg.gain.value, t); tg.gain.linearRampToValueAtTime(0, t + 0.06);
        setTimeout(() => nodes.forEach((n) => { try { n.stop?.(); } catch { /* not started or done */ } try { n.disconnect(); } catch { /* already gone */ } }), 120);
      },
    };
  }
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
function curve(k) {
  const a = new Float32Array(1024);
  for (let i = 0; i < a.length; i++) { const x = (i / 511.5) - 1; a[i] = Math.tanh(k * x) / Math.tanh(k); }
  return a;
}
