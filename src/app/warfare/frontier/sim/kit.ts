/**
 * kit.ts — what a base is made of in the Frontier: three sides, their buildings and units, and the mutations that
 * turn a plain army into a crazy one. Data only; the rules that read it are in frontier.ts.
 *
 * Every side has the same five jobs (mine, gun, small maker, big maker, helper), so a player who learned one side can
 * play them all. Distances are metres, times seconds.
 */
export type Side = 'human' | 'hive' | 'machine';
export const SIDES: readonly Side[] = ['human', 'hive', 'machine'];

export type BuildingKind =
  | 'command' | 'crane' | 'turret' | 'barracks' | 'workshop' | 'generator'
  | 'mother' | 'maw' | 'spitter' | 'hatchery' | 'pit' | 'spreader'
  | 'core' | 'harvester' | 'lance' | 'assembler' | 'foundry' | 'relay';
/** What a building is for. A heart is claimed with the land; the rest are built. */
export type Job = 'heart' | 'mine' | 'gun' | 'small' | 'big' | 'helper';

export interface GunDef { range: number; dmg: number; every: number; splash?: number }
export interface BuildingDef {
  side: Side;
  job: Job;
  /** Tiles across. */
  size: number;
  cost: number;
  hp: number;
  /** Seconds to go up. */
  time: number;
  gun?: GunDef;
  /** The unit it makes. */
  makes?: UnitKind;
}

export const TILE = 2;
/** A plot is this many tiles across. */
export const PLOT = 16;
export const HALF = (PLOT * TILE) / 2;

const b = (side: Side, job: Job, size: number, cost: number, hp: number, time: number, more: Partial<BuildingDef> = {}): BuildingDef => ({ side, job, size, cost, hp, time, ...more });

/**
 * Costs are set so the first 300 salvage buys a mine and a unit maker with enough left for the first squad: the first
 * two minutes are building, not waiting. Guns out-range every unit of the other sides except the siege ones.
 */
export const BUILDINGS: Readonly<Record<BuildingKind, BuildingDef>> = {
  command: b('human', 'heart', 3, 0, 900, 2),
  crane: b('human', 'mine', 2, 70, 240, 3),
  barracks: b('human', 'small', 2, 90, 320, 4, { makes: 'rifle' }),
  turret: b('human', 'gun', 1, 60, 240, 3, { gun: { range: 12, dmg: 8, every: 0.26 } }),
  workshop: b('human', 'big', 2, 160, 360, 5, { makes: 'tank' }),
  generator: b('human', 'helper', 2, 80, 220, 3),

  mother: b('hive', 'heart', 3, 0, 1000, 2),
  maw: b('hive', 'mine', 2, 70, 260, 3),
  hatchery: b('hive', 'small', 2, 90, 280, 4, { makes: 'runner' }),
  spitter: b('hive', 'gun', 1, 60, 220, 3, { gun: { range: 11, dmg: 18, every: 0.7, splash: 1.6 } }),
  pit: b('hive', 'big', 2, 160, 380, 5, { makes: 'brute' }),
  spreader: b('hive', 'helper', 1, 60, 180, 3),

  core: b('machine', 'heart', 3, 0, 850, 2),
  harvester: b('machine', 'mine', 2, 70, 280, 3),
  assembler: b('machine', 'small', 2, 90, 320, 4, { makes: 'drone' }),
  lance: b('machine', 'gun', 1, 70, 230, 3, { gun: { range: 15, dmg: 55, every: 1.6 } }),
  foundry: b('machine', 'big', 2, 170, 380, 5, { makes: 'sentinel' }),
  relay: b('machine', 'helper', 1, 70, 180, 3),
};

/** The kinds of a side in the order the build bar shows them, heart first. */
export const kindsOf = (side: Side): BuildingKind[] => (Object.keys(BUILDINGS) as BuildingKind[]).filter(k => BUILDINGS[k].side === side);
export const kindFor = (side: Side, job: Job): BuildingKind => kindsOf(side).find(k => BUILDINGS[k].job === job)!;

export type UnitKind = 'rifle' | 'tank' | 'juggernaut' | 'runner' | 'brute' | 'behemoth' | 'drone' | 'sentinel' | 'colossus' | 'hero';
export interface UnitDef {
  side: Side | null;
  /** Salvage for one order, and how many come out of it. */
  cost: number;
  batch: number;
  /** Room each one takes in the army. */
  room: number;
  time: number;
  hp: number;
  speed: number;
  range: number;
  dmg: number;
  every: number;
  splash?: number;
  /** How wide it stands. */
  r: number;
}
const u = (side: Side | null, cost: number, batch: number, room: number, time: number, hp: number, speed: number, range: number, dmg: number, every: number, r: number, splash?: number): UnitDef => ({ side, cost, batch, room, time, hp, speed, range, dmg, every, r, splash });

