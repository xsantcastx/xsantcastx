import { useEffect, useState } from "react";
import { play } from "../app/sfx";
import { useApp } from "../app/store";
import { ICONS, MASCOTS, leagueShield, type IconName, type MascotName } from "./art";
import { GEM_SVG, THEMES, overlayFor } from "./outfits";

/** One of our road-sign icons. Decorative unless a label is given. */
export function Icon({ name, size = 28, label }: { name: IconName; size?: number; label?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" className="art" role={label ? "img" : undefined}
      aria-label={label} aria-hidden={label ? undefined : true} dangerouslySetInnerHTML={{ __html: ICONS[name] }} />
  );
}

export const TIERS = [
  { id: "hierro", es: "Hierro", en: "Iron", c: "#6B7079", d: "#4A4E55" },
  { id: "bronce", es: "Bronce", en: "Bronze", c: "#B8743A", d: "#8E5526" },
  { id: "plata", es: "Plata", en: "Silver", c: "#8C96A3", d: "#6B7480" },
  { id: "oro", es: "Oro", en: "Gold", c: "#C9A000", d: "#9C7C00" },
  { id: "platino", es: "Platino", en: "Platinum", c: "#3F9C9C", d: "#2B7373" },
  { id: "esmeralda", es: "Esmeralda", en: "Emerald", c: "#17773A", d: "#0F5A2A" },
  { id: "diamante", es: "Diamante", en: "Diamond", c: "#0A5AB4", d: "#07447F" },
] as const;

export function Shield({ tier, size = 28, label }: { tier: number; size?: number; label?: string }) {
  const t = TIERS[Math.max(0, Math.min(TIERS.length - 1, tier))];
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" className="art" role={label ? "img" : undefined}
      aria-label={label} aria-hidden={label ? undefined : true} dangerouslySetInnerHTML={{ __html: leagueShield(t.c, t.d) }} />
  );
}

export type Mood = "idle" | "happy" | "sad" | "cheer";
const MOOD_MS: Record<Mood, number> = { idle: 0, happy: 700, sad: 0, cheer: 1300 };

/**
 * Aleta the shark (default), or the other concepts. `wear` = slot -> item id (Aleta only).
 * Aleta floats, blinks and swishes her tail; `mood` plays a reaction (happy hop, cheer, sad droop),
 * replayed whenever `beat` changes; tapping her makes her wiggle. All motion stays inside the
 * drawing's own box (extra headroom in the viewBox), so it never covers nearby text.
 */
export function Mascot({ name = "aleta", size = 120, wear, mood = "idle", beat = 0, tappable = false }: {
  name?: MascotName; size?: number; wear?: Record<string, string>; mood?: Mood; beat?: number; tappable?: boolean;
}) {
  const [shown, setShown] = useState<Mood>(mood);
  const [tap, setTap] = useState(0);
  useEffect(() => {
    setShown(mood);
    const ms = MOOD_MS[mood];
    if (!ms) return;
    const t = setTimeout(() => setShown("idle"), ms);
    return () => clearTimeout(t);
  }, [mood, beat]);
  const html = name === "aleta" ? MASCOTS.aleta + overlayFor(wear) + "</g>" : MASCOTS[name];
  const svg = (
    <svg key={`${shown}-${beat}-${tap}`} width={size} height={Math.round((size * 186) / 160)} viewBox="0 -16 160 186"
      className={`art mascot mascot--${shown}${tap ? " mascot--tap" : ""}`} aria-hidden dangerouslySetInnerHTML={{ __html: html }} />
  );
  if (!tappable) return svg;
  return (
    <button type="button" className="mascot-btn" aria-label="Aleta"
      onClick={() => { setTap((n) => n + 1); play("tap"); }} onAnimationEnd={(e) => { if (e.animationName === "al-wiggle") setTap(0); }}>{svg}</button>
  );
}

/** Applies the chosen accent theme as CSS variables on the page. */
export function useAccent() {
  const { state } = useApp();
  const id = state.gm?.theme ?? "azul";
  useEffect(() => {
    const t = THEMES[id] ?? THEMES.azul, st = document.documentElement.style;
    st.setProperty("--accent", t.accent); st.setProperty("--accent-strong", t.strong); st.setProperty("--accent-soft-l", t.soft);
  }, [id]);
}

/** Aleta wearing what the player chose; also applies the theme. */
export function Aleta({ size = 120, mood, beat }: { size?: number; mood?: Mood; beat?: number }) {
  const { state } = useApp();
  useAccent();
  return <Mascot size={size} wear={state.gm?.wear} mood={mood} beat={beat} tappable />;
}

/** Our gem: a faceted hexagon in sign blue and teal. */
export function Gem({ size = 24, label }: { size?: number; label?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" className="art" role={label ? "img" : undefined}
      aria-label={label} aria-hidden={label ? undefined : true} dangerouslySetInnerHTML={{ __html: GEM_SVG }} />
  );
}

/** Streak on fire: a drawn flame in gold and orange. */
export function Flame({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" className="art flame" aria-hidden>
      <path d="M16 2c1 6 8 9 8 17a8 8 0 0 1-16 0c0-4 2-6 3-8 1 2 2 3 3 3 0-4-1-8 2-12z" fill="#F26B1D" />
      <path d="M16 12c1 4 5 6 5 11a5 5 0 0 1-10 0c0-3 2-4 3-6 1 1 1 2 2 2z" fill="#FFC400" />
      <path d="M16 20c1 2 3 3 3 5a3 3 0 0 1-6 0c0-2 2-3 3-5z" fill="#FFF4CC" />
    </svg>
  );
}
