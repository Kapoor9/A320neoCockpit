// Static display content (aircraft parked, systems powered): PFD, ND, E/WD, SD (DOOR/OXY), ISIS, MCDU.
// Drawn on canvases and applied as emissive screen textures. Phase 2 will animate these.
import * as THREE from 'three';
import { surface, screenTexture, setPicture } from './lcd.js';
import { NIGHT_U } from './skyocc.js';
import { ewd as ewdDraw, sd as sdDraw, selfTest, isisInit } from './ecam.js';
import { PLACE, onAirport } from '../world/airport.js';
import { SPD } from '../world/autopilot.js';
import { NdLayer, ndSetup, drawNd } from './nd.js';

const C = { bg: '#04060a', w: '#f2f2f2', g: '#2ee86a', a: '#ff9a1e', c: '#22d3f2', m: '#ff4fd8', y: '#ffe23a', sky: '#2c8ad8', gnd: '#8a4a1c', r: '#ff2a2a' };
const FONT = '"B612", "B612 Mono", sans-serif';

// drawn at 2x (1024 px for a main display) so symbology stays sharp up close; drawing code works in 512 units
function canvas(n = 512) { const cv = surface(n * 2); const c = cv.getContext('2d'); c.scale(2, 2); c.fillStyle = C.bg; c.fillRect(0, 0, n, n); c.lineCap = 'round'; return [cv, c]; }
function txt(c, s, x, y, col, px, align = 'center') { c.fillStyle = col; c.font = `600 ${px}px ${FONT}`; c.textAlign = align; c.textBaseline = 'middle'; c.fillText(s, x, y); }

