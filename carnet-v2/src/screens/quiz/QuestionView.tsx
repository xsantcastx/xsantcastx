import type { Question } from "../../engine/types";
import { useStrings } from "../../i18n";
import { AnswerOption, type OptionState } from "./AnswerOption";
import { SignArt } from "./SignArt";
import { LETTERS, QZ } from "./strings";

/** The question: sign (if any), text and its options. picked/revealed decide the colours. */
export function QuestionView({ q, picked, revealed, onPick }: {
  q: Question; picked: number | null; revealed: boolean; onPick: (i: number) => void;
}) {
  const s = useStrings(QZ);
  const stateOf = (i: number): OptionState => {
    if (!revealed) return i === picked ? "picked" : "idle";
    if (i === q.answer) return "right";
    return i === picked ? "wrong" : "dim";
  };
  const noteOf = (i: number) => {
    if (!revealed) return undefined;
    if (i === q.answer) return picked === i ? s.yoursOk : s.correctIs;
    return i === picked ? s.yours : undefined;
  };
  return (
    <div className="qz-q">
      {q.sign && <SignArt kind={q.sign.kind} label={q.sign.label} name={`${s.sign} ${q.sign.label}`.trim()} />}
      <h1 className="qz-text">{q.text}</h1>
      <div role="radiogroup" aria-label={s.options} className="qz-opts">
        {q.options.map((o, i) => (
          <AnswerOption key={i} letter={LETTERS[i]} state={stateOf(i)} checked={i === picked} locked={revealed} note={noteOf(i)} onClick={() => onPick(i)}>{o}</AnswerOption>
        ))}
      </div>
    </div>
  );
}
