#!/usr/bin/env python3
"""
lay_out.py: stands a place up in Unreal from the files export-game.mjs, models.mjs and surfaces.py wrote, and takes a picture.

  python3 lay_out.py prep <data folder>      outside Unreal; needs Pillow and numpy. Writes <data>/ue/
  then, inside the project (headless):
  REALMS=<data folder> STEP=import,place,shoot SHOT=<picture.png> \
    UnrealEditor-Cmd <EclipseRealms.uproject> -run=pythonscript -script=<this file> -AllowCommandletRendering -unattended

STEP is any of import (pictures, materials, and the models whose files changed), materials, place (the level) and shoot (the
picture), so a change of light or camera does not import anything again.
"""
import json, math, os, struct, sys

LAND, CX, CY, REACH = 'ember-isle', 1800, 1400, 6000   # the place, its middle (cm), how far round it is built
WINDOW = 11200                                         # cm: the ground sheet, 140 tiles
TILE = 80
LIT_SCALE = 1.0
GROUNDS = ['grass', 'mud', 'gravel', 'cobble', 'flags', 'rubble', 'planks', 'water']
OF = {'grass': 0, 'flowers': 0, 'moss': 0, 'canopy': 0, 'dirt': 1, 'mire': 1, 'ember': 1, 'sand': 2, 'cobble': 3, 'vinewall': 3, 'flagstone': 4, 'wetstone': 4,
      'wall': 4, 'drownwall': 4, 'rock': 5, 'cave': 5, 'plank': 6, 'boardwalk': 6, 'rug': 6, 'bark': 6, 'water': 7, 'blackwater': 7}
WILD = {'grass': .43, 'flowers': .4, 'moss': .45, 'dirt': .35, 'cobble': .3, 'flagstone': .35, 'sand': .2}  # ground.ts


def name_of(mesh, tint):
    return mesh + ('_' + tint[1:] if tint and mesh.startswith('rock_') else '')


# ------------------------------------------------------------------------------------------------ outside Unreal
def read_glb(path):
    b = open(path, 'rb').read()
    n = struct.unpack('<I', b[12:16])[0]
    return json.loads(b[20:20 + n]), bytearray(b[28 + n:])


def write_glb(path, j, data):
    while len(data) % 4:
        data.append(0)
    j['buffers'] = [{'byteLength': len(data)}]
    t = json.dumps(j).encode()
    t += b' ' * (-len(t) % 4)
    b = struct.pack('<4sII', b'glTF', 2, 28 + len(t) + len(data)) + struct.pack('<I4s', len(t), b'JSON') + t + struct.pack('<I4s', len(data), b'BIN\0') + data
    if not os.path.exists(path) or open(path, 'rb').read() != b:  # an untouched file keeps its date, and Unreal keeps its model
        with open(path, 'wb') as f:
            f.write(b)


def prep(root):
    import numpy as np
    from PIL import Image, ImageFilter
    here = os.path.dirname(os.path.abspath(__file__))
    out = os.path.join(root, 'ue')
    for d in ('tex', 'glb'):
        os.makedirs(os.path.join(out, d), exist_ok=True)
    lin = lambda c: np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4)
    hexlin = lambda h: [float(lin(np.float64(int(h[i:i + 2], 16) / 255))) for i in (1, 3, 5)]

    def relief(path):
        d = np.asarray(Image.open(path)).astype(np.float32)
        d = d if d.ndim == 2 else d[..., 0]
        lo, hi = np.percentile(d, [1, 99])
        return np.asarray(Image.fromarray(np.clip((d - lo) / (hi - lo), 0, 1)).resize((2048, 2048), Image.BILINEAR))

    # Pictures: each scan brought to the brightness and colour the game's own sheets have.
    for src, pre in (('warfare-world', ''), ('realms3d', 'wall_')):
        for s in json.load(open(os.path.join(here, '..', src, 'surfaces.json')))['surfaces']:
            p = f'{root}/surfaces/{pre}{s["name"]}_color.jpg'
            if os.path.exists(f'{out}/tex/T_{pre}{s["name"]}_M.png') or not os.path.exists(p) or (not pre and s['name'] not in GROUNDS + ['leaves']):
                continue
            to = f'{out}/tex/T_{pre}{s["name"]}'
            a = np.asarray(Image.open(p).convert('RGB').resize((2048, 2048)), np.float32) / 255
            g = a.mean(2, keepdims=True)
            a = (g + (a - g) * s['sat']) * np.array(s.get('tint', [1, 1, 1]), np.float32)
            a = a * s['level'] / a.mean()
            if 'contrast' in s:
                a = s['level'] + (a - s['level']) * s['contrast']
            # Alpha carries relief, for blending one ground into the next.
            h = np.clip(.5 + (g - g.mean()) / (4 * g.std()), 0, 1)
            if not pre and os.path.exists(f'{root}/heights/{s["id"]}.png'):
                h = relief(f'{root}/heights/{s["id"]}.png')[..., None]
            Image.fromarray((np.clip(np.concatenate([a, h], 2), 0, 1) * 255).astype(np.uint8), 'RGBA').save(to + '_C.png')
            for k, n in (('normal', 'N'), ('arm', 'M')):
                Image.open(f'{root}/surfaces/{pre}{s["name"]}_{k}.jpg').convert('RGB').resize((2048, 2048)).save(f'{to}_{n}.png')

    def save(a, n):
        im, to = Image.fromarray((np.clip(a, 0, 1) * 255).astype(np.uint8), 'RGBA'), f'{out}/tex/{n}.png'
        if not os.path.exists(to) or (np.asarray(Image.open(to)) != np.asarray(im)).any():
            im.save(to)

    # Ground: which of eight lies where, 2048 px over the window, edges torn by noise.
    land = json.load(open(f'{root}/lands/{LAND}.json'))
    (c0, r0), (w, h) = land['origin'], land['size']
    names = land['grounds']
    flat = np.concatenate([np.full(n, i, np.int32) for i, n in zip(land['ground'][::2], land['ground'][1::2])]).reshape(h, w)
    # Boards on the ground become real bridges: under them goes what lies beside them.
    spans = bridges(flat, names, c0, r0)
    for c, r, w1, h1 in spans:
        for y in range(r, r + h1):
            flat[y, c:c + w1] = flat[y, c - 1]
    N, rng = 2048, np.random.default_rng(7)

    def noise(cells):
        im = Image.fromarray(rng.random((cells + 3, cells + 3)).astype(np.float32))
        k = N / cells
        return np.asarray(im.resize((int((cells + 3) * k), int((cells + 3) * k)), Image.BICUBIC))[int(k):int(k) + N, int(k):int(k) + N]
    px = (np.arange(N) + .5) / N * WINDOW
    X, Y = np.meshgrid(CX - WINDOW / 2 + px, CY - WINDOW / 2 + px)
    tiles = WINDOW / TILE
    warp = lambda: (noise(int(tiles / 6)) - .5) * 1.7 + (noise(int(tiles / 2)) - .5) * .9 + (noise(int(tiles / .6)) - .5) * .5
    qx, qy = X / TILE - c0 - .5 + warp(), Y / TILE - r0 - .5 + warp()
    ix, iy = np.floor(qx).astype(int), np.floor(qy).astype(int)
    step = lambda t: (lambda u: u * u * (3 - 2 * u))(np.clip((t - .12) / .76, 0, 1))
    fx, fy = step(qx - ix), step(qy - iy)
    kind = np.array([OF.get(n, 1) for n in names])
    wild = np.array([WILD.get(n, .1) for n in names], np.float32)
    W, creep = np.zeros((N, N, 8), np.float32), np.zeros((N, N), np.float32)
    yy, xx = np.mgrid[0:N, 0:N]
    for dx in (0, 1):
        for dy in (0, 1):
            g = flat[np.clip(iy + dy, 0, h - 1), np.clip(ix + dx, 0, w - 1)]
            k = (fx if dx else 1 - fx) * (fy if dy else 1 - fy)
            np.add.at(W, (yy, xx, kind[g]), k)
            creep += k * wild[g]
    big = noise(int(tiles / 9)) * .4 + noise(int(tiles / 3)) * .35 + noise(int(tiles / 1)) * .25
    cover = np.clip((big - (1 - creep) + .1) / .19, 0, 1)
    tone = noise(int(tiles / 14)) * .55 + noise(int(tiles / 4)) * .45
    # How near the water is, for banks that are wet and bare before the grass begins.
    near = np.asarray(Image.fromarray(W[..., 7] * 255).convert('L').filter(ImageFilter.GaussianBlur(N / WINDOW * 55)), np.float32) / 255
    near = np.clip(near * 1.6 + (noise(int(tiles / 1)) - .5) * .5 * (near > .02), 0, 1)
    bare = np.clip((near - .12) / .35, 0, 1) * (1 - W[..., 7])
    W[..., 1] += bare * W[..., 0]
    W[..., 0] *= 1 - bare
    # Where cobbles are broken out, mud and rubble show; drawn from a seed of its own, so nothing else moves.
    keep, rng = rng, np.random.default_rng(23)
    worn = noise(int(tiles / 2.2)) * .5 + noise(int(tiles / .7)) * .5
    gone = np.clip((worn - np.quantile(worn, .84)) / .035, 0, 1) * W[..., 3] * .95
    rng = keep
    W[..., 3] -= gone
    W[..., 1] += gone * .65
    W[..., 5] += gone * .35
    shady = [(p[0], p[1]) for s in scene_of(root)['sets'] if s['mesh'].startswith('tree') for p in s['at']]
    bare, strewn, pools = field(X, Y, shady)
    bare = np.maximum(bare * .92, np.clip(pools * 1.6, 0, 1)) * W[..., 0]
    W[..., 0] -= bare
    W[..., 1] += bare
    save(W[..., :4], 'T_ground_A')
    save(W[..., 4:], 'T_ground_B')
    save(np.dstack([cover, tone, noise(int(tiles / 2)), near]), 'T_ground_C')
    dry = np.clip((rough(X, Y, 420, 16) * .6 + rough(X, Y, 120, 17) * .4 - .3) / .4, 0, 1)
    save(np.dstack([strewn, pools, dry, np.clip((Y - 2440) / 200, 0, 1)]), 'T_ground_D')

    sheet(f'{out}/glb/G_sheet.glb', W, near, noise(int(tiles / 3)) - .5, relief, root, here)
    for i, m in json.load(open(f'{out}/scans.json')).items() if os.path.exists(f'{out}/scans.json') else ():
        for k in 'CNM':
            to = f'{out}/tex/S_{i}_{k}.png'
            if m.get(k) and not os.path.exists(to) and m['scan'] not in ('moss_01', 'grass_medium_01', 'grass_medium_02', 'fern_02') and 'glass' not in i:
                im, big = Image.open(f'{root}/scans/{m["scan"]}/{m[k]}').convert('RGB'), 1024 if m['scan'].startswith(('jug', 'wooden_bowl', 'wicker', 'namaq', 'ceramic')) else 2048
                if k == 'C' and os.path.exists(f'{root}/scans/{m["scan"]}/alpha.png'):
                    im.putalpha(Image.open(f'{root}/scans/{m["scan"]}/alpha.png').convert('L').resize(im.size))
                im.resize((big, big)).save(to)

    # Models: the built ones carry their dye in two spare UV sets (a dye goes past 1, a vertex colour in Unreal cannot).
    scene = scene_of(root)
    sets, lights = {}, []
    for s in scene['sets']:
        at = [p for p in s['at'] if math.hypot(p[0] - CX, p[1] - CY) < REACH]
        if at:
            sets.setdefault(name_of(s['mesh'], s.get('tint')), {'src': s['mesh'], 'tint': s.get('tint'), 'at': []})['at'] += at
    for extra in ('grass_a', 'grass_d', 'grass_e', 'straw_a', 'straw_b', 'fern_a', 'fern_b', 'shrub_a', 'shrub_b', 'shrub_d', 'branches', 'rock_f', 'rock_g'):
        sets.setdefault(extra, {'src': extra, 'tint': '#7e8da2' if extra.startswith('rock') else None, 'at': []})
    sow(land, flat, names, sets)
    if os.path.exists(f'{out}/scans.json'):
        for old, new in SWAP.items():
            for k in [k for k in sets if k == old or (old.startswith('rock') and k.startswith(old + '_'))]:
                sets.setdefault('S_' + new, {'src': None, 'tint': None, 'at': []})['at'] += sets.pop(k)['at']
        dress(sets)
        bank(sets)
    for i, (c, r, w1, h1) in enumerate(spans):
        build_bridge(f'{out}/glb/B_bridge_{i}.glb', w1 * TILE / 100, h1 * TILE / 100)
        sets[f'B_bridge_{i}'] = {'src': None, 'tint': None, 'at': [[(c + c0 + w1 / 2) * TILE, (r + r0 + h1 / 2) * TILE, 0, 0, 1, 1]]}
    for name, s in sets.items():
        if not s['src']:
            continue
        if s['src'].startswith('B_'):
            j, data = read_glb(f'{root}/built/{s["src"]}.glb')
            acc, views = j['accessors'], j['bufferViews']

            def arr(i, n, t='<f4'):
                v = views[acc[i]['bufferView']]
                o = v.get('byteOffset', 0) + acc[i].get('byteOffset', 0)
                return np.frombuffer(bytes(data[o:o + acc[i]['count'] * n * np.dtype(t).itemsize]), t).reshape(-1, n)
            prims = j['meshes'][0]['primitives']
            at = prims[0]['attributes']
            pos, nor, col = arr(at['POSITION'], 3), arr(at['NORMAL'], 3), arr(at['COLOR_0'], 3)
            if name.startswith('B_stall'):  # the awnings sag a hand's breadth in flat quads, which lamps at their own height pick out as patches: draw them taut
                own = np.unique(np.concatenate([arr(p['indices'], 1, {5123: '<u2', 5125: '<u4'}[acc[p['indices']]['componentType']]).ravel() for p in prims if j['materials'][p['material']]['name'] == 'cloth']))
                own = own[(pos[own, 1] > 2.6) & (nor[own, 1] > .7)]
                pos, nor = pos.copy(), nor.copy()
                lo, hi = pos[own[pos[own, 2].argmax()]], pos[own[pos[own, 2].argmin()]]
                fall = (lo[1] - hi[1]) / (lo[2] - hi[2])
                pos[own, 1] = hi[1] + fall * (pos[own, 2] - hi[2])
                nor[own] = np.array([0, 1, -fall]) / math.hypot(1, fall)
                for what, v in (('POSITION', pos), ('NORMAL', nor)):
                    o = views[acc[at[what]]['bufferView']].get('byteOffset', 0) + acc[at[what]].get('byteOffset', 0)
                    data[o:o + v.size * 4] = v.astype('<f4').tobytes()
            if name in ('B_waystone', 'B_beacon'):  # each pane is one rune: its own unit square
                o = views[acc[at['TEXCOORD_0']]['bufferView']].get('byteOffset', 0) + acc[at['TEXCOORD_0']].get('byteOffset', 0)
                uv = arr(at['TEXCOORD_0'], 2).copy()
                for p in prims:
                    if j['materials'][p['material']]['name'] == 'plaster_lit':
                        for i, q in enumerate(np.unique(arr(p['indices'], 1, {5123: '<u2', 5125: '<u4'}[acc[p['indices']]['componentType']]).ravel()).reshape(-1, 4)):
                            uv[q] = np.array([[.01, .99], [.99, .99], [.99, .01], [.01, .01]]) + [i, 0]
                data[o:o + uv.size * 4] = uv.astype('<f4').tobytes()
            if name.startswith('B_stall'):
                col = col.copy()
                col[own] *= 1.05
            if name.startswith(('B_ruin', 'B_grave', 'B_pillar')):  # no lamp reaches them: paler stone, and brown earth on the graves
                own = np.unique(np.concatenate([np.zeros(0, int)] + [arr(p['indices'], 1, {5123: '<u2', 5125: '<u4'}[acc[p['indices']]['componentType']]).ravel() for p in prims if j['materials'][p['material']]['name'] == 'fieldstone']))
                col = col * 1.9
                col[own] *= (.42, .33, .25)
            if name == 'B_lamp':  # soot: the frame stands a hand from its own flame and would burn white
                col = col.copy()
                own = np.unique(np.concatenate([arr(p['indices'], 1, {5123: '<u2', 5125: '<u4'}[acc[p['indices']]['componentType']]).ravel() for p in prims if j['materials'][p['material']]['name'] == 'iron']))
                col[own] *= .25
            extra = []
            for a in (np.stack([col[:, 0], col[:, 1]], 1), np.stack([col[:, 2], np.zeros(len(col))], 1)):
                while len(data) % 4:
                    data.append(0)
                views.append({'buffer': 0, 'byteOffset': len(data), 'byteLength': a.size * 4})
                acc.append({'bufferView': len(views) - 1, 'componentType': 5126, 'count': len(a), 'type': 'VEC2'})
                extra.append(len(acc) - 1)
                data += a.astype('<f4').tobytes()
            for p in prims:
                p['attributes'] = {**{k: v for k, v in p['attributes'].items() if k != 'COLOR_0'}, 'TEXCOORD_1': extra[0], 'TEXCOORD_2': extra[1]}
                if j['materials'][p['material']]['name'] == 'plaster_lit':
                    t = {5123: '<u2', 5125: '<u4'}[acc[p['indices']]['componentType']]
                    lights += glow(name, pos, nor, col, arr(p['indices'], 1, t).ravel(), s['at'])
            write_glb(f'{out}/glb/{name}.glb', j, data)
        else:
            j, data = read_glb(f'{root}/models/props/{s["src"]}.glb')
            for m in j['materials']:
                pbr = m.setdefault('pbrMetallicRoughness', {})
                f = pbr.get('baseColorFactor', [1, 1, 1, 1])
                k = 1.5 if m.get('name') == 'bark' else 2.1 if m.get('name') == 'leaf' else 1.6 if s['src'].startswith('rock_') else 4 if s['src'].startswith('grass') else 1.9 if s['src'].startswith('fern') else 1
                t = hexlin(s['tint']) if s['tint'] else [1, 1, 1]
                pbr['baseColorFactor'] = [f[i] * k * t[i] for i in range(3)] + [1]
                if m.get('alphaMode') in ('BLEND', 'MASK'):
                    m['alphaMode'], m['alphaCutoff'] = 'MASK', .35
            write_glb(f'{out}/glb/{name}.glb', j, data)
    json.dump({'sets': sets, 'lights': lights}, open(f'{out}/layout.json', 'w'))
    print(len(sets), 'models,', sum(len(s['at']) for s in sets.values()), 'places,', len(lights), 'lights')


