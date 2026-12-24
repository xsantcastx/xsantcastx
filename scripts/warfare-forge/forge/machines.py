"""The machines (docs/warfare/design/machines.md): drone, sentinel, mender, colossus.

Each is one skinned mesh with one baked material and rigid weights (every part 100% on one bone), so it
draws in one call; the game moves the bones by code (client/machines3d.ts), so there are no clips.

How a machine is made, the way hard-surface game art is:
  1. RIG[<kind>]   the joints: name, parent, place, and the way the joint looks. Bones sit on the axles.
  2. Kit           every shape is made twice from one outline: a low copy with a one-step chamfer for the
                   game (with weighted normals) and a high copy with round edges. Seams, bolts, vents and
                   stencils (`seam`, `bolts`, `vent`, `text`) live on the high copy only and are baked in.
  3. share()       a leg, wheel, rotor or cannon is built and baked once, then copied to its other bones
                   after the bake: four legs share one patch of the texture, four times as sharp.
  4. bake.bake     colour, normal, ORM and glow, high to low.

Blender space while building: metres, Z up, the machine faces -Y, its left is +X. In glTF that is +Z
forward, +Y up, +X left. `rig_card()` writes the joints in glTF space for the game."""
import json
import math
import os
from contextlib import contextmanager

import bmesh
import bpy
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

from . import bake, export, mats, texlib, util
from .mats import G, _add, _math, _mix, _mul, _noise, _ramp, _ramp_f, _vmul, _warp, rgb

COLD, ORANGE = '#bfe8ff', '#ff8a30'


def T(x=0.0, y=0.0, z=0.0):
    return Matrix.Translation((x, y, z))


def R(axis, deg):
    return Matrix.Rotation(math.radians(deg), 4, axis)


def along(a, b):
    """A frame on `a` whose Z runs to `b`, X stays X. Its +Y is the outer (armoured) side of a limb."""
    a, b = Vector(a), Vector(b)
    z = (b - a).normalized()
    x = Vector((1, 0, 0)); x = (x - z * x.dot(z)).normalized()
    y = z.cross(x)
    M = Matrix((x, y, z)).transposed().to_4x4()
    M.translation = a
    return M


# --------------------------------------------------------------------------------------------- the rigs
# (bone, parent, (x, y, z), yaw): Blender metres. `yaw` turns the joint about the vertical (0 looks
# forward), so a splayed leg bends about its own X axis.
def _leg_rig(i, hip, yaw, knee, foot):
    M = T(*hip) @ R('Z', yaw)
    return [(f'hip_{i}', 'body', tuple(hip), yaw), (f'knee_{i}', f'hip_{i}', tuple(M @ Vector(knee)), yaw),
            (f'foot_{i}', f'knee_{i}', tuple(M @ Vector(foot)), yaw)]


S_HIP, S_KNEE, S_FOOT = 0.40, (0, -0.40, 0.32), (0, -0.82, -0.70)      # sentinel: radius of the hips; joints in the leg's plane
S_YAW = (45, -45, 135, -135)                                          # front left, front right, back left, back right
C_HIP, C_KNEE, C_FOOT = (0.74, 0.02, 2.12), (0, 0.50, -0.88), (0, -0.14, -1.80)
M_ARM, M_ELB, M_TIP, M_YAW = (0.33, -0.33, 0.62), (0, -0.06, 0.42), (0, -0.60, 0.12), -8
D_ROT = (0.262, 0.250, 0.225)

RIG = {
    'drone': [('root', None, (0, 0, 0), 0), ('body', 'root', (0, 0, 0.20), 0), ('eye', 'body', (0, -0.150, 0.195), 0)]
    + [(f'rotor_{i + 1}', 'body', (sx * D_ROT[0], sy * D_ROT[1], D_ROT[2]), 0)
       for i, (sx, sy) in enumerate(((1, -1), (-1, -1), (1, 1), (-1, 1)))],
    'sentinel': [('root', None, (0, 0, 0), 0), ('body', 'root', (0, 0, 0.84), 0), ('turret', 'body', (0, 0, 1.0), 0),
                 ('barrel', 'turret', (0, -0.16, 1.15), 0)]
    + [b for i, y in enumerate(S_YAW) for b in _leg_rig(i + 1, (S_HIP * math.sin(math.radians(y)), -S_HIP * math.cos(math.radians(y)), 0.80), y, S_KNEE, S_FOOT)],
    'mender': [('root', None, (0, 0, 0), 0), ('body', 'root', (0, 0, 0.36), 0), ('head', 'body', (0, -0.36, 0.66), 0)]
    + [(f'wheel_{i + 1}', 'body', (sx * 0.40, sy * 0.35, 0.19), 0) for i, (sx, sy) in enumerate(((1, -1), (-1, -1), (1, 1), (-1, 1)))]
    + [b for s, side in ((1, 'l'), (-1, 'r')) for M in [T(s * M_ARM[0], M_ARM[1], M_ARM[2]) @ R('Z', s * M_YAW)]
       for b in ((f'arm_{side}', 'body', tuple(M.translation), s * M_YAW), (f'elbow_{side}', f'arm_{side}', tuple(M @ Vector(M_ELB)), s * M_YAW),
                 (f'tip_{side}', f'elbow_{side}', tuple(M @ Vector(M_TIP)), s * M_YAW))],
    'colossus': [('root', None, (0, 0, 0), 0), ('body', 'root', (0, 0, 2.15), 0), ('turret', 'body', (0, 0, 2.50), 0),
                 ('cannon_l', 'turret', (1.22, -0.05, 3.22), 0), ('cannon_r', 'turret', (-1.22, -0.05, 3.22), 0),
                 ('core', 'turret', (0, 0.80, 3.14), 0)]
    + [(f'{n}_{side}', p.replace('*', side), (s * C_HIP[0], C_HIP[1] + d[1], C_HIP[2] + d[2]), 0)
       for s, side in ((1, 'l'), (-1, 'r')) for n, p, d in (('hip', 'body', (0, 0, 0)), ('knee', 'hip_*', C_KNEE), ('foot', 'knee_*', C_FOOT))],
}
MUZZLE = {'sentinel': {'barrel': (0, -1.34, 1.15)}, 'mender': {}, 'drone': {'eye': (0, -0.235, 0.195)},
          'colossus': {'cannon_l': (1.22, -1.98, 3.22), 'cannon_r': (-1.22, -1.98, 3.22)}}


def rig_card():
    """Every joint in glTF space (metres, Y up, facing +Z), for the code that moves them."""
    def g(p):
        return [round(p[0], 4), round(p[2], 4), round(-p[1], 4)]
    out = {'about': 'Joints of the machines, written by forge/machines.py (rig_card). glTF space: metres, Y up, facing +Z, +X is the '
                    "machine's left. `at` is the joint in the model's space at rest; `yaw` (degrees about +Y) is the joint's rest turn, "
                    'already in the GLB node (every other node rotation is identity), so multiply yours onto it: node.quaternion = rest * yours.',
           'axes': {'legs and arms': "rotation.x bends the joint in the limb's own plane (local +Z points outwards along the limb, +Y up): "
                                     'positive tips what hangs below it back and what stands above it forward. rotation.y on a hip swings the leg about the vertical.',
                    'turret': 'rotation.y turns it', 'barrel, cannon_*': 'rotation.x: positive tips the muzzle down; recoil = minus local Z',
                    'wheel_*': 'rotation.x: positive rolls forward', 'rotor_*': 'rotation.y spins it', 'eye, head': 'rotation.y turns, rotation.x: positive looks down',
                    'core': 'a free node: scale or turn it to pulse'}, 'machines': {}}
    for kind, rows in RIG.items():
        P = {n: Vector(p) for n, _, p, _ in rows}
        bones = {}
        for n, par, p, yaw in rows:
            bones[n] = {'parent': par, 'at': g(p), 'local': g(tuple(p)) if not par else None, 'yaw': yaw}
            if par:
                py = next(r[3] for r in rows if r[0] == par)
                d = R('Z', -py) @ (P[n] - P[par])
                bones[n]['local'] = g(d); bones[n]['length_from_parent'] = round(d.length, 4)
            bones[n]['yaw'] = yaw - (next(r[3] for r in rows if r[0] == par) if par else 0)
        e = {'glb': f'machine_{kind}.glb', 'bones': bones}
        if MUZZLE[kind]:
            e['muzzle'] = {b: g(p) for b, p in MUZZLE[kind].items()}
        if kind in ('sentinel', 'colossus'):
            a, b, c = ('hip_1', 'knee_1', 'foot_1') if kind == 'sentinel' else ('hip_l', 'knee_l', 'foot_l')
            e['leg'] = {'thigh': round((P[b] - P[a]).length, 4), 'shin': round((P[c] - P[b]).length, 4), 'ankle_height': round(P[c].z, 4),
                        'knee_points': 'up and out' if kind == 'sentinel' else 'back'}
        if kind == 'mender':
            e['arm'] = {'upper': round((P['elbow_l'] - P['arm_l']).length, 4), 'fore': round((P['tip_l'] - P['elbow_l']).length, 4), 'torch': 0.24}
            e['wheel_radius'] = 0.19
        if kind == 'drone':
            e['hover'] = 'the claws rest on y 0; lift the root (or body) to fly it'
        out['machines'][kind] = e
    return out


def armature(kind):
    arm = bpy.data.armatures.new(kind + '_rig')
    o = util.link(bpy.data.objects.new(f'machine_{kind}_rig', arm))
    bpy.context.view_layer.objects.active = o
    o.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    for n, par, p, yaw in RIG[kind]:
        b = arm.edit_bones.new(n)
        b.head = p; b.tail = Vector(p) + Vector((0, 0, 0.15))       # local Y up, local Z the way it looks: identity in glTF
        b.align_roll(R('Z', yaw).to_3x3() @ Vector((0, -1, 0)))
        if par:
            b.parent = arm.edit_bones[par]
    bpy.ops.object.mode_set(mode='OBJECT')
    return o


