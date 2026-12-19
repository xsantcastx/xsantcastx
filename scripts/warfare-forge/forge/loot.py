"""Loot: pickups and drops for the inventory, built like env props (forge/env.py contract: each piece
`p_<name>(ctx, prm)` returns named parts, the spec picks materials, env.build bakes one texture set).

How the pieces are drawn so they read from the game's isometric camera (the D2R / PoE / Hunt habit):
- Real proportions, shown bigger: specs carry "scale" (about 1.6, 2.2 for the tiny ones) so a pickup
  is still a readable blob from 15 m. Modelled here at real size, in metres.
- The camera sees tops: what tells the item apart (the medkit's cross, the calibre colour band, the
  banknotes, the glowing lenses) is on the top face or faces up.
- One loud colour per family: medical red and white, ammo olive with a calibre band, valuables brass and
  money green, tech black with an emissive lens, the bounty a blood-stained sack.
- A distinct outline each (can, case, roll, vial, pile, twin tubes, sack, duffel), lying flat and at rest
  on z = 0, origin at the centre of the footprint. Low-poly: <= 1.5k tris, small bake.

Specs live in specs/loot/<id>.json with "inv": {"w", "h", "slot", "stack"}; the inventory thread owns
those numbers (src/app/warfare/sim/items.ts)."""
import math
from .shapes import box, cyl, sphere, torus
from .env import jitter


def _rounds(ctx, kind, n, at, brass, tip, spread=0.035):
    """Loose cartridges (or shotgun shells) lying beside a can: bright brass reads from far."""
    out = []
    x0, y0 = at
    for i in range(n):
        a = ctx.rand.uniform(-35, 35) + (90 if i % 2 else 0)
        x, y = x0 + i * spread * 0.8, y0 + ctx.rand.uniform(-0.015, 0.015)
        if kind == 'shell':
            r, L = 0.0105, 0.07
            out.append(cyl((x, y, r), r, L * 0.75, tip, rot=(90, 0, a), segs=8, bevel=0))
            dx, dy = math.sin(math.radians(a)), -math.cos(math.radians(a))
            out.append(cyl((x - dx * L * 0.47, y - dy * L * 0.47, r), r * 1.05, L * 0.22, brass, rot=(90, 0, a), segs=8, bevel=0))
        else:
            r, L = {'pistol': (0.0048, 0.029), 'rifle': (0.0048, 0.057), 'heavy': (0.006, 0.071)}[kind]
            out.append(cyl((x, y, r), r, L * 0.62, brass, rot=(90, 0, a), segs=6, bevel=0))
            dx, dy = math.sin(math.radians(a)), -math.cos(math.radians(a))
            out.append(cyl((x + dx * L * 0.47, y + dy * L * 0.47, r), r, L * 0.32, tip, rot=(90, 0, a), segs=6, r2=r * 0.25, bevel=0))
    return out


def p_loot_ammo(ctx, p):
    """Steel ammo can with a carry handle and a calibre colour band on the lid, a few rounds spilled
    beside it. params: calibre pistol|rifle|shell|heavy. Parts: can, lid, handle, band, rounds."""
    cal = p.get('calibre', 'rifle')
    w, d, h = {'pistol': (0.2, 0.09, 0.13), 'rifle': (0.27, 0.11, 0.17), 'shell': (0.25, 0.13, 0.16),
               'heavy': (0.3, 0.15, 0.19)}[cal]
    m, steel, band = ctx.mat('main'), ctx.mat('metal', 'main'), ctx.mat('band', 'main')
    parts = {'can': [box((0, 0, h * 0.44), (w, d, h * 0.88), m, bevel=0.008, segs=1)],
             'lid': [box((0, 0, h * 0.93), (w + 0.012, d + 0.012, h * 0.12), m, bevel=0.006, segs=1),
                     box((w / 2 + 0.006, 0, h * 0.78), (0.016, 0.04, 0.05), steel, bevel=0.003, segs=1)],   # latch
             'handle': [box((0, 0, h + 0.012), (w * 0.42, 0.016, 0.01), steel, bevel=0.002, segs=1),
                        box((-w * 0.21, 0, h + 0.006), (0.01, 0.016, 0.014), steel, bevel=0, segs=1),
                        box((w * 0.21, 0, h + 0.006), (0.01, 0.016, 0.014), steel, bevel=0, segs=1)],
             # the calibre band: across the lid top (seen from above) and down the front
             'band': [box((-w * 0.3, 0, h + 0.0005), (0.045, d + 0.014, 0.003), band, bevel=0, segs=1),
                      box((0, -d / 2 - 0.002, h * 0.45), (w * 0.7, 0.003, 0.04), band, bevel=0, segs=1)]}
    parts['rounds'] = _rounds(ctx, cal, 4 if cal != 'shell' else 3, (-w * 0.25, -d / 2 - 0.05),
                              ctx.mat('brass', 'metal'), ctx.mat('tip', 'band'), spread=0.04)
    return parts


