// The radio voices: a library of recorded pieces per voice (public/sounds/voices/voice_<id>.mp3 + .json, recorded
// offline by tools/audio/atc/build_voices.py with the Kokoro neural voice). A message is split into its pieces
// (units.js) and the pieces are joined as it plays: nothing is computed when somebody speaks, so speech is instant
// in every browser and costs no processor time. A voice file is fetched once (about 2 MB); only the pieces a message
// uses are decoded, and they are kept.
import { units } from './units.js';

const DIR = new URL('../../public/sounds/voices/', import.meta.url).href;
export const CONTROLLERS = ['c1', 'c2', 'c3', 'c4'];
export const PILOTS = { in: ['p1', 'p2', 'p4'], us: ['p5', 'p7'], gb: ['p6'], fr: ['p7'], jp: ['p5'], cn: ['p5'] };
const rnd = (a, b) => a + Math.random() * (b - a), wait = (ms) => new Promise((r) => setTimeout(r, ms));

export class VoiceBank {
  constructor(ctx) { this.ctx = ctx; this.voices = new Map(); }

  // fetch a voice (retried; resolves false if it cannot be had)
  load(id) {
    if (!this.voices.has(id)) {
      const v = { id, index: null, blob: null, meta: null, cache: new Map() };
      v.ready = (async () => {
        for (let a = 0; a < 3; a++) {
          try {
            const [meta, blob] = await Promise.all([
              fetch(`${DIR}voice_${id}.json`).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }),
              fetch(`${DIR}voice_${id}.mp3`).then((r) => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); }),
            ]);
            v.meta = meta; v.index = meta.units; v.blob = blob; return true;
          } catch (e) { if (a === 2) console.warn('radio voice', id, e); else await wait(700 * (a + 1)); }
        }
        return false;
      })();
      this.voices.set(id, v);
    }
    return this.voices.get(id);
  }
  isReady(id) { const v = this.voices.get(id); return !!v?.index; }

  // one recorded piece, decoded and trimmed to its sound (MP3 adds a little silence at both ends)
  piece(v, key) {
    if (v.cache.has(key)) return v.cache.get(key);
    const e = v.index[key]; if (!e || !this.ctx) return null;
    const p = this.ctx.decodeAudioData(v.blob.slice(e[0], e[0] + e[1])).then((b) => trim(this.ctx, b)).catch(() => null);
    v.cache.set(key, p); return p;
  }
  // a piece the library has under this exact form, or a near form (without / with other punctuation), or word by word
  find(v, u) {
    const k = u.k, bare = k.replace(/[,.?!]+$/, ''), end = k.slice(bare.length);
    for (const c of [k, bare + ',', bare + '.', bare]) if (v.index[c]) return [this.piece(v, c)];
    if (bare.includes(' ')) {   // a phrase the library lacks: its words, if it has them all
      const ws = bare.split(' '), ps = ws.map((w, i) => { const c = i === ws.length - 1 ? w + end : w; return v.index[c] ? c : v.index[w] ? w : v.index[w + ','] ? w + ',' : null; });
      if (ps.every(Boolean)) return ps.map((c) => this.piece(v, c));
    }
    return null;
  }

  // a message as [{buf, gap}] (gap: seconds of silence after the piece, as a speaker pauses at commas and between
  // the digits of a number), plus the words this voice has no recording of
  async speech(id, text) {
    const v = this.load(id); if (!(await v.ready)) return null;
    const out = [], missing = [];
    for (const u of units(text)) {
      const found = this.find(v, u);
      if (!found) { missing.push(u.t); out.push({ missing: u.t, k: u.k }); continue; }
      found.forEach((p, i) => out.push({ p, k: u.k, last: i === found.length - 1, slot: u.slot }));
    }
    const bufs = await Promise.all(out.map((o) => o.p || null));
    const res = [];
    out.forEach((o, i) => {
      const nx = out[i + 1], end = /[,.?!]$/.test(o.k) && o.last !== false;
      const gap = !nx ? 0 : !o.last ? rnd(0.02, 0.05) : /,$/.test(o.k) ? rnd(0.1, 0.19) : end ? rnd(0.22, 0.34) : o.slot && nx.slot ? rnd(0.025, 0.06) : rnd(0.035, 0.08);
      res.push(o.missing ? { missing: o.missing, gap } : bufs[i] ? { buf: bufs[i], gap } : { missing: o.k, gap });
    });
    return { parts: res, missing };
  }
}

function trim(ctx, b) {
  const d = b.getChannelData(0); let peak = 0; for (let i = 0; i < d.length; i++) { const x = Math.abs(d[i]); if (x > peak) peak = x; }
  const thr = Math.max(peak * 0.02, 1e-4); let s = 0, e = d.length - 1;
  while (s < e && Math.abs(d[s]) < thr) s++;
  while (e > s && Math.abs(d[e]) < thr) e--;
  s = Math.max(0, s - Math.round(0.006 * b.sampleRate)); e = Math.min(d.length - 1, e + Math.round(0.02 * b.sampleRate));
  const out = ctx.createBuffer(1, e - s + 1, b.sampleRate); out.copyToChannel(d.subarray(s, e + 1), 0);
  return out;
}
