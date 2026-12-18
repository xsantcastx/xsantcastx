"""Procedural clips. A clip is a function of phase t (0..1) returning a pose:
    {bone: {'rot': (x, y, z) degrees about the figure's axes, 'loc': (x, y, z) metres}}
Axes: X = the figure's left, Y = its back, Z = up. Rotations apply Y, then Z, then X. Arms rest in an
A-pose 50 degrees out: Y +50 (left arm) / -50 (right arm) brings them down to the sides. A positive X turn tips the top of a bone forward
and swings the bottom back: a thigh swings FORWARD with a negative X, a knee bends with a positive X,
the spine leans forward with a positive X.

Arms of armed soldiers are not posed here: both hands ride the `gun` bone by IK, so posing `gun`
(aim, recoil, reload) moves the arms. Everything is then baked to plain keys for glTF.
"""
import math
import bpy
from mathutils import Quaternion, Vector, Matrix

FPS = 30
S = math.sin
C = math.cos
TAU = 2 * math.pi


def _q(rot):
    x, y, z = (math.radians(a) for a in rot)
    # Y first (arms: lower out of the A-pose), then Z (twist), then X (swing forward/back).
    return Quaternion((1, 0, 0), x) @ Quaternion((0, 0, 1), z) @ Quaternion((0, 1, 0), y)


def apply_pose(rig, pose):
    for pb in rig.pose.bones:
        pb.rotation_mode = 'QUATERNION'
        pb.rotation_quaternion = (1, 0, 0, 0)
        pb.location = (0, 0, 0)
    for name, p in pose.items():
        pb = rig.pose.bones.get(name)
        if pb is None:
            continue
        R = pb.bone.matrix_local.to_3x3()
        Ri = R.inverted()
        if 'rot' in p:
            pb.rotation_quaternion = (Ri @ _q(p['rot']).to_matrix() @ R).to_quaternion()
        if 'loc' in p:
            pb.location = Ri @ Vector(p['loc'])


def mix(*poses):
    out = {}
    for p in poses:
        for b, v in p.items():
            o = out.setdefault(b, {})
            for k, val in v.items():
                o[k] = tuple(a + c for a, c in zip(o.get(k, (0, 0, 0)), val))
    return out


# ── building blocks ────────────────────────────────────────────────────────────

def legs_cycle(t, stride=28, knee=40, bob=0.025, lift=1.0):
    """Walk/run legs. t in 0..1, left leg forward at t=0."""
    a = TAU * t
    p = {}
    for side, ph in (('L', 0.0), ('R', math.pi)):
        sw = S(a + ph + math.pi / 2)        # +1 = leg forward
        up = max(0.0, S(a + ph))            # knee lifts while the leg swings through
        p['thigh.' + side] = {'rot': (-stride * sw - 8 * up * lift, 0, 0)}
        p['shin.' + side] = {'rot': (knee * up * lift + 6, 0, 0)}
        p['foot.' + side] = {'rot': (-8 * sw + 6 * up, 0, 0)}
    p['hips'] = {'loc': (0, 0, -bob * abs(S(a))), 'rot': (0, 0, 5 * S(a + math.pi / 2))}
    p['spine'] = {'rot': (0, 0, -3 * S(a + math.pi / 2))}
    return p


def breathe(t, amt=1.0):
    a = TAU * t
    return {'chest': {'rot': (-1.5 * amt * S(a), 0, 0)}, 'neck': {'rot': (1.0 * amt * S(a), 0, 0)}}


# Unarmed, arms down: previews of the bare base and of single items.
RELAXED = {'upper_arm.L': {'rot': (6, 42, 0)}, 'upper_arm.R': {'rot': (4, -42, 0)},
           'forearm.L': {'rot': (-14, 0, 0)}, 'forearm.R': {'rot': (-18, 0, 0)},
           'head': {'rot': (-4, 0, 8)}, 'hips': {'rot': (0, 2, -6)}, 'thigh.L': {'rot': (-4, 0, 0)}, 'shin.L': {'rot': (8, 0, 0)}}


