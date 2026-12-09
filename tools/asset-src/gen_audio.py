# フェーズ4の音を合成する（すべて自作。外部素材は使わない）
import numpy as np, subprocess, os, sys, wave, tempfile
from scipy.signal import lfilter

OUT = sys.argv[1]
SR = 44100
rng = np.random.default_rng(20261209)

def t(d): return np.arange(int(SR * d)) / SR
def env(n, a=0.005, r=None, curve=4.0):
    e = np.ones(n)
    na = max(1, int(SR * a))
    e[:na] = np.linspace(0, 1, na)
    if r is None:
        e[na:] = np.exp(-curve * np.linspace(0, 1, n - na))
    return e
def adsr(n, a, d, s, r):
    na, nd, nr = int(SR * a), int(SR * d), int(SR * r)
    ns = max(0, n - na - nd - nr)
    return np.concatenate([np.linspace(0, 1, na), np.linspace(1, s, nd), np.full(ns, s), np.linspace(s, 0, nr)])[:n]
def sine(f, d, ph=0): x = t(d); return np.sin(2 * np.pi * (f if np.isscalar(f) else np.cumsum(f) / SR) * (x if np.isscalar(f) else 1) + ph)
def osc(freq, d, kind='sine'):
    n = int(SR * d)
    f = np.full(n, freq) if np.isscalar(freq) else np.asarray(freq)[:n]
    ph = np.cumsum(f) / SR
    if kind == 'sine': return np.sin(2 * np.pi * ph)
    if kind == 'square': return np.sign(np.sin(2 * np.pi * ph)) * 0.6
    if kind == 'saw': return 2 * (ph - np.floor(ph + 0.5)) * 0.6
    if kind == 'tri': return 2 * np.abs(2 * (ph - np.floor(ph + 0.5))) - 1
def sweep(f0, f1, d, exp=True):
    n = int(SR * d)
    return np.geomspace(f0, f1, n) if exp else np.linspace(f0, f1, n)
def noise(d): return rng.uniform(-1, 1, int(SR * d))
def lp(x, cutoff):
    # 1次のローパス（cutoff は定数または配列）
    if np.isscalar(cutoff):
        a = np.exp(-2 * np.pi * cutoff / SR)
        return lfilter([1 - a], [1, -a], x)
    c = cutoff
    a = np.exp(-2 * np.pi * c / SR)
    y = np.zeros_like(x); prev = 0.0
    for i in range(len(x)):
        prev = (1 - a[i]) * x[i] + a[i] * prev
        y[i] = prev
    return y
def hp(x, cutoff): return x - lp(x, cutoff)
def bp(x, f, q=5):
    # 2次のバンドパス（RBJ）
    w = 2 * np.pi * f / SR; al = np.sin(w) / (2 * q)
    b0, b1, b2, a0, a1, a2 = al, 0, -al, 1 + al, -2 * np.cos(w), 1 - al
    return lfilter([b0 / a0, b1 / a0, b2 / a0], [1, a1 / a0, a2 / a0], x)
def mix(*parts):
    n = max(len(p) for p in parts)
    out = np.zeros(n)
    for p in parts: out[:len(p)] += p
    return out
def place(buf, x, at):
    i = int(at * SR)
    if i >= len(buf): return
    m = min(len(x), len(buf) - i)
    buf[i:i + m] += x[:m]
def norm(x, peak=0.9):
    m = np.max(np.abs(x)) or 1
    return x / m * peak
def fade(x, a=0.003, r=0.02):
    na, nr = int(SR * a), int(SR * r)
    x = x.copy()
    if na: x[:na] *= np.linspace(0, 1, na)
    if nr: x[-nr:] *= np.linspace(1, 0, nr)
    return x
def bell(f, d, decay=3.0):
    x = t(d)
    parts = [(1, 1), (2.76, 0.5), (5.4, 0.25), (8.93, 0.12)]
    return sum(a * np.sin(2 * np.pi * f * m * x) * np.exp(-decay * m ** 0.5 * x) for m, a in parts)
