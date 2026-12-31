// The sim's menu: one round button in the corner that opens a panel with everything in it, page by page - cameras, the
// flight, airports, weather, the aircraft, settings. It gathers the controls the rest of the program makes (they keep their
// ids and their handlers) and lays them out; it adds the airport list and the simulation speed.
// The look is the flight deck's own: B612, the typeface Airbus had drawn for its cockpit screens, and the cockpit's colour
// code - cyan is what you select, green is what is active, amber wants your attention.
import { CITY_SUN, setCitySun } from '../world/cityLight.js';
import { AIRPORTS, APT } from '../world/airport.js';
import { dist } from '../world/nav.js';
import { paint } from '../world/paint.js';
import { openAtcTest } from './atcTest.js';

const I = {   // 24 x 24 line icons
  plane: 'M12 2.6c.9 0 1.5 1.2 1.5 3v3.6l7.6 4.7v2l-7.6-2.4v4.1l2.3 1.7v1.6L12 19.8l-3.8 1.1v-1.6l2.3-1.7v-4.1l-7.6 2.4v-2l7.6-4.7V5.6c0-1.8.6-3 1.5-3Z',
  camera: 'M3.5 7.5h4l1.6-2.5h5.8l1.6 2.5h4v12h-17zM12 17a3.6 3.6 0 1 0 0-7.2 3.6 3.6 0 0 0 0 7.2',
  route: 'M5 20.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4M19 7.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4M7 18.5h7.5a3.3 3.3 0 0 0 0-6.6h-5a3.3 3.3 0 0 1 0-6.6H17',
  pin: 'M12 21.5s7-6.7 7-11.8a7 7 0 1 0-14 0c0 5.1 7 11.8 7 11.8M12 12.3a2.6 2.6 0 1 0 0-5.2 2.6 2.6 0 0 0 0 5.2',
  cloud: 'M7 18.5h10.3a3.9 3.9 0 0 0 .5-7.8 5.8 5.8 0 0 0-11-1.3A4.6 4.6 0 0 0 7 18.5',
  panel: 'M3.5 5h17v14h-17zM8.3 14.8a3 3 0 1 1 0-6 3 3 0 0 1 0 6M8.3 11.8l1.6-1.7M14.5 9.5h3.5M14.5 12h3.5M14.5 14.5h3.5',
  gear: 'M4 7h9M17 7h3M4 12h3M11 12h9M4 17h7M15 17h5M15 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4M9 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4M13 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4',
  close: 'M6 6l12 12M18 6L6 18', search: 'M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13M15.5 15.5L20.5 20.5',
  seat: 'M8 4v9h8M16 13l1.5 7M8 13l-1 7M8 4c0-1 3-1 3 0v4', window: 'M7 3.5h10a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2M5 11h14',
  chase: 'M12 5.5l1 5 6 3.5v1.5l-6-1.5v3l1.8 1.5v1l-2.8-.8-2.8.8v-1l1.8-1.5v-3l-6 1.5V14l6-3.5zM4 3.5h3M4 3.5v3M20 3.5h-3M20 3.5v3', tower: 'M9.5 21l1-9M14.5 21l-1-9M7 6h10l-1.5 6h-7zM12 6V3M8 21h8',
  walk: 'M12.5 5.2a1.7 1.7 0 1 0 0-3.4 1.7 1.7 0 0 0 0 3.4M12 8l-1.5 6 3 3 1 5M10.5 14L8 21.5M12 8l3.5 3H18M12 8L8.5 9.5V13', car: 'M4 16.5v-4l2-5h12l2 5v4zM4 12.5h16M7 16.5v2M17 16.5v2M7 14.5h1.5M15.5 14.5H17',
  drone: 'M12 14.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5M10 10L6.5 6.5M14 10l3.5-3.5M10 14l-3.5 3.5M14 14l3.5 3.5M5.5 8a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5M18.5 8a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5M5.5 21a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5M18.5 21a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5',
  stick: 'M12 13V7M10 3.5h4l-.5 4h-3zM6 20.5v-3a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v3z', replay: 'M4 12a8 8 0 1 0 2.6-5.9M4 4v4.5h4.5M10.5 9l4.5 3-4.5 3z', map: 'M3.5 6.5l5.5-2 6 2 5.5-2v13l-5.5 2-6-2-5.5 2zM9 4.5v13M15 6.5v13',
  gate: 'M4 20V5h7v15M11 9h5l4 3v3h-9M7 8.5h1M7 12h1M7 15.5h1M3 20h18', runway: 'M9 3L5 21h14L15 3zM12 5v2.5M12 10.5V13M12 16v2.5', final: 'M3 19.5h18M4 7l12 6.5 3 .5c1 .2 1 1.5 0 1.5l-4-.3L4.5 11zM8 9.3L10 6h1.5l0 5',
  check: 'M6 3.5h12v17H6zM9 8.5l1 1 2-2M9 13.5l1 1 2-2M14 9h2M14 14h2', power: 'M12 3.5V12M7 6.5a7.5 7.5 0 1 0 10 0', engine: 'M12 20.5a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17M12 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4M12 10V3.5M12 20.5V14M10 12H3.5M20.5 12H14M10.6 10.6L6 6M18 18l-4.6-4.6M13.4 10.6L18 6M6 18l4.6-4.6',
  key: 'M5 12a3 3 0 1 0 6 0 3 3 0 0 0-6 0M11 12h9M17 12v3M20 12v2', lamp: 'M9 17.5h6M10 20.5h4M8.5 14.5a5.5 5.5 0 1 1 7 0c-.6.6-.8 1.5-.8 3H9.3c0-1.5-.2-2.4-.8-3', wiper: 'M3.5 17A12 12 0 0 1 20.5 17M12 19L7 9.5M12 19a1 1 0 1 0 0-.1', sound: 'M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM15.5 9a4 4 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11', quality: 'M3.5 5h17v11h-17zM9 20h6M12 16v4M7 13l3-4 2.5 3 1.5-1.5L17 13', scenery: 'M3 18.5l6-9 4 5.5 2-2.5 6 6zM17 8a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3', moon: 'M19 14.5A7.5 7.5 0 1 1 10 4.8a6 6 0 0 0 9 9.7',
};
const css = (k) => `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='#000' stroke-width='1.6' stroke-linecap='round' stroke-linejoin='round'><path d='${I[k]}'/></svg>`)}")`;

