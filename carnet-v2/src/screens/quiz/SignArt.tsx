// Road signs drawn as flat SVG, following the Spanish catalogue (shapes and colours per the Reglamento).
// Real sign colours, always on a white plate. 120x120 viewBox so they scale cleanly from 48 to 160 px.
import type { ReactElement, ReactNode } from "react";

const RED = "#d0281b", BLUE = "#0a5ab4", YELLOW = "#ffc400", INK = "#111", GREY = "#8a8a8a";
const num = (t: string, fill = INK) => (
  <text x="60" y="76" fontSize="44" fontWeight="800" textAnchor="middle" fill={fill}>{t}</text>
);

/* ---- frames ---- */
const tri = (inner: ReactNode, fill = "#fff") => (
  <><polygon points="60,8 114,106 6,106" fill={fill} stroke={RED} strokeWidth="10" strokeLinejoin="round" />
    <g transform="translate(60 76)">{inner}</g></>
);
const redC = (inner: ReactNode) => (
  <><circle cx="60" cy="60" r="54" fill="#fff" stroke={RED} strokeWidth="12" /><g transform="translate(60 62)">{inner}</g></>
);
const blueC = (inner: ReactNode) => (
  <><circle cx="60" cy="60" r="56" fill={BLUE} /><g transform="translate(60 60)" fill="#fff" stroke="#fff">{inner}</g></>
);
const sq = (inner: ReactNode) => (
  <><rect x="6" y="6" width="108" height="108" rx="10" fill={BLUE} />
    <rect x="14" y="14" width="92" height="92" rx="6" fill="none" stroke="#fff" strokeWidth="2.5" />{inner}</>
);
const bars = (
  <g stroke="#555" strokeWidth="5"><line x1="30" y1="100" x2="100" y2="30" /><line x1="22" y1="90" x2="90" y2="22" /><line x1="38" y1="108" x2="108" y2="38" /></g>
);
const greyC = (inner: ReactNode) => (
  <><circle cx="60" cy="60" r="55" fill="#fff" stroke={GREY} strokeWidth="3" /><g transform="translate(60 62)">{inner}</g>{bars}</>
);
const redBar = <line x1="-34" y1="-36" x2="34" y2="32" stroke={RED} strokeWidth="9" />;

/* ---- pictograms (drawn around 0,0, roughly +/-24) ---- */
const Person = ({ c = INK }: { c?: string }) => (
  <g stroke={c} strokeWidth="5" strokeLinecap="round" fill="none">
    <circle cx="0" cy="-19" r="4.5" fill={c} stroke="none" />
    <path d="M0 -12 V4 M0 -8 L-9 0 M0 -8 L9 -4 M0 4 L-8 18 M0 4 L8 18" />
  </g>
);
const Car = ({ c = INK }: { c?: string }) => (
  <g fill={c}>
    <path d="M-22 10 V3 L-17 -1 L-12 -9 H8 L16 -1 L22 3 V10Z" />
    <circle cx="-12" cy="11" r="5.5" stroke="#fff" strokeWidth="2" /><circle cx="12" cy="11" r="5.5" stroke="#fff" strokeWidth="2" />
  </g>
);
const Truck = () => (
  <g fill={INK}>
    <rect x="-27" y="-14" width="32" height="24" />
    <path d="M8 -6 H20 L27 3 V10 H8Z" />
    <circle cx="-17" cy="11" r="5" stroke="#fff" strokeWidth="2" /><circle cx="-3" cy="11" r="5" stroke="#fff" strokeWidth="2" /><circle cx="19" cy="11" r="5" stroke="#fff" strokeWidth="2" />
  </g>
);
const Bike = ({ c = INK }: { c?: string }) => (
  <g stroke={c} strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" fill="none">
    <circle cx="-14" cy="10" r="8" /><circle cx="14" cy="10" r="8" />
    <path d="M-14 10 L-4 -3 H8 L14 10 M-4 -3 L-8 -10 M8 -3 L6 -10 H11 M-8 -10 H-12" />
    <circle cx="-3" cy="-17" r="4" fill={c} stroke="none" />
    <path d="M-4 -12 L-1 -4 L6 -9" strokeWidth="4.5" />
  </g>
);
const Deer = () => (
  <g fill={INK} stroke={INK} strokeLinecap="round" strokeLinejoin="round">
    <ellipse cx="-2" cy="4" rx="14" ry="7" stroke="none" />
    <path d="M-12 8 V22 M-6 10 V22 M6 10 V22 M12 8 V22" strokeWidth="3" fill="none" />
    <path d="M9 0 L16 -12" strokeWidth="6" fill="none" />
    <circle cx="18" cy="-14" r="4" stroke="none" />
    <path d="M18 -17 L16 -27 M17 -22 L11 -25 M18 -20 L24 -26" strokeWidth="2.5" fill="none" />
  </g>
);
const Arrow = ({ len = 32 }: { len?: number }) => (
  <g strokeLinejoin="round"><path d={`M0 ${len / 2} V-4`} strokeWidth="9" /><polygon points={`-17,-2 0,-${len / 2 + 8} 17,-2`} strokeWidth="2" /></g>
);
const Ring = ({ c = INK }: { c?: string }) => (
  <g fill={c} stroke={c}>
    <circle r="14" fill="none" strokeWidth="5" />
    {[0, 120, 240].map((a) => <g key={a} transform={`rotate(${a}) translate(14 0)`}><polygon points="-6,3 6,3 0,-8" stroke="none" /></g>)}
  </g>
);
const Curve = () => (
  <g stroke={INK} fill={INK}>
    <path d="M-8 26 V6 Q-8 -10 8 -14" strokeWidth="7" fill="none" /><polygon points="5,-25 22,-14 5,-3" stroke="none" />
  </g>
);