def reverb(x, wet=0.25, times=(0.029, 0.037, 0.043, 0.053), fb=0.5):
    y = x.copy()
    for dt in times:
        dly = int(SR * dt); buf = np.zeros(len(x) + dly * 8)
        buf[:len(x)] = x
        for k in range(1, 8):
            buf[dly * k:dly * k + len(x)] += x * (fb ** k)
        y = y + wet / len(times) * buf[:len(x)]
    return y

def save(path, x, stereo=False, kbps=96):
    full = os.path.join(OUT, path)
    os.makedirs(os.path.dirname(full), exist_ok=True)
    x = np.clip(x, -1, 1)
    data = (x * 32767).astype(np.int16)
    with tempfile.NamedTemporaryFile(suffix='.wav', delete=False) as tmp:
        with wave.open(tmp.name, 'wb') as w:
            w.setnchannels(2 if stereo else 1); w.setsampwidth(2); w.setframerate(SR)
            w.writeframes(data.T.tobytes() if stereo else data.tobytes())
        subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', tmp.name, '-codec:a', 'libmp3lame', '-b:a', f'{kbps}k', full], check=True)
        os.unlink(tmp.name)

# ── 声っぽい音（フォルマント合成。仮の掛け声） ──
VOWEL = {'a': (800, 1200, 2500), 'i': (300, 2300, 3000), 'u': (350, 800, 2300), 'e': (450, 1900, 2600), 'o': (480, 850, 2500)}
def vowel(v, d, f0=170, f0end=None):
    n = int(SR * d)
    f = np.linspace(f0, f0end or f0 * 0.85, n)
    src = osc(f, d, 'saw') + 0.05 * noise(d)
    out = sum(bp(src, fm, q=6) * g for fm, g in zip(VOWEL[v], (1.0, 0.6, 0.25)))
    return out * adsr(n, 0.02, 0.05, 0.8, min(0.08, d * 0.4))
def voice_ha(): return norm(mix(hp(noise(0.06), 1500) * env(int(SR * 0.06), 0.002) * 0.4, np.concatenate([np.zeros(int(SR * 0.04)), vowel('a', 0.28, 210, 160)])))
def voice_ou(): return norm(np.concatenate([vowel('o', 0.18, 160, 170), vowel('u', 0.22, 170, 140)]))
def voice_seiya():
    s = bp(noise(0.1), 6000, 2) * env(int(SR * 0.1), 0.01, curve=2) * 0.6
    return norm(np.concatenate([s, vowel('e', 0.12, 190, 200), vowel('i', 0.08, 200, 200), np.zeros(int(SR * 0.05)), vowel('i', 0.04, 230, 240), vowel('a', 0.3, 240, 170)]))

