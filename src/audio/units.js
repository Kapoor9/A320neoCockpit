// Splits a message into the pieces the voice library holds. Fixed wording (outside the ‹markers›) is cut at its
// commas into whole phrases ("push back and start up approved,", "via"); marked parts are spoken word by word
// ("two", "niner", "right,"). Punctuation after a piece belongs to it and shapes how it was recorded (a comma
// rises and pauses, a full stop falls). Used both to build the library and to play it, so the two always agree.
export const unitKey = (x) => x.toLowerCase().replace(/\s+/g, ' ').trim();
const WHOLE = new Set(['london heathrow', 'tokyo narita', 'abu dhabi', 'kuala lumpur', 'new york', 'hong kong', 'air india', 'spice jet', 'akasa air',
  'express india', 'gulf air', 'air france', 'japan air', 'air china', 'speed bird', 'air canada', 'korean air', 'air arabia', 'air asia', 'qatar airways',
  'a three twenty', 'a three twenty one', 'triple seven', 'seven eight seven', 'a three fifty', 'seven three seven', 'a three eighty', 'a t r']);
export function units(text) {
  const out = [], re = /‹([^›]*)›|([^‹]+)/g; let m;
  const attach = (p) => { if (out.length) { out[out.length - 1].k += p; out[out.length - 1].t += p; } };
  while ((m = re.exec(text))) {
    if (m[1] != null) {
      const v = m[1].trim(); if (!v) continue;
      const words = WHOLE.has(unitKey(v)) ? [v] : v.split(/\s+/);
      words.forEach((w, i) => out.push({ k: unitKey(w), t: w, slot: true, joined: i > 0 }));
    } else {
      let s = m[2];
      const lead = s.match(/^\s*([,.?!]+)/); if (lead) { attach(lead[1][0]); s = s.slice(lead[0].length); }
      for (const piece of s.split(/(?<=[,.?!])\s+/)) { const p = piece.trim(); if (p) out.push({ k: unitKey(p), t: p, slot: false }); }
    }
  }
  return out;
}