# --------------------------------------------------------------------------------------------- surface
def surface(name, color, wear=0.5, dirt=0.5, rust=0.3, rough=0.6, top=0.3, stripes=None, emit=0.0, scale=1.0, seed=1):
    """Old war steel: mottled plate under a real scan (texlib `machine_steel`), a tone of its own per part,
    bright worn edges (the `edge` attribute the Kit writes, broken by noise), oil and rust running down
    from the seams, black grime in every corner, ash on the faces that look up (which is what the game's
    camera sees), mud at the feet. No metal mask: the game's city has no environment map, where metal is black."""
    m = bpy.data.materials.new(name)
    m['forge_kind'], m['forge_color'], m['forge_dirt'] = 'machine', color, dirt
    m.use_nodes = True
    g = G(m)
    obj = g.n('ShaderNodeTexCoord').outputs['Object']
    z = g.n('ShaderNodeSeparateXYZ', Vector=obj).outputs['Z']
    obj = g.n('ShaderNodeVectorMath', _operation='ADD', Vector=obj)
    obj.inputs[1].default_value = (seed * 7.1, seed * 3.3, seed * 1.7)
    obj = obj.outputs[0]
    geo = g.n('ShaderNodeNewGeometry')
    base = rgb(color)
    if emit:
        cell = g.n('ShaderNodeTexVoronoi', _feature='DISTANCE_TO_EDGE', Scale=9.0 * scale)
        g.set(cell, 'Vector', obj)
        k = _ramp_f(g, cell.outputs['Distance'], 0.0, 0.12)
        col = _mix(g, mats._tint(base, (0.75, 0.55, 0.4) if emit > 1.5 else 0.85), base, k)
        b = g.n('ShaderNodeBsdfPrincipled', Roughness=0.4)
        b.inputs['Base Color'].default_value = mats._tint(base, 0.25)
        g.set(b, 'Emission Color', col); g.set(b, 'Emission Strength', 1.0)
        g.link(b.outputs['BSDF'], g.n('ShaderNodeOutputMaterial').inputs['Surface'])
        m['forge_emit'], m['forge_metal'] = 1.0, 0.0
        return m
    wv = _warp(g, obj, 0.25, 2.5 * scale)
    mott = _noise(g, 5 * scale, 6, 0.62, wv).outputs['Fac']
    col = _mix(g, mats._tint(base, 0.7), mats._tint(base, 1.25), _ramp(g, mott, 0.32, 0.7))
    if stripes:
        s = g.n('ShaderNodeSeparateXYZ', Vector=obj)
        d = _add(g, s.outputs['X'], s.outputs['Y'], s.outputs['Z'])
        fr = _math(g, 'FRACT', _math(g, 'MULTIPLY', d, stripes, clamp=False), clamp=False)
        col = _mix(g, col, rgb('#151412'), _ramp(g, fr, 0.49, 0.51))
        paint = _ramp_f(g, _noise(g, 14 * scale, 6, 0.75, wv).outputs['Fac'], 0.56, 0.6)
        col = _mix(g, col, rgb('#2f2f30'), paint)                           # paint gone to the steel
    tone = _add(g, 0.8, _mul(g, geo.outputs['Random Per Island'], 0.42))
    col = _mix(g, col, g.n('ShaderNodeCombineColor', Red=tone, Green=tone, Blue=tone).outputs[0], 1.0, 'MULTIPLY')
    tl = texlib.layer(g, 'machine_paint' if stripes else 'machine_steel', obj, scale)
    if tl and 'albedo' in tl:
        w = tl['w']['albedo']
        a_ = _math(g, 'POWER', tl['albedo'], 1.8, clamp=False)              # the scan's own scuffs, pushed until they show at 5 mm a texel
        k = _math(g, 'MINIMUM', _add(g, 1.0 - w, _mul(g, a_, w)), 2.4, clamp=False)
        col = _mix(g, col, g.n('ShaderNodeCombineColor', Red=k, Green=k, Blue=k).outputs[0], 1.0, 'MULTIPLY')
    up = _math(g, 'MAXIMUM', g.n('ShaderNodeSeparateXYZ', Vector=geo.outputs['Normal']).outputs['Z'], 0.0)
    side = _math(g, 'SUBTRACT', 1.0, up)
    blot = _ramp_f(g, _noise(g, 3.0 * scale, 5, 0.6, wv).outputs['Fac'], 0.4, 0.68)
    warm = _ramp_f(g, _noise(g, 1.7 * scale, 4, 0.6, wv).outputs['Fac'], 0.45, 0.7)
    col = _mix(g, col, g.n('ShaderNodeCombineColor', Red=1.12, Green=0.96, Blue=0.8).outputs[0], _mul(g, warm, 0.9), 'MULTIPLY')
    ash = _mul(g, _mul(g, up, _add(g, 0.35, _mul(g, blot, 0.65))), top)
    col = _mix(g, col, rgb('#6e685e'), ash)
    soot = _ramp_f(g, _noise(g, 4.3 * scale, 6, 0.7, obj).outputs['Fac'], 0.53, 0.68)
    col = _mix(g, col, rgb('#100e0c'), _mul(g, soot, 0.75 * dirt))
    rot = _ramp_f(g, _noise(g, 6.5 * scale, 7, 0.75, wv).outputs['Fac'], 0.6, 0.68)
    col = _mix(g, col, rgb('#54301b'), _mul(g, rot, rust))
    # what ran down: rust first, oil over it
    run = _ramp_f(g, _noise(g, 1.0, 3, 0.55, _vmul(g, obj, (26 * scale, 26 * scale, 1.6 * scale))).outputs['Fac'], 0.5, 0.64)
    pat = _ramp_f(g, _noise(g, 2.2 * scale, 3, 0.5, obj).outputs['Fac'], 0.42, 0.58)
    col = _mix(g, col, rgb('#5b3018'), _mul(g, _mul(g, run, pat), _mul(g, _add(g, 0.2, side), min(1.0, rust * 1.8))))
    run2 = _ramp_f(g, _noise(g, 1.0, 3, 0.55, _vmul(g, obj, (17 * scale, 17 * scale, 1.1 * scale))).outputs['Fac'], 0.52, 0.64)
    oil = _mul(g, _mul(g, run2, side), 0.85 * dirt)
    col = _mix(g, col, rgb('#0a0908'), oil)
    # corners: broad and tight occlusion packed with grime, a little rust at its rim
    ao = _math(g, 'SUBTRACT', 1.0, g.n('ShaderNodeAmbientOcclusion', Distance=0.16 / scale, _samples=8).outputs['AO'])
    ao_t = _math(g, 'SUBTRACT', 1.0, g.n('ShaderNodeAmbientOcclusion', Distance=0.03 / scale, _samples=8).outputs['AO'])
    crease = _math(g, 'MINIMUM', _add(g, _mul(g, ao, 0.75), _mul(g, ao_t, 0.9)), 1.0)
    col = _mix(g, col, rgb('#4a2714'), _mul(g, _mul(g, crease, mott), 0.8 * rust))
    col = _mix(g, col, rgb('#090807'), _math(g, 'MINIMUM', _mul(g, crease, 0.55 + 0.7 * dirt), 0.93))
    low = _math(g, 'MAXIMUM', _math(g, 'SUBTRACT', 1.0, _mul(g, z, 2.6 * scale)), 0.0)
    col = _mix(g, col, rgb('#3a3027'), _mul(g, _mul(g, low, _add(g, 0.3, blot)), 0.6 * dirt))
    # edges rubbed to bare steel, and long scratches
    att = g.n('ShaderNodeAttribute', _attribute_name='edge').outputs['Fac']
    bev = g.n('ShaderNodeBevel', Radius=0.014 / scale, _samples=8)
    dt = g.n('ShaderNodeVectorMath', _operation='DOT_PRODUCT')
    g.set(dt, 0, bev.outputs['Normal']); g.set(dt, 1, geo.outputs['Normal'])
    near = _ramp_f(g, _math(g, 'SUBTRACT', 1.0, dt.outputs['Value']), 0.012, 0.06)
    chip = _ramp_f(g, _noise(g, 16 * scale, 5, 0.7, obj).outputs['Fac'], 0.56 - 0.26 * wear, 0.62 - 0.22 * wear)
    worn = _add(g, 0.3, _mul(g, _ramp_f(g, _noise(g, 3.6 * scale, 4, 0.6, wv).outputs['Fac'], 0.42, 0.62), 0.7))      # rubbed here, still dark there
    edge = _mul(g, _mul(g, _math(g, 'MAXIMUM', _mul(g, att, 0.8), _mul(g, near, 0.6)), _mul(g, chip, worn)), _math(g, 'SUBTRACT', 1.0, _mul(g, crease, 0.8)))
    col = _mix(g, col, rgb('#8f8c84'), _mul(g, edge, min(0.95, 0.35 + wear * 0.6)))
    n_ = _noise(g, 40 * scale, 2, 0.5, _vmul(g, _warp(g, obj, 0.03, 20), (0.12, 1.0, 1.0))).outputs['Fac']
    ab = g.n('ShaderNodeMath', _operation='ABSOLUTE'); g.set(ab, 0, _math(g, 'SUBTRACT', n_, 0.5, clamp=False))
    scr = _mul(g, _math(g, 'SUBTRACT', 1.0, _ramp_f(g, ab.outputs[0], 0.0, 0.016)), _mul(g, pat, wear))
    col = _mix(g, col, rgb('#8d8d8a'), _mul(g, scr, 0.35))
    r = _add(g, rough, _mul(g, edge, -0.22), _mul(g, oil, -0.28), _mul(g, ash, 0.4), _mul(g, mott, 0.12), _mul(g, crease, 0.15), -0.06)
    if tl and 'rough' in tl:
        w = tl['w']['rough']
        r = _mul(g, r, _add(g, 1.0 - w, _mul(g, tl['rough'], w)))
    r = _math(g, 'MINIMUM', _math(g, 'MAXIMUM', r, 0.28), 1.0)
    b = g.n('ShaderNodeBsdfPrincipled', Roughness=r)
    g.set(b, 'Base Color', col)
    if tl and 'height' in tl:
        bump = g.n('ShaderNodeBump', Strength=0.25, Distance=0.004)
        g.set(bump, 'Height', tl['height'])
        g.set(b, 'Normal', bump.outputs['Normal'])
    g.link(b.outputs['BSDF'], g.n('ShaderNodeOutputMaterial').inputs['Surface'])
    m['forge_emit'], m['forge_metal'] = 0.0, 0.0
    return m


PALETTE = {
    'plate': dict(color='#64676a', wear=0.8, dirt=0.45, rust=0.35, rough=0.58, top=0.4),      # armour: the lightest value, seen first
    'frame': dict(color='#2f3235', wear=0.6, dirt=0.6, rust=0.3, rough=0.55, top=0.3),        # structure
    'dark': dict(color='#1d1e20', wear=0.35, dirt=0.6, rust=0.25, rough=0.6, top=0.15),       # machinery, recesses
    'rod': dict(color='#9a9c9c', wear=0.4, dirt=0.55, rust=0.15, rough=0.38, top=0.0),        # piston rods
    'hose': dict(color='#151516', wear=0.1, dirt=0.5, rust=0.05, rough=0.75, top=0.2),
    'rubber': dict(color='#1c1b1a', wear=0.1, dirt=0.8, rust=0.0, rough=0.9, top=0.35),
    'hazard': dict(color='#b98a1e', wear=0.7, dirt=0.55, rust=0.45, rough=0.62, top=0.15, stripes=7.0),
    'yellow': dict(color='#a87a1c', wear=0.7, dirt=0.6, rust=0.5, rough=0.62, top=0.15),
    'paint': dict(color='#d8d5c6', wear=0.0, dirt=0.08, rust=0.12, rough=0.7, top=0.0),        # stencils
    'copper': dict(color='#7a4a2a', wear=0.5, dirt=0.5, rust=0.2, rough=0.45, top=0.1),
    'glow': dict(color=COLD, emit=1.0),
    'core': dict(color=ORANGE, emit=2.0),
}


# --------------------------------------------------------------------------------------------- the kit
def ngon(n, r, sx=1.0, sy=1.0, turn=0.0, at=(0, 0)):
    return [(at[0] + sx * r * math.cos(math.radians(turn) + math.tau * i / n), at[1] + sy * r * math.sin(math.radians(turn) + math.tau * i / n))
            for i in range(n)]


def rect(w, h, c=0.0):
    x, y = w / 2, h / 2
    if not c:
        return [(-x, -y), (x, -y), (x, y), (-x, y)]
    return [(-x + c, -y), (x - c, -y), (x, -y + c), (x, y - c), (x - c, y), (-x + c, y), (-x, y - c), (-x, -y + c)]


def inset(poly, m):
    """A convex outline moved inwards by m."""
    n, out = len(poly), []
    area = sum(poly[i][0] * poly[(i + 1) % n][1] - poly[(i + 1) % n][0] * poly[i][1] for i in range(n))
    s = 1 if area > 0 else -1
    L = []
    for i in range(n):
        a, b = Vector(poly[i]), Vector(poly[(i + 1) % n])
        d = (b - a).normalized()
        nrm = Vector((-d.y, d.x)) * s
        L.append((a + nrm * m, d))
    for i in range(n):
        (p, d), (q, e) = L[i - 1], L[i]
        den = d.x * e.y - d.y * e.x
        if abs(den) < 1e-6:
            out.append(tuple(q)); continue
        t = ((q.x - p.x) * e.y - (q.y - p.y) * e.x) / den
        out.append(tuple(p + d * t))
    return out


class Face:
    """One flat face of a built shape: a place to put details. (a, b) are metres right and up on it."""

    def __init__(self, o, u, v, n, poly):
        self.o, self.u, self.v, self.n, self.poly = o, u, v, n, poly
        self.w = max(p[0] for p in poly) - min(p[0] for p in poly)
        self.h = max(p[1] for p in poly) - min(p[1] for p in poly)

    def pt(self, a, b, h=0.0):
        return self.o + self.u * a + self.v * b + self.n * h

    def frame(self, a=0.0, b=0.0, h=0.0, turn=0.0):
        M = Matrix((self.u, self.v, self.n)).transposed().to_4x4()
        M.translation = self.pt(a, b, h)
        return M @ R('Z', turn)


