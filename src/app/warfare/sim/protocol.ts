/**
 * protocol.ts — the wire format between a Warfare client and the front server (game-server/).
 *
 * Pure TypeScript, no DOM: imported by the browser (client/net.ts) and by the server, so both sides
 * agree on every message. Clients send inputs only; the server runs the sim (world.ts) and sends each
 * client a snapshot of what that client's soldier can see (`canSee`), never more (no wallhacks).
 */
import type { ChatChannel } from './chat';
import { type Trip, TRIPS } from './places';
import type { WarEvent } from './world';
import { cleanBuild } from './gun-build';
import type { Stance, WeaponId } from './rules';
import { cleanLook } from './zombie-look';
import type { BagOp } from './bag';
import { isBaseLevel } from './basepay';
import { GUN_NAME_MAX } from './guns';
import { tradeables } from './exchange';
import { ARENA } from './arena';
import { STOCK } from './shop';
import { type Kit, KITS } from './kits';
import { STASH_PAGES } from './stash';
import { isBuild } from './builds';
import type { SkillBook } from './skills';
import { HUB, SKILLS } from './skill-tree';
import { type PetBook, petDef, type PetId } from './pets';
import { type SkinBook, skinDef } from './skins';
import { type BannerState, BANNERS } from './territory';
import { POSTER_MAX, POSTER_MIN } from './bounty';
import { EQUIP_SLOTS, type EquipSlot, type Mount, MOUNTS } from './items';
import { type BattleOp, SIDES } from './battle';
import { type Side, ZONE_IDS } from './battle-map';
import { BUILD_KINDS, type BuildKind } from './buildings';
import type { Place } from './places';
import type { ZombieKind } from './zombies';

/** 2: snapshots carry only the changed fields of your own soldier (MeDelta). 3: houses (doors, windows, planks). 4: items (bag, loot, heartbeat). 5: Mags' store (buy, sell) and the medicine clock. 6: gun finishes (buySkin, paint). 7: bounties (post, turnin). 8: gun skins cost kills (buySkin names the hand). 9: grenades and melee (toss, strike). 10: everything the solo game shows (sim/online.ts), saved soldiers and reconnecting. 11: smoke and flash grenades (the `blinded` event, clouds told to all near). 12: territories, banners, the day's board and the Hall of Fame. Pets and the Exchange (pet, xsell, xbuy, xwish, xback, xcollect; the 'market' message) raised nothing: each side plays on without the other's part of them. The same for hordes and skills (MeView.skills, the skill, unskill, build and again ops, the rank, horde and pop events), and for the stash (the stash ops and message) and creatures (morph, MeView.beast, the ninth part of SoldierView, the beast event). 13: the Arena (you can be put in the pit) and seasons. */
export const PROTOCOL_VERSION = 13;
/** Colyseus room name: one room is one front of up to MAX_FRONT_PLAYERS soldiers. */
export const FRONT_ROOM = 'front';
/** One round after another of Zombies vs Humans (sim/siege.ts). Servers before it have no such room: no new version number. */
export const SIEGE_ROOM = 'siege';
/** The Raid (sim/raid.ts). Servers before it have no such room either. */
export const RAID_ROOM = 'raid';
/** The zone battle (sim/battle.ts). */
export const BATTLE_ROOM = 'battle';
export const MAX_FRONT_PLAYERS = 100;
/** Same seed as client/game.ts ASHFALL_SEED: every client and the server build the same Ashfall. */
export const FRONT_SEED = 20261218;
/**
 * The server steps the sim at SIM_HZ and sends snapshots at SNAPSHOT_HZ. 15 a second (not 20): each
 * message also pays about 60 bytes of network headers, and download is what the server bill grows with
 * (studio `netcode budget`). Your own soldier is predicted locally, so only others move 1/60 s later.
 */
export const SIM_HZ = 60;
export const SNAPSHOT_HZ = 15;

/** Client → server, once per client sim step. */
export interface InputMsg {
  /** Rises by one per input; the server acks the last one it applied. */
  seq: number;
  mx: number;
  my: number;
  aim: number;
  fire: boolean;
  reload: boolean;
  swap: 0 | 1 | null;
  stance?: Stance | null;
  /** Open or shut the nearest door; hold `barricade` to nail planks (sim/openings.ts). */
  use?: boolean;
  barricade?: boolean;
  /** Throw this many pixels ahead, and swing (sim/arms.ts). */
  toss?: number;
  strike?: boolean;
  /** Turn into your creature, or back (sim/forms.ts). */
  morph?: boolean;
}

