/**
 * forms.ts: the creatures a soldier can turn into: Ghoul, Brute, Werewolf, Spider, Bat Demon and War Machine.
 *
 * Owner, 2026-12-24: "crazy ass builds that people could just build. Different type of styles from zombies to who knows what
 * else they could transform into". Design card: docs/warfare/design/creature-forms.md. One skill gives one creature
 * (sim/skill-tree.ts), one key turns you into it and back, and kills charge it again. What others learned (researched the same
 * day): Path of Exile 2's players hated animal forms that threw them back into human shape to dodge, so every creature here has
 * a move of its own and nothing but the clock, its wounds or your own key ends it; Fortnite's werewolf shows two buttons are enough.
 *
 * A creature is a second body over yours: it has its own health, and when that is gone you stand there as you were. It holds no
 * gun: the fire key is its bite, claw or shot, and the throw or hit key is its big move. In a safe zone the clock waits.
 * world.ts calls `beastStep` for each soldier and lends its damage paths, so kills, parties, bounties and drops work as for a gun.
 * Randomness from `w.rand`, time from `w.time`. Pure TypeScript, no DOM; only types come from world.ts.
 */
import { OVER_COVER, STAGGER_S, dealt } from './arms';
import { record } from './ledger';
import { circleFree, rayToWall } from './map';
import { batter } from './openings';
import { sameParty } from './party';
import type { BeastView, OtherBeast } from './protocol';
import { COMBAT_TAG_S, SOLDIER_HP, SOLDIER_RADIUS, STANCES, TILE, ZOMBIE_HEAD, ZOMBIE_RADIUS } from './rules';
import { FORM_IDS, type FormId, SKILLS } from './skill-tree';
import { more, skillsOf } from './skills';
import type { Soldier, World, Zombie } from './world';
import { BLOAT_BLAST, kindOf, makeNoise } from './zombies';

export { FORM_IDS, type FormId };

export interface FormDef {
  /** The creature's own health. */
  hp: number;
  /** Walking speed, times a soldier's. */
  speed: number;
  /** The fire key: damage, how far (px), how often (s), how many bodies it reaches and half its arc (radians). `spread` = it is a shot. */
  hit: { damage: number; reach: number; every: number; sweep: number; half: number; spread?: number };
  /** Health back for each body hit, to the creature. */
  drink: number;
  /** The big move: rest between two of them (s), how far it goes, the circle it hits and how hard. */
  move: { every: number; reach: number; radius: number; damage: number };
}

/**
 * The numbers. A start rifle does 180 a second and stops at its magazine; hands on somebody, a creature does 100 to 260, and
 * has to get there first. Its health is one to three soldiers'. Against people everything counts `man` as much: a soldier with
 * a gun and room to back away should win about half the time.
 */
export const FORMS: Readonly<Record<FormId, FormDef>> = {
  // One of them: the dead let it pass until it bites. Its scream sends them wherever you point.
  ghoul: { hp: 180, speed: 1.3, hit: { damage: 40, reach: 2.4 * TILE, every: 0.4, sweep: 1, half: 1 }, drink: 5, move: { every: 4, reach: 16 * TILE, radius: 12 * TILE, damage: 0 } },
  // A wall that walks. Each blow takes everyone in front; the slam takes everyone round it.
  brute: { hp: 300, speed: 0.85, hit: { damage: 95, reach: 2.1 * TILE, every: 0.9, sweep: 5, half: 1.1 }, drink: 0, move: { every: 5, reach: 0, radius: 3.2 * TILE, damage: 80 } },
  // Fast claws, and a leap that lands on you.
  wolf: { hp: 170, speed: 1.4, hit: { damage: 42, reach: 1.7 * TILE, every: 0.32, sweep: 2, half: 0.95 }, drink: 4, move: { every: 3, reach: 6 * TILE, radius: 1.8 * TILE, damage: 60 } },
  // Spits from afar, and its web holds whoever stands in it.
  spider: { hp: 170, speed: 1.15, hit: { damage: 34, reach: 9 * TILE, every: 0.42, sweep: 1, half: 0, spread: 0.02 }, drink: 0, move: { every: 5, reach: 7 * TILE, radius: 2.3 * TILE, damage: 10 } },
  // Flies over crates and cars, drinks, and dives through a whole street of them.
  bat: { hp: 155, speed: 1.45, hit: { damage: 30, reach: 1.7 * TILE, every: 0.32, sweep: 1, half: 1.1 }, drink: 7, move: { every: 2.6, reach: 7 * TILE, radius: 1.1 * TILE, damage: 55 } },
  // Slow, loud and full of bullets, with a rocket for the rest.
  machine: { hp: 200, speed: 0.75, hit: { damage: 12, reach: 12 * TILE, every: 0.08, sweep: 1, half: 0, spread: 0.07 }, drink: 0, move: { every: 6, reach: 11 * TILE, radius: 2.4 * TILE, damage: 80 } },
};

