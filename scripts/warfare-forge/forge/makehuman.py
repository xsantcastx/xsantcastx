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
    vet = b.get('veteran', 1.0)
    clamp = lambda x: max(0.0, min(1.0, x))
    d = {
        'gender': 1.0 - f,
        # 0.5 = 25 years, 1.0 = 90; a veteran (owner, 2026-12-18: "heroes of war, mean machines") is ~38
        'age': clamp(0.5 + 0.12 * vet + 0.35 * b.get('age', 0.0)),
        'muscle': clamp((0.8 - 0.2 * f) + 0.18 * vet + 0.8 * (bulk - 1.0) - 0.35 * b.get('gaunt', 0.0)),
        'weight': clamp(0.5 + 0.08 * vet + 0.6 * (bulk - 1.0) - 0.4 * b.get('gaunt', 0.0)),
        'proportions': 1.0,                                         # idealised, not average
        'height': 0.5, 'cupsize': 0.5, 'firmness': 0.6,
        'race': {'asian': 0.2, 'caucasian': 0.6, 'african': 0.2},
    }
    if b.get('plan') == 'brute':
        d.update(muscle=1.0, weight=clamp(0.75 + 0.5 * (bulk - 1.0)))
    for k, v in (b.get('mh') or {}).items():
        if k == 'race':
            d['race'].update(v)
        else:
            d[k] = v
    return d


def _pm(name, v, scale=1.0):
    """A signed knob -> the incr/decr target pair MakeHuman splits it into."""
    v *= scale
    if abs(v) < 1e-4:
        return []
    return [(name.replace('%', 'incr' if v > 0 else 'decr'), min(1.0, abs(v)))]


