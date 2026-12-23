/**
 * territory.ts — eight points in the ruins to take and hold: stand in the circle and your banner goes up, and while it
 * flies the point pays you and your party Scrap every minute, straight to the bank.
 *
 * Domination as the genre settled it (researched 2026-12-23: Fortnite Creative's capture areas, Call of Duty's
 * Domination): seconds to pull a flag down and as long again to raise yours, friends make it faster, one enemy in the
 * circle stops it, and a point left half taken drifts back. A contested point keeps paying whoever holds it.
 *
 * A point belongs to whoever planted the banner, and to whoever is in their party now. Leave the front and it passes to
 * a friend still there, or comes down: no Scrap while away. The bots want them too, a player's most of all.
 *
 * Every banner up, banner down and pay day is a ledger row. Pure TypeScript, no DOM: the server runs it too.
 */
import { record } from './ledger';
import { partyOf, sameParty } from './party';
import { heatAt, TILE } from './rules';
import type { Soldier, World } from './world';

export const TERRITORY = {
  /** The circle: seven tiles across, a whole street crossing, so it can be held from cover and not only on the spot. */
  radius: 3.5 * TILE,
  /** Seconds to pull a banner down, and the same again to raise yours (Fortnite Creative's default of 5 and 5). */
  turn: 5,
  /** Each friend beside you adds half a pair of hands (Fortnite Creative: 1.5 times per extra player). */
  friend: 0.5,
  /** Scrap a minute for a point near Haven, and in the outer ring (design doc: outer pays 1.5 times). */
  pay: 2, payOuter: 3,
  /** Where the outer ring starts. */
  outerHeat: 3,
  /** Only a side's best three points pay, 9 a minute at most: running flags all hour (540) must not beat playing the whole game (about 650). */
  paid: 3,
  payEvery: 60,
  /** Seconds between the bots' tries, how long one bot keeps at it, and the quiet a fresh banner gets first: walked away from, it pays for about 8 minutes (measured; with 60 s of quiet it was 2, not worth the trip). */
  raidEvery: 45, raidFor: 60, calm: 420,
  /** The holder hears about the same point under attack at most this often. */
  warnEvery: 20,
} as const;

export interface TerritoryDef { id: string; x: number; y: number }
const at = (id: string, tx: number, ty: number): TerritoryDef => ({ id, x: tx * TILE, y: ty * TILE });
/** The design doc's eight, each on a street crossing with open ground all round (territory.spec.ts walks them). */
export const TERRITORIES: readonly TerritoryDef[] = [
  at('docks', 85.5, 49.5), at('plant', 85.5, 25.5), at('rail', 61.5, 25.5), at('woods', 25.5, 25.5),
  at('base', 13.5, 49.5), at('suburbs', 37.5, 73.5), at('mall', 49.5, 85.5), at('hospital', 73.5, 73.5),
];
export const payOf = (d: TerritoryDef): number => (heatAt(d.x, d.y) >= TERRITORY.outerHeat ? TERRITORY.payOuter : TERRITORY.pay);

// ── Banners ────────────────────────────────────────────────────────────────

export interface Banner { id: string; cloth: string; mark: string; /** Points taken before it is yours. */ caps: number; /** Or: a day won on the leaderboard. */ day?: true; /** Or: far enough in this season (sim/season.ts). */ season?: number }
/** Earned by taking points, never bought. The first is everyone's; the skull takes a few weeks of evenings; the crown is a day at the top of the board. */
export const BANNERS: readonly Banner[] = [
  { id: 'plain', cloth: '#6b5a3c', mark: '#d8c49a', caps: 0 },
  { id: 'claw', cloth: '#3f4a2c', mark: '#cfd6a8', caps: 3 },
  { id: 'flame', cloth: '#7a3413', mark: '#ffb45e', caps: 10 },
  { id: 'swords', cloth: '#26394f', mark: '#b9cfe6', caps: 25 },
  { id: 'skull', cloth: '#1d1a1a', mark: '#d9d2c4', caps: 60 },
  { id: 'crown', cloth: '#5c1420', mark: '#f0c95a', caps: 0, day: true },
  { id: 'atom', cloth: '#22331a', mark: '#b9f25a', caps: 0, season: 1 },
];
/** A soldier's banner: the one they fly and how many points they ever took. */
export interface BannerState { on: string; caps: number }
export const bannerDef = (id: string | undefined): Banner => BANNERS.find(b => b.id === id) ?? BANNERS[0];
export const bannerOf = (s: Soldier): BannerState => s.banner ?? { on: 'plain', caps: 0 };
export const hasBanner = (s: Soldier, b: Banner): boolean => (b.season ? !!s.season?.won.includes(b.season) : b.day ? !!s.days?.length : bannerOf(s).caps >= b.caps);

/** Fly another banner you have earned; the points you planted change with it. */
export function setBanner(w: World, s: Soldier, id: string): boolean {
  const b = BANNERS.find(k => k.id === id), was = bannerOf(s);
  if (!b || was.on === id || !hasBanner(s, b)) return false;
  s.banner = { ...was, on: id };
  for (const h of w.territory.holds) if (h.by === s.id) h.banner = id;
  record(w.ledger, { t: w.time, kind: 'banner', actor: s.id, name: id, x: s.x, y: s.y });
  return true;
}

