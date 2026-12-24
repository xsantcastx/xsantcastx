/**
 * gun-portrait.ts — photographs a gun for the gun screen, side on with its muzzle to the left, wearing its skin and every
 * attachment on its socket, and the armoury behind it. Drawn off screen with the game's own renderer, once per change, so
 * the screen costs no second WebGL context (phones allow few) and nothing while it stands open.
 */
import {
  type Object3D, AmbientLight, Box3, Color, DirectionalLight, Fog, HalfFloatType, type Material, type Mesh, MeshStandardMaterial, NoBlending,
  PerspectiveCamera, PMREMGenerator, PointLight, Scene, ShaderMaterial, type Texture, Vector3, type WebGLRenderer, WebGLRenderTarget,
} from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { type Mount, MOUNTS } from '../sim/items';
import type { Skin } from '../sim/skins';
import { gunFinish } from './fx/gun-finish';
import { buildGun, jointOf } from './gun-parts';

export interface GunShot {
  cv: HTMLCanvasElement;
  /** Where each mount sits on the picture, 0 to 1 from its top left. */
  at: Record<Mount, { x: number; y: number }>;
  /** The gun's own box on the picture, 0 to 1. */
  box: { x0: number; y0: number; x1: number; y1: number };
}

/** Lens: long, like a product photograph, so the gun keeps its true outline. */
const FOV = 12;
/** A pistol is not blown up to a rifle's length: the picture is never narrower than this many metres. */
const LEAST_WIDE = 0.5;
/** The gun's textures are dark steel for the street's hard light; a skin is lifted like models.ts does it. */
const PAINT_LIFT = 1.5;

/** Straight-alpha sRGB with a soft shoulder, so bright edges roll off instead of clipping. */
const develop = new ShaderMaterial({
  uniforms: { shot: { value: null as Texture | null }, exposure: { value: 1 } },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
  fragmentShader: `uniform sampler2D shot; uniform float exposure; varying vec2 vUv;
    void main() {
      vec4 c = texture2D(shot, vUv);
      vec3 x = max(c.rgb / max(c.a, 0.001), 0.0) * exposure;
      x = clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); // Narkowicz's ACES fit
      gl_FragColor = vec4(mix(12.92 * x, 1.055 * pow(x, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, x)), c.a);
    }`,
  blending: NoBlending, depthTest: false, depthWrite: false, toneMapped: false,
});

/** Render a scene off screen and hand it back as a canvas. */
function photograph(renderer: WebGLRenderer, scene: Scene, cam: PerspectiveCamera, w: number, h: number, exposure: number): HTMLCanvasElement {
  const raw = new WebGLRenderTarget(w, h, { type: HalfFloatType, samples: 4 }), print = new WebGLRenderTarget(w, h);
  const before = renderer.getRenderTarget(), alpha = renderer.getClearAlpha(), px = new Uint8Array(w * h * 4);
  const quad = new FullScreenQuad(develop);
  renderer.setClearAlpha(0);
  renderer.setRenderTarget(raw);
  renderer.clear();
  renderer.render(scene, cam);
  develop.uniforms['shot'].value = raw.texture;
  develop.uniforms['exposure'].value = exposure;
  renderer.setRenderTarget(print);
  renderer.clear();
  quad.render(renderer);
  renderer.readRenderTargetPixels(print, 0, 0, w, h, px);
  renderer.setRenderTarget(before);
  renderer.setClearAlpha(alpha);
  develop.uniforms['shot'].value = null;
  raw.dispose(); print.dispose(); quad.dispose();
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const g = cv.getContext('2d')!, out = g.createImageData(w, h), row = w * 4;
  for (let y = 0; y < h; y++) out.data.set(px.subarray((h - 1 - y) * row, (h - y) * row), y * row);
  g.putImageData(out, 0, 0);
  return cv;
}

/** Reflections for bare metal: three.js's own studio room, made once per renderer. */
const rooms = new WeakMap<WebGLRenderer, Texture>();
function studio(renderer: WebGLRenderer): Texture {
  let tex = rooms.get(renderer);
  if (!tex) {
    const gen = new PMREMGenerator(renderer);
    tex = gen.fromScene(new RoomEnvironment(), 0.03).texture;
    gen.dispose();
    rooms.set(renderer, tex);
  }
  return tex;
}

/** Plain copies of the model's materials: the street's light and the figures' edge light stay in the street. */
function clean(o: Object3D, made: Material[], paint?: Skin): void {
  o.traverse(m => {
    const mesh = m as Mesh;
    if (!mesh.isMesh) return;
    const mat = (mesh.material as MeshStandardMaterial).clone();
    if (paint) { mat.color.set(paint.color).multiplyScalar(PAINT_LIFT); mat.metalness = Math.min(mat.metalness, 0.35); gunFinish(mat, mesh, paint); }
    mesh.material = mat;
    made.push(mat);
  });
}

