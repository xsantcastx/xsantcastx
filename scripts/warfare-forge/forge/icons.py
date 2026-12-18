"""Inventory icons and the item manifest.

    python scripts/warfare-forge/forge/icons.py                    # every item, gun and attachment
    python scripts/warfare-forge/forge/icons.py gravewarden_chest warden red_dot
    python scripts/warfare-forge/forge/icons.py --manifest         # only rewrite items.json
    python scripts/warfare-forge/forge/icons.py --sheet out.png    # also a contact sheet of the icons

An icon is the item's own game GLB rendered into its inventory footprint: `inv.w` x `inv.h` cells of
CELL px (columns x rows), transparent background, WebP with alpha, written to
src/assets/warfare/icons/<id>.webp. forge.py renders the icons of whatever it builds.

The technique is the one the proven batch icon/sprite renderers use (OttoHatt/modelrender,
coreway-labs/blender-sprite-render, both GPL, so the method is borrowed, not the code): a fixed
orthographic camera angle per category, framed on the model's projected bounds, transparent film,
rendered large and filtered down (supersampling keeps thin edges clean), fixed lights so every icon in
a category matches. The lights are ours: a warm key from the upper left, a cold rim from behind and a
weak fill, on a black world, for the dark D2-style inventory frame.

The GLBs on disk are meshopt-compressed; `gltf-transform dequantize` decodes them for Blender's
importer (WebP textures import as they are).

Loot specs (specs/loot) get icons too once they carry an inv block. Entries in items.json that the
Forge doesn't make are kept when it rewrites the file. An inv block with "ingame": false (the staff, until melee lands) gets its icon but stays out of the
manifest. Manifest: src/assets/warfare/items.json, keyed by item id (the ids the game's sim/items.ts uses):
{id: {w, h, slot, stack, glb, glb_female, lods, icon, skins}}, plus class and hold (the held-in-hand scale) for guns and mount/fits for
attachments (from forge/gun_inv.py); paths relative to src/."""
import json
import math
import os
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
FORGE = os.path.dirname(HERE)
ROOT = os.path.normpath(os.path.join(FORGE, '..', '..'))
SRC = os.path.join(ROOT, 'src')
MODELS = os.path.join(SRC, 'assets', 'warfare', 'models')
ICONS = os.path.join(SRC, 'assets', 'warfare', 'icons')
MANIFEST = os.path.join(SRC, 'assets', 'warfare', 'items.json')
CELL = 64          # px per inventory cell (agreed with the inventory thread)
SUPER = 3          # render this many times larger, then filter down
PAD = 1.1          # frame margin around the model's projected bounds

# camera per category: (yaw degrees round Z from straight ahead, pitch degrees down), and whether only
# the figure's right half is kept (paired pieces shown as one, like a single glove)
ANGLES = {
    'armour': (18, 8, False),     # chest, shirts, capes: front, a little to the side
    'pair':   (18, 8, 'pair'),    # boots, greaves, arm lames, pauldrons: the two sides pulled together
    'boots':  (90, 18, 'boots'),  # boots: side on, toes to the left, the left boot a little behind the right
    'gloves': (90, 12, 'gloves'), # gloves: laid flat side by side, backs up, fingers together, one over the other
    'head':   (35, 16, False),    # helms, caps, masks, goggles: three-quarter front, from a little above
    'band':   (90, 35, False),    # an armband: from the side and above, so the band shows its face
    'legs':   (18, 6, False),     # trousers: front
    'belt':   (10, 14, False),
    'pack':   (160, 10, False),   # backpacks and capes from behind, where the bag or cloth is
    'gun':    (90, 4, False),     # guns and attachments: side on, barrel to the left
    'staff':  (90, 0, False),     # staves: side on, upright
    'loot':   (30, 35, False),    # loot (kits, ammo, cash): three-quarter from above, as if on the floor
    'loot_long': (0, 80, False),  # long loot (melee): from almost straight above, the length running up the icon
}
CATEGORY = {'head': 'head', 'eyes': 'head', 'face': 'head', 'torso': 'armour', 'vest': 'armour',
            'cape': 'pack', 'shoulders': 'pair', 'arms': 'pair', 'arm': 'band', 'hands': 'gloves',
            'belt': 'belt', 'legs': 'legs', 'knees': 'pair', 'feet': 'boots', 'back': 'pack',
            'hand': 'staff'}