# ── 効果音 ──
def se():
    S = {}
    d = 0.14; S['hit_light'] = norm(mix(lp(noise(d), 3000) * env(int(SR * d), 0.001, curve=9), osc(sweep(220, 80, d), d) * env(int(SR * d), 0.001, curve=7) * 0.8))
    d = 0.35; S['hit_heavy'] = norm(mix(lp(noise(d), 1500) * env(int(SR * d), 0.001, curve=7), osc(sweep(140, 40, d), d) * env(int(SR * d), 0.001, curve=5)))
    d = 0.25; n = int(SR * d); S['slash'] = norm(bp(noise(d), 1, 1) * 0 + lp(hp(noise(d), 800), np.geomspace(9000, 1200, n)) * adsr(n, 0.02, 0.05, 0.6, 0.15))
    d = 0.12; S['punch'] = norm(mix(osc(sweep(160, 60, d), d) * env(int(SR * d), 0.001, curve=8), lp(noise(d), 1200) * env(int(SR * d), 0.001, curve=15) * 0.5))
    d = 0.16; S['shot'] = norm(osc(sweep(1400, 300, d), d, 'square') * env(int(SR * d), 0.001, curve=6) + hp(noise(d), 3000) * env(int(SR * d), 0.001, curve=20) * 0.3)
    d = 0.9; n = int(SR * d); f = sweep(300, 900, d) * (1 + 0.02 * np.sin(2 * np.pi * 30 * t(d)))
    S['beam'] = norm(lp(osc(f, d, 'saw') + osc(f * 1.01, d, 'saw'), 3000) * adsr(n, 0.05, 0.1, 0.8, 0.3))
    d = 1.3; n = int(SR * d); S['explosion'] = norm(reverb(mix(lp(noise(d), np.geomspace(4000, 200, n)) * env(n, 0.002, curve=4), osc(sweep(90, 30, d), d) * env(n, 0.002, curve=3) * 0.9), 0.3))
    S['pickup'] = norm(fade(np.concatenate([osc(880, 0.07, 'square') * 0.5, osc(1320, 0.12, 'square') * 0.5 * env(int(SR * 0.12), 0.001, curve=3)])))
    buf = np.zeros(int(SR * 0.9))
    for i, f in enumerate([523, 659, 784, 1047]): place(buf, bell(f, 0.5) * 0.4, i * 0.08)
    S['rescue'] = norm(reverb(buf, 0.3))
    d = 0.9; n = int(SR * d); S['absorb'] = norm(mix(lp(noise(d), np.geomspace(300, 6000, n)) * np.linspace(0, 1, n) ** 2, osc(sweep(60, 120, d), d) * 0.5 * np.linspace(0.2, 1, n)) * fade(np.ones(n), 0.001, 0.05))
    buf = np.zeros(int(SR * 1.4))
    for i, f in enumerate([1047, 1319, 1568, 2093, 2637]): place(buf, bell(f, 1.0, 2.5) * 0.3, i * 0.05)
    S['crest'] = norm(reverb(buf, 0.4))
    d = 1.6; n = int(SR * d); S['evolve'] = norm(mix(lp(osc(sweep(80, 400, d), d, 'saw') + osc(sweep(81, 404, d), d, 'saw'), 2500) * np.linspace(0.3, 1, n), lp(noise(d), 300) * 0.6) * adsr(n, 0.1, 0.2, 0.9, 0.3))
    d = 0.8; n = int(SR * d); buf = hp(noise(d), 4000) * env(n, 0.001, curve=10) * 0.8
    for i, f in enumerate([1600, 1200, 900, 600]): place(buf, osc(f, 0.15, 'tri') * env(int(SR * 0.15), 0.001, curve=6) * 0.4, 0.05 + i * 0.1)
    S['detransform'] = norm(buf)
    buf = np.zeros(int(SR * 0.6)); place(buf, bell(1568, 0.3) * 0.5, 0); place(buf, bell(2093, 0.4) * 0.5, 0.12); S['gauge_full'] = norm(buf)
    d = 1.1; n = int(SR * d); S['finisher'] = norm(reverb(sum(lp(osc(f * np.linspace(0.97, 1.0, n), d, 'saw'), 2500) for f in [110, 165, 220, 330]) * adsr(n, 0.15, 0.2, 0.8, 0.4), 0.3))
    buf = np.zeros(int(SR * 1.3))
    for k in range(3): place(buf, np.concatenate([osc(880, 0.12, 'square'), osc(660, 0.12, 'square')]) * 0.5 * fade(np.ones(int(SR * 0.24))), k * 0.4)
    S['zone_warn'] = norm(buf)
    d = 2.6; n = int(SR * d); f = 600 + 300 * np.sin(2 * np.pi * 0.8 * t(d) - np.pi / 2)
    S['boss_warn'] = norm(lp(osc(f, d, 'saw') + osc(f * 1.5, d, 'square') * 0.3, 3000) * adsr(n, 0.1, 0.1, 0.9, 0.4))
    d = 2.2; n = int(SR * d); f = sweep(90, 55, d) * (1 + 0.03 * np.sin(2 * np.pi * 7 * t(d)))
    S['boss_roar'] = norm(reverb(lp(osc(f, d, 'saw') + osc(f * 1.02, d, 'saw') + osc(f * 0.5, d, 'saw') + lp(noise(d), 800) * 0.8, 1800) * (0.6 + 0.4 * np.abs(np.sin(2 * np.pi * 9 * t(d)))) * adsr(n, 0.15, 0.3, 0.8, 0.6), 0.35))
    d = 1.0; n = int(SR * d); buf = lp(noise(d), np.geomspace(5000, 300, n)) * env(n, 0.001, curve=5)
    place(buf, osc(sweep(400, 60, 0.8), 0.8, 'saw') * env(int(SR * 0.8), 0.01, curve=3) * 0.5, 0.05); S['gate_break'] = norm(reverb(buf, 0.3))
    S['ui_click'] = norm(fade(osc(2000, 0.03, 'square') * env(int(SR * 0.03), 0.0005, curve=10), 0.0005, 0.005))
    S['ui_select'] = norm(fade(np.concatenate([osc(1200, 0.05, 'square'), osc(1800, 0.07, 'square') * env(int(SR * 0.07), 0.001, curve=4)]) * 0.6))
    S['countdown'] = norm(fade(osc(1000, 0.2, 'square') * env(int(SR * 0.2), 0.002, curve=3) * 0.6))
    # ファンファーレ
    buf = np.zeros(int(SR * 3.2)); notes = [(523, 0, .15), (659, .15, .15), (784, .3, .15), (1047, .45, .5), (988, 1.0, .2), (1047, 1.2, 1.6)]
    for f, at, dd in notes:
        n = int(SR * dd); place(buf, (osc(f, dd, 'square') * 0.4 + osc(f / 2, dd, 'tri') * 0.4) * adsr(n, 0.01, 0.05, 0.7, min(0.2, dd * 0.4)), at)
    S['victory'] = norm(reverb(buf, 0.25))
    buf = np.zeros(int(SR * 2.4))
    for i, f in enumerate([392, 370, 349, 311]):
        dd = 0.4 if i < 3 else 1.2; n = int(SR * dd); place(buf, osc(f, dd, 'tri') * adsr(n, 0.01, 0.1, 0.6, 0.2) * 0.6, i * 0.4)
    S['defeat'] = norm(reverb(buf, 0.25))
    d = 0.6; n = int(SR * d); buf = hp(noise(d), 5000) * (rng.uniform(0, 1, n) > 0.97) * 3 * env(n, 0.001, curve=3)
    for i, f in enumerate([2637, 3136, 3951]): place(buf, bell(f, 0.4, 5) * 0.15, i * 0.05)
    S['freeze'] = norm(buf)
    buf = np.zeros(int(SR * 0.8))
    for i, f in enumerate([523, 659, 784, 988]): place(buf, osc(f, 0.35, 'sine') * adsr(int(SR * 0.35), 0.03, 0.1, 0.5, 0.15) * 0.4, i * 0.09)
    S['heal'] = norm(reverb(buf, 0.3))
    S['voice_ha'] = voice_ha(); S['voice_ou'] = voice_ou(); S['voice_seiya'] = voice_seiya()
    GAIN = {'pickup': 0.45, 'ui_select': 0.4, 'zone_warn': 0.45, 'countdown': 0.55, 'ui_click': 0.6}
    for k, v in S.items(): save(f'se/{k}.mp3', fade(v, 0.001, 0.01) * GAIN.get(k, 1.0))
    return list(S)

