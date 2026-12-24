"""The Spider a soldier can turn into (docs/warfare/design/creature-forms.md): sculpted, painted and keyed here from nothing.

    python form_spider.py <out.glb>          writes out.glb and out_lod1.glb

The free spiders found on OpenGameArt were 222 and 2,086 triangles without a usable walk, so none of them is in it. Every part
is a loft with its own patch of the map, painted from where each texel sits on the body, so there are no seams to hide.
Legs are solved, not posed: a foot on the ground moves back at one speed until it lifts, so it never slides.
"""
import os
import sys

import bpy
import numpy as np
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from form_spider_kit import Clips, ease, fbm, material, mix, noise, rgb, rig, ship, smooth, spread, turn  # noqa: E402

OUT = os.path.abspath(sys.argv[-1])
SIZE = 1024
bpy.ops.wm.read_factory_settings(use_empty=True)
rng = np.random.default_rng(8)

# ── The body, metres, facing -Y ────────────────────────────────────────────
THORAX, WAIST = (0, -.30, .70), (0, .02, .74)
# Where each left leg leaves the body and where it stands: 2.2 m from foot to foot, feet well out, so eight legs read from above.
HIPS = [(.17, -.50, .66), (.21, -.37, .66), (.21, -.22, .66), (.17, -.09, .66)]
FEET = [(.68, -1.28, 0), (1.06, -.70, 0), (1.08, .22, 0), (.80, .98, 0)]
# Coxa, femur, shin, foot. The knees stand above the back, as a house spider's do.
LONG = [(.10, .66, .62, .50), (.10, .62, .58, .48), (.10, .60, .56, .46), (.10, .66, .62, .50)]
SIDES = (('L', 1), ('R', -1))
LEGS = [(i, s, k) for i in range(4) for s, k in SIDES]

HAIR, HAIR2, SHELL, BONE = rgb('1d1712'), rgb('5a4632'), rgb('120e0d'), rgb('b9ad8a')
BAND, GREEN, GLOW, GUM = rgb('8a6a3c'), rgb('5f7a22'), rgb('a6ff2e'), rgb('3a1512')


# ── Lofts ──────────────────────────────────────────────────────────────────
# A loft: around(u 0..1, belly to back to belly), along(v 0..1) -> a point. It gets a grid of faces and one patch of the map.

def egg(centre, half, tilt, top=1.0, waist=.5, tail=1.0):
    """An egg on its side: `half` (x, y, z), thicker toward the end by `waist`."""
    M = turn('X', tilt, centre) @ Matrix.Translation(centre)
    M = np.array(M)

    def f(u, v):
        a, b = u * 2 * np.pi, np.clip(v, 0, 1) * np.pi
        r = np.sin(b) ** .85 * (1 + waist * (np.clip(v, 0, 1) - .5))
        x, y = -np.sin(a) * r * half[0], -np.cos(b) * half[1] * np.where(v > .5, tail, 1)
        z = -np.cos(a) * r * half[2]
        z = np.where(z > 0, z * top, z)
        p = np.stack([x, y, z, np.ones_like(x)], -1) @ M.T
        return p[..., :3]
    return f


CAP = .045          # the share of a limb that rounds off at each end


def tube(path, radius):
    """A limb along `path` (points), round it `radius(v)`; +z-most side is u = .5."""
    path = np.asarray(path, float)
    d = np.r_[0, np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))]
    d /= d[-1]

    def f(u, v):
        t = np.clip(v, 0, 1)
        c = np.stack([np.interp(t, d, path[:, i]) for i in range(3)], -1)
        e = 1e-2
        tan = np.stack([np.interp(np.clip(t + e, 0, 1), d, path[:, i]) - np.interp(np.clip(t - e, 0, 1), d, path[:, i]) for i in range(3)], -1)
        tan /= np.linalg.norm(tan, axis=-1, keepdims=True) + 1e-9
        side = np.cross(tan, [0, 0, 1.0])
        flat = np.linalg.norm(side, axis=-1, keepdims=True) < .05
        side = np.where(flat, [1.0, 0, 0], side)
        side /= np.linalg.norm(side, axis=-1, keepdims=True)
        up = np.cross(side, tan)
        a = u * 2 * np.pi
        r = (radius(t) * np.sqrt(np.clip(np.minimum(t, 1 - t) / CAP, 0, 1)))[..., None]
        return c + (-np.sin(a)[..., None] * side - np.cos(a)[..., None] * up) * r
    return f