export const BEAST = {
  /** How long a creature lasts (s): long enough for one good fight. */
  seconds: 25,
  /** From empty to ready with no kills at all (s), and what each point of a kill (sim/skills.ts POINTS) adds: thirty-three of the dead fill it. */
  rest: 90, perPoint: 0.03,
  /** Turned back by your own key, this share of the time left is kept as charge. */
  keep: 0.8,
  /** Damage to people, times this. */
  man: 0.5,
  /** Turning throws the dead round you back this far and staggers them, so the moment is yours. */
  burst: 2.6 * TILE, shove: 26,
  /** Broken: nothing can hurt you for a moment. */
  grace: 0.8,
  /** A leap, a dive: px a second. */
  dash: 26 * TILE,
  /** Webbed soldiers walk at this share, this long (s); the dead stand still. */
  webSlow: 0.35, webFor: 2.6,
  /** Doors and planks take this many times its hit. */
  door: 1.5,
} as const;

/** What the rule-changer of each creature does (skill `apex`); what it costs is in the tree or here. */
export const APEX = {
  /** Ghoul: every kill gives this much time. */
  feast: 1.5,
  /** Brute: every blow also shakes the ground, this share of the slam. */
  quake: 0.35,
  // Wolf: no clock at all.
  /** Spider: the web bites, this much for each half second somebody lies in it. */
  poison: 14,
  /** Bat: its blood is yours too: this share of what it drinks heals the soldier inside. */
  share: 1,
  /** Machine: this much faster, and it blows up when it breaks. */
  overdrive: 0.65, wreck: { damage: 90, radius: 3 * TILE },
} as const;

/** The creature you are right now. */
export interface BeastOn {
  id: FormId;
  until: number;
  hp: number;
  max: number;
  hitAt: number;
  moveAt: number;
  /** Hits and big moves made: the client plays one for each new one. */
  hits: number;
  moves: number;
  /** In the middle of a leap or a dive. */
  dash?: { dx: number; dy: number; left: number; met: (string | number)[] };
}
export interface Beast {
  /** 0 to 1; at 1 the key works. */
  charge: number;
  on?: BeastOn;
  /** A bot's creature: bots have no skills. */
  is?: FormId;
  /** The keys last step. */
  pressed?: boolean;
  moved?: boolean;
}

export type BeastNews = 'on' | 'off' | 'broke' | 'shot' | 'scream' | 'slam' | 'leap' | 'land' | 'dive' | 'web' | 'rocket' | 'wreck' | 'quake';
export interface BeastEvent { type: 'beast'; what: BeastNews; by: string; form: FormId; x: number; y: number; x2?: number; y2?: number }

/** A web on the ground: whoever walks through it sticks. */
export interface Web { id: number; by: string; x: number; y: number; until: number; next: number; poison: number }

export interface BeastHooks {
  safeGround(w: World, x: number, y: number): boolean;
  canBeHurt(w: World, s: Soldier): boolean;
  hurtSoldier(w: World, victim: Soldier, dmg: number, by: Soldier | null, item: string, dist: number): void;
  hurtZombie(w: World, z: Zombie, dmg: number, by: Soldier | null, item: string, dist: number): void;
  botHurt(w: World, victim: Soldier, by: Soldier): void;
  /** How far off a bot's shot goes (sim/bots.ts). */
  botAim(w: World, s: Soldier): number;
}

// ── Who can, and who is ────────────────────────────────────────────────────

