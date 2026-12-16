import { describe, expect, it } from "vitest";
import { finishGame, groupRound, nameRound, GAME_XP_CAP } from "./minigames";
import { emptyState } from "./types";

const pool = [
  { kind: "a", group: "peligro" }, { kind: "b", group: "peligro" }, { kind: "c", group: "peligro" },
  { kind: "d", group: "prohibición" }, { kind: "e", group: "obligación" }, { kind: "f", group: "fin" },
];
let seed = 7; const rng = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

describe("minigames", () => {
  it("name rounds have three distinct options including the answer", () => {
    for (let i = 0; i < 50; i++) {
      const r = nameRound(pool, rng, "a");
      expect(r.sign.kind).not.toBe("a");
      expect(r.options).toHaveLength(3);
      expect(new Set(r.options.map((o) => o.kind)).size).toBe(3);
      expect(r.options).toContain(r.sign);
    }
  });
  it("group rounds only use the playable groups", () => {
    for (let i = 0; i < 50; i++) expect(["peligro", "prohibición", "obligación"]).toContain(groupRound(pool, ["peligro", "prohibición", "obligación"], rng).group);
  });
  it("finishing caps XP, keeps the best score and counts the day", () => {
    const s0 = { ...emptyState(), g: { xp: 10, combo: 0, best: 0, day: null, days: 0, b: {} } };
    const a = finishGame(s0, "senal", 22, new Date(2026, 11, 16));
    expect(a.xp).toBe(GAME_XP_CAP);
    expect(a.state.g!.xp).toBe(10 + GAME_XP_CAP);
    expect(a.best).toBe(true);
    const b = finishGame(a.state, "senal", 5, new Date(2026, 11, 16));
    expect(b.state.mg!.senal).toBe(22);
    expect(b.best).toBe(false);
    expect(b.state.xd!["2026-12-16"]).toBe(GAME_XP_CAP + 5);
  });
});
