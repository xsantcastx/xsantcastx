import { useApp } from "../app/store";
import { useStrings } from "../i18n";
import { Aleta, Shield, TIERS } from "../art/Art";
import { GROUP_SIZE } from "../engine/league";
import "./LeagueResult.css";

const S = {
  es: {
    eyebrow: "Liga de la semana pasada", up: "Subes a la liga {t}", stay: "Sigues en la liga {t}", down: "Bajas a la liga {t}",
    sum: "Terminaste en el puesto {p} de {n} con {xp} XP.", sumUp: "Esta semana compites con gente que practica un poco más.",
    sumStay: "Una semana más para intentarlo. Cada paso de hoy suma.", sumDown: "No pasa nada: aquí tienes un grupo más tranquilo para recuperar ritmo.",
    place: "puesto", xp: "XP", cta: "Ver mi nuevo grupo", back: "Volver a Hoy", from: "Antes", to: "Ahora", none: "Todavía no hay resultado.", league: "Ir a la liga",
  },
  en: {
    eyebrow: "Last week's league", up: "You move up to {t} league", stay: "You stay in {t} league", down: "You move down to {t} league",
    sum: "You finished place {p} of {n} with {xp} XP.", sumUp: "This week you compete with people who practise a little more.",
    sumStay: "One more week to try. Every step today counts.", sumDown: "No worries: a calmer group to get your rhythm back.",
    place: "place", xp: "XP", cta: "See my new group", back: "Back to Today", from: "Before", to: "Now", none: "No result yet.", league: "Go to the league",
  },
};
const fill = (t: string, v: Record<string, string | number>) => t.replace(/\{(\w+)\}/g, (_, k) => String(v[k]));

export default function LeagueResult() {
  const { state, lang, update, go } = useApp();
  const s = useStrings(S);
  const last = state.lg?.last;
  if (!last) {
    return <div className="lr"><p className="muted">{s.none}</p><button type="button" className="btn btn-p" onClick={() => go("league")}>{s.league}</button></div>;
  }
  const dir = last.to > last.from ? "up" : last.to < last.from ? "down" : "stay";
  const nt = TIERS[last.to], ot = TIERS[last.from];
  const finish = (r: string) => {
    update((x) => (x.lg?.last ? { ...x, lg: { ...x.lg, last: { ...x.lg.last, seen: 1 } } } : x));
    go(r);
  };
  return (
    <div className="lr">
      <span className="eyebrow">{s.eyebrow}</span>
      <div className="lr-mascot"><Aleta size={110} mood={dir === "up" ? "cheer" : dir === "down" ? "sad" : "happy"} /></div>
      <div className="lr-tiers">
        {dir !== "stay" && (<><span className="lr-old"><Shield tier={last.from} size={22} />{ot[lang]}</span><span className="lr-line" aria-hidden="true" /></>)}
        <span className="lr-new" style={{ background: nt.c }}><Shield tier={last.to} size={30} />{nt[lang]}</span>
      </div>
      <h1 className="h1">{fill(s[dir], { t: nt[lang] })}</h1>
      <p className="muted">{fill(s.sum, { p: last.pos, n: GROUP_SIZE, xp: last.xp })} {dir === "up" ? s.sumUp : dir === "down" ? s.sumDown : s.sumStay}</p>
      <div className="card lr-stats">
        <div><b>{lang === "es" ? `${last.pos}.º` : `#${last.pos}`}</b><span className="small muted">{s.place}</span></div>
        <div><b>{last.xp}</b><span className="small muted">{s.xp}</span></div>
      </div>
      <button type="button" className="btn btn-p" onClick={() => finish("league")}>{s.cta}</button>
      <button type="button" className="btn btn-g" style={{ alignSelf: "center", width: "auto" }} onClick={() => finish("today")}>{s.back}</button>
    </div>
  );
}
