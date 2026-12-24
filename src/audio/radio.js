// VHF radio: the airport's Ground and Tower (Kennedy Ground 121.900 / Tower 119.100 at JFK, Delhi 121.800 / 118.700).
// Background traffic is made up on the spot (atcPhrases.js) and replies to you come from the controller logic
// (atcBrain.js). Everything is spoken by one in-browser voice model (ttsWorker.js: Piper, a light model that runs
// several times faster than real time on a single ordinary CPU core, no graphics card), so anything can be said,
// including sentences nobody wrote in advance. Every crew has a voice of its own; each station keeps its controller
// for the session. A reply to you is streamed: the first phrase plays while the rest is being made, and it always
// goes ahead of the background traffic.
// Each transmission gets its own radio sound: carrier hiss and squelch, band-limited overdriven voice, signal
// strength, fading on weak signals, squelch tail.
import { AtcGen, crewVoice, controllerVoices, plain } from './atcPhrases.js';
import { FLOW, PLACE } from '../world/airport.js';

export const STATIONS = { [PLACE.freq.ground]: 'ground', [PLACE.freq.tower]: 'tower' };   // frequency (MHz, as the RMP shows it) -> position
const rnd = (a, b) => a + Math.random() * (b - a);
const TTS = new URL('../../vendor/tts/', import.meta.url).href;
const [cg, ct] = controllerVoices();
export const SESSION_VOICES = { ground: cg, tower: ct };   // this session's two controllers

// ------------------------------------------------------------------ the voice model, in a worker thread
// loads at page open (main.js), from the browser's own copy after the first visit
const V = { w: null, state: 'off', pct: 0, step: '', rtf: 0, threads: 1, jobs: new Map(), seq: 0 };
export const voiceState = () => V.state;
export const voiceInfo = () => ({ state: V.state, pct: V.pct, step: V.step, rtf: V.rtf, threads: V.threads });
// One thread, on every browser: the voice is fast enough on one core, and Safari can stall for good when the
// runtime runs on several. A watchdog restarts the worker once if it never gets ready (and then gives up cleanly,
// so speech recognition and the rest of the cockpit carry on).
export function preloadVoice() { if (!V.w) startVoice(); return V; }
let restarts = 0;
function startVoice() {
  let w;
  try { w = new Worker(new URL('./ttsWorker.js', import.meta.url), { type: 'module' }); } catch (e) { V.state = 'failed'; console.warn('radio voice', e); window.dispatchEvent(new Event('radio-voice-ready')); return; }
  V.w = w; V.state = 'loading'; V.threads = 1;
  let lastSign = performance.now();   // the worker's last sign of life while loading
  const failed = (msg) => {
    if (V.w !== w) return;
    console.warn('radio voice', msg);
    if (restarts < 1) {   // once more, from scratch (the download is cached by then)
      restarts++; clearInterval(dog); w.terminate(); V.w = null;
      const keep = [...V.jobs.entries()]; startVoice();
      for (const [id, j] of keep) V.w?.postMessage({ ...j.msg, id });
      return;
    }
    clearInterval(dog); V.state = 'failed'; V.step = String(msg);
    for (const j of V.jobs.values()) j.end('no voice'); V.jobs.clear();
    window.dispatchEvent(new Event('radio-voice-ready'));
  };
  const dog = setInterval(() => { if (V.state === 'loading' && performance.now() - lastSign > 150000) failed('voice stalled at: ' + V.step); else if (V.state !== 'loading') clearInterval(dog); }, 2000);
  w.onerror = (e) => { e.preventDefault?.(); failed(e.message || 'worker error'); };
  w.onmessage = (e) => {
    const m = e.data;
    if (m.type === 'step') { V.step = m.msg; lastSign = performance.now(); return; }
    if (m.type === 'progress') { V.pct = m.pct; lastSign = performance.now(); return; }
    if (m.type === 'ready') { V.state = 'ready'; V.rtf = m.rtf; V.threads = m.threads; window.dispatchEvent(new Event('radio-voice-ready')); return; }
    if (m.type === 'error' && m.id == null) { failed(m.msg); return; }
    const j = V.jobs.get(m.id); if (!j) return;
    if (m.type === 'chunk') { if (m.last) V.jobs.delete(m.id); j.chunk({ pcm: m.pcm, rate: m.rate, last: m.last, text: m.text }); if (m.last) j.end(null); return; }
    if (m.type === 'error') { V.jobs.delete(m.id); j.end(m.msg); }
  };
  w.postMessage({ type: 'init', base: TTS, threads: 1 });
  setTimeout(() => { if (V.state === 'loading') window.dispatchEvent(new Event('radio-voice-ready')); }, 45000);   // slow first download: speech recognition does not wait for ever
}
// speech for one transmission: chunk(c) for every phrase as it is made, end(err) once at the end
function speak(text, v, priority, stream, chunk, end) {
  if (!V.w || V.state === 'failed') { end('no voice'); return 0; }
  const id = ++V.seq, msg = { type: 'say', text: plain(text), voice: v.voice, speed: v.speed, priority, stream };
  V.jobs.set(id, { chunk, end, msg }); V.w.postMessage({ ...msg, id }); return id;
}
// the whole of it (background traffic): phrases, or null if it was dropped or failed
function utter(text, v, priority = 0) {
  return new Promise((res) => { const got = []; speak(text, v, priority, false, (c) => got.push(c), (err) => res(err ? null : got)); });
}
const cancelBackground = () => V.w?.postMessage({ type: 'cancel', below: 1 });
const within = (p, ms) => Promise.race([p, wait(Math.max(0, ms)).then(() => null)]);
const gapAfter = (t) => (/[.!?]$/.test(t || '') ? rnd(0.22, 0.36) : /[,;:]$/.test(t || '') ? rnd(0.09, 0.18) : rnd(0.04, 0.08));