/** Server → client once, right after joining. */
export interface WelcomeMsg {
  v: number;
  /** Your soldier's id on this front (the Colyseus session id). */
  id: string;
  /** What your invite link carries: whoever joins with it lands in your party (sim/party.ts `join`). Good until the end of tomorrow. */
  code?: string;
  seed: number;
  /** Server sim time (seconds) when sent. */
  time: number;
  front: string;
  region: string;
  /** Every door and window on the front: [tile index, packed state] (sim/houses.ts openingState). */
  doors?: [number, number][];
}

/** Server → everyone when someone joins or leaves: id → name. */
export type RosterMsg = Record<string, string>;

/** Your creature: [charge 0 to 50, webbed until], and as one: [which, until (or minus the seconds left while its clock waits), health, most, next hit, next big move, hits, big moves, and in the middle of a leap: which way, how far still]. */
export type BeastView = [number, number, [number, number, number, number, number, number, number, number, number?, number?]?];

/** Your own soldier, in full (only you get this). */
export interface MeView {
  x: number; y: number; aim: number; hp: number; alive: boolean; respawnAt: number;
  guns: [[WeaponId, number], [WeaponId, number]];
  active: 0 | 1;
  nextShotAt: number; reloadUntil: number; combatUntil: number; shieldUntil: number;
  inSafe: boolean; kills: number; zombieKills: number; killedBy: string | null;
  /** Bitten: when the infection turns you (0 = not infected). */
  infectedUntil: number;
  stance: Stance; armour: number; maxArmour: number; planks: number;
  /** Playing a zombie: [until, swipes, kills]. */
  risen: [number, number, number] | null;
  /** Seconds into a held job: [prying a crate, taking a head, nailing a plank]. */
  busy: [number, number, number] | null;
  /** Today's challenges: [day, and how far each of the three is]. */
  daily: number[];
  /** Experience and skills (sim/skills.ts); null before the first kill, missing from an older server. */
  skills?: SkillBook | null;
  /** Zombies vs Humans: held by the legs until then (left out when not). */
  slowUntil?: number;
  /** Your creature (sim/forms.ts): how charged in fiftieths, what holds you, and the creature while you are one; missing from an older server. */
  beast?: BeastView | null;
}

/** Your soldier's fields that changed since the last snapshot (see SnapshotMsg.me). */
export type MeDelta = Partial<MeView>;

const ME_KEYS = [
  'x', 'y', 'aim', 'hp', 'alive', 'respawnAt', 'guns', 'active', 'nextShotAt', 'reloadUntil', 'combatUntil',
  'shieldUntil', 'inSafe', 'kills', 'zombieKills', 'killedBy', 'infectedUntil',
  'stance', 'armour', 'maxArmour', 'planks', 'risen', 'busy', 'daily',
] as const satisfies readonly (keyof MeView)[];

/** Server side: the fields of `next` that differ from `prev` (all of them when there is no `prev`). */
export function meDelta(prev: MeView | null, next: MeView): MeDelta {
  if (!prev) return { ...next };
  const d: Record<string, unknown> = {};
  for (const k of ME_KEYS) {
    const a = prev[k], b = next[k];
    if (a !== b && (typeof b !== 'object' || JSON.stringify(a) !== JSON.stringify(b))) d[k] = b;
  }
  if (JSON.stringify(prev.skills ?? null) !== JSON.stringify(next.skills ?? null)) d['skills'] = next.skills ?? null;
  if ((prev.slowUntil ?? 0) !== (next.slowUntil ?? 0)) d['slowUntil'] = next.slowUntil ?? 0;
  if (JSON.stringify(prev.beast ?? null) !== JSON.stringify(next.beast ?? null)) d['beast'] = next.beast ?? null;
  return d as MeDelta;
}

/** Client side: fold a delta into the last full view. Null until the first complete one has arrived. */
export function applyMeDelta(prev: MeView | null, d: MeDelta): MeView | null {
  if (prev) return { ...prev, ...d };
  return ME_KEYS.every(k => k in d) ? (d as MeView) : null;
}

