/**
 * skill-tree.ts — the web of skills: what each one gives, what it hangs on, and where it lies on the page.
 *
 * Researched 2026-12-24 (owner: "like a skill tree like path of exile"). From Path of Exile's passive tree: one web everybody
 * shares, small steps on the way to big ones, wheels with two ways round to the prize, and a few rule-changers at the rim that
 * take something for what they give. From what its players complain of: no filler, so every step here shows in a
 * fight; every big skill is four to seven points from the middle, not twenty; and nothing for a weapon you do not carry.
 *
 * Six roads leave Haven in the middle, each with three wheels and a rule-changer at its end. Side ways join neighbours.
 * The numbers are per cent unless the word says otherwise (client text: warfare-skills.i18n.ts). Pure TypeScript, no DOM.
 */

/** The creatures a skill can turn you into (sim/forms.ts). */
export const FORM_IDS = ['ghoul', 'brute', 'wolf', 'spider', 'bat', 'machine'] as const;
export type FormId = (typeof FORM_IDS)[number];

export const STATS = [
  /** Guns: damage, tighter shots, reach, shots a second, time to reload (less), rounds loaded. */
  'dmg', 'tight', 'range', 'rate', 'reload', 'mag',
  /** Against the dead only: with a gun, a blade, grenades and fire; bodies a bullet goes on through (a count). */
  'dead', 'blade', 'blast', 'pierce',
  /** Damage taken (less), armour of your own (points), blasts and fire (less). */
  'hide', 'armour', 'proof',
  /** What medicine gives, how quickly, and health back for one of the dead and for a soldier (points). */
  'heal', 'quickmed', 'leech', 'leechman',
  /** Walking speed, noise of your shots (less), what the dead drop. */
  'speed', 'quiet', 'loot',
  /** Yes or no: the dead you shoot burst; bites never infect. */
  'burst', 'clean',
  /** Creatures (sim/forms.ts): which one you turn into and its rule-changer (yes or no); how long, how tough, how hard it hits, how soon again. */
  'ghoul', 'brute', 'wolf', 'spider', 'bat', 'machine', 'ghoulApex', 'bruteApex', 'wolfApex', 'spiderApex', 'batApex', 'machineApex',
  'formTime', 'formTough', 'formBite', 'formCharge',
] as const;
export type Stat = (typeof STATS)[number];
export type Fx = Partial<Record<Stat, number>>;

/** small = a step, big = the prize of a wheel, key = changes a rule and costs something, form = a creature to turn into, hub = where everyone starts. */
export type SkillKind = 'hub' | 'small' | 'big' | 'key' | 'form';
export const ROADS = ['eye', 'gun', 'reaper', 'iron', 'blood', 'ghost'] as const;
export type Road = (typeof ROADS)[number];

export interface SkillNode {
  id: string;
  kind: SkillKind;
  /** The creature it belongs to (sim/forms.ts). */
  form?: FormId;
  /** Null in the middle, on the side ways and for the creatures. */
  road: Road | null;
  /** Its name (big and key); a small one is called by what it gives. */
  name?: string;
  fx: Fx;
  links: string[];
  /** Middle of the wheel it sits on, and how far from there. The client spreads the wheels to fill the screen without bending them. */
  at: [x: number, y: number];
  off: [x: number, y: number];
}
/** A wheel's middle, its size and whose it is: drawn behind its skills. */
export interface Wheel { at: [number, number]; r: number; road: Road; big: string }

interface Prize { name: string; fx: Fx }
interface RoadDef {
  /** The three steps of the road itself. */
  road: [Fx, Fx, Fx];
  /** The first two wheels: what each of three steps gives, and the prize. */
  a: { step: Fx; big: Prize }; b: { step: Fx; big: Prize };
  /** The outer wheel, five steps. */
  c: { step: Fx; big: Prize };
  key: Prize;
}

/**
 * The numbers. The prizes are about what the old one-life powers were, so each is felt in the next fight; a step is about a
 * fifth of one. Guns: a finished build (39 points) does at most half as much again a second as a beginner's, and
 * pays for it with a small magazine or wide shots. The way out to every rule-changer also hurts the dead more, whatever the
 * road: without that, simulated newcomers on any road but the reaper's died half again as often (studio `gameplay newcomer`).
 * Armour: a finished Tank takes a third less harm, and nobody can get past 39 in a hundred.
 */
