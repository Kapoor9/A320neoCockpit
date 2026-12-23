// Hears the pilot, entirely in the browser, in its own worker thread, on the processor alone (no graphics card). Two
// models, both on onnxruntime-web with the NeMo log-mel front end written out here:
//  - the good one: NVIDIA Parakeet Unified 0.6B (English, transducer, int8 ONNX by k2-fsa/sherpa-onnx), 663 MB, fetched
//    once from Hugging Face in the background (in pieces, so a broken download carries on) and kept by the browser;
//  - the starter: NVIDIA Parakeet TDT-CTC 110M (CTC branch) from this site, used until the good one is ready, or for
//    good on devices without the memory for it;
//  - a beam search over its word pieces with a language model (lm.json, tools/audio/atc/pack_ears.py): general English
//    (50,000 commonest words) mixed with aviation radio phrasing, so anything can be said, while callsigns, numbers,
//    the phonetic alphabet and radio phrases come out right. Words of the current flight (your callsign, destination,
//    squawk, runway: set by the controller logic) get an extra boost.
// Messages in:  {type:'init', ort, base} | {type:'stt', id, pcm (Float32Array, 16 kHz mono)} | {type:'context', words: {word: bonus}}
// Messages out: {type:'progress', pct} | {type:'ready'} | {type:'text', id, text} | {type:'error', id?, msg}
let ort, session, cfg, lm, boost = {}, pro = null;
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

async function init(ortUrl, base, proUrl) {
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
  if (proUrl) loadPro(proUrl, base + 'lm-pro.json').catch((e) => self.postMessage({ type: 'pro', state: 'failed', msg: String(e?.message || e) }));
}

