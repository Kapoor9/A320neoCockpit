// The language model of the smart controller, off the drawing thread (atcMind.js talks to it). It works only while there is a
// call to answer; between calls it uses memory and nothing else.
import { MLCEngine } from '../../vendor/llm/web-llm.js';
let e = null;
self.onmessage = async ({ data: m }) => {
  const send = (o) => self.postMessage({ id: m.id, ...o });
  try {
    if (m.op === 'load') { e ??= new MLCEngine({ initProgressCallback: (r) => send({ pct: Math.round((r.progress || 0) * 100), text: r.text }) }); await e.reload(m.model); send({ done: true }); }
    else if (m.op === 'chat') { let out = '', u = null; const r = await e.chat.completions.create({ stream: true, stream_options: { include_usage: true }, messages: m.messages, temperature: m.temp ?? 0.45, ...(m.think === false ? { extra_body: { enable_thinking: false } } : {}), top_p: 0.9, max_tokens: m.max, response_format: { type: 'grammar', grammar: m.grammar } }); for await (const c of r) { const d = c.choices[0]?.delta?.content; if (d) { out += d; send({ text: out }); } if (c.usage) u = c.usage; } send({ done: true, out, tokens: u?.prompt_tokens, rate: u?.extra?.decode_tokens_per_s }); }
    else if (m.op === 'stop') e?.interruptGenerate();
    else if (m.op === 'unload') { await e?.unload(); e = null; send({ done: true }); }
  } catch (err) { send({ error: String(err?.message || err).slice(0, 400) }); }
};