def p_loot_medkit(ctx, p):
    """Soft red trauma case with a big white cross on top, grab handle, zip seam. Parts: case, cross,
    zip, handle."""
    w, d, h = 0.2, 0.32, 0.085
    red, white, dark = ctx.mat('main'), ctx.mat('cross', 'main'), ctx.mat('dark', 'main')
    case = box((0, 0, h / 2), (w, d, h), red, bevel=0.028, segs=2)
    jitter(case, 0.004, 12, ctx.seed, keep_bottom=True)            # padded, not a brick
    return {'case': [case],
            'cross': [box((0, 0, h + 0.001), (0.13, 0.04, 0.006), white, bevel=0.002, segs=1),
                      box((0, 0, h + 0.001), (0.04, 0.13, 0.006), white, bevel=0.002, segs=1)],
            'zip': [box((0, 0, h * 0.62), (w + 0.004, d + 0.004, 0.008), dark, bevel=0, segs=1)],
            'handle': [box((0, d / 2 + 0.008, h * 0.75), (0.09, 0.014, 0.022), dark, bevel=0.004, segs=1)]}


def p_loot_bandage(ctx, p):
    """A white gauze roll lying on its side, its loose end trailing flat on the ground, a pinned clip.
    Parts: roll, tail, clip."""
    r, L = 0.038, 0.075
    cloth, clip = ctx.mat('main'), ctx.mat('metal', 'main')
    roll = cyl((0, 0, r), r, L, cloth, rot=(0, 90, 0), segs=14, bevel=0.004)
    tail = box((0.0, -r - 0.06, 0.002), (L * 0.95, 0.13, 0.003), cloth, bevel=0, rot=(0, 0, 8))
    return {'roll': [roll], 'tail': [tail],
            'clip': [box((0, -r - 0.11, 0.005), (0.03, 0.012, 0.004), clip, bevel=0, rot=(0, 0, 8))]}


def p_loot_antidote(ctx, p):
    """Glass vial of glowing green antidote lying on its side, rubber stopper and a crimped cap.
    Parts: glass, liquid, cap, label."""
    r, L = 0.016, 0.085
    return {'glass': [cyl((0, 0, r), r, L, ctx.mat('glass'), rot=(0, 90, 0), segs=12, bevel=0.002)],
            # the liquid shows through as the outer surface of the middle: a bake has no see-through glass
            'liquid': [cyl((-0.004, 0, r), r * 1.03, L * 0.62, ctx.mat('glow'), rot=(0, 90, 0), segs=12, bevel=0)],
            'cap': [cyl((L / 2 + 0.008, 0, r), r * 1.05, 0.018, ctx.mat('cap', 'glass'), rot=(0, 90, 0), segs=12, bevel=0.002)],
            'label': [cyl((-0.004, 0, r), r * 1.06, 0.022, ctx.mat('label', 'glass'), rot=(0, 90, 0), segs=12, bevel=0)]}


def p_loot_scrap(ctx, p):
    """A small heap of salvage: bent plates, a pipe, a gear, nuts and a spring. Parts: plates, pipe,
    gear, bits."""
    rust, steel = ctx.mat('main'), ctx.mat('metal', 'main')
    R = ctx.rand
    plates = []
    for i in range(4):
        a = R.uniform(0, 360)
        o = box((R.uniform(-0.05, 0.05), R.uniform(-0.05, 0.05), 0.02 + i * 0.012), (R.uniform(0.1, 0.16), R.uniform(0.06, 0.1), 0.008),
                rust if i % 2 == 0 else steel, bevel=0, rot=(R.uniform(-18, 18), R.uniform(-14, 14), a), segs=1)
        plates.append(jitter(o, 0.012, 9, R.randint(0, 99), keep_bottom=False))
    pipe = cyl((0.03, -0.06, 0.016), 0.016, 0.2, steel, rot=(90, 0, 60), segs=8, bevel=0, cap=False)
    gear = [torus((-0.07, 0.05, 0.01), 0.04, 0.011, rust, rot=(0, 0, 0), scale=(1, 1, 0.8), segs=12, ring=4)]
    gear += [box((-0.07 + 0.052 * math.cos(t), 0.05 + 0.052 * math.sin(t), 0.01), (0.016, 0.014, 0.016), rust, bevel=0,
                 rot=(0, 0, math.degrees(t)), segs=1) for t in [k * math.pi / 4 for k in range(8)]]
    bits = [cyl((R.uniform(-0.12, 0.12), R.uniform(-0.12, 0.12), 0.006), 0.012, 0.012, steel, segs=6, bevel=0) for _ in range(4)]
    bits.append(torus((0.09, 0.06, 0.012), 0.015, 0.004, steel, rot=(90, 0, 30), scale=(1, 1, 2.6), segs=8, ring=3))
    return {'plates': plates, 'pipe': [pipe], 'gear': gear, 'bits': bits}


