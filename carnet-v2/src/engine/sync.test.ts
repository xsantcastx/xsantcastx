import { describe, expect, it } from "vitest";
import { mergeStates } from "./sync";
import { emptyState, type State } from "./types";

const g = (xp: number, extra = {}) => ({ xp, combo: 0, best: 3, day: null, days: 1, b: {}, ...extra });

describe("mergeStates", () => {
  const pc: State = { ...emptyState(), onb: 1, exam: "2027-02-01", ans: { p1: [3, 1, 1, 2, 9], p2: [1, 0, 1, 1, 4] }, sims: [{ d: 1, e: 2, p: 1, m: 20 }],
    g: g(700, { best: 12, b: { first: 1 }, alias: "Santi" }), gm: { gems: 40, own: ["cap-red"], wear: { cap: "cap-red" } }, act: { "2026-12-15": 30 }, xd: { "2026-12-15": 120 } };
  const phone: State = { ...emptyState(), onb: 1, ans: { p1: [0, 1, 0, 0, 1], p3: [1, 0, 1, 1, 2] }, sims: [{ d: 1, e: 2, p: 1, m: 20 }, { d: 5, e: 4, p: 0, m: 25 }],
    g: g(90, { b: { c5: 2 } }), gm: { gems: 10, own: ["glasses-sun"], wear: {} }, act: { "2026-12-16": 10, "2026-12-15": 5 }, xd: { "2026-12-16": 40 } };

  it("keeps every answered question, with the larger counts", () => {
    const m = mergeStates(phone, pc);
    expect(Object.keys(m.ans).sort()).toEqual(["p1", "p2", "p3"]);
    expect(m.ans.p1.slice(0, 3)).toEqual([3, 1, 1]);
  });
  it("leads with the richer save and combines histories", () => {
    const m = mergeStates(phone, pc);
    expect(m.g!.xp).toBe(700);
    expect(m.g!.best).toBe(12);
    expect(m.g!.alias).toBe("Santi");
    expect(m.g!.b).toEqual({ c5: 2, first: 1 });
    expect(m.gm!.gems).toBe(40);
    expect(m.gm!.own.sort()).toEqual(["cap-red", "glasses-sun"]);
    expect(m.sims.map((x) => x.d)).toEqual([1, 5]);
    expect(m.exam).toBe("2027-02-01");
    expect(m.act).toEqual({ "2026-12-15": 30, "2026-12-16": 10 });
    expect(m.xd).toEqual({ "2026-12-15": 120, "2026-12-16": 40 });
  });
  it("is order-independent for the totals", () => {
    const a = mergeStates(phone, pc), b = mergeStates(pc, phone);
    expect(a.g!.xp).toBe(b.g!.xp);
    expect(a.ans).toEqual(b.ans);
  });
  it("merging with an empty save changes nothing important", () => {
    const m = mergeStates(emptyState(), pc);
    expect(m.ans).toEqual(pc.ans);
    expect(m.g!.xp).toBe(700);
  });
});