# Key-art stance (hero renders): contrapposto. The weight sits on the right leg, straight and under
# the body: the pelvis shifts over that foot and tips up on the right; the left leg rests, knee
# bent, foot turned out a little ahead. Ribcage and shoulders tip back the other way (left shoulder
# high), the head turns and drops a touch. Left arm hangs loose, a little off the body; the right arm
# is bent with the hand out at the side at hip height, wrist turned so the fingers close round a
# planted staff (hero.py stands the staff in that hand). Mix over RELAXED.
HERO = {'hips': {'rot': (0, 8, -6), 'loc': (-0.045, 0, -0.015)},
        'spine': {'rot': (2, -4, 3)}, 'chest': {'rot': (-3, -8, 6)},
        'neck': {'rot': (0, 2, -4)}, 'head': {'rot': (-3, 4, -10)},   # chin up: a war hero stands tall
        'thigh.R': {'rot': (0, -10, 4)}, 'shin.R': {'rot': (2, 0, 0)}, 'foot.R': {'rot': (-2, 0, 0)},
        'thigh.L': {'rot': (-18, -17, 12)}, 'shin.L': {'rot': (28, 0, 0)}, 'foot.L': {'rot': (-1, 5, 0)},
        'upper_arm.L': {'rot': (8, 38, 4)}, 'forearm.L': {'rot': (-24, 0, -10)}, 'hand.L': {'rot': (-6, 0, 10)},
        'upper_arm.R': {'rot': (28, -18, 21)}, 'forearm.R': {'rot': (-81, 0, -17)}, 'hand.R': {'rot': (-21, -38, 31)}}


# ── armed soldier ──────────────────────────────────────────────────────────────

AIM = {'gun': {'rot': (0, 0, 0)}, 'chest': {'rot': (4, 0, 0)}, 'head': {'rot': (4, 0, 0)}}
LOW = {'gun': {'rot': (28, 0, 18), 'loc': (0.03, 0.06, -0.12)}, 'chest': {'rot': (2, 0, 0)}}


def soldier_clips():
    def idle(t):
        return mix(LOW, breathe(t), {'hips': {'loc': (0, 0, -0.004 * S(TAU * t))}})

    def walk(t):
        a = TAU * t
        return mix(AIM, legs_cycle(t, 26, 38, 0.022), {'gun': {'loc': (0, 0, 0.008 * S(2 * a))}})

    def run(t):
        a = TAU * t
        return mix(LOW, legs_cycle(t, 40, 75, 0.05),
                   {'spine': {'rot': (10, 0, 0)}, 'gun': {'loc': (0, 0, 0.02 * S(2 * a)), 'rot': (0, 0, 6 * S(a))}})

    def aim(t):
        return mix(AIM, breathe(t, 0.5))

    def fire(t):
        k = math.exp(-9 * t) * (1 - math.exp(-60 * t))   # snap back then settle
        return mix(AIM, {'gun': {'loc': (0, 0.05 * k, 0.01 * k), 'rot': (-7 * k, 0, 0)}, 'chest': {'rot': (-3 * k, 0, 0)}})

    def reload(t):
        e = S(math.pi * min(1, t * 1.15)) ** 2
        return mix(LOW, {'gun': {'rot': (12 * e, -35 * e, -20 * e), 'loc': (0.06 * e, 0.06 * e, -0.05 * e)},
                         'head': {'rot': (18 * e, 0, -8 * e)}, 'chest': {'rot': (6 * e, 0, 0)}})

    def hit(t):
        k = S(math.pi * t)
        return mix(AIM, {'chest': {'rot': (-12 * k, 0, 6 * k)}, 'head': {'rot': (-10 * k, 0, 0)},
                         'hips': {'loc': (0, 0.04 * k, 0)}})

    def die(t):
        e = min(1, t * 1.6)
        f = e * e
        land = min(1, max(0, (t - 0.45) / 0.25))
        return {'gun': {'rot': (70 * f, 0, 40 * f), 'loc': (0.15 * f, 0.2 * f, -0.3 * f)},
                'hips': {'rot': (-80 * f, 0, 10 * f), 'loc': (0, 0.55 * f, -0.82 * f + 0.06 * land)},
                'spine': {'rot': (-10 * f, 0, 0)}, 'head': {'rot': (-25 * f, 0, 15 * f)},
                'thigh.L': {'rot': (-60 * f, 0, 0)}, 'shin.L': {'rot': (70 * f, 0, 0)},
                'thigh.R': {'rot': (-30 * f, 0, 0)}, 'shin.R': {'rot': (20 * f, 0, 0)}}

    return [('idle', 60, True, idle), ('walk', 30, True, walk), ('run', 20, True, run), ('aim', 60, True, aim),
            ('fire', 8, False, fire), ('reload', 45, False, reload), ('hit', 10, False, hit), ('die', 36, False, die)]


# ── the dead ──────────────────────────────────────────────────────────────────