V, F, UV, WHO = [], [], [], []       # points, faces, a uv per corner, the bone each point hangs on (or two and a share)


def rect(patch, u, v):
    """Patch (x, y, w, h) in texels; u, v 0..1 across it, 4 texels of margin."""
    x, y, w, h = patch
    return (x + 4 + u * (w - 8)) / SIZE, (y + 4 + v * (h - 8)) / SIZE


def grid(f, patch, bone, nu, nv, limb=False):
    """Faces for a loft; a `limb` gets a ring close to each end, so the end is round."""
    rows = np.r_[0, np.linspace(CAP, 1 - CAP, nv - 1), 1] if limb else np.arange(nv + 1) / nv
    u, v = np.meshgrid(np.arange(nu + 1) / nu, rows)
    p = f(u, v)
    base = len(V)
    # The seam is one column of points used twice: shared points, two uvs.
    for j in range(nv + 1):
        for i in range(nu):
            V.append(p[j, i])
            WHO.append(bone)
    for j in range(nv):
        for i in range(nu):
            q = [(j, i), (j, i + 1), (j + 1, i + 1), (j + 1, i)]
            at = [base + a * nu + b % nu for a, b in q]
            uv = [rect(patch, b / nu, rows[a]) for a, b in q]
            pts = [tuple(np.round(V[a], 6)) for a in at]
            keep = [k for k in range(4) if pts[k] not in pts[:k]]       # the poles: triangles
            if len(keep) < 3:
                continue
            at, uv = [at[k] for k in keep], [uv[k] for k in keep]
            F.append(at); UV.append(uv)


def spike(at, way, long, thick, bone, patch):
    """A stiff hair: three faces."""
    at, way = np.asarray(at, float), np.asarray(way, float)
    way = way / np.linalg.norm(way)
    a = np.cross(way, [.3, .5, .8]); a /= np.linalg.norm(a)
    b = np.cross(way, a)
    base = len(V)
    for k in range(3):
        c = k * 2 * np.pi / 3
        V.append(at - way * .015 + (a * np.cos(c) + b * np.sin(c)) * thick); WHO.append(bone)
    V.append(at + way * long); WHO.append(bone)
    for k in range(3):
        F.append([base + k, base + (k + 1) % 3, base + 3])
        UV.append([rect(patch, .1, 0), rect(patch, .9, 0), rect(patch, .5, 1)])


P = {'abdomen': (0, 384, 640, 640), 'thorax': (640, 512, 384, 512), 'femur': (0, 0, 256, 384), 'shin': (256, 0, 256, 384), 'foot': (512, 0, 160, 384),
     'coxa': (672, 0, 128, 192), 'palp': (672, 192, 128, 192), 'jaw': (800, 0, 224, 192), 'fang': (800, 192, 96, 192), 'eye': (896, 192, 128, 128), 'hair': (896, 320, 64, 64)}

abdomen = egg((0, .60, .90), (.43, .60, .40), 14, top=1.0, waist=.45, tail=.92)
thorax = egg(THORAX, (.25, .36, .17), -4, top=1.05, waist=-.35)
grid(abdomen, P['abdomen'], 'abdomen', 30, 22)
grid(thorax, P['thorax'], 'hips', 24, 16)

PARTS = {}
SHAPE = {
    'coxa': lambda t: .058 * (.75 + .5 * np.sin(np.pi * t) ** .7),
    'femur': lambda t: .076 * (.55 + .55 * np.sin(np.pi * np.clip(t * .92 + .06, 0, 1)) ** .6),
    'shin': lambda t: .060 * (.62 + .5 * np.exp(-((t - .14) / .16) ** 2) + .28 * np.sin(np.pi * t) - .12 * t),
    'foot': lambda t: .034 * (1.05 - .92 * t ** 1.5) + .010 * np.exp(-((t - .04) / .05) ** 2),
}
NAMES = ('coxa', 'femur', 'shin', 'foot')


