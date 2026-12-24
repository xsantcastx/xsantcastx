"""The android of the machines (docs/warfare/design/machines.md): a soldier's skeleton in dark steel.

It wears the skeleton of the shipped characters/player.glb, bone for bone, so every soldier clip, gun and
aim fits it; forge.py grafts the clips from that file after compression (spec "clips_from"). Every part is
a hard piece on ONE bone (weight 1.0): joints open and close like machinery and nothing bends. What spans
two bones (waist rams, the neck) has its ends at the height of the pivots, where bones do not drift apart.

A part is a convex hull of a few points, bevelled one segment with weighted normals: the cheapest shape that
still catches light on its edges. Left-side limbs are built once and mirrored."""
import json
import math
import os
import subprocess
import tempfile

import bmesh
import bpy
from mathutils import Matrix, Vector

from . import bake, export, mats, util

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MODELS = os.path.normpath(os.path.join(HERE, '..', '..', 'src', 'assets', 'warfare', 'models', 'characters'))
V = Vector


# ── shapes ────────────────────────────────────────────────────────────────────

class Kit:
    """Collects parts: `M` maps local coordinates to the world, `side` mirrors them to the right."""

    def __init__(self, mats_):
        self.mats, self.parts, self.M, self.both, self.n = mats_, [], Matrix.Identity(4), False, 0

    def at(self, M=None, both=False):
        self.M, self.both = M or Matrix.Identity(4), both
        return self

    def _add(self, bm, mat, bone, bevel):
        bmesh.ops.transform(bm, matrix=self.M, verts=bm.verts)
        if bevel:
            edges = [e for e in bm.edges if len(e.link_faces) == 2 and e.calc_face_angle(0) > math.radians(24)]
            bmesh.ops.bevel(bm, geom=edges, offset=bevel, segments=1, profile=0.5, affect='EDGES', clamp_overlap=True)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        for e in bm.edges:                          # bevels shade soft, plain corners stay hard
            e.smooth = len(e.link_faces) == 2 and e.calc_face_angle(0) < math.radians(52)
        for flip in ((False, True) if self.both else (False,)):
            b2 = bm.copy()
            name = bone
            if flip:
                bmesh.ops.transform(b2, matrix=Matrix.Diagonal((-1, 1, 1, 1)), verts=b2.verts)
                bmesh.ops.reverse_faces(b2, faces=b2.faces)
                name = bone.replace('.L', '.R')
            me = bpy.data.meshes.new('part'); b2.to_mesh(me); b2.free()
            for p in me.polygons:
                p.use_smooth = True
            me.attributes.new('twin', 'INT', 'POINT').data.foreach_set('value', [self.n + i if flip else -1 for i in range(len(me.vertices))])
            o = util.link(bpy.data.objects.new('part', me))
            me.materials.append(self.mats[mat])
            util.set_group(o, name)
            self.parts.append(o)
        self.n += len(bm.verts) * (2 if self.both else 1)
        bm.free()

    def hull(self, pts, mat, bone, bevel=0.004):
        """Convex hull of points, flat faces merged, edges bevelled."""
        bm = bmesh.new()
        for p in pts:
            bm.verts.new(p)
        r = bmesh.ops.convex_hull(bm, input=bm.verts[:])
        drop = {g for k in ('geom_interior', 'geom_unused') for g in r[k] if isinstance(g, bmesh.types.BMVert)}
        bmesh.ops.delete(bm, geom=list(drop), context='VERTS')
        bmesh.ops.dissolve_limit(bm, angle_limit=math.radians(3), verts=bm.verts[:], edges=bm.edges[:])
        self._add(bm, mat, bone, bevel)

    def slab(self, a, b, mat, bone, bevel=0.004):
        """Hull between two rings of points (or two boxes given as (x0, x1, y0, y1, z))."""
        ring = lambda r: [V((x, y, r[4])) for x in r[:2] for y in r[2:4]] if not hasattr(r[0], '__len__') else [V(p) for p in r]
        self.hull(ring(a) + ring(b), mat, bone, bevel)

    def rod(self, a, b, r, mat, bone, segs=8, r2=None, cap=True, bevel=0.0):
        a, b = V(a), V(b)
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=cap, segments=segs, radius1=r, radius2=r if r2 is None else r2, depth=(b - a).length)
        q = V((0, 0, 1)).rotation_difference((b - a).normalized()).to_matrix().to_4x4()
        bmesh.ops.transform(bm, matrix=Matrix.Translation((a + b) / 2) @ q, verts=bm.verts)
        self._add(bm, mat, bone, bevel)

    def ball(self, c, r, mat, bone, segs=10, rings=6):
        bm = bmesh.new()
        bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=rings, radius=r)
        bmesh.ops.transform(bm, matrix=Matrix.Translation(V(c)), verts=bm.verts)
        self._add(bm, mat, bone, 0)

    def ram(self, a, b, r, bone, split=0.55):
        """A hydraulic ram: dark sleeve, bright rod, a ball at each end."""
        a, b = V(a), V(b)
        m = a.lerp(b, split)
        self.rod(a, m, r, 'frame', bone, 7)
        self.rod(m, b, r * 0.55, 'steel', bone, 6)
        self.ball(a, r * 1.25, 'steel', bone, 6, 4); self.ball(b, r * 1.1, 'steel', bone, 6, 4)


def frame(a, b, out):
    """Limb frame: z from joint a to joint b, x toward `out`, y completes it (the figure's back on the left side)."""
    z = (b - a).normalized()
    x = (out - z * out.dot(z)).normalized()
    y = z.cross(x)
    return Matrix.Translation(a) @ Matrix((x, y, z)).transposed().to_4x4()


