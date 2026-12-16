import { describe, expect, it } from "vitest";
import { afterAnswer, isFirstPass } from "./queue";

describe("lesson queue", () => {
  it("re-asks a missed question once at the end", () => {
    let q = ["a", "b", "c"];
    q = afterAnswer(q, 3, 0, false);
    expect(q).toEqual(["a", "b", "c", "a"]);
    q = afterAnswer(q, 3, 3, false);
    expect(q).toEqual(["a", "b", "c", "a"]);
  });
  it("leaves correct answers alone", () => {
    expect(afterAnswer(["a", "b"], 2, 0, true)).toEqual(["a", "b"]);
  });
  it("knows the first pass", () => {
    expect(isFirstPass(2, 3)).toBe(true);
    expect(isFirstPass(3, 3)).toBe(false);
  });
});
