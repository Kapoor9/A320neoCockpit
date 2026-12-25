// The radio voice, running in the browser: Piper "en_GB-vctk-medium" (VITS, 109 real speakers of many accents;
// Piper is MIT, the VCTK recordings CC BY 4.0) on onnxruntime-web (WebAssembly, no graphics card needed), English
// phonemes from eSpeak NG (phonemizer.js). It is light enough to speak several times faster than real time on one
// core of an ordinary laptop, so it can say anything, made up on the spot. A voice is a blend of two speakers
// (packed with the speaker as an input vector: tools/audio/atc/pack_piper.py), so there is no end of different people.
//
// Text is spoken in phrases (split at its punctuation) and every phrase is posted as soon as it is ready, so a reply
// starts playing while the rest is still being made. Jobs have a priority (2: the controller answering you, 0:
// background traffic, 1: a phrase made ahead, your callsign); a higher one goes first, also in between the phrases of
// a lower one already started.
// Messages in:  {type:'init', base, threads} | {type:'say', id, text, voice:{a, b, w}, speed, priority, stream}
//               {type:'cancel', below}   (queued jobs under that priority are dropped)
// Messages out: {type:'step'|'progress'} while loading | {type:'ready', rtf, threads} | {type:'error', msg} (loading)
//               {type:'chunk', id, seq, last, pcm (Float32Array), rate, text} | {type:'error', id, msg}
async function bytes(url) {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(url); if (!r.ok) throw new Error(url + ' ' + r.status);
      const s = (await r.text()).trim();
      if (Uint8Array.fromBase64) return Uint8Array.fromBase64(s);
      const bin = atob(s), u = new Uint8Array(bin.length); for (let j = 0; j < bin.length; j++) u[j] = bin.charCodeAt(j); return u;
    } catch (e) { if (i >= 2) throw e; await new Promise((r) => setTimeout(r, 800 * (i + 1))); }
  }
}
// IndexedDB: one store of byte arrays; any failure (private mode, quota) just means no cache
function idb(op, key, val) {
  return new Promise((res) => {
    try {
      const rq = indexedDB.open('a320-radio-voice', 1);
      rq.onupgradeneeded = () => rq.result.createObjectStore('f');
      rq.onerror = () => res(null);
      rq.onsuccess = () => {
        try {
          const tx = rq.result.transaction('f', op === 'get' ? 'readonly' : 'readwrite'), st = tx.objectStore('f');
          if (op === 'prune') {   // older voice files (an earlier model) are removed: only `key` is kept
            const r = st.getAllKeys(); r.onsuccess = () => { for (const k of r.result) if (!String(k).startsWith(key)) st.delete(k); res(true); }; r.onerror = () => res(null); return;
          }
          const r = op === 'get' ? st.get(key) : st.put(val, key);
          r.onsuccess = () => res(op === 'get' ? r.result || null : true); r.onerror = () => res(null);
        } catch { res(null); }
      };
    } catch { res(null); }
  });
}

let ort, phonemize, session, cfg, spk, rtf = 3;
const step = (msg) => self.postMessage({ type: 'step', msg });   // loading stages, for the self-test page
const timeout = (p, ms, what) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(what + ' timed out')), ms))]);