# ── the android ───────────────────────────────────────────────────────────────

def head(k, J):
    down = Matrix.Translation((0, 0.004, -0.024))      # sunk into the collar: less neck than a man
    k.at(down)
    b = 'head'
    # a narrow cranium swept back and up, a slab each side of it, and the visor laid down its front
    k.hull([(s * x, y, z) for s in (-1, 1) for x, y, z in
            ((0.030, -0.118, 1.695), (0.024, -0.070, 1.782), (0.026, 0.070, 1.806), (0.044, 0.118, 1.742),
             (0.040, 0.082, 1.640), (0.054, -0.020, 1.735), (0.052, 0.050, 1.755), (0.048, -0.040, 1.635))], 'frame', b, 0.004)
    k.at(down, both=True)
    k.hull([(0.0245, -0.086, 1.778), (0.012, 0.075, 1.816), (0.050, 0.078, 1.796), (0.052, -0.040, 1.768),   # brow and crown plate
            (0.068, -0.052, 1.708), (0.066, 0.062, 1.738), (0.040, -0.122, 1.700), (0.026, -0.124, 1.716), (0.050, 0.104, 1.765)], 'plate', b, 0.005)
    k.hull([(0.020, -0.146, 1.640), (0.014, -0.134, 1.585), (0.046, -0.108, 1.672), (0.050, -0.040, 1.665),   # jaw
            (0.040, -0.045, 1.605), (0.018, -0.090, 1.582), (0.030, -0.135, 1.665)], 'plate', b, 0.004)
    k.rod((0.050, 0.020, 1.690), (0.076, 0.020, 1.690), 0.027, 'steel', b, 9, bevel=0.003)
    k.at(down)
    k.hull([(s * x, y, z) for s in (-1, 1) for x, y, z in                                                      # black glass
            ((0.026, -0.076, 1.785), (0.030, -0.134, 1.700), (0.014, -0.146, 1.625), (0.026, -0.060, 1.770), (0.028, -0.110, 1.680), (0.014, -0.120, 1.625))], 'glass', b, 0.0)
    k.hull([(s * x, y, z) for s in (-1, 1) for x, y, z in                                                      # the one light
            ((0.017, -0.088, 1.783), (0.021, -0.140, 1.704), (0.012, -0.148, 1.660), (0.017, -0.075, 1.770), (0.021, -0.120, 1.690), (0.012, -0.130, 1.660))], 'light', b, 0.0)
    k.rod((-0.073, 0.030, 1.690), (-0.066, 0.112, 1.846), 0.0055, 'steel', b, 5, r2=0.0025)                      # aerial, one side only
    k.at()
    # neck: a stack of rings and two rams
    k.rod((0, -0.004, 1.490), (0, -0.030, 1.640), 0.036, 'frame', 'neck', 8)
    for z, y in ((1.528, -0.012), (1.560, -0.018)):
        k.rod((0, y, z - 0.008), (0, y, z + 0.008), 0.047, 'steel', 'neck', 9)
    k.at(both=True)
    k.rod((0.050, 0.030, 1.500), (0.032, 0.020, 1.625), 0.008, 'steel', 'neck', 6)


