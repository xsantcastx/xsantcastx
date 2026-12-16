// Hoy: the winding path of lessons toward the exam, plus league and readiness.
import { useEffect, useMemo } from "react";
import { useApp } from "../app/store";
import { Aleta, Flame, Gem, Icon, Shield, TIERS } from "../art/Art";
import { applyFreeze, freezeApplies, gemsOf } from "../engine/gems";
import { readiness } from "../engine/readiness";
import type { MockResult } from "../engine/types";
import { buildPath, type Step } from "../engine/path";
import { dayStreak, weekXp } from "../engine/game";
import { streakState } from "../engine/streak";
import { GoalRing } from "./streak/parts";
import { GROUP_SIZE, PROMOTE, standing } from "../engine/league";
import { useStrings } from "../i18n";
import "./Today.css";
import "./streak/streak.css";

const S = {
  es: {
    unit: "Unidad {u} · paso {n} de {t}", exam: "Examen", examIn: "Faltan {d} días para el examen", examToday: "El examen es hoy", examTomorrow: "El examen es mañana",
    goalBar: "Meta diaria: {a} / {b} XP", goalDone: "Meta diaria cumplida: {a} XP", risk: "Tu racha de {n} días está en juego. Haz una lección hoy.", streakLink: "Racha de {n} días, ver detalle",
    days: "días", gems: "{n} gemas", xp: "XP", path: "Tu camino al examen", start: "Empezar",
    stepDone: "Paso {n}, hecho: {name}", stepNow: "Paso {n}, hoy: {name}", stepLocked: "Paso {n}, bloqueado: {name}",
    checkDone: "Paso {n}, simulacro de control, hecho", checkNow: "Paso {n}, simulacro de control, toca ahora", checkLocked: "Paso {n}, simulacro de control, bloqueado",
    league: "Liga de la semana", endsIn: "Acaba en {d} días", endsToday: "Acaba hoy", place: "{tier} · puesto {p} de {g}",
    up: "En zona de ascenso", stay: "Zona segura", down: "En zona de descenso", seeLeague: "Ver la liga",
    promote: "Los {n} primeros suben el lunes.", gap: "El puesto de arriba está a {x} XP de ti.", finish: "Simulacro de control",
  },
  en: {
    unit: "Unit {u} · step {n} of {t}", exam: "Exam", examIn: "{d} days to your exam", examToday: "Your exam is today", examTomorrow: "Your exam is tomorrow",
    goalBar: "Daily goal: {a} / {b} XP", goalDone: "Daily goal met: {a} XP", risk: "Your {n} day streak is on the line. Do a lesson today.", streakLink: "{n} day streak, see details",
    days: "days", gems: "{n} gems", xp: "XP", path: "Your path to the exam", start: "Start",
    stepDone: "Step {n}, done: {name}", stepNow: "Step {n}, today: {name}", stepLocked: "Step {n}, locked: {name}",
    checkDone: "Step {n}, checkpoint mock exam, done", checkNow: "Step {n}, checkpoint mock exam, up next", checkLocked: "Step {n}, checkpoint mock exam, locked",
    league: "This week's league", endsIn: "Ends in {d} days", endsToday: "Ends today", place: "{tier} · place {p} of {g}",
    up: "In the promotion zone", stay: "Safe zone", down: "In the relegation zone", seeLeague: "See the league",
    promote: "The top {n} move up on Monday.", gap: "The place above is {x} XP ahead.", finish: "Checkpoint mock exam",
  },
};

/** Sideways offsets (px) of consecutive nodes: a gentle zigzag. */
const ZIGZAG = [0, -56, -84, -56, 0, 56, 84];
const fill = (t: string, v: Record<string, string | number>) => Object.entries(v).reduce((a, [k, x]) => a.replaceAll(`{${k}}`, String(x)), t);
const parseDay = (iso: string) => { const [y, m, d] = iso.split("-").map(Number); return new Date(y, m - 1, d); };
const daysBetween = (a: Date, b: Date) => Math.round((new Date(b.getFullYear(), b.getMonth(), b.getDate()).getTime() - new Date(a.getFullYear(), a.getMonth(), a.getDate()).getTime()) / 864e5);