let FIELD_ELEV; onAirport(() => { FIELD_ELEV = PLACE.elev ?? 13; });   // ft, the airfield the aircraft starts at
function pfd(side, baro = null, nav = null, sys = null) {
  const [cv, c] = canvas();
  const G = '#4d5258', thin = 1.4;
  // FMA: five columns
  c.strokeStyle = '#7a7e82'; c.lineWidth = 1.5; for (const x of [100, 200, 300, 400]) { c.beginPath(); c.moveTo(x, 6); c.lineTo(x, 66); c.stroke(); }
  // FMA: autothrust | vertical | lateral | (approach) | AP / FD / A/THR; armed modes in blue on the second line
  { const F = nav?.fma || {};
    if (F.lvrClb && Math.floor(Date.now() / 500) % 2) txt(c, 'LVR CLB', 50, 54, C.w, 15);
    if (F.athr) { const man = F.athr.startsWith('MAN'); txt(c, F.athr === 'A/THR' ? '' : F.athr, 50, 28, man ? C.w : C.g, 15); if (man) { c.strokeStyle = C.w; c.lineWidth = 1.2; c.strokeRect(8, 18, 84, 20); } }
    if (F.vert) txt(c, F.vert, 150, 28, C.g, 15);
    if (F.lat) txt(c, F.lat, 250, 28, C.g, 16);
    if (F.armed) { const vA = F.vArm || '', lA = F.lArm || ''; if (vA) txt(c, vA, 150, 50, C.c, 14); if (lA) txt(c, lA, 250, 50, C.c, 14); }
    if (F.vert === 'LAND' || F.vert === 'FLARE' || F.vert === 'ROLL OUT') txt(c, F.vert === 'LAND' ? 'LAND' : F.vert, 200, 28, C.g, 16);
    if (F.ils && (F.loc || F.gs)) txt(c, 'CAT 3 DUAL', 350, 28, C.w, 13);
    txt(c, F.ap || '', 452, 18, C.w, 15); txt(c, F.fd ?? '', 452, 38, C.w, 15); txt(c, 'A/THR', 452, 58, F.athr ? (F.athrArmed ? C.c : C.w) : '#555', 14); }
  // attitude: sky over ground inside the familiar clipped shape, moving with pitch and bank
  const cx = 256, cy = 250, pp = 5.2;   // px per degree of pitch
  const pit = nav?.pitch ?? 0, bank = ((nav?.roll ?? 0) * Math.PI) / 180;
  c.save(); c.beginPath(); c.moveTo(152, 132); c.quadraticCurveTo(cx, 96, 360, 132); c.lineTo(360, 368); c.quadraticCurveTo(cx, 404, 152, 368); c.closePath(); c.clip();
  c.translate(cx, cy); c.rotate(-bank); c.translate(0, pit * pp);
  c.fillStyle = '#2f86e0'; c.fillRect(-400, -900, 800, 900); c.fillStyle = '#8a4b1d'; c.fillRect(-400, 0, 800, 900);
  c.strokeStyle = C.w; c.lineWidth = 2.5; c.beginPath(); c.moveTo(-400, 0); c.lineTo(400, 0); c.stroke();
  c.lineWidth = thin;
  for (let d = -80; d <= 80; d += 2.5) { if (!d || Math.abs(d - pit) > 24) continue; const y = -d * pp; const w = d % 10 === 0 ? 64 : d % 5 === 0 ? 36 : 16; c.beginPath(); c.moveTo(-w / 2, y); c.lineTo(w / 2, y); c.stroke();
    if (d % 10 === 0) { txt(c, String(Math.abs(d)), -w / 2 - 14, y, C.w, 14); txt(c, String(Math.abs(d)), w / 2 + 14, y, C.w, 14); } }
  for (let k = -4; k <= 4; k++) { c.beginPath(); c.moveTo(k * 26, 0); c.lineTo(k * 26, 7); c.stroke(); }
  c.restore();
  // bank scale: ticks at 0, 10, 20, 30, 45 and the fixed yellow index; the roll pointer turns with the bank
  c.strokeStyle = C.w; c.lineWidth = 2;
  for (const a of [-45, -30, -20, -10, 10, 20, 30, 45]) { const r = THREE.MathUtils.degToRad(a - 90), R0 = 140, R1 = Math.abs(a) % 30 === 0 || Math.abs(a) === 45 ? 156 : 150;
    c.beginPath(); c.moveTo(cx + Math.cos(r) * R0, cy + Math.sin(r) * R0); c.lineTo(cx + Math.cos(r) * R1, cy + Math.sin(r) * R1); c.stroke(); }
  c.fillStyle = C.y; c.beginPath(); c.moveTo(cx, cy - 140); c.lineTo(cx - 9, cy - 156); c.lineTo(cx + 9, cy - 156); c.closePath(); c.fill();
  c.save(); c.translate(cx, cy); c.rotate(-bank); c.beginPath(); c.moveTo(0, -138); c.lineTo(-9, -124); c.lineTo(9, -124); c.closePath(); c.fill();
  const slip = Math.max(-14, Math.min(14, (nav?.beta ?? 0) * 4)); c.fillRect(-10 + slip, -121, 20, 5); c.restore();
  // aircraft symbol: yellow with black outline
  c.lineWidth = 1.5; c.strokeStyle = '#000';
  for (const s2 of [-1, 1]) { const x0 = cx + s2 * 52; c.fillStyle = C.y; c.beginPath(); c.rect(s2 < 0 ? x0 - 46 : x0, cy - 4, 46, 8); c.fill(); c.stroke(); c.beginPath(); c.rect(s2 < 0 ? x0 - 8 : x0, cy - 4, 8, 20); c.fill(); c.stroke(); }
  c.fillStyle = C.y; c.beginPath(); c.rect(cx - 5, cy - 5, 10, 10); c.fill(); c.stroke();
  // flight director: two green bars, up / down and left / right of where you are; fly the yellow symbol onto their crossing
  { const F = nav?.fma || {}; if (F.fdP != null && (F.fd || '').includes(side < 0 ? '1' : '2')) { const dy = -Math.max(-11, Math.min(11, F.fdP)) * pp, dx = Math.max(-26, Math.min(26, F.fdR)) * 2.2;
      for (const [col, w] of [['#04140a', 6], [C.g, 3.6]]) { c.strokeStyle = col; c.lineWidth = w; c.beginPath(); c.moveTo(cx - 62, cy + dy); c.lineTo(cx + 62, cy + dy); c.moveTo(cx + dx, cy - 62); c.lineTo(cx + dx, cy + 62); c.stroke(); } } }
  // speed tape: grey band, ticks every 10 kt, labels every 20, yellow speed reference, 30 kt floor
  c.fillStyle = G; c.fillRect(24, 100, 78, 300); c.strokeStyle = C.w; c.lineWidth = thin; c.beginPath(); c.moveTo(24, 100); c.lineTo(102, 100); c.moveTo(102, 100); c.lineTo(102, 400); c.moveTo(24, 400); c.lineTo(102, 400); c.stroke();
  const ias = Math.max(30, nav?.ias ?? 0);
  c.save(); c.beginPath(); c.rect(24, 100, 78, 300); c.clip();
  for (let v = Math.max(30, Math.floor((ias - 60) / 10) * 10); v <= ias + 60; v += 10) { const y = cy - (v - ias) * 2.6; if (y < 104 || y > 396) continue; c.beginPath(); c.moveTo(90, y); c.lineTo(102, y); c.stroke(); if (v % 20 === 0 && Math.abs(y - cy) > 10) txt(c, String(v).padStart(3, '0'), 58, y, C.w, 18); }
  // on its right edge: VLS (amber), alpha prot (amber / black), alpha max (red), and the limit for this configuration (red / black)
  if (nav) { const Y = (v) => cy - (v - ias) * 2.6, fl = Math.max(0, Math.min(4, Math.round(nav.flaps ?? 0))), hatch = (y0, y1, a) => { for (let y = y0; y < y1; y += 9) { c.fillStyle = a; c.fillRect(103, y, 7, Math.min(5, y1 - y)); c.fillStyle = '#000'; c.fillRect(103, y + 5, 7, Math.min(4, Math.max(0, y1 - y - 5))); } };
    c.restore(); c.save(); c.beginPath(); c.rect(18, 100, 100, 300); c.clip();
    const vfe = SPD.VFE[fl]; if (Y(vfe) > 100) { const n = Math.ceil((Y(vfe) - 100) / 9); hatch(Y(vfe) - n * 9, Y(vfe), C.r); }
    if (!nav.onGround && nav.ias > 60) { const n = Math.max(0.5, Math.cos((nav.roll ?? 0) * Math.PI / 180)), g = 1 / Math.sqrt(n), vls = SPD.VLS[fl] * g, vp = SPD.VLS[fl] * 0.91 * g, vm = SPD.VLS[fl] * 0.86 * g;
      c.strokeStyle = C.a; c.lineWidth = 2; c.beginPath(); c.moveTo(103, Y(vls)); c.lineTo(108, Y(vls)); c.lineTo(108, Y(vp)); c.stroke(); if (Y(vp) < 400) hatch(Y(vp), Math.min(Y(vm), 402), C.a); if (Y(vm) < 400) { c.fillStyle = C.r; c.fillRect(103, Y(vm), 7, 402 - Y(vm)); }
      // the manoeuvring speeds: green dot clean, S with flaps 1, F with flaps 2 and 3
      if (fl === 0) { c.strokeStyle = C.g; c.lineWidth = 2; c.beginPath(); c.arc(106, Y(SPD.O), 4, 0, 7); c.stroke(); } else if (fl < 4) { const [k, v] = fl === 1 ? ['S', SPD.S] : ['F', SPD.F]; txt(c, '-' + k, 110, Y(v), C.g, 14); } }
    else if (nav.onGround && nav.fma?.phase !== undefined && fl > 0 && nav.ias < SPD.V2 + 30) { txt(c, '1', 109, Y(SPD.V1), C.c, 15); c.strokeStyle = C.c; c.lineWidth = 2; c.beginPath(); c.arc(107, Y(SPD.VR), 4, 0, 7); c.stroke(); }
    // speed trend: where the speed will be in 10 seconds
    const tr = (nav.fma?.acc ?? 0) * 10; if (Math.abs(tr) > 2 && nav.ias > 35) { const y = Math.max(104, Math.min(396, Y(ias + tr))); c.strokeStyle = C.y; c.lineWidth = 2; c.beginPath(); c.moveTo(94, cy); c.lineTo(94, y); c.moveTo(90, y + (tr > 0 ? 7 : -7)); c.lineTo(94, y); c.lineTo(98, y + (tr > 0 ? 7 : -7)); c.stroke(); } }
  c.restore();
  c.fillStyle = C.y; c.fillRect(18, cy - 2, 96, 4); c.beginPath(); c.moveTo(102, cy); c.lineTo(114, cy - 7); c.lineTo(114, cy + 7); c.closePath(); c.fill();
  if (nav?.fma?.spdT) { const y = Math.max(102, Math.min(398, cy - (nav.fma.spdT - ias) * 2.6)); c.fillStyle = nav.fma.spdM ? C.m : C.c; c.beginPath(); c.moveTo(102, y); c.lineTo(112, y - 6); c.lineTo(112, y + 6); c.closePath(); c.fill();
    if (Math.abs(nav.fma.spdT - ias) > 55) txt(c, String(Math.round(nav.fma.spdT)), 63, nav.fma.spdT > ias ? 92 : 410, nav.fma.spdM ? C.m : C.c, 14); }
  // altitude tape: ticks every 100 ft, labels every 500 ft (in hundreds), yellow-framed window with the
  // hundreds and the tens drum; indicated altitude follows the baro setting (airfield elevation 780 ft, QNH 1013)
  const alt = (nav?.alt ?? 0) + (baro && baro.std ? FIELD_ELEV : FIELD_ELEV + ((baro ? baro.hpa : 1013) - 1013) * 27.3);
  c.fillStyle = G; c.fillRect(398, 100, 62, 300); c.strokeStyle = C.w; c.lineWidth = thin; c.beginPath(); c.moveTo(398, 100); c.lineTo(460, 100); c.moveTo(398, 400); c.lineTo(460, 400); c.moveTo(398, 100); c.lineTo(398, 400); c.stroke();
  c.save(); c.beginPath(); c.rect(398, 100, 62, 300); c.clip();
  for (let a = Math.floor((alt - 600) / 100) * 100; a <= alt + 600; a += 100) { const y = cy - (a - alt) * 0.3; c.beginPath(); c.moveTo(398, y); c.lineTo(408, y); c.stroke(); if (a % 500 === 0 && Math.abs(y - cy) > 24) txt(c, String(Math.max(0, a / 100)).padStart(3, '0'), 430, y, C.w, 17); }
  c.restore();
  const a10 = Math.round(alt / 20) * 20; const hund = Math.floor(a10 / 100), tens = ((a10 % 100) + 100) % 100;
  c.fillStyle = '#000'; c.fillRect(402, cy - 20, 48, 40); c.strokeStyle = C.y; c.lineWidth = 2; c.strokeRect(402, cy - 20, 48, 40); txt(c, String(hund).padStart(2, '0'), 426, cy, C.g, 21);
  c.fillStyle = '#000'; c.fillRect(450, cy - 30, 22, 60); c.strokeRect(450, cy - 30, 22, 60);
  const dr = (v) => String(((v % 100) + 100) % 100).padStart(2, '0'); txt(c, dr(tens + 20), 461, cy - 18, C.g, 14); txt(c, dr(tens), 461, cy, C.g, 16); txt(c, dr(tens - 20), 461, cy + 18, C.g, 14);
  if (nav?.fma?.altT != null) txt(c, String(nav.fma.altT), 430, 88, C.c, 15);
  // LS: localizer and glideslope deviation (magenta diamonds) when an ILS is received
  { const D = nav?.fma?.ils; if (D && (nav.fma.loc || nav.fma.gs || nav.ls)) { c.strokeStyle = C.w; c.lineWidth = 1.5;
      for (const k of [-2, -1, 1, 2]) { c.beginPath(); c.arc(cx + k * 38, 384, 3, 0, 7); c.stroke(); c.beginPath(); c.arc(372, cy + k * 34, 3, 0, 7); c.stroke(); }
      const dia = (x, y) => { c.fillStyle = C.m; c.beginPath(); c.moveTo(x, y - 7); c.lineTo(x + 7, y); c.lineTo(x, y + 7); c.lineTo(x - 7, y); c.closePath(); c.fill(); };
      dia(cx - D.locDots * 38, 384); dia(372, cy + D.gsDots * 34);   // where the beam is: right of it, the diamond is to the left; above it, the diamond is below
      txt(c, `ILS${D.id}`, 52, 445, C.m, 13); } }
  if (nav && nav.ra != null && nav.ra < 2500 && !nav.onGround) txt(c, String(Math.max(0, Math.round(nav.ra / (nav.ra < 50 ? 1 : 10)) * (nav.ra < 50 ? 1 : 10))), cx, cy + 112, nav.ra < 400 ? C.a : C.g, 20);
  // V/S scale
  c.fillStyle = G; c.beginPath(); c.moveTo(476, 120); c.lineTo(500, 140); c.lineTo(500, 360); c.lineTo(476, 380); c.closePath(); c.fill();
  c.strokeStyle = C.w; c.lineWidth = thin; for (const k of [-3, -2, -1, 0, 1, 2, 3]) { const y = cy - k * 34; c.beginPath(); c.moveTo(478, y); c.lineTo(k ? 486 : 492, y); c.stroke(); if (k && Math.abs(k) !== 3) txt(c, String(Math.abs(k)), 471, y, C.w, 12); }
  { const vs = nav?.vs ?? 0, a = Math.abs(vs), k = a <= 1000 ? a / 1000 : a <= 2000 ? 1 + (a - 1000) / 1000 : Math.min(3, 2 + (a - 2000) / 4000), y = cy - Math.sign(vs) * k * 34;
    c.strokeStyle = a > 6000 ? C.a : C.g; c.lineWidth = 3; c.beginPath(); c.moveTo(510, cy + (y - cy) * 0.15); c.lineTo(484, y); c.stroke();
    if (a > 200) { c.fillStyle = '#000'; c.fillRect(478, y + (vs > 0 ? -22 : 6), 30, 16); txt(c, String(Math.round(a / 100)).padStart(2, '0'), 493, y + (vs > 0 ? -14 : 14), C.g, 14); } }
  // the flight path vector (TRK / FPA selected): where the aircraft is really going
  if (sys?.fcuS.trk && nav && nav.gs > 40) { const x = cx + Math.max(-16, Math.min(16, -(nav.beta ?? 0))) * pp, y = cy + Math.max(-18, Math.min(18, nav.alpha ?? 0)) * pp; c.strokeStyle = C.g; c.lineWidth = 2.6; c.beginPath(); c.arc(x, y, 7, 0, 7); c.moveTo(x - 7, y); c.lineTo(x - 20, y); c.moveTo(x + 7, y); c.lineTo(x + 20, y); c.moveTo(x, y - 7); c.lineTo(x, y - 14); c.stroke(); }
  // control laws: which trim to use, crosses where a protection is lost
  if (sys && sys.law !== 'normal' && nav && !nav.onGround) { if (sys.law !== 'alternate') txt(c, sys.law === 'mech' ? 'MAN PITCH TRIM ONLY' : 'USE MAN PITCH TRIM', cx, 84, sys.law === 'mech' ? C.r : C.a, 17); c.strokeStyle = C.a; c.lineWidth = 2; for (const a of [-67, 67]) { const r = THREE.MathUtils.degToRad(a - 90), x = cx + Math.cos(r) * 146, y = cy + Math.sin(r) * 146; c.beginPath(); c.moveTo(x - 5, y - 5); c.lineTo(x + 5, y + 5); c.moveTo(x + 5, y - 5); c.lineTo(x - 5, y + 5); c.stroke(); } }
  // no air data: the speed and altitude scales go, red flags
  if (sys?.air && !sys.air[side < 0 ? 0 : 1]) { c.fillStyle = C.bg; c.fillRect(16, 96, 102, 308); c.fillRect(394, 78, 80, 326); c.fillRect(474, 116, 38, 268); txt(c, 'SPD', 62, cy, C.r, 22); txt(c, 'ALT', 430, cy, C.r, 22); txt(c, 'V/S', 494, cy, C.r, 14); }
  if (sys?.metric && nav?.fma?.altT != null) { txt(c, Math.round(nav.fma.altT * 0.3048) + ' M', 430, 418, C.c, 14); }
  // heading tape
  c.fillStyle = G; c.fillRect(150, 432, 212, 40); c.strokeStyle = C.w; c.lineWidth = thin; c.strokeRect(150, 432, 212, 40);
  { const H = nav ? nav.hdg : 54; for (let hdg = Math.floor((H - 30) / 5) * 5; hdg <= H + 30; hdg += 5) { const x = cx + (hdg - H) * 4.2; if (x < 152 || x > 360) continue; c.beginPath(); c.moveTo(x, 432); c.lineTo(x, hdg % 10 ? 440 : 446); c.stroke(); if (hdg % 10 === 0) txt(c, String((((hdg % 360) + 360) % 360) / 10), x, 458, C.w, 17); } }
  c.fillStyle = C.y; c.fillRect(cx - 2, 420, 4, 30);
  if (baro && baro.std) { c.strokeStyle = C.y; c.lineWidth = 2; c.strokeRect(404, 486, 50, 24); txt(c, 'STD', 429, 498, C.c, 17); }
  else { txt(c, 'QNH', 410, 498, C.c, 15, 'right'); txt(c, baro ? baro.txt : '1013', 458, 498, C.c, 16, 'right'); }
  return cv;
}
const LAYER = [new NdLayer(0), new NdLayer(1)], SWEPT = [0, 0];
function nd(sys = null, i = 0) {
  const [cv, c] = canvas(), q = sys && ndSetup(sys, i); if (!q) return cv;
  const now = performance.now(); LAYER[i].sweep(q.cfg, q.st, (now - SWEPT[i]) / 1000); SWEPT[i] = now;
  drawNd(cv, c, q.st, q.cfg, LAYER[i]); return cv;
}
function mcdu(scratch = '', M = null, S = null) {
  // MCDU: 24 columns x 14 rows, large and small font, the A/C STATUS page shown after power-up
  const [cv, c] = canvas(); c.fillStyle = '#030504'; c.fillRect(0, 0, 512, 512);
  const COLS = 24, cw = 492 / COLS, row = (r) => 30 + r * 34.5;
  const put = (r, col, str, color, big = true, align = 'left') => {
    c.fillStyle = color; c.font = `${big ? 700 : 400} ${big ? 27 : 20}px "B612 Mono", monospace`; c.textBaseline = 'middle'; c.textAlign = 'center';
    const start = align === 'right' ? COLS - col - str.length : align === 'center' ? Math.round((COLS - str.length) / 2) : col;
    [...str].forEach((ch, i) => c.fillText(ch, 10 + (start + i + 0.5) * cw, row(r)));
  };
  if (M && S) for (const [r, col, str, color, big, al] of M.draw(S)) put(r, col, String(str).slice(0, 24), color, big, al);
  if (M && S && M.msg) { put(13, 0, M.msg, M.msg === 'COPIED' || /ALIGN/.test(M.msg) ? C.w : C.a); return cv; }
  // scratchpad line
  c.fillStyle = C.w; c.font = '400 22px "B612 Mono", monospace'; c.textAlign = 'left'; [...scratch].forEach((ch, i) => c.fillText(ch, 10 + (i + 0.2) * cw, row(13)));
  return cv;
}