# The browser's small copies, and the whole scans that stand in for them here.
SWAP = {'barrel': 'wine_barrel_01', 'crate': 'wooden_crate_02', 'firepit': 'stone_fire_pit', 'rock_b': 'rock_moss_set_01_rock01', 'rock_c': 'rock_moss_set_01_rock03', 'rock_d': 'rock_moss_set_01_rock04',
        'rock_e': 'rock_moss_set_01_rock05', 'rock_f': 'rock_moss_set_02_rock08', 'rock_g': 'rock_moss_set_02_rock12'}


def dress(sets):
    """What people leave about: goods on the counters, buckets by doors, firewood by the hearth, weeds where nobody treads."""
    import random
    rng = random.Random(11)

    def put(name, x, y, z=0., yaw=None, s=1., pitch=0., roll=0.):
        sets.setdefault(name, {'src': None if name.startswith('S_') else name, 'tint': None, 'at': []})['at'].append([x, y, z, rng.random() * 360 if yaw is None else yaw, s, s, pitch, roll])
    shelf = {'pots': ('jug_01', 'ceramic_pot', 'wooden_bowl_01'), 'bread': ('wicker_basket_01', 'wooden_bowl_01', 'wicker_basket_02'), 'fish': ('wicker_basket_01', 'wooden_bowl_01', 'wooden_bucket_02'),
             'tools': ('wicker_basket_02', 'wooden_lantern_01', 'jug_01'), 'books': ('wooden_lantern_01', 'wicker_basket_02', 'jug_01')}
    weeds = ('S_nettle_plant_tall_a', 'S_nettle_plant_tall_b', 'S_nettle_plant_medium_a', 'S_weed_plant_02_a', 'S_weed_plant_02_b', 'S_dandelion_01_a', 'S_dandelion_01_b')

    def fringe(x0, y0, x1, y1, every=16):
        n = int(math.hypot(x1 - x0, y1 - y0) / every)
        for i in range(n):
            t = (i + rng.random()) / n
            if rng.random() < .75:
                k = rng.choice(weeds)
                put(k, x0 + (x1 - x0) * t + rng.uniform(-9, 9), y0 + (y1 - y0) * t + rng.uniform(-9, 9), 0, None, rng.uniform(1.6, 3.2) if 'nettle' in k else rng.uniform(1, 1.7))
    for name in list(sets):
        for x, y, z, *_ in list(sets[name]['at']):
            if name.startswith('B_stall'):
                _, _, w, _, goods, _ = name.split('_')
                half = int(w) * 40
                if goods == 'pots':
                    n = int(w) * 2
                    for i in range(n):
                        k = ('jug_01', 'wooden_bowl_01', 'ceramic_pot', 'jug_01')[(i * 3 + rng.randrange(2)) % 4]
                        put('S_' + k, x + (i - (n - 1) / 2) * half * 1.7 / n + rng.uniform(-3, 3), y + 8 + rng.uniform(-9, 9), 112.5, None, rng.uniform(.5, .62) if k == 'ceramic_pot' else rng.uniform(1, 1.35))
                for i, k in enumerate(shelf[goods]):
                    put('S_' + k, x + (i - 1) * half * .62 + rng.uniform(-8, 8), y - 36 + rng.uniform(-4, 4), 112.5, None, .8 if k in ('ceramic_pot', 'wooden_bucket_02') else 1.1)
                side = rng.choice((-1, 1))
                put('S_wooden_crate_02', x + side * (half - 50), y - 92, 0, 88 + rng.uniform(-6, 6))
                put('S_wooden_crate_01', x + side * (half - 46), y - 90, 46.5, rng.uniform(-14, 14))
                put(rng.choice(('S_wooden_barrels_01_barrel01', 'S_wooden_barrels_01_barrel02', 'S_wine_barrel_01')), x - side * (half + 44), y - 30 + rng.uniform(-12, 12))
                put(rng.choice(('S_wooden_bucket_01', 'S_wooden_bucket_02', 'S_wicker_basket_02')), x - side * (half + 30), y + 42 + rng.uniform(-6, 6))
                fringe(x - half, y - 125, x + half, y - 125, 22)
            elif name.startswith('B_house'):
                half = 230 if name.startswith('B_house_5') else 190
                side = rng.choice((-1, 1))
                put('S_wooden_bucket_01', x + side * 92, y + 62)
                put('S_wooden_stool_01', x - side * 118, y + 74)
                put('S_wine_barrel_01', x + side * (half - 30), y + 62)
                put('S_wooden_barrels_01_barrel01', x + half + 52, y - 60), put('S_wooden_crate_02', x + half + 50, y - 165, 0, rng.uniform(-8, 8))
                put('S_wooden_broom', x - side * 76, y + 40, 1, 0, 1, 0, -9)
                fringe(x - half, y + 22, x - 75, y + 22), fringe(x + 75, y + 22, x + half, y + 22), fringe(x + half + 14, y + 10, x + half + 14, y - 310)
            elif name == 'S_stone_fire_pit':
                for i in range(7):
                    put('log', x + 128 + (i % 4 + (i > 3) * .5) * 17, y + 62 + rng.uniform(-3, 3), 0 if i < 4 else 14, 88 + rng.uniform(-5, 5), .155)
                put('S_wooden_bucket_02', x - 118, y + 70), put('S_wooden_stool_01', x - 130, y - 34), put('S_wooden_stool_01', x + 20, y + 135)
            elif name == 'B_fountain':
                for i in range(46):
                    a = i / 46 * 6.283 + rng.uniform(-.05, .05)
                    if rng.random() < .5:
                        put(rng.choice(weeds[2:]), x + math.cos(a) * 203, y + math.sin(a) * 203, 0, None, rng.uniform(.9, 1.6))
                put('S_wooden_bucket_01', x + 150, y + 165)
            elif name in ('B_waystone', 'B_beacon', 'B_forge'):
                for i in range(20):
                    a = rng.random() * 6.283
                    put(rng.choice(weeds), x + math.cos(a) * 160, y + math.sin(a) * 150, 0, None, rng.uniform(1, 2))
            elif name == 'B_fence_3':
                fringe(x - 120, y, x + 120, y, 14)
            elif name == 'B_lamp':
                fringe(x - 18, y + 16, x + 18, y + 16, 9)
    for i in range(260):  # loose stones in the square's joints
        a, d = rng.random() * 6.283, math.sqrt(rng.random()) * 800
        put('S_namaqualand_stones_01_' + rng.choice('abcde'), 1760 + math.cos(a) * d * 1.1, 1200 + math.sin(a) * d * .9, -.5, None, rng.uniform(.5, 1.1))


# Beyond the river, in groups along the path (which runs south at x 1680 to 1920, then bends west past y 3600). Place, yaw, size, pitch, roll.
# The eye looks from the south-east and above: what is tall stands west of the path or well east of it, never just before a fight.
BANK = {
    # a chapel's corner; its arch looks at the eye, and the fire somebody left burns beyond it
    'B_arch': [(1440, 2880, 0, -45, .95)], 'B_ivy_arch': [(1440, 2880, 0, -45, .95)],
    'B_ruin_0': [(985, 3190, -6, 93, 1.05), (1330, 3900, -10, 24, .95)], 'B_ruin_1': [(1005, 2905, -4, 88, 1.1), (2560, 3330, -14, -38, .9)], 'B_ruin_2': [(1070, 2660, -4, 47, 1.05), (1150, 4120, -4, 78, 1.1)],
    'B_ivy_ruin': [(1070, 2660, -4, 47, 1.05), (1150, 4120, -4, 78, 1.1)],
    'B_pillar_1': [(1190, 3390, -12, 20, .8, 4, -5), (1985, 4130, -6, 10, .85, -5, 3)], 'B_pillar_0': [(1135, 2990, 34, 74, .7, 0, 88)], 'B_pillar_2': [(1385, 4240, -5, 30, .8, 2, 3)],
    'B_embers': [(1300, 2765, 1, 0)], 'B_embers_cold': [(1500, 3690, 1, 120, .85)],
    'log': [(1185, 2790, 2, 104, .55), (1475, 3150, 3, -12, .5), (2270, 3270, 4, 24, .8), (2075, 3890, 4, -52, .75)],
    # graves, east and farther on; they look south-east, as the chapel did
    'B_tomb_0': [(2090, 2800, -3, -24, 1.1, 7, 4), (2350, 3030, -6, -30, 1.1, 8, 8), (1290, 3650, -4, -38, 1.1, 8, 7)],
    'B_tomb_1': [(2235, 2775, -2, -32, 1.1, -5, -7), (2490, 3010, -4, -20, 1.05, 4, -9)],
    'B_tomb_2': [(2385, 2850, -5, -36, 1.1, -7, 5), (1180, 3780, -6, -28, 1.1, 6, 10)],
    'B_tomb_3': [(2075, 2985, -4, -33, 1.1, 5, 3), (1425, 3750, -4, -18, 1.05, -6, -4)],
    'B_tomb_4': [(2210, 2990, -3, -27, 1.15, 4, -8)],
    'B_cross_0': [(2310, 2690, -4, 14, 1, 0, 8), (1385, 3590, -4, -18, 1, 5, -9)], 'B_cross_1': [(2145, 3165, -4, -12, 1, -4, 6), (2475, 2800, -6, -22, .95, 0, -12)],
    'B_fence_rot': [(1985, 2700, -2, 86), (1992, 2975, -2, 94), (1600, 3330, -2, 82), (1612, 3590, -3, 97), (2010, 3640, -3, 84)], 'B_fence_3': [(2000, 3335, -14, 88, 1, 0, 9)],
    'B_cart_broken': [(2150, 3520, 0, 12)], 'B_sacks': [(2150, 3520, 0, 12)],
    'B_ribs': [(1540, 3040, 0, 205, 1.1), (2235, 3390, 0, 178, 1.1), (1455, 4010, 0, 232, 1.1)], 'B_skull': [(1330, 3060, 0, -20, 1.2), (1965, 3115, 0, -62, 1.2), (1640, 3160, 0, -35, 1.15), (1560, 3780, 0, -50, 1.2)], 'B_bones': [(2420, 3190, 0, 40), (1115, 3110, 0, 0, .9)],
    'S_tree_stump_01': [(1560, 3235, -4, 40, .8), (2590, 2890, -4, 200, .9), (2125, 3085, -4, 90, .9)], 'S_root_cluster_01': [(1160, 2700, -6, 130, .8)],
    'B_signpost': [(1975, 3800, -3, 30, 1, 0, 7)],
}
BANK['B_mound'] = [(x, y, 0, yaw, k) for n in range(5) for x, y, _, yaw, k, *_ in BANK[f'B_tomb_{n}'] if n != 3]   # the broken one's head lies on its own
MOVED = {(2120, 3090): (2780, 3330)}   # the oak by the path hung over every fight
# Bare earth: place, reach. Water after the rain: place, how long and wide, turn. Dead leaves lie under the trees of the scene.
TRODDEN = [(1320, 2790, 200), (1480, 2940, 200), (1030, 2950, 130), (2230, 2920, 130), (2420, 2950, 110), (2080, 2900, 110), (2150, 3520, 210), (1500, 3690, 150), (1330, 3700, 170), (1950, 2640, 130), (1640, 2640, 120), (1620, 3150, 120), (1960, 3400, 130), (1600, 4010, 150), (1330, 3260, 110), (2330, 3420, 110)]
POOLS = [(1955, 2830, 62, 34, 70), (1620, 2990, 70, 38, 100), (1745, 3120, 58, 26, 85), (1870, 3330, 64, 30, 95), (1530, 3440, 80, 46, 40), (2250, 3150, 62, 40, 10), (2035, 3560, 60, 30, 75), (1690, 3700, 78, 36, 120), (1240, 3540, 84, 50, 25), (1780, 2870, 40, 20, 80), (2440, 3560, 90, 55, 150), (1640, 4120, 74, 36, 110), (1800, 2610, 46, 24, 90)]


def rough(x, y, size, seed=0):
    """Smooth noise over the ground, 0 to 1: the same for a picture's dots and a blade's foot."""
    import numpy as np
    x, y = np.asarray(x, float) / size + seed * 7.3, np.asarray(y, float) / size - seed * 3.1
    i, j = np.floor(x), np.floor(y)
    fx, fy = x - i, y - j
    fx, fy = fx * fx * (3 - 2 * fx), fy * fy * (3 - 2 * fy)
    h = lambda a, b: np.mod(np.sin(a * 127.1 + b * 311.7 + seed * 74.7) * 43758.5453, 1)
    return (h(i, j) * (1 - fx) + h(i + 1, j) * fx) * (1 - fy) + (h(i, j + 1) * (1 - fx) + h(i + 1, j + 1) * fx) * fy


def field(x, y, trees=()):
    """The far bank's ground: how bare, how leaf-strewn, how wet, each 0 to 1."""
    import numpy as np
    x, y = np.asarray(x, float), np.asarray(y, float)
    S = lambda a, b, t: (lambda q: q * q * (3 - 2 * q))(np.clip((t - a) / (b - a), 0, 1))
    far = S(2440, 2640, y)
    torn = rough(x, y, 95, 1) * .55 + rough(x, y, 38, 2) * .3 + rough(x, y, 15, 3) * .15
    wide = rough(x, y, 330, 4) * .6 + rough(x, y, 140, 5) * .4
    bare = S(.56, .70, wide * .7 + torn * .3)
    for a, b, r in TRODDEN:
        bare = np.maximum(bare, S(1.25, .55, np.hypot(x - a, y - b) / r + (torn - .5) * 1.3))
    leaves = S(.60, .74, rough(x, y, 260, 6) * .6 + torn * .4) * .8
    for a, b in trees:
        leaves = np.maximum(leaves, S(1.2, .35, np.hypot(x - a, y - b) / 250 + (torn - .5) * 1.4))
    pool = np.zeros_like(x)
    for a, b, l, w, t in POOLS:
        c, n = math.cos(math.radians(t)), math.sin(math.radians(t))
        u, v = ((x - a) * c + (y - b) * n) / l, ((y - b) * c - (x - a) * n) / w
        pool = np.maximum(pool, S(48, -42, (np.hypot(u, v) - 1) * (l + w) / 2 + (torn - .5) * 42))   # 1 in the middle, half at the water's edge, gone 48 cm out
    return bare * far, leaves * far, pool * far


