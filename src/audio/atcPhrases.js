// ATC / pilot exchanges for the radio chatter, made up fresh every time, for the airport in use (airport.js):
// New York JFK (US phraseology, American controllers) or Delhi (ICAO phraseology, Indian ATC flavour).
// Callsign, flight number, gate, taxi route, runway, wind, altimeter / QNH, squawk, departure, traffic and wording are
// all drawn at random. One runway flow per session keeps Ground and Tower consistent with the traffic you see.
// Stands, gates and taxi routes are the airport's own; fixes and departure names are plausible, not a real chart.
// Also picks the voices: controllers keep theirs for the session, every crew gets a new one.

import * as AP from '../world/airport.js';
const D = { 0: 'zero', 1: 'one', 2: 'two', 3: 'three', 4: 'four', 5: 'five', 6: 'six', 7: 'seven', 8: 'eight', 9: 'niner' };
const NATO = 'Alpha Bravo Charlie Delta Echo Foxtrot Golf Hotel India Juliet Kilo Lima Mike November'.split(' ').concat(['Papa', 'Sierra', 'Tango', 'Victor', 'Whiskey', 'Yankee', 'Zulu']);
// Variable parts of a message (numbers, callsigns, runways, taxiways, places) are marked ‹like this›; plain() is the text.
export const S = (x) => '\u2039' + x + '\u203a';
export const plain = (t) => String(t).replace(/[\u2039\u203a]/g, '');
const digw = (s) => [...String(s)].map((c) => D[c] ?? c).join(' ');
export const dig = (s) => S(digw(s));
export const rwy = (r) => { const m = String(r).match(/^(\d+)([LRC]?)$/) || [0, String(r), '']; return S(digw(m[1].padStart(2, '0')) + ({ L: ' left', R: ' right', C: ' center' }[m[2]] || '')); };
export const freq = (f, short) => { const [a, b] = f.split('.'); return S(digw(a) + (short ? ' ' : US ? ' point ' : ' decimal ') + digw(b)); };
// Numbers as they are said on the radio: one figure at a time ("Indigo 245" -> two four five, "31L" -> three one left). Only
// round heights and distances keep their thousands and hundreds, as in real life; small everyday numbers stay as they are.
const SMALL = 'zero one two three four five six seven eight nine ten eleven twelve'.split(' ');
export const aloud = (t) => String(t).replace(/(\d),(\d{3})\b/g, '$1$2')
  .replace(/\b(\d{1,2})000(?=\s*(?:feet|ft|foot|meters|metres|miles)\b)/gi, (_, a) => (a.length > 1 ? digw(a) : SMALL[+a]) + ' thousand').replace(/\b(\d{1,2})([1-9])00(?=\s*(?:feet|ft|foot|meters|metres|miles)\b)/gi, (_, a, b) => `${a.length > 1 ? digw(a) : SMALL[+a]} thousand ${SMALL[+b]} hundred`).replace(/\b([1-9])00(?=\s*(?:feet|ft|foot|meters|metres|miles|m)\b)/gi, (_, a) => SMALL[+a] + ' hundred').replace(/ hundred m\b/g, ' hundred meters')
  .replace(/\b(\d{1,2}) ?([LRC])\b/g, (_, n, s) => digw(n) + { L: ' left', R: ' right', C: ' center' }[s]).replace(/\b(\d+)\.(\d+)\b/g, (_, a, b) => `${digw(a)} point ${digw(b)}`)
  .replace(/\b(runway|heading|gate|stand|wind|squawk|flight|level|number)( (?:at|from|is))? (\d{1,2})\b/gi, (_, w, x, n) => `${w}${x || ''} ${digw(n)}`).replace(/([A-Za-z])?(\d{3,})/g, (_, a, n) => (a ? a + ' ' : '') + digw(n)).replace(/(\d)([A-Za-z])/g, '$1 $2');
