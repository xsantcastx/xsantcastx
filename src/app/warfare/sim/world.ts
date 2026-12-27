/**
 * world.ts — the Warfare simulation: soldiers, guns, Walkers, Haven rules and kills.
 *
 * Pure TypeScript with no DOM, so the same file runs in the browser today (one local front with
 * stand-in bots) and on the game server later (design doc: "the server decides everything").
 * Clients only ever send a SoldierInput; everything else is decided here.
 *
 *   const w = createWorld(seed);
 *   const me = addSoldier(w, 'you', 'Guest 1234', false);
 *   setInput(w, me.id, input);   // every frame
 *   step(w, 1 / 60);             // fixed steps
 *   w.events                     // shots, hits and kills since the last drain
 */
import type { Stash } from './stash';
import { type Arena, arenaTick, createArena, everybody, type PitDay, type PitStash, seesPit } from './arena';
import { type ArmsHooks, type ArmsState, armsTick, blinded, createArms, dealt, smoked, smokeReach, useArms } from './arms';
import {
  createArmory, dropGun, gunDamage, gunHit, gunPlayerKill, gunRecord, gunShot, gunSummary, gunZombieKill, issueGun,
  settleKillLoot, type Armory, type GunSummary,
} from './guns';
import { createRecap, type Recap, recapTick } from './recap';
import { createTape, screenTick, type Tape } from './warscreen';
import { createLedger, record, type Ledger } from './ledger';
import { coverOf, placeProps, stashesOf } from './props';
import { attachCover, buildAshfall, circleFree, rayToWall, rng, Tile, tileAt, type WarMap } from './map';
import { clearWalk } from './nav';
import { batter, blockingOpening, shatterAlong, soldierOpenings, toggleDoor, zombieWaypoint, nearestOpening } from './openings';
import { CLIMB_SPEED, PLANKS_CARRIED } from './houses';
import { createParties, partyKill, sameParty, type Parties } from './party';
import { bagTick, freshBag, handStats, handsToBag, loadFromBag, reserveAmmo, refreshGear } from './bag';
import { bountyDeath, type BountyState, bountyTick, createBounties, headStep } from './bounty';
import { botAimOffset, type BotBrain, botHurt, botsHear, botStep, deployBot } from './bots';
import { createFame, createFameReader, type Fame, type FameReader, fameTick, type FameView } from './fame';
import { equipped, type Inventory } from './inventory';
import { itemDef } from './items';
import { challengesTick, type Daily } from './challenges';
import { raidDeeds } from './trip-deeds';
import { createExchange, type Exchange, exchangeTick, type MarketMsg } from './exchange';
import { botPets, type PetBook, type PetId, petsTick } from './pets';
import { createLoot, deathDrop, lootTick, hasRoomFor, nearestCrate, nearestPile, searchCrate, takeFromPile, zombieDrop, type LootState, type Pile } from './loot';
import {
  BOT_COUNT, COMBAT_TAG_S, HAVEN_RADIUS, inPit, HAVEN_REGEN_PER_S,
  HEAT_HP_STEP, heatAt, MAP_PX, RESPAWN_S, SOLDIER_HP, SOLDIER_RADIUS, SOLDIER_SPEED, SPAWN_SHIELD_S,
  SWAP_S, TILE, WALKER, wayOut, activeOutpost, OUTPOST_RADIUS, OUTPOSTS, AWARENESS, VISION_FOV, VISION_RANGE, WeaponId, WEAPONS, ZOMBIE_RADIUS, ZOMBIE_SPAWN_MIN_DIST, ZOMBIE_TARGET, NIGHT_KIT,
  STANCES, ZOMBIE_HEAD, type Stance,
} from './rules';
import type { Told } from './online';
import { type Beast, type BeastEvent, type BeastHooks, beastOn, beastSpeed, beastStep, beastTakes, BEAST, feed, isForm, type Web, webbed, websTick } from './forms';
import { createHordes, hordeFalls, type HordeHooks, type HordeNews, hordeSpeed, type HordeState, hordeTick } from './horde';
import { BURST, grow, less, more, POINTS, type SkillBook, skillsOf, wiped } from './skills';
import { paintBotGun, type SkinBook, skinKill, wearSkins } from './skins';
import { createForeman, foremanFalls, foremanMinds, type ForemanNews, type ForemanState, FOREMAN, foremanStep, foremanTick, radiation } from './meltdown';
import { ownCrowd, stepsTo, battleAgain, type Battle, battleKit, type BattleHooks, type BattleNews, battleTick, boostOf, broodKill, broodWay, buildingInReach, BATTLE, createBattle, sideIn } from './battle';
import { buildBattleMap, safeBase, type Side } from './battle-map';
import { type Building, BUILDING, type BuildKind, hurtBuilding } from './buildings';
import { createSiege, DEAD, fence, howl, maul, type Siege, SIEGE, siegeAgain, type SiegeHooks, siegeKit, type SiegeNews, type SiegeSide, siegeSpeed, siegeTick, siegeTurn, siegeWay } from './siege';
import { ANVIL, ashForHit, ashForKill, forgedOf, roundAnvil, useAnvil } from './anvil';
import { lightLantern, type SecretNews, secretFall, secretShot } from './secret';
import { createRaid, type Raid, raidAgain, raidDead, raidFalls, raidGate, type RaidHooks, raidLost, type RaidNews, raidOp, raidQuit, type RaidSelf, raidTick, sealOff } from './raid';
import { bringGun } from './bring';
import type { GunBuild } from './gun-build';
import type { ZombieLook } from './zombie-look';
import type { SeasonBook } from './season';
import { bootMachine, foesNear, isMachine, MACHINE, type MachineEvent, machineFalls, type MachineHooks, machineHurt, type MachineKind, type MachineMind, type MachineOrder, machineRadius, MACHINES, type MachineState, machineTurn } from './machines';
import { createKing, KING, kingFalls, kingHurt, kingRoused, kingStep, kingTick, kingToll, type KingHooks, type KingNews, type KingState } from './king';
import { createSupply, pryCrate, supplyTick, type SupplyNews, type SupplyState } from './supply';
import { type BannerState, claimForBots, createTerritory, type TerritoryNews, type TerritoryState, territoryTick } from './territory';
import { createWeather, litByBolt, rainOf, type Sky, skyNoise, skySight, WEATHER, weatherNow, type WeatherState, weatherTick } from './weather';
import {
  bloaterBlast, createUndead, docIvyCures, infect, GUN_NOISE, kindOf, makeNoise, newZombieStats, rise, RISEN, risenStep, undeadTick, ZOMBIE_TYPES, zombieSpeed,
  INFECTION, type Infection, type RisenState, type UndeadKind, type UndeadState, type ZombieKind, clockAt,
} from './zombies';

export interface SoldierInput {
  /** Movement, each axis −1..1 (a stick can give anything in between). */
  mx: number;
  my: number;
  /** Aim angle in radians, world space. */
  aim: number;
  fire: boolean;
  reload: boolean;
  /** Switch to slot 0 (main) or 1 (secondary). */
  swap: 0 | 1 | null;
  /** Ask for a stance (stand, crouch, prone); null or missing keeps the current one. */
  stance?: Stance | null;
  /** Open or shut the nearest door (acts on the press, sim/openings.ts). */
  use?: boolean;
  /** Hold to nail a plank over the nearest door or window. */
  barricade?: boolean;
  /** Throw what is in the throwing hand this many pixels ahead (acts on the press; missing or 0 = not pressed). */
  toss?: number;
  /** Swing the melee weapon, or the rifle butt (acts on the press). */
  strike?: boolean;
  /** Turn into your creature, or back (acts on the press, sim/forms.ts). */
  morph?: boolean;
}

export interface GunState {
  id: WeaponId;
  ammo: number;
  /** The physical gun (sim/guns.ts): its serial, kill record and lineage. */
  serial: string;
}

/** The start kit, by slot: what a fresh soldier is handed. */
export const START_KIT: readonly [WeaponId, WeaponId] = ['ridgeback', 'warden'];

export interface Soldier {
  id: string;
  name: string;
  bot: boolean;
  x: number;
  y: number;
  aim: number;
  hp: number;
  /** Armour soaks hits before health (none in the sim yet: the HUD shows the empty orb). */
  armour: number;
  maxArmour: number;
  alive: boolean;
  respawnAt: number;
  guns: [GunState, GunState];
  active: 0 | 1;
  nextShotAt: number;
  reloadUntil: number;
  /** Shot or was shot outside a safe zone until this time: Haven's border blocks them. */
  combatUntil: number;
  shieldUntil: number;
  /** In Haven or the open Outpost: cannot fire or be hurt. */
  inSafe: boolean;
  /** Standing, crouched or prone: sets speed, how far you see, and whether low cover hides you. */
  stance: Stance;
  /** On a raid, or between two (sim/raid.ts). */
  raid?: RaidSelf;
  /** Zombies vs Humans (sim/siege.ts): held by the legs until then, and last hurt. */
  slowUntil?: number;
  /** Zone battle (sim/buildings.ts): being healed by a building, this much a second. */
  healed?: number;
  hurtAt?: number;
  /** Kills this life: players and zombies. Reset on death. */
  kills: number;
  zombieKills: number;
  /** Experience and the skills taken for it (sim/skills.ts). Players only. */
  skills?: SkillBook;
  /** What they bring into a round (sim/bring.ts): the zombie they made, and the gun every new life there starts with. */
  look?: ZombieLook;
  build?: GunBuild;
  /** The creature they turn into: its charge, and the creature itself while they are one (sim/forms.ts). Players only, and a few bots. */
  beast?: Beast;
  /** Held by a web until then (sim/forms.ts). */
  webUntil?: number;
  killedBy: string | null;
  input: SoldierInput;
  firePressed: boolean;
  /** What a bot knows and plans this life (sim/bots.ts); never sent to clients. */
  brain?: BotBrain | null;
  /** Died to the dead: playing a zombie for a minute (sim/zombies.ts). */
  risen?: RisenState | null;
  /** Planks carried for barricading, the `use` key last step, and seconds into the plank being nailed. */
  planks: number;
  usePressed: boolean;
  boarding: number;
  /** The throw and hit keys last step (sim/arms.ts). */
  tossPressed?: boolean;
  strikePressed?: boolean;
  /** A throw (px) or a swing (0) waiting for the hands to be free (sim/arms.ts PRESS_S). */
  armsNext?: { toss: number; aim: number; until: number } | null;
  /** Blinded by a flash until then (sim/arms.ts). */
  blindUntil?: number;
  /** Seconds into taking a head off a body (sim/bounty.ts). */
  cutting?: number;
  /** Bitten and still alive: cured by Doc Ivy in Haven, or you turn when the clock runs out (sim/zombies.ts). */
  infection?: Infection | null;
  /** The bag and what is worn and held (sim/inventory.ts, sim/bag.ts). */
  inv: Inventory;
  /** Rises on every bag change, so the Bag screen and the server's bag message redraw only then. */
  invRev?: number;
  /** Banked Scrap: yours for good, kept through death (sim/loot.ts bankValuables). */
  scrap?: number;
  /** What lies safe in Haven, kept through death (sim/stash.ts); players only, made the first time it is opened. */
  stash?: Stash;
  /** Mags fronts rounds again from this time (sim/shop.ts RATION). */
  rationAt?: number;
  /** Kills to spend on skins and the skins bought, per gun model (sim/skins.ts): yours for good, like the Scrap. */
  skins?: SkinBook;
  /** Crates searched since the last rare find (sim/loot.ts RARE_PITY). */
  pity?: number;
  /** Medicine being used: item id and when it takes effect (sim/bag.ts). */
  using?: { id: string; until: number } | null;
  /** Seconds into prying a supply crate open (sim/supply.ts). */
  prying?: number;
  /** Today's challenges so far (sim/challenges.ts); players only. */
  daily?: Daily;
  /** The banner they fly and the points they ever took (sim/territory.ts), and the days they won (sim/fame.ts): theirs for good. */
  banner?: BannerState;
  days?: number[];
  /** The pets they own and the one that follows them (sim/pets.ts): looks only, kept through death. */
  pets?: PetBook;
  /** Online, a player who is not saved between visits: they cannot trade (sim/exchange.ts). */
  guest?: boolean;
  /** Fighting in the Arena: what they had when they went in (sim/arena.ts); and today's paid wins there. */
  pit?: PitStash | null;
  /** This season's points, and the seasons whose banner they won (sim/season.ts). */
  season?: SeasonBook;
  /** In the melted plant: how far into the next second of its toll (sim/meltdown.ts). */
  dose?: number;
  pitDay?: PitDay;
  /** The day their base last sent them Scrap (sim/basepay.ts). */
  basePay?: number;
}

