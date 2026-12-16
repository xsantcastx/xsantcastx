// Racha: the daily streak, week and month calendar, daily XP goal, protector and reminder.
import { useState } from "react";
import { useApp } from "../app/store";
import { Aleta, Flame, Gem } from "../art/Art";
import { FREEZE_MAX, FREEZE_PRICE, buyFreeze, gemsOf } from "../engine/gems";
import { play } from "../app/sfx";
import { GOALS, monthGrid, reminderIcs, setGoal, streakState, weekRow, type Goal } from "../engine/streak";
import { useStrings } from "../i18n";
import { GoalRing, Snow, WeekRow } from "./streak/parts";
import "./streak/streak.css";

const S = {
  es: {
    title: "Tu racha", back: "Volver a Hoy", day1: "día de racha", dayN: "días de racha",
    alive: "Ya has practicado hoy. Tu racha está a salvo.", risk: "Practica hoy para no perderla.", none: "Haz una lección hoy y empieza tu racha.",
    week: "Esta semana", cal: "Calendario", prev: "Mes anterior", next: "Mes siguiente", lDone: "Practicado", lFrozen: "Protegido", lToday: "Hoy",
    best: "Mejor racha", bestV: "{n} días",
    goal: "Meta diaria", goalOf: "{a} de {b} XP hoy", goalMet: "Meta cumplida hoy", goalPick: "Elige tu meta",
    g10: "Relajado", g20: "Normal", g30: "Serio", g50: "Intenso",
    fz: "Protector de racha", fzText: "Si te saltas un día, el protector salva tu racha. Máximo {m}.", fzHave: "Tienes {n}", fzFull: "Ya tienes el máximo", buy: "Comprar", shop: "Ir a la tienda",
    ms: "Próximo hito", msLeft: "Faltan {n} días", msDay: "{n} días", msGems: "+{n} gemas", msAll: "Has superado todos los hitos. Leyenda.",
    rem: "Recordatorio diario", remText: "Tu navegador no puede avisarte solo. Añade un evento diario a tu calendario (iPhone, Android u ordenador).", remTime: "Hora", remBtn: "Añadir recordatorio al calendario",
    remTitle: "Teórico DGT: mantén tu racha",
  },
  en: {
    title: "Your streak", back: "Back to Today", day1: "day streak", dayN: "day streak",
    alive: "You practised today. Your streak is safe.", risk: "Practise today so you don't lose it.", none: "Do a lesson today and start your streak.",
    week: "This week", cal: "Calendar", prev: "Previous month", next: "Next month", lDone: "Practised", lFrozen: "Protected", lToday: "Today",
    best: "Best streak", bestV: "{n} days",
    goal: "Daily goal", goalOf: "{a} of {b} XP today", goalMet: "Goal met today", goalPick: "Pick your goal",
    g10: "Relaxed", g20: "Normal", g30: "Serious", g50: "Intense",
    fz: "Streak protector", fzText: "If you miss a day, the protector saves your streak. Maximum {m}.", fzHave: "You have {n}", fzFull: "You already have the maximum", buy: "Buy", shop: "Go to the shop",
    ms: "Next milestone", msLeft: "{n} days to go", msDay: "{n} days", msGems: "+{n} gems", msAll: "You passed every milestone. Legend.",
    rem: "Daily reminder", remText: "Your browser can't notify you on its own. Add a daily event to your calendar (iPhone, Android or computer).", remTime: "Time", remBtn: "Add reminder to calendar",
    remTitle: "Teórico DGT: keep your streak",
  },
};
const fill = (t: string, v: Record<string, string | number>) => t.replace(/\{(\w+)\}/g, (_, k) => String(v[k]));