function isis() {
  // ISIS: attitude in the middle with pitch scale and bank arc, speed tape left, altitude tape right, baro at the bottom
  const [cv, c] = canvas(256);
  const cx = 128, cy = 118, pp = 3.2;
  c.save(); c.beginPath(); c.rect(44, 14, 168, 210); c.clip();
  c.fillStyle = C.sky; c.fillRect(44, 0, 168, cy); c.fillStyle = C.gnd; c.fillRect(44, cy, 168, 140);
  c.strokeStyle = C.w; c.lineWidth = 1.6; c.beginPath(); c.moveTo(44, cy); c.lineTo(212, cy); c.stroke();
  c.lineWidth = 1.2; for (let d = -20; d <= 20; d += 2.5) { if (!d) continue; const y = cy - d * 3.2; const w = d % 10 === 0 ? 50 : d % 5 === 0 ? 26 : 12; c.beginPath(); c.moveTo(cx - w / 2, y); c.lineTo(cx + w / 2, y); c.stroke();
    if (d % 10 === 0) { txt(c, String(Math.abs(d)), cx - w / 2 - 10, y, C.w, 11); txt(c, String(Math.abs(d)), cx + w / 2 + 10, y, C.w, 11); } }
  c.restore();
  c.strokeStyle = C.w; c.lineWidth = 1.6; for (const a of [-45, -30, -20, -10, 0, 10, 20, 30, 45]) { const r = THREE.MathUtils.degToRad(a - 90); const R0 = 82, R1 = a % 30 === 0 || Math.abs(a) === 45 ? 92 : 88;
    c.beginPath(); c.moveTo(cx + Math.cos(r) * R0, cy + Math.sin(r) * R0); c.lineTo(cx + Math.cos(r) * R1, cy + Math.sin(r) * R1); c.stroke(); }
  c.fillStyle = C.y; c.beginPath(); c.moveTo(cx, cy - 80); c.lineTo(cx - 6, cy - 70); c.lineTo(cx + 6, cy - 70); c.closePath(); c.fill();
  // aircraft symbol
  c.fillRect(cx - 52, cy - 2.5, 30, 5); c.fillRect(cx + 22, cy - 2.5, 30, 5); c.fillRect(cx - 3, cy - 3, 6, 6);
  // speed tape
  c.fillStyle = '#3d4248'; c.fillRect(4, 14, 40, 210); c.strokeStyle = C.w; c.lineWidth = 1.2;
  for (let v = 0; v <= 8; v++) { const y = 26 + v * 24; c.beginPath(); c.moveTo(36, y); c.lineTo(44, y); c.stroke(); }
  txt(c, '80', 22, 50, C.w, 13); txt(c, '60', 22, 98, C.w, 13); txt(c, '40', 22, 146, C.w, 13);
  c.fillStyle = C.y; c.fillRect(0, cy - 1.5, 50, 3);
  // altitude tape with readout
  c.fillStyle = '#3d4248'; c.fillRect(212, 14, 44, 210); for (let k = 0; k <= 8; k++) { const y = 26 + k * 24; c.beginPath(); c.moveTo(212, y); c.lineTo(220, y); c.stroke(); }
  txt(c, '600', 236, 46, C.w, 12); txt(c, '500', 236, 70, C.w, 12); txt(c, '400', 236, 166, C.w, 12); txt(c, '300', 236, 190, C.w, 12);
  c.fillStyle = '#000'; c.fillRect(208, cy - 11, 48, 22); c.strokeStyle = C.y; c.lineWidth = 1.5; c.strokeRect(208, cy - 11, 48, 22); txt(c, '500', 232, cy, C.g, 14);
  // bottom: baro setting and the two lighted labels
  c.fillStyle = '#000'; c.fillRect(0, 226, 256, 30); txt(c, '1013', 128, 240, C.c, 16); txt(c, 'HPA', 168, 241, C.c, 11);
  return cv;
}

