// The pilot's microphone, recorded on the browser's own audio thread: drawing the 3D view can never drop or repeat a
// piece of your voice (it could when this ran beside the drawing). Hands over ~40 ms pieces; 'flush' sends the rest.
registerProcessor('pilot-mic', class extends AudioWorkletProcessor {
  constructor() { super(); this.b = new Float32Array(2048); this.n = 0; this.port.onmessage = () => { this.send(); this.port.postMessage('flushed'); }; }
  send() { if (this.n) { const c = this.b.slice(0, this.n); this.n = 0; this.port.postMessage(c, [c.buffer]); } }
  process(inputs) {
    const c = inputs[0]?.[0]; if (!c) return true;
    if (this.n + c.length > this.b.length) this.send();
    this.b.set(c, this.n); this.n += c.length; return true;
  }
});
