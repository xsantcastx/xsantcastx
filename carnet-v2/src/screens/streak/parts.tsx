// Small pieces shared by the streak screen, the celebration and Today.
import { Icon } from "../../art/Art";
import type { DayCell } from "../../engine/streak";

export const Snow = ({ size = 18 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden className="art"><path d="M16 3v26M5 9.5l22 13M27 9.5 5 22.5" stroke="#FFFFFF" strokeWidth="3.4" strokeLinecap="round" /></svg>
);

const STATE = { es: { done: "hecho", missed: "sin practicar", frozen: "protegido", today: "hoy, pendiente", future: "" }, en: { done: "done", missed: "missed", frozen: "protected", today: "today, not yet", future: "" } };

/** The little circle of one day: orange when practised, ice when a protector covered it, ringed today. */
export function DayDot({ c, lang, size = 36, pop }: { c: DayCell; lang: "es" | "en"; size?: number; pop?: boolean }) {
  const d = new Date(+c.key.split("-")[0], +c.key.split("-")[1] - 1, c.day);
  const label = `${d.toLocaleDateString(lang, { weekday: "long", day: "numeric" })}${STATE[lang][c.state] ? ", " + STATE[lang][c.state] : ""}`;
  return (
    <span className={`sk-dot sk-dot--${c.state}${c.today ? " sk-dot--today" : ""}${pop && c.state === "done" && c.today ? " sk-pop" : ""}`}
      style={{ width: size, height: size }} role="img" aria-label={label}>
      {c.state === "done" ? <Icon name="check" size={Math.round(size * 0.7)} /> : c.state === "frozen" ? <Snow size={Math.round(size * 0.55)} /> : null}
    </span>
  );
}

/** Monday to Sunday. `pop` plays the fill of today's circle (celebration). */
export function WeekRow({ days, lang, pop }: { days: DayCell[]; lang: "es" | "en"; pop?: boolean }) {
  return (
    <ol className="sk-week">
      {days.map((c) => {
        const d = new Date(+c.key.split("-")[0], +c.key.split("-")[1] - 1, c.day);
        return (
          <li key={c.key}>
            <span className="small muted sk-wd" aria-hidden>{d.toLocaleDateString(lang, { weekday: "narrow" }).toUpperCase()}</span>
            <DayDot c={c} lang={lang} pop={pop} />
          </li>
        );
      })}
    </ol>
  );
}

/** Progress ring for the daily XP goal. */
export function GoalRing({ xp, goal, size = 64, label }: { xp: number; goal: number; size?: number; label: string }) {
  const r = 26, c = 2 * Math.PI * r, k = Math.min(1, xp / goal);
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" role={label ? "img" : undefined} aria-label={label || undefined} aria-hidden={label ? undefined : true} className="art">
      <circle cx="32" cy="32" r={r} fill="none" style={{ stroke: "var(--b-fill, #E9E8E2)" }} strokeWidth="8" />
      <circle cx="32" cy="32" r={r} fill="none" stroke={k >= 1 ? "#17773A" : "#F26B1D"} strokeWidth="8" strokeLinecap="round"
        strokeDasharray={c} strokeDashoffset={c * (1 - k)} transform="rotate(-90 32 32)" className="sk-ring" />
      {k >= 1 && <path d="M21 33l8 8 14-16" fill="none" stroke="#17773A" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />}
    </svg>
  );
}
