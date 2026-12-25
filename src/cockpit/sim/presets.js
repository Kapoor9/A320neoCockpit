// Starting states. Each preset lists only the controls that differ from the normal settings in controls.js,
// plus the system states to jump to (so 'ready' does not make you wait for the APU and the IRS alignment).
const LIGHTS_OFF = { 'extLt.strobe': 2, 'extLt.beacon': 1, 'extLt.wingLt': 1, 'extLt.navLogo': 2, 'extLt.rwyTurnOff': 1, 'extLt.landL': 2, 'extLt.landR': 2, 'extLt.nose': 2 };
export const PRESETS = {
  // parked overnight: everything off, ground power plugged in (EXT PWR AVAIL), parking brake set
  cold: {
    controls: { 'elec.bat1': false, 'elec.bat2': false, 'apu.apuMaster': false, 'airCond.apuBleed': false, 'hyd.yellowElec': false,
      'adirs.irSel1': 0, 'adirs.irSel2': 0, 'adirs.irSel3': 0, ...LIGHTS_OFF, 'signsIntLt.seatBelts': 1, 'signsIntLt.noSmoking': 1, 'signsIntLt.emerExit': 2, 'signsIntLt.dome': 2,
      'parkBrake.handle': 1, 'atc.xpdrMode': 0, 'atc.tcasMode': 0, 'fuel.xfeed': false, 'engPanel.master1': 0, 'engPanel.master2': 0, 'engPanel.mode': 1,
      'floodLt-1.floodMain': 0, 'floodLt1.floodPed': 0,
      // parked: fuel pumps OFF, MODE SEL released (MAN), crew oxygen OFF, CVR GND CTL off, packs and probe heat as left
      'fuel.ltk1': false, 'fuel.ltk2': false, 'fuel.ctr1': false, 'fuel.ctr2': false, 'fuel.rtk1': false, 'fuel.rtk2': false, 'fuel.fuelMode': false,
      'oxygen.crewOxy': false, 'rcdr.gndCtl': false, 'airCond.pack1': false, 'airCond.pack2': false, 'EFIS1.FD': false, 'EFIS2.FD': false },
    sys: (s) => { s.extOn = false; Object.assign(s.apu, { flap: 0, n: 0, egt: 20, starting: false, avail: false, shutting: false, cool: 0 }); s.adirs.forEach((ir) => Object.assign(ir, { mode: 0, align: 0, aligned: false, onBat: 0, test: 0 })); s.batV = [26.6, 26.6]; s.hyd = { G: 0, B: 0, Y: 0, ptu: false }; s.masks = false; s.agentDisch.clear(); s.resAir = false; Object.assign(s.ap, { ap1: false, ap2: false, athr: false, cont: false, onceT: -99, athrOffT: -99 }); },
  },
  // before engine start: APU running with its generator and bleed, IRs aligned, beacon on, seat belts on
  ready: {
    controls: { 'elec.bat1': true, 'elec.bat2': true, 'apu.apuMaster': true, 'elec.apuGen': true, 'airCond.apuBleed': true, 'hyd.yellowElec': false,
      'adirs.irSel1': 1, 'adirs.irSel2': 1, 'adirs.irSel3': 1, ...LIGHTS_OFF, 'extLt.beacon': 0, 'extLt.navLogo': 1, 'extLt.strobe': 1,
      'signsIntLt.seatBelts': 0, 'signsIntLt.noSmoking': 1, 'signsIntLt.emerExit': 1, 'signsIntLt.dome': 2,
      'parkBrake.handle': 1, 'atc.xpdrMode': 0, 'atc.tcasMode': 0, 'engPanel.master1': 0, 'engPanel.master2': 0, 'engPanel.mode': 1 },
    sys: (s, t) => { s.extOn = false; Object.assign(s.apu, { flap: 1, n: 100, egt: 520, starting: false, avail: true, shutting: false, availT: t - 60 }); s.adirs.forEach((ir) => Object.assign(ir, { mode: 1, align: 0, aligned: true, onBat: 0, test: 0 })); s.batV = [28.3, 28.3]; s.resAir = true; },
  },
};

// engines running at idle, parked: the quick way to check engine sounds, thrust levers and the screens
PRESETS.running = {
  controls: { ...PRESETS.ready.controls, 'engPanel.master1': 1, 'engPanel.master2': 1, 'engPanel.mode': 1, 'airCond.apuBleed': false, 'extLt.nose': 1, 'thrust.lever1': 0, 'thrust.lever2': 0 },
  sys: (s, t) => {
    PRESETS.ready.sys(s, t);
    s.eng.forEach((e) => Object.assign(e, { running: true, starting: false, t: 61, n1: 19.6, n2: 60.2, egt: 460, ff: 240, oilP: 74, oilT: 75, fadec: true, ign: false, fuel: true, startValve: false, rev: false, revPos: 0 }));
    s.engStartedT = t - 150; s.engStartedAt = [t - 150, t - 150]; s.hyd = { G: 3000, B: 3000, Y: 3000, ptu: false }; s.resAir = true;
  },
};

export function applyPreset(sim, systems, name) {
  const p = PRESETS[name]; if (!p) return;
  for (const c of sim.controls.values()) {   // back to the normal setting, then the preset's differences
    if (c.kind === 'mom' || c.kind === 'ind' || c.kind === 'fcu') continue;
    const d = c.def; let v = d.init;
    if (c.kind === 'rx') v = { on: !!d.on, vol: d.init ?? 0.6 }; else if (c.kind === 'alt' || c.kind === 'latch' || c.kind === 'radio') v = !!d.init; else if (c.kind === 'lever' && d.value !== undefined) v = d.value;
    if (v === undefined) continue; c.value = v; c.guardOpen = false;
  }
  for (const [id, v] of Object.entries(p.controls)) { const c = sim.get(id); if (c) c.value = v; }
  for (const c of sim.controls.values()) sim.visual(c, true);
  p.sys(systems.s, systems.t); systems.s.sdManual = null; systems.screensState = name !== 'cold' ? Object.fromEntries(Object.keys(systems.screensState).map((k) => [k, { on: true, test: 0, brt: 1 }])) : {};
  systems.tick(0.1); if (name !== 'cold') for (const st of Object.values(systems.screensState)) st.test = 0;
  sim.dirty = true;
}
