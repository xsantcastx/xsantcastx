import { ICONS, MASCOTS, leagueShield, type IconName, type MascotName } from "./art";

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

/** Aleta the shark (default), or the other concepts. Always decorative. */
export function Mascot({ name = "aleta", size = 120 }: { name?: MascotName; size?: number }) {
  return (
    <svg width={size} height={Math.round((size * 170) / 160)} viewBox="0 0 160 170" className="art" aria-hidden
      dangerouslySetInnerHTML={{ __html: MASCOTS[name] }} />
  );
}