/** A saved banner (untrusted): known, earned, and a whole count. */
export function readBanner(raw: unknown, days: readonly number[], won: readonly number[] = []): BannerState | undefined {
  const b = raw as Partial<BannerState> | null | undefined;
  if (!b || typeof b !== 'object') return undefined;
  const caps = typeof b.caps === 'number' && Number.isFinite(b.caps) && b.caps > 0 ? Math.floor(b.caps) : 0;
  const def = BANNERS.find(k => k.id === b.on);
  return { caps, on: def && (def.season ? won.includes(def.season) : def.day ? days.length > 0 : caps >= def.caps) ? def.id : 'plain' };
}

// ── The points ─────────────────────────────────────────────────────────────

export interface Hold {
  /** Who planted the banner that is up, and their name and banner (kept here: online you may not see them). */
  by: string | null;
  name: string;
  banner: string;
  /** How far up the pole the banner is, 0 to 1. Theirs while `by` is set, otherwise `rising`'s. */
  up: number;
  /** Who is raising theirs on an empty pole. */
  rising: string | null;
  /** Two sides in the circle: nothing moves. */
  halted: boolean;
  /** When it was taken, and when its holder was last warned. */
  since: number;
  warned: number;
}

export interface TerritoryState {
  holds: Hold[];
  /** The minute last paid for. */
  minute: number;
  /** The bots on their way to a point, and when the next one sets out. */
  raids: { bot: string; at: number; until: number }[];
  raidAt: number;
  raidNo: number;
}

const empty = (): Hold => ({ by: null, name: '', banner: 'plain', up: 0, rising: null, halted: false, since: 0, warned: -Infinity });
export const createTerritory = (t: number): TerritoryState => ({ holds: TERRITORIES.map(empty), minute: Math.floor(t / TERRITORY.payEvery), raids: [], raidAt: t + TERRITORY.raidEvery, raidNo: 0 });

/** A new front: the bots already hold every other point, so there is something to take from the first minute. */
export function claimForBots(w: World): void {
  const bots = [...w.soldiers.values()].filter(s => s.bot);
  if (bots.length) w.territory.holds.forEach((h, i) => {
    if (i % 2) return;
    const s = bots[(i / 2) % bots.length];
    Object.assign(h, { by: s.id, name: s.name, banner: BANNERS[1 + ((i / 2) % 4)].id, up: 1, since: w.time });
  });
}

/** Is this point theirs: planted by them, or by somebody in their party? */
export const holdsIt = (w: World, h: Hold, id: string): boolean => h.by !== null && (h.by === id || sameParty(w, id, h.by));
const sameSide = (w: World, a: string, b: string): boolean => a === b || sameParty(w, a, b);

/** The point whose circle a soldier stands in, or -1. */
export const territoryAt = (x: number, y: number): number => TERRITORIES.findIndex(d => Math.hypot(d.x - x, d.y - y) < TERRITORY.radius);

/** Scrap a minute for a soldier now: their side's best points, up to three. */
export function incomeOf(w: World, id: string): number {
  return TERRITORIES.filter((_, i) => holdsIt(w, w.territory.holds[i], id)).map(payOf).sort((a, b) => b - a).slice(0, TERRITORY.paid).reduce((n, p) => n + p, 0);
}

/** Each step: who stands where, what goes up or down, pay day, and the bots' next try. */
export function territoryTick(w: World, dt: number): void {
  const inside: Soldier[][] = TERRITORIES.map(() => []);
  for (const s of w.soldiers.values()) {
    if (!s.alive || s.risen) continue;
    const i = territoryAt(s.x, s.y);
    if (i >= 0) inside[i].push(s);
  }
  w.territory.holds.forEach((h, i) => turn(w, i, h, inside[i], dt));
  const minute = Math.floor(w.time / TERRITORY.payEvery);
  if (minute !== w.territory.minute) { w.territory.minute = minute; payDay(w); }
  raids(w);
}