/**
 * Another soldier you can see: [id, x, y, aim, hp, active gun, stance, doing]. The last two are left out for one who
 * stands and does nothing special; doing: 1 = reloading, 2 + swipes = playing a zombie. Dead or unseen soldiers are left out.
 */
export type SoldierView = [string, number, number, number, number, 0 | 1, Stance?, number?, OtherBeast?];
/** Somebody else's creature: [which, health in twentieths, hits, big moves]. */
export type OtherBeast = [number, number, number, number];
/** One of the dead you can see: [id, x, y, hp, maxHp, heat, kind (left out for a Walker), 1 = after someone, which way it looks (machines only: their back is their weak spot)]. */
export type ZombieView = [number, number, number, number, number, number, ZombieKind?, (0 | 1)?, number?];

/** Server → each client at SNAPSHOT_HZ. */
export interface SnapshotMsg {
  /** Server sim time (seconds). */
  t: number;
  /** Seq of the last input of yours the server applied. */
  ack: number;
  /**
   * Your soldier: only the fields that changed since the last snapshot the server sent you (the first one
   * after joining is complete). Snapshots arrive in order over one connection, so `applyMeDelta` rebuilds
   * the full view. Most snapshots carry just x, y and aim, which keeps a player's download small.
   */
  me: MeDelta;
  s: SoldierView[];
  z: ZombieView[];
  /** Events since the last snapshot that you are allowed to know about. */
  e: WarEvent[];
  /** Your party, when you are in one: members' positions are sent even out of sight (sim/party.ts). */
  party?: PartyView;
}

// ── Chat and parties (sim/chat.ts, sim/party.ts) ─────────────────────────────

/** Client → server: one chat line. The server cleans, rate limits and masks it. */
export interface ChatSendMsg { ch: ChatChannel; text: string }
/** Server → each recipient: a chat line as it was let through. */
export interface ChatLineMsg { ch: ChatChannel; from: string; name: string; text: string }
/** Server → one client: a system line, an i18n key with its values (warfare.i18n.ts). */
export interface SysMsg { key: string; vars?: Record<string, string | number> }
/** Client → server: party actions. The server checks every one against its own party table. */
export interface PartyOpMsg { op: 'invite' | 'accept' | 'decline' | 'leave' | /** Through the gate to your base, where no server sees you. */ 'base'; to?: string }
export function sanitizePartyOp(raw: unknown): PartyOpMsg | null {
  if (!raw || typeof raw !== 'object') return null;
  const { op, to } = raw as Record<string, unknown>;
  if (op === 'invite') return typeof to === 'string' && /^[\w-]{1,64}$/.test(to) ? { op, to } : null;
  return op === 'accept' || op === 'decline' || op === 'leave' || op === 'base' ? { op } : null;
}
/** Server → you, when it changes: those of your party who are not beside you: [id, name, where; null = on their way or gone]. An older browser ignores it. */
export type MateView = [string, string, Place | null];
/** Server → the invitee. */
export interface InviteMsg { from: string; name: string; ttl: number }
/** Client → server: report a soldier (written to the server's report log with their recent lines). */
export interface ReportMsg { id: string }
/** A party member: [id, name, x, y, alive 1/0]. Position only, nothing else. */
export type PartyMemberView = [string, string, number, number, 0 | 1];
export interface PartyView { id: string; k: number; z: number; m: PartyMemberView[] }

/** Joining: a soldier's name, and the secret this device keeps so the server knows them again. */
export interface JoinOptions { name: string; token?: string; /** From a friend's invite link. */ party?: string; /** Coming home to Haven from there: you stand at that gate (sim/road.ts). An older server knows nothing of it. */ from?: Trip }
export const sanitizeFrom = (raw: unknown): Trip | null => TRIPS.find(p => p === raw) ?? null;
/** What the code in an invite link looks like. */
export const PARTY_CODE = /^[0-9a-f]{20}$/;
/** What a device's secret looks like: long and random. Anything else plays unsaved. */
export const TOKEN = /^[A-Za-z0-9_-]{32,64}$/;
/** Why the server hung up. After these the client does not come back by itself. (Colyseus keeps 4000 to 4010 for itself.) */
export const LEAVE = { inputFlood: 4102, chatFlood: 4103, elsewhere: 4104, idle: 4105 } as const;

