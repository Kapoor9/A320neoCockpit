import { afPixels, grassPixels } from './masks.js';
const make = (w, h) => new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true });
onmessage = ({ data: d }) => { try { const af = afPixels(d, make); postMessage({ af }, [af.buffer]); const gr = grassPixels(d, make); postMessage({ gr }, [gr.buffer]); } catch (e) { postMessage({ err: String(e?.message || e) }); } };
