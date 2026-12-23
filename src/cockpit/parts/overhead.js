// A320 overhead: every panel, legend and control in its real place and proportion.
// All positions are read off one flat drawing of the real panel, in its own units ("u": 1 u = 0.808 mm), so the
// widths, the spacing and the outline (long centre column, side columns cut away toward the windshield) are the
// aircraft's. x runs 172 (left edge) to 960 (right edge); y runs down: aft overhead 0-627, main overhead 643-1235.
import { buildRealPanel } from './realpanel.js';

const S = 0.64 / 792, CX = 566;
export const OVHD = { mainAft: 643, mainFwd: 1235, S };
const MM = 0.001;
// items for one system panel. X, Y turn the panel's own picture units into drawing units
const A = { cap: 2.35, title: 3.2, small: 2.05 };
const kit = (p, X, Y) => {
  const at = (x, y) => ({ x: (X(x) - CX) * S, y: -Y(y) * S, p });
  const k = {
    at,
    c: (x, y, s, cap = A.cap, o = {}) => ({ t: 'text', ...at(x, y), s, cap, ...o }),
    T: (x, y, s, cap = A.title) => ({ t: 'text', ...at(x, y), s, cap, free: true }),
    sm: (x, y, s, o = {}) => ({ t: 'text', ...at(x, y), s, cap: A.small, free: true, ...o }),
    box: (x, y, s) => ({ t: 'text', ...at(x, y), s, cap: 2.3, boxed: true, free: true }),
    v: (x, y, s, cap = 2.0, st = 2.75) => s.split('').map((ch, i) => { const q = at(x, y); return { t: 'text', ...q, y: q.y + ((s.length - 1) / 2 - i) * st * MM, s: ch, cap, free: true }; }).filter((i) => i.s !== ' '),
    b: (x, y, top, bot, id, o = {}) => ({ t: 'pb', ...at(x, y), legends: [top, bot], id, ...o }),
    r: (x, y, id, r) => ({ t: 'rbtn', ...at(x, y), id, r }),
    g: (x, y, id, style) => ({ t: 'toggle', ...at(x, y), id, style }),
    k: (x, y, id, o = {}) => ({ t: 'knob', ...at(x, y), id, ...o }),
    l: (pts, o = {}) => ({ t: 'line', pts: pts.map(([x, y]) => { const q = at(x, y); return [q.x, q.y]; }), ...o }),
    G: (pts, w = 0.95) => k.l(pts, { g: true, w }),
    a: (x, y, dir) => ({ t: 'arrow', ...at(x, y), dir }),
    br: (x0, x1, y, g = true) => { const q = at(x0, y), r = at(x1, y), d = 1.9 * MM; return { t: 'line', g, w: 0.65, pts: [[q.x, q.y - d], [q.x, q.y], [r.x, r.y], [r.x, r.y - d]] }; },
    o: (x, y, r, o = {}) => ({ t: 'circ', ...at(x, y), r, g: true, ...o }),
    n: (x, y, w, h, s, id, o = {}) => ({ t: 'annun', ...at(x, y), w, h, s, id, ...o }),
  };
  return k;
};
const cen = (p, y0) => kit(p, (x) => 349 + x / 2.6186, (y) => y0 + y / 2.6186);
const lef = (p, y0) => kit(p, (x) => 171 + x / 3.798, (y) => y0 + y / 3.798);
const rig = (p, y0) => kit(p, (x) => 783 + x / 3.798, (y) => y0 + y / 3.798);
const low = (p) => kit(p, (x) => 345 + x / 3.6, (y) => 980 + y / 3.6);
const abs = (p) => kit(p, (x) => x, (y) => y);
const aL = (p) => kit(p, (x) => 168 + x / 2.6, (y) => y / 2.6), aR = (p) => kit(p, (x) => 560 + x / 2.6, (y) => y / 2.6);

// ================================================================= centre column
function fire() { const K = cen('fire', 712), { c, T, b, r, l } = K; const out = [];
  for (const [n, x, a1, a2, tx] of [['ENG 1', 237, 82, 393, 82], ['ENG 2', 885, 731, 1041, 1041]]) { const id = n.replace(' ', '');
    out.push(T(x, 32, n, 5.4), b(x, 106, 'FIRE', 'PUSH', 'fire' + id, { guard: 'fire', w: 54, h: 31 }), c(a1, 27, 'AGENT 1'), b(a1, 70, 'SQUIB', 'DISCH', 'agent1' + id), c(a2, 27, 'AGENT 2'), b(a2, 70, 'SQUIB', 'DISCH', 'agent2' + id), c(tx, 117, 'TEST', 2.1), r(tx, 143, 'test' + id, 5.6)); }
  out.push(T(562, 14, 'APU', 5.0), b(562, 75, 'FIRE', 'PUSH', 'fireAPU', { guard: 'fire', w: 54, h: 27 }), b(481, 147, 'SQUIB', 'DISCH', 'agentAPU', { h: 15.8, w: 17.6 }), K.sm(548, 158, 'AGENT'), K.sm(640, 128, 'TEST'), r(641, 151, 'testAPU', 5.4), l([[438, 18], [438, 152]]), l([[678, 18], [678, 152]]), l([[52, 178], [440, 178]]), l([[525, 178], [1074, 178]]));
  return [...out, ...K.v(22, 90, 'FIRE', 3.1, 4.6), ...K.v(1104, 90, 'FIRE', 3.1, 4.6), l([[42, 40], [42, 140]]), l([[1084, 40], [1084, 140]])]; }
function hyd() { const K = cen('hyd', 782.5), { c, b, G, a, br } = K; return [
  K.box(235, 17, 'GREEN'), K.box(566, 17, 'BLUE'), K.box(891, 17, 'YELLOW'),
  G([[235, 70], [235, 27]], 1.5), a(235, 32, 'up'), G([[235, 42], [548, 42]]), G([[584, 42], [700, 42]]), a(330, 42, 'left'), a(640, 42, 'left'), K.o(566, 42, 18 * 0.3086, { a0: 0, a1: 180, w: 0.95 }), G([[758, 42], [891, 42]]), a(812, 42, 'right'),
  G([[891, 70], [891, 27]], 1.5), a(891, 32, 'up'), G([[891, 52], [1010, 52], [1010, 66]]), a(945, 52, 'left'), G([[566, 62], [566, 27]], 1.5), a(566, 32, 'up'),
  br(185, 285, 70), c(235, 80, 'ENG 1 PUMP'), b(235, 125, 'FAULT', 'OFF', 'eng1Pump'),
  c(385, 57, 'RAT MAN ON', A.cap, { free: true }), G([[452, 48], [462, 48], [462, 66], [452, 66]], 0.65), G([[462, 57], [566, 57]]), a(515, 57, 'right'), b(395, 113, '', '', 'ratManOn', { guard: 'red', h: 23 }),
  br(518, 614, 64), c(566, 72, 'ELEC PUMP'), b(566, 118, 'FAULT', 'OFF', 'blueElec', { guard: 'cage' }), ...K.v(614, 120, 'AUTO'),
  c(728, 42, 'PTU', 2.2, { free: true }), G([[712, 31], [703, 31], [703, 53], [712, 53]], 0.65), G([[745, 31], [754, 31], [754, 53], [745, 53]], 0.65), b(729, 86, 'FAULT', 'OFF', 'ptu'), ...K.v(776, 86, 'AUTO'),
  br(841, 941, 70), c(891, 80, 'ENG 2 PUMP'), b(891, 125, 'FAULT', 'OFF', 'eng2Pump'), br(965, 1057, 66), c(1010, 76, 'ELEC PUMP'), b(1010, 118, 'FAULT', 'ON', 'yellowElec'),
  ...K.v(30, 95, 'HYD', 3.1, 5.6), ...K.v(1096, 95, 'HYD', 3.1, 5.6), K.l([[12, 30], [12, 160]]), K.l([[1114, 30], [1114, 160]]), K.l([[52, 164], [1074, 164]], { w: 0.7 })]; }