const NAME_MAX = 16;
/** Half of an emoji (a surrogate without its partner): shows as a box and some databases reject it. */
export const LONE_SURROGATE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g;

/** Trimmed, printable, at most `max` characters (never a split emoji or a trailing space); null when nothing usable is left. */
export function cleanName(raw: unknown, max = NAME_MAX): string | null {
  if (typeof raw !== 'string') return null;
  // eslint-disable-next-line no-control-regex
  const s = raw.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e]/g, '').replace(LONE_SURROGATE, '').trim();
  // Cut by characters, not UTF-16 units (never half an emoji), then trim again (never a trailing space).
  const cut = Array.from(s).slice(0, max).join('').trim();
  return cut || null;
}

/** Further than anything can be thrown: sim/arms.ts clamps to the item's own reach. */
const TOSS_MAX = 2000;

const clamp1 = (v: unknown): number => {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : 0;
  return Math.max(-1, Math.min(1, n));
};

/**
 * Check and clamp an input from the network. Anything malformed becomes an idle value; a missing
 * or bad seq rejects the whole message. Movement is clamped to the unit circle (no speed hacks).
 */
export function sanitizeInput(raw: unknown): InputMsg | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const seq = r['seq'];
  if (typeof seq !== 'number' || !Number.isSafeInteger(seq) || seq < 0) return null;
  let mx = clamp1(r['mx']), my = clamp1(r['my']);
  const len = Math.hypot(mx, my);
  if (len > 1) { mx /= len; my /= len; }
  const a = r['aim'];
  const aim = typeof a === 'number' && Number.isFinite(a) ? Math.atan2(Math.sin(a), Math.cos(a)) : 0;
  const sw = r['swap'], far = r['toss'];
  const toss = typeof far === 'number' && Number.isFinite(far) ? Math.max(0, Math.min(TOSS_MAX, far)) : 0;
  return { seq, mx, my, aim, fire: r['fire'] === true, reload: r['reload'] === true, swap: sw === 0 || sw === 1 ? sw : null, stance: r['stance'] === 'stand' || r['stance'] === 'crouch' || r['stance'] === 'prone' ? r['stance'] : null, use: r['use'] === true, barricade: r['barricade'] === true, toss, strike: r['strike'] === true, morph: r['morph'] === true };
}

// ── Items (sim/bag.ts) ─────────────────────────────────────────────────────

/** Client → server: one Bag screen action, sanitized by `sanitizeBagOp`. */
export type BagOpMsg = BagOp;

/** One item: [uid, id, qty, serial, rounds loaded, head id (a bounty sack; its serial is '')]. */
export type ItemView = [number, string, number, string?, number?, number?];
/**
 * Server → its owner only, when the bag or the body changed: the whole bag (a few hundred bytes), the
 * attachments on each gun by serial and banked Scrap. Loot on the ground has its own message (sim/online.ts).
 */
export interface BagStateMsg {
  items: ItemView[];
  bag: [number, number, number, 0 | 1][];
  equip: Partial<Record<EquipSlot, number>>;
  atts: Record<string, string[]>;
  scrap: number;
  /** Kills to spend and skins bought per gun model, and the skins on the guns they carry by serial (sim/skins.ts). */
  skins: SkinBook;
  paint: Record<string, string>;
  /** What your named guns are called, by serial. */
  names?: Record<string, string>;
  /** Zombies vs Humans: what the Anvil made of your guns, by serial (sim/anvil.ts). */
  forged?: Record<string, 1 | 2 | 3>;
  /** Their pets (sim/pets.ts). */
  pets?: PetBook;
  /** Medicine being used: [item id, sim time it takes effect]. */
  using?: [string, number];
  /** The banner flown and points taken (sim/territory.ts), and the days won (sim/fame.ts). */
  banner?: BannerState;
  days?: number[];
}
/** Server → its owner only, when their stash changed (sim/stash.ts): what lies where on each page, and the parts and skins on its guns. An older browser ignores it. */
export interface StashMsg { pages: [number, number, number, 0 | 1][][]; items: ItemView[]; atts: Record<string, string[]>; paint?: Record<string, string>; /** A server from before saved kits sends none. */ kits?: (Kit | null)[] }
/** Server → its owner, once per heartbeat-sensor pulse: [x, y, 1 = the dead]. */
export interface BeatMsg { b: [number, number, 0 | 1][] }

