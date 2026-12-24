"""The War Machine, a creature form (src/app/warfare/sim/forms.ts): a walking bunker with a rotary gun for a right forearm.

    /tmp/bpyenv/bin/python scripts/warfare-forge/form_machine.py [--out DIR] [--quick] [--blend FILE]

Writes characters/form_machine.glb and form_machine_lod1.glb, packed like every other character (forge.py `compress`).
Built from code out of the Forge's own shapes, materials and bake; nothing imported. (A CC0 mech was tried as a base,
opengameart.org/content/mech-character-model by Colorado Stark: slim, blue, with a big bare head, it reads as a robot
man from above and not as a bunker, so nothing of it is used.) --quick bakes small and skips packing.

Every bone rests along +Y with no roll, so its own axes are Blender's: X to the machine's left, -Y ahead, Z up, and every
turn below is read in those. Upper-body bones start with names client/models.ts knows as upper (spine, chest, head,
shoulder, upper_arm, forearm, hand, gun), so the legs can walk under an attack. `muzzle` and `rack` are sockets.
Measured on the planted foot: `walk` carries 1.2 m a second and `run` 3.6 when played as made (printed at each build).
"""
import argparse
import math
import os
import random
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import bpy          # first: it is what makes bmesh and mathutils importable
import bmesh
import numpy as np
from mathutils import Euler, Matrix, Quaternion, Vector

from forge import bake, export, lod, mats, util
from forge.shapes import _obj, _place

FPS = 30
TAU = math.tau

# ── Bones: name -> (parent, joint in metres) ─────────────────────────────────────────────────────────
BONES = {
    'root': (None, (0, 0, 0)), 'hips': ('root', (0, .02, 1.0)), 'spine': ('hips', (0, .02, 1.14)), 'chest': ('spine', (0, .02, 1.4)),
    'head': ('chest', (0, -.12, 2.0)),
    'upper_arm.R': ('chest', (-.66, 0, 1.80)), 'forearm.R': ('upper_arm.R', (-.78, .08, 1.40)),
    'gun_barrels': ('forearm.R', (-.80, -.52, 1.40)), 'muzzle': ('forearm.R', (-.80, -1.22, 1.40)),
    'upper_arm.L': ('chest', (.66, 0, 1.76)), 'forearm.L': ('upper_arm.L', (.80, .06, 1.38)),
    'hand.L': ('forearm.L', (.82, -.20, 1.02)), 'hand_thumb.L': ('hand.L', (.74, -.20, .98)),
    'shoulder_rack': ('chest', (.56, .10, 2.02)), 'rack': ('shoulder_rack', (.60, -.28, 2.30)),
    'thigh.L': ('hips', (.31, .03, 1.0)), 'shin.L': ('thigh.L', (.33, -.09, .62)), 'foot.L': ('shin.L', (.34, .05, .22)),
    'thigh.R': ('hips', (-.31, .03, 1.0)), 'shin.R': ('thigh.R', (-.33, -.09, .62)), 'foot.R': ('shin.R', (-.34, .05, .22)),
}
J = {b: Vector(at) for b, (_, at) in BONES.items()}

parts = []
M = {}


def add(o, bone):
    for p in o.data.polygons:
        p.use_smooth = True
    if callable(bone):
        for v in o.data.vertices:
            for b, w in bone(v.co).items():
                (o.vertex_groups.get(b) or o.vertex_groups.new(name=b)).add([v.index], w, 'REPLACE')
    else:
        util.set_group(o, bone)
    parts.append(o)
    return o


def bevel(bm, w):
    """One cut on every hard edge: it catches the light, and the weighted normals keep the faces flat."""
    es = [e for e in bm.edges if len(e.link_faces) == 2 and e.calc_face_angle(0) > .16]
    if es and w:
        bmesh.ops.bevel(bm, geom=es, offset=w, segments=1, profile=.5, affect='EDGES', clamp_overlap=True)


def rot_m(rot):
    return Euler([math.radians(a) for a in rot]).to_matrix().to_4x4()


def box(mat, bone, at, size, rot=(0, 0, 0), b=.012, taper=None, open_bottom=False):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    for v in bm.verts:
        if taper and v.co.z > 0:
            v.co.x *= taper[0]; v.co.y *= taper[1]
    _place(bm, (0, 0, 0), (0, 0, 0), size)
    bevel(bm, b)
    if open_bottom:          # sits on something: nobody sees underneath
        bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.normal.z < -.9], context='FACES')
    _place(bm, at, rot)
    return add(_obj(bm, 'box', M[mat]), bone)


def cyl(mat, bone, at, r, depth, axis='z', segs=10, r2=None, b=0, rot=None):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=segs, radius1=r, radius2=r if r2 is None else r2, depth=depth)
    if b:
        rim = [e for e in bm.edges if len(e.link_faces) == 2 and e.calc_face_angle(0) > 1]
        bmesh.ops.bevel(bm, geom=rim, offset=b, segments=1, profile=.5, affect='EDGES')
    for e in bm.edges:       # caps stay flat, the wall round
        if len(e.link_faces) == 2 and e.calc_face_angle(0) > 1:
            e.smooth = False
    # axis: z up, x to the left, y ahead (local +Z looks down -Y)
    _place(bm, at, rot or {'z': (0, 0, 0), 'x': (0, 90, 0), 'y': (90, 0, 0)}[axis])
    return add(_obj(bm, 'cyl', M[mat]), bone)


def rivets(pts, normal, bone, r=.017):
    q = Vector((0, 0, 1)).rotation_difference(Vector(normal)).to_matrix().to_4x4()
    for p in pts:
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, segments=5, radius1=r, radius2=r * .55, depth=r * .8)
        bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.normal.z < -.9], context='FACES')
        bmesh.ops.transform(bm, matrix=Matrix.Translation(Vector(p) + Vector(normal) * r * .35) @ q, verts=bm.verts)
        add(_obj(bm, 'rivet', M['iron']), bone)