def zombie_clips(heavy=1.0):
    """heavy > 1 slows and deepens everything (Brutes)."""
    def arms(t, reach=1.0):
        a = TAU * t
        return {'upper_arm.L': {'rot': (-105 * reach + 6 * S(a), 40, -8)}, 'upper_arm.R': {'rot': (-90 * reach + 6 * S(a + 2), -42, 8)},
                'forearm.L': {'rot': (-20 + 8 * S(a + 1), 0, 0)}, 'forearm.R': {'rot': (-35 + 8 * S(a + 3), 0, 0)},
                'hand.L': {'rot': (25, 0, 0)}, 'hand.R': {'rot': (30, 0, 0)}}

    lean = {'spine': {'rot': (14, 0, 4)}, 'chest': {'rot': (10, 0, -6)}, 'neck': {'rot': (-10, 0, 0)}, 'head': {'rot': (-12, 8, 10)}}

    def idle(t):
        a = TAU * t
        return mix(lean, arms(t, 0.4), {'hips': {'rot': (0, 4 * S(a), 0)}, 'head': {'rot': (6 * S(2 * a), 0, 10 * S(a))}},
                   {'thigh.L': {'rot': (-4, 0, 0)}, 'shin.L': {'rot': (10, 0, 0)}})

    def walk(t):
        a = TAU * t
        legs = legs_cycle(t, 20 * heavy, 30, 0.03 * heavy, 0.6)
        legs['thigh.R']['rot'] = (legs['thigh.R']['rot'][0] * 0.6, 0, 0)          # dragging right leg
        return mix(lean, arms(t, 0.8), legs, {'hips': {'rot': (0, 7 * S(a), 0)}, 'head': {'rot': (0, 0, 9 * S(a))}})

    def run(t):
        a = TAU * t
        return mix(lean, arms(t, 1.1), legs_cycle(t, 42, 70, 0.06, 1.0), {'spine': {'rot': (14, 0, 0)}, 'hips': {'rot': (0, 9 * S(a), 0)}})

    def attack(t):
        w = S(math.pi * min(1, t * 1.3))
        e = math.sin(math.pi * t)
        return mix(lean, arms(0, 0.6), {'upper_arm.R': {'rot': (-60 * w, 0, 30 * w)}, 'forearm.R': {'rot': (-30 * w, 0, 0)},
                                        'upper_arm.L': {'rot': (-45 * w, 0, -20 * w)},
                                        'chest': {'rot': (18 * e, 0, -25 * e)}, 'spine': {'rot': (10 * e, 0, 0)},
                                        'hips': {'loc': (0, -0.12 * e * heavy, 0)}})

    def hit(t):
        k = S(math.pi * t)
        return mix(lean, arms(0, 0.5), {'chest': {'rot': (-18 * k, 0, 8 * k)}, 'head': {'rot': (-20 * k, 0, 0)}})

    def die(t):
        e = min(1, t * 1.4); f = e * e
        return mix(arms(0, 0.3), {'hips': {'rot': (70 * f, 0, -15 * f), 'loc': (0, -0.45 * f, -0.85 * f * heavy)},
                                  'spine': {'rot': (15 * f, 0, 0)}, 'head': {'rot': (20 * f, 0, 25 * f)},
                                  'thigh.L': {'rot': (-50 * f, 0, 0)}, 'shin.L': {'rot': (80 * f, 0, 0)},
                                  'thigh.R': {'rot': (-75 * f, 0, 0)}, 'shin.R': {'rot': (95 * f, 0, 0)}})

    sl = lambda n: int(n * heavy)
    return [('idle', sl(80), True, idle), ('walk', sl(48), True, walk), ('run', sl(22), True, run),
            ('attack', sl(28), False, attack), ('hit', 12, False, hit), ('die', sl(40), False, die)]