function fuel() { const K = cen('fuel', 847), { c, b, G, a, br } = K; return [
  K.box(239, 16, 'ENG 1'), K.box(457, 16, 'APU'), K.box(887, 16, 'ENG 2'),
  G([[239, 63], [239, 26]], 1.5), a(239, 31, 'up'), G([[457, 42], [457, 26]], 1.5), a(457, 31, 'up'), G([[887, 63], [887, 26]], 1.5), a(887, 31, 'up'), G([[239, 42], [887, 42]]), G([[472, 42], [472, 63]]), G([[655, 42], [655, 63]]),
  K.sm(563, 5, 'X FEED', { cap: 1.95 }), b(563, 41, 'OPEN', 'ON', 'xfeed', { h: 17 }),
  br(145, 322, 63), c(233, 71, 'L TK PUMPS', 2.2, { free: true }), K.sm(190, 82, '1'), K.sm(276, 82, '2'), b(190, 118, 'FAULT', 'OFF', 'ltk1', { h: 17.6 }), b(276, 118, 'FAULT', 'OFF', 'ltk2', { h: 17.6 }),
  br(420, 545, 63), K.sm(505, 70, 'CTR TK'), K.sm(462, 82, 'PUMP 1'), b(467, 118, 'FAULT', 'OFF', 'ctr1', { h: 17.6 }), K.sm(563, 80, 'MODE SEL', { cap: 1.95 }), b(563, 118, 'FAULT', 'MAN', 'fuelMode', { h: 17.6 }), ...K.v(610, 118, 'AUTO'),
  br(590, 712, 63), K.sm(628, 70, 'CTR TK'), K.sm(668, 82, 'PUMP 2'), b(661, 118, 'FAULT', 'OFF', 'ctr2', { h: 17.6 }),
  br(804, 982, 63), c(893, 71, 'R TK PUMPS', 2.2, { free: true }), K.sm(846, 82, '1'), K.sm(934, 82, '2'), b(846, 118, 'FAULT', 'OFF', 'rtk1', { h: 17.6 }), b(934, 118, 'FAULT', 'OFF', 'rtk2', { h: 17.6 }),
  ...K.v(30, 62, 'FUEL', 3.1, 5.6), ...K.v(1096, 62, 'FUEL', 3.1, 5.6), K.l([[12, 10], [12, 112]]), K.l([[1114, 10], [1114, 112]])]; }
function elec() { const K = cen('elec', 906), { c, b, G, a, br } = K; return [
  K.sm(126, 10, 'COMMERCIAL'), b(126, 46, 'FAULT', 'OFF', 'commercial', { h: 17.4 }), K.sm(126, 81, 'GALY & CAB'), b(126, 117, 'FAULT', 'OFF', 'galyCab', { h: 17.4 }), ...K.v(171, 117, 'AUTO'),
  K.box(232, 28, 'DC BUS 1'), K.box(243, 104, 'AC BUS 1'), G([[240, 92], [240, 39]], 1.5), a(240, 58, 'up'), K.box(898, 28, 'DC BUS 2'), K.box(887, 104, 'AC BUS 2'), G([[890, 92], [890, 39]], 1.5), a(890, 58, 'up'),
  c(385, 18, 'BAT 1', 2.2, { free: true }), K.n(385, 54, 24, 9, '', 'bat1V', { lcd: true }), K.sm(507, 12, '1'), K.sm(535, 12, 'BAT'), K.sm(563, 12, '2'), b(507, 54, 'FAULT', 'OFF', 'bat1', { w: 17.0 }), b(563, 54, 'FAULT', 'OFF', 'bat2', { w: 17.0 }), c(682, 18, 'BAT 2', 2.2, { free: true }), K.n(682, 54, 24, 9, '', 'bat2V', { lcd: true }),
  K.sm(790, 42, 'AC ESS FEED'), b(790, 79, 'FAULT', 'ALTN', 'acEssFeed'), K.box(567, 104, 'AC ESS BUS'), G([[288, 104], [514, 104]]), a(513, 104, 'right'), G([[842, 104], [622, 104]]), a(621, 104, 'left'),
  G([[240, 115], [240, 162]], 1.5), G([[890, 115], [890, 162]], 1.5), G([[240, 156], [890, 156]]), c(565, 131, 'BUS TIE', 2.2, { free: true }), b(565, 168, 'FAULT', 'OFF', 'busTie'), ...K.v(612, 170, 'AUTO'),
  br(192, 292, 164), c(243, 176, 'GEN 1'), b(243, 220, 'FAULT', 'OFF', 'gen1'), c(130, 172, 'IDG 1'), b(130, 218, 'FAULT', '', 'idg1', { guard: 'redcage' }), G([[164, 226], [210, 226]]),
  c(425, 176, 'APU GEN'), b(425, 220, 'FAULT', 'OFF', 'apuGen'), G([[458, 232], [545, 232], [545, 200]]), G([[585, 200], [585, 232], [668, 232]]), c(700, 176, 'EXT PWR'), b(700, 220, 'AVAIL', 'ON', 'extPwr'),
  br(838, 938, 164), c(887, 176, 'GEN 2'), b(887, 220, 'FAULT', 'OFF', 'gen2'), c(1000, 172, 'IDG 2'), b(1000, 218, 'FAULT', '', 'idg2', { guard: 'redcage' }), G([[920, 226], [966, 226]]),
  ...K.v(30, 125, 'ELEC', 3.1, 6), ...K.v(1096, 125, 'ELEC', 3.1, 6), K.l([[12, 62], [12, 190]]), K.l([[1114, 62], [1114, 190]]), K.l([[42, 253], [1084, 253]], { w: 0.6 })]; }