export interface Zombie {
  id: number;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  heat: number;
  targetId: string | null;
  biteAt: number;
  wander: number;
  /** Heard a shot: walk toward this point until it is reached or a soldier is seen. */
  noiseX: number;
  noiseY: number;
  noiseUntil: number;
  /** Walker, Runner or Bloater (sim/zombies.ts); missing means Walker. */
  kind?: ZombieKind;
  /** Dazed by a flash until then: stands still and bites nobody (sim/arms.ts). */
  dazedUntil?: number;
  /** The nest it came out of (sim/buildings.ts): it is on the hive's side and does what that nest's owner says. */
  nest?: number;
  /** Screamed into a run until then (sim/siege.ts). */
  rageUntil?: number;
  /** Whose it is, for the zone battle; the war's dead have none. */
  side?: Side;
  /** A machine (sim/machines.ts): what it was told, the id of the building that made it, which way it faces and what it knows. */
  order?: MachineOrder;
  home?: string;
  aim?: number;
  mech?: MachineMind;
}

export type WarEvent =
  | { type: 'shot'; by: string; weapon: WeaponId; x1: number; y1: number; x2: number; y2: number }
  // For a soldier hit: who was hit, and where the shot came from (fromX/fromY are left out for a silenced gun
  // once the server filters it, so the victim only gets a rough direction).
  // `by`, `dmg` and `armour` are for the shooter's own hit marker (client/feedback.ts); a server sends them to nobody else.
  | { type: 'hit'; x: number; y: number; zombie: boolean; victim?: string; fromX?: number; fromY?: number; silenced?: boolean; by?: string; dmg?: number; armour?: 'soak' | 'broke' }
  | { type: 'kill'; killer: string; killerName: string; victim: string; victimName: string; weapon: WeaponId; /** What did it when it was not the gun (sim/arms.ts). */ tool?: string; asZombie?: boolean }
  | { type: 'zombieKill'; killer: string; x: number; y: number }
  | { type: 'death'; victim: string; by: string }
  // A new level (sim/skills.ts), and a horde on its way or beaten (sim/horde.ts): `n` = the level, or how many they were.
  | { type: 'rank'; who: string; n: number; x: number; y: number }
  | { type: 'horde'; what: HordeNews; who: string; x: number; y: number; n: number }
  // A creature (sim/forms.ts): turned, turned back, broken, or one of its moves.
  | BeastEvent
  | { type: 'bite'; target: string }
  | { type: 'infected'; victim: string; by: UndeadKind }
  | { type: 'bitten'; victim: string; until: number }
  | { type: 'cured'; victim: string }
  | { type: 'ration'; victim: string; n: number }
  // Your kills now pay for this gun's next skin (sim/skins.ts); `name` = the skin.
  | { type: 'skinReady'; victim: string; weapon: WeaponId; name: string }
  | { type: 'blast'; x: number; y: number }
  // One of the dead burst over the others (sim/skill-tree.ts).
  | { type: 'pop'; x: number; y: number }
  // The machines (sim/machines.ts).
  | MachineEvent
  // Online only: a shot out of your sight but within earshot, placed roughly (game-server visibility.ts).
  | { type: 'heard'; weapon: WeaponId; silenced: boolean; x: number; y: number }
  // Thrown and swung (sim/arms.ts): the flight, what happened where it landed, and a swing.
  | { type: 'throw'; by: string; item: string; x0: number; y0: number; x: number; y: number; at: number; land: number; ends: number }
  | { type: 'burst'; item: string; x: number; y: number }
  | { type: 'swing'; by: string; item: string; x: number; y: number }
  // A flash caught this soldier's eyes; a server tells only them.
  | { type: 'blinded'; victim: string; until: number }
  // Bounties (sim/bounty.ts): a price put up, a streak earned one, the wanted one is down, the head taken, paid for,
  // back on the board, or its owner got it back. `posters` paid for it and hear who did the job.
  | { type: 'bounty'; what: 'posted' | 'streak' | 'down' | 'taken' | 'paid' | 'back' | 'escaped'; target: string; name: string; by?: string; byName?: string; pay: number; posters?: string[] }
  // A supply drop (sim/supply.ts): who opened it or carries the mark, and the item ids that came out.
  | { type: 'supply'; what: SupplyNews; x: number; y: number; by?: string; byName?: string; got?: string[] }
  // The Zombie King (sim/king.ts): called out, up, an attack winding up (`at` to `lands`, `a` = which way), stunned,
  // slain (`by` landed the killing shot and `got` it) or gone with the dawn.
  | { type: 'king'; what: KingNews; x: number; y: number; at?: number; lands?: number; a?: number; by?: string; byName?: string; got?: string[] }
  // A daily challenge done and paid (sim/challenges.ts).
  | { type: 'challenge'; who: string; id: string; pay: number }
  // The day's Scrap from `who`'s base (sim/basepay.ts); 0: they had it already.
  | { type: 'basePay'; who: string; n: number }
  // Territories (sim/territory.ts): `site` changed hands or is under attack, `by` whom, and `who` held it; or pay day for `who`.
  | { type: 'territory'; what: TerritoryNews; site: string; by?: string; byName?: string; who?: string; n?: number }
  // Among the best of a day gone by (sim/fame.ts): the day's skin is yours.
  | { type: 'dayPrize'; who: string; day: number; place: number }
  // A new rank this season (sim/season.ts).
  | { type: 'season'; who: string; rank: number }
  // The melted plant's Foreman (sim/meltdown.ts): up, venting (it lands at `lands`), or down and to whom.
  | { type: 'foreman'; what: ForemanNews; x: number; y: number; at?: number; lands?: number; by?: string; byName?: string; got?: string[] }
  // A pet found (sim/pets.ts); `first` = their first of that kind.
  | { type: 'pet'; who: string; id: PetId; first: boolean }
  // Something came into your box at the Exchange (sim/exchange.ts): `n` Scrap for a sale, or what you paid.
  | { type: 'market'; who: string; what: 'sold' | 'bought' | 'back'; id: string; n: number }
  // The Arena (sim/arena.ts): somebody in the pit went down; a bet paid (`n` = what it won, on top of the stake) or
  // beating the house did; a bet came back, for want of one against it or because the fighters changed (`moved`).
  | { type: 'arena'; what: 'down'; who: string; name: string; by: string; byName: string }
  | { type: 'arena'; what: 'paid' | 'prize'; who: string; n: number }
  | { type: 'arena'; what: 'back'; who: string; n: number; side: 0 | 1; moved: boolean }
  // Zombies vs Humans (sim/siege.ts): `n` = the wave or the humans left; and a howler's scream.
  | { type: 'siege'; what: SiegeNews; who?: string; name?: string; n: number; win?: SiegeSide }
  | { type: 'howl'; x: number; y: number }
  // The zone battle (sim/battle.ts): a zone changed hands (`n` = how many that side holds now), or it is over; a building shot, and one came down.
  | { type: 'battle'; what: BattleNews; zone?: string; side?: Side; n?: number }
  | { type: 'fired'; build: BuildKind; x1: number; y1: number; x2: number; y2: number }
  | { type: 'razed'; build: BuildKind; x: number; y: number }
  // Its Anvil and its secret (sim/anvil.ts, sim/secret.ts): `n` = the gun's new level, or how many so far.
  | { type: 'secret'; what: SecretNews; who?: string; name?: string; n: number; x: number; y: number }
  // The Raid (sim/raid.ts): somebody went in, runs out of air, got out or fell.
  | { type: 'raid'; what: RaidNews; who: string; name: string }
  // A door or window changed (sim/openings.ts): tile index and packed state (houses.ts openingState).
  | { type: 'opening'; i: number; s: number; why: 'open' | 'close' | 'plank' | 'unplank' | 'break' | 'damage' };