LIFT = 0.16        # dark items: lift the icon's exposure until its mean brightness reaches this (sRGB 0..1)
DARK = 0.22        # below this mean brightness an item also gets a second rim, so black gear keeps its outline

# guns: size from the spec's "inv" block, else by class; attachments: forge/gun_inv.py (the guns thread's
# pure-data table, agreed with the inventory thread), which also gives each its mount socket and fits
GUN_INV = {'pistol': (2, 1, 'sidearm'), 'smg': (3, 2, 'gun'), 'shotgun': (4, 2, 'gun'),
           'assault_rifle': (4, 2, 'gun'), 'lmg': (5, 2, 'gun'), 'dmr': (5, 2, 'gun'), 'sniper': (5, 2, 'gun')}
if FORGE not in sys.path:
    sys.path.insert(0, FORGE)
from forge.gun_inv import ATTACHMENT_INV  # noqa: E402  (pure data, no bpy)


def _rel(p):
    return os.path.relpath(p, SRC).replace(os.sep, '/')


def catalogue():
    """Every inventory thing the Forge makes: {id: dict(w, h, slot, stack, cat, glb, skins)}."""
    out = {}
    spec_dir = os.path.join(FORGE, 'specs')
    for f in sorted(os.listdir(os.path.join(spec_dir, 'items'))):
        if not f.endswith('.json'):
            continue
        s = json.load(open(os.path.join(spec_dir, 'items', f)))
        inv = s.get('inv')
        if not inv:
            continue
        out[s['id']] = dict(w=inv['w'], h=inv['h'], slot=inv.get('slot', s.get('slot')), stack=inv.get('stack', 1),
                            cat=inv.get('angle', CATEGORY.get(s.get('slot'), 'armour')),
                            glb=os.path.join(MODELS, 'items', s['id'] + '.glb'), skins=list(s.get('variants', {})),
                            folder='items', ingame=inv.get('ingame', True), tier=s.get('tier'))
    for f in sorted(os.listdir(os.path.join(spec_dir, 'loot'))) if os.path.isdir(os.path.join(spec_dir, 'loot')) else []:
        if not f.endswith('.json'):
            continue
        s = json.load(open(os.path.join(spec_dir, 'loot', f)))
        inv = s.get('inv')
        if not inv:                    # loot gets an icon once its spec has an inv block
            continue
        out[s['id']] = dict(w=inv['w'], h=inv['h'], slot=inv.get('slot', 'loot'), stack=inv.get('stack', 1),
                            cat=inv.get('angle', 'loot'), glb=os.path.join(MODELS, 'loot', s['id'] + '.glb'),
                            skins=[], folder='loot', ingame=inv.get('ingame', True))
        # a wearable pickup (nvg, thermal) also has its worn item, specs/items/<id>_worn.json
        # a held pickup (melee) has its in-hand item, specs/items/<id>_held.json, listed as 'held'
        for key in ('worn', 'held'):
            g = os.path.join(MODELS, 'items', s['id'] + '_' + key + '.glb')
            if os.path.exists(g):
                fem = g[:-4] + '@base_female.glb'
                out[s['id']]['extra'] = {**out[s['id']].get('extra', {}), key: _rel(g),
                                         key + '_female': _rel(fem) if os.path.exists(fem) else None}
    for f in sorted(os.listdir(os.path.join(spec_dir, 'guns'))):
        if not f.endswith('.json'):
            continue
        s = json.load(open(os.path.join(spec_dir, 'guns', f)))
        inv = s.get('inv') or {}
        w, h, slot = GUN_INV.get(s.get('class'), (4, 2, 'gun'))
        out[s['id']] = dict(w=inv.get('w', w), h=inv.get('h', h), slot=inv.get('slot', slot), stack=1, cat='gun',
                            glb=os.path.join(MODELS, 'guns', s['id'] + '.glb'), skins=[], folder='guns',
                            extra={'class': s.get('class'), **({'hold': s['hold']} if s.get('hold') else {})})
    for name, a in ATTACHMENT_INV.items():
        p = os.path.join(MODELS, 'guns', 'attachments', name + '.glb')
        out[name] = dict(w=a['w'], h=a['h'], slot=a['slot'], stack=a['stack'], cat='gun', glb=p, skins=[],
                         folder='guns/attachments', extra={'mount': a['mount'], 'fits': list(a['fits'])})
    return out


