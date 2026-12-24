import { applyBagOp, handStats } from './bag';
import { BUILD_IDS, BUILDS } from './builds';
import { drainLedger } from './ledger';
import { circleFree } from './map';
import { sanitizeBagOp } from './protocol';
import { HAVEN_RADIUS, MAP_PX, SOLDIER_HP, TILE } from './rules';
import { loadSoldier, saveSoldier } from './save';
import { FORM_IDS, HUB, ROADS, type SkillNode, SKILLS, STATS, WHEELS } from './skill-tree';
import { BURST, follow, grow, isLoose, learn, less, LEVEL_HEAL, levelAt, levelOf, LEVELS, MAX_LEVEL, more, offers, planFor, planOf, POINTS, pointsLeft, readSkills, rebuild, skillsOf, suggest, sumOf, toNext, unlearn, wayTo, wiped, WORTH } from './skills';
import { addSoldier, createWorld, drainEvents, idleInput, type Soldier, step, type World, type Zombie } from './world';

const DT = 1 / 60;
const dead = (id: number, x: number, y: number, hp = 1): Zombie => ({ id, x, y, hp, maxHp: 60, heat: 2, targetId: null, biteAt: 1e9, wander: 0, noiseX: 0, noiseY: 0, noiseUntil: 0, kind: 'walker' });
/** A quiet street east of Haven, facing east with room ahead; `got` are the only skills you have, on the web or not. */
function street(...got: string[]): { w: World; me: Soldier } {
  const w = createWorld(7, 0, 100);
  w.zombies.length = 0; w.spawnCheckAt = Infinity;
  const me = addSoldier(w, 'me', 'me', false);
  me.x = MAP_PX / 2 + HAVEN_RADIUS + 3 * TILE; me.y = MAP_PX / 2;
  while (![0, 40, 80, 120, 160].every(d => circleFree(w.map, me.x + d, me.y, 12))) me.y += TILE;
  me.inSafe = false; me.shieldUntil = 0;
  if (got.length) me.skills = { xp: LEVELS[MAX_LEVEL - 1], got };
  return { w, me };
}
const fire = (w: World, me: Soldier) => { me.input = { ...idleInput(), fire: true }; step(w, DT); me.input = idleInput(); };
const fx = (id: string) => SKILLS.get(id)!.fx;

describe('Warfare: the skill tree', () => {
  const all = [...SKILLS.values()], place = (n: SkillNode) => [n.at[0] + n.off[0], n.at[1] + n.off[1]];

  it('is one web: every skill can be reached, every way goes both ways, and it is about the size we say', () => {
    expect(all.length).toBe(120 + 4 * FORM_IDS.length + 1);
    for (const n of all) {
      expect(new Set(n.links).size).withContext(n.id).toBe(n.links.length);
      for (const l of n.links) expect(SKILLS.get(l)!.links).withContext(`${n.id} to ${l}`).toContain(n.id);
      if (n.id !== HUB) expect(wayTo([], n.id).at(-1)).withContext(n.id).toBe(n.id);
    }
    expect(all.filter(n => n.kind === 'big').length).toBe(18);
    expect(all.filter(n => n.kind === 'key').length).toBe(ROADS.length + FORM_IDS.length);
    expect(WHEELS.length).toBe(18);
    expect(SKILLS.get(HUB)!.links.length).toBe(ROADS.length + FORM_IDS.length);
  });

  it('every skill gives something, nothing is out of a beginner\'s reach, and no two lie on each other', () => {
    for (const n of all) {
      if (n.kind === 'hub') continue;
      expect(Object.keys(n.fx).length).withContext(n.id).toBeGreaterThan(0);
      expect(Object.values(n.fx).some(v => v! > 0)).withContext(n.id).toBeTrue();
      // Only a rule-changer takes something away, and it always does.
      if (n.kind === 'key') expect(Object.values(n.fx).some(v => v! < 0)).withContext(n.id).toBeTrue();
      else expect(Object.values(n.fx).every(v => v! > 0)).withContext(n.id).toBeTrue();
      if (n.kind === 'big') expect(wayTo([], n.id).length).withContext(n.id).toBeLessThanOrEqual(7);
    }
    for (const s of STATS) expect(all.some(n => (n.fx[s] ?? 0) > 0)).withContext(s).toBeTrue();
    for (const a of all) for (const b of all) if (a.id < b.id) { const [ax, ay] = place(a), [bx, by] = place(b); expect(Math.hypot(ax - bx, ay - by)).withContext(`${a.id} and ${b.id}`).toBeGreaterThan(44); }
  });

  it('the whole tree at once, which nobody can have, still leaves a soldier who can lose', () => {
    const s = sumOf(all.map(n => n.id));
    expect(more(s.dmg) * more(s.rate)).toBeLessThan(2);
    expect(less(s.hide)).toBeGreaterThan(0.6);
    expect(less(s.reload)).toBeGreaterThan(0.4);
    expect(less(s.proof)).toBeGreaterThanOrEqual(0.4);
    expect(more(s.speed)).toBeLessThan(1.2);
    for (const n of all.filter(k => k.kind === 'key')) { const one = sumOf([n.id]); expect(more(one.mag)).toBeGreaterThan(0); expect(more(one.heal)).toBeGreaterThan(0); }
  });
});

