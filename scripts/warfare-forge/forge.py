"""Warfare Forge front door: build any spec (character or gun) into a compressed GLB.

    python scripts/warfare-forge/forge.py specs/characters/soldier.json specs/guns/*.json [--attachments[=id,id]]
        [--preview out.png] [--no-compress] [--lods] [--bases=base,base_female] [--no-icons]

Items are built once per base body in forge/modular.BASES (items/<id>.glb for the default male base,
items/<id>@<base>.glb for each other); --bases= limits a run, an item's own "bases" narrows it.

--lods (or a spec's "lods" block) also writes <id>_lod1.glb and <id>_lod2.glb (forge/lod.py).
A spec's "highpoly" block bakes a displaced high-poly copy onto the game mesh (forge/bake.py).
Every built item with an "inv" block, gun and attachment also gets its inventory icon and its entry in
src/assets/warfare/items.json (forge/icons.py; --no-icons skips both).

Spec kinds: base (players/), item (items/: one equippable piece + its skins), loadout (presets),
env (env/: city pieces, props, ground slabs; variants via "from" + "ops", see forge/library.py),
character (all-in-one NPCs and the undead), machine (machines/: the robots), gun (guns/).

Runs on Blender-as-a-module (`pip install bpy`, Python 3.13). Writes to src/assets/warfare/models/
(characters/, guns/, guns/attachments/), then compresses each GLB with meshopt via
`npx @gltf-transform/cli` (the game loads them with MeshoptDecoder)."""
import json
import os
import struct
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
ROOT = os.path.normpath(os.path.join(HERE, '..', '..'))
OUT = os.path.join(ROOT, 'src', 'assets', 'warfare', 'models')


# Largest maps of what the game draws, by model folder. The camera never comes closer than about 160 pixels
# to a tile (2 m), so more is memory a phone pays for and nobody sees. Pieces longer than BIG_M spread one
# map over a whole roof or car and keep what they were baked at (at 512 the roof tiles blur away).
MAP_PX = {'env': 512, 'characters': 512}
BIG_M = 3.0
WEBP_QUALITY = 80      # lossy colour/normal/roughness; alpha (specular) stays lossless


def longest_side(path):
    """Longest side (m) of an uncompressed GLB, from its POSITION bounds."""
    raw = open(path, 'rb').read()
    doc = json.loads(raw[20:20 + struct.unpack_from('<I', raw, 12)[0]])
    pos = [doc['accessors'][p['attributes']['POSITION']] for m in doc['meshes'] for p in m['primitives']]
    return max(max(a['max'][i] for a in pos) - min(a['min'][i] for a in pos) for i in range(3))


def compress(path, meshopt=True):
    """Textures to WebP, then meshopt geometry. Both via gltf-transform (WebP through sharp)."""
    tmp = path + '.tmp.glb'
    px = MAP_PX.get(os.path.basename(os.path.dirname(path)))
    cap = [['resize', '--width', str(px), '--height', str(px)]] if px and longest_side(path) <= BIG_M else []
    for step in cap + [['webp', '--quality', str(WEBP_QUALITY)], ['meshopt']][:2 if meshopt else 1]:
        r = subprocess.run(['npx', '-y', '@gltf-transform/cli@4', step[0], path, tmp, *step[1:]],
                           capture_output=True, text=True)
        if r.returncode != 0 or not os.path.exists(tmp):
            print(f'  ({step[0]} skipped:', (r.stderr or r.stdout).strip().splitlines()[-1:], ')')
            return False
        os.replace(tmp, path)
    return True


