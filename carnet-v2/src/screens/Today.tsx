// Hoy: the winding path of lessons toward the exam, plus league and readiness.
import { useEffect, useMemo, useState } from "react";
import { useApp } from "../app/store";
import { Aleta, Flame, Gem, Icon, Shield, TIERS } from "../art/Art";
import { applyFreeze, freezeApplies, gemsOf } from "../engine/gems";
import { readiness } from "../engine/readiness";
import type { MockResult } from "../engine/types";
import { buildPath, type Step } from "../engine/path";
import { dayStreak, weekXp } from "../engine/game";
import { streakState } from "../engine/streak";
import { GoalRing } from "./streak/parts";
import { nextTier, pendingResult, tierFor, weekEnd } from "../engine/league";
import { useStrings } from "../i18n";
import { Icon as LineIcon } from "../components/Icon";
import "./Today.css";
import "./streak/streak.css";

const S = {
  es: {
    unit: "Unidad {u} · paso {n} de {t}", exam: "Examen", examIn: "Faltan {d} días para el examen", examToday: "El examen es hoy", examTomorrow: "El examen es mañana",
    goalBar: "Meta diaria: {a} / {b} XP", goalDone: "Meta diaria cumplida: {a} XP", risk: "Tu racha de {n} días está en juego. Haz una lección hoy.", streakLink: "Racha de {n} días, ver detalle",
    days: "días", gems: "{n} gemas", xp: "XP", path: "Tu camino al examen", start: "Empezar",
    stepDone: "Paso {n}, hecho: {name}", stepNow: "Paso {n}, hoy: {name}", stepLocked: "Paso {n}, bloqueado: {name}",
    checkDone: "Paso {n}, simulacro de control, hecho", checkNow: "Paso {n}, simulacro de control, toca ahora", checkLocked: "Paso {n}, simulacro de control, bloqueado",
    league: "Tu liga", endsIn: "La semana acaba en {d} días", endsToday: "La semana acaba hoy", tierLink: "Liga {tier}, ver la clasificación",
    toNext: "{n} XP para {t}", topTier: "Estás en la liga más alta.", seeLeague: "Ver la liga", finish: "Simulacro de control",
    unitOf: "Unidad {u} de {t}", prevUnit: "Unidad anterior", nextUnit: "Unidad siguiente", backToday: "Volver a hoy",
    uDone: "Unidad terminada. Toca un paso para repasarlo.", uNow: "Estás en esta unidad.", uLater: "Próximamente. Se abre cuando termines los pasos anteriores.",
    summary: "Resumen de la unidad", peek: "Paso {n}: {name}, {q} preguntas. Se abre cuando termines el paso {p}.", peekCheck: "Paso {n}: simulacro de control de 30 preguntas. Se abre cuando termines el paso {p}.",
  },
  en: {
    unit: "Unit {u} · step {n} of {t}", exam: "Exam", examIn: "{d} days to your exam", examToday: "Your exam is today", examTomorrow: "Your exam is tomorrow",
    goalBar: "Daily goal: {a} / {b} XP", goalDone: "Daily goal met: {a} XP", risk: "Your {n} day streak is on the line. Do a lesson today.", streakLink: "{n} day streak, see details",
    days: "days", gems: "{n} gems", xp: "XP", path: "Your path to the exam", start: "Start",
    stepDone: "Step {n}, done: {name}", stepNow: "Step {n}, today: {name}", stepLocked: "Step {n}, locked: {name}",
    checkDone: "Step {n}, checkpoint mock exam, done", checkNow: "Step {n}, checkpoint mock exam, up next", checkLocked: "Step {n}, checkpoint mock exam, locked",
    league: "Your league", endsIn: "The week ends in {d} days", endsToday: "The week ends today", tierLink: "{tier} league, see the ranking",
    toNext: "{n} XP to {t}", topTier: "You are in the highest league.", seeLeague: "See the league", finish: "Checkpoint mock exam",
    unitOf: "Unit {u} of {t}", prevUnit: "Previous unit", nextUnit: "Next unit", backToday: "Back to today",
    uDone: "Unit finished. Tap a step to review it.", uNow: "You are in this unit.", uLater: "Coming up. It opens when you finish the steps before it.",
    summary: "Unit summary", peek: "Step {n}: {name}, {q} questions. Opens when you finish step {p}.", peekCheck: "Step {n}: 30-question checkpoint mock exam. Opens when you finish step {p}.",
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
  const units = steps.length ? steps[steps.length - 1].unit : 0;
  const [view, setView] = useState<number | null>(null);
  const [peek, setPeek] = useState<string | null>(null);
  const viewUnit = view ?? cur?.unit ?? 1;
  const shown = steps.filter((x) => x.unit === viewUnit);
  const head = shown.find((x) => x.kind === "lesson") ?? cur;
  const unitState = shown.every((x) => x.state === "done") ? "done" : shown.some((x) => x.state === "current") ? "now" : "later";
  const goUnit = (u: number) => { setPeek(null); setView(u === cur?.unit ? null : u); };
  const tierIdx = tierFor(game.xp);
  const tier = TIERS[tierIdx];
  const nx = nextTier(game.xp);
  // A promotion is celebrated once, the next time the learner lands here.
  useEffect(() => { if (pendingResult(state)) go("league-result"); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const streak = dayStreak(game, now);
  const wk = weekXp(game, now);
  const fire = streak >= 7;
  const sk = streakState(state, now);
  // One missed day with a freeze in the bag: spend it so the streak carries on.
  useEffect(() => { if (freezeApplies(state, new Date())) update((x) => applyFreeze(x, new Date())); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const exam = state.exam ? parseDay(state.exam) : null;
  const left = exam ? daysBetween(now, exam) : null;
  const leagueDays = Math.max(0, daysBetween(now, weekEnd(now)));

  const topicName = (x: Step) => (x.kind === "lesson" ? bank.topics[x.topic] ?? x.topic : s.finish);
  const open = (x: Step) => {
    if (x.state === "locked") {
      const p = cur ? cur.n : x.n - 1;
      setPeek(x.kind === "checkpoint" ? fill(s.peekCheck, { n: x.n, p }) : fill(s.peek, { n: x.n, name: topicName(x), q: x.ids.length, p }));
      return;
    }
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
        <a href="#/league" className="today-stat today-stat--league" aria-label={fill(s.tierLink, { tier: tier[lang] })}><Shield tier={tierIdx} /><span aria-hidden>{tier[lang]}</span></a>
      </div>

      <a href="#/streak" className="sk-today-goal" aria-label={fill(sk.goalMet ? s.goalDone : s.goalBar, { a: sk.todayXp, b: sk.goal })}>
        <GoalRing xp={sk.todayXp} goal={sk.goal} size={36} label="" />
        <b>{fill(sk.goalMet ? s.goalDone : s.goalBar, { a: sk.todayXp, b: sk.goal })}</b>
      </a>
      {sk.atRisk && <a href="#/streak" className="sk-risk" role="status">{fill(s.risk, { n: sk.days })}</a>}

      {cur && head && (
        <section className={`today-banner today-banner--${unitState}`} aria-label={view === null ? fill(s.unit, { u: cur.unit, n: cur.n, t: steps.length }) : fill(s.unitOf, { u: viewUnit, t: units })}>
          <button type="button" className="today-unitnav" aria-label={s.prevUnit} disabled={viewUnit <= 1} onClick={() => goUnit(viewUnit - 1)}><LineIcon name="chevL" /></button>
          <div className="today-banner__main">
            <span className="today-banner__eyebrow">{view === null ? fill(s.unit, { u: cur.unit, n: cur.n, t: steps.length }) : fill(s.unitOf, { u: viewUnit, t: units })}</span>
            <h1>{topicName(view === null ? cur : head)}</h1>
          </div>
          {exam && (
            <span className="small today-banner__exam">{s.exam}<br /><b>{exam.toLocaleDateString(lang, { day: "numeric", month: "short" })}</b></span>
          )}
          <button type="button" className="today-unitnav" aria-label={s.nextUnit} disabled={viewUnit >= units} onClick={() => goUnit(viewUnit + 1)}><LineIcon name="chevR" /></button>
        </section>
      )}
      {left !== null && left >= 0 && (
        <p className="small muted today-days">{left === 0 ? s.examToday : left === 1 ? s.examTomorrow : fill(s.examIn, { d: left })}</p>
      )}

      {view !== null && (
        <div className="today-unitnote" role="status">
          <span className="small">{unitState === "done" ? s.uDone : unitState === "now" ? s.uNow : s.uLater}</span>
          <button type="button" className="btn btn-s" onClick={() => goUnit(cur!.unit)}>{s.backToday}</button>
        </div>
      )}
      {peek && <p className="today-peek small" role="status">{peek}</p>}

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
          {shown.some((x) => x.ids.some((id) => state.ans[id])) && (
            <a href={`#/summary/${viewUnit}`} className="btn btn-s today-sum">{s.summary}</a>
          )}
        </div>

        <div className="today-side">
          <section className="card today-league">
            <div className="today-league__head">
              <span className="eyebrow">{s.league}</span>
              <span className="small muted">{leagueDays === 0 ? s.endsToday : fill(s.endsIn, { d: leagueDays })}</span>
            </div>
            <div className="today-league__body">
              <Shield tier={tierIdx} size={44} />
              <div>
                <b>{tier[lang]}</b>
                <span className="small today-zone">{nx ? fill(s.toNext, { n: nx.need, t: TIERS[nx.tier][lang] }) : s.topTier}</span>
              </div>
            </div>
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
        <circle cx="52" cy="52" r="44" fill="none" style={{ stroke: "var(--b-fill, #E9E8E2)" }} strokeWidth="10" />
        <circle cx="52" cy="52" r="44" fill="none" stroke={r.ready ? "#17773A" : "#0A5AB4"} strokeWidth="10" strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={c * (1 - r.progress)} transform="rotate(-90 52 52)" />
        <text x="52" y="56" textAnchor="middle" fontSize="22" fontWeight="700" style={{ fill: "var(--t-ink, #14171C)" }}>{n}/5</text>
        <text x="52" y="74" textAnchor="middle" fontSize="11" style={{ fill: "var(--t-mute, #5B616B)" }}>{s.of}</text>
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
