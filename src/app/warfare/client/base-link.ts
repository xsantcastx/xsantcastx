/**
 * base-link.ts — your base and your soldier share one device, and this small note on it is all they tell each other:
 * the salvage your soldier has sent home (waiting until you are there to take it in), what came today, and what your base
 * has paid today. Both sides of it are the browser's own word, so nothing here is ever asked of the server but the day's
 * pay, and that one it checks itself (sim/basepay.ts).
 */
import { type BaseLevel, isBaseLevel } from '../sim/basepay';
import { dayOf } from '../sim/challenges';
import { BALANCE, BUILDINGS, type BuildingKind } from '../frontier/sim/kit';

const KEY = 'xw.homeward', BASE = 'xw.frontier';
export type Deed = keyof typeof BALANCE.war.pay;

interface Note {
  /** Salvage on its way: taken in, and gone from here, the next time you are at your base. */
  n: number;
  /** The day the next two are about (UTC, as the daily challenges): what came in, and the Scrap that went out. */
  day: number;
  came: number;
  paid?: number;
  /** You left through your base's gate and are not in Haven yet. */
  home?: true;
}

const today = (): number => dayOf(Date.now() / 1000);
const count = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);

function read(): Note {
  let m: Partial<Note> | null = null;
  try { m = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { /* storage blocked, or not ours: a clean note */ }
  const day = today(), same = m?.day === day;
  return { n: Math.min(BALANCE.war.most, count(m?.n)), day, came: same ? count(m!.came) : 0, ...(same && typeof m!.paid === 'number' ? { paid: count(m!.paid) } : {}), ...(m?.home === true ? { home: true } : {}) };
}
/** False when it could not be written: then nothing was sent, taken or left. */
function write(m: Note): boolean { try { localStorage.setItem(KEY, JSON.stringify(m)); return true; } catch { return false; } }

/** Your soldier did something out there: salvage for your base. */
export function sendHome(deed: Deed): void {
  const m = read();
  if (m.n < BALANCE.war.most) write({ ...m, n: Math.min(BALANCE.war.most, m.n + BALANCE.war.pay[deed]) });
}
/** You are at your base: everything that was waiting, once. */
export function takeHome(): number {
  const m = read();
  return m.n && write({ ...m, n: 0, came: m.came + m.n }) ? m.n : 0;
}
/** For the base's screen: salvage taken in today, and the Scrap sent out (null: not yet; 0: another device did it). */
export function linkToday(): { came: number; paid: number | null } { const m = read(); return { came: m.came, paid: m.paid ?? null }; }

/** Leaving your base for Haven. */
export function headHome(): void { write({ ...read(), home: true }); }

/** The level of the heart of the base on this device, or null when there is none. */
export function baseLevel(): BaseLevel | null {
  try {
    const all: unknown = JSON.parse(localStorage.getItem(BASE) || 'null')?.w?.buildings;
    const heart = Array.isArray(all) ? all.find(b => b?.owner === 'me' && BUILDINGS[b.kind as BuildingKind]?.job === 'heart') : null;
    return isBaseLevel(heart?.level) ? heart.level : null;
  } catch { return null; }
}

/** The day's pay, asked for once as you come home from your base or walk up to its gate. */
export class BasePayday {
  private readonly level = baseLevel();
  private readonly home = !!read().home;
  private asked = -1;

  /** `day`: the war's; `atGate`: beside the base's gate. Only called in Haven. The level to ask with, or null: not now. */
  due(day: number, atGate: boolean): BaseLevel | null {
    if (!this.level || this.asked === day || (!atGate && !(this.home && this.asked < 0))) return null;
    this.asked = day;
    if (this.home) { const { home: _, ...m } = read(); write(m); }
    return this.level;
  }
  /** The answer: `n` Scrap now, or 0 when it was paid earlier today. */
  paid(n: number): void { const m = read(); if (n || m.paid === undefined) write({ ...m, paid: n }); }
}
