/**
 * What one client is allowed to know. Everything goes through the sim's own `canSee`, the same test
 * the client uses to paint the dark, so a modified client cannot draw soldiers or Walkers behind walls:
 * they are simply never sent.
 */
import { canSee, canSeeSoldier, type Soldier, type WarEvent, type World } from '../../src/app/warfare/sim/world';
import { isMachine } from '../../src/app/warfare/sim/machines';
import { bodyOf, everybody, seesPit } from '../../src/app/warfare/sim/arena';
import { handStats } from '../../src/app/warfare/sim/bag';
import { dailyOf } from '../../src/app/warfare/sim/challenges';
import { itemDef } from '../../src/app/warfare/sim/items';
import { TILE } from '../../src/app/warfare/sim/rules';
import { LOUD } from '../../src/app/warfare/sim/secret';
import { skyNoise } from '../../src/app/warfare/sim/weather';
import { GUN_NOISE } from '../../src/app/warfare/sim/zombies';
import { type BeastEvent, beastView, otherBeast } from '../../src/app/warfare/sim/forms';
import { partyOf, sameParty } from '../../src/app/warfare/sim/party';
import { raiding } from '../../src/app/warfare/sim/raid';
import { meDelta, type MeView, type PartyView, type SnapshotMsg, type SoldierView, type ZombieView } from '../../src/app/warfare/sim/protocol';

const r1 = (v: number) => Math.round(v * 10) / 10;
const r3 = (v: number) => Math.round(v * 1000) / 1000;

/** Between raids (sim/raid.ts) a soldier is out of the world: nobody sees them, and it is no window on those inside. */
const outside = (w: World, me: Soldier): boolean => !!w.raid && !me.alive;
const FOR_ALL: ReadonlySet<WarEvent['type']> = new Set(['kill', 'death', 'opening', 'raid'] as const);

const r2 = (v: number) => Math.round(v * 100) / 100;

/**
 * Your own soldier, rounded to what matters on screen (a tenth of a pixel, a hundredth of a second), so
 * an idle field stays equal from one snapshot to the next and drops out of the delta (sim/protocol.ts).
 */
export function meView(w: World, s: Soldier): MeView {
  const busy: MeView['busy'] = [r1(s.prying ?? 0), r1(s.cutting ?? 0), r1(s.boarding)];
  const daily = dailyOf(w, s);
  return {
    x: r1(s.x), y: r1(s.y), aim: r3(s.aim), hp: r1(s.hp), alive: s.alive, respawnAt: r2(s.respawnAt),
    guns: [[s.guns[0].id, s.guns[0].ammo], [s.guns[1].id, s.guns[1].ammo]],
    active: s.active, nextShotAt: r2(s.nextShotAt), reloadUntil: r2(s.reloadUntil), combatUntil: r2(s.combatUntil),
    shieldUntil: r2(s.shieldUntil), inSafe: s.inSafe, kills: s.kills, zombieKills: s.zombieKills, killedBy: s.killedBy,
    infectedUntil: s.infection ? r2(s.infection.until) : 0,
    stance: s.stance, armour: r1(s.armour), maxArmour: s.maxArmour, planks: s.planks,
    risen: s.risen ? [r2(s.risen.until), s.risen.swings ?? 0, s.risen.kills] : null,
    busy: busy.some(n => n > 0) ? busy : null, daily: [daily.day, ...daily.n], skills: s.skills ?? null, beast: beastView(w, s),
    ...((s.slowUntil ?? 0) > w.time ? { slowUntil: r2(s.slowUntil!) } : {}),
  };
}

/** Soldiers (alive, not `me`) and Walkers that `me` can see right now. */
export function visibleTo(w: World, me: Soldier): { s: SoldierView[]; z: ZombieView[] } {
  if (outside(w, me)) return { s: [], z: [] };
  const s: SoldierView[] = [];
  for (const o of everybody(w)) {
    if (o === me || !o.alive || !canSeeSoldier(w, me, o)) continue;
    // Standing and doing nothing is the default (the client reads it so when left out): bytes saved per soldier.
    const v: SoldierView = [o.id, r1(o.x), r1(o.y), r3(o.aim), Math.ceil(o.hp), o.active];
    const doing = o.risen ? 2 + (o.risen.swings ?? 0) : o.reloadUntil > w.time ? 1 : 0;
    if (o.beast?.on) v.push(o.stance, doing, otherBeast(o.beast.on));
    else if (doing) v.push(o.stance, doing); else if (o.stance !== 'stand') v.push(o.stance);
    s.push(v);
  }
  const z: ZombieView[] = [];
  for (const q of w.zombies) {
    if (!canSee(w, me, q.x, q.y)) continue;
    const v: ZombieView = [q.id, r1(q.x), r1(q.y), Math.ceil(q.hp), q.maxHp, q.heat];
    if (isMachine(q)) v.push(q.kind, q.targetId ? 1 : 0, r2(q.aim ?? 0)); else if (q.targetId) v.push(q.kind ?? 'walker', 1); else if (q.kind && q.kind !== 'walker') v.push(q.kind);
    z.push(v);
  }
  return { s, z };
}

