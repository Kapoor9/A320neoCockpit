// The city's tiles with the real library and a made-up city: after jumps (replay, a new view, zooming) in the middle of
// choosing tiles, none that is no longer wanted may stay on the screen. node tools/test/tiles.mjs [old]
import { registerHooks } from 'node:module';
const V = new URL('../../vendor/three/', import.meta.url).href;
registerHooks({ resolve(s, c, n) { if (s === 'three') return { url: V + 'three.module.min.js', shortCircuit: true }; if (/^three\/(addons|examples\/jsm)\//.test(s)) return { url: V + s.replace(/^three\/(addons|examples\/jsm)\//, 'addons/'), shortCircuit: true }; return n(s, c); } });
globalThis.window = globalThis; globalThis.requestAnimationFrame ??= (f) => setTimeout(f, 1); globalThis.cancelAnimationFrame ??= clearTimeout; globalThis.location ??= { href: 'http://x/', search: '' };
const THREE = await import('three'), lib = await import('../../vendor/tiles/tiles.module.js'), { settle } = await import('../../src/world/tileRun.js').catch(() => ({})), OLD = process.argv[2] === 'old';
const node = (x, y, s, d) => ({ boundingVolume: { box: [x, y, 0, s / 2, 0, 0, 0, s / 2, 0, 0, 0, 5] }, geometricError: d ? s / 8 : 0, refine: 'REPLACE', content: { uri: `${x}_${y}_${s}.glb` }, children: d ? [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([a, b]) => node(x + a * s / 4, y + b * s / 4, s / 2, d - 1)) : [] });
const t = new lib.TilesRenderer('http://x/tileset.json'), json = { asset: { version: '1.0' }, geometricError: 4096, root: node(0, 0, 32768, 6) };
t.fetchData = async (u) => (String(u).endsWith('.json') ? structuredClone(json) : new ArrayBuffer(8));
t.parseTile = async (b, tile) => { const g = new THREE.Group(); tile.engineData.scene = g; Object.assign(tile.engineData, { materials: [], geometry: [], textures: [] }); };
t.errorTarget = 8; t.lruCache.maxSize = 14000; t.lruCache.minSize = 13000;
const cam = new THREE.PerspectiveCamera(68, 1.8, 1, 60000); t.setCamera(cam); t.setResolution(cam, 1400, 800);
const at = (x, y) => { cam.position.set(x, y, 300); cam.up.set(0, 0, 1); cam.lookAt(x + 600, y, 0); cam.updateMatrixWorld(true); }, nap = () => new Promise((r) => setTimeout(r, 0));
let run = null; const frame = (jump) => { if (jump) { if (OLD) run = null; else settle(run), (run = null); t.update(); } else if (!run) run = t.updateParts(); if (run && run.next().done) run = null; };
let sd = 5; const rnd = () => (sd = (sd * 1664525 + 1013904223) >>> 0) / 4294967296;
at(0, 0); for (let i = 0; i < 400; i++) { frame(false); await nap(); }
let x = 0, y = 0, worst = 0; for (let k = 0; k < 60; k++) { x = (rnd() - 0.5) * 26000; y = (rnd() - 0.5) * 26000; at(x, y); for (let i = 0; i < 1 + rnd() * 9; i++) { frame(i === 0); await nap(); } }
for (let i = 0; i < 600; i++) { frame(false); await nap(); }
settle(run); await nap(); t.update();
const over = (a, b) => { for (let p = b.parent; p; p = p.parent) if (p === a) return true; return false; }, L = [...t.visibleTiles], stale = L.filter((q) => !q.traversal.visible || L.some((z) => over(q, z)));
console.log(`${OLD ? 'before' : 'now'}: ${L.length} tiles on the screen, ${stale.length} of them left over from somewhere else`); process.exit(stale.length && !OLD ? 1 : 0);