const DEFS: Readonly<Record<Road, RoadDef>> = {
  eye: {
    road: [{ tight: 8, dead: 6 }, { dmg: 2 }, { range: 5, dead: 5 }],
    a: { step: { tight: 5, dead: 4 }, big: { name: 'steady', fx: { tight: 20 } } },
    b: { step: { range: 4 }, big: { name: 'longshot', fx: { range: 15, tight: 8 } } },
    c: { step: { dmg: 1.5, dead: 3 }, big: { name: 'killer', fx: { dmg: 7 } } },
    key: { name: 'oneshot', fx: { dmg: 30, mag: -40 } },
  },
  gun: {
    road: [{ reload: 5, dead: 6 }, { mag: 6 }, { rate: 2, dead: 5 }],
    a: { step: { reload: 4, dead: 4 }, big: { name: 'hands', fx: { reload: 20 } } },
    b: { step: { mag: 5 }, big: { name: 'drum', fx: { mag: 25 } } },
    c: { step: { rate: 1.5, dead: 3 }, big: { name: 'trigger', fx: { rate: 8 } } },
    key: { name: 'storm', fx: { rate: 20, tight: -40 } },
  },
  reaper: {
    road: [{ dead: 6 }, { blade: 15 }, { blast: 10, dead: 5 }],
    a: { step: { dead: 4 }, big: { name: 'hollow', fx: { dead: 20 } } },
    b: { step: { dead: 3 }, big: { name: 'pierce', fx: { pierce: 2 } } },
    c: { step: { blast: 6, dead: 3 }, big: { name: 'burst', fx: { burst: 1 } } },
    key: { name: 'butcher', fx: { blade: 200, dmg: -10 } },
  },
  iron: {
    road: [{ armour: 5, dead: 6 }, { hide: 1 }, { armour: 5, dead: 5 }],
    a: { step: { hide: 1, dead: 4 }, big: { name: 'hide', fx: { hide: 6 } } },
    b: { step: { armour: 5 }, big: { name: 'ribs', fx: { armour: 20 } } },
    c: { step: { hide: 1, dead: 3 }, big: { name: 'proof', fx: { proof: 50 } } },
    key: { name: 'wall', fx: { hide: 22, speed: -5 } },
  },
  blood: {
    road: [{ leech: 1, dead: 6 }, { heal: 10 }, { quickmed: 8, dead: 5 }],
    a: { step: { leech: 1, dead: 4 }, big: { name: 'leech', fx: { leech: 3, leechman: 25 } } },
    b: { step: { heal: 8 }, big: { name: 'clean', fx: { clean: 1 } } },
    c: { step: { quickmed: 6, dead: 3 }, big: { name: 'surgeon', fx: { heal: 30, quickmed: 20 } } },
    key: { name: 'pact', fx: { leech: 12, leechman: 50, heal: -40 } },
  },
  ghost: {
    road: [{ speed: 1, dead: 6 }, { quiet: 8 }, { speed: 1, dead: 5 }],
    a: { step: { speed: 1, dead: 4 }, big: { name: 'legs', fx: { speed: 5 } } },
    b: { step: { quiet: 6 }, big: { name: 'soft', fx: { quiet: 30 } } },
    c: { step: { loot: 5, dead: 3 }, big: { name: 'pockets', fx: { loot: 50 } } },
    key: { name: 'unseen', fx: { speed: 10, quiet: 30, hide: -10 } },
  },
};

/** What each creature's rule-changer costs; what it does is in sim/forms.ts APEX. */
const APEX_COST: Readonly<Record<FormId, Fx>> = { ghoul: { formTough: -25 }, brute: { formBite: -15 }, wolf: { formCharge: -60, formTough: -40 }, spider: { formTough: -20 }, bat: { formTough: -20 }, machine: { formTime: -20 } };

const DEG = Math.PI / 180;
const polar = (r: number, deg: number): [number, number] => [Math.round(Math.cos(deg * DEG) * r), Math.round(Math.sin(deg * DEG) * r)];
/** Reach of the page in tree units: the rule-changers lie on this circle. */
export const TREE_R = 960;