class Solid:
    def __init__(self, polys, M):
        self.polys, self.M = polys, M

    def face(self, d, up=(0, 0, 1)):
        """The face that looks along d (directions in the frame the shape was built in)."""
        Q = self.M.to_3x3()
        d, up = (Q @ Vector(d)).normalized(), (Q @ Vector(up)).normalized()
        best = max(self.polys, key=lambda q: (round(q[1].dot(d), 2), q[2]))
        pts, n = best[0], best[1]
        v = up - n * up.dot(n)
        if v.length < 0.2:
            alt = Q @ Vector((0, -1, 0)); v = alt - n * alt.dot(n)
        v.normalize(); u = v.cross(n)
        o = sum(pts, Vector()) / len(pts)
        return Face(o, u, v, n, [((p - o).dot(u), (p - o).dot(v)) for p in pts])


class Kit:
    """Builds the low and the high mesh side by side. State: `bone`, the frame `M`, the share tag."""

    def __init__(self, kind, s=1.0):
        self.kind, self.s = kind, s                       # s: size of seams and bolts
        self.mats = {k: surface(k, seed=i + 1, scale={'colossus': 0.6, 'drone': 1.7}.get(kind, 1.0), **d) for i, (k, d) in enumerate(PALETTE.items())}
        self.lo, self.hi, self.bone, self.M, self.tag, self.shares = [], [], 'body', Matrix(), 0, []

    @contextmanager
    def at(self, M, bone=None):
        old = (self.M, self.bone)
        self.M = self.M @ M
        self.bone = bone or self.bone
        yield
        self.M, self.bone = old

    @contextmanager
    def share(self, copies):
        """What is built inside is baked once and copied to each (matrix, {bone: other bone}) after it."""
        self.shares.append(copies)
        self.tag = len(self.shares)
        yield
        self.tag = 0

    # -- plumbing
    def _mesh(self, bm, mat, M, bevel, segs, lim, flat_edges=None):
        bmesh.ops.transform(bm, matrix=M, verts=bm.verts)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.normal_update()
        me = bpy.data.meshes.new('part')
        bm.to_mesh(me)
        o = util.link(bpy.data.objects.new('part', me))
        me.materials.append(self.mats[mat])
        ns = [f.normal.copy() for f in bm.faces]
        if bevel:
            o = util.apply_mod(o, 'BEVEL', width=bevel, segments=segs, limit_method='ANGLE', angle_limit=math.radians(lim), use_clamp_overlap=True)
        me = o.data
        ed = me.attributes.new('edge', 'FLOAT', 'FACE')
        if bevel and len(ns) < 400:
            ed.data.foreach_set('value', [0.0 if any(p.normal.dot(n) > 0.9995 for n in ns) else 1.0 for p in me.polygons])
        tg = me.attributes.new('share', 'INT', 'FACE')
        tg.data.foreach_set('value', [self.tag] * len(me.polygons))
        util.set_group(o, self.bone)
        return o

    def _add(self, make, mat, bevel=0.008, lo=True, lo_bevel=True, hi=True, lim=30, M=None, face_in_kit=False):
        """make(segs_scale) -> bmesh. Puts the low and/or high version in the lists; returns the Solid."""
        M = self.M @ (M or Matrix())
        ref = make(False)
        bmesh.ops.transform(ref, matrix=M, verts=ref.verts)
        bmesh.ops.recalc_face_normals(ref, faces=ref.faces); ref.normal_update()
        polys = [([v.co.copy() for v in f.verts], f.normal.copy(), f.calc_area()) for f in ref.faces]
        frame = self.M if face_in_kit else M
        ref.free()
        if lo:
            bm = make(False)
            o = self._mesh(bm, mat, M, bevel if lo_bevel else 0, 1, lim); bm.free()
            util.shade_smooth(o, math.radians(50))
            self.lo.append(o)
        if hi:
            bm = make(True)
            o = self._mesh(bm, mat, M, bevel, 3, lim); bm.free()
            util.shade_smooth(o, math.radians(40))
            self.hi.append(o)
        return Solid(polys, frame)

    # -- shapes
    def loft(self, rings, mat, bevel=0.008, **kw):
        """rings: [(z, [(x, y), ...]), ...] bottom to top, the same count in each. Flat hulls and wedges."""
        def make(_):
            bm = bmesh.new()
            vs = [[bm.verts.new((x, y, z)) for x, y in ring] for z, ring in rings]
            n = len(vs[0])
            for a, b in zip(vs, vs[1:]):
                for i in range(n):
                    bm.faces.new((a[i], a[(i + 1) % n], b[(i + 1) % n], b[i]))
            bm.faces.new(vs[0][::-1]); bm.faces.new(vs[-1])
            return bm
        return self._add(make, mat, bevel, **kw)

    def box(self, at, size, mat, bevel=0.008, rot=(0, 0, 0), taper=(1, 1), shift=(0, 0), **kw):
        """Centre and full size; taper and shift move the top (+Z) face: wedges and leaning plates."""
        x, y, z = size
        M = T(*at) @ R('Z', rot[2]) @ R('Y', rot[1]) @ R('X', rot[0])
        top = [(p[0] * taper[0] + shift[0], p[1] * taper[1] + shift[1]) for p in rect(x, y)]
        return self.loft([(-z / 2, rect(x, y)), (z / 2, top)], mat, bevel, M=M, **kw)

    def beam(self, a, b, w, d, mat, bevel=0.006, taper=(1, 1), over=0.0, **kw):
        """A bar from a to b, w across and d deep; over: how far it runs past both ends."""
        L = (Vector(b) - Vector(a)).length
        with self.at(along(a, b)):
            return self.box((0, 0, L / 2), (w, d, L + 2 * over), mat, bevel, taper=taper, **kw)

    def prism(self, outline, x0, x1, mat, bevel=0.008, **kw):
        """A side view (y, z) pushed out across X."""
        def make(_):
            bm = bmesh.new()
            a = [bm.verts.new((x0, y, z)) for y, z in outline]
            b = [bm.verts.new((x1, y, z)) for y, z in outline]
            n = len(a)
            for i in range(n):
                bm.faces.new((a[i], a[(i + 1) % n], b[(i + 1) % n], b[i]))
            bm.faces.new(a[::-1]); bm.faces.new(b)
            return bm
        return self._add(make, mat, bevel, **kw)

    def lathe(self, prof, mat, segs=10, at=(0, 0, 0), axis='Z', turn=0.0, hi_segs=None, bevel=0.004, closed=False, **kw):
        """Spin (radius, height) about Z (or lay it along X, -Y). closed joins the outline (rings, ducts).
        Six or eight sides stay flat in the high mesh too: that is a nut, not a pipe."""
        A = {'Z': Matrix(), 'X': R('Y', 90), '-X': R('Y', -90), '-Y': R('X', 90), 'Y': R('X', -90)}[axis]
        hs = hi_segs or (segs if segs <= 8 else 32)

        def make(high):
            n = hs if high else segs
            bm = bmesh.new()
            rings = []
            for r, h in prof:
                rings.append([bm.verts.new((r * math.cos(math.radians(turn) + math.tau * i / n), r * math.sin(math.radians(turn) + math.tau * i / n), h))
                              for i in range(n)])
            pairs = list(zip(rings, rings[1:])) + ([(rings[-1], rings[0])] if closed else [])
            for a, b in pairs:
                for i in range(n):
                    bm.faces.new((a[i], a[(i + 1) % n], b[(i + 1) % n], b[i]))
            if not closed:
                bm.faces.new(rings[0][::-1]); bm.faces.new(rings[-1])
            return bm
        flat = hs <= 8
        kw.setdefault('lo_bevel', False)
        return self._add(make, mat, bevel, lim=30 if flat or hs >= 24 else 50, M=T(*at) @ A, face_in_kit=True, **kw)

    def cyl(self, a, b, r, mat, segs=8, r2=None, c=0.0, **kw):
        """A pipe, axle or rod from a to b. c: chamfer on both rims."""
        L = (Vector(b) - Vector(a)).length
        r2 = r if r2 is None else r2
        prof = [(r - c, 0), (r, c), (r2, L - c), (r2 - c, L)] if c else [(r, 0), (r2, L)]
        kw.setdefault('hi_segs', 24)
        with self.at(_aim(a, b)):
            return self.lathe(prof, mat, segs=segs, **kw)

    def tube(self, pts, r, mat='hose', sides=5, steps=3, lo=True, ribs=False):
        """A hose through pts (smoothed). ribs: spring or corrugated hose, on the high mesh."""
        P = [Vector(p) for p in pts]
        path = []
        for i in range(len(P) - 1):
            p0, p1, p2, p3 = P[max(i - 1, 0)], P[i], P[i + 1], P[min(i + 2, len(P) - 1)]
            for j in range(steps):
                t = j / steps
                path.append(0.5 * ((2 * p1) + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t ** 3))
        path.append(P[-1])

        def make(high):
            n = 10 if high else sides
            bm = bmesh.new(); rings = []
            u = None
            for i, p in enumerate(path):
                d = (path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]).normalized()
                u = (u - d * u.dot(d)).normalized() if u else d.orthogonal().normalized()
                w = d.cross(u)
                rings.append([bm.verts.new(p + (u * math.cos(math.tau * k / n) + w * math.sin(math.tau * k / n)) * r) for k in range(n)])
            for a, b in zip(rings, rings[1:]):
                for k in range(n):
                    bm.faces.new((a[k], a[(k + 1) % n], b[(k + 1) % n], b[k]))
            bm.faces.new(rings[0][::-1]); bm.faces.new(rings[-1])
            return bm
        self._add(make, mat, 0, lo=lo)
        if ribs:
            for a, b in zip(path, path[1:]):
                for t in (0.25, 0.75):
                    c = a.lerp(b, t); d = (b - a).normalized() * r * 0.25
                    self.cyl(c - d, c + d, r * 1.16, mat, lo=False, hi_segs=10, bevel=0)

    def piston(self, a, b, r, split=0.55, segs=6):
        """A hydraulic ram: dark sleeve, bright rod, eyes at both ends."""
        a, b = Vector(a), Vector(b)
        m = a.lerp(b, split)
        self.cyl(a, m, r, 'frame', segs=segs + 2, bevel=0.003)
        self.cyl(m, b, r * 0.55, 'rod', segs=segs, bevel=0)
        e = (b - a).normalized() * r * 0.5
        self.cyl(m - e, m + e * 0.4, r * 1.22, 'dark', lo=False)

    # -- details on the high mesh, placed on a Face
    def seam(self, F, pts, w=None, closed=False):
        """A panel line: a shallow V laid on the surface; its normals bake as a groove."""
        w = (w or 0.013 * self.s) / 2
        P = [Vector(p) for p in pts] + ([Vector(pts[0])] if closed else [])
        bm = bmesh.new()
        for a, b in zip(P, P[1:]):
            d = (b - a)
            if d.length < 1e-4:
                continue
            d.normalize(); s = Vector((-d.y, d.x)) * w
            a, b = a - d * w * 0.6, b + d * w * 0.6
            q = [[bm.verts.new(F.pt(c.x + s.x * k, c.y + s.y * k, h)) for c in (a, b)] for k, h in ((-1, 0.0036), (0, 0.0012), (1, 0.0036))]
            for r0, r1 in zip(q, q[1:]):
                bm.faces.new((r0[0], r0[1], r1[1], r1[0]))
        self._floater(bm, 'dark', F.n)

    def _floater(self, bm, mat, n):
        bm.normal_update()
        bmesh.ops.reverse_faces(bm, faces=[f for f in bm.faces if f.normal.dot(n) < 0])
        me = bpy.data.meshes.new('floater'); bm.to_mesh(me); bm.free()
        o = util.link(bpy.data.objects.new('floater', me))
        me.materials.append(self.mats[mat])
        me.attributes.new('edge', 'FLOAT', 'FACE')
        me.attributes.new('share', 'INT', 'FACE').data.foreach_set('value', [self.tag] * len(me.polygons))
        util.set_group(o, self.bone); util.shade_smooth(o)
        self.hi.append(o)

    def border(self, F, m=None):
        self.seam(F, inset(F.poly, m or 0.035 * self.s), closed=True)

    def bolt(self, F, a, b, r=None, mat='frame'):
        r = r or 0.013 * self.s
        old, self.M = self.M, F.frame(a, b, 0.0, 17)
        self.lathe([(r * 1.5, 0), (r * 1.5, r * 0.18)], 'dark', segs=12, lo=False, hi_segs=12, bevel=0)
        self.lathe([(r, 0), (r, r * 0.55), (r * 0.8, r * 0.7)], mat, segs=6, lo=False, bevel=0)
        self.M = old

    def bolts(self, F, m=None, r=None, mat='frame'):
        for a, b in inset(F.poly, m or 0.04 * self.s):
            self.bolt(F, a, b, r, mat)

    def row(self, F, a0, b0, a1, b1, n, r=None):
        for i in range(n):
            t = i / max(n - 1, 1)
            self.bolt(F, a0 + (a1 - a0) * t, b0 + (b1 - b0) * t, r)

    def patch(self, F, a, b, w, h, mat='plate', t=0.006, turn=0.0, c=0.0, lo=False, bevel=0.003, poly=None, **kw):
        """A thin plate laid on a face; lo=True puts it in the game mesh too (thick armour)."""
        old, self.M = self.M, F.frame(a, b, 0.0, turn)
        S = self.loft([(-0.004, poly or rect(w, h, c)), (t, poly or rect(w, h, c))], mat, bevel, lo=lo, **kw)
        self.M = old
        return S

    def vent(self, F, a, b, w, h, n=4, turn=0.0):
        """A grille: black mouth, a frame, tilted slats."""
        old, self.M = self.M, F.frame(a, b, 0.0, turn)
        f = 0.012 * self.s
        self.loft([(-0.002, rect(w, h)), (0.0015, rect(w, h))], 'dark', 0, lo=False)
        for s in (-1, 1):
            self.box((s * w / 2, 0, 0.004), (f, h + f, 0.012), 'frame', 0.002, lo=False)
            self.box((0, s * h / 2, 0.004), (w + f, f, 0.012), 'frame', 0.002, lo=False)
        for i in range(n):
            self.box((0, h * ((i + 0.5) / n - 0.5), 0.003), (w, h / n * 0.62, 0.004), 'frame', 0, rot=(28, 0, 0), lo=False)
        self.M = old

    def text(self, F, a, b, s, size, mat='paint', turn=0.0):
        """Stencilled letters (Blender's own built-in font)."""
        cu = bpy.data.curves.new('t', 'FONT'); cu.body = s; cu.size = size; cu.align_x, cu.align_y = 'CENTER', 'CENTER'
        cu.offset = size * 0.025; cu.space_character = 1.12
        o = util.link(bpy.data.objects.new('t', cu)); bpy.context.view_layer.update()
        o = util.bake_mesh(o)
        bm = bmesh.new(); bm.from_mesh(o.data)
        bmesh.ops.transform(bm, matrix=F.frame(a, b, 0.0028, turn), verts=bm.verts)
        bpy.data.objects.remove(o)
        self._floater(bm, mat, F.n)

    def armour(self, F, m, t, mat='plate', bevel=0.01, bolts=True, seam=False, poly=None, c=1.0):
        """A thick plate standing on a face, m inside its rim: the layered armour every machine wears.
        c shrinks its outer face, for sloped edges. Returns the plate, to put more on."""
        p = poly or inset(F.poly, m)
        old, self.M = self.M, F.frame()
        S = self.loft([(-0.01, p), (t, [(x * c, y * c) for x, y in p])], mat, bevel)
        self.M = old
        G_ = S.face((0, 0, 1), (0, 1, 0))
        if bolts:
            self.bolts(G_)
        if seam:
            self.border(G_, 0.06 * self.s)
        return G_