export class RadioChatter {
  constructor(ctx, out) {
    this.ctx = ctx; this.flow = FLOW; this.gen = new AtcGen(this.flow);   // runway direction for this session
    preloadVoice();
    this.bus = ctx.createGain(); this.bus.gain.value = 0.7;   // (sits under the engines and the chimes; the LOUD SPKR and VHF knobs still go up to loud)
    // cockpit loudspeaker: small cone, a little boxy
    const spk = ctx.createBiquadFilter(); spk.type = 'peaking'; spk.frequency.value = 950; spk.Q.value = 0.9; spk.gain.value = 2.5;
    this.bus.connect(spk).connect(out);
    this.stations = {}; this.started = false;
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
      const st = this.stations[pos] = { pos, out, g: 0, atc: SESSION_VOICES[pos], hold: 0, next: null };
      this.run(st).catch((e) => console.warn('radio', e));
    }
  }
  async clear(st) { while (Date.now() < st.hold) await wait(150); }
  // you keyed the mic: background traffic waits, a transmission still going is cut off, its queued speech dropped
  holdFor(pos, ms) {
    this.start(); const st = this.stations[pos]; if (!st) return;
    st.hold = Date.now() + Math.min(ms, 30000);
    if (ms > 2000) { if (st.bg && st.bgUntil > this.ctx.currentTime) { st.bg.cut(); st.bg = null; } st.next = null; cancelBackground(); }
  }
  radioFor() { return { atc: { strength: rnd(0.8, 1), rate: rnd(0.985, 1.015) }, plt: { strength: Math.random() < 0.3 ? rnd(0.3, 0.65) : rnd(0.68, 1), rate: rnd(0.97, 1.035) } }; }
  toBuf(c) { const b = this.ctx.createBuffer(1, Math.max(1, c.pcm.length), c.rate); b.copyToChannel(c.pcm, 0); return b; }

  // ------------------------------------------------------------------ background traffic
  // one exchange, every line voiced in full before it plays (so there are no gaps inside it); a new voice per crew
  prepareExchange(st) {
    const ex = st.pos === 'ground' ? this.gen.ground() : this.gen.tower(), crew = crewVoice(ex.cs.grp);
    const lines = ex.lines.map(([who, text]) => ({ who, text, p: utter(text, who === 'atc' ? st.atc : crew, 0) }));
    return { lines, ready: Promise.all(lines.map((l) => l.p)) };
  }
  async run(st) {
    for (;;) {
      try {
        if (st.g <= 0 || V.state !== 'ready') { st.next = null; await wait(500); continue; }   // nobody listening, or no voice yet
        await this.clear(st);
        const ex = st.next || this.prepareExchange(st); st.next = null;
        const got = await within(ex.ready, 45000) || [];
        if (Date.now() < st.hold || !got[0]) { await wait(400); continue; }   // you keyed the mic meanwhile, or it was dropped
        st.next = this.prepareExchange(st);   // the next one is voiced while this one plays
        const radio = this.radioFor();
        for (let i = 0; i < ex.lines.length; i++) {
          await this.clear(st); if (st.next === null || !got[i]) break;   // you keyed the mic: the rest of this exchange is dropped
          const dur = this.speakBufs(st, got[i], radio[ex.lines[i].who], true);
          await wait(dur * 1000 + (i < ex.lines.length - 1 ? rnd(250, 900) : 0));
        }
      } catch (e) { console.warn('radio', e); await wait(1000); }
      await wait(Math.random() < 0.5 ? rnd(600, 2200) : rnd(2200, 8000));   // a busy frequency, now and then a lull
    }
  }
  speakBufs(st, chunks, who, background = false) {
    const k = this.carrier(st, who);
    chunks.forEach((c, i) => k.voice(this.toBuf(c), i < chunks.length - 1 ? gapAfter(c.text) : 0));
    const dur = k.end();
    if (background) { st.bg = k; st.bgUntil = this.ctx.currentTime + dur; }
    return dur;
  }

  // ------------------------------------------------------------------ the controller talking to you
  // Streamed at top priority: the carrier opens with the first phrase, later phrases follow as they are made (if one
  // is late, the carrier simply stays open a moment, as when a controller pauses). Nothing waits for ever.
  async atcSay(pos, text, thinkMs = 0) {
    this.start(); const st = this.stations[pos]; if (!st) return 0;
    st.hold = Date.now() + 25000; if (st.bg && st.bgUntil > this.ctx.currentTime) { st.bg.cut(); st.bg = null; }
    cancelBackground();
    const t0 = performance.now(), q = []; let done = false, wake = null;
    const poke = () => { const w = wake; wake = null; w?.(); };
    speak(text, st.atc, 2, true, (c) => { q.push(c); if (c.last) done = true; poke(); }, () => { done = true; poke(); });
    const next = (ms) => new Promise((r) => { if (q.length || done) { r(); return; } wake = r; setTimeout(r, ms); });
    await wait(thinkMs);   // the controller keying the mic; the voice is already being made
    while (!q.length && !done && performance.now() - t0 < 20000) await next(250);   // first visit: the voice may still be loading
    const firstMs = Math.round(performance.now() - t0 - thinkMs);
    if (!q.length) { this.timing = { failed: true, firstMs }; st.hold = Date.now() + 1500; return 0; }
    const k = this.carrier(st, { strength: rnd(0.85, 1), rate: rnd(0.99, 1.02) }); let n = 0;
    for (;;) {
      while (q.length) { const c = q.shift(); k.voice(this.toBuf(c), c.last ? 0 : gapAfter(c.text)); n++; }
      if (done) break;
      await next(200);
      if (!q.length && !done && this.ctx.currentTime > k.at() + 6) break;   // a phrase that never comes: the carrier drops
    }
    const dur = k.end();
    this.timing = { spokeAt: performance.now(), firstMs, chunks: n, seconds: +dur.toFixed(2), rtf: V.rtf };   // last reply, for testing
    st.hold = Date.now() + dur * 1000 + 2000;
    await wait(dur * 1000); return dur;
  }

  // a phrase the controller will start his replies with (your callsign), made ahead and kept by the voice
  prime(pos, text) { this.start(); const st = this.stations[pos]; if (st && text) speak(text, st.atc, 1, true, () => {}, () => {}); }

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
      at: () => cursor,   // where the next piece would start (audio clock)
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