def plate(mat, bone, at, size, rot=(0, 0, 0), n=(0, 0), b=.012, taper=None):
    """An armour plate: size (wide, tall, thick), outside along its own +Z, n rivets along each side pair."""
    w, h, t = size
    o = box(mat, bone, at, (w, h, t), rot, b, taper)
    R, tx, ty = rot_m(rot), *(taper or (1, 1))
    ex, ey = w * tx / 2 - .035, h * ty / 2 - .035
    pts = []
    for i in range(n[0]):
        x = -ex + 2 * ex * i / max(1, n[0] - 1)
        pts += [(x, ey), (x, -ey)]
    for i in range(1, n[1] - 1):
        y = -ey + 2 * ey * i / (n[1] - 1)
        pts += [(ex, y), (-ex, y)]
    rivets([Vector(at) + R @ Vector((x, y, t / 2)) for x, y in pts], R @ Vector((0, 0, 1)), bone)
    return o


def loft(mat, bone, rings, b=.018):
    """A shell through eight-sided rings (z, half width, front y, back y, corner cut)."""
    bm = bmesh.new()
    rows = []
    for z, w, f, k, c in rings:
        rows.append([bm.verts.new(p) for p in ((-w + c, f, z), (w - c, f, z), (w, f + c, z), (w, k - c, z), (w - c, k, z), (-w + c, k, z), (-w, k - c, z), (-w, f + c, z))])
    for a, bb in zip(rows, rows[1:]):
        for i in range(8):
            bm.faces.new((a[i], a[(i + 1) % 8], bb[(i + 1) % 8], bb[i]))
    bm.faces.new(rows[-1]); bm.faces.new(rows[0][::-1])
    bevel(bm, b)
    return add(_obj(bm, 'loft', M[mat]), bone)


