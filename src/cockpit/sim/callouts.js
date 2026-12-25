// The aircraft's voice, from the owner's recordings (public/sounds/co_*.mp3), with the logic of the real computers:
//   FWC (flight warning computer): V1, radio height callouts, HUNDRED ABOVE / MINIMUM, RETARD, STALL + cricket,
//     DUAL INPUT, PRIORITY LEFT / RIGHT
//   FAC: SPEED SPEED SPEED (low energy)     GPWS: WHOOP WHOOP PULL UP (mode 1, sinking too fast near the ground)
// Voices only: the alarm tones (cavalry charge, chimes) are the aircraft's existing ones (audioEngine.js).
// One voice speaks at a time. Warnings cut the height callouts off; a callout that comes too late is dropped, not queued.
import { SPD } from '../../world/autopilot.js';
const HEIGHTS = [2500, 2000, 1000, 500, 400, 300, 200, 100, 90, 80, 70, 60, 50, 40, 30, 20, 10, 5];
const NAMES = ['v1', 'stall', 'cricket', 'speed', 'whoop', 'pull_up', 'priority_right', 'priority_left', 'dual_input', 'hundred_above', 'minimum', 'retard', ...HEIGHTS.map((h) => 'n' + h)];
const REARM = (h) => (h <= 50 ? 3 : h <= 100 ? 5 : h <= 500 ? 12 : 30);   // how far back above a height arms it again (ft): enough that it is not said twice for a wobble
const DH0 = 220;   // decision height (ft, radio) used for HUNDRED ABOVE and MINIMUM: a CAT I approach

