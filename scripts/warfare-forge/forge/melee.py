"""Melee weapons and throwables, built once in a local frame and placed two ways: lying on the ground
(the loot drop, forge/loot.py p_loot_melee / p_loot_throwable) or held in the right hand (the item,
gear.py g_melee).

Local frame of every melee weapon: the middle of the grip (where the fist closes) at the origin, the
weapon running up +Z to its tip, the cutting edge toward +X, flat sides facing +-Y. Real sizes in metres.

How loot shooters make these read (Tarkov, Hunt, DayZ): one silhouette per weapon at a glance (long
straight blade, wide axe head, hooked bar, short knife, club with nails); bright worn metal on the
edge against a dark or painted body; throwables each a different shape (egg, can, perforated can,
bottle with a rag, tin can with a bell) plus one family accent."""
import math
from mathutils import Matrix, Vector
from .shapes import box, cyl, sphere, torus


def _rod(a, b, r, mat, r2=None, segs=8, name='rod'):
    a, b = Vector(a), Vector(b)
    o = cyl(Vector((0, 0, 0)), r, (b - a).length, mat, r2=r2, segs=segs, bevel=0, name=name)
    q = Vector((0, 0, 1)).rotation_difference(b - a)
    o.data.transform(Matrix.Translation((a + b) / 2) @ q.to_matrix().to_4x4())
    return o


def _blade(outline_xz, t, mat, name='blade', edge=None):
    """A flat blade: polygon in the XZ plane, thickness t along Y. edge: x beyond which the faces are
    pinched to a cutting edge (the bevel that catches light)."""
    from .env import prism
    o = prism(outline_xz, -t / 2, t / 2, mat, name=name)
    if edge is not None:
        for v in o.data.vertices:
            if v.co.x > edge:
                v.co.y *= 0.25
    return o


def _grip(ctx, length, r, mat, z0=-0.0, wraps=0, wrap_mat=None):
    """Handle along Z centred on the fist (z0 = its bottom), optional tape/cord wraps."""
    out = [cyl((0, 0, z0 + length / 2), r, length, mat, segs=10, bevel=0.003, name='grip')]
    for k in range(wraps):
        out.append(torus((0, 0, z0 + 0.02 + k * (length - 0.04) / max(1, wraps - 1)), r * 1.02, 0.0035, wrap_mat or mat,
                         rot=(8, 0, 0), segs=10, ring=4, name='wrap'))
    return out


# ---------------------------------------------------------------------------------------- melee

def machete(ctx):
    steel, grip, dark = ctx.mat('steel'), ctx.mat('grip', 'steel'), ctx.mat('dark', 'grip')
    blade = _blade([(-0.018, 0.06), (0.022, 0.06), (0.03, 0.3), (0.034, 0.47), (0.0, 0.52), (-0.02, 0.5), (-0.022, 0.3)],
                   0.0035, steel, edge=0.016)
    return {'blade': [blade],
            'guard': [box((0.004, 0, 0.065), (0.05, 0.014, 0.01), dark, bevel=0.002, segs=1)],
            'grip': _grip(ctx, 0.13, 0.014, grip, z0=-0.07, wraps=6, wrap_mat=dark),
            'pommel': [sphere((0, 0, -0.072), 0.016, dark, scale=(1, 0.8, 0.6), segs=8, rings=5)]}


def knife(ctx):
    steel, grip, dark = ctx.mat('steel'), ctx.mat('grip', 'steel'), ctx.mat('dark', 'grip')
    blade = _blade([(-0.012, 0.058), (0.014, 0.058), (0.016, 0.18), (0.0, 0.235), (-0.008, 0.2), (-0.004, 0.19), (-0.012, 0.15)],
                   0.004, steel, edge=0.006)
    return {'blade': [blade],
            'guard': [box((0, 0, 0.055), (0.06, 0.016, 0.008), dark, bevel=0.002, segs=1)],
            'grip': [cyl((0, 0, -0.005), 0.015, 0.11, grip, segs=8, bevel=0.003, name='grip')] +
                    [torus((0, 0, -0.045 + k * 0.022), 0.0152, 0.003, grip, segs=8, ring=3) for k in range(5)],
            'pommel': [cyl((0, 0, -0.063), 0.016, 0.012, steel, segs=8, bevel=0.002)]}


def crowbar(ctx):
    paint, steel = ctx.mat('paint', 'steel'), ctx.mat('steel')
    r, z0, L = 0.012, -0.16, 0.66
    out = [_rod((0, 0, z0), (0, 0, z0 + L), r, paint, segs=6, name='bar')]
    c = Vector((0.045, 0, z0 + L))                       # the hook: a half circle over the top
    pts = [c + Vector((-0.045 * math.cos(a), 0, 0.045 * math.sin(a))) for a in [k * math.pi / 6 for k in range(7)]]
    hook = [_rod(pts[k], pts[k + 1], r, paint, segs=6, name='hook') for k in range(6)]
    claw = [_rod(pts[-1], pts[-1] + Vector((0.01, 0, -0.05)), r, steel, r2=0.004, segs=6, name='claw')]
    chisel = [_rod((0, 0, z0), (0.018, 0, z0 - 0.045), r, steel, r2=0.004, segs=6, name='chisel')]
    return {'bar': out, 'hook': hook, 'claw': claw + chisel}