def _aim(a, b):
    a, b = Vector(a), Vector(b)
    M = (b - a).to_track_quat('Z', 'Y').to_matrix().to_4x4()
    M.translation = a
    return M


# --------------------------------------------------------------------------------------------- assembly
def _tag_faces(obj):
    bm = bmesh.new(); bm.from_mesh(obj.data)
    return bm, bm.faces.layers.int['share'], bm.verts.layers.deform.verify()


def cull_hidden(obj):
    """Drop low faces buried in the rest of their own bone: nobody sees them and they eat the texture."""
    names = [g.name for g in obj.vertex_groups]
    bm = bmesh.new(); bm.from_mesh(obj.data)
    dl = bm.verts.layers.deform.verify()
    byb = {}
    ring = {names.index('turret'): names.index('body')} if 'turret' in names else {}       # a turret only turns on its ring: one body here
    for f in bm.faces:
        b = next(iter(f.verts[0][dl].keys()))
        byb.setdefault(ring.get(b, b), []).append(f)
    dirs = [Vector((math.cos(a * 2.4) * math.sqrt(1 - z * z), math.sin(a * 2.4) * math.sqrt(1 - z * z), z)) for a, z in ((i, (i + 0.5) / 26) for i in range(26))]
    dead = []
    for gi, faces in byb.items():
        idx, co, polys = {}, [], []
        for f in faces:
            p = []
            for v in f.verts:
                if v.index not in idx:
                    idx[v.index] = len(co); co.append(v.co.copy())
                p.append(idx[v.index])
            polys.append(p)
        tree = BVHTree.FromPolygons(co, polys)
        for f in faces:
            n = f.normal
            q = n.to_track_quat('Z', 'Y')
            c = f.calc_center_median()
            pts = [c] + [c.lerp(v.co, 0.85) for v in f.verts]
            if all(tree.ray_cast(p + n * 0.0015, q @ d)[0] is not None for p in pts for d in dirs):
                dead.append(f)
    n = sum(len(f.verts) - 2 for f in dead)
    bmesh.ops.delete(bm, geom=dead, context='FACES')
    bm.to_mesh(obj.data); bm.free()
    print(f'  [machines] {n} hidden tris dropped ({len(names)} bones)')
    return obj


def spend_texels(obj):
    """UV islands sized by what the game's high camera sees: tops grow, undersides and flat glow shrink."""
    bm = bmesh.from_edit_mesh(obj.data)
    uv = bm.loops.layers.uv.active
    glow = {i for i, m in enumerate(obj.data.materials) if m.name.split('.')[0] in ('glow', 'core')}
    todo = set(bm.faces)
    while todo:
        isl, stack = [], [todo.pop()]
        while stack:
            f = stack.pop(); isl.append(f)
            for l in f.loops:
                for m in l.edge.link_loops:
                    if m.face in todo and (m[uv].uv - l.link_loop_next[uv].uv).length < 1e-5 and (m.link_loop_next[uv].uv - l[uv].uv).length < 1e-5:
                        todo.discard(m.face); stack.append(m.face)
        a = sum(f.calc_area() for f in isl) or 1e-9
        z = sum(f.normal.z * f.calc_area() for f in isl) / a
        k = 0.4 if isl[0].material_index in glow else 0.45 if z < -0.6 else 0.8 if z < -0.2 else 1.25 if z > 0.5 else 1.0
        P = [l for f in isl for l in f.loops]
        c = sum((l[uv].uv for l in P), Vector((0, 0))) / len(P)
        for l in P:
            l[uv].uv = c + (l[uv].uv - c) * k
    bmesh.update_edit_mesh(obj.data)


def weigh_normals(obj):
    """Face-weighted normals: big faces stay flat, the chamfer takes the turn. Done before the bake and
    again after the copies are laid, on the same shapes, so the normal map still fits."""
    if 'custom_normal' in obj.data.attributes:
        obj.data.attributes.remove(obj.data.attributes['custom_normal'])
    vg = [g.name for g in obj.vertex_groups]
    o = util.apply_mod(obj, 'WEIGHTED_NORMAL', mode='FACE_AREA_WITH_ANGLE', weight=50, keep_sharp=True)
    for n in vg:
        if n not in o.vertex_groups:
            o.vertex_groups.new(name=n)
    return o


def lay_copies(obj, shares):
    names = [g.name for g in obj.vertex_groups]
    for copies in shares:
        for _, ren in copies:
            for n in ren.values():
                if n not in names:
                    names.append(n); obj.vertex_groups.new(name=n)
    bm, sl, dl = _tag_faces(obj)
    for i, copies in enumerate(shares, 1):
        src = [f for f in bm.faces if f[sl] == i]
        geom = src + list({e for f in src for e in f.edges}) + list({v for f in src for v in f.verts})
        for M, ren in copies:
            new = bmesh.ops.duplicate(bm, geom=geom)['geom']
            vs = [v for v in new if isinstance(v, bmesh.types.BMVert)]
            fs = [f for f in new if isinstance(f, bmesh.types.BMFace)]
            bmesh.ops.transform(bm, matrix=M, verts=vs)
            for v in vs:
                w = dict(v[dl]); v[dl].clear()
                for g, x in w.items():
                    v[dl][names.index(ren.get(names[g], names[g]))] = x
            if M.determinant() < 0:
                bmesh.ops.reverse_faces(bm, faces=fs)
            for f in fs:
                f[sl] = 0
    bm.to_mesh(obj.data); bm.free()
    return obj


def bone_matrix(kind, name):
    n, _, p, yaw = next(r for r in RIG[kind] if r[0] == name)
    return T(*p) @ R('Z', yaw)


def build(spec, out_dir=None, do_bake=True):
    """Build one machine; returns (mesh, rig, path)."""
    util.reset()
    kind = spec['machine']
    k = Kit(kind, s=spec.get('detail', 1.0))
    MAKE[kind](k)
    lo = util.join(k.lo, spec['id'])
    hi = util.join(k.hi, spec['id'] + '_high')
    lo = weigh_normals(cull_hidden(lo))
    have = [m.name for m in lo.data.materials]
    for m in hi.data.materials:                   # the passes walk the low mesh's slots: give it all of them
        if m.name not in have:
            lo.data.materials.append(m)
    master = util.tri_count(lo)
    if do_bake:
        g = spec.get('game', {})
        bake.bake(lo, size=g.get('color', 512), name=spec['id'], samples=spec.get('samples', 4), game=g, high=hi, islands=spend_texels,
                  highpoly={'cage': spec.get('cage', 0.012), 'dents': 0, 'wrinkles': 0, 'ao': 0.25})
    else:
        bpy.data.objects.remove(hi)
    lo = weigh_normals(lay_copies(lo, k.shares))
    lo.name = lo.data.name = spec['id']
    for a in ('edge', 'share'):
        if a in lo.data.attributes:
            lo.data.attributes.remove(lo.data.attributes[a])
    rig = armature(kind)
    lo.parent = rig
    lo.modifiers.new('rig', 'ARMATURE').object = rig
    print(f'  [machines] {spec["id"]}: {master} tris baked, {util.tri_count(lo)} in the game mesh')
    path = None
    if out_dir:
        os.makedirs(out_dir, exist_ok=True)
        path = os.path.join(out_dir, spec['id'] + '.glb')
        export.glb(path, [rig, lo], animations=False)
    return lo, rig, path


# --------------------------------------------------------------------------------------------- sentinel
def hexr(r, sx=1.0, sy=1.0, at=(0, 0)):
    """A hexagon with flat sides to the front and back."""
    return ngon(6, r, sx, sy, 0, at)


