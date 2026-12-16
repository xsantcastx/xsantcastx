// First run: language, exam date, how it works. Three short steps.
import { useState } from "react";
import { useApp } from "../app/store";
import { Aleta, Icon } from "../art/Art";
import { isMastered } from "../engine/srs";
import { useStrings } from "../i18n";
import "./Onboarding.css";

const S = {
  es: {
    brand: "Teórico DGT", pitch: "Aprueba el teórico del permiso B, diez minutos al día.",
    side1: "Practica cada día", side1b: "Una sesión corta: primero tus fallos, luego preguntas nuevas.",
    side2: "Haz simulacros reales", side2b: "30 preguntas, 30 minutos, máximo 3 fallos. Como el examen.",
    side3: "Te avisamos cuando estés listo", side3b: "Cinco simulacros aprobados seguidos y pides cita.",
    back: "Atrás", step: "Paso {n} de 3", next: "Continuar", start: "Empezar",
    welcome: "Hola, soy Aleta", welcomeSub: "Te acompaño hasta el examen teórico del permiso B. ¿En qué idioma prefieres practicar?", lang: "Idioma",
    dateQ: "¿Ya tienes fecha para el examen?", dateSub: "Así calculamos cuántas preguntas te toca cada día para llegar a tiempo.", dateGroup: "Fecha del examen",
    yes: "Sí, ya tengo fecha", no: "Todavía no", dateLabel: "Fecha del examen", later: "Prefiero decidirlo luego",
    perDay: "Con el examen el {date} te tocan {n} preguntas al día.", perDayB: "Puedes cambiarlo cuando quieras en Yo.", pastDate: "Elige una fecha a partir de mañana.",
    howTitle: "Así funciona", howSub: "Tres ideas y ya puedes empezar.",
    how1: "Tu camino diario", how1b: "Cada día tienes el siguiente paso en Hoy: una lección corta de un tema.",
    how2: "Simulacros", how2b: "Como el examen real: 30 preguntas, 30 minutos y 3 fallos como máximo.",
    how3: "5 aprobados seguidos = listo", how3b: "Cuando apruebes cinco simulacros seguidos, estás listo para pedir cita.",
  },
  en: {
    brand: "DGT theory test", pitch: "Pass the Spanish licence B theory test, ten minutes a day.",
    side1: "Practise every day", side1b: "A short session: your mistakes first, then new questions.",
    side2: "Take real mock exams", side2b: "30 questions, 30 minutes, 3 mistakes at most. Just like the exam.",
    side3: "We tell you when you are ready", side3b: "Pass five mock exams in a row and book your test.",
    back: "Back", step: "Step {n} of 3", next: "Continue", start: "Start",
    welcome: "Hi, I am Aleta", welcomeSub: "I will guide you to the licence B theory test. Which language do you prefer to practise in?", lang: "Language",
    dateQ: "Do you have an exam date yet?", dateSub: "We use it to work out how many questions you need each day to be on time.", dateGroup: "Exam date",
    yes: "Yes, I have a date", no: "Not yet", dateLabel: "Exam date", later: "I would rather decide later",
    perDay: "With the exam on {date} you need {n} questions a day.", perDayB: "You can change it any time in Me.", pastDate: "Pick a date from tomorrow on.",
    howTitle: "How it works", howSub: "Three ideas and you can start.",
    how1: "Your daily path", how1b: "Every day the next step is waiting in Today: a short lesson on one topic.",
    how2: "Mock exams", how2b: "Like the real one: 30 questions, 30 minutes and 3 mistakes at most.",
    how3: "5 passed in a row = ready", how3b: "Pass five mock exams in a row and you are ready to book your test.",
  },
};

const TOTAL = 3;
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const fill = (t: string, v: Record<string, string | number>) => Object.entries(v).reduce((a, [k, x]) => a.replaceAll(`{${k}}`, String(x)), t);

