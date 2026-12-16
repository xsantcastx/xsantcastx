// Mini-games: 60-second rounds on road signs. "senal" = name the sign; "grupo" = sort it into its family.
import { useEffect, useMemo, useRef, useState } from "react";
import { useApp } from "../app/store";
import { play } from "../app/sfx";
import { publishScore } from "../app/online";
import { Aleta } from "../art/Art";
import { SoundToggle } from "../components/SoundToggle";
import { finishGame, GAME_SECS, groupRound, nameRound, type GameId } from "../engine/minigames";
import { useStrings } from "../i18n";
import { SIGNS, type SignEntry } from "./quiz/signs";
import { SignSvg } from "./quiz/SignArt";
import "./games.css";

const GROUPS = ["peligro", "prohibición", "obligación", "indicación"] as const;
const S = {
  es: {
    exit: "Salir", senal: "Señal exprés", grupo: "Clasifica la señal", qSenal: "¿Qué señal es?", qGrupo: "¿De qué familia es?",
    sign: "Señal", score: "Aciertos", time: "Tiempo", go: "Empezar", again: "Otra partida", done: "Volver a juegos",
    introSenal: "Tienes 60 segundos. Elige el nombre correcto de cada señal. Cada acierto seguido suma racha.",
    introGrupo: "Tienes 60 segundos. Toca la familia de cada señal: peligro, prohibición, obligación o indicación.",
    over: "¡Tiempo!", result: "{n} aciertos", best: "Nuevo récord", bestWas: "Tu récord: {n}", xp: "+{n} XP", streak: "{n} seguidas",
    g: { peligro: "Peligro", "prohibición": "Prohibición", "obligación": "Obligación", "indicación": "Indicación" },
    right: "Correcto", wrongWas: "Era: {a}",
  },
  en: {
    exit: "Exit", senal: "Sign rush", grupo: "Sort the sign", qSenal: "Which sign is it?", qGrupo: "Which family is it?",
    sign: "Sign", score: "Correct", time: "Time", go: "Start", again: "Play again", done: "Back to games",
    introSenal: "You have 60 seconds. Pick the right name for each sign. Answers in a row build a streak.",
    introGrupo: "You have 60 seconds. Tap each sign's family: danger, prohibition, mandatory or information.",
    over: "Time's up!", result: "{n} correct", best: "New record", bestWas: "Your record: {n}", xp: "+{n} XP", streak: "{n} in a row",
    g: { peligro: "Danger", "prohibición": "Prohibition", "obligación": "Mandatory", "indicación": "Information" },
    right: "Correct", wrongWas: "It was: {a}",
  },
};

type Round = { sign: SignEntry; options: SignEntry[] };

