/**
 * items.ts — every item in XsantcastX Warfare, in one catalogue (Design team owns this file).
 *
 * One rule set for size, the way Escape from Tarkov and Diablo II do it (researched 2026-12-18): every
 * item fills a w x h block of bag cells (w = columns, h = rows), sized by its real shape, so a glance at
 * the bag tells you what you carry. The same ids and sizes drive the Forge's models and icons
 * (scripts/warfare-forge specs carry the same "inv" block; the studio gate checks items.json agrees).
 *
 *   Guns:         pistol 2x1 · SMG 3x2 · shotgun and assault rifle 4x2 · LMG, DMR and sniper 5x2.
 *                 A fitted can (suppressor) makes the gun one cell longer, a long mag or drum one cell
 *                 taller (Tarkov's rule): the bag must have room for the gun as it is.
 *   Attachments:  short pieces 1x1; every scope and can 2x1; bipod 2x1; every mag 1x2; drum 2x2.
 *   Gear:         head 2x2 · eyes 2x1 · face 2x1 · torso 2x3 · vest 3x3 · shoulders 2x2 · arms 2x2 ·
 *                 hands 2x1 · belt 2x1 · legs 2x2 · knees 2x1 · feet 2x2 · cape 2x3 · back 3x3.
 *   Throwables:   grenade-shaped 1x1, a bottle 1x2. Melee: knife 1x2, machete 1x3, crowbar and bat 1x4, axe 2x4.
 *   Loot:         ammo, bandage, antidote, Scrap 1x1 · medkit, cash box 1x2 · goggles 2x1 ·
 *                 bounty sack 2x2.
 *
 * Every item has a meaning (where it is found, what it is for) shown on its hover card.
 * Pure TypeScript, no DOM: the server runs it too.
 */
import { type Calibre, TILE, type WeaponId, WEAPONS } from './rules';

export type Rarity = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary';
export const RARITIES: readonly Rarity[] = ['common', 'uncommon', 'rare', 'epic', 'legendary'];

export type GunClass = 'pistol' | 'smg' | 'shotgun' | 'assault_rifle' | 'lmg' | 'dmr' | 'sniper';
/** Gun sockets (the Forge names them socket_<mount>): one attachment per mount. */
export type Mount = 'optic' | 'muzzle' | 'under' | 'side' | 'mag' | 'barrel' | 'stock' | 'grip';
export const MOUNTS: readonly Mount[] = ['optic', 'muzzle', 'under', 'side', 'mag', 'barrel', 'stock', 'grip'];

/** Body slots (the Forge's spec slots) plus the game's own: two long guns (I/II) and a sidearm. */
export type GearSlot = 'head' | 'eyes' | 'face' | 'torso' | 'vest' | 'shoulders' | 'arms' | 'hands' | 'belt' | 'legs' | 'knees' | 'feet' | 'cape' | 'back';
export type EquipSlot = GearSlot | 'gun1' | 'gun2' | 'sidearm' | 'melee' | 'throwable';
export const GEAR_SLOTS: readonly GearSlot[] = ['head', 'eyes', 'face', 'torso', 'vest', 'shoulders', 'arms', 'hands', 'belt', 'legs', 'knees', 'feet', 'cape', 'back'];
export const EQUIP_SLOTS: readonly EquipSlot[] = [...GEAR_SLOTS, 'gun1', 'gun2', 'sidearm', 'melee', 'throwable'];

export type ItemKind = 'gun' | 'attachment' | 'gear' | 'ammo' | 'med' | 'valuable' | 'throwable' | 'melee';

/** What an attachment changes on the gun it is fitted to. Multipliers are 1 when missing. */
export interface AttachmentFx {
  dmgPct?: number;
  spreadMul?: number;
  rangeMul?: number;
  reloadMul?: number;
  /** Extra rounds per magazine, as a share of the gun's own magazine (0.5 = half again). */
  magPct?: number;
  silenced?: boolean;
  /** Gun noise to the dead is multiplied by this. */
  noiseMul?: number;
  /** Swap speed (ADS-like handling) multiplier: lower is faster. */
  handlingMul?: number;
  /** Lights the vision cone ahead at night (torch) or marks your aim (laser). */
  light?: boolean;
  laser?: boolean;
  /** View reach multiplier while this gun is in hand (scopes). */
  viewMul?: number;
  /**
   * Heartbeat sensor (owner, 2026-12-18, after Modern Warfare 3's): while this gun is in hand the map
   * opens (M) and every HEARTBEAT_PULSE_S a pulse shows moving soldiers and the dead within
   * HEARTBEAT_RANGE, through walls. Prone soldiers don't show. It replaces the compass.
   */
  heartbeat?: boolean;
}

