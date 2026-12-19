"""District builder: dress a piece of the real Ashfall map with the environment kit, write the
layout the game can load, and render it in night light.

    /tmp/bpyenv/bin/python scripts/warfare-forge/district.py specs/districts/old_town.json [--render out.png]
        [--samples 32] [--size 1600x1000] [--layout-only]

1. The map comes from the game itself (src/app/warfare/sim/map.ts, bundled with esbuild and run
   with the game's seed), so walls, doors, crates and rubble sit exactly where the sim has them.
2. Every tile picks a kit asset from the district spec: walls auto-tile (straight runs get a full
   wall piece; corners, T-junctions and ends get a post plus arms), ground slabs follow the tile
   type (road, kerbed pavement beside roads, plaza, lot, ruin floor), crates and rubble follow the
   sim, then dressing: street lamps along kerbs, wrecks on roads, junk by walls, debris in lots.
3. The layout goes to library/districts/<id>.json: [{asset, tx, ty, rot, dx, dy}] with rot in
   degrees (counter-clockwise seen from above, 0 = the piece's own west-east axis) and dx, dy a
   sub-tile offset in tiles. Lights list every glowing asset with colour and range.
4. --render builds each asset used once (full procedural shaders) and instances it, then renders
   the district from the game's isometric camera at night.

District spec: see specs/districts/*.json (region, walls, ground, crates, dressing, mood)."""
import argparse
import json
import math
import os
import random
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, '..', '..'))
sys.path.insert(0, HERE)

T_GROUND, T_ROAD, T_WALL, T_RUBBLE, T_PLAZA, T_CRATE, T_FLOOR = range(7)
TILE_M = 2.0
SEED = 20261218   # client/game.ts ASHFALL_SEED


def load_map(seed=SEED):
    """The sim's own Ashfall tiles and safe-zone exit lanes, via esbuild + node (cached per seed in /tmp)."""
    cache = f'/tmp/ashfall-tiles-exits-{seed}.json'
    sim = os.path.join(ROOT, 'src', 'app', 'warfare', 'sim')
    newest = max(os.path.getmtime(os.path.join(sim, f)) for f in ('map.ts', 'props.ts', 'rules.ts', 'houses.ts'))
    if os.path.exists(cache) and os.path.getmtime(cache) > newest:
        return json.load(open(cache))
    bundle = '/tmp/ashfall-props.mjs'
    entry = "export { buildAshfall } from './map'; export { exitLanes } from './props'; export { EXIT_WIDTH, TILE } from './rules';"
    subprocess.run(['npx', '-y', 'esbuild@0.25', '--bundle', '--format=esm', '--platform=node', f'--outfile={bundle}',
                    '--log-level=warning', '--sourcefile=district-entry.ts', '--loader=ts'],
                   input=entry, text=True, check=True, cwd=sim)
    out = subprocess.run(['node', '-e', f"import('{bundle}').then(m=>{{const w=m.buildAshfall({seed}),T=m.TILE;"
                                        "console.log(JSON.stringify({size:w.size,tiles:Array.from(w.tiles),"
                                        "exits:m.exitLanes(w).map(l=>({x0:l.x0/T,y0:l.y0/T,x1:l.x1/T,y1:l.y1/T})),"
                                        "exitWidth:m.EXIT_WIDTH/T}))})"],
                         check=True, capture_output=True, text=True).stdout
    data = json.loads(out)
    json.dump(data, open(cache, 'w'))
    return data


def in_exit_lane(m, x, y, margin=0.5):
    """Is the point (tiles) in a safe-zone gate's lane? Dressing never goes there (sim/rules.ts exit standard)."""
    for l in m.get('exits', []):
        vx, vy = l['x1'] - l['x0'], l['y1'] - l['y0']
        t = max(0.0, min(1.0, ((x - l['x0']) * vx + (y - l['y0']) * vy) / (vx * vx + vy * vy)))
        if math.hypot(x - (l['x0'] + vx * t), y - (l['y0'] + vy * t)) < m['exitWidth'] / 2 + margin:
            return True
    return False


def pick(rand, table):
    """table: {asset: weight} or [asset, ...]."""
    if isinstance(table, str):
        return table
    if isinstance(table, list):
        return rand.choice(table)
    total = sum(table.values())
    r = rand.uniform(0, total)
    for k, w in table.items():
        r -= w
        if r <= 0:
            return k
    return next(iter(table))