/** `gun` and `atts` are loose copies of the Forge's files (they are used up). */
export function shootGun(renderer: WebGLRenderer, gun: Object3D, weapon: string, atts: readonly (readonly [Mount, string, Object3D])[], paint: Skin | undefined, w: number, h: number): GunShot {
  const made: Material[] = [], scene = new Scene();
  clean(gun, made, paint);
  const side = gun.getObjectByName('socket_side');
  // Side pieces clip to the right rail, behind the gun from here: hang them on the near side, so you see what you fitted.
  if (side) { side.position.x = Math.abs(side.position.x); side.rotation.z = -side.rotation.z; }
  // A skin covers the barrel, stock and grip like the rest of the gun; what clips on keeps its own colour.
  for (const [mount, , o] of atts) clean(o, made, jointOf(weapon, mount) ? paint : undefined);
  buildGun(gun, weapon, atts);
  scene.add(gun);
  scene.environment = studio(renderer);
  scene.environmentIntensity = 0.55;
  // Barrel along +z, seen from +x: the muzzle points left. A warm lamp high on the left, a cold edge from behind.
  const lamp = new DirectionalLight(0xffc98a, 5.2), edge = new DirectionalLight(0x9fc0ff, 4.4), fill = new DirectionalLight(0xffe2c0, 1.3);
  lamp.position.set(2.2, 3, 1.8); edge.position.set(-2, 2.2, -1.6); fill.position.set(3, -0.6, -1);
  scene.add(lamp, edge, fill);
  scene.updateMatrixWorld(true);

  const box = new Box3().setFromObject(gun), mid = box.getCenter(new Vector3()), size = box.getSize(new Vector3());
  const tan = Math.tan((FOV * Math.PI) / 360), aspect = w / h;
  const far = Math.max((size.y * 1.03) / 2 / tan, Math.max(size.z * 1.02, LEAST_WIDE) / 2 / tan / aspect) + size.x / 2;
  const cam = new PerspectiveCamera(FOV, aspect, 0.05, far + 5);
  cam.position.set(mid.x + far, mid.y, mid.z);
  cam.lookAt(mid);
  cam.updateMatrixWorld(true);
  const spot = (v: Vector3) => { v.project(cam); return { x: (v.x + 1) / 2, y: (1 - v.y) / 2 }; };
  const at = {} as GunShot['at'];
  for (const m of MOUNTS) {
    const j = jointOf(weapon, m);
    // Point at the middle of a barrel or a stock, not at its joint.
    at[m] = spot(j ? new Vector3(0, j.at[1], m === 'barrel' ? (j.at[2] + box.max.z) / 2 : m === 'stock' ? (j.at[2] + box.min.z) / 2 : j.at[2])
      : gun.getObjectByName(`socket_${m}`)?.getWorldPosition(new Vector3()) ?? mid.clone());
  }
  const a = spot(new Vector3(mid.x, box.max.y, box.max.z)), b = spot(new Vector3(mid.x, box.min.y, box.min.z));
  const cv = photograph(renderer, scene, cam, w, h, 1.15);
  for (const m of made) m.dispose();
  return { cv, at, box: { x0: a.x, y0: a.y, x1: b.x, y1: b.y } };
}

/** The armoury behind the gun: `stand` places each piece; two soldiers wait in the dark. Out of focus, so small. */
export interface RoomPiece { o: Object3D; x: number; y?: number; z: number; turn?: number; scale?: number }
export function shootRoom(renderer: WebGLRenderer, pieces: readonly RoomPiece[], w: number, h: number): HTMLCanvasElement {
  const made: Material[] = [], scene = new Scene();
  scene.background = new Color(0x040405);
  scene.fog = new Fog(0x040405, 5, 15);
  for (const p of pieces) {
    clean(p.o, made);
    p.o.position.set(p.x, p.y ?? 0, p.z);
    p.o.rotation.y = p.turn ?? 0;
    if (p.scale) p.o.scale.multiplyScalar(p.scale);
    scene.add(p.o);
  }
  scene.add(new AmbientLight(0x8090a8, 0.25));
  // Lamps under the ceiling, like the panels in the reference: pools of light on the back wall and floor.
  for (const [x, z, c, n] of [[-3.4, -3.6, 0xdfe6ff, 16], [1.6, -4.4, 0xffd9a0, 14], [4.6, -2.6, 0xffb060, 10]] as const) {
    const l = new PointLight(c, n, 9, 1.8);
    l.position.set(x, 2.7, z);
    scene.add(l);
  }
  const cam = new PerspectiveCamera(42, w / h, 0.05, 40);
  cam.position.set(0, 1.25, 3.4);
  cam.lookAt(0, 1.15, -3);
  const cv = photograph(renderer, scene, cam, w, h, 1);
  for (const m of made) m.dispose();
  return cv;
}