const chosen = new WeakMap<readonly string[], FormId | null>();
/** The creature this soldier turns into: the one they learned last. Null without one, and in the Arena. */
export function formOf(s: Soldier): FormId | null {
  if (s.bot) return s.beast?.is ?? null;
  const got = s.skills?.got;
  if (!got?.length || s.pit) return null;
  let id = chosen.get(got);
  if (id === undefined) {
    id = null;
    for (const skill of got) for (const f of FORM_IDS) if (SKILLS.get(skill)?.fx[f]) id = f;
    chosen.set(got, id);
  }
  return id;
}
export const beastOn = (s: Soldier): BeastOn | null => s.beast?.on ?? null;
export const isForm = (s: Soldier, id: FormId): boolean => s.beast?.on?.id === id;
/** Is this creature's rule-changer learned? */
const apex = (s: Soldier, id: FormId): boolean => isForm(s, id) && skillsOf(s)[`${id}Apex`] > 0;
/** The name kills and ledger rows carry (warfare.item.form_wolf). */
export const formTool = (id: FormId): string => `form_${id}`;
/** Walking speed, times a soldier's. */
export const beastSpeed = (s: Soldier): number => (s.beast?.on ? FORMS[s.beast.on.id].speed : 1);
/** Webbed, on foot. */
export const webbed = (w: World, s: Soldier): boolean => w.time < (s.webUntil ?? 0);
/** How long it lasts and how much it takes, with the skills. */
export const lasts = (s: Soldier): number => BEAST.seconds * more(skillsOf(s).formTime);
export const toughness = (s: Soldier, id: FormId): number => Math.round(FORMS[id].hp * more(skillsOf(s).formTough));
export const canTurn = (w: World, s: Soldier): boolean => s.alive && !w.siege && !w.battle && !s.risen && !s.pit && !s.beast?.on && (s.beast?.charge ?? 1) >= 1 && formOf(s) !== null;

const tell = (w: World, s: Soldier, what: BeastNews, x = s.x, y = s.y, to?: { x: number; y: number }) =>
  w.events.push({ type: 'beast', what, by: s.id, form: s.beast!.on!.id, x, y, ...(to ? { x2: to.x, y2: to.y } : {}) });

// ── Turning ────────────────────────────────────────────────────────────────

const fresh = (w: World, s: Soldier, id: FormId): BeastOn => ({ id, until: w.time + lasts(s), hp: toughness(s, id), max: toughness(s, id), hitAt: w.time + 0.25, moveAt: w.time + 0.5, hits: 0, moves: 0 });
/** Its clock stands still: in a safe zone, and for a wolf with its rule-changer. */
const waits = (s: Soldier): boolean => s.inSafe || apex(s, 'wolf');

/** Into the creature. */
export function turnInto(w: World, s: Soldier): boolean {
  const id = formOf(s);
  if (!id || !canTurn(w, s)) return false;
  s.beast = { ...s.beast, charge: 0, on: fresh(w, s, id) };
  s.stance = 'stand'; s.reloadUntil = 0; s.armsNext = null; s.boarding = 0; s.webUntil = 0;
  record(w.ledger, { t: w.time, kind: 'form', actor: s.id, name: id, x: s.x, y: s.y });
  tell(w, s, 'on');
  for (const z of w.zombies) {
    if (id === 'ghoul' && z.targetId === s.id) z.targetId = null;
    if (Math.hypot(z.x - s.x, z.y - s.y) < BEAST.burst && !boss(z)) shove(w, s, z, BEAST.shove);
  }
  return true;
}

/** Back into a soldier: the clock ran out, their own key, or it was beaten (`broke`). */
export function turnBack(w: World, s: Soldier, broke = false): void {
  const on = s.beast?.on;
  if (!on) return;
  record(w.ledger, { t: w.time, kind: 'formEnd', actor: s.id, name: on.id, x: s.x, y: s.y, n: on.hits, how: broke ? 'broke' : w.time >= on.until ? 'time' : 'key' });
  tell(w, s, broke ? 'broke' : 'off');
  s.nextShotAt = Math.max(s.nextShotAt, w.time + 0.3);
  shed(w, s);
}
function shed(w: World, s: Soldier): void {
  s.beast = { ...s.beast!, on: undefined };
  if (!circleFree(w.map, s.x, s.y, SOLDIER_RADIUS)) settle(w, s);
}
/** Turned back by choice, or for a fight in the Arena: some of the time left is kept as charge. */
export function leaveBeast(w: World, s: Soldier): void {
  const on = s.beast?.on;
  if (!on) return;
  const left = Math.max(0, Math.min(1, (on.until - w.time) / lasts(s)));
  turnBack(w, s);
  s.beast!.charge = left * BEAST.keep;
}