export interface World {
  time: number;
  map: WarMap;
  soldiers: Map<string, Soldier>;
  zombies: Zombie[];
  events: WarEvent[];
  /** Every shot, hit, kill, death, reload, swap and zone crossing, plus running totals (sim/ledger.ts). */
  ledger: Ledger;
  /** Every gun ever made on this front, with its record and lineage (sim/guns.ts). */
  armory: Armory;
  rand: () => number;
  nextZombieId: number;
  spawnCheckAt: number;
  /** Camping watch and the day/night log (sim/zombies.ts). */
  undead: UndeadState;
  /** Parties of up to four (sim/party.ts): no friendly fire inside one. */
  parties: Parties;
  /** Loot on the ground, crates searched, item ids (sim/loot.ts). */
  loot: LootState;
  /** Who is wanted, the heads on the way to Haven, and where they were last seen (sim/bounty.ts). */
  bounties: BountyState;
  /** The supply drop out there now, and who carries the last one home (sim/supply.ts). */
  supply: SupplyState;
  /** The Zombie King, once a night (sim/king.ts). */
  king: KingState;
  /** The packs that come for players, and when the next is due (sim/horde.ts). */
  hordes: HordeState;
  /** The melted plant's Foreman (sim/meltdown.ts). */
  foreman: ForemanState;
  /** The machines' squads, ways and marks (sim/machines.ts); missing on a front that never had one. */
  machines?: MachineState;
  /** Everything thrown and not yet spent (sim/arms.ts). */
  arms: ArmsState;
  /** Webs on the ground (sim/forms.ts). */
  webs: Web[];
  nextWebId: number;
  /** Footprints in the ash and the last sky logged (sim/weather.ts); `sky` holds one sky for a staged test. */
  weather: WeatherState;
  sky?: Sky;
  /** The fight in the pit, the bets on it and who is watching (sim/arena.ts). */
  arena: Arena;
  /** Last ledger row counted toward the daily challenges (sim/challenges.ts). */
  dailySeq: number;
  /** The eight points and whose banner flies there (sim/territory.ts). */
  territory: TerritoryState;
  /** Today's board and the Hall of Fame (sim/fame.ts); a server's fronts share one. */
  fame: Fame;
  fameReader: FameReader;
  /** Online only: what the server says the board shows this player. */
  fameTold?: FameView;
  /** Last ledger row that was looked at for pets (sim/pets.ts). */
  petSeq: number;
  /** The Broker's book (sim/exchange.ts); on a server all fronts share one. */
  exchange: Exchange;
  /** Online only: the Exchange as the server last told it. */
  market?: MarketMsg;
  /** The last minute on tape for Haven's war screen, and the last hour's stories (sim/warscreen.ts, sim/recap.ts). */
  tape: Tape;
  recap: Recap;
  /** Online only: what the server says about the prices on heads (sim/online.ts). */
  told?: Told;
  /** This is a round of Zombies vs Humans, not the war (sim/siege.ts). */
  siege?: Siege;
  /** This is the sealed district of the Raid, not the war (sim/raid.ts). */
  raid?: Raid;
  /** This is a zone battle on the big map (sim/battle.ts). */
  battle?: Battle;
  /** What a player's battle orders need of this file: sim/bag.ts, which passes them on, cannot import it. */
  battleHooks?: BattleHooks;
}

const CX = MAP_PX / 2;
const CY = MAP_PX / 2;
const BOT_NAMES = ['Vex', 'Kilo-4', 'Rook', 'Sable', 'Mako', 'Juno', 'Brask', 'Tally', 'Onyx', 'Quill', 'Dray', 'Pike'];

export const idleInput = (): SoldierInput => ({ mx: 0, my: 0, aim: 0, fire: false, reload: false, swap: null });

/**
 * `startTime` is the world clock in seconds. Clients pass wall-clock time so the Outpost rotation
 * is the same for everyone (and matches the server once fronts are live).
 */
export function createWorld(seed: number, bots = BOT_COUNT, startTime = 0, mode: 'war' | 'siege' | 'battle' | 'raid' = 'war'): World {
  const w: World = {
    time: startTime,
    map: withCover(mode === 'battle' ? buildBattleMap(seed).map : mode === 'siege' ? fence(buildAshfall(seed)) : mode === 'raid' ? sealOff(buildAshfall(seed)) : buildAshfall(seed)),
    soldiers: new Map(),
    zombies: [],
    events: [],
    ledger: createLedger(),
    armory: createArmory(),
    rand: rng(seed ^ 0x9e3779b9),
    nextZombieId: 1,
    spawnCheckAt: 0,
    undead: createUndead(),
    parties: createParties(),
    loot: createLoot(),
    bounties: createBounties(),
    supply: createSupply(startTime),
    king: createKing(), foreman: createForeman(startTime),
    hordes: createHordes(),
    arms: createArms(), webs: [], nextWebId: 1,
    weather: createWeather(startTime),
    arena: createArena(),
    dailySeq: 0,
    territory: createTerritory(startTime),
    fame: createFame(startTime),
    fameReader: createFameReader(),
    petSeq: 0,
    exchange: createExchange(seed),
    tape: createTape(),
    recap: createRecap(startTime),
  };
  if (mode === 'raid') {
    w.raid = createRaid();
    for (let i = 0; i < bots; i++) addSoldier(w, `bot-${i}`, BOT_NAMES[i % BOT_NAMES.length], true);
    raidDead(w, raidHooks);
    return w;
  }
  if (mode !== 'war') {
    if (mode === 'battle') { w.battle = createBattle(startTime, w); w.battleHooks = battleHooks; } else w.siege = createSiege(startTime, w.map);
    for (let i = 0; i < bots; i++) addSoldier(w, `bot-${i}`, BOT_NAMES[i % BOT_NAMES.length], true);
    return w;
  }
  for (let i = 0; i < bots; i++) deployBot(w, addSoldier(w, `bot-${i}`, BOT_NAMES[i % BOT_NAMES.length], true), true);
  claimForBots(w);
  for (let i = 0; i < ZOMBIE_TARGET; i++) spawnZombie(w, true);
  return w;
}

/** Ashfall with its solid props (sandbags, cars, hedgehogs, lamps, tents) turned into collision and low cover. */
function withCover(map: WarMap): WarMap {
  const props = placeProps(map);
  attachCover(map, coverOf(props));
  map.stash = stashesOf(map, props);
  return map;
}

export function inHaven(x: number, y: number): boolean {
  return Math.hypot(x - CX, y - CY) < HAVEN_RADIUS;
}

/** Inside Haven or inside the Outpost that is safe right now. */
export function inSafeZone(x: number, y: number, t: number): boolean {
  if (inHaven(x, y)) return true;
  const o = OUTPOSTS[activeOutpost(t).index];
  return Math.hypot(x - o.x, y - o.y) < OUTPOST_RADIUS;
}

export function addSoldier(w: World, id: string, name: string, bot: boolean): Soldier {
  const s: Soldier = {
    id, name, bot, x: CX, y: CY, aim: 0, hp: SOLDIER_HP, armour: 0, maxArmour: 100, alive: true, respawnAt: 0,
    guns: [{ id: START_KIT[0], ammo: 0, serial: '' }, { id: START_KIT[1], ammo: 0, serial: '' }],
    active: 0, nextShotAt: 0, reloadUntil: 0, combatUntil: 0, shieldUntil: 0, inSafe: true, stance: 'stand',
    kills: 0, zombieKills: 0, killedBy: null, input: idleInput(), firePressed: false,
    planks: PLANKS_CARRIED, usePressed: false, boarding: 0,
    inv: null as unknown as Inventory,
    ...(bot ? { pets: botPets(id) } : {}),
  };
  placeInHaven(w, s);
  w.soldiers.set(id, s);
  record(w.ledger, { t: w.time, kind: 'spawn', actor: id, x: s.x, y: s.y });
  rearm(w, s);
  freshBag(w, s);
  if (w.siege) siegeKit(w, s);
  if (w.raid) raidGate(w, s, raidHooks);
  if (w.battle) battleKit(w, s);
  return s;
}

export function setInput(w: World, id: string, input: SoldierInput): void {
  const s = w.soldiers.get(id);
  if (s) s.input = input;
}

function placeInHaven(w: World, s: Soldier): void {
  for (let i = 0; i < 40; i++) {
    const a = w.rand() * Math.PI * 2;
    const r = w.rand() * (HAVEN_RADIUS - 2 * TILE);
    const x = CX + Math.cos(a) * r, y = CY + Math.sin(a) * r;
    if (circleFree(w.map, x, y, SOLDIER_RADIUS)) { s.x = x; s.y = y; return; }
  }
  s.x = CX; s.y = CY;
}

/** Advance the world by dt seconds. */
export function step(w: World, dt: number): void {
  w.time += dt;
  for (const s of w.soldiers.values()) {
    if (s.pit) continue; // the Arena moves them (sim/arena.ts)
    if (!s.alive) {
      if (w.time >= s.respawnAt) { if (w.siege) siegeAgain(w, s, siegeHooks); else if (w.battle) battleAgain(w, s, battleHooks); else if (w.raid) raidAgain(w, s, raidHooks); else respawn(w, s); }
      continue;
    }
    if (s.risen) { risenStep(w, s, dt, undeadHooks); continue; }
    if (s.bot) botStep(w, s, dt, botHooks);
    moveSoldier(w, s, dt);
    // One held key, one job: the crate, then a head, then what lies about.
    if (!pryCrate(w, s, dt)) {
      soldierLoot(w, s);
      headStep(w, s, dt);
      soldierOpenings(w, s, dt);
    }
    if (!beastStep(w, s, dt, beastHooks)) {
      useArms(w, s, armsHooks);
      useGun(w, s);
    }
    bagTick(w, s);
    if (s.infection && !docIvyCures(w, s) && w.time >= s.infection.until) turn(w, s);
    const toll = s.alive && !w.battle ? radiation(w, s, dt) : 0;
    if (toll) damageSoldier(w, s, toll, null, null, 0, undefined, undefined, 'radiation');
  }
  if (w.raid) {
    for (const [id, op] of w.raid.asked) { const s = w.soldiers.get(id); if (s) raidOp(w, s, op, raidHooks); }
    w.raid.asked.clear();
    for (const z of w.zombies) moveZombie(w, z, dt);
    armsTick(w, armsHooks);
    lootTick(w);
    websTick(w, beastHooks);
    raidTick(w, raidHooks);
    raidDeeds(w);
    return;
  }
  if (w.siege || w.battle) {
    if ((w.siege ?? w.battle!).phase !== 'over') for (const z of w.zombies) moveZombie(w, z, dt);
    armsTick(w, armsHooks);
    lootTick(w);
    if (w.siege) siegeTick(w, dt, siegeHooks); else battleTick(w, dt, battleHooks);
    return;
  }
  for (const z of w.zombies) moveZombie(w, z, dt);
  if (w.time >= w.spawnCheckAt) {
    w.spawnCheckAt = w.time + 1;
    if (w.zombies.length < ZOMBIE_TARGET) spawnZombie(w, false);
  }
  armsTick(w, armsHooks);
  websTick(w, beastHooks);
  undeadTick(w);
  lootTick(w);
  bountyTick(w);
  supplyTick(w);
  territoryTick(w, dt);
  arenaTick(w, dt);
  kingTick(w);
  hordeTick(w, dt, hordeHooks);
  foremanTick(w);
  weatherTick(w);
  challengesTick(w);
  fameTick(w);
  petsTick(w);
  exchangeTick(w);
  recapTick(w);
  screenTick(w);
}