describe('Warfare: levels and skill points', () => {
  it('no level asks for less than the last, and the first come fast', () => {
    expect(levelAt(0)).toBe(1);
    for (let i = 2; i < LEVELS.length; i++) expect(LEVELS[i] - LEVELS[i - 1]).toBeGreaterThanOrEqual(LEVELS[i - 1] - LEVELS[i - 2]);
    expect(LEVELS.slice(0, 5)).toEqual([0, 2, 4, 6, 9]);
    expect(levelAt(1e9)).toBe(MAX_LEVEL);
  });

  it('a kill in the street pays; the new level heals, fills the gun and gives a point', () => {
    const { w, me } = street();
    me.skills = { xp: LEVELS[1] - POINTS.walker, got: [] };
    me.hp = 30; me.guns[me.active].ammo = 3;
    w.zombies.push(dead(1, me.x + 40, me.y));
    fire(w, me);
    expect(levelOf(me)).toBe(2);
    expect(pointsLeft(me)).toBe(1);
    expect(me.hp).toBeGreaterThanOrEqual(30 + LEVEL_HEAL);
    expect(me.guns[me.active].ammo).toBe(handStats(w, me).magazine);
    expect(drainEvents(w).filter(e => e.type === 'rank').length).toBe(1);
    expect(drainLedger(w.ledger).find(r => r.kind === 'rank')!.n).toBe(2);
    expect(toNext(me)).toBe(0);
  });

  it('a point takes the next skill, or the whole way to a far one, and never more than you have', () => {
    const { w, me } = street();
    grow(w, me, LEVELS[4]); // four points
    expect(applyBagOp(w, me, { op: 'skill', id: 'reaper.r1' })).toBeTrue();
    expect(learn(w, me, 'reaper.r1')).toBeFalse();
    expect(learn(w, me, 'nope')).toBeFalse();
    expect(learn(w, me, HUB)).toBeFalse();
    expect(learn(w, me, 'reaper.key')).toBeFalse(); // too far
    expect(learn(w, me, 'reaper.a!')).toBeTrue(); // a0, one side, the prize
    expect(me.skills!.got.length).toBe(4);
    expect(pointsLeft(me)).toBe(0);
    expect(learn(w, me, 'iron.r1')).toBeFalse();
    expect(drainLedger(w.ledger).filter(r => r.kind === 'perk').length).toBe(4);
  });

  it('is taken back only in a safe zone, for nothing, and never so that a skill hangs in the air', () => {
    const { w, me } = street();
    grow(w, me, LEVELS[5]);
    learn(w, me, 'reaper.a!');
    expect(applyBagOp(w, me, { op: 'unskill', id: null })).toBeFalse();
    me.inSafe = true;
    expect(isLoose(me.skills!.got, 'reaper.r1')).toBeFalse();
    expect(unlearn(w, me, 'reaper.r1')).toBeFalse();
    expect(unlearn(w, me, 'iron.r1')).toBeFalse();
    expect(applyBagOp(w, me, { op: 'unskill', id: 'reaper.a!' })).toBeTrue();
    expect(pointsLeft(me)).toBe(2);
    expect(unlearn(w, me, null)).toBeTrue();
    expect(pointsLeft(me)).toBe(5);
    expect(levelOf(me)).toBe(6);
    expect(drainLedger(w.ledger).filter(r => r.kind === 'unlearn').map(r => r.name)).toEqual(['reaper.a!', 'all']);
  });

  it('bots do not grow, and death takes the level and the skills and remembers them', () => {
    const { w, me } = street();
    const bot = addSoldier(w, 'b', 'b', true);
    expect(grow(w, bot, 500)).toBeFalse();
    expect(bot.skills).toBeFalsy();
    grow(w, me, 60);
    learn(w, me, 'iron.r1');
    const before = me.skills!.got;
    me.hp = 1;
    w.zombies.push({ ...dead(2, me.x + 20, me.y, 60), biteAt: 0 });
    let died = false;
    for (let t = 0; t < 90 && !(died && me.alive && !me.risen); t += 0.1) { step(w, 0.1); died ||= !me.alive || !!me.risen; }
    expect(died).toBeTrue();
    expect(me.alive).toBeTrue();
    expect(me.skills).toEqual({ xp: 0, got: [], last: { got: before } });
  });

  it('nothing of it counts in the Arena: no points, no skills, no spending', () => {
    const { w, me } = street('ghost.a!', 'iron.a!');
    me.pit = {} as Soldier['pit'];
    expect(skillsOf(me).speed).toBe(0);
    expect(grow(w, me, 50)).toBeFalse();
    expect(learn(w, me, 'iron.r1')).toBeFalse();
    me.pit = null;
    expect(skillsOf(me).speed).toBe(fx('ghost.a!').speed!);
  });

  it('is saved and never trusted: junk, too many skills, loose ones and unknown ones are dropped', () => {
    const { w, me } = street();
    grow(w, me, LEVELS[4]);
    learn(w, me, 'blood.a!');
    const save = JSON.parse(JSON.stringify(saveSoldier(w, me)));
    const w2 = createWorld(7, 0, 100), you = addSoldier(w2, 'me', 'me', false);
    expect(loadSoldier(w2, you, save)).toBeTrue();
    expect(you.skills).toEqual(me.skills);
    // Two points, everything asked for: two that hang together. And nothing without a way to it.
    expect(readSkills({ xp: LEVELS[2], got: [...SKILLS.keys()] })!.got.length).toBe(2);
    expect(readSkills({ xp: 1e6, got: ['reaper.key', 'nope', 7, 'iron.r1', 'iron.r1'] })!.got).toEqual(['iron.r1']);
    for (const junk of [null, 5, 'x', [], {}, { xp: NaN }, { xp: -4 }, { xp: '9' }]) expect(readSkills(junk)).toBeUndefined();
    // A soldier saved with the old one-life ranks keeps the points.
    // and the powers, with the way to each, as far as the points go.
    const old = readSkills(undefined, { points: 60, perks: ['legs', 'hollow'], offer: ['hands', 'drum', 'clean'] })!;
    expect(old.xp).toBe(60);
    expect(old.got).toContain('ghost.a!');
    expect(old.got.length).toBeLessThanOrEqual(levelAt(60) - 1);
    expect(readSkills(undefined, { points: 2000, perks: ['legs', 'hollow'], offer: [] })!.got).toContain('reaper.a!');
    expect(readSkills(undefined, { points: 60, perks: ['nope', null, {}], offer: 5 })).toEqual({ xp: 60, got: [] });
    expect(sanitizeBagOp({ op: 'skill', id: 'iron.r1', x: 1 })).toEqual({ op: 'skill', id: 'iron.r1' });
    expect(sanitizeBagOp({ op: 'skill', id: '__proto__' })).toBeNull();
    expect(sanitizeBagOp({ op: 'unskill', id: null })).toEqual({ op: 'unskill', id: null });
    expect(sanitizeBagOp({ op: 'unskill', id: 4 })).toBeNull();
  });

  it('all twelve powers of the one-life ranks are big skills here', () => {
    const big = [...SKILLS.values()].filter(n => n.kind === 'big').map(n => n.name!);
    for (const p of ['hands', 'drum', 'trigger', 'steady', 'legs', 'hide', 'leech', 'clean', 'hollow', 'pierce', 'burst', 'pockets']) expect(big).toContain(p);
  });

  it('a quick choice is between big skills of three different roads, one of them a creature until you are one', () => {
    for (const got of [['iron.r1'], planOf('storm', []).slice(0, 10), planOf('vampire', [])]) {
      const o = offers(got);
      expect(o.length).toBe(3);
      expect(new Set(o.map(id => SKILLS.get(id)!.road)).size).toBe(3);
      expect(o.filter(id => SKILLS.get(id)!.kind === 'form').length).toBe(1);
      for (const id of o) expect(got).not.toContain(id);
    }
  });

  it('"pick for me" always has an answer that can be taken, up to the last point', () => {
    const { w, me } = street();
    grow(w, me, 1e6);
    for (let i = 1; i < MAX_LEVEL; i++) expect(learn(w, me, suggest(me.skills!.got)!)).withContext(`point ${i}`).toBeTrue();
    expect(pointsLeft(me)).toBe(0);
    expect(me.skills!.got.filter(id => SKILLS.get(id)!.kind === 'big').length).toBeGreaterThanOrEqual(6);
    expect(offers(planOf('wolf', [])).some(id => SKILLS.get(id)!.kind === 'form')).toBeFalse();
    expect(suggest([...SKILLS.keys()].filter(id => id !== HUB))).toBeNull();
  });
});