def main(argv):
    do_compress = '--no-compress' not in argv
    some = next((a.split('=', 1)[1].split(',') for a in argv if a.startswith('--attachments=')), None)
    attachments = some or '--attachments' in argv
    all_lods = '--lods' in argv
    specs = [a for a in argv if a.endswith('.json')]
    from forge import character, guns, util, modular, bake, lod
    only = next((a.split('=', 1)[1].split(',') for a in argv if a.startswith('--bases=')), None)
    built = []
    webp_only = set()                      # loot: WebP textures (no WASM needed), geometry left plain
    borrow = {}                            # built path -> the character file its clips come from
    lods = {}                              # built path -> (model type, spec "lods" block or None)
    base_spec = modular.load('base', 'players')
    for p in specs:
        spec = json.load(open(p))
        if isinstance(spec, dict):         # "game" budget and "highpoly" detail blocks (see forge/bake.py)
            bake.register(spec)
        n_before = len(built)
        kind = spec.get('kind') or ('gun' if 'receiver' in spec else 'character')
        if kind == 'base':
            built.append(modular.build_base(spec, OUT)); print(f'{spec["id"]}: base body')
            if all_lods or spec.get('lods'):
                lods[built[-1]] = ('character', spec.get('lods') if isinstance(spec.get('lods'), dict) else None)
            continue
        if kind == 'item':
            for base in spec.get('bases', modular.BASES):
                if only and base not in only:
                    continue
                paths = modular.build_item(spec, modular.load(base, 'players'), OUT, base)
                built += paths; print(f'{spec["id"]}@{base}: {len(paths)} GLB (with skins)')
                if all_lods or spec.get('lods'):
                    for bp in paths:
                        lods[bp] = ('item', spec.get('lods') if isinstance(spec.get('lods'), dict) else None)
            continue
        if kind == 'hair':                 # hair and beards: groom -> shell + cards (hair.py)
            import importlib.util as _iu
            _sp = _iu.spec_from_file_location('forge_hair', os.path.join(HERE, 'hair.py'))
            _hm = _iu.module_from_spec(_sp); _sp.loader.exec_module(_hm)
            for base in spec.get('bases', modular.BASES):
                if not only or base in only:
                    paths = _hm.build_spec(spec, base, OUT)
                    built += paths; print(f'{spec["id"]}@{base}: {len(paths)} GLB (hair)')
            continue
        if kind in ('env', 'loot'):
            from forge import env, library
            full = library.resolve(spec)
            path = os.path.join(OUT, kind, spec['id'] + '.glb')
            os.makedirs(os.path.dirname(path), exist_ok=True)
            obj = env.build(full, path)
            if kind == 'loot' or spec.get('swap_image'):
                webp_only.add(path)
            built.append(path); print(f'{spec["id"]}: {util.tri_count(obj)} tris (env)')
            continue
        if kind == 'loadout':
            print(f'{spec["id"]}: loadout (preset, nothing to export; render it with preview.py)')
            continue
        if kind == 'machine':              # the robots: rigid parts on bones, moved by the game (forge/machines.py)
            from forge import machines
            mesh, rig, path = machines.build(spec, os.path.join(OUT, 'characters'))
            machines.write_card()
            print(f'{spec["id"]}: {util.tri_count(mesh)} tris')
        elif kind == 'character':
            mesh, rig, path = character.build(spec, os.path.join(OUT, 'characters'))
            print(f'{spec["id"]}: {util.tri_count(mesh)} tris')
            if spec.get('maker'):          # its skins are files of their own, next to it
                built += [path[:-4] + f'_{v}.glb' for v in spec.get('variants', {})]
        else:
            util.reset()
            obj, emp = guns.build_gun(spec)
            path = os.path.join(OUT, 'guns', spec['id'] + '.glb')
            guns.export(obj, emp, path)
            print(f'{spec["id"]}: {util.tri_count(obj)} tris')
        built.append(path)
        if spec.get('clips_from'):
            borrow.update({bp: spec['clips_from'] for bp in built[n_before:]})
        if all_lods or spec.get('lods'):
            t = 'gun' if kind == 'gun' else 'character' if kind in ('character', 'base', 'machine') else 'item'
            for bp in built[n_before:]:
                lods[bp] = (t, spec.get('lods') if isinstance(spec.get('lods'), dict) else None)
    if attachments:
        for name in some or guns.ATTACHMENTS:
            util.reset()
            obj, emp = guns.build_attachment(name)
            path = os.path.join(OUT, 'guns', 'attachments', name + '.glb')
            guns.export(obj, emp, path)
            built.append(path)
            if all_lods:
                lods[path] = ('gun', None)
    for path in list(built):
        if path in lods:
            for lp, t in lod.make(path, *lods[path]):
                built.append(lp)
                if path in borrow:
                    borrow[lp] = borrow[path]
                print(f'  {os.path.basename(lp)}: {t} tris')
    for path in built:
        if do_compress:
            compress(path, meshopt=path not in webp_only)
            if path in borrow:             # same skeleton, same clips as the shipped soldier, every one of them
                tool, plain = os.path.join(HERE, 'glb_clips.mjs'), path + '.clips.glb'
                subprocess.run(['node', tool, 'unpack', os.path.join(OUT, 'characters', borrow[path] + '.glb'), plain], check=True)
                subprocess.run(['node', tool, 'graft', path, plain], check=True)
                os.remove(plain)
        print(f'  {os.path.relpath(path, ROOT)}  {os.path.getsize(path) // 1024} KB')
    if '--no-icons' not in argv:
        # inventory icons for what was built (items with an "inv" block, guns, attachments) + items.json
        from forge import icons
        made = {os.path.basename(p)[:-4] for p in built if '@' not in p and '_lod' not in p}
        cat = icons.catalogue()
        ids = [i for i, c in cat.items() if i in made or any(i + '_' + v in made for v in c['skins'])]
        if ids:
            icons.render_all(ids)
        else:
            icons.write_manifest(cat)


if __name__ == '__main__':
    main(sys.argv[1:])
