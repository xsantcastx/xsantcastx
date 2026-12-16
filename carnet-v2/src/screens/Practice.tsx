// Practice tab: review mistakes, then topics with progress; weak topics are flagged.
import { useState } from "react";
import { useApp } from "../app/store";
import { isPending, topicStats } from "../engine/srs";
import { useStrings } from "../i18n";
import "./practice.css";

const S = {
  es: {
    title: "Practicar", sub: "Elige un tema. Primero salen las preguntas que fallaste.", reviewH: "Repasar mis fallos", tools: "Herramientas", dictH: "Diccionario del conductor", dictD: "Qué significa cada palabra, con equivalentes de Latinoamérica.", signsH: "Señales de tráfico", signsD: "Todas las señales con su significado y un truco.", gamesH: "Juegos", gamesD: "Partidas de un minuto con las señales. Suman XP.",
    pending: "{n} preguntas pendientes. Cada una se quita tras 3 aciertos seguidos.", none: "No tienes fallos pendientes.", review: "Repasar",
    filter: "Filtrar temas", all: "Todos los temas", weak: "A reforzar", mastered: "{n} de {total} dominadas",
    acc: "{pct} % de aciertos", fresh: "Sin empezar", noWeak: "Ningún tema necesita refuerzo ahora mismo.",
  },
  en: {
    title: "Practice", sub: "Pick a topic. Questions you missed come first.", tools: "Tools", dictH: "Driver's dictionary", dictD: "What each Spanish driving word means, with Latin American equivalents.", signsH: "Road signs", signsD: "Every sign with its meaning and a memory trick.", gamesH: "Games", gamesD: "One-minute rounds with road signs. They earn XP.", reviewH: "Review my mistakes",
    pending: "{n} questions pending. Each one clears after 3 correct in a row.", none: "You have no pending mistakes.", review: "Review",
    filter: "Filter topics", all: "All topics", weak: "Needs work", mastered: "{n} of {total} mastered",
    acc: "{pct}% correct", fresh: "Not started", noWeak: "No topic needs work right now.",
  },
};

export default function Practice() {
  const { state, bank, go } = useApp();
  const s = useStrings(S);
  const [tab, setTab] = useState<"all" | "weak">("all");
  const pending = bank.questions.filter((q) => isPending(state, q.id)).length;
  const topics = Object.entries(bank.topics).map(([id, name]) => {
    const ids = bank.questions.filter((q) => q.topic === id).map((q) => q.id);
    const st = topicStats(state, ids);
    const answered = ids.reduce((t, i) => t + (state.ans[i] ? state.ans[i][0] + state.ans[i][1] : 0), 0);
    return { id, name, st, weak: st.pct !== null && st.pct < 75 && answered >= 5 };
  });
  const weakCount = topics.filter((t) => t.weak).length;
  const shown = tab === "weak" ? topics.filter((t) => t.weak) : topics;
  return (
    <>
      <header className="pr-head"><h1 className="h1">{s.title}</h1><p className="muted">{s.sub}</p></header>
      <section className="card pr-review">
        <div className="pr-review-t"><b>{s.reviewH}</b><span className="small muted">{pending ? s.pending.replace("{n}", String(pending)) : s.none}</span></div>
        <button type="button" className="btn btn-p pr-review-b" disabled={!pending} onClick={() => go("session/review")}>{s.review}</button>
      </section>
      <nav className="pr-tools" aria-label={s.tools}>
        <a href="#/dictionary" className="card pr-tool"><b>{s.dictH}</b><span className="small muted">{s.dictD}</span></a>
        <a href="#/signs" className="card pr-tool"><b>{s.signsH}</b><span className="small muted">{s.signsD}</span></a>
        <a href="#/games" className="card pr-tool"><b>{s.gamesH}</b><span className="small muted">{s.gamesD}</span></a>
      </nav>
      <div role="tablist" aria-label={s.filter} className="pr-tabs">
        <button type="button" role="tab" aria-selected={tab === "all"} onClick={() => setTab("all")}>{s.all}</button>
        <button type="button" role="tab" aria-selected={tab === "weak"} onClick={() => setTab("weak")}>{s.weak} ({weakCount})</button>
      </div>
      {shown.length === 0 && <p className="muted">{s.noWeak}</p>}
      <div className="grid2">
        {shown.map(({ id, name, st, weak }) => {
          const mastered = s.mastered.replace("{n}", String(st.mastered)).replace("{total}", String(st.total));
          const pct = st.total ? Math.round((st.mastered * 100) / st.total) : 0;
          return (
            <button key={id} type="button" className={`pr-tile${weak ? " pr-weak" : ""}`} onClick={() => go(`session/topic/${id}`)}>
              <span className="pr-tile-h"><b>{name}</b>{weak && <span className="pr-chip">{s.weak}</span>}</span>
              <div role="progressbar" aria-label={mastered} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} className="pr-bar"><div style={{ width: `${pct}%` }} /></div>
              <span className="small muted pr-tile-f"><span>{mastered}</span><span>{st.pct === null ? s.fresh : s.acc.replace("{pct}", String(st.pct))}</span></span>
            </button>
          );
        })}
      </div>
    </>
  );
}
