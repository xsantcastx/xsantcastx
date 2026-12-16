import { useEffect } from "react";
import { useApp } from "../app/store";
import { play } from "../app/sfx";
import { useStrings } from "../i18n";
import { Aleta, Shield, TIERS } from "../art/Art";
import { awardPromotion, GEMS } from "../engine/gems";
import { markSeen, pendingResult } from "../engine/league";
import "./LeagueResult.css";

const S = {
  es: {
    eyebrow: "Nueva liga", up: "Subes a la liga {t}", sum: "Has pasado de {a} a {b} con {xp} XP en total.", gems: "+{n} gemas por subir de liga",
    cta: "Ver la liga", back: "Volver a Hoy", none: "No hay ninguna subida de liga pendiente.", league: "Ir a la liga", xp: "XP en total",
  },
  en: {
    eyebrow: "New league", up: "You move up to {t} league", sum: "You went from {a} to {b} with {xp} XP in total.", gems: "+{n} gems for moving up",
    cta: "See the league", back: "Back to Today", none: "There is no pending promotion.", league: "Go to the league", xp: "XP in total",
  },
};
const fill = (t: string, v: Record<string, string | number>) => t.replace(/\{(\w+)\}/g, (_, k) => String(v[k]));

export default function LeagueResult() {
  const { state, lang, update, go } = useApp();
  const s = useStrings(S);
  const p = pendingResult(state);
  const promoted = !!p;
  useEffect(() => { if (promoted) play("promo"); }, [promoted]);
  if (!p) {
    return <div className="lr"><p className="muted">{s.none}</p><button type="button" className="btn btn-p" onClick={() => go("league")}>{s.league}</button></div>;
  }
  const nt = TIERS[p.to], ot = TIERS[p.from];
  const xp = state.g?.xp ?? 0;
  // Gems once per new tier: the tier is marked seen in the same update, so a second tap pays nothing.
  const finish = (r: string) => {
    update((x) => (pendingResult(x) ? markSeen(awardPromotion(x), new Date()) : x));
    go(r);
  };
  return (
    <div className="lr">
      <span className="eyebrow">{s.eyebrow}</span>
      <div className="lr-mascot"><Aleta size={110} mood="cheer" /></div>
      <div className="lr-tiers">
        <span className="lr-old"><Shield tier={p.from} size={22} />{ot[lang]}</span><span className="lr-line" aria-hidden="true" />
        <span className="lr-new" style={{ background: nt.c }}><Shield tier={p.to} size={30} />{nt[lang]}</span>
      </div>
      <h1 className="h1">{fill(s.up, { t: nt[lang] })}</h1>
      <p className="muted">{fill(s.sum, { a: ot[lang], b: nt[lang], xp })}</p>
      <div className="card lr-stats">
        <div><b>{xp}</b><span className="small muted">{s.xp}</span></div>
        <div><b>{fill(s.gems, { n: GEMS.promotion })}</b></div>
      </div>
      <button type="button" className="btn btn-p" onClick={() => finish("league")}>{s.cta}</button>
      <button type="button" className="btn btn-g" style={{ alignSelf: "center", width: "auto" }} onClick={() => finish("today")}>{s.back}</button>
    </div>
  );
}
