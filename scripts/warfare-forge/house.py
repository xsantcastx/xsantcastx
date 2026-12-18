"""House prefabs: turn an ASCII house plan into a layout of library assets, save it to the library,
and render it from the game's isometric camera at night.

    python3 scripts/warfare-forge/house.py specs/prefabs/cottage.json                 # layout only (plain Python)
    /tmp/bpyenv/bin/python scripts/warfare-forge/house.py specs/prefabs/cottage.json \\
        --render /tmp/cottage.png [--roof] [--samples 24] [--size 1600x1000]

Plan legend (row 0 is north, the sim's y grows south, x grows east; 1 char = 1 tile = 2 m):
    #  exterior wall        +  interior wall       D  door            W  window
    .  floor                S  stairs (walkable)
    b bed  t table  c counter  o stove  s sofa  h shelf  w wardrobe  f fridge
If src/app/warfare/sim/houses.ts exists and defines the same id, its plan wins over the spec's rows.

What it does:
1. Walls auto-tile like district.py: straight runs get one piece, corners and T-junctions a post
   plus arms. Doors and windows are members of wall runs. '#' uses the lined house wall (brick
   outside, wallpaper inside: the piece is turned so its +Y face looks into the house), '+' the thin
   partition; a 'D' between partitions is an interior door.
2. Rooms are flood-filled between walls. Kitchen tile goes on the cells around a counter, stove or
   fridge; carpet in a room with a bed; floorboards elsewhere. Wall tiles get a half (straight) or
   quarter (corner) floor on their inside so the floor runs up to the wall face.
3. Furniture turns its back to the wall it stands against (solid wall first, then window, never a
   door) and slides up to it. Tables get chairs, the sofa gets a rug in front, then a little seeded
   clutter on free floor.
4. The roof is a variant of the prefab's roof asset sized to the footprint (specs/env/roof_<id>.json),
   kept as its own layer so the game can fade it when the player is inside.

Output: library/prefabs/<id>.json = {id, size: [w, h], tile_m, plan, assets, pieces, roof, rooms}
with pieces [{asset, tx, ty, rot, dx, dy, layer}] in the district format (rot degrees counter-
clockwise from above; dx, dy in tiles; layer floor | wall | furniture | clutter | roof)."""
import argparse
import json
import math
import os
import random
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, '..', '..'))
sys.path.insert(0, HERE)
TILE_M = 2.0
WALLS = set('#+DW')
FURN = {'b': 'bed_single', 't': 'table_kitchen', 'c': 'counter_kitchen', 'o': 'stove', 's': 'sofa',
        'h': 'bookcase', 'w': 'wardrobe', 'f': 'fridge', 'S': 'stairs_wood'}
KITCHEN = set('cof')
AGAINST_WALL = set('bcoshwfS')        # pieces that stand with their back to a wall
SLIDE = 0.4                           # tiles: furniture back (local y = +0.95 m) up to the wall face
# map direction -> rot that turns a piece's local +Y that way (rot 0: +Y north)
DIRS = {'n': (0, -1), 'w': (-1, 0), 's': (0, 1), 'e': (1, 0)}
ROT_Y = {'n': 0, 'w': 90, 's': 180, 'e': 270}
ROT_X = {'e': 0, 'n': 90, 'w': 180, 's': 270}     # arms: rot that turns local +X that way
LEFT = {'e': 'n', 'n': 'w', 'w': 's', 's': 'e'}  # local +Y of an arm pointing that way


def plan_from_ts(pid):
    """The sim's own plan for this id, if another session has written houses.ts."""
    path = os.path.join(ROOT, 'src', 'app', 'warfare', 'sim', 'houses.ts')
    if not os.path.exists(path):
        return None
    src = open(path).read()
    m = re.search(r'\b' + re.escape(pid) + r'\b[^`\[]*?(`([^`]*)`|\[([^\]]*)\])', src, re.S)
    if not m:
        return None
    if m.group(2) is not None:
        rows = [r.strip() for r in m.group(2).strip('\n').splitlines() if r.strip()]
    else:
        rows = re.findall(r"['\"]([^'\"]+)['\"]", m.group(3))
    return rows if rows and len({len(r) for r in rows}) == 1 else None