# ── 待機音（2秒・ループ） ──
def standby():
    L = 2.0; n = int(SR * L); out = {}
    buf = np.zeros(n); seq = [880, 1175, 1319, 1175] * 4
    for i, f in enumerate(seq): place(buf, osc(f, 0.1, 'square') * env(int(SR * 0.1), 0.002, curve=5) * 0.4, i * 0.125)
    place(buf, osc(110, L, 'tri') * 0.15, 0); out['electronic'] = buf
    buf = np.zeros(n)
    for at, big in [(0, 1), (0.5, 0), (0.75, 0), (1.0, 1), (1.5, 0), (1.625, 0), (1.75, 0)]:
        d = 0.4; m = int(SR * d)
        place(buf, (osc(sweep(120 if big else 180, 50, d), d) + lp(noise(d), 500) * 0.3) * env(m, 0.001, curve=6) * (1 if big else 0.6), at)
    out['drum'] = buf
    buf = np.zeros(n)
    for at, f in [(0, 1568), (0.5, 1319), (1.0, 1568), (1.5, 1760)]: place(buf, bell(f, 0.5, 4) * 0.35, at)
    out['bell'] = buf
    buf = np.zeros(n); d = 0.9; m = int(SR * d)
    w = (osc(587, d) + osc(740, d) * 0.8 + osc(880, d) * 0.5 + bp(noise(d), 1500, 3) * 0.3) * adsr(m, 0.08, 0.1, 0.8, 0.2)
    place(buf, w * 0.4, 0); place(buf, w * 0.4, 1.0); out['whistle'] = buf
    buf = np.zeros(n)
    for at in [0, 1.0]:
        for off, g in [(0, 1), (0.18, 0.7)]:
            d = 0.18; m = int(SR * d); place(buf, osc(sweep(70, 40, d), d) * env(m, 0.005, curve=6) * g, at + off)
    out['heartbeat'] = buf
    for k, v in out.items(): save(f'standby/{k}.mp3', norm(v, 0.8))

