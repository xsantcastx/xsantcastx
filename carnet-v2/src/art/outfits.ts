// Aleta's wardrobe: original flat SVG overlays (viewBox 0 0 160 170), the gem icon and the accent themes.
// Static, trusted markup. No emoji, no real insignia.

export type Slot = "cap" | "glasses" | "neck" | "theme";
export interface Item { id: string; slot: Slot; es: string; en: string; price: number; svg: string }

export const SLOTS: Slot[] = ["cap", "glasses", "neck", "theme"];
/** Draw order on Aleta: neck first, then glasses, then cap on top. */
export const DRAW_ORDER: Slot[] = ["neck", "glasses", "cap"];

/** Faceted hexagon gem, sign blue to teal. 32px grid. */
export const GEM_SVG =
  `<path d="M16 2 28 9v14L16 30 4 23V9z" fill="#0A5AB4"/>` +
  `<path d="M16 2 28 9 16 14 4 9z" fill="#7FE3E8"/>` +
  `<path d="M4 9 16 14v16L4 23z" fill="#1FA6B8"/>` +
  `<path d="M28 9 16 14v16l12-7z" fill="#0F7F94"/>` +
  `<path d="M9 8.2 16 5l3 1.6" fill="none" stroke="#FFFFFF" stroke-width="1.6" stroke-linecap="round" opacity=".85"/>`;

const band = (id: string, fill: string, extra: string) =>
  `<clipPath id="${id}"><path d="M36 110Q80 132 124 110L122 120Q80 142 38 120z"/></clipPath>` +
  `<g clip-path="url(#${id})"><rect x="30" y="104" width="100" height="44" fill="${fill}"/>${extra}</g>`;

const stripes = [0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => {
  const c = ["#C0241A", "#FFFFFF", "#FFC400"][i % 3];
  return `<rect x="${30 + i * 11}" y="104" width="11" height="44" fill="${c}"/>`;
}).join("");

const checks = (() => {
  let s = "";
  for (let r = 0; r < 4; r++) for (let c = 0; c < 10; c++) if ((r + c) % 2) s += `<rect x="${30 + c * 10}" y="${106 + r * 8}" width="10" height="8" fill="#14171C"/>`;
  return s;
})();

export const ITEMS: Item[] = [
  { id: "cap-yellow", slot: "cap", es: "Gorra amarilla", en: "Yellow cap", price: 0, svg: "" },
  { id: "cap-red", slot: "cap", es: "Gorra de carreras", en: "Racing cap", price: 60,
    svg: `<path d="M48 40q32-28 64 0v6H48z" fill="#C0241A"/><path d="M42 46h76q2 7-6 7H48q-8 0-6-7z" fill="#8E1710"/><path d="M80 14v32" stroke="#FFFFFF" stroke-width="5"/><circle cx="80" cy="20" r="3.5" fill="#FFFFFF"/>` },
  { id: "cap-police", slot: "cap", es: "Gorra azul de agente", en: "Officer-style cap", price: 90,
    svg: `<path d="M50 44 52 27Q80 19 108 27L110 44z" fill="#1F3A6B"/><rect x="48" y="38" width="64" height="8" fill="#14171C"/><path d="M44 46h72q2 7-6 7H50q-8 0-6-7z" fill="#14171C"/><circle cx="80" cy="31" r="5" fill="#FFC400"/>` },
  { id: "cap-helmet", slot: "cap", es: "Casco blanco", en: "White helmet", price: 120,
    svg: `<path d="M40 52Q40 16 80 16Q120 16 120 52v3H40z" fill="#F4F6F8"/><path d="M40 46h80v9H40z" fill="#D5DAE0"/><rect x="74" y="16" width="12" height="32" fill="#0A5AB4"/><path d="M40 55h80" stroke="#14171C" stroke-width="3"/>` },
  { id: "gl-sun", slot: "glasses", es: "Gafas de sol", en: "Sunglasses", price: 50,
    svg: `<rect x="44" y="60" width="34" height="24" rx="9" fill="#14171C"/><rect x="82" y="60" width="34" height="24" rx="9" fill="#14171C"/><rect x="76" y="66" width="8" height="5" fill="#14171C"/><path d="M50 66l10-1M88 66l10-1" stroke="#FFFFFF" stroke-width="2.5" stroke-linecap="round" opacity=".6"/>` },
  { id: "gl-round", slot: "glasses", es: "Gafas redondas", en: "Round glasses", price: 40,
    svg: `<circle cx="62" cy="72" r="15" fill="#FFFFFF" fill-opacity=".18" stroke="#C0241A" stroke-width="3.5"/><circle cx="98" cy="72" r="15" fill="#FFFFFF" fill-opacity=".18" stroke="#C0241A" stroke-width="3.5"/><path d="M77 70q3-3 6 0" fill="none" stroke="#C0241A" stroke-width="3.5"/>` },
  { id: "nk-scarf", slot: "neck", es: "Bufanda de carretera", en: "Road scarf", price: 70,
    svg: band("oc-scarf", "#0A5AB4", stripes) +
      `<clipPath id="oc-tail"><rect x="106" y="116" width="16" height="36" rx="3" transform="rotate(-8 114 116)"/></clipPath><g clip-path="url(#oc-tail)"><rect x="100" y="110" width="30" height="46" fill="#0A5AB4"/><rect x="100" y="126" width="30" height="8" fill="#FFFFFF"/><rect x="100" y="140" width="30" height="8" fill="#FFC400"/></g>` },
  { id: "nk-flag", slot: "neck", es: "Pañuelo de meta", en: "Checkered bandana", price: 80,
    svg: band("oc-flag", "#FFFFFF", checks) + `<path d="M108 116l20 4-6 14z" fill="#14171C"/><path d="M114 124l8 2-3 6z" fill="#FFFFFF"/>` },
  { id: "th-azul", slot: "theme", es: "Azul señal", en: "Sign blue", price: 0, svg: "" },
  { id: "th-verde", slot: "theme", es: "Verde", en: "Green", price: 100, svg: "" },
  { id: "th-rojo", slot: "theme", es: "Rojo", en: "Red", price: 100, svg: "" },
  { id: "th-noche", slot: "theme", es: "Noche", en: "Night", price: 150, svg: "" },
];

export const itemById = (id: string): Item | undefined => ITEMS.find((i) => i.id === id);
export const DEFAULT_WEAR: Record<string, string> = { cap: "cap-yellow", theme: "th-azul" };

/** Accent colours per theme id (the part after "th-"). Accent only, never page backgrounds. */
export const THEMES: Record<string, { accent: string; strong: string; soft: string }> = {
  azul: { accent: "#0A5AB4", strong: "#07447F", soft: "#E4EEFA" },
  verde: { accent: "#17773A", strong: "#0F5A2A", soft: "#E3F3E8" },
  rojo: { accent: "#C0241A", strong: "#8E1710", soft: "#FBE7E5" },
  noche: { accent: "#3B4A7A", strong: "#232C4D", soft: "#E6E9F4" },
};

/** Overlay markup for what Aleta wears (slot -> item id), in draw order. */
export function overlayFor(wear: Record<string, string> | undefined): string {
  if (!wear) return "";
  return DRAW_ORDER.map((slot) => (wear[slot] ? itemById(wear[slot])?.svg ?? "" : "")).join("");
}
