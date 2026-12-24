"""The Werewolf a player turns into (src/app/warfare/sim/forms.ts, `wolf`): sculpted, painted, rigged and moved by code.

    python scripts/warfare-forge/form_wolf.py [--draft] [--keep=<folder>]

Writes src/assets/warfare/models/characters/form_wolf.glb and form_wolf_lod1.glb, packed as forge.py packs the others.
Nothing in it is downloaded. The CC0 "werewolf" on opengameart.org was tried first; it is a 900-triangle toy in a
T-pose with a boxy head, and nothing of it is used here.

How it is made:
  shape   a distance field (round cones and ellipsoids, blended), meshed here and decimated to the game mesh
  fur     random specks smeared along the way the hair lies (line integral convolution over the fine mesh), as height and
          colour; baked onto the game mesh. Mane, ruff, elbows and tail are real tufts, for the outline from above
  rig     the Forge's bone names plus jaw, fingers and tail; skin weights from the same distance field
  clips   idle walk run attack attack2 special hit die, 30 a second: poses are numbers, legs and arms are solved to reach them

Blender space: metres, z up, it faces -y (glTF +z), its left is +x. `--draft` skips the bake and packing.
"""
import json
import math
import os
import struct
import subprocess
import sys

import bpy
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
OUT = os.path.normpath(os.path.join(HERE, '..', '..', 'src', 'assets', 'warfare', 'models', 'characters'))
NAME = 'form_wolf'
FPS = 30
SIZE = 1.1            # sculpted a head shorter than it stands: 2.1 m to the top of the mane in its hunch
V = lambda *a: np.array(a, np.float64)

# ── Joints (rest pose: standing hunched, arms half out so armpits and fingers get clean weights) ───────────────────────
J = {
    'hips': V(0, .06, 1.02), 'spine': V(0, .05, 1.20), 'chest': V(0, .01, 1.42), 'neck': V(0, -.15, 1.72), 'head': V(0, -.34, 1.83),
    'head_end': V(0, -.72, 1.80), 'jaw': V(0, -.42, 1.775), 'jaw_end': V(0, -.67, 1.70),
    'shoulder': V(.10, -.06, 1.66), 'upper_arm': V(.31, -.05, 1.64), 'forearm': V(.60, .02, 1.32), 'hand': V(.87, -.07, .97),
    'finger': V(.955, -.10, .855), 'fingertip': V(1.01, -.125, .775), 'finger_end': V(1.055, -.15, .70),
    'thumb': V(.89, -.115, .93), 'thumb_end': V(.90, -.225, .83),
    'thigh': V(.15, .05, 1.00), 'shin': V(.215, -.15, .60), 'foot': V(.225, .16, .27), 'toe': V(.235, -.02, .055), 'toe_end': V(.245, -.20, .035),
    'tail1': V(0, .17, 1.07), 'tail2': V(0, .38, .97), 'tail3': V(0, .56, .80), 'tail_end': V(0, .70, .58),
}
CENTRE = [('hips', 'spine', 'root'), ('spine', 'chest', 'hips'), ('chest', 'neck', 'spine'), ('neck', 'head', 'chest'), ('head', 'head_end', 'neck'),
          ('jaw', 'jaw_end', 'head'), ('tail1', 'tail2', 'hips'), ('tail2', 'tail3', 'tail1'), ('tail3', 'tail_end', 'tail2')]
SIDED = [('shoulder', 'upper_arm', 'chest'), ('upper_arm', 'forearm', 'shoulder'), ('forearm', 'hand', 'upper_arm'), ('hand', 'finger', 'forearm'),
         ('finger', 'fingertip', 'hand'), ('fingertip', 'finger_end', 'finger'), ('thumb', 'thumb_end', 'hand'),
         ('thigh', 'shin', 'hips'), ('shin', 'foot', 'thigh'), ('foot', 'toe', 'shin'), ('toe', 'toe_end', 'foot')]
MIRROR = V(-1, 1, 1)
BONES = [(b, J[b], J[e], p) for b, e, p in CENTRE]
for s, m in (('.L', V(1, 1, 1)), ('.R', MIRROR)):
    BONES += [(b + s, J[b] * m, J[e] * m, p if p in ('chest', 'hips') else p + s) for b, e, p in SIDED]
HEAD0 = {b: h for b, h, _, _ in BONES} | {'root': V(0, 0, 0)}
PARENT = {b: p for b, _, _, p in BONES}

# The hand: three thick fingers and a thumb, side by side across the palm. Palm faces the thigh.
FDIR = J['finger'] - J['hand']; FDIR /= np.linalg.norm(FDIR)
ACROSS = V(0, -1, 0) - FDIR * np.dot(V(0, -1, 0), FDIR); ACROSS /= np.linalg.norm(ACROSS)
PALM = np.cross(FDIR, ACROSS)
if PALM[0] > 0: PALM = -PALM
FINGERS = [(-.056, .95, .012), (0, 1.1, 0), (.056, 1.0, -.008)]     # how far across the palm, length, and the fan at the tip


def finger(k):
    a, n, fan = FINGERS[k]
    side = ACROSS * a
    tip = J['fingertip'] + side * 1.35 - ACROSS * fan
    return J['finger'] + side, tip, tip + (J['finger_end'] - J['fingertip']) * n


TOES = [-.058, 0, .058]


# ── The distance field ─────────────────────────────────────────────────────────────────────────────────────────────────
def cone(p, a, b, r1, r2):
    """Distance to a round cone (Inigo Quilez, "round cone - distance to segment")."""
    ba = b - a; l2 = float(ba @ ba); rr = r1 - r2; a2 = l2 - rr * rr; il2 = 1 / l2
    pa = p - a.astype(p.dtype); y = pa @ ba.astype(p.dtype); z = y - l2
    x2 = ((pa * l2 - y[..., None] * ba.astype(p.dtype)) ** 2).sum(-1); y2 = y * y * l2; z2 = z * z * l2
    k = math.copysign(1, rr) * rr * rr * x2
    d = (np.sqrt(np.maximum(x2 * a2 * il2, 0)) + y * rr) * il2 - r1
    d = np.where(np.sign(y) * a2 * y2 < k, np.sqrt(x2 + y2) * il2 - r1, d)
    return np.where(np.sign(z) * a2 * z2 > k, np.sqrt(x2 + z2) * il2 - r2, d).astype(p.dtype)


def egg(p, c, r, tilt=0.):
    """Distance (near enough) to an ellipsoid leaning forward by `tilt` degrees."""
    t = math.radians(tilt); q = p - c.astype(p.dtype)
    if t:
        y, z = q[..., 1], q[..., 2]
        q = np.stack([q[..., 0], y * math.cos(t) + z * math.sin(t), z * math.cos(t) - y * math.sin(t)], -1)
    r = np.asarray(r, p.dtype)
    k0 = np.sqrt(((q / r) ** 2).sum(-1)); k1 = np.sqrt(((q / (r * r)) ** 2).sum(-1))
    return k0 * (k0 - 1) / np.maximum(k1, 1e-6)


LEAF = V(.45, -.89, .10)                        # which way an ear is thin
DOWN = V(0, .1, -1); BACK = V(0, .75, -.65)
# bone, side ('' in the middle), shape, blend width, the way its fur lies
def parts():
    P = []
    def c(bone, a, b, r1, r2, k=.05, flow=None, side='s'): P.append((bone, side, lambda p: cone(p, a, b, r1, r2), k, flow if flow is not None else b - a))
    def e(bone, o, r, tilt=0, k=.06, flow=DOWN, side=''): P.append((bone, side, lambda p: egg(p, o, r, tilt), k, flow))
    # Trunk: a barrel of a chest over a lean waist, with a hump of shoulder behind a low neck.
    e('hips', V(0, .07, 1.03), (.185, .15, .15)); e('spine', V(0, .04, 1.20), (.20, .155, .18))
    e('chest', V(0, -.03, 1.47), (.30, .225, .25), 15, .08); e('chest', V(0, .06, 1.66), (.31, .20, .175), 35, .08, BACK)
    e('chest', V(.13, -.19, 1.50), (.135, .085, .115), 10, .04, V(.3, 0, -1), 's')
    e('chest', V(.20, .09, 1.45), (.12, .12, .22), 10, .06, DOWN, 's')
    e('spine', V(.07, -.10, 1.24), (.07, .05, .15), 0, .05, DOWN, 's')
    c('neck', V(0, -.08, 1.71), V(0, -.33, 1.83), .165, .125, .07, V(0, .6, -.6), '')
    # Head: flat skull, heavy brow, a long square muzzle with the mouth open.
    e('head', V(0, -.37, 1.865), (.112, .135, .098), 0, .05, V(0, .9, -.3))
    c('head', V(0, -.44, 1.850), V(0, -.675, 1.812), .066, .045, .04, V(0, .9, .2), '')
    c('head', V(.026, -.52, 1.812), V(.024, -.672, 1.793), .036, .031, .025, V(0, .9, .1))           # the lips
    c('head', V(.035, -.468, 1.928), V(.090, -.43, 1.905), .027, .025, .02, V(0, .9, .2))            # brows
    e('head', V(.085, -.40, 1.825), (.05, .085, .06), 0, .04, V(.3, .8, -.5), 's')                   # cheeks
    e('head', V(0, -.695, 1.845), (.028, .024, .02), 0, .012, V(0, .9, .2))                          # nose
    c('jaw', V(0, -.42, 1.768), V(0, -.635, 1.702), .046, .030, .025, V(0, .9, -.4), '')
    for f, t, r1, r2 in ((V(.078, -.335, 1.92), V(.128, -.290, 2.03), .066, .050), (V(.128, -.290, 2.03), V(.178, -.245, 2.20), .054, .006)):      # ears: broad, thin leaves
        P.append(('head', 's', lambda p, f=f, t=t, r1=r1, r2=r2: cone(p + ((p - f.astype(p.dtype)) @ LEAF.astype(p.dtype))[..., None] * LEAF.astype(p.dtype) * 1.3, f, t, r1, r2) / 1.6, .02, t - f))
    # Arms: long, thick below the elbow.
    e('upper_arm', V(.325, -.045, 1.625), (.155, .155, .16), 0, .06, V(.5, .15, -.9), 's')
    c('upper_arm', J['upper_arm'], J['forearm'], .118, .082, .05); c('upper_arm', V(.41, -.095, 1.53), V(.53, -.04, 1.40), .072, .055, .04)
    c('forearm', J['forearm'], J['hand'], .086, .058, .04); c('forearm', V(.64, .03, 1.27), V(.75, -.01, 1.13), .078, .058, .04)
    palm = J['hand'] + FDIR * .06
    for a in (-.034, 0, .034): c('hand', J['hand'] + ACROSS * a * .5, J['finger'] + ACROSS * a * 1.5, .045, .034, .02)
    for k in range(3):
        a, b, t = finger(k)
        c('finger', a, b, .028, .025, .012); c('fingertip', b, t, .025, .019, .008)
    c('thumb', palm + ACROSS * .02 - FDIR * .02, J['thumb'] + (J['thumb_end'] - J['thumb']) * .45, .032, .026, .02)
    c('thumb', J['thumb'] + (J['thumb_end'] - J['thumb']) * .45, J['thumb_end'], .026, .018, .01)
    # Legs: a wolf's, up on the toes.
    e('hips', V(.10, .13, .98), (.11, .11, .12), 0, .05, DOWN, 's')
    c('thigh', J['thigh'], J['shin'], .135, .082, .05); c('thigh', V(.17, .06, .90), V(.20, -.02, .70), .10, .075, .05)
    c('shin', J['shin'], J['foot'], .080, .042, .04); c('shin', V(.215, -.05, .55), V(.222, .07, .40), .066, .045, .04)
    c('foot', J['foot'], J['toe'], .043, .046, .03)
    for a in TOES: c('toe', J['toe'] + V(a * .6, 0, -.002), J['toe_end'] + V(a * 1.25, .02 * (a != 0), 0), .040, .030, .015)
    # Tail: a bush that thickens and ends in a point.
    c('tail1', J['tail1'], J['tail2'], .045, .062, .04, None, ''); c('tail2', J['tail2'], J['tail3'], .062, .068, .04, None, ''); c('tail3', J['tail3'], J['tail_end'], .068, .015, .04, None, '')
    return P


