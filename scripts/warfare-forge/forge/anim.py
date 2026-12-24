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

    return [('fire', 8, False, fire), ('reload', 45, False, reload), ('hit', 10, False, hit)] + stance_clips()


def stance_clips():
    """Crouched, prone and dying: real motion (forge/mocap.py) under our own rifle handling. These poses
    are functions of the rig, not dicts; `ground` is the height the body's lowest point rests at (a
    little up when lying, for the vest and pouches under it), `ik` whether both hands are on the gun."""
    from . import mocap

    def pose(clip, gun, ground=0.0, ik=True, lift=None):
        def at(t):
            def put(rig):
                gun(rig, mocap.body(rig, clip, t, lift), t)
            put.ground, put.ik = ground, ik
            return put
        return at

    def reloading(t):
        e = S(math.pi * min(1, t * 1.15)) ** 2
        return {'shift': (0.05 * e, 0.05 * e, -0.03 * e), 'turn': mocap._turn(-12 * e, -32 * e, 18 * e)}

    # the actor sneaks with the face to the ground; a rifleman keeps the eyes over the sights
    ALERT = {'spine': 10, 'chest': 22, 'shoulder.L': 22, 'shoulder.R': 22, 'neck': 26, 'head': 42}
    CRANE = {'neck': 14, 'head': 26}
    crouched = lambda rig, p, t: mocap.hold(rig, p)
    crouch_reload = lambda rig, p, t: mocap.hold(rig, p, **reloading(t))
    PRONE = {'low': 0.24, 'elbows': (0.22, 0.5)}
    lying = lambda rig, p, t: mocap.hold(rig, p, **PRONE)
    prone_reload = lambda rig, p, t: mocap.hold(rig, p, **PRONE, **reloading(t))
    crawling = lambda rig, p, t: mocap.carry(rig, p, low=0.13, turn=mocap._turn(roll=55, yaw=8))
    fall_back = lambda rig, p, t: mocap.drop(rig, p, t, 0.42, 0.66, (-0.18, 0.05), 'back', -50)
    fall_front = lambda rig, p, t: mocap.drop(rig, p, t, 0.30, 0.55, (-0.2, -0.1), 'front', 35)

    # thrown and swung (sim/arms.ts): the gun waits in the left hand while the right one throws; a swing holds the blade
    throwing = lambda rig, p, t: mocap.carry(rig, p, turn=mocap._turn(pitch=35, yaw=-25), side='L')
    swinging = lambda rig, p, t: mocap.wield(rig, p, 'swing', t)

    def butt(t):                                # both hands swing the stock round and forward, then back to the shoulder
        e = S(math.pi * min(1, t * 1.05)) ** 2
        return mix(AIM, {'gun': {'rot': (-20 * e, 0, 78 * e), 'loc': (0.02 * e, -0.22 * e, 0.06 * e)},
                         'chest': {'rot': (8 * e, 0, 22 * e)}, 'spine': {'rot': (4 * e, 0, 8 * e)}})

    # on their feet: the actor's own rifle stand, walk and run, the barrel kept level by `hold`
    return [('idle', mocap.frames('stand'), True, pose('stand', crouched)), ('aim', mocap.frames('stand'), True, pose('stand', crouched)),
            ('walk', mocap.frames('walk'), True, pose('walk', crouched)), ('run', mocap.frames('run'), True, pose('run', crouched)),
            ('butt', 15, False, butt), ('throw', mocap.frames('throw'), False, pose('throw', throwing, ik=False)),
            ('swing', mocap.frames('swing'), False, pose('swing', swinging, ik=False)),
            ('crouch', mocap.frames('crouch'), True, pose('crouch', crouched, lift=ALERT)),
            ('crouch_walk', mocap.frames('crouch_walk'), True, pose('crouch_walk', crouched, lift=ALERT)),
            ('crouch_reload', 45, False, pose('crouch', crouch_reload, lift=ALERT)),
            ('prone', mocap.frames('prone'), True, pose('prone', lying, 0.03)),
            ('crawl', mocap.frames('crawl'), True, pose('crawl', crawling, 0.03, ik=False, lift=CRANE)),
            ('prone_reload', 45, False, pose('prone', prone_reload, 0.03)),
            # the actor's falls, played faster: nobody shot takes three seconds to go down
            ('die', round(mocap.frames('die_back') / 1.25), False, pose('die_back', fall_back, 0.02, ik=False)),
            ('die_front', round(mocap.frames('die_front') / 1.7), False, pose('die_front', fall_front, 0.02, ik=False))]


