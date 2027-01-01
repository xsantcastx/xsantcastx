// trees-page.js: runs in a browser (trees.mjs opens it): grows each tree of trees.json with ez-tree and hands back a GLB.
import * as THREE from 'three';
import { Tree } from '@dgreenheck/ez-tree';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';

const merge = (into, from) => { for (const [k, v] of Object.entries(from)) if (v && typeof v === 'object' && !Array.isArray(v) && into[k]) merge(into[k], v); else into[k] = v; return into; };
const load = url => new THREE.TextureLoader().loadAsync(url);
const shrink = (t, px, mask) => { const c = document.createElement('canvas'); c.width = c.height = px; c.getContext('2d').drawImage(t.image, 0, 0, px, px); const o = new THREE.CanvasTexture(c); o.wrapS = o.wrapT = THREE.RepeatWrapping; o.flipY = t.flipY; o.colorSpace = t.colorSpace; o.userData = { mimeType: mask ? 'image/png' : 'image/jpeg' }; return o; };

window.grow = async spec => {
  const tree = new Tree();
  tree.loadPreset(spec.preset);
  merge(tree.options, spec.options ?? {});
  tree.options.seed = spec.seed;
  tree.generate();
  await new Promise(r => setTimeout(r, 600)); // ez-tree's own pictures arrive late
  const out = new THREE.Group(), box = new THREE.Box3().setFromObject(tree), k = spec.height / (box.max.y - box.min.y);
  const bark = new THREE.MeshStandardMaterial({ name: 'bark', roughness: 0.95, color: spec.barkTint ?? '#ffffff' });
  bark.map = await load(`/bark/${spec.bark}_Diffuse.jpg`); bark.map.colorSpace = THREE.SRGBColorSpace; bark.normalMap = await load(`/bark/${spec.bark}_nor_gl.jpg`);
  bark.map = shrink(bark.map, 512); bark.normalMap = shrink(bark.normalMap, 512);
  const g = tree.branchesMesh.geometry.clone().scale(k, k, k), uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 2, uv.getY(i) * (spec.barkLong ?? 3));
  out.add(new THREE.Mesh(g, bark));
  if (!spec.bare) {
    const lm = tree.leavesMesh.material, leaf = new THREE.MeshStandardMaterial({ name: 'leaf', roughness: 0.9, alphaTest: 0.45, side: THREE.DoubleSide, color: spec.leafTint ?? '#ffffff' });
    leaf.map = shrink(lm.map, 256, true);
    out.add(new THREE.Mesh(tree.leavesMesh.geometry.clone().scale(k, k, k), leaf));
  }
  const buf = await new GLTFExporter().parseAsync(out, { binary: true });
  let s = ''; const b = new Uint8Array(buf); for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768));
  return { glb: btoa(s), tris: out.children.map(m => m.geometry.index.count / 3) };
};
window.ready = true;