def tube(mat, bone, pts, r, segs=5, spans=8, flat=1.0):
    """A cable or a belt through points (Catmull-Rom); flat < 1 squashes it."""
    P = [Vector(p) for p in pts]
    P = [P[0] * 2 - P[1]] + P + [P[-1] * 2 - P[-2]]
    line = []
    for i in range(spans + 1):
        u = i / spans * (len(P) - 3)
        k = min(int(u), len(P) - 4); t = u - k
        a, bb, c, d = P[k:k + 4]
        line.append(.5 * (2 * bb + (c - a) * t + (2 * a - 5 * bb + 4 * c - d) * t * t + (3 * bb - a - 3 * c + d) * t ** 3))
    bm = bmesh.new()
    rows = []
    for i, p in enumerate(line):
        d = (line[min(i + 1, spans)] - line[max(i - 1, 0)]).normalized()
        s = d.cross(Vector((0, .3, 1))).normalized(); up = s.cross(d)
        rows.append([bm.verts.new(p + s * math.cos(TAU * j / segs) * r + up * math.sin(TAU * j / segs) * r * flat) for j in range(segs)])
    for a, bb in zip(rows, rows[1:]):
        for j in range(segs):
            bm.faces.new((a[j], a[(j + 1) % segs], bb[(j + 1) % segs], bb[j]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return add(_obj(bm, 'tube', M[mat]), bone)


# ── Looks ────────────────────────────────────────────────────────────────────────────────────────────

def rust(mat, much, seed):
    """Rust over a Forge metal: blooms, and runs down from them. The Forge's paint chips to steel, which is too well kept."""
    g = object.__new__(mats.G); g.nt = mat.node_tree; g.x = 0
    bsdf = next(n for n in g.nt.nodes if n.type == 'BSDF_PRINCIPLED')
    old = bsdf.inputs['Base Color'].links[0].from_socket
    at = g.n('ShaderNodeVectorMath', _operation='ADD', Vector=g.n('ShaderNodeTexCoord').outputs['Object']).outputs[0]
    g.nt.nodes[-1].inputs[1].default_value = (seed * 3.7, seed * 1.9, seed * 5.3)
    bloom = mats._noise(g, 6.5, 10, .8, mats._warp(g, at, .12, 6)).outputs['Fac']
    runs = mats._noise(g, 24, 6, .7, mats._vmul(g, at, (1, 1, .1))).outputs['Fac']
    f = mats._add(g, mats._mul(g, bloom, .55), mats._mul(g, runs, .45))
    lo = .60 - .17 * much
    tone = mats._mix(g, mats.rgb('#1f0e07'), mats.rgb('#9c4618'), mats._ramp(g, mats._noise(g, 34, 6, .8, at).outputs['Fac'], .36, .66))
    # weather over the paint first: soot in clouds and long black runs from every seam
    wash = mats._mul(g, mats._ramp_f(g, mats._noise(g, 19, 6, .7, mats._vmul(g, at, (1, 1, .07))).outputs['Fac'], .46, .66), .62)
    old = mats._mix(g, old, mats.rgb('#17110c'), wash)
    col = mats._mix(g, old, tone, mats._mul(g, mats._ramp_f(g, f, lo, lo + .05), .92))
    # a dark lip where the paint lifts round each bloom
    lip = mats._mul(g, mats._ramp_f(g, f, lo - .03, lo), mats._math(g, 'SUBTRACT', 1.0, mats._ramp_f(g, f, lo, lo + .03)))
    g.link(mats._mix(g, col, mats.rgb('#120b07'), mats._mul(g, lip, .7)), bsdf.inputs['Base Color'])


def materials():
    M.clear()
    for i, (k, kind, color, wear, dirt, rough, rusty) in enumerate((
        ('hull', 'metal_painted', '#857049', .9, .5, .8, .5),        # army ochre gone to rust: apart from the dead's greens and the street's greys
        ('plate', 'metal_painted', '#66645a', .9, .5, .7, .45),        # bolted-on armour, another scrapyard's
        ('iron', 'metal_painted', '#34312e', .9, .5, .6, .3),          # frame, joints, boiler
        ('red', 'metal_painted', '#8f2b18', .8, .4, .75, .4),          # rack and warheads: seen from above
        ('steel', 'metal_painted', '#62635f', .9, .3, .55, 0),         # barrels and pistons, wiped daily; true metal mirrors the night and goes black
        ('soot', 'metal_painted', '#1a1715', .3, .4, .9, .2),
        ('brass', 'metal_painted', '#a87a30', .6, .3, .55, 0),             # the belt
        ('cable', 'rubber', '#191817', 0, .4, .9, 0),
    )):
        M[k] = mats.make(kind, k, color, wear=wear, dirt=dirt, rough=rough, seed=i + 1)
        if rusty:
            rust(M[k], rusty, i + 1)
    # The furnace. The client lifts glowing maps up to threefold at night (models.ts setEyeGlow), which bleaches a light
    # orange to yellow: baked this deep it stays the colour of coals.
    M['glow'] = mats.make('eyes_glow', 'glow', '#ff4e10', wear=0, dirt=0, emit=1.15)


# ── The machine ──────────────────────────────────────────────────────────────────────────────────────

def body():
    # Hull: widest at the shoulders, so from above it is a slab with a gun.
    loft('hull', 'chest', ((1.30, .40, -.36, .30, .12), (1.56, .56, -.46, .36, .15), (1.86, .56, -.40, .36, .15), (2.03, .40, -.24, .28, .12)))
    loft('iron', 'spine', ((1.10, .27, -.22, .22, .08), (1.34, .37, -.31, .27, .10)), b=.012)
    for z in (1.15, 1.22):
        box('soot', 'spine', (0, -.01, z), (.62, .52, .035), b=0)
    # breast plates, a wedge like a tank's nose, and the furnace mouth under it
    for s in (1, -1):
        plate('plate', 'chest', (s * .235, -.445, 1.735), (.42, .30, .05), (78, 0, s * 8), (3, 3))
        plate('hull', 'chest', (s * .20, -.325, 1.955), (.34, .20, .035), (38, 0, s * 6), (2, 0))
        plate('plate', 'chest', (s * .555, -.03, 1.52), (.34, .44, .045), (90, 0, s * 90), (0, 3))
        plate('plate', 'chest', (s * .36, -.375, 1.45), (.17, .24, .04), (98, 0, s * 26), (2, 0))
    box('soot', 'chest', (0, -.40, 1.46), (.46, .10, .24), b=.015)
    box('glow', 'chest', (0, -.445, 1.46), (.38, .03, .165), b=0)
    for x in (-.15, -.075, 0, .075, .15):
        box('iron', 'chest', (x, -.465, 1.46), (.026, .035, .20), b=0)
    box('iron', 'chest', (0, -.47, 1.585), (.52, .06, .05), b=.012)
    # deck: hatch, louvres with the fire under them
    for s in (1, -1):
        box('glow', 'chest', (s * .235, .12, 2.035), (.15, .19, .02), b=0)
        for k in range(4):
            box('iron', 'chest', (s * .235, .045 + k * .05, 2.05), (.18, .022, .035), (-28, 0, 0), b=0)
    # head: a cupola sunk to its eyes in an armoured collar
    cyl('iron', 'chest', (0, -.10, 2.02), .275, .10, segs=14, b=.02)
    loft('hull', 'head', ((2.0, .20, -.31, .12, .08), (2.12, .20, -.325, .12, .08), (2.21, .165, -.25, .09, .07), (2.25, .10, -.17, .04, .05)), b=.012)
    box('soot', 'head', (0, -.305, 2.115), (.33, .055, .085), b=.008)
    box('glow', 'head', (0, -.328, 2.115), (.285, .03, .048), b=0)
    for s in (1, -1):                                      # the slit goes round the corners
        box('glow', 'head', (s * .178, -.268, 2.115), (.03, .075, .045), (0, 0, s * 38), b=0)
        cyl('iron', 'head', (s * .21, -.08, 2.12), .05, .05, 'x', 8)
    plate('iron', 'head', (0, -.315, 2.19), (.37, .10, .028), (28, 0, 0), b=.008)
    cyl('iron', 'head', (0, -.05, 2.255), .06, .03, segs=8)
    # boiler, exhausts, fins, ammunition drum
    loft('iron', 'chest', ((1.30, .30, .26, .56, .07), (1.42, .34, .26, .62, .08), (1.86, .34, .26, .62, .08), (1.96, .26, .24, .52, .07)), b=.014)
    for k in range(4):
        box('soot', 'chest', (0, .625, 1.47 + k * .095), (.44, .05, .035), b=0)
    for s in (1, -1):
        tube('iron', 'chest', ((s * .22, .50, 1.80), (s * .25, .60, 1.94), (s * .27, .60, 2.10), (s * .29, .64, 2.34)), .062, 8, 6)
        cyl('soot', 'chest', (s * .292, .645, 2.35), .078, .14, segs=8, r2=.085, rot=(-10, s * 5, 0))
        cyl('glow', 'chest', (s * .298, .66, 2.415), .045, .02, segs=8, rot=(-10, s * 5, 0))
        cyl('steel', 'chest', (s * .262, .60, 2.03), .075, .03, segs=8)
        rivets([(s * .30, .63, z) for z in (1.50, 1.64, 1.78)], (0, 1, 0), 'chest')
    cyl('red', 'chest', (-.42, .46, 1.36), .19, .26, 'x', 12, b=.02)
    cyl('iron', 'chest', (-.42, .46, 1.36), .07, .30, 'x', 8)
    # hips
    box('iron', 'hips', (0, .02, 1.0), (.46, .36, .24), b=.03)
    plate('hull', 'hips', (0, -.20, .95), (.28, .34, .05), (84, 0, 0), (2, 3), taper=(1.25, 1))
    plate('hull', 'hips', (0, .23, .97), (.34, .28, .05), (-84, 0, 0), (2, 0))
    cyl('steel', 'hips', (0, .03, 1.0), .085, .72, 'x', 10)


def legs():
    for S, s in (('L', 1), ('R', -1)):
        t, k, f = f'thigh.{S}', f'shin.{S}', f'foot.{S}'
        cyl('iron', t, (s * .33, .03, 1.0), .14, .20, 'x', 12, b=.02)
        box('iron', t, (s * .32, -.03, .82), (.19, .22, .36), (-17, 0, 0), b=.02)
        plate('plate', t, (s * .455, -.02, .86), (.38, .34, .045), (90, 0, s * 90), (3, 0))
        plate('hull', t, (s * .33, -.185, .85), (.24, .28, .045), (76, 0, 0), (2, 0))
        # knee: pin, cap with a ram's prow
        cyl('steel', k, (s * .33, -.09, .62), .105, .32, 'x', 10, b=.012)
        box('plate', k, (s * .33, -.225, .64), (.25, .12, .21), (8, 0, 0), b=.035, taper=(.8, .7))
        # shin: a boot of plate, wider than the leg
        loft('hull', k, ((.17, .175, -.14, .20, .06), (.34, .17, -.17, .19, .06), (.52, .13, -.17, .10, .05)), b=.014)
        parts[-1].data.transform(Matrix.Translation((s * .34, 0, 0)))
        plate('plate', k, (s * .34, -.172, .40), (.22, .24, .04), (88, 0, 0), (2, 0))
        cyl('steel', k, (s * .34, .17, .46), .032, .36, segs=8, rot=(14, 0, 0))
        cyl('iron', k, (s * .34, .20, .34), .05, .20, segs=8, rot=(14, 0, 0))
        # foot: a slab with two toes and a heel, big enough to stomp
        box('iron', f, (s * .34, -.05, .10), (.39, .48, .18), b=.03, taper=(.72, .72))
        for x in (-.095, .095):
            box('hull', f, (s * .34 + x, -.30, .075), (.18, .24, .155), b=.025, taper=(.85, .55))
        box('hull', f, (s * .34, .22, .075), (.22, .12, .14), b=.02, taper=(.8, .6))
        rivets([(s * .34 + x, -.27, .152) for x in (-.095, .095)], (0, -.3, 1), f, .022)


def arms():
    # right: the gun. Level and dead ahead at rest, so every clip only has to leave it alone.
    u, f = 'upper_arm.R', 'forearm.R'
    cyl('iron', u, (-.62, 0, 1.80), .17, .26, 'x', 12, b=.02)
    box('iron', u, (-.76, .04, 1.60), (.19, .22, .40), (10, 6, 0), b=.025)
    plate('hull', u, (-.79, .0, 1.985), (.44, .60, .07), (0, -20, 0), (3, 4), b=.02)
    plate('plate', u, (-.965, .0, 1.80), (.52, .28, .055), (90, 0, -90), (3, 0), b=.02)
    plate('hull', u, (-.80, -.29, 1.83), (.34, .26, .05), (80, 0, -8), (2, 0))
    x, z = -.80, 1.40
    cyl('steel', f, (x, .08, z), .13, .36, 'x', 12, b=.015)
    box('iron', f, (x, -.18, z), (.28, .56, .30), b=.03)
    plate('hull', f, (x, -.17, z + .17), (.33, .54, .05), (0, 0, 0), (2, 3))
    plate('plate', f, (x - .165, -.17, z), (.52, .24, .045), (90, 0, -90), (3, 0))
    box('red', f, (x + .03, .22, z + .04), (.20, .22, .22), b=.02)
    cyl('iron', f, (x, -.49, z), .175, .10, 'y', 12, b=.02)
    b = 'gun_barrels'
    cyl('steel', b, (x, -.57, z), .15, .08, 'y', 12)
    for i in range(6):
        a = TAU * i / 6
        cyl('steel', b, (x + math.cos(a) * .10, -.88, z + math.sin(a) * .10), .036, .66, 'y', 6)
        cyl('soot', b, (x + math.cos(a) * .10, -1.205, z + math.sin(a) * .10), .043, .06, 'y', 6)
    cyl('soot', b, (x, -.86, z), .045, .56, 'y', 6)
    for y in (-.78, -1.10):
        cyl('iron', b, (x, y, z), .152, .045, 'y', 12)
    # the belt climbs from the drum into the gun: each end rides its own bone
    belt = lambda co: (lambda w: {'chest': 1 - w, f: w})(max(0.0, min(1.0, (.42 - co.y) / .32)))
    way = ((-.44, .47, 1.55), (-.50, .47, 1.62), (-.57, .46, 1.665), (-.64, .43, 1.68), (-.69, .375, 1.67), (-.72, .31, 1.645), (-.735, .24, 1.615), (-.74, .17, 1.59), (-.745, .10, 1.575), (-.75, .03, 1.57))
    for i, at in enumerate(way):
        d = Vector(way[min(i + 1, 9)]) - Vector(way[max(i - 1, 0)])
        w = belt(Vector(at))
        cyl('brass', lambda co, w=w: w, at, .027, .17, segs=6, r2=.018, rot=(90, 0, math.degrees(math.atan2(d.y, d.x))))
    # left: a wrecker's claw
    u, f, h = 'upper_arm.L', 'forearm.L', 'hand.L'
    cyl('iron', u, (.62, 0, 1.76), .16, .26, 'x', 12, b=.02)
    box('iron', u, (.77, .03, 1.56), (.18, .20, .38), (8, -8, 0), b=.025)
    plate('hull', u, (.86, .0, 1.80), (.46, .34, .06), (90, 0, 90), (3, 3), b=.02)
    plate('plate', u, (.80, -.255, 1.78), (.24, .30, .05), (84, 0, 8), (2, 0))
    cyl('steel', f, (.80, .06, 1.38), .115, .30, 'x', 10, b=.012)
    box('hull', f, (.815, -.08, 1.19), (.27, .28, .36), (-36, 0, 0), b=.035, taper=(.85, .85))
    plate('plate', f, (.965, -.08, 1.19), (.24, .34, .045), (90 - 36, 0, 90), (2, 2))
    cyl('iron', h, (.82, -.20, 1.02), .11, .12, segs=10, rot=(-36, 0, 0))
    for dx, bone in ((.09, h), (0, h), (-.105, 'hand_thumb.L')):
        y = -.29 if dx >= 0 else -.17
        box('iron', bone, (.82 + dx, y, .93), (.075, .10, .20), (-30, 0, 0), b=.015)
        cyl('steel', bone, (.82 + dx, y - (.0 if dx >= 0 else .02), .775), .01, .22, segs=5, r2=.052, rot=(14, 0, 0))


def rack():
    r = 'shoulder_rack'
    cyl('steel', r, (.56, .10, 2.05), .08, .16, segs=10)
    box('iron', r, (.58, .08, 2.12), (.30, .30, .06), b=.012)
    tilt = 8            # nose up a little, over the heads of friends
    R, at = rot_m((-tilt, 0, 0)), Vector((.60, .02, 2.30))
    put = lambda x, y, z: at + R @ Vector((x, y, z))
    box('red', r, at, (.46, .52, .30), (-tilt, 0, 0), b=.022)
    for y in (-.20, .20):
        box('iron', r, put(0, y, 0), (.49, .05, .33), (-tilt, 0, 0), b=.01)
    rivets([put(x, y, .168) for x in (-.18, 0, .18) for y in (-.20, .20)], R @ Vector((0, 0, 1)), r)
    for i in range(3):
        for k in (-.072, .072):
            x = (i - 1) * .145
            cyl('soot', r, put(x, -.262, k), .064, .03, segs=8, rot=(90 - tilt, 0, 0))
            cyl('plate', r, put(x, -.30, k), .046, .11, segs=7, r2=.008, rot=(90 - tilt, 0, 0))
            cyl('soot', r, put(x, .265, k), .055, .03, segs=6, rot=(90 - tilt, 0, 0))


def cables():
    a, b = 'upper_arm.R', 'upper_arm.L'
    mix = lambda one, two, far: (lambda co: (lambda w: {one: 1 - w, two: w})(max(0.0, min(1.0, far(co)))))
    tube('cable', mix('chest', a, lambda c: (-c.x - .34) / .3), ((-.30, .40, 1.90), (-.46, .36, 2.02), (-.62, .24, 1.98), (-.70, .16, 1.80)), .026)
    tube('cable', mix('chest', b, lambda c: (c.x - .34) / .3), ((.30, .40, 1.80), (.48, .40, 1.86), (.66, .24, 1.80), (.76, .13, 1.62)), .026)
    tube('cable', mix('upper_arm.R', 'forearm.R', lambda c: (1.62 - c.z) / .2), ((-.86, .10, 1.74), (-.95, .24, 1.62), (-.93, .24, 1.46), (-.88, .14, 1.38)), .022)
    tube('cable', mix('upper_arm.L', 'forearm.L', lambda c: (1.58 - c.z) / .25), ((.86, .10, 1.68), (.96, .18, 1.52), (.96, .12, 1.36), (.90, .0, 1.24)), .022)
    for s in (1, -1):
        tube('cable', mix('spine', 'hips', lambda c: (1.24 - c.z) / .2), ((s * .20, .27, 1.34), (s * .30, .36, 1.22), (s * .26, .32, 1.06), (s * .18, .20, 1.0)), .028)
        tube('cable', 'chest', ((s * .13, .10, 2.03), (s * .13, .02, 2.12), (s * .11, -.04, 2.15), (s * .06, -.06, 2.2)), .02, 5, 5)


def build(size):
    util.reset()
    parts.clear()
    materials()
    body(); legs(); arms(); rack(); cables()
    obj = util.join(parts, 'form_machine')
    # Flat faces stay flat and only the bevels turn: hard-surface shading without a split at every edge.
    m = obj.modifiers.new('wn', 'WEIGHTED_NORMAL'); m.mode = 'FACE_AREA'; m.weight = 80; m.keep_sharp = True
    obj = util.bake_mesh(obj, 'form_machine')
    for g in BONES:
        if g not in obj.vertex_groups:
            obj.vertex_groups.new(name=g)
    print(f'form_machine: {util.tri_count(obj)} triangles')
    bake.bake(obj, size=size, name='form_machine')             # 1024, which forge.py's packing filters down to every character's 512
    rig = armature()
    obj.parent = rig
    obj.modifiers.new('rig', 'ARMATURE').object = rig
    return obj, rig


def armature():
    arm = bpy.data.armatures.new('rig')
    rig = util.link(bpy.data.objects.new('form_machine_rig', arm))
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode='EDIT')
    for b, (parent, at) in BONES.items():
        e = arm.edit_bones.new(b)
        e.head = at; e.tail = Vector(at) + Vector((0, .15, 0)); e.roll = 0
        if parent:
            e.parent = arm.edit_bones[parent]
    bpy.ops.object.mode_set(mode='OBJECT')
    return rig


# ── Motion ───────────────────────────────────────────────────────────────────────────────────────────

def smooth(a, b, t):
    t = max(0.0, min(1.0, (t - a) / (b - a)))
    return t * t * (3 - 2 * t)


def pulse(t, at, rise, fall):
    """0 up to 1 at `at`, and back: a blow or a kick."""
    return smooth(at - rise, at, t) if t < at else math.exp(-(t - at) / fall * 3)


def q(x=0, y=0, z=0):
    return Euler((math.radians(x), math.radians(y), math.radians(z))).to_quaternion()


class Pose:
    """Turns (degrees, the machine's own axes) and shifts (metres) per bone; feet are aimed, not turned."""

    def __init__(self):
        self.rot, self.loc = {}, {}
        self.feet = {'L': (0, 0, 0), 'R': (0, 0, 0)}         # ahead, up (metres from rest), toe-down (degrees)
        self.gun = 0                                          # the gun's pitch, whatever the body does
        self.gun_back = 0
        self.free = {}                                        # bone -> world matrix, for what has fallen off

    def local(self):
        """World and local matrices of every bone."""
        W, L = {}, {}
        for b, (parent, _) in BONES.items():
            rest = J[b] - (J[parent] if parent else Vector())
            P = W[parent] if parent else Matrix.Identity(4)
            here = P @ Matrix.Translation(rest)
            if b in self.free:
                basis = here.inverted() @ self.free[b]
            else:
                r = self.rot.get(b, Quaternion())
                if b.startswith('thigh'):
                    r = self.leg(b[-1], W['hips'], here)
                elif b.startswith(('shin', 'foot')):
                    r = self.solved[b]
                elif b == 'forearm.R' and self.gun is not None:
                    r = P.to_quaternion().inverted() @ q(self.gun)
                basis = Matrix.Translation(self.loc.get(b, Vector())) @ r.to_matrix().to_4x4()
            L[b] = basis; W[b] = here @ basis
        return W, L

    solved = {}

    def leg(self, S, hips, here):
        """Hip and knee turns that put the ankle where the foot belongs, the knee ahead."""
        ahead, up, toe = self.feet[S]
        foot, a = J[f'foot.{S}'], math.radians(toe)
        # toe down: the ankle rises over the ball of the foot, .32 m ahead of it
        ty = foot.y - ahead + .32 * (math.cos(a) - 1)
        tz = foot.z + up + .32 * math.sin(max(0, a))
        hy, hz = here.translation.y, here.translation.z
        v1, v2 = J[f'shin.{S}'] - J[f'thigh.{S}'], J[f'foot.{S}'] - J[f'shin.{S}']
        l1, l2 = math.hypot(v1.y, v1.z), math.hypot(v2.y, v2.z)
        dy, dz = ty - hy, tz - hz
        d = min(l1 + l2 - .002, max(.12, math.hypot(dy, dz)))
        base = math.atan2(dz, dy)
        bend = math.acos(max(-1, min(1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d))))
        a1 = base - bend                                       # toward -Y: ahead
        ky, kz = hy + math.cos(a1) * l1, hz + math.sin(a1) * l1
        a2 = math.atan2(hz + math.sin(base) * d - kz, hy + math.cos(base) * d - ky)
        t1, t2 = a1 - math.atan2(v1.z, v1.y), a2 - math.atan2(v2.z, v2.y)
        X = Vector((1, 0, 0))
        R1, R2 = Quaternion(X, t1), Quaternion(X, t2)
        self.solved = {f'shin.{S}': R1.inverted() @ R2, f'foot.{S}': R2.inverted() @ Quaternion(X, a)}
        return hips.to_quaternion().inverted() @ R1