def plan(spec, m):
    n, tiles = m['size'], m['tiles']
    x0, y0, w, h = spec['region']
    rand = random.Random(spec.get('seed', 1))

    def at(x, y):
        if x < 0 or y < 0 or x >= n or y >= n:
            return T_WALL
        return tiles[y * n + x]

    def inside(x, y):
        return x0 <= x < x0 + w and y0 <= y < y0 + h

    out, lights = [], []
    walls, ground, dress = spec['walls'], spec['ground'], spec.get('dressing', {})
    used_road = set()

    def put(asset, x, y, rot=0, dx=0.0, dy=0.0, dressing=False):
        # Exit standard: no dressing in a safe-zone gate's lane (ground, walls and crates come from the tiles).
        if dressing and in_exit_lane(m, x + 0.5 + dx, y + 0.5 + dy):
            return False
        out.append({'asset': asset, 'tx': x, 'ty': y, 'rot': rot, 'dx': round(dx, 3), 'dy': round(dy, 3)})
        return True

    for y in range(y0, y0 + h):
        for x in range(x0, x0 + w):
            t = at(x, y)
            # ground under everything that is not a wall
            if t == T_ROAD:
                put(pick(rand, ground['road']), x, y, rand.choice((0, 180)))
            elif t == T_PLAZA:
                put(pick(rand, ground['plaza']), x, y, rand.choice((0, 90, 180, 270)))
            elif t == T_FLOOR or (t == T_CRATE and any(at(x + a, y + b) == T_FLOOR for a, b in ((1, 0), (-1, 0), (0, 1), (0, -1)))):
                put(pick(rand, ground['floor']), x, y, rand.choice((0, 90, 180, 270)))
            elif t in (T_GROUND, T_RUBBLE, T_CRATE):
                road_dir = [r for r, (a, b) in ((0, (0, -1)), (90, (-1, 0)), (180, (0, 1)), (270, (1, 0))) if at(x + a, y + b) == T_ROAD]
                if road_dir and 'kerb' in ground:
                    put(pick(rand, ground['kerb']), x, y, road_dir[0])
                else:
                    put(pick(rand, ground['lot']), x, y, rand.choice((0, 90, 180, 270)))
            else:
                put(pick(rand, ground['floor']), x, y)

            if t == T_WALL:
                e, wv, nn, s = (at(x + 1, y) == T_WALL, at(x - 1, y) == T_WALL, at(x, y - 1) == T_WALL, at(x, y + 1) == T_WALL)
                # a wall tile beside a doorway or a blown-out gap: show the damage
                gap = any(at(x + a, y + b) == T_RUBBLE for a, b in ((1, 0), (-1, 0), (0, 1), (0, -1)))
                if (e and wv) and not (nn or s):
                    put(pick(rand, walls['broken'] if gap or rand.random() < walls.get('broken_rate', 0.2) else walls['straight']), x, y, 0)
                elif (nn and s) and not (e or wv):
                    put(pick(rand, walls['broken'] if gap or rand.random() < walls.get('broken_rate', 0.2) else walls['straight']), x, y, 90)
                else:
                    put(pick(rand, walls['post']), x, y, 0)
                    for ok, rot in ((e, 0), (nn, 90), (wv, 180), (s, 270)):
                        if ok:
                            put(pick(rand, walls['arm_broken'] if rand.random() < walls.get('broken_rate', 0.2) else walls['arm']), x, y, rot)
            elif t == T_CRATE:
                put(pick(rand, spec['crates']), x, y, rand.choice((0, 90)) + rand.uniform(-12, 12))
            elif t == T_RUBBLE:
                put(pick(rand, spec.get('rubble', 'rubble_heap')), x, y, rand.uniform(0, 360))

            # dressing
            if t == T_ROAD and (x, y) not in used_road:
                if rand.random() < dress.get('wreck_rate', 0.0):
                    horiz = at(x + 1, y) == T_ROAD and at(x - 1, y) == T_ROAD and at(x, y - 1) != T_ROAD
                    if horiz and at(x + 1, y) == T_ROAD and (x + 1, y) not in used_road:
                        if put(pick(rand, dress['wrecks']), x, y, rand.uniform(-14, 14), dx=0.5, dressing=True):
                            used_road |= {(x, y), (x + 1, y)}
                    elif at(x, y + 1) == T_ROAD and (x, y + 1) not in used_road:
                        if put(pick(rand, dress['wrecks']), x, y, 90 + rand.uniform(-14, 14), dy=0.5, dressing=True):
                            used_road |= {(x, y), (x, y + 1)}
                elif rand.random() < dress.get('road_junk_rate', 0.0):
                    put(pick(rand, dress['road_junk']), x, y, rand.uniform(0, 360), dx=rand.uniform(-0.25, 0.25), dy=rand.uniform(-0.25, 0.25), dressing=True)
            if t in (T_GROUND,):
                near_road = [(a, b) for a, b in ((0, -1), (-1, 0), (0, 1), (1, 0)) if at(x + a, y + b) == T_ROAD]
                near_wall = any(at(x + a, y + b) == T_WALL for a, b in ((0, -1), (-1, 0), (0, 1), (1, 0)))
                lamp_every = dress.get('lamp_every', 0)
                if near_road and lamp_every and (x * 7 + y * 13) % lamp_every == 0:
                    a, b = near_road[0]
                    rot = {(0, -1): 90, (-1, 0): 180, (0, 1): 270, (1, 0): 0}[(a, b)]
                    lamp = pick(rand, dress['lamps'])
                    if put(lamp, x, y, rot, dx=a * 0.32, dy=b * 0.32, dressing=True):
                        lights.append((lamp, x + a * 0.32, y + b * 0.32, rot))
                elif near_wall and rand.random() < dress.get('wall_junk_rate', 0.0):
                    put(pick(rand, dress['wall_junk']), x, y, rand.choice((0, 90, 180, 270)) + rand.uniform(-10, 10),
                        dx=rand.uniform(-0.2, 0.2), dy=rand.uniform(-0.2, 0.2), dressing=True)
                elif rand.random() < dress.get('lot_debris_rate', 0.0):
                    put(pick(rand, dress['lot_debris']), x, y, rand.uniform(0, 360), dressing=True)
            if t == T_FLOOR and rand.random() < dress.get('floor_debris_rate', 0.0):
                put(pick(rand, dress['floor_debris']), x, y, rand.uniform(0, 360), dressing=True)
            if t == T_PLAZA and dress.get('braziers'):
                edge = any(at(x + a, y + b) != T_PLAZA for a, b in ((0, -1), (-1, 0), (0, 1), (1, 0)))
                if edge and (x * 5 + y * 3) % dress['braziers'] == 0:
                    if put('brazier', x, y, 0, dressing=True):
                        lights.append(('brazier', x, y, 0))
    return out, lights