PARTS = parts()


def smin(a, b, k):
    h = np.maximum(k - np.abs(a - b), 0) / k
    return np.minimum(a, b) - h * h * k * .25


def noise(p, seed=0):
    """Value noise, -1 to 1, one lump a unit."""
    i = np.floor(p).astype(np.int64); f = p - i; f = f * f * (3 - 2 * f); out = 0
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                n = (i[..., 0] + dx) * 374761393 + (i[..., 1] + dy) * 668265263 + (i[..., 2] + dz) * 2147483647 + seed * 1274126177
                n = (n ^ (n >> 13)) * 1274126177 & 0xffffffff; n = (n ^ (n >> 16)) & 0xffff
                w = (f[..., 0] if dx else 1 - f[..., 0]) * (f[..., 1] if dy else 1 - f[..., 1]) * (f[..., 2] if dz else 1 - f[..., 2])
                out = out + w * (n / 32767.5 - 1)
    return out


def trousers(p, x):
    """What is left of them: from the hip bones to a ragged edge under the knee. `p` is mirrored to its left side, `x` is not."""
    d = np.minimum(cone(p, V(.145, .055, 1.0), V(.215, -.14, .60), .158, .112), cone(p, V(.215, -.145, .61), V(.222, .04, .40), .110, .098))
    d = smin(d, egg(p, V(0, .075, 1.03), (.212, .178, .17)), .05); d = smin(d, egg(p, V(.10, .14, .97), (.128, .128, .13)), .05)
    ang = np.arctan2(p[..., 1] + .03, (p[..., 0] - .21)) + (x < 0) * 1.7
    teeth = np.abs((ang * 1.27 + .25 * np.sin(ang * 3)) % 1 - .5) * 2
    hem = .43 + .10 * teeth + .05 * np.sin(ang * 1.3 + (x < 0) * 2) + .03 * (x < 0)
    fold = .006 * np.sin(p[..., 2] * 60 + 9 * p[..., 0] + 6 * p[..., 1]) * np.clip((.8 - p[..., 2]) * 4, 0, 1)
    return np.maximum(np.maximum(d + fold, hem - p[..., 2]), p[..., 2] - 1.085).astype(p.dtype)


def field(p):
    """Signed distance of body and trousers at points (n, 3)."""
    q = p.copy(); q[..., 0] = np.abs(q[..., 0]); d = np.full(p.shape[:-1], 9., p.dtype); jaw = d.copy()
    for bone, _, f, k, _ in PARTS:
        if bone == 'jaw': jaw = smin(jaw, f(q), k)
        else: d = smin(d, f(q), k)
    # The jaw joins the skull at its hinge and nowhere else: the mouth stays a gap.
    hinge = np.clip((q[..., 1] + .50) / .06, 0, 1); d = np.where(hinge > 0, smin(d, jaw, .004 + .04 * hinge), np.minimum(d, jaw))
    return d, trousers(q, p[..., 0])


def grad(f, p, e=.002):
    g = np.stack([f(p + e * v) - f(p - e * v) for v in np.eye(3, dtype=p.dtype)], -1)
    return g / np.maximum(np.linalg.norm(g, axis=-1, keepdims=True), 1e-9)


def surface(h):
    """The field as quads (surface nets): vertices (n,3), faces (m,4)."""
    xs = np.arange(-math.ceil(1.16 / h), math.ceil(1.16 / h) + 1) * h; ys = np.arange(-.80, .86, h); zs = np.arange(-.03, 2.24, h)
    half = xs[len(xs) // 2:]
    D = np.empty((len(half), len(ys), len(zs)), np.float32)
    for i, x in enumerate(half):
        g = np.stack(np.broadcast_arrays(np.float32(x), ys[:, None].astype(np.float32), zs[None].astype(np.float32)), -1)
        D[i] = np.minimum(*field(g.reshape(-1, 3))).reshape(len(ys), len(zs))
    # The two trouser legs are torn differently, so the right half is worked out too, where the hem is.
    R = D.copy(); zi = (zs > .3) & (zs < .75)
    for i, x in enumerate(half[:int(.45 / h)]):
        g = np.stack(np.broadcast_arrays(np.float32(-x if x else -1e-6), ys[:, None].astype(np.float32), zs[zi][None].astype(np.float32)), -1)
        R[i][:, zi] = np.minimum(*field(g.reshape(-1, 3))).reshape(len(ys), -1)
    D = np.concatenate([R[:0:-1], D]); S = D < 0
    n = np.array(D.shape); cnt = np.zeros(n - 1, np.int32); acc = np.zeros((*(n - 1), 3), np.float32); quads = []
    for ax in range(3):
        a = [slice(None)] * 3; b = [slice(None)] * 3; a[ax] = slice(0, -1); b[ax] = slice(1, None)
        cross = np.argwhere(S[tuple(a)] != S[tuple(b)]); u, v = [k for k in range(3) if k != ax]
        cross = cross[(cross[:, u] > 0) & (cross[:, v] > 0) & (cross[:, u] < n[u] - 1) & (cross[:, v] < n[v] - 1)]
        c2 = cross.copy(); c2[:, ax] += 1; d0, d1 = D[tuple(cross.T)], D[tuple(c2.T)]
        pt = cross.astype(np.float32); pt[:, ax] += d0 / (d0 - d1); ring = []
        for du, dv in ((0, 0), (1, 0), (1, 1), (0, 1)):
            cell = cross.copy(); cell[:, u] -= du; cell[:, v] -= dv; ring.append(cell)
            np.add.at(cnt, tuple(cell.T), 1); np.add.at(acc, tuple(cell.T), pt)
        ring = np.stack(ring, 1); flip = (d0 < 0) == (ax != 1); ring[flip] = ring[flip][:, ::-1]; quads.append(ring)
    on = cnt > 0; idx = np.full(cnt.shape, -1); idx[on] = np.arange(on.sum())
    verts = acc[on] / cnt[on][:, None] * h + np.array([xs[0], ys[0], zs[0]]); q = np.concatenate(quads)
    return verts.astype(np.float32), idx[tuple(np.moveaxis(q, -1, 0))]


def snap(p, times=3):
    f = lambda q: np.minimum(*field(q))
    for _ in range(times): p = p - grad(f, p) * np.clip(f(p), -.006, .006)[:, None]
    return p


def weigh(p):
    """What each part has to do with each point: bone weights, and the way the hair lies there."""
    q = p.copy(); q[:, 0] = np.abs(q[:, 0]); names = [b for b, *_ in BONES]; W = np.zeros((len(p), len(names))); flow = np.zeros((len(p), 3))
    ds = np.stack([f(q) for _, _, f, _, _ in PARTS], 1); best = ds.min(1, keepdims=True); sgn = np.where(p[:, 0] < 0, -1., 1.)
    soft = np.exp(-(ds - best) / .028); mirror = np.stack([sgn, np.ones(len(p)), np.ones(len(p))], 1)
    other = .5 * np.exp(-np.abs(p[:, 0]) / .03)       # how much of the other side a point near the middle feels
    for i, (bone, side, _, _, way) in enumerate(PARTS):
        w = soft[:, i]
        way = way / np.linalg.norm(way); flow += w[:, None] * way * (mirror if side else 1)
        if bone in ('jaw', 'head'): continue
        if bone + '.L' in names:
            L, R = names.index(bone + '.L'), names.index(bone + '.R'); left = np.where(p[:, 0] >= 0, 1 - other, other)
            W[:, L] += w * left; W[:, R] += w * (1 - left)
        else: W[:, names.index(bone)] += w
    # Upper and lower jaw must not drag each other: a sharp border between them.
    head = np.stack([ds[:, i] for i, a in enumerate(PARTS) if a[0] == 'head'], 1).min(1); jaw = np.stack([ds[:, i] for i, a in enumerate(PARTS) if a[0] == 'jaw'], 1).min(1)
    j = 1 / (1 + np.exp(np.clip((jaw - head) / .005, -30, 30))) * np.clip((-.42 - p[:, 1]) / .05, 0, 1)
    s = np.exp(-(np.minimum(head, jaw) - best[:, 0]) / .028); W[:, names.index('head')] += s * (1 - j); W[:, names.index('jaw')] += s * j
    cut = np.sort(W, 1)[:, -4][:, None]; W[W < cut] = 0; W /= W.sum(1, keepdims=True); W[W < .02] = 0; W /= W.sum(1, keepdims=True)
    return W, flow / np.maximum(np.linalg.norm(flow, axis=1, keepdims=True), 1e-9), ds


def smooth(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)


# ── Meshes ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
def mesh(name, verts, faces, shade=True):
    me = bpy.data.meshes.new(name); me.from_pydata(np.asarray(verts, float).tolist(), [], [list(map(int, f)) for f in faces]); me.update()
    if shade: me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
    o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o); return o


