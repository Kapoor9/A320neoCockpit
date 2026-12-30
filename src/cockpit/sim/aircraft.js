// The rest of the aircraft behind the switches: flight control computers and their laws, air data and inertial sources,
// generator disconnects and the RAM air turbine, cabin air and pressure, autobrake, calls, recorders, the interphone and
// navigation-aid idents, chronometers and the small lights. Each switch does what it does in the A320; where the real
// effect cannot be seen or heard from the cockpit, its light, display or the crew's message is right.
import { nearestAids } from '../nd.js';
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), approach = (v, t, r, dt) => v + (t - v) * Math.min(1, r * dt), D2R = Math.PI / 180;
const MORSE = { A: '.-', B: '-...', C: '-.-.', D: '-..', E: '.', F: '..-.', G: '--.', H: '....', I: '..', J: '.---', K: '-.-', L: '.-..', M: '--', N: '-.', O: '---', P: '.--.', Q: '--.-', R: '.-.', S: '...', T: '-', U: '..-', V: '...-', W: '.--', X: '-..-', Y: '-.--', Z: '--..', 0: '-----', 1: '.----', 2: '..---', 3: '...--', 4: '....-', 5: '.....', 6: '-....', 7: '--...', 8: '---..', 9: '----.' };

export class Aircraft {
  constructor(sys) {
    this.sys = sys; this.sim = sys.sim; const S = sys.s;
    Object.assign(S, { law: 'normal', idg: [true, true], rat: { out: false, gen: false }, press: { alt: 0, vs: 0, dp: 0, valve: 1, man: false }, zone: [22, 22, 22], chrono: [null, null], calls: {}, lts: {}, cargoAgent: [false, false], spd: {}, dmc: [true, true], pages: {}, abrk: null });
    this.ch = [{ t: 0, on: false, show: false }, { t: 0, on: false, show: false }]; this.later = []; this.held = {};
  }
  v(id) { return this.sim.val(id); }
  say(m) { this.sys.own?.say?.(m); }
  after(sec, f) { this.later.push([this.sys.t + sec, f]); }
  get S() { return this.sys.s; }
  lit(id, sec) { this.S.lts[id] = this.sys.t + sec; }
  reset() { const S = this.S; S.idg = [true, true]; S.rat = { out: false, gen: false }; S.masks = false; S.cargoAgent = [false, false]; S.press.alt = this.field(); S.press.vs = 0; this.crank = null; }
  field() { return this.sys.own?.elev ?? 0; }

