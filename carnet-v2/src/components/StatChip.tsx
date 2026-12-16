import { Icon, type IconName } from "./Icon";
import "./StatChip.css";

/** A small number with a label. "on" lights it up (e.g. a streak that is alive). */
export function StatChip({ icon, value, label, on }: { icon: IconName; value: number | string; label: string; on?: boolean }) {
  return (
    <div className={`c-stat${on ? " c-stat--on" : ""}`}>
      <Icon name={icon} size={20} />
      <strong>{value}</strong>
      <span>{label}</span>
    </div>
  );
}
