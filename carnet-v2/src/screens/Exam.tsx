// Exam tab: what the real exam is, your last mock results, and the start button.
import { useApp } from "../app/store";
import { Icon } from "../art/Art";
import type { IconName } from "../art/art";
import { readiness } from "../engine/readiness";
import { useStrings } from "../i18n";
import "./exam.css";

const S = {
  es: {
    title: "Examen", sub: "El simulacro es igual que el examen real de la DGT.", realH: "El examen real",
    q: "30 preguntas", qd: "Todas de tipo test, con tres respuestas.", t: "30 minutos", td: "Si se acaba el tiempo, se entrega solo.",
    f: "Máximo 3 fallos", fd: "Con 4 o más fallos estás suspendido.", start: "Hacer simulacro",
    lastH: "Tus últimos simulacros", none: "Aún no has hecho ningún simulacro.", apt: "APTO", nap: "NO APTO",
    mistakes: "{n} fallos", min: "{n} min", goal: "{n} de 5 aprobados seguidos", goalSub: "Meta: 5 simulacros aprobados seguidos con una media de 2 fallos o menos.",
    ready: "Listo para el examen", readyH: "Hacia el examen",
  },
  en: {
    title: "Exam", sub: "The mock exam works like the real DGT exam.", realH: "The real exam",
    q: "30 questions", qd: "All multiple choice, with three answers.", t: "30 minutes", td: "When time runs out, it is handed in for you.",
    f: "Up to 3 mistakes", fd: "With 4 or more mistakes you fail.", start: "Take a mock exam",
    lastH: "Your latest mock exams", none: "You have not taken a mock exam yet.", apt: "PASS", nap: "FAIL",
    mistakes: "{n} mistakes", min: "{n} min", goal: "{n} of 5 passed in a row", goalSub: "Goal: pass 5 mock exams in a row with an average of 2 mistakes or fewer.",
    ready: "Ready for the exam", readyH: "Towards the exam",
  },
};

export default function Exam() {
  const { state, go } = useApp();
  const s = useStrings(S);
  const r = readiness(state.sims);
  const last = state.sims.slice(-8).reverse();
  const facts: { icon: IconName; h: string; d: string }[] = [
    { icon: "examen", h: s.q, d: s.qd }, { icon: "clock", h: s.t, d: s.td }, { icon: "flag", h: s.f, d: s.fd },
  ];
  return (
    <>
      <header className="ex-head"><h1 className="h1">{s.title}</h1><p className="muted">{s.sub}</p></header>
      <div className="cols">
        <section className="card ex-real">
          <h2 className="ex-h">{s.realH}</h2>
          <ul className="ex-facts">
            {facts.map((f) => (
              <li key={f.h}><Icon name={f.icon} size={36} /><div><b>{f.h}</b><span className="small muted">{f.d}</span></div></li>
            ))}
          </ul>
          <button type="button" className="btn btn-p" onClick={() => go("mock")}>{s.start}</button>
        </section>
        <div className="ex-side">
          <section className="card ex-ready">
            <span className="eyebrow">{s.readyH}</span>
            <b className="ex-big">{r.ready ? s.ready : s.goal.replace("{n}", String(Math.min(r.streak, 5)))}</b>
            <p className="small muted">{s.goalSub}</p>
          </section>
          <section className="card">
            <h2 className="ex-h">{s.lastH}</h2>
            {last.length === 0 ? <p className="muted">{s.none}</p> : (
              <ul className="ex-list">
                {last.map((m) => (
                  <li key={m.d}>
                    <span className={`ex-tag ${m.p ? "ex-pass" : "ex-fail"}`}>{m.p ? s.apt : s.nap}</span>
                    <b>{s.mistakes.replace("{n}", String(m.e))}</b>
                    <span className="small muted">{new Date(m.d).toLocaleDateString()} · {s.min.replace("{n}", String(m.m))}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </>
  );
}
