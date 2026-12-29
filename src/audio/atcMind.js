// The smart ATC: a small language model (Llama 3.2 3B, 1.7 GB, downloaded once and kept by the browser) running on this
// computer, in mindWorker.js. No account, no limit, nothing sent anywhere. One controller, one memory: the everyday calls
// (standard()) are answered at once from the live picture by atcBrain.js, everything else is thought about here, and both read
// and write the same flight log. The one thing the model cannot do is clear an aircraft:
//  - sheet(): the sim writes down what a controller would have on his screen, in words - you, your clearance, who is near,
//    the runways, the weather - because a small model reads well and reckons badly;
//  - think(): it answers you itself, or, when you ask for something that needs a clearance, names it from a fixed list;
//  - ask(): those requests go to atcBrain.js, which checks them against the real traffic and words the clearance.
// It is one running conversation, so each call only adds what is new (the lines of the sheet that changed, and your words):
// that is what keeps it quick. When it grows too long it starts afresh with the last few exchanges and what matters (`facts`).
import { plain, aloud } from './atcPhrases.js';
import { understand, cityIn } from './atcBrain.js';
import { parse, facts, ride } from './atcDesk.js';
import { sense, goingAround, named } from './atcSense.js';
import { APT, PLACE, RUNWAYS, DEP, ARR, NET } from '../world/airport.js';

// the brains to choose from (the menu: Settings). Standard is what runs everywhere; Advanced understands more, Hindi too, and takes half as
// much graphics memory again: if it proves too slow or the graphics stop with it, the sim goes back to Standard by itself (tryout)
export const BRAINS = { standard: { id: 'Llama-3.2-3B-Instruct-q4f16_1-MLC', gb: 1.7, name: 'Standard' }, advanced: { id: 'Qwen3-4B-q4f16_1-MLC', gb: 2.3, name: 'Advanced' } };
export const brainPick = () => { try { return BRAINS[localStorage.getItem('a320-brain')] ? localStorage.getItem('a320-brain') : 'advanced'; } catch { return 'advanced'; } };
export const setBrain = (k) => { try { localStorage.setItem('a320-brain', k); } catch { /* no storage */ } };

const NM = 1852, m10 = (d) => (d < 950 ? `${Math.max(10, Math.round(d / 10) * 10)} m` : d < 3700 ? `${(d / 1000).toFixed(1)} km` : `${Math.round(d / NM)} miles`);
// what the model can do, not only say: its name, what the model is told it means, the call it stands for, and who handles it
// (atcDesk.js / atcBrain.js; none: whatever the words mean)
const DO = {
  clearance: ['CITY (route clearance)', (a) => (a ? `request clearance to ${a}` : 'request clearance')], pushback: ['', () => 'request pushback'], start_engines: ['', () => 'request startup'], taxi: ['', () => 'request taxi'], change_runway: ['22R', (a) => `request runway ${a}`], back_to_gate: ['', () => 'request taxi to the gate'], cross_runway: ['', () => 'request to cross'], takeoff: ['(he is ready to go)', () => 'ready for departure'],
  go_first: ['(ahead of the queue)', () => 'request to go first', 'goFirst'], stop_traffic: ['(the aircraft he means holds for him)', () => 'stop that traffic', 'stopTraffic'], move_traffic: ['(the one in his way gets going)', () => 'tell him to move', 'moveTraffic'], wait: ['(he needs time)', () => 'hold here a few minutes', 'waitHere'],
  land: ['', () => 'request landing'], approach: ['(vectors, ILS)', () => 'request vectors'], visual: ['(visual approach)', () => 'request visual approach', 'visual'], shorter: ['(shortcut)', () => 'request shorter vectors', 'shorter'], longer: ['(more time)', () => 'request longer vectors', 'longer'],
  altitude: ['9000', (a) => (a === 'lower' ? 'request lower' : a ? `request ${+a < 100 ? a + '000' : +a < 1000 ? 'flight level ' + a : a}` : 'request higher'), 'climb'], heading: ['270', (a) => `request heading ${String(a).padStart(3, '0')}`, 'turn'], turn: ['left 20 (degrees, also round weather)', (a) => `request ${String(a).replace(/(left|right) (\d+)/, '$2 degrees $1')} for weather`, 'turn'], speed: ['210', (a) => `request speed ${a}`, 'speed'], hold: ['(circle and wait)', () => 'request hold', 'orbit'], back_on_course: ['', () => 'back on course', 'back'],
};
// a wish the model believes it heard has to make sense where the aircraft is, or it is not carried out
const fits = (k, t, b, x) => {
  const p = b.f.phase, landed = ['landed', 'taxiIn'].includes(p) || (x.onGround && b.f.air), appr = ['vector', 'inbound', 'final', 'land'].includes(p), away = x.to && x.to.icao !== APT;
  if (x.onGround) { if (AIR.includes(k) || k === 'go_around') return false; if (landed && ['clearance', 'pushback', 'start_engines', 'takeoff', 'change_runway', 'go_first'].includes(k)) return /\b(again|another|next flight|depart\w*|take ?off|fly)\b/.test(t); return !(k === 'takeoff' && x.gate); }
  if (['clearance', 'pushback', 'start_engines', 'taxi', 'takeoff', 'cross_runway'].includes(k)) return false; if (k === 'go_around') return ['final', 'land', 'inbound'].includes(p);
  if (['land', 'approach', 'visual', 'shorter', 'longer'].includes(k)) return appr || !away || /\b(back|return|land|approach|ils|visual|runway|utar\w*|wapas)\b/.test(t); return true;
};
const ARG = { clearance: 'city', change_runway: 'rwy', altitude: 'num', heading: 'num', speed: 'num', turn: 'side' }, AIR = ['land', 'approach', 'visual', 'shorter', 'longer', 'altitude', 'heading', 'turn', 'speed', 'hold', 'back_on_course'];
const SYSTEM = `You are the air traffic controller at the station on the SCREEN, on the radio with an airline pilot. You have fourteen years on the job, you are sharp, calm and human, and you are in full command of this airspace: every aircraft does what you say, and you can stop, move, reorder or send around any of them, change his runway, route, heading, height and speed.
You only ever speak as the controller to the pilot.
Listen to what he really means, even in slang, half sentences, Hindi, or with words the radio garbled, and answer that: all of it, straight to the point, in fresh words. Do not end with "go ahead". Never repeat a sentence you already said; if he asks again he did not get what he needs, so explain it another way or do something about it.
If a wish is possible, do it. If not, give the real reason and the nearest thing you can do. If he is upset, own it and fix it. If you did not get a part, ask about that part only.
On the ground or in cruise you may chat: warm, dry humour, an opinion, a question back. On final, line-up or in an emergency: few words, exact.
Talk like radio: one or two short sentences, under 28 words. Never say you are an AI or that this is a simulation.
SCREEN: your live radar and flight data; it is for you, do not read it out, use only what he needs. FACTS: true answers to what he just asked and what you know; use what fits, in your own words. RADIO LOG: what was said before, your memory; never contradict it, never ask again what he told you. If it is nowhere, say you will check. Never invent numbers, traffic or runways.
DECISION: what you have just decided for him, and it is being done. Tell him that as part of your answer, in your own words, keeping every runway, number, taxiway, left, right and yes or no in it exactly, and add no other clearance.
When he wants something of this list and there is no DECISION yet, answer only # and its name and nothing else (join several with +): ${Object.entries(DO).map(([k, [d]]) => ('#' + k + ' ' + d).trim()).join(', ')}. Never give a clearance, heading or height in words without a DECISION.`;
const SHOTS = [
  ['SCREEN\nPilot: Jetblue 12, parked at the gate\nWaiting because: a 737 is pushing back behind him, about 2 min\nPILOT: good evening how is it going', 'Jetblue 12, good evening, doing well thanks, quiet night so far. How about yourselves?'],
  ['PILOT: we wanna go to chicago and push us please', '#clearance Chicago+pushback'],
  ['FACTS\nReason he waits: the Delta 737 is pushing back behind you\nPILOT: why are we still sitting here man, you said two minutes ages ago', 'Yeah, fair point, that push is taking longer than I told you. The Delta 737 is still right behind you, the second his tail clears you are next.'],
  ['PILOT: did you catch the game last night', 'Only the last ten minutes, on my break. From the look of it I did not miss much, who were you supporting?'], ['PILOT: bhai 31 left bahut door hai, 22 right de do', '#change_runway 22R'], ['PILOT: ok we are ready lets go', '#takeoff'],
  ['PILOT: man we have been standing here for ages, 31 left, can we finally go\nDECISION: hold short of runway 31L, number 2, a Delta A320 is ahead of you', 'Jetblue 12, I know, sorry about the wait. Hold short of runway 31L, you are number 2, just the Delta A320 ahead of you.'],
  ['PILOT: any chance of 4 left instead, it is closer for us\nDECISION: unable runway 4L, 22R is in use and a Delta 737 is coming the other way on 6 miles final, it could work in about 3 minutes', 'Jetblue 12, not right now, 22R is in use and you would meet a Delta 737 head on, he is on 6 miles final. Give me about 3 minutes and 4L could work, want to wait for it?'],
  ['SCREEN\nPilot: Jetblue 12, flying, 9000 feet\nPILOT: its really bouncing around up here, that cloud in front looks nasty', '#turn right 20'],
  ['PILOT: its really bouncing around up here, that cloud in front looks nasty\nDECISION: deviation right approved, turn right heading 140, advise clear of weather', 'Jetblue 12, yeah, go round it. Turn right heading 140, deviation approved, and tell me when you are clear of the weather.'],
  ['RADIO LOG\nPilot (approach): one passenger in row 14 has chest pain\nPILOT: did you get that thing about our passenger', 'Jetblue 12, I did, chest pain, row 14. Medics will be at the gate when you get there, how is he doing now?'],
  ['FACTS\nRide: scattered cloud, base 3800, tops 16300 feet, light chop low down and in the cloud, smooth above 17000\nPILOT: any idea where it gets smoother', 'Jetblue 12, tops are around 16300, so from 17000 up it should be smooth. Do you want to go there?'],
  ['PILOT: bring us in please we want to land', '#approach'],
];
const shot = ([u, a]) => [{ role: 'user', content: u }, { role: 'assistant', content: a }], PRE = [{ role: 'system', content: SYSTEM }, ...SHOTS.flatMap(shot)];
// never left to a model
const MAYDAY = /\b(mayday|pan pan)\b|\bdeclar\w* (an )?emergency\b|\bwe have an emergency\b/;
const CHAT = /\b(last (night|week|year|time)|yesterday|my first|joke|coffee|lunch|dinner|breakfast|family|wife|kids|game|match|cricket|football|movie|holiday|vacation|favou?rite|weekend|birthday|tired|bored|funny|haha|lol|love|beautiful|gorgeous|sunset|sunrise)\b/;
const REJECT = /\b(reject(ing|ed)?|abort(ing|ed)?)\b/, FIRE = /\b(engine|wing|cabin|cockpit)\b.*\b(fire|failed|failure|smoke)\b|\bon fire\b|\blost (an?|both|one|our|the)( \w+)? engines?\b/;
// words that would be a clearance: only atcBrain.js gives those
const CLEARS = /\bclear(ed|ance)?\b[^,.]*\b(take ?-?off|land|landing|cross|taxi|approach|ils|visual|push)\b|\bline ?up\b|\bcross (the )?runway\b|\b(you may|you can|go ahead and|free to) (land|take off|cross|line up|taxi|push)\b|\b(turn (left|right)|fly) (to )?(heading|\d)|\b(climb|descend)( and maintain| to)? (flight level )?\d|\bpush ?-?back (is )?approved\b|\btaxi via\b|\b(good|clear|cleared|free|ready) to go\b|\byou can go\b|\bgo ahead\b/i;
// ...unless it is only what he has been given already, repeated to him
const given = (q, b) => { const f = b.f, t = q.toLowerCase(); if (/to go\b|can go\b|go ahead\b/.test(t)) return f.phase === 'takeoff' || /\b(not|no|until|before|once|when)\b/.test(t); const n = (t.replace(/(\d),(?=\d)/g, '$1').match(/\d{2,5}/g) || []).map(Number), has = (...L) => n.some((k) => L.includes(k) || L.includes(k * 100)); if (/line ?up/.test(t)) return f.phase === 'luw'; if (/cross/.test(t)) return !!f.rt?.cross.some((k) => k.ok); if (/take ?-?off/.test(t) && /clear|you (can|may)|free to/.test(t)) return f.phase === 'takeoff' || /\b(not|no|until|before|once|when)\b/.test(t); if (/\bland(ing)?\b/.test(t)) return f.phase === 'land' || /\b(not|no|until|before|once|when)\b/.test(t); if (/push/.test(t)) return !!f.pushOk; if (/taxi/.test(t)) return !!f.taxiOk; if (/approach|ils|visual/.test(t)) return !!f.ils; if (/heading|turn/.test(t)) return has(f.vh, f.hd); return has(f.up, f.va, 5000); };