/** What a throwable does (sim/items.ts gives each item one). Distances in pixels, times in seconds. */
export interface ThrowDef {
  /** Furthest it lands. */
  range: number;
  /** After landing: the frag's and the flash's fuse, how long the fire burns, the lure calls and the smoke stands. */
  lasts: number;
  radius: number;
  /** Frag: at the middle. Molotov: every BURN_EVERY_S. The others: none. */
  damage: number;
  does: 'blast' | 'fire' | 'noise' | 'smoke' | 'flash';
}
/** A blade's (or club's) swing. */
export interface MeleeDef { damage: number; reach: number; every: number; /** How many bodies one swing can hit. */ sweep: number }

/**
 * What each throwable does. Reasons:
 * - Frag: 110 kills an unarmoured soldier within a tile and leaves a quarter of that at the edge; the fuse leaves
 *   1.6 s on the ground, enough to run out of the circle (3.5 tiles at 5.3 tiles a second) if you react.
 * - Molotov: 24 a second for whoever stays, 7 s of closed doorway. Walkers walk into it.
 * - Lure: reaches 14 tiles, further than a pistol shot, and calls for 10 s.
 * - Smoke: 12 s is time to cross a street twice or patch up with a medkit (5 s); 3 tiles closes one street, not two.
 * - Flash: 1 s on the ground is enough to turn your back if you react, and 7 tiles covers a room or a crossing.
 */
const FRAG: ThrowDef = { does: 'blast', range: 9 * TILE, lasts: 1.6, radius: 3.5 * TILE, damage: 110 };
const MOLOTOV: ThrowDef = { does: 'fire', range: 8 * TILE, lasts: 7, radius: 2 * TILE, damage: 12 };
const LURE: ThrowDef = { does: 'noise', range: 10 * TILE, lasts: 10, radius: 14 * TILE, damage: 0 };
const SMOKE: ThrowDef = { does: 'smoke', range: 9 * TILE, lasts: 12, radius: 3 * TILE, damage: 0 };
const FLASH: ThrowDef = { does: 'flash', range: 9 * TILE, lasts: 1, radius: 7 * TILE, damage: 0 };

export interface ItemDef {
  id: string;
  kind: ItemKind;
  /** Bag cells: columns x rows. */
  w: number;
  h: number;
  /** Most of one item a cell holds (rounds for ammo, Scrap for Scrap); 1 = never stacks. */
  stack: number;
  rarity: Rarity;
  /** Where it can be worn or held, if anywhere. */
  slot?: GearSlot | 'gun' | 'sidearm' | 'melee' | 'throwable';
  gun?: { weapon: WeaponId; cls: GunClass };
  attachment?: { mount: Mount; fits: readonly GunClass[]; fx: AttachmentFx };
  gear?: { armour?: number; bagRows?: number; nightVision?: boolean; thermal?: boolean };
  ammo?: Calibre;
  med?: { heal: number; useS: number; cures?: boolean };
  throwable?: ThrowDef;
  melee?: MeleeDef;
  /** Scrap it is worth when banked in a safe zone (valuables) . */
  scrap?: number;
  /** Player-visible meaning: where it is found and what it is for (i18n keys warfare.item.<id>.*). */
  found: string;
  use: string;
}

/** Gun class and its size before attachments. */
export const GUN_CLASS: Readonly<Record<WeaponId, GunClass>> = {
  warden: 'pistol', hornet: 'smg', mule12: 'shotgun', ridgeback: 'assault_rifle', gravedigger: 'lmg', vigil: 'dmr', longreach: 'sniper', stag: 'sniper',
};
export const CLASS_SIZE: Readonly<Record<GunClass, [number, number]>> = {
  pistol: [2, 1], smg: [3, 2], shotgun: [4, 2], assault_rifle: [4, 2], lmg: [5, 2], dmr: [5, 2], sniper: [5, 2],
};

