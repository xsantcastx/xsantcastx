"""Pack the Warfare effects atlases from CC0 sources. See README.md."""
import glob
import sys

import numpy as np
from PIL import Image

SRC = sys.argv[1]
OUT = sys.argv[2] if len(sys.argv) > 2 else 'src/assets/warfare/fx'
# Right half of particles.webp, row by row. Same order as Cell in client/fx/particles.ts.
SPRITES = ['smoke_04', 'smoke_08', 'smoke_05', 'smoke_01', 'muzzle_01', 'muzzle_03', 'muzzle_04', 'scorch_01',
           'circle_05', 'trace_06', 'dirt_01', 'dirt_02', 'circle_04', 'flame_02', 'fire_01', 'spark_02']


def kenney(name):
    im = Image.open(glob.glob(f'{SRC}/kenney/**/{name}.png', recursive=True)[0]).convert('RGBA').resize((256, 256), Image.LANCZOS)
    a = np.asarray(im).astype(np.float32)
    lum = a[..., :3].max(-1) * a[..., 3] / 255
    # Fade the last pixels out, so mipmaps never bleed into the next cell.
    e = np.minimum(np.arange(256), 255 - np.arange(256)).clip(0, 8) / 8
    lum *= e[:, None] * e[None, :]
    return np.dstack([np.full((256, 256, 3), 255.0), lum]).astype(np.uint8)


