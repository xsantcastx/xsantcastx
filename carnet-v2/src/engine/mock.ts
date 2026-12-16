// A 30-question mock exam with questions spread across topics in proportion to the bank.
import type { Question, Rng } from "./types";
import { shuffle } from "./srs";

export const MOCK_SIZE = 30;
export const MOCK_MINUTES = 30;

export function buildMock(questions: Question[], rng: Rng, size = MOCK_SIZE): string[] {
  const byTopic = new Map<string, string[]>();
  for (const q of questions) byTopic.set(q.topic, [...(byTopic.get(q.topic) ?? []), q.id]);
  let pool: string[] = [];
  for (const ids of byTopic.values()) {
    const n = Math.max(1, Math.round((ids.length / questions.length) * size));
    pool.push(...shuffle(ids, rng).slice(0, n));
  }
  pool = shuffle(pool, rng).slice(0, size);
  const rest = shuffle(questions.map((q) => q.id).filter((id) => !pool.includes(id)), rng);
  while (pool.length < size && rest.length) pool.push(rest.pop()!);
  return pool;
}
