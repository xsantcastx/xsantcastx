/**
 * zombie-look.ts — what a player's own zombie looks like: one short id per part, any mix works. Looks only: nothing here
 * changes speed, health or bite. Plain data with no Three.js, so the game server can check what a player sends.
 * client/models.ts builds it (`undead('risen', look)`), client/zombie-closet.ts keeps it.
 */
export const LOOK_PARTS = {
  /** Whose body, head and forearms: every one fits every other, on the one skeleton. */
  body: ['drifter', 'starved', 'trooper', 'runner', 'swollen', 'brute'],
  head: ['drifter', 'starved', 'trooper', 'runner', 'swollen', 'brute'],
  arms: ['drifter', 'starved', 'trooper', 'runner', 'swollen', 'brute'],
  /** What has grown out of it. */
  growth: ['none', 'horns', 'antlers', 'spines', 'crest', 'wings'],
  skin: ['rot', 'bone', 'ash', 'drowned', 'moss', 'flayed', 'plum', 'coal'],
  top: ['bare', 'red', 'blue', 'mustard', 'cream', 'green', 'violet', 'black'],
  legs: ['jeans', 'black', 'khaki', 'olive', 'grey', 'maroon', 'white', 'orange'],
  eyes: ['white', 'yellow', 'red', 'green', 'blue', 'violet'],
  gore: ['clean', 'bitten', 'soaked'],
  /** Light under the skin. */
  glow: ['none', 'ember', 'toxic', 'frost', 'void', 'gold'],
} as const;

export type LookSlot = keyof typeof LOOK_PARTS;
export type ZombieLook = { [S in LookSlot]: (typeof LOOK_PARTS)[S][number] };
export const LOOK_SLOTS = Object.keys(LOOK_PARTS) as LookSlot[];

export const DEFAULT_LOOK: Readonly<ZombieLook> = {
  body: 'drifter', head: 'drifter', arms: 'drifter', growth: 'none', skin: 'rot', top: 'red', legs: 'jeans', eyes: 'yellow', gore: 'bitten', glow: 'none',
};

/** Anything at all in, a whole and valid look out: whatever is missing or unknown becomes the default. */
export function cleanLook(raw: unknown): ZombieLook {
  const from = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const out: Record<string, string> = {};
  for (const slot of LOOK_SLOTS) {
    const v = Object.hasOwn(from, slot) ? from[slot] : undefined;
    out[slot] = typeof v === 'string' && (LOOK_PARTS[slot] as readonly string[]).includes(v) ? v : DEFAULT_LOOK[slot];
  }
  return out as ZombieLook;
}

/** One of the millions there are. */
export function randomLook(roll: () => number = Math.random): ZombieLook {
  return cleanLook(Object.fromEntries(LOOK_SLOTS.map(s => [s, LOOK_PARTS[s][Math.floor(roll() * LOOK_PARTS[s].length)]])));
}

/** The look somebody has when nobody has said: drawn from who they are, so it is the same on every screen. */
export function lookOf(id: string): ZombieLook {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return randomLook(() => { h = Math.imul(h ^ (h >>> 15), 2246822507) + 0x6d2b79f5 | 0; return ((h ^ (h >>> 13)) >>> 0) / 4294967296; });
}

/** The same look always gives the same text (cache keys, comparing). */
export const lookKey = (l: ZombieLook): string => LOOK_SLOTS.map(s => l[s]).join('.');