function airCond() { const K = low('airCond'), { c, sm, b, G, a, br } = K; const T7 = [-135, -90, -45, 0, 45, 90, 135]; return [
  sm(212, 109, 'PACK FLOW', { cap: 2.25 }), sm(212, 124, 'NORM'), sm(133, 158, 'LO'), sm(296, 158, 'HI'), K.k(214, 200, 'packFlow', { ticks: [-52, 0, 52], arc: 52 }), c(180, 257, 'PACK 1'), b(180, 306, 'FAULT', 'OFF', 'pack1'),
  ...[['COCKPIT', 562, 'tCkpt'], ['FWD CABIN', 790, 'tFwd'], ['AFT CABIN', 1019, 'tAft']].flatMap(([n, x, id]) => [K.box(x, 117, n), G([[x, 144], [x, 128]], 0.8), a(x, 137, 'up'), sm(x - 78, 246, 'COLD'), sm(x + 74, 246, 'HOT'), K.k(x, 200, id, { ticks: T7, arc: 135 })]),
  c(1351, 143, 'HOT AIR'), b(1352, 196, 'FAULT', 'OFF', 'hotAir'), c(1408, 256, 'PACK 2'), b(1408, 306, 'FAULT', 'OFF', 'pack2'),
  G([[363, 330], [363, 256], [1250, 256], [1250, 330]], 1.2), G([[363, 305], [566, 305]]), G([[614, 305], [996, 305]]), G([[1040, 305], [1250, 305]]), K.o(590, 305, 24 * S * 1000 / 3.6, { a0: 180, a1: 360, w: 0.95 }), G([[590, 318], [590, 256]]), a(590, 268, 'up'), K.o(1018, 305, 22 * S * 1000 / 3.6, { w: 0.95 }),
  K.box(363, 284, 'PACK 1'), K.box(1249, 284, 'PACK 2'), a(363, 318, 'up'), G([[472, 305], [472, 316]], 0.8), a(472, 317, 'down'), sm(472, 337, 'START'), G([[698, 305], [698, 330]], 0.8), a(698, 316, 'up'), G([[803, 305], [803, 330]], 0.8), a(803, 316, 'up'), G([[1118, 305], [1118, 316]], 0.8), a(1118, 317, 'down'), sm(1118, 337, 'START'), sm(1018, 274, 'X BLEED'),
  br(294, 420, 334), c(358, 346, 'ENG 1 BLEED'), b(354, 402, 'FAULT', 'OFF', 'eng1Bleed'), br(542, 637, 320), c(586, 332, 'RAM AIR'), b(583, 394, '', 'ON', 'ramAir', { guard: 'cage', h: 20 }), br(662, 736, 334), sm(698, 347, 'GND HP'), br(742, 858, 334), c(797, 346, 'APU BLEED'), b(792, 402, 'FAULT', 'ON', 'apuBleed'),
  sm(1018, 331, 'AUTO'), sm(930, 361, 'SHUT'), sm(1106, 358, 'OPEN'), K.k(1018, 408, 'xbleed', { ticks: [-52, 0, 52], arc: 52 }), br(1172, 1298, 334), c(1236, 346, 'ENG 2 BLEED'), b(1230, 402, 'FAULT', 'OFF', 'eng2Bleed'),
  ...K.v(68, 215, 'AIR', 3.1, 5.6), ...K.v(68, 340, 'COND', 3.1, 5.6), ...K.v(1506, 215, 'AIR', 3.1, 5.6), ...K.v(1506, 340, 'COND', 3.1, 5.6), K.l([[44, 170], [44, 395]]), K.l([[1530, 170], [1530, 395]]), K.l([[80, 460], [1490, 460]], { w: 0.6 })]; }
function forward() { const I = low('antiIce'), H = low('probeHeat'), C = low('cabPress'), E = low('extLt'), P = low('apu'), N = low('signsIntLt'); return [
  I.T(384, 495, 'ANTI ICE'), I.c(149, 517, 'WING'), I.b(149, 568, 'FAULT', 'ON', 'wing'), I.c(448, 517, 'ENG 1'), I.b(450, 568, 'FAULT', 'ON', 'eng1'), I.c(590, 517, 'ENG 2'), I.b(590, 568, 'FAULT', 'ON', 'eng2'),
  I.l([[208, 507], [208, 618]]), I.l([[389, 507], [389, 618]]), I.l([[645, 507], [645, 618]]), I.l([[897, 507], [897, 618]]), I.l([[80, 640], [1490, 640]], { w: 0.7 }), I.l([[48, 555], [48, 830]]), I.l([[1526, 555], [1526, 830]]),
  H.T(794, 495, 'PROBE/WINDOW', 2.9), H.T(792, 514, 'HEAT', 2.9), H.b(790, 568, 'FAULT', 'ON', 'probeHeat', { h: 17.6 }), ...H.v(846, 570, 'AUTO'),
  C.T(1100, 493, 'CABIN PRESS', 2.9), C.c(976, 518, 'MAN V/S CTL', 2.1), C.g(978, 573, 'manVs'), C.sm(1047, 539, 'UP'), C.sm(1047, 599, 'DN'), C.c(1109, 519, 'MODE SEL', 2.1), C.b(1109, 568, 'FAULT', 'MAN', 'modeSel', { h: 17.6 }), ...C.v(1166, 570, 'AUTO'),
  C.sm(1268, 491, 'LDG ELEV AUTO', { cap: 1.95 }), C.k(1272, 572, 'ldgElev', { r: 8.6, ticks: [-150, -130, -110, -90, -70, -50, -30, 0, 22, 44, 66, 88, 110, 132, 154], range: [0, 154] }), ...[['14', 1213, 542], ['12', 1212, 585], ['10', 1231, 624], ['8', 1270, 628], ['6', 1306, 618], ['4', 1328, 584], ['2', 1328, 542], ['0', 1310, 513]].map(([s, x, y]) => C.sm(x, y, s, { cap: 1.6 })), C.c(1428, 498, 'DITCHING', 2.1), C.b(1428, 562, '', 'ON', 'ditching', { guard: 'cage', h: 20 }),
  E.T(363, 660, 'EXT LT', 2.9), E.sm(142, 661, 'STROBE'), E.sm(142, 676, 'ON'), E.g(142, 725, 'strobe', 'ribbed'), ...E.v(196, 724, 'AUTO'), E.sm(142, 774, 'OFF'), E.sm(282, 661, 'BEACON'), E.sm(282, 676, 'ON'), E.g(282, 725, 'beacon', 'ribbed'), E.sm(282, 774, 'OFF'), E.sm(436, 661, 'WING'), E.sm(436, 676, 'ON'), E.g(436, 725, 'wingLt'), E.sm(436, 774, 'OFF'),
  E.sm(604, 658, 'NAV & LOGO'), E.sm(604, 676, '2'), E.g(604, 725, 'navLogo', 'ribbed'), E.sm(672, 725, '1'), E.sm(604, 776, 'OFF'),
  E.sm(155, 790, 'RWY TURN OFF', { cap: 1.95 }), E.sm(155, 804, 'ON'), E.g(155, 853, 'rwyTurnOff'), E.sm(155, 903, 'OFF'), E.sm(376, 789, 'LAND'), E.l([[298, 797], [298, 789], [346, 789]]), E.l([[406, 789], [493, 789], [493, 797]]), E.sm(302, 804, 'L'), E.sm(456, 804, 'R'), E.g(302, 853, 'landL', 'tbar'), E.g(456, 853, 'landR', 'tbar'), E.sm(378, 822, 'ON'), E.sm(378, 853, 'OFF'), E.sm(380, 890, 'RETRACT', { cap: 1.9 }),
  E.sm(604, 802, 'NOSE'), E.g(604, 853, 'nose'), E.sm(660, 828, 'T.O'), E.sm(666, 853, 'TAXI'), E.sm(662, 879, 'OFF'), E.l([[700, 655], [700, 900]]),
  P.T(790, 661, 'APU', 2.9), P.sm(787, 693, 'MASTER SW'), P.b(790, 744, 'FAULT', 'ON', 'apuMaster'), P.sm(787, 797, 'START'), P.b(790, 848, 'AVAIL', 'ON', 'apuStart'), P.l([[860, 655], [860, 900]]),
  N.sm(962, 660, 'OVHD INTEG LT'), N.k(964, 720, 'ovhdInteg', { style: 'knurl', r: 7.6, ticks: [-130, 130], arc: 130 }), N.sm(906, 759, 'OFF'), N.sm(1012, 759, 'BRT'), N.sm(1102, 660, 'ICE IND &'), N.sm(1108, 675, 'STBY COMPASS', { cap: 1.95 }), N.g(1108, 725, 'iceInd'), N.T(1205, 655, 'INT LT', 2.9), N.sm(1237, 677, 'DOME'), N.g(1240, 725, 'dome', 'ribbed'), N.sm(1296, 689, 'BRT'), N.sm(1303, 719, 'DIM'), N.sm(1296, 753, 'OFF'), N.sm(1394, 668, 'ANN LT'), N.g(1396, 725, 'annLt'), N.sm(1457, 689, 'TEST'), N.sm(1453, 719, 'BRT'), N.sm(1453, 757, 'DIM'),
  N.l([[882, 779], [1488, 779]]), N.sm(957, 790, 'SEAT BELTS'), N.sm(960, 804, 'ON'), N.g(958, 853, 'seatBelts'), N.sm(958, 903, 'OFF'), N.sm(1084, 790, 'NO SMOKING'), N.sm(1087, 804, 'ON'), N.g(1087, 853, 'noSmoking'), ...N.v(1147, 850, 'AUTO'), N.sm(1087, 903, 'OFF'), N.l([[1183, 806], [1183, 900]]), N.T(1236, 792, 'SIGNS', 2.7), N.sm(1346, 801, 'EMER EXIT LT', { cap: 1.95 }), N.b(1240, 848, '', 'OFF', 'emerExitOff', { cap4: 1 }), N.g(1368, 853, 'emerExit', 'lock'), N.sm(1427, 822, 'ON'), N.sm(1430, 850, 'ARM'), N.sm(1427, 881, 'OFF')]; }

