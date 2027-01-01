"""figures.py: the two carvings beside the orbs, from render_model.py cut-outs of CC0 Poly Haven scans.

    python figures.py <queen render .png> <bull render .png>      (pip: numpy pillow)

Drains the colour, lights them like the stone bar, and crops them: src/assets/realms/ui/figure-life.webp, figure-mana.webp.
"""
import os, sys
import numpy as np
from PIL import Image
OUT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../../src/assets/realms/ui'))


def grade(path, name, gain, gamma, foot, flip):
    a = np.asarray(Image.open(path).convert('RGBA'), float) / 255
    lum = a[..., :3] @ np.array([.3, .59, .11])
    lo, hi = np.percentile(lum[a[..., 3] > .9], [1, 99.5])
    v = np.clip((lum - lo) / (hi - lo), 0, 1) ** gamma * gain + .03
    im = Image.fromarray((np.clip(np.dstack([v, v * .985, v * .955, a[..., 3]]), 0, 1) * 255).astype('uint8'), 'RGBA')
    x0, y0, x1, y1 = im.getbbox(); im = im.crop((x0, y0, x1, int(y0 + (y1 - y0) * foot)))
    if flip: im = im.transpose(Image.FLIP_LEFT_RIGHT)
    im.thumbnail((420, 420), Image.LANCZOS); im.save(f'{OUT}/{name}.webp', quality=88, method=6); print(name, im.size)


grade(sys.argv[1], 'figure-life', .85, .85, 1, True)
grade(sys.argv[2], 'figure-mana', 1.05, .40, .93, False)
