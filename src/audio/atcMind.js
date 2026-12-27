// The controller's ears and tongue when Chrome's own language model is there (Gemini Nano, the browser's Prompt API: on this
// computer, no account, no limit). It never decides anything about aircraft:
//  - sheet(): the sim writes down what a controller would have on his screen, in words - you, your clearance, who is near,
//    the runways, the weather, what you said before - because a small model reads well and reckons badly;
//  - think(): the model says what you are asking for (one or more actions) and, for anything that is just talk, the answer;
//  - ask(): every action goes to atcBrain.js, which checks it against the real traffic and words the clearance.
// Each call is a fresh, short conversation with that sheet in it, so it can never fill up; the memory is `log` and `facts`.
import { plain } from './atcPhrases.js';
import { PLACE, RUNWAYS, DEP, ARR, NET } from '../world/airport.js';

const NM = 1852, m10 = (d) => (d < 950 ? `${Math.max(10, Math.round(d / 10) * 10)} m` : d < 3700 ? `${(d / 1000).toFixed(1)} km` : `${Math.round(d / NM)} miles`);
// what you can ask for -> the call atcBrain.js understands
const DO = {
  clearance: (a) => `request clearance ${a.place ? 'to ' + a.place : ''}`, pushback: () => 'request pushback', start_engines: () => 'request startup', taxi: (a) => `request taxi ${a.runway ? 'runway ' + a.runway : ''}`, change_runway: (a) => (a.runway ? `request runway ${a.runway}` : null), taxi_to_gate: () => 'request taxi to the gate',
  cross_runway: () => 'request to cross', ready_for_takeoff: () => 'ready for departure', land: (a) => `request landing ${a.runway ? 'runway ' + a.runway : ''}`, approach_vectors: (a) => `request vectors ${a.runway ? 'runway ' + a.runway : ''}`, change_altitude: (a) => (a.number ? `request climb ${a.number}` : null), change_heading: (a) => (a.number ? `request heading ${a.number}` : null),
  go_around: () => 'going around', stop_takeoff: () => 'rejecting takeoff', emergency: () => 'mayday', next_turn: () => 'which way next turn', where_am_i: () => 'where are we', why_waiting: () => 'why are we waiting', how_long: () => 'how long', who_is_that: (a) => `who is that traffic ${a.side || ''}`, weather: () => 'request weather', frequency: () => 'say frequency', say_again: () => 'say again', radio_check: () => 'radio check',
};
export const ACTIONS = [...Object.keys(DO), 'readback', 'talk'];
const SCHEMA = { type: 'object', additionalProperties: false, required: ['actions', 'reply', 'remember'], properties: {
  actions: { type: 'array', minItems: 1, maxItems: 3, items: { type: 'object', additionalProperties: false, required: ['do'], properties: { do: { type: 'string', enum: ACTIONS }, runway: { type: 'string' }, place: { type: 'string' }, number: { type: 'string' }, side: { type: 'string', enum: ['ahead', 'behind', 'left', 'right'] } } } },
  reply: { type: 'string' }, remember: { type: 'string' } } };
const SYSTEM = `You are an experienced, friendly air traffic controller talking on the radio to the pilot of an Airbus A320. Before each call you get your SHEET: everything you know right now. Trust only the sheet. The pilot may speak casually, in broken English or Hinglish, or ask several things at once.
Answer in JSON:
actions: what the pilot is asking for, in order, one to three. "readback" when the pilot only repeats or acknowledges your last instruction. "talk" for everything else: questions the sheet answers, problems, chat. Add runway like "31L", place for a destination city, number for an altitude in feet or a heading, side for which traffic.
reply: your spoken words, one or two short sentences, starting with the pilot's callsign. Answer the actual question from the sheet. If you do not know, say so. Never give a clearance in the reply (no taxi, crossing, line up, take-off, landing, altitude or heading instructions): the clearance is added for you.
remember: a few words worth knowing later about this flight (a sick passenger, low fuel, in a hurry), otherwise "".`;
const J = (actions, reply = '', remember = '') => JSON.stringify({ actions, reply, remember });
const SHOTS = [
  ['SHEET\nYou: Ground\nPilot: Jetblue 12, parked at the gate, engines off\nCleared: nothing yet\nPILOT SAYS: hey ground we wanna go to chicago and can you gimme push also', J([{ do: 'clearance', place: 'Chicago' }, { do: 'pushback' }], 'Jetblue 12, Ground, let me get you both.')],
  ['SHEET\nYou: Ground\nPilot: Jetblue 12, on taxiway Bravo\nCleared: taxi to runway 31L via B, K\nPILOT SAYS: bhai this 31 left is too far, 22 right de do', J([{ do: 'change_runway', runway: '22R' }], 'Jetblue 12, checking 22 right for you.')],
  ['SHEET\nYou: Ground\nPilot: Jetblue 12, parked at the gate, engines off\nPILOT SAYS: one of our passengers just fainted, we may need a doctor', J([{ do: 'talk' }], 'Jetblue 12, sorry to hear that, I am calling medical to your gate now. Tell me if you need to delay your departure.', 'passenger fainted at the gate, doctor called')],
  ['SHEET\nYou: Tower\nPilot: Jetblue 12, holding short of runway 31L\nYour last words: Jetblue 12, hold short runway three one left.\nPILOT SAYS: ok holding short 31 left jetblue 12', J([{ do: 'readback' }])],
].flatMap(([u, a]) => [{ role: 'user', content: u }, { role: 'assistant', content: a }]);
const LANG = { expectedInputs: [{ type: 'text', languages: ['en'] }], expectedOutputs: [{ type: 'text', languages: ['en'] }] };
// words that would be a clearance: only atcBrain.js gives those
const CLEARS = /\bclear(ed|ance)?\b.*\b(take ?-?off|land|cross|taxi|approach|push)\b|\b(line up|taxi (to|via)|cross runway|push ?back approved|climb|descend|turn (left|right)|fly heading|squawk|go ahead and (cross|taxi|push|take))\b/i;

