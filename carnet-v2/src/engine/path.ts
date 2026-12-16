// The daily path: numbered steps toward the exam (Duolingo-style), with checkpoint mock exams.
// CONTRACT (other screens rely on it): buildPath and Step. Implementation is being filled in.
import type { Question, State } from "./types";

export interface Step {
  /** 1-based step number. */ n: number;
  kind: "lesson" | "checkpoint";
  /** Topic id (lessons) or "" (checkpoints). */ topic: string;
  /** Question ids for a lesson; [] for a checkpoint (it runs a 30-question mock). */ ids: string[];
  state: "done" | "current" | "locked";
  /** Unit number, for the banner. */ unit: number;
}

export function buildPath(bank: { questions: Question[] }, s: State): Step[] {
  void bank; void s;
  return [];
}