const CSS = `
:root{--sf:#17212a;--sf2:#212e39;--ln:#34444f;--tx:#e8eef1;--tx2:#9db0bb;--cy:#35c8f5;--gn:#46dd80;--am:#ffb22e;--glass:rgba(20,29,37,.9);--ui:"B612",system-ui,sans-serif;--bh:-44px}
${Object.keys(I).map((k) => `[data-ic="${k}"]{--ic:${css(k)}}`).join('')}
.ic,[data-ic]::before{content:"";flex:none;width:20px;height:20px;background:currentColor;-webkit-mask:var(--ic) center/contain no-repeat;mask:var(--ic) center/contain no-repeat}
#menu-btn{position:fixed;left:16px;top:16px;z-index:31;width:52px;height:52px;border-radius:50%;border:1px solid var(--ln);background:var(--glass);color:var(--tx);cursor:pointer;display:grid;place-items:center;transition:background .15s,color .15s}
#menu-btn::before{width:28px;height:28px}#menu-btn:hover{background:var(--sf2);color:var(--cy)}#menu-btn[aria-expanded=true]{background:var(--cy);border-color:var(--cy);color:#06222d}
#menu-btn:focus-visible,#views :is(button,input,select):focus-visible{outline:2px solid var(--cy);outline-offset:2px}
#views{position:fixed;left:16px;top:80px;bottom:64px;z-index:30;width:min(404px,calc(100vw - 32px));max-width:none;display:grid;grid-template-columns:76px 1fr;grid-template-rows:minmax(0,1fr);gap:0;padding:0;background:var(--glass);border:1px solid var(--ln);border-radius:10px;overflow:hidden;color:var(--tx);font:13px/1.45 var(--ui);backdrop-filter:blur(10px);box-shadow:0 12px 40px rgba(0,0,0,.45);transform:translateX(-14px);opacity:0;visibility:hidden;transition:transform .18s ease-out,opacity .18s,visibility 0s .18s;justify-content:stretch;max-height:680px}
body.menu #views{transform:none;opacity:1;visibility:visible;transition:transform .18s ease-out,opacity .18s}
#views .rail{background:var(--sf);border-right:1px solid var(--ln);display:flex;flex-direction:column;padding:8px 0;gap:2px;overflow-y:auto}
#views .rail button{all:unset;box-sizing:border-box;display:flex;flex-direction:column;align-items:center;gap:5px;padding:10px 2px 9px;font:11px var(--ui);color:var(--tx2);cursor:pointer;border-left:3px solid transparent;border-right:3px solid transparent}
#views .rail button::before{width:22px;height:22px}#views .rail button:hover{color:var(--tx)}#views .rail button.at{color:var(--cy);border-left-color:var(--cy);background:var(--sf2)}
#views .page{display:none;overflow-y:auto;padding:16px 16px 20px;overscroll-behavior:contain}#views .page.at{display:block}
#views h2{margin:0 0 12px;font:700 17px var(--ui);color:var(--tx)}#views h3{margin:20px 0 8px;font:700 12px var(--ui);color:var(--tx2)}
#views .grid{display:grid;grid-template-columns:1fr 1fr;gap:6px}
#views .page button,#views .page select{all:unset;box-sizing:border-box;display:flex;align-items:center;gap:9px;min-height:40px;padding:8px 11px;border-radius:6px;background:var(--sf2);border:1px solid transparent;font:13px/1.25 var(--ui);color:var(--tx);cursor:pointer;margin:0!important;letter-spacing:0;transition:background .12s}
#views .page button::before{width:18px;height:18px;color:var(--tx2)}#views .page button:hover,#views .page select:hover{background:#2b3b48}
#views .page button.sel{border-color:var(--cy);color:var(--cy)}#views .page button.sel::before{color:var(--cy)}
#views .page button[data-key]::after{content:attr(data-key);margin-left:auto;font:11px "B612 Mono",monospace;color:var(--tx2);border:1px solid var(--ln);border-radius:3px;padding:1px 5px}
#views .page button.wide{grid-column:1/-1}
#views .page label{display:grid!important;grid-template-columns:1fr;gap:6px;margin:0 0 14px!important;padding:0!important;font:13px var(--ui)!important;color:var(--tx)!important}#views .page label span{min-width:0!important}
#views .page label.tod{grid-template-columns:auto 1fr;align-items:center;gap:12px}#views .page label.tod span{font:700 20px var(--ui);color:var(--cy)}
#views .page input[type=range]{width:100%!important;accent-color:var(--cy);height:20px;margin:0}#views .page #ground-auto{min-height:28px;padding:3px 10px!important;font-size:12px!important;justify-self:start}
#views .page select{width:100%;margin:0 0 16px!important}#views .page select option{background:#17212a}
#views .hint{font:12px/1.5 var(--ui);color:var(--tx2);margin:8px 0 0}
#views .seg{display:flex;border:1px solid var(--ln);border-radius:6px;overflow:hidden}#views .page .seg button{flex:1;justify-content:center;border-radius:0;border:0;background:none;font:700 14px "B612 Mono",monospace;padding:8px 0}#views .page .seg button+button{border-left:1px solid var(--ln)}#views .page .seg button.sel{background:var(--gn);color:#06240f}
#apt-q{all:unset;box-sizing:border-box;width:100%;padding:10px 12px 10px 38px;border-radius:6px;background:var(--sf);border:1px solid var(--ln);font:13px var(--ui);color:var(--tx);cursor:text}#apt-q::placeholder{color:var(--tx2)}
#views .find{position:relative;margin-bottom:10px}#views .find .ic{position:absolute;left:11px;top:11px;width:18px;height:18px;color:var(--tx2);pointer-events:none}
#apt-l{margin:0 -16px}#apt-l h3{margin:14px 16px 2px}
#views .page #apt-l button{width:100%;border-radius:0;background:none;border:0;border-left:3px solid transparent;padding:8px 16px 8px 13px;min-height:44px}#views .page #apt-l button:hover{background:var(--sf2)}
#apt-l b{font:700 13px "B612 Mono",monospace;color:var(--tx2);width:36px}#apt-l i{margin-left:auto;font:12px "B612 Mono",monospace;color:var(--tx2);white-space:nowrap}#views .page #apt-l button.at{border-left-color:var(--gn)}#views .page #apt-l button.at i{color:var(--gn)}
#views .page #apt-l button.on{background:var(--sf2);border-left-color:var(--cy)}#apt-l .do{display:grid;grid-template-columns:1fr 1fr;gap:6px;padding:4px 16px 12px;background:var(--sf2)}#views .page #apt-l .do button{justify-content:center;border-radius:6px;background:#31434f;border:0;min-height:38px;padding:8px}#views .page #apt-l .do button.go{background:var(--cy);color:#06222d}
#gnd-hud{position:fixed;right:16px;top:16px;z-index:5;width:292px;background:var(--glass)!important;border:1px solid var(--ln);border-radius:10px!important;color:var(--tx)!important;font:12px/1.45 var(--ui)!important;padding:10px 12px!important;user-select:none}
#gnd-v{display:grid;grid-template-columns:1fr 1.35fr 1.3fr 1fr;gap:6px}#gnd-v div{display:flex;flex-direction:column}#gnd-v span{font:11px var(--ui);color:var(--tx2)}#gnd-v b{font:700 18px/1.25 "B612 Mono",monospace;color:var(--gn);font-variant-numeric:tabular-nums}
#gnd-s{margin-top:7px;padding-top:7px;border-top:1px solid var(--ln);color:var(--tx2)}#gnd-k{margin-top:6px;color:var(--cy);cursor:pointer}#gnd-h{margin-top:6px;color:var(--tx2);line-height:1.6}#gnd-hud .grip{float:right;margin:-4px -6px 0 4px;color:var(--tx2);cursor:grab;padding:0 4px}
#sim-rate{display:none;align-items:center;gap:8px;margin-top:8px;padding-top:8px;border-top:1px solid var(--ln);color:var(--tx2)}#sim-rate.on{display:flex}#sim-rate .r{margin-left:auto;display:flex;gap:4px}#sim-rate button{all:unset;cursor:pointer;min-width:30px;text-align:center;padding:4px 0;border-radius:4px;background:var(--sf2);color:var(--tx);font:700 12px "B612 Mono",monospace}#sim-rate button:hover{background:#2b3b48}#sim-rate button.sel{background:var(--gn);color:#06240f}#sim-rate button:focus-visible{outline:2px solid var(--cy)}
#toast{position:fixed;left:50%;top:18px;transform:translateX(-50%);z-index:9;max-width:min(560px,calc(100vw - 660px));min-width:260px;background:var(--glass);border:1px solid var(--ln);border-left:3px solid var(--am);border-radius:6px;color:var(--tx);font:13px/1.45 var(--ui);padding:9px 14px;pointer-events:none;opacity:0;transition:opacity .25s}#toast.on{opacity:1;transition:none}
#fma-strip{display:flex;background:var(--glass)!important;border:1px solid var(--ln);border-radius:8px!important;padding:0!important;bottom:18px!important;font:12px var(--ui)!important;letter-spacing:0!important}
#fma-strip div{display:flex;flex-direction:column;align-items:center;min-width:92px;padding:7px 10px 6px}#fma-strip div+div{border-left:1px solid var(--ln)}#fma-strip b{font:700 14px/1.2 var(--ui);color:var(--tx)}#fma-strip .on b{color:var(--gn)}#fma-strip i{font:normal 11px/1.35 var(--ui);color:var(--cy)}#fma-strip span{font-size:10.5px;color:var(--tx2);margin-top:1px}
#atc-hud{left:16px!important;bottom:18px!important}#atc-hud .bar{background:var(--glass)!important;border-color:var(--ln)!important;border-radius:6px!important;padding:6px 10px!important;font-family:var(--ui)}#atc-hud .lines div{background:var(--glass)!important}
@media (max-width:1340px){#atc-hud{bottom:92px!important}}
#drone-help{background:var(--glass)!important;border:1px solid var(--ln);font:12px var(--ui)!important;top:auto!important;bottom:58px}
#fp-tab{display:none!important}#fp{left:16px!important;top:80px!important;bottom:70px!important;width:300px!important;border:1px solid var(--ln)!important;border-radius:10px!important;background:var(--glass)!important;color:var(--tx)!important;font:12px/1.4 var(--ui)!important;transform:translateX(-340px)!important;z-index:29!important;padding:14px 16px!important}#fp.open{transform:none!important}
#fp h4{font:700 12px var(--ui)!important;letter-spacing:0!important;text-transform:none!important;color:var(--tx2)!important;margin:16px 0 7px!important}#fp button{font:12px var(--ui)!important;background:var(--sf2)!important;border:1px solid transparent!important;color:var(--tx)!important;border-radius:5px!important;padding:7px 10px!important}#fp button:hover{background:#2b3b48!important}#fp button.on{border-color:var(--gn)!important;color:var(--gn)!important}#fp button.warn.on{border-color:var(--am)!important;color:var(--am)!important}#fp button.close{background:none!important}#fp .thr input{accent-color:var(--cy)!important}#fp .det,#fp #fp-tla{color:var(--tx2)!important;font-family:var(--ui)!important}
#map-p{left:16px!important;top:80px!important;bottom:92px!important;border-color:var(--ln)!important;background:var(--glass)!important;font-family:var(--ui)!important;z-index:29!important}#map-p button{background:var(--sf2)!important;border-color:transparent!important;font-family:var(--ui)!important;padding:7px 11px!important}#map-p button.go{background:var(--cy)!important;color:#06222d!important}#map-p input{font-family:var(--ui)!important;background:var(--sf)!important;border-color:var(--ln)!important}
#cl-card{top:16px!important;bottom:70px!important;right:16px!important}#rp{bottom:62px!important;font-family:var(--ui)!important;background:var(--glass)!important;border:1px solid var(--ln)}
#photo-credits{left:auto!important;right:12px!important;text-align:right}#scn-info.off{display:none}
body.in-person :is(#menu-btn,#views,#toast,#sim-rate,#fma-strip){display:none!important}
@media (max-width:900px){#toast{top:78px;max-width:calc(100vw - 32px)}#gnd-hud{width:236px}#gnd-v b{font-size:15px}}
@media (max-width:600px){#views{top:76px;bottom:12px}#fma-strip{display:none!important}}
@media (prefers-reduced-motion:reduce){#views,#toast,#fp{transition:none!important}}
`;

