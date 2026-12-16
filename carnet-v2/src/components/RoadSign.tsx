// Road signs drawn as SVG (ported from v1). Sign colours are the real ones, not theme tokens,
// so a sign looks the same in light and dark mode, sitting on a white plate.
import type { ReactElement } from "react";
import { useT } from "../i18n";
import "./RoadSign.css";

const RED = "#d0281b", BLUE = "#0a5ab4", YELLOW = "#ffc400", INK = "#111";
const num = (t: string, fill = INK) => (
  <text x="60" y="76" fontSize="44" fontWeight="800" textAnchor="middle" fill={fill}>{t}</text>
);

const SIGNS: Record<string, (label: string) => ReactElement> = {
  max: (t) => <><circle cx="60" cy="60" r="54" fill="#fff" stroke={RED} strokeWidth="12" />{num(t)}</>,
  min: (t) => <><circle cx="60" cy="60" r="56" fill={BLUE} />{num(t, "#fff")}</>,
  acons: (t) => (
    <><rect x="6" y="6" width="108" height="108" rx="10" fill={BLUE} />
      <rect x="18" y="18" width="84" height="84" rx="6" fill="none" stroke="#fff" strokeWidth="3" />
      <text x="60" y="76" fontSize="42" fontWeight="800" textAnchor="middle" fill="#fff">{t}</text></>
  ),
  fin: (t) => (
    <><circle cx="60" cy="60" r="55" fill="#fff" stroke="#888" strokeWidth="3" />{num(t, "#999")}
      <g stroke="#555" strokeWidth="5"><line x1="30" y1="100" x2="100" y2="30" /><line x1="22" y1="90" x2="90" y2="22" /><line x1="38" y1="108" x2="108" y2="38" /></g></>
  ),
  stop: () => (
    <><polygon points="37,4 83,4 116,37 116,83 83,116 37,116 4,83 4,37" fill={RED} />
      <polygon points="40,11 80,11 109,40 109,80 80,109 40,109 11,80 11,40" fill="none" stroke="#fff" strokeWidth="3" />
      <text x="60" y="73" fontSize="34" fontWeight="800" textAnchor="middle" fill="#fff">STOP</text></>
  ),
  ceda: () => <><polygon points="6,12 114,12 60,108" fill={RED} /><polygon points="26,24 94,24 60,84" fill="#fff" /></>,
  noentry: () => <><circle cx="60" cy="60" r="56" fill={RED} /><rect x="20" y="50" width="80" height="20" fill="#fff" /></>,
  noparkstop: () => (
    <><circle cx="60" cy="60" r="54" fill={BLUE} stroke={RED} strokeWidth="12" />
      <g stroke={RED} strokeWidth="11"><line x1="26" y1="26" x2="94" y2="94" /><line x1="94" y1="26" x2="26" y2="94" /></g></>
  ),
  nopark: () => <><circle cx="60" cy="60" r="54" fill={BLUE} stroke={RED} strokeWidth="12" /><line x1="26" y1="26" x2="94" y2="94" stroke={RED} strokeWidth="11" /></>,
  cerrado: () => <circle cx="60" cy="60" r="54" fill="#fff" stroke={RED} strokeWidth="12" />,
  peligro: () => (
    <><polygon points="60,8 114,106 6,106" fill="#fff" stroke={RED} strokeWidth="10" strokeLinejoin="round" />
      <text x="60" y="94" fontSize="54" fontWeight="800" textAnchor="middle" fill={INK}>!</text></>
  ),
  obras: () => (
    <><polygon points="60,8 114,106 6,106" fill={YELLOW} stroke={RED} strokeWidth="10" strokeLinejoin="round" />
      <text x="60" y="94" fontSize="54" fontWeight="800" textAnchor="middle" fill={INK}>!</text></>
  ),
};

export const SIGN_KINDS = Object.keys(SIGNS);

export function RoadSign({ kind, label = "", size = 120 }: { kind: string; label?: string; size?: number }) {
  const t = useT();
  const draw = SIGNS[kind];
  if (!draw) return null;
  return (
    <div className="c-sign" style={{ width: size + 24 }}>
      <svg viewBox="0 0 120 120" width={size} height={size} role="img" aria-label={`${t("sign")} ${kind}${label ? " " + label : ""}`}>
        {draw(label)}
      </svg>
    </div>
  );
}
