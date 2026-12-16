import { Icon } from "./Icon";
import { useT } from "../i18n";
import "./ExplanationPanel.css";

/** Shown after checking an answer: verdict, why, and the memory trick ("truco"). */
export function ExplanationPanel({
  ok, explanation, tip, remark,
}: { ok: boolean; explanation: string; tip: string; remark?: string }) {
  const t = useT();
  return (
    <section className={`c-expl c-expl--${ok ? "ok" : "ko"}`} aria-live="polite">
      <header className="c-expl__verdict">
        <span className="c-expl__badge" aria-hidden><Icon name={ok ? "check" : "close"} size={18} /></span>
        <h3>{ok ? t("x.right") : t("x.wrong")}</h3>
      </header>
      {remark && <p className="c-expl__remark">{remark}</p>}
      <p className="c-expl__body">{explanation}</p>
      <div className="c-expl__tip">
        <span className="c-expl__tip-label"><Icon name="bulb" size={18} />{t("x.tip")}</span>
        <p>{tip}</p>
      </div>
    </section>
  );
}