export class AtcMind {
  constructor() { this.log = []; this.facts = []; this.state = 'off'; }
  static get here() { return typeof self !== 'undefined' && 'LanguageModel' in self; }
  static async available() { if (!AtcMind.here) return 'missing'; try { return await self.LanguageModel.availability(LANG); } catch (e) { return 'unavailable'; } }
  // the first time this downloads the model (Chrome keeps it), so it is started from a click
  async load(onPct = () => {}) {
    if (this.base) return this.base; this.state = 'loading';
    try { this.base = await self.LanguageModel.create({ ...LANG, initialPrompts: [{ role: 'system', content: SYSTEM }, ...SHOTS], monitor(m) { m.addEventListener('downloadprogress', (e) => onPct(Math.round(e.loaded * 100))); } }); this.state = 'ready'; return this.base; } catch (e) { this.state = 'failed'; throw e; }
  }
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
    if (this.facts.length) L.push(`Known about this flight: ${this.facts.join('; ')}`);
    if (this.log.length) L.push('Last calls: ' + this.log.slice(-6).map(([q, t]) => `${q}: ${t}`).join(' / '));
    return L.join('\n');
  }
  // something you mentioned long ago that is no longer on the sheet: found by its words
  recall(text) { const W = new Set((text.toLowerCase().match(/[a-z]{5,}/g) || []).filter((w) => !/^(about|there|their|where|which|would|could|should|please|again|ground|tower|runway|going)$/.test(w))); return this.log.slice(0, -6).filter(([q, t]) => q === 'pilot' && (t.toLowerCase().match(/[a-z]{5,}/g) || []).some((w) => W.has(w))).slice(-2).map((l) => l[1]); }

  // ------------------------------------------------------------------ one call, one fresh conversation
  async think(text, sheet, { signal, timeout = 9000 } = {}) {
    const base = await this.load(), ac = new AbortController(), t = setTimeout(() => ac.abort(), timeout); signal?.addEventListener('abort', () => ac.abort()); let s = null; const old = this.recall(text), t0 = performance.now();
    try {
      s = await base.clone({ signal: ac.signal });
      const raw = await s.prompt(`SHEET\n${sheet}${old.length ? `\nEarlier the pilot said: ${old.join(' / ')}` : ''}\nPILOT SAYS: ${text}`, { responseConstraint: SCHEMA, omitResponseConstraintInput: true, signal: ac.signal });
      const o = JSON.parse(raw); return { ...o, ms: performance.now() - t0, used: s.contextUsage ?? s.inputUsage, room: s.contextWindow ?? s.inputQuota };
    } finally { clearTimeout(t); s?.destroy(); }
  }
  note(text, o, said) { if (o?.remember && !this.facts.includes(o.remember)) { this.facts.push(String(o.remember).slice(0, 90)); if (this.facts.length > 12) this.facts.shift(); } this.log.push(['pilot', text]); if (said) this.log.push(['you', plain(said)]); if (this.log.length > 400) this.log.splice(0, 100); }
  // its own words are spoken only if they give no clearance and name nothing that is not here
  safe(reply) { if (!reply || reply.length > 320 || CLEARS.test(reply)) return false; const E = new Set(RUNWAYS.flatMap((r) => [r.le, r.he])), T = new Set(NET.edges.map((e) => e.name).filter(Boolean).map((n) => n.replace(/\d+$/, ''))); for (const m of reply.matchAll(/\brunway (\d{1,2}) ?(left|right|center|centre|[LRC]\b)?/gi)) { const n = m[1].padStart(2, '0') + (m[2] ? m[2][0].toUpperCase() : ''); if (![...E].some((x) => x === n || (!m[2] && x.startsWith(n)))) return false; } for (const m of reply.matchAll(/\btaxiway ([A-Z]{1,2})\b/g)) if (!T.has(m[1])) return false; return true; }

  // the pilot's call -> { say }, or null for "no answer needed"; throws when the model cannot answer (the caller falls back)
  async ask(text, stn, brain, getCtx) {
    if (!brain.f.cs) return brain.handle(text, stn, getCtx());   // the first call: who are you
    const o = await this.think(text, this.sheet(brain, stn, getCtx())), out = []; let quiet = false;
    for (const a of o.actions) {
      if (a.do === 'readback') { quiet = true; const r = brain.f.pending ? brain.handle(text, stn, getCtx()) : null; if (r?.say) out.push(r.say); continue; }
      if (a.do === 'talk') { if (this.safe(o.reply)) out.push(o.reply); continue; }
      const q = DO[a.do]?.(a); if (!q) continue; const r = brain.handle(q, stn, getCtx()); if (r?.say) out.push(r.say); if (brain.f.pending && o.actions.length > 1) brain.accept(brain.f.pending);
    }
    if (!out.length && !quiet) { const r = brain.handle(text, stn, getCtx()); if (r?.say) out.push(r.say); }
    const cs = brain.f.cs?.say, say = out.map((t, i) => (i && cs && t.startsWith(cs) ? t.slice(cs.length).replace(/^[, ]+/, '').replace(/^./, (c) => c.toUpperCase()) : t)).join(' '); this.note(text, o, say); return say ? { say, o } : null;
  }
}
