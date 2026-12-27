// The language model of the smart controller, off the drawing thread (atcMind.js talks to it). It works only while there is a
// call to answer; between calls it uses memory and nothing else.
import { MLCEngine } from '../../vendor/llm/web-llm.js';
let e = null;
self.onmessage = async ({ data: m }) => {
  const send = (o) => self.postMessage({ id: m.id, ...o });
  try {
    if (m.op === 'load') { e ??= new MLCEngine({ initProgressCallback: (r) => send({ pct: Math.round((r.progress || 0) * 100), text: r.text }) }); await e.reload(m.model); send({ done: true }); }
    else if (m.op === 'chat') { const r = await e.chat.completions.create({ messages: m.messages, temperature: 0, max_tokens: m.max, extra_body: { enable_thinking: false }, response_format: { type: 'grammar', grammar: m.grammar } }); send({ done: true, out: r.choices[0].message.content || '', tokens: r.usage?.prompt_tokens }); }
    else if (m.op === 'stop') e?.interruptGenerate();
    else if (m.op === 'unload') { await e?.unload(); e = null; send({ done: true }); }
  } catch (err) { send({ error: String(err?.message || err).slice(0, 400) }); }
};