def undead_falls(heavy=1.0):
    """How the dead go down for good: the soldiers' two falls (real motion), empty-handed. `die` lands on
    the back, `die_front` on the face, `die_blown` knocked off their feet by something big, `die_spin` turned
    round by it, `die_drop` straight down as if switched off; heavy > 1 is slower. The body always ends lying on the ground,
    however wide it is."""
    from . import mocap

    def fall(clip):
        def at(t):
            def put(rig):
                mocap.body(rig, clip, t)
            put.ground, put.ik = 0.0, False
            return put
        return at
    return [('die', round(mocap.frames('die_back') / 1.35 * heavy), False, fall('die_back')),
            ('die_front', round(mocap.frames('die_front') / 1.9 * heavy), False, fall('die_front')),
            ('die_blown', round(mocap.frames('die_blown') * 1.15 * heavy), False, fall('die_blown')),
            ('die_spin', round(mocap.frames('die_spin') / 1.6 * heavy), False, fall('die_spin')),
            ('die_drop', round(mocap.frames('die_drop') / 1.25 * heavy), False, fall('die_drop'))]


# Which recorded walks each of the dead has (`walk`, `walk2`, `walk3`: a crowd that does not march in time).
WALKS = {'walker': ('dead_walk', 'dead_walk2', 'dead_walk3'), 'ghoul': ('dead_walk3', 'dead_walk2'), 'soldier_zombie': ('dead_walk2',),
         'runner': ('dead_walk',), 'bloated': ('boss_walk',), 'brute': ('boss_walk',), 'zombie_king': ('boss_walk',), 'foreman': ('boss_walk',)}


def undead_moves(name):
    """How the dead stand, walk and run: real motion (forge/mocap.py) for every body in WALKS."""
    from . import mocap

    def move(clip):
        def at(t):
            def put(rig):
                mocap.body(rig, clip, t)
            put.ground, put.ik = 0.0, False
            return put
        return at
    out = [('walk' if i == 0 else f'walk{i + 1}', mocap.frames(c), True, move(c)) for i, c in enumerate(WALKS[name])]
    if name != 'bloated':
        out.append(('run', mocap.frames('dead_run'), True, move('dead_run')))
    if name not in ('zombie_king', 'foreman', 'bloated'):
        out.append(('idle', mocap.frames('dead_idle'), True, move('dead_idle')))
    return out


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

    sl = lambda n: int(n * heavy)
    return [('idle', sl(80), True, idle), ('walk', sl(48), True, walk), ('run', sl(22), True, run),
            ('attack', sl(28), False, attack), ('hit', 12, False, hit)] + undead_falls(heavy)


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

    return [('idle', 70, True, idle), ('walk', 36, True, walk), ('run', 16, True, run),
            ('attack', 22, False, attack), ('hit', 10, False, hit)] + undead_falls()


