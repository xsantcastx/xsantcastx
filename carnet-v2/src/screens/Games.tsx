// Juegos: the mini-game hub (inside Practicar).
import { useApp } from "../app/store";
import { useStrings } from "../i18n";
import { SignSvg } from "./quiz/SignArt";
import "./games.css";

const S = {
  es: { back: "Practicar", title: "Juegos", sub: "Partidas de 60 segundos para aprender las señales jugando. Suman XP para tu racha y tu liga.", best: "Récord: {n}", none: "Sin jugar",
    senal: "Señal exprés", senalD: "Ves una señal y eliges su nombre. ¿Cuántas aciertas en un minuto?", grupo: "Clasifica la señal", grupoD: "Peligro, prohibición, obligación o indicación: toca la familia lo más rápido que puedas." },
  en: { back: "Practice", title: "Games", sub: "60-second rounds to learn road signs by playing. They earn XP for your streak and league.", best: "Record: {n}", none: "Not played",
    senal: "Sign rush", senalD: "See a sign, pick its name. How many can you get in a minute?", grupo: "Sort the sign", grupoD: "Danger, prohibition, mandatory or information: tap the family as fast as you can." },
};

export default function Games() {
  const { state } = useApp();
  const s = useStrings(S);
  const games = [
    { id: "senal", t: s.senal, d: s.senalD, art: <SignSvg kind="ceda" size={64} name="" /> },
    { id: "grupo", t: s.grupo, d: s.grupoD, art: <SignSvg kind="noentry" size={64} name="" /> },
  ];
  return (
    <>
      <a href="#/practice" className="small" style={{ color: "var(--t-link, #0A5AB4)", fontWeight: 600 }}>{s.back}</a>
      <div>
        <h1 className="h1">{s.title}</h1>
        <p className="muted">{s.sub}</p>
      </div>
      <div className="grid2">
        {games.map((g) => (
          <a key={g.id} href={`#/game/${g.id}`} className="card gm-card">
            <span className="gm-card-art" aria-hidden>{g.art}</span>
            <span><b>{g.t}</b><span className="small muted" style={{ display: "block" }}>{g.d}</span>
              <span className="small gm-card-best">{state.mg?.[g.id] ? s.best.replace("{n}", String(state.mg[g.id])) : s.none}</span></span>
          </a>
        ))}
      </div>
    </>
  );
}
