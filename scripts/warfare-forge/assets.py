"""The Warfare asset library from the command line: find, inspect, derive and build any asset.

    python3 scripts/warfare-forge/assets.py index                      # rebuild library/registry.json
    python3 scripts/warfare-forge/assets.py search crate               # words match id, tags, category, about
    python3 scripts/warfare-forge/assets.py search --kind env --category props/lights
    python3 scripts/warfare-forge/assets.py get crate_wood_open        # entry + fully resolved spec
    python3 scripts/warfare-forge/assets.py tree crate_wood            # the asset and every variant made from it
    python3 scripts/warfare-forge/assets.py pieces                     # env piece types you can build from
    python3 scripts/warfare-forge/assets.py derive crate_wood crate_wood_bloody \\
        --ops '[{"materials": {"wood": {"blood": 0.6}}}]' --tags blood --about "Crate with blood on it"
    python3 scripts/warfare-forge/assets.py build crate_wood_bloody    # GLB (+ thumbnail for env)

Plain Python for everything except build (which runs the Forge on Blender-as-a-module:
$WARFARE_BPY, default /tmp/bpyenv/bin/python). The same functions back the MCP server
(mcp_server.py), so agents and people see the same library."""
import argparse
import json
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from forge import library  # noqa: E402

BPY = os.environ.get('WARFARE_BPY', '/tmp/bpyenv/bin/python')


def build(asset_id, thumb=True):
    paths = library.spec_paths()
    if asset_id not in paths:
        raise KeyError(f"no asset '{asset_id}'")
    log = subprocess.run([BPY, os.path.join(HERE, 'forge.py'), paths[asset_id]], capture_output=True, text=True)
    lines = [l for l in (log.stdout + log.stderr).splitlines() if 'tris' in l or 'KB' in l or 'Error' in l or 'error' in l]
    if thumb and '/env/' in paths[asset_id].replace(os.sep, '/'):
        subprocess.run([BPY, os.path.join(HERE, 'env_preview.py'), asset_id], capture_output=True, text=True)
    library.write_registry()
    return {'ok': log.returncode == 0, 'log': lines[-12:], 'asset': library.get(asset_id)}


def main(argv):
    ap = argparse.ArgumentParser(description='Warfare asset library')
    sub = ap.add_subparsers(dest='cmd', required=True)
    sub.add_parser('index')
    s = sub.add_parser('search'); s.add_argument('query', nargs='*'); s.add_argument('--kind'); s.add_argument('--category'); s.add_argument('--tag'); s.add_argument('--json', action='store_true')
    g = sub.add_parser('get'); g.add_argument('id')
    t = sub.add_parser('tree'); t.add_argument('id')
    sub.add_parser('pieces'); sub.add_parser('categories')
    d = sub.add_parser('derive'); d.add_argument('parent'); d.add_argument('id'); d.add_argument('--ops', required=True)
    d.add_argument('--tags', default=''); d.add_argument('--about', default='')
    b = sub.add_parser('build'); b.add_argument('id')
    a = ap.parse_args(argv)
    if a.cmd == 'index':
        print(f'{len(library.write_registry())} assets -> {os.path.relpath(library.REGISTRY)}')
    elif a.cmd == 'search':
        hits = library.search(' '.join(a.query), kind=a.kind, category=a.category, tag=a.tag)
        if a.json:
            print(json.dumps(hits, indent=1))
        for e in hits if not a.json else []:
            print(f"{e['id']:<28} {e['kind']:<10} {e['category']:<22} {'built' if e['built'] else 'spec only':<9} {e.get('about', '')[:70]}")
    elif a.cmd == 'get':
        print(json.dumps(library.get(a.id), indent=1))
    elif a.cmd == 'tree':
        reg = library.load_registry()
        kids = {}
        for e in reg:
            if e.get('from'):
                kids.setdefault(e['from'], []).append(e['id'])

        def show(i, depth):
            print('  ' * depth + i)
            for k in sorted(kids.get(i, [])):
                show(k, depth + 1)
        show(a.id, 0)
    elif a.cmd == 'pieces':
        for k, v in library.pieces().items():
            print(f'{k}: {v}\n')
    elif a.cmd == 'categories':
        for k, v in library.categories().items():
            print(f'{k:<26} {v}')
    elif a.cmd == 'derive':
        p = library.derive(a.parent, a.id, json.loads(a.ops), [t for t in a.tags.split(',') if t], a.about or None)
        print('wrote', os.path.relpath(p), '- build it with: assets.py build', a.id)
    elif a.cmd == 'build':
        print(json.dumps(build(a.id), indent=1))


if __name__ == '__main__':
    main(sys.argv[1:])
