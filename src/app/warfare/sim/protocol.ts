/**
 * protocol.ts — the wire format between a Warfare client and the front server (game-server/).
 *
 * Pure TypeScript, no DOM: imported by the browser (client/net.ts) and by the server, so both sides
 * agree on every message. Clients send inputs only; the server runs the sim (world.ts) and sends each
 * client a snapshot of what that client's soldier can see (`canSee`), never more (no wallhacks).
 */
import type { WarEvent } from './world';
import type { WeaponId } from './rules';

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
export type SoldierView = [string, number, number, number, number, 0 | 1];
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
}

const NAME_MAX = 16;

/** Trimmed, printable, at most 16 characters; null when nothing usable is left. */
export function cleanName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  // eslint-disable-next-line no-control-regex
  const s = raw.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e]/g, '').trim().slice(0, NAME_MAX);
  return s || null;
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
  return { seq, mx, my, aim, fire: r['fire'] === true, reload: r['reload'] === true, swap: sw === 0 || sw === 1 ? sw : null };
}