def build_layout(spec):
    pid = spec['id']
    rows = plan_from_ts(pid) or spec['rows']
    H, W = len(rows), len(rows[0])
    assert all(len(r) == W for r in rows), 'ragged plan'
    rand = random.Random(spec.get('seed', 1))

    def at(x, y):
        return rows[y][x] if 0 <= x < W and 0 <= y < H else ''

    def wall(x, y):
        return at(x, y) in WALLS

    def open_(x, y):
        return at(x, y) not in WALLS and at(x, y) != ''

    pieces = []

    def put(asset, x, y, rot=0, dx=0.0, dy=0.0, layer='wall'):
        pieces.append({'asset': asset, 'tx': x, 'ty': y, 'rot': round(rot, 2) % 360, 'dx': round(dx, 3), 'dy': round(dy, 3), 'layer': layer})

    # rooms
    room = {}
    rooms = []
    for y in range(H):
        for x in range(W):
            if open_(x, y) and (x, y) not in room:
                cells, todo = [], [(x, y)]
                room[(x, y)] = len(rooms)
                while todo:
                    c = todo.pop()
                    cells.append(c)
                    for a, b in DIRS.values():
                        n = (c[0] + a, c[1] + b)
                        if open_(*n) and n not in room:
                            room[n] = len(rooms); todo.append(n)
                rooms.append(sorted(cells))
    floor_of = {}
    info = []
    for i, cells in enumerate(rooms):
        chars = {at(*c) for c in cells}
        kind = 'carpet' if 'b' in chars else 'wood'
        for c in cells:
            floor_of[c] = kind
        for c in cells:   # kitchen zone: cells within one tile of a counter / stove / fridge
            if any(at(c[0] + a, c[1] + b) in KITCHEN and room.get((c[0] + a, c[1] + b)) == i for a in (-1, 0, 1) for b in (-1, 0, 1)):
                floor_of[c] = 'tile'
        info.append({'cells': len(cells), 'floor': kind, 'has': ''.join(sorted(chars - {'.'}))})
    for c, k in floor_of.items():
        put(f'floor_{k}', c[0], c[1], rand.choice((0, 90, 180, 270)) if k != 'wood' else rand.choice((0, 180)), layer='floor')

    def outside(x, y):
        return at(x, y) == ''

    # walls
    for y in range(H):
        for x in range(W):
            ch = at(x, y)
            if ch not in WALLS:
                continue
            nb = {d: wall(x + a, y + b) for d, (a, b) in DIRS.items()}
            ew = nb['e'] and nb['w'] and not nb['n'] and not nb['s']
            ns = nb['n'] and nb['s'] and not nb['e'] and not nb['w']
            # floor under the wall, on its inside
            ins = [d for d, (a, b) in DIRS.items() if open_(x + a, y + b)]
            if ins:
                k = floor_of[(x + DIRS[ins[0]][0], y + DIRS[ins[0]][1])]
                if len(ins) >= 2 and set(ins) in ({'n', 's'}, {'e', 'w'}):
                    put(f'floor_{k}', x, y, 0, layer='floor')
                else:
                    put(f'floor_{k}_half', x, y, ROT_Y[ins[0]], layer='floor')
            else:
                diag = [(a, b) for a in (-1, 1) for b in (-1, 1) if open_(x + a, y + b)]
                if diag:
                    a, b = diag[0]
                    k = floor_of[(x + a, y + b)]
                    # quarter covers local +X,+Y: find the rot that turns it toward (a, b)
                    rot = {(1, -1): 0, (-1, -1): 90, (-1, 1): 180, (1, 1): 270}[(a, b)]
                    put(f'floor_{k}_quarter', x, y, rot, layer='floor')
            if ew or ns:
                axis = 'ew' if ew else 'ns'
                perp = ('n', 's') if ew else ('w', 'e')
                inside_side = [d for d in perp if open_(x + DIRS[d][0], y + DIRS[d][1])]
                exterior = any(outside(x + DIRS[d][0], y + DIRS[d][1]) for d in perp)
                side = inside_side[0] if exterior and inside_side else (perp[1])
                rot = ROT_Y[side]
                if ch == '#':
                    asset = 'house_wall'
                elif ch == '+':
                    asset = 'wall_interior'
                elif ch == 'W':
                    asset = spec.get('window', 'window_brick')
                else:
                    asset = spec.get('door', 'door_brick') if exterior else spec.get('door_interior', 'door_interior')
                put(asset, x, y, rot)
            else:
                put('wall_interior_post' if ch == '+' else 'wall_brick_post', x, y, 0)
                for d, ok in nb.items():
                    if not ok:
                        continue
                    a, b = DIRS[d]
                    inner = ch == '+' or at(x + a, y + b) == '+'
                    if inner:
                        put('wall_interior_arm', x, y, ROT_X[d])
                        continue
                    ly = LEFT[d]
                    pa, pb = DIRS[ly]
                    plus = (x + a + pa, y + b + pb)
                    minus = (x + a - pa, y + b - pb)
                    if open_(*plus) or (not open_(*minus) and open_(x + pa, y + pb)):
                        put('house_wall_arm', x, y, ROT_X[d])
                    else:
                        put('house_wall_arm_r', x, y, ROT_X[d])

    # furniture
    taken = set()
    sink_done = set()
    facing = {}
    for y in range(H):
        for x in range(W):
            ch = at(x, y)
            if ch not in FURN:
                continue
            taken.add((x, y))
            asset = FURN[ch]
            if ch == 'c' and room.get((x, y)) not in sink_done:
                asset = 'counter_sink'; sink_done.add(room.get((x, y)))
            if ch not in AGAINST_WALL:
                put(asset, x, y, rand.choice((0, 90)), layer='furniture')
                continue
            order = ('n', 'e', 's', 'w')
            back = next((d for d in order if at(x + DIRS[d][0], y + DIRS[d][1]) in '#+'), None) \
                or next((d for d in order if at(x + DIRS[d][0], y + DIRS[d][1]) == 'W'), None)
            if back is None:
                put(asset, x, y, 0, layer='furniture')
                continue
            a, b = DIRS[back]
            facing[(x, y)] = back
            put(asset, x, y, ROT_Y[back], a * SLIDE, b * SLIDE, layer='furniture')
    # chairs round tables (back away from the table), at most two per table cell
    for (x, y) in [c for c in taken if at(*c) == 't']:
        n = 0
        for d in ('e', 'w', 's', 'n'):
            a, b = DIRS[d]
            c = (x + a, y + b)
            if at(*c) == '.' and c not in taken and n < 2:
                put('chair_wood', c[0], c[1], ROT_Y[d] + rand.uniform(-12, 12), -a * 0.3, -b * 0.3, layer='furniture')
                taken.add(c); n += 1
    # a rug in front of each sofa
    for (x, y), back in facing.items():
        if at(x, y) != 's':
            continue
        a, b = DIRS[back]
        c = (x - a, y - b)
        if at(*c) == '.' and c not in taken:
            put('rug', c[0], c[1], ROT_Y[back], layer='furniture')
            taken.add(c)
    # clutter on free floor
    free = [c for c in floor_of if at(*c) == '.' and c not in taken]
    rand.shuffle(free)
    junk = spec.get('clutter', ['clutter_bottles', 'clutter_tins', 'clutter_papers', 'lamp_toppled', 'chair_toppled'])
    for c in free[:max(1, round(len(free) * spec.get('clutter_rate', 0.22)))]:
        put(rand.choice(junk), c[0], c[1], rand.uniform(0, 360), rand.uniform(-0.15, 0.15), rand.uniform(-0.15, 0.15), layer='clutter')

    # roof: a variant of the roof asset sized to the wall centrelines (+ wall thickness)
    lx, ly = (W - 1) * TILE_M + 0.36, (H - 1) * TILE_M + 0.36
    along_x = lx >= ly
    length, depth = (lx, ly) if along_x else (ly, lx)
    roof_id = f'roof_{pid}'
    roof_spec = {'kind': 'env', 'id': roof_id, 'from': spec.get('roof', 'roof_slate'),
                 'ops': [{'params': {'length': round(length, 3), 'depth': round(depth, 3), 'pitch': spec.get('pitch', 26),
                                     'chimney': round(length * 0.22, 2)}}],
                 'tags': ['prefab', pid], 'about': f'Roof sized for the {pid} prefab ({W}x{H} tiles).', 'tris': 900}
    with open(os.path.join(HERE, 'specs', 'env', roof_id + '.json'), 'w') as f:
        json.dump(roof_spec, f, indent=2); f.write('\n')
    cx, cy = (W - 1) / 2, (H - 1) / 2
    roof = {'asset': roof_id, 'tx': int(cx), 'ty': int(cy), 'rot': 0 if along_x else 90,
            'dx': round(cx - int(cx), 3), 'dy': round(cy - int(cy), 3), 'layer': 'roof'}
    pieces.append(roof)
    return {'id': pid, 'about': spec.get('about', ''), 'size': [W, H], 'tile_m': TILE_M, 'plan': rows,
            'assets': sorted({p['asset'] for p in pieces}), 'pieces': pieces, 'roof': roof_id, 'rooms': info}


