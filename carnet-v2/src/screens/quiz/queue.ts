// Lesson queue: the planned questions, then each missed one asked once more at the end.

/** Queue after answering position idx. A first-pass miss is added again at the end (once). */
export function afterAnswer(queue: string[], base: number, idx: number, ok: boolean): string[] {
  const id = queue[idx];
  if (ok || idx >= base || queue.indexOf(id, base) !== -1) return queue;
  return [...queue, id];
}

/** Only first-pass answers count for progress records and accuracy. */
export const isFirstPass = (idx: number, base: number) => idx < base;
