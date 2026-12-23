"""Real motion on a Forge body: puts a clip from forge/mocap_data (see ../mocap.py) on any rig.

Each bone turns as far from rest as the actor's did, limbs are aimed exactly where the actor's were (the
two rests differ in the arms), and the pelvis track is scaled by leg length, so one clip fits every
body. The rifle is ours: `hold` keeps it shouldered and level in front of whatever the torso does (the
hands reach it by IK, as in the hand-made clips), `carry` lets it ride in the right hand, `drop` lets go."""
import functools
import json
import math
import os
from mathutils import Matrix, Quaternion, Vector

DATA = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'mocap_data')
ORDER = ['hips', 'spine', 'chest', 'neck', 'head'] + [f'{b}.{s}' for s in 'LR' for b in
         ('shoulder', 'upper_arm', 'forearm', 'hand', 'thigh', 'shin', 'foot', 'toe')]


@functools.lru_cache(None)
def load(name):
    with open(os.path.join(DATA, name + '.json')) as f:
        return json.load(f)


def frames(name):
    return len(load(name)['hips']) - 1


def _lerp(rows, x, kind):
    i = min(int(x), len(rows) - 2)
    a, b = kind(rows[i]), kind(rows[i + 1])
    return a.slerp(b, x - i) if kind is Quaternion else a.lerp(b, x - i)


def body(rig, name, t, lift=None):
    """Pose the whole body at phase t (0..1). Returns {bone: armature-space matrix}.
    lift: {bone: degrees} tips single bones back from the actor's pose (chin up, back straighter)."""
    clip, x = load(name), t * frames(name)
    rest = {b.name: b.matrix_local for b in rig.data.bones}
    posed = {'root': rest['root'].copy()}
    leg = rest['hips'].translation.z
    for bone in ORDER:
        turn = _lerp(clip['rot'][bone], x, Quaternion)
        if bone in clip['dir']:            # aim our limb where the actor's pointed at rest, then turn it
            ours = rest[bone].to_3x3() @ Vector((0, 1, 0))
            turn = turn @ ours.rotation_difference(Vector(clip['dir'][bone]))
        if lift and bone in lift:
            turn = Quaternion((1, 0, 0), math.radians(-lift[bone])) @ turn
        m = (turn.to_matrix() @ rest[bone].to_3x3()).to_4x4()
        if bone == 'hips':
            m.translation = _lerp(clip['hips'], x, Vector) * leg
        else:
            up = rig.data.bones[bone].parent.name
            m.translation = posed[up] @ (rest[up].inverted() @ rest[bone].translation)
        posed[bone] = m
        put(rig, bone, posed)
    return posed


def put(rig, bone, posed):
    """Write a bone's armature-space matrix as its pose, given its parent's (both in `posed`)."""
    b = rig.data.bones[bone]
    pb = rig.pose.bones[bone]
    pb.rotation_mode = 'QUATERNION'
    base = posed[b.parent.name] @ b.parent.matrix_local.inverted() @ b.matrix_local
    pb.matrix_basis = base.inverted() @ posed[bone]


def _gun(rig, posed, at, turn=None):
    m = rig.data.bones['gun'].matrix_local.to_3x3()
    posed['gun'] = ((turn.to_matrix() @ m) if turn else m).to_4x4()
    posed['gun'].translation = at
    put(rig, 'gun', posed)


def _turn(pitch=0.0, roll=0.0, yaw=0.0):
    """Degrees: muzzle down, rolled to the right side, swung to the figure's left."""
    return (Quaternion((0, 0, 1), math.radians(yaw)) @ Quaternion((1, 0, 0), math.radians(pitch))
            @ Quaternion((0, 1, 0), math.radians(roll)))