# ── 変身音（1.5秒） ──
def henshin():
    d = 1.5; n = int(SR * d); out = {}
    buf = lp(osc(sweep(400, 3000, 0.4), 0.4, 'saw'), 6000) * env(int(SR * 0.4), 0.002, curve=1) * 0.3
    b2 = np.zeros(n); place(b2, buf, 0)
    for i, f in enumerate([2093, 2637, 3136]): place(b2, bell(f, 1.0, 2) * 0.25, 0.35 + i * 0.04)
    out['henshin_1'] = reverb(b2, 0.35)
    b = np.zeros(n); place(b, (osc(sweep(80, 30, 1.2), 1.2) + lp(noise(1.2), 400) * 0.6) * env(int(SR * 1.2), 0.002, curve=3), 0.05)
    place(b, lp(noise(0.3), 3000) * env(int(SR * 0.3), 0.001, curve=8) * 0.6, 0.05); out['henshin_2'] = reverb(b, 0.3)
    b = np.zeros(n)
    for i, f in enumerate([1047, 1319, 1568, 2093, 2637, 3136, 4186]): place(b, bell(f, 0.6, 4) * 0.25, i * 0.06)
    out['henshin_3'] = reverb(b, 0.4)
    b = np.zeros(n); dd = 0.25; m = int(SR * dd)
    place(b, lp(hp(noise(dd), 800), np.geomspace(10000, 1500, m)) * adsr(m, 0.01, 0.05, 0.6, 0.15), 0)
    place(b, (osc(sweep(150, 40, 0.8), 0.8) + lp(noise(0.8), 1500) * 0.5) * env(int(SR * 0.8), 0.001, curve=4), 0.22); out['henshin_4'] = reverb(b, 0.3)
    b = np.zeros(n); dd = 1.1; m = int(SR * dd)
    place(b, (lp(noise(dd), 250) + osc(45, dd) * 0.6) * np.linspace(0.1, 1, m) ** 2, 0)
    place(b, (osc(sweep(120, 40, 0.4), 0.4) + lp(noise(0.4), 2000) * 0.4) * env(int(SR * 0.4), 0.001, curve=5), 1.05); out['henshin_5'] = reverb(b, 0.3)
    for k, v in out.items(): save(f'henshin/{k}.mp3', norm(fade(v, 0.001, 0.05)))

