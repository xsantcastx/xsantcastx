/**
 * game.ts — the Warfare client: input → sim → canvas, sixty times a second.
 *
 * Runs outside Angular. The world is a Three.js scene (scene3d.ts) on one canvas; the sight mask, name
 * tags and thumb sticks are 2D on a second canvas laid over it; the HUD orbs and notice are DOM (hud-dom.ts).
 * Layout follows the studio's phone rule: the HUD lives in the corners and the top strip, never
 * over the middle half of the world; on phones the two thumb sticks sit in the bottom corners.
 */
import {
  activeOutpost, AWARENESS, HAVEN_HALL, HAVEN_KEEPERS, HAVEN_LEADERS, HAVEN_RADIUS, HAVEN_SCREEN, HAVEN_STASH, inPit, type KeeperId, MAP_PX, PIT, OUTPOST_RADIUS, OUTPOST_WARN_S, OUTPOSTS, SOLDIER_HP, TILE, WEAPONS, type WeaponDef, type WeaponId,
} from '../sim/rules';
import { SOLDIER_RADIUS, type Stance, STANCES, VISION_RANGE } from '../sim/rules';
import { statsOf, type SoldierStats } from '../sim/ledger';
import { crown, flame, paintMap, trefoil, WarHud, type ChipTone } from './hud-dom';
import { activeGunSummary, addSoldier, aimEnd, canSee, gogglesOn, torchLit, headOf, lineOfSight, lootAtHand, createWorld, drainEvents, idleInput, setInput, step, visionFan, type Soldier, type SoldierInput, type WarEvent, type World, type Zombie } from '../sim/world';
import { ARENA, type ArenaOp, bodyOf, everybody, seatOf } from '../sim/arena';
import { arenaView, type ArenaView, type Returned } from './arena-view';
import { cleanName } from '../sim/protocol';
import { recapView } from '../sim/recap';
import { camFor, newViewer, SCREEN, type TapeEvent, type Viewer } from '../sim/warscreen';
import { type Shown, WarTape, type WatchView } from './watch';
import { FrontNet, frontServerUrl, goSolo, playingSolo } from './net';
import { PlacesNews } from './places-news';
import { MACHINE_BAR, MACHINE_BAR_COLOR } from './machines3d';
import { WarScene } from './scene3d';
import { battleNotice, battleScreen, type BattleScreen, battleWay } from './battle-view';
import { ORDERS } from '../battle.component';
import { givePet, type PetId } from '../sim/pets';
import { goodsName, marketView, type MarketView, petsView, type PetView } from './market-view';
import { litByBolt, type Sky, skySight, WEATHER, weatherAt, weatherNow } from '../sim/weather';
import { boltLight } from './weather3d';
import { foremanBody, foremanTick, irradiated, masked, MELTDOWN } from '../sim/meltdown';
import { BANNER_RANK, rankOf, SEASON_RANKS } from '../sim/season';
import { KING, kingBody, kingTick, newKing } from '../sim/king';
import { clockAt, DAY_CYCLE_S, infect, rise, RISEN, risenPrey, type ZombieKind } from '../sim/zombies';
import { bootMachine, isMachine, MACHINE, type MachineEvent, machineFalls, type MachineKind, type MachineNews, MACHINES } from '../sim/machines';
import { BARRICADE_S, MAX_PLANKS } from '../sim/houses';
import { canBoard, nearestOpening } from '../sim/openings';
import { wearLevel } from './grime';
import { ELITE_TIER, GUN_NAME_MAX, GUN_TIERS, gunRecord, type HandOver, type KillType } from '../sim/guns';
import { addTodayKill, readToday, type TodayKills } from './today';
import { ChatPanel } from './chat-ui';
import { type BagCell, BagPanel, type BagPile, type BagView, cellsOf, RARITY_COLOR } from './bag-ui';
import { type GunView, gunView, numbersWith } from './gun-view';
import type { GunShot } from './gun-portrait';
import { finishSwatch } from './fx/gun-finish';
import type { Closeup } from './zombie-portrait';
import type { ZombieLook } from '../sim/zombie-look';
import { applyBagOp, type BagOp, bestMedicine, type Blip, handStats, heartbeat, medicine, reserveAmmo } from '../sim/bag';
import { BAG_COLS, bagRows, type ItemInst } from '../sim/inventory';
import { GUN_CLASS, HEARTBEAT_PULSE_S, HEARTBEAT_RANGE, itemDef, ITEMS, type Mount } from '../sim/items';
import { hasRoomFor, LOOT_REACH, materialise, nearestCrate, nearestPile, rarityRank, sizer, spill, takeFromPile } from '../sim/loot';
import { circleFree, holdsLoot } from '../sim/map';
import { addToBag } from '../sim/inventory';
import { blade, BUTT, inHand } from '../sim/arms';
import { beastOn, type BeastOn, canTurn, type FormId, FORMS, formOf, lasts, turnBack, turnInto } from '../sim/forms';
import { BeastHud } from './beast-hud';
import { skinDef, skinKill, type SkinView, skinView } from '../sim/skins';
import type { StashView } from './stash-ui';
import { kitView } from '../sim/kits';
import { nextPagePrice, STASH, stashOf } from '../sim/stash';
import { canTrade, KEEPER_REACH, type Offer, sellPrice, STOCK } from '../sim/shop';
import { CHALLENGE_PAY, challengesOn, dailyOf, dayOf, nextDayIn } from '../sim/challenges';
import { atCrate, nextSupplyIn, SUPPLY } from '../sim/supply';
import { loadSoldier, saveSoldier } from '../sim/save';
import { creditProfile, TripPurse } from './trip-pay';
import { takeHome, markInside } from './travel';
import { deedsOf } from '../sim/trip-deeds';
import { firstOnline, keepUnreadable, profileMine, readHall, readProfile, takeProfile, writeHall, writeProfile } from './profile';
import { leaveFront, sameFront, worldTime } from './front-memory';
import { arriveAt } from '../sim/road';
import { BasePayday, sendHome } from './base-link';
import { type FameView, readFame } from '../sim/fame';
import { bannerOf, holdsIt, payOf, TERRITORIES, TERRITORY, territoryAt } from '../sim/territory';
import { fameFor, type WarView, warView } from './war-view';
import { FormHints, Guide, type GuideNews } from './guide';
import { nearestKind } from './guide-targets';
import { drawPointer, type Pointer } from './pointers';
import { carried, HEAD_S, headFits } from '../sim/bounty';
import { type BountyView, bountyView, headHere, JUDGE, mapMarks, type Wanted, wantedList } from './bounty-view';
import { drawPoster, MARK_COLOR } from './bounty-art';
import { HitFeedback } from './feedback';
import { grow, levelOf, LEVELS, MAX_LEVEL, pointsLeft, skillsOf, toNext, wayTo, wiped } from '../sim/skills';
import { HORDE, hordeTick } from '../sim/horde';
import { SkillCards } from './skill-cards';
import type { SkillOp, SkillTreeScreen } from './skill-ui';
import { bestRarity } from './loot-beams';
import { WarSound } from './sound';
import { keepBuild, savedBuild } from './bring';
import { countDone, type Done, gunTotals, homeOf, type HomeView, keepHome, keptHome, readDone, rivalsOf } from './home';
import { madeLook, savedLook } from './zombie-closet';
import { battleStart, type BattleView, battleView, hiveHp, ownCrowd, SEATS, sideIn, SIDES, zoneDef } from '../sim/battle';
import { safeBase } from '../sim/battle-map';
import { type BuildKind, BUILDS, maxHpOf, place as putUp } from '../sim/buildings';
import type { Whereabouts } from '../world-map.component';
import { GATE_INK, GATE_TOP } from './gates3d';
import { GATE_REACH, gateAt, GATES, type Mode, type Place, type Trip } from '../sim/places';
import { BOSSES, secretNews, siegeNotice, type SiegeScreen, siegeScreen } from './siege-view';
import { ANVIL, anvilAt, ashOf, atAnvil, type Forged, forge, levelInHand, nextCost, payAsh } from '../sim/anvil';
import { lanternHere, secretFall } from '../sim/secret';
import { SIEGE, siegeStart, type SiegeView, siegeView } from '../sim/siege';
import { BATTLE_ROOM, FRONT_ROOM, RAID_ROOM, SIEGE_ROOM } from '../sim/protocol';
import { homeWord, keepWord, raidNotice, type RaidScreen, raidScreen, waysOut } from './raid-view';
import { RAID, type RaidPhase, type RaidView, raidView, unsettled } from '../sim/raid';
import { PARTY_MAX, sameParty } from '../sim/party';
import type { MateCall } from './mates';
import { LocalSocial, NetSocial, type PartyInfo, type Social } from './social';

/** Same seed for everyone, so every client and the server build the same Ashfall. */
export const ASHFALL_SEED = 20261218;
const STEP = 1 / 60;
/** How far a frag at your feet shakes the view (world px); it fades to nothing 14 tiles out. */
const SHAKE_PX = 9;
/** On a phone a throw with nobody in front of it lands this far ahead. */
const PHONE_TOSS = 6 * TILE;
const ME = 'me';
/** Your creature's health and its keys, wherever they show: nothing else on the screen has this colour. */
const BEAST_COLOR = '#48e4c8';
/** The HUD warns this long before night falls. */
const NIGHT_WARN_S = 120;
/** Things to search are marked this close (px). */
const STASH_MARK = 7 * TILE;
/** A friend this far off gets an arrow (m): about where they leave a phone's screen. */
const MATE_FAR_M = 16;
/** How long a kill line stays under the notice chip. */
const KILL_LINE_S = 2;
/** News (bounties, a supply drop, a finished challenge) stays longer: there is more to read, and maybe something to do. */
const NEWS_LINE_S = 5;
/** Offline, your soldier is written to this device this often (and when the page goes away). */
const SAVE_S = 5;
/** Below this health, out in the war, the way to Haven shows. */
const HURT_HP = 40;
/** Under this share of your health the heal key's hint (or the phone's button) lights up. */
const HEAL_AT = 0.7;
/** A thumb is this rough (radians): aim within it of someone you can see and the shot goes to them. */
const THUMB_AIM = 0.16;
/** A gun is held this high (tiles): the mouse aims at the point above the ground there, where the shot is seen to pass. */
const GUN_H = 1;
/** Every kind of grenade, in the order T goes round them. */
const THROWABLES = [...ITEMS.values()].filter(d => d.throwable).map(d => d.id);
/** The white of a flash clears over this long after your sight is back. */
const BLIND_FADE_S = 0.8;
/** Half the width of a body on screen (px): the crosshair is on them inside it. */
const BODY_PX = 15, BODY_WIDE = 0.24;
/** Lines of a pile's contents shown when you stand over it. */
const PILE_LINES = 5;
/** How dark the veil over what you can't see is. */
const VEIL = { night: 0.42, day: 0.24 } as const;
/** The sight mask's pixels per CSS pixel. */
const MASK_SCALE = 0.5;
/** The Raid: how long the big lines on the way in and at the whistle stay. */
const RAID_LINE_S = 4;
/** Zombies vs Humans: the wave a new kind of the dead comes with, and the line that says so. */
const NEW_DEAD: Readonly<Record<number, string>> = { 2: 'new.runner', 3: 'new.howler', 4: 'new.bloater', 5: 'new.brute' };
/** The keys that still do something in the pit. */
const PIT_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyR', 'KeyQ', 'Digit1', 'Digit2', 'KeyC', 'KeyZ', 'Space']);
/** "The dead got you" stays this long over the start of the zombie minute. */
const ROSE_LINE_S = 5;

export interface GameHost {
  /** The war; a round of Zombies vs Humans (sim/siege.ts) or a zone battle (sim/battle.ts), worlds of their own that nothing is saved from; or the Raid (sim/raid.ts: the soldier of the war, elsewhere). */
  mode: Mode;
  /** Through a gate in Haven, or home again: the page puts this world away and opens that one. */
  onTravel: (to: Place) => void;
  /** Where you come home from; null when this visit begins here. */
  from?: Trip | null;
  /** Zombies vs Humans: the choice before dusk and the result; null in between. */
  onSiege: (v: SiegeScreen | null) => void;
  /** A zone battle: the sides, the score and what you can press, the result. */
  onBattle: (v: BattleScreen | null) => void;
  /** The Raid: the choice before it and the result; null while you are in there. */
  onRaid: (v: RaidScreen | null) => void;
  t: (key: string, vars?: Record<string, string | number>) => string;
  touch: boolean;
  onMenu: () => void;
  /** The world on a map (world-map.component.ts). */
  onWorld: () => void;
  /** Your soldier and the city can be shown (scene3d.ts `ready`): lift the loading cover. */
  onReady: () => void;
  /** What the heal button would use, how many you hold, and whether you need it now; null with none. */
  onMedicine: (med: { id: string; qty: number; now: boolean } | null) => void;
  /** What is in the throwing hand changed (the phone's throw button shows it). */
  onThrowable: (held: { id: string; qty: number; /** The other kind you could switch to. */ next?: string } | null) => void;
  onStance: (s: Stance) => void;
  /** Somebody of your party went to another place, and you are free to go too. */
  onMate: (m: MateCall | null) => void;
  /** You stand safe on a real front with room in your party: offer the invite link. */
  onCanShare: (on: boolean) => void;
  /** You turned into a creature, turned back (null), or made its big move: the phone's buttons change with it. */
  onBeast: (b: { id: FormId; moves: number; rest: number } | null) => void;
  /** You spoke to the Judge: open the Locker on his page. */
  onJudge: () => void;
  /** What the Arena shows you, while you stand with Lucky or fight in the pit; null otherwise. */
  onArena: (v: ArenaView | null) => void;
  /** You read Haven's wall or the statue: open the Locker on that page. */
  onWar: (page: WarPage) => void;
  /** You spoke to the Broker: open the Exchange. */
  onBroker: () => void;
  /** What the war screen shows while you stand at it, or null once you leave. */
  onWatch: (v: WatchView | null) => void;
  /** Show this gun on the gun screen (its item uid), or null: put the screen away. */
  onInspect: (uid: number | null) => void;
  /** Show the zombie maker, or put it away. */
  onZombieMaker: (open: boolean) => void;
  /** Where the DOM HUD plates go (hud-dom.ts). */
  hud: HTMLElement;
  /** Where the chat window and invite chip go (chat-ui.ts). */
  chat: HTMLElement;
  /** Where the Bag screen and its phone button go (bag-ui.ts). */
  bag: HTMLElement;
  /** Where the three cards of a new skill point go (skill-cards.ts), and the skill tree's screen (skill-ui.ts). */
  /** The button over the health orb that opens the skill tree. */
  level: HTMLButtonElement;
  cards: HTMLElement;
  skills: HTMLElement;
  /** Where the button that turns you into your creature goes (beast-hud.ts). */
  beast: HTMLElement;
}

/** One gun's war record, printed on the Locker's war paper (sim/guns.ts GunRecord, read-only). */
export interface GunPaper {
  serial: string;
  name: string | null;
  tierId: string;
  kp: number;
  nextKp: number | null;
  kills: { type: KillType; n: number }[];
  victims: { name: string; n: number }[];
  owners: { name: string; how: HandOver; from: string | null; kills: number; you: boolean; named?: string }[];
  /** Owners left out of the middle of a long lineage. */
  hidden: number;
  totalOwners: number;
  longestM: number;
  mostWanted: boolean;
}

/** The War tab's three pages. */
export type WarPage = 'points' | 'today' | 'season' | 'hall';

/** What the Locker shows: your loadout and your ledger totals (read when it opens, refreshed while open). */
export interface LockerView {
  name: string;
  active: 0 | 1;
  guns: { id: WeaponId; ammo: number; def: WeaponDef; shots: number; hits: number; kills: number; zombieKills: number; paper: GunPaper | null }[];
  /** UI wear 0–5 (client/grime.ts): the Locker's iron rusts with the HUD. */
  wear: number;
  stats: SoldierStats;
  victims: { name: string; n: number }[];
  nemesis: { name: string; n: number } | null;
  /** Everyone else on this front, for the Locker's Front tab (invite, mute, report). */
  front: { id: string; name: string; inParty: boolean; muted: boolean }[];
  party: PartyInfo | null;
  /** Nothing is lost by leaving now. */
  free: boolean;
  shop: ShopView;
  bounties: BountyView;
  /** The Exchange, only beside the Broker; null until a front server has sent its book. */
  market: MarketView | null;
  pets: PetView[];
  /** Null on a front server: it doesn't send them yet. */
  today: TodayView | null;
  war: WarView;
  /** The skins of the gun in each hand, and the kills to buy the next (sim/skins.ts). */
  skins: [SkinView, SkinView];
  /** The first-steps guide is still running (the Locker offers to skip it, or to start it again). */
  guiding: boolean;
  /** Away from Haven: your soldier at home (client/home.ts); null when nobody here knows. In the war it is the rest of this. */
  home: HomeView | null;
  /** What you did in each place. */
  done: Done;
}

/** Mags' store as the Locker shows it. */
export interface ShopView {
  scrap: number;
  /** Close enough to deal: anywhere inside Haven. */
  open: boolean;
  offers: readonly Offer[];
  /** What she takes from your bag, dearest first. */
  sells: { uid: number; id: string; price: number }[];
}

/** The Locker's Today tab: three challenges and the next supply plane. */
export interface TodayView {
  goals: { id: string; n: number; need: number; pay: number }[];
  /** Clock until the next three. */
  renews: string;
  supply: { key: string; time: string };
}

/** How this life ended, for the death screen. */
interface Recap { by: string | null; weapon: string | null; distM: number; level: number; kills: number; dead: number; livedS: number; dropped: number; at: number; /** Their own grenade. */ own: boolean }

/** How long a pickup line stays. */
const GAIN_S = 2.4;
/** Said once a visit: this browser keeps nothing, so the soldier lasts until the page closes. */
let told = false;
/** Seconds after first light that a front without a server starts. */
const MORNING = 150;
/** A front played alone starts in the morning of the running day: about 25 minutes of light before the first night. */
const morning = (t: number) => Math.floor(t / DAY_CYCLE_S) * DAY_CYCLE_S + MORNING;
/** The very first visit gets the last morning that broke under a clear sky: learn to shoot first, meet the fog later. */
const firstMorning = (t: number): number => (weatherAt(morning(t)).sky === 'clear' ? morning(t) : firstMorning(t - DAY_CYCLE_S));

/** Map pixels to metres (one 32 px tile is about 2 m). */
export const metres = (px: number) => Math.round(px / 16);

interface Stick { id: number; ox: number; oy: number; x: number; y: number }

export class WarfareGame {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly world: World;
  private readonly me: Soldier;
  private readonly view: WarScene;
  /** Set when a front server URL is configured (net.ts); null = offline with bots, the default. */
  private readonly net: FrontNet | null;
  private breather = false;
  private raf = 0;
  private last = 0;
  private acc = 0;
  private running = false;

  // view
  private w = 0;
  private h = 0;
  private dpr = 1;
  private camX = 0;
  private camY = 0;

  // input
  private readonly keys = new Set<string>();
  private mouseX = 0;
  private mouseY = 0;
  private mouseDown = false;
  /** The Locker is up: the war goes on, but your soldier takes no orders until it shuts. */
  private menu = false;
  private pressedReload = false;
  private pressedSwap: 0 | 1 | null = null;
  /** Hit-direction arcs: world bearing toward the shooter, seconds shown, vague for a silenced gun. */
  private hitArcs: { a: number; age: number; wide: boolean }[] = [];
  private lastFrameDt = 0;
  /** Stance the player asked for (C crouch, Z prone, or the phone's Stance button); null = keep. */
  private pressedStance: Stance | null = null;
  /** Phone "Use" button: a tap opens or shuts a door, holding it boards up (sim/openings.ts). */
  private pressedUse = false;
  private pressedThrow = false;
  private pressedHit = false;
  private pressedMorph = false;
  /** What the throw button last showed, and how hard the last blast still shakes the view (px). */
  private held = '';
  private medWas = '';
  private shake = 0;
  private holdBarricade = false;
  private moveStick: Stick | null = null;
  private aimStick: Stick | null = null;
  private lastAim = 0;

  // effects and HUD state
  /** A kill by you or your party: one line under the notice chip for KILL_LINE_S. */
  private killLine: { text: string; age: number; life: number } | null = null;
  /** News waiting for its turn on that line. */
  private readonly nextLines: { text: string; age: number; life: number }[] = [];
  /** Whose head you are after (picked at the board): the arrow leads to where they were last seen. */
  private hunting: string | null = null;
  /** The point picked in the Locker: an arrow leads there until it is yours. And your own point under attack, until when. */
  private going: string | null = null;
  private alarm: { site: string; until: number } | null = null;
  /** The place picked on the World page: an arrow leads to its gate (or home to Haven) until you are there. */
  private bound: Place | null = null;
  /** Prices on heads as you may know them (bounty-view.ts), read twice a second. */
  private wanted: Wanted[] = [];
  private wantedAt = -1;
  private wasMostWanted = false;
  /** The heartbeat sensor's last pulse (sim/bag.ts heartbeat): what it showed and when. */
  private beat: { blips: Blip[]; at: number } = { blips: [], at: -99 };
  /** The Bag screen (bag-ui.ts). */
  readonly bag: BagPanel;
  /** When this life began (world seconds): the UI wears with time alive and is clean again after a death. */
  private lifeStart = 0;
  private living = false;
  /** Playtest override for the wear level (`__warfare.setWear`). */
  private wearForce: number | null = null;
  private mapOpen = false;
  private facing = new Map<number, number>();
  private today: TodayKills = readToday();
  private readonly cleanups: (() => void)[] = [];
  private readonly mask = document.createElement('canvas');
  private readonly soft = document.createElement('canvas');
  private readonly dom: WarHud;
  /** Chat and parties (social.ts), offline against bots or through the front server. */
  readonly social: Social;
  private readonly chat: ChatPanel;
  /** First steps (guide.ts). Offline only: it reads this front's own ledger. */
  private readonly guide = new Guide();
  /** What goes on beyond Haven's gates. */
  private readonly beyond: PlacesNews;
  /** The two lines about your creature (guide.ts), online too. */
  private readonly formHints = new FormHints();
  private readonly beast: BeastHud;
  /** The loading cover is off. */
  private shown = false;
  private sawJudge = false;
  private news: GuideNews = { killed: false, looted: false, traded: false };
  /** Last ledger row read for the guide and the death screen. */
  private seq = 0;
  private recap: Recap | null = null;
  private savedAt = 0;
  private keptAt = 0;
  private readonly cards: SkillCards;
  /** The skill tree's screen, loaded the first time it is opened. */
  private tree: SkillTreeScreen | null = null;
  private treeOpen = false;
  /** Your hits and kills, said back to you (feedback.ts). */
  private readonly feedback = new HitFeedback();
  /** You came home through a gate just now. */
  private readonly arrived: boolean;
  /** Key prompts drawn this frame (screen px): on a phone they are the button. */
  private prompts: { x0: number; y0: number; x1: number; y1: number; hold: boolean }[] = [];
  /** The finger holding one down. */
  private promptHeld: number | null = null;
  /** What you just picked up, newest last. */
  private gains: { id: string; n: number; banked: boolean; age: number }[] = [];
  /** Mags fronted you rounds: say so until this time. */
  private rationUntil = 0;
  /** A gun's next skin came within reach: said for a few seconds. */
  private skinReady: { gun: string; skin: string; until: number } | null = null;
  /** Everything you hear (sound.ts); the Locker sets its volume. */
  readonly sound: WarSound;
  /** Name plates drawn this frame (screen px), so the next one never lands on top of them. */
  private tagBoxes: { x0: number; y0: number; x1: number; y1: number; out?: true }[] = [];
  /** Screen boxes of the DOM chrome (notices, guide line, buttons): name plates step around them. */
  private keepOut: { x0: number; y0: number; x1: number; y1: number; out: true }[] = [];
  private keepOutAt = -1;
  private sharing = false;
  /** Name tags drawn this frame (screen px): in a safe zone a click on one invites that soldier. */
  private tagHits: { id: string; x0: number; y0: number; x1: number; y1: number }[] = [];

  constructor(glCanvas: HTMLCanvasElement, private readonly canvas: HTMLCanvasElement, private readonly host: GameHost) {
    this.ctx = canvas.getContext('2d')!;
    const server = frontServerUrl();
    const now = Date.now() / 1000, raid = host.mode === 'raid', round = host.mode !== 'war' && !raid, alone = !server && !round;
    if (alone) takeProfile();
    const saved = alone ? readProfile() : null, time = alone ? worldTime(now, saved ? morning : firstMorning) : now;
    this.world = host.mode === 'siege' ? createWorld(ASHFALL_SEED, server ? 0 : SIEGE.seats - 1, siegeStart(now), 'siege')
      : host.mode === 'battle' ? createWorld(ASHFALL_SEED, server ? 0 : SEATS - 1, battleStart(now), 'battle')
      : (alone && !raid && sameFront(time)) || createWorld(ASHFALL_SEED, server ? 0 : raid ? RAID.raiders - 1 : undefined, time, raid ? 'raid' : 'war');
    this.me = addSoldier(this.world, ME, guestName(), false);
    if (saved && !loadSoldier(this.world, this.me, saved)) keepUnreadable();
    this.arrived = arriveAt(this.world, this.me, host.from);
    if (raid) this.me.alive = false; // at the gate until they go in (sim/raid.ts)
    if (!server && !round) this.world.fame = readFame(readHall()) ?? this.world.fame;
    this.net = server ? new FrontNet(server, this.me.name, ME, { war: FRONT_ROOM, siege: SIEGE_ROOM, battle: BATTLE_ROOM, raid: RAID_ROOM }[host.mode], host.from) : null;
    if (this.net) this.net.onWelcome = () => this.bring(); else this.bring();
    this.view = new WarScene(glCanvas, this.world, ME, host.touch);
    this.view.machines.landed = (what, at) => { this.quake(at, 0.8); this.sound.machines.landed(what, at); };
    void this.view.ready.then(() => { if (this.running) requestAnimationFrame(() => { this.shown = true; host.onReady(); this.sayGun(); }); }); // one frame later, so it is drawn
    this.dom = new WarHud(host.hud);
    this.beyond = new PlacesNews(host.t, clock);
    this.sound = new WarSound(this.world, this.me, this.view.screenToWorldDir(1, 0));
    this.social = this.net ? new NetSocial(this.net, host.t, ME, host.mode) : new LocalSocial(this.world, host.t, ME);
    this.social.onNews = line => this.tell(line);
    if (playingSolo()) this.social.sys('warfare.net.solo');
    if (this.net && firstOnline()) this.social.sys('warfare.net.first');
    this.chat = new ChatPanel(host.chat, this.social, host.t, host.touch, typing => { if (typing) this.letGo(); });
    this.bag = new BagPanel(host.bag, {
      view: () => this.bagView(),
      rev: () => this.bagRev(),
      armour: () => ({ n: this.me.armour, max: this.me.maxArmour ?? 0 }),
      op: (o: BagOp) => { const ok = this.bagOp(o); if (ok && /stash|kit/.test(o.op)) this.save(); return ok; },
      stash: () => this.stashView(),
      shop: () => this.shop(),
      trade: (o: BagOp) => this.trade(o),
      hand: (i: 0 | 1) => { this.pressedSwap = i; },
      inspect: uid => this.inspect(uid),
    }, host.t, host.touch);
    // On a phone the page waits out the tap that asked for it, or its click lands on what opens under the thumb.
    this.cards = new SkillCards(host.cards, host.t, host.touch, op => this.skillOp(op), () => this.setSkills(true));
    this.beast = new BeastHud(host.beast, host.t, host.touch, () => this.press('morph'));
  }

  start(): void {
    this.running = true;
    this.resize();
    // Until the mouse moves, the crosshair (and the ammo beside it) rests just right of your soldier,
    // not clipped into the top-left corner.
    this.mouseX = this.w / 2 + 160; this.mouseY = this.h / 2;
    if (this.arrived) { // home through a gate: it rests on the camp, the way you face
      const { x, y } = this.view.worldToScreenDir(Math.cos(this.me.aim), Math.sin(this.me.aim));
      this.mouseX = this.w / 2 + x * 160; this.mouseY = this.h / 2 + y * 160;
      this.lastAim = this.me.aim;
    }
    this.bindInput();
    this.camX = this.me.x;
    this.camY = this.me.y;
    this.last = performance.now();
    const frame = (now: number) => {
      if (!this.running) return;
      // Asked for first, so one bad frame is one bad frame and not the end of the war.
      this.raf = requestAnimationFrame(frame);
      if (this.net?.behind && (this.breather = !this.breather)) return; // every other frame off, so the server's messages get in
      const dt = Math.min(0.25, (now - this.last) / 1000);
      this.last = now;
      this.tick(dt);
    };
    this.raf = requestAnimationFrame(frame);
    if (navigator.webdriver) this.exposeTestHooks();
  }

  /** The Locker opened or shut: let go of everything held, so nothing walks or fires on behind it. */
  setMenu(open: boolean): void {
    if (open) { this.stopWatch(); if (this.inspecting) this.inspect(null); }
    this.menu = open;
    this.letGo();
    if (open) this.bag.setOpen(false);
    // The button that opened it keeps the focus, and a focused button swallows the game's keys.
    else (document.activeElement as HTMLElement | null)?.blur?.();
  }

  /** The skill tree, open or shut. Not while you are down, one of the dead or in the pit. */
  setSkills(open: boolean): void {
    open &&= this.running && !this.world.battle && this.me.alive && !this.me.risen && !this.pit && !this.inspecting;
    if (open === this.treeOpen) return;
    this.treeOpen = open;
    this.host.skills.hidden = !open;
    this.letGo();
    if (!open) { (document.activeElement as HTMLElement | null)?.blur?.(); return; }
    this.stopWatch();
    this.bag.setOpen(false);
    if (this.tree) { this.tree.opened(this.me.skills); return; }
    void import('./skill-ui').then(m => {
      if (!this.running || this.tree) return;
      this.tree = new m.SkillTreeScreen(this.host.skills, { t: this.host.t, touch: this.host.touch, live: !!this.net, siege: !!this.world.siege, close: () => this.setSkills(false), act: op => this.skillOp(op) });
      this.tree.opened(this.me.skills);
    }).catch(err => { console.warn('[warfare] the skill tree did not load', err); this.setSkills(false); });
  }

  private levelWas = '';

  /** The way into the skill tree on the health orb: away at 0, lit while a point waits. */
  private showLevel(n: number, waiting: boolean): void {
    if (this.levelWas === (this.levelWas = `${n}:${waiting}`)) return;
    const b = this.host.level;
    b.hidden = !n;
    b.classList.toggle('wf-lvl-new', waiting);
    b.title = `${this.host.t('warfare.skills.title')} · ${this.host.t('warfare.skills.level', { n })}`;
    b.setAttribute('aria-label', b.title);
  }

  private skillOp(op: SkillOp): void {
    if (!this.bagOp(op)) return;
    this.sound.find(op.op === 'unskill' ? 'common' : 'epic');
    this.save();
  }