def reach(hip, foot, long, lean=.24):
    """Where a leg's joints are: out toward the foot, up to the knee, down again. Everything in the body's own space."""
    hip, foot = Vector(hip), Vector(foot)
    flat = Vector((foot.x - hip.x, foot.y - hip.y, 0))
    out = flat.normalized() if flat.length > 1e-4 else Vector((1, 0, 0))
    up = Vector((0, 0, 1))
    c, a, b, d = long
    k0 = hip + (out * .95 + up * .3).normalized() * c
    for _ in range(12):                                     # too far for the shin to stand: the foot leans until it fits
        ankle = foot + (up * np.sqrt(1 - lean * lean) - out * lean) * d
        far = (ankle - k0).length
        if far < (a + b) * .985 or lean > .95:
            break
        lean += .06
    far = min(max(far, abs(a - b) + .02), (a + b) * .995)
    line = (ankle - k0).normalized()
    along = (a * a - b * b + far * far) / (2 * far)
    high = np.sqrt(max(a * a - along * along, 0))
    side = out.cross(up).normalized()
    bend = side.cross(line)
    if bend.z < 0:
        bend.negate()
    knee = k0 + line * along + bend.normalized() * high
    return [hip, k0, knee, k0 + line * far, foot], side


def frame(a, b, side):
    """A bone's matrix: Y down the bone, X out of the leg's plane."""
    y = (b - a).normalized()
    x = (side - y * side.dot(y)).normalized()
    m = Matrix((x, y, x.cross(y))).transposed().to_4x4()
    m.translation = a
    return m


bones = [('root', None, (0, 0, 0), (0, 0, .2), None), ('hips', 'root', THORAX, (0, -.55, .70), (1, 0, 0)), ('abdomen', 'hips', WAIST, (0, 1.1, .95), (1, 0, 0))]
STAND = {}
for i, s, k in LEGS:
    flip = lambda p: (p[0] * k, p[1], p[2])
    joints, side = reach(flip(HIPS[i]), flip(FEET[i]), LONG[i])
    STAND[i, s] = joints
    for n, name in enumerate(NAMES):
        b = f'leg{i + 1}_{name}.{s}'
        bones.append((b, 'hips' if n == 0 else f'leg{i + 1}_{NAMES[n - 1]}.{s}', joints[n], joints[n + 1], side))
        # Each length runs a little into the next: a jointed shell, so nothing ever pinches.
        a, z = np.array(joints[n]), np.array(joints[n + 1])
        way = (z - a) / np.linalg.norm(z - a)
        if name == 'coxa':
            a, z = a - way * .05, z + way * .03
        elif name != 'foot':
            a, z = a - way * .015, z + way * .02
        sag = np.array([0, 0, .035 if name == 'femur' else .0])
        f = tube([a, (a + z) / 2 + sag, z] if name != 'foot' else [a, a + (z - a) * .5 + np.array([0, 0, .015]), z], SHAPE[name])
        grid(f, P[name], b, {'coxa': 8, 'femur': 10, 'shin': 10, 'foot': 7}[name], {'coxa': 5, 'femur': 9, 'shin': 9, 'foot': 7}[name], True)
        if (i, s) == (1, 'L'):
            PARTS[name] = f
        if name == 'coxa':
            continue
        for _ in range({'femur': 11, 'shin': 12, 'foot': 6}[name]):
            v, u = rng.uniform(.08, .9), rng.uniform(.12, .88)
            p = f(np.array(u), np.array(v)); c = a + (z - a) * v + sag * np.sin(np.pi * v)
            spike(p, (p - c) / np.linalg.norm(p - c) + way * .7, rng.uniform(.05, .11) * (1 if name != 'foot' else .6), .0075, b, P['hair'])

# The hump of the back is thick with hair, longest at the rim, so the outline is never a clean egg.
for _ in range(190):
    u, v = rng.uniform(.1, .9), rng.uniform(.12, .97)
    p = abdomen(np.array(u), np.array(v))
    out = p - np.array([0, .60, .90])
    if abs(u - .5) < .16 and .18 < v < .8:            # not over the skull
        continue
    spike(p, out / np.linalg.norm(out) + np.array([0, .8, .1]), rng.uniform(.07, .16), .009, 'abdomen', P['hair'])
for _ in range(50):
    u, v = rng.uniform(.2, .8), rng.uniform(.25, .95)
    p = thorax(np.array(u), np.array(v)); out = p - np.array(THORAX)
    spike(p, out / np.linalg.norm(out) + np.array([0, .5, .3]), rng.uniform(.04, .09), .007, 'hips', P['hair'])

