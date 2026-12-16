import type { ReactNode } from "react";

export type OptionState = "idle" | "picked" | "right" | "wrong" | "dim";

/** One big tappable answer. Colour is never the only signal: a note names right and wrong. */
export function AnswerOption({ letter, state, checked, locked, note, onClick, children }: {
  letter: string; state: OptionState; checked: boolean; locked?: boolean; note?: string; onClick: () => void; children: ReactNode;
}) {
  return (
    <button type="button" role="radio" aria-checked={checked}
      aria-disabled={locked || undefined} className={`qz-opt qz-opt-${state}`} onClick={locked ? undefined : onClick}>
      <span className="qz-letter" aria-hidden>{letter}</span>
      <span className="qz-opt-body">{children}{note && <span className="qz-opt-note">{note}</span>}</span>
    </button>
  );
}