  private letGo(): void {
    this.keys.clear();
    this.mouseDown = false;
    this.moveStick = this.aimStick = null;
  }

  stop(): void {
    this.running = false;
    this.tree?.stop();
    this.save();
    if (!this.net && this.host.mode === 'war') leaveFront(this.world, this.me);
    this.net?.close();
    cancelAnimationFrame(this.raf);
    for (const c of this.cleanups) c();
    this.view.dispose();
    this.bag.dispose();
    this.sound.dispose();
    delete (window as unknown as Record<string, unknown>)['__warfare'];
  }

  /** The Locker's snapshot of your loadout and ledger totals. */
  locker(): LockerView {
    this.net?.askRecord();
    const st = statsOf(this.world.ledger, ME);
    const nameOf = (id: string): string => this.nameOf(id) ?? id;
    return {
      name: this.me.name,
      active: this.me.active,
      guns: this.me.guns.map(g => {
        return { ammo: g.ammo, def: WEAPONS[g.id], ...gunTotals(st, g.id), paper: this.paper(g.serial, nameOf) };
      }),
      wear: this.wear(),
      skins: [skinView(this.world, this.me, 0), skinView(this.world, this.me, 1)],
      stats: st,
      ...rivalsOf(st, nameOf),
      front: this.social.soldiers().map(s => ({ ...s, inParty: this.social.inParty(s.id), muted: this.social.isMuted(s.name) })),
      party: this.social.party(),
      free: this.free,
      shop: this.shop(),
      bounties: bountyView(this.world, this.me, this.hunting),
      market: this.trades ? marketView(this.world, this.me, !!this.net) : null,
      pets: petsView(this.me),
      today: this.todayView(),
      war: warView(this.world, this.me, this.going, gunRecord(this.world.armory, this.me.guns[this.me.active].serial)?.skin),
      guiding: this.guide.step !== null,
      home: this.host.mode === 'war' ? null : this.net ? keptHome() : homeOf(readProfile(), dayOf(this.world.time), id => this.nameOf(id)),
      done: readDone(),
    };
  }

  private nameOf(id: string): string | null {
    const t = this.host.t;
    return id === ME ? t('warfare.you') : id.startsWith('z:') || id === 'zombie' ? t('warfare.feed.dead') : this.world.soldiers.get(id)?.name ?? (this.net ? this.net.nameOf(id) ?? t('warfare.net.gone') : null);
  }

  /** Online, while this is the soldier themselves and the server has said all of it: for the Locker in the places that are not told. */
  private keepHome(): void {
    const { me } = this;
    if (!this.war || !this.net?.recorded || !me.skins || me.pit || (this.world.raid && this.trip?.phase !== 'home' && this.trip?.phase !== 'lost')) return;
    const st = statsOf(this.world.ledger, ME);
    keepHome({ scrap: me.scrap ?? 0, level: levelOf(me), guns: me.guns.map(g => gunTotals(st, g.id)), skins: [skinView(this.world, me, 0), skinView(this.world, me, 1)], pets: petsView(me), stats: st, ...rivalsOf(st, id => this.nameOf(id)) });
  }

  /** In a raid that is not over: leaving now loses what you found, and online the gear you brought. */
  get atStake(): 'finds' | 'gear' | null { return this.trip?.phase !== 'in' || !this.me.alive ? null : this.net && this.trip.own ? 'gear' : 'finds'; }

  private fought = false;
  /** A night or a battle that you were in is over: well done, or not. */
  private tally(place: 'siege' | 'battle', on: boolean, over: boolean, good: boolean): void {
    if (on) this.fought = true;
    else if (over && this.fought) { this.fought = false; if (good) countDone(place); }
  }

  /** Today's three challenges and the next supply plane, for the Locker and the notice in Haven. */
  private todayView(): TodayView {
    const w = this.world, d = dailyOf(w, this.me), { drop } = w.supply;
    return {
      goals: challengesOn(d.day).map((c, i) => ({ id: c.id, need: c.need, n: d.n[i], pay: CHALLENGE_PAY[i] })),
      renews: clock(nextDayIn(w.time)),
      supply: drop ? { key: w.time < drop.lands ? 'warfare.supply.inbound' : 'warfare.supply.down', time: clock(Math.max(0, drop.lands - w.time)) } : { key: 'warfare.supply.next', time: clock(nextSupplyIn(w.time)) },
    };
  }

  private shop(): ShopView {
    const me = this.me;
    const sells = me.inv.bag.map(p => me.inv.items.get(p.uid)!)
      .map(i => ({ uid: i.uid, id: i.id, price: sellPrice(i) })).filter(i => i.price > 0).sort((a, b) => b.price - a.price);
    return { scrap: me.scrap ?? 0, open: this.trades, offers: STOCK, sells };
  }

  /** From the Locker's store. False when Mags can't: no room in the bag, not enough Scrap, not in Haven. */
  trade(op: BagOp): boolean {
    const ok = this.bagOp(op);
    if (ok) { this.news.traded ||= op.op === 'buy' || op.op === 'sell' || op.op === 'buySkin'; this.save(); }
    return ok;
  }

  /** The name others see you by, kept on this device. */
  rename(raw: string): void {
    const name = cleanName(raw);
    if (!name) return;
    this.me.name = name;
    try { localStorage.setItem('xw.guest', name); } catch { /* storage blocked: until the page closes */ }
    this.net?.rename(name);
  }

  /** From the board: go after this one (or stop, when it is the one you were after). */
  hunt(id: string): void { this.hunting = this.hunting === id ? null : id; }

  /** From the War tab: an arrow to this point (or stop), another banner, a day's skin on the gun in hand, and the map. */
  goTo(site: string): void { this.going = this.going === site ? null : site; }
  /** From the World page: an arrow to this place's gate (or stop); and what the page shows. */
  head(to: Place): void { this.bound = this.bound === to ? null : to; }
  whereabouts(): Whereabouts { return { here: this.host.mode, out: Math.hypot(this.me.x - MAP_PX / 2, this.me.y - MAP_PX / 2) >= HAVEN_RADIUS, to: this.boundFor() && this.bound }; }
  private boundFor(): { x: number; y: number } | null {
    const at = this.bound === 'war' ? { x: MAP_PX / 2, y: MAP_PX / 2 } : GATES.find(g => g.id === this.bound);
    if (at && Math.hypot(at.x - this.me.x, at.y - this.me.y) >= (this.bound === 'war' ? HAVEN_RADIUS : GATE_REACH)) return at;
    this.bound = null; // there
    return null;
  }
  fly(id: string): void { this.trade({ op: 'banner', id }); }
  wearDay(id: string): void { this.trade({ op: 'paint', hand: this.me.active, id }); }
  warMap(cv: HTMLCanvasElement): void { paintMap(cv, this.world, this.me, [], [], false); }

  /** The Locker's poster of a wanted soldier, and the Judge's map with where they were last seen. */
  poster(cv: HTMLCanvasElement, who: Wanted): void { void drawPoster(cv, who, this.view.face(this.world, who.id), this.host.t); }
  hasFace(id: string): boolean { return !!this.view.face(this.world, id); }
  bountyMap(cv: HTMLCanvasElement): void { paintMap(cv, this.world, this.me, [], mapMarks(this.world, this.me, this.hunting), false); }

  /** From the Locker: skip the first-steps guide, or start it again. */
  setGuide(on: boolean): void { this.guide.set(on); if (on) this.formHints.again(); }

  /** The zombie you made and, in the Long Night and at the Front, a copy of the gun you built in the war (sim/bring.ts). */
  private bring(): void {
    const gun = this.war ? null : savedBuild(), look = madeLook();
    this.me.look = savedLook();
    if (gun || look) this.bagOp({ op: 'bring', ...(look ? { look } : {}), ...(gun ? { gun } : {}) });
  }
  private sayGun(): void {
    if (this.host.mode === 'war') for (const line of takeHome()) this.tell(line);
    const gun = this.war ? null : savedBuild();
    if (gun && !this.me.risen) this.tell(this.host.t('warfare.bring.gun', { gun: this.host.t(`warfare.gun.${gun.weapon}`) }));
  }

  /** Offline, your soldier lives on this device (profile.ts). */
  private save(): void {
    if (this.net) { this.savedAt = this.world.time; this.keepHome(); }
    if (this.net || !this.war || unsettled(this.me) || !profileMine()) return; // on a raid nothing is written until it is over; and never over what another page has since
    this.savedAt = this.world.time;
    if (!writeProfile(saveSoldier(this.world, this.me)) && !told) { told = true; this.social.sys('warfare.place.unkept'); }
    if (!this.world.raid) writeHall(this.world.fame);
  }

  /** Back at this page after playing on another one: your soldier has gone on there, so begin again from where they are now. */
  private stillMine(): void { if (!this.net && this.war && !profileMine()) location.reload(); }

  /** Mags, the Judge, the Broker or Lucky, when you stand with them: the use key talks instead of using the nearest door or crate. */
  private atKeeper(): Exclude<KeeperId, 'ivy'> | null {
    if (!this.trades) return null;
    // Two of them can be in reach: the nearer one answers.
    const far = (k: { x: number; y: number }) => Math.hypot(this.me.x - k.x, this.me.y - k.y);
    const k = KEEPERS.filter(q => q.id !== 'ivy' && far(q) < Math.min(KEEPER_REACH, far(STASH_AT), ...GATES.map(far).filter(d => d < GATE_REACH))).sort((a, b) => far(a) - far(b))[0];
    return (k?.id as Exclude<KeeperId, 'ivy'> | undefined) ?? null;
  }

  /** At your stash, with no keeper nearer. Online only once the server has told you what is in it. */
  private atStash(): boolean {
    const { me } = this;
    return this.trades && (!this.net || !!me.stash) && Math.hypot(me.x - STASH_AT.x, me.y - STASH_AT.y) < KEEPER_REACH && !this.atKeeper();
  }

  /** What the use key does where you stand in Haven, before doors and crates. */
  private useHere(): (() => void) | null {
    const k = this.atKeeper(), p = this.atWall(), to = this.atRoad();
    return k ? () => this.talk(k) : to ? () => this.travel(to) : this.atStash() ? () => this.openStash() : p ? () => this.read(p) : null;
  }

  /** At one of Haven's gates, free to go: no fight behind you, and nobody nearer to talk to. */
  private atRoad(): Trip | null {
    const { me } = this;
    return this.war && !this.world.raid && this.trades && this.world.time >= me.combatUntil && !this.atKeeper() ? gateAt(me.x, me.y) : null;
  }
  /** On a phone a beat later, as at Mags', or the tap's click lands on what opens there. */
  travel(to: Place): void { this.letGo(); this.save(); if (to === 'base') this.social.toBase(); setTimeout(() => this.host.onTravel(to), this.host.touch ? 300 : 0); }

  /** Where leaving costs you nothing: in Haven with no fight behind you, in your own base at the Front, and before and after a raid, a night or a battle. */
  private get free(): boolean {
    const { me, world: w } = this;
    if (w.raid) return this.atGate;
    if (w.siege) return w.siege.phase !== 'night';
    return w.battle?.phase === 'ready' || w.battle?.phase === 'over' || (me.inSafe && me.alive && !this.pit && w.time >= me.combatUntil);
  }

  /** The day's Scrap from your base: by itself, as you come home from it or walk up to its gate. */
  private readonly payday = new BasePayday();
  private collectPay(): void {
    const { me } = this, gate = GATES.find(g => g.id === 'base')!;
    const level = this.trades ? this.payday.due(dayOf(this.world.time), Math.hypot(gate.x - me.x, gate.y - me.y) < GATE_REACH * 2) : null;
    if (level) this.bagOp({ op: 'basepay', level });
  }

  private openStash(): void {
    this.keys.clear();
    if (this.host.touch) setTimeout(() => this.bag.openStash(), 300); else this.bag.openStash(); // a beat later, as at Mags'
  }

  private stashView(): StashView {
    const me = this.me, open = this.trades && (!this.net || !!me.stash), size = sizer(this.world);
    const pages = open ? stashOf(this.world, me).pages : [];
    return {
      open, cols: BAG_COLS, rows: STASH.rows, scrap: me.scrap ?? 0, next: nextPagePrice(pages.length),
      pages: pages.map(p => cellsOf(p, uid => size(p.items.get(uid)!), uid => this.gunCell(p.items.get(uid)!)).items),
      kits: open ? stashOf(this.world, me).kits?.map(k => k && kitView(this.world, me, stashOf(this.world, me), k)) : undefined,
    };
  }

  /** The board and the Hall, as this browser knows them. */
  private season(): FameView { return fameFor(this.world, ME); }

  private read(page: WarPage | 'screen'): void {
    this.keys.clear();
    // On a phone the tap that asked for it would also land on the buttons it opens.
    if (page !== 'screen') this.host.onWar(page); else if (this.host.touch) setTimeout(() => this.watch(), 300); else this.watch();
  }

  /** At Haven's wall, the statue or the war screen: what the use key opens. */
  private atWall(): keyof typeof WALLS | null {
    const c = MAP_PX / 2, far = (p: { dx: number; dy: number }) => Math.hypot(this.me.x - c - p.dx * TILE, this.me.y - c - p.dy * TILE);
    if (!this.trades) return null;
    const near = (['today', 'hall', 'screen'] as const).filter(p => far(WALLS[p]) < WALL_REACH);
    return near.sort((a, b) => far(WALLS[a]) - far(WALLS[b]))[0] ?? null;
  }

  // ── The war screen ───────────────────────────────────────────────────────

  private watching: { tape: WarTape; viewer: Viewer; askAt: number; recapAt: number } | null = null;
  private watchSaid = '';

  /** Look at the war screen (sim/warscreen.ts). You still stand in Haven. */
  watch(): void {
    if (this.watching || !this.trades) return;
    this.watching = { tape: new WarTape(), viewer: newViewer(), askAt: 0, recapAt: 0 };
    this.letGo();
    this.bag.setOpen(false);
    this.view.jump();
    this.net?.watch(true);
  }

  /** Whoever else is on. */
  nextWatch(): void {
    const w = this.watching;
    if (!w) return;
    w.viewer.next = true;
    this.net?.watch(true, true);
  }

  stopWatch(): void {
    if (!this.watching) return;
    this.watching = null;
    this.net?.watch(false);
    this.view.jump();
    this.camX = this.me.x; this.camY = this.me.y;
    this.watchSaid = '';
    this.host.onWatch(null);
  }

  /** Fetch the pictures that are due, tell the page what is on, and give back what to draw (null: nothing on). */
  private playWatch(): Shown | null {
    const w = this.watching;
    if (!w) return null;
    // Carried off, or the line dropped: the screen goes with it.
    if (!this.trades || (this.net && this.net.status !== 'online')) { this.stopWatch(); return null; }
    const now = performance.now();
    if (this.net) {
      for (const m of this.net.takeCam()) w.tape.take(m);
      w.tape.recap = this.net.recap;
    } else if (now >= w.askAt) {
      w.askAt = now + SCREEN.every * 1000;
      w.tape.take(camFor(this.world, this.me, w.viewer));
      if (now >= w.recapAt) { w.recapAt = now + 5000; w.tape.recap = recapView(this.world, ME); }
    }
    const shown = w.tape.play(this.world, this.me), v = w.tape.view(), said = JSON.stringify(v);
    if (said !== this.watchSaid) { this.watchSaid = said; this.host.onWatch(v); }
    if (shown) for (const e of shown.events) this.replay(shown.world, e);
    return shown;
  }

  private replay(w: World, e: TapeEvent): void {
    const v = this.view;
    if (e[0] === 'shot') v.addTracer(e[1], e[2], e[3], e[4]);
    else if (e[0] === 'kill') { v.addBlood(e[6], e[7], e[1], false, e[2]); v.addFallen(w, e[2], e[1]); }
    else if (e[0] === 'dead') { v.addBlood(e[2], e[3], e[1], true); v.addZombieFallen(w, e[2], e[3], e[1]); }
    else v.addArms({ type: 'burst', item: e[1], x: e[2], y: e[3] }, w.time);
  }