def gait(t, S, stance, stride, lift):
    """One foot over a cycle: planted and carried back at an even pace, then lifted and thrown ahead."""
    u = (t + (0 if S == 'L' else .5)) % 1
    if u < stance:
        k = u / stance
        return stride * (.5 - k), 0, 26 * smooth(.72, 1, k)
    k = (u - stance) / (1 - stance)
    return stride * (-.5 + smooth(0, 1, k) * 1.0), lift * math.sin(math.pi * k) ** .8, 26 * (1 - smooth(0, .5, k)) - 14 * math.sin(math.pi * k) * smooth(.4, 1, k)


def idle(t):
    p, w = Pose(), TAU * t
    # The engine turns over: a shudder of a few millimetres at 7.5 a second, over slow breathing.
    sh = math.sin(w * 15) * (.6 + .4 * math.sin(w * 2))
    p.loc['hips'] = Vector((0, 0, -.025 + .008 * math.sin(w)))
    p.rot['spine'] = q(1.2 * math.sin(w), .25 * sh, 1.5 * math.sin(w))
    p.loc['chest'] = Vector((.0025 * sh, 0, .003 * sh))
    p.rot['head'] = q(0, 0, 14 * math.sin(w) - 5 * math.sin(2 * w))
    p.rot['shoulder_rack'] = q(1.2 * math.sin(w + 1), .5 * sh, 0)
    p.rot['upper_arm.L'] = q(-3 * math.sin(w + .6), 0, 0)
    p.rot['forearm.L'] = q(-4 + 3 * math.sin(w + .2), 0, 0)
    p.rot['hand_thumb.L'] = q(0, 8 * max(0, math.sin(2 * w)), 0)
    p.gun = .7 * math.sin(w + 2)
    return p


