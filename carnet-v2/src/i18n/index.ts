// All interface text lives here, keyed, so Spanish and English can't drift apart.
// Spanish is the source; English must have every key (enforced by the type).
export type Lang = "es" | "en";

const es = {
  "app.name": "Teórico DGT",
  "tab.today": "Hoy",
  "tab.practice": "Practicar",
  "tab.exam": "Examen",
  "tab.me": "Yo",
  "nav.main": "Navegación principal",
  "q.progress": "Pregunta {n} de {total}",
  "q.options": "Respuestas",
  "q.correct": "Correcta",
  "q.yourWrong": "Tu respuesta, incorrecta",
  "q.yourRight": "Tu respuesta, correcta",
  "q.check": "Comprobar",
  "q.next": "Siguiente",
  "q.finish": "Ver resultado",
  "x.right": "¡Correcto!",
  "x.wrong": "No era esa",
  "x.tip": "Truco",
  "ready.question": "¿Listo para el examen?",
  "ready.yes": "¡Listo!",
  "ready.almost": "Casi listo",
  "ready.no": "Aún no",
  "ready.goal": "Meta: 5 simulacros aprobados seguidos",
  "ready.streak": "{n} de 5 aprobados seguidos",
  "ready.mock": "Simulacro {n}: {e} fallos",
  "ready.mockEmpty": "Simulacro sin hacer",
  "topic.mastered": "{n} de {total} dominadas",
  "topic.accuracy": "{pct} % de aciertos",
  "topic.noData": "Sin empezar",
  "topic.weak": "A reforzar",
  "stat.days": "días seguidos",
  "stat.combo": "aciertos seguidos",
  "stat.best": "mejor racha",
  "sign": "Señal",
  "btn.start": "Empezar sesión de hoy",
  "btn.mock": "Hacer simulacro",
  "btn.review": "Repasar fallos",
  "btn.delete": "Borrar progreso",
  "btn.loading": "Cargando…",
} as const;

export type Key = keyof typeof es;

const en: Record<Key, string> = {
  "app.name": "DGT theory test",
  "tab.today": "Today",
  "tab.practice": "Practice",
  "tab.exam": "Exam",
  "tab.me": "Me",
  "nav.main": "Main navigation",
  "q.progress": "Question {n} of {total}",
  "q.options": "Answers",
  "q.correct": "Correct answer",
  "q.yourWrong": "Your answer, wrong",
  "q.yourRight": "Your answer, correct",
  "q.check": "Check",
  "q.next": "Next",
  "q.finish": "See result",
  "x.right": "Correct!",
  "x.wrong": "Not that one",
  "x.tip": "Trick",
  "ready.question": "Ready for the exam?",
  "ready.yes": "Ready!",
  "ready.almost": "Almost ready",
  "ready.no": "Not yet",
  "ready.goal": "Goal: pass 5 mock exams in a row",
  "ready.streak": "{n} of 5 passed in a row",
  "ready.mock": "Mock exam {n}: {e} mistakes",
  "ready.mockEmpty": "Mock exam not taken",
  "topic.mastered": "{n} of {total} mastered",
  "topic.accuracy": "{pct}% correct",
  "topic.noData": "Not started",
  "topic.weak": "Needs work",
  "stat.days": "days in a row",
  "stat.combo": "correct in a row",
  "stat.best": "best streak",
  "sign": "Sign",
  "btn.start": "Start today's session",
  "btn.mock": "Take a mock exam",
  "btn.review": "Review mistakes",
  "btn.delete": "Delete progress",
  "btn.loading": "Loading…",
};

const tables: Record<Lang, Record<Key, string>> = { es, en };

export function translate(lang: Lang, key: Key, vars?: Record<string, string | number>) {
  let s = tables[lang][key];
  for (const [k, v] of Object.entries(vars ?? {})) s = s.replaceAll(`{${k}}`, String(v));
  return s;
}

import { createContext, useContext } from "react";
export const LangContext = createContext<Lang>("es");
export function useT() {
  const lang = useContext(LangContext);
  return (key: Key, vars?: Record<string, string | number>) => translate(lang, key, vars);
}

/** Per-screen strings: each screen keeps its own { es, en } table next to it. */
export function useStrings<T>(dict: { es: T; en: T }): T {
  return dict[useContext(LangContext)];
}