def torso(k, J):
    k.at()
    # ribcage: a dark wedge, wide at the shoulders and cut in hard toward the waist
    k.slab([(s * x, y, 1.306) for s in (-1, 1) for x, y in ((0.070, -0.070), (0.090, 0.02), (0.060, 0.110))],
           [(s * x, y, 1.478) for s in (-1, 1) for x, y in ((0.120, -0.070), (0.165, 0.0), (0.110, 0.110))], 'frame', 'chest', 0.006)
    k.at(both=True)
    k.hull([(0.007, -0.112, 1.482), (0.120, -0.096, 1.490), (0.172, -0.052, 1.462), (0.176, -0.066, 1.400),     # breastplates
            (0.108, -0.092, 1.322), (0.007, -0.122, 1.310), (0.007, -0.160, 1.405), (0.105, -0.138, 1.425),
            (0.007, -0.080, 1.482), (0.150, -0.020, 1.462), (0.140, -0.030, 1.400), (0.090, -0.050, 1.322), (0.007, -0.080, 1.310)], 'plate', 'chest', 0.006)
    k.hull([(0.052, -0.080, 1.490), (0.150, -0.055, 1.486), (0.056, 0.080, 1.500), (0.150, 0.070, 1.490),       # collar
            (0.064, -0.076, 1.536), (0.100, -0.056, 1.522), (0.068, 0.078, 1.566), (0.108, 0.070, 1.532)], 'plate', 'chest', 0.004)
    for i in range(3):                                                                                          # side ribs
        z = 1.330 + i * 0.036; w = 0.093 + i * 0.020
        k.hull([(w + dx, y, z + dz + (y + 0.03) * -0.25) for dx in (-0.012, 0.012) for y in (-0.060, 0.070) for dz in (-0.007, 0.007)], 'steel', 'chest', 0.0)
    # back: two plates over a power core; the core's slit runs up and over the shoulders' edge
    k.hull([(0.022, 0.100, 1.300), (0.022, 0.172, 1.325), (0.022, 0.178, 1.430), (0.022, 0.110, 1.512),
            (0.085, 0.100, 1.300), (0.090, 0.140, 1.325), (0.120, 0.140, 1.440), (0.105, 0.095, 1.505), (0.110, 0.080, 1.400)], 'plate', 'chest', 0.005)
    k.rod((0.128, 0.105, 1.340), (0.142, 0.095, 1.475), 0.017, 'frame', 'chest', 8, bevel=0.003)
    k.at()
    k.hull([(s * 0.026, y, z) for s in (-1, 1) for y, z in ((0.10, 1.302), (0.146, 1.322), (0.152, 1.425), (0.100, 1.496))], 'frame', 'chest', 0.0)
    k.hull([(s * 0.0165, y, z) for s in (-1, 1) for y, z in ((0.10, 1.325), (0.156, 1.335), (0.162, 1.426), (0.108, 1.494))], 'core', 'chest', 0.0)
    for z, y in ((1.36, 0.160), (1.392, 0.163)):                                                                # bars across it
        k.hull([(x, y + dy, z + dz) for x in (-0.024, 0.024) for dy in (-0.01, 0.009) for dz in (-0.004, 0.004)], 'steel', 'chest', 0.0)
    # waist: the bare column, each vertebra a disc with a spur behind; rams beside it on the pivots' height
    S, C = J['spine'], J['chest']
    k.rod((0, 0.012, 1.050), (0, 0.044, 1.320), 0.022, 'frame', 'spine', 7)
    for i, bone in enumerate(('hips', 'spine', 'spine', 'spine', 'chest')):
        t = i / 4
        c = V((0, 0.014 + 0.028 * t, 1.080 + 0.212 * t))
        k.rod(c - V((0, 0, 0.015)), c + V((0, 0, 0.015)), 0.043, 'steel', bone, 9, bevel=0.003)
        k.hull([c + V((x, y, z)) for x, y, z in ((-0.014, 0.03, -0.014), (0.014, 0.03, -0.014), (-0.014, 0.03, 0.016), (0.014, 0.03, 0.016),
                                                 (-0.008, 0.080, -0.022), (0.008, 0.080, -0.022), (0, 0.075, 0.000))], 'plate', bone, 0.0)
    k.at(both=True)
    k.ram((0.078, S.y, S.z - 0.012), (0.080, C.y - 0.01, C.z + 0.016), 0.0155, 'spine')
    k.ram((0.040, -0.052, S.z - 0.005), (0.052, -0.050, C.z + 0.022), 0.010, 'spine', 0.45)


def pelvis(k, J):
    k.at()
    b = 'hips'
    k.slab([(s * x, y, 0.905) for s in (-1, 1) for x, y in ((0.030, -0.045), (0.045, 0.0), (0.030, 0.055))],
           [(s * x, y, 1.066) for s in (-1, 1) for x, y in ((0.070, -0.060), (0.098, 0.010), (0.070, 0.080))], 'frame', b, 0.005)
    k.hull([(s * x, y, z) for s in (-1, 1) for x, y, z in ((0.062, -0.068, 1.070), (0.066, -0.084, 1.030), (0.020, -0.076, 0.880), (0.055, -0.045, 1.070), (0.020, -0.040, 0.885), (0.05, -0.04, 1.02))]
           + [(0, -0.104, 1.020)], 'plate', b, 0.004)
    k.hull([(s * x, y, z) for s in (-1, 1) for x, y, z in ((0.070, 0.070, 1.072), (0.074, 0.102, 1.040), (0.024, 0.090, 0.900), (0.060, 0.050, 1.070), (0.024, 0.055, 0.905))], 'plate', b, 0.004)
    k.at(both=True)
    k.hull([(0.066, -0.056, 1.076), (0.142, -0.036, 1.052), (0.142, 0.045, 1.052), (0.066, 0.066, 1.076),         # hip wings
            (0.076, -0.056, 1.010), (0.168, -0.034, 1.000), (0.168, 0.043, 1.000), (0.076, 0.066, 1.010), (0.160, -0.02, 0.985), (0.160, 0.03, 0.985)], 'plate', b, 0.005)
    h = J['thigh.L']
    k.rod((0.045, h.y, h.z), (0.150, h.y, h.z), 0.040, 'steel', b, 10, bevel=0.003)