/**
 * Events `me` may know about. Kills and deaths are public (the kill feed). A tracer is sent when you
 * fired it or any of it is in your sight; if its start is hidden it is cut back to where it enters
 * your sight, so a shot from the dark does not give away where the shooter stands.
 */
export function eventsFor(w: World, me: Soldier, events: readonly WarEvent[]): WarEvent[] {
  const out: WarEvent[] = [], gone = outside(w, me);
  for (const e of events) {
    if (gone && !FOR_ALL.has(e.type) && !Object.values(e).includes(me.id)) continue; // the shot that got them they still see
    switch (e.type) {
      case 'kill': case 'death': out.push(e); break;
      // Doors and windows are part of the map everyone shares (sim/houses.ts): every client keeps them in step.
      case 'opening': out.push(e); break;
      case 'ration': case 'skinReady': if (e.victim === me.id) out.push(e); break;
      // Prices on heads are public: that is the point of them.
      case 'bounty': out.push(e); break;
      case 'bite': if (e.target === me.id || sees(w, me, e.target)) out.push(e); break;
      case 'infected': if (e.victim === me.id || sees(w, me, e.victim)) out.push(e); break;
      case 'bitten': case 'cured': if (e.victim === me.id) out.push(e); break;
      case 'challenge': case 'basePay': case 'pet': case 'market': if (e.who === me.id) out.push(e); break;
      // Called out to the whole front, like the prices: a race needs everyone to know (sim/supply.ts).
      case 'supply': out.push(e); break;
      // Everyone hears whose banner goes up; that a point is under attack or lost is for the side that held it.
      case 'territory': if (e.what === 'taken' || e.who === me.id || (e.what !== 'pay' && e.who && sameParty(w, me.id, e.who))) out.push(e); break;
      case 'rank': if (e.who === me.id) out.push(e); break;
      // Friends share a horde (sim/horde.ts), and one that is coming is heard by whoever stands near.
      case 'horde': if (e.who === me.id || Math.hypot(e.x - me.x, e.y - me.y) < KING_NEAR) out.push(e); break;
      // Zombies vs Humans (sim/siege.ts): who turned and what comes is for everyone; a scream for whoever is near enough.
      case 'siege': out.push(e); break;
      // What the night hides: each step is said to everybody, the small things to whoever stands near.
      case 'secret': if (LOUD.has(e.what) || e.who === me.id || Math.hypot(e.x - me.x, e.y - me.y) < KING_NEAR) out.push(e); break;
      // The Raid (sim/raid.ts): who went in, got out or fell.
      case 'raid': out.push(e); break;
      case 'howl': if (Math.hypot(e.x - me.x, e.y - me.y) < BLAST_HEARD) out.push(e); break;
      // The zone battle (sim/battle.ts): who holds what is on everybody's map; a gun and a fall for whoever is near or sees it.
      case 'battle': out.push(e); break;
      case 'fired':
        if ([[e.x1, e.y1], [e.x2, e.y2]].some(([x, y]) => Math.hypot(x - me.x, y - me.y) < KING_NEAR || canSee(w, me, x, y))) out.push({ ...e, x1: Math.round(e.x1), y1: Math.round(e.y1), x2: Math.round(e.x2), y2: Math.round(e.y2) });
        break;
      case 'razed': if (Math.hypot(e.x - me.x, e.y - me.y) < BLAST_HEARD || canSee(w, me, e.x, e.y)) out.push(e); break;
      // The machines (sim/machines.ts): a blow that is drawn on the ground is for whoever stands near, or it would be no warning; the rest for who sees it.
      case 'machine': {
        const end = { x: e.x2 ?? e.x, y: e.y2 ?? e.y };
        if ((e.lands !== undefined && e.what !== 'boot' && [e, end].some(p => Math.hypot(p.x - me.x, p.y - me.y) < KING_NEAR)) || e.who === me.id || canSee(w, me, e.x, e.y) || canSee(w, me, end.x, end.y)) out.push({ ...e, x: r1(e.x), y: r1(e.y), ...(e.x2 === undefined ? {} : { x2: r1(end.x), y2: r1(end.y) }) });
        break;
      }
      case 'pop': if (canSee(w, me, e.x, e.y)) out.push(e); break;
      // Who went down in the pit is for those who see it; a payout for whoever it is paid to.
      case 'arena': if (e.what === 'down' ? seesPit(w, me) : e.who === me.id) out.push(e); break;
      case 'dayPrize': case 'season': if (e.who === me.id) out.push(e); break;
      // The King's and the Foreman's comings and goings are for everyone; their attacks for whoever sees him or stands where they land.
      case 'king': case 'foreman':
        if (e.lands === undefined && e.what !== 'stun') out.push(e);
        else if (Math.hypot(e.x - me.x, e.y - me.y) < KING_NEAR || canSee(w, me, e.x, e.y)) out.push(e);
        break;
      case 'hit': {
        const { fromX, fromY, by, dmg, armour, ...hit } = e;
        // Your own hit: how much it did, even on somebody you no longer see. Nobody else learns who fired or how hard.
        if (by === me.id && e.victim !== me.id) { out.push({ ...hit, by, dmg: r1(dmg ?? 0), ...(armour ? { armour } : {}) }); break; }
        if (!canSee(w, me, e.x, e.y)) break;
        if (e.victim !== me.id) out.push(hit);
        // Hit-direction arc: the exact source for a loud gun; a silenced one gives only a rough bearing.
        else if (!e.silenced) out.push({ ...hit, fromX, fromY });
        else out.push({ ...hit, ...roughFrom(me, fromX ?? me.x, fromY ?? me.y) });
        break;
      }
      case 'zombieKill': if (e.killer === me.id || canSee(w, me, e.x, e.y)) out.push(e); break;
      case 'blinded': if (e.victim === me.id) out.push(e); break;
      case 'throw': break; // throwsInSight: it may come into view after it was thrown
      // An explosion is heard streets away.
      case 'burst': case 'blast': if (Math.hypot(e.x - me.x, e.y - me.y) < BLAST_HEARD || canSee(w, me, e.x, e.y)) out.push(e); break;
      case 'beast': { const b = beastNews(w, me, e); if (b) out.push(b); break; }
      case 'swing': if (e.by === me.id || canSee(w, me, e.x, e.y)) out.push(e); break;
      case 'shot': {
        if (e.by === me.id || canSee(w, me, e.x1, e.y1)) { out.push(e); break; }
        const clipped = clipShot(w, me, e.x1, e.y1, e.x2, e.y2);
        if (clipped) out.push({ ...e, by: '', x1: clipped.x, y1: clipped.y });
        else { const h = heard(w, me, e); if (h) out.push(h); }
        break;
      }
    }
  }
  return out;
}

