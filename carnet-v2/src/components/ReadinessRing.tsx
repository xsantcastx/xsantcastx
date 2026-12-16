import { useT } from "../i18n";
import type { MockResult } from "../engine/types";
import { PASS_MAX_MISTAKES, readiness } from "../engine/readiness";
import "./ReadinessRing.css";

/** The answer to "am I ready?": a ring that fills with each passed mock, plus the last 5 results. */
export function ReadinessRing({ sims }: { sims: MockResult[] }) {
  const t = useT();
  const r = readiness(sims);
  const verdict = r.ready ? t("ready.yes") : r.streak >= 3 ? t("ready.almost") : t("ready.no");
  const R = 52, C = 2 * Math.PI * R;
  const slots = Array.from({ length: 5 }, (_, i) => r.last[i]);
  return (
    <section className={`c-ready${r.ready ? " c-ready--done" : ""}`} aria-label={t("ready.question")}>
      <div className="c-ready__ring">
        <svg viewBox="0 0 120 120" aria-hidden>
          <circle cx="60" cy="60" r={R} className="c-ready__track" />
          <circle cx="60" cy="60" r={R} className="c-ready__fill"
            strokeDasharray={C} strokeDashoffset={C * (1 - r.progress)} transform="rotate(-90 60 60)" />
        </svg>
        <div className="c-ready__center">
          <strong>{Math.min(r.streak, 5)}/5</strong>
        </div>
      </div>
      <div className="c-ready__text">
        <span className="c-ready__q">{t("ready.question")}</span>
        <strong className="c-ready__verdict">{verdict}</strong>
        <span className="c-ready__goal">{r.ready ? t("ready.streak", { n: 5 }) : t("ready.goal")}</span>
        <ol className="c-ready__dots">
          {slots.map((s, i) => (
            <li key={i} className={s ? (s.e <= PASS_MAX_MISTAKES ? "pass" : "fail") : "empty"}
              aria-label={s ? t("ready.mock", { n: i + 1, e: s.e }) : t("ready.mockEmpty")}>
              {s ? s.e : ""}
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