def write_manifest(cat=None):
    """items.json from the catalogue and the files on disk (only paths that exist are listed)."""
    cat = cat or catalogue()
    man = {}
    if os.path.exists(MANIFEST):              # keep entries another tool wrote that the Forge doesn't make
        old = json.load(open(MANIFEST))
        man.update({k: v for k, v in old.items() if k not in cat})
    for iid, c in cat.items():
        if not c.get('ingame', True):          # sized and iconed, but not a bag item yet (e.g. melee before melee)
            continue
        base = c['glb'][:-4]
        fem = base + '@base_female.glb'
        lods = [_rel(base + f'_lod{i}.glb') for i in (1, 2) if os.path.exists(base + f'_lod{i}.glb')]
        icon = os.path.join(ICONS, iid + '.webp')
        e = {'w': c['w'], 'h': c['h'], 'slot': c['slot'], 'stack': c['stack'],
             'glb': _rel(c['glb']) if os.path.exists(c['glb']) else None,
             'glb_female': _rel(fem) if os.path.exists(fem) else None,
             'lods': lods, 'icon': _rel(icon) if os.path.exists(icon) else None, **c.get('extra', {})}
        if c.get('tier'):
            e['tier'] = c['tier']
        skins = {}
        for v in c['skins']:
            g = base + '_' + v + '.glb'
            if os.path.exists(g):
                ic = os.path.join(ICONS, iid + '_' + v + '.webp')
                skins[v] = {'glb': _rel(g), 'icon': _rel(ic) if os.path.exists(ic) else None}
        if skins:
            e['skins'] = skins
        man[iid] = e
    os.makedirs(os.path.dirname(MANIFEST), exist_ok=True)
    with open(MANIFEST, 'w') as fh:
        json.dump(man, fh, indent=1, sort_keys=True)
        fh.write('\n')
    return man


# ---------------------------------------------------------------------------------------- render

def _decode(glb, tmp):
    """Meshopt/quantized GLB -> plain GLB Blender can import."""
    out = os.path.join(tmp, os.path.basename(glb))
    r = subprocess.run(['npx', '-y', '@gltf-transform/cli@4', 'dequantize', glb, out], capture_output=True, text=True)
    if r.returncode != 0 or not os.path.exists(out):
        raise RuntimeError('decode failed: ' + (r.stderr or r.stdout)[-300:])
    return out


def _scene():
    import bpy
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.samples = 48
    sc.cycles.use_denoising = True
    sc.render.film_transparent = True
    sc.render.image_settings.file_format = 'PNG'
    sc.render.image_settings.color_mode = 'RGBA'
    try:
        sc.view_settings.view_transform = 'AgX'
        sc.view_settings.look = 'AgX - Medium High Contrast'
    except TypeError:
        pass
    w = bpy.data.worlds.new('icon_world')
    w.use_nodes = True
    bg = w.node_tree.nodes['Background']
    bg.inputs['Color'].default_value = (0.03, 0.028, 0.032, 1)
    bg.inputs['Strength'].default_value = 1.0
    sc.world = w
    return sc


def _keep_half(objs):
    """Keep one side of the figure (the side with more of the piece): paired pieces read as one, larger;
    a one-sided piece (an armband) stays whole."""
    import bmesh
    left = sum(1 for o in objs for v in o.data.vertices if (o.matrix_world @ v.co).x > 0.0)
    total = sum(len(o.data.vertices) for o in objs)
    sgn = 1 if left <= total - left else -1          # drop the smaller side
    for o in objs:
        bm = bmesh.new(); bm.from_mesh(o.data)
        M = o.matrix_world
        gone = [v for v in bm.verts if sgn * (M @ v.co).x > 0.0]
        bmesh.ops.delete(bm, geom=gone, context='VERTS')
        bm.to_mesh(o.data); bm.free()


def _pull_together(objs, gap=0.02):
    """Paired pieces (gloves, boots, pauldrons) sit a body apart: slide each side toward the middle
    until they stand side by side `gap` apart, so the pair fills the icon. One-sided pieces stay."""
    import bmesh
    from mathutils import Vector
    xs = [(o.matrix_world @ v.co).x for o in objs for v in o.data.vertices]
    if not xs or min(xs) >= 0 or max(xs) <= 0:
        return
    inner_r = max(x for x in xs if x < 0)            # the right side's inner edge (figure's right is -X)
    inner_l = min(x for x in xs if x > 0)
    for o in objs:
        Mi = o.matrix_world.inverted()
        M = o.matrix_world
        for v in o.data.vertices:
            w = M @ v.co
            w.x += (-inner_r - gap / 2) if w.x < 0 else (-inner_l + gap / 2)
            v.co = Mi @ w


