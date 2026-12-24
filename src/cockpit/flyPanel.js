// A slide-out panel on the left edge with the essentials, so you can start, taxi and fly from a window seat (or any
// view) without the cockpit: thrust levers, engine start, flaps, gear, speed brake, brakes, the exterior lights, the
// mouse sidestick, the views and where to start. Every button works the real cockpit control (sim.set), so the
// cockpit, the systems and the sounds follow exactly as if you'd used the switch itself.
const CSS = `
#fp-tab{position:fixed;left:0;top:50%;transform:translateY(-50%);z-index:7;background:rgba(14,18,24,.86);color:#dfe6ee;border:1px solid #2c3644;border-left:none;
  border-radius:0 8px 8px 0;padding:10px 6px;font:600 12px system-ui;writing-mode:vertical-rl;cursor:pointer;letter-spacing:.06em}
#fp{position:fixed;left:0;top:64px;bottom:calc(64px + var(--bh,0px));width:262px;z-index:8;background:rgba(12,16,22,.92);color:#dfe6ee;font:12px/1.35 system-ui,sans-serif;
  border-right:1px solid #2c3644;border-radius:0 10px 10px 0;padding:10px 12px;overflow-y:auto;transform:translateX(-100%);transition:transform .22s ease;backdrop-filter:blur(6px)}
#fp.open{transform:none}
#fp h4{margin:10px 0 5px;font:600 11px system-ui;letter-spacing:.08em;color:#8fa3b8;text-transform:uppercase}
#fp .row{display:flex;flex-wrap:wrap;gap:5px;align-items:center}
#fp button{font:600 11px system-ui;background:#1d2633;color:#dfe6ee;border:1px solid #344256;border-radius:6px;padding:5px 8px;cursor:pointer}
#fp button.on{background:#2f6fb3;border-color:#5a9be0;color:#fff}
#fp button.warn{background:#7a2b22;border-color:#b5483a}
#fp .thr{display:flex;gap:10px;align-items:stretch;height:170px;margin:4px 0}
#fp .thr input{writing-mode:vertical-lr;direction:rtl;width:30px;height:100%;accent-color:#5a9be0}
#fp .det{display:flex;flex-direction:column;justify-content:space-between;font:10px system-ui;color:#9fb0c2;position:relative;height:100%}
#fp .n1{font:600 12px ui-monospace,monospace;color:#7dff9a}
#fp .close{position:absolute;right:8px;top:6px;background:none;border:none;font-size:16px;padding:2px 6px}
`;

