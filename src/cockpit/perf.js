// How smoothly the flight runs, second by second, and what held up each slow picture. Kept only in this browser
// (window.__perf() shows it), so a stutter on a real flight can be looked up afterwards instead of guessed at.
const KEY = 'a320perf';
export class PerfLog {
  constructor() {
    this.sec = []; this.slow = []; this.long = []; this.cut = {}; this.c = null; this.saveT = 0; this.build = '';
    try { const p = localStorage.getItem(KEY); if (p) localStorage.setItem(KEY + '-last', p); } catch { /* no storage */ }
    // Chrome's own account of pictures over 50 ms: which script, which function, how long
    try { new PerformanceObserver((L) => { for (const e of L.getEntries()) { this.long.push({ t: Math.round(e.startTime / 100) / 10, ms: Math.round(e.duration), draw: e.renderStart ? Math.round(e.startTime + e.duration - e.renderStart) : 0, by: (e.scripts || []).map((s) => [Math.round(s.duration), s.invokerType, (s.invoker || '').slice(0, 40), s.sourceFunctionName, (s.sourceURL || '').split('/').pop(), s.sourceCharPosition]).sort((a, b) => b[0] - a[0]).slice(0, 3) }); if (this.long.length > 250) this.long.shift(); } }).observe({ type: 'long-animation-frame' }); } catch { /* another browser */ }
    window.__perf = () => ({ build: this.build, sec: this.sec, slow: this.slow, long: this.long });
  }
  begin(now) { this.gap = this.t0 ? now - this.t0 : 0; this.t0 = this.tm = now; this.cut = {}; }
  mark(k) { const n = performance.now(); this.cut[k] = Math.round((n - this.tm) * 10) / 10; this.tm = n; }
  // at the end of a picture; info() is asked once a second
  end(thinking, info) {
    const n = performance.now(), js = n - this.t0, c = (this.c ??= { t: this.t0, n: 0, worst: 0, js: 0, jsMax: 0, ai: 0 });
    c.n++; c.worst = Math.max(c.worst, this.gap); c.js += js; c.jsMax = Math.max(c.jsMax, js); if (thinking) c.ai++;
    if (js > 25) { this.slow.push({ t: Math.round(this.t0 / 100) / 10, js: Math.round(js), ...this.cut }); if (this.slow.length > 250) this.slow.shift(); }
    if (n - c.t < 1000) return; this.c = null; let x = {}; try { x = info(); } catch { /* not flying yet */ }
    this.sec.push({ t: Math.round(n / 1000), fps: Math.round((c.n * 1000) / (n - c.t)), worst: Math.round(c.worst), js: Math.round((c.js / c.n) * 10) / 10, jsMax: Math.round(c.jsMax), ai: Math.round((c.ai / c.n) * 100), ...x }); if (this.sec.length > 3600) this.sec.shift();
    if (n - this.saveT > 15000) { this.saveT = n; try { localStorage.setItem(KEY, JSON.stringify({ build: this.build, sec: this.sec.slice(-600), slow: this.slow.slice(-80), long: this.long.slice(-80) })); } catch { /* full */ } }
  }
}