def p_loot_cash_box(ctx, p):
    """Grey steel cash box, lid flung open, banknote bundles and a coin roll inside (the green reads
    from above). Parts: box, lid, notes, bands, handle."""
    w, d, h = 0.17, 0.27, 0.09
    m, inside, notes, band = ctx.mat('main'), ctx.mat('dark', 'main'), ctx.mat('notes'), ctx.mat('band', 'notes')
    t = 0.006
    walls = [box((0, 0, t / 2), (w, d, t), m, bevel=0, segs=1),
             box((-w / 2 + t / 2, 0, h / 2), (t, d, h), m, bevel=0.002, segs=1), box((w / 2 - t / 2, 0, h / 2), (t, d, h), m, bevel=0.002, segs=1),
             box((0, -d / 2 + t / 2, h / 2), (w, t, h), m, bevel=0.002, segs=1), box((0, d / 2 - t / 2, h / 2), (w, t, h), m, bevel=0.002, segs=1),
             box((0, 0, t + 0.001), (w - 2 * t, d - 2 * t, 0.002), inside, bevel=0, segs=1)]
    # lid hinged on the back (+Y) edge, swung open past upright
    lid = box((0, d / 2 + 0.012, h + 0.05), (w + 0.006, 0.012, 0.1 * 1.0), m, bevel=0.003, segs=1, rot=(-12, 0, 0))
    stacks, bands = [], []
    for i, (x, y) in enumerate(((-0.035, -0.06), (0.035, -0.05), (-0.03, 0.06), (0.04, 0.065))):
        hh = h * (0.95 if i % 2 else 0.8)
        stacks.append(box((x, y, t + hh / 2), (0.065, 0.11, hh), notes, bevel=0.002, segs=1, rot=(0, 0, ctx.rand.uniform(-6, 6))))
        bands.append(box((x, y, t + hh / 2), (0.067, 0.025, hh + 0.003), band, bevel=0, segs=1, rot=(0, 0, 0)))
    loose = box((0.02, -d / 2 - 0.05, 0.002), (0.065, 0.11, 0.004), notes, bevel=0, rot=(0, 0, 35), segs=1)
    return {'box': walls, 'lid': [lid], 'notes': stacks + [loose], 'bands': bands,
            'handle': [box((0, -d / 2 - 0.008, h * 0.6), (0.06, 0.012, 0.012), ctx.mat('metal', 'main'), bevel=0.003, segs=1)]}


def p_loot_safe(ctx, p):
    """Small floor safe: heavy box, combination dial, three-spoke handle, hinges, feet. A world prop
    you crack open. Parts: body, door, dial, handle, hinges, feet."""
    w, d, h = 0.46, 0.42, 0.5
    m, steel, brass = ctx.mat('main'), ctx.mat('metal', 'main'), ctx.mat('brass', 'metal')
    door_y = -d / 2 - 0.012
    return {'body': [box((0, 0, 0.03 + h / 2), (w, d, h), m, bevel=0.02, segs=2)],
            'door': [box((0, door_y + 0.006, 0.03 + h / 2), (w - 0.07, 0.014, h - 0.07), m, bevel=0.006, segs=1)],
            'dial': [cyl((-0.06, door_y - 0.006, 0.03 + h * 0.62), 0.045, 0.02, brass, rot=(90, 0, 0), segs=16, bevel=0.003),
                     cyl((-0.06, door_y - 0.006, 0.03 + h * 0.62), 0.056, 0.006, steel, rot=(90, 0, 0), segs=16, bevel=0)],
            'handle': [cyl((0.09, door_y - 0.01, 0.03 + h * 0.45), 0.015, 0.03, steel, rot=(90, 0, 0), segs=8, bevel=0)] +
                      [cyl((0.09 + 0.035 * math.cos(a), door_y - 0.022, 0.03 + h * 0.45 + 0.035 * math.sin(a)), 0.007, 0.07, steel,
                           rot=(0, 90 - math.degrees(a), 0), segs=6, bevel=0)
                       for a in (math.pi / 2, math.pi / 2 + 2.094, math.pi / 2 + 4.189)],
            'hinges': [cyl((w / 2 - 0.03, door_y, 0.03 + z), 0.012, 0.07, steel, segs=8, bevel=0) for z in (0.12, h - 0.12)],
            'feet': [box((sx * (w / 2 - 0.04), sy * (d / 2 - 0.04), 0.015), (0.06, 0.06, 0.03), steel, bevel=0.004, segs=1)
                     for sx in (-1, 1) for sy in (-1, 1)]}


