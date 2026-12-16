import { describe, expect, it } from "vitest";
import { GLOSSARY, glossify, norm, searchGlossary } from "../../content/glossary";

const hits = (t: string) => glossify(t).flatMap((p) => (typeof p === "string" ? [] : [p.entry.id]));

describe("glossary data", () => {
  it("is big enough, with unique ids and definitions", () => {
    expect(GLOSSARY.length).toBeGreaterThanOrEqual(120);
    expect(new Set(GLOSSARY.map((e) => e.id)).size).toBe(GLOSSARY.length);
    for (const e of GLOSSARY) { expect(e.es.length).toBeGreaterThan(10); expect(e.en).toBeTruthy(); expect(e.forms).toContain(e.term); }
  });
  it("normalises without changing length", () => {
    expect(norm("Arcén ÑANDÚ")).toBe("arcen nandu");
    expect(norm("a  b").length).toBe(4);
  });
});

describe("glossify", () => {
  it("matches ignoring case and accents, plurals included", () => {
    expect(hits("ARCEN")).toEqual(["arcen"]);
    expect(hits("Los arcenes son...")).toEqual(["arcen"]);
  });
  it("prefers the longest match", () => {
    expect(hits("Usa las luces de cruce")).toEqual(["luces-cruce"]);
    expect(hits("paso de peatones")).toEqual(["paso-peatones"]);
  });
  it("does not match inside other words", () => {
    expect(hits("carrillo marchando escarcha")).toEqual([]);
    expect(hits("circular")).toEqual(["circular"]);
  });
  it("marks each entry once per text and keeps the original text", () => {
    const t = "El arcén y otra vez el arcén.";
    const out = glossify(t);
    expect(out.filter((p) => typeof p !== "string")).toHaveLength(1);
    expect(out.map((p) => (typeof p === "string" ? p : p.text)).join("")).toBe(t);
  });
  it("handles symbols and punctuation", () => {
    expect(hits("0,25 mg/l de alcohol")).toEqual(["mg-l"]);
    expect(hits("(carril), arcén.")).toEqual(["carril", "arcen"]);
  });
});

describe("searchGlossary", () => {
  it("finds by Latin American word and by definition", () => {
    expect(searchGlossary("berma")[0].id).toBe("arcen");
    expect(searchGlossary("PLACA").some((e) => e.id === "matricula")).toBe(true);
    expect(searchGlossary("rotonda")[0].id).toBe("glorieta");
    expect(searchGlossary("zzzz")).toEqual([]);
  });
});
