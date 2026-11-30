// Hears the pilot, entirely in the browser, in its own worker thread, on the processor alone (no graphics card):
//  - NVIDIA Parakeet TDT-CTC 110M (English; CTC branch, int8 ONNX from k2-fsa/sherpa-onnx) on onnxruntime-web, with
//    the NeMo log-mel front end written out here;
//  - a beam search over its word pieces with a language model (lm.json, tools/audio/atc/pack_ears.py): general English
//    (50,000 commonest words) mixed with aviation radio phrasing, so anything can be said, while callsigns, numbers,
//    the phonetic alphabet and radio phrases come out right. Words of the current flight (your callsign, destination,
//    squawk, runway: set by the controller logic) get an extra boost.
// Messages in:  {type:'init', ort, base} | {type:'stt', id, pcm (Float32Array, 16 kHz mono)} | {type:'context', words: {word: bonus}}
// Messages out: {type:'progress', pct} | {type:'ready'} | {type:'text', id, text} | {type:'error', id?, msg}
let ort, session, cfg, lm, boost = {};
const queue = []; let busy = false;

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
function idb(op, key, val) {   // the browser's own copy after the first visit; failure just means no cache
  return new Promise((res) => {
    try {
      const rq = indexedDB.open('a320-radio-ears', 1); rq.onupgradeneeded = () => rq.result.createObjectStore('f'); rq.onerror = () => res(null);
      rq.onsuccess = () => {
        try {
          const st = rq.result.transaction('f', op === 'get' ? 'readonly' : 'readwrite').objectStore('f');
          if (op === 'prune') { const r = st.getAllKeys(); r.onsuccess = () => { for (const k of r.result) if (k !== key) st.delete(k); res(true); }; r.onerror = () => res(null); return; }
          const r = op === 'get' ? st.get(key) : st.put(val, key); r.onsuccess = () => res(op === 'get' ? r.result || null : true); r.onerror = () => res(null);
        } catch { res(null); }
      };
    } catch { res(null); }
  });
}

