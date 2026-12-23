"""Pets: small companions that follow a soldier (src/app/warfare/sim/pets.ts), built like loot (forge/env.py
contract: `p_<name>(ctx, prm)` returns named parts). The stray is the walker model drawn small; the crow and the
drone are here.

No skeleton: what moves is its own little GLB, hung on the body by the game (client/pets3d.ts), which beats the wing
and spins the rotor. Units are game tiles, front is +X, feet on z = 0. They read from the isometric camera by outline
and by one bright spot each: the crow's eye and brass ring, the drone's lens."""
import math
from .shapes import box, cyl, sphere, torus
from .env import jitter, prism


def _feather(at, length, width, mat, yaw, droop=0.0, th=0.006):
    """A flat blade from `at` outwards (yaw 0 = +X), rounded off at the tip."""
    n = 7
    pts = [(0, -width * 0.35)]
    pts += [(length * (0.55 + 0.45 * math.sin(math.pi / 2 * i / (n - 1))), width / 2 * -math.cos(math.pi * i / (n - 1))) for i in range(n)]
    pts += [(0, width * 0.35)]
    o = prism([(x, z) for x, z in pts], -th / 2, th / 2, mat, name='feather')
    from mathutils import Matrix
    # prism draws in XZ: lay it flat, droop the tip, turn it, put it in place
    M = Matrix.Translation(at) @ Matrix.Rotation(math.radians(yaw), 4, 'Z') @ Matrix.Rotation(math.radians(droop), 4, 'Y') @ Matrix.Rotation(math.radians(90), 4, 'X')
    o.data.transform(M)
    return o


def p_pet_crow(ctx, p):
    """A crow standing: hunched body, ruffled throat, heavy beak, wedge tail, thin legs, a pale eye and a brass
    messenger ring on one leg. Parts: body, back, head, beak, eyes, tail, legs, ring."""
    black, sheen, horn = ctx.mat('main'), ctx.mat('sheen', 'main'), ctx.mat('horn', 'main')
    eye, brass = ctx.mat('eye'), ctx.mat('brass', 'horn')
    body = sphere((0, 0, 0.17), 0.085, black, scale=(1.65, 1.0, 1.0), rot=(0, -24, 0), segs=16, rings=10)
    jitter(body, 0.007, 30, ctx.seed, keep_bottom=False)
    # Overlapping feathers down the back break the egg into plumage.
    back = [_feather((0.06 - i * 0.05, y, 0.255 - i * 0.028), 0.12, 0.06, sheen, 180 + y * 260, 22 - i * 3)
            for i in range(4) for y in ((-0.045, 0.0, 0.045) if i % 2 else (-0.028, 0.028))]
    throat = [_feather((0.13, y, 0.225), 0.075, 0.035, black, y * 500, 66) for y in (-0.03, 0.0, 0.03)]
    head = [sphere((0.15, 0, 0.285), 0.052, black, scale=(1.15, 0.95, 0.95), segs=12, rings=8),
            cyl((0.115, 0, 0.245), 0.06, 0.08, black, rot=(0, 28, 0), segs=12, r2=0.045, bevel=0)]
    beak = [cyl((0.235, 0, 0.279), 0.024, 0.1, horn, rot=(0, 98, 0), segs=8, r2=0.004, bevel=0),
            cyl((0.222, 0, 0.264), 0.016, 0.07, horn, rot=(0, 94, 0), segs=8, r2=0.004, bevel=0)]
    eyes = [sphere((0.182, sy * 0.043, 0.295), 0.0075, eye, segs=8, rings=6) for sy in (-1, 1)]
    tail = [_feather((-0.09, y * 0.02, 0.125), 0.17 - abs(y) * 0.02, 0.05, sheen, 180 - y * 9, 14) for y in (-2, -1, 0, 1, 2)]
    legs = []
    for sy in (-1, 1):
        legs.append(cyl((0.0, sy * 0.035, 0.05), 0.007, 0.1, horn, segs=6, bevel=0))
        legs.append(cyl((-0.004, sy * 0.035, 0.1), 0.02, 0.05, black, segs=8, r2=0.03, bevel=0))
        for a in (-28, 0, 28, 180):
            r = math.radians(a)
            legs.append(cyl((math.cos(r) * 0.022, sy * 0.035 + math.sin(r) * 0.022, 0.005), 0.005, 0.045, horn, rot=(0, 90, a), segs=5, r2=0.002, bevel=0))
    ring = [torus((0, -0.035, 0.045), 0.011, 0.005, brass, segs=10, ring=5)]
    return {'body': [body], 'back': back + throat, 'head': head, 'beak': beak, 'eyes': eyes, 'tail': tail, 'legs': legs, 'ring': ring}