def leg(k, J):
    h, n, a, t = (J[x + '.L'] for x in ('thigh', 'shin', 'foot', 'toe'))
    X = V((1, 0, 0))
    k.at(frame(h, n, X), both=True)                # x outer, y: z.cross(x) = toward the front for a leg pointing down
    b = 'thigh.L'
    F = -1 if (k.M.to_3x3() @ V((0, 1, 0))).y > 0 else 1        # +F*y is the front
    L = (n - h).length
    p = lambda x, f, z: (x, f * F, z)
    k.slab([p(x, f, 0.010) for x in (-0.030, 0.034) for f in (-0.036, 0.036)], [p(x, f, L - 0.045) for x in (-0.024, 0.024) for f in (-0.024, 0.026)], 'frame', b, 0.005)
    k.hull([p(*q) for q in ((-0.052, 0.050, 0.055), (0.056, 0.048, 0.025), (-0.046, 0.086, 0.100), (0.046, 0.086, 0.085), (0.074, 0.014, 0.050),   # front plate
                            (0.074, 0.014, 0.200), (-0.038, 0.064, 0.318), (0.040, 0.064, 0.318), (0.058, 0.004, 0.285), (-0.054, 0.014, 0.090), (-0.044, 0.014, 0.290))], 'plate', b, 0.006)
    k.hull([p(*q) for q in ((0.058, -0.060, 0.020), (0.058, 0.034, 0.000), (0.090, -0.042, 0.040), (0.092, 0.026, 0.025), (0.084, -0.036, 0.180), (0.086, 0.014, 0.180),  # outer plate
                            (0.058, -0.044, 0.205), (0.058, 0.018, 0.210))], 'plate', b, 0.005)
    k.ram(p(0.004, -0.052, 0.050), p(0.004, -0.044, 0.350), 0.017, b, 0.6)
    # a strip of somebody's coat, tied round one thigh
    k.at(frame(h, n, X))
    k.at(k.M)
    ring = [(0.075, -0.045), (0.084, 0.030), (0.050, 0.084), (-0.050, 0.084), (-0.052, -0.030), (0.010, -0.076)]
    k.slab([p(x, f, 0.205) for x, f in ring], [p(x * 0.96, f * 0.97, 0.240) for x, f in ring], 'rag', b, 0.0)
    k.hull([p(*q) for q in ((0.074, -0.02, 0.215), (0.082, 0.028, 0.215), (0.080, 0.03, 0.345), (0.086, -0.012, 0.395), (0.080, -0.028, 0.330))], 'rag', b, 0.0)
    k.hull([p(*q) for q in ((0.070, -0.045, 0.215), (0.078, -0.022, 0.215), (0.082, -0.05, 0.300), (0.078, -0.064, 0.285))], 'rag', b, 0.0)
    # knee and shin
    k.at(frame(n, a, X), both=True)
    F = -1 if (k.M.to_3x3() @ V((0, 1, 0))).y > 0 else 1
    b = 'shin.L'
    k.rod((-0.052, 0, 0), (0.058, 0, 0), 0.040, 'steel', b, 10, bevel=0.004)
    k.hull([p(*q) for q in ((-0.032, 0.050, -0.062), (0.036, 0.050, -0.062), (-0.044, 0.044, 0.010), (0.048, 0.044, 0.010), (-0.030, 0.090, -0.020), (0.034, 0.090, -0.020),  # knee cap
                            (-0.022, 0.080, 0.062), (0.026, 0.080, 0.062), (-0.022, 0.040, 0.070), (0.026, 0.040, 0.070))], 'plate', b, 0.004)
    L = (a - n).length
    k.slab([p(x, f, 0.030) for x in (-0.026, 0.028) for f in (-0.026, 0.028)], [p(x, f, L - 0.030) for x in (-0.018, 0.020) for f in (-0.016, 0.018)], 'frame', b, 0.004)
    k.hull([p(*q) for q in ((-0.058, 0.030, 0.078), (0.064, 0.030, 0.078), (0.002, 0.100, 0.085), (0.002, 0.096, 0.190), (-0.066, 0.008, 0.150), (0.074, 0.008, 0.150),   # shin blade
                            (0.002, 0.070, 0.392), (-0.040, 0.026, 0.398), (0.045, 0.026, 0.398), (-0.048, -0.014, 0.300), (0.055, -0.014, 0.300), (-0.056, -0.016, 0.110), (0.063, -0.016, 0.110))], 'plate', b, 0.006)
    k.hull([p(*q) for q in ((-0.044, -0.032, 0.070), (0.048, -0.032, 0.070), (-0.038, -0.092, 0.110), (0.042, -0.092, 0.110), (-0.022, -0.070, 0.225), (0.026, -0.070, 0.225),  # calf
                            (-0.026, -0.030, 0.260), (0.030, -0.030, 0.260))], 'plate', b, 0.004)
    k.ram(p(0.002, -0.052, 0.200), p(0.002, -0.044, L - 0.02), 0.013, b, 0.5)
    # foot: ankle pin, a wedge, a heel spur, two toes
    k.at(both=True)
    b = 'foot.L'
    x0 = a.x
    k.rod((x0 - 0.044, a.y, a.z + 0.004), (x0 + 0.046, a.y, a.z + 0.004), 0.030, 'steel', b, 9, bevel=0.003)
    k.hull([(x0 + x, y, z) for x, y, z in ((-0.032, 0.058, 0.004), (0.034, 0.058, 0.004), (-0.046, -0.098, 0.004), (0.050, -0.098, 0.004), (-0.044, -0.098, 0.034), (0.048, -0.098, 0.034),
                                         (-0.028, 0.040, 0.066), (0.030, 0.040, 0.066), (-0.030, -0.030, 0.088), (0.032, -0.030, 0.088))], 'plate', b, 0.005)
    k.hull([(x0 + x, y, z) for x, y, z in ((-0.018, 0.045, 0.004), (0.020, 0.045, 0.004), (-0.012, 0.118, 0.004), (0.014, 0.118, 0.004), (-0.016, 0.045, 0.060), (0.018, 0.045, 0.060), (0.001, 0.108, 0.036))], 'frame', b, 0.003)
    for c in (-0.024, 0.028):
        k.hull([(x0 + c + x, y, z) for x, y, z in ((-0.022, -0.104, 0.004), (0.022, -0.104, 0.004), (-0.022, -0.104, 0.040), (0.022, -0.104, 0.040), (-0.020, -0.186, 0.004), (0.020, -0.186, 0.004),
                                                 (-0.018, -0.182, 0.018), (0.018, -0.182, 0.018), (-0.018, -0.150, 0.036), (0.018, -0.150, 0.036))], 'plate', 'toe.L', 0.004)