def fire_axe(ctx):
    wood, paint, steel = ctx.mat('wood'), ctx.mat('paint', 'steel'), ctx.mat('steel')
    z0, L = -0.12, 0.86
    handle = cyl((0, 0, z0 + L / 2), 0.016, L, wood, r2=0.014, segs=8, bevel=0.002, name='handle')
    handle.data.transform(Matrix.Diagonal((1.0, 0.75, 1.0, 1.0)))        # oval, like a real haft
    top = z0 + L
    head = _blade([(0.0, top - 0.11), (0.1, top - 0.14), (0.17, top - 0.16), (0.18, top - 0.02), (0.17, top + 0.03),
                   (0.1, top - 0.005), (0.0, top - 0.0)], 0.022, paint, name='head')
    for v in head.data.vertices:                                          # wedge: thin at the bit
        v.co.y *= max(0.15, 1.0 - v.co.x / 0.2)
    bit = _blade([(0.15, top - 0.158), (0.185, top - 0.165), (0.19, top + 0.04), (0.155, top + 0.025)], 0.006, steel, name='bit')
    spike = cyl((-0.07, 0, top - 0.05), 0.016, 0.12, paint, rot=(0, -90, 0), r2=0.003, segs=8, bevel=0, name='spike')
    eye = box((0.0, 0, top - 0.055), (0.05, 0.03, 0.12), paint, bevel=0.004, segs=1)
    return {'handle': [handle], 'head': [head, eye, spike], 'bit': [bit],
            'knob': [cyl((0, 0, z0 - 0.01), 0.019, 0.025, wood, segs=8, bevel=0.003)]}


def spiked_bat(ctx):
    wood, steel, tape = ctx.mat('wood'), ctx.mat('steel'), ctx.mat('tape', 'wood')
    z0, L = -0.12, 0.82
    bat = cyl((0, 0, z0 + L / 2), 0.016, L, wood, r2=0.034, segs=12, bevel=0.003, name='bat')
    knob = cyl((0, 0, z0 - 0.008), 0.024, 0.016, wood, segs=12, bevel=0.003)
    tapes = [cyl((0, 0, z0 + 0.09), 0.0175, 0.2, tape, r2=0.019, segs=10, bevel=0, name='tape')]
    nails = []
    for k in range(14):
        a = k * 2.4
        zz = z0 + L * (0.6 + 0.37 * (k / 13))
        rr = 0.016 + (0.034 - 0.016) * ((zz - z0) / L)
        d = Vector((math.cos(a), math.sin(a), 0.15))
        nails.append(_rod(Vector((0, 0, zz)) + d * rr * 0.6, Vector((0, 0, zz)) + d * (rr + 0.045), 0.0025, steel, r2=0.0008, segs=4, name='nail'))
    wire = [torus((0, 0, z0 + L * 0.72), 0.031, 0.002, steel, rot=(10, 0, 0), segs=16, ring=3),
            torus((0, 0, z0 + L * 0.82), 0.033, 0.002, steel, rot=(-12, 0, 0), segs=16, ring=3)]
    return {'bat': [bat, knob], 'tape': tapes, 'nails': nails, 'wire': wire}


MELEE = {'machete': machete, 'knife': knife, 'crowbar': crowbar, 'fire_axe': fire_axe, 'spiked_bat': spiked_bat}


# ----------------------------------------------------------------------------------- throwables
# Local frame: standing upright, bottom on z = 0.

def _fuze(ctx, z, r=0.012):
    steel = ctx.mat('steel')
    return [cyl((0, 0, z + 0.012), r, 0.024, steel, segs=8, bevel=0.002, name='fuze'),
            box((r + 0.004, 0, z - 0.03), (0.006, 0.016, 0.085), steel, bevel=0.001, rot=(0, -8, 0), segs=1),   # spoon
            torus((-r - 0.012, 0, z + 0.014), 0.013, 0.0022, steel, rot=(90, 0, 0), segs=10, ring=3)]          # pull ring


def frag(ctx):
    body = ctx.mat('main')
    egg = sphere((0, 0, 0.042), 0.03, body, scale=(1, 1, 1.35), segs=12, rings=8)
    rings = [torus((0, 0, 0.042 + dz), 0.03 * math.sqrt(max(0.05, 1 - (dz / 0.0405) ** 2)), 0.0025, body, segs=12, ring=3)
             for dz in (-0.022, 0.0, 0.022)]
    return {'body': [egg] + rings, 'fuze': _fuze(ctx, 0.082)}


