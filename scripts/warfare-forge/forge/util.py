"""Small helpers shared by every part of the forge: scene reset, object/mesh plumbing, maths."""
import math
import bpy
import bmesh
from mathutils import Vector, Matrix, Quaternion


def reset():
    """Empty scene, metric units, Z up (Blender), the character faces -Y (glTF exports that as +Z)."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.unit_settings.system = 'METRIC'
    return s


def link(obj, coll=None):
    (coll or bpy.context.scene.collection).objects.link(obj)
    return obj


def bake_mesh(obj, name=None):
    """Evaluate modifiers / metaballs / curves into a plain mesh object and delete the source."""
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(obj.evaluated_get(dg))
    out = bpy.data.objects.new(name or obj.name, me)
    out.matrix_world = obj.matrix_world.copy()
    link(out)
    if obj.type == 'META':
        mb = obj.data
        bpy.data.objects.remove(obj)
        bpy.data.metaballs.remove(mb)
    else:
        bpy.data.objects.remove(obj)
    return out


def apply_mod(obj, kind, **props):
    m = obj.modifiers.new(kind.lower(), kind)
    for k, v in props.items():
        setattr(m, k, v)
    return bake_mesh(obj, obj.name)


def apply_transform(obj):
    obj.data.transform(obj.matrix_world)
    obj.matrix_world = Matrix.Identity(4)


def tri_count(obj):
    return sum(len(p.vertices) - 2 for p in obj.data.polygons)


def decimate_to(obj, tris):
    n = tri_count(obj)
    if n <= tris:
        return obj
    return apply_mod(obj, 'DECIMATE', ratio=tris / n, use_collapse_triangulate=True)


def shade_smooth(obj, angle=None):
    for p in obj.data.polygons:
        p.use_smooth = True
    if angle is not None:
        # Blender 4.1+: auto smooth is a modifier/attribute; sharp edges by angle via bmesh.
        bm = bmesh.new(); bm.from_mesh(obj.data)
        for e in bm.edges:
            if len(e.link_faces) == 2 and e.calc_face_angle(0) > angle:
                e.smooth = False
        bm.to_mesh(obj.data); bm.free()


def look_quat(direction, up=Vector((0, 0, 1))):
    """Quaternion that turns +X onto `direction` (metaball capsules lie along X)."""
    d = Vector(direction).normalized()
    return Vector((1, 0, 0)).rotation_difference(d)


def join(objs, name):
    """Join meshes into one (no bpy.ops): merges vertex groups and materials by name."""
    objs = [o for o in objs if o is not None]
    bm = bmesh.new()
    mats, groups = [], []
    vg_layer = bm.verts.layers.deform.verify()
    for o in objs:
        me = o.data.copy()
        me.transform(o.matrix_world)
        # material remap
        remap = []
        for m in me.materials:
            if m not in mats:
                mats.append(m)
            remap.append(mats.index(m))
        gmap = []
        for g in o.vertex_groups:
            if g.name not in groups:
                groups.append(g.name)
            gmap.append(groups.index(g.name))
        tmp = bmesh.new(); tmp.from_mesh(me)
        tdl = tmp.verts.layers.deform.verify()
        for f in tmp.faces:
            f.material_index = remap[f.material_index] if remap else 0
        for v in tmp.verts:
            dv = dict(v[tdl])
            v[tdl].clear()
            for gi, w in dv.items():
                v[tdl][gmap[gi]] = w
        tmp.to_mesh(me); tmp.free()
        bm.from_mesh(me)
        bpy.data.meshes.remove(me)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me); bm.free()
    for m in mats:
        me.materials.append(m)
    out = link(bpy.data.objects.new(name, me))
    for g in groups:
        out.vertex_groups.new(name=g)
    for o in objs:
        d = o.data
        bpy.data.objects.remove(o)
        if d and d.users == 0 and isinstance(d, bpy.types.Mesh):
            bpy.data.meshes.remove(d)
    return out


def set_group(obj, group, weight=1.0):
    """Put every vertex of obj into one vertex group (rigid gear rides one bone)."""
    vg = obj.vertex_groups.get(group) or obj.vertex_groups.new(name=group)
    vg.add(list(range(len(obj.data.vertices))), weight, 'REPLACE')


def assign_material(obj, mat):
    obj.data.materials.clear()
    obj.data.materials.append(mat)


def rng(seed):
    import random
    return random.Random(seed)