let RNG = Math.random;
export const setRng = (f) => { RNG = f || Math.random; };   // the ATC brain plugs in its own seeded generator
const R = () => RNG(), pick = (a) => a[Math.floor(R() * a.length)], chance = (p) => R() < p, int = (a, b) => a + Math.floor(R() * (b - a + 1));
const wpick = (items, w) => { let t = R() * w.reduce((s, x) => s + x, 0); for (let i = 0; i < items.length; i++) { t -= w[i]; if (t < 0) return items[i]; } return items[0]; };

let US, SIN, AIRLINES, DEST, FIXES, TWYS, FLOWS, GND, TWR, DEPN, HELLO; export let GROUND, TOWER, DEPARTURE;   // of the airport you are at (set below, and again on coming to another)
// telephony, voice group, weight, digits
const AIRLINES_DEL = [
  ['Indigo', 'in', 26, 3, 4], ['Air India', 'in', 16, 3, 3], ['Spice jet', 'in', 7, 3, 4], ['Akasa Air', 'in', 6, 3, 4],
  ['Express India', 'in', 5, 3, 4], ['Allied', 'in', 2, 3, 3], ['Emirates', 'mix', 5, 3, 3], ['Qatari', 'mix', 4, 3, 3],
  ['Etihad', 'mix', 2, 3, 3], ['Speed bird', 'gb', 3, 2, 3], ['Lufthansa', 'us', 2, 3, 3], ['Singapore', 'mix', 2, 3, 3],
  ['Thai', 'us', 1, 3, 3], ['Gulf Air', 'mix', 1, 3, 3], ['Air France', 'fr', 1, 3, 3], ['Japan Air', 'jp', 1, 2, 3],
  ['Air China', 'cn', 1, 3, 3], ['Saudia', 'mix', 1, 3, 3], ['United', 'us', 1, 2, 3], ['Virgin', 'gb', 1, 3, 3],
];
const AIRLINES_JFK = [
  ['Jet Blue', 'us', 30, 3, 4], ['Delta', 'us', 16, 3, 4], ['American', 'us', 10, 3, 4], ['Endeavor', 'us', 6, 4, 4], ['Republic', 'us', 4, 4, 4],
  ['United', 'us', 3, 3, 4], ['Alaska', 'us', 2, 3, 3], ['Speed bird', 'gb', 4, 2, 3], ['Virgin', 'gb', 2, 2, 3], ['Shamrock', 'gb', 2, 3, 3],
  ['Lufthansa', 'us', 2, 3, 3], ['Air France', 'fr', 2, 3, 3], ['K L M', 'ot', 1, 3, 3], ['Swiss', 'ot', 1, 2, 3], ['Emirates', 'mix', 2, 3, 3],
  ['Qatari', 'mix', 1, 3, 3], ['Air India', 'in', 2, 3, 3], ['Turkish', 'ot', 1, 3, 3], ['El Al', 'ot', 1, 3, 3], ['Japan Air', 'jp', 1, 2, 3],
];
const AIRLINES_SIN = [
  ['Singapore', 'ot', 30, 2, 3], ['Scoot', 'ot', 12, 3, 3], ['Malaysian', 'ot', 5, 3, 4], ['Cathay', 'gb', 4, 3, 3], ['Qantas', 'gb', 3, 2, 3],
  ['Garuda', 'ot', 3, 3, 3], ['Thai', 'ot', 3, 3, 3], ['Emirates', 'mix', 3, 3, 3], ['Indigo', 'in', 2, 3, 4], ['Air India', 'in', 2, 3, 3],
  ['Speed bird', 'gb', 2, 2, 2], ['Qatari', 'mix', 2, 3, 3], ['Japan Air', 'jp', 2, 2, 3], ['Air China', 'cn', 2, 3, 3], ['Cebu', 'ot', 2, 3, 3],
  ['Viet Nam Airlines', 'ot', 2, 3, 3], ['Lufthansa', 'us', 1, 3, 3], ['K L M', 'ot', 1, 3, 3], ['Air France', 'fr', 1, 3, 3], ['United', 'us', 1, 2, 2],
];
const TYPES = ['A three twenty', 'A three twenty one', 'triple seven', 'seven eight seven', 'A three fifty', 'seven three seven', 'A three eighty', 'A T R'];
const DEST_DEL = ['Mumbai', 'Bengaluru', 'Chennai', 'Kolkata', 'Hyderabad', 'Goa', 'Pune', 'Ahmedabad', 'Jaipur', 'Lucknow', 'Srinagar', 'Guwahati', 'Kochi', 'Dubai', 'Doha', 'London Heathrow', 'Frankfurt', 'Singapore', 'Bangkok', 'Kathmandu', 'Abu Dhabi', 'Riyadh', 'Paris', 'Tokyo Narita', 'Beijing'];
const DEST_JFK = ['Boston', 'Washington Dulles', 'Chicago O Hare', 'Atlanta', 'Miami', 'Orlando', 'Fort Lauderdale', 'Tampa', 'Los Angeles', 'San Francisco', 'Las Vegas', 'Seattle', 'Denver', 'Dallas Fort Worth', 'Toronto', 'Montreal', 'San Juan', 'Cancun', 'London Heathrow', 'Paris', 'Frankfurt', 'Dublin', 'Madrid', 'Rome', 'Delhi', 'Dubai', 'Tel Aviv', 'Tokyo Narita', 'Mexico City'];
const DEST_SIN = ['Kuala Lumpur', 'Jakarta', 'Bangkok', 'Hong Kong', 'Manila', 'Ho Chi Minh City', 'Denpasar', 'Sydney', 'Melbourne', 'Perth', 'Tokyo Narita', 'Seoul Incheon', 'Shanghai', 'Beijing', 'Taipei', 'Delhi', 'Mumbai', 'Chennai', 'Colombo', 'Dubai', 'London Heathrow', 'Frankfurt', 'Paris', 'Zurich', 'Auckland'];
const NATO_OF = Object.fromEntries('Alpha Bravo Charlie Delta Echo Foxtrot Golf Hotel India Juliet Kilo Lima Mike November Oscar Papa Quebec Romeo Sierra Tango Uniform Victor Whiskey X-ray Yankee Zulu'.split(' ').map((w) => [w[0], w]));
// taxiways of the airport as built: Delhi's are named in words ("Echo 3"), JFK's by letter ("C", "K3") and read out
const say = (name) => S(/^[A-Z]{1,2}\d*$/.test(name) ? name.replace(/^([A-Z]+)(\d*)$/, (_, l, d) => [...l].map((c) => NATO_OF[c]).join(' ') + (d ? ' ' + [...d].map((c) => D[c]).join(' ') : ''))
  : name.replace(/ (\d+)$/, (_, d) => ' ' + [...d].map((c) => D[c]).join(' ')));