def coords(me, what='vertices', key='co'):
    s = getattr(me, what); a = np.empty(len(s) * 3, np.float32); s.foreach_get(key, a); return a.reshape(-1, 3)


def pick(*objs):
    bpy.context.view_layer.update()
    for o in bpy.context.view_layer.objects: o.select_set(False)
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[-1]


def apply(o, kind, **kw):
    m = o.modifiers.new('m', kind)
    for k, v in kw.items(): setattr(m, k, v)
    pick(o); bpy.ops.object.modifier_apply(modifier=m.name)


# Colours (linear). Cold dark fur with a grizzled mane against dusty trousers: the two halves part at a glance from above.
# Dark on purpose: the game's sun is about seven times a plain white light, and a mane painted silver came out white in the street.
FUR_LOW, FUR, FUR_TIP = V(.003, .0028, .003), V(.011, .0095, .009), V(.024, .020, .018)
SILVER, SKIN, CLOTH = V(.044, .038, .034), V(.012, .009, .009), V(.088, .060, .036)
BLOOD, MOUTH, NOSE = V(.075, .005, .004), V(.115, .012, .012), V(.007, .006, .007)


def fur(p, edges, flow, reach, seed):
    """Specks smeared along the hair: line integral convolution, one mesh edge a step. 0 to 1."""
    n = len(p); i, j = np.concatenate([edges, edges[:, ::-1]]).T; d = p[j] - p[i]; d /= np.maximum(np.linalg.norm(d, axis=1, keepdims=True), 1e-9); along = (d * flow[i]).sum(1)
    def nxt(score):
        o = np.lexsort((score, i)); last = np.r_[np.nonzero(np.diff(i[o]))[0], len(o) - 1]; out = np.arange(n); out[i[o][last]] = j[o][last]; return out
    up, down = nxt(-along), nxt(along); r = np.random.default_rng(seed).random(n); out = r.copy(); a = b = np.arange(n); tot = 1.
    for k in range(1, reach + 1):
        a, b = up[a], down[b]; w = 1 - k / (reach + 1); out += w * r[a] + w * .5 * r[b]; tot += 1.5 * w     # heavier uphill: roots thick, tips thin
    out /= tot; lo, hi = np.percentile(out, (3, 97)); return np.clip((out - lo) / (hi - lo), 0, 1)


def masks(p, nrm, ds):
    """Where fur is long, where there is bare hide, and where silver runs through it (0 to 1 each)."""
    q = np.abs(p[:, 0]); y, z = p[:, 1], p[:, 2]
    part = np.array([a[0] for a in PARTS])[ds.argmin(1)]
    bare = np.maximum.reduce([np.isin(part, ['finger', 'fingertip', 'thumb', 'toe']) * 1., (part == 'hand') * .6, (part == 'foot') * .35])
    face = smooth(-.44, -.54, y) * (z > 1.6); bare = np.maximum(bare, face * .55)
    ear = (z > 1.96) & (q > .05)
    back = smooth(-.1, .5, nrm[:, 1] * .7 + nrm[:, 2] * .6)
    mane = smooth(1.30, 1.62, z) * back * smooth(.42, .22, q) * (1 - face)
    silver = np.clip(mane + .55 * smooth(.2, .8, nrm[:, 1]) * smooth(1.05, 1.3, z) * smooth(.12, .03, q) + (np.char.startswith(part.astype(str), 'tail')) * .35 + .35 * np.isin(part, ['forearm']) * smooth(0, .8, nrm[:, 1]), 0, 1)
    belly = smooth(.2, .8, -nrm[:, 1]) * smooth(1.05, 1.15, z) * smooth(.22, .06, q) * (z < 1.68)
    return bare, silver, belly, face, ear


def paint(o):
    """Fur, hide and cloth on the fine mesh: moves its points and returns colour and roughness for each."""
    me = o.data; p = coords(me); nrm = coords(me, key='normal'); e = np.empty(len(me.edges) * 2, np.int32); me.edges.foreach_get('vertices', e); e = e.reshape(-1, 2)
    _, flow, ds = weigh(p); flow = flow - nrm * (flow * nrm).sum(1, keepdims=True); flow /= np.maximum(np.linalg.norm(flow, axis=1, keepdims=True), 1e-9)
    flow += .35 * np.stack([noise(p * 14, s) for s in (1, 2, 3)], 1)                    # cowlicks
    body, tr = field(p); cloth = tr < body + .001
    fine, clump = fur(p, e, flow, 9, 1), fur(p, e, flow, 22, 2)
    lump = noise(p * 38, 5) * .5 + .5; h = np.clip(.45 * fine + .55 * clump, 0, 1) * (.75 + .5 * lump)
    bare, silver, belly, face, ear = masks(p, nrm, ds)
    long = 1 - .8 * bare
    lift = (h - .5) * .020 * long + bare * .0015 * noise(p * 160, 6)
    t = np.clip(h, 0, 1)[:, None]
    base = FUR * (1 + .3 * noise(p * 5, 8)[:, None]); tip = FUR_TIP + (SILVER - FUR_TIP) * silver[:, None]
    tip = tip + (V(.030, .023, .018) - tip) * .6 * belly[:, None]
    c = np.where(t < .5, FUR_LOW + (base - FUR_LOW) * t * 2, base + (tip - base) * (t * 2 - 1) ** 1.3)
    hide = SKIN * (1 + .35 * noise(p * 60, 9)[:, None]) + .4 * c; c = c + (hide - c) * bare[:, None]
    # Ears: pink-grey inside. Mouth: red between the jaws. Nose black and wet.
    inside = ear & (nrm[:, 1] < -.45); c[inside] = V(.17, .075, .065) * (.6 + .8 * h[inside, None])
    q = np.abs(p[:, 0]); mouth = (p[:, 1] < -.46) & (q < .062) & (((p[:, 2] < 1.80) & (nrm[:, 2] < -.35) & (p[:, 2] > 1.74 + (-.5 - p[:, 1]) * -.1)) | ((nrm[:, 2] > .35) & (p[:, 2] < 1.765)))
    c[mouth] = MOUTH; wet = mouth * 1.
    nose = np.linalg.norm((p - V(0, -.70, 1.845)) / V(.034, .032, .026), axis=1) < 1; c[nose] = NOSE; wet[nose] = 1
    socket = np.linalg.norm((p * V(1, 1, 1) - np.stack([np.sign(p[:, 0]) * .062, np.full(len(p), -.475), np.full(len(p), 1.893)], 1)), axis=1); c *= smooth(.012, .05, socket)[:, None] * .8 + .2
    # Blood: round the mouth and down the claws.
    gore = np.clip(smooth(-.56, -.68, p[:, 1]) * (p[:, 2] < 1.80) + .8 * np.isin(np.array([a[0] for a in PARTS])[ds.argmin(1)], ['fingertip']), 0, 1) * smooth(-.2, .35, noise(p * 30, 11))
    c = c + (BLOOD - c) * .8 * gore[:, None]; rough = .82 - .12 * silver - .14 * bare - .45 * wet - .25 * gore
    # Trousers: dusty canvas gone dark at the ragged edge, a rope for a belt.
    x, y, z = p.T; weave = .5 + .5 * np.sin((x + y) * 900) * np.sin(z * 900); worn = noise(p * 9, 12)
    cc = CLOTH * (.75 + .25 * weave + .35 * worn)[:, None] * (.45 + .55 * smooth(.45, .75, z))[:, None]
    fray = noise(p * V(7, 7, 30) + .4 * noise(p * 25, 22)[:, None], 21) - .5 * smooth(.62, .95, z); hole = fray > .36; rim = (fray > .28) & ~hole
    cc[rim] = V(.13, .105, .078); cc[hole] = c[hole] * .7          # torn open: a pale frayed rim, fur behind it
    seam = np.abs(np.abs(x) - .215 - .05 * (z > .8)) < .004; cc[seam & (y > -.2)] *= .5
    stain = smooth(.25, .5, noise(p * 7, 14)); cc = cc + (V(.045, .012, .008) - cc) * .6 * stain[:, None]
    rope = (z > .985) & (z < 1.025); twist = .5 + .5 * np.sin((np.arctan2(y - .07, x) * 24) + z * 150); cc[rope] = V(.14, .105, .06) * (.35 + .75 * twist[rope, None])
    lift = np.where(cloth, .004 * noise(p * 22, 13) + .0008 * weave + rope * (.008 + .005 * twist) - .005 * hole, lift); c = np.where(cloth[:, None], cc, c); rough = np.where(cloth, .92, rough)
    me.vertices.foreach_set('co', (p + nrm * lift[:, None]).astype(np.float32).ravel()); me.update()
    return np.clip(c, 0, 1), np.clip(rough, .05, 1)


# ── Tufts, claws, teeth, eyes, rags: loose pieces, painted from eight tiles in a strip at the foot of the texture ──────
STRIP = .125                                   # the strip's share of the texture's height; each tile is as wide as it is high
TILE = {'dark': 0, 'fur': 1, 'silver': 2, 'claw': 3, 'tooth': 4, 'rag': 5, 'eye': 6, 'tongue': 7}


