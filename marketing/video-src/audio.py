import json, wave, numpy as np
SR = 44100
rng = np.random.default_rng(7)
d = json.load(open('sfx.json'))
DUR = d['dur']
N = int(DUR * SR) + SR
L = np.zeros(N); R = np.zeros(N)

def svf(x, fc, q=0.7, mode='bp'):
    """State-variable filter with per-sample cutoff array fc."""
    fc = np.broadcast_to(np.asarray(fc, float), x.shape)
    f = 2 * np.sin(np.pi * np.clip(fc, 20, SR / 6) / SR)
    lo = bp = 0.0; out = np.empty_like(x); damp = 1 / q
    for i in range(len(x)):
        hi = x[i] - lo - damp * bp
        bp += f[i] * hi
        lo += f[i] * bp
        out[i] = bp if mode == 'bp' else lo if mode == 'lp' else hi
    return out

def env(n, a, dcy):
    t = np.arange(n) / SR
    return np.minimum(1, t / max(a, 1e-4)) * np.exp(-np.maximum(0, t - a) / dcy)

def add(t, sig, g=1.0, pan=0.0):
    i = int(t * SR)
    if i < 0: sig = sig[-i:]; i = 0
    n = min(len(sig), N - i)
    if n <= 0: return
    if np.ndim(pan) == 0:
        l, r = np.cos((pan + 1) * np.pi / 4), np.sin((pan + 1) * np.pi / 4)
    else:
        pan = pan[:n]; l, r = np.cos((pan + 1) * np.pi / 4), np.sin((pan + 1) * np.pi / 4)
    L[i:i + n] += sig[:n] * g * l * 1.41
    R[i:i + n] += sig[:n] * g * r * 1.41

# ---------- sound designs ----------
def swoosh(dur=0.42, f0=500, f1=5000, pan=True):
    n = int(dur * SR); t = np.linspace(0, 1, n)
    x = rng.standard_normal(n)
    fc = f0 * (f1 / f0) ** (np.sin(t * np.pi / 2))
    y = svf(x, fc, q=1.6, mode='bp')
    e = np.sin(np.pi * t) ** 1.6 * (1 - t) ** 0.6
    y = y * e
    return y / (np.abs(y).max() + 1e-9), (np.linspace(-0.7, 0.7, n) if pan else 0.0)

def whoosh(dur=0.75):
    n = int(dur * SR); t = np.linspace(0, 1, n)
    x = rng.standard_normal(n)
    fc = 180 * (3200 / 180) ** (t ** 0.7)
    y = svf(x, fc, q=1.2, mode='bp') + 0.5 * svf(x, fc * 0.5, q=0.8, mode='lp')
    e = (t ** 1.5) * np.exp(-((t - 0.78) / 0.22) ** 2) + 0.05
    y *= e / e.max()
    return y / (np.abs(y).max() + 1e-9)

def swish(dur=0.22):
    n = int(dur * SR); t = np.linspace(0, 1, n)
    y = svf(rng.standard_normal(n), 3000 + 6000 * t, q=2.0, mode='bp') * np.sin(np.pi * t) ** 2
    return y / (np.abs(y).max() + 1e-9)

def key(v):
    n = int(0.05 * SR); t = np.arange(n) / SR
    click = svf(rng.standard_normal(n), 3200 + 2200 * v, q=3, mode='bp') * np.exp(-t / 0.006)
    thock = np.sin(2 * np.pi * (180 + 60 * v) * t) * np.exp(-t / 0.018) * 0.5
    y = click / (np.abs(click).max() + 1e-9) + thock
    return y / np.abs(y).max()

def tap():
    n = int(0.09 * SR); t = np.arange(n) / SR
    f = 900 * np.exp(-t / 0.02) + 260
    y = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 0.03)
    return y

def pop():
    n = int(0.12 * SR); t = np.arange(n) / SR
    f = 380 + 900 * np.exp(-t / 0.012)
    return np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 0.04)

def tick():
    n = int(0.04 * SR); t = np.arange(n) / SR
    return np.sin(2 * np.pi * 2400 * t) * np.exp(-t / 0.008)

def ding(hi=0):
    n = int(0.9 * SR); t = np.arange(n) / SR
    b = 1568 if hi else 1318.5
    y = (np.sin(2 * np.pi * b * t) + 0.55 * np.sin(2 * np.pi * b * 1.5 * t) * np.exp(-t / 0.12) + 0.25 * np.sin(2 * np.pi * b * 2 * t)) * np.exp(-t / 0.28)
    return y * np.minimum(1, t / 0.003) / 1.6

def cash():
    a = ding(1); b = ding(0)
    out = np.zeros(int(1.0 * SR)); out[:len(a)] += a
    k = int(0.08 * SR); out[k:k + len(b)] += b[:len(out) - k] * 0.9
    return out / np.abs(out).max()

def boom():
    n = int(1.3 * SR); t = np.arange(n) / SR
    f = 42 + 110 * np.exp(-t / 0.05)
    sub = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 0.45)
    hit = svf(rng.standard_normal(n), 1200, q=0.7, mode='lp') * np.exp(-t / 0.05)
    y = sub + 0.35 * hit / (np.abs(hit).max() + 1e-9)
    return y / np.abs(y).max()

def riser(dur):
    n = int(dur * SR); t = np.linspace(0, 1, n)
    y = svf(rng.standard_normal(n), 400 * (8000 / 400) ** t, q=2.5, mode='bp') * t ** 2
    return y / (np.abs(y).max() + 1e-9)

cache = {}
def once(name, fn):
    if name not in cache: cache[name] = fn()
    return cache[name]