async function init(ortUrl, base) {
  ort = await import(ortUrl); ort.env.wasm.wasmPaths = new URL('.', ortUrl).href; ort.env.wasm.numThreads = 1;   // one core on every browser (Safari can stall on several)
  cfg = await (await fetch(base + 'ears.json')).json();
  const lmP = fetch(base + 'lm.json').then((r) => r.json());
  const key = 'parakeet-' + cfg.bytes; idb('prune', key);   // older recognisers' files are removed
  let model = await idb('get', key);
  if (!model) {
    let got = 0;
    const ps = await Promise.all([...Array(cfg.parts).keys()].map(async (i) => { const b = await bytes(`${base}ears.${i}.txt`); self.postMessage({ type: 'progress', pct: Math.min(99, Math.round((++got / cfg.parts) * 100)) }); return b; }));
    model = new Uint8Array(cfg.bytes); let o = 0; for (const p of ps) { model.set(p, o); o += p.length; }
    idb('put', key, model);
  }
  session = await ort.InferenceSession.create(model, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
  model = null;
  buildLM(await lmP); buildFront();
  try { await stt({ id: 0, pcm: new Float32Array(16000), silent: true }); } catch { /* warm-up only */ }   // the first run is slow: do it now
  self.postMessage({ type: 'ready' }); pump();
}

// ------------------------------------------------------------------ front end: NeMo log-mel, 80 bands
// pre-emphasis 0.97, 25 ms Hann window (symmetric, 400) in a 512-point FFT, 10 ms hop, centred, power spectrum,
// Slaney mel filters 0-8 kHz, natural log (+2^-24), then each band normalised to zero mean, unit deviation.
const NFFT = 512, HOP = 160, WIN = 400, BINS = 257, MELS = 80;
let HANN, FB, REV, CS, SN;
function buildFront() {
  HANN = new Float32Array(NFFT); const off = (NFFT - WIN) >> 1;
  for (let n = 0; n < WIN; n++) HANN[off + n] = 0.5 - 0.5 * Math.cos((2 * Math.PI * n) / (WIN - 1));
  const hz2mel = (f) => (f < 1000 ? f / (200 / 3) : 15 + Math.log(f / 1000) / (Math.log(6.4) / 27));
  const mel2hz = (m) => (m < 15 ? (m * 200) / 3 : 1000 * Math.exp((m - 15) * (Math.log(6.4) / 27)));
  const pts = Array.from({ length: MELS + 2 }, (_, i) => mel2hz((hz2mel(8000) * i) / (MELS + 1)));
  FB = new Float32Array(MELS * BINS);
  for (let m = 0; m < MELS; m++) {
    const lo = pts[m], c = pts[m + 1], hi = pts[m + 2], norm = 2 / (hi - lo);
    for (let k = 0; k < BINS; k++) { const f = (k * 8000) / (BINS - 1); FB[m * BINS + k] = Math.max(0, Math.min((f - lo) / (c - lo), (hi - f) / (hi - c))) * norm; }
  }
  const bits = 9; REV = new Uint16Array(NFFT); for (let i = 0; i < NFFT; i++) { let r = 0; for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b); REV[i] = r; }
  CS = new Float64Array(NFFT / 2); SN = new Float64Array(NFFT / 2); for (let i = 0; i < NFFT / 2; i++) { CS[i] = Math.cos((2 * Math.PI * i) / NFFT); SN[i] = -Math.sin((2 * Math.PI * i) / NFFT); }
}
function fft(re, im) {   // in place, radix 2
  for (let i = 0; i < NFFT; i++) { const j = REV[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
  for (let size = 2; size <= NFFT; size <<= 1) {
    const half = size >> 1, step = NFFT / size;
    for (let i = 0; i < NFFT; i += size) for (let j = 0; j < half; j++) {
      const k = j * step, a = i + j, b = a + half, tr = re[b] * CS[k] - im[b] * SN[k], ti = re[b] * SN[k] + im[b] * CS[k];
      re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
    }
  }
}
function features(pcm) {
  const L = pcm.length, x = new Float64Array(L + NFFT);   // pre-emphasised, padded by half a frame each side
  for (let i = 0; i < L; i++) x[NFFT / 2 + i] = i ? pcm[i] - 0.97 * pcm[i - 1] : pcm[0];
  const T = Math.max(2, 1 + Math.floor(L / HOP)), out = new Float32Array(MELS * T), re = new Float64Array(NFFT), im = new Float64Array(NFFT), pw = new Float64Array(BINS);
  for (let t = 0; t < T; t++) {
    for (let n = 0; n < NFFT; n++) { re[n] = (x[t * HOP + n] || 0) * HANN[n]; im[n] = 0; }
    fft(re, im); for (let k = 0; k < BINS; k++) pw[k] = re[k] * re[k] + im[k] * im[k];
    for (let m = 0; m < MELS; m++) { let s = 0; const o = m * BINS; for (let k = 0; k < BINS; k++) s += FB[o + k] * pw[k]; out[m * T + t] = Math.log(s + 5.960464477539063e-8); }
  }
  for (let m = 0; m < MELS; m++) {
    let mu = 0; for (let t = 0; t < T; t++) mu += out[m * T + t]; mu /= T;
    let v = 0; for (let t = 0; t < T; t++) { const d = out[m * T + t] - mu; v += d * d; }
    const sd = Math.sqrt(v / (T - 1)) + 1e-5; for (let t = 0; t < T; t++) out[m * T + t] = (out[m * T + t] - mu) / sd;
  }
  return { data: out, T };
}

// ------------------------------------------------------------------ language model
let W, UNI, BI, PRE, START, PIECE, PUNCT, TOK;
function buildLM(j) {
  lm = j; W = new Map(j.words.map((w, i) => [w, i])); UNI = Float32Array.from(j.uni);
  BI = new Map();
  for (const r of j.bi) { const m = new Map(); for (let i = 3; i < r.length; i += 2) m.set(r[i], r[i + 1]); BI.set(r[0], { c: r[1], lam: Math.min(j.lam, r[1] / (r[1] + r[2])), m }); }
  PRE = new Map();   // every beginning of a known word -> the best that word can score (the search looks ahead with it)
  j.words.forEach((w, i) => { const u = UNI[i]; for (let k = 1; k <= w.length; k++) { const p = w.slice(0, k), v = PRE.get(p); if (v === undefined || v < u) PRE.set(p, u); } });
  TOK = cfg.tokens; START = TOK.map((t) => t.startsWith('▁')); PIECE = TOK.map((t) => t.replace('▁', '').toLowerCase());
  PUNCT = TOK.map((t) => ['.', ',', '?'].includes(t.replace('▁', '')));
}
const OOVU = () => Math.log(1 - lm.mu) + lm.oov;
function logp(prev, w) {
  const i = W.get(w), u = i === undefined ? OOVU() : UNI[i], c = BI.get(prev);
  if (!c) return u;
  return Math.log(c.lam * ((i === undefined ? 0 : c.m.get(i) || 0) / c.c) + (1 - c.lam) * Math.exp(u));
}
const wordScore = (prev, w) => (w ? lm.alpha * logp(prev, w) + lm.beta + (boost[w] || 0) : 0);
const look = (part) => { if (!part) return 0; const v = PRE.get(part); return lm.alpha * (v === undefined ? lm.oov : v) + lm.beta; };
const idOf = (w) => { const i = W.get(w); return i === undefined ? -2 : i; };   // -2: a word with no aviation context
const lse = (a, b) => (a === -Infinity ? b : b === -Infinity ? a : Math.max(a, b) + Math.log1p(Math.exp(-Math.abs(a - b))));

// ------------------------------------------------------------------ CTC prefix beam search
function decode(lp, T, V) {
  const blank = cfg.blank, beamN = lm.beam, PRUNE = 10, TOPK = 12;
  let beams = new Map([['', { pb: 0, pnb: -Infinity, lm: 0, prev: -1, part: '', last: -1, text: '' }]]);
  const top = new Int32Array(TOPK);
  for (let t = 0; t < T; t++) {
    const o = t * V;
    let n = 0; top.fill(-1);   // the best few pieces of this frame
    for (let k = 1; k < V; k++) {
      const v = lp[o + k]; if (n < TOPK) { let i = n++; while (i > 0 && lp[o + top[i - 1]] < v) { top[i] = top[i - 1]; i--; } top[i] = k; continue; }
      if (v <= lp[o + top[TOPK - 1]]) continue;
      let i = TOPK - 1; while (i > 0 && lp[o + top[i - 1]] < v) { top[i] = top[i - 1]; i--; } top[i] = k;
    }
    const mx = lp[o + top[0]], next = new Map();
    const get = (key, src, tok) => {
      let e = next.get(key); if (e) return e;
      if (tok < 0) e = { pb: -Infinity, pnb: -Infinity, lm: src.lm, prev: src.prev, part: src.part, last: src.last, text: src.text };
      else {
        let { lm: s, prev, part, text } = src;
        if (PUNCT[tok]) { s += wordScore(prev, part); if (part) prev = idOf(part); part = ''; text += TOK[tok].replace('▁', ''); }
        else if (START[tok]) { s += wordScore(prev, part); if (part) prev = idOf(part); part = PIECE[tok]; text += ' ' + TOK[tok].slice(1); }
        else { part += PIECE[tok]; text += TOK[tok]; }
        e = { pb: -Infinity, pnb: -Infinity, lm: s, prev, part, last: tok, text };
      }
      next.set(key, e); return e;
    };
    for (const [key, b] of beams) {
      const tot = lse(b.pb, b.pnb);
      for (let i = 0; i < TOPK; i++) {
        const k = top[i]; if (k < 0) break; const p = lp[o + k]; if (p < mx - PRUNE) break;
        if (k === blank) { const e = get(key, b, -1); e.pb = lse(e.pb, tot + p); }
        else if (k === b.last) {
          const e = get(key, b, -1); e.pnb = lse(e.pnb, b.pnb + p);   // the same piece held: collapsed
          const e2 = get(key + ',' + k, b, k); e2.pnb = lse(e2.pnb, b.pb + p);   // the same piece again after a gap
        } else { const e = get(key + ',' + k, b, k); e.pnb = lse(e.pnb, tot + p); }
      }
    }
    beams = new Map([...next].map(([k, e]) => [k, e, lse(e.pb, e.pnb) + e.lm + look(e.part)]).sort((a, b) => b[2] - a[2]).slice(0, beamN).map(([k, e]) => [k, e]));
  }
  let best = null, bs = -Infinity;
  for (const b of beams.values()) { const s = lse(b.pb, b.pnb) + b.lm + wordScore(b.prev, b.part); if (s > bs) { bs = s; best = b; } }
  return (best?.text || '').replace(/\s+/g, ' ').trim();
}

async function stt({ id, pcm, silent }) {
  const f = features(pcm);
  const r = await session.run({ audio_signal: new ort.Tensor('float32', f.data, [1, MELS, f.T]), length: new ort.Tensor('int64', BigInt64Array.from([BigInt(f.T)]), [1]) });
  const out = r.logprobs, [, T, V] = out.dims, text = decode(out.data, T, V);
  if (!silent) self.postMessage({ type: 'text', id, text });
  return text;
}

async function pump() {
  if (busy) return; busy = true;
  while (queue.length) { const m = queue.shift(); try { await stt(m); } catch (e) { self.postMessage({ type: 'error', id: m.id, msg: String(e?.message || e) }); } }
  busy = false;
}
self.onmessage = (e) => {
  const m = e.data;
  if (m.type === 'init') init(m.ort, m.base).catch((err) => self.postMessage({ type: 'error', msg: String(err?.message || err) }));
  else if (m.type === 'context') boost = m.words || {};
  else if (m.type === 'stt') { queue.push(m); if (session && lm) pump(); }
};