function seg(text, w, h, col = '#ffb02e', bg = '#0a0f0c') {   // segmented-display window texture
  const cv = surface(Math.round(w * 6000), Math.round(h * 6000)); const c = cv.getContext('2d');
  c.fillStyle = bg; c.fillRect(0, 0, cv.width, cv.height); let fs = cv.height * 0.72; c.font = `600 ${fs}px "B612 Mono", monospace`;
  while (c.measureText(text).width > cv.width * 0.92 && fs > 6) { fs -= 1; c.font = `600 ${fs}px "B612 Mono", monospace`; }
  c.fillStyle = col; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(text, cv.width / 2, cv.height * 0.54); return cv;
}
function dcdu() {
  const [cv, c] = canvas(256); c.fillStyle = '#05070a'; c.fillRect(0, 0, 256, 256);
  c.strokeStyle = C.w; c.lineWidth = 2; c.beginPath(); c.moveTo(12, 168); c.lineTo(244, 168); c.moveTo(80, 176); c.lineTo(80, 246); c.moveTo(176, 176); c.lineTo(176, 246); c.stroke();
  txt(c, 'COM NOT AVAIL', 128, 196, C.a, 15); return cv;
}
// Every display unit: power, self test, brightness and content are driven by the systems (sim/systems.js)
// through set(name, state); content is redrawn only when what it shows changes.
export function paintDisplays(scene, refs) {
  const offMat = new THREE.MeshPhysicalMaterial({ color: 0x050607, roughness: 0.4, specularIntensity: 0.3, clearcoat: 0.1, clearcoatRoughness: 0.12, envMapIntensity: 0.3 });
  const make = (mesh, cv, bright = 1.0) => {
    if (!mesh) return null; const px = cv.width, tx = screenTexture(cv);
    const m = new THREE.MeshPhysicalMaterial({ color: 0x050607, map: tx, emissiveMap: tx, emissive: 0xffffff, emissiveIntensity: bright * 1.35, roughness: 0.4, specularIntensity: 0.3, clearcoat: 0.1, clearcoatRoughness: 0.12, envMapIntensity: 0.3 });   // anti-glare coated glass: soft reflections, no hot spot
    // LCD: faint RGB sub-pixel stripes and pixel grid visible up close, slightly lifted blacks, a touch of edge falloff
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uNightK = NIGHT_U; if (!/uNightK;/.test(sh.fragmentShader)) sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n#ifndef NIGHT_K\n#define NIGHT_K\nuniform float uNightK;\n#endif');
      // anti-glare coating: a lamp behind you leaves only a faint sheen on the glass, never a hot spot over the figures
      sh.fragmentShader = sh.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        reflectedLight.directSpecular *= 0.12;
        #ifdef USE_CLEARCOAT
          clearcoatSpecularDirect *= 0.06;
        #endif`);
      sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        { vec2 q = vEmissiveMapUv * ${px.toFixed(1)}; float sp = fract(q.x) * 3.0; vec3 sub = vec3(step(sp, 1.0), step(1.0, sp) * step(sp, 2.0), step(2.0, sp));
          float grid = smoothstep(0.0, 0.12, fract(q.y)) * smoothstep(0.0, 0.08, fract(q.x));
          float near = 1.0 - smoothstep(0.25, 0.6, max(fwidth(q.x), fwidth(q.y)));   // pixel structure only when it is larger than a screen pixel (no moire)
          totalEmissiveRadiance *= mix(vec3(1.0), sub * 2.2, 0.18 * near) * mix(1.0, mix(0.82, 1.0, grid), near);
          vec2 e = abs(vEmissiveMapUv - 0.5) * 2.0; totalEmissiveRadiance *= 1.0 - 0.12 * pow(max(e.x, e.y), 4.0);
          totalEmissiveRadiance += vec3(0.004, 0.005, 0.007) + vec3(${mesh.name === 'dcduScreen' ? '0.004, 0.003, 0.003' : '0.013, 0.019, 0.037'}) * emissive.r * (0.85 + 0.3 * ${tx.repeat.y < 0 ? '(1.0 - vEmissiveMapUv.y)' : 'vEmissiveMapUv.y'}) * uNightK; }`);
    };
    m.customProgramCacheKey = () => 'lcd2-' + px + (mesh.name === 'dcduScreen' ? 'd' : '');
    mesh.material = m; return { mesh, mat: m, tex: tx, bright, last: null };
  };
  const S = refs.screens || {};
  const navKey = (sys) => (sys.nav ? [Math.round(sys.nav.hdg * 4), Math.round(sys.nav.gs), Math.round((sys.nav.pitch ?? 0) * 8), Math.round((sys.nav.roll ?? 0) * 4), Math.round((sys.nav.ias ?? 0) * 3), Math.round((sys.nav.alt ?? 0) / 3), Math.round((sys.nav.vs ?? 0) / 50), JSON.stringify([sys.nav.fma?.athr, sys.nav.fma?.vert, sys.nav.fma?.lat, sys.nav.fma?.armed, sys.nav.fma?.ap, sys.nav.fma?.fd, sys.nav.fma?.lvrClb && Math.floor(Date.now() / 500) % 2, Math.round((sys.nav.fma?.fdP ?? 99) * 3), Math.round((sys.nav.fma?.fdR ?? 99) * 1.5), Math.round((sys.nav.fma?.acc ?? 0) * 5), sys.nav.fma?.spdM, sys.nav.fma?.spdT, sys.nav.fma?.altT]), sys.nav.fma?.ils ? [Math.round(sys.nav.fma.ils.locDots * 10), Math.round(sys.nav.fma.ils.gsDots * 10)] : 0, Math.round((sys.nav.ra ?? 0) / 10)] : null);   // the aircraft's movement
  const ir = (sys, i) => (sys.att ? sys.att[i] : sys.adirs[i].aligned);
  // the ND's own reasons to be drawn again: its knobs, the plan, and the sweep (four times a second while it paints)
  const ndKey = (sys, i) => { const own = sys.ownRef; if (!own) return 0; const v = (k) => own.sim.val(k), E = 'EFIS' + (i + 1), side = i ? 1 : -1;
    return [['ndMode', 'ndRange', 'CSTR', 'WPT', 'VOR.D', 'NDB', 'ARPT', 'nav1', 'nav2'].map((k) => v(`${E}.${k}`)), sys.fcuS.hdgSel || sys.fcuS.prevHdg > sys.t ? sys.fcuS.hdg : -1, own.nav.leg, own.nav.plan?.dest.icao, own.nav.plan?.rw?.id, !!own.nav.airports, sys.chrono?.[i], ['wxTilt', 'wxGain', 'wxMode', 'wxSys'].map((k) => v('wxRadar.' + k)),
      (v(`terr${side}.terrOnNd${side}`) || v('wxRadar.wxSys') !== 1) && v(E + '.ndMode') !== 4 ? Math.floor(performance.now() / 120) : 0]; };
  const units = {
    PFD1: [make(S.PFD1, pfd(-1)), (sys) => [ir(sys, 0), baroOf(sys, 0), navKey(sys), sys.law, sys.air?.[0], sys.metric, sys.fcuS.trk], (sys) => flags(pfd(-1, baroOf(sys, 0), sys.nav, sys), 'pfd', ir(sys, 0))],
    PFD2: [make(S.PFD2, pfd(1)), (sys) => [ir(sys, 1), baroOf(sys, 1), navKey(sys), sys.law, sys.air?.[1], sys.metric, sys.fcuS.trk], (sys) => flags(pfd(1, baroOf(sys, 1), sys.nav, sys), 'pfd', ir(sys, 1))],
    ND1: [make(S.ND1, nd()), (sys) => [ir(sys, 0), navKey(sys), ndKey(sys, 0)], (sys) => flags(nd(sys, 0), 'nd', ir(sys, 0))],
    ND2: [make(S.ND2, nd()), (sys) => [ir(sys, 1), navKey(sys), ndKey(sys, 1)], (sys) => flags(nd(sys, 1), 'nd', ir(sys, 1))],
    EWD: [make(S.EWD, ewdDraw(EMPTY)), (sys) => [sys.warnings.map((w) => w.text), sys.memos.map((m) => m.t + m.c), Math.round(sys.fuel.fob / 20), sys.toMemo, (sys.eng || []).map((e) => [e.fadec, e.n1.toFixed(1), Math.round(e.egt), e.n2.toFixed(1), Math.round(e.ff / 10), e.starting, e.ign, e.rev, e.running && sys.t - (sys.engStartedAt?.[0] ?? -99) < 10])], (sys) => ewdDraw(sys)],
    SD: [make(S.SD, sdDraw(EMPTY, 'DOOR')), (sys) => sdKey(sys), (sys) => sdDraw(sys, sys.sdPage)],
    ISIS: [make(S.ISIS, isis(), 0.9), () => [], () => isis()],
  };
  const mc = []; scene.traverse((o) => { if (o.name === 'mcduScreen') mc.push(o); });
  mc.sort((a, b) => a.getWorldPosition(new THREE.Vector3()).x - b.getWorldPosition(new THREE.Vector3()).x).forEach((o, i) => (units['MCDU' + (i + 1)] = [make(o, mcdu(''), 0.85), (sys) => [sys.mcduScratch[i], sys.mcdu?.[i]?.v, sys.mcdu?.[i]?.msg, sys.mcdu?.[i]?.page, sys.ownRef?.nav.leg, Math.floor((sys.t || 0) / (/PROG|FPLN|FUEL|POS/.test(sys.mcdu?.[i]?.page) ? 2 : 20))], (sys) => mcdu(sys.mcduScratch[i], sys.mcdu?.[i], sys)]));
  (refs.dcdu || []).forEach((u, i) => u.traverse((m) => { if (m.name === 'dcduScreen') units['DCDU' + (i + 1)] = [make(m, dcdu(), 0.7), () => [], () => dcdu()]; }));
  // small windows: RMP frequencies, rudder trim, transponder, clock
  const small = {};
  scene.traverse((o) => {
    if (o.name === 'rmpWin') (small.rmp = small.rmp || []).push(make(o, seg('', 0.05, 0.013), 0.7));
    if (o.name === 'rudTrimWin') small.rud = make(o, seg('R 0.0', 0.04, 0.013), 0.7);
    if (o.name === 'atcWin') small.atc = make(o, seg('7000', 0.045, 0.022), 0.7);
    if (o.name === 'fcuDisplay' || o.name === 'baroWin') (small.fcu = small.fcu || []).push(o);
  });
  if (refs.clock) refs.clock.traverse((m) => { if (m.name === 'clkWin1') make(m, seg('09:27 28', 0.045, 0.013, '#e8f0f4', '#081224'), 0.75); else if (m.name === 'clkWin0' || m.name === 'clkWin2') make(m, seg('', 0.034, 0.0104, '#e8f0f4', '#0a1a3a'), 0.5); });
  // Which screen is drawn when. Each frame draws at most one of them, the one that has waited longest for its turn, so
  // the cost is spread evenly and no frame is held up; the captain's flight display moves the most and comes round first.
  const EVERY = { PFD1: 66, PFD2: 110, ND1: 125, ND2: 200, EWD: 170, SD: 220, MCDU1: 120, MCDU2: 180, ISIS: 250, DCDU1: 500, DCDU2: 500 };
  const mgr = { onChange: () => {} };
  const show = (u, key, draw) => { if (u.last !== key) { u.last = key; setPicture(u.tex, draw()); mgr.onChange(); } };
  const segTxt = (u, str, w, h) => { if (!u) return; show(u, 'seg:' + str, () => seg(str, w, h)); };
  return Object.assign(mgr, {
    set(name, st) {
      const e = units[name]; if (!e || !e[0]) return; const src = st.show && st.show !== name && units[st.show] ? units[st.show] : e, u = e[0], keyFn = src === e ? e[1] : (s) => [st.show, src[1](s)], draw = src[2];
      if (!st.on) { u.job = null; if (u.mesh.material !== offMat) { u.mesh.material = offMat; u.last = null; mgr.onChange(); } return; }
      const ei = u.bright * 1.35 * (0.25 + 0.75 * st.brt); if (u.mat.emissiveIntensity !== ei) { u.mat.emissiveIntensity = ei; mgr.onChange(); }
      u.every = EVERY[name] || 250;
      if (st.test > 0) { const k = name === 'ISIS' ? 'init' + Math.ceil(st.test) : 'test', left = st.test; u.job = { key: () => k, draw: () => (name === 'ISIS' ? isisInit(left) : selfTest(name.startsWith('DCDU') ? 256 : 512)) }; }
      else u.job = { key: () => JSON.stringify(keyFn(st.sys)), draw: () => draw(st.sys) };
    },
    // once a frame
    paint() {
      const now = performance.now();
      for (let tries = 0; tries < 3; tries++) {
        let best = null, most = 1; for (const n in units) { const u = units[n][0]; if (!u?.job) continue; const w = u.last === null ? 1e9 : (now - (u.seen ?? 0)) / u.every; if (w > most) { most = w; best = u; } }
        if (!best) return; const u = best; u.seen = now;
        if (u.mesh.material === u.mat && u.tex.userData.waiting) continue;   // nobody has looked at the last one yet
        const k = u.job.key(); if (u.last === k) continue;
        u.last = k; setPicture(u.tex, u.job.draw()); if (u.mesh.material !== u.mat) u.mesh.material = u.mat; mgr.onChange(); return;
      }
    },
    small(st) {
      const S2 = st.sys; const pw = (u, on) => { if (!u) return; const m = on ? u.mat : offMat; if (u.mesh.material !== m) { u.mesh.material = m; mgr.onChange(); } };
      (small.rmp || []).forEach((u, i) => { const n = i < 2 ? 1 : 2; const on = n === 1 ? st.rmp1 : st.rmp2; pw(u, on); if (on) segTxt(u, st.test ? '888.888' : (i % 2 === 0 ? S2.rmpAct?.[n - 1] : S2.rmpStby?.[n - 1]) || '', 0.05, 0.013); });
      pw(small.rud, st.rudTrim); if (st.rudTrim) segTxt(small.rud, st.test ? '8 88.8' : (S2.rudTrim < -0.05 ? 'L ' : S2.rudTrim > 0.05 ? 'R ' : '  ') + Math.abs(S2.rudTrim).toFixed(1), 0.04, 0.013);
      pw(small.atc, st.atc); if (st.atc) segTxt(small.atc, st.test ? '8888' : S2.sqEntry ? S2.sqEntry.padEnd(4, '-') : S2.squawk, 0.045, 0.022);
      for (const o of small.fcu || []) { if (!o.userData.onMat) o.userData.onMat = o.material; const m = st.fcu ? o.userData.onMat : offMat; if (o.material !== m) { o.material = m; mgr.onChange(); } if (st.fcu && o.userData.draw && o.userData.draw(st.test ? 'test' : S2.fcu)) mgr.onChange(); }
    },
  });
}
const baroOf = (sys, i) => { const F = sys.fcuS; if (!F) return null; return { std: F.std[i], hpa: F.baro[i], txt: F.inHg[i] ? (F.baro[i] * 0.02953).toFixed(2) : String(F.baro[i]) }; };
const EMPTY = { eng: [], warnings: [], memos: [], fuel: { fob: 19080, pumps: [] }, apu: { n: 0, egt: 20, avail: false, flap: 0 }, elec: { batAmp: [0, 0] }, batV: [26.6, 26.6], hyd: { G: 0, B: 0, Y: 0 }, packs: [] };
const sdKey = (S) => [S.sdPage, Math.round(S.apu.n), Math.round(S.apu.egt / 5), S.apu.avail, S.apu.bleed, S.apu.flap > 0.98, S.apu.shutting, S.elec, S.batV.map((v) => v.toFixed(0)), S.extAvail,
  Math.round(S.hyd.G / 50), Math.round(S.hyd.B / 50), Math.round(S.hyd.Y / 50), S.hyd.ptu, S.fuel.xfeedOpen >= 1, S.fuel.pumps, S.packs, S.xbleedOpen, new Date().getUTCMinutes(),
  (S.eng || []).map((e) => [e.fadec, Math.round(e.oilP), Math.round(e.oilT), e.ign, e.startValve, e.starting, e.running]), S.bleedPsi];
// no attitude / heading until the IR is aligned: red ATT and HDG flags (as on the aircraft during alignment)
function flags(cv, kind, ok) {
  if (ok) return cv; const c = cv.getContext('2d'); c.save(); c.setTransform(2, 0, 0, 2, 0, 0);
  if (kind === 'pfd') { c.fillStyle = '#04060a'; c.beginPath(); c.moveTo(140, 96); c.lineTo(372, 96); c.lineTo(372, 410); c.lineTo(140, 410); c.fill(); c.fillRect(150, 430, 214, 44);
    txt(c, 'ATT', 256, 250, C.r, 26); txt(c, 'HDG', 256, 452, C.r, 22); }
  else { c.fillStyle = '#04060a'; c.fillRect(0, 0, 512, 512); txt(c, 'HDG', 256, 120, C.r, 24); txt(c, 'MAP NOT AVAIL', 256, 300, C.r, 20); }
  c.restore(); return cv;
}
