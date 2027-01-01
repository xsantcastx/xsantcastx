"""
sounds.py: the town's sounds as WAV, for Unreal.

  python sounds.py <clone>/src/assets/warfare/sounds <data folder>/ue/sounds        (needs ffmpeg and numpy)

CARRIED are the browser game's own files, each ours or cut from a CC0 recording: scripts/warfare-sound/README.md and
recordings.mjs say whose. MADE are reckoned here, no recording in them: a brook, steel on steel, a step on planks.
Loops are closed by laying their end over their beginning. How loud each one plays is in the game (RealmsSound.cpp).
"""
import glob
import os
import subprocess
import sys
import wave

import numpy as np

RATE = 44100
CARRIED = ['step', 'splash', 'swipe', 'hit_flesh', 'hit_armour', 'hurt', 'dying', 'death', 'groan', 'zombie_die', 'crow', 'fire', 'bed_night', 'bed_haven']
LOOPS = {'fire': .8, 'bed_night': .6, 'bed_haven': .6}


def read(path):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-ac', '1', '-ar', str(RATE), '-f', 'f32le', '-'], check=True, capture_output=True).stdout
    return np.frombuffer(raw, np.float32).astype(float)


def write(name, x):
    x = x / max(np.abs(x).max(), 1e-9) * .89
    with wave.open(f'{OUT}/{name}.wav', 'wb') as w:
        w.setnchannels(1), w.setsampwidth(2), w.setframerate(RATE)
        w.writeframes((x * 32767).astype('<i2').tobytes())
    print('REALMS sound', name, f'{len(x) / RATE:.2f} s', f'mean {20 * np.log10(np.sqrt((x ** 2).mean())):.1f} dB')


def closed(x, lap):
    """A loop: the last `lap` seconds fade out over the first ones fading in, at equal power."""
    n = int(lap * RATE)
    t = np.linspace(0, np.pi / 2, n)
    y = x[:-n].copy()
    y[:n] = y[:n] * np.sin(t) + x[-n:] * np.cos(t)
    return y


def band(x, low, high):
    f = np.fft.rfftfreq(len(x), 1 / RATE)
    return np.fft.irfft(np.fft.rfft(x) / np.sqrt((1 + (low / np.maximum(f, 1)) ** 4) * (1 + (f / high) ** 4)), len(x))


def brook(r, secs=14):
    """Water is heard by its bubbles: each rings at a pitch set by its size, rising as it nears the surface."""
    n = int(secs * RATE)
    x = band(r.normal(0, 1, n), 250, 900) * .5
    x /= np.sqrt((x ** 2).mean())
    x *= .16
    for _ in range(int(secs * 150)):
        f, at = np.exp(r.uniform(np.log(380), np.log(2600))), r.integers(0, n)
        t = np.arange(int(min(.12, 30 / f) * RATE)) / RATE
        ring = np.sin(2 * np.pi * f * (t + r.uniform(0, 3) * t ** 2)) * np.exp(-t * f * .11) * np.minimum(t * 900, 1)
        k = np.arange(at, at + len(t)) % n
        x[k] += ring * r.uniform(.02, .3) * (700 / f) ** .5
    return closed(x, 1)


def steel(r):
    """Two blades: a hard tick, then a bar's uneven overtones, the high ones gone first."""
    t = np.arange(int(.9 * RATE)) / RATE
    x = band(r.normal(0, 1, len(t)), 2200, 9000) * np.exp(-t * 130) * 2.2
    for base in r.uniform(620, 980, 2):
        for k, over in enumerate((1, 2.76, 5.4, 8.93, 13.3)):
            f = base * over * r.uniform(.985, 1.015)
            if f < 15000:
                x += np.sin(2 * np.pi * f * t + r.uniform(0, 6)) * np.exp(-t * (7 + 5 * k)) * (.28, .5, .42, .25, .12)[k]
    return x * np.minimum(t * 3000, 1)


def planks(x, r):
    """The same foot on a bridge: duller and lower, with the hollow knock of a board."""
    at = np.arange(0, len(x) - 1, .8)
    x = np.interp(at, np.arange(len(x)), x)
    x = np.concatenate([x, np.zeros(int(.12 * RATE))])
    t = np.maximum(np.arange(len(x)) / RATE - np.abs(x).argmax() / RATE + .004, 0)
    knock = sum(np.sin(2 * np.pi * f * r.uniform(.94, 1.06) * t) * np.exp(-t * d) * g for f, d, g in ((118, 26, 1), (231, 34, .6), (412, 55, .3)))
    return band(x, 60, 1500) / np.abs(x).max() + knock * .55


if __name__ == '__main__':
    SRC, OUT = (os.path.abspath(os.path.expanduser(a)) for a in sys.argv[1:3])
    os.makedirs(OUT, exist_ok=True)
    for name in CARRIED:
        for i, f in enumerate(sorted(glob.glob(f'{SRC}/{name}-*.mp3'))):
            x = read(f)
            write(f'{name}_{i}', closed(x, LOOPS[name]) if name in LOOPS else x)
            if name == 'step':
                write(f'step_wood_{i}', planks(x, np.random.default_rng(20 + i)))
    write('brook_0', brook(np.random.default_rng(1)))
    for i in range(3):
        write(f'steel_{i}', steel(np.random.default_rng(40 + i)))