def p_pet_crow_wing(ctx, p):
    """The right wing spread, its shoulder at the origin (the game mirrors it for the left): a thick leading edge,
    two rows of coverts and fingered primaries. Parts: arm, coverts, primaries."""
    black, sheen = ctx.mat('main'), ctx.mat('sheen', 'main')
    arm = [cyl((0.0, -0.09, 0), 0.02, 0.18, black, rot=(90, 0, 0), segs=8, r2=0.014, bevel=0),
           cyl((-0.02, -0.235, 0), 0.014, 0.13, black, rot=(90, 0, -18), segs=8, r2=0.006, bevel=0)]
    inner = [_feather((-0.005, -0.02 - i * 0.032, -0.002 * i), 0.17, 0.052, sheen, 184 + i * 3, 3, 0.005) for i in range(6)]
    cover = [_feather((0.004, -0.02 - i * 0.04, 0.008), 0.085, 0.05, black, 184 + i * 4, 4, 0.006) for i in range(6)]
    prim = [_feather((-0.012 - i * 0.004, -0.2 - i * 0.017, -0.004 - i * 0.001), 0.2 + 0.012 * min(i, 3), 0.04, sheen, 204 + i * 13, 2, 0.005) for i in range(6)]
    return {'arm': arm, 'coverts': inner + cover, 'primaries': prim}


def p_pet_drone(ctx, p):
    """A scavenged scout quadcopter: a squat body with a taped battery on top, four braced arms with motor cans, wire
    skids, a chin camera with a lit lens, an aerial and a tail light. Rotors sit at (±0.17, ±0.17, 0.155).
    Parts: body, battery, arms, motors, skids, camera, lens, aerial, light."""
    olive, dark, steel, tape = ctx.mat('main'), ctx.mat('dark', 'main'), ctx.mat('steel', 'main'), ctx.mat('tape', 'main')
    glow, tail = ctx.mat('glow'), ctx.mat('light', 'glow')
    body = [box((0, 0, 0.1), (0.24, 0.13, 0.055), olive, bevel=0.012, taper=(0.86, 0.8)),
            box((0.115, 0, 0.095), (0.05, 0.09, 0.036), dark, bevel=0.008)]
    battery = [box((-0.02, 0, 0.142), (0.13, 0.075, 0.034), dark, bevel=0.006), box((-0.02, 0, 0.143), (0.03, 0.081, 0.038), tape, bevel=0.003)]
    arms, motors = [], []
    for sx in (-1, 1):
        for sy in (-1, 1):
            a = math.degrees(math.atan2(sy, sx))
            arms.append(box((sx * 0.115, sy * 0.115, 0.108), (0.17, 0.024, 0.016), dark, bevel=0.004, rot=(0, 0, a)))
            motors.append(cyl((sx * 0.17, sy * 0.17, 0.125), 0.024, 0.045, steel, segs=12, bevel=0.004))
            motors.append(torus((sx * 0.17, sy * 0.17, 0.106), 0.025, 0.005, tape if sx * sy > 0 else olive, segs=12, ring=5))
    skids = [cyl((x, sy * 0.075, 0.045), 0.0055, 0.09, steel, rot=(sy * 14, 0, 0), segs=6, bevel=0) for x in (-0.06, 0.06) for sy in (-1, 1)]
    skids += [cyl((0, sy * 0.086, 0.006), 0.006, 0.2, steel, rot=(0, 90, 0), segs=6, bevel=0) for sy in (-1, 1)]
    camera = [sphere((0.115, 0, 0.06), 0.032, dark, segs=12, rings=8), torus((0.14, 0, 0.056), 0.019, 0.005, steel, rot=(0, 80, 0), segs=14, ring=5)]
    lens = [sphere((0.142, 0, 0.056), 0.016, glow, scale=(0.6, 1, 1), segs=10, rings=6)]
    aerial = [cyl((-0.1, 0.03, 0.19), 0.003, 0.13, dark, rot=(0, -16, 0), segs=5, bevel=0)]
    return {'body': body, 'battery': battery, 'arms': arms, 'motors': motors, 'skids': skids, 'camera': camera, 'lens': lens,
            'aerial': aerial, 'light': [sphere((-0.122, 0, 0.11), 0.011, tail, segs=8, rings=6)]}


def p_pet_drone_rotor(ctx, p):
    """One rotor, its hub at the origin: two twisted blades with a worn yellow tip. Parts: hub, blades, tips."""
    dark, tip = ctx.mat('main'), ctx.mat('tape', 'main')
    blades = [box((s * 0.06, 0, 0.006), (0.115, 0.02, 0.004), dark, bevel=0, rot=(s * 9, 0, 0)) for s in (-1, 1)]
    tips = [box((s * 0.108, 0, 0.006), (0.02, 0.021, 0.005), tip, bevel=0, rot=(s * 9, 0, 0)) for s in (-1, 1)]
    return {'hub': [cyl((0, 0, 0.006), 0.011, 0.018, dark, segs=8, bevel=0)], 'blades': blades, 'tips': tips}
