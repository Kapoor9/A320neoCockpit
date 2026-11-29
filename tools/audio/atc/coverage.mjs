// Coverage test: everything the radio can say must be in the voice library. Simulates many complete flights through
// the controller (all kinds of calls, wrong readbacks, say again, the controller's own calls) and fresh background
// chatter, and lists any piece the inventory lacks. node coverage.mjs inventory.json
import fs from 'fs';
globalThis.sessionStorage = { s: {}, getItem(k) { return this.s[k] ?? null; }, setItem(k, v) { this.s[k] = v; } };
const P = await import('../../../src/audio/atcPhrases.js'), B = await import('../../../src/audio/atcBrain.js'), { units } = await import('../../../src/audio/units.js');
const inv = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const has = (role, k) => { const bare = k.replace(/[,.?!]+$/, ''); return [k, bare + ',', bare + '.', bare].some((c) => c in inv[role]) || (bare.includes(' ') && bare.split(' ').every((w) => w in inv[role] || w + ',' in inv[role])); };
const miss = new Map(); let msgs = 0;
const check = (role, text) => { msgs++; for (const u of units(text)) if (!has(role, u.k)) miss.set(role + ':' + u.k, (miss.get(role + ':' + u.k) || 0) + 1); };
for (const flow of ['west', 'east']) { const g = new P.AtcGen(flow); for (let i = 0; i < 50000; i++) for (const e of [g.ground(), g.tower()]) for (const [who, t] of e.lines) check(who, t); }
const AIRL = ['Indigo', 'Air India', 'Spice jet', 'Akasa', 'Emirates', 'Speedbird', 'Lufthansa', 'Qatari', 'Vistara', 'United'];
const CALLS = {
  ground: ['radio check', 'request clearance to {city}', 'request clearance', '{city}', 'request start up', 'request push back', 'ready for push and start', 'request taxi', 'ready', 'request runway 28', 'request runway 11', 'say tower frequency', 'request qnh', 'request time check', 'say again', 'roger', 'wilco', 'vacated runway 28 via november 4', 'request taxi back to stand', 'mayday mayday mayday engine fire', 'good day', 'blah blah weird words here about catering trucks', 'request takeoff', 'ready for departure'],
  tower: ['holding point runway 29 right ready for departure', 'lined up ready', 'request take off', 'rejecting take off', 'say again', 'radio check', 'request taxi', 'good day', 'line up and wait runway 29 right', 'cleared for take off runway 29 right'],
};
const CITY = ['Mumbai', 'Goa', 'Dubai', 'London', 'Chennai', 'Kathmandu'];
for (let i = 0; i < 4000; i++) {
  const b = new B.AtcBrain(new P.AtcGen(i % 2 ? 'west' : 'east')); const cs = AIRL[i % AIRL.length] + ' ' + (100 + (i * 37) % 9000);
  const ctx = { engines: i % 3 ? 2 : 0, thrustTO: false };
  const say = (stn, t) => { const r = b.handle(t, stn, ctx); if (r?.say) check('atc', r.say); };
  say('ground', `delhi ground ${cs} good ${['morning', 'evening', 'afternoon'][i % 3]}`);
  for (let k = 0; k < 14; k++) {
    const stn = k > 9 ? 'tower' : 'ground', list = CALLS[stn]; let t = list[(i * 7 + k * 3) % list.length].replace('{city}', CITY[(i + k) % CITY.length]);
    if (b.f.pending && k % 2) t = k % 4 === 1 ? b.goodReadback() : 'squawk 1234 runway 27 ' + cs;
    say(stn, `${cs} ${t}`);
    for (let n = 0; n < 3; n++) { b.f.timers.forEach((x) => (x.at -= 60000)); const p = b.tick({ ...ctx, thrustTO: k === 12 }); if (p?.say) check('atc', p.say); }
  }
}
console.log(msgs, 'messages checked;', miss.size, 'missing pieces');
for (const [k, n] of [...miss].sort((a, b) => b[1] - a[1]).slice(0, 40)) console.log('  ', n, k);
