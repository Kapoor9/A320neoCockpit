"""Brings recorded pieces to a controller's pace: single words (digits, letters, names) are said about 30 % quicker,
phrases about 10 %, pitch unchanged (ffmpeg atempo), then trimmed and re-packed. Isolated recordings are fully
articulated, longer than words in flowing radio speech. python3 tighten.py <in dir> <out dir> <voice ids>"""
import sys, json, subprocess, numpy as np, lameenc, os
IN, OUT, IDS = sys.argv[1], sys.argv[2], sys.argv[3].split(','); SR = 16000
os.makedirs(OUT, exist_ok=True)
def enc(a):
    e = lameenc.Encoder(); e.set_bit_rate(32); e.set_in_sample_rate(SR); e.set_channels(1); e.set_quality(2)
    return bytes(e.encode((np.clip(a, -1, 1) * 32767).astype(np.int16).tobytes()) + e.flush())
for vid in IDS:
    meta = json.load(open(f'{IN}/voice_{vid}.json')); blob = open(f'{IN}/voice_{vid}.mp3', 'rb').read()
    out = bytearray(); idx = {}
    for k, (o, n, _) in meta['units'].items():
        tempo = 1.3 if ' ' not in k.strip(',.?!') else 1.1
        a = np.frombuffer(subprocess.run(['ffmpeg', '-v', 'error', '-i', '-', '-af', f'atempo={tempo}', '-f', 'f32le', '-ac', '1', '-ar', str(SR), '-'], input=blob[o:o + n], capture_output=True, check=True).stdout, np.float32)
        env = np.abs(a); nz = np.flatnonzero(env > env.max() * 0.02)
        if len(nz): a = a[max(0, nz[0] - int(0.008 * SR)):nz[-1] + int(0.02 * SR)]
        d = enc(a); idx[k] = [len(out), len(d), round(len(a) / SR, 3)]; out += d
    meta['units'] = idx; meta['tempo'] = 'words 1.3, phrases 1.1'
    open(f'{OUT}/voice_{vid}.mp3', 'wb').write(bytes(out)); json.dump(meta, open(f'{OUT}/voice_{vid}.json', 'w'), separators=(',', ':'))
    print(vid, len(idx), 'pieces', len(out) // 1024, 'KB', flush=True)
