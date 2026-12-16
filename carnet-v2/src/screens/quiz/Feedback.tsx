import { useEffect, useRef } from "react";
import type { Question } from "../../engine/types";
import { Mascot } from "../../art/Art";
import { useStrings } from "../../i18n";
import { Glossed } from "./Glossed";
import { QZ } from "./strings";

/** Feedback panel: verdict, correct answer, explanation, tip and the continue button. */
export function Feedback({ q, ok, retry, combo, onContinue, continueLabel }: {
  q: Question; ok: boolean; retry: boolean; combo: number | null; onContinue: () => void; continueLabel?: string;
}) {
  const s = useStrings(QZ);
  const btn = useRef<HTMLButtonElement>(null);
  useEffect(() => { btn.current?.focus({ preventScroll: true }); }, []);
  return (
    <section className={`qz-fb ${ok ? "qz-fb-ok" : "qz-fb-bad"}`} aria-live="polite">
      <div className="qz-fb-scroll">
        {combo !== null && (
          <div className="qz-combo"><Mascot size={44} /><span className="qz-bubble">{s.combo.replace("{n}", String(combo))}</span></div>
        )}
        <h2 className="qz-fb-title">{ok ? s.right : s.wrong}</h2>
        {!ok && <p className="qz-fb-ans"><b>{s.answerWas}</b> <Glossed text={q.options[q.answer]} /></p>}
        {q.explanation && <p><Glossed text={q.explanation} /></p>}
        {q.tip && <div className="qz-tip"><span className="qz-tip-h">{s.tip}</span><p><Glossed text={q.tip} /></p></div>}
        {!ok && retry && <p className="small qz-fb-retry">{s.retry}</p>}
      </div>
      <button ref={btn} type="button" className={`btn ${ok ? "btn-ok" : "btn-bad"} qz-go`} onClick={onContinue}>{continueLabel ?? s.cont}</button>
    </section>
  );
}
