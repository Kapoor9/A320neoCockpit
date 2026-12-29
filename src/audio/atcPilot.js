// You on the radio: hold SPACE to transmit on the frequency your radio is tuned to (VHF 1 by default, VHF 2 if the
// captain's ACP has TRANSMIT VHF 2 selected), release to stop. Your call is heard in the browser (speech recognition
// in a worker, src/audio/sttWorker.js), understood by the controller (src/audio/atcBrain.js) and answered in that
// station's voice over the radio. While you and the controller talk, the other traffic on that frequency waits, and
// it carries on ~1.5 s after the exchange. If the microphone cannot be used, SPACE opens a box to type the call.
import { AtcBrain } from './atcBrain.js';
import { AtcGen, freq } from './atcPhrases.js';
import { STATIONS, voiceState } from './radio.js';
import { plain } from './atcPhrases.js';
import { PLACE, FLOW, STANDS, OWN_STAND, takeStand } from '../world/airport.js';
import { Control } from './control.js';
import { AtcMind, BRAINS, brainPick, setBrain } from './atcMind.js';
import { gpuLosses } from '../cockpit/recover.js';
import { dist as geoDist } from '../world/nav.js';
import { U } from '../world/shade.js';
import { RAIN_U } from '../world/weather.js';

const ORT = new URL('../../vendor/tts/ort.wasm.min.mjs', import.meta.url).href;
const STT = new URL('../../vendor/stt/', import.meta.url).href;
const E0 = (S) => !!(S.elec?.ac1 ?? S.elec?.ac ?? S.elec?.dcEss);
const rnd = (a, b) => a + Math.random() * (b - a), wait = (ms) => new Promise((r) => setTimeout(r, ms));
// the good recogniser (sttWorker.js): 663 MB once, straight from its public home, then kept by the browser
const PRO = 'https://huggingface.co/csukuangfj2/sherpa-onnx-nemo-parakeet-unified-en-0.6b-int8-non-streaming/resolve/8c3a10fb13408c7a7054f6898958bf1c64a8d6c7/';
const canPro = () => !/Mobi|Android|iPhone|iPad/i.test(navigator.userAgent) && !(navigator.deviceMemory < 8) && !navigator.connection?.saveData && !/[?&]lite\b/.test(location.search);
const airtime = (t) => 7000 + String(t).split(/\s+/).length * 480;   // the longest a call may keep him from the next one, should the voice falter
const QUIET_AFTER = 1500;   // ms of quiet on the frequency after the controller's answer before other traffic resumes

const CSS = `
#atc-hud{position:fixed;left:12px;bottom:calc(70px + var(--bh,0px));z-index:5;max-width:min(520px,calc(100vw - 24px));font:12px/1.4 "B612",Arial,sans-serif;color:#e4e6e1;pointer-events:none}
#atc-hud .bar{display:inline-flex;gap:8px;align-items:center;background:rgba(18,21,24,.82);border:1px solid #3a4248;border-radius:4px;padding:4px 8px}
#atc-hud .tx{display:none;color:#ff5a4f;font-weight:700}#atc-hud.on .tx{display:inline}
#atc-hud .cs{color:#7fd3ff}#atc-hud .lines{margin-top:4px}
#atc-hud .lines div{background:rgba(18,21,24,.75);border-radius:3px;padding:3px 8px;margin-top:3px;transition:opacity .6s}
#atc-hud .you b{color:#ffd76a}#atc-hud .atc b{color:#8be28b}
`;