const int = (v: unknown, lo: number, hi: number): number | null =>
  typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi ? v : null;

/** At the war screen (sim/warscreen.ts): sat down or got up, and "show me somebody else". */
export interface WatchMsg { on: boolean; next: boolean }
export function sanitizeWatch(raw: unknown): WatchMsg | null {
  const r = raw as Record<string, unknown> | null;
  return r && typeof r === 'object' && typeof r['on'] === 'boolean' ? { on: r['on'], next: r['next'] === true } : null;
}

/** A spot to build on: a zone or a base, and which of its spots. */
const SOCKET = new RegExp(`^(${[...ZONE_IDS, ...SIDES].join('|')}):[0-7]$`);
function sanitizeBattleOp(r: Record<string, unknown>): BattleOp | null {
  switch (r['do']) {
    case 'side': return SIDES.includes(r['side'] as Side) ? { op: 'battle', do: 'side', side: r['side'] as Side } : null;
    case 'build': {
      const at = r['at'], kind = r['kind'];
      return typeof at === 'string' && SOCKET.test(at) && (BUILD_KINDS as readonly unknown[]).includes(kind) ? { op: 'battle', do: 'build', at, kind: kind as BuildKind } : null;
    }
    case 'better': {
      const id = int(r['id'], 1, 1e9);
      return id !== null ? { op: 'battle', do: 'better', id } : null;
    }
    case 'order': {
      const order = r['order'], zone = r['zone'];
      if (order !== 'attack' && order !== 'follow' && order !== 'guard') return null;
      if (zone === undefined) return { op: 'battle', do: 'order', order };
      return typeof zone === 'string' && ZONE_IDS.includes(zone) ? { op: 'battle', do: 'order', order, zone } : null;
    }
    case 'boost': case 'again': return { op: 'battle', do: r['do'] };
    default: return null;
  }
}