for s, k in SIDES:
    X = lambda x, y, z: np.array([x * k, y, z])
    # Jaws like two fists, and the fangs under them.
    jaw = tube([X(.055, -.56, .72), X(.075, -.70, .70), X(.075, -.80, .60)], lambda t: .072 * np.sin(np.pi * np.clip(t * .8 + .15, 0, 1)) ** .6)
    fang = tube([X(.078, -.79, .60), X(.088, -.88, .49), X(.070, -.86, .36), X(.040, -.78, .28)], lambda t: .034 * (1 - t) ** .75 + .001)
    palp = tube([X(.13, -.56, .66), X(.21, -.76, .80), X(.20, -.95, .70), X(.16, -1.02, .52)], lambda t: .030 * (.8 + .5 * smooth(.6, .9, t)) * (1 - .9 * smooth(.93, 1, t)))
    bones += [(f'jaw.{s}', 'hips', tuple(X(.055, -.56, .72)), tuple(X(.075, -.80, .60)), (1, 0, 0)), (f'palp.{s}', 'hips', tuple(X(.13, -.56, .66)), tuple(X(.21, -.76, .80)), (1, 0, 0))]
    grid(jaw, P['jaw'], f'jaw.{s}', 12, 8, True); grid(fang, P['fang'], f'jaw.{s}', 7, 9, True); grid(palp, P['palp'], f'palp.{s}', 7, 12, True)
    if s == 'L':
        PARTS.update(jaw=jaw, fang=fang, palp=palp)
    # Eight eyes: two great ones in front, the rest up the brow where the game's camera sees them.
    for x, y, z, r in ((.052, -.625, .795, .044), (.125, -.575, .800, .030), (.062, -.545, .850, .030), (.135, -.485, .838, .022)):
        grid(egg(X(x, y, z), (r, r, r), 0, waist=0), P['eye'], 'hips', 8, 5)

# ── Paint ──────────────────────────────────────────────────────────────────
colour, glow, rough, known = np.zeros((SIZE, SIZE, 3)), np.zeros((SIZE, SIZE, 3)), np.full((SIZE, SIZE), .8), np.zeros((SIZE, SIZE), bool)
normal = np.zeros((SIZE, SIZE, 3)); normal[:] = (.5, .5, 1)


def paint(name, f, how):
    """`how(p, u, v)` -> colour, glow, roughness, height (m). The normal map comes from the height."""
    x, y, w, h = P[name]
    u, v = np.meshgrid((np.arange(w) + .5 - 4) / (w - 8), (np.arange(h) + .5 - 4) / (h - 8))
    p = f(u % 1, np.clip(v, 0, 1)) if f else np.stack([u, v, 0 * u], -1)
    c, g, r, d = how(p, u % 1, np.clip(v, 0, 1))
    box = np.s_[y:y + h, x:x + w]
    colour[box], glow[box], rough[box], known[box] = np.clip(c, 0, 1), np.clip(g, 0, 1), r, True
    if f:
        run = lambda a, ax: np.gradient(a, axis=ax)
        pu, pv = np.linalg.norm(run(p, 1), axis=-1), np.linalg.norm(run(p, 0), axis=-1)
        n = np.stack([-run(d, 1) / np.maximum(pu, 6e-4), -run(d, 0) / np.maximum(pv, 6e-4), np.ones_like(d)], -1)
        n[..., :2] = np.clip(n[..., :2], -1.6, 1.6)
        n /= np.linalg.norm(n, axis=-1, keepdims=True)
        normal[box] = n * .5 + .5


def fur(p, u, v, turns, seed):
    """Combed hair: noise drawn out along the limb. 0..1, bright at the tips."""
    q = np.stack([np.cos(u * 2 * np.pi) * turns, np.sin(u * 2 * np.pi) * turns, v * turns * .55], -1)
    q = q + (fbm(p, 9, seed + 5)[..., None] - .5) * 1.6
    return .6 * noise(q, 1, seed) + .4 * noise(q, 2.1, seed + 1)