def runner_clips():
    """Runners: fresh-turned and fast. Walker idle and hits, but a flat-out sprint bent forward with arms
    pumping and clawing, and a lunging two-handed grab."""
    base = dict((c[0], c) for c in zombie_clips(0.8))
    lean = {'spine': {'rot': (22, 0, 0)}, 'chest': {'rot': (10, 0, 0)}, 'neck': {'rot': (-22, 0, 0)}, 'head': {'rot': (-14, 0, 0)}}
    lunge = {'hips': {'rot': (14, 0, 0), 'loc': (0, -0.06, -0.06)}, 'spine': {'rot': (16, 0, 0)}, 'chest': {'rot': (8, 0, 0)},
             'neck': {'rot': (-30, 0, 0)}, 'head': {'rot': (-20, 0, 0)}}

    def run(t):
        a = TAU * t
        sw = S(a)
        # a falling-forward lunge: the whole body pitched over the feet, long low strides (no high knees)
        return mix(lunge, legs_cycle(t, 50, 62, 0.06, 0.75), {'thigh.L': {'rot': (-12, 0, 0)}, 'thigh.R': {'rot': (-12, 0, 0)},
                   'hips': {'rot': (0, 10 * sw, 0)},
                   'upper_arm.L': {'rot': (-40 + 55 * sw, 30, 0)}, 'upper_arm.R': {'rot': (-40 - 55 * sw, -30, 0)},
                   'forearm.L': {'rot': (-60, 0, 0)}, 'forearm.R': {'rot': (-60, 0, 0)},
                   'hand.L': {'rot': (30, 0, 0)}, 'hand.R': {'rot': (30, 0, 0)}, 'head': {'rot': (0, 0, -5 * sw)}})

    def attack(t):
        k = S(math.pi * min(1, t * 1.3))
        return mix(lean, {'upper_arm.L': {'rot': (-80 - 40 * k, 30 - 15 * k, 0)}, 'upper_arm.R': {'rot': (-80 - 40 * k, -30 + 15 * k, 0)},
                          'forearm.L': {'rot': (-30 + 20 * k, 0, 0)}, 'forearm.R': {'rot': (-30 + 20 * k, 0, 0)},
                          'hips': {'loc': (0, -0.25 * k, -0.04 * k)}, 'spine': {'rot': (12 * k, 0, 0)},
                          'thigh.L': {'rot': (-35 * k, 0, 0)}, 'shin.L': {'rot': (30 * k, 0, 0)},
                          'thigh.R': {'rot': (20 * k, 0, 0)}, 'shin.R': {'rot': (25 * k, 0, 0)}, 'head': {'rot': (-10 * k, 0, 0)}})

    return [base['idle'], base['walk'], ('run', 14, True, run), ('attack', 18, False, attack), base['hit'], base['die'], base['die_front']]


def bloated_clips():
    """Bloated: a slow, rolling waddle, arms held out from the swollen gut, and a forward heave (the
    attack the game turns into the burst)."""
    base = dict((c[0], c) for c in zombie_clips(1.5))
    stance = {'upper_arm.L': {'rot': (-30, 30, -6)}, 'upper_arm.R': {'rot': (-25, -32, 6)},
              'forearm.L': {'rot': (-30, 0, 0)}, 'forearm.R': {'rot': (-40, 0, 0)},
              'spine': {'rot': (-6, 0, 0)}, 'chest': {'rot': (6, 0, 0)}, 'neck': {'rot': (-6, 0, 0)}, 'head': {'rot': (-4, 0, 8)},
              'thigh.L': {'rot': (0, 0, 6)}, 'thigh.R': {'rot': (0, 0, -6)}}

    def idle(t):
        a = TAU * t
        return mix(stance, breathe(t, 3.0), {'hips': {'rot': (0, 3 * S(a), 0)}, 'head': {'rot': (4 * S(2 * a), 0, 6 * S(a))}})

    def walk(t):
        a = TAU * t
        return mix(stance, legs_cycle(t, 16, 22, 0.02, 0.5), {'hips': {'rot': (0, 4 * S(a), 9 * S(a + math.pi / 2))},
                   'chest': {'rot': (0, 0, -8 * S(a + math.pi / 2))}, 'head': {'rot': (0, 0, 6 * S(a))}})

    def run(t):
        a = TAU * t
        return mix(stance, legs_cycle(t, 24, 36, 0.04, 0.7), {'spine': {'rot': (8, 0, 0)}, 'hips': {'rot': (0, 6 * S(a), 10 * S(a + math.pi / 2))}})

    def attack(t):
        w = S(math.pi * min(1, t * 1.2))
        return mix(stance, {'spine': {'rot': (-14 * w + 30 * max(0, w - 0.6), 0, 0)}, 'chest': {'rot': (-10 * w, 0, 0)},
                            'upper_arm.L': {'rot': (-60 * w, 30 * w, 0)}, 'upper_arm.R': {'rot': (-60 * w, -30 * w, 0)},
                            'head': {'rot': (-20 * w, 0, 0)}, 'hips': {'loc': (0, -0.08 * w, -0.05 * w)}})

    return [('idle', 100, True, idle), ('walk', 64, True, walk), ('run', 40, True, run),
            ('attack', 40, False, attack), base['hit'], base['die'], base['die_front']]


