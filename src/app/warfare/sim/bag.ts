/**
 * bag.ts — what a soldier does with their items: the Bag screen's drags and clicks, sent to the server
 * as BagOps (sim/protocol.ts sanitizes them), and the glue between the bag and the sim (guns in hand,
 * armour from gear, ammo for reloads, medicine).
 *
 * Rules (one plain action each, everything consistent):
 * - Drag anywhere in the grid to move; R turns it. Drop a stack on the same item to top it up.
 * - Drag onto a body slot to wear or hold it; whatever was there goes back to the bag.
 * - Drag an attachment onto a gun (in hand or in the bag) to fit it to its mount; the one it replaces
 *   comes back to the bag. Attachments stay on the gun for good (they go with it if it is taken).
 * - Right-click (long-press on a phone) to use medicine, to fit, or to take from the ground.
 * Pure TypeScript, no DOM: the server runs it too.
 */
import type { BuildId } from './builds';
import { type ArenaOp, arenaOp } from './arena';
import { siegeArms, type SiegeOp, siegeOp } from './siege';
import { type BattleOp, battleOp, topUp } from './battle';
import { type BringOp, bringOp } from './bring';
import { tempered } from './anvil';
import type { RaidOp } from './raid';
import { type BasePayOp, takeBasePay } from './basepay';
import { readyThrowable } from './arms';
import { gunRecord, nameGun } from './guns';
import {
  addToBag, bagRows, blockFree, createInventory, equip, equipped, inBag, type Inventory, type ItemInst, moveInBag, newItem, release, rowsEmptyFrom, slotOf,
} from './inventory';
import { ammoFor, ARMOUR_CAP, type EquipSlot, EQUIP_SLOTS, fits, GEAR_SLOTS, gunStats, type GunStats, HEARTBEAT_RANGE, itemDef, type Mount, MOUNTS } from './items';
import { sameParty } from './party';
import { record } from './ledger';
import { dropItem, LOOT_REACH, materialise, sizer, spill, takeFromPile } from './loot';
import { buy, sell } from './shop';
import { postBounty, turnIn } from './bounty';
import { buyOffer, cancelOffer, collectBox, offerBuy, offerSell } from './exchange';
import { callPet, type PetId } from './pets';
import { follow, learn, less, more, rebuild, skillsOf, unlearn } from './skills';
import { stashOp, type StashOp } from './stash';
import { buySkin, paintGun, wearSkins } from './skins';
import { setBanner } from './territory';
import type { BagStateMsg, ItemView } from './protocol';
import { inPit, SOLDIER_HP } from './rules';
import type { Soldier, World } from './world';

export type BagOp =
  | { op: 'move'; uid: number; x: number; y: number; rot: boolean }
  | { op: 'equip'; uid: number; slot: EquipSlot }
  | { op: 'attach'; uid: number; gun: number }
  | { op: 'detach'; gun: number; mount: Mount }
  | { op: 'drop'; uid: number }
  | { op: 'take'; pile: number; uid?: number }
  | { op: 'use'; uid: number }
  | { op: 'buy'; id: string }
  | { op: 'sell'; uid: number }
  | { op: 'post'; target: string; pay: number }
  | { op: 'turnin' }
  // A skill taken, with the steps to it, or taken back (null: all of them) (sim/skills.ts).
  | { op: 'skill'; id: string }
  | { op: 'unskill'; id: string | null }
  // Play a ready-made build (sim/builds.ts).
  | { op: 'build'; id: BuildId }
  // What you had made when you died, built again (sim/skills.ts).
  | { op: 'again' }
  | { op: 'buySkin'; hand: 0 | 1; id: string }
  | { op: 'paint'; hand: 0 | 1; id: string }
  /** Name one of your guns (empty: its model's name again). */
  | { op: 'name'; uid: number; name: string }
  // What you bring into the Long Night or the Front (sim/bring.ts).
  | BringOp
  | { op: 'banner'; id: string }
  | { op: 'pet'; id: PetId | null }
  // The Exchange (sim/exchange.ts): sell this, buy that offer, wish for one, take an offer back, empty the box.
  | { op: 'xsell'; uid?: number; pet?: PetId; price: number }
  | { op: 'xbuy'; n: number }
  | { op: 'xwish'; id: string; price: number }
  | { op: 'xback'; n: number }
  | { op: 'xcollect' }
  // The stash in Haven (sim/stash.ts).
  | StashOp
  | ArenaOp
  // Zombies vs Humans: be the first zombie, or play the next night now (sim/siege.ts).
  | SiegeOp
  // The Raid: go in, or back to the choice after the result (sim/raid.ts).
  | RaidOp
  // The day's Scrap from your base (sim/basepay.ts).
  | BasePayOp
  // The zone battle: pick a side, build, order the monsters about (sim/battle.ts).
  | BattleOp;

