// App state: the saved State (same localStorage key as v1), the language and the current route.
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { signedBefore, syncNow } from "./online";
import { STORAGE_KEY, parseSave, serialize } from "../engine/storage";
import { newGame } from "../engine/game";
import type { GameState, Question, State } from "../engine/types";
import { LangContext, type Lang } from "../i18n";
import es from "../content/questions.es.json";
import en from "../content/questions.en.json";

type Bank = { topics: Record<string, string>; questions: Question[] };
const BANKS: Record<Lang, Bank> = { es: es as Bank, en: en as Bank };

/** Routes: tabs, plus full-screen flows. session/<kind>[/<arg>], mock, onboarding, league-result. */
export type Route = string;
const readRoute = () => (typeof location !== "undefined" ? location.hash.replace(/^#\/?/, "") : "") || "today";

interface Store {
  state: State;
  game: GameState;
  lang: Lang;
  bank: Bank;
  route: Route;
  go: (r: Route) => void;
  /** Replace the state with a function of the old one; saves immediately. */
  update: (f: (s: State) => State) => void;
  setLang: (l: Lang) => void;
}
const Ctx = createContext<Store | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>(() => parseSave(typeof localStorage !== "undefined" ? localStorage.getItem(STORAGE_KEY) : null));
  const [route, setRoute] = useState<Route>(readRoute);
  useEffect(() => {
    const on = () => { setRoute(readRoute()); window.scrollTo(0, 0); };
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, []);
  const update = useCallback((f: (s: State) => State) => {
    setState((old) => {
      const next = { ...f(old), upd: Date.now() };
      try { localStorage.setItem(STORAGE_KEY, serialize(next)); } catch { /* private mode: keep in memory */ }
      return next;
    });
  }, []);
  // Signed in before (or just back from Google on a phone): bring this device and the account in step.
  useEffect(() => { if (signedBefore()) void syncNow(update); }, [update]);
  // Spanish first (owner decision); English only when chosen.
  const lang: Lang = state.lang ?? (typeof location !== "undefined" && location.pathname.startsWith("/carnet/en") ? "en" : "es");
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);
  const value = useMemo<Store>(() => ({
    state, game: state.g ?? newGame(), lang, bank: BANKS[lang], route,
    go: (r) => { location.hash = "#/" + r; },
    update, setLang: (l) => update((s) => ({ ...s, lang: l })),
  }), [state, lang, route, update]);
  return <Ctx.Provider value={value}><LangContext.Provider value={lang}>{children}</LangContext.Provider></Ctx.Provider>;
}

export function useApp(): Store {
  const s = useContext(Ctx);
  if (!s) throw new Error("useApp outside AppProvider");
  return s;
}
