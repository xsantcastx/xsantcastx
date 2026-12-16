// "Lo que has aprendido": one line per question (its truco), what to review first. Used after a lesson and on the unit summary page.
import { useState } from "react";
import { Icon } from "../../components/Icon";
import { useStrings } from "../../i18n";
import type { Question } from "../../engine/types";
import "./learned.css";

const S = {
  es: { title: "Lo que has aprendido", review: "Para repasar", answer: "Respuesta: {a}", more: "Ver todo ({n})", less: "Ver menos", back: "Estas vuelven en tu repaso hasta que las domines." },
  en: { title: "What you learned", review: "To review", answer: "Answer: {a}", more: "Show all ({n})", less: "Show less", back: "These come back in your review until you master them." },
};

export interface LearnedItem { q: Question; ok: boolean }

export function Learned({ items, title, open = false }: { items: LearnedItem[]; title?: string; open?: boolean }) {
  const s = useStrings(S);
  const [all, setAll] = useState(open);
  if (!items.length) return null;
  const miss = items.filter((x) => !x.ok), good = items.filter((x) => x.ok);
  const shown = all ? good : good.slice(0, 4);
  return (
    <section className="lrn card" aria-label={title ?? s.title}>
      {miss.length > 0 && (
        <>
          <h2 className="lrn-h lrn-h--miss">{s.review} · {miss.length}</h2>
          <ul className="lrn-list">
            {miss.map(({ q }) => (
              <li key={q.id} className="lrn-item lrn-item--miss">
                <span className="lrn-mark" aria-hidden><Icon name="close" size={16} /></span>
                <span><b>{q.tip}</b><span className="small muted lrn-a">{s.answer.replace("{a}", String(q.options[q.answer]))}</span></span>
              </li>
            ))}
          </ul>
          <p className="small muted">{s.back}</p>
        </>
      )}
      {good.length > 0 && (
        <>
          <h2 className="lrn-h">{title ?? s.title} · {good.length}</h2>
          <ul className="lrn-list">
            {shown.map(({ q }) => (
              <li key={q.id} className="lrn-item">
                <span className="lrn-mark lrn-mark--ok" aria-hidden><Icon name="check" size={16} /></span>
                <span>{q.tip}</span>
              </li>
            ))}
          </ul>
          {good.length > 4 && <button type="button" className="btn btn-g lrn-more" aria-expanded={all} onClick={() => setAll(!all)}>{all ? s.less : s.more.replace("{n}", String(good.length))}</button>}
        </>
      )}
    </section>
  );
}
