"""Overhead switch sounds. A real switch is several small impacts a few milliseconds apart (lever leaves its rest, snaps
over centre, hits the stop, contacts close), each one ringing the metal or plastic part it hits and thumping the panel
behind. That is what is built here: every impact excites a bank of damped resonances plus a little contact noise, and the
result is balanced to the octave spectrum and tail measured on the owner's own recording of a real Korry button.
The Korry press and release are cut from that recording itself.   usage: switches.py <sim_power_up.flac> <out dir>"""
import subprocess, sys, wave, numpy as np
SRC, OUT = sys.argv[1:3]; SR = 44100; rng = np.random.default_rng(3207)
F = np.array([60, 125, 250, 500, 1000, 2000, 4000, 8000, 16000.])

def save(name, s):
    w = wave.open('/tmp/_s.wav', 'wb'); w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes((np.clip(s, -1, 1) * 32767).astype(np.int16).tobytes()); w.close()
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', '/tmp/_s.wav', '-c:a', 'libmp3lame', '-q:a', '1', f'{OUT}/click_{name}.mp3'], check=True)

x = np.frombuffer(subprocess.run(['ffmpeg', '-v', 'error', '-i', SRC, '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'], capture_output=True).stdout, np.float32).copy(); x -= x.mean()
G = 0.9 / np.abs(x[int(2.15 * SR):int(2.8 * SR)]).max()
def cut(a, b, fi=0.002, fo=0.03): s = x[int(a * SR):int(b * SR)] * G; s[:int(fi * SR)] *= np.linspace(0, 1, int(fi * SR)); k = int(fo * SR); s[-k:] *= np.linspace(1, 0, k) ** 2; return s
def rate(s, r): return np.interp(np.arange(0, len(s) - 1, r), np.arange(len(s)), s)
press, rel = cut(0.630, 0.772), cut(0.786, 0.920)
for i, (p, q) in enumerate([(press, 1.0), (cut(1.245, 1.296, fo=0.012), 1.03), (cut(5.116, 5.180, fo=0.015), 0.98)]): save(f'korry_dn_{i + 1}', p); save(f'korry_up_{i + 1}', 1.6 * rate(rel, q))

def impact(y, t0, amp, modes, noise, tau_n):
    k = int(t0 * SR); n = len(y) - k; t = np.arange(n) / SR; out = np.zeros(n)
    for lo, hi, cnt, tau, a in modes:   # resonances between lo and hi Hz; higher ones die sooner
        for f in np.exp(rng.uniform(np.log(lo), np.log(hi), cnt)): out += a / np.sqrt(cnt) * rng.uniform(0.4, 1.3) * np.sin(2 * np.pi * f * t + rng.uniform(0, 6.28)) * np.exp(-t / (tau * (lo * hi) ** 0.25 / f ** 0.5 * rng.uniform(0.7, 1.4)))
    out += noise * rng.standard_normal(n) * np.exp(-t / tau_n); out *= 1 - np.exp(-t / 0.00012); y[k:] += amp * out
def scrape(y, a, b, amp):   # the lever or knob sliding before it lets go
    i, j = int(a * SR), int(b * SR); n = j - i; e = np.hanning(n) * (0.4 + 0.6 * np.abs(np.interp(np.arange(n), np.arange(0, n, 60), rng.standard_normal(len(np.arange(0, n, 60)))))); y[i:j] += amp * rng.standard_normal(n) * e
def finish(y, target, peak):
    n = len(y); S = np.fft.rfft(y); fr = np.fft.rfftfreq(n, 1 / SR); P = np.abs(S) ** 2
    have = np.array([10 * np.log10(P[(fr >= a) & (fr < b)].sum() + 1e-12) for a, b in zip(F, F[1:])]); g = np.array(target, float) - have; c = np.sqrt(F[:-1] * F[1:]); g -= g.mean()
    y = np.fft.irfft(S * 10 ** (np.interp(np.log(np.maximum(fr, 20)), np.log(c), g) / 20), n)
    t = np.arange(n) / SR; r = np.zeros(n)                       # the flight deck: a few early reflections, a short dull tail
    for d, a in ((0.0031, 0.22), (0.0057, 0.16), (0.0093, 0.12), (0.0148, 0.08), (0.021, 0.05)): k = int(d * SR); r[k:] += a * y[:-k]
    y = y + r; h = rng.standard_normal(int(0.16 * SR)) * np.exp(-np.arange(int(0.16 * SR)) / SR / 0.035); h = np.convolve(h, np.ones(9) / 9, 'same'); y = y + 0.05 * np.convolve(y, h)[:n]
    y *= np.minimum(1, (t[-1] - t) / 0.04); return y / np.abs(y).max() * peak