const ALL: readonly GunClass[] = ['pistol', 'smg', 'shotgun', 'assault_rifle', 'lmg', 'dmr', 'sniper'];
const LONG: readonly GunClass[] = ['smg', 'shotgun', 'assault_rifle', 'lmg', 'dmr', 'sniper'];
const BARRELS: readonly GunClass[] = LONG.filter(c => c !== 'shotgun');
const RIFLES: readonly GunClass[] = ['assault_rifle', 'lmg', 'dmr', 'sniper'];

const gun = (weapon: WeaponId, rarity: Rarity, found: string): ItemDef => {
  const cls = GUN_CLASS[weapon];
  const [w, h] = CLASS_SIZE[cls];
  return { id: weapon, kind: 'gun', w, h, stack: 1, rarity, slot: cls === 'pistol' ? 'sidearm' : 'gun', gun: { weapon, cls }, found, use: 'gun' };
};
const att = (id: string, w: number, h: number, mount: Mount, fits: readonly GunClass[], fx: AttachmentFx, rarity: Rarity): ItemDef =>
  ({ id, kind: 'attachment', w, h, stack: 1, rarity, slot: undefined, attachment: { mount, fits, fx }, found: 'crates', use: 'attach' });
/** Most armour a soldier can wear in total (the armour orb's size). Heavy sets reach it, never exceed it. */
export const ARMOUR_CAP = 100;

const gear = (id: string, slot: GearSlot, rarity: Rarity, extra: ItemDef['gear'] = {}): ItemDef => {
  const [w, h] = GEAR_SIZE[slot];
  return { id, kind: 'gear', w, h, stack: 1, rarity, slot, gear: extra, found: 'houses', use: 'wear' };
};

const thrown = (id: string, h: number, stack: number, rarity: Rarity, throwable: ThrowDef): ItemDef =>
  ({ id, kind: 'throwable', w: 1, h, stack, rarity, slot: 'throwable', throwable, found: 'crates', use: throwable.does });
/** reach in tiles; `every` = seconds between swings. */
const club = (id: string, w: number, h: number, rarity: Rarity, damage: number, reach: number, every: number, sweep: number): ItemDef =>
  ({ id, kind: 'melee', w, h, stack: 1, rarity, slot: 'melee', melee: { damage, reach: reach * TILE, every, sweep }, found: 'houses', use: 'melee' });

/** Gear size by slot (the Forge's icon renderer reads the same table). */
export const GEAR_SIZE: Readonly<Record<GearSlot, [number, number]>> = {
  head: [2, 2], eyes: [2, 1], face: [2, 1], torso: [2, 3], vest: [3, 3], shoulders: [2, 2], arms: [2, 2],
  hands: [2, 1], belt: [2, 1], legs: [2, 2], knees: [2, 1], feet: [2, 2], cape: [2, 3], back: [3, 3],
};

/**
 * Rounds a gun's calibre loads; one ammo box cell holds this many. Owner playtest (2026-12-24): bullets
 * took too much of the Bag, so one cell is about a whole trip's worth (Fortnite keeps ammo out of the
 * slots altogether; here one box per calibre is the same in practice and the grid keeps its rules).
 */
export const AMMO_STACK: Readonly<Record<Calibre, number>> = { pistol: 300, rifle: 300, shell: 100, heavy: 200 };