export default function Today() {
  const { state, game, lang, bank, go, update } = useApp();
  const s = useStrings(S);
  const now = new Date();
  const steps = useMemo(() => buildPath(bank, state), [bank, state]);
  const cur = steps.find((x) => x.state === "current") ?? steps[steps.length - 1];
  const at = cur ? steps.indexOf(cur) : 0;
  const shown = steps.slice(Math.max(0, at - 2), at + 5);
  const st = standing(state, now);
  const tier = TIERS[Math.max(0, Math.min(TIERS.length - 1, st.tier))];
  const streak = dayStreak(game, now);
  const wk = weekXp(game, now);
  const fire = streak >= 7;
  const sk = streakState(state, now);
  // One missed day with a freeze in the bag: spend it so the streak carries on.
  useEffect(() => { if (freezeApplies(state, new Date())) update((x) => applyFreeze(x, new Date())); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const exam = state.exam ? parseDay(state.exam) : null;
  const left = exam ? daysBetween(now, exam) : null;
  const leagueDays = Math.max(0, daysBetween(now, st.endsAt));

  const topicName = (x: Step) => (x.kind === "lesson" ? bank.topics[x.topic] ?? x.topic : s.finish);
  const open = (x: Step) => {
    if (x.state === "locked") return;
    go(x.kind === "checkpoint" ? "mock" : "session/step/" + x.n);
  };
  const label = (x: Step) => {
    if (x.kind === "checkpoint") return fill(x.state === "done" ? s.checkDone : x.state === "current" ? s.checkNow : s.checkLocked, { n: x.n });
    return fill(x.state === "done" ? s.stepDone : x.state === "current" ? s.stepNow : s.stepLocked, { n: x.n, name: topicName(x) });
  };

  return (
    <>
      <div className="today-stats">
        <a href="#/streak" className={`today-stat today-stat--streak${fire ? " today-fire" : ""}`} aria-label={fill(s.streakLink, { n: streak })}>{fire ? <Flame /> : <Icon name="racha" />}<span aria-hidden>{streak}</span></a>
        <a href="#/shop" className="today-stat today-stat--gems" aria-label={fill(s.gems, { n: gemsOf(state) })}><Gem /><span aria-hidden>{gemsOf(state)}</span></a>
        <span className="today-stat today-stat--xp" aria-label={`${wk || game.xp} ${s.xp}`}><Icon name="xp" /><span aria-hidden>{wk || game.xp}</span></span>
        <a href="#/league" className="today-stat today-stat--league" aria-label={fill(s.place, { tier: tier[lang], p: st.pos, g: GROUP_SIZE })}><Shield tier={st.tier} /><span aria-hidden>{st.pos}.º</span></a>
      </div>

      <a href="#/streak" className="sk-today-goal" aria-label={fill(sk.goalMet ? s.goalDone : s.goalBar, { a: sk.todayXp, b: sk.goal })}>
        <GoalRing xp={sk.todayXp} goal={sk.goal} size={36} label="" />
        <b>{fill(sk.goalMet ? s.goalDone : s.goalBar, { a: sk.todayXp, b: sk.goal })}</b>
      </a>
      {sk.atRisk && <a href="#/streak" className="sk-risk" role="status">{fill(s.risk, { n: sk.days })}</a>}

      {cur && (
        <section className="today-banner" aria-label={fill(s.unit, { u: cur.unit, n: cur.n, t: steps.length })}>
          <div>
            <span className="today-banner__eyebrow">{fill(s.unit, { u: cur.unit, n: cur.n, t: steps.length })}</span>
            <h1>{topicName(cur)}</h1>
          </div>
          {exam && (
            <span className="small today-banner__exam">{s.exam}<br /><b>{exam.toLocaleDateString(lang, { day: "numeric", month: "short" })}</b></span>
          )}
        </section>
      )}
      {left !== null && left >= 0 && (
        <p className="small muted today-days">{left === 0 ? s.examToday : left === 1 ? s.examTomorrow : fill(s.examIn, { d: left })}</p>
      )}

      <div className="cols">
        <div className="today-path">
          <ol aria-label={s.path} className="today-steps">
            {shown.map((x) => (
              <li key={x.n} style={{ transform: `translateX(${ZIGZAG[(x.n - 1) % ZIGZAG.length]}px)` }}>
                {x.state === "current" && <span className="today-bubble" aria-hidden>{s.start}</span>}
                <span className={x.state === "current" ? "today-halo" : undefined}>
                  <button type="button" className={`node node--${x.kind} node--${x.state}`} aria-label={label(x)}
                    aria-current={x.state === "current" ? "step" : undefined} aria-disabled={x.state === "locked" ? true : undefined}
                    onClick={() => open(x)}>
                    <span className="node__face" />
                    <Icon size={34} name={x.kind === "checkpoint" ? "flag" : x.state === "done" ? "check" : x.state === "current" ? "wheel" : "lock"} />
                  </button>
                </span>
              </li>
            ))}
          </ol>
          <div className="today-aleta"><Aleta size={108} /></div>
        </div>

        <div className="today-side">
          <section className="card today-league">
            <div className="today-league__head">
              <span className="eyebrow">{s.league}</span>
              <span className="small muted">{leagueDays === 0 ? s.endsToday : fill(s.endsIn, { d: leagueDays })}</span>
            </div>
            <div className="today-league__body">
              <Shield tier={st.tier} size={44} />
              <div>
                <b>{fill(s.place, { tier: tier[lang], p: st.pos, g: GROUP_SIZE })}</b>
                <span className={`small today-zone today-zone--${st.zone}`}>{s[st.zone]}</span>
              </div>
            </div>
            <p className="small muted">{fill(s.promote, { n: PROMOTE })}{st.gapUp > 0 ? " " + fill(s.gap, { x: st.gapUp }) : ""}</p>
            <a href="#/league" className="btn btn-s today-league__link">{s.seeLeague}</a>
          </section>
          <ReadyCard sims={state.sims} />
        </div>
      </div>
    </>
  );
}

const RS = {
  es: { q: "¿Listo para el examen?", yes: "¡Listo!", no: "Aún no", goal: "Meta: 5 simulacros aprobados seguidos.", of: "aprobados", mock: "Simulacro con {e} fallos", none: "Simulacro sin hacer" },
  en: { q: "Ready for the exam?", yes: "Ready!", no: "Not yet", goal: "Goal: 5 mock exams passed in a row.", of: "passed", mock: "Mock exam with {e} mistakes", none: "Mock exam not done" },
};
function ReadyCard({ sims }: { sims: MockResult[] }) {
  const s = useStrings(RS);
  const r = readiness(sims);
  const n = Math.min(r.streak, 5), c = 2 * Math.PI * 44;
  const last = [...r.last, ...Array(5 - r.last.length).fill(null)] as (MockResult | null)[];
  return (
    <section className="card ready">
      <svg width="104" height="104" viewBox="0 0 104 104" role="img" aria-label={`${n}/5 ${s.of}`}>
        <circle cx="52" cy="52" r="44" fill="none" stroke="#E9E8E2" strokeWidth="10" />
        <circle cx="52" cy="52" r="44" fill="none" stroke={r.ready ? "#17773A" : "#0A5AB4"} strokeWidth="10" strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={c * (1 - r.progress)} transform="rotate(-90 52 52)" />
        <text x="52" y="56" textAnchor="middle" fontSize="22" fontWeight="700" fill="#14171C">{n}/5</text>
        <text x="52" y="74" textAnchor="middle" fontSize="11" fill="#5B616B">{s.of}</text>
      </svg>
      <div className="ready__txt">
        <span className="eyebrow">{s.q}</span>
        <b className="ready__big">{r.ready ? s.yes : s.no}</b>
        <p className="small muted">{s.goal}</p>
        <ol className="ready__dots">
          {last.map((m, i) => (
            <li key={i} aria-label={m ? s.mock.replace("{e}", String(m.e)) : s.none}
              className={m ? (m.e <= 3 ? "ok" : "bad") : "empty"}>{m ? m.e : ""}</li>
          ))}
        </ol>
      </div>
    </section>
  );
}