def stomp(t, stance, stride, lift, low, sway, lean, thump):
    p, w = Pose(), TAU * t
    for S in 'LR':
        p.feet[S] = gait(t, S, stance, stride, lift)
    # Each foot comes down like a dropped safe: the hull drops, then the arms and the rack catch up.
    fall = lambda late: sum(math.exp(-(((t - late - k) % .5) / .5) * 5) for k in (0,)) - .2
    p.loc['hips'] = Vector((sway * math.sin(w), 0, -low - thump * fall(.02) + thump * .6 * math.sin(2 * w - .9)))
    p.rot['spine'] = q(lean + 2.5 * fall(.04), 3.2 * math.sin(w), 6 * math.cos(w))
    p.rot['chest'] = q(1.5 * fall(.08), 1.2 * math.sin(w - .6), 3 * math.cos(w))
    p.rot['head'] = q(-lean * .7 - 2 * fall(.1), 0, -7 * math.cos(w))
    p.rot['shoulder_rack'] = q(-3.5 * fall(.10), 2 * math.sin(w - .8), 0)
    p.rot['upper_arm.L'] = q(-22 * math.cos(w) - 4, 0, 0)
    p.rot['forearm.L'] = q(-14 - 10 * math.cos(w - .5), 0, 0)
    p.rot['upper_arm.R'] = q(5 * math.cos(w), 0, 0)
    p.gun = 1.6 * fall(.08)
    return p


