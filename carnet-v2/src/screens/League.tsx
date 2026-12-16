import { useEffect, useMemo, useState } from "react";
import { useApp } from "../app/store";
import { useStrings } from "../i18n";
import { Shield, TIERS } from "../art/Art";
import { awardPromotion } from "../engine/gems";
import { DEMOTE, GROUP_SIZE, PROMOTE, DIAMOND_GOAL, TOP_TIER, pendingResult, settle, standing, weekStart } from "../engine/league";
import "./League.css";

const S = {
  es: {
    ladder: "Ligas, de la más baja a la más alta", rank: "Clasificación de tu grupo", league: "Liga",
    week: "Semana del {a} al {b}", ends: "Acaba el domingo a las 23:59.", left: "Quedan {d} días y {h} horas.", leftH: "Quedan {h} horas.",
    upLine: "Zona de ascenso arriba de esta línea", down: "Zona de descenso", goalLine: "Meta: top {n} arriba de esta línea", xp: "XP", you: "(tú)",
    mine: "Tu semana", place: "Puesto {p} de {n}", gap: "Te faltan {n} XP para el puesto {p}.", first: "Vas el primero.",
    zoneUp: "Ahora subirías de liga.", zoneDown: "Ahora bajarías de liga.", zoneStay: "Ahora te quedarías en esta liga.",
    zoneGoal: "Ahora estás en la meta del top {n}.", today: "Ir al paso de hoy",
    how: "Cómo funciona", r1: "Cada lunes empiezas con 19 rivales de tu liga. Ganas XP al practicar.",
    r2: "Los {u} primeros suben de liga y los {d} últimos bajan.", r3: "En Hierro no se baja. En Diamante no se sube: la meta es el top {n}.",
    r4: "Los rivales de esta versión son simulados. Compites contra tu propio ritmo.",
    alias: "Tu apodo", change: "Cambiar apodo", save: "Guardar", cancel: "Cancelar", len: "Entre 3 y 20 caracteres.", def: "Sin apodo",
  },
  en: {
    ladder: "Leagues, lowest to highest", rank: "Your group's ranking", league: "League",
    week: "Week of {a} to {b}", ends: "Ends Sunday at 23:59.", left: "{d} days and {h} hours left.", leftH: "{h} hours left.",
    upLine: "Promotion zone above this line", down: "Relegation zone", goalLine: "Goal: top {n} above this line", xp: "XP", you: "(you)",
    mine: "Your week", place: "Place {p} of {n}", gap: "You need {n} XP to reach place {p}.", first: "You are in first place.",
    zoneUp: "You would move up right now.", zoneDown: "You would move down right now.", zoneStay: "You would stay in this league right now.",
    zoneGoal: "You are in the top {n} goal right now.", today: "Go to today's step",
    how: "How it works", r1: "Every Monday you start with 19 rivals in your league. You earn XP by practising.",
    r2: "The top {u} move up a league and the bottom {d} move down.", r3: "Iron never moves down. Diamond never moves up: the goal is the top {n}.",
    r4: "Rivals in this version are simulated. You compete against your own pace.",
    alias: "Your nickname", change: "Change nickname", save: "Save", cancel: "Cancel", len: "Between 3 and 20 characters.", def: "No nickname",
  },
};
const fill = (t: string, v: Record<string, string | number>) => t.replace(/\{(\w+)\}/g, (_, k) => String(v[k]));