/** A bat that turns back over a car comes down beside it. */
function settle(w: World, s: Soldier): void {
  for (let r = 4; r < 4 * TILE; r += 4) for (let k = 0; k < 16; k++) {
    const x = s.x + Math.cos(k * Math.PI / 8) * r, y = s.y + Math.sin(k * Math.PI / 8) * r;
    if (circleFree(w.map, x, y, SOLDIER_RADIUS)) { s.x = x; s.y = y; return; }
  }
}

/** Kills charge the next one, and feed a ghoul that has its rule-changer. */
export function feed(w: World, s: Soldier, points: number): void {
  if (s.bot || formOf(s) === null) return;
  const b = s.beast ??= { charge: 1 };
  if (!b.on) b.charge = Math.min(1, b.charge + points * BEAST.perPoint * more(skillsOf(s).formCharge));
  else if (apex(s, 'ghoul')) b.on.until += APEX.feast;
}

/** The creature takes the blow for the soldier inside. True when it did, whatever is left over with it. */
export function beastTakes(w: World, s: Soldier, dmg: number, hooks: BeastHooks): boolean {
  const on = s.beast?.on;
  if (!on) return false;
  on.hp -= dmg;
  if (on.hp > 0) return true;
  if (apex(s, 'machine')) {
    tell(w, s, 'wreck');
    s.shieldUntil = w.time + BEAST.grace;
    circle(w, s, s.x, s.y, APEX.wreck.radius, APEX.wreck.damage, hooks);
  }
  turnBack(w, s, true);
  s.shieldUntil = w.time + BEAST.grace;
  return true;
}

// ── One step ───────────────────────────────────────────────────────────────

/** Charge, the key, and the creature's own hands. True while it is one: no gun, no grenade, no blade. */
export function beastStep(w: World, s: Soldier, dt: number, hooks: BeastHooks): boolean {
  if (w.siege || w.battle) return false; // Zombies vs Humans and the zone battle have monsters of their own
  const id = formOf(s), key = !!s.input.morph, press = key && !s.beast?.pressed;
  if (!s.beast && !id) return false;
  const b = s.beast ??= { charge: 1 };
  b.pressed = key;
  if (!b.on) {
    if (id && !s.inSafe) b.charge = Math.min(1, b.charge + dt / BEAST.rest * more(skillsOf(s).formCharge));
    if (!press || !turnInto(w, s)) return false;
  } else if (id !== b.on.id) { turnBack(w, s); return false; } else if (press) { leaveBeast(w, s); return false; }
  const on = s.beast.on!, def = FORMS[on.id];
  if (waits(s)) on.until += dt;
  if (w.time >= on.until) { turnBack(w, s); return false; }
  const big = bigKey(s.input), go = big && !s.beast.moved;
  s.beast.moved = big;
  if (on.dash) { fly(w, s, on, dt, hooks); return true; }
  if (s.inSafe) return true;
  if (go && w.time >= on.moveAt) {
    on.moveAt = w.time + def.move.every; on.moves++;
    s.shieldUntil = 0;
    bigMove(w, s, on, hooks);
  } else if (s.input.fire && w.time >= on.hitAt) {
    on.hitAt = w.time + def.hit.every * (apex(s, 'machine') ? APEX.overdrive : 1); on.hits++;
    s.shieldUntil = 0;
    if (def.hit.spread !== undefined) shoot(w, s, on, hooks); else claw(w, s, on, hooks);
  }
  return true;
}

/**
 * The browser's guess at one step of its own creature, online: turned or turned back, a leap or a dive, and that it struck,
 * so none of it waits for the server. Nobody is hurt and nothing is told; the next snapshot has the last word (client/net.ts).
 */
export function beastAhead(w: World, s: Soldier, dt: number, safeGround: BeastHooks['safeGround']): void {
  const b = s.beast;
  if (!b || !s.alive || s.pit) return;
  const press = !!s.input.morph && !b.pressed, big = bigKey(s.input), go = big && !b.moved;
  b.pressed = !!s.input.morph;
  if (!b.on) { if (press && canTurn(w, s)) { b.on = fresh(w, s, formOf(s)!); b.charge = 0; b.moved = big; } return; }
  if (press || w.time >= b.on.until) { shed(w, s); return; }
  b.moved = big;
  const on = b.on, def = FORMS[on.id];
  if (on.dash) { if (glide(w, s, on, dt, safeGround)) ends(w, s, on); return; }
  if (s.inSafe) return;
  if (go && w.time >= on.moveAt) { on.moveAt = w.time + def.move.every; on.moves++; if (on.id === 'wolf' || on.id === 'bat') spring(w, s, on); }
  else if (s.input.fire && w.time >= on.hitAt) { on.hitAt = w.time + def.hit.every * (apex(s, 'machine') ? APEX.overdrive : 1); on.hits++; }
}