// ================================================================= left column
function paVideo() { const K = lef('paVideo', 660); return [K.c(275, 45, 'PA'), K.b(275, 99, 'CALL', 'ON', 'paKey', { dots: 1 }), K.l([[468, 15], [468, 150]]), K.sm(545, 20, 'COCKPIT'), K.sm(543, 38, 'DOOR VIDEO', { cap: 1.95 }), K.b(543, 99, '', 'OFF', 'doorVideo')]; }
function adirs() { const K = lef('adirs', 703.7), { c, b, sm } = K; const out = [K.T(345, 20, 'ADIRS'), K.n(345, 60, 22, 8.4, 'ON BAT', 'onBat')];
  for (const [n, x] of [['1', 147], ['3', 340], ['2', 533]]) out.push(c(x, 118, 'IR ' + n), b(x, 165, 'FAULT', 'OFF', 'ir' + n), sm(x, 217, 'NAV'), sm(x - 76, 253, 'OFF'), sm(x + 78, 253, 'ATT'), K.k(x, 300, 'irSel' + n, { ticks: [-52, 0, 52], arc: 52 }), c(x, 360, 'ADIR ' + n, 2.05), b(x, 410, 'FAULT', 'OFF', 'adr' + n));
  return out; }
const threeAcross = (K, title, tx, ty, list, y, cy) => [K.T(tx, ty, title), ...list.flatMap(([n, x]) => [K.c(x, cy, n), K.b(x, y, 'FAULT', 'OFF', n.replace(' ', ''))])];
const fltCtl1 = () => threeAcross(lef('fltCtl1', 859.5), 'FLT CTL', 352, 34, [['ELAC 1', 290], ['SEC 1', 415], ['FAC 1', 540]], 114, 60);
function sideL() { const V = lef('evac', 911), M = lef('emerElec', 949), Q = lef('gpws', 995), R = lef('rcdr', 1036), O = lef('oxygen', 1067), W = lef('callsWiper', 1113);
  const L = (K, y, a = 40, z = 640) => K.l([[a, y], [z, y]], { w: 0.6 }); return [
  V.T(355, 7, 'EVAC', 2.9), V.c(262, 20, 'COMMAND'), V.b(262, 74, 'EVAC', 'ON', 'evacCmd', { guard: 'cage' }), V.sm(403, 34, 'HORN SHUT OFF', { cap: 1.9 }), V.r(415, 84, 'hornShutOff', 8), V.sm(560, 20, 'CAPT & PURS', { cap: 1.95 }), V.g(562, 80, 'evacSel'), V.sm(620, 118, 'CAPT'), L(V, 137),
  M.T(350, 10, 'EMER ELEC PWR', 2.9), M.sm(112, 22, 'EMER GEN TEST', { cap: 1.85 }), M.b(122, 96, '', '', 'emerGenTest', { guard: 'black', h: 22 }), M.l([[195, 40], [195, 150]]), M.c(262, 50, 'GEN 1 LINE', 2.0), M.b(265, 107, 'SMOKE', 'OFF', 'gen1Line'), M.sm(400, 28, 'RAT &', { cap: 1.9 }), M.c(398, 50, 'EMER GEN', 2.0), M.b(405, 107, 'FAULT', '', 'ratEmerGen'), M.sm(518, 22, 'MAN ON'), M.b(512, 92, '', '', 'emerManOn', { guard: 'red', h: 22 }), ...M.v(577, 96, 'AUTO'), L(M, 166),
  Q.T(285, 14, 'GPWS', 2.9), Q.l([[165, 34], [165, 150]]), ...[['TERR', 105, 'FAULT', 'OFF'], ['SYS', 230, 'FAULT', 'OFF'], ['G/S', 352, '', 'OFF', 'MODE'], ['FLAP', 460, '', 'OFF', 'MODE'], ['LDG', 568, '', 'ON', 'FLAP 3']].flatMap(([n, x, t, b2, n2], i) => [...(n2 ? [Q.c(x, 24, n, 1.95), Q.c(x, 44, n2, 1.95)] : [Q.c(x, 44, n)]), Q.b(x, 100, t, b2, 'gpws' + [101, 228, 352, 458, 568][i])]), L(Q, 148),
  R.T(405, 2, 'RCDR', 2.9), R.c(258, 26, 'GND CTL'), R.b(262, 80, '', 'ON', 'gndCtl'), ...R.v(322, 80, 'AUTO'), R.sm(412, 24, 'CVR ERASE'), R.r(412, 76, 'cvrErase', 8), R.sm(560, 24, 'CVR TEST'), R.r(560, 76, 'cvrTest', 8), L(R, 126),
  O.T(385, 16, 'OXYGEN', 2.9), O.sm(255, 34, 'MASK MAN ON', { cap: 1.95 }), O.b(256, 104, '', '', 'maskManOn', { guard: 'red', h: 22 }), ...O.v(322, 112, 'AUTO'), O.c(415, 62, 'PASSENGER', 2.0), O.b(417, 112, 'SYS ON', '', 'paxOxy'), O.l([[486, 34], [486, 158]]), O.sm(566, 28, 'CREW'), O.c(566, 48, 'SUPPLY', 2.0), O.b(568, 108, '', 'OFF', 'crewOxy'), L(O, 172),
  W.T(334, 6, 'CALLS', 2.9), ...[['MECH', 112], ['ALL', 230], ['FWD', 345], ['AFT', 460]].flatMap(([n, x]) => [W.sm(x, 42, n), W.r(x, 96, 'call' + n, 8)]), W.sm(570, 14, 'EMER'), W.b(568, 84, 'CALL', 'ON', 'emerCall', { guard: 'cage' }), L(W, 156, 60),
  W.sm(275, 176, 'RAIN RPLNT', { cap: 2.6 }), W.r(270, 232, 'rainRplnt', 8), W.T(500, 172, 'WIPER', 2.6), W.sm(488, 194, 'OFF'), W.sm(604, 206, 'SLOW'), W.sm(612, 270, 'FAST'), W.k(515, 260, 'wiperL', { ticks: [-30, 45, 95] })]; }