export default function Streak() {
  const { state, lang, update } = useApp();
  const s = useStrings(S);
  const now = new Date();
  const st = streakState(state, now);
  const [off, setOff] = useState(0);
  const [time, setTime] = useState("20:00");
  const month = monthGrid(state, now, off);
  const gems = gemsOf(state);
  const full = st.freezes >= FREEZE_MAX;
  const names = { 10: s.g10, 20: s.g20, 30: s.g30, 50: s.g50 } as Record<Goal, string>;
  const goalLabel = fill(s.goalOf, { a: st.todayXp, b: st.goal });
  const monthName = new Date(month.year, month.month, 1).toLocaleDateString(lang, { month: "long", year: "numeric" });
  const wd = Array.from({ length: 7 }, (_, i) => new Date(2024, 0, 1 + i).toLocaleDateString(lang, { weekday: "narrow" }).toUpperCase());

  const download = () => {
    const url = URL.createObjectURL(new Blob([reminderIcs(time, s.remTitle, new Date())], { type: "text/calendar;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url; a.download = "teorico-dgt-racha.ics"; a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="sk">
      <header><a href="#/today" className="link small">{s.back}</a><h1 className="h1">{s.title}</h1></header>
      <section className={`sk-hero${st.alive ? "" : " sk-hero--risk"}`} aria-label={`${st.days} ${s.dayN}`}>
        <div>
          <div className="sk-big">
            <span className="sk-flame"><Flame size={64} /></span>
            <span className="sk-num" aria-hidden>{st.days}</span>
          </div>
          <b>{st.days === 1 ? s.day1 : s.dayN}</b>
          <p className="small">{st.alive ? s.alive : st.atRisk ? s.risk : s.none}</p>
        </div>
        <Aleta size={96} mood={st.alive ? "cheer" : "sad"} />
      </section>

      <div className="sk-grid">
        <section className="card sk-sec" aria-labelledby="sk-week">
          <h2 id="sk-week">{s.week}</h2>
          <WeekRow days={weekRow(state, now)} lang={lang} />
        </section>

        <section className="card sk-sec" aria-labelledby="sk-goal">
          <h2 id="sk-goal">{s.goal}</h2>
          <div className="sk-goal">
            <GoalRing xp={st.todayXp} goal={st.goal} size={72} label={goalLabel} />
            <div><b>{goalLabel}</b><span className="small muted">{st.goalMet ? s.goalMet : s.goalPick}</span></div>
          </div>
          <div className="sk-picks" role="group" aria-label={s.goalPick}>
            {GOALS.map((g) => (
              <button key={g} type="button" className="sk-pick" aria-pressed={st.goal === g} onClick={() => update((x) => setGoal(x, g))}>
                <b>{names[g]}</b><span>{g} XP</span>
              </button>
            ))}
          </div>
        </section>

        <section className="card sk-sec sk-ms" aria-labelledby="sk-ms">
          <h2 id="sk-ms">{s.ms}</h2>
          {st.nextMilestone ? (
            <>
              <div className="sk-ms-top">
                <b>{fill(s.msDay, { n: st.nextMilestone.at })}</b>
                <span className="small" style={{ display: "inline-flex", alignItems: "center", gap: 4 }}><Gem size={20} />{fill(s.msGems, { n: st.nextMilestone.gems })}</span>
              </div>
              <div className="sk-bar" role="progressbar" aria-label={s.ms} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(st.nextMilestone.pct * 100)}>
                <div style={{ width: `${Math.round(st.nextMilestone.pct * 100)}%` }} />
              </div>
              <span className="small muted">{fill(s.msLeft, { n: st.nextMilestone.left })}</span>
            </>
          ) : <p className="muted">{s.msAll}</p>}
          <div className="sk-ms-top"><span className="muted">{s.best}</span><b>{fill(s.bestV, { n: st.best })}</b></div>
        </section>

        <section className="card sk-sec sk-fz" aria-labelledby="sk-fz">
          <span className="sk-fz-icon" aria-hidden><Snow size={26} /></span>
          <div className="sk-fz-body">
            <b id="sk-fz">{s.fz}</b>
            <p className="small muted">{fill(s.fzText, { m: FREEZE_MAX })} {fill(s.fzHave, { n: st.freezes })}</p>
          </div>
          <div className="sk-fz-btns">
            <button type="button" className="btn btn-p" disabled={full || gems < FREEZE_PRICE} onClick={() => { update(buyFreeze); play("gem"); }}>
              {full ? s.fzFull : <>{s.buy}<Gem size={20} />{FREEZE_PRICE}</>}
            </button>
            <a href="#/shop" className="btn btn-s">{s.shop}</a>
          </div>
        </section>

        <section className="card sk-sec sk-wide" aria-labelledby="sk-cal">
          <div className="sk-cal-h">
            <button type="button" className="sk-nav" aria-label={s.prev} disabled={off <= -24} onClick={() => setOff(off - 1)}>&lt;</button>
            <h2 id="sk-cal"><b>{monthName}</b></h2>
            <button type="button" className="sk-nav" aria-label={s.next} disabled={off >= 0} onClick={() => setOff(off + 1)}>&gt;</button>
          </div>
          <div className="sk-month">
            {wd.map((d, i) => <span key={i} className="small muted sk-wd" aria-hidden>{d}</span>)}
            {month.cells.map((c, i) => c
              ? <span key={i} className={`sk-dot sk-dot--${c.state}${c.today ? " sk-dot--today" : ""}`} role="img"
                  aria-label={new Date(month.year, month.month, c.day).toLocaleDateString(lang, { weekday: "long", day: "numeric" })}>
                  {c.state === "frozen" ? <Snow size={16} /> : c.day}
                </span>
              : <span key={i} />)}
          </div>
          <div className="sk-legend small muted" aria-hidden>
            <span><i style={{ background: "#F26B1D" }} />{s.lDone}</span>
            <span><i style={{ background: "#5BB8E8" }} />{s.lFrozen}</span>
            <span><i style={{ boxShadow: "0 0 0 2px #0A5AB4", background: "var(--b-card, #FFF)" }} />{s.lToday}</span>
          </div>
        </section>

        <section className="card sk-sec sk-rem sk-wide" aria-labelledby="sk-rem">
          <h2 id="sk-rem">{s.rem}</h2>
          <p className="small muted">{s.remText}</p>
          <div className="sk-rem-row">
            <label className="small" htmlFor="sk-time">{s.remTime}</label>
            <input id="sk-time" type="time" value={time} onChange={(e) => setTime(e.target.value || "20:00")} />
            <button type="button" className="btn btn-s" onClick={download}>{s.remBtn}</button>
          </div>
        </section>
      </div>
    </div>
  );
}
