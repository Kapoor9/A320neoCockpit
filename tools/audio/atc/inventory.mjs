// Every piece any radio message can need, per speaker role, from a very large sample of generated messages plus every
// wording the controller has, filled with every kind of value. node inventory.mjs > inventory.json
globalThis.sessionStorage = { s: {}, getItem(k) { return this.s[k] ?? null; }, setItem(k, v) { this.s[k] = v; } };
const P = await import('../../../src/audio/atcPhrases.js');
const B = await import('../../../src/audio/atcBrain.js');
const { units } = await import('../../../src/audio/units.js');
const inv = { atc: new Map(), plt: new Map() };
const add = (role, text) => { for (const u of units(text)) if (!inv[role].has(u.k)) inv[role].set(u.k, u.t); };
// background chatter, both runway directions
for (const flow of ['west', 'east']) { const g = new P.AtcGen(flow); for (let i = 0; i < 60000; i++) for (const e of [g.ground(), g.tower()]) for (const [who, t] of e.lines) add(who, t); }
// the controller you talk to: every wording, many value combinations
const g = new P.AtcGen('west'), g2 = new P.AtcGen('east');
const AIRL = ['Indigo', 'Air India', 'Spice jet', 'Akasa Air', 'Express India', 'Allied', 'Vistara', 'Emirates', 'Qatari', 'Etihad', 'Speed bird', 'Lufthansa', 'Singapore', 'Thai', 'Gulf Air', 'Air France', 'Japan Air', 'Air China', 'Saudia', 'United', 'Virgin', 'American', 'Delta', 'Cathay', 'Qantas', 'Turkish', 'Oman', 'Kuwaiti', 'Air Canada', 'KLM', 'Swiss', 'Air Arabia', 'Air Asia', 'Shamrock', 'Iberia', 'Malaysian', 'Korean Air', 'Ethiopian', 'Kenya', 'Srilankan', 'Bangladesh', 'Nepal', 'Bhutan', 'Alliance', 'Star', 'Fly Dubai', 'Garuda', 'Philippine', 'Aeroflot', 'Finnair', 'Austrian', 'Brussels', 'Jet Airways', 'Go Air', 'Fly Big', 'Victor Tango'];
const NATO = 'Alpha Bravo Charlie Delta Echo Foxtrot Golf Hotel India Juliet Kilo Lima Mike November Oscar Papa Quebec Romeo Sierra Tango Uniform Victor Whiskey Xray Yankee Zulu'.split(' ');
const CITIES = ['Mumbai', 'Bengaluru', 'Bangalore', 'Chennai', 'Kolkata', 'Hyderabad', 'Goa', 'Pune', 'Ahmedabad', 'Jaipur', 'Lucknow', 'Srinagar', 'Guwahati', 'Kochi', 'Cochin', 'Amritsar', 'Chandigarh', 'Varanasi', 'Patna', 'Indore', 'Nagpur', 'Bhopal', 'Leh', 'Dehradun', 'Dubai', 'Doha', 'London', 'Heathrow', 'Frankfurt', 'Singapore', 'Bangkok', 'Kathmandu', 'Abu Dhabi', 'Riyadh', 'Paris', 'Tokyo', 'Colombo', 'Dhaka', 'Male', 'Muscat', 'Sharjah', 'Kuala Lumpur', 'Hong Kong', 'Istanbul', 'New York', 'Toronto'];
const pick = (a) => a[Math.floor(Math.random() * a.length)];
for (let i = 0; i < 25000; i++) {
  const b = new B.AtcBrain(i % 2 ? g : g2); const f = b.f;
  f.cs = { display: 'x', say: P.S(pick(AIRL)) + ' ' + P.dig(String(1 + Math.floor(Math.random() * 9999))) + (Math.random() < 0.1 ? ' ' + P.S(pick(NATO)) : '') };
  f.dest = pick(CITIES); f.greet = pick([null, 'morning', 'afternoon', 'evening', 'day', 'namaste']); f.face = pick(['east', 'west']);
  const [fx, n, l] = b.gen.sid(); f.sidSay = `${fx} ${P.dig(n)} ${l}`; f.alt = pick(['four thousand feet', 'six thousand feet', 'flight level one one zero', 'seven thousand feet']); f.sq = String(1000 + Math.floor(Math.random() * 6777));
  b.run(() => {
    const rt = b.gen.route(2 + (i % 3)).join(', '), hs = b.gen.twy();
    const extra = { ...b.clrVars(), route: rt, hs: Math.random() < 0.5 ? `, hold short of ${hs}` : '', face: f.face, tail: f.face === 'east' ? 'west' : 'east', stand: b.gen.stand(),
      want: P.rwy(pick(['09', '10', '11L', '11R', '27', '28', '29L', '29R'])), which: pick(['Departure', 'Ground', 'Tower']), f: P.freq(pick(['126.35', '121.8', '118.7'])),
      fix: pick([`squawk ${P.dig(f.sq)}`, `runway ${P.rwy('29R')}`, `facing ${f.face}`, `hold short ${hs}`, `destination ${P.S(f.dest)}`]), item: pick(['squawk', 'runway', 'hold short', 'destination', 'direction']),
      next: pick(['', ', report ready for start up', ', call for push and start', ', report ready', ', start up approved', ', report ready for push back']) };
    for (const [key, list] of Object.entries(B.BANK)) list.forEach((fn, j) => { f.used[key] = -1; const v = b.vars(i % 2 ? 'ground' : 'tower', extra); add('atc', fn(v)); if (key === 'sayAgain') return; });
    add('atc', pick(['I say again, ', '', 'Again, ']) + B.BANK.contact[0](b.vars('ground')));
  });
}
// every word that can fill a slot in what the controller says to you, in the forms it takes there (callsign words come
// before their number; places end a clause or the message); the background pilots need only what the sample has
const SLOT = [[[...'zero one two three four five six seven eight niner decimal left right'.split(' '), ...NATO], ['', ',', '.']], [AIRL, ['']], [CITIES, ['', ',', '.']]];
for (const [words, marks] of SLOT) for (const w of words) for (const p of marks) for (const u of units(P.S(w) + p)) if (!inv.atc.has(u.k)) inv.atc.set(u.k, u.t);
// background pilots: every letter and digit in every form (the letter of the day changes per session), and the airline,
// place and aircraft-type words their lines use
const PLT = [[[...'zero one two three four five six seven eight niner decimal left right'.split(' '), ...NATO], ['', ',', '.', '?']],
  [['Indigo', 'Air India', 'Spice jet', 'Akasa Air', 'Express India', 'Allied', 'Emirates', 'Qatari', 'Etihad', 'Speed bird', 'Lufthansa', 'Singapore', 'Thai', 'Gulf Air', 'Air France', 'Japan Air', 'Air China', 'Saudia', 'United', 'Virgin'], ['', ',']],
  [['Mumbai', 'Bengaluru', 'Chennai', 'Kolkata', 'Hyderabad', 'Goa', 'Pune', 'Ahmedabad', 'Jaipur', 'Lucknow', 'Srinagar', 'Guwahati', 'Kochi', 'Dubai', 'Doha', 'London Heathrow', 'Frankfurt', 'Singapore', 'Bangkok', 'Kathmandu', 'Abu Dhabi', 'Riyadh', 'Paris', 'Tokyo Narita', 'Beijing'], ['', ',']]];
for (const [words, marks] of PLT) for (const w of words) for (const p of marks) for (const u of units(P.S(w) + p)) if (!inv.plt.has(u.k)) inv.plt.set(u.k, u.t);
const out = {}; for (const r in inv) out[r] = Object.fromEntries([...inv[r]].sort());
console.log(JSON.stringify(out));
