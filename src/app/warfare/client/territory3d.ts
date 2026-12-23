/**
 * territory3d.ts — the eight points in the street (sim/territory.ts): an iron pole with its holder's banner, climbing or
 * coming down as the point turns, and the circle to stand in, in the colour of whose it is.
 *
 * Nothing here is solid (you hold the circle, not the pole) and no light is added. Only what the camera sees is drawn.
 */
import {
  BoxGeometry, CanvasTexture, Color, CylinderGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, RingGeometry, type Scene, SphereGeometry, SRGBColorSpace,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { TILE } from '../sim/rules';
import { TERRITORIES, TERRITORY } from '../sim/territory';
import type { World } from '../sim/world';
import { drawBanner, SIDE_COLOR } from './war-art';
import { ownsPoint } from './war-view';

/** The pole (tiles): twice a soldier's height, so the banner clears the wrecks without hiding who stands there. */
const POLE = 3.1, FLAG_W = 0.85, FLAG_H = 1.3, TEX_W = 128, TEX_H = 192;
/** The banner's face is turned to the camera, like Haven's boards. */
const TURN = Math.PI / 4;

interface Point { flag: Mesh; tex: CanvasTexture; cv: HTMLCanvasElement; ring: MeshBasicMaterial; drawn: string }

export class TerritoryArt {
  private readonly points: Point[];

  constructor(scene: Scene) {
    const iron = new MeshStandardMaterial({ color: 0x2c2722, roughness: 0.7, metalness: 0.6 });
    const knob = new SphereGeometry(0.075, 10, 8).translate(0, POLE, 0), foot = new CylinderGeometry(0.17, 0.24, 0.16, 8).translate(0, 0.08, 0);
    const arm = new BoxGeometry(FLAG_W + 0.14, 0.05, 0.05).translate(0, POLE - 0.12, 0.05);
    const pole = mergeGeometries([new CylinderGeometry(0.035, 0.05, POLE, 8).translate(0, POLE / 2, 0), knob, foot, arm].map(g => g.toNonIndexed()));
    const circle = new RingGeometry(TERRITORY.radius / TILE - 0.12, TERRITORY.radius / TILE, 64).rotateX(-Math.PI / 2);
    this.points = TERRITORIES.map(d => {
      const g = new Group();
      g.position.set(d.x / TILE, 0, d.y / TILE);
      const post = new Mesh(pole, iron);
      post.castShadow = true;
      const cv = document.createElement('canvas');
      cv.width = TEX_W; cv.height = TEX_H; // its final size before the first upload
      const tex = new CanvasTexture(cv);
      tex.colorSpace = SRGBColorSpace; tex.anisotropy = 4;
      const flag = new Mesh(new PlaneGeometry(FLAG_W, FLAG_H, 1, 6), new MeshStandardMaterial({ map: tex, alphaTest: 0.5, side: DoubleSide, roughness: 0.95 }));
      flag.castShadow = true;
      const stand = new Group();
      stand.rotation.y = TURN;
      stand.add(post, flag);
      const ring = new MeshBasicMaterial({ transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
      const line = new Mesh(circle, ring);
      line.position.y = 0.04;
      line.renderOrder = 2;
      g.add(stand, line);
      scene.add(g);
      return { flag, tex, cv, ring, drawn: '' };
    });
  }

  update(world: World, me: string): void {
    const t = world.time;
    world.territory.holds.forEach((h, i) => {
      const p = this.points[i];
      p.ring.color = COLOR[!h.by ? 'none' : ownsPoint(world, i, me) ? 'mine' : 'foe'];
      // Two sides in the circle: it beats until one is gone.
      p.ring.opacity = h.halted ? 0.45 + 0.35 * Math.sin(t * 9) : 0.55;
      p.flag.visible = h.up > 0.02;
      if (!p.flag.visible) return;
      if (p.drawn !== h.banner) {
        p.drawn = h.banner;
        const g = p.cv.getContext('2d')!;
        g.clearRect(0, 0, TEX_W, TEX_H);
        drawBanner(g, h.banner, 0, 0, TEX_W, TEX_H);
        p.tex.needsUpdate = true;
      }
      p.flag.position.set(0, FLAG_H / 2 + 0.3 + h.up * (POLE - 0.44 - FLAG_H), 0.09);
      // Wind: the hem swings, the bar holds the top.
      const pos = p.flag.geometry.getAttribute('position');
      for (let k = 0; k < pos.count; k++) { const down = 0.5 - pos.getY(k) / FLAG_H; pos.setZ(k, (Math.sin(t * 1.7 + i + down * 2.6 + pos.getX(k) * 1.5) * 0.09 + 0.03) * down); }
      pos.needsUpdate = true;
    });
  }

  /** The scene disposes what is in it (scene3d.ts); the painted cloths are ours. */
  dispose(): void { for (const p of this.points) p.tex.dispose(); }
}

const COLOR = { mine: new Color(SIDE_COLOR.mine), foe: new Color(SIDE_COLOR.foe), none: new Color(SIDE_COLOR.none) };
