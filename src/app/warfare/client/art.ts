/**
 * art.ts — Warfare's pixel art, drawn in code (original XsantcastX art, no imported assets).
 *
 * Every sprite is painted on a 16 × 16 art-pixel grid from a small palette and blown up 2× with
 * nearest-neighbour, like the studio's other games: chunky outlines, bevelled tops, saturated
 * accents. Soldiers and Walkers are pre-rotated into ROTATIONS frames so drawing them each frame
 * is one drawImage, with no smoothing.
 */
import { Tile } from '../sim/map';
import type { WeaponId } from '../sim/rules';

export const ART_PX = 2;
export const ROTATIONS = 32;

type Px = (x: number, y: number, c: string) => void;

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d')!;
  g.imageSmoothingEnabled = false;
  return [c, g];
}

/** Paint on a 16 × 16 grid at ART_PX. */
function paint16(draw: (px: Px, hash: (x: number, y: number) => number) => void, seed = 0): HTMLCanvasElement {
  const [c, g] = canvas(16 * ART_PX, 16 * ART_PX);
  const hash = (x: number, y: number) => {
    let h = (x * 374761393 + y * 668265263 + seed * 1442695041) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  draw((x, y, col) => { g.fillStyle = col; g.fillRect(x * ART_PX, y * ART_PX, ART_PX, ART_PX); }, hash);
  return c;
}

// ── Palette: ash, rust and concrete, with safe-zone teal and danger red as the only loud colours ──
const P = {
  ash: ['#3b3833', '#45413b', '#4f4a42'],
  road: ['#2b2b2e', '#323236', '#38383c'],
  roadMark: '#a08a3c',
  wallTop: '#9a948a',
  wallLight: '#b9b2a6',
  wallSide: '#6d675f',
  wallDark: '#2a2622',
  rubble: ['#7a736a', '#5d5750', '#8e877c'],
  plaza: ['#8c7b62', '#96846a', '#a08d72'],
  plazaLine: '#6f6150',
  crate: '#5f6b3a',
  crateLight: '#7d8b4c',
  crateDark: '#2f3520',
  strap: '#c2a04a',
};

/** Three variants per tile kind, picked by a hash of the tile position. */
export function buildTileArt(): Map<number, HTMLCanvasElement[]> {
  const out = new Map<number, HTMLCanvasElement[]>();
  const variants = (fn: (v: number) => HTMLCanvasElement) => [0, 1, 2].map(fn);

  const speckled = (base: string[], v: number) => paint16((px, h) => {
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const r = h(x, y);
      px(x, y, r < 0.18 ? base[0] : r > 0.86 ? base[2] : base[1]);
    }
    // a crack
    if (v === 1) for (let i = 0; i < 6; i++) px(3 + i, 9 + (i % 2), '#24221f');
  }, v + 1);

  out.set(Tile.Ground, variants(v => speckled(P.ash, v)));
  out.set(Tile.Floor, variants(v => paint16((px, h) => {
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const plank = y % 4 === 3 ? '#3e352c' : h(x, y) < 0.2 ? '#56493c' : '#62544a';
      px(x, y, plank);
    }
    if (v === 2) { px(5, 6, '#2c2620'); px(6, 6, '#2c2620'); px(6, 7, '#2c2620'); }
  }, v + 11)));
  out.set(Tile.Road, variants(v => paint16((px, h) => {
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const r = h(x, y);
      px(x, y, r < 0.15 ? P.road[0] : r > 0.9 ? P.road[2] : P.road[1]);
    }
    if (v === 0) for (let x = 5; x < 11; x++) px(x, 7, P.roadMark);
    if (v === 2) { px(10, 3, '#1d1d20'); px(11, 3, '#1d1d20'); px(11, 4, '#1d1d20'); }
  }, v + 21)));
  out.set(Tile.Wall, variants(v => paint16((px, h) => {
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      let c = y < 11 ? P.wallTop : P.wallSide;
      if (y < 11 && (y === 0 || x === 0)) c = P.wallLight;
      if (y < 11 && (x + (y > 5 ? 4 : 0)) % 8 === 7) c = P.wallSide; // brick joints
      if (y === 5) c = P.wallSide;
      if (y === 15 || x === 15) c = P.wallDark;
      if (y >= 11 && h(x, y) < 0.2) c = '#5a554e';
      px(x, y, c);
    }
    if (v === 1) { px(4, 2, P.wallSide); px(5, 3, P.wallSide); px(5, 2, P.wallDark); }
  }, v + 31)));
  out.set(Tile.Rubble, variants(v => paint16((px, h) => {
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const r = h(x, y);
      px(x, y, r < 0.55 ? P.ash[(x + y) % 3] : P.rubble[Math.floor(r * 10) % 3]);
    }
    for (let i = 0; i < 4; i++) { const x = 2 + i * 3 + v, y = 4 + ((i * 5 + v) % 8); px(x, y, P.wallLight); px(x + 1, y, P.rubble[0]); px(x, y + 1, P.wallDark); }
  }, v + 41)));
  out.set(Tile.Plaza, variants(v => paint16((px, h) => {
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const joint = x % 8 === 0 || y % 8 === 0;
      const r = h(x, y);
      px(x, y, joint ? P.plazaLine : r < 0.2 ? P.plaza[0] : r > 0.85 ? P.plaza[2] : P.plaza[1]);
    }
    if (v === 1) { px(11, 11, '#5f7a3f'); px(12, 11, '#6d8c48'); px(12, 12, '#5f7a3f'); } // a weed in the cracks
  }, v + 51)));
  out.set(Tile.Crate, variants(v => paint16(px => {
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      let c = P.crate;
      if (x === 0 || y === 0) c = P.crateLight;
      if (x === 15 || y === 15) c = P.crateDark;
      if (x === y || x === 15 - y) c = P.crateLight;
      if (y === 7 || y === 8) c = v === 2 ? P.crateDark : P.strap;
      if (x === 1 || x === 14 || y === 1 || y === 14) c = y === 7 || y === 8 ? c : P.crateDark;
      px(x, y, c);
    }
  }, v + 61)));
  return out;
}