// the session's runways come from airport.js (the traffic uses the same); Delhi lands on 28 / 10 too at busy times.
// Pressure: QNH in hPa at Delhi, altimeter in inches (2970-3020) at JFK

AP.onAirport(() => {
  US = AP.PLACE.style === 'us';
  SIN = AP.APT === 'WSSS';
  AIRLINES = US ? AIRLINES_JFK : SIN ? AIRLINES_SIN : AIRLINES_DEL;
  DEST = US ? DEST_JFK.filter((d) => !d.startsWith(AP.PLACE.city)) : SIN ? DEST_SIN : DEST_DEL;
  FIXES = AP.PLACE.fixes;
  TWYS = US ? [...new Set(AP.NET.edges.filter((e) => e.kind === 'taxi').map((e) => e.name.replace(/\d+$/, '')))].filter((n) => /^[A-Z]$/.test(n))
  : SIN ? [...new Set(AP.NET.edges.filter((e) => e.kind === 'taxi').map((e) => e.name.replace(/\d+$/, '')))].filter((n) => /^[A-Z]$/.test(n))
  : ['Echo', 'Bravo', 'Charlie', 'Delta', 'Kilo', 'Golf', 'Mike', 'Tango', 'Sierra', 'Juliet', 'Papa'];
  FLOWS = Object.fromEntries(['west', 'east'].map((fl) => [fl, {
  dep: fl === AP.FLOW ? AP.DEP : AP.DEP, arr: AP.APT === 'VIDP' ? (AP.FLOW === 'west' ? ['29L', '28', '27'] : ['11R', '10', '09']) : AP.ARR,
  wind: AP.PLACE.flows[AP.FLOW].wind, qnh: US ? 2970 + int(0, 50) : 1003 + int(0, 12), atis: pick(AP.PLACE.flows[AP.FLOW].atis) }]));
  GROUND = AP.PLACE.freq.ground, TOWER = AP.PLACE.freq.tower, DEPARTURE = AP.PLACE.freq.departure;
  GND = AP.PLACE.ground, TWR = AP.PLACE.tower, DEPN = AP.PLACE.departure, HELLO = US ? 'good day' : AP.PLACE.hello || 'good day';
});

