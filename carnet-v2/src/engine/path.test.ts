import { describe, expect, it } from "vitest";
import { buildPath, TOPIC_ORDER } from "./path";
import { emptyState, type Question, type State } from "./types";
import es from "../content/questions.es.json";

const bank = es as { topics: Record<string, string>; questions: Question[] };
const answerAll = (s: State, ids: string[]): State => ({ ...s, ans: { ...s.ans, ...Object.fromEntries(ids.map((id) => [id, [1, 0, 1, 1, 3] as [number, number, number, number, number]])) } });
const pass = { d: 1, e: 1, p: 1 as const, m: 20 };

describe("buildPath", () => {
  it("starts with step 1 current and everything else locked", () => {
    const p = buildPath(bank, emptyState());
    expect(p[0]).toMatchObject({ n: 1, state: "current", kind: "lesson", unit: 1, topic: "sen" });
    expect(p.slice(1).every((x) => x.state === "locked")).toBe(true);
  });

  it("covers every question exactly once, in sizes of 6 to 14", () => {
    const lessons = buildPath(bank, emptyState()).filter((x) => x.kind === "lesson");
    const ids = lessons.flatMap((l) => l.ids);
    expect(ids.length).toBe(bank.questions.length);
    expect(new Set(ids).size).toBe(ids.length);
    for (const l of lessons) { expect(l.ids.length).toBeGreaterThanOrEqual(6); expect(l.ids.length).toBeLessThanOrEqual(14); }
  });

  it("numbers steps 1..N, puts a checkpoint after every 5 lessons and at the end", () => {
    const p = buildPath(bank, emptyState());
    p.forEach((x, i) => expect(x.n).toBe(i + 1));
    expect(p[p.length - 1].kind).toBe("checkpoint");
    let lessons = 0;
    p.forEach((x, i) => {
      if (x.kind === "lesson") { lessons++; if (lessons % 5 === 0) expect(p[i + 1].kind).toBe("checkpoint"); }
      else { expect(x.ids).toEqual([]); expect(x.topic).toBe(""); }
    });
    const nCheck = p.filter((x) => x.kind === "checkpoint").length;
    expect(nCheck).toBe(Math.floor(lessons / 5) + (lessons % 5 ? 1 : 0));
  });

  it("follows the teaching order and a checkpoint keeps the unit of the lesson before", () => {
    const p = buildPath(bank, emptyState());
    const seen: string[] = [];
    for (const x of p) if (x.kind === "lesson" && !seen.includes(x.topic)) seen.push(x.topic);
    expect(seen).toEqual([...TOPIC_ORDER]);
    p.forEach((x, i) => { if (x.kind === "checkpoint") expect(x.unit).toBe(p[i - 1].unit); });
    expect(p[p.length - 1].unit).toBe(TOPIC_ORDER.length);
  });

  it("advances when every id of a lesson has been answered once", () => {
    const first = buildPath(bank, emptyState())[0];
    let s = answerAll(emptyState(), first.ids.slice(1));
    expect(buildPath(bank, s)[0].state).toBe("current");
    s = answerAll(s, first.ids);
    const p = buildPath(bank, s);
    expect(p[0].state).toBe("done");
    expect(p[1].state).toBe("current");
    expect(p[2].state).toBe("locked");
  });

  it("a finished lesson with mistakes still advances (misses go to review)", () => {
    const first = buildPath(bank, emptyState())[0];
    const s: State = { ...emptyState(), ans: Object.fromEntries(first.ids.map((id, i) => [id, (i % 2 ? [0, 1, 0, 0, 1] : [1, 0, 1, 1, 3]) as [number, number, number, number, number]])) };
    const p = buildPath(bank, s);
    expect(p[0].state).toBe("done");
    expect(p[1].state).toBe("current");
  });

  it("stops at a checkpoint until a mock is passed", () => {
    const base = buildPath(bank, emptyState());
    const lessons = base.slice(0, 5);
    let s = answerAll(emptyState(), lessons.flatMap((l) => l.ids));
    let p = buildPath(bank, s);
    expect(p[5]).toMatchObject({ kind: "checkpoint", state: "current" });
    expect(p[6].state).toBe("locked");
    s = { ...s, sims: [{ ...pass, p: 0 as const, e: 9 }] };
    expect(buildPath(bank, s)[5].state).toBe("current");
    s = { ...s, sims: [...s.sims, pass] };
    p = buildPath(bank, s);
    expect(p[5].state).toBe("done");
    expect(p[6].state).toBe("current");
  });

  it("is done at the end when everything is answered and enough mocks passed", () => {
    const base = buildPath(bank, emptyState());
    const total = base.filter((x) => x.kind === "checkpoint").length;
    const s: State = { ...answerAll(emptyState(), bank.questions.map((q) => q.id)), sims: Array.from({ length: total }, () => pass) };
    expect(buildPath(bank, s).every((x) => x.state === "done")).toBe(true);
  });

  it("is deterministic", () => {
    expect(buildPath(bank, emptyState())).toEqual(buildPath(bank, emptyState()));
  });

  it("handles an empty bank", () => {
    expect(buildPath({ questions: [] }, emptyState())).toEqual([]);
  });
});