/**
 * What the use key would search or pick up here, or null when it goes to a door: a shut door nearer than the loot
 * takes the press. An open one never does, or you could not search the cupboard beside the doorway you stand in.
 * The prompt on screen asks this too, so what it says is what happens.
 */
export function lootAtHand(w: World, s: Soldier): { pile: Pile | null; crate: number | null } | null {
  // A pile you have no room for never keeps you from the crate beside it.
  const near = nearestPile(w, s.x, s.y), pile = near && hasRoomFor(w, s, near) ? near : null;
  const crate = pile ? null : nearestCrate(w, s.x, s.y);
  if (!pile && crate === null) return null;
  const n = w.map.size, middle = (i: number) => Math.hypot((i % n + 0.5) * TILE - s.x, (Math.floor(i / n) + 0.5) * TILE - s.y);
  const door = nearestOpening(w, s.x, s.y, d => d.kind === 'door' && !d.open && !d.broken && d.planks === 0);
  if (door && middle(door.i) < (pile ? Math.hypot(pile.x - s.x, pile.y - s.y) : middle(crate!))) return null;
  return { pile, crate };
}

function soldierLoot(w: World, s: Soldier): void {
  if (!s.input.use || s.usePressed) return;
  if (w.siege && !s.bot && (useAnvil(w, s) || lightLantern(w, s))) { s.usePressed = true; return; }
  const at = lootAtHand(w, s);
  if (!at) return;
  s.usePressed = true; // the door code sees no new press this step
  if (at.pile) takeFromPile(w, s, at.pile); else searchCrate(w, s, at.crate!);
  s.invRev = (s.invRev ?? 0) + 1;
}

/** Ground nobody fights on: Haven and the open Outpost, or a side's base in a zone battle (which the other side cannot enter). */
export const safeGround = (w: World, x: number, y: number): boolean => (w.battle ? !!safeBase(w.map, x, y) : inSafeZone(x, y, w.time));
/** Safe for this soldier: in a zone battle only their own base. */
const safeFor = (w: World, s: Soldier, x: number, y: number): boolean => (w.battle ? safeBase(w.map, x, y)?.side === sideIn(w, s.id) : inSafeZone(x, y, w.time));

const botHooks = { canSee: (w: World, s: Soldier, x: number, y: number) => canSee(w, s, x, y), canSeeSoldier };

const undeadHooks = {
  safeGround,
  bite: (w: World, victim: Soldier, dmg: number, by: Soldier) => {
    victim.combatUntil = w.time + COMBAT_TAG_S;
    // Grabbed: a bitten soldier flinches and can't fire for a moment, so up close the dead win and at
    // range the gun does (the Left 4 Dead rule: an infected that reaches you pins you).
    victim.nextShotAt = Math.max(victim.nextShotAt, w.time + (by.bot && !victim.bot ? RISEN.botFlinch : RISEN.flinch));
    w.events.push({ type: 'bite', target: victim.id });
    record(w.ledger, { t: w.time, kind: 'bite', actor: victim.id, target: by.id, zombieType: 'risen', asZombie: true, x: victim.x, y: victim.y, dmg, hpAfter: Math.max(0, victim.hp - dmg) });
    damageSoldier(w, victim, dmg, by, null);
    infect(w, victim, by.id, 'risen');
  },
  respawn: (w: World, s: Soldier) => respawn(w, s),
  shut: (w: World, s: Soldier, aim: number) => !!blockingOpening(w, s, aim),
  smash: (w: World, s: Soldier, aim: number, dmg: number) => {
    const b = w.battle && buildingInReach(w, sideIn(w, s.id), s.x + Math.cos(aim) * SOLDIER_RADIUS, s.y + Math.sin(aim) * SOLDIER_RADIUS, SOLDIER_RADIUS * 2);
    if (b) { hitBuilding(w, b, dmg * boostOf(w, s.id), s.id); return true; }
    // Claws on a machine: they tear at it as the dead do.
    const q = w.machines && w.zombies.find(z => isMachine(z) && !ownCrowd(w, s, z) && z.kind !== 'drone' && Math.hypot(z.x - s.x, z.y - s.y) < MACHINES[z.kind].radius + SOLDIER_RADIUS + 14 && Math.cos(Math.atan2(z.y - s.y, z.x - s.x) - aim) > 0.3);
    if (q) { armsHooks.hurtZombie(w, q, dmg * MACHINE.torn * boostOf(w, s.id), s, 'claws', 0); return true; }
    const o = blockingOpening(w, s, aim);
    if (!o) return false;
    batter(w, s.id, o, dmg);
    return true;
  },
};

function oneMoreBot(w: World): void {
  let n = 0;
  while (w.soldiers.has(`bot-${n}`)) n++;
  addSoldier(w, `bot-${n}`, BOT_NAMES[n % BOT_NAMES.length], true);
}
const siegeHooks: SiegeHooks = { sees: (w, s, x, y) => canSee(w, s, x, y), fresh: respawn, bot: oneMoreBot };

function hitBuilding(w: World, b: Building, dmg: number, by: string): void {
  w.events.push({ type: 'hit', x: b.x, y: b.y, zombie: false, by, dmg });
  hurtBuilding(w, w.battle!.buildings, b, dmg, by);
}

export const battleHooks: BattleHooks = {
  fresh: respawn, bot: oneMoreBot, sideOf: (w, s) => sideIn(w, s.id), canBeHurt,
  clear: (w, x, y, x2, y2) => {
    const a = Math.atan2(y2 - y, x2 - x), r = BUILDING.radius + 2;
    return lineOfSight(w, x + Math.cos(a) * r, y + Math.sin(a) * r, x2, y2, STANCES.stand.eye, STANCES.crouch.head);
  },
  hurtSoldier: (w, s, dmg, b) => damageSoldier(w, s, dmg, w.soldiers.get(b.owner) ?? null, null, 0, undefined, undefined, b.kind),
  hurtZombie: (w, z, dmg, b) => {
    z.hp -= machineHurt(w, z, dmg, b);
    if (z.hp <= 0) zombieDies(w, z, w.soldiers.get(b.owner) ?? null, 0, undefined, b.kind);
  },
  hatch: (w, b, kind) => {
    const machine = isMachine({ kind }) ? kind as MachineKind : null, foot = machine ? MACHINES[machine].foot : ZOMBIE_RADIUS;
    if (w.zombies.filter(z => isMachine(z) === !!machine).length >= (machine ? BATTLE.machines : BATTLE.crowd)) return;
    for (let k = 0; k < 12; k++) {
      const a = w.rand() * Math.PI * 2, r = BUILDING.radius + foot + 6, x = b.x + Math.cos(a) * r, y = b.y + Math.sin(a) * r;
      if (!circleFree(w.map, x, y, foot)) continue;
      if (machine) { const z = bootMachine(w, machine, x, y, { nest: b.id, aim: b.rot }); z.hp = z.maxHp = Math.round(z.maxHp * BATTLE.machineHp); return; }
      const hp = Math.round(ZOMBIE_TYPES[kind].hp * (1 + 0.2 * (b.level - 1)));
      w.zombies.push({ id: w.nextZombieId++, x, y, hp, maxHp: hp, heat: 1, targetId: null, biteAt: 0, wander: a, noiseX: 0, noiseY: 0, noiseUntil: 0, kind, nest: b.id });
      return;
    }
  },
};

const raidHooks: RaidHooks = {
  sees: (w, s, x, y) => canSee(w, s, x, y),
  fresh: respawn,
  choke: (w, s) => {
    if (s.beast?.on) s.beast = { ...s.beast, on: undefined }; // no creature breathes for you
    damageSoldier(w, s, s.hp, null, null, 0, undefined, undefined, 'radiation');
  },
};
/** Gone from the page in the middle of a raid (game-server/src/raid-room.ts). */
export const quitRaid = (w: World, s: Soldier): void => raidQuit(w, s, raidHooks);

function respawn(w: World, s: Soldier): void {
  s.alive = true;
  s.hp = SOLDIER_HP;
  s.guns[0].ammo = WEAPONS[s.guns[0].id].magazine;
  s.guns[1].ammo = WEAPONS[s.guns[1].id].magazine;
  rearm(w, s);
  s.active = 0;
  s.reloadUntil = 0;
  s.combatUntil = 0;
  s.kills = 0;
  s.zombieKills = 0;
  s.skills = wiped(s.skills);
  s.killedBy = null;
  s.webUntil = 0;
  if (!s.bot) s.beast = undefined; // a new life's first creature is ready at once
  s.inSafe = true;
  s.risen = null;
  s.planks = PLANKS_CARRIED;
  s.boarding = 0;
  s.cutting = 0;
  s.infection = null;
  s.using = null;
  s.prying = 0;
  s.brain = null;
  s.armsNext = null;
  s.blindUntil = 0;
  s.slowUntil = 0;
  placeInHaven(w, s);
  if (s.bot && !w.siege && !w.raid) deployBot(w, s);
  freshBag(w, s);
  bringGun(w, s);
  if (w.siege) siegeKit(w, s);
  if (w.battle) battleKit(w, s);
  record(w.ledger, { t: w.time, kind: 'spawn', actor: s.id, x: s.x, y: s.y });
}

/** A fresh start-kit gun in every slot whose gun this soldier no longer holds (lost on death, or new). */
function rearm(w: World, s: Soldier): void {
  for (const slot of [0, 1] as const) {
    if (gunRecord(w.armory, s.guns[slot].serial)?.holder === s.id) continue;
    const id = START_KIT[slot];
    const g = issueGun(w.armory, w.ledger, w.time, id, s);
    if (s.bot && slot === 0) paintBotGun(g);
    s.guns[slot] = { id, ammo: WEAPONS[id].magazine, serial: g.serial };
  }
  wearSkins(w, s);
}

/** The HUD's and gun card's view of the gun in this soldier's hands. */
export function activeGunSummary(w: World, id: string): GunSummary | null {
  const s = w.soldiers.get(id);
  return s && !s.pit && !inPit(s.x, s.y) ? gunSummary(w.armory, s.guns[s.active].serial) : null;
}