def bank(sets):
    """The far bank: the groups of BANK, and the field between them grown unevenly."""
    import random
    import numpy as np
    rng = random.Random(29)
    OURS = ('B_arch', 'B_ivy', 'B_cross', 'B_fence_rot', 'B_cart_broken', 'B_ribs', 'B_skull', 'B_toadstools', 'B_flowers', 'B_embers', 'B_tomb', 'B_mound', 'B_sacks')   # wild.py made these; they need no dyeing

    def put(name, x, y, z=0, yaw=None, s=1, pitch=0, roll=0, sz=None):
        src = None if name.startswith(('S_',) + OURS) else name
        sets.setdefault(name, {'src': src, 'tint': None, 'at': []})['at'].append([x, y, z, rng.random() * 360 if yaw is None else yaw, s, sz or s, pitch, roll])
    trees = [(p[0], p[1]) for n, v in sets.items() if n.startswith('tree') for p in v['at']]
    solid = [(x, y, 75 if n.startswith(('B_ruin', 'B_tomb', 'B_pillar', 'B_cart', 'B_arch')) else 50) for n, at in BANK.items() for x, y, *_ in at if n.startswith('B_') and 'flower' not in n]
    clear = lambda x, y, r=1.: all(math.hypot(x - a, y - b) > k * r for a, b, k in solid)
    road = lambda x, y: 1660 < x < 1940 and y < 3620
    # What the browser's rule laid here gives way to the groups: no boulder in a grave, no bush in the arch.
    for n, v in sets.items():
        if n.startswith(('S_rock', 'shrub', 'branches', 'fern', 'straw')):
            v['at'] = [p for p in v['at'] if not (p[1] > 2520 and 900 < p[0] < 2700 and (not clear(p[0], p[1], 1.25) or road(p[0], p[1]) or 1200 < p[0] < 1640 and p[1] < 3080))]
    for n in ('grass_a', 'grass_d', 'grass_e', 'straw_a', 'straw_b'):
        at = np.array([p[:6] for p in sets[n]['at']], float)
        if not len(at):
            continue
        x, y = at[:, 0], at[:, 1]
        bare, leaves, pool = field(x, y, trees)
        far, luck = y > 2500, rough(x * 31, y * 31, 7, 9)
        high = rough(x, y, 210, 11) * .65 + rough(x, y, 70, 12) * .35   # short turf here, knee-high there
        size = np.clip((high - .28) / .44, 0, 1)
        keep = ~far | ((luck > bare * 1.15 - .02) & (luck > leaves * .75) & (pool < .25) & (luck < .5 + size))
        at[:, 5] *= np.where(far, .42 + 1.0 * size, 1)
        at[:, 4] *= np.where(far, .74 + .36 * size, 1)
        sets[n]['at'] = at[keep].tolist()
    for name, at in BANK.items():
        for p in at:
            put(name, *p)
    for x, y in ((1130, 2745), (1225, 3060), (2150, 3050), (2085, 3130), (1590, 3270), (2570, 2925), (1290, 3300), (2310, 3300), (2045, 3850), (1120, 3460), (1590, 2800), (1100, 4010)):
        put(f'B_toadstools_{rng.randrange(2)}', x + rng.uniform(-8, 8), y + rng.uniform(-8, 8), 0, None, rng.uniform(.75, 1.1))
    n = 0
    while n < 95:   # pale flowers, in drifts
        x, y = rng.uniform(300, 3300), rng.uniform(2560, 4700)
        bare, _, pool = (float(v) for v in field(x, y))
        if rough(x, y, 190, 14) > .70 and bare < .3 and pool < .1 and not road(x, y) and clear(x, y, .8):
            put(f'B_flowers_{int(rough(x, y, 400, 15) > .6)}', x, y, 0, None, rng.uniform(1.0, 1.5))
        n += rough(x, y, 190, 14) > .70
    for _ in range(420):   # stones and twigs on the bare ground
        x, y = rng.uniform(900, 2750), rng.uniform(2580, 4300)
        if float(field(x, y)[0]) > .55 and not road(x, y):
            put('S_namaqualand_stones_01_' + rng.choice('abcde'), x, y, -.5, None, rng.uniform(.22, .6)) if rng.random() < .8 else put('branches', x, y, 0, None, rng.uniform(.4, .8))
    for a, b, yaw, half in ((1005, 2905, 88, 125), (985, 3190, 93, 125), (1070, 2660, 47, 120), (1240, 3080, -45, 90)):   # weeds along the walls' feet
        for i in range(12):
            d, t = rng.uniform(-half, half), math.radians(yaw)
            k = rng.choice(('S_nettle_plant_tall_a', 'S_nettle_plant_medium_a', 'S_weed_plant_02_a', 'S_weed_plant_02_b', 'S_nettle_plant_tall_b'))
            put(k, a + d * math.cos(t) - 48 * math.sin(t) * (1 if yaw < 90 else 1) * -1, b + d * math.sin(t) + 48 * math.cos(t) * .9, 0, None, rng.uniform(1.4, 2.6))


def scene_of(root):
    d = json.load(open(f'{root}/scenes/{LAND}.json'))
    for s in d['sets']:
        for p in s['at']:
            p[:2] = MOVED.get((round(p[0]), round(p[1])), p[:2])
    return d


def sheet(path, W, near, swell, relief, root, here):
    """The ground in view as a real surface: stones stand up, the river lies in its bed. Finer in the middle, where the eye is."""
    import numpy as np
    ids = {s['name']: s['id'] for s in json.load(open(os.path.join(here, '..', 'warfare-world', 'surfaces.json')))['surfaces']}
    line = lambda c: np.concatenate([np.arange(c - 2900, c - 1450, 9.), np.arange(c - 1450, c + 1450, 3.), np.arange(c + 1450, c + 2900, 9.)])
    gx, gy = line(LENS['at'][0]), line(LENS['at'][1])
    south = LENS['at'][1] + 2900   # no seam may lie under a fight: fine to where the path bends, and on past the last ruin
    gy = np.concatenate([gy[gy < LENS['at'][1] + 1450 - 1], np.arange(LENS['at'][1] + 1450, south, 3.), np.arange(south, south + 1100, 9.)])
    X, Y = np.meshgrid(gx, gy)

    def bil(a, u, v, wrap):
        h, w = a.shape
        x, y = u * w - .5, v * h - .5
        i, j = np.floor(x).astype(int), np.floor(y).astype(int)
        fx, fy = (x - i).astype(np.float32), (y - j).astype(np.float32)
        g = (lambda q, p: a[q % h, p % w]) if wrap else (lambda q, p: a[np.clip(q, 0, h - 1), np.clip(p, 0, w - 1)])
        return (g(j, i) * (1 - fx) + g(j, i + 1) * fx) * (1 - fy) + (g(j + 1, i) * (1 - fx) + g(j + 1, i + 1) * fx) * fy
    u, v = (X - (CX - WINDOW / 2)) / WINDOW, (Y - (CY - WINDOW / 2)) / WINDOW
    Z = bil(swell, u, v, False) * 5
    Z *= 1 - bil(W[..., 3], u, v, False) * .6
    for i, n in enumerate(GROUNDS[:7]):
        if os.path.exists(f'{root}/heights/{ids.get(n)}.png'):
            k = SPAN[n][0] * 100
            Z += bil(W[..., i], u, v, False) * (bil(relief(f'{root}/heights/{ids[n]}.png'), X / k, Y / k, True) - .6) * (4.5, 5, 4, 5.5, 3, 6, 1)[i]
    S = lambda a, b, t: (lambda q: q * q * (3 - 2 * q))(np.clip((t - a) / (b - a), 0, 1))
    lie = field(X, Y)[2]
    Z = Z * (1 - lie * .35) - 4.5 * lie
    Z -= 17 * S(.3, .85, bil(near, u, v, False))
    deep = S(.42, .56, bil(W[..., 7], u, v, False))
    Z = Z * (1 - deep) - 17 * deep
    h, w = Z.shape
    dx, dy = np.gradient(Z, gx, axis=1), np.gradient(Z, gy, axis=0)
    nor = np.stack([-dx, np.ones_like(Z), -dy], -1)
    nor /= np.linalg.norm(nor, axis=-1, keepdims=True)
    pos = np.stack([(X - LENS['at'][0]) / 100, Z / 100, (Y - LENS['at'][1]) / 100], -1)
    q = (np.arange(h - 1)[:, None] * w + np.arange(w - 1)).ravel()
    idx = np.stack([q, q + w, q + 1, q + 1, q + w, q + w + 1], 1).ravel()
    data, j = bytearray(), {'asset': {'version': '2.0'}, 'scene': 0, 'scenes': [{'nodes': [0]}], 'nodes': [{'mesh': 0}], 'materials': [{'name': 'ground'}], 'accessors': [], 'bufferViews': []}
    for a, t, kind in ((pos, '<f4', 'VEC3'), (nor, '<f4', 'VEC3'), (np.stack([u, v], -1), '<f4', 'VEC2'), (idx, '<u4', 'SCALAR')):
        a = a.reshape(-1, {'VEC3': 3, 'VEC2': 2, 'SCALAR': 1}[kind]).astype(t)
        j['bufferViews'].append({'buffer': 0, 'byteOffset': len(data), 'byteLength': a.nbytes})
        j['accessors'].append({'bufferView': len(j['bufferViews']) - 1, 'componentType': 5125 if t == '<u4' else 5126, 'count': len(a), 'type': kind, 'min': a.min(0).tolist(), 'max': a.max(0).tolist()})
        data.extend(a.tobytes())
    j['meshes'] = [{'primitives': [{'material': 0, 'indices': 3, 'attributes': {'POSITION': 0, 'NORMAL': 1, 'TEXCOORD_0': 2}}]}]
    write_glb(path, j, data)


def bridges(flat, names, c0, r0):
    """Each rectangle of boards in reach that crosses water north to south: column, row, width, length in tiles."""
    import numpy as np
    board = np.isin(flat, [i for i, n in enumerate(names) if n in ('plank', 'boardwalk')])
    wet = [i for i, n in enumerate(names) if n in ('water', 'blackwater')]
    out, done = [], np.zeros_like(board)
    for r, c in zip(*np.nonzero(board)):
        if done[r, c]:
            continue
        w = h = 1
        while board[r, c + w]:
            w += 1
        while board[r + h, c:c + w].all():
            h += 1
        done[r:r + h, c:c + w] = True
        if h > w and np.isin(flat[r:r + h, c - 1], wet).any() and math.hypot((c + c0) * TILE - CX, (r + r0) * TILE - CY) < REACH:
            out.append((int(c), int(r), w, h))
    return out


def build_bridge(path, wide, long):
    """A low humped bridge of loose boards on two beams, with posts and rails; metres, y up, its length along z."""
    import numpy as np
    rng = np.random.default_rng(5)
    parts = {'planks': [[], [], [], []], 'timber': [[], [], [], []]}
    top = lambda z: .16 + .26 * math.cos(math.pi * z / long) ** 2

    def box(stuff, a, b, w, h, tone, span):
        """A squared timber from a to b."""
        a, b = np.array(a, float), np.array(b, float)
        d = b - a
        L = np.linalg.norm(d)
        d /= L
        side = np.cross([0, 1, 0], d) if abs(d[1]) < .9 else np.array([1., 0, 0])
        side /= np.linalg.norm(side)
        up = np.cross(d, side)
        mid, off = (a + b) / 2, rng.random(2) * 3
        pos, nor, uv, col = parts[stuff]
        for n, u, hn, hu, hv in ((up, d, h, L, w), (-up, d, h, L, w), (side, d, w, L, h), (-side, d, w, L, h), (d, side, L, w, h), (-d, side, L, w, h)):
            v = np.cross(n, u)
            for i, j in ((-1, -1), (1, -1), (1, 1), (-1, -1), (1, 1), (-1, 1)):
                pos.append(mid + n * hn / 2 + u * i * hu / 2 + v * j * hv / 2)
                nor.append(n)
                uv.append(((i * hu / 2 + off[0]) / span, (j * hv / 2 + off[1]) / span))
                col.append(tone)
    z = -long / 2 + .1
    while z < long / 2 - .1:
        w, t, skew = .19 + rng.random() * .06, .62 + rng.random() * .4, (rng.random() - .5) * .035
        y = top(z) + (rng.random() - .5) * .018
        l, r = wide / 2 + rng.random() * .1, wide / 2 + rng.random() * .1
        box('planks', (-l, y, z - skew), (r, y + (rng.random() - .5) * .02, z + skew), w, .055, (t, t * .96, t * .9), 1.5)
        z += w + .018 + rng.random() * .02
    steps = np.linspace(-long / 2, long / 2, 9)
    for x in (-wide / 2 + .12, 0, wide / 2 - .12):
        for a, b in zip(steps, steps[1:]):
            box('timber', (x, top(a) - .13, a), (x, top(b) - .13, b), .16, .2, (.5, .48, .45), 1.1)
    for x in (-wide / 2 - .02, wide / 2 + .02):
        posts = np.linspace(-long / 2 + .15, long / 2 - .15, 6)
        for q in posts:
            box('timber', (x, -.5, q), (x + (rng.random() - .5) * .04, top(q) + .95, q + (rng.random() - .5) * .04), .13, .13, (.72, .69, .64), 1.1)
        for a, b in zip(posts, posts[1:]):
            for y, k in ((.86, .11), (.48, .08)):
                box('timber', (x, top(a) + y, a - .06), (x, top(b) + y + (rng.random() - .5) * .04, b + .06), k, k * .8, (.78, .75, .69), 1.1)
    data, j = bytearray(), {'asset': {'version': '2.0'}, 'scene': 0, 'scenes': [{'nodes': [0]}], 'nodes': [{'mesh': 0}], 'meshes': [{'primitives': []}], 'materials': [], 'accessors': [], 'bufferViews': []}

    def put(a):
        a = np.asarray(a, '<f4')
        j['bufferViews'].append({'buffer': 0, 'byteOffset': len(data), 'byteLength': a.nbytes})
        j['accessors'].append({'bufferView': len(j['bufferViews']) - 1, 'componentType': 5126, 'count': len(a), 'type': f'VEC{a.shape[1]}', 'min': [float(v) for v in a.min(0)], 'max': [float(v) for v in a.max(0)]})
        data.extend(a.tobytes())
        return len(j['accessors']) - 1
    for stuff, (pos, nor, uv, col) in parts.items():
        col = np.array(col)
        j['materials'].append({'name': stuff})
        j['meshes'][0]['primitives'].append({'material': len(j['materials']) - 1, 'attributes': {'POSITION': put(pos), 'NORMAL': put(nor), 'TEXCOORD_0': put(uv), 'TEXCOORD_1': put(col[:, :2]), 'TEXCOORD_2': put(np.stack([col[:, 2], col[:, 2] * 0], 1))}})
    write_glb(path, j, data)


def glow(name, pos, nor, col, idx, places):
    """Where a built thing gives light: its lit panes, gathered; in Unreal's axes, a little out from the wall."""
    import numpy as np
    quads = [(pos[t].mean(0), nor[t[0]], col[t[0]]) for t in (np.unique(idx[i:i + 6]) for i in range(0, len(idx), 6))]
    def gather(qs, far, same):
        groups = []
        for q in qs:
            for g in groups:
                if min(np.linalg.norm(q[0] - o[0]) for o in g) < far and (not same or q[1] @ g[0][1] > .9):
                    g.append(q)
                    break
            else:
                groups.append([q])
        return groups
    # Panes that face every way round one spot are a lantern; the rest are windows, one light to a wall's stretch of them.
    near = gather(quads, .35, False)
    groups = [g for g in near if np.linalg.norm(np.mean([q[1] for q in g], 0)) < .5]
    groups += gather([q for g in near if np.linalg.norm(np.mean([q[1] for q in g], 0)) >= .5 for q in g], 1.6, True)
    out = []
    for g in groups:
        c, n, k = (np.mean([q[i] for q in g], 0) for i in range(3))
        flat = np.linalg.norm(n) > .8
        c = [float(v) for v in c + n * (.55 if flat else 0)]
        for x, y, z, yaw, s, sz in places:
            a = math.radians(yaw)
            px, py = c[0] * s * 100, c[2] * s * 100
            out.append({'of': name, 'pane': bool(flat), 'at': [x + px * math.cos(a) - py * math.sin(a), y + px * math.sin(a) + py * math.cos(a), z + c[1] * sz * 100],
                        'colour': [float(v) for v in k]})
    return out