async function init(base, threads) {
  step('worker started');
  ort = await import(base + 'ort.wasm.min.mjs'); step('runtime loaded');
  ({ phonemize } = await import(base + 'phonemizer.js')); step('phonemizer loaded');
  ort.env.wasm.wasmPaths = base; ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.max(1, threads || 1) : 1;
  cfg = await (await fetch(base + 'voice.json')).json();
  // kept in the browser's own storage after the first visit: later visits skip the download
  const key = 'piper-vctk-' + cfg.bytes;
  idb('prune', key);
  let model = await idb('get', key), sb = await idb('get', key + '-spk');
  step(model && sb ? 'voice from browser cache' : 'downloading voice');
  if (!model || !sb) {
    let done = 0;
    const parts = await Promise.all([...Array(cfg.parts).keys()].map(async (i) => { const b = await bytes(base + 'voice.part' + i + '.txt'); self.postMessage({ type: 'progress', pct: Math.round((++done / cfg.parts) * 100) }); return b; }));
    model = new Uint8Array(cfg.bytes); let o = 0; for (const p of parts) { model.set(p, o); o += p.length; }
    sb = await bytes(base + 'speakers.txt');
    idb('put', key, model); idb('put', key + '-spk', sb);
  }
  spk = new Float32Array(sb.buffer.slice(sb.byteOffset, sb.byteOffset + sb.byteLength));
  step('creating session, ' + ort.env.wasm.numThreads + ' thread(s)');
  session = await ort.InferenceSession.create(model, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
  model = null;
  step('session ready, warming up');
  // first speech: if it does not finish in time (Safari can stall on several cores), the page restarts on one core
  try {
    await timeout(synth('Roger.', vec({ a: 'p376' }), 1), 15000, 'warm-up');
    const t = performance.now(), a = await synth('Indigo two four five, cleared to Mumbai.', vec({ a: 'p251' }), 1);
    rtf = a.length / cfg.rate / ((performance.now() - t) / 1000);
  } catch (e) { self.postMessage({ type: 'error', msg: 'warmup-stalled', threads: ort.env.wasm.numThreads }); return; }
  step('first speech ok, ' + rtf.toFixed(1) + 'x real time');
  self.postMessage({ type: 'ready', rtf, threads: ort.env.wasm.numThreads }); pump();
}

// ------------------------------------------------------------------ text -> phoneme ids -> audio
const vecCache = new Map();
function vec(v) {   // the speaker vector: w * A + (1 - w) * B
  const k = v.a + '|' + (v.b || '') + '|' + (v.w ?? 1); let g = vecCache.get(k); if (g) return g;
  const d = cfg.dim, A = cfg.speakers[v.a] ?? 0, B = cfg.speakers[v.b] ?? A, w = v.b ? v.w ?? 1 : 1;
  g = new Float32Array(d); for (let i = 0; i < d; i++) g[i] = w * spk[A * d + i] + (1 - w) * spk[B * d + i];
  vecCache.set(k, g); return g;
}
// names in capitals (fixes like PARVA) are read as words, not spelt; letters meant to be spelt are written apart (Q N H)
const tidy = (t) => String(t).replace(/[‹›]/g, '').replace(/\b([A-Z])([A-Z]{3,})\b/g, (_, a, b) => a + b.toLowerCase()).replace(/\s+/g, ' ').trim();
async function phonemes(text) {
  let out = '';
  for (const p of text.split(/(\s*[;:,.!?]+\s*)/)) {
    if (!p) continue;
    if (/^\s*[;:,.!?]+\s*$/.test(p)) out += p.trim()[0] + ' ';
    else out += (await phonemize(p, cfg.lang)).join(' ');
  }
  return out.trim();
}
async function synth(text, g, speed) {
  const ph = await phonemes(tidy(text)), M = cfg.ids, pad = M._[0];
  const ids = [M['^'][0], pad]; for (const ch of ph) { const v = M[ch]; if (v) ids.push(v[0], pad); } ids.push(M.$[0]);
  const r = await session.run({
    input: new ort.Tensor('int64', BigInt64Array.from(ids, BigInt), [1, ids.length]),
    input_lengths: new ort.Tensor('int64', BigInt64Array.from([BigInt(ids.length)]), [1]),
    scales: new ort.Tensor('float32', Float32Array.from([0.6, speed || 1, 0.75]), [3]),   // variation, pace, rhythm
    g: new ort.Tensor('float32', g, [1, cfg.dim]),
  });
  return r.output.data;
}
// silence at either end trimmed (the radio sets the pauses), level evened out over the voiced part
function finish(a) {
  const W = 220; let peak = 0; for (let i = 0; i < a.length; i++) peak = Math.max(peak, Math.abs(a[i]));
  if (!peak) return new Float32Array(0);
  const th = peak * 0.035, voiced = []; let e = 0, n = 0;
  for (let i = 0; i + W <= a.length; i += W) { let m = 0, s = 0; for (let j = i; j < i + W; j++) { m = Math.max(m, Math.abs(a[j])); s += a[j] * a[j]; } if (m > th) { voiced.push(i); e += s; n += W; } }
  if (!voiced.length) return new Float32Array(0);
  const s0 = Math.max(0, voiced[0] - 330), s1 = Math.min(a.length, voiced[voiced.length - 1] + W + 880);
  const gain = Math.min(5, 0.09 / Math.sqrt(e / n)), out = new Float32Array(s1 - s0);
  for (let i = 0; i < out.length; i++) out[i] = Math.max(-1, Math.min(1, a[s0 + i] * gain));
  const f = Math.min(88, out.length >> 2); for (let i = 0; i < f; i++) { out[i] *= i / f; out[out.length - 1 - i] *= i / f; }
  return out;
}
// phrases at the punctuation; tiny ones go with the next. Streamed speech starts with one phrase, then takes bigger
// steps as far as this machine's speed allows (each step is made while the one before it plays).
function chunks(text, stream) {
  const ph = (tidy(text).match(/[^,;:.!?]+[,;:.!?]*/g) || []).map((p) => p.trim()).filter(Boolean), out = [];
  const words = (s) => s.split(/\s+/).length;
  for (const p of ph) { const last = out[out.length - 1]; if (last && words(last) < 3) out[out.length - 1] = last + ' ' + p; else out.push(p); }
  const budget = Math.max(3, Math.min(16, Math.round(6 * rtf)));
  const res = []; let cur = '', limit = stream ? 0 : budget;
  for (const p of out) {
    if (cur && words(cur) + words(p) > limit) { res.push(cur); limit = stream ? Math.min(16, Math.max(words(cur), Math.round(words(cur) * rtf * 0.6))) : budget; cur = p; }
    else cur = cur ? cur + ' ' + p : p;
  }
  if (cur) res.push(cur);
  return res;
}

// ------------------------------------------------------------------ the queue
const jobs = [], made = new Map(); let busy = false;   // made: phrases of replies to you, kept (your callsign, mostly: a reply starts at once)
async function pump() {
  if (busy || !session) return; busy = true;
  try {
    while (jobs.length) {
      const job = jobs[0], text = job.parts[job.i], key = job.vk + '|' + text;
      if (!job.g) job.g = vec(job.v);
      let pcm = job.priority >= 1 ? made.get(key) : null;
      if (pcm) pcm = pcm.slice();
      else {
        try {
          const t = performance.now(), raw = await timeout(synth(text, job.g, job.speed), 30000, 'speech');
          const r = raw.length / cfg.rate / Math.max(0.05, (performance.now() - t) / 1000); rtf = rtf * 0.8 + r * 0.2;
          pcm = finish(raw);
        } catch (e) { pcm = null; self.postMessage({ type: 'error', id: job.id, msg: String(e?.message || e) }); }
        if (pcm && job.priority >= 1) { made.set(key, pcm.slice()); if (made.size > 60) made.delete(made.keys().next().value); }
      }
      const at = jobs.indexOf(job); if (at < 0) continue;   // dropped while it was being spoken (a reply that came in meanwhile only moved ahead of it)
      if (!pcm) { jobs.splice(at, 1); continue; }
      job.i++; const last = job.i >= job.parts.length; if (last) jobs.splice(at, 1);
      self.postMessage({ type: 'chunk', id: job.id, seq: job.i - 1, last, pcm, rate: cfg.rate, text }, [pcm.buffer]);
    }
  } finally { busy = false; }
}

self.onmessage = (e) => {
  const m = e.data;
  if (m.type === 'init') init(m.base, m.threads).catch((err) => self.postMessage({ type: 'error', msg: String(err?.message || err) }));
  else if (m.type === 'say') {
    const priority = +m.priority || 0, v = m.voice || { a: 'p376' };
    const job = { id: m.id, priority, parts: chunks(m.text, m.stream), i: 0, g: null, speed: m.speed || 1, vk: v.a + v.b + (v.w ?? 1) + '|' + (m.speed || 1) };
    if (!job.parts.length) { self.postMessage({ type: 'error', id: m.id, msg: 'empty' }); return; }
    if (cfg) job.g = vec(v); else job.v = v;
    // higher priority first; equal keeps its order. A job already started keeps its place at the front only against
    // equal or lower priority.
    const i = jobs.findIndex((q) => q.priority < priority); jobs.splice(i < 0 ? jobs.length : i, 0, job);
    // phrases already made (your callsign) go out at once, even while a background phrase is still being made
    while (priority >= 1 && job.i < job.parts.length) {
      const c = made.get(job.vk + '|' + job.parts[job.i]); if (!c) break;
      const pcm = c.slice(), last = ++job.i >= job.parts.length; if (last) jobs.splice(jobs.indexOf(job), 1);
      self.postMessage({ type: 'chunk', id: job.id, seq: job.i - 1, last, pcm, rate: cfg?.rate || 22050, text: job.parts[job.i - 1] }, [pcm.buffer]);
    }
    pump();
  } else if (m.type === 'cancel') {
    const below = m.below ?? 1;
    for (let i = jobs.length - 1; i >= 0; i--) if (jobs[i].priority < below) { self.postMessage({ type: 'error', id: jobs[i].id, msg: 'cancelled' }); jobs.splice(i, 1); }
  }
};
