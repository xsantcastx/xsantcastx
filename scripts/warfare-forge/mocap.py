"""Import motion from Mesh2Motion's human clips (CC0, https://github.com/Mesh2Motion/mesh2motion-app,
static/assets/human/animations) into the Forge: one compact JSON per clip in forge/mocap_data/.

    git clone --depth 1 https://github.com/Mesh2Motion/mesh2motion-app /tmp/m2m
    python scripts/warfare-forge/mocap.py /tmp/m2m [clip ...]

What is kept is body-independent: for every Forge bone, how far the matching source bone has turned
from its rest pose (in the figure's own axes: X left, Y back, Z up), the source's limb directions at rest,
the way the right fist's grip points, and the pelvis track in leg lengths. forge/mocap.py puts it on any Forge body. Needs numpy only (plus npx
to unpack meshopt); nothing of the source rig or mesh ships."""
import json
import os
import subprocess
import sys
import tempfile
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(HERE, 'forge', 'mocap_data')
SOURCE = 'Mesh2Motion human animations, CC0 1.0'
FPS = 30

# our name -> source file, first and last second kept (None = to the end), loops?
CLIPS = {
    'crouch': ('crouch-idle', 0, None, True),
    'crouch_walk': ('crouch-walk', 0, None, True),
    'prone': ('pistol-prone', 0, None, True),
    'crawl': ('crawl', 0, None, True),
    'die_back': ('death-d', 0, None, False),
    'die_front': ('death-a', 1.15, None, False),
    'die_blown': ('hit-knockback-rm', 0.04, None, False),
    'die_spin': ('death-spin-rm', 0.25, 2.6, False),
    'die_drop': ('death-c', 0, 1.35, False),
    'throw': ('overhandthrow', 0.16, 0.95, False),
    'stand': ('rifle-idle', 0, None, True),
    'walk': ('rifle-walk', 0, None, True),
    'run': ('rifle-run', 0, None, True),
    'boss_walk': ('walk-large', 0, None, True),
    'dead_idle': ('zombie-idle-2', 0, None, True),
    'dead_walk': ('zombie-walk', 0, None, True),
    'dead_walk2': ('zombie-walk-2', 0, None, True),
    'dead_walk3': ('zombie-walk-3', 0, None, True),
    'dead_run': ('zombie-run', 0, None, True),
    'dead_claw': ('zombie-scratch', 0, None, False),
    'swing': ('one-hand-slash-combo', 0.18, 0.74, False),
}
# Clips cut off mid-tumble: this many frames more, easing where they lie into how another clip ends.
SETTLE = {'die_blown': ('die_back', 9)}
# Forge bone -> source bone, and the source child that gives a limb its direction
BONES = {'hips': 'pelvis', 'spine': 'spine_01', 'chest': 'spine_03', 'neck': 'neck_01', 'head': 'head'}
LIMBS = {}
for _s, _t in (('L', 'l'), ('R', 'r')):
    BONES.update({f'shoulder.{_s}': f'clavicle_{_t}', f'upper_arm.{_s}': f'upperarm_{_t}', f'forearm.{_s}': f'lowerarm_{_t}',
                  f'hand.{_s}': f'hand_{_t}', f'thigh.{_s}': f'thigh_{_t}', f'shin.{_s}': f'calf_{_t}',
                  f'foot.{_s}': f'foot_{_t}', f'toe.{_s}': f'ball_{_t}'})
    LIMBS.update({f'upper_arm.{_s}': f'lowerarm_{_t}', f'forearm.{_s}': f'hand_{_t}', f'hand.{_s}': f'middle_01_{_t}',
                  f'thigh.{_s}': f'calf_{_t}', f'shin.{_s}': f'foot_{_t}'})
UP = np.array([[1, 0, 0], [0, 0, -1], [0, 1, 0]], float)      # glTF (Y up, faces +Z) -> figure axes


def read_glb(path):
    import struct
    raw = open(path, 'rb').read()
    n = struct.unpack_from('<I', raw, 12)[0]
    doc, binc = json.loads(raw[20:20 + n]), raw[28 + n:]

    def acc(i):
        a = doc['accessors'][i]; v = doc['bufferViews'][a['bufferView']]
        c = {'SCALAR': 1, 'VEC3': 3, 'VEC4': 4}[a['type']]
        t, s = {5126: ('<f4', 1), 5122: ('<i2', 32767), 5120: ('i1', 127)}[a['componentType']]
        st = v.get('byteStride') or c * np.dtype(t).itemsize
        o = v.get('byteOffset', 0) + a.get('byteOffset', 0)
        return np.array([np.frombuffer(binc, t, c, o + k * st) for k in range(a['count'])], float) / s
    return doc, acc


def _mat(q):
    x, y, z, w = q / np.linalg.norm(q)
    return np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
                     [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                     [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])


def _quat(m):
    """Rotation matrix -> (w, x, y, z), by the largest eigenvector (stable for any angle)."""
    K = np.array([[m[0, 0] - m[1, 1] - m[2, 2], 0, 0, 0], [m[0, 1] + m[1, 0], m[1, 1] - m[0, 0] - m[2, 2], 0, 0],
                  [m[0, 2] + m[2, 0], m[1, 2] + m[2, 1], m[2, 2] - m[0, 0] - m[1, 1], 0],
                  [m[2, 1] - m[1, 2], m[0, 2] - m[2, 0], m[1, 0] - m[0, 1], np.trace(m)]]) / 3
    v = np.linalg.eigh(K)[1][:, -1]
    return np.array([v[3], v[0], v[1], v[2]])


