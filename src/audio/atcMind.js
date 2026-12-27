// The smart ATC: a small language model (Llama 3.2 3B, 1.7 GB, downloaded once and kept by the browser) running on this
// computer, in mindWorker.js. No account, no limit, nothing sent anywhere. It is the person in the tower: it does all the
// talking and goes wherever you take the conversation. The one thing it cannot do is clear an aircraft:
//  - sheet(): the sim writes down what a controller would have on his screen, in words - you, your clearance, who is near,
//    the runways, the weather - because a small model reads well and reckons badly;
//  - think(): it answers you itself, or, when you ask for something that needs a clearance, names it from a fixed list;
//  - ask(): those requests go to atcBrain.js, which checks them against the real traffic and words the clearance.
// It is one running conversation, so each call only adds what is new (the lines of the sheet that changed, and your words):
// that is what keeps it quick. When it grows too long it starts afresh with the last few exchanges and what matters (`facts`).
import { plain } from './atcPhrases.js';
import { understand, cityIn } from './atcBrain.js';
import { PLACE, RUNWAYS, DEP, ARR, NET } from '../world/airport.js';

export const MODEL = 'Llama-3.2-3B-Instruct-q4f16_1-MLC';

const NM = 1852, m10 = (d) => (d < 950 ? `${Math.max(10, Math.round(d / 10) * 10)} m` : d < 3700 ? `${(d / 1000).toFixed(1)} km` : `${Math.round(d / NM)} miles`);
// what needs a clearance: what the model is told it means, and the call atcBrain.js understands
const DO = {
  clearance: ['CITY (route clearance to a city)', (a) => (a ? `request clearance to ${a}` : 'request clearance')], pushback: ['', () => 'request pushback'], start_engines: ['', () => 'request startup'], taxi: ['(to the runway)', () => 'request taxi'], change_runway: ['22R', (a) => `request runway ${a}`], back_to_gate: ['', () => 'request taxi to the gate'], cross_runway: ['', () => 'request to cross'], takeoff: ['(he is ready to go)', () => 'ready for departure'],
  land: ['', () => 'request landing'], approach: ['(vectors or ILS)', () => 'request vectors'], altitude: ['4000', (a) => (a === 'lower' ? 'request descend' : a ? `request climb ${+a < 100 ? a + '000' : +a < 1000 ? 'flight level ' + a : a}` : 'request climb')], heading: ['270', (a) => `request heading ${a}`],
};
const ARG = { clearance: 'city', change_runway: 'rwy', altitude: 'num', heading: 'num' }, AIR = ['land', 'approach', 'altitude', 'heading'];
const SYSTEM = `You are Dave, an air traffic controller on the radio with an airline pilot. You are a real person: relaxed, quick, funny, warm, with your own opinions and stories, and you enjoy a chat.
Go wherever the pilot takes the conversation: sport, food, films, family, jokes, gossip, life, anything. Really answer him, react to what he just said, have an opinion, sometimes ask something back. Never drag him back to work, never offer help he did not ask for, never say you are an AI or that this is a simulation.
Call him by the callsign on the SCREEN now and then. Talk the way he talks. If he uses Hindi words, mix in a little Hindi in Roman letters. Radio talk is short: one short spoken sentence, two at most, under 25 words in all.
SCREEN lines tell you what is true right now. When he asks about traffic, weather, waiting, his position or his route, answer in your own words from the SCREEN, and do not make things up. Otherwise do not mention it.
Only when he wants one of these, answer with # and its name instead (several joined with +); the tower computer then gives the clearance: ${Object.entries(DO).map(([k, [d]]) => ('#' + k + ' ' + d).trim()).join(', ')}. Never give a clearance in your own words.`;
const SHOTS = [
  ['SCREEN\nPilot: Jetblue 12, parked at the gate\nWaiting because: a 737 is pushing back behind him, about 2 min\nPILOT: hey dave how is it going', 'Hey hey, not bad at all. Coffee number three and nobody has yelled at me yet. You?'],
  ['PILOT: haha same. we wanna go to chicago and push us please', '#clearance Chicago+pushback'], ['PILOT: why are we still sitting here man', 'There is a 737 pushing back right behind you, give him two minutes. He drives like my grandmother.'],
  ['PILOT: did you see the game last night', 'I did, and I want those three hours of my life back. Who are you even supporting?'], ['PILOT: bhai 31 left bahut door hai, 22 right de do', '#change_runway 22R'], ['PILOT: ok we are ready lets go', '#takeoff'], ['PILOT: my copilot is feeling sick', 'Oh no, poor guy. Was it the airport sushi? Shout if you want a doctor to meet you.'],
];
const shot = ([u, a]) => [{ role: 'user', content: u }, { role: 'assistant', content: a }], PRE = [{ role: 'system', content: SYSTEM }, ...SHOTS.flatMap(shot)];
const grammar = (ground) => `root ::= "#" act ("+" act)? ("+" act)? | txt
act ::= ${Object.keys(DO).filter((k) => ground !== AIR.includes(k)).map((k) => (ARG[k] ? `"${k} " ${ARG[k]}` : `"${k}"`)).join(' | ')}
city ::= [A-Z] [a-z]{2,14} (" " [A-Z] [a-z]{2,12})?
rwy ::= [0-9] [0-9]? [LRC]?
num ::= [0-9]{2,5}
txt ::= [A-Z] [A-Za-z0-9 ,.?!'-]{2,260}`;
// never left to a model
const URGENT = /\b(mayday|pan pan|going around|go around|missed approach|reject(ing|ed)?|abort(ing|ed)?)\b/, FIRE = /\b(engine|wing|cabin|cockpit)\b.*\b(fire|failed|failure|smoke)\b|\bon fire\b|\blost (an?|both|one|our|the)( \w+)? engines?\b/;
// words that would be a clearance: only atcBrain.js gives those
const CLEARS = /\bcleared\b.*\b(take ?-?off|land|cross|taxi|approach|push)\b|\b(line up and wait|taxi (to|via)|cross runway|hold short|push ?back approved|(climb|descend) (to|and)|turn (left|right) heading|fly heading|squawk)\b/i;

