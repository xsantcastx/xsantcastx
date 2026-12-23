/**
 * What one client is allowed to know. Everything goes through the sim's own `canSee`, the same test
 * the client uses to paint the dark, so a modified client cannot draw soldiers or Walkers behind walls:
 * they are simply never sent.
 */
import { canSee, canSeeSoldier, type Soldier, type WarEvent, type World } from '../../src/app/warfare/sim/world';
import { partyOf } from '../../src/app/warfare/sim/party';
import { meDelta, type MeView, type PartyView, type SnapshotMsg, type SoldierView, type ZombieView } from '../../src/app/warfare/sim/protocol';

const r1 = (v: number) => Math.round(v * 10) / 10;
const r3 = (v: number) => Math.round(v * 1000) / 1000;

const r2 = (v: number) => Math.round(v * 100) / 100;

/**
 * Your own soldier, rounded to what matters on screen (a tenth of a pixel, a hundredth of a second), so
 * an idle field stays equal from one snapshot to the next and drops out of the delta (sim/protocol.ts).
 */
export function meView(s: Soldier): MeView {
  return {
    x: r1(s.x), y: r1(s.y), aim: r3(s.aim), hp: r1(s.hp), alive: s.alive, respawnAt: r2(s.respawnAt),
    guns: [[s.guns[0].id, s.guns[0].ammo], [s.guns[1].id, s.guns[1].ammo]],
    active: s.active, nextShotAt: r2(s.nextShotAt), reloadUntil: r2(s.reloadUntil), combatUntil: r2(s.combatUntil),
    shieldUntil: r2(s.shieldUntil), inSafe: s.inSafe, kills: s.kills, zombieKills: s.zombieKills, killedBy: s.killedBy,
    infectedUntil: s.infection ? r2(s.infection.until) : 0,
  };
}

/** Soldiers (alive, not `me`) and Walkers that `me` can see right now. */
export function visibleTo(w: World, me: Soldier): { s: SoldierView[]; z: ZombieView[] } {
  const s: SoldierView[] = [];
  for (const o of w.soldiers.values()) {
    if (o === me || !o.alive || !canSeeSoldier(w, me, o)) continue;
    // Standing is the default (the client reads a missing stance as 'stand'): 6 bytes saved per soldier.
    s.push(o.stance === 'stand' ? [o.id, r1(o.x), r1(o.y), r3(o.aim), Math.ceil(o.hp), o.active] : [o.id, r1(o.x), r1(o.y), r3(o.aim), Math.ceil(o.hp), o.active, o.stance]);
  }
  const z: ZombieView[] = [];
  for (const q of w.zombies) {
    if (!canSee(w, me, q.x, q.y)) continue;
    z.push([q.id, r1(q.x), r1(q.y), Math.ceil(q.hp), q.maxHp, q.heat]);
  }
  return { s, z };
}

/**
 * Events `me` may know about. Kills and deaths are public (the kill feed). A tracer is sent when you
 * fired it or any of it is in your sight; if its start is hidden it is cut back to where it enters
 * your sight, so a shot from the dark does not give away where the shooter stands.
 */
export function eventsFor(w: World, me: Soldier, events: readonly WarEvent[]): WarEvent[] {
  const out: WarEvent[] = [];
  for (const e of events) {
    switch (e.type) {
      case 'kill': case 'death': out.push(e); break;
      // Doors and windows are part of the map everyone shares (sim/houses.ts): every client keeps them in step.
      case 'opening': out.push(e); break;
      case 'ration': case 'skinReady': if (e.victim === me.id) out.push(e); break;
      // Prices on heads are public: that is the point of them.
      case 'bounty': out.push(e); break;
      case 'bite': if (e.target === me.id) out.push(e); break;
      case 'hit': {
        if (!canSee(w, me, e.x, e.y)) break;
        if (e.victim === me.id) {
          // Hit-direction arc: the exact source for a loud gun; a silenced one gives only a rough bearing.
          if (!e.silenced) out.push(e);
          else { const { fromX, fromY, ...rest } = e; out.push({ ...rest, ...roughFrom(me, fromX ?? me.x, fromY ?? me.y) }); }
        } else {
          const { fromX: _x, fromY: _y, ...rest } = e; out.push(rest);
        }
        break;
      }
      case 'zombieKill': if (e.killer === me.id || canSee(w, me, e.x, e.y)) out.push(e); break;
      // A grenade is seen where it lands; who threw it only by those who see the thrower.
      case 'throw':
        if (e.by === me.id || canSee(w, me, e.x0, e.y0)) out.push(e);
        else if (canSee(w, me, e.x, e.y)) out.push({ ...e, by: '', x0: e.x, y0: e.y });
        break;
      case 'burst': if (canSee(w, me, e.x, e.y)) out.push(e); break;
      case 'swing': if (e.by === me.id || canSee(w, me, e.x, e.y)) out.push(e); break;
      case 'shot': {
        if (e.by === me.id || canSee(w, me, e.x1, e.y1)) { out.push(e); break; }
        const clipped = clipShot(w, me, e.x1, e.y1, e.x2, e.y2);
        if (clipped) out.push({ ...e, by: '', x1: clipped.x, y1: clipped.y });
        break;
      }
    }
  }
  return out;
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
    if (o) m.push([o.id, o.name, r1(o.x), r1(o.y), o.alive ? 1 : 0]);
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
  const full = meView(me);
  return { msg: { t: r3(w.time), ack, me: meDelta(lastMe, full), s, z, e: eventsFor(w, me, events), ...(party ? { party } : {}) }, full };
}

/** A silenced hit: a point 300 px out on a bearing up to ±60° off the true one, so the arc is vague. */
function roughFrom(me: Soldier, fx: number, fy: number): { fromX: number; fromY: number } {
  const a = Math.atan2(fy - me.y, fx - me.x) + (Math.random() * 2 - 1) * (Math.PI / 3);
  return { fromX: me.x + Math.cos(a) * 300, fromY: me.y + Math.sin(a) * 300 };
}