def sow(land, flat, names, sets):
    """Grass, ferns and stones, by the same rule and numbers as the browser's Growth (scatter.ts)."""
    def hsh(x, y, s=0):
        v = math.sin(x * 127.1 + y * 311.7 + s * 74.7) * 43758.5453
        return v - math.floor(v)
    (c0, r0), T = land['origin'], TILE
    flags = []
    for k, n in zip(land['blocked'][::2], land['blocked'][1::2]):
        flags += [k] * n
    wide = flat.shape[1]
    shut = {(i % wide + c0, i // wide + r0) for i, k in enumerate(flags) if k}
    soft = [i for i, n in enumerate(names) if n in ('grass', 'flowers', 'moss')]
    lawn = {(x + c0, y + r0) for y in range(flat.shape[0]) for x in range(wide) if flat[y, x] in soft and (x + c0, y + r0) not in shut}
    for r in range(int(CY / T) - 36, int(CY / T) + 36):
        for c in range(int(CX / T) - 36, int(CX / T) + 36):
            if not (0 <= r - r0 < flat.shape[0] and 0 <= c - c0 < flat.shape[1]):
                continue
            g = names[flat[r - r0, c - c0]]
            green = g in ('grass', 'flowers', 'moss')
            if not green and g != 'dirt':
                continue
            patch = .5 + .5 * math.sin(c * .31 + 1.7 * math.sin(r * .23)) * math.sin(r * .37 + 1.3 * math.sin(c * .19))
            if (c, r) in shut:
                continue
            # Full in the open, thin at a path's edge; each clump stands at its own height.
            open_ = sum((c + i, r + k) in lawn for i in (-1, 0, 1) for k in (-1, 0, 1)) / 9
            many = round((9 + 13 * patch) * open_ ** 2) if green else 2 if hsh(c, r, 40) < .3 else 0
            for i in range(many):
                k = i % 3
                a, far = hsh(c, r, 10 + i) * 6.283, .09 + hsh(c, r, 30 + i) * .34
                x, y = c + .15 + hsh(c, r, 200 + k) * .7 + math.cos(a) * far, r + .15 + hsh(c, r, 210 + k) * .7 + math.sin(a) * far
                s = 2 + hsh(c, r, 50 + i) * 1.3
                tall = (.55 + .9 * hsh(c, r, 220 + k)) * (.7 + .5 * patch) * (.6 + .4 * open_)
                sets[('grass_a', 'grass_d', 'grass_e')[(i + k) % 3]]['at'].append([x * T, y * T, 0, hsh(c, r, 70 + i) * 360, s, s * tall])
            roll, s = hsh(c, r, 90), hsh(c, r, 94)
            put = lambda k, size, z=0: sets[k]['at'].append([(c + hsh(c, r, 91)) * T, (r + hsh(c, r, 92)) * T, z, hsh(c, r, 93) * 360, size, size])
            if roll < .035:
                put('rock_f' if roll < .018 else 'rock_g', .25 + s * .35, -5)
            elif roll < .055:
                put('branches', .7 + s * .5, -2)
            elif green and roll < .055 + .1 * open_ * patch:
                put('fern_a' if s < .6 else 'fern_b', .8 + s * .6)
            elif green and open_ == 1 and roll < .055 + .13 * patch:
                put(('shrub_a', 'shrub_b', 'shrub_d')[int(s * 2.99)], .3 + hsh(c, r, 95) * .3)
            elif green and roll < .3:
                put('straw_a' if roll < .18 else 'straw_b', 1 + s * .7)


# ------------------------------------------------------------------------------------------------ inside Unreal
LEAFY = ('nettle', 'weed', 'dandelion')
BUILT, PROPS, TEX, MAT, LEVEL = '/Game/Realms/Built', '/Game/Realms/Props', '/Game/Realms/Textures', '/Game/Realms/Materials', f'/Game/Realms/L_{LAND.replace("-", "_")}'
# Metres one repeat of a ground covers, its roughness, and how deep it is cut (warfare/client/world/surfaces.ts).
SPAN = {'grass': (3, .95, 1.2), 'mud': (3.2, .78, 1.2), 'gravel': (2.8, .92, 1.2), 'cobble': (2.6, .62, 1.25), 'flags': (2.8, .66, 1.3), 'rubble': (2.4, .9, 1.3), 'planks': (2, .72, 1), 'leaves': (2.4, .85, 1)}


def say(*a):
    import unreal
    unreal.log_warning('REALMS ' + ' '.join(str(x) for x in a))


def asset(path):
    import unreal
    return unreal.load_asset(path) if unreal.EditorAssetLibrary.does_asset_exist(path) else None


def stale(path, file):
    """Is the file newer than what Unreal made of it, or not there yet?"""
    import unreal
    disk = unreal.Paths.convert_relative_path_to_full(unreal.Paths.project_content_dir()) + path.split('.')[0][len('/Game/'):] + '.uasset'
    return not os.path.exists(disk) or os.path.getmtime(disk) < os.path.getmtime(file)


def import_files(files, folder, options=None):
    import unreal
    tasks = []
    for f in files:
        t = unreal.AssetImportTask()
        t.set_editor_properties({'filename': f, 'destination_path': folder, 'automated': True, 'replace_existing': True, 'save': False})
        if options:
            t.set_editor_property('options', options)
        tasks.append(t)
    unreal.AssetToolsHelpers.get_asset_tools().import_asset_tasks(tasks)


def source(ue, name):
    """The carved model where detail.py made one."""
    fine = f'{ue}/fine/{name}.glb'
    return fine if os.path.exists(fine) else f'{ue}/glb/{name}.glb'


def import_all(root):
    import unreal
    U, lib = unreal, unreal.EditorAssetLibrary
    ue = f'{root}/ue'
    pics = [f for f in sorted(os.listdir(f'{ue}/tex')) if f.endswith('.png') and stale(f'{TEX}/{f[:-4]}', f'{ue}/tex/{f}')]
    if pics:
        import_files([f'{ue}/tex/{f}' for f in pics], TEX)
    TC = U.TextureCompressionSettings
    for f in pics:
        t = asset(f'{TEX}/{f[:-4]}')
        if not t:
            say('no picture', f)
            continue
        kind = f[:-4].split('_')[-1]
        t.set_editor_properties({'srgb': kind == 'C' and 'ground' not in f, 'compression_settings': TC.TC_VECTOR_DISPLACEMENTMAP if 'ground' in f else {'C': TC.TC_BC7, 'N': TC.TC_NORMALMAP, 'M': TC.TC_MASKS}[kind],
                                 'flip_green_channel': False, 'max_texture_size': 2048})
    lib.save_directory(TEX, only_if_is_dirty=True, recursive=True)
    say('pictures', len(pics))

    sets = {**json.load(open(f'{ue}/layout.json'))['sets'], 'G_sheet': None}
    for name in sets:
        folder = f'{BUILT if name.startswith("B_") else PROPS}/{name}'
        old, file = mesh_in(folder), source(ue, name)
        if old and not stale(old.get_path_name(), file):
            continue
        o = U.InterchangePipelineStackOverride()
        p = U.InterchangeGenericAssetsPipeline()
        m, c = p.get_editor_property('mesh_pipeline'), p.get_editor_property('common_meshes_properties')
        m.set_editor_property('combine_static_meshes_behavior', U.InterchangeCombineStaticMeshesBehavior.ALL)
        c.set_editor_property('recompute_normals', False)
        c.set_editor_property('recompute_tangents', True)
        c.set_editor_property('use_full_precision_u_vs', True)
        p.set_editor_property('use_source_name_for_asset', True)
        if name.startswith(('B_', 'S_', 'G_')):
            p.get_editor_property('material_pipeline').set_editor_property('import_materials', False)
        o.add_pipeline(p)
        import_files([file], folder, o)
        if not mesh_in(folder):
            say('no model', name)
    lib.save_directory('/Game/Realms', only_if_is_dirty=True, recursive=True)
    materials()
    for name in sets:
        mesh = mesh_in(f'{BUILT if name.startswith("B_") else PROPS}/{name}')
        if not mesh:
            continue
        n = mesh.get_editor_property('nanite_settings')
        n.set_editor_property('enabled', name.startswith(('B_', 'S_', 'G_')) and not any(k in name for k in LEAFY))
        mesh.set_editor_property('nanite_settings', n)
        if name.startswith(('grass', 'straw', 'fern')):
            mesh.set_material(0, asset(f'{MAT}/MI_{name.split("_")[0]}'))
        elif name == 'G_sheet':
            mesh.set_material(0, asset(f'{MAT}/M_Ground'))
        elif name.startswith('S_'):
            for i, sm in enumerate(mesh.get_editor_property('static_materials')):
                slot = str(sm.get_editor_property('material_slot_name')).split('.')[0].replace('_001', '')
                mi = asset(f'{MAT}/MI_S_{slot}')
                mi and mesh.set_material(i, mi) or mi or say('no material', name, slot)
        elif name.startswith(('tree', 'shrub')):
            j, _ = read_glb(source(ue, name))
            for i, sm in enumerate(mesh.get_editor_property('static_materials')):
                slot = str(sm.get_editor_property('material_slot_name')).split('.')[0]
                g = next((g for g in j['materials'] if g['name'].split('.')[0] == slot), j['materials'][min(i, len(j['materials']) - 1)])
                rough = g.get('pbrMetallicRoughness', {})
                file = lambda t: t and asset(f'{PROPS}/{name}/' + (j['images'][j['textures'][t['index']]['source']].get('name') or f'{name}_texture_{t["index"]}'))
                pic, bump = file(rough.get('baseColorTexture')), file(g.get('normalTexture'))
                if not pic:
                    say('no picture on', name, slot)
                    continue
                n = f'MI_T_{name}_{slot}'
                mi = asset(f'{MAT}/{n}') or U.AssetToolsHelpers.get_asset_tools().create_asset(n, MAT, U.MaterialInstanceConstant, U.MaterialInstanceConstantFactoryNew())
                E = U.MaterialEditingLibrary
                E.set_material_instance_parent(mi, asset(f'{MAT}/M_Tree'))
                E.set_material_instance_texture_parameter_value(mi, 'Colour', pic)
                bump and E.set_material_instance_texture_parameter_value(mi, 'Normal', bump)
                E.set_material_instance_vector_parameter_value(mi, 'Tint', U.LinearColor(*rough.get('baseColorFactor', (1, 1, 1, 1))))
                E.set_material_instance_scalar_parameter_value(mi, 'Leaf', float(g.get('alphaMode', 'OPAQUE') != 'OPAQUE'))
                E.update_material_instance(mi)
                mesh.set_material(i, mi)
        elif not name.startswith('B_'):
            for sm in mesh.get_editor_property('static_materials'):
                b = sm.get_editor_property('material_interface').get_base_material()
                if not b.get_editor_property('used_with_instanced_static_meshes'):
                    b.set_editor_property('used_with_instanced_static_meshes', True)
                    U.MaterialEditingLibrary.recompile_material(b)
        else:
            j, _ = read_glb(source(ue, name))
            for i, sm in enumerate(mesh.get_editor_property('static_materials')):
                slot = str(sm.get_editor_property('material_slot_name')).split('.')[0]
                if not asset(f'{MAT}/MI_{slot}'):
                    slot = j['materials'][j['meshes'][0]['primitives'][i]['material']]['name'].split('.')[0]
                mesh.set_material(i, asset(f'{MAT}/M_Water' if name == 'B_fountain' and slot == 'iron' else f'{MAT}/MI_{slot}'))
                if slot.endswith('_lit'):
                    U.EditorStaticMeshLibrary.enable_section_cast_shadow(mesh, False, 0, i)
    lib.save_directory('/Game/Realms', only_if_is_dirty=True, recursive=True)
    say('models', len(sets))


def people(root):
    """The bodies bodies.py made, with their clips, each in a folder of its own under plain names."""
    import unreal
    U, lib = unreal, unreal.EditorAssetLibrary
    fine = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'figures')
    figures = {f[:-4]: f'{fine}/{f}' for f in sorted(os.listdir(fine)) if f.endswith('.glb')}
    for who, file in {**{f[:-4]: f'{root}/ue/people/{f}' for f in sorted(os.listdir(f'{root}/ue/people'))}, **figures}.items():
        arms = who in ('sword', 'shield')
        folder = '/Game/Realms/People/' + ('Arms' if arms else who)
        if not stale(f'{folder}/{who}', file):
            continue
        if not arms and lib.does_directory_exist(folder):
            lib.delete_directory(folder)   # our own earlier import, made again from the same file
        import_files([file], folder)
        found = {}
        for path in lib.list_assets(folder, recursive=True):
            a = U.load_asset(path.split('.')[0])
            kind = a.get_class().get_name()
            found.setdefault(kind, []).append(a.get_name())
            if kind in ('SkeletalMesh', 'StaticMesh') and (not arms or who in a.get_name().lower() or a.get_name().startswith(('antique', 'kite'))):
                path.split('.')[0] == f'{folder}/{who}' or lib.rename_loaded_asset(a, f'{folder}/{who}')
            elif kind == 'AnimSequence':
                clip = next((c for c in ('die_blown', 'die_drop', 'die_front', 'die_spin', 'die', 'wave', 'walk2', 'walk', 'idle', 'run', 'swing', 'hit', 'attack', 'talk') if a.get_name().lower().endswith(c)), None)
                clip and lib.rename_loaded_asset(a, f'{folder}/{who}_{clip}')
        if who in figures:
            # Play sees them 130 dots tall: each level has half the triangles of the one before.
            U.get_editor_subsystem(U.SkeletalMeshEditorSubsystem).regenerate_lod(asset(f'{folder}/{who}'), 5, True, False)
            lib.save_loaded_asset(asset(f'{folder}/{who}'))
        say(who, {k: len(v) if k.startswith(('Mat', 'Tex')) else v for k, v in found.items()})
    # Drawn for a brighter world: by night and without reflections, true metal and dark cloth would be black holes.
    # The hair pictures are grey-white strands that wait for a dye; the cape is a red near black; the shield's paint is near white.
    HAIR = [(.50, .33, .21), (.30, .19, .12), (.62, .44, .27), (.22, .17, .14), (.55, .30, .16), (.45, .36, .27)]
    STEEL = ('mail', 'greaves', 'chest', 'arms', 'belt', 'pauldrons', 'boots', 'helm')
    E = U.MaterialEditingLibrary
    for path in lib.list_assets('/Game/Realms/People', recursive=True):
        i = U.load_asset(path.split('.')[0])
        if isinstance(i, U.MaterialInstanceConstant) and path.split('/People/')[1].split('/')[0] not in figures:
            name, who = i.get_name(), path.split('/People/')[1].split('/')[0]
            k, metal = (2.3, 2.23, 2.14), 0
            if 'hair' in name or 'beard' in name:
                k = (.9, .9, .92) if 'silver' in name else HAIR[int(who[-1]) % 6] if who[-1].isdigit() else HAIR[1]
            elif name == 'player':
                k = (1.9, 1.84, 1.77)
            elif name == 'walker':
                k = (3.3, 3.1, 2.8)
            elif name.startswith('antique'):
                k, metal = (.72, .72, .74), .75
            elif name.startswith('kite'):
                k, metal = ((.34, .30, .25), .5) if 'body' in name else ((1.5, 1.45, 1.4), .6)
            elif 'cowl' in name:
                k = (6.2, 5.2, 4.2)   # worn brown wool, to part from the dark behind it
            elif 'gravewarden' in name and any(s in name for s in STEEL):
                k, metal = (3.4, 3.35, 3.3), .6
            E.set_material_instance_vector_parameter_value(i, 'BaseColorFactor', U.LinearColor(*k, 1))
            E.set_material_instance_scalar_parameter_value(i, 'MetallicFactor', metal)
            E.update_material_instance(i)
        elif isinstance(i, U.MaterialInstanceConstant):   # the finer ones as they were baked, only less wet under so many lamps
            for k, v in (('EmissiveStrength', .06),) if 'eyes' in i.get_name() else (('SpecularFactor', .45), ('RoughnessFactor', 1.2)) if i.get_name().endswith('_skin') else ():
                E.set_material_instance_scalar_parameter_value(i, k, v)
            E.update_material_instance(i)
    lib.save_directory('/Game/Realms/People', only_if_is_dirty=True, recursive=True)


def sounds(root):
    """What sounds.py made, as it is; the fires, the water and the night go round and round."""
    import unreal
    files = [f'{root}/ue/sounds/{f}' for f in sorted(os.listdir(f'{root}/ue/sounds')) if f.endswith('.wav')]
    import_files(files, '/Game/Realms/Sounds')
    for f in files:
        a = asset('/Game/Realms/Sounds/' + os.path.basename(f)[:-4])
        a.set_editor_property('looping', os.path.basename(f).startswith(('fire', 'water_', 'bed_')))
    unreal.EditorAssetLibrary.save_directory('/Game/Realms/Sounds', only_if_is_dirty=False, recursive=True)
    say('sounds', len(files))


def mesh_in(folder):
    import unreal
    if not unreal.EditorAssetLibrary.does_directory_exist(folder):
        return None
    for p in unreal.EditorAssetLibrary.list_assets(folder, recursive=True):
        a = unreal.load_asset(p)
        if isinstance(a, unreal.StaticMesh):
            return a


# Value noise and a line's distance, for the shader blocks.
NOISE = """struct F { float h(float3 p) { p = frac(p * 0.1031); p += dot(p, p.yzx + 33.33); return frac((p.x + p.y) * p.z); }
 float n(float3 p) { float3 i = floor(p), f = frac(p); f = f * f * (3 - 2 * f); return lerp(lerp(lerp(h(i), h(i + float3(1,0,0)), f.x), lerp(h(i + float3(0,1,0)), h(i + float3(1,1,0)), f.x), f.y), lerp(lerp(h(i + float3(0,0,1)), h(i + float3(1,0,1)), f.x), lerp(h(i + float3(0,1,1)), h(i + float3(1,1,1)), f.x), f.y), f.z); }
 float b(float3 p) { return n(p) * 0.6 + n(p * 2.3 + 5) * 0.28 + n(p * 5.1 + 9) * 0.12; }
 float seg(float2 p, float2 a, float2 b) { float2 q = p - a, w = b - a; return length(q - w * saturate(dot(q, w) / dot(w, w))); } } f;
"""


# How much is kept of what stands near the line from the play camera to the hero, 51 m off; `off` is the way from that line.
VEIL = """
float3 look = ResolvedView.ViewForward, to = P - Eye; float deep = dot(to, look), off = length(to - look * deep);
float before = dot(P.xy - (Eye + look * 5100).xy, -normalize(look.xy));   // how far in front of the hero, along the ground
float keep = deep < 3600 || deep > 5250 || before < 14 ? 1 : smoothstep(150, 330, off)   /* nothing at all is left right in front: a few leaves would be pepper on him */;
"""


def materials():
    import unreal
    U, E, lib = unreal, unreal.MaterialEditingLibrary, unreal.EditorAssetLibrary
    tools, MP, ST = U.AssetToolsHelpers.get_asset_tools(), U.MaterialProperty, U.MaterialSamplerType

    def fresh(name):
        m = asset(f'{MAT}/{name}')
        if m:
            E.delete_all_material_expressions(m)
            return m
        return tools.create_asset(name, MAT, U.Material, U.MaterialFactoryNew())
    X = lambda m, kind, x=0, y=0, **k: (lambda e: (e.set_editor_properties(k), e)[1])(E.create_material_expression(m, getattr(U, 'MaterialExpression' + kind), x, y))

    def custom(m, code, inputs, outputs, x=-300):
        """A block of shader code: inputs {name: (expression, output)}, outputs {name: size}; the first output is the node's own."""
        C, size = U.CustomMaterialOutputType, {1: 'CMOT_FLOAT1', 2: 'CMOT_FLOAT2', 3: 'CMOT_FLOAT3'}
        ins = []
        for n in inputs:
            i = U.CustomInput()
            i.set_editor_property('input_name', n)
            ins.append(i)
        names = list(outputs)
        more = []
        for n in names[1:]:
            o = U.CustomOutput()
            o.set_editor_properties({'output_name': n, 'output_type': getattr(C, size[outputs[n]])})
            more.append(o)
        e = X(m, 'Custom', x, 0, code=code, inputs=ins, output_type=getattr(C, size[outputs[names[0]]]), additional_outputs=more)
        for n, (src, out) in inputs.items():
            if not E.connect_material_expressions(src, out, e, n):
                say('not joined', n)
        return e

    def join(e, out, prop):
        if not E.connect_material_property(e, out, prop):
            say('not joined', out, prop)

    def finish(m):
        E.layout_material_expressions(m)
        E.recompile_material(m)

    # What is built: one scan a stuff, times the dye in the spare UV sets.
    for thin in (False, True):
        m = fresh('M_StuffThin' if thin else 'M_Stuff')
        thin and m.set_editor_properties({'blend_mode': U.BlendMode.BLEND_MASKED, 'opacity_mask_clip_value': .5, 'used_with_nanite': True})
        m.set_editor_property('used_with_instanced_static_meshes', True)
        tex = {}
        for p, t, st in (('Colour', 'T_wall_blocks_C', ST.SAMPLERTYPE_COLOR), ('Normal', 'T_wall_blocks_N', ST.SAMPLERTYPE_NORMAL), ('Arm', 'T_wall_blocks_M', ST.SAMPLERTYPE_MASKS)):
            tex[p] = X(m, 'TextureSampleParameter2D', -700, 0, parameter_name=p, texture=asset(f'{TEX}/{t}'), sampler_type=st)
        u1, u2 = X(m, 'TextureCoordinate', -900, 0, coordinate_index=1), X(m, 'TextureCoordinate', -900, 200, coordinate_index=2)
        lit, rough = X(m, 'ScalarParameter', parameter_name='Lit', default_value=0), X(m, 'ScalarParameter', parameter_name='Rough', default_value=1)
        at, up, moss, uv0 = X(m, 'WorldPosition', -900, 500), X(m, 'VertexNormalWS', -900, 600), X(m, 'ScalarParameter', parameter_name='Moss', default_value=0), X(m, 'TextureCoordinate', -900, 700)
        e = custom(m, NOISE + """
float3 dye = float3(D1.x, D1.y, D2.x);
R = saturate(A.g * Rough); O = A.r; Glow = 0;
if (Lit > 0) {
  R = 1;
  if (dye.r > dye.b) { Glow = float3(1.5, 0.36, 0.022) * (0.35 + C.g) * Lit; return 0; }  // lamp oil burns near 2000 K
  float2 q = frac(T0) - 0.5; float id = floor(T0.x);                                      // a rune: a staff and its twigs, cut in and glowing
  float a = frac(id * 0.37 + 0.13), b = frac(id * 0.71 + 0.4), d = f.seg(q, float2(0, -0.38), float2(0, 0.38));
  d = min(d, f.seg(q, float2(0, -0.36 + a * 0.2), float2(0.24, -0.1 + a * 0.2))); d = min(d, f.seg(q, float2(0, 0.0 + b * 0.15), float2(b > 0.5 ? 0.24 : -0.24, 0.22)));
  if (a > 0.4) d = min(d, f.seg(q, float2(0.24, -0.1 + a * 0.2), float2(0, 0.12 + a * 0.15)));
  d += (f.b(P.xyz / 3) - 0.5) * 0.03;
  Glow = float3(0.05, 0.28, 1) * (smoothstep(0.06, 0.02, d) * 5 + exp(-max(d, 0) * 14) * 0.6) * Lit;
  return 0.11 * C * smoothstep(0.02, 0.07, d);
}
float3 c = C * dye * Lift;
float big = f.b(P / 130), small = f.b(P / 17);
c *= 0.78 + 0.5 * big;                                                       // no wall has one colour
float low = smoothstep(75, 0, P.z + big * 50);
c *= lerp(1, float3(0.5, 0.45, 0.38), low * 0.8);                             // mud thrown up at its foot
float m = Moss * smoothstep(0.52, 0.72, small * 0.45 + big * 0.55 + Up.z * 0.16 + low * 0.14 + (1 - A.r) * 0.25);
c = lerp(c, float3(0.040, 0.044, 0.020) * (0.5 + 1.2 * small), m * 0.7); R = lerp(R, 0.95, m);
R *= lerp(1, 0.72, saturate(Up.z) * Moss);                                    // rain lies on what faces up
if (Cloth > 0) {
  c *= lerp(1, float3(0.55, 0.47, 0.36), smoothstep(0.45, 0.75, f.b(P / 55 + 31)) * 0.8);      // rain, smoke and years
  c *= lerp(1, float3(0.35, 0.3, 0.25), smoothstep(0.66, 0.8, f.b(P / 14 + 77)) * 0.6);
  c = lerp(c, dot(c, 0.333).xxx, 0.25);
}
return saturate(c);""", {'C': (tex['Colour'], 'RGB'), 'A': (tex['Arm'], 'RGB'), 'D1': (u1, ''), 'D2': (u2, ''), 'Lit': (lit, ''), 'Rough': (rough, ''), 'P': (at, ''), 'Up': (up, ''), 'Moss': (moss, ''), 'T0': (uv0, ''), 'Lift': (X(m, 'ScalarParameter', parameter_name='Lift', default_value=1), ''), 'Cloth': (X(m, 'ScalarParameter', parameter_name='Cloth', default_value=0), '')}, {'return': 3, 'Glow': 3, 'R': 1, 'O': 1})
        join(e, 'return', MP.MP_BASE_COLOR) if E.connect_material_property(e, 'return', MP.MP_BASE_COLOR) else join(e, '', MP.MP_BASE_COLOR)
        join(e, 'Glow', MP.MP_EMISSIVE_COLOR), join(e, 'R', MP.MP_ROUGHNESS), join(e, 'O', MP.MP_AMBIENT_OCCLUSION), join(tex['Normal'], 'RGB', MP.MP_NORMAL)
        e = custom(m, 'return Lit > 0 ? 0 : 0.35;', {'Lit': (lit, '')}, {'return': 1})  # a flame inside its own glass would only whiten it
        join(e, '', MP.MP_SPECULAR)
        if thin:   # what stands between the camera and the hero, who is always mid-picture, wears thin there
            e = custom(m, VEIL + 'return lerp(1, keep, Thin) > InterleavedGradientNoise(Parameters.SvPosition.xy, ResolvedView.StateFrameIndexMod8) ? 1 : 0;',
                       {'P': (at, ''), 'Eye': (X(m, 'CameraPositionWS', -900, 800), ''), 'Thin': (X(m, 'ScalarParameter', parameter_name='Thin', default_value=0, use_custom_primitive_data=True, primitive_data_index=0), '')}, {'return': 1})
            join(e, '', MP.MP_OPACITY_MASK)
        finish(m)

    # Low plants: shaded as the ground they stand on, whichever way a blade faces, darker at the root.
    m = fresh('M_Blade')
    m.set_editor_properties({'tangent_space_normal': False, 'two_sided': True, 'used_with_instanced_static_meshes': True, 'blend_mode': U.BlendMode.BLEND_MASKED, 'opacity_mask_clip_value': .3})
    t = X(m, 'TextureSampleParameter2D', -700, 0, parameter_name='Colour', texture=asset(f'{TEX}/T_grass_C'), sampler_type=ST.SAMPLERTYPE_COLOR)
    tint = X(m, 'VectorParameter', -700, 300, parameter_name='Tint', default_value=U.LinearColor(1, 1, 1, 1))
    e = custom(m, """
float2 cell = floor(P.xy / 90); float luck = frac(sin(dot(cell, float2(12.9898, 78.233))) * 43758.5453);
N = float3(0, 0, 1);
C = lerp(dot(C, 0.333).xxx * float3(1.05, 0.93, 0.72), C, 0.3);  // late in the year: more straw than green
float3 T = lerp(dot(Tint, 0.333).xxx, Tint, 0.45);
return saturate(C * T * 0.6 * lerp(0.35, 1, saturate(P.z / 30)) * lerp(0.75, 1.2, luck));""", {'C': (t, 'RGB'), 'Tint': (tint, ''), 'P': (X(m, 'WorldPosition', -900, 0), '')}, {'return': 3, 'N': 3})
    join(e, 'return', MP.MP_BASE_COLOR) if E.connect_material_property(e, 'return', MP.MP_BASE_COLOR) else join(e, '', MP.MP_BASE_COLOR)
    join(e, 'N', MP.MP_NORMAL), join(t, 'A', MP.MP_OPACITY_MASK), join(X(m, 'Constant', r=.8), '', MP.MP_ROUGHNESS), join(X(m, 'Constant', r=.2), '', MP.MP_SPECULAR)
    finish(m)
    for kind, like, tone in (('grass', 'grass_a', (1.7, 1.9, 1.05)), ('straw', 'straw_a', (1, 1, .8)), ('fern', 'fern_a', (.9, 1.1, .7))):
        pic = [a for a in (U.load_asset(p) for p in lib.list_assets(f'{PROPS}/{like}')) if isinstance(a, U.Texture2D) and 'diff' in a.get_name()]
        if not pic:
            say('no picture for', like)
            continue
        i = asset(f'{MAT}/MI_{kind}') or tools.create_asset(f'MI_{kind}', MAT, U.MaterialInstanceConstant, U.MaterialInstanceConstantFactoryNew())
        E.set_material_instance_parent(i, m)
        E.set_material_instance_texture_parameter_value(i, 'Colour', pic[0])
        E.set_material_instance_vector_parameter_value(i, 'Tint', U.LinearColor(*tone, 1))
        E.update_material_instance(i)
    m = asset(f'{MAT}/M_Stuff')
    for stuff in ('fieldstone', 'blocks', 'plaster', 'timber', 'planks', 'slate', 'thatch', 'clay', 'cloth', 'iron', 'cut'):
        for end in ('', '_lit'):
            i = asset(f'{MAT}/MI_{stuff}{end}') or tools.create_asset(f'MI_{stuff}{end}', MAT, U.MaterialInstanceConstant, U.MaterialInstanceConstantFactoryNew())
            E.set_material_instance_parent(i, m)
            for p, k in (('Colour', 'C'), ('Normal', 'N'), ('Arm', 'M')):
                E.set_material_instance_texture_parameter_value(i, p, asset(f'{TEX}/T_wall_{stuff}_{k}' if stuff != 'cut' else {'C': '/Engine/EngineResources/WhiteSquareTexture', 'N': f'{TEX}/T_mud_N', 'M': f'{TEX}/T_wall_plaster_M'}[k]))   # cut stone brings its colour itself
            E.set_material_instance_scalar_parameter_value(i, 'Lit', 1.7 if end else 0)
            E.set_material_instance_scalar_parameter_value(i, 'Lift', {'slate': 4.2, 'thatch': 2.6, 'clay': 2.6}.get(stuff, 1))
            E.set_material_instance_scalar_parameter_value(i, 'Cloth', 1 if stuff == 'cloth' else 0)
            E.set_material_instance_scalar_parameter_value(i, 'Moss', {'fieldstone': 1, 'blocks': .9, 'slate': .8, 'thatch': .8, 'clay': .6}.get(stuff, 0))
            E.update_material_instance(i)
            t = asset(f'{MAT}/MI_{stuff}{end}_thin') or tools.create_asset(f'MI_{stuff}{end}_thin', MAT, U.MaterialInstanceConstant, U.MaterialInstanceConstantFactoryNew())
            E.set_material_instance_parent(t, asset(f'{MAT}/M_StuffThin'))
            for p in ('Colour', 'Normal', 'Arm'):
                E.set_material_instance_texture_parameter_value(t, p, E.get_material_instance_texture_parameter_value(i, p))
            for p in ('Lit', 'Lift', 'Cloth', 'Moss'):
                E.set_material_instance_scalar_parameter_value(t, p, E.get_material_instance_scalar_parameter_value(i, p))
            E.update_material_instance(t)

    # Broken cloud and bare boughs between the moon and the ground.
    m = fresh('M_Clouds')
    m.set_editor_property('material_domain', U.MaterialDomain.MD_LIGHT_FUNCTION)
    mx, my, mz = MOON['from']
    e = custom(m, NOISE + f'float2 q = P.xy - P.z * float2({mx / mz:.4f}, {my / mz:.4f});' + """
float cloud = smoothstep(0.34, 0.62, f.b(float3(q / 620 + Time * 0.012, 3)));
float bough = smoothstep(0.36, 0.52, f.b(float3(q.x / 75, q.y / 48, 7)));
float wild = smoothstep(2250, 2750, P.y);                                     // beyond the river no lamps burn: there the moon has to serve
return lerp(lerp(0.3, 1, cloud) * lerp(0.62, 1, bough) * 0.68, lerp(0.72, 1, cloud) * lerp(0.75, 1, bough), wild);""", {'P': (X(m, 'WorldPosition', -900, 0), ''), 'Time': (X(m, 'Time', -900, 100), '')}, {'return': 1})
    join(e, '', MP.MP_EMISSIVE_COLOR)
    finish(m)

    # Trees: dull as late autumn, and worn thin where one stands between the camera and the hero, who is always mid-picture.
    m = fresh('M_Tree')
    m.set_editor_properties({'used_with_instanced_static_meshes': True, 'two_sided': True, 'blend_mode': U.BlendMode.BLEND_MASKED, 'opacity_mask_clip_value': .4})
    t = X(m, 'TextureSampleParameter2D', -700, 0, parameter_name='Colour', texture=asset(f'{TEX}/T_wall_blocks_C'), sampler_type=ST.SAMPLERTYPE_COLOR)
    leaf = X(m, 'ScalarParameter', parameter_name='Leaf', default_value=0)
    join(X(m, 'TextureSampleParameter2D', -700, 300, parameter_name='Normal', texture=asset(f'{TEX}/T_wall_blocks_N'), sampler_type=ST.SAMPLERTYPE_NORMAL), 'RGB', MP.MP_NORMAL)
    e = custom(m, 'C *= Tint; return lerp(C, lerp(dot(C, float3(0.3, 0.5, 0.2)).xxx * float3(1.15, 0.95, 0.5), C, 0.35) * 0.9, Leaf);', {'C': (t, 'RGB'), 'Leaf': (leaf, ''), 'Tint': (X(m, 'VectorParameter', parameter_name='Tint', default_value=U.LinearColor(1, 1, 1, 1)), '')}, {'return': 3})
    join(e, '', MP.MP_BASE_COLOR), join(X(m, 'Constant', r=.9), '', MP.MP_ROUGHNESS), join(X(m, 'Constant', r=.15), '', MP.MP_SPECULAR)
    e = custom(m, """
float3 look = ResolvedView.ViewForward, to = P - Eye; float deep = dot(to, look), off = length(to - look * deep);
float a = Leaf > 0 ? A : 1;
if (deep < 3600 || deep > 4985) return a;                                  // the play camera hangs 51 m off; pictures are left whole
float keep = smoothstep(140, 340, off);
return keep > InterleavedGradientNoise(Parameters.SvPosition.xy, ResolvedView.StateFrameIndexMod8) ? a : 0;""", {'P': (X(m, 'WorldPosition', -900, 0), ''), 'Eye': (X(m, 'CameraPositionWS', -900, 100), ''), 'A': (t, 'A'), 'Leaf': (leaf, '')}, {'return': 1})
    join(e, '', MP.MP_OPACITY_MASK)
    finish(m)

    # Scanned things, each with its own pictures; leaves are cut out and lit from both sides.
    for leafy in (False, True):
        m = fresh('M_Scan_Leaf' if leafy else 'M_Scan')
        m.set_editor_properties({'used_with_instanced_static_meshes': True, 'two_sided': leafy, 'blend_mode': U.BlendMode.BLEND_MASKED if leafy else U.BlendMode.BLEND_OPAQUE, 'opacity_mask_clip_value': .35})
        t = {p: X(m, 'TextureSampleParameter2D', -700, 0, parameter_name=p, texture=asset(f'{TEX}/T_wall_blocks_{k}'), sampler_type=st) for p, k, st in (('Colour', 'C', ST.SAMPLERTYPE_COLOR), ('Normal', 'N', ST.SAMPLERTYPE_NORMAL), ('Arm', 'M', ST.SAMPLERTYPE_MASKS))}
        tint = X(m, 'VectorParameter', parameter_name='Tint', default_value=U.LinearColor(1, 1, 1, 1))
        e = custom(m, 'return saturate(lerp(dot(C, float3(0.3, 0.5, 0.2)).xxx * float3(1.06, 1, 0.9), C, 0.45) * Tint);', {'C': (t['Colour'], 'RGB'), 'Tint': (tint, '')}, {'return': 3})
        join(e, '', MP.MP_BASE_COLOR), join(t['Normal'], 'RGB', MP.MP_NORMAL), join(t['Arm'], 'G', MP.MP_ROUGHNESS)
        leafy or join(t['Arm'], 'R', MP.MP_AMBIENT_OCCLUSION)
        leafy and join(t['Colour'], 'A', MP.MP_OPACITY_MASK)
        finish(m)
    book = f'{os.environ["REALMS"]}/ue/scans.json'
    for slot, b in (json.load(open(book)) if os.path.exists(book) else {}).items():
        if 'scan' not in b or not asset(f'{TEX}/S_{slot}_C'):
            continue
        i = asset(f'{MAT}/MI_S_{slot}') or tools.create_asset(f'MI_S_{slot}', MAT, U.MaterialInstanceConstant, U.MaterialInstanceConstantFactoryNew())
        E.set_material_instance_parent(i, asset(f'{MAT}/M_Scan_Leaf' if any(k in slot for k in LEAFY) else f'{MAT}/M_Scan'))
        for p, k in (('Colour', 'C'), ('Normal', 'N'), ('Arm', 'M')):
            asset(f'{TEX}/S_{slot}_{k}') and E.set_material_instance_texture_parameter_value(i, p, asset(f'{TEX}/S_{slot}_{k}'))
        E.set_material_instance_vector_parameter_value(i, 'Tint', U.LinearColor(*((1.5, 1.7, 1) if any(k in slot for k in LEAFY) else (.62, .66, .7) if slot.startswith(('rock', 'namaq')) else (.8, .78, .75)), 1))
        E.update_material_instance(i)

    # The ground: eight scans, higher relief winning where two meet; earth and leaves creep over; water lies dark.
    m = fresh('M_Ground')
    m.set_editor_property('tangent_space_normal', False)
    m.set_editor_property('used_with_nanite', True) if 'used_with_nanite' in dir(m) else None
    ins = {'V': (X(m, 'VertexNormalWS', -900, 300), ''), 'P': (X(m, 'WorldPosition', -900, 0), ''), 'T': (X(m, 'Time', -900, 100), '')}
    for k in 'ABCD':
        ins['G' + k] = (X(m, 'TextureObject', texture=asset(f'{TEX}/T_ground_{k}'), sampler_type=ST.SAMPLERTYPE_LINEAR_COLOR), '')
    lays = GROUNDS[:7] + ['leaves']
    for n in lays:
        ins[n + 'C'] = (X(m, 'TextureObject', texture=asset(f'{TEX}/T_{n}_C'), sampler_type=ST.SAMPLERTYPE_COLOR), '')
        ins[n + 'N'] = (X(m, 'TextureObject', texture=asset(f'{TEX}/T_{n}_N'), sampler_type=ST.SAMPLERTYPE_NORMAL), '')
    S = 'View.MaterialTextureBilinearWrapedSampler'
    lay = lambda n, w, into: f"""{{ float w = {w}; if (w > 0.004) {{ float k = {1 / (SPAN[n][0] * 100):.6f}; float4 c = Texture2DSampleGrad({n}C, {S}, p * k, dx * k, dy * k);
  float2 b = Texture2DSampleGrad({n}N, {S}, p * k, dx * k, dy * k).rg * 2 - 1; w *= w * (0.1 + c.a);
  {into}c += float4(c.rgb, {SPAN[n][1]}) * w; {into}f += float3(b * {SPAN[n][2]}, c.a) * w; {into}s += w; }} }}
"""
    code = f"""
float2 p = P.xy, dx = ddx(p), dy = ddy(p), g = (p - float2({CX - WINDOW / 2}, {CY - WINDOW / 2})) / {WINDOW}.0;
float4 a = Texture2DSampleLevel(GA, View.MaterialTextureBilinearClampedSampler, g, 0), b2 = Texture2DSampleLevel(GB, View.MaterialTextureBilinearClampedSampler, g, 0), n = Texture2DSampleLevel(GC, View.MaterialTextureBilinearClampedSampler, g, 0);
float4 far = Texture2DSampleLevel(GD, View.MaterialTextureBilinearClampedSampler, g, 0);   // the bank beyond: dead leaves, puddles, how dry the grass is, how far over we are
float wet = b2.a;
a.g += wet;
float4 c_c = 0; float3 c_f = 0; float c_s = 0; float4 o_c = 0; float3 o_f = 0; float o_s = 0;
""" + ''.join(lay(n, ('a.r', 'a.g', 'a.b', 'a.a', 'b2.r', 'b2.g', 'b2.b')[i], 'c_') for i, n in enumerate(GROUNDS[:7])) + """
c_c /= max(c_s, 1e-4); c_f /= max(c_s, 1e-4);
float cover = saturate(n.r + (0.5 - c_f.z) * 0.5 - 0.1) * (1 - wet), strewn = far.r * smoothstep(0.15, 0.6, far.r + (0.5 - c_f.z) * 0.6);
cover = lerp(cover, max(cover * 0.5, strewn), far.a);
""" + lay('mud', 'cover * step(0.5, n.b) * (1 - strewn)', 'o_') + lay('leaves', 'cover * max(step(n.b, 0.5), strewn)', 'o_') + """
if (o_s > 0) { c_c = lerp(c_c, o_c / o_s, cover); c_f = lerp(c_f, o_f / o_s, cover); }
float3 land = c_c.rgb * (0.55 + 0.8 * n.g) * (0.7 + 0.45 * c_f.z);
float3 turf = lerp(float3(0.5, 0.95, 0.4), lerp(float3(0.55, 0.86, 0.42), float3(1.15, 0.95, 0.52), far.b), far.a);   // beyond the river it is half straw
land = lerp(land, turf * dot(land, float3(0.4, 0.5, 0.1)) * 1.25, (1 - cover * 0.6) * a.r * 0.6);
float2 slope = c_f.xy; R = c_c.a; Spec = 0.35;
// After rain: the low joints and worn hollows of stone hold water, and darken.
float stone = saturate(a.a + b2.r), pool = smoothstep(0.42, 0.72, n.b * 0.6 + n.g * 0.5 + (0.5 - c_f.z) * 0.35) * stone * (1 - cover);
float damp = smoothstep(0.02, 0.75, far.g), grain = Texture2DSampleLevel(mudC, View.MaterialTextureBilinearWrapedSampler, p / 61, 2).a;
float water = smoothstep(0.0, 0.13, far.g - 0.66 - (c_f.z - 0.5) * 0.55 - (grain - 0.5) * 0.3);   // the lowest part only, its rim broken by every bump
slope *= 1 - 0.96 * water; R = lerp(lerp(R, 0.42, damp * 0.8), 0.09, water); Spec = lerp(lerp(Spec, 0.3, damp), 0.5, water);
land = lerp(land, float3(0.028, 0.036, 0.043), water * 0.6); land *= (1 - 0.44 * damp) * (1 - 0.34 * far.a * saturate(a.g + cover * 0.7) * (1 - a.a)); pool = max(pool, water * 0.9);
land *= 1 - 0.3 * stone - 0.25 * pool; R = lerp(R * lerp(1, 0.72, stone), 0.13, pool * 0.85); slope *= 1 - 0.6 * pool; Spec = lerp(Spec, 0.5, stone);
float bank = smoothstep(0.03, 0.55, n.a), deep = smoothstep(0.45, 0.62, wet + (n.b - 0.5) * 0.1);
land *= 1 - 0.62 * bank; R = lerp(R, 0.3, bank * 0.8);
float2 w1 = Texture2DSampleLevel(mudN, View.MaterialTextureBilinearWrapedSampler, p / 1500 + float2(T * 0.008, T * 0.003), 4.5).rg - 0.5;
float2 w2 = Texture2DSampleLevel(mudN, View.MaterialTextureBilinearWrapedSampler, p / 800 - float2(T * 0.007, T * 0.005), 4.5).rg - 0.5;
land = lerp(land, lerp(land * 0.3, float3(0.003, 0.007, 0.008), smoothstep(0.5, 0.9, wet)), deep);
slope = lerp(slope, (w1 + w2) * 0.2, deep); R = lerp(R, 0.14, deep); Spec = lerp(Spec, 0.12, deep);
N = normalize(lerp(V, float3(0, 0, 1), max(pool * 0.85, deep)) + float3(slope * lerp(0.6, 1.6, deep), 0));
return land;"""
    e = custom(m, code, ins, {'return': 3, 'N': 3, 'R': 1, 'Spec': 1})
    join(e, 'return', MP.MP_BASE_COLOR) if E.connect_material_property(e, 'return', MP.MP_BASE_COLOR) else join(e, '', MP.MP_BASE_COLOR)
    join(e, 'N', MP.MP_NORMAL), join(e, 'R', MP.MP_ROUGHNESS), join(e, 'Spec', MP.MP_SPECULAR)
    finish(m)

    # Still water in the fountain, with the ground's ripples.
    m = fresh('M_Water')
    m.set_editor_property('tangent_space_normal', False)
    m.set_editor_property('used_with_instanced_static_meshes', True)
    e = custom(m, f"""
float2 p = P.xy;
float2 w = Texture2DSample(W, {S}, p / 210 + float2(T * 0.03, T * 0.02)).rg + Texture2DSample(W, {S}, p / 130 - float2(T * 0.02, T * 0.035)).rg - 1;
return normalize(float3(w * 0.1, 1));""", {'P': (X(m, 'WorldPosition', -900, 0), ''), 'T': (X(m, 'Time', -900, 100), ''), 'W': (X(m, 'TextureObject', texture=asset(f'{TEX}/T_mud_N'), sampler_type=ST.SAMPLERTYPE_NORMAL), '')}, {'return': 3})
    join(e, 'return', MP.MP_NORMAL) if E.connect_material_property(e, 'return', MP.MP_NORMAL) else join(e, '', MP.MP_NORMAL)
    join(X(m, 'Constant3Vector', constant=U.LinearColor(.006, .014, .017, 1)), '', MP.MP_BASE_COLOR), join(X(m, 'Constant', r=.12), '', MP.MP_ROUGHNESS)
    finish(m)

    # Low mist: one sheet a hand above the water and the hollows, thick and thin by noise that drifts, gone where anything comes near it.
    m = fresh('M_Mist')
    m.set_editor_properties({'blend_mode': U.BlendMode.BLEND_TRANSLUCENT, 'shading_model': U.MaterialShadingModel.MSM_UNLIT, 'two_sided': False})
    e = custom(m, NOISE + f"""
float2 g = (P.xy - float2({CX - WINDOW / 2}, {CY - WINDOW / 2})) / {WINDOW}.0;
float river = Texture2DSampleLevel(GC, View.MaterialTextureBilinearClampedSampler, g, 3).a, land = Texture2DSampleLevel(GD, View.MaterialTextureBilinearClampedSampler, g, 4).a;
float2 q = P.xy + float2(T * 9, -T * 5);
float a = f.b(float3(q / 340, T * 0.03)), b = f.b(float3((P.xy - float2(T * 6, T * 11)) / 120, 4 + T * 0.05));
float low = smoothstep(0.48, 0.74, f.b(float3(P.xy / 620, 9)));
float thick = smoothstep(0.34, 0.78, a * 0.62 + b * 0.38) * max(smoothstep(0.1, 0.7, river) * 0.9, low * land * 0.34);
float2 edge = smoothstep(0, 0.18, UV) * smoothstep(1, 0.82, UV);
return thick * edge.x * edge.y * 0.62;""", {'P': (X(m, 'WorldPosition', -900, 0), ''), 'T': (X(m, 'Time', -900, 100), ''), 'UV': (X(m, 'TextureCoordinate', -900, 200), ''), 'GC': (X(m, 'TextureObject', texture=asset(f'{TEX}/T_ground_C'), sampler_type=ST.SAMPLERTYPE_LINEAR_COLOR), ''), 'GD': (X(m, 'TextureObject', texture=asset(f'{TEX}/T_ground_D'), sampler_type=ST.SAMPLERTYPE_LINEAR_COLOR), '')}, {'return': 1})
    fade = X(m, 'DepthFade', -200, 0, fade_distance_default=38)
    E.connect_material_expressions(e, '', fade, 'Opacity') or say('not joined', 'mist')
    join(fade, '', MP.MP_OPACITY), join(X(m, 'Constant3Vector', constant=U.LinearColor(.14, .2, .27, 1)), '', MP.MP_EMISSIVE_COLOR)
    finish(m)

    # Smoke from a fire that is out, or nearly: a thin rope that loosens as it climbs.
    m = fresh('M_Smoke')
    m.set_editor_properties({'blend_mode': U.BlendMode.BLEND_TRANSLUCENT, 'shading_model': U.MaterialShadingModel.MSM_UNLIT, 'two_sided': True})
    e = custom(m, NOISE + """
float2 p = float2(UV.x * 2 - 1, 1 - UV.y); float t = T * 0.32;
float sway = (f.b(float3(p.y * 1.6 - t, 3, t * 0.3)) - 0.5) * 1.5 * p.y;
float wide = 0.05 + 0.42 * p.y, x = (p.x - sway - 0.16 * p.y) / wide;
float body = exp(-x * x * 2.2) * smoothstep(0.18, 0.7, f.b(float3(p.x * 3.2 - sway * 2, p.y * 3.6 - t * 2.4, t * 0.5)));
return body * smoothstep(0, 0.07, p.y) * pow(saturate(1 - p.y), 0.9) * 0.55;""", {'UV': (X(m, 'TextureCoordinate', -700, 0), ''), 'T': (X(m, 'Time', -700, 100), '')}, {'return': 1})
    join(e, '', MP.MP_OPACITY), join(X(m, 'Constant3Vector', constant=U.LinearColor(.16, .18, .2, 1)), '', MP.MP_EMISSIVE_COLOR)
    finish(m)

    # Fire: the browser's own flame (realm3d/flames.ts), on a card that faces the lens.
    m = fresh('M_Flame')
    m.set_editor_properties({'blend_mode': U.BlendMode.BLEND_ADDITIVE, 'shading_model': U.MaterialShadingModel.MSM_UNLIT, 'two_sided': True})
    e = custom(m, """
struct F { float h(float2 p) { return frac(sin(dot(p, float2(127.1, 311.7))) * 43758.5453); }
 float n(float2 p) { float2 i = floor(p), f = frac(p); f = f * f * (3 - 2 * f); return lerp(lerp(h(i), h(i + float2(1, 0)), f.x), lerp(h(i + float2(0, 1)), h(i + float2(1, 1)), f.x), f.y); }
 float b(float2 p) { return n(p) * 0.55 + n(p * 2.1 + 3) * 0.28 + n(p * 4.3 + 7) * 0.17; } } f;
float2 p = float2(UV.x * 2 - 1, 1 - UV.y); float t = T * 1.5 + 2.3;
float x = p.x + (f.b(float2(p.x * 2.2, p.y * 2.6 - t * 1.7)) - 0.5) * 1.1 * p.y;
float k = 1 - abs(x) / (0.62 * pow(max(1 - p.y, 0), 0.75) + 0.02) + (f.b(float2(x * 3.4, p.y * 3 - t * 2.3)) - 0.52) * 2.2 * (0.25 + p.y);
k = saturate(k) * smoothstep(0, 0.1, p.y) * smoothstep(1, 0.7, p.y);
float3 c = lerp(float3(0.9, 0.09, 0.01), float3(1, 0.42, 0.05), smoothstep(0.08, 0.5, k));
return lerp(c, float3(1, 0.85, 0.45), smoothstep(0.5, 1, k)) * smoothstep(0.02, 0.35, k) * 3;""", {'UV': (X(m, 'TextureCoordinate', -700, 0), ''), 'T': (X(m, 'Time', -700, 100), '')}, {'return': 3})
    join(e, 'return', MP.MP_EMISSIVE_COLOR) if E.connect_material_property(e, 'return', MP.MP_EMISSIVE_COLOR) else join(e, '', MP.MP_EMISSIVE_COLOR)
    finish(m)

    # Blood: drops in the air, and what they leave on the ground.
    m = fresh('M_BloodDrop')
    m.set_editor_property('used_with_instanced_static_meshes', True)
    join(X(m, 'Constant3Vector', constant=U.LinearColor(.07, .003, .002)), '', MP.MP_BASE_COLOR), join(X(m, 'Constant3Vector', constant=U.LinearColor(.002, .0001, .0001)), '', MP.MP_EMISSIVE_COLOR), join(X(m, 'Constant', r=.22), '', MP.MP_ROUGHNESS)
    finish(m)
    for name, code in (('M_BloodStain', """
float2 p = UV * 2 - 1; float d = length(p), a = atan2(p.y, p.x);
float edge = 0.34 + 0.5 * f.b(float3(cos(a) * 2.2, sin(a) * 2.2, P.x * 0.07 + P.y * 0.05)) + 0.2 * (f.b(float3(p * 7, P.x * 0.1)) - 0.5);
return smoothstep(edge, edge - 0.12, d) * 0.88;"""), ('M_BloodSpatter', """
// Drops that have hit the ground: thrown outward, long where they flew far, and flat.
float2 p = UV * 2 - 1; float d = length(p), a = atan2(p.y, p.x) / 6.2832 + 0.5, seed = frac(P.x * 0.0137 + P.y * 0.0219), o = 0;
for (int k = 0; k < 3; k++) {
  float n = k == 0 ? 13 : k == 1 ? 21 : 34, rows = k == 0 ? 3 : k == 1 ? 5 : 8;
  float2 g = float2(a * n, d * rows), c = floor(g); c.x = fmod(c.x, n);
  float3 h = frac(sin(float3(dot(c, float2(127.1, 311.7)), dot(c, float2(269.5, 183.3)), dot(c, float2(419.2, 371.9))) + seed * 97 + k * 13) * 43758.5453);
  float2 q = (frac(g) - 0.28 - 0.44 * h.xy) * float2(6.2832 * d / n, 1.0 / rows);
  float r = (0.008 + 0.022 * h.z * h.z) * (k == 0 ? 1.5 : 1);
  float there = step(h.x * 0.55 + h.y * 0.45, 0.62 - 0.55 * d);
  o = max(o, there * smoothstep(r, r * 0.6, length(q * float2(1, lerp(1, 0.45, d)))));
}
return o * 0.9 * smoothstep(1, 0.9, d);""")):
        m = fresh(name)
        m.set_editor_properties({'material_domain': U.MaterialDomain.MD_DEFERRED_DECAL, 'blend_mode': U.BlendMode.BLEND_TRANSLUCENT})
        e = custom(m, NOISE + code, {'UV': (X(m, 'TextureCoordinate', -700, 0), ''), 'P': (X(m, 'ActorPositionWS', -700, 100), '')}, {'return': 1})
        fade = X(m, 'Multiply', -100, 0)
        E.connect_material_expressions(e, '', fade, 'A'), E.connect_material_expressions(X(m, 'DecalLifetimeOpacity', -300, 200), '', fade, 'B') or say('not joined', name)
        join(fade, '', MP.MP_OPACITY)
        join(X(m, 'Constant3Vector', constant=U.LinearColor(.030, .0022, .0016)), '', MP.MP_BASE_COLOR), join(X(m, 'Constant', r=.62), '', MP.MP_ROUGHNESS), join(X(m, 'Constant', r=.2), '', MP.MP_SPECULAR)
        finish(m)
    m = fresh('M_Spark')
    m.set_editor_properties({'shading_model': U.MaterialShadingModel.MSM_UNLIT, 'used_with_instanced_static_meshes': True})
    join(X(m, 'Constant3Vector', constant=U.LinearColor(9, 3.4, .8)), '', MP.MP_EMISSIVE_COLOR)
    finish(m)

    # People: a cold edge on everyone, and round a foe under the pointer a warm line, which is the same body swollen and seen from within.
    m = fresh('M_Rim')
    m.set_editor_properties({'blend_mode': U.BlendMode.BLEND_ADDITIVE, 'shading_model': U.MaterialShadingModel.MSM_UNLIT, 'used_with_skeletal_mesh': True})
    e = custom(m, 'float edge = 1 - saturate(dot(normalize(N), normalize(V))); return float3(0.3, 0.52, 1) * edge * edge * edge * lerp(0.35, 1, saturate(N.z + 0.4)) * 0.11;',
               {'N': (X(m, 'VertexNormalWS', -700, 0), ''), 'V': (X(m, 'CameraVectorWS', -700, 100), '')}, {'return': 3})
    join(e, '', MP.MP_EMISSIVE_COLOR)
    finish(m)
    for name, colour in (('M_Outline', (1.5, .62, .16)), ('M_OutlineHero', (.55, .75, 1.1))):
        m = fresh(name)
        m.set_editor_properties({'blend_mode': U.BlendMode.BLEND_MASKED, 'shading_model': U.MaterialShadingModel.MSM_UNLIT, 'two_sided': True, 'used_with_skeletal_mesh': True})
        join(X(m, 'Constant3Vector', constant=U.LinearColor(*colour)), '', MP.MP_EMISSIVE_COLOR)
        join(custom(m, 'return Side < 0 ? 1 : 0;', {'Side': (X(m, 'TwoSidedSign', -700, 0), '')}, {'return': 1}), '', MP.MP_OPACITY_MASK)
        # Pushed back behind the body, so that only what shows past its edge is seen and not every fold; less so near the ground, or it would sink.
        place = X(m, 'WorldPosition', -700, 300, world_position_shader_offset=U.WorldPositionIncludedOffsets.WPT_EXCLUDE_ALL_SHADER_OFFSETS)
        join(custom(m, 'return normalize(N) * 1.1 + ResolvedView.ViewForward * clamp((P.z - 8) * 1.1, 0, 35);', {'N': (X(m, 'VertexNormalWS', -700, 200), ''), 'P': (place, '')}, {'return': 3}), '', MP.MP_WORLD_POSITION_OFFSET)
        finish(m)
    lib.save_directory(MAT, only_if_is_dirty=True, recursive=True)
    say('materials made')


# The light. Exposure is set by hand: 1 is white before the film curve.
MOON = {'from': (-26, -12, 27), 'colour': (.42, .6, 1), 'lux': 9.5}
WARM, FIRE, RUNE = (1, .40, .11), (1, .32, .07), (.25, .6, 1)
EXPOSURE = 0.3
PEOPLE = 3.0   # lux, of the soft light that falls on people alone
LENS = {'yaw': -135, 'pitch': -50, 'fov': 20, 'across': 2500, 'at': (1800, 1400, 60)}


def place(root):
    import unreal
    U = unreal
    V, C = U.Vector, U.LinearColor
    levels = actors = U.EditorLevelLibrary  # the newer editor subsystems do not exist in a commandlet
    if U.EditorAssetLibrary.does_asset_exist(LEVEL):
        levels.load_level(LEVEL)
        for a in actors.get_all_level_actors():
            actors.destroy_actor(a)
    elif not levels.new_level(LEVEL):
        raise RuntimeError('no level')
    d = json.load(open(f'{root}/ue/layout.json'))
    subs = U.get_engine_subsystem(U.SubobjectDataSubsystem)
    data = U.SubobjectDataBlueprintFunctionLibrary

    def crowd(name, mesh, at, shadow=True, far=0):
        a = actors.spawn_actor_from_class(U.Actor, V(0, 0, 0))
        a.set_actor_label(name)
        p = U.AddNewSubobjectParams()
        p.set_editor_properties({'parent_handle': subs.k2_gather_subobject_data_for_instance(a)[0], 'new_class': U.InstancedStaticMeshComponent})
        h, why = subs.add_new_subobject(p)
        c = data.get_object(data.get_data(h))
        c.set_editor_property('mobility', U.ComponentMobility.STATIC if name.startswith('B_') else U.ComponentMobility.MOVABLE)
        c.set_static_mesh(mesh)
        c.set_cast_shadow(shadow)
        c.set_collision_enabled(U.CollisionEnabled.NO_COLLISION)   # `town` writes plain boxes for what is solid
        c.set_editor_property('can_ever_affect_navigation', False)
        if name.startswith(('B_tomb', 'B_cross')):   # their faces turn from the moon: the soft light that people have falls on them too
            c.set_editor_property('lighting_channels', U.LightingChannels(channel0=True, channel1=True, channel2=True))
        shadow or c.set_editor_property('affect_dynamic_indirect_lighting', False)
        c.add_instances([U.Transform(V(x, y, z), U.Rotator(roll=(more or (0, 0))[1], pitch=(more or (0, 0))[0], yaw=yaw), V(s, s, sz)) for x, y, z, yaw, s, sz, *more in at], False, True)
        return c
    done = 0
    for name, s in d['sets'].items():
        mesh = mesh_in(f'{BUILT if name.startswith("B_") else PROPS}/{name}')
        if mesh and s['at']:
            crowd(name, mesh, s['at'], not name.startswith(('grass', 'straw', 'fern')) and not any(k in name for k in LEAFY + ('namaq',)))
            done += len(s['at'])
    say('placed', done)

    g = actors.spawn_actor_from_class(U.StaticMeshActor, V(CX, CY, -45))
    g.set_actor_label('Ground far off')
    g.static_mesh_component.set_static_mesh(asset('/Engine/BasicShapes/Plane'))
    g.static_mesh_component.set_material(0, asset(f'{MAT}/M_Ground'))
    g.set_actor_scale3d(V(WINDOW / 100, WINDOW / 100, 1))

    near = mesh_in(f'{PROPS}/G_sheet')
    g = actors.spawn_actor_from_class(U.StaticMeshActor, V(LENS['at'][0], LENS['at'][1], 0))
    g.set_actor_label('Ground')
    g.static_mesh_component.set_static_mesh(near)
    g.static_mesh_component.set_material(0, asset(f'{MAT}/M_Ground'))

    def lamp(label, at, candela, colour, reach, shadow, size=4):
        a = actors.spawn_actor_from_class(U.PointLight, V(*at))
        a.set_actor_label(label)
        c = a.point_light_component
        c.set_mobility(U.ComponentMobility.MOVABLE)
        c.set_editor_properties({'intensity_units': U.LightUnits.CANDELAS, 'attenuation_radius': reach, 'source_radius': size, 'soft_source_radius': 0, 'cast_shadows': shadow, 'volumetric_scattering_intensity': .3, 'contact_shadow_length': .03 if shadow else 0, 'specular_scale': .55})
        c.set_intensity(candela)
        c.set_light_color(C(*colour, 1))
        return c
    for l in d['lights']:
        n, (x, y, z), pane = l['of'], l['at'], l['pane']
        if l['colour'][2] > l['colour'][0]:
            lamp('Rune ' + n, (x, y + 45, z), .8, RUNE, 500, False)
        elif n == 'B_lamp':
            c = lamp('Lamp', (x, y, z - 42), 13, WARM, 1150, True, 30)
            y > 1700 and c.set_editor_property('specular_scale', .04)   # by the river their glare would lie on the water as a blob
        elif n == 'B_forge':
            pane or lamp('Forge', (x, y + 20, z + 50), 12, FIRE, 1000, True, 22)
        elif n.startswith('B_house'):
            lamp('Window' if pane else 'Door lantern', (x, y, z), 4 if pane else 9, WARM, 650 if pane else 900, not pane, 20 if pane else 10)
        else:
            lamp('Lantern ' + n, (x, y, z), 7, WARM, 700, True, 10)
    for x, y, z, *_ in d['sets'].get('S_stone_fire_pit', d['sets'].get('firepit'))['at']:
        lamp('Hearth fire', (x, y, 75), 42, FIRE, 1900, True, 42)
        f = actors.spawn_actor_from_class(U.StaticMeshActor, V(x, y, 78), U.Rotator(roll=90, pitch=0, yaw=LENS['yaw'] - 90))
        f.set_actor_label('Hearth flame')
        f.static_mesh_component.set_static_mesh(asset('/Engine/BasicShapes/Plane'))
        f.static_mesh_component.set_material(0, asset(f'{MAT}/M_Flame'))
        f.static_mesh_component.set_cast_shadow(False)
        f.set_actor_scale3d(V(1.1, 1.6, 1))

    mx, my, mz = MOON['from']
    s = actors.spawn_actor_from_class(U.DirectionalLight, V(CX, CY, 3000), U.MathLibrary.find_look_at_rotation(V(mx, my, mz), V(0, 0, 0)))
    s.set_actor_label('Moon')
    c = s.get_component_by_class(U.DirectionalLightComponent)
    c.set_mobility(U.ComponentMobility.MOVABLE)
    c.set_intensity(MOON['lux'])
    c.set_light_color(C(*MOON['colour'], 1))
    c.set_light_function_material(asset(f'{MAT}/M_Clouds'))
    c.set_editor_property('forward_shading_priority', 1)
    c.set_editor_properties({'light_source_angle': 2.2, 'dynamic_shadow_distance_movable_light': 20000, 'volumetric_scattering_intensity': .5, 'specular_scale': .3, 'contact_shadow_length': .03})
    s = actors.spawn_actor_from_class(U.DirectionalLight, V(CX, CY, 3000), U.MathLibrary.find_look_at_rotation(V(20, 9, 26), V(0, 0, 0)))
    s.set_actor_label('Moon thrown back by the mist')   # so that what turns from the moon still shows its shape
    c = s.get_component_by_class(U.DirectionalLightComponent)
    c.set_mobility(U.ComponentMobility.MOVABLE)
    c.set_intensity(1.7)
    c.set_light_color(C(.34, .55, 1, 1))
    c.set_editor_properties({'cast_shadows': False, 'specular_scale': 0, 'volumetric_scattering_intensity': 0, 'affect_global_illumination': False} if hasattr(c, 'affect_global_illumination') else {'cast_shadows': False, 'specular_scale': 0, 'volumetric_scattering_intensity': 0})
    # On people only, from the eye's own side and low: whoever fights shows legs and face, near the hero or not.
    s = actors.spawn_actor_from_class(U.DirectionalLight, V(CX, CY, 3000), U.MathLibrary.find_look_at_rotation(V(24, 15, 15), V(0, 0, 0)))
    s.set_actor_label('On people, from the eye')
    c = s.get_component_by_class(U.DirectionalLightComponent)
    c.set_mobility(U.ComponentMobility.MOVABLE)
    c.set_intensity(PEOPLE)
    c.set_light_color(C(.92, .88, .8, 1))
    c.set_editor_properties({'cast_shadows': False, 'specular_scale': .2, 'volumetric_scattering_intensity': 0, 'affect_translucent_lighting': False, 'lighting_channels': U.LightingChannels(channel0=False, channel1=True, channel2=False)})
    for x, y, *_ in d['sets'].get('B_embers', {'at': []})['at']:
        lamp('Embers', (x, y, 75), 15, FIRE, 1350, False, 25)
    for x, y, high, k in [(p[0], p[1], 3.4, 1) for p in d['sets'].get('B_embers_cold', {'at': []})['at']] + [(p[0], p[1], 2.6, .6) for p in d['sets'].get('B_embers', {'at': []})['at']]:
        f = actors.spawn_actor_from_class(U.StaticMeshActor, V(x, y, high * 50 + 12), U.Rotator(roll=90, pitch=0, yaw=LENS['yaw'] - 90))
        f.set_actor_label('Smoke')
        f.static_mesh_component.set_static_mesh(asset('/Engine/BasicShapes/Plane'))
        f.static_mesh_component.set_material(0, asset(f'{MAT}/M_Smoke'))
        f.static_mesh_component.set_cast_shadow(False)
        f.set_actor_scale3d(V(1.5 * k, high, 1))
    for name, at, size in (('River mist', (1800, 2230, 26), (64, 9)), ('Mist in the hollows', (1800, 3650, 34), (56, 24))):
        m = actors.spawn_actor_from_class(U.StaticMeshActor, V(*at))
        m.set_actor_label(name)
        m.static_mesh_component.set_static_mesh(asset('/Engine/BasicShapes/Plane'))
        m.static_mesh_component.set_material(0, asset(f'{MAT}/M_Mist'))
        m.static_mesh_component.set_cast_shadow(False)
        m.set_actor_scale3d(V(*size, 1))
    s = actors.spawn_actor_from_class(U.SkyLight, V(CX, CY, 2000))
    s.set_actor_label('Night sky')
    c = s.light_component
    c.set_mobility(U.ComponentMobility.MOVABLE)
    c.set_editor_properties({'source_type': U.SkyLightSourceType.SLS_SPECIFIED_CUBEMAP, 'cubemap': asset('/Engine/EngineResources/GrayLightTextureCube'), 'lower_hemisphere_is_black': True})
    c.set_intensity(4)
    c.set_light_color(C(.4, .6, 1, 1))
    s = actors.spawn_actor_from_class(U.ExponentialHeightFog, V(CX, CY, 0))
    s.set_actor_label('Mist')
    c = s.component
    c.set_editor_properties({'fog_density': .07, 'fog_height_falloff': 2.0, 'fog_max_opacity': .6, 'fog_inscattering_luminance': C(.004, .007, .012, 1),
                             'enable_volumetric_fog': True, 'volumetric_fog_distance': 9500, 'volumetric_fog_scattering_distribution': .3, 'volumetric_fog_extinction_scale': 1.0})
    v = actors.spawn_actor_from_class(U.PostProcessVolume, V(CX, CY, 0))
    v.set_actor_label('Look')
    v.set_editor_property('unbound', True)
    v.set_editor_property('settings', look())
    p, r = lens()
    a = actors.spawn_actor_from_class(U.CameraActor, p, r)
    a.set_actor_label('Town camera')
    a.camera_component.set_editor_properties({'field_of_view': LENS['fov'], 'constrain_aspect_ratio': True, 'aspect_ratio': 16 / 9})
    a.set_editor_property('auto_activate_for_player', U.AutoReceiveInput.PLAYER0)
    for a in actors.get_all_level_actors():
        for c in a.get_components_by_class(U.StaticMeshComponent):
            c.set_collision_enabled(U.CollisionEnabled.NO_COLLISION)
            c.set_editor_property('can_ever_affect_navigation', False)
    walk(actors)
    say('level saved', levels.save_current_level())


def walk(actors):
    """Where a path may lead: the town, the river and its far bank."""
    import unreal
    U = unreal
    v = actors.spawn_actor_from_class(U.NavMeshBoundsVolume, U.Vector(1800, 1500, 0))
    v.set_actor_label('Walkable town')
    side = v.get_actor_bounds(False)[1]
    want = (3400, 2500, 300)
    if min(side.x, side.y, side.z) > 1:
        v.set_actor_scale3d(U.Vector(*(w / s for w, s in zip(want, (side.x, side.y, side.z)))))
    say('walkable', v.get_actor_bounds(False))


def town(root, out):
    """Who lives in the first playable town and what is solid in it, for the game to read. Needs no engine."""
    import numpy as np
    land, d = json.load(open(f'{root}/lands/ember-isle.json')), json.load(open(f'{root}/ue/layout.json'))
    (c0, r0), (w, h) = land['origin'], land['size']
    flat = np.repeat(land['ground'][::2], land['ground'][1::2]).reshape(h, w)
    blocks = []
    add = lambda x0, y0, x1, y1, high: blocks.append({'x': round(float(x0 + x1) / 2, 1), 'y': round(float(y0 + y1) / 2, 1), 'wide': round(float(x1 - x0), 1), 'deep': round(float(y1 - y0), 1), 'high': round(high, 1)})
    near = lambda x, y, far=0: abs(x - 1800) < 3500 + far and abs(y - 1500) < 2600 + far

    wet = np.isin(flat, [i for i, n in enumerate(land['grounds']) if n in ('water', 'blackwater')])
    done = np.zeros_like(wet)
    for r, c in zip(*np.nonzero(wet)):
        if done[r, c] or not near((c + c0) * TILE, (r + r0) * TILE, 200):
            continue
        a = b = 1
        while c + a < w and wet[r, c + a] and not done[r, c + a]:
            a += 1
        while r + b < h and wet[r + b, c:c + a].all() and not done[r + b, c:c + a].any():
            b += 1
        done[r:r + b, c:c + a] = True
        add((c + c0) * TILE, (r + r0) * TILE, (c + c0 + a) * TILE, (r + r0 + b) * TILE, 250)

    for c, r, a, b in bridges(flat, land['grounds'], c0, r0):   # the same hump as build_bridge, in steps of a hand's breadth
        x0, y0, long = (c + c0) * TILE, (r + r0) * TILE, b * TILE
        n = int(long / 20)
        for i in range(n):
            z = (i + .5) / n - .5
            add(x0, y0 + long * i / n, x0 + a * TILE, y0 + long * (i + 1) / n, 100 * (.16 + .26 * math.cos(math.pi * z) ** 2))
        for x in (x0 + 5, x0 + a * TILE - 5):
            add(x - 6, y0, x + 6, y0 + long, 150)

    soft = ('grass', 'straw', 'fern', 'branches', 'log', 'shrub', 'B_bridge', 'B_bones', 'B_ribs', 'B_skull', 'B_toadstools', 'B_flowers', 'B_ivy', 'B_mound', 'B_sacks', 'S_namaqualand', 'S_wooden_broom', 'S_wooden_bucket', 'S_wooden_stool', 'S_jug', 'S_wooden_bowl', 'S_wicker', 'S_ceramic', 'S_wooden_lantern') + tuple('S_' + k for k in LEAFY)
    for name, s in d['sets'].items():
        if name.startswith(soft) and name != 'log' or not s['at']:
            continue
        j, data = read_glb(source(f'{root}/ue', name))
        corners = []
        for p in (p for m in j['meshes'] for p in m['primitives']):
            a = j['accessors'][p['attributes']['POSITION']]
            v = j['bufferViews'][a['bufferView']]
            step = v.get('byteStride', 12) // 4
            q = np.frombuffer(data, '<f4', a['count'] * step - step + 3, v.get('byteOffset', 0) + a.get('byteOffset', 0))
            corners.append(q[np.arange(a['count'])[:, None] * step + np.arange(3)])
        q = np.concatenate(corners) * 100
        if name.startswith(('B_arch', 'B_ruin', 'B_fence_rot', 'B_cart_broken', 'B_pillar', 'B_grave', 'B_tomb', 'B_cross', 'log')):   # these lie and lean, and one may walk under an arch: a box for each half metre of them
            for x, y, z, yaw, k, _, *more in s['at']:
                if name == 'log' and k < .4 or not near(x, y):
                    continue
                p, r, t = (math.radians(v) for v in (*(more or (0, 0)), yaw))
                sp, cp, sr, cr, sy, cy = math.sin(p), math.cos(p), math.sin(r), math.cos(r), math.sin(t), math.cos(t)
                axes = np.array([(cp * cy, cp * sy, sp), (sr * sp * cy - cr * sy, sr * sp * sy + cr * cy, -sr * cp), (-(cr * sp * cy + sr * sy), cy * sr - cr * sp * sy, cr * cp)])
                w = q[:, [0, 2, 1]] * k @ axes + (x, y, z)
                w = w[(w[:, 2] > 18) & (w[:, 2] < 110)]
                for a in np.unique(np.floor(w[:, :2] / 50), axis=0) if len(w) else ():
                    c = w[(np.floor(w[:, :2] / 50) == a).all(1)]
                    if len(c) > 2 and np.ptp(c[:, 0]) + np.ptp(c[:, 1]) > 8:
                        add(c[:, 0].min(), c[:, 1].min(), c[:, 0].max(), c[:, 1].max(), 250)
            continue
        q = q[(q[:, 1] > 15) & (q[:, 1] < 110)]
        if not len(q):
            continue
        for x, y, z, yaw, k, *_ in s['at']:
            if not near(x, y) or z > 20:
                continue
            t = math.radians(yaw)
            px, py = q[:, 0] * k, q[:, 2] * k
            px, py = x + px * math.cos(t) - py * math.sin(t), y + px * math.sin(t) + py * math.cos(t)
            add(px.min(), py.min(), px.max(), py.max(), 250)

    beast = next(c for c in json.load(open(f'{root}/creatures.json')) if c['id'] == 'bone-walker')
    people = [{'id': 'hero', 'name': 'You', 'kind': 'hero', 'look': 'P_hero', 'x': 1930, 'y': 1480, 'yaw': 45, 'tall': 186, 'health': 160, 'harm': 28, 'harmMost': 36, 'every': .75, 'speed': 420, 'bArmed': True}]
    # Keepers stand before their counters: behind them the awning would hide them from above. Mara keeps Kael's anvil. Each body is there twice, once at a stall and once about the town, in other cloth and of another height.
    for i, (who, look, tall, dye, x, y, yaw, stroll) in enumerate((
            ('Mara Voss', 'woman', 167, (1, 1, 1), 2500, 1045, 70, 0), ('Idris Calder', 'hooded', 179, (1, 1, 1), 1130, 1675, 70, 0), ('Edrin Kade', 'keeper', 176, (1, 1, 1), 1680, 1910, 70, 0),
            ('Davy Tarn', 'hooded', 174, (.72, .88, 1.05), 1420, 1400, 0, 420), ('Orla Stave', 'woman', 172, (1.1, .78, .7), 2150, 1330, 180, 450), ('Kael', 'keeper', 182, (.72, .66, .62), 1560, 960, 0, 500))):
        people.append({'id': f'folk{i}', 'name': who, 'kind': 'folk', 'look': look, 'x': x, 'y': y, 'yaw': yaw, 'stroll': stroll, 'tall': tall, 'dye': dict(zip('rgba', (*dye, 1))), 'speed': 105 + i * 6})
        stroll or add(x - 25, y - 25, x + 25, y + 25, 60)   # paths lead round who stands still
    for i, (x, y) in enumerate(((1800, 3080), (1330, 3260), (2330, 3420))):
        people.append({'id': f'dead{i}', 'name': beast['name'], 'kind': 'foe', 'look': 'bone_walker', 'x': x, 'y': y, 'yaw': -90, 'stroll': 180, 'tall': 175 + i * 5, 'health': beast['hp'], 'harm': beast['dmg'][0], 'harmMost': beast['dmg'][1],
                       'every': beast['rate'], 'sight': beast['sight'] * 5, 'speed': beast['speed'] * 5})
    json.dump({'people': people, 'blocks': blocks}, open(out, 'w'), indent=1)
    print('REALMS town', len(people), 'people', len(blocks), 'solid', out)
    return blocks


VIEWS = {'wide': {}, 'stall': {'at': (1810, 1860, 110), 'across': 1150}, 'door': {'at': (1100, 380, 190), 'across': 1250}}


def lens(view='wide'):
    import unreal
    LENS = {**globals()['LENS'], **VIEWS[view]}
    y, p = math.radians(LENS['yaw']), math.radians(LENS['pitch'])
    far = LENS['across'] / 2 / math.tan(math.radians(LENS['fov'] / 2))
    x0, y0, z0 = LENS['at']
    return unreal.Vector(x0 - math.cos(p) * math.cos(y) * far, y0 - math.cos(p) * math.sin(y) * far, z0 - math.sin(p) * far), unreal.Rotator(roll=0, pitch=LENS['pitch'], yaw=LENS['yaw'])


def look():
    import unreal
    U = unreal
    s = U.PostProcessSettings()
    want = {'auto_exposure_method': U.AutoExposureMethod.AEM_MANUAL, 'auto_exposure_apply_physical_camera_exposure': False, 'auto_exposure_bias': EXPOSURE,
            'dynamic_global_illumination_method': U.DynamicGlobalIlluminationMethod.LUMEN, 'reflection_method': U.ReflectionMethod.LUMEN,
            'lumen_final_gather_quality': 2.0, 'lumen_scene_lighting_quality': 2.0, 'bloom_intensity': .75, 'bloom_threshold': -1.0, 'vignette_intensity': .55, 'motion_blur_amount': 0.0,
            'film_grain_intensity': 0.0, 'ambient_occlusion_intensity': .6, 'color_saturation': U.Vector4(.94, .94, .94, 1), 'color_contrast': U.Vector4(1.14, 1.14, 1.14, 1)}
    for k, v in want.items():
        try:
            s.set_editor_property('override_' + k, True)
            s.set_editor_property(k, v)
        except Exception as e:
            say('look', k, e)
    return s


def shoot(to):
    import unreal
    U = unreal
    U.EditorLevelLibrary.load_level(LEVEL)
    world = U.EditorLevelLibrary.get_editor_world()
    for c in ('r.TextureStreaming 0', 'r.Lumen.ScreenProbeGather.TemporalFilterProbes 1', 'r.VolumetricFog 1', 'r.VolumetricFog.GridSizeZ 128'):
        U.SystemLibrary.execute_console_command(world, c)
    k = float(os.environ.get('SIZE', '1'))
    rt = U.RenderingLibrary.create_render_target2d(world, int(1920 * k), int(1080 * k), U.TextureRenderTargetFormat.RTF_RGBA8_SRGB)
    for view in os.environ.get('VIEW', 'wide').split(','):
        a = U.EditorLevelLibrary.spawn_actor_from_class(U.SceneCapture2D, *lens(view))
        c = a.capture_component2d
        c.set_editor_properties({'texture_target': rt, 'fov_angle': LENS['fov'], 'capture_source': U.SceneCaptureSource.SCS_FINAL_COLOR_LDR, 'capture_every_frame': False, 'capture_on_movement': False,
                                 'always_persist_rendering_state': True, 'post_process_settings': look(), 'post_process_blend_weight': 1.0})
        c.capture_scene()
        U.AutomationLibrary.finish_loading_before_screenshot()
        for _ in range(int(os.environ.get('FRAMES', '48'))):
            c.capture_scene()
        out = to if view == 'wide' else to.replace('.png', f'-{view}.png')
        U.RenderingLibrary.export_render_target(world, rt, os.path.dirname(out), os.path.basename(out))
        say('picture', out, os.path.exists(out))
        U.EditorLevelLibrary.destroy_actor(a)


# For playing rather than for pictures: drawn at 58% and built up again by TSR, no bounced light, few shadows.
PLAY = ('r.ScreenPercentage 58', 'r.AntiAliasingMethod 4', 'r.VolumetricFog 0', 'r.TranslucencyLightingVolume 0', 'r.ContactShadows 0')


def play(parts='cvars,shadows,small,lumen'):
    """Turns the running game to the play setting; parts lets each saving be measured alone."""
    import unreal
    U, parts = unreal, parts.split(',')
    world = U.find_object(None, f'{LEVEL}.{LEVEL.rsplit("/", 1)[1]}')
    every = lambda c: U.GameplayStatics.get_all_actors_of_class(world, c)
    if 'cvars' in parts:
        for c in PLAY:
            U.SystemLibrary.execute_console_command(world, c)
    lamps = [a.point_light_component for a in every(U.PointLight)]
    eye = U.Vector(*LENS['at'])
    near = sorted((c for c in lamps if c.get_editor_property('cast_shadows')), key=lambda c: c.get_world_location().distance(eye))
    fire = max(lamps, key=lambda c: c.get_editor_property('intensity'))
    for c in lamps:
        if 'shadows' in parts:
            c.set_cast_shadows(c == fire or c in near[:3])
        if 'small' in parts:
            c.set_attenuation_radius(c.get_editor_property('attenuation_radius') * .6)
    if 'lumen' in parts:
        v = every(U.PostProcessVolume)[0]
        s = v.get_editor_property('settings')
        s.set_editor_properties({'dynamic_global_illumination_method': U.DynamicGlobalIlluminationMethod.NONE, 'reflection_method': U.ReflectionMethod.NONE})
        v.set_editor_property('settings', s)
        sky = every(U.SkyLight)[0].light_component
        sky.set_intensity(sky.get_editor_property('intensity') * 1.5)
    say('play', *parts)


def photo(to):
    """Pictures from inside the running game. A commandlet's captures never stream Nanite's fine triangles in: only real frames do."""
    import unreal
    U = unreal
    world = U.find_object(None, f'{LEVEL}.{LEVEL.rsplit("/", 1)[1]}')
    cam, player = U.GameplayStatics.get_actor_of_class(world, U.CameraActor), U.GameplayStatics.get_player_controller(world, 0)
    views, wait, state = os.environ.get('VIEW', 'wide').split(','), int(os.environ.get('FRAMES', '90')), {'n': 0}

    def tick(_):
        i, k = divmod(state['n'], wait + 30)
        state['n'] += 1
        if i == len(views):
            U.unregister_slate_post_tick_callback(state['h'])
            say('pictures taken', len(views))
            return U.SystemLibrary.quit_game(world, player, U.QuitPreference.QUIT, False)
        if k == 0:
            cam.set_actor_location_and_rotation(*lens(views[i]), False, True)
            player.set_view_target_with_blend(cam, 0)
        elif k == wait:
            out = to if views[i] == 'wide' else to.replace('.png', f'-{views[i]}.png')
            U.SystemLibrary.execute_console_command(world, f'HighResShot 1 filename="{out}"', player)
    state['h'] = U.register_slate_post_tick_callback(tick)


if __name__ == '__main__' and len(sys.argv) > 2 and sys.argv[1] == 'prep':
    prep(sys.argv[2])
    sys.exit()

elif __name__ == '__main__' and len(sys.argv) > 3 and sys.argv[1] == 'town':
    town(sys.argv[2], sys.argv[3])
    sys.exit()

elif os.environ.get('STEP') and __name__ == '__main__':
    for step in os.environ['STEP'].split(','):
        {'import': lambda: import_all(os.environ['REALMS']), 'materials': materials, 'sounds': lambda: sounds(os.environ['REALMS']), 'people': lambda: people(os.environ['REALMS']), 'place': lambda: place(os.environ['REALMS']), 'shoot': lambda: shoot(os.environ['SHOT']), 'photo': lambda: photo(os.environ['SHOT']), 'play': lambda: play(os.environ.get('PLAY', 'cvars,shadows,small,lumen'))}[step]()