const DEFS: ItemDef[] = [
  // ── Guns (the Forge's six; WEAPONS holds their numbers) ──
  gun('warden', 'common', 'startKit'),
  gun('ridgeback', 'common', 'startKit'),
  gun('hornet', 'uncommon', 'crates'),
  gun('mule12', 'uncommon', 'crates'),
  gun('gravedigger', 'rare', 'militaryCrates'),
  gun('longreach', 'rare', 'militaryCrates'),
  gun('vigil', 'rare', 'militaryCrates'),
  gun('stag', 'uncommon', 'houses'),

  // ── Attachments: one per mount, bonuses small (tier + attachments never pass +60% damage) ──
  att('red_dot', 1, 1, 'optic', LONG, { spreadMul: 0.85 }, 'common'),
  att('holo', 1, 1, 'optic', LONG, { spreadMul: 0.8, handlingMul: 0.9 }, 'uncommon'),
  att('scope_4x', 2, 1, 'optic', RIFLES, { rangeMul: 1.2, viewMul: 1.15, spreadMul: 0.85 }, 'rare'),
  att('scope_8x', 2, 1, 'optic', ['dmr', 'sniper'], { rangeMul: 1.35, viewMul: 1.3, handlingMul: 1.2 }, 'epic'),
  att('suppressor', 2, 1, 'muzzle', LONG.filter(c => c !== 'shotgun'), { silenced: true, noiseMul: 0.35, rangeMul: 0.9 }, 'rare'),
  att('pistol_suppressor', 2, 1, 'muzzle', ['pistol', 'smg'], { silenced: true, noiseMul: 0.35, rangeMul: 0.9 }, 'uncommon'),
  att('compensator', 1, 1, 'muzzle', ALL.filter(c => c !== 'sniper'), { spreadMul: 0.85 }, 'common'),
  att('muzzle_brake', 1, 1, 'muzzle', RIFLES, { spreadMul: 0.8, noiseMul: 1.15 }, 'uncommon'),
  att('foregrip', 1, 1, 'under', ['smg', 'assault_rifle', 'lmg', 'shotgun'], { spreadMul: 0.85 }, 'common'),
  att('angled_grip', 1, 1, 'under', ['smg', 'assault_rifle', 'lmg', 'dmr', 'sniper'], { handlingMul: 0.8 }, 'uncommon'),
  att('bipod', 2, 1, 'under', ['lmg', 'dmr', 'sniper'], { spreadMul: 0.6, handlingMul: 1.3 }, 'rare'),
  att('torch', 1, 1, 'side', ALL, { light: true }, 'common'),
  att('laser', 1, 1, 'side', ALL, { laser: true, spreadMul: 0.9 }, 'uncommon'),
  att('heartbeat_sensor', 1, 1, 'side', ALL, { heartbeat: true }, 'epic'),
  att('ext_mag_rifle', 1, 2, 'mag', ['assault_rifle'], { magPct: 0.5, reloadMul: 1.1 }, 'uncommon'),
  att('drum_rifle', 2, 2, 'mag', ['assault_rifle', 'lmg'], { magPct: 1, reloadMul: 1.35 }, 'epic'),
  att('ext_mag_pistol', 1, 2, 'mag', ['pistol', 'smg'], { magPct: 0.5, reloadMul: 1.1 }, 'common'),
  att('ext_mag_sniper', 1, 2, 'mag', ['dmr', 'sniper'], { magPct: 0.5, reloadMul: 1.1 }, 'rare'),
  // Parts that take the factory one's place. Each gives something up, so the factory part stays a fair choice, but for the
  // two small ones that only help a little.
  att('barrel_long', 2, 1, 'barrel', BARRELS, { rangeMul: 1.15, handlingMul: 1.15 }, 'uncommon'),
  att('barrel_short', 2, 1, 'barrel', BARRELS, { handlingMul: 0.85, rangeMul: 0.88 }, 'common'),
  att('barrel_heavy', 2, 1, 'barrel', BARRELS, { spreadMul: 0.85, handlingMul: 1.2 }, 'rare'),
  att('stock_light', 2, 1, 'stock', LONG, { handlingMul: 0.85, spreadMul: 1.1 }, 'common'),
  att('stock_tactical', 2, 1, 'stock', LONG, { spreadMul: 0.93, handlingMul: 0.95 }, 'uncommon'),
  att('stock_heavy', 2, 1, 'stock', LONG, { spreadMul: 0.8, handlingMul: 1.2 }, 'rare'),
  att('grip_rubber', 1, 1, 'grip', LONG, { spreadMul: 0.93 }, 'common'),
  att('grip_quick', 1, 1, 'grip', LONG, { handlingMul: 0.88 }, 'uncommon'),

  // ── Gear (the Forge's item specs; skins of a piece share its size, slot and stats) ──
  // Armour tiers (light / medium / heavy): each tier covers more of the body. Worn total caps at ARMOUR_CAP.
  gear('helmet_bump', 'head', 'common', { armour: 10 }),
  gear('helmet_combat', 'head', 'uncommon', { armour: 25 }),
  gear('helmet_heavy', 'head', 'epic', { armour: 40 }),
  // Off the Zombie King's head (sim/king.ts): the best helmet there is, and everyone sees who took it.
  { ...gear('crown', 'head', 'legendary', { armour: 45 }), found: 'king' },
  gear('cap_patrol', 'head', 'common'),
  gear('beanie', 'head', 'common'),
  gear('goggles', 'eyes', 'common'),
  gear('nvg', 'eyes', 'epic', { nightVision: true }),
  gear('thermal', 'eyes', 'legendary', { thermal: true }),
  { ...gear('mask_shemagh', 'face', 'common'), use: 'mask' }, // sim/meltdown.ts
  gear('tshirt', 'torso', 'common'),
  gear('jacket_field', 'torso', 'common', { armour: 5 }),
  gear('smock_padded', 'torso', 'uncommon', { armour: 10 }),
  gear('shirt_ballistic', 'torso', 'rare', { armour: 15 }),
  gear('vest_soft', 'vest', 'uncommon', { armour: 25 }),
  gear('plate_carrier', 'vest', 'rare', { armour: 50 }),
  gear('plate_heavy', 'vest', 'epic', { armour: 75 }),
  gear('gloves_tactical', 'hands', 'common'),
  gear('belt_rig', 'belt', 'uncommon', { bagRows: 1 }),
  gear('trousers_cargo', 'legs', 'common'),
  gear('trousers_armoured', 'legs', 'uncommon', { armour: 5 }),
  gear('legs_heavy', 'legs', 'rare', { armour: 10 }),
  gear('knee_pads', 'knees', 'common', { armour: 5 }),
  gear('boots_combat', 'feet', 'common'),
  gear('backpack_assault', 'back', 'uncommon', { bagRows: 3 }),

  // ── Ammo (stack = rounds per cell) ──
  ...(['pistol', 'rifle', 'shell', 'heavy'] as Calibre[]).map((c): ItemDef =>
    ({ id: `ammo_${c}`, kind: 'ammo', w: 1, h: 1, stack: AMMO_STACK[c], rarity: c === 'heavy' ? 'uncommon' : 'common', ammo: c, found: 'ammoBoxes', use: 'reload' })),

  // ── Thrown and swung (sim/arms.ts) ──
  thrown('frag', 1, 3, 'uncommon', FRAG),
  thrown('molotov', 2, 2, 'uncommon', MOLOTOV),
  thrown('noise_lure', 1, 3, 'common', LURE),
  thrown('smoke', 1, 3, 'common', SMOKE),
  thrown('flashbang', 1, 3, 'uncommon', FLASH),
  // A ladder of quick and light to slow and heavy: the knife is out twice before the axe swings once, and the axe
  // fells a Heat 1 or 2 Walker in one. All of them beat the rifle butt (25 every 0.8 s).
  club('knife', 1, 2, 'common', 40, 1.5, 0.45, 1),
  club('crowbar', 1, 4, 'common', 50, 1.7, 0.65, 1),
  club('machete', 1, 3, 'uncommon', 55, 1.7, 0.6, 2),
  club('spiked_bat', 1, 4, 'uncommon', 65, 1.8, 0.8, 2),
  club('fire_axe', 2, 4, 'rare', 90, 1.9, 1, 3),

  // ── Medicine ──
  { id: 'bandage', kind: 'med', w: 1, h: 1, stack: 5, rarity: 'common', med: { heal: 25, useS: 2 }, found: 'houses', use: 'heal' },
  { id: 'medkit', kind: 'med', w: 1, h: 2, stack: 1, rarity: 'uncommon', med: { heal: 100, useS: 5 }, found: 'clinics', use: 'heal' },
  { id: 'antidote', kind: 'med', w: 1, h: 1, stack: 3, rarity: 'rare', med: { heal: 0, useS: 3, cures: true }, found: 'clinics', use: 'cure' },

  // ── Valuables: carried until banked in a safe zone, lost on death (bank it or lose it) ──
  { id: 'scrap', kind: 'valuable', w: 1, h: 1, stack: 500, rarity: 'common', scrap: 1, found: 'everywhere', use: 'bank' },
  { id: 'cash_box', kind: 'valuable', w: 1, h: 2, stack: 1, rarity: 'rare', scrap: 150, found: 'houses', use: 'bank' },
  // A head, worth whatever was on it: only the Judge in Haven pays for one (sim/bounty.ts).
  { id: 'bounty_sack', kind: 'valuable', w: 2, h: 2, stack: 1, rarity: 'epic', found: 'bounties', use: 'bounty' },
];