def _lay_gloves(objs, fan=50.0, overlap=0.18):
    """Gloves hang off the rig's hands, fingers down and apart. For the icon, turn each glove about its
    wrist (the hand bone) so its back faces the camera (+X) and its fingers point up, fan the two a little
    apart, and slide them together until one overlaps the other by `overlap` of a glove's width."""
    import bpy
    from mathutils import Matrix, Vector
    arm = next((o for o in bpy.context.scene.objects if o.type == 'ARMATURE'), None)
    if arm is None:
        return _pull_together(objs)
    placed = {}
    for side, bone in ((-1, 'hand.R'), (1, 'hand.L')):
        b = arm.data.bones.get(bone)
        if b is None:
            continue
        h0 = arm.matrix_world @ b.head_local
        d = (arm.matrix_world @ b.tail_local - h0).normalized()
        n = Vector((1, 0, 0)); n = (n - d * d.dot(n)).normalized()      # the back of the hand: both rig hands face +X
        a = -math.radians(fan) * side                 # fingers fan out, the cuffs meet low in the middle
        td = Vector((0, math.sin(a), math.cos(a))); tn = Vector((1, 0, 0))
        src = Matrix((n, d, d.cross(n))).transposed()
        dst = Matrix((tn, td, td.cross(tn))).transposed()
        R = dst @ src.inverted()
        placed[side] = (h0, R)
    ys, sides = {-1: [], 1: []}, []
    for o in objs:
        M, Mi = o.matrix_world, o.matrix_world.inverted()
        per = []
        for v in o.data.vertices:
            w = M @ v.co
            side = 1 if w.x > 0 else -1
            per.append(side)
            if side not in placed:
                continue
            h0, R = placed[side]
            w = R @ (w - h0)
            v.co = Mi @ w
            ys[side].append(w.y)
        sides.append(per)
    if not ys[1] or not ys[-1]:
        return
    width = max(max(v) - min(v) for v in ys.values())
    # the right glove (-1) lies on the viewer's right (+Y), a little in front, overlapping the left one
    shift = Vector((0.004, (max(ys[1]) - overlap * width) - min(ys[-1]), 0))
    for o, per in zip(objs, sides):
        M, Mi = o.matrix_world, o.matrix_world.inverted()
        for v, side in zip(o.data.vertices, per):
            if side == -1:
                v.co = Mi @ (M @ v.co + shift)


def _lay_boots(objs, depth=0.07, back=0.28, lift=0.025):
    """Boots stand a stride apart. For a side-on icon put them one behind the other: the right boot
    (-X) in front, nearer the camera (+X), the left boot `depth` behind it, set `back` of a boot's length
    toward the heel and `lift` up, so both soles and toes show."""
    from mathutils import Vector
    pts = {-1: [], 1: []}
    for o in objs:
        for v in o.data.vertices:
            w = o.matrix_world @ v.co
            pts[1 if w.x > 0 else -1].append(w)
    if not pts[1] or not pts[-1]:
        return
    length = max(max(p.y for p in q) - min(p.y for p in q) for q in pts.values())
    cx = {s: sum(p.x for p in q) / len(q) for s, q in pts.items()}
    move = {-1: Vector((depth / 2 - cx[-1], 0, 0)),
            1: Vector((-depth / 2 - cx[1], back * length, lift))}
    for o in objs:
        M, Mi = o.matrix_world, o.matrix_world.inverted()
        for v in o.data.vertices:
            w = M @ v.co
            v.co = Mi @ (w + move[1 if w.x > 0 else -1])


def _light(sc, name, d, color, energy, size=2.0):
    import bpy
    from mathutils import Vector
    ld = bpy.data.lights.new(name, 'SUN')
    ld.color = color
    ld.energy = energy
    ld.angle = math.radians(size)
    o = bpy.data.objects.new(name, ld)
    sc.collection.objects.link(o)
    o.rotation_euler = (-Vector(d)).to_track_quat('-Z', 'Y').to_euler()
    return o


