// The component gallery: every component in every state, both themes and both languages.
// The review board scores what it sees here. URL params drive screenshots:
//   ?theme=light|dark  ?lang=es|en  ?only=<section id>
import { useEffect, useState, type ReactNode } from "react";
import { LangContext, translate, type Lang } from "../i18n";
import { Button } from "../components/Button";
import { AnswerOption } from "../components/AnswerOption";
import { ExplanationPanel } from "../components/ExplanationPanel";
import { QuestionCard } from "../components/QuestionCard";
import { ReadinessRing } from "../components/ReadinessRing";
import { ProgressBar } from "../components/ProgressBar";
import { TopicTile } from "../components/TopicTile";
import { StatChip } from "../components/StatChip";
import { TabBar, type Tab } from "../components/TabBar";
import { RoadSign, SIGN_KINDS } from "../components/RoadSign";
import type { MockResult, Question } from "../engine/types";
import es from "../content/questions.es.json";
import en from "../content/questions.en.json";
import "./Gallery.css";

const params = new URLSearchParams(location.search);
type Theme = "light" | "dark";

function Section({ id, title, note, children }: { id: string; title: string; note?: string; children: ReactNode }) {
  const only = params.get("only");
  if (only && only !== id) return null;
  return (
    <section className="g-section" id={id} data-component={id}>
      <header><h2>{title}</h2>{note && <p>{note}</p>}</header>
      <div className="g-body">{children}</div>
    </section>
  );
}
const Spec = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="g-spec"><span className="g-spec__label">{label}</span>{children}</div>
);

const sims = (...e: number[]): MockResult[] => e.map((n) => ({ d: 0, e: n, p: n <= 3 ? 1 : 0, m: 22 }));

function DemoQuestion({ q }: { q: Question }) {
  const [chosen, setChosen] = useState<number | null>(null);
  const [revealed, setRevealed] = useState(false);
  return (
    <QuestionCard question={q} order={[1, 0, 2]} n={3} total={10} chosen={chosen} revealed={revealed}
      onChoose={setChosen} onCheck={() => setRevealed(true)}
      onNext={() => { setChosen(null); setRevealed(false); }} />
  );
}

const COLORS = [
  "surface", "surface-raised", "surface-sunken", "ink", "ink-muted", "line",
  "brand", "brand-strong", "brand-soft", "brand-text", "accent", "accent-soft",
  "correct", "correct-soft", "correct-text", "wrong", "wrong-soft", "wrong-text",
];