def _strap(ctx, mat, at=(0, 0.04), R=0.085):
    """Head harness lying flat behind the optic: a big oval loop on the ground (strong outline)."""
    return [torus((at[0], at[1] + R * 0.9, 0.006), R, 0.006, mat, scale=(1.05, 0.85, 0.5), segs=16, ring=4),
            box((at[0], at[1] + R * 0.9, 0.004), (0.02, R * 1.7, 0.005), mat, bevel=0, segs=1)]


def p_loot_nvg(ctx, p):
    """Night-vision goggles: twin tubes on a bridge, green-glowing objectives, head harness. Parts:
    bridge, tubes, lenses, strap."""
    body, glow = ctx.mat('main'), ctx.mat('glow')
    r, L = 0.021, 0.075
    tubes, lenses = [], []
    for sx in (-1, 1):
        tubes.append(cyl((sx * 0.033, -0.01, r + 0.004), r, L, body, rot=(90, 0, 0), segs=12, bevel=0.003))
        tubes.append(cyl((sx * 0.033, -0.01 - L / 2 - 0.008, r + 0.004), r * 1.12, 0.018, body, rot=(90, 0, 0), segs=12, bevel=0.002))
        lenses.append(cyl((sx * 0.033, -0.01 - L / 2 - 0.018, r + 0.004), r * 0.85, 0.003, glow, rot=(90, 0, 0), segs=12, bevel=0))
    return {'bridge': [box((0, 0.015, 0.022), (0.05, 0.04, 0.034), body, bevel=0.006, segs=1)], 'tubes': tubes,
            'lenses': lenses, 'strap': _strap(ctx, ctx.mat('strap', 'main'))}


def p_loot_thermal(ctx, p):
    """Thermal goggles: one wide germanium objective in a boxy housing, amber-glowing lens, an eyecup
    pair behind, head harness. Parts: housing, lens, eyecups, strap."""
    body, glow = ctx.mat('main'), ctx.mat('glow')
    return {'housing': [box((0, 0, 0.03), (0.11, 0.07, 0.05), body, bevel=0.008, segs=1),
                        cyl((0, -0.05, 0.032), 0.03, 0.04, body, rot=(90, 0, 0), segs=14, bevel=0.003)],
            'lens': [cyl((0, -0.071, 0.032), 0.025, 0.003, glow, rot=(90, 0, 0), segs=14, bevel=0)],
            'eyecups': [cyl((sx * 0.03, 0.045, 0.03), 0.018, 0.025, ctx.mat('strap', 'main'), rot=(90, 0, 0), segs=10, bevel=0.003)
                        for sx in (-1, 1)],
            'strap': _strap(ctx, ctx.mat('strap', 'main'), at=(0, 0.06))}


def p_loot_bounty_sack(ctx, p):
    """The bounty: a lumpy burlap sack, round bulge (a head) at the bottom, neck twisted and tied with
    rope, blood soaked through. Parts: sack, neck, rope."""
    cloth, rope = ctx.mat('main'), ctx.mat('rope', 'main')
    sack = sphere((0, 0, 0.13), 0.16, cloth, scale=(1.0, 0.95, 0.85), segs=14, rings=9)
    jitter(sack, 0.018, 9, ctx.seed, keep_bottom=False)
    for v in sack.data.vertices:          # sit it on the ground: flatten what is below the floor
        if v.co.z < 0.0:
            v.co.z = 0.0
    neck = cyl((0.0, 0.04, 0.27), 0.05, 0.08, cloth, rot=(-25, 0, 0), segs=10, r2=0.025, bevel=0)
    tuft = cyl((0.0, 0.08, 0.33), 0.025, 0.06, cloth, rot=(-35, 0, 0), segs=8, r2=0.045, bevel=0)
    jitter(tuft, 0.008, 20, ctx.seed + 1, keep_bottom=False)
    return {'sack': [sack], 'neck': [neck, tuft],
            'rope': [torus((0.0, 0.055, 0.3), 0.03, 0.007, rope, rot=(-25, 0, 0), segs=12, ring=4),
                     cyl((0.06, 0.02, 0.012), 0.006, 0.22, rope, rot=(90, 0, 70), segs=5, bevel=0)]}