def crawler_clips():
    """Crawlers: back broken, face-down, head craned up at you, dragging the dead legs behind on
    alternating arm pulls. Same clip names as Walkers ('run' is a frantic scrabble)."""
    prone = {'hips': {'rot': (80, 0, 0), 'loc': (0, -0.15, -0.79)}, 'spine': {'rot': (2, 0, 0)}, 'chest': {'rot': (-8, 0, 0)},
             'neck': {'rot': (-48, 0, 0)}, 'head': {'rot': (-30, 0, 0)},
             'thigh.L': {'rot': (12, 0, 7)}, 'thigh.R': {'rot': (10, 0, -3)},
             'shin.L': {'rot': (-4, 0, 0)}, 'shin.R': {'rot': (8, 0, 0)}, 'foot.L': {'rot': (55, 0, 0)}, 'foot.R': {'rot': (40, 0, 20)}}

    def arm(side, ph, reach=1.0):
        # ph 0..1: 0 = reaching ahead, 0.5 = pulled under the chest
        c = math.cos(TAU * ph)
        sx = 1 if side == 'L' else -1
        return {'upper_arm.' + side: {'rot': (-150 * reach + 50 * (1 - c) / 2 * reach, 25 * sx, 0)},
                'forearm.' + side: {'rot': (-10 - 50 * (1 - c) / 2, 0, 0)},
                'hand.' + side: {'rot': (40 - 30 * c, 0, 0)}}

    def crawl(t, reach=1.0, pull=0.06):
        a = TAU * t
        return mix(prone, arm('L', t, reach), arm('R', t + 0.5, reach),
                   {'hips': {'loc': (0, pull * S(a * 2), 0), 'rot': (0, 4 * S(a), 0)},
                    'chest': {'rot': (0, 8 * S(a), 0)}, 'head': {'rot': (0, 0, 8 * S(a))}})

    def idle(t):
        a = TAU * t
        tw = max(0.0, S(a * 2)) ** 10
        return mix(prone, arm('L', 0.1, 0.9), arm('R', 0.55, 0.9), {'head': {'rot': (-6 * tw, 0, 18 * tw * S(a * 5))},
                                                                  'chest': {'rot': (-3 * S(a), 0, 0)}})

    def attack(t):
        k = S(math.pi * min(1, t * 1.3))
        return mix(prone, arm('L', 0.0, 1.0 + 0.1 * k), arm('R', 0.0, 1.0 + 0.1 * k),
                   {'chest': {'rot': (-18 * k, 0, 0)}, 'neck': {'rot': (-10 * k, 0, 0)}, 'hips': {'loc': (0, -0.15 * k, 0.05 * k)}})

    def hit(t):
        k = S(math.pi * t)
        return mix(crawl(0), {'chest': {'rot': (-12 * k, 0, 10 * k)}, 'head': {'rot': (-15 * k, 0, 0)}})

    def die(t):
        f = min(1, t * 1.6) ** 2
        return mix(prone, arm('L', 0.25, 0.8), arm('R', 0.6, 0.8), {'neck': {'rot': (45 * f, 0, 0)}, 'head': {'rot': (40 * f, 0, 30 * f)},
                                                                  'hips': {'loc': (0, 0, -0.06 * f)}})

    return [('idle', 70, True, idle), ('walk', 56, True, lambda t: crawl(t)), ('run', 28, True, lambda t: crawl(t, 1.1, 0.1)),
            ('attack', 24, False, attack), ('hit', 12, False, hit), ('die', 30, False, die)]


