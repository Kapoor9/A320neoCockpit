// If the graphics chip drops the picture (Chrome then shows an empty page with a sad face), your flight is not lost: where you
// are, how every switch is set and what ATC told you are kept, the page loads itself again and puts you back. On the ground you
// stand still with the parking brake on; in the air the autopilot holds your height, heading and speed.
import { APT, FLOW } from '../world/airport.js';
import { applyPreset } from './sim/presets.js';
const KEY = 'a320-back', LOG = 'a320-gpu', FRESH = 300000;
const read = (st, k) => { try { return JSON.parse(st.getItem(k) || 'null'); } catch { return null; } }, write = (st, k, v) => { try { st.setItem(k, JSON.stringify(v)); } catch { /* storage full or off */ } };
// how often this happened in the last quarter of an hour
export const gpuLosses = () => (read(sessionStorage, LOG) || []).filter((x) => Date.now() - x.t < 900000).length;

export class Recover {
  constructor({ canvas, renderer, world, sim, systems, own, frame }) {
    Object.assign(this, { sim, systems, own }); this.t0 = performance.now(); this.seen = null;
    // what was going on just before: written down only if the picture is lost
    setInterval(() => { try { const m = systems.atc?.mind, i = renderer.info.memory; this.seen = { ai: m?.state, thinking: !!m?.thinking, reading: !!m?.priming, words: m?.size, ms: Math.round(frame()), textures: i.textures, shapes: i.geometries, tiles: world.photo?.tiles?.group?.children?.length ?? 0, heap: Math.round((performance.memory?.usedJSHeapSize || 0) / 1e6) }; } catch { /* still starting */ } }, 1000);
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.lost(); });
  }
  lost() {
    if (this.gone) return; this.gone = true; const L = [...(read(sessionStorage, LOG) || []), { t: Date.now(), up: Math.round((performance.now() - this.t0) / 1000), ...this.seen }].slice(-8);
    write(sessionStorage, LOG, L); write(localStorage, LOG, L); try { this.systems.atc?.mind?.unload(); } catch { /* gone already */ } try { this.keep(); } catch (e) { console.error('keeping the flight', e); }
    const often = gpuLosses() > 3, d = document.createElement('div'); d.style.cssText = 'position:fixed;inset:0;z-index:90;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;background:#1b2027;color:#e8edf2;font:500 15px system-ui;text-align:center';
    d.innerHTML = `<b style="font-size:20px">The graphics stopped</b><span>${often ? 'This keeps happening. Quit Chrome completely (Cmd+Q), open it again, then load the cockpit.' : 'Your flight is saved. Putting you back now.'}</span>`; document.body.appendChild(d);
    if (!often) setTimeout(() => { const u = new URL(location.href); u.searchParams.set('apt', APT); u.searchParams.set('fly', '1'); location.replace(u.toString()); }, 1800);
  }
  keep() {
    const { own, sim, systems } = this, fm = own.fm, I = fm.info(), S = systems.s, C = {};
    for (const c of sim.controls.values()) if (!['mom', 'ind', 'fcu'].includes(c.kind) && c.value !== undefined && typeof c.value !== 'function') C[c.id] = c.value;
    write(sessionStorage, KEY, { t: Date.now(), apt: APT, flow: FLOW, ground: I.onGround, q: fm.q, pos: fm.pos, vel: fm.vel, flaps: fm.flaps, gear: fm.gear, hdg: I.hdg, alt: I.alt, ias: I.ias, gs: I.gs, run: (S.eng || []).filter((e) => e.running).length, vhf: S.rmp?.[0]?.freq?.VHF1, C });
  }
  // after the page has loaded itself again
  back() {
    const b = read(sessionStorage, KEY); try { sessionStorage.removeItem(KEY); } catch { /* none */ } if (!b || b.apt !== APT || Date.now() - b.t > FRESH) return false;
    this.restored = true; const { own, sim, systems } = this, fm = own.fm, S = systems.s; own.resetTo(b.ground ? 'gate' : 'final');
    applyPreset(sim, systems, b.run ? 'running' : 'cold');
    for (const [id, v] of Object.entries(b.C)) { const c = sim.get(id); if (c) c.value = v; }
    if (b.vhf && S.rmp?.[0]?.freq) S.rmp[0].freq.VHF1 = b.vhf;
    Object.assign(fm, { q: b.q, pos: b.pos, vel: b.ground ? [0, 0, 0] : b.vel, w: [0, 0, 0], flaps: b.flaps, gear: b.gear });
    const put = (id, v) => { const c = sim.get(id); if (c) c.value = v; };
    if (b.ground) { put('thrust.lever1', 0); put('thrust.lever2', 0); put('parkBrake.handle', 1); }
    else { const F = own.ap.F; put('thrust.lever1', 22); put('thrust.lever2', 22); own.ap.reset(); Object.assign(F, { hdgSel: true, hdg: Math.round(b.hdg) || 360, spdSel: true, spd: Math.round(Math.max(140, b.ias)), alt: Math.round(b.alt / 100) * 100, altPullT: S.t || 1 }); S.ap.ap1 = true; S.ap.athr = true; }
    for (const c of sim.controls.values()) sim.visual(c, true); sim.dirty = true;
    own.m = fm.mainGear(); own.hdg = fm.info().hdg; own.u = 0; const p = fm.pose(); own.nav.place(p.e, p.n);
    own.say?.(b.ground ? 'The graphics stopped for a moment. You are back where you were, parking brake ON.' : 'The graphics stopped for a moment. You are back in the air: the autopilot holds height, heading and speed. Set your destination again on the map (M).'); return true;
  }
}