def smoke(ctx):
    body, band = ctx.mat('main'), ctx.mat('band', 'main')
    return {'body': [cyl((0, 0, 0.065), 0.03, 0.13, body, segs=12, bevel=0.003)],
            'band': [cyl((0, 0, 0.1), 0.0305, 0.022, band, segs=12, bevel=0)],
            'fuze': _fuze(ctx, 0.13)}


def flashbang(ctx):
    body, dark = ctx.mat('main'), ctx.mat('dark', 'main')
    holes = [cyl((0.0255 * math.cos(a), 0.0255 * math.sin(a), z), 0.0055, 0.004, dark, rot=(0, 90, math.degrees(a)), segs=6, bevel=0)
             for z in (0.03, 0.075) for a in [k * math.pi / 4 for k in range(8)]]
    return {'body': [cyl((0, 0, 0.055), 0.025, 0.11, body, segs=12, bevel=0.003)], 'holes': holes, 'fuze': _fuze(ctx, 0.11)}


def molotov(ctx):
    glass, liquid, rag, glow = ctx.mat('glass'), ctx.mat('liquid', 'glass'), ctx.mat('rag'), ctx.mat('glow')
    body = cyl((0, 0, 0.08), 0.036, 0.16, glass, segs=12, bevel=0.006)
    shoulder = cyl((0, 0, 0.175), 0.036, 0.03, glass, r2=0.014, segs=12, bevel=0)
    neck = cyl((0, 0, 0.215), 0.013, 0.05, glass, segs=10, bevel=0)
    fuel = cyl((0, 0, 0.065), 0.0365, 0.1, liquid, segs=12, bevel=0)                 # the fuel line shows through
    from .env import jitter
    cloth = box((0.012, 0, 0.245), (0.03, 0.022, 0.05), rag, bevel=0.004, rot=(0, 25, 0), segs=1)
    tail = box((0.04, 0, 0.21), (0.014, 0.03, 0.08), rag, bevel=0.002, rot=(0, -20, 0), segs=1)
    for o in (cloth, tail):
        jitter(o, 0.004, 60, 3, keep_bottom=False)
    return {'bottle': [body, shoulder, neck], 'fuel': [fuel], 'rag': [cloth, tail],
            'ember': [sphere((0.05, 0, 0.17), 0.008, glow, segs=8, rings=5)]}


def noise_lure(ctx):
    tin, steel, tape, glow = ctx.mat('main'), ctx.mat('steel', 'main'), ctx.mat('tape', 'main'), ctx.mat('glow')
    can = cyl((0, 0, 0.05), 0.038, 0.1, tin, segs=14, bevel=0.002)
    ribs = [torus((0, 0, z), 0.0385, 0.0015, tin, segs=14, ring=3) for z in (0.03, 0.05, 0.07)]
    tapes = [cyl((0, 0, 0.045), 0.039, 0.025, tape, segs=14, bevel=0)]
    bells = [sphere((s * 0.022, 0, 0.112), 0.019, steel, cut=0.0, segs=10, rings=5) for s in (-1, 1)]
    hammer = [_rod((0, 0, 0.1), (0, 0, 0.13), 0.003, steel, segs=4), sphere((0, 0, 0.132), 0.005, steel, segs=6, rings=4)]
    return {'can': [can] + ribs, 'tape': tapes, 'bells': bells, 'hammer': hammer,
            'led': [sphere((0, -0.039, 0.045), 0.005, glow, segs=6, rings=4)]}


THROWABLES = {'frag': frag, 'smoke': smoke, 'flashbang': flashbang, 'molotov': molotov, 'noise_lure': noise_lure}


# --------------------------------------------------------------------------------------- placing

def place(parts, M):
    """Apply matrix M to every object of a parts dict (mesh data, so the build joins them as placed)."""
    for objs in parts.values():
        for o in objs:
            o.data.transform(o.matrix_world)
            o.matrix_world = Matrix.Identity(4)
            o.data.transform(M)
    return parts


def rest_on_ground(parts):
    """Drop the placed parts so their lowest point sits on z = 0 (a pickup lying on the floor)."""
    lo = min(v.co.z for objs in parts.values() for o in objs for v in o.data.vertices)
    return place(parts, Matrix.Translation((0, 0, -lo)))


def ground_pose(kind, name, ctx):
    """Build a weapon or throwable as it lies on the ground: melee flat on its side, blade edge
    toward the camera's left; throwables tipped over (the frag and the lure stand)."""
    if kind == 'melee':
        parts = MELEE[name](ctx)
        # lay the length along X and the flat side down (the side faces +-Y in the local frame)
        place(parts, Matrix.Rotation(math.radians(90), 4, 'X'))       # length along -Y, edge along +X
    else:
        parts = THROWABLES[name](ctx)
        if name == 'molotov':                                          # a long 1x2: lie along Y like the melee
            place(parts, Matrix.Rotation(math.radians(90), 4, 'X'))
        elif name not in ('frag', 'noise_lure'):
            place(parts, Matrix.Rotation(math.radians(90), 4, 'Y'))
    return rest_on_ground(parts)
