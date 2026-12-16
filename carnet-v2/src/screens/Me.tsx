import { useRef, useState } from "react";
import { useApp } from "../app/store";
import { useStrings } from "../i18n";
import { Shield, TIERS } from "../art/Art";
import { BADGE_IDS, levelFor, type BadgeId } from "../engine/game";
import { GROUP_SIZE, standing } from "../engine/league";
import { isMastered } from "../engine/srs";
import { parseSave, serialize } from "../engine/storage";
import { emptyState } from "../engine/types";
import "./Me.css";

const S = {
  es: {
    title: "Yo", sub: "Tu progreso se guarda en este dispositivo. Haz una copia de seguridad de vez en cuando.",
    level: "Nivel", lvlXp: "{xp} XP", toNext: "{n} para {name}", max: "Nivel máximo", mastered: "de {t} dominadas", mocks: "simulacros", best: "mejor racha",
    league: "Liga {t}", place: "Puesto {p} de {n} esta semana", see: "Ver", badges: "Insignias", count: "{a} de {b}", got: "conseguida", locked: "por conseguir",
    settings: "Ajustes", lang: "Idioma", exam: "Fecha del examen", noExam: "Sin fecha", clear: "Quitar fecha", backup: "Copia de seguridad",
    save: "Guardar copia", load: "Cargar copia", badFile: "Ese archivo no es una copia válida.", loaded: "Copia cargada.",
    del: "Borrar mi progreso", sure: "Se borrarán tus respuestas, simulacros, insignias y liga. No se puede deshacer.", yes: "Sí, borrar todo", no: "Cancelar",
    legal: "Preguntas originales para practicar. No es una app oficial de la DGT. Comprueba siempre la normativa en dgt.es.",
    levels: ["Peatón", "Novel", "Alumno", "Aprendiz", "Copiloto", "Conductor", "Piloto", "Veterano", "Experto", "Maestro de la vía"],
    badge: { first: "Primer arranque", c5: "En racha", c10: "En llamas", c20: "Imparable", d3: "Constante", d7: "Semana perfecta", sim1: "Primer simulacro", apto: "¡Apto!", zero: "Cero fallos", m50: "Memoria de elefante", m150: "Enciclopedia vial", ready: "Listo para la DGT" } as Record<BadgeId, string>,
  },
  en: {
    title: "Me", sub: "Your progress is saved on this device. Make a backup now and then.",
    level: "Level", lvlXp: "{xp} XP", toNext: "{n} to {name}", max: "Top level", mastered: "of {t} mastered", mocks: "mock exams", best: "best streak",
    league: "{t} league", place: "Place {p} of {n} this week", see: "View", badges: "Badges", count: "{a} of {b}", got: "earned", locked: "not yet",
    settings: "Settings", lang: "Language", exam: "Exam date", noExam: "No date", clear: "Clear date", backup: "Backup",
    save: "Save backup", load: "Load backup", badFile: "That file is not a valid backup.", loaded: "Backup loaded.",
    del: "Delete my progress", sure: "This erases your answers, mock exams, badges and league. It cannot be undone.", yes: "Yes, delete everything", no: "Cancel",
    legal: "Original practice questions. This is not an official DGT app. Always check the rules at dgt.es.",
    levels: ["Pedestrian", "Rookie", "Student", "Apprentice", "Co-driver", "Driver", "Pilot", "Veteran", "Expert", "Road master"],
    badge: { first: "First start", c5: "On a roll", c10: "On fire", c20: "Unstoppable", d3: "Steady", d7: "Perfect week", sim1: "First mock exam", apto: "Pass!", zero: "Zero mistakes", m50: "Elephant memory", m150: "Road encyclopedia", ready: "DGT ready" } as Record<BadgeId, string>,
  },
};
const fill = (t: string, v: Record<string, string | number>) => t.replace(/\{(\w+)\}/g, (_, k) => String(v[k]));

