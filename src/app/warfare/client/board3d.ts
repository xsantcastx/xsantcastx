/**
 * board3d.ts — Haven's Wanted board (the Forge's bounty_board.glb) with live posters on its six sheets, and the
 * mugshots on them: each soldier's own model, photographed once off screen and printed in ink.
 */
import {
  AmbientLight, CanvasTexture, DirectionalLight, type Group, Mesh, MeshStandardMaterial, PerspectiveCamera, Scene, SRGBColorSpace, Vector3,
  type WebGLRenderer, WebGLRenderTarget,
} from 'three';
import { HAVEN_BOARD, MAP_PX, TILE } from '../sim/rules';
import { drawPoster, POSTER_H, POSTER_W } from './bounty-art';
import type { Wanted } from './bounty-view';
import { MODEL_SCALE, modelRig, type WarModels } from './models';

/** Best price first: the top row left to right, then the bottom one (the kit numbers the bottom row first). */
const SHEETS = [3, 4, 5, 0, 1, 2];

export class BountyBoard {
  private readonly sheets: { cv: HTMLCanvasElement; tex: CanvasTexture; mesh: Mesh; sig: string }[] = [];

  private constructor(readonly group: Group) {
    for (const n of SHEETS) {
      const mesh = group.getObjectByName(`swap_poster_${n}`) as Mesh | undefined;
      if (!mesh) continue;
      const cv = document.createElement('canvas');
      // Its final size now: a sheet uploaded at the default size cannot grow, and would stay blank.
      cv.width = POSTER_W; cv.height = POSTER_H;
      const tex = new CanvasTexture(cv);
      tex.colorSpace = SRGBColorSpace; tex.flipY = false; tex.anisotropy = 4;
      mesh.material = new MeshStandardMaterial({ map: tex, roughness: 0.9 });
      mesh.visible = false;
      this.sheets.push({ cv, tex, mesh, sig: '' });
    }
  }

  static async load(models: WarModels): Promise<BountyBoard | null> {
    const g = await models.prop('env/bounty_board');
    if (!g) return null;
    g.scale.setScalar(MODEL_SCALE);
    g.position.set(MAP_PX / 2 / TILE + HAVEN_BOARD.dx, 0, MAP_PX / 2 / TILE + HAVEN_BOARD.dy);
    g.rotation.y = HAVEN_BOARD.rot;
    return new BountyBoard(g);
  }

  /** Pin up the six dearest. A sheet is only redrawn when what it says changes. */
  show(list: readonly Wanted[], t: (key: string, vars?: Record<string, string | number>) => string, face: (id: string) => HTMLCanvasElement | null): void {
    this.sheets.forEach((s, i) => {
      const who = list[i];
      const photo = who ? face(who.id) : null;
      const sig = who ? `${who.id}:${who.pay}:${who.gun?.tier ?? ''}:${!!photo}` : '';
      if (sig === s.sig) return;
      s.sig = sig;
      s.mesh.visible = !!who;
      if (who) void drawPoster(s.cv, who, photo, t).then(() => { if (s.sig === sig) s.tex.needsUpdate = true; });
    });
  }
}

const SHOT = 224;

/** A soldier's face in ink: the dressed figure under one hard lamp, turned to greys. */
export function mugshot(renderer: WebGLRenderer, fig: Group, turn: number): HTMLCanvasElement | null {
  const rig = modelRig(fig);
  const head = rig?.bones.get('head') ?? rig?.bones.get('Head');
  if (!rig || !head) return null;
  rig.mixer.update(0);
  const scene = new Scene();
  scene.add(fig, new AmbientLight(0xffffff, 1.6));
  const lamp = new DirectionalLight(0xffffff, 5);
  lamp.position.set(3, 1.6, 1.7);
  scene.add(lamp);
  fig.position.set(0, 0, 0); fig.rotation.set(0, turn, 0);
  fig.updateMatrixWorld(true);
  const at = head.getWorldPosition(new Vector3());
  const cam = new PerspectiveCamera(17, 1, 0.05, 10);
  cam.position.set(at.x + 1.35, at.y + 0.08, at.z);
  cam.lookAt(at.x, at.y + 0.02, at.z);
  const target = new WebGLRenderTarget(SHOT, SHOT);
  const before = renderer.getRenderTarget(), bg = renderer.getClearAlpha();
  const px = new Uint8Array(SHOT * SHOT * 4);
  renderer.setRenderTarget(target);
  renderer.setClearAlpha(0);
  renderer.clear();
  renderer.render(scene, cam);
  renderer.readRenderTargetPixels(target, 0, 0, SHOT, SHOT, px);
  renderer.setRenderTarget(before);
  renderer.setClearAlpha(bg);
  target.dispose();
  scene.remove(fig);
  const cv = document.createElement('canvas');
  cv.width = cv.height = SHOT;
  const g = cv.getContext('2d')!, out = g.createImageData(SHOT, SHOT);
  for (let y = 0; y < SHOT; y++) for (let x = 0; x < SHOT; x++) {
    const i = ((SHOT - 1 - y) * SHOT + x) * 4, o = (y * SHOT + x) * 4;
    // Linear light to a print: gamma, more contrast, warm black ink on the paper's own colour.
    const lit = Math.pow((0.3 * px[i] + 0.59 * px[i + 1] + 0.11 * px[i + 2]) / 255, 1 / 2.2);
    const v = Math.max(0, Math.min(1, (lit - 0.1) * 1.7)), a = px[i + 3] / 255;
    const k = 1 - a + a * v;
    out.data[o] = 38 + 217 * k; out.data[o + 1] = 26 + 229 * k; out.data[o + 2] = 18 + 237 * k; out.data[o + 3] = 255;
  }
  g.putImageData(out, 0, 0);
  return cv;
}