export default function Onboarding() {
  const { state, lang, bank, update, go, setLang } = useApp();
  const s = useStrings(S);
  const [step, setStep] = useState(1);
  const [hasDate, setHasDate] = useState(!!state.exam);
  const [date, setDate] = useState(state.exam ?? "");

  const tomorrow = new Date(Date.now() + 864e5);
  const valid = hasDate && date >= iso(tomorrow);
  const days = valid ? Math.max(1, Math.round((new Date(date + "T00:00").getTime() - new Date(iso(new Date()) + "T00:00").getTime()) / 864e5)) : 0;
  const remaining = bank.questions.filter((q) => !isMastered(state, q.id)).length;
  const perDay = days ? Math.ceil(remaining / days) : 0;
  const dateText = valid ? new Date(date + "T00:00").toLocaleDateString(lang, { day: "numeric", month: "long" }) : "";

  const finish = (exam: string | null) => {
    update((st) => ({ ...st, onb: 1, exam }));
    go("today");
  };
  const next = () => (step < TOTAL ? setStep(step + 1) : finish(valid ? date : null));
  const canNext = step !== 2 || !hasDate || valid;

  const side = [[s.side1, s.side1b], [s.side2, s.side2b], [s.side3, s.side3b]];
  return (
    <div className="onb">
      <aside className="onb__side">
        <div className="onb__brand"><span>{s.brand}</span><i /></div>
        <h2>{s.pitch}</h2>
        <ol>
          {side.map(([t, d], i) => (
            <li key={i}><span className={`onb__num${i === 0 ? " onb__num--on" : ""}`}>{i + 1}</span><span><b>{t}</b><span>{d}</span></span></li>
          ))}
        </ol>
      </aside>

      <div className="onb__main">
        <div className="onb__top">
          {step > 1 ? <button type="button" className="btn btn-g" onClick={() => setStep(step - 1)}>{s.back}</button> : <span />}
          <span className="small muted">{fill(s.step, { n: step })}</span>
        </div>
        <div className="onb__bar" role="progressbar" aria-label={fill(s.step, { n: step })} aria-valuenow={Math.round((step * 100) / TOTAL)} aria-valuemin={0} aria-valuemax={100}>
          <div style={{ width: `${(step * 100) / TOTAL}%` }} />
        </div>

        {step === 1 && (
          <section className="onb__body">
            <Aleta size={140} mood="happy" />
            <h1 className="h1">{s.welcome}</h1>
            <p className="muted">{s.welcomeSub}</p>
            <div role="radiogroup" aria-label={s.lang} className="onb__choices">
              {(["es", "en"] as const).map((l) => (
                <button key={l} type="button" role="radio" aria-checked={lang === l} className="onb__choice" onClick={() => setLang(l)}>
                  <span className="onb__radio" /><b>{l === "es" ? "Español" : "English"}</b>
                </button>
              ))}
            </div>
          </section>
        )}

        {step === 2 && (
          <section className="onb__body">
            <h1 className="h1">{s.dateQ}</h1>
            <p className="muted">{s.dateSub}</p>
            <div role="radiogroup" aria-label={s.dateGroup} className="onb__choices">
              <div className="onb__choice onb__choice--open" data-on={hasDate}>
                <button type="button" role="radio" aria-checked={hasDate} className="onb__pick" onClick={() => setHasDate(true)}>
                  <span className="onb__radio" /><b>{s.yes}</b>
                </button>
                {hasDate && (
                  <label className="onb__field">{s.dateLabel}
                    <input type="date" value={date} min={iso(tomorrow)} onChange={(e) => setDate(e.target.value)} />
                  </label>
                )}
              </div>
              <button type="button" role="radio" aria-checked={!hasDate} className="onb__choice" onClick={() => setHasDate(false)}>
                <span className="onb__radio" /><b>{s.no}</b>
              </button>
            </div>
            {hasDate && date && !valid && <p className="onb__note small" role="alert">{s.pastDate}</p>}
            {valid && <p className="onb__note small" aria-live="polite">{fill(s.perDay, { date: dateText, n: perDay })} {s.perDayB}</p>}
          </section>
        )}

        {step === 3 && (
          <section className="onb__body">
            <h1 className="h1">{s.howTitle}</h1>
            <p className="muted">{s.howSub}</p>
            <ul className="onb__how">
              {([["hoy", s.how1, s.how1b], ["examen", s.how2, s.how2b], ["target", s.how3, s.how3b]] as const).map(([icon, t, d]) => (
                <li key={icon} className="card"><Icon name={icon} size={40} /><span><b>{t}</b><span className="muted">{d}</span></span></li>
              ))}
            </ul>
          </section>
        )}

        <div className="onb__foot">
          <button type="button" className="btn btn-p" disabled={!canNext} onClick={next}>{step === TOTAL ? s.start : s.next}</button>
          {step === 2 && <button type="button" className="btn btn-g" onClick={() => { setHasDate(false); setStep(3); }}>{s.later}</button>}
        </div>
      </div>
    </div>
  );
}