// ================================================================= right column
function acp() { const K = rig('acp', 645.5), out = []; const { sm } = K;
  [['CALL', 'VHF 1', 104], ['CALL', 'VHF 2', 178], ['CALL', 'VHF 3', 252], ['CALL', 'HF 1', 326], ['CALL', 'HF 2', 400], ['MECH', 'INT', 474], ['ATT', 'CAB', 548]].forEach(([k, n, x]) => out.push({ t: 'key', ...K.at(x, 44), w: 14.6, h: 9, s: k, id: 'acpT' + n }, sm(x, 82, n.replace(' ', ''), { cap: 1.95 }), K.k(x, 118, 'acpV' + n, { style: 'round', r: 5 })));
  out.push(sm(126, 160, 'INT'), { ...K.g(126, 196, 'acpIntRad'), r: 6 }, sm(80, 212, 'RAD'), { t: 'key', ...K.at(248, 196), w: 16, h: 9, s: 'VOICE', id: 'acpVoice' }, { t: 'key', ...K.at(332, 196), w: 16, h: 9, s: 'RESET', id: 'acpReset' }, K.k(446, 192, 'acpPA', { style: 'round', r: 5 }), sm(494, 194, 'PA'), K.l([[522, 170], [594, 170], [594, 218], [522, 218], [522, 170]]), { t: 'key', ...K.at(558, 194), w: 14.6, h: 9, s: '', id: 'acpPAkey' });
  [['VOR 1', 104], ['VOR 2', 178], ['MKR', 252], ['ILS', 326], ['MLS', 400], ['ADF 1', 474], ['ADF 2', 548]].forEach(([n, x], i) => { out.push(sm(x, 238, n.replace(' ', ''), { cap: 1.95 }), K.k(x, 272, 'acpR' + n, { style: 'round', r: 5 })); }); return out; }
const fltCtl2 = () => threeAcross(rig('fltCtl2', 912), 'FLT CTL', 340, 16, [['ELAC 2', 145], ['SEC 2', 273], ['SEC 3', 397], ['FAC 2', 525]], 104, 52);
function sideR() { const V = rig('cargoVent', 957), C = rig('cargoSmoke', 1024.5), N = rig('vent', 1066), E = rig('engMan', 1110), W = rig('wiperR', 1155); const L = (K, y, a = 30, z = 640) => K.l([[a, y], [z, y]], { w: 0.6 }); return [
  V.T(332, 16, 'CARGO VENT', 2.9), V.l([[326, 34], [326, 240]]), V.sm(552, 44, 'AFT ISOL VALVE', { cap: 1.95 }), V.b(556, 96, 'FAULT', 'OFF', 'aftIsol'), L(V, 248),
  C.T(320, 22, 'CARGO SMOKE', 2.9), C.sm(100, 16, 'DISCH'), C.b(105, 92, 'DISCH', '', 'cargoDisch1', { guard: 'red', h: 22 }), C.c(196, 62, 'FWD', 2.1, { free: true }), C.b(198, 114, 'SMOKE', '', 'fwdSmoke', { w: 17.4 }), C.sm(326, 62, 'TEST'), C.r(326, 114, 'smokeTest', 8), C.c(462, 62, 'AFT', 2.1, { free: true }), C.b(460, 114, 'SMOKE', '', 'aftSmoke', { w: 17.4 }), C.sm(556, 16, 'DISCH'), C.b(553, 92, 'DISCH', '', 'cargoDisch2', { guard: 'red', h: 22 }), L(C, 166),
  N.T(328, 20, 'VENTILATION', 2.8), N.c(108, 54, 'BLOWER'), N.b(110, 108, 'FAULT', 'OVRD', 'blower'), ...N.v(172, 110, 'AUTO'), N.c(250, 54, 'EXTRACT'), N.b(252, 108, 'FAULT', 'OVRD', 'extract'), ...N.v(316, 110, 'AUTO'), N.l([[470, 26], [470, 150]]), N.c(556, 54, 'CAB FANS'), N.b(556, 108, '', 'OFF', 'cabFans'), L(N, 158),
  E.T(332, 8, 'ENG', 2.8), E.sm(182, 20, 'MAN START'), E.sm(490, 20, 'N1 MODE'), E.l([[108, 38], [108, 28], [256, 28], [256, 38]]), E.l([[418, 38], [418, 28], [566, 28], [566, 38]]), E.l([[328, 34], [328, 158]]), ...[[108, 'manStart1'], [256, 'manStart2'], [418, 'n1Mode1'], [566, 'n1Mode2']].flatMap(([x, id], i) => [E.sm(x, 48, String(i % 2 + 1)), E.b(x, 112, '', 'ON', id, { guard: 'cage' })]), L(E, 170, 30, 610),
  W.T(150, 16, 'WIPER', 2.6), W.sm(156, 36, 'OFF'), W.sm(268, 44, 'SLOW'), W.sm(278, 108, 'FAST'), W.k(172, 104, 'wiperR', { ticks: [-30, 45, 95] }), W.sm(410, 18, 'RAIN RPLNT', { cap: 2.6 }), W.r(402, 72, 'rainRplnt', 7.6)]; }