def arm(k, J):
    s, e, w = (J[x + '.L'] for x in ('upper_arm', 'forearm', 'hand'))
    UP = V((0, 0, 1))
    k.at(both=True)
    k.rod((0.100, 0.0, 1.442), (0.215, -0.018, 1.418), 0.034, 'frame', 'shoulder.L', 8)
    k.ram((0.110, 0.060, 1.440), (0.205, 0.022, 1.405), 0.013, 'shoulder.L')
    # the cap rides the shoulder, not the arm: it stays over the ball whatever the arm does. The left one is painted
    cap = [(0.146, -0.082, 1.488), (0.146, 0.052, 1.490), (0.170, -0.060, 1.512), (0.170, 0.034, 1.512), (0.246, -0.074, 1.504), (0.246, 0.044, 1.504),
           (0.316, -0.074, 1.436), (0.316, 0.040, 1.436), (0.330, -0.052, 1.392), (0.330, 0.020, 1.392), (0.300, -0.060, 1.392), (0.300, 0.030, 1.392),
           (0.240, -0.104, 1.446), (0.240, 0.072, 1.446), (0.150, -0.070, 1.464), (0.150, 0.045, 1.464)]
    k.at()
    k.hull(cap, 'hazard', 'shoulder.L', 0.007)
    k.hull([(-x, y, z) for x, y, z in cap], 'plate', 'shoulder.R', 0.007)
    k.at(both=True)
    k.hull([(0.160, -0.036, 1.505), (0.160, 0.010, 1.505), (0.236, -0.040, 1.500), (0.236, 0.012, 1.500), (0.166, -0.030, 1.522), (0.166, 0.004, 1.522), (0.232, -0.034, 1.515), (0.232, 0.006, 1.515)], 'frame', 'shoulder.L', 0.0)
    # x is up and outward here, y: front or back by F
    k.at(frame(s, e, UP), both=True)
    F = -1 if (k.M.to_3x3() @ V((0, 1, 0))).y > 0 else 1
    p = lambda x, f, z: (x, f * F, z)
    b = 'upper_arm.L'
    k.ball((0, 0, 0), 0.047, 'steel', b, 10, 7)
    k.hull([p(*q) for q in ((0.030, -0.050, 0.045), (0.030, 0.050, 0.045), (0.052, -0.034, 0.048), (0.052, 0.034, 0.048), (0.030, -0.056, 0.115), (0.030, 0.056, 0.115), (0.056, -0.036, 0.112), (0.056, 0.036, 0.112))], 'frame', b, 0.004)
    k.hull([p(*q) for q in ((0.030, -0.060, 0.120), (0.030, 0.060, 0.120), (0.058, -0.044, 0.110), (0.058, 0.044, 0.110), (0.030, -0.042, 0.190), (0.030, 0.042, 0.190), (0.048, -0.030, 0.188), (0.048, 0.030, 0.188))], 'plate', b, 0.004)
    L = (e - s).length
    k.rod((0, 0, 0.030), (0, 0, L - 0.020), 0.025, 'frame', b, 8)
    k.ram(p(-0.026, -0.022, 0.050), p(-0.018, -0.026, L - 0.015), 0.012, b)
    # elbow and forearm
    k.at(frame(e, w, UP), both=True)
    F = -1 if (k.M.to_3x3() @ V((0, 1, 0))).y > 0 else 1
    b = 'forearm.L'
    k.rod((-0.040, 0, 0), (0.042, 0, 0), 0.032, 'steel', b, 10, bevel=0.003)
    k.hull([p(*q) for q in ((-0.016, -0.026, -0.018), (0.018, -0.026, -0.018), (-0.014, -0.058, -0.004), (0.016, -0.058, -0.004), (-0.018, -0.030, 0.045), (0.020, -0.030, 0.045))], 'plate', b, 0.003)
    L = (w - e).length
    k.rod((0, 0, 0.02), (0, 0, L - 0.006), 0.020, 'frame', b, 8)
    k.hull([p(*q) for q in ((0.010, -0.046, 0.050), (0.010, 0.044, 0.050), (0.050, -0.032, 0.040), (0.050, 0.030, 0.040), (0.010, -0.060, 0.110), (0.010, 0.060, 0.110), (0.062, -0.030, 0.110), (0.062, 0.028, 0.110),   # upper shell
                            (0.010, -0.032, 0.205), (0.010, 0.032, 0.205), (0.036, -0.018, 0.212), (0.036, 0.016, 0.212))], 'plate', b, 0.005)
    k.hull([p(*q) for q in ((-0.008, -0.054, 0.070), (-0.008, 0.050, 0.070), (-0.046, -0.028, 0.076), (-0.046, 0.024, 0.076), (-0.010, -0.028, 0.190), (-0.010, 0.026, 0.190), (-0.028, -0.014, 0.186), (-0.028, 0.012, 0.186))], 'plate', b, 0.004)
    k.rod((0, 0, L - 0.030), (0, 0, L - 0.014), 0.029, 'steel', b, 9)
    # hand: a palm block, three fingers and a thumb, closed on whatever is in it; the palm faces -x
    H = w + V((0.654, 0.10, -0.743)).normalized() * 0.2
    k.at(frame(w, H, UP), both=True)
    F = -1 if (k.M.to_3x3() @ V((0, 1, 0))).y > 0 else 1
    b = 'hand.L'
    k.slab([p(x, f, 0.004) for x in (-0.014, 0.016) for f in (-0.024, 0.024)], [p(x, f, 0.084) for x in (-0.013, 0.014) for f in (-0.040, 0.040)], 'frame', b, 0.004)
    k.hull([p(*q) for q in ((0.014, -0.026, 0.012), (0.014, 0.026, 0.012), (0.014, -0.040, 0.080), (0.014, 0.040, 0.080), (0.026, -0.018, 0.022), (0.026, 0.018, 0.022), (0.026, -0.032, 0.074), (0.026, 0.032, 0.074))], 'plate', b, 0.003)

    def digit(o, d, n, side, segs, r, curl):
        """Flat steel segments with a gap at each knuckle."""
        ang = 0.0
        for i, (ln, c) in enumerate(zip(segs, curl)):
            ang += math.radians(c)
            v = d * math.cos(ang) + n * math.sin(ang)
            u = v.cross(side).normalized()
            q, r0, r1 = o + v * ln, r * (1 - 0.1 * i), r * (0.92 - 0.16 * i)
            k.hull([o + v * 0.002 + side * r0 * sx + u * r0 * sy for sx in (-1, 1) for sy in (-0.9, 0.9)]
                   + [q - v * 0.003 + side * r1 * sx + u * r1 * sy for sx in (-1, 1) for sy in (-0.8, 0.8)], 'steel', b, 0.0)
            o = q
    for f in (-0.028, 0.0, 0.028):
        digit(V(p(0.002, f, 0.086)), V((0, 0, 1)), V((-1, 0, 0)), V((0, 1, 0)), (0.042, 0.032, 0.028), 0.0105, (22, 42, 34))
    digit(V(p(-0.006, 0.034, 0.030)), V(p(-0.35, 0.75, 0.75)).normalized(), V((-1, 0, 0)), V((0, 1, 1)).normalized(), (0.036, 0.030), 0.0115, (10, 35))