  /** Over the picture: names and health, whoever it is on in gold, and the edges of an old tube. */
  private drawWatch(s: Shown | null): void {
    const g = this.ctx;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.clearRect(0, 0, this.w, this.h);
    this.tagHits = []; this.prompts = [];
    if (!s) return;
    const v = g.createRadialGradient(this.w / 2, this.h / 2, Math.min(this.w, this.h) * 0.35, this.w / 2, this.h / 2, Math.max(this.w, this.h) * 0.7);
    v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,0.75)');
    g.fillStyle = v;
    g.fillRect(0, 0, this.w, this.h);
    this.tagBoxes = [];
    for (const z of s.world.zombies) {
      if (!this.onScreen(z.x, z.y)) continue;
      if (BOSSES.has(z.kind)) { this.bossBar(z); continue; }
      if (z.hp >= z.maxHp) continue;
      const p = this.view.toScreen(z.x, z.y, 1.45);
      this.bar(p.x, p.y, 26, z.hp, '#7c9a5a');
    }
    for (const q of [...s.world.soldiers.values()].sort((a, b) => +(b.id === s.on.id) - +(a.id === s.on.id))) {
      if (!q.alive || !this.onScreen(q.x, q.y)) continue;
      const p = this.view.toScreen(q.x, q.y, 1.6), star = q.id === s.on.id;
      this.bar(p.x, p.y, star ? 40 : 30, q.hp / SOLDIER_HP, '#b8322a');
      this.tag(q.name, p.x, p.y - 5, star ? '#ffd27a' : '#e0c38a');
    }
  }

  private talk(to: Exclude<KeeperId, 'ivy'>): void {
    this.keys.clear();
    if (to === 'judge') { this.sawJudge = true; this.host.onJudge(); return; }
    if (to === 'broker') { this.host.onBroker(); return; }
    if (to === 'lucky') { if (this.host.touch) setTimeout(() => this.arena({ op: 'arena', do: 'watch' }), 300); else this.arena({ op: 'arena', do: 'watch' }); return; }
    this.news.traded = true;
    // Mags' goods open beside your Bag (D2's vendor screen). On a phone the tap that talked would also land
    // on what opens under it, so it opens a beat later.
    if (this.host.touch) setTimeout(() => this.bag.openTrade(), 300); else this.bag.openTrade();
  }

  // ── The Arena ────────────────────────────────────────────────────────────

  /** At Lucky's rail, in the pit yourself, or neither. */
  private get pit(): 'watch' | 'fight' | null { return inPit(this.me.x, this.me.y) ? 'fight' : this.world.arena.watching.has(ME) ? 'watch' : null; }

  /** One button of Lucky's screen. */
  arena(op: ArenaOp): void {
    const { watching } = this.world.arena;
    if (!this.bagOp(op)) return;
    // Online the server answers in a moment; whether you look on is yours to say.
    if (op.do === 'watch') { watching.add(ME); this.letGo(); this.bag.setOpen(false); } else if (op.do === 'leave') watching.delete(ME);
    this.arenaAt = 0;
    this.save();
  }

  private arenaAt = 0;
  private arenaSaid = '';
  private arenaGot = 0;
  private arenaBack: (Returned & { at: number }) | null = null;
  /** Ten times a second, and at once after a press: what Lucky's screen says, sent on when it changed. */
  private showArena(): void {
    const pit = this.pit, now = performance.now();
    // The line dropped, or you were carried off: Lucky's screen goes with it.
    if (pit === 'watch' && (!this.trades || (this.net && this.net.status !== 'online'))) { this.world.arena.watching.delete(ME); return; }
    if (this.world.arena.phase === 'bets') this.arenaGot = 0;
    // Said for as long as it matters: a changed fight for a few seconds, a bet nobody met until the next betting (online that word can come a moment before the fight's own).
    if (this.arenaBack && now - this.arenaBack.at > (this.arenaBack.moved ? 4000 : 1500) && (this.arenaBack.moved || this.world.arena.phase === 'bets')) this.arenaBack = null;
    if (now < this.arenaAt) return;
    this.arenaAt = now + 100;
    const back = this.arenaBack, v = pit ? arenaView(this.world, this.me, this.arenaGot, this.host.t('warfare.you'), back && { n: back.n, side: back.side, moved: back.moved }) : null, said = JSON.stringify(v);
    if (said === this.arenaSaid) return;
    this.arenaSaid = said;
    this.host.onArena(v);
  }

  /** The free part of the screen, between Lucky's plates. */
  private pitFrame(pit: 'watch' | 'fight' | null): { top: number; bottom: number } | null {
    if (!pit) return null;
    const small = this.h <= 520 || this.w <= 900, top = small ? 54 : 84;
    return { top, bottom: this.h - (pit === 'fight' ? 8 : this.w <= 600 ? 220 : small ? 112 : 150) };
  }

  /** What happened in the pit: who went down, and what came your way. */
  private arenaNews(e: Extract<WarEvent, { type: 'arena' }>): void {
    if (e.what !== 'down') {
      if (e.who !== ME) return;
      if (e.what === 'back') this.arenaBack = { n: e.n, side: e.side, moved: e.moved, at: performance.now() };
      else if (e.n) { this.arenaGot += e.n; this.gain('scrap', e.n, true); }
      this.save();
      return;
    }
    const s = bodyOf(this.world, e.who);
    this.live?.addFallen(this.world, e.who, e.by);
    if (s) this.live?.addBlood(s.x, s.y, '', false, e.who);
    if (e.by === ME && s) this.feedback.kill(s.x, s.y, s.id);
  }

  /** The heal key: start the right medicine from the bag (sim/bag.ts bestMedicine). */
  private heal(): void {
    const med = this.me.alive && !this.me.risen && !this.me.using ? bestMedicine(this.me) : null;
    if (med) this.bagOp({ op: 'use', uid: med.uid });
  }

  /** Another kind of grenade than the one in your hand, if the bag holds one: the next in the catalogue's order. */
  private otherThrowable(): ItemInst | undefined {
    const held = beastOn(this.me) ? undefined : inHand(this.me); // paws hold no grenades
    if (!held) return undefined;
    const order = (id: string) => (THROWABLES.indexOf(id) - THROWABLES.indexOf(held.id) + THROWABLES.length) % THROWABLES.length;
    return this.me.inv.bag.map(p => this.me.inv.items.get(p.uid)!).filter(i => i.id !== held.id && THROWABLES.includes(i.id)).sort((a, b) => order(a.id) - order(b.id))[0];
  }

  /** T, or the small grenade button: that one comes to hand. */
  private nextThrow(): void {
    const other = this.me.alive && !this.me.risen ? this.otherThrowable() : undefined;
    if (other) this.bagOp({ op: 'equip', uid: other.uid, slot: 'throwable' });
  }

  /** The spare main gun (Gun II) comes to hand; the one it replaces takes its holster. */
  private drawSpare(): boolean {
    const uid = this.me.inv.equip.gun2;
    if (uid === undefined || !this.me.alive || beastOn(this.me) || !this.bagOp({ op: 'equip', uid, slot: 'gun1' })) return false;
    this.pressedSwap = 0;
    return true;
  }

  /** The war record of one gun, from its record in the armory (every owner, kill and victim). */
  private paper(serial: string, nameOf: (id: string) => string): GunPaper | null {
    const g = gunRecord(this.world.armory, serial);
    if (!g) return null;
    const order: KillType[] = ['player', 'walker', 'runner', 'bloater', 'brute', 'legendaryZombie'];
    const all = g.owners.map(o => ({ name: o.id === ME ? this.host.t('warfare.you') : o.name, how: o.how, from: o.fromOwner ? nameOf(o.fromOwner) : null, kills: o.kills, you: o.id === ME, named: o.named }));
    // A long line keeps its first owner and the last four.
    const owners = all.length > 6 ? [all[0], ...all.slice(-4)] : all;
    return {
      serial: g.serial, name: g.name, tierId: GUN_TIERS[g.tier].id, kp: g.kp,
      nextKp: GUN_TIERS[g.tier + 1]?.kp ?? null,
      kills: order.filter(k => (g.kills[k] ?? 0) > 0 || k === 'player' || k === 'walker').map(type => ({ type, n: g.kills[type] ?? 0 })),
      victims: Object.entries(g.victims).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([id, n]) => ({ name: nameOf(id), n })),
      owners, hidden: all.length - owners.length, totalOwners: all.length,
      longestM: metres(g.longestKill), mostWanted: g.tier >= ELITE_TIER,
    };
  }

  /** The address that puts a friend in your party, or null: with bots, before the front answers, or with a full party. */
  private inviteLink(): string | null {
    const code = this.net?.status === 'online' ? this.net.code : null; // the link leads to Haven, and from there to you (client/mates.ts)
    return code && this.social.size() < PARTY_MAX ? `${location.origin}/play/warfare?party=${code}` : null;
  }

  /** One tap: a phone's own share sheet, or the link copied on a computer. */
  async shareInvite(): Promise<void> {
    const url = this.inviteLink(), t = this.host.t;
    if (!url) return;
    if (this.host.touch && navigator.share) {
      try { await navigator.share({ title: t('warfare.title'), text: t('warfare.party.shareText'), url }); return; } catch (err) {
        if ((err as Error).name === 'AbortError') return; // closed the sheet
      }
    }
    try { await navigator.clipboard.writeText(url); this.say('warfare.party.linkCopied'); } catch { this.say('warfare.party.linkShown', { url }); }
  }

  /** From the Locker's Front tab. */
  invite(id: string): void { this.social.invite(id); }
  mute(name: string, on: boolean): void { this.social.mute(name, on); }
  report(id: string): void { this.social.report(id); }
  leaveParty(): void { this.social.leaveParty(); }

  /** From the phone buttons. */
  press(what: 'reload' | 'swap' | 'stance' | 'use' | 'heal' | 'throw' | 'nextThrow' | 'hit' | 'morph'): void {
    if (what === 'morph') { this.pressedMorph = true; return; }
    if (what === 'nextThrow') { this.nextThrow(); return; }
    if (what === 'throw') { this.pressedThrow = true; return; }
    if (what === 'hit') { this.pressedHit = true; return; }
    if (what === 'use') { const go = this.useHere(); if (go) go(); else this.pressedUse = true; return; }
    if (what === 'heal') { this.heal(); return; }
    if (what === 'stance') { this.pressedStance = this.me.stance === 'stand' ? 'crouch' : this.me.stance === 'crouch' ? 'prone' : 'stand'; return; }
    if (what === 'reload') this.pressedReload = true;
    // One button goes round every gun you carry: main, sidearm, spare.
    else if (this.me.active === 0 || !this.drawSpare()) this.pressedSwap = this.me.active === 0 ? 1 : 0;
  }

  /**
   * Phone "Use" button held down: take the head at your feet, or board up the nearest door or window. Beside a keeper
   * a slow press is still a talk, opened when the thumb lifts (or its click would land on the page that opens).
   */
  holdUse(on: boolean): void {
    const go = this.useHere();
    if (!on && this.slowTalk) go?.();
    this.slowTalk = on && !!go;
    this.holdBarricade = on && !go;
  }
  private slowTalk = false;

  // ── Loop ─────────────────────────────────────────────────────────────────

  /** The server did not answer: the page is starting again against the bots. */
  private solo = false;

  private tick(dt: number): void {
    this.lastFrameDt = dt;
    // Playing against bots, the war waits while you read the skill tree; online it cannot, and the tree says so.
    this.acc = this.treeOpen && !this.net ? 0 : this.acc + dt;
    while (this.acc >= STEP) {
      if (this.net) this.net.step(this.world, this.readInput());
      else { setInput(this.world, ME, this.readInput()); step(this.world, STEP); }
      this.pressedReload = false;
      this.pressedSwap = null;
      this.pressedStance = null;
      this.pressedUse = this.pressedThrow = this.pressedHit = this.pressedMorph = false;
      this.acc -= STEP;
      this.consumeEvents();
    }
    this.ageEffects(dt);
    if (this.net?.loss === 'unreachable' && !this.solo) { this.solo = true; this.save(); goSolo(); }
    if (this.net) { this.world.ledger.pending = this.net.takeNews(); this.seq = 0; }
    this.readLedger();
    this.skyNews();
    if (this.net) this.world.ledger.pending = [];
    if (this.world.siege) this.showSiege();
    else if (this.world.raid) this.showRaid();
    else if (this.world.battle) this.showBattle();
    // Not before there is something to see: online the server first puts you where you stand, which is not walking.
    else if (this.shown && (!this.net || this.net.status === 'online')) {
      this.guide.update(this.world, this.me, this.news);
      this.collectPay();
      this.guide.next.update(dt, this.me.inSafe, { arena: !!this.pit, judge: this.sawJudge, claim: bannerOf(this.me).caps > 0, friend: this.friendHere() });
    }
    this.beyond.see(ME, this.world.time, this.round, this.field, this.trip);
    this.formHints.update(dt, canTurn(this.world, this.me), !!beastOn(this.me), this.shown && !this.treeOpen && !this.bag.isOpen && !this.menu && !this.watching && !this.inspecting);
    this.news = { killed: false, looted: false, traded: false };
    if (this.war && !this.world.raid && (!this.net || (this.shown && this.net.status === 'online')) && this.world.time - this.keptAt >= 2) { this.keptAt = this.world.time; keepBuild(this.world, this.me); }
    if (this.world.time - this.savedAt >= SAVE_S || this.world.time < this.savedAt) this.save();
    this.readBounties();
    this.social.update(this.world.time);
    this.chat.update();
    this.bag.update();
    this.showHeld();
    this.pulse();
    // Camera follows you, leaning a little toward where you aim.
    // A scope pushes the view out along the barrel by half the reach it adds, on phones too.
    this.showArena();
    this.view.setPit(this.pitFrame(this.pit));
    const reach = this.me.alive && !this.me.risen && !beastOn(this.me) ? handStats(this.world, this.me).viewMul - 1 : 0;
    const lean = (this.host.touch ? 0 : 48) + reach * VISION_RANGE * 0.5;
    const tx = this.me.x + Math.cos(this.me.aim) * lean;
    const ty = this.me.y + Math.sin(this.me.aim) * lean;
    const k = 1 - Math.exp(-dt * 10);
    this.camX += (tx - this.camX) * k;
    this.camY += (ty - this.camY) * k;
    const seen = (x: number, y: number, head?: number, lit?: boolean) => this.sees(x, y, head, lit);
    this.shake *= Math.exp(-dt * 7);
    const jolt = (n: number) => this.shake > 0.3 ? Math.sin(this.world.time * n) * this.shake : 0;
    if (this.inspecting || this.making) return; // the gun screen covers the street: nothing of it is drawn
    const shown = this.playWatch();
    if (shown) this.view.render(shown.world, shown.lead.x, shown.lead.y, dt, seen, shown.lead);
    else this.view.render(this.world, this.camX + jolt(61), this.camY + jolt(47), dt, seen);
    if (this.watching) this.drawWatch(shown); else this.drawHud();
  }

  private readInput(): SoldierInput {
    if (this.watching) return { ...idleInput(), aim: this.lastAim };
    let mx = 0, my = 0;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) mx -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) mx += 1;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) my -= 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) my += 1;
    let aim = this.lastAim;
    // At the rail you only look on; before the count is over nobody moves (the server says so too).
    const pit = this.pit, a = this.world.arena;
    if (pit === 'watch') return { ...idleInput(), aim };
    let fire = this.mouseDown;
    if (this.moveStick) {
      const v = stickVector(this.moveStick);
      mx = v.x; my = v.y;
    }
    // Keys and sticks are screen-relative (W walks up the screen); the sim wants world directions.
    if (pit === 'fight' && a.phase === 'fight' && this.world.time < a.goAt) mx = my = 0;
    const move = this.view.screenToWorldDir(mx, my);
    mx = move.x; my = move.y;
    if (this.aimStick) {
      const v = stickVector(this.aimStick);
      const d = this.view.screenToGroundDir(v.x, v.y); // at the enemy you see, not beside them
      if (v.len > 0.2) {
        aim = Math.atan2(d.y, d.x);
        const foe = this.me.alive && !this.me.risen && !this.me.inSafe ? this.foeAhead(aim, this.hitReach(), THUMB_AIM, true) : null;
        if (foe) aim = Math.atan2(foe.y - this.me.y, foe.x - this.me.x);
      }
      fire = v.len > 0.35; // auto-fire while the aim stick is pushed
    } else if (!this.host.touch) {
      aim = this.mouseAim() ?? aim;
    } else if (mx || my) {
      aim = Math.atan2(my, mx); // no aim stick: face where you walk
    }
    this.lastAim = aim;
    // A thumb on a button cannot aim: the throw and the swing go for whoever stands nearest the way you face.
    let toss = 0;
    const on = beastOn(this.me), strike = !on && this.pressedHit;
    if (this.pressedThrow || (on && this.pressedHit)) {
      // A creature's big move is on the throw key and on the hit key.
      const far = on ? FORMS[on.id].move.reach : itemDef(inHand(this.me)?.id ?? '')?.throwable?.range ?? 0;
      const foe = this.host.touch ? this.foeAhead(aim, far, 0.6) : null;
      const p = this.host.touch ? foe : this.view.groundPoint(this.mouseX, this.mouseY);
      if (p) aim = Math.atan2(p.y - this.me.y, p.x - this.me.x); // it lands on the ground you point at
      toss = p ? Math.max(1, Math.hypot(p.x - this.me.x, p.y - this.me.y)) : on ? Math.max(1, far) : PHONE_TOSS;
    } else if (strike && this.host.touch) {
      const foe = this.foeAhead(aim, (itemDef(blade(this.me)?.id ?? '')?.melee ?? BUTT).reach + 12, Math.PI);
      if (foe) aim = Math.atan2(foe.y - this.me.y, foe.x - this.me.x);
    }
    // On a phone the held Use button takes a head when you stand over one, and boards up otherwise.
    const over = this.holdBarricade && !!headHere(this.world, this.me);
    return { mx, my, aim, fire, reload: this.pressedReload || this.keys.has('KeyR'), swap: this.pressedSwap, stance: this.pressedStance,
      use: this.pressedUse || this.keys.has('KeyE') || over, barricade: (this.holdBarricade && !over) || this.keys.has('KeyF'), toss, strike, morph: this.pressedMorph };
  }

  /** How far the fire key reaches: your gun, or your creature's claws. */
  private hitReach(): number {
    const on = beastOn(this.me);
    return on ? FORMS[on.id].hit.reach : handStats(this.world, this.me).range;
  }

  /**
   * The body you can see under the crosshair, head to feet. The camera looks down at a slant, so the ground behind
   * someone's chest is a step past them: without this a shot at the chest flies by (D2 picks the body too).
   */
  private foeUnder(px: number, py: number): { x: number; y: number } | null {
    let best: { x: number; y: number } | null = null, near = Math.max(BODY_PX, this.view.ppu * BODY_WIDE);
    const look = (o: { x: number; y: number }, tall: number, head?: number) => {
      const feet = this.view.toScreen(o.x, o.y), top = this.view.toScreen(o.x, o.y, tall), off = Math.abs(px - feet.x);
      if (off < near && py < feet.y + 6 && py > top.y - 4 && this.sees(o.x, o.y, head)) { best = o; near = off; }
    };
    for (const z of this.world.zombies) if (!ownCrowd(this.world, this.me, z)) look(z, BOSSES.has(z.kind) ? 2.5 : 1.6);
    for (const s of everybody(this.world)) if (s !== this.me && s.alive && (this.war || !this.friend(s.id))) look(s, s.stance === 'prone' ? 0.6 : s.stance === 'crouch' ? 1.1 : 1.6, headOf(s));
    return best;
  }

  /**
   * Where the mouse points: the body under it; else the height of the gun, where the shot is seen to pass. Some point
   * at the feet instead, so anyone standing between the two readings is who you meant. Never wider than that.
   */
  private mouseAim(): number | null {
    const to = (p: { x: number; y: number } | null) => p && Math.atan2(p.y - this.me.y, p.x - this.me.x);
    const on = to(this.foeUnder(this.mouseX, this.mouseY));
    if (on !== null) return on;
    const high = to(this.view.groundPoint(this.mouseX, this.mouseY, GUN_H)), low = to(this.view.groundPoint(this.mouseX, this.mouseY));
    if (high === null || low === null) return high;
    const half = Math.atan2(Math.sin(low - high), Math.cos(low - high)) / 2;
    // Close to your own feet the two readings point apart: no guessing there.
    const foe = Math.abs(half) < 0.8 && this.me.alive && !this.me.risen && !this.me.inSafe ? this.foeAhead(high + half, this.hitReach(), Math.abs(half), true) : null;
    return to(foe) ?? high;
  }

  /** The nearest body you can see and hurt within `reach` and `half` radians of `aim`, or null. `wide` counts a body's own width. */
  private foeAhead(aim: number, reach: number, half: number, wide = false): { x: number; y: number } | null {
    let best: { x: number; y: number } | null = null, bd = reach;
    const look = (o: { x: number; y: number }, head?: number) => {
      const d = Math.hypot(o.x - this.me.x, o.y - this.me.y), off = Math.atan2(o.y - this.me.y, o.x - this.me.x) - aim;
      if (d < bd && Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) <= half + (wide ? Math.asin(Math.min(1, SOLDIER_RADIUS / Math.max(1, d))) : 0) && this.sees(o.x, o.y, head)) { best = o; bd = d; }
    };
    for (const z of this.world.zombies) if (!ownCrowd(this.world, this.me, z)) look(z);
    for (const s of everybody(this.world)) if (s !== this.me && s.alive && !s.inSafe && !this.friend(s.id)) look(s, headOf(s));
    return best;
  }

  /** Tell the phone's buttons how you stand and what you would throw. */
  private posture: Stance = 'stand';
  private beastWas = '';
  private mateWas: MateCall | null = null;
  private showHeld(): void {
    const share = (this.war ? this.me.inSafe && this.me.alive && !this.me.risen && !this.pit : this.free) && !!this.inviteLink();
    if (share !== this.sharing) this.host.onCanShare(this.sharing = share);
    const mate = this.social.mateCall(performance.now() / 1000, this.free);
    if (mate !== this.mateWas) this.host.onMate(this.mateWas = mate);
    const on = beastOn(this.me), beast = on ? `${on.id}:${on.moves}` : '';
    if (beast !== this.beastWas) { this.beastWas = beast; this.host.onBeast(on && { id: on.id, moves: on.moves, rest: FORMS[on.id].move.every }); }
    if (this.me.stance !== this.posture) this.host.onStance(this.posture = this.me.stance);
    const med = this.host.touch && this.me.alive && !this.me.risen ? this.medicineAtHand() : null, medNow = med ? `${med.id}:${med.qty}:${med.now}` : '';
    if (medNow !== this.medWas) { this.medWas = medNow; this.host.onMedicine(med); }
    const held = this.me.alive && !this.me.risen ? inHand(this.me) : undefined, next = held && this.otherThrowable()?.id, now = held ? `${held.id}:${held.qty}:${next}` : '';
    if (now === this.held) return;
    this.held = now;
    this.host.onThrowable(held ? { id: held.id, qty: held.qty, next } : null);
  }

  /** Where the effects of right now are drawn: nowhere while the war screen shows another minute. */
  private get live(): WarScene | null { return this.watching ? null : this.view; }

  /**
   * Where a soldier fell. Online every death is told to everyone, but this browser only knows where it last saw them:
   * whoever was not in the last picture leaves no body and no blood here, or Haven fills with those who died elsewhere.
   */
  private diedAt(id: string): { x: number; y: number } | null {
    return this.net ? this.view.drawnAt(id) : this.world.soldiers.get(id) ?? null;
  }

  private consumeEvents(): void {
    for (const e of drainEvents(this.world)) {
      if (e.type === 'siege') { this.siegeNews(e); this.sound.event(e); continue; }
      if (e.type === 'battle') { this.battleNews(e); this.sound.event(e); continue; }
      if (e.type === 'fired' || e.type === 'razed') { this.live?.battleEvent(e); this.sound.event(e); continue; }
      if (e.type === 'secret') { this.secretSaid(e); this.live?.siege?.event(e); this.sound.event(e); continue; }
      if (e.type === 'raid') { this.raidNews(e); this.sound.event(e); continue; }
      this.social.onEvent(e);
      this.sound.event(e);
      if (e.type === 'heard') continue; // only a sound
      if (e.type === 'arena') { this.arenaNews(e); continue; }
      if (e.type === 'ration' && e.victim === ME) this.rationUntil = this.world.time + 8;
      if (e.type === 'skinReady' && e.victim === ME) this.skinReady = { gun: e.weapon, skin: e.name, until: this.world.time + 10 };
      if (e.type === 'death') { const at = this.diedAt(e.victim); if (at) this.live?.addFallen(this.world, e.victim, e.by, at); }
      // The sim only speaks of players (raidNews): a bot who falls is told here.
      if (e.type === 'death' && this.world.raid && e.by !== ME && e.victim.startsWith('bot-')) this.tell(this.host.t('warfare.raid.fell', { name: this.world.soldiers.get(e.victim)?.name ?? '?' }));
      if (e.type === 'shot') {
        if (this.onScreen(e.x2, e.y2) || this.onScreen(e.x1, e.y1)) this.live?.addTracer(e.x1, e.y1, e.x2, e.y2, e.by, e.weapon);
      } else if (e.type === 'hit') {
        if (this.onScreen(e.x, e.y)) this.live?.addHit(e.x, e.y, e.zombie, e.victim);
        if (e.by === ME && e.victim !== ME) this.feedback.hit(e);
        if (e.victim === ME && e.fromX !== undefined && e.fromY !== undefined) {
          // Offline the sim knows the exact source; a silenced gun still only shows a rough bearing.
          const fuzz = e.silenced ? (Math.random() * 2 - 1) * (Math.PI / 3) : 0;
          this.hitArcs.push({ a: Math.atan2(e.fromY - this.me.y, e.fromX - this.me.x) + fuzz, age: 0, wide: !!e.silenced });
          if (this.hitArcs.length > 6) this.hitArcs.shift();
        }
      } else if (e.type === 'zombieKill') {
        this.live?.pets.cheer(e.killer);
        this.live?.addBlood(e.x, e.y, e.killer, true);
        this.live?.addZombieFallen(this.world, e.x, e.y, e.killer);
        if (e.killer === ME) { this.countToday('zombies'); this.feedback.kill(e.x, e.y); const n = this.gunKills(); if (n) this.feedback.note(n === 1 ? this.host.t('warfare.feed.gunKill1') : this.host.t('warfare.feed.gunKills', { n })); }
      } else if (e.type === 'kill') {
        const victim = this.world.soldiers.get(e.victim);
        this.live?.pets.cheer(e.killer);
        const at = this.diedAt(e.victim);
        if (at) this.live?.addBlood(at.x, at.y, e.killer, false, e.victim);
        const t = this.host.t;
        const name = (id: string, n: string) => id === ME ? t('warfare.you') : n;
        // News is worth reading to the end: the plain line does not push it off.
        if (this.killLine?.life !== NEWS_LINE_S && this.social.inParty(e.killer) && e.killer !== ME) {
          this.killLine = { text: `${name(e.killer, e.killerName)} ${t('warfare.feed.killed')} ${name(e.victim, e.victimName)} · ${this.how(e)}`, age: 0, life: KILL_LINE_S };
        }
        if (e.killer === ME) {
          this.countToday('players');
          if (victim) this.feedback.kill(victim.x, victim.y, victim.id);
          const n = e.tool || e.asZombie ? 0 : this.gunKills();
          const how = this.how(e);
          this.feedback.down(t('warfare.feed.youKilled', { name: e.victimName }), e.asZombie ? '' : n > 1 ? `${how}  ·  ${t('warfare.feed.gunKills', { n })}` : n ? `${how}  ·  ${t('warfare.feed.gunKill1')}` : how, this.world.time);
        }
      } else if (e.type === 'bounty') {
        this.bountyNews(e);
      } else if (e.type === 'supply') {
        this.supplyNews(e);
      } else if (e.type === 'king') {
        this.kingNews(e);
      } else if (e.type === 'foreman') {
        this.foremanNews(e);
      } else if (e.type === 'machine') {
        this.live?.machines.event(e, this.world.time);
        if (e.what === 'down' && e.who === ME) this.feedback.kill(e.x, e.y);
      } else if (e.type === 'season') {
        if (e.who === ME) { this.say(e.rank === BANNER_RANK ? 'warfare.season.banner' : 'warfare.season.up', { rank: this.host.t(`warfare.rank.${SEASON_RANKS[e.rank].id}`) }); this.save(); }
      } else if (e.type === 'challenge') {
        if (e.who === ME) { this.tell(this.host.t('warfare.today.done', { what: this.goal(e.id), n: e.pay })); this.save(); }
      } else if (e.type === 'basePay') {
        if (e.who === ME) { this.payday.paid(e.n); if (e.n) { this.tell(this.host.t('warfare.place.base.paid', { n: e.n })); this.save(); } }
      } else if (e.type === 'territory') {
        this.pointNews(e);
      } else if (e.type === 'dayPrize') {
        if (e.who === ME) { this.say('warfare.fame.won', { n: e.place }); this.save(); }
      } else if (e.type === 'pet') {
        if (e.who === ME) { this.tell(this.host.t(e.first ? 'warfare.pet.found' : 'warfare.pet.spare', { name: this.host.t(`warfare.pet.${e.id}`) })); this.save(); }
      } else if (e.type === 'market') {
        if (e.who === ME) { this.say(`warfare.market.news.${e.what}`, { what: this.host.t(goodsName(e.id)), n: e.n.toLocaleString() }); this.save(); }
      } else if (e.type === 'opening') {
        this.view.refreshOpening(e.i);
      } else if (e.type === 'blinded') {
        if (e.victim === ME) this.me.blindUntil = e.until;
      } else if (e.type === 'rank') {
        if (e.who === ME) { this.view.addBurst(e.x, e.y, 'glory'); this.feedback.won(this.host.t('warfare.skills.up', { n: e.n }), e.n === MAX_LEVEL ? this.host.t('warfare.skills.top') : this.me.skills?.build ? this.host.t('warfare.builds.up', { name: this.host.t(`warfare.build.${this.me.skills.build}`) }) : this.me.skills?.again ? this.host.t('warfare.builds.up', { name: this.host.t('warfare.builds.old') }) : this.host.t('warfare.skills.upSub')); }
      } else if (e.type === 'beast') {
        // The creatures: what they do to the street, and how hard it shakes (client/forms3d.ts).
        if (this.onScreen(e.x, e.y) || this.onScreen(e.x2 ?? e.x, e.y2 ?? e.y)) this.quake({ x: e.x2 ?? e.x, y: e.y2 ?? e.y }, this.live?.forms.event(e) ?? 0);
      } else if (e.type === 'horde') {
        this.hordeNews(e);
      } else if (e.type === 'pop') {
        if (this.onScreen(e.x, e.y)) this.view.addBurst(e.x, e.y, 'grave');
      } else if (e.type === 'blast') {
        if (this.onScreen(e.x, e.y)) this.live?.addBlast(e.x, e.y);
      } else if (e.type === 'throw' || e.type === 'swing' || e.type === 'burst') {
        this.live?.addArms(e, this.world.time);
        if (e.type === 'burst' && itemDef(e.item)?.throwable?.does === 'blast') this.shake = Math.max(this.shake, SHAKE_PX * (1 - Math.hypot(e.x - this.me.x, e.y - this.me.y) / (14 * TILE)));
      } else if (e.type === 'death' && e.by === 'zombie') {
        const victim = this.world.soldiers.get(e.victim);
        if (victim) this.live?.addBlood(victim.x, victim.y, '', false, e.victim);
      }
    }
    // The slam comes down: felt as well as seen.
    if (this.kingLands && this.world.time >= this.kingLands.at) { this.quake(this.kingLands, 1); this.sound.slam(this.kingLands); this.kingLands = null; }
    if (this.ventLands && this.world.time >= this.ventLands.at) { this.quake(this.ventLands, 0.8); this.sound.vent(this.ventLands); this.view.addBlast(this.ventLands.x, this.ventLands.y, true); this.ventLands = null; }
    this.sound.update();
  }

  /** Today's kills are the war's: the Long Night and the Front leave them alone. */
  private countToday(what: 'zombies' | 'players'): void { if (this.war) this.today = addTodayKill(what); }

  // ── Zombies vs Humans (sim/siege.ts, client/siege-view.ts) ───────────────

  /** The round as you may know it, looked up once a frame. */
  private round: SiegeView | null = null;
  private roundSaid = '';
  /** The most health this turn among the dead began with: the first ones are tougher. */
  private deadMax = 0;

  private showSiege(): void {
    const { me, world } = this;
    this.round = this.view.round = siegeView(world, ME);
    this.deadMax = me.alive && me.risen ? Math.max(this.deadMax, me.hp) : 0;
    const alone = ![...world.soldiers.values()].some(s => s !== me && !s.bot) && !this.net;
    const v = siegeScreen(this.round, me, world.time, alone);
    this.payFor(this.round?.phase, v);
    const said = JSON.stringify(v);
    this.tally('siege', !!this.round && !v, v?.phase === 'over', v?.phase === 'over' && v.won && v.win === 'humans');
    if (said === this.roundSaid) return;
    this.roundSaid = said;
    if (v?.phase === 'over') { this.bag.setOpen(false); this.letGo(); }
    this.host.onSiege(v);
  }

  /** What a night or a battle pays your soldier (client/trip-pay.ts), once, when its result is up. */
  private readonly purse = new TripPurse(pay => !!this.net || creditProfile(pay, deedsOf(this.world, ME)), pay => this.host.t('warfare.place.brought', { place: this.host.t(`warfare.place.${this.host.mode}`), scrap: pay.scrap.toLocaleString(), xp: pay.xp.toLocaleString() }));
  private payFor(phase: string | undefined, v: SiegeScreen | BattleScreen | null): void {
    if (v?.phase === 'over') Object.assign(v, this.purse.settle(v)); else if (phase && phase !== 'over') this.purse.playing();
  }

  /** On your side: in the war your party, in the Long Night the living or the dead. */
  private friend(id: string): boolean { return this.war ? this.social.inParty(id) : sameParty(this.world, ME, id); }

  /** The war itself: not the Long Night or the Front, where nothing is bought, kept or claimed. */
  private get war(): boolean { return !this.world.siege && !this.world.battle; }
  /** In Haven, with its shops. Where it stands on the war's map there is an open street in a zone battle. */
  private get trades(): boolean { return !this.world.battle && canTrade(this.me); }

  // ── The zone battle (sim/battle.ts, client/battle-view.ts) ───────────────

  /** The battle as you may know it, looked up once a frame, and what can be pressed. */
  private field: BattleView | null = null;
  private fieldShown: BattleScreen | null = null;
  private fieldSaid = '';

  private showBattle(): void {
    const { me, world } = this;
    this.field = battleView(world, ME);
    const alone = ![...world.soldiers.values()].some(s => s !== me && !s.bot) && !this.net;
    const v = battleScreen(world, this.field, me, alone);
    this.payFor(this.field?.phase, v);
    const said = JSON.stringify(v);
    this.fieldShown = v;
    this.tally('battle', v?.phase === 'fight', v?.phase === 'over', v?.phase === 'over' && v.won);
    if (said === this.fieldSaid) return;
    if (v?.phase === 'over' && !this.fieldSaid.includes('"over"')) { this.bag.setOpen(false); this.letGo(); }
    this.fieldSaid = said;
    this.host.onBattle(v);
  }

  /** 4, 5 and 6 press the cards, 7, 8 and 9 give the orders. True when the key was one of them. */
  private battleKey(code: string): boolean {
    const v = this.fieldShown, n = Number(/^Digit([4-9])$/.exec(code)?.[1] ?? 0);
    if (!n || v?.phase !== 'fight') return false;
    const card = v.cards[n - 4], order = v.order && ORDERS[n - 7];
    if (card?.can) this.bagOp(card.op); else if (order) this.bagOp({ op: 'battle', do: 'order', order });
    return true;
  }

  /** What did it: a gun, something thrown, or one of your machines. */
  private how(e: Extract<WarEvent, { type: 'kill' }>): string {
    return this.host.t(!e.tool ? `warfare.gun.${e.weapon}` : e.tool in MACHINES ? `warfare.machine.${e.tool}` : e.tool in BUILDS ? `warfare.build.${e.tool}` : `warfare.item.${e.tool}`);
  }

  private battleNews(e: Extract<WarEvent, { type: 'battle' }>): void {
    const t = this.host.t, side = this.field?.side ?? sideIn(this.world, ME), big = (key: string, vars: Record<string, string> = {}, sub = '') => this.feedback.won(t(`warfare.battle.${key}`, vars), sub && t(`warfare.battle.${sub}`));
    if (e.what === 'start') big('start', {}, 'startSub');
    if (e.what === 'extra') big('extra', {}, 'extraSub');
    if (e.what === 'over' && e.side === side) sendHome('battle');
    if (e.what !== 'taken' || !e.zone) return;
    const z = zoneDef(this.world, e.zone), place = t(`warfare.zone.${e.zone}`), here = !!z && this.me.alive && Math.hypot(z.x - this.me.x, z.y - this.me.y) < z.radius;
    if (e.side === side && here) big('taken', { place: place[0].toUpperCase() + place.slice(1) }, this.field?.buildings.some(b => b.owner === ME) ? '' : 'takenSub');
    else this.tell(t(e.side === side ? 'warfare.battle.weTook' : `warfare.battle.${e.side}Took`, { place }));
  }

  private siegeNews(e: Extract<WarEvent, { type: 'siege' }>): void {
    const t = this.host.t, mine = e.who === ME, big = (key: string, vars: Record<string, string | number> = {}, sub = '') => this.feedback.won(t(`warfare.siege.${key}`, vars), sub && t(`warfare.siege.${sub}`));
    if (e.what === 'first') { if (mine) big('youFirst', {}, this.host.touch ? 'biteTouch' : 'bite'); else this.tell(t(this.me.risen ? 'warfare.siege.firstToo' : 'warfare.siege.first', { name: e.name ?? '?' })); }
    else if (e.what === 'turned') { if (!mine) this.tell(t(e.n === 1 ? 'warfare.siege.turned1' : 'warfare.siege.turned', { name: e.name ?? '?', n: e.n })); }
    else if (e.what === 'wave') { big('wave', { n: e.n }, NEW_DEAD[e.n] ?? ''); this.shake = Math.max(this.shake, SHAKE_PX * 0.4); }
    else if (e.what === 'over') { if (e.win === (this.me.risen ? 'dead' : 'humans')) sendHome('night'); }
    else if (e.what === 'last') { if (mine) big('youLast', {}, 'youLastSub'); else this.tell(t('warfare.siege.last', { name: e.name ?? '?' })); }
  }

  /** The Anvil and the secret (sim/anvil.ts, sim/secret.ts): the big steps in gold for the living, the rest in one line. */
  private secretSaid(e: Extract<WarEvent, { type: 'secret' }>): void {
    const said = secretNews(e, ME, this.host.t, this.me.guns[this.me.active].id);
    if (!said) return;
    if (said.sub === undefined || !this.me.alive || this.me.risen) this.tell(said.text);
    else this.feedback.won(said.text, said.sub);
    if (e.what === 'came' || e.what === 'laid') this.shake = Math.max(this.shake, SHAKE_PX);
  }

  /** Your Ash over the rounds, out of what the next level of this gun costs, and a mark for each level it has. */
  private drawAsh(x: number, y: number, align: 'left' | 'right'): void {
    if (!this.world.siege) return;
    const g = this.ctx, cost = nextCost(this.world, this.me), ash = ashOf(this.world, ME), k = levelInHand(this.world, this.me);
    const line = cost === null ? String(ash) : `${ash} / ${cost}`, color = cost !== null && ash >= cost ? '#ffcf5a' : '#e0a066';
    g.font = '600 14px Alegreya, Georgia, "Times New Roman", serif';
    const w = g.measureText(line).width, left = align === 'left' ? x : x - w - 16 - k * 9;
    flame(g, left + 5, y - 5, 6);
    text(g, line, left + 15, y, 14, color, 'left');
    for (let i = 0; i < k; i++) {
      const cx = left + 24 + w + i * 9;
      g.fillStyle = '#ff9a3a'; g.strokeStyle = '#1a0a02'; g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(cx, y - 10); g.lineTo(cx + 4, y - 5); g.lineTo(cx, y); g.lineTo(cx - 4, y - 5); g.closePath(); g.stroke(); g.fill();
    }
  }

  /** At the Anvil: what the next level costs. At a dark lantern: light it. The order is sim/world.ts's: they take the key before any loot. */
  private drawAnvilHint(): boolean {
    const me = this.me, w = this.world, t = this.host.t;
    if (!w.siege) return false;
    const at = atAnvil(w, me) && anvilAt(w);
    if (at) {
      const cost = nextCost(w, me), ash = ashOf(w, me.id);
      if (cost === null) this.prompt(at.x, at.y, 1.5, 'E', t('warfare.anvil.top'), { off: true });
      else if (ash < cost) { if (this.round?.phase === 'night' && !this.feedback.saying) this.prompt(at.x, at.y, 1.5, 'E', t('warfare.anvil.short', { n: cost - ash }), { off: true }); }
      else this.prompt(at.x, at.y, 1.5, 'E', t('warfare.anvil.use', { k: levelInHand(w, me) + 1, n: cost }));
      return true;
    }
    const lamp = lanternHere(w, me);
    if (lamp) this.prompt(lamp.x, lamp.y, 1.6, 'E', t('warfare.secret.light'));
    return !!lamp;
  }

  /** For the living: the boss, the hungry Anvil, or the Anvil when you can pay for the next level. */
  private anvilWay(): Pointer[] {
    const v = this.round, me = this.me, w = this.world, t = this.host.t;
    if (!v || v.phase === 'over' || !v.anvil) return [];
    const m = (x: number, y: number) => metres(Math.hypot(x - me.x, y - me.y));
    const boss = v.secret?.boss, [x, y] = v.anvil;
    if (boss) return [{ x: boss[0], y: boss[1], color: '255, 138, 42', label: t('warfare.secret.wayBoss', { m: m(...boss) }) }];
    if (v.secret?.stage === 1 && v.secret.fed < v.secret.need) return [{ x, y, color: '255, 138, 42', label: t('warfare.secret.wayFeed', { k: v.secret.fed, n: v.secret.need, m: m(x, y) }) }];
    const cost = nextCost(w, me);
    return cost !== null && ashOf(w, me.id) >= cost && !atAnvil(w, me) ? [{ x, y, color: '255, 206, 96', label: t('warfare.anvil.way', { m: m(x, y) }) }] : [];
  }

  /** Over the hungry Anvil itself: how much it has had. */
  private drawHunger(): void {
    const s = this.round?.secret, a = this.round?.anvil;
    if (!s || !a || s.stage !== 1 || !this.onScreen(a[0], a[1])) return;
    const p = this.view.toScreen(a[0], a[1], 1.9);
    this.tag(this.host.t('warfare.secret.fed', { k: s.fed, n: s.need }), p.x, p.y - 8, '#ffb35a');
    this.bar(p.x, p.y, 64, s.need ? s.fed / s.need : 0, '#ff8a2a');
  }

  /** The last human is given away to everyone else. */
  private lastHuman(): Pointer[] {
    const last = this.round?.last, me = this.me;
    if (!last || last.id === ME) return [];
    const [x, y] = last.at;
    return [{ x, y, color: '255, 206, 96', label: this.host.t('warfare.siege.way', { name: last.name, m: metres(Math.hypot(x - me.x, y - me.y)) }) }];
  }

  // ── The Raid (sim/raid.ts, client/raid-view.ts) ──────────────────────────

  /** Your raid as you may know it, looked up once a frame. */
  private trip: RaidView | null = null;
  private tripWas: RaidPhase = 'ready';
  private tripSaid = '';
  /** The big lines in the middle: going in, and the filter running out. */
  private tripLine: { text: string; sub: string; age: number } | null = null;

  private showRaid(): void {
    const { me, net, world } = this, away = net && (net.status !== 'online' || !world.raid!.told);
    this.trip = raidView(world, ME);
    const now = this.trip?.phase ?? 'ready';
    if (net) markInside(now === 'in');
    if (now !== this.tripWas) {
      this.letGo();
      this.bag.setOpen(false);
      if (now === 'in') {
        // A clean start: nothing from the raid before is still on the screen, and the view does not fly across the city.
        this.feedback.clear(); this.gains = []; this.hitArcs = []; this.killLine = null; this.nextLines.length = 0;
        this.camX = me.x; this.camY = me.y;
        this.view.jump();
      } else if (this.tripWas === 'in') { this.tripLine = null; this.save(); keepWord(this.trip); if (now === 'home') countDone('raid'); }
      this.tripWas = now;
    }
    const v: RaidScreen | null = now !== 'in' && away ? { phase: 'wait', text: this.host.t(`warfare.net.${net.loss ?? (net.status === 'online' ? 'connecting' : net.status)}`, { s: net.waited }) } : raidScreen(this.trip, me);
    const said = JSON.stringify(v);
    if (said === this.tripSaid) return;
    this.tripSaid = said;
    this.host.onRaid(v);
  }

  /** Not in there: only the choice or the result is on the screen. */
  private get atGate(): boolean { return !!this.world.raid && (this.trip?.phase !== 'in' || !this.me.alive); }

  private raidNews(e: Extract<WarEvent, { type: 'raid' }>): void {
    const t = this.host.t;
    if (e.who !== ME) { if (e.what === 'home' || e.what === 'lost') this.tell(t(e.what === 'home' ? 'warfare.raid.gotOut' : 'warfare.raid.fell', { name: e.name })); return; }
    if (e.what === 'home') sendHome('raid');
    if (e.what === 'in') this.tripLine = { text: t('warfare.raid.in'), sub: t('warfare.raid.inSub'), age: 0 };
    else if (e.what === 'late') { this.tripLine = { text: t('warfare.raid.late'), sub: t('warfare.raid.lateSub'), age: 0 }; this.shake = Math.max(this.shake, SHAKE_PX * 0.4); }
  }

  /** The count in a way out, or the big lines, above your soldier. */
  private drawRaid(): void {
    const at = this.trip?.outAt, big = this.tripLine, t = this.host.t;
    if (big && (big.age += this.lastFrameDt) > RAID_LINE_S) this.tripLine = null;
    if ((at || big) && (this.host.touch || this.h < 480)) this.feedback.hush(); // a small screen has one place for big lines
    if (at) this.drawBig(t('warfare.raid.hold', { s: Math.max(1, Math.ceil(at - this.world.time)) }), t('warfare.raid.holdSub'), '#9be36a', 1);
    else if (big) this.drawBig(big.text, big.sub, this.trip && this.trip.until - this.world.time < RAID.warnS ? '#ff6a4a' : '#ffcf5a', Math.min(1, (RAID_LINE_S - big.age) / 0.5));
  }

  private drawBig(title: string, sub: string, color: string, alpha: number): void {
    const g = this.ctx, small = this.h < 480, tall = this.w < this.h, x = this.w / 2;
    // Between the buttons of a phone: under Chat and beside Use upright, between the two rows on its side.
    const y = tall ? Math.max(218, this.h * 0.3) : small ? this.h * 0.33 : this.h * 0.26, room = this.w - (tall ? 32 : small && this.host.touch ? 420 : 330);
    const put = (s: string, px: number, dy: number, c: string, room: number) => {
      do g.font = `700 ${px}px Cinzel, Georgia, "Times New Roman", serif`; while (g.measureText(s).width > room && --px > 13);
      g.lineWidth = px > 20 ? 6 : 4; g.strokeStyle = 'rgba(8,4,3,0.85)';
      g.strokeText(s, x, y + dy); g.fillStyle = c; g.fillText(s, x, y + dy);
    };
    g.save();
    g.globalAlpha = Math.max(0, alpha); g.textAlign = 'center'; g.lineJoin = 'round';
    put(title, small || tall ? 28 : 42, 0, color, room);
    put(sub, small || tall ? 14 : 18, small || tall ? 21 : 29, '#f0e2c2', tall ? this.w - 124 : room);
    g.restore();
  }

  /** The two ways out, the nearer one first; then a friend who is off the screen. */
  private raidWays(): Pointer[] {
    if (!this.trip || this.trip.outAt) return [];
    const me = this.me, out = waysOut(this.trip, me, metres, this.host.t);
    if (this.tripLine) return out.slice(0, 1).map(p => ({ ...p, label: '' })); // the big lines need the room
    const mate = this.social.party()?.members.find(q => !q.me && q.alive && metres(Math.hypot(q.x - me.x, q.y - me.y)) > MATE_FAR_M);
    if (mate) out.push({ x: mate.x, y: mate.y, color: '95, 212, 196', label: this.host.t('warfare.way.prey', { name: mate.name, m: metres(Math.hypot(mate.x - me.x, mate.y - me.y)) }) });
    return out;
  }

  /** Every kill the gun in your hands has made, whoever held it. */
  private gunKills(): number {
    const g = this.me.risen || beastOn(this.me) ? null : gunRecord(this.world.armory, this.me.guns[this.me.active].serial);
    return g ? Object.values(g.kills).reduce((sum, k) => sum + (k ?? 0), 0) : 0;
  }

  /** What happens to a price, when it is yours to know: your own head, your posters, your hunt, and the Judge's calls. */
  private bountyNews(e: Extract<WarEvent, { type: 'bounty' }>): void {
    const n = e.pay.toLocaleString(), name = e.name, by = e.byName ?? '';
    if (e.what === 'posted') {
      if (e.target === ME) this.say('warfare.bounty.news.onYou', { by, n });
      else if (!e.by) this.say('warfare.bounty.news.judge', { name, n });
    } else if (e.what === 'streak') { if (e.target === ME) this.say('warfare.bounty.news.streak', { n }); }
    else if (e.what === 'down') { if (e.by === ME) this.say(this.host.touch ? 'warfare.bounty.news.downTouch' : 'warfare.bounty.news.down', { name, n }); }
    else if (e.what === 'taken') { if (e.target === ME) this.say('warfare.bounty.news.lost', { by }); }
    else if (e.what === 'paid') {
      if (e.by === ME) this.say('warfare.bounty.news.paid', { name, n });
      else if (e.posters?.includes(ME)) this.say('warfare.bounty.news.claimed', { name, by });
      else if (e.target === ME) this.say('warfare.bounty.news.sold', { by, n });
    } else if (e.what === 'escaped') { if (e.target === ME) this.say(e.pay ? 'warfare.bounty.news.escaped' : 'warfare.bounty.news.free', { n }); }
    if (e.target === this.hunting && e.what === 'paid') this.hunting = null;
    this.wantedAt = -1;
  }

  /** One line under the notice, and in the chat log so it can be read again. */
  private say(key: string, vars: Record<string, string | number> = {}): void {
    this.tell(this.host.t(key, vars));
    this.social.sys(key, vars);
  }

  /** Twice a second: who is wanted, for the arrow, the tags, the map and the board by the Judge. */
  private readBounties(): void {
    if (!this.war || this.world.raid) return;
    const now = this.world.time;
    if (now - this.wantedAt < 0.5 && now >= this.wantedAt) return;
    this.wantedAt = now;
    this.wanted = wantedList(this.world, this.me);
    if (this.hunting && !this.wanted.some(p => p.id === this.hunting)) this.hunting = null;
    this.view.bounties(this.world, this.wanted, this.host.t);
    const top = !!this.world.bounties.marks.get(ME)?.gun;
    if (top && !this.wasMostWanted) this.say('warfare.bounty.news.mostWanted');
    this.wasMostWanted = top;
  }

  /** One line under the notice, held long enough to read. */
  private tell(line: string): void {
    const next = { text: line, age: 0, life: NEWS_LINE_S };
    // Opening a crate can finish a challenge in the same breath: the second line waits for the first.
    if (this.killLine?.life === NEWS_LINE_S) this.nextLines.push(next); else this.killLine = next;
  }

  private goal(id: string): string {
    return this.host.t(`warfare.today.goal.${id}`, { n: challengesOn(Math.floor(this.world.time / 86400)).find(c => c.id === id)?.need ?? 0 });
  }

  /** The points: yours go up, are attacked or lost. Other people's banners are on the map, not in your ear. */
  private pointNews(e: Extract<WarEvent, { type: 'territory' }>): void {
    const i = TERRITORIES.findIndex(d => d.id === e.site);
    if (e.what === 'pay') { if (e.who === ME) this.gain('scrap', e.n ?? 0, true); return; }
    if (i < 0) return;
    const place = this.host.t(`warfare.point.${e.site}`), name = e.byName ?? '?', w = this.world;
    if (e.what === 'taken') {
      const mine = holdsIt(w, w.territory.holds[i], ME);
      if (mine) this.tell(this.host.t('warfare.point.yours', { place, n: payOf(TERRITORIES[i]) })); // the notice above says it too: not a third time in the chat
      if (this.going === e.site && mine) this.going = null;
    } else {
      this.say(`warfare.point.${e.what}`, { place, name });
      this.alarm = e.what === 'attack' ? { site: e.site, until: w.time + TERRITORY.warnEvery } : null;
    }
  }

  /** A horde: which side it comes from, and what beating it was. */
  private hordeNews(e: Extract<WarEvent, { type: 'horde' }>): void {
    if (e.what === 'beaten') { if (e.who === ME) this.feedback.won(this.host.t('warfare.horde.beaten'), this.host.t('warfare.horde.loot')); return; }
    this.tell(this.host.t('warfare.horde.coming', { n: e.n }));
    this.hitArcs.push({ a: Math.atan2(e.y - this.me.y, e.x - this.me.x), age: 0, wide: true });
    this.shake = Math.max(this.shake, SHAKE_PX * 0.4);
  }

  /** A supply drop told in one line: called, landed, opened, and how the chase ended. */
  private supplyNews(e: Extract<WarEvent, { type: 'supply' }>): void {
    const t = this.host.t, mine = e.by === ME;
    if (e.what === 'opened') {
      this.view.addBurst(e.x, e.y);
      this.tell(mine ? t('warfare.supply.yours', { what: t(`warfare.item.${e.got?.[0]}`) }) : t('warfare.supply.opened', { name: e.byName ?? '?' }));
    } else if (e.what === 'lost' || e.what === 'kept') this.tell(t(`warfare.supply.${e.what}${mine ? 'You' : ''}`, { name: e.byName ?? '?' }));
    else if (e.what !== 'inbound') this.tell(t(`warfare.supply.${e.what}`)); // the notice counts it in
  }

  /** The Zombie King: up, down (and to whom), or gone with the night; his attacks go to the ground and shake it. */
  private kingNews(e: Extract<WarEvent, { type: 'king' }>): void {
    const t = this.host.t;
    this.view.king.event(e);
    if (e.what === 'slain') {
      this.view.addBurst(e.x, e.y);
      if (e.by === ME) this.say('warfare.king.yours', { what: t(`warfare.item.${e.got?.[0]}`) });
      else if (e.by) this.say('warfare.king.slain', { name: e.byName ?? '?' });
      else this.say('warfare.king.fell');
    } else if (e.what === 'rose' || e.what === 'gone') this.say(`warfare.king.${e.what}`);
    if (e.what === 'slam') this.kingLands = { at: e.lands!, x: e.x, y: e.y };
    if (e.what === 'rose' || e.what === 'stun' || e.what === 'slain') this.quake(e, 0.7);
  }
  /** The melted plant's Foreman: back on his feet, about to vent, or down and to whom. */
  private foremanNews(e: Extract<WarEvent, { type: 'foreman' }>): void {
    this.view.melt.event(e);
    if (e.what === 'vent') { this.ventLands = { at: e.lands!, x: e.x, y: e.y }; return; }
    if (e.what === 'rose') { this.say('warfare.foreman.rose'); return; }
    this.ventLands = null;
    this.view.addBurst(e.x, e.y);
    if (e.by === ME) this.say('warfare.foreman.yours', { what: this.host.t(`warfare.item.${e.got?.[0]}`) });
    else if (e.by) this.say('warfare.foreman.slain', { name: e.byName ?? '?' });
  }
  private ventLands: { at: number; x: number; y: number } | null = null;
  private kingLands: { at: number; x: number; y: number } | null = null;
  private quake(at: { x: number; y: number }, k: number): void {
    this.shake = Math.max(this.shake, SHAKE_PX * k * (1 - Math.hypot(at.x - this.me.x, at.y - this.me.y) / (14 * TILE)));
  }

  /** A new sky says once what it changes. */
  private skySaid: Sky | null = null;
  private skyNews(): void {
    const { sky, k } = weatherNow(this.world);
    if (this.skySaid === sky) return;
    // It is told as it sets in; a clear sky needs no telling when you arrive under one.
    if (sky !== 'clear' && k < 0.3) return;
    if (sky !== 'clear' || this.skySaid) this.tell(this.host.t(`warfare.sky.${sky}`));
    this.skySaid = sky;
  }

  /** New ledger rows about you: what the guide waits for, and how a life ended. */
  private readLedger(): void {
    const rows = this.world.ledger.pending;
    let i = rows.length;
    while (i > 0 && rows[i - 1].seq > this.seq) i--;
    for (; i < rows.length; i++) {
      const r = rows[i];
      this.seq = r.seq;
      if (r.actor !== ME) continue;
      if (r.kind === 'pickup') { this.gain(r.name!, r.n ?? 1); this.sound.find(itemDef(r.name!)?.rarity ?? 'common'); }
      else if (r.kind === 'bank') this.gain('scrap', r.n ?? 0, true);
      if (r.kind === 'kill' || r.kind === 'zombieKill') { this.news.killed = true; sendHome(r.kind === 'kill' ? 'soldier' : 'dead'); }
      else if (r.kind === 'search' || r.kind === 'pickup') this.news.looted = true;
      else if (r.kind === 'death') {
        const by = r.target ? this.world.soldiers.get(r.target) : undefined;
        this.feedback.hush();
        this.recap = {
          by: r.zombieType ? null : this.me.killedBy, weapon: r.zombieType ? null : r.weapon ?? r.name ?? null, own: r.target === ME,
          distM: r.dist ? metres(r.dist) : by ? metres(Math.hypot(by.x - r.x, by.y - r.y)) : 0, kills: this.me.kills, dead: this.me.zombieKills, level: levelOf(this.me),
          livedS: r.t - this.lifeStart, dropped: this.myBag()?.items.length ?? 0, at: r.t,
        };
        this.save(); // a death stands, page closed or not
      }
    }
  }

  /** The bag you dropped when you last died, while it still lies there. */
  private myBag() {
    let mine = null;
    for (const p of this.world.loot.piles) if (p.of === ME) mine = p;
    return mine;
  }

  /** Say what you just picked up or banked; the same thing twice in a moment is one line that counts up. */
  private gain(id: string, n: number, banked = false): void {
    const same = this.gains.find(g => g.id === id && g.banked === banked);
    if (same) { same.n += n; same.age = Math.min(same.age, 0.3); }
    else this.gains.push({ id, n, banked, age: 0 });
    if (this.gains.length > 5) this.gains.shift();
  }

  /** Pickups rise off your soldier in their rarity colour and fade, D2R-style: no panel, gone in a moment. */
  private drawGains(): void {
    const g = this.ctx, p = this.view.toScreen(this.me.x, this.me.y, 1.9);
    this.gains.forEach((k, i) => {
      const name = this.host.t(`warfare.item.${k.id}`);
      g.save();
      g.globalAlpha = Math.min(1, (GAIN_S - k.age) / 0.5);
      text(g, k.banked ? this.host.t('warfare.loot.banked', { n: k.n }) : k.n > 1 ? `+${k.n} ${name}` : `+ ${name}`,
        p.x, p.y - (this.gains.length - 1 - i) * 17 - k.age * 7, 13, RARITY_COLOR[itemDef(k.id)?.rarity ?? 'common'], 'center');
      g.restore();
    });
  }

  private ageEffects(dt: number): void {
    this.gains = this.gains.filter(g => (g.age += dt) < GAIN_S);
    if (this.killLine && (this.killLine.age += dt) >= this.killLine.life) this.killLine = this.nextLines.shift() ?? null;
  }

  // ── View ─────────────────────────────────────────────────────────────────

  private resize(): void {
    this.dpr = Math.min(2, window.devicePixelRatio || 1); // like the world under it: a third pixel costs twice as much and shows nothing
    this.w = this.canvas.clientWidth || window.innerWidth;
    this.h = this.canvas.clientHeight || window.innerHeight;
    this.canvas.width = Math.round(this.w * this.dpr);
    this.canvas.height = Math.round(this.h * this.dpr);
    this.view.resize(this.w, this.h, this.dpr);
  }

  private onScreen(x: number, y: number): boolean {
    const p = this.view.toScreen(x, y);
    return p.x > -80 && p.y > -80 && p.x < this.w + 80 && p.y < this.h + 80;
  }

  private sees(x: number, y: number, head?: number, lit?: boolean): boolean {
    if (this.watching) return true; // only what the picture holds is there
    if (this.pit) return inPit(x, y); // lit from end to end, and nothing else is on the screen
    return !this.me.alive || canSee(this.world, this.me, x, y, head, lit);
  }

  /**
   * Sight (owner, 2026-12-18): dark everywhere except the cone you face and a small circle round you (by day
   * only a light veil, 2026-12-19),
   * with walls casting the cone's shadows. Drawn as a mask over the 3D view.
   */
  /** Blinded: white, then the world comes back through it. Asked for less motion, the screen goes dark instead of bright. */
  private drawBlind(): void {
    const left = (this.me.blindUntil ?? 0) - this.world.time + BLIND_FADE_S;
    if (!this.me.alive || left <= 0) return;
    const a = Math.min(1, left / (BLIND_FADE_S * 1.6));
    this.ctx.fillStyle = this.calm.matches ? `rgba(12,11,10,${a * 0.9})` : `rgba(244,240,230,${a * 0.96})`;
    this.ctx.fillRect(0, 0, this.w, this.h);
  }
  private readonly calm = matchMedia('(prefers-reduced-motion: reduce)');

  private drawDarkness(): void {
    if (this.pit) { this.drawPitEdge(); return; }
    if (!this.me.alive) return;
    const m = this.mask;
    // Painted small and stretched: its edges are soft anyway, and a full-size mask was the HUD's biggest cost.
    const mw = Math.ceil(this.w * MASK_SCALE), mh = Math.ceil(this.h * MASK_SCALE);
    if (m.width !== mw || m.height !== mh) { m.width = mw; m.height = mh; }
    const g = m.getContext('2d')!;
    g.setTransform(MASK_SCALE, 0, 0, MASK_SCALE, 0, 0);
    g.globalCompositeOperation = 'source-over';
    g.clearRect(0, 0, this.w, this.h);
    // Outside your sight the city is still there, dim and cold at night, under a light veil by day (owner,
    // 2026-12-19: "everything lit up, I just can't see the enemies"). Who is there is what you can't see:
    // soldiers and the undead outside the cone are not drawn, and online are not even sent.
    const day = clockAt(this.world.time).daylight;
    g.fillStyle = `rgba(${Math.round(4 + 12 * day)},${Math.round(6 + 8 * day)},${Math.round(14 - 3 * day)},${VEIL.night + (VEIL.day - VEIL.night) * day})`;
    g.fillRect(0, 0, this.w, this.h);
    g.globalCompositeOperation = 'destination-out';
    g.fillStyle = '#000';
    // The cone: each ray pushed a little into what stopped it, so the wall face you look at is lit.
    const fan = visionFan(this.world, this.me);
    g.beginPath();
    const o = this.view.toScreen(this.me.x, this.me.y);
    g.moveTo(o.x, o.y);
    for (const p of fan) {
      const dx = p.x - this.me.x, dy = p.y - this.me.y, d = Math.hypot(dx, dy) || 1;
      const q = this.view.toScreen(p.x + (dx / d) * 22, p.y + (dy / d) * 22);
      g.lineTo(q.x, q.y);
    }
    g.closePath();
    g.fill();
    // The awareness circle (an ellipse on screen), and a soft lift above your head so you are never cut.
    g.beginPath();
    for (let i = 0; i <= 28; i++) {
      const a = (i / 28) * Math.PI * 2;
      const q = this.view.toScreen(this.me.x + Math.cos(a) * AWARENESS, this.me.y + Math.sin(a) * AWARENESS);
      if (i === 0) g.moveTo(q.x, q.y); else g.lineTo(q.x, q.y);
    }
    g.fill();
    const head = this.view.toScreen(this.me.x, this.me.y, 1.4);
    g.beginPath(); g.ellipse(head.x, head.y + 10, 26, 44, 0, 0, Math.PI * 2); g.fill();
    // The cone is cut along the ground, which would leave whoever stands at its far edge without a head. A body that
    // is drawn at all is in sight, so its whole outline comes out of the dark; so does what a shot lights up.
    for (const b of this.view.lit()) {
      if (b.from && !this.sees(b.from.x, b.from.y)) continue; // a flash you cannot see lights nothing for you
      g.save();
      g.translate(b.x, b.y); g.scale(b.w, b.h);
      const soft = g.createRadialGradient(0, 0, 0, 0, 0, 1);
      soft.addColorStop(0, `rgba(0,0,0,${b.k})`); soft.addColorStop(0.55, `rgba(0,0,0,${b.k * 0.85})`); soft.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = soft; g.fillRect(-1, -1, 2, 2);
      g.restore();
    }
    // Inside a safe zone there is no cone: the whole zone is open to you (owner, 2026-12-18).
    if (this.me.inSafe) {
      const base = this.world.battle && safeBase(this.world.map, this.me.x, this.me.y), inHavenNow = Math.hypot(this.me.x - MAP_PX / 2, this.me.y - MAP_PX / 2) < HAVEN_RADIUS;
      const o = OUTPOSTS[activeOutpost(this.world.time).index];
      const { x: cx, y: cy } = base || (inHavenNow ? { x: MAP_PX / 2, y: MAP_PX / 2 } : o);
      const r = (base ? base.radius : inHavenNow ? HAVEN_RADIUS : OUTPOST_RADIUS) + TILE * 0.6;
      g.beginPath();
      for (let i = 0; i <= 48; i++) {
        const a = (i / 48) * Math.PI * 2;
        const q = this.view.toScreen(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
        if (i === 0) g.moveTo(q.x, q.y); else g.lineTo(q.x, q.y);
      }
      g.fill();
    }
    g.globalCompositeOperation = 'source-over';
    const hud = this.ctx;
    hud.save();
    // Lightning: for half a second there is no dark to hide in.
    if (litByBolt(this.world)) hud.globalAlpha = 1 - 0.85 * Math.min(1, boltLight(this.world) * 2);
    hud.imageSmoothingQuality = 'medium';
    if (this.host.touch) hud.drawImage(m, 0, 0, this.w, this.h);
    else {
      // The soft edge, blurred at mask size too.
      const s = this.soft;
      if (s.width !== mw || s.height !== mh) { s.width = mw; s.height = mh; }
      const b = s.getContext('2d')!;
      b.globalCompositeOperation = 'copy';
      b.filter = `blur(${14 * MASK_SCALE}px)`;
      b.drawImage(m, 0, 0);
      hud.drawImage(s, 0, 0, this.w, this.h);
    }
    hud.restore();
    this.drawFog(day);
  }

  /** The Arena at night is a lit room in a dark street: everything outside its walls falls away. */
  private drawPitEdge(): void {
    const g = this.ctx, at = (x: number, y: number, h = 0) => this.view.toScreen((PIT.x + x) * TILE, (PIT.y + y) * TILE, h), n = PIT.size;
    const pts = [at(0, n), at(0, n, 1.35), at(0, 0, 1.35), at(n, 0, 1.35), at(n, 0), at(n, n)];
    g.save();
    g.fillStyle = `rgba(4,3,4,${0.8 - 0.3 * clockAt(this.world.time).daylight})`;
    g.beginPath();
    g.rect(0, 0, this.w, this.h);
    pts.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
    g.closePath();
    g.fill('evenodd');
    g.restore();
  }

  /** Fog closes in round you: clear at your feet, a grey wall where your sight ends (sim/weather.ts). Thermal looks through it. */
  private drawFog(day: number): void {
    const now = weatherNow(this.world);
    if (now.sky !== 'fog' || gogglesOn(this.world, this.me) === 'thermal') return;
    const g = this.ctx, r = skySight(this.world), { x, y } = this.me, o = this.view.toScreen(x, y);
    // A circle on the ground is an ellipse on the screen: wide along one diagonal, flat along the other.
    const d = r * Math.SQRT1_2, wide = Math.abs(this.view.toScreen(x + d, y - d).x - o.x), flat = Math.abs(this.view.toScreen(x + d, y + d).y - o.y);
    const c = `${Math.round(17 + 82 * day)},${Math.round(19 + 82 * day)},${Math.round(23 + 77 * day)}`, thick = now.k * (this.me.inSafe ? 0.35 : 0.94);
    g.save();
    g.translate(o.x, o.y);
    g.scale(wide, flat);
    const fog = g.createRadialGradient(0, 0, 0, 0, 0, 1);
    for (const [at, a] of [[0, 0.06], [0.35, 0.18], [0.6, 0.42], [0.8, 0.72], [1, 0.96]]) fog.addColorStop(at, `rgba(${c},${a * thick})`);
    g.fillStyle = fog;
    g.fillRect(-this.w * 2 / wide, -this.h * 2 / flat, this.w * 4 / wide, this.h * 4 / flat);
    g.restore();
  }

  /** Lights on guns: a laser's red thread to the first thing on its line, and the glare of someone else's torch. */
  private drawGunLights(): void {
    const g = this.ctx;
    for (const s of this.world.soldiers.values()) {
      if (!s.alive || s.risen || s.beast?.on || s.inSafe || this.pit) continue;
      const { laser, light } = handStats(this.world, s);
      if (!laser && !light) continue;
      const lit = light && torchLit(this.world, s);
      if (s.id !== ME && !(this.onScreen(s.x, s.y) && this.sees(s.x, s.y, headOf(s), lit))) continue;
      const h = STANCES[s.stance].eye * 1.05;
      if (lit && s.id !== ME) {
        const p = this.view.toScreen(s.x + Math.cos(s.aim) * 16, s.y + Math.sin(s.aim) * 16, h);
        const glare = g.createRadialGradient(p.x, p.y, 0, p.x, p.y, 34);
        glare.addColorStop(0, 'rgba(255,250,230,0.95)'); glare.addColorStop(0.15, 'rgba(255,225,170,0.55)'); glare.addColorStop(1, 'rgba(255,200,120,0)');
        g.fillStyle = glare; g.fillRect(p.x - 34, p.y - 34, 68, 68);
      }
      if (!laser) continue;
      const end = aimEnd(this.world, s);
      const a = this.view.toScreen(s.x + Math.cos(s.aim) * 20, s.y + Math.sin(s.aim) * 20, h), b = this.view.toScreen(end.x, end.y, h);
      g.save();
      g.globalCompositeOperation = 'lighter';
      const line = g.createLinearGradient(a.x, a.y, b.x, b.y);
      line.addColorStop(0, 'rgba(255,40,30,0.75)'); line.addColorStop(1, 'rgba(255,40,30,0.3)');
      g.strokeStyle = line; g.lineWidth = 1.4;
      g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke();
      const dot = g.createRadialGradient(b.x, b.y, 0, b.x, b.y, 7);
      dot.addColorStop(0, 'rgba(255,170,150,1)'); dot.addColorStop(0.3, 'rgba(255,50,35,0.9)'); dot.addColorStop(1, 'rgba(255,30,20,0)');
      g.fillStyle = dot; g.fillRect(b.x - 7, b.y - 7, 14, 14);
      g.restore();
    }
  }

  /** Thermal goggles: every body you can see burns, the living white-hot and the dead a dull ember. */
  private drawHeat(): void {
    if (gogglesOn(this.world, this.me) !== 'thermal') return;
    const g = this.ctx;
    const glow = (x: number, y: number, core: string, rim: string) => {
      const p = this.view.toScreen(x, y, 0.8);
      g.save();
      g.globalCompositeOperation = 'lighter';
      g.translate(p.x, p.y); g.scale(0.62, 1);
      const r = g.createRadialGradient(0, 0, 0, 0, 0, 46);
      r.addColorStop(0, core); r.addColorStop(0.45, rim); r.addColorStop(1, 'rgba(120,20,0,0)');
      g.fillStyle = r; g.fillRect(-46, -46, 92, 92);
      g.restore();
    };
    for (const z of this.world.zombies) if (this.onScreen(z.x, z.y) && this.sees(z.x, z.y)) glow(z.x, z.y, 'rgba(255,120,30,0.8)', 'rgba(210,50,10,0.45)');
    for (const s of this.world.soldiers.values()) {
      if (s.id === ME || !s.alive || !this.onScreen(s.x, s.y) || !this.sees(s.x, s.y, headOf(s))) continue;
      if (s.risen) glow(s.x, s.y, 'rgba(255,120,30,0.8)', 'rgba(210,50,10,0.45)');
      else glow(s.x, s.y, 'rgba(255,250,225,0.95)', 'rgba(255,170,50,0.6)');
    }
  }

  /** Names and health over the other soldiers, health over hurt Walkers. */
  private drawTags(): void {
    const g = this.ctx;
    for (const z of this.world.zombies) {
      if (BOSSES.has(z.kind)) { this.bossBar(z); continue; }
      if (z.hp >= z.maxHp || !this.onScreen(z.x, z.y) || !this.sees(z.x, z.y)) continue;
      const steel = isMachine(z) ? MACHINE_BAR[z.kind] : null, p = this.view.toScreen(z.x, z.y, steel?.up ?? 1.45);
      this.bar(p.x, p.y, steel?.wide ?? 26, z.hp / z.maxHp, this.world.battle && ownCrowd(this.world, this.me, z) ? '#3fb8a8' : steel ? MACHINE_BAR_COLOR : '#7c9a5a');
    }
    this.tagHits = [];
    this.refreshKeepOut();
    this.tagBoxes = [...this.keepOut];
    if (this.feedback.box) this.tagBoxes.push(this.feedback.box);
    if (!this.me.alive) {
      // The death lines (drawRecap) own the middle of the screen: plates there drop below them.
      const small = this.h < 480, top = this.h * (small ? 0.3 : 0.34) - (small ? 26 : 40), half = Math.min(this.w / 2 - 16, 340);
      this.tagBoxes.push({ x0: this.w / 2 - half, y0: top, x1: this.w / 2 + half, y1: top + (small ? 24 : 38) + 6 + (this.w < 480 ? 6 : 4) * (small ? 19 : 24), out: true });
    }
    const party = this.social.party();
    const mates = new Set(party?.members.filter(m => !m.me).map(m => m.id));
    // In a safe zone a tag can be clicked to invite. Only the tag under the pointer says so (D2R shows a
    // name and nothing else); the chat hint already tells players how to invite.
    const pit = this.pit;
    if (pit) { this.drawFighters(); return; }
    const canInvite = this.war && this.me.alive && this.me.inSafe && this.social.size() < PARTY_MAX;
    for (const s of this.world.soldiers.values()) {
      if (s.id === ME || !s.alive || mates.has(s.id) || !this.onScreen(s.x, s.y) || !this.sees(s.x, s.y, headOf(s), torchLit(this.world, s))) continue;
      const p = this.view.toScreen(s.x, s.y, 1.6);
      this.bar(p.x, p.y, 30, Math.min(1, s.hp / (!s.risen ? SOLDIER_HP : this.world.battle ? hiveHp(this.world, s.id) : this.world.siege ? SIEGE.hp : SOLDIER_HP)), !this.war && this.friend(s.id) ? '#3fb8a8' : '#b8322a');
      if (s.beast?.on) this.bar(p.x, p.y + 5, 30, s.beast.on.hp / s.beast.on.max, BEAST_COLOR);
      const price = this.wanted.find(q => q.id === s.id);
      if (!this.war) { this.tag(s.name, p.x, p.y - 5, this.friend(s.id) ? '#5fd4c4' : '#e0c38a'); continue; }
      const box = price ? this.tag(`${s.name} · ${price.pay.toLocaleString()}`, p.x, p.y - 5, `rgb(${MARK_COLOR[price.sack ? 'head' : price.gun ? 'gun' : 'poster']})`) : this.tag(s.name, p.x, p.y - 5, '#e0c38a');
      if (canInvite) {
        this.tagHits.push({ id: s.id, x0: box.x0 - 6, y0: box.y0 - 14, x1: box.x1 + 6, y1: p.y + 10 });
        const hover = !this.host.touch && this.mouseX >= box.x0 - 6 && this.mouseX <= box.x1 + 6 && this.mouseY >= box.y0 - 14 && this.mouseY <= p.y + 10;
        if (hover) {
          g.font = '700 9px Cinzel, Georgia, "Times New Roman", serif';
          g.textAlign = 'center';
          g.fillStyle = '#000'; g.fillText(this.host.t('warfare.party.tagClick'), box.cx + 1, box.y0 - 3);
          g.fillStyle = 'rgba(240,214,160,0.95)'; g.fillText(this.host.t('warfare.party.tagClick'), box.cx, box.y0 - 4);
        }
      }
    }
    for (const k of KEEPERS) {
      if (!this.onScreen(k.x, k.y) || !this.me.inSafe) continue;
      const p = this.view.toScreen(k.x, k.y, 1.6);
      this.tag(this.host.t(`warfare.keeper.${k.id}`), p.x, p.y - 5, '#f0d6a0');
    }
    if (this.me.inSafe && this.onScreen(STASH_AT.x, STASH_AT.y)) { const p = this.view.toScreen(STASH_AT.x, STASH_AT.y, 1.1); this.tag(this.host.t('warfare.stash.title'), p.x, p.y - 5, '#f0d6a0'); }
    const here = this.atRoad(); // at one gate, the names of the others would only be in the way
    if (this.war && !this.world.raid && this.me.inSafe) for (const q of GATES) {
      if ((here && here !== q.id) || !this.onScreen(q.x, q.y)) continue;
      const p = this.view.toScreen(q.x, q.y, GATE_TOP[q.id]);
      this.tag(this.host.t(`warfare.place.${q.id}`), p.x, p.y - 5, GATE_INK[q.id]);
    }
    // Your party: a teal tag even out of sight (their position is shared with you, nothing else).
    for (const m of party?.members ?? []) {
      if (m.me || !m.alive) continue;
      const s = this.world.soldiers.get(m.id);
      const live = s && s.alive && this.sees(s.x, s.y, headOf(s));
      const x = live ? s.x : m.x, y = live ? s.y : m.y;
      if (!this.onScreen(x, y)) continue;
      const p = this.view.toScreen(x, y, 1.6);
      if (live) { this.bar(p.x, p.y, 30, s.hp / SOLDIER_HP, '#3fb8a8'); if (s.beast?.on) this.bar(p.x, p.y + 5, 30, s.beast.on.hp / s.beast.on.max, BEAST_COLOR); }
      else { g.fillStyle = '#5fd4c4'; g.beginPath(); g.arc(p.x, p.y + 30, 4, 0, Math.PI * 2); g.fill(); }
      this.tag(`◆ ${m.name}`, p.x, p.y - 5, '#5fd4c4');
    }
    if (this.me.alive && this.world.time < this.me.shieldUntil) {
      const p = this.view.toScreen(this.me.x, this.me.y, 0.7);
      g.strokeStyle = 'rgba(217,164,65,0.8)'; g.lineWidth = 2;
      g.beginPath(); g.ellipse(p.x, p.y, 26, 34, 0, 0, Math.PI * 2); g.stroke();
    }
  }

  /** Over the fighters: name and health in their side's colour, yours too. */
  private drawFighters(): void {
    const a = this.world.arena;
    for (const s of everybody(this.world)) {
      const side = seatOf(a, s.id);
      if (side === null || !s.alive || !inPit(s.x, s.y)) continue;
      const p = this.view.toScreen(s.x, s.y, 1.6), left = a.told?.left[side][a.sides[side].findIndex(q => q.id === s.id)];
      this.bar(p.x, p.y, 34, left ?? (s.hp + s.armour) / (SOLDIER_HP + ARENA.armour), side ? '#4a84c4' : '#c43e2c');
      this.tag(s.id === ME ? this.host.t('warfare.you') : s.name, p.x, p.y - 5, side ? '#a8d0ff' : '#ffb296');
    }
  }

  /**
   * A name over a soldier, D2R-style: carved caps on a small dark plate. Tags never overlap: one that would
   * land on a tag already drawn this frame steps up above it. Returns where it went.
   */
  /** Re-measure the DOM chrome a few times a second (cheap, and the layout rarely moves). */
  private refreshKeepOut(): void {
    const now = performance.now();
    if (now - this.keepOutAt < 400) return;
    this.keepOutAt = now;
    const root = this.canvas.parentElement;
    if (!root) return;
    const base = this.canvas.getBoundingClientRect();
    this.keepOut = [];
    root.querySelectorAll<HTMLElement>('.wf-h-notes > *, .wf-btn, .wf-b-toggle, .wf-r-card, .wf-x-btn').forEach(e => {
      const r = e.getBoundingClientRect();
      if (r.width < 1 || r.height < 1 || getComputedStyle(e).visibility === 'hidden') return;
      this.keepOut.push({ x0: r.left - base.left - 2, y0: r.top - base.top - 2, x1: r.right - base.left + 2, y1: r.bottom - base.top + 2, out: true });
    });
  }

  /** Where a plate this long may have its middle and still be whole on the screen. */
  private within(label: string, x: number): number {
    this.ctx.font = `700 ${this.host.touch ? 12 : 13}px Cinzel, Georgia, "Times New Roman", serif`;
    const half = this.ctx.measureText(label).width / 2 + 9;
    return Math.max(half, Math.min(this.w - half - (this.host.touch && this.w < 480 ? 112 : 0), x)); // on an upright phone, clear of the two columns of buttons
  }

  private tag(name: string, x: number, y: number, color: string): { x0: number; y0: number; x1: number; y1: number; cx: number } {
    const g = this.ctx;
    const px = this.host.touch ? 12 : 13;
    g.font = `700 ${px}px Cinzel, Georgia, "Times New Roman", serif`;
    g.textAlign = 'center';
    const w = Math.ceil(g.measureText(name).width) + 10, h = px + 4;
    let box = { x0: x - w / 2, y0: y - 11, x1: x + w / 2, y1: y - 11 + h, cx: x };
    for (let tries = 0; tries < 6; tries++) {
      const hit = this.tagBoxes.find(b => box.x0 < b.x1 && box.x1 > b.x0 && box.y0 < b.y1 && box.y1 > b.y0);
      if (!hit) break;
      // Another plate: step up over it. A notice or button: slide off a button's side (phones stack them in a
      // column), else drop just below it (notices hug the screen top).
      if (hit.out && hit.x1 - hit.x0 < 130) {
        const left = box.x1 - hit.x0 + 2, right = hit.x1 - box.x0 + 2;
        const dx = left <= right && box.x0 - left > 4 ? -left : right < left && box.x1 + right < this.w - 4 ? right : 0;
        if (dx) { box = { ...box, x0: box.x0 + dx, x1: box.x1 + dx, cx: box.cx + dx }; continue; }
      }
      const dy = hit.out ? -(hit.y1 - box.y0 + 2) : box.y1 - hit.y0 + 2;
      box = { ...box, y0: box.y0 - dy, y1: box.y1 - dy };
    }
    this.tagBoxes.push(box);
    g.fillStyle = 'rgba(8,6,5,0.62)';
    g.fillRect(Math.round(box.x0), Math.round(box.y0), w, h);
    g.strokeStyle = 'rgba(120,96,66,0.45)'; g.lineWidth = 1;
    g.strokeRect(Math.round(box.x0) + 0.5, Math.round(box.y0) + 0.5, w - 1, h - 1);
    const ty = box.y0 + px;
    g.fillStyle = '#000';
    g.fillText(name, box.cx + 1, ty + 1);
    g.fillStyle = color;
    g.fillText(name, box.cx, ty);
    return box;
  }

  /** Over a boss: his sign, and a health bar as wide as he is. */
  private bossBar(z: Zombie): void {
    if (!this.onScreen(z.x, z.y) || !this.sees(z.x, z.y)) return;
    const g = this.ctx, p = this.view.toScreen(z.x, z.y, 2.5), w = this.w < 900 ? 78 : 110, k = Math.max(0, z.hp / z.maxHp);
    if (z.kind === 'king') crown(g, p.x, p.y - 12, 9); else if (z.kind === 'lamplighter') flame(g, p.x, p.y - 12, 9); else trefoil(g, p.x, p.y - 13, 10);
    g.fillStyle = '#0a0808'; g.fillRect(Math.round(p.x - w / 2) - 2, Math.round(p.y) - 1, w + 4, 9);
    g.strokeStyle = z.kind === 'king' ? '#b8862f' : z.kind === 'lamplighter' ? '#d9772b' : '#8fbf2f'; g.lineWidth = 1; g.strokeRect(Math.round(p.x - w / 2) - 1.5, Math.round(p.y) - 0.5, w + 3, 8);
    g.fillStyle = '#b3231b'; g.fillRect(Math.round(p.x - w / 2), Math.round(p.y) + 1, Math.round(w * k), 5);
  }

  private bar(x: number, y: number, w: number, frac: number, color: string): void {
    const g = this.ctx;
    g.fillStyle = '#0a0808';
    g.fillRect(Math.round(x - w / 2) - 1, Math.round(y) - 1, w + 2, 5);
    g.fillStyle = color;
    g.fillRect(Math.round(x - w / 2), Math.round(y), Math.round(w * Math.max(0, frac)), 3);
  }

  // ── HUD (CSS pixels) ─────────────────────────────────────────────────────

  private drawHud(): void {
    const g = this.ctx;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.clearRect(0, 0, this.w, this.h);
    if (this.atGate) { this.living = false; this.showLevel(0, false); this.prompts = []; this.tagHits = []; g.fillStyle = 'rgba(8,6,5,0.6)'; g.fillRect(0, 0, this.w, this.h); return; }
    // The dark closes in at the edges.
    const v = g.createRadialGradient(this.w / 2, this.h / 2, Math.min(this.w, this.h) * 0.3, this.w / 2, this.h / 2, Math.max(this.w, this.h) * 0.75);
    v.addColorStop(0, 'rgba(0,0,0,0)');
    v.addColorStop(1, `rgba(0,0,0,${0.75 - 0.5 * clockAt(this.world.time).daylight})`);
    g.fillStyle = v;
    g.fillRect(0, 0, this.w, this.h);
    this.drawDarkness();
    this.drawBlind();
    this.drawGunLights();
    if (this.me.alive) this.drawHeat();
    if (this.me.risen) this.drawRot();
    this.drawTags();
    const me = this.me;
    const now = this.world.time;
    const kl = this.killLine;
    const living = me.alive && !me.risen;
    if (living && !this.living) this.lifeStart = now;
    this.living = living;
    const inf = living && me.infection ? me.infection : null;
    const loud = !!this.world.battle && this.feedback.loud; // big words and small ones share a phone's few free lines: one at a time
    this.dom.update({
      chip: me.alive && !inf && !this.pit && !this.justRose() && !loud ? this.notice() : null,
      killLine: kl && !loud ? { text: kl.text, alpha: Math.min(1, (kl.life - kl.age) / 0.4) } : null,
      hp: me.hp,
      hpMax: me.risen ? this.world.battle ? hiveHp(this.world, ME) : this.world.siege ? Math.max(SIEGE.hp, this.deadMax) : RISEN.hp : SOLDIER_HP,
      risen: !!me.risen,
      // Loud when it happens and when time runs out; one small line in between, or it stands in front of the fight for three minutes.
      infected: inf ? { title: this.host.t('warfare.infected.title', { time: clock(Math.max(0, inf.until - now)) }), sub: this.host.t('warfare.infected.sub'), loud: now - inf.since < 5 || inf.until - now < 30 } : null,
      wear: this.wear(),
      rank: me.risen || this.world.battle ? null : { n: levelOf(me), k: toNext(me) },
      armour: me.armour,
      armourMax: me.maxArmour,
      beast: me.alive ? beastOn(me) : null,
      map: this.hasMap() && (this.mapOpen !== !!this.world.battle),
      mates: this.world.battle ? [...this.world.soldiers.values()].filter(s => s !== me && s.alive && this.friend(s.id)) : this.social.party()?.members.filter(m => !m.me && m.alive) ?? [],
      marks: this.war && this.hasMap() && this.mapOpen ? mapMarks(this.world, me, this.hunting) : [],
    }, this.world, me, me.alive);

    const points = this.world.battle ? 0 : pointsLeft(me); // a zone battle sells its own strength
    this.feedback.low = points > 0 || this.fieldShown?.phase === 'fight' && this.fieldShown.cards.length > 0;
    if (this.treeOpen && (!living || this.pit)) this.setSkills(false);
    if (this.treeOpen) this.tree?.update(me.skills, me.inSafe);
    // Not at a gate: on a phone on its side they would lie over its button.
    this.cards.update(living && !this.pit && !this.world.battle && !this.bag.isOpen && !this.treeOpen && !this.inspecting && !this.trip?.outAt && !this.atRoad() ? points : null, me.skills, !!this.world.siege);
    this.showLevel(living && !this.pit && !this.world.battle ? levelOf(me) : 0, points > 0);
    if (!me.alive) this.cards.died();
    this.showBeast(living && !this.pit && this.war);
    this.drawHitArcs();
    this.prompts = [];
    const pit = this.pit;
    if (pit) {
      const mine = pit === 'fight' && me.alive;
      if (mine && this.host.touch) { this.drawStick(this.moveStick, 90, this.h - 90); this.drawStick(this.aimStick, this.w - 90, this.h - 90); }
      if (mine) this.drawAmmo(true); else if (!this.host.touch) this.drawCross();
      this.drawGains();
      this.feedback.draw(g, this.lastFrameDt, (x, y, h) => this.view.toScreen(x, y, h), this.host.touch ? null : { x: this.mouseX, y: this.mouseY }, this.w, this.h);
      return;
    }
    this.drawLoot();
    if (me.alive && !me.risen) {
      if (!me.inSafe) this.drawStashes();
      if (this.war && !this.world.raid) this.drawPoint();
      this.drawHunger();
      if (!this.drawAnvilHint() && !this.drawTalkHint() && !this.drawRoadHint() && !this.drawStashHint() && !this.drawWallHint() && !this.drawCrateHint() && !this.drawHeadHint() && !this.drawLootHint()) this.drawDoorHint();
      this.drawHeal();
      this.drawGains();
      this.drawWays(now);
    }
    this.drawHeartbeat();
    if (me.alive && me.risen && !this.world.battle) this.drawScent();
    if (this.world.battle && me.risen) this.drawWays(now); // the living had theirs above

    // Phone sticks and buttons: nothing to press while you are dead, and the death lines need the room.
    if (this.host.touch && me.alive) {
      this.drawStick(this.moveStick, 90, this.h - 90);
      this.drawStick(this.aimStick, this.w - 90, this.h - 90);
    }
    this.drawAmmo(me.alive && !me.risen); // a zombie has no gun
    if (this.world.raid) this.drawRaid();
    this.feedback.draw(g, this.lastFrameDt, (x, y, h) => this.view.toScreen(x, y, h), this.host.touch ? null : { x: this.mouseX, y: this.mouseY }, this.w, this.h);

    if (!me.alive) {
      const t = this.host.t;
      g.fillStyle = 'rgba(10,10,10,0.55)';
      g.fillRect(0, 0, this.w, this.h);
      this.drawRecap(me.killedBy ? t('warfare.dead.by', { name: me.killedBy }) : t(this.recap?.weapon === 'radiation' ? 'warfare.dead.radiation' : (this.recap?.weapon ?? '') in MACHINES ? `warfare.dead.machine.${this.recap!.weapon}` : this.recap?.own ? 'warfare.dead.self' : 'warfare.dead.zombie'), t(this.world.battle ? 'warfare.battle.back' : this.world.siege ? 'warfare.siege.again' : 'warfare.dead.respawn', { s: Math.max(1, Math.ceil(me.respawnAt - now)) }));
    } else if (this.justRose()) {
      this.drawRecap(this.host.t('warfare.dead.zombie'), this.host.t(this.world.siege ? this.host.touch ? 'warfare.siege.riseTouch' : 'warfare.siege.rise' : this.host.touch ? 'warfare.dead.riseTouch' : 'warfare.dead.rise'));
    }
  }

  /** The round button of your creature: how far it has charged, or how long you have left. */
  private showBeast(can: boolean): void {
    const me = this.me, on = beastOn(me), id = can ? on?.id ?? formOf(me) : null, charge = me.beast?.charge ?? 1;
    this.beast.update(id && {
      id, name: this.host.t(`warfare.item.form_${id}`), state: on ? 'on' : charge >= 1 ? 'ready' : 'charging',
      ring: !on ? charge : id === 'wolf' && skillsOf(me).wolfApex ? 1 : (on.until - this.world.time) / lasts(me),
    });
    if (!on || !can) return;
    // Its health over its own head too, where you are looking.
    const p = this.view.toScreen(me.x, me.y, 2.1);
    this.bar(p.x, p.y, 44, on.hp / on.max, BEAST_COLOR);
  }

  /** The arrows, with their words. */
  private drawWays(now: number): void {
    for (const p of this.pointers()) {
      const at = drawPointer(this.ctx, p, this.me, (x, y) => this.view.toScreen(x, y), { w: this.w, h: this.h }, now, this.prompts)
        ?? ((this.world.raid || p.named) && p.label && this.onScreen(p.x, p.y) ? this.view.toScreen(p.x, p.y, 1) : null); // a way out in sight, or the guide's place, still says what it is
      if (at && p.label) this.tag(p.label, this.world.raid || this.w < 480 ? this.within(p.label, at.x) : at.x, at.y, `rgb(${p.color})`);
    }
  }

  /** The seconds the lines about rising are up; the notice would only say the same over them. */
  private justRose(): boolean { return !!(this.me.alive && this.me.risen && !this.world.battle && this.recap && this.world.time - this.recap.at < ROSE_LINE_S); }

  /** The death screen: who and how, what this life came to, and that your things are still out there (the Path of Exile recap). */
  private drawRecap(title: string, foot: string): void {
    const g = this.ctx, t = this.host.t, r = this.recap;
    const small = this.h < 480, x = this.w / 2, line = small ? 19 : 24;
    // On a phone held upright, clear of the Chat button.
    let y = this.host.touch && !small ? Math.max(232, this.h * 0.34) : this.h * (small ? 0.3 : 0.34);
    g.textAlign = 'center';
    let size = small ? 24 : 38;
    do g.font = `700 ${size}px Cinzel, Georgia, "Times New Roman", serif`; while (g.measureText(title).width > this.w - 40 && --size > 14);
    g.fillStyle = '#000'; g.fillText(title, x + 2, y + 2);
    g.fillStyle = '#c8301f'; g.fillText(title, x, y);
    y += line + 6;
    const px = small ? 13 : 15;
    // A line too long for a tall phone breaks onto the next one rather than shrinking.
    const put = (s: string, color: string) => {
      g.font = `600 ${px}px Alegreya, Georgia, "Times New Roman", serif`;
      let row = '';
      for (const word of [...s.split(' '), '']) {
        const next = row ? `${row} ${word}` : word;
        if (word && g.measureText(next).width <= this.w - 32) { row = next; continue; }
        text(g, row, x, y, px, color, 'center', this.w - 32);
        y += line; row = word;
      }
    };
    if (r) {
      if (r.weapon && r.weapon !== 'radiation' && !(r.weapon in MACHINES)) put(t('warfare.dead.how', { gun: t(`warfare.item.${r.weapon}`), m: r.distM }), '#e8dcc4');
      put(t('warfare.dead.life', { r: r.level, time: clock(r.livedS), k: r.kills, z: r.dead }), '#c9b48a');
      if (r.level > 1) put(t('warfare.dead.skills'), '#c9b48a');
      if (r.dropped) put(t('warfare.dead.bag', { n: r.dropped }), '#c9b48a');
      if (this.me.stash?.pages.some(p => p.bag.length)) put(t('warfare.stash.dead'), '#8fb37a');
    }
    put(foot, '#ffffff');
  }

  /** Where to go: the guide's next step, your dropped bag, and Haven when you are bitten, hurt or carrying Scrap. */
  private pointers(): Pointer[] {
    const me = this.me, t = this.host.t, out: Pointer[] = [];
    if (this.world.siege) return [...this.anvilWay(), ...this.lastHuman()];
    if (this.world.raid) return this.raidWays();
    if (this.world.battle) {
      const z = this.field && battleWay(this.world, this.field, me);
      return z ? [{ x: z.x, y: z.y, color: z.ours ? '240, 90, 70' : '255, 206, 96', label: t('warfare.battle.way', { place: t(`warfare.zone.${z.id}`), m: metres(Math.hypot(z.x - me.x, z.y - me.y)) }) }] : [];
    }
    const m = (x: number, y: number) => metres(Math.hypot(x - me.x, y - me.y));
    const { next } = this.guide, step = this.guide.step ? this.guide.target(this.world, me) : next.target(me);
    // At the gate itself its own plate says it.
    const way = step && step.name !== `warfare.place.${this.atRoad()}` && { x: step.x, y: step.y, color: '255, 206, 96', label: t('warfare.way.prey', { name: t(step.name), m: m(step.x, step.y) }), named: !HAVEN_KEEPERS.some(k => step.name.endsWith(`.${k.id}`)) };
    // Beside a keeper or the stash the button to talk stands where the arrows would; only the guide's own arrow stays, or its line says to follow nothing.
    if (this.atKeeper() || this.atStash()) return way && m(way.x, way.y) > 3 ? [way] : out;
    const c = MAP_PX / 2;
    const inHaven = Math.hypot(me.x - c, me.y - c) < HAVEN_RADIUS;
    const home = (color: string, key: string | null) => out.push({ x: c, y: c, color, label: key ? t(key, { m: m(c, c) }) : '', named: true });
    if (!inHaven && me.infection) home('150, 220, 90', 'warfare.way.ivy');
    else if (!inHaven && me.hp < HURT_HP) home('240, 120, 90', 'warfare.way.haven');
    const to = this.boundFor();
    if (to && !out.some(p => p.x === to.x && p.y === to.y)) out.push({ x: to.x, y: to.y, color: '95, 212, 196', label: t('warfare.way.prey', { name: t(`warfare.place.${this.bound}`), m: m(to.x, to.y) }), named: true });
    // A head in your bag goes to the Judge; otherwise the one you picked at the board: their body, themselves in sight, or the last report.
    if (!out.length && this.carrying().length) {
      out.push({ x: JUDGE.x, y: JUDGE.y, color: MARK_COLOR.head, label: t('warfare.way.judge', { m: m(JUDGE.x, JUDGE.y) }) });
    }
    const prey = this.wanted.find(p => p.id === this.hunting), live = prey && this.world.soldiers.get(prey.id);
    const spot = prey && (prey.body ?? (live?.alive && this.sees(live.x, live.y, headOf(live), torchLit(this.world, live)) ? live : prey.seen));
    if (prey && spot && out.length < 2) out.push({ x: spot.x, y: spot.y, color: MARK_COLOR[prey.body ? 'head' : prey.gun ? 'gun' : 'poster'], label: t(prey.body ? 'warfare.way.body' : 'warfare.way.prey', { name: prey.name, m: m(spot.x, spot.y) }) });
    const pal = next.friend && this.world.soldiers.get(next.friend.id);
    if (pal && !out.length) out.push({ x: pal.x, y: pal.y, color: '95, 212, 196', label: pal.name });
    // Your party, once they are off the screen: the nearest one.
    const mate = this.social.party()?.members.filter(q => !q.me && q.alive && m(q.x, q.y) > MATE_FAR_M).sort((a, b) => m(a.x, a.y) - m(b.x, b.y))[0];
    if (mate && out.length < 2) out.push({ x: mate.x, y: mate.y, color: '95, 212, 196', label: t('warfare.way.prey', { name: mate.name, m: m(mate.x, mate.y) }) });
    if (way && out.every(p => p.label && p.color === '95, 212, 196')) out.push(way);
    const bag = this.myBag();
    if (bag && m(bag.x, bag.y) > 3) out.push({ x: bag.x, y: bag.y, color: '255, 170, 70', label: t('warfare.way.bag', { m: m(bag.x, bag.y), time: clock(bag.until - this.world.time) }) });
    // The point you picked in the Locker, then one of yours that somebody is pulling down.
    const now = this.world.time;
    if (this.alarm && now > this.alarm.until) this.alarm = null;
    const site = TERRITORIES.find(d => d.id === (this.alarm?.site ?? this.going));
    if (site && Math.hypot(site.x - me.x, site.y - me.y) > TERRITORY.radius) out.push({ x: site.x, y: site.y, color: this.alarm ? '240, 90, 70' : '95, 212, 196', label: t(this.alarm ? 'warfare.point.wayAttack' : 'warfare.point.way', { place: t(`warfare.point.${site.id}`), m: m(site.x, site.y) }) });
    if (this.guide.step) return out.slice(0, 2); // the first steps: no planes and kings to run after yet
    // The supply drop, then whoever carries it off (never you: you know).
    const { drop, mark } = this.world.supply;
    const carrier = mark && mark.id !== ME ? this.world.soldiers.get(mark.id) : null;
    const { king } = this.world.king, kingNear = !!king && Math.hypot(king.mark.x - me.x, king.mark.y - me.y) <= KING.markGrid * 1.5;
    // One thing at a time: beside the King, his health bar and the ring under him come first.
    if (drop && !kingNear && m(drop.x, drop.y) > 3) out.push({ x: drop.x, y: drop.y, color: '255, 110, 80', label: now < drop.lands ? t('warfare.supply.wayIn', { m: m(drop.x, drop.y), time: clock(drop.lands - now) }) : t('warfare.supply.way', { m: m(drop.x, drop.y) }) });
    else if (mark && carrier && !kingNear) out.push({ x: carrier.x, y: carrier.y, color: '255, 110, 80', label: t('warfare.supply.wayMark', { name: carrier.name, m: m(carrier.x, carrier.y), time: clock(mark.until - now) }) });
    // The King, roughly: only for whoever is out there with him, and only until they could see him for themselves.
    if (king && !me.inSafe && !kingNear) out.push({ ...king.mark, color: '255, 197, 69', label: t('warfare.king.way', { m: m(king.mark.x, king.mark.y) }) });
    // Scrap is only yours once it is banked: a small bare arrow home while you carry some.
    if (!out.length && !me.inSafe && me.inv.bag.some(p => me.inv.items.get(p.uid)?.id === 'scrap')) home('200, 160, 90', null);
    return out.slice(0, 2);
  }

  /** Another person in Haven with you, while you could still team up: not a bot, and nobody's party yet on your side. */
  private friendHere(): { id: string; name: string } | null {
    if (!this.me.inSafe || !this.me.alive || this.pit || this.social.party()) return null;
    for (const s of this.world.soldiers.values()) if (s.id !== ME && !s.id.startsWith('bot-') && s.alive && s.inSafe) return { id: s.id, name: s.name };
    return null;
  }

  private carrying() { return carried(this.world, this.me); }

  /**
   * What the use key does, said on the thing itself: an iron key cap and one or two words. `row` stacks a second one.
   * On a phone there is no key: the plate is the button, a thumb tall.
   */
  private prompt(x: number, y: number, height: number, key: string, label: string, o: { hold?: boolean; color?: string; row?: number; off?: boolean } = {}): { x0: number; y0: number; x1: number; y1: number } {
    const g = this.ctx, touch = this.host.touch, at = this.view.toScreen(x, y, height);
    const said = o.hold ? `${this.host.t('warfare.hold')}  ·  ${label}` : label;
    const h = touch ? 44 : 26, cap = touch || o.off ? 0 : 20;
    g.save();
    g.font = `700 ${touch ? 14 : 13}px Cinzel, Georgia, "Times New Roman", serif`;
    const w = Math.min(this.w - 16, Math.ceil(g.measureText(said).width) + (cap ? cap + 22 : 24));
    const x0 = Math.round(Math.max(8, Math.min(this.w - w - 8, at.x - w / 2)));
    let top = at.y - h / 2;
    // Never over your own soldier: it goes under your feet instead.
    const head = this.view.toScreen(this.me.x, this.me.y, 1.5), feet = this.view.toScreen(this.me.x, this.me.y, 0);
    if (x0 < head.x + 16 && x0 + w > head.x - 16 && top < feet.y + 8 && top + h > head.y) top = feet.y + 12;
    const y0 = Math.round(Math.max(56, Math.min(this.h - h - 8, top + (o.row ?? 0) * (h + 4))));
    const face = g.createLinearGradient(0, y0, 0, y0 + h);
    face.addColorStop(0, 'rgba(38,31,25,0.94)'); face.addColorStop(1, 'rgba(12,9,7,0.94)');
    g.fillStyle = face; g.fillRect(x0, y0, w, h);
    g.lineWidth = 1; g.strokeStyle = o.off ? 'rgba(150,80,60,0.8)' : 'rgba(176,140,90,0.85)'; g.strokeRect(x0 + 0.5, y0 + 0.5, w - 1, h - 1);
    if (cap) {
      const cx = x0 + 5, cy = y0 + 3;
      const brass = g.createLinearGradient(0, cy, 0, cy + cap);
      brass.addColorStop(0, '#e9cf9c'); brass.addColorStop(1, '#96774a');
      g.fillStyle = '#0a0705'; g.fillRect(cx - 1, cy - 1, cap + 2, cap + 3);
      g.fillStyle = brass; g.fillRect(cx, cy, cap, cap - 1);
      g.fillStyle = '#1a120b'; g.textAlign = 'center'; g.fillText(key, cx + cap / 2, cy + 15);
    }
    g.textAlign = 'center';
    const tx = x0 + (cap ? cap + 5 : 0) + (w - (cap ? cap + 5 : 0)) / 2, ty = y0 + h / 2 + 5;
    g.fillStyle = '#000'; g.fillText(said, tx + 1, ty + 1, w - cap - 10);
    g.fillStyle = o.off ? '#d98a6a' : o.color ?? '#f0d6a0'; g.fillText(said, tx, ty, w - cap - 10);
    g.restore();
    const box = { x0, y0, x1: x0 + w, y1: y0 + h };
    this.tagBoxes.push({ ...box, out: true }); // arrows' labels step round it
    if (!o.off) this.prompts.push({ ...box, hold: !!o.hold });
    return box;
  }

  /** Over a body with a head on it: hold the key; the ring fills while you do. */
  private drawHeadHint(): boolean {
    const h = headHere(this.world, this.me);
    if (!h) return false;
    const me = this.me, t = this.host.t, room = h.own || headFits(this.world, me);
    this.prompt(me.x, me.y, -0.7, 'E', t(!room ? 'warfare.bounty.noRoom' : h.own ? 'warfare.bounty.own' : 'warfare.bounty.take', { name: h.name, n: h.pay.toLocaleString() }), { hold: room, off: !room, color: `rgb(${MARK_COLOR.head})` });
    if (me.cutting) { const p = this.view.toScreen(me.x, me.y, 0.7); this.ring(p.x, p.y, 34, Math.min(1, me.cutting / HEAD_S)); }
    return true;
  }

  /** Beside a keeper you can talk to: the word is under their feet. */
  private drawTalkHint(): boolean {
    const id = this.atKeeper(), k = KEEPERS.find(q => q.id === id);
    if (!k) return false;
    if (!this.bag.isTrading) this.prompt(k.x, k.y, -0.45, 'E', this.host.t(TALK[id!]));
    return true;
  }

  private drawRoadHint(): boolean {
    const to = this.atRoad(), g = GATES.find(q => q.id === to);
    if (!g) return false;
    const box = this.prompt(g.x, g.y, -0.45, 'E', this.host.t('warfare.place.go', { place: this.host.t(`warfare.place.${to}`) }));
    this.under(box, this.beyond.line(g.id, this.net?.places, this.world.time));
    return true;
  }

  /** One small line under a prompt, or over it where buttons leave it more room, on a plate of its own so it reads on any ground. */
  private under(box: { x0: number; y0: number; x1: number; y1: number }, line: string): void {
    const g = this.ctx, px = 14, h = 22, mid = (box.x0 + box.x1) / 2;
    g.font = `600 ${px}px Alegreya, Georgia, "Times New Roman", serif`;
    const full = Math.ceil(g.measureText(line).width) + 16;
    // How far it may reach to each side at this height.
    const room = (y: number) => {
      let lo = 8, hi = this.w - 8;
      for (const b of this.keepOut) if (b.y0 < y + h && b.y1 > y) { if ((b.x0 + b.x1) / 2 < mid) lo = Math.max(lo, b.x1 + 4); else hi = Math.min(hi, b.x0 - 4); }
      return { y, lo, hi: y < 0 || y + h > this.h ? lo : hi };
    };
    const [below, above] = [room(box.y1 + 2), room(box.y0 - h - 2)];
    const at = below.hi - below.lo >= Math.min(full, above.hi - above.lo) ? below : above, w = Math.min(full, at.hi - at.lo);
    if (w < 80) return;
    const x = Math.max(at.lo + w / 2, Math.min(at.hi - w / 2, mid));
    g.fillStyle = 'rgba(12,9,7,0.78)'; g.fillRect(x - w / 2, at.y, w, h);
    text(g, line, x, at.y + 15, px, '#d8cbb0', 'center', w - 12);
    this.tagBoxes.push({ x0: x - w / 2, y0: at.y, x1: x + w / 2, y1: at.y + h, out: true });
  }

  private drawStashHint(): boolean {
    if (!this.atStash()) return false;
    if (!this.bag.isStashing) this.prompt(STASH_AT.x, STASH_AT.y, -0.45, 'E', this.host.t('warfare.stash.open'));
    return true;
  }

  /** At the wall of today's best or the statue. */
  private drawWallHint(): boolean {
    const p = this.atWall();
    if (!p) return false;
    const at = WALLS[p];
    this.prompt(MAP_PX / 2 + at.dx * TILE, MAP_PX / 2 + at.dy * TILE, -0.6, 'E', this.host.t(`warfare.war.${p}`));
    return true;
  }

  /** In a point's circle: a ring round you fills as its banner turns. */
  private drawPoint(): void {
    const i = territoryAt(this.me.x, this.me.y), h = this.world.territory.holds[i];
    if (!h || (holdsIt(this.world, h, ME) && h.up >= 1)) return;
    const p = this.view.toScreen(this.me.x, this.me.y, 0.7);
    this.ring(p.x, p.y, 34, holdsIt(this.world, h, ME) || !h.by ? h.up : 1 - h.up);
  }

  /** The same in words: what you are doing here, and what stops you. */
  private pointNotice(): { text: string; tone: ChipTone } | null {
    const i = territoryAt(this.me.x, this.me.y), h = this.world.territory.holds[i], t = this.host.t;
    if (!h) return null;
    const place = t(`warfare.point.${TERRITORIES[i].id}`), mine = holdsIt(this.world, h, ME);
    if (h.halted) return { text: t('warfare.point.halted', { place }), tone: 'alert' };
    if (mine && h.up >= 1) return { text: t('warfare.point.held', { place, n: payOf(TERRITORIES[i]) }), tone: 'info' };
    if (h.by && !mine) return { text: t('warfare.point.pull', { place, name: h.name, n: Math.round((1 - h.up) * 100) }), tone: 'warn' };
    return { text: t('warfare.point.raise', { place, n: Math.round(h.up * 100) }), tone: 'warn' };
  }

  /** At the supply crate: the key to hold, and a ring filling while you pry. */
  private drawCrateHint(): boolean {
    const d = this.world.supply.drop;
    if (!d || !atCrate(this.world, this.me)) return false;
    this.prompt(d.x, d.y, 1.5, 'E', this.host.t('warfare.supply.pry'), { hold: true });
    if (this.me.prying) {
      const p = this.view.toScreen(d.x, d.y, 0.4);
      this.ring(p.x, p.y, 34, this.me.prying / SUPPLY.open);
    }
    return true;
  }

  /** Hurt or bitten out in the streets. Haven heals you by itself: no need to spend a bandage there. */
  private needsMed(): boolean {
    const me = this.me;
    return me.alive && !me.risen && !me.inSafe && (me.hp < SOLDIER_HP * HEAL_AT || !!me.infection);
  }

  /** The phone's heal button: the medicine it would take, or while you are well the smallest you hold. */
  private medicineAtHand(): { id: string; qty: number; now: boolean } | null {
    const me = this.me, bag = me.inv.bag.map(p => me.inv.items.get(p.uid)!);
    const id = (bestMedicine(me) ?? bag.filter(i => itemDef(i.id)?.med?.heal).sort((a, b) => itemDef(a.id)!.med!.heal - itemDef(b.id)!.med!.heal)[0])?.id;
    return id ? { id, qty: bag.reduce((n, i) => n + (i.id === id ? i.qty : 0), 0), now: this.needsMed() && !me.using && !!bestMedicine(me) } : null;
  }

  /** Medicine: a ring filling round you while you use it; hurt with some in the bag, the key that takes it. */
  private drawHeal(): void {
    const me = this.me, t = this.host.t;
    if (me.using) {
      const total = medicine(me, me.using.id)?.useS ?? 1;
      const p = this.view.toScreen(me.x, me.y, 0.7);
      this.ring(p.x, p.y, 34, Math.max(0, Math.min(1, 1 - (me.using.until - this.world.time) / total)));
      text(this.ctx, t(`warfare.item.${me.using.id}`), p.x, p.y + 54, this.host.touch ? 12 : 14, '#e8dcc4', 'center');
      return;
    }
    const med = this.host.touch || !this.needsMed() ? null : bestMedicine(me), does = med && medicine(me, med.id); // on a phone its button lights up
    if (med && does) text(this.ctx, t(does.cures ? 'warfare.heal.cure' : 'warfare.heal.hint', { what: t(`warfare.item.${med.id}`), n: Math.round(does.heal), s: Math.round(does.useS * 10) / 10 }), this.w / 2, this.h - (this.cards.up ? 150 : 40), 14, '#e8dcc4', 'center');
  }

  /** Beside a door or window: what the keys do there, and the hammering progress while boarding up. */
  private drawDoorHint(): void {
    const me = this.me;
    const o = nearestOpening(this.world, me.x, me.y);
    if (!o) return;
    const t = this.host.t, n = this.world.map.size, x = (o.i % n + 0.5) * TILE, y = (Math.floor(o.i / n) + 0.5) * TILE;
    let row = 0;
    if (o.kind === 'door' && !o.broken && o.planks === 0) this.prompt(x, y, 1, 'E', t(o.open ? 'warfare.house.close' : 'warfare.house.open'), { row: row++ });
    // Boarding up is only offered to someone who can: planks in hand, and dead or soldiers to keep out.
    if (canBoard(o) && me.planks) this.prompt(x, y, 1, 'F', t('warfare.house.board', { n: me.planks }), { hold: true, row });
    else if (o.planks >= MAX_PLANKS) this.prompt(x, y, 1, '', t('warfare.house.boarded'), { off: true, row });
    if (me.boarding > 0) { const p = this.view.toScreen(me.x, me.y, 0.7); this.ring(p.x, p.y, 34, Math.min(1, me.boarding / BARRICADE_S)); }
  }

  // ── Items: the Bag screen, loot on the ground, the heartbeat sensor ──────

  /** The heartbeat sensor on the gun in hand is the map (owner, 2026-12-18: it replaces the compass). */
  private hasMap(): boolean {
    return !!this.world.battle || this.me.alive && !this.me.risen && handStats(this.world, this.me).heartbeat;
  }

  private bagRev(): string {
    const me = this.me;
    // Only the piles within reach count: the world's loot changes all the time out in the war zone
    // (drops, despawns, crates), and redrawing the Bag for that made it flicker under the mouse.
    const piles = this.nearPiles().map(p => `${p.id}=${p.items.map(i => `${i.id}x${i.qty}`).join('+')}`).join(',');
    return `${me.invRev ?? 0}:${piles}:${me.alive}:${me.guns[0].serial}:${me.guns[1].serial}:${me.maxArmour ?? 0}:${me.using?.id ?? ''}:${me.scrap ?? 0}:${me.stash?.rev ?? 0}`;
  }

  private nearPiles() {
    // Nearest first: the Bag's ground panel shows one pile at a time, starting with the one at your feet.
    const d = (p: { x: number; y: number }) => Math.hypot(p.x - this.me.x, p.y - this.me.y);
    return this.world.loot.piles.filter(p => d(p) <= LOOT_REACH).sort((a, b) => d(a) - d(b));
  }

  /** What a gun's square and card show beyond the item itself. */
  private gunCell(inst: { serial?: string; ammo?: number }): Partial<BagCell> {
    if (!inst.serial) return {};
    const rec = this.world.armory.guns.get(inst.serial);
    const atts: Partial<Record<Mount, string>> = {};
    for (const a of rec?.attachments ?? []) { const m = itemDef(a.id)?.attachment?.mount; if (m) atts[m] = a.id; }
    const held = this.me.guns.find(g => g.serial === inst.serial);
    const kills = Object.values(rec?.kills ?? {}).reduce((a, b) => a + (b ?? 0), 0);
    return { serial: inst.serial, ammo: held ? held.ammo : inst.ammo, atts, kills, name: rec?.name ?? undefined, ...(rec?.skin ? { skin: rec.skin } : {}) };
  }

  bagView(): BagView {
    const me = this.me, w = this.world, size = sizer(w), extra = (i: { serial?: string; ammo?: number }) => this.gunCell(i);
    const { items, equip } = cellsOf(me.inv, uid => size(me.inv.items.get(uid)!), uid => extra(me.inv.items.get(uid)!));
    const ground: BagPile[] = this.nearPiles().map(p => ({
      pile: p.id, of: p.of ? (w.soldiers.get(p.of)?.name ?? p.of) : undefined,
      items: p.items.map(i => { const [cw, ch] = size(i); return { uid: i.uid, id: i.id, qty: i.qty, x: 0, y: 0, w: cw, h: ch, rot: false, ...extra(i) }; }),
    }));
    return { cols: BAG_COLS, rows: bagRows(me.inv), items, equip, ground, scrap: me.scrap ?? 0, armour: me.armour, armourMax: me.maxArmour, using: me.using?.id ?? null, alive: me.alive, hand: me.active };
  }

  /** A Bag screen action: the sim decides (offline here; through the front server when online). */
  bagOp(op: BagOp): boolean {
    if (this.net) { this.net.send('bag', op); return true; }
    return applyBagOp(this.world, this.me, op);
  }

  // ── The gun screen (gunsmith.component.ts) ───────────────────────────────

  private inspecting = false;
  /** Open the gun screen on one of your guns, or shut it (null): the Bag is as you left it underneath. */
  inspect(uid: number | null): void {
    if (uid !== null && !gunView(this.world, this.me, uid)) return;
    this.inspecting = uid !== null;
    if (this.inspecting) { this.letGo(); this.net?.askRecord(); }
    this.host.onInspect(uid);
  }
  /** The gun in a hand, for the Locker's way in. */
  inspectHand(hand: 0 | 1): void {
    const it = [...this.me.inv.items.values()].find(i => i.serial === this.me.guns[hand].serial);
    if (it) this.inspect(it.uid);
  }
  gunView(uid: number): GunView | null { return this.me.alive && !this.me.risen ? gunView(this.world, this.me, uid) : null; }
  gunWith(uid: number, mount: Mount, id: string | null) { return numbersWith(this.world, this.me, uid, mount, id); }
  gunShot(v: GunView, w: number, h: number): Promise<GunShot | null> { return this.view.gunShot(v.weapon, v.mounts.flatMap(m => (m.att ? [[m.mount, m.att] as const] : [])), v.skin.color ? skinDef(v.skin.id) : undefined, w, h); }
  /** A patterned skin as a CSS background; '' for a plain one. */
  skinArt(id: string): string { const s = skinDef(id); return s ? finishSwatch(s) : ''; }
  gunRoom(): Promise<HTMLCanvasElement | null> { return this.view.gunRoom(); }
  nameGun(uid: number, raw: string): boolean { return this.bagOp({ op: 'name', uid, name: cleanName(raw, GUN_NAME_MAX) ?? '' }); }

  // ── The zombie maker (zombie-maker.component.ts) ─────────────────────────

  private making = false;
  /** Make your own zombie: over whatever is open, which is as you left it afterwards. */
  openZombieMaker(): void { this.making = true; this.letGo(); this.host.onZombieMaker(true); }
  closeZombieMaker(): void {
    if (!this.making) return;
    this.making = false;
    this.bring();
    this.view.closeCloset();
    this.host.onZombieMaker(false);
  }
  zombieShot(look: ZombieLook, w: number, h: number, turn: number, time: number, near?: Closeup): Promise<HTMLCanvasElement | null> { return this.view.zombieShot(look, w, h, turn, time, near); }

  /** Every pulse of the heartbeat sensor: who is near (offline the sim answers; online the server sends it). */
  private pulse(): void {
    const now = this.world.time;
    if (now - this.beat.at < HEARTBEAT_PULSE_S) return;
    this.beat = { blips: this.net ? this.net.beat.splice(0) : heartbeat(this.world, this.me), at: now };
  }

  /**
   * The sensor's screen, Modern Warfare 3 style: a small round scope at the bottom centre, you in the
   * middle, aim up; each pulse lights the blips, which fade until the next one. Only while the gun in
   * hand carries a sensor.
   */
  /**
   * Playing a zombie: you smell the living (Left 4 Dead's infected see survivors through walls). A red
   * claw-mark arrow round you points at the nearest living soldier outside the safe zones, brighter the
   * closer they are, and whoever your next swipe would leap at gets a red ring at their feet.
   */
  private drawScent(): void {
    const g = this.ctx, me = this.me;
    let near: Soldier | null = null, best = Infinity;
    for (const o of this.world.soldiers.values()) {
      if (o === me || !o.alive || o.risen || o.inSafe) continue;
      const d = Math.hypot(o.x - me.x, o.y - me.y);
      if (d < best) { best = d; near = o; }
    }
    const pulse = 0.5 + 0.5 * Math.sin(this.world.time * 6);
    g.save();
    // You smell the living through the dark and walls nearby: a faint red ring at each one's feet.
    for (const o of this.world.soldiers.values()) {
      if (o === me || !o.alive || o.risen || o.inSafe || Math.hypot(o.x - me.x, o.y - me.y) > SCENT_RANGE) continue;
      const p = this.view.toScreen(o.x, o.y);
      g.fillStyle = `rgba(220,30,20,${0.32 + 0.18 * pulse})`;
      g.beginPath(); g.ellipse(p.x, p.y, 18, 9, 0, 0, Math.PI * 2); g.fill();
    }
    const prey = risenPrey(this.world, me);
    if (prey) {
      const p = this.view.toScreen(prey.x, prey.y);
      g.strokeStyle = `rgba(230,40,30,${0.55 + 0.45 * pulse})`; g.lineWidth = 3;
      g.beginPath(); g.ellipse(p.x, p.y, 22, 11, 0, 0, Math.PI * 2); g.stroke();
    }
    // Online the browser only knows whom you see: the server says roughly where the nearest one is.
    const smell = near ?? (this.round?.scent ? { x: this.round.scent[0], y: this.round.scent[1] } : null);
    if (smell && best > RISEN.reach + RISEN.lunge) {
      const o = this.view.toScreen(me.x, me.y);
      const q = this.view.toScreen(smell.x, smell.y);
      const a = Math.atan2(q.y - o.y, q.x - o.x);
      const close = Math.max(0, 1 - best / (TILE * 40));
      const r = 58, x = o.x + Math.cos(a) * r, y = o.y + Math.sin(a) * r;
      g.translate(x, y); g.rotate(a);
      g.fillStyle = `rgba(220,40,30,${0.35 + 0.4 * close + 0.25 * pulse})`;
      g.strokeStyle = 'rgba(20,0,0,0.8)'; g.lineWidth = 2;
      g.beginPath(); g.moveTo(14, 0); g.lineTo(-8, -10); g.lineTo(-3, 0); g.lineTo(-8, 10); g.closePath();
      g.fill(); g.stroke();
    }
    g.restore();
  }

  private drawHeartbeat(): void {
    if (this.world.battle || !this.hasMap()) return;
    const g = this.ctx, r = 46;
    const cx = this.w / 2, cy = this.h - (this.host.touch ? 70 : 62);
    const k = Math.max(0, 1 - (this.world.time - this.beat.at) / HEARTBEAT_PULSE_S);
    g.save();
    g.fillStyle = 'rgba(6,14,8,0.72)'; g.strokeStyle = 'rgba(120,200,120,0.55)'; g.lineWidth = 2;
    g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fill(); g.stroke();
    g.strokeStyle = `rgba(120,220,120,${0.25 + 0.5 * k})`; g.lineWidth = 1;
    g.beginPath(); g.arc(cx, cy, r * (1 - k), 0, Math.PI * 2); g.stroke();
    // Rotate so your aim points up the scope.
    const a = -this.me.aim - Math.PI / 2;
    for (const b of this.beat.blips) {
      const dx = b.x - this.me.x, dy = b.y - this.me.y;
      const d = Math.min(1, Math.hypot(dx, dy) / HEARTBEAT_RANGE) * (r - 5);
      const ang = Math.atan2(dy, dx) + a;
      g.fillStyle = b.dead ? `rgba(140,220,90,${0.3 + 0.7 * k})` : `rgba(240,70,60,${0.3 + 0.7 * k})`;
      g.beginPath(); g.arc(cx + Math.cos(ang) * d, cy + Math.sin(ang) * d, b.dead ? 2.5 : 3.5, 0, Math.PI * 2); g.fill();
    }
    g.fillStyle = '#e8dcc4'; g.beginPath(); g.arc(cx, cy, 2.5, 0, Math.PI * 2); g.fill();
    g.restore();
  }

  /** What a pile is called: its best item, and how many more lie with it; a dead soldier's bag by its owner. */
  private pileName(p: World['loot']['piles'][number]): { label: string; color: string } {
    const t = this.host.t, rarity = bestRarity(this.world, p), color = RARITY_COLOR[rarity];
    if (p.of) return { label: p.of === ME ? t('warfare.loot.yourBag') : t('warfare.loot.bagOf', { name: this.world.soldiers.get(p.of)?.name ?? this.net?.nameOf(p.of) ?? '?' }), color };
    const best = p.items.find(i => (itemDef(i.id)?.rarity ?? 'common') === rarity) ?? p.items[0];
    return { label: this.itemName(best) + (p.items.length > 1 ? `  +${p.items.length - 1}` : ''), color };
  }

  private itemName(i: World['loot']['piles'][number]['items'][number]): string {
    const head = i.head === undefined ? undefined : this.world.bounties.heads.get(i.head);
    return head ? this.host.t('warfare.bounty.headOf', { name: head.name }) : this.host.t(`warfare.item.${i.id}`) + (i.qty > 1 ? ` x${i.qty}` : '');
  }

  /** Loot you can see, Diablo-style: its name on the ground in its rarity colour. The pile at your feet has the prompt instead. */
  private drawLoot(): void {
    if (!this.me.alive) return;
    const g = this.ctx, mine = this.me.risen ? null : nearestPile(this.world, this.me.x, this.me.y);
    for (const p of this.world.loot.piles) {
      if (p === mine || !this.onScreen(p.x, p.y) || !this.sees(p.x, p.y, 0.2)) continue;
      const pt = this.view.toScreen(p.x, p.y, 0.15), { label, color } = this.pileName(p);
      g.font = '600 12px Alegreya, Georgia, "Times New Roman", serif';
      const tw = g.measureText(label).width + 12;
      g.fillStyle = 'rgba(8,6,5,0.72)';
      g.fillRect(pt.x - tw / 2, pt.y - 22, tw, 17);
      g.fillStyle = color;
      g.beginPath(); g.moveTo(pt.x, pt.y - 3); g.lineTo(pt.x + 4, pt.y + 1); g.lineTo(pt.x, pt.y + 5); g.lineTo(pt.x - 4, pt.y + 1); g.fill();
      text(g, label, pt.x, pt.y - 9, 12, color, 'center');
    }
  }

  /** A small brass mark over what you could search close by, or nobody knows the kitchen and the wreck hold anything. */
  private drawStashes(): void {
    const me = this.me, { map, loot, time } = this.world, n = map.size, g = this.ctx, R = Math.ceil(STASH_MARK / TILE);
    const at = nearestCrate(this.world, me.x, me.y), cx = Math.floor(me.x / TILE), cy = Math.floor(me.y / TILE);
    for (let ty = Math.max(0, cy - R); ty <= Math.min(n - 1, cy + R); ty++) for (let tx = Math.max(0, cx - R); tx <= Math.min(n - 1, cx + R); tx++) {
      const i = ty * n + tx, x = (tx + 0.5) * TILE, y = (ty + 0.5) * TILE, d = Math.hypot(x - me.x, y - me.y);
      if (i === at || d > STASH_MARK || !holdsLoot(map, i) || (loot.crates.get(i) ?? 0) > time || !lineOfSight(this.world, me.x, me.y, x, y, STANCES.stand.eye, 1.5)) continue;
      const p = this.view.toScreen(x, y, 1.15), r = 4.5;
      g.globalAlpha = Math.min(1, (STASH_MARK - d) / (TILE * 1.5)) * (0.75 + 0.25 * Math.sin(time * 3 + i));
      g.beginPath(); g.moveTo(p.x, p.y - r); g.lineTo(p.x + r, p.y); g.lineTo(p.x, p.y + r); g.lineTo(p.x - r, p.y); g.closePath();
      g.lineWidth = 3; g.strokeStyle = '#000'; g.stroke();
      g.fillStyle = '#ffce60'; g.fill();
    }
    g.globalAlpha = 1;
  }

  /** Beside a crate or loot: the key on it, and for a pile what is in it. Returns true when it drew a hint. */
  private drawLootHint(): boolean {
    const me = this.me, t = this.host.t, g = this.ctx;
    const pile = nearestPile(this.world, me.x, me.y), at = lootAtHand(this.world, me);
    if (!at && (!pile || hasRoomFor(this.world, me, pile))) return false; // nothing here, or the door is nearer
    const room = !!at?.pile, crate = at?.crate ?? null;
    if (crate !== null) {
      const n = this.world.map.size;
      this.prompt((crate % n + 0.5) * TILE, (Math.floor(crate / n) + 0.5) * TILE, 1.2, 'E', t('warfare.loot.search'));
    }
    if (!pile) return crate !== null;
    const one = pile.items.length === 1 && !pile.of, name = this.pileName(pile);
    // Below your feet, where it hides neither you nor whoever is coming.
    const touch = this.host.touch;
    const plate = this.prompt(pile.x, pile.y, -0.75, 'E', room ? (one ? name.label : t('warfare.loot.take')) : t('warfare.loot.full'), { off: !room, color: one ? name.color : undefined });
    if (one) return true;
    // The list goes beside the plate, best first.
    const rows = [...pile.items].sort((a, b) => rarityRank(itemDef(b.id)?.rarity ?? 'common') - rarityRank(itemDef(a.id)?.rarity ?? 'common'));
    const lines = rows.slice(0, PILE_LINES).map(i => ({ s: this.itemName(i), c: RARITY_COLOR[itemDef(i.id)?.rarity ?? 'common'] }));
    if (rows.length > PILE_LINES) lines.push({ s: `+${rows.length - PILE_LINES}`, c: '#b8ae9a' });
    const px = touch ? 13 : 14, step = px + 4;
    g.font = `600 ${px}px Alegreya, Georgia, "Times New Roman", serif`;
    const w = Math.max(...lines.map(l => g.measureText(l.s).width)) + 16, h = lines.length * step + 8;
    const x0 = plate.x1 + 6 + w < this.w - 8 ? plate.x1 + 6 : plate.x0 - w - 6, y0 = Math.min(this.h - h - 8, plate.y1 - h);
    g.fillStyle = 'rgba(8,6,5,0.8)'; g.fillRect(x0, y0, w, h);
    lines.forEach((l, i) => text(g, l.s, x0 + 8, y0 + px + 3 + i * step, px, l.c));
    return true;
  }

  /** How worn the UI is: 0 fresh … 5 after ten days of this life (client/grime.ts). The Locker reads it too. */
  wear(): number {
    return this.wearForce ?? (this.living ? wearLevel(this.world.time - this.lifeStart) : 0);
  }

  /** Playing a zombie: the screen rots green from the edges in. */
  private drawRot(): void {
    const g = this.ctx;
    const r = g.createRadialGradient(this.w / 2, this.h / 2, Math.min(this.w, this.h) * 0.22, this.w / 2, this.h / 2, Math.max(this.w, this.h) * 0.7);
    r.addColorStop(0, 'rgba(40,90,20,0)');
    r.addColorStop(0.6, 'rgba(40,90,20,0.22)');
    r.addColorStop(1, 'rgba(18,48,8,0.75)');
    g.fillStyle = r;
    g.fillRect(0, 0, this.w, this.h);
  }

  private notice(): { text: string; tone: ChipTone } | null {
    const t = this.host.t;
    const me = this.me;
    const now = this.world.time;
    if (this.net && this.net.status !== 'online') return { text: t(`warfare.net.${this.net.loss ?? this.net.status}`, { s: this.net.waited }), tone: 'warn' };
    if (this.field) return battleNotice(this.world, this.field, me, t);
    if (this.round) return siegeNotice(this.round, me, now, t);
    // In the plant's glow without a mask nothing else matters; otherwise the clock and the bag.
    if (this.trip) return irradiated(now, me.x, me.y) && !masked(me) ? { text: t('warfare.melt.in'), tone: 'alert' } : raidNotice(this.trip, now, t, this.host.touch);
    if (me.risen) return { text: t(this.host.touch ? 'warfare.risenTouch' : 'warfare.risen', { s: Math.max(0, Math.ceil(me.risen.until - now)), n: me.risen.kills }), tone: 'alert' };
    const { drop, mark } = this.world.supply;
    if (mark?.id === ME) return { text: t('warfare.supply.marked', { time: clock(mark.until - now) }), tone: 'alert' };
    // Breathing this kills: it comes before everything else about where you are.
    if (irradiated(now, me.x, me.y)) return { text: t(masked(me) ? 'warfare.melt.masked' : 'warfare.melt.in'), tone: 'alert' };
    const brought = this.shown && !this.world.raid ? homeWord(performance.now(), t) : null;
    if (brought) return brought;
    // Your first time as a creature: its keys, before anything that can wait.
    const form = this.formHints.now && formOf(me);
    if (form) return { text: t(`warfare.guide.form.${this.formHints.now}${this.host.touch ? 'Touch' : ''}`, { name: t(`warfare.item.form_${form}`), hit: t(`warfare.form.${form}.hit`), move: t(`warfare.form.${form}.move`) }), tone: 'info' };
    const point = this.pointNotice();
    if (point) return point;
    if (!me.inSafe && now < me.combatUntil) return { text: t('warfare.tagged', { s: Math.ceil(me.combatUntil - now) }), tone: 'alert' };
    const sack = this.carrying();
    if (sack.length) return { text: t(this.trades ? 'warfare.bounty.carryHome' : 'warfare.bounty.carry', { name: sack.map(h => h.name).join(', ') }), tone: 'warn' };
    const { index, closesIn } = activeOutpost(now);
    const o = OUTPOSTS[index];
    if (closesIn < OUTPOST_WARN_S) {
      const next = OUTPOSTS[(index + 1) % OUTPOSTS.length];
      return { text: t('warfare.outpost.closing', { name: t(`warfare.outpost.${o.id}`), time: clock(closesIn), next: t(`warfare.outpost.${next.id}`) }), tone: 'warn' };
    }
    if (me.inSafe && me.input.fire) return { text: t('warfare.noFire'), tone: 'warn' };
    if (now < this.rationUntil) return { text: t('warfare.ration'), tone: 'info' };
    if (this.skinReady && now < this.skinReady.until) return { text: t('warfare.skin.ready', { gun: t(`warfare.gun.${this.skinReady.gun}`), skin: t(`warfare.skin.${this.skinReady.skin}`) }), tone: 'info' };
    if (this.host.touch && this.atRoad()) return null; // on a phone the words would lie over the gate's button
    const pal = this.guide.next.friend;
    if (pal) return { text: t(`warfare.next.team${this.host.touch ? 'Touch' : ''}`, { name: pal.name }), tone: 'info' };
    if (this.guide.step) return { text: t(`warfare.guide.${this.guide.step}${this.host.touch ? 'Touch' : ''}`), tone: 'info' };
    const { king } = this.world.king;
    if (king && now < king.rises) return { text: t('warfare.king.warn', { time: clock(king.rises - now) }), tone: 'alert' };
    if (drop && now < drop.lands) return { text: t('warfare.supply.inbound', { time: clock(drop.lands - now) }), tone: 'warn' };
    if (this.guide.next.step) return { text: t(`warfare.next.${this.guide.next.step}`, { n: this.guide.next.pay }), tone: 'info' }; // its arrow is up: the words stay with it
    const far = this.beyond.notice(this.net?.places, now, me.inSafe && this.trades && now >= me.combatUntil && !this.atRoad() && !this.killLine && !this.bag.isOpen);
    if (far) return { text: far, tone: 'info' };
    if (now < me.shieldUntil) return { text: t('warfare.shield'), tone: 'warn' };
    const sky = weatherAt(now);
    if (sky.untilChange < WEATHER.warn && sky.next !== sky.sky) return { text: t(`warfare.sky.soon.${sky.next}`, { time: clock(sky.untilChange) }), tone: 'warn' };
    // In Haven the quiet line takes turns: what is left to do today, then the outposts.
    const left = me.inSafe && Math.floor(now / 8) % 2 ? this.todayView().goals.find(c => c.n < c.need) : undefined;
    // And, for somebody who never took one, what the banners in the streets are for.
    if (me.inSafe && Math.floor(now / 8) % 4 === 2 && !bannerOf(me).caps) return { text: t('warfare.point.hint'), tone: 'info' };
    const season = me.inSafe && Math.floor(now / 8) % 8 === 4 ? this.season().season : null;
    if (season?.n) return { text: t('warfare.season.chip', { n: season.n, name: t(`warfare.season.${season.n === 1 ? 1 : 'more'}`), rank: t(`warfare.rank.${SEASON_RANKS[rankOf(season.mine.pts)].id}`), pts: season.mine.pts.toLocaleString() }), tone: 'info' };
    if (left) return { text: t('warfare.today.chip', { what: this.goal(left.id), n: left.n, need: left.need }), tone: 'info' };
    const day = clockAt(now);
    if (king && !left) return { text: t('warfare.king.about', { time: clock(king.until - now) }), tone: 'warn' };
    if (day.night) return { text: t('warfare.night', { time: clock(day.untilChange) }), tone: 'info' };
    if (day.untilChange < NIGHT_WARN_S) return { text: t('warfare.nightFalls', { time: clock(day.untilChange) }), tone: 'warn' };
    return { text: t('warfare.outpost.safeNow', { name: t(`warfare.outpost.${o.id}`), time: clock(closesIn) }), tone: 'info' };
  }

  /**
   * Hit direction (owner, 2026-12-18): a red arc round your soldier pointing at whoever shot you; a silenced
   * gun gives only a wide, faint arc. Each fades out over 1.6 s.
   */
  private drawHitArcs(): void {
    if (!this.hitArcs.length) return;
    const g = this.ctx;
    const me = this.view.toScreen(this.me.x, this.me.y, 0.5);
    const r = Math.min(this.w, this.h) * 0.24;
    const dt = this.lastFrameDt;
    this.hitArcs = this.hitArcs.filter(h => (h.age += dt) < 1.6);
    for (const h of this.hitArcs) {
      // Bearing on screen: project a point 100 px toward the shooter.
      const p = this.view.toScreen(this.me.x + Math.cos(h.a) * 100, this.me.y + Math.sin(h.a) * 100, 0.5);
      const sa = Math.atan2(p.y - me.y, p.x - me.x);
      const half = h.wide ? Math.PI / 3 : Math.PI / 9;
      const fade = Math.min(1, (1.6 - h.age) / 0.6) * (h.wide ? 0.45 : 0.9);
      g.save();
      g.lineCap = 'round';
      g.strokeStyle = `rgba(210,30,24,${fade})`;
      g.shadowColor = 'rgba(255,40,30,0.8)';
      g.shadowBlur = 12;
      g.lineWidth = h.wide ? 10 : 7;
      g.beginPath();
      g.arc(me.x, me.y, r, sa - half, sa + half);
      g.stroke();
      if (!h.wide) {
        // A small arrowhead at the arc's middle, pointing out toward the shooter.
        const tx = me.x + Math.cos(sa) * (r + 14), ty = me.y + Math.sin(sa) * (r + 14);
        g.fillStyle = `rgba(230,40,30,${fade})`;
        g.beginPath();
        g.moveTo(tx, ty);
        g.lineTo(me.x + Math.cos(sa - 0.07) * (r + 2), me.y + Math.sin(sa - 0.07) * (r + 2));
        g.lineTo(me.x + Math.cos(sa + 0.07) * (r + 2), me.y + Math.sin(sa + 0.07) * (r + 2));
        g.fill();
      }
      g.restore();
    }
  }

  /**
   * Ammo is a small number by the crosshair (owner, 2026-12-18). Desktop: a small crosshair at the mouse
   * with "24 / 30" beside it; phones: next to the aim stick. Reloading shows as a thin ring filling up.
   */
  private drawCross(): void {
    const g = this.ctx, cx = this.mouseX, cy = this.mouseY;
    g.strokeStyle = 'rgba(232,216,176,0.85)'; g.lineWidth = 2;
    g.beginPath();
    for (const [a, b, c, d] of [[0, -14, 0, -5], [0, 5, 0, 14], [-14, 0, -5, 0], [5, 0, 14, 0]]) { g.moveTo(cx + a, cy + b); g.lineTo(cx + c, cy + d); }
    g.stroke();
  }

  private drawAmmo(alive: boolean): void {
    const g = this.ctx;
    const me = this.me;
    const on = alive ? beastOn(me) : null;
    if (on) { this.drawPaws(on); return; }
    const gun = me.guns[me.active];
    const st = handStats(this.world, me);
    const reload = me.reloadUntil > 0 ? Math.max(0, Math.min(1, 1 - (me.reloadUntil - this.world.time) / st.reloadS)) : null;
    let x: number, y: number, ring: number;
    if (this.host.touch) {
      const s = this.aimStick;
      const ox = s ? s.ox : this.w - 90, oy = s ? s.oy : this.h - 90;
      ring = 58;
      x = ox - ring - 8; y = oy + 5;
      if (this.h < 600) { x = ox + 26; y = oy - ring - 10; } // on its side, the buttons fill the space beside the stick
      if (!alive) return;
      if (reload !== null) this.ring(ox, oy, ring, reload);
    } else {
      const cx = this.mouseX, cy = this.mouseY;
      this.drawCross();
      ring = 19;
      if (reload !== null) this.ring(cx, cy, ring, reload);
      x = cx + 24; y = cy + 12;
    }
    if (!alive) return;
    const low = gun.ammo <= Math.ceil(st.magazine * 0.2);
    const align: CanvasTextAlign = this.host.touch ? 'right' : 'left';
    g.font = '600 13px Alegreya, Georgia, "Times New Roman", serif';
    // Rounds in the magazine / rounds of that calibre left in the bag.
    const left = reserveAmmo(me);
    const tail = ` / ${Number.isFinite(left) ? left : '∞'}`;
    const tw = g.measureText(tail).width;
    if (align === 'left') {
      text(g, String(gun.ammo), x, y, 16, low ? '#e8574a' : '#d9c08a', 'left');
      g.font = '600 16px Alegreya, Georgia, "Times New Roman", serif';
      text(g, tail, x + g.measureText(String(gun.ammo)).width, y, 13, '#7a6a52', 'left');
    } else {
      text(g, tail, x, y, 13, '#7a6a52', 'right');
      text(g, String(gun.ammo), x - tw, y, 16, low ? '#e8574a' : '#d9c08a', 'right');
    }
    this.drawAsh(x, y - (this.host.touch && this.h < 600 ? 20 : 21), align);
    // What the throw key throws, under the rounds; a phone has it on the button.
    const held = this.host.touch ? undefined : inHand(me);
    if (held) text(g, `G  ${this.host.t(`warfare.item.${held.id}`)}${held.qty > 1 ? ` ×${held.qty}` : ''}`, x, y + 16, 12, '#8d7a5c', 'left');
    const other = held && this.otherThrowable();
    if (other) text(g, `T  ${this.host.t(`warfare.item.${other.id}`)}`, x, y + 31, 12, '#6f6049', 'left');
  }

  /** A creature has no gun: where the rounds stood, what its two keys do, and the seconds until the big one is ready again. */
  private drawPaws(on: BeastOn): void {
    const g = this.ctx, t = this.host.t, touch = this.host.touch, hit = t(`warfare.form.${on.id}.hit`), move = t(`warfare.form.${on.id}.move`);
    const wait = Math.max(0, on.moveAt - this.world.time);
    if (touch) {
      // The big move is on its own button.
      const s = this.aimStick, ox = s ? s.ox : this.w - 90, oy = s ? s.oy : this.h - 90;
      if (this.h < 600) text(g, hit, ox + 26, oy - 68, 15, BEAST_COLOR, 'right'); else text(g, hit, ox - 66, oy + 5, 15, BEAST_COLOR, 'right');
      return;
    }
    this.drawCross();
    const x = this.mouseX + 24, y = this.mouseY + 12;
    text(g, `${t('warfare.form.click')}: ${hit}`, x, y, 15, BEAST_COLOR, 'left');
    text(g, `G: ${move}${wait > 0.05 ? ` (${Math.ceil(wait)})` : ''}`, x, y + 18, 15, wait > 0.05 ? '#8d8270' : BEAST_COLOR, 'left');
  }

  /** A thin ring filling clockwise from the top. */
  private ring(x: number, y: number, r: number, frac: number): void {
    const g = this.ctx;
    g.lineWidth = 2;
    g.strokeStyle = 'rgba(0,0,0,0.55)';
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.stroke();
    g.strokeStyle = 'rgba(232,140,60,0.95)';
    g.beginPath(); g.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + frac * Math.PI * 2); g.stroke();
  }

  /** A thumb stick in the HUD's iron: a dark socket in a riveted iron ring, a worn bronze knob. */
  private drawStick(stick: Stick | null, homeX: number, homeY: number): void {
    const g = this.ctx;
    const ox = stick ? stick.ox : homeX, oy = stick ? stick.oy : homeY;
    const R = 52;
    g.save();
    g.globalAlpha = stick ? 0.95 : 0.7;
    const socket = g.createRadialGradient(ox, oy - 8, 6, ox, oy, R);
    socket.addColorStop(0, 'rgba(30,24,19,0.55)');
    socket.addColorStop(1, 'rgba(6,5,4,0.8)');
    g.fillStyle = socket;
    g.beginPath(); g.arc(ox, oy, R, 0, Math.PI * 2); g.fill();
    g.lineWidth = 7; g.strokeStyle = '#0a0807';
    g.beginPath(); g.arc(ox, oy, R + 1, 0, Math.PI * 2); g.stroke();
    const rim = g.createLinearGradient(ox, oy - R, ox, oy + R);
    rim.addColorStop(0, '#8a7458'); rim.addColorStop(0.5, '#4a3c2e'); rim.addColorStop(1, '#241c15');
    g.lineWidth = 4; g.strokeStyle = rim;
    g.beginPath(); g.arc(ox, oy, R + 1, 0, Math.PI * 2); g.stroke();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      g.fillStyle = '#1a140f'; g.beginPath(); g.arc(ox + Math.cos(a) * (R + 1), oy + Math.sin(a) * (R + 1), 2.6, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#b09068'; g.beginPath(); g.arc(ox + Math.cos(a) * (R + 1) - 0.6, oy + Math.sin(a) * (R + 1) - 0.6, 1.2, 0, Math.PI * 2); g.fill();
    }
    const v = stick ? stickVector(stick) : { x: 0, y: 0 };
    const kx = ox + v.x * R, ky = oy + v.y * R, kr = 22;
    g.fillStyle = 'rgba(0,0,0,0.55)'; g.beginPath(); g.arc(kx + 2, ky + 4, kr, 0, Math.PI * 2); g.fill();
    const knob = g.createRadialGradient(kx - 7, ky - 8, 2, kx, ky, kr);
    knob.addColorStop(0, '#c9a878'); knob.addColorStop(0.45, '#7a5f42'); knob.addColorStop(1, '#2a2018');
    g.fillStyle = knob; g.beginPath(); g.arc(kx, ky, kr, 0, Math.PI * 2); g.fill();
    g.lineWidth = 2; g.strokeStyle = '#0a0807'; g.stroke();
    g.restore();
  }

  // ── Input ────────────────────────────────────────────────────────────────

  private bindInput(): void {
    const on = <K extends keyof WindowEventMap>(target: Window | HTMLElement, type: K, fn: (e: WindowEventMap[K]) => void, opts?: AddEventListenerOptions) => {
      target.addEventListener(type, fn as EventListener, opts);
      this.cleanups.push(() => target.removeEventListener(type, fn as EventListener, opts));
    };
    // The canvas can change size without the window doing so (the consent bar docking below it).
    const ro = new ResizeObserver(() => this.resize());
    ro.observe(this.canvas);
    this.cleanups.push(() => ro.disconnect());
    on(window, 'keydown', e => {
      if (this.making) { if (e.code === 'Escape') { e.preventDefault(); this.closeZombieMaker(); } return; }
      // Esc closes the inventory first (owner, 2026-12-19); only with nothing open does it bring up the menu.
      if (e.code === 'Escape' && this.watching) { e.preventDefault(); this.stopWatch(); return; }
      const pit = this.pit;
      if (e.code === 'Escape' && pit) { e.preventDefault(); if (pit === 'watch') this.arena({ op: 'arena', do: 'leave' }); return; }
      if (this.treeOpen && (e.code === 'Escape' || (e.code === 'KeyK' && !e.repeat))) { e.preventDefault(); this.setSkills(false); return; }
      if (this.inspecting && ['Escape', 'KeyB', 'KeyI', 'Tab'].includes(e.code)) {
        e.preventDefault();
        this.inspect(null);
        if (e.code !== 'Escape') this.bag.setOpen(false);
        return;
      }
      if (e.code === 'Escape') { if (this.bag.isOpen) { e.preventDefault(); this.bag.setOpen(false); } else this.host.onMenu(); return; }
      if ((e.target as HTMLElement)?.closest?.('button, a, input, select')) return;
      this.net?.comeBack();
      if (this.menu || this.treeOpen || this.atGate) return;
      if (this.watching) {
        if (e.repeat) return;
        if (e.code === 'KeyE') this.stopWatch();
        else if (e.code === 'KeyN' || e.code === 'KeyD' || e.code === 'ArrowRight' || e.code === 'Space') { e.preventDefault(); this.nextWatch(); }
        return;
      }
      // In the pit: walk, shoot, reload, swap and crouch. Your bag, grenades and the doors stay outside.
      if (pit === 'watch' || (pit && !PIT_KEYS.has(e.code))) { if (e.code === 'Tab' && pit === 'fight') e.preventDefault(); return; }
      if (e.code === 'Enter' || e.code === 'NumpadEnter') { e.preventDefault(); this.keys.clear(); this.chat.open(); return; }
      this.keys.add(e.code);
      if (e.code === 'Digit1') this.pressedSwap = 0;
      if (e.code === 'Digit2') this.pressedSwap = 1;
      if (e.code === 'Digit3' && !e.repeat) this.drawSpare();
      if (this.world.battle && !e.repeat && this.battleKey(e.code)) return;
      if (!e.repeat && this.cards.key(e.code)) return;
      if (e.code === 'KeyK' && !e.repeat) { this.setSkills(true); return; }
      // Kept until the next step, so a quick press counts on a slow frame too.
      if (e.code === 'KeyG' && !e.repeat) this.pressedThrow = true;
      if (e.code === 'KeyT' && !e.repeat) this.nextThrow();
      if (e.code === 'KeyV' && !e.repeat) this.pressedHit = true;
      if (e.code === 'KeyH' && !e.repeat) this.heal();
      if (e.code === 'KeyX' && !e.repeat) this.pressedMorph = true;
      const go = e.code === 'KeyE' ? this.useHere() : null;
      if (go) { this.keys.delete(e.code); if (!e.repeat) go(); return; }
      if (e.code === 'KeyE' && !e.repeat) this.pressedUse = true;
      if (e.code === 'KeyQ') this.pressedSwap = this.me.active === 0 ? 1 : 0;
      if (e.code === 'KeyC') this.pressedStance = this.me.stance === 'crouch' ? 'stand' : 'crouch';
      if (e.code === 'KeyM' && !e.repeat && !this.hasMap()) { this.host.onWorld(); return; }
      if (e.code === 'KeyM' && this.hasMap()) this.mapOpen = !this.mapOpen;
      if (this.bag.key(e.code)) return;
      if (e.code === 'KeyB' || e.code === 'KeyI' || e.code === 'Tab') { e.preventDefault(); this.bag.setOpen(!this.bag.isOpen); }
      if (e.code === 'KeyZ') this.pressedStance = this.me.stance === 'prone' ? 'stand' : 'prone';
      if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
    });
    on(window, 'keyup', e => this.keys.delete(e.code));
    on(window, 'pagehide', () => this.save());
    on(window, 'blur', () => { this.letGo(); this.save(); });
    on(window, 'focus', () => this.stillMine());
    const seen = () => { if (document.hidden) this.save(); else this.stillMine(); };
    document.addEventListener('visibilitychange', seen);
    this.cleanups.push(() => document.removeEventListener('visibilitychange', seen));

    const c = this.canvas;
    on(c, 'contextmenu', e => e.preventDefault());
    on(c, 'pointerdown', e => {
      this.net?.comeBack();
      if (this.watching) return;
      // In a safe zone, a click or tap on a soldier's name tag invites them to your party.
      const hit = this.tagHits.find(h => e.clientX >= h.x0 && e.clientX <= h.x1 && e.clientY >= h.y0 && e.clientY <= h.y1);
      if (hit && this.me.inSafe) { this.social.invite(hit.id); return; }
      if (e.pointerType === 'touch') {
        // The prompt on a crate, a door or a trader is a button for the thumb.
        const p = this.prompts.find(q => e.clientX >= q.x0 && e.clientX <= q.x1 && e.clientY >= q.y0 && e.clientY <= q.y1);
        if (p) {
          if (p.hold) { this.promptHeld = e.pointerId; this.holdUse(true); c.setPointerCapture(e.pointerId); } else this.press('use');
          return;
        }
        const stick = { id: e.pointerId, ox: e.clientX, oy: e.clientY, x: e.clientX, y: e.clientY };
        if (e.clientX < this.w / 2) this.moveStick ??= stick; else this.aimStick ??= stick;
        c.setPointerCapture(e.pointerId);
        return;
      }
      this.mouseX = e.clientX; this.mouseY = e.clientY;
      if (e.button === 0) this.mouseDown = true;
    });
    on(c, 'pointermove', e => {
      if (e.pointerType === 'touch') {
        for (const s of [this.moveStick, this.aimStick]) if (s && s.id === e.pointerId) { s.x = e.clientX; s.y = e.clientY; }
        return;
      }
      this.mouseX = e.clientX; this.mouseY = e.clientY;
    });
    const up = (e: PointerEvent) => {
      if (this.promptHeld === e.pointerId) { this.promptHeld = null; this.holdUse(false); }
      if (this.moveStick?.id === e.pointerId) this.moveStick = null;
      if (this.aimStick?.id === e.pointerId) this.aimStick = null;
      if (e.pointerType !== 'touch' && e.button === 0) this.mouseDown = false;
    };
    // On the window: a button pressed over the street may be let go over a panel.
    on(window, 'pointerup', up);
    on(window, 'pointercancel', up);
  }

  // ── Playwright hooks (only when a browser is driven by automation) ──────

  private exposeTestHooks(): void {
    this.world.sky = 'clear'; // the real sky depends on the hour a test happens to run
    (window as unknown as Record<string, unknown>)['__warfare'] = {
      /** Zombies vs Humans: the round as you know it, and jumps in it (offline). */
      siege: () => ({ ...this.round, side: this.me.risen || !this.me.alive ? 'dead' : 'humans', round: this.world.siege?.round, time: this.world.time, crowd: this.world.zombies.map(z => z.kind ?? 'walker') }),
      /** The zone battle as you know it, and jumps in it (offline). */
      battle: () => ({ ...this.field, screen: this.fieldShown, round: this.world.battle?.round, time: this.world.time, crowd: this.world.zombies.length, hp: this.me.hp }),
      battleJump: (to: 'fight' | 'win' | 'lose') => { const b = this.world.battle!; if (to !== 'fight') for (const z of b.zones) { z.owner = SIDES.find(s => (s === sideIn(this.world, ME)) === (to === 'win'))!; z.by = null; } b.until = Math.min(b.until, this.world.time); },
      /** Fight for `side` (with everybody of the side you leave, when `all`), and put a building up on any spot, for pictures. */
      battleSide: (side: 'humans' | 'hive' | 'robots', all = false) => { const b = this.world.battle!, was = sideIn(this.world, ME); for (const id of b.side.keys()) if (id === ME || all && b.side.get(id) === was) b.side.set(id, side); },
      battlePut: (kind: BuildKind, zone: string, k: number, level = 1) => {
        const w = this.world, plan = w.map.battle!, p = plan.zones.find(z => z.id === zone) ?? plan.bases.find(b => b.side === zone)!, s = p.sockets[k];
        const made = putUp(w, w.battle!.buildings, ME, kind, s.x, s.y, Math.atan2(s.y - p.y, s.x - p.x)); made.level = level; made.hp = maxHpOf(made);
      },
      /** What is on your main gun. */
      brought: () => gunRecord(this.world.armory, this.me.guns[0].serial)!.attachments.map(a => a.id).sort(),
      battlePower: (n: number) => { this.world.battle!.power.set(ME, n); },
      /** Stand at a zone (it becomes yours when `mine`), at its spot number `k` when given. */
      battleGo: (zone: string, k?: number, mine = true) => {
        const w = this.world, side = sideIn(w, ME), q = w.battle!.zones.find(z => z.id === zone), p = [...w.map.battle!.zones, ...w.map.battle!.bases].find(z => ('id' in z ? z.id : z.side) === zone)!;
        if (q && mine) { q.owner = side; q.by = null; q.t = 0; }
        const s = k === undefined ? p : p.sockets[k], out = Math.atan2(s.y - p.y, s.x - p.x);
        this.me.x = s.x - Math.cos(out) * TILE * (k === undefined ? 0 : 1.2); this.me.y = s.y - Math.sin(out) * TILE * (k === undefined ? 0 : 1.2);
        this.me.hp = 9999; this.camX = this.me.x; this.camY = this.me.y;
      },
      /** Now: dusk falls, the next wave comes, everybody else dies, or dawn. */
      siegeJump: (to: 'dusk' | 'wave' | 'last' | 'dawn') => {
        const w = this.world, g = w.siege!;
        if (to === 'dusk') w.time = g.until;
        else if (to === 'wave') g.waveAt = 0;
        else if (to === 'dawn') w.time = g.until - 0.1;
        else for (const s of w.soldiers.values()) if (s !== this.me && !s.risen) { s.alive = false; s.respawnAt = w.time + 0.5; g.turned.set(s.id, w.time); rise(w, s, 'siege', 'risen', true); }
      },
      /** The Anvil and the secret (offline): Ash to spend, the gun in hand at a level, and the quest's next step at once. */
      ash: (n: number) => payAsh(this.world, this.me, n),
      forged: (k?: Forged) => { if (k) forge(this.world, this.me, k); return { level: levelInHand(this.world, this.me), ash: ashOf(this.world, ME), mag: handStats(this.world, this.me).magazine }; },
      secret: () => { const q = this.world.siege?.secret; return q ? { ...q, boss: this.world.zombies.find(z => z.id === q.boss) } : null; },
      /** The Anvil has all it wants, and he has fallen: as if you had done it. */
      feedAnvil: () => { const w = this.world, q = w.siege!.secret!; for (let n = q.need - q.fed; n > 0; n--) secretFall(w, { id: -1, x: q.anvil.x, y: q.anvil.y } as Zombie, this.me); },
      layBoss: () => { const w = this.world, z = w.zombies.find(o => o.id === w.siege!.secret!.boss); if (z) secretFall(w, z, this.me); },
      /** Stand beside the Anvil, lantern `i`, drummer `i` or the machine. */
      stageSecret: (at: 'anvil' | 'lantern' | 'drummer' | 'machine', i = 0, off = 1.3) => {
        const q = this.world.siege!.secret!, o = at === 'anvil' ? q.anvil : at === 'machine' ? q.machine : at === 'lantern' ? q.lanterns[i] : q.drummers[i];
        for (let a = Math.PI / 4; a < 7; a += Math.PI / 4) {
          const x = o.x + Math.cos(a) * off * TILE, y = o.y + Math.sin(a) * off * TILE;
          if (circleFree(this.world.map, x, y, SOLDIER_RADIUS)) { this.me.x = x; this.me.y = y; return; }
        }
      },
      /** The Raid as you know it, going in, and jumps in it (offline): into your nearest exit, the last 20 s, no air left, or a zombie that kills you. */
      raid: () => ({ ...raidView(this.world, ME), x: this.me.x, y: this.me.y, time: this.world.time }),
      raidGo: (own: boolean) => this.bagOp({ op: 'raid', do: 'go', own }),
      raidJump: (to: 'exit' | 'late' | 'out' | 'dead') => {
        const w = this.world, me = this.me, r = me.raid!, far = ([x, y]: readonly [number, number]) => Math.hypot(x - me.x, y - me.y);
        if (to === 'exit') { [me.x, me.y] = [...r.exits].sort((a, b) => far(a) - far(b))[0]; this.camX = me.x; this.camY = me.y; }
        else if (to === 'late') r.until = w.time + 20;
        else if (to === 'out') r.until = w.time;
        else { Object.assign(me, { hp: 1, armour: 0, shieldUntil: 0 }); w.zombies.push({ id: 999998, x: me.x + 20, y: me.y, hp: 900, maxHp: 900, heat: 3, targetId: ME, biteAt: 0, wander: 0, noiseX: 0, noiseY: 0, noiseUntil: 0 }); }
      },
      state: () => ({
        x: this.me.x, y: this.me.y, alive: this.me.alive, inSafe: this.me.inSafe, hp: this.me.hp,
        kills: this.me.kills, zombieKills: this.me.zombieKills, ammo: this.me.guns[this.me.active].ammo,
        active: this.me.active, today: this.today, zombies: this.world.zombies.length,
        gun: activeGunSummary(this.world, this.me.id), armour: this.me.armour, scrap: this.me.scrap ?? 0, cutting: this.me.cutting ?? 0, map: this.hasMap(),
        risen: !!this.me.risen, infected: !!this.me.infection, wear: this.wear(), night: clockAt(this.world.time).night, planks: this.me.planks, boarding: this.me.boarding,
        kinds: this.world.zombies.reduce<Record<string, number>>((n, z) => ((n[z.kind ?? 'walker'] = (n[z.kind ?? 'walker'] ?? 0) + 1), n), {}),
      }),
      /** What is in the air or on the ground from a throw, what is in the hand, and how long you are blind. */
      thrown: () => ({ time: this.world.time, live: this.world.arms.live.map(t => t.item), hand: inHand(this.me)?.id ?? null, blind: Math.max(0, (this.me.blindUntil ?? 0) - this.world.time) }),
      /** Hold one sky over the front, or null for the real one. */
      setWeather: (sky: Sky | null) => { this.world.sky = sky ?? undefined; },
      /** Jump to the next lightning (under a storm). */
      nextBolt: () => { const w = this.world; for (let i = 0; i < 400 && !litByBolt(w); i++) w.time += 0.1; return litByBolt(w); },
      tracks: () => this.world.weather.tracks.map(t => ({ x: t.x, y: t.y })),
      /** Jump the world clock to `phase` seconds into the 40-minute day (0–1800 day, 1800–2400 night). */
      setClock: (phase: number) => { const w = this.world; w.time = Math.floor(w.time / 2400) * 2400 + phase; },
      /** Stand by a zone or in a base of the zone battle's map. `off`: tiles from its middle, to the right on screen. */
      goPlace: (id: string, off = 3) => {
        const { zones, bases } = this.world.map.battle!, at = zones.find(z => z.id === id) ?? bases.find(b => b.side === id)!, x = at.x + off * TILE, y = at.y - off * TILE;
        Object.assign(this.me, { x, y, inSafe: false, combatUntil: 0, shieldUntil: Infinity }); this.camX = x; this.camY = y;
        const w = this.world; w.zombies.length = 0; w.spawnCheckAt = Infinity; w.supply.drop = null; w.king.king = null;
      },
      /** Die to the dead right now and rise as a zombie (screenshots and playtests). */
      infect: () => rise(this.world, this.me, 'z:0', 'walker'),
      /** Get bitten and live: the three-minute infection starts (Doc Ivy in Haven cures it). */
      bite: () => { this.me.inSafe = false; infect(this.world, this.me, 'z:0', 'walker'); },
      /** Stand in a street with a Walker and a rival ahead, set up with one piece of the night kit or a gun finish (screenshots). */
      stageKit: (what: 'bare' | 'torch' | 'nvg' | 'thermal' | 'laser' | 'scope' | 'rival-torch' | `skin-${string}`) => {
        const me = this.me, w = this.world, x = MAP_PX / 2 + 640, y = MAP_PX / 2;
        const day = what.startsWith('skin-') || what === 'laser' || what === 'scope';
        w.time = Math.floor(w.time / 2400) * 2400 + (day ? 600 : 2000);
        w.zombies.length = 0; w.spawnCheckAt = Infinity;
        const stand = (s: Soldier, dx: number, dy: number) => Object.assign(s, { x: x + dx, y: y + dy, alive: true, risen: null, infection: null, hp: SOLDIER_HP, inSafe: false, input: idleInput(), shieldUntil: 0, stance: 'stand' });
        stand(me, 0, 0);
        const bots = [...w.soldiers.values()].filter(s => s.id !== ME);
        for (const s of bots) { s.bot = false; s.alive = false; s.respawnAt = Infinity; }
        // Ahead of you, whichever way the pointer has you facing.
        const a = this.lastAim, ahead = (d: number, side: number) => ({ dx: Math.cos(a) * d - Math.sin(a) * side, dy: Math.sin(a) * d + Math.cos(a) * side });
        const foe = ahead(what === 'rival-torch' ? 340 : 210, 0), dead = ahead(130, -50);
        stand(bots[0], foe.dx, foe.dy).aim = a + Math.PI;
        w.zombies.push({ id: 999999, x: x + dead.dx, y: y + dead.dy, hp: 90, maxHp: 90, heat: 2, targetId: null, biteAt: Infinity, wander: 0, noiseX: 0, noiseY: 0, noiseUntil: 0, kind: 'walker' });
        const fit = (s: Soldier, id?: string) => { gunRecord(w.armory, s.guns[s.active].serial)!.attachments = id ? [{ id, dmgPct: 0 }] : []; };
        fit(me, what === 'torch' || what === 'laser' ? what : what === 'scope' ? 'scope_8x' : undefined);
        fit(bots[0], what === 'rival-torch' ? 'torch' : undefined);
        delete me.inv.equip.eyes;
        if (what === 'nvg' || what === 'thermal') {
          addToBag(me.inv, sizer(w), what, 1);
          const it = [...me.inv.items.values()].find(i => i.id === what)!;
          applyBagOp(w, me, { op: 'equip', uid: it.uid, slot: 'eyes' });
        }
        gunRecord(w.armory, me.guns[me.active].serial)!.skin = what.startsWith('skin-') ? what.slice(5) : undefined;
        this.camX = x; this.camY = y;
      },
      /** The nearest crate still full (world px). */
      crate: () => nearestKind(this.world, this.me, 'loot'),
      /** Show the UI at a wear level 0–5 (null = from time alive). */
      setWear: (n: number | null) => { this.wearForce = n; },
      /** Raise a zombie of a kind at a point. */
      addZombie: (kind: ZombieKind, x: number, y: number) => {
        this.world.zombies.push({ id: 800000 + this.world.zombies.length, x, y, hp: 60, maxHp: 60, heat: 3, targetId: null, biteAt: 0, wander: 0, noiseX: 0, noiseY: 0, noiseUntil: 0, kind });
      },
      /** A door or window's state by tile index. */
      opening: (i: number) => { const o = this.world.map.openings?.get(i); return o ? { kind: o.kind, open: o.open, broken: o.broken, planks: o.planks, hp: o.hp } : null; },
      /** Stand by house `n`'s first way in: outside it, or a tile inside (screenshots and playtests). */
      goHouse: (n: number, inside: boolean) => {
        const m = this.world.map, h = m.houses?.[n];
        if (!h) return null;
        const o = m.openings!.get(h.ways[0])!;
        const cx = ((o.i % m.size) + 0.5) * TILE, cy = (Math.floor(o.i / m.size) + 0.5) * TILE;
        const k = inside ? -1.3 : 1.6;
        this.me.x = cx + o.ox * TILE * k; this.me.y = cy + o.oy * TILE * k; this.me.shieldUntil = 0;
        this.lastAim = Math.atan2(-o.oy * (inside ? -1 : 1), -o.ox * (inside ? -1 : 1));
        for (const s of this.world.soldiers.values()) if (s.bot) { s.alive = false; s.respawnAt = Infinity; }
        return { door: o.i, kind: o.kind, x: this.me.x, y: this.me.y, ox: o.ox, oy: o.oy, houses: m.houses!.length };
      },
      /** Put a Walker next to you and you next to it, away from the safe zones, for a kill test. */
      stageZombie: () => {
        const x = MAP_PX / 2 + 640, y = MAP_PX / 2;
        this.me.x = x; this.me.y = y; this.me.shieldUntil = 0;
        for (const s of this.world.soldiers.values()) if (s.bot) { s.alive = false; s.respawnAt = Infinity; }
        this.world.zombies.length = 0;
        this.world.zombies.push({ id: 999999, x: x + 90, y, hp: 40, maxHp: 40, heat: 2, targetId: null, biteAt: 0, wander: 0, noiseX: 0, noiseY: 0, noiseUntil: 0 });
        this.camX = x; this.camY = y;
      },
      /** Rise as a zombie in the street with one bot two tiles east, so the lunge and bite can be played. */
      stageRisen: () => {
        const x = MAP_PX / 2 + 640, y = MAP_PX / 2;
        this.world.zombies.length = 0;
        this.world.spawnCheckAt = Infinity;
        rise(this.world, this.me, 'z:0', 'walker');
        this.me.x = x; this.me.y = y;
        let first = true;
        for (const s of this.world.soldiers.values()) {
          if (!s.bot) continue;
          if (first) { s.alive = true; s.x = x + 2 * TILE; s.y = y; s.inSafe = false; s.shieldUntil = 0; s.hp = SOLDIER_HP; s.risen = null; s.bot = false; s.input = idleInput(); first = false; } // stands still: a bot would run
          else { s.alive = false; s.respawnAt = Infinity; }
        }
        this.camX = x; this.camY = y;
        const prey = [...this.world.soldiers.values()].find(s => s !== this.me && s.alive)!;
        return { id: prey.id, x: prey.x, y: prey.y };
      },
      soldierHp: (id: string) => this.world.soldiers.get(id)?.hp ?? null,
      soldierPos: (id: string) => { const s = this.world.soldiers.get(id); return s ? { x: s.x, y: s.y, alive: s.alive } : null; },
      /** One bot three tiles east with its gun on you, and you one hit from dead (the death screen). */
      stageDuel: () => {
        const me = this.me, x = MAP_PX / 2 + 640, y = MAP_PX / 2;
        this.world.zombies.length = 0; this.world.spawnCheckAt = Infinity;
        me.x = x; me.y = y; me.hp = 1; me.armour = 0; me.shieldUntil = 0; me.inSafe = false; this.camX = x; this.camY = y;
        const bots = [...this.world.soldiers.values()].filter(s => s.bot);
        bots.forEach((s, i) => { if (i) { s.alive = false; s.respawnAt = Infinity; } else { s.alive = true; s.hp = SOLDIER_HP; s.risen = null; s.inSafe = false; s.x = x + 3 * TILE; s.y = y; s.bot = false; s.shieldUntil = 0; s.input = { ...idleInput(), aim: Math.PI, fire: true }; } });
      },
      /** The first-steps guide's current step (null = over). */
      guide: () => this.guide.step,
      /** Crates, cupboards and wrecks that are empty now. */
      searched: () => [...this.world.loot.crates.values()].filter(t => t > this.world.time).length,
      /** What comes after it: the step on screen, and who you could team up with. */
      next: () => ({ step: this.guide.next.step, friend: this.guide.next.friend?.name ?? null }),
      /** What your figure is drawn in (item ids), or null while it is the built stand-in. */
      look: () => this.view.look(),
      swings: () => this.me.risen?.swings ?? 0,
      screenOf: (x: number, y: number) => this.view.toScreen(x, y),
      /** Put any catalogue item in your bag (offline playtests and screenshots). Returns what did not fit. */
      /** Kills to spend on skins for the gun in hand (tests and screenshots). */
      kills: (n: number) => { for (let i = 0; i < n; i++) skinKill(this.world, this.me, this.me.guns[this.me.active].serial); },
      give: (id: string, n = 1) => addToBag(this.me.inv, sizer(this.world), id, n),
      /** Wear these gear items (item ids) right now, straight from nowhere (model screenshots and playtests). */
      dress: (ids: string[]) => {
        const me = this.me, size = sizer(this.world);
        for (const id of ids) {
          const slot = itemDef(id)?.slot;
          if (!slot || slot === 'gun' || slot === 'sidearm') continue;
          addToBag(me.inv, size, id, 1);
          const it = [...me.inv.items.values()].reverse().find(i => i.id === id && !Object.values(me.inv.equip).includes(i.uid));
          if (it) applyBagOp(this.world, me, { op: 'equip', uid: it.uid, slot });
        }
        me.invRev = (me.invRev ?? 0) + 1;
      },
      /** Take this gun in hand with these attachments on it, and open the gun screen (tests and screenshots). */
      smith: (weapon: WeaponId, atts: string[] = []) => {
        const w = this.world, me = this.me, size = sizer(w), slot = GUN_CLASS[weapon] === 'pistol' ? 'sidearm' as const : 'gun1' as const;
        const has = () => [...me.inv.items.values()].find(i => i.id === weapon);
        if (!has()) takeFromPile(w, me, spill(w, me.x, me.y, materialise(w, [{ id: weapon, qty: 1 }], me))!);
        const it = has();
        if (!it) return false;
        applyBagOp(w, me, { op: 'equip', uid: it.uid, slot });
        for (const id of atts) {
          addToBag(me.inv, size, id, 1);
          applyBagOp(w, me, { op: 'attach', uid: [...me.inv.items.values()].find(i => i.id === id)!.uid, gun: it.uid });
        }
        this.inspect(it.uid);
        return true;
      },
      /** Fill the bag with a spread of loot and drop a pile at your feet (screenshots and playtests). */
      giveKit: () => {
        const w = this.world, me = this.me, size = sizer(w);
        for (const [id, n] of [['suppressor', 1], ['red_dot', 1], ['heartbeat_sensor', 1], ['medkit', 1], ['scrap', 120], ['thermal', 1], ['plate_carrier', 1]] as const) addToBag(me.inv, size, id, n);
        const gun = spill(w, me.x, me.y, materialise(w, [{ id: 'hornet', qty: 1 }], me))!;
        takeFromPile(w, me, gun);
        spill(w, me.x + 10, me.y, materialise(w, [{ id: 'helmet_combat', qty: 1 }, { id: 'ammo_rifle', qty: 45 }, { id: 'scope_4x', qty: 1 }, { id: 'backpack_assault', qty: 1 }], me));
        me.invRev = (me.invRev ?? 0) + 1;
      },
      bag: () => this.bagView(),
      bounties: () => bountyView(this.world, this.me, this.hunting),
      /** The Judge's first contract stands three tiles east, one shot from dead and still (a puppet, away from Haven). */
      stageBounty: (armour = 0) => {
        const me = this.me, x = MAP_PX / 2 + 640, y = MAP_PX / 2;
        this.world.zombies.length = 0; this.world.spawnCheckAt = Infinity;
        me.x = x; me.y = y; me.shieldUntil = 0; me.inSafe = false; this.camX = x; this.camY = y;
        const id = wantedList(this.world, me)[0]?.id;
        for (const s of this.world.soldiers.values()) {
          if (!s.bot) continue;
          if (s.id !== id) { s.alive = false; s.respawnAt = Infinity; continue; }
          s.alive = true; s.hp = armour ? 100 : 1; s.armour = armour; s.risen = null; s.inSafe = false; s.x = x + 3 * TILE; s.y = y; s.bot = false; s.shieldUntil = 0; s.input = idleInput();
        }
        return id ?? null;
      },
      /** Shoot whoever stands there, along the line to them (no mouse needed). */
      shootAt: (id: string) => {
        const s = this.world.soldiers.get(id)!, me = this.me;
        me.aim = Math.atan2(s.y - me.y, s.x - me.x); this.lastAim = me.aim;
        const keep = me.input; me.input = { ...idleInput(), aim: me.aim, fire: true }; me.nextShotAt = 0; me.reloadUntil = 0; me.firePressed = false;
        for (let i = 0; i < 40 && s.alive; i++) step(this.world, STEP);
        me.input = keep;
        return !s.alive;
      },
      hunt: (id: string) => this.hunt(id),
      /** Points of kills out of nowhere, and what they came to. */
      grow: (points: number) => { grow(this.world, this.me, points); },
      skills: () => ({ level: levelOf(this.me), build: this.me.skills?.build ?? null, left: pointsLeft(this.me), got: [...this.me.skills?.got ?? []] }),
      openSkills: () => this.setSkills(true),
      /** A new life after one that ended with these skills (playtests). */
      reborn: (got: string[]) => { this.me.skills = wiped({ xp: 0, got }); this.me.hp = SOLDIER_HP; this.cards.died(); },
      /** Your creature: which, whether you are it, its charge, health, hits and big moves, and the line the guide says. */
      beast: () => { const on = beastOn(this.me); return { form: formOf(this.me), on: on && { id: on.id, hp: on.hp, max: on.max, hits: on.hits, moves: on.moves, left: on.until - this.world.time }, charge: this.me.beast?.charge ?? null, hint: this.formHints.now }; },
      /** Set its charge (screenshots). */
      beastCharge: (n: number) => { this.me.beast = { ...this.me.beast, charge: n }; },
      /** Hurt the creature this much. */
      beastHurt: (n: number) => { const on = beastOn(this.me); if (on) on.hp -= n; },
      /** Take this skill and the way to it, paid for or not (screenshots and playtests). */
      skill: (id: string) => { const got = this.me.skills?.got ?? [], way = wayTo(got, id); this.me.skills = { xp: Math.max(this.me.skills?.xp ?? 0, LEVELS[Math.min(MAX_LEVEL - 1, got.length + way.length)]), got: [...got, ...way] }; },
      /** Stand in the street east of Haven, bots away, with a horde about to rise. */
      stageHorde: () => {
        const w = this.world, me = this.me, x = MAP_PX / 2 + 800, y = MAP_PX / 2;
        w.zombies.length = 0; w.spawnCheckAt = Infinity;
        for (const s of w.soldiers.values()) if (s.bot) { s.alive = false; s.respawnAt = Infinity; }
        Object.assign(me, { x, y, inSafe: false, shieldUntil: 0, hp: SOLDIER_HP, infection: null, combatUntil: 0 }); this.camX = x; this.camY = y;
        hordeTick(w, 0, { inSafeZone: () => true, sees: () => false }); // starts the clock
        w.hordes.clocks.set(ME, { open: HORDE.first, need: HORDE.first });
      },
      hordes: () => this.world.hordes.packs.map(p => ({ left: p.ids.length, n: p.n })),
      /** Lucky's screen as it stands, and the fight itself: arenaSkip ends the wait. */
      arena: () => ({ ...arenaView(this.world, this.me, this.arenaGot, this.host.t('warfare.you')), pit: this.pit, at: { x: this.me.x, y: this.me.y } }),
      arenaSkip: () => { const a = this.world.arena; if (a.phase === 'bets' || a.phase === 'result') a.until = this.world.time; },
      /** Everybody on this side of the pit goes down at once. */
      arenaDrop: (side: 0 | 1) => { const a = this.world.arena; for (const s of everybody(this.world)) if (inPit(s.x, s.y) && seatOf(a, s.id) === side) { s.hp = 0; s.armour = 0; s.alive = false; } },
      purse: (n: number) => { this.me.scrap = n; },
      /** The points, the board and what you won. */
      war: () => ({ ...warView(this.world, this.me, this.going, undefined), holds: this.world.territory.holds.map(h => ({ ...h })), daysWon: this.me.days ?? [], at: TERRITORIES }),
      /** Stand in a point's circle, a rival beside you if asked, in daylight, with the dead and the rest away; bots do not raid. */
      stagePoint: (i: number, rival = false, up = 0, holder: 'me' | 'bot' | null = null) => {
        const w = this.world, me = this.me, d = TERRITORIES[i], bots = [...w.soldiers.values()].filter(s => s.id !== ME);
        w.time = Math.floor(w.time / 2400) * 2400 + 600;
        w.zombies.length = 0; w.spawnCheckAt = Infinity; w.territory.raidAt = Infinity; w.territory.raids = [];
        for (const s of bots) { s.bot = false; s.alive = false; s.respawnAt = Infinity; }
        Object.assign(me, { x: d.x + 1.2 * TILE, y: d.y + 1.2 * TILE, alive: true, risen: null, inSafe: false, shieldUntil: Infinity });
        if (rival) Object.assign(bots[0], { x: d.x - 1.5 * TILE, y: d.y, alive: true, risen: null, inSafe: false, input: idleInput(), shieldUntil: Infinity });
        const by = holder === 'me' ? me : holder === 'bot' ? bots[1] : null;
        Object.assign(w.territory.holds[i], { by: by?.id ?? null, name: by?.name ?? '', banner: holder === 'bot' ? 'swords' : bannerOf(me).on, up, rising: null, since: w.time });
      },
      /** Fill today's board and the Hall as after a long evening, with `kills` of your own; `midnight` closes the day at once. */
      stageFame: (kills: number, midnight = false) => {
        const w = this.world, f = w.fame, row = (s: Soldier, n: number) => ({ id: s.id, name: s.name, kills: n, dead: n * 4, at: 0 });
        const all = [...w.soldiers.values()], others = all.filter(s => s.id !== ME);
        f.rows = [...others.map((s, i) => row(s, 14 - i * 2)), row(this.me, kills)].filter(r => r.kills > 0).sort((a, b) => b.kills - a.kills);
        f.killers = f.rows.map(r => ({ id: r.id, name: r.name, kills: r.kills * 31 }));
        f.guns = others.slice(0, 5).map((s, i) => ({ key: `k${i}`, weapon: (['longreach', 'ridgeback', 'gravedigger', 'hornet', 'stag'] as const)[i], name: ['Widow', 'Old Sorrow', 'Bellringer', 'Whisper', ''][i], kp: 21400 - i * 4100, kills: 900 - i * 160, owners: [s.name, all[(i + 2) % all.length].name, this.me.name].slice(0, 3 - (i % 2)) }));
        f.slayers = [{ id: ME, name: this.me.name, at: w.time, weapon: 'longreach', gun: 'Widow' }];
        f.legends = [{ weapon: 'longreach', id: others[0].id, name: others[0].name, gun: 'Widow', at: w.time }];
        f.rev++;
        if (midnight) f.day--;
      },
      /** `who` (you) turns into this creature, learned or not, or back (null); as one already, it presses `key` for a step (screenshots and playtests). */
      form: (id: FormId | null, key?: 'fire' | 'toss', who = ME) => {
        const w = this.world, s = w.soldiers.get(who)!;
        if (s.beast?.on?.id !== id) {
          turnBack(w, s);
          if (id) { s.skills = { xp: 9999, got: [`${id}.form`] }; s.beast = { charge: 1, is: id }; turnInto(w, s); }
        } else if (key && s.beast?.on) {
          s.beast.on.hitAt = s.beast.on.moveAt = 0; s.beast.moved = false;
          const keep = s.input; s.input = { ...keep, fire: key === 'fire', toss: key === 'toss' ? 1e4 : 0 };
          step(w, STEP);
          s.input = keep;
        }
        return s.beast?.on ? { ...s.beast.on } : null;
      },
      /** Lose this much health (medicine tests). */
      hurt: (n: number) => { this.me.hp = Math.max(1, this.me.hp - n); },
      bagOp: (op: BagOp) => this.bagOp(op),
      /** A pet of your own (and out), as if you had just found it. */
      pet: (id: PetId) => { givePet(this.world, this.me, id); applyBagOp(this.world, this.me, { op: 'pet', id }); },
      /** Stand at Haven's war screen. */
      goScreen: () => { const c = MAP_PX / 2; Object.assign(this.me, { x: c + HAVEN_SCREEN.dx * TILE + TILE * 0.8, y: c + HAVEN_SCREEN.dy * TILE + TILE * 0.8, inSafe: true, combatUntil: 0, shieldUntil: Infinity }); this.camX = this.me.x; this.camY = this.me.y; },
      /** Run the war on by itself for `s` seconds (you stand still): fills the war screen's tape. */
      runOn: (s: number) => { setInput(this.world, ME, idleInput()); for (let i = 0; i < s * 60; i++) step(this.world, STEP); this.world.events.length = 0; },
      /** Two soldiers with a price on their heads fight by the docks road, the dead round them; everybody else away. */
      stageScreen: (dx = 34) => {
        const w = this.world, bots = [...w.soldiers.values()].filter(s => s.id !== ME), at = (s: Soldier, x: number, aim: number) => Object.assign(s, { x: MAP_PX / 2 + x * TILE, y: MAP_PX / 2, alive: true, risen: null, infection: null, hp: SOLDIER_HP, armour: 0, inSafe: false, bot: false, shieldUntil: Infinity, input: { ...idleInput(), aim }, aim });
        w.zombies.length = 0; w.spawnCheckAt = Infinity;
        for (const s of bots) { s.bot = false; s.alive = false; s.respawnAt = Infinity; }
        at(bots[0], dx, 0).kills = 9; at(bots[1], dx + 5, Math.PI).kills = 5;
        at(bots[2], -dx, 0).kills = 6;
        return [bots[0].name, bots[1].name, bots[2].name];
      },
      watching: () => this.watching && { ...this.watching.tape.view(), id: this.watching.viewer.on },
      /** Stand beside a keeper in Haven. */
      goKeeper: (id: KeeperId) => { const k = KEEPERS.find(q => q.id === id)!; Object.assign(this.me, { x: k.x + TILE * 0.9, y: k.y - TILE * 0.5, inSafe: true, combatUntil: 0 }); this.camX = this.me.x; this.camY = this.me.y; },
      /** Stand at your stash in Haven. */
      goGate: (id: Trip) => { const g = GATES.find(q => q.id === id)!; Object.assign(this.me, { x: g.x, y: g.y + TILE * 0.9, inSafe: true, combatUntil: 0 }); this.camX = this.me.x; this.camY = this.me.y; },
      travel: (to: Place) => this.travel(to),
      goStash: () => { Object.assign(this.me, { x: STASH_AT.x, y: STASH_AT.y + TILE * 1.2, inSafe: true, combatUntil: 0 }); this.camX = this.me.x; this.camY = this.me.y; },
      stash: () => this.stashView(),
      scrap: (n: number) => { this.me.scrap = n; },
      market: () => marketView(this.world, this.me, !!this.net),
      /** Call the supply plane now, landing in `lands` seconds on the street `dx` tiles east of you; bots stay out of it. */
      stageSupply: (lands: number, dx = 2) => {
        const w = this.world, me = this.me, x = MAP_PX / 2 + 640, y = MAP_PX / 2;
        w.zombies.length = 0; w.spawnCheckAt = Infinity;
        for (const s of w.soldiers.values()) if (s.bot) { s.alive = false; s.respawnAt = Infinity; }
        me.x = x; me.y = y; me.inSafe = false; me.shieldUntil = 0; this.camX = x; this.camY = y;
        w.supply.drop = { x: x + dx * TILE, y, lands: w.time + lands, until: w.time + lands + 300, solid: null, hunters: [] };
      },
      /** The Zombie King `dx` tiles east of you on an open street, `up` = standing already; bots and the other dead away. `hp` = what he has left. */
      stageKing: (dx = 6, up = true, hp?: number) => {
        const w = this.world, me = this.me, x = MAP_PX / 2 + 640, y = MAP_PX / 2;
        w.zombies.length = 0; w.spawnCheckAt = Infinity;
        for (const s of w.soldiers.values()) if (s.bot) { s.alive = false; s.respawnAt = Infinity; }
        me.x = x; me.y = y; me.inSafe = false; me.shieldUntil = 0; this.camX = x; this.camY = y;
        w.king.night = Math.floor(w.time / DAY_CYCLE_S);
        w.king.king = newKing({ x: x + dx * TILE, y }, w.time + (up ? 0 : KING.warn), w.time + 600);
        if (up) kingTick(w);
        const z = kingBody(w);
        // With `hp` he stands alone: his horde would take the bullets, or kill you first.
        if (z && hp) { z.hp = hp; w.zombies = [z]; }
      },
      /** In the melted plant, `r` tiles from its middle, with the Foreman `dx` tiles east of you (or none); bots and the other dead away. */
      stageMelt: (r = 0, dx: number | null = 3, hp?: number) => {
        const w = this.world, me = this.me;
        w.zombies.length = 0; w.spawnCheckAt = Infinity; w.foreman.id = 0; w.foreman.at = Infinity;
        for (const s of w.soldiers.values()) if (s.bot) { s.alive = false; s.respawnAt = Infinity; }
        me.x = MELTDOWN.x + r * TILE; me.y = MELTDOWN.y; me.inSafe = false; me.shieldUntil = 0; this.camX = me.x; this.camY = me.y;
        if (dx === null) return;
        w.foreman.at = 0; foremanTick(w);
        const z = foremanBody(w);
        if (z) { z.x = me.x + dx * TILE; z.y = me.y; if (hp) z.hp = hp; }
      },
      /**
       * The machines on an open street: one of each (or those named) on an arc `far` tiles in front of you, bots and the dead away.
       * They stand and look at you, and do nothing of their own accord until `machinesGo`.
       */
      stageMachines: (kinds: MachineKind[] = ['android', 'drone', 'sentinel', 'mender', 'colossus'], far = 5, aim?: number) => {
        const w = this.world, me = this.me, c = MAP_PX / 2;
        // The nearest open ground to the east road with six clear tiles all round.
        let x = c + 640, y = c, best = Infinity;
        for (let ty = 8; ty < w.map.size - 8; ty++) for (let tx = 8; tx < w.map.size - 8; tx++) {
          const px = (tx + 0.5) * TILE, py = (ty + 0.5) * TILE, d = Math.hypot(px - c - 640, py - c);
          if (d < best && Math.hypot(px - c, py - c) > HAVEN_RADIUS + 8 * TILE && circleFree(w.map, px, py, 6 * TILE)) { best = d; x = px; y = py; }
        }
        w.zombies.length = 0; w.spawnCheckAt = Infinity;
        for (const s of w.soldiers.values()) if (s.bot) { s.alive = false; s.respawnAt = Infinity; }
        Object.assign(me, { x, y, inSafe: false, shieldUntil: 0, hp: SOLDIER_HP, infection: null }); this.camX = x; this.camY = y;
        return kinds.map((kind, i) => {
          const a = this.lastAim + (kinds.length > 1 ? (i / (kinds.length - 1) - 0.5) * Math.min(1.5, kinds.length * 0.45) : 0), at = { x: x + Math.cos(a) * far * TILE, y: y + Math.sin(a) * far * TILE };
          const z = bootMachine(w, kind, at.x, at.y, { aim: aim ?? a + Math.PI });
          z.mech!.ready = Infinity;
          return z.id;
        });
      },
      /** Let them think (and fight), or walk to a spot and see nobody on the way. */
      machinesGo: (to?: { x: number; y: number }) => { for (const z of this.world.zombies) if (z.mech) { z.mech.ready = this.world.time + 0.3; if (to) { z.mech.senseAt = Infinity; z.order = { do: 'attack', ...to }; } } },
      /** One event as the sim would tell it, at you (a mender's: at the machine beside it), or `down`: it breaks. */
      machineDoes: (kind: MachineKind, what: MachineNews) => {
        const w = this.world, me = this.me, z = w.zombies.find(q => q.kind === kind);
        if (!z) return;
        if (what === 'down') { machineFalls(w, z, me); return; }
        const near = w.zombies.filter(q => q !== z).sort((a, b) => Math.hypot(a.x - z.x, a.y - z.y) - Math.hypot(b.x - z.x, b.y - z.y))[0], to = kind === 'mender' ? near ?? me : me, a = Math.atan2(to.y - z.y, to.x - z.x);
        const long = what === 'aim' ? 9 * TILE : MACHINE.sweep.length, blow = what === 'aim' ? { wind: MACHINE.cannon.wind, r: MACHINE.cannon.half } : what === 'sweep' ? { wind: MACHINE.sweep.wind, r: MACHINE.sweep.half } : { wind: MACHINE.stomp.wind, r: MACHINE.stomp.radius };
        z.aim = a;
        const line = what === 'aim' || what === 'sweep' || (what === 'shot' && kind === 'sentinel') ? { x2: z.x + Math.cos(a) * long, y2: z.y + Math.sin(a) * long } : { x2: to.x, y2: to.y };
        const e: MachineEvent = { type: 'machine', what, id: z.id, kind, x: z.x, y: z.y, ...(what === 'stomp' || what === 'boot' ? {} : line) };
        if (what === 'aim' || what === 'stomp' || what === 'sweep') Object.assign(e, { at: w.time, lands: w.time + blow.wind, r: blow.r });
        if (what === 'mark') Object.assign(e, { x: me.x, y: me.y, at: w.time, lands: w.time + MACHINE.zap.mark, who: ME });
        if (what === 'beam') Object.assign(e, { at: w.time, lands: w.time + 2 });
        w.events.push(e);
      },
      /** What is drawn: every machine's place and feet (tiles), and which models are in. */
      machines: () => this.view.machines.view(),
      /** What your last death was laid to (a gun, a machine's kind). */
      killedWith: () => this.recap?.weapon ?? null,
      foreman: () => { const z = foremanBody(this.world), f = this.world.foreman; return { up: !!z, hp: z?.hp ?? 0, vent: f.vent && { ...f.vent }, at: f.at }; },
      /** This season's points, the others on the board, and one season already carved. */
      stageSeason: (pts: number, past = false) => {
        const f = this.world.fame;
        this.me.season = { n: f.season, pts, kills: Math.floor(pts / 40), won: rankOf(pts) >= BANNER_RANK ? [f.season] : [] };
        f.ranks = [['Marisol', 9120], ['Okonkwo', 6480], ['Vantongeren', 5210], ['Pike', 2890], ['Juniper', 1400]].map(([name, n], i) => ({ id: `s${i}`, name: String(name), pts: Number(n), kills: Number(n) / 40 }));
        f.ranks = [...f.ranks, { id: ME, name: this.me.name, pts, kills: Math.floor(pts / 40) }].sort((a, b) => b.pts - a.pts);
        f.champions = past ? [{ n: 1, top: f.ranks.slice(0, 3), killer: { name: 'Okonkwo', kills: 412 } }] : [];
        f.rev++;
      },
      season: () => ({ ...this.season().season }),
      /** Make him roar at his next chance (screenshots). */
      kingRoars: () => { const k = this.world.king.king; if (k) k.roarAt = k.nextAct = 0; },
      king: () => { const k = this.world.king.king, z = kingBody(this.world); return k && { act: k.act?.move ?? null, lands: k.act?.lands ?? 0, up: !!z, hp: z?.hp ?? 0, x: z?.x ?? k.mark.x, y: z?.y ?? k.mark.y, horde: k.horde.length, stunned: k.stunnedUntil > this.world.time }; },
      supply: () => ({ drop: this.world.supply.drop && { ...this.world.supply.drop }, mark: this.world.supply.mark, prying: this.me.prying ?? 0 }),
      goals: () => this.todayView().goals,
      /** What your last hits show, and the prompts on screen. */
      feedback: () => this.feedback.showing,
      prompts: () => this.prompts.map(p => ({ ...p })),
      piles: () => this.world.loot.piles.map(p => ({ id: p.id, x: p.x, y: p.y, n: p.items.length, of: p.of ?? null })),
      /** Move you (screenshots and playtests). */
      teleport: (x: number, y: number) => { this.me.x = x; this.me.y = y; this.camX = x; this.camY = y; },
      /** Raise a Walker at a point (screenshots and playtests). */
      addWalker: (x: number, y: number) => {
        this.world.zombies.push({ id: 900000 + this.world.zombies.length, x, y, hp: 60, maxHp: 60, heat: 2, targetId: null, biteAt: 0, wander: 0, noiseX: 0, noiseY: 0, noiseUntil: 0 });
      },
      /** The nearest of the dead (world px). */
      zombie: () => {
        const far = (z: { x: number; y: number }) => Math.hypot(z.x - this.me.x, z.y - this.me.y);
        const z = this.world.zombies.reduce<Zombie | null>((a, b) => (!a || far(b) < far(a) ? b : a), null);
        return z ? { x: z.x, y: z.y } : null;
      },
      /** A bot invites you (the Accept / Decline chip). */
      botInvite: () => (this.social as LocalSocial).botInvite?.(),
      party: () => this.social.party()?.members.map(m => m.name) ?? [],
      chatLines: () => this.social.lines.map(l => l.text),
      soldierAt: (name: string) => { const s = [...this.world.soldiers.values()].find(o => o.name === name); return s ? { id: s.id, x: s.x, y: s.y } : null; },
    };
  }
}