export function moveSoldier(w: World, s: Soldier, dt: number): void {
  const inp = s.input;
  s.aim = inp.aim;
  let mx = inp.mx, my = inp.my;
  const len = Math.hypot(mx, my);
  if (len > 1) { mx /= len; my /= len; }
  const form = beastOn(s), want = s.risen || form ? 'stand' : inp.stance ?? s.stance;
  if (want !== s.stance && STANCES[want]) {
    s.stance = want;
    record(w.ledger, { t: w.time, kind: 'stance', actor: s.id, x: s.x, y: s.y, name: want });
  }
  const speed = SOLDIER_SPEED * dt * (s.risen ? 1 : STANCES[s.stance].speed * more(skillsOf(s).speed) * beastSpeed(s) * (webbed(w, s) ? BEAST.webSlow : 1) * (w.time < (s.slowUntil ?? 0) ? DEAD.grab : 1)) * climbing(w, s.x, s.y);
  const tagged = w.time < s.combatUntil;
  const tryMove = (nx: number, ny: number) => {
    if (!circleFree(w.map, nx, ny, SOLDIER_RADIUS, form?.id === 'bat')) return false; // wings clear a crate, not a wall
    // Combat tag: a tagged soldier outside Haven cannot step in.
    if (w.battle ? safeGround(w, nx, ny) && !safeFor(w, s, nx, ny) : tagged && !s.inSafe && safeGround(w, nx, ny)) return false;
    s.x = nx; s.y = ny;
    return true;
  };
  const x0 = s.x, y0 = s.y;
  if (mx) tryMove(s.x + mx * speed, s.y);
  if (my) tryMove(s.x, s.y + my * speed);
  // Stopped dead on something round (a sandbag end, barrel, lamp post)? Ease round it the way action games
  // do: try the same step turned 30°, then 60°, either side. A flat wall head-on still stops you.
  if ((mx || my) && Math.hypot(s.x - x0, s.y - y0) < speed * 0.25) {
    const a = Math.atan2(my, mx), step = Math.hypot(mx, my) * speed;
    for (const turn of [0.52, -0.52, 1.05, -1.05]) if (tryMove(s.x + Math.cos(a + turn) * step, s.y + Math.sin(a + turn) * step)) break;
  }

  if (w.siege) roundAnvil(w, s);

  const wasIn = s.inSafe;
  s.inSafe = safeFor(w, s, s.x, s.y);
  if (wasIn && !s.inSafe) s.shieldUntil = w.time + SPAWN_SHIELD_S;
  if (wasIn !== s.inSafe) record(w.ledger, { t: w.time, kind: s.inSafe ? 'enterSafe' : 'leaveSafe', actor: s.id, x: s.x, y: s.y });
  if (s.inSafe) {
    s.combatUntil = 0;
    s.hp = Math.min(SOLDIER_HP, s.hp + HAVEN_REGEN_PER_S * dt);
    s.armour = Math.min(s.maxArmour, s.armour + HAVEN_REGEN_PER_S * dt);
  }
}

/** Climbing through an empty window frame is slow (sim/houses.ts CLIMB_SPEED). */
function climbing(w: World, x: number, y: number): number {
  return tileAt(w.map, Math.floor(x / TILE), Math.floor(y / TILE)) === Tile.Window ? CLIMB_SPEED : 1;
}

function useGun(w: World, s: Soldier): void {
  const inp = s.input;
  if (inp.swap !== null && inp.swap !== s.active) {
    s.active = inp.swap;
    s.reloadUntil = 0;
    record(w.ledger, { t: w.time, kind: 'swap', actor: s.id, weapon: s.guns[s.active].id, x: s.x, y: s.y });
    s.nextShotAt = Math.max(s.nextShotAt, w.time + SWAP_S * handStats(w, s).swapMul);
  }
  const gun = s.guns[s.active];
  const def = WEAPONS[gun.id];
  // The gun as it is: attachments change spread, reach, magazine, reload and noise (sim/items.ts).
  const st = handStats(w, s);
  if (s.reloadUntil && w.time >= s.reloadUntil) {
    loadFromBag(w, s, st.magazine);
    s.reloadUntil = 0;
    record(w.ledger, { t: w.time, kind: 'reload', actor: s.id, weapon: gun.id, x: s.x, y: s.y });
  }
  // Reloading needs rounds of the gun's calibre in the bag (bots carry endless rounds).
  const canReload = gun.ammo < st.magazine && reserveAmmo(s) > 0;
  if (inp.reload && !s.reloadUntil && canReload) s.reloadUntil = w.time + st.reloadS;

  const pressedNow = inp.fire && !s.firePressed;
  s.firePressed = inp.fire;
  if (!inp.fire || s.inSafe || s.reloadUntil || w.time < s.nextShotAt) return;
  if (!def.auto && !pressedNow) return;
  if (gun.ammo <= 0) { if (canReload) s.reloadUntil = w.time + st.reloadS; return; }

  gun.ammo--;
  s.nextShotAt = w.time + def.interval / more(skillsOf(s).rate);
  s.shieldUntil = 0;
  if (gun.ammo === 0 && reserveAmmo(s) > 0) s.reloadUntil = w.time + st.reloadS;
  gunShot(w.armory, gun.serial);
  const dmg = gunDamage(w.armory, gun.serial, gun.id) * more(skillsOf(s).dmg) * boostOf(w, s.id);
  // Gunfire draws the dead: the louder the gun, the wider the circle (a can cuts it).
  const loud = GUN_NOISE[gun.id] * st.noiseMul * skyNoise(w);
  makeNoise(w, s.x, s.y, loud);
  botsHear(w, s, loud);
  // A shotgun fires several pellets, each its own ray.
  for (let p = 0; p < (def.pellets ?? 1); p++) fireRay(w, s, gun, st.spread, st.range, st.silenced, dmg);
}

/** One bullet or pellet along the aim line: walls, low cover, then the nearest body it meets. */
function fireRay(w: World, s: Soldier, gun: GunState, spread: number, range: number, silenced: boolean, dmg: number): void {
  const a = s.aim + (w.rand() * 2 - 1) * spread + (s.bot ? botAimOffset(w, s) : 0);
  const dx = Math.cos(a), dy = Math.sin(a);
  const ox = s.x + dx * (SOLDIER_RADIUS + 4), oy = s.y + dy * (SOLDIER_RADIUS + 4);
  // Walls stop every shot; a crate stops it only where the shot passes below its top (fired low, or aimed
  // down at someone low behind it). Standing, you shoot over crates.
  const eye = STANCES[s.stance].eye;
  let dist = rayToWall(w.map, ox, oy, dx, dy, range, eye);

  // Bodies on the line, nearest first: a zombie or another soldier who can be hurt.
  const met: Met[] = [];
  const bodies: (Met & { head: number })[] = [];
  for (const z of w.zombies) {
    if (ownCrowd(w, s, z)) continue;
    const t = rayCircle(ox, oy, dx, dy, z.x, z.y, kindOf(z) === 'king' ? KING.radius : kindOf(z) === 'foreman' ? FOREMAN.radius : machineRadius(z) ?? ZOMBIE_RADIUS);
    if (t !== null && t < dist) bodies.push({ t, z, head: headOfDead(z) });
  }
  for (const o of w.soldiers.values()) {
    if (o === s || !o.alive || sameParty(w, s.id, o.id)) continue; // shots pass through your party
    // Right up against you, behind the muzzle: a wolf at your throat is not out of your line of fire.
    const t = rayCircle(ox, oy, dx, dy, o.x, o.y, SOLDIER_RADIUS) ?? (rayCircle(s.x, s.y, dx, dy, o.x, o.y, SOLDIER_RADIUS) !== null ? 0 : null);
    if (t !== null && t < dist) bodies.push({ t, o, head: headOf(o) });
  }
  // What the other side built is in the way like a wall, so it is met just before it.
  for (const b of w.battle?.buildings.list ?? []) {
    const t = b.side === sideIn(w, s.id) ? null : rayCircle(ox, oy, dx, dy, b.x, b.y, BUILDING.radius);
    if (t !== null && t < dist + 2) bodies.push({ t: Math.max(0, t - 3), b, head: BUILDING.height });
  }
  bodies.sort((p, q) => p.t - q.t);
  for (const b of bodies) {
    // Low behind a crate: the shot meets the crate first.
    const cover = rayToWall(w.map, ox, oy, dx, dy, b.t, eye, b.head);
    if (cover < b.t) { dist = cover; break; }
    met.push(b);
    // Through the dead and on, with that skill (sim/skill-tree.ts) or the Anvil's work (sim/anvil.ts).
    if (b.z && met.length <= skillsOf(s).pierce + ANVIL.pierce[forgedOf(gunRecord(w.armory, gun.serial))]) continue;
    dist = b.t;
    break;
  }
  const x2 = ox + dx * dist, y2 = oy + dy * dist;
  shatterAlong(w, ox, oy, dx, dy, dist, s.id);
  if (w.siege) secretShot(w, s, ox, oy, dx, dy, dist);
  w.events.push({ type: 'shot', by: s.id, weapon: gun.id, x1: ox, y1: oy, x2, y2 });
  record(w.ledger, { t: w.time, kind: 'shot', actor: s.id, weapon: gun.id, serial: gun.serial, x: s.x, y: s.y, dist });

  for (const b of met) strike(w, s, gun, dmg, b, ox + dx * b.t, oy + dy * b.t, silenced);
}

interface Met { t: number; z?: Zombie; o?: Soldier; b?: Building }

