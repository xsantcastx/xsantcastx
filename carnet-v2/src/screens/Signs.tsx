// Sign catalogue: filter by family, search, tap a card for the memory trick.
import { useMemo, useState } from "react";
import { useApp } from "../app/store";
import { useStrings } from "../i18n";
import { SignSvg } from "./quiz/SignArt";
import { SIGNS, SIGN_GROUPS, type SignGroup } from "./quiz/signs";
import "./signs.css";

const S = {
  es: {
    title: "Señales de tráfico",
    rules: "Triángulo rojo: peligro. Círculo rojo: prohibición. Círculo azul: obligación. Cuadrado azul: indicación.",
    filter: "Filtrar por tipo", all: "Todas", search: "Buscar señal", ph: "Buscar por nombre o código", empty: "Ninguna señal coincide.",
    practice: "Practica estas señales", trick: "Truco", count: "{n} señales",
    g: { peligro: "Peligro", "prohibición": "Prohibición", "obligación": "Obligación", "indicación": "Indicación", fin: "Fin" } as Record<SignGroup, string>,
  },
  en: {
    title: "Road signs",
    rules: "Red triangle: danger. Red circle: prohibition. Blue circle: obligation. Blue square: information.",
    filter: "Filter by type", all: "All", search: "Search signs", ph: "Search by name or code", empty: "No sign matches.",
    practice: "Practise these signs", trick: "Memory trick", count: "{n} signs",
    g: { peligro: "Danger", "prohibición": "Prohibition", "obligación": "Obligation", "indicación": "Information", fin: "End" } as Record<SignGroup, string>,
  },
};

const norm = (t: string) => t.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

export default function Signs(_: { q?: string }) {
  const { lang, go } = useApp();
  const s = useStrings(S);
  const [group, setGroup] = useState<SignGroup | "all">("all");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const list = useMemo(() => {
    const n = norm(query.trim());
    return SIGNS.filter((e) => (group === "all" || e.group === group) &&
      (!n || norm(`${e.code} ${e.name.es} ${e.name.en}`).includes(n)));
  }, [group, query]);

  return (
    <div className="sg">
      <header className="sg-head">
        <h1>{s.title}</h1>
        <p className="muted">{s.rules}</p>
      </header>
      <div className="sg-chips" role="group" aria-label={s.filter}>
        {(["all", ...SIGN_GROUPS] as const).map((g) => (
          <button key={g} type="button" aria-pressed={group === g} onClick={() => setGroup(g)}>
            {g === "all" ? s.all : s.g[g]}
          </button>
        ))}
      </div>
      <div className="sg-bar">
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} aria-label={s.search} placeholder={s.ph} />
        <button type="button" className="sg-practice" onClick={() => go("session/topic/sen")}>{s.practice}</button>
      </div>
      <p className="muted sg-count" aria-live="polite">{s.count.replace("{n}", String(list.length))}</p>
      {list.length === 0 && <p className="muted">{s.empty}</p>}
      <ul className="sg-grid">
        {list.map((e) => {
          const isOpen = open === e.kind;
          const name = e.name[lang];
          return (
            <li key={e.kind}>
              <button type="button" className="sg-card" aria-expanded={e.truco ? isOpen : undefined}
                onClick={() => e.truco && setOpen(isOpen ? null : e.kind)} data-static={e.truco ? undefined : ""}>
                <span className="sg-art"><SignSvg kind={e.kind} label={e.label} size={96} name={name} /></span>
                <span className="sg-code">{e.code}</span>
                <span className="sg-name">{name}</span>
                <span className="sg-meaning">{e.meaning[lang]}</span>
                {e.truco && isOpen && <span className="sg-truco"><b>{s.trick}:</b> {e.truco[lang]}</span>}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
