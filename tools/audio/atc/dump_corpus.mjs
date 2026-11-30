// radio text for the aviation part of the language model: every line the traffic generator and the controller logic
// can produce (pilots and controllers), with many callsigns, destinations and numbers
globalThis.sessionStorage = { s: {}, getItem(k) { return this.s[k] ?? null; }, setItem(k, v) { this.s[k] = v; } };
const P = await import('/home/claude/a320neocockpit/src/audio/atcPhrases.js'), B = await import('/home/claude/a320neocockpit/src/audio/atcBrain.js');
const out = new Set();
for (const flow of ['west', 'east']) { const g = new P.AtcGen(flow); for (let i = 0; i < 30000; i++) for (const e of [g.ground(), g.tower()]) for (const [, t] of e.lines) out.add(P.plain(t)); }
const AIRL = ['Indigo', 'Air India', 'Spice Jet', 'Akasa Air', 'Vistara', 'Emirates', 'Speedbird', 'Qatari', 'Lufthansa', 'Singapore', 'Etihad', 'Air France', 'United', 'Thai', 'Gulf Air', 'Saudia', 'Alliance', 'Express India', 'Japan Air', 'Air China', 'Cathay', 'Qantas', 'Turkish', 'Oman', 'Delta', 'American', 'Virgin', 'Air Asia', 'Fly Dubai', 'Air Arabia'];
const D = 'zero one two three four five six seven eight niner'.split(' '), dig = (n) => [...String(n)].map((c) => D[+c]).join(' ');
for (let i = 0; i < 6000; i++) {
  const b = new B.AtcBrain(new P.AtcGen(i % 2 ? 'west' : 'east'));
  b.f.cs = { display: 'x', say: P.S(AIRL[i % AIRL.length]) + ' ' + P.dig(String(1 + Math.floor(Math.random() * 9999))) };
  b.f.dest = ['Mumbai', 'Goa', 'Chennai', 'Dubai', 'London', 'Kolkata', 'Bengaluru', 'Hyderabad', 'Pune', 'Jaipur'][i % 10];
  b.run(() => { try { const v = b.vars(i % 2 ? 'ground' : 'tower', { ...b.clrVars(), route: b.gen.route(3).join(', '), hs: '', face: 'east', tail: 'west', stand: b.gen.stand(), want: P.rwy('28'), which: 'Tower', f: P.freq('118.7'), fix: 'squawk', item: 'squawk', next: '' });
    for (const list of Object.values(B.BANK)) for (const fn of list) { try { out.add(P.plain(fn(v))); } catch { /* needs other vars */ } } } catch { /* skip */ } });
}
console.log([...out].join('\n'));
