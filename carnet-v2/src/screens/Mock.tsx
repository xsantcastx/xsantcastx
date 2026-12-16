// Mock exam: 30 questions, 30 minutes, no feedback until handed in; then the result.
import { useEffect, useMemo, useRef, useState } from "react";
import { play } from "../app/sfx";
import { useApp } from "../app/store";
import { Aleta, Icon } from "../art/Art";
import { applyAnswer, applyMock, dayKey } from "../engine/game";
import { awardMock, milestoneGems, recordActivity } from "../engine/gems";
import { recordXp, streakState } from "../engine/streak";
import { buildMock, MOCK_MINUTES } from "../engine/mock";
import { PASS_MAX_MISTAKES, readiness, READY_STREAK } from "../engine/readiness";
import { isMastered, record } from "../engine/srs";
import type { MockResult, Question } from "../engine/types";
import { useStrings } from "../i18n";
import { celebrate, StreakCelebration, type Celeb } from "./streak/Celebration";
import { GemGain, mmss, StatCards } from "./quiz/LessonComplete";
import { QuestionView } from "./quiz/QuestionView";
import { QZ } from "./quiz/strings";
import { useQuizKeys } from "./quiz/useQuizKeys";
import { publishScore } from "../app/online";
import "./quiz/quiz.css";
import "./mock.css";

const S = {
  es: {
    title: "Simulacro", answered: "{n} de {total} respondidas", left: "Tiempo restante {m} minutos {s} segundos", submit: "Entregar",
    qn: "Pregunta {n} de {total}", prev: "Anterior", next: "Siguiente", grid: "Preguntas", gridQ: "Pregunta {n}", yes: "respondida", no: "sin responder", here: "actual",
    confirmH: "¿Entregar el simulacro?", confirmP: "Te quedan {n} sin responder. Cuentan como fallo.", keep: "Seguir", hand: "Entregar ya",
    apto: "APTO", nopt: "NO APTO", failsOf: "{e} fallos de {total}. {v}", passed: "Aprobado.", failed: "Suspendido.", took: "{t} minutos.",
    passMsg: "El examinador ya quiere tu autógrafo.", failMsg: "Cada fallo es una pregunta que ya no te pillará.", yourFails: "Tus fallos", noFails: "Sin fallos. Perfecto.",
    topic: "Tema", youSaid: "Respondiste: {a}. Correcta: {c}.", blank: "Sin responder. Correcta: {c}.", reviewN: "Repasar estos {n} fallos", home: "Volver a Hoy",
    toward: "Hacia el examen", ready: "Listo para el examen", streak: "{n} aprobados seguidos", need: "Meta: {k} aprobados seguidos con una media de 2 fallos o menos.", mistakesAria: "{n} fallos", none: "Simulacro sin hacer",
  },
  en: {
    title: "Mock exam", answered: "{n} of {total} answered", left: "Time left {m} minutes {s} seconds", submit: "Hand in",
    qn: "Question {n} of {total}", prev: "Previous", next: "Next", grid: "Questions", gridQ: "Question {n}", yes: "answered", no: "unanswered", here: "current",
    confirmH: "Hand in the mock exam?", confirmP: "{n} left unanswered. They count as mistakes.", keep: "Keep going", hand: "Hand in now",
    apto: "PASS", nopt: "FAIL", failsOf: "{e} mistakes out of {total}. {v}", passed: "Passed.", failed: "Failed.", took: "{t} minutes.",
    passMsg: "The examiner already wants your autograph.", failMsg: "Every mistake is a question that won't catch you again.", yourFails: "Your mistakes", noFails: "No mistakes. Perfect.",
    topic: "Topic", youSaid: "You said: {a}. Correct: {c}.", blank: "Unanswered. Correct: {c}.", reviewN: "Review these {n} mistakes", home: "Back to Today",
    toward: "Towards the exam", ready: "Ready for the exam", streak: "{n} passed in a row", need: "Goal: {k} passes in a row with an average of 2 mistakes or fewer.", mistakesAria: "{n} mistakes", none: "Mock exam not taken",
  },
};

interface Result { wrong: { q: Question; a: number | null }[]; secs: number; xp: number; sims: MockResult[]; total: number; gems: number; cel: Celeb | null }