describe('Warfare: ready-made builds', () => {
  it('each makes for real skills, has its big one at Level 5 (its creature at Level 2) and its rule-changer by Level 13, and uses every point', () => {
    for (const id of BUILD_IDS) {
      const { road, form, goals } = BUILDS[id], plan = planOf(id, []);
      for (const g of goals) expect(SKILLS.get(g)?.kind).withContext(g).toMatch(form && g.startsWith(form) ? /form|small|key/ : /big|key/);
      expect(SKILLS.get(plan[form ? 0 : 3])!.kind).withContext(id).toBe(form ? 'form' : 'big');
      expect(plan.indexOf(`${form ?? road}.key`)).withContext(id).toBeLessThan(12);
      expect(new Set(plan).size).withContext(id).toBe(MAX_LEVEL - 1);
      for (const g of goals.slice(0, 5)) expect(plan).withContext(`${id} ${g}`).toContain(g);
    }
  });

  it('one press before the first kill, and every level spends its own point', () => {
    const { w, me } = street();
    expect(applyBagOp(w, me, { op: 'build', id: 'vampire' })).toBeTrue();
    expect(me.skills).toEqual({ xp: 0, got: [], build: 'vampire' });
    grow(w, me, LEVELS[4]);
    expect(pointsLeft(me)).toBe(0);
    expect(me.skills!.got).toContain('blood.a!');
    expect(readSkills(JSON.parse(JSON.stringify(me.skills)))).toEqual(me.skills);
    expect(readSkills({ xp: 0, got: [], build: 'vampire' })).toEqual({ xp: 0, got: [], build: 'vampire' });
    expect(readSkills({ xp: 9, got: [], build: 'toString' })).toEqual({ xp: 9, got: [] });
  });

  it('another build moves spent points in a safe zone and only the coming ones outside; a skill by hand makes it your own', () => {
    const { w, me } = street();
    grow(w, me, LEVELS[4]);
    follow(w, me, 'vampire');
    const old = me.skills!.got;
    expect(follow(w, me, 'wall')).toBeTrue();
    expect(me.skills!.got).toEqual(old);
    grow(w, me, LEVELS[5] - LEVELS[4]);
    expect(me.skills!.got.at(-1)).toBe('iron.r1');
    me.inSafe = true;
    expect(follow(w, me, 'wall')).toBeTrue();
    expect(me.skills!.got.every(g => g.startsWith('iron'))).toBeTrue();
    expect(pointsLeft(me)).toBe(0);
    unlearn(w, me, me.skills!.got.at(-1)!);
    expect(me.skills!.build).toBeUndefined();
    grow(w, me, LEVELS[6] - LEVELS[5]);
    expect(pointsLeft(me)).toBe(2);
    expect(sanitizeBagOp({ op: 'build', id: 'constructor' })).toBeNull();
    me.pit = {} as Soldier['pit'];
    expect(follow(w, me, 'storm')).toBeFalse();
  });
});