// ================================================================= aft overhead
const CB = [   // row letter, y, breakers left to right (g = green collar, o = blank plug), captions [column, lines...], groups [from, to, title]
  ['HA', 50, 'g3 g3 g3 g3 g3 g3 g3 g3 g7½ g7½ g7½ g7½ - o', [[1, 'CREW', 'OXY', 'SPLY'], [3, 'CTL & WARN'], [6.5, 'ACTUATION'], [9, 'L FWD'], [10, 'R FWD'], [11, 'L AFT'], [12, 'R AFT'], [14, 'HF1']], [[1, 8, 'OXYGEN'], [9, 12, 'COM'], [14, 14, 'COM']]],
  ['H', 101, '3 o 5 3 g7½ g7½ g3 3 o g3 3 o o 3', [[1, 'CIDS', 'FWD ATTND', 'ESS'], [3, 'XFMR', '115V 5V', 'ESS BUS'], [4, 'ICE IND', '& STBY', 'COMP LT'], [6, 'CABIN'], [8, 'CKPT', 'DOME'], [10, 'LT', 'CTL'], [11, 'AC BUS', 'EXP', 'MONG'], [14, 'ADF', '1']], [[1, 1, 'COM'], [3, 8, 'LIGHTING'], [9.7, 11.4, 'ELEC'], [14, 14, 'NAV']]],
  ['G', 152, 'g5 g5 g7½ o o 3 3 3 10 3 5 g3 g3 g3', [[1, 'DIR ESS', '1'], [2, '', '2'], [3, 'DEU B', 'ESS'], [6, 'SELCAL', 'AVNCS'], [7, 'SITE', 'OCCPNT'], [8, 'INT', '1-2'], [9, 'VHF', '1'], [10, 'RMP', '1'], [11, 'ATC', '1'], [12, 'MMR', '1'], [13, 'VOR', '1'], [14, 'DME', '1']], [[1, 10.4, 'COM'], [10.8, 14, 'NAV']]],
  ['F', 203, '3 3 3 3 3 3 3 o g3 3 3 3 o o', [[1, 'FWC1', 'SPLY'], [2, '1', '28VAC', 'AC ESS'], [3, '2', 'SYNC', 'BUS'], [4, '1', 'SPLY'], [5, '1 & 2', '28VDC', 'ESS BUS'], [6, 'ADIRU 1', '115 VAC'], [7, '& AOA1', '26VAC'], [9, 'ADIRU 2', 'SWTG', 'SPLY'], [10, 'CAPT', 'LOUD', 'SPKR'], [11, 'CLOCK', 'NORM', 'SPLY'], [12, 'STBY', 'INST']], [[1, 1, 'FWS'], [2, 5.3, 'SDAC'], [5.8, 9.4, 'NAV & PROBES'], [12, 12, 'NAV']]],
  ['E', 253, 'g5 g3 g5 g3 g5 g3 g3 o g3 g3 g5 g3 3 3', [[1, 'ND CAPT', 'SPLY'], [2, '', 'SWTG'], [3, 'PFD CAPT', 'SPLY'], [4, '', 'SWTG'], [5, 'UPPER', 'SPLY'], [6, '', 'SWTG'], [7, 'DMC 3', 'SWTG'], [9, 'DMC 1', 'SWTG'], [10, 'DMC 3', 'STBY', 'SPLY'], [11, 'DMC 1', 'SPLY'], [12, 'ECAM', 'CTL', 'PNL'], [13, 'CTL'], [14, 'DC SPLY']], [[1, 12.3, 'EIS'], [12.7, 14.4, 'COM']]],
  ['D', 304, '3 3 g3 7½ 3 7½ 3 10 3 g3 3 g3 g3 g5', [[1, 'RAIN', 'RPLNT', 'CAPT'], [2, 'PITOT', '1'], [3, 'PHC', '1'], [4, 'AOA', '1'], [5.5, 'AVNCS VENT', 'CTL'], [7, 'TEMP', 'CTL', 'IND'], [8, 'TEMP CTL', 'CHAN B', '28VDC'], [9, 'CAB', 'PRESS', 'CTL 1'], [10, 'RAM', 'AIR', 'INLET'], [11, 'ENG 1', 'MONG'], [12, '', 'CTL'], [13, 'X FEED', 'VALVE', 'BAT'], [14, 'RAT', 'CTL']], [[1, 4.6, 'ANTI ICE'], [5, 10.4, 'AIR COND'], [10.8, 13.3, 'AIRBLEED'], [14, 14, 'HYD']]],
  ['C', 354, 'g3 3 o o 5 5 3 o g7½ 3 g3 3 g3 g3', [[1, 'WING', 'MONG'], [2, '', 'CTL'], [5, 'CIDS', 'DIR 1', 'ESS'], [6, 'SDF', 'DIR 2', 'ESS'], [9, 'LGCIU', 'SYS 1'], [10, 'ABCU &', 'Y BRK', 'PRESS IND'], [11, 'HYD', 'PRESS', 'XMTR'], [12, 'HYD PWR', 'B WARN', '& CTL'], [13, 'FIRE G', 'ENG 1'], [14, 'VALVE Y', 'ENG 2']], [[1, 2.6, 'ANTI ICE'], [5, 6.6, 'AIR COND'], [9, 10.6, 'L/G'], [11, 14.3, 'HYD']]],
  ['B', 405, 'g3 g7½ g3 g10 g3 7½ 7½ g7½ 5 3 g7½ g3 o 3', [[1, 'MCDU', '1'], [2, 'FMGC', '1'], [3, 'FAC 1', '28VAC'], [4, '', '28VDC'], [5, 'FCU', '1'], [6, 'SLT', 'CTL &'], [7, 'FLP', 'MONG'], [8, 'SEC 1', 'NORM', 'SPLY'], [9, 'THS', 'ACTR', 'MOT 2'], [10, 'FCDC 1', 'SPLY'], [11, 'ELAC 1', 'NORM', 'SPLY'], [12, 'SLT FLP', '1 POS', 'IND'], [14, 'FUEL', 'BLOW OFF', 'PUMP']], [[1, 5.4, 'AUTO FLT'], [5.8, 12.3, 'FLIGHT CONTROLS'], [14, 14, 'APU']]],
  ['A', 456, 'g3 g3 g5 g15 g15 3 3 g3 g3 g3 g3 g3 3 g3', [[1, 'HP FUEL', 'SOV 1'], [2, '', 'SOV 2'], [3, '1 & 2', 'IGN', 'SYS A'], [4, 'FADEC A', '& EIU 1'], [5, '', '& EIU 2'], [6, 'FIRE', 'LOOP A'], [7, 'DET', 'LOOP B'], [8, 'LP VALVE', 'MOT 1', 'ENG 1'], [9, '', 'ENG 2'], [10, 'XFR VALVE', 'WING', 'L'], [11, '', 'R'], [12, 'X FEED', 'VALVE', 'MOT 1'], [13, 'FQI', 'CHAN', '1'], [14, 'SMOKE', 'CONFIG', 'PUMP CTL']], [[1, 7.4, 'ENGINE'], [7.8, 14.4, 'FUEL']]],
];
const cbx = (n) => 382 + (n - 1) * 27.2;
function breakerPanel() { const K = abs('cb'); const out = [{ t: 'placard', ...K.at(568, 11.5), w: 76, h: 7.6, s: 'HIGH VOLTAGE INSIDE' }];
  for (const [row, y, list, caps, groups] of CB) { const codes = list.split(' ');
    out.push({ t: 'plate', ...K.at(565, y + 3), w: 394 * S * 1000, h: 17.6, d: 1.0, m: 'brown' }, { t: 'breakers', list: codes.map((c, i) => { const q = K.at(cbx(i + 1), y + 3); return [q.x, q.y, c]; }) }, K.sm(359, y + 3, row, { cap: 2.6 }), K.sm(771, y + 3, row, { cap: 2.6 }));
    for (const [n, ...lines] of caps) lines.forEach((s, i) => s && out.push(K.sm(cbx(n), y - 11.6 - (lines.length - 1 - i) * 5.4, s, { cap: 1.55, mw: 21 * lines.length ? (s.length > 9 ? 40 : 20.5) : 0 })));
    for (const [a, b, s] of groups) { const xa = cbx(a) - 11, xb = cbx(b) + 11, gy = y - 28.5, m = (xa + xb) / 2, hw = s.length * 1.35 + 2.5; if (xb - xa > hw * 2 + 4) out.push(K.l([[xa, gy + 3], [xa, gy], [m - hw, gy]], { w: 0.4 }), K.l([[m + hw, gy], [xb, gy], [xb, gy + 3]], { w: 0.4 })); out.push(K.sm(m, gy, s, { cap: 2.15 })); } }
  for (let i = 1; i <= 14; i++) out.push(K.sm(cbx(i), 478, String(i), { cap: 2.4 })); return out; }
