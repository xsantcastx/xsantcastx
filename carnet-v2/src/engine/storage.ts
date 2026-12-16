// Reads and writes the saved state. Same localStorage key as v1, so switching to v2 keeps progress.
import { emptyState, type State } from "./types";

export const STORAGE_KEY = "dgtB_v1";
const MAX_SIMS = 60;

/** Accepts v1 or v2 saves; anything that doesn't look like a save gives a fresh state. */
export function parseSave(raw: string | null): State {
  if (!raw) return emptyState();
  try {
    const d = JSON.parse(raw);
    if (!d || d.v !== 1 || typeof d.ans !== "object" || d.ans === null || !Array.isArray(d.sims)) return emptyState();
    // v1 saves written before streaks existed have 3-item records; pad them.
    const ans: State["ans"] = {};
    for (const [k, a] of Object.entries(d.ans as Record<string, number[]>)) {
      if (!Array.isArray(a)) continue;
      ans[k] = [a[0] ?? 0, a[1] ?? 0, a[2] ?? 0, a[3] ?? (a[2] ? 1 : 0), a[4] ?? 0];
    }
    return { ...d, ans, sims: d.sims.slice(-MAX_SIMS) };
  } catch {
    return emptyState();
  }
}

export const serialize = (s: State) => JSON.stringify({ ...s, sims: s.sims.slice(-MAX_SIMS) });