def targets(b):
    """Forge body knobs -> MakeHuman detail targets [(path under data/targets, weight)]. Height is set
    afterwards by scaling, so longer legs mean a shorter torso (as in body.joints)."""
    t = []
    ll = b.get('leg_len', 1.0) - 1.0      # leg_len 1.1 -> weight 1 on both leg targets (the most MakeHuman allows)
    t += _pm('legs/measure-upperleg-height-%', ll, 10.0) + _pm('legs/measure-lowerleg-height-%', ll, 10.0)
    t += _pm('torso/measure-waist-circ-%', b.get('waist', 1.0) - 1.0, 5.5)
    t += _pm('torso/measure-shoulder-dist-%', b.get('shoulders', 1.0) - 1.0, 4.0)
    t += _pm('torso/measure-hips-circ-%', b.get('hips', 1.0) - 1.0, 4.0)
    t += _pm('arms/measure-upperarm-length-%', b.get('arm_len', 1.0) - 1.0, 6.0)
    t += _pm('arms/measure-lowerarm-length-%', b.get('arm_len', 1.0) - 1.0, 6.0)
    for sd in 'lr':
        t += _pm(sd + '-hand-fingers-length-%', b.get('finger_len', 1.0) - 1.0 + 0.8 * b.get('claws', 0.0), 2.0)
    t = [('hands/' + p if p.startswith(('l-hand', 'r-hand')) else p, w) for p, w in t]
    # the dead: what rot takes from a MakeHuman face (sockets, cheeks, nose, lips, a slack jaw)
    rot = b.get('rot', 0.0)
    for sd in 'lr':
        t += _pm('cheek/%s-cheek-volume-%%' % sd, -0.6 * rot)   # gaunt and brow faces: face.mh_targets
        t += _pm('cheek/%s-cheek-bones-%%' % sd, 0.7 * rot)
    if rot:
        t += [('eyes/%s-eye-push1-in' % sd, min(1.0, rot)) for sd in 'lr']
        t += [('forehead/forehead-temple-decr', min(1.0, rot))]
    t += _pm('nose/nose-scale-depth-%', -b.get('nose_gone', 0.0))
    t += _pm('nose/nose-scale-vert-%', -0.6 * b.get('nose_gone', 0.0))
    t += _pm('mouth/mouth-lowerlip-volume-%', -b.get('lipless', 0.0))
    t += _pm('mouth/mouth-upperlip-volume-%', -b.get('lipless', 0.0))
    t += _pm('chin/chin-jaw-drop-%', b.get('jaw_open', 0.0))
    t += _pm('chin/chin-prognathism-%', b.get('underbite', 0.0))
    t += _pm('head/head-scale-vert-%', 0.6 * b.get('skull_long', 0.0))
    t += _pm('head/head-back-scale-depth-%', b.get('skull_long', 0.0))
    if b.get('plan') == 'brute':
        t += [('torso/torso-vshape-incr', 1.0), ('torso/torso-muscle-dorsi-incr', 1.0), ('torso/torso-muscle-pectoral-incr', 1.0)]
        for sd in 'lr':
            t += [('arms/%s-upperarm-muscle-incr' % sd, 1.0), ('arms/%s-lowerarm-muscle-incr' % sd, 1.0),
                  ('arms/%s-upperarm-shoulder-muscle-incr' % sd, 1.0)]
    if b.get('asym'):
        import random
        r = random.Random(b.get('seed', 1))
        for n in ('brown-1', 'cheek-1', 'cheek-2', 'ear-1', 'ear-3', 'eye-1', 'eye-3', 'jaw-1', 'jaw-2', 'mouth-1',
                  'nose-1', 'nose-3', 'temple-1', 'top-1'):
            t.append(('asym/asym-%s-%s' % (n, r.choice('lr')), min(1.0, r.uniform(0.3, 1.0) * b['asym'])))
    vet = b.get('veteran', 1.0) * (1 - 0.4 * b.get('sex', 0.0))   # hard faces and thick necks, a bit less on women
    if vet:
        t += [('neck/measure-neck-circ-incr', 0.6 * vet), ('neck/neck-scale-vert-incr', 0.5 * vet), ('torso/torso-vshape-incr', 0.4 * vet),
              ('chin/chin-width-incr', 0.4 * vet), ('chin/chin-prominent-incr', 0.3 * vet),
              ('eyebrows/eyebrows-trans-forward', 0.45 * vet), ('forehead/forehead-nubian-incr', 0.25 * vet),
              ('asym/asym-nose-1-l', 0.5 * vet)]                                       # an old broken nose
        t += [('cheek/%s-cheek-bones-incr' % sd, 0.4 * vet) for sd in 'lr']
        t += [('cheek/%s-cheek-volume-decr' % sd, 0.3 * vet) for sd in 'lr']
    for path, w in (b.get('mh_targets') or {}).items():   # raw targets, e.g. {"head/head-fat-decr": 0.5}
        t.append((path, w))
    return t


def _load_targets(TS, obj, tl):
    import os
    root = os.path.join(os.path.dirname(importlib.import_module(EXT).__file__), 'data', 'targets')
    for path, w in tl:
        f = os.path.join(root, path + '.target.gz')
        if not os.path.exists(f):
            raise FileNotFoundError('MakeHuman target not found: ' + path)
        TS.load_target(obj, f, weight=w)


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


PROXY_DIR = __import__('os').path.join(__import__('os').path.dirname(__file__), '..', 'makehuman', 'proxymeshes')