/** Webs on the ground: they hold whoever steps in. Once a step, after everybody moved. */
export function websTick(w: World, hooks: BeastHooks): void {
  if (!w.webs.length) return;
  w.webs = w.webs.filter(q => w.time < q.until);
  for (const q of w.webs) {
    if (w.time < q.next) continue;
    q.next += 0.5;
    const by = w.soldiers.get(q.by) ?? null, r = FORMS.spider.move.radius;
    for (const z of [...w.zombies]) {
      const d = Math.hypot(z.x - q.x, z.y - q.y);
      if (d > r || boss(z)) continue;
      z.dazedUntil = Math.max(z.dazedUntil ?? 0, w.time + 0.7);
      if (q.poison) hooks.hurtZombie(w, z, q.poison, by, formTool('spider'), d);
    }
    for (const o of [...w.soldiers.values()]) {
      const d = Math.hypot(o.x - q.x, o.y - q.y);
      if (d > r || !foe(w, by, o, hooks)) continue;
      o.webUntil = w.time + 0.7;
      if (q.poison) hooks.hurtSoldier(w, o, q.poison * BEAST.man, by, formTool('spider'), d);
    }
  }
}

/** The throw key or the hit key: a creature has no use for either. */
export const bigKey = (inp: { toss?: number; strike?: boolean }): boolean => (inp.toss ?? 0) > 0 || !!inp.strike;
const boss = (z: Zombie): boolean => { const k = kindOf(z); return k === 'king' || k === 'foreman'; };
const foe = (w: World, by: Soldier | null, o: Soldier, hooks: BeastHooks): boolean => o !== by && hooks.canBeHurt(w, o) && !(by && (by.inSafe || sameParty(w, by.id, o.id)));
/** Walls and shut doors stop it, crates do not. */
const reaches = (w: World, x1: number, y1: number, x2: number, y2: number): boolean => {
  const d = Math.hypot(x2 - x1, y2 - y1);
  return d < 1 || rayToWall(w.map, x1, y1, (x2 - x1) / d, (y2 - y1) / d, d, OVER_COVER) >= d;
};
function shove(w: World, s: Soldier, z: Zombie, px: number): void {
  const a = Math.atan2(z.y - s.y, z.x - s.x), nx = z.x + Math.cos(a) * px, ny = z.y + Math.sin(a) * px;
  if (circleFree(w.map, nx, ny, ZOMBIE_RADIUS)) { z.x = nx; z.y = ny; }
  z.biteAt = Math.max(z.biteAt, w.time + STAGGER_S);
}

/** One body takes `dmg` from the creature: skills, the smaller share for people, and what it drinks. */
function strike(w: World, s: Soldier, on: BeastOn, dmg: number, at: { z?: Zombie; o?: Soldier }, d: number, hooks: BeastHooks): void {
  const sums = skillsOf(s), tool = formTool(on.id);
  dmg *= more(sums.formBite);
  if (at.z) {
    if (!w.zombies.includes(at.z)) return;
    dmg = Math.round(dmg * more(sums.dead));
    at.z.targetId = s.id;
    w.events.push({ type: 'hit', x: at.z.x, y: at.z.y, zombie: true, ...dealt(s.id, dmg) });
    hooks.hurtZombie(w, at.z, dmg, s, tool, d);
  } else if (at.o) {
    const o = at.o;
    dmg = Math.round(dmg * BEAST.man);
    s.combatUntil = o.combatUntil = w.time + COMBAT_TAG_S;
    w.events.push({ type: 'hit', x: o.x, y: o.y, zombie: !!o.risen, victim: o.id, fromX: s.x, fromY: s.y, ...dealt(s.id, dmg, o) });
    hooks.botHurt(w, o, s);
    hooks.hurtSoldier(w, o, dmg, s, tool, d);
  }
  const drink = FORMS[on.id].drink;
  if (!drink || s.beast?.on !== on) return;
  on.hp = Math.min(on.max, on.hp + drink);
  if (apex(s, 'bat')) s.hp = Math.min(SOLDIER_HP, s.hp + drink * APEX.share);
}