class Bits:
    def __init__(self, light=False): self.light, self.hairs = light, 0; self.v, self.f, self.uv, self.w, self.n = [], [], [], [], []

    def spike(self, at, way, out, n, wide, thick, tile, weight, bend=0., rings=(0, .5), soft=False):
        """A curved spike: `sides` corners a ring, then a point. `out` is the side it bends toward."""
        if self.light:                         # the phone's: two hairs of three, broader and straight; claws with one bend
            self.hairs += soft; rings = (0,) if soft else rings[:2]
            if soft and self.hairs % 3 == 0: return
            if soft: wide, bend = wide * 1.4, 0.
        way = way / np.linalg.norm(way); side = np.cross(way, out); side /= max(np.linalg.norm(side), 1e-9); up = np.cross(side, way); sides = 3 if thick < wide else 4
        i0 = len(self.v); du = .125 * .86; u0 = TILE[tile] * .125 + .0085
        for k, r in enumerate(rings):
            mid = at + way * n * r + up * bend * n * r * r; size = (1 - r) ** .55 if k else 1.
            for s in range(sides + 1):
                a = 2 * math.pi * s / sides + math.pi / 2
                self.v.append(mid + side * math.cos(a) * wide * size + up * math.sin(a) * thick * size); self.uv.append((u0 + du * s / sides, STRIP * (.06 + .86 * r))); self.w.append(weight)
        self.v.append(at + way * n + up * bend * n); self.uv.append((u0 + du * .5, STRIP * .94)); self.w.append(weight); tip = len(self.v) - 1
        self.n += [out if soft else V(0, 0, 0)] * (len(self.v) - i0)          # hair is lit as the body under it is, so a mane is one mass and not a hundred thorns
        for k in range(len(rings) - 1):
            for s in range(sides): a = i0 + k * (sides + 1) + s; self.f.append((a, a + sides + 1, a + sides + 2, a + 1))
        for s in range(sides): a = i0 + (len(rings) - 1) * (sides + 1) + s; self.f.append((a, tip, a + 1))

    def ball(self, at, r, tile, weight, seg=6, rows=4):
        i0 = len(self.v); u0 = (TILE[tile] + .5) * .125
        for a in range(rows + 1):
            for b in range(seg + 1):
                t, f = math.pi * a / rows, 2 * math.pi * b / seg; d = V(math.sin(t) * math.cos(f), -math.cos(t), math.sin(t) * math.sin(f))
                self.v.append(at + d * r); self.w.append(weight); self.uv.append((u0 + d[0] * .05, STRIP * (.5 + d[2] * .4))); self.n.append(d)
        for a in range(rows):
            for b in range(seg): k = i0 + a * (seg + 1) + b; self.f.append((k, k + seg + 1, k + seg + 2, k + 1))


def scatter(p, ok, n, apart, r):
    """Up to `n` points of `p` where `ok`, none nearer than `apart`."""
    got = []
    for i in r.permutation(np.nonzero(ok)[0]):
        if all(np.linalg.norm(p[i] - p[g]) > apart for g in got): got.append(i)
        if len(got) == n: break
    return got


def dress(p, nrm, light=False):
    """Everything that is not the one skin."""
    W, flow, ds = weigh(p); part = np.array([a[0] for a in PARTS])[ds.argmin(1)]; names = [b for b, *_ in BONES]; body, tr = field(p); skin = body < tr - .004
    q = np.abs(p[:, 0]); x, y, z = p.T; b = Bits(light); r = np.random.default_rng(7); one = lambda n: np.eye(len(names))[names.index(n)]
    def tufts(ok, n, apart, long, wide, lift, tile, pull=V(0, 0, 0), bend=-.20):
        for i in scatter(p, ok & skin, n, apart, r):
            way = flow[i] + pull; way = way - nrm[i] * (way @ nrm[i]); way = way / max(np.linalg.norm(way), 1e-9)
            way = way * math.cos(lift) + nrm[i] * math.sin(lift) + r.normal(0, .10, 3); s = r.uniform(.7, 1.3); t = tile if isinstance(tile, str) else tile[r.choice(len(tile))]
            b.spike(p[i] - nrm[i] * .012, way, nrm[i], long * s, wide * s, wide * .42 * s, t, W[i], bend, (0, .45), True)
    A = math.radians
    trunk = np.isin(part, ['chest', 'neck', 'upper_arm']); neck = (z > 1.52) & (y > -.27) & (y < .30) & (q < .34)
    tufts(trunk & neck & (nrm[:, 2] > .05) & (nrm[:, 1] > -.45), 124, .046, .24, .050, A(15), ['silver', 'silver', 'fur', 'dark'], V(0, .5, 0))             # mane over neck and shoulders
    tufts(np.isin(part, ['neck', 'chest']) & (z > 1.50) & (y < -.12) & (nrm[:, 1] < -.2), 22, .062, .17, .050, A(12), ['fur', 'dark'], V(0, .2, -1.2))   # ruff at the throat
    tufts((part == 'head') & (y > -.41) & (y < -.24) & (z < 1.93), 18, .042, .12, .032, A(20), ['fur', 'silver', 'dark'], V(0, 1, -.3))
    tufts((q < .055) & (nrm[:, 1] > .2) & (z > 1.12) & (z < 1.56), 14, .05, .18, .046, A(16), ['silver', 'fur'])                   # ridge down the back
    tufts((part == 'upper_arm') & (q > .30) & (nrm[:, 2] > -.1) & (nrm[:, 1] > -.3), 20, .066, .16, .050, A(14), ['fur', 'dark', 'silver'])
    tufts((part == 'forearm') & (nrm[:, 1] > .1), 20, .055, .16, .040, A(20), ['fur', 'silver', 'dark'])
    tufts((z > 1.09) & (z < 1.18) & np.isin(part, ['spine', 'hips']), 16, .055, .12, .044, A(10), ['fur', 'dark'], V(0, 0, -.5))   # over the belt
    tufts((part == 'chest') & (nrm[:, 1] < -.4) & (z < 1.52), 10, .07, .13, .044, A(10), ['fur', 'dark'])
    tufts((part == 'shin') & (z < .46) & (nrm[:, 1] > .0), 14, .045, .11, .032, A(18), ['fur', 'dark'])
    tufts(np.char.startswith(part.astype(str), 'tail'), 40, .048, .21, .050, A(10), ['fur', 'silver', 'dark'])
    for s, m in (('.L', V(1, 1, 1)), ('.R', MIRROR)):
        for k in range(3):                     # claws: long hooks that bend to the palm
            _, a, t = finger(k); way = (t - a) / np.linalg.norm(t - a); b.spike((t - way * .008) * m, (way + PALM * .10) * m, PALM * m, .165, .021, .021, 'claw', one('fingertip' + s), .34, (0, .35, .7))
        t = J['thumb_end']; way = t - J['thumb']; way /= np.linalg.norm(way); b.spike((t - way * .006) * m, way * m, PALM * m, .125, .019, .019, 'claw', one('thumb' + s), .3, (0, .4))
        for a in TOES: b.spike((J['toe_end'] + V(a * 1.25, .02 * (a != 0) - .018, .004)) * m, V(a * .8, -1, -.10) * m, V(0, 0, -1), .075, .014, .014, 'claw', one('toe' + s), .25, (0, .45))
        for y_, n in ((-.672, .024), (-.645, .058), (-.61, .026), (-.575, .034), (-.54, .026)):       # upper teeth; the second is the fang
            b.spike(V(.043 - .012 * (y_ < -.66), y_, 1.783 - (y_ + .672) * -.09) * m, V(.05, -.05, -1) * m, V(0, 1, 0), n, .0085, .0085, 'tooth', one('head'), .1, (0,))
        for y_, n in ((-.640, .046), (-.605, .022), (-.57, .028), (-.535, .022)):
            b.spike(V(.024 + (y_ + .64) * .10, y_, 1.718 - (y_ + .64) * -.29) * m, V(.10, -.05, 1) * m, V(0, 1, 0), n, .0075, .0075, 'tooth', one('jaw'), .1, (0,))
        b.ball(V(.060, -.482, 1.894) * m, V(.0235, .017, .0155), 'eye', one('head'), *((4, 3) if light else (6, 4)))
        # Rags off the torn edge
        for ang in (.4, 1.6, 2.7, 4.3, 5.4):
            a = ang + (s == '.R') * .5; at = V(.218 + .088 * math.cos(a), .005 + .088 * math.sin(a), .50); b.spike(at * m, V(.1 * math.cos(a), .1 * math.sin(a), -1) * m, V(math.cos(a), math.sin(a), 0) * m, r.uniform(.12, .20), .032, .006, 'rag', one('shin' + s), .15, (0, .5))
    b.spike(V(0, -.50, 1.745), V(0, -1, -.22), V(0, 0, 1), .17, .024, .010, 'tongue', one('jaw'), -.10, (0, .6))
    return b


