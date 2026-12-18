"""Living human bodies from MakeHuman (MPFB2 for Blender): the CC0 base mesh and its CC0 targets
(gender, muscle, weight, proportions...), measured into the Forge's own joints so everything downstream
is unchanged: rig.build_armature, heat skinning, the material regions, garments, armour, gear and clips.

Licences: MPFB's code is GPL-3 and is only run here as a tool, like Blender (never copied into the repo
or the game). Its assets (base mesh, targets, rigs) are CC0, and MakeHuman claims nothing over output
made with them (LICENSE.md, section D). Setup (once per machine): see README "MakeHuman bodies".

Body knobs that apply here (body.DEFAULT_BODY): height, sex, bulk, gaunt, age, plus `mh` for raw MPFB
macro overrides, e.g. {"mh": {"muscle": 0.8, "proportions": 1.0, "cupsize": 0.4}}.
"""
import importlib
from mathutils import Vector
import bpy

EXT = 'bl_ext.user_default.mpfb'


def available():
    try:
        _services()
        return True
    except Exception:
        return False


def _services():
    import addon_utils
    if EXT not in {m.__name__ for m in addon_utils.modules()}:
        raise RuntimeError('MPFB2 is not installed in this Blender (README: MakeHuman bodies)')
    addon_utils.enable(EXT, default_set=True)
    HS = importlib.import_module(EXT + '.services.humanservice').HumanService
    TS = importlib.import_module(EXT + '.services.targetservice').TargetService
    return HS, TS


def macros(b):
    """Forge body knobs -> MPFB macro details (all 0..1)."""
    f = b.get('sex', 0.0)
    bulk = b.get('bulk', 1.0)
    clamp = lambda x: max(0.0, min(1.0, x))
    d = {
        'gender': 1.0 - f,
        'age': clamp(0.5 + 0.35 * b.get('age', 0.0)),             # 0.5 = 25 years
        'muscle': clamp((0.8 - 0.2 * f) + 0.8 * (bulk - 1.0) - 0.35 * b.get('gaunt', 0.0)),
        'weight': clamp(0.5 + 0.6 * (bulk - 1.0) - 0.4 * b.get('gaunt', 0.0)),
        'proportions': 1.0,                                         # idealised, not average
        'height': 0.5, 'cupsize': 0.5, 'firmness': 0.6,
        'race': {'asian': 0.2, 'caucasian': 0.6, 'african': 0.2},
    }
    for k, v in (b.get('mh') or {}).items():
        if k == 'race':
            d['race'].update(v)
        else:
            d[k] = v
    return d


def _data_target(rel):
    """A target by its path under MPFB's data/targets (expression units: 'expression/units/caucasian/...')."""
    import os
    mod = importlib.import_module(EXT)
    p = os.path.join(os.path.dirname(mod.__file__), 'data', 'targets', rel + '.target.gz')
    return p if os.path.exists(p) else None


def _centroids(obj):
    """Joint helper cubes -> their centres (MakeHuman marks every joint with a little cube)."""
    gi = {g.index: g.name for g in obj.vertex_groups}
    acc = {}
    for v in obj.data.vertices:
        for g in v.groups:
            n = gi[g.group]
            if n.startswith('joint-') or n in ('helper-l-eye', 'helper-r-eye'):
                a = acc.setdefault(n, [Vector(), 0])
                a[0] += v.co
                a[1] += 1
    return {n: a[0] / a[1] for n, a in acc.items()}