export class Callouts {
  constructor(audio, sim, own) { this.a = audio; this.sim = sim; this.own = own; this.v = null; this.prio = 0; this.until = 0; this.ra = 0; this.done = new Set(); this.next = {}; this.log = []; this.load(); }
  async load() {
    const a = this.a, dir = new URL('../../../public/sounds/', import.meta.url).href;
    await Promise.all(NAMES.map(async (n) => { try { a.buffers.set('co_' + n, await a.ctx.decodeAudioData(await (await fetch(`${dir}co_${n}.mp3`)).arrayBuffer())); } catch (e) { console.warn('callout', n, e); } }));
  }
  // speak: prio 3 GPWS / stall, 2 speed, 1 callouts. Returns the length, or 0 if something more important is talking
  say(names, prio = 1, gain = 1) {
    const a = this.a, now = a.ctx.currentTime; names = [].concat(names).filter((n) => a.buffers.has('co_' + n)); if (!names.length) return 0;
    if (now < this.until && prio <= this.prio && !(prio === 1 && this.prio === 1 && this.until - now < 0.12)) return 0;
    if (now < this.until) for (const v of this.v || []) a.fadeOut(v, 0.02);
    let t = now + 0.01; this.v = []; for (const n of names) { this.v.push(a.play('co_' + n, { bus: 'warnings', gain, when: t })); t += a.buffers.get('co_' + n).duration; }
    this.prio = prio; this.until = t; this.log.push(names.join('+')); if (this.log.length > 60) this.log.shift(); return t - now;
  }
  effect(n, gain = 0.8) { if (this.a.buffers.has('co_' + n)) { this.a.play('co_' + n, { bus: 'warnings', gain }); this.log.push(n); } }   // over the voice
  every(key, sec, f) { const t = this.a.ctx.currentTime; if (t < (this.next[key] || 0)) return; if (f()) this.next[key] = t + sec; }
  update(S) {
    const N = S.nav, DH = S.fms?.dh ?? DH0; this.retard(S); if (!N || !S.elec.dcEss) return;
    const air = !N.onGround, ra = N.ra, fl = Math.round(N.flaps ?? 0), t = this.a.ctx.currentTime; let was = this.ra;
    // set down somewhere else (Start on final, a replay wound back): nothing has been said yet on this approach
    if (Math.abs(ra - was) > 100 + Math.abs(N.vs) / 60) { this.done.clear(); this.ret = null; this.low = []; this.v1 = false; this.flown = air && ra > 60; was = ra; }
    this.ra = ra;
    // ---- take-off
    if (N.onGround && N.gs < 60) { this.v1 = false; this.done.clear(); this.flown = false; }
    const tla = Math.max(...(S.tla || [0]));
    if (N.onGround && !this.v1 && !this.flown && tla > 30 && N.ias >= SPD.V1 - 1 && fl > 0) { this.v1 = true; this.say('v1'); }
    if (air && ra > 60) { this.flown = true; this.airT ??= t; } if (N.onGround) this.airT = null;
    if (air) for (const h of [...this.done]) { const H = h === 'min' ? DH : h === 'above' ? DH + 100 : h; if (ra > H + REARM(H)) this.done.delete(h); }   // back above a height, by a go-around, a balloon in the flare or a bounce: it is called again on the way down
    // ---- sidesticks
    const defl = (id) => { const v = this.sim.val(id); return Array.isArray(v) ? Math.hypot(v[0], v[1]) : 0; };
    if (air && defl('sidestick.capt') > 0.035 && defl('sidestick.fo') > 0.035) this.every('dual', 5, () => this.say('dual_input', 2));
    if (!air) return;
    const vs = N.vs, fm = this.own?.()?.fm;
    // ---- stall: past the critical angle of attack
    if (fm?.stall && ra > 20 && !fm.wow.some(Boolean) && fm.info().ias > 60) { this.every('stall', 1.15, () => this.say('stall', 3)); this.every('cricket', 0.96, () => (this.effect('cricket', 0.45), true)); }
    // ---- GPWS mode 1: rate of descent too high for the height (the outer 'pull up' boundary of the EGPWS)
    const sink = -vs; if (ra > 30 && ra < 2450 && sink > 1482 && ra < (sink < 1710 ? -1620 + 1.1133 * sink : -400 + 0.4 * sink) && !this.off('gpws.gpws228')) { this.every('pull', 1.35, () => this.say(['whoop', 'pull_up'], 3)); }
    // ---- low energy: slow, flaps 2 or more, between 100 and 2000 ft, thrust not at TOGA
    const vls = SPD.VLS[Math.min(4, fl)], dec = Math.max(0, -(N.fma?.acc ?? 0));
    if (fl >= 2 && ra > 100 && ra < 2000 && tla < 40 && this.flown && !N.fma?.athr?.includes('FLOOR') && N.ias < vls * 0.95 - 2 + dec * 4 && N.ias < vls + 2 && vs < 600) this.every('speed', 5, () => this.say('speed', 2));
    // ---- heights, only coming down
    if (vs > -30 && ra > 60) return;
    const cross = (h) => was > h && ra <= h;
    if (cross(DH + 100) && this.flown && !this.done.has('above')) { this.done.add('above'); this.say('hundred_above'); }
    if (cross(DH) && this.flown && !this.done.has('min')) { this.done.add('min'); this.say('minimum', 1.5); }
    for (const h of HEIGHTS) if (cross(h) && this.flown && !this.done.has(h)) { this.done.add(h);
        if (h === 20) { this.ret = 0; this.low = []; this.say('n20', 1.2); }        // then RETARD RETARD ... (below)
        else if (h <= 10) { if (this.ret != null) this.low?.push(h); else if (tla <= 1.5) this.say('n' + h, 1.2); }                                      // TEN and FIVE wait for the levers
        else this.say('n' + h, h <= 50 ? 1.1 : 1); break; }
    if (ra > 60) this.ret = null;
  }
  // from 20 ft: RETARD at least twice, and again and again until the thrust levers are at idle; only then TEN and FIVE
  retard(S) {
    const N = S.nav, t = this.a.ctx.currentTime, tla = Math.max(...(S.tla || [0])); if (this.ret == null || !N || t < this.until) return; if (N.ra > 80) { this.ret = null; return; }
    if (tla > 38 || (N.onGround && N.gs < 60)) { this.ret = null; return; }        // go-around, or slowed down
    if (this.ret < 2 || tla > 1.5) { if (this.say('retard', 1.2)) this.ret++; return; }
    if (N.onGround || !this.low.length) { if (N.onGround) this.ret = null; return; }
    const h = this.low.shift(); if (this.low.length && N.ra < 3) return; this.say('n' + h, 1.2);
  }
  off(id) { const v = this.sim.val(id); return v === false && this.sim.get(id)?.def.init === true; }
}