def p_loot_drop_bag(ctx, p):
    """A dead soldier's dropped loot: a dirty duffel slumped on the ground, end straps, a shoulder
    strap trailing, a strip of reflective tape on top so it reads as 'loot here'. Parts: bag, ends,
    straps, tape."""
    cloth, dark, tape = ctx.mat('main'), ctx.mat('strap', 'main'), ctx.mat('tape', 'strap')
    L, r = 0.62, 0.16
    bag = cyl((0, 0, r * 0.8), r, L, cloth, rot=(0, 90, 0), segs=12, bevel=0)
    for v in bag.data.vertices:            # slumped: flatter on top and bottom, wider sides
        v.co.z = r * 0.8 + (v.co.z - r * 0.8) * 0.72
        if v.co.z < 0:
            v.co.z = 0
    jitter(bag, 0.02, 5, ctx.seed, keep_bottom=False)
    ends = [sphere((sx * L / 2, 0, r * 0.8), r * 0.95, cloth, scale=(0.3, 1, 0.72), segs=10, rings=6) for sx in (-1, 1)]
    zc, hz = r * 0.8, r * 0.72                 # the slumped bag's centre height and half height
    straps = [box((sx * L * 0.28, 0, zc), (0.04, 2 * r + 0.02, 2 * hz + 0.02), dark, bevel=0, segs=1) for sx in (-1, 1)]
    straps.append(box((0.05, -r - 0.12, 0.004), (0.5, 0.035, 0.006), dark, bevel=0, rot=(0, 0, -12), segs=1))
    return {'bag': [bag], 'ends': ends, 'straps': straps,
            'tape': [box((0, 0, zc + hz + 0.012), (L * 0.6, 0.05, 0.02), tape, bevel=0, segs=1),
                     box((0, -r - 0.004, zc), (L * 0.6, 0.02, 0.05), tape, bevel=0, segs=1)]}


def p_loot_supply_crate(ctx, p):
    """Air-dropped supply crate: ribbed olive steel box, hazard-orange corner bumpers and band, a red
    strobe beacon on the lid and the spent parachute slumped over one end. Parts: crate, ribs,
    bumpers, band, beacon, chute, cords."""
    w, d, h = 1.1, 0.8, 0.7
    m, steel, orange, glow = ctx.mat('main'), ctx.mat('metal', 'main'), ctx.mat('band'), ctx.mat('glow')
    chute = ctx.mat('chute', 'band')
    parts = {'crate': [box((0, 0, h / 2 + 0.04), (w, d, h), m, bevel=0.02, segs=1)],
             'ribs': [box((x, 0, h / 2 + 0.04), (0.04, d + 0.02, h - 0.06), steel, bevel=0.004, segs=1) for x in (-0.2, 0.2)],
             'bumpers': [box((sx * w / 2, sy * d / 2, h / 2 + 0.04), (0.1, 0.1, h + 0.04), orange, bevel=0.012, segs=1)
                         for sx in (-1, 1) for sy in (-1, 1)] +
                        [box((sx * 0.4, 0, 0.02), (0.12, d, 0.04), steel, bevel=0.004, segs=1) for sx in (-1, 1)],   # skids
             'band': [box((0, 0, h + 0.042), (w * 0.4, d + 0.004, 0.006), orange, bevel=0, segs=1)],
             'beacon': [cyl((-0.3, -0.2, h + 0.06), 0.04, 0.04, steel, segs=10, bevel=0.003),
                        cyl((-0.3, -0.2, h + 0.1), 0.03, 0.05, glow, segs=10, bevel=0.003)]}
    ch = sphere((w / 2 + 0.05, 0.05, h * 0.7), 0.42, chute, scale=(0.55, 1.05, 0.8), segs=12, rings=8)
    jitter(ch, 0.05, 4, ctx.seed, keep_bottom=False)
    for v in ch.data.vertices:
        v.co.z = max(0.0, v.co.z)
        if v.co.x < w / 2 - 0.05 and v.co.z < h + 0.03:          # keep the canopy outside the box sides
            v.co.x = w / 2 - 0.05 + (w / 2 - 0.05 - v.co.x) * 0.15
    parts['chute'] = [ch]
    parts['cords'] = [cyl((w / 2 - 0.1, sy * 0.25, h + 0.02), 0.006, 0.4, steel, rot=(0, 70, sy * 20), segs=4, bevel=0) for sy in (-1, 1)]
    return parts



def p_loot_melee(ctx, p):
    """A melee weapon lying on its side (forge/melee.py builds it; the held item uses the same build).
    params: weapon machete|knife|crowbar|fire_axe|spiked_bat."""
    from .melee import ground_pose
    return ground_pose('melee', p['weapon'], ctx)


def p_loot_throwable(ctx, p):
    """A grenade or throwable on the ground. params: throwable frag|smoke|flashbang|molotov|noise_lure."""
    from .melee import ground_pose
    return ground_pose('throwable', p['throwable'], ctx)