/** Hand slots: what sits in gun1 is s.guns[0] (main), what sits in sidearm is s.guns[1]. */
const HANDS: readonly [EquipSlot, EquipSlot] = ['gun1', 'sidearm'];

/** The start kit a fresh soldier carries besides the two guns (enough for two fights, then loot; one frag shows what the throw key is for). */
export const START_BAG: readonly [string, number][] = [['ammo_rifle', 90], ['ammo_pistol', 36], ['bandage', 2], ['frag', 1]];

/** A fresh bag for a new or respawned soldier, with the start kit. */
export function freshBag(w: World, s: Soldier): Inventory {
  const inv = createInventory(w.loot.uids);
  s.inv = inv;
  handsToBag(w, s);
  for (const [id, n] of START_BAG) addToBag(inv, sizer(w), id, n);
  readyThrowable(w, s);
  return inv;
}

/**
 * Make the bag's hand slots match s.guns (after a respawn rearmed, or a kill handed a gun over). A gun
 * that left this soldier's hands and lies on the ground (holder null) is spilled at their feet, so a
 * dropped gun is always something you can see and pick up.
 */
export function handsToBag(w: World, s: Soldier): void {
  HANDS.forEach((slot, k) => {
    const g = s.guns[k];
    const cur = equipped(s.inv, slot);
    if (cur?.serial === g.serial) { cur.ammo = g.ammo; return; }
    if (cur) {
      release(s.inv, cur.uid);
      const rec = cur.serial ? gunRecord(w.armory, cur.serial) : undefined;
      if (rec && rec.holder === null) spill(w, s.x, s.y, [cur]);
    }
    const inst = newItem(s.inv, g.id, 1, { serial: g.serial, ammo: g.ammo });
    s.inv.equip[slot] = inst.uid;
  });
  refreshGear(s);
}

/** The bag changed what is in the hand slots: s.guns follows (rounds in the magazine travel with the gun). */
function bagToHands(w: World, s: Soldier): void {
  HANDS.forEach((slot, k) => {
    const inst = equipped(s.inv, slot);
    if (!inst?.serial || inst.serial === s.guns[k].serial) return;
    const old = s.guns[k];
    const oldInst = [...s.inv.items.values()].find(i => i.serial === old.serial);
    if (oldInst) oldInst.ammo = old.ammo;
    s.guns[k] = { id: itemDef(inst.id)!.gun!.weapon, ammo: inst.ammo ?? 0, serial: inst.serial };
    if (s.active === k) { s.reloadUntil = 0; s.nextShotAt = Math.max(s.nextShotAt, w.time + 0.5); }
  });
  wearSkins(w, s);
}

/** Armour, bag rows and goggles from what is worn. */
export function refreshGear(s: Soldier): void {
  let armour = 0;
  for (const slot of GEAR_SLOTS) {
    const inst = equipped(s.inv, slot);
    armour += (inst && itemDef(inst.id)?.gear?.armour) || 0;
  }
  s.maxArmour = Math.min(ARMOUR_CAP, armour + skillsOf(s).armour);
  s.armour = Math.min(s.armour, s.maxArmour);
}