export class AtcPilot {
  constructor(sim, systems, world) {
    this.world = world; this.home = STANDS.find((s) => s.id === OWN_STAND);
    this.sim = sim; this.sys = systems; this.jobs = new Map(); this.seq = 0; this.busy = false;
    const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    this.hud = document.createElement('div'); this.hud.id = 'atc-hud';
    this.hud.innerHTML = '<div class="bar"><span class="tx">● TX</span><span class="fq"></span><span class="cs"></span></div><div class="lines"></div>';
    document.body.appendChild(this.hud);
    window.addEventListener('keydown', (e) => this.key(e, true), { capture: true });
    window.addEventListener('keyup', (e) => this.key(e, false), { capture: true });
    window.addEventListener('blur', () => this.pttUp());   // another window came to the front while you were talking: the key's release is never heard here
    if (window.__boot) { /* the loading screen starts these, one after another (cockpit/home.js) */ } else {
    window.addEventListener('radio-voice-ready', () => setTimeout(() => this.loadEars(), 3000), { once: true });   // speech recognition loads after the voices
    setTimeout(() => this.loadEars(), 15000);   // ...or 15 s after page open in any case
    setTimeout(() => (this.waking = this.wakeMind().finally(() => { this.waking = null; })), 12000);   // (after the staged start)
    }
    setInterval(() => { this.tick(); if (!this.tx) this.show(); }, 500);
  }
  get radio() { return this.sys.sound?.radio; }
  get brain() { const t = this.world?.traffic?.sim; if (!this.radio || !t) return null;
    if (!this.b) { this.ctl = new Control(t, this.radio.gen, () => this.env()); this.radio.ctl = this.ctl; this.b = new AtcBrain(this.radio.gen, this.ctl); this.b.onGate = (id) => this.newGate(id); } this.ctl.attach(t); return this.b; }   // (attach: an airport's traffic starts afresh when it has been built)
  // the controller gave you another gate: everything that belongs to your gate moves there (ground crew, jet bridge, map, the traffic's list)
  newGate(id) { const W = this.world, T = W?.traffic?.sim, was = OWN_STAND; if (id === was) return; takeStand(id); this.home = STANDS.find((s) => s.id === id); if (this.sys.own) this.sys.own.stand = this.home; if (T) { T.busy.delete(was); T.busy.add(id); } try { W.newGate?.(); } catch (e) { console.warn('gate', e); } }
  // the radio goes to the station that answers you, as a first officer would do it; the old frequency stays in standby
  tune(pos) { const F = { ground: PLACE.freq.ground, tower: PLACE.freq.tower, approach: PLACE.freq.departure }[pos], V = this.sys.s?.rmp?.[0]?.freq; if (!F || !V?.VHF1 || this.sim.val('acpPed.txVHF 2')) return false; if (parseFloat(V.VHF1[0]) === parseFloat(F)) return true; V.VHF1 = [F.padEnd(7, '0'), V.VHF1[0]]; if (this.b) this.b.f.tuneTo = null; this.say('note', `VHF 1 is now ${this.b?.stnName(pos) || pos} ${F}.`); this.show(); return true; }
  // the weather as the controllers read it out: the wind that blows, the rain that falls
  env() { const w = this.world.weather, c = w?.cur || {}; return { from: w?.windFrom ?? 300, kt: w?.windKt ?? 8, gust: c.gust ?? 2, vis: c.fog ? c.fog : w?.rainVis || c.vis || 20, base: c.base ?? 1200, top: c.top ?? 1500, cov: c.cov ?? 0.3, mmh: RAIN_U.mmh.value, wet: U.wet.value }; }
  // another airport ahead (handover.js): its controllers, who know you by your callsign as an arrival
  turn(from) {
    this.home = STANDS.find((s) => s.id === OWN_STAND); const old = this.b; this.b = null; this.ctl = null; const r = this.radio; if (!r) return; r.flow = FLOW; r.gen = new AtcGen(FLOW); r.ctl = null; this.primed = null;
    const b = this.brain; if (!b) return; const f = b.fresh(), o = old?.f;
    // the controller you leave hands you over, on his own frequency, which stays alive until you have changed
    if (from?.freq && o?.cs) { { const now = parseFloat(this.txStation().f), F = Object.values(from.freq).map(parseFloat); this.left = { f: String(F.includes(now) ? now : parseFloat(from.freq.departure)) }; }   // whichever of the old frequencies he is on
      Object.assign(this.left, { say: `${o.cs.say}, contact ${PLACE.departure.replace(/(Departure|Radar)$/, 'Approach')} ${freq(PLACE.freq.departure)}, good day.` }); STATIONS[this.left.f] ||= 'approach'; this.hand = o.radar; if (parseFloat(this.left.f) === parseFloat(PLACE.freq.departure)) { this.left = null; this.hand = false; } } Object.assign(f, { cs: old?.f.cs || null, greet: old?.f.greet, dest: old?.f.dest, mem: old?.f.mem, req: old?.f.req, clr: true, pushOk: true, taxiOk: true, startup: true, phase: 'departed', air: true, stn: 'approach', arrv: true }); if (f.req) f.req = { kind: 'approach', rwy: null }; b.f = f; b.save(); this.show(); this.tellEars();
  }
  newFlight() { this.mind?.reset(); this.b?.reset(); this.show(); this.tellEars(); }

