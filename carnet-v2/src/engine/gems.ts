// Gems: earning, spending, the streak freeze and the activity log. Pure functions over State.
import { ITEMS, itemById } from "../art/outfits";
import { dayKey } from "./game";
import type { GameState, State } from "./types";

export const GEMS = { lesson: 5, perfect: 5, daily: 3, mock: 15, promotion: 20 } as const;
export const MILESTONES: [number, number][] = [[3, 10], [7, 20], [14, 30], [30, 50], [50, 60], [100, 100], [150, 100], [200, 120], [365, 200], [500, 200], [730, 300], [1000, 500]];
export const FREEZE_PRICE = 40;
export const FREEZE_MAX = 2;

const wallet = (s: State) => s.gm ?? { gems: 0, own: [], wear: {} };
export const gemsOf = (s: State) => wallet(s).gems;
export const freezesOf = (s: State) => wallet(s).freeze ?? 0;
export const owns = (s: State, id: string) => {
  const it = itemById(id);
  return !!it && (it.price === 0 || wallet(s).own.includes(id));
};

export function addGems(s: State, n: number): State {
  const w = wallet(s);
  return { ...s, gm: { ...w, gems: Math.max(0, w.gems + n) } };
}

/** Marks a one-off reward as claimed (stored in own with an "ms:" prefix). */
const claim = (s: State, tag: string): State => ({ ...s, gm: { ...wallet(s), own: [...wallet(s).own, tag] } });

/** Streak milestone gems not yet paid for a streak of `days`. */
export function milestoneGems(s: State, days: number): { tags: string[]; gems: number } {
  const own = wallet(s).own;
  const due = MILESTONES.filter(([d]) => days >= d && !own.includes(`ms:${d}`));
  return { tags: due.map(([d]) => `ms:${d}`), gems: due.reduce((t, [, g]) => t + g, 0) };
}

function payMilestones(s: State, days: number): { state: State; gained: number } {
  const m = milestoneGems(s, days);
  if (!m.gems) return { state: s, gained: 0 };
  let next = addGems(s, m.gems);
  for (const t of m.tags) next = claim(next, t);
  return { state: next, gained: m.gems };
}

/** Rewards at the end of a lesson. firstToday = no answers had been logged today before it began. */
export function awardLesson(s: State, o: { perfect: boolean; firstToday: boolean }, days: number): { state: State; gained: number } {
  const base = GEMS.lesson + (o.perfect ? GEMS.perfect : 0) + (o.firstToday ? GEMS.daily : 0);
  const m = payMilestones(addGems(s, base), days);
  return { state: m.state, gained: base + m.gained };
}

/** Rewards after a mock exam; days = current streak. */
export function awardMock(s: State, passed: boolean, days: number): { state: State; gained: number } {
  const base = passed ? GEMS.mock : 0;
  const m = payMilestones(base ? addGems(s, base) : s, days);
  return { state: m.state, gained: base + m.gained };
}

/** League promotion bonus (for the league screen to call). */
export const awardPromotion = (s: State): State => addGems(s, GEMS.promotion);

/** Buy an item (or nothing) if affordable and not owned. */
export function buy(s: State, id: string): State {
  const it = itemById(id);
  if (!it || owns(s, id) || it.price > gemsOf(s)) return s;
  const w = wallet(s);
  return { ...s, gm: { ...w, gems: w.gems - it.price, own: [...w.own, id] } };
}

/** Wear an owned item (cap/glasses/neck) or set the theme. */
export function equip(s: State, id: string): State {
  const it = itemById(id);
  if (!it || !owns(s, id)) return s;
  const w = wallet(s);
  if (it.slot === "theme") return { ...s, gm: { ...w, theme: id.slice(3), wear: { ...w.wear, theme: id } } };
  return { ...s, gm: { ...w, wear: { ...w.wear, [it.slot]: id } } };
}

/** Take off a slot item (glasses, neck). */
export function unequip(s: State, slot: string): State {
  const w = wallet(s);
  const wear = { ...w.wear };
  delete wear[slot];
  return { ...s, gm: { ...w, wear } };
}

export function buyFreeze(s: State): State {
  const w = wallet(s);
  if ((w.freeze ?? 0) >= FREEZE_MAX || w.gems < FREEZE_PRICE) return s;
  return { ...s, gm: { ...w, gems: w.gems - FREEZE_PRICE, freeze: (w.freeze ?? 0) + 1 } };
}

const parseKey = (k: string) => { const [y, m, d] = k.split("-").map(Number); return new Date(y, m - 1, d); };
const dayGap = (a: string, b: string) => Math.round((parseKey(b).getTime() - parseKey(a).getTime()) / 864e5);

/** True when exactly one day was missed (last practice two days ago) and a freeze is held. */
export function freezeApplies(s: State, now: Date): boolean {
  const g = s.g;
  return !!g?.day && g.days > 0 && freezesOf(s) > 0 && dayGap(g.day, dayKey(now)) === 2;
}

/** Consumes a freeze to bridge one missed day: the last practice day becomes yesterday. */
export function applyFreeze(s: State, now: Date): State {
  if (!s.g || !freezeApplies(s, now)) return s;
  const missed = dayKey(new Date(now.getTime() - 864e5));
  const g: GameState = { ...s.g, day: missed };
  return { ...s, g, fz: [...(s.fz ?? []), missed], gm: { ...wallet(s), freeze: freezesOf(s) - 1 } };
}

/** Logs n answers on today's date for the activity calendar. */
export function recordActivity(s: State, now: Date, n: number): State {
  const k = dayKey(now);
  return { ...s, act: { ...s.act, [k]: (s.act?.[k] ?? 0) + n } };
}

/** Last `weeks` weeks (Monday first) as columns of 7 cells; null = after today. level 0..4. */
export function activityGrid(act: Record<string, number> | undefined, now: Date, weeks = 12) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const monday = new Date(today.getTime() - ((today.getDay() + 6) % 7) * 864e5);
  const cols: ({ key: string; n: number; level: number } | null)[][] = [];
  for (let w = weeks - 1; w >= 0; w--) {
    const col: (typeof cols)[number] = [];
    for (let d = 0; d < 7; d++) {
      const day = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() - w * 7 + d);
      if (day > today) { col.push(null); continue; }
      const key = dayKey(day), n = act?.[key] ?? 0;
      col.push({ key, n, level: n === 0 ? 0 : n < 5 ? 1 : n < 10 ? 2 : n < 20 ? 3 : 4 });
    }
    cols.push(col);
  }
  return cols;
}

export const shopItems = (slot: string) => ITEMS.filter((i) => i.slot === slot);
