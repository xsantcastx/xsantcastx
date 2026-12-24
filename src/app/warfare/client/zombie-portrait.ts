/**
 * zombie-portrait.ts — the zombie maker's camera (zombie-maker.component.ts): one of the player's own dead on an empty
 * stage under lamps of its own, drawn off screen with the game's renderer and handed over as a canvas (see
 * gun-portrait.ts for why). Unlike the gun it lives, many pictures a second, so its targets and buffers are kept.
 */
import { AmbientLight, DirectionalLight, type Group, HalfFloatType, PerspectiveCamera, Scene, type SkinnedMesh, Vector3, type WebGLRenderer, WebGLRenderTarget } from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { setEdgeLight } from './fx/figure-light';
import { develop } from './gun-portrait';
import { modelRig } from './models';
import { LIGHT } from './world/lit';
import { lookKey, type ZombieLook } from '../sim/zombie-look';

/** What to look at from near by, for the little pictures on the buttons. */
export type Closeup = 'body' | 'head' | 'arms' | 'growth' | 'gore';

const FOV = 20, TAN = Math.tan((FOV * Math.PI) / 360);
/** The whole figure: metres shown from top to bottom, unless it stands taller, and across. The big ones still look bigger. */
const TALL = 1.55, WIDE = 1.5, WINGSPAN = 2.35;
/** How far a growth stands above its head. */
const ABOVE: Readonly<Record<ZombieLook['growth'], number>> = { none: 0, horns: 0.05, antlers: 0.58, spines: 0.3, crest: 0.25, wings: 0.45 };
/** Metres shown from top to bottom, what is looked at (a bone, or the height), and how far the lens looks down. */
const NEAR: Readonly<Record<Exclude<Closeup, 'body'>, { tall: number; at: string | number; down: number }>> = {
  head: { tall: 0.5, at: 'head', down: -0.12 }, arms: { tall: 0.62, at: 'handL', down: 0 }, growth: { tall: 1.22, at: 1.08, down: 0.05 }, gore: { tall: 0.95, at: 0.85, down: 0 },
};
const EXPOSURE = 1.5;

export class ZombieCamera {
  private readonly scene = new Scene();
  private readonly cam = new PerspectiveCamera(FOV, 1, 0.1, 40);
  private readonly raw = new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples: 4 });
  private readonly print = new WebGLRenderTarget(1, 1);
  private readonly quad = new FullScreenQuad(develop);
  private readonly cv = document.createElement('canvas');
  private px = new Uint8Array(4);
  private image = new ImageData(1, 1);
  private fig: Group | null = null;
  private key = '';
  /** How high the top of it is, and how wide it turns. */
  private top = 0;
  private wide = WIDE;
  private gone = false;

  constructor(private readonly renderer: WebGLRenderer) {
    // The figure faces +x, where the lens stands: a warm lamp high on the left, moonlight behind it for the edge.
    const lamp = new DirectionalLight(0xffd2a0, 4.6), edge = new DirectionalLight(0x9fc0ff, 4.2), fill = new DirectionalLight(0xc8d4e8, 1.1);
    lamp.position.set(3, 3.2, 2.4); edge.position.set(-2.4, 2.6, -2.2); fill.position.set(3, 0.6, -2.6);
    this.scene.add(lamp, edge, fill, new AmbientLight(0x9aa6b8, 1.1));
  }

  wears(key: string): boolean { return !!this.fig && this.key === key; }
  get empty(): boolean { return !this.fig; }

  /** Put this figure on the stage in place of the last. */
  wear(fig: Group, look: ZombieLook): void {
    this.strip();
    this.fig = fig;
    this.key = lookKey(look);
    modelRig(fig)?.mixer.setTime(0);
    fig.updateMatrixWorld(true);
    this.top = (modelRig(fig)?.bones.get('head')?.getWorldPosition(new Vector3()).y ?? 1.3) + 0.22 + Math.max(ABOVE[look.growth], look.body === 'brute' ? 0.42 : 0); // the big body has spikes of its own
    this.wide = look.growth === 'wings' ? WINGSPAN : WIDE;
    this.scene.add(fig);
  }

  /** The figure as it stands `time` seconds into its walk, turned by `turn`. The same canvas every time: copy it. */
  async shoot(w: number, h: number, turn: number, time: number, near?: Closeup): Promise<HTMLCanvasElement | null> {
    const fig = this.fig;
    if (!fig || this.gone) return null;
    const { renderer, raw, print, cam } = this;
    if (raw.width !== w || raw.height !== h) {
      raw.setSize(w, h); print.setSize(w, h);
      this.px = new Uint8Array(w * h * 4);
      this.image = new ImageData(w, h);
      this.cv.width = w; this.cv.height = h;
    }
    fig.rotation.y = turn;
    modelRig(fig)?.mixer.setTime(time);
    fig.updateMatrixWorld(true);
    this.aim(fig, w / h, near);

    const before = renderer.getRenderTarget(), alpha = renderer.getClearAlpha(), { wlColor, wlDir } = LIGHT, city = [wlColor.value, wlDir.value] as const;
    // The bodies' materials read the city's lamps and the hour: here it is always dusk, and nowhere in the city.
    wlColor.value = wlDir.value = null;
    setEdgeLight(0.5);
    renderer.setClearAlpha(0);
    renderer.setRenderTarget(raw);
    renderer.clear();
    renderer.render(this.scene, cam);
    develop.uniforms['shot'].value = raw.texture;
    develop.uniforms['exposure'].value = EXPOSURE;
    renderer.setRenderTarget(print);
    renderer.clear();
    this.quad.render(renderer);
    renderer.setRenderTarget(before);
    renderer.setClearAlpha(alpha);
    develop.uniforms['shot'].value = null;
    [wlColor.value, wlDir.value] = city;

    // Read back without holding up the page: a phone's GPU may still be busy with it.
    await renderer.readRenderTargetPixelsAsync(print, 0, 0, w, h, this.px);
    if (this.gone) return null;
    const row = w * 4;
    for (let y = 0; y < h; y++) this.image.data.set(this.px.subarray((h - 1 - y) * row, (h - y) * row), y * row);
    this.cv.getContext('2d')!.putImageData(this.image, 0, 0);
    return this.cv;
  }

  private aim(fig: Group, aspect: number, near?: Closeup): void {
    const at = new Vector3(), whole = !near || near === 'body', f = whole ? { tall: Math.max(TALL, this.top + 0.16), at: 0, down: 0.02 } : NEAR[near];
    if (typeof f.at === 'string') modelRig(fig)?.bones.get(f.at)?.getWorldPosition(at);
    else at.y = f.at;
    const far = Math.max(f.tall / 2 / TAN, whole ? this.wide / 2 / TAN / aspect : 0);
    // Its feet stay on the ground, however much is shown round it.
    if (whole) at.y = far * TAN * 0.85;
    this.cam.aspect = aspect;
    this.cam.position.set(at.x + far, at.y + far * f.down, at.z);
    this.cam.lookAt(at);
    this.cam.updateProjectionMatrix();
    this.cam.updateMatrixWorld(true);
  }

  /** Its bones' own texture goes; the shapes and materials are the models' and stay. */
  private strip(): void {
    if (!this.fig) return;
    const rig = modelRig(this.fig);
    rig?.mixer.stopAllAction();
    this.fig.traverse(o => { const m = o as SkinnedMesh; if (m.isSkinnedMesh) m.skeleton.dispose(); });
    this.scene.remove(this.fig);
    this.fig = null;
  }

  dispose(): void {
    this.gone = true;
    this.strip();
    this.raw.dispose(); this.print.dispose(); this.quad.dispose();
  }
}