/** Everybody hostile in a circle, with no wall between. */
function circle(w: World, s: Soldier, x: number, y: number, r: number, dmg: number, hooks: BeastHooks, push = 0): void {
  const on = s.beast!.on!;
  for (const z of [...w.zombies]) {
    const d = Math.hypot(z.x - x, z.y - y);
    if (d > r + ZOMBIE_RADIUS || !reaches(w, x, y, z.x, z.y)) continue;
    if (push && !boss(z)) shove(w, s, z, push);
    strike(w, s, on, dmg, { z }, d, hooks);
  }
  for (const o of [...w.soldiers.values()]) {
    const d = Math.hypot(o.x - x, o.y - y);
    if (d <= r + SOLDIER_RADIUS && foe(w, s, o, hooks) && reaches(w, x, y, o.x, o.y)) strike(w, s, on, dmg, { o }, d, hooks);
  }
}

/** The nearest bodies in front take it; nobody there, and a door or a window does. A ghoul's bite is a lunge. */
function claw(w: World, s: Soldier, on: BeastOn, hooks: BeastHooks): void {
  const hit = FORMS[on.id].hit, met: { d: number; z?: Zombie; o?: Soldier }[] = [];
  const ahead = (x: number, y: number, r: number): number | null => {
    const d = Math.hypot(x - s.x, y - s.y), off = Math.atan2(y - s.y, x - s.x) - s.aim;
    return d <= hit.reach + r && (d <= r + 8 || Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) <= hit.half) && reaches(w, s.x, s.y, x, y) ? d : null;
  };
  for (const z of w.zombies) { const d = ahead(z.x, z.y, ZOMBIE_RADIUS); if (d !== null) met.push({ d, z }); }
  for (const o of w.soldiers.values()) if (foe(w, s, o, hooks)) { const d = ahead(o.x, o.y, SOLDIER_RADIUS); if (d !== null) met.push({ d, o }); }
  met.sort((a, b) => a.d - b.d);
  for (const m of met.slice(0, hit.sweep)) {
    if (m.z && !boss(m.z)) shove(w, s, m.z, on.id === 'brute' ? 22 : 5);
    strike(w, s, on, hit.damage, m, m.d, hooks);
  }
  if (apex(s, 'brute')) { tell(w, s, 'quake'); circle(w, s, s.x, s.y, FORMS.brute.move.radius, FORMS.brute.move.damage * APEX.quake, hooks); }
  makeNoise(w, s.x, s.y, 5 * TILE);
  if (!met.length) smash(w, s, hit.reach, hit.damage);
}
function smash(w: World, s: Soldier, reach: number, dmg: number): void {
  const dx = Math.cos(s.aim), dy = Math.sin(s.aim), wall = rayToWall(w.map, s.x, s.y, dx, dy, reach, OVER_COVER);
  if (wall >= reach) return;
  const o = w.map.openings?.get(Math.floor((s.y + dy * (wall + 2)) / TILE) * w.map.size + Math.floor((s.x + dx * (wall + 2)) / TILE));
  if (o && !o.broken) batter(w, s.id, o, dmg * BEAST.door);
}