def npc_clips():
    """Haven NPCs (unarmed, never fight): idle (weight shifts, breathing, a look round), talk (the
    right hand makes the point, the head nods), wave (hailing you over) and walk."""
    def idle(t):
        a = TAU * t
        return mix(RELAXED, breathe(2 * t, 1.5), {'hips': {'rot': (0, 2 * S(a), 0), 'loc': (0.012 * S(a), 0, 0)},
                                                  'head': {'rot': (2 * S(2 * a), 0, 12 * S(a))}, 'chest': {'rot': (0, 0, -3 * S(a))}})

    def talk(t):
        a = TAU * t
        g = 0.5 + 0.5 * S(2 * a)
        return mix(RELAXED, breathe(2 * t, 1.0), {'upper_arm.R': {'rot': (-30 - 14 * g, 18, 0)}, 'forearm.R': {'rot': (-55 - 20 * g, 0, -10)},
                                                  'hand.R': {'rot': (-10 * g, 0, 15)},
                                                  'upper_arm.L': {'rot': (-8 * max(0, S(a + 2)), 0, 0)},
                                                  'head': {'rot': (6 * max(0, S(3 * a)), 0, 6 * S(a))}, 'chest': {'rot': (0, 0, -5 * g)}})

    def wave(t):
        a = TAU * t
        return mix(RELAXED, {'upper_arm.R': {'rot': (-30, 120, 0)}, 'forearm.R': {'rot': (-20, 0, 22 * S(2 * a))},
                             'hand.R': {'rot': (0, 0, 15 * S(2 * a))}, 'head': {'rot': (-5, 0, 0)}, 'chest': {'rot': (0, 0, -5)}})

    def walk(t):
        a = TAU * t
        sw = S(a + math.pi / 2)
        return mix(legs_cycle(t, 26, 38, 0.025, 0.9), {'upper_arm.L': {'rot': (22 * sw, 42, 0)}, 'upper_arm.R': {'rot': (-22 * sw, -42, 0)},
                   'forearm.L': {'rot': (-16, 0, 0)}, 'forearm.R': {'rot': (-16, 0, 0)}, 'chest': {'rot': (0, 0, 4 * sw)}})

    return [('idle', 120, True, idle), ('talk', 72, True, talk), ('wave', 40, True, wave), ('walk', 34, True, walk)]


def bake_clips(rig, clips, armed):
    """Pose each clip, let IK settle, record the result as plain local keys (one action per clip)."""
    from .rig import arm_ik
    from . import mocap
    arm_ik(rig, armed)
    scene = bpy.context.scene
    scene.render.fps = FPS                     # Blender's default is 24: clips shipped a quarter too slow
    recorded = []
    for name, frames, loop, fn in clips:
        rows, lows, ground = [], [], None
        for f in range(frames + 1):
            t = f / frames
            pose = fn(0.0 if (loop and f == frames) else t)
            if callable(pose):                 # real motion (forge/mocap.py)
                apply_pose(rig, {})
                pose(rig)
                for pb in rig.pose.bones:
                    for c in pb.constraints:
                        c.mute = not pose.ik
                ground = pose.ground
            else:
                apply_pose(rig, pose)
                for pb in rig.pose.bones:
                    for c in pb.constraints:
                        c.mute = False
            bpy.context.view_layer.update()
            if ground is not None:
                lows.append(mocap.lowest(rig))
            row = {}
            for pb in rig.pose.bones:
                m = rig.convert_space(pose_bone=pb, matrix=pb.matrix, from_space='POSE', to_space='LOCAL')
                row[pb.name] = m.decompose()
            rows.append(row)
        if ground is not None:
            mocap.settle(rig, rows, lows, ground, loop)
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