def write_layout(layout):
    out_dir = os.path.join(HERE, 'library', 'prefabs')
    os.makedirs(out_dir, exist_ok=True)
    path = os.path.join(out_dir, layout['id'] + '.json')
    with open(path, 'w') as f:
        json.dump(layout, f, indent=1); f.write('\n')
    return path


def render(layout, out, samples=24, size=(1600, 1000), roof=False, zoom=1.0, cam=(1, -1, 0.82)):
    import bpy
    from mathutils import Vector, Matrix
    from forge import env, library, render as R, util, mats
    util.reset()
    hidden = bpy.data.collections.new('kit')
    bpy.context.scene.collection.children.link(hidden)
    hidden.hide_render = True
    pieces = [p for p in layout['pieces'] if roof or p['layer'] != 'roof']
    W, H = layout['size']
    ground = [{'asset': 'slab_dirt', 'tx': x, 'ty': y, 'rot': 0, 'dx': 0, 'dy': 0}
              for x in range(-2, W + 2) for y in range(-2, H + 2) if not (0 < x < W - 1 and 0 < y < H - 1)]
    proto = {}
    for asset in sorted({p['asset'] for p in pieces + ground}):
        spec = library.resolve(asset)
        parts = env.make_parts(spec)
        bpy.context.view_layer.update()
        ob = util.join([o for v in parts.values() for o in v], asset)
        if spec.get('scale'):
            ob.data.transform(Matrix.Diagonal((*spec['scale'], 1.0)))
        for c in ob.users_collection:
            c.objects.unlink(ob)
        hidden.objects.link(ob)
        proto[asset] = ob
    coll = bpy.data.collections.new('house')
    bpy.context.scene.collection.children.link(coll)
    for p in pieces + ground:
        o = bpy.data.objects.new(p['asset'], proto[p['asset']].data)
        o.location = ((p['tx'] + 0.5 + p['dx']) * TILE_M, -(p['ty'] + 0.5 + p['dy']) * TILE_M, 0)
        o.rotation_euler = (0, 0, math.radians(p['rot']))
        if not roof and p.get('layer') == 'wall' and (p['ty'] == H - 1 or p['tx'] == W - 1):
            o.scale.z = 0.3      # cut-away view, like the game's: walls nearest the camera drop low
        coll.objects.link(o)
    cx, cy = W / 2 * TILE_M, -H / 2 * TILE_M
    frame = (max(W, H) + 5) * TILE_M * zoom
    R.stage(center=(cx, cy, 0), ortho=frame, res=size, samples=samples, ground=True)
    s = bpy.context.scene
    s.cycles.use_light_tree = True
    s.cycles.max_bounces = 4
    camo = s.camera
    d = Vector(cam).normalized()
    camo.location = Vector((cx, cy, 1.0)) + d * 120
    camo.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler()
    camo.data.clip_end = 400
    for name in ('lantern', 'rim'):
        bpy.data.objects.remove(bpy.data.objects[name])
    moon = bpy.data.objects['moon']
    moon.data.energy = 1.3
    moon.data.color = mats.rgb('#8fa6d8')[:3]
    moon.data.angle = math.radians(2)
    bg = s.world.node_tree.nodes['Background']
    bg.inputs[0].default_value = mats.rgb('#0a0c12')
    bg.inputs[1].default_value = 0.7
    # inside: a dim warm light per room (a survivor's lantern); outside: one cold street lamp
    room_cells = {}
    for p in layout['pieces']:
        if p['layer'] == 'floor' and not p['asset'].endswith(('_half', '_quarter')):
            room_cells.setdefault(p['asset'], []).append(p)
    lit = []
    rows = layout['plan']
    seen = set()
    for y, row in enumerate(rows):
        for x, ch in enumerate(row):
            if ch in WALLS or (x, y) in seen:
                continue
            cells, todo = [], [(x, y)]
            seen.add((x, y))
            while todo:
                c = todo.pop(); cells.append(c)
                for a, b in DIRS.values():
                    n = (c[0] + a, c[1] + b)
                    if 0 <= n[0] < W and 0 <= n[1] < H and rows[n[1]][n[0]] not in WALLS and n not in seen:
                        seen.add(n); todo.append(n)
            mx = sum(c[0] for c in cells) / len(cells); my = sum(c[1] for c in cells) / len(cells)
            lit.append((mx, my, len(cells)))
    for mx, my, n in lit:
        ld = bpy.data.lights.new('l', 'POINT')
        ld.color = mats.rgb('#ffa860')[:3]
        ld.energy = 70 + 14 * n
        ld.shadow_soft_size = 0.2
        lo = bpy.data.objects.new('l', ld)
        lo.location = ((mx + 0.5) * TILE_M, -(my + 0.5) * TILE_M, 2.0)
        coll.objects.link(lo)
    ld = bpy.data.lights.new('street', 'POINT')
    ld.color = mats.rgb('#9fc4ff')[:3]; ld.energy = 900; ld.shadow_soft_size = 0.2
    lo = bpy.data.objects.new('street', ld)
    lo.location = ((W + 1) * TILE_M, -(H + 1.2) * TILE_M, 4.5)
    coll.objects.link(lo)
    s.view_settings.exposure = 0.9
    R.render(os.path.abspath(out))


def main(argv):
    ap = argparse.ArgumentParser()
    ap.add_argument('spec'); ap.add_argument('--render'); ap.add_argument('--roof', action='store_true')
    ap.add_argument('--samples', type=int, default=24); ap.add_argument('--size', default='1600x1000')
    ap.add_argument('--zoom', type=float, default=1.0)
    a = ap.parse_args(argv)
    spec = json.load(open(a.spec))
    layout = build_layout(spec)
    path = write_layout(layout)
    print(f"{layout['id']}: {len(layout['pieces'])} pieces, {len(layout['assets'])} kinds, rooms {[(r['floor'], r['cells']) for r in layout['rooms']]} -> {os.path.relpath(path, ROOT)}")
    from forge import library
    library.write_registry()
    if a.render:
        Wd, Hd = (int(v) for v in a.size.split('x'))
        render(layout, a.render, a.samples, (Wd, Hd), a.roof, a.zoom)


if __name__ == '__main__':
    main(sys.argv[1:])