export default function Mock() {
  const { state, game, bank, update, go } = useApp();
  const s = useStrings(S);
  const [qs] = useState<Question[]>(() => {
    const byId = new Map(bank.questions.map((q) => [q.id, q]));
    return buildMock(bank.questions, Math.random).map((id) => byId.get(id)!).filter(Boolean);
  });
  const total = qs.length;
  const [ans, setAns] = useState<(number | null)[]>(() => qs.map(() => null));
  const [cur, setCur] = useState(0);
  const [confirm, setConfirm] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [celSeen, setCelSeen] = useState(false);
  const t0 = useRef(Date.now());
  const [left, setLeft] = useState(MOCK_MINUTES * 60);

  const submit = () => {
    if (result) return;
    const now = new Date();
    let st = state;
    const wrong: Result["wrong"] = [];
    qs.forEach((q, i) => {
      const ok = ans[i] === q.answer;
      if (!ok) wrong.push({ q, a: ans[i] });
      st = record(st, q.id, ok);
    });
    const mastered = bank.questions.filter((q) => isMastered(st, q.id)).length;
    let g = game;
    qs.forEach((q, i) => { g = applyAnswer(g, ans[i] === q.answer, false, mastered, now, Math.random).game; });
    g = applyMock(g, wrong.length, now).game;
    const secs = Math.min(MOCK_MINUTES * 60, Math.round((now.getTime() - t0.current) / 1000));
    const sims: MockResult[] = [...state.sims, { d: now.getTime(), e: wrong.length, p: wrong.length <= PASS_MAX_MISTAKES ? 1 : 0, m: Math.max(1, Math.round(secs / 60)) }];
    const pass = wrong.length <= PASS_MAX_MISTAKES;
    const made = (old: typeof state) => awardMock(recordXp(recordActivity({ ...old, ans: st.ans, sims, g }, now, ans.filter((a) => a !== null).length), now, g.xp - game.xp), pass, g.days);
    const after = made(state), sk = streakState(after.state, now), m = milestoneGems(state, g.days);
    const cel = celebrate({
      extended: game.day !== dayKey(now), goalBefore: streakState(state, now).goalMet, goalNow: sk.goalMet, goal: sk.goal,
      milestone: m.gems ? { days: Math.max(...m.tags.map((t) => +t.slice(3))), gems: m.gems } : null,
    });
    update((old) => made(old).state);
    publishScore(after.state);
    setConfirm(false);
    setResult({ wrong, secs, xp: Math.max(0, g.xp - game.xp), sims, total, gems: Math.max(0, after.gained - (cel?.milestone?.gems ?? 0)), cel });
  };
  const submitRef = useRef(submit);
  submitRef.current = submit;

  useEffect(() => {
    if (result) return;
    const end = t0.current + MOCK_MINUTES * 60000;
    const id = setInterval(() => setLeft(Math.max(0, Math.ceil((end - Date.now()) / 1000))), 1000);
    return () => clearInterval(id);
  }, [result]);
  useEffect(() => { if (left === 0) submitRef.current(); }, [left]);

  const pick = (i: number) => { if (!result) setAns((a) => a.map((v, k) => (k === cur ? i : v))); };
  useQuizKeys(pick, () => { if (!result && cur < total - 1) setCur(cur + 1); }, qs[cur]?.options.length ?? 0);

  const answered = ans.filter((a) => a !== null).length;
  const byId = useMemo(() => bank.topics, [bank]);

  if (result?.cel && !celSeen) return <StreakCelebration c={result.cel} onContinue={() => setCelSeen(true)} />;
  if (result) return <MockResult r={result} topics={byId} s={s} go={go} />;
  if (!total) return null;
  const q = qs[cur];
  const mm = Math.floor(left / 60), ss = left % 60;
  const label = s.answered.replace("{n}", String(answered)).replace("{total}", String(total));
  const onSubmit = () => (answered < total ? setConfirm(true) : submit());
  return (
    <div className="mk">
      <header className="mk-top">
        <div className="mk-title"><b>{s.title}</b><span className="small muted">{label}</span></div>
        <div className="mk-right">
          <span role="timer" aria-label={s.left.replace("{m}", String(mm)).replace("{s}", String(ss))} className={`mk-time${left < 60 ? " mk-low" : ""}`}>{mmss(left)}</span>
          <button type="button" className="btn btn-s mk-submit" onClick={onSubmit}>{s.submit}</button>
        </div>
      </header>
      <div role="progressbar" aria-label={label} aria-valuenow={Math.round((answered * 100) / total)} aria-valuemin={0} aria-valuemax={100} className="mk-bar"><div style={{ width: `${(answered * 100) / total}%` }} /></div>
      {confirm && (
        <section className="card mk-confirm" role="alertdialog" aria-label={s.confirmH}>
          <b>{s.confirmH}</b>
          <p className="small">{s.confirmP.replace("{n}", String(total - answered))}</p>
          <div className="mk-confirm-b">
            <button type="button" className="btn btn-s" onClick={() => setConfirm(false)}>{s.keep}</button>
            <button type="button" className="btn btn-p" onClick={submit}>{s.hand}</button>
          </div>
        </section>
      )}
      <div className="cols">
        <div className="mk-main">
          <span className="eyebrow">{s.qn.replace("{n}", String(cur + 1)).replace("{total}", String(total))}</span>
          <QuestionView key={q.id} q={q} picked={ans[cur]} revealed={false} onPick={pick} />
          <div className="mk-nav">
            <button type="button" className="btn btn-s" disabled={cur === 0} onClick={() => setCur(cur - 1)}>{s.prev}</button>
            <button type="button" className="btn btn-p" disabled={cur === total - 1} onClick={() => setCur(cur + 1)}>{s.next}</button>
          </div>
        </div>
        <section className="card mk-grid-card" aria-label={s.grid}>
          <h2 className="mk-grid-h">{s.grid}</h2>
          <div className="mk-grid">
            {qs.map((x, i) => (
              <button key={x.id} type="button" className={`mk-cell${ans[i] !== null ? " mk-done" : ""}${i === cur ? " mk-here" : ""}`} aria-current={i === cur ? "true" : undefined}
                aria-label={`${s.gridQ.replace("{n}", String(i + 1))}, ${ans[i] !== null ? s.yes : s.no}`} onClick={() => setCur(i)}>{i + 1}</button>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}

function MockResult({ r, topics, s, go }: { r: Result; topics: Record<string, string>; s: (typeof S)["es"]; go: (r: string) => void }) {
  const z = useStrings(QZ);
  const e = r.wrong.length;
  const pass = e <= PASS_MAX_MISTAKES;
  useEffect(() => { play(pass ? "complete" : "fail"); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const rd = readiness(r.sims);
  const pct = Math.round(((r.total - e) * 100) / r.total);
  const C = 2 * Math.PI * 44;
  const dots = Array.from({ length: READY_STREAK }, (_, i) => rd.last[i]);
  return (
    <div className="mk-res">
      <section className="mk-res-top">
        <Aleta size={96} mood={pass ? "cheer" : "sad"} />
        <div className="mk-res-t">
          <span className={`mk-tag ${pass ? "mk-pass" : "mk-fail"}`}>{pass ? s.apto : s.nopt}</span>
          <h1 className="h1">{s.failsOf.replace("{e}", String(e)).replace("{total}", String(r.total)).replace("{v}", pass ? s.passed : s.failed)}</h1>
          <p className="muted">{s.took.replace("{t}", String(Math.max(1, Math.round(r.secs / 60))))} {pass ? s.passMsg : s.failMsg}</p>
        </div>
      </section>
      <div className="cols">
        <section className="card mk-fails">
          <h2 className="mk-grid-h">{s.yourFails}</h2>
          {e === 0 ? <p className="muted">{s.noFails}</p> : (
            <ul className="mk-fail-list">
              {r.wrong.map(({ q, a }) => (
                <li key={q.id}>
                  <span className="small mk-fail-topic">{topics[q.topic] ?? q.topic}</span>
                  <p>{q.text}</p>
                  <span className="small muted">{a === null ? s.blank.replace("{c}", q.options[q.answer]) : s.youSaid.replace("{a}", q.options[a]).replace("{c}", q.options[q.answer])}</span>
                </li>
              ))}
            </ul>
          )}
          {e > 0 && <button type="button" className="btn btn-p" onClick={() => go("session/review")}>{s.reviewN.replace("{n}", String(e))}</button>}
        </section>
        <div className="mk-side">
          <section className="card mk-ready">
            <div className="mk-ring">
              <svg viewBox="0 0 100 100" width="104" height="104" aria-hidden>
                <circle cx="50" cy="50" r="44" fill="none" style={{ stroke: "var(--b-fill, #E9E8E2)" }} strokeWidth="10" />
                <circle cx="50" cy="50" r="44" fill="none" stroke="#17773A" strokeWidth="10" strokeLinecap="round" strokeDasharray={`${C * rd.progress} ${C}`} transform="rotate(-90 50 50)" />
              </svg>
              <span className="mk-ring-n">{Math.min(rd.streak, READY_STREAK)}/{READY_STREAK}</span>
            </div>
            <div className="mk-ready-t">
              <span className="eyebrow">{s.toward}</span>
              <b>{rd.ready ? s.ready : s.streak.replace("{n}", String(rd.streak))}</b>
              <p className="small muted">{s.need.replace("{k}", String(READY_STREAK))}</p>
              <div className="mk-dots">
                {dots.map((m, i) => m
                  ? <span key={i} className={`mk-dot ${m.e <= PASS_MAX_MISTAKES ? "mk-dot-ok" : "mk-dot-bad"}`} aria-label={s.mistakesAria.replace("{n}", String(m.e))}>{m.e}</span>
                  : <span key={i} className="mk-dot mk-dot-empty" aria-label={s.none} />)}
              </div>
            </div>
          </section>
          <StatCards items={[
            { label: z.xp.toUpperCase(), value: `+${r.xp}`, icon: "xp", tone: "xp" },
            { label: z.time.toUpperCase(), value: mmss(r.secs), icon: "clock", tone: "time" },
            { label: z.acc.toUpperCase(), value: `${pct} %`, icon: "target", tone: "acc" },
          ]} />
          {r.gems > 0 && <GemGain n={r.gems} />}
          <button type="button" className="btn btn-s" onClick={() => go("today")}><Icon name="hoy" size={22} />{s.home}</button>
        </div>
      </div>
    </div>
  );
}
