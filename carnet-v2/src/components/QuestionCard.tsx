import { AnswerOption, type AnswerState } from "./AnswerOption";
import { ExplanationPanel } from "./ExplanationPanel";
import { ProgressBar } from "./ProgressBar";
import { RoadSign } from "./RoadSign";
import { Button } from "./Button";
import { useT } from "../i18n";
import type { Question } from "../engine/types";
import "./QuestionCard.css";

const LETTERS = ["A", "B", "C"];

/**
 * One question. Flow: pick an answer, tap Check, read the explanation, tap Next.
 * order = display order of the options (shuffled per question), as indexes into question.options.
 */
export function QuestionCard({
  question, order = [0, 1, 2], n, total, chosen, revealed, remark, last, onChoose, onCheck, onNext,
}: {
  question: Question; order?: number[]; n: number; total: number;
  chosen: number | null; revealed: boolean; remark?: string; last?: boolean;
  onChoose?: (option: number) => void; onCheck?: () => void; onNext?: () => void;
}) {
  const t = useT();
  const stateOf = (opt: number): AnswerState => {
    if (!revealed) return chosen === opt ? "selected" : "idle";
    if (opt === question.answer) return chosen === opt ? "chosenRight" : "correct";
    return chosen === opt ? "wrong" : "dimmed";
  };
  return (
    <article className="c-qcard">
      <div className="c-qcard__progress">
        <span>{t("q.progress", { n, total })}</span>
        <ProgressBar value={n / total} label={t("q.progress", { n, total })} size="sm" />
      </div>
      {question.sign && <RoadSign kind={question.sign.kind} label={question.sign.label} size={112} />}
      <h2 className="c-qcard__text">{question.text}</h2>
      <div className="c-qcard__options" role="radiogroup" aria-label={t("q.options")}>
        {order.map((opt, i) => (
          <AnswerOption key={opt} letter={LETTERS[i]} text={question.options[opt]} state={stateOf(opt)}
            onSelect={() => onChoose?.(opt)} />
        ))}
      </div>
      {revealed && chosen !== null && (
        <ExplanationPanel ok={chosen === question.answer} explanation={question.explanation} tip={question.tip} remark={remark} />
      )}
      <div className="c-qcard__action">
        {revealed ? (
          <Button size="lg" block onClick={onNext} iconAfter="arrowRight">{last ? t("q.finish") : t("q.next")}</Button>
        ) : (
          <Button size="lg" block onClick={onCheck} disabled={chosen === null}>{t("q.check")}</Button>
        )}
      </div>
    </article>
  );
}
