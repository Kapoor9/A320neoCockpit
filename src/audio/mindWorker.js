// The language model of the smart controller, off the drawing thread (atcMind.js talks to it). It works only while there is a
// call to answer; between calls it uses memory and nothing else.
import { MLCEngine } from '../../vendor/llm/web-llm.js';
let e = null, model = null; const THINK = /^\s*<think>\s*(<\/think>)?\s*/;
self.onmessage = async ({ data: m }) => {
  const send = (o) => self.postMessage({ id: m.id, ...o });
  // the graphics chip dropped the model (short of memory for a moment): loaded again by itself, and the call answered after that
  const again = async () => { const why = globalThis.__lost || 'dropped'; globalThis.__lost = null; send({ lost: why }); try { await e?.unload(); } catch { /* gone already */ } e = new MLCEngine(); await e.reload(model); };
  try {
    if (m.op === 'load') { e ??= new MLCEngine({ initProgressCallback: (r) => send({ pct: Math.round((r.progress || 0) * 100), text: r.text }) }); await e.reload((model = m.model)); send({ done: true }); }
    else if (m.op === 'chat') {
      globalThis.__chunk = m.chunk || 64; const t0 = performance.now(), talk = async () => { let out = '', u = null, f = 0; // (chunk: how much it reads at a time; in big bites behind the loading screen, in small ones while there is a picture to draw)
      const r = await e.chat.completions.create({ stream: true, stream_options: { include_usage: true }, messages: m.messages, temperature: m.temp ?? 0.55, top_p: 0.9, max_tokens: m.max, ...(m.think === false ? { extra_body: { enable_thinking: false } } : {}) });
      for await (const c of r) { const d = c.choices[0]?.delta?.content; if (d) { f ||= performance.now() - t0; out += d; send({ text: out.replace(THINK, '') }); } if (c.usage) u = c.usage; }
      send({ done: true, out: out.replace(THINK, ''), raw: out, first: Math.round(f), kept: globalThis.__kept, tokens: u?.prompt_tokens, made: u?.completion_tokens, rate: u?.extra?.decode_tokens_per_s }); };
      if (globalThis.__lost) await again(); try { await talk(); } catch (x) { if (!globalThis.__lost && !/not loaded|disposed|lost/i.test(String(x))) throw x; await again(); globalThis.__chunk = 256; await talk(); }
    }
    else if (m.op === 'stop') e?.interruptGenerate();
    else if (m.op === 'unload') { await e?.unload(); e = null; send({ done: true }); }
  } catch (err) { send({ error: String(err?.message || err).slice(0, 400) }); }
};
