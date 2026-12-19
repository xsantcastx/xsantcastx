"""LOD1 and LOD2 for any Forge GLB, made with meshoptimizer's simplifier (MIT licence) through its
own command-line packer `npx gltfpack`, then textures capped with `npx @gltf-transform/cli@4 resize`
(the tool forge.py already uses for WebP and meshopt). Both are free and MIT; their output is ours.

    <id>.glb        LOD0, the game mesh
    <id>_lod1.glb   about half the triangles, maps capped at half size
    <id>_lod2.glb   about a quarter of the triangles, maps capped at a quarter

meshoptimizer only collapses edges onto existing vertices, so UVs, skin weights and joints stay valid
and every LOD rebinds to the same skeleton by bone name, exactly like LOD0. Permissive mode (-sp)
lets it collapse across UV seams (without it the Forge's many seams stop it at ~80%: tried, a gun
went 2830 -> 2290 tris at any error); an error limit (a share of the mesh radius) still stops it
before a silhouette breaks, so thin plate parts keep more triangles than the ratio asks for rather
than shredding (the reason Blender's collapse decimate is not used here). Items lock their borders
(-slb): hems, sleeve ends and plate edges stay put, so layered pieces never open gaps. Named nodes,
materials and extras are kept (-kn -km -ke): bones, gun sockets and the master-material params.

Spec block (optional, any kind):   "lods": {"ratios": [0.5, 0.25], "error": [0.01, 0.03], "maps": [512, 256]}
Run with `forge.py ... --lods`, or on an existing file: `python forge/lod.py path/to/model.glb`."""
import json
import os
import struct
import subprocess
import sys

CLI = ['npx', '-y', '@gltf-transform/cli@4']
PACK = ['npx', '-y', 'gltfpack']
# Per model type (README tech briefs): triangle ratio, error limit and max map size for LOD1, LOD2.
DEFAULTS = {
    'character': {'ratios': [0.5, 0.25], 'error': [0.015, 0.03], 'maps': [512, 256], 'lock_border': False},
    'item': {'ratios': [0.5, 0.25], 'error': [0.015, 0.03], 'maps': [256, 128], 'lock_border': True},
    'gun': {'ratios': [0.5, 0.25], 'error': [0.015, 0.03], 'maps': [256, 128], 'lock_border': False},
}


def _run(args, cmd=CLI):
    r = subprocess.run(cmd + args, capture_output=True, text=True)
    if r.returncode != 0:
        raise RuntimeError((r.stderr or r.stdout).strip().splitlines()[-1:] or 'gltf-transform failed')


def tris(path):
    """Triangle count of a GLB (indexed or not), read from its JSON chunk."""
    raw = open(path, 'rb').read()
    jlen = struct.unpack_from('<I', raw, 12)[0]
    doc = json.loads(raw[20:20 + jlen])
    acc = doc.get('accessors', [])
    n = 0
    for mesh in doc.get('meshes', []):
        for p in mesh.get('primitives', []):
            if p.get('mode', 4) != 4:
                continue
            i = p.get('indices')
            n += (acc[i]['count'] if i is not None else acc[p['attributes']['POSITION']]['count']) // 3
    return n


def make(path, kind='item', cfg=None):
    """Write <path>_lod1.glb and <path>_lod2.glb next to path (uncompressed; forge.py compresses them
    with the rest). Returns [(lod_path, tris)]."""
    c = {**DEFAULTS.get(kind, DEFAULTS['item']), **(cfg or {})}
    base = path[:-4]
    out = []
    for i, ratio in enumerate(c['ratios'], 1):
        dst = f'{base}_lod{i}.glb'
        err = c['error'][min(i - 1, len(c['error']) - 1)]
        px = c['maps'][min(i - 1, len(c['maps']) - 1)]
        _run(['-i', path, '-o', dst, '-si', str(ratio), '-sp', '-se', str(err), '-noq', '-kn', '-km', '-ke']
             + (['-slb'] if c.get('lock_border') else []), PACK)
        _run(['resize', dst, dst, '--width', str(px), '--height', str(px)])
        out.append((dst, tris(dst)))
    return out


if __name__ == '__main__':
    for p in sys.argv[1:]:
        t0 = tris(p)
        for dst, t in make(p, 'gun' if '/guns/' in p else 'character' if '/characters/' in p else 'item'):
            print(f'{os.path.basename(dst)}: {t} tris ({t / max(t0, 1):.0%} of {t0})')
