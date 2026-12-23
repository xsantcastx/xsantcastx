/**
 * screen3d.ts: the war screen standing in Haven (sim/rules.ts HAVEN_SCREEN): a salvaged billboard screen on two posts, with
 * whoever has the highest price on their head glowing on it. Built from boxes, one mesh for the iron and one for the glass.
 */
import { BoxGeometry, CanvasTexture, CylinderGeometry, Group, Mesh, MeshStandardMaterial, PlaneGeometry, SRGBColorSpace } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { HAVEN_SCREEN, MAP_PX, TILE } from '../sim/rules';
import type { Wanted } from './bounty-view';

/** The glass (tiles), how high its middle hangs, and its pixels. */
const W = 1.72, H = 1.02, UP = 1.36, PX = 384, PY = 228;

export class ScreenArt {
  readonly group = new Group();
  private readonly cv = document.createElement('canvas');
  private readonly tex: CanvasTexture;
  private sig = '-';

  constructor() {
    this.cv.width = PX; this.cv.height = PY;
    this.tex = new CanvasTexture(this.cv);
    this.tex.colorSpace = SRGBColorSpace; this.tex.anisotropy = 4;
    const bar = (w: number, h: number, d: number, x: number, y: number, z = 0) => new BoxGeometry(w, h, d).translate(x, y, z);
    const e = 0.09, ox = W / 2 + e / 2, oy = H / 2 + e / 2;
    const iron = new Mesh(mergeGeometries([
      bar(W + 0.1, H + 0.1, 0.2, 0, UP, -0.12), // the box behind the glass
      bar(W + 2 * e, e, 0.16, 0, UP + oy), bar(W + 2 * e, e, 0.16, 0, UP - oy), bar(e, H, 0.16, -ox, UP), bar(e, H, 0.16, ox, UP),
      ...[-0.62, 0.62].flatMap(x => [bar(0.11, UP + 0.2, 0.11, x, (UP + 0.2) / 2, -0.2), bar(0.5, 0.07, 0.62, x, 0.035, -0.16)]),
      bar(1.2, 0.06, 0.06, 0, 0.46, -0.2),
      ...[-0.09, 0.09].map(x => bar(0.02, 0.62, 0.02, x, 0, 0).rotateZ(-x * 5).translate(0.5 + x * 1.6, UP + oy + 0.3, -0.12)), // rabbit ears
      new CylinderGeometry(0.09, 0.12, 0.1, 8).toNonIndexed().translate(0.5, UP + oy + 0.06, -0.12),
    ].map(g => (g.index ? g.toNonIndexed() : g))), new MeshStandardMaterial({ color: 0x4a3f35, roughness: 0.7, metalness: 0.35 }));
    iron.castShadow = iron.receiveShadow = true;
    // It shines by itself: the picture is its own light, and dark glass by its colour.
    const glass = new Mesh(new PlaneGeometry(W, H), new MeshStandardMaterial({ color: 0x0a0c0c, roughness: 0.35, emissive: 0xffffff, emissiveMap: this.tex, emissiveIntensity: 0.9 }));
    glass.position.set(0, UP, 0.02);
    this.group.add(iron, glass);
    this.group.position.set(MAP_PX / 2 / TILE + HAVEN_SCREEN.dx, 0, MAP_PX / 2 / TILE + HAVEN_SCREEN.dy);
    this.group.rotation.y = HAVEN_SCREEN.rot;
  }

  /** Whoever is dearest right now; redrawn only when that changes. */
  show(list: readonly Wanted[], t: (key: string) => string, face: (id: string) => HTMLCanvasElement | null): void {
    const who = list[0], photo = who ? face(who.id) : null, sig = who ? `${who.id}:${who.pay}:${!!photo}` : '';
    if (sig === this.sig) return;
    this.sig = sig;
    const g = this.cv.getContext('2d')!;
    const sky = g.createLinearGradient(0, 0, 0, PY);
    sky.addColorStop(0, '#10302c'); sky.addColorStop(1, '#061211');
    g.fillStyle = sky; g.fillRect(0, 0, PX, PY);
    const fit = (s: string, x: number, y: number, size: number, most: number, color: string) => {
      do g.font = `700 ${size}px Cinzel, Georgia, serif`; while (g.measureText(s).width > most && --size > 12);
      g.fillStyle = color; g.fillText(s, x, y);
    };
    const left = photo ? 186 : 24;
    if (photo) {
      g.save();
      g.globalAlpha = 0.95; g.drawImage(photo, 14, 28, 160, 172);
      g.globalCompositeOperation = 'multiply'; g.fillStyle = '#8fe0cc'; g.fillRect(14, 28, 160, 172);
      g.restore();
      g.strokeStyle = '#8fe0cc'; g.lineWidth = 3; g.strokeRect(14, 28, 160, 172);
    }
    fit(t('warfare.screen.title'), left, 62, 26, PX - left - 16, '#d8fff2');
    if (who) { fit(who.name, left, 122, 34, PX - left - 16, '#ffe2a0'); fit(who.pay.toLocaleString(), left, 174, 44, PX - left - 16, '#ff8a5a'); }
    g.fillStyle = 'rgba(0,0,0,0.28)';
    for (let y = 0; y < PY; y += 4) g.fillRect(0, y, PX, 2);
    this.tex.needsUpdate = true;
  }

  dispose(): void { this.tex.dispose(); }
}