def world(doc, acc, times):
    """Each node's world matrix (glTF axes) at each time."""
    nodes = doc['nodes']
    parent = {c: i for i, x in enumerate(nodes) for c in x.get('children', [])}
    tracks = {}
    for a in doc.get('animations', [])[:1]:
        for c in a['channels']:
            s = a['samplers'][c['sampler']]
            v = acc(s['output'])
            tracks[c['target']['node'], c['target']['path']] = (acc(s['input'])[:, 0], v[1::3] if s.get('interpolation') == 'CUBICSPLINE' else v)
    dur = max((t[-1] for t, _ in tracks.values()), default=0)

    def at(i, key, default, t):
        if (i, key) not in tracks:
            return np.array(nodes[i].get(key, default), float)
        T, V = tracks[i, key]
        if len(T) == 1:
            return V[0]
        j = min(max(int(np.searchsorted(T, t)), 1), len(T) - 1)
        u = np.clip((t - T[j - 1]) / (T[j] - T[j - 1]), 0, 1)
        a, b = V[j - 1], V[j]
        if key == 'rotation' and a @ b < 0:
            b = -b
        return a * (1 - u) + b * u

    out = []
    for t in (times(dur) if callable(times) else times):
        W = {}

        def w(i):
            if i not in W:
                M = np.eye(4)
                M[:3, :3] = _mat(at(i, 'rotation', [0, 0, 0, 1], t)) * at(i, 'scale', [1, 1, 1], t)
                M[:3, 3] = at(i, 'translation', [0, 0, 0], t)
                W[i] = w(parent[i]) @ M if i in parent else M
            return W[i]
        out.append({n['name']: w(i) for i, n in enumerate(nodes)})
    return out, dur


def _rot(M):
    R = M[:3, :3]
    return R / np.linalg.norm(R, axis=0)


def convert(rest, path, t0, t1, loop):
    frames, dur = world(*read_glb(path), lambda d: np.linspace(t0, t1 or d, max(2, round(((t1 or d) - t0) * FPS) + 1)))
    leg = rest['pelvis'][1, 3]
    out = {'source': f'{SOURCE}: {os.path.basename(path)}', 'fps': FPS, 'loop': loop,
           'dir': {b: [round(float(x), 4) for x in (lambda d: d / np.linalg.norm(d))(UP @ (rest[c][:3, 3] - rest[BONES[b]][:3, 3]))]
                   for b, c in LIMBS.items()},
           'hips': [[round(float(x), 4) for x in UP @ f['pelvis'][:3, 3] / leg] for f in frames], 'rot': {}}
    for b, s in BONES.items():
        R0 = _rot(rest[s]); prev = None; rows = []
        for f in frames:
            q = _quat(UP @ _rot(f[s]) @ R0.T @ UP.T)
            if prev is not None and q @ prev < 0:
                q = -q
            prev = q
            rows.append([round(float(x), 4) for x in q])
        out['rot'][b] = rows
    # where a blade in the right fist points: across the palm, little finger to forefinger
    out['grip'] = [[round(float(x), 4) for x in (lambda d: d / np.linalg.norm(d))(UP @ (f['index_01_r'][:3, 3] - f['pinky_01_r'][:3, 3]))]
                   for f in frames]
    return out


def settle(clip, name):
    other, n = SETTLE[name]
    end = json.load(open(os.path.join(DATA, other + '.json')))
    x, y, z = clip['hips'][-1]
    for k in range(1, n + 1):
        u = 1 - (1 - k / n) ** 2
        clip['hips'].append([x, y, round(z + (end['hips'][-1][2] - z) * u, 4)])
        clip['grip'].append(clip['grip'][-1])
        for b, rows in clip['rot'].items():
            a, e = np.array(rows[-k]), np.array(end['rot'][b][-1])
            q = a * (1 - u) + (e if a @ e >= 0 else -e) * u
            rows.append([round(float(v), 4) for v in q / np.linalg.norm(q)])


def unpack(src, dst):
    """Meshopt-packed GLBs are plain after this (gltfpack without compression keeps bones and clips)."""
    subprocess.run(['node', os.path.join(HERE, 'glb_clips.mjs'), 'unpack', src, dst], check=True)


def main(argv):
    folder = os.path.join(argv[0], 'static', 'assets', 'human', 'animations')
    os.makedirs(DATA, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        def plain(name):
            dst = os.path.join(tmp, name + '.glb')
            unpack(os.path.join(folder, name + '.glb'), dst)
            return dst
        rest = world(*read_glb(plain('rest-pose')), [0.0])[0][0]
        for name in argv[1:] or CLIPS:
            src, t0, t1, loop = CLIPS[name]
            clip = convert(rest, plain(src), t0, t1, loop)
            if name in SETTLE:
                settle(clip, name)
            with open(os.path.join(DATA, name + '.json'), 'w') as f:
                json.dump(clip, f, separators=(',', ':'))
            print(f'{name}: {len(clip["hips"])} frames from {src}')


if __name__ == '__main__':
    main(sys.argv[1:])
