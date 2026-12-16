// Thin typed wrapper over the live ranking module (/carnet/online.js, Firebase). It is loaded
// lazily, only when the league is opened or the learner signed in before, and every call returns
// a value instead of throwing: being offline must never break the app.
import type { State } from "../engine/types";
import { levelFor, weekXp } from "../engine/game";
import type { RankRow } from "../engine/league";

export const ALIAS_RE = /^[\p{L}\p{N}_ .-]{3,20}$/u;
export const validAlias = (a: string) => ALIAS_RE.test(a);
/** Server rule: xp grows by at most this much per write. */
export const MAX_STEP = 5000;
const MAX_CREATE = 50000;
const FLAG = "dgtB_online";
const TIMEOUT = 10000;

export interface OnlineUser { uid: string }
export interface Entry { alias: string; xp: number; level: number; best: number; weekId: string; weekXp: number }
export interface Score { alias: string; xp: number; level: number; best: number; weekXp: number }
export type Result<T> = { ok: true; value: T } | { ok: false; reason: "offline" | "timeout" | "cancelled" | "error" };

interface Mod {
  user(): Promise<{ uid: string } | null>;
  signIn(): Promise<{ uid: string } | null>;
  signOut(): Promise<void>;
  myEntry(): Promise<Entry | null>;
  publish(s: Score): Promise<boolean>;
  deleteMe(): Promise<void>;
  top(kind: "week" | "all"): Promise<(Entry & { id: string })[]>;
}

const MODULE_URL = "/carnet/online.js";
let mod: Promise<Mod> | null = null;
const load = () => (mod ??= (import(/* @vite-ignore */ MODULE_URL) as Promise<Mod>).catch((e) => { mod = null; throw e; }));

export const signedBefore = () => { try { return localStorage.getItem(FLAG) === "1"; } catch { return false; } };

function why(e: unknown): "offline" | "timeout" | "cancelled" | "error" {
  const code = String((e as { code?: string })?.code ?? "");
  const msg = String((e as Error)?.message ?? e);
  if (msg === "timeout") return "timeout";
  if (code.includes("popup-closed") || code.includes("cancelled")) return "cancelled";
  if (typeof navigator !== "undefined" && navigator.onLine === false) return "offline";
  if (code.includes("network") || code.includes("unavailable") || /Failed to fetch|dynamically imported|network/i.test(msg)) return "offline";
  return "error";
}

async function call<T>(f: (m: Mod) => Promise<T>, ms = TIMEOUT): Promise<Result<T>> {
  try {
    const value = await Promise.race([
      load().then(f),
      new Promise<never>((_, rej) => setTimeout(() => rej(new Error("timeout")), ms)),
    ]);
    return { ok: true, value };
  } catch (e) { return { ok: false, reason: why(e) }; }
}

export const currentUser = (): Promise<Result<OnlineUser | null>> => call(async (m) => { const u = await m.user(); return u ? { uid: u.uid } : null; });
// The sign-in popup can take as long as the learner needs.
export const signIn = (): Promise<Result<OnlineUser | null>> => call(async (m) => { const u = await m.signIn(); return u ? { uid: u.uid } : null; }, 180000);
export const signOut = () => call((m) => m.signOut());
export const deleteMyRanking = () => call((m) => m.deleteMe());
export const myEntry = () => call((m) => m.myEntry());
export const fetchTop = (kind: "week" | "all"): Promise<Result<RankRow[]>> =>
  call(async (m) => (await m.top(kind)).map((r) => ({ id: r.id, alias: r.alias, xp: r.xp, weekXp: kind === "week" ? r.weekXp : r.weekXp ?? 0, level: r.level, best: r.best })));

/** Keeps a write inside the server rules. server = the learner's current entry, if any. */
export function clampScore(score: Score, server: { xp: number } | null): Score {
  const floor = server?.xp ?? 0;
  const ceil = server ? server.xp + MAX_STEP : MAX_CREATE;
  const xp = Math.max(floor, Math.min(Math.floor(score.xp), ceil, 1e6));
  const int = (n: number, max: number) => Math.max(0, Math.min(Math.floor(n), max));
  return { alias: score.alias, xp, level: int(score.level, 50), best: int(score.best, 100000), weekXp: int(score.weekXp, xp) };
}

export function scoreOf(state: State, now = new Date()): Score | null {
  const g = state.g;
  const alias = g?.alias?.trim();
  if (!g || !alias || !validAlias(alias)) return null;
  return { alias, xp: g.xp, level: levelFor(g.xp).n, best: g.best, weekXp: weekXp(g, now) };
}

/** Publishes the learner's score when signed in; resolves to what happened. Never throws. */
export async function publishNow(state: State): Promise<Result<boolean>> {
  const score = scoreOf(state);
  if (!score) return { ok: true, value: false };
  const u = await currentUser();
  if (!u.ok) return u;
  if (!u.value) return { ok: true, value: false };
  const e = await myEntry();
  if (!e.ok) return e;
  return call((m) => m.publish(clampScore(score, e.value)));
}

/** Fire-and-forget after a lesson or mock: only if the learner signed in before. */
export function publishScore(state: State): void {
  if (signedBefore()) void publishNow(state);
}