// ------------------------------------------------------------------ front end: NeMo log-mel, 80 bands
// pre-emphasis 0.97, 25 ms Hann window (symmetric, 400) in a 512-point FFT, 10 ms hop, centred, power spectrum,
// Slaney mel filters 0-8 kHz, natural log (+2^-24), then each band normalised to zero mean, unit deviation.
const NFFT = 512, HOP = 160, WIN = 400, BINS = 257;
let HANN, REV, CS, SN; const FBS = {};
function melBank(MELS) {
  if (FBS[MELS]) return FBS[MELS];
  const hz2mel = (f) => (f < 1000 ? f / (200 / 3) : 15 + Math.log(f / 1000) / (Math.log(6.4) / 27));
  const mel2hz = (m) => (m < 15 ? (m * 200) / 3 : 1000 * Math.exp((m - 15) * (Math.log(6.4) / 27)));
  const pts = Array.from({ length: MELS + 2 }, (_, i) => mel2hz((hz2mel(8000) * i) / (MELS + 1)));
  const FB = new Float32Array(MELS * BINS);
  for (let m = 0; m < MELS; m++) {
    const lo = pts[m], c = pts[m + 1], hi = pts[m + 2], norm = 2 / (hi - lo);
    for (let k = 0; k < BINS; k++) { const f = (k * 8000) / (BINS - 1); FB[m * BINS + k] = Math.max(0, Math.min((f - lo) / (c - lo), (hi - f) / (hi - c))) * norm; }
  }
  return (FBS[MELS] = FB);
}
function buildFront() {
  HANN = new Float32Array(NFFT); const off = (NFFT - WIN) >> 1;
  for (let n = 0; n < WIN; n++) HANN[off + n] = 0.5 - 0.5 * Math.cos((2 * Math.PI * n) / (WIN - 1));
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
function features(pcm, MELS) {
  const FB = melBank(MELS);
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

// ------------------------------------------------------------------ the good model: Parakeet Unified 0.6B
// fetched in 16 MB pieces, four at a time, each kept in the browser's cache as it lands: a closed tab or a dropped
// connection costs one piece, and every later visit reads it from disk
async function big(url, size, note) {
  const P = 16 << 20, n = Math.ceil(size / P), out = new Uint8Array(size); let store = null; try { store = await caches.open('a320-ears-pro'); } catch { /* no cache: it still works, but is fetched each visit */ }
  let next = 0;
  await Promise.all([0, 1, 2, 3].map(async () => {
    while (next < n) {
      const i = next++, a = i * P, z = Math.min(size, a + P), key = `${url}?part=${i}`;
      for (let k = 0; ; k++) {
        try {
          let buf = null; const hit = store && await store.match(key); if (hit) buf = await hit.arrayBuffer();
          if (!buf || buf.byteLength !== z - a) {
            const q = await fetch(url, { headers: { Range: `bytes=${a}-${z - 1}` } }); if (!q.ok) throw new Error('model ' + q.status);
            buf = await q.arrayBuffer(); if (buf.byteLength === size) buf = buf.slice(a, z); if (buf.byteLength !== z - a) throw new Error('model piece cut short');
            if (store) try { await store.put(key, new Response(buf.slice(0))); } catch { store = null; /* disk full */ }
          }
          out.set(new Uint8Array(buf), a); note(z - a); break;
        } catch (e) { if (k >= 4) throw e; await new Promise((r) => setTimeout(r, 1500 * (k + 1))); }
      }
    }
  }));
  return out;
}
const SIZES = { encoder: 654040552, decoder: 7257753, joiner: 1735860 };
async function loadPro(base, lmPro) {
  const tot = SIZES.encoder + SIZES.decoder + SIZES.joiner; let got = 0, last = -1;
  const note = (b) => { got += b; const p = Math.floor((got / tot) * 100); if (p !== last) { last = p; self.postMessage({ type: 'pro', state: 'loading', pct: p }); } };
  const opt = { executionProviders: ['wasm'], graphOptimizationLevel: 'all' }, S = {};
  const toks = (await (await fetch(base + 'tokens.txt')).text()).split('\n').filter(Boolean).map((l) => l.slice(0, l.lastIndexOf(' ')));
  for (const k of ['decoder', 'joiner', 'encoder']) S[k] = await ort.InferenceSession.create(await big(`${base}${k}.int8.onnx`, SIZES[k], note), opt);
  const T = toks.map((t) => { const p = t.replace('▁', ''); return { start: t.startsWith('▁'), piece: p.toLowerCase(), raw: p, digit: /^\d$/.test(p) ? DIGW[+p] : null, punct: /^[^a-zA-Z0-9']+$/.test(p) }; });
  const P = { ...S, T, blank: toks.length - 1 };
  buildLM(await (await fetch(lmPro)).json());
  await runPro(P, new Float32Array(16000));   // warm-up
  const old = session; pro = P; try { await old?.release?.(); } catch { /* freed later */ }
  self.postMessage({ type: 'pro', state: 'ready' });
}
const DIGW = 'zero one two three four five six seven eight nine'.split(' ');
const PRO = { alpha: 0.12, beta: 0.85, beam: 5, sym: 4, top: 8, prune: 7 };
const hearPro = (pcm) => runPro(pro, pcm);
// Transducer beam search, frame by frame: each reading may add up to a few pieces in a frame before moving on. The
// language model scores whole words as they finish (numbers written "456" count as the spoken digits), with a look
// ahead inside the word, so names, places and radio phrases win over sound-alikes but anything can still be said.
async function runPro(P, pcm) {
  const M = 128, f = features(pcm, M), { alpha, beta, beam, sym, top, prune } = PRO, V = P.blank + 1, H = 640;
  const enc = await P.encoder.run({ audio_signal: new ort.Tensor('float32', f.data, [1, M, f.T]), length: new ort.Tensor('int64', BigInt64Array.from([BigInt(f.T)]), [1]) });
  const E = enc.outputs.data, D = enc.outputs.dims[1], F = enc.outputs.dims[2], N = Math.min(F, Number(enc.encoded_lengths.data[0]));
  const ws = (prev, w) => (w ? alpha * logp(prev, w) + beta + (boost[w] || 0) * 0.5 : 0);
  const la = (part) => { if (!part) return 0; const v = PRE.get(part); return alpha * (v === undefined ? lm.oov : v) + beta; };
  const step = async (hs) => {   // the prediction network after each new piece
    const n = hs.length, tg = Int32Array.from(hs.map((h) => h.last)), a = new Float32Array(2 * n * H), b = new Float32Array(2 * n * H);
    hs.forEach((h, i) => { for (let l = 0; l < 2; l++) { if (h.s0) { a.set(h.s0.subarray(l * H, (l + 1) * H), (l * n + i) * H); b.set(h.s1.subarray(l * H, (l + 1) * H), (l * n + i) * H); } } });
    for (let i = 0; i < n; i++) {   // (this export takes one reading at a time)
      const pick = (x) => { const o = new Float32Array(2 * H); for (let l = 0; l < 2; l++) o.set(x.subarray((l * n + i) * H, (l * n + i + 1) * H), l * H); return o; };
      const r = await P.decoder.run({ targets: new ort.Tensor('int32', tg.slice(i, i + 1), [1, 1]), target_length: new ort.Tensor('int32', Int32Array.from([1]), [1]), 'states.1': new ort.Tensor('float32', pick(a), [2, 1, H]), 'onnx::Slice_3': new ort.Tensor('float32', pick(b), [2, 1, H]) });
      hs[i].out = r.outputs.data; hs[i].s0 = r.states.data; hs[i].s1 = r['162'].data;
    }
  };
  const h0 = { key: '', am: 0, lm: 0, prev: -1, part: '', last: P.blank, text: '', s0: null, s1: null }; await step([h0]);
  let B = [h0]; const fr = new Float32Array(D), val = (h) => h.am + h.lm + la(h.part);
  for (let t = 0; t < N; t++) {
    for (let d = 0; d < D; d++) fr[d] = E[d * F + t];
    const done = new Map(); let A = B;
    for (let k = 0; k <= sym && A.length; k++) {
      const n = A.length, dc = new Float32Array(n * H); A.forEach((h, i) => dc.set(h.out, i * H));
      const en = new Float32Array(n * D); for (let i = 0; i < n; i++) en.set(fr, i * D);
      const J = (await P.joiner.run({ encoder_outputs: new ort.Tensor('float32', en, [n, D, 1]), decoder_outputs: new ort.Tensor('float32', dc, [n, H, 1]) })).outputs.data, C = [];
      for (let i = 0; i < n; i++) {
        const h = A[i], o = i * V; let mx = -Infinity; for (let v = 0; v < V; v++) if (J[o + v] > mx) mx = J[o + v];
        let z = 0; for (let v = 0; v < V; v++) z += Math.exp(J[o + v] - mx); const Z = mx + Math.log(z);
        const e = { ...h, am: h.am + J[o + P.blank] - Z }, q = done.get(h.key); if (!q) done.set(h.key, e); else q.am = lse(q.am, e.am);
        if (k === sym) continue;
        for (let v = 0; v < V; v++) { const p = J[o + v] - Z; if (v !== P.blank && p > -prune) C.push([h, v, p]); }
      }
      C.sort((x, y) => y[0].am + y[2] - x[0].am - x[2]); C.length = Math.min(C.length, beam * top);
      const fresh = C.map(([h, v, p]) => {
        const T = P.T[v]; let { lm: s, prev, part, text } = h;
        if (T.start || T.digit || T.punct) { s += ws(prev, part); if (part) prev = idOf(part); part = ''; }
        if (T.digit) { s += ws(prev, T.digit); prev = idOf(T.digit); } else if (!T.punct) part += T.piece;
        text += (T.start ? ' ' : '') + T.raw;
        return { key: h.key + ',' + v, am: h.am + p, lm: s, prev, part, last: v, text, s0: h.s0, s1: h.s1 };
      });
      const floor = [...done.values()].map(val).sort((x, y) => y - x)[beam - 1] ?? -Infinity;
      A = fresh.map((h) => [h, val(h)]).filter((x) => x[1] > floor).sort((x, y) => y[1] - x[1]).slice(0, beam).map((x) => x[0]);
      if (A.length) await step(A);
    }
    B = [...done.values()].map((h) => [h, val(h)]).sort((x, y) => y[1] - x[1]).slice(0, beam).map((x) => x[0]);
  }
  let best = null, bs = -Infinity; for (const h of B) { const v = h.am + h.lm + ws(h.prev, h.part); if (v > bs) { bs = v; best = h; } }
  return tidy(best?.text || '');
}
// spacing and the few radio words that come out as sound-alikes: "JetBlue456" -> "JetBlue 456", "129er" -> "129"
const tidy = (t) => t.replace(/([a-z])(\d)/gi, '$1 $2').replace(/(\d)\s?(?:er|a)\b/gi, '$1').replace(/(\d) ?- ?(?=\d)/g, '$1 ')
  .replace(/\bin(?: the| de)?[ -](?:da?i[ae]?go|dago|dig[eo]|i go|the go|dagger)\b(?=[ ,]*(?:\d|zero|one|two|three|four|five|six|seven|eight|nin))/gi, 'IndiGo').replace(/\bjet blue\b/gi, 'JetBlue').replace(/\bspeed bird\b/gi, 'Speedbird').replace(/\bspice jet\b/gi, 'SpiceJet')
  .replace(/\b(altimeter|setting)([ ,]+)(29|30)0?(\d)0?(\d)\b/gi, '$1$2$3$4$5').replace(/\bq ?and ?h ?(?=\d)/gi, 'QNH ').replace(/\s+/g, ' ').trim();

async function stt({ id, pcm, silent }) {
  if (pro) { const text = await hearPro(pcm); if (!silent) self.postMessage({ type: 'text', id, text }); return text; }
  const MELS = cfg.mels, f = features(pcm, MELS);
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
self.tune = (o) => Object.assign(PRO, o);   // (tests)
self.onmessage = (e) => {
  const m = e.data;
  if (m.type === 'init') init(m.ort, m.base, m.pro).catch((err) => self.postMessage({ type: 'error', msg: String(err?.message || err) }));
  else if (m.type === 'context') boost = m.words || {};
  else if (m.type === 'stt') { queue.push(m); if (session && lm) pump(); }
};
