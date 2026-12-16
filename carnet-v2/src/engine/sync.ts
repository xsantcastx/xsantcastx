// Merging two saves of the same learner (this device + the copy in their account), so progress
// made on the phone and on the PC adds up instead of one overwriting the other. Pure.
import type { Answer, State } from "./types";

const maxMap = (a?: Record<string, number>, b?: Record<string, number>) => {
  if (!a && !b) return undefined;
  const out: Record<string, number> = { ...a };
  for (const [k, v] of Object.entries(b ?? {})) out[k] = Math.max(out[k] ?? 0, v);
  return out;
};
const total = (x?: Answer) => (x ? x[0] + x[1] : 0);

/** The richer save (more XP) leads for single-value choices; counts and histories are combined. */
export function mergeStates(a: State, b: State): State {
  const [p, o] = (b.g?.xp ?? 0) > (a.g?.xp ?? 0) ? [b, a] : [a, b];
  const ans: State["ans"] = { ...o.ans };
  for (const [id, x] of Object.entries(p.ans)) {
    const y = ans[id];
    if (!y) { ans[id] = x; continue; }
    const lead = total(x) >= total(y) ? x : y;
    ans[id] = [Math.max(x[0], y[0]), Math.max(x[1], y[1]), lead[2], lead[3], lead[4]];
  }
  const seen = new Set<number>();
  const sims = [...p.sims, ...o.sims].filter((m) => (seen.has(m.d) ? false : (seen.add(m.d), true))).sort((x, y) => x.d - y.d);
  const g = p.g || o.g ? {
    ...(o.g ?? {}), ...(p.g ?? {}),
    xp: Math.max(p.g?.xp ?? 0, o.g?.xp ?? 0),
    best: Math.max(p.g?.best ?? 0, o.g?.best ?? 0),
    bd: Math.max(p.g?.bd ?? p.g?.days ?? 0, o.g?.bd ?? o.g?.days ?? 0),
    b: { ...(o.g?.b ?? {}), ...(p.g?.b ?? {}) },
    alias: p.g?.alias ?? o.g?.alias,
  } as State["g"] : undefined;
  const gm = p.gm || o.gm ? {
    ...(o.gm ?? {}), ...(p.gm ?? {}),
    gems: p.gm?.gems ?? o.gm?.gems ?? 0,
    own: [...new Set([...(p.gm?.own ?? []), ...(o.gm?.own ?? [])])],
    wear: { ...(o.gm?.wear ?? {}), ...(p.gm?.wear ?? {}) },
  } as State["gm"] : undefined;
  return {
    ...o, ...p,
    ans, sims, g, gm,
    round: Math.max(p.round ?? 0, o.round ?? 0),
    upd: Math.max(p.upd ?? 0, o.upd ?? 0),
    exam: p.exam ?? o.exam ?? null,
    onb: p.onb ?? o.onb,
    act: maxMap(p.act, o.act), xd: maxMap(p.xd, o.xd), mg: maxMap(p.mg, o.mg),
    fz: p.fz || o.fz ? [...new Set([...(p.fz ?? []), ...(o.fz ?? [])])] : undefined,
    lg: p.lg && o.lg ? (p.lg.tier >= o.lg.tier ? p.lg : o.lg) : p.lg ?? o.lg,
  };
}