# ── paint ─────────────────────────────────────────────────────────────────────

def _paint(m, fn):
    """Rework a finished material: fn(graph, object coordinates, colour, roughness) gives the new pair."""
    nt = m.node_tree
    bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    get = lambda i: i.links[0].from_socket if i.links else (i.default_value if isinstance(i.default_value, float) else tuple(i.default_value))
    g = mats.G.__new__(mats.G); g.nt, g.x = nt, 0
    col, rough = fn(g, g.n('ShaderNodeTexCoord').outputs['Object'], get(bsdf.inputs['Base Color']), get(bsdf.inputs['Roughness']))
    g.set(bsdf, 'Base Color', col); g.set(bsdf, 'Roughness', rough)


def _scraped(amount):
    """Bare steel where edges rub, long scrapes across the flats, oil and soot run down from the joints.
    The shared edge wear looks for 4 mm edges and misses these soft-shaded bevels, so this one looks wider."""
    def fn(g, obj, col, rough):
        n = lambda scale, stretch=(1, 1, 1), d=4: mats._noise(g, scale, d, 0.65, mats._vmul(g, obj, stretch)).outputs['Fac']
        soot = mats._ramp_f(g, n(5.0, (1, 1, 0.45)), 0.42, 0.68)
        col = mats._mix(g, col, (0.012, 0.011, 0.010, 1), mats._mul(g, soot, 0.62))
        tone = mats._ramp(g, n(2.6), 0.35, 0.65, (0.72, 0.72, 0.72, 1), (1.15, 1.12, 1.08, 1))
        col = mats._mix(g, col, tone, 1.0, 'MULTIPLY')
        rust = mats._mul(g, mats._ramp_f(g, n(9.0, (1, 1, 0.5)), 0.56, 0.68), mats._ramp_f(g, n(45.0), 0.42, 0.6))
        col = mats._mix(g, col, mats.rgb('#4a2412'), mats._mul(g, rust, 0.7))
        geo = g.n('ShaderNodeNewGeometry')
        bev = g.n('ShaderNodeBevel', Radius=0.011, _samples=8)
        dot = g.n('ShaderNodeVectorMath', _operation='DOT_PRODUCT')
        g.set(dot, 0, bev.outputs['Normal']); g.set(dot, 1, geo.outputs['Normal'])
        ao = g.n('ShaderNodeAmbientOcclusion', Distance=0.02, _samples=6)
        edge = mats._mul(g, mats._ramp_f(g, mats._math(g, 'SUBTRACT', 1.0, dot.outputs['Value']), 0.004, 0.030), mats._ramp_f(g, ao.outputs['AO'], 0.55, 0.8))
        chip = mats._ramp_f(g, n(32.0, d=5), 0.56 - 0.16 * amount, 0.60 - 0.16 * amount)
        scr = mats._mul(g, mats._ramp_f(g, n(24.0, (1, 0.15, 3.0), 2), 0.66, 0.70), mats._ramp_f(g, n(4.0), 0.48, 0.58))
        bare = mats._math(g, 'MAXIMUM', mats._mul(g, edge, chip), mats._mul(g, scr, 0.3))
        col = mats._mix(g, col, mats.rgb('#868c90'), mats._mul(g, bare, 0.8))
        return col, mats._math(g, 'MAXIMUM', mats._add(g, mats._mul(g, rough, mats._math(g, 'SUBTRACT', 1.0, bare)), mats._mul(g, bare, 0.40)), 0.3)
    return fn


def _stripes(g, obj, col, rough):
    """Slanted black bars, 7 cm apart."""
    s = g.n('ShaderNodeSeparateXYZ', Vector=obj)
    t = mats._add(g, mats._mul(g, s.outputs['Y'], 1.0), mats._mul(g, s.outputs['Z'], 0.7), mats._mul(g, s.outputs['X'], -0.7), 5.0)
    f = mats._math(g, 'FRACT', mats._mul(g, t, 11.0))
    return mats._mix(g, col, mats._ramp(g, f, 0.47, 0.50, (1, 1, 1, 1), (0.05, 0.05, 0.05, 1)), 1.0, 'MULTIPLY'), rough