function turn(w: World, i: number, h: Hold, here: readonly Soldier[], dt: number): void {
  if (h.by && !w.soldiers.has(h.by)) comeDown(w, i, h);
  const lead = here[0];
  h.halted = here.some(s => !sameSide(w, s.id, lead.id));
  if (h.halted) return;
  const step = dt / TERRITORY.turn, push = step * (1 + TERRITORY.friend * (here.length - 1));
  if (h.by) {
    if (!lead || holdsIt(w, h, lead.id)) { h.up = Math.min(1, h.up + step); return; }
    if (w.time - h.warned >= TERRITORY.warnEvery) { h.warned = w.time; tell(w, 'attack', i, lead, h.by); }
    h.up -= push;
    if (h.up > 0) return;
    const was = h.by;
    Object.assign(h, empty(), { rising: lead.id, name: lead.name, banner: bannerOf(lead).on });
    tell(w, 'lost', i, lead, was);
    return;
  }
  if (!lead || (h.rising && !sameSide(w, h.rising, lead.id))) {
    // Nobody at the rope, or somebody else at it: what was raised comes down first.
    h.up = Math.max(0, h.up - (lead ? push : step));
    if (!h.up) h.rising = null;
    if (!lead || h.rising) return;
  }
  h.rising ??= lead.id;
  h.banner = bannerOf(w.soldiers.get(h.rising) ?? lead).on;
  h.up += push;
  if (h.up < 1) return;
  Object.assign(h, { by: lead.id, name: lead.name, banner: bannerOf(lead).on, up: 1, rising: null, since: w.time, warned: -Infinity });
  for (const s of here) if (!s.bot) { const b = bannerOf(s); s.banner = { ...b, caps: b.caps + 1 }; s.invRev = (s.invRev ?? 0) + 1; }
  tell(w, 'taken', i, lead);
}

/** Whoever planted it is gone from the front, with no friend left to take it over (`leaveTerritory`). */
function comeDown(w: World, i: number, h: Hold): void {
  record(w.ledger, { t: w.time, kind: 'territory', actor: h.by!, name: `left:${TERRITORIES[i].id}`, x: TERRITORIES[i].x, y: TERRITORIES[i].y });
  Object.assign(h, empty());
}

/** Before a soldier leaves the front (and their party): their points go to a friend who stays. */
export function leaveTerritory(w: World, id: string): void {
  const heir = partyOf(w, id)?.members.map(m => w.soldiers.get(m)).find(m => m && m.id !== id);
  if (!heir) return;
  for (const h of w.territory.holds) if (h.by === id) Object.assign(h, { by: heir.id, name: heir.name, banner: bannerOf(heir).on });
}

function payDay(w: World): void {
  for (const s of w.soldiers.values()) {
    const n = s.bot ? 0 : incomeOf(w, s.id);
    if (!n) continue;
    s.scrap = (s.scrap ?? 0) + n;
    w.events.push({ type: 'territory', what: 'pay', site: '', who: s.id, n });
    record(w.ledger, { t: w.time, kind: 'territoryPay', actor: s.id, n, x: s.x, y: s.y });
  }
}

export type TerritoryNews = 'taken' | 'attack' | 'lost' | 'pay';

/** `who`: the holder it is news for (attack, lost). */
function tell(w: World, what: TerritoryNews, i: number, by: Soldier, who?: string): void {
  const { id, x, y } = TERRITORIES[i];
  w.events.push({ type: 'territory', what, site: id, by: by.id, byName: by.name, ...(who ? { who } : {}) });
  if (what !== 'attack') record(w.ledger, { t: w.time, kind: 'territory', actor: by.id, name: `${what}:${id}`, ...(who ? { target: who } : {}), x, y });
}

// ── The bots ───────────────────────────────────────────────────────────────

/**
 * Every little while the nearest free bot sets out for a point: a player's two times in three, otherwise an empty one or
 * another bot's. The more a player's side holds, the more come at once (up to three), so nobody keeps the whole city.
 */
function raids(w: World): void {
  const st = w.territory;
  st.raids = st.raids.filter(r => {
    const s = w.soldiers.get(r.bot);
    return !!s?.alive && !s.risen && w.time < r.until && st.holds[r.at].by !== r.bot;
  });
  if (w.time < st.raidAt) return;
  st.raidAt = w.time + TERRITORY.raidEvery;
  const no = st.raidNo++;
  const human = (h: Hold) => !!h.by && w.soldiers.get(h.by)?.bot === false;
  const held = st.holds.filter(human).length, busy = new Set(st.raids.map(r => r.at));
  const open = st.holds.map((h, i) => ({ h, i })).filter(({ h, i }) => !busy.has(i) && w.time - h.since >= TERRITORY.calm);
  for (let left = Math.min(3, Math.max(1, Math.ceil(held / 2))) - st.raids.length; left > 0 && open.length; left--) {
    const theirs = open.filter(o => human(o.h)), list = theirs.length && no % 3 < 2 ? theirs : open;
    const { i } = list[(no * 5 + left) % list.length];
    const bot = [...w.soldiers.values()].filter(s => s.bot && s.alive && !s.risen && !partyOf(w, s.id) && st.holds[i].by !== s.id && !st.raids.some(r => r.bot === s.id))
      .sort((a, b) => far(a, i) - far(b, i))[0];
    if (!bot) return;
    st.raids.push({ bot: bot.id, at: i, until: w.time + TERRITORY.raidFor });
    open.splice(open.findIndex(o => o.i === i), 1);
  }
}
const far = (s: Soldier, i: number): number => Math.hypot(s.x - TERRITORIES[i].x, s.y - TERRITORIES[i].y);

/** Where a bot on its way to a point should head; null for the rest. */
export function territoryGoal(w: World, s: Soldier): TerritoryDef | null {
  const r = w.territory.raids.find(q => q.bot === s.id);
  return r ? TERRITORIES[r.at] : null;
}
