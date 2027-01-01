"""portraits.py: the Keeper's painted bust for the plate at the top left, one per class.

    python portraits.py      (pip: numpy scipy pillow)

Takes the game's own painting (src/assets/game/characters/portraits), clears the checkerboard it was saved on, crops to the
hood and turns its violet to the class's colour: src/assets/realms/portraits/<vocation>.webp.
"""
import os, sys
import numpy as np
from PIL import Image
from scipy import ndimage as nd
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../..'))
OUT = f'{ROOT}/src/assets/realms/portraits'; os.makedirs(OUT, exist_ok=True)
SIZE = int(os.environ.get('SIZE', 160))
HUES = dict(l.split() for l in sys.argv[1:] and [a.replace('=', ' ') for a in sys.argv[1:]] or ['warlock 272'])
im = Image.open(f'{ROOT}/src/assets/game/characters/portraits/01-neutral-keeper-portrait-1024.webp').convert('RGB')
a = np.asarray(im, float) / 255
v, m = a.max(-1), a.min(-1); pale = (v > .9) & (v - m < .05)
lab, n = nd.label(pale); border = np.unique(np.r_[lab[0], lab[-1], lab[:, 0], lab[:, -1]])
sizes = nd.sum(pale, lab, range(n + 1)); bg = np.isin(lab, [i for i in range(1, n + 1) if i in border or sizes[i] > 400])
fg = nd.gaussian_filter((~nd.binary_dilation(bg, iterations=2)).astype(float), 1)
sat = np.where(v > 0, (v - m) / np.maximum(v, 1e-4), 0)
hue = np.zeros_like(v); d = np.maximum(v - m, 1e-4); r, g, b = a[..., 0], a[..., 1], a[..., 2]
hue = np.where(v == r, ((g - b) / d) % 6, np.where(v == g, (b - r) / d + 2, (r - g) / d + 4)) * 60
violet = ((hue > 225) & (hue < 330)) * np.clip(sat * 3, 0, 1)
for name, h in HUES.items():
    k = (np.array([5, 3, 1]) + float(h) / 60) % 6; pure = 1 - np.clip(np.minimum(k, 4 - k), 0, 1)
    tint = v[..., None] * (1 - sat[..., None] * (1 - pure))
    c = a * (1 - violet[..., None]) + tint * violet[..., None]
    yy, xx = np.mgrid[0:1, 0:1]
    ground = np.array([.07, .065, .06]) + .12 * np.exp(-((np.mgrid[0:1024, 0:1024][0] - 330) ** 2 + (np.mgrid[0:1024, 0:1024][1] - 512) ** 2) / 2 / 260 ** 2)[..., None] * pure
    c = np.clip(c * 1.35, 0, 1) * fg[..., None] + ground * (1 - fg[..., None])
    Image.fromarray((c * 255).astype('uint8')).crop((262, 30, 762, 530)).resize((SIZE, SIZE), Image.LANCZOS).save(f'{OUT}/{name}.webp', quality=88, method=6)
print(list(HUES))
