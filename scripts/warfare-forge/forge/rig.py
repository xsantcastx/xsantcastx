"""Skeleton from the body's joints, skin weights, and rigid gear on single bones.

Bone names are plain (hips, spine, chest, neck, head, upper_arm.L ...) plus a `weapon` bone that the
game hangs the current gun on (child of hand.R). Every character shares this layout, so every
animation clip plays on every character."""
import bpy
from mathutils import Vector
from .body import BONES
from .util import link


def build_armature(J, name='rig'):
    arm = bpy.data.armatures.new(name)
    obj = link(bpy.data.objects.new(name, arm))
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    eb = arm.edit_bones
    root = eb.new('root'); root.head = (0, 0, 0); root.tail = (0, 0.25, 0)
    for bname, child, parent in BONES:
        b = eb.new(bname)
        b.head = J[bname]; b.tail = J[child]
        # roll: bone local Z points to the figure's back (+Y) where possible -> stable rotations
        b.align_roll(Vector((0, 1, 0)) if abs((J[child] - J[bname]).normalized().y) < 0.9 else Vector((0, 0, 1)))
        b.parent = eb[parent] if parent else root
        b.use_connect = False
    # `gun`: the control we animate (aim, recoil, reload); child of the chest. `weapon`: the socket the
    # game hangs the current gun mesh on, at the grip, pointing down the barrel (-Y = forward).
    # Both hands reach the gun with IK (grip and foregrip), then everything is baked to plain FK keys.
    ch = eb['chest']
    grip = Vector((-0.11, -0.32, J['chest'].z + 0.02))
    g = eb.new('gun'); g.head = grip; g.tail = grip + Vector((0, -0.2, 0)); g.align_roll(Vector((0, 0, 1))); g.parent = ch
    w = eb.new('weapon'); w.head = grip; w.tail = grip + Vector((0, -0.2, 0)); w.align_roll(Vector((0, 0, 1))); w.parent = g
    fg = eb.new('ik_hand.L'); fg.head = grip + Vector((0, -0.27, 0.03)); fg.tail = fg.head + Vector((0, -0.05, 0)); fg.parent = g
    gr = eb.new('ik_hand.R'); gr.head = grip; gr.tail = grip + Vector((0, -0.05, 0)); gr.parent = g
    for side, s in (('L', 1), ('R', -1)):
        p = eb.new('pole.' + side)
        p.head = J['forearm.' + side] + Vector((s * 0.35, 0.25, -0.35)); p.tail = p.head + Vector((0, 0, 0.05)); p.parent = ch
    bpy.ops.object.mode_set(mode='OBJECT')
    for n in ('ik_hand.L', 'ik_hand.R', 'root', 'gun', 'weapon', 'pole.L', 'pole.R'):
        arm.bones[n].use_deform = False
    return obj


def arm_ik(rig, on=True):
    """Hands on the gun: IK on both forearms (chain 2) to the grip/foregrip, hands copy the gun's turn."""
    pb = rig.pose.bones
    for side in 'LR':
        fa = pb['forearm.' + side]
        for c in list(fa.constraints):
            fa.constraints.remove(c)
        h = pb['hand.' + side]
        for c in list(h.constraints):
            h.constraints.remove(c)
        if not on:
            continue
        ik = fa.constraints.new('IK')
        ik.target = rig; ik.subtarget = 'ik_hand.' + side
        ik.pole_target = rig; ik.pole_subtarget = 'pole.' + side
        ik.pole_angle = 0.0 if side == 'L' else 3.14159
        ik.chain_count = 2
        cr = h.constraints.new('COPY_ROTATION')
        cr.target = rig; cr.subtarget = 'gun'; cr.influence = 0.6