// the pilot's words, not the controller's: a small model sometimes changes sides
const ROLE = /\b(you (assured|told|advised|informed) us|requesting|with you at|our (passengers?|aircraft|copilot|first officer|fuel)|we (have|are) (a passenger|inbound|descending|on final|declaring))\b/i;

// "three one left" -> "31L", "one one niner point one" -> "119.1", "November, Charlie" -> "N, C": how the model reads and writes them best
const DIG = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, niner: 9 }, NATO = 'alpha bravo charlie delta echo foxtrot golf hotel india juliet kilo lima mike november oscar papa quebec romeo sierra tango uniform victor whiskey xray yankee zulu'.split(' ');
const RUN = Object.keys(DIG).sort((a, b) => b.length - a.length).join('|');
const digits = (t) => String(t).replace(/\bA three (twenty one|twenty|fifty|eighty|thirty)\b/gi, (_, n) => 'A3' + { 'twenty one': 21, twenty: 20, fifty: 50, eighty: 80, thirty: 30 }[n.toLowerCase()]).replace(new RegExp(`\\b(?:${RUN})(?:[ -](?:${RUN}|point))*\\b(?! of\\b)`, 'gi'), (m) => m.toLowerCase().split(/[ -]/).map((w) => (w === 'point' ? '.' : DIG[w])).join('')).replace(/\b(\d{1,2}) (left|right|center)\b(?! (?:hand|turn|side))/gi, (_, n, s) => n + s[0].toUpperCase()).replace(/\b(\d{1,2}) thousand(?: (\d) hundred)?\b/gi, (_, a, b) => `${a}${b || 0}00`);
// does the model's sentence carry the same decision? every number, runway and taxiway, and the same yes or no
const norm = (t) => digits(aloud(plain(t))).toLowerCase().replace(/take[ -]?off/g, 'takeoff').replace(/\b(not|no|isn t|aren t)( yet)?( been)? (cleared|clear|takeoff|landing)( (for|to))?( (takeoff|land))?/g, 'withheld').replace(/[^a-z0-9. ]/g, ' ').replace(/\.(?!\d)/g, ' ').replace(/\s+/g, ' ');
const KIND = { takeoff: /clear(ed)? (for )?takeoff/, land: /clear(ed)? to land/, cross: /\bcross (runway )?\d/, lineup: /line up and wait/, appr: /clear(ed)? (for )?(the )?(i l s|ils|visual|approach)/ };
// words that give, or take back, an instruction: one of these in the sentence that is not in the decision is an invention
const HARD = [/\btaxi/, /\b(hold|held)/, /\bsquawk/, /\bclimb/, /\bdescen/, /\bmaintain/, /\bheading\b/, /\bcontact\b/, /\b(vacat|exit)/, /\bcross/, /\bapproach/, /\bvisual\b/, /\b(gate|stand)\b(?! by)/, /\bpush/, /\bvector/, /\btransponder\b/, /\btakeoff\b/, /\bland(ing|ed)?\b/, /\bfinal\b/, /\bdeparture\b/, /\bline up\b/, /\bproceed\b/];
const inText = (n, z) => new RegExp(`(^|[^0-9.])0?${n.replace('.', '\\.')}($|[^0-9.lrc]|\\.($|[^0-9]))`).test(z), joined = (z) => z.replace(/(\d) (?=\d)/g, '$1');
function same(decision, reply, cs, heard = '') {
  const c = norm(cs), d = norm(decision).replace(c, ' '), q = norm(reply).replace(c, ' '), D = joined(d), Q = joined(q), h = norm(heard), H2 = joined(h);
  for (const k of Object.values(KIND)) if (k.test(d) !== k.test(q)) return false;
  for (const k of HARD) if (k.test(q) && !k.test(d)) return false;
  if (/hold short/.test(d) && !/hold(ing)? short/.test(q)) return false;
  if (/\b(unable|negative|not available)\b/.test(d) && !/\b(unable|negative|not|no|cannot|can t|won t|sorry)\b/.test(q)) return false;
  const W = new Set(q.split(' ')), turn = /\bturn (left|right)\b/.exec(d); if (turn && !W.has(turn[1])) return false;
  for (const w of ['north', 'south', 'east', 'west']) if (new RegExp(`\\b(tail|facing|face) (to )?(the )?${w}\\b`).test(d) && !W.has(w)) return false;
  const has = (z, w) => new RegExp(`\\b${w}\\b`).test(z), NO = /\b(unable|negative|not|no|cannot|can t|won t|too late|nobody|nothing)\b/;
  for (const w of ['left', 'right']) { if (has(q, w) && !has(d, w) && /\b(turn|heading|deviation|side)\b/.test(q)) return false; if (has(d, w) && !has(q, w) && /\b(turn|turns|deviation|360|three sixty)\b/.test(d)) return false; }
  if (/\b(unable|cannot give|can t give)\b/.test(q) && !NO.test(d)) return false; if (/go around\b/.test(q) && !/go(ing)? around\b/.test(d)) return false;
  // every number whole ("240" is not "2400"), and none that was not given
  const N = (z) => (z.match(/\d[\d.]*[lrc]?\b/g) || []).map((m) => m.replace(/\.$/, '')).filter((w) => w.length > 1);
  for (const w of N(d)) if (!inText(w, q) && !inText(w, Q)) return false; for (const w of N(q)) if (!inText(w, d) && !inText(w, D) && !inText(w, h) && !inText(w, H2) && !/^(320|737|777|350|a3\d\d)$/.test(w)) return false;
  for (const m of d.matchAll(/\bnumber (\d)\b/g)) if (/\bnumber \d\b/.test(q) && !new RegExp(`number ${m[1]}\\b`).test(q)) return false;
  if (/\bvia\b/.test(d)) { const words = new Set(q.split(' ')); for (const w of d.split('via')[1].split('altimeter')[0].split(' ')) if (NATO.includes(w) && !words.has(w) && !words.has(w[0])) return false; }
  return !/#/.test(reply) && reply.length > 8;
}
// ------------------------------------------------------------------ his own words
// What the model says of its own accord may be friendly, funny, understanding: never news. A sentence about the flight, the
// traffic, a runway or a clearance is only spoken when it is true, and the only things looked up here are the weather and what a
// controller knows by heart; everything else of that kind is answered by the sim's own facts before the model is asked at all.
const OPS = /\b(taxi\w*|hold\w*|held|proceed\w*|continue|contact\w*|squawk\w*|climb\w*|descen\w*|maintain\w*|turn (left|right)|heading|expect\w*|line ?up|lined|push\w*|vacat\w*|exit\w*|cross(ed|ing)?|clear(ed|ance|ances)?|approv\w*|unable|stand ?by|give way|follow\w*|land(ed|ing)?|take ?-?off|approach\w*|ils|visual|departures?|final|gate|stand|taxiways?|routes?|vectors?|transponder|frequency|traffic|aircraft|planes?|jets?|runways?|tower|altitude|feet|flight level|knots|miles|minutes?|winds?|visibility|altimeter|qnh|delay\w*|engines?|ready|number \d|position|instructions?|proceeding|airport|arrivals?|destination|speed)\b/i;
const WX = /\b(winds?|visibility|altimeter|qnh|clear(?= (skies|sky|up|and))|degrees)\b/gi;
export function vet(q, brain, know = []) {
  if (!OPS.test(q)) return !(digits(q).match(/\d{2,}/g) || []).some((n) => !digits(know.join(' ') + ' ' + (brain.f.cs?.display || '')).includes(n));
  const t = digits(q).toLowerCase(), rest = t.replace(WX, ' '), n = (t.replace(brain.f.cs?.num || '#', ' ').match(/\d+(\.\d+)?/g) || []).map(Number);
  if (!OPS.test(rest)) { const w = brain.ctl.windNow(), e = brain.ctl.env(), ok = [w.d, w.kt, w.kt + w.gust, Math.round(e.vis), Math.round(e.vis / 1.6), brain.f.temp, brain.f.qnh, brain.f.qnh / 100].map(Number); return n.every((v) => ok.some((o) => Math.abs(o - v) < 0.6)) && !(/\bcalm\b/.test(t) && w.kt > 4 && /\bwind/.test(t)); }
  const K = know.filter((k) => k.startsWith('You know')).join(' ').toLowerCase(); if (!K || CLEARS.test(q) || /\byou('re| are)?\b.*\b(clear|number|on|at|holding|taxi)/i.test(q)) return false;
  const kd = digits(K); return n.every((v) => kd.includes(String(v))) && (t.match(new RegExp(OPS.source, 'gi')) || []).every((w) => K.includes(w.slice(0, 5)));
}

// has he said (nearly) this just now?
const grams = (t) => { const w = norm(t).split(' ').filter((x) => x && x !== '.'), S = new Set(); for (let i = 0; i + 2 < w.length; i++) S.add(w.slice(i, i + 3).join(' ')); return S; };
export const alike = (a, b, cs = '') => { const c = norm(cs), A = grams(norm(a).replace(c, ' ')), B = grams(norm(b).replace(c, ' ')); if (A.size < 3 || B.size < 3) return false; let n = 0; for (const g of A) if (B.has(g)) n++; return n / Math.min(A.size, B.size) > 0.6; };
const parts = (t) => String(t).match(/[^.!?]+(?:\.\d+[^.!?]*)*[.!?]*/g) || [];
// sentences he has just said word for word are left out, and talk of taking off when nothing of the kind was decided
export const freshen = (q, old, cs, decision = '') => { const was = old.flatMap(parts).filter((x) => x.trim().split(/\s+/).length > 2), go = /take ?-?off|departure/i.test(decision); const out = parts(q).filter((x) => { const n = x.trim().split(/\s+/).length; if (!go && /\btake ?-?off\b/i.test(x) && !/\?/.test(x) && !/\b(no|not|before|after|until|landing|traffic|he|they)\b/i.test(x)) return false; const a = norm(x).replace(norm(cs), '').trim(); return n < 3 || !was.some((w) => { const b = norm(w).replace(norm(cs), '').trim(); return a === b || alike(w, x, cs); }); }); return out.join('').trim(); };
const nums = (t) => String(t).replace(/(\d)[ ,.](?=\d)/g, '$1').match(/\d{3,}/g) || [];

// what the model wrote -> what is said: one paragraph, no marks, no stage directions
const tidy = (t) => { let s = String(t || '').trim(); const h = /^["'\s]*#\s*([a-z_]+)([^\n]*)/i.exec(s); if (h && DO[h[1].toLowerCase()]) return '#' + h[1].toLowerCase() + h[2].replace(/["'.]+\s*$/, '').replace(/\(.*?\)/g, ''); s = s.split(/\n\s*\n/)[0].replace(/\n/g, ' ').replace(/#[a-z_]+( [\w ]*)?/g, '').replace(/^(controller|atc|ground|tower|approach|you)( \([a-z]+\))?:\s*/i, '').replace(/[*_`"“”]|[\u{1F000}-\u{1FFFF}]/gu, '').replace(/[‘’]/g, "'").replace(/ [—–] /g, ', ').replace(/[—–]/g, '-').replace(/\b(\d+)°/g, '$1 degrees').replace(/([a-z])([.!?])([A-Za-z]{2})/g, '$1$2 $3').replace(/\s+/g, ' ').trim(); return s.replace(/([.!?]) (Go ahead|Over|Over and out|Copy that)[.!]?$/i, '$1'); };

export class AtcMind {
  constructor() { this.facts = []; this.state = 'off'; this.n = 0; this.jobs = new Map(); this.last = Promise.resolve(); this.reset(); }
  // can this computer run it, and is it already downloaded?
  static async available() { try { const g = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' }); if (!g?.features.has('shader-f16')) return 'missing'; const c = await caches.open('webllm/model'), k = await c.keys(); return k.filter((r) => r.url.includes(BRAINS[brainPick()].id)).length > 50 ? 'here' : 'download'; } catch { return 'missing'; } }
  job(o, onPct) { const id = ++this.n; return new Promise((res, rej) => { this.jobs.set(id, { res, rej, onPct }); this.w.postMessage({ ...o, id }); }); }
  load(onPct) {
    this.onPct = onPct || this.onPct; if (this.ready) return this.ready; this.state = 'loading';
    this.w = new Worker(new URL('./mindWorker.js', import.meta.url), { type: 'module' });
    this.w.onmessage = ({ data: m }) => { const j = this.jobs.get(m.id); if (m.lost) { this.drops = (this.drops || 0) + 1; this.why = m.lost; console.warn('atc ai: the graphics chip dropped the model', m.lost); this.stale = true; return; } if (!j) return; if (m.pct !== undefined || m.text !== undefined) { if (m.pct !== undefined) this.pct = m.pct; j.onPct?.(m); return; } this.jobs.delete(m.id); if (m.error) j.rej(new Error(m.error)); else j.res(m); };
    this.w.onerror = (e) => { for (const j of this.jobs.values()) j.rej(new Error(e.message || 'the AI stopped')); this.jobs.clear(); };
    return (this.ready = this.job({ op: 'load', model: BRAINS[this.brainK = brainPick()].id }, (m) => this.onPct?.(m)).then(async () => { this.state = 'warming'; await this.prime(); this.state = 'ready'; this.tidy(); this.lag = []; }).catch((e) => { this.unload(); this.state = 'failed'; throw e; }));   // (trial runs: the graphics programs are built now, not on your first call)
  }
  // models of earlier versions are deleted from this computer
  async tidy() { try { const c = await caches.open('webllm/model'); for (const k of await c.keys()) if (/Qwen3\.5-2B|gemma-2-2b/.test(k.url)) await c.delete(k); } catch { /* nothing to tidy */ } }
  // the Advanced brain, answering so slowly that a radio call drags: back to Standard (atcPilot.js)
  get tooSlow() { const L = this.lag || []; return this.brainK === 'advanced' && L.length > 5 && [...L].sort((a, b) => a - b)[L.length >> 1] > 5000; }
  unload() { this.w?.terminate(); this.w = null; this.ready = null; this.state = 'off'; for (const j of this.jobs.values()) j.rej(new Error('switched off')); this.jobs.clear(); this.last = Promise.resolve(); }
  // one thing at a time
  chat(messages, max, onText) { const r = this.last.then(async () => { this.thinking = true; try { return await this.job({ op: 'chat', messages, max, chunk: this.state === 'warming' ? 512 : 256, ...(this.brainK === 'advanced' ? { think: false } : {}) }, (m) => onText?.(m.text)); } finally { this.thinking = false; } }); this.last = r.catch(() => {}); return r; }
  // Reading the instructions takes the model some seven seconds, so it is done ahead, while nobody is talking: at the start, for a
  // new flight, and before the conversation grows too long (it then starts afresh, with the flight log). After that every call only
  // adds its own few words to what the model has already read, and the answer comes in about a second.
  prime(sheet = '', log = []) {
    const L = log.slice(-10).map((e) => `${e.who} (${e.stn}): ${e.text}`), N = ['NEW FLIGHT, another pilot', ...(sheet ? ['SCREEN', sheet] : []), ...(L.length ? ['RADIO LOG', ...L] : []), ...(this.facts.length ? ['He told you: ' + this.facts.join('; ')] : [])], u = { role: 'user', content: N.join('\n') + '\nPILOT: radio check' };
    this.h = [...PRE, u]; this.seen = new Set(); this.news(sheet); this.at = log.at(-1)?.n || 0; this.stale = false;
    return (this.priming = this.chat([...this.h], 14).then((r) => { this.h.push({ role: 'assistant', content: r.raw }); this.size = this.h.reduce((n, m) => n + m.content.length / 3.7 + 6, 0); }).catch((e) => { this.stale = true; throw e; }).finally(() => { this.priming = null; }));
  }
  // called now and then while the frequency is quiet
  idle(brain, stn, x) { if (this.state !== 'ready' || this.thinking || this.priming || !(x.onGround ? x.v < 1 : x.ft > 9000) || !(this.stale || this.size > (x.v < 1 ? 2850 : 3350))) return;   // (while you stand still, if it can wait)
    this.prime(this.sheet(brain, stn, x), brain.f.mem?.log || []).catch((e) => console.warn('atc ai', e)); }
  reset() { this.stale = true; this.h = [...PRE]; this.size = this.h.reduce((n, m) => n + m.content.length / 3.7 + 6, 0); this.seen = new Set(); this.given = []; this.at = 0; if (this.flight !== undefined) this.facts = []; this.flight = 1; }

  // ------------------------------------------------------------------ the controller's screen, in words
  sheet(brain, stn, x) {
    const c = brain.ctl, f = brain.f, L = [], P = (t) => plain(t), w = c.windNow(), e = c.env(), F = PLACE.freq, r100 = (n) => Math.round(n / 100) * 100; brain.c = x;
    L.push(`You are: ${P(brain.stnName(stn))}, ${PLACE.city}. Ground ${F.ground}, Tower ${F.tower}, ${brain.arriving() ? 'Approach' : 'Departure'} ${F.departure}`);
    L.push(`Pilot: ${f.cs?.display || 'callsign not given yet'}, A320, ` + (x.onGround ? `${x.gate ? 'parked at the gate' : 'on ' + P(c.whereAmI(x.p))}, ${x.v < 1 ? 'stopped' : Math.round(x.v) + ' knots'}, ${x.engines ? x.engines + ' engine' + (x.engines > 1 ? 's' : '') + ' running' : 'engines off'}`
      : `flying, ${r100(x.ft)} feet${Math.abs(x.vs) > 300 ? (x.vs > 0 ? ' climbing' : ' descending') : ' level'}, heading ${Math.round(x.hdg)}, ${Math.round(x.v)} knots ground speed`));
    if (f.clr) L.push(`His flight: to ${P(f.dest || 'not said')}, ${x.onGround ? `take-off runway ${f.rwy}, first height ${P(f.alt || '')}` : f.arr ? `landing runway ${f.arr}` : 'en route'}, squawk ${f.sq || 'none'}`);
    if (!x.onGround) L.push('Position: ' + P(brain.run(() => brain.where())).replace(/^.*?radar shows you /, '').replace(/, heading.*$/, '') + (x.to && x.to.icao !== PLACE.icao ? `. Flying to ${x.to.city}, ${Math.round(x.to.d / NM)} miles to go` : ''));
    else if (f.dest) L.push(`Destination: ${f.dest}`);
    L.push('Now: ' + P(brain.nowFull()));
    if (['vector', 'inbound', 'final', 'land'].includes(f.phase)) { const q = brain.seq(), run = f.phase === 'vector' ? brain.vector().run : brain.final().D; L.push(`Landing order: number ${q.n}${q.a ? ` behind ${P(c.who(q.a))}` : ''}, ${Math.max(0, run / NM).toFixed(0)} miles to touchdown`); }
    if (f.plan?.exit) L.push(`His gate: ${P(f.gate || '')}. Exit planned: ${f.plan.exit.name ? f.plan.exit.dir + ' on ' + f.plan.exit.name : 'first able'}, then Ground gives the taxi route`);
    const a = f.rt && x.onGround ? brain.along() : null;
    if (a) { const n = f.rt.steps?.find((q) => q.s > a.s + 15), k = f.rt.cross.find((q) => !q.done); if (n) L.push(`Next turn: ${n.dir} on ${n.name} in ${m10(n.s - a.s)}`); if (k) L.push(`Runway ${k.end} on the way: ${k.ok ? 'may cross' : 'hold short'}`); }
    let r = null; try { r = brain.reasonNow(); } catch { /* nothing to wait for */ } if (r) L.push(`Waiting because: ${P(r.why)}, number ${r.n}, about ${Math.max(1, Math.round(r.sec / 60))} min`);
    const N = c.around(x.p, x.hdg, x.onGround ? 1200 : 15000).slice(0, 4); L.push('Traffic near him: ' + (N.map((q) => `${P(c.who(q.a))} ${m10(q.d)} ${q.side}, ${q.a.v < 0.5 && q.a.state === 'taxi' ? 'stopped, ' : ''}${P(c.doing(q.a))}`).join('; ') || 'none'));
    if (x.onGround || f.phase !== 'departed') for (const R of RUNWAYS) { const u = c.user(R, 6000); if (u || [R.le, R.he].some((q) => DEP.includes(q) || ARR.includes(q))) L.push(`Runway ${R.id}: ${u ? 'busy, ' + P(c.reason(u, R.le, true)) : 'free'}`); }
    { const q = ride(brain); L.push(`Sky: ${q.sky}, base ${q.base}, tops ${q.tops} feet, smooth above ${q.smooth}`); }
    L.push(`Information ${f.atis}: take-offs ${DEP.join(', ')}, landings ${ARR.join(', ')}, wind ${w.d} at ${w.kt} knots, visibility ${Math.round(e.vis)} km, ${e.mmh > 0.2 ? 'rain' : 'dry'}, ${f.temp} degrees, ${PLACE.style === 'us' ? 'altimeter' : 'QNH'} ${f.qnh}`);
    return digits(L.join('\n'));
  }
  // which runways he could have, and why not the others: only when it is about runways
  runways(brain, x) { const c = brain.ctl; return 'Runways he could have: ' + RUNWAYS.flatMap((R) => [R.le, R.he]).map((q) => { const j = c.judge(q, !x.onGround); return `${q} ${j.ok ? 'yes' + (j.note ? ' (' + digits(plain(j.note)) + ')' : '') : 'no (' + digits(plain(j.why)) + ')'}`; }).join('; '); }
  // ------------------------------------------------------------------ the conversation
  // only what is new on the screen since the last call
  news(sheet) { const key = (x) => (/^(Traffic near|Runway \d|Landing order|Waiting)/.test(x) ? x.replace(/\d+(\.\d+)? ?(m|km|miles|min)\b/g, '') : x), L = sheet.split('\n'), out = L.filter((x) => !this.seen.has(key(x))); this.seen = new Set(L.map(key)); return out; }
  async think(text, sheet, { timeout = 25000, ground = true, onText = null, log = [], tail = '', again = false, know = [] } = {}) {
    if (this.priming) await this.priming.catch(() => {}); if (this.size > 3600) { this.h = [...PRE]; this.size = this.h.reduce((n, m) => n + m.content.length / 3.7 + 6, 0); this.at = 0; this.seen = new Set(); if (this.facts.length) this.given.push('Earlier the pilot told you: ' + this.facts.join('; ')); }
    // what was said since his last answer that he has not got: the calls he made himself, and yours that needed no thinking about; all of it after a fresh start
    const all = !this.at, R = log.slice(0, -1).filter((e) => e.n > this.at && (all || !e.ai)).slice(-16).map((e) => `${e.who} (${e.stn}): ${e.text}`); this.at = log.at(-1)?.n || this.at;
    const N = [...this.news(sheet), ...(R.length ? ['RADIO LOG', ...R] : []), ...this.given.splice(0)], u = { role: 'user', content: (N.length ? 'SCREEN\n' + N.join('\n') + '\n' : '') + (know.length ? 'FACTS\n' + know.join('\n') + '\n' : '') + (again ? '' : text ? 'PILOT: ' + text : 'Call him now.') + tail }, t0 = performance.now(); let T = null; const late = new Promise((_, rej) => { T = setTimeout(() => { this.w?.postMessage({ op: 'stop' }); rej(new Error('too slow')); }, timeout); });
    try {
      const r = await Promise.race([this.chat([...this.h, u], this.pace > 3000 ? 34 : tail ? 100 : 70, onText), late]), raw = tidy(r.out); this.h.push(u, { role: 'assistant', content: r.raw }); this.size += (u.content.length + String(r.raw).length) / 3.7 + 12; this.first = r.first; this.kept = r.kept; this.stale = false; const ms = performance.now() - t0; this.rate = r.rate; (this.lag ||= []).push(r.first || ms); if (this.lag.length > 6) this.lag.shift();
      if (raw[0] !== '#') return { actions: [], reply: /[.!?]$/.test(raw) ? raw : raw.replace(/([.!?])[^.!?]*$/, '$1'), ms };
      return { actions: raw.slice(1).split(/\s*\+\s*#?/).map((q) => { const i = q.indexOf(' '); return i < 0 ? { do: q } : { do: q.slice(0, i), arg: q.slice(i + 1).trim() }; }).filter((q) => DO[q.do] && ground !== AIR.includes(q.do)).map((q) => this.fix(q, text)), reply: '', ms };
    } catch (e) { if (!/too slow/.test(e?.message)) this.stale = true; throw e; } finally { clearTimeout(T); }
  }
  // asked for in so many words: a clearance is never lost in small talk
  plainly(t, brain, x) {
    const f = brain.f, out = [], q = /\b(why|how come|who|did you|do you|remember|have you|is he|are they|was)\b/.test(t); if (q) return out; const city = cityIn(t);
    if (x.onGround) {
      if (!f.clr && !/\btake ?off\b/.test(t) && ((city && /\b(to|for|going|fly|flying|route|clearance|destination)\b/.test(t)) || /\b(request\w*|need|get|give|want|ready for|looking for|ready to copy)\b.*\bclearance\b/.test(t))) out.push({ do: 'clearance', arg: city || '' });
      if (!f.pushOk && /\bpush(ed)?\b.*\b(back|us|start)\b|\bpushback\b/.test(t)) out.push({ do: 'pushback' });
      if (/\b(start|chalu|on kar)\w*\b.*\bengines?\b|\bengines?\b.*\b(start|chalu|on kar)/.test(t) && !f.startup) out.push({ do: 'start_engines' });
      if (/\b(request|ready|want|wanna|need|can we|could we|may we|give us|gimme|permission)\b.*\btaxi\b/.test(t) && !/\bgate\b/.test(t)) out.push({ do: 'taxi' });
      if (/\bready\b.*\b(departure|takeoff|to (go|roll))\b/.test(t) && f.taxiOk) out.push({ do: 'takeoff' });
    }
    // another runway than the one he has: looked at for real, so that a "yes" is one
    const w = /\b(\d{1,2}) ?(left|right|center|centre|[lrc]\b)/.exec(t) || /\brunway (\d{1,2})\b/.exec(t), e = w && `${+w[1]}${(w[2] || '')[0]?.toUpperCase() || ''}`;
    if (w && !out.length && e.replace(/\D/g, '') + (w[2] ? e.at(-1) : '') !== String(+parseInt(f.rwy)) + (w[2] ? String(f.rwy).replace(/\d/g, '') : '') && /\b(request\w*|chance|possible|want|wanna|need|can|could|may|give|get|change|switch|instead|take|use|prefer|rather|how about|what about|like)\b/.test(t) && !/\b(cross\w*|hold\w*|short|busy|free|traffic|landing|vacat\w*)\b/.test(t)) out.push({ do: 'change_runway', arg: w[0] });
    return out;
  }
  // the calls that need something done, said the usual way -> what the brain calls it; questions are left to the model, with the facts
  standard(t, x, brain) {
    const n = t.split(/\s+/).length;
    // take-off is never left to the model, however it is asked for: the runway itself is looked at
    if (x.onGround && /\b(take ?off|departure|lined up|line up|on (the |a )?runway|ready to (go|roll|depart))\b/.test(t) && /\b(request\w*|ready|want|wanna|need|give|clear(ed|ance)?|waiting|can|could|may|lined up|let|lets|permission|on (the |a )?runway)\b/.test(t) && !/\b(after|how long|when|what number|until|before|behind|cross|route|vacat\w*|landed|push\w*|taxi|why|cancel\w*|not ready)\b/.test(t)) return 'readyDep';
    if (x.onGround && /\b(holding short|hold short|short of (the )?runway|at the holding point|request\w* (to )?line up|line up and wait)\b/.test(t) && !/\b(where|which|how|why)\b/.test(t)) return 'next';
    if (x.onGround && /\b(what (are|am|do|should|shall) (we|i)\b.*\b(do|now|next|supposed)|what s next|what now)\b/.test(t)) { const a = brain.along(); if (brain.onRwy() || (a && a.left < 120)) return 'next'; }
    if (x.onGround && /\b(can|could|may|shall) we (go|roll|depart|leave)\b|\b(go|roll) now\b|\blet ?s (go|roll)\b/.test(t)) { const a = brain.along(); if (brain.onRwy() || (a && a.left < 120)) return 'next'; }
    if (n > 24) return null; const q = t.replace(/^(\w+ ){0,2}(approach|departure|tower|ground)\b\s*/, ''), ask = /\b(request(ing)?|want|wanna|need|like|give|get|can|could|may|bring|take|set|ready|have)\b/.test(q), about = /\b(why do|did you|do you|have you|were you|usually|normally|ever|favou?rite)\b/.test(q);
    if (about && !/\bdid (i|we)\b/.test(q)) return null; const is = (re) => re.test(q);
    if (is(/\b(sick|ill|headache|vomiting|chest pain|heart attack|unconscious|unresponsive|fainted|bleeding|not breathing|seizure|medical (help|assistance|emergency|attention))\b/) && is(/\b(passengers?|crew|copilot|first officer|captain|someone|somebody|have|need|request|lady|man|child|baby)\b/) && !is(/\?|\bdid you\b/)) return 'medical'; if (is(/\b(low|minimum|short|emergency)\b.*\bfuel\b|\bfuel\b.*\b(low|minimum|emergency)\b/)) return 'fuel';
    if (/^(yes|yeah|yep|affirm|affirmative|negative|no|not|please)\b/.test(q) && n < 9 && this.askPrio) return 'priority';
    if (x.onGround) { if (n < 14 && is(/\bvacated\b|\bclear of (the )?runway\b/)) return 'arrival'; if (ask && is(/\bcross\b/)) return 'cross'; if (is(/\b(holding short|holding point)\b.*\bready\b|\bready\b.*\b(holding short|holding point)\b/)) return 'readyDep'; }
    else { if ((ask && is(/\b(vectors?|ils|localizer|rnav|approach)\b/)) || (ask && is(/\bto land\b|\blanding\b/)) || is(/\brequest(ing)? (to )?land/)) return 'vectors'; if (is(/\bestablished\b|\b(on|short|mile|miles) final\b/)) return 'land'; }
    if (named(t, brain)?.stn && n < 18 && !is(/\b(why|what|who|how|when|where|request\w*|want|need|can|could|passenger|problem|sick|fuel|ready|push\w*|taxi|clear\w*|thanks|thank)\b/)) return 'contact';
    if (q !== t && n < 16 && (!x.onGround || brain.f.stn !== 'ground' || brain.f.phase === 'landed') && !is(/\b(why|what|who|how|when|where|is|are|passenger|problem|sick|fuel|thanks|thank)\b/)) return 'contact';   // checking in
    return null;
  }
  // "do you remember...", "did you get that about...": straight from the notes, in his own words turned round
  recall(t, cs) {
    if (!this.facts.length || !/\b(do you remember|did you (get|copy|note|hear)|what did (i|we) (tell|say|report)|remember (what|that)|you know about|i told you|we told you)\b/.test(t)) return null;
    const W = new Set(t.split(' ').filter((w) => w.length > 3)), sc = (f) => f.toLowerCase().split(/\W+/).filter((w) => W.has(w) || W.has(w.replace(/s$/, '')) || W.has(w + 's')).length, f = [...this.facts].reverse().sort((a, b) => sc(b) - sc(a))[0];
    const said = f.replace(/^(hey|hello|ok|okay|also|by the way|and|so|sir|bro)[, ]+/i, '').replace(/\bi am\b|\bi'?m\b|\bwe are\b|\bwe'?re\b/gi, 'you are').replace(/\b(our|my)\b/gi, 'your').replace(/\b(we|i)\b/gi, 'you').replace(/\bus\b|\bme\b/gi, 'you').replace(/[.!]+$/, '');
    return `${cs}, affirmative, you reported ${said[0].toLowerCase() + said.slice(1)}.`;
  }
  // a small model can make up a number: only what the pilot really said counts
  fix(q, text) {
    const t = ` ${understand(text) || ''} `, d = String(q.arg || '').replace(/\D/g, '').replace(/^0+/, '');
    if (q.do === 'change_runway' && !new RegExp(`\\b0?${d}(?!\\d)`).test(t)) return { do: 'ask_runway' };
    if (q.do === 'altitude' && !new RegExp(`\\b${d}(0|\\b)`).test(t)) return { do: 'altitude', arg: /\b(down|lower|descend|descent)\b/.test(t) ? 'lower' : '' };
    return q;
  }
  // repeating what was just said, or "roger" - not every sentence with a number in it
  readsBack(t, brain) { const p = brain.f.pending; if (p?.kind === 'freq' && ['arrival', 'gate', 'onFinal', 'holding', 'cross'].includes(sense(t, brain)) && !/\b1[1-3]\d\b/.test(t)) { brain.accept(p); brain.f.tuneTo = null; return false; }   // he calls the next station: more than a read-back
    if (p && (/\b(plane|aircraft|wtf|wrong|front of|too close|waiting|ready|bro|idiot)\b/.test(t) && !/^(\w+ \d+ )?(roger|wilco|cop(y|ied))\b/.test(t) || (/\b(holding short|hold short)\b/.test(t) && !['taxi', 'crossHold', 'holdShort', 'stand'].includes(p.kind)) || (sense(t, brain) && !/^(\w+ \d+ )?(roger|wilco|cop(y|ied)|affirm\w*)\b/.test(t) && !['taxi', 'crossHold', 'holdShort', 'cross', 'stand', 'freq'].includes(p.kind)))) return false; return !!p && !!t && !/\bdegrees (more|left|right|to)\b|\b(left|right) \d{1,2} degrees\b|\bmore (left|right|degrees)\b/.test(t) && !/\b(any chance|possible|can i|could i|give (us|me)|request\w*|can we|could we|may we|instead|what about|how about|rather|prefer|want)\b/.test(t) && !/\b(how|what|why|who|when|did|do you|are you)\b/.test(t) && t.split(/\s+/).length < 22 && (p.keys.some((k) => new RegExp(k.src).test(t)) || /\b(wilco|roger|copied|copy)\b/.test(t) || (/\b\d{2,5}\b/.test(t.replace(brain.f.cs?.num || '#', '')) && /\b(heading|descend\w*|climb\w*|maintain\w*|runway|squawk|cleared|taxi|via|hold|short|cross|contact|speed|knots|level|left|right|altimeter|qnh)\b/.test(t) && t.split(/\s+/).length < 18)); }
  // what you tell him about the flight is worth keeping
  note(text, sure = false) { if (sure || /\b(sick|ill|pain|doctor|medical|fuel|hurry|late|delay|broken|leak|problem|passenger|crew|name|birthday|wife|son|daughter|first time)\b/i.test(text) && !/\?\s*$/.test(text)) { this.facts.push(text.trim().slice(0, 100)); if (this.facts.length > 6) this.facts.shift(); } }
  // a sentence that gives a clearance, or names a runway or taxiway that is not here, is not spoken
  safe(reply, known = null, brain = null) {
    reply = String(reply).replace(/^\s*(?:[A-Z][a-z]+ ){0,2}(?:Approach|Departure|Tower|Ground), (?=[A-Z])/, '');   // (he does not call himself)
    if (known) { const K = known.replace(/(\d)[ ,.](?=\d)/g, '$1'); reply = (String(reply).match(/[^.!?]+(?:\.\d+[^.!?]*)*[.!?]*/g) || []).filter((q) => (q.replace(/(\d)[ ,.](?=\d)/g, '$1').match(/\d{3,}/g) || []).every((d) => K.includes(d))).join(''); }   // a number he cannot have from anywhere is not said
    reply = reply.replace(/^\s*(?:Tower|Ground|Approach|Departure)(?: to)? (?=[A-Z])/, '');
    const E = RUNWAYS.flatMap((r) => [r.le, r.he]), T = new Set(NET.edges.map((e) => e.name).filter(Boolean).map((n) => n.replace(/\d+$/, '')));
    // a piece of a sentence that gives a clearance is left out, the rest of it may stay
    reply = (String(reply).match(/[^.!?]+[.!?]*/g) || []).map((q) => { if (!CLEARS.test(q) || (brain && given(q, brain))) return q; const P = q.replace(/[.!?]+\s*$/, '').split(/,\s*/).filter((c) => !CLEARS.test(c)), s = P.join(', '); const u = s.trim().replace(/^(but|and|so|or) /i, ''); return CLEARS.test(s) || s.split(/\s+/).length < 4 || (u !== s.trim() && /^expect\b/.test(u)) ? '' : ' ' + u.replace(/^./, (c) => c.toUpperCase()) + '.'; }).join('');
    return (String(reply).match(/[^.!?]+[.!?]*/g) || []).filter((q) => { if (ROLE.test(q) || /^\s*(tower|ground|approach|departure)?\s*[\d. ]*[.!?]*\s*$/i.test(q)) return false; for (const m of q.matchAll(/\brunway (\d{1,2}) ?(left|right|center|centre|[LRC]\b)?/gi)) { const n = m[1].padStart(2, '0') + (m[2] ? m[2][0].toUpperCase() : ''); if (!E.some((x) => x.padStart(3, '0') === n.padStart(3, '0') || x === n || (!m[2] && parseInt(x) === +m[1]))) return false; } for (const m of q.matchAll(/\btaxiway ([A-Z]{1,2})\b/g)) if (!T.has(m[1])) return false; return true; }).join('').trim().replace(/,\s*(roger|copied),\s*(\d{1,2}|)\s*\.?$/i, ', $1.');
  }

  // the pilot's call -> { say }, or null for "no answer needed"; throws when the model cannot answer (the caller falls back)
  // The controller is the model: what he says is said by it. What he wants done is done first, for real, in the live picture; the
  // model gets the outcome as a DECISION, the answers to his questions as FACTS, and talks to him. What it says goes on the air if
  // it carries the same decision and invents nothing; else it is thought over once more, else the decision is said plainly.
  async ask(text, stn, brain, getCtx, live = null) {
    const n = this.turns = (this.turns || 0), r = await this.decide(text, stn, brain, getCtx, live); if (!r?.say || r.ai || r.raw) return r;
    return this.voice(text, r.say, stn, brain, getCtx(), this.turns > n, r.know || []);
  }
  // the model's own memory holds what really went on the air, not what was held back
  aired(text) { const l = this.h.at(-1); if (l?.role === 'assistant' && text && !l.content.includes('#')) l.content = (/^\s*<think>[\s\S]*?<\/think>\s*/.exec(l.content)?.[0] || '') + text; }
  forget() { if (this.h.length > PRE.length + 2 && this.h.at(-1)?.role === 'assistant') this.h.splice(-2); }
  recent(brain, k = 6) { return (brain.f.mem?.log || []).filter((e) => e.who === 'You').slice(-k).map((e) => e.text); }
  async voice(text, say, stn, brain, x, again = false, know = []) {
    const D = digits(plain(say)), told = { say: D }, cs = brain.f.cs?.say || '', name = brain.f.cs?.display, log = brain.f.mem?.log || [], bare = name ? D.replace(new RegExp('^' + digits(plain(cs)).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ',? *', 'i'), '') : D;
    try {
      if (text && log.length) log.at(-1).ai = true;
      // a long clearance is said at once, the way it is read out on any frequency; there is nothing to think about unless he said or asked more
      const more = know.length || /\b(bro|man|please explain|because|why|sorry|late|hurry|scared|tired|bored|fuck\w*|shit|yaar|bhai)\b/i.test(text); if (D.split(/\s+/).length > (more ? 34 : 20)) { this.recall0(text, bare, name); return told; }
      // He puts it in his own words as long as that takes him no longer than a man takes to key the microphone. On a busy graphics chip it
      // would: then the decision goes out at once as it stands, and only now and then he tries again whether he is quick enough
      const t0 = performance.now(), slow = this.pace > 3000; if (slow && t0 - (this.triedT || 0) < 60000) { this.recall0(text, bare, name); return told; } this.triedT = t0;
      const screen = this.sheet(brain, stn, x), heard = [text, ...know].join(' ; '), known = nums([D, name, heard].map((q) => digits(q || '')).join(' ; '));
      for (let k = 0; k < 2; k++) {
        const o = await this.think(text, screen, { ground: x.onGround, log: text ? log : [...log, { n: log.at(-1)?.n || 0 }], timeout: Math.max(300, 2600 - (performance.now() - t0)), again, know, tail: `\nDECISION: ${bare}${k ? '\n(You left something of it out or added to it. Say it again to him, complete.)' : ''}` });
        this.pace = (this.pace ?? o.ms) * 0.5 + o.ms * 0.5; const q0 = String(o.reply || '').trim(), q1 = freshen(q0, text ? this.recent(brain) : [], cs, say), q = same(say, q1, cs, heard) ? q1 : freshen(q0, [], cs, say); if (q && same(say, q, cs, heard) && !ROLE.test(q) && nums(digits(q)).every((m) => known.some((v) => v.includes(m)))) { this.aired(q); return { say: q, ai: true, o }; }
        console.info('atc: said again', { D, q: q0 }); this.forget(); if (o.ms > 1200 || (x.onGround && x.v > 60) || !text) break;
      }
    } catch (e) { if (/too slow/.test(e?.message)) this.pace = Math.max(this.pace || 0, 5200); else console.warn('atc ai', e); }
    this.recall0(text, bare, name); return told;
  }
  // said without the model: it still has to know
  recall0(text, bare, name) { this.h.push({ role: 'user', content: (text ? 'PILOT: ' + text : 'Call him now.') + `\nDECISION: ${bare}` }, { role: 'assistant', content: (this.brainK === 'advanced' ? '<think>\n\n</think>\n\n' : '') + (name ? name + ', ' : '') + bare }); this.size += (String(text).length + bare.length * 2) / 3.7 + 20; }
  // what he wants done, everything in the call, done now -> what came of it
  wants(text, t, stn, brain, x, getCtx) {
    const out = [], run = (r) => { if (r?.say) out.push(r.say); return r; }; brain.c = x; const k0 = sense(t, brain); if (k0) { if (brain.f.pending) brain.accept(brain.f.pending); run(brain.as(k0, text, stn, getCtx())); if (out.length) return out; }
    const P = parse(t, brain, x), S1 = this.plainly(t, brain, x), skip = P.some(([k]) => ['route', 'intersection', 'cancelGo', 'waitHere'].includes(k));
    for (const a of S1) { if (skip && ['taxi', 'takeoff'].includes(a.do)) continue; if (brain.f.pending) brain.accept(brain.f.pending); run(brain.handle(DO[a.do][1](a.arg || ''), stn, getCtx())); }
    for (const [k, q] of P) { if (k === 'goFirst' && S1.length) { run(brain.as(k, q, stn, getCtx())); continue; } if (S1.some((a) => a.do === 'change_runway') && ['turn', 'visual'].includes(k)) continue; run(brain.as(k, q, stn, getCtx())); }
    if (!out.length) { this.askPrio = brain.f.askPrio; brain.c = x; const s = this.standard(t, x, brain); if (s === 'medical' || s === 'fuel') this.note(text, true); if (s) run(brain.as(s, text, stn, getCtx())); }
    return out;
  }
  join(out, cs) { return out.map((q, i) => (i && q.startsWith(cs) ? q.slice(cs.length).replace(/^[, ]+/, '').replace(/^./, (c) => c.toUpperCase()) : q)).join(' '); }
  async decide(text, stn, brain, getCtx, live = null) {
    this.facts = (brain.f.mem ||= { n: 0, log: [] }).facts ||= []; const t = understand(text) || ''; const cs0 = brain.rename(text); if (cs0?.changed) this.given.push(`The pilot's callsign is now ${brain.f.cs.display}, call him that.`); if (cs0?.say) return cs0; brain.name(t);   // (a callsign if you give one; you need not)
    const x = getCtx(), cs = brain.f.cs.say; brain.f.stn = stn; brain.touched0(x);
    if (MAYDAY.test(t) && !/\b(cancel\w*|over|no longer|not an?)\b/.test(t)) { this.note(text, true); return { ...brain.as('mayday', text, stn, x), raw: true }; }
    if (goingAround(t, brain)) return { ...brain.as('goAround', text, stn, x), raw: true }; if (x.onGround && REJECT.test(t) && x.v > 5) return { ...brain.as('reject', text, stn, x), raw: true };
    if (FIRE.test(text.toLowerCase())) { this.note(text, true); return { ...brain.as('mayday', text, stn, x), raw: true }; }
    if (/^(\w+ )?(say again|say that again|repeat( that)?|come again)\b/.test(t.replace(brain.f.cs.display.toLowerCase(), '').trim()) && t.split(' ').length < 9) { const l = this.recent(brain, 1)[0]; if (l) return { say: digits(l), ai: true, raw: true }; }
    brain.late(t); if (this.readsBack(t, brain) && brain.isReadback(t, stn)) return brain.handle(text, stn, x);   // read-backs are checked, not interpreted
    if (brain.f.pending && /^(\w+ \d+ )?(yes|yeah|yep|yup|affirm|affirmative|correct|ok|okay|sure|got it|haan|ji|all copied|we did|i did)\b/.test(t) && t.split(' ').length < 7) { brain.accept(brain.f.pending); return null; }   // "did you copy?" - "yes"
    if (/^(\w+ \d+ )?(ok |okay |and |alright )*(roger|wilco|copy|copied|understood|will do|standing by|affirm|affirmative)( that| sir)?( [a-z]+ \d+)?( thanks| thank you)?$/.test(t)) return null;   // nothing to answer
    if (/^(ok |okay |and )*(roger|wilco|copy|copied)\b/.test(t) && t.split(' ').length < 22 && !/\b(what|why|when|where|who|how|request|can|could|want|need|like|ready (for|to)|problem|passenger|fuel|sick|please)\b/.test(t)) return null;
    if (/^holding position\b/.test(t) || /^(\w+ \d+ )?(yes|yeah|yep|yup|ok|okay|alright|sure|fine|great|thanks|thank you|cool|nice|got it|affirm|affirmative)( (sir|bro|man|\w+ \d+|thanks|thank you|idiot))*$/.test(t)) return null;
    const done = this.wants(text, t, stn, brain, x, getCtx); let know = facts(t, brain, stn, x).map((q) => digits(q)); if (done.length) return { say: this.join(done, cs), know: know.filter((q) => q.startsWith('You know')) };
    if (/\brunways?\b/.test(t) && /\b(which|what|other|available|options?|could|instead)\b/.test(t) && brain.f.phase !== 'departed') know.push(this.runways(brain, x));
    // what he asks about the flight is answered from the sim: the model only words it
    const told = know.filter((q) => !q.startsWith('You know')).slice(0, 2); if (told.length) return { say: `${cs}, ${told.map((q) => q.replace(/^[^:]{3,40}: /, '')).join('. ')}.`, know: know.filter((q) => q.startsWith('You know')) };
    // the usual words, said in an unusual order
    if (t.split(' ').length < 24 && !CHAT.test(t)) { const k = brain.intentOf(t); if (k) { const r = brain.as(k, text, stn, getCtx()); if (r?.say) return { say: r.say }; } }
    const log = brain.f.mem?.log || [], old = this.recent(brain); if (log.length) log.at(-1).ai = true; this.note(text); const screen = this.sheet(brain, stn, x), known = [screen, text, ...know, ...log.map((e) => e.text), brain.f.cs.display].map(digits).join('\n');
    const asking = /^(\w+ \d+ )?(what|why|who|when|where|how|is|are|do|did|does|have|kitn\w*|kya|kab|kaun|kyu\w*|kaha\w*)\b/.test(t) || know.length > 0, about = OPS.test(t), busy = ['luw', 'takeoff', 'final', 'land'].includes(brain.f.phase) || (!x.onGround && x.alt < 900);
    // his own words go on the air only as far as they are true (vet); anything else about the flight is the right next instruction
    const own = (q) => (this.safe(q, known, brain).match(/[^.!?]+(?:\.\d+[^.!?]*)*[.!?]*/g) || []).filter((w) => vet(w, brain, know)).join('').trim();
    for (let k = 0; k < 2; k++) {
      // each sentence goes on the air as soon as it is finished and found safe, while he thinks of the next
      const spoken = []; let sent = 0;
      const onText = live && !about && !busy && ((text) => { const raw = text.trimStart(); if (raw[0] === '#') return; for (;;) { const m = /^\s*\S[\s\S]*?[.!?]+(?=\s)/.exec(raw.slice(sent)); if (!m) return; const q = freshen(own(m[0].trim()), old, cs); if (!spoken.length && !q) return; sent += m[0].length; if (q && (spoken.length || q.replace(cs, '').replace(brain.f.cs.display, '').split(/\s+/).length > 3)) { spoken.push(q); live(q); } } });
      this.turns++; let o; try { o = await this.think(text, screen, { ground: x.onGround, onText, log, know, timeout: this.pace > 3000 ? 7000 : 9000, tail: k ? (this.nudge || '') : asking ? '\n(He is asking you something: answer him in words.)' : '' }); } catch (e) { console.warn('atc ai', e); if (spoken.length) { this.aired(spoken.join(' ')); return { say: spoken.join(' '), live: true, ai: true }; } break; } const out = [];   // too slow, or it failed: the controller himself answers below
      for (const a of o.actions) {   // he understood a wish: it is done now, then he talks about it
        if (!fits(a.do, t, brain, getCtx())) continue;
        if (a.do === 'ask_runway') { out.push(`${cs}, say the runway you would like.`); continue; } if (brain.f.pending) brain.accept(brain.f.pending); const [, call, h] = DO[a.do], q = call(a.arg || '');
        const r = h ? brain.as(h, q, stn, getCtx()) : a.do === 'approach' || a.do === 'land' ? brain.as(a.do === 'land' && stn === 'tower' ? 'land' : 'vectors', text, stn, getCtx()) : a.do === 'takeoff' ? brain.as('next', q, stn, getCtx()) : brain.handle(q, stn, getCtx()); if (r?.say) out.push(r.say);
      }
      if (out.length) return { say: this.join(out, cs), o, know };
      const mine = o.reply && own(onText ? o.reply.slice(sent).trim() : o.reply), fine = mine && freshen(mine, old, cs);
      if (spoken.length) { if (fine) { spoken.push(fine); live(fine); } this.aired(spoken.join(' ')); return { say: spoken.join(' '), o, live: true, ai: true }; }
      if (fine && !(busy && about) && fine.replace(cs, '').replace(brain.f.cs.display, '').split(/\s+/).length > 3) { this.aired(fine); return { say: fine, o, ai: true }; } this.forget(); if (about || busy || o.ms > 3000) break;
      this.nudge = '\n(That was about the flight, or something you already said. Just talk to him like a person, no clearances, no traffic, no numbers.)';
    }
    // nothing of his own that can be said: about the flight, what comes next for you; else a friendly word
    const K = know.find((q) => q.startsWith('You know')); if (K && !busy) return { say: `${cs}, ${K.slice(10)}`, raw: true };
    if (about || busy || this.miss) { this.miss = 0; const r = brain.as('guide', text, stn, getCtx()); if (r?.say) return { say: r.say }; }
    this.miss = 1; return { say: `${cs}, ${['copied that, I am here if you need anything', 'got it, shout when you need something', 'fair enough, tell me when you need anything'][(this.n0 = (this.n0 || 0) + 1) % 3]}.`, raw: true };
  }
}