def walk(t):
    return stomp(t, .62, .74, .17, .07, .035, 4, .05)


def run(t):
    return stomp(t, .42, .90, .24, .10, .025, 10, .07)


def brace(p, k):
    """Feet apart, one ahead, sat down behind the gun."""
    p.feet['L'] = (.13 * k, 0, 0); p.feet['R'] = (-.10 * k, 0, 0)
    p.loc['hips'] = Vector((0, .02 * k, -.085 * k))


def attack(t):
    # Eight frames, two kicks, and a barrel every thirty degrees: it starts where it ends, so it can loop on and on.
    p, w = Pose(), TAU * t
    kick = .5 + .5 * math.cos(2 * w)
    brace(p, 1)
    p.rot['spine'] = q(5 - 1.6 * kick, 0, -3)
    p.rot['chest'] = q(0, .7 * math.sin(2 * w), -1.6 * kick)
    p.rot['upper_arm.R'] = q(9 * kick, 0, 0)                  # the elbow is driven back, the gun stays level
    p.gun = -1.2 * kick
    p.rot['gun_barrels'] = q(0, 240 * t, 0)
    p.rot['head'] = q(-3, 0, 3 + math.sin(4 * w))
    p.rot['upper_arm.L'] = q(-16, 0, 0); p.rot['forearm.L'] = q(-24 + 2 * kick, 0, 0)
    p.rot['shoulder_rack'] = q(1.4 * kick, 0, 0)
    return p