/**
 * Grenades in the air or on the ground, told to each player once, when they first could know: they see the throw, or
 * where it lies, or it lies close enough to hurt them. Who threw it is only for those who saw it leave the hand.
 */
export function throwsInSight(w: World, me: Soldier, told: Set<number>): WarEvent[] {
  const out: WarEvent[] = [];
  if (outside(w, me)) return out;
  for (const id of told) if (!w.arms.live.some(t => t.id === id)) told.delete(id);
  for (const t of w.arms.live) {
    if (told.has(t.id)) continue;
    const saw = t.by === me.id || canSee(w, me, t.x0, t.y0);
    const near = Math.hypot(t.x - me.x, t.y - me.y) < (itemDef(t.item)?.throwable?.radius ?? 0) + TILE;
    // Smoke stands taller than the walls and hides its own middle: once it is up, everyone in reach of it knows.
    const cloud = itemDef(t.item)?.throwable?.does === 'smoke' && w.time >= t.land && Math.hypot(t.x - me.x, t.y - me.y) < CLOUD_SEEN;
    if (!saw && !near && !cloud && !canSee(w, me, t.x, t.y)) continue;
    told.add(t.id);
    const e = { type: 'throw' as const, by: t.by, item: t.item, x0: t.x0, y0: t.y0, x: t.x, y: t.y, at: t.at, land: t.land, ends: t.ends };
    out.push(saw ? e : { ...e, by: '', x0: t.x, y0: t.y });
  }
  return out;
}

/** A charge is this long, and so is the longest shot of what players build; behind his back you still see the ground light up. */
const KING_NEAR = 14 * TILE;
/** A creature's howl, scream or slam carries this far. */
const BEAST_HEARD = 16 * TILE;
/** Further than anyone looks, so no smoke is missing from a browser that needs it. */
const CLOUD_SEEN = 30 * TILE;

/** How far off a grenade or a Bloater is still heard, and how roughly a shot in the dark is placed. */
const BLAST_HEARD = 50 * TILE, HEARD_GRID = 4 * TILE;
/** A shot carries to a listener this many times further than it draws the dead. */
const EARS = 2;