def _uv_plane(w, h, at, mat=None, name='swap', rot_x=90):
    """A w x h quad with a full 0..1 UV (for swap faces), standing up facing -Y at `at`."""
    import bmesh, bpy
    from .util import link
    bm = bmesh.new()
    vs = [bm.verts.new((x, 0, z)) for x, z in ((-w / 2, -h / 2), (w / 2, -h / 2), (w / 2, h / 2), (-w / 2, h / 2))]
    f = bm.faces.new(vs)
    uv = bm.loops.layers.uv.new('UVMap')
    for loop, (u, v) in zip(f.loops, ((0, 0), (1, 0), (1, 1), (0, 1))):
        loop[uv].uv = (u, v)
    bmesh.ops.recalc_face_normals(bm, faces=[f])
    if f.normal.y > 0:
        bmesh.ops.reverse_faces(bm, faces=[f])
    bmesh.ops.translate(bm, verts=bm.verts, vec=at)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    o = link(bpy.data.objects.new(name, me))
    if mat is not None:
        me.materials.append(mat)
    return o


def p_wanted_poster(ctx, p):
    """A wanted poster nailed up: aged paper sheet with curled corners and four nails, and a swap face
    (mesh 'swap_poster', UV 0..1) the game textures with the bounty's poster. Wall prop: origin at
    the sheet's centre, facing -Y (the district builder hangs it on a wall). params: width, height."""
    w, h = p.get('width', 0.42), p.get('height', 0.56)
    paper, iron = ctx.mat('paper'), ctx.mat('metal', 'paper')
    sheet = box((0, 0.0, 0), (w + 0.02, 0.004, h + 0.02), paper, bevel=0, segs=1)
    from .env import subdiv
    subdiv(sheet, 3)
    for v in sheet.data.vertices:                       # corners curl off the wall
        cx, cz = abs(v.co.x) / (w / 2 + 0.01), abs(v.co.z) / (h / 2 + 0.01)
        v.co.y -= 0.012 * max(0.0, cx + cz - 1.4) ** 1.5 * 4
    nails = [cyl((sx * (w / 2 - 0.015), -0.004, sz * (h / 2 - 0.015)), 0.006, 0.006, iron, rot=(90, 0, 0), segs=6, bevel=0)
             for sx in (-1, 1) for sz in (-1, 1)]
    face = _uv_plane(w - 0.012, h - 0.012, (0, -0.0035, 0), None, 'swap_poster')
    return {'sheet': [sheet], 'nails': nails, 'swap_poster': [face]}


def p_bounty_board(ctx, p):
    """Haven's bounty board: a plank notice board on two posts under a little shingle roof, a lantern
    hanging from the eave, a header plank, and six poster slots (meshes swap_poster_0..5, UV 0..1) the
    game fills with the live bounties. On the ground, origin at its centre, facing -Y."""
    wood, dark, iron, paper = ctx.mat('wood'), ctx.mat('dark', 'wood'), ctx.mat('metal', 'wood'), ctx.mat('paper', 'wood')
    glow = ctx.mat('glow', 'paper')
    W, H = 2.2, 2.7
    parts = {'posts': [box((sx * (W / 2 + 0.04), 0, H / 2), (0.14, 0.14, H), wood, bevel=0.01, segs=1) for sx in (-1, 1)]}
    planks = []
    for k in range(7):
        z = 0.85 + k * 0.2
        planks.append(box((0, 0.02, z), (W, 0.05, 0.19), wood if k % 2 else dark, bevel=0.006, segs=1,
                          rot=(0, ctx.rand.uniform(-0.6, 0.6), 0)))
    parts['board'] = planks
    parts['header'] = [box((0, -0.02, H - 0.24), (W * 0.7, 0.05, 0.22), dark, bevel=0.01, segs=1)]
    parts['roof'] = [box((0, sy * 0.2, H + 0.1), (W + 0.5, 0.5, 0.05), dark, bevel=0.005, segs=1, rot=(sy * 28, 0, 0)) for sy in (-1, 1)]
    parts['braces'] = [box((sx * (W / 2 + 0.04), 0, 0.5), (0.06, 0.6, 0.06), wood, bevel=0.004, segs=1, rot=(40, 0, 0)) for sx in (-1, 1)]
    pw, ph = 0.42, 0.56
    sheets, faces, nails = [], [], []
    for r_ in range(2):
        for c_ in range(3):
            x, z = (c_ - 1) * 0.62, 1.15 + r_ * 0.68
            rz = ctx.rand.uniform(-4, 4)
            sh = box((x, -0.008, z), (pw + 0.02, 0.004, ph + 0.02), paper, bevel=0, segs=1, rot=(0, rz, 0))
            sheets.append(sh)
            f = _uv_plane(pw - 0.012, ph - 0.012, (0, 0, 0), None, 'swap_poster')
            from mathutils import Matrix
            import math as _m
            f.data.transform(Matrix.Translation((x, -0.0112, z)) @ Matrix.Rotation(_m.radians(rz), 4, 'Y'))
            faces.append(f)
            nails.append(cyl((x, -0.012, z + ph / 2 - 0.01), 0.008, 0.01, iron, rot=(90, 0, 0), segs=6, bevel=0))
    parts['sheets'], parts['swap_poster'], parts['nails'] = sheets, faces, nails
    lx = W / 2 - 0.1
    parts['lantern'] = [cyl((lx, -0.32, H - 0.15), 0.004, 0.25, iron, segs=4, bevel=0),
                        cyl((lx, -0.32, H - 0.36), 0.07, 0.03, iron, segs=8, bevel=0),
                        cyl((lx, -0.32, H - 0.45), 0.055, 0.15, glow, segs=8, bevel=0),
                        cyl((lx, -0.32, H - 0.54), 0.07, 0.03, iron, segs=8, bevel=0)]
    parts['scraps'] = [box((ctx.rand.uniform(-0.9, 0.9), -0.006, ctx.rand.uniform(0.9, 2.1)), (0.12, 0.003, 0.08), paper, bevel=0,
                           segs=1, rot=(0, ctx.rand.uniform(-20, 20), 0)) for _ in range(5)]
    return parts