def _mean_lum(img):
    """Mean brightness of the opaque pixels (display values, 0..1), or None for an empty render."""
    import numpy as np
    px = np.array(img.pixels[:], dtype=np.float32).reshape(-1, 4)
    a = px[:, 3]
    if a.sum() < 1:
        return None
    lum = px[:, :3] @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)
    return float((lum * a).sum() / a.sum())


def _tier_ticks(img, tier):
    """Armour tier on the icon (forge/tiers.py): 1-3 short bone-white bars stacked in the top-left
    corner, each with a dark outline, the way loot shooters stamp a class on gear. Painted into the
    already scaled icon's pixels (alpha kept)."""
    import numpy as np
    W, H = img.size
    px = np.empty(W * H * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    px = px.reshape(H, W, 4)                 # Blender rows run bottom to top
    bw, bh, gap, x0, y0 = 12, 4, 3, 5, 5
    for i in range(tier):
        top = H - 1 - (y0 + i * (bh + gap))
        px[top - bh:top + 2, x0 - 1:x0 + bw + 1] = (0.03, 0.03, 0.03, 1.0)
        px[top - bh + 1:top + 1, x0:x0 + bw] = (0.86, 0.82, 0.72, 1.0)
    img.pixels.foreach_set(px.ravel())


def render(glb, out, w, h, cat='armour', tier=None):
    """Render one GLB (plain or compressed) into a w x h-cell icon at `out` (.webp or .png)."""
    import bpy
    from mathutils import Vector
    yaw, pitch, half = ANGLES[cat]
    sc = _scene()
    with tempfile.TemporaryDirectory() as tmp:
        bpy.ops.import_scene.gltf(filepath=_decode(glb, tmp))
        meshes = [o for o in sc.objects if o.type == 'MESH' and o.visible_get()]   # not the importer's bone shapes
        if not meshes:
            raise RuntimeError('no mesh in ' + glb)
        for o in meshes:                  # a still icon: the skin is at rest, and the moves below are in world space
            for md in [md for md in o.modifiers if md.type == 'ARMATURE']:
                o.modifiers.remove(md)
        if half == 'pair':
            _pull_together(meshes)
        elif half == 'boots':
            _lay_boots(meshes)
        elif half == 'gloves':
            _lay_gloves(meshes)
        elif half:
            _keep_half(meshes)
        # view direction: from the front (-Y) turned by yaw round Z, tipped down by pitch
        a, p = math.radians(yaw), math.radians(pitch)
        back = Vector((math.sin(a) * math.cos(p), -math.cos(a) * math.cos(p), math.sin(p)))   # model -> camera
        right = Vector((0, 0, 1)).cross(back).normalized()
        up = back.cross(right).normalized()
        pts = [o.matrix_world @ v.co for o in meshes for v in o.data.vertices]
        xs = [q.dot(right) for q in pts]; ys = [q.dot(up) for q in pts]; zs = [q.dot(back) for q in pts]
        ex, ey = (max(xs) - min(xs)) * PAD, (max(ys) - min(ys)) * PAD
        ctr = right * (max(xs) + min(xs)) / 2 + up * (max(ys) + min(ys)) / 2 + back * max(zs)
        cd = bpy.data.cameras.new('icon_cam')
        cd.type = 'ORTHO'
        if w * ey >= h * ex:              # height-bound: fit vertically
            cd.sensor_fit = 'VERTICAL'
            cd.ortho_scale = ey
        else:
            cd.sensor_fit = 'HORIZONTAL'
            cd.ortho_scale = ex
        cd.clip_start, cd.clip_end = 0.01, 20
        cam = bpy.data.objects.new('icon_cam', cd)
        sc.collection.objects.link(cam)
        cam.location = ctr + back * 2.0
        cam.rotation_euler = (-back).to_track_quat('-Z', 'Y').to_euler()
        sc.camera = cam
        # warm key upper left front, cold rim from behind right, weak fill from the camera
        _light(sc, 'key', back * 0.7 - right * 0.6 + up * 0.8, (1.0, 0.82, 0.62), 6.0)
        _light(sc, 'rim', -back * 0.9 + right * 0.5 + up * 0.4, (0.62, 0.72, 1.0), 9.0)
        _light(sc, 'fill', back + right * 0.2 - up * 0.1, (0.55, 0.5, 0.48), 1.6, size=20)
        sc.render.resolution_x, sc.render.resolution_y = w * CELL * SUPER, h * CELL * SUPER
        sc.render.resolution_percentage = 100
        raw = os.path.join(tmp, 'raw.png')
        sc.render.filepath = raw
        bpy.ops.render.render(write_still=True)
        img = bpy.data.images.load(raw)
        lum = _mean_lum(img)
        if lum is not None and lum < DARK:            # black cloth, dark iron: a second cold rim from the
            _light(sc, 'rim2', -back * 0.8 - right * 0.6 + up * 0.7, (0.7, 0.78, 1.0), 7.0)   # other side
        if lum is not None and lum < LIFT:            # and lift the icon, not the model
            sc.view_settings.exposure = min(2.0, math.log2(LIFT / max(lum, 0.01)) * 1.4)
        if lum is not None and lum < DARK:
            bpy.data.images.remove(img)
            bpy.ops.render.render(write_still=True)
            img = bpy.data.images.load(raw)
        img.scale(w * CELL, h * CELL)
        if tier:
            _tier_ticks(img, tier)
        os.makedirs(os.path.dirname(out), exist_ok=True)
        img.filepath_raw = out
        img.file_format = 'WEBP' if out.endswith('.webp') else 'PNG'
        img.save()                       # the render is already display-referred: save, don't re-transform
    return out


def render_all(ids=None):
    cat = catalogue()
    done = []
    for iid, c in cat.items():
        if ids and iid not in ids:
            continue
        jobs = [(iid, c['glb'])] + [(iid + '_' + v, c['glb'][:-4] + '_' + v + '.glb') for v in c['skins']]
        for name, glb in jobs:
            if not os.path.exists(glb):
                print(f'{name}: no GLB, skipped')
                continue
            p = render(glb, os.path.join(ICONS, name + '.webp'), c['w'], c['h'], c['cat'], c.get('tier'))
            done.append(p)
            print(f'{name}: icon {c["w"]}x{c["h"]} -> {_rel(p)} ({os.path.getsize(p) // 1024} KB)')
    write_manifest(cat)
    return done


def sheet(out, ids=None):
    """A contact sheet of the icons on the inventory's dark grid (for review, not for the game)."""
    import bpy
    import numpy as np
    cat = catalogue()
    names = [(i, c) for i, c in cat.items() if (not ids or i in ids) and os.path.exists(os.path.join(ICONS, i + '.webp'))]
    W, gap = 1100, 12
    x, y, rowh, place = gap, gap, 0, []
    for i, c in names:
        wpx, hpx = c['w'] * CELL, c['h'] * CELL
        if x + wpx > W - gap:
            x, y, rowh = gap, y + rowh + gap, 0
        place.append((i, x, y, wpx, hpx))
        x += wpx + gap; rowh = max(rowh, hpx)
    H = y + rowh + gap
    canvas = np.zeros((H, W, 4), dtype=np.float32)
    canvas[..., :3] = 0.035; canvas[..., 3] = 1
    for i, x, y, wpx, hpx in place:
        cell = canvas[y:y + hpx, x:x + wpx]
        cell[..., :3] = 0.07
        cell[::CELL, :, :3] = 0.16; cell[:, ::CELL, :3] = 0.16          # grid lines
        im = bpy.data.images.load(os.path.join(ICONS, i + '.webp'))
        px = np.array(im.pixels[:], dtype=np.float32).reshape(hpx, wpx, 4)[::-1]
        a = px[..., 3:4]
        cell[..., :3] = cell[..., :3] * (1 - a) + px[..., :3] * a
    img = bpy.data.images.new('sheet', W, H, alpha=True)
    img.pixels = canvas[::-1].ravel()
    img.filepath_raw = out
    img.file_format = 'PNG'
    img.save()
    return out


if __name__ == '__main__':
    args = sys.argv[1:]
    if '--manifest' in args:
        print(f'{len(write_manifest())} items -> {_rel(MANIFEST)}')
        sys.exit(0)
    sheet_out = next((args[i + 1] for i, a in enumerate(args) if a == '--sheet'), None)
    ids = [a for a in args if not a.startswith('--') and a != sheet_out] or None
    render_all(ids)
    if sheet_out:
        print('sheet ->', sheet(sheet_out, ids))