def core_housing(k, at, tilt, r, depth, ribs=6, core_bone=None):
    """The weak point: a glowing hexagon in a deep collar, bars arched over it, looking back and up."""
    u = r / 0.2
    with k.at(T(*at) @ R('X', -(90 - tilt))):                          # local Z points backwards (and up by tilt)
        k.lathe([(r * 1.45, -depth), (r * 1.55, -0.02), (r * 1.38, 0.05 * u), (r * 1.1, 0.05 * u), (r * 1.0, -depth * 0.5)], 'frame', segs=6, bevel=0.008 * k.s)
        with k.at(Matrix(), core_bone):
            k.lathe([(r * 1.02, -depth * 0.5), (r * 0.95, -0.02 * u), (r * 0.55, 0.06 * u)], 'core', segs=6, bevel=0)
        for i in range(ribs):
            with k.at(R('Z', 60 * i + 30)):
                w = r * 0.12
                k.box((r * 1.12, 0, 0.07 * u), (r * 0.2, w * 1.6, 0.09 * u), 'plate', 0.004 * k.s, lo_bevel=False)
                k.box((r * 0.70, 0, 0.125 * u), (r * 0.85, w, w), 'dark', 0.004 * k.s, lo_bevel=False, rot=(0, 16, 0))
        k.lathe([(r * 0.34, 0.13 * u), (r * 0.34, 0.165 * u), (r * 0.24, 0.185 * u)], 'frame', segs=6, bevel=0.004 * k.s)


def m_sentinel(k):
    k.bone = 'body'
    hull = k.loft([(0.69, hexr(0.33)), (0.77, hexr(0.51)), (0.89, hexr(0.53)), (0.985, hexr(0.40))], 'frame', 0.014)
    # side armour on the five sides that are not the core, leaving the joints of the hull dark
    for a in (-90, -30, -150, 30, 150):
        d = (math.cos(math.radians(a)), math.sin(math.radians(a)), 0)
        F = hull.face(d)
        P = k.armour(F, 0.02, 0.035, 'plate', 0.012, c=0.94)
        if a == -90:
            k.patch(P, 0, 0.0, 0.30, 0.022, 'glow', t=0.004, lo=True, lo_bevel=False)
        up = hull.face((d[0], d[1], 1.4))
        Q = k.armour(up, 0.035, 0.018, 'plate' if a != -90 else 'hazard', 0.008, bolts=a != -90)
        if a == 30:
            k.text(Q, 0, 0, 'S-07', 0.075)
    k.lathe([(0.30, 0.97), (0.30, 1.0)], 'dark', segs=12, bevel=0.004)
    k.box((0, 0, 0.665), (0.34, 0.46, 0.09), 'dark', 0.015, taper=(1.25, 1.2))
    core_housing(k, (0, 0.50, 0.90), 32, 0.15, 0.22)
    for s in (-1, 1):
        k.tube([(s * 0.14, 0.46, 0.80), (s * 0.24, 0.44, 0.68), (s * 0.20, 0.20, 0.64)], 0.022)
    for s in (-1, 1):                                                  # lockers and a grille low on the flanks
        bx = k.box((s * 0.47, 0.20, 0.80), (0.10, 0.20, 0.13), 'dark', 0.01, rot=(0, 0, s * 30), taper=(0.8, 0.9))
        k.vent(bx.face((s, 0, 0)), 0, 0, 0.14, 0.08, 4)
        k.tube([(s * 0.40, 0.30, 0.98), (s * 0.45, 0.10, 1.01), (s * 0.44, -0.12, 0.99)], 0.016)
    # what the years bolted on: a ram under the chin, a slab welded over one flank, exhausts beside the core
    for s in (-1, 1):
        k.box((s * 0.15, -0.50, 0.735), (0.07, 0.16, 0.10), 'dark', 0.01, rot=(24, 0, s * 8), taper=(0.7, 0.8), lo_bevel=False)
        k.cyl((s * 0.27, 0.40, 0.93), (s * 0.33, 0.52, 1.07), 0.036, 'dark', segs=7, r2=0.042, bevel=0.004)
    slab = k.box((-0.50, -0.02, 0.90), (0.05, 0.34, 0.20), 'yellow', 0.01, rot=(0, -20, 4), taper=(1, 0.8))
    k.bolts(slab.face((-1, 0, 0)), 0.03); k.border(slab.face((-1, 0, 0)), 0.055)
    # one leg, standing at the front left; the other three are the same leg turned round
    H = bone_matrix('sentinel', 'hip_1')
    copies = [(bone_matrix('sentinel', f'hip_{i}') @ H.inverted(), {f'{n}_1': f'{n}_{i}' for n in ('hip', 'knee', 'foot')}) for i in (2, 3, 4)]
    K, F_ = S_KNEE, S_FOOT
    with k.share(copies), k.at(H, 'hip_1'):
        k.lathe([(0.10, -0.12), (0.125, -0.09), (0.125, 0.08), (0.095, 0.115)], 'dark', segs=10, bevel=0.006)
        k.lathe([(0.07, 0.11), (0.07, 0.14), (0.045, 0.15)], 'frame', segs=6, bevel=0.004)
        g_ = k.loft([(0.02, [(-0.13, -0.17), (0.13, -0.17), (0.15, 0.02), (-0.15, 0.02)]), (0.135, [(-0.07, -0.13), (0.07, -0.13), (0.09, 0.02), (-0.09, 0.02)])], 'plate', 0.01)
        k.bolts(g_.face((0, -1, 0.6)), 0.03)
        L = (Vector(K)).length
        with k.at(along((0, 0, 0), K)):
            k.box((0, -0.005, L * 0.50), (0.12, 0.12, L * 0.80), 'frame', 0.012, taper=(0.8, 0.9))
            arm = k.loft([(0.10, [(-0.10, 0.03), (0.10, 0.03), (0.085, 0.12), (-0.085, 0.12)]),
                          (0.30, [(-0.105, 0.03), (0.105, 0.03), (0.08, 0.15), (-0.08, 0.15)]),
                          (L + 0.05, [(-0.075, 0.05), (0.075, 0.05), (0.045, 0.115), (-0.045, 0.115)])], 'plate', 0.011)
            F = arm.face((0, 1, 0.25), (0, 0, 1))
            k.border(F, 0.022); k.text(F, 0, -0.02, '07', 0.095)
            k.piston((0, -0.10, 0.06), (0, -0.085, L * 0.92), 0.03)
            for s in (-1, 1):
                k.box((s * 0.072, 0, L), (0.03, 0.13, 0.15), 'frame', 0.008, lo_bevel=False)
    with k.share(copies), k.at(H, 'knee_1'):
        k.cyl((-0.115, K[1], K[2]), (0.115, K[1], K[2]), 0.062, 'dark', segs=10, bevel=0.006)
        k.cyl((-0.13, K[1], K[2]), (0.13, K[1], K[2]), 0.032, 'rod', segs=6, bevel=0.003)
        L = (Vector(F_) - Vector(K)).length
        with k.at(along(K, F_)):
            k.box((0, 0, L * 0.50), (0.095, 0.115, L * 0.94), 'frame', 0.011, taper=(0.55, 0.55))
            shin = k.loft([(-0.17, [(-0.018, 0.075), (0.018, 0.075), (0.010, 0.095), (-0.010, 0.095)]),
                           (-0.03, [(-0.065, 0.045), (0.065, 0.045), (0.04, 0.105), (-0.04, 0.105)]),
                           (0.13, [(-0.09, 0.03), (0.09, 0.03), (0.06, 0.125), (-0.06, 0.125)]),
                           (0.70, [(-0.045, 0.028), (0.045, 0.028), (0.028, 0.062), (-0.028, 0.062)])], 'plate', 0.01)
            F = shin.face((0, 1, 0), (0, 0, -1))
            k.border(F, 0.028)
            for t in (0.76, 0.80):
                k.box((0, 0, t), (0.085, 0.10, 0.022), 'dark', 0.004, lo=False)
            k.patch(shin.face((0, 1, 0), (0, 0, -1)), 0, -0.16, 0.10, 0.07, 'hazard', t=0.004)
            k.piston((0, -0.075, 0.05), (0, -0.045, L * 0.62), 0.024)
    with k.share(copies), k.at(H @ T(*F_), 'foot_1'):
        k.cyl((-0.055, 0, 0), (0.055, 0, 0), 0.045, 'dark', segs=8, bevel=0.005)
        k.lathe([(0.115, -0.10), (0.115, -0.075), (0.05, -0.02)], 'frame', segs=6, bevel=0.006)
        for a in (0, 118, -118):
            with k.at(R('Z', a)):
                k.prism([(-0.05, -0.10), (-0.235, -0.10), (-0.225, -0.075), (-0.12, -0.022), (-0.05, -0.02)], -0.038, 0.038, 'plate', 0.008)
    # the turret: a long low hexagon, a cooler on its left, the eye on its right
    k.bone = 'turret'
    k.lathe([(0.265, 1.0), (0.265, 1.035)], 'dark', segs=12, bevel=0.004)
    tur = k.loft([(1.03, hexr(0.24, 1, 1.25, (0, 0.03))), (1.10, hexr(0.30, 1, 1.25, (0, 0.03))), (1.17, hexr(0.29, 1, 1.25, (0, 0.03))), (1.27, hexr(0.17, 1, 1.45, (0, 0.05)))], 'frame', 0.013)
    top = tur.face((0, 0, 1), (0, -1, 0))
    k.vent(top, 0, -0.07, 0.17, 0.17, 4)
    k.border(top, 0.025)
    for a in (-30, -150, 30, 150):
        d = (math.cos(math.radians(a)), math.sin(math.radians(a)), 1.0)
        P = k.armour(tur.face(d), 0.018, 0.026, 'plate', 0.01)
        if a == 30:
            k.text(P, 0, 0, '7', 0.09)
    back = tur.face((0, 1, 0.8))
    k.patch(back, 0, 0, 0.16, 0.08, 'hazard', t=0.005)
    cool = k.box((0.335, 0.05, 1.12), (0.12, 0.34, 0.15), 'dark', 0.012, taper=(0.8, 0.95))
    k.vent(cool.face((1, 0, 0)), 0, 0, 0.28, 0.10, 5, 90)
    k.vent(cool.face((0, 0, 1), (0, -1, 0)), 0, 0, 0.07, 0.28, 7)
    eye = k.loft([(1.14, rect(0.13, 0.20)), (1.29, rect(0.13, 0.20)), (1.335, rect(0.09, 0.15))], 'plate', 0.01, M=T(-0.33, 0.02, 0))
    f = eye.face((0, -1, 0))
    k.lathe([(0.048, -0.01), (0.048, 0.04), (0.038, 0.04)], 'dark', segs=8, at=f.pt(0, -0.005, 0), axis='-Y', bevel=0.003)
    k.lathe([(0.036, 0.03), (0.024, 0.052)], 'glow', segs=8, at=f.pt(0, -0.005, 0), axis='-Y', bevel=0)
    k.patch(eye.face((-1, 0, 0)), 0, 0.03, 0.10, 0.018, 'glow', t=0.004, lo=True, lo_bevel=False)
    k.box((-0.25, 0.03, 1.13), (0.12, 0.12, 0.08), 'dark', 0.008, lo_bevel=False)
    k.tube([(0.30, 0.20, 1.18), (0.26, 0.30, 1.30), (0.10, 0.24, 1.33), (0.05, 0.10, 1.27)], 0.017)
    k.tube([(0.32, -0.10, 1.12), (0.27, -0.26, 1.10), (0.14, -0.34, 1.10)], 0.017)
    k.cyl((-0.14, 0.30, 1.18), (-0.17, 0.36, 1.50), 0.009, 'dark', segs=4, r2=0.004, bevel=0)
    k.cyl((-0.14, 0.30, 1.16), (-0.145, 0.31, 1.24), 0.02, 'frame', segs=6, bevel=0.002)
    for s in (-1, 1):
        k.box((s * 0.115, -0.25, 1.14), (0.05, 0.26, 0.17), 'frame', 0.012, taper=(1, 0.75), shift=(0, 0.02))
    # the lance: a heavy breech, two rails with cold light between them, a square muzzle
    k.bone = 'barrel'
    y, z = -0.16, 1.15
    k.cyl((-0.15, y, z), (0.15, y, z), 0.045, 'rod', segs=8, bevel=0.004)
    br = k.box((0, y - 0.12, z), (0.16, 0.36, 0.16), 'dark', 0.018)
    k.vent(br.face((0, 0, 1), (0, -1, 0)), 0, 0.02, 0.10, 0.20, 5)
    k.lathe([(0.078, 0.28), (0.078, 0.44), (0.055, 0.47), (0.05, 1.08)], 'frame', segs=8, at=(0, y, z), axis='-Y', turn=22.5, bevel=0.006)
    for s in (-1, 1):
        r_ = k.box((s * 0.062, y - 0.72, z + 0.008), (0.042, 0.72, 0.105), 'plate', 0.009)
        k.row(r_.face((s, 0, 0)), -0.28, 0, 0.28, 0, 5)
    k.box((0, y - 0.74, z + 0.045), (0.05, 0.60, 0.022), 'glow', 0, lo_bevel=False)
    for t in (0.50, 0.80):
        k.box((0, y - t, z), (0.19, 0.055, 0.15), 'dark', 0.01, lo_bevel=False)
    mz = k.lathe([(0.075, 1.02), (0.098, 1.05), (0.098, 1.15), (0.08, 1.18)], 'hazard', segs=6, at=(0, y, z), axis='-Y', bevel=0.008)
    k.lathe([(0.045, 1.165), (0.045, 1.186)], 'dark', segs=8, at=(0, y, z), axis='-Y', bevel=0)
    k.tube([(0.06, y - 0.05, z - 0.09), (0.09, y - 0.30, z - 0.13), (0.05, y - 0.55, z - 0.07)], 0.016)


