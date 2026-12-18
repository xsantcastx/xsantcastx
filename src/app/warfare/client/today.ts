/**
 * today.ts — "kills today" for a guest, kept on this device and reset at midnight UTC.
 *
 * Once sign-in and the game server land (M2), the server writes these to Firestore and this
 * becomes a cache; the shape stays the same.
 */
export interface TodayKills {
  day: string;
  players: number;
  zombies: number;
}

const KEY = 'xw.today';
/** In-memory copy, so the count still works when storage is blocked. */
let cache: TodayKills | null = null;

function utcDay(): string {
  return new Date().toISOString().slice(0, 10);
}

export function readToday(): TodayKills {
  const day = utcDay();
  if (cache && cache.day === day) return cache;
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || 'null') as TodayKills | null;
    if (saved && saved.day === day && Number.isFinite(saved.players) && Number.isFinite(saved.zombies)) return (cache = saved);
  } catch { /* fall through to a fresh day */ }
  return (cache = { day, players: 0, zombies: 0 });
}

export function addTodayKill(kind: 'players' | 'zombies'): TodayKills {
  const today = { ...readToday() };
  today[kind]++;
  cache = today;
  try { localStorage.setItem(KEY, JSON.stringify(today)); } catch { /* private mode: count for this session only */ }
  return today;
}