  // ---------------------------------------------------------------- speech recognition worker
  loadEars() {
    if (this.ears) return;
    try {
      this.ears = new Worker(new URL('./sttWorker.js', import.meta.url), { type: 'module' });
      this.earsPct = 0; this.ears.onmessage = (e) => { const m = e.data; if (m.type === 'ready') { this.earsReady = true; this.earsFailed = null; if (this.earsTry) this.say('note', 'Speech recognition is back. Hold Space to talk.'); this.show(); this.tellEars(); return; } if (m.type === 'progress') { this.earsPct = m.pct; return; } if (m.type === 'pro') { this.pro = m; if (m.state === 'failed') console.warn('radio ears', m.msg); if (m.state === 'ready') this.say('note', 'Better speech recognition is ready.'); this.show(); return; } if (m.type === 'error' && !m.id) { this.earsDown(m.msg); return; } const j = this.jobs.get(m.id); if (!j) { if (m.type === 'error') console.warn('radio ears', m.msg); return; } this.jobs.delete(m.id); j(m.type === 'text' ? m.text : ''); };
      this.ears.onerror = (e) => { e.preventDefault?.(); this.earsDown(e.message || 'it stopped'); };
      const pro = canPro() && (this.earsTry || 0) < 2 ? (window.__sttPro || PRO) : null;   // (twice in trouble: the small one, which needs far less memory)
      if (pro) navigator.storage?.persist?.().catch(() => {});
      this.ears.postMessage({ type: 'init', ort: ORT, base: STT, pro });
    } catch (e) { this.earsDown(e.message); }
  }
  // it could not load, or stopped (a dropped connection, memory short for a moment): started again by itself
  earsDown(why) {
    console.warn('radio ears', why); this.ears?.terminate(); this.ears = null; this.earsReady = false; this.pro = null; this.earsFailed = String(why || 'unknown'); for (const j of this.jobs.values()) j(''); this.jobs.clear();
    this.earsTry = (this.earsTry || 0) + 1; if (this.earsTry < 5) setTimeout(() => this.loadEars(), 1500 * this.earsTry);
  }
  hear(pcm) {
    this.loadEars(); const id = ++this.seq;
    const job = new Promise((r) => { this.jobs.set(id, r); this.ears.postMessage({ type: 'stt', id, pcm }, [pcm.buffer]); });
    return Promise.race([job, wait(this.earsReady ? 20000 : 90000).then(() => { this.jobs.delete(id); return ''; })]);   // never wait for ever
  }