const sees = (w: World, me: Soldier, id: string): boolean => { const o = bodyOf(w, id); return !!o && canSeeSoldier(w, me, o); };

const rough = (v: number) => (Math.floor(v / HEARD_GRID) + 0.5) * HEARD_GRID;
/** A shot from out of sight, if the gun is loud enough to be heard from here: which gun, and roughly where. */
function heard(w: World, me: Soldier, e: Extract<WarEvent, { type: 'shot' }>): WarEvent | null {
  const s = bodyOf(w, e.by), gun = s ? handStats(w, s) : null;
  if (Math.hypot(e.x1 - me.x, e.y1 - me.y) > GUN_NOISE[e.weapon] * (gun?.noiseMul ?? 1) * skyNoise(w) * EARS) return null;
  return { type: 'heard', weapon: e.weapon, silenced: !!gun?.silenced, x: rough(e.x1), y: rough(e.y1) };
}

/**
 * A creature turned or made a move. Seen: all of it. Only where it lands seen (spit, a web, a leap over the wall): from where it
 * comes into sight, by nobody. Neither: heard some way off, like a gun, roughly where; of its shots only the machine's are that loud.
 */
function beastNews(w: World, me: Soldier, e: BeastEvent): BeastEvent | null {
  if (e.by === me.id || canSee(w, me, e.x, e.y)) return e;
  if (e.x2 !== undefined && e.y2 !== undefined) { const from = clipShot(w, me, e.x, e.y, e.x2, e.y2); if (from) return { ...e, by: '', x: from.x, y: from.y }; }
  if (Math.hypot(e.x - me.x, e.y - me.y) > BEAST_HEARD || (e.what === 'shot' && e.form !== 'machine')) return null;
  return { type: 'beast', what: e.what, by: '', form: e.form, x: rough(e.x), y: rough(e.y) };
}

/** Walk back from the shot's end toward its start while still in sight; null if the end is hidden. */
function clipShot(w: World, me: Soldier, x1: number, y1: number, x2: number, y2: number): { x: number; y: number } | null {
  if (!canSee(w, me, x2, y2)) return null;
  const len = Math.hypot(x1 - x2, y1 - y2);
  const n = Math.ceil(len / 16);
  let x = x2, y = y2;
  for (let i = 1; i <= n; i++) {
    const k = Math.min(1, (i * 16) / len);
    const px = x2 + (x1 - x2) * k, py = y2 + (y1 - y2) * k;
    if (!canSee(w, me, px, py)) break;
    x = px; y = py;
  }
  return { x, y };
}

/** Do these two of one party share the ground? Not when they fight on two sides, or one of them waits at the Raid's gate. */
export function besideMe(w: World, me: string, mate: string): boolean {
  const o = w.soldiers.get(mate);
  return !!o && (!w.raid || raiding(o)) && (!(w.siege || w.battle) || sameParty(w, me, mate));
}

/**
 * Your party, members' positions included even behind walls (they are your team: position only,
 * never their aim, health or gun). Null when you are in no party.
 */
export function partyView(w: World, me: Soldier): PartyView | null {
  const p = partyOf(w, me.id);
  if (!p) return null;
  const m: PartyView['m'] = [];
  for (const id of p.members) {
    const o = w.soldiers.get(id);
    if (o && (o === me || besideMe(w, me.id, id))) m.push([o.id, o.name, r1(o.x), r1(o.y), o.alive ? 1 : 0]);
  }
  return { id: p.id, k: p.kills, z: p.zombieKills, m };
}

/**
 * One client's snapshot. `lastMe` is the view of their soldier sent last time (null for their first
 * snapshot): only the fields that changed are sent. Keep the returned `full` for the next call.
 */
export function snapshotFor(w: World, me: Soldier, ack: number, events: readonly WarEvent[], lastMe: MeView | null = null): { msg: SnapshotMsg; full: MeView } {
  const { s, z } = visibleTo(w, me);
  const party = partyView(w, me);
  const full = meView(w, me);
  return { msg: { t: r3(w.time), ack, me: meDelta(lastMe, full), s, z, e: eventsFor(w, me, events), ...(party ? { party } : {}) }, full };
}

/** A silenced hit: a point 300 px out on a bearing up to ±60° off the true one, so the arc is vague. */
function roughFrom(me: Soldier, fx: number, fy: number): { fromX: number; fromY: number } {
  const a = Math.atan2(fy - me.y, fx - me.x) + (Math.random() * 2 - 1) * (Math.PI / 3);
  return { fromX: me.x + Math.cos(a) * 300, fromY: me.y + Math.sin(a) * 300 };
}