def cracks(p, scale, seed):
    """Lines where two noises cross zero: veins."""
    return 1 - np.minimum(np.abs(fbm(p, scale, seed, 3) - .5), np.abs(fbm(p, scale * 1.3, seed + 9, 3) - .5)) * 2


def skull(a, b):
    """A skull seen from above, in its own units: a across (-1..1), b up (-1 jaw, 1 crown). Bone and holes, 0..1 each."""
    soft = lambda d, w=.05: smooth(w, -w, d)
    a = np.abs(a)
    crown = np.hypot(a / .78, (b - .32) / .66) - 1
    cheek = np.hypot(a / .60, (b + .22) / .34) - 1
    jaw = np.maximum(np.abs(b + .66) - .24, a - .36 - .10 * (b + .66))
    bone = np.maximum(np.maximum(soft(crown), soft(cheek)), soft(jaw))
    eye = np.hypot((a - .34) / .24, (b - .10 + (a - .34) * .35) / .23) - 1
    nose = np.maximum(np.abs(b + .27) - .12, a - .02 - .09 * (-.15 - b) / .24)
    teeth = np.maximum(np.maximum(np.abs(((a * 7.2) % 1) - .5) * -1 + .36, np.abs(b + .66) - .19), a - .36) / 5
    line = np.maximum(np.abs(b + .66) - .022, a - .36)
    return bone, soft(eye), np.maximum(soft(nose), np.maximum(soft(teeth, .02), soft(line, .02)))


def soft_core(a, b):
    """The ember deep in each socket."""
    return np.exp(-(np.hypot((np.abs(a) - .33) / .13, (b - .10) / .12)) ** 2)


def on_abdomen(p, u, v):
    f = fur(p, u, v, 34, 1)
    c = mix(HAIR * .7, HAIR2 * .8, f ** 1.6)
    # Swollen, sick green skin shows at the flanks, between the hair.
    up = np.abs(u - .5) * 2
    sick = smooth(.26, .60, up) * smooth(1.0, .72, up) * smooth(.05, .3, v) * smooth(1, .85, v) * smooth(.36, .62, fbm(p, 5, 3))
    c = mix(c, GREEN * (.45 + .5 * f)[..., None], sick * .85)
    vein = smooth(.955, .992, cracks(p, 4.2, 21)) * smooth(.12, .5, up + .25 * fbm(p, 7, 4)) * smooth(.02, .2, v)
    g = GLOW * (vein * (.25 + .6 * sick))[..., None] + GLOW * (sick * .10)[..., None]
    # The skull, crown toward the tail.
    a, b = p[..., 0] / .30, (v - .46) / .27
    wob = (fbm(p, 14, 6) - .5) * .30
    bone, eye, dark = skull(a + wob, b + wob)
    top = smooth(.62, .5, up)
    worn = smooth(.42, .66, .45 * f + .6 * fbm(p, 9, 8))
    bone = bone * top * (.55 + .45 * worn)
    c = mix(c, (BONE * (.50 + .6 * f)[..., None]) * (1 - .35 * smooth(.45, .7, fbm(p, 16, 12)))[..., None], bone)
    c = mix(c, rgb('0a0806'), np.maximum(eye, dark * .92) * top)
    core = smooth(.25, .75, soft_core(a + wob, b + wob)) * top
    g = g * (1 - bone)[..., None] + GLOW * (core * .75)[..., None]
    tail = smooth(.955, 1, v)                           # the spinneret, where the web comes from
    c = mix(c, GUM, tail); g = g + GLOW * (tail * .25)[..., None]
    return c, g, .78 - .25 * sick, f * .006 + sick * .004 + bone * .004 - np.maximum(eye, dark) * .008 * top


def on_thorax(p, u, v):
    # A bare, dark shell: a groove down the middle and four rays to the legs, hair at the rim.
    x, y = p[..., 0], p[..., 1] - (THORAX[1] + .05)
    ang, r = np.arctan2(y, np.abs(x)), np.hypot(x / .25, y / .36)
    ray = np.max([np.exp(-((ang - a) / .10) ** 2) for a in (-1.1, -.45, .2, .85)], axis=0) * smooth(.15, .4, r)
    f, grain = fur(p, u, v, 26, 3), fbm(p, 30, 5)
    rim = smooth(.62, .95, r)
    c = mix(SHELL + .10 * grain[..., None], HAIR2 * (.35 + .6 * f)[..., None], np.maximum(rim, smooth(.5, .7, np.abs(u - .5) * 2)))
    c = mix(c, BAND * .75, np.exp(-((r - .55) / .10) ** 2) * (1 - ray) * smooth(.45, .3, np.abs(u - .5)) * .45)
    c = c * (1 - .65 * ray)[..., None]
    return c, GLOW * (ray * smooth(.55, .25, r) * smooth(.35, .2, np.abs(u - .5)) * .22)[..., None], .42 + .35 * rim, -ray * .008 + f * .003 * rim + grain * .002


