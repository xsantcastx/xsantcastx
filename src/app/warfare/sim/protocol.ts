/**
 * protocol.ts — the wire format between a Warfare client and the front server (game-server/).
 *
 * Pure TypeScript, no DOM: imported by the browser (client/net.ts) and by the server, so both sides
 * agree on every message. Clients send inputs only; the server runs the sim (world.ts) and sends each
 * client a snapshot of what that client's soldier can see (`canSee`), never more (no wallhacks).
 */
import type { ChatChannel } from './chat';
import type { WarEvent } from './world';
import type { Stance, WeaponId } from './rules';

export const PROTOCOL_VERSION = 1;
/** Colyseus room name: one room is one front of up to MAX_FRONT_PLAYERS soldiers. */
export const FRONT_ROOM = 'front';
export const MAX_FRONT_PLAYERS = 100;
/** Same seed as client/game.ts ASHFALL_SEED: every client and the server build the same Ashfall. */
export const FRONT_SEED = 20261218;
/** The server steps the sim at SIM_HZ and sends snapshots at SNAPSHOT_HZ. */
export const SIM_HZ = 60;
export const SNAPSHOT_HZ = 20;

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
}

/** Server → client once, right after joining. */
export interface WelcomeMsg {
  v: number;
  /** Your soldier's id on this front (the Colyseus session id). */
  id: string;
  seed: number;
  /** Server sim time (seconds) when sent. */
  time: number;
  front: string;
  region: string;
}

/** Server → everyone when someone joins or leaves: id → name. */
export type RosterMsg = Record<string, string>;

/** Your own soldier, in full (only you get this). */
export interface MeView {
  x: number; y: number; aim: number; hp: number; alive: boolean; respawnAt: number;
  guns: [[WeaponId, number], [WeaponId, number]];
  active: 0 | 1;
  nextShotAt: number; reloadUntil: number; combatUntil: number; shieldUntil: number;
  inSafe: boolean; kills: number; zombieKills: number; killedBy: string | null;
}

/** Another soldier you can see: [id, x, y, aim, hp, active gun]. Dead or unseen soldiers are left out. */
export type SoldierView = [string, number, number, number, number, 0 | 1, Stance?];
/** A Walker you can see: [id, x, y, hp, maxHp, heat]. */
export type ZombieView = [number, number, number, number, number, number];

/** Server → each client at SNAPSHOT_HZ. */
export interface SnapshotMsg {
  /** Server sim time (seconds). */
  t: number;
  /** Seq of the last input of yours the server applied. */
  ack: number;
  me: MeView;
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
export interface PartyOpMsg { op: 'invite' | 'accept' | 'decline' | 'leave'; to?: string }
/** Server → the invitee. */
export interface InviteMsg { from: string; name: string; ttl: number }
/** Client → server: report a soldier (written to the server's report log with their recent lines). */
export interface ReportMsg { id: string }
/** A party member: [id, name, x, y, alive 1/0]. Position only, nothing else. */
export type PartyMemberView = [string, string, number, number, 0 | 1];
export interface PartyView { id: string; k: number; z: number; m: PartyMemberView[] }

const NAME_MAX = 16;
/** Half of an emoji (a surrogate without its partner): shows as a box and some databases reject it. */
export const LONE_SURROGATE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g;

/** Trimmed, printable, at most 16 characters (never a split emoji or a trailing space); null when nothing usable is left. */
export function cleanName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  // eslint-disable-next-line no-control-regex
  const s = raw.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e]/g, '').replace(LONE_SURROGATE, '').trim();
  // Cut by characters, not UTF-16 units (never half an emoji), then trim again (never a trailing space).
  const cut = Array.from(s).slice(0, NAME_MAX).join('').trim();
  return cut || null;
}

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
  const sw = r['swap'];
  return { seq, mx, my, aim, fire: r['fire'] === true, reload: r['reload'] === true, swap: sw === 0 || sw === 1 ? sw : null, stance: r['stance'] === 'stand' || r['stance'] === 'crouch' || r['stance'] === 'prone' ? r['stance'] : null };
}
