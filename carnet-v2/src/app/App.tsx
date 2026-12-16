import { lazy, Suspense, type ReactElement } from "react";
import { AppProvider, useApp } from "./store";
import { Icon } from "../art/Art";
import type { IconName } from "../art/art";
import { useStrings } from "../i18n";
import Today from "../screens/Today";
import "./app.css";

// Tabs load eagerly only for Hoy; the rest are split so the first paint stays small.
const Practice = lazy(() => import("../screens/Practice"));
const Exam = lazy(() => import("../screens/Exam"));
const League = lazy(() => import("../screens/League"));
const Me = lazy(() => import("../screens/Me"));
const Session = lazy(() => import("../screens/Session"));
const Mock = lazy(() => import("../screens/Mock"));
const Onboarding = lazy(() => import("../screens/Onboarding"));
const LeagueResult = lazy(() => import("../screens/LeagueResult"));
const Dictionary = lazy(() => import("../screens/Dictionary"));
const Signs = lazy(() => import("../screens/Signs"));
const Shop = lazy(() => import("../screens/Shop"));
const Streak = lazy(() => import("../screens/Streak"));
const Summary = lazy(() => import("../screens/Summary"));
const Games = lazy(() => import("../screens/Games"));
const Game = lazy(() => import("../screens/Game"));

const TABS: { id: string; icon: IconName }[] = [
  { id: "today", icon: "hoy" }, { id: "practice", icon: "practicar" }, { id: "exam", icon: "examen" },
  { id: "league", icon: "liga" }, { id: "me", icon: "yo" },
];
const S = {
  es: { today: "Hoy", practice: "Practicar", exam: "Examen", league: "Liga", me: "Yo", nav: "Navegación principal", sub: "Permiso B", loading: "Cargando" },
  en: { today: "Today", practice: "Practice", exam: "Exam", league: "League", me: "Me", nav: "Main navigation", sub: "Licence B", loading: "Loading" },
};
type TabId = "today" | "practice" | "exam" | "league" | "me";

function Shell() {
  const { route, state, lang, setLang } = useApp();
  const s = useStrings(S);
  const [head, ...rest] = route.split("/");
  const arg = rest.join("/");
  // First run: onboarding before anything else (old v1 users with progress skip it).
  const fresh = !state.onb && Object.keys(state.ans).length === 0;
  const focus: Record<string, ReactElement> = {
    session: <Session kind={arg || "today"} />, mock: <Mock />, onboarding: <Onboarding />, "league-result": <LeagueResult />, game: <Game key={arg} id={arg === "grupo" ? "grupo" : "senal"} />,
  };
  if (fresh || focus[head]) {
    return <main className="focus"><Suspense fallback={<p className="loading">{s.loading}</p>}>{fresh ? <Onboarding /> : focus[head]}</Suspense></main>;
  }
  // Secondary pages live inside the shell and light up their parent tab.
  const pages: Record<string, [TabId, ReactElement]> = {
    dictionary: ["practice", <Dictionary q={arg} />], signs: ["practice", <Signs />], shop: ["me", <Shop />], streak: ["today", <Streak />], summary: ["today", <Summary unit={Number(arg) || 1} />], games: ["practice", <Games />],
  };
  const tab = (pages[head]?.[0] ?? (TABS.some((t) => t.id === head) ? head : "today")) as TabId;
  const screens: Record<TabId, ReactElement> = { today: <Today />, practice: <Practice />, exam: <Exam />, league: <League />, me: <Me /> };
  return (
    <div className="shell">
      <aside className="rail">
        <div className="brand"><b>Teórico DGT</b><span className="brand-bar" /><span className="muted small">{s.sub}</span></div>
        <nav aria-label={s.nav} className="rail-nav">
          {TABS.map((t) => (
            <a key={t.id} href={`#/${t.id}`} className="nav" aria-current={tab === t.id ? "page" : undefined}><Icon name={t.icon} />{s[t.id as TabId]}</a>
          ))}
        </nav>
        <div className="small muted lang">
          <button type="button" className="link" aria-pressed={lang === "es"} onClick={() => setLang("es")}>Español</button> ·{" "}
          <button type="button" className="link" aria-pressed={lang === "en"} onClick={() => setLang("en")}>English</button>
        </div>
      </aside>
      <div className="main">
        <main className="content"><Suspense fallback={<p className="loading">{s.loading}</p>}>{pages[head]?.[1] ?? screens[tab]}</Suspense></main>
        <nav aria-label={s.nav} className="tabs">
          {TABS.map((t) => (
            <a key={t.id} href={`#/${t.id}`} className="tab" aria-label={s[t.id as TabId]} aria-current={tab === t.id ? "page" : undefined}><Icon name={t.icon} size={30} /></a>
          ))}
        </nav>
      </div>
    </div>
  );
}

export default function App() {
  return <AppProvider><Shell /></AppProvider>;
}