export default function League() {
  const { state, lang, update, go } = useApp();
  const s = useStrings(S);
  const [now] = useState(() => new Date());
  // Settle a finished week once on mount; send the learner to the result if there is one.
  useEffect(() => {
    let next = settle(state, new Date());
    // A promotion earns gems once, when the week is settled.
    const l = next.lg?.last;
    if (l && l !== state.lg?.last && l.to > l.from) next = awardPromotion(next);
    if (next !== state) update(() => next);
    if (pendingResult(next)) go("league-result");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const st = useMemo(() => standing(state, now), [state, now]);
  const tierName = (i: number) => TIERS[i][lang];
  const fmt = (d: Date) => d.toLocaleDateString(lang, { day: "numeric", month: "long" });
  const start = weekStart(now);
  const sunday = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6);
  const ms = Math.max(0, st.endsAt.getTime() - now.getTime());
  const days = Math.floor(ms / 864e5), hours = Math.floor((ms % 864e5) / 36e5);
  const top = st.tier === TOP_TIER;
  const demotable = st.tier > 0;
  const zoneText = st.zone === "down" ? s.zoneDown : st.zone === "up" ? (top ? fill(s.zoneGoal, { n: DIAMOND_GOAL }) : s.zoneUp) : s.zoneStay;
  const promoLine = top ? DIAMOND_GOAL : PROMOTE;
  const lastKeep = GROUP_SIZE - DEMOTE;

  return (
    <>
      <header className="lg-head">
        <span className="eyebrow">{fill(s.week, { a: fmt(start), b: fmt(sunday) })}</span>
        <h1 className="h1">{s.league} {tierName(st.tier)}</h1>
        <p className="muted">{s.ends} {days > 0 ? fill(s.left, { d: days, h: hours }) : fill(s.leftH, { h: hours })}</p>
      </header>
      <ol className="lg-ladder" aria-label={s.ladder}>
        {TIERS.map((t, i) => (
          <li key={t.id} className={`lg-chip ${i < st.tier ? "past" : i === st.tier ? "now" : "next"}`}
            style={i === st.tier ? { background: t.c, borderColor: t.c } : undefined} aria-current={i === st.tier ? "step" : undefined}>
            <Shield tier={i} size={20} />{t[lang]}
          </li>
        ))}
      </ol>
      <div className="cols">
        <ol className="lg-rank" aria-label={s.rank}>
          {st.rows.flatMap((r, i) => {
            const p = i + 1;
            const out = [];
            const zUp = p <= promoLine;
            const zDown = demotable && p > lastKeep;
            if (p === promoLine + 1) out.push(<li key="zu" className="lg-zone up" aria-hidden="true">{top ? fill(s.goalLine, { n: DIAMOND_GOAL }) : s.upLine}</li>);
            if (zDown && p === lastKeep + 1) out.push(<li key="zd" className="lg-zone down" aria-hidden="true">{s.down}</li>);
            out.push(
              <li key={p} className="lg-row" aria-current={r.me ? "true" : undefined}>
                <span className={`lg-pos ${zUp ? "up" : zDown ? "down" : ""}`}>{p}</span>
                <span className="lg-name">{r.alias}{r.me ? ` ${s.you}` : ""}</span>
                <span className="lg-xp">{r.xp} {s.xp}</span>
              </li>,
            );
            return out;
          })}
        </ol>
        <div className="lg-side">
          <section className="card lg-stack" aria-labelledby="lg-mine">
            <h2 id="lg-mine" className="eyebrow">{s.mine}</h2>
            <p className="lg-big">{fill(s.place, { p: st.pos, n: GROUP_SIZE })}</p>
            <p className="muted">{st.pos === 1 ? s.first : fill(s.gap, { n: st.gapUp, p: st.pos - 1 })}</p>
            <p className="small">{zoneText}</p>
            <button type="button" className="btn btn-p" onClick={() => go("today")}>{s.today}</button>
          </section>
          <section className="card lg-stack" aria-labelledby="lg-how">
            <h2 id="lg-how" style={{ fontSize: 18 }}>{s.how}</h2>
            <ul className="lg-rules small">
              <li>{s.r1}</li>
              <li>{fill(s.r2, { u: PROMOTE, d: DEMOTE })}</li>
              <li>{fill(s.r3, { n: DIAMOND_GOAL })}</li>
              <li>{s.r4}</li>
            </ul>
          </section>
          <AliasCard s={s} alias={state.g?.alias} save={(a) => update((x) => ({ ...x, g: { ...(x.g ?? { xp: 0, combo: 0, best: 0, day: null, days: 0, b: {} }), alias: a } }))} />
        </div>
      </div>
    </>
  );
}

function AliasCard({ s, alias, save }: { s: (typeof S)["es"]; alias?: string; save: (a: string) => void }) {
  const [edit, setEdit] = useState(false);
  const [val, setVal] = useState(alias ?? "");
  const [bad, setBad] = useState(false);
  const commit = () => {
    const v = val.trim();
    if (v.length < 3 || v.length > 20) return setBad(true);
    save(v); setEdit(false); setBad(false);
  };
  return (
    <section className="card lg-stack" aria-label={s.alias}>
      {edit ? (
        <form className="lg-stack" onSubmit={(e) => { e.preventDefault(); commit(); }}>
          <label className="eyebrow" htmlFor="lg-alias">{s.alias}</label>
          <div className="lg-alias">
            <input id="lg-alias" value={val} maxLength={20} autoFocus onChange={(e) => { setVal(e.target.value); setBad(false); }} aria-invalid={bad} aria-describedby={bad ? "lg-err" : undefined} />
            <button type="submit" className="btn btn-p" style={{ minHeight: 44, padding: "0 16px" }}>{s.save}</button>
            <button type="button" className="btn btn-g" onClick={() => { setEdit(false); setBad(false); }}>{s.cancel}</button>
          </div>
          {bad && <p id="lg-err" className="lg-err small" role="alert">{s.len}</p>}
        </form>
      ) : (
        <div className="lg-alias">
          <span className="eyebrow">{s.alias}</span>
          <b style={{ flex: 1 }}>{alias || s.def}</b>
          <button type="button" className="btn btn-g" onClick={() => { setVal(alias ?? ""); setEdit(true); }}>{s.change}</button>
        </div>
      )}
    </section>
  );
}