export const ITEMS: ReadonlyMap<string, ItemDef> = new Map(DEFS.map(d => [d.id, d]));

/** Skins: the Forge names a variant <base>_<skin> (jacket_field_urban). Same size, slot and stats. */
export function itemDef(id: string): ItemDef | undefined {
  const d = ITEMS.get(id);
  if (d) return d;
  for (let i = id.lastIndexOf('_'); i > 0; i = id.lastIndexOf('_', i - 1)) {
    const base = ITEMS.get(id.slice(0, i));
    if (base && base.kind === 'gear') return base;
  }
  return undefined;
}

export const ammoFor = (weapon: WeaponId): string => `ammo_${WEAPONS[weapon].calibre}`;

/** Can this attachment go on that gun? */
export function fits(attId: string, weapon: WeaponId): boolean {
  const a = ITEMS.get(attId)?.attachment;
  // The Stag's stock and grip are one piece of wood.
  return !!a && a.fits.includes(GUN_CLASS[weapon]) && !(weapon === 'stag' && (a.mount === 'stock' || a.mount === 'grip'));
}
/** The mounts anything fits on this gun (a pistol has no under-barrel rail). */
export const mountsOf = (weapon: WeaponId): Mount[] => MOUNTS.filter(m => [...ITEMS.values()].some(d => d.attachment?.mount === m && fits(d.id, weapon)));