const AFTDEF = {
  aftL1: [[172, 2, 347, 26], []], aftL2: [[172, 28, 347, 69], []],
  elt: [[172, 72, 347, 170], () => { const K = aL('elt'); return [K.T(234, 203, 'ELT', 2.9), { ...K.g(120, 247, 'eltSw', 'ribbed') }, K.sm(172, 236, 'ON', { cap: 1.9 }), K.sm(72, 250, 'ARMED', { cap: 1.6 }), K.sm(236, 224, 'ON', { cap: 1.9 }), { ...K.r(234, 262, 'eltLt'), r: 4 }, K.sm(348, 222, 'TEST/RESET', { cap: 1.9 }), K.r(345, 261, 'eltTest', 7), K.l([[40, 300], [440, 300]], { w: 0.4 }),
    K.sm(106, 320, 'STRIKE', { cap: 1.9 }), K.sm(362, 320, 'CHAN', { cap: 1.9 }), K.T(247, 364, 'CKPT DOOR CONT', 2.7), ...[['TOP', 345], ['MID', 381], ['BOT', 418]].flatMap(([s, y]) => [{ ...K.r(106, y), r: 3.6 }, K.sm(141, y, s, { cap: 1.7 })]), { ...K.r(361, 345), r: 3.6 }, K.sm(385, 345, '1', { cap: 1.7 }), { ...K.r(361, 381), r: 3.6 }, K.sm(385, 381, '2', { cap: 1.7 })]; }],
  aftL3: [[172, 174, 347, 270], []],
  readL: [[172, 274, 347, 360], () => { const K = aL('readL'); return [{ t: 'round', ...K.at(165, 820), r: 29 }, K.sm(335, 768, 'READING LT'), K.k(338, 822, 'readLt', { style: 'knurl', r: 7.6, ticks: [-130, 130], arc: 130 }), K.sm(312, 868, 'OFF'), K.sm(378, 868, 'BRT')]; }],
  gaspL: [[172, 364, 347, 537], () => { const K = aL('gaspL'); return [{ t: 'round', ...K.at(245, 1060), r: 23 }, { t: 'round', ...K.at(246, 1276), r: 23 }]; }], aftL4: [[172, 541, 347, 625], []],
  cb: [[350, 2, 782, 494], breakerPanel],
  audio: [[350, 499, 782, 625], () => { const K = abs('audio'); return [{ t: 'speaker', ...K.at(409, 538) }, K.sm(458, 522, 'TOILET', { cap: 1.9 }), K.b(458, 539, 'OCCPD', '', 'toilet'), { t: 'round', ...K.at(566, 574), r: 40 }, K.l([[668, 527], [745, 527], [745, 587], [668, 587], [668, 527]]), K.sm(706, 532, 'AUDIO SWITCHING'), K.sm(706, 540, 'NORM'), K.sm(684, 550, 'CAPT 3', { cap: 1.85 }), K.sm(730, 550, 'F/O 3', { cap: 1.85 }), K.k(706, 566, 'audioSw', { ticks: [-52, 0, 52], arc: 52 })]; }],
  maintTop: [[785, 2, 961, 216], () => { const K = aR('maint'), D = aR('audio'); return [K.sm(664, 45, 'CVR'), K.sm(670, 65, 'HEAD SET'), K.r(664, 102, 'cvrHeadset', 7.4), K.l([[616, 141], [1024, 141]], { w: 0.6 }),
    K.sm(666, 162, 'OXYGEN', { cap: 2.4 }), K.c(664, 184, 'TMR RESET', 1.95), K.b(664, 234, 'FAULT', 'ON', 'oxyTmrReset'), K.l([[716, 158], [716, 258]]), K.sm(764, 165, 'SVCE INT', { cap: 1.95 }), K.c(768, 184, 'OVRD', 1.95), K.b(768, 234, '', 'ON', 'svceInt'), K.l([[817, 158], [817, 258]]), K.sm(967, 162, 'AVIONICS', { cap: 1.95 }), K.c(967, 182, 'COMPT LT', 1.95), K.b(967, 234, '', 'ON', 'avncLt'), ...K.v(1018, 232, 'AUTO'), K.l([[616, 276], [1024, 276]], { w: 0.6 }),
    K.sm(668, 288, 'BLUE PUMP', { cap: 1.95 }), K.c(668, 306, 'OVRD', 1.95), K.b(668, 362, '', 'ON', 'bluePumpOvrd', { guard: 'cage' }), K.T(822, 289, 'HYD', 2.6), K.sm(898, 306, 'LEAK MEASUREMENT VALVES', { cap: 1.85 }), ...[['G', 790, 'leakG'], ['B', 878, 'leakB'], ['Y', 966, 'leakY']].flatMap(([s, x, id]) => [K.sm(x, 324, s, { cap: 1.8 }), K.b(x, 364, '', 'OFF', id, { guard: 'cage' })]), K.l([[616, 419], [1024, 419]], { w: 0.6 }),
    K.T(724, 434, 'APU', 2.6), K.sm(724, 451, 'AUTO EXTING', { cap: 1.95 }), D.sm(664, 466, 'TEST', { cap: 1.9 }), { ...D.b(664, 506, '', 'ON', 'apuExtTest'), h: 17.6 }, D.sm(770, 468, 'RESET', { cap: 1.9 }), D.r(768, 508, 'apuExtReset', 7.4), K.l([[819, 432], [819, 535]]), K.T(920, 430, 'ENG', 2.6), K.sm(918, 444, 'FADEC GND PWR', { cap: 1.95 }), D.sm(868, 456, '1', { cap: 1.7 }), D.b(878, 498, '', 'ON', 'fadecGnd1', { guard: 'cage' }), D.sm(966, 456, '2', { cap: 1.7 }), D.b(966, 498, '', 'ON', 'fadecGnd2', { guard: 'cage' })]; }],
  aftR1: [[785, 219, 961, 271], []], aftR2: [[785, 274, 961, 371], []], aftR3: [[785, 374, 961, 426], []],
  readR: [[785, 429, 961, 514], () => { const K = aR('readR'); return [{ t: 'round', ...K.at(740, 1227), r: 29 }, K.sm(928, 1172, 'READING LT'), K.k(930, 1226, 'readLt', { style: 'knurl', r: 7.6, ticks: [-130, 130], arc: 130 }), K.sm(900, 1272, 'OFF'), K.sm(966, 1272, 'BRT')]; }],
  data: [[785, 518, 961, 571], () => { const K = aR('data'); return [K.T(874, 1362, 'DATA LOADING SELECTOR', 2.5), ...[['NEXT', 1374], ['PREV', 1416], ['SEL CTL', 1458]].flatMap(([s, y]) => [{ t: 'key', ...K.at(677, y), w: 15.5, h: 9.6, s: '', id: 'dl' + s }, K.sm(632, y, s, { cap: 1.7, align: 'center' })]), K.n(846, 1416, 60, 13, '', 'dlScreen'), K.sm(988, 1388, 'ON', { cap: 1.8 }), { ...K.g(992, 1420, 'dlSw'), r: 6.4 }, K.sm(988, 1455, 'OFF', { cap: 1.8 })]; }],
  aftR4: [[785, 574, 961, 625], []],
};
const MAINDEF = {
  mL1: [[172, 645, 347, 657], []], paVideo: [[172, 660, 347, 702], paVideo], adirs: [[172, 705, 347, 826], adirs], mL2: [[172, 829, 347, 860], []], fltCtl1: [[172, 863, 347, 904], fltCtl1], sideL: [[172, 907, 347, 1190], sideL, [[172, 907], [347, 907], [347, 1222], [172, 1165]]],
  mC1: [[350, 645, 779, 709], []], fire: [[350, 712, 779, 780], fire], hydFuel: [[350, 783, 779, 904], () => [...hyd(), ...fuel()]], elec: [[350, 907, 779, 1004], elec], airCond: [[350, 1007, 779, 1110], airCond], forward: [[350, 1113, 779, 1235], forward],
  acp: [[782, 645, 960, 727], acp], mR1: [[782, 730, 960, 807], []], mR2: [[782, 810, 960, 908], []], fltCtl2: [[782, 911, 960, 954], fltCtl2], sideR: [[782, 957, 960, 1190], sideR, [[782, 957], [960, 957], [960, 1165], [782, 1222]]],
};
// quarter-turn fasteners in black cups along both sides of every panel, as on the aircraft
function fastenersFor([x0, y0, x1, y1], shape) {
  const out = [], h = y1 - y0; const f = (x, y, cup = true) => out.push([(x - CX) * S, -y * S, cup]); const side = x1 - x0 < 300, l = x0 + 7.5, r = x1 - 7.5;
  if (h < 16) { f(l, (y0 + y1) / 2); f(r, (y0 + y1) / 2); return out; }
  if (shape) { const outer = shape[2][1], inner = shape[2][1]; const lb = shape[3][1], rb = shape[2][1]; const n = 5; for (let i = 0; i < n; i++) { f(l, y0 + 8 + (lb - y0 - 20) * i / (n - 1)); f(r, y0 + 8 + (rb - y0 - 22) * i / (n - 1)); } return out; }
  const e = Math.min(9, h * 0.22); for (const y of [y0 + e, y1 - e]) { f(l, y); f(r, y); }
  if (h > 200) for (const t of [0.33, 0.67]) { f(l, y0 + h * t); f(r, y0 + h * t); } else if (h > 90 && side) { f(l, (y0 + y1) / 2); f(r, (y0 + y1) / 2); }
  return out;
}
const M4 = { fire: [[383, 717], [500, 717], [617, 717], [734, 717], [401, 775], [510, 771], [626, 771], [727, 775]], hydFuel: [[372, 796], [756, 796], [598, 832], [366, 895], [762, 895]], elec: [[372, 990], [470, 990], [757, 919]], airCond: [[386, 1015], [742, 1016], [386, 1102], [742, 1102]], forward: [[428, 1120], [719, 1120], [545, 1164], [407, 1225], [754, 1209]],
  adirs: [[186, 712], [300, 729], [225, 729]], paVideo: [[186, 670], [186, 693], [334, 668]], fltCtl1: [[186, 893], [333, 870]], sideL: [[200, 912], [336, 950], [336, 1045], [197, 1068], [186, 1155]], sideR: [[800, 985], [930, 1016], [800, 1068], [945, 1075], [800, 1206], [946, 1152]], fltCtl2: [[800, 921], [944, 921]] };