const Bus = () => (
  <g>
    <rect x="26" y="40" width="68" height="40" rx="7" fill="#fff" stroke="none" />
    <g fill={BLUE} stroke="none"><rect x="32" y="46" width="14" height="14" /><rect x="50" y="46" width="14" height="14" /><rect x="68" y="46" width="14" height="14" /><rect x="86" y="46" width="4" height="14" /></g>
    <circle cx="42" cy="83" r="7" fill="#fff" stroke={BLUE} strokeWidth="3" /><circle cx="78" cy="83" r="7" fill="#fff" stroke={BLUE} strokeWidth="3" />
  </g>
);

const SIGNS: Record<string, (label: string) => ReactElement> = {
  /* existing set */
  max: (t) => <><circle cx="60" cy="60" r="54" fill="#fff" stroke={RED} strokeWidth="12" />{num(t)}</>,
  min: (t) => <><circle cx="60" cy="60" r="56" fill={BLUE} />{num(t, "#fff")}</>,
  acons: (t) => (
    <><rect x="6" y="6" width="108" height="108" rx="10" fill={BLUE} />
      <rect x="18" y="18" width="84" height="84" rx="6" fill="none" stroke="#fff" strokeWidth="3" />
      <text x="60" y="76" fontSize="42" fontWeight="800" textAnchor="middle" fill="#fff">{t}</text></>
  ),
  fin: (t) => (
    <><circle cx="60" cy="60" r="55" fill="#fff" stroke="#888" strokeWidth="3" />{num(t, "#999")}{bars}</>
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

  /* peligro (P-) */
  inter: () => tri(<g stroke={INK}><path d="M0 -26 V28" strokeWidth="10" /><path d="M-26 0 H26" strokeWidth="4" /></g>),
  glorieta: () => tri(<g transform="translate(0 2)"><Ring /></g>),
  curvader: () => tri(<Curve />),
  curvaizq: () => tri(<g transform="scale(-1 1)"><Curve /></g>),
  curvas: () => tri(
    <g stroke={INK} fill={INK}><path d="M-10 26 V8 Q-10 0 0 0 Q10 -2 10 -10 V-14" strokeWidth="7" fill="none" /><polygon points="1,-12 10,-27 19,-12" stroke="none" /></g>,
  ),
  resalto: () => tri(<g><path d="M-26 22 H-13 Q0 -10 13 22 H26Z" fill={INK} /></g>),
  estrecha: () => tri(<g stroke={INK} strokeWidth="7" fill="none" strokeLinecap="round"><path d="M-16 26 Q-4 0 -16 -26" /><path d="M16 26 Q4 0 16 -26" /></g>),
  peatones: () => tri(<g transform="translate(0 4)"><Person /></g>),
  ninos: () => tri(<g><g transform="translate(-10 6) scale(.85)"><Person /></g><g transform="translate(12 10) scale(.65)"><Person /></g></g>),
  ciclistas: () => tri(<g transform="translate(0 6) scale(.9)"><Bike /></g>),
  animales: () => tri(<g transform="translate(-2 0) scale(.95)"><Deer /></g>),
  ambos: () => tri(
    <g fill={INK} stroke={INK} strokeLinejoin="round">
      <g transform="translate(-11 4) scale(.7)"><Arrow /></g>
      <g transform="translate(11 -4) rotate(180) scale(.7)"><Arrow /></g>
    </g>,
  ),

  /* prohibición (R-1xx, R-3xx) */
  notruck: () => redC(<g transform="scale(.95)"><Truck /></g>),
  noright: () => redC(
    <><g fill={INK} stroke={INK} strokeLinejoin="round"><path d="M-12 26 V-6 Q-12 -14 -4 -14 H6" strokeWidth="8" fill="none" /><polygon points="4,-27 24,-14 4,-1" stroke="none" /></g>{redBar}</>,
  ),
  noleft: () => redC(
    <><g fill={INK} stroke={INK} strokeLinejoin="round" transform="scale(-1 1)"><path d="M-12 26 V-6 Q-12 -14 -4 -14 H6" strokeWidth="8" fill="none" /><polygon points="4,-27 24,-14 4,-1" stroke="none" /></g>{redBar}</>,
  ),
  nouturn: () => redC(
    <><g fill={INK} stroke={INK} strokeLinejoin="round"><path d="M-14 26 V-6 Q-14 -22 0 -22 Q14 -22 14 -6 V0" strokeWidth="8" fill="none" /><polygon points="3,-1 25,-1 14,15" stroke="none" /></g>{redBar}</>,
  ),
  noadel: () => redC(
    <g><g transform="translate(-19 4) scale(.62)"><Car c={RED} /></g><g transform="translate(19 4) scale(.62)"><Car /></g></g>,
  ),

  /* obligación (R-4xx) */
  sentido: () => blueC(<g transform="translate(0 4) scale(1.1)"><Arrow /></g>),
  paso: () => blueC(<g transform="rotate(-135) scale(1.05)"><Arrow /></g>),
  rotonda: () => blueC(<g transform="scale(1.4)"><Ring c="#fff" /></g>),
  ciclovia: () => blueC(<g transform="scale(.95)"><Bike c="#fff" /></g>),

  /* fin de prohibición (R-5xx) */
  finprohib: () => <><circle cx="60" cy="60" r="55" fill="#fff" stroke={GREY} strokeWidth="3" />{bars}</>,
  finadel: () => greyC(
    <g><g transform="translate(-19 4) scale(.62)"><Car c="#9a9a9a" /></g><g transform="translate(19 4) scale(.62)"><Car c="#9a9a9a" /></g></g>,
  ),

  /* indicación (S-) */
  autopista: () => sq(
    <g fill="none" stroke="#fff" strokeLinecap="round"><path d="M22 66 Q60 22 98 66" strokeWidth="7" /><path d="M52 52 L34 98 M68 52 L86 98" strokeWidth="5" /><path d="M60 54 V98" strokeWidth="4" strokeDasharray="8 6" /></g>,
  ),
  autovia: () => sq(
    <g fill="none" stroke="#fff" strokeLinecap="round"><path d="M22 66 Q60 22 98 66" strokeWidth="7" /><path d="M50 52 L32 98 M70 52 L88 98" strokeWidth="5" /><path d="M58 54 V98 M62 54 V98" strokeWidth="3" /></g>,
  ),
  pasopeat: () => sq(
    <g>
      <polygon points="60,24 98,92 22,92" fill="#fff" />
      <g transform="translate(60 64) scale(.6)"><Person /></g>
      <g fill={INK}><rect x="38" y="82" width="9" height="6" /><rect x="52" y="82" width="9" height="6" /><rect x="66" y="82" width="9" height="6" /></g>
    </g>,
  ),
  parking: () => sq(<text x="60" y="88" fontSize="72" fontWeight="800" textAnchor="middle" fill="#fff">P</text>),
  residencial: () => sq(
    <g fill="#fff" stroke="none">
      <path d="M22 62 L42 42 L62 62 V84 H22Z" />
      <rect x="37" y="68" width="10" height="16" fill={BLUE} />
      <g transform="translate(82 64) scale(.6)"><Person c="#fff" /></g>
      <g transform="translate(78 94) scale(.55)"><Car c="#fff" /></g>
    </g>,
  ),
  zona30: () => sq(
    <g>
      <text x="60" y="40" fontSize="19" fontWeight="800" textAnchor="middle" fill="#fff" letterSpacing="2">ZONA</text>
      <circle cx="60" cy="72" r="25" fill="#fff" stroke={RED} strokeWidth="6" />
      <text x="60" y="82" fontSize="27" fontWeight="800" textAnchor="middle" fill={INK}>30</text>
    </g>,
  ),
  carriles: () => sq(
    <g stroke="#fff" fill="#fff" strokeLinejoin="round">
      {[32, 60, 88].map((x) => <g key={x} transform={`translate(${x} 62) scale(.7)`}><Arrow /></g>)}
      <path d="M46 28 V96 M74 28 V96" strokeWidth="2.5" strokeDasharray="6 5" fill="none" />
    </g>,
  ),
  carrilbus: () => sq(<g><path d="M22 100 L40 30 M98 100 L80 30" stroke="#fff" strokeWidth="3" strokeDasharray="7 5" /><g transform="translate(0 -10) scale(1)"><Bus /></g></g>),
};

export const SIGN_KINDS = Object.keys(SIGNS);

/** Bare SVG for a sign kind; null if unknown. */
export function SignSvg({ kind, label = "", size = 112, name }: { kind: string; label?: string; size?: number; name: string }) {
  const draw = SIGNS[kind];
  if (!draw) return null;
  return (
    <svg viewBox="0 0 120 120" width={size} height={size} role="img" aria-label={name}>{draw(label)}</svg>
  );
}

/** The sign for a question; nothing if the kind is unknown. */
export function SignArt({ kind, label = "", size = 112, name }: { kind: string; label?: string; size?: number; name: string }) {
  if (!SIGNS[kind]) return null;
  return (
    <div className="qz-sign">
      <SignSvg kind={kind} label={label} size={size} name={name} />
    </div>
  );
}
