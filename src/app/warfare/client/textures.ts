/**
 * textures.ts — Warfare's surfaces, painted in code: wet flagstone, cobbles, ash, brick and old
 * wood for a dark gothic ruined city (owner, 2026-12-18: a Diablo 2 Resurrected kind of look, with
 * our own art). Nothing here is imported or copied; every texture is a small seeded painting.
 */
import { CanvasTexture, LinearMipmapLinearFilter, RepeatWrapping, SRGBColorSpace, type Texture } from 'three';
import { Tile } from '../sim/map';

const SIZE = 128;

function rand(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function paint(seed: number, draw: (g: CanvasRenderingContext2D, r: () => number) => void): Texture {
  const c = document.createElement('canvas');
  c.width = SIZE; c.height = SIZE;
  draw(c.getContext('2d')!, rand(seed));
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.wrapS = t.wrapT = RepeatWrapping;
  t.minFilter = LinearMipmapLinearFilter;
  t.anisotropy = 4;
  return t;
}

function noise(g: CanvasRenderingContext2D, r: () => number, colors: string[], n: number, max = 4): void {
  for (let i = 0; i < n; i++) {
    g.fillStyle = colors[Math.floor(r() * colors.length)];
    const s = 1 + r() * max;
    g.fillRect(r() * SIZE, r() * SIZE, s, s);
  }
}

/** Square slabs with dark grout, each slab a little different. */
function slabs(g: CanvasRenderingContext2D, r: () => number, tones: string[], grout: string, n = 2): void {
  g.fillStyle = grout; g.fillRect(0, 0, SIZE, SIZE);
  const s = SIZE / n;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    g.fillStyle = tones[Math.floor(r() * tones.length)];
    g.fillRect(x * s + 2, y * s + 2, s - 4, s - 4);
    // worn edge highlight
    g.fillStyle = 'rgba(255,255,255,0.05)'; g.fillRect(x * s + 2, y * s + 2, s - 4, 2);
  }
  noise(g, r, ['rgba(0,0,0,0.25)', 'rgba(255,255,255,0.04)'], 260, 3);
}

/** Floor textures by tile kind, three variants each. */
export function floorTextures(): Map<number, Texture[]> {
  const m = new Map<number, Texture[]>();
  const three = (f: (v: number) => Texture) => [0, 1, 2].map(f);
  m.set(Tile.Ground, three(v => paint(10 + v, (g, r) => {
    g.fillStyle = '#2a231b'; g.fillRect(0, 0, SIZE, SIZE);
    noise(g, r, ['#332b21', '#1e1914', '#3a3126', '#221c16'], 900, 5);
    if (v === 1) noise(g, r, ['#3a4626', '#2c3820'], 120, 3); // dead grass
    if (v === 2) { g.fillStyle = 'rgba(90,15,15,0.7)'; g.beginPath(); g.ellipse(70, 64, 16, 9, 0.4, 0, Math.PI * 2); g.fill(); }
  })));
  m.set(Tile.Road, three(v => paint(20 + v, (g, r) => {
    g.fillStyle = '#141316'; g.fillRect(0, 0, SIZE, SIZE);
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      g.fillStyle = ['#2d2b2f', '#353237', '#26242a', '#3b383d'][Math.floor(r() * 4)];
      const ox = (y % 2) * 8;
      g.beginPath(); g.ellipse(x * 16 + ox + 8, y * 16 + 8, 7, 6, 0, 0, Math.PI * 2); g.fill();
    }
    noise(g, r, ['rgba(0,0,0,0.3)'], 200, 3);
    if (v === 2) noise(g, r, ['rgba(140,170,200,0.08)'], 60, 6); // puddle sheen
  })));
  m.set(Tile.Floor, three(v => paint(30 + v, (g, r) => slabs(g, r, ['#26221e', '#2d2824', '#221e1b', '#302a25'], '#0f0d0c'))));
  m.set(Tile.Plaza, three(v => paint(40 + v, (g, r) => {
    slabs(g, r, ['#46443f', '#504d47', '#3f3d39', '#57534c'], '#1a1917', 4);
    if (v === 1) noise(g, r, ['#3e4c28', '#4c5c30'], 60, 3); // moss
  })));
  m.set(Tile.Rubble, three(v => paint(50 + v, (g, r) => {
    g.fillStyle = '#211d18'; g.fillRect(0, 0, SIZE, SIZE);
    for (let i = 0; i < 40; i++) {
      const x = r() * SIZE, y = r() * SIZE, s = 4 + r() * 12;
      g.fillStyle = 'rgba(0,0,0,0.6)'; g.fillRect(x + 2, y + 2, s, s * 0.7);
      g.fillStyle = ['#4a453e', '#5a544b', '#3a3630', '#2f2b27'][Math.floor(r() * 4)]; g.fillRect(x, y, s, s * 0.7);
    }
  })));
  m.set(Tile.Wall, m.get(Tile.Floor)!);
  m.set(Tile.Crate, m.get(Tile.Floor)!);
  return m;
}

export function brickTexture(): Texture {
  return paint(70, (g, r) => {
    g.fillStyle = '#16130f'; g.fillRect(0, 0, SIZE, SIZE);
    const rows = 8, h = SIZE / rows;
    for (let y = 0; y < rows; y++) {
      const off = (y % 2) * 16;
      for (let x = -1; x < 4; x++) {
        g.fillStyle = ['#4a433c', '#3f3933', '#544b42', '#38322c'][Math.floor(r() * 4)];
        g.fillRect(x * 32 + off + 1, y * h + 1, 30, h - 2);
      }
    }
    noise(g, r, ['rgba(0,0,0,0.3)', 'rgba(60,85,40,0.3)', 'rgba(255,255,255,0.04)'], 300, 3);
  });
}

export function stoneTopTexture(): Texture {
  return paint(71, (g, r) => slabs(g, r, ['#5a5249', '#4f4840', '#635a50'], '#221d18', 2));
}

export function woodTexture(): Texture {
  return paint(80, (g, r) => {
    g.fillStyle = '#3a2817'; g.fillRect(0, 0, SIZE, SIZE);
    for (let y = 0; y < SIZE; y += 16) {
      g.fillStyle = ['#4a3420', '#523a24', '#41301c'][Math.floor(r() * 3)];
      g.fillRect(0, y + 1, SIZE, 14);
    }
    g.fillStyle = '#6e5a3a'; g.fillRect(0, 56, SIZE, 10); // iron band
    noise(g, r, ['rgba(0,0,0,0.35)'], 240, 2);
  });
}