  // ---------------------------------------------------------------- which station hears you
  txStation() {
    const S = this.sys.s, E = S.elec, k = (n) => this.sim.val('acpPed.tx' + n); const vhf2 = k('VHF 2');
    for (const [n, name] of [['CAB', 'CABIN'], ['INT', 'GROUND CREW'], ['HF 1', 'HF 1'], ['HF 2', 'HF 2'], ['VHF 3', 'VHF 3 (data)']]) if (k(n)) return { pw: E.dcEss, f: '', name, pos: null, talk: n };
    if (this.sim.val('acpPed.paKey')) return { pw: E.dcEss, f: '', name: 'PA', pos: null, talk: 'PA' };
    const ch = vhf2 ? { pw: E.dc2, f: S.rmp?.[1]?.freq.VHF2[0], name: 'VHF 2' } : { pw: E.dcEss, f: S.rmp?.[0]?.freq.VHF1[0], name: 'VHF 1' };
    return { ...ch, pos: ch.pw ? STATIONS[String(parseFloat(ch.f))] : null };
  }
  ctx() {
    const S = this.sys.s, run = (S.eng || []).filter((e) => e.running).length;
    const tla = Math.max(this.sim.val('thrust.lever1') ?? 0, this.sim.val('thrust.lever2') ?? 0);
    const own = this.sys.own, P = own?.fm.pose(), I = own?.fm.info(), base = { engines: run, thrustTO: run > 0 && tla >= 33, xpdr: E0(S) ? this.sim.val('atc.xpdrMode') : 0, sq: S.squawk };
    const pl = own?.nav?.plan, ap = pl?.dest; if (ap && !ap.spot && own.nav.lat != null) base.to = { icao: ap.icao, city: ap.city || ap.name, rw: pl.rw?.id, d: geoDist(own.nav.lat, own.nav.lon, ap.lat, ap.lon) };
    { const c = this.txStation(); base.tuned = c.pw && !this.leaving() ? c.pos : null; }
    if (!P) { const p = this.world.pose; return { ...base, p: [p.e, p.n], hdg: p.hdg || 0, alt: 0, ft: PLACE.elev, onGround: true, v: 0, gate: true }; }
    return { ...base, p: [P.e, P.n], hdg: P.hdg, alt: I.onGround ? 0 : Math.max(0.1, P.h), ft: I.alt, onGround: !!I.onGround, v: Math.abs(I.gs), ias: I.ias, vs: I.vs, gate: !!I.onGround && Math.hypot(P.e - this.home.stop[0], P.n - this.home.stop[1]) < 15 && Math.cos(((P.hdg - this.home.hdg) * Math.PI) / 180) > 0.7 };   // on the stand, not just rolling past it
  }