/** A gun's size in the bag with these attachments on: a can adds a column, a long mag or drum a row. */
export function gunSize(weapon: WeaponId, attachments: readonly string[]): [number, number] {
  let [w, h] = CLASS_SIZE[GUN_CLASS[weapon]];
  for (const id of attachments) {
    const a = ITEMS.get(id)?.attachment;
    if (!a) continue;
    if (a.mount === 'muzzle' && a.fx.silenced) w++;
    if (a.mount === 'mag') h++;
  }
  return [w, h];
}

/** A gun's live numbers with its attachments on (the sim fires with these). */
/** Heartbeat sensor: pulse every 2 s, reaches 40 m (640 px; a tile is 2 m). */
export const HEARTBEAT_PULSE_S = 2;
export const HEARTBEAT_RANGE = 640;

export interface GunStats { spread: number; range: number; magazine: number; reloadS: number; silenced: boolean; noiseMul: number; swapMul: number; viewMul: number; light: boolean; laser: boolean; heartbeat: boolean }
export function gunStats(weapon: WeaponId, attachments: readonly string[]): GunStats {
  const d = WEAPONS[weapon];
  let spread = 1, range = 1, mag = 0, reload = 1, noise = 1, swap = 1, view = 1, silenced = !!d.silenced, light = false, laser = false, heartbeat = false;
  for (const id of attachments) {
    const fx = ITEMS.get(id)?.attachment?.fx;
    if (!fx) continue;
    spread *= fx.spreadMul ?? 1; range *= fx.rangeMul ?? 1; reload *= fx.reloadMul ?? 1; noise *= fx.noiseMul ?? 1;
    swap *= fx.handlingMul ?? 1; view *= fx.viewMul ?? 1; mag += fx.magPct ?? 0;
    silenced ||= !!fx.silenced; light ||= !!fx.light; laser ||= !!fx.laser; heartbeat ||= !!fx.heartbeat;
  }
  return {
    spread: d.spread * spread, range: d.range * range, magazine: Math.round(d.magazine * (1 + mag)), reloadS: d.reloadS * reload,
    silenced, noiseMul: noise, swapMul: swap, viewMul: view, light, laser, heartbeat,
  };
}