export function menuStyle() { const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st); }

export function makeMenu({ own, drone, simRate, fmap, flyPanel, handover, taxiMap, atc, build }) {
  const root = document.getElementById('views'), state = document.getElementById('state'), kids = [...root.children, ...state.children], held = document.createElement('div'), $ = (id) => document.getElementById(id) || held.querySelector('#' + id);
  const btn = document.createElement('button'); btn.id = 'menu-btn'; btn.dataset.ic = 'plane'; btn.title = 'Menu (H)'; btn.setAttribute('aria-label', 'Menu'); btn.setAttribute('aria-expanded', 'false'); document.body.appendChild(btn);
  const rail = document.createElement('div'); rail.className = 'rail'; rail.setAttribute('role', 'tablist'); held.append(...kids); root.appendChild(rail); state.remove(); document.getElementById('top')?.remove(); root.setAttribute('aria-label', 'Menu');
  const pages = {}, page = (k, name, ic, title = name) => { const p = document.createElement('section'); p.className = 'page'; p.innerHTML = `<h2>${title}</h2>`; const t = document.createElement('button'); t.dataset.ic = ic; t.textContent = name; t.setAttribute('role', 'tab'); t.onclick = () => go(k); rail.appendChild(t); root.appendChild(p); pages[k] = { p, t }; return p; };
  const go = (k) => { for (const [n, { p, t }] of Object.entries(pages)) { p.classList.toggle('at', n === k); t.classList.toggle('at', n === k); t.setAttribute('aria-selected', String(n === k)); } try { localStorage.setItem('a320menu', k); } catch (e) { /* no storage */ } if (k === 'apt') list(); };
  const open = (on = !document.body.classList.contains('menu')) => { document.body.classList.toggle('menu', on); btn.setAttribute('aria-expanded', String(on)); if (on) { flyPanel?.open(false); if (fmap.open) fmap.toggle(false); if (pages.apt.p.classList.contains('at')) list(); } };
  btn.onclick = () => { open(); btn.blur(); };
  addEventListener('keydown', (e) => { if (e.metaKey || e.ctrlKey || e.altKey || e.repeat || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName)) return; if (e.key.toLowerCase() === 'h') open(); else if (e.key === 'Escape' && document.body.classList.contains('menu')) open(false); });
  for (const t of ['pointerdown', 'pointermove', 'pointerup', 'wheel', 'dblclick']) root.addEventListener(t, (e) => e.stopPropagation());
  const grid = (p, h) => { if (h) { const x = document.createElement('h3'); x.textContent = h; p.appendChild(x); } const g = document.createElement('div'); g.className = 'grid'; p.appendChild(g); return g; };
  const take = (g, el, ic, key, text) => { if (!el) return null; if (ic) el.dataset.ic = ic; if (key) el.dataset.key = key; if (text) el.textContent = text; el.removeAttribute('style'); g.appendChild(el); return el; };
  const add = (g, text, ic, f, { key, title, cls } = {}) => { const b = document.createElement('button'); b.textContent = text; if (ic) b.dataset.ic = ic; if (key) b.dataset.key = key; if (title) b.title = title; if (cls) b.className = cls; b.onclick = () => { b.blur(); f(); }; g.appendChild(b); return b; };
  const say = (p, t) => { const d = document.createElement('p'); d.className = 'hint'; d.textContent = t; p.appendChild(d); return d; }, by = (re) => kids.find((k) => k.tagName === 'BUTTON' && re.test(k.textContent));

  // ---------------------------------------------------------------- cameras
  { const p = page('cam', 'Cameras', 'camera'), V = kids.filter((k) => k.classList?.contains('view-btn')), ic = ['seat', 'window', 'window', 'window', 'window', 'chase', 'route', 'tower', 'walk', 'car'];
    let g = grid(p); V.forEach((b, i) => take(g, b, ic[i], b.dataset.key)); take(g, $('drone-btn'), 'drone', 'C', 'Free drone');
    g = grid(p, 'Look at in the cockpit'); for (const b of kids.filter((k) => k.dataset?.view)) take(g, b, null); say(p, 'Drag to look around, scroll to zoom. Double-click anything to look closer.'); }
  // ---------------------------------------------------------------- the flight
  { const p = page('fly', 'Flight', 'route'); let g = grid(p);
    take(g, by(/^Map/), 'map', 'M', 'Map and flight plan').classList.add('wide'); if (atc?.chat) add(g, 'ATC transcript', 'sound', () => { open(false); atc.chat.focus(); }, { key: 'Y', title: 'Everything said, and a line to type to ATC' }).classList.add('wide'); if (taxiMap) add(g, 'Airport map', 'pin', () => { open(false); taxiMap.toggle(true); }, { key: 'T', title: 'Taxiway names, traffic and your cleared taxi route' }).classList.add('wide'); take(g, $('stick-btn'), 'stick', 'V', 'Mouse sidestick'); take(g, $('replay-btn'), 'replay', null, 'Replay');
    const h = document.createElement('h3'); h.textContent = 'Simulation speed'; p.appendChild(h); const seg = document.createElement('div'); seg.className = 'seg'; p.appendChild(seg); rates(seg); say(p, 'Works in flight while the autopilot is on. It goes back to 1x by itself before the descent and for the approach. Keys: ] faster, [ slower.');
    g = grid(p, 'Start again from'); add(g, 'Gate, cold and dark', 'gate', () => own.resetTo('gate'), { key: '⇧R' }).classList.add('wide'); add(g, 'Runway', 'runway', () => own.resetTo('runway')); add(g, 'Final approach', 'final', () => own.resetTo('final'));
    // back to the main menu: asked once more when that would end a flight
    g = grid(p, 'Leave'); let sure = 0; const mm = add(g, 'Main menu', 'close', () => { const I = own.fm.info(); if ((!I.onGround || Math.abs(I.gs) > 1) && Date.now() - sure > 5000) { sure = Date.now(); mm.textContent = 'End this flight? Press again'; setTimeout(() => { mm.textContent = 'Main menu'; }, 5000); return; } home(APT); }, { cls: 'wide', title: 'Choose another airport, gate or controller' }); }
  // ---------------------------------------------------------------- airports
  let sel = null, L = null;
  const pa = page('apt', 'Airports', 'pin'); { const f = document.createElement('div'); f.className = 'find'; f.innerHTML = '<span class="ic" data-ic="search"></span><input id="apt-q" type="search" placeholder="City, state or code" autocomplete="off">'; pa.appendChild(f); const l = document.createElement('div'); l.id = 'apt-l'; pa.appendChild(l); f.querySelector('input').addEventListener('input', () => list()); f.querySelector('input').addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') e.target.blur(); }); }
  const place = (k) => own.nav.airports?.find((a) => a.icao === k), flyTo = (k) => { const a = place(k); if (!a) return; fmap.pick(a); document.getElementById('map-go').click(); open(false); };
  const home = (k) => { try { sessionStorage.removeItem('a320-back'); } catch (e) { /* no storage */ } location.href = location.pathname + '?apt=' + k; }, startAt = (k) => { try { localStorage.setItem('a320-apt', k); } catch (e) { /* no storage */ } const u = new URL(location.href); u.searchParams.set('apt', k); for (const q of ['fly', 'stand', 'start', 'hour', 'wx']) u.searchParams.delete(q); location.href = u.toString(); };
  function list() {
    if (!own.nav.airports) own.nav.loadAirports().then(() => list()).catch(() => {});
    const q = $('apt-q').value.trim().toLowerCase(), box = $('apt-l'); box.replaceChildren(); const N = own.nav; let n = 0, last = null;
    for (const [k, name, st] of AIRPORTS) {
      if (q && !`${k} ${k.slice(1)} ${name} ${st}`.toLowerCase().includes(q)) continue; n++; if (st !== last) { last = st; const h = document.createElement('h3'); h.textContent = st; box.appendChild(h); }
      const a = place(k), d = a ? Math.round(dist(N.lat, N.lon, a.lat, a.lon) / 1852) : null, here = k === APT, b = document.createElement('button'), c = document.createElement('b'), i = document.createElement('i'); c.textContent = k[0] === 'K' ? k.slice(1) : a?.iata || k; i.textContent = here ? 'You are here' : d !== null ? d + ' nm' : ''; b.append(c, name, i); b.classList.toggle('at', here); b.classList.toggle('on', sel === k); b.onclick = () => { sel = sel === k ? null : k; list(); }; box.appendChild(b);
      if (sel === k) { const x = document.createElement('div'); x.className = 'do'; if (!here) add(x, 'Fly there', null, () => flyTo(k), { cls: 'go', title: 'Make a flight plan from where you are' }); add(x, here ? 'Choose a gate' : 'Start there', null, () => startAt(k), { title: 'Choose a gate there in the main menu' }); box.appendChild(x); }
    }
    if (!n) { const d = say(box, `No built airport matches “${$('apt-q').value.trim()}”. The map can still plan a flight to any of 2,555 airports; those have the photo scenery and an ILS, but no gates or traffic.`); d.style.margin = '8px 16px'; }
  }
  handover?.listen.add(() => { if (document.body.classList.contains('menu')) list(); });
  // ---------------------------------------------------------------- weather
  { const p = page('wx', 'Weather', 'cloud', 'Time and weather'); const t = $('tod').parentElement; t.removeAttribute('style'); t.querySelector('input').style.width = ''; p.appendChild(t); { const g = grid(p); take(g, $('night-btn'), 'moon', null, 'Night').classList.add('wide'); g.style.marginBottom = '16px'; }
    for (const id of ['wx', 'cloud-box', 'rain-amt-box', 'ground-wet-box']) { const e = $(id); p.appendChild(e); } }
  // ---------------------------------------------------------------- the aircraft
  { const p = page('ac', 'Aircraft', 'panel'); let g = grid(p); add(g, 'Controls panel', 'gear', () => { open(false); flyPanel.open(true); }, { key: 'K', title: 'Thrust, engines, flaps, gear, brakes and lights' }).classList.add('wide'); take(g, by(/^Checklist/), 'check').addEventListener('click', () => open(false)); take(g, $('wiper-btn'), 'wiper'); take(g, $('ckpt-lt-btn'), 'lamp').classList.add('wide');
    g = grid(p, 'Set the aircraft to'); take(g, by(/^Cold/), 'power', null, 'Cold and dark'); take(g, by(/^Ready/), 'key'); take(g, by(/^Engines/), 'engine').classList.add('wide');
    // your own paint, kept in this browser only
    g = grid(p, 'Paint'); const note = say(p, ''), tell = () => { const on = ['body', 'engine'].filter((k) => paint.has(k)); note.textContent = on.length ? `Your paint is on the ${on.join(' and the ').replace('engine', 'engines')}. It is kept in this browser only.` : 'Save a sheet, paint on it, load it back. It is kept in this browser only: nobody else sees it.'; off.hidden = !on.length; off.style.display = on.length ? '' : 'none'; };
    const pick = (k) => { const f = document.createElement('input'); f.type = 'file'; f.accept = 'image/png,image/jpeg,image/webp'; f.onchange = async () => { if (!f.files[0]) return; note.textContent = 'Painting…'; let bad; try { bad = await paint.load(k, f.files[0]); } catch (e) { console.warn(e); bad = 'The paint could not be put on.'; } if (bad) note.textContent = bad; }; f.click(); };
    const save = (k) => { if (!paint.save(k)) note.textContent = 'The aircraft is still loading. Look at it from outside once, then try again.'; };
    add(g, 'Load my body paint', 'plane', () => pick('body'), { cls: 'wide' }); add(g, 'Load my engine paint', 'engine', () => pick('engine'), { cls: 'wide' }); add(g, 'Save body sheet', null, () => save('body')); add(g, 'Save engine sheet', null, () => save('engine'));
    const off = add(g, 'Back to the standard paint', 'close', () => paint.clear().catch((e) => console.warn(e)), { cls: 'wide' }); paint.listen.add(tell); tell(); }
  // ---------------------------------------------------------------- settings
  { const p = page('set', 'Settings', 'gear'); const g = grid(p); for (const [re, ic] of [[/^Sound/, 'sound'], [/^Quality/, 'quality'], [/^Scenery/, 'scenery']]) take(g, by(re), ic)?.classList.add('wide'); add(g, 'Smart ATC', 'sound', () => { open(false); openAtcTest(atc); }, { cls: 'wide' }); { const nm = () => 'City sunlight: ' + (CITY_SUN.value ? 'On' : 'Off'), b = add(g, nm(), 'scenery', () => { setCitySun(!CITY_SUN.value); b.textContent = nm(); }, { cls: 'wide' }); } const h = document.createElement('h3'); h.textContent = 'Keys'; p.appendChild(h);
    const k = say(p, ''); k.innerHTML = 'Q and A thrust, F flaps, G gear, S speed brake<br>Shift brakes, Shift+B parking brake, Z and X steer<br>P push-back, Space talk to ATC<br>1 to 0 cameras, C drone, V mouse sidestick<br>Y ATC transcript, T airport map, K controls, M flight map, H this menu, ] and [ sim speed'; say(p, `Build ${build}. Press I for scenery details.`); }
  for (const k of kids) if (!k.isConnected && k.tagName !== 'SELECT') console.info('menu: left out', k.textContent);

  // ---------------------------------------------------------------- the speed of the simulation, here and beside the readouts
  function rates(box) { const bs = simRate.rates.map((r) => { const b = document.createElement('button'); b.textContent = r + 'x'; b.title = r === 1 ? 'Normal speed' : `Everything ${r} times faster`; b.onclick = () => { b.blur(); simRate.set(r); }; box.appendChild(b); return b; }); const show = () => bs.forEach((b, i) => { b.classList.toggle('sel', simRate.rates[i] === simRate.rate); b.setAttribute('aria-pressed', String(simRate.rates[i] === simRate.rate)); }); simRate.listen.add(show); show(); }
  { const d = document.createElement('div'); d.id = 'sim-rate'; d.innerHTML = '<span>Sim speed</span><span class="r"></span>'; $('gnd-hud').appendChild(d); rates(d.querySelector('.r')); setInterval(() => d.classList.toggle('on', simRate.rate > 1 || (own.ap.apOn() && !simRate.blocked())), 500); }
  let first = 'cam'; try { first = localStorage.getItem('a320menu') || first; } catch (e) { /* no storage */ } go(pages[first] ? first : 'cam');
  return { open, go };
}
