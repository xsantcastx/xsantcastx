"""glTF binary export with the options the game expects.

Textures leave Blender as PNG; forge.py's compress step turns them into lossy WebP
(EXT_texture_webp, which three.js GLTFLoader reads natively). A material bake.py marked
`forge_specular` (the name of its baked specular image) gets that image embedded and
KHR_materials_specular pointing at it, so three.js uses each surface's own reflectance (matte cloth
~0.4%) instead of the 4% default that veils dark cloth and leather in white.

A material bake.py marked `forge_orm` gets occlusionTexture pointing at its own metallicRoughness
texture (ORM packing: R = baked AO), so ambient occlusion costs no extra bytes. `forge_master` and
`forge_instance` (the skin's master-material params) stay as material extras."""
import json
import struct
import zlib
import bpy


def glb(path, objects, animations=True, jpeg=True):
    """jpeg is kept for old callers; every texture is now PNG here and WebP after compression."""
    for o in bpy.context.view_layer.objects:
        o.select_set(False)
    for o in objects:
        o.select_set(True)
        # the glTF exporter calls validate() itself and only warns "Mesh ... is not valid" when that
        # repaired something; repair here first and say what it was, so the export log stays clean
        if o.type == 'MESH' and o.data.validate(verbose=True, clean_customdata=False):
            print(f'forge: repaired invalid mesh data in {o.data.name} (see the validate lines above)')
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.export_scene.gltf(
        filepath=path, export_format='GLB', use_selection=True,
        export_apply=False, export_yup=True,
        export_image_format='AUTO',
        export_animations=animations, export_animation_mode='ACTIONS',
        # sampled LINEAR keys: Blender's CUBICSPLINE tangents overshoot between keys, so the idle shook
        # the head ~9 cm at 8 Hz in Three.js. Sampling bakes the Bezier easing into plain linear keys.
        export_force_sampling=True, export_sampling_interpolation_fallback='LINEAR',
        export_optimize_animation_size=True,
        export_def_bones=False, export_skins=True, export_morph=False,
        export_tangents=False, export_extras=True,
    )
    finish(path)


def _png_alpha(img):
    """A Blender image's alpha as a grey+alpha PNG (white, alpha = value), top row first."""
    import numpy as np
    w, h = img.size
    px = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    a = (np.clip(px.reshape(h, w, 4)[::-1, :, 3], 0, 1) * 255 + 0.5).astype(np.uint8)
    la = np.empty((h, w, 2), dtype=np.uint8); la[..., 0] = 255; la[..., 1] = a
    rows = b''.join(b'\x00' + la[y].tobytes() for y in range(h))

    def chunk(t, d):
        return struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    return (b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 4, 0, 0, 0))
            + chunk(b'IDAT', zlib.compress(rows, 9)) + chunk(b'IEND', b''))


def finish(path):
    """Rewrite the GLB's materials: embed the baked specular image + KHR_materials_specular for
    materials flagged forge_specular, add occlusionTexture (= the ORM texture) for forge_orm, and
    turn the forge_instance JSON string into a real extras object."""
    raw = open(path, 'rb').read()
    jlen = struct.unpack_from('<I', raw, 12)[0]
    doc = json.loads(raw[20:20 + jlen])
    blen = struct.unpack_from('<I', raw, 20 + jlen)[0] if len(raw) > 20 + jlen else 0
    binc = bytearray(raw[28 + jlen:28 + jlen + blen])
    hit = spec_used = False
    for m in doc.get('materials', []):
        ex = m.get('extras') or {}
        iname = ex.pop('forge_specular', None)
        orm = ex.pop('forge_orm', None)
        if isinstance(ex.get('forge_instance'), str):
            try:
                ex['forge_instance'] = json.loads(ex['forge_instance'])
            except ValueError:
                pass
            hit = True
        if not ex:
            m.pop('extras', None)
        pbr = m.get('pbrMetallicRoughness', {})
        if orm is not None and 'metallicRoughnessTexture' in pbr and 'occlusionTexture' not in m:
            occ = {'index': pbr['metallicRoughnessTexture']['index']}
            if float(orm) != 1.0:
                occ['strength'] = float(orm)
            m['occlusionTexture'] = occ
            hit = True
        img = bpy.data.images.get(iname) if isinstance(iname, str) else None
        tex = pbr.get('baseColorTexture')
        if iname is not None:
            hit = True
        if img is None or tex is None:
            continue
        data = _png_alpha(img)
        binc += b'\x00' * (-len(binc) % 4)
        doc.setdefault('bufferViews', []).append({'buffer': 0, 'byteOffset': len(binc), 'byteLength': len(data)})
        binc += data
        doc.setdefault('images', []).append({'name': iname, 'mimeType': 'image/png', 'bufferView': len(doc['bufferViews']) - 1})
        t = {'source': len(doc['images']) - 1}
        if 'sampler' in doc['textures'][tex['index']]:
            t['sampler'] = doc['textures'][tex['index']]['sampler']
        doc['textures'].append(t)
        m.setdefault('extensions', {})['KHR_materials_specular'] = {
            'specularFactor': 1.0, 'specularTexture': {'index': len(doc['textures']) - 1}}
        spec_used = True
    if not hit:
        return
    binc += b'\x00' * (-len(binc) % 4)
    if doc.get('buffers'):
        doc['buffers'][0]['byteLength'] = len(binc)
    if spec_used:
        used = doc.setdefault('extensionsUsed', [])
        if 'KHR_materials_specular' not in used:
            used.append('KHR_materials_specular')
    js = json.dumps(doc, separators=(',', ':')).encode()
    js += b' ' * (-len(js) % 4)
    out = (struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(binc))
           + struct.pack('<II', len(js), 0x4E4F534A) + js + struct.pack('<II', len(binc), 0x004E4942) + bytes(binc))
    open(path, 'wb').write(out)


add_specular = finish          # old name