def light_specs(layout_lights):
    from forge import library
    out = []
    for asset, x, y, rot in layout_lights:
        L = library.resolve(asset).get('light')
        if not L:
            continue
        ax, ay, az = L['at']
        r = math.radians(rot)
        # piece-local X/Y (metres) -> map tiles; map y grows south, Blender Y grows north
        lx = (ax * math.cos(r) - ay * math.sin(r)) / TILE_M
        ly = -(ax * math.sin(r) + ay * math.cos(r)) / TILE_M
        out.append({'asset': asset, 'tx': round(x + 0.5 + lx, 3), 'ty': round(y + 0.5 + ly, 3), 'h': az / TILE_M,
                    'color': L['color'], 'range': L['range'] / TILE_M})
    return out


def render(spec, layout, lights, out, samples, size, zoom=None):
    import bpy
    from mathutils import Vector
    from forge import env, library, render as R, util, mats
    util.reset()
    proto = {}
    hidden = bpy.data.collections.new('kit')
    bpy.context.scene.collection.children.link(hidden)
    hidden.hide_render = True
    for asset in sorted({p['asset'] for p in layout}):
        parts = env.make_parts(library.resolve(asset))
        bpy.context.view_layer.update()
        objs = [o for v in parts.values() for o in v]
        ob = util.join(objs, asset)
        for c in ob.users_collection:
            c.objects.unlink(ob)
        hidden.objects.link(ob)
        proto[asset] = ob
    coll = bpy.data.collections.new('district')
    bpy.context.scene.collection.children.link(coll)
    for p in layout:
        src = proto[p['asset']]
        o = bpy.data.objects.new(p['asset'], src.data)
        o.location = ((p['tx'] + 0.5 + p['dx']) * TILE_M, -(p['ty'] + 0.5 + p['dy']) * TILE_M, 0)
        o.rotation_euler = (0, 0, math.radians(p['rot']))
        coll.objects.link(o)
    x0, y0, w, h = spec['region']
    cx, cy = (x0 + w / 2) * TILE_M, -(y0 + h / 2) * TILE_M
    frame = spec.get('frame', max(w, h) * TILE_M * 0.95)
    if zoom:   # tx, ty, width in tiles: e.g. the game's own view is about 24 tiles across
        cx, cy, frame = zoom[0] * TILE_M, -zoom[1] * TILE_M, zoom[2] * TILE_M
    mood = spec.get('mood', {})
    W, H = size
    R.stage(center=(cx, cy, 0), ortho=frame, res=(W, H), samples=samples, ground=True)
    s = bpy.context.scene
    s.cycles.use_light_tree = True
    s.cycles.max_bounces = 4
    cam = s.camera
    d = Vector(mood.get('camera', (1, -1, 0.82))).normalized()      # the game's CAM_DIR, Blender axes
    cam.location = Vector((cx, cy, 0)) + d * 120
    cam.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler()
    cam.data.clip_end = 400
    # mood: moon, sky, and drop the preview stage's lantern/rim (the district brings its own lights)
    for name in ('lantern', 'rim'):
        bpy.data.objects.remove(bpy.data.objects[name])
    moon = bpy.data.objects['moon']
    moon.data.energy = mood.get('moon', 0.55)
    moon.data.color = mats.rgb(mood.get('moon_color', '#8fa6d8'))[:3]
    moon.data.angle = math.radians(2)
    bg = s.world.node_tree.nodes['Background']
    bg.inputs[0].default_value = mats.rgb(mood.get('sky', '#0a0c12'))
    bg.inputs[1].default_value = mood.get('sky_strength', 0.6)
    for L in lights:
        ld = bpy.data.lights.new('l', 'POINT')
        ld.color = mats.rgb(L['color'])[:3]
        ld.energy = mood.get('lamp_watts', 260) * (L['range'] / 4.5) ** 2 * 0.5
        ld.shadow_soft_size = 0.15
        lo = bpy.data.objects.new('l', ld)
        lo.location = (L['tx'] * TILE_M, -L['ty'] * TILE_M, L['h'] * TILE_M - 0.1)
        coll.objects.link(lo)
    if mood.get('exposure') is not None:
        s.view_settings.exposure = mood['exposure']
    R.render(os.path.abspath(out))