def hold(rig, posed, low=0.0, shift=(0, 0, 0), turn=None, elbows=None):
    """Shouldered: the grip sits off the right shoulder where the standing aim has it, barrel level.
    elbows: metres out and down from the shoulders the elbows point to (default: the rig's own poles)."""
    bones = rig.data.bones
    rest = bones['gun'].head_local - bones['upper_arm.R'].head_local
    at = posed['upper_arm.R'].translation + rest + Vector(shift)
    at.z = max(at.z, low)
    _gun(rig, posed, at, turn)
    if elbows:
        for s, x in (('L', 1), ('R', -1)):
            p = 'pole.' + s
            m = bones[p].matrix_local.copy()
            m.translation = posed['upper_arm.' + s].translation + Vector((x * elbows[0], 0, -elbows[1]))
            posed[p] = m
            put(rig, p, posed)


def carry(rig, posed, low=0.0, turn=None, side='R'):
    at = posed['hand.' + side].translation.copy()
    at.z = max(at.z, low)
    _gun(rig, posed, at, turn)


def wield(rig, posed, name, t):
    """A blade in the right fist, along the actor's own grip, its edge the way the knuckles face."""
    along = _lerp(load(name)['grip'], t * frames(name), Vector).normalized()
    edge = posed['hand.R'].to_3x3() @ Vector((0, 1, 0))
    side = along.cross(edge).normalized()
    turn = Matrix((side, -along, side.cross(-along))).transposed()      # the gun bone's rest: right X, muzzle -Y, up Z
    m = posed['hand.R']
    _gun(rig, posed, m.translation + m.to_3x3() @ Vector((0, 0.08, 0)), turn.to_quaternion())


def drop(rig, posed, t, let_go, land, rest_at, name, yaw):
    """In the right hand until phase let_go, on its side on the ground from phase land."""
    k = min(1.0, max(0.0, (t - let_go) / (land - let_go)))
    at = posed['hand.R'].translation.copy()
    if k > 0:
        start = drop.last.setdefault(name, at)
        end = Vector((start.x + rest_at[0], start.y + rest_at[1], 0.05))
        at = start.lerp(end, k)
        at.z = start.z + (0.05 - start.z) * k * k
    else:
        drop.last[name] = at
    tip = min(1.0, t / land)
    _gun(rig, posed, at, _turn(pitch=35 * math.sin(math.pi * tip), roll=88 * tip * tip, yaw=yaw * tip))


drop.last = {}


def lowest(rig):
    """The lowest point of the bodies this rig bends, as posed right now."""
    import bpy
    import numpy as np
    dg = bpy.context.evaluated_depsgraph_get()
    low = math.inf
    for o in bpy.data.objects:
        if o.type == 'MESH' and any(m.type == 'ARMATURE' and m.object == rig for m in o.modifiers):
            ev = o.evaluated_get(dg)
            me = ev.to_mesh()
            co = np.empty(len(me.vertices) * 3, dtype=np.float32)
            me.vertices.foreach_get('co', co)
            w = np.array(rig.matrix_world.inverted() @ o.matrix_world)
            low = min(low, float((co.reshape(-1, 3) @ w[2, :3] + w[2, 3]).min()))
            ev.to_mesh_clear()
    return low


def settle(rig, rows, lows, ground, loop):
    """Shift each recorded frame so its lowest point sits on `ground`, eased over a few frames so a
    footfall never jolts the body. rows: [{bone: (loc, rot, scale)}] from anim.bake_clips."""
    n = len(lows)
    w = [math.exp(-(k / 2.0) ** 2) for k in range(-4, 5)]
    up = rig.data.bones['hips'].matrix_local.to_3x3().inverted() @ Vector((0, 0, 1))
    for f, row in enumerate(rows):
        at = [(f + k) % (n - 1) if loop else min(n - 1, max(0, f + k)) for k in range(-4, 5)]
        dz = sum(a * (ground - lows[i]) for a, i in zip(w, at)) / sum(w)
        loc, rot, sc = row['hips']
        row['hips'] = (loc + up * dz, rot, sc)
