import { ProgressBar } from "./ProgressBar";
import { useT } from "../i18n";
import "./TopicTile.css";

/** A topic to practise. Weak topics (under 85% after 5+ answers) get a yellow flag. */
export function TopicTile({
  name, mastered, total, pct, weak, onOpen,
}: { name: string; mastered: number; total: number; pct: number | null; weak?: boolean; onOpen?: () => void }) {
  const t = useT();
  return (
    <button type="button" className={`c-topic${weak ? " c-topic--weak" : ""}`} onClick={onOpen}>
      <span className="c-topic__head">
        <strong>{name}</strong>
        {weak && <span className="c-topic__flag">{t("topic.weak")}</span>}
      </span>
      <ProgressBar value={total ? mastered / total : 0} label={t("topic.mastered", { n: mastered, total })} tone="correct" />
      <span className="c-topic__meta">
        <span>{t("topic.mastered", { n: mastered, total })}</span>
        <span>{pct === null ? t("topic.noData") : t("topic.accuracy", { pct })}</span>
      </span>
    </button>
  );
}