/** The live numbers of a gun in hand (its attachments on). */
export function handStats(w: World, s: Soldier, k: 0 | 1 = s.active): GunStats {
  const g = s.guns[k];
  if (inPit(s.x, s.y)) return gunStats(g.id, []); // lent by the Arena
  const rec = gunRecord(w.armory, g.serial);
  return tempered(rec, powered(s, gunStats(g.id, rec ? rec.attachments.map(a => a.id) : [])));
}

/** A gun's numbers with this soldier's skills on top (sim/skills.ts). */
export function powered(s: Soldier, st: GunStats): GunStats {
  if (!s.skills?.got.length || s.pit) return st;
  const sk = skillsOf(s);
  return {
    ...st, reloadS: st.reloadS * less(sk.reload), spread: st.spread * less(sk.tight), range: st.range * more(sk.range), noiseMul: st.noiseMul * less(sk.quiet),
    magazine: Math.max(1, Math.round(st.magazine * more(sk.mag))),
  };
}

/** Rounds of this gun's calibre in the bag (bots carry endless rounds). */
export function reserveAmmo(s: Soldier, k: 0 | 1 = s.active): number {
  if (s.bot || inPit(s.x, s.y)) return Infinity;
  let n = 0;
  const id = ammoFor(s.guns[k].id);
  for (const p of s.inv.bag) { const it = s.inv.items.get(p.uid)!; if (it.id === id) n += it.qty; }
  return n;
}

/** A reload finished: fill the magazine from the bag. */
export function loadFromBag(w: World, s: Soldier, magazine: number): void {
  const g = s.guns[s.active];
  const need = Math.max(0, magazine - g.ammo);
  if (s.bot) { g.ammo = magazine; return; }
  let got = 0;
  const id = ammoFor(g.id);
  const stacks = s.inv.bag.map(p => s.inv.items.get(p.uid)!).filter(it => it.id === id).sort((a, b) => a.qty - b.qty);
  for (const it of stacks) {
    const n = Math.min(need - got, it.qty);
    it.qty -= n; got += n;
    if (!it.qty) release(s.inv, it.uid);
    if (got === need) break;
  }
  g.ammo += got;
  if (got) s.invRev = (s.invRev ?? 0) + 1;
}

/** Find the gun item a BagOp names (in hand or in the bag). */
function gunItem(s: Soldier, uid: number): ItemInst | undefined {
  const inst = s.inv.items.get(uid);
  return inst?.serial ? inst : undefined;
}

/**
 * Gear just put in the bag that fills an empty place goes straight on: a helmet on a bare head, a backpack on a
 * bare back (the PUBG and Apex rule). A better find never replaces what you chose to wear. True if it went on.
 */
export function wearIfBare(w: World, s: Soldier, uid: number): boolean {
  const slot = bareSlot(s, s.inv.items.get(uid)?.id ?? '');
  return !!slot && applyBagOp(w, s, { op: 'equip', uid, slot });
}

/** The empty body slot this gear would fill, or null. */
export function bareSlot(s: Soldier, id: string): EquipSlot | null {
  const d = itemDef(id);
  const slot = d?.gear || d?.melee ? d.slot as EquipSlot : null;
  return slot && !equipped(s.inv, slot) ? slot : null;
}

/** What a bag does in a zone battle. The rest is Haven's, and the shops there go by a spot that is an open street on this map. */
const FIELD_OPS: ReadonlySet<BagOp['op']> = new Set<BagOp['op']>(['move', 'equip', 'attach', 'detach', 'drop', 'take', 'use']);