export class AtcMind {
  constructor() { this.facts = []; this.state = 'off'; this.n = 0; this.jobs = new Map(); this.last = Promise.resolve(); this.reset(); }
  // can this computer run it, and is it already downloaded?
  static async available() { try { const g = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' }); if (!g?.features.has('shader-f16')) return 'missing'; const c = await caches.open('webllm/model'), k = await c.keys(); return k.filter((r) => r.url.includes(MODEL)).length > 50 ? 'here' : 'download'; } catch { return 'missing'; } }
  job(o, onPct) { const id = ++this.n; return new Promise((res, rej) => { this.jobs.set(id, { res, rej, onPct }); this.w.postMessage({ ...o, id }); }); }
  load(onPct) {
    this.onPct = onPct || this.onPct; if (this.ready) return this.ready; this.state = 'loading';
    this.w = new Worker(new URL('./mindWorker.js', import.meta.url), { type: 'module' });
    this.w.onmessage = ({ data: m }) => { const j = this.jobs.get(m.id); if (!j) return; if (m.pct !== undefined || m.text !== undefined) { j.onPct?.(m); return; } this.jobs.delete(m.id); if (m.error) j.rej(new Error(m.error)); else j.res(m); };
    this.w.onerror = (e) => { for (const j of this.jobs.values()) j.rej(new Error(e.message || 'the AI stopped')); this.jobs.clear(); };
    return (this.ready = this.job({ op: 'load', model: MODEL }, (m) => this.onPct?.(m)).then(async () => { this.state = 'warming'; await this.chat([...PRE, { role: 'user', content: 'PILOT: hello' }], grammar(false), 4); this.reset(); const u = { role: 'user', content: 'PILOT: hello tower guys' }, r = await this.chat([...PRE, u], grammar(true), 24); this.h.push(u, { role: 'assistant', content: r.out }); this.state = 'ready'; this.tidy(); }).catch((e) => { this.unload(); this.state = 'failed'; throw e; }));   // (trial runs: the graphics programs are built now, not on your first call)
  }
  // models of earlier versions are deleted from this computer
  async tidy() { try { const c = await caches.open('webllm/model'); for (const k of await c.keys()) if (/Qwen3\.5-2B|gemma-2-2b/.test(k.url)) await c.delete(k); } catch { /* nothing to tidy */ } }
  unload() { this.w?.terminate(); this.w = null; this.ready = null; this.state = 'off'; for (const j of this.jobs.values()) j.rej(new Error('switched off')); this.jobs.clear(); this.last = Promise.resolve(); }
  // one thing at a time
  chat(messages, g, max, onText) { const r = this.last.then(async () => { this.thinking = this.state === 'ready'; try { return await this.job({ op: 'chat', messages, grammar: g, max }, (m) => onText?.(m.text)); } finally { this.thinking = false; } }); this.last = r.catch(() => {}); return r; }
  reset() { this.h = [...PRE]; this.size = 0; this.seen = new Set(); this.given = []; if (this.flight !== undefined) this.facts = []; this.flight = 1; }

  // ------------------------------------------------------------------ the controller's screen, in words
  sheet(brain, stn, x) {
    const c = brain.ctl, f = brain.f, L = [], P = (t) => plain(t), me = f.cs?.display || 'callsign not given yet', w = c.windNow(), name = { ground: PLACE.ground, tower: PLACE.tower, approach: PLACE.departure }[stn];
    L.push(`You are on: ${P(name)}, ${PLACE.city}`);
    L.push(`Pilot: ${me}, ` + (x.onGround ? `${x.gate ? 'parked at the gate' : 'on ' + P(c.whereAmI(x.p))}, ${x.v < 1 ? 'stopped' : Math.round(x.v) + ' knots'}, ${x.engines ? x.engines + ' engine' + (x.engines > 1 ? 's' : '') + ' running' : 'engines off'}` : `flying, ${Math.round(x.ft / 100) * 100} feet, heading ${Math.round(x.hdg)}, ${m10(Math.hypot(...x.p))} from the airport`));
    brain.c = x; const a = f.rt ? brain.along() : null, done = [f.clr && `flight to ${f.dest || 'destination'}`, f.pushOk && !f.taxiOk && 'pushback', f.rt && f.route && `taxi ${f.rt.stand ? 'to the gate' : 'to runway ' + f.rwy} via ${P(f.route)}`, f.phase === 'holdShort' && 'hold short', f.phase === 'luw' && 'line up and wait', f.phase === 'takeoff' && 'take-off', f.phase === 'land' && 'landing'].filter(Boolean);
    L.push(`Cleared: ${done.join('; ') || 'nothing yet'}. Planned runway ${f.rwy}`);
    if (a && f.rt) { const n = f.rt.steps?.find((q) => q.s > a.s + 15), k = f.rt.cross.find((q) => !q.done); if (n) L.push(`Next turn: ${n.dir} on ${n.name} in ${m10(n.s - a.s)}`); if (k) L.push(`Runway ${k.end} on the way: ${k.ok ? 'may cross' : 'hold short'}`); }
    let r = null; try { r = brain.reasonNow(); } catch { /* nothing to wait for */ } if (r) L.push(`Waiting because: ${P(r.why)}, number ${r.n}, about ${Math.max(1, Math.round(r.sec / 60))} min`);
    const N = c.around(x.p, x.hdg, x.onGround ? 1200 : 15000).slice(0, 5); L.push('Near the pilot: ' + (N.map((q) => `${P(c.who(q.a))} ${m10(q.d)} ${q.side}, ${q.a.v < 0.5 && q.a.state === 'taxi' ? 'stopped, ' : ''}${P(c.doing(q.a))}`).join('; ') || 'nobody moving'));
    for (const R of RUNWAYS) { const u = c.user(R, 6000); if (u || DEP.includes(R.le) || DEP.includes(R.he) || ARR.includes(R.le) || ARR.includes(R.he)) L.push(`Runway ${R.id}: ${u ? 'busy, ' + P(c.reason(u, R.le, true)) : 'free'}`); }
    const e = c.env(); L.push(`Take-offs ${DEP.join(', ')}, landings ${ARR.join(', ')}. Wind ${w.d} at ${w.kt} knots, ${e.mmh > 0.2 ? 'rain' : 'dry'}, visibility ${Math.round(e.vis)} km`);
    return L.join('\n');
  }
  // ------------------------------------------------------------------ the conversation
  // only what is new on the screen since the last call
  news(sheet) { const L = sheet.split('\n'), out = L.filter((x) => !this.seen.has(x)); this.seen = new Set(L); return out; }
  async think(text, sheet, { timeout = 25000, ground = true, onText = null } = {}) {
    if (this.size > 3300) { const keep = this.h.slice(PRE.length).slice(-8).map((m) => (m.role === 'user' ? { ...m, content: m.content.slice(m.content.indexOf('PILOT:')) } : m)); this.h = [...PRE, ...keep]; this.seen = new Set(); if (this.facts.length) this.given.push('Earlier the pilot told you: ' + this.facts.join('; ')); }
    const N = [...this.news(sheet), ...this.given.splice(0)], u = { role: 'user', content: (N.length ? 'SCREEN\n' + N.join('\n') + '\n' : '') + 'PILOT: ' + text }, t0 = performance.now(); let T = null; const late = new Promise((_, rej) => { T = setTimeout(() => { this.w?.postMessage({ op: 'stop' }); rej(new Error('too slow')); }, timeout); });
    try {
      const r = await Promise.race([this.chat([...this.h, u], grammar(ground), 48, onText), late]), raw = String(r.out).trim(); this.h.push(u, { role: 'assistant', content: r.out }); this.size = (this.size || 1100) + (r.tokens || 60) + 50; const ms = performance.now() - t0; this.rate = r.rate;
      if (raw[0] !== '#') return { actions: [], reply: /[.!?]$/.test(raw) ? raw : raw.replace(/([.!?])[^.!?]*$/, '$1'), ms };
      return { actions: raw.slice(1).split('+').map((q) => { const i = q.indexOf(' '); return i < 0 ? { do: q } : { do: q.slice(0, i), arg: q.slice(i + 1).trim() }; }).filter((q) => DO[q.do]).map((q) => this.fix(q, text)), reply: '', ms };
    } finally { clearTimeout(T); }
  }
  // asked for in so many words: a clearance is never lost in small talk
  plainly(t, brain, x) {
    const f = brain.f, out = [], q = /\b(why|how come|who|did you|do you|remember|have you|is he|are they|was)\b/.test(t); if (q) return out; const city = cityIn(t);
    if (x.onGround) {
      if (!f.clr && ((city && /\b(to|for|going|fly|flying|route|clearance|destination)\b/.test(t)) || /\b(request|need|get|give|ready for|looking for)\b.*\bclearance\b/.test(t))) out.push({ do: 'clearance', arg: city || '' });
      if (!f.pushOk && /\bpush(ed)?\b.*\b(back|us|start)\b|\bpushback\b/.test(t)) out.push({ do: 'pushback' });
      if (/\b(start|chalu|on kar)\w*\b.*\bengines?\b|\bengines?\b.*\b(start|chalu|on kar)/.test(t) && !f.startup) out.push({ do: 'start_engines' });
      if (/\b(request|ready|want|wanna|need|can we|could we|may we|give us|gimme|permission)\b.*\btaxi\b/.test(t) && !/\bgate\b/.test(t)) out.push({ do: 'taxi' });
      if (/\bready\b.*\b(departure|takeoff|to (go|roll))\b/.test(t) && f.taxiOk) out.push({ do: 'takeoff' });
    }
    return out;
  }
  // a small model can make up a number: only what the pilot really said counts
  fix(q, text) {
    const t = ` ${understand(text) || ''} `, d = String(q.arg || '').replace(/\D/g, '').replace(/^0+/, '');
    if (q.do === 'change_runway' && !new RegExp(`\\b0?${d}(?!\\d)`).test(t)) return { do: 'ask_runway' };
    if (q.do === 'altitude' && !new RegExp(`\\b${d}(0|\\b)`).test(t)) return { do: 'altitude', arg: /\b(down|lower|descend|descent)\b/.test(t) ? 'lower' : '' };
    return q;
  }
  // repeating what was just said, or "roger" - not every sentence with a number in it
  readsBack(t, brain) { const p = brain.f.pending; return !!p && !!t && !/\b(how|what|why|who|when|did|do you|are you)\b/.test(t) && t.split(/\s+/).length < 22 && (p.keys.some((k) => new RegExp(k.src).test(t)) || /\b(wilco|roger|copied|copy)\b/.test(t) || (/\b\d{2,4}\b/.test(t.replace(brain.f.cs?.num || '#', '')) && t.split(/\s+/).length < 14)); }
  // what you tell him about the flight is worth keeping
  note(text) { if (/\b(sick|ill|pain|doctor|medical|fuel|hurry|late|delay|broken|leak|problem|passenger|crew|name|birthday|wife|son|daughter|first time)\b/i.test(text) && !/\?\s*$/.test(text)) { this.facts.push(text.trim().slice(0, 100)); if (this.facts.length > 6) this.facts.shift(); } }
  // a sentence that gives a clearance, or names a runway or taxiway that is not here, is not spoken
  safe(reply) {
    const E = RUNWAYS.flatMap((r) => [r.le, r.he]), T = new Set(NET.edges.map((e) => e.name).filter(Boolean).map((n) => n.replace(/\d+$/, '')));
    return (String(reply).match(/[^.!?]+[.!?]*/g) || []).filter((q) => { if (CLEARS.test(q)) return false; for (const m of q.matchAll(/\brunway (\d{1,2}) ?(left|right|center|centre|[LRC]\b)?/gi)) { const n = m[1].padStart(2, '0') + (m[2] ? m[2][0].toUpperCase() : ''); if (!E.some((x) => x.padStart(3, '0') === n.padStart(3, '0') || x === n || (!m[2] && parseInt(x) === +m[1]))) return false; } for (const m of q.matchAll(/\btaxiway ([A-Z]{1,2})\b/g)) if (!T.has(m[1])) return false; return true; }).join('').trim();
  }

  // the pilot's call -> { say }, or null for "no answer needed"; throws when the model cannot answer (the caller falls back)
  async ask(text, stn, brain, getCtx, live = null) {
    const t = understand(text) || ''; const cs0 = brain.rename(text); if (cs0?.changed) this.given.push(`The pilot's callsign is now ${brain.f.cs.display}, call him that.`); if (cs0?.say) return cs0; brain.name(t);   // (a callsign if you give one; you need not)
    if (this.readsBack(t, brain) && brain.isReadback(t)) { const r = brain.handle(text, stn, getCtx()); this.given.push(`He read back your clearance: "${text}"` + (r?.say ? `, you answered: ${plain(r.say)}` : '')); return r; }   // read-backs are checked, not interpreted
    if (URGENT.test(t) || FIRE.test(text.toLowerCase())) { const r = brain.handle(URGENT.test(t) ? text : 'mayday', stn, getCtx()); this.given.push(`He called: "${text}", you answered: ${plain(r?.say || '')}`); return r; }
    const x = getCtx(), sure = this.plainly(t, brain, x); if (sure.length) this.given.push(`The pilot asked: "${text}"`); let sent = 0; const spoken = [];
    // each sentence goes on the air as soon as it is finished and found safe, while he thinks of the next
    const onText = live && ((text) => { const raw = text.trimStart(); if (raw[0] === '#') return; for (;;) { const m = /^\s*\S[\s\S]*?[.!?]+(?=\s)/.exec(raw.slice(sent)); if (!m) return; sent += m[0].length; const q = this.safe(m[0].trim()); if (q) { spoken.push(q); live(q); } } });
    const o = sure.length ? { actions: sure, reply: '' } : await this.think(text, this.sheet(brain, stn, x), { ground: x.onGround, onText }), out = [], cs = brain.f.cs.say; this.note(text);
    for (const a of o.actions) { if (a.do === 'ask_runway') { out.push(`${cs}, sure, which runway would you like?`); continue; } if (brain.f.pending) brain.accept(brain.f.pending); const r = brain.handle(DO[a.do][1](a.arg || ''), stn, getCtx()); if (r?.say) out.push(r.say); }
    if (out.length) this.given.push('You just told him: ' + plain(out.join(' ')));
    const own = o.reply && this.safe(onText ? o.reply.slice(sent).trim() : o.reply); if (own) { if (spoken.length) { spoken.push(own); live(own); } else out.push(own); }
    if (spoken.length) return { say: spoken.join(' '), o, live: true }; if (!out.length) out.push(`${cs}, sorry, say that once more?`);
    return { say: out.map((q, i) => (i && q.startsWith(cs) ? q.slice(cs.length).replace(/^[, ]+/, '').replace(/^./, (c) => c.toUpperCase()) : q)).join(' '), o };
  }
}