  // ---------------------------------------------------------------- push to talk
  key(e, down) {
    if (!down && this.tx && e.code === 'Space') { e.preventDefault(); e.stopPropagation(); this.pttUp(); return; }   // letting go always counts, wherever you are by then
    if (this.sys.replaying || e.code !== 'Space' || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName) || e.target?.isContentEditable) return;
    e.preventDefault(); e.stopPropagation();   // Space never scrolls the page or presses a focused button
    if (down && !e.repeat) this.pttDown(); else if (!down) this.pttUp();
  }
  async pttDown() {
    if (this.tx) return;
    const ch = this.txStation(); this.show(ch);
    if (!ch.pw) { this.say('note', 'Radio not powered: switch the batteries on.'); return; }
    this.sys.sound?.init?.();
    const ok = await this.ensureMic(); if (!ok) { this.say('note', 'Microphone not available: type your call instead.'); this.chat?.focus(); return; }
    if (this.earsFailed && !this.ears) { if (this.earsTry >= 5) this.earsTry = 2; this.loadEars(); this.say('note', `Speech recognition stopped (${this.earsFailed.slice(0, 90)}). Restarting it: keep talking, you will be answered when it is back.`); }
    else if (!this.earsReady) this.say('note', `Speech recognition still loading (${this.earsPct || 0}%), first visit only. Your call will be answered once it is ready.`);
    this.tx = { ch, chunks: (this.ring || []).splice(0), t: performance.now() }; this.hud.classList.add('on');
    if (ch.pos) this.radio?.holdFor(ch.pos, 30000);   // frequency busy while you talk (capped)
    this.duck(true); this.live();
  }
  async pttUp() {
    const tx = this.tx; if (!tx || tx.up) return; tx.up = true;
    await wait(300);   // the last syllable (SPACE is often let go a moment early)
    await this.flushMic?.();
    this.tx = null; this.hud.classList.remove('on'); this.duck(false);
    const pcm = await this.to16k(tx.chunks);
    let e = 0; for (let i = 0; i < pcm.length; i++) e += pcm[i] * pcm[i];
    if (pcm.length < 16000 * 0.35 || Math.sqrt(e / Math.max(1, pcm.length)) < 0.004) { this.release(tx.ch.pos, 400); return; }
    if (!this.earsReady) this.say('note', 'Speech recognition still loading…');
    const t0 = performance.now(), sec = pcm.length / 16000;
    const text = (await this.hear(pcm).catch(() => '')).replace(/\[[^\]]*\]|\([^)]*\)/g, '').trim();
    if (this.pro?.state === 'ready') this.pace = (performance.now() - t0) / 1000 / sec;
    this.call(text, tx.ch, performance.now() - t0);
  }

  // your words appear while you are still talking, when this computer hears fast enough for it not to hold up the answer
  async live() {
    const tx = this.tx; let line = null;
    while (this.tx === tx) {
      await wait(700); if (this.tx !== tx) break;
      if (this.pro?.state !== 'ready' || !(this.pace < 0.12)) continue;   // (seconds of work per second of speech, from your earlier calls)
      const pcm = await this.to16k(tx.chunks.slice()); if (pcm.length < 16000) continue;
      const text = await this.hear(pcm).catch(() => '');
      if (text && this.tx === tx) { if (!line?.isConnected) line = this.say('you', text); else line.lastChild.textContent = text + ' …'; }
    }
    line?.remove();
  }
  // the sim turns itself down while you hold SPACE, so the engines do not reach the microphone
  duck(on) {
    const a = this.sys.sound?.audio; a?.talk?.gain.setTargetAtTime(on ? 0.15 : 1, a.ctx.currentTime, on ? 0.04 : 0.12);
  }

  // what you said -> the controller's answer, spoken on that station
  // the call typed in the panel (atcChat.js); false: it could not be sent, the text stays
  typed(text) {
    const ch = this.txStation(); if (!ch.pw) { this.say('note', 'Radio not powered: switch the batteries on.'); return false; }
    if (!ch.pos && !ch.talk) { this.say('note', `Nobody listens on ${ch.f || 'this frequency'}. Tune ${PLACE.ground} ${PLACE.freq.ground}, Tower ${PLACE.freq.tower} or ${this.b?.stnName('approach') || PLACE.departure} ${PLACE.freq.departure}.`); return false; }
    (async () => { try { await this.sys.sound?.init?.(); } catch { /* text only */ } for (let i = 0; i < 30 && !this.brain; i++) await wait(150); this.call(text, ch); })(); return true;   // (the first thing you do may be typing: the radio starts with it)
  }
  async call(text, ch, took = 0) {
    if (text) this.say('you', text);
    let pos = ch.pos; const brain = this.brain;
    if (ch.talk && text) { const A = { CAB: 'Cabin: "Copied, captain."', INT: this.sys.s.nav?.onGround ? 'Ground: "Roger, cockpit."' : null, PA: null }[ch.talk]; if (A) setTimeout(() => this.sys.own?.say?.(A), 1500); return; }
    if (!pos || !brain || !text) { if (!text) this.say('note', 'Nothing heard: hold SPACE while you speak.'); this.release(pos, 400); return; }   // nobody on that frequency: silence, as in real life
    // the controller you need is the one who answers: called by name, or by where you are
    if (ch.name === 'VHF 1') { if (this.leaving()) { if (this.left.told || new RegExp(`\\b(${PLACE.city}|${PLACE.name}|approach|roger|wilco|copy|copied|contact\\w*|${parseFloat(PLACE.freq.departure)})\\b`, 'i').test(text)) { this.tune('approach'); pos = 'approach'; ch = this.txStation(); } } else { const to = brain.station(text, pos, this.ctx()); if (to && to !== pos && this.tune(to)) { pos = to; ch = this.txStation(); } } }
    this.radio.holdFor(pos, 30000); brain.log('Pilot', pos, text); this.lastCall = performance.now();
    const due = brain.f.pending; let r = null; this.chat?.wait(true);
    // a longer answer is spoken and written sentence by sentence, as it is thought of
    let air = null, row = null; const live = (q) => { if (!air) { this.chat?.wait(false); row = this.say('atc', q); air = this.radio.atcLive(pos); } else if (row) row.append(' ' + q); air.say(q); };
    try { r = await this.answer(text, pos, brain, live); } catch (e) { console.warn('atc', e); r = { say: (brain.callsign ? brain.f.cs.say + ', ' : '') + 'say again.' }; }
    if (r?.say) brain.log('You', pos, r.say, !!r.ai); const next = brain.f.tuneTo; brain.f.tuneTo = null; if (next && next !== pos && ch.name === 'VHF 1' && !r?.say) setTimeout(() => this.tune(next), 1200);
    this.chat?.wait(false); this.show(ch); this.tellEars();
    const cs = brain.f.cs?.say && plain(brain.f.cs.say) + ',';   // both controllers get your callsign ready: replies start at once
    if (cs && cs !== this.primed) { this.primed = cs; for (const p of ['ground', 'tower', 'approach']) this.radio.prime(p, cs); }
    if (air) { this.busy = true; try { await Promise.race([air.end(), wait(60000)]); } catch (e) { console.warn('atc voice', e); } finally { this.busy = false; this.release(pos, QUIET_AFTER); } return; }
    if (!r?.say) { if (due && !brain.f.pending) this.say('note', 'Read-back correct.'); this.release(pos, QUIET_AFTER); return; }
    this.busy = true; this.say('atc', plain(r.say));
    try {
      await Promise.race([this.radio.atcSay(pos, r.say, Math.max(0, rnd(350, 750) - took)), wait(airtime(r.say))]);   // voicing starts now; the pause is the controller keying the mic
    } catch (e) { console.warn('atc voice', e); } finally { this.busy = false; this.release(pos, QUIET_AFTER); }
  }
  // with the browser's own AI switched on it hears the call first (atcMind.js); without it, or if it is slow or fails, the standard controller answers
  async answer(text, pos, brain, live = null) {
    if (this.leaving()) { this.left.told = true; return { say: this.left.say }; }   // still on the last airport's frequency
    let want = false; try { want = localStorage.getItem('a320atcai') === 'on'; } catch { /* no storage */ }
    if (this.smart || (want && !this.noSmart)) {   // the smart controller is the only one: nobody else answers while it loads or stumbles
      if (!this.smart) this.say('note', 'Smart ATC is still loading. It answers as soon as it is ready.');
      for (let i = 0; i < 600 && !(this.smart && this.mind?.state === 'ready') && !this.noSmart; i++) await wait(200);
      if (this.smart && this.mind?.state === 'ready') { this.busy = true; try { for (let k = 0; k < 2; k++) try { return await this.mind.ask(text, pos, brain, () => this.ctx(), live); } catch (e) { console.warn('atc ai', e); } return brain.as('guide', text, pos, this.ctx()) || { say: `${brain.f.cs?.say || 'Station calling'}, roger.` }; } finally { this.busy = false; } }
      this.say('note', 'Smart ATC could not start. Press Smart to try again.'); return null;
    }
    return brain.handle(text, pos, this.ctx());
  }
  // still tuned to the airport you are being handed over from?
  leaving() { return !!this.left && parseFloat(this.txStation().f) === parseFloat(this.left.f); }
  setSmart(on) { this.noSmart = false; this.smart = on && this.mind?.state === 'ready'; if (!on) this.mind?.unload(); try { localStorage.setItem('a320atcai', on ? 'on' : ''); } catch { /* no storage */ } this.show(); }
  // switched on in an earlier visit: on again by itself, as long as the model is still on this computer
  async wakeMind() { try { if (localStorage.getItem('a320atcai') !== 'on') { this.noSmart = true; return; } if (gpuLosses() && brainPick() === 'advanced') { setBrain('standard'); this.say('note', 'The Advanced controller took too much graphics memory here, so the Standard one is back.'); } if (gpuLosses() > 3) { this.noSmart = true; this.say('note', 'Smart ATC is off because the graphics keep stopping. Quit Chrome, open it again, then load the cockpit.'); return; } const a = await AtcMind.available(); if (a === 'download') this.say('note', `Smart ATC (${BRAINS[brainPick()].name}) needs a one-time download of ${BRAINS[brainPick()].gb} GB: menu, Settings, Smart ATC.`); if (a !== 'here') { this.noSmart = true; return; } this.mind ??= new AtcMind(); await this.mind.load(); this.smart = true; this.show(); } catch (e) { this.noSmart = true; console.warn('atc ai', e); } }
  release(pos, ms) { if (pos) this.radio?.holdFor(pos, ms); }
  // the recogniser listens out a little more for this flight's words (callsign, destination, squawk, runway)
  tellEars() { try { const w = this.brain?.contextWords?.() || []; this.ears?.postMessage({ type: 'context', words: Object.fromEntries(w.map((x) => [x, 2])) }); } catch (e) { console.warn('radio ears', e); } }

  // controller-initiated calls (line up, take-off clearance, handoffs, "stop!")
  async tick() {
    if (this.sys.replaying) return;   // (a replay is running: nobody is on the radio)
    const brain = this.radio && this.brain; if (!brain || this.tx || this.busy) return;
    let p = null; if (this.left && !this.leaving() && !this.hand) { if (![PLACE.freq.ground, PLACE.freq.tower, PLACE.freq.departure].some((q) => parseFloat(q) === parseFloat(this.left.f))) delete STATIONS[this.left.f]; this.left = null; }   // (the new airport may use the same frequency)
    if (this.hand) { this.hand = false; if (this.leaving()) p = { stn: 'approach', say: this.left.say }; }
    if (this.smart && this.mind?.tooSlow) { this.mind.unload(); this.smart = false; this.noSmart = false; setBrain('standard'); this.say('note', 'The Advanced controller answers too slowly on this computer. Going back to the Standard one.'); this.wakeMind(); }
    if (!p) try { const x = this.ctx(); if (this.smart && performance.now() - (this.lastCall || 0) > 6000) this.mind.idle(brain, brain.f.stn || 'ground', x); p = brain.tick(x); if (p && this.leaving()) p = null; } catch (e) { console.warn('atc', e); } if (!p) return;
    this.busy = true; this.radio.holdFor(p.stn, 30000);
    // the AI and the picture share one graphics chip. Its own wording is for when you stand still or are up in the cruise; on the
    // approach, the landing and while you taxi the controller's own calls are said at once in the usual words. When YOU talk, the AI always answers
    let calm = true; try { const x = this.ctx(); calm = x.onGround ? x.v < 1 : x.ft > 9000 && !brain.arriving(); } catch { /* as before */ }
    let mine = false; if (calm && this.smart && this.mind?.state === 'ready' && !/go around|immediately|alert|\bstop\b|cleared (for )?take ?off|traffic \w+ o'clock|squawking/i.test(plain(p.say))) { const v = await this.mind.voice('', p.say, p.stn, brain, this.ctx()); p = { ...p, say: v.say }; mine = !!v.ai; } else await wait(rnd(300, 900));
    brain.log('You', p.stn, p.say, mine);
    if (this.txStation().pos === p.stn) this.say('atc', plain(p.say));
    try { await Promise.race([this.radio.atcSay(p.stn, p.say), wait(airtime(p.say))]); } catch (e) { console.warn('atc voice', e); } finally { this.busy = false; this.release(p.stn, QUIET_AFTER); }
  }

  // ---------------------------------------------------------------- microphone
  async ensureMic() {
    if (this.mic) return true;
    const ctx = this.sys.sound?.audio?.ctx; if (!ctx || !navigator.mediaDevices?.getUserMedia) return false;
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: false, autoGainControl: true, channelCount: 1 } });
      const src = ctx.createMediaStreamSource(s), z = ctx.createGain(); z.gain.value = 0;
      // the mic stays open: the last half second is always kept, so a word begun just before SPACE is not cut
      const ring = []; this.ring = ring; let held = 0; const keep = 0.5 * ctx.sampleRate;
      const take = (c) => { if (this.tx) { this.tx.chunks.push(c); held = 0; } else { ring.push(c); held = ring.reduce((n, x) => n + x.length, 0); while (ring.length > 1 && held - ring[0].length >= keep) held -= ring.shift().length; } };
      let node;
      try {   // on the audio thread (micWorklet.js): the drawing can never break up your voice
        await ctx.audioWorklet.addModule(new URL('./micWorklet.js', import.meta.url)); node = new AudioWorkletNode(ctx, 'pilot-mic', { numberOfOutputs: 1, channelCount: 1, channelCountMode: 'explicit' });
        let flushed = null; node.port.onmessage = (e) => { if (e.data === 'flushed') flushed?.(); else take(e.data); };
        this.flushMic = () => Promise.race([new Promise((r) => { flushed = r; node.port.postMessage('flush'); }), wait(400)]);
      } catch (e) {   // very old browsers
        console.warn('mic worklet', e); node = ctx.createScriptProcessor(4096, 1, 1); node.onaudioprocess = (ev) => take(new Float32Array(ev.inputBuffer.getChannelData(0)));
      }
      src.connect(node); node.connect(z); z.connect(ctx.destination);
      this.mic = { s, sr: ctx.sampleRate }; return true;
    } catch (e) { console.warn('microphone', e); return false; }
  }
  async to16k(chunks) {
    const n = chunks.reduce((s, c) => s + c.length, 0); if (!n) return new Float32Array(0);
    const sr = this.mic.sr, buf = new AudioBuffer({ length: n, sampleRate: sr, numberOfChannels: 1 }); let o = 0; const d = buf.getChannelData(0);
    for (const c of chunks) { d.set(c, o); o += c.length; }
    const off = new OfflineAudioContext(1, Math.ceil((n * 16000) / sr), 16000), s = off.createBufferSource(); s.buffer = buf; s.connect(off.destination); s.start();
    return (await off.startRendering()).getChannelData(0).slice();
  }

  // ---------------------------------------------------------------- on-screen strip: frequency, callsign, last calls
  show(ch = this.txStation()) {
    const name = { ground: PLACE.ground, tower: PLACE.tower, approach: this.b?.stnName('approach') || PLACE.departure }[ch.pos] || '';
    this.hud.querySelector('.fq').textContent = `${ch.name} ${ch.f || ''}${name ? '  ' + name : ''}`;
    this.hud.querySelector('.cs').textContent = (this.b?.callsign ? this.b.callsign : 'Hold Space to talk') + (this.smart ? ' · Smart ATC' : '') + (this.pro?.state === 'loading' ? ` · better hearing ${this.pro.pct}%` : '');
  }
  say(who, text) {   // into the transcript (atcChat.js); while that is slid away only the notes still show for a moment
    if (this.chat) { const p = this.chat.line(who, text); if (!this.chat.away || who !== 'note') return p; }
    const lines = this.hud.querySelector('.lines'), d = document.createElement('div'); d.className = who;
    const b = document.createElement('b'); b.textContent = who === 'you' ? 'YOU  ' : who === 'atc' ? 'ATC  ' : ''; d.append(b, document.createTextNode(text));
    lines.appendChild(d); while (lines.children.length > 3) lines.firstChild.remove();
    setTimeout(() => { d.style.opacity = '0'; setTimeout(() => d.remove(), 700); }, 12000); return d;
  }
}
