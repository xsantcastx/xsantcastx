// Light / dark / auto (follows the device). Kept in its own key, applied before the first paint.
import { useSyncExternalStore } from "react";

export type Theme = "auto" | "light" | "dark";
const KEY = "dgtB_theme";
const subs = new Set<() => void>();
let theme: Theme = read();

function read(): Theme {
  try { const t = localStorage.getItem(KEY); if (t === "light" || t === "dark") return t; } catch { /* ignore */ }
  return "auto";
}
function apply() {
  const el = document.documentElement;
  if (theme === "auto") el.removeAttribute("data-theme"); else el.setAttribute("data-theme", theme);
  const dark = theme === "dark" || (theme === "auto" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#0E1116" : "#0A5AB4");
}
export function initTheme() {
  apply();
  matchMedia("(prefers-color-scheme: dark)").addEventListener?.("change", () => { if (theme === "auto") apply(); });
}
export function setTheme(t: Theme) {
  theme = t;
  try { if (t === "auto") localStorage.removeItem(KEY); else localStorage.setItem(KEY, t); } catch { /* ignore */ }
  apply();
  subs.forEach((f) => f());
}
export function useTheme(): Theme {
  return useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => theme, () => theme);
}