/** The bullet meets one body at (x2, y2), `dist` along its way. */
function strike(w: World, s: Soldier, gun: GunState, dmg: number, { t: dist, z: hitZ, o: hitS, b: hitB }: Met, x2: number, y2: number, silenced: boolean): void {
  const forged = w.siege ? forgedOf(gunRecord(w.armory, gun.serial)) : 0;
  if (hitB) hitBuilding(w, hitB, dmg * BUILDING.bullets, s.id);
  else if (hitZ) {
    if (!w.zombies.includes(hitZ)) return; // the one before it burst and took it along
    dmg = machineHurt(w, hitZ, kingToll(hitZ, s, Math.round(dmg * ANVIL.dmg[forged]) * (isMachine(hitZ) ? 1 : more(skillsOf(s).dead))), s);
    ashForHit(w, s, dmg, hitZ.hp);
    hitZ.hp -= dmg;
    gunHit(w.armory, gun.serial, dmg);
    hitZ.targetId = s.id;
    w.events.push({ type: 'hit', x: x2, y: y2, zombie: true, ...dealt(s.id, dmg) });
    const zid = `z:${hitZ.id}`;
    const zombieType = kindOf(hitZ);
    record(w.ledger, { t: w.time, kind: 'hit', actor: s.id, target: zid, weapon: gun.id, serial: gun.serial, x: x2, y: y2, dmg, hpAfter: Math.max(0, hitZ.hp), dist, zombieType });
    if (hitZ.hp <= 0) zombieDies(w, hitZ, s, dist, gun);
    else kingHurt(w, hitZ, s);
  } else if (hitS) {
    if (canBeHurt(w, hitS)) {
      dmg = Math.round(dmg * ANVIL.turned[forged]);
      s.combatUntil = hitS.combatUntil = w.time + COMBAT_TAG_S;
      w.events.push({ type: 'hit', x: x2, y: y2, zombie: false, victim: hitS.id, fromX: s.x, fromY: s.y, silenced, ...dealt(s.id, dmg, hitS) });
      record(w.ledger, { t: w.time, kind: 'hit', actor: s.id, target: hitS.id, weapon: gun.id, serial: gun.serial, x: x2, y: y2, dmg, hpAfter: Math.max(0, hitS.hp - dmg), dist });
      gunHit(w.armory, gun.serial, dmg);
      botHurt(w, hitS, s, silenced);
      damageSoldier(w, hitS, dmg, s, gun.id, dist);
    }
  }
}

/** A zombie is dead: the killer's count, the drop, and a Bloater's burst. A gun gets its record, anything else (`tool`) does not. */
function zombieDies(w: World, z: Zombie, by: Soldier | null, dist: number, gun?: GunState, tool?: string): void {
  if (!w.zombies.includes(z)) return;
  if (isMachine(z)) { machineFalls(w, z, by, dist, gun, tool); if (by && !by.risen) ranked(w, by, POINTS[kindOf(z)]); return; }
  w.zombies.splice(w.zombies.indexOf(z), 1);
  hordeFalls(w, z.id, z.x, z.y, by);
  const zombieType = kindOf(z) as Exclude<ZombieKind, MachineKind>;
  if (by) ashForKill(w, by, zombieType);
  if (by) {
    by.zombieKills++;
    partyKill(w, by.id, true);
  }
  w.events.push({ type: 'zombieKill', killer: by?.id ?? '', x: z.x, y: z.y });
  const kp = gun ? gunZombieKill(w.armory, w.ledger, w.time, gun.serial, zombieType === 'king' || zombieType === 'foreman' ? 'legendaryZombie' : zombieType, dist, z) : undefined;
  if (gun && by) skinKill(w, by, gun.serial);
  record(w.ledger, { t: w.time, kind: 'zombieKill', actor: by?.id ?? 'world', target: `z:${z.id}`, ...(gun ? { weapon: gun.id, serial: gun.serial, kp } : { name: tool }), x: z.x, y: z.y, dist, zombieType });
  zombieDrop(w, zombieType, z.x, z.y, by ? more(skillsOf(by).loot) : 1);
  if (by && !by.risen) {
    if (by.alive) by.hp = Math.min(SOLDIER_HP, by.hp + skillsOf(by).leech);
    ranked(w, by, POINTS[zombieType]);
    if (gun && skillsOf(by).burst) burstDead(w, z, by);
  }
  if (w.siege) secretFall(w, z, by);
  if (zombieType === 'king') kingFalls(w, z, by, gun);
  if (zombieType === 'foreman') foremanFalls(w, z, by, gun);
  if (zombieType === 'bloater') bloaterBlast(w, z, (v, d) => damageSoldier(w, v, d * less(skillsOf(v).proof), null, null, 0, z), v => canBeHurt(w, v));
}

/** Points for a kill; a new level fills the gun in your hands (sim/skills.ts). */
function ranked(w: World, s: Soldier, points: number): void {
  feed(w, s, points);
  if (!grow(w, s, points)) return;
  refreshGear(s); // a build may have taken armour
  s.guns[s.active].ammo = Math.max(s.guns[s.active].ammo, handStats(w, s).magazine);
  s.reloadUntil = 0;
}

/** That skill (sim/skill-tree.ts): one of the dead you shot bursts over the others round it. Living people only get wet. */
function burstDead(w: World, z: Zombie, by: Soldier): void {
  w.events.push({ type: 'pop', x: z.x, y: z.y });
  for (const o of [...w.zombies]) {
    if (Math.hypot(o.x - z.x, o.y - z.y) < BURST.reach * TILE) armsHooks.hurtZombie(w, o, BURST.damage, by, 'burst', 0);
  }
}

/** What sim/arms.ts needs of the world: the same damage paths a bullet takes, with the item's name instead of a gun. */
const armsHooks: ArmsHooks = {
  safeGround, canBeHurt,
  hurtZombie: (w, z, dmg, by, item, dist) => {
    if (by && ownCrowd(w, by, z)) return;
    dmg = machineHurt(w, z, kingToll(z, by, dmg), by, item);
    z.hp -= dmg;
    record(w.ledger, { t: w.time, kind: 'hit', actor: by?.id ?? 'world', target: `z:${z.id}`, name: item, x: z.x, y: z.y, dmg, hpAfter: Math.max(0, z.hp), dist, zombieType: kindOf(z) });
    if (z.hp <= 0) zombieDies(w, z, by, dist, undefined, item);
    else if (by) kingHurt(w, z, by);
  },
  hurtSoldier: (w, s, dmg, by, item, dist) => {
    record(w.ledger, { t: w.time, kind: 'hit', actor: by?.id ?? 'world', target: s.id, name: item, x: s.x, y: s.y, dmg, hpAfter: Math.max(0, s.hp - dmg), dist });
    damageSoldier(w, s, dmg, by, null, dist, undefined, undefined, item);
  },
  botHurt: (w, s, by) => botHurt(w, s, by, false),
};

const beastHooks: BeastHooks = { ...armsHooks, botAim: botAimOffset };

function canBeHurt(w: World, s: Soldier): boolean {
  return s.alive && !s.inSafe && !s.pit && w.time >= s.shieldUntil && (w.siege ?? w.battle)?.phase !== 'over';
}

/**
 * `by` is the soldier who did it (a risen soldier's bite included), or null for a zombie, which is
 * passed as `zombie`. Dying to the dead, a zombie or a risen soldier, makes you rise (sim/zombies.ts);
 * `tool` is the item when it was no gun (sim/arms.ts): the kill is theirs, the gun in their hands learns nothing.
 * a risen soldier shot down counts as a zombie kill for the shooter and goes back to the normal timer.
 */
function damageSoldier(w: World, s: Soldier, dmg: number, by: Soldier | null, weapon: WeaponId | null, dist = 0, zombie?: Zombie, turned?: Infection, tool?: string): void {
  if (by && sameParty(w, by.id, s.id)) return; // no friendly fire inside a party (sim/party.ts)
  // Dead flesh: a risen soldier takes half damage, so the minute is a fight and not a one-second
  // execution by the nearest rifle (owner playtest, 2026-12-19).
  if (s.risen) dmg *= RISEN.hurt;
  else if (!turned) dmg *= less(skillsOf(s).hide) * (tool && itemDef(tool)?.throwable ? less(skillsOf(s).proof) : 1);
  if (!turned && beastTakes(w, s, dmg, beastHooks)) return; // the creature is hurt, not the soldier inside (sim/forms.ts)
  // Worn armour (helmet, plate carrier: sim/items.ts) soaks hits before health; it refills in safe zones.
  const soak = turned || tool === 'radiation' ? 0 : Math.min(s.armour, dmg);
  s.armour -= soak;
  dmg -= soak;
  s.hp -= dmg;
  s.hurtAt = w.time;
  if (s.hp > 0) return;
  s.hp = 0;
  s.alive = false;
  if (s.beast?.on) s.beast = { ...s.beast, charge: 0, on: undefined };
  s.respawnAt = w.time + (w.siege ? SIEGE.againS : w.battle ? BATTLE.againS : RESPAWN_S);
  s.killedBy = by ? by.name : null;
  s.firePressed = false;
  const wasRisen = !!s.risen;
  s.risen = null;
  s.infection = null;
  const machine = zombie && isMachine(zombie) ? kindOf(zombie) : undefined;
  const undead: UndeadKind | undefined = machine ? undefined : zombie ? kindOf(zombie) : by?.risen && !tool ? 'risen' : turned?.byKind;
  const lost = s.guns[s.active];
  if (by && wasRisen) {
    by.zombieKills++;
    ranked(w, by, POINTS.risen);
    partyKill(w, by.id, true);
    w.events.push({ type: 'zombieKill', killer: by.id, x: s.x, y: s.y });
    const used = by.guns[by.active].serial;
    const kp = by.risen || tool ? 0 : gunZombieKill(w.armory, w.ledger, w.time, used, 'walker', dist, s);
    if (!by.risen && !tool) skinKill(w, by, used);
    record(w.ledger, { t: w.time, kind: 'zombieKill', actor: by.id, target: s.id, ...(tool ? { name: tool } : { weapon: weapon ?? undefined, serial: used, kp }), x: s.x, y: s.y, dist, zombieType: 'risen' });
  } else if (by?.risen && !tool) {
    // A soldier playing a zombie bit this one to death: no gun changes hands.
    by.risen.kills++;
    w.events.push({ type: 'kill', killer: by.id, killerName: by.name, victim: s.id, victimName: s.name, weapon: weapon ?? 'ridgeback', asZombie: true });
    record(w.ledger, { t: w.time, kind: 'kill', actor: by.id, target: s.id, x: s.x, y: s.y, dist, asZombie: true, zombieType: 'risen' });
    dropGun(w.armory, w.ledger, w.time, lost.serial, s);
  } else if (by) {
    const wanted = !w.raid && bountyDeath(w, s, by); // heads are for the war
    by.kills++;
    if (by.alive) by.hp = Math.min(SOLDIER_HP, by.hp + skillsOf(by).leechman);
    ranked(w, by, POINTS.soldier);
    partyKill(w, by.id, false);
    w.events.push({ type: 'kill', killer: by.id, killerName: by.name, victim: s.id, victimName: s.name, weapon: weapon ?? 'ridgeback', ...(tool ? { tool } : {}) });
    const used = by.guns[by.active].serial;
    const kp = tool ? 0 : gunPlayerKill(w.armory, w.ledger, w.time, used, s, gunRecord(w.armory, lost.serial)?.tier ?? 0, dist, wanted);
    if (kp > 0) skinKill(w, by, used); // the same victim again within 10 minutes pays nothing, as with Kill Points
    record(w.ledger, { t: w.time, kind: 'kill', actor: by.id, target: s.id, ...(tool ? { name: tool } : { weapon: weapon ?? undefined, serial: used, kp }), x: s.x, y: s.y, dist });
    // A player's hands are their own: the victim's gun, record and attachments and all, lies in the bag they drop, to be
    // taken on purpose. A bot keeps the better of the two (sim/guns.ts), so a gun with a past finds new owners.
    if (by.bot && by.alive && !by.risen) {
      const slot = WEAPONS[lost.id].slot;
      const kept = settleKillLoot(w.armory, w.ledger, w.time, by.guns[slot].serial, lost.serial, by);
      if (kept === lost.serial) by.guns[slot] = { id: lost.id, ammo: lost.ammo, serial: lost.serial };
      wearSkins(w, by);
      handsToBag(w, by); // the gun the killer let go lands at their feet
    } else dropGun(w.armory, w.ledger, w.time, lost.serial, s);
  } else {
    dropGun(w.armory, w.ledger, w.time, lost.serial, s);
  }
  // Bank it or lose it: the bag and worn gear fall in a drop bag here, with a gun that left their hands.
  raidFalls(w, s);
  deathDrop(w, s, !by && !!tool);
  const killer = by ? by.id : turned ? turned.by : tool ? s.id : `z:${zombie?.id ?? 0}`; // no one else and a tool: their own grenade
  record(w.ledger, { t: w.time, kind: 'death', actor: s.id, target: killer, weapon: weapon ?? undefined, ...(tool || machine ? { name: tool ?? machine } : {}), x: s.x, y: s.y, ...(undead ? { zombieType: undead } : {}) });
  w.events.push({ type: 'death', victim: s.id, by: by && (tool || !by.risen) ? by.id : tool ? s.id : machine ? 'machine' : 'zombie' });
  // Killed by the dead: you rise and play a zombie for a minute (not when you were already one).
  // In Zombies vs Humans every death does it, and for good.
  if ((undead || w.siege) && !wasRisen && !w.battle && !w.raid) rise(w, s, killer, undead ?? 'risen');
  if (w.siege && !wasRisen) siegeTurn(w, s);
  if (w.siege && wasRisen && by) ashForKill(w, by, 'risen');
  raidLost(w, s, raidHooks, tool === 'radiation' && w.time >= (s.raid?.until ?? Infinity));
}

