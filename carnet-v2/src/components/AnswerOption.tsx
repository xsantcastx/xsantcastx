import { Icon } from "./Icon";
import { useT } from "../i18n";
import "./AnswerOption.css";

/**
 * idle: can be chosen · selected: chosen, not yet checked
 * correct: the right answer (after checking) · wrong: your answer, and it was wrong
 * chosenRight: your answer, and it was right · dimmed: other answers after checking
 */
export type AnswerState = "idle" | "selected" | "correct" | "wrong" | "chosenRight" | "dimmed";

export function AnswerOption({
  letter, text, state = "idle", onSelect,
}: { letter: string; text: string; state?: AnswerState; onSelect?: () => void }) {
  const t = useT();
  const revealed = state === "correct" || state === "wrong" || state === "chosenRight" || state === "dimmed";
  const status =
    state === "correct" ? t("q.correct") : state === "wrong" ? t("q.yourWrong") : state === "chosenRight" ? t("q.yourRight") : null;
  const icon = state === "correct" || state === "chosenRight" ? "check" : state === "wrong" ? "close" : null;
  return (
    <button
      type="button"
      className={`c-answer c-answer--${state}`}
      role="radio"
      aria-checked={state === "selected" || state === "wrong" || state === "chosenRight"}
      aria-disabled={revealed || undefined}
      onClick={revealed ? undefined : onSelect}
    >
      <span className="c-answer__letter" aria-hidden>{icon ? <Icon name={icon} size={18} /> : letter}</span>
      <span className="c-answer__text">
        {text}
        {status && <span className="c-answer__status">{status}</span>}
      </span>
    </button>
  );
}