METAL = [(2000, 9000, 14, 0.006, 0.8), (700, 2000, 6, 0.008, 0.5)]; BODY = [(110, 420, 6, 0.022, 1.0)]; PLASTIC = [(700, 3200, 12, 0.006, 0.9), (3200, 9000, 6, 0.003, 0.35)]
R = rng.uniform
def toggle(): y = np.zeros(int(0.24 * SR)); scrape(y, 0.0, 0.014, 0.05); a = 0.014 + R(0, 0.003); impact(y, a, 0.55, METAL, 0.25, 0.0008); impact(y, a + R(0.003, 0.005), 1.0, METAL + BODY, 0.4, 0.001); impact(y, a + R(0.010, 0.014), 0.35, METAL, 0.2, 0.0007); impact(y, a + R(0.02, 0.027), 0.13, METAL, 0.1, 0.0006); return finish(y, [-15, -12, -11, -11, -9, -6, -8, -6], R(0.36, 0.42))
def heavy(): y = np.zeros(int(0.30 * SR)); impact(y, 0.002, 0.22, METAL, 0.2, 0.0008); scrape(y, 0.006, 0.040, 0.06); a = 0.042 + R(0, 0.006); impact(y, a, 0.6, METAL + BODY, 0.3, 0.001); impact(y, a + R(0.005, 0.008), 1.0, METAL + BODY + BODY, 0.4, 0.0013); impact(y, a + R(0.016, 0.022), 0.4, METAL, 0.2, 0.0008); return finish(y, [-11, -9, -8, -9, -8, -7, -10, -9], R(0.44, 0.5))
def selector(): y = np.zeros(int(0.28 * SR)); scrape(y, 0.0, 0.026, 0.05); a = 0.026 + R(0, 0.004); impact(y, a, 0.5, PLASTIC, 0.2, 0.001); impact(y, a + R(0.005, 0.008), 1.0, PLASTIC + BODY + BODY, 0.35, 0.0014); impact(y, a + R(0.013, 0.018), 0.45, PLASTIC + BODY, 0.2, 0.001); return finish(y, [-11, -8, -7, -8, -8, -8, -11, -11], R(0.40, 0.46))
def g_open(): y = np.zeros(int(0.32 * SR)); impact(y, 0.001, 0.4, PLASTIC, 0.25, 0.0008); [scrape(y, t, t + 0.02, 0.035) for t in (0.012, 0.03, 0.05)]; a = 0.082 + R(-0.008, 0.01); impact(y, a, 1.0, PLASTIC + BODY, 0.3, 0.0012); impact(y, a + R(0.018, 0.026), 0.3, PLASTIC, 0.15, 0.0009); return finish(y, [-15, -12, -10, -9, -7, -7, -10, -10], R(0.30, 0.36))
def g_close(): y = np.zeros(int(0.30 * SR)); scrape(y, 0.0, 0.03, 0.03); a = 0.034 + R(0, 0.006); impact(y, a, 1.0, PLASTIC + PLASTIC + BODY, 0.4, 0.0012); impact(y, a + R(0.02, 0.028), 0.42, PLASTIC, 0.2, 0.001); impact(y, a + R(0.04, 0.05), 0.16, PLASTIC, 0.1, 0.0008); return finish(y, [-13, -10, -9, -8, -7, -7, -9, -8], R(0.36, 0.42))
def b_dn(): y = np.zeros(int(0.18 * SR)); impact(y, 0.001, 0.7, PLASTIC + BODY, 0.2, 0.001); impact(y, R(0.007, 0.011), 1.0, PLASTIC + BODY, 0.3, 0.0011); return finish(y, [-13, -10, -9, -9, -8, -7, -10, -9], R(0.26, 0.31))
def b_up(): y = np.zeros(int(0.16 * SR)); impact(y, 0.001, 1.0, PLASTIC, 0.3, 0.0009); impact(y, R(0.006, 0.009), 0.35, PLASTIC, 0.15, 0.0007); return finish(y, [-19, -16, -13, -10, -8, -6, -8, -7], R(0.15, 0.19))
for name, f in dict(toggle=toggle, toggle_heavy=heavy, selector=selector, guard_open=g_open, guard_close=g_close, pushbutton=b_dn, pushbutton_up=b_up).items():
    for v in (1, 2, 3): save(f'{name}_{v}', f())