/** Apply one action from the Bag screen. False (and nothing changed) when it is not allowed. */
export function applyBagOp(w: World, s: Soldier, op: BagOp): boolean {
  if (op.op === 'bring') return bringOp(w, s, op, w.siege ? siegeArms : topUp);
  if (op.op === 'battle') return !!w.battleHooks && battleOp(w, s, op, w.battleHooks);
  if (w.battle && !FIELD_OPS.has(op.op)) return false;
  if (op.op === 'arena') return arenaOp(w, s, op);
  if (op.op === 'siege') return siegeOp(w, s, op);
  if (op.op === 'raid') { if (!w.raid || !s.raid || s.raid.phase === 'in') return false; w.raid.asked.set(s.id, op); return true; }
  if (!s.alive || s.risen || s.pit) return false;
  const size = sizer(w);
  let ok = false;
  switch (op.op) {
    case 'move': {
      // Hand slots never empty (you always hold a gun): swap a gun in instead.
      ok = moveInBag(s.inv, size, op.uid, op.x, op.y, op.rot, slot => !HANDS.includes(slot));
      if (ok) refreshGear(s);
      break;
    }
    case 'equip': {
      if (!EQUIP_SLOTS.includes(op.slot)) return false;
      ok = equip(s.inv, size, op.uid, op.slot);
      if (ok) {
        const inst = s.inv.items.get(op.uid)!;
        record(w.ledger, { t: w.time, kind: 'equip', actor: s.id, name: inst.id, serial: inst.serial, x: s.x, y: s.y });
        bagToHands(w, s);
        refreshGear(s);
      }
      break;
    }
    case 'attach': ok = attach(w, s, op.uid, op.gun); break;
    case 'detach': ok = detach(w, s, op.gun, op.mount); break;
    case 'drop': {
      const slot = slotOf(s.inv, op.uid);
      if (slot && HANDS.includes(slot)) return false;
      // A pack or belt with something in its rows stays on: empty it first.
      const rows = slot ? itemDef(s.inv.items.get(op.uid)!.id)?.gear?.bagRows ?? 0 : 0;
      if (rows && !rowsEmptyFrom(s.inv, size, bagRows(s.inv) - rows)) return false;
      ok = dropItem(w, s, op.uid);
      if (ok) refreshGear(s);
      break;
    }
    case 'take': {
      const pile = w.loot.piles.find(p => p.id === op.pile);
      if (!pile || Math.hypot(pile.x - s.x, pile.y - s.y) > 1.6 * 32) return false;
      ok = takeFromPile(w, s, pile, op.uid) > 0;
      break;
    }
    case 'use': ok = startUse(w, s, op.uid); break;
    case 'buy': ok = buy(w, s, op.id); break;
    case 'sell': ok = sell(w, s, op.uid); break;
    case 'post': ok = postBounty(w, s, op.target, op.pay); break;
    case 'turnin': ok = turnIn(w, s) > 0; break;
    case 'skill': if (!learn(w, s, op.id)) return false; refreshGear(s); return true;
    case 'unskill': if (!unlearn(w, s, op.id)) return false; refreshGear(s); return true;
    case 'build': if (!follow(w, s, op.id)) return false; refreshGear(s); return true;
    case 'again': if (!rebuild(w, s)) return false; refreshGear(s); return true;
    case 'buySkin': ok = buySkin(w, s, op.hand, op.id); break;
    case 'paint': ok = paintGun(w, s, op.hand, op.id); break;
    case 'name': { const g = gunItem(s, op.uid); ok = !!g && nameGun(w.armory, w.ledger, w.time, g.serial!, s, op.name); break; }
    case 'banner': ok = setBanner(w, s, op.id); break;
    case 'pet': ok = callPet(s, op.id); break;
    case 'xsell': ok = offerSell(w, s, op, op.price); break;
    case 'xbuy': ok = buyOffer(w, s, op.n); break;
    case 'xwish': ok = offerBuy(w, s, op.id, op.price); break;
    case 'xback': ok = cancelOffer(w, s, op.n); break;
    case 'xcollect': ok = collectBox(w, s); break;
    case 'basepay': return takeBasePay(w, s, op.level);
    case 'stash': case 'unstash': case 'stashMove': case 'stashAll': case 'stashSort': case 'stashPage': case 'kitSave': case 'kitWear': ok = stashOp(w, s, op); break;
  }
  if (ok) s.invRev = (s.invRev ?? 0) + 1;
  return ok;
}

