// Weekly league. Groups of 20 (the learner + 19 simulated rivals; no backend yet).
// Pure and deterministic: the same state and clock always give the same table.
import type { State } from "./types";
import { weekId, weekXp } from "./game";

export const GROUP_SIZE = 20;
export const PROMOTE = 5;
export const DEMOTE = 3;
export const TIER_COUNT = 7;
export const TOP_TIER = TIER_COUNT - 1;
/** Diamante has nowhere to go up to: finishing in the top 3 is the goal. */
export const DIAMOND_GOAL = 3;

export interface Standing {
  tier: number; // 0 Hierro .. 6 Diamante
  pos: number; // 1-based
  rows: { alias: string; xp: number; me: boolean }[];
  endsAt: Date; // Sunday 23:59 Madrid of this week
  zone: "up" | "stay" | "down";
  /** XP gap to the place above (0 if first). */ gapUp: number;
}

export const ME_ALIAS = "Tú";

const NICKS = [
  "ReyDeLaRotonda", "PatiVLC", "Marta_04", "FrenoYAncla", "CarrilIzquierdo", "ElDelSeat600", "Paellera_Veloz",
  "StopSinPrisa", "Cedeelpaso", "TurboHuerta", "ValenciaCentro", "Semaforo_Verde", "RotondaInfinita",
  "MascletaDeMarcha", "ArrozAlVolante", "LaDelRetrovisor", "ClaxonSuave", "AparcaEnBatería", "Pisaelembrague",
  "CintoPuesto", "NorteSurCV", "ElDeLaItv", "DobleEmbrague", "PrimeraPuesta", "TerceraMarcha", "AlbuferaRoad",
  "RondaNorte", "PlazaDelAyto", "Marchaatrás", "LuzDeCruce", "Intermitente_Ya", "EspejoLateral", "SinPrisaPeroSin",
  "ElPeatónFeliz", "BenimacletBlues", "RuzafaDriver", "CabanyalRider", "TuriaCarril", "ChoferDeFallas", "ElTestDeLaDGT",
];

/** Small deterministic generator (mulberry32) from a string seed. */
function rng(seed: string): () => number {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) { h = Math.imul(h ^ seed.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (((t ^ (t >>> 14)) >>> 0)) / 4294967296;
  };
}

/** Stable per-device id: when the learner first answered (never changes), else 0. */
const deviceId = (s: State) => s.g?.b?.first ?? s.sims[0]?.d ?? 0;

const DAY = 864e5;
/** Monday 00:00 (local) of the week containing d. */
export function weekStart(d: Date): Date {
  const idx = (d.getDay() + 6) % 7;
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - idx, 0, 0, 0, 0);
}
/** Sunday 23:59 (local) of the week containing d. */
export function weekEnd(d: Date): Date {
  const idx = (d.getDay() + 6) % 7;
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + (6 - idx), 23, 59, 0, 0);
}

/** Rival pace: last week's XP when known, else a default that grows with the tier. */
function pace(s: State, tier: number): number {
  const last = s.lg?.last?.xp ?? 0;
  return last > 0 ? last : 150 + tier * 90;
}

function build(s: State, start: Date, tier: number, myXp: number, frac: number): Standing {
  const id = weekId(start);
  const r = rng(`${id}|${tier}|${deviceId(s)}`);
  const base = pace(s, tier);
  const mine = s.g?.alias || ME_ALIAS;
  const pool = NICKS.filter((n) => n !== mine);
  // Deterministic shuffle, then take the first 19.
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  const rivals = pool.slice(0, GROUP_SIZE - 1).map((alias, i) => {
    const factor = 0.3 + r() * 1.4; // 0.3x .. 1.7x of the learner's pace
    const wobble = 0.85 + r() * 0.3; // some rivals sprint late, others early
    const f = Math.min(1, Math.max(0, frac));
    return { alias, xp: Math.round(base * factor * Math.min(1, f * (f < 1 ? wobble : 1))), me: false, i };
  });
  const all = [{ alias: mine, xp: myXp, me: true, i: -1 }, ...rivals];
  // XP desc; ties: the learner first, then fixed rival order.
  all.sort((a, b) => b.xp - a.xp || a.i - b.i);
  const rows = all.map(({ alias, xp, me }) => ({ alias, xp, me }));
  const idx = rows.findIndex((x) => x.me);
  const pos = idx + 1;
  const up = tier < TOP_TIER ? pos <= PROMOTE && myXp > 0 : pos <= DIAMOND_GOAL && myXp > 0;
  const down = tier > 0 && pos > GROUP_SIZE - DEMOTE;
  return {
    tier, pos, rows, endsAt: weekEnd(start),
    zone: down ? "down" : up ? "up" : "stay",
    gapUp: idx > 0 ? Math.max(0, rows[idx - 1].xp - myXp) : 0,
  };
}

export function standing(s: State, now: Date): Standing {
  const start = weekStart(now);
  const frac = (now.getTime() - start.getTime()) / (7 * DAY);
  return build(s, start, s.lg?.tier ?? 0, s.g ? weekXp(s.g, now) : 0, frac);
}

/** Settles any finished week into s.lg (tier change + s.lg.last). Pure. */
export function settle(s: State, now: Date): State {
  const cur = weekId(now);
  if (!s.lg) return { ...s, lg: { tier: 0, week: cur } };
  const old = s.lg.week;
  if (old >= cur) return s;
  // Rebuild the old week's final table. Any day of that week gives the same Monday: use its id.
  const [y, w] = old.split("-W").map(Number);
  const jan4 = new Date(y, 0, 4);
  const monday = new Date(jan4.getFullYear(), 0, 4 - ((jan4.getDay() + 6) % 7) + (w - 1) * 7);
  const xp = s.g?.wk?.id === old ? s.g.wk.xp : 0;
  const fin = build(s, monday, s.lg.tier, xp, 1);
  const to = fin.zone === "up" && fin.tier < TOP_TIER ? fin.tier + 1 : fin.zone === "down" ? fin.tier - 1 : fin.tier;
  return { ...s, lg: { tier: to, week: cur, last: { week: old, from: fin.tier, to, pos: fin.pos, xp } } };
}

/** The last week's result if the learner hasn't seen it yet. */
export function pendingResult(s: State) {
  const l = s.lg?.last;
  return l && !l.seen ? l : null;
}