// ------------------------------------------------------------------ voices
// VCTK speakers in the radio voice (src/audio/ttsWorker.js), by accent. A voice is speaker a, or a blend w*a + (1-w)*b.
const V = {
  in: { m: ['p251', 'p376'], f: ['p248'] },
  gb: { m: ['p226', 'p227', 'p232', 'p243', 'p254', 'p256', 'p258', 'p259', 'p270', 'p273', 'p274', 'p278', 'p279', 'p286', 'p287'],
    f: ['p225', 'p228', 'p229', 'p231', 'p233', 'p236', 'p239', 'p240', 'p244', 'p250', 'p257', 'p267', 'p268', 'p269', 'p276', 'p277', 'p282'] },
  us: { m: ['p311', 'p334', 'p345', 'p360', 'p302', 'p316', 'p363'],
    f: ['p294', 'p297', 'p299', 'p300', 'p301', 'p305', 'p306', 'p308', 'p310', 'p318', 'p329', 'p330', 'p333', 'p339', 'p341', 'p361', 'p362', 'p303', 'p307', 'p312', 'p317', 'p343'] },
  ot: { m: ['p237', 'p241', 'p245', 'p246', 'p247', 'p252', 'p255', 'p260', 'p263', 'p271', 'p272', 'p275', 'p281', 'p284', 'p285', 'p292', 'p298', 'p304', 'p326', 'p347', 'p364', 'p374'],
    f: ['p234', 'p238', 'p249', 'p253', 'p261', 'p262', 'p264', 'p265', 'p266', 'p283', 'p288', 'p293', 'p295', 'p313', 'p314', 'p323', 'p335', 'p336', 'p340', 'p351'] },
};
const anyOf = (sex, ...g) => g.flatMap((k) => V[k][sex]);
export function crewVoice(grp) {
  if (grp === 'mix') grp = pick(['in', 'in', 'gb', 'us', 'ot']);
  const sex = chance(0.18) ? 'f' : 'm', speed = 0.84 + R() * 0.14;
  if (grp === 'in') return { voice: { a: pick(V.in[sex]), b: pick(anyOf(sex, 'gb', 'ot', 'us')), w: 0.55 + R() * 0.3 }, speed };
  if (grp === 'fr' && sex === 'f') return { voice: { a: 'p280', b: pick(V.gb.f), w: 0.7 + R() * 0.2 }, speed };
  if (grp === 'fr' || grp === 'jp' || grp === 'cn') return { voice: { a: pick(anyOf(sex, 'gb', 'ot')), b: pick(anyOf(sex, 'us', 'in')), w: 0.5 + R() * 0.3 }, speed };
  const pool = V[grp] ? V[grp][sex] : anyOf(sex, 'gb', 'us');
  return chance(0.5) ? { voice: { a: pick(pool) }, speed } : { voice: { a: pick(pool), b: pick(pool), w: 0.5 + R() * 0.3 }, speed };
}
// the controllers for this session: Delhi's Indian, JFK's American; quick, Ground and Tower clearly different people
export function controllerVoices() {
  const g = AP.PLACE.voices, bases = [...V[g].m, ...V[g].f].sort(() => Math.random() - 0.5);
  return bases.slice(0, 3).map((a) => {
    const sex = V[g].f.includes(a) ? 'f' : 'm';
    return g === 'in' ? { voice: { a, b: pick(anyOf(sex, 'gb', 'ot')), w: 0.7 + Math.random() * 0.15 }, speed: 0.8 + Math.random() * 0.08 }
      : { voice: { a, b: pick(V[g][sex]), w: 0.6 + Math.random() * 0.25 }, speed: 0.78 + Math.random() * 0.06 };   // New York: fast
  });
}

