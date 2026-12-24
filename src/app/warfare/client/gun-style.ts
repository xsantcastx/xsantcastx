/**
 * gun-style.ts — which skins glow, and in what colours: one table for the gun in the street (fx/gun-skins.ts,
 * fx/combat-fx.ts) and for its picture on the screens. No three.js here, so the Locker can read it before the game loads.
 */
import { skinDef } from '../sim/skins';
import type { Rarity } from '../sim/items';

/** Patterns the paint can move in: heat in the seams, carved runes, a night sky, running lava, a beating vein. */
const PATTERN = { seams: 0, runes: 1, stars: 2, lava: 3, veins: 4 } as const;

export interface GunStyle {
  rarity: Rarity;
  pattern: number;
  /** The glow, and its hottest part. */
  glow: number; hot: number;
  /** How bright the paint burns. */
  power: number;
  /** Glints off the gun a second, and how much light trails behind it (0 … 1). */
  sparks: number; halo: number;
  /** Which way the glints go: embers climb, blood drips. */
  rise: number;
  /** Extra sparks in the muzzle flash, where a shot lands, and round someone it kills (0: none). */
  shot: number; kill: number;
}

const STYLES: Readonly<Record<string, GunStyle>> = {
  rust: { rarity: 'rare', pattern: PATTERN.seams, glow: 0xff5a14, hot: 0xffa040, power: 0.9, sparks: 3, halo: 0.25, rise: 0.5, shot: 0, kill: 0 },
  bone: { rarity: 'rare', pattern: PATTERN.runes, glow: 0x1470ff, hot: 0x78c4ff, power: 1.5, sparks: 5, halo: 0.55, rise: 0.25, shot: 3, kill: 0 },
  night: { rarity: 'epic', pattern: PATTERN.stars, glow: 0x8a24ff, hot: 0xe6a8ff, power: 1.7, sparks: 14, halo: 0.85, rise: 0.3, shot: 6, kill: 14 },
  ember: { rarity: 'legendary', pattern: PATTERN.lava, glow: 0xff4a08, hot: 0xffb050, power: 2.1, sparks: 20, halo: 0.9, rise: 1.1, shot: 9, kill: 24 },
  blood: { rarity: 'legendary', pattern: PATTERN.veins, glow: 0xff0a1c, hot: 0xff7a68, power: 2.3, sparks: 20, halo: 1, rise: -0.7, shot: 9, kill: 28 },
};
/** The colour at full strength, `white` of the way to white. */
function vivid(css: string, white: number): number {
  const c = [1, 3, 5].map(i => parseInt(css.slice(i, i + 2), 16)), k = 255 / Math.max(...c, 1);
  return c.reduce((n, v) => n * 256 + Math.round(v * k + (255 - v * k) * white), 0);
}
const days = new Map<string, GunStyle>();

/** How this skin glows, or null for a plain one. A day's skin (sim/fame.ts) is a night sky in that day's colour. */
export function gunStyle(skin: string | undefined): GunStyle | null {
  if (!skin) return null;
  if (Object.hasOwn(STYLES, skin)) return STYLES[skin];
  const def = skin.startsWith('day-') ? skinDef(skin) : undefined;
  if (!def) return null;
  let s = days.get(skin);
  if (!s) days.set(skin, s = { ...STYLES['night'], glow: vivid(def.color, 0), hot: vivid(def.color, 0.6) });
  return s;
}


/** The same colours for a gun's picture on a screen (the Skins tab, the Bag): CSS variables, or null for a plain skin. */
export function gunGlow(skin: string | undefined): string | null {
  const s = gunStyle(skin), css = (n: number) => `#${n.toString(16).padStart(6, '0')}`;
  return s && `--gs-glow:${css(s.glow)};--gs-hot:${css(s.hot)}`;
}
