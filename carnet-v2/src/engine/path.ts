// The daily path: numbered steps toward the exam (Duolingo-style), with checkpoint mock exams.
// CONTRACT (other screens rely on it): buildPath and Step.
import type { Question, State } from "./types";

export interface Step {
  /** 1-based step number. */ n: number;
  kind: "lesson" | "checkpoint";
  /** Topic id (lessons) or "" (checkpoints). */ topic: string;
  /** Question ids for a lesson; [] for a checkpoint (it runs a 30-question mock). */ ids: string[];
  state: "done" | "current" | "locked";
  /** Unit number, for the banner. */ unit: number;
}

/** Teaching order of the topics. */
export const TOPIC_ORDER = ["sen", "vel", "pri", "ade", "man", "alc", "seg", "veh", "rie", "usu", "acc", "doc", "efi"] as const;
const LESSON_SIZE = 10;
const MIN_LESSON = 6;
const CHECKPOINT_EVERY = 5;

/** Splits ids into balanced chunks of about LESSON_SIZE (never fewer than MIN_LESSON unless there are too few ids). */
function chunk(ids: string[]): string[][] {
  if (!ids.length) return [];
  const k = Math.max(1, Math.min(Math.round(ids.length / LESSON_SIZE), Math.floor(ids.length / MIN_LESSON)));
  const out: string[][] = [];
  let at = 0;
  for (let i = 0; i < k; i++) {
    const size = Math.floor(ids.length / k) + (i < ids.length % k ? 1 : 0);
    out.push(ids.slice(at, at + size));
    at += size;
  }
  return out;
}

export function buildPath(bank: { questions: Question[] }, s: State): Step[] {
  const raw: Omit<Step, "n" | "state">[] = [];
  let lessons = 0;
  let unit = 0;
  const checkpoint = () => raw.push({ kind: "checkpoint", topic: "", ids: [], unit });
  for (const topic of TOPIC_ORDER) {
    const ids = bank.questions.filter((q) => q.topic === topic).map((q) => q.id).sort();
    const parts = chunk(ids);
    if (!parts.length) continue;
    unit++;
    for (const part of parts) {
      raw.push({ kind: "lesson", topic, ids: part, unit });
      if (++lessons % CHECKPOINT_EVERY === 0) checkpoint();
    }
  }
  if (raw.length && raw[raw.length - 1].kind !== "checkpoint") checkpoint();

  const passed = s.sims.filter((m) => m.p === 1).length;
  let checkpoints = 0;
  let foundCurrent = false;
  return raw.map((r, i) => {
    let done: boolean;
    if (r.kind === "checkpoint") done = passed >= ++checkpoints;
    // A lesson is done once every question in it has been answered, right or wrong:
    // finishing it moves the path on, and the misses come back through review.
    else done = r.ids.every((id) => { const a = s.ans[id]; return !!a && a[0] + a[1] > 0; });
    let state: Step["state"] = "locked";
    if (!foundCurrent) {
      if (done) state = "done";
      else { state = "current"; foundCurrent = true; }
    }
    return { ...r, n: i + 1, state };
  });
}