// ------------------------------------------------------------------ phraseology
export class AtcGen {
  constructor(flow) { this.f = FLOWS[flow] || FLOWS[AP.FLOW]; }
  callsign() {
    const [name, grp, , lo, hi] = wpick(AIRLINES, AIRLINES.map((a) => a[2]));
    let n = String(int(1, 9)); const len = int(lo, hi); while (n.length < len) n += int(0, 9);
    return { say: S(name) + ' ' + dig(n), grp, name };
  }
  wind() { const [lo, hi] = this.f.wind; const d = lo + 10 * int(0, (hi - lo) / 10); return chance(0.12) ? 'wind calm' : US ? `wind ${dig(String(d).padStart(3, '0'))} at ${dig(int(3, 16))}` : `wind ${dig(String(d).padStart(3, '0'))} degrees, ${dig(int(3, 16))} knots`; }
  qnh() { return (US ? 'altimeter ' : 'Q N H ') + dig(this.f.qnh + pick([0, 0, 0, 1, -1])); }
  // stands and taxiways of the airport as built (src/world/airport.js); a route is the real shortest path
  stand(id = null) { const st = AP.STANDS.find((x) => x.id === id) || pick(AP.STANDS); if (SIN) return (/^[A-Z]/.test(st.id) ? 'gate ' + say(st.id) : 'stand ' + dig(st.id)); return US ? 'gate ' + (/^\d+$/.test(st.num) ? dig(st.num) : say(st.num)) : pick(['stand', 'stand', 'bay']) + ' ' + dig(st.num || st.id); }
  twy() { return say(pick(TWYS)); }
  route(n = int(2, 4), standId = null, end = null) {
    const st = standId || pick(AP.STANDS).id, rw = end || pick(this.f.dep);
    try { const h = AP.departureHold(rw), p = AP.route(AP.standNode(st).id, AP.nearestTaxiNode(h.p).id); if (p) return AP.routeNames(p).map(say); } catch (e) { /* fall back below */ }
    const out = []; while (out.length < n) { const t = this.twy(); if (!out.includes(t)) out.push(t); } return out;
  }
  sid() { return US ? [S(AP.PLACE.sid || 'Kennedy'), String(int(4, 6)), ''] : [S(pick(FIXES)), String(int(1, 7)), S(pick(['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo', 'Golf']))]; }
  bye() { return pick(['good day', 'good day', HELLO, 'bye bye', 'thank you', 'have a good flight', '']); }
  pbye() { return pick(['good day', HELLO, 'bye', 'thank you', 'cheers', '']); }
  static fin(t) { t = t.replace(/\ba (?=(?!One\b|Uni|Eur)[AEIOU])/g, 'an ').replace(/ {2,}/g, ' ').replace(/ ,/g, ',').replace(/,,/g, ',').replace(/^[ ,]+|[ ,]+$/g, ''); t = t.replace(/^(\u2039?)(.)/, (m, a, b) => a + b.toUpperCase()); return t + (/[.?]\u203a?$/.test(t) ? '' : '.'); }

