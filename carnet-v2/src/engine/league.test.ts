import { describe, expect, it } from "vitest";
import { emptyState, type State } from "./types";
import { GROUP_SIZE, pendingResult, settle, standing, weekEnd } from "./league";
import { weekId } from "./game";

const wed = new Date(2026, 11, 16, 12); // Wed 16 Dec 2026, ISO week 51
const nextWeek = new Date(2026, 11, 23, 9);
const W = weekId(wed);

const mk = (tier: number, xp: number, extra: Partial<State> = {}): State => ({
  ...emptyState(), lg: { tier, week: W },
  g: { xp, combo: 0, best: 0, day: null, days: 0, b: { first: 1000 }, wk: { id: W, xp } }, ...extra,
});

describe("standing", () => {
  it("has 20 rows, exactly one is the learner, sorted by XP desc", () => {
    const st = standing(mk(2, 300), wed);
    expect(st.rows).toHaveLength(GROUP_SIZE);
    expect(st.rows.filter((r) => r.me)).toHaveLength(1);
    for (let i = 1; i < st.rows.length; i++) expect(st.rows[i - 1].xp).toBeGreaterThanOrEqual(st.rows[i].xp);
    expect(st.rows[st.pos - 1].me).toBe(true);
    expect(new Set(st.rows.map((r) => r.alias)).size).toBe(GROUP_SIZE);
  });
  it("is deterministic and changes with the clock", () => {
    const s = mk(1, 100);
    expect(standing(s, wed)).toEqual(standing(s, new Date(wed)));
    expect(standing(s, wed).rows.map((r) => r.xp)).not.toEqual(standing(s, new Date(2026, 11, 18, 12)).rows.map((r) => r.xp));
  });
  it("rivals differ by tier and by week", () => {
    const a = standing(mk(1, 0), wed).rows.map((r) => r.alias).join();
    expect(standing(mk(2, 0), wed).rows.map((r) => r.alias).join()).not.toBe(a);
  });
  it("endsAt is Sunday 23:59", () => {
    const e = standing(mk(0, 0), wed).endsAt;
    expect([e.getDay(), e.getHours(), e.getMinutes()]).toEqual([0, 23, 59]);
    expect(weekEnd(new Date(2026, 11, 14)).getDate()).toBe(20); // Monday -> Sunday 20
    expect(weekEnd(new Date(2026, 11, 20, 23, 0)).getDate()).toBe(20);
  });
  it("gap to the place above is 0 for first and positive otherwise", () => {
    expect(standing(mk(1, 99999), wed)).toMatchObject({ pos: 1, gapUp: 0, zone: "up" });
    const st = standing(mk(1, 0), wed);
    if (st.pos > 1) expect(st.gapUp).toBe(st.rows[st.pos - 2].xp - st.rows[st.pos - 1].xp);
  });
  it("uses 0 XP when the saved week is another one", () => {
    const s = mk(1, 500); s.g!.wk = { id: "2020-W01", xp: 500 };
    expect(standing(s, wed).rows.find((r) => r.me)!.xp).toBe(0);
  });
});

describe("settle", () => {
  it("initialises a missing league at Hierro for this week", () => {
    expect(settle(emptyState(), wed).lg).toEqual({ tier: 0, week: W });
  });
  it("does nothing within the same week (same reference)", () => {
    const s = mk(2, 10);
    expect(settle(s, wed)).toBe(s);
  });
  it("promotes a top finisher and records the result", () => {
    const out = settle(mk(2, 99999), nextWeek);
    expect(out.lg).toMatchObject({ tier: 3, week: weekId(nextWeek), last: { week: W, from: 2, to: 3, pos: 1, xp: 99999 } });
    expect(pendingResult(out)).not.toBeNull();
  });
  it("demotes the bottom finishers", () => {
    const out = settle(mk(3, 0), nextWeek);
    expect(out.lg!.last).toMatchObject({ from: 3, to: 2, xp: 0 });
    expect(out.lg!.last!.pos).toBeGreaterThan(GROUP_SIZE - 3);
  });
  it("Hierro is never demoted", () => {
    const out = settle(mk(0, 0), nextWeek);
    expect(out.lg!.tier).toBe(0);
    expect(out.lg!.last!.to).toBe(0);
  });
  it("Diamante is never promoted and stays when first", () => {
    const out = settle(mk(6, 99999), nextWeek);
    expect(out.lg!.tier).toBe(6);
    expect(out.lg!.last).toMatchObject({ from: 6, to: 6, pos: 1 });
  });
  it("Diamante can be demoted", () => {
    expect(settle(mk(6, 0), nextWeek).lg!.tier).toBe(5);
  });
  it("middle finishers stay; zero XP is never promoted", () => {
    // Find an XP that lands in the middle of the final table.
    const mid = Array.from({ length: 400 }, (_, i) => i * 5).find((xp) => {
      const p = settle(mk(2, xp), nextWeek).lg!.last!.pos;
      return p > 5 && p <= 17;
    })!;
    expect(settle(mk(2, mid), nextWeek).lg!.tier).toBe(2);
    expect(settle(mk(2, 0), nextWeek).lg!.tier).not.toBe(3);
  });
  it("uses 0 XP if the stored week is not the one being settled", () => {
    const s = mk(3, 99999); s.g!.wk = { id: "2020-W01", xp: 99999 };
    expect(settle(s, nextWeek).lg!.last!.xp).toBe(0);
  });
  it("does not go backwards if the clock is earlier", () => {
    const s = mk(2, 5);
    expect(settle(s, new Date(2026, 11, 1))).toBe(s);
  });
  it("is pure", () => {
    const s = mk(2, 99999);
    const copy = JSON.stringify(s);
    settle(s, nextWeek);
    expect(JSON.stringify(s)).toBe(copy);
  });
});

describe("pendingResult", () => {
  it("is null without a result or once seen", () => {
    expect(pendingResult(emptyState())).toBeNull();
    const out = settle(mk(2, 99999), nextWeek);
    const seen = { ...out, lg: { ...out.lg!, last: { ...out.lg!.last!, seen: 1 as const } } };
    expect(pendingResult(seen)).toBeNull();
  });
});