/** A Bag action from the wire, or null: only known ops, integer ids, real slots and mounts. */
export function sanitizeBagOp(raw: unknown): BagOp | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const uid = int(r['uid'], 1, 1e9);
  switch (r['op']) {
    case 'move': {
      const x = int(r['x'], 0, 63), y = int(r['y'], 0, 63);
      return uid !== null && x !== null && y !== null ? { op: 'move', uid, x, y, rot: r['rot'] === true } : null;
    }
    case 'equip':
      return uid !== null && (EQUIP_SLOTS as readonly unknown[]).includes(r['slot']) ? { op: 'equip', uid, slot: r['slot'] as EquipSlot } : null;
    case 'attach': {
      const gun = int(r['gun'], 1, 1e9);
      return uid !== null && gun !== null ? { op: 'attach', uid, gun } : null;
    }
    case 'detach': {
      const gun = int(r['gun'], 1, 1e9);
      return gun !== null && (MOUNTS as readonly unknown[]).includes(r['mount']) ? { op: 'detach', gun, mount: r['mount'] as Mount } : null;
    }
    case 'drop': return uid !== null ? { op: 'drop', uid } : null;
    case 'use': return uid !== null ? { op: 'use', uid } : null;
    case 'buySkin':
    case 'paint': return typeof r['id'] === 'string' && skinDef(r['id']) && (r['hand'] === 0 || r['hand'] === 1) ? { op: r['op'], hand: r['hand'], id: r['id'] } : null;
    case 'name': return uid !== null && typeof r['name'] === 'string' ? { op: 'name', uid, name: cleanName(r['name'], GUN_NAME_MAX) ?? '' } : null;
    case 'arena': switch (r['do']) {
      case 'watch': case 'leave': return { op: 'arena', do: r['do'] };
      case 'fight': return r['size'] === 1 || r['size'] === 2 ? { op: 'arena', do: 'fight', size: r['size'] } : null;
      case 'bet': return (r['side'] === 0 || r['side'] === 1) && (ARENA.chips as readonly unknown[]).includes(r['pay']) ? { op: 'arena', do: 'bet', side: r['side'], pay: r['pay'] as number } : null;
      default: return null;
    }
    case 'siege': return r['do'] === 'again' ? { op: 'siege', do: 'again' } : r['do'] === 'first' && typeof r['on'] === 'boolean' ? { op: 'siege', do: 'first', on: r['on'] } : null;
    case 'raid': return r['do'] === 'ready' ? { op: 'raid', do: 'ready' } : r['do'] === 'go' && typeof r['own'] === 'boolean' ? { op: 'raid', do: 'go', own: r['own'] } : null;
    case 'battle': return sanitizeBattleOp(r);
    case 'bring': return { op: 'bring', ...(r['gun'] ? { gun: cleanBuild(r['gun']) } : {}), ...(r['look'] ? { look: cleanLook(r['look']) } : {}) };
    case 'banner': return BANNERS.some(b => b.id === r['id']) ? { op: 'banner', id: r['id'] as string } : null;
    case 'sell': return uid !== null ? { op: 'sell', uid } : null;
    case 'buy': return typeof r['id'] === 'string' && STOCK.some(o => o.id === r['id']) ? { op: 'buy', id: r['id'] } : null;
    case 'post': {
      const pay = int(r['pay'], POSTER_MIN, POSTER_MAX), target = r['target'];
      return pay !== null && typeof target === 'string' && /^[\w-]{1,64}$/.test(target) ? { op: 'post', target, pay } : null;
    }
    case 'turnin': return { op: 'turnin' };
    case 'skill': return typeof r['id'] === 'string' && r['id'] !== HUB && SKILLS.has(r['id']) ? { op: 'skill', id: r['id'] } : null;
    case 'build': return isBuild(r['id']) ? { op: 'build', id: r['id'] } : null;
    case 'again': return { op: 'again' };
    case 'unskill': return r['id'] === null || (typeof r['id'] === 'string' && SKILLS.has(r['id'])) ? { op: 'unskill', id: r['id'] } : null;
    case 'pet': return r['id'] === null ? { op: 'pet', id: null } : petDef(r['id']) ? { op: 'pet', id: r['id'] as PetId } : null;
    case 'xsell': {
      const price = int(r['price'], 1, 1e9);
      if (price === null) return null;
      if (r['pet'] !== undefined) return petDef(r['pet']) ? { op: 'xsell', pet: r['pet'] as PetId, price } : null;
      return uid !== null ? { op: 'xsell', uid, price } : null;
    }
    case 'xwish': {
      const price = int(r['price'], 1, 1e9), id = r['id'];
      return price !== null && typeof id === 'string' && tradeables().includes(id) ? { op: 'xwish', id, price } : null;
    }
    case 'xbuy': case 'xback': {
      const n = int(r['n'], 1, 1e15);
      return n !== null ? { op: r['op'], n } : null;
    }
    case 'xcollect': return { op: 'xcollect' };
    case 'basepay': return isBaseLevel(r['level']) ? { op: 'basepay', level: r['level'] } : null;
    case 'stash': case 'unstash': case 'stashMove': {
      const x = int(r['x'], 0, 63), y = int(r['y'], 0, 63), page = int(r['page'], 0, STASH_PAGES - 1);
      const cell = x !== null && y !== null ? { x, y, rot: r['rot'] === true } : null, anywhere = r['x'] === undefined && r['y'] === undefined;
      if (uid === null || (!cell && !anywhere)) return null;
      if (r['op'] === 'unstash') return { op: 'unstash', uid, ...cell };
      if (page === null) return null;
      if (r['op'] === 'stash') return { op: 'stash', uid, page, ...cell };
      return cell ? { op: 'stashMove', uid, page, ...cell } : null;
    }
    case 'stashAll': case 'stashSort': case 'stashPage': return { op: r['op'] };
    case 'kitSave': case 'kitWear': {
      const n = int(r['n'], 0, KITS - 1);
      return n !== null ? { op: r['op'], n } : null;
    }
    case 'take': {
      const pile = int(r['pile'], 1, 1e9);
      if (pile === null) return null;
      return r['uid'] === undefined ? { op: 'take', pile } : uid !== null ? { op: 'take', pile, uid } : null;
    }
    default: return null;
  }
}