  // ------------------------------------------------------------------ keys
  event(c, ev) {
    const S = this.S, E = S.elec, id = c.id, t = this.sys.t, dc = E.dcEss; if (ev !== 'down' && ev !== 'change') return;
    const m = (re) => re.exec(id); let r;
    if (ev === 'down') {
      if ((r = m(/^elec\.idg(\d)$/))) { const k = +r[1] - 1; if (dc && S.idg[k]) { S.idg[k] = false; this.say(`IDG ${k + 1} disconnected: generator ${k + 1} is lost until the engineers reconnect it on the ground.`); } }
      else if (id === 'hyd.ratManOn') { if (dc || S.nav?.gs > 60) { S.rat.out = true; this.say('RAM air turbine out: it drives the blue hydraulic system above about 100 kt.'); } }
      else if (id === 'emerElec.emerManOn') { S.rat.out = S.rat.gen = true; this.say('RAT & EMER GEN: the emergency generator feeds the essential buses in flight.'); }
      else if (id === 'emerElec.emerGenTest') this.lit('emerElec.ratEmerGen', 4);
      else if ((r = m(/^glareSide(-?1)\.chrono$/))) { const C = this.ch[r[1] === '1' ? 1 : 0]; if (!C.show) { C.show = C.on = true; C.t = 0; } else if (C.on) C.on = false; else C.show = false; }
      else if ((r = m(/^callsWiper\.(call(MECH|ALL|FWD|AFT)|emerCall)$/))) this.call(r[1]);
      else if ((r = m(/^(callsWiper|wiperR)\.rainRplnt$/))) { const k = r[1] === 'wiperR' ? 1 : 0, W = globalThis.__rainRepel || (globalThis.__rainRepel = [0, 0]); if (dc) { W[k] = performance.now() / 1000 + 45; this.say('Rain repellent sprayed: water beads and runs off that windshield for a while (only in heavy rain).'); } }
      else if (id === 'evac.hornShutOff') { S.evacHornOff = true; S.warnAck.add('EVAC'); }
      else if (id === 'oxygen.maskManOn') { if (dc) { S.masks = true; this.say('Passenger oxygen masks released.'); } }
      else if (id === 'maint.oxyTmrReset') { if (S.masks) { S.masks = false; this.say('Oxygen timer reset, masks stowed.'); } this.lit(id, 2); }
      else if ((r = m(/^cargoSmoke\.cargoDisch(\d)$/))) { if (dc && !S.cargoAgent[+r[1] - 1]) { S.cargoAgent[+r[1] - 1] = true; this.say(`Extinguisher bottle discharged into the ${r[1] === '1' ? 'forward' : 'aft'} hold.`); } }
      else if (id === 'rcdr.cvrTest') { if (E.ac) { this.lit(id, 1.5); this.say('Voice recorder test: all four channels good.'); } }
      else if (id === 'rcdr.cvrErase') this.say(S.nav?.onGround && this.v('parkBrake.handle') ? 'Voice recorder erased.' : 'Voice recorder: it can only be erased on the ground with the parking brake set.');
      else if (id === 'elt.eltTest') { this.lit(id, 3); this.say(this.v('elt.eltSw') === 0 ? 'Emergency transmitter reset.' : 'Emergency transmitter self test passed.'); }
      else if (id === 'audio.apuExtTest') { if (dc && S.nav?.onGround) { this.lit(id, 3); this.after(3, () => { this.S.apuExt = true; }); } }
      else if (id === 'audio.apuExtReset') { S.apuExt = false; }
      else if (id === 'maint.cvrHeadset') this.lit(id, 1);
      else if ((r = m(/^data\.dl(NEXT|PREV|SEL CTL)$/))) { S.dl = r[1] === 'SEL CTL' ? { ...(S.dl || { i: 0 }), sel: !S.dl?.sel } : { ...(S.dl || { i: 0 }), i: ((S.dl?.i ?? 0) + (r[1] === 'NEXT' ? 1 : 7)) % 8 }; }
      else if (id === 'floodLt1.aidsPrint') { const N = S.nav, e = S.eng; if (E.ac) this.say(`AIDS report printed: N1 ${e[0].n1.toFixed(1)} / ${e[1].n1.toFixed(1)} %, EGT ${Math.round(e[0].egt)} / ${Math.round(e[1].egt)} °C, ${Math.round(N?.ias ?? 0)} kt, ${Math.round((N?.alt ?? 0) + this.field())} ft.`); }
      else if (id === 'floodLt1.dfdrEvent') this.say('Event marked on the flight data recorder.');
      else if (id === 'atc.ident') { if (E.ac && this.v('atc.xpdrMode') > 0) { S.identT = t; } }
      else if (id === 'ecamCP.EMERCANC') { for (const q of S.warnings) S.warnAck.add(q.text); S.ap.cont = false; this.sys.sound?.apWarning?.(false); }
      else if (id === 'FCU.metric') S.metric = !S.metric;
      else if ((r = m(/^lighting(-?1)\.pfdNdXfr/))) { const k = r[1] === '1' ? 1 : 0; S.xfr = S.xfr || [false, false]; S.xfr[k] = !S.xfr[k]; }
      else if ((r = m(/^lighting(-?1)\.pullUp/))) { S.gsCancel = t; }
      else if ((r = m(/^(acp|acpPed|acpPed#2)\.(acpR|r)eset$/))) { S.calls = {}; for (const n of ['VHF 1', 'VHF 2', 'VHF 3', 'HF 1', 'HF 2', 'INT', 'CAB']) { const k = this.sim.get(`${r[1]}.${r[1] === 'acp' ? 'acpT' : 'tx'}${n}`); if (k?.value) this.sim.set(k, false); } }
      else if (id === 'cockpitDoor.doorVideoPed') { if (E.ac && this.v('paVideo.doorVideo')) { this.lit(id, 6); this.say('Door camera: nobody at the cockpit door.'); } }
      else if ((r = m(/^glareSide(-?1)\.hudDeclutter$/))) S.hudDecl = !S.hudDecl;
    } else {
      if ((r = m(/^(acp|acpPed|acpPed#2)\.(acpI|i)ntRad$/))) { const A = this.sys.atc; if (c.value === 2 && !this.held.ptt) { this.held.ptt = true; A?.pttDown?.(); } else if (c.value !== 2 && this.held.ptt) { this.held.ptt = false; A?.pttUp?.(); } }   // INT / RAD held to RAD: transmits, like the sidestick trigger
      if (/^(fltCtl[12]|adirs\.(adr|ir)\d)/.test(id)) this.laws();
      else if (id === 'elt.eltSw' && c.value === 0) this.say('Emergency locator transmitter ON: it calls on 121.5 and 406 MHz.');
      else if (/^(paVideo\.paKey|acp\.acpPAkey|acpPed(#2)?\.paKey)$/.test(id) && c.value) this.say('PA selected: SPACE now speaks to the cabin.');
      else if (id === 'FCU.EXPED' && S.nav && S.nav.onGround && c.value) { c.value = false; this.sim.visual(c); }
      else if ((r = m(/^rmp(\d)\.nav$/)) && !c.value) for (const k of ['navVOR', 'navILS', 'navMLS', 'navADF', 'navBFO']) { const x = this.sim.get(`rmp${r[1]}.${k}`); if (x?.value) { x.value = false; this.sim.visual(x); } }
      else if ((r = m(/^rmp(\d)\.nav(VOR|ILS|MLS|ADF|BFO)$/)) && c.value && !this.v(`rmp${r[1]}.nav`)) { c.value = false; this.sim.visual(c); this.say('Press NAV first (under its guard): radio navigation from the RMP is only a back-up.'); }
    }
  }
  call(k) {   // ground horn or cabin chime; somebody answers after a few seconds
    const S = this.S, E = S.elec; if (!E.dcEss) return; const snd = this.sys.sound, chime = (n = 0) => { snd?.audio?.signsChime?.(); if (n) setTimeout(() => chime(n - 1), 700); };
    if (k === 'callMECH') { this.say('External horn sounded for the ground engineer.'); if (S.nav?.onGround && S.nav.gs < 3) this.after(5, () => { this.S.calls.MECH = this.sys.t; this.say('Ground engineer: "Cockpit from ground, go ahead."'); chime(); }); return; }
    chime(k === 'emerCall' ? 2 : 0); if (k === 'emerCall') { S.emerCall = this.sys.t; this.say('Emergency call to the cabin.'); } const who = { callFWD: 'Forward cabin', callAFT: 'Aft cabin', callALL: 'Purser', emerCall: 'Purser' }[k];
    this.after(k === 'emerCall' ? 2.5 : 4.5, () => { this.S.calls.ATT = this.sys.t; this.say(`${who}: "${k === 'emerCall' ? 'Yes captain, what is happening?' : 'Cabin here, go ahead captain.'}"`); chime(); });
  }

  // ------------------------------------------------------------------ flight control laws from what is left running
  laws() {
    const S = this.S, on = (id) => this.v(id) !== false, E = S.elec, n = (L) => L.filter(Boolean).length, hyd = S.hyd.G > 1450 || S.hyd.B > 1450 || S.hyd.Y > 1450;
    const elac = n([on('fltCtl1.ELAC1') && E.dcEss, on('fltCtl2.ELAC2') && (E.dc2 || E.dcEss)]), sec = [on('fltCtl1.SEC1') && E.dcEss, on('fltCtl2.SEC2') && E.dc2, on('fltCtl2.SEC3') && E.dc2], fac = [on('fltCtl1.FAC1') && E.acEss, on('fltCtl2.FAC2') && E.ac2], secs = n(sec);
    const ir = [1, 2, 3].map((k) => { const i = [0, 2, 1][k - 1]; return on('adirs.ir' + k) && S.adirs[i]?.aligned; }), adr = [1, 2, 3].map((k) => { const i = [0, 2, 1][k - 1]; return on('adirs.adr' + k) && S.adirs[i]?.mode > 0; });
    S.fc = { elac: [on('fltCtl1.ELAC1'), on('fltCtl2.ELAC2')], sec: [on('fltCtl1.SEC1'), on('fltCtl2.SEC2'), on('fltCtl2.SEC3')], fac }; S.irOk = ir; S.adrOk = adr;
    let law = 'normal'; const air = S.nav && !S.nav.onGround;
    if (elac === 0 && secs === 0) law = 'mech'; else if (n(ir) === 0) law = 'direct'; else if (elac === 0 && !(sec[0] || sec[1])) law = 'direct'; else if (elac === 0 || n(fac) === 0 || n(adr) < 2 || n(ir) < 2) law = 'alternate';
    if (!hyd && air) law = 'mech'; if (!air && law !== 'mech' && n(ir) === 0) law = 'normal';   // (on the ground before the alignment: ground mode anyway)
    if (law === 'alternate' && air && S.nav.gearLever) law = 'direct';                             // gear down in alternate law: direct law
    if (law !== S.law && air) this.say({ normal: 'Flight controls: normal law.', alternate: 'Flight controls: ALTERNATE LAW. No stall or bank protection.', direct: 'Flight controls: DIRECT LAW. Use the pitch trim wheel.', mech: 'MECHANICAL BACK-UP: pitch trim wheel and rudder only.' }[law]);
    S.law = law; const fm = this.sys.own?.fm; if (fm) { fm.law = law; fm.yawDamper = n(fac) > 0; fm.secs = secs / 3; fm.gndSplOk = !!(sec[0] || sec[2]); }
    if (law !== 'normal' && (n(fac) === 0 || n(ir) < 2 || n(adr) < 2 || elac === 0)) this.sys.own?.ap?.apOn?.() && this.sys.own.ap.disconnect('Autopilot off: it needs the flight control computers.');
  }

  // ------------------------------------------------------------------ ten times a second, after the main systems
  tick(dt) {
    const S = this.S, E = S.elec, sim = this.sim, t = this.sys.t, N = S.nav, own = this.sys.own, air = !!N && !N.onGround;
    this.later = this.later.filter(([at, f]) => { if (t < at) return true; f(); return false; });
    if ((this._law = (this._law || 0) + dt) > 0.5) { this._law = 0; this.laws(); }
    // ---- trim wheels turn with the automatic trim; in direct law and mechanical back-up they are yours
    const w = sim.get('trim.wheel1'), fm = own?.fm; if (w && fm) { const deg = -fm.ih / D2R; if (air && (S.law === 'direct' || S.law === 'mech')) { if (this.wh != null && Math.abs(w.value - this.wh) > 0.01) fm.ih = clamp(-w.value * D2R, -13.5 * D2R, 4 * D2R); } else if (air && Math.abs(deg - w.value) > 0.05) { for (const k of [1, 2]) { const o = sim.get('trim.wheel' + k); if (o) { o.value = Math.round(deg * 20) / 20; sim.visual(o); } } } this.wh = w.value; S.pitchTrimDeg = w.value; }
    if (fm) { fm.rudTrim = S.rudTrim; }
    // ---- chronometers on the NDs
    this.ch.forEach((C, i) => { if (C.on) C.t += dt; const s = Math.floor(C.t); S.chrono[i] = C.show ? (s >= 3600 ? `${Math.floor(s / 3600)}H${String(Math.floor(s / 60) % 60).padStart(2, '0')}'` : `${String(Math.floor(s / 60)).padStart(2, '0')}'${String(s % 60).padStart(2, '0')}"`) : null; });
    // ---- cabin temperature: each zone drifts towards its knob (18-30 °C) when a pack runs, else towards the outside air
    const packs = (S.packs || []).filter(Boolean).length, alt = air ? N.alt + this.field() : this.field(), oat = 24 - alt / 500, ram = this.v('airCond.ramAir'), flow = [0.8, 1, 1.2][this.v('airCond.packFlow') ?? 1], hot = this.v('airCond.hotAir');
    ['tCkpt', 'tFwd', 'tAft'].forEach((k, i) => { const want = packs && !ram ? 18 + 12 * (this.v('airCond.' + k) ?? 0.5) : null, all = 18 + 12 * Math.min(this.v('airCond.tCkpt'), this.v('airCond.tFwd'), this.v('airCond.tAft')); S.zone[i] = approach(S.zone[i], want === null ? clamp(oat, 5, 38) : hot ? want : all, want === null ? 0.002 : 0.012 * flow, dt); });
    S.airK = (packs || !air ? 1 : 0.55) * (packs ? [0.86, 1, 1.18][this.v('airCond.packFlow') ?? 1] : 1) * (this.v('vent.cabFans') === false ? 0.85 : 1) * (this.v('vent.blower') === false ? 1.08 : 1) * (this.v('vent.extract') === false ? 0.94 : 1);   // how loud the ventilation is
    // ---- cabin pressure: automatic schedule to 8000 ft at the ceiling, the landing field on the way down; or by hand
    const P = S.press, le = this.v('cabPress.ldgElev') ?? 0, man = this.v('cabPress.modeSel') === false, dest = le > 0.03 ? -2000 + le * 16000 : own?.nav?.plan?.dest?.elev ?? this.field(); P.ldg = dest; P.ldgAuto = le <= 0.03; P.man = man;
    if (!air) { P.vs = 0; P.alt = approach(P.alt, alt, 0.5, dt); P.valve = 1; }
    else if (this.v('cabPress.ditching')) { P.valve = 0; P.vs = 0; }
    else { const isa = (h) => 14.696 * Math.pow(1 - h / 145442, 5.2559); let vs;
      if (man) { const k = this.v('cabPress.manVs'); this.manV = clamp((this.manV ?? 0) + (k === 0 ? 1 : k === 2 ? -1 : 0) * 500 * dt, -2500, 2500); vs = this.manV; } else { this.manV = 0; const sched = clamp(Math.max(dest, Math.max(0, alt - 1500) * 0.205), dest, 8000), cl = N.vs > 300 ? sched : N.vs < -300 ? Math.min(P.alt, Math.max(dest - 100, alt * 0.205)) : sched; vs = clamp((cl - P.alt) * 2.2, -750, 1000); }
      if (ram || !packs) vs = clamp((alt - P.alt) * 1.2, -4000, packs ? 1500 : 900); P.vs = approach(P.vs, vs, 0.8, dt); P.alt = Math.min(P.alt + P.vs * dt / 60, Math.max(alt, P.alt - 1)); const dp = isa(P.alt) - isa(alt); if (dp > 8.6) P.alt += 40 * dt; P.valve = clamp(0.12 + Math.abs(vs) / 4000, 0, 1); P.dp = dp; }
    if (!air) P.dp = 0; if (air && P.alt > 14000 && !S.masks) { S.masks = true; this.say('Cabin altitude above 14 000 ft: passenger oxygen masks released.'); }
    // ---- emergency generator, RAT
    if (S.rat.out && (N?.ias ?? 0) > 100) S.hyd.B = Math.max(S.hyd.B, 2500); S.rat.on = S.rat.gen && (N?.ias ?? 0) > 100 && air;
    // ---- engine cranked by hand: ENG MODE to CRANK, MAN START on: the starter turns the core, no fuel
    S.eng.forEach((e, k) => { const go = this.v('engPanel.mode') === 0 && this.v('engMan.manStart' + (k + 1)) && !e.running && !e.starting && (S.apu.bleed || S.eng[1 - k].running); e.crank = go; if (go) { e.startValve = true; e.n2 = approach(e.n2, 24, 0.09, dt); e.n1 = approach(e.n1, 3, 0.06, dt); e.oilP = approach(e.oilP, 28, 0.3, dt); } else if (this.crank?.[k]) e.startValve = false; }); this.crank = S.eng.map((e) => e.crank);
    for (const k of [0, 1]) if (this.v('audio.fadecGnd' + (k + 1)) && E.dcEss) S.eng[k].fadec = true;
    // ---- autobrake: armed, it brakes from ground spoiler extension at a steady deceleration (MAX: rejected take-off, everything)
    const ab = this.v('gearBrake.abrkLO') ? 'LO' : this.v('gearBrake.abrkMED') ? 'MED' : this.v('gearBrake.abrkMAX') ? 'MAX' : null; S.autobrk = ab;
    if (own && N) { const act = ab && N.onGround && fm?.gndSpl > 0.5 && (ab !== 'MAX' || this.abGo || N.gs > 72) && N.gs > 1; if (act && !this.abGo) this.abT = t; this.abGo = act;
      const drop = () => { for (const k of ['abrkLO', 'abrkMED', 'abrkMAX']) { const c = sim.get('gearBrake.' + k); if (c?.value) sim.set(c, false); } this.abGo = false; own.autoBrake = 0; S.decel = false; };
      if (act && N.gs <= 60) { drop(); this.say('Autobrake off at 60 knots: braking is yours (Shift).'); }   // LO, MED or MAX alike
      else if (act && ((own.shiftDown && !own.shiftUsed && own.brake > 0.35))) { drop(); this.say('Autobrake off: you are braking.'); }
      else if (act && t - this.abT > (ab === 'LO' ? 4 : ab === 'MED' ? 2 : 0)) { const want = { LO: 1.7, MED: 3.0, MAX: 9 }[ab], dec = Math.max(0, -(fm.fs?.[0] ?? 0)); own.autoBrake = clamp((own.autoBrake ?? 0.1) + (want - dec) * 0.35 * dt, 0, 1); if (ab === 'MAX') own.autoBrake = 1; S.decel = dec > want * 0.8 || ab === 'MAX' && dec > 2.6; } else { own.autoBrake = 0; S.decel = false; } }
    // ---- pull up / glideslope lights
    const co = this.sys.sound?.co, L = N?.fma?.ils, now = co?.a?.ctx?.currentTime ?? 0; S.pullUp = !!(co && co.v && co.prio === 3 && now < co.until); S.gsLow = !!(air && L && N.ra < 1000 && N.ra > 30 && L.gsDots < -1.5 && L.along > 0 && N.gear > 0.5 && this.v('gpws.gpws352') !== false && t - (S.gsCancel ?? -99) > 60);
    // ---- PFD / ND transfer, DMC and ECAM switching, air data and attitude sources: what each screen shows
    const x = S.xfr || [false, false], ecam = this.v('switching.sw3'); S.show = { PFD1: x[0] ? 'ND1' : 'PFD1', ND1: ecam === 0 ? 'SD' : x[0] ? 'PFD1' : 'ND1', PFD2: x[1] ? 'ND2' : 'PFD2', ND2: ecam === 2 ? 'SD' : x[1] ? 'PFD2' : 'ND2' };
    const src = (sw, i) => { const p = this.v('switching.' + sw); return i === 0 ? (p === 0 ? 2 : 0) : p === 2 ? 2 : 1; };
    S.att = [0, 1].map((i) => !!S.irOk?.[src('sw0', i)]); S.air = [0, 1].map((i) => !!S.adrOk?.[src('sw1', i)] || !air && S.adrOk?.some(Boolean));
    { const p = this.v('switching.sw2'); if (p !== this._dmc) { if (this._dmc !== undefined) this.dmcT = t; this._dmc = p; } S.dmcBlank = t - (this.dmcT ?? -99) < 1.2 ? (p === 0 ? [true, false] : p === 2 ? [false, true] : [true, true]) : null; }
    S.cont = [this.v('readL.readLt') ?? 0, this.v('readR.readLt') ?? 0];
    this.idents(E);
  }

  // ------------------------------------------------------------------ morse of the beacons and the ILS, when an ACP listens to them
  idents(E) {
    const snd = this.sys.sound, a = snd?.audio, c = a?.ctx; if (!c || c.state !== 'running' || !a.bus || !E.dcEss) return; const nav = this.sys.own?.nav; if (!nav) return;
    const near = nearestAids(nav.lat, nav.lon), sw = this.v('audio.audioSw'), list = []; const add = (k, id, f = 1020) => { let vol = 0; for (const [p, pre] of [['acpPed', 'rx'], ['acpPed#2', 'rx'], ['acp', 'acpR']]) { if (p === 'acp' && sw === 1) continue; if (p !== 'acp' && this.v(p + '.voice')) continue; const r = this.v(`${p}.${pre}${k}`); if (r?.on) vol = Math.max(vol, r.vol); } if (vol && id) list.push([k, id, f, vol]); };
    add('VOR 1', near.vor?.[0]?.id); add('VOR 2', near.vor?.[1]?.id); add('ADF 1', near.ndb?.[0]?.id); add('ADF 2', near.ndb?.[1]?.id); const N = this.S.nav, il = N?.fma?.ils; add('ILS', il ? 'I' + (il.apt || '').slice(-3) : null); add('MKR', il && il.along > 0 && (Math.abs(il.along - 7200) < 500 ? 'TTTT' : Math.abs(il.along - 1050) < 150 ? 'AAA' : null), il?.along > 3000 ? 400 : 1300);
    // HF: the hiss, crackle and wandering whistles of short wave, as loud as its knob
    let hf = 0; for (const [p, pre] of [['acpPed', 'rx'], ['acpPed#2', 'rx']]) for (const n of ['HF 1', 'HF 2']) { const r = this.v(`${p}.${pre}${n}`); if (r?.on) hf = Math.max(hf, r.vol); }
    if (hf && !this.hf) { const n = c.createBuffer(1, c.sampleRate * 4, c.sampleRate), d = n.getChannelData(0); let k = 0; for (let i = 0; i < d.length; i++) { if (Math.random() < 0.0004) k = 1; k *= 0.9985; d[i] = (Math.random() * 2 - 1) * (0.35 + 0.9 * k); } const s = c.createBufferSource(), b = c.createBiquadFilter(), g = c.createGain(); s.buffer = n; s.loop = true; b.type = 'bandpass'; b.frequency.value = 1300; b.Q.value = 0.7; g.gain.value = 0; s.connect(b).connect(g).connect(a.bus.chimes); s.start(); this.hf = g; }
    if (this.hf) this.hf.gain.setTargetAtTime(hf * 0.09 * (0.7 + 0.3 * Math.sin(this.sys.t * 0.7)), c.currentTime, 0.2);
    const now = c.currentTime; this.mo ??= {}; for (const [k, id, f, vol] of list) { if (now < (this.mo[k] ?? 0)) continue; let t = now + 0.05; const u = 0.085, o = c.createOscillator(), g = c.createGain(); o.frequency.value = f; g.gain.value = 0; for (const ch of id) { for (const s of MORSE[ch] || '') { const d = s === '.' ? u : 3 * u; g.gain.setTargetAtTime(0.05 * vol, t, 0.004); g.gain.setTargetAtTime(0, t + d, 0.004); t += d + u; } t += 2 * u; } o.connect(g).connect(a.bus.chimes); o.start(now); o.stop(t + 0.1); this.mo[k] = t + (k === 'MKR' ? 0.2 : 5); }
  }

  // ------------------------------------------------------------------ lights, after the general rules
  lights(setL, flash) {
    const S = this.S, E = S.elec, t = this.sys.t, on = (id) => t < (S.lts[id] ?? 0), v = (id) => this.v(id), air = S.nav && !S.nav.onGround;
    for (const id of ['emerElec.ratEmerGen', 'rcdr.cvrTest', 'elt.eltTest', 'maint.cvrHeadset', 'maint.oxyTmrReset', 'cockpitDoor.doorVideoPed']) setL(id, on(id), on(id));
    setL('emerElec.ratEmerGen', on('emerElec.ratEmerGen') || (air && !E.ac && !S.rat.on), on('emerElec.ratEmerGen'));
    for (const k of [1, 2]) { setL('elec.idg' + k, !S.idg[k - 1] && S.eng[k - 1].running, !S.idg[k - 1] && S.eng[k - 1].running); setL(`cargoSmoke.cargoDisch${k}`, S.cargoAgent[k - 1], S.cargoTest || S.cargoAgent[k - 1]); }
    const F = S.fc; if (F) { for (const [id, ok] of [['fltCtl1.ELAC1', E.dcEss], ['fltCtl2.ELAC2', E.dc2 || E.dcEss], ['fltCtl1.SEC1', E.dcEss], ['fltCtl2.SEC2', E.dc2], ['fltCtl2.SEC3', E.dc2], ['fltCtl1.FAC1', E.acEss], ['fltCtl2.FAC2', E.ac2]]) setL(id, v(id) && !ok, !v(id)); }
    for (const k of [1, 2, 3]) { setL('adirs.adr' + k, false, !v('adirs.adr' + k)); }
    setL('elt.eltSw', false, v('elt.eltSw') === 0); setL('audio.apuExtTest', on('audio.apuExtTest') || S.apuExt, on('audio.apuExtTest') || S.apuExt);
    const att = t - (S.calls.ATT ?? -99) < 20 && flash, mech = t - (S.calls.MECH ?? -99) < 20 && flash;
    for (const [p, tx] of [['acp', 'acpT'], ['acpPed', 'tx'], ['acpPed#2', 'tx']]) { const g = (n, x) => { const c = this.sim.get(`${p}.${tx}${n}`); if (c && x) c.lights.top = 1; }; g('CAB', att); g('INT', mech); }
    if (t - (S.emerCall ?? -99) < 12) setL('callsWiper.emerCall', flash, flash);
    for (const s of ['-1', '1']) { setL(`lighting${s}.pullUp${s}`, S.pullUp && flash, S.gsLow); const pr = S.prio && t - S.prio.t < 3; const mine = s === '-1' ? 'capt' : 'fo'; setL(`glareSide${s}.sspArrow`, pr && S.prio.who !== mine && flash, pr && S.prio.who !== mine && flash); setL(`glareSide${s}.ssp`, pr && S.prio.who === mine, pr && S.prio.who === mine); }
    for (const k of ['LO', 'MED', 'MAX']) setL('gearBrake.abrk' + k, S.autobrk === k && S.decel, S.autobrk === k);
    if (t - (S.identT ?? -99) < 18) setL('atc.ident', true, true);
    for (const n of [1, 2]) { const R = S.rmp[n - 1], own = n === 1 ? R.ch === 'VHF1' : R.ch === 'VHF2'; setL(`rmp${n}.selLt`, !own && v(`rmp${n}.pwr`) === 0, !own && v(`rmp${n}.pwr`) === 0); }
    setL('vent.blower', v('vent.blower') && !E.ac, !v('vent.blower')); setL('vent.extract', v('vent.extract') && !E.ac, !v('vent.extract'));
    const P1 = v('airCond.pack1'), P2 = v('airCond.pack2'); setL('airCond.pack1', P1 && !S.packs?.[0] && E.dc1 && S.engStarting, !P1); setL('airCond.pack2', P2 && !S.packs?.[1] && E.dc1 && S.engStarting, !P2);
    setL('cabPress.modeSel', false, !v('cabPress.modeSel')); setL('oxygen.paxOxy', S.masks, S.masks);
    const dl = this.sim.get('data.dlScreen'); if (dl) dl.text = E.ac && v('data.dlSw') === 0 ? ['FMGC 1', 'FMGC 2', 'ELAC 1', 'ELAC 2', 'FAC 1', 'CFDIU', 'ACARS', 'EGPWS'][S.dl?.i ?? 0] + (S.dl?.sel ? ' *' : '') : '';
  }
}