def build(b, name='body', proxy=None, subdiv=1):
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
    _load_targets(TS, obj, targets(b))
    if obj.data.shape_keys:          # bake the target mix into the mesh
        obj.shape_key_add(name='mix', from_mix=True)
        for kb in list(obj.data.shape_keys.key_blocks):
            if kb.name != 'mix':
                obj.shape_key_remove(kb)
        obj.shape_key_remove(obj.data.shape_keys.key_blocks['mix'])
    P = _forge_rest_pose(HS, obj, b)
    C = _centroids(obj)               # measured after the pose (the helpers are skinned too)
    from . import mhproxy              # CC0 eyebrows and eyelashes, fitted on the full base mesh (they use its helpers)
    b['mh_proxies'] = mhproxy.dress_face(obj, b)
    if proxy:
        # a CC0 low-poly proxy (makehuman/proxymeshes, from MakeHuman's system assets) fitted over the
        # posed base mesh: clean game topology instead of a decimated 19k-vertex mesh
        import os
        path = os.path.abspath(os.path.join(PROXY_DIR, proxy, proxy + '.proxy'))
        px = HS.add_mhclo_asset(path, obj, asset_type='Proxymeshes', subdiv_levels=0, material_type='NONE',
                                set_up_rigging=False, interpolate_weights=False, import_subrig=False,
                                import_weights=False)
        bpy.context.view_layer.update()
        me = bpy.data.meshes.new_from_object(px.evaluated_get(bpy.context.evaluated_depsgraph_get()))
        bpy.data.objects.remove(px)
        _body_only(obj)                  # the full mesh stays as the surface the proxy snaps to
        po = bpy.data.objects.new(name, me)
        bpy.context.scene.collection.objects.link(po)
        from .util import apply_mod
        if subdiv:                       # one Catmull-Clark level, then snapped back onto the full mesh:
            po = apply_mod(po, 'SUBSURF', levels=subdiv, render_levels=subdiv)   # the proxy's clean loops
        po = apply_mod(po, 'SHRINKWRAP', target=obj, wrap_method='NEAREST_SURFACEPOINT')  # with its detail
        bpy.data.objects.remove(obj)
        obj = po
    else:
        _body_only(obj)
    obj.vertex_groups.clear()
    # scale to the spec's height (crown); MakeHuman's own height macro stays at average
    bot = min(v.co.z for v in obj.data.vertices)     # detail targets can move the soles off the ground
    top = max(v.co.z for v in obj.data.vertices)
    k = b['height'] / (top - bot)
    up = Vector((0, 0, bot))
    for v in obj.data.vertices:
        v.co = (v.co - up) * k
    C = {n: (c - up) * k for n, c in C.items()}
    P = {n: (c - up) * k for n, c in P.items()}
    for n in b['mh_proxies']:
        for v in bpy.data.objects[n].data.vertices:
            v.co = (v.co - up) * k
    h = b['height'] / 1.8
    J = {'root': Vector((0, 0, 0))}
    th = C['joint-l-upper-leg']
    J['hips'] = Vector((0, C['joint-pelvis'].y, th.z + 0.04 * h))
    J['spine'] = C['joint-spine-3'].copy()
    J['chest'] = C['joint-spine-1'].copy()
    J['neck'] = C['joint-neck'].copy()
    # the head joint goes where the Forge's head maths expects it relative to the eyes, so every piece
    # placed on the face (eyes, teeth, hats, helmets) lands on the MakeHuman face; bone pivot moves ~5 cm
    hs = b['head'] * b['height'] / 1.8
    eyes = (C['helper-l-eye'] + C['helper-r-eye']) / 2
    J['head'] = Vector((0, eyes.y + 0.0712 * hs, eyes.z - 0.012 * hs - 0.1 * hs))
    J['head_end'] = Vector((0, J['head'].y, b['height']))
    if J['head'].z <= J['neck'].z + 0.02:
        J['head'] = J['neck'] + Vector((0, 0, 0.03))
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
    hc = J['head'] + Vector((0, 0, 0.1 * hs))
    eye = C['helper-l-eye'] - hc
    return obj, J, (eye.x, eye.y, eye.z)


def _body_only(obj):
    """Delete MakeHuman's helper geometry (joint cubes, eye/teeth/hair helpers), keep the skin."""
    import bmesh
    body_g = obj.vertex_groups['body'].index
    bm = bmesh.new(); bm.from_mesh(obj.data)
    dl = bm.verts.layers.deform.verify()
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if body_g not in v[dl]], context='VERTS')
    bm.to_mesh(obj.data); bm.free()