/** Fit an attachment from the bag to a gun; whatever was on that mount comes back to the bag. */
function attach(w: World, s: Soldier, uid: number, gunUid: number): boolean {
  const a = s.inv.items.get(uid);
  const gi = gunItem(s, gunUid);
  const ad = a && itemDef(a.id)?.attachment;
  if (!a || !gi || !ad || !inBag(s.inv, uid)) return false;
  const rec = gunRecord(w.armory, gi.serial!);
  if (!rec || !fits(a.id, rec.weapon)) return false;
  const size = sizer(w);
  const before = rec.attachments.slice();
  const old = rec.attachments.find(x => itemDef(x.id)?.attachment?.mount === ad.mount);
  rec.attachments = rec.attachments.filter(x => x !== old);
  rec.attachments.push({ id: a.id, dmgPct: ad.fx.dmgPct ?? 0 });
  const spot = inBag(s.inv, uid)!;
  release(s.inv, uid);
  // A gun in the bag grows with a can or a long mag: it must still fit where it lies.
  const gp = inBag(s.inv, gi.uid);
  const [gw, gh] = size(gi);
  const fitsBag = !gp || blockFree(s.inv, size, gp.x, gp.y, gp.rot ? gh : gw, gp.rot ? gw : gh, gi.uid);
  let back = true;
  if (fitsBag && old) back = addToBag(s.inv, size, old.id, 1) === 0;
  if (!fitsBag || !back) {
    rec.attachments = before;
    s.inv.items.set(a.uid, a);
    s.inv.bag.push(spot);
    return false;
  }
  record(w.ledger, { t: w.time, kind: 'gunAttach', actor: s.id, weapon: rec.weapon, serial: rec.serial, name: a.id, x: s.x, y: s.y });
  clampMagazine(w, s);
  return true;
}

/** Take the attachment off a gun's mount and put it in the bag. */
function detach(w: World, s: Soldier, gunUid: number, mount: Mount): boolean {
  const gi = gunItem(s, gunUid);
  if (!gi || !MOUNTS.includes(mount)) return false;
  const rec = gunRecord(w.armory, gi.serial!);
  const att = rec?.attachments.find(x => itemDef(x.id)?.attachment?.mount === mount);
  if (!rec || !att) return false;
  if (addToBag(s.inv, sizer(w), att.id, 1)) return false;
  rec.attachments = rec.attachments.filter(x => x !== att);
  record(w.ledger, { t: w.time, kind: 'gunDetach', actor: s.id, weapon: rec.weapon, serial: rec.serial, name: att.id, x: s.x, y: s.y });
  clampMagazine(w, s);
  return true;
}

/** A long mag came off: rounds over the new magazine size go back to the bag, or to the ground when it is full. */
function clampMagazine(w: World, s: Soldier): void {
  for (const k of [0, 1] as const) {
    const g = s.guns[k];
    const mag = handStats(w, s, k).magazine;
    if (g.ammo <= mag) continue;
    const over = s.bot ? 0 : addToBag(s.inv, sizer(w), ammoFor(g.id), g.ammo - mag);
    if (over) spill(w, s.x, s.y, materialise(w, [{ id: ammoFor(g.id), qty: over }], s));
    g.ammo = mag;
  }
}

/** The medicine the heal key takes: the antidote when infected, else the smallest thing that covers the wound. */
export function bestMedicine(s: Soldier): ItemInst | null {
  const have = s.inv.bag.map(p => s.inv.items.get(p.uid)!).filter(i => itemDef(i.id)?.med);
  if (s.infection) { const a = have.find(i => itemDef(i.id)!.med!.cures); if (a) return a; }
  const missing = SOLDIER_HP - s.hp;
  if (missing < 1) return null;
  const heal = (i: ItemInst) => itemDef(i.id)!.med!.heal;
  const heals = have.filter(i => heal(i) > 0).sort((a, b) => heal(a) - heal(b));
  return heals.find(i => heal(i) >= missing) ?? heals[heals.length - 1] ?? null;
}

// ── Medicine ───────────────────────────────────────────────────────────────

/** What a medicine does in these hands: how much it heals and how long it takes, skills counted. */
export function medicine(s: Soldier, id: string): { heal: number; useS: number; cures: boolean } | null {
  const med = itemDef(id)?.med, k = skillsOf(s);
  return med ? { heal: med.heal * more(k.heal), useS: med.useS * less(k.quickmed), cures: !!med.cures } : null;
}