for e in d['sfx']:
    t, ty, g = e['t'], e['type'], e.get('g', 1.0)
    if ty == 'key':
        v = e.get('v', 0.5); k = int(v * 6)
        add(t, once(f'key{k}', lambda: key(k / 6)), 0.26 * g * (0.75 + 0.5 * v), pan=(v - 0.5) * 0.3)
    elif ty == 'swoosh':
        s, p = swoosh(0.36, 450, 5200); add(t, s, 0.42 * g, pan=p if e.get('pan') else p * 0.4)
    elif ty == 'whoosh':
        add(t - 0.35, once('whoosh', whoosh), 0.5 * g)
    elif ty == 'swish':
        add(t, once('swish', swish), 0.17 * g)
    elif ty == 'tap':
        add(t, once('tap', tap), 0.34 * g)
    elif ty == 'pop':
        add(t, once('pop', pop), 0.3 * g)
    elif ty == 'tick':
        add(t, once('tick', tick), 0.12 * g)
    elif ty == 'ding':
        add(t, once('ding%d' % e.get('hi', 0), lambda: ding(e.get('hi', 0))), 0.2 * g)
    elif ty == 'cash':
        add(t, once('cash', cash), 0.3 * g)
    elif ty == 'boom':
        add(t, once('boom', boom), 0.7 * g)
    elif ty == 'riser':
        dd = e.get('d', 0.8); add(t, riser(dd), 0.22 * g)

# ---------- music bed (116 bpm, A minor: Am F C G) ----------
BPM = 116; beat = 60 / BPM
ML = np.zeros(N); MR = np.zeros(N)
def madd(t, sig, g, pan=0.0):
    i = int(t * SR); n = min(len(sig), N - i)
    if n <= 0 or i < 0: return
    ML[i:i + n] += sig[:n] * g * (1 - pan * 0.5); MR[i:i + n] += sig[:n] * g * (1 + pan * 0.5)

def kick():
    n = int(0.4 * SR); t = np.arange(n) / SR
    f = 46 + 120 * np.exp(-t / 0.03)
    return np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 0.16)
def hat():
    n = int(0.05 * SR); t = np.arange(n) / SR
    x = rng.standard_normal(n); x = x - svf(x, 7000, 0.7, 'lp')
    return x * np.exp(-t / 0.012) / 3
def clap():
    n = int(0.2 * SR); t = np.arange(n) / SR
    x = svf(rng.standard_normal(n), 1500, 1.2, 'bp')
    e = np.exp(-t / 0.05) * (1 + 0.6 * (np.sin(2 * np.pi * 90 * t) > 0))
    return x * e / (np.abs(x).max() + 1e-9)
K, H, C = kick(), hat(), clap()
chords = [(57, 60, 64), (53, 57, 60), (48, 55, 64), (55, 59, 62)]  # midi
mf = lambda m: 440 * 2 ** ((m - 69) / 12)

def pad(ch, dur):
    n = int(dur * SR); t = np.arange(n) / SR; y = np.zeros(n)
    for m in ch:
        for det in (-0.12, 0.12):
            f = mf(m + 12) * (1 + det / 100)
            y += sum(np.sin(2 * np.pi * f * h * t) / h ** 1.6 for h in (1, 2, 3))
    e = np.minimum(1, t / 0.25) * np.minimum(1, (dur - t) / 0.2)
    return y * e / 12
def bass(m, dur):
    n = int(dur * SR); t = np.arange(n) / SR
    f = mf(m - 12)
    y = np.sin(2 * np.pi * f * t) + 0.3 * np.sin(4 * np.pi * f * t)
    return y * np.minimum(1, t / 0.005) * np.exp(-t / (dur * 0.7))

def section(t):
    if t < 4.6: return 'intro'
    if 36.45 <= t < 38.3: return 'break'
    if t >= 45.6: return 'end'
    return 'full'

bar = 4 * beat
t = 0.0; b = 0
while t < DUR:
    ch = chords[b % 4]
    sec = section(t)
    padg = 0.05 if sec in ('intro', 'break') else 0.07
    madd(t, pad(ch, bar), padg)
    for i in range(16):
        tt = t + i * beat / 4
        if tt >= DUR: break
        s = section(tt)
        if s == 'full':
            if i % 4 == 0: madd(tt, K, 0.55)
            if i % 8 == 4: madd(tt, C, 0.11)
            if i % 2 == 1: madd(tt, H, 0.16 + 0.06 * (i % 4 == 2), pan=0.3)
            if i % 2 == 0: madd(tt, bass(ch[0] if i % 8 else ch[0], beat / 2), 0.16)
        elif s == 'intro' and tt > 1.2 and i % 4 == 0:
            madd(tt, K, 0.3)
        elif s == 'intro' and i % 2 == 1:
            madd(tt, H, 0.08, pan=0.3)
    t += bar; b += 1

# fade music in/out and duck under booms
fade = np.ones(N); tt = np.arange(N) / SR
fade *= np.clip(tt / 0.6, 0, 1)
fade *= np.clip((DUR - tt) / 1.0, 0, 1)
L += ML * fade * 0.36; R += MR * fade * 0.36

# ---------- master ----------
mix = np.stack([L, R], 1)[: int(DUR * SR)]
mix = np.tanh(mix * 1.15) / np.tanh(1.15)
peak = np.abs(mix).max(); mix = mix / peak * 0.89
pcm = (mix * 32767).astype('<i2')
with wave.open('audio.wav', 'wb') as w:
    w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes(pcm.tobytes())
print('ok', mix.shape, 'peak', peak)
