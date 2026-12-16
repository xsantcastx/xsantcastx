import "./ProgressBar.css";

export function ProgressBar({
  value, label, tone = "brand", size = "md",
}: { value: number; label: string; tone?: "brand" | "correct" | "accent"; size?: "sm" | "md" }) {
  const pct = Math.round(Math.max(0, Math.min(1, value)) * 100);
  return (
    <div className={`c-progress c-progress--${tone} c-progress--${size}`} role="progressbar"
      aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={label}>
      <span style={{ inlineSize: `${pct}%` }} />
    </div>
  );
}
