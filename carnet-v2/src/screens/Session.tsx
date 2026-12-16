// Lesson flow: pick, COMPROBAR, feedback, CONTINUAR. Missed questions come back once at the end.
import { useEffect, useMemo, useRef, useState } from "react";
import { useApp } from "../app/store";
import { Aleta } from "../art/Art";
import { buildPath } from "../engine/path";
import { play } from "../app/sfx";
import { SoundToggle } from "../components/SoundToggle";
import { Learned } from "./quiz/Learned";
import { applyAnswer, dayKey } from "../engine/game";
import { applyFreeze, awardLesson, milestoneGems, recordActivity } from "../engine/gems";
import { recordXp, streakState } from "../engine/streak";
import { isMastered, isPending, pickRound, record, shuffle } from "../engine/srs";
import type { Question, State } from "../engine/types";
import { useStrings } from "../i18n";
import { Feedback } from "./quiz/Feedback";
import { LessonComplete } from "./quiz/LessonComplete";
import { celebrate, StreakCelebration, type Celeb } from "./streak/Celebration";
import { QuestionView } from "./quiz/QuestionView";
import { afterAnswer, isFirstPass } from "./quiz/queue";
import { QZ } from "./quiz/strings";
import { useQuizKeys } from "./quiz/useQuizKeys";
import { publishScore } from "../app/online";
import "./quiz/quiz.css";
import "./session.css";

const S = {
  es: { exit: "Salir", progress: "Pregunta {n} de {total}", empty: "No hay preguntas para esta sesión.", emptyReview: "No tienes fallos pendientes. Buen trabajo.", back: "Volver a Hoy", again: "Seguir" },
  en: { exit: "Exit", progress: "Question {n} of {total}", empty: "There are no questions for this session.", emptyReview: "You have no pending mistakes. Nice work.", back: "Back to Today", again: "Keep going" },
};

const SIZE = 10;
type Plan = { ids: string[]; checkpoint?: boolean };

function planFor(kind: string, questions: Question[], state: State, bank: { questions: Question[] }): Plan {
  const all = questions.map((q) => q.id);
  const [head, arg] = kind.split("/");
  if (head === "review") return { ids: shuffle(all.filter((id) => isPending(state, id)), Math.random).slice(0, 15) };
  if (head === "topic") return { ids: pickRound(state, questions.filter((q) => q.topic === arg).map((q) => q.id), SIZE, Math.random) };
  const path = buildPath(bank, state);
  const step = head === "step" ? path.find((p) => p.n === Number(arg)) : path.find((p) => p.state === "current");
  if (step?.kind === "checkpoint") return { ids: [], checkpoint: true };
  const ids = (step?.ids ?? []).filter((id) => all.includes(id));
  return { ids: ids.length ? ids : pickRound(state, all, SIZE, Math.random) };
}