def build(b, name='body'):
    """A MakeHuman body for body spec `b` (already merged with DEFAULT_BODY). Returns (mesh object with
    the helpers removed, no shape keys, no vertex groups; Forge joints J; eye centre offset from the
    head centre, for the eyes gear)."""
    import bmesh
    HS, TS = _services()
    obj = HS.create_human(mask_helpers=False, feet_on_ground=True, macro_detail_dict=macros(b))
    obj.name = name
    from . import face                 # the face knobs as MakeHuman's CC0 face targets (face.mh_targets)
    for tname, w in face.mh_targets(b).items():
        path = TS.target_full_path(tname) if '/' not in tname else _data_target(tname)
        if path and w > 0.005:
            TS.load_target(obj, path, weight=min(1.0, w), name=tname)
    for m in list(obj.modifiers):
        obj.modifiers.remove(m)
    if obj.data.shape_keys:          # bake the target mix into the mesh
        obj.shape_key_add(name='mix', from_mix=True)
        for kb in list(obj.data.shape_keys.key_blocks):
            if kb.name != 'mix':
                obj.shape_key_remove(kb)
        obj.shape_key_remove(obj.data.shape_keys.key_blocks['mix'])
    C = _centroids(obj)
    P = _forge_rest_pose(HS, obj)      # straight arms 40 degrees down, legs under the hips, like joints()
    from . import mhproxy              # CC0 eyebrows and eyelashes, fitted on the full base mesh (they use its helpers)
    b['mh_proxies'] = mhproxy.dress_face(obj, b)
    body_g = obj.vertex_groups['body'].index
    bm = bmesh.new(); bm.from_mesh(obj.data)
    dl = bm.verts.layers.deform.verify()
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if body_g not in v[dl]], context='VERTS')
    bm.to_mesh(obj.data); bm.free()
    obj.vertex_groups.clear()
    # scale to the spec's height (crown); MakeHuman's own height macro stays at average
    top = max(v.co.z for v in obj.data.vertices)
    k = b['height'] / top
    for v in obj.data.vertices:
        v.co *= k
    for n in b['mh_proxies']:
        for v in bpy.data.objects[n].data.vertices:
            v.co *= k
    C = {n: c * k for n, c in C.items()}
    P = {n: c * k for n, c in P.items()}
    h = b['height'] / 1.8
    J = {'root': Vector((0, 0, 0))}
    th = C['joint-l-upper-leg']
    J['hips'] = Vector((0, C['joint-pelvis'].y, th.z + 0.04 * h))
    J['spine'] = C['joint-spine-3'].copy()
    J['chest'] = C['joint-spine-1'].copy()
    J['neck'] = C['joint-neck'].copy()
    J['head'] = C['joint-head'].copy()
    J['head_end'] = Vector((0, J['head'].y, b['height']))
    for side, mh in (('L', 'l'), ('R', 'r')):
        c = lambda j: C['joint-%s-%s' % (mh, j)].copy()
        p = lambda j: (P[j[:-5] + '_' + mh + '_tail'] if j.endswith('_tail') else P[j + '_' + mh]).copy()
        J['shoulder.' + side] = c('clavicle')
        J['upper_arm.' + side] = p('upperarm')
        J['forearm.' + side] = p('lowerarm')
        J['hand.' + side] = p('hand')
        J['hand_end.' + side] = p('middle_03_tail')
        J['thigh.' + side] = p('thigh')
        J['shin.' + side] = p('calf')
        J['foot.' + side] = p('foot')
        ball, tip = p('ball'), p('ball_tail')
        J['toe.' + side] = Vector((ball.x, ball.y, 0.03 * h))
        J['toe_end.' + side] = Vector((tip.x, tip.y, 0.03 * h))
    # eyes gear: eyeball centre relative to the head centre the gear uses (face.head_centre)
    hs = b['head'] * h
    hc = J['head'] + Vector((0, 0, 0.1 * hs))
    eye = C['helper-l-eye'] - hc
    return obj, J, (eye.x, eye.y, eye.z)


def _forge_rest_pose(HS, obj):
    """Pose MakeHuman's rest (arms ~49 degrees down with bent elbows, feet wide) into the Forge's rest
    (body.joints: arms straight and 40 degrees down, knees and ankles under the hips), so the Forge's
    clips and poses mean the same on both bodies. Uses MPFB's own CC0 game-engine rig and weights,
    applies it to the mesh, removes it. Returns the posed joint positions by bone name (head; '<bone>_tail')."""
    import math
    from mathutils import Matrix
    rig = HS.add_builtin_rig(obj, 'game_engine')
    bpy.context.view_layer.update()
    pose = rig.pose.bones
    down = lambda s: Vector((s * math.sin(math.radians(50)), 0, -math.cos(math.radians(50))))
    want = []
    for side, s in (('l', 1), ('r', -1)):
        want += [('thigh_' + side, Vector((s * 0.01, -0.02, -0.41))), ('calf_' + side, Vector((s * 0.005, 0.04, -0.44))),
                 ('foot_' + side, None), ('upperarm_' + side, down(s)), ('lowerarm_' + side, down(s) + Vector((0, -0.03, 0))),
                 ('hand_' + side, down(s))]
    keep = {n: (pose[n].tail - pose[n].head).normalized() for n, d in want if d is None}
    for n, d in want:
        pb = pose[n]
        bpy.context.view_layer.update()
        cur = (pb.tail - pb.head).normalized()
        q = cur.rotation_difference((d if d is not None else keep[n]).normalized())
        m = pb.matrix.copy()
        loc = m.to_translation()
        pb.matrix = Matrix.Translation(loc) @ q.to_matrix().to_4x4() @ Matrix.Translation(-loc) @ m
    bpy.context.view_layer.update()
    W = rig.matrix_world
    out = {}
    for pb in pose:
        out[pb.name] = W @ pb.head
        out[pb.name + '_tail'] = W @ pb.tail
    mod = next(m for m in obj.modifiers if m.type == 'ARMATURE')
    bpy.context.view_layer.objects.active = obj
    with bpy.context.temp_override(object=obj, active_object=obj):
        bpy.ops.object.modifier_apply(modifier=mod.name)
    obj.parent = None
    bpy.data.objects.remove(rig)
    return out