def skin(body, rig):
    """Automatic (heat) weights, the same as Ctrl+P > With Automatic Weights."""
    for o in bpy.context.view_layer.objects:
        o.select_set(False)
    body.select_set(True); rig.select_set(True)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.parent_set(type='ARMATURE_AUTO')
    bad = [v.index for v in body.data.vertices if not v.groups]
    if len(bad) > len(body.data.vertices) * 0.5 and not getattr(skin, '_proxy', False):
        # Heat weighting gives up on a whole mesh it can't solve (open seams, a fitted proxy's
        # touching folds): solve it on a watertight voxel copy instead and copy the weights across
        bad = _skin_via_voxel_copy(body, rig)
    if bad:
        # Heat weighting fails on very thin or split bodies (ghouls): fall back to distance weights
        # for every vertex it missed, so nothing is ever left behind when the skeleton moves.
        envelope(body, rig, bad if len(bad) < len(body.data.vertices) * 0.5 else None)
    return len(bad)


def _skin_via_voxel_copy(body, rig):
    from .util import apply_mod
    tmp = body.copy(); tmp.data = body.data.copy(); tmp.name = body.name + '_heat'
    for c in body.users_collection:
        c.objects.link(tmp)
    tmp.parent = None
    tmp.modifiers.clear()
    tmp.vertex_groups.clear()
    tmp = apply_mod(tmp, 'REMESH', mode='VOXEL', voxel_size=0.008)
    skin._proxy = True
    try:
        skin(tmp, rig)
    finally:
        skin._proxy = False
    for g in tmp.vertex_groups:
        if g.name not in body.vertex_groups:
            body.vertex_groups.new(name=g.name)
    for g in list(body.vertex_groups):
        g.remove(list(range(len(body.data.vertices))))
    dt = body.modifiers.new('weights', 'DATA_TRANSFER')
    dt.object = tmp; dt.use_vert_data = True; dt.data_types_verts = {'VGROUP_WEIGHTS'}
    dt.vert_mapping = 'POLYINTERP_NEAREST'
    dt.layers_vgroup_select_src = 'ALL'; dt.layers_vgroup_select_dst = 'NAME'
    bpy.context.view_layer.objects.active = body
    with bpy.context.temp_override(object=body, active_object=body):
        bpy.ops.object.modifier_move_to_index(modifier=dt.name, index=0)
        bpy.ops.object.modifier_apply(modifier=dt.name)
    bpy.data.objects.remove(tmp)
    return [v.index for v in body.data.vertices if not v.groups]


def envelope(body, rig, only=None):
    """Distance-to-bone weights: the nearest bone segments share each vertex (falloff 1/d^4)."""
    segs = []
    for b in rig.data.bones:
        if b.use_deform:
            segs.append((b.name, b.head_local.copy(), b.tail_local.copy()))
    groups = {n: (body.vertex_groups.get(n) or body.vertex_groups.new(name=n)) for n, _, _ in segs}
    idx = only if only is not None else range(len(body.data.vertices))
    if only is None:
        for g in groups.values():
            g.remove(list(range(len(body.data.vertices))))
    for i in idx:
        co = body.data.vertices[i].co
        ds = []
        for n, a, b in segs:
            ab = b - a
            t = max(0.0, min(1.0, (co - a).dot(ab) / max(ab.length_squared, 1e-9)))
            ds.append(((co - (a + ab * t)).length, n))
        ds.sort()
        near = [d for d in ds[:3] if d[0] < ds[0][0] + 0.03]
        ws = [(1.0 / max(d, 1e-3) ** 4, n) for d, n in near]
        tot = sum(w for w, _ in ws)
        for w, n in ws:
            groups[n].add([i], w / tot, 'REPLACE')


def attach(obj, rig, bone):
    """Rigid gear: 100% to one bone, armature modifier, parented to the rig."""
    vg = obj.vertex_groups.new(name=bone)
    vg.add(list(range(len(obj.data.vertices))), 1.0, 'REPLACE')
    obj.parent = rig
    m = obj.modifiers.new('rig', 'ARMATURE'); m.object = rig
    return obj
