"""Warfare Forge front door: build any spec (character or gun) into a compressed GLB.

    python scripts/warfare-forge/forge.py specs/characters/soldier.json specs/guns/*.json [--attachments]
        [--preview out.png] [--no-compress]

Spec kinds: base (players/), item (items/: one equippable piece + its skins), loadout (presets),
env (env/: city pieces, props, ground slabs; variants via "from" + "ops", see forge/library.py),
character (all-in-one NPCs and the undead), gun (guns/).

Runs on Blender-as-a-module (`pip install bpy`, Python 3.13). Writes to src/assets/warfare/models/
(characters/, guns/, guns/attachments/), then compresses each GLB with meshopt via
`npx @gltf-transform/cli` (the game loads them with MeshoptDecoder)."""
import json
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
ROOT = os.path.normpath(os.path.join(HERE, '..', '..'))
OUT = os.path.join(ROOT, 'src', 'assets', 'warfare', 'models')


def compress(path):
    tmp = path + '.tmp.glb'
    r = subprocess.run(['npx', '-y', '@gltf-transform/cli@4', 'meshopt', path, tmp], capture_output=True, text=True)
    if r.returncode == 0 and os.path.exists(tmp):
        os.replace(tmp, path)
        return True
    print('  (meshopt compression skipped:', (r.stderr or r.stdout).strip().splitlines()[-1:] , ')')
    return False


def main(argv):
    do_compress = '--no-compress' not in argv
    attachments = '--attachments' in argv
    specs = [a for a in argv if a.endswith('.json')]
    from forge import character, guns, util, modular
    built = []
    raw = set()
    base_spec = modular.load('base', 'players')
    for p in specs:
        spec = json.load(open(p))
        kind = spec.get('kind') or ('gun' if 'receiver' in spec else 'character')
        if kind == 'base':
            built.append(modular.build_base(spec, OUT)); print(f'{spec["id"]}: base body')
            continue
        if kind == 'item':
            paths = modular.build_item(spec, base_spec, OUT)
            built += paths; print(f'{spec["id"]}: {len(paths)} GLB (with skins)')
            continue
        if kind == 'env':
            from forge import env, library
            full = library.resolve(spec)
            path = os.path.join(OUT, 'env', spec['id'] + '.glb')
            os.makedirs(os.path.dirname(path), exist_ok=True)
            obj = env.build(full, path)
            raw.add(path)   # env GLBs ship uncompressed: the site's CSP has no 'wasm-unsafe-eval' for MeshoptDecoder
            built.append(path); print(f'{spec["id"]}: {util.tri_count(obj)} tris (env)')
            continue
        if kind == 'loadout':
            print(f'{spec["id"]}: loadout (preset, nothing to export; render it with preview.py)')
            continue
        if kind == 'character':
            mesh, rig, path = character.build(spec, os.path.join(OUT, 'characters'))
            print(f'{spec["id"]}: {util.tri_count(mesh)} tris')
        else:
            util.reset()
            obj, emp = guns.build_gun(spec)
            path = os.path.join(OUT, 'guns', spec['id'] + '.glb')
            guns.export(obj, emp, path)
            print(f'{spec["id"]}: {util.tri_count(obj)} tris')
        built.append(path)
    if attachments:
        for name in guns.ATTACHMENTS:
            util.reset()
            obj, emp = guns.build_attachment(name)
            path = os.path.join(OUT, 'guns', 'attachments', name + '.glb')
            guns.export(obj, emp, path)
            built.append(path)
    for path in built:
        if do_compress and path not in raw:
            compress(path)
        print(f'  {os.path.relpath(path, ROOT)}  {os.path.getsize(path) // 1024} KB')


if __name__ == '__main__':
    main(sys.argv[1:])