# --------------------------------------------------------------------------------------------- drone
def m_drone(k):
    k.bone = 'body'
    z0 = 0.20
    hull = k.loft([(0.135, hexr(0.085, 1, 1.2)), (0.17, hexr(0.135, 1, 1.25)), (0.225, hexr(0.14, 1, 1.25)), (0.275, hexr(0.08, 1, 1.35, (0, 0.015)))], 'frame', 0.007)
    for a in (-30, -150, 30, 150):
        d = (math.cos(math.radians(a)), math.sin(math.radians(a)), 1.0)
        k.armour(hull.face(d), 0.008, 0.012, 'plate', 0.005, bolts=True)
    brow = k.box((0, -0.135, 0.262), (0.15, 0.12, 0.022), 'plate', 0.006, rot=(-14, 0, 0), taper=(0.75, 0.85))
    k.text(brow.face((0, 0, 1), (0, 1, 0)), 0, 0, 'D3', 0.04)
    pack = k.box((0, 0.10, 0.278), (0.105, 0.13, 0.045), 'dark', 0.007, taper=(0.85, 0.85))
    k.vent(pack.face((0, 0, 1), (0, -1, 0)), 0, 0, 0.07, 0.085, 4)
    k.patch(hull.face((0, 1, 0)), 0, 0, 0.10, 0.025, 'hazard', t=0.003)
    k.patch(hull.face((0, 1, 0.7)), 0, 0, 0.05, 0.012, 'glow', t=0.003, lo=True, lo_bevel=False)
    # ragged aerials: one whole, one bent, one snapped with its wire hanging
    k.cyl((0.045, 0.14, 0.27), (0.065, 0.20, 0.50), 0.0055, 'frame', segs=4, r2=0.003, bevel=0)
    k.tube([(-0.05, 0.13, 0.27), (-0.06, 0.16, 0.36), (-0.10, 0.22, 0.42)], 0.005, 'frame', sides=4, steps=2)
    k.tube([(-0.10, 0.22, 0.42), (-0.12, 0.25, 0.36), (-0.10, 0.28, 0.28)], 0.0035, 'hose', sides=3, steps=2)
    k.cyl((0.0, 0.165, 0.25), (0.0, 0.185, 0.32), 0.008, 'dark', segs=5, bevel=0)
    k.box((0.078, 0.215, 0.475), (0.045, 0.004, 0.02), 'plate', 0, rot=(0, 20, 30), lo_bevel=False)
    # the zap: two prongs under the chin
    for s in (-1, 1):
        k.box((s * 0.03, -0.15, 0.115), (0.014, 0.13, 0.016), 'dark', 0.003, taper=(0.7, 0.9), lo_bevel=False)
        k.box((s * 0.03, -0.215, 0.115), (0.010, 0.02, 0.010), 'glow', 0, lo_bevel=False)
    # one ducted rotor with its arm and claw; the others are its mirror
    X, Y, Zr = D_ROT
    cop = [(Matrix.Diagonal((sx, sy, 1, 1)), {'rotor_1': f'rotor_{i}'}) for i, sx, sy in ((2, -1, 1), (3, 1, -1), (4, -1, -1))]
    with k.share(cop), k.at(T(X, -Y, 0)):
        k.lathe([(0.112, 0.175), (0.128, 0.170), (0.140, 0.190), (0.137, 0.245), (0.122, 0.252), (0.114, 0.240)], 'plate', segs=16, closed=True, bevel=0.003)
        k.lathe([(0.143, 0.198), (0.143, 0.218)], 'hazard', segs=12, bevel=0, lo=False)
        k.lathe([(0.026, 0.165), (0.030, 0.175), (0.030, 0.205), (0.02, 0.212)], 'dark', segs=6, bevel=0.003)
        for a in (20, 140, 260):
            with k.at(R('Z', a)):
                k.box((0.07, 0, 0.182), (0.095, 0.012, 0.014), 'dark', 0, lo_bevel=False)
        with k.at(R('Z', math.degrees(math.atan2(Y, -X)))):
            k.box((0.18, 0, 0.198), (0.10, 0.045, 0.036), 'frame', 0.006, taper=(1, 0.7))
        with k.at(R('Z', math.degrees(math.atan2(-Y, X)))):
            k.beam((0.118, 0, 0.185), (0.158, 0, 0.09), 0.026, 0.018, 'frame', 0.003, over=0.008, lo_bevel=False)
            k.beam((0.158, 0, 0.09), (0.132, 0, 0.0), 0.030, 0.016, 'dark', 0.003, taper=(0.4, 0.6), over=0.004, lo_bevel=False)
    with k.share(cop), k.at(T(X, -Y, Zr), 'rotor_1'):
        k.lathe([(0.02, -0.012), (0.024, 0.0), (0.02, 0.012), (0.006, 0.022)], 'frame', segs=6, bevel=0.002)
        for i in range(5):
            with k.at(R('Z', 72 * i)):
                k.box((0.062, 0, 0.0), (0.09, 0.030, 0.0035), 'dark', 0, rot=(24, 0, 0), lo_bevel=False)
    with k.at(T(0, -0.150, 0.195), 'eye'):
        k.lathe([(0.045, -0.035), (0.075, -0.01), (0.078, 0.03), (0.062, 0.055), (0.050, 0.055), (0.046, 0.045)], 'frame', segs=12, axis='-Y', bevel=0.004)
        k.lathe([(0.047, 0.044), (0.036, 0.062), (0.016, 0.071)], 'glow', segs=10, axis='-Y', bevel=0)
        k.lathe([(0.012, 0.068), (0.010, 0.075)], 'dark', segs=6, axis='-Y', bevel=0)
        for a in (90, 210, 330):
            with k.at(R('Y', a)):
                k.box((0.068, -0.045, 0), (0.026, 0.05, 0.03), 'plate', 0.004, lo_bevel=False)