  ground() {
    const cs = this.callsign(), c = cs.say, f = this.f, dep = pick(f.dep), ex = [];
    const A = (t) => ex.push(['atc', AtcGen.fin(t)]), P = (t) => ex.push(['plt', AtcGen.fin(t)]);
    const kind = wpick(['clr', 'push', 'taxi', 'arr', 'giveway', 'handoff', 'hold', 'standby', 'sayagain', 'expect', 'radio'], [12, 16, 18, 14, 8, 12, 6, 5, 3, 5, 1]);
    if (kind === 'clr') {
      const dest = S(pick(DEST)), [fx, n, l] = this.sid(), sq = int(0, 7) + '' + int(0, 7) + int(0, 7) + int(0, 7), alt = pick(['four thousand feet', 'six thousand feet', 'flight level one one zero', 'seven thousand feet']);
      if (chance(0.6)) P(`${GND}, ${c}, ${this.stand()}, ` + pick([`request start up clearance to ${dest}`, 'request clearance', 'ready to copy clearance']) + (chance(0.6) ? `, information ${S(f.atis)}` : ''));
      if (US) {
        const tr = S(pick(FIXES)), mt = pick(['five thousand', 'four thousand', 'six thousand']);
        A(`${c}, cleared to ${dest} airport via the ${fx} ${dig(n)} departure, ${tr} transition, then as filed, maintain ${mt}, expect flight level ${dig(pick(['330', '350', '370']))} one zero minutes after departure, departure frequency ${freq(DEPARTURE)}, squawk ${dig(sq)}`);
        P(`Cleared to ${dest}, ${fx} ${dig(n)} departure, ${tr} transition, maintain ${mt}, ${freq(DEPARTURE, true)}, squawk ${dig(sq)}, ${c}`);
      } else {
        A(`${c}, cleared to ${dest}, ${fx} ${dig(n)} ${l} departure, runway ${rwy(dep)}, ` + pick(['climb', 'initial climb', 'climb and maintain']) + ` ${alt}, squawk ${dig(sq)}`);
        P(`Cleared to ${dest}, ${fx} ${dig(n)} ${l}, runway ${rwy(dep)}, ` + pick(['climb', 'initial']) + ` ${alt}, squawk ${dig(sq)}, ${c}`);
      }
      if (chance(0.5)) A(`${c}, readback correct` + pick([', report ready for push back', ', start up approved', '']));
    } else if (kind === 'push') {
      const face = pick(['east', 'west']);
      if (chance(0.75)) P(`${pick([GND, 'Ground', GND + ', good morning', GND + ', good evening'])}, ${c}, ${this.stand()}, ` + pick(['request push back and start up', 'ready for push and start', 'request push back', 'fully ready, request push']));
      A(`${c}, ` + pick([`push back and start up approved, facing ${face}`, `push back approved, tail ${face === 'east' ? 'west' : 'east'}`, `push and start approved, face ${face}, expect runway ${rwy(dep)}`]));
      P(pick([`Push back and start up approved, facing ${face}, ${c}`, `Push approved facing ${face}, ${c}`, `Push and start, face ${face}, ${c}`]));
    } else if (kind === 'taxi') {
      const sid = pick(AP.STANDS).id, rt = this.route(3, sid, dep);
      if (chance(0.7)) P(`${pick([GND, 'Ground'])}, ${c}, ` + pick(['request taxi', 'ready for taxi', 'request taxi, ' + this.stand(sid)]));
      const hs = null;
      if (US) { A(`${c}, runway ${rwy(dep)}, taxi via ${rt.join(', ')}` + (chance(0.5) ? `, ${this.qnh()}` : '')); P(`Runway ${rwy(dep)}, taxi via ${rt.join(', ')}, ${c}`); }
      else {
        A(`${c}, taxi to holding point runway ${rwy(dep)} via ${rt.join(', ')}` + (hs ? `, hold short of ${hs}` : '') + (chance(0.5) ? `, ${this.qnh()}` : ''));
        P(`Holding point runway ${rwy(dep)} via ${rt.join(', ')}` + (hs ? `, hold short ${hs}` : '') + `, ${c}`);
      }
    } else if (kind === 'arr') {
      const ar = pick(f.arr), out = this.twy(), rt = this.route(int(2, 3)), st = this.stand();
      P(`${pick([GND, 'Ground, good evening', GND + ', ' + HELLO])}, ${c}, ` + pick([`vacated runway ${rwy(ar)} via ${out}`, `runway vacated via ${out}`, `clear of runway ${rwy(ar)} on ${out}`]));
      A(`${c}, ${GND}, taxi to ${st} via ${rt.join(', ')}` + (chance(0.25) ? ', give way to the ' + S(pick(TYPES)) + ' on your right' : ''));
      P(`${st} via ${rt.join(', ')}, ${c}`);
    } else if (kind === 'giveway') {
      const ty = S(pick(TYPES)), al = S(this.callsign().name), side = pick(['left to right', 'right to left', 'from your left', 'from your right', 'ahead']), nx = this.twy();
      A(`${c}, give way to the ${al} ${ty} passing ${side}, then continue on ${nx}`);
      P(pick([`Give way to the ${al}, then ${nx}, ${c}`, `Traffic in sight, give way, then continue ${nx}, ${c}`, `Give way, then continue ${nx}, ${c}`]));
    } else if (kind === 'handoff') {
      A(`${c}, ` + pick([`contact Tower ${freq(TOWER)}`, `hold short runway ${rwy(dep)}, contact Tower ${freq(TOWER)}`, `monitor Tower ${freq(TOWER)}`]) + `, ${this.bye()}`);
      P(`${freq(TOWER, chance(0.5))}, ${c}, ${this.pbye()}`);
    } else if (kind === 'hold') {
      A(`${c}, hold position, ` + pick(['traffic crossing ahead', 'aircraft pushing behind you', 'follow-me vehicle crossing', 'I will call you back']));
      P(`Holding position, ${c}`);
    } else if (kind === 'standby') {
      P(`${pick([GND, 'Ground'])}, ${c}, ` + pick(['request push back', 'request taxi', 'ready for start up']));
      A(`${c}, ` + pick(['standby', 'standby, number two for push', 'stand by, I will call you']));
      if (chance(0.4)) P(pick([`Standing by, ${c}`, `Copy, ${c}`]));
    } else if (kind === 'sayagain') {
      const rt = this.route(2);
      const hp = US ? `runway ${rwy(dep)}` : `holding point runway ${rwy(dep)}`;
      A(`${c}, taxi via ${rt.join(', ')}, ${hp}`); P(`Say again for ${c}?`);
      A(`${c}, taxi via ${rt.join(', ')}, ${hp}`); P(`Via ${rt.join(', ')}, ${hp}, ${c}`);
    } else if (kind === 'expect') {
      const n = int(2, 5);
      A(`${c}, expect push back in ${dig(int(3, 12))} minutes, you are number ${dig(n)}`);
      P(pick([`Copy, number ${dig(n)}, ${c}`, `Roger, ${c}`, `Number ${dig(n)}, ${c}`]));
    } else {
      P(`${GND}, ${c}, radio check ${freq(GROUND)}`); A(`${c}, ` + pick(['reading you five', 'read you loud and clear', 'readability five']));
    }
    return { cs, kind, lines: ex };
  }