def on_leg(name):
    def how(p, u, v):
        f = fur(p, u, v, {'femur': 16, 'shin': 14, 'foot': 10, 'coxa': 14, 'palp': 10}[name], 7)
        c = mix(HAIR * .75, HAIR2 * .85, f ** 1.5)
        # Pale rings at the joints: they are what makes eight legs countable from above.
        ring = {'femur': smooth(.80, .92, v) + .7 * np.exp(-((v - .42) / .05) ** 2), 'shin': smooth(.12, .03, v) + np.exp(-((v - .55) / .06) ** 2) + smooth(.93, .99, v),
                'foot': np.exp(-((v - .34) / .07) ** 2), 'coxa': 0 * v, 'palp': np.exp(-((v - .55) / .07) ** 2)}[name]
        c = mix(c, BAND * (.55 + .7 * f)[..., None], np.clip(ring, 0, 1) * .8)
        if name in ('foot', 'palp'):
            c = mix(c, SHELL * .6, smooth(.80, .95, v))
        c = c * (.72 + .4 * smooth(.95, .3, np.abs(u - .5) * 2))[..., None]
        return c, 0 * c, .8 - .3 * (v > .85) * (name == 'foot'), f * .0045
    return how


def on_jaw(p, u, v):
    f = fur(p, u, v, 14, 11)
    c = mix(mix(HAIR, GUM * 1.5, smooth(.2, .8, v)), HAIR2, f * .5)
    return c, 0 * c, .55 - .1 * v, f * .003


def on_fang(p, u, v):
    # Pale at the root, black at the point, wet with venom.
    c = mix(BONE * .95, rgb('1a120c'), smooth(.45, .95, v)) * (.8 + .3 * fbm(p, 60, 2))[..., None]
    return c, GLOW * (smooth(.62, .95, v) * .8)[..., None], .25 + 0 * v, 0 * v


def on_eye(p, u, v):
    d = np.minimum(np.hypot((u - .5) * 2.2, (v - .35) * 2.2), 1)      # v 0 looks ahead, u .5 up
    c = mix(rgb('d8ff70'), rgb('1c2a08'), smooth(.2, 1, d))
    return c, GLOW * (1 - .72 * smooth(.25, 1, d))[..., None], .12 + 0 * v, 0 * v


paint('abdomen', abdomen, on_abdomen)
paint('thorax', thorax, on_thorax)
for n in ('coxa', 'femur', 'shin', 'foot', 'palp'):
    paint(n, PARTS[n], on_leg(n))
paint('jaw', PARTS['jaw'], on_jaw); paint('fang', PARTS['fang'], on_fang); paint('eye', None, on_eye)
paint('hair', None, lambda p, u, v: (mix(HAIR * .8, HAIR2 * 1.25, v), 0 * p, .7 + 0 * v, 0 * v))

# ── Mesh, skin, bones ──────────────────────────────────────────────────────
arm = rig('form_spider_rig', bones)
me = bpy.data.meshes.new('form_spider')
me.from_pydata([tuple(p) for p in V], [], F)
uvs = me.uv_layers.new(name='uv')
uvs.data.foreach_set('uv', np.array([c for f in UV for c in f], np.float32).ravel())
me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
body = bpy.data.objects.new('form_spider', me)
bpy.context.collection.objects.link(body)
for b in {b for b in WHO}:
    body.vertex_groups.new(name=b).add([i for i, w in enumerate(WHO) if w == b], 1, 'REPLACE')
bpy.context.view_layer.objects.active = body
body.select_set(True)
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.mesh.delete_loose(); bpy.ops.mesh.normals_make_consistent(inside=False)
bpy.ops.object.mode_set(mode='OBJECT')
body.parent = arm
body.modifiers.new('rig', 'ARMATURE').object = arm
me.materials.append(material('form_spider', spread(colour, known), normal, spread(glow, known), rough, .35))

