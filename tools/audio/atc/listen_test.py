"""Intelligibility check of messages joined from the voice library (as the browser joins them), heard by Whisper.
python3 listen_test.py <voices dir> <voice id> <tts dir (asr.py)>"""
import sys, json, io, numpy as np, subprocess, random, re
VD, VID, TD = sys.argv[1:4]
sys.path.insert(0, TD); import asr
meta = json.load(open(f'{VD}/voice_{VID}.json')); blob = open(f'{VD}/voice_{VID}.mp3', 'rb').read()
def piece(k):
    o, n, _ = meta['units'][k]
    a = np.frombuffer(subprocess.run(['ffmpeg', '-v', 'error', '-i', '-', '-f', 'f32le', '-ac', '1', '-ar', '16000', '-'], input=blob[o:o + n], capture_output=True).stdout, np.float32)
    env = np.abs(a); thr = env.max() * 0.02; nz = np.flatnonzero(env > thr); return a[max(0, nz[0] - 96):nz[-1] + 320]
def join(keys):
    out = []
    for i, k in enumerate(keys):
        out.append(piece(k)); nxt = i < len(keys) - 1
        gap = 0 if not nxt else 0.15 if k.endswith(',') else 0.28 if k[-1] in '.?' else 0.04
        out.append(np.zeros(int(gap * 16000), np.float32))
    return np.concatenate(out)
U = meta['units']
tests = [
  ['indigo', 'two', 'four', 'five,', 'cleared to', 'mumbai,', 'parva', 'two', 'alpha', 'departure,', 'runway', 'two', 'niner', 'right,', 'climb four thousand feet,', 'squawk', 'four', 'five', 'two', 'one.'],
  ['air india', 'one', 'zero', 'one,', 'push back and start up approved,', 'facing east.'],
  ['spice jet', 'eight', 'one', 'seven,', 'taxi to holding point runway', 'two', 'eight', 'via', 'kilo,', 'hotel,', 'q n h', 'one', 'zero', 'one', 'two.'],
]
for t in tests:
    keys = [k if k in U else (k + ',' if k + ',' in U else k.rstrip(',.')) for k in t]
    miss = [k for k in keys if k not in U]
    if miss: print('missing', miss); continue
    a = join(keys); s = asr.R.create_stream(); s.accept_waveform(16000, a); asr.R.decode_stream(s)
    print(f'{len(a) / 16000:.1f}s | said: {" ".join(t)}\n       heard: {s.result.text}')