def main(argv):
    ap = argparse.ArgumentParser()
    ap.add_argument('spec'); ap.add_argument('--render'); ap.add_argument('--samples', type=int, default=32)
    ap.add_argument('--size', default='1600x1000'); ap.add_argument('--layout-only', action='store_true')
    ap.add_argument('--zoom', help='tx,ty,tiles_across: frame a part of the district (game view is ~24 tiles)')
    a = ap.parse_args(argv)
    spec = json.load(open(a.spec))
    m = load_map(spec.get('map_seed', SEED))
    layout, raw_lights = plan(spec, m)
    lights = light_specs(raw_lights)
    out_dir = os.path.join(HERE, 'library', 'districts')
    os.makedirs(out_dir, exist_ok=True)
    path = os.path.join(out_dir, spec['id'] + '.json')
    with open(path, 'w') as f:
        json.dump({'id': spec['id'], 'about': spec.get('about', ''), 'region': spec['region'], 'tile_m': TILE_M,
                   'assets': sorted({p['asset'] for p in layout}), 'pieces': layout, 'lights': lights,
                   'mood': spec.get('mood', {})}, f, separators=(',', ':'))
    print(f"{spec['id']}: {len(layout)} pieces, {len(lights)} lights, {len({p['asset'] for p in layout})} kinds -> {os.path.relpath(path, ROOT)}")
    if a.render and not a.layout_only:
        W, H = (int(v) for v in a.size.split('x'))
        render(spec, layout, lights, a.render, a.samples, (W, H), [float(v) for v in a.zoom.split(',')] if a.zoom else None)


if __name__ == '__main__':
    main(sys.argv[1:])
