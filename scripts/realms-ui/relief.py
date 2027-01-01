"""relief.py: Eclipse Realms' carved stone and iron UI pieces, lit like one set.

Every piece is a height field (shapes drawn in code, inflated into rounded relief) over scanned CC0
stone, shaded once with the same top-left light, so the frame, the slots and the buttons match.

    python relief.py <texture dir> <out dir>      (pip: numpy scipy pillow)

Texture dir: Poly Haven "rock_wall_02" (CC0), `rock_wall_02_Diffuse.jpg` and `_Displacement.jpg` at 1k.
Everything is drawn at 2 px per CSS px. 9-slice sizes are in src/styles/realms-ui.css.
"""
import functools, sys
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as nd

TEX, OUT = sys.argv[1], sys.argv[2]
SS = 2  # supersample


@functools.lru_cache(8)
def tex(name, size):
    im = Image.open(f'{TEX}/{name}.jpg').convert('L')
    im = im.resize((1024, 1024), Image.LANCZOS)
    a = np.asarray(im, float) / 255
    a = a - nd.gaussian_filter(a, 40, mode='wrap')
    a = a / (a.std() * 2.5)
    h, w = size
    return np.tile(a, (h // 1024 + 1, w // 1024 + 1))[:h, :w]


def mask(w, h, draw):
    """A shape mask at supersample. `draw(d, k)` draws white shapes, k = px scale."""
    im = Image.new('L', (w * SS, h * SS), 0)
    draw(ImageDraw.Draw(im), SS)
    return np.asarray(im) > 127


def bevel(m, width, height):
    """A flat-topped slab with a rounded edge."""
    d = nd.distance_transform_edt(m) / SS
    t = np.clip(d / width, 0, 1)
    return height * np.sqrt(1 - (1 - t) ** 2)


def tube(m, height, r):
    return bevel(m, r, height)


def shade(h, alpha, base, grit=1.0, metal=0.0, tint=(1, 1, 1), amb=.30, crop=None):
    """Height (px) -> lit RGBA at 1x supersample removed."""
    H, W = h.shape
    g = tex('rock_wall_02_Displacement', (H, W)) * grit
    c = tex('rock_wall_02_Diffuse', (H, W))
    hh = h * SS + g * .9 * SS
    gy, gx = np.gradient(nd.gaussian_filter(hh, .7))
    nz = 1 / np.sqrt(gx ** 2 + gy ** 2 + 1)
    nx, ny = -gx * nz, -gy * nz
    def light(x, y, z):
        v = np.array([x, y, z], float); v /= np.linalg.norm(v)
        return np.clip(nx * v[0] + ny * v[1] + nz * v[2], 0, 1), v
    key, kv = light(-.55, -.75, .62)
    rim, _ = light(.7, .6, .35)
    hv = kv + np.array([0, 0, 1]); hv /= np.linalg.norm(hv)
    spec = np.clip(nx * hv[0] + ny * hv[1] + nz * hv[2], 0, 1) ** (26 if metal else 14)
    # Cavity: lower than the neighbourhood is dark and grimy.
    cav = sum(np.clip(nd.gaussian_filter(h * SS, s) - h * SS, 0, None) / s for s in (3, 8, 18))
    ao = np.exp(-cav * 1.1)
    worn = np.clip(h * SS - nd.gaussian_filter(h * SS, 5), 0, 3) / 3
    alb = np.asarray(base, float)[None, None] * np.asarray(tint)[None, None]
    alb = alb * (1 + c[..., None] * .28 * grit) * (1 + worn[..., None] * .55)
    lum = amb * ao + key * 1.05 * (.35 + .65 * ao)
    col = alb * lum[..., None] + alb * rim[..., None] * np.array([.10, .13, .18]) + (spec * (.10 + .5 * metal) * ao)[..., None] * np.array([1, .96, .88]) * (base if metal else 1)
    col = np.clip(col, 0, 1)
    out = np.dstack([col, alpha.astype(float)])
    H2, W2 = H // SS, W // SS
    pre = out.copy(); pre[..., :3] *= out[..., 3:]
    small = pre.reshape(H2, SS, W2, SS, 4).mean((1, 3))
    a = np.clip(small[..., 3:], 1e-4, 1)
    small[..., :3] /= a
    return small


def save(name, a, q=92):
    im = Image.fromarray((np.clip(a, 0, 1) * 255).round().astype('uint8'), 'RGBA')
    im.save(f'{OUT}/{name}.webp', quality=q, method=6, alpha_quality=95)
    print(name, im.size)
    return im


STONE = (.34, .335, .325)
DARK = (.17, .168, .165)
BRONZE = (.50, .36, .20)


def drop_shadow(a, pad_dark):
    return a


# --- 1. The window frame: a 9-slice, band 60 px (30 css), corners 112 px (56 css) with an inner fleuron.
def window_frame():
    S, B, E = 112, 60, 160
    N = 2 * S + E
    full = mask(N, N, lambda d, k: d.rectangle([0, 0, N * k, N * k], fill=255))
    hole = mask(N, N, lambda d, k: d.rectangle([B * k, B * k, (N - B) * k - 1, (N - B) * k - 1], fill=255))
    band = full & ~hole
    h = bevel(band, 7, 9.0)
    # A sunk channel in the band, and a thin inner fillet.
    def chan(d, k):
        d.rectangle([13 * k, 13 * k, (N - 13) * k, (N - 13) * k], fill=255)
        d.rectangle([45 * k, 45 * k, (N - 45) * k, (N - 45) * k], fill=0)
    ch = mask(N, N, chan)
    h = np.where(ch, h - 5.5 + bevel(~ch, 3, 0), h)
    # The interlace in the channel: two ribbons crossing, with lozenges between, period 40.
    def weave(d, k):
        mid, amp, per, w = 29, 8.5, 40, 4.2
        for side in range(4):
            for ph in (0, np.pi):
                pts = []
                for s in np.arange(S - 40, S + E + 41, 1.0):
                    off = np.sin((s - S) / per * 2 * np.pi + ph) * amp
                    p = {0: (s, mid + off), 1: (s, N - mid + off), 2: (mid + off, s), 3: (N - mid + off, s)}[side]
                    pts.append((p[0] * k, p[1] * k))
                d.line(pts, fill=255, width=int(w * k), joint='curve')
            for s in np.arange(S - 30, S + E + 31, per / 2):
                x, y = {0: (s, mid), 1: (s, N - mid), 2: (mid, s), 3: (N - mid, s)}[side]
                r = 2.8
                d.polygon([(x * k, (y - r) * k), ((x + r) * k, y * k), (x * k, (y + r) * k), ((x - r) * k, y * k)], fill=255)
    wv = mask(N, N, weave)
    h = h + bevel(wv, 2.4, 4.2)
    # Corner blocks: a raised square with a quatrefoil rosette.
    alpha = band.copy()
    for cx, cy, sx, sy in [(31, 31, 1, 1), (N - 31, 31, -1, 1), (31, N - 31, 1, -1), (N - 31, N - 31, -1, -1)]:
        bl = mask(N, N, lambda d, k: d.rectangle([(cx - 27) * k, (cy - 27) * k, (cx + 27) * k, (cy + 27) * k], fill=255))
        h = np.where(bl, 6 + bevel(bl, 5, 7), h)
        inn = mask(N, N, lambda d, k: d.rectangle([(cx - 19) * k, (cy - 19) * k, (cx + 19) * k, (cy + 19) * k], fill=255))
        h = np.where(inn, h - 4.5, h)
        def petals(d, k):
            for a in range(4):
                t = a * np.pi / 2
                px, py = cx + np.cos(t) * 9.5, cy + np.sin(t) * 9.5
                d.ellipse([(px - 7.5) * k, (py - 7.5) * k, (px + 7.5) * k, (py + 7.5) * k], fill=255)
            d.ellipse([(cx - 4) * k, (cy - 4) * k, (cx + 4) * k, (cy + 4) * k], fill=0)
        pt = mask(N, N, petals)
        h = h + bevel(pt, 6, 5.5)
        bt = mask(N, N, lambda d, k: d.ellipse([(cx - 3) * k, (cy - 3) * k, (cx + 3) * k, (cy + 3) * k], fill=255))
        h = h + bevel(bt, 3, 5)
        # The fleuron: three leaves curling into the window from the corner.
        ox, oy = cx + sx * 27, cy + sy * 27
        def fleur(d, k):
            def curl(a0, L, bend, w0):
                a = a0; x, y = 0.0, 0.0; n = 60
                for i in range(n):
                    t = i / n
                    x += np.cos(a) * L / n; y += np.sin(a) * L / n
                    a += bend * (t ** 1.6) * 3.4 / n
                    r = w0 * (1 - t) ** .6 + .7
                    X, Y = ox + sx * x, oy + sy * y
                    d.ellipse([(X - r) * k, (Y - r) * k, (X + r) * k, (Y + r) * k], fill=255)
            curl(np.pi / 4, 34, 0, 3.0)
            curl(.16, 50, 1.25, 2.9); curl(np.pi / 2 - .16, 50, -1.25, 2.9)
            curl(.5, 30, -1.1, 2.3); curl(np.pi / 2 - .5, 30, 1.1, 2.3)
            e = 30 * .707
            X, Y = ox + sx * e, oy + sy * e
            d.polygon([((X + dx) * k, (Y + dy) * k) for dx, dy in [(-6, 0), (0, -6), (6, 0), (0, 6)]], fill=255)
        fl = mask(N, N, fleur) & hole
        h = np.where(fl, bevel(fl, 3, 6), h)
        alpha |= fl
    a = shade(h, alpha, STONE, grit=1.0)
    # A soft inner shadow under the band and the leaves.
    al = nd.zoom(alpha.astype(float), 1 / SS, order=1)[:N, :N]
    sh = nd.shift(nd.gaussian_filter(al, 5), (5, 4)) * .85
    sh = np.clip(sh, 0, 1)
    A = a[..., 3]; outA = A + (1 - A) * sh
    a[..., :3] = a[..., :3] * (A / np.maximum(outA, 1e-4))[..., None]; a[..., 3] = outA
    # Gold pin-line on the band's lips.
    return save('frame', a)


# --- 2. The slate behind the slots (tiles).
def slate():
    N = 512
    a = np.asarray(Image.open(f'{TEX}/rock_wall_02_Displacement.jpg').convert('L').resize((N * SS, N * SS), Image.LANCZOS), float) / 255
    h3 = np.tile(a, (3, 3))
    gy, gx = np.gradient(nd.gaussian_filter(h3, 1.0) * 46)
    nz = 1 / np.sqrt(gx ** 2 + gy ** 2 + 1)
    k = np.clip((gx * .5 + gy * .7) * nz + .75 * nz, 0, 1.6)
    ao = np.exp(-np.clip(nd.gaussian_filter(h3, 16) - h3, 0, None) * 5)
    M = N * SS
    v = (k * ao)[M:2 * M, M:2 * M]
    c = tex('rock_wall_02_Diffuse', (M, M))
    v = v * (1 + c * .18)
    v = v.reshape(N, SS, N, SS).mean((1, 3))
    v = v - nd.gaussian_filter(v, 60, mode='wrap') + v.mean()
    v = np.clip((v - v.mean()) * .25 + .15, 0.03, .5)
    im = Image.fromarray((np.dstack([v, v * .985, v * .965]) * 255).astype('uint8'))
    im.save(f'{OUT}/slate.webp', quality=80, method=6); print('slate', im.size)


# --- 3. A slot: a dark hollow with an iron lip, lit along its bottom edge. 9-slice 24 (12 css).
def well():
    N, B = 128, 9
    full = mask(N, N, lambda d, k: d.rectangle([0, 0, N * k, N * k], fill=255))
    hole = mask(N, N, lambda d, k: d.rectangle([B * k, B * k, (N - B) * k - 1, (N - B) * k - 1], fill=255))
    h = np.where(hole, 0, bevel(full & ~hole, 3.4, 5.5))
    a = shade(h, full, STONE, grit=.45)
    ins = nd.zoom(hole.astype(float), 1 / SS, order=1)
    yy, xx = np.mgrid[0:N, 0:N]
    d = np.minimum.reduce([xx - B, yy - B, N - B - 1 - xx, N - B - 1 - yy]).clip(0)
    g = tex('rock_wall_02_Diffuse', (N, N))
    deep = .035 + .035 * np.clip(d / 26, 0, 1) + g * .006
    top = np.clip((yy - B) / 20, 0, 1)
    deep = deep * (.35 + .65 * top)
    face = np.dstack([deep * 1.04, deep, deep * .95])
    a[..., :3] = a[..., :3] * (1 - ins[..., None]) + face * ins[..., None]
    # A worn bronze thread along the inner lip, brightest at the foot (D2R's slots).
    line = (np.abs(d - 0) < 1) & (ins > .5)
    a[..., :3][line] = np.array(BRONZE) * .42
    foot = (yy >= N - B - 2) & (yy < N - B) & (xx > B) & (xx < N - B)
    a[..., :3][foot] = np.array((.62, .55, .42)) * .8
    return save('well', a)


# --- 4. Tablets: the title and Gold plaque, and the buttons. 9-slice.
def tablet(name, W, H, rim, base, face, metal=0.0, notch=0, facelift=0.0):
    def shape(i):
        def f(d, k):
            n = max(0, notch - i * .4)
            d.polygon([(p * k, q * k) for p, q in [(i + n, i), (W - i - n, i), (W - i, i + n), (W - i, H - i - n), (W - i - n, H - i), (i + n, H - i), (i, H - i - n), (i, i + n)]], fill=255)
        return f
    full, inner = mask(W, H, shape(0)), mask(W, H, shape(rim))
    h = bevel(full, 5, 7)
    h = np.where(inner, 3 + facelift * bevel(inner, 7, 1), h)
    a = shade(h, full, base, grit=.6, metal=metal)
    ins = nd.zoom(inner.astype(float), 1 / SS, order=1)
    yy = np.mgrid[0:H, 0:W][0] / H
    g = tex('rock_wall_02_Diffuse', (H, W))
    f = np.asarray(face, float)[None, None] * (1.18 - .5 * yy + g * .10)[..., None]
    keep = a[..., :3] * .25
    a[..., :3] = a[..., :3] * (1 - ins[..., None]) + (f + keep * f * 2) * ins[..., None]
    return save(name, a)


# --- 5. The bottom bar: an iron and stone shelf with a toothed top edge. 9-slice 40.
def bar():
    W, H = 320, 200
    full = mask(W, H, lambda d, k: d.rectangle([0, 0, W * k, H * k], fill=255))
    inner = mask(W, H, lambda d, k: d.rectangle([16 * k, 22 * k, (W - 16) * k, (H - 10) * k], fill=255))
    h = bevel(full, 6, 9)
    h = np.where(inner, 2, h)
    rail = mask(W, H, lambda d, k: d.rectangle([16 * k, 9 * k, (W - 16) * k, 13 * k], fill=255))
    h = h - bevel(rail, 2, 4)
    a = shade(h, full, STONE, grit=.9)
    ins = nd.zoom(inner.astype(float), 1 / SS, order=1)[..., None]
    a[..., :3] = a[..., :3] * (1 - ins) + a[..., :3] * .32 * ins
    return save('bar', a)


# --- 6. The close box: a bronze square with a carved cross.
def close():
    N = 64
    full = mask(N, N, lambda d, k: d.rectangle([0, 0, N * k, N * k], fill=255))
    inn = mask(N, N, lambda d, k: d.rectangle([9 * k, 9 * k, (N - 9) * k, (N - 9) * k], fill=255))
    h = np.where(inn, 2, bevel(full, 4, 7))
    def cross(d, k):
        for p in ([(18, 18), (46, 46)], [(46, 18), (18, 46)]):
            d.line([(x * k, y * k) for x, y in p], fill=255, width=7 * k)
        for x in (18, 46):
            for y in (18, 46):
                d.ellipse([(x - 4) * k, (y - 4) * k, (x + 4) * k, (y + 4) * k], fill=255)
    cr = mask(N, N, cross)
    h = h + bevel(cr, 3.5, 6)
    return save('close', shade(h, full, (.50, .345, .18), grit=.5, metal=.7))


# --- 7. The orbs' glass and liquid: lit spheres (1x = 2 css).
def orb(name, deep, mid, hot):
    N = 320
    yy, xx = np.mgrid[0:N, 0:N]
    u, v = (xx - N / 2 + .5) / (N / 2), (yy - N / 2 + .5) / (N / 2)
    r = np.hypot(u, v); z = np.sqrt(np.clip(1 - r ** 2, 0, 1))
    g = tex('rock_wall_02_Displacement', (1024, 1024))
    swirl = np.zeros((N, N))
    for s, w in ((1.1, .5), (2.3, .3)):
        sx = (xx * s + 50 * np.sin(yy / 46 * s)) % 1024; sy = (yy * s * .7 + 40 * np.cos(xx / 52 * s)) % 1024
        swirl += w * nd.map_coordinates(nd.gaussian_filter(g, 9, mode='wrap'), [sy, sx], order=1, mode='wrap')
    swirl = swirl / (np.abs(swirl).max() + 1e-6)
    t = np.clip(.16 + .62 * np.clip(1 - np.hypot(u + .1, v - .38) / 1.05, 0, 1) + swirl * .16, 0, 1)
    d, m, h = (np.asarray(c, float) for c in (deep, mid, hot))
    col = np.where(t[..., None] < .5, d + (m - d) * (t * 2)[..., None], m + (h - m) * ((t - .5) * 2)[..., None])
    col = col * (.18 + .82 * z ** .55)[..., None]
    al = np.clip((1 - r) * N / 2, 0, 1)
    return save(name, np.dstack([col, al]))


def glass():
    """Over the liquid: rim darkness, a window glint, a low bounce."""
    N = 320
    yy, xx = np.mgrid[0:N, 0:N]
    u, v = (xx - N / 2 + .5) / (N / 2), (yy - N / 2 + .5) / (N / 2)
    r = np.hypot(u, v); in_ = np.clip((1 - r) * N / 2, 0, 1)
    edge = np.clip((r - .70) / .30, 0, 1) ** 2 * .8
    def blob(cx, cy, sx, sy, rot=0.0):
        c, s = np.cos(rot), np.sin(rot)
        a, b = (u - cx) * c + (v - cy) * s, -(u - cx) * s + (v - cy) * c
        return np.exp(-((a / sx) ** 2 + (b / sy) ** 2))
    hi = .85 * blob(-.30, -.47, .085, .055, -.5) + .30 * blob(-.34, -.50, .30, .15, -.6) + .13 * blob(.1, .80, .5, .10)
    hi = np.clip(hi, 0, 1)
    a = np.clip(edge + hi, 0, 1) * in_
    w = (hi / np.maximum(edge + hi, 1e-4))[..., None]
    save('glass', np.dstack([np.ones((N, N, 3)) * w * np.array([1, .97, .92]), a]))


def ring():
    """The iron cradle round an orb: 400 px, the glass sits in the middle 320."""
    N, R = 400, 164
    c = N / 2
    full = mask(N, N, lambda d, k: d.ellipse([(c - 192) * k, (c - 192) * k, (c + 192) * k, (c + 192) * k], fill=255))
    hole = mask(N, N, lambda d, k: d.ellipse([(c - 158) * k, (c - 158) * k, (c + 158) * k, (c + 158) * k], fill=255))
    band = full & ~hole
    h = bevel(band, 9, 10)
    def groove(d, k):
        d.ellipse([(c - 184) * k, (c - 184) * k, (c + 184) * k, (c + 184) * k], fill=255)
        d.ellipse([(c - 168) * k, (c - 168) * k, (c + 168) * k, (c + 168) * k], fill=0)
    h = np.where(mask(N, N, groove), h - 4, h)
    def studs(d, k):
        for i in range(32):
            t = i * np.pi / 16
            x, y = c + np.cos(t) * 176, c + np.sin(t) * 176
            r = 6.4 if i % 4 == 0 else 3.6
            d.ellipse([(x - r) * k, (y - r) * k, (x + r) * k, (y + r) * k], fill=255)
    h = h + bevel(mask(N, N, studs), 4, 6)
    save('ring', shade(h, band, STONE, grit=.8, metal=.15))


if __name__ == '__main__':
    window_frame(); slate(); well()
    tablet('plaque', 160, 80, 12, STONE, (.085, .083, .08), notch=6)
    tablet('button', 128, 80, 9, (.30, .29, .275), (.17, .155, .14), notch=4, facelift=1)
    tablet('button-on', 128, 80, 9, (.56, .42, .24), (.30, .075, .05), metal=.5, notch=4, facelift=1)
    bar(); close(); glass(); ring()
    orb('orb-life', (.10, .0, .0), (.62, .02, .015), (1.0, .22, .10))
    orb('orb-mana', (.0, .01, .12), (.05, .09, .66), (.28, .46, 1.0))