// ── Helpers ────────────────────────────────────────────────────────────────

/** How near the wall or the statue is near enough to read. */
const WALL_REACH = 2.1 * TILE;
const WALLS = { today: HAVEN_LEADERS, hall: HAVEN_HALL, screen: HAVEN_SCREEN } as const;
const TALK: Readonly<Record<Exclude<KeeperId, 'ivy'>, string>> = { mags: 'warfare.shop.talk', judge: 'warfare.bounty.talk', broker: 'warfare.market.talk', lucky: 'warfare.arena.talk' };
const STASH_AT = { x: MAP_PX / 2 + HAVEN_STASH.dx * TILE, y: MAP_PX / 2 + HAVEN_STASH.dy * TILE };
const KEEPERS = HAVEN_KEEPERS.map(k => ({ id: k.id, x: MAP_PX / 2 + k.dx * TILE, y: MAP_PX / 2 + k.dy * TILE }));

function stickVector(s: Stick): { x: number; y: number; len: number } {
  const dx = s.x - s.ox, dy = s.y - s.oy;
  const d = Math.hypot(dx, dy);
  const len = Math.min(1, d / 52);
  return d < 1 ? { x: 0, y: 0, len: 0 } : { x: (dx / d) * len, y: (dy / d) * len, len };
}