/** Start using medicine: it takes useS seconds; firing or getting hurt does not cancel it, dying does. */
function startUse(w: World, s: Soldier, uid: number): boolean {
  const inst = s.inv.items.get(uid);
  const med = inst && itemDef(inst.id)?.med;
  if (!inst || !med || s.using) return false;
  if (!med.cures && s.hp >= 100) return false;
  if (med.cures && !s.infection) return false;
  s.using = { id: inst.id, until: w.time + medicine(s, inst.id)!.useS };
  if (--inst.qty <= 0) release(s.inv, uid);
  return true;
}

/** Each step: finish medicine whose time is up. */
export function bagTick(w: World, s: Soldier): void {
  const u = s.using;
  if (!u || w.time < u.until) return;
  s.using = null;
  const med = medicine(s, u.id);
  if (!med) return;
  s.hp = Math.min(100, s.hp + med.heal);
  if (med.cures && s.infection) {
    s.infection = null;
    record(w.ledger, { t: w.time, kind: 'cured', actor: s.id, name: u.id, x: s.x, y: s.y });
    w.events.push({ type: 'cured', victim: s.id });
  }
  record(w.ledger, { t: w.time, kind: 'use', actor: s.id, name: u.id, x: s.x, y: s.y });
  s.invRev = (s.invRev ?? 0) + 1;
}


// ── Heartbeat sensor ───────────────────────────────────────────────────────

export interface Blip { x: number; y: number; dead: boolean }

/**
 * One pulse of the heartbeat sensor on the gun in hand (owner, 2026-12-18, after Modern Warfare 3's):
 * every soldier outside your party and every zombie within HEARTBEAT_RANGE, through walls. Lying
 * prone hides you from it (the counter). Empty when the gun in hand has no sensor. The server sends
 * this to its owner once per pulse, so it never leaks more than the sensor shows.
 */
export function heartbeat(w: World, s: Soldier): Blip[] {
  if (!s.alive || s.risen || s.pit || !handStats(w, s).heartbeat) return [];
  const out: Blip[] = [];
  const near = (x: number, y: number) => Math.hypot(x - s.x, y - s.y) <= HEARTBEAT_RANGE;
  for (const o of w.soldiers.values()) {
    if (o === s || !o.alive || o.stance === 'prone' || o.pit || sameParty(w, s.id, o.id) || !near(o.x, o.y)) continue;
    out.push({ x: o.x, y: o.y, dead: !!o.risen });
  }
  for (const z of w.zombies) if (near(z.x, z.y)) out.push({ x: z.x, y: z.y, dead: true });
  return out;
}

// ── On the wire (sim/protocol.ts BagStateMsg) ──────────────────────────────

export const itemView = (i: ItemInst): ItemView => (i.serial ? [i.uid, i.id, i.qty, i.serial, i.ammo ?? 0] : i.head !== undefined ? [i.uid, i.id, i.qty, '', 0, i.head] : [i.uid, i.id, i.qty]);
export const itemFrom = ([uid, id, qty, serial, ammo, head]: ItemView): ItemInst => ({ uid, id, qty, ...(serial ? { serial, ammo } : {}), ...(head !== undefined && head !== null ? { head } : {}) });

/** The attachments of every gun among these items, by serial. */
export function gunParts(w: World, items: Iterable<ItemInst>, into: Record<string, string[]> = {}): Record<string, string[]> {
  for (const i of items) if (i.serial) into[i.serial] = gunRecord(w.armory, i.serial)?.attachments.map(a => a.id) ?? [];
  return into;
}

/** The skins on the painted guns among these, by serial. */
export function gunPaint(w: World, guns: Iterable<{ serial?: string }>, into: Record<string, string> = {}): Record<string, string> {
  for (const { serial } of guns) { const skin = serial && gunRecord(w.armory, serial)?.skin; if (skin) into[serial!] = skin; }
  return into;
}

/** The client side of `gunPaint`: these guns wear what the server says, or nothing. */
export function learnPaint(w: World, guns: Iterable<{ serial?: string }>, paint: Record<string, string> = {}): void {
  for (const { serial } of guns) { const g = serial && gunRecord(w.armory, serial); if (g) g.skin = paint[serial!]; }
}