export interface SoldierLook {
  uniform: string;
  uniformDark: string;
  helmet: string;
  helmetLight: string;
  visor: string;
}

export const LOOKS: Readonly<Record<'you' | 'bot', SoldierLook>> = {
  /** The player's starter look: teal, the safe-zone colour, so you always find yourself. */
  you: { uniform: '#2f8f8a', uniformDark: '#1d5c59', helmet: '#3fb5ad', helmetLight: '#7fe0d6', visor: '#e8f7a1' },
  bot: { uniform: '#8a5a3a', uniformDark: '#5a3825', helmet: '#a8703f', helmetLight: '#d49a62', visor: '#ffcf6b' },
};

/** A soldier facing +x (right), holding the given gun, 16 × 16 art px. */
function soldierFrame(look: SoldierLook, gun: WeaponId): HTMLCanvasElement {
  return paint16(px => {
    const O = '#141414';
    // gun first, so the arms sit on top
    const len = gun === 'ridgeback' ? 8 : 4;
    for (let x = 8; x < 8 + len; x++) { px(x, 9, O); px(x, 10, '#3a3a3a'); px(x, 11, O); }
    px(8 + len, 10, O);
    if (gun === 'ridgeback') { px(10, 12, O); px(11, 12, '#3a3a3a'); px(11, 13, O); } // magazine
    // shoulders (an oval), outlined
    for (let y = 3; y <= 12; y++) for (let x = 3; x <= 9; x++) {
      const d = ((x - 6) / 3.6) ** 2 + ((y - 7.5) / 5.2) ** 2;
      if (d <= 1) px(x, y, d > 0.7 ? O : y > 8 ? look.uniformDark : look.uniform);
    }
    // arms reaching for the gun
    for (let x = 7; x <= 10; x++) { px(x, 10, look.uniformDark); }
    px(10, 9, look.uniform); px(11, 10, '#d9a066');
    // helmet
    for (let y = 4; y <= 10; y++) for (let x = 3; x <= 9; x++) {
      const d = ((x - 6) / 3) ** 2 + ((y - 7) / 3) ** 2;
      if (d <= 1) px(x, y, d > 0.65 ? O : (x < 6 && y < 7) ? look.helmetLight : look.helmet);
    }
    px(5, 5, '#ffffff'); // glint
    px(9, 6, look.visor); px(9, 7, look.visor); px(9, 8, look.visor);
  }, 99);
}

/** A Walker facing +x, arms out. Two frames for the shamble. */
function walkerFrame(frame: 0 | 1): HTMLCanvasElement {
  return paint16(px => {
    const O = '#101410', skin = '#7c9a5a', skinDark = '#56703d', shirt = '#5b4a6b', shirtDark = '#3c3048', blood = '#8a2020';
    const reach = frame ? 1 : 0;
    // arms
    for (let x = 8; x <= 12 + reach; x++) { px(x, 4, O); px(x, 5, skin); px(x, 6, O); }
    for (let x = 8; x <= 12 - reach; x++) { px(x, 10, O); px(x, 11, skin); px(x, 12, O); }
    px(13 + reach, 5, skinDark); px(13 - reach, 11, skinDark);
    // torso
    for (let y = 3; y <= 13; y++) for (let x = 3; x <= 9; x++) {
      const d = ((x - 6) / 3.6) ** 2 + ((y - 8) / 5.4) ** 2;
      if (d <= 1) px(x, y, d > 0.7 ? O : (x + y) % 5 === 0 ? blood : y > 9 ? shirtDark : shirt);
    }
    // head
    for (let y = 5; y <= 11; y++) for (let x = 4; x <= 10; x++) {
      const d = ((x - 7) / 3) ** 2 + ((y - 8) / 3) ** 2;
      if (d <= 1) px(x, y, d > 0.65 ? O : x > 8 ? skin : skinDark);
    }
    px(9, 7, '#e8e070'); px(9, 9, '#e8e070'); // eyes
  }, 77);
}

/** Pre-rotate a +x-facing frame into ROTATIONS frames (nearest-neighbour, no blur). */
function rotations(src: HTMLCanvasElement): HTMLCanvasElement[] {
  const size = Math.ceil(src.width * Math.SQRT2) + 2;
  const out: HTMLCanvasElement[] = [];
  for (let i = 0; i < ROTATIONS; i++) {
    const [c, g] = canvas(size, size);
    g.translate(size / 2, size / 2);
    g.rotate((i / ROTATIONS) * Math.PI * 2);
    g.drawImage(src, -src.width / 2, -src.height / 2);
    out.push(c);
  }
  return out;
}

export interface SpriteSet {
  soldier: Record<'you' | 'bot', Record<WeaponId, HTMLCanvasElement[]>>;
  walker: [HTMLCanvasElement[], HTMLCanvasElement[]];
}

export function buildSprites(): SpriteSet {
  const forLook = (look: SoldierLook) => ({
    ridgeback: rotations(soldierFrame(look, 'ridgeback')),
    warden: rotations(soldierFrame(look, 'warden')),
  });
  return {
    soldier: { you: forLook(LOOKS.you), bot: forLook(LOOKS.bot) },
    walker: [rotations(walkerFrame(0)), rotations(walkerFrame(1))],
  };
}

export function frameFor(angle: number): number {
  const a = ((angle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  return Math.round((a / (Math.PI * 2)) * ROTATIONS) % ROTATIONS;
}