def special(t):
    p, s = Pose(), t * .6
    down, kick, over = smooth(0, .14, s), pulse(s, .2, .03, .3), smooth(.42, .6, s)
    k = down * (1 - over)
    brace(p, 1.3 * k)
    p.loc['hips'] = p.loc['hips'] + Vector((0, .10 * kick * (1 - over), -.05 * kick * (1 - over)))
    p.rot['spine'] = q(12 * k - 26 * kick * (1 - over), 0, 7 * k + 9 * kick * (1 - over))
    p.rot['chest'] = q(-6 * kick * (1 - over), -4 * kick * (1 - over), 0)
    p.rot['shoulder_rack'] = q(6 * k - 30 * kick * (1 - over), 0, -4 * k)
    p.loc['shoulder_rack'] = Vector((0, .12 * kick * (1 - over), 0))
    p.rot['head'] = q(-8 * k + 14 * kick * (1 - over), 0, -6 * k)
    p.rot['upper_arm.L'] = q(-34 * k + 40 * kick * (1 - over), -10 * k, 0)
    p.rot['forearm.L'] = q(-40 * k, 0, 0); p.rot['hand_thumb.L'] = q(0, 25 * k, 0)
    p.rot['upper_arm.R'] = q(10 * k, 0, 0)
    p.gun = 5 * k - 9 * kick * (1 - over)
    return p


def hit(t):
    p, s = Pose(), t * .4
    k = pulse(s, .06, .06, .28) * (1 - smooth(.3, .4, s))
    ring = k * math.sin(s * 60)
    p.loc['hips'] = Vector((.02 * k, .06 * k, -.05 * k))
    p.feet['R'] = (-.05 * k, 0, 0)
    p.rot['spine'] = q(-13 * k, 3 * ring, 12 * k)
    p.rot['head'] = q(-10 * k, 7 * ring, -10 * k)
    p.rot['shoulder_rack'] = q(-8 * k, 5 * ring, 0)
    p.rot['upper_arm.L'] = q(-24 * k, -14 * k, 0); p.rot['forearm.L'] = q(-20 * k, 0, 0)
    p.gun = -8 * k
    return p


DIE_S = 1.6


def drop(s, start, frm, to, spin, last, hop):
    """A piece that breaks loose at `start`: thrown from `frm` to `to`, turning to `last` (degrees), one bounce."""
    k = max(0.0, min(1.0, (s - start) / hop))
    at = frm.translation.lerp(Vector(to), k)
    at.z = frm.translation.z + (to[2] - frm.translation.z) * k * k + .9 * hop * k * (1 - k)
    again = max(0.0, min(1.0, (s - start - hop) / .24))
    at.z += .09 * math.sin(math.pi * again)
    r = frm.to_quaternion().slerp(q(*last), min(1, k * 1.0)) @ q(*(a * math.sin(math.pi * again) for a in spin))
    return Matrix.Translation(at) @ r.to_matrix().to_4x4()


LOOSE = {   # what falls off: when, where it lands (its joint), the turn it takes at the bounce, how it lies, how long it falls
    'shoulder_rack': (.34, (1.02, .42, .22), (10, 14, 0), (0, 82, 24), .46),
    'upper_arm.R': (.56, (-1.16, -.50, .20), (0, 10, 6), (74, -78, 10), .36),
    'head': (.98, (.22, -1.36, .17), (30, 0, 0), (128, 24, 30), .34),
}


def die(t, loose=True):
    p, s = Pose(), t * DIE_S
    jolt = pulse(s, .07, .07, .25)
    sag, fall = smooth(.12, .55, s), max(0.0, min(1.0, (s - .52) / .5)) ** 2.2
    thud = math.sin(math.pi * max(0.0, min(1.0, (s - 1.02) / .2)))
    p.loc['hips'] = Vector((.03 * sag, .05 * jolt - .10 * fall, -.05 * jolt - .42 * sag - .24 * fall))
    p.rot['hips'] = q(6 * sag + 70 * fall - 4 * thud, 0, 0)
    p.feet['L'] = (-.16 * sag - .16 * fall, 0, 52 * sag + 20 * fall); p.feet['R'] = (-.02 * sag - .34 * fall, 0, 38 * sag + 36 * fall)
    p.rot['spine'] = q(-14 * jolt + 9 * sag + 6 * fall, 7 * sag * (1 - fall), -8 * sag)
    p.rot['chest'] = q(4 * sag, -5 * sag * (1 - fall), 5 * jolt)
    p.rot['head'] = q(-16 * jolt + 22 * sag, 0, 14 * sag)
    p.rot['upper_arm.L'] = q(-30 * jolt + 6 * sag + 14 * fall, -26 * fall - 12 * jolt, 0)
    p.rot['forearm.L'] = q(-26 * jolt + 14 * sag + 6 * fall, 0, 0)
    p.rot['shoulder_rack'] = q(0, 24 * smooth(.16, .34, s), 0)
    p.gun = -10 * jolt + 34 * smooth(.14, .5, s)
    if loose:
        for b, (at, to, spin, last, hop) in LOOSE.items():
            if s > at:
                frm = die(at / DIE_S, False).local()[0][b]
                p.free[b] = drop(s, at, frm, to, spin, last, hop)
                if b == 'upper_arm.R':
                    p.gun = None; p.rot['forearm.R'] = q(20, 0, 0)
    return p


