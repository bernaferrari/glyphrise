import numpy as np
from scipy.signal import butter, sosfilt
from scipy.io.wavfile import write

sr = 48000
mix = np.zeros((sr * 20, 2))
rng = np.random.default_rng(13)


def put(start, sound, pan=0):
    n = round(start * sr)
    buf = mix[n : n + len(sound)]
    buf += sound[: len(buf), None] * np.sqrt([1 - pan, 1 + pan])


def clock(length):
    return np.arange(round(sr * length)) / sr


def tone(x):
    return np.sin(2 * np.pi * x)


def freq(n):
    return 440 * 2 ** ((n - 69) / 12)


def noise(t, f):
    return sosfilt(
        butter(2, f, fs=sr, btype="bandpass", output="sos"), rng.normal(size=len(t))
    )


def pluck(at, n, vol, pan=0, decay=0.19):
    t = clock(2)
    x = t * freq(n)
    y = (
        (
            tone(x + 0.22 * np.exp(-20 * t) * tone(2 * x))
            + 0.25 * tone(2.004 * x)
            + 0.11 * tone(3 * x)
        )
        * np.exp(-t / decay)
        * (1 - np.exp(-950 * t))
    )
    for k, g in enumerate([1, 0.21, 0.10, 0.055]):
        put(at + 0.375 * k, y * vol * g, pan * (-1) ** k)


chords = [
    (38, [57, 61, 64, 66]),
    (42, [57, 61, 64, 68]),
    (33, [56, 59, 61, 64]),
    (40, [56, 59, 62, 66]),
]
for bar in range(10):
    a = bar * 2
    bass, notes = chords[bar % 4 if bar < 9 else 2]
    for j, n in enumerate(notes):
        t = clock(2.7)
        x = freq(n) * t
        env = (1 - np.exp(-12 * t)) * np.exp(-t * 0.95) * np.clip((2.7 - t) * 2, 0, 1)
        put(
            a,
            (tone(x * 0.997) + tone(x * 1.003) + 0.2 * tone(2 * x)) * env * 0.043,
            (j - 1.5) * 0.45,
        )
    for k in [0, 3, 6, 7] if bar % 2 == 0 else [0, 2, 3, 5]:
        if a + k / 4 >= 17:
            continue
        pluck(
            a + k / 4, notes[[1, 2, 3, 1, 0, 2, 3, 0][k]] + 12, 0.112, (-1) ** k * 0.32
        )
    for k in [0, 0.75, 1.25, 1.75]:
        if a + k >= 17 or bar == 0:
            continue
        t = clock(0.57 if k == 0 else 0.24)
        x = freq(bass + (12 if k == 1.75 else 0)) * t
        put(
            a + k,
            0.29
            * (tone(x) + 0.28 * tone(x * 2) + 0.1 * tone(x * 3))
            * np.minimum(t * 60, 1)
            * np.minimum((t[-1] - t) * 14, 1),
        )
for i in range(35):
    a = i / 2
    if i in (1, 2, 3, 11, 19, 27, 32, 33):
        continue
    t = clock(0.44)
    put(
        a,
        0.74
        * tone(49 * t + 3.8 * (1 - np.exp(-41 * t)))
        * np.exp(-11 * t)
        * np.minimum(t * 1800, 1),
    )
    if i % 2:
        put(
            a,
            0.28
            * noise(t, [1050, 9500])
            * sum(np.where(t > s, np.exp(-(t - s) * 26), 0) for s in [0, 0.009, 0.021])
            + 0.13 * tone(195 * t) * np.exp(-30 * t),
        )
    if i >= 4 and i < 32:
        for k in [0.25, 0.375]:
            put(
                a + k,
                noise(t, [7300, 15500])
                * np.exp(-t * (34 if k == 0.25 else 95))
                * (0.16 if k == 0.25 else 0.057),
                k - 0.6,
            )
for a in [2, 4, 6, 10, 14, 17]:
    t = clock(1.2)
    put(a - 0.6, noise(t, [600, 4900]) * 0.13 * np.exp(-abs(t - 0.6) * 8))
for j, n in enumerate([57, 64, 71, 73, 76]):
    pluck(17 + j * 0.095, n, 0.15, (j - 2) * 0.24, 0.55)
t = clock(2.8)
put(17, 0.3 * tone(freq(33) * t) * np.exp(-2 * t))
mix = np.tanh(mix * 1.32)
mix[-24000:] *= np.linspace(1, 0, 24000)[:, None]
write("promo/.cache/score.wav", sr, (mix * 31500).astype("int16"))
