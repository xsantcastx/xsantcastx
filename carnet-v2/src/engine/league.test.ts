import { describe, expect, it } from "vitest";
import { emptyState, type State } from "./types";
import { TIER_XP, markSeen, nextTier, pendingResult, rankAll, rankWeek, tierFor, weekEnd, weekStart } from "./league";

const withXp = (xp: number, lg?: State["lg"]): State => ({
  ...emptyState(), lg, g: { xp, combo: 0, best: 0, day: null, days: 0, b: {} },
});

describe("tierFor / nextTier", () => {
  it("uses the real thresholds", () => {
    expect(TIER_XP).toEqual([0, 300, 1000, 2500, 5000, 9000, 15000]);
    expect([0, 299, 300, 999, 1000, 2499, 2500, 4999, 5000, 8999, 9000, 14999, 15000, 99999].map(tierFor))
      .toEqual([0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6]);
  });
  it("says how much XP is missing for the next tier", () => {
    expect(nextTier(0)).toEqual({ tier: 1, need: 300 });
    expect(nextTier(950)).toEqual({ tier: 2, need: 50 });
    expect(nextTier(1000)).toEqual({ tier: 3, need: 1500 });
  });
  it("has nothing above Diamante", () => {
    expect(nextTier(15000)).toBeNull();
  });
});

describe("rankWeek", () => {
  const rows = [
    { id: "a", alias: "Ana", xp: 500, weekXp: 40 },
    { id: "b", alias: "Beto", xp: 900, weekXp: 120 },
    { id: "c", alias: "Cris", xp: 700, weekXp: 40 },
  ];
  it("sorts by weekly XP, ties by total XP, and numbers positions", () => {
    const r = rankWeek(rows, "a");
    expect(r.rows.map((x) => [x.id, x.pos])).toEqual([["b", 1], ["c", 2], ["a", 3]]);
    expect(r.count).toBe(3);
  });
  it("finds the learner, or null when outside the list", () => {
    expect(rankWeek(rows, "a").me).toMatchObject({ id: "a", pos: 3, me: true });
    expect(rankWeek(rows, "zzz").me).toBeNull();
    expect(rankWeek(rows, null).me).toBeNull();
  });
  it("handles an empty table and does not mutate the input", () => {
    expect(rankWeek([], "a")).toEqual({ rows: [], me: null, count: 0 });
    const copy = JSON.stringify(rows);
    rankWeek(rows, "a");
    expect(JSON.stringify(rows)).toBe(copy);
  });
});

describe("rankAll", () => {
  it("orders by total XP", () => {
    const r = rankAll([{ id: "a", alias: "Ana", xp: 5, weekXp: 9 }, { id: "b", alias: "Beto", xp: 50, weekXp: 1 }], "a");
    expect(r.rows.map((x) => x.id)).toEqual(["b", "a"]);
    expect(r.me?.pos).toBe(2);
  });
});

describe("week bounds", () => {
  it("runs Monday 00:00 to Sunday 23:59", () => {
    const wed = new Date(2026, 11, 16, 12);
    expect(weekStart(wed).getDate()).toBe(14);
    const e = weekEnd(wed);
    expect([e.getDay(), e.getHours(), e.getMinutes(), e.getDate()]).toEqual([0, 23, 59, 20]);
  });
});

describe("pendingResult / markSeen", () => {
  it("is null for a new learner", () => {
    expect(pendingResult(emptyState())).toBeNull();
    expect(pendingResult(withXp(120))).toBeNull();
  });
  it("is a promotion when the real tier is above the seen one", () => {
    expect(pendingResult(withXp(320, { tier: 0, week: "2026-W51" }))).toEqual({ from: 0, to: 1 });
    expect(pendingResult(withXp(2600, { tier: 1, week: "2026-W51" }))).toEqual({ from: 1, to: 3 });
  });
  it("is null once seen, and fires once per new tier", () => {
    const s = withXp(320, { tier: 0, week: "2026-W51" });
    const seen = markSeen(s, new Date(2026, 11, 16));
    expect(seen.lg).toEqual({ tier: 1, week: "2026-W51" });
    expect(pendingResult(seen)).toBeNull();
    expect(pendingResult({ ...seen, g: { ...seen.g!, xp: 1000 } })).toEqual({ from: 1, to: 2 });
  });
});