describe('Warfare: building it again after death', () => {
  const reborn = (got: readonly string[], build?: 'vampire') => { const { w, me } = street(); me.skills = wiped({ xp: 200, got, ...(build ? { build } : {}) }); return { w, me }; };

  it('one press, and every level puts the next skill back in the order it was taken; whole again, you go on yourself', () => {
    const mine = ['iron.r1', 'reaper.r1', 'reaper.a0', 'reaper.ax1', 'reaper.a!', 'iron.r2'];
    const { w, me } = reborn(mine);
    expect(levelOf(me)).toBe(1);
    expect(applyBagOp(w, me, sanitizeBagOp({ op: 'again', x: 1 })!)).toBeTrue();
    expect(rebuild(w, me)).toBeFalse(); // it is being built
    expect(planFor(me.skills!)).toEqual(mine);
    for (let n = 1; n <= mine.length; n++) { grow(w, me, LEVELS[n] - LEVELS[n - 1]); expect(me.skills!.got).toEqual(mine.slice(0, n)); }
    expect(me.skills!.again).toBeUndefined();
    grow(w, me, LEVELS[7] - LEVELS[6]);
    expect(pointsLeft(me)).toBe(1);
    expect(learn(w, me, 'iron.r3')).toBeTrue();
    expect(wiped(me.skills)!.last).toEqual({ got: [...mine, 'iron.r3'] });
  });

  it('a ready-made build goes on being that build', () => {
    const had = planOf('vampire', []).slice(0, 6), { w, me } = reborn(had, 'vampire');
    rebuild(w, me);
    grow(w, me, LEVELS[9]);
    expect(me.skills!.got).toEqual(planOf('vampire', []).slice(0, 9));
    expect(me.skills!.build).toBe('vampire');
    expect(me.skills!.again).toBeUndefined();
  });

  it('dying again on the way loses nothing of the plan, and a life of a few skills does not take its place', () => {
    const mine = planOf('storm', []).slice(0, 12), { w, me } = reborn(mine);
    rebuild(w, me);
    grow(w, me, LEVELS[3]);
    expect(wiped(me.skills)).toEqual({ xp: 0, got: [], last: { got: mine } });
    expect(wiped(wiped(me.skills))).toEqual(wiped(me.skills));
    const other = planOf('wall', []);
    expect(wiped({ xp: 9, got: other.slice(0, WORTH - 1), last: { got: mine } })!.last!.got).toEqual(mine);
    expect(wiped({ xp: 9, got: other.slice(0, WORTH), last: { got: mine } })!.last!.got).toEqual(other.slice(0, WORTH));
    expect(wiped({ xp: 1, got: [] })).toBeUndefined();
    expect(wiped(undefined)).toBeUndefined();
  });

  it('another way of playing keeps the memory; it is saved, and never trusted', () => {
    const mine = planOf('storm', []).slice(0, 8), { w, me } = reborn(mine);
    grow(w, me, LEVELS[3]);
    learn(w, me, 'iron.r1');
    follow(w, me, 'wall');
    me.inSafe = true;
    unlearn(w, me, null);
    expect(me.skills!.last!.got).toEqual(mine);
    expect(rebuild(w, me)).toBeTrue();
    expect(me.skills!.got).toEqual(mine.slice(0, 3));
    expect(readSkills(JSON.parse(JSON.stringify(me.skills)))).toEqual(me.skills);
    expect(readSkills({ xp: 0, got: [], last: { got: ['nope', 'reaper.key', 4], build: 'x' }, again: true })).toBeUndefined();
    expect(readSkills({ xp: 5, got: [], again: true })).toEqual({ xp: 5, got: [] });
    expect(readSkills({ xp: 0, got: [], last: { got: [...SKILLS.keys()] } })!.last!.got.length).toBe(MAX_LEVEL - 1);
    // Dead when it was saved: as if already back in Haven.
    me.alive = false;
    expect((saveSoldier(w, me) as { skills?: unknown }).skills).toEqual({ xp: 0, got: [], last: { got: mine } });
  });
});

