// The controller's ears and tongue when the smart ATC is switched on: a small language model (Qwen3.5 2B, 1 GB, downloaded
// once and kept by the browser) running on this computer, in mindWorker.js. No account, no limit, nothing sent anywhere.
// It never decides anything about aircraft:
//  - sheet(): the sim writes down what a controller would have on his screen, in words - you, your clearance, who is near,
//    the runways, the weather, what you said before - because a small model reads well and reckons badly;
//  - think(): the model turns your words into requests from a fixed list (a grammar allows nothing else), or, for anything
//    that is just talk, says something itself;
//  - ask(): every request goes to atcBrain.js, which checks it against the real traffic and words the clearance.
// Each call is a fresh, short conversation with that sheet in it, so it can never fill up; the memory is `log` and `facts`.
// Reading the sheet takes ~2 s, answering 0.2 - 1.5 s: so it reads while you are still holding SPACE (listen()).
import { plain } from './atcPhrases.js';
import { understand } from './atcBrain.js';
import { PLACE, RUNWAYS, DEP, ARR, NET } from '../world/airport.js';

export const MODEL = 'Qwen3.5-2B-q4f16_1-MLC';
const NM = 1852, m10 = (d) => (d < 950 ? `${Math.max(10, Math.round(d / 10) * 10)} m` : d < 3700 ? `${(d / 1000).toFixed(1)} km` : `${Math.round(d / NM)} miles`);
// each request: what the model is told it means, and the call atcBrain.js understands
const DO = {
  request_clearance: ['CITY = wants the route clearance to a city', (a) => `request clearance to ${a}`], request_pushback: ['= wants to be pushed back', () => 'request pushback'], start_engines: ['= wants to start engines', () => 'request startup'], request_taxi: ['= wants to taxi to the runway', () => 'request taxi'],
  change_runway: ['22R = wants a different runway', (a) => `request runway ${a}`], back_to_gate: ['= wants to return to the gate or park', () => 'request taxi to the gate'], cross_runway: ['= wants to cross a runway', () => 'request to cross'], ready_for_takeoff: ['= ready to go', () => 'ready for departure'], request_landing: ['= wants to land', () => 'request landing'],
  request_approach: ['= wants vectors or the ILS', () => 'request vectors'], change_altitude: ['4000 = wants to climb or descend', (a) => (a === 'lower' ? 'request descend' : a ? `request climb ${+a < 100 ? a + '000' : +a < 1000 ? 'flight level ' + a : a}` : 'request climb')], change_heading: ['270 = wants a heading or turn', (a) => `request heading ${a}`], go_around: ['= says he goes around', () => 'going around'], stop_takeoff: ['= says he rejects the take-off', () => 'rejecting takeoff'], mayday: ['= an engine fire, engine failure or other emergency of the aircraft', () => 'mayday'],
  next_turn: ['= lost, or asks where to turn', () => 'which way next turn'], where_am_i: ['= asks which taxiway he is on', () => 'where are we'], why_waiting: ['= asks why he has to wait', () => 'why are we waiting'], how_long: ['= asks how long it takes', () => 'how long'], who_is: ['ahead = asks which aircraft is ahead / behind / left / right', (a) => `who is that traffic ${a}`],
  weather: ['= asks about weather, wind or rain', () => 'request weather'], say_again: ['= wants your last message repeated', () => 'say again'], radio_check: ['= asks if you hear him', () => 'radio check'], how_far: ['= asks how many miles he is from the airport', () => 'position check'], which_runway: ['= asks which runway he gets', () => 'what runway in use'], readback: ['= only repeats or acknowledges your instruction', null],
};
const SYSTEM = `You are an air traffic controller. You read what the pilot says on the radio and decide what he wants. Pilots talk casually, sometimes in Hinglish.
Output one or more of these requests, joined with " + ":
${Object.entries(DO).map(([k, [d]]) => `${k} ${d}`).join('\n')}
Or, for anything else (problems, questions, chat), output: say: and one or two short, friendly, helpful sentences, using the SHEET. Never give a clearance there. You are a real person in the tower: never mention a simulation.`;
const SHOTS = [
  ['captain wants to go back and park, forgot something', 'back_to_gate'], ['bhaiya engine chalu kar du kya', 'start_engines'], ['sorry what was that', 'say_again'], ['man why am i sitting here doing nothing', 'why_waiting'], ['we have a drunk guy fighting in the back', 'say: Understood, that sounds unpleasant. I can have police meet you at the gate, just tell me what you need.'],
  ['gimme taxi and which way do i go', 'request_taxi + next_turn'], ['our passenger just fainted man', 'say: Sorry to hear that, I am calling medical for you now. Do you want to go back to the gate?'], ['bhai 31 left bahut door hai, 22 right de do', 'change_runway 22R'], ['kidhar mudna hai abhi', 'next_turn'], ['ok hold short of 31 left, jetblue 12', 'readback'],
  ['we wanna go to chicago, and push us please', 'request_clearance Chicago + request_pushback'], ['you guys having a good shift?', 'say: Not bad at all, thanks for asking. How is your day going up there?'], ['how come we are not moving', 'why_waiting'],
];
const PRE = [{ role: 'system', content: SYSTEM }, ...SHOTS.flatMap(([u, a]) => [{ role: 'user', content: 'PILOT: ' + u }, { role: 'assistant', content: a }])];
const ARG = { request_clearance: 'city', change_runway: 'rwy', change_altitude: 'num', change_heading: 'num', who_is: 'side' };
// on the ground only what makes sense on the ground, in the air only what makes sense there
const AIR = ['request_landing', 'request_approach', 'change_altitude', 'change_heading', 'go_around', 'how_far'], GND = ['request_clearance', 'request_pushback', 'start_engines', 'request_taxi', 'back_to_gate', 'cross_runway', 'ready_for_takeoff', 'stop_takeoff', 'next_turn', 'where_am_i'];
const grammar = (ground) => `root ::= act | act " + " act | act " + " act " + " act | "say: " txt
act ::= ${Object.keys(DO).filter((k) => !(ground ? AIR : GND).includes(k)).map((k) => (ARG[k] ? `"${k} " ${ARG[k]}` : `"${k}"`)).join(' | ')}
side ::= "ahead" | "behind" | "left" | "right"
city ::= [A-Z] [a-z]{2,14} (" " [A-Z] [a-z]{2,12})?
rwy ::= [0-9] [0-9]? [LRC]?
num ::= [0-9]{2,5}
txt ::= [A-Z] [A-Za-z0-9 ,.?!'-]{8,220}`;
// never left to a model
const URGENT = /\b(mayday|pan pan|going around|go around|missed approach|reject(ing|ed)?|abort(ing|ed)?|stopping)\b/, FIRE = /\b(engine|wing|cabin|cockpit)\b.*\b(fire|failed|failure|smoke)\b|\bon fire\b|\blost (an?|both|one|our|the)( \w+)? engines?\b/;
const bare = (t) => String(t).replace(/<think>[\s\S]*?<\/think>\s*/, '').trim();
// words that would be a clearance: only atcBrain.js gives those
const CLEARS = /\bhold short\b|\bclear(ed|ance)?\b.*\b(take ?-?off|land|cross|taxi|approach|push)\b|\b(line up|taxi (to|via)|cross runway|push ?back approved|climb|descend|turn (left|right)|fly heading|squawk|go ahead and (cross|taxi|push|take))\b/i;

