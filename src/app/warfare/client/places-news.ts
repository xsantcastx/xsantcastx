/**
 * places-news.ts: the words for what goes on beyond Haven's gates (sim/places-news.ts), from the server's last 'places'
 * message or from what this device keeps: your base's save, and the best you have done out there.
 */
import type { BattleView } from '../sim/battle';
import type { Trip } from '../sim/places';
import { baseNews, type Best, cleanBest, gateNews, noticesOf, Notices, type PlacesMsg, type Say } from '../sim/places-news';
import type { RaidView } from '../sim/raid';
import { SIEGE, type SiegeView } from '../sim/siege';

const BEST = 'xw.best', BASE = 'xw.frontier';
/** Seconds your base's save is remembered: it can only change in another tab. */
const REREAD_S = 5;
const read = (key: string): unknown => { try { return JSON.parse(localStorage.getItem(key) ?? 'null'); } catch { return null; } };
/** One for the whole visit: a trip and back does not start the count again. */
const notices = new Notices();

export class PlacesNews {
  private best: Best = cleanBest(read(BEST));
  private base: { raw: unknown; at: number } | null = null;
  /** World time from which you were there; null: not there from any beginning, or already written down. */
  private from: number | null = null;
  private wasIn = false;

  constructor(private readonly t: (key: string, vars?: Record<string, string | number>) => string, private readonly clock: (s: number) => string) { notices.arrive(); }

  /** One short line for the gate you stand at. */
  line(to: Trip, far: PlacesMsg | undefined, now: number): string {
    return gateNews(to, far ?? {}, now, this.best, () => baseNews(this.saved(), Date.now())).map(p => this.words(p)).join(' · ');
  }

  notice(far: PlacesMsg | undefined, now: number, quiet: boolean): string | null {
    const say = notices.next(performance.now() / 1000, quiet, () => noticesOf(far ?? {}, now));
    return say && this.words(say);
  }

  /** Once a frame on a trip: writes down a better night, a battle won, a bigger haul. */
  see(me: string, now: number, night: SiegeView | null, field: BattleView | null, raid: RaidView | null): void {
    const round = night ?? field;
    if (round?.phase === 'ready') this.from = round.until;
    else if (round && round.phase !== 'over') this.from ??= now;
    else if (round && this.from !== null && round.win !== undefined && round.board) {
      const lived = night?.board?.find(r => r[0] === me)?.[2] ?? 0, there = round.until - SIEGE.overS - this.from;
      this.from = null;
      if (night) this.keep({ night: Math.floor(Math.min(lived, there)) });
      else if (field?.win === field?.side) this.keep({ won: this.best.won + 1 });
    }
    if (raid?.phase === 'home' && this.wasIn) this.keep({ haul: raid.result?.scrap ?? 0 });
    this.wasIn = raid?.phase === 'in';
  }

  private keep(now: Partial<Best>): void {
    const { best } = this, next = { night: Math.max(best.night, now.night ?? 0), won: Math.max(best.won, now.won ?? 0), haul: Math.max(best.haul, now.haul ?? 0) };
    if (JSON.stringify(next) === JSON.stringify(best)) return;
    this.best = next;
    try { localStorage.setItem(BEST, JSON.stringify(next)); } catch { /* storage blocked: this visit only */ }
  }

  private saved(): unknown {
    const at = performance.now() / 1000;
    if (!this.base || at - this.base.at > REREAD_S) this.base = { raw: read(BASE), at };
    return this.base.raw;
  }

  private words({ key, n = 0, s = 0, r = 0 }: Say): string { return this.t(key, { n: n.toLocaleString(), time: this.clock(s), r }); }
}