# Panel seams cut in the paint: (point on the seam, its normal, centre, reach), rest pose, mirrored in x
SEAMS = [((0, 0, 1.372), (0, 0.15, 1), (0.09, -0.12, 1.38), 0.095), ((0.092, 0, 0), (1, 0, 0.12), (0.09, -0.12, 1.42), 0.075),
         ((0, 0, 0.800), (0, 0, 1), (0.12, -0.05, 0.80), 0.09), ((0, 0, 0.330), (0.25, 0, 1), (0.125, -0.05, 0.33), 0.09),
         ((0, 0, 0.215), (-0.25, 0, 1), (0.125, -0.05, 0.215), 0.08), ((0, 0, 1.385), (0, -0.2, 1), (0.07, 0.15, 1.40), 0.08),
         ((0.505, 0, 1.173), (0.767, 0, -0.643), (0.505, -0.02, 1.175), 0.075), ((0, 0.012, 0), (0, 1, 0.1), (0.06, 0.012, 1.78), 0.07),
         ((0, 0, 1.012), (0.35, 0, 1), (0.02, -0.08, 1.01), 0.06), ((0.262, 0, 0), (1, 0, 0), (0.25, -0.01, 1.47), 0.09)]


def _seams(g, obj, col, rough):
    s = g.n('ShaderNodeSeparateXYZ', Vector=obj)
    p = g.n('ShaderNodeCombineXYZ', X=mats._math(g, 'ABSOLUTE', s.outputs['X'], clamp=False), Y=s.outputs['Y'], Z=s.outputs['Z']).outputs[0]
    line = 0.0
    for at, nrm, c, reach in SEAMS:
        n = V(nrm).normalized()
        dot = g.n('ShaderNodeVectorMath', _operation='DOT_PRODUCT', Vector=p); dot.inputs[1].default_value = n
        off = mats._math(g, 'ABSOLUTE', mats._math(g, 'SUBTRACT', dot.outputs['Value'], n.dot(V(at)), clamp=False), clamp=False)
        far = g.n('ShaderNodeVectorMath', _operation='DISTANCE', Vector=p); far.inputs[1].default_value = c
        hit = mats._mul(g, mats._math(g, 'LESS_THAN', off, 0.0022), mats._math(g, 'LESS_THAN', far.outputs['Value'], reach))
        line = mats._math(g, 'MAXIMUM', line, hit)
    return mats._mix(g, col, mats._ramp(g, line, 0.0, 1.0, (1, 1, 1, 1), (0.08, 0.08, 0.08, 1)), 1.0, 'MULTIPLY'), rough


def _stencil(g, obj, col, rough):
    """The unit's number, 07, sprayed on the bare right shoulder, read from the front and above."""
    import numpy as np
    art = ('.###..#####', '#...#.....#', '#...#....#.', '...........', '#...#...#..', '#...#...#..', '.###....#..')
    px = np.zeros((9, 13, 4), np.float32); px[..., 3] = 1
    for r, row in enumerate(art):
        for c, ch in enumerate(row):
            px[7 - r, c + 1, :3] = ch == '#'
    im = bpy.data.images.get('stencil07') or bpy.data.images.new('stencil07', 13, 9)
    im.colorspace_settings.name = 'Non-Color'; im.pixels.foreach_set(px.ravel()); im.update()
    s = g.n('ShaderNodeSeparateXYZ', Vector=obj)
    w, d = 0.092, 0.092
    uv = g.n('ShaderNodeCombineXYZ', X=mats._math(g, 'MULTIPLY_ADD', s.outputs['X'], 1 / w, clamp=False), Y=mats._math(g, 'MULTIPLY_ADD', s.outputs['Y'], 1 / d, clamp=False))
    uv.inputs[0].links[0].from_node.inputs[2].default_value = 0.330 / w; uv.inputs[1].links[0].from_node.inputs[2].default_value = 0.064 / d
    t = g.n('ShaderNodeTexImage', _interpolation='Closest', _extension='CLIP'); t.image = im
    g.set(t, 'Vector', uv.outputs[0])
    m = mats._mul(g, mats._mul(g, mats._f(g, t.outputs['Color']), mats._math(g, 'GREATER_THAN', s.outputs['Z'], 1.415)), mats._ramp_f(g, mats._noise(g, 40, 4, 0.7, obj).outputs['Fac'], 0.36, 0.44))
    return mats._mix(g, col, mats.rgb('#b9b3a0'), mats._mul(g, m, 0.85)), rough


def materials(defs):
    M = {}
    for i, (key, d) in enumerate(defs.items()):
        d = dict(d); kind = d.pop('kind')
        M[key] = mats.make(kind, key, seed=i + 1, **d)
    coats = {'plate': (_seams, _stencil, _scraped(0.5)), 'hazard': (_stripes, _scraped(0.9)), 'frame': (_scraped(0.1),), 'steel': (_scraped(0.2),)}
    for key, fns in coats.items():
        for fn in fns:
            _paint(M[key], fn)
    return M


# ── texture space ─────────────────────────────────────────────────────────────

FINE = {'frame': 0.6, 'steel': 0.75, 'light': 1.0}       # share of texel density; the dark insides need least


