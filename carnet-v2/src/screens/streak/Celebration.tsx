// Full-screen step after a lesson or mock: the streak grew today, a milestone was hit, or the daily goal was met.
import { useEffect } from "react";
import { useApp } from "../../app/store";
import { play } from "../../app/sfx";
import { Aleta, Flame, Gem } from "../../art/Art";
import { streakState, weekRow } from "../../engine/streak";
import { useStrings } from "../../i18n";
import { WeekRow } from "./parts";
import "./streak.css";

export interface Celeb { extended: boolean; goal: number | null; milestone: { days: number; gems: number } | null }

const S = {
  es: {
    title: "¡Racha de {n} días!", title1: "¡Primer día de racha!", goalTitle: "¡Meta diaria cumplida!", goal: "Meta diaria cumplida: {n} XP", ms: "{n} días seguidos", gems: "+{n} gemas",
    sub: "Vuelve mañana para seguir sumando.", cont: "Continuar", tap: "Toca para seguir",
  },
  en: {
    title: "{n} day streak!", title1: "Day one of your streak!", goalTitle: "Daily goal met!", goal: "Daily goal met: {n} XP", ms: "{n} days in a row", gems: "+{n} gems",
    sub: "Come back tomorrow to keep it growing.", cont: "Continue", tap: "Tap to go on",
  },
};
const fill = (t: string, v: Record<string, string | number>) => t.replace(/\{(\w+)\}/g, (_, k) => String(v[k]));

/** Decides what to celebrate: first practice of the day, a milestone paid just now, the goal crossed. */
export function celebrate(o: { extended: boolean; milestone: { days: number; gems: number } | null; goalBefore: boolean; goalNow: boolean; goal: number }): Celeb | null {
  const goal = !o.goalBefore && o.goalNow ? o.goal : null;
  return o.extended || o.milestone || goal ? { extended: o.extended, goal, milestone: o.milestone } : null;
}

export function StreakCelebration({ c, onContinue }: { c: Celeb; onContinue: () => void }) {
  const { state, lang } = useApp();
  const s = useStrings(S);
  const st = streakState(state, new Date());
  useEffect(() => { play("streak"); }, []);
  const title = c.extended || c.milestone ? (st.days <= 1 ? s.title1 : fill(s.title, { n: st.days })) : s.goalTitle;
  return (
    <div className="sk-cel" onClick={onContinue}>
      <div className="sk-in"><Aleta size={130} mood="cheer" /></div>
      <div className="sk-in" style={{ display: "flex", alignItems: "center", gap: 8 }}><Flame size={48} /><h1>{title}</h1></div>
      {c.extended && <div className="sk-cel-box sk-in"><WeekRow days={weekRow(state, new Date())} lang={lang} pop /></div>}
      {c.milestone && (
        <div className="sk-cel-ms sk-in" role="status"><Gem size={28} />{fill(s.ms, { n: c.milestone.days })} · {fill(s.gems, { n: c.milestone.gems })}</div>
      )}
      {c.goal && <div className="sk-cel-goal sk-in" role="status">{fill(s.goal, { n: c.goal })}</div>}
      <p className="small muted">{c.extended ? s.sub : s.tap}</p>
      <div className="qz-done-go"><button type="button" className="btn btn-p" onClick={(e) => { e.stopPropagation(); onContinue(); }}>{s.cont}</button></div>
    </div>
  );
}