function build(): { nodes: Map<string, SkillNode>; wheels: Wheel[] } {
  const nodes = new Map<string, SkillNode>(), wheels: Wheel[] = [];
  const put = (id: string, kind: SkillKind, road: Road | null, fx: Fx, at: [number, number], off: [number, number] = [0, 0], name?: string) => nodes.set(id, { id, kind, road, fx, links: [], at, off, ...(name ? { name } : {}) });
  const tie = (a: string, b: string) => { nodes.get(a)!.links.push(b); nodes.get(b)!.links.push(a); };
  put('haven', 'hub', null, {}, [0, 0]);
  ROADS.forEach((road, i) => {
    const d = DEFS[road], dir = i * 60 - 90, id = (s: string) => `${road}.${s}`;
    d.road.forEach((fx, k) => { put(id(`r${k + 1}`), 'small', road, fx, polar([190, 340, 500][k], dir)); tie(k ? id(`r${k}`) : 'haven', id(`r${k + 1}`)); });
    /** A wheel of `n` steps with its way in at angle `from`, the prize across from it. */
    const wheel = (key: 'a' | 'b' | 'c', n: 3 | 5, at: [number, number], r: number, from: number, on: string) => {
      const def = d[key], arms = (n - 1) / 2, ring = n + 1;
      put(id(`${key}0`), 'small', road, def.step, at, polar(r, from));
      put(id(`${key}!`), 'big', road, def.big.fx, at, polar(r, from + 180), def.big.name);
      for (const side of [1, -1]) {
        let last = id(`${key}0`);
        for (let k = 1; k <= arms; k++) { const me = id(`${key}${side > 0 ? 'x' : 'y'}${k}`); put(me, 'small', road, def.step, at, polar(r, from + side * k * 360 / ring)); tie(last, me); last = me; }
        tie(last, id(`${key}!`));
      }
      tie(on, id(`${key}0`));
      wheels.push({ at, r, road, big: id(`${key}!`) });
    };
    wheel('a', 3, polar(420, dir - 18), 74, dir + 150, id('r1'));
    wheel('b', 3, polar(610, dir + 19), 78, dir + 205, id('r2'));
    wheel('c', 5, polar(735, dir - 3), 100, dir + 180, id('r3'));
    put(id('key'), 'key', road, d.key.fx, polar(TREE_R, dir - 3), [0, 0], d.key.name);
    tie(id('c!'), id('key'));
  });
  // Side ways between neighbours, one near the middle and one far out: each gives a little of both roads.
  ROADS.forEach((road, i) => {
    const next = ROADS[(i + 1) % ROADS.length], dir = i * 60 - 60, mix = (k: 0 | 1 | 2): Fx => ({ ...DEFS[road].road[k], ...DEFS[next].road[k] });
    put(`${road}-${next}.in`, 'small', null, mix(1), polar(290, dir));
    tie(`${road}.r2`, `${road}-${next}.in`); tie(`${road}-${next}.in`, `${next}.ax1`);
    put(`${road}-${next}.out`, 'small', null, mix(0), polar(800, dir - 2));
    tie(`${road}.b!`, `${road}-${next}.out`); tie(`${road}-${next}.out`, `${next}.cx1`);
  });
  // The creatures stand round Haven, one between every two roads: the first point can already make you a werewolf. Two steps
  // and a rule-changer behind each.
  FORM_IDS.forEach((form, i) => {
    const dir = i * 60 - 60, add = (id: string, kind: SkillKind, fx: Fx, r: number, off: number, name?: string) => { put(`${form}.${id}`, kind, null, fx, polar(r, dir + off), [0, 0], name); nodes.get(`${form}.${id}`)!.form = form; };
    add('form', 'form', { [form]: 1 }, 140, 0, form);
    add('x', 'small', { formTough: 15, formTime: 10 }, 205, -15); add('y', 'small', { formBite: 12, formCharge: 15 }, 205, 15);
    add('key', 'key', { [`${form}Apex`]: 1, ...APEX_COST[form] }, 222, 0, `${form}Apex`);
    tie('haven', `${form}.form`);
    for (const s of ['x', 'y']) { tie(`${form}.form`, `${form}.${s}`); tie(`${form}.${s}`, `${form}.key`); }
  });
  return { nodes, wheels };
}
const TREE = build();
export const SKILLS: ReadonlyMap<string, SkillNode> = TREE.nodes;
export const WHEELS: readonly Wheel[] = TREE.wheels;
export const HUB = 'haven';
