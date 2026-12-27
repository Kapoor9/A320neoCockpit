// The one ATC transcript: it hangs under the VHF and callsign bar, with a line to type your call instead of speaking it. Click
// the bar (or press Y) and it slides off to the left; only the bar stays, and a green dot tells you ATC said something.
import { openAtcTest } from './atcTest.js';

const CSS = `
#atc-hud{width:300px;max-width:calc(100vw - 32px)!important;font:13px/1.45 var(--ui)!important;color:var(--tx)!important;z-index:27!important;pointer-events:none}
:is(body.in-person,body.rp-on) #atc-hud{display:none!important}
#atc-hud .bar{all:unset;box-sizing:border-box;pointer-events:auto;cursor:pointer;display:inline-flex!important;align-items:center;gap:8px;max-width:100%;padding:7px 10px!important;background:var(--glass)!important;border:1px solid var(--ln)!important;border-radius:8px!important;font:13px/1.3 var(--ui)!important}#atc-hud .bar:hover{background:var(--sf2)!important}#atc-hud .bar:focus-visible{outline:2px solid var(--cy);outline-offset:2px}
#atc-hud .bar svg{flex:none;width:14px;height:14px;color:var(--tx2);transition:transform .2s}#atc-hud.away .bar svg{transform:rotate(180deg)}#atc-hud .cs{color:var(--cy)!important}#atc-hud.new .bar::after{content:"";width:8px;height:8px;border-radius:50%;background:var(--gn)}
#atc-hud .talk{pointer-events:auto;margin-top:6px;background:var(--glass);border:1px solid var(--ln);border-radius:10px;overflow:hidden;transition:transform .24s ease-out,margin .24s ease-out}
#atc-hud.away .talk{transform:translateX(calc(-100% - 40px));margin-bottom:var(--gone,-240px);margin-top:0;visibility:hidden;transition:transform .24s ease-in,margin .2s ease-in .16s,visibility 0s .24s}
#atc-hud .log{height:clamp(96px,calc(100vh - 680px),260px);overflow-y:auto;overscroll-behavior:contain;padding:9px 12px;box-sizing:border-box;user-select:text}#atc-hud .log p{margin:0 0 7px;overflow-wrap:anywhere}#atc-hud .log b{font-weight:700;color:var(--gn);margin-right:7px}#atc-hud .log .you b{color:var(--cy)}#atc-hud .log .note{color:var(--am)}#atc-hud .log .hint{color:var(--tx2)}
#atc-hud form{display:flex;gap:6px;padding:7px;border-top:1px solid var(--ln);margin:0}#atc-hud input{all:unset;box-sizing:border-box;flex:1;min-width:0;padding:7px 9px;border-radius:6px;background:var(--sf);border:1px solid var(--ln);font:13px/1.3 var(--ui);color:var(--tx);cursor:text}#atc-hud input:focus{border-color:var(--cy)}#atc-hud input::placeholder{color:var(--tx2)}
#atc-hud form button{all:unset;box-sizing:border-box;cursor:pointer;border-radius:6px;padding:7px 11px;font:700 12px/1.2 var(--ui);background:var(--cy);color:#06222d}#atc-hud form button[disabled]{opacity:.45;cursor:default}#atc-hud form .smart{background:var(--sf2);color:var(--tx2);font-weight:400}#atc-hud form .smart.on{color:var(--gn)}#atc-hud form button:focus-visible{outline:2px solid var(--cy);outline-offset:1px}
#atc-hud .log{scrollbar-width:thin;scrollbar-color:var(--ln) transparent}#atc-hud .bar span{white-space:nowrap}#atc-hud .fq{overflow:hidden;text-overflow:ellipsis;min-width:0}#atc-hud .cs{flex:none}
@media (prefers-reduced-motion:reduce){#atc-hud .talk{transition:none!important}}`;