# ── BGM（短いループ曲） ──
NOTE = lambda m: 440 * 2 ** ((m - 69) / 12)
def drum_kit(kind, d=0.25):
    m = int(SR * d)
    if kind == 'k': return osc(sweep(150, 45, 0.18), 0.18) * env(int(SR * 0.18), 0.001, curve=7)
    if kind == 's': return (hp(noise(0.15), 1200) * 0.7 + osc(sweep(260, 180, 0.15), 0.15, 'tri') * 0.4) * env(int(SR * 0.15), 0.001, curve=8)
    if kind == 'h': return hp(noise(0.05), 6000) * env(int(SR * 0.05), 0.001, curve=12) * 0.35
    if kind == 't': return (osc(sweep(110, 60, 0.35), 0.35) + lp(noise(0.35), 600) * 0.3) * env(int(SR * 0.35), 0.001, curve=5)
def song(name, bpm, key, scale, prog, bars, lead='square', drums='rock', arp=True, pad=True, seed=1, swing=0.0, length_loops=1):
    r = np.random.default_rng(seed)
    beat = 60 / bpm; bar = beat * 4
    total = bar * bars
    L = np.zeros(int(SR * total) + SR); R = np.zeros_like(L)
    def put(x, at, pan=0.0, g=1.0):
        place(L, x * g * (1 - max(0, pan)), at); place(R, x * g * (1 + min(0, pan)), at)
    sc = scale
    def deg(dg, octv=0):
        o, i = divmod(dg, len(sc))
        return key + sc[i] + 12 * (o + octv)
    # メロディの動機を作って繰り返す
    motif = []
    for _ in range(8):
        motif.append((int(r.integers(0, 2)) * 0.5 + (0.5 if r.random() < 0.3 else 0), int(r.choice([0, 1, 2, 3, 4, 2, 4, 5]))))
    for b in range(bars):
        chord_root = prog[b % len(prog)]
        at0 = b * bar
        # ベース
        for k in range(8):
            f = NOTE(deg(chord_root, -2) + (12 if k % 4 == 2 else 0))
            dd = beat / 2 * 0.9; n = int(SR * dd)
            put(lp(osc(f, dd, 'tri') + osc(f, dd, 'saw') * 0.25, 1500) * adsr(n, 0.005, 0.05, 0.7, 0.03), at0 + k * beat / 2 + (swing * beat / 2 if k % 2 else 0), 0, 0.5)
        # パッド
        if pad:
            dd = bar; n = int(SR * dd)
            ch = [NOTE(deg(chord_root + x, 0)) for x in (0, 2, 4)]
            pz = sum(lp(osc(f, dd, 'saw') + osc(f * 1.006, dd, 'saw'), 1600) for f in ch) * adsr(n, 0.2, 0.3, 0.6, 0.3)
            put(pz, at0, -0.3, 0.12); put(pz, at0, 0.3, 0.12)
        # アルペジオ
        if arp:
            for k in range(16):
                f = NOTE(deg(chord_root + [0, 2, 4, 7][k % 4], 1))
                dd = beat / 4 * 0.8; n = int(SR * dd)
                put(osc(f, dd, 'square') * env(n, 0.002, curve=5), at0 + k * beat / 4, 0.4 if k % 2 else -0.4, 0.07)
        # メロディ（2小節で1フレーズ。4小節ごとに変化）
        if b % 8 < 6:
            for k, (dur, dg) in enumerate(motif[(b % 2) * 4:(b % 2) * 4 + 4]):
                f = NOTE(deg(chord_root + dg + (1 if b % 8 >= 4 and k == 3 else 0), 1))
                dd = beat * (1 + dur) * 0.9; n = int(SR * dd)
                vib = f * (1 + 0.004 * np.sin(2 * np.pi * 5.5 * t(dd)))
                tone = osc(vib, dd, lead) if lead != 'flute' else (osc(vib, dd, 'sine') + 0.08 * bp(noise(dd), f * 2, 4))
                put(tone * adsr(n, 0.01 if lead != 'flute' else 0.06, 0.08, 0.7, 0.06), at0 + k * beat, 0.1, 0.22)
        # ドラム
        for k in range(16):
            at = at0 + k * beat / 4 + (swing * beat / 4 if k % 2 else 0)
            if drums == 'rock':
                if k in (0, 8, 10): put(drum_kit('k'), at, 0, 0.9)
                if k in (4, 12): put(drum_kit('s'), at, 0, 0.6)
                if k % 2 == 0: put(drum_kit('h'), at, 0.2, 0.8)
            elif drums == 'heavy':
                if k in (0, 3, 6, 8, 11, 14): put(drum_kit('k'), at, 0, 0.9)
                if k in (4, 12): put(drum_kit('s'), at, 0, 0.7)
                put(drum_kit('h'), at, 0.2, 0.5)
            elif drums == 'taiko':
                if k in (0, 6, 8, 14): put(drum_kit('t'), at, 0, 0.8)
                if k in (4, 12): put(drum_kit('s'), at, 0, 0.35)
                if k % 4 == 2: put(drum_kit('h'), at, 0.2, 0.6)
            elif drums == 'soft':
                if k in (0, 8): put(drum_kit('k'), at, 0, 0.6)
                if k in (12,): put(drum_kit('s'), at, 0, 0.3)
                if k % 4 == 2: put(drum_kit('h'), at, 0.2, 0.5)
            elif drums == 'fast':
                if k % 4 == 0 or k in (6, 14): put(drum_kit('k'), at, 0, 0.9)
                if k in (4, 12): put(drum_kit('s'), at, 0, 0.7)
                put(drum_kit('h'), at, 0.3, 0.6)
    # ループのつなぎ目：はみ出た分を先頭に重ねる
    n = int(SR * total)
    tailL, tailR = L[n:], R[n:]
    L = L[:n]; R = R[:n]; L[:len(tailL)] += tailL; R[:len(tailR)] += tailR
    st = np.vstack([L, R])
    st = st / (np.max(np.abs(st)) or 1) * 0.85
    save(f'bgm/{name}.mp3', st, stereo=True, kbps=112)
    return total

