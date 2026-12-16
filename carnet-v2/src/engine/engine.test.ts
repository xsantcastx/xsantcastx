import { describe, expect, it } from "vitest";
import { emptyState, type Question, type State } from "./types";
import { isDue, isMastered, isPending, pickRound, record, streakOf, topicStats } from "./srs";
import { readiness } from "./readiness";
import { buildMock } from "./mock";
import { applyAnswer, applyMock, dayStreak, levelFor, newGame, weekId } from "./game";
import { parseSave, serialize } from "./storage";
import es from "../content/questions.es.json";
import en from "../content/questions.en.json";

/** Deterministic RNG (mulberry32). */
const seeded = (seed: number) => () => {
  seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const at = (s: State, round: number): State => ({ ...s, round });

describe("spaced repetition", () => {
  it("brings a miss back next round", () => {
    const s = record(at(emptyState(), 4), "p1", false);
    expect(s.ans.p1).toEqual([0, 1, 0, 0, 5]);
    expect(isPending(s, "p1")).toBe(true);
  });

  it("never-missed questions are mastered after 2 correct, spaced 3 then 6 rounds", () => {
    let s = record(at(emptyState(), 0), "p1", true);
    expect(s.ans.p1[4]).toBe(3);
    expect(isMastered(s, "p1")).toBe(false);
    s = record(at(s, 3), "p1", true);
    expect(s.ans.p1[4]).toBe(9);
    expect(isMastered(s, "p1")).toBe(true);
  });

  it("a missed question needs 3 correct in a row, spaced 2, 4, 8 rounds", () => {
    let s = record(at(emptyState(), 0), "p1", false);
    s = record(at(s, 1), "p1", true);
    expect(s.ans.p1[4]).toBe(1 + 2);
    s = record(at(s, 3), "p1", true);
    expect(s.ans.p1[4]).toBe(3 + 4);
    expect(isMastered(s, "p1")).toBe(false);
    s = record(at(s, 7), "p1", true);
    expect(s.ans.p1[4]).toBe(7 + 8);
    expect(isMastered(s, "p1")).toBe(true);
    expect(isPending(s, "p1")).toBe(false);
  });

  it("a miss resets the streak", () => {
    let s = record(emptyState(), "p1", true);
    s = record(s, "p1", false);
    expect(streakOf(s.ans.p1)).toBe(0);
  });

  it("does not mutate the input state", () => {
    const s = emptyState();
    record(s, "p1", true);
    expect(s.ans).toEqual({});
  });

  it("isDue looks one round ahead", () => {
    const s = { ...emptyState(), round: 4, ans: { p1: [1, 0, 1, 1, 5] as State["ans"][string] } };
    expect(isDue(s, "p1")).toBe(true);
    expect(isDue({ ...s, round: 3 }, "p1")).toBe(false);
  });

  it("a round puts due mistakes first, at most 7, then fills with unseen", () => {
    let s = at(emptyState(), 0);
    for (let i = 0; i < 10; i++) s = record(s, "p" + i, false);
    const pool = Array.from({ length: 30 }, (_, i) => "p" + i);
    const round = pickRound(at(s, 1), pool, 10, seeded(1));
    expect(round).toHaveLength(10);
    expect(new Set(round).size).toBe(10);
    expect(round.filter((id) => Number(id.slice(1)) < 10)).toHaveLength(7);
  });

  it("topic stats count accuracy and mastery", () => {
    let s = record(emptyState(), "p1", true);
    s = record(s, "p1", true);
    s = record(s, "p2", false);
    expect(topicStats(s, ["p1", "p2", "p3"])).toEqual({ total: 3, seen: 2, mastered: 1, pct: 67 });
  });
});

describe("readiness", () => {
  const sim = (e: number) => ({ d: 0, e, p: (e <= 3 ? 1 : 0) as 0 | 1, m: 20 });
  it("needs 5 passes in a row averaging 2 or fewer mistakes", () => {
    expect(readiness([1, 2, 2, 1, 3].map(sim)).ready).toBe(true);
    expect(readiness([3, 3, 3, 1, 1].map(sim)).ready).toBe(false); // avg 2.2
    expect(readiness([0, 0, 5, 0, 0, 0].map(sim)).streak).toBe(3);
  });
  it("reports progress for the ring", () => {
    expect(readiness([]).progress).toBe(0);
    expect(readiness([1, 1].map(sim)).progress).toBe(0.4);
  });
});

describe("mock exam", () => {
  it("has 30 distinct questions covering every topic", () => {
    const qs = es.questions as Question[];
    const ids = buildMock(qs, seeded(7));
    expect(ids).toHaveLength(30);
    expect(new Set(ids).size).toBe(30);
    const topics = new Set(ids.map((id) => qs.find((q) => q.id === id)!.topic));
    expect(topics.size).toBe(Object.keys(es.topics).length);
  });
});

describe("motivation", () => {
  const now = new Date(2026, 11, 16, 12);
  const rng = () => 0.99; // no random brag

  it("levels match v1 thresholds", () => {
    expect(levelFor(0)).toMatchObject({ n: 0, to: 40, pct: 0 });
    expect(levelFor(120).n).toBe(2);
    expect(levelFor(9999)).toMatchObject({ n: 9, to: null, pct: 100 });
  });

  it("a correct answer gives 10 + streak XP and the first badge", () => {
    const { game, events } = applyAnswer(newGame(), true, true, 0, now, rng);
    expect(game.xp).toBe(11);
    expect(game.combo).toBe(1);
    expect(events).toContainEqual({ type: "badge", id: "first" });
  });

  it("5 in a row celebrates and awards the streak badge; a miss after that is 'lost'", () => {
    let g = newGame();
    let events: ReturnType<typeof applyAnswer>["events"] = [];
    for (let i = 0; i < 5; i++) ({ game: g, events } = applyAnswer(g, true, true, 0, now, rng));
    expect(events).toContainEqual({ type: "combo", n: 5 });
    expect(g.b.c5).toBeDefined();
    ({ game: g, events } = applyAnswer(g, false, true, 0, now, rng));
    expect(events).toContainEqual({ type: "lost", n: 5 });
    expect(events).not.toContainEqual({ type: "roast" });
    expect(g.combo).toBe(0);
  });

  it("a miss early on gets a friendly roast", () => {
    const { events } = applyAnswer(newGame(), false, true, 0, now, rng);
    expect(events).toContainEqual({ type: "roast" });
  });

  it("daily streak continues from yesterday and breaks after a gap", () => {
    let g = applyAnswer(newGame(), true, false, 0, new Date(2026, 11, 14, 9), rng).game;
    g = applyAnswer(g, true, false, 0, new Date(2026, 11, 15, 9), rng).game;
    g = applyAnswer(g, true, false, 0, new Date(2026, 11, 16, 9), rng).game;
    expect(g.days).toBe(3);
    expect(g.b.d3).toBeDefined();
    expect(dayStreak(g, new Date(2026, 11, 19))).toBe(0);
  });

  it("weekly XP resets in a new ISO week", () => {
    expect(weekId(new Date(2026, 11, 16))).toBe("2026-W51");
    expect(weekId(new Date(2027, 0, 1))).toBe("2026-W53");
  });

  it("a passed mock gives badges and bonus XP", () => {
    const { game, events } = applyMock(newGame(), 0, now);
    expect(game.xp).toBe(100);
    expect(events.flatMap((e) => (e.type === "badge" ? [e.id] : []))).toEqual(["sim1", "apto", "zero"]);
    expect(events).toContainEqual({ type: "level", level: 1 });
  });
});

describe("saves", () => {
  it("reads a v1 save and pads old 3-item records", () => {
    const s = parseSave(JSON.stringify({ v: 1, ans: { p3: [2, 0, 1] }, sims: [], upd: 1 }));
    expect(s.ans.p3).toEqual([2, 0, 1, 1, 0]);
  });
  it("ignores broken or foreign data", () => {
    expect(parseSave("{nope").ans).toEqual({});
    expect(parseSave(JSON.stringify({ hello: 1 })).sims).toEqual([]);
  });
  it("round-trips", () => {
    const s = record(emptyState(), "p1", true);
    expect(parseSave(serialize(s))).toEqual(s);
  });
});

describe("content", () => {
  it("Spanish and English share ids, topics, answers and signs", () => {
    expect(en.questions).toHaveLength(es.questions.length);
    es.questions.forEach((q, i) => {
      const e = en.questions[i] as Question;
      expect([e.id, e.topic, e.answer, e.sign?.kind]).toEqual([q.id, q.topic, q.answer, (q as Question).sign?.kind]);
      expect(e.options).toHaveLength(3);
    });
  });
});
