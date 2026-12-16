import { Icon, type IconName } from "./Icon";
import { useT, type Key } from "../i18n";
import "./TabBar.css";

export type Tab = "today" | "practice" | "exam" | "me";
const TABS: { id: Tab; icon: IconName; label: Key }[] = [
  { id: "today", icon: "home", label: "tab.today" },
  { id: "practice", icon: "practice", label: "tab.practice" },
  { id: "exam", icon: "exam", label: "tab.exam" },
  { id: "me", icon: "me", label: "tab.me" },
];

/** Bottom bar on phones and tablets, a side rail on desktop (>= 1024px). */
export function TabBar({ active, onChange, badge }: { active: Tab; onChange?: (t: Tab) => void; badge?: Partial<Record<Tab, number>> }) {
  const t = useT();
  return (
    <nav className="c-tabbar" aria-label={t("nav.main")}>
      {TABS.map((tab) => (
        <a key={tab.id} href={`#${tab.id}`} className="c-tabbar__item"
          aria-current={active === tab.id ? "page" : undefined}
          onClick={(e) => { e.preventDefault(); onChange?.(tab.id); }}>
          <span className="c-tabbar__icon">
            <Icon name={tab.icon} />
            {badge?.[tab.id] ? <span className="c-tabbar__badge">{badge[tab.id]}</span> : null}
          </span>
          <span className="c-tabbar__label">{t(tab.label)}</span>
        </a>
      ))}
    </nav>
  );
}