describe('Warfare: what the skills do', () => {
  it('guns: quicker reload, bigger magazine, tighter shots, faster fire', () => {
    const a = street(), b = street('gun.a!', 'gun.b!', 'gun.c!', 'eye.a!');
    const p = handStats(a.w, a.me), q = handStats(b.w, b.me);
    expect(q.reloadS).toBeCloseTo(p.reloadS * less(20), 5);
    expect(q.magazine).toBe(Math.round(p.magazine * more(25)));
    expect(q.spread).toBeCloseTo(p.spread * less(20), 5);
    fire(a.w, a.me); fire(b.w, b.me);
    expect(b.me.nextShotAt - b.w.time).toBeLessThan(a.me.nextShotAt - a.w.time);
  });

  it('Make it count hits harder with fewer rounds; Lead storm fires faster and wider', () => {
    const p = street(), one = street('eye.key'), storm = street('gun.key');
    const a = handStats(p.w, p.me), b = handStats(one.w, one.me), c = handStats(storm.w, storm.me);
    expect(b.magazine).toBe(Math.round(a.magazine * more(fx('eye.key').mag!)));
    expect(c.spread).toBeCloseTo(a.spread * less(fx('gun.key').tight!), 5);
    const hurt = ({ w, me }: { w: World; me: Soldier }) => { w.zombies.push(dead(1, me.x + 40, me.y, 500)); fire(w, me); return 500 - w.zombies[0].hp; };
    expect(hurt(one) / hurt(p)).toBeCloseTo(more(fx('eye.key').dmg!), 1);
  });

  it('armour of your own counts at once and goes with the skill', () => {
    const { w, me } = street();
    const bare = me.maxArmour;
    grow(w, me, LEVELS[1]);
    applyBagOp(w, me, { op: 'skill', id: 'iron.r1' });
    expect(me.maxArmour).toBe(bare + fx('iron.r1').armour!);
    me.armour = me.maxArmour; me.inSafe = true;
    applyBagOp(w, me, { op: 'unskill', id: null });
    expect([me.armour, me.maxArmour]).toEqual([bare, bare]);
  });

  it('legs carry you further, and drinking blood heals', () => {
    const gone = (...p: string[]) => { const { w, me } = street(...p), x = me.x; me.input = { ...idleInput(), mx: 1 }; for (let i = 0; i < 30; i++) step(w, DT); return me.x - x; };
    expect(gone('ghost.a!') / gone()).toBeCloseTo(more(5), 2);
    expect(gone('iron.key') / gone()).toBeCloseTo(more(fx('iron.key').speed!), 2);
    const { w, me } = street('blood.a!');
    me.hp = 50;
    w.zombies.push(dead(1, me.x + 40, me.y));
    fire(w, me);
    expect(me.hp).toBe(50 + fx('blood.a!').leech!);
    expect(me.hp).toBeLessThanOrEqual(SOLDIER_HP);
  });

  it('piercing rounds hit those behind; without them the first body stops the shot', () => {
    for (const [got, hits] of [[[], 1], [['reaper.b!'], 3]] as [string[], number][]) {
      const { w, me } = street('eye.a!', ...got);
      for (let i = 1; i <= 4; i++) w.zombies.push(dead(i, me.x + 35 * i, me.y, 1));
      fire(w, me);
      expect(4 - w.zombies.length).toBe(hits);
    }
  });

  it('grave burst takes the ones beside it and goes no further', () => {
    const { w, me } = street('reaper.c!');
    const x = me.x + 40;
    w.zombies.push(dead(1, x, me.y), dead(2, x + BURST.reach * TILE - 4, me.y), dead(3, x + 2 * BURST.reach * TILE - 8, me.y));
    fire(w, me);
    expect(w.zombies.map(z => z.id)).toEqual([3]);
    expect(drainEvents(w).filter(e => e.type === 'pop').length).toBe(1);
  });
});