def _forge_rest_pose(HS, obj, b=None):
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
    # stand tall: MakeHuman's rest (older bodies most of all) leans the neck ~20 degrees forward and drops
    # the chin. Set each spine/neck bone's forward lean (degrees from vertical, + = forward): chest out,
    # neck up, face level. The dead and Brutes stoop again below (hunch, head_forward).
    from mathutils import Quaternion
    stand = (b or {}).get('stand', 1.0)
    for n, deg in (('spine_01', 4), ('spine_02', -4), ('spine_03', -8), ('neck_01', 4), ('head', -4)):
        if not stand or n not in pose:
            continue
        pb = pose[n]
        bpy.context.view_layer.update()
        d = (pb.tail - pb.head).normalized()
        cur = math.degrees(math.atan2(-d.y, d.z))
        m = pb.matrix.copy(); loc = m.to_translation()
        q = Quaternion((1, 0, 0), math.radians((deg - cur) * stand))
        pb.matrix = Matrix.Translation(loc) @ q.to_matrix().to_4x4() @ Matrix.Translation(-loc) @ m
    hunch, hf = (b or {}).get('hunch', 0.0), (b or {}).get('head_forward', 0.0)
    if hunch or hf:   # the dead and Brutes stoop: bend the spine and neck forward, lift the face again
        bends = (('spine_02', 10 * hunch), ('spine_03', 16 * hunch), ('neck_01', 14 * hunch + 300 * hf),
                 ('head', -(26 * hunch + 300 * hf) * 0.8))
        for n, deg in bends:
            pb = pose[n]
            bpy.context.view_layer.update()
            m = pb.matrix.copy(); loc = m.to_translation()
            q = Quaternion((1, 0, 0), math.radians(deg))
            pb.matrix = Matrix.Translation(loc) @ q.to_matrix().to_4x4() @ Matrix.Translation(-loc) @ m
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
    fist = (b or {}).get('fist', 0.0)
    for side in 'lr' if fist else '':             # fingers closed round a hilt (the Forge's own bones stop at the hand)
        at = lambda n: pose[f'{n}_{side}'].head.copy()
        across = (at('pinky_01') - at('index_01')).normalized()
        along = (at('middle_02') - at('middle_01')).normalized()
        palm = along.cross(across).normalized()
        if (pose['thumb_03_' + side].tail - at('middle_01')).dot(palm) < 0:
            palm.negate()                         # the thumb stands on the palm's side
        axis = along.cross(palm).normalized()     # turning about it takes the fingers into the palm
        bends = [(f'{f}_0{i + 1}', axis, a) for f in ('index', 'middle', 'ring', 'pinky') for i, a in enumerate((62, 82, 48))]
        lay = {'thumb_02': along * 0.75 + palm * 0.5 + across * 0.35, 'thumb_03': across * 0.9 + along * 0.35 - palm * 0.1}   # the thumb over them
        for n, ax, deg in bends + [(n, None, 0) for n in lay]:
            pb = pose[f'{n}_{side}']
            bpy.context.view_layer.update()
            m = pb.matrix.copy(); loc = m.to_translation()
            q = Quaternion(ax, math.radians(deg)) if ax else (pb.tail - pb.head).normalized().rotation_difference(lay[n].normalized())
            q = Quaternion().slerp(q, fist)
            pb.matrix = Matrix.Translation(loc) @ q.to_matrix().to_4x4() @ Matrix.Translation(-loc) @ m
    bpy.context.view_layer.update()
    mod = next(m for m in obj.modifiers if m.type == 'ARMATURE')
    bpy.context.view_layer.objects.active = obj
    with bpy.context.temp_override(object=obj, active_object=obj):
        bpy.ops.object.modifier_apply(modifier=mod.name)
    obj.parent = None
    bpy.data.objects.remove(rig)
    return out