/** The client side of `gunParts`: a record for each gun it is told about, enough for sizes, cards and stats. */
export function learnGuns(w: World, atts: Record<string, string[]>, items: readonly ItemView[]): void {
  for (const [serial, ids] of Object.entries(atts)) {
    // A newer server may name a part this browser has not heard of: it is left off, not asked for by a made-up file name.
    const attachments = ids.flatMap(id => { const a = itemDef(id)?.attachment; return a ? [{ id, dmgPct: a.fx.dmgPct ?? 0 }] : []; });
    const g = w.armory.guns.get(serial);
    if (g) { g.attachments = attachments; continue; }
    const weapon = itemDef(items.find(v => v[3] === serial)?.[1] ?? '')?.gun?.weapon;
    if (weapon) w.armory.guns.set(serial, {
      serial, weapon, createdAt: 0, name: null, kp: 0, tier: 0, kills: {}, shots: 0, hits: 0, damage: 0, longestKill: 0,
      victims: {}, trophies: [], attachments, owners: [], holder: null, lastPaid: {},
    });
  }
}

/** The server's view of one soldier's bag for its owner. */
export function bagState(w: World, s: Soldier): BagStateMsg {
  const paint = gunPaint(w, [...s.guns, ...s.inv.items.values()]);
  const names: Record<string, string> = {};
  const forged: Record<string, 1 | 2 | 3> = {};
  if (w.siege) for (const i of s.inv.items.values()) { const n = i.serial && gunRecord(w.armory, i.serial)?.forged; if (n) forged[i.serial!] = n; }
  for (const i of s.inv.items.values()) { const name = i.serial && gunRecord(w.armory, i.serial)?.name; if (name) names[i.serial!] = name; }
  return {
    skins: s.skins ?? {}, paint, names, ...(w.siege ? { forged } : {}), ...(s.pets ? { pets: s.pets } : {}),
    items: [...s.inv.items.values()].map(itemView), bag: s.inv.bag.map(p => [p.uid, p.x, p.y, p.rot ? 1 : 0]),
    equip: { ...s.inv.equip }, atts: gunParts(w, s.inv.items.values()), scrap: s.scrap ?? 0, ...(s.using ? { using: [s.using.id, s.using.until] as [string, number] } : {}),
    ...(s.banner ? { banner: s.banner } : {}), ...(s.days?.length ? { days: s.days } : {}),
  };
}

/** The client side: put the server's bag into the local world (and the guns' attachments, for sizes and cards). */
export function applyBagState(w: World, s: Soldier, m: BagStateMsg): void {
  s.inv.items = new Map(m.items.map(v => [v[0], itemFrom(v)]));
  s.inv.bag = m.bag.map(([uid, x, y, rot]) => ({ uid, x, y, rot: rot === 1 }));
  s.inv.equip = { ...m.equip };
  s.scrap = m.scrap;
  s.using = m.using ? { id: m.using[0], until: m.using[1] } : null;
  learnGuns(w, m.atts, m.items);
  // The guns in hand are the server's guns, not the start kit this browser handed itself.
  HANDS.forEach((slot, k) => { const g = equipped(s.inv, slot); if (g?.serial) { s.guns[k].serial = g.serial; s.guns[k].id = itemDef(g.id)!.gun!.weapon; } });
  s.skins = m.skins;
  s.banner = m.banner;
  s.days = m.days;
  s.pets = m.pets;
  learnPaint(w, [...s.guns, ...s.inv.items.values()], m.paint);
  if (m.forged) for (const i of s.inv.items.values()) { const r = i.serial && w.armory.guns.get(i.serial); if (r) r.forged = m.forged[i.serial!]; }
  // A server from before names in the bag says nothing of them.
  if (m.names) for (const i of s.inv.items.values()) { const r = i.serial && w.armory.guns.get(i.serial); if (r) r.name = m.names[i.serial!] ?? null; }
  s.invRev = (s.invRev ?? 0) + 1;
  refreshGear(s);
}