def strip_tiles(w):
    """The strip: colour, height for the normal map, roughness and glow, w//8 pixels high."""
    n = w // 8; col = np.zeros((n, w, 3)); hgt = np.zeros((n, w)); rough = np.full((n, w), .75); glow = np.zeros((n, w, 3)); v = np.linspace(0, 1, n)[:, None]
    r = np.random.default_rng(3); k = 14 * n // 128 + 6
    for t, i in TILE.items():
        s = slice(i * n, (i + 1) * n); strands = np.repeat(r.random((n // 16, n // 3 + 1)), 3, 1)[:, :n]; strands = np.array([np.interp(np.linspace(0, 1, n), np.linspace(0, 1, n // 16), c) for c in strands.T]).T
        u = np.linspace(-1, 1, n)[None]
        if t in ('dark', 'fur', 'silver'):
            tip = {'dark': FUR * 1.4, 'fur': FUR_TIP * 1.1, 'silver': SILVER}[t]; g = np.clip(np.sin(np.minimum(v * 1.25, 1) * math.pi / 2) ** 1.6 * (1 - .35 * smooth(.75, 1, v)) + (strands - .5) * .8, 0, 1)[..., None]
            col[:, s] = FUR_LOW + (tip - FUR_LOW) * g; hgt[:, s] = strands; rough[:, s] = .72
        elif t == 'claw': g = np.clip(v * 1.15 + (strands - .5) * .25, 0, 1)[..., None]; col[:, s] = V(.030, .024, .020) + (V(.36, .31, .23) - V(.030, .024, .020)) * g; hgt[:, s] = strands * .3; rough[:, s] = .34
        elif t == 'tooth': col[:, s] = V(.20, .12, .05) + (V(.62, .55, .40) - V(.20, .12, .05)) * np.clip(v * 1.8, 0, 1)[..., None]; rough[:, s] = .3
        elif t == 'rag': col[:, s] = CLOTH * (.75 - .4 * v + .35 * (strands - .5))[..., None]; hgt[:, s] = strands * .5; rough[:, s] = .95
        elif t == 'eye':
            d = np.sqrt(u ** 2 * .5 + ((v - .5) * 2) ** 2); g = smooth(1.15, .1, d)[..., None]; slit = (np.abs(u) < .10) & (np.abs(v - .5) < .34)
            glow[:, s] = V(.80, .52, .15) * (.35 + .65 * g); col[:, s] = V(.06, .05, .02); rough[:, s] = .3; glow[:, s][slit] *= .25
        else: col[:, s] = V(.20, .03, .03) * (.6 + .5 * v)[..., None]; rough[:, s] = .3
    return col, hgt, rough, glow


# ── Baking ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
def pixels(im): a = np.empty(im.size[0] * im.size[1] * 4, np.float32); im.pixels.foreach_get(a); return a.reshape(im.size[1], im.size[0], 4)


def picture(name, rgb, data=True):
    h, w = rgb.shape[:2]; im = bpy.data.images.new(name, w, h, alpha=False); im.colorspace_settings.name = 'Non-Color' if data else 'sRGB'
    if not data: rgb = np.where(rgb <= .0031308, rgb * 12.92, 1.055 * np.maximum(rgb, 1e-9) ** (1 / 2.4) - .055)      # pixels are stored as shown
    im.pixels.foreach_set(np.concatenate([np.clip(rgb, 0, 1), np.ones((h, w, 1))], -1).astype(np.float32).ravel()); im.pack(); return im


def halve(a): h, w = a.shape[:2]; return a.reshape(h // 2, 2, w // 2, 2, -1).mean((1, 3))


def bake(low, high, col, rough, size=1024):
    """High onto low: colour, normal, roughness and the dark of the creases."""
    me = high.data
    for n, a in (('col', col), ('rgh', np.repeat(rough[:, None], 3, 1))):
        me.attributes.new(n, 'FLOAT_COLOR', 'POINT').data.foreach_set('color', np.concatenate([a, np.ones((len(a), 1))], 1).astype(np.float32).ravel())
    m = bpy.data.materials.new('src'); m.use_nodes = True; nt = m.node_tree; out = nt.nodes['Material Output']; em = nt.nodes.new('ShaderNodeEmission'); at = nt.nodes.new('ShaderNodeAttribute'); bsdf = nt.nodes['Principled BSDF']
    nt.links.new(at.outputs['Color'], em.inputs['Color']); me.materials.append(m)
    lm = bpy.data.materials.new('dst'); lm.use_nodes = True; tex = lm.node_tree.nodes.new('ShaderNodeTexImage'); lm.node_tree.nodes.active = tex; low.data.materials.clear(); low.data.materials.append(lm)
    sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; res = {}
    for kind in ('col', 'rgh', 'NORMAL', 'AO'):
        im = bpy.data.images.new(kind, size, size, float_buffer=True); im.colorspace_settings.name = 'Non-Color'; tex.image = im
        nt.links.new((em if kind in ('col', 'rgh') else bsdf).outputs[0], out.inputs['Surface']); at.attribute_name = kind if kind in ('col', 'rgh') else 'col'
        sc.cycles.samples = 24 if kind == 'AO' else 4; pick(high, low)
        bpy.ops.object.bake(type='EMIT' if kind in ('col', 'rgh') else kind, use_selected_to_active=True, cage_extrusion=.022, max_ray_distance=.05, margin=6)
        res[kind] = pixels(im)[..., :3].copy()
    return res


def material(col, orm, nrm, em):
    from forge import bake as fb
    m = fb.master(NAME, col, orm, nrm, em, None, {}); m.node_tree.nodes['Principled BSDF'].inputs['Specular IOR Level'].default_value = .15; m.use_backface_culling = False; return m       # hair hardly shines: the usual 4% veils it in white


# ── Rig ────────────────────────────────────────────────────────────────────────────────────────────────────────────────
def rig():
    from mathutils import Vector
    arm = bpy.data.armatures.new(NAME + '_rig'); o = bpy.data.objects.new(NAME + '_rig', arm); bpy.context.scene.collection.objects.link(o); pick(o); bpy.ops.object.mode_set(mode='EDIT')
    root = arm.edit_bones.new('root'); root.head = (0, 0, 0); root.tail = (0, .25, 0)               # as forge/rig.py: hips' local z is their height
    for b, h, t, parent in BONES:
        e = arm.edit_bones.new(b); e.head = Vector(h * SIZE); e.tail = Vector(t * SIZE); d = (e.tail - e.head).normalized()
        e.align_roll(Vector((0, 1, 0)) if abs(d.y) < .9 else Vector((0, 0, 1))); e.parent = arm.edit_bones[parent]
    bpy.ops.object.mode_set(mode='OBJECT'); arm.bones['root'].use_deform = False; return o


# ── Poses ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
def rot(pitch=0, yaw=0, roll=0):
    """Degrees. Pitch bends forward, yaw turns to its left, roll leans to its left."""
    a, b, c = (math.radians(x) for x in (pitch, yaw, roll))
    X = np.array([[1, 0, 0], [0, math.cos(a), -math.sin(a)], [0, math.sin(a), math.cos(a)]]); Z = np.array([[math.cos(b), -math.sin(b), 0], [math.sin(b), math.cos(b), 0], [0, 0, 1]])
    Y = np.array([[math.cos(c), 0, math.sin(c)], [0, 1, 0], [-math.sin(c), 0, math.cos(c)]]); return Z @ X @ Y


def unit(v): return v / max(np.linalg.norm(v), 1e-9)
def frame(d, n): d = unit(d); n = unit(n - d * (n @ d)); return np.stack([d, n, np.cross(d, n)], 1)


def limb(S, W, pole, la, lb):
    """Where the elbow (knee) goes, and the end it can really reach."""
    d = W - S; n = np.linalg.norm(d); far = (la + lb) * .998; near = abs(la - lb) * 1.05
    if n > far or n < near: W = S + unit(d) * min(max(n, near), far); n = np.linalg.norm(W - S)
    u = unit(W - S); a = (la * la - lb * lb + n * n) / (2 * n); e = unit(pole - u * (pole @ u)); return S + u * a + e * math.sqrt(max(la * la - a * a, 0)), W, e


# A pose is numbers. Hands: where the wrist is, where the fingers point and the palm looks, said as if the chest had not moved
# (`free` 0) or in the world (`free` 1). Feet: where the ball of the foot stands, heel pitch, toe pitch, turn. Side-less names set both.
REST = dict(hip=(0, 0, 0), hips=(0, 0, 0), spine=(0, 0, 0), chest=(0, 0, 0), neck=(0, 0, 0), head=(0, 0, 0), jaw=(0,), tail=(0, 0), tip=(0, 0), free=(0,),
            hand=(.42, -.30, .92), point=(.05, -.35, -.93), palm=(-.95, -.05, 0), curl=(10, 14), pole=(.45, .9, .1), foot=(.24, -.02, .055), heel=(0, 0, 0), knee=(.12, -1, 0))
BOTH = ('hand', 'point', 'palm', 'curl', 'pole', 'foot', 'heel', 'knee'); FLIP = ('hand', 'point', 'palm', 'pole', 'foot', 'knee')


def full(p, base=None):
    """A whole pose from the few numbers it changes. Numbers for the right side are said as if it were the left."""
    out = {}
    for k, v in REST.items():
        if k in BOTH:
            for s in 'LR':
                out[k + s] = np.array(p.get(k + s, p.get(k, base[k + s] if base else v)), float)
        else: out[k] = np.array(p.get(k, base[k] if base else v), float)
    return out


def mirrored(p):
    """The same pose with left and right swapped."""
    o = dict(p)
    for k in BOTH: o[k + 'L'], o[k + 'R'] = p[k + 'R'], p[k + 'L']
    for k in ('hips', 'spine', 'chest', 'neck', 'head'): o[k] = p[k] * V(1, -1, -1)
    o['hip'] = p['hip'] * V(-1, 1, 1); o['tail'] = p['tail'] * np.array([1, -1.]); o['tip'] = p['tip'] * np.array([1, -1.]); return o


def solve(p):
    """Turn of every bone from rest, in the world, and where its head is."""
    D, H = {'root': np.eye(3)}, {'root': V(0, 0, 0)}
    def put(b, d): q = PARENT[b]; D[b] = d; H[b] = H[q] + D[q] @ (HEAD0[b] - HEAD0[q])
    D['hips'] = rot(*p['hips']); H['hips'] = HEAD0['hips'] + p['hip']
    for b in ('spine', 'chest', 'neck', 'head'): put(b, D[PARENT[b]] @ rot(*p[b]))
    put('jaw', D['head'] @ rot(p['jaw'][0]))
    for b, k in (('tail1', 'tail'), ('tail2', 'tail'), ('tail3', 'tip')): put(b, D[PARENT[b]] @ rot(*p[k]))
    for s, m in (('L', V(1, 1, 1)), ('R', MIRROR)):
        t = '.' + s; free = p['free'][0]
        chest = lambda v: D['chest'] @ v
        put('shoulder' + t, D['chest']); S = H['shoulder' + t] + D['chest'] @ (HEAD0['upper_arm' + t] - HEAD0['shoulder' + t])
        w = p['hand' + s] * m; W = (1 - free) * (H['chest'] + chest(w - HEAD0['chest'])) + free * w
        way = lambda k: (1 - free) * chest(p[k + s] * m) + free * p[k + s] * m
        # The shoulder blade follows a reaching arm a little.
        S0 = HEAD0['upper_arm' + t] - HEAD0['shoulder' + t]; reach = unit(W - S) * .05 * np.clip(np.linalg.norm(W - S) / .8, 0, 1)
        a, c = unit(D['chest'] @ S0), unit(D['chest'] @ S0 + reach); ax = np.cross(a, c); K = np.array([[0, -ax[2], ax[1]], [ax[2], 0, -ax[0]], [-ax[1], ax[0], 0]])
        D['shoulder' + t] = (np.eye(3) + K + K @ K / (1 + a @ c)) @ D['chest']; put('upper_arm' + t, np.eye(3)); S = H['upper_arm' + t]
        s0, e0, w0 = (HEAD0[b + t] for b in ('upper_arm', 'forearm', 'hand')); la, lb = np.linalg.norm(e0 - s0), np.linalg.norm(w0 - e0)
        E, W, e = limb(S, W, way('pole'), la, lb); u0 = unit(w0 - s0); n0 = np.cross(u0, e0 - s0); n1 = np.cross(unit(W - S), e)
        D['upper_arm' + t] = frame(E - S, n1) @ frame(e0 - s0, n0).T; put('forearm' + t, frame(W - E, n1) @ frame(w0 - e0, n0).T)
        put('hand' + t, frame(way('point'), way('palm')) @ frame(FDIR * m, PALM * m).T)
        # Fingers curl about the line across the palm.
        ax = unit(np.cross(FDIR * m, PALM * m))
        def curl(deg): c, q = math.cos(math.radians(deg)), math.sin(math.radians(deg)); K = np.array([[0, -ax[2], ax[1]], [ax[2], 0, -ax[0]], [-ax[1], ax[0], 0]]); return np.eye(3) + q * K + (1 - c) * K @ K
        c1, c2 = p['curl' + s]; put('finger' + t, D['hand' + t] @ curl(c1)); put('fingertip' + t, D['finger' + t] @ curl(c2)); put('thumb' + t, D['hand' + t] @ curl(c1 * .5))
        # Leg: the heel hangs behind the ball of the foot, the knee follows.
        put('thigh' + t, np.eye(3)); S = H['thigh' + t]; s0, e0, w0, b0 = (HEAD0[b + t] for b in ('thigh', 'shin', 'foot', 'toe')); heel, toe, turn = p['heel' + s]
        yaw = rot(0, turn * m[0]); F = yaw @ rot(heel); B = p['foot' + s] * m; W = B + F @ (w0 - b0)
        E, W, e = limb(S, W, p['knee' + s] * m, np.linalg.norm(e0 - s0), np.linalg.norm(w0 - e0)); n0 = np.cross(unit(w0 - s0), e0 - s0); n1 = np.cross(unit(W - S), e)
        D['thigh' + t] = frame(E - S, n1) @ frame(e0 - s0, n0).T; put('shin' + t, frame(W - E, n1) @ frame(w0 - e0, n0).T); put('foot' + t, F); put('toe' + t, yaw @ rot(toe))
    return D, H


def between(keys, f):
    """The pose at frame `f` of [(frame, pose)…]: smooth through the keys, never past them."""
    t = np.array([k for k, _ in keys], float); i = int(np.clip(np.searchsorted(t, f, 'right') - 1, 0, len(t) - 2)); h = t[i + 1] - t[i]; x = np.clip((f - t[i]) / h, 0, 1); out = {}
    for k in keys[0][1]:
        y = [q[k] for _, q in keys]; slope = lambda j: (y[j + 1] - y[j]) / (t[j + 1] - t[j])
        def tan(j):
            if j == 0 or j == len(t) - 1: return y[0] * 0
            a, b = slope(j - 1), slope(j); s = a + b; return np.where(a * b > 0, 2 * a * b / np.where(s == 0, 1, s), 0)
        m0, m1 = tan(i) * h, tan(i + 1) * h; out[k] = (2 * x ** 3 - 3 * x ** 2 + 1) * y[i] + (x ** 3 - 2 * x ** 2 + x) * m0 + (3 * x ** 2 - 2 * x ** 3) * y[i + 1] + (x ** 3 - x ** 2) * m1
    return out


# Standing: sunk on bent legs, trunk pitched forward, arms hanging long with the claws open.
STAND = full(dict(hip=(0, .06, -.10), hips=(12, 0, 0), spine=(8, 0, 0), chest=(10, 0, 0), neck=(-6, 0, 0), head=(-16, 0, 0), jaw=(-2,), tail=(-6, 0), tip=(-8, 0),
                  hand=(.50, -.16, .93), point=(.10, -.30, -.95), palm=(-.92, -.30, 0), curl=(16, 22), footL=(.27, -.14, .055), footR=(.27, .10, .055), heel=(6, 0, 12)))
sin = lambda t, a=0: math.sin(2 * math.pi * (t + a))


def idle(t):
    """Two seconds: a heavy breath, the weight rolling from leg to leg, claws working, a look aside."""
    b, s = sin(t), sin(t, .1); p = {k: v.copy() for k, v in STAND.items()}
    p['hip'] += V(.018 * sin(t, .25), 0, .012 * b); p['spine'] += V(-2 * b, 0, 1.2 * sin(t, .25)); p['chest'] += V(-3.5 * b, 0, 0); p['neck'] += V(2.5 * s, 4 * sin(t, .3), 0); p['head'] += V(2 * s, 5 * sin(t, .25), 2 * sin(t, .2))
    p['jaw'] += 4 * sin(t, -.1); p['tail'] += np.array([2 * s, 7 * sin(t, .15)]); p['tip'] += np.array([3 * b, 12 * sin(t, -.02)])
    for k in 'LR': p['hand' + k] += V(.018 * b, 0, .018 * b); p['curl' + k] += np.array([7 * sin(t, .1), 9 * sin(t, .0)])
    return p


def step(t, duty, front, back, lift, roll=1.):
    """One foot through a cycle: (y, z, heel pitch, toe pitch). On the ground it goes back at an even speed."""
    t %= 1
    if t < duty: x = t / duty; off = smooth(.55, 1., x); return front + (back - front) * x, .055, 6 + 38 * roll * off, 0
    x = (t - duty) / (1 - duty); e = x * x * (3 - 2 * x); up = math.sin(math.pi * x ** .8)
    return back + (front - back) * e, .055 + lift * up, 44 * roll * (1 - x) ** 1.5 + 6 - 14 * up * x, 40 * roll * math.sin(math.pi * min(1, x * 1.3)) * (1 - x) + (-12 * x * (1 - x) * 4)


def walk(t):
    """A prowl: low, shoulders rolling against the hips, the head level. 1.5 m a second at the pace it is made for."""
    p = {k: v.copy() for k, v in STAND.items()}; l = sin(t, .06)
    p['hip'] = V(-.03 * sin(t, -.05), .02, -.115 + .022 * sin(2 * t, .1)); p['hips'] = V(16, -9 * sin(t, .20), 3 * sin(t)); p['spine'] = V(8, 5 * sin(t, .20), 0); p['chest'] = V(11 + 2 * sin(2 * t), 13 * sin(t, .20), -4 * sin(t))
    p['neck'] = V(-8, -5 * sin(t, .20), 0); p['head'] = V(-17 - 2 * sin(2 * t), -4 * sin(t, .20), 2 * sin(t)); p['tail'] = np.array([-4., 8 * sin(t, .1)]); p['tip'] = np.array([-6 + 4 * sin(2 * t), 14 * sin(t, -.05)])
    for k, a in (('L', 0), ('R', .5)):
        y, z, heel, toe = step(t + a, .60, -.42, .36, .13); p['foot' + k] = V(.20, y, z); p['heel' + k] = V(heel, toe, 8)
        w = sin(t + a, .22); p['hand' + k] = V(.46, -.17 + .24 * w, .94 + .05 * abs(w)); p['point' + k] = V(.05, -.35 - .35 * w, -.9); p['curl' + k] = np.array([16 - 8 * w, 24 - 6 * w])
    return p


# The gallop: on all fours. Hind feet drive, the back opens, hands catch, the back closes and the hind feet land ahead of the hands.
# Made for 9.2 m a second, which on screen is the 7.4 tiles a second the werewolf runs at (sim/forms.ts, speed 1.4), near enough.
RUN_DUTY, RUN_FRONT, RUN_BACK = .21, -.44, .50


def run(t):
    p = {k: v.copy() for k, v in STAND.items()}
    bend = -math.cos(2 * math.pi * (t - .92))                 # -1 closed up in the air (t .92), 1 stretched out (t .42)
    up = .055 * math.cos(4 * math.pi * (t - .42)); pitch = 7 * sin(t, -.18)
    p['hip'] = V(0, .40 + .05 * bend, -.23 + up - .04 * sin(t, -.10)); p['hips'] = V(60 - 14 * bend + pitch, 0, 2.5 * sin(t)); p['spine'] = V(10 - 12 * bend, 0, 0); p['chest'] = V(8 - 8 * bend, 0, -3 * sin(t))
    p['neck'] = V(-24 + 14 * bend, 0, 0); p['head'] = V(-38 + 14 * bend - pitch, 0, 0); p['jaw'] = np.array([4. + 5 * bend]); p['tail'] = np.array([-34 - 6 * bend, 4 * sin(t)]); p['tip'] = np.array([12 + 14 * sin(t, .15), 6 * sin(t)])
    p['free'] = np.array([1.])
    for k, a, b in (('L', 0, .53), ('R', .07, .46)):
        y, z, heel, toe = step(t - a, RUN_DUTY, RUN_FRONT, RUN_BACK, .24); p['foot' + k] = V(.17, .36 + y, z); p['heel' + k] = V(heel + 8, toe * 1.4, 4); p['knee' + k] = V(.25, -1, .1)
        y, z, heel, toe = step(t - b, RUN_DUTY, RUN_FRONT, RUN_BACK, .27); x = ((t - b) % 1 - RUN_DUTY) / (1 - RUN_DUTY); fold = math.sin(math.pi * x) ** 1.0 if x > 0 else 0.
        down = 1 - smooth(0, .18, fold); p['hand' + k] = V(.21, -.36 + y, z + .075 + .012 * heel * .1 * down + .16 * fold); p['point' + k] = V(0, -1 + 1.0 * fold, -.16 - .75 * fold); p['palm' + k] = V(0, .45 * fold, -1 + .6 * fold); p['curl' + k] = np.array([-10 + 40 * fold, -12 + 48 * fold]); p['pole' + k] = V(.45, 1, .25)
    return p


def clips():
    """name -> (frames, pose at a frame)."""
    P = lambda **k: full(k, STAND); out = {'idle': (60, lambda f: idle(f / 60)), 'walk': (28, lambda f: walk(f / 28)), 'run': (16, lambda f: run(f / 16))}
    keyed = lambda name, keys: out.__setitem__(name, (keys[-1][0], lambda f: between(keys, f)))
    # Claw: 0.37 s. The arm is back by frame 3, through by 6: the blow lands on frame 5.
    blow = [(0, STAND),
            (3, P(hip=(.02, .10, -.12), hips=(8, -14, 0), spine=(2, -14, 0), chest=(0, -30, -10), neck=(-2, 26, 0), head=(-10, 26, 0), jaw=(12,), handR=(.72, .12, 1.96), pointR=(.35, .15, .95), palmR=(.1, -1, .15), curlR=(-12, 26), poleR=(1, .5, -.2),
                  handL=(.42, -.44, 1.12), pointL=(0, -.8, -.6), palmL=(-.8, 0, -.4), footL=(.26, -.22, .055), footR=(.28, .16, .055), heelR=(14, 0, 14), tail=(-4, -14), tip=(0, -16))),
            (5, P(hip=(-.02, -.10, -.17), hips=(20, 12, 0), spine=(12, 14, 0), chest=(16, 24, 8), neck=(-12, -20, 0), head=(-20, -18, 0), jaw=(16,), handR=(.10, -.80, 1.36), pointR=(-.55, -.80, -.35), palmR=(-.55, .35, -.6), curlR=(18, 34), poleR=(1, .2, .5),
                  handL=(.56, .06, 1.02), pointL=(.3, -.1, -.95), footL=(.26, -.34, .055), footR=(.28, .18, .055), heelR=(30, 0, 14), tail=(0, 14), tip=(0, 18))),
            (7, P(hip=(-.03, -.10, -.18), hips=(22, 18, 0), spine=(12, 18, 0), chest=(18, 32, 10), neck=(-12, -28, 0), head=(-20, -26, 0), jaw=(10,), handR=(-.22, -.50, 1.10), pointR=(-.75, -.35, -.6), palmR=(-.4, .8, -.3), curlR=(26, 40), poleR=(1, -.2, .4),
                  handL=(.58, .10, .98), pointL=(.3, 0, -.95), footL=(.26, -.34, .055), footR=(.28, .18, .055), heelR=(26, 0, 14), tail=(0, 10), tip=(0, 22))),
            (11, STAND)]
    keyed('attack', blow); keyed('attack2', [(0, STAND)] + [(f, mirrored(p)) for f, p in blow[1:-1]] + [(11, STAND)])
    # Leap: off the ground on frame 3, down on 15 (0.4 s in the air), up again by 24. It rises in the clip; the game moves it along.
    keyed('special', [(0, STAND),
        (2, P(hip=(0, .06, -.32), hips=(34, 0, 0), spine=(14, 0, 0), chest=(12, 0, 0), neck=(-20, 0, 0), head=(-30, 0, 0), hand=(.52, .26, .98), point=(.3, .6, -.75), palm=(-.8, 0, -.5), foot=(.27, -.02, .055), heel=(2, 0, 12))),
        (4, P(hip=(0, -.12, .14), hips=(34, 0, 0), spine=(2, 0, 0), chest=(-6, 0, 0), neck=(-14, 0, 0), head=(-14, 0, 0), jaw=(8,), hand=(.52, -.46, 1.72), point=(.25, -.5, .8), palm=(-.2, -1, 0), curl=(-6, 20), footL=(.24, .30, .22), footR=(.24, .42, .15), heel=(62, 12, 6), tail=(-14, 0), tip=(-20, 0))),
        (9, P(hip=(0, -.10, .62), hips=(46, 0, 0), spine=(2, 0, 0), chest=(-10, 0, 0), neck=(-20, 0, 0), head=(-20, 0, 0), jaw=(18,), hand=(.62, -.42, 2.02), point=(.35, -.35, .9), palm=(-.1, -1, .2), curl=(-14, 24), pole=(1, .5, 0), footL=(.27, .10, .86), footR=(.25, .42, .72), heelL=(50, 30, 10), heelR=(70, 40, 6), tail=(-22, 0), tip=(-10, 0))),
        (13, P(hip=(0, -.06, .18), hips=(40, 0, 0), spine=(12, 0, 0), chest=(12, 0, 0), neck=(-22, 0, 0), head=(-30, 0, 0), jaw=(16,), hand=(.40, -.78, 1.60), point=(0, -.95, -.25), palm=(-.1, -.25, -1), curl=(6, 30), footL=(.27, -.26, .30), footR=(.27, -.06, .26), heel=(10, -10, 12), tail=(-30, 0), tip=(-24, 0))),
        (15, P(hip=(0, .08, -.42), hips=(52, 0, 0), spine=(16, 0, 0), chest=(14, 0, 0), neck=(-30, 0, 0), head=(-34, 0, 0), jaw=(10,), free=(1,), hand=(.40, -.62, .155), point=(.15, -1, -.12), palm=(0, 0, -1), curl=(-12, -8), pole=(1, .6, .4), footL=(.29, -.20, .055), footR=(.29, .04, .055), heel=(4, 0, 16), tail=(-10, 0), tip=(-30, 0))),
        (18, P(hip=(0, .08, -.40), hips=(50, 0, 0), spine=(16, 0, 0), chest=(14, 0, 0), neck=(-32, 0, 0), head=(-36, 0, 0), jaw=(16,), free=(1,), hand=(.40, -.62, .155), point=(.15, -1, -.12), palm=(0, 0, -1), curl=(-12, -8), pole=(1, .6, .4), footL=(.29, -.20, .055), footR=(.29, .04, .055), heel=(6, 0, 16), tail=(-6, 0), tip=(4, 0))),
        (25, STAND)])
    keyed('hit', [(0, STAND),
        (3, P(hip=(.03, .20, -.13), hips=(-4, 10, 0), spine=(-8, 10, 0), chest=(-10, 16, 8), neck=(6, 8, 0), head=(-14, 22, 14), jaw=(20,), handL=(.62, -.06, 1.24), handR=(.58, -.42, 1.20), point=(.4, -.6, -.5), curl=(-8, 30), footR=(.28, .30, .055), heelR=(24, 0, 14), tail=(10, 16), tip=(6, 14))),
        (10, STAND)])
    fall = [(0, STAND),
        (4, P(hip=(.02, .18, -.12), hips=(-10, 8, 0), spine=(-14, 6, 0), chest=(-14, 10, 6), neck=(4, 0, 0), head=(-26, 12, 10), jaw=(22,), handL=(.74, -.05, 1.36), handR=(.70, -.20, 1.44), point=(.7, -.4, -.2), curl=(-14, 20), footR=(.28, .30, .055), heelR=(24, 0, 14))),
        (12, P(hip=(0, .10, -.46), hips=(20, 4, 0), spine=(14, 0, 0), chest=(14, 0, 4), neck=(8, 0, 0), head=(10, 8, 8), jaw=(8,), hand=(.46, -.22, 1.02), foot=(.26, .32, .06), heel=(62, 0, 6), knee=(.1, -1, -.4), tail=(8, 0), tip=(6, 0))),
        (15, P(hip=(0, .06, -.52), hips=(28, 4, 0), spine=(18, 0, 0), chest=(18, 4, 6), neck=(12, 0, 0), head=(10, 8, 8), jaw=(6,), free=(.5,), hand=(.48, -.46, .80), point=(.1, -.8, -.5), palm=(-.4, .1, -.8), foot=(.26, .42, .06), heel=(76, 10, 6), knee=(.1, -1, -.6), tail=(4, 0), tip=(6, 0))),
        (22, P(hip=(.02, .08, -.83), hips=(68, 0, 6), spine=(3, 0, 0), chest=(0, 4, 4), neck=(-36, 14, 0), head=(-30, 34, 0), jaw=(8,), free=(1,), handL=(.62, -.88, .11), handR=(.52, -.34, .11), pointL=(.4, -1, .02), pointR=(.5, -.8, .02), palm=(0, 0, -1), curl=(-8, -10), pole=(1, .3, .5), footL=(.24, .98, .10), footR=(.34, .84, .10), heel=(116, 150, 14), knee=(.6, -.6, .2), tail=(-16, 8), tip=(-8, 14))),
        (25, P(hip=(.02, .08, -.80), hips=(66, 0, 6), spine=(3, 0, 0), chest=(-2, 4, 4), neck=(-42, 14, 0), head=(-34, 34, 0), jaw=(10,), free=(1,), handL=(.62, -.88, .13), handR=(.52, -.34, .13), pointL=(.4, -1, .02), pointR=(.5, -.8, .02), palm=(0, 0, -1), curl=(-8, -10), pole=(1, .3, .5), footL=(.24, .98, .11), footR=(.34, .84, .11), heel=(116, 150, 14), knee=(.6, -.6, .2), tail=(-10, 8), tip=(-16, 14))),
        (30, P(hip=(.02, .08, -.84), hips=(68, 0, 6), spine=(3, 0, 0), chest=(0, 4, 4), neck=(-34, 16, 0), head=(-30, 36, 0), jaw=(12,), free=(1,), handL=(.62, -.88, .10), handR=(.52, -.34, .10), pointL=(.4, -1, .02), pointR=(.5, -.8, .02), palm=(0, 0, -1), curl=(-4, -4), pole=(1, .3, .5), footL=(.24, .98, .10), footR=(.34, .84, .10), heel=(116, 150, 14), knee=(.6, -.6, .2), tail=(-18, 8), tip=(-8, 14)))]
    # Between the knees and the chest landing the feet roll over their toes: they need the height.
    a, b = fall[3][1], fall[4][1]; over = {k: (a[k] + b[k]) / 2 for k in a}; over['footL'][2] = over['footR'][2] = .24; fall.insert(4, (18, over)); keyed('die', fall)
    return out


def animate(o):
    from mathutils import Matrix
    M0 = {b.name: np.array(b.matrix_local) for b in o.data.bones}; o.animation_data_create()
    for pb in o.pose.bones: pb.rotation_mode = 'QUATERNION'
    for name, (n, pose) in clips().items():
        act = bpy.data.actions.new(name); act.use_fake_user = True; o.animation_data.action = act; last = {}; low = 9
        for f in range(n + 1):
            D, H = solve(pose(f)); M = {'root': M0['root']}
            for b, h0, _, parent in BONES:
                m = np.eye(4); m[:3, :3] = D[b] @ M0[b][:3, :3]; m[:3, 3] = H[b] * SIZE; M[b] = m
                basis = Matrix(np.linalg.inv(M[parent] @ np.linalg.inv(M0[parent]) @ M0[b]) @ m); q = basis.to_quaternion(); pb = o.pose.bones[b]
                if b in last and q.dot(last[b]) < 0: q.negate()
                last[b] = q; pb.rotation_quaternion = q; pb.keyframe_insert('rotation_quaternion', frame=f)
                if b == 'hips': pb.location = basis.to_translation(); pb.keyframe_insert('location', frame=f)
    o.animation_data.action = bpy.data.actions['idle']


# ── All of it ──────────────────────────────────────────────────────────────────────────────────────────────────────────
def build(draft=False, tris=5200):
    bpy.ops.wm.read_factory_settings(use_empty=True); bpy.context.scene.render.fps = FPS
    if not bpy.context.scene.world: bpy.context.scene.world = bpy.data.worlds.new('w')
    v, f = surface(.010); v = snap(v); print(f'surface: {len(v)} points', flush=True)
    low = mesh(NAME, v, f); n = sum(len(q.vertices) - 2 for q in low.data.polygons); apply(low, 'DECIMATE', ratio=tris / n, use_collapse_triangulate=True)
    way = grad(lambda q: np.minimum(*field(q)), v); print(f'body {sum(len(q.vertices) - 2 for q in low.data.polygons)} triangles', flush=True)
    if not draft:
        from forge import bake as fb
        S = 1024; fb.unwrap(low, S, 4); u = low.data.uv_layers.active.data; a = np.empty(len(u) * 2, np.float32); u.foreach_get('uv', a); a = a.reshape(-1, 2); a[:, 1] = STRIP * 1.05 + a[:, 1] * (1 - STRIP * 1.05); u.foreach_set('uv', a.ravel())
        high = mesh('high', v, f); apply(high, 'SUBSURF', subdivision_type='SIMPLE', levels=1); hp = snap(coords(high.data), 2); high.data.vertices.foreach_set('co', hp.ravel()); high.data.update()
        col, rough = paint(high); print('painted', flush=True); res = bake(low, high, col, rough, S * 2); bpy.data.objects.remove(high)
        res = {k: halve(x) for k, x in res.items()}; sc, sh, sr, sg = strip_tiles(S); n = sc.shape[0]
        ao = res['AO'][..., 0]; c = res['col'] * (.45 + .55 * ao[..., None]); c[:n] = sc; nm = res['NORMAL']; gy, gx = np.gradient(sh * 5); t = np.stack([-gx, -gy, np.ones_like(gx)], -1); nm[:n] = t / np.linalg.norm(t, axis=-1, keepdims=True) * .5 + .5
        orm = np.stack([ao, res['rgh'][..., 0], ao * 0], -1); orm[:n] = np.stack([sr * 0 + 1, sr, sr * 0], -1); glow = np.zeros((S, S, 3)); glow[:n] = sg
        mat = material(picture(NAME + '_color', c, False), picture(NAME + '_orm', halve(orm)), picture(NAME + '_normal', nm), picture(NAME + '_emit', halve(halve(glow)), False))
    else:
        mat = bpy.data.materials.new(NAME)
        if not low.data.uv_layers: low.data.uv_layers.new(name='UVMap')
    small = low.copy(); small.data = low.data.copy(); small.name = NAME + '_lod1'; bpy.context.scene.collection.objects.link(small); apply(small, 'DECIMATE', ratio=1750 / tris, use_collapse_triangulate=True)
    o = rig()
    for body, light in ((low, False), (small, True)): wear(body, dress(v, way, light), mat, o)
    animate(o); return low, small, o


def wear(body, bits, mat, o):
    """Join the loose pieces to the skin and hang it all on the bones."""
    W, _, _ = weigh(coords(body.data)); extra = mesh('bits', np.array(bits.v), bits.f, True); uv = extra.data.uv_layers.new(name='UVMap'); loops = np.empty(len(extra.data.loops), np.int32); extra.data.loops.foreach_get('vertex_index', loops); uv.data.foreach_set('uv', np.array(bits.uv, np.float32)[loops].ravel())
    for x in (body, extra): x.data.materials.clear(); x.data.materials.append(mat)
    W = np.concatenate([W, np.array(bits.w)]); pick(extra, body); bpy.ops.object.join()
    for i, (b, *_) in enumerate(BONES):
        g = body.vertex_groups.new(name=b)
        for k in np.nonzero(W[:, i] > 0)[0]: g.add([int(k)], float(W[k, i]), 'REPLACE')
    body.data.vertices.foreach_set('co', (coords(body.data) * SIZE).ravel()); body.data.update()
    own = coords(body.data, key='normal'); lit = np.array(bits.n); k = len(own) - len(lit); hair = np.linalg.norm(lit, axis=1) > 0; own[k:][hair] = own[k:][hair] * .8 + lit[hair]
    body.data.normals_split_custom_set_from_vertices((own / np.linalg.norm(own, axis=1, keepdims=True)).tolist())
    body.parent = o; m = body.modifiers.new('rig', 'ARMATURE'); m.object = o


def ground(low, o):
    """How far each clip digs under or floats over the street, and how tall it stands: numbers to check the poses by."""
    for name, (n, _) in clips().items():
        o.animation_data.action = bpy.data.actions[name]; lo, hi = [], []; under = []
        for f in range(0, n + 1, 2):
            bpy.context.scene.frame_set(f); e = low.evaluated_get(bpy.context.evaluated_depsgraph_get()); z = coords(e.to_mesh())[:, 2]; i = int(z.argmin()); lo.append(z.min())
            if lo[-1] < -.03: under.append(f'{f}: {lo[-1]:.2f} {low.vertex_groups[max(low.data.vertices[i].groups, key=lambda g: g.weight).group].name}')
            hi.append(z.max()); e.to_mesh_clear()
        print(f'  {name}: lowest {min(lo):.3f}..{max(lo):.3f}, highest {min(hi):.2f}..{max(hi):.2f}', *under)
    o.animation_data.action = bpy.data.actions['idle']


def still(path):
    """Only the hips move; every other bone only turns. Blender writes where each stands into every clip all the same."""
    raw = open(path, 'rb').read(); n = struct.unpack_from('<I', raw, 12)[0]; doc = json.loads(raw[20:20 + n]); hips = next(i for i, x in enumerate(doc['nodes']) if x.get('name') == 'hips')
    for a in doc['animations']:
        keep = [c for c in a['channels'] if c['target']['path'] == 'rotation' or (c['target']['path'] == 'translation' and c['target']['node'] == hips)]
        a['samplers'] = [a['samplers'][c['sampler']] for c in keep]; a['channels'] = [{**c, 'sampler': i} for i, c in enumerate(keep)]
    js = json.dumps(doc, separators=(',', ':')).encode(); js += b' ' * (-len(js) % 4); rest = raw[20 + n:]
    open(path, 'wb').write(struct.pack('<III', 0x46546C67, 2, 20 + len(js) + len(rest)) + struct.pack('<II', len(js), 0x4E4F534A) + js + rest)


def main(argv):
    draft = '--draft' in argv; keep = next((a.split('=', 1)[1] for a in argv if a.startswith('--keep=')), None)
    low, small, o = build(draft); ground(low, o)
    if keep: bpy.ops.wm.save_as_mainfile(filepath=os.path.join(keep, NAME + ('_draft' if draft else '') + '.blend'))
    if draft: return
    import forge.export as ex
    import forge.lod as lod
    path = os.path.join(OUT, NAME + '.glb'); l1 = path[:-4] + '_lod1.glb'
    for q, body in ((path, low), (l1, small)): ex.glb(q, [o, body]); still(q); lod._run(['prune', q, q, '--keep-leaves', 'true'])
    # LOD1: a third of the triangles and half the maps, every clip kept (phones draw only this one). Not lod.py's simplifier: it ate the mane and the eyes.
    lod._run(['resize', l1, l1, '--width', '512', '--height', '512'])
    for q in (path, l1):
        for step_ in (['webp', '--quality', '80', '--slots', '!normal*'], ['webp', '--quality', '55', '--slots', 'normal*'], ['meshopt']):        # fur hides what a coarser normal map loses, and it is the biggest file
            r = subprocess.run([*lod.CLI, step_[0], q, q + '.tmp.glb', *step_[1:]], capture_output=True, text=True)
            if r.returncode: raise RuntimeError(r.stderr or r.stdout)
            os.replace(q + '.tmp.glb', q)
        print(f'{os.path.basename(q)}: {lod.tris(q)} triangles, {os.path.getsize(q) // 1024} KB')


if __name__ == '__main__':
    main(sys.argv[1:])