export class AtcMind {
  constructor() { this.log = []; this.facts = []; this.state = 'off'; this.n = 0; this.jobs = new Map(); this.last = Promise.resolve(); }
  // can this computer run it, and is it already downloaded?
  static async available() { try { const g = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' }); if (!g?.features.has('shader-f16')) return 'missing'; const c = await caches.open('webllm/model'), k = await c.keys(); return k.filter((r) => r.url.includes(MODEL)).length > 25 ? 'here' : 'download'; } catch { return 'missing'; } }
  job(o, onPct) { const id = ++this.n; return new Promise((res, rej) => { this.jobs.set(id, { res, rej, onPct }); this.w.postMessage({ ...o, id }); }); }
  load(onPct) {
    this.onPct = onPct || this.onPct; if (this.ready) return this.ready; this.state = 'loading';
    this.w = new Worker(new URL('./mindWorker.js', import.meta.url), { type: 'module' });
    this.w.onmessage = ({ data: m }) => { const j = this.jobs.get(m.id); if (!j) return; if (m.pct !== undefined) { j.onPct?.(m); return; } this.jobs.delete(m.id); if (m.error) j.rej(new Error(m.error)); else j.res(m); };
    this.w.onerror = (e) => { for (const j of this.jobs.values()) j.rej(new Error(e.message || 'the AI stopped')); this.jobs.clear(); };
    return (this.ready = this.job({ op: 'load', model: MODEL }, (m) => this.onPct?.(m)).then(async () => { this.state = 'warming'; for (const ground of [true, false]) await this.think('radio check', 'You: Ground', { ground, timeout: 60000 }); this.heard = null; this.state = 'ready'; }).catch((e) => { this.unload(); this.state = 'failed'; throw e; }));   // (one trial run: the graphics programs are built now, not on your first call)
  }
  unload() { this.w?.terminate(); this.w = null; this.ready = null; this.heard = null; this.state = 'off'; for (const j of this.jobs.values()) j.rej(new Error('switched off')); this.jobs.clear(); this.last = Promise.resolve(); }
  // one thing at a time
  chat(messages, grammar, max) { const r = this.last.then(() => this.job({ op: 'chat', messages, grammar, max })); this.last = r.catch(() => {}); return r; }
  reset() { this.log = []; this.facts = []; }

  // ------------------------------------------------------------------ the controller's screen, in words
  sheet(brain, stn, x) {
    const c = brain.ctl, f = brain.f, L = [], P = (t) => plain(t), me = f.cs?.display || 'callsign not given yet', w = c.windNow(), name = { ground: PLACE.ground, tower: PLACE.tower, approach: PLACE.departure }[stn];
    L.push(`You: ${P(name)}`);
    L.push(`Pilot: ${me}, ` + (x.onGround ? `${x.gate ? 'parked at the gate' : 'on ' + P(c.whereAmI(x.p))}, ${x.v < 1 ? 'stopped' : Math.round(x.v) + ' knots'}, ${x.engines ? x.engines + ' engine' + (x.engines > 1 ? 's' : '') + ' running' : 'engines off'}` : `flying, ${Math.round(x.ft / 100) * 100} feet, heading ${Math.round(x.hdg)}, ${m10(Math.hypot(...x.p))} from the airport`));
    brain.c = x; const a = f.rt ? brain.along() : null, done = [f.clr && `flight to ${f.dest || 'destination'}`, f.pushOk && !f.taxiOk && 'pushback', f.rt && f.route && `taxi ${f.rt.stand ? 'to the gate' : 'to runway ' + f.rwy} via ${P(f.route)}`, f.phase === 'holdShort' && 'hold short', f.phase === 'luw' && 'line up and wait', f.phase === 'takeoff' && 'take-off', f.phase === 'land' && 'landing'].filter(Boolean);
    L.push(`Cleared: ${done.join('; ') || 'nothing yet'}. Planned runway ${f.rwy}`);
    if (a && f.rt) { const n = f.rt.steps?.find((q) => q.s > a.s + 15), k = f.rt.cross.find((q) => !q.done); if (n) L.push(`Next turn: ${n.dir} on ${n.name} in ${m10(n.s - a.s)}`); if (k) L.push(`Runway ${k.end} on the way: ${k.ok ? 'may cross' : 'hold short'}`); }
    let r = null; try { r = brain.reasonNow(); } catch { /* nothing to wait for */ } if (r) L.push(`Waiting because: ${P(r.why)}, number ${r.n}, about ${Math.max(1, Math.round(r.sec / 60))} min`);
    const N = c.around(x.p, x.hdg, x.onGround ? 1200 : 15000).slice(0, 5); L.push('Near the pilot: ' + (N.map((q) => `${P(c.who(q.a))} ${m10(q.d)} ${q.side}, ${q.a.v < 0.5 && q.a.state === 'taxi' ? 'stopped, ' : ''}${P(c.doing(q.a))}`).join('; ') || 'nobody moving'));
    for (const R of RUNWAYS) { const u = c.user(R, 6000); if (u || DEP.includes(R.le) || DEP.includes(R.he) || ARR.includes(R.le) || ARR.includes(R.he)) L.push(`Runway ${R.id}: ${u ? 'busy, ' + P(c.reason(u, R.le, true)) : 'free'}`); }
    const e = c.env(); L.push(`Take-offs ${DEP.join(', ')}, landings ${ARR.join(', ')}. Wind ${w.d} at ${w.kt} knots, ${e.mmh > 0.2 ? 'rain' : 'dry'}, visibility ${Math.round(e.vis)} km`);
    if (this.facts.length) L.push(`The pilot told you earlier: ${this.facts.join('; ')}`);
    if (this.log.length) L.push('Last calls: ' + this.log.slice(-4).map(([q, t]) => `${q}: ${t}`).join(' / '));
    return L.join('\n');
  }
  // something you mentioned long ago that is no longer on the sheet: found by its words
  recall(text) { const W = new Set((text.toLowerCase().match(/[a-z]{5,}/g) || []).filter((w) => !/^(about|there|their|where|which|would|could|should|please|again|ground|tower|runway|going)$/.test(w))); return this.log.slice(0, -6).filter(([q, t]) => q === 'pilot' && (t.toLowerCase().match(/[a-z]{5,}/g) || []).some((w) => W.has(w))).slice(-2).map((l) => l[1]); }

  // ------------------------------------------------------------------ one call, one fresh conversation
  // read the sheet (while the pilot is still talking); the model keeps it in mind for the call that follows
  read(sheet) { const m = [...PRE, { role: 'user', content: 'SHEET\n' + sheet }], h = { t: performance.now(), sheet }; h.p = this.chat(m, 'root ::= "Ready"', 12).then((r) => [...m, { role: 'assistant', content: r.out }]); h.p.catch(() => {}); return (this.heard = h), h.p; }
  listen(brain, stn, x) { if (this.state === 'ready' && stn && brain?.f.cs) this.read(this.sheet(brain, stn, x)); }
  async think(text, sheet, { timeout = 9000, ground = true } = {}) {
    let T = null; const late = new Promise((_, rej) => { T = setTimeout(() => { this.w?.postMessage({ op: 'stop' }); rej(new Error('too slow')); }, timeout); });
    const run = async () => {
      const h = this.heard, m = await (h && performance.now() - h.t < 40000 && (sheet === null || h.sheet === sheet) ? h.p : this.read(sheet)); this.heard = null; const t0 = performance.now(), old = this.recall(text);
      const r = await this.chat([...m, { role: 'user', content: (old.length ? `Earlier the pilot said: ${old.join(' / ')}\n` : '') + 'PILOT: ' + text }], grammar(ground), 70), raw = bare(r.out);
      return raw.startsWith('say:') ? { actions: [], reply: raw.slice(4).trim().replace(/([.!?])[^.!?]*$/, '$1'), ms: performance.now() - t0 } : { actions: raw.split(' + ').map((q) => { const i = q.indexOf(' '); return i < 0 ? { do: q } : { do: q.slice(0, i), arg: q.slice(i + 1) }; }).filter((q) => DO[q.do]).map((q) => this.fix(q, text)), reply: '', ms: performance.now() - t0 };
    };
    try { return await Promise.race([run(), late]); } finally { clearTimeout(T); }
  }
  // a small model can make up a number or a side: only what the pilot really said counts
  fix(q, text) {
    const t = ` ${understand(text) || ''} `, d = String(q.arg || '').replace(/\D/g, '').replace(/^0+/, '');
    if (q.do === 'who_is') { const m = t.match(/\b(ahead|front|behind)\b/) || t.match(/\b(left|right)\b/); return { ...q, arg: m ? (m[1] === 'front' ? 'ahead' : m[1]) : '' }; }
    if (q.do === 'how_long' && /\bhow far\b.*\b(airport|field|miles|out)\b/.test(t)) return { do: 'how_far' };
    if (q.do === 'change_runway' && (/\b(what|which) runway\b/.test(t) || !new RegExp(`\\b0?${d}(?!\\d)`).test(t))) return { do: 'which_runway' };
    if (q.do === 'change_altitude' && !new RegExp(`\\b${d}(0|\\b)`).test(t)) return { do: 'change_altitude', arg: /\b(down|lower|descend|descent)\b/.test(t) ? 'lower' : '' };
    return q;
  }
  // repeating what was just said, or "roger" - not every sentence with a number in it
  readsBack(t, brain) { const p = brain.f.pending; return !!p && !!t && (p.keys.some((k) => new RegExp(k.src).test(t)) || /\b(wilco|roger|copied|copy)\b/.test(t) || (/\b\d{2,4}\b/.test(t.replace(brain.f.cs?.num || '#', '')) && t.split(/\s+/).length < 14)); }
  // what you tell him that is not a request is worth keeping: a sick passenger, low fuel, a hurry
  note(text, o, said) { if (o?.reply && !/\?\s*$/.test(text) && text.trim().split(/\s+/).length > 4 && !/^(what|who|why|how|when|where|can|could|do|does|is|are|any)\b/i.test(text)) { this.facts.push(text.trim().slice(0, 100)); if (this.facts.length > 6) this.facts.shift(); } this.log.push(['pilot', text]); if (said) this.log.push(['you', plain(said)]); if (this.log.length > 400) this.log.splice(0, 100); }
  // its own words are spoken only if they give no clearance and name nothing that is not here
  safe(reply) { if (!reply || reply.length > 320 || CLEARS.test(reply)) return false; const E = new Set(RUNWAYS.flatMap((r) => [r.le, r.he])), T = new Set(NET.edges.map((e) => e.name).filter(Boolean).map((n) => n.replace(/\d+$/, ''))); for (const m of reply.matchAll(/\brunway (\d{1,2}) ?(left|right|center|centre|[LRC]\b)?/gi)) { const n = m[1].padStart(2, '0') + (m[2] ? m[2][0].toUpperCase() : ''); if (![...E].some((x) => x === n || (!m[2] && x.startsWith(n)))) return false; } for (const m of reply.matchAll(/\btaxiway ([A-Z]{1,2})\b/g)) if (!T.has(m[1])) return false; return true; }

  // the pilot's call -> { say }, or null for "no answer needed"; throws when the model cannot answer (the caller falls back)
  async ask(text, stn, brain, getCtx) {
    const t = understand(text) || ''; if (!brain.f.cs) { this.heard = null; return brain.handle(text, stn, getCtx()); }   // the first call: who are you
    if (this.readsBack(t, brain) && brain.isReadback(t)) { this.heard = null; const r = brain.handle(text, stn, getCtx()); this.note(text, null, r?.say); return r; }   // read-backs are checked, not interpreted
    if (URGENT.test(t) || FIRE.test(text.toLowerCase())) { this.heard = null; const r = brain.handle(URGENT.test(t) ? text : 'mayday', stn, getCtx()); this.note(text, null, r?.say); return r; }
    const x = getCtx(), o = await this.think(text, this.heard ? null : this.sheet(brain, stn, x), { ground: x.onGround }), out = [], cs = brain.f.cs.say; let quiet = false;
    for (const a of o.actions) { if (a.do === 'readback') { quiet = true; if (brain.f.pending) brain.accept(brain.f.pending); continue; } if (brain.f.pending) brain.accept(brain.f.pending); const r = brain.handle(DO[a.do][1](a.arg || ''), stn, getCtx()); if (r?.say) out.push(r.say); }
    if (o.reply && this.safe(o.reply)) out.push(`${cs}, ${o.reply}`);
    if (!out.length && !quiet) { const r = brain.handle(text, stn, getCtx()); if (r?.say) out.push(r.say); }
    const say = out.map((q, i) => (i && q.startsWith(cs) ? q.slice(cs.length).replace(/^[, ]+/, '').replace(/^./, (c) => c.toUpperCase()) : q)).join(' '); this.note(text, o, say); return say ? { say, o } : null;
  }
}