# name, frames at 30 a second, loops, pose. Two seconds of idle hold fifteen whole shudders.
CLIPS = (('idle', 60, True, idle), ('walk', 30, True, walk), ('run', 18, True, run), ('attack', 8, True, attack),
         ('special', 18, False, special), ('hit', 12, False, hit), ('die', 48, False, die))


def clips(obj, rig):
    """Bake every clip to plain keys. Whatever would sink under the street is lifted out of it."""
    me = obj.data
    co = np.empty(len(me.vertices) * 3, np.float32); me.vertices.foreach_get('co', co)
    co = np.c_[co.reshape(-1, 3), np.ones(len(me.vertices), np.float32)]
    names = [g.name for g in obj.vertex_groups]
    own = np.array([names[max(v.groups, key=lambda g: g.weight).group] for v in me.vertices])
    pts = {b: co[own == b] for b in BONES}
    kids = lambda top: {b for b in BONES if any(a == top for a in chain(b))}

    def lowest(W, bones):
        return min((float((pts[b] @ np.array(W[b] @ Matrix.Translation(-J[b])).T)[:, 2].min()) for b in bones if len(pts[b])), default=0)
    rig.animation_data_create()
    bpy.context.scene.render.fps = FPS
    for name, n, loop, fn in CLIPS:
        act = bpy.data.actions.new(name); act.use_fake_user = True
        rig.animation_data.action = act
        rows = []
        for f in range(n + 1):
            p = fn(f / n)
            for S in 'LR':                                 # a pitched foot digs its toe or heel in: carry it higher
                under = lowest(p.local()[0], {f'foot.{S}'})
                if under < 0:
                    ahead, up, toe = p.feet[S]
                    p.feet[S] = (ahead, up - under, toe)
            if name == 'die':
                for b in list(p.free):
                    under = lowest(p.local()[0], kids(b))
                    if under < 0:
                        p.free[b] = Matrix.Translation((0, 0, -under)) @ p.free[b]
                body_ = {b for b in BONES if not any(a in p.free for a in chain(b)) and not b.startswith('foot')}
                for _ in range(4):                         # knees rise by less than the hips do: a few goes
                    under = lowest(p.local()[0], body_)
                    if under < 0:
                        p.loc['hips'] = p.loc['hips'] + Vector((0, 0, -under))
            W, L = p.local()
            rows.append((W, L))
        moved = {b for b in BONES if any(L[b].translation.length > 1e-4 for _, L in rows)}
        last = {}
        for f, (_, L) in enumerate(rows):
            for b in BONES:
                if b in ('muzzle', 'rack', 'root'):
                    continue
                pb = rig.pose.bones[b]
                pb.rotation_mode = 'QUATERNION'
                r = L[b].to_quaternion()
                if b in last and last[b].dot(r) < 0:
                    r.negate()
                last[b] = r
                pb.rotation_quaternion = r
                pb.keyframe_insert('rotation_quaternion', frame=f)
                if b in moved:
                    pb.location = L[b].translation
                    pb.keyframe_insert('location', frame=f)
        for fc in curves(act):
            for k in fc.keyframe_points:
                k.interpolation = 'LINEAR'
        lows = [lowest(W, BONES) for W, _ in rows]
        print(f'  {name}: {n / FPS:.2f} s, lowest point {min(lows) * 100:.1f} to {max(lows) * 100:.1f} cm' + pace(name, rows, n))
    rig.animation_data.action = None
    for pb in rig.pose.bones:
        pb.location = (0, 0, 0); pb.rotation_quaternion = (1, 0, 0, 0)


def chain(b):
    while b:
        yield b
        b = BONES[b][0]


def curves(act):
    if hasattr(act, 'fcurves'):
        return list(act.fcurves)
    return [fc for la in act.layers for st in la.strips for bag in st.channelbags for fc in bag.fcurves]


def pace(name, rows, n):
    """How fast the planted foot carries the body: the client plays the clip at speed / pace."""
    if name not in ('walk', 'run'):
        return ''
    ys = [W['foot.L'].translation.y for W, _ in rows]
    stance = .62 if name == 'walk' else .42
    k = int(n * stance * .65)
    return f', carries {(ys[k] - ys[0]) / k * FPS:.2f} m/s'


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', default=os.path.join(HERE, '..', '..', 'src', 'assets', 'warfare', 'models', 'characters'))
    ap.add_argument('--quick', action='store_true'); ap.add_argument('--blend')
    a = ap.parse_args()
    random.seed(1)
    obj, rig = build(512 if a.quick else 1024)
    clips(obj, rig)
    if a.blend:
        bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(a.blend))
    if a.quick:
        return
    path = os.path.abspath(os.path.join(a.out, 'form_machine.glb'))
    export.glb(path, [rig, obj])
    ship(path)


def ship(path):
    """The Forge's packing (forge.py), and one LOD. It asks for a third of the triangles and stops at 41%:
    a looser error limit drops the deck louvres and turns their fire into two bare squares. Clips keep 30 keys a second, or the barrels skip."""
    import importlib.util
    spec = importlib.util.spec_from_file_location('forge_cli', os.path.join(HERE, 'forge.py'))
    cli = importlib.util.module_from_spec(spec); spec.loader.exec_module(cli)
    low = path[:-4] + '_lod1.glb'
    lod._run(['-i', path, '-o', low, '-si', '0.33', '-sp', '-se', '0.03', '-noq', '-kn', '-km', '-ke', '-af', str(FPS)], lod.PACK)
    for p in (path, low):
        n = lod.tris(p)
        assert cli.compress(p), p
        print(f'{os.path.basename(p)}: {n} triangles, {os.path.getsize(p) // 1024} KB')


if __name__ == '__main__':
    main()
