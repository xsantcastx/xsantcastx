// The daily streak, Duolingo style: best streak, daily XP goal, week row, month calendar. Pure.
import { dayKey, dayStreak } from "./game";
import { MILESTONES, freezesOf } from "./gems";
import type { State } from "./types";

export const GOALS = [10, 20, 30, 50] as const;
export type Goal = (typeof GOALS)[number];
export const DEFAULT_GOAL: Goal = 20;
export const MILESTONE_DAYS = MILESTONES.map(([d]) => d);

const DAY = 864e5;
const parseKey = (k: string) => { const [y, m, d] = k.split("-").map(Number); return new Date(y, m - 1, d); };
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const gap = (a: string, b: string) => Math.round((parseKey(b).getTime() - parseKey(a).getTime()) / DAY);

export const goalOf = (s: State): Goal => s.goal ?? DEFAULT_GOAL;
export const todayXp = (s: State, now: Date) => s.xd?.[dayKey(now)] ?? 0;

/** Adds XP earned now to today's total (the daily goal counts it). */
export function recordXp(s: State, now: Date, n: number): State {
  if (n <= 0) return s;
  const k = dayKey(now);
  return { ...s, xd: { ...s.xd, [k]: (s.xd?.[k] ?? 0) + n } };
}

export const setGoal = (s: State, goal: Goal): State => ({ ...s, goal });

export interface StreakState {
  days: number; alive: boolean; atRisk: boolean; best: number;
  goal: Goal; todayXp: number; goalMet: boolean; freezes: number;
  /** Next milestone: day target, gem reward, days left and progress 0..1 from the previous one. */
  nextMilestone: { at: number; gems: number; left: number; pct: number } | null;
}

export function streakState(s: State, now: Date): StreakState {
  const g = s.g;
  const days = g ? dayStreak(g, now) : 0;
  const alive = !!g && g.day === dayKey(now);
  const goal = goalOf(s), xp = todayXp(s, now);
  const nm = MILESTONES.find(([d]) => d > days);
  const prev = [...MILESTONES].reverse().find(([d]) => d <= days)?.[0] ?? 0;
  return {
    days, alive, atRisk: !alive && days > 0, best: Math.max(g?.bd ?? 0, g?.days ?? 0),
    goal, todayXp: xp, goalMet: xp >= goal, freezes: freezesOf(s),
    nextMilestone: nm ? { at: nm[0], gems: nm[1], left: nm[0] - days, pct: (days - prev) / (nm[0] - prev) } : null,
  };
}

export type DayState = "done" | "missed" | "frozen" | "today" | "future";
export interface DayCell { key: string; day: number; state: DayState; today: boolean }

/** State of one calendar day. "today" = today, not practised yet. */
function dayState(s: State, key: string, now: Date): DayState {
  const today = dayKey(now), g = s.g;
  if (gap(today, key) > 0) return "future";
  if ((s.act?.[key] ?? 0) > 0 || (s.xd?.[key] ?? 0) > 0) return "done";
  if (s.fz?.includes(key)) return "frozen";
  // Older saves have no per-day log: fall back to the streak run itself.
  if (g?.day && g.days > 0) {
    const back = gap(key, g.day);
    if (back >= 0 && back < g.days && dayStreak(g, now) > 0) return "done";
  }
  return key === today ? "today" : "missed";
}

const cell = (s: State, d: Date, now: Date): DayCell => {
  const key = dayKey(d);
  return { key, day: d.getDate(), state: dayState(s, key, now), today: key === dayKey(now) };
};

/** Monday to Sunday of the week containing `now`. */
export function weekRow(s: State, now: Date): DayCell[] {
  const mon = addDays(now, -((now.getDay() + 6) % 7));
  return Array.from({ length: 7 }, (_, i) => cell(s, addDays(mon, i), now));
}

/** A month calendar, Monday first; `offset` months from the current one. Leading nulls pad the first week. */
export function monthGrid(s: State, now: Date, offset = 0) {
  const first = new Date(now.getFullYear(), now.getMonth() + offset, 1);
  const n = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  const cells: (DayCell | null)[] = Array((first.getDay() + 6) % 7).fill(null);
  for (let i = 1; i <= n; i++) cells.push(cell(s, new Date(first.getFullYear(), first.getMonth(), i), now));
  while (cells.length % 7) cells.push(null);
  return { year: first.getFullYear(), month: first.getMonth(), cells };
}

const pad = (n: number) => String(n).padStart(2, "0");
const ics = (t: string) => t.replace(/[\;,]/g, (c) => "\\" + c).replace(/\n/g, "\\n");

/** A daily recurring calendar event (iCalendar), Europe/Madrid. time = "HH:MM". */
export function reminderIcs(time: string, title: string, now: Date): string {
  const [h, m] = (/^\d{1,2}:\d{2}$/.test(time) ? time : "20:00").split(":").map(Number);
  const stamp = `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}T${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}00Z`;
  const start = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}T${pad(h)}${pad(m)}00`;
  const url = "https://xsantcastx.com/carnet";
  return [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Teorico DGT//Racha//ES", "CALSCALE:GREGORIAN",
    // Fixed Madrid rules so phones that don't know the zone still place the event correctly.
    "BEGIN:VTIMEZONE", "TZID:Europe/Madrid",
    "BEGIN:DAYLIGHT", "TZOFFSETFROM:+0100", "TZOFFSETTO:+0200", "TZNAME:CEST", "DTSTART:19700329T020000", "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU", "END:DAYLIGHT",
    "BEGIN:STANDARD", "TZOFFSETFROM:+0200", "TZOFFSETTO:+0100", "TZNAME:CET", "DTSTART:19701025T030000", "RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU", "END:STANDARD",
    "END:VTIMEZONE",
    "BEGIN:VEVENT", `UID:racha-${start}@xsantcastx.com`, `DTSTAMP:${stamp}`,
    `DTSTART;TZID=Europe/Madrid:${start}`, "DURATION:PT15M", "RRULE:FREQ=DAILY",
    `SUMMARY:${ics(title)}`, `DESCRIPTION:${ics(url)}`, `URL:${url}`,
    "BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${ics(title)}`, "TRIGGER:PT0M", "END:VALARM",
    "END:VEVENT", "END:VCALENDAR",
  ].join("\r\n") + "\r\n";
}