def p_loot_dog_tags(ctx, p):
    """A pair of dog tags on a ball chain, the tags fanned on top of the coiled chain, rubber silencer
    rims. Parts: tags, rims, chain."""
    steel, rubber = ctx.mat('main'), ctx.mat('rim', 'main')
    tags, rims = [], []
    for k, (x, y, a) in enumerate(((0.0, 0.0, 10), (0.014, 0.01, -22))):
        tags.append(box((x, y, 0.003 + k * 0.0025), (0.029, 0.05, 0.0012), steel, bevel=0.006, segs=2, rot=(0, 0, a)))
        rims.append(torus((x, y, 0.003 + k * 0.0025), 0.022, 0.002, rubber, rot=(0, 0, a), scale=(0.7, 1.15, 0.6), segs=14, ring=3))
    chain = [torus((-0.005, 0.045, 0.002), 0.045, 0.0018, steel, scale=(1.0, 0.7, 0.5), segs=24, ring=3),
             torus((0.01, 0.035, 0.003), 0.035, 0.0018, steel, rot=(0, 0, 40), scale=(1.0, 0.6, 0.5), segs=20, ring=3)]
    return {'tags': tags, 'rims': rims, 'chain': chain}

# ---------------------------------------------------------------------------------------------
# weathering: the grit pass laid over any finished material (spec "weather": {material key: {...}})
# ---------------------------------------------------------------------------------------------

