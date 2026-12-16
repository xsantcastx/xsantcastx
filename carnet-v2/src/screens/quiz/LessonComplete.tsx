import { useEffect, useState, type ReactNode } from "react";
import { Aleta, Gem, Icon } from "../../art/Art";
import { useStrings } from "../../i18n";
import { QZ } from "./strings";
import { play } from "../../app/sfx";
import type { IconName } from "../../art/art";

/** Three stat cards (XP / TIEMPO / ACIERTO) as in the approved result mockups. */
export function StatCards({ items }: { items: { label: string; value: string; icon: IconName; tone: "xp" | "time" | "acc" }[] }) {
  return (
    <div className="qz-stats">
      {items.map((it) => (
        <div key={it.tone} className={`qz-stat qz-stat-${it.tone}`}>
          <div className="qz-stat-h">{it.label}</div>
          <div className="qz-stat-v"><Icon name={it.icon} size={26} />{it.value}</div>
        </div>
      ))}
    </div>
  );
}

const GS = { es: "+{n} gemas", en: "+{n} gems" };

/** "+N gemas" that counts up (instantly with reduced motion). Fixed min width so nothing shifts. */
export function GemGain({ n }: { n: number }) {
  const lang = useStrings({ es: "es", en: "en" });
  const [v, setV] = useState(0);
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) { setV(n); return; }
    let raf = 0;
    const t0 = performance.now();
    const tick = (t: number) => {
      const k = Math.min(1, (t - t0) / 700);
      setV(Math.round(n * k));
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [n]);
  return (
    <div className="rw-gain" role="status" aria-label={GS[lang as "es" | "en"].replace("{n}", String(n))}>
      <Gem size={28} /><b aria-hidden>{GS[lang as "es" | "en"].replace("{n}", String(v))}</b>
    </div>
  );
}

export const mmss = (secs: number) => `${Math.floor(secs / 60)}:${String(Math.floor(secs % 60)).padStart(2, "0")}`;

/** End of a lesson: Aleta, a title and the stats. children = the action button(s). */
export function LessonComplete({ title, sub, stats, gems, summary, children }: {
  title: string; sub: string; stats: { xp: number; secs: number; pct: number }; gems?: number; summary?: ReactNode; children: ReactNode;
}) {
  const s = useStrings(QZ);
  useEffect(() => { play("complete"); }, []);
  return (
    <div className="qz-done">
      <Aleta size={150} mood={stats.pct === 100 ? "cheer" : "happy"} />
      <h1 className="qz-done-title">{title}</h1>
      <p className="muted">{sub}</p>
      <StatCards items={[
        { label: s.xp.toUpperCase(), value: `+${stats.xp}`, icon: "xp", tone: "xp" },
        { label: s.time.toUpperCase(), value: mmss(stats.secs), icon: "clock", tone: "time" },
        { label: s.acc.toUpperCase(), value: `${stats.pct} %`, icon: "target", tone: "acc" },
      ]} />
      {!!gems && <GemGain n={gems} />}
      {summary}
      <div className="qz-done-go">{children}</div>
    </div>
  );
}