/** Spit and bullets: a line to the first body or wall. */
function shoot(w: World, s: Soldier, on: BeastOn, hooks: BeastHooks): void {
  const hit = FORMS[on.id].hit, a = s.aim + (w.rand() * 2 - 1) * hit.spread! + (s.bot ? hooks.botAim(w, s) : 0), dx = Math.cos(a), dy = Math.sin(a);
  let best = rayToWall(w.map, s.x, s.y, dx, dy, hit.reach, STANCES.stand.eye);
  const wall = best;
  let met: { z?: Zombie; o?: Soldier } | null = null;
  const look = (x: number, y: number, r: number, head: number, who: { z?: Zombie; o?: Soldier }) => {
    const t = (x - s.x) * dx + (y - s.y) * dy, off2 = (x - s.x) ** 2 + (y - s.y) ** 2 - t * t;
    if (t < 0 || off2 > r * r) return;
    const d = Math.max(0, t - Math.sqrt(r * r - off2));
    if (d < best && rayToWall(w.map, s.x, s.y, dx, dy, d, STANCES.stand.eye, head) >= d) { best = d; met = who; }
  };
  for (const z of w.zombies) look(z.x, z.y, boss(z) ? 18 : ZOMBIE_RADIUS, ZOMBIE_HEAD, { z });
  for (const o of w.soldiers.values()) if (o !== s && o.alive && !sameParty(w, s.id, o.id)) look(o.x, o.y, SOLDIER_RADIUS, o.risen || o.beast?.on ? ZOMBIE_HEAD : STANCES[o.stance].head, { o });
  tell(w, s, 'shot', s.x, s.y, { x: s.x + dx * best, y: s.y + dy * best });
  makeNoise(w, s.x, s.y, on.id === 'machine' ? 20 * TILE : 5 * TILE);
  const m = met as { z?: Zombie; o?: Soldier } | null;
  if (m && (m.z || hooks.canBeHurt(w, m.o!))) strike(w, s, on, hit.damage, m, best, hooks);
  else if (!m && wall < hit.reach) smash(w, s, hit.reach, hit.damage * 0.5);
}

/** Where the throw key points, no further than `reach` and not through a wall. */
function spot(w: World, s: Soldier, reach: number): { x: number; y: number } {
  const dx = Math.cos(s.aim), dy = Math.sin(s.aim), want = Math.min(reach, Math.max(TILE, s.input.toss || reach)), wall = rayToWall(w.map, s.x, s.y, dx, dy, want, OVER_COVER);
  const d = wall < want ? Math.max(0, wall - 8) : want;
  return { x: s.x + dx * d, y: s.y + dy * d };
}

function bigMove(w: World, s: Soldier, on: BeastOn, hooks: BeastHooks): void {
  const { reach, radius, damage } = FORMS[on.id].move;
  record(w.ledger, { t: w.time, kind: 'formMove', actor: s.id, name: on.id, x: s.x, y: s.y });
  switch (on.id) {
    case 'ghoul': {
      // The dead near you go where you point, and hunt whoever is there.
      const to = spot(w, s, reach);
      tell(w, s, 'scream', s.x, s.y, to);
      for (const z of w.zombies) {
        if (boss(z) || Math.hypot(z.x - s.x, z.y - s.y) > radius) continue;
        if (z.targetId === s.id) z.targetId = null;
        z.noiseX = to.x; z.noiseY = to.y; z.noiseUntil = w.time + 8;
      }
      return;
    }
    case 'brute': tell(w, s, 'slam'); circle(w, s, s.x, s.y, radius, damage, hooks, 30); makeNoise(w, s.x, s.y, 14 * TILE); return;
    case 'wolf': case 'bat': {
      const to = spring(w, s, on);
      tell(w, s, on.id === 'wolf' ? 'leap' : 'dive', s.x, s.y, to);
      return;
    }
    case 'spider': {
      const to = spot(w, s, reach);
      tell(w, s, 'web', s.x, s.y, to);
      w.webs.push({ id: w.nextWebId++, by: s.id, x: to.x, y: to.y, until: w.time + BEAST.webFor, next: w.time + 0.15, poison: apex(s, 'spider') ? APEX.poison : 0 });
      circle(w, s, to.x, to.y, radius, damage, hooks);
      return;
    }
    case 'machine': {
      const to = spot(w, s, reach);
      tell(w, s, 'rocket', s.x, s.y, to);
      circle(w, s, to.x, to.y, radius, damage, hooks, 20);
      for (const o of w.map.openings?.values() ?? []) if (!o.broken && Math.hypot((o.i % w.map.size + 0.5) * TILE - to.x, (Math.floor(o.i / w.map.size) + 0.5) * TILE - to.y) <= radius) batter(w, s.id, o, damage);
      makeNoise(w, to.x, to.y, BLOAT_BLAST.noise);
    }
  }
}