def weather(mat, rust=0.0, chips=0.0, grime=0.0, seep=0.0, blood=0.0, scale=1.0, seed=0):
    """Wear a finished material in place (it keeps its own graph; this inserts layers in front of the
    Principled BSDF's colour, roughness and metallic). Same idea as a substance 'smart material':
    - chips: paint knocked off the edges (Bevel-node edge mask x noise) to bare dark steel;
    - rust: orange-brown blooms from the edges and the bottom, streaks running down;
    - grime: black dirt packed in recesses (AO) and a dusty ground line;
    - seep / blood: dark stains soaked into cloth, pooled low (seep) or splashed (blood).
    Object space, so pieces of one asset share one pattern; `scale` sets the pattern size."""
    import bpy
    from .mats import G, _mix, _math, _ramp, _ramp_f, _noise, _mul, _add, rgb
    nt = mat.node_tree
    bs = next((n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'), None)
    if bs is None:
        return
    g = G.__new__(G); g.nt = nt; g.x = -2000

    def upstream(name):
        s = bs.inputs[name]
        if s.is_linked:
            return s.links[0].from_socket
        v = s.default_value
        return tuple(v) if hasattr(v, '__len__') else v

    col, rough, metal = upstream('Base Color'), upstream('Roughness'), upstream('Metallic')
    obj = g.n('ShaderNodeTexCoord').outputs['Object']
    if seed:
        off = g.n('ShaderNodeVectorMath', _operation='ADD', Vector=obj)
        off.inputs[1].default_value = (seed * 5.3, seed * 2.9, seed * 4.1)
        obj = off.outputs[0]
    geo = g.n('ShaderNodeNewGeometry')
    z = g.n('ShaderNodeSeparateXYZ', Vector=obj).outputs['Z']
    bev = g.n('ShaderNodeBevel', Radius=0.012 * scale ** -0.5, _samples=8)
    vd = g.n('ShaderNodeVectorMath', _operation='DOT_PRODUCT', Vector=bev.outputs[0])
    g.set(vd, 1, geo.outputs['Normal'])
    edge = _ramp_f(g, _math(g, 'SUBTRACT', 1.0, vd.outputs['Value']), 0.002, 0.03)    # 1 on worn edges
    ao = g.n('ShaderNodeAmbientOcclusion', Distance=0.04 / scale)
    cav = _math(g, 'SUBTRACT', 1.0, ao.outputs['AO'])
    low = _ramp_f(g, z, 0.06 / scale, 0.0)                                             # 1 at the ground line
    if chips:
        cn = _noise(g, 55 * scale, 5, 0.7, obj).outputs['Fac']
        ch = _mul(g, edge, _ramp_f(g, cn, 0.55 - 0.3 * chips, 0.58 - 0.3 * chips))
        flake = _ramp_f(g, _noise(g, 22 * scale, 6, 0.8, obj).outputs['Fac'], 0.66 - 0.14 * chips, 0.68 - 0.14 * chips)
        ch = _math(g, 'MAXIMUM', ch, _mul(g, flake, 0.85))
        col = _mix(g, col, rgb('#5d5a55'), _mul(g, ch, 0.9))                           # bare steel
        rough = _mix(g, (rough,) * 3 + (1,) if not hasattr(rough, 'is_output') else rough, (0.45, 0.45, 0.45, 1), ch)
        rough = g.n('ShaderNodeSeparateColor', Color=rough).outputs[0]
        metal = _math(g, 'MAXIMUM', metal, _mul(g, ch, 0.8))
    if rust:
        rn = _noise(g, 14 * scale, 7, 0.68, obj).outputs['Fac']
        st = g.n('ShaderNodeVectorMath', _operation='MULTIPLY', Vector=obj)
        st.inputs[1].default_value = (16 * scale, 16 * scale, 1.6 * scale)               # streaks run down
        streak = _ramp_f(g, _noise(g, 1.0, 3, 0.5, st.outputs[0]).outputs['Fac'], 0.6, 0.7)
        bloom = _add(g, _mul(g, edge, 0.7), _mul(g, low, 0.6), _mul(g, cav, 0.6), _mul(g, streak, 0.45))
        rm = _ramp_f(g, _mul(g, rn, _add(g, 0.5, _mul(g, bloom, 0.8))), 0.72 - 0.3 * rust, 0.78 - 0.3 * rust)
        rcol = _mix(g, rgb('#5a2a12'), rgb('#8a4a1e'), _noise(g, 60 * scale, 3, 0.6, obj).outputs['Fac'])
        col = _mix(g, col, rcol, rm)
        rough = _math(g, 'MAXIMUM', rough, _mul(g, rm, 0.92))
        metal = _math(g, 'MINIMUM', metal, _math(g, 'SUBTRACT', 1.0, rm))
    if grime:
        gn = _noise(g, 9 * scale, 5, 0.6, obj).outputs['Fac']
        gm = _math(g, 'MINIMUM', _mul(g, _add(g, _mul(g, cav, 1.6), _mul(g, low, 0.8), _mul(g, _ramp_f(g, gn, 0.55, 0.8), 0.5)), grime), 0.9)
        col = _mix(g, col, rgb('#0b0907'), gm)
        rough = _math(g, 'MAXIMUM', rough, _mul(g, gm, 0.9))
    if seep:
        sn = _noise(g, 4 * scale, 6, 0.65, obj).outputs['Fac']
        sm = _ramp_f(g, _add(g, _mul(g, sn, 0.8), _mul(g, low, 0.5 * seep), 0.0), 0.76 - 0.2 * seep, 0.8 - 0.2 * seep)
        col = _mix(g, col, rgb('#230605'), _mul(g, sm, 0.92))
        rim = _mul(g, _ramp_f(g, _add(g, _mul(g, sn, 0.8), _mul(g, low, 0.5 * seep)), 0.7 - 0.2 * seep, 0.76 - 0.2 * seep), 0.35)
        col = _mix(g, col, rgb('#3a1a10'), _math(g, 'SUBTRACT', rim, _mul(g, sm, 0.35)))  # dried tide line
        rough = _math(g, 'MINIMUM', rough, _math(g, 'SUBTRACT', 1.0, _mul(g, sm, 0.45)))  # still a bit wet
    if blood:
        bn = _noise(g, 22 * scale, 8, 0.7, obj).outputs['Fac']
        bm = _ramp_f(g, bn, 0.7 - 0.12 * blood, 0.72 - 0.12 * blood)
        col = _mix(g, col, rgb('#3a0807'), bm)
    for name, v in (('Base Color', col), ('Roughness', rough), ('Metallic', metal)):
        if hasattr(v, 'is_output') or isinstance(v, bpy.types.NodeSocket):
            for l in list(bs.inputs[name].links):
                nt.links.remove(l)
            nt.links.new(v, bs.inputs[name])
