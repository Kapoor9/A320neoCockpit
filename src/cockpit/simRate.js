// Simulation speed: 1x, 2x, 5x or 7x, for the long middle of a flight. Only while the autopilot is flying: everything (the
// aircraft, its systems, the autopilot) takes 2, 5 or 7 ordinary steps in every picture, so it flies exactly as it would
// at normal speed. It comes back to 1x by itself when you are needed: the autopilot off, the top of the descent, the
// approach, low down. Keys: ] faster, [ slower.
const RATES = [1, 2, 5, 7], NM = 1852;
export class SimRate {
  constructor({ own }) {
    this.own = own; this.rate = 1; this.listen = new Set(); this.tod = null;
    addEventListener('keydown', (e) => { if (e.metaKey || e.ctrlKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName)) return; if (e.key === ']') this.step(1); else if (e.key === '[') this.step(-1); });
  }
  get rates() { return RATES; }
  step(d) { this.set(RATES[Math.max(0, Math.min(RATES.length - 1, RATES.indexOf(this.rate) + d))]); }
  // why it can't go faster just now, or null
  blocked() {
    const o = this.own, I = o.fm.info(), A = o.ap, ra = I.alt - (o.groundFt || 0);
    if (I.onGround) return 'in flight only, with the autopilot on';
    if (!A.apOn()) return 'engage the autopilot first (AP1)';
    if (['LOC', 'LOC*', 'ROLL OUT'].includes(A.lat) || ['G/S', 'G/S*', 'LAND', 'FLARE'].includes(A.vert)) return 'not on the approach';
    if (ra < 1500) return 'above 1,500 ft only'; if (o.nav.plan?.rw && o.nav.remaining() < 15 * NM) return 'not this close to the runway'; return null;
  }
  set(r) {
    if (r > 1) { const w = this.blocked(); if (w) { this.own.say(`Sim speed: ${w}.`); r = 1; } }
    if (r !== this.rate) { this.rate = r; this.told(); }
  }
  told() { for (const f of this.listen) f(this.rate); }
  // steps to take in this picture
  now() {
    if (this.rate === 1) return 1; const o = this.own, A = o.ap, w = this.blocked(); let why = w && (/autopilot/.test(w) ? 'autopilot off' : /approach|close/.test(w) ? 'approach' : 'low');
    // the top of the descent, once for every plan: still level (or climbing) when the path to the runway has come down to you
    const P = o.nav.plan; if (!why && P?.rw && this.tod !== P && !['DES', 'OP DES'].includes(A.vert) && !(A.vert === 'V/S' && o.fm.info().vs < -200)) { const pr = A.profile(o.nav), alt = o.fm.info().alt + (o.elev || 0); if (pr && alt > (P.dest.elev || 0) + 4000 && alt > pr.alt - 900) { this.tod = P; why = 'top of descent: set a lower altitude, then push the ALT knob'; } }
    if (why) { this.rate = 1; o.say(`Sim speed back to 1x: ${why}.`); this.told(); return 1; }
    return this.rate;
  }
}
