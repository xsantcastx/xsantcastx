"""Hard-surface primitives without bpy.ops: bevelled boxes, cylinders, spheres, tori, wedges.
Each returns a mesh object in world space with one material slot."""
import math
import bmesh
import bpy
from mathutils import Matrix, Vector, Euler
from .util import link, apply_mod


def _obj(bm, name, mat=None):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me); bm.free()
    o = link(bpy.data.objects.new(name, me))
    if mat is not None:
        me.materials.append(mat)
    return o


def _place(bm, at, rot, scale=(1, 1, 1)):
    M = Matrix.Translation(Vector(at)) @ Euler([math.radians(a) for a in rot]).to_matrix().to_4x4() @ Matrix.Diagonal((*scale, 1))
    bmesh.ops.transform(bm, matrix=M, verts=bm.verts)


def box(at, size, mat=None, bevel=0.006, rot=(0, 0, 0), name='box', segs=2, taper=None):
    """size = full (x, y, z). taper=(sx, sy) scales the top face (wedges, plates that narrow)."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    if taper:
        for v in bm.verts:
            if v.co.z > 0:
                v.co.x *= taper[0]; v.co.y *= taper[1]
    _place(bm, (0, 0, 0), (0, 0, 0), size)
    _place(bm, at, rot)
    o = _obj(bm, name, mat)
    if bevel:
        o = apply_mod(o, 'BEVEL', width=bevel, segments=segs, limit_method='ANGLE')
    for p in o.data.polygons:
        p.use_smooth = True
    return o


def cyl(at, r, depth, mat=None, rot=(0, 0, 0), segs=12, r2=None, bevel=0.003, name='cyl', cap=True):
    """Cylinder along local Z (rotate to aim it). r2 = top radius for cones."""
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=cap, cap_tris=False, segments=segs, radius1=r, radius2=r if r2 is None else r2, depth=depth)
    _place(bm, at, rot)
    o = _obj(bm, name, mat)
    if bevel:
        o = apply_mod(o, 'BEVEL', width=bevel, segments=1, limit_method='ANGLE')
    for p in o.data.polygons:
        p.use_smooth = True
    return o


def sphere(at, r, mat=None, scale=(1, 1, 1), rot=(0, 0, 0), segs=16, rings=10, cut=None, name='sphere'):
    """cut: keep only z >= cut (in unit-sphere units, e.g. -0.1 for a helmet shell)."""
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=rings, radius=r)
    if cut is not None:
        geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
        res = bmesh.ops.bisect_plane(bm, geom=geom, plane_co=(0, 0, cut * r), plane_no=(0, 0, 1), clear_inner=True)
    _place(bm, (0, 0, 0), (0, 0, 0), scale)
    _place(bm, at, rot)
    o = _obj(bm, name, mat)
    for p in o.data.polygons:
        p.use_smooth = True
    return o


def torus(at, R, r, mat=None, rot=(0, 0, 0), scale=(1, 1, 1), segs=16, ring=6, name='torus'):
    bm = bmesh.new()
    for i in range(segs):
        a = 2 * math.pi * i / segs
        for j in range(ring):
            b = 2 * math.pi * j / ring
            bm.verts.new(((R + r * math.cos(b)) * math.cos(a), (R + r * math.cos(b)) * math.sin(a), r * math.sin(b)))
    bm.verts.ensure_lookup_table()
    for i in range(segs):
        for j in range(ring):
            a = i * ring + j; b = i * ring + (j + 1) % ring
            c = ((i + 1) % segs) * ring + (j + 1) % ring; d = ((i + 1) % segs) * ring + j
            bm.faces.new((bm.verts[a], bm.verts[b], bm.verts[c], bm.verts[d]))
    _place(bm, (0, 0, 0), (0, 0, 0), scale)
    _place(bm, at, rot)
    o = _obj(bm, name, mat)
    for p in o.data.polygons:
        p.use_smooth = True
    return o


def solidify(o, t):
    return apply_mod(o, 'SOLIDIFY', thickness=t, offset=0)
