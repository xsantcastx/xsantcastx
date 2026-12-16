// Resumen de la unidad: the trucos of every question in a unit, mistakes to review first.
import { useApp } from "../app/store";
import { buildPath } from "../engine/path";
import { useStrings } from "../i18n";
import { Learned } from "./quiz/Learned";

const S = {
  es: { back: "Volver a Hoy", eyebrow: "Resumen · unidad {u}", left: "Te quedan {n} preguntas por ver en esta unidad.", none: "Aún no has hecho ninguna lección de esta unidad.", start: "Empezar la unidad", review: "Repasar mis fallos" },
  en: { back: "Back to Today", eyebrow: "Summary · unit {u}", left: "{n} questions in this unit still to see.", none: "You have not done any lesson in this unit yet.", start: "Start the unit", review: "Review my mistakes" },
};

export default function Summary({ unit }: { unit: number }) {
  const { state, bank, go } = useApp();
  const s = useStrings(S);
  const steps = buildPath(bank, state).filter((x) => x.unit === unit && x.kind === "lesson");
  const byId = new Map(bank.questions.map((q) => [q.id, q]));
  const ids = steps.flatMap((x) => x.ids);
  const items = ids.flatMap((id) => { const a = state.ans[id], q = byId.get(id); return a && q && a[0] + a[1] > 0 ? [{ q, ok: a[2] === 1 }] : []; });
  const left = ids.length - items.length;
  const topic = steps[0] ? bank.topics[steps[0].topic] ?? steps[0].topic : "";
  return (
    <>
      <a href="#/today" className="small" style={{ color: "var(--t-link, #0A5AB4)", fontWeight: 600 }}>{s.back}</a>
      <div>
        <span className="eyebrow">{s.eyebrow.replace("{u}", String(unit))}</span>
        <h1 className="h1">{topic}</h1>
      </div>
      {items.length ? <Learned items={items} open /> : <p className="muted">{s.none}</p>}
      {left > 0 && items.length > 0 && <p className="small muted">{s.left.replace("{n}", String(left))}</p>}
      {items.some((x) => !x.ok) && <button type="button" className="btn btn-p" onClick={() => go("session/review")}>{s.review}</button>}
      {!items.length && steps[0] && steps[0].state !== "locked" && <button type="button" className="btn btn-p" onClick={() => go("session/step/" + steps[0].n)}>{s.start}</button>}
    </>
  );
}
