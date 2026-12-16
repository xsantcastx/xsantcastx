// Saved state. Same shape as v1 (localStorage key "dgtB_v1") so progress carries over.

/** Per-question record: [correct, wrong, lastWasCorrect (1/0), streak, dueRound]. */
export type Answer = [number, number, number, number, number];

export interface MockResult {
  /** Timestamp (ms). */ d: number;
  /** Mistakes. */ e: number;
  /** 1 = passed (3 mistakes or fewer). */ p: 0 | 1;
  /** Minutes used. */ m: number;
}

export interface GameState {
  xp: number;
  /** Current run of correct answers. */ combo: number;
  /** Best run ever. */ best: number;
  /** Last practice day, "YYYY-M-D" local time (v1 format). */ day: string | null;
  /** Consecutive practice days. */ days: number;
  /** Badges earned: id -> timestamp. */ b: Record<string, number>;
  /** XP earned this ISO week. */ wk?: { id: string; xp: number };
  /** Best day streak ever (never goes down; older saves fall back to `days`). */ bd?: number;
  alias?: string;
}

export interface State {
  v: 1;
  ans: Record<string, Answer>;
  sims: MockResult[];
  upd: number;
  /** Practice rounds started (drives spaced repetition). */ round?: number;
  g?: GameState;
  /** v2: exam date "YYYY-MM-DD", or null if the learner has none yet. */ exam?: string | null;
  /** v2: onboarding finished. */ onb?: 1;
  /** v2: interface language. */ lang?: "es" | "en";
  /** v2: gems wallet and cosmetics. own = item ids bought; wear = equipped item per slot; theme = accent id. */
  gm?: { gems: number; own: string[]; wear: Record<string, string>; theme?: string; freeze?: number };
  /** v2: practice days, "YYYY-M-D" -> answers that day (for the activity calendar). */ act?: Record<string, number>;
  /** v2: daily XP goal (default 20). */ goal?: 10 | 20 | 30 | 50;
  /** v2: XP earned per day, "YYYY-M-D" -> XP (the daily goal counts this). */ xd?: Record<string, number>;
  /** v2: days bridged by a streak freeze, "YYYY-M-D" (shown in the streak calendar). */ fz?: string[];
  /** v2: league. tier = last tier (0 Hierro .. 6 Diamante) the learner has seen celebrated; week = ISO week of that. */
  lg?: { tier: number; week: string };
  /** v2: mini-game best scores by game id. */ mg?: Record<string, number>;
}

export interface Question {
  id: string;
  topic: string;
  text: string;
  options: [string, string, string] | string[];
  answer: number;
  explanation: string;
  tip: string;
  sign?: { kind: string; label: string };
}

export type Rng = () => number;

export const emptyState = (): State => ({ v: 1, ans: {}, sims: [], upd: 0 });