export class AtcChat {
  constructor(atc) {
    this.atc = atc; const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st); const hud = (this.hud = atc.hud), old = hud.querySelector('.bar'), bar = (this.bar = document.createElement('button'));
    bar.className = 'bar'; bar.type = 'button'; bar.innerHTML = old.innerHTML + '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>'; old.replaceWith(bar);
    const el = document.createElement('div'); el.className = 'talk'; el.innerHTML = '<div class="log" role="log" aria-label="ATC transcript" tabindex="0"><p class="hint">Hold Space to talk, or type below. Start with your callsign: Ground, Airbus 123, request clearance to Boston.</p></div><form><input type="text" aria-label="Type to ATC" placeholder="Type to ATC" autocomplete="off" maxlength="300"><button type="button" class="smart" title="Smart ATC: understands your own words">Smart</button><button class="send">Send</button></form>'; bar.after(el);
    const $ = (q) => el.querySelector(q); [this.log, this.inp, this.send, this.smart] = [$('.log'), $('input'), $('.send'), $('.smart')];
    for (const k of ['pointerdown', 'pointermove', 'pointerup', 'wheel', 'dblclick', 'contextmenu']) for (const x of [el, bar]) x.addEventListener(k, (e) => e.stopPropagation());
    this.inp.addEventListener('keydown', (e) => { if (e.key === 'Escape') this.inp.blur(); e.stopPropagation(); }); this.inp.addEventListener('keyup', (e) => e.stopPropagation()); this.inp.addEventListener('input', () => atc.typing());
    $('form').onsubmit = (e) => { e.preventDefault(); const t = this.inp.value.trim(); if (!t || this.waiting) return; if (atc.typed(t)) this.inp.value = ''; }; this.smart.onclick = () => { this.smart.blur(); openAtcTest(atc); }; bar.onclick = () => { bar.blur(); this.show(this.away); };
    addEventListener('keydown', (e) => { if (e.metaKey || e.ctrlKey || e.altKey || e.repeat || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName)) return; if (e.key.toLowerCase() === 'y') this.show(this.away); });
    let on = true; try { on = localStorage.getItem('a320achat') !== 'off'; } catch { /* no storage */ } this.talk = el; this.show(on, false); atc.chat = this; atc.show(); setInterval(() => this.smart.classList.toggle('on', !!atc.smart), 700);
  }
  show(on, keep = true) {
    this.talk.style.setProperty('--gone', `-${this.talk.offsetHeight}px`); this.away = !on; this.hud.classList.toggle('away', !on); this.bar.setAttribute('aria-expanded', String(on)); this.bar.title = on ? 'Slide the transcript away (Y)' : 'Show the transcript (Y)';
    if (on) { this.hud.classList.remove('new'); this.log.scrollTop = 1e6; } else this.inp.blur(); if (keep) try { localStorage.setItem('a320achat', on ? '' : 'off'); } catch { /* no storage */ }
  }
  focus() { this.show(true); this.inp.focus(); }
  line(who, text) {
    const L = this.log, end = L.scrollHeight - L.scrollTop - L.clientHeight < 40, p = document.createElement('p'); p.className = who; L.querySelector('.hint:not(.dots)')?.remove(); if (who !== 'note') { const b = document.createElement('b'); b.textContent = who === 'you' ? 'You' : 'ATC'; p.append(b); } p.append(text);
    if (this.dots?.isConnected) this.dots.before(p); else L.append(p); while (L.children.length > 300) L.firstChild.remove(); if (end || who === 'you') L.scrollTop = 1e6; if (who === 'atc' && this.away) this.hud.classList.add('new'); return p;
  }
  wait(on) { this.waiting = on; this.send.disabled = on; if (on) { this.dots = document.createElement('p'); this.dots.className = 'hint dots'; this.dots.textContent = 'Waiting for an answer…'; this.log.append(this.dots); this.log.scrollTop = 1e6; } else this.dots?.remove(); }
}