/** The infection ran out: you die where you stand and rise as the dead (shields and safe zones don't help). */
function turn(w: World, s: Soldier): void {
  const inf = s.infection!;
  record(w.ledger, { t: w.time, kind: 'turned', actor: s.id, target: inf.by, zombieType: inf.byKind, x: s.x, y: s.y });
  damageSoldier(w, s, s.hp, null, null, 0, undefined, inf);
}

/** Distance along a unit ray to a circle, or null when it misses. */
export function rayCircle(ox: number, oy: number, dx: number, dy: number, cx: number, cy: number, r: number): number | null {
  const fx = cx - ox, fy = cy - oy;
  const t = fx * dx + fy * dy;
  if (t < 0) return null;
  const d2 = fx * fx + fy * fy - t * t;
  if (d2 > r * r) return null;
  return t - Math.sqrt(r * r - d2);
}

/** A clear line from (x1, y1) at height h1 to (x2, y2) at height h2 (soldier heights; crates are low cover). */
export function lineOfSight(w: World, x1: number, y1: number, x2: number, y2: number, h1?: number, h2?: number): boolean {
  const d = Math.hypot(x2 - x1, y2 - y1);
  if (d < 1) return true;
  return rayToWall(w.map, x1, y1, (x2 - x1) / d, (y2 - y1) / d, d, h1, h2) >= d;
}

/** A crawler goes under a line over low cover. */
const headOfDead = (z: Zombie): number => (kindOf(z) === 'crawler' ? STANCES.crouch.head : ZOMBIE_HEAD);

/** How high a soldier's head is right now (the dead stand tall). */
export function headOf(s: Soldier): number {
  return s.risen || beastOn(s) ? ZOMBIE_HEAD : STANCES[s.stance].head;
}

// ── Vision ─────────────────────────────────────────────────────────────────

export type Goggles = 'night' | 'thermal' | null;

/** The goggles over their eyes right now: down at night outside the safe zones, up otherwise. */
export function gogglesOn(w: World, s: Soldier): Goggles {
  if (s.risen || beastOn(s) || s.inSafe || clockAt(w.time).daylight > 0.5) return null;
  const worn = equipped(s.inv, 'eyes');
  const gear = worn && itemDef(worn.id)?.gear;
  return gear?.thermal ? 'thermal' : gear?.nightVision ? 'night' : null;
}

/** Is this soldier's gun torch lit? On its own at night, off by day and in the safe zones. */
export function torchLit(w: World, s: Soldier): boolean {
  return s.alive && !s.risen && !beastOn(s) && !s.inSafe && clockAt(w.time).daylight <= 0.5 && handStats(w, s).light;
}

/** How far soldier `s` sees in their cone: stance, the scope on the gun in hand, the hour and the night kit. */
export function sightRange(w: World, s: Soldier): number {
  if (blinded(w, s)) return 0;
  if (s.risen || beastOn(s)) return VISION_RANGE; // the dead need no light, nor do beasts
  const gun = handStats(w, s);
  const base = VISION_RANGE * STANCES[s.stance].vision * gun.viewMul;
  const goggles = gogglesOn(w, s);
  if (goggles === 'thermal') return base * NIGHT_KIT.thermal; // through fog as well
  const fog = skySight(w);
  if (goggles === 'night' || gun.light) return Math.min(fog, base);
  return Math.min(fog, base * (NIGHT_KIT.bareEyes + (1 - NIGHT_KIT.bareEyes) * clockAt(w.time).daylight));
}

/** Can soldier `s` see the point (x, y)? `lit`: it carries a light, so the dark does not hide it. Inside the awareness circle, or inside the cone with a clear line. */
export function canSee(w: World, s: Soldier, x: number, y: number, targetHead = ZOMBIE_HEAD, lit = false): boolean {
  const dx = x - s.x, dy = y - s.y;
  const d = Math.hypot(dx, dy);
  // The pit is lit from end to end, and nobody looks over its wall.
  if (inPit(x, y) || inPit(s.x, s.y)) return inPit(x, y) && seesPit(w, s);
  if (d <= AWARENESS) return true;
  // Inside a safe zone there is no cone: you see the whole zone (owner, 2026-12-18).
  if (s.inSafe && safeGround(w, x, y) && (w.battle ? safeBase(w.map, x, y) === safeBase(w.map, s.x, s.y) : sameSafeZone(s.x, s.y, x, y))) return true;
  if (blinded(w, s)) return false;
  const st = s.risen ? STANCES.stand : STANCES[s.stance];
  // Lightning shows everyone in the open, in front of you or behind.
  if (d <= VISION_RANGE && litByBolt(w)) return lineOfSight(w, s.x, s.y, x, y, st.eye, targetHead) && !smoked(w, s.x, s.y, x, y);
  const off = Math.atan2(Math.sin(Math.atan2(dy, dx) - s.aim), Math.cos(Math.atan2(dy, dx) - s.aim));
  if (Math.abs(off) > VISION_FOV / 2) return false;
  const range = sightRange(w, s);
  if (d > (lit ? Math.max(range, Math.min(skySight(w), VISION_RANGE * st.vision)) : range)) return false;
  return lineOfSight(w, s.x, s.y, x, y, st.eye, targetHead) && (!smoked(w, s.x, s.y, x, y) || gogglesOn(w, s) === 'thermal');
}

/** Can soldier `s` see soldier `o` (their stance decides whether a crate hides them)? */
export function canSeeSoldier(w: World, s: Soldier, o: Soldier): boolean {
  return canSee(w, s, o.x, o.y, headOf(o), torchLit(w, o));
}

/** Both points inside the same safe zone (Haven, or the open Outpost). */
function sameSafeZone(x1: number, y1: number, x2: number, y2: number): boolean {
  if (inHaven(x1, y1)) return inHaven(x2, y2);
  return !inHaven(x2, y2);
}

/**
 * The lit area as a fan of ray ends (world px): `rays` rays across the cone, each stopped by the first
 * wall, or by the far side of the smoke that hides what is behind it. The client paints everything outside it black.
 */
export function visionFan(w: World, s: Soldier, rays = 96): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  const range = sightRange(w, s), clear = !w.arms.live.length || gogglesOn(w, s) === 'thermal';
  for (let i = 0; i <= rays; i++) {
    const a = s.aim - VISION_FOV / 2 + (VISION_FOV * i) / rays;
    const dx = Math.cos(a), dy = Math.sin(a);
    const wall = rayToWall(w.map, s.x, s.y, dx, dy, range, s.risen ? STANCES.stand.eye : STANCES[s.stance].eye);
    const d = clear ? wall : smokeReach(w, s.x, s.y, dx, dy, wall, true);
    out.push({ x: s.x + dx * d, y: s.y + dy * d });
  }
  return out;
}

/** Where the line down a soldier's barrel ends: the first body or wall on it, or the gun's reach (the laser's dot). */
export function aimEnd(w: World, s: Soldier): { x: number; y: number } {
  const dx = Math.cos(s.aim), dy = Math.sin(s.aim);
  let d = rayToWall(w.map, s.x, s.y, dx, dy, Math.min(handStats(w, s).range, sightRange(w, s)), STANCES[s.stance].eye);
  if (w.arms.live.length) d = smokeReach(w, s.x, s.y, dx, dy, d); // the dot dies in smoke, and tells nobody who stands behind it
  const bodies = [...w.zombies.map(z => ({ x: z.x, y: z.y, r: ZOMBIE_RADIUS })), ...everybody(w).filter(o => o !== s && o.alive).map(o => ({ x: o.x, y: o.y, r: SOLDIER_RADIUS }))];
  for (const b of bodies) {
    const t = rayCircle(s.x, s.y, dx, dy, b.x, b.y, b.r);
    if (t !== null && t < d) d = t;
  }
  return { x: s.x + dx * d, y: s.y + dy * d };
}

// ── Walkers ────────────────────────────────────────────────────────────────

