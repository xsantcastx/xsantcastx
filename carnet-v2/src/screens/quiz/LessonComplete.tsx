import type { ReactNode } from "react";
import { Icon, Mascot } from "../../art/Art";
import { useStrings } from "../../i18n";
import { QZ } from "./strings";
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

export const mmss = (secs: number) => `${Math.floor(secs / 60)}:${String(Math.floor(secs % 60)).padStart(2, "0")}`;

/** End of a lesson: Aleta, a title and the stats. children = the action button(s). */
export function LessonComplete({ title, sub, stats, children }: {
  title: string; sub: string; stats: { xp: number; secs: number; pct: number }; children: ReactNode;
}) {
  const s = useStrings(QZ);
  return (
    <div className="qz-done">
      <Mascot size={150} />
      <h1 className="qz-done-title">{title}</h1>
      <p className="muted">{sub}</p>
      <StatCards items={[
        { label: s.xp.toUpperCase(), value: `+${stats.xp}`, icon: "xp", tone: "xp" },
        { label: s.time.toUpperCase(), value: mmss(stats.secs), icon: "clock", tone: "time" },
        { label: s.acc.toUpperCase(), value: `${stats.pct} %`, icon: "target", tone: "acc" },
      ]} />
      <div className="qz-done-go">{children}</div>
    </div>
  );
}