def ghoul_clips():
    """Ghouls: low crouch, twitchy, sprint bent double, leaping claw attack. Same clip names as Walkers."""
    crouch = {'hips': {'loc': (0, 0.05, -0.22)}, 'spine': {'rot': (28, 0, 0)}, 'chest': {'rot': (14, 0, 0)},
              'neck': {'rot': (-28, 0, 0)}, 'head': {'rot': (-22, 0, 0)},
              'thigh.L': {'rot': (-48, 0, 6)}, 'thigh.R': {'rot': (-44, 0, -6)},
              'shin.L': {'rot': (78, 0, 0)}, 'shin.R': {'rot': (74, 0, 0)},
              'foot.L': {'rot': (-28, 0, 0)}, 'foot.R': {'rot': (-28, 0, 0)}}

    def arms(t, fwd=1.0, spread=1.0):
        a = TAU * t
        return {'upper_arm.L': {'rot': (-70 * fwd + 5 * S(a), 34 * spread, -10)}, 'upper_arm.R': {'rot': (-70 * fwd + 5 * S(a + 1), -34 * spread, 10)},
                'forearm.L': {'rot': (-35, 0, 0)}, 'forearm.R': {'rot': (-40, 0, 0)},
                'hand.L': {'rot': (35, 0, 0)}, 'hand.R': {'rot': (35, 0, 0)}}

    def idle(t):
        a = TAU * t
        tw = max(0.0, S(a * 3)) ** 12        # sudden head twitches
        return mix(crouch, arms(t, 0.8), {'head': {'rot': (6 * tw, 0, 25 * tw * S(a * 7))}, 'chest': {'rot': (2 * S(a), 0, 0)}})

    def walk(t):
        a = TAU * t
        return mix(crouch, arms(t, 0.9), legs_cycle(t, 22, 30, 0.03, 0.6), {'chest': {'rot': (0, 0, 8 * S(a))}, 'head': {'rot': (0, 0, -6 * S(a))}})

    def run(t):
        a = TAU * t
        sw = S(a)
        return mix(crouch, legs_cycle(t, 46, 70, 0.07, 1.0), {'spine': {'rot': (16, 0, 0)},
                    'upper_arm.L': {'rot': (40 * sw, 40, 0)}, 'upper_arm.R': {'rot': (-40 * sw, -40, 0)},
                    'forearm.L': {'rot': (-50, 0, 0)}, 'forearm.R': {'rot': (-50, 0, 0)}})

    def attack(t):
        k = S(math.pi * min(1, t * 1.25))
        return mix(crouch, arms(0, 1.0 + 0.5 * k, 1.0 - 0.4 * k), {'hips': {'loc': (0, -0.35 * k, 0.18 * k)},
                    'thigh.L': {'rot': (35 * k, 0, 0)}, 'thigh.R': {'rot': (40 * k, 0, 0)},
                    'shin.L': {'rot': (-50 * k, 0, 0)}, 'shin.R': {'rot': (-45 * k, 0, 0)},
                    'spine': {'rot': (-10 * k, 0, 0)}, 'head': {'rot': (-15 * k, 0, 0)}})

    def hit(t):
        k = S(math.pi * t)
        return mix(crouch, arms(0, 0.6), {'chest': {'rot': (-20 * k, 0, 10 * k)}, 'head': {'rot': (-25 * k, 0, 0)}})

    def die(t):
        f = min(1, t * 1.5) ** 2
        return mix(crouch, arms(0, 0.4), {'hips': {'rot': (60 * f, 0, 20 * f), 'loc': (0, -0.3 * f, -0.55 * f)},
                                          'head': {'rot': (30 * f, 0, 30 * f)}})

    return [('idle', 70, True, idle), ('walk', 36, True, walk), ('run', 16, True, run),
            ('attack', 22, False, attack), ('hit', 10, False, hit), ('die', 30, False, die)]


def bake_clips(rig, clips, armed):
    """Pose each clip, let IK settle, record the result as plain local keys (one action per clip)."""
    from .rig import arm_ik
    arm_ik(rig, armed)
    scene = bpy.context.scene
    recorded = []
    for name, frames, loop, fn in clips:
        rows = []
        for f in range(frames + 1):
            t = f / frames
            apply_pose(rig, fn(0.0 if (loop and f == frames) else t))
            bpy.context.view_layer.update()
            row = {}
            for pb in rig.pose.bones:
                m = rig.convert_space(pose_bone=pb, matrix=pb.matrix, from_space='POSE', to_space='LOCAL')
                row[pb.name] = m.decompose()
            rows.append(row)
        recorded.append((name, rows))
    arm_ik(rig, False)
    rig.animation_data_create()
    actions = []
    # Helper bones (IK targets, poles) never ship.
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode='EDIT')
    for eb in list(rig.data.edit_bones):
        if eb.name.startswith(('ik_', 'pole.')):
            rig.data.edit_bones.remove(eb)
    bpy.ops.object.mode_set(mode='OBJECT')
    MOVES = ('hips', 'gun', 'root')          # only these carry location keys; the rest rotate
    for name, rows in recorded:
        act = bpy.data.actions.new(name)
        rig.animation_data.action = act
        n = len(rows) - 1
        step = 1 if n <= 12 else (2 if n <= 40 else 3)
        frames = sorted(set(list(range(0, n + 1, step)) + [n]))
        for f in frames:
            row = rows[f]
            for bn, (loc, rot, _sc) in row.items():
                pb = rig.pose.bones.get(bn)
                if pb is None:
                    continue
                pb.rotation_mode = 'QUATERNION'
                pb.location = loc; pb.rotation_quaternion = rot
                if bn in MOVES:
                    pb.keyframe_insert('location', frame=f + 1)
                pb.keyframe_insert('rotation_quaternion', frame=f + 1)
        act.use_fake_user = True
        actions.append(act)
    rig.animation_data.action = None
    apply_pose(rig, {})
    return actions