export default function Me() {
  const { state, game, lang, bank, update, setLang, go } = useApp();
  const s = useStrings(S);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [confirm, setConfirm] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const lv = levelFor(game.xp);
  const mastered = bank.questions.filter((q) => isMastered(state, q.id)).length;
  const st = standing(state, new Date());
  const earned = BADGE_IDS.filter((id) => game.b[id]);

  const download = () => {
    const url = URL.createObjectURL(new Blob([serialize(state)], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url; a.download = `teorico-dgt-${new Date().toISOString().slice(0, 10)}.json`; a.click();
    URL.revokeObjectURL(url);
  };
  const upload = async (f: File | undefined) => {
    if (!f) return;
    try {
      const raw = await f.text();
      const d = JSON.parse(raw);
      if (!d || d.v !== 1 || !Array.isArray(d.sims)) throw new Error("bad");
      const next = parseSave(raw);
      update(() => ({ ...next, lang: next.lang ?? state.lang }));
      setMsg({ ok: true, t: s.loaded });
    } catch { setMsg({ ok: false, t: s.badFile }); }
    if (file.current) file.current.value = "";
  };
  const wipe = () => { update(() => ({ ...emptyState(), lang: state.lang })); setConfirm(false); go("today"); };

  return (
    <>
      <header><h1 className="h1">{s.title}</h1><p className="muted">{s.sub}</p></header>
      <div className="cols">
        <div className="me-stack">
          <section className="card me-stack" aria-label={s.level}>
            <div className="me-lvl">
              <span className="me-n" aria-hidden="true">{lv.n}</span>
              <div>
                <b style={{ display: "block", fontSize: 20 }}>{s.level} {lv.n}: {s.levels[lv.n]}</b>
                <span className="small muted">{lv.to === null ? `${fill(s.lvlXp, { xp: game.xp })}. ${s.max}` : `${fill(s.lvlXp, { xp: game.xp })} · ${fill(s.toNext, { n: lv.to - game.xp, name: s.levels[lv.n + 1] })}`}</span>
              </div>
            </div>
            <div className="me-bar" role="progressbar" aria-label={s.level} aria-valuenow={lv.pct} aria-valuemin={0} aria-valuemax={100}><div style={{ width: `${lv.pct}%` }} /></div>
            <div className="me-stats">
              <div><b>{mastered}</b><span className="small">{fill(s.mastered, { t: bank.questions.length })}</span></div>
              <div><b>{state.sims.length}</b><span className="small">{s.mocks}</span></div>
              <div><b>{game.best}</b><span className="small">{s.best}</span></div>
            </div>
          </section>
          <a href="#/league" className="card me-leaguelink">
            <span className="l"><Shield tier={st.tier} size={36} />
              <span><b style={{ display: "block" }}>{fill(s.league, { t: TIERS[st.tier][lang] })}</b><span className="small muted">{fill(s.place, { p: st.pos, n: GROUP_SIZE })}</span></span></span>
            <span style={{ fontWeight: 600, color: "#0A5AB4" }}>{s.see}</span>
          </a>
          <section className="card me-stack" aria-labelledby="me-badges">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
              <h2 id="me-badges" style={{ fontSize: 18 }}>{s.badges}</h2><span className="small muted">{fill(s.count, { a: earned.length, b: BADGE_IDS.length })}</span>
            </div>
            <ul className="me-badges">
              {BADGE_IDS.map((id) => (
                <li key={id} className={`me-badge ${game.b[id] ? "on" : "off"}`}>{s.badge[id]}<span className="sr" style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" }}>, {game.b[id] ? s.got : s.locked}</span></li>
              ))}
            </ul>
          </section>
        </div>
        <div className="me-stack">
          <section className="card me-stack" aria-labelledby="me-set">
            <h2 id="me-set" style={{ fontSize: 18 }}>{s.settings}</h2>
            <ul className="me-set">
              <li><b>{s.lang}</b>
                <span className="me-seg">
                  <button type="button" aria-pressed={lang === "es"} onClick={() => setLang("es")}>Español</button>
                  <button type="button" aria-pressed={lang === "en"} onClick={() => setLang("en")}>English</button>
                </span></li>
              <li><label htmlFor="me-exam" style={{ fontWeight: 700 }}>{s.exam}</label>
                <span className="me-act">
                  <input id="me-exam" type="date" className="me-date" value={state.exam ?? ""} onChange={(e) => update((x) => ({ ...x, exam: e.target.value || null }))} />
                  {state.exam && <button type="button" className="btn btn-g" onClick={() => update((x) => ({ ...x, exam: null }))}>{s.clear}</button>}
                </span></li>
              <li><b>{s.backup}</b>
                <span className="me-act">
                  <button type="button" className="btn btn-s" onClick={download}>{s.save}</button>
                  <button type="button" className="btn btn-s" onClick={() => file.current?.click()}>{s.load}</button>
                  <input ref={file} type="file" accept="application/json,.json" className="me-file" tabIndex={-1} aria-hidden="true" onChange={(e) => upload(e.target.files?.[0])} />
                </span>
                {msg && <p className={`small ${msg.ok ? "" : "me-err"}`} role={msg.ok ? "status" : "alert"} style={{ width: "100%" }}>{msg.t}</p>}
              </li>
              <li>
                {confirm ? (
                  <div className="me-confirm" role="alertdialog" aria-label={s.del}>
                    <p>{s.sure}</p>
                    <div className="me-act">
                      <button type="button" className="btn btn-bad" onClick={wipe}>{s.yes}</button>
                      <button type="button" className="btn btn-s" onClick={() => setConfirm(false)} autoFocus>{s.no}</button>
                    </div>
                  </div>
                ) : <button type="button" className="btn btn-g me-danger" onClick={() => setConfirm(true)}>{s.del}</button>}
              </li>
            </ul>
          </section>
          <p className="small muted">{s.legal}</p>
        </div>
      </div>
    </>
  );
}
