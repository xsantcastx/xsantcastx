/**
 * pit3d.ts — how the Arena is drawn: a raked sand floor with the two corners painted red and blue, a brazier in each of
 * the free ones, and a whole pit on the screen at once, whoever you are (sim/arena.ts has the fight, sim/map.ts the walls).
 */
import { CanvasTexture, CircleGeometry, Group, type Material, Mesh, MeshStandardMaterial, PlaneGeometry, Sprite, SRGBColorSpace } from 'three';
import { PIT } from '../sim/rules';
import { MODEL_SCALE, type WarModels } from './models';

/** Middle of the pit (tiles). */
export const PIT_MID = { x: PIT.x + PIT.size / 2, z: PIT.y + PIT.size / 2 };
/** The free part of the screen (px from the top), between Lucky's plates. */
export interface PitFrame { top: number; bottom: number }

/** Which walls drop to stumps so that nothing hides a fighter: the two sides nearest the camera, and the street in front of them. */
export function pitCut(size: number): Set<number> {
  const out = new Set<number>(), end = PIT.size - 1;
  for (let y = 0; y < PIT.size + 4; y++) for (let x = 0; x < PIT.size + 4; x++) if (x >= end || y >= end) out.add((PIT.y + y) * size + PIT.x + x);
  return out;
}

function sand(): CanvasTexture {
  const cv = document.createElement('canvas'), S = 512;
  cv.width = cv.height = S;
  const g = cv.getContext('2d')!;
  g.fillStyle = '#4b3d2a'; g.fillRect(0, 0, S, S);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 9000; i++) { const v = rnd(); g.fillStyle = v < 0.5 ? `rgba(30,22,12,${0.1 + rnd() * 0.16})` : `rgba(150,124,84,${0.08 + rnd() * 0.14})`; const r = 0.6 + rnd() * 2.2; g.fillRect(rnd() * S, rnd() * S, r, r); }
  // Drag marks and old blood: it has been used.
  for (let i = 0; i < 26; i++) { g.strokeStyle = `rgba(40,28,16,${0.12 + rnd() * 0.12})`; g.lineWidth = 2 + rnd() * 5; const x = rnd() * S, y = rnd() * S, a = rnd() * 6.3; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + Math.cos(a) * 40, y + Math.sin(a) * 40, x + Math.cos(a + 0.6) * 90, y + Math.sin(a + 0.6) * 90); g.stroke(); }
  for (let i = 0; i < 9; i++) { const x = 60 + rnd() * (S - 120), y = 60 + rnd() * (S - 120); for (let k = 0; k < 14; k++) { g.fillStyle = `rgba(66,14,10,${0.12 + rnd() * 0.2})`; g.beginPath(); g.arc(x + (rnd() - 0.5) * 44, y + (rnd() - 0.5) * 44, 2 + rnd() * 9, 0, 7); g.fill(); } }
  const t = new CanvasTexture(cv);
  t.colorSpace = SRGBColorSpace; t.anisotropy = 4;
  return t;
}

export class PitArt {
  readonly group = new Group();
  private readonly tex = sand();

  constructor(glow: Material) {
    const floor = new Mesh(new PlaneGeometry(PIT.size - 1.4, PIT.size - 1.4).rotateX(-Math.PI / 2), new MeshStandardMaterial({ map: this.tex, roughness: 0.96, polygonOffset: true, polygonOffsetFactor: -1 }));
    floor.position.set(PIT_MID.x, 0.006, PIT_MID.z);
    floor.receiveShadow = true;
    this.group.add(floor);
    // Red starts bottom left of the plan, blue top right (sim/arena.ts STARTS).
    for (const [x, z, color] of [[1.9, 6.5, 0x8a2c1e], [7.1, 2.5, 0x1c58b8]] as const) {
      const spot = new Mesh(new CircleGeometry(0.75, 28).rotateX(-Math.PI / 2), new MeshStandardMaterial({ color, roughness: 1, transparent: true, opacity: 0.7, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
      spot.position.set(PIT.x + x, 0.01, PIT.y + z);
      spot.receiveShadow = true;
      this.group.add(spot);
    }
    for (const [x, z] of CORNERS) { const s = new Sprite(glow as Sprite['material']); s.position.set(PIT.x + x, 0.95, PIT.y + z); s.scale.setScalar(1.15); this.group.add(s); }
  }

  async furnish(models: WarModels): Promise<void> {
    for (const [x, z] of CORNERS) {
      const b = await models.prop('env/brazier');
      if (!b) return;
      b.scale.setScalar(MODEL_SCALE); b.position.set(PIT.x + x, 0, PIT.y + z);
      this.group.add(b);
    }
  }

  dispose(): void { this.tex.dispose(); }
}
const CORNERS = [[1.25, 1.25], [PIT.size - 1.25, PIT.size - 1.25]] as const;