# ── Clips ──────────────────────────────────────────────────────────────────
clips = Clips(arm)
# Alternating tetrapods: left 1 and 3 with right 2 and 4, then the others.
FIRST = {(i, s): (i % 2 == 0) == (s == 'L') for i, s, _ in LEGS}
REST_BODY = Matrix.Translation(Vector(THORAX))
wave = lambda t, n=1, off=0.0: float(np.sin((t * n + off) * 2 * np.pi))


def pose(move=(0, 0, 0), pitch=0, roll=0, yaw=0, tail=0, tail_side=0, swell=1, jaw=0, palp=0, feet=None, local=None):
    """The body by its move and turns (degrees; pitch up, roll to its left), the legs by where their feet are.
    `feet`: {leg: world point}; `local`: {leg: (point in the body's own space, share)} for legs that hang on the body."""
    B = Matrix.Translation(Vector(move)) @ turn('Z', yaw, THORAX) @ turn('Y', roll, THORAX) @ turn('X', -pitch, THORAX)
    out = {'hips': B @ clips.rest['hips']}
    out['abdomen'] = B @ turn('X', tail, WAIST) @ turn('Z', tail_side, WAIST) @ clips.rest['abdomen'] @ Matrix.Scale(swell, 4)
    inv = B.inverted()
    for i, s, k in LEGS:
        stand = Vector((FEET[i][0] * k, FEET[i][1], 0))
        foot = inv @ Vector(feet[i, s] if feet and (i, s) in feet else stand)
        if local and (i, s) in local:
            to, share = local[i, s]
            foot = foot.lerp(Vector((to[0] * k, to[1], to[2])), share)
        joints, side = reach((HIPS[i][0] * k, *HIPS[i][1:]), foot, LONG[i])
        for n, name in enumerate(NAMES):
            out[f'leg{i + 1}_{name}.{s}'] = B @ frame(joints[n], joints[n + 1], side)
    for s, k in SIDES:
        at = arm.data.bones[f'jaw.{s}'].head_local
        out[f'jaw.{s}'] = B @ turn('Z', k * jaw, at) @ turn('X', -jaw * .9, at) @ clips.rest[f'jaw.{s}']
        at = arm.data.bones[f'palp.{s}'].head_local
        out[f'palp.{s}'] = B @ turn('X', -palp * (1 if s == 'L' else -1), at) @ clips.rest[f'palp.{s}']
    return out


def gait(stride, duty, lift):
    """Feet for one step cycle: `stride` metres back at one speed while down (`duty` of the time), then up and forward."""
    def feet(t):
        out = {}
        for i, s, k in LEGS:
            q = (t + (0 if FIRST[i, s] else .5)) % 1
            x, y, _ = FEET[i]
            if q < duty:
                go, z = q / duty - .5, 0
            else:
                w = (q - duty) / (1 - duty)
                go, z = .5 - float(smooth(0, 1, w)), lift * np.sin(np.pi * w)
            out[i, s] = (x * k, y + go * stride, z)          # facing -Y: the ground runs to +Y
        return out
    return feet


def idle(t):
    # A front leg feels the ground; the back breathes.
    tap = float(ease(t, (.50, 0), (.58, 1), (.66, .45), (.72, 1), (.80, 0)))
    feet = {(0, 'L'): (.68 + .05 * tap, -1.28 - .10 * tap, .30 * tap)}
    return pose((0, 0, .022 * wave(t)), pitch=1.5 * wave(t, 1, .1), roll=1.2 * tap, tail=3 * wave(t, 1, .2), swell=1 + .025 * wave(t, 2), jaw=4 + 4 * wave(t, 2), palp=9 * wave(t, 3), feet=feet)


# Steps: 0.8 m in 0.48 s down is 1.67 m/s; 1.15 m in 0.167 s is 6.9 m/s. A client that scales the clip by true speed over these never slides.
WALK = gait(.80, .6, .20)
RUN = gait(1.15, .5, .26)