export function makeFlyPanel({ sim, systems, own, stick, drone }) {
  const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
  const tab = document.createElement('div'); tab.id = 'fp-tab'; tab.textContent = 'CONTROLS ▸'; tab.title = 'Lights, thrust, engines, flaps, gear and brakes (K)';
  const p = document.createElement('div'); p.id = 'fp';
  document.body.append(tab, p);
  const open = (o = !p.classList.contains('open')) => { p.classList.toggle('open', o); tab.style.display = o ? 'none' : ''; };
  tab.onclick = () => open(true);
  addEventListener('keydown', (e) => { if (e.key.toLowerCase() === 'k' && !e.repeat && !/^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName) && !e.metaKey && !e.ctrlKey) open(); });
  // keep clicks in the panel away from the 3D view's handlers (stick, drone, cockpit)
  for (const t of ['pointerdown', 'pointermove', 'pointerup', 'wheel', 'click', 'dblclick']) p.addEventListener(t, (e) => e.stopPropagation());

  const v = (id) => sim.val(id);
  const items = [];   // [button, isOn()] refreshed a few times a second
  const btn = (row, label, onclick, isOn, cls = '') => { const b = document.createElement('button'); b.textContent = label; if (cls) b.className = cls; b.onclick = onclick; row.appendChild(b); if (isOn) items.push([b, isOn]); return b; };
  const section = (t) => { const h = document.createElement('h4'); h.textContent = t; p.appendChild(h); const r = document.createElement('div'); r.className = 'row'; p.appendChild(r); return r; };
  p.innerHTML = '<button class="close" title="Close (K)">✕</button>'; p.querySelector('.close').onclick = () => open(false);

  // --- start position
  let r = section('Start');
  btn(r, 'At gate (cold & dark)', () => own.resetTo('gate'));
  btn(r, 'On runway', () => own.resetTo('runway'));
  btn(r, 'On final', () => own.resetTo('final'));

  // --- view and flying
  r = section('View & fly');
  btn(r, 'Cockpit (1)', () => drone.view(1), () => !drone.active);
  ['Left front (2)', 'Left wing (3)', 'Right front (4)', 'Right wing (5)'].forEach((n, i) => btn(r, n, () => drone.view(i + 2), () => drone.cab?.seat === i));
  [['Follow (6)', 'chase'], ['Fly-by (7)', 'flyby'], ['Tower (8)', 'tower']].forEach(([n, m], i) => btn(r, n, () => drone.view(i + 6), () => drone.mode === m));
  btn(r, 'Mouse sidestick (V)', () => stick.toggle(), () => stick.on);

  // --- thrust levers (degrees: IDLE 0, CL 22, FLX/MCT 33, TOGA 45; reverse below idle)
  r = section('Thrust');
  const thr = document.createElement('div'); thr.className = 'thr';
  thr.innerHTML = '<input type="range" min="0" max="45" step="0.5" value="0"><div class="det"><span>TOGA</span><span style="position:absolute;top:26.7%">FLX / MCT</span><span style="position:absolute;top:51.1%">CL</span><span>IDLE</span></div>'
    + '<div style="display:flex;flex-direction:column;justify-content:space-between"><div>N1<br><span class="n1" id="fp-n1">--</span></div><div id="fp-tla" style="color:#9fb0c2"></div></div>';
  p.appendChild(thr);
  const sl = thr.querySelector('input');
  sl.addEventListener('input', () => { const x = +sl.value, snap = [0, 22, 33, 45].find((d) => Math.abs(d - x) < 1.2); const t = snap ?? x; sim.set('thrust.lever1', t); sim.set('thrust.lever2', t); });
  r = document.createElement('div'); r.className = 'row'; p.appendChild(r);
  btn(r, 'IDLE', () => { sim.set('thrust.lever1', 0); sim.set('thrust.lever2', 0); });
  btn(r, 'CL', () => { sim.set('thrust.lever1', 22); sim.set('thrust.lever2', 22); });
  btn(r, 'FLX', () => { sim.set('thrust.lever1', 33); sim.set('thrust.lever2', 33); });
  btn(r, 'TOGA', () => { sim.set('thrust.lever1', 45); sim.set('thrust.lever2', 45); });
  btn(r, 'REV', () => { const on = (v('thrust.lever1') ?? 0) < 0; sim.set('thrust.lever1', on ? 0 : -14); sim.set('thrust.lever2', on ? 0 : -14); }, () => (v('thrust.lever1') ?? 0) < 0, 'warn');

  // --- engine start: mode selector to IGN / START, then master 1 and 2 on; back to NORM once both are running
  r = section('Engines');
  btn(r, 'IGN / START', () => sim.set('engPanel.mode', v('engPanel.mode') === 2 ? 1 : 2), () => v('engPanel.mode') === 2);
  btn(r, 'MASTER 1', () => sim.set('engPanel.master1', v('engPanel.master1') ? 0 : 1), () => !!v('engPanel.master1'));
  btn(r, 'MASTER 2', () => sim.set('engPanel.master2', v('engPanel.master2') ? 0 : 1), () => !!v('engPanel.master2'));
  btn(r, 'APU', () => { const on = !v('apu.apuMaster'); sim.set('apu.apuMaster', on); if (on) { sim.set('elec.bat1', true); sim.set('elec.bat2', true); sim.set('airCond.apuBleed', true); const c = sim.get('apu.apuStart'); if (c) setTimeout(() => sim.press(c), 3500); } }, () => !!v('apu.apuMaster'));
  const engNote = document.createElement('div'); engNote.style.cssText = 'color:#9fb0c2;font-size:10.5px;margin-top:4px'; engNote.id = 'fp-eng'; p.appendChild(engNote);

  // --- flight controls
  r = section('Flaps');
  ['0', '1', '2', '3', 'FULL'].forEach((l, i) => btn(r, l, () => sim.set('flaps.lever', i), () => (v('flaps.lever') ?? 0) === i));
  r = section('Gear · speed brake · brakes');
  btn(r, 'GEAR DOWN', () => sim.set('gear.lever', v('gear.lever') ? 0 : 1), () => (v('gear.lever') ?? 1) === 1).id = 'fp-gear';
  btn(r, 'SPD BRK', () => sim.set('speedbrake.lever', ((v('speedbrake.lever') ?? 0) + 1) % 3), () => (v('speedbrake.lever') ?? 0) > 0).id = 'fp-sb';
  btn(r, 'PARK BRK', () => sim.set('parkBrake.handle', v('parkBrake.handle') ? 0 : 1), () => !!v('parkBrake.handle'), 'warn');
  const hb = btn(r, 'BRAKES (hold)', () => {});
  const hold = (on) => (on ? own.keys.add('brake') : own.keys.delete('brake'));   // presses harder the longer it's held, like Shift
  hb.addEventListener('pointerdown', () => hold(true)); for (const t of ['pointerup', 'pointerleave', 'pointercancel']) hb.addEventListener(t, () => hold(false));

  // --- exterior lights (the overhead EXT LT panel)
  r = section('Lights');
  const tog = (label, id, onV, offV) => btn(r, label, () => sim.set(id, v(id) === onV ? offV : onV), () => v(id) === onV);
  tog('BEACON', 'extLt.beacon', 0, 1); tog('STROBE', 'extLt.strobe', 0, 2); tog('NAV & LOGO', 'extLt.navLogo', 1, 2); tog('WING', 'extLt.wingLt', 0, 1);
  btn(r, 'LAND', () => { const on = v('extLt.landL') !== 0; sim.set('extLt.landL', on ? 0 : 2); sim.set('extLt.landR', on ? 0 : 2); }, () => v('extLt.landL') === 0);
  btn(r, 'NOSE: OFF', () => sim.set('extLt.nose', ((v('extLt.nose') ?? 2) + 2) % 3), () => v('extLt.nose') !== 2).id = 'fp-nose';
  tog('RWY TURN OFF', 'extLt.rwyTurnOff', 0, 1);
  const keys = document.createElement('div'); keys.style.cssText = 'color:#8fa3b8;font-size:10.5px;margin-top:10px';
  keys.innerHTML = 'Keys still work here: Q / A thrust (ground: hold Q 25 % → 45 % → FLX, double-tap 45 % / TOGA) · hold R max reverse · F / Shift+F flaps · G gear · S / Shift+S speed brake · hold Shift brakes (harder the longer) · Shift+B park brake · B window seats · Z / X steer · arrows or V stick · K this panel';
  p.appendChild(keys);

  // live state, a few times a second
  let tPrev = 0;
  const refresh = (now) => {
    requestAnimationFrame(refresh); if (now - tPrev < 200 || !p.classList.contains('open')) return; tPrev = now;
    for (const [b, f] of items) b.classList.toggle('on', !!f());
    const E = systems?.s?.eng || [];
    p.querySelector('#fp-n1').textContent = E.length ? `${E[0].n1.toFixed(1)}  ${E[1].n1.toFixed(1)}` : '--';
    const t = v('thrust.lever1') ?? 0; if (document.activeElement !== sl) sl.value = Math.max(0, t);
    p.querySelector('#fp-tla').textContent = t < 0 ? 'REV' : t >= 44 ? 'TOGA' : t >= 32 ? 'FLX/MCT' : t >= 21 ? 'CL' : t > 0.5 ? 'MAN' : 'IDLE';
    p.querySelector('#fp-gear').textContent = (v('gear.lever') ?? 1) ? 'GEAR DOWN' : 'GEAR UP';
    p.querySelector('#fp-sb').textContent = 'SPD BRK ' + ['RET', '½', 'FULL'][v('speedbrake.lever') ?? 0];
    p.querySelector('#fp-nose').textContent = 'NOSE: ' + ['T.O', 'TAXI', 'OFF'][v('extLt.nose') ?? 2];
    p.querySelector('#fp-eng').textContent = E.map((e, i) => `ENG ${i + 1}: ${e.running ? 'running' : e.starting ? 'starting…' : 'off'}`).join(' · ')
      + (E.some((e) => !e.running) && v('engPanel.mode') !== 2 ? ' — to start: IGN / START, then MASTER (APU bleed needed)' : '');
  };
  requestAnimationFrame(refresh);
  return { open };
}