  tower() {
    const cs = this.callsign(), c = cs.say, f = this.f, dep = pick(f.dep), ar = pick(f.arr), ex = [];
    const A = (t) => ex.push(['atc', AtcGen.fin(t)]), P = (t) => ex.push(['plt', AtcGen.fin(t)]);
    const kind = wpick(['ready', 'luw', 'tko', 'land', 'approach', 'vacate', 'dep', 'behind', 'goaround', 'cont'], [12, 10, 16, 16, 10, 10, 12, 6, 1, 5]);
    if (kind === 'ready') {
      P(`${TWR}, ${c}, ` + (US ? `holding short runway ${rwy(dep)}, ready` : `holding point runway ${rwy(dep)}, ready for departure`));
      A(`${c}, ${TWR}, ` + pick([`line up and wait runway ${rwy(dep)}`, `hold short runway ${rwy(dep)}, landing traffic`, `line up runway ${rwy(dep)} and wait, one landing traffic on four mile final`]));
      P(pick([`Line up and wait ${rwy(dep)}, ${c}`, `Holding short ${rwy(dep)}, ${c}`, `Lining up ${rwy(dep)}, ${c}`]));
    } else if (kind === 'luw') {
      A(`${c}, runway ${rwy(dep)}, line up and wait`); P(`Line up and wait runway ${rwy(dep)}, ${c}`);
    } else if (kind === 'tko') {
      A(`${c}, ${this.wind()}, runway ${rwy(dep)}, cleared for take off`);
      P(pick([`Cleared for take off runway ${rwy(dep)}, ${c}`, `Cleared take off ${rwy(dep)}, ${c}`, `Runway ${rwy(dep)}, cleared for take off, ${c}`]));
    } else if (kind === 'land') {
      if (chance(0.4)) P(`${TWR}, ${c}, ` + pick([`established I L S runway ${rwy(ar)}`, `eight miles final runway ${rwy(ar)}`, `on final ${rwy(ar)}`]));
      A(`${c}, ${this.wind()}, runway ${rwy(ar)}, cleared to land`);
      P(pick([`Cleared to land runway ${rwy(ar)}, ${c}`, `Cleared to land ${rwy(ar)}, ${c}`]));
    } else if (kind === 'approach') {
      P(`${TWR}, ${c}, ` + pick([`established I L S runway ${rwy(ar)}`, `twelve miles final ${rwy(ar)}`, `with you on the localizer ${rwy(ar)}`]));
      A(`${c}, ${TWR}, continue approach, number ${dig(int(2, 4))}, ${this.wind()}`); P(`Continue approach, ${c}`);
    } else if (kind === 'vacate') {
      const t = this.twy();
      A(`${c}, vacate ` + pick(['left', 'right', '']) + ` via ${t}, contact Ground ${freq(GROUND)}`); P(`Via ${t}, Ground ${freq(GROUND, true)}, ${c}`);
    } else if (kind === 'dep') {
      A(`${c}, contact ${DEPN} ${freq(DEPARTURE)}, ${this.bye()}`); P(`${freq(DEPARTURE, chance(0.4))}, ${c}, ${this.pbye()}`);
    } else if (kind === 'behind') {
      const ty = S(pick(TYPES));
      A(`${c}, behind the landing ${ty} on short final, line up runway ${rwy(dep)} behind`); P(`Behind the landing ${ty}, line up ${rwy(dep)} behind, ${c}`);
    } else if (kind === 'goaround') {
      A(`${c}, go around, I say again, go around, ` + pick(['vehicle on the runway', 'preceding traffic not vacated'])); P(`Going around, ${c}`);
      A(`${c}, climb ${US ? 'and maintain two thousand' : 'four thousand feet'}, runway heading, contact Approach ${freq(US ? '132.4' : '127.9')}`); P(`${US ? 'Two thousand' : 'Four thousand'}, runway heading, Approach ${freq(US ? '132.4' : '127.9', true)}, ${c}`);
    } else {
      A(`${c}, continue approach, expect late landing clearance, ${this.wind()}`); P(pick([`Continue, ${c}`, `Continuing, ${c}`]));
    }
    return { cs, kind, lines: ex };
  }
}