export default function Game({ id }: { id: GameId }) {
  const { state, lang, update, go } = useApp();
  const s = useStrings(S);
  // Sorting leaves out the priority signs (R-1 Ceda el paso, R-2 STOP: their own family in the DGT catalogue) and the "fin" signs.
  const pool = useMemo(() => id === "senal" ? SIGNS : SIGNS.filter((x) => x.group !== "fin" && !/^R-[1-9]$/.test(x.code)), [id]);
  const [phase, setPhase] = useState<"intro" | "play" | "over">("intro");
  const [left, setLeft] = useState(GAME_SECS);
  const [score, setScore] = useState(0);
  const [run, setRun] = useState(0);
  const [round, setRound] = useState<Round | null>(null);
  const [flash, setFlash] = useState<{ ok: boolean; text: string } | null>(null);
  const [res, setRes] = useState<{ xp: number; best: boolean; prev: number } | null>(null);
  const lock = useRef(false);
  const scoreRef = useRef(0);

  const next = (avoid?: string) => {
    const r = id === "senal" ? nameRound(pool, Math.random, avoid) : { sign: groupRound(pool, [...GROUPS], Math.random, avoid), options: [] };
    setRound(r as Round);
  };
  const start = () => { setScore(0); scoreRef.current = 0; setRun(0); setLeft(GAME_SECS); setFlash(null); setRes(null); next(); setPhase("play"); play("pick"); };

  useEffect(() => {
    if (phase !== "play") return;
    const t = setInterval(() => setLeft((x) => x - 1), 1000);
    return () => clearInterval(t);
  }, [phase]);
  useEffect(() => {
    if (phase !== "play" || left > 0) return;
    const prev = state.mg?.[id] ?? 0;
    const n = scoreRef.current;
    const r = finishGame(state, id, n, new Date());
    update(() => r.state);
    publishScore(r.state);
    setRes({ xp: r.xp, best: r.best, prev });
    setPhase("over");
    play(r.best ? "level" : "complete");
  }, [left, phase]); // eslint-disable-line react-hooks/exhaustive-deps

  const answer = (ok: boolean, correctText: string) => {
    if (lock.current || !round) return;
    lock.current = true;
    if (ok) { scoreRef.current += 1; setScore(scoreRef.current); setRun((r) => { const n = r + 1; play(n > 0 && n % 5 === 0 ? "combo" : "correct"); return n; }); }
    else { setRun(0); play("wrong"); }
    setFlash({ ok, text: ok ? s.right : s.wrongWas.replace("{a}", correctText) });
    setTimeout(() => { lock.current = false; setFlash(null); next(round.sign.kind); }, ok ? 350 : 1100);
  };

  const title = id === "senal" ? s.senal : s.grupo;
  if (phase === "intro") {
    return (
      <div className="gm gm-center">
        <Aleta size={130} mood="happy" />
        <h1 className="h1">{title}</h1>
        <p className="muted">{id === "senal" ? s.introSenal : s.introGrupo}</p>
        {!!state.mg?.[id] && <p className="small">{s.bestWas.replace("{n}", String(state.mg[id]))}</p>}
        <div className="gm-go">
          <button type="button" className="btn btn-p" onClick={start}>{s.go}</button>
          <button type="button" className="btn btn-g" onClick={() => go("games")}>{s.done}</button>
        </div>
      </div>
    );
  }
  if (phase === "over" && res) {
    return (
      <div className="gm gm-center">
        <Aleta size={140} mood={res.best ? "cheer" : "happy"} />
        <span className="eyebrow">{s.over}</span>
        <h1 className="h1">{s.result.replace("{n}", String(score))}</h1>
        {res.best ? <p className="gm-best">{s.best}</p> : <p className="small muted">{s.bestWas.replace("{n}", String(Math.max(res.prev, score)))}</p>}
        {res.xp > 0 && <p className="gm-xp">{s.xp.replace("{n}", String(res.xp))}</p>}
        <div className="gm-go">
          <button type="button" className="btn btn-p" onClick={start}>{s.again}</button>
          <button type="button" className="btn btn-s" onClick={() => go("games")}>{s.done}</button>
        </div>
      </div>
    );
  }
  if (!round) return null;
  const nameOf = (x: SignEntry) => x.name[lang];
  return (
    <div className="gm">
      <header className="gm-top">
        <button type="button" className="btn btn-g" onClick={() => go("games")}>{s.exit}</button>
        <span className={`gm-time${left <= 10 ? " gm-time--low" : ""}`} role="timer" aria-label={`${s.time}: ${left}`}>{left}s</span>
        <span className="gm-score" aria-live="polite">{s.score}: <b>{score}</b></span>
        <SoundToggle />
      </header>
      <div className="gm-bar" aria-hidden><div style={{ width: `${(left / GAME_SECS) * 100}%` }} /></div>
      <h2 className="gm-q">{id === "senal" ? s.qSenal : s.qGrupo}</h2>
      <div className={`gm-sign${flash ? (flash.ok ? " gm-sign--ok" : " gm-sign--bad") : ""}`} key={round.sign.kind + score}>
        <SignSvg kind={round.sign.kind} label={round.sign.label} size={150} name={s.sign} />
      </div>
      <p className="gm-flash" aria-live="assertive">{flash ? flash.text : run >= 3 ? s.streak.replace("{n}", String(run)) : " "}</p>
      <div className={id === "senal" ? "gm-opts" : "gm-opts gm-opts--grid"}>
        {id === "senal"
          ? round.options.map((o) => (
            <button key={o.kind} type="button" className={`gm-opt${flash && o.kind === round.sign.kind ? " gm-opt--right" : ""}`} disabled={!!flash}
              onClick={() => answer(o.kind === round.sign.kind, nameOf(round.sign))}>{nameOf(o)}</button>
          ))
          : GROUPS.map((g) => (
            <button key={g} type="button" className={`gm-opt gm-opt--${g === "prohibición" ? "pro" : g === "obligación" ? "obl" : g === "indicación" ? "ind" : "pel"}${flash && g === round.sign.group ? " gm-opt--right" : ""}`} disabled={!!flash}
              onClick={() => answer(g === round.sign.group, s.g[round.sign.group as keyof typeof s.g])}>{s.g[g]}</button>
          ))}
      </div>
    </div>
  );
}