# --------------------------------------------------------------------------------------------- mender
def m_mender(k):
    k.bone = 'body'
    ch = k.loft([(0.20, ngon(8, 0.34, 0.80, 1.45, 22.5)), (0.28, ngon(8, 0.40, 0.80, 1.45, 22.5)), (0.44, ngon(8, 0.40, 0.80, 1.45, 22.5)), (0.52, ngon(8, 0.33, 0.80, 1.5, 22.5))], 'frame', 0.013)
    front = ch.face((0, -1, 0))
    k.armour(front, 0.015, 0.03, 'hazard', 0.01, bolts=True)
    nose = ch.face((0, -1, 1))
    k.patch(nose, 0, 0, 0.18, 0.022, 'glow', t=0.005, lo=True, lo_bevel=False)
    for s in (-1, 1):
        F = ch.face((s, 0, 0))
        P = k.armour(F, 0.02, 0.028, 'plate', 0.01)
        k.vent(P, 0.0, 0, 0.16, 0.08, 4)
    k.text(k.armour(ch.face((0, 1, 0)), 0.015, 0.02, 'plate', 0.008), 0, 0, 'MND-2', 0.07)
    # fenders
    for sx in (-1, 1):
        for sy in (-1, 1):
            fe = k.loft([(0.405, rect(0.17, 0.40)), (0.43, rect(0.17, 0.40)), (0.455, rect(0.13, 0.26))], 'plate' if sx * sy > 0 else 'plate', 0.008, M=T(sx * 0.40, sy * 0.35, 0))
            f = fe.face((0, 0, 1), (0, 1, 0))
            k.patch(fe.face((sx, 0, 1)), 0, 0, 0.24, 0.028, 'hazard', t=0.004)
            if sx * sy < 0:
                k.text(f, 0, 0, 'M2', 0.085, turn=-90 * sx)
            else:
                k.bolts(f, 0.02)
            k.box((sx * 0.315, sy * 0.35, 0.26), (0.10, 0.10, 0.12), 'dark', 0.01, lo_bevel=False)
    # wheels
    W = bone_matrix('mender', 'wheel_1')
    cop = [(bone_matrix('mender', f'wheel_{i}') @ (Matrix.Diagonal((-1, 1, 1, 1)) if i in (2, 4) else Matrix()) @ W.inverted(), {'wheel_1': f'wheel_{i}'}) for i in (2, 3, 4)]
    with k.share(cop), k.at(W, 'wheel_1'):
        k.lathe([(0.10, -0.065), (0.165, -0.07), (0.19, -0.045), (0.19, 0.045), (0.165, 0.07), (0.115, 0.07), (0.10, 0.04)], 'rubber', segs=12, axis='X', bevel=0.006)
        k.lathe([(0.10, 0.035), (0.085, 0.055), (0.05, 0.06), (0.04, 0.085), (0.03, 0.085)], 'yellow', segs=6, axis='X', bevel=0.005)
        for i in range(14):
            with k.at(R('X', 360 / 14 * i)):
                k.box((0.03 if i % 2 else -0.03, 0, 0.19), (0.07, 0.035, 0.014), 'rubber', 0.003, lo=False)
        for i in range(6):
            with k.at(R('X', 60 * i)):
                k.cyl((0.045, 0.068, 0), (0.062, 0.068, 0), 0.009, 'frame', lo=False, hi_segs=6)
    # the rack: posts, two shelves, what it robbed from the dead machines
    k.box((0, 0.24, 0.535), (0.50, 0.52, 0.03), 'dark', 0.006)
    for x in (-0.235, 0.235):
        for y in (0.0, 0.48):
            k.box((x, y, 0.76), (0.028, 0.028, 0.46), 'frame', 0.004, lo_bevel=False)
        k.box((x, 0.24, 0.98), (0.03, 0.51, 0.03), 'yellow', 0.005, lo_bevel=False)
        k.box((x, 0.24, 0.72), (0.02, 0.48, 0.025), 'frame', 0.004, lo_bevel=False)
    k.box((0, 0.48, 0.98), (0.45, 0.03, 0.03), 'yellow', 0.005, lo_bevel=False)
    k.box((0, 0.24, 0.735), (0.45, 0.46, 0.014), 'dark', 0, lo_bevel=False)
    # top shelf: a gear, a coil, a rotor; between the shelves a spare wheel and plates; two gas bottles on the back
    with k.at(T(-0.09, 0.15, 0.80) @ R('X', 16) @ R('Y', -8)):
        k.lathe([(0.105, -0.022), (0.105, 0.022)], 'copper', segs=10, hi_segs=10, bevel=0.005)
        k.lathe([(0.045, 0.02), (0.045, 0.05)], 'dark', segs=6, bevel=0.004)
        for i in range(10):
            with k.at(R('Z', 36 * i + 18)):
                k.box((0.113, 0, 0), (0.03, 0.028, 0.036), 'copper', 0.003, lo_bevel=False)
    for i in range(4):
        k.lathe([(0.055, 0), (0.07, 0.012), (0.055, 0.024)], 'rod', segs=8, at=(0.12, 0.13, 0.745 + i * 0.034), hi_segs=24, bevel=0)
    pl = k.box((0.05, 0.33, 0.83), (0.30, 0.03, 0.20), 'plate', 0.006, rot=(-18, 0, 6))
    k.border(pl.face((0, -1, 0)), 0.02)
    k.box((-0.10, 0.36, 0.80), (0.16, 0.10, 0.10), 'dark', 0.01, rot=(0, 0, 14))
    k.lathe([(0.09, -0.05), (0.15, -0.05), (0.17, 0), (0.15, 0.05), (0.09, 0.05)], 'rubber', segs=10, at=(0.10, 0.22, 0.60), bevel=0.005)
    for s, c in ((-1, 'plate'), (1, 'frame')):
        k.lathe([(0.05, 0.40), (0.085, 0.43), (0.085, 0.92), (0.05, 0.98), (0.028, 0.985), (0.028, 1.04)], c, segs=8, at=(s * 0.105, 0.60, 0), hi_segs=24, bevel=0.005)
        k.lathe([(0.088, 0.78), (0.088, 0.85)], 'yellow', segs=8, at=(s * 0.105, 0.60, 0), hi_segs=24, bevel=0, lo=False)
        k.box((s * 0.105, 0.60, 1.05), (0.05, 0.02, 0.02), 'copper', 0, lo_bevel=False)
    k.box((0, 0.575, 0.64), (0.40, 0.05, 0.03), 'dark', 0.004, lo_bevel=False)
    k.tube([(-0.105, 0.58, 1.04), (-0.25, 0.42, 1.09), (-0.30, 0.05, 0.86), (-0.31, -0.24, 0.66)], 0.014)
    k.tube([(0.105, 0.58, 1.04), (0.24, 0.40, 1.07), (0.30, 0.05, 0.84), (0.31, -0.24, 0.66)], 0.014, 'copper')
    k.cyl((0, -0.36, 0.48), (0, -0.36, 0.62), 0.055, 'dark', segs=8, bevel=0.005)
    # one arm, its mirror on the other side
    A = bone_matrix('mender', 'arm_l')
    cop = [(Matrix.Diagonal((-1, 1, 1, 1)), {f'{n}_l': f'{n}_r' for n in ('arm', 'elbow', 'tip')})]
    k.bone = 'body'
    with k.share(cop):
        k.box((0.31, -0.32, 0.54), (0.13, 0.16, 0.10), 'frame', 0.01, taper=(0.85, 0.85))
    with k.share(cop), k.at(A, 'arm_l'):
        k.cyl((-0.075, 0, 0), (0.075, 0, 0), 0.062, 'dark', segs=10, bevel=0.006)
        L = Vector(M_ELB).length
        with k.at(along((0, 0, 0), M_ELB)):
            for s in (-1, 1):
                k.box((s * 0.045, 0, L / 2), (0.026, 0.085, L + 0.05), 'plate', 0.007, taper=(1, 0.75))
            k.piston((0, -0.03, 0.05), (0, -0.02, L * 0.9), 0.022)
    with k.share(cop), k.at(A, 'elbow_l'):
        k.cyl((-0.068, M_ELB[1], M_ELB[2]), (0.068, M_ELB[1], M_ELB[2]), 0.048, 'dark', segs=10, bevel=0.005)
        L = (Vector(M_TIP) - Vector(M_ELB)).length
        with k.at(along(M_ELB, M_TIP)):
            f = k.box((0, 0, L * 0.47), (0.066, 0.085, L * 0.98), 'yellow', 0.009, taper=(0.72, 0.62))
            k.border(f.face((0, 1, 0), (0, 0, -1)), 0.018)
            k.patch(f.face((0, 1, 0), (0, 0, -1)), 0, 0.10, 0.10, 0.12, 'hazard', t=0.004)
            k.box((0, 0, -0.07), (0.07, 0.09, 0.09), 'frame', 0.01)
            k.tube([(0, 0.03, -0.09), (0.055, 0.085, 0.12), (0.05, 0.07, 0.34), (0.0, 0.05, L - 0.03)], 0.013)
    with k.share(cop), k.at(A, 'tip_l'):
        k.cyl((-0.045, M_TIP[1], M_TIP[2]), (0.045, M_TIP[1], M_TIP[2]), 0.036, 'dark', segs=8, bevel=0.004)
        with k.at(T(*M_TIP) @ R('X', 180 - 32)):                      # the torch looks down and forward
            k.box((0, 0, 0.045), (0.05, 0.055, 0.08), 'frame', 0.006)
            k.lathe([(0.022, 0.08), (0.030, 0.10), (0.030, 0.15), (0.015, 0.20)], 'copper', segs=8, bevel=0.003)
            k.lathe([(0.013, 0.195), (0.006, 0.24)], 'glow', segs=6, bevel=0)
            k.box((0, 0.045, 0.12), (0.11, 0.010, 0.13), 'plate', 0.004, taper=(0.75, 1), rot=(-16, 0, 0))
    # the lamp
    with k.at(T(0, -0.36, 0.66), 'head'):
        k.lathe([(0.065, -0.05), (0.065, 0.0)], 'dark', segs=8, bevel=0.004)
        for s in (-1, 1):
            k.box((s * 0.115, 0.0, 0.07), (0.025, 0.07, 0.17), 'frame', 0.006, lo_bevel=False)
        k.box((0, 0, 0.0), (0.25, 0.08, 0.03), 'frame', 0.006, lo_bevel=False)
        with k.at(T(0, 0, 0.11) @ R('X', 10)):
            k.lathe([(0.06, -0.10), (0.095, -0.06), (0.105, 0.06), (0.125, 0.10), (0.105, 0.10), (0.092, 0.075)], 'plate', segs=6, axis='-Y', turn=30, bevel=0.007)
            k.lathe([(0.094, 0.074), (0.06, 0.095), (0.02, 0.10)], 'glow', segs=6, axis='-Y', turn=30, bevel=0)
            k.box((0, -0.10, 0.122), (0.20, 0.13, 0.014), 'yellow', 0.004, rot=(8, 0, 0), taper=(0.8, 1), lo_bevel=False)
            k.box((0, 0.02, 0.105), (0.035, 0.08, 0.02), 'glow', 0, lo_bevel=False)


