import type { ButtonHTMLAttributes, ReactNode } from "react";
import { Icon, type IconName } from "./Icon";
import "./Button.css";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "ghost" | "danger";
  size?: "md" | "lg";
  block?: boolean;
  icon?: IconName;
  iconAfter?: IconName;
  loading?: boolean;
  children: ReactNode;
}

/** One primary button per screen; secondary for alternatives; ghost for low-emphasis; danger for destructive. */
export function Button({
  variant = "primary", size = "md", block, icon, iconAfter, loading, disabled, children, className, ...rest
}: ButtonProps) {
  const cls = ["c-btn", `c-btn--${variant}`, `c-btn--${size}`, block && "c-btn--block", className]
    .filter(Boolean).join(" ");
  return (
    <button className={cls} disabled={disabled || loading} aria-busy={loading || undefined} {...rest}>
      {loading ? <span className="c-btn__spinner" aria-hidden /> : icon && <Icon name={icon} size={20} />}
      <span>{children}</span>
      {iconAfter && !loading && <Icon name={iconAfter} size={20} />}
    </button>
  );
}