/** Same worth for the same salvage, spent differently: people shoot from afar, the hive comes in numbers, machines are few and tough. */
export const UNITS: Readonly<Record<UnitKind, UnitDef>> = {
  rifle: u('human', 30, 1, 1, 2, 60, 5, 9, 9, 0.5, 0.45),
  tank: u('human', 120, 1, 3, 5, 340, 3.6, 12, 42, 1.5, 1.3, 2),
  juggernaut: u('human', 350, 1, 6, 8, 1300, 3.8, 10, 26, 0.28, 1.6, 1),
  runner: u('hive', 30, 2, 1, 2, 48, 6.2, 1.5, 9, 0.7, 0.45),
  brute: u('hive', 110, 1, 3, 5, 420, 3.6, 2.2, 42, 1.1, 0.9, 1.6),
  behemoth: u('hive', 350, 1, 6, 8, 1700, 4, 3.2, 80, 1, 1.6, 3),
  drone: u('machine', 40, 1, 1, 2, 62, 5.8, 8, 8, 0.4, 0.5),
  sentinel: u('machine', 130, 1, 3, 5, 330, 3.6, 11, 30, 0.9, 1.1),
  colossus: u('machine', 350, 1, 6, 8, 1400, 3.4, 14, 120, 1.6, 1.9, 2.4),
  hero: u(null, 0, 0, 0, 0, 260, 6.6, 9.5, 13, 0.32, 0.45),
};
/**
 * What your level in the war is worth at your base: this much more health and damage for every level after the first, up
 * to `most` (level 26). A thank-you, not a key: at the most your own gun does 51 a second instead of 41, about half a
 * rifleman more in an army of twelve. Neighbours and raids are never made harder for it, and a giant is the same for all.
 */
export const HERO_LEVEL = { each: 0.01, most: 0.25 } as const;
export const heroGain = (level: number): number => 1 + Math.min(HERO_LEVEL.most, Math.max(0, HERO_LEVEL.each * ((Math.floor(level) || 1) - 1)));

/** A side's giant: the third unit card, and what you turn into. */
export const TITAN: Readonly<Record<Side, UnitKind>> = { human: 'juggernaut', hive: 'behemoth', machine: 'colossus' };

export const BALANCE = {
  start: 300,
  /** Salvage a second from one mine while you play. */
  mine: 3,
  /** And from the heart alone: enough for a new mine in two minutes. */
  heart: 0.6,
  /** Salvage an hour from one mine while you are away, for at most this many hours: a night fills it, a week does not. */
  awayPerHour: 50,
  awayHours: 8,
  army: 12,
  /** More room for each level of the heart. */
  armyPerLevel: 4,
  /** No side ever has more bodies than this on the field, whatever its mutations do. */
  bodies: 34,
  /** Raids to win before the giant can be made. */
  titanWins: 2,
  /** Seconds until you can transform again, and how long it lasts. Kills shorten the wait. */
  formWait: 75,
  formTime: 18,
  formKill: 2,
  heroBack: 5,
  /** The share of your salvage a lost raid can cost. */
  loss: 0.2,
  /** How long a beaten base is left alone: theirs, and yours. */
  shieldThem: 200,
  shieldYou: 300,
  /** First raid on you, and the time between them. Nobody is raided before their own first win. */
  raidEvery: 240,
  raidWarning: 15,
  maxLevel: 3,
  /** Each building level: this much more health and strength. */
  perLevel: 0.5,
  /** A neighbour past level 3 has this much more health for each level: there is always one that is hard. */
  perThem: 0.18,
  helperReach: 11,
  /** A thank-you for each player who raided the copy of your base and lost: about one cheap building. */
  guardPay: 60,
  /**
   * What your soldier sends home from the rest of the world (client/base-link.ts). An hour out there is about 200, two or
   * three buildings, and one mine gives as much in about a minute of play: a welcome on arrival, never instead of mines.
   */
  war: {
    pay: { dead: 2, soldier: 8, raid: 60, night: 60, battle: 60 },
    /** The most that waits for you: under what one mine digs while you sleep (awayPerHour × awayHours). */
    most: 360,
  },
} as const;

/** Nine lives of an army: a won raid deals three of these cards, and you keep the one you take. All stack, up to three times. */
export type Mutation = 'boom' | 'twins' | 'giant' | 'fire' | 'ice' | 'zap' | 'vampire' | 'undead' | 'fast' | 'spikes' | 'split' | 'gold';
export const MUTATIONS: readonly Mutation[] = ['boom', 'twins', 'giant', 'fire', 'ice', 'zap', 'vampire', 'undead', 'fast', 'spikes', 'split', 'gold'];
export const MUTATION_MAX = 3;
export type Mutations = Partial<Record<Mutation, number>>;

/** Two mutations that do something new together: found by playing, then shown with their name. */
export type Combo = 'bombs' | 'storm' | 'swarm' | 'deathless' | 'frenzy' | 'fortress' | 'steam' | 'jackpot';
export const COMBOS: Readonly<Record<Combo, readonly [Mutation, Mutation]>> = {
  bombs: ['fire', 'boom'], // blasts set everything alight
  storm: ['ice', 'zap'], // lightning freezes whoever it jumps to
  swarm: ['twins', 'split'], // the small ones split too
  deathless: ['giant', 'undead'], // stands up again with full health
  frenzy: ['vampire', 'fast'], // drinks twice as much
  fortress: ['giant', 'spikes'], // spikes hurt twice as much
  steam: ['fire', 'ice'], // what is burning and frozen takes 40% more
  jackpot: ['gold', 'boom'], // every kill pays
};
export const has = (m: Mutations, id: Mutation): number => m[id] ?? 0;
export const comboOn = (m: Mutations, c: Combo): boolean => COMBOS[c].every(id => has(m, id) > 0);
export const combosOf = (m: Mutations): Combo[] => (Object.keys(COMBOS) as Combo[]).filter(c => comboOn(m, c));