# --------------------------------------------------------------------------------------------- colossus
def m_colossus(k):
    k.bone = 'body'
    pel = k.loft([(1.88, hexr(0.38, 1.0, 0.95)), (2.02, hexr(0.54, 1.0, 0.95)), (2.26, hexr(0.56, 1.0, 0.95)), (2.40, hexr(0.44))], 'frame', 0.03)
    k.armour(pel.face((0, -1, 0)), 0.03, 0.08, 'plate', 0.025, c=0.92)
    k.armour(pel.face((0, 1, 0)), 0.03, 0.06, 'plate', 0.02, c=0.92)
    k.cyl((-0.70, 0.02, 2.12), (0.70, 0.02, 2.12), 0.17, 'dark', segs=10, bevel=0.01)
    k.lathe([(0.42, 2.38), (0.50, 2.42), (0.50, 2.48)], 'dark', segs=14, bevel=0.012)
    for s in (-1, 1):
        k.tube([(s * 0.30, 0.34, 2.10), (s * 0.44, 0.56, 2.22), (s * 0.36, 0.44, 2.46)], 0.05, ribs=True)
        k.tube([(s * 0.22, -0.36, 2.02), (s * 0.34, -0.54, 2.10), (s * 0.30, -0.40, 2.46)], 0.04)
    # a leg, and its mirror
    H = bone_matrix('colossus', 'hip_l')
    cop = [(Matrix.Diagonal((-1, 1, 1, 1)), {f'{n}_l': f'{n}_r' for n in ('hip', 'knee', 'foot')})]
    K, F_ = Vector(C_KNEE), Vector(C_FOOT)
    with k.share(cop), k.at(H, 'hip_l'):
        k.cyl((-0.20, 0, 0), (0.24, 0, 0), 0.33, 'dark', segs=14, c=0.03, bevel=0.012)
        cap = k.lathe([(0.30, 0.22), (0.30, 0.27), (0.22, 0.32)], 'plate', segs=6, axis='X', bevel=0.016)
        f = cap.face((1, 0, 0)); k.bolts(f, 0.05, 0.028); k.lathe([(0.08, 0.31), (0.055, 0.35)], 'rod', segs=8, axis='X', bevel=0.006)
        L = K.length
        with k.at(along((0, 0, 0), K)):
            k.box((0, 0, L * 0.52), (0.34, 0.40, L * 0.80), 'frame', 0.03, taper=(0.9, 0.85))
            th = k.loft([(0.06, [(-0.28, 0.08), (0.28, 0.08), (0.23, 0.32), (-0.23, 0.32)]),
                         (0.40, [(-0.31, 0.04), (0.31, 0.04), (0.24, 0.40), (-0.24, 0.40)]),
                         (L - 0.06, [(-0.24, 0.06), (0.24, 0.06), (0.16, 0.27), (-0.16, 0.27)])], 'plate', 0.028)
            f = th.face((0, 1, 0.3), (0, 0, -1)); k.border(f, 0.06); k.bolts(f, 0.11)
            f = th.face((0, 1, -0.3), (0, 0, -1)); k.bolts(f, 0.06)
            k.box((0.30, -0.02, 0.44), (0.12, 0.24, 0.34), 'dark', 0.016, taper=(0.8, 0.9))
            k.tube([(0.30, -0.10, 0.62), (0.32, -0.16, 0.80), (0.28, -0.10, 0.98)], 0.035)
            for s in (-1, 1):
                k.piston((s * 0.14, -0.26, 0.10), (s * 0.13, -0.20, L - 0.05), 0.065)
                k.box((s * 0.215, 0, L), (0.08, 0.38, 0.40), 'frame', 0.018)
    with k.share(cop), k.at(H, 'knee_l'):
        k.cyl((-0.33, K.y, K.z), (0.33, K.y, K.z), 0.165, 'dark', segs=12, c=0.02, bevel=0.01)
        k.lathe([(0.12, 0.32), (0.12, 0.37), (0.08, 0.40)], 'rod', segs=6, at=(0, K.y, K.z), axis='X', bevel=0.01)
        L = (F_ - K).length
        with k.at(along(K, F_)):
            k.box((0, 0, L * 0.50), (0.32, 0.36, L * 0.92), 'frame', 0.028, taper=(0.9, 0.8))
            # the shin widens to the ground: a pile driver, not a bird's leg
            sh = k.loft([(-0.10, [(-0.15, 0.12), (0.15, 0.12), (0.10, 0.22), (-0.10, 0.22)]),
                         (0.22, [(-0.25, 0.04), (0.25, 0.04), (0.17, 0.33), (-0.17, 0.33)]),
                         (0.80, [(-0.32, 0.0), (0.32, 0.0), (0.24, 0.33), (-0.24, 0.33)]),
                         (1.02, [(-0.27, 0.02), (0.27, 0.02), (0.20, 0.24), (-0.20, 0.24)])], 'plate', 0.028)
            f = sh.face((0, 1, 0), (0, 0, -1)); k.border(f, 0.05); k.bolts(f, 0.1)
            k.vent(f, 0, -0.02, 0.20, 0.20, 5)
            k.patch(sh.face((0, 1, 1), (0, 0, -1)), 0, 0, 0.36, 0.10, 'hazard', t=0.01)
            k.box((0, -0.24, 0.0), (0.36, 0.12, 0.42), 'plate', 0.02, taper=(0.7, 0.6), rot=(10, 0, 0))
            for s in (-1, 1):
                k.piston((s * 0.10, -0.24, 0.24), (s * 0.12, -0.17, L - 0.04), 0.055)
            k.tube([(0.16, -0.14, 0.05), (0.27, -0.14, 0.40), (0.17, -0.08, 0.95)], 0.035)
    with k.share(cop), k.at(H @ T(*C_FOOT), 'foot_l'):
        k.cyl((-0.24, 0, 0), (0.24, 0, 0), 0.15, 'dark', segs=10, bevel=0.01)
        k.loft([(-0.24, hexr(0.42, 0.95, 1.05)), (-0.12, hexr(0.40, 0.95, 1.05)), (0.0, hexr(0.20))], 'frame', 0.022)
        # a hoof in three plates: two in front with a slot between them, one behind
        for s in (-1, 1):
            toe = k.prism([(-0.02, -0.32), (-0.66, -0.32), (-0.70, -0.24), (-0.52, -0.13), (-0.12, -0.08)], s * 0.035, s * 0.40, 'plate', 0.024)
            f = toe.face((0, -0.3, 1), (0, -1, 0)); k.border(f, 0.05); k.bolts(f, 0.09)
            k.patch(toe.face((0, -0.9, 0.7)), 0, 0, 0.28, 0.07, 'hazard', t=0.01)
        k.prism([(0.10, -0.32), (0.56, -0.32), (0.58, -0.25), (0.30, -0.10), (0.12, -0.08)], -0.27, 0.27, 'plate', 0.024)
    # the hull: a hunched back over a low prow, no face; one upright line of cold light, as on the buildings
    k.bone = 'turret'
    k.lathe([(0.46, 2.48), (0.46, 2.56)], 'frame', segs=12, bevel=0.01)
    side = [(-0.62, 2.54), (-1.08, 2.74), (-1.12, 2.98), (-0.34, 3.60), (0.36, 3.72), (0.78, 3.48), (0.84, 2.86), (0.52, 2.54)]
    hull = k.prism(side, -0.74, 0.74, 'frame', 0.05)
    front, slope, crown = hull.face((0, -1, 0.05)), hull.face((0, -0.65, 0.75), (0, 1, 0)), hull.face((0, -0.1, 1), (0, 1, 0))
    for s in (-1, 1):
        # flank armour, stepped twice
        x0, x1 = sorted((s * 0.72, s * 0.86))
        fl = k.prism(inset(side, 0.09), x0, x1, 'plate', 0.03)
        F = fl.face((s, 0, 0)); k.border(F, 0.07)
        k.vent(F, s * 0.30, 0.02, 0.34, 0.30, 6)
        k.row(F, -0.55, -0.36, 0.40, -0.36, 7)
        # deck plates either side of the spine
        w, h = 0.46, slope.h - 0.10
        P = k.armour(slope, 0, 0.06, 'plate', 0.024, poly=[(x + s * 0.44, y) for x, y in rect(w, h, 0.07)], seam=True)
        if s > 0:
            k.text(P, 0, 0.12, 'C', 0.30); k.text(P, 0, -0.12, '01', 0.22)
        else:
            k.patch(P, 0, -0.02, 0.30, 0.16, 'yellow', t=0.008)
        P = k.armour(crown, 0, 0.05, 'plate', 0.022, poly=[(x + s * 0.44, y) for x, y in rect(w, crown.h - 0.08, 0.07)])
        k.vent(P, 0, 0, 0.26, 0.34, 5)
        # prow cheeks
        P = k.armour(front, 0, 0.09, 'plate', 0.022, poly=[(x + s * 0.44, y) for x, y in rect(0.50, front.h + 0.12, 0.05)], c=0.97)
        k.patch(P, 0, -0.02, 0.44, 0.07, 'hazard', t=0.01)
        k.box((s * 0.36, -0.80, 2.60), (0.34, 0.50, 0.12), 'dark', 0.02, rot=(-22, 0, 0), lo_bevel=False)
    # the spine, with the light let into it
    k.prism([(-1.16, 2.70), (-1.24, 2.80), (-1.24, 3.02), (-0.40, 3.70), (0.34, 3.82), (0.44, 3.70), (0.40, 3.50), (-0.9, 2.70)], -0.15, 0.15, 'plate', 0.028)
    k.box((0, -1.243, 2.91), (0.055, 0.02, 0.20), 'glow', 0, lo_bevel=False)
    k.beam((0, -1.12, 3.125), (0, -0.52, 3.612), 0.055, 0.025, 'glow', 0, lo_bevel=False)
    # two horns of the Core itself, rising round the light and barred across it
    for s in (-1, 1):
        x0, x1 = sorted((s * 0.60, s * 0.76))
        horn = k.prism([(0.62, 2.62), (1.00, 2.70), (1.30, 3.14), (1.34, 3.62), (1.16, 4.02), (1.00, 4.08), (1.10, 3.62), (1.02, 3.36), (0.66, 3.30)], x0, x1, 'plate', 0.026)
        F = horn.face((s, 0, 0)); k.row(F, s * 0.12, -0.45, s * 0.30, 0.10, 4)
        k.box((s * 0.775, 1.17, 3.40), (0.02, 0.045, 0.42), 'glow', 0, rot=(-4, 0, 0), lo_bevel=False)
        k.cyl((s * 0.50, 0.40, 3.50), (s * 0.56, 0.50, 3.98), 0.085, 'dark', segs=8, bevel=0.01, r2=0.095)
        k.cyl((s * 0.553, 0.488, 3.88), (s * 0.563, 0.505, 3.99), 0.115, 'frame', segs=8, bevel=0.01)
        k.tube([(s * 0.42, 0.92, 2.76), (s * 0.60, 1.08, 2.62), (s * 0.84, 0.70, 2.70), (s * 0.96, 0.34, 3.02)], 0.055, sides=6)
    k.cyl((-0.66, 1.27, 3.70), (0.66, 1.27, 3.70), 0.045, 'dark', segs=6, bevel=0)
    k.cyl((0.30, 0.10, 3.70), (0.34, 0.18, 4.34), 0.014, 'dark', segs=4, r2=0.007, bevel=0)
    # radiators beside the light, a listening head on one side of the crown, a slab welded over the other
    for s in (-1, 1):
        for i in range(5):
            k.box((s * 0.665, 0.88 + i * 0.0, 2.80 + i * 0.085), (0.10, 0.30, 0.028), 'dark', 0, lo_bevel=False)
        k.tube([(s * 0.64, 0.30, 3.70), (s * 0.80, 0.10, 3.74), (s * 0.84, -0.20, 3.60), (s * 0.80, -0.44, 3.38)], 0.032)
        k.cyl((s * 0.62, -0.98, 2.62), (s * 0.62, -1.22, 2.56), 0.045, 'dark', segs=6, bevel=0.006)
        k.beam((s * 0.80, -0.55, 2.50), (s * 0.80, 0.45, 2.50), 0.12, 0.16, 'dark', 0.016)
        k.row(k.beam((s * 0.88, -0.45, 3.42), (s * 0.88, 0.25, 3.56), 0.07, 0.10, 'yellow', 0.01).face((s, 0, 0)), 0, -0.3, 0, 0.3, 5)
    k.cyl((-0.42, -0.02, 3.70), (-0.42, 0.0, 3.92), 0.045, 'frame', segs=6, bevel=0.006)
    hd = k.box((-0.42, -0.04, 3.98), (0.26, 0.24, 0.15), 'plate', 0.018, taper=(0.8, 0.8))
    k.lathe([(0.055, 0.0), (0.055, 0.05), (0.03, 0.06)], 'glow', segs=6, at=(-0.45, -0.15, 3.965), axis='-Y', bevel=0)
    k.patch(hd.face((-1, 0, 0)), 0, 0, 0.12, 0.05, 'hazard', t=0.008)
    core_housing(k, (0, 0.88, 3.10), 24, 0.36, 0.40, core_bone='core')
    # the shoulders: a hexagonal trunnion on the hull, the cannon hung outside it
    with k.share([(Matrix.Diagonal((-1, 1, 1, 1)), {'cannon_l': 'cannon_r'})]):
        k.lathe([(0.42, 0.80), (0.42, 0.92), (0.34, 0.99)], 'dark', segs=6, at=(0, -0.05, 3.22), axis='X', turn=30, bevel=0.02)
    with k.share([(Matrix.Diagonal((-1, 1, 1, 1)), {'cannon_l': 'cannon_r'})]), k.at(T(1.22, -0.05, 3.22), 'cannon_l'):
        br = k.loft([(-0.26, rect(0.40, 1.00)), (-0.16, rect(0.46, 1.10)), (0.16, rect(0.46, 1.10)), (0.27, rect(0.34, 0.96))], 'frame', 0.025, M=T(0, 0.02, 0))
        # the shield: a hexagon on its outer side and a sloped roof, all of it tipping with the gun
        sh = k.lathe([(0.50, 0.20), (0.54, 0.26), (0.54, 0.32), (0.40, 0.38)], 'plate', segs=6, axis='X', turn=30, bevel=0.022)
        F = sh.face((1, 0, 0)); k.border(F, 0.06); k.bolts(F, 0.12); k.text(F, 0, 0.0, '01', 0.26)
        roof = k.loft([(0.22, rect(0.56, 1.02)), (0.33, rect(0.60, 1.08)), (0.45, rect(0.34, 0.80))], 'plate', 0.026, M=T(-0.02, 0.0, 0))
        F = roof.face((0, 0, 1), (0, 1, 0)); k.border(F, 0.05); k.vent(F, 0, 0.12, 0.18, 0.28, 5)
        k.patch(roof.face((0, -1, 1.4)), 0, 0, 0.40, 0.10, 'hazard', t=0.01)
        k.bolts(roof.face((1, 0, 1)), 0.05)
        # the lance: two rails, cold light in the slot, clamps, a square mouth
        k.lathe([(0.20, 0.45), (0.20, 0.72), (0.13, 0.78), (0.12, 1.78)], 'dark', segs=8, axis='-Y', turn=22.5, bevel=0.014)
        for s in (-1, 1):
            rl = k.box((s * 0.135, -1.20, 0.015), (0.10, 1.10, 0.27), 'plate', 0.02)
            k.row(rl.face((s, 0, 0)), -0.44, 0, 0.44, 0, 6)
        k.box((0, -1.24, 0.115), (0.10, 0.92, 0.04), 'glow', 0, lo_bevel=False)
        for t in (0.86, 1.20, 1.52):
            k.box((0, -t, 0), (0.44, 0.11, 0.36), 'dark', 0.018)
        mz = k.lathe([(0.17, 1.64), (0.25, 1.70), (0.25, 1.88), (0.20, 1.93), (0.13, 1.93), (0.12, 1.78)], 'hazard', segs=6, axis='-Y', bevel=0.02)
        k.lathe([(0.125, 1.79), (0.03, 1.81)], 'dark', segs=6, axis='-Y', bevel=0)
        k.piston((0, 0.10, -0.30), (0, -0.84, -0.19), 0.06)
        k.box((0, 0.58, 0.02), (0.30, 0.16, 0.30), 'dark', 0.02)
        k.tube([(0.10, 0.60, 0.10), (0.14, 0.72, 0.30), (0.0, 0.50, 0.50), (-0.06, 0.30, 0.44)], 0.04)


MAKE = {'sentinel': m_sentinel, 'drone': m_drone, 'mender': m_mender, 'colossus': m_colossus}
CARD = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'library', 'machine_joints.json')


def write_card():
    os.makedirs(os.path.dirname(CARD), exist_ok=True)
    s = json.dumps(rig_card(), indent=1)
    import re
    s = re.sub(r'\[\s+([^\[\]{}]*?)\s+\]', lambda m: '[' + ' '.join(m.group(1).split()) + ']', s)     # one line per point
    open(CARD, 'w').write(s + '\n')
