import { useEffect, useRef, useState } from "react";
import { currentUser, deleteCloudProgress, signedBefore, signIn, syncNow, useSync } from "../app/online";
import { play, setSfx, useSfxSettings } from "../app/sfx";
import { setTheme, useTheme } from "../app/theme";
import { useApp } from "../app/store";
import { useStrings } from "../i18n";
import { Aleta, Flame, Gem, Icon, Shield, TIERS } from "../art/Art";
import { BADGE_IDS, dayStreak, levelFor, type BadgeId } from "../engine/game";
import { activityGrid, gemsOf } from "../engine/gems";
import { streakState } from "../engine/streak";
import { nextTier, tierFor } from "../engine/league";
import { isMastered, topicStats } from "../engine/srs";
import { parseSave, serialize } from "../engine/storage";
import { emptyState } from "../engine/types";
import "./Me.css";

const S = {
  es: {
    title: "Yo", sub: "Tu progreso se guarda en este dispositivo. Haz una copia de seguridad de vez en cuando.",
    level: "Nivel", lvlXp: "{xp} XP", toNext: "{n} para {name}", max: "Nivel máximo", mastered: "de {t} dominadas", mocks: "simulacros", best: "mejor racha",
    league: "Liga {t}", tierNext: "{n} XP para {t}", topTier: "La liga más alta", see: "Ver", badges: "Insignias", count: "{a} de {b}", got: "conseguida", locked: "por conseguir",
    streakNow: "racha de días", bestStreak: "mejor racha de días", totalXp: "XP total", passed: "simulacros aprobados", acc: "de acierto",
    onFire: "Racha en llamas", shop: "Tienda", shopSub: "Gemas para vestir a Aleta y más", gems: "{n} gemas", alias: "Aleta y tú",
    cal: "Tu actividad", calLess: "Menos", calMore: "Más", calSum: "En las últimas 12 semanas practicaste {d} días y respondiste {n} preguntas.", calDay: "{n} respuestas el {d}",
    weak: "Temas a reforzar", weakNone: "Responde preguntas y aquí verás tus temas más flojos.",
    acct: "Tu cuenta", acctOut: "Entra con Google para guardar tu progreso en tu cuenta y seguir en el móvil, la tablet o el PC.", acctIn: "Tu progreso se guarda en tu cuenta de Google.", signIn: "Entrar con Google", syncNow: "Sincronizar ahora", synced: "Sincronizado. Abre la app con la misma cuenta en otro dispositivo para seguir allí.", syncing: "Sincronizando…", sDenied: "La copia en la nube se está activando. Tu progreso sigue guardado en este dispositivo.", sOffline: "Sin conexión. Se sincroniza cuando vuelvas a tener internet.", sError: "No se ha podido sincronizar. Prueba otra vez.", sCancel: "Has cerrado la ventana de Google sin entrar.",
    settings: "Ajustes", theme: "Tema", tAuto: "Automático", tLight: "Claro", tDark: "Oscuro", sound: "Sonido", soundOn: "Activado", soundOff: "Silencio", volume: "Volumen", lang: "Idioma", exam: "Fecha del examen", noExam: "Sin fecha", clear: "Quitar fecha", backup: "Copia de seguridad",
    save: "Guardar copia", load: "Cargar copia", badFile: "Ese archivo no es una copia válida.", loaded: "Copia cargada.",
    del: "Borrar mi progreso", sure: "Se borrarán tus respuestas, simulacros, insignias y liga. No se puede deshacer.", yes: "Sí, borrar todo", no: "Cancelar",
    legal: "Preguntas originales para practicar. No es una app oficial de la DGT. Comprueba siempre la normativa en dgt.es.",
    levels: ["Peatón", "Novel", "Alumno", "Aprendiz", "Copiloto", "Conductor", "Piloto", "Veterano", "Experto", "Maestro de la vía"],
    badge: { first: "Primer arranque", c5: "En racha", c10: "En llamas", c20: "Imparable", d3: "Constante", d7: "Semana perfecta", sim1: "Primer simulacro", apto: "¡Apto!", zero: "Cero fallos", m50: "Memoria de elefante", m150: "Enciclopedia vial", ready: "Listo para la DGT" } as Record<BadgeId, string>,
  },
  en: {
    title: "Me", sub: "Your progress is saved on this device. Make a backup now and then.",
    level: "Level", lvlXp: "{xp} XP", toNext: "{n} to {name}", max: "Top level", mastered: "of {t} mastered", mocks: "mock exams", best: "best streak",
    league: "{t} league", tierNext: "{n} XP to {t}", topTier: "The highest league", see: "View", badges: "Badges", count: "{a} of {b}", got: "earned", locked: "not yet",
    streakNow: "day streak", bestStreak: "best day streak", totalXp: "total XP", passed: "mock exams passed", acc: "accuracy",
    onFire: "Streak on fire", shop: "Shop", shopSub: "Gems to dress Aleta and more", gems: "{n} gems", alias: "Aleta and you",
    cal: "Your activity", calLess: "Less", calMore: "More", calSum: "In the last 12 weeks you practised {d} days and answered {n} questions.", calDay: "{n} answers on {d}",
    weak: "Topics to work on", weakNone: "Answer some questions and your weakest topics show up here.",
    acct: "Your account", acctOut: "Sign in with Google to save your progress to your account and continue on your phone, tablet or PC.", acctIn: "Your progress is saved to your Google account.", signIn: "Sign in with Google", syncNow: "Sync now", synced: "Synced. Open the app with the same account on another device to continue there.", syncing: "Syncing…", sDenied: "Cloud backup is being switched on. Your progress is still saved on this device.", sOffline: "Offline. It syncs when you are back online.", sError: "Could not sync. Please try again.", sCancel: "You closed the Google window without signing in.",
    settings: "Settings", theme: "Theme", tAuto: "Automatic", tLight: "Light", tDark: "Dark", sound: "Sound", soundOn: "On", soundOff: "Muted", volume: "Volume", lang: "Language", exam: "Exam date", noExam: "No date", clear: "Clear date", backup: "Backup",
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
  const snd = useSfxSettings();
  const theme = useTheme();
  const sync = useSync();
  const [acct, setAcct] = useState<"out" | "in" | "busy">(signedBefore() ? "busy" : "out");
  const [acctMsg, setAcctMsg] = useState("");
  useEffect(() => { if (signedBefore()) void currentUser().then((u) => setAcct(u.ok && u.value ? "in" : "out")); }, []);
  const doSignIn = async () => {
    setAcct("busy"); setAcctMsg("");
    const r = await signIn();
    if (!r.ok) { setAcct("out"); setAcctMsg(r.reason === "cancelled" ? s.sCancel : r.reason === "offline" ? s.sOffline : s.sError); return; }
    if (!r.value) return; // phones: Google opens in this tab and comes back here
    setAcct("in");
    await syncNow(update);
  };
  const syncMsg = sync.st === "busy" ? s.syncing : sync.st === "ok" ? s.synced : sync.st === "fail" ? (sync.why === "denied" ? s.sDenied : sync.why === "offline" || sync.why === "timeout" ? s.sOffline : s.sError) : "";
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [confirm, setConfirm] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const lv = levelFor(game.xp);
  const mastered = bank.questions.filter((q) => isMastered(state, q.id)).length;
  const tierIdx = tierFor(game.xp);
  const nx = nextTier(game.xp);
  const now = new Date();
  const streak = dayStreak(game, now);
  const fire = streak >= 7;
  const bestDays = streakState(state, now).best;
  const seen = Object.values(state.ans).reduce((t, a) => [t[0] + a[0], t[1] + a[1]], [0, 0]);
  const acc = seen[0] + seen[1] ? Math.round((seen[0] * 100) / (seen[0] + seen[1])) : 0;
  const passed = state.sims.filter((m) => m.p || m.e <= 3).length;
  const grid = activityGrid(state.act, now, 12);
  const cells = grid.flat().filter((c): c is NonNullable<typeof c> => !!c);
  const activeDays = cells.filter((c) => c.n > 0).length, answers = cells.reduce((t, c) => t + c.n, 0);
  const weak = Object.entries(bank.topics)
    .map(([id, name]) => ({ id, name, pct: topicStats(state, bank.questions.filter((q) => q.topic === id).map((q) => q.id)).pct }))
    .filter((t): t is { id: string; name: string; pct: number } => t.pct !== null)
    .sort((a, b) => a.pct - b.pct).slice(0, 5);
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
  const wipe = () => { if (acct === "in") void deleteCloudProgress(); update(() => ({ ...emptyState(), lang: state.lang })); setConfirm(false); go("today"); };

  return (
    <>
      <header><h1 className="h1">{s.title}</h1><p className="muted">{s.sub}</p></header>
      <div className="cols">
        <div className="me-stack">
          <section className="card me-stack" aria-label={s.level}>
            <div className="me-lvl">
              <span className="me-aleta"><Aleta size={84} /></span>
              <div>
                <b style={{ display: "block", fontSize: 20 }}>{game.alias || s.alias}</b>
                <b style={{ display: "block" }}>{s.level} {lv.n}: {s.levels[lv.n]}</b>
                <span className="small muted">{lv.to === null ? `${fill(s.lvlXp, { xp: game.xp })}. ${s.max}` : `${fill(s.lvlXp, { xp: game.xp })} · ${fill(s.toNext, { n: lv.to - game.xp, name: s.levels[lv.n + 1] })}`}</span>
              </div>
            </div>
            <div className="me-bar" role="progressbar" aria-label={s.level} aria-valuenow={lv.pct} aria-valuemin={0} aria-valuemax={100}><div style={{ width: `${lv.pct}%` }} /></div>
            <div className="me-tiles">
              <a href="#/streak" className={`me-tile${fire ? " me-fire" : ""}`} style={{ color: "inherit", textDecoration: "none" }}>
                <span className="me-ti">{fire ? <Flame size={26} /> : <Icon name="racha" size={26} />}</span>
                <b>{streak}</b><span className="small">{fire ? s.onFire : s.streakNow}</span>
              </a>
              <a href="#/streak" className="me-tile" style={{ color: "inherit", textDecoration: "none" }}><span className="me-ti"><Icon name="racha" size={26} /></span><b>{bestDays}</b><span className="small">{s.bestStreak}</span></a>
              <div className="me-tile"><span className="me-ti"><Icon name="xp" size={26} /></span><b>{game.xp}</b><span className="small">{s.totalXp}</span></div>
              <div className="me-tile"><span className="me-ti"><Icon name="check" size={26} /></span><b>{mastered}</b><span className="small">{fill(s.mastered, { t: bank.questions.length })}</span></div>
              <div className="me-tile"><span className="me-ti"><Icon name="examen" size={26} /></span><b>{passed}</b><span className="small">{s.passed}</span></div>
              <div className="me-tile"><span className="me-ti"><Icon name="target" size={26} /></span><b>{acc} %</b><span className="small">{s.acc}</span></div>
            </div>
          </section>
          <a href="#/shop" className="card me-leaguelink me-shoplink">
            <span className="l"><Gem size={36} />
              <span><b style={{ display: "block" }}>{s.shop}</b><span className="small muted">{s.shopSub}</span></span></span>
            <span className="gem-n">{fill(s.gems, { n: gemsOf(state) })}</span>
          </a>
          <section className="card me-stack" aria-labelledby="me-cal">
            <h2 id="me-cal" style={{ fontSize: 18 }}>{s.cal}</h2>
            <div className="me-heat" role="img" aria-label={fill(s.calSum, { d: activeDays, n: answers })}>
              {grid.map((col, i) => (
                <div key={i} className="me-col">
                  {col.map((c, j) => <span key={j} className={`me-cell${c ? ` l${c.level}` : " none"}`} title={c ? fill(s.calDay, { n: c.n, d: c.key }) : undefined} />)}
                </div>
              ))}
            </div>
            <div className="me-legend small muted" aria-hidden>
              <span>{s.calLess}</span>{[0, 1, 2, 3, 4].map((l) => <span key={l} className={`me-cell l${l}`} />)}<span>{s.calMore}</span>
            </div>
            <p className="small muted">{fill(s.calSum, { d: activeDays, n: answers })}</p>
          </section>
          <section className="card me-stack" aria-labelledby="me-weak">
            <h2 id="me-weak" style={{ fontSize: 18 }}>{s.weak}</h2>
            {weak.length === 0 ? <p className="small muted">{s.weakNone}</p> : (
              <ul className="me-weak">
                {weak.map((t) => (
                  <li key={t.id}>
                    <span className="me-wrow"><span>{t.name}</span><b>{t.pct} %</b></span>
                    <div className="me-wbar" role="progressbar" aria-label={t.name} aria-valuenow={t.pct} aria-valuemin={0} aria-valuemax={100}><div style={{ width: `${t.pct}%` }} /></div>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <a href="#/league" className="card me-leaguelink">
            <span className="l"><Shield tier={tierIdx} size={36} />
              <span><b style={{ display: "block" }}>{fill(s.league, { t: TIERS[tierIdx][lang] })}</b><span className="small muted">{nx ? fill(s.tierNext, { n: nx.need, t: TIERS[nx.tier][lang] }) : s.topTier}</span></span></span>
            <span style={{ fontWeight: 600, color: "var(--t-link, #0A5AB4)" }}>{s.see}</span>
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
          <section className="card me-stack" aria-labelledby="me-acct">
            <h2 id="me-acct" style={{ fontSize: 18 }}>{s.acct}</h2>
            <p className="small muted">{acct === "in" ? s.acctIn : s.acctOut}</p>
            {acct === "in"
              ? <button type="button" className="btn btn-s" disabled={sync.st === "busy"} onClick={() => void syncNow(update)}>{s.syncNow}</button>
              : <button type="button" className="btn btn-p" disabled={acct === "busy"} onClick={doSignIn}>{s.signIn}</button>}
            {(acct === "in" ? syncMsg : acctMsg) && <p className="small" role="status">{acct === "in" ? syncMsg : acctMsg}</p>}
          </section>
          <section className="card me-stack" aria-labelledby="me-set">
            <h2 id="me-set" style={{ fontSize: 18 }}>{s.settings}</h2>
            <ul className="me-set">
              <li><b>{s.lang}</b>
                <span className="me-seg">
                  <button type="button" aria-pressed={lang === "es"} onClick={() => setLang("es")}>Español</button>
                  <button type="button" aria-pressed={lang === "en"} onClick={() => setLang("en")}>English</button>
                </span></li>
              <li><b>{s.theme}</b>
                <span className="me-seg">
                  {(["auto", "light", "dark"] as const).map((t) => (
                    <button key={t} type="button" aria-pressed={theme === t} onClick={() => setTheme(t)}>{t === "auto" ? s.tAuto : t === "light" ? s.tLight : s.tDark}</button>
                  ))}
                </span></li>
              <li><b>{s.sound}</b>
                <span className="me-seg">
                  <button type="button" aria-pressed={snd.on} onClick={() => { setSfx({ on: true }); play("correct"); }}>{s.soundOn}</button>
                  <button type="button" aria-pressed={!snd.on} onClick={() => setSfx({ on: false })}>{s.soundOff}</button>
                </span>
                <span className="me-vol">
                  <label htmlFor="me-vol" className="small">{s.volume}</label>
                  <input id="me-vol" type="range" min={0} max={100} step={5} value={Math.round(snd.vol * 100)} disabled={!snd.on}
                    aria-valuetext={`${Math.round(snd.vol * 100)}%`}
                    onChange={(e) => setSfx({ vol: +e.target.value / 100 })} onPointerUp={() => play("correct")} onKeyUp={() => play("pick")} />
                  <span className="small muted me-vol-n">{Math.round(snd.vol * 100)}%</span>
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