/** Off it goes, towards where the throw key points. */
function spring(w: World, s: Soldier, on: BeastOn): { x: number; y: number } {
  const to = spot(w, s, FORMS[on.id].move.reach);
  on.dash = { dx: Math.cos(s.aim), dy: Math.sin(s.aim), left: Math.hypot(to.x - s.x, to.y - s.y), met: [] };
  return to;
}
/** A leap or a dive, a few pixels at a time: over crates, never through a wall or into a safe zone. True at its end. */
function glide(w: World, s: Soldier, on: BeastOn, dt: number, safeGround: BeastHooks['safeGround']): boolean {
  const q = on.dash!;
  let go = Math.min(q.left, BEAST.dash * dt);
  q.left -= go;
  while (go > 0) {
    const d = Math.min(4, go), nx = s.x + q.dx * d, ny = s.y + q.dy * d;
    if (!circleFree(w.map, nx, ny, SOLDIER_RADIUS, true) || (!s.inSafe && safeGround(w, nx, ny))) { q.left = 0; break; }
    s.x = nx; s.y = ny; go -= d;
  }
  return q.left <= 0;
}
/** Its end: a wolf that came down on a car slides off it. */
function ends(w: World, s: Soldier, on: BeastOn): void {
  on.dash = undefined;
  if (on.id === 'wolf' && !circleFree(w.map, s.x, s.y, SOLDIER_RADIUS)) settle(w, s);
}
function fly(w: World, s: Soldier, on: BeastOn, dt: number, hooks: BeastHooks): void {
  const over = glide(w, s, on, dt, hooks.safeGround), q = on.dash!, { radius, damage } = FORMS[on.id].move;
  if (on.id === 'bat' && !s.inSafe) {
    for (const z of [...w.zombies]) if (!q.met.includes(z.id) && Math.hypot(z.x - s.x, z.y - s.y) < radius + ZOMBIE_RADIUS) { q.met.push(z.id); strike(w, s, on, damage, { z }, 0, hooks); }
    for (const o of [...w.soldiers.values()]) if (!q.met.includes(o.id) && foe(w, s, o, hooks) && Math.hypot(o.x - s.x, o.y - s.y) < radius + SOLDIER_RADIUS) { q.met.push(o.id); strike(w, s, on, damage, { o }, 0, hooks); }
  }
  if (!over) return;
  ends(w, s, on);
  if (on.id !== 'wolf') return;
  tell(w, s, 'land');
  if (!s.inSafe) circle(w, s, s.x, s.y, radius, damage, hooks, 14);
}

// ── On the wire (sim/protocol.ts) ──────────────────────────────────────────

const r2 = (v: number) => Math.round(v * 100) / 100, r3 = (v: number) => Math.round(v * 1000) / 1000;
/** `until` goes as the time left, below nought, while the clock waits: a number that stands still is not sent again. */
export function beastView(w: World, s: Soldier): BeastView | null {
  const b = s.beast, on = b?.on;
  if (!b && !s.webUntil) return null;
  const head: [number, number] = [Math.floor((b?.charge ?? 0) * 50), r2(s.webUntil ?? 0)];
  if (!on) return head;
  const q = on.dash, until = waits(s) ? r2(w.time - on.until) : r2(on.until);
  const is: NonNullable<BeastView[2]> = [FORM_IDS.indexOf(on.id), until, Math.ceil(on.hp), on.max, r2(on.hitAt), r2(on.moveAt), on.hits, on.moves];
  if (q) is.push(r3(Math.atan2(q.dy, q.dx)), Math.round(q.left * 10) / 10);
  return [...head, is];
}
/** `now`: the server's time when it said so. A creature this browser has never heard of is none. */
export function applyBeast(s: Soldier, v: BeastView | null | undefined, now: number): void {
  if (!v) { s.beast = undefined; s.webUntil = 0; return; }
  const [charge, web, on] = v, id = on && FORM_IDS[on[0]];
  s.webUntil = web;
  s.beast = { charge: charge / 50 };
  if (!on || !id) return;
  const [, until, hp, max, hitAt, moveAt, hits, moves, a, left] = on;
  s.beast.on = { id, until: until <= 0 ? now - until : until, hp, max, hitAt, moveAt, hits, moves, ...(a !== undefined && left ? { dash: { dx: Math.cos(a), dy: Math.sin(a), left, met: [] } } : {}) };
}
export function otherBeast(on: BeastOn): OtherBeast { return [FORM_IDS.indexOf(on.id), Math.ceil(on.hp / on.max * 20), on.hits, on.moves]; }
export function applyOther(s: Soldier, v: OtherBeast | undefined): void {
  s.beast = v && FORM_IDS[v[0]] ? { charge: 0, on: { id: FORM_IDS[v[0]], until: Infinity, hp: v[1], max: 20, hitAt: 0, moveAt: 0, hits: v[2], moves: v[3] } } : undefined;
}
