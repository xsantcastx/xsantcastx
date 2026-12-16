import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { SignSvg, SIGN_KINDS } from "./SignArt";
import { SIGNS, SIGN_BY_KIND } from "./signs";
import es from "../../content/questions.es.json";
import en from "../../content/questions.en.json";

describe("sign catalogue", () => {
  it("has at least 40 signs and every drawable kind is catalogued", () => {
    expect(SIGNS.length).toBeGreaterThanOrEqual(40);
    expect([...SIGN_KINDS].sort()).toEqual(SIGNS.map((s) => s.kind).sort());
  });
  it("renders a non-empty accessible SVG for every kind", () => {
    for (const s of SIGNS) {
      const html = renderToStaticMarkup(createElement(SignSvg, { kind: s.kind, label: s.label ?? "", name: s.name.es }));
      expect(html, s.kind).toContain('role="img"');
      expect(html, s.kind).toContain(`aria-label="${s.name.es}"`);
      expect(html, s.kind).toMatch(/<(circle|polygon|rect|path)/);
    }
  });
  it("has unique kinds and unique codes (apart from the unnumbered one)", () => {
    expect(new Set(SIGNS.map((s) => s.kind)).size).toBe(SIGNS.length);
    const codes = SIGNS.map((s) => s.code).filter((c) => c !== "—");
    expect(new Set(codes).size).toBe(codes.length);
  });
  it("every question sign kind exists, and banks agree", () => {
    const signs = (b: typeof es) => b.questions.filter((q: { sign?: unknown }) => q.sign).map((q: { id: string; sign?: { kind: string; label: string } }) => [q.id, q.sign]);
    for (const [, sign] of signs(es)) expect(SIGN_BY_KIND[(sign as { kind: string }).kind]).toBeDefined();
    expect(signs(en)).toEqual(signs(es));
    expect(signs(es).length).toBeGreaterThanOrEqual(35);
  });
  it("has es and en text for every entry", () => {
    for (const s of SIGNS) for (const f of [s.name, s.meaning]) { expect(f.es.length).toBeGreaterThan(0); expect(f.en.length).toBeGreaterThan(0); }
  });
});