MAJOR = [0, 2, 4, 5, 7, 9, 11]; MINOR = [0, 2, 3, 5, 7, 8, 10]; DORIAN = [0, 2, 3, 5, 7, 9, 10]; HARM = [0, 2, 3, 5, 7, 8, 11]

def bgm():
    lens = {}
    lens['lobby'] = song('lobby', 100, 60, MAJOR, [0, 5, 3, 4], 16, lead='tri', drums='soft', seed=3)
    lens['city'] = song('city', 140, 57, MINOR, [0, 5, 2, 6], 24, lead='square', drums='rock', seed=7)
    lens['quarry'] = song('quarry', 128, 55, DORIAN, [0, 0, 3, 4], 24, lead='saw', drums='heavy', seed=11)
    lens['forest'] = song('forest', 108, 62, HARM, [0, 5, 3, 4], 16, lead='flute', drums='taiko', arp=False, seed=13, swing=0.12)
    lens['boss'] = song('boss', 164, 52, HARM, [0, 0, 5, 4], 24, lead='saw', drums='fast', seed=17)
    lens['results'] = song('results', 120, 60, MAJOR, [0, 3, 4, 0], 8, lead='square', drums='rock', seed=19)
    return lens

if __name__ == '__main__':
    which = sys.argv[2] if len(sys.argv) > 2 else 'all'
    if which in ('all', 'se'): print('se', len(se()))
    if which in ('all', 'standby'): standby(); print('standby ok')
    if which in ('all', 'henshin'): henshin(); print('henshin ok')
    if which in ('all', 'bgm'): print('bgm', bgm())