def film():
    """The first 62 of its 90 frames of 100 px (the rest are all but empty), quick at the end, where it is only smoke."""
    src = Image.open(glob.glob(f'{SRC}/explosions/**/test6.png', recursive=True)[0]).convert('RGBA')
    out = Image.new('RGBA', (1024, 1024))
    for i in range(64):
        k = round(1 + 60 * (i / 63) ** 1.1)
        x, y = (k % 10) * 100, (k // 10) * 100
        a = np.asarray(src.crop((x, y, x + 100, y + 100)).resize((128, 128), Image.BICUBIC)).astype(np.float32).copy()
        e = np.minimum(np.arange(128), 127 - np.arange(128)).clip(0, 14) / 14
        a[..., 3] *= e[:, None] * e[None, :]
        out.paste(Image.fromarray(a.astype(np.uint8)), ((i % 8) * 128, (i // 8) * 128))
    return out


N = 256
R = np.random.default_rng(11)
YY, XX = np.mgrid[0:N, 0:N].astype(np.float32)
U, V = (XX - N / 2) / (N / 2), (YY - N / 2) / (N / 2)


def noise(cells, octaves=4):
    out, amp = np.zeros((N, N), np.float32), 1.0
    for o in range(octaves):
        g = R.random((cells * 2 ** o + 1,) * 2).astype(np.float32)
        out += amp * (np.asarray(Image.fromarray(g).resize((N, N), Image.BICUBIC)) - 0.5)
        amp *= 0.5
    return out


def blur(h, r):
    k = np.exp(-0.5 * (np.arange(-int(3 * r) - 1, int(3 * r) + 2) / r) ** 2).astype(np.float32)
    k /= k.sum()
    for ax in (0, 1):
        h = np.apply_along_axis(np.convolve, ax, h, k, 'same')
    return h


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def drop(h, x, y, along, across, ang, tail=0.0):
    """One bead of blood at (x, y), stretched along `ang`; `tail` thins it toward where it came from."""
    c, s = np.cos(ang), np.sin(ang)
    p, q = (U - x) * c + (V - y) * s, -(U - x) * s + (V - y) * c
    w = across * np.where(p < 0, np.clip(1 + p / along * tail, 0.12, 1), 1)
    d = 1 - np.sqrt((p / along) ** 2 + (q / w) ** 2)
    np.maximum(h, np.clip(d * 2.2, 0, 1) * min(1.0, across * 26), out=h)


def pool(size, beads):
    wob = noise(3, 5)
    r = np.hypot(U, V * 1.08) + wob * 0.42
    h = smooth(size, size - 0.16, r)
    for _ in range(beads):
        a, d = R.random() * 6.283, size + R.random() ** 1.6 * (0.86 - size)
        s = 0.012 + R.random() ** 2.5 * 0.05
        drop(h, np.cos(a) * d, np.sin(a) * d, s * (1 + R.random() * 1.2), s, a, 0.5)
    return h


def spray(n, spread, reach):
    h = np.zeros((N, N), np.float32)
    for _ in range(n):
        t = R.random() ** 1.2
        a = R.normal() * spread * (1 - t * 0.45)
        d = 0.08 + t * reach
        s = 0.006 + (1 - t) * 0.03 * R.random() + R.random() ** 7 * 0.045
        drop(h, -0.88 + np.cos(a) * d, np.sin(a) * d, s * (1.5 + 4.5 * t * R.random()), s, a, 0.85)
    return h


def drag():
    lane = np.abs(V + noise(2, 2) * 0.2)
    streak = np.asarray(Image.fromarray(R.random((N, 5)).astype(np.float32)).resize((N, N), Image.BICUBIC))
    return smooth(0.34, 0.12, lane) * smooth(0.95, 0.55, np.abs(U)) * smooth(0.25, 0.75, streak + noise(8, 2) * 0.4 + 0.15)


def blood(h):
    """Thickness -> colour: a thin film is rusty red, deep blood almost black, a darker dried rim."""
    body = blur(h, 2.2)
    a = smooth(0.06, 0.3, h)
    rim = np.clip(a - smooth(0.3, 0.75, body), 0, 1)
    deep = smooth(0.35, 1.0, body) * (0.75 + noise(6, 3) * 0.5)
    thin, thick = np.array([104, 9, 6], np.float32), np.array([34, 2, 3], np.float32)
    rgb = thin + (thick - thin) * np.clip(deep * 0.85 + rim * 0.35, 0, 1)[..., None]
    return rgb, a * (0.78 + 0.2 * deep), body + noise(20, 2) * 0.05 * a


def burnt(kind):
    r = np.hypot(U, V)
    ang = np.arctan2(V, U)
    rays = np.interp(ang, np.linspace(-np.pi, np.pi, 97), np.append(w := R.random(96), w[0]))
    k = r + noise(5, 4) * 0.35 - rays * 0.22
    a = smooth(0.78, 0.1, k)
    rgb = np.array([13, 11, 10], np.float32) + (np.clip(noise(24, 3), 0, 1) * 70 * smooth(0.5, 0.1, r))[..., None] * np.array([1, 0.95, 0.88])
    h = np.zeros((N, N), np.float32)
    if kind == 'crater':
        h = smooth(0.12, 0.3, r) * smooth(0.55, 0.32, r) * (0.7 + noise(12, 3))
        rgb += (h * 26)[..., None]
    return rgb, a * 0.92, h


def normals(h, k):
    gy, gx = np.gradient(blur(h, 1.0))
    n = np.dstack([-gx * k, gy * k, np.ones_like(h)])
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    return (n * 127.5 + 127.5).astype(np.uint8)


atlas = Image.new('RGBA', (2048, 1024))
atlas.paste(film(), (0, 0))
for i, name in enumerate(SPRITES):
    atlas.paste(Image.fromarray(kenney(name)), (1024 + (i % 4) * 256, (i // 4) * 256))
atlas.save(f'{OUT}/particles.webp', quality=82, alpha_quality=85, method=6, exact=True)

cells = [blood(pool(0.5, 46)), blood(pool(0.4, 80)), blood(spray(150, 0.24, 1.7)), blood(spray(90, 0.12, 1.75)),
         blood(np.maximum(pool(0.26, 150), 0)), blood(drag()), burnt('scorch'), burnt('crater')]
col, nor = Image.new('RGBA', (N * 4, N * 2)), Image.new('RGB', (N * 4, N * 2), (128, 128, 255))
edge = np.minimum(np.arange(N), N - 1 - np.arange(N)).clip(0, 6) / 6
for i, (rgb, a, h) in enumerate(cells):
    a = a * edge[:, None] * edge[None, :]
    at = ((i % 4) * N, (i // 4) * N)
    col.paste(Image.fromarray(np.dstack([np.clip(rgb, 0, 255), np.clip(a, 0, 1) * 255]).astype(np.uint8)), at)
    nor.paste(Image.fromarray(normals(h, 9 if i < 6 else 5)), at)
col.save(f'{OUT}/gore.webp', quality=88, method=6, exact=True)
nor.save(f'{OUT}/gore_n.webp', quality=88, method=6)