def unwrap(obj, size=512, margin_px=2.0):
    """bake.unwrap for a mirrored machine: a right-hand part lies on its left-hand twin's texels, so a
    limb gets twice the detail, and the dark frame takes less room than the plates."""
    me = obj.data
    twin = [0] * len(me.vertices); me.attributes['twin'].data.foreach_get('value', twin)
    uv = (me.uv_layers.get('UVMap') or me.uv_layers.new(name='UVMap')).data
    for o in bpy.context.view_layer.objects:
        o.select_set(o == obj)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.mode_set(mode='EDIT')
    bm = bmesh.from_edit_mesh(me)
    tl = bm.verts.layers.int['twin']
    for f in bm.faces:
        f.select_set(f.verts[0][tl] < 0)
    bmesh.update_edit_mesh(me)
    bpy.ops.uv.smart_project(angle_limit=1.15, island_margin=0.001, area_weight=0.6, scale_to_bounds=False)
    bpy.ops.uv.average_islands_scale()
    bm = bmesh.from_edit_mesh(me); ul = bm.loops.layers.uv.active
    for f in bm.faces:
        if f.select:
            k = FINE.get(me.materials[f.material_index].name.split(':')[-1].split('.')[0], 1.25)
            for lo in f.loops:
                lo[ul].uv *= k
    bmesh.update_edit_mesh(me)
    bpy.ops.uv.pack_islands(margin_method='FRACTION', margin=margin_px / size, rotate=True, shape_method='CONCAVE')
    bpy.ops.object.mode_set(mode='OBJECT')
    uv = me.uv_layers['UVMap'].data
    first = {}
    for p in me.polygons:
        if twin[p.vertices[0]] < 0:
            first[frozenset(p.vertices)] = {me.loops[i].vertex_index: uv[i].uv.copy() for i in p.loop_indices}
    for p in me.polygons:
        if twin[p.vertices[0]] >= 0:
            src = first[frozenset(twin[v] for v in p.vertices)]
            for i in p.loop_indices:
                uv[i].uv = src[twin[me.loops[i].vertex_index]]


# ── build ─────────────────────────────────────────────────────────────────────

def skeleton(source):
    """The rig (and clips) of a shipped soldier, exactly as the game has it."""
    with tempfile.TemporaryDirectory() as tmp:
        plain = os.path.join(tmp, 'plain.glb')
        subprocess.run(['node', os.path.join(HERE, 'glb_clips.mjs'), 'unpack', os.path.join(MODELS, source + '.glb'), plain], check=True)
        bpy.ops.import_scene.gltf(filepath=plain, bone_heuristic='BLENDER')
    rig = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
    for o in [o for o in bpy.data.objects if o.type == 'MESH']:
        bpy.data.objects.remove(o)
    for m in list(bpy.data.materials):
        bpy.data.materials.remove(m)
    # the length preview.py hangs the gun by; glTF bones have none
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode='EDIT')
    w = rig.data.edit_bones['weapon']; w.tail = w.head + (w.tail - w.head).normalized() * 0.2
    bpy.ops.object.mode_set(mode='OBJECT')
    rig.animation_data_create(); rig.animation_data.action = None
    from . import anim
    anim.apply_pose(rig, {})
    bpy.context.view_layer.update()
    return rig, {b.name: b.head_local.copy() for b in rig.data.bones}


def build(spec, out_dir, do_bake=True, do_anim=True):
    util.reset()
    sid = spec['id']
    rig, J = skeleton(spec.get('clips_from', 'player'))
    rig.name = sid + '_rig'
    defs = spec['materials']
    M = materials(defs)
    k = Kit(M)
    for part in (head, torso, pelvis, leg, arm):
        part(k, J)
        print(f'  {part.__name__}: {sum(util.tri_count(o) for o in k.parts)} tris so far')
    mesh = util.join(k.parts, sid)
    util.apply_transform(mesh)
    bpy.context.view_layer.objects.active = mesh
    mod = mesh.modifiers.new('wn', 'WEIGHTED_NORMAL'); mod.keep_sharp = True; mod.weight = 90
    bpy.ops.object.modifier_apply(modifier=mod.name)
    if do_bake:
        if spec.get('variants'):
            bake.PROBE[sid] = lambda cols: materials({n: {**d, **({'color': cols[n]} if n in cols else {})} for n, d in defs.items()})
        kept, bake.unwrap = bake.unwrap, unwrap
        try:
            bake.bake(mesh, size=spec.get('texture', 512), name=sid)
        finally:
            bake.unwrap = kept
        mesh.data.attributes.remove(mesh.data.attributes['twin'])
        # The game's streets have no environment map: full metal has nothing to mirror there and turns black
        orm = bpy.data.images[sid + '_orm']
        px = bake._pixels(orm).copy(); px[..., 2] *= spec.get('metal', 0.35)
        orm.pixels.foreach_set(px.ravel()); orm.update(); orm.pack()
    mesh.parent = rig
    mod = mesh.modifiers.new('rig', 'ARMATURE'); mod.object = rig
    path = None
    if out_dir:
        os.makedirs(out_dir, exist_ok=True)
        path = os.path.join(out_dir, sid + '.glb')
        export.glb(path, [rig, mesh], animations=False)      # forge.py grafts the clips when the file is packed
        for skin, v in spec.get('variants', {}).items():
            base = mesh.data.materials[0]
            bake.apply_instance(mesh, sid, f'{sid}_{skin}', v['materials'], defs)
            export.glb(os.path.join(out_dir, f'{sid}_{skin}.glb'), [rig, mesh], animations=False)
            mesh.data.materials[0] = base; mesh.name = sid
    return mesh, rig, path