export function Gallery() {
  const [theme, setTheme] = useState<Theme>((params.get("theme") as Theme) || "light");
  const [lang, setLang] = useState<Lang>((params.get("lang") as Lang) || "es");
  const [tab, setTab] = useState<Tab>("today");
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.lang = lang;
  }, [theme, lang]);
  const bank = (lang === "en" ? en : es) as { topics: Record<string, string>; questions: Question[] };
  const withSign = bank.questions[0];
  const plain = bank.questions.find((q) => !q.sign && q.text.length > 60) ?? bank.questions[1];
  const t = (k: Parameters<typeof translate>[1], v?: Record<string, string | number>) => translate(lang, k, v);

  return (
    <LangContext.Provider value={lang}>
      <div className="g-page">
        {!params.get("only") && (
          <header className="g-top">
            <div>
              <h1>Teórico DGT v2 · {lang === "en" ? "Component gallery" : "Galería de componentes"}</h1>
              <p>{lang === "en" ? "Phase 0. Every component, every state. This is what the review board scores." : "Fase 0. Cada componente en cada estado. Es lo que puntúa el equipo de revisión."}</p>
            </div>
            <div className="g-toggles">
              <Button variant="secondary" onClick={() => setTheme(theme === "light" ? "dark" : "light")}>
                {theme === "light" ? "Dark" : "Light"}
              </Button>
              <Button variant="secondary" onClick={() => setLang(lang === "es" ? "en" : "es")}>
                {lang === "es" ? "English" : "Español"}
              </Button>
            </div>
          </header>
        )}

        <Section id="tokens-color" title="Tokens · colour" note="Road-sign palette, named by meaning. Light and dark.">
          <div className="g-swatches">
            {COLORS.map((c) => (
              <div key={c} className="g-swatch"><span style={{ background: `var(--c-${c})` }} /><code>{c}</code></div>
            ))}
          </div>
        </Section>

        <Section id="tokens-type" title="Tokens · type and space" note="5 sizes, 2 weights, 4 px spacing grid.">
          <div className="g-type">
            <p style={{ font: "var(--fw-bold) var(--fs-display)/var(--lh-display) var(--font)" }}>Display 32 · ¿Listo?</p>
            <p style={{ font: "var(--fw-bold) var(--fs-title)/var(--lh-title) var(--font)" }}>Title 22 · ¿Qué indica esta señal?</p>
            <p style={{ font: "var(--fw-regular) var(--fs-body)/var(--lh-body) var(--font)" }}>Body 17 · El círculo azul es una señal de obligación.</p>
            <p style={{ font: "var(--fw-regular) var(--fs-small)/var(--lh-small) var(--font)" }}>Small 14 · 12 de 24 dominadas</p>
            <p style={{ font: "var(--fw-regular) var(--fs-caption)/var(--lh-caption) var(--font)" }}>Caption 12 · días seguidos</p>
          </div>
          <div className="g-spaces">
            {[1, 2, 3, 4, 5, 6, 7].map((n) => (
              <div key={n}><span style={{ width: `var(--s-${n})`, height: `var(--s-${n})` }} /><code>s-{n}</code></div>
            ))}
          </div>
        </Section>

        <Section id="button" title="Button" note="Primary, secondary, ghost, danger. Disabled and loading.">
          <div className="g-row">
            <Button>{t("btn.start")}</Button>
            <Button variant="secondary" icon="exam">{t("btn.mock")}</Button>
            <Button variant="ghost">{t("btn.review")}</Button>
            <Button variant="danger">{t("btn.delete")}</Button>
          </div>
          <div className="g-row">
            <Button size="lg" iconAfter="arrowRight">{t("q.next")}</Button>
            <Button disabled>{t("q.check")}</Button>
            <Button loading>{t("btn.loading")}</Button>
          </div>
          <Spec label="block, large"><Button size="lg" block>{t("btn.start")}</Button></Spec>
        </Section>

        <Section id="answer-option" title="Answer option" note="Idle, selected, then after checking: correct, your right answer, your wrong answer, dimmed.">
          <div className="g-stack">
            <Spec label="idle"><AnswerOption letter="A" text={plain.options[0]} /></Spec>
            <Spec label="selected"><AnswerOption letter="B" text={plain.options[1]} state="selected" /></Spec>
            <Spec label="chosenRight"><AnswerOption letter="A" text={plain.options[0]} state="chosenRight" /></Spec>
            <Spec label="wrong"><AnswerOption letter="B" text={plain.options[1]} state="wrong" /></Spec>
            <Spec label="correct"><AnswerOption letter="C" text={plain.options[2]} state="correct" /></Spec>
            <Spec label="dimmed"><AnswerOption letter="C" text={plain.options[2]} state="dimmed" /></Spec>
          </div>
        </Section>

        <Section id="explanation" title="Explanation panel" note="After checking: verdict, why, and the memory trick.">
          <div className="g-stack">
            <ExplanationPanel ok explanation={plain.explanation} tip={plain.tip} />
            <ExplanationPanel ok={false} explanation={withSign.explanation} tip={withSign.tip}
              remark={lang === "en" ? "Breathe. Read the trick. Come back stronger." : "Respira. Lee el truco. Vuelve más fuerte."} />
          </div>
        </Section>

        <Section id="question-card" title="Question card" note="Interactive: pick an answer, check it, go next. The action sticks to the bottom on phones.">
          <DemoQuestion key={lang + "a"} q={withSign} />
        </Section>

        <Section id="readiness" title="Readiness ring" note="Empty, in progress, almost, ready.">
          <div className="g-stack">
            <ReadinessRing sims={[]} />
            <ReadinessRing sims={sims(6, 2, 3)} />
            <ReadinessRing sims={sims(5, 1, 2, 3)} />
            <ReadinessRing sims={sims(2, 1, 0, 2, 1)} />
          </div>
        </Section>

        <Section id="topic-tile" title="Topic tile" note="Not started, in progress, weak (needs work), mastered.">
          <div className="g-grid">
            <TopicTile name={bank.topics.sen} mastered={0} total={30} pct={null} />
            <TopicTile name={bank.topics.pri} mastered={9} total={18} pct={91} />
            <TopicTile name={bank.topics.alc} mastered={3} total={14} pct={62} weak />
            <TopicTile name={bank.topics.usu} mastered={12} total={12} pct={97} />
          </div>
        </Section>

        <Section id="stat-chip" title="Stat chip and progress bar">
          <div className="g-grid g-grid--3">
            <StatChip icon="flame" value={4} label={t("stat.days")} on />
            <StatChip icon="bolt" value={0} label={t("stat.combo")} />
            <StatChip icon="trophy" value={17} label={t("stat.best")} />
          </div>
          <div className="g-stack">
            <ProgressBar value={0.35} label="35%" />
            <ProgressBar value={0.7} label="70%" tone="correct" />
            <ProgressBar value={0.5} label="50%" tone="accent" size="sm" />
          </div>
        </Section>

        <Section id="road-sign" title="Road signs" note="Real sign colours on a white plate, same in both themes.">
          <div className="g-signs">
            {SIGN_KINDS.map((k) => <RoadSign key={k} kind={k} label={["max", "min", "acons", "fin"].includes(k) ? "60" : ""} size={72} />)}
          </div>
        </Section>

        <Section id="tab-bar" title="Tab bar" note="Bottom bar on phones and tablets, side rail on desktop (1024 px and up).">
          <div className="g-tabbar"><TabBar active={tab} onChange={setTab} badge={{ practice: 3 }} /></div>
        </Section>
      </div>
    </LangContext.Provider>
  );
}