function make(defs) {
  const out = [];
  for (const [key, [R, items, shape]] of Object.entries(defs)) {
    const list = typeof items === 'function' ? items() : items; const S2 = shape || [[R[0], R[1]], [R[2], R[1]], [R[2], R[3]], [R[0], R[3]]];
    const cx = (R[0] + R[2]) / 2, cy = (R[1] + R[3]) / 2; const ox = (cx - CX) * S, oy = -cy * S; const mv = (i) => ({ ...i, ...(i.x !== undefined ? { x: i.x - ox, y: i.y - oy } : {}), ...(i.pts ? { pts: i.pts.map(([a, b]) => [a - ox, b - oy]) } : {}), ...(i.t === 'breakers' ? { list: i.list.map(([a, b, c]) => [a - ox, b - oy, c]) } : {}) });
    const fast = [...fastenersFor(R, shape), ...(M4[key] || []).map(([x, y]) => [(x - CX) * S, -y * S, false])].filter(([x, y, c], i, L) => c || !L.some(([a, b, d]) => d && Math.hypot(a - x, b - y) < 0.0085)).map(([x, y, c]) => [x - ox, y - oy, c]);
    const poly = S2.map(([x, y]) => [(x - CX) * S - ox, -y * S - oy]).reverse();
    out.push({ key, x: ox, u: cy, panel: buildRealPanel({ name: key, shape: poly, items: list.map(mv), fasteners: fast }) });
  }
  return out;
}
export const makeOverheadPanels = () => make(MAINDEF);
export const makeAftPanels = () => make(AFTDEF);
