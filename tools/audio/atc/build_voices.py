"""Records the radio voice library: every piece in inventory.json (see inventory.mjs / src/audio/units.js), spoken by
each controller and pilot voice with Kokoro-82M (full precision, offline), trimmed, levelled and packed per voice as
one MP3 file of back-to-back pieces plus an index. The browser joins pieces into messages instantly (no model, no wait).
python3 build_voices.py <kokoro dir> <inventory.json> <out dir> <voice ids, comma separated>"""
import sys, os, json, io, numpy as np, lameenc
from kokoro_onnx import Kokoro
KD, INV, OUT, IDS = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4].split(',')
VOICES = {   # id: (role, voice a, voice b, weight of a, speed, language)
  'c1': ('atc', 'hm_omega', 'bm_george', 0.75, 1.15, 'en-us'), 'c2': ('atc', 'hf_alpha', 'bf_emma', 0.8, 1.12, 'en-us'),
  'c3': ('atc', 'hm_psi', 'am_eric', 0.75, 1.18, 'en-us'), 'c4': ('atc', 'hf_beta', 'af_sarah', 0.72, 1.12, 'en-us'),
  'p1': ('plt', 'hm_psi', 'am_adam', 0.7, 1.12, 'en-us'), 'p2': ('plt', 'hm_omega', 'bm_lewis', 0.6, 1.15, 'en-us'),
  'p3': ('plt', 'hm_omega', 'am_michael', 0.8, 1.08, 'en-us'), 'p4': ('plt', 'hf_alpha', 'af_nicole', 0.65, 1.1, 'en-us'),
  'p5': ('plt', 'am_michael', 'am_eric', 0.7, 1.1, 'en-us'), 'p6': ('plt', 'bm_george', 'bm_daniel', 0.7, 1.08, 'en-gb'),
  'p7': ('plt', 'am_onyx', 'bm_fable', 0.6, 1.12, 'en-us'), 'p8': ('plt', 'bf_emma', 'af_bella', 0.6, 1.1, 'en-gb'),
}
FULL = Kokoro(f'{KD}/kokoro-v1.0.onnx', f'{KD}/voices-v1.0.bin'); FAST = None
inv = json.load(open(INV)); SR = 24000
def mp3(a):
    e = lameenc.Encoder(); e.set_bit_rate(32); e.set_in_sample_rate(SR); e.set_channels(1); e.set_quality(2); e.set_out_sample_rate(16000)
    return bytes(e.encode((np.clip(a, -1, 1) * 32767).astype(np.int16).tobytes()) + e.flush())
def trim(a):
    env = np.abs(a); thr = max(env.max() * 0.02, 1e-4); nz = np.flatnonzero(env > thr)
    if not len(nz): return a
    return a[max(0, nz[0] - int(0.012 * SR)):nz[-1] + int(0.03 * SR)]
os.makedirs(OUT, exist_ok=True)
for vid in IDS:
    role, va, vb, w, speed, lang = VOICES[vid]
    have = None
    if os.path.exists(f'{OUT}/voice_{vid}.json'):
        if not os.environ.get('TOPUP'): print(vid, 'already recorded'); continue
        have = json.load(open(f'{OUT}/voice_{vid}.json'))   # top-up: record only what this voice lacks, append it
    K = FULL   # (the compact model turned out slower on this processor, not faster)
    style = w * K.get_voice_style(va) + (1 - w) * K.get_voice_style(vb)
    blob = bytearray(open(f'{OUT}/voice_{vid}.mp3', 'rb').read()) if have else bytearray(); index = dict(have['units']) if have else {}; n = 0
    todo = {k: t for k, t in inv[role].items() if k not in index}
    if have: print(vid, 'top-up:', len(todo), 'new pieces', flush=True)
    for key, text in todo.items():
        say = text if text[-1] in ',.?!' else text + ','   # a piece that continues the sentence is recorded with a continuing tone
        a, _ = K.create(say, voice=style, speed=speed, lang=lang); a = trim(a)
        rms = np.sqrt((a ** 2).mean()) + 1e-9; a = a * min(0.1 / rms, 0.95 / (np.abs(a).max() + 1e-9))
        d = mp3(a); index[key] = [len(blob), len(d), round(len(a) / SR, 3)]; blob += d; n += 1
        if n % 100 == 0: print(vid, n, '/', len(todo), flush=True)
    open(f'{OUT}/voice_{vid}.mp3', 'wb').write(bytes(blob))
    json.dump({'id': vid, 'role': role, 'mix': [va, vb, w], 'speed': speed, 'lang': lang, 'units': index}, open(f'{OUT}/voice_{vid}.json', 'w'), separators=(',', ':'))
    print(vid, 'done', len(blob) // 1024, 'KB', flush=True)
