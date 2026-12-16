import { describe, expect, it } from "vitest";
import { applyAnswer, dayKey, newGame } from "./game";
import { applyFreeze } from "./gems";
import { emptyState, type GameState, type State } from "./types";
import { monthGrid, recordXp, reminderIcs, setGoal, streakState, weekRow } from "./streak";

const now = new Date(2026, 11, 16, 12); // Wednesday
const dayAgo = (n: number) => dayKey(new Date(2026, 11, 16 - n));
const withG = (days: number, last: number, extra: Partial<State> = {}): State => ({
  ...emptyState(), g: { ...newGame(), days, day: dayAgo(last) }, ...extra,
});

describe("streakState", () => {
  it("is empty for a new learner", () => {
    const r = streakState(emptyState(), now);
    expect(r).toMatchObject({ days: 0, alive: false, atRisk: false, best: 0, goal: 20, todayXp: 0, goalMet: false });
    expect(r.nextMilestone).toMatchObject({ at: 3, gems: 10, left: 3, pct: 0 });
  });
  it("alive when practised today, at risk when only yesterday", () => {
    expect(streakState(withG(5, 0), now)).toMatchObject({ days: 5, alive: true, atRisk: false });
    expect(streakState(withG(5, 1), now)).toMatchObject({ days: 5, alive: false, atRisk: true });
    expect(streakState(withG(5, 3), now)).toMatchObject({ days: 0, atRisk: false, best: 5 });
  });
  it("tracks the daily goal in XP", () => {
    let s = setGoal(withG(1, 0), 30);
    s = recordXp(s, now, 12);
    expect(streakState(s, now)).toMatchObject({ goal: 30, todayXp: 12, goalMet: false });
    s = recordXp(s, now, 18);
    expect(streakState(s, now).goalMet).toBe(true);
    expect(recordXp(s, now, 0)).toBe(s);
  });
  it("finds the next milestone with progress", () => {
    const r = streakState(withG(10, 0), now).nextMilestone!;
    expect(r).toMatchObject({ at: 14, left: 4 });
    expect(r.pct).toBeCloseTo(3 / 7);
    expect(streakState(withG(1000, 0), now).nextMilestone).toBeNull();
  });
});

describe("best streak", () => {
  it("grows with the streak and never drops", () => {
    let g: GameState = { ...newGame(), days: 4, day: dayAgo(1), bd: 9 };
    g = applyAnswer(g, true, false, 0, now, Math.random).game;
    expect(g.days).toBe(5);
    expect(g.bd).toBe(9);
    let h: GameState = { ...newGame(), days: 9, day: dayAgo(1), bd: 4 };
    h = applyAnswer(h, true, false, 0, now, Math.random).game;
    expect(h.bd).toBe(10);
  });
  it("falls back to days for older saves", () => {
    expect(streakState(withG(7, 1), now).best).toBe(7);
  });
});

describe("weekRow", () => {
  it("lists Monday to Sunday with states", () => {
    const s = withG(2, 1, { act: { [dayAgo(1)]: 4, [dayAgo(2)]: 6 } });
    const w = weekRow(s, now);
    expect(w).toHaveLength(7);
    expect(w.map((d) => d.state)).toEqual(["done", "done", "today", "future", "future", "future", "future"]);
    expect(w[2].today).toBe(true);
    expect(w[0].key).toBe(dayAgo(2));
  });
  it("marks today done once practised", () => {
    const s = withG(1, 0, { act: { [dayAgo(0)]: 3 } });
    expect(weekRow(s, now)[2].state).toBe("done");
  });
});

describe("freeze days", () => {
  it("are recorded and shown as frozen", () => {
    const base = { ...withG(6, 2), gm: { gems: 0, own: [], wear: {}, freeze: 1 } };
    const s = applyFreeze(base, now);
    expect(s.fz).toEqual([dayAgo(1)]);
    const w = weekRow(s, now);
    expect(w[1].state).toBe("frozen");
    expect(w[0].state).toBe("done");
  });
});

describe("monthGrid", () => {
  it("pads to full weeks, Monday first", () => {
    const m = monthGrid(emptyState(), now); // December 2026 starts on Tuesday
    expect(m.month).toBe(11);
    expect(m.cells.length % 7).toBe(0);
    expect(m.cells[0]).toBeNull();
    expect(m.cells[1]?.day).toBe(1);
    expect(m.cells.filter(Boolean)).toHaveLength(31);
    expect(m.cells.find((c) => c?.today)?.day).toBe(16);
  });
  it("navigates months, all past days missed", () => {
    const m = monthGrid(emptyState(), now, -1);
    expect(m.month).toBe(10);
    expect(m.cells.filter((c) => c?.state === "missed")).toHaveLength(30);
    expect(monthGrid(emptyState(), now, 1).cells.filter((c) => c?.state === "future")).toHaveLength(31);
  });
});

describe("reminderIcs", () => {
  it("builds a daily recurring Madrid event", () => {
    const t = reminderIcs("20:30", "Teórico DGT: mantén tu racha", now);
    expect(t).toContain("DTSTART;TZID=Europe/Madrid:20261216T203000");
    expect(t).toContain("RRULE:FREQ=DAILY");
    expect(t).toContain("URL:https://xsantcastx.com/carnet");
    expect(t).toContain("SUMMARY:Teórico DGT: mantén tu racha");
    expect(t.split("\r\n").pop()).toBe("");
  });
  it("falls back to 20:00 on a bad time", () => {
    expect(reminderIcs("", "x", now)).toContain("T200000");
  });
});