def walk(t):
    return pose((.012 * wave(t), 0, .018 * wave(t, 2)), roll=2 * wave(t), yaw=1.5 * wave(t, 1, .25), tail=3 * wave(t, 2, .2), tail_side=3 * wave(t, 1, .4), palp=8 * wave(t, 2), feet=WALK(t))


def run(t):
    return pose((0, -.03, -.05 + .035 * wave(t, 2)), pitch=-3 + 2.5 * wave(t, 2, .2), roll=2.5 * wave(t), yaw=2 * wave(t, 1, .25), tail=6 + 5 * wave(t, 2, .1), tail_side=4 * wave(t, 1, .4), jaw=10, palp=12 * wave(t, 2), feet=RUN(t))


def attack(t):
    # Up on six legs with the fangs open, and down hard as the spit leaves.
    up = float(ease(t, (0, 0), (.32, 1), (.52, -.35), (1, 0)))
    y = float(ease(t, (0, 0), (.32, .10), (.52, -.16), (1, 0)))
    high = max(up, 0)
    feet = {(0, s): (.60 * k, -1.28 - .18 * high, .95 * high) for s, k in SIDES}
    feet.update({(1, s): (1.02 * k, -.78 - .12 * high, .42 * high) for s, k in SIDES})
    return pose((0, y, .13 * up), pitch=27 * up, tail=-14 * up, jaw=float(ease(t, (0, 4), (.25, 30), (.6, 26), (1, 4))), palp=0, feet=feet)


def special(t):
    # Head down, tail over the back like a scorpion's; it whips forward and the web is gone.
    a = float(ease(t, (0, 0), (.36, 1), (.54, 1.12), (.66, .55), (1, 0)))
    y = float(ease(t, (0, 0), (.36, .12), (.56, -.12), (1, 0)))
    return pose((0, y, -.02 + .02 * (1 - a)), pitch=-17 * a, tail=78 * a, swell=1 + .08 * a - .14 * float(ease(t, (.45, 0), (.58, 1), (1, 0))), jaw=12 * a, feet={(3, s): (.90 * k, .98, 0) for s, k in SIDES})


def hit(t):
    a = float(ease(t, (0, 0), (.28, 1), (1, 0)))
    return pose((.05 * a, .13 * a, -.10 * a), pitch=9 * a, roll=9 * a, yaw=-7 * a, tail=-12 * a, jaw=22 * a, feet={(0, 'L'): (.62, -1.10, .34 * a), (1, 'R'): (-.95, -.60, .22 * a)})


POINTS = np.array([[*p, 1] for p in V])
GROUPS = [(b, np.array([i for i, w in enumerate(WHO) if w == b])) for b in dict.fromkeys(WHO)]


def lowest(some):
    at = clips.whole(some)
    return min((POINTS[ids] @ np.array(at[b] @ clips.rest[b].inverted())[2]).min() for b, ids in GROUPS)


def die(t):
    # It rears, goes over on its back, and the legs close like a hand. One last kick.
    over = float(ease(t, (0, 0), (.14, -.07), (.50, 1.04), (.60, 1)))
    curl = float(ease(t, (.12, 0), (.42, .55), (.78, 1)))
    kick = float(ease(t, (.80, 0), (.85, 1), (.92, 0)))
    hop = float(ease(t, (.08, 0), (.30, 1), (.52, 0)))
    local = {}
    for i, s, k in LEGS:
        shut = Vector((.10 + .05 * (i % 2), -.52 + .17 * i, -.52 + .06 * (i % 2)))
        wide = Vector((.62, -.80 + .42 * i, .02))
        way = wide.lerp(shut, float(smooth(.35, 1, curl))) + Vector((.10, 0, -.10)) * kick * (1 if FIRST[i, s] else 0)
        local[i, s] = (way, min(1, curl * 1.8))
    how = dict(roll=178 * over, pitch=6 * hop, tail=-10 * curl, swell=1 - .06 * curl, jaw=8 + 14 * curl, local=local)
    low = lowest(pose((0, 0, 0), **how))
    stand = .22 * hop
    return pose((.10 * over, 0, stand - low), **how)


clips.add('idle', 2.4, idle)
clips.add('walk', .8, walk)
clips.add('run', 1 / 3, run)
clips.add('attack', .35, attack)
clips.add('special', .5, special)
clips.add('hit', .3, hit)
clips.add('die', 1.3, die)
ship(OUT, arm, body, .34)
