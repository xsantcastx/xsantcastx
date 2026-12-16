// Thin typed wrapper over the live ranking module (/carnet/online.js, Firebase). It is loaded
// lazily, only when the league is opened or the learner signed in before, and every call returns
// a value instead of throwing: being offline must never break the app.
import type { State } from "../engine/types";
import { levelFor, weekXp } from "../engine/game";
import type { RankRow } from "../engine/league";
import { parseSave, serialize, STORAGE_KEY } from "../engine/storage";
import { mergeStates } from "../engine/sync";
import { useSyncExternalStore } from "react";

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
export type Fail = "offline" | "timeout" | "cancelled" | "denied" | "error";
export type Result<T> = { ok: true; value: T } | { ok: false; reason: Fail };

interface Mod {
  user(): Promise<{ uid: string } | null>;
  signIn(): Promise<{ uid: string } | null>;
  signOut(): Promise<void>;
  myEntry(): Promise<Entry | null>;
  publish(s: Score): Promise<boolean>;
  deleteMe(): Promise<void>;
  top(kind: "week" | "all"): Promise<(Entry & { id: string })[]>;
  lastSignInError(): Promise<string | null>;
  loadProgress(): Promise<{ data: string; xp: number } | null>;
  saveProgress(data: string, xp: number): Promise<boolean>;
  deleteProgress(): Promise<void>;
}

const MODULE_URL = "/carnet/online.js";
let mod: Promise<Mod> | null = null;
const load = () => (mod ??= (import(/* @vite-ignore */ MODULE_URL) as Promise<Mod>).catch((e) => { mod = null; throw e; }));

export const signedBefore = () => { try { return localStorage.getItem(FLAG) === "1"; } catch { return false; } };

function why(e: unknown): Fail {
  const code = String((e as { code?: string })?.code ?? "");
  const msg = String((e as Error)?.message ?? e);
  if (msg === "timeout") return "timeout";
  if (code.includes("permission-denied")) return "denied";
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
  if (!signedBefore()) return;
  void publishNow(state);
  pushProgress();
}

/** Error left by a sign-in that went through a redirect (phones), or null. */
export const lastSignInError = () => call((m) => m.lastSignInError());

// ── Progress sync: the save follows the Google account across devices ──────────
export type SyncStatus = { st: "idle" } | { st: "busy" } | { st: "ok"; at: number } | { st: "fail"; why: Fail };
let sync: SyncStatus = { st: "idle" };
const subs = new Set<() => void>();
const setSync = (x: SyncStatus) => { sync = x; subs.forEach((f) => f()); };
export const useSync = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => sync, () => sync);

export const readLocal = (): State => { try { return parseSave(localStorage.getItem(STORAGE_KEY)); } catch { return parseSave(null); } };

/** Pulls the account copy, merges it with this device, saves both. Never throws. */
export async function syncNow(update: (f: (s: State) => State) => void): Promise<SyncStatus> {
  setSync({ st: "busy" });
  const u = await currentUser();
  if (!u.ok) { setSync({ st: "fail", why: u.reason }); return sync; }
  if (!u.value) { setSync({ st: "idle" }); return sync; }
  const r = await call((m) => m.loadProgress());
  if (!r.ok) { setSync({ st: "fail", why: r.reason }); return sync; }
  const merged = r.value?.data ? mergeStates(readLocal(), parseSave(r.value.data)) : readLocal();
  update(() => merged);
  const w = await call((m) => m.saveProgress(serialize(merged), merged.g?.xp ?? 0));
  setSync(w.ok ? { st: "ok", at: Date.now() } : { st: "fail", why: w.reason });
  return sync;
}

let pushTimer: ReturnType<typeof setTimeout> | null = null;
/** Saves this device's progress to the account a moment after a lesson, mock or game. */
function pushProgress(): void {
  if (pushTimer) clearTimeout(pushTimer);
  pushTimer = setTimeout(async () => {
    const st = readLocal();
    const r = await call((m) => m.saveProgress(serialize(st), st.g?.xp ?? 0));
    setSync(r.ok ? { st: "ok", at: Date.now() } : { st: "fail", why: r.reason });
  }, 1500);
}

/** Removes the account copy (used by "Borrar mi progreso", so it does not come back on the next sync). */
export const deleteCloudProgress = () => call((m) => m.deleteProgress());