/** Outlined HUD text. With maxWidth, the font shrinks (down to 8 px) until the line fits. */
/** How far a risen soldier smells the living through the dark (px). */
const SCENT_RANGE = TILE * 12;

function text(g: CanvasRenderingContext2D, s: string, x: number, y: number, size: number, color: string, align: CanvasTextAlign = 'left', maxWidth = 0): void {
  g.font = `600 ${size}px Alegreya, Georgia, "Times New Roman", serif`;
  while (maxWidth && size > 8 && g.measureText(s).width > maxWidth) {
    size--;
    g.font = `600 ${size}px Alegreya, Georgia, "Times New Roman", serif`;
  }
  g.textAlign = align;
  g.fillStyle = '#000';
  g.fillText(s, x + 1, y + 1);
  g.fillStyle = color;
  g.fillText(s, x, y);
}

export function clock(s: number): string {
  const total = Math.max(0, Math.ceil(s));
  const h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), sec = total % 60;
  const mm = String(m).padStart(2, '0'), ss = String(sec).padStart(2, '0');
  return h ? `${h}:${mm}:${ss}` : `${m}:${ss}`;
}

function guestName(): string {
  const KEY = 'xw.guest';
  try {
    const saved = localStorage.getItem(KEY);
    if (saved) return saved;
    const name = `Guest ${1000 + Math.floor(Math.random() * 9000)}`;
    localStorage.setItem(KEY, name);
    return name;
  } catch {
    return 'Guest';
  }
}