export default function Session({ kind }: { kind: string }) {
  const { state, game, bank, update, go } = useApp();
  const s = useStrings(S), z = useStrings(QZ);
  const byId = useMemo(() => new Map(bank.questions.map((q) => [q.id, q])), [bank]);
  const [plan] = useState(() => planFor(kind, bank.questions, state, bank));
  const base = plan.ids.length;
  const [queue, setQueue] = useState(plan.ids);
  const [idx, setIdx] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const [verdict, setVerdict] = useState<{ ok: boolean; combo: number | null; level: number | null } | null>(null);
  const [misses, setMisses] = useState(0);
  const [secs, setSecs] = useState<number | null>(null);
  const t0 = useRef(Date.now());
  const xp0 = useRef(game.xp);
  const started = useRef(false);
  const act0 = useRef(state.act?.[dayKey(new Date())] ?? 0);
  const awarded = useRef(false);
  const firstTry = useRef(new Map<string, boolean>());
  const [gained, setGained] = useState(0);
  const day0 = useRef(game.day);
  const goal0 = useRef(streakState(state, new Date()).goalMet);
  const [cel, setCel] = useState<Celeb | null>(null);
  const [celSeen, setCelSeen] = useState(false);

  useEffect(() => {
    if (plan.checkpoint) { go("mock"); return; }
    if (started.current || !base) return;
    started.current = true;
    update((st) => ({ ...applyFreeze(st, new Date()), round: (st.round || 0) + 1 }));
  }, [plan.checkpoint, base, go, update]);

  const q = byId.get(queue[idx]);
  const done = secs !== null;

  useEffect(() => {
    if (!done || awarded.current) return;
    awarded.current = true;
    const o = { perfect: misses === 0, firstToday: act0.current === 0 };
    setGained(awardLesson(state, o, game.days).gained);
    update((st) => awardLesson(st, o, st.g?.days ?? 0).state);
    publishScore(state);
  }, [done]); // eslint-disable-line react-hooks/exhaustive-deps

  const check = () => {
    if (!q || picked === null || verdict) return;
    const ok = picked === q.answer;
    let combo: number | null = null;
    let level: number | null = null;
    if (isFirstPass(idx, base)) {
      firstTry.current.set(q.id, ok);
      const after = record(state, q.id, ok);
      const mastered = bank.questions.filter((x) => isMastered(after, x.id)).length;
      const r = applyAnswer(game, ok, true, mastered, new Date(), Math.random);
      combo = r.events.find((e) => e.type === "combo")?.n ?? null;
      const lv = r.events.find((e) => e.type === "level");
      level = lv && lv.type === "level" ? lv.level : null;
      update((st) => recordXp(recordActivity({ ...record(st, q.id, ok), g: r.game }, new Date(), 1), new Date(), r.game.xp - game.xp));
      if (!ok) setMisses((m) => m + 1);
    }
    setQueue(afterAnswer(queue, base, idx, ok));
    setVerdict({ ok, combo, level });
    play(!ok ? "wrong" : level ? "level" : combo ? "combo" : "correct");
  };
  const next = () => {
    if (!verdict) return;
    if (idx + 1 >= queue.length) {
      const now = new Date(), sk = streakState(state, now), m = milestoneGems(state, game.days);
      setCel(celebrate({
        extended: day0.current !== dayKey(now), goalBefore: goal0.current, goalNow: sk.goalMet, goal: sk.goal,
        milestone: m.gems ? { days: Math.max(...m.tags.map((t) => +t.slice(3))), gems: m.gems } : null,
      }));
      setSecs(Math.round((Date.now() - t0.current) / 1000));
      return;
    }
    setIdx(idx + 1); setPicked(null); setVerdict(null);
  };
  useQuizKeys((i) => { if (!verdict && !done) setPicked(i); }, () => { if (done) return; if (verdict) next(); else check(); }, q?.options.length ?? 0);

  if (plan.checkpoint) return null;
  if (!q && !done) {
    return (
      <div className="qz-done">
        <Aleta size={120} />
        <p>{kind.startsWith("review") ? s.emptyReview : s.empty}</p>
        <div className="qz-done-go"><button type="button" className="btn btn-p" onClick={() => go("today")}>{s.back}</button></div>
      </div>
    );
  }
  if (done && cel && !celSeen) return <StreakCelebration c={cel} onContinue={() => setCelSeen(true)} />;
  if (done) {
    const pct = base ? Math.round(((base - misses) * 100) / base) : 100;
    return (
      <LessonComplete title={misses === 0 ? z.excellent : z.done} sub={misses === 0 ? z.perfectSub : z.doneSub}
        stats={{ xp: Math.max(0, game.xp - xp0.current), secs: secs!, pct }} gems={Math.max(0, gained - (cel?.milestone?.gems ?? 0))}
        summary={<Learned items={[...firstTry.current].flatMap(([id, ok]) => { const x = byId.get(id); return x ? [{ q: x, ok }] : []; })} />}>
        <button type="button" className="btn btn-p" onClick={() => go("today")}>{z.cont}</button>
        {misses > 0 && <button type="button" className="btn btn-s" onClick={() => go("session/review")}>{z.reviewNow}</button>}
      </LessonComplete>
    );
  }
  const total = queue.length, n = idx + 1;
  const label = s.progress.replace("{n}", String(n)).replace("{total}", String(total));
  const pct = Math.round(((idx + (verdict ? 1 : 0)) * 100) / total);
  return (
    <div className="ss">
      <header className="ss-top">
        <button type="button" className="btn btn-g ss-exit" onClick={() => go("today")}>{s.exit}</button>
        <div className="ss-prog">
          <span className="small muted">{label}</span>
          <div role="progressbar" aria-label={label} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} className="ss-bar"><div style={{ width: `${pct}%` }} /></div>
        </div>
        <SoundToggle />
      </header>
      <div className="ss-cols">
        <QuestionView key={q!.id + idx} q={q!} picked={picked} revealed={!!verdict} onPick={(i) => { if (verdict) return; play("pick"); setPicked(i); }} />
        <div className="ss-foot">
          {verdict
            ? <Feedback q={q!} ok={verdict.ok} retry={isFirstPass(idx, base)} combo={verdict.combo} level={verdict.level} onContinue={next} />
            : <button type="button" className="btn btn-p" disabled={picked === null} onClick={check}>{z.check}</button>}
        </div>
      </div>
    </div>
  );
}
