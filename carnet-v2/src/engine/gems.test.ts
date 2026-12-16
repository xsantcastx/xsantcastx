import { describe, expect, it } from "vitest";
import { emptyState, type State } from "./types";
import { activityGrid, applyFreeze, awardLesson, awardMock, buy, buyFreeze, equip, freezeApplies, gemsOf, recordActivity } from "./gems";
import { dayKey } from "./game";

const now = new Date(2026, 11, 16, 12);
const rich = (n: number): State => ({ ...emptyState(), gm: { gems: n, own: [], wear: {} } });

describe("earning", () => {
  it("pays lesson, perfect and daily", () => {
    expect(awardLesson(emptyState(), { perfect: true, firstToday: true }, 1).gained).toBe(13);
    expect(awardLesson(emptyState(), { perfect: false, firstToday: false }, 1).gained).toBe(5);
  });
  it("pays each streak milestone once", () => {
    const a = awardLesson(emptyState(), { perfect: false, firstToday: false }, 7);
    expect(a.gained).toBe(5 + 10 + 20);
    expect(awardLesson(a.state, { perfect: false, firstToday: false }, 7).gained).toBe(5);
  });
  it("pays a passed mock only", () => {
    expect(awardMock(emptyState(), true, 1).gained).toBe(15);
    expect(awardMock(emptyState(), false, 1).gained).toBe(0);
  });
});

describe("shop", () => {
  it("buys once, only if affordable", () => {
    expect(buy(rich(10), "cap-red")).toEqual(rich(10));
    const b = buy(rich(100), "cap-red");
    expect(gemsOf(b)).toBe(40);
    expect(buy(b, "cap-red")).toBe(b);
  });
  it("equips only owned items and sets the theme", () => {
    expect(equip(rich(0), "cap-red").gm?.wear).toEqual({});
    expect(equip(buy(rich(200), "th-verde"), "th-verde").gm?.theme).toBe("verde");
  });
  it("caps freezes at 2", () => {
    let s = rich(200);
    s = buyFreeze(buyFreeze(buyFreeze(s)));
    expect(s.gm?.freeze).toBe(2);
    expect(gemsOf(s)).toBe(120);
  });
});

describe("freeze", () => {
  const withDay = (daysAgo: number, freeze: number): State => ({
    ...rich(0), gm: { gems: 0, own: [], wear: {}, freeze },
    g: { xp: 0, combo: 0, best: 0, day: dayKey(new Date(now.getTime() - daysAgo * 864e5)), days: 5, b: {} },
  });
  it("bridges exactly one missed day", () => {
    const s = withDay(2, 1);
    expect(freezeApplies(s, now)).toBe(true);
    const r = applyFreeze(s, now);
    expect(r.gm?.freeze).toBe(0);
    expect(r.g?.day).toBe(dayKey(new Date(now.getTime() - 864e5)));
  });
  it("does nothing for no gap, bigger gaps or no freeze", () => {
    expect(freezeApplies(withDay(1, 1), now)).toBe(false);
    expect(freezeApplies(withDay(3, 1), now)).toBe(false);
    expect(freezeApplies(withDay(2, 0), now)).toBe(false);
  });
});

describe("activity", () => {
  it("accumulates per day and builds a 12 week grid", () => {
    const s = recordActivity(recordActivity(emptyState(), now, 3), now, 2);
    expect(s.act?.[dayKey(now)]).toBe(5);
    const grid = activityGrid(s.act, now, 12);
    expect(grid).toHaveLength(12);
    const last = grid[11].filter(Boolean);
    expect(last.find((c) => c!.key === dayKey(now))?.n).toBe(5);
    expect(grid[11][6]).toBeNull(); // Sunday after Wednesday
  });
});