function spawnZombie(w: World, anywhere: boolean): void {
  for (let tries = 0; tries < 30; tries++) {
    const x = TILE * 2 + w.rand() * (MAP_PX - TILE * 4);
    const y = TILE * 2 + w.rand() * (MAP_PX - TILE * 4);
    const heat = heatAt(x, y);
    // More zombies where it is hotter: accept a spot with chance heat / 5.
    if (heat < 2 || w.rand() * 5 > heat || inSafeZone(x, y, w.time) || inPit(x, y)) continue;
    if (!circleFree(w.map, x, y, ZOMBIE_RADIUS)) continue;
    if (!anywhere) {
      let near = false;
      for (const s of w.soldiers.values()) if (!s.bot && Math.hypot(s.x - x, s.y - y) < ZOMBIE_SPAWN_MIN_DIST) near = true;
      if (near) continue;
    }
    const { kind, hp } = newZombieStats(x, y, w.rand(), HEAT_HP_STEP);
    w.zombies.push({ id: w.nextZombieId++, x, y, hp, maxHp: hp, heat, targetId: null, biteAt: 0, wander: w.rand() * Math.PI * 2, noiseX: 0, noiseY: 0, noiseUntil: 0, kind });
    return;
  }
}

const hordeHooks: HordeHooks = { inSafeZone, sees: (w, s, x, y) => canSee(w, s, x, y) };

const kingHooks: KingHooks = {
  inSafeZone, canBeHurt,
  hurt: (w, s, dmg, z) => damageSoldier(w, s, dmg, null, null, 0, z),
  reaches: (w, z, s) => lineOfSight(w, z.x, z.y, s.x, s.y, ZOMBIE_HEAD, headOf(s)),
};

const ownerOf = (w: World, z: Zombie): Soldier | null => w.soldiers.get(w.battle?.buildings.list.find(b => b.id === z.nest)?.owner ?? '') ?? null;

const machineHooks: MachineHooks = {
  // In a zone battle: the bases of the others. Its own is where it was made.
  inSafeZone: (w, x, y) => (w.battle ? (safeBase(w.map, x, y)?.side ?? 'robots') !== 'robots' : inSafeZone(x, y, w.time)),
  way: stepsTo, owner: ownerOf, noise: makeNoise,
  foes: (w, z, x, y, r) => {
    if (!w.battle) return foesNear(w, z, x, y, r, headOf);
    const out = foesNear(w, z, x, y, r, headOf, s => sideIn(w, s.id));
    for (const b of w.battle.buildings.list) if (b.side !== z.side && Math.hypot(b.x - x, b.y - y) < r) out.push({ id: `b:${b.id}`, body: b, r: BUILDING.radius, head: 1, dead: false, built: true });
    return out;
  },
  sees: (w, x1, y1, h1, x2, y2, h2) => lineOfSight(w, x1, y1, x2, y2, h1, h2) && !smoked(w, x1, y1, x2, y2),
  hurt: (w, z, foe, dmg, how, dist) => {
    if (w.battle) dmg = Math.round(dmg * BATTLE.machineDmg);
    if (foe.built) { hitBuilding(w, foe.body as Building, dmg, ownerOf(w, z)?.id ?? `z:${z.id}`); return; }
    if (foe.dead) { armsHooks.hurtZombie(w, foe.body as Zombie, dmg, ownerOf(w, z), `${kindOf(z)}:${how}`, dist); return; }
    const s = foe.body as Soldier;
    if (!canBeHurt(w, s)) return;
    w.events.push({ type: 'hit', x: s.x, y: s.y, zombie: !!s.risen, victim: s.id, fromX: z.x, fromY: z.y, ...dealt(undefined, dmg, s) });
    record(w.ledger, { t: w.time, kind: 'machineHit', actor: s.id, target: `z:${z.id}`, name: how, x: s.x, y: s.y, dmg, hpAfter: Math.max(0, s.hp - dmg), dist, zombieType: kindOf(z) });
    botHurt(w, s, { id: `z:${z.id}`, x: z.x, y: z.y }, false);
    damageSoldier(w, s, dmg, null, null, dist, z);
    if (w.battle && !s.alive) broodKill(w, z, s);
  },
  door: (w, z, a, dmg) => {
    const o = blockingOpening(w, z, a);
    if (o && !toggleDoor(w, o, `z:${z.id}`)) batter(w, `z:${z.id}`, o, dmg);
    return !!o;
  },
  dead: (w, z) => ({ ...ZOMBIE_TYPES[kindOf(z)], speed: hordeSpeed(w, z.id, zombieSpeed(z, w.time)) }),
};

function moveZombie(w: World, z: Zombie, dt: number): void {
  if (machineTurn(w, z, dt, machineHooks)) return;
  // Closest soldier it can see, outside Haven (the dead never cross the Haven line).
  const type = ZOMBIE_TYPES[kindOf(z)];
  // An Outpost opened round it: straight out again, biting nobody.
  const out = w.battle ? null : wayOut(z.x, z.y, w.time);
  if (out !== null) {
    const step = zombieSpeed(z, w.time) * dt;
    z.targetId = null;
    for (const off of [0, 0.6, -0.6, 1.2, -1.2, 1.8, -1.8]) {
      const nx = z.x + Math.cos(out + off) * step, ny = z.y + Math.sin(out + off) * step;
      if (circleFree(w.map, nx, ny, ZOMBIE_RADIUS)) { z.x = nx; z.y = ny; return; }
    }
    return;
  }
  if (kingStep(w, z, dt, kingHooks) || foremanStep(w, z, kingHooks)) return;
  if (w.time < (z.dazedUntil ?? 0)) return;
  let target: Soldier | null = null;
  // Fog blinds the dead too, and in the rain they miss whoever keeps low.
  const rain = rainOf(weatherNow(w)), sneak = 1 - (1 - WEATHER.rainSneak) * rain;
  let best = Math.min(type.sight, skySight(w));
  for (const s of w.soldiers.values()) {
    if (!s.alive || s.inSafe || s.risen || !foremanMinds(z, s)) continue;
    if (isForm(s, 'ghoul') && z.targetId !== s.id && kindOf(z) !== 'king') continue; // one of their own, until it bites them
    const d = Math.hypot(s.x - z.x, s.y - z.y) / (torchLit(w, s) ? NIGHT_KIT.torchSeenByDead : s.stance !== 'stand' ? sneak : 1);
    if (d < best && (s.id === z.targetId || lineOfSight(w, z.x, z.y, s.x, s.y, ZOMBIE_HEAD, headOf(s))) && !smoked(w, z.x, z.y, s.x, s.y)) { best = d; target = s; }
  }
  z.targetId = target ? target.id : null;

  let gx: number, gy: number;
  if (target) { gx = target.x; gy = target.y; }
  else if (w.time < z.noiseUntil) { gx = z.noiseX; gy = z.noiseY; }
  else {
    if (w.rand() < dt * 0.4) z.wander += (w.rand() - 0.5) * 2;
    gx = z.x + Math.cos(z.wander) * 50; gy = z.y + Math.sin(z.wander) * 50;
  }
  const quiet = !!(w.siege || w.battle) && howl(w, z, target);
  if (w.battle) {
    const b = buildingInReach(w, 'hive', z.x, z.y, ZOMBIE_RADIUS + 8);
    // Claws on whatever the other side built, unless there is somebody to eat.
    if (b && !(target && Math.hypot(target.x - z.x, target.y - z.y) < 2 * TILE)) {
      if (w.time >= z.biteAt) { z.biteAt = w.time + type.biteEvery; hitBuilding(w, b, type.bite * (kindOf(z) === 'brute' ? 2 : 1), w.battle.buildings.list.find(q => q.id === z.nest)?.owner ?? `z:${z.id}`); }
      return;
    }
    const to = quiet ? null : target && clearWalk(w.map, z.x, z.y, target.x, target.y) ? target : target ?? broodWay(w, z);
    if (!to) return;
    gx = to.x; gy = to.y;
  }
  const way = w.siege && !quiet ? siegeWay(w, z, target) : null;
  if (w.siege) { if (!way) return; gx = way.x; gy = way.y; }
  const speed = siegeSpeed(w, z, hordeSpeed(w, z.id, zombieSpeed(z, w.time))) * (target || w.siege || w.battle || kingRoused(w, z) ? 1 : 0.45) * dt * climbing(w, z.x, z.y);
  const d = target ? Math.hypot(target.x - z.x, target.y - z.y) : Math.hypot(gx - z.x, gy - z.y);
  // A goal inside a house: walk to its nearest way in first (sim/openings.ts).
  const hunting = !!target || !!w.siege || !!w.battle || w.time < z.noiseUntil;
  if (hunting && !w.siege && !w.battle && !(target && d < SOLDIER_RADIUS + ZOMBIE_RADIUS + 4)) ({ x: gx, y: gy } = zombieWaypoint(w, z, gx, gy));
  if (target && d < SOLDIER_RADIUS + ZOMBIE_RADIUS + 4) {
    if (w.time >= z.biteAt) {
      z.biteAt = w.time + type.biteEvery;
      if (canBeHurt(w, target)) {
        w.events.push({ type: 'bite', target: target.id });
        record(w.ledger, { t: w.time, kind: 'bite', actor: target.id, target: `z:${z.id}`, x: target.x, y: target.y, dmg: type.bite, hpAfter: Math.max(0, target.hp - type.bite), zombieType: kindOf(z) });
        damageSoldier(w, target, type.bite, null, null, 0, z);
        if (w.siege || w.battle) maul(w, z, target);
        if (w.battle && !target.alive) broodKill(w, z, target);
        if (target.hp < INFECTION.below) infect(w, target, `z:${z.id}`, kindOf(z));
      }
    }
    return;
  }
  if (Math.hypot(gx - z.x, gy - z.y) < 2) return;
  const base = Math.atan2(gy - z.y, gx - z.x);
  // Something shut in the way of a hunting zombie: batter it.
  if (hunting) {
    const o = blockingOpening(w, z, base);
    if (o) {
      if (w.time >= z.biteAt) { z.biteAt = w.time + type.biteEvery; batter(w, `z:${z.id}`, o, type.bite * (kindOf(z) === 'brute' ? DEAD.batter : 1)); }
      return;
    }
  }
  // Slide round walls: try straight, then ever wider turns either side.
  for (const off of [0, 0.6, -0.6, 1.2, -1.2, 1.8, -1.8]) {
    const a = base + off;
    const nx = z.x + Math.cos(a) * speed, ny = z.y + Math.sin(a) * speed;
    if (circleFree(w.map, nx, ny, ZOMBIE_RADIUS) && !(safeGround(w, nx, ny) && !(w.battle && safeBase(w.map, nx, ny)?.side === 'hive'))) {
      z.x = nx; z.y = ny;
      if (!target && off !== 0) z.wander = a;
      return;
    }
  }
  z.wander += Math.PI / 2;
}

/** Empty and return the events since the last call. */
export function drainEvents(w: World): WarEvent[] {
  const e = w.events;
  w.events = [];
  return e;
}
