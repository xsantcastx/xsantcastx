import { useEffect, useMemo, useRef, useState } from "react";
import { useApp } from "../app/store";
import { BY_ID, CAT_ORDER, GLOSSARY, norm, searchGlossary, type GlossCat } from "../content/glossary";
import { useStrings } from "../i18n";
import { CAT_LABEL } from "./quiz/Glossed";
import "./dictionary.css";

const S = {
  es: {
    title: "Diccionario del conductor", eyebrow: "Practicar",
    intro: "Muchas palabras del examen son de España y cambian en Latinoamérica: arcén es berma, glorieta es rotonda, turismo es carro. Búscalas aquí.",
    search: "Buscar una palabra", ph: "Prueba con berma, placa, parquear...", all: "Todas", filter: "Filtrar por tema",
    count: "{n} palabras", one: "1 palabra", empty: "No encontramos esa palabra.", emptyHint: "Prueba con otra o quita el filtro.",
    clear: "Borrar búsqueda", latam: "En Latinoamérica:", results: "Resultados",
  },
  en: {
    title: "Driver's dictionary", eyebrow: "Practice",
    intro: "Many exam words are Spain-specific and differ in Latin America: arcén is berma, glorieta is rotonda, turismo is carro. Look them up here.",
    search: "Search for a word", ph: "Try berma, placa, parquear...", all: "All", filter: "Filter by topic",
    count: "{n} words", one: "1 word", empty: "We could not find that word.", emptyHint: "Try another, or remove the filter.",
    clear: "Clear search", latam: "In Latin America:", results: "Results",
  },
};

const letterOf = (term: string) => norm(term).charAt(0).toUpperCase();

export default function Dictionary({ q }: { q?: string }) {
  const { lang } = useApp();
  const s = useStrings(S);
  const arg = q ? decodeURIComponent(q) : "";
  const target = arg && BY_ID[arg] ? arg : "";
  const [query, setQuery] = useState(target ? "" : arg);
  const [cat, setCat] = useState<GlossCat | "all">("all");
  const [hl, setHl] = useState(target);
  const refs = useRef<Record<string, HTMLElement | null>>({});

  useEffect(() => { // a new #/dictionary/<id> or search arrives
    const t = q ? decodeURIComponent(q) : "";
    if (t && BY_ID[t]) { setQuery(""); setCat("all"); setHl(t); } else { setHl(""); if (t) setQuery(t); }
  }, [q]);
  useEffect(() => {
    if (!hl) return;
    const el = refs.current[hl];
    if (!el) return;
    el.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    el.focus({ preventScroll: true });
  }, [hl]);

  const searching = norm(query).trim() !== "";
  const list = useMemo(() => {
    const found = searchGlossary(query).filter((e) => cat === "all" || e.cat === cat);
    return searching ? found : [...found].sort((a, b) => norm(a.term).localeCompare(norm(b.term), "es"));
  }, [query, cat, searching]);
  const cats = CAT_ORDER.filter((c) => GLOSSARY.some((e) => e.cat === c));
  const labels = CAT_LABEL[lang];

  const card = (e: (typeof GLOSSARY)[number]) => (
    <article key={e.id} id={"dict-" + e.id} ref={(el) => { refs.current[e.id] = el; }} tabIndex={-1}
      className={`dict-card${hl === e.id ? " dict-hl" : ""}`}>
      <div className="dict-card-h"><h3>{e.term}</h3><span className="dict-cat">{labels[e.cat]}</span></div>
      {lang === "en" && <p className="dict-en">{e.en}</p>}
      <p>{e.es}</p>
      {e.latam && <p className="dict-latam"><b>{s.latam}</b> {e.latam}</p>}
    </article>
  );

  // Grouped by initial when browsing, flat (best match first) when searching.
  const groups: [string, typeof list][] = [];
  if (!searching) for (const e of list) {
    const l = letterOf(e.term), last = groups[groups.length - 1];
    if (last && last[0] === l) last[1].push(e); else groups.push([l, [e]]);
  }
  return (
    <div className="dict">
      <header className="dict-head">
        <span className="eyebrow">{s.eyebrow}</span>
        <h1 className="h1">{s.title}</h1>
        <p className="muted">{s.intro}</p>
      </header>
      <div className="dict-search">
        <label className="dict-lbl" htmlFor="dict-q">{s.search}</label>
        <div className="dict-field">
          <input id="dict-q" type="search" value={query} placeholder={s.ph} autoComplete="off" autoCapitalize="none" spellCheck={false}
            onChange={(e) => { setQuery(e.target.value); setHl(""); }} />
          {query && <button type="button" className="dict-x" aria-label={s.clear} onClick={() => setQuery("")}>×</button>}
        </div>
      </div>
      <div className="dict-chips" role="group" aria-label={s.filter}>
        {(["all", ...cats] as const).map((c) => (
          <button key={c} type="button" className="dict-chip" aria-pressed={cat === c} onClick={() => setCat(c)}>{c === "all" ? s.all : labels[c]}</button>
        ))}
      </div>
      <p className="muted small" aria-live="polite">{list.length === 1 ? s.one : s.count.replace("{n}", String(list.length))}</p>
      {list.length === 0 ? (
        <div className="card dict-empty"><b>{s.empty}</b><p className="muted">{s.emptyHint}</p></div>
      ) : searching ? (
        <section className="dict-list" aria-label={s.results}>{list.map(card)}</section>
      ) : (
        groups.map(([l, items]) => (
          <section key={l} className="dict-group" aria-label={l}>
            <h2 className="dict-letter" aria-hidden>{l}</h2>
            <div className="dict-list">{items.map(card)}</div>
          </section>
        ))
      )}
    </div>
  );
}
