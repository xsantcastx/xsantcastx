/**
 * td-engine.ts — the top-down engine, Phase 1 (docs/design/top-down.md §2).
 *
 * Draws a hand-authored town (seamworks-square.ts) in a cozy 3/4 view: baked
 * ground chunks, y-sorted buildings/stalls/trees/props/people, roofs and tree
 * crowns that fade when the Keeper walks behind them, chimney smoke, and a
 * half-resolution night pass lit by windows, lamps and string lights, driven
 * by the world clock (setWorldHour). The Keeper walks in 8 directions: WASD /
 * arrows, a drag-anywhere joystick on touch, or tap/click-to-walk with A*.
 *
 * It speaks the side-scroller's contract (EngineOptions in, EngineState out,
 * the same setters), so the play component keeps all its wiring; members the
 * top-down world has no use for yet are no-ops (see createTopDownEngine).
 */
import type { CorpseView, EngineOptions, EngineSfx, EngineState, EngineInput, LootRow } from '../engine/engine.model';
import type { LootRarity, StationDef } from '../world/world.model';
import { FIGURE_K, KeeperPainter } from '../../shared/keeper-look/keeper-paint';
import { carriesStaff, vocationLook } from '../../shared/keeper-look/vocation-look';
import { CAST_FRAME, FRONT_AX, FRONT_AY, FRONT_H, FRONT_W, PHONE_FRAME, drawWornFront, frontFrame, frontSheet } from '../../shared/keeper-look/keeper-front';
import { NPC_LOOKS } from '../../shared/keeper-look/npc-looks';
import { defaultLook, randomLook, type KeeperLook, type KeeperStats } from '../../shared/keeper-look/keeper-look.model';
import type { KeeperGear } from '../../shared/keeper-look/keeper-gear';
import { PAL, SOLID_GROUND, hash, jungleTree, paintEdge, paintGround, spriteKey, TILE, type Ground, type Sprite } from './td-art';
import { paintRichGround, richEdge } from './td-ground';
import { organic, paintFieldTile } from './td-terrain';
import { castShadow } from './td-shade';
import { AURA_LOOKS, AuraFx, rimGlow, type AuraLook, type AuraLookId } from './td-aura';
// The art-direction prototype (td-artopt.ts, docs/handoff/artopt/): only reachable with ?artopt= in an automated browser.
import { offerClassic, onGraphics, optCamera, optHdFigures, optHdWorld, optForced, optIso, optReal, realTooSlow } from './td-artopt';
import { IsoQueue, isoFlat, isoOf, isoProp, lightPass, worldOfIso } from './td-iso';
import type { RealmView } from '../realm3d/realm-view';
import type { FigureIn, GlowIn } from '../realm3d/frame';
import { behindCrown, crownFade, drawContact, inBarReach, drawIsoArt, drawIsoIcon, drawIsoShadow, fenceJoins, isoArt, isoIcon, isoPartDepth, isoParts, isoPropBakes, isoPropPixels, isoPropsBusy, isoPropsFrame } from './td-iso-props';
import { IsoFloorFx, airFoot, liftShadow } from './td-iso-fx';
import { layBoss, layDressing, layFight } from './td-iso-fx-show';
import { deco, setIsoFloor } from './td-fx';
import { BLOCK_GROUND, IsoGround, type IsoGroundSource, type IsoWall } from './td-iso-ground';
import { IsoCutaway, WALL_H, type IsoBlock } from './td-iso-walls';
import { bakedStructure, drawIsoBeacon, drawStructFloor, drawIsoHearth, drawIsoPurse, drawIsoShrine, drawIsoWaygate, isoStructure, keeperBehind, stepStructures, stripDepth, structDither } from './td-hd-structures';
import { backing, baseZoom, followShift, zoomFactor } from './td-zoom';
import { HF, hdAttackFrame, hdCastFrame, hdCasts, hdFigure, hdFigureBytes, hdStill, hdWalkFrame, type HdView } from './td-hd-keeper';
import { hasHdModel, hdCell, hdClip, hdDeathFrame, hdGallery, hdGlim, hdIds, hdPetBust, hdStats } from './td-hd-mob';
import { facingRow } from './td-hd-rig';
import { petClip } from './td-hd-pets';
import type { Anim } from './td-hd-creatures';
import { paintRichGroundHd } from './td-ground';
import { autoLowerDetail, envDetail, onEnvDetail, underTest } from './td-detail';
import { skillKit, type KeeperAnim } from './td-skill-kit';
import { animFrame, animSecs, overlayRects, type AnimFrame } from './td-keeper-anim';
import { PARTY_HEAD, drawHeadPip, drawPartyMarks, drawPartyRing, drawPostFlame } from './td-party-fx';
import { WORLD_BOSSES, WORLD_BOSS_KEY, formedBossDef } from '../world/world-bosses';
import { drawAbilityRing, drawAuraPip, drawBodyTell, drawCastTell, drawFalling, drawHazard, drawMobS6Air, drawPackAir, drawPackGround } from './td-ability-fx';
import { StatusPeaks, decodeStatuses, drawStatusIcons, encodeStatuses, keeperStatuses, mobStatuses, type StatusShown } from './td-status-icons';
import { castable } from './td-abilities';
import { creatureProfile } from '../../shared/loot/creature-families';
import { AURA_NAMES_EN } from './td-elites';
import { type TdMap, type TdObject, type TdStall } from './seamworks-square';
import { MERE_POSTS, TdWorld } from './td-world';
import { HandLevel, footFree, standNear, type TdLevel } from './td-level';
import { EMBER_MINE_1 } from './maps/ember-mine-1';
import { BLOCK } from './maps/ember-isle';
import { BARROW_DOOR_ID } from './maps/hushed-barrow';
import { SEXTON_CONTINENT, SEXTON_PAGE, SEXTON_STONES, SEXTON_VAULT, VAULT_GRAVE, VAULT_KEYHOLE, WALKER, WALKER_AT, chalkMark, ledgerPage, pageShown, seekSpot, stallSpot } from './td-sexton';
import type { ContinentDef } from './continent';
import { CONTINENTS, LEVELS, RENAMED_CONTINENTS } from './td-levels';
import { SECTION_BIBLE, SEAM_VEIL, seamArrival, seamPast } from './td-sections';
export { CONTINENTS, LEVELS };
import type { TdMapDef } from './td-level';

/** Out of the fight (4 s unhurt) the Keeper mends this much life a second, unless a curse's drain outweighs his regeneration. */
export const MEND_PER_SEC = 6;
/** The out-of-fight mend now (life a second): 6 after 4 s unhurt, none while a curse's drain outweighs regeneration. */
export function outOfFightMend(regen: number, unhurtSecs: number): number { return regen >= 0 && unhurtSecs > 4 ? MEND_PER_SEC : 0; }

/** What each spell's picture is made of in the 3D view: its colour, its breadth in metres, its sparks a frame. */
const EFFECT_GLOW: Readonly<Partial<Record<Effect['kind'], readonly [string, number, number]>>> = {
  'wave': ['#ff8a35', 2.6, 4], 'heal': ['#7fe08a', 1.4, 1], 'drain': ['#c03a4a', 1, 1], 'curse': ['#b06bff', 1.6, 1.5], 'ward': ['#9fd8ff', 1.6, 1],
  'bolt-hit': ['#ff8a35', 1.3, 4], 'raise': ['#9a7bff', 1.6, 2], 'spark': ['#ffe0a0', 0.6, 2], 'pulse': ['#b06bff', 1, 1], 'crit': ['#fff2c8', 1.1, 4],
  'flash': ['#e8e1cf', 1.2, 2], 'pillar': ['#ffd27a', 2.8, 4], 'cinder': ['#ff7a2a', 1, 2], 'flame': ['#ff7a2a', 1.2, 1], 'meteor': ['#ff6a1e', 2.2, 4],
  'brand': ['#ff8a35', 1.2, 3], 'bash': ['#ffe0a0', 1, 3], 'oath': ['#ffd27a', 2, 2], 'cry': ['#ffb347', 2, 2], 'vow': ['#ffd27a', 2, 2],
  'kindle-hit': ['#ffd27a', 1.3, 4], 'lamp-flash': ['#ffe9b0', 2.8, 3], 'banish': ['#ffe9b0', 2.2, 3], 'hearthglow': ['#ffc870', 2, 1.5],
  'lward': ['#ffe0a0', 1.6, 1], 'lward-break': ['#ffe0a0', 1.8, 4], 'wisp-call': ['#ffe0a0', 1.2, 2], 'beacon-plant': ['#ffd27a', 1.8, 2], 'dawn-rise': ['#ffe9b0', 3.4, 4], 'lastlight': ['#ffe9b0', 3, 3],
  'command': ['#8fe060', 1, 1], 'wild-call': ['#8fe060', 1.6, 2], 'trap-spring': ['#ffe0a0', 1, 3], 'rootwalk': ['#8fe060', 1.4, 1],
  'lc-chain': ['#a8c8ff', 1.4, 4], 'lc-strike': ['#a8c8ff', 2.6, 4], 'lc-cone': ['#ff7a2a', 1.6, 4], 'lc-quake': ['#ffb347', 1.6, 2], 'lc-rime': ['#8fd0ff', 1.6, 1], 'lc-glim': ['#ffe0a0', 1.4, 1],
};
/** The most creatures the minimap marks at once (owner's player notes 2026-10-21: "cap the count for performance"). */
/** Seconds of the Keeper standing still after which the pet stops strolling and settles beside him (td-roam). */
const PET_SETTLE = 14;
const MINI_MOBS = 40;
/** How far a thumb may miss a Keeper standing in the open and still tap them (art px sideways, up and down). */
const PEER_SLOP = 9;
/** The hidden-tab timer (ms) and the most time one tick of it catches up (s): stepHidden. */
const BG_TICK_MS = 250;
const BG_CATCHUP_SECS = 60;
/** A second tap on the Keeper whose card a tap just opened walks there (s). */
const PEER_AGAIN_SECS = 3;

/** Doors on the surface into a building's ground floor (a town's stall station id → the level and where to stand). */
/** The Seam-Cant's tone per tree: each element's body tone (effects-spec rule 2), so the words read as the spell's. */
const CANT_TONE: Readonly<Record<TreeId, string>> = {
  ember: FX.ember.body, bone: FX.bone.body, shadow: FX.shadow.body, common: LEVEL_UP.body,
  // The Ashguard's oaths speak in brass, the blade's fire in ember, the endurance in ash (td-ashguard-fx).
  brand: FX.ember.body, oath: ASH_FX.brass.body, ash: ASH_FX.ash.core,
  // The Lanternwright speaks in the lantern's glow, the hearth's fire and the kin's pale wings (td-lantern-fx).
  lamp: LAMP_FX.lamp.body, hearth: LAMP_FX.hearth.body, moth: LAMP_FX.moth.body,
  // The Thornstrider speaks in the bow's green, the wild beasts' spirit light and the briar's bark (td-thorn-fx).
  thorn: THORN_FX.thorn.body, wild: THORN_FX.wild.body, briar: THORN_FX.briar.core,
};
const DOORS: Readonly<Record<string, { to: string; arrive: string }>> = {
  'inn-door': { to: 'ember-inn-1', arrive: 'inn-out' }, 'spire-door': { to: 'pyre-spire-1', arrive: 'spire-out' },
  'salted-door': { to: 'salted-ember-1', arrive: 'salted-out' }, 'lodge-door': { to: 'woodward-lodge-1', arrive: 'lodge-out' },
  'bole-door': { to: 'rootglass-bole-0', arrive: 'bole-out' },
  'lantern-tower-door': { to: 'lantern-tower-0', arrive: 'lantern-tower-out' },
  'netloft-door': { to: 'netloft-1', arrive: 'netloft-out' }, 'herbal-door': { to: 'herbal-cottage-1', arrive: 'herbal-out' },
};
import { CORPSE_REACH, NEARBY_LIST, NEARBY_REACH, corpseAlpha, corpseRot, corpseStage, type Corpse } from './td-corpse';
import { nearbyList, nearbySig, stackName, type LooseDrop, type NearbyContainer, type NearbyItem } from './td-nearby';
import { heapOffset, pileAt, pilesOf, tileCentre, tileKey } from './td-ground-pile';
import type { PileRow } from '../engine/engine.model';
import { corpseSize, corpseSprite, flyDots } from './td-corpse-art';
import { BOSS_TELL, CALL_TELL, CHANT_SECS, CHARGE_HIT, MOBS, MobSystem, mobScale, setMobScaleCap, PICK_REACH, RAISED_SKELETON, minionPalId, mobCell, mobSheet, windsUp, type AllyNear, type Drop, type Effect, type Minion, type Mob } from './td-mobs';
import type { AllyClaim } from '../world/ally-claims';
/** S5: the Keepers within this many tiles are the heals' and guards' allies; at most this many ally claims a send. */
const ALLY_SEEN_TILES = 14;
const ALLY_CLAIMS_PER_SEND = 16;
import { ELITE_TONES, FIRE_BURST, makePack, touchPack } from './td-elites';
import { mapSections, zoneLabels, type BandOverride, type LevelBand, type TdMapSection, type TdZoneLabel } from './td-map';
import { hardened, phaseOfHour, touchedRandom } from './td-phases';
import { SEAM_ID, riftPlace, riftTile, seamEaterAt, seamLeaves, seamRises } from './td-seam';
import { GAP_TONES, atZoneLevel, gapTone, graveyardZone, landOfArea, regionZone, seamLevelFor, zoneOf } from './td-zones';
import type { SkyPhase } from '../../shared/world-clock/world-clock.model';
import { drawBossBar, drawAffixTells, drawBurstTell, drawEliteGround, drawElitePlate, eliteTint } from './td-elite-fx';
import { weaponSwing, type HeldWeapon } from './td-melee';
import { SKILLS, defaultBar, fightStats, type SkillId, type TreeId } from './td-skills';
import { ASH_FX, drawAshAir, drawAshGround, drawAshState } from './td-ashguard-fx';
import { LAMP_FX, drawBeacon, drawKindle, drawLampAir, drawLampGround, drawLampState, drawLampZones } from './td-lantern-fx';
import { THORN_FX, drawArrow, drawBeast, drawThornAir, drawThornGround, drawThornState, drawThornZones } from './td-thorn-fx';
import { drawLateAir, drawLateGround, drawLateState, drawLateZoneAir, drawLateZones } from './td-late-fx';
import { SPIRIT_BEAST, THORN_PET, bondShare, spiritLevel, thornPetRest } from './td-thorn';
import { dropGlow, dropIconSrc } from './td-drop-art';
import { FX, HOSTILE_EDGE, LEVEL_UP, LOOT, beamMotes, beamSteps, burst, circlePixels, conePixels, drawBurst, drawRing, fxNoise, glowSquare, groundRing, linePixels, lootBeam, polyPoints, ringArc, scorchSprite, type LootRung, type Tones } from './td-fx';
import type { ItemStats } from '../../shared/rpg/item.model';
import { ROAM, Stand, newRoam, stepRoam } from './td-roam';
import { GLIM_TD, TD_PET, TD_PET_FLIES, bossTelling, followSpot, glimIdle, glimPointer, idlePose, mendPulse, pastLeash, petBlow, pickFetchTarget, pickNipTarget, tdPetJob, type GlimSpot, type TdPetDoing } from './td-pets';
import { GLIM_H, GLIM_W, PET_H, PET_W, glimFrame, petFace, petFrameIndex, petSheet, type TdPetFrame } from './td-pet-art';
import { PET_ACT, petRole, type PetCommand, type PetMove, type PetRole, type PetSecond } from '../../shared/pets/pet-roles';
import type { PetAbility } from '../../shared/pets/pets.model';
import type { GlimMood } from '../../shared/glim/glim-art';
import type { LootFilter } from '../../shared/loot/loot-tiers';
import type { AuraId } from '../../shared/loot/auras';
import { drawHearth, drawPurse, drawShrine, drawWakeVeil, hearthContinent, hearthsOf, type TdHearth } from './td-hearth';
import { isBerth, pierById, pierOfMaster, routesFrom, fareFor, LANDS } from './td-harbour';
import { compass, levelLinks, levelSpawns, seekCost, townEntries, wayEntries, seekReading, type LevelLink, type SeekPlace, type SeekReading } from './td-seek';
import { relicRegen, relicTotals } from '../../shared/rpg/boss-uniques';
import { chestSetPiece } from '../../shared/rpg/set-items';
import { PARTY_PLATE, PEER_PLATE, TdPeers } from './td-peers';
import { TdCoop, type CoopRole } from './td-coop';
import { LifeMirror } from '../world/life-mirror';
import type { LifeView } from '../world/keeper-life';
import { DAMAGE_COLORS, ELEMENTS, type DamageType } from '../../shared/loot/damage.model';
import type { CoopAreas, CoopHitsMsg, CoopSnapMsg } from '../social/coop-protocol';
import type { WorldDrop } from '../social/world-protocol';
import { PAL_HEARTBEAT_MS, PAL_MS, PalBook, cleanPals, decodePresencePals, encodePresencePals, type CoopPal } from '../social/coop-pals';
import type { RemoteKeeper } from '../engine/engine';
import { relicSigOf } from '../../shared/rpg/unique-items';
import { DIFFICULTIES, type DifficultyTier } from '../../shared/loot/difficulty.model';
import { CHEST_GOLD_PILES, HUSH_CAPS, NIGHTROADS, SHADE_CHESTS, hushBand, type HushCap, type LightSpot } from './td-dark';
import { DarkLayer, type DarkFrame } from './td-dark-layer';
import { GLIM_OPEN_LIGHT, KEEPER_LIGHT, bayer4, eyeGlow, findEyes, isoLightOpen, isoLightSmooth, isoWarmAt, lightOpen, litAt, nightPass, skyOfHour, warmAt, type EyeSpot, type NightLight, type NightPass, type NightSetting } from './td-night';
import { floorEliteRows, guaranteeMagic } from './td-elites';
import { goldDropFor } from './td-mobs';
import { actionFor, defaultBindings, type Bindings } from '../../shared/keys/keymap.model';
import { TdWaygates, bossFighting, drawWaygate, waygateLeft } from './td-waygate';
import { FISH_REACH, GatherRuntime, SHADOW_CAP, SHADOW_CAP_LOW, type Campfire } from './td-gather';
import { WeatherFx, type StrikeGround } from './td-weather-fx';
import { KILN_STATION, NIGHT_PLACES, NightEvents, UNDERBELL_AREA, WALKER_AREA, WALKER_SEED, nightLabel, type NightNews } from './td-night-events';
import { NIGHT_EVENT_IDS, NIGHT_REWARDS, UNDERBELL, nightRewardKey, type NightEventId } from '../../shared/night-events/night-events.model';
import { WEATHER_BARKS, ODETTE_BOARD, barkFor } from './td-sky-lines';
import type { FishSpot } from './td-world';
import { FIRE_WARM } from '../../shared/gathering/gathering.model';
import { ASHFALL, STRIKE, WEATHER_STATES, WET_LINGER_SECS, fireSecs, fogExtra, forecast, isWet, weatherAt, type WeatherNow, type WeatherShow, type WeatherState } from '../../shared/weather/weather.model';

/** The worn-gear keys the fight reads (they make up the build's cache key). */
export const GEAR_KEYS: readonly (keyof ItemStats)[] = ['life', 'mana', 'defense', 'spellDamage', 'castSpeed', 'moveSpeed', 'critChance', 'lifeRegen', 'manaRegen',
  'fireResist', 'coldResist', 'lightningResist', 'arcaneResist', 'allResist',
  // §3.6: the fighters' twins and the families' own.
  'attackDamage', 'attackSpeed', 'lifeLeech', 'pierceChance', 'blockChance', 'skillRanks'];

/** The Map window's ground colours (one pixel per tile, or per two on a continent). */
const MAP_COL: Partial<Record<Ground, string>> = {
  grass: PAL.grass[0], flowers: PAL.grass[1], dirt: PAL.dirt[0], cobble: PAL.cobble[0], sand: PAL.sand[0], plank: PAL.plank[0],
  water: PAL.water[0], ember: PAL.ember[0], cave: '#6a564c', rock: '#1d1720', wall: '#3a2a24', rug: '#8f3524',
  moss: PAL.moss[1], flagstone: PAL.temple[1], vinewall: '#2c3a2c', canopy: PAL.jungle[2], bark: PAL.bark[2],
  mire: PAL.mire[1], wetstone: PAL.wetstone[1], blackwater: '#202c38', drownwall: '#1f252b', boardwalk: PAL.boardwalk[3],
};
/** One pin on the Map: a place to go, where it lies (0..1 across and down the map), and its kind for its colour. */
export interface TdMapPin { id: string; label: string; blurb: string; kind: 'way' | 'ship' | 'stall' | 'npc' | 'harbour'; u: number; v: number;
  /** A task giver's mark ('!' a task to take, '?' one to hand in). */
  mark?: '!' | '?';
  /** A way down on the surface: the level it leads to (the Map opens its floors). */
  to?: string }
/** The Map window's view of one section (td-engine mapView). `me` is null on a section the Keeper is not on. */
export interface TdMapView {
  url: string; aspect: number; pins: TdMapPin[]; me: { u: number; v: number } | null;
  /** The picture's span in tiles (the Map's distances: a tile is a metre). */
  tiles?: { w: number; h: number };
  section: string; here: string; party: { id: string; name: string; u: number; v: number }[]; zones: TdZoneLabel[];
}
/** HUD portraits by look (heroPortrait). */
const portraits = new WeakMap<KeeperPainter, string>();
/** The HD faces (isometric graphics), per painter. */
const hdPortraits = new WeakMap<KeeperPainter, string>();
const CHUNK = 16;
/** The most ground chunks kept baked (≈ 0.26 MB each, four for water): the view and its ring, with room to turn back. */
const CHUNK_CAP = 40;
/** Most HUD boxes the plates keep clear of (the prompt and every HUD button over the world). */
const AVOID_MAX = 32;
/** Grounds the HD painter (option B) paints edge to edge with each other. */
const GRASSY_HD = new Set<Ground>(['grass', 'flowers']);
/** Ground baking's share of a frame (ms) after the draw (docs/handoff/calm.md). */
const BAKE_MS = 3;
/** Iso: a frame's script may run to this many ms with ground baking (the rest of the frame is the canvas's raster). */
const ISO_FRAME_MS = 8;
/** A ground chunk: its water frames' canvases and how many tile rows of each are painted (CHUNK = done). */
interface GroundChunk { cx: number; cy: number; frames: (HTMLCanvasElement | undefined)[]; rows: number[] }
/** A height over the feet that was set for the art-grid figure, grown with the fine figure (FIGURE_K). */
const up = (n: number) => Math.round(n * FIGURE_K);
const SPEED = 74;              // art px / s
const GUIDE_FAR_TILES = 40;     // Show me walks up to this far; past it Glim points instead
const REACH = 26;              // art px from a stall's interaction spot
/** The Row-Walker's spawn key (the Sexton's Count): its kill reads `td:surface:sexton:row-walker:…`, which the host credits. */
const WALKER_KEY = 'sexton:row-walker';
const FOLK = 16;               // townsfolk strolling the square (the references' busy plaza)
const FOLK_SPEED = 30;         // art px / s: a stroll, under half the Keeper's pace

interface Person { painter: KeeperPainter | null; x: number; y: number; face: 1 | -1; dir: 'side' | 'down' | 'up'; name?: string; moving: boolean; t: number; /** A keeper's id (its task mark). */ kid?: string }
/** A townsperson: strolls a route to somewhere in town, lingers, picks somewhere new. */
interface Folk extends Person { path: { x: number; y: number }[]; wait: number }
interface Puff { x: number; y: number; age: number; life: number; r: number }
/** A visual-only pixel of the effects pass: an aura's mote, a shard the Dark Ward sheds (docs/design/effects-spec.md). */
interface Mote { x: number; y: number; sx: number; sy: number; age: number; life: number; kind: 'ember' | 'life' | 'shard'; seed: number }
const NOVA_R = SKILLS['hellfire-nova'].vars['radius'] * TILE;
/** A Beacon's own light (art px): the dark layer's fixed light, half the night pass's hole. */
const BEACON_LIGHT = 60;
/** Iso: how far above the ground a floating number starts (its anchor's foot is this far below it). */
const FLOAT_LIFT = 20;
/** Iso: a roofed floor's own warm dark (an inn's, a lodge's), lit by its lamps (drawLight). */
const INDOOR: NightPass = { rgb: [34, 20, 34], alpha: .5, warm: .9, amount: 1 };
/** The iso depth queue's item kinds (td-iso.ts IsoQueue). */
const K = { wall: 1, prop: 2, obj: 3, person: 4, mob: 5, raised: 6, pet: 7, corpse: 8, drop: 9, hearth: 10, shrine: 11, chalk: 12, purse: 13, gate: 14, beacon: 15, beast: 16, pal: 17, peer: 18, fire: 19, struct: 20, art: 21 } as const;
/** The ally mark's violet (the Warlock's shadow tone, effects-spec), and how much the Elder Beast grows. */
const ALLY_VIOLET = '#b06bff';
const ELDER_SCALE = 3;
const MOTES = 10;              // an aura's motes alive at once (spec: ≤ 10)
const SHARDS = 8;
/** A loot pop: the small burst when gear lands on the ground or goes into the satchel (spec §Loot). */
interface LootPop { x: number; y: number; rung: LootRung; age: number; life: number; kind: 'drop' | 'pick'; seed: number }
/** The rung a drop stands on: gear and runes their own, anything else none (a coin pile, a sack). */
const rungOf = (g: Drop): LootRung | null => g.rarity ?? g.item?.rarity ?? (g.rune ? 'common' : null);
/** The pet following, in the world (td-pets.ts): where it is, what it is doing, what it carries, how tired it is. */
interface PetBody {
  id: string; role: PetRole; move: PetMove; level: number; command: PetCommand;
  x: number; y: number; face: 1 | -1; t: number; doing: TdPetDoing; moving: boolean;
  carried: Drop | null; goal: Drop | null; goalT: number; skip: Set<string>;
  cd: number; nips: number; stamina: number; restT: number; mendCd: number; mendT: number;
  feel: 'happy' | 'love' | 'trick' | 'alert' | null; feelT: number; hopT: number; stuckT: number; hurtT: number;
  idleT: number; lookT: number; way: { x: number; y: number } | null; wayT: number;
  hits: number; gathers: number; heals: number;
  /** The spirit beast standing in for a Thornstrider with no pet (td-thorn SPIRIT_BEAST): nothing of it is booked. */
  spirit?: boolean;
}
/** A spark Glim sheds (a find, a cheer): one pixel, a short arc. */
interface Spark { x: number; y: number; vx: number; vy: number; age: number; life: number; col: string }
const GLIM_FLAP = ['up', 'mid', 'down', 'mid'] as const;
/** A compass point as a unit step on the map (y grows south); null for none. */
function seekVector(dir: SeekReading['dir']): { x: number; y: number } | null {
  if (!dir) return null;
  const s = Math.SQRT1_2, V: Record<string, { x: number; y: number }> = {
    n: { x: 0, y: -1 }, ne: { x: s, y: -s }, e: { x: 1, y: 0 }, se: { x: s, y: s }, s: { x: 0, y: 1 }, sw: { x: -s, y: s }, w: { x: -1, y: 0 }, nw: { x: -s, y: -s },
  };
  return V[dir];
}

/** S10b (the Director): the 1-px rim of a world boss's own body (td-mobs BOSS_LOOKS), so it holds outside the light. */
const BOSS_RIM: Readonly<Record<string, string>> = { 'last-siege': '#f0a45a', fogmother: '#cfe3ff' };
export class TopDownEngine {
  private ctx: CanvasRenderingContext2D;
  /** The world canvas's own context (`ctx` is swapped onto the iso UI layer for the passes over the light). */
  private readonly worldCtx: CanvasRenderingContext2D;
  /** The continent the Keeper is on (its surface); one is made per continent and kept (sailing back finds it as left). */
  private world: TdWorld;
  private readonly continents = new Map<string, TdWorld>();
  /** The level the Keeper is on: the surface, or a hand-drawn floor under it. */
  private level: TdLevel;
  private readonly levels = new Map<string, HandLevel>();
  /** Monsters, the Keeper's fight and the loot on the ground (td-mobs.ts). */
  private readonly mobs: MobSystem;
  /** Town portals (td-waygate.ts): the Keeper's own pair and the party's, from presence. */
  private readonly gates: TdWaygates;
  private gateSeen = '';
  private hp = 100;
  private maxHp = 100;
  /** Agility's speed of foot (0–0.3). */
  private agility = 0;
  /** The level's pace (0 → 0.6, keeper-level levelSpeedBonus): multiplies everything else that moves the Keeper. */
  private levelPace = 0;
  /** Worn Life Regen: life back each second, in the fight too. */
  private lifeRegen = 0;
  /** A potion still pouring in (potions.model.ts): life and mana left to give, over the seconds left. */
  private sip = { hp: 0, mana: 0, t: 0 };
  private lastHurt = -99;
  private messageAge = 0;
  /** The engine's own line, as an i18n key the HUD translates (engineMessage). */
  private messageKey = '';
  /** The keyed line's words to fill in (Odette's board: the two states), cleared with it. */
  private messageVars: Record<string, string> | null = null;
  private spawnTimer = 0;
  private chaseTimer = 0;
  /** The swing being played (seconds left) and which way it faces. */
  private actT = 0;
  /** S3: the Keeper's fight animation playing now (td-keeper-anim), and how far in. */
  private kAnim: { anim: KeeperAnim; t: number; el: DamageType } | null = null;
  /** Is a point over a creature's body (an effect there stays ≤ 60%, effects-spec §Budget)? */
  private readonly overFoe = (x: number, y: number): boolean => this.mobs.mobs.some(m => Math.abs(x - m.x) < m.def.w / 2 && y < m.y && y > m.y - m.def.h);
  /** A tree being cut: hits so far, the next swing's timer. */
  private chop: { c: number; r: number; x: number; y: number; hits: number; t: number; swings?: number } | null = null;
  /** The gathering loops (td-gather.ts): the spot being fished, the pan, a light being struck, the campfires, a meal. */
  private readonly gather = new GatherRuntime();
  /** Weather v1 (shared/weather): what the sky does here now, drawn by td-weather-fx. */
  private readonly weatherFx = new WeatherFx();
  /** The host's clock and the room's rolls (setWeatherClock), read once a second. */
  private weatherIn: { ms: number; at: number; rolls: { window: number; lands: Readonly<Record<string, number>> } | null } | null = null;
  private weatherT = 0;
  /** `?weather=rain|storm|fog|overcast|clear`: the sky pinned for screenshots and tests. */
  private readonly weatherPin: WeatherState | null = typeof location !== 'undefined' ? ((WEATHER_STATES as readonly string[]).includes(new URLSearchParams(location.search).get('weather') ?? '') ? new URLSearchParams(location.search).get('weather') as WeatherState : null) : null;
  private weatherSeen = '';
  /** S8: the night events (td-night-events.ts), seeded per land and night; the storm's open ground; the weather's barks heard (npc|window). */
  private readonly nightEvents = new NightEvents();
  private readonly strikeGround: StrikeGround = {
    pick: rnd => this.strikeTile(rnd),
    onScreen: (x, y) => Math.abs(x - this.player.x) < 200 && Math.abs(y - this.player.y) < 140,
  };
  private readonly barked = new Set<string>();
  private barkT = 0;
  /** A strike's flash for the dark-born (they step back from it as from any light): where, and how long it lasts. */
  private strikeLight: { x: number; y: number; t: number } | null = null;
  /** A Thundercake's lightning resist (S8): seconds left. */
  private mealResistT = 0;
  private nightEventsSeen = '';
  /** Test hook only (`__tdS8.calm`): every creature calm, the Keeper whole. */
  private fxS8Calm = false;
  /** What the board said last (the e2e reads it). */
  private boardRead = '';
  private gatherSeen = '';
  private gatherSeq = 0;
  /** The spots in view this frame (the draw's; the tap and the prompt read them). */
  private spotsInView: FishSpot[] = [];
  /** The last frame's step (s): the rain falls by it. */
  private frameDt = 0;
  private shake = 0;
  /** The stamped town (its stalls, keepers and streets); the ground and walls everywhere come from `world`. */
  private map: TdMap;
  private readonly chunks = new Map<string, GroundChunk>();
  /** The chunks the last draw showed [x0, y0, x1, y1] (prefetchGround bakes round them after the frame). */
  private groundView: [number, number, number, number] | null = null;
  private readonly player: Person;
  private readonly keepers: Person[] = [];
  private readonly folk: Folk[] = [];
  /** Walkable street tiles (cobble, plank, dirt) where townsfolk start and stroll to. */
  private readonly streets: number[] = [];
  private readonly keys = new Set<string>();
  private path: { x: number; y: number }[] = [];
  /** Walking a path: the closest the Keeper has come to the next step, and how long without getting closer. */
  private pathBest = Infinity;
  private pathStall = 0;
  private arrive: (() => void) | null = null;
  private joy: { id: number; sx: number; sy: number; x: number; y: number; active: boolean } | null = null;
  private puffs: Puff[] = [];
  private raf = 0;
  private last = 0;
  private time = 0;
  private paused = false;
  private hour = 12;
  /** 0 day … 1 full night, from the world clock (setSky); `?hour=` pins it for screenshots and tests. */
  /** The sky's own darkness and dusk gold (the world clock's, or a pinned hour's). */
  private skyDark = 0;
  private skyDusk = 0;
  /**
   * What the land is lit by now: the sky's, and under a section's canopy at least its own gloom (S11: the Deep Wilds,
   * "noon is dusk" — ContinentDef.dim, on its surface only). The same night pass draws it, so Low pays nothing more.
   */
  private get darkness(): number { const d = this.level === this.world ? this.world.def.dim ?? 0 : 0; return Math.max(this.skyDark, d); }
  private get dusk(): number { const d = this.level === this.world ? this.world.def.dim ?? 0 : 0; return Math.max(this.skyDusk, d * .7); }
  /** The sky's phase (setSky) and the eclipse's depth: the world clock as a rule (td-phases.ts) and the eclipse's tint. */
  private skyPhase: SkyPhase = 'day';
  private eclipseDepth = 0;
  private phaseSeen = '';
  /**
   * For the phase specs (`?phase=night|dusk|eclipse`, only under an automated browser; the world clock jumps there):
   * a few of that sky's creatures laid round the Keeper once, standing calm — night creatures, or Eclipse-touched ones.
   */
  private readonly fxPhase: 'night' | 'eclipse' | null = typeof navigator !== 'undefined' && !!navigator.webdriver && typeof location !== 'undefined' ? ((/[?&]phase=(night|eclipse)\b/.exec(location.search)?.[1] ?? null) as 'night' | 'eclipse' | null) : null;
  private fxPhaseLaid = false;
  /**
   * The Seam Eater (td-seam.ts): the risen one, whether it fell this eclipse, each continent's rift (resolved once), and
   * what the canvas last said of it (`data-seam`: risen, half, slain, gone).
   */
  private seam: Mob | null = null;
  /** Shared creatures in a party (Hearth protocol 4; td-coop.ts): host, member, or solo as before. */
  private coop!: TdCoop;
  /** `?fxpeer=1` (automated browsers only): `window.__tdPeer` stands a Keeper beside a task giver, to tap. */
  private readonly fxPeer = typeof navigator !== 'undefined' && !!navigator.webdriver && typeof location !== 'undefined' && /[?&]fxpeer=1\b/.test(location.search);
  /** `?fxcoop=1` (automated browsers only): `window.__tdCoop` lays calm creatures, wounds them, reads the shared set. */
  private readonly fxCoop = typeof navigator !== 'undefined' && !!navigator.webdriver && typeof location !== 'undefined' && /[?&]fxcoop=1\b/.test(location.search);
  /** The co-op spec's quiet: no wild spawns (only what it lays). */
  private fxCoopQuiet = false;
  private coopRoleSeen = '';
  /** Other Keepers' companions (coop-pals.ts): the party's from its channel, everyone's pet and Glim from presence. */
  private readonly palBook = new PalBook();
  private palAcc = 0;
  private palKey = '';
  private palAt = -1e9;
  private seamSlain = false;
  private seamLast = '';
  private seamSeen = '';
  private readonly rifts = new Map<string, { x: number; y: number } | null>();
  /**
   * For the seam specs (`?fxseam=1`, only under an automated browser): the world clock jumps into an eclipse
   * (world-clock.service) and the Eater rises once, calm (no sight), a few steps from the Keeper on open ground;
   * `window.__tdSeam` makes it attack, wounds it to half, fells it, and holds the world still for a photograph.
   */
  private readonly fxSeam = typeof navigator !== 'undefined' && !!navigator.webdriver && typeof location !== 'undefined' && /[?&]fxseam=1\b/.test(location.search);
  private fxSeamLaid = false;
  private fxFrozen = false;
  private pinned: number | null = null;
  private scale = 2;
  private cam = { x: 0, y: 0, w: 0, h: 0 };
  /**
   * The HUD over the world (docs/handoff/dirfix.md), measured four times a second: the side rails' depth into the
   * canvas (`[data-world-rail]`, css px: the phone's skill column and potion belt), and the boxes the world's name
   * plates keep clear of (`[data-world-avoid]`, the armed Interact prompt; backing px from the canvas's corner).
   */
  private readonly hud = { l: 0, r: 0, at: -1, n: 0, avoid: new Float64Array(AVOID_MAX * 4), en: 0, elite: new Float64Array(AVOID_MAX * 4) };
  /**
   * How far the follow point sits right of the canvas's centre (art px; negative: left): half the rails' difference,
   * so the Keeper stands in the middle of the world the rails leave, plus what it takes to bring the target out from
   * under a rail. Eased; snapped under reduced motion.
   */
  private viewShift = 0;
  private stateTimer = 0;
  private message = '';
  private nearby: TdStall | null = null;
  /** Head marks over task givers, by keeper id ('!' a task on offer, '?' one to hand in): setTaskMarks. */
  private taskMarks: Readonly<Record<string, '!' | '?'>> = {};
  private glim = { x: 0, y: 0, shown: true };
  /** Glim's face, its bond's glow and powers, a flight (pointing, a cheer, Show me), what it has pointed at, its sparks. */
  private glimFeel: { mood: GlimMood; t: number } = { mood: 'calm', t: 0 };
  private glimBright = false;
  private glimPowerSet = { lamp: false, missed: false };
  private glimFlight: { x: number; y: number; phase: 'out' | 'hold' | 'back'; hold: number } | null = null;
  private glimTrail: { x: number; y: number; t: number } | null = null;
  private readonly glimTold = new Set<string>();
  private glimPointT = 4;
  private glimDartT = 10;
  private glimFlashT = 0;
  private glimTellKey = '';
  private sparks: Spark[] = [];
  /** The pet following (setPet), the Keeper's stillness (the companions idle by it) and his breadcrumbs (the pet's way round corners). */
  private pet: PetBody | null = null;
  private stillT = 0;
  /** td-roam: where the Keeper stands, and the pet's own stroll. */
  private readonly petStand = new Stand();
  private readonly petRoam = newRoam();
  private readonly trail: { x: number; y: number }[] = [];
  /** The loot filter (setCombatRules): a pet fetches only the gear it shows. */
  private lootFilter: LootFilter = 'all';
  /** E2E only (e2e/td-pets.spec.ts): with `?petfetch=1` under an automated browser, two real materials lie a few steps off. */
  private readonly petFetchTest = typeof navigator !== 'undefined' && !!navigator.webdriver && typeof location !== 'undefined' && /[?&]petfetch=1\b/.test(location.search);
  private petFetchLaid: unknown = null;
  private dark: HTMLCanvasElement | null = null;
  /** The darkness pass (td-night.ts): the player's setting, this frame's pass and lights, the stepped sprites by radius. */
  private nightSetting: NightSetting = 'full';
  private night: NightPass = { rgb: [0, 0, 0], alpha: 0, warm: 0, amount: 0 };
  private nightLights: NightLight[] = [];
  private nightSeen = '';
  private readonly holeSprites = new Map<number, HTMLCanvasElement>();
  private readonly warmSprites = new Map<number, HTMLCanvasElement>();
  private readonly mobEyes = new Map<string, EyeSpot[][]>();
  private readonly mobShades = new Map<string, HTMLCanvasElement>();
  /** The fog pass: one tileable bank of mist, the half-resolution layer it is laid into, the clear patch round the Keeper. */
  private fogTile: HTMLCanvasElement | null = null;
  private fogLayer: HTMLCanvasElement | null = null;
  private fogHole: HTMLCanvasElement | null = null;
  private readonly unbind: (() => void)[] = [];
  /** The Slate is open: the Keeper faces the camera and looks at it in their hands. */
  private phone = false;
  /** The iso light map at one buffer px an iso px (a fine pointer and more than four cores: a desktop); else at two. */
  private readonly fineLight = typeof matchMedia !== 'undefined' && !matchMedia('(pointer: coarse)').matches && (typeof navigator === 'undefined' || (navigator.hardwareConcurrency ?? 8) > 4);
  private frameError = false;
  /** The objects drawn this frame (smoke, lights and fireflies read them). */
  private visible: TdObject[] = [];
  /** The effects pass: aura motes and ward shards (visual only), the ward last seen, reduced motion. */
  private motes: Mote[] = [];
  private moteT = 0;
  private wardSeen = 0;
  /** Loot pops alive, and the gear drops seen last frame (a new one pops as it lands, a vanished one at the feet as it is taken). */
  private pops: LootPop[] = [];
  private seenDrops = new Map<string, { x: number; y: number; rung: LootRung }>();
  private seenLevel: unknown = null;
  /**
   * Screenshot-only (e2e/td-fx2-shots.spec.ts): with `?fxloot=1` under an automated browser, one drop of every rung
   * lies round the Keeper. Drawn only — never in the MobSystem, so nothing can be picked up and nothing reaches a save.
   */
  /**
   * Screenshot-only (e2e/td-mobs-shots.spec.ts, S6): with `?fxs6=aura|raise|meteor|pets` under an automated browser, a
   * scene of the monsters' abilities and pack auras laid round the Keeper on open grass (calm, so the picture holds).
   */
  private readonly fxS6: string | null = typeof navigator !== 'undefined' && !!navigator.webdriver && typeof location !== 'undefined' ? (/[?&]fxs6=(aura|raise|meteor|pets|loot)\b/.exec(location.search)?.[1] ?? null) : null;
  private fxS6Laid = false;
  private fxS6T = 0;
  private readonly fxLoot = typeof navigator !== 'undefined' && !!navigator.webdriver && typeof location !== 'undefined' && /[?&]fxloot=1\b/.test(location.search);
  /** For the screenshot spec (`?fxgold=1`, only under an automated browser): three real Gold piles laid east of the Keeper, once. */
  private readonly fxGold = typeof navigator !== 'undefined' && !!navigator.webdriver && typeof location !== 'undefined' && /[?&]fxgold=1\b/.test(location.search);
  private fxGoldLaid = false;
  /**
   * The Cold Hearth (td-hearth.ts, design-bible §5.8): the hearths lit, the wake point and the blessings held (the host
   * hands them in: setHearths), the fallen purse (setFallenPurse), and the wake after a fall (the veil, then the hearth).
   */
  private hearthLit = new Set<string>();
  private hearthWake: string | null = null;
  private hearthBlessed = 0;
  private purse: { area: string; x: number; y: number; gold: number } | null = null;
  private waking: { t: number; moved: boolean } | null = null;
  private hearthSeen = '';
  /**
   * Protocol 10 (play/world/keeper-life.ts): the room keeps this Keeper's life. The screen still shows every blow,
   * heal and potion at once; what the room did not see goes to it as claims (LifeMirror), each snapshot's word is the
   * truth plus what is still on its way, and the fall is the room's call (`roomDown`).
   */
  private life: LifeMirror | null = null;
  /** Life after the last accounting; a room blow's local share since; other harm since; regen's fractions. */
  private lifeMark = 0;
  private lifeBiteLocal = 0;
  private lifeHurt = 0;
  private lifeFrac = 0;
  private inRoomBite = false;
  private lifeBusy = false;
  private lifeSentAt = 0;
  private lifeGuardSent = '';
  /** The room holds this Keeper down (its fall is under way until a hearth wakes it). */
  private roomDown = false;
  // ── S5: allies (world/ally-claims.ts) ──
  /** The life of the Keepers near, as the room keeps it (its snapshots' `al`). */
  private readonly allyLife = new Map<string, { h: number; m: number; d: boolean }>();
  /** Where this Keeper last fell (a Rekindle stands it up there). */
  private lastFallAt: { continent: string; level: string; x: number; y: number } | null = null;
  /** Heals this screen claimed on others (life), for the e2e. */
  private allyHealSent = 0;
  /** The room's most life (it may clamp the screen's). */
  private roomMax = 0;
  /** The wake claim's sequence: the room's "down" from before it took the wake is old news. */
  private wakeQ = 0;
  /** For the hearth specs (`?fxfall=1`, only under an automated browser): `window.__tdHearth` can fell the Keeper and stand him at a hearth. */
  /** For the party spec (`?fxparty=1`, only under an automated browser): `window.__tdParty` fells the nearest creature (the real kill path) or hurts the Keeper. */
  private readonly fxParty = typeof navigator !== 'undefined' && !!navigator.webdriver && typeof location !== 'undefined' && /[?&]fxparty=1\b/.test(location.search);
  private readonly fxFall = typeof navigator !== 'undefined' && !!navigator.webdriver && typeof location !== 'undefined' && /[?&]fxfall=1\b/.test(location.search);
  /**
   * For the elite specs (`?fxelite=1`, only under an automated browser): a champion pack east of the Keeper and a named
   * unique with three affixes west of him, once — real MobSystem packs, standing calm (no sight) so the shot holds still.
   * `?fxelite=fight` lets them hunt (sight kept), to see the affixes work.
   */
  private readonly fxElite = typeof navigator !== 'undefined' && !!navigator.webdriver && typeof location !== 'undefined' ? (/[?&]fxelite=(1|fight)\b/.exec(location.search)?.[1] ?? null) : null;
  private fxEliteLaid = false;
  private eliteSeen = '';
  private goldSeen = -1;
  private showcase: Drop[] = [];
  /** Items other Keepers (or this one) left on the ground, as the Hearth relays them (protocol 6; play/trade). */
  private shared: Drop[] = [];
  /** Protocol 7: room ground ids gone for good here (taken, crumbled), and those asked for and not yet answered. */
  private readonly roomGone = new Set<string>();
  private readonly roomTaking = new Set<string>();
  private roomArea = '';
  private groundSeen = '';
  private tellSeen = '';
  /** The Seam-Cant line over the Keeper (design-bible §4.0): the last spell's words, their tone, and how long they have hung. */
  private cant: { text: string; color: string; age: number } | null = null;
  private cantSeen = '';
  private popSeen = '';
  private showcaseLevel: unknown = null;
  private showcaseT = 0;
  /**
   * The mystery layer (td-dark.ts, design-bible §5.3–5.4): the Hush, the shapes at the light's edge, Hollow Footsteps,
   * shy chests, the Nightroads. Session state only (the Hush is a mood of this outing, not a save).
   */
  private readonly darkLayer = new DarkLayer(Math.floor(Math.random() * 1e9).toString(36), cue => this.options.onSfx?.({ kind: cue }));
  private readonly darkSeeded = new WeakSet<object>();
  private darkSeen = '';
  /**
   * The Sexton's Count (shared/sexton; td-sexton.ts): the step and the facts the host hands in (setSextonCount), the
   * stones and the page stood once on Ember Isle, and the Row-Walker's wait before it rises again.
   */
  private sexton: { step: string; facts: ReadonlySet<string> } = { step: 'offer', facts: new Set() };
  private readonly sextonSeeded = new WeakSet<object>();
  private sextonSeen = '';
  private walkerT = 0;
  private walkerUp = false;
  private fxSextonCalm = false;
  /** The effects' photographs: the fight held still (webdriver only, __tdArt.freeze). */
  private fxFreeze = false;
  /** For the chain's e2e (`?fxsexton=1`, only under an automated browser): `window.__tdSexton` walks the Keeper to each place of it. */
  private readonly fxSexton = typeof navigator !== 'undefined' && !!navigator.webdriver && typeof location !== 'undefined' && /[?&]fxsexton=1\b/.test(location.search);
  /**
   * For the dark specs (only under an automated browser): `?hush=0..100` holds the Hush there (awake anywhere, any
   * level); `?fxdark=1` lets `window.__tdDark.lay()` stand two shapes at the light's edge (held for a photograph) with a spell
   * of footsteps; with either, `window.__tdDark` can walk the Keeper to a shy chest or a Nightroad and fire an omen.
   */
  private readonly fxHush: number | null = (() => {
    if (typeof navigator === 'undefined' || !navigator.webdriver || typeof location === 'undefined') return null;
    const m = /[?&]hush=(\d{1,3})\b/.exec(location.search);
    return m ? Math.max(0, Math.min(100, Number(m[1]))) : null;
  })();
  private readonly fxDark = typeof navigator !== 'undefined' && !!navigator.webdriver && typeof location !== 'undefined' && /[?&]fxdark=1\b/.test(location.search);
  private readonly peers = new TdPeers();
  /** The last Keeper a tap named, and when (a second tap on them walks through: tap()). */
  private peerTapped: { id: string; at: number } | null = null;
  private readonly reduceMq = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
  /** Reduced motion, read live: the same shapes, no travel (spec §Rules 6). */
  private get still(): boolean { return !!this.reduceMq?.matches; }

  constructor(private readonly canvas: HTMLCanvasElement, private readonly options: EngineOptions) {
    // Opaque (every frame paints the whole canvas): the compositor never blends it with the page under it.
    this.ctx = this.worldCtx = canvas.getContext('2d', { alpha: false })!;
    this.world = new TdWorld();
    this.continents.set(this.world.continent, this.world);
    this.map = this.world.town;
    this.level = this.world;
    this.mobs = new MobSystem({
      options: this.options,
      walkable: (c, r) => this.level.walkable(c, r),
      levelId: () => this.level.id,
      player: () => this.player,
      hurtPlayer: n => this.hurt(n),
      healPlayer: n => { this.hp = Math.min(this.maxHp, this.hp + n); },
      playerHp: () => this.hp,
      lifeBite: (cut, land) => this.roomBite(cut, land),
      hover: (c, r) => this.level.walkable(c, r) || this.level.ground(c, r) === 'ember' || this.level.ground(c, r) === 'blackwater',
      passable: (c, r) => { const g = this.level.ground(c, r); return g !== 'rock' && g !== 'wall' && g !== 'vinewall' && g !== 'bark'; },
      // Sight (td-sight.ts): whatever the walkability map keeps feet off stops a ray and a shot — walls, rock, stalls,
      // trees, a shut door — except the low ground a shot flies over (water, embers, the fens, the leaf-sea).
      sight: (c, r) => { const g = this.level.ground(c, r); return g !== 'water' && g !== 'ember' && g !== 'blackwater' && g !== 'canopy' && !this.level.walkable(c, r); },
      swung: at => { this.actT = .3; if (!this.kAnim) { const k = skillKit(this.basicSkill()); this.kAnim = { anim: k.anim, t: 0, el: k.el }; } if (at && Math.abs(at.x - this.player.x) > 2) this.player.face = at.x < this.player.x ? -1 : 1; this.player.dir = 'side'; },
      // No elite pack in a town, a village or the clear ground round them (td-elites.ts).
      safeAt: (x, y) => this.level === this.world && this.world.safeAt(Math.floor(x / TILE), Math.floor(y / TILE)),
      seek: secs => this.seekNow(secs),
      waygate: secs => this.gates.open(this.time, secs),
      dash: (x, y) => this.dashTo(x, y),
      say: key => this.say(key),
    });
    this.gates = new TdWaygates({
      here: () => this.whereabouts,
      hearths: () => this.hearths,
      inTown: () => this.level === this.world && this.world.inSettlement(Math.floor(this.player.x / TILE), Math.floor(this.player.y / TILE)),
      bossFight: () => bossFighting(this.player, this.mobs.mobs),
      seamFight: () => !!this.seam && this.seam.hp > 0,
      travel: to => { const ok = this.restoreWhereabouts(to); if (ok) { this.path = []; this.arrive = null; this.player.dir = 'down'; } return ok; },
      say: key => this.say(key),
      partyGates: () => this.peers.partyGates(),
    });
    // Elite packs (roadmap §10 item 3): on in the world, a fresh salt each session so the same spot is not always one.
    this.mobs.elites = true; this.mobs.levelGap = true;
    this.coop = new TdCoop(this.mobs, {
      send: body => this.options.onCoopSnap?.(body) ?? Promise.resolve(false),
      claim: body => this.options.onCoopHits?.(body) ?? Promise.resolve(false),
      killed: kill => this.options.onCoopKill?.(kill) ?? 'none',
      now: () => performance.now(),
      phase: () => (this.pinned !== null ? phaseOfHour(this.pinned) : this.skyPhase),
      still: () => this.still,
      role: (role, was) => this.coopRole(role, was),
      cue: why => this.options.cueText?.(why) ?? '',
      life: me => this.lifeHeard(me),
      down: (to, x, y, self) => this.coopDown(to, x, y, self),
      ally: e => this.allyEvent(e),
      allies: al => { this.allyLife.clear(); for (const [id, h, m, d] of al) this.allyLife.set(id, { h, m, d: d === 1 }); },
      kinOn: () => this.roomKin,
    });
    this.mobs.eliteSalt = Math.floor(Math.random() * 1e9).toString(36);
    this.player = { painter: new KeeperPainter(defaultLook()), x: this.map.spawn.x, y: this.map.spawn.y, face: 1, dir: 'down', moving: false, t: 0 };
    this.placeCompanions();
    this.populate();
    this.bindInput();
    try { const h = new URLSearchParams(window.location.search).get('hour'); if (h !== null && h !== '') { this.pinned = Math.max(0, Math.min(24, Number(h))); const k = skyOfHour(this.pinned); this.skyDark = k.darkness; this.skyDusk = k.glow; } } catch { /* no URL */ }
    this.darkLayer.pinned = this.fxHush;
    if (this.fxDark || this.fxHush !== null) (window as unknown as Record<string, unknown>)['__tdDark'] = {
      chest: (id?: string) => this.fxToChest(id),
      lay: () => { if (this.fxDark) this.layDarkShowcase(); return this.darkLayer.shapes.length; },
      road: (id?: string, where?: 'shore' | 'nook') => this.fxToRoad(id, where),
      omen: (kind: 'bell' | 'flicker' | 'whisper' | 'name') => this.darkLayer.fire(kind, 1, { keeper: this.player, own: this.ownLight(), glim: this.glimLight(), still: this.still }),
      hush: (n: number) => { this.darkLayer.pinned = Math.max(0, Math.min(100, n)); },
      state: () => this.darkState(),
    };
    // The zone specs (webdriver only): stand the Keeper on a tile of the world (the nearest walkable), lay a creature
    // at a zone's level beside him, and read the zone underfoot (td-zones.ts).
    // The art pass's camera (webdriver only; e2e/td-art-shots.spec.ts): the arcane aura on the Keeper, the motes alive.
    if (typeof navigator !== 'undefined' && navigator.webdriver) (window as unknown as Record<string, unknown>)['__tdArt'] = {
      aura: (on: boolean | AuraLookId) => { this.artAura = on === true ? 'arcane' : on ? on : null; },
      // A pulse now (the aura photographs), and the pulses running.
      pulse: () => { this.auraFx.pulse(1.3); this.auraBeat = this.time; return this.auraFx.pulsing; },
      perf: () => this.perf?.splice(0) ?? [],
      // Iso: ms spent per section of drawIso since the last call (ground, floor, queue, draw, air, light, ui, bake, floor's
      // shadows, floor's ground effects) and, last, the frames.
      // Iso: skip sections of drawIso (1 ground, 2 floor, 4 standing, 8 air, 16 fog/light, 32 world UI) to price each.
      isoSkip: (mask: number) => { this.isoSkip = mask; },
      // The transform the floor pass (Nightroad planks, auras, tells) last drew under, and the floor plane's own.
      isoFloor: () => { const m = this.isoFloorAt, s = this.scale, ic = this.isoCam; return m ? { got: [m.a, m.b, m.c, m.d, m.e, m.f], want: [s, s / 2, -s, s / 2, -ic.x * s, -ic.y * s] } : null; },
      // Where a world foot (lifted `lift` px) is on the page, either projection; and what the Keeper is targeting.
      pageOf: (x: number, y: number, lift = 0) => this.clientOf(x, y, lift),
      target: () => { const m = this.mobs.target; return m ? { x: Math.round(m.x), y: Math.round(m.y), h: m.def.h } : null; },
      // The follow point's shift (art px) and the rails measured (css px): e2e/td-dirfix.spec.ts.
      view: () => ({ shift: this.viewShift, l: this.hud.l, r: this.hud.r, avoid: this.hud.n, faded: this.isoFaded }),
      // Target the creature placed last (or the i-th from the end): the camera's framing spec.
      aim: (i = 1) => { const m = this.mobs.mobs[this.mobs.mobs.length - i]; this.mobs.target = m ?? null; return !!m; },
      // The name plates drawn last frame, page px [left, top, right, bottom] each (the Interact prompt spec).
      plates: () => { const r = this.canvas.getBoundingClientRect(), k = this.canvas.width / Math.max(1, r.width), out: number[][] = [];
        for (let i = 0; i + 3 < this.plateLog.length; i += 4) out.push([r.left + this.plateLog[i] / k, r.top + this.plateLog[i + 1] / k, r.left + this.plateLog[i + 2] / k, r.top + this.plateLog[i + 3] / k]);
        return out; },
      // Iso: a calm creature standing just behind the nearest tree whose crown fades, `min`–`reach` px from the Keeper
      // (`back` px up the screen behind its trunk); the tree's foot and the creature's, or null (e2e/td-dirfix.spec.ts).
      behindTree: (type: string, level: number, min = 24, reach = 160, back = 10) => {
        const def = MOBS[type], p = this.player; if (!def) return null;
        let best: TdObject | null = null, bd = Infinity;
        for (const o of this.level.objectsIn(p.x - reach, p.y - reach, p.x + reach, p.y + reach)) {
          const ia = o.kind === 'tree' ? isoArt(o.sprite()) : null, d = Math.hypot(o.x - p.x, o.y - p.y);
          if (ia?.fades && d > min && d < reach && d < bd) { best = o; bd = d; }
        }
        if (!best) return null;
        const m = this.mobs.place(`fx-behind:${type}:${this.mobs.mobs.length}`, { ...atZoneLevel(def, level), sight: 0 }, best.x - back, best.y - back);
        m.wait = 1e9;
        return { tree: { x: best.x, y: best.y }, mob: { x: m.x, y: m.y } };
      },
      isoFlush: (on: boolean) => { this.isoFlush = on; },
      isoProf: () => { const r = Array.from(this.isoProf); this.isoProf.fill(0); return r; },
      // The standing pass per kind since the last call: { kind: [ms, items] } (td-engine K).
      isoKinds: () => { const out: Record<string, [number, number]> = {}, pk = this.isoKindMs; for (const [name, k] of Object.entries(K)) if (pk[k * 2 + 1]) out[name] = [Math.round(pk[k * 2]), pk[k * 2 + 1]]; if (pk[61]) out['structBake'] = [Math.round(pk[60]), pk[61]]; pk.fill(0); return out; },
      isoLand: (g: string | null) => { this.isoLand = g as Ground | null; this.isoGen++; },
      isoBake: () => { const st = this.isoGround?.stats; const r = st ? Array.from(st) : []; st?.fill(0); return r; },
      motes: () => this.auraFx.alive,
      // Isometric B's HD creatures: the contact sheet, and the baked cells (count, pixels, kinds) for the memory check.
      hdGallery: (ids?: string[], anims?: Anim[], k?: number, frames?: number[]) => hdGallery(ids, anims, k, frames),
      hdStats: () => hdStats(),
      hdIds: () => hdIds(),
      // The HD figures' cached sheets (td-hd-keeper.ts), bytes: the phone memory check.
      hdBytes: () => hdFigureBytes(),
      // The ground dressing's isometric twins (td-iso-props.ts): bakes so far, their ms, and the baked canvas pixels.
      isoProps: () => ({ ...isoPropBakes(), px: isoPropPixels() }),
      // The effects' photographs (td-iso-fx-show.ts; e2e/td-iso-fx-shots.spec.ts): a fight, a boss's telegraph, the
      // dungeon dressing round the Keeper; `freeze` holds the fight still (no creature or effect steps) for the camera.
      fight: () => layFight(this.mobs, this.player),
      boss: () => layBoss(this.mobs, this.player),
      dress: () => this.level instanceof HandLevel ? layDressing((this.level as unknown as { objects: TdObject[] }).objects, this.player) : 0,
      freeze: (on: boolean) => { this.fxFreeze = on; },
      // The 3D view's photographs: every creature near bleeds a third of its life away; the `n` nearest fall.
      wound: (n: number) => {
        const p = this.player, near = this.mobs.mobs.filter(m => m.hp > 0 && Math.hypot(m.x - p.x, m.y - p.y) < 220).sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y));
        near.forEach((m, i) => { m.hp = i < n ? 0 : Math.max(1, m.hp * .66); if (i < n) this.mobs['kill'](m); });
        return near.length;
      },
      // S9's photographs (e2e/td-s9-shots.spec.ts): the given rows at their rank (the Keeper's own calling), a full purse
      // of mana, the nearest creature targeted, and the row cast. Returns why not, or null.
      cast: (ranks: Record<string, number>, id: string, marks: Record<string, number> = {}) => {
        this.mobs.setRanks(ranks as Partial<Record<SkillId, number>>, null, marks as Partial<Record<SkillId, number>>);
        this.mobs.maxMana = Math.max(this.mobs.maxMana, 9999); this.mobs.mana = this.mobs.maxMana; this.mobs.cooldowns[id as SkillId] = 0;
        if (!this.mobs.target) { let best: Mob | null = null, bd = Infinity; for (const m of this.mobs.mobs) { const d = Math.hypot(m.x - this.player.x, m.y - this.player.y); if (d < bd) { bd = d; best = m; } } this.mobs.target = best; }
        return this.mobs.useAbility(id as SkillId);
      },
      // What S9's photographs can read back: the effects and zones alive now, by kind.
      fx: () => ({ effects: this.mobs.effects.map(e => e.kind + ':' + Math.round(e.x) + ',' + Math.round(e.y) + ':' + (e.r ?? '') + ':' + (e.w ?? '')), player: [Math.round(this.player.x), Math.round(this.player.y)], zones: this.mobs.zones.map(z => z.kind), minions: this.mobs.minions.map(k => `${k.kind ?? 'skel'}@${Math.round(k.x)},${Math.round(k.y)}`), beasts: this.mobs.beasts.map(b => `${b.kind}@${Math.round(b.x)},${Math.round(b.y)}`) }),
      // The art-direction prototype's photographs: a pet at the Keeper's side (td-artopt.ts).
      pet: (id: string) => { this.setPet({ id, name: 'Kit', hat: false, ability: 'none' as unknown as PetAbility, level: 3, command: 'stay' as PetCommand }); return !!this.pet; },
      // Stand the Keeper on a hand-made level (or the surface) of this continent (or another), at tile (c, r) or the nearest free spot.
      visit: (level: string, c: number, r: number, continent?: string) => this.restoreWhereabouts({ continent: continent ?? this.world.continent, level, x: c * TILE + TILE / 2, y: r * TILE + TILE - 2 }),
      // The nearest worn road through grass (a dirt tile with grass to either side): the Keeper stands beside it.
      road: (dc = 1) => {
        const pc = Math.floor(this.player.x / TILE), pr = Math.floor(this.player.y / TILE), g = (c: number, r: number) => this.level.ground(c, r);
        for (let d = 0; d <= 60; d++) for (let y = -d; y <= d; y++) for (let x = -d; x <= d; x++) {
          if (Math.max(Math.abs(x), Math.abs(y)) !== d) continue;
          const c = pc + x, r = pr + y;
          if (g(c, r) !== 'dirt' || g(c + 3, r) !== 'grass' || g(c - 3, r + 2) !== 'grass' || !footFree(this.level, (c + dc) * TILE + TILE / 2, r * TILE + TILE - 2)) continue;
          this.player.x = (c + dc) * TILE + TILE / 2; this.player.y = r * TILE + TILE - 2; this.path = [];
          this.placeCompanions();
          return { c, r };
        }
        return null;
      },
    };
    // S8's e2e (webdriver only): a night event forced on now, a strike's tell on the Keeper (or beside him), what the
    // sky and the night are doing, and a step to an event's place.
    if (typeof navigator !== 'undefined' && navigator.webdriver) (window as unknown as Record<string, unknown>)['__tdS8'] = {
      night: (id: string) => { if (!(NIGHT_EVENT_IDS as readonly string[]).includes(id)) return false; this.nightEvents.forced = { id: id as NightEventId, at: this.nightClock() }; return true; },
      strike: (dx = 0, dy = 0) => { this.weatherFx.rings.push({ x: this.player.x + dx, y: this.player.y + dy, t: 0, seed: 7 }); this.options.onSky?.({ kind: 'tell' }); return true; },
      soon: () => { this.weatherFx.strikeSoon(); return true; },
      take: (id: string) => this.mobs.takeDrop(id),
      // Everything near stands calm (a photograph of a night event holds still; nothing bites the Keeper meanwhile).
      // From now on every creature stands calm and the Keeper stays whole (a photograph in a high section holds still).
      calm: () => { this.fxS8Calm = true; return true; },
      // Stand beside the Relief Column's fourth man (as one walking at its side would).
      beside: () => {
        const e = this.nightEvents.now.find(x => x.id === 'relief-column');
        if (!e) return null;
        const p = this.nightEvents.soldierAt(e.t, 3), spot = standNear(this.world, p.x + 24, p.y);
        this.player.x = spot.x; this.player.y = spot.y; this.path = []; this.placeCompanions();
        return { t: e.t, c: Math.floor(p.x / TILE), r: Math.floor(p.y / TILE) };
      },
      kiln: () => { if (!this.nightEvents.kilnLive()) return false; this.lightKiln(); return true; },
      board: () => { this.boardRead = ''; this.readBoard(); return this.boardRead || this.messageKey; },
      places: () => ({ ...NIGHT_PLACES }),
      // S11 part 2, the Bell Under the Water: the note's age, the keyhole, the Lampfish out.
      underbell: () => ({ ...(this.nightEvents.underbell() ?? { age: null, keyhole: false }), dark: this.nightEvents.lampsOut() }),
      barks: () => WEATHER_BARKS.map(b => b.npc),
      state: () => ({
        events: this.nightEvents.now.map(e => ({ id: e.id, t: Math.round(e.t * 10) / 10, night: e.night })),
        tracks: Object.fromEntries((NIGHT_EVENT_IDS as readonly NightEventId[]).map(id => [id, this.nightEvents.trackOf(id)])),
        strikes: this.weatherFx.strikes, rings: this.weatherFx.rings.length, flashes: this.weatherFx.flashes, flash: this.weatherFx.flash,
        weather: this.weatherFx.now.state, hp: Math.round(this.hp), maxHp: this.maxHp, wet: this.mobs.kst.wet > 0,
        fire: this.mobs.skyFire, spores: this.mobs.sporeSky, wetHalf: this.mobs.wetHalf, mealLightning: this.mobs.mealLightning,
        drops: this.mobs.drops.filter(d => d.id.startsWith('night:')).map(d => ({ id: d.id, x: Math.round(d.x), y: Math.round(d.y) })),
        message: this.messageKey || this.message, area: this.world.continent, level: this.level.id,
        x: Math.round(this.player.x), y: Math.round(this.player.y),
      }),
    };
    // S10's screenshots (webdriver only): the Antlered Storm raised beside the Keeper with its party form (offline it
    // is the room's alone), the Keeper at the Storm-Struck Oak, party-mates pinned beside him, and what the form shows.
    if (typeof navigator !== 'undefined' && navigator.webdriver) (window as unknown as Record<string, unknown>)['__tdS10'] = {
      oak: () => {
        const b = WORLD_BOSSES.find(x => x.id === 'antlered-storm');
        if (!b?.at || this.world.continent !== b.area || this.level !== this.world) return null;
        const spot = standNear(this.world, b.at.c * TILE + TILE / 2, (b.at.r + 5) * TILE + TILE);
        this.player.x = spot.x; this.player.y = spot.y; this.path = []; this.placeCompanions();
        return { c: Math.floor(spot.x / TILE), r: Math.floor(spot.y / TILE) };
      },
      // S10b: the same for the Last Siege and the Fogmother — to its arena (`go`), raised beside the Keeper (`raise`);
      // the tower on its track (it rolls), the Fogmother with her three posts (lit with `light`).
      go: (id: string) => {
        const b = WORLD_BOSSES.find(x => x.id === id);
        if (!b?.at || this.world.def.id !== b.area || this.level !== this.world) return null;
        const at = b.track?.[1] ?? b.at, spot = standNear(this.world, at.c * TILE + TILE / 2, (at.r + (b.track ? 0 : 4)) * TILE + TILE);
        this.player.x = spot.x; this.player.y = spot.y; this.path = []; this.placeCompanions();
        return { c: Math.floor(spot.x / TILE), r: Math.floor(spot.y / TILE) };
      },
      raise: (id: string, share = 1, dx = 72, dy = -16) => {
        const b = WORLD_BOSSES.find(x => x.id === id);
        if (!b) return null;
        for (const o of [...this.mobs.mobs]) if (o.form) this.mobs.banish(o);
        // (The photographs' Keeper is level 1: the level gap would make a form's 1-point blow fell him outright.)
        this.mobs.levelGap = false;
        const def = formedBossDef(b, atZoneLevel(MOBS[b.base], b.level));
        const x = this.player.x + dx, y = this.player.y + dy, m = this.mobs.place(WORLD_BOSS_KEY(b.id), def, x, y);
        m.form = b.form; m.elite = { rank: 'unique', role: 'leader', affixes: [...b.affixes], name: b.name };
        m.hp = Math.max(1, Math.round(def.hp * share) - 1);
        if (b.track) m.track = { pts: [{ x, y }, ...b.track.slice(2).map(p => ({ x: p.c * TILE + TILE / 2, y: p.r * TILE + TILE }))], i: 1, t: 0 };
        if (b.posts && b.at) m.posts = b.posts.map(p => ({ x: this.player.x + (p.c - b.at!.c) * TILE * .7, y: this.player.y + (p.r - b.at!.r) * TILE * .6, lit: false, hold: 0 }));
        return { hp: m.hp, max: m.def.hp, look: m.def.sheet ?? null };
      },
      light: (n = 3) => {
        const m = this.mobs.mobs.find(x => x.form && x.posts);
        if (!m?.posts) return 0;
        m.posts.slice(0, n).forEach((p, i) => { p.lit = true; this.mobs.partySeen({ m: 'post', n: i, x: p.x, y: p.y, t: 600 }); });
        return n;
      },
      storm: (share = 1, dx = 64, dy = -8) => {
        const b = WORLD_BOSSES.find(x => x.id === 'antlered-storm');
        if (!b) return null;
        const def = formedBossDef(b, atZoneLevel(MOBS[b.base], b.level));
        const m = this.mobs.place(WORLD_BOSS_KEY(b.id), def, this.player.x + dx, this.player.y + dy);
        m.form = b.form; m.elite = { rank: 'unique', role: 'leader', affixes: [], name: b.name };
        m.hp = Math.max(1, Math.round(def.hp * share) - 1);
        return { hp: m.hp, max: m.def.hp };
      },
      mates: (names: string[] = ['Bryn', 'Odo', 'Sela']) => {
        this.peers.pinned.length = 0;
        const at = [[-64, -40], [-86, 34], [6, 70]];
        names.forEach((name, i) => this.peers.pinned.push({ id: `fx-${name}`, name, x: this.player.x + at[i % 3][0], y: this.player.y + at[i % 3][1], face: 1, dir: 'down', moving: false, vocation: (['ashguard', 'lanternwright', 'thornstrider'] as const)[i % 3], level: 42, look: '', area: this.peerArea() }));
        this.mobs.others = this.peers.pinned.map(p => ({ id: p.id, x: p.x, y: p.y }));
        return names.length;
      },
      mark: (e: Parameters<MobSystem['partySeen']>[0]) => { this.mobs.partySeen(e); return true; },
      state: () => {
        const m = this.mobs.mobs.find(x => x.form);
        return { look: m?.def.sheet ?? null, scale: m ? mobScale(m) : 0, track: m?.track ? { i: m.track.i, done: !!m.track.done } : null, posts: m?.pb?.posts.filter(p => p.lit).length ?? -1, cut: m?.pb?.cut ?? 1, up: !!m, phase: m?.pb?.phase ?? -1, hp: m ? Math.round(m.hp) : 0, rings: this.mobs.bursts.filter(b => b.pb).length, ringsAt: this.mobs.bursts.filter(b => b.pb).map(b => ({ x: Math.round(b.x), y: Math.round(b.y), r: b.r, t: b.t, tone: b.tone })), others: this.mobs.others.length, cam: { x: Math.round(this.cam.x), y: Math.round(this.cam.y), w: this.cam.w, h: this.cam.h }, marks: this.mobs.partyFx.map(f => f.m), x: Math.round(this.player.x), y: Math.round(this.player.y), stats: m?.pb?.stats ?? null };
      },
    };
    // The gathering e2e (webdriver only): the spots near the Keeper and where their floats are on the page, a step to near
    // one (the spec still taps the float, and the Keeper still walks to its shore), and what the loops are doing.
    if (typeof navigator !== 'undefined' && navigator.webdriver) (window as unknown as Record<string, unknown>)['__tdGather'] = {
      spots: (reach = 900) => {
        const k = this.player;
        return this.level === this.world ? this.world.spotsIn(k.x - reach, k.y - reach, k.x + reach, k.y + reach)
          .map(sp => ({ id: sp.id, water: sp.water, x: sp.x, y: sp.y, shore: sp.shore, d: Math.round(Math.hypot(sp.x - k.x, sp.y - k.y)) }))
          .sort((a, b) => a.d - b.d) : [];
      },
      near: (x: number, y: number, dx = 0, dy = 48) => {
        const tx = x + dx, ty = y + dy;
        for (let d = 0; d < 80; d += 4) for (const [ox, oy] of [[0, d], [d, 0], [-d, 0], [0, -d], [d, d], [-d, d]]) {
          if (footFree(this.level, tx + ox, ty + oy)) { this.player.x = tx + ox; this.player.y = ty + oy; this.path = []; this.placeCompanions(); return true; }
        }
        return false;
      },
      page: (x: number, y: number) => {
        return this.clientOf(x, y);
      },
      fires: () => this.gather.fires.map(f => ({ x: Math.round(f.x), y: Math.round(f.y), left: Math.round(f.left), lv: f.lv })),
      hurt: (n: number) => { this.hp = Math.max(1, this.hp - n); return this.hp; },
      state: () => ({
        fishing: this.gather.fish ? { spot: this.gather.fish.spot.id, n: this.gather.fish.n, wait: this.gather.fish.wait } : null,
        cooking: this.gather.cook ? { n: this.gather.cook.n, range: this.gather.cook.range } : null,
        striking: !!this.gather.strike, fires: this.gather.fires.length, shadows: this.gather.shadowsDrawn, meal: this.gather.meal,
        weather: this.weatherFx.now, wet: this.mobs.kst.wet, flashes: this.weatherFx.flashes, wetness: this.weatherFx.wetness,
        hp: Math.round(this.hp), maxHp: this.maxHp, x: Math.round(this.player.x), y: Math.round(this.player.y), level: this.level.id, continent: this.world.continent,
      }),
    };
    if (typeof navigator !== 'undefined' && navigator.webdriver) (window as unknown as Record<string, unknown>)['__tdZones'] = {
      to: (c: number, r: number) => {
        for (let d = 0; d <= 12; d++) for (let y = -d; y <= d; y++) for (let x = -d; x <= d; x++) {
          if (Math.max(Math.abs(x), Math.abs(y)) !== d || !footFree(this.level, (c + x) * TILE + TILE / 2, (r + y) * TILE + TILE - 2)) continue;
          this.player.x = (c + x) * TILE + TILE / 2; this.player.y = (r + y) * TILE + TILE - 2; this.path = [];
          this.placeCompanions();
          return true;
        }
        return false;
      },
      foe: (type: string, level: number, dx = 40, dy = 0) => {
        const def = MOBS[type]; if (!def) return null;
        const p = this.player, m = this.mobs.place(`fx-zone:${type}:${level}:${this.mobs.mobs.length}`, { ...atZoneLevel(def, level), sight: 0 }, p.x + dx, p.y + dy);
        m.wait = 1e9;
        return m.def.level;
      },
      zone: () => this.zoneHere(),
      keeperLevel: () => this.mobs.keeperLevel,
    };
    // The Reach as an act's e2e (webdriver only; td-sections.ts): where the Keeper is, a seam's gate to walk at, the
    // creatures near (the arrival rule), a hot spot's pack, the section's stones.
    if (typeof navigator !== 'undefined' && navigator.webdriver) (window as unknown as Record<string, unknown>)['__tdReach'] = {
      here: () => ({ area: this.world.continent, level: this.level === this.world ? 'surface' : this.level.id, c: Math.floor(this.player.x / TILE), r: Math.floor((this.player.y - 1) / TILE), land: this.land, veil: !!this.sectionVeil }),
      seams: () => (this.world.def.seams ?? []).map(sm => ({ ...sm })),
      // Stand `k` tiles inside a seam's gate, on its road (the spec then walks out through it).
      atSeam: (id: string, k = 3) => {
        const sm = this.world.def.seams?.find(x => x.id === id);
        if (!sm || this.level !== this.world) return false;
        const a = seamArrival(sm), d = { c: Math.sign(a.c - sm.c), r: Math.sign(a.r - sm.r) };
        const spot = standNear(this.world, (sm.c + d.c * k) * TILE + TILE / 2, (sm.r + d.r * k) * TILE + TILE - 2);
        this.player.x = spot.x; this.player.y = spot.y; this.path = []; this.placeCompanions();
        return true;
      },
      near: (tiles = 8) => this.mobs.mobs.filter(m => m.hp > 0 && Math.hypot(m.x - this.player.x, m.y - this.player.y) <= tiles * TILE).map(m => m.key),
      camp: (id: string) => this.mobs.mobs.filter(m => m.hp > 0 && new RegExp(`^(camp|den|cg):${id}:\\d+$`).test(m.key)).map(m => ({ key: m.key, type: m.def.id, rank: m.elite?.rank ?? null, level: m.def.level })),
      campAt: (id: string) => { const k = this.world.def.camps?.find(x => x.id === id); return k ? { c: k.c, r: k.r, n: k.spawns.length } : null; },
      stones: () => this.landStones(),
      // S11, the Walking Tree: where the copy stands, whether it waits for its blow, whether it has had it.
      walker: () => ({ ...this.nightEvents.walker(), c: Math.floor(this.nightEvents.walker().x / TILE), r: Math.floor((this.nightEvents.walker().y - 1) / TILE) }),
    };
    // Sight's e2e (webdriver only; td-sight.ts): a wall between the Keeper and a calm boss, a raw bolt thrown at it
    // anyway, the raised laid on one spot to watch them spread.
    if (typeof navigator !== 'undefined' && navigator.webdriver) (window as unknown as Record<string, unknown>)['__tdLos'] = {
      // The nearest wall (three tiles of it) with open floor two tiles either side and no sight across: the Keeper on one
      // side, the boss (calm, sturdy) on the other. Its world spots, or null.
      arena: (type = 'ember-warden', hp = 5000) => {
        const def = MOBS[type]; if (!def) return null;
        const pc = Math.floor(this.player.x / TILE), pr = Math.floor((this.player.y - 1) / TILE), at = (c: number, r: number) => ({ x: c * TILE + TILE / 2, y: r * TILE + TILE - 2 });
        // Side by side first (the wall stands between them on the screen), then one above the other.
        for (const [ox, oy] of [[1, 0], [0, 1]] as const) for (let d = 0; d <= 40; d++) for (let y = -d; y <= d; y++) for (let x = -d; x <= d; x++) {
          if (Math.max(Math.abs(x), Math.abs(y)) !== d) continue;
          const c = pc + x, r = pr + y;
          if (!this.mobs.sight.solid(c, r)) continue;
          {
            // A real wall (three tiles of it across the line), not a lone post.
            if (!this.mobs.sight.solid(c - oy, r - ox) || !this.mobs.sight.solid(c + oy, r + ox)) continue;
            // The wall may be a few tiles thick: the boss on the first open floor past it, two tiles on.
            const a = at(c - 2 * ox, r - 2 * oy);
            let b: { x: number; y: number } | null = null;
            for (let g = 2; g <= 5 && !b; g++) { const q = at(c + g * ox, r + g * oy); if (footFree(this.level, q.x, q.y) && !this.mobs.sight.solid(c + (g - 1) * ox, r + (g - 1) * oy) && this.mobs.sight.solid(c + (g - 2) * ox, r + (g - 2) * oy)) b = q; }
            if (!b || !footFree(this.level, a.x, a.y) || this.mobs.sight.solid(c - ox, r - oy) || this.mobs.sight.sees(a.x, a.y, b.x, b.y)) continue;
            this.player.x = a.x; this.player.y = a.y; this.path = []; this.arrive = null; this.mobs.target = null;
            for (let i = this.mobs.mobs.length - 1; i >= 0; i--) if (this.mobs.mobs[i].key.startsWith('fx-los:')) this.mobs.mobs.splice(i, 1);
            const m = this.mobs.place(`fx-los:${type}`, { ...def, hp, sight: 0, ranged: undefined, rend: undefined, charge: undefined, summon: undefined }, b.x, b.y);
            m.wait = 1e9;
            this.placeCompanions();
            return { keeper: a, boss: b, wall: { c, r } };
          }
        }
        return null;
      },
      boss: () => { const m = this.mobs.mobs.find(x => x.key.startsWith('fx-los:')); return m ? { hp: m.hp, max: m.def.hp, x: Math.round(m.x), y: Math.round(m.y), seen: this.mobs.sees(m), target: this.mobs.target === m } : null; },
      // Where the boss's middle is on the page (for a real tap on it).
      page: () => {
        const m = this.mobs.mobs.find(x => x.key.startsWith('fx-los:')); if (!m) return null;
        return this.clientOf(m.x, m.y, m.def.h / 2);
      },
      // An Ember Bolt thrown at the boss whatever stands between (the path the auto-attack never takes without sight).
      bolt: () => { const m = this.mobs.mobs.find(x => x.key.startsWith('fx-los:')); if (!m) return false; const p = this.player; this.mobs.bolts.push({ x: p.x, y: p.y - 22, to: m, dmg: 40, age: 0, lift: 22 }); return true; },
      cast: (id: string) => { this.mobs.cooldowns[id as SkillId] = 0; this.mobs.mana = this.mobs.maxMana; return this.useAbility(id); },
      attack: (on: boolean) => { this.mobs.attacking = on; },
      // `n` raised all on the Keeper's own feet (as a careless spell would lay them); where they stand now.
      raise: (n = 6) => { this.mobs.minions.length = 0; for (let i = 0; i < n; i++) this.mobs.minions.push({ id: 9100 + i, x: this.player.x, y: this.player.y, hp: 400, maxHp: 400, dmg: [3, 5], cd: .6, t: 1, face: 1, life: Infinity, hit: 0, target: null }); return n; },
      kin: () => this.mobs.minions.map(k => ({ x: Math.round(k.x), y: Math.round(k.y) })),
      state: () => ({ walled: this.mobs.walled, bolts: this.mobs.bolts.length, puffs: this.mobs.effects.filter(e => e.kind === 'puff').length, rays: this.mobs.sight.castTotal, asked: this.mobs.sight.asked, x: Math.round(this.player.x), y: Math.round(this.player.y), level: this.level.id }),
    };
    // The Ashguard's e2e (webdriver only): a creature at the Keeper's side to swing at, and the blade's count.
    // The ground's piles (td-ground-pile.ts), where they are on the page, and a coin pile laid at a distance (the
    // walk-over check: Gold comes by itself, nothing else does).
    if (typeof navigator !== 'undefined' && navigator.webdriver) (window as unknown as Record<string, unknown>)['__tdGround'] = {
      piles: () => [...pilesOf(this.groundLoot()).entries()].map(([key, list]) => ({ key, n: list.length, ids: list.map(g => g.id), labels: list.map(g => g.label), ...this.onPage(list[0].x, list[0].y, 4) })),
      me: () => ({ x: Math.round(this.player.x), y: Math.round(this.player.y), ...this.onPage(this.player.x, this.player.y, 4) }),
      labels: () => this.showLabels,
      lay: (kind: 'gold' | 'ore', dx: number, dy = 0, n = 25) => {
        const id = `fx-ground:${kind}:${this.mobs.drops.length}:${Math.round(this.time * 1000)}`;
        const x = this.player.x + dx, y = this.player.y + dy;
        if (kind === 'gold') this.mobs.drops.push({ id, x, y, coins: n, qty: 0, label: `${n} Gold`, color: '#e6c35a', age: 1 });
        else this.mobs.drops.push({ id, x, y, coins: 0, material: 'cinder-ore', qty: n, label: 'Cinder Ore', color: '#c8c0b0', age: 1 });
        return { id, ...this.onPage(x, y, 4) };
      },
      has: (id: string) => this.mobs.drops.some(g => g.id === id),
      walk: (dx: number, dy: number) => { this.walkTo(this.player.x + dx, this.player.y + dy); return true; },
    };
    // The status badges' e2e and shots (webdriver only): statuses laid on the Keeper and on the fx creatures beside him.
    if (typeof navigator !== 'undefined' && navigator.webdriver) (window as unknown as Record<string, unknown>)['__tdStatus'] = {
      lay: () => {
        const s = this.mobs, k = s.kst;
        k.burn.t = 6; k.chill = 4; k.weak = 5; s.curseT = 3; s.ward = 40; s.wardT = 9;
        for (const m of s.mobs) if (m.key.startsWith('fx-ash:')) { m.stun = 9; m.scorchT = 5; m.bleedT = 4; m.slowT = 4; m.taunt = 3; m.cursed = 1.2; m.cd = 9; }
        return this.canvas.getAttribute('data-status-badges') ?? '';
      },
    };
    if (typeof navigator !== 'undefined' && navigator.webdriver) (window as unknown as Record<string, unknown>)['__tdAsh'] = {
      foe: (type = 'ash-wolf', dx = 22) => { const def = MOBS[type]; if (!def) return null; const p = this.player; this.mobs.place(`fx-ash:${type}:${Math.round(this.time * 100)}`, def, p.x + dx, p.y); return this.mobs.mobs.length; },
      foes: () => this.mobs.mobs.filter(m => m.key.startsWith('fx-ash:')).length,
      swings: () => this.mobs.swings,
      state: () => ({ vocation: this.mobs.vocation, range: this.mobs.range, hp: this.hp, maxHp: this.maxHp, mana: Math.round(this.mobs.mana), maxMana: this.mobs.maxMana, defense: this.mobs.defense, brand: this.mobs.brandT > 0, block: this.mobs.blockT > 0, vow: this.mobs.vowT > 0, swing: this.mobs.weaponSwing }),
    };
    if (this.fxSexton) (window as unknown as Record<string, unknown>)['__tdSexton'] = {
      to: (where: string) => this.fxToSexton(where),
      smite: (what: 'walker' | 'uncounted') => this.fxSmite(what),
      // The Row-Walker as the Keeper's own target (the real attack path: his blows, its life, its fall), and how it stands.
      strike: () => { const m = this.mobs.mobs.find(x => x.key === WALKER_KEY); if (!m) return false; this.mobs.target = m; return true; },
      walker: () => { const m = this.mobs.mobs.find(x => x.key === WALKER_KEY); return m ? { hp: Math.round(m.hp), max: Math.round(m.def.hp), personal: !!m.personal, name: m.elite?.name ?? null } : null; },
      // What Lumvesh would point at for the chain now (the target, its words and Glim's reading), without casting it.
      seek: () => {
        const here = this.seekPlace(this.world.continent, this.level === this.world ? null : this.level.id, this.player.x, this.player.y);
        const t = this.seekTargets().find(x => x.kind === 'story');
        return t ? { id: t.id, name: t.name, ...seekReading(here, t.place) } : null;
      },
      state: () => ({ step: this.sexton.step, level: this.level.id, near: this.nearby?.station.id ?? null, mobs: this.mobs.mobs.map(m => m.key), phase: this.phaseNow }),
    };
    // The Lanternwright's e2e (webdriver only): a creature at the Keeper's side (at his level or its own, the lower: no
    // level gap in the way of the spells it tests), a wound to mend, the lantern's count.
    if (typeof navigator !== 'undefined' && navigator.webdriver) (window as unknown as Record<string, unknown>)['__tdLamp'] = {
      // At dx east of the Keeper — or, when a wall stands there or between (walls stop sight and flares since td-sight),
      // the first open spot the same distance off that he can see (as __tdThorn's): a creature he cannot see he cannot fell.
      foe: (type = 'bone-walker', dx = 40) => {
        const def = MOBS[type] && atZoneLevel(MOBS[type], Math.min(MOBS[type].level, this.mobs.keeperLevel)); if (!def) return null;
        const p = this.player, d = Math.abs(dx) || 1;
        const tries: [number, number][] = [[dx, 0], [-dx, 0], [0, d], [0, -d], [d * .7, d * .7], [-d * .7, d * .7], [d * .7, -d * .7], [-d * .7, -d * .7]];
        const at = tries.find(([x, y]) => footFree(this.level, p.x + x, p.y + y) && this.petSees(p.x, p.y, p.x + x, p.y + y) && this.mobs.sees({ x: p.x + x, y: p.y + y })) ?? [dx, 0];
        this.mobs.place(`fx-lamp:${type}:${Math.round(this.time * 100)}:${this.mobs.mobs.length}`, def, p.x + at[0], p.y + at[1]);
        return this.mobs.mobs.length;
      },
      foes: () => this.mobs.mobs.filter(m => m.key.startsWith('fx-lamp:')).length,
      calm: () => { for (const m of this.mobs.mobs) if (m.key.startsWith('fx-lamp:')) { m.def = { ...m.def, sight: 0, dmg: [0, 0] }; m.wait = 1e9; } },
      wound: (n: number) => { this.hp = Math.max(1, this.hp - n); return this.hp; },
      state: () => ({
        vocation: this.mobs.vocation, range: this.mobs.range, hp: this.hp, maxHp: this.maxHp, mana: Math.round(this.mobs.mana), maxMana: this.mobs.maxMana,
        light: this.mobs.lightBonus, shuttered: this.mobs.shuttered, flares: this.mobs.flares, wisps: this.mobs.wisps.length, beacons: this.mobs.beacons.length,
        ward: this.mobs.lampWard, dawns: this.mobs.dawns.length, hearth: this.mobs.zones.filter(z => z.kind === 'hearth').length, phase: this.mobs.phase,
      }),
    };
    // The Thornstrider's e2e (webdriver only): a creature to shoot, the bow's and the beasts' counts.
    if (typeof navigator !== 'undefined' && navigator.webdriver) (window as unknown as Record<string, unknown>)['__tdThorn'] = {
      // At (dx, dy) from the Keeper — or, if a wall or a fence stands there or between, the first open spot the same
      // distance off that he (and his beast) can see straight to.
      foe: (type = 'ash-wolf', dx = 70, dy = 0) => {
        const def = MOBS[type]; if (!def) return null;
        const p = this.player, d = Math.hypot(dx, dy) || 1;
        const tries: [number, number][] = [[dx, dy], [-dx, -dy], [-dy, dx], [dy, -dx], [d * .7, d * .7], [-d * .7, d * .7], [d * .7, -d * .7], [-d * .7, -d * .7]];
        const at = tries.find(([x, y]) => footFree(this.level, p.x + x, p.y + y) && this.petSees(p.x, p.y, p.x + x, p.y + y)) ?? [dx, dy];
        this.mobs.place(`fx-thorn:${type}:${Math.round(this.time * 100)}:${this.mobs.mobs.length}`, def, p.x + at[0], p.y + at[1]);
        return this.mobs.mobs.length;
      },
      foes: () => this.mobs.mobs.filter(m => m.key.startsWith('fx-thorn:')).length,
      calm: () => { for (const m of this.mobs.mobs) if (m.key.startsWith('fx-thorn:')) { m.def = { ...m.def, sight: 0, dmg: [0, 0] }; m.wait = 1e9; } },
      tough: (hp = 4000) => { for (const m of this.mobs.mobs) if (m.key.startsWith('fx-thorn:')) { m.def = { ...m.def, hp }; m.hp = hp; } },
      target: () => { const f = this.mobs.mobs.find(m => m.key.startsWith('fx-thorn:')); this.mobs.target = f ?? null; return !!f; },
      // The nearest open meadow (a 13 × 9 block of walkable grass): the Keeper and his beast stand in the middle of it.
      clearing: () => {
        if (this.level !== this.world) return false;
        const pc = Math.floor(this.player.x / TILE), pr = Math.floor(this.player.y / TILE);
        const open = (c: number, r: number) => { for (let y = -4; y <= 4; y++) for (let x = -6; x <= 6; x++) { if (!this.level.walkable(c + x, r + y) || this.level.ground(c + x, r + y) !== 'grass') return false; } return true; };
        for (let d = 0; d <= 48; d++) for (let y = -d; y <= d; y++) for (let x = -d; x <= d; x++) {
          if (Math.max(Math.abs(x), Math.abs(y)) !== d || !open(pc + x, pr + y)) continue;
          this.player.x = (pc + x) * TILE + TILE / 2; this.player.y = (pr + y) * TILE + TILE - 2; this.player.dir = 'down'; this.path = [];
          this.placeCompanions();
          return true;
        }
        return false;
      },
      state: () => {
        const pb = this.pet;
        return {
          vocation: this.mobs.vocation, range: this.mobs.range, hp: this.hp, maxHp: this.maxHp, mana: Math.round(this.mobs.mana), maxMana: this.mobs.maxMana,
          speed: Math.round(this.walkSpeed * 10) / 10, loosed: this.mobs.loosed, arrows: this.mobs.arrows.length, phase: this.mobs.phase,
          pet: pb ? { id: pb.id, spirit: !!pb.spirit, doing: pb.doing, hits: pb.hits, x: Math.round(pb.x), y: Math.round(pb.y) } : null,
          commanded: !!this.mobs.commanded, commands: this.mobs.commands, bonded: this.mobs.bonded,
          called: this.mobs.beasts.filter(b => b.kind === 'called').length, stampede: this.mobs.beasts.filter(b => b.kind === 'stampede').length,
          snares: this.mobs.zones.filter(z => z.kind === 'snare').length, traps: this.mobs.zones.filter(z => z.kind === 'trap').length,
          rooted: this.mobs.mobs.filter(m => (m.rootT ?? 0) > 0).length, bleeding: this.mobs.mobs.filter(m => (m.bleedT ?? 0) > 0).length,
          rootwalk: this.mobs.rootwalkT > 0, foeHp: this.mobs.mobs.filter(m => m.key.startsWith('fx-thorn:')).map(m => m.hp),
        };
      },
    };
    // The Waygate specs (td-waygate.ts; only under an automated browser): cast it through the real spell, step off and
    // onto its ends, read where the Keeper stands.
    if (typeof navigator !== 'undefined' && navigator.webdriver) (window as unknown as Record<string, unknown>)['__tdWaygate'] = {
      cast: () => this.useAbility('waygate'),
      /** The scroll's way in (no mana, no cooldown): the same portal and the same refusals. */
      read: () => this.openWaygate(),
      where: () => ({ ...this.whereabouts, inTown: this.level === this.world && this.world.inSettlement(Math.floor(this.player.x / TILE), Math.floor(this.player.y / TILE)) }),
      gate: () => (this.gates.own ? { from: { ...this.gates.own.from }, town: { ...this.gates.own.town }, left: Math.ceil(waygateLeft(this.gates.own, this.time)) } : null),
      trips: () => this.gates.trips,
      /** Walk the Keeper `px` south (and `dx` east) of where he stands (on open ground), as a step off the portal would. */
      stepOff: (px = 24, dx = 0) => { const at = standNear(this.level, this.player.x + dx, this.player.y + px); this.player.x = at.x; this.player.y = at.y; this.path = []; this.player.dir = 'down'; return { x: at.x, y: at.y }; },
      /** Stand on an end of the Keeper's own portal (the next frame takes him through when it is armed). */
      stepOn: (side: 'from' | 'town') => { const g = this.gates.own; if (!g) return false; const e = g[side], here = this.whereabouts; if (e.continent !== here.continent || e.level !== here.level) return false; this.player.x = e.x; this.player.y = e.y; this.path = []; return true; },
      /** Go out of town: the nearest open ground at least `tiles` from every settlement (a field to open a portal in). */
      field: (tiles = 6) => this.fxField(tiles),
      /** Age the portal by `secs` (its lifetime, without waiting five minutes). */
      age: (secs: number) => { if (this.gates.own) this.gates.own.opened -= Math.max(0, secs); },
    };
    if (this.fxFall) (window as unknown as Record<string, unknown>)['__tdHearth'] = {
      fall: () => this.hurt(this.hp + 1e6),
      at: (what: 'hearth' | 'shrine' = 'hearth') => this.fxStandAt(what),
      hearths: () => this.hearths.map(h => h.id),
    };
    // `?fxworn=1` (automated browsers only): `window.__wornLineup` paints a sheet of Keepers wearing given items (the
    // worn-look screenshots, e2e/td-worn-shots.spec.ts). Loaded on demand, never in a player's bundle path.
    if (typeof navigator !== 'undefined' && navigator.webdriver && /[?&]fxworn=1\b/.test(location.search)) {
      void import('../../shared/keeper-look/worn-lineup').then(m => { (window as unknown as Record<string, unknown>)['__wornLineup'] = m.wornLineup; });
    }
    if (this.fxPeer) (window as unknown as Record<string, unknown>)['__tdPeer'] = {
      // The Keeper walks up to the first task giver here, and a Keeper named `name` stands `dx` px to the giver's right.
      lay: (name = 'Wick', dx = 14, worn = '') => {
        const g = this.level.stalls.find(s => s.keeper && s.station.id.startsWith('giver-'));
        if (!g?.keeper) return null;
        this.player.x = g.keeper.x - 70; this.player.y = g.keeper.y + 8; this.path = [];
        this.peers.pinned.length = 0;
        this.peers.pinnedWorn.set(`fx-${name}`, worn);
        this.peers.pinned.push({ id: `fx-${name}`, name, x: g.keeper.x + dx, y: g.keeper.y + 8, face: -1, dir: 'down', moving: false, vocation: 'warlock', level: 7, look: '', area: this.peerArea() });
        return { giver: g.keeper.name, gx: g.keeper.x, gy: g.keeper.y };
      },
      shown: () => this.peersOnScreen(),
      /** Where on the page a point `dx` px right of the Keeper's middle (world px) is. */
      page: (name: string, dx: number) => {
        const p = this.peers.drawn.find(q => q.name === name); if (!p) return null;
        return this.clientOf(p.x, p.y, 16, dx);
      },
    };
    if (this.fxParty) (window as unknown as Record<string, unknown>)['__tdParty'] = {
      // A Rivet Maw laid beside the Keeper and felled at once, through the real kill (onKill: XP, the party's share).
      smite: (type = 'rivet-maw', dx = 24) => {
        const def = MOBS[type]; if (!def) return null;
        const p = this.player, m = this.mobs.place(`fx-party:${type}:${Math.round(this.time * 100)}:${this.mobs.mobs.length}`, def, p.x + dx, p.y);
        this.mobs.smite(m);
        return m.def.id;
      },
      hurt: (n: number) => { this.hp = Math.max(1, this.hp - n); this.lastHurt = this.time; },
      // The corpses lying here (stage, loot in them), and a jump forward in their clock (the decay timeline in a second).
      corpses: () => {
        const r = this.canvas.getBoundingClientRect(), k = Math.max(1, this.canvas.width) / Math.max(1, r.width);
        return this.mobs.remains.map(c => ({
          id: c.id, kind: c.kind.id, stage: corpseStage(this.mobs.age - c.born, c.boss), loot: this.mobs.corpseLoot(c.id).length, x: Math.round(c.x), y: Math.round(c.y),
          px: this.clientOf(c.x, c.y, 6).x, py: this.clientOf(c.x, c.y, 6).y, scale: this.scale / k,
        }));
      },
      // Goes to a floor ('surface' or a level id) at a point, as a Keeper going down a stair and up again does (the corpse run-round spec).
      warp: (level: string, x: number, y: number) => { const lv = level === 'surface' ? this.world : LEVELS[level] ? this.handLevel(level) : null; if (!lv) return false; this.enter(lv, ''); const at = standNear(lv, x, y); this.player.x = at.x; this.player.y = at.y; this.placeCompanions(); this.report(); return true; },
      // Clears whatever the kill dropped beside the newest corpse (its roll is random, and a piece lying under the finger takes the tap before the corpse does): a spec that taps the corpse itself starts from a bare one.
      bare: () => { const c = this.mobs.remains[this.mobs.remains.length - 1]; if (!c) return 0; const ds = this.mobs.drops; let n = 0; for (let i = ds.length - 1; i >= 0; i--) if (ds[i].corpse === c.id) { ds.splice(i, 1); n++; } return n; },
      // A heap of ember residue laid in the nearest corpse (the loot a walk-over would not reach).
      stock: () => { const c = this.mobs.remains[this.mobs.remains.length - 1]; if (!c) return false; this.mobs.drops.push({ id: `fx-stock:${this.mobs.drops.length}`, x: c.x + 8, y: c.y + 2, coins: 0, material: 'ember-residue', qty: 2, label: 'ember residue', color: '#c8c0b0', age: 1, corpse: c.id }); return true; },
      age: (secs: number) => { for (const c of this.mobs.remains) c.born -= secs; return this.mobs.remains.length; },
      // The loot lying here, where it is on the page (click-to-loot's target) and how far from the Keeper.
      loot: () => this.mobs.drops.map(d => ({ id: d.id, label: d.label, coins: d.coins, corpse: d.corpse ?? '', far: Math.round(Math.hypot(d.x - this.player.x, d.y - this.player.y)), ...this.onPage(d.x, d.y, 4) })),
      openNearest: () => { const c = this.mobs.corpseNear(this.player.x, this.player.y, 400); return c ? this.openCorpse(c.id) : false; },
    };
    if (this.fxCoop) (window as unknown as Record<string, unknown>)['__tdCoop'] = {
      view: () => this.coop.view(),
      stats: () => ({ ...this.coop.stats }),
      // No wild spawns from now on, and none standing: only what the spec lays (a calm stage for comparing screens).
      quiet: () => { this.fxCoopQuiet = true; if (this.coop.role !== 'member') { this.mobs.mobs.length = 0; this.mobs.target = null; } return true; },
      // A calm creature `dx, dy` from the Keeper (the host's), given its wire id at once.
      lay: (type = 'ash-wolf', dx = 40, dy = 0, calm = true) => {
        const def = MOBS[type]; if (!def || this.coop.role === 'member') return null;
        const p = this.player, m = this.mobs.place(`fx-coop:${type}:${Math.round(this.time * 100)}:${this.mobs.mobs.length}`, calm ? { ...def, sight: 0 } : def, p.x + dx, p.y + dy);
        if (calm) m.wait = 1e9;
        return this.coop.name(m);
      },
      // A blow of `n` on the creature with this wire id, through the real path (a member's becomes a claim).
      hit: (id: string, n: number) => { const m = this.mobs.mobs.find(x => x.nid === id); if (!m) return false; this.mobs.wound(m, n); return true; },
      // Point the Keeper's own attack at it (its staff, its blade): the real auto-attack path.
      target: (id: string) => { const m = this.mobs.mobs.find(x => x.nid === id); this.mobs.target = m ?? null; return !!m; },
      hp: () => Math.round(this.hp),
      // S5: the allies this screen sees (and their life as the room keeps it), what it healed and was healed; a tap.
      allies: () => this.allyView(),
      pick: (id: string) => { this.mobs.pickAlly(id); return true; },
      // Companions: the other Keepers' drawn here, this Keeper's own as sent, and `n` raised skeletons at his side.
      pals: () => this.palsShown(),
      mine: () => this.myPals(),
      raise: (n = 2) => { for (let i = 0; i < n; i++) this.mobs.minions.push({ id: 9000 + i, x: this.player.x + (i ? -16 : 16), y: this.player.y + 6, hp: 40, maxHp: 40, dmg: [3, 5], cd: .6, t: 1, face: 1, life: Infinity, hit: 0, target: null }); return this.mobs.minions.length; },
      // Protocol 7: the room's ground as this screen holds it, and a walk onto one piece of it (the real pick path).
      // `px, py`: where it lies on the page (a click there walks to it and takes it, the real pick path).
      ground: () => this.mobs.drops.filter(d => d.room).map(d => ({ id: d.id, x: Math.round(d.x), y: Math.round(d.y), coins: d.coins, label: d.label, hold: Math.round((d.room?.hold ?? 0) * 10) / 10, corpse: d.corpse ?? '', ...this.onPage(d.x, d.y, 4) })),
      // Protocol 10: cast a skill through the real path (a status it lays on a room creature is claimed), the life the
      // room keeps as this screen mirrors it, and harm the room did not deal (claimed as such).
      cast: (id: string) => this.mobs.useAbility(id as SkillId),
      life: () => this.lifeView(),
      harm: (n: number) => { this.hurt(n); return Math.round(this.hp); },
    };
  }

  // ── Lifecycle (the component's contract) ───────────────────────────────────

  start(): void {
    if (this.raf) return;
    this.last = performance.now();
    const loop = (now: number) => {
      // rAF stamps the frame's start, which can precede the performance.now() taken in start(): never step backwards.
      const dt = Math.max(0, Math.min(.05, (now - this.last) / 1000));
      this.watchFrames(now - this.last);
      this.last = now; this.frameAt = performance.now(); this.frameDt = this.paused ? 0 : dt;
      // Schedule first: one bad frame (a host callback throwing) must never stop the world.
      this.raf = requestAnimationFrame(loop);
      try {
        const t0 = this.perf ? performance.now() : 0;
        if (!this.paused && !this.fxFrozen) this.update(dt);
        // A host in a menu still keeps the party's creatures alive for the others (they are not paused); it is no prey meanwhile.
        else if (this.paused && !this.fxFrozen && this.coop.role === 'host') this.updateShared(dt);
        const t1 = this.perf ? performance.now() : 0;
        this.bakeMs = 0;
        this.draw();
        const gv = this.groundView;
        if (gv) this.prefetchGround(gv[0], gv[1], gv[2], gv[3]);
        if (this.perf) { const t2 = performance.now(); this.perf.push([t1 - t0, t2 - t1, this.bakeMs]); if (this.perf.length > 4000) this.perf.splice(0, 2000); }
      } catch (err) {
        if (!this.frameError) { this.frameError = true; console.error('[top-down] frame error', err); }
      }
    };
    this.raf = requestAnimationFrame(loop);
    // Never pause (owner 2026-10-26): a hidden or switched-away tab gets no animation frames at all, so the world keeps
    // running on a timer instead — creatures, regen, the companions, the room's presence. Browsers fire it about once a
    // second in a hidden tab (once a minute after five minutes); each tick steps the time missed, in frame-sized steps,
    // without drawing. A tab in view never takes this path (its frames are recent).
    this.frameAt = performance.now();
    this.bgTimer = setInterval(() => this.stepHidden(), BG_TICK_MS);
  }
  /** Environment detail changed (Menu → Settings, or measured slow frames): the ground is baked again in the new look. */
  private readonly offDetail = onEnvDetail(() => { this.chunks.clear(); this.isoGen++; });
  /** Graphics changed (Menu → Settings, Classic / Isometric): the ground is baked again for the new projection. */
  private readonly offGraphics = onGraphics(() => { this.chunks.clear(); this.isoGen++; });
  /**
   * Measured slow frames (td-detail autoLowerDetail): with no choice made, a device whose frames average over 22 ms
   * (under 45 a second) across four seconds, after the first eight while the world settles, drops to Low for the
   * session. Never in an automated browser (a loaded test machine is not a weak phone) unless `__tdAutoDetail` is set.
   */
  private slowWatch = { t: 0, n: 0, sum: 0, done: false };
  private watchFrames(dtMs: number): void {
    const w = this.slowWatch;
    if (w.done || document.hidden) return;
    if (underTest()) { w.done = true; return; }
    w.t += dtMs;
    if (w.t < 8000) return;
    w.n++; w.sum += dtMs;
    if (w.t < 12000) return;
    // Slow here: Low detail if nobody chose; in Isometric, the HUD offers Classic too (one tap, the player decides).
    if (w.sum / w.n > 22) { autoLowerDetail(); if (this.iso) offerClassic(); }
    w.done = true;
  }
  /** Frame work (webdriver only, e2e/td-perf-phone.spec.ts): [update ms, draw ms, of which ground baking ms] per frame. */
  private readonly perf: [number, number, number][] | null = typeof navigator !== 'undefined' && navigator.webdriver ? [] : null;
  private bakeMs = 0;
  /** When the last animation frame ran (performance.now ms), and the hidden-tab timer (start()). */
  private frameAt = 0;
  private bgTimer: ReturnType<typeof setInterval> | null = null;
  /** True while stepHidden catches the world up (one HUD report at the end, not one per tenth of a second). */
  private catchingUp = false;
  private stepHidden(): void {
    if (!this.raf) return;
    const now = performance.now();
    if (now - this.frameAt < BG_TICK_MS) return;
    let left = Math.max(0, Math.min(BG_CATCHUP_SECS, (now - this.last) / 1000));
    this.last = now;
    this.catchingUp = true;
    try {
      while (left > 1e-4) {
        const dt = Math.min(.05, left); left -= dt;
        if (!this.paused && !this.fxFrozen) this.update(dt);
        else if (this.paused && !this.fxFrozen && this.coop.role === 'host') this.updateShared(dt);
      }
    } catch (err) {
      if (!this.frameError) { this.frameError = true; console.error('[top-down] hidden step error', err); }
    } finally { this.catchingUp = false; }
    this.report();
  }
  destroy(): void {
    cancelAnimationFrame(this.raf); this.raf = 0;
    this.isoLayers?.light.remove(); this.isoLayers?.ui.remove(); this.isoLayers = null;
    this.real?.dispose(); this.real = null;
    this.offDetail(); this.offGraphics();
    if (this.bgTimer) { clearInterval(this.bgTimer); this.bgTimer = null; }
    if (this.fxFall) delete (window as unknown as Record<string, unknown>)['__tdHearth'];
    delete (window as unknown as Record<string, unknown>)['__tdWaygate'];
    delete (window as unknown as Record<string, unknown>)['__tdGather'];
    delete (window as unknown as Record<string, unknown>)['__tdGround'];
    if (this.fxParty) delete (window as unknown as Record<string, unknown>)['__tdParty'];
    if (this.fxPeer) delete (window as unknown as Record<string, unknown>)['__tdPeer'];
    if (this.fxCoop) delete (window as unknown as Record<string, unknown>)['__tdCoop'];
    delete (window as unknown as Record<string, unknown>)['__tdDark'];
    delete (window as unknown as Record<string, unknown>)['__tdAsh'];
    delete (window as unknown as Record<string, unknown>)['__tdStatus'];
    delete (window as unknown as Record<string, unknown>)['__tdSexton'];
    delete (window as unknown as Record<string, unknown>)['__tdLamp'];
    delete (window as unknown as Record<string, unknown>)['__tdThorn'];
    for (const off of this.unbind) off();
  }
  setPaused(paused: boolean): void { this.paused = paused; if (paused) { this.keys.clear(); this.joy = null; } }
  setPhone(on: boolean): void {
    // Called on every HUD tick: turn to the camera only as the Slate comes out, never mid-walk afterwards.
    if (on && !this.phone && !this.player.moving) this.player.dir = 'down';
    this.phone = on;
  }
  setWorldHour(hour: number): void { this.hour = ((hour % 24) + 24) % 24; }
  /** The world clock's sky (world-clock.model.ts Sky): light 1 = day, 0 = dark; glow = dawn/dusk gold. */
  setSky(sky: { light: number; glow: number; eclipse: number; phase?: SkyPhase }): void {
    if (this.pinned !== null) return;
    this.skyPhase = sky.phase ?? 'day';
    this.eclipseDepth = sky.eclipse;
    this.skyDark = Math.max(0, Math.min(1, 1 - sky.light));
    this.skyDusk = sky.glow;
  }
  /**
   * The weather's clock (shared/weather): the host's world-clock ms, and the room's rolls while a Keeper is in its world
   * (the room owns the roll; alone, the rolls come from this clock). Called once a second.
   */
  setWeatherClock(input: { ms: number; rolls?: { window: number; lands: Readonly<Record<string, number>> } | null }): void {
    this.weatherIn = { ms: input.ms, at: this.time, rolls: input.rolls ?? null };
    if (!this.weatherT) this.stepWeather();
  }
  /** Menu → Settings → Weather: full, soft (no streaks, no flashes) or off (the pip only; the rules stay). */
  setWeatherShow(show: WeatherShow): void { this.weatherFx.show = show; }
  /** What the HUD's pip shows. */
  weatherView(): WeatherNow { return this.weatherFx.now; }
  private stepWeather(): void {
    const k = this.player, outdoors = this.level === this.world;
    let now: WeatherNow;
    if (this.weatherPin) now = { state: outdoors ? this.weatherPin : 'clear', level: outdoors ? 1 : 0, window: 0, next: this.weatherPin, leftMs: 360_000 };
    else if (!this.weatherIn) now = { state: 'clear', level: 0, window: 0, next: 'clear', leftMs: 0 };
    else {
      const ms = this.weatherIn.ms + (this.time - this.weatherIn.at) * 1000;
      const region = outdoors ? this.world.regionAt(Math.floor(k.x / TILE), Math.floor(k.y / TILE)) : '*';
      now = weatherAt({ land: this.land, region, ms, rolls: this.weatherIn.rolls, indoors: !outdoors });
    }
    this.weatherFx.now = now;
    const tag = `${now.state}:${now.level.toFixed(1)}`;
    if (tag !== this.weatherSeen) { this.weatherSeen = tag; this.canvas.setAttribute('data-weather', tag); }
  }
  // ── S8: the storm's strikes, the land specials' rules, the weather's lines, the night events ─────────────────

  /** The world clock now (the room's while it speaks), or null before the host has said. */
  private get skyMs(): number | null { return this.weatherIn ? this.weatherIn.ms + (this.time - this.weatherIn.at) * 1000 : null; }
  /** An open tile for a strike: within STRIKE.reach tiles of the Keeper, on ground he could stand on (a few tries). */
  private strikeTile(rnd: () => number): { x: number; y: number } | null {
    if (this.level !== this.world) return null;
    const k = this.player;
    for (let i = 0; i < 8; i++) {
      const a = rnd() * Math.PI * 2, d = Math.sqrt(rnd()) * STRIKE.reach * TILE;
      const x = k.x + Math.cos(a) * d, y = k.y + Math.sin(a) * d;
      const c = Math.floor(x / TILE), r = Math.floor((y - 1) / TILE);
      if (this.world.walkable(c, r) && !this.world.safeAt(c, r)) return { x: c * TILE + TILE / 2, y: r * TILE + TILE / 2 };
    }
    return null;
  }
  private updateSky(dt: number): void {
    if (this.fxS8Calm) { for (const m of this.mobs.mobs) if (m.def.sight > 0) { m.def = { ...m.def, sight: 0, dmg: [0, 0] }; m.wait = 1e9; m.wander = null; } this.hp = this.maxHp; }
    const now = this.weatherFx.now, outdoors = this.level === this.world && now.level > .3, st = outdoors ? now.state : 'clear';
    // The land specials' rules (world-acts §3.2): Mist-rain wets at half; Ashfall lifts fire; Spore drift bursts it.
    this.mobs.wetHalf = st === 'mistrain';
    this.mobs.skyFire = st === 'ashfall' ? ASHFALL.fire : 1;
    this.mobs.sporeSky = st === 'spores';
    // A Thundercake's lightning resist runs out.
    if (this.mealResistT > 0) { this.mealResistT = Math.max(0, this.mealResistT - dt); if (this.mealResistT <= 0) this.mobs.mealLightning = 0; }
    if (this.strikeLight) { this.strikeLight.t -= dt; if (this.strikeLight.t <= 0) this.strikeLight = null; }
    // The storm: a tell's hum (and Glim's warning the first time), then the strike: what stands there takes it.
    for (const n of this.weatherFx.news()) {
      if (n.kind === 'tell') {
        if (Math.hypot(n.x - this.player.x, n.y - this.player.y) < 8 * TILE) this.options.onSfx?.({ kind: 'strike-hum' });
        this.options.onSky?.({ kind: 'tell' });
      } else if (n.kind === 'strike') {
        const hit = this.mobs.stormStrike(n.x, n.y);
        if (hit.keeper > 0) { this.shake = Math.max(this.shake, .18); this.options.onSky?.({ kind: 'struck', n: hit.keeper }); }
        this.strikeLight = { x: n.x, y: n.y, t: 1 };
        // The thunder: a crack a breath after a near flash, then the roll; a far one only rolls, late.
        const cue = n.near ? 'thunder-near' : 'thunder-far';
        setTimeout(() => this.options.onSfx?.({ kind: cue }), n.near ? 100 : 1500 + Math.random() * 2500);
      } else setTimeout(() => this.options.onSfx?.({ kind: 'thunder-far' }), 1500 + Math.random() * 2500);
    }
    // What people say about it (world-acts §3.6): once a window, when the Keeper walks near one who says it.
    this.barkT -= dt;
    if (this.barkT <= 0 && outdoors) {
      this.barkT = .5;
      const k = this.player;
      for (const p of this.keepers) {
        const key = barkFor(p.kid, st, this.phaseNow === 'night');
        if (!key || Math.hypot(p.x - k.x, p.y - k.y) > 5 * TILE) continue;
        const tag = `${p.kid}|${now.window}`;
        if (this.barked.has(tag)) continue;
        this.barked.add(tag);
        this.say(key); this.messageAge = -3;
        break;
      }
    }
    // The night events (shared/night-events): seeded per land and night, walked and drawn here; the rewards laid down.
    const news = this.nightEvents.update({ ms: this.skyMs, rolls: this.weatherIn?.rolls ?? null, area: this.world.continent, surface: this.level === this.world, keeper: this.player, dt, seen: this.onScreen });
    for (const n of news) this.nightNews(n);
    this.placeWalker();
    // S11 part 2: the fifth bell's note puts every Lampfish in the Meres out.
    this.gather.lampsOut = this.nightEvents.lampsOut();
    const short = this.nightEvents.now.map(e => e.id).join(',');
    if (short !== this.nightEventsSeen) { this.nightEventsSeen = short; this.canvas.setAttribute('data-night-events', short); }
  }
  /** Is a world point on screen now (a tree's crown counted: it reaches up)? The Walking Tree only moves while unseen. */
  private readonly onScreen = (x: number, y: number): boolean => {
    if (this.iso) return this.isoIn(x, y, 24) || this.isoIn(x, y - 48, 24);
    const cam = this.cam;
    return x > cam.x - 24 && x < cam.x + cam.w + 24 && y > cam.y - 24 && y < cam.y + cam.h + 64;
  };
  /** The Greenwood's copied tree (S11, the Walking Tree): one of the wilds' own trees, wherever the night event has it. */
  private walkerObj: TdObject | null = null;
  private placeWalker(): void {
    if (this.world.continent !== WALKER_AREA) return;
    const at = this.nightEvents.walker();
    if (!this.walkerObj) { this.walkerObj = { sprite: () => jungleTree(WALKER_SEED), x: at.x, y: at.y, kind: 'prop' }; }
    if (!this.world.extra.includes(this.walkerObj)) this.world.extra.push(this.walkerObj);
    this.walkerObj.x = at.x; this.walkerObj.y = at.y;
  }
  /** The copy waits for its blow, and the Keeper stands within reach of it. */
  private walkerNear(): boolean {
    if (this.level !== this.world || this.world.continent !== WALKER_AREA) return false;
    const w = this.nightEvents.walker();
    return w.ready && Math.hypot(w.x - this.player.x, w.y - this.player.y) <= 3 * TILE;
  }
  /** The Bell Under the Water waits for its note, or rings now, and the Keeper stands on the Belfry's roof boards. */
  private underbellNear(): boolean {
    if (this.level !== this.world || this.world.continent !== UNDERBELL_AREA) return false;
    const u = this.nightEvents.underbell();
    if (!u || u.keyhole || u.age > UNDERBELL.still) return false;
    const [c, r] = NIGHT_PLACES.roof;
    return Math.hypot(c * TILE + TILE / 2 - this.player.x, r * TILE + TILE - this.player.y) < UNDERBELL.near * TILE;
  }
  private nightNews(n: NightNews): void {
    if (n.kind === 'sfx') { this.options.onSfx?.({ kind: n.cue }); return; }
    // Glim drifts to the copied tree and dims beside it (the Walking Tree, after its third move).
    if (n.kind === 'line' && n.key === 'nightev.walker.dim') { const w = this.nightEvents.walker(); this.glimPoint(w.x + 14, w.y - 22, 3, false); }
    if (n.kind === 'line') { this.say(n.key); this.messageAge = -5; return; }
    // A reward: laid on the ground where the event ends, once a night (the host says if it is already booked).
    const r = NIGHT_REWARDS[n.id];
    r.stacks.forEach((row, i) => {
      const id = nightRewardKey(n.id, n.night, row.id);
      if (this.options.onSky?.({ kind: 'claimed', id }) === true || this.mobs.drops.some(d => d.id === id)) return;
      this.mobs.drops.push({ id, x: n.x + i * 9, y: n.y + (i % 2) * 4, coins: 0, material: row.id, qty: row.qty, label: row.qty > 1 ? `${row.qty} ${nightLabel(row.id)}` : nightLabel(row.id), color: '#e8dcc0', age: 0 });
    });
    if (r.gold > 0) {
      const id = nightRewardKey(n.id, n.night, 'gold');
      if (!this.mobs.drops.some(d => d.id === id)) this.mobs.drops.push({ id, x: n.x, y: n.y, coins: r.gold, qty: 0, label: `${r.gold} Gold`, color: GOLD_RAMP[0], age: 0 });
    }
    this.glimBurst(n.x, n.y - 8, 6);
  }
  /**
   * Over the night pass (so a tell is never lost in the dark): the storm's rings and scorches on the ground, a strike's
   * bolt, and the night events' figures. `proj`: iso's flat / upright anchors (top-down: the world transform as it is).
   */
  private drawSkyOver(inView: (x: number, y: number, pad?: number) => boolean, proj?: { flat(): void; at(x: number, y: number): void }): void {
    const c = this.ctx, near = (x: number, y: number) => inView(x, y, 40);
    // Top-down: the night pass may leave the screen transform up; the figures are drawn in the world's.
    if (!proj) { const s = this.scale; c.setTransform(s, 0, 0, s, -this.cam.x * s, -this.cam.y * s); }
    c.globalCompositeOperation = 'source-over';
    if (this.weatherFx.rings.length || this.weatherFx.scorches.length) {
      proj?.flat();
      this.weatherFx.drawGround(c, near, this.still);
      this.weatherFx.drawBolts(c, near, this.still, proj?.at);
    }
    if (this.nightEvents.now.length) { proj?.flat(); this.nightEvents.draw(c, near, this.time, this.still, proj?.at, proj?.flat, envDetail() === 'low'); }
  }
  /**
   * S10: a party boss's rings and marks (td-party-fx), over the rain and the plates (the Director: the fatal ring must
   * never read as decoration): the floor pass for rings, the Tether, Brands and the fixate ring; upright for the pips
   * over the heads of the fixated and the Branded.
   */
  private drawPartyOver(inView: (x: number, y: number, pad?: number) => boolean, proj?: { flat(): void; at(x: number, y: number): void }): void {
    const fx = this.mobs.partyFx, rings = this.mobs.bursts.filter(b => b.pb);
    if (!fx.length && !rings.length) return;
    const c = this.ctx, still = this.still || envDetail() === 'low', cam0 = { x: this.cam.x, y: this.cam.y };
    c.save();
    if (!proj) { const s = this.scale; c.setTransform(s, 0, 0, s, -this.cam.x * s, -this.cam.y * s); }
    proj?.flat();
    for (const b of rings) if (inView(b.x, b.y, 60)) drawPartyRing(c, b, this.time, still);
    const at = (id: string) => (id === '' ? this.player : this.peers.drawn.find(q => q.id === id) ?? null);
    if (fx.length) {
      drawPartyMarks(c, fx, at, this.time, still);
      for (const f of fx) {
        // S10b: a lit lantern post's flame, upright in its glass.
        if (f.m === 'post' && f.x !== undefined && f.y !== undefined) {
          if (!inView(f.x, f.y, 40)) continue;
          if (proj) proj.at(f.x, f.y); else { const s = this.scale; c.setTransform(s, 0, 0, s, -this.cam.x * s, -this.cam.y * s); }
          drawPostFlame(c, f.x, f.y, this.time, still);
          continue;
        }
        if ((f.m !== 'fix' && f.m !== 'brand') || f.a === undefined) continue;
        const p = at(f.a);
        if (!p || !inView(p.x, p.y, 40)) continue;
        if (proj) proj.at(p.x, p.y); else { const s = this.scale; c.setTransform(s, 0, 0, s, -this.cam.x * s, -this.cam.y * s); }
        drawHeadPip(c, p.x, p.y - PARTY_HEAD, f.m, this.time, still);
      }
    }
    c.restore();
    this.cam.x = cam0.x; this.cam.y = cam0.y;
  }
  /** The night events' own clock (seconds; a forced event counts from here). */
  private nightClock(): number { return this.nightEvents.clock; }
  /** The self-lit kiln: the host says whether this Keeper can light it (a tinderbox); lit, its cache is laid down. */
  private lightKiln(): void {
    const why = this.options.onSky?.({ kind: 'kiln' });
    if (typeof why === 'string' && why) { this.tell(why); return; }
    this.nightEvents.lightKiln();
    this.options.onSfx?.({ kind: 'crackle' });
  }
  /** Odette Pryor's board (world-acts §3.6): the next two windows over the Reach, one line from the same roll. */
  private readBoard(): void {
    const ms = this.skyMs;
    if (ms === null) { this.say('weather.board.none'); return; }
    const [a, b] = forecast(ODETTE_BOARD.land, ms, this.weatherIn?.rolls ?? null);
    // Its own card (the host's parchment), not the message line; the line stays as a fallback with no host.
    if (this.options.onSky) { this.options.onSky({ kind: 'board', a, b }); this.boardRead = `${a}|${b}`; return; }
    this.message = 'weather.board'; this.messageKey = 'weather.board'; this.messageVars = { a, b }; this.messageAge = -6;
  }

  /** Rain on the Keeper now (outdoors, the sky wet). */
  private get rainedOn(): boolean { return this.level === this.world && isWet(this.weatherFx.now.state) && this.weatherFx.now.level > .3; }

  // ── Gathering (td-gather.ts; the host answers through onGather) ──────────

  /** Something to gather in reach: a fire, a fishing spot, a tree (E works on it). */
  private gatherNear(): boolean { return !!(this.gather.fireNear(this.player.x, this.player.y, 34) || this.spotNear() || this.treeNear()); }

  private gatherId(kind: string): string { return `td-${kind}:${Date.now().toString(36)}:${(++this.gatherSeq).toString(36)}`; }
  private tell(text: string | undefined): void { if (text) { this.message = text; this.messageKey = ''; this.messageAge = 0; } }
  /** The spot whose float is under a point (art px), if any is in view. */
  private spotAt(wx: number, wy: number): FishSpot | null {
    if (this.level !== this.world) return null;
    let best: FishSpot | null = null, bd = 14;
    for (const sp of this.world.spotsIn(wx - 24, wy - 24, wx + 24, wy + 24)) { const d = Math.hypot(sp.x - wx, sp.y - wy); if (d < bd) { bd = d; best = sp; } }
    return best;
  }
  /** The spot within casting reach of the Keeper. */
  private spotNear(): FishSpot | null {
    if (this.level !== this.world) return null;
    const k = this.player;
    let best: FishSpot | null = null, bd = FISH_REACH;
    for (const sp of this.world.spotsIn(k.x - 40, k.y - 40, k.x + 40, k.y + 40)) { const d = Math.hypot(sp.x - k.x, sp.y - (k.y - 6)); if (d < bd) { bd = d; best = sp; } }
    return best;
  }
  /** Cast at a spot: the host says whether (Fishing level, a rod, the room in the satchel) and how fast they bite. */
  private beginFish(sp: FishSpot): void {
    const a = this.options.onGather?.({ kind: 'fish', phase: 'start', water: sp.water, spot: sp.id, mutationId: this.gatherId('fish'), weather: this.weatherFx.now.state });
    if (!a) return;
    if (!a.ok) { this.tell(a.text); return; }
    this.chop = null;
    // Face the water: south, north, or to the side.
    const dx = sp.x - this.player.x, dy = sp.y - (this.player.y - 6);
    this.player.face = dx < 0 ? -1 : 1;
    this.player.dir = Math.abs(dy) > Math.abs(dx) ? (dy > 0 ? 'down' : 'up') : 'side';
    this.gather.startFish(sp, a.speed ?? 1, this.player, Math.random);
    this.tell(a.text);
    this.options.onSfx?.({ kind: 'cast' });
  }
  /** A lit fire (or a lit hearth: a range) in reach of a point. */
  private cookSourceNear(x: number, y: number): { fire: Campfire | null; x: number; y: number; range: boolean } | null {
    const f = this.gather.fireNear(x, y, 34);
    if (f) return { fire: f, x: f.x, y: f.y, range: false };
    if (this.level === this.world) for (const h of this.hearths) if (this.hearthLit.has(h.id) && Math.hypot(h.x - x, h.y - y) < 48) return { fire: null, x: h.x, y: h.y, range: true };
    return null;
  }
  private beginCook(src: { fire: Campfire | null; x: number; y: number; range: boolean }): void {
    const a = this.options.onGather?.({ kind: 'cook', phase: 'start', range: src.range, mutationId: this.gatherId('cook') });
    if (!a) return;
    if (!a.ok) { this.tell(a.text); return; }
    this.chop = null;
    this.player.face = src.x < this.player.x ? -1 : 1;
    this.gather.startCook(src.fire, src.x, src.y, src.range, this.player);
    this.tell(a.text);
  }
  /** Cook at the fire (or the lit hearth) in reach: the satchel card's Cook. Why not, or null. */
  startCooking(): 'nofire' | null {
    const src = this.cookSourceNear(this.player.x, this.player.y);
    if (!src) return 'nofire';
    this.beginCook(src);
    return null;
  }
  /** Strike a light with this log at the Keeper's feet (the satchel card's Light). Why not, or null. */
  lightFire(log: string): 'water' | 'busy' | null {
    const k = this.player;
    if (this.gather.strike) return 'busy';
    const c = Math.floor(k.x / TILE), r = Math.floor((k.y - 1) / TILE), g = this.level.ground(c, r);
    if (g === 'water' || g === 'blackwater' || !this.level.walkable(c, r)) return 'water';
    this.chop = null;
    this.gather.startStrike(log, k.x, k.y);
    this.actT = .3;
    return null;
  }
  /** A meal eaten from the satchel: it mends `heal` life over twelve seconds (a new one replaces the old). */
  eat(heal: number, buff?: { kind: string; pct: number; secs: number }): void {
    this.gather.eat(heal);
    // A Thundercake (S8): lightning taken less for its ten minutes.
    if (buff?.kind === 'lightning-resist') { this.mobs.mealLightning = buff.pct; this.mealResistT = buff.secs; }
  }
  private updateGather(dt: number): void {
    this.gather.lv = this.level.id;
    const out = this.gather.update(dt, this.time, this.player, this.rainedOn);
    if (out.heal > 0) this.hp = Math.min(this.maxHp, this.hp + out.heal);
    const f = this.gather.fish;
    if (out.bite && f) {
      this.options.onSfx?.({ kind: 'bite' });
      const a = this.options.onGather?.({ kind: 'fish', phase: 'bite', water: f.spot.water, spot: f.spot.id, mutationId: this.gatherId('fish'), weather: this.weatherFx.now.state });
      if (!a?.ok) { this.gather.fish = null; this.tell(a?.text); }
      else {
        this.mobs.floaters.push({ x: this.player.x, y: this.player.y - 34, text: a.label ?? '', color: '#bfe6ff', age: 0 });
        this.options.onSfx?.({ kind: 'catch' });
        this.gather.rearm(a.speed ?? f.speed, Math.random);
      }
    }
    const ck = this.gather.cook;
    if (out.cooked && ck) {
      const a = this.options.onGather?.({ kind: 'cook', phase: 'one', range: ck.range, mutationId: this.gatherId('cook') });
      if (!a?.ok) { this.gather.cook = null; this.tell(a?.text); }
      else { this.mobs.floaters.push({ x: this.player.x, y: this.player.y - 34, text: a.label ?? '', color: a.burnt ? '#9a948a' : '#ffd08a', age: 0 }); ck.n++; }
    }
    if (out.lit) {
      const s = out.lit;
      const a = this.options.onGather?.({ kind: 'fire', phase: 'lit', log: s.log, mutationId: this.gatherId('fire') });
      if (a?.ok) {
        this.gather.lightFire(s.x, s.y - 2, s.log, fireSecs(this.level === this.world ? this.weatherFx.now.state : 'clear'), this.level.id);
        this.mobs.chips(s.x, s.y - 6);
        // Step aside of the fire, RuneScape's way (west if the ground lets him, else east).
        for (const dx of [-14, 14]) if (footFree(this.level, this.player.x + dx, this.player.y)) { this.walkTo(this.player.x + dx, this.player.y); break; }
      }
      this.tell(a?.text);
    }
    // The fish under the water: their jumps (a jump at the spot being fished brings its bite two seconds sooner).
    if (this.level === this.world && this.spotsInView.length) {
      const sky = { dark: this.skyPhase === 'night' || this.skyPhase === 'eclipse', eclipse: this.skyPhase === 'eclipse' };
      this.gather.stepJumps(this.spotsInView, this.time, sky, () => this.options.onSfx?.({ kind: 'splash' }));
    }
    const tag = `${f ? `fishing:${f.n}` : ck ? `cooking:${ck.n}` : this.gather.strike ? 'striking' : ''}|${this.gather.fires.length}|${this.gather.shadowsDrawn}`;
    if (tag !== this.gatherSeen) {
      this.gatherSeen = tag;
      const [act, fires, shadows] = tag.split('|');
      this.canvas.setAttribute('data-gather', act); this.canvas.setAttribute('data-fires', fires); this.canvas.setAttribute('data-fish-shadows', shadows);
    }
  }

  /** Night darkness (Menu → Sound): 'full' or 'softer' (td-night.ts). */
  setNight(n: string): void { if (n === 'full' || n === 'softer') this.nightSetting = n; }
  setKeeperLook(look: KeeperLook | null, gear: KeeperGear | null = null): void {
    const l = look ?? defaultLook();
    // The Warlock is undead (owner, 2026-10-20): grey-green skin, a dark violet robe with bone trim, a hood, eyes that
    // burn violet. Worn gear still shows over it; the hood stands in only when no head piece is worn.
    const v = vocationLook(l.vocation, gear);
    this.player.painter = new KeeperPainter(l, v.gear, v.garb);
    // The class decides the basic attack (the staff's bolt or the Ashguard's blade) and the body's share of life.
    if (l.vocation !== this.mobs.vocation) { this.mobs.vocation = l.vocation; this.buildKey = ''; this.bar = defaultBar(l.vocation); }
  }
  /** Ash Stride: the Keeper is carried along the line toward (x, y), stopping at the last open step. */
  private dashTo(x: number, y: number): void {
    const p = this.player, d = Math.hypot(x - p.x, y - p.y), n = Math.max(1, Math.ceil(d / 4));
    let ok = { x: p.x, y: p.y };
    for (let i = 1; i <= n; i++) {
      const qx = p.x + (x - p.x) * i / n, qy = p.y + (y - p.y) * i / n;
      if (!this.level.walkable(Math.floor(qx / TILE), Math.floor(qy / TILE))) break;
      ok = { x: qx, y: qy };
    }
    p.x = ok.x; p.y = ok.y; this.path = []; this.arrive = null;
  }
  /** The key bindings the world's keys follow (shared/keys/keymap.model; the HUD hands over the player's). */
  private binds: Bindings = defaultBindings();
  /** Name plates over Keepers and passers-by (the Plates key toggles them; the HUD keeps the choice). */
  private platesOn = true;
  setPlates(on: boolean): void { this.platesOn = on; }
  /**
   * The Target key: the next creature in reach after the one targeted, nearest first (wrapping round); none in reach
   * clears the target. True when something is targeted.
   */
  cycleTarget(): boolean {
    const near = this.mobs.mobs.filter(m => m.hp > 0 && Math.hypot(m.x - this.player.x, m.y - this.player.y) <= 240)
      .sort((a, b) => Math.hypot(a.x - this.player.x, a.y - this.player.y) - Math.hypot(b.x - this.player.x, b.y - this.player.y));
    if (!near.length) { this.mobs.target = null; return false; }
    const at = this.mobs.target ? near.indexOf(this.mobs.target) : -1;
    this.mobs.target = near[(at + 1) % near.length]; this.chaseTimer = 0;
    return true;
  }
  setBindings(b: Bindings): void { this.binds = b; }
  setInput(action: EngineInput, pressed: boolean): void {
    // The side view's on-screen buttons: left/right walk, down walks south, jump walks north.
    if (action === 'attack') { this.mobs.attacking = pressed; return; }
    const key = action === 'left' ? 'left' : action === 'right' ? 'right' : action === 'down' ? 'down' : action === 'jump' ? 'up' : '';
    if (!key) return;
    if (pressed) { this.keys.add(key); this.path = []; } else this.keys.delete(key);
  }
  interact(): void {
    // A corpse with loot in reach beats a stall that is farther than it (the nearest thing wins).
    const cp = this.mobs.corpseNear(this.player.x, this.player.y);
    if (cp && (!this.nearby || Math.hypot(cp.x - this.player.x, cp.y - this.player.y) < Math.hypot(this.nearby.x - this.player.x, this.nearby.y - this.player.y))) { this.openCorpse(cp.id); return; }
    // S11: the Walking Tree, Glim dimmed beside it: one blow and it is a plain tree again (it leaves a copy-seed).
    // The Bell Under the Water: E by the roof is no step down into the Belfry while the bell is listening (keep still).
    if (this.underbellNear()) return;
    if (this.walkerNear() && this.nightEvents.strikeWalker(this.player)) { this.options.onSfx?.({ kind: 'clang' }); this.shake = Math.max(this.shake, .12); return; }
    if (this.nearby) { this.use(this.nearby); return; }
    // The gathering skills: a fire in reach (cook), a fishing spot in reach (cast), then a tree (chop).
    const src = this.cookSourceNear(this.player.x, this.player.y);
    if (src?.fire) { this.beginCook(src); return; }
    const sp = this.spotNear();
    if (sp) { this.beginFish(sp); return; }
    const t = this.treeNear();
    if (t) { this.startChop(t.c, t.r, t.x, t.y); return; }
    // Nothing else in reach: E takes the nearest piece lying there, as the Pick-up key does.
    this.pickNearest();
  }
  /** The Pick-up key (and E with nothing else in reach): the nearest piece within reach goes into the satchel. */
  pickNearest(): boolean {
    if (this.paused) return false;
    const g = this.mobs.dropNear(this.player.x, this.player.y);
    if (g) { this.mobs.takeDrop(g.id); return true; }
    // A piece another Keeper laid down (protocol 6): the HUD reaches for it through the room.
    const lying = this.sharedNear();
    if (lying && this.options.onGroundTap) { this.options.onGroundTap(lying.id.slice('shared:'.length)); return true; }
    this.say('play.td.loot.noneNear');
    return false;
  }
  /** The nearest piece another Keeper laid down, within the Keeper's reach. */
  private sharedNear(): Drop | null {
    let best: Drop | null = null, bd = PICK_REACH;
    for (const g of this.shared) { const d = Math.hypot(g.x - this.player.x, g.y - this.player.y); if (d <= bd) { bd = d; best = g; } }
    return best;
  }
  /**
   * A click or tap on a piece (or its plate), Diablo II-style: walk to it and take it. Room pieces go through the
   * room (onRoomTake), a full satchel leaves it lying with the reason (the host says it), Gold is taken by the walk.
   */
  private reachFor(id: string, gold = false): void {
    const near = () => { const g = this.mobs.drops.find(d => d.id === id); return g && Math.hypot(g.x - this.player.x, g.y - this.player.y) <= PICK_REACH * 1.5 ? g : null; };
    const take = () => { const g = near(); if (g && (gold || g.coins <= 0)) this.mobs.takeDrop(g.id); };
    const g = this.mobs.drops.find(d => d.id === id);
    if (!g) return;
    if (Math.hypot(g.x - this.player.x, g.y - this.player.y) <= PICK_REACH) { this.path = []; take(); return; }
    // No way to its side (a wall, water): take it from here when close, as a corpse opens.
    if (!this.walkTo(g.x, g.y + 2, take) && Math.hypot(g.x - this.player.x, g.y - this.player.y) <= PICK_REACH * 2) this.mobs.takeDrop(g.id);
  }
  /** Where a piece's name plate sits (centre x, baseline y, width; world px), or null when no plate is drawn for it. */
  private plateOf(g: Drop): { x: number; y: number; w: number } | null {
    const r = rungOf(g), d = Math.hypot(g.x - this.player.x, g.y - this.player.y);
    const gold = g.coins > 0;
    const shown = this.showLabels || this.showcase.includes(g) || (gold ? d < 160 : !!r && d < 110);
    if (!shown) return null;
    this.ctx.font = '7px "Pixelify Sans", monospace';
    return { x: g.x, y: gold ? g.y - 12 : this.dropTop(g), w: Math.ceil(this.ctx.measureText(g.label).width) + 6 };
  }
  /** The piece under a point (its body, a thumb-wide box, or its plate), nearest first: the click-to-loot target. */
  private dropAtPoint(x: number, y: number): Drop | null {
    let best: Drop | null = null, bd = Infinity;
    // Iso: the point as seen against each piece's own foot (tapRel).
    const rel = this.rel();
    for (const g of this.mobs.drops) {
      if (!this.mobs.takeable(g) && !g.coins) continue;
      const q = rel ? rel(g.x, g.y) : null, wx = q ? q.x : x, wy = q ? q.y : y;
      const body = Math.abs(wx - g.x) <= 12 && wy >= g.y - 20 && wy <= g.y + 8;
      const pl = body ? null : this.plateOf(g);
      const onPlate = !!pl && Math.abs(wx - pl.x) <= pl.w / 2 + 2 && wy >= pl.y - 11 && wy <= pl.y + 2;
      if (!body && !onPlate) continue;
      const d = Math.hypot(wx - g.x, wy - (onPlate ? pl!.y : g.y - 6));
      if (d < bd) { bd = d; best = g; }
    }
    return best;
  }
  /** Alt held: every piece's name plate shows, Diablo II-style. */
  private lootLabels = false;
  /** The phone's label toggle (a HUD button does what Alt does on a keyboard). */
  private labelsPinned = false;
  private get showLabels(): boolean { return this.lootLabels || this.labelsPinned; }
  /** The HUD's label toggle (phones): every piece's plate shows while it is on. */
  setLootLabels(on: boolean): void { this.labelsPinned = on; this.canvas.setAttribute('data-labels-on', on ? '1' : '0'); }
  /** Everything on the ground that a hand can reach for (not the screenshot showcase). */
  private takeableGround(): Drop[] {
    return [...this.mobs.drops.filter(g => g.coins > 0 || this.mobs.takeable(g)), ...this.shared];
  }
  /** The pile under a point (td-ground-pile.ts): what lies on that tile. */
  private pileAtPoint(wx: number, wy: number): Drop[] { return pileAt(this.takeableGround(), wx, wy, 12, this.rel()); }
  private pileRows(pile: readonly Drop[]): PileRow[] {
    return pile.map(g => ({ id: g.id, label: g.label, color: g.color, coins: g.coins, qty: g.qty, rarity: g.rarity ?? null, shared: g.id.startsWith('shared:') }));
  }
  /** Open a pile's list for the HUD (RuneScape's right-click "Take ..." menu). */
  private openPile(pile: readonly Drop[], clientX: number, clientY: number): boolean {
    if (!pile.length || !this.options.onPileOpen) return false;
    this.pileOpen = tileKey(pile[0].x, pile[0].y);
    this.canvas.setAttribute('data-pile-open', String(pile.length));
    this.options.onPileOpen({ at: { x: clientX, y: clientY }, items: this.pileRows(pile) });
    return true;
  }
  /** Own drops left on other floors (memory only, like a D2 game's floor). */
  private readonly ownByLevel = new Map<string, Drop[]>();
  /** The corpses (and the loot lying in them) of a floor the Keeper has left: back there, they are still there, rotting on the one clock the whole time. */
  private readonly corpsesByLevel = new WeakMap<TdLevel, { remains: Corpse[]; drops: Drop[] }>();
  /** The tile whose list is open (a row taken from it refreshes the list). */
  private pileOpen: string | null = null;
  /** What still lies on the open pile's tile (the HUD's list after a take). */
  openPileRows(): PileRow[] {
    if (!this.pileOpen) return [];
    return this.pileRows(this.takeableGround().filter(g => tileKey(g.x, g.y) === this.pileOpen));
  }
  closePile(): void { this.pileOpen = null; this.canvas.setAttribute('data-pile-open', '0'); }
  /** A row of the pile's list: walk to it and take it (a room piece through the room, another Keeper's through the HUD). */
  takeFromPile(id: string): void {
    if (id.startsWith('shared:')) {
      const g = this.shared.find(x => x.id === id);
      if (!g || !this.options.onGroundTap) return;
      const reach = () => this.options.onGroundTap?.(id.slice('shared:'.length));
      if (Math.hypot(g.x - this.player.x, g.y - this.player.y) <= PICK_REACH) { reach(); return; }
      if (!this.walkTo(g.x, g.y + 2, reach) && Math.hypot(g.x - this.player.x, g.y - this.player.y) <= PICK_REACH * 2) reach();
      return;
    }
    this.reachFor(id, true);
  }
  /** "Take all": walk to the pile and take each thing, oldest first, until the satchel says no (the rest stays). */
  takePileAll(): void {
    const key = this.pileOpen;
    if (!key) return;
    const here = () => this.takeableGround().filter(g => tileKey(g.x, g.y) === key);
    const first = here()[0];
    if (!first) return;
    const all = () => {
      for (const g of here()) {
        if (g.id.startsWith('shared:')) { this.options.onGroundTap?.(g.id.slice('shared:'.length)); continue; }
        if (g.coins > 0 && !g.room) { this.mobs.takeDrop(g.id); continue; }
        // A refusal (a full satchel) stops the sweep: the host already said why, the rest stays on the ground.
        if (!this.mobs.takeDrop(g.id) && !g.room) break;
      }
    };
    if (Math.hypot(first.x - this.player.x, first.y - this.player.y) <= PICK_REACH) { this.path = []; all(); return; }
    if (!this.walkTo(first.x, first.y + 2, all) && Math.hypot(first.x - this.player.x, first.y - this.player.y) <= PICK_REACH * 2) all();
  }
  /**
   * Lay a thing the Keeper let go of at their feet, on the centre of the tile they stand on (a pile grows there). Only
   * this screen holds it; `own` is the host's token for taking it back. Returns the drop id.
   */
  layOwn(own: string, label: string, rarity: string | null, qty = 1, art = ''): string {
    const rung = rarity && rarity in LOOT ? rarity as LootRung : null;
    const color = rung ? LOOT[rung].body : '#d8cfb8';
    const at = tileCentre(this.player.x, this.player.y);
    const n = this.groundLoot().filter(g => tileKey(g.x, g.y) === tileKey(at.x, at.y)).length;
    const o = heapOffset(n);
    const id = `own:${own}`;
    this.mobs.drops.push({ id, x: at.x + o.dx, y: at.y + o.dy, coins: 0, qty, label, color, age: 1, own, ...(art ? { art } : {}), ...(rung ? { rarity: rung } : {}) });
    return id;
  }
  /** A partial take of an own stack pile: `left` still lies there (relabelled), or none (gone from the ground). */
  trimOwn(own: string, left: number, label: string): void {
    const i = this.mobs.drops.findIndex(d => d.own === own);
    if (i < 0) return;
    if (left <= 0) { this.mobs.drops.splice(i, 1); return; }
    this.mobs.drops[i].qty = left; this.mobs.drops[i].label = label;
  }
  /** Where the Keeper's next own drop lands (the tile centre at their feet): the room is told the same spot. */
  dropSpot(): { x: number; y: number } {
    const at = tileCentre(this.player.x, this.player.y);
    const n = this.groundLoot().filter(g => tileKey(g.x, g.y) === tileKey(at.x, at.y)).length;
    const o = heapOffset(n);
    return { x: at.x + o.dx, y: at.y + o.dy };
  }
  /** The skills on keys 1–4 (the Spellbook assigns them). */
  private bar: (SkillId | null)[] = defaultBar('warlock');
  /** Use a skill on the bar (by id, or by slot '1'–'4'). Returns why not, or null when it went off. */
  useAbility(idOrSlot: string): ReturnType<MobSystem['useAbility']> {
    const id = /^[1-8]$/.test(idOrSlot) ? this.bar[Number(idOrSlot) - 1] : idOrSlot as SkillId;
    if (!id) return null;
    if (this.paused) return 'cooldown';
    const why = this.mobs.useAbility(id);
    // It went off: the Keeper speaks its words, a pixel line over the head in the tree's tone (effects-spec palettes).
    const sk = SKILLS[id];
    if (!why && sk?.words) this.cant = { text: sk.words, color: CANT_TONE[sk.tree], age: 0 };
    return why;
  }
  /** A Spellstone (shared/spellstones; the host spends the charge): the spell at the stone's rank with ITS marks, no mana. */
  castStone(id: string, rank: number, marks = 0): ReturnType<MobSystem['useAbility']> {
    if (this.paused || !(id in SKILLS)) return 'cooldown';
    const why = this.mobs.useStone(id as SkillId, rank, marks);
    const sk = SKILLS[id as SkillId];
    if (!why && sk.words) this.cant = { text: sk.words, color: CANT_TONE[sk.tree], age: 0 };
    return why;
  }
  /** The bar for the HUD: each slot's skill, cooldown left (0–1), and whether there is mana for it. */
  get abilities(): readonly { id: string; key: string; left: number; mana: number; ready: boolean }[] {
    return this.bar.flatMap((id, i) => id ? [{ id, key: String(i + 1), left: SKILLS[id].cd ? Math.min(1, (this.mobs.cooldowns[id] ?? 0) * (1 + this.mobs.castSpeed) / this.mobs.cdOf(id)) : 0, mana: this.mobs.manaOf(id), ready: this.mobs.mana >= this.mobs.manaOf(id) }] : []);
  }
  get mana(): number { return this.mobs.mana; }
  get maxMana(): number { return this.mobs.maxMana; }
  get maxHealth(): number { return this.maxHp; }
  /** The Keeper's pace now, art px a second: the base, the level's pace, Agility and worn Move Speed, Haste. */
  get walkSpeed(): number {
    // Rootwalk (the Thornstrider): the forest opens in front of him while it lasts.
    const root = this.mobs.rootwalkT > 0 ? 1 + this.mobs.rootwalkPct / 100 : 1;
    // Vigor (a worn aura) quickens the feet: "You move {{n}}% faster".
    const vigor = this.mobs.itemAura?.fx.moveSpeed ?? 1;
    // The Skill Book's marks (td-mobs markPace): Walking Whirl, Dark Step, Waymark.
    // S6: stunned, frozen or rooted by a creature's ability, he does not step at all.
    // S5: Rekindle's kneel and Hearthsong plant him (Walking Song and the Mobile Gate let him walk at their share).
    const footing = this.mobs.footing;
    if (this.mobs.held || footing <= 0) return 0;
    return SPEED * (this.mobs.haste > 0 ? 1.5 : 1) * (1 + this.agility) * (1 + this.levelPace) * (1 - this.mobs.chill) * root * vigor * (1 + this.mobs.markPace) * footing;
  }
  private buildKey = '';
  /**
   * The Keeper's level, spent points and worn gear totals (the HUD hands them in): life, mana, regeneration, spell
   * power, speed — and from the gear (§3 affixes) cast speed, crits, Defense, resists and life back each second.
   */
  setKeeperBuild(level: number, stats: KeeperStats, gear: Partial<ItemStats> = {}): void {
    const voc = this.mobs.vocation;
    const key = `${voc}|${level}|${stats.vit},${stats.ene},${stats.spi},${stats.agi}|${GEAR_KEYS.map(k => gear[k] ?? 0).join(',')}|${this.tier}`;
    if (key === this.buildKey) return;
    this.buildKey = key;
    // The difficulty's resist penalty (Nightmare −40, Hell −100) comes off before the cap (td-skills fightStats).
    const st = fightStats(level, stats, gear, voc, DIFFICULTIES[this.tier].resistPenalty);
    this.mobs.keeperMaxHp = st.maxHp;
    this.maxHp = st.maxHp; this.hp = Math.min(this.hp, this.maxHp);
    this.mobs.maxMana = st.maxMana; this.mobs.mana = Math.min(this.mobs.mana, st.maxMana);
    this.mobs.power = st.power; this.mobs.regen = st.regen; this.mobs.agility = st.haste;
    this.mobs.castSpeed = st.castSpeed; this.mobs.crit = st.crit;
    // §3.6: Life Steal, Pierce, Block, the beast's share of the damage %, a caster's +Spells.
    this.mobs.leech = st.leech; this.mobs.gearPierce = st.pierce; this.mobs.gearBlock = st.block;
    this.mobs.damagePct = st.damagePct; this.mobs.gearRanks = st.ranks;
    this.mobs.defense = st.defense; this.mobs.keeperLevel = Math.max(1, Math.floor(level));
    this.mobs.resists = st.resists;
    this.agility = st.moveHaste;
    this.levelPace = st.levelPace;
    this.mobs.pace = 1 + st.levelPace;
    this.lifeRegen = st.lifeRegen;
  }

  get aura(): SkillId | null { return this.mobs.aura; }
  /** How many raised skeletons walk with the Keeper (the HUD's Release button shows while any do). */
  get raisedCount(): number { return this.mobs.minions.length; }
  /** Let the raised go (they last until killed or released; owner 2026-10-20). */
  releaseRaised(): number { return this.mobs.releaseMinions(); }
  /** A level gained (the HUD calls it): a column of warm light rises on the Keeper; taller and longer for a big milestone. */
  levelPillar(big = false): void {
    this.mobs.effects.push({ kind: 'pillar', x: this.player.x, y: this.player.y, age: 0, life: big ? 1.8 : 1.3, dir: big ? 2 : 1 });
  }
  get ward(): number { return this.mobs.ward; }
  /** The Spellbook's choices: the bar (up to eight actives) and the running aura (a skill at rank 0 cannot sit there). */
  setSkillLoadout(bar: readonly string[], aura: string | null): void {
    // Keys keep their places: an empty or unusable key is a hole (null), so the skill on 7 still answers 7.
    this.bar = bar.slice(0, 8).map(id => id in SKILLS && SKILLS[id as SkillId].kind === 'active' && this.mobs.rank(id as SkillId) > 0 ? id as SkillId : null);
    this.mobs.aura = aura && aura in SKILLS && SKILLS[aura as SkillId].kind === 'aura' && this.mobs.rank(aura as SkillId) > 0 ? aura as SkillId : null;
  }
  /** The trees' ranks (td-tree effectiveRanks): every skill's numbers follow its rank; the book's marks (effectiveMarks) ride along. */
  setSkillRanks(ranks: Readonly<Record<string, number>>, bought: Readonly<Record<string, number>> | null = null, marks: Readonly<Record<string, number>> | null = null): void {
    this.mobs.setRanks(ranks as Partial<Record<SkillId, number>>, bought as Partial<Record<SkillId, number>> | null, marks as Partial<Record<SkillId, number>> | null);
  }
  get hasted(): boolean { return this.mobs.haste > 0; }
  /**
   * A drink from the potion belt (the host consumed the potion; potions.model.ts potionEffect): life and mana pour in
   * over `secs` (a gentle fill), or at once when `secs` is 0. A green sparkle rises and the amount floats up.
   */
  drinkPotion(heal: number, mana: number, secs: number, id = ''): void {
    const p = this.player;
    // Protocol 10: the room keeps the life — the potion fills it at once here and is claimed (its id: the room checks it).
    if (this.life && heal > 0) {
      this.lifeAccount();
      const before = this.hp;
      this.hp = Math.min(this.roomMax || this.maxHp, this.hp + heal);
      this.lifeMark += this.hp - before;
      this.life.claim('potion', heal, id || undefined);
      heal = 0;
    }
    this.mobs.effects.push({ kind: 'heal', x: p.x, y: p.y, age: 0, life: .7, dir: 1 });
    if (heal > 0) this.mobs.floaters.push({ x: p.x - 6, y: p.y - 36, text: `+${Math.round(heal)}`, color: '#7fe08a', age: 0 });
    if (mana > 0) this.mobs.floaters.push({ x: p.x + 6, y: p.y - 30, text: `+${Math.round(mana)}`, color: '#7fb8ff', age: 0 });
    if (secs <= 0) { this.pour(heal, mana); return; }
    this.sip = { hp: this.sip.hp + heal, mana: this.sip.mana + mana, t: secs };
  }
  private pour(heal: number, mana: number): void {
    this.hp = Math.min(this.maxHp, this.hp + heal);
    this.mobs.mana = Math.min(this.mobs.maxMana, this.mobs.mana + mana);
  }

  private say(key: string): void { this.messageKey = key; this.message = key; this.messageAge = 0; this.messageVars = null; }

  // ── Woodcutting ────────────────────────────────────────────────────────────

  /** A standing tree beside the Keeper (surface only). */
  private treeNear(): { c: number; r: number; x: number; y: number } | null {
    if (this.level !== this.world) return null;
    const pc = Math.floor(this.player.x / TILE), pr = Math.floor((this.player.y - 1) / TILE);
    let best: { c: number; r: number; x: number; y: number } | null = null, bd = 26;
    for (let r = pr - 2; r <= pr + 2; r++) for (let c = pc - 2; c <= pc + 2; c++) {
      const o = this.world.treeAt(c, r);
      if (!o) continue;
      const d = Math.hypot(o.x - this.player.x, o.y - this.player.y);
      if (d < bd) { bd = d; best = { c, r, x: o.x, y: o.y }; }
    }
    return best;
  }
  private startChop(c: number, r: number, x: number, y: number): void {
    // The host says whether (Woodcutting for this land's log, room in the satchel) and how many swings it takes.
    let swings: number | undefined;
    if (this.options.onGather) {
      const a = this.options.onGather({ kind: 'chop', phase: 'start', land: this.land, mutationId: this.gatherId('chop') });
      if (!a.ok) { this.tell(a.text); return; }
      swings = a.swings;
    }
    this.gather.stopAll();
    this.chop = { c, r, x, y, hits: 0, t: 0, ...(swings ? { swings } : {}) };
    this.player.face = x < this.player.x ? -1 : 1;
  }
  private updateChop(dt: number): void {
    const ch = this.chop;
    if (!ch) return;
    ch.t -= dt;
    if (ch.t > 0) return;
    ch.t = .55;
    ch.hits++;
    this.actT = .3; this.player.dir = 'side'; this.player.face = ch.x < this.player.x ? -1 : 1;
    this.shake = .15;
    this.mobs.chips(ch.x, ch.y - 12);
    if (ch.hits < (ch.swings ?? 4)) return;
    // Felled: the land's log (shared/gathering LOGS) through the host; a full satchel leaves the tree standing.
    if (this.options.onGather) {
      const a = this.options.onGather({ kind: 'chop', phase: 'fell', land: this.land, mutationId: `td-chop:${ch.c},${ch.r}:${Date.now().toString(36)}` });
      if (a.ok) { this.world.fell(ch.c, ch.r, 90_000); this.mobs.floaters.push({ x: this.player.x, y: this.player.y - 34, text: a.label ?? '', color: '#d8c8a0', age: 0 }); }
      else this.tell(a.text);
      this.chop = null;
      return;
    }
    // Felled: the host books Woodcutting XP and the bark (a roll) like any trunk in the old hunts.
    const bark = Math.random() < .6;
    const ok = this.options.onWorldAction?.({
      kind: 'chop', areaId: 'ember-quarry', cellKey: `${ch.c},${ch.r}`, discipline: 'woodcutting', xp: 4,
      mutationId: `td-chop:${ch.c},${ch.r}:${Date.now().toString(36)}`, site: 'td-tree',
      ...(bark ? { materialId: 'world-root-bark', qty: 1 } : {}),
    } as Parameters<NonNullable<EngineOptions['onWorldAction']>>[0]);
    if (ok !== false) this.world.fell(ch.c, ch.r, 90_000);
    this.chop = null;
  }
  /** Use a stall: the seam, the forge and the beacon are the play view's own deeds (onInteract); the rest open. */
  private use(s: TdStall): void {
    const id = s.station.id;
    // A town task giver's spot (one standing on their own, or beside a keeper's counter): the host opens the talk.
    if (id.startsWith('giver-') && s.keeper && this.options.onTalk?.(s.keeper.id)) return;
    // The Cold Hearth: a hearth is lit by hand (the wake point); a capital's shrine sells the blessings.
    if (id.startsWith('hearth:')) { this.lightHearth(id); return; }
    // The Sexton's Count: a chalk-marked stone, the ledger page, Barrow Door 1, the forty-first grave (the host decides).
    if (id.startsWith('sexton:')) { this.useSexton(id.slice(7)); return; }
    // The mystery layer: a shy chest (only opens in the dark), a Nightroad's note.
    if (id.startsWith('shade:')) { this.openShade(id.slice(6)); return; }
    if (id.startsWith('nightnote:')) { this.readNightNote(id.slice(10)); return; }
    // An act's section (world-acts.md §0): a seam walked through by E, a Waystone touched, a thing read, a thing sealed.
    if (id.startsWith('seam:') && this.level === this.world) { this.crossSeam(id.slice(5)); return; }
    if (id.startsWith('tdstone:')) { this.options.onWaystone?.({ id: id.slice(8), area: this.world.continent, land: this.land }); return; }
    if (id.startsWith('read:')) { this.say(`reach.read.${id.slice(5)}`); this.messageAge = -6; return; }
    // S8: the Deep Charwood's cold kiln while it glows (the night event): light it before it fades (the host allows it).
    if (id === KILN_STATION && this.level === this.world && this.nightEvents.kilnLive()) { this.lightKiln(); return; }
    // S8: Odette Pryor's board in the Pyre Spire's Study: the next two windows over the Reach.
    if (id === ODETTE_BOARD.id) { this.readBoard(); return; }
    if (id.startsWith('sealed:')) { this.say(`reach.sealed.${id.slice(7)}`); this.messageAge = -3; return; }
    if (id.startsWith('shrine:')) { const h = this.hearths.find(x => x.shrine?.id === id); this.options.onShrine?.({ id, town: h?.town ?? '' }); return; }
    // Down the mine shaft: the hand-drawn Ember Mine (never the old 2D Delve).
    if (id === 'delve' && this.level === this.world) { this.enter(this.handLevel('ember-mine-1'), 'mine-up'); return; }
    // A door into a building: its ground floor.
    if (this.level === this.world && DOORS[id]) { this.enter(this.handLevel(DOORS[id].to), DOORS[id].arrive); return; }
    // A way on from the continent: a cave mouth into its hand-drawn level, a ship to another continent.
    if (this.level === this.world) {
      const way = this.world.ways.get(id);
      if (way) { if (way.ship) this.sail(way.to, way.arrive); else this.enter(this.handLevel(way.to), way.arrive); return; }
    }
    if (this.level instanceof HandLevel) {
      // A ladder, stairs or a hole: to the level it names, in front of its own way back.
      const exit = this.level.exits.get(id);
      // A connector cave's far mouth opens onto another section of the land (td-level TdExit.continent).
      if (exit && exit.to === 'surface' && exit.continent && exit.continent !== this.world.continent && CONTINENTS[exit.continent]) { this.walkInto(exit.continent, exit.arrive); return; }
      if (exit) { this.enter(exit.to === 'surface' ? this.world : this.handLevel(exit.to), exit.arrive); return; }
    }
    if (id === 'ore' || id === 'forge' || id === 'beacon') this.options.onInteract?.(id);
    else this.options.onStation?.(s.station);
  }
  get inTown(): boolean { return true; }
  // The side view's queries the HUD dereferences: real answers, never the Proxy's undefined (a crash in onState froze the loop).
  pick(clientX: number, clientY: number): { x: number; y: number; station: StationDef | null } {
    const w = this.toWorld(clientX, clientY);
    return { x: w.x, y: w.y, station: this.stallAt(w.x, w.y)?.station ?? null };
  }
  /**
   * The Keeper's face for the HUD portrait (owner 2026-10-20: the Top Heroes frame, docs/design/ui-pass-top-heroes.md):
   * the head and shoulders of the front sprite, as a data URL, made once per look.
   */
  heroPortrait(): string {
    const painter = this.player.painter;
    if (!painter || typeof document === 'undefined') return '';
    // Isometric (HD figures): the HD face, 44 px square (the HUD shows it at ×1, the classic one at ×2: the same size).
    if (optIso()) {
      let hd = hdPortraits.get(painter);
      if (!hd) { const out = document.createElement('canvas'); out.width = out.height = 44; hdStill(painter, out, 'bust'); hd = out.toDataURL(); hdPortraits.set(painter, hd); }
      return hd;
    }
    let url = portraits.get(painter);
    if (url) return url;
    const sheet = frontSheet(painter, true), out = document.createElement('canvas');
    // A 22-px square round the hood and face (the HUD shows it at exactly ×2).
    out.width = out.height = 22;
    out.getContext('2d')!.drawImage(sheet, 3, 1, 22, 22, 0, 0, 22, 22);
    url = out.toDataURL();
    portraits.set(painter, url);
    return url;
  }
  delveAnchors(): readonly never[] { return []; }
  hasDelveCamp(): boolean { return false; }
  readRiftMap(): boolean { return false; }
  get places(): readonly StationDef[] { return this.level.stalls.filter(s => !isBerth(s.station.id)).map(s => s.station); }
  private readonly mapImages = new Map<string, { url: string; x0: number; y0: number; w: number; h: number }>();
  /**
   * The Map window (owner 2026-10-20: "take that Places UI out, create the map and pin point the stuff"): the level the
   * Keeper is on — a hand-drawn floor whole, or the continent's whole region map — painted once from its own ground,
   * with a pin per place to go and the Keeper's mark. Positions are 0..1 across and down the picture.
   */
  mapView(section?: string): TdMapView | null {
    if (typeof document === 'undefined') return null;
    // Another section of this continent (owner's player notes 2026-10-21: "show every floor"): its own picture and
    // pins, no "you are here". An unknown id (or one on another continent) shows where the Keeper is.
    const here = this.level === this.world ? 'surface' : this.level.id;
    const want = section && section !== here && (section === 'surface' || this.levelLinks().get(section)?.continent === this.world.continent) ? section : here;
    const lv: TdLevel = want === here ? this.level : want === 'surface' ? this.world : this.handLevel(want);
    const onWorld = lv === this.world;
    const key = onWorld ? `world:${this.world.continent}` : lv.id;
    let m = this.mapImages.get(key);
    if (!m) {
      const d = this.world.def, step = onWorld ? 2 : 1;
      const box = onWorld
        ? { x0: -d.ox * BLOCK, y0: -d.oy * BLOCK, w: d.map[0].length * BLOCK, h: d.map.length * BLOCK }
        : { x0: 0, y0: 0, w: (lv as HandLevel).cols, h: (lv as HandLevel).rows };
      const cv = document.createElement('canvas');
      cv.width = Math.ceil(box.w / step); cv.height = Math.ceil(box.h / step);
      const c = cv.getContext('2d')!;
      for (let r = 0; r < cv.height; r++) for (let q = 0; q < cv.width; q++) {
        c.fillStyle = MAP_COL[lv.ground(box.x0 + q * step, box.y0 + r * step)] ?? PAL.grass[0];
        c.fillRect(q, r, 1, 1);
      }
      // The towns' roofs, so a settlement reads as one.
      if (onWorld) for (const o of this.world.settlementObjects) {
        if (o.kind !== 'building' || !o.block) continue;
        c.fillStyle = PAL.roofRed[2];
        c.fillRect(Math.round((o.x / TILE - box.x0 - o.block.w / 2) / step), Math.round((o.y / TILE - box.y0 - o.block.h) / step), Math.max(1, Math.round(o.block.w / step)), Math.max(1, Math.round(o.block.h / step)));
      }
      m = { url: cv.toDataURL(), ...box };
      this.mapImages.set(key, m);
    }
    const mm = m;
    const u = (x: number) => (x / TILE - mm.x0) / mm.w, v = (y: number) => (y / TILE - mm.y0) / mm.h;
    // A way down on the surface knows the level it leads to (the link's anchor stands at it), so the Map can open its floors.
    const anchors = onWorld ? [...this.levelLinks()].filter(([, l]) => l.continent === this.world.continent) : [];
    const seen = new Set<string>(), pins: TdMapPin[] = [];
    for (const st of lv.stalls) {
      if (seen.has(st.station.id)) continue;
      seen.add(st.station.id);
      const id = st.station.id;
      if (isBerth(id)) continue;
      const kind: TdMapPin['kind'] = id.startsWith('giver-harbourmaster-') && pierOfMaster(id.slice(6)) ? 'harbour' : id.startsWith('ship') ? 'ship' : id.startsWith('giver-') ? 'npc' : st.station.kind === 'passage' ? 'way' : 'stall';
      let pu = u(st.x);
      const pv = v(st.y);
      // Two ships at one harbour (ContinentWay.along) would share a pin's spot and the later one would eat every
      // click on the first: set a second ship's pin beside it.
      if (kind === 'ship') while (pins.some(q => q.kind === 'ship' && Math.abs(q.u - pu) < .03 && Math.abs(q.v - pv) < .03)) pu += .035;
      const hp = kind === 'harbour' ? pierOfMaster(id.slice(6)) : undefined;
      const pin: TdMapPin = { id, label: st.station.label, blurb: hp ? this.harbourBlurb(hp.id) : st.station.blurb ?? '', kind, u: pu, v: pv };
      const mark = id.startsWith('giver-') ? this.taskMarks[id.slice(6)] : undefined;
      if (mark) pin.mark = mark;
      if (kind === 'way' && onWorld) {
        let best = 3 * TILE;
        for (const [to, l] of anchors) { const dd = Math.hypot(l.ax - st.x, l.ay - st.y); if (dd < best) { best = dd; pin.to = to; } }
      }
      pins.push(pin);
    }
    const area = onWorld ? this.world.continent : lv.id;
    const party = this.peers.partyWhere().filter(p => p.area === area).map(p => ({ id: p.id, name: p.name, u: u(p.x), v: v(p.y) }));
    return { url: mm.url, aspect: mm.w / mm.h, tiles: { w: mm.w, h: mm.h }, pins, me: want === here ? { u: u(this.player.x), v: v(this.player.y) } : null, section: want, here, party,
      zones: onWorld ? zoneLabels(this.world.def, MOBS, { block: BLOCK }, this.zoneBands()) : [] };
  }
  /**
   * The Map's level bands from the zone table (td-zones.ts), by the names the Map shows: a region's name (the union of
   * every region drawn under it, e.g. Slagstone Hills' hills and rock), a graveyard's, a floor's (its map name). A safe
   * house or a name with no zone reads null (the Map shows no band); the creature-derived band is never used for a zone.
   */
  private zoneBands(): BandOverride {
    const d = this.world.def, byName = new Map<string, LevelBand>();
    const add = (name: string | undefined, band: readonly [number, number] | undefined) => {
      if (!name || !band) return;
      const b = byName.get(name);
      byName.set(name, b ? { min: Math.min(b.min, band[0]), max: Math.max(b.max, band[1]) } : { min: band[0], max: band[1] });
    };
    for (const [region, name] of Object.entries(d.names)) { const z = zoneOf(regionZone(d.id, region)); if (z && !z.safe && region !== '~') add(name, z.band); }
    for (const p of d.places) if (p.kind === 'graveyard') add(p.name, zoneOf(graveyardZone(d.id))?.band);
    for (const [id, def] of Object.entries(LEVELS)) { const z = zoneOf(id); if (z && !z.safe) add(def.name, z.band); }
    return name => byName.get(name) ?? null;
  }
  /** Every section of the continent the Keeper is on, for the Map's area picker (td-map.ts). */
  mapSections(surfaceName: string): TdMapSection[] {
    return mapSections(this.world.def, surfaceName, LEVELS, this.levelLinks(), MOBS, this.zoneBands());
  }
  /** Where the Keeper stands — continent, level (or 'surface'), position — so the HUD can save it and a reload resumes there. */
  get whereabouts(): { continent: string; level: string; x: number; y: number } {
    return { continent: this.world.continent, level: this.level === this.world ? 'surface' : this.level.id, x: Math.round(this.player.x), y: Math.round(this.player.y) };
  }
  /**
   * Put the Keeper back where they last stood (owner 2026-10-20: "not saving in my last location"). Anything unknown —
   * a continent or level that no longer exists — keeps the arrival square; a spot a map change walled in becomes the
   * nearest free one (standNear), never a wall.
   */
  restoreWhereabouts(raw: { continent?: unknown; level?: unknown; x?: unknown; y?: unknown }): boolean {
    if (typeof raw.continent !== 'string' || typeof raw.level !== 'string' || typeof raw.x !== 'number' || typeof raw.y !== 'number' || !Number.isFinite(raw.x) || !Number.isFinite(raw.y)) return false;
    let w = { continent: raw.continent, level: raw.level, x: raw.x, y: raw.y };
    // The old single-area Reach is sections now: a save there wakes in Pyrehold's square (its spots are elsewhere).
    const renamed = RENAMED_CONTINENTS[w.continent];
    if (renamed) { const d = CONTINENTS[renamed]; if (!d) return false; const t = buildTownSpawn(d); w = { continent: renamed, level: 'surface', x: t.x, y: t.y }; }
    const def = CONTINENTS[w.continent];
    if (!def || (w.level !== 'surface' && !LEVELS[w.level])) return false;
    if (w.continent !== this.world.continent) {
      let next = this.continents.get(w.continent);
      if (!next) { next = new TdWorld(def); this.continents.set(w.continent, next); }
      this.world = next; this.map = next.town; this.populate();
    }
    const level = w.level === 'surface' ? this.world : this.handLevel(w.level);
    this.enter(level, '');
    const spot = standNear(level, w.x, w.y);
    if (!footFree(level, spot.x, spot.y)) { this.enter(this.world, ''); this.player.x = this.map.spawn.x; this.player.y = this.map.spawn.y; return false; }
    this.player.x = spot.x; this.player.y = spot.y;
    this.placeCompanions();
    this.report();
    return true;
  }
  get settlementKeepers(): readonly { id: string; x: number; y: number; upstairs: boolean; mark: '!' | '?' | null }[] {
    return this.world.stalls.filter(s => s.keeper).map(s => ({ id: s.keeper!.id, x: Math.round(s.keeper!.x), y: Math.round(s.keeper!.y), upstairs: false, mark: this.taskMarks[s.keeper!.id] ?? null }));
  }
  /** The town task givers' head marks (td-only; the side view's setKeeperMarks is another engine's). */
  setTaskMarks(marks: Readonly<Record<string, '!' | '?'>>): void { this.taskMarks = { ...marks };
  }
  get glimView(): { shown: boolean; x: number; targetX: number | null; arrived: boolean; dimmed: boolean; bright: boolean; mood: string; trail: number | null; lamp: number } {
    const f = this.glimFlight;
    return {
      shown: this.glim.shown, x: Math.round(this.glim.x), targetX: f ? Math.round(f.x) : null, arrived: !f || f.phase !== 'out', dimmed: false,
      bright: this.glimBright, mood: this.glimMoodNow(), trail: this.glimTrail ? Math.round(this.glimTrail.x) : null, lamp: this.glimLamp() ? 1 : 0,
    };
  }
  /** Where the pet is and what it is doing (the HUD chip and the canvas's data-pet-*). */
  get petView(): { id: string; x: number; y: number; state: string; fetching: boolean; glow: boolean; act: string; hits: number; gathers: number; finds: number; heals: number; command: string; level: number } | null {
    const b = this.pet;
    if (!b) return null;
    return {
      id: b.id, x: Math.round(b.x), y: Math.round(b.y), state: b.doing, fetching: !!(b.carried || b.goal), glow: tdPetJob(b.id, 'follow') === 'light' && (this.level.dark || this.darkness > .3),
      act: b.doing, hits: b.hits, gathers: b.gathers, finds: 0, heals: b.heals, command: b.command, level: b.level,
    };
  }
  /** The pet's face for the HUD chip (a data URL, made once per pet). */
  /** The HUD chip's face: the HD bust (isometric B), else the classic face. */
  petFace(): string { if (!this.pet) return ''; if (this.hdFigures() && hasHdModel(`pet:${this.pet.id}`)) return hdPetBust(this.pet.id) || petFace(this.pet.id); return petFace(this.pet.id); }
  get realm(): null { return null; }
  get placeable(): null { return null; }
  /** Walk to a station and open it on arrival (`instant`: stand there now). */
  goToStation(id: string, instant = false): boolean {
    // The nearest of its kind (a floor has many seams of one ore).
    let s: TdStall | undefined, best = Infinity;
    for (const st of this.level.stalls) if (st.station.id === id) { const d = Math.hypot(st.x - this.player.x, st.y - this.player.y); if (d < best) { best = d; s = st; } }
    if (!s) return false;
    // Instant (reduced motion, a deep link): stand there and use it, as the side view's travel did.
    // In front of it, or the nearest free spot (a stair against the back wall has no "in front").
    const spot = standNear(this.level, s.x, s.y + 10);
    if (instant) { this.player.x = spot.x; this.player.y = spot.y; this.path = []; this.use(s); return true; }
    return this.walkTo(spot.x, spot.y, () => this.use(s));
  }
  moveTo(x: number, onArrive?: () => void): boolean { return this.walkTo(x, this.player.y, onArrive); }

  private handLevel(id: string): HandLevel {
    let lv = this.levels.get(id);
    if (!lv) { lv = new HandLevel(LEVELS[id] ?? EMBER_MINE_1); this.levels.set(id, lv); }
    return lv;
  }
  /** What a Harbourmaster's map pin says: where the board sails, and from what fare. */
  private harbourBlurb(pierId: string): string {
    const routes = routesFrom(pierId, CONTINENTS);
    const names = routes.map(r => pierById(r.destPier)?.name ?? r.destPier);
    const low = Math.min(...routes.map(r => fareFor(LANDS[landOfArea(pierById(r.destPier)!.continent)]?.entry ?? 1)));
    return routes.length ? `Sailing board: ${names.join(', ')}. Fares from ${low} gold.` : 'The sailing board.';
  }
  /** Sail to another continent: its surface becomes the world, its town's people come out, the Keeper steps ashore. */
  sail(to: string, arrive: string): void {
    const def = CONTINENTS[to];
    if (!def) { this.say('play.td.soon.place'); return; }
    let next = this.continents.get(to);
    if (!next) { next = new TdWorld(def); this.continents.set(to, next); }
    this.world = next;
    this.map = next.town;
    this.populate();
    this.enter(next, arrive);
    this.say('play.td.sailed');
  }

  // ── An act's sections (docs/design/world-acts.md §0; td-sections.ts) ─────────────────────────────────────────

  /** The land the Keeper is on (an act's section belongs to its land: weather, the Hush, pack auras, the Seam Eater). */
  private get land(): string { return landOfArea(this.world.continent); }
  /** The section veil (SEAM_VEIL: 0.4 s, dark at its middle, where the area changes); null when none is up. */
  private sectionVeil: { t: number; go: (() => void) | null } | null = null;
  /** Seconds to this section's next sound (td-sections SECTION_BIBLE). */
  private sectionSoundT = 6;
  /** Stepping past a seam's gate crosses it (never an invisible wall: the gate is a place you walk through). */
  private stepSeams(): void {
    if (this.level !== this.world || this.sectionVeil || !this.world.def.seams?.length) return;
    const c = Math.floor(this.player.x / TILE), r = Math.floor((this.player.y - 1) / TILE);
    for (const sm of this.world.def.seams) if (seamPast(sm, c, r)) { this.crossSeam(sm.id); return; }
  }
  /** Cross a seam of this section: the veil falls, the far section is loaded at its middle, the Keeper stands 6 tiles inside. */
  crossSeam(id: string): boolean {
    const sm = this.world.def.seams?.find(x => x.id === id);
    if (!sm || !CONTINENTS[sm.to]) return false;
    this.path = []; this.arrive = null;
    this.veil(() => {
      const def = CONTINENTS[sm.to], back = def.seams?.find(x => x.id === sm.arrive);
      const from = this.world.continent;
      this.switchWorld(sm.to);
      this.enter(this.world, '');
      const at = back ? seamArrival(back) : { c: Math.floor(this.map.spawn.x / TILE), r: Math.floor(this.map.spawn.y / TILE) };
      const spot = standNear(this.world, at.c * TILE + TILE / 2, at.r * TILE + TILE - 2);
      this.player.x = spot.x; this.player.y = spot.y;
      this.placeCompanions(); this.report();
      this.options.onSection?.({ from, to: sm.to });
    });
    return true;
  }
  /** Out of a connector cave onto another section's surface, in front of its way back in. */
  private walkInto(continent: string, arrive: string): void {
    this.veil(() => {
      const from = this.world.continent;
      this.switchWorld(continent);
      this.enter(this.world, arrive);
      this.options.onSection?.({ from, to: continent });
    });
  }
  /** Travel by an act's Waystone to another of the land's stones (the host records them; the engine stands the Keeper there). */
  travelToStone(stone: string): boolean {
    const id = Object.keys(CONTINENTS).find(k => CONTINENTS[k].stone?.id === stone);
    if (!id || landOfArea(id) !== this.land) return false;
    this.path = []; this.arrive = null;
    this.veil(() => {
      const from = this.world.continent;
      this.switchWorld(id);
      this.enter(this.world, `tdstone:${stone}`);
      this.options.onSection?.({ from, to: id });
    });
    return true;
  }
  /** The Waystones of this land the Map and the Atlas may list: id, name, the section it stands in. */
  landStones(): { id: string; name: string; area: string }[] {
    const land = this.land;
    return Object.values(CONTINENTS).filter(d => d.stone && landOfArea(d.id) === land).map(d => ({ id: d.stone!.id, name: d.stone!.name, area: d.id }));
  }
  /** Make `id` the world (its surface built once and kept, like a continent sailed to). */
  private switchWorld(id: string): void {
    if (id === this.world.continent) return;
    let next = this.continents.get(id);
    if (!next) { next = new TdWorld(CONTINENTS[id]); this.continents.set(id, next); }
    this.world = next; this.map = next.town;
    this.populate();
  }
  /** Run `go` under the veil (its dark middle); reduced motion: at once, no fade. */
  private veil(go: () => void): void {
    if (this.still) { go(); return; }
    if (this.sectionVeil) return;
    this.sectionVeil = { t: 0, go };
  }
  private stepSectionVeil(dt: number): void {
    const v = this.sectionVeil;
    if (!v) return;
    v.t += dt;
    if (v.go && v.t >= SEAM_VEIL / 2) { const go = v.go; v.go = null; go(); }
    if (v.t >= SEAM_VEIL) this.sectionVeil = null;
  }
  /** The section veil's darkness now (0–1): up to full at its middle, then back. */
  private sectionDark(): number {
    const v = this.sectionVeil;
    if (!v) return 0;
    const k = Math.min(1, v.t / (SEAM_VEIL / 2));
    return v.t < SEAM_VEIL / 2 ? k : Math.max(0, 1 - (v.t - SEAM_VEIL / 2) / (SEAM_VEIL / 2));
  }
  /** This area's one sound (the zone bible's check), now and then. */
  private stepSectionSound(dt: number): void {
    const area = this.level === this.world ? this.world.continent : this.level.id, b = SECTION_BIBLE[area];
    if (!b) return;
    this.sectionSoundT -= dt;
    if (this.sectionSoundT > 0) return;
    const [lo, hi] = b.sound.every;
    this.sectionSoundT = lo + Math.random() * (hi - lo);
    this.options.onSfx?.({ kind: b.sound.cue as EngineSfx['kind'] });
  }

  /** Change level: stand in front of `at` (a station on the new level), drop the old level's baked ground. */
  private enter(level: TdLevel, at: string): void {
    // A Keeper's own drops stay on the floor they were let go on (td-ground-pile.ts): back there, they are still there.
    if (this.level) this.ownByLevel.set(this.level.id, this.mobs.drops.filter(g => g.own));
    // The fallen lie where they fell: a way down a ladder and back up must not sweep them away (Tibia). The decay clock
    // (MobSystem.age) never stops, so what is stashed here has rotted by the time the Keeper is back.
    if (this.level) this.corpsesByLevel.set(this.level, { remains: [...this.mobs.remains], drops: this.mobs.drops.filter(g => g.corpse && !g.own && !g.room) });
    this.closeCorpse();
    this.level = level;
    // The last area's shared creatures go with it, at once (td-coop left): a late snapshot of it is refused here.
    this.coop?.left(this.peerArea());
    this.chunks.clear(); this.isoGen++;
    this.path = []; this.arrive = null; this.puffs = [];
    // A floor the room runs (protocol 7/9) raises nothing here: its creatures are the room's (no flash of our own).
    this.mobs.enterLevel(level === this.world || this.coop?.roomRuns(this.peerArea()) ? [] : level.spawnsIn(-1e6, -1e6, 1e6, 1e6));
    this.mobs.drops.push(...(this.ownByLevel.get(level.id) ?? []));
    this.ownByLevel.delete(level.id);
    const lying = this.corpsesByLevel.get(level);
    if (lying) { this.mobs.remains.push(...lying.remains); this.mobs.drops.push(...lying.drops); this.corpsesByLevel.delete(level); }
    // The Row-Walker was swept away with the last level's creatures, not felled: it may rise again at once.
    this.walkerUp = false; this.walkerT = 0;
    // In front of the way in, or the nearest free spot to it: never inside a wall (standNear, td-level.ts).
    const s = level.stalls.find(st => st.station.id === at);
    if (s) { const spot = standNear(level, s.x, s.y + 10); this.player.x = spot.x; this.player.y = spot.y; }
    this.player.dir = 'down';
    this.placeCompanions();
    this.report();
  }

  /**
   * A creature's bite. At zero the Keeper falls (the Cold Hearth, design-bible §5.8): the host is told where (it takes
   * the fall's cost and hands back the purse), the world goes dark, and they wake at the last lit hearth, whole.
   */
  private hurt(n: number): void {
    // Nobody is hit behind the dark screen while the 3D world loads.
    if (this.waking || performance.now() - this.realDark < 1000) return;
    if (this.life && !this.roomDown) {
      // Protocol 10: shown at once, never the last point — the room decides the fall (lifeHeard → fallNow).
      if (this.inRoomBite) this.lifeBiteLocal += n; else this.lifeHurt += n;
      this.hp = Math.max(1, this.hp - n);
      this.lastHurt = this.time;
      return;
    }
    this.hp = Math.max(0, this.hp - n);
    this.lastHurt = this.time;
    if (this.hp > 0) return;
    this.fallNow();
  }
  /** The Keeper falls (life at zero; or, protocol 10, the room's word): the purse left, the dark, the hearth. */
  private fallNow(): void {
    if (this.waking) return;
    this.hp = 0;
    const w = this.whereabouts;
    this.mobs.target = null; this.path = []; this.arrive = null; this.keys.clear(); this.joy = null; this.chop = null;
    this.waking = { t: 0, moved: false };
    this.lastFallAt = { ...w };
    this.options.onFall?.({ area: `td:${w.continent}|${w.level}`, x: w.x, y: w.y });
    this.markHearth();
  }

  // ── The Cold Hearth (td-hearth.ts) ─────────────────────────────────────────

  /** The hearths of the continent the Keeper is on (placed once, with their stalls). */
  get hearths(): readonly TdHearth[] { return hearthsOf(this.world); }
  /** The host's word on the hearths: which are lit, the wake point, how many blessings are held (the shrine's pips). */
  // ── Other Keepers (the Hearth room; td-peers.ts) ──
  /** The room's list (the side engine's name and shape: the HUD calls it on whichever engine it holds). */
  setPeers(peers: RemoteKeeper[]): void { this.peers.set(peers as unknown as Parameters<TdPeers['set']>[0]); }
  /** The presence area: the continent on its surface, else the floor's own id. */
  peerArea(): string { return this.level === this.world ? this.world.continent : this.level.id; }
  /** What the room is told: the area, where, which way, walking or not. */
  peerPresence(): { area: string; x: number; y: number; face: 1 | -1; dir: 'side' | 'down' | 'up'; moving: boolean } {
    const p = this.player;
    return { area: this.peerArea(), x: Math.round(p.x), y: Math.round(p.y), face: p.face, dir: p.dir, moving: p.moving };
  }
  /** The Keeper's own town portal for presence (td-waygate encodeGate; '' when none stands). */
  gatePresence(): string { return this.gates.presence(this.time); }
  /** Read a Waygate Scroll (the HUD spends it on success): the same portal as the spell, no mana. Why not, or null. */
  openWaygate(): 'waytown' | 'wayboss' | 'wayseam' | null {
    if (this.paused || this.waking) return 'waytown';
    const why = this.gates.open(this.time);
    if (!why) this.cant = { text: SKILLS['waygate'].words ?? '', color: CANT_TONE['common'], age: 0 };
    return why;
  }
  /** The portal's state on the canvas for tests and tools (`data-waygate`: '' | 'open'; seconds left; trips taken). */
  private markWaygate(): void {
    const own = this.gates.own, left = own ? Math.ceil(waygateLeft(own, this.time)) : 0;
    const here = this.whereabouts, where = own ? (own.town.continent === here.continent && here.level === 'surface' && Math.hypot(own.town.x - here.x, own.town.y - here.y) < 120 ? 'town' : 'field') : '';
    const key = `${own ? 'open' : ''}|${Math.ceil(left / 10)}|${this.gates.trips}|${where}`;
    if (key === this.gateSeen) return;
    this.gateSeen = key;
    this.canvas.setAttribute('data-waygate', own ? 'open' : '');
    this.canvas.setAttribute('data-waygate-left', String(left));
    this.canvas.setAttribute('data-waygate-trips', String(this.gates.trips));
    this.canvas.setAttribute('data-waygate-at', where);
  }
  /** A Wave over a Keeper ('' or null: the local one). */
  peerWave(who: string | null): void { this.peers.wave(who ?? '', this.time); }
  /** Who is drawn, in CSS pixels on the page (the HUD's data-peers, the e2e's tap target). */
  peersOnScreen(): { id: string; name: string; x: number; y: number; waving: boolean }[] {
    return this.peers.drawn.map(p => ({
      id: p.id, name: p.name, waving: this.peers.waving(p.id, this.time),
      ...this.clientOf(p.x, p.y, 16),
    }));
  }
  /** The party's other members (protocol 3; empty when none): gold plates, minimap marks, Seek by name. */
  setParty(ids: readonly string[]): void { this.peers.party = new Set(ids); }
  /** Protocol 4: the room's election (null against an older room), this Keeper's id, the whole party's ids. */
  setCoop(areas: CoopAreas | null, me: string, party: readonly string[], world = false, everywhere = false): void { this.coop.setAreas(areas, me, party, world, everywhere); }
  /** Protocol 4: a host's snapshot reached this member. */
  coopSnap(msg: CoopSnapMsg): void { this.coop.snap(msg); }
  /** Protocol 4: members' claims reached this host. */
  coopHits(msg: CoopHitsMsg): void { this.coop.hits(msg); }
  /** Protocol 5: a party member's own companions (pet, beasts, skeletons, wisps, beacon, Glim) reached this screen. */
  coopPals(msg: { from: string; area: string; pals: CoopPal[] }): void {
    if (msg.area === this.peerArea()) this.palBook.take(msg.from, msg.pals, performance.now(), this.still);
  }
  /** Presence's cosmetic companions (the pet and Glim as offsets: everyone sees them, party or not). */
  palsPresence(): string { return encodePresencePals(this.player, this.myPals()); }
  // ── Status badges over heads (td-status-icons.ts) ──
  private readonly statusPeaks = new StatusPeaks();
  /** The Keeper's own badges now. */
  keeperBadges(): StatusShown[] { return keeperStatuses(this.mobs, this.statusPeaks, { meal: this.gather.meal?.left ?? 0 }); }
  private stsWord = { word: '', at: 0, kinds: '' };
  /**
   * The Keeper's statuses for the presence (`sts`), so the others draw them over him. Rewritten only when what lies on
   * him changes or one is laid again (each screen runs the seconds down itself), so standing in a fire sends no stream.
   */
  statusPresence(): string {
    const list = this.keeperBadges(), kinds = list.map(s => s.k).join(',');
    const w = this.stsWord, since = this.time - w.at;
    // Laid again: more seconds left than the last word promised by now.
    const said = new Map(decodeStatuses(w.word).map(s => [s.k, s.left - since]));
    const reapplied = list.some(s => s.left > (said.get(s.k) ?? 0) + 1.5);
    if (kinds !== w.kinds || reapplied) this.stsWord = { word: encodeStatuses(list), at: this.time, kinds };
    return this.stsWord.word;
  }
  /** For the specs and the shots: what badges each head shows ("me:bu,ch;m:<key>:st;p:<id>:bu"). */
  private badgeSeen = '';
  private badgeNote: string[] = [];
  private noteBadges(who: string, list: readonly StatusShown[]): void { if (list.length) this.badgeNote.push(`${who}:${list.map(s => s.k).join(',')}`); }
  /** Draw a head's badges with its foot at (x, y), after the caller's anchor (iso or top-down). */
  private badges(list: readonly StatusShown[], x: number, y: number): void {
    // A phone draws the world small (under 2 css px a world px): the badges go up a whole step to stay readable.
    const css = this.scale * this.canvas.clientWidth / Math.max(1, this.canvas.width);
    drawStatusIcons(this.ctx, list, x, y, this.time, { still: this.still, low: envDetail() === 'low', k: css < 2 ? 2 : 1 });
  }
  /** This Keeper's own companions as the party sees them: each owner is the authority for its own. */
  private myPals(): CoopPal[] {
    const out: CoopPal[] = [];
    const b = this.pet;
    if (b) out.push({ i: 'p', k: 'pet', t: b.id, x: b.x, y: b.y, f: b.face, a: b.doing === 'fight' });
    this.mobs.beasts.forEach((w, n) => { if (w.age >= 0) out.push({ i: `b${n}`, k: w.kind === 'stampede' ? 'stampede' : 'beast', x: w.x, y: w.y, f: w.face, a: !!w.target }); });
    // S9: only the skeletons go to the room as kin (a Grave-Mage, the Golem and an Elder Beast are this screen's own: skills-100.md §1.2 "solo only").
    for (const k of this.mobs.minions) if (!k.kind) out.push({ i: minionPalId(k), k: 'skel', x: k.x, y: k.y, f: k.face, h: k.hp, m: k.maxHp, a: !!k.target });
    this.mobs.wisps.forEach((w, n) => out.push({ i: `w${n}`, k: 'wisp', x: w.x, y: w.y, f: 1 }));
    this.mobs.beacons.forEach((w, n) => out.push({ i: `c${n}`, k: 'beacon', x: w.x, y: w.y, f: 1 }));
    if (this.glim.shown) out.push({ i: 'g', k: 'glim', x: this.glim.x, y: this.glim.y, f: 1 });
    return cleanPals(out);
  }
  /** Five times a second while others of the party share the area: this Keeper's companions, when they changed (a heartbeat a second). */
  private tickPals(dt: number): void {
    // The party's others in this area see them; the room (`kin`) hunts them, so they go to it even with nobody else here.
    if (!this.coop.sharing && !(this.roomKin && this.coop.roomHosted)) return;
    this.palAcc += dt * 1000;
    if (this.palAcc < PAL_MS) return;
    this.palAcc = 0;
    const g = this.roomKin ? this.mobs.kinGuard : 0, pals = this.myPals(), key = JSON.stringify(pals) + g, now = performance.now();
    if (key === this.palKey && now - this.palAt < PAL_HEARTBEAT_MS) return;
    this.palKey = key; this.palAt = now;
    // The room (`kin`) takes the summons' Shared Bones with them (their bites land through it there).
    void this.options.onCoopPals?.({ area: this.peerArea(), pals, ...(g > 0 ? { g } : {}) });
  }
  /** Another Keeper's companion, with the painter its own owner uses. */
  private drawPal(p: CoopPal, x: number, y: number, moving: boolean): void {
    const c = this.ctx, time = this.time + (p.i.charCodeAt(0) % 5) * .3;
    if (p.k === 'pet') {
      if (!p.t) return;
      const body = { id: p.t, x, y, face: p.f, t: time, doing: p.a ? 'fight' : 'follow', moving, carried: null, feel: null, feelT: 0, hopT: 0, hurtT: 0, cd: 0 } as unknown as PetBody;
      this.drawPet(body);
    } else if (p.k === 'beast' || p.k === 'stampede') drawBeast(c, { x, y, face: p.f, age: 1, kind: p.k === 'stampede' ? 'stampede' : 'called' }, time, this.still);
    else if (p.k === 'skel') this.drawRaised({ x, y, face: p.f, t: time + 1, life: Infinity, hit: 0, hp: p.h ?? 1, maxHp: p.m ?? 1 } as unknown as Minion);
    else if (p.k === 'wisp') drawLampState(c, { ward: 0, lastLight: 0, wisps: [{ x, y }], mobs: [] }, { x, y }, time, this.still);
    else if (p.k === 'beacon') drawBeacon(c, { x, y, t: 1 }, time, this.still);
    else if (p.k === 'glim') {
      const gx = Math.round(x), gy = Math.round(y);
      c.globalCompositeOperation = 'lighter';
      glowSquare(c, gx, gy, 7, { core: '#fff2c4', body: '#ffd98a', edge: '#c88a2a' }, .32);
      c.globalCompositeOperation = 'source-over';
      const fl = this.still ? 'mid' : GLIM_FLAP[Math.floor(time * 8) % 4];
      if (this.hdFigures()) { const g2 = hdGlim(fl, 'calm'); c.drawImage(g2.img, 0, 0, g2.img.width, g2.img.height, gx - g2.ax / 2, gy + 5 - g2.ay / 2, g2.img.width / 2, g2.img.height / 2); }
      else { const sprite = glimFrame(fl, 'calm'); if (sprite) c.drawImage(sprite, gx - Math.floor((GLIM_W + 2) / 2), gy - Math.floor((GLIM_H + 2) / 2)); }
    }
  }
  /** The other Keepers' companions drawn now (the e2e reads it): the party's whole list, everyone else's pet and Glim. */
  palsShown(): { owner: string; k: string; t: string; x: number; y: number; h?: number }[] {
    const now = performance.now(), drawn = new Set(this.peers.drawn.map(p => p.id)), out: { owner: string; k: string; t: string; x: number; y: number; h?: number }[] = [];
    for (const s of this.palBook.shown(now)) if (drawn.has(s.owner)) out.push({ owner: s.owner, k: s.pal.k, t: s.pal.t ?? '', x: Math.round(s.x), y: Math.round(s.y), ...(s.pal.h !== undefined ? { h: s.pal.h } : {}) });
    for (const p of this.peers.drawn) {
      if (this.palBook.fresh(p.id, now)) continue;
      for (const q of decodePresencePals(this.peers.palsOf(p.id))) out.push({ owner: p.id, k: q.k, t: q.t, x: Math.round(p.x + q.dx), y: Math.round(p.y + q.dy) });
    }
    return out;
  }
  /** Protocol 4: this Keeper's part in its area ('solo', 'host' or 'member'). */
  get coopRoleNow(): CoopRole { return this.coop.role; }
  /** The role changed: a member's own creatures and its Seam Eater are gone (the host's stand in for them). */
  private coopRole(role: CoopRole, was: CoopRole = 'solo'): void {
    if (role === 'member') this.seam = null;
    // Becoming a member sweeps this screen's creatures (td-coop become): a Row-Walker swept, not felled, rises again at once.
    if (!this.mobs.mobs.some(m => m.key === WALKER_KEY)) { this.walkerUp = false; this.walkerT = 0; }
    // The room never took this floor after all (td-coop gave up waiting): its own creatures, as before the room.
    if (role === 'solo' && was === 'member' && this.level !== this.world && !this.mobs.mobs.length && !this.coop.roomRuns(this.peerArea())) {
      this.mobs.addSpawns(this.level.spawnsIn(-1e6, -1e6, 1e6, 1e6));
    }
    // The room's ground belongs to the area it was sent for: walking elsewhere leaves it behind.
    if (this.roomArea && this.roomArea !== this.peerArea()) this.clearRoomGround();
    if (role !== this.coopRoleSeen) { this.coopRoleSeen = role; this.canvas.setAttribute('data-coop-role', role); }
  }
  /** The local Keeper is waving. */
  get selfWaving(): boolean { return this.peers.waving('', this.time); }
  setHearths(s: { lit: readonly string[]; wake: string | null; blessings: number }): void {
    this.hearthLit = new Set(s.lit); this.hearthWake = s.wake; this.hearthBlessed = Math.max(0, Math.min(5, s.blessings));
    this.markHearth();
  }
  /** The corpse run's purse: it lies only where it fell (`td:<continent>|<level>`). */
  setFallenPurse(p: { area: string; x: number; y: number; gold: number } | null): void {
    this.purse = p ? { area: p.area, x: p.x, y: p.y, gold: p.gold } : null;
    this.markHearth();
  }
  /** The purse, when it lies on this continent and level. */
  private purseHere(): { x: number; y: number; gold: number } | null {
    const p = this.purse;
    if (!p) return null;
    return p.area === `td:${this.world.continent}|${this.level === this.world ? 'surface' : this.level.id}` ? p : null;
  }
  /** The Keeper's hand on a hearth: it takes the flame (a burst of embers) and becomes the wake point. */
  private lightHearth(id: string): void {
    const h = this.hearths.find(x => x.id === id);
    if (!h) return;
    const first = !this.hearthLit.has(id);
    this.hearthLit.add(id); this.hearthWake = id;
    this.glimBurst(h.x, h.y - 10, first ? 14 : 6);
    if (first) this.glimMood('happy', 3);
    this.options.onHearth?.({ id, town: h.town, capital: h.capital });
    this.markHearth();
  }
  /** The wake: dark, then (at the darkest) the Keeper is moved to the hearth, then warmth back. Nothing moves meanwhile. */
  private stepWaking(dt: number): void {
    const w = this.waking!;
    w.t += dt;
    const out = this.still ? .25 : .6, back = this.still ? .8 : 1.6;
    if (!w.moved && w.t >= out + .2) { w.moved = true; this.wakeAtHearth(); this.markHearth(); }
    if (w.t >= out + .2 + back) { this.waking = null; this.markHearth(); }
    this.stateTimer -= dt;
    if (this.stateTimer <= 0) { this.stateTimer = .1; if (!this.catchingUp) this.report(); }
  }
  /** The veil's darkness and warmth now (0–1 each). */
  private wakeVeil(): { dark: number; warm: number } {
    const w = this.waking;
    if (!w) return { dark: 0, warm: 0 };
    const out = this.still ? .25 : .6, back = this.still ? .8 : 1.6;
    if (!w.moved) return { dark: Math.min(1, w.t / out), warm: 0 };
    const k = Math.max(0, Math.min(1, (w.t - out - .2) / back));
    return { dark: 1 - k, warm: (1 - k) * .9 };
  }
  /** Stand the Keeper at the wake hearth (any continent), or the square when none is lit. Life and mana come back whole. */
  private wakeAtHearth(): void {
    const id = this.hearthWake, cont = id ? hearthContinent(id) : null;
    let woke: TdHearth | null = null;
    if (id && cont && CONTINENTS[cont]) {
      let world = this.continents.get(cont);
      if (!world) { world = new TdWorld(CONTINENTS[cont]); this.continents.set(cont, world); }
      const h = hearthsOf(world).find(x => x.id === id);
      // Beside the fire, not in front of it: the Keeper wakes where the flame is in view.
      if (h && this.restoreWhereabouts({ continent: cont, level: 'surface', x: h.x + 18, y: h.y + 14 })) woke = h;
    }
    if (!woke) { this.enter(this.world, ''); this.player.x = this.map.spawn.x; this.player.y = this.map.spawn.y; }
    this.hp = this.maxHp; this.mobs.mana = this.mobs.maxMana; this.mobs.target = null;
    // Protocol 10: back on its feet at the hearth, whole — the room is told (it held the Keeper down until now).
    if (this.life) { this.wakeQ = this.life.claim('wake', this.maxHp); this.lifeMark = this.hp; this.lifeBiteLocal = 0; this.lifeHurt = 0; this.roomDown = false; }
    this.player.dir = 'down';
    this.placeCompanions();
    this.options.onWoke?.({ hearth: woke?.id ?? null, town: woke?.town ?? this.world.def.townName });
  }
  /** Each frame: the purse walked over comes home. */
  private updateHearth(): void {
    const pu = this.purseHere();
    if (pu && Math.hypot(pu.x - this.player.x, pu.y - this.player.y) < 14) {
      this.purse = null;
      this.glimBurst(pu.x, pu.y - 6, 8);
      this.options.onPurse?.();
    }
    this.markHearth();
  }
  /** The hearth's state on the canvas, for tests and tools (written only when it changes). */
  private markHearth(): void {
    const pu = this.purseHere(), near = this.nearby?.station.id ?? '';
    const waking = this.waking ? (this.waking.moved ? 'in' : 'out') : '';
    const key = `${this.hearthWake ?? ''}|${this.hearthLit.size}|${pu ? 'here' : this.purse ? 'away' : ''}|${waking}|${near.startsWith('hearth:') || near.startsWith('shrine:') ? near : ''}|${this.hearthBlessed}`;
    if (key === this.hearthSeen) return;
    this.hearthSeen = key;
    const [wake, lit, purse, wk, nearby, blessed] = key.split('|');
    this.canvas.setAttribute('data-hearth-wake', wake);
    this.canvas.setAttribute('data-hearths-lit', lit);
    this.canvas.setAttribute('data-fallen-purse', purse);
    this.canvas.setAttribute('data-waking', wk);
    this.canvas.setAttribute('data-hearth-near', nearby);
    this.canvas.setAttribute('data-blessings', blessed);
  }
  /** Test hook only (`__tdWaygate.field`): stand on open surface ground clear of every settlement, nearest first. */
  private fxField(tiles: number): { x: number; y: number } | null {
    if (this.level !== this.world) this.enter(this.world, '');
    const c0 = Math.floor(this.player.x / TILE), r0 = Math.floor(this.player.y / TILE);
    for (let ring = 1; ring < 120; ring++) for (let dr = -ring; dr <= ring; dr++) for (let dc = -ring; dc <= ring; dc++) {
      if (Math.max(Math.abs(dc), Math.abs(dr)) !== ring) continue;
      const c = c0 + dc, r = r0 + dr;
      let clear = this.world.walkable(c, r) && this.world.walkable(c, r + 1) && this.world.walkable(c, r + 2);
      for (let k = -tiles; clear && k <= tiles; k += 2) for (let j = -tiles; clear && j <= tiles; j += 2) if (this.world.inSettlement(c + k, r + j)) clear = false;
      if (!clear) continue;
      this.player.x = c * TILE + TILE / 2; this.player.y = r * TILE + TILE - 2; this.path = [];
      this.placeCompanions();
      return { x: this.player.x, y: this.player.y };
    }
    return null;
  }
  /** Test hook only (`?fxfall=1`): stand in front of the nearest hearth (or its shrine) on this continent. */
  private fxStandAt(what: 'hearth' | 'shrine'): string | null {
    if (this.level !== this.world) this.enter(this.world, '');
    let best: { id: string; x: number; y: number } | null = null, bd = Infinity;
    for (const h of this.hearths) {
      const spot = what === 'shrine' ? h.shrine : { id: h.id, x: h.x, y: h.y };
      if (!spot) continue;
      const d = Math.hypot(spot.x - this.player.x, spot.y - this.player.y);
      if (d < bd) { bd = d; best = spot; }
    }
    if (!best) return null;
    const at = standNear(this.level, best.x + 18, best.y + 14);
    this.player.x = at.x; this.player.y = at.y; this.player.dir = 'up'; this.path = [];
    this.placeCompanions();
    return best.id;
  }

  // ── The mystery layer (td-dark.ts, td-dark-layer.ts) ─────────────────────

  /** The player's cap on the Hush (Menu → Sound: "The Hush"). */
  setHushCap(cap: string): void { if ((HUSH_CAPS as readonly string[]).includes(cap)) this.darkLayer.setCap(cap as HushCap); }
  /** The whispers, in the player's language (the host's i18n): the lines and the one that names the Keeper. */
  setDarkWords(w: { whispers: readonly string[]; name: string }): void { this.darkLayer.setWords(w); }
  /** The Hush for the HUD: awake or not, its level (0–100, never shown as a number), band, and the last omen. */
  get hushView(): { on: boolean; level: number; band: number; omen: { kind: string; seq: number } | null } {
    const on = this.darkLayer.awake({ keeperLevel: this.mobs.keeperLevel, continent: this.land });
    return { on, level: Math.round(this.darkLayer.hush), band: on ? this.darkLayer.band : 0, omen: this.darkLayer.omen };
  }
  /** Where the Lanternwright's lantern hangs (the head of the lamp-staff): right of him facing down, left facing up. */
  private lanternAt(): { x: number; y: number } {
    const p = this.player, dx = p.dir === 'down' ? 9 : p.dir === 'up' ? -9 : p.face * 6;
    return { x: p.x + dx, y: p.y - 32 };
  }
  private ownLight(): LightSpot {
    // S6: a pack's Lightless, the affix, the Gloam Witch's True Light cut it (never below a third of the lamp).
    const r = KEEPER_LIGHT + this.mobs.lightBonus * TILE;
    return { x: this.player.x, y: this.player.y - 18, r: Math.max(KEEPER_LIGHT * .35, r - this.mobs.lightCut * TILE) };
  }
  private glimLight(): LightSpot | null {
    if (!this.glim.shown) return null;
    return { x: this.glim.x, y: this.glim.y, r: (this.level.dark ? (this.glimLamp() ? GLIM_TD.lampLight : GLIM_TD.light) : GLIM_OPEN_LIGHT) + this.mobs.lightBonus * TILE };
  }
  /** The fixed lights the dark-born and the Hush read: lamp sprites in view and lit hearths. */
  private fixedLights(): LightSpot[] {
    const out: LightSpot[] = [];
    for (const o of this.visible) for (const l of o.sprite().lights ?? []) out.push({ x: o.x + l.x, y: o.y + l.y, r: l.r * 2 });
    if (this.level === this.world) for (const h of this.hearths) if (this.hearthLit.has(h.id)) out.push({ x: h.x, y: h.y - 8, r: 90 });
    // The Lanternwright's: a Beacon on its pole, a disc of Dawn at Noon.
    for (const b of this.mobs.beacons) out.push({ x: b.x, y: b.y - 30, r: BEACON_LIGHT });
    for (const d of this.mobs.dawns) out.push({ x: d.x, y: d.y, r: d.r * 1.4 });
    // Every campfire is a small hearth (canon §6.5): the dark-born keep back from its light.
    out.push(...this.gather.lights());
    // S8: a strike's flash, a moment (the dark-born step back from it as from any light); the night events' lamps and kiln.
    if (this.level === this.world) {
      if (this.strikeLight) out.push({ x: this.strikeLight.x, y: this.strikeLight.y, r: 80 * this.strikeLight.t });
      this.nightEvents.lights(out);
    }
    return out;
  }
  private darkFrame(dt: number): DarkFrame {
    const surface = this.level === this.world, k = this.player, pb = this.pet;
    const tc = Math.floor(k.x / TILE), tr = Math.floor((k.y - 1) / TILE);
    return {
      dt, time: this.time, still: this.still, levelId: this.level.id, dark: this.level.dark, continent: this.world.continent, surface,
      phase: this.skyPhase, safe: surface ? this.world.safeAt(tc, tr) : !this.level.dark,
      // A lit hearth near, or the Lanternwright's own Hearth Circle round him: the Hush cannot rise there.
      hearth: (surface && this.hearths.some(h => this.hearthLit.has(h.id) && Math.hypot(h.x - k.x, h.y - k.y) < 90)) || this.mobs.inHearth || !!this.gather.fireNear(k.x, k.y, FIRE_WARM),
      keeper: { x: k.x, y: k.y, moving: k.moving }, keeperLevel: this.mobs.keeperLevel,
      own: this.ownLight(), glim: this.glimLight(),
      pet: pb && tdPetJob(pb.id, 'follow') === 'light' ? { x: pb.x, y: pb.y - 8, r: TD_PET.light } : null,
      fixed: this.fixedLights(), raised: this.mobs.lightBonus, trail: this.trail,
      walkable: (c, r) => this.level.walkable(c, r),
      hushMult: this.mobs.hushMult,
    };
  }
  /** Each frame: seed the level's shy chests and the continent's notes once, step the layer, open or close the roads. */
  private updateDark(dt: number): void {
    const lv = this.level;
    if (!this.darkSeeded.has(lv) && lv instanceof HandLevel) {
      this.darkSeeded.add(lv);
      for (const ch of this.darkLayer.chestsOn(lv.id)) lv.stalls.push({ station: { id: `shade:${ch.id}`, x: 0, label: 'SOMETHING SHY', kind: 'resource', blurb: 'A chest that is only there in the dark.' }, x: ch.c * TILE + TILE / 2, y: ch.r * TILE + TILE - 6 });
    }
    if (!this.darkSeeded.has(this.world)) {
      this.darkSeeded.add(this.world);
      for (const n of NIGHTROADS) if (n.continent === this.world.continent) this.world.addStall({ station: { id: `nightnote:${n.id}`, x: 0, label: 'A WET PAGE', kind: 'resource', blurb: 'Someone left a page out here, under a stone.' }, x: n.note[0] * TILE + TILE / 2, y: n.note[1] * TILE + TILE - 6 });
    }
    const f = this.darkFrame(dt);
    this.darkLayer.update(f);
    // Dawn at Noon unveils what stands in the dark inside it: the shapes caught in the daylight leave.
    for (const d of this.mobs.dawns) for (const sh of this.darkLayer.shapes) if (Math.hypot(sh.x - d.x, sh.y - d.y) <= d.r * 1.4) sh.state = 'gone';
    // A Nightroad is walkable while it is there (night, an eclipse, or the Keeper still on it).
    this.world.nightOpen = this.darkLayer.roadsOpen(this.world.continent, this.skyPhase, this.player.x, this.player.y);
    // The dark pays (the Hush's boon): read by the kill (XP) and the loot roll (Magic Find).
    this.mobs.darkBoon = this.darkLayer.awake(f) ? this.darkLayer.boon : { mf: 0, xp: 1 };
    this.markDark();
  }
  /** A shy chest: in the dark it gives what it holds (once a session); in light it is not there to open. */
  private openShade(id: string): void {
    const ch = SHADE_CHESTS.find(x => x.id === id);
    if (!ch || this.level.id !== ch.level || this.darkLayer.isOpened(id)) return;
    if (!this.darkLayer.chestShown(ch, this.darkFrame(0))) { this.say(this.mobs.lamp && !this.mobs.shuttered ? 'dark.chest.shutter' : 'dark.chest.lit'); return; }
    this.darkLayer.markOpened(id);
    const x = ch.c * TILE + TILE / 2, y = ch.r * TILE + TILE;
    // What the floor's own creatures carry: its first spawn names the drop table and the level.
    const first = this.level.spawnsIn(-1e6, -1e6, 1e6, 1e6)[0], type = first?.type ?? 'ash-wolf', def = MOBS[type] ?? MOBS['ash-wolf'];
    // …at the floor's own level (td-zones.ts), not the kind's.
    const lootLevel = first?.level ?? def.level;
    const key = `shade:${id}:${Date.now().toString(36)}`;
    const roll = (k: string) => { try { return this.options.rollLoot?.({ creature: def.id, level: lootLevel, rank: 'champion', killKey: k, mf: this.mobs.darkBoon.mf }) ?? []; } catch { return []; } };
    let n = 0;
    const rows: LootRow[] = guaranteeMagic(floorEliteRows(roll(key), 'champion'), () => roll(`${key}:x${n++}`)).slice(0, 2);
    // The Lamplighter's Things (set-items.ts): each shy chest holds a piece of the set, as well as what is above.
    const piece = chestSetPiece(id, (() => { let h = 0; for (const c of key) h = (h * 31 + c.charCodeAt(0)) >>> 0; return () => (h = (h * 1664525 + 1013904223) >>> 0) / 4294967296; })());
    if (piece) rows.push({ kind: 'item', definitionId: piece.id, rarity: piece.rarity, label: piece.name, unique: true, level: def.level });
    let gold = 0;
    for (let i = 0; i < CHEST_GOLD_PILES; i++) gold += goldDropFor(def);
    this.mobs.drops.push({ id: `${key}:c`, x: x - 10, y: y + 8, coins: gold, qty: 0, label: `${gold} Gold`, color: GOLD_RAMP[0], age: 0 });
    rows.forEach((row, i) => {
      const at = { x: x + 4 + i * 10, y: y + 10 };
      if (row.kind === 'item') this.mobs.drops.push({ id: `${key}:g${i}`, ...at, coins: 0, qty: 0, item: { definitionId: row.definitionId, rarity: row.rarity, unique: !!row.unique, level: row.level ?? def.level }, rarity: row.rarity, label: row.label, color: '#5aa8ff', age: 0 });
      else this.mobs.drops.push({ id: `${key}:r${i}`, ...at, coins: 0, qty: 0, rune: row.rune, rarity: row.rarity, label: row.label, color: '#5aa8ff', age: 0 });
    });
    this.glimBurst(x, y - 8, 10);
    this.say('dark.chest.open');
  }
  /** A Nightroad's note: its words on the message line; reading in the dark leans the Hush a little closer. */
  private readNightNote(id: string): void {
    if (!NIGHTROADS.some(n => n.id === id)) return;
    this.say(`dark.note.${id}`);
    this.messageAge = -6;
    this.darkLayer.hush = Math.min(100, this.darkLayer.hush + (this.darkLayer.awake({ keeperLevel: this.mobs.keeperLevel, continent: this.land }) ? 3 : 0));
  }
  // ── The Sexton's Count (shared/sexton; td-sexton.ts) ────────────────────────────────────────────────────────

  /** The chain's step and facts, from the host (null: none yet). The vault's door opens from the facts. */
  setSextonCount(s: { step: string; facts: readonly string[] } | null): void {
    this.sexton = { step: s?.step ?? 'offer', facts: new Set(s?.facts ?? []) };
  }
  /** The sky's phase as the rules read it (a pinned `?hour=` stands for its own). */
  private get phaseNow(): SkyPhase { return this.pinned !== null ? phaseOfHour(this.pinned) : this.skyPhase; }
  /** Each frame: stand the stones and the page once on Ember Isle, open the vault's door, raise the Row-Walker. */
  private updateSexton(dt: number): void {
    const onIsle = this.world.continent === SEXTON_CONTINENT;
    if (onIsle && !this.sextonSeeded.has(this.world)) {
      this.sextonSeeded.add(this.world);
      for (const st of SEXTON_STONES) this.world.addStall({ station: { id: `sexton:stone:${st.n}`, x: 0, label: 'A CHALK-MARKED STONE', kind: 'resource', blurb: 'Sexton Wren marks the graves he counts in chalk.' }, ...stallSpot(st.c, st.r) });
      this.world.addStall({ station: { id: 'sexton:page', x: 0, label: 'A LEDGER PAGE', kind: 'resource', blurb: 'A torn page. It is only there in the dark.' }, x: SEXTON_PAGE.c * TILE + TILE / 2, y: SEXTON_PAGE.r * TILE + TILE - 6 });
    }
    const lv = this.level;
    if (lv instanceof HandLevel && lv.id === SEXTON_VAULT && this.sexton.facts.has('door')) lv.open(BARROW_DOOR_ID);
    // The one who walks the rows: a named Bone Walker rises at the plot while the key is to be taken (and the Keeper near).
    // It rests a while after it falls (or wanders off); a new level (enter) forgets that.
    const up = this.mobs.mobs.some(m => m.key === WALKER_KEY);
    if (this.walkerUp && !up) this.walkerT = WALKER.again;
    this.walkerUp = up;
    this.walkerT = Math.max(0, this.walkerT - dt);
    if (onIsle && lv === this.world && this.sexton.step === 'key' && this.walkerT <= 0 && !up && MOBS['bone-walker']) {
      const x = WALKER_AT.c * TILE + TILE / 2, y = WALKER_AT.r * TILE + TILE;
      if (Math.hypot(this.player.x - x, this.player.y - y) < WALKER.reach * TILE) {
        // Personal (phased): this Keeper's own foe, simulated here even when the room runs the island's creatures —
        // the room cannot see the chain's step, and a local creature it never sent stood frozen and unhittable on a
        // member (the "key never drops" report). Each Keeper on the step raises their own Hollis Vane.
        for (const m of this.mobs.spawnPack(WALKER_KEY, MOBS['bone-walker'], x, y, makePack('unique', ['extra-strong'], WALKER.name, 1))) m.personal = true;
        this.walkerUp = true;
      }
    }
    // The chain's e2e: once walked anywhere by the hook, every creature stays calm and the Keeper whole (pictures hold).
    if (this.fxSextonCalm) {
      for (const m of this.mobs.mobs) if (m.def.sight > 0) { m.def = { ...m.def, sight: 0 }; m.wait = 1e9; }
      this.hp = this.maxHp;
    }
    this.markSexton();
  }
  /** A chain place used (E, a tap): the host records what the chain allows. */
  private useSexton(what: string): void {
    if (what.startsWith('stone:')) { const n = Number(what.slice(6)); if (n === 1 || n === 2 || n === 3) this.options.onSexton?.({ kind: 'stone', n }); }
    else if (what === 'page') { const ph = this.phaseNow; this.options.onSexton?.({ kind: 'page', dark: ph === 'night' || ph === 'eclipse' }); }
    else if (what === 'door' || what === 'grave') this.options.onSexton?.({ kind: what });
  }
  /** The chain on the canvas, for tests and tools: "step|level|door open|Row-Walker up|page shown". */
  private markSexton(): void {
    const lv = this.level, door = lv instanceof HandLevel && lv.id === SEXTON_VAULT && lv.opened.has(BARROW_DOOR_ID) ? 1 : 0;
    const key = `${this.sexton.step}|${lv.id}|${door}|${this.mobs.mobs.some(m => m.key === WALKER_KEY) ? 1 : 0}|${pageShown(this.sexton.step, this.phaseNow) ? 1 : 0}`;
    if (key === this.sextonSeen) return;
    this.sextonSeen = key;
    this.canvas.setAttribute('data-sexton', key);
  }
  /** Test hook only: stand the Keeper at a place of the chain, the creatures round it calm (they never notice him). */
  private fxToSexton(where: string): string | null {
    const isle = (c: number, r: number, dy = 2) => this.restoreWhereabouts({ continent: SEXTON_CONTINENT, level: 'surface', x: c * TILE + TILE / 2, y: (r + 1) * TILE + dy });
    let ok = false;
    const stone = /^stone-([123])$/.exec(where);
    if (stone) { const st = SEXTON_STONES[Number(stone[1]) - 1]; ok = isle(st.c, st.r + 1); this.player.dir = 'up'; }
    else if (where === 'barrow') ok = isle(WALKER_AT.c - 2, WALKER_AT.r + 2);
    else if (where === 'square') ok = this.restoreWhereabouts({ continent: SEXTON_CONTINENT, level: 'surface', x: this.continents.get(SEXTON_CONTINENT)?.spawn.x ?? this.map.spawn.x, y: this.continents.get(SEXTON_CONTINENT)?.spawn.y ?? this.map.spawn.y });
    // Beside the page (east of it, toward the road), so it shows in the picture.
    else if (where === 'page') { ok = isle(SEXTON_PAGE.c + 1, SEXTON_PAGE.r, -2); this.player.face = -1; this.player.dir = 'side'; }
    else if (where === 'door' || where === 'grave' || where === 'vault') {
      const t = where === 'door' ? VAULT_KEYHOLE : where === 'grave' ? { c: VAULT_GRAVE.c, r: VAULT_GRAVE.r + 1 } : { c: VAULT_KEYHOLE.c, r: VAULT_KEYHOLE.r + 3 };
      ok = this.restoreWhereabouts({ continent: SEXTON_CONTINENT, level: SEXTON_VAULT, x: t.c * TILE + TILE / 2, y: t.r * TILE + TILE - 2 });
      this.player.dir = where === 'door' ? 'down' : 'up';
    }
    if (!ok) return null;
    this.path = []; this.mobs.target = null; this.fxSextonCalm = true;
    for (const m of this.mobs.mobs) { m.def = { ...m.def, sight: 0 }; m.wait = 1e9; }
    this.placeCompanions();
    return where;
  }
  /** Test hook only: fell the Row-Walker or the Uncounted at once (the kill goes through the real path: onKill, loot). */
  private fxSmite(what: 'walker' | 'uncounted'): boolean {
    const m = this.mobs.mobs.find(x => what === 'walker' ? x.key === WALKER_KEY : x.def.id === 'the-uncounted');
    if (!m) return false;
    this.mobs.smite(m);
    return true;
  }

  /** The layer's state on the canvas, for tests and tools (written only when it changes). */
  private markDark(): void {
    const v = this.hushView, open = this.world.nightOpen ? 1 : 0;
    const chests = this.darkLayer.chestsOn(this.level.id).map(ch => `${ch.id}:${this.darkLayer.isOpened(ch.id) ? 'open' : this.darkLayer.chestShown(ch, this.darkFrame(0)) ? 'shown' : 'hid'}`).join(',');
    const key = `${v.on ? 1 : 0}|${hushBand(v.level)}|${this.darkLayer.shapes.length}|${this.darkLayer.prints.length > 0 ? 1 : 0}|${open}|${chests}`;
    if (key === this.darkSeen) return;
    this.darkSeen = key;
    const [on, band, shapes, prints, roads, ch] = key.split('|');
    this.canvas.setAttribute('data-hush-on', on);
    this.canvas.setAttribute('data-hush-band', band);
    this.canvas.setAttribute('data-shapes', shapes);
    this.canvas.setAttribute('data-prints', prints);
    this.canvas.setAttribute('data-nightroads', roads);
    this.canvas.setAttribute('data-shade-chests', ch);
  }
  private darkState(): Record<string, unknown> {
    const tc = Math.floor(this.player.x / TILE), tr = Math.floor((this.player.y - 1) / TILE);
    const row = (r: number) => Array.from({ length: 17 }, (_, i) => this.level.walkable(tc - 12 + i, r) ? (this.level.ground(tc - 12 + i, r) === 'water' ? '=' : '.') : this.level.ground(tc - 12 + i, r) === 'water' ? '~' : '#').join('');
    return { tile: [tc, tr], near: [row(tr - 1), row(tr), row(tr + 1)], hush: Math.round(this.darkLayer.hush), band: this.darkLayer.band, shapes: this.darkLayer.shapes.map(s => ({ x: Math.round(s.x), y: Math.round(s.y), state: s.state })), prints: this.darkLayer.prints.length, roadsOpen: this.world.nightOpen, level: this.level.id, x: Math.round(this.player.x), y: Math.round(this.player.y), boon: this.mobs.darkBoon };
  }
  /** Test hook only: two shapes at the edge of the light, east and west, held for a photograph, and a spell of prints. */
  private layDarkShowcase(): void {
    this.darkLayer.hold = true;
    this.darkLayer.shapes = []; this.darkLayer.prints = [];
    const f = this.darkFrame(0), lights: LightSpot[] = [f.own, ...f.fixed, ...(f.glim ? [f.glim] : [])];
    for (const a of [0, Math.PI]) { const s = this.darkLayer.placeShape(f, lights, false, a); if (s) { s.alpha = .78; s.life = 1e9; this.darkLayer.shapes.push(s); } }
    // A trail of prints on open floor, just past the light, leading away (the first way that is all floor).
    const reach = Math.max(f.own.r, f.glim?.r ?? 0) * .72 + 24;
    let best: { x: number; y: number }[] = [];
    for (let k = 0; k < 16; k++) {
      const ang = k * Math.PI / 8;
      const pts = Array.from({ length: 6 }, (_, i) => ({ x: this.player.x + Math.cos(ang) * (reach + i * 10), y: this.player.y + Math.sin(ang) * (reach + i * 10) }))
        .filter(p => this.level.walkable(Math.floor(p.x / TILE), Math.floor((p.y - 1) / TILE)));
      if (pts.length > best.length) best = pts;
    }
    best.forEach((p, i) => this.darkLayer.prints.push({ x: p.x, y: p.y, age: i * .4, left: i % 2 === 0 }));
  }
  /** Test hook only: into a shy chest's level, standing beside it. */
  private fxToChest(id?: string): string | null {
    const ch = SHADE_CHESTS.find(x => x.id === (id ?? 'galleries')) ?? SHADE_CHESTS[0];
    this.enter(this.handLevel(ch.level), '');
    // The floor's creatures stand calm for the photograph (they never notice the Keeper).
    for (const m of this.mobs.mobs) { m.def = { ...m.def, sight: 0 }; m.wait = 1e9; }
    this.mobs.target = null;
    const at = standNear(this.level, ch.c * TILE + TILE / 2 + 18, ch.r * TILE + TILE + 4);
    this.player.x = at.x; this.player.y = at.y; this.player.dir = 'up'; this.path = [];
    this.placeCompanions();
    return ch.id;
  }
  /** Test hook only: on the surface of the road's continent, at the shore end of a Nightroad. */
  private fxToRoad(id?: string, where: 'shore' | 'nook' = 'shore'): string | null {
    const n = NIGHTROADS.find(x => x.id === (id ?? 'ashwater')) ?? NIGHTROADS[0];
    const [c, r] = n.road[0], dc = Math.sign(n.road[0][0] - n.road[n.road.length - 1][0]);
    const at = where === 'nook' ? { x: (n.note[0] + (dc > 0 ? 1 : -1)) * TILE + TILE / 2, y: (n.note[1] + 1) * TILE + 2 } : { x: (c + dc * 2) * TILE + TILE / 2, y: (r + 1) * TILE + 2 };
    if (!this.restoreWhereabouts({ continent: n.continent, level: 'surface', ...at })) return null;
    this.player.dir = 'side'; this.player.face = dc > 0 ? -1 : 1; this.path = [];
    this.placeCompanions();
    return n.id;
  }

  // ── The companions: the pet and Glim (td-pets.ts; the side view's API, so the play view's wiring just works) ──

  /** The pet following the Keeper, or null (none, or it rests at home). */
  setPet(pet: { id: string; name: string; hat: boolean; ability: PetAbility; role?: PetRole; move?: PetMove; second?: PetSecond | null; level?: number; command?: PetCommand } | null): void {
    // No pet: none follows — but a Thornstrider's spirit beast stays (it is his, not the pet card's).
    if (!pet) { if (this.pet?.spirit) return; if (this.pet) this.dropCarried(this.pet); this.pet = null; return; }
    const roles = petRole(pet.id);
    let b = this.pet && this.pet.id === pet.id ? this.pet : null;
    if (!b) {
      if (this.pet) this.dropCarried(this.pet);
      b = this.newPetBody(pet.id);
      this.pet = b;
      this.petBeside(b);
    }
    b.role = pet.role ?? roles?.role ?? 'combat';
    b.move = pet.move ?? roles?.move ?? 'bite';
    b.level = Math.max(1, pet.level ?? 1);
    b.command = pet.command ?? 'follow';
  }
  private newPetBody(id: string): PetBody {
    return {
      id, role: 'combat', move: 'bite', level: 1, command: 'follow', x: this.player.x, y: this.player.y, face: this.player.face, t: Math.random() * 3,
      doing: 'follow', moving: false, carried: null, goal: null, goalT: 0, skip: new Set(), cd: 0, nips: 0, stamina: PET_ACT.stamina, restT: 0, mendCd: 0, mendT: 0,
      feel: null, feelT: 0, hopT: 0, stuckT: 0, hurtT: 0, idleT: 0, lookT: 2, way: null, wayT: 0, hits: 0, gathers: 0, heals: 0,
    };
  }
  /**
   * The Thornstrider's beast (td-thorn.ts): with no pet following, a spirit beast of the wild stands in at his side — it
   * fights, nothing of it is booked to the pet card — and it goes back to the green when a real pet comes (or the class
   * is not his). Its level grows with the Keeper's.
   */
  private spiritBeast(): void {
    const thorn = this.mobs.thorn;
    // A moment's grace first: the host hands in the pet that follows just after the world comes up.
    if (thorn && !this.pet && this.time > 1.5) {
      const b = this.newPetBody(SPIRIT_BEAST);
      b.spirit = true; b.command = 'fight';
      this.pet = b;
      this.petBeside(b);
      this.mobs.effects.push({ kind: 'wild-call', x: b.x, y: b.y, age: 0, life: .7, dir: 1 });
      if (!this.spiritSaid) { this.spiritSaid = true; this.say('thorn.spirit'); }
    } else if (!thorn && this.pet?.spirit) this.pet = null;
    if (this.pet?.spirit) this.pet.level = spiritLevel(this.mobs.keeperLevel);
  }
  private spiritSaid = false;
  /** The Command count last seen: a new Command rouses a tired beast. */
  private commandSeen = 0;
  /** A pet's deed for the pet card (its XP, its lines) — never the spirit beast's. */
  private bookPet(b: PetBody, ev: Parameters<NonNullable<EngineOptions['onPet']>>[0]): void { if (!b.spirit) this.options.onPet?.(ev); }
  /** A feeling for the pet: a meal or a pat (a hop), love (hearts), its trick (a spin), a start. */
  petFeel(kind: 'happy' | 'love' | 'trick' | 'alert'): void {
    const b = this.pet;
    if (!b) return;
    b.feel = kind; b.feelT = kind === 'trick' ? 1 : 1.2; b.hopT = .4; b.idleT = 0;
  }
  /**
   * The loot & combat rules (shared/loot): the filter (a pet fetches the gear it shows), the worn aura the Loot sheet
   * runs (td-mobs setItemAura: what its card says, in this fight) and the difficulty tier (shared/loot/difficulty.model):
   * creatures rise with the tier's life and blow (td-mobs setTier), and its resist penalty comes off the Keeper's worn
   * resists before the cap (setKeeperBuild → fightStats). The armour runes' resists reach the fight through the worn
   * totals (side-scroller gearCombat). See docs/design/loot-and-combat.md §8.
   */
  private tier: DifficultyTier = 'normal';
  setCombatRules(rules: { filter: LootFilter; aura?: { id: AuraId; level: number } | null; tier?: DifficultyTier } | null): void {
    this.lootFilter = rules?.filter ?? 'all';
    this.mobs.setItemAura(rules?.aura ?? null);
    const tier = rules?.tier && DIFFICULTIES[rules.tier] ? rules.tier : 'normal';
    if (tier !== this.tier) { this.tier = tier; this.mobs.setTier(DIFFICULTIES[tier]); this.buildKey = ''; }
  }

  /** Glim (shown once the Keeper has met it); `arrive` flies it in from above, once. */
  setGlim(shown: boolean, arrive = false): void {
    if (shown && arrive) { this.glim.x = this.player.x - 60; this.glim.y = this.player.y - 140; }
    this.glim.shown = shown;
  }
  /** Show me: Glim flies to a place (a station by id, or a spot on this row) and back. The x it flies to, or null. */
  glimShowMe(target: { station: string } | { x: number }): number | null {
    if (!this.glim.shown) return null;
    let x: number | undefined, y = this.player.y;
    if ('station' in target) {
      let best = Infinity;
      for (const s of this.level.stalls) if (s.station.id === target.station) { const d = Math.hypot(s.x - this.player.x, s.y - this.player.y); if (d < best) { best = d; x = s.x; y = s.y; } }
    } else x = target.x;
    if (x === undefined || !Number.isFinite(x)) return null;
    this.glimPoint(x, y - 16, 2.4, true);
    return x;
  }
  setGlimBright(bright: boolean): void { this.glimBright = bright; }
  setGlimPowers(powers: { lamp: boolean; missed: boolean }): void { this.glimPowerSet = { ...powers }; }
  /** Glim's face for a while (glim-art.ts GlimMood). */
  glimMood(mood: GlimMood, seconds = 2.5): void { this.glimFeel = { mood, t: seconds }; }
  /** A level up: Glim darts to the Keeper's raised hand with a burst of sparks; the pet hops. */
  glimHighFive(): void {
    if (this.pet) this.petFeel('happy');
    if (!this.glim.shown) return;
    const x = this.player.x + this.player.face * 10, y = this.player.y - up(44);
    this.glimPoint(x, y, .7, false);
    this.glimMood('happy', 3);
    this.glimBurst(x, y, 10);
  }
  /** "Show me something": the nearest thing worth finding; Glim flies to it and a trail runs there. Null when nothing is near. */
  glimFind(point = true): { kind: 'room' | 'cabinet' | 'ore' | 'node' | 'drop'; x: number; y: number; dir: number; cells: number } | null {
    if (!this.glim.shown) return null;
    const spot = glimPointer(this.player, this.glimSpots(GLIM_TD.pointReach * 2), new Set(), GLIM_TD.pointReach * 2);
    if (!spot) return null;
    if (point) this.glimPoint(spot.x, spot.y - 14, 2.4, true);
    const kind = spot.kind === 'way' ? 'room' : spot.kind;
    return { kind, x: Math.round(spot.x), y: Math.round(spot.y), dir: Math.sign(spot.x - this.player.x) || 1, cells: Math.max(1, Math.round(Math.hypot(spot.x - this.player.x, spot.y - this.player.y) / TILE)) };
  }
  /** Nothing floats over the world in the top-down view (the HUD's Glim button is the way in). */
  glimScreen(): null { return null; }
  /** A few sparks where the host asks (catch-the-light). */
  glimSparkle(x: number, y: number): void { this.glimBurst(x, y, 6); }

  private glimMoodNow(): GlimMood { return this.glimFeel.t > 0 ? this.glimFeel.mood : glimIdle(this.stillT) === 'doze' ? 'sleepy' : 'calm'; }
  /** The lamp (the bond's power): in the dark, while the Keeper rests a moment, Glim's light opens wide. */
  private glimLamp(): boolean { return this.glimPowerSet.lamp && this.level.dark && this.stillT > 1.5; }

  /** Set the companions down beside the Keeper (arrival, a level change, a reload, a fall). */
  private placeCompanions(): void {
    this.glim.x = this.player.x - this.player.face * 14; this.glim.y = this.player.y - up(46);
    this.glimFlight = null; this.glimTrail = null;
    this.trail.length = 0;
    const b = this.pet;
    if (b) { b.carried = null; b.goal = null; b.skip.clear(); this.petBeside(b); }
  }
  /** Set the pet down at the Keeper's side (the nearest free spot to its follow spot, never in a wall). */
  private petBeside(b: PetBody): void {
    const s = followSpot(this.player), spot = standNear(this.level, s.x, s.y);
    const ok = footFree(this.level, spot.x, spot.y) && Math.hypot(spot.x - this.player.x, spot.y - this.player.y) < 48;
    b.x = ok ? spot.x : this.player.x; b.y = ok ? spot.y : this.player.y;
    b.stuckT = 0; b.way = null; b.wayT = 0; b.face = this.player.face;
  }
  /** Whatever it carries is set down where it stands. */
  private dropCarried(b: PetBody): void {
    if (b.carried && this.mobs.drops.includes(b.carried)) { b.carried.x = b.x; b.carried.y = b.y; }
    b.carried = null; b.goal = null;
  }
  private petFree(x: number, y: number): boolean { return footFree(this.level, x, y); }
  /** A straight line its feet can walk. */
  private petSees(ax: number, ay: number, bx: number, by: number): boolean {
    const n = Math.ceil(Math.hypot(bx - ax, by - ay) / 4);
    for (let i = 1; i <= n; i++) if (!this.petFree(ax + (bx - ax) * i / n, ay + (by - ay) * i / n)) return false;
    return true;
  }
  /** One step toward (tx, ty); true when there. It may cross the Keeper's own feet (his never stop on it). */
  private petStep(b: PetBody, tx: number, ty: number, speed: number, dt: number): boolean {
    const dx = tx - b.x, dy = ty - b.y, d = Math.hypot(dx, dy);
    if (d < 2) return true;
    const step = Math.min(d, speed * dt), vx = dx / d * step, vy = dy / d * step;
    let moved = false;
    if (this.petFree(b.x + vx, b.y)) { b.x += vx; moved = true; }
    if (this.petFree(b.x, b.y + vy)) { b.y += vy; moved = true; }
    b.stuckT = moved ? Math.max(0, b.stuckT - dt) : b.stuckT + dt;
    b.moving = moved;
    if (Math.abs(dx) > 1.5) b.face = dx < 0 ? -1 : 1;
    return false;
  }
  /** Walk toward a goal; when a wall stands between, by the newest of the Keeper's breadcrumbs it can see. */
  private petGo(b: PetBody, tx: number, ty: number, speed: number, dt: number): boolean {
    b.wayT -= dt;
    if (b.wayT <= 0) {
      b.wayT = .25; b.way = null;
      if (!this.petSees(b.x, b.y, tx, ty)) {
        for (let i = this.trail.length - 1; i >= 0; i--) {
          const p = this.trail[i];
          if (Math.hypot(p.x - b.x, p.y - b.y) > 3 && this.petSees(b.x, b.y, p.x, p.y)) { b.way = p; break; }
        }
      }
    }
    if (b.way) { if (this.petStep(b, b.way.x, b.way.y, speed, dt)) b.wayT = 0; return false; }
    return this.petStep(b, tx, ty, speed, dt);
  }

  /** The pet's step: lost → at his side; then its job (fight, fetch, mend), else following and idling cute. */
  private updatePet(dt: number): void {
    this.spiritBeast();
    const b = this.pet;
    // Pack Bond reads where the beast stands.
    this.mobs.beast = b ? { x: b.x, y: b.y } : null;
    if (!b) return;
    const k = this.player;
    this.petStand.update(k, dt, !!k.moving);
    b.t += dt; b.cd -= dt; b.mendCd -= dt;
    b.feelT = Math.max(0, b.feelT - dt); b.hopT = Math.max(0, b.hopT - dt); b.hurtT = Math.max(0, b.hurtT - dt); b.mendT = Math.max(0, b.mendT - dt);
    if (!b.feelT) b.feel = null;
    b.moving = false;
    this.layPetFetchTest();
    // A Thornstrider's beast: the spirit beast fights; Command sends any pet in, even one told to Stay or Play, and
    // rouses a tired one; otherwise every pet keeps its own job and fights beside him as well.
    const thorn = this.mobs.thorn, sent = thorn ? this.mobs.commanded : null;
    if (thorn && this.mobs.commands !== this.commandSeen) { this.commandSeen = this.mobs.commands; b.restT = 0; b.stamina = PET_ACT.stamina; b.hopT = .3; }
    const own = b.spirit ? 'fight' : tdPetJob(b.id, b.command), job = sent && (own === 'stay' || own === 'play') ? 'fight' : own;
    // Lost (a wall between, a long run): it steps out at his side, as the raised do. Told to Stay, it stays.
    if (job !== 'stay' && (pastLeash(b, k) || (b.stuckT > 1.2 && Math.hypot(b.x - k.x, b.y - k.y) > 3 * TILE))) {
      this.dropCarried(b); this.petBeside(b);
      this.mobs.effects.push({ kind: 'dust', x: b.x, y: b.y, age: 0, life: .4, dir: 1 });
    }
    // What it carries rides in its mouth; gone from the ground means the Keeper's own pick-up took it.
    if (b.carried && !this.mobs.drops.includes(b.carried)) { b.carried = null; this.petBrought(b); }
    if (b.carried) { b.carried.x = b.x + b.face * 7; b.carried.y = b.y - 1; }
    if (b.goal && !this.mobs.drops.includes(b.goal)) b.goal = null;
    const far = Math.hypot(b.x - k.x, b.y - k.y);
    const run = TD_PET.speed * (this.mobs.haste > 0 ? 1.5 : 1) * (1 + this.agility) * (1 + this.levelPace) * (far > 40 ? TD_PET.catchUp : 1);
    // mend: a pulse of life in a fight (the Sunling); it keeps following while it shines.
    if (job === 'mend' && b.mendCd <= 0) {
      const heal = mendPulse(this.hp, this.maxHp, this.time - this.lastHurt < 4);
      if (heal) {
        this.hp = Math.min(this.maxHp, this.hp + heal);
        b.mendCd = PET_ACT.pulseRest; b.mendT = .9; b.heals++;
        this.mobs.effects.push({ kind: 'heal', x: k.x, y: k.y, age: 0, life: .7, dir: 1 });
        this.mobs.floaters.push({ x: k.x, y: k.y - 34, text: `+${heal}`, color: '#7fe08a', age: 0 });
        this.bookPet(b, { kind: 'heal' });
      }
    }
    // Tired: it rests behind him a moment, then comes back to it (a pet never dies).
    if (b.restT > 0) {
      b.restT -= dt; b.doing = 'rest';
      const s = followSpot(k);
      if (Math.hypot(s.x - k.face * 8 - b.x, s.y - b.y) > 4 && (k.moving || far > 30)) this.petGo(b, s.x - k.face * 8, s.y, run, dt);
      return;
    }
    if (job === 'stay') { b.idleT += dt; b.doing = b.idleT > TD_PET.sleepAfter ? 'sleep' : 'stay'; return; }
    const tell = bossTelling(k, this.mobs.mobs);
    if ((job === 'fight' || (thorn && job !== 'play')) && !tell && this.petFight(b, run, dt)) return;
    if (job === 'fetch' && !tell && this.petFetch(b, run, dt)) return;
    if (b.carried) { this.dropCarried(b); }
    // Following: at his side — behind him, away from a boss winding up — and idling cute when he stands still.
    // td-roam: while he stands still (and has not called it) it strolls 3-8 tiles round him, sniffs, and strolls on.
    // The pet itself does not stroll: with nothing to hunt near (petFight above takes a foe within the roam range), it
    // comes back, sits and naps, every time (owner's cute idle; the e2e's sit-then-nap). The Thornstrider's spirit
    // beast, a hunter, strolls a while, then settles at his side too.
    const rm = tell || job === 'play' || !thorn || this.petStand.still > PET_SETTLE ? null : stepRoam(this.petRoam, {
      me: b, keeper: k, stand: this.petStand, dt, foe: null, called: this.mobs.heeling,
      free: (x, y) => this.petFree(x, y), sees: (ax, ay, bx, by) => this.petSees(ax, ay, bx, by), rng: Math.random,
    });
    if (rm?.mode === 'roam' && rm.goal) {
      this.petGo(b, rm.goal.x, rm.goal.y, run * rm.pace / (far > 40 ? TD_PET.catchUp : 1), dt);
      // A stroll while he rests is still his rest: its nap clock keeps running (it naps once it has settled).
      b.doing = b.mendT > 0 ? 'mend' : 'follow'; b.idleT += dt;
      return;
    }
    let spot = followSpot(k);
    if (tell) {
      const d = Math.max(1, Math.hypot(k.x - tell.x, k.y - tell.y)), away = { x: k.x + (k.x - tell.x) / d * 20, y: k.y + (k.y - tell.y) / d * 10 + 2 };
      if (footFree(this.level, away.x, away.y)) spot = away;
    }
    if (job === 'play' && this.stillT > 1) {
      const a = b.t * 1.3;
      spot = { x: k.x + Math.cos(a) * 24, y: k.y + 6 + Math.sin(a) * 9 };
      if (!footFree(this.level, spot.x, spot.y)) spot = followSpot(k);
      if (b.hopT <= 0 && Math.random() < dt * .8) b.hopT = .4;
      this.petGo(b, spot.x, spot.y, run * .7, dt); b.doing = 'play'; b.idleT = 0;
      return;
    }
    const gap = Math.hypot(spot.x - b.x, spot.y - b.y);
    if (rm?.mode !== 'roam' && gap > 3 && (k.moving || gap > 12 || tell)) {
      this.petGo(b, spot.x, spot.y, run, dt);
      b.doing = b.mendT > 0 ? 'mend' : 'follow'; b.idleT = 0;
      return;
    }
    b.idleT += dt;
    const pose = idlePose(Math.min(this.stillT, b.idleT));
    b.doing = b.mendT > 0 ? 'mend' : job === 'play' ? 'play' : pose;
    // Looking round now and then, and once in a while a happy little hop.
    b.lookT -= dt;
    if (b.lookT <= 0 && pose !== 'sleep') {
      b.lookT = 2.4 + Math.random() * 3.2;
      b.face = Math.random() < .55 ? (k.x < b.x ? -1 : 1) : (k.x < b.x ? 1 : -1);
      if (Math.random() < .25) b.hopT = .4;
    }
  }
  /** The Keeper calls his companions back to heel for a while (the pet card's Follow / Fight): no roaming, back to the formation. */
  callCompanions(): void { this.mobs.callBack(); }
  /** fight: nip the foe at the Keeper's side; true while it is in a fight. */
  private petFight(b: PetBody, run: number, dt: number): boolean {
    // A Thornstrider's commanded foe first, wherever it is within the command's reach; else the nearest at his side.
    const sent = this.mobs.thorn ? this.mobs.commanded : null;
    // Calm (he stands still, no call): it hunts what it can see within the roam range of him (td-roam).
    const roamy = this.petStand.calm && !this.mobs.heeling;
    const foe = sent && Math.hypot(sent.x - this.player.x, sent.y - this.player.y) <= THORN_PET.commandReach ? sent
      : roamy ? pickNipTarget(this.player, this.mobs.target, this.mobs.mobs, ROAM.huntR, ROAM.huntR, m => this.petSees(b.x, b.y, m.x, m.y)) : pickNipTarget(this.player, this.mobs.target, this.mobs.mobs);
    if (!foe) return false;
    b.doing = 'fight'; b.idleT = 0;
    const side = b.x < foe.x ? -1 : 1, reach = TD_PET.reach + foe.def.w / 4;
    if (Math.hypot(foe.x - b.x, foe.y - b.y) > reach) { this.petGo(b, foe.x + side * (foe.def.w / 4 + 6), foe.y + 2, run * 1.1, dt); return true; }
    b.face = foe.x < b.x ? -1 : 1;
    if (b.cd > 0) return true;
    const blow = petBlow(b.move, b.role === 'combat', b.level);
    const hit = this.mobs.petBite(foe, blow.dmg, b.face, b);
    b.cd = this.mobs.thorn ? thornPetRest(blow.rest, foe === sent) : blow.rest;
    if (!hit.landed) return true;
    b.hits++; b.nips++; b.hopT = .25;
    this.bookPet(b, { kind: 'hit', move: b.role === 'combat' ? b.move : 'bite', killed: hit.killed });
    // Every few nips the foe snaps back: it costs the pet stamina, never life; tired, it rests behind the Keeper.
    if (!hit.killed && b.nips % PET_ACT.aggroEvery === 0) {
      // Pack Bond shares the blow: the beast tires less while it holds.
      b.stamina -= this.mobs.bonded ? bondShare(PET_ACT.blowCost, this.mobs.v('pack-bond')['guard']) : PET_ACT.blowCost; b.hurtT = .3;
      if (b.stamina < PET_ACT.tiredAt) { b.stamina = PET_ACT.stamina; b.restT = TD_PET.restFor; this.bookPet(b, { kind: 'tired' }); }
    }
    return true;
  }
  /** fetch: carry a drop lying near back to the Keeper's feet; true while it is fetching or carrying. */
  private petFetch(b: PetBody, run: number, dt: number): boolean {
    const k = this.player;
    if (b.carried) {
      b.doing = 'carry'; b.idleT = 0;
      if (this.petGo(b, k.x + k.face * 4, k.y + 1, run, dt) || Math.hypot(b.x - k.x, b.y - k.y) < 12) {
        // At his feet: it goes into the Satchel by his own hand (the Satchel's rules); if it stays (a full satchel), let it be.
        const g = b.carried;
        g.x = k.x; g.y = k.y; b.skip.add(g.id); b.carried = null;
        this.mobs.takeDrop(g.id);
        this.petBrought(b);
      }
      return true;
    }
    if (b.goal && b.goalT > TD_PET.fetchGiveUp) { b.skip.add(b.goal.id); b.goal = null; }
    // The nearest drop it can walk straight to (a drop behind a wall or across water is left for the Keeper).
    for (let tries = 0; !b.goal && tries < 4; tries++) {
      const own = tdPetJob(b.id, 'follow') === 'fetch';
      const g = pickFetchTarget(k, this.mobs.drops.filter(d => !d.own), own ? TD_PET.fetchReach : TD_PET.gatherReach, this.lootFilter, b.skip);
      if (!g) break;
      if (this.petSees(b.x, b.y, g.x, g.y) || this.petSees(k.x, k.y, g.x, g.y)) b.goal = g; else b.skip.add(g.id);
      b.goalT = 0;
    }
    const g = b.goal;
    if (!g) return false;
    b.doing = 'fetch'; b.idleT = 0; b.goalT += dt;
    if (this.petGo(b, g.x, g.y, run * 1.15, dt) || Math.hypot(g.x - b.x, g.y - b.y) < 6) { b.carried = g; b.goal = null; b.hopT = .25; }
    return true;
  }
  /** A fetch delivered: pet XP (as a gather), a happy hop. */
  private petBrought(b: PetBody): void {
    b.gathers++;
    this.bookPet(b, { kind: 'gather' });
    this.petFeel('happy');
  }
  /** E2E only: two real materials a few steps off the Keeper, once per level, for the pet to fetch. */
  private layPetFetchTest(): void {
    if (!this.petFetchTest || this.petFetchLaid === this.level || this.time < 1.5) return;
    this.petFetchLaid = this.level;
    const k = this.player;
    let laid = 0;
    // Two spots a few steps off that a pet can walk straight to from the Keeper.
    for (const [dx, dy] of [[0, 64], [0, -64], [64, 0], [-64, 0], [48, 48], [-48, 48], [48, -48], [-48, -48]]) {
      if (laid >= 2) break;
      const x = k.x + dx, y = k.y + dy;
      if (!footFree(this.level, x, y) || !this.petSees(k.x, k.y, x, y)) continue;
      this.mobs.layDrop(`pet-fetch-test:${laid}:${Math.round(this.time * 10)}`, x, y, laid ? 'cinder-ore' : 'ember-residue', 1, laid ? 'cinder ore' : 'ember residue');
      laid++;
    }
  }

  /** Glim's step: a boss's tell (a flash), pointing out a find, a curious dart, else its idle place by the Keeper. */
  private updateGlim(dt: number): void {
    const g = this.glim, k = this.player;
    this.glimFeel.t = Math.max(0, this.glimFeel.t - dt);
    this.glimFlashT = Math.max(0, this.glimFlashT - dt);
    for (const s of this.sparks) { s.age += dt; s.x += s.vx * dt; s.y += s.vy * dt; s.vy += 40 * dt; }
    this.sparks = this.sparks.filter(s => s.age < s.life);
    if (this.glimTrail && (this.glimTrail.t -= dt) <= 0) this.glimTrail = null;
    if (this.seekArrow && (this.seekArrow.t -= dt) <= 0) this.seekArrow = null;
    if (!g.shown) return;
    // A boss winding up: a quick flash and a gasp, once per tell (bosses' tells win over every flourish: no find now).
    const tell = bossTelling(k, this.mobs.mobs, GLIM_TD.pointReach * 1.3);
    const tk = tell ? tell.key : '';
    if (tell && tk !== this.glimTellKey) { this.glimFlashT = .45; this.glimMood('gasp', 1.4); this.glimFlight = null; }
    this.glimTellKey = tk;
    // Something worth finding nearby (never mid-fight): a hop toward it, a sparkle, maybe a word.
    this.glimPointT -= dt;
    if (this.glimPointT <= 0 && !this.glimFlight && !tell) {
      this.glimPointT = 1;
      if (!this.mobs.target && this.time - this.lastHurt > 5) {
        const spot = glimPointer(k, this.glimSpots(GLIM_TD.pointReach), this.glimTold);
        if (spot) {
          this.glimTold.add(spot.id);
          this.glimPointT = GLIM_TD.pointGap;
          this.glimPoint(spot.x, spot.y - 14, 1.6, true);
          this.glimMood('curious', 2.5);
          this.options.onGlimCue?.(spot.kind === 'drop' ? { kind: 'missed' } : { kind: 'spotted' });
        }
      }
    }
    const idle = glimIdle(this.stillT);
    // A summer night and the Keeper resting: now and then a curious dart toward the fireflies in a tree.
    this.glimDartT -= dt;
    if (this.glimDartT <= 0 && !this.glimFlight) {
      this.glimDartT = 9 + Math.random() * 8;
      if (idle !== 'shoulder' && this.level === this.world && Math.max(this.darkness, this.dusk * .6) > .35) {
        let tree: TdObject | null = null, bd = 110;
        for (const o of this.visible) if (o.kind === 'tree') { const d = Math.hypot(o.x - k.x, o.y - k.y); if (d < bd) { bd = d; tree = o; } }
        if (tree) this.glimPoint(tree.x + (Math.random() - .5) * 20, tree.y - 24 - Math.random() * 10, .9, false);
      }
    }
    // Where it goes: the flight's leg, else its idle place (the shoulder, an orbit, a doze).
    const home = idle === 'orbit'
      ? { x: k.x + Math.cos(this.time * 1.1) * 24, y: k.y - 30 + Math.sin(this.time * 1.1) * 9 }
      : idle === 'doze' ? { x: k.x - k.face * 9, y: k.y - 38 + Math.sin(this.time * 1.2) }
      : { x: k.x - k.face * 14, y: k.y - up(46) + Math.sin(this.time * 2.4) * 3 };
    let tx = home.x, ty = home.y, rate = 4;
    const f = this.glimFlight;
    if (f) {
      if (f.phase === 'out') {
        tx = f.x; ty = f.y; rate = 6;
        if (Math.hypot(g.x - f.x, g.y - f.y) < 4 || this.still) { f.phase = 'hold'; this.glimBurst(f.x, f.y, 6); }
      } else if (f.phase === 'hold') {
        // The little hop over what it found.
        tx = f.x; ty = f.y - (this.still ? 0 : Math.abs(Math.sin(this.time * 7)) * 4); rate = 10;
        if ((f.hold -= dt) <= 0) f.phase = 'back';
      } else if (Math.hypot(g.x - home.x, g.y - home.y) < 6) this.glimFlight = null;
    }
    // Reduced motion: no travel — it simply sits where it is going.
    if (this.still) { g.x = tx; g.y = ty; return; }
    g.x += (tx - g.x) * Math.min(1, dt * rate);
    g.y += (ty - g.y) * Math.min(1, dt * rate);
  }
  // ── Lumvesh, the Seek (design-bible §4.6, §5.5; td-seek.ts) ────────────────────────────────────────────────────

  /** The worn uniques and set tiers (the host hands in their ids): their signatures reach the fight (boss-uniques.ts, unique-items.ts). */
  private relicKey = '';
  setRelics(ids: readonly string[]): void {
    const key = [...ids].sort().join(',');
    if (key === this.relicKey) return;
    this.relicKey = key;
    this.mobs.setRelics(relicTotals(ids, relicSigOf));
  }
  /** The weapon in hand (strike + spell damage, or null for bare hands): the Ashguard's swing reads it (td-melee weaponSwing). */
  setWeapon(w: HeldWeapon | null): void { this.mobs.weaponSwing = weaponSwing(w); }
  /** The arrow Glim leaves after a Seek: which way, the floor, and the seconds it still holds. */
  private seekArrow: { dir: SeekReading['dir']; floor: SeekReading['floor']; t: number; life: number } | null = null;
  /** A typed "lum vesh <name>": the name the next Seek looks for (null: the nearest). */
  private seekName: string | null = null;
  private seekLinks: Map<string, LevelLink> | null = null;
  /** Seek a named one (a boss, a task giver, "purse"), or the nearest with null: the spell, its mana and cooldown. */
  seekFor(name: string | null): ReturnType<MobSystem['useAbility']> {
    this.seekName = name && name.trim() ? name.trim().toLowerCase() : null;
    try { return this.useAbility('seek'); } finally { this.seekName = null; }
  }
  /** Every hand-drawn level's way in and floor: every continent's caves, mine shaft and doors (td-seek.ts), once. */
  private levelLinks(): Map<string, LevelLink> {
    this.seekLinks ??= levelLinks([...wayEntries(CONTINENTS, LEVELS), ...townEntries(CONTINENTS, LEVELS, DOORS)], LEVELS);
    return this.seekLinks;
  }
  /** Where a point of a level (or the surface, `level` null) lies for the Seek. */
  private seekPlace(continent: string, level: string | null, x: number, y: number): SeekPlace {
    if (!level) return { continent, level: null, x, y, floor: 0, ax: x, ay: y };
    const l = this.levelLinks().get(level);
    return l ? { continent: l.continent, level, x, y, floor: l.floor, ax: l.ax, ay: l.ay } : { continent, level, x, y, floor: 0, ax: x, ay: y };
  }
  /** What the Seek can point at: the fallen purse, every boss in its hall, every task giver with a task to hand in. */
  private seekTargets(): { kind: 'boss' | 'quest' | 'purse' | 'story' | 'party' | 'harbour'; id: string; name: string; place: SeekPlace }[] {
    const out: { kind: 'boss' | 'quest' | 'purse' | 'story' | 'party' | 'harbour'; id: string; name: string; place: SeekPlace }[] = [];
    // The piers of this continent: sought by "harbour" or the Harbourmaster's name, never the nearest-of-anything default.
    for (const k of this.keepers) if (k.kid && pierOfMaster(k.kid)) out.push({ kind: 'harbour', id: 'harbour', name: k.name ?? k.kid, place: this.seekPlace(this.world.continent, null, k.x, k.y) });
    // Party members (protocol 3), sought by name ("lum vesh Mira"): their area is a continent's surface or a floor's id.
    for (const m of this.peers.partyWhere()) {
      const link = this.levelLinks().get(m.area);
      const place = link ? this.seekPlace(link.continent, m.area, m.x, m.y) : CONTINENTS[m.area] ? this.seekPlace(m.area, null, m.x, m.y) : null;
      if (place) out.push({ kind: 'party', id: m.id, name: m.name, place });
    }
    const pu = this.purse, m = pu ? /^td:([^|]+)\|(.+)$/.exec(pu.area) : null;
    if (pu && m) out.push({ kind: 'purse', id: 'purse', name: 'purse', place: this.seekPlace(m[1], m[2] === 'surface' ? null : m[2], pu.x, pu.y) });
    for (const b of levelSpawns(LEVELS, id => MOBS[id]?.rank === 'boss')) {
      if (!this.levelLinks().has(b.level)) continue;
      out.push({ kind: 'boss', id: b.mob, name: MOBS[b.mob].name, place: this.seekPlace(this.world.continent, b.level, b.x, b.y) });
    }
    for (const k of this.keepers) if (k.kid && this.taskMarks[k.kid] === '?') out.push({ kind: 'quest', id: k.kid, name: k.name ?? k.kid, place: this.seekPlace(this.world.continent, null, k.x, k.y) });
    // The Sexton's Count under way: where its next step is (the name is the chain's own words, an i18n key).
    const ss = seekSpot(this.sexton.step);
    if (ss?.spot) out.push({ kind: 'story', id: ss.target, name: `sexton.seek.${ss.target}`, place: this.seekPlace(SEXTON_CONTINENT, ss.spot.level, ss.spot.x, ss.spot.y) });
    else if (ss && this.world.continent === SEXTON_CONTINENT) {
      const wren = this.keepers.find(k => k.kid === 'sexton-wren');
      if (wren) out.push({ kind: 'story', id: ss.target, name: `sexton.seek.${ss.target}`, place: this.seekPlace(SEXTON_CONTINENT, null, wren.x, wren.y) });
    }
    return out;
  }
  /**
   * The Seek goes off: the purse first (a fall is the thing to set right), else the nearest boss or task, or the one
   * named. Glim flies a short leg that way and leaves pixel arrows; the host says the words. False: nothing to seek.
   */
  private seekNow(secs: number): boolean {
    const here = this.seekPlace(this.world.continent, this.level === this.world ? null : this.level.id, this.player.x, this.player.y);
    const all = this.seekTargets().map(t => ({ ...t, r: seekReading(here, t.place) }));
    const name = this.seekName;
    let pick: (typeof all)[number] | undefined;
    if (name) {
      const bare = (s: string) => s.toLowerCase().replace(/^the\s+/, '').replace(/['’]/g, '');
      const want = bare(name);
      const named = /^(purse|bolsa|monedero)$/.test(want) ? all.filter(t => t.kind === 'purse') : all.filter(t => t.kind !== 'purse' && t.kind !== 'story' && (bare(t.name).includes(want) || t.id === want));
      pick = named.sort((a, b) => seekCost(a.r) - seekCost(b.r))[0];
      if (!pick) { this.options.onSeek?.({ kind: 'unknown', id: '', name, dir: null, band: 'veryFar', floor: 'here', sea: false }); return false; }
    } else {
      // The purse first (a fall to set right), then the story's next place (the chain under way), then the nearest.
      pick = all.find(t => t.kind === 'purse') ?? all.find(t => t.kind === 'story') ?? all.filter(t => t.kind !== 'purse' && t.kind !== 'party' && t.kind !== 'harbour').sort((a, b) => seekCost(a.r) - seekCost(b.r))[0];
    }
    if (!pick) return false;
    const r = pick.r;
    this.seekArrow = { dir: r.dir, floor: r.floor, t: secs, life: secs };
    // Glim flies a short leg that way (design-bible §5.5), a hop over the spot, and back.
    const v = seekVector(r.dir), p = this.player;
    if (v) this.glimPoint(p.x + v.x * 46, p.y - 26 + v.y * 34, 1.2, true);
    else this.glimBurst(p.x, p.y - 30, 8);
    this.glimMood('curious', 2.5);
    this.options.onSeek?.({ kind: pick.kind, id: pick.id, name: pick.name, dir: r.dir, band: r.band, floor: r.floor, sea: r.sea });
    return true;
  }
  // ── The prologue's pointer (td-prologue.ts): Glim's chevrons toward what the step asks for ──────────────────────

  /** What the prologue points at ('hearth' | 'foe' | 'gold' | 'sexton'), and where that is now (null: nothing near). */
  private guideKind: string | null = null;
  private guideAt: { x: number; y: number; station?: string; foe?: Mob } | null = null;
  private guideScan = 0;
  /** The prologue's step wants Glim's chevrons on one kind of thing (null: none). */
  setGuide(kind: string | null): void {
    if (kind === this.guideKind) return;
    this.guideKind = kind; this.guideAt = null; this.guideScan = 0;
    this.canvas.setAttribute('data-guide', kind ?? '');
  }
  /**
   * Show me from far off: when the step's thing is more than GUIDE_FAR_TILES away, Glim only points (its
   * chevrons stay up) and the distance in tiles comes back; 0 means close enough to just walk there.
   */
  guideFar(): number {
    if (!this.guideKind || this.paused) return 0;
    const at = this.findGuide(this.guideKind);
    if (!at) return 0;
    const tiles = Math.hypot(at.x - this.player.x, at.y - this.player.y) / TILE;
    if (tiles <= GUIDE_FAR_TILES) return 0;
    this.guideAt = at;
    if (this.glim.shown) this.glimPoint(this.player.x + (at.x - this.player.x) / tiles * 5, this.player.y + (at.y - this.player.y) / tiles * 5 - 16, 1.8, true);
    return Math.round(tiles);
  }
  /** Show me (the prologue): walk to the thing and use it — light the hearth, talk to the Sexton, close in on the creature, step on the coins. */
  guideGo(): boolean {
    if (!this.guideKind || this.paused) return false;
    const at = this.findGuide(this.guideKind);
    if (!at) return false;
    if (this.glim.shown) this.glimPoint(at.x, at.y - 16, 1.8, true);
    if (at.station) return this.goToStation(at.station);
    if (at.foe) { this.mobs.target = at.foe; this.chaseTimer = 0; return true; }
    return this.walkTo(at.x, at.y);
  }
  private updateGuide(dt: number): void {
    if (!this.guideKind || (this.guideScan -= dt) > 0) return;
    this.guideScan = .4;
    this.guideAt = this.findGuide(this.guideKind);
    const where = this.guideAt ? `${Math.round(this.guideAt.x)},${Math.round(this.guideAt.y)}` : '';
    if (this.canvas.getAttribute('data-guide-at') !== where) this.canvas.setAttribute('data-guide-at', where);
  }
  /** The nearest thing of a kind on this level (a creature not yet loaded: the nearest spawn of the surface round). */
  private findGuide(kind: string): { x: number; y: number; station?: string; foe?: Mob } | null {
    const p = this.player;
    let best: { x: number; y: number; station?: string; foe?: Mob } | null = null, bd = Infinity;
    const near = (x: number, y: number, extra: { station?: string; foe?: Mob } = {}) => { const d = Math.hypot(x - p.x, y - p.y); if (d < bd) { bd = d; best = { x, y, ...extra }; } };
    if (kind === 'hearth' || kind === 'sexton') {
      for (const st of this.level.stalls) {
        const id = st.station.id;
        if (kind === 'sexton' ? id === 'giver-sexton-wren' : id.startsWith('hearth:') && !this.hearthLit.has(id)) near(st.x, st.y, { station: id });
      }
    } else if (kind === 'gold') {
      for (const d of this.mobs.drops) if (d.coins > 0) near(d.x, d.y);
      if (!best) return this.findGuide('foe');
    } else if (kind === 'foe') {
      for (const m of this.mobs.mobs) if (m.hp > 0 && m.def.rank !== 'boss') near(m.x, m.y, { foe: m });
      if (!best && this.level === this.world) for (const sp of this.world.spawnsIn(p.x - 1400, p.y - 1400, p.x + 1400, p.y + 1400)) near(sp.x, sp.y);
    }
    return best;
  }
  /** The prologue's chevrons, Seek-style, while the thing is more than a few tiles off (and no Seek is showing). */
  private guideArrow(): { dir: SeekReading['dir']; floor: SeekReading['floor']; t: number; life: number } | null {
    const at = this.guideAt;
    if (!at || this.paused) return null;
    const dx = at.x - this.player.x, dy = at.y - this.player.y;
    if (Math.hypot(dx, dy) < TILE * 4) return null;
    return { dir: compass(dx, dy), floor: 'here', t: .5, life: 10 };
  }

  /** The Seek's arrows (air layer, over the dark): a lamp-toned chevron walking out from the Keeper, a floor mark. */
  private drawSeek(): void {
    const a = this.seekArrow ?? this.guideArrow();
    if (!a || a.t <= 0) return;
    // Iso: the chevrons lie on the floor, pointing the way across the projected ground.
    if (this.iso) this.plane();
    const c = this.ctx, p = this.player, cx = Math.round(p.x), cy = Math.round(p.y - 16);
    const fade = Math.min(1, a.t / .6, (a.life - a.t) / .2 + .2);
    const v = seekVector(a.dir);
    const dot = (x: number, y: number, col: string) => { c.fillStyle = col; c.fillRect(Math.round(x), Math.round(y), 1, 1); };
    c.globalAlpha = fade;
    if (v) {
      // Three chevrons stepping outward along the way, each arm a line of 2-px blocks with a dark edge under it
      // (still under reduced motion: all three at rest).
      const k = this.still ? 0 : (this.time * 1.4) % 1, nx = -v.y, ny = v.x;
      const block = (x: number, y: number, col: string) => { c.fillStyle = col; c.fillRect(Math.round(x) - 1, Math.round(y) - 1, 2, 2); };
      for (let i = 0; i < 3; i++) {
        const d = 24 + i * 12 + k * 12, x = cx + v.x * d, y = cy + v.y * d, tone = i === 0 ? LEVEL_UP.core : i === 1 ? LEVEL_UP.body : LEVEL_UP.edge;
        c.globalAlpha = fade * (i === 2 ? 1 - k * .6 : 1);
        for (const pass of [0, 1]) for (let j = 0; j <= 5; j++) {
          const ox = pass ? 0 : 1, oy = pass ? 0 : 1, col = pass ? tone : HOSTILE_EDGE;
          block(x - v.x * j * 1.4 + nx * j * 1.4 + ox, y - v.y * j * 1.4 + ny * j * 1.4 + oy, col);
          block(x - v.x * j * 1.4 - nx * j * 1.4 + ox, y - v.y * j * 1.4 - ny * j * 1.4 + oy, col);
        }
      }
      c.globalAlpha = fade;
    } else {
      // Beside you (or across the sea): a ring of lamp pixels round the Keeper's feet.
      for (const q of circlePixels(14)) if ((q.x + q.y) % 3 === 0) dot(cx + q.x, p.y + q.y * .5, LEVEL_UP.body);
    }
    // The floor: a small stair mark over the head, pointing down (below) or up (above).
    if (a.floor !== 'here') {
      // A stepped triangle of 2-px blocks, a dark edge under it.
      // Beside the first chevron, off its side (above the head when there is no way to point).
      const up = a.floor === 'above', hx = Math.round(v ? cx + v.x * 28 + v.y * 15 : cx), hy = Math.round(v ? cy + v.y * 28 - v.x * 15 - 3 : cy - 38);
      for (const pass of [0, 1]) for (let row = 0; row < 3; row++) for (let col = -row; col <= row; col++) {
        const y = up ? hy + row * 2 : hy + (2 - row) * 2;
        c.fillStyle = pass ? (row === 0 ? LEVEL_UP.core : LEVEL_UP.body) : HOSTILE_EDGE;
        c.fillRect(hx + col * 2 - 1 + (pass ? 0 : 1), y + (pass ? 0 : 1), 2, 2);
      }
    }
    c.globalAlpha = 1;
  }
  /** Glim flies to (x, y), hovers `hold` seconds, and comes back; `trail` runs a short line of light there. */
  private glimPoint(x: number, y: number, hold: number, trail: boolean): void {
    this.glimFlight = { x, y, phase: 'out', hold };
    if (trail) this.glimTrail = { x, y: y + 14, t: 3.5 };
  }
  /** A small burst of Glim's sparks (spec: 6–10 pixels flying out then falling; the whole lot capped at 16). */
  private glimBurst(x: number, y: number, n: number): void {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + Math.random() * .4, v = this.still ? 0 : 22 + Math.random() * 18;
      this.sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 14, age: 0, life: this.still ? .35 : .5 + Math.random() * .25, col: i % 3 ? '#ffd98a' : '#c9a6ff' });
    }
    if (this.sparks.length > 16) this.sparks.splice(0, this.sparks.length - 16);
  }
  /** What Glim may point out here: drops left lying, ore seams, ways down not yet taken (not a house's door). */
  private glimSpots(reach: number): GlimSpot[] {
    const k = this.player, lv = this.level, out: GlimSpot[] = [];
    const near = (x: number, y: number) => Math.abs(x - k.x) < reach && Math.abs(y - k.y) < reach;
    for (const g of this.mobs.drops) if (!g.coins && g.age > 2.5 && near(g.x, g.y) && this.pet?.carried !== g && this.pet?.goal !== g) out.push({ id: `drop:${g.id}`, kind: 'drop', x: g.x, y: g.y });
    for (const s of lv.stalls) {
      if (!near(s.x, s.y)) continue;
      const id = s.station.id;
      if (id === 'ore') { out.push({ id: `ore:${lv.id}:${Math.round(s.x)},${Math.round(s.y)}`, kind: 'ore', x: s.x, y: s.y }); continue; }
      const to = this.wayTo(id);
      if (to && !this.levels.has(to)) out.push({ id: `way:${lv.id}:${id}`, kind: 'way', x: s.x, y: s.y });
    }
    return out;
  }
  /** The level a way leads to (a mine shaft, a cave mouth, a stair), or null (a house door, a ship, a stall). */
  private wayTo(id: string): string | null {
    if (this.level === this.world) {
      if (id === 'delve') return 'ember-mine-1';
      const w = this.world.ways.get(id);
      return w && !w.ship ? w.to : null;
    }
    if (this.level instanceof HandLevel) { const e = this.level.exits.get(id); return e && e.to !== 'surface' ? e.to : null; }
    return null;
  }

  /** The pet: its frame by what it is doing, a hover for a flier, what it carries, a nap's z, a feeling. */
  private drawPet(b: PetBody): void {
    const sheet = petSheet(b.id);
    if (!sheet) return;
    const c = this.ctx, x = Math.round(b.x), y = Math.round(b.y), calm = this.still;
    const resting = b.doing === 'sleep' || b.doing === 'rest';
    const fly = TD_PET_FLIES.has(b.id) && !resting;
    const frame: TdPetFrame = this.petFrame(b);
    const hop = !calm && (frame === 'happy' || b.hopT > 0) ? -Math.round(Math.abs(Math.sin(b.t * 11)) * 3) : 0;
    const hover = fly ? -Math.round(2 + (calm ? 0 : Math.sin(b.t * 3) * 1.5)) : 0;
    // A blow it took: it blinks (never a body flash over the floor).
    if (b.hurtT > 0 && Math.floor(b.hurtT * 20) % 2) return;
    // Isometric B: the pet in HD (td-hd-pets.ts), its true facing; a flier's hover is in its own model.
    // Isometric draws pets in HD at every detail (as the Keepers): Low only drops it on the top-down B/C prototype.
    if (this.hdFigures() && hasHdModel(`pet:${b.id}`)) {
      const clip = petClip(frame);
      c.save(); c.translate(x, y + 1 + hop);
      this.paintHdCreature(c, `pet:${b.id}`, this.hdRow(b, b.x, b.y, b.face), clip.anim, clip.f, null, false);
      c.restore();
    } else {
      c.save();
      c.translate(x, y - PET_H + 1 + hop + hover);
      if (optIso()) { if (this.isoFace(b, b.x, b.y).flip) c.scale(-1, 1); }
      else if (b.face < 0) c.scale(-1, 1);
      c.drawImage(sheet, petFrameIndex(frame) * PET_W, 0, PET_W, PET_H, -PET_W / 2, 0, PET_W, PET_H);
      c.restore();
    }
    // What it carries, in its mouth: a sack, a coin, or the gear's own colour.
    const g = b.carried;
    if (g) {
      const gx = Math.round(g.x) - 1, gy = y - 9 + hop + hover, rung = rungOf(g);
      c.fillStyle = PAL.outline; c.fillRect(gx - 1, gy - 1, 5, 5);
      c.fillStyle = g.coins ? '#ffd25a' : rung ? LOOT[rung].body : '#b07a44'; c.fillRect(gx, gy, 3, 3);
      c.fillStyle = '#fff4dc'; c.fillRect(gx, gy, 1, 1);
    }
    // A nap: a small pixel z drifting up. Love: a heart. Tired: a sweat drop.
    if (resting) {
      const t = calm ? .3 : (b.t % 1.6) / 1.6, zx = x + b.face * 4 + 3, zy = y - 15 - Math.round(t * 6);
      c.globalAlpha = 1 - t * .7; c.fillStyle = b.doing === 'rest' ? '#9fd8ff' : '#f3e7cf';
      c.fillRect(zx, zy, 3, 1); c.fillRect(zx + 1, zy + 1, 1, 1); c.fillRect(zx, zy + 2, 3, 1);
      c.globalAlpha = 1;
    }
    if (b.feel === 'love' || b.feel === 'happy') {
      const hy = y - 22 - Math.round((1.2 - b.feelT) * 5), hx = x - 2;
      c.globalAlpha = Math.min(1, b.feelT * 2); c.fillStyle = '#ff7aa8';
      c.fillRect(hx, hy, 2, 1); c.fillRect(hx + 3, hy, 2, 1); c.fillRect(hx, hy + 1, 5, 1); c.fillRect(hx + 1, hy + 2, 3, 1); c.fillRect(hx + 2, hy + 3, 1, 1);
      c.globalAlpha = 1;
    }
  }
  private petFrame(b: PetBody): TdPetFrame {
    if (b.doing === 'sleep' || b.doing === 'rest') return b.doing === 'rest' && b.moving ? (`walk${Math.floor(b.t * 6) % 4}` as TdPetFrame) : 'sleep';
    if (b.feel || b.hopT > 0) return b.feel === 'trick' ? (Math.floor(b.t * 8) % 2 ? 'happy' : 'sit1') : 'happy';
    if (b.moving) return `walk${Math.floor(b.t * (b.doing === 'fight' || b.doing === 'fetch' ? 11 : 8)) % 4}` as TdPetFrame;
    if (b.doing === 'fight') return b.cd > .8 ? 'walk1' : 'walk0';
    if (b.doing === 'sit' || b.doing === 'stay' || b.doing === 'mend' || b.doing === 'play') {
      // The wag: every few seconds the tail swings a moment; between, it sits and looks round.
      const w = b.t % 3.6;
      return w < 1 ? (Math.floor(b.t * 6) % 2 ? 'sit1' : 'sit0') : w > 2.6 ? 'sit1' : 'sit0';
    }
    return 'walk0';
  }
  /** Glim: its halo (stepped squares, never a blur), the moth with its mood, a tell's flash, its sparks, a pointing trail. */
  private drawGlim(): void {
    const g = this.glim, c = this.ctx;
    this.at(g.x, g.y);
    if (g.shown) {
      const x = Math.round(g.x), y = Math.round(g.y);
      const dozing = glimIdle(this.stillT) === 'doze' && !this.glimFlight;
      const flap = this.still ? 'mid' : GLIM_FLAP[Math.floor(this.time * (this.glimFlight ? 14 : dozing ? 3 : 8)) % 4];
      c.globalCompositeOperation = 'lighter';
      glowSquare(c, x, y, this.glimBright ? 9 : 7, { core: '#fff2c4', body: '#ffd98a', edge: '#c88a2a' }, this.glimBright ? .5 : .32);
      c.globalCompositeOperation = 'source-over';
      if (this.hdFigures()) {
        // Isometric B: Glim at the HD pixel, half a world px a sheet px, its body on (x, y).
        const g2 = hdGlim(flap, this.glimMoodNow());
        c.drawImage(g2.img, 0, 0, g2.img.width, g2.img.height, x - g2.ax / 2, y + 5 - g2.ay / 2, g2.img.width / 2, g2.img.height / 2);
      } else {
        const sprite = glimFrame(flap, this.glimMoodNow());
        if (sprite) c.drawImage(sprite, x - Math.floor((GLIM_W + 2) / 2), y - Math.floor((GLIM_H + 2) / 2));
      }
      if (this.glimFlashT > 0) {
        const t = 1 - this.glimFlashT / .45, r = 6 + t * 10;
        c.globalAlpha = .9 * (1 - t); c.fillStyle = '#fff4dc';
        for (const p of circlePixels(r)) if ((p.x + p.y) % 2 === 0) c.fillRect(x + p.x, y + p.y, 1, 1);
        c.fillStyle = '#ff8a5a'; c.fillRect(x - 1, y - 14, 2, 5); c.fillRect(x - 1, y - 8, 2, 2);
        c.globalAlpha = 1;
      }
    }
    // The trail: dashes of light from the Keeper to what Glim found, fading.
    const tr = this.glimTrail;
    // Iso: the trail lies on the floor; the sparks stay round Glim.
    if (tr && this.iso) this.plane();
    if (tr) {
      const p = this.player, d = Math.hypot(tr.x - p.x, tr.y - p.y), n = Math.min(24, Math.floor(d / 7));
      c.globalAlpha = Math.min(.8, tr.t / 2); c.fillStyle = '#ffd98a';
      for (let i = 1; i < n; i++) { if ((i + Math.floor(this.time * 6)) % 3 === 0) continue; c.fillRect(Math.round(p.x + (tr.x - p.x) * i / n), Math.round(p.y - 2 + (tr.y - p.y) * i / n), 1, 1); }
      c.globalAlpha = 1;
    }
    this.at(g.x, g.y);
    for (const s of this.sparks) { c.globalAlpha = Math.max(0, 1 - s.age / s.life); c.fillStyle = s.col; c.fillRect(Math.round(s.x), Math.round(s.y), 1, 1); }
    c.globalAlpha = 1;
  }

  // ── Simulation ─────────────────────────────────────────────────────────────

  private update(dt: number): void {
    this.time += dt;
    this.peers.step(dt, this.peerArea(), this.player, this.still);
    this.stepCorpse();
    if (this.cant && (this.cant.age += dt) >= CHANT_SECS) this.cant = null;
    // The continent's hearths stand from the first frame (placed once: their stalls join the town's).
    hearthsOf(this.world);
    if (this.waking) { this.stepWaking(dt); return; }
    let vx = 0, vy = 0;
    if (this.keys.has('left')) vx -= 1;
    if (this.keys.has('right')) vx += 1;
    if (this.keys.has('up')) vy -= 1;
    if (this.keys.has('down')) vy += 1;
    if (this.joy?.active) {
      const dx = this.joy.x - this.joy.sx, dy = this.joy.y - this.joy.sy, len = Math.hypot(dx, dy);
      if (len > 6) { const k = Math.min(1, len / 48); vx = dx / len * k; vy = dy / len * k; }
    }
    // The isometric prototype (td-iso.ts): the keys and the stick steer on the screen, so turn them into the world.
    if (optIso() && (vx || vy)) { const l = Math.hypot(vx, vy), wx = (vx + 2 * vy) / 2, wy = (2 * vy - vx) / 2, m = Math.hypot(wx, wy) || 1; vx = wx / m * l; vy = wy / m * l; }
    if (vx || vy) { this.path = []; this.chop = null; this.gather.stopAll(); }
    else if (this.path.length) {
      const p = this.path[0], dx = p.x - this.player.x, dy = p.y - this.player.y, d = Math.hypot(dx, dy);
      // No headway on this step for half a second (an edge the feet catch on): count it reached, never grind a wall.
      if (d < this.pathBest - .5) { this.pathBest = d; this.pathStall = 0; } else this.pathStall += dt;
      if (d < 3 || (this.pathStall > .5 && d < TILE * 1.5)) {
        this.path.shift(); this.pathBest = Infinity; this.pathStall = 0;
        if (!this.path.length) { const go = this.arrive; this.arrive = null; go?.(); }
      } else if (this.pathStall > 1.5) { this.path = []; this.arrive = null; this.pathBest = Infinity; this.pathStall = 0; }
      else { vx = dx / d; vy = dy / d; }
    }
    const len = Math.hypot(vx, vy);
    if (len > 1) { vx /= len; vy /= len; }
    this.player.moving = len > .05;
    if (this.player.moving) {
      if (Math.abs(vx) > .2) this.player.face = vx < 0 ? -1 : 1;
      // Mostly vertical: show the face (south) or the back (north); otherwise the side view.
      this.player.dir = Math.abs(vy) > Math.abs(vx) * 1.2 ? (vy > 0 ? 'down' : 'up') : 'side';
      const speed = this.walkSpeed;
      this.tryMove(vx * speed * dt, 0);
      this.tryMove(0, vy * speed * dt);
      this.stepSeams();
    }
    this.stepSectionVeil(dt);
    this.stepSectionSound(dt);
    // The Keeper's stillness (the companions idle by it) and his breadcrumbs (the pet's way round a corner).
    this.stillT = this.player.moving || this.mobs.target || this.chop || this.gather.busy ? 0 : this.stillT + dt;
    const crumb = this.trail[this.trail.length - 1];
    if (!crumb || Math.hypot(crumb.x - this.player.x, crumb.y - this.player.y) > 6) { this.trail.push({ x: this.player.x, y: this.player.y }); if (this.trail.length > 48) this.trail.shift(); }
    this.updateFolk(dt);
    // Keepers breathe and turn toward the Keeper when near.
    for (const k of this.keepers) { k.t += dt; if (Math.abs(this.player.x - k.x) < 120) k.face = this.player.x < k.x ? -1 : 1; }
    // The nearest stall within reach (the HUD's prompt and E).
    let best: TdStall | null = null, bestD = REACH;
    for (const s of this.level.stalls) {
      // A ship's berth is only where the Keeper steps ashore: the Harbourmaster is who you talk to (td-harbour).
      if (isBerth(s.station.id)) continue;
      if (s.station.id.startsWith('shade:') && this.darkLayer.isOpened(s.station.id.slice(6))) continue;
      // The ledger page is only there in the dark, while the chain is at it.
      if (s.station.id === 'sexton:page' && !pageShown(this.sexton.step, this.phaseNow)) continue;
      const d = Math.hypot(this.player.x - s.x, this.player.y - (s.y + 10));
      if (d < bestD) { best = s; bestD = d; }
    }
    this.nearby = best;
    this.updateHearth();
    // Town portals: they fade on time, and an armed one underfoot takes the Keeper through (td-waygate.ts).
    this.gates.step(this.time);
    this.markWaygate();
    this.updateDark(dt);
    this.updateSexton(dt);
    this.updateSmoke(dt);
    this.updateFight(dt);
    this.tickPals(dt);
    this.updatePet(dt);
    this.updateGlim(dt);
    this.updateGuide(dt);
    this.updateFx(dt);
    this.updateLoot(dt);
    this.updateChop(dt);
    // Weather v1 (once a second: the window, the section underfoot) and the gathering loops.
    this.weatherT -= dt;
    if (this.weatherT <= 0) { this.weatherT = 1; this.stepWeather(); }
    this.weatherFx.update(dt, this.time, Math.random, this.still, this.level === this.world ? this.strikeGround : undefined);
    // Wet (the weather's rule): rain on the Keeper keeps him Wet, and a few seconds after (td-mobs reads kst.wet).
    if (this.rainedOn) this.mobs.kst.wet = Math.max(this.mobs.kst.wet, WET_LINGER_SECS);
    this.mobs.weatherWet = this.rainedOn;
    // S9: the sky the Thornstrider's weather rows read (outdoors only): a thunderstorm, the world's fog.
    const outdoors = this.level === this.world && this.weatherFx.now.level > .3;
    this.mobs.stormSky = outdoors && this.weatherFx.now.state === 'storm';
    this.mobs.skyFog = outdoors && this.weatherFx.now.state === 'fog';
    this.updateSky(dt);
    this.updateGather(dt);
    this.actT = Math.max(0, this.actT - dt); this.shake = Math.max(0, this.shake - dt);
    // A line of the engine's own (a fall) fades from the HUD after a few seconds.
    if (this.message || this.messageKey) { this.messageAge += dt; if (this.messageAge > 4) { this.message = ''; this.messageKey = ''; this.messageAge = 0; this.messageVars = null; } }
    this.stateTimer -= dt;
    if (this.stateTimer <= 0) { this.stateTimer = .1; if (!this.catchingUp) this.report(); }
  }

  private tryMove(dx: number, dy: number): void {
    const p = this.player, nx = p.x + dx, ny = p.y + dy;
    if (this.free(nx, ny)) { p.x = nx; p.y = ny; return; }
    // Blocked: slide round the corner (owner 2026-10-20: "getting stuck in places"). If a small sidestep along the
    // other axis would clear the way, take a step of it now, so the Keeper glides past an edge instead of stopping.
    const step = Math.max(Math.abs(dx), Math.abs(dy));
    for (const off of [2, 4, 6, 8]) for (const side of [-1, 1]) {
      if (dx && !dy && this.free(nx, p.y + side * off)) { const move = side * Math.min(step, off); if (this.free(p.x, p.y + move)) { p.y += move; return; } }
      if (dy && !dx && this.free(p.x + side * off, ny)) { const move = side * Math.min(step, off); if (this.free(p.x + move, p.y)) { p.x += move; return; } }
    }
  }
  private free(x: number, y: number): boolean { return footFree(this.level, x, y); }

  /** The zone under the Keeper (td-zones.ts): its fixed band, whether it is safe ground; null where none is written. */
  private zoneHere(): { id: string; band: readonly [number, number]; safe: boolean } | null {
    const id = this.level.zoneAt(this.player.x, this.player.y), z = zoneOf(id);
    return z ? { id, band: z.band, safe: !!z.safe } : null;
  }
  private report(): void {
    const s = this.nearby;
    // Nothing to use: the gathering skills' own (a fire to cook at, a spot to fish, a tree to chop).
    // The Walking Tree waiting for its blow comes first (it is what the night is about); then the gathering targets.
    // The Bell Under the Water: by the Belfry's roof, before and through its note, the prompt says what to do (nothing).
    const gx = this.walkerNear() ? 'td-walker' : this.underbellNear() ? 'td-underbell' : s ? null : this.gather.busy ? null : this.gather.fireNear(this.player.x, this.player.y, 34) ? 'td-fire' : this.spotNear() ? 'td-spot' : this.treeNear() ? 'td-tree' : null;
    const state: EngineState = {
      hp: Math.round(this.hp), enemyHp: 0, nearby: gx === 'td-walker' || gx === 'td-underbell' ? gx : s ? s.station.id : gx,
      nearbyLabel: gx === 'td-walker' ? 'STRIKE THE TREE' : gx === 'td-underbell' ? 'STAND STILL' : s ? s.station.label : gx === 'td-fire' ? 'COOK' : gx === 'td-spot' ? 'FISH' : gx === 'td-tree' ? 'CHOP TREE' : undefined, nearbyKind: gx === 'td-walker' ? 'resource' : s?.station.kind ?? (gx ? 'resource' : undefined),
      x: Math.round(this.player.x), y: Math.round(this.player.y),
      area: this.level.placeName(this.player.x, this.player.y), areaId: 'infernal', facing: this.player.face, zone: this.zoneHere(),
      animation: this.player.moving ? 'run' : 'idle', delve: false, coins: 0, kills: 0,
      paused: this.paused, defeated: false, enemyDefeated: false, complete: false, message: this.message, ...(this.messageKey ? { messageKey: this.messageKey } : {}), ...(this.messageKey && this.messageVars ? { messageVars: this.messageVars } : {}),
    };
    this.options.onState(state);
  }

  // ── Walking to a point (A* over the tile grid, 8-way, no corner cutting) ──

  private walkTo(x: number, y: number, onArrive?: () => void): boolean {
    const route = this.route(this.player.x, this.player.y, x, y);
    if (!route) return false;
    this.path = route; this.arrive = onArrive ?? null; this.pathBest = Infinity; this.pathStall = 0;
    if (!route.length) { this.arrive = null; onArrive?.(); }
    return true;
  }
  private route(fx: number, fy: number, tx: number, ty: number): { x: number; y: number }[] | null {
    // The world has no edge: tiles are keyed by an offset pair, and the search gives up past a few thousand tiles.
    const K = 0x10000, O = 0x8000;
    const key = (c: number, r: number) => (c + O) * K + (r + O);
    const colOf = (k: number) => Math.floor(k / K) - O, rowOf = (k: number) => (k % K) - O;
    const at = (x: number, y: number) => [Math.floor(x / TILE), Math.floor((y - 1) / TILE)] as const;
    const [sc, sr] = at(fx, fy);
    let [ec, er] = at(tx, ty);
    const ok = (c: number, r: number) => this.level.walkable(c, r);
    if (!ok(ec, er)) {
      // Nearest walkable tile to the target (a tap on a roof or the river).
      let best: [number, number] | null = null, bd = 1e9;
      for (let r = er - 4; r <= er + 4; r++) for (let c = ec - 4; c <= ec + 4; c++) if (ok(c, r)) { const d = (c - ec) ** 2 + (r - er) ** 2; if (d < bd) { bd = d; best = [c, r]; } }
      if (!best) return null;
      [ec, er] = best;
    }
    const start = key(sc, sr), goal = key(ec, er);
    const g = new Map<number, number>([[start, 0]]), from = new Map<number, number>();
    const open: [number, number][] = [[0, start]];
    const h = (k: number) => Math.hypot(colOf(k) - ec, rowOf(k) - er);
    while (open.length) {
      open.sort((a, b) => a[0] - b[0]);
      const [, cur] = open.shift()!;
      if (cur === goal) break;
      const cc = colOf(cur), cr = rowOf(cur);
      for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const nc = cc + dc, nr = cr + dr;
        if (!ok(nc, nr) || (dc && dr && (!ok(cc + dc, cr) || !ok(cc, cr + dr)))) continue;
        const ni = key(nc, nr), ng = g.get(cur)! + (dc && dr ? 1.414 : 1);
        if (ng < (g.get(ni) ?? Infinity)) { g.set(ni, ng); from.set(ni, cur); open.push([ng + h(ni), ni]); }
      }
      if (g.size > 4000) break;
    }
    if (!g.has(goal)) return null;
    const pts: { x: number; y: number }[] = [];
    for (let k = goal; k !== start; k = from.get(k)!) pts.unshift({ x: colOf(k) * TILE + TILE / 2, y: rowOf(k) * TILE + TILE - 2 });
    // End on the exact spot asked for only when the feet fit there; else the last free tile's centre.
    if (pts.length && footFree(this.level, tx, ty)) pts[pts.length - 1] = { x: tx, y: ty };
    return pts;
  }

  // ── Input ──────────────────────────────────────────────────────────────────

  private bindInput(): void {
    // A field has the keyboard (chat, a whisper, a name, the Map's search): the world hears nothing typed into it
    // (owner's player notes 2026-10-21: "typing in chat moves the character"). Checked on the event's target AND on
    // document.activeElement, and while an IME is composing, so every field to come is covered without a list.
    const editable = (el: EventTarget | Element | null): boolean => el instanceof HTMLElement && (el.matches('input, textarea, select') || el.isContentEditable);
    const typing = (e: KeyboardEvent): boolean => e.isComposing || editable(e.target) || (typeof document !== 'undefined' && editable(document.activeElement));
    // Keys are read through the keymap (shared/keys): what a code means is the player's binding, held movement is kept
    // as the action ('up'…'right'), so a rebound key releases cleanly.
    const MOVES = ['up', 'down', 'left', 'right'];
    const onKey = (down: boolean) => (e: KeyboardEvent) => {
      const act = e.ctrlKey || e.metaKey || e.altKey ? null : actionFor(this.binds, e.code);
      // A key let go is always let go (even into a field, even paused): nothing stays held down.
      if (!down) { if (act) this.keys.delete(act); if (act === 'attack') this.mobs.attacking = false; return; }
      if (typing(e) || this.paused || !act) return;
      // Space and E on a focused button or link press it (a banner, a menu), never the world's attack or use.
      if ((e.code === 'Space' || e.code === 'Enter' || act === 'interact') && (e.target as HTMLElement | null)?.closest?.('button, a, [role="button"], [contenteditable]')) return;
      // E opens the stall in reach (the side view handled E inside its own engine). Enter is the chat's (the HUD).
      if (down && !e.repeat && act === 'interact' && (this.nearby || this.walkerNear() || this.mobs.corpseNear(this.player.x, this.player.y) || this.gatherNear() || this.mobs.dropNear(this.player.x, this.player.y) || this.sharedNear())) { e.preventDefault(); this.interact(); return; }
      if (act === 'pickup') { if (down && !e.repeat) { e.preventDefault(); this.pickNearest(); } return; }
      if (act === 'attack') { e.preventDefault(); this.mobs.attacking = down; return; }
      const slot = /^skill([1-8])$/.exec(act);
      if (slot) { if (down && !e.repeat) { const why = this.useAbility(slot[1]); if (why) this.say(`play.td.ability.${why}`); } return; }
      if (!MOVES.includes(act)) return;
      if (down) { this.keys.add(act); this.path = []; } else this.keys.delete(act);
    };
    const kd = onKey(true), ku = onKey(false);
    window.addEventListener('keydown', kd); window.addEventListener('keyup', ku);
    this.unbind.push(() => window.removeEventListener('keydown', kd), () => window.removeEventListener('keyup', ku));
    // Alt held shows every piece's name plate (Diablo II); a field keeps its own Alt.
    const alt = (on: boolean) => (e: KeyboardEvent) => { if (e.key !== 'Alt' || (on && typing(e))) return; if (on) e.preventDefault(); this.lootLabels = on; };
    const ad = alt(true), au = alt(false);
    window.addEventListener('keydown', ad); window.addEventListener('keyup', au);
    this.unbind.push(() => window.removeEventListener('keydown', ad), () => window.removeEventListener('keyup', au));
    // Focus going into a field, or away from the window, lets go of every held key and the held attack.
    const release = () => { this.keys.clear(); this.mobs.attacking = false; this.lootLabels = false; };
    const focusIn = (e: FocusEvent) => { if (editable(e.target)) release(); };
    document.addEventListener('focusin', focusIn); window.addEventListener('blur', release);
    this.unbind.push(() => document.removeEventListener('focusin', focusIn), () => window.removeEventListener('blur', release));
    const c = this.canvas;
    // A right-click (desktop) on a pile lists it (RuneScape); the browser's own menu never opens over the world.
    const menu = (e: MouseEvent) => {
      e.preventDefault();
      if (this.paused) return;
      const { x: wx, y: wy } = this.toWorld(e.clientX, e.clientY);
      this.openPile(this.pileAtPoint(wx, wy), e.clientX, e.clientY);
    };
    c.addEventListener('contextmenu', menu);
    this.unbind.push(() => c.removeEventListener('contextmenu', menu));
    let pressedAt = 0;
    const down = (e: PointerEvent) => {
      if (this.paused) return;
      if (e.button === 2) return;
      pressedAt = performance.now();
      this.joy = { id: e.pointerId, sx: e.clientX, sy: e.clientY, x: e.clientX, y: e.clientY, active: false };
      try { c.setPointerCapture(e.pointerId); } catch { /* not capturable */ }
    };
    const move = (e: PointerEvent) => {
      if (!this.joy || this.joy.id !== e.pointerId) return;
      this.joy.x = e.clientX; this.joy.y = e.clientY;
      if (Math.hypot(e.clientX - this.joy.sx, e.clientY - this.joy.sy) > 12) { this.joy.active = true; this.path = []; }
    };
    const up = (e: PointerEvent) => {
      if (!this.joy || this.joy.id !== e.pointerId) return;
      const tap = !this.joy.active;
      this.joy = null;
      // A long-press (a finger held still ~½ s) on a pile lists it, as a right-click does.
      if (tap && e.pointerType !== 'mouse' && performance.now() - pressedAt > 450) {
        const { x: wx, y: wy } = this.toWorld(e.clientX, e.clientY);
        if (this.openPile(this.pileAtPoint(wx, wy), e.clientX, e.clientY)) return;
      }
      if (tap) this.tap(e.clientX, e.clientY);
    };
    c.addEventListener('pointerdown', down); c.addEventListener('pointermove', move);
    c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up);
    this.unbind.push(() => { c.removeEventListener('pointerdown', down); c.removeEventListener('pointermove', move); c.removeEventListener('pointerup', up); c.removeEventListener('pointercancel', up); });
  }
  /**
   * A screen point in the world: top-down the world point under it; iso the floor point under it (where a tap walks
   * to), the screen point itself kept for `rel` so a tap on anything standing (a body, a stall, a corpse) is judged
   * against its own projected foot.
   */
  private toWorld(clientX: number, clientY: number): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    if (optIso()) {
      const X = this.isoCam.x + (clientX - rect.left) * (this.canvas.width / Math.max(1, rect.width)) / this.scale;
      const Y = this.isoCam.y + (clientY - rect.top) * (this.canvas.height / Math.max(1, rect.height)) / this.scale;
      this.tapIso.X = X; this.tapIso.Y = Y;
      return worldOfIso(X, Y);
    }
    return {
      x: this.cam.x + (clientX - rect.left) * (this.canvas.width / Math.max(1, rect.width)) / this.scale,
      y: this.cam.y + (clientY - rect.top) * (this.canvas.height / Math.max(1, rect.height)) / this.scale,
    };
  }
  /**
   * Where on the page (CSS px) a world point is drawn: foot (x, y), `lift` px straight up, `dx` px across — top-down the
   * world point (x + dx, y − lift); iso the foot's projection, lifted on the screen. For the HUD's anchors and the specs.
   */
  private clientOf(x: number, y: number, lift = 0, dx = 0): { x: number; y: number } {
    const r = this.canvas.getBoundingClientRect(), k = Math.max(1, this.canvas.width) / Math.max(1, r.width), s = this.scale / k;
    if (optIso()) return { x: Math.round(r.left + (x - y + dx - this.isoCam.x) * s), y: Math.round(r.top + ((x + y) / 2 - lift - this.isoCam.y) * s) };
    return { x: Math.round(r.left + (x + dx - this.cam.x) * s), y: Math.round(r.top + (y - lift - this.cam.y) * s) };
  }
  /** Iso: the last tap's screen point (iso px). */
  private readonly tapIso = { X: 0, Y: 0 };
  /**
   * Iso: the last tap as seen against a thing standing with its foot at (fx, fy): the world point that would sit at the
   * tap's offset from that foot's projection if the view were top-down — so every top-down hit box (an upright box over
   * the foot) works unchanged.
   */
  private readonly tapRel = (fx: number, fy: number): { x: number; y: number } => ({ x: fx + this.tapIso.X - (fx - fy), y: fy + this.tapIso.Y - (fx + fy) / 2 });
  /** The tap's per-foot view in iso, nothing top-down (the hit tests then use the world point as they always did). */
  private rel(): ((fx: number, fy: number) => { x: number; y: number }) | undefined { return optIso() ? this.tapRel : undefined; }
  private stallAt(wx: number, wy: number): TdStall | undefined { return this.stallHit(wx, wy)?.s; }
  /** The stall under a point and how far the point is from its body (a giver's body, else the stall's foot): for comparing with a Keeper or a corpse under the same finger. */
  private stallHit(wx: number, wy: number): { s: TdStall; d: number } | undefined {
    // A tap on a task giver's body talks to them (a stall keeper's counter still opens the stall).
    // Iso: each point as seen against that stall's (or giver's) own foot (rel).
    const rel = this.rel(), at = (fx: number, fy: number) => rel ? rel(fx, fy) : { x: wx, y: wy };
    const giver = this.level.stalls.find(s => { if (!s.keeper || !s.station.id.startsWith('giver-')) return false; const q = at(s.keeper.x, s.keeper.y); return Math.abs(q.x - s.keeper.x) < up(10) && q.y > s.keeper.y - up(34) && q.y < s.keeper.y + 2; });
    if (giver) { const q = at(giver.keeper!.x, giver.keeper!.y); return { s: giver, d: Math.hypot(q.x - giver.keeper!.x, q.y - (giver.keeper!.y - 17)) }; }
    // Of the stalls under the finger the one whose foot is nearest wins (a fire and its shrine must not shadow each other).
    let hit: TdStall | undefined, best = Infinity;
    for (const s of this.level.stalls) {
      if (isBerth(s.station.id)) continue;
      const q = at(s.x, s.y);
      if (!(Math.abs(q.x - s.x) < 34 && q.y > s.y - (s.keeper ? up(46) : 46) && q.y < s.y + 16)) continue;
      const d = Math.hypot(q.x - s.x, q.y - (s.y - 14));
      if (d < best) { best = d; hit = s; }
    }
    return hit ? { s: hit, d: best } : undefined;
  }
  private tap(clientX: number, clientY: number): void {
    const { x: wx, y: wy } = this.toWorld(clientX, clientY);
    // A creature under the finger is the target (Tibia's click-to-attack): the Keeper closes in and swings.
    // Only one the Keeper can see (td-sight): a creature behind a wall is no target — the tap walks toward it instead.
    const rel = this.rel();
    const foe = this.mobs.mobAt(wx, wy, rel);
    if (foe && this.mobs.sees(foe)) { this.mobs.target = foe; this.chaseTimer = 0; return; }
    this.mobs.target = null;
    // A piece of loot under the finger (its body or its plate): walk to it and take it (only Gold comes by itself).
    // A corpse under the same finger wins when its body is nearer to the point (its window lists the same loot).
    // A tile with more than one thing on it (td-ground-pile.ts): its list opens, RuneScape-style, to take one or all.
    const pile = this.pileAtPoint(wx, wy);
    if (pile.length > 1 && !this.mobs.corpseAt(wx, wy, rel) && this.openPile(pile, clientX, clientY)) return;
    const loot = this.dropAtPoint(wx, wy);
    const under = loot && this.mobs.corpseAt(wx, wy, rel);
    const uq = under && rel ? rel(under.x, under.y) : { x: wx, y: wy }, lq = loot && rel ? rel(loot.x, loot.y) : { x: wx, y: wy };
    if (loot && !(under && Math.hypot(uq.x - under.x, uq.y - (under.y - corpseSize(under).body / 2)) < Math.hypot(lq.x - loot.x, lq.y - (loot.y - 6)))) { this.reachFor(loot.id); return; }
    // A shared ground item (protocol 6) under the finger — before the Keepers, it is the smaller target and often lies
    // at one's feet: walk to it, then the HUD reaches for it.
    const lying = this.shared.find(g => { const q = rel ? rel(g.x, g.y) : { x: wx, y: wy }; return Math.abs(q.x - g.x) < 9 && q.y > g.y - 12 && q.y < g.y + 5; });
    if (lying && this.options.onGroundTap) {
      const id = lying.id.slice('shared:'.length), reach = () => this.options.onGroundTap?.(id);
      // No way to its side (a wall, a Keeper standing on it): reach from here when close, as a corpse opens.
      if (!this.walkTo(lying.x, lying.y + 2, reach) && Math.hypot(lying.x - this.player.x, lying.y - this.player.y) <= CORPSE_REACH * 2) reach();
      return;
    }
    // Another Keeper under the finger: their card (name, class, level, Wave), and the Keeper stays where they are.
    // Several things can lie under one finger (a Keeper standing at a giver's side, a corpse by a stall): the nearest to
    // the point wins, the way stallAt picks the nearest foot. A Keeper tapped on their own body always wins; one the
    // finger only just missed (they glide between packets, and a thumb is wide) wins when nearer than the stall.
    const stall = this.stallHit(wx, wy);
    const peer = this.peers.nearest(wx, wy, PEER_SLOP, rel);
    // Keepers never block one another (owner 2026-10-26, Tibia-style): a tap on one while walking walks on through, and
    // a second tap on the Keeper whose card is up walks there; only a first tap from a standstill names them.
    const walking = this.path.length > 0 || this.player.moving;
    const again = !!peer && this.peerTapped?.id === peer.card.id && this.time - this.peerTapped.at < PEER_AGAIN_SECS;
    if (peer && this.options.onPeerTap && (peer.on || !stall || peer.d <= stall.d) && !walking && !again) {
      this.peerTapped = { id: peer.card.id, at: this.time };
      // S5: a tap on a Keeper picks it for the heals a moment (skills-100.md §3).
      this.mobs.pickAlly(peer.card.id);
      this.options.onPeerTap(peer.card); return;
    }
    if (peer && (walking || again)) { this.peerTapped = null; this.walkTo(wx, wy); return; }
    const cp = this.mobs.corpseAt(wx, wy, rel);
    if (cp) {
      const { body } = corpseSize(cp), cq = rel ? rel(cp.x, cp.y) : { x: wx, y: wy };
      if (!stall || Math.hypot(cq.x - cp.x, cq.y - (cp.y - body / 2)) <= stall.d) {
        const open = () => { this.openCorpse(cp.id); };
        // No way to its side (a wall): open it from where the Keeper stands if that is close, else walk as near as can be.
        if (!this.walkTo(cp.x, cp.y + 6, open)) { if (Math.hypot(cp.x - this.player.x, cp.y - this.player.y) <= CORPSE_REACH * 2) open(); else this.walkTo(cp.x, cp.y); }
        return;
      }
    }
    // A campfire under the finger: cook at it. A fishing spot's float: walk to its shore and cast.
    const fire = rel ? this.gather.fireNear(wx, wy, 10, (fx, fy) => { const q = rel(fx, fy); return { x: q.x, y: q.y + 4 }; }) : this.gather.fireNear(wx, wy + 4, 10);
    if (fire) { const src = { fire, x: fire.x, y: fire.y, range: false }; if (!this.walkTo(fire.x + (this.player.x < fire.x ? -14 : 14), fire.y + 2, () => this.beginCook(src))) this.beginCook(src); return; }
    const spot = this.spotAt(wx, wy);
    if (spot) { const go = () => this.beginFish(spot); if (!this.walkTo(spot.shore.x, spot.shore.y, go)) go(); return; }
    if (this.level === this.world && rel) {
      // Iso: a tree stands up from its foot; look down the screen from the tap for a foot whose trunk or crown it hit.
      for (let dY = 0; dY <= 48; dY += 4) {
        const g = worldOfIso(this.tapIso.X, this.tapIso.Y + dY), c = Math.floor(g.x / TILE), r = Math.floor(g.y / TILE), o = this.world.treeAt(c, r);
        if (!o) continue;
        const q = rel(o.x, o.y);
        if (Math.abs(q.x - o.x) < 14 && q.y > o.y - 50 && q.y < o.y + 4) { this.walkTo(o.x, o.y + 12, () => this.startChop(c, r, o.x, o.y)); return; }
      }
    } else if (this.level === this.world) {
      const tc = Math.floor(wx / TILE), tr = Math.floor((wy + 6) / TILE);
      for (const [c, r] of [[tc, tr], [tc, tr + 1], [tc, tr + 2]]) {
        const o = this.world.treeAt(c, r);
        if (o) { this.walkTo(o.x, o.y + 12, () => this.startChop(c, r, o.x, o.y)); return; }
      }
    }
    const hit = stall?.s;
    if (hit) { this.walkTo(hit.x, hit.y + 10, () => this.use(hit)); return; }
    this.walkTo(wx, wy);
  }

  // ── Minimap (the round compass in the HUD's top-right, like the references) ──

  /** Draw the town round the Keeper into a small square canvas (the HUD clips it round). */
  drawMinimap(target: HTMLCanvasElement): void {
    const c = target.getContext('2d');
    if (!c) return;
    const W = target.width, H = target.height, k = Math.max(2, Math.round(W / 24));   // ~24 tiles across
    const span = Math.ceil(W / k / 2) + 1;
    const pc = Math.floor(this.player.x / TILE), pr = Math.floor(this.player.y / TILE);
    const ox = W / 2 - (this.player.x / TILE - pc) * k, oy = H / 2 - (this.player.y / TILE - pr) * k;
    const col: Partial<Record<Ground, string>> = { grass: PAL.grass[0], flowers: PAL.grass[1], dirt: PAL.dirt[0], cobble: PAL.cobble[0], sand: PAL.sand[0], plank: PAL.plank[0], water: PAL.water[0], ember: PAL.ember[0], cave: '#6a564c', rock: '#1d1720', moss: PAL.moss[1], flagstone: PAL.temple[1], vinewall: '#2c3a2c', canopy: PAL.jungle[2], bark: PAL.bark[2], mire: PAL.mire[1], wetstone: PAL.wetstone[1], blackwater: '#202c38', drownwall: '#1f252b', boardwalk: PAL.boardwalk[3] };
    c.imageSmoothingEnabled = false;
    // The ground round the Keeper, sampled from the world each time (it has no edge to pre-paint).
    for (let r = -span; r <= span; r++) for (let q = -span; q <= span; q++) {
      c.fillStyle = col[this.level.ground(pc + q, pr + r)] ?? PAL.grass[0];
      c.fillRect(Math.floor(ox + q * k - k / 2), Math.floor(oy + r * k - k / 2), k, k);
    }
    const toX = (x: number) => Math.round(W / 2 + (x - this.player.x) / TILE * k), toY = (y: number) => Math.round(H / 2 + (y - this.player.y) / TILE * k);
    const reach = span * TILE;
    for (const o of this.level.objectsIn(this.player.x - reach, this.player.y - reach, this.player.x + reach, this.player.y + reach)) {
      if (o.kind !== 'building' && o.kind !== 'tree') continue;
      const w = (o.block?.w ?? 1) * k, h = (o.block?.h ?? 1) * k;
      c.fillStyle = o.kind === 'building' ? PAL.roofRed[2] : PAL.leaf[2];
      c.fillRect(toX(o.x) - Math.floor(w / 2), toY(o.y) - h, w, h);
    }
    const dot = (x: number, y: number, r: number, fill: string) => {
      const sx = toX(x), sy = toY(y);
      c.fillStyle = PAL.outline; c.fillRect(sx - r - 1, sy - r - 1, r * 2 + 2, r * 2 + 2);
      c.fillStyle = fill; c.fillRect(sx - r, sy - r, r * 2, r * 2);
    };
    for (const st of this.level.stalls) dot(st.x, st.y, Math.max(1, k >> 1), PAL.glow);
    if (this.level === this.world) for (const kp of this.keepers) if (kp.kid && this.taskMarks[kp.kid]) dot(kp.x, kp.y, Math.max(2, k - 1), this.taskMarks[kp.kid] === '?' ? '#ffd27a' : '#f3e7cf');
    if (this.level === this.world) for (const f of this.folk) { c.fillStyle = 'rgba(42,26,36,.55)'; c.fillRect(toX(f.x), toY(f.y), Math.max(1, k >> 1), Math.max(1, k >> 1)); }
    this.miniMobs(dot, reach);
    // Party members (protocol 3): a gold mark where they stand, or a pip on the rim pointing their way.
    const area = this.peerArea();
    for (const m of this.peers.partyWhere()) {
      if (m.area !== area) continue;
      const dx = (m.x - this.player.x) / TILE * k, dy = (m.y - this.player.y) / TILE * k, lim = W / 2 - 4;
      const f = Math.max(Math.abs(dx), Math.abs(dy)) > lim ? lim / Math.max(Math.abs(dx), Math.abs(dy)) : 1;
      dot(this.player.x + dx * f / k * TILE, this.player.y + dy * f / k * TILE, Math.max(2, k - 1), PARTY_PLATE);
    }
    dot(this.player.x, this.player.y, Math.max(2, k - 1), '#ffffff');
  }

  /**
   * The creatures round the Keeper on the minimap (owner's player notes 2026-10-21): a red dot each, a champion blue and
   * a unique gold (their aura tones, td-elites ELITE_TONES) and a size bigger, a boss bigger still with a pale heart. In
   * the dark (a dungeon floor, or night past half) only what the Keeper's own light reaches shows. Capped at MINI_MOBS.
   */
  private miniMobs(dot: (x: number, y: number, r: number, fill: string) => void, reach: number): void {
    const p = this.player, dark = this.level.dark || this.darkness > .5;
    const sight = dark ? this.ownLight().r * 1.5 : reach;
    let n = 0;
    for (const m of this.mobs.mobs) {
      if (m.hp <= 0 || Math.abs(m.x - p.x) > sight || Math.abs(m.y - p.y) > sight) continue;
      if (dark && Math.hypot(m.x - p.x, m.y - p.y) > sight) continue;
      if (++n > MINI_MOBS) break;
      const boss = m.def.rank === 'boss', elite = m.elite?.rank;
      if (boss) { dot(m.x, m.y, 3, '#b0283a'); dot(m.x, m.y, 1, '#ffe7e0'); }
      else if (elite) dot(m.x, m.y, 2, ELITE_TONES[elite].body);
      else dot(m.x, m.y, 1, '#e0453a');
    }
  }

  // ── Fireflies: dusk and night, round the trees and the flower beds (the references' summer evenings) ──

  private drawFireflies(): void {
    const night = Math.max(this.darkness, this.dusk * .6);
    if (night < .25) return;
    const c = this.ctx, s = this.scale, cam = this.cam;
    c.setTransform(1, 0, 0, 1, 0, 0);
    let n = 0;
    for (const o of this.visible) {
      if (o.kind !== 'tree') continue;
      for (let j = 0; j < 3; j++) {
        const seed = (n++ * 7.31) % 6.283;
        const t = this.time * (.35 + (j * .13)) + seed * 3;
        const wx = o.x + Math.sin(t + j) * 18 + Math.sin(t * 2.3) * 4, wy = o.y - 18 - j * 7 + Math.cos(t * .8 + seed) * 10;
        // Iso: over the tree's foot projected, as high above it as the top-down glow is.
        const ic = this.isoCam, sx = this.iso ? (wx - o.y - ic.x) * s : (wx - cam.x) * s, sy = this.iso ? ((wx + o.y) / 2 - (o.y - wy) - ic.y) * s : (wy - cam.y) * s;
        if (sx < -10 || sy < -10 || sx > this.canvas.width + 10 || sy > this.canvas.height + 10) continue;
        const blink = Math.max(0, Math.sin(this.time * (1.7 + j * .4) + seed * 5));
        if (blink < .15) continue;
        c.globalAlpha = blink * Math.min(1, (night - .25) * 2);
        c.fillStyle = '#fff6a8'; c.fillRect(Math.round(sx), Math.round(sy), s, s);
        c.globalAlpha *= .35; c.fillStyle = '#ffd27a'; c.fillRect(Math.round(sx - s), Math.round(sy - s), s * 3, s * 3);
      }
    }
    c.globalAlpha = 1;
  }

  // ── Townsfolk ──────────────────────────────────────────────────────────────

  /** The town's people: its keepers behind their stalls, its townsfolk on its streets. */
  private populate(): void {
    this.keepers.length = 0; this.folk.length = 0; this.streets.length = 0;
    // Every keeper on the continent: the capital's stalls and the villages' own (Cinderport, Ashgrove…).
    const seen = new Set<string>();
    for (const s of this.world.stalls) {
      // One person per keeper (a stall keeper who gives tasks has a second spot to talk from, beside the counter).
      if (!s.keeper || seen.has(s.keeper.id)) continue;
      seen.add(s.keeper.id);
      const npc = NPC_LOOKS[s.keeper.id];
      // A giver with no portrait of their own gets a look seeded by their id (the same face every visit).
      let h = 0; for (const ch of s.keeper.id) h = (Math.imul(h, 31) + ch.charCodeAt(0)) >>> 0;
      const rand = () => { h = (h + 0x6D2B79F5) >>> 0; let t = Math.imul(h ^ (h >>> 15), h | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
      const painter = npc ? new KeeperPainter(npc.look, npc.gear, npc.garb) : new KeeperPainter(randomLook(rand));
      this.keepers.push({ painter, x: s.keeper.x, y: s.keeper.y, face: 1, dir: 'down', name: s.keeper.name, moving: false, t: Math.random() * 4, kid: s.keeper.id });
    }
    this.spawnFolk();
  }
  private spawnFolk(): void {
    // A Waystone camp (an act's section, td-sections.ts) is safe ground, not a town: nobody lives there.
    if (this.world.def.townKind === 'camp') return;
    const m = this.map;
    for (let i = 0; i < m.ground.length; i++) {
      const g = m.ground[i];
      if (m.walkable[i] && (g === 'cobble' || g === 'plank' || g === 'dirt')) this.streets.push(i);
    }
    if (!this.streets.length) return;
    // Seeded, so the square looks the same on every visit (and in every screenshot).
    let a = 0x5eed;
    const rand = () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), a | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    for (let n = 0; n < FOLK; n++) {
      const i = this.streets[Math.floor(rand() * this.streets.length)];
      const x = (i % m.cols) * TILE + TILE / 2, y = Math.floor(i / m.cols) * TILE + TILE - 2;
      // Not on top of the Keeper's arrival spot.
      if (Math.hypot(x - m.spawn.x, y - m.spawn.y) < 40) { n--; continue; }
      this.folk.push({ painter: new KeeperPainter(randomLook(rand)), x, y, face: rand() < .5 ? -1 : 1, dir: 'down', moving: false, t: rand() * 4, path: [], wait: rand() * 4 });
    }
  }
  private updateFolk(dt: number): void {
    const m = this.map;
    for (const f of this.folk) {
      f.t += dt;
      if (!f.path.length) {
        f.moving = false;
        f.wait -= dt;
        if (f.wait > 0) continue;
        // Somewhere new: often a stall (browsing the market), otherwise any street within a few tiles' stroll.
        let tx: number, ty: number;
        if (Math.random() < .35 && m.stalls.length) { const s = m.stalls[Math.floor(Math.random() * m.stalls.length)]; tx = s.x + (Math.random() * 24 - 12); ty = s.y + 12; }
        else { const i = this.streets[Math.floor(Math.random() * this.streets.length)]; tx = (i % m.cols) * TILE + TILE / 2; ty = Math.floor(i / m.cols) * TILE + TILE - 2; }
        if (Math.hypot(tx - f.x, ty - f.y) > 260) { f.wait = .5; continue; }
        f.path = this.route(f.x, f.y, tx, ty) ?? [];
        f.wait = 1.5 + Math.random() * 4;
        if (!f.path.length) continue;
      }
      const p = f.path[0], dx = p.x - f.x, dy = p.y - f.y, d = Math.hypot(dx, dy);
      if (d < 2) { f.path.shift(); if (!f.path.length) { f.moving = false; f.dir = 'down'; } continue; }
      const vx = dx / d, vy = dy / d, step = Math.min(d, FOLK_SPEED * dt);
      f.x += vx * step; f.y += vy * step; f.moving = true;
      if (Math.abs(vx) > .2) f.face = vx < 0 ? -1 : 1;
      f.dir = Math.abs(vy) > Math.abs(vx) * 1.2 ? (vy > 0 ? 'down' : 'up') : 'side';
    }
  }

  // ── The fight ──────────────────────────────────────────────────────────────

  /**
   * The phase specs' showcase (`?phase=night|eclipse`): the Keeper steps onto open grass outside the square and a few
   * of that sky's creatures stand calm round him — real MobSystem creatures, night-hardened or Eclipse-touched.
   */
  private layPhaseShowcase(kind: 'night' | 'eclipse'): void {
    this.fxPhaseLaid = true;
    const p = this.player, pc = Math.floor(p.x / TILE), pr = Math.floor(p.y / TILE);
    const open = (c0: number, r0: number) => { for (let dr = -6; dr <= 4; dr++) for (let dc = -11; dc <= 11; dc++) if (!this.level.walkable(c0 + dc, r0 + dr)) return false; return true; };
    search: for (let rad = 6; rad <= 44; rad += 2) for (let k = 0; k < 24; k++) {
      const c = pc + Math.round(Math.cos(k / 24 * Math.PI * 2) * rad), r = pr + Math.round(Math.sin(k / 24 * Math.PI * 2) * rad);
      if (this.world.inTown(c, r)) continue;
      if (open(c, r)) { p.x = c * TILE + TILE / 2; p.y = r * TILE + TILE; break search; }
    }
    const wide = this.cam.w >= 320, calm = (m: Mob) => { m.def = { ...m.def, sight: 0 }; m.wait = 1e9; };
    const lay = (type: string, dx: number, dy: number, touched: 'lone' | 'unique' | null) => {
      const def = MOBS[type];
      if (!def) return;
      const night = hardened({ ...def, sight: 0 }, kind);
      if (!touched) { calm(this.mobs.place(`fx-phase:${type}:${dx}`, night, p.x + dx, p.y + dy)); return; }
      const pack = touched === 'lone' ? touchPack(null, touchedRandom(`fx|${type}`)) : touchPack(makePack('unique', ['cursed'], 'Duskclaw the Unlit', 2), touchedRandom(`fx|${type}`));
      this.mobs.spawnPack(`fx-phase:${type}:${dx}`, night, p.x + dx, p.y + dy, pack).forEach(calm);
    };
    if (kind === 'night') {
      // The night table's creatures: the dead walk the Emberwood, beside a night-hardened wolf.
      lay('bone-walker', wide ? 70 : 0, wide ? -4 : 80, null);
      lay('ash-wolf', wide ? -70 : -40, wide ? -4 : -70, null);
      lay('bone-walker', wide ? -30 : 40, wide ? 40 : -70, null);
      // One out past the light: a silhouette and two lit eyes (the darkness pass's fair-fight rule).
      lay('ash-wolf', wide ? 190 : -30, wide ? 70 : 190, null);
    } else {
      // Eclipse-touched: a lone champion with its dark corona, and a touched unique leading its minions.
      lay('ash-wolf', wide ? 84 : 0, wide ? -4 : 92, 'lone');
      lay('bone-walker', wide ? -84 : 0, wide ? -4 : -80, 'unique');
    }
  }

  /**
   * The Seam Eater (td-seam.ts): under an eclipse, on the surface, it rises at the continent's rift when the Keeper comes
   * near (unless it already fell this eclipse); it leaves when the eclipse ends; its fall is the kill path's (onKill:
   * the Bestiary, XP, the tier it opens, its unique). The canvas says where it stands (`data-seam`).
   */
  private updateSeam(phase: SkyPhase): void {
    const m = this.seam;
    if (m && !this.mobs.mobs.includes(m)) {
      // It fell (its life gone), or the Keeper left the ground it stood on (it rises again when he comes back).
      if (m.hp <= 0) { this.seamSlain = true; this.seamLast = 'slain'; this.say('play.seam.slain'); }
      else this.seamLast = '';
      this.seam = null;
    }
    if (this.seam && seamLeaves(phase)) {
      this.mobs.banish(this.seam);
      this.seam = null; this.seamLast = 'gone';
      this.say('play.seam.gone');
    }
    // A new eclipse, a new rising.
    if (phase !== 'eclipse') this.seamSlain = false;
    if (!this.fxSeam && !this.seam && this.level === this.world) {
      const rift = this.riftHere();
      const dist = rift ? Math.hypot(rift.x - this.player.x, rift.y - this.player.y) / TILE : Infinity;
      if (rift && seamRises({ phase, surface: true, slain: this.seamSlain, up: false, dist })) this.raiseSeam(rift.x, rift.y, false);
    }
    const now = this.seam ? (this.seam.halved ? 'half' : 'risen') : this.seamLast;
    if (now !== this.seamSeen) { this.seamSeen = now; this.canvas.setAttribute('data-seam', now); }
  }
  /** This continent's rift (its standing stones, td-seam riftTile), in world px; null when it has none. */
  private riftHere(): { x: number; y: number } | null {
    const id = this.world.continent;
    if (!this.rifts.has(id)) {
      const at = riftPlace(this.world.def), t = at ? riftTile(this.world, at) : null;
      this.rifts.set(id, t ? { x: t.c * TILE + TILE / 2, y: t.r * TILE + TILE } : null);
    }
    return this.rifts.get(id) ?? null;
  }
  /** The tear opens and the Eater climbs out at (x, y), at its continent's fixed level (td-zones SEAM_LEVELS); Glim warns, the strip says so. */
  private raiseSeam(x: number, y: number, calm: boolean): Mob {
    // Its rift's fixed level (td-zones SEAM_LEVELS), never the Keeper's: Ember Isle's is the one a starter runs from.
    const def = seamEaterAt(MOBS[SEAM_ID], seamLevelFor(this.world.continent));
    const m = this.mobs.place(`seam:${this.world.continent}:${Math.round(this.time)}`, calm ? { ...def, sight: 0 } : def, x, y);
    if (calm) m.wait = 1e9;
    this.seam = m;
    this.mobs.effects.push({ kind: 'wave', el: 'shadow', r: 64, x, y, age: 0, life: .8, dir: 1 });
    this.say('play.seam.rise');
    this.options.onGlimCue?.({ kind: 'seam' });
    return m;
  }
  /** The seam specs' showcase (`?fxseam=1`): the Keeper a few steps from this continent's rift, the Eater risen calm on it. */
  private laySeamShowcase(): void {
    this.fxSeamLaid = true;
    const p = this.player, rift = this.riftHere();
    if (!rift) return;
    // The nearest open, unsafe tile 5–9 tiles south of the tear (the Keeper's own ground), so both stand in one view.
    const rc = Math.floor(rift.x / TILE), rr = Math.floor(rift.y / TILE);
    // Close enough that the whole of it fits in the view over him (it stands six tiles tall), else further off.
    const near: [number, number][] = [[0, 3], [0, 4], [4, 3], [-4, 3], [5, 2], [-5, 2], [6, 3], [-6, 3], [0, 5]];
    for (let dr = 6; dr <= 10; dr++) for (const dc of [0, 1, -1, 2, -2, 3, -3]) near.push([dc, dr]);
    for (const [dc, dr] of near) {
      const c = rc + dc, r = rr + dr;
      if (this.level.walkable(c, r) && !this.world.safeAt(c, r)) { p.x = c * TILE + TILE / 2; p.y = r * TILE + TILE; break; }
    }
    this.path = []; this.arrive = null;
    this.mobs.mobs.length = 0; this.mobs.target = null;
    this.raiseSeam(rift.x, rift.y, true);
    const seam = (): Mob | null => (this.seam && this.mobs.mobs.includes(this.seam) ? this.seam : null);
    (window as unknown as Record<string, unknown>)['__tdSeam'] = {
      tell: (kind: 'breath' | 'rend') => { const m = seam(); if (m) this.mobs.provoke(m, kind); return !!m; },
      half: () => { const m = seam(); if (!m) return false; this.mobs.wound(m, Math.max(1, m.hp - Math.floor(m.def.hp * .5) + 1)); return !!m.halved; },
      kill: () => { const m = seam(); if (!m) return false; this.mobs.smite(m); return true; },
      hold: (on: boolean) => { this.fxFrozen = !!on; },
      // The Keeper steps aside (out of the cone, out of the rings), as a player would in the tell.
      step: (dx: number, dy: number) => { const p = this.player; if (this.level.walkable(Math.floor((p.x + dx) / TILE), Math.floor((p.y + dy) / TILE))) { p.x += dx; p.y += dy; } this.path = []; return { x: Math.round(p.x), y: Math.round(p.y) }; },
      hp: () => Math.round(this.hp),
      // Everything near stands calm (its summons too), so a photograph holds still.
      calm: () => { for (const o of this.mobs.mobs) { o.def = { ...o.def, sight: 0 }; o.wait = 1e9; o.wander = null; } return this.mobs.mobs.length; },
      state: () => { const m = seam(); return m ? { up: true, hp: m.hp, max: m.def.hp, level: m.def.level, halved: !!m.halved, x: Math.round(m.x), y: Math.round(m.y), calls: this.mobs.calls.length, touched: this.mobs.mobs.filter(o => o.key.startsWith(`${m.key}:call`) && o.elite?.affixes.includes('eclipse-touched')).length } : { up: false, slain: this.seamSlain }; },
    };
  }

  /** The shared creatures alone (a host with a menu open): they move, fight the others and stream; this Keeper is away. */
  private updateShared(dt: number): void {
    this.coop.before(dt, this.peerArea(), this.peers.drawn.filter(p => this.peers.party.has(p.id)).map(p => ({ id: p.id, x: p.x, y: p.y })));
    this.peers.step(dt, this.peerArea(), this.player, this.still);
    this.mobs.selfAway = true;
    try { if (!this.fxFreeze) this.mobs.update(dt); } finally { this.mobs.selfAway = false; }
    this.fightFx(dt);
    this.coop.after(dt);
    this.tickPals(dt);
    this.lifeFrame();
  }

  // ── Protocol 10: the life the room keeps (play/world/keeper-life.ts, life-mirror.ts) ──
  /** Protocol 10: the room lays this Keeper's statuses on its creatures (and tells it what it refused). */
  setRoomStatus(on: boolean): void { this.coop.setStatusOn(on); }
  /** The room keeps this Keeper's life (the HUD: connected to a protocol-10 room that said so), or no longer. */
  /**
   * The room hunts this Keeper's summons (`/join` `kin`): its raised skeletons go to the room with its companions list
   * (even alone in the area), their blows name them, and a bite on one lands when the room says (td-mobs kinBitten).
   */
  private roomKin = false;
  setRoomKin(on: boolean): void { this.roomKin = on; }
  setRoomLife(on: boolean): void {
    if (on === !!this.life) return;
    if (on) { this.life = new LifeMirror(); this.lifeMark = this.hp; this.lifeBiteLocal = 0; this.lifeHurt = 0; this.lifeFrac = 0; this.lifeGuardSent = ''; this.roomMax = 0; }
    else { this.life = null; this.roomDown = false; this.roomMax = 0; }
    this.canvas.setAttribute('data-room-life', on ? 'on' : '');
  }
  /** A room's blow: the room cut `cut`; the screen lands it through its own wards and claims the difference. */
  private roomBite(cut: number, land: () => void): void {
    if (!this.life) { land(); return; }
    const before = this.lifeBiteLocal;
    this.inRoomBite = true;
    try { land(); } finally { this.inRoomBite = false; }
    const local = this.lifeBiteLocal - before, d = Math.round(cut - local);
    if (d > 0) this.life.claim('soak', d); else if (d < 0) this.life.claim('hurt', -d);
  }
  /** What moved the life since the last look that the room did not see: a heal (regen, leech, a skill) or harm. */
  private lifeAccount(): void {
    if (!this.life) return;
    const healed = this.hp - this.lifeMark + this.lifeBiteLocal + this.lifeHurt + this.lifeFrac;
    const whole = Math.trunc(healed);
    this.lifeFrac = healed - whole;
    if (whole > 0) this.life.claim('heal', whole); else if (whole < 0) this.life.claim('hurt', -whole);
    if (this.lifeHurt >= 1) this.life.claim('hurt', this.lifeHurt);
    this.lifeMark = this.hp; this.lifeBiteLocal = 0; this.lifeHurt = 0;
  }
  /** Each frame: account, and send what is due (the guard when it changed; claims at most every 150 ms). */
  private lifeFrame(): void {
    if (!this.life || !this.options.onLife) return;
    this.lifeAccount();
    const g = { m: Math.round(this.maxHp), d: Math.round(this.mobs.defense), r: ELEMENTS.map(el => Math.max(-200, Math.min(100, Math.round(this.mobs.resists[el] ?? 0)))) };
    const key = `${g.m}|${g.d}|${g.r.join(',')}`;
    const now = performance.now();
    // In a fight the room hears every 150 ms; out of it (regeneration) once a second; a potion or a wake at once.
    const gap = this.life.urgent ? 0 : this.time - this.lastHurt < 5 ? 150 : 1000;
    const allies = this.mobs.allyOut.length > 0;
    if (this.lifeBusy || (!this.life.queued && !allies && key === this.lifeGuardSent) || now - this.lifeSentAt < (allies ? Math.min(gap, 150) : gap)) return;
    const life = this.life, c = life.drain(now), send = key !== this.lifeGuardSent;
    // S5: what this Keeper laid on others goes in the same breath (the room weighs each: ally-claims.ts).
    const a = this.mobs.allyOut.splice(0, ALLY_CLAIMS_PER_SEND);
    this.lifeBusy = true; this.lifeSentAt = now;
    void this.options.onLife({ ...(send ? { g } : {}), c, ...(a.length ? { a } : {}) }).then(me => {
      if (this.life !== life) return;
      if (!me) { life.requeue(c); return; }
      if (send) this.lifeGuardSent = key;
      this.allyAnswers(a, me.a);
      this.lifeHeard(me);
    }, () => { if (this.life === life) life.requeue(c); }).finally(() => { this.lifeBusy = false; });
  }
  /** S5: the room's answer to this Keeper's ally claims: a heal's life counted; a refusal said over the ally. */
  private allyAnswers(sent: readonly AllyClaim[], got: readonly (number | string)[] | undefined): void {
    if (!got) return;
    sent.forEach((c, i) => {
      const r = got[i];
      if (typeof r === 'number') { if (c.k === 'heal') this.allyHealSent += r; return; }
      const who = this.peers.drawn.find(p => p.id === c.to);
      const why = r === 'far' ? this.options.cueText?.('far') ?? '' : '';
      if (who && why) this.mobs.floaters.push({ x: who.x, y: who.y - 40, text: why, color: '#e8e1cf', age: 0 });
    });
    this.canvas.setAttribute('data-ally-sent', `${this.allyHealSent}`);
  }
  /** The room's word on this Keeper's life (a snapshot's `me`, a claim's answer). */
  private lifeHeard(me: LifeView): void {
    if (!this.life) return;
    this.lifeAccount();
    const v = this.life.reconcile(me, performance.now());
    if (v === null) return;
    this.roomMax = me.m;
    this.canvas.setAttribute('data-room-hp', `${me.h}/${me.m}`);
    if (me.d) { if (!this.roomDown && !this.waking && me.q >= this.wakeQ) { this.roomDown = true; this.fallNow(); } return; }
    if (this.waking || this.roomDown) return;
    this.hp = Math.max(1, Math.min(this.maxHp, me.m, v));
    this.lifeMark = this.hp;
  }
  /** The room holds a Keeper down: this one falls (its own word follows in `me`); another near is shown fallen. */
  private coopDown(to: string, x: number, y: number, self: boolean): void {
    if (self) { if (this.life && !this.roomDown && !this.waking) { this.roomDown = true; this.fallNow(); } return; }
    this.options.onPeerDown?.(to, x, y);
    // S5: a fallen one near — a Lanternwright's Rekindle may stand it up where it fell, a while.
    this.mobs.fallenAllies.set(to, { x, y, at: Date.now() });
  }
  /**
   * S5: another Keeper laid something on this one (the room weighed it). The fight mirrors it (MobSystem.allyLaid); a
   * Rekindle stands this Keeper up where it fell — out of the wake, at the share it was given — and the fall's cost is
   * undone (the HUD: the purse and the debt).
   */
  private allyEvent(e: { a: string; by: string; s: string; n: number; t?: number; f?: number; x?: number; y?: number }): void {
    this.mobs.allyLaid(e);
    this.canvas.setAttribute('data-ally-healed', `${this.mobs.allyHealed}`);
    if (e.a !== 'rekindle') return;
    const back = this.lastFallAt;
    this.waking = null; this.roomDown = false;
    if (back) this.restoreWhereabouts(back);
    this.path = []; this.arrive = null;
    this.hp = Math.max(1, Math.round(this.maxHp * Math.max(5, Math.min(70, e.n)) / 100));
    this.lifeMark = this.hp; this.lifeBiteLocal = 0; this.lifeHurt = 0;
    this.lastFallAt = null;
    this.markHearth();
    this.canvas.setAttribute('data-rekindled', `${(Number(this.canvas.getAttribute('data-rekindled')) || 0) + 1}`);
    this.options.onRekindle?.();
  }
  /** S5: the Keepers near this one that its heals and guards can reach, with their life as the room keeps it. */
  private feedAllies(): void {
    if (!this.life) { this.mobs.allies = []; this.mobs.allyOut.length = 0; return; }
    const p = this.player, out: AllyNear[] = [];
    for (const pe of this.peers.drawn) {
      if (Math.hypot(pe.x - p.x, pe.y - p.y) > ALLY_SEEN_TILES * TILE) continue;
      const l = this.allyLife.get(pe.id);
      out.push({ id: pe.id, x: pe.x, y: pe.y, h: l?.h ?? 1, m: l?.m ?? 1, down: l?.d ?? false });
    }
    this.mobs.allies = out;
  }
  /** The e2e's view of the allies: who this screen sees, the heals it sent and was given, the fallen it knows. */
  allyView(): { allies: AllyNear[]; sent: number; healed: number; fallen: string[]; bondT: number; gateT: number; song: boolean; kneel: boolean } {
    return { allies: this.mobs.allies.map(a => ({ ...a })), sent: this.allyHealSent, healed: this.mobs.allyHealed, fallen: [...this.mobs.fallenAllies.keys()], bondT: this.mobs.bondT, gateT: this.mobs.gateT, song: !!this.mobs.song, kneel: !!this.mobs.kneel };
  }
  /** The e2e's view of the life the room keeps: the room's word, claims in flight, round trips (ms). */
  lifeView(): { on: boolean; hp: number; room: LifeView | null; inFlight: number; rtt: number[]; down: boolean } {
    return { on: !!this.life, hp: Math.round(this.hp), room: this.life?.room ?? null, inFlight: this.life?.inFlight ?? 0, rtt: [...(this.life?.rtt ?? [])], down: this.roomDown };
  }

  private updateFight(dt: number): void {
    // The sky as a rule (td-phases.ts): a pinned `?hour=` stands for its own phase, so a picture never meets the real sky.
    const phase = this.pinned !== null ? phaseOfHour(this.pinned) : this.skyPhase;
    this.mobs.setPhase(phase, this.level === this.world);
    if (phase !== this.phaseSeen) { this.phaseSeen = phase; this.canvas.setAttribute('data-phase', phase); }
    if (this.fxPhase && !this.fxPhaseLaid && this.time > .5 && this.level === this.world) this.layPhaseShowcase(this.fxPhase);
    // After Glim's welcome line has had its say, so the warning is not lost under it.
    if (this.fxSeam && !this.fxSeamLaid && this.time > 6 && this.level === this.world) this.laySeamShowcase();
    // Shared creatures (td-coop.ts): this Keeper's part in its area now, the others of the party as prey on the host,
    // the host's creatures placed on a member. A member raises nothing of its own (no spawns, no Seam Eater).
    this.feedAllies();
    this.coop.before(dt, this.peerArea(), this.peers.drawn.filter(p => this.peers.party.has(p.id)).map(p => ({ id: p.id, x: p.x, y: p.y })));
    const member = this.coop.role === 'member';
    if (!member) this.updateSeam(phase);
    // The endless surface hands over the spawns round the Keeper as they come into reach, and forgets far ones.
    this.spawnTimer -= dt;
    // (The seam specs keep the stage to the Eater and its call, so every photograph and count is its own.)
    if (this.spawnTimer <= 0 && this.level === this.world && !this.fxSeam && !member && !this.fxCoopQuiet) {
      this.spawnTimer = .5;
      const r = 420;
      this.mobs.addSpawns(this.world.spawnsIn(this.player.x - r, this.player.y - r, this.player.x + r, this.player.y + r));
      // A host raises the ground round the others too (they hunt where they stand, not only where the host does).
      for (const o of this.mobs.others) this.mobs.addSpawns(this.world.spawnsIn(o.x - r, o.y - r, o.x + r, o.y + r));
      this.mobs.prune(900);
    }
    // Chasing a target (Tibia): walk into reach of it, re-aimed as it moves.
    const t = this.mobs.target;
    this.chaseTimer -= dt;
    if (t && this.chaseTimer <= 0 && !this.keys.size && !this.joy?.active) {
      this.chaseTimer = .4;
      // Close in only to the staff's range (a Warlock fights from a distance).
      // …or round the wall that hides it (td-sight): no sight, no blow, so he walks until he sees it.
      if (Math.hypot(t.x - this.player.x, t.y - this.player.y) > this.mobs.range - 12 || !this.mobs.sees(t)) { const route = this.route(this.player.x, this.player.y, t.x, t.y); if (route) { this.path = route; this.arrive = null; } }
      else this.path = [];
    }
    // S6: the land its packs' auras come from (td-pack-aura).
    this.mobs.land = this.land;
    if (!this.fxFreeze) this.mobs.update(dt);
    this.fightFx(dt);
    this.coop.after(dt);
    // Whispering (an elite affix, S6): its blows feed the Hush.
    if (this.mobs.hushOwed > 0) {
      if (this.darkLayer.awake({ keeperLevel: this.mobs.keeperLevel, continent: this.land })) this.darkLayer.hush = Math.min(100, this.darkLayer.hush + this.mobs.hushOwed);
      this.mobs.hushOwed = 0;
    }
    // A potion pouring in: its share of what is left this frame.
    if (this.sip.t > 0) {
      const f = Math.min(1, dt / this.sip.t), h = this.sip.hp * f, m = this.sip.mana * f;
      this.pour(h, m);
      this.sip = f >= 1 ? { hp: 0, mana: 0, t: 0 } : { hp: this.sip.hp - h, mana: this.sip.mana - m, t: this.sip.t - dt };
    }
    // Worn regeneration, with the boss uniques' (the Mossbound Heart: more, and twice it standing still).
    const regen = relicRegen(this.lifeRegen, this.mobs.relics, this.stillT > .5);
    // Out of the fight a while: the Keeper mends — unless a Grave-cold drain outweighs his regeneration (its card says
    // so): the mend (6 a second) would otherwise outrun the drain, and the curse's price would be paid only mid-fight.
    const mend = outOfFightMend(regen, this.time - this.lastHurt);
    if (mend > 0 && this.hp < this.maxHp) this.hp = Math.min(this.maxHp, this.hp + mend * dt);
    if (regen > 0 && this.hp > 0 && this.hp < this.maxHp) this.hp = Math.min(this.maxHp, this.hp + regen * dt);
    // A Grave-cold curse (shared/grave-goods) drains slowly: never the last point of life.
    else if (regen < 0 && this.hp > 1) this.hp = Math.max(1, this.hp + regen * dt);
    this.lifeFrame();
  }

  // ── Smoke ──────────────────────────────────────────────────────────────────

  private updateSmoke(dt: number): void {
    for (const p of this.puffs) { p.age += dt; p.y -= 9 * dt; p.x += Math.sin(p.age * 1.6 + p.r) * 3 * dt + 2 * dt; }
    this.puffs = this.puffs.filter(p => p.age < p.life);
    if (this.puffs.length > 60) return;
    for (const o of this.visible) {
      const s = o.sprite();
      for (const m of (this.iso && s.iso ? bakedStructure(s)?.smoke : s.smoke) ?? []) if (Math.random() < dt * 1.4) this.puffs.push({ x: o.x + m.x, y: o.y + m.y, age: 0, life: 2.8 + Math.random(), r: Math.random() * 6 });
    }
  }

  // ── Drawing ────────────────────────────────────────────────────────────────

  private resize(): void {
    if (optCamera()) { this.resizeOpt(); return; }
    // The canvas's backing resolution (docs/handoff/calm.md): a phone at DPR 3 rasterised 2.96 Mpx a frame, and that
    // flush — not the engine's own work — was most of its frame. Capped at 2 device px per CSS px on a phone (no visible
    // change at 1.5 css px per art px: still 3 device px per art px), 4/3 on Low (2 per art px on a phone), never more.
    const narrow = this.canvas.clientWidth < 700;
    const dpr = Math.min(window.devicePixelRatio || 1, envDetail() === 'low' ? 4 / 3 : narrow ? 2 : 3);
    const w = Math.max(1, Math.round(this.canvas.clientWidth * dpr)), h = Math.max(1, Math.round(this.canvas.clientHeight * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
    // 1.5 CSS px per art px on phones (~16 tiles across), 2 on tablets, 3 on wide screens; whole device pixels so pixels stay crisp.
    // The art style upgrade (2026-10-26): a wide screen frames about 200–260 art px of height, so the Keeper and the trees
    // read big and detailed (the owner's references) — 4 css px per art px at 720–899 tall, 5 from 900, never under 3.
    const css = this.canvas.clientWidth >= 1100 ? Math.max(3, Math.min(4, Math.floor(this.canvas.clientHeight / 260))) : this.canvas.clientWidth >= 700 ? 2 : 1.5;
    this.scale = Math.max(1, Math.round(css * dpr));
    this.cam.w = w / this.scale; this.cam.h = h / this.scale;
    // No edge to clamp to: the world runs on in every direction.
    this.cam.x = Math.round(this.player.x - this.cam.w / 2 - this.viewShift);
    this.cam.y = Math.round(this.player.y - up(20) - this.cam.h / 2);
  }

  /**
   * The prototype's camera (td-artopt.ts): the paused look branch, ~/er/wt-look's — the art style camera ÷ 1.15, about a third more
   * world — always a whole number of backing px per art px; with HD figures an even number, so each HD pixel (half an
   * art px) is a whole number of backing px too.
   */
  private resizeOpt(): void {
    const cw = this.canvas.clientWidth, ch = this.canvas.clientHeight, narrow = cw < 700, dpr = window.devicePixelRatio || 1;
    const cap = envDetail() === 'low' ? 4 / 3 : narrow ? 2 : 3;
    const z = baseZoom(cw, ch) * zoomFactor() * (optReal() ? .55 : 1);
    // The 3D picture needs no whole pixels: the screen's own, up to half as many again.
    const real = Math.min(dpr, 1.5);
    let fit = optReal() ? { scale: z * real, ratio: real, crisp: true } : backing(z, dpr, cap);
    if (!optReal() && optHdFigures() && fit.scale % 2) {
      const sc = (fit.scale + 1) / z <= cap + 1e-6 ? fit.scale + 1 : Math.max(2, fit.scale - 1), ratio = sc / z, q = dpr / ratio;
      fit = { scale: sc, ratio, crisp: Math.abs(q - Math.round(q)) < 1e-3 };
    }
    const w = Math.max(1, Math.round(cw * fit.ratio)), h = Math.max(1, Math.round(ch * fit.ratio));
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
    const fitStyle = fit.crisp && !optReal() ? 'pixelated' : 'auto';
    if (this.canvas.style.imageRendering !== fitStyle) this.canvas.style.imageRendering = fitStyle;
    this.scale = fit.scale;
    this.chunkCap = Math.max(CHUNK_CAP, (Math.ceil(w / this.scale / (CHUNK * TILE)) + 3) * (Math.ceil(h / this.scale / (CHUNK * TILE)) + 3) + 6);
    this.cam.w = w / this.scale; this.cam.h = h / this.scale;
    this.cam.x = Math.round(this.player.x - this.cam.w / 2 - this.viewShift);
    this.cam.y = Math.round(this.player.y - up(20) - this.cam.h / 2);
  }
  /**
   * Measure the HUD over the world (this.hud), at most four times a second: a couple of rects, never per frame.
   * A rail is a `[data-world-rail]` hugging the canvas's left or right edge across its middle third (a bottom bar's
   * buttons, a portrait phone's corner cluster, are not rails); every shown `[data-world-avoid]` is a box the plates
   * keep clear of.
   */
  private measureHud(): void {
    const h = this.hud;
    if (typeof document === 'undefined' || (h.at >= 0 && this.time >= h.at && this.time - h.at < .25)) return;
    h.at = this.time; h.l = 0; h.r = 0; h.n = 0; h.en = 0;
    const c = this.canvas.getBoundingClientRect();
    if (c.width < 1 || c.height < 1) return;
    const k = this.canvas.width / c.width;
    for (const el of Array.from(document.querySelectorAll('[data-world-rail]'))) {
      const b = el.getBoundingClientRect();
      if (b.width < 1 || b.height < 1 || b.bottom < c.top + c.height / 3 || b.top > c.top + c.height * 2 / 3) continue;
      if (b.left - c.left < c.width * .3 && b.right - c.left < c.width * .4) h.l = Math.max(h.l, b.right - c.left);
      else if (c.right - b.right < c.width * .3 && c.right - b.left < c.width * .4) h.r = Math.max(h.r, c.right - b.left);
    }
    const put = (b: DOMRect): void => {
      if (h.n >= AVOID_MAX) return;
      const a = h.avoid, i = h.n++ * 4;
      a[i] = (b.left - c.left) * k; a[i + 1] = (b.top - c.top) * k; a[i + 2] = (b.right - c.left) * k; a[i + 3] = (b.bottom - c.top) * k;
    };
    const boxes: DOMRect[] = [];
    for (const el of Array.from(document.querySelectorAll('[data-world-avoid]'))) {
      const b = el.getBoundingClientRect();
      if (b.width >= 1 && b.height >= 1) { boxes.push(b); put(b); }
    }
    // Every other shown HUD button standing over the world (the rails, the dock, the chat tabs, the top bar's buttons):
    // a plate never lands against one (polish2). Windows' own buttons are not HUD; a button inside a box above is covered.
    for (const el of Array.from(document.querySelectorAll('.stage button'))) {
      if (h.n >= AVOID_MAX) break;
      const b = el.getBoundingClientRect();
      if (b.width < 2 || b.height < 2 || b.right <= c.left || b.left >= c.right || b.bottom <= c.top || b.top >= c.bottom) continue;
      if (boxes.some(o => b.left >= o.left - 1 && b.right <= o.right + 1 && b.top >= o.top - 1 && b.bottom <= o.bottom + 1)) continue;
      if (el.closest('.place, [role="dialog"], dialog, [inert], [hidden], [aria-hidden="true"]')) continue;
      const cs = getComputedStyle(el);
      if (cs.visibility === 'hidden' || cs.pointerEvents === 'none' || Number(cs.opacity) < .1) continue;
      put(b);
    }
    // The elite plates' own list (S11 part 2, the Director): every box above, and the HUD's wide panels a plain plate
    // may still pass under — the minimap's clock row, the chat box, the hotbar, the belt, the dock.
    h.elite.set(h.avoid.subarray(0, h.n * 4)); h.en = h.n;
    for (const el of Array.from(document.querySelectorAll('.td-mini, .td-mini__sky, .td-chat, .hotbar, .td-belt, .td-dock, .td-chat-tab'))) {
      if (h.en >= AVOID_MAX) break;
      const b = el.getBoundingClientRect();
      if (b.width < 2 || b.height < 2 || b.right <= c.left || b.left >= c.right || b.bottom <= c.top || b.top >= c.bottom) continue;
      const e = h.elite, i = h.en++ * 4;
      e[i] = (b.left - c.left) * k; e[i + 1] = (b.top - c.top) * k; e[i + 2] = (b.right - c.left) * k; e[i + 3] = (b.bottom - c.top) * k;
    }
  }
  /**
   * The follow point's shift this frame (this.viewShift, art px): the rails' half difference, and — when the target
   * stands (by its body's half width, or its name's: 24 px) under a rail or past the side the rails leave — as much again as brings it out,
   * never more than a fifth of the view (the Keeper stays well inside it).
   */
  private stepViewShift(): void {
    this.measureHud();
    const cw = this.canvas.clientWidth, vw = this.canvas.width / this.scale, k = cw > 0 ? this.canvas.width / cw / this.scale : 0;
    const t = this.mobs.target, p = this.player;
    const want = followShift(vw, this.hud.l * k, this.hud.r * k, t ? { d: optIso() ? (t.x - t.y) - (p.x - p.y) : t.x - p.x, hw: Math.max(this.vis(t.def).w / 2, 24) } : null);
    const gap = want - this.viewShift;
    this.viewShift = this.still || Math.abs(gap) > vw / 2 ? want : this.viewShift + gap * Math.min(1, this.frameDt * 5);
    if (Math.abs(want - this.viewShift) < .5) this.viewShift = want;
  }
  /** The sideways nudge (art px) that goes with the last `hudLift`. */
  private hudDx = 0;
  /**
   * How far (art px, up: ≤ 0) a name plate whose box is (x0, y0)–(x1, y1) under the current world transform must lift
   * to clear the HUD's avoid boxes (the Interact prompt, every HUD button): its bottom one art px over a box's top —
   * or, when that costs much more than sliding clear of the box, it slides sideways instead (`this.hudDx`, art px;
   * callers add it to the plate's x). 0 and 0 when clear.
   */
  private hudLift(x0: number, y0: number, x1: number, y1: number): number {
    const h = this.hud;
    this.hudDx = 0;
    if (!h.n) return 0;
    const s = this.scale, cx = this.cam.x, cy = this.cam.y, a = h.avoid;
    let lift = 0, dx = 0;
    for (let pass = 0; pass < 6; pass++) {
      let moved = false;
      for (let i = 0; i < h.n; i++) {
        const j = i * 4, X0 = (x0 + dx - cx) * s, X1 = (x1 + dx - cx) * s, Y0 = (y0 + lift - cy) * s, Y1 = (y1 + lift - cy) * s;
        if (X1 <= a[j] || X0 >= a[j + 2] || Y1 <= a[j + 1] || Y0 >= a[j + 3]) continue;
        const up = (a[j + 1] - Y1) / s - 1, left = (a[j] - X1) / s - 1, right = (a[j + 2] - X0) / s + 1;
        // Up is the habit (the prompt); a sideways slide wins only when clearly shorter.
        const side = Math.abs(left) < right ? left : right;
        if (Math.abs(side) * 1.5 < -up) dx += side; else lift += up;
        moved = true;
      }
      if (!moved) break;
    }
    this.hudDx = Math.round(dx);
    return Math.floor(lift);
  }
  /** The ground cache's size for this view (the prototype's camera frames more chunks). */
  private chunkCap = CHUNK_CAP;

  /**
   * The ground's chunk cache (docs/handoff/calm.md). A chunk is CHUNK×CHUNK tiles baked into one canvas (four for a
   * liquid chunk's frames), painted a row of tiles at a time so the work spreads across frames: after each draw the
   * engine spends a small budget (`BAKE_MS`) finishing the frames in view and baking the ring of chunks just outside it,
   * nearest first, so walking reaches ground that is already painted. A chunk in view that is somehow not ready yet is
   * finished at once (never drawn half-painted). The cache is least-recently-drawn first out, capped at CHUNK_CAP.
   */
  private chunkAt(cx: number, cy: number): GroundChunk {
    const key = `${cx},${cy}`;
    let e = this.chunks.get(key);
    if (e) { this.chunks.delete(key); this.chunks.set(key, e); return e; }
    let liquid = false;
    for (let r = cy * CHUNK; r < (cy + 1) * CHUNK && !liquid; r++) for (let c = cx * CHUNK; c < (cx + 1) * CHUNK; c++) {
      const k = this.level.ground(c, r);
      if (k === 'water' || k === 'ember' || k === 'blackwater') { liquid = true; break; }
    }
    // A liquid chunk has four frames (Low: the old water's frames are just as many — the painters choose).
    e = { cx, cy, frames: [], rows: liquid ? [0, 0, 0, 0] : [0] };
    this.chunks.set(key, e);
    while (this.chunks.size > this.chunkCap) this.chunks.delete(this.chunks.keys().next().value!);
    return e;
  }
  /** Bake chunk `e`'s frame `f` a row of tiles at a time until done or past `deadline` (performance.now ms). */
  private bakeRows(e: GroundChunk, f: number, deadline: number): boolean {
    if (e.rows[f] >= CHUNK) return true;
    const b0 = this.perf ? performance.now() : 0;
    let el = e.frames[f];
    const fresh = !el;
    const hd = optHdWorld() ? 2 : 1;
    if (!el) { el = document.createElement('canvas'); el.width = CHUNK * TILE * hd; el.height = CHUNK * TILE * hd; e.frames[f] = el; }
    const g = el.getContext('2d')!;
    // The world's backdrop under the tiles, so a chunk is always opaque and the frame needs no full-canvas clear.
    if (fresh) { g.fillStyle = '#2a1a24'; g.fillRect(0, 0, el.width, el.height); }
    const kind = (c: number, r: number): Ground => this.level.ground(c, r);
    const { cx, cy } = e;
    while (e.rows[f] < CHUNK) {
      const r = cy * CHUNK + e.rows[f];
      for (let c = cx * CHUNK; c < (cx + 1) * CHUNK; c++) {
        const ox = (c - cx * CHUNK) * TILE, oy = (r - cy * CHUNK) * TILE, k = kind(c, r);
        if (hd > 1) { this.bakeTileHd(g, k, c, r, ox * hd, oy * hd, kind, f); continue; }
        const nb = (dx: number, dy: number) => kind(c + dx, r + dy);
        // Organic terrain (td-terrain.ts): grass, flowers, moss, roads, sand, bog, cobble and water meet along curved,
        // blended edges; Low (or any other ground) keeps the square painters and their edges.
        const field = paintFieldTile(g, k, c, r, ox, oy, nb, f);
        if (!field && !paintRichGround(g, k, c, r, ox, oy, nb, f)) paintGround(g, k, c, r, ox, oy, f);
        const edge = (n: Ground, side: 'n' | 's' | 'w' | 'e') => { if (!(field && organic(n)) && !richEdge(k, n)) paintEdge(g, k, n, side, c, r, ox, oy); };
        edge(kind(c, r - 1), 'n'); edge(kind(c, r + 1), 's'); edge(kind(c - 1, r), 'w'); edge(kind(c + 1, r), 'e');
      }
      e.rows[f]++;
      if (performance.now() > deadline) break;
    }
    if (this.perf) this.bakeMs += performance.now() - b0;
    return e.rows[f] >= CHUNK;
  }
  private tileScratch: HTMLCanvasElement | null = null;
  /**
   * Option B's finer ground (td-artopt.ts): grass, flower beds and roads painted at two pixels a world pixel
   * (td-ground paintRichGroundHd); anything else painted at the art grid on a scratch tile and scaled up whole, its
   * edges likewise laid over.
   */
  private bakeTileHd(g: CanvasRenderingContext2D, k: Ground, c: number, r: number, hx: number, hy: number, kind: (c: number, r: number) => Ground, f: number): void {
    const t = this.tileScratch ??= Object.assign(document.createElement('canvas'), { width: TILE, height: TILE });
    const tg = t.getContext('2d')!;
    g.imageSmoothingEnabled = false;
    const nb = (dx: number, dy: number) => kind(c + dx, r + dy);
    const rich = paintFieldTile(g, k, c, r, hx, hy, nb, f, 2) || paintRichGroundHd(g, k, c, r, hx, hy, nb);
    tg.clearRect(0, 0, TILE, TILE);
    if (!rich && !paintRichGround(tg, k, c, r, 0, 0, nb, f)) paintGround(tg, k, c, r, 0, 0, f);
    let edges = !rich;
    const edge = (n: Ground, side: 'n' | 's' | 'w' | 'e') => { if (!richEdge(k, n) && !(rich && (organic(n) || GRASSY_HD.has(n)))) { paintEdge(tg, k, n, side, c, r, 0, 0); edges = true; } };
    edge(kind(c, r - 1), 'n'); edge(kind(c, r + 1), 's'); edge(kind(c - 1, r), 'w'); edge(kind(c + 1, r), 'e');
    if (edges) g.drawImage(t, hx, hy, TILE * 2, TILE * 2);
  }
  /** The canvas to draw for chunk (cx, cy) at water frame `frame`: frame 0 is finished at once; later frames when ready. */
  private chunk(cx: number, cy: number, frame: number): HTMLCanvasElement {
    const e = this.chunkAt(cx, cy);
    this.bakeRows(e, 0, Infinity);
    const f = ((frame % e.rows.length) + e.rows.length) % e.rows.length;
    return e.rows[f] >= CHUNK ? e.frames[f]! : e.frames[0]!;
  }
  /** After a draw: spend up to BAKE_MS on the view's water frames, then the ring of chunks round the view, nearest first. */
  private prefetchGround(x0: number, y0: number, x1: number, y1: number): void {
    const deadline = performance.now() + BAKE_MS;
    const todo: { e: GroundChunk; d: number }[] = [];
    const pcx = this.player.x / (CHUNK * TILE), pcy = this.player.y / (CHUNK * TILE);
    for (let cy = y0 - 1; cy <= y1 + 1; cy++) for (let cx = x0 - 1; cx <= x1 + 1; cx++) {
      const key = `${cx},${cy}`, have = this.chunks.get(key);
      if (have && have.rows.every(r => r >= CHUNK)) continue;
      const inView = cx >= x0 && cx <= x1 && cy >= y0 && cy <= y1;
      todo.push({ e: have ?? this.chunkAt(cx, cy), d: (inView ? 0 : 100) + Math.hypot(cx + .5 - pcx, cy + .5 - pcy) });
    }
    todo.sort((a, b) => a.d - b.d);
    for (const { e } of todo) {
      for (let f = 0; f < e.rows.length; f++) if (!this.bakeRows(e, f, deadline)) return;
      if (performance.now() > deadline) return;
    }
  }

  private draw(): void {
    this.stepViewShift();
    this.resize();
    this.iso = optIso();
    if (this.iso !== this.isoSeen) { this.isoSeen = this.iso; this.canvas.setAttribute('data-graphics', this.iso ? 'iso' : 'classic'); }
    if (optReal()) { if (this.drawReal()) return; } else if (this.real) { this.real.dispose(); this.real = null; this.realAsked = false; }
    if (this.iso) { this.drawIso(); return; }
    // Back from Isometric (Settings): its light and UI layers go away.
    if (this.isoLayers) { this.isoLayers.light.remove(); this.isoLayers.ui.remove(); this.isoLayers = null; }
    const c = this.ctx, s = this.scale, cam = this.cam;
    c.imageSmoothingEnabled = false;
    c.setTransform(1, 0, 0, 1, 0, 0);
    // No full-canvas clear: the ground's chunks are opaque (bakeRows) and cover the view, and on a phone that clear was a
    // whole extra pass over every pixel a frame (docs/handoff/calm.md). Only the rim past the last whole pixel is filled.
    c.fillStyle = '#2a1a24';
    { const rw = this.canvas.width % s, rh = this.canvas.height % s; if (rw) c.fillRect(this.canvas.width - rw, 0, rw, this.canvas.height); if (rh) c.fillRect(0, this.canvas.height - rh, this.canvas.width, rh); }
    c.setTransform(s, 0, 0, s, -cam.x * s, -cam.y * s);
    // Ground.
    const frame = Math.floor(this.time * 3) % 4;
    const span = CHUNK * TILE;
    const gx0 = Math.floor(cam.x / span), gx1 = Math.floor((cam.x + cam.w) / span), gy0 = Math.floor(cam.y / span), gy1 = Math.floor((cam.y + cam.h) / span);
    for (let cy = gy0; cy <= gy1; cy++) for (let cx = gx0; cx <= gx1; cx++) c.drawImage(this.chunk(cx, cy, frame), cx * span, cy * span, span, span);
    this.groundView = [gx0, gy0, gx1, gy1];
    // A Nightroad's planks over the water while it is open (td-dark-layer).
    if (this.level === this.world) this.darkLayer.drawGround(c, this.world.continent, (x, y) => x > cam.x - 32 && x < cam.x + cam.w + 32 && y > cam.y - 32 && y < cam.y + cam.h + 32);
    const inView = (x: number, y: number, pad = 80) => x > cam.x - pad && x < cam.x + cam.w + pad && y > cam.y - pad && y < cam.y + cam.h + pad * 2;
    const visible = this.level.objectsIn(cam.x - 120, cam.y - 80, cam.x + cam.w + 120, cam.y + cam.h + 240);
    this.visible = visible;
    // Shadows on the ground (td-shade.ts): under every tree and everything standing, never over a neighbour's feet.
    this.drawShadows(visible, inView);
    // Ground effects (aura rings, nova waves, sigils): under every creature and the Keeper.
    this.drawGroundFx();
    // The weather's puddles (Normal) and the fishing spots: their floats and the fish under the water (td-gather).
    const lowDetail = envDetail() === 'low';
    if (this.level === this.world) {
      if (!lowDetail) this.weatherFx.drawPuddles(c, cam, (q, r) => this.level.ground(q, r), { left: 1 });
      this.spotsInView = this.world.spotsIn(cam.x - 40, cam.y - 40, cam.x + cam.w + 40, cam.y + cam.h + 40);
      const sky = { dark: this.skyPhase === 'night' || this.skyPhase === 'eclipse', eclipse: this.skyPhase === 'eclipse' };
      this.gather.drawWater(c, this.spotsInView, this.time, this.player, sky, lowDetail || this.phone ? SHADOW_CAP_LOW : SHADOW_CAP, this.still, this.weatherFx.rain > 0);
    } else { this.spotsInView = []; this.gather.shadowsDrawn = 0; }
    // Y-sorted world: objects, keepers, the Keeper, Glim.
    type Item = { y: number; draw: () => void };
    const items: Item[] = [];
    const roofs: { o: TdObject; sp: Sprite }[] = [];
    for (const o of visible) {
      const sp = o.sprite();
      const jig = this.chop && this.shake > 0 && o.kind === 'tree' && o.x === this.chop.x && o.y === this.chop.y ? Math.round(Math.sin(this.time * 70) * 1.5) : 0;
      const k = sp.k ?? 1;
      if (k !== 1) items.push({ y: o.y, draw: () => c.drawImage(sp.img, Math.round(o.x) - sp.ax / k + jig, Math.round(o.y) - sp.ay / k, sp.img.width / k, sp.img.height / k) });
      else items.push({ y: o.y, draw: () => c.drawImage(sp.img, Math.round(o.x - sp.ax) + jig, Math.round(o.y - sp.ay)) });
      if (sp.roof) roofs.push({ o, sp });
    }
    const surface = this.level === this.world;
    for (const k of this.keepers) if (surface && inView(k.x, k.y)) items.push({ y: k.y, draw: () => this.drawPerson(k, 'idle') });
    for (const f of this.folk) if (surface && inView(f.x, f.y)) items.push({ y: f.y, draw: () => this.drawPerson(f, f.moving ? 'walk' : 'idle') });
    for (const cp of this.mobs.remains) if (inView(cp.x, cp.y)) items.push({ y: cp.y - 9, draw: () => this.drawCorpse(cp) });
    for (const g of this.groundLoot()) if (inView(g.x, g.y)) items.push({ y: g.y - 6, draw: () => this.drawDrop(g) });
    // The Cold Hearth: each settlement's hearth (cold until lit), a capital's shrine, the fallen purse.
    if (surface) for (const h of this.hearths) {
      if (inView(h.x, h.y)) items.push({ y: h.y, draw: () => drawHearth(c, h.x, h.y, this.hearthLit.has(h.id), this.time, this.still) });
      const sh = h.shrine;
      if (sh && inView(sh.x, sh.y)) items.push({ y: sh.y, draw: () => drawShrine(c, sh.x, sh.y, this.hearthBlessed, this.time, this.still) });
    }
    // The Sexton's Count: Wren's chalk on the three marked stones (once the chain is taken).
    if (surface && this.world.continent === SEXTON_CONTINENT && this.sexton.step !== 'offer') for (const st of SEXTON_STONES) {
      const x = st.c * TILE + TILE / 2, y = st.r * TILE + TILE;
      if (inView(x, y)) items.push({ y: y + .5, draw: () => chalkMark(c, x, y, this.sexton.facts.has(`stone-${st.n}`), this.time, this.still || this.sexton.step !== 'stones') });
    }
    const fallen = this.purseHere();
    if (fallen && inView(fallen.x, fallen.y)) items.push({ y: fallen.y, draw: () => drawPurse(c, fallen.x, fallen.y, this.time, this.still) });
    // Town portals on this level: the Keeper's own and the party's (td-waygate.ts).
    for (const g of this.gates.ends(this.time)) if (inView(g.x, g.y)) items.push({ y: g.y - .5, draw: () => drawWaygate(c, g.x, g.y, this.time, this.still, g.fade, g.party) });
    for (const m of this.mobs.mobs) if (inView(m.x, m.y)) items.push({ y: m.y, draw: () => this.drawMob(m) });
    for (const k of this.mobs.minions) if (inView(k.x, k.y)) items.push({ y: k.y, draw: () => this.drawRaised(k) });
    for (const b of this.mobs.beacons) if (inView(b.x, b.y)) items.push({ y: b.y, draw: () => drawBeacon(c, b, this.time, this.still) });
    for (const b of this.mobs.beasts) if (inView(b.x, b.y)) items.push({ y: b.y, draw: () => { drawBeast(c, b, this.time, this.still); if (b.kind === 'called') this.allyMark(b.x, b.y, 26); } });
    const pet = this.pet;
    if (pet && inView(pet.x, pet.y)) items.push({ y: pet.y, draw: () => this.drawPet(pet) });
    // Other Keepers' companions (coop-pals.ts), each with its owner's painter.
    {
      const now = performance.now(), drawn = new Set(this.peers.drawn.map(p => p.id));
      for (const sp of this.palBook.shown(now)) if (drawn.has(sp.owner) && inView(sp.x, sp.y)) items.push({ y: sp.y, draw: () => this.drawPal(sp.pal, sp.x, sp.y, sp.moving) });
      for (const peer of this.peers.drawn) {
        if (this.palBook.fresh(peer.id, now)) continue;
        for (const q of decodePresencePals(this.peers.palsOf(peer.id))) {
          const x = peer.x + q.dx, y = peer.y + q.dy;
          if (inView(x, y)) items.push({ y, draw: () => this.drawPal({ i: q.k, k: q.k, ...(q.t ? { t: q.t } : {}), x, y, f: q.dx > 0 ? -1 : 1 }, x, y, peer.moving) });
        }
      }
    }
    // Other Keepers (the Hearth room): y-sorted with the world, but always under the local Keeper where they overlap.
    const view = { scale: s, camX: cam.x, camY: cam.y, time: this.time, still: this.still };
    for (const p of this.peers.drawn) {
      if (!inView(p.x, p.y)) continue;
      const under = Math.abs(p.x - this.player.x) < 18 && Math.abs(p.y - this.player.y) < 36;
      items.push({ y: under ? Math.min(p.y, this.player.y - .01) : p.y, draw: () => this.peers.draw(c, p, view) });
    }
    items.push({ y: this.player.y, draw: () => this.drawPerson(this.player, this.player.moving ? 'run' : 'idle') });
    // Campfires (Firemaking) stand among everything else, sorted by their feet.
    for (const f of this.gather.fires) if (f.lv === this.level.id && inView(f.x, f.y)) items.push({ y: f.y, draw: () => this.gather.drawFire(c, f, this.time, this.still) });
    items.sort((a, b) => a.y - b.y);
    for (const it of items) it.draw();
    // The spots' floats, the line to the one being fished, the sparks of a light being struck.
    if (this.level === this.world) this.gather.drawFloats(c, this.spotsInView, this.time, this.still);
    this.gather.drawLine(c, this.player, this.time);
    this.gather.drawStrike(c, this.time, this.still);
    { const look = this.auraLook(); if (look) {
      // The prototypes' HD figures (td-artopt B/C): the motes at the HD pixel.
      if (optHdFigures()) { c.save(); c.scale(.5, .5); this.auraFx.air(c, Math.round(this.player.x) * 2, (Math.round(this.player.y) - 1) * 2, look); c.restore(); }
      else this.auraFx.air(c, this.player.x, this.player.y - 1, look);
    } }
    // S6: the pack auras' motes and their linked lines; what falls from above onto its ring.
    { const cam = this.cam, near = (x: number, y: number) => x > cam.x - 60 && x < cam.x + cam.w + 60 && y > cam.y - 40 && y < cam.y + cam.h + 80; const low = envDetail() === 'low'; drawPackAir(c, this.mobs.mobs, this.time, this.still, near, low); if (!low) for (const b of this.mobs.bursts) if (b.tone && near(b.x, b.y)) drawFalling(c, b, this.time, this.still); }
    // Roofs and crowns, faded when the Keeper is behind or under them.
    for (const { o, sp } of roofs) {
      const r = sp.roof!, rk = sp.k ?? 1;
      const x0 = o.x + r.x, y0 = o.y + r.y, x1 = x0 + r.img.width / rk, y1 = y0 + r.img.height / rk;
      const under = this.player.x > x0 + 2 && this.player.x < x1 - 2 && this.player.y - 20 > y0 && this.player.y - 20 < y1 + 4 && this.player.y < o.y;
      c.globalAlpha = under ? .32 : 1;
      if (rk !== 1) c.drawImage(r.img, Math.round(o.x) + r.x, Math.round(o.y) + r.y, r.img.width / rk, r.img.height / rk);
      else c.drawImage(r.img, Math.round(x0), Math.round(y0));
      c.globalAlpha = 1;
    }
    // Smoke.
    for (const p of this.puffs) {
      const t = p.age / p.life;
      c.globalAlpha = (1 - t) * .55;
      c.fillStyle = '#e9e4ef';
      const r = 2 + t * 5;
      c.fillRect(Math.round(p.x - r / 2), Math.round(p.y - r / 2), Math.round(r), Math.round(r));
    }
    c.globalAlpha = 1;
    // Glim: the lamplight moth, its sparks, its pointing trail (in the air, over everything on the ground).
    this.drawGlim();
    // Mist (the Umbral Marches), then night over it.
    this.drawFog();
    this.drawLight();
    this.drawNightEyes(inView);
    // What only the dark shows: the shapes at the light's edge, the prints behind, a shy chest, a road's pale nails.
    // The ledger page on the barrow's jetty: only the dark shows it (over the night pass, faintly lit).
    if (this.level === this.world && this.world.continent === SEXTON_CONTINENT && pageShown(this.sexton.step, this.phaseNow)) {
      const px = SEXTON_PAGE.c * TILE + TILE / 2, py = SEXTON_PAGE.r * TILE + TILE - 3;
      if (inView(px, py, 40)) ledgerPage(c, px, py, 1, this.time, this.still);
    }
    this.darkLayer.drawOver(this.ctx, { levelId: this.level.id, continent: this.world.continent, surface: this.level === this.world, time: this.time, still: this.still, night: this.level.dark ? 1 : this.darkness }, (x, y) => inView(x, y, 40));
    if (this.level === this.world) this.drawSkyOver(inView);
    this.drawFireflies();
    // The isometric prototype's tavern seen top-down (td-artopt.ts B): the same warm dark and pools of light as iso, so
    // the two projections are compared on the art, not on the lighting.
    if (optHdWorld() && this.level.id === 'artopt-tavern') {
      const L: { x: number; y: number; r: number }[] = [];
      for (const o of visible) for (const l of o.sprite().lights ?? []) L.push({ x: (o.x + l.x - cam.x) * s, y: (o.y + l.y - cam.y) * s, r: l.r * 3 * s });
      L.push({ x: (this.player.x - cam.x) * s, y: (this.player.y - 14 - cam.y) * s, r: 72 * s });
      lightPass(c, this.canvas.width, this.canvas.height, '#3a2c40', L);
      c.setTransform(s, 0, 0, s, -cam.x * s, -cam.y * s);
    }
    // The weather over the world, under the HUD (td-weather-fx): the dimmed day, the rain, a storm's flash.
    if (this.level === this.world) this.weatherFx.drawScreen(c, this.canvas.width, this.canvas.height, this.scale, this.time, this.frameDt, { still: this.still, low: lowDetail, phone: this.phone, night: this.darkness });
    if (this.level === this.world) this.drawBossesOver(inView, false);
    this.drawJoystick();
    this.drawWorldUi(inView, fallen);
    this.drawPartyOver(inView);
    this.drawPostArrows(false);
    this.drawScreenFx();
  }
  /** The drag joystick: a ring where the thumb landed and a knob under it (screen space). */
  private drawJoystick(): void {
    const c = this.ctx;
    if (this.joy?.active) {
      const r = this.canvas.getBoundingClientRect(), k = this.canvas.width / Math.max(1, r.width);
      const sx = (this.joy.sx - r.left) * k, sy = (this.joy.sy - r.top) * k;
      let dx = (this.joy.x - this.joy.sx) * k, dy = (this.joy.y - this.joy.sy) * k;
      const max = 48 * k, len = Math.hypot(dx, dy);
      if (len > max) { dx = dx / len * max; dy = dy / len * max; }
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.globalAlpha = .5; c.strokeStyle = '#f3e7cf'; c.lineWidth = 3 * k;
      c.beginPath(); c.arc(sx, sy, max, 0, Math.PI * 2); c.stroke();
      c.globalAlpha = .75; c.fillStyle = '#f3e7cf';
      c.beginPath(); c.arc(sx + dx, sy + dy, 18 * k, 0, Math.PI * 2); c.fill();
      c.globalAlpha = 1;
    }
  }
  /** World UI over the world: name plates, Waves, task marks, the effects, the way, names and bars, labels. */
  private drawWorldUi(inView: (x: number, y: number, pad?: number) => boolean, fallen: { x: number; y: number; gold: number } | null): void {
    const c = this.ctx, s = this.scale, cam = this.cam;
    this.plateLog.length = 0;
    // World UI: name plates for keepers, the label of the stall in reach.
    c.setTransform(s, 0, 0, s, -cam.x * s, -cam.y * s);
    c.textAlign = 'center'; c.textBaseline = 'bottom';
    for (const k of this.keepers) if (this.platesOn && this.level === this.world && k.name && inView(k.x, k.y) && Math.hypot(this.player.x - k.x, this.player.y - k.y) < 90) { this.at(k.x, k.y); this.plate(k.name, k.x, k.y - up(42), '#f3e7cf'); }
    // Other Keepers' name plates (name · level) and Waves (over them and over the Keeper).
    for (const p of this.peers.drawn) {
      if (!inView(p.x, p.y)) continue;
      this.at(p.x, p.y);
      if (this.platesOn) this.plate(p.level ? `${p.name} · ${p.level}` : p.name, p.x, p.y - up(42), this.peers.party.has(p.id) ? PARTY_PLATE : PEER_PLATE);
      // S5: its life under the plate (the room's word), so a healer sees who needs her.
      const al = this.allyLife.get(p.id);
      if (al && al.m > 0) {
        const w = 18, bx = Math.round(p.x - w / 2), by = Math.round(p.y - up(42)) + 1, k = Math.max(0, Math.min(1, al.h / al.m));
        c.fillStyle = '#1a1210'; c.fillRect(bx - 1, by - 1, w + 2, 4);
        c.fillStyle = al.d ? '#6b5f58' : k < .35 ? '#e2452a' : '#7fe08a'; c.fillRect(bx, by, Math.round(w * k), 2);
      }
      // Its statuses (its own screen's word in its presence), over its plate.
      const pst = this.peers.statusesOf(p.id, performance.now() / 1000);
      if (pst.length) { this.badges(pst, p.x, p.y - up(42) - (this.platesOn ? 9 : 0)); this.noteBadges(`p:${p.id}`, pst); }
      if (this.peers.waving(p.id, this.time)) this.peers.drawWave(c, p.x, p.y - up(52), this.time, this.still);
    }
    if (this.peers.waving('', this.time)) { this.at(this.player.x, this.player.y); this.peers.drawWave(c, this.player.x, this.player.y - up(46), this.time, this.still); }
    // Shared ground items (protocol 6): where they are on the page, for the HUD's tests and tools (only while any lie here).
    if (this.shared.length || this.groundSeen) {
      const at = this.groundOnScreen().map(g => `${g.id}@${g.x},${g.y}`).join(';');
      if (at !== this.groundSeen) { this.groundSeen = at; this.canvas.setAttribute('data-ground-at', at); }
    }
    // A task giver's head mark: '!' a task on offer, '?' one to hand in (MapleStory), seen from across the square.
    for (const k of this.keepers) { const m = k.kid ? this.taskMarks[k.kid] : undefined; if (m && this.level === this.world && inView(k.x, k.y)) { this.at(k.x, k.y); this.headMark(m, k.x, k.y - (Math.hypot(this.player.x - k.x, this.player.y - k.y) < 90 ? up(54) : up(44))); } }
    if (this.real && optReal()) this.asLight(() => this.drawEffects()); else this.drawEffects();
    this.drawSeek();
    this.drawFightUi(inView);
    // A giver standing on their own already wears their name: no second plate.
    if (this.nearby && !this.nearby.station.id.startsWith('giver-')) { this.at(this.nearby.x, this.nearby.y); this.plate(this.nearby.station.label, this.nearby.x, this.nearby.y - (this.nearby.keeper ? up(62) : up(36)), '#ffd27a'); }
    // The fallen purse names itself when the Keeper is near.
    if (fallen && Math.hypot(fallen.x - this.player.x, fallen.y - this.player.y) < 110) { this.at(fallen.x, fallen.y); this.plate(`${fallen.gold} Gold`, fallen.x, fallen.y - 14, '#ffd27a'); }
  }
  /** Over everything (screen space): the Hush's thinning edge, the wake veil. */
  private drawScreenFx(): void {
    const c = this.ctx;
    // The Hush at its deepest: the edge of the world thins (screen space, two art pixels).
    if (this.darkLayer.band >= 3 && this.darkLayer.awake({ keeperLevel: this.mobs.keeperLevel, continent: this.land })) { c.setTransform(1, 0, 0, 1, 0, 0); this.darkLayer.drawEdge(c, this.canvas.width, this.canvas.height, this.scale, this.time, this.still); }
    // The wake veil over everything (screen space).
    const veil = this.wakeVeil();
    if (veil.dark > 0 || veil.warm > 0) { c.setTransform(1, 0, 0, 1, 0, 0); drawWakeVeil(c, this.canvas.width, this.canvas.height, veil.dark, veil.warm); }
    // The section veil (a seam crossed, a Waystone travelled): a plain fade to night and back, 0.4 s.
    const sd = this.sectionDark();
    if (sd > 0) { c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = sd; c.fillStyle = '#05030a'; c.fillRect(0, 0, this.canvas.width, this.canvas.height); c.globalAlpha = 1; }
  }
  /** The ground pass's shadows: each object's own (a tree's), then a soft one under every Keeper, creature and pet. */
  private drawShadows(visible: readonly TdObject[], inView: (x: number, y: number, pad?: number) => boolean): void {
    const c = this.ctx;
    // Iso: an object's shadow and decal lie flat (each projected once, td-iso isoFlat); the soft shadow under a figure
    // stands at its projected feet.
    if (this.iso) {
      this.isoScreen();
      const flat = (img: HTMLCanvasElement, x: number, y: number) => { const X = x - y, Y = (x + y) / 2, f = isoFlat(img); c.drawImage(f, X - img.height, Y, f.width / 2, f.height / 2); };
      // An object with an isometric twin (td-iso-props.ts) casts its own shadow down and to the right.
      for (const o of visible) { const sp = o.sprite(), fl = sp.floor, sh = sp.shadow, ia = isoArt(sp); if (fl && !ia) flat(fl.img, Math.round(o.x + fl.x), Math.round(o.y + fl.y)); if (ia) drawIsoShadow(c, ia, o.x, o.y); else if (sh) flat(sh.img, Math.round(o.x + sh.x), Math.round(o.y + sh.y)); }
    } else for (const o of visible) { const sp = o.sprite(), fl = sp.floor, sh = sp.shadow; if (fl) c.drawImage(fl.img, Math.round(o.x + fl.x), Math.round(o.y + fl.y)); if (sh) c.drawImage(sh.img, Math.round(o.x + sh.x), Math.round(o.y + sh.y)); }
    const surface = this.level === this.world;
    if (surface) {
      for (const k of this.keepers) if (inView(k.x, k.y) && k.painter) { this.at(k.x, k.y); castShadow(c, k.x, k.y, 18); }
      for (const f of this.folk) if (inView(f.x, f.y) && f.painter) { this.at(f.x, f.y); castShadow(c, f.x, f.y, 18); }
    }
    for (const m of this.mobs.mobs) if (inView(m.x, m.y)) { this.at(m.x, m.y); castShadow(c, m.x, m.y, Math.max(10, m.def.w * .72), m.def.floats || m.def.ghost ? .55 : 1); }
    for (const k of this.mobs.minions) if (inView(k.x, k.y)) { this.at(k.x, k.y); castShadow(c, k.x, k.y, 16); }
    const pet = this.pet;
    if (pet && inView(pet.x, pet.y)) { this.at(pet.x, pet.y); castShadow(c, pet.x, pet.y, 14, TD_PET_FLIES.has(pet.id) ? .5 : 1); }
    if (this.player.painter) { this.at(this.player.x, this.player.y); castShadow(c, this.player.x, this.player.y, 20); }
  }
  /** A pixel speech mark over a head: a brass bubble with '!' or '?', bobbing a little (still under reduced motion). */
  private headMark(mark: '!' | '?', x: number, y: number): void {
    const c = this.ctx, bob = this.still ? 0 : Math.round(Math.sin(this.time * 3) * 1.5);
    const bx = Math.round(x) - 5, by = Math.round(y) - 12 + bob;
    c.fillStyle = PAL.outline; c.fillRect(bx - 1, by - 1, 12, 13); c.fillRect(bx + 4, by + 12, 3, 2);
    c.fillStyle = mark === '?' ? '#ffd27a' : '#f3e7cf'; c.fillRect(bx, by, 10, 11);
    c.fillStyle = mark === '?' ? '#c98a2a' : '#d9c7a4'; c.fillRect(bx, by + 9, 10, 2);
    c.fillStyle = PAL.outline;
    c.font = 'bold 9px "Pixelify Sans", monospace';
    c.fillText(mark, bx + 5, by + 10);
  }

  /** A creature's picture box (its sheet's cell: mobCell), keyed by its definition. */
  private readonly visDefs = new WeakMap<object, Mob['def']>();
  private vis(def: Mob['def']): Mob['def'] {
    let v = this.visDefs.get(def);
    if (!v) { v = { ...def, ...mobCell(def) }; this.visDefs.set(def, v); }
    return v;
  }
  private tintScratch: HTMLCanvasElement | null = null;
  private rimScratch: HTMLCanvasElement | null = null;
  /**
   * S10b (the Director): while the Fogmother's Settle holds, each unlit lantern post off the screen (or within 16 css px of
   * its edge) gets a gold edge arrow, 24+ css px, with a grey "unlit" pip and its distance in tiles. The posts are her
   * own (this screen simulates her) or the Three Posts' on the map; lit ones are the `post` marks.
   */
  private drawPostArrows(iso: boolean): void {
    if (!this.mobs.partyFx.some(f => f.m === 'settle') || this.level !== this.world) return;
    const lit = this.mobs.partyFx.filter(f => f.m === 'post');
    const own = this.mobs.mobs.find(m => m.pb?.posts.length)?.pb?.posts;
    const place = this.world.def.places.find(p => p.kind === 'mere-posts');
    const posts = own ? own.map((p, i) => ({ x: p.x, y: p.y, lit: p.lit || lit.some(f => f.n === i) }))
      : place ? MERE_POSTS.map(([dc, dr], i) => ({ x: (place.c + dc) * TILE + TILE / 2, y: (place.r + dr) * TILE + TILE, lit: lit.some(f => f.n === i) })) : [];
    if (!posts.some(p => !p.lit)) return;
    const c = this.ctx, cv = this.canvas, k = cv.width / (cv.clientWidth || cv.width), W = cv.width, H = cv.height, m = 16 * k, A = 26 * k;
    const toScreen = (x: number, y: number) => {
      if (iso) { this.isoAt(x, y); return new DOMPoint(x, y).matrixTransform(c.getTransform()); }
      return { x: (x - this.cam.x) * this.scale, y: (y - this.cam.y) * this.scale };
    };
    const cam0 = { x: this.cam.x, y: this.cam.y }, me = toScreen(this.player.x, this.player.y);
    c.save();
    for (const p of posts) {
      if (p.lit) continue;
      const q = toScreen(p.x, p.y);
      if (q.x > m && q.x < W - m && q.y > m && q.y < H - m) continue;
      const dx = q.x - me.x, dy = q.y - me.y, len = Math.hypot(dx, dy) || 1, ux = dx / len, uy = dy / len;
      // Where the line to it leaves the screen (inset by the arrow), the arrow pointing on.
      const tx = ux > 0 ? (W - A - me.x) / ux : ux < 0 ? (A - me.x) / ux : Infinity, ty = uy > 0 ? (H - A - me.y) / uy : uy < 0 ? (A - me.y) / uy : Infinity;
      const t = Math.min(tx, ty, len), ax = me.x + ux * t, ay = me.y + uy * t;
      c.setTransform(ux * k, uy * k, -uy * k, ux * k, ax, ay);
      c.fillStyle = '#140c1c'; c.beginPath(); c.moveTo(14, 0); c.lineTo(-10, -12); c.lineTo(-5, 0); c.lineTo(-10, 12); c.closePath(); c.fill();
      c.fillStyle = '#ffd25a'; c.beginPath(); c.moveTo(11, 0); c.lineTo(-7, -9); c.lineTo(-3, 0); c.lineTo(-7, 9); c.closePath(); c.fill();
      c.setTransform(1, 0, 0, 1, 0, 0);
      // The "unlit" pip (a grey lantern glass) and the distance, toward the screen's middle from the arrow.
      const bx = Math.round(ax - ux * 22 * k), by = Math.round(ay - uy * 22 * k);
      c.fillStyle = '#140c1c'; c.fillRect(bx - 5 * k, by - 7 * k, 10 * k, 12 * k);
      c.fillStyle = '#5a5666'; c.fillRect(bx - 3 * k, by - 5 * k, 6 * k, 8 * k); c.fillStyle = '#8a8696'; c.fillRect(bx - 2 * k, by - 4 * k, 2 * k, 2 * k);
      const tiles = Math.round(Math.hypot(p.x - this.player.x, p.y - this.player.y) / TILE);
      c.font = `bold ${Math.round(10 * k)}px "Pixelify Sans", monospace`; c.textAlign = 'center'; c.textBaseline = 'top';
      c.fillStyle = '#140c1c'; c.fillText(`${tiles}`, bx + k, by + 7 * k);
      c.fillStyle = '#ffd25a'; c.fillText(`${tiles}`, bx, by + 6 * k);
    }
    c.restore();
    this.cam.x = cam0.x; this.cam.y = cam0.y;
  }
  /** A frame's silhouette in `color`, laid one px out on each side at the current origin (drawMob's): its rim. */
  private rimFrame(sheet: HTMLCanvasElement, sx: number, w: number, h: number, color: string): void {
    const t = this.rimScratch ??= document.createElement('canvas');
    if (t.width < w || t.height < h) { t.width = Math.max(t.width, w); t.height = Math.max(t.height, h); }
    const g = t.getContext('2d')!;
    g.globalCompositeOperation = 'source-over'; g.clearRect(0, 0, t.width, t.height);
    g.drawImage(sheet, sx, 0, w, h, 0, 0, w, h);
    g.globalCompositeOperation = 'source-in'; g.fillStyle = color; g.fillRect(0, 0, w, h);
    g.globalCompositeOperation = 'source-over';
    const c = this.ctx, x0 = -Math.floor(w / 2);
    for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]] as const) c.drawImage(t, 0, 0, w, h, x0 + dx, dy, w, h);
  }
  /**
   * S10b (the Director): the world bosses' bodies drawn again over the night, the ash and the fog (after the weather's
   * screen pass, before the plates), so their own colours and rims hold outside the Keeper's light; at 85% so a Keeper
   * standing in front still shows through. Their identity marks ride on top.
   */
  private drawBossesOver(inView: (x: number, y: number, pad?: number) => boolean, iso: boolean): void {
    const list = this.mobs.mobs.filter(m => m.hp > 0 && m.def.sheet && BOSS_RIM[m.def.sheet] && inView(m.x, m.y, 160));
    if (!list.length) return;
    const c = this.ctx, s = this.scale, cam0 = { x: this.cam.x, y: this.cam.y };
    c.save();
    for (const m of list) {
      if (iso) this.isoAt(m.x, m.y); else c.setTransform(s, 0, 0, s, -this.cam.x * s, -this.cam.y * s);
      c.globalAlpha = .85;
      this.drawMob(m);
      c.globalAlpha = 1;
    }
    c.restore();
    this.cam.x = cam0.x; this.cam.y = cam0.y;
  }
  /** Lay `color` at `alpha` over a sheet frame's own pixels only, at the current transform's origin (drawMob's). */
  private tintFrame(sheet: HTMLCanvasElement, sx: number, w: number, h: number, color: string, alpha: number): void {
    const t = this.tintScratch ??= document.createElement('canvas');
    if (t.width < w || t.height < h) { t.width = Math.max(t.width, w); t.height = Math.max(t.height, h); }
    const g = t.getContext('2d')!;
    g.globalCompositeOperation = 'source-over'; g.clearRect(0, 0, t.width, t.height);
    g.drawImage(sheet, sx, 0, w, h, 0, 0, w, h);
    g.globalCompositeOperation = 'source-atop'; g.fillStyle = color; g.fillRect(0, 0, w, h);
    const c = this.ctx, was = c.globalAlpha;
    c.globalAlpha = was * alpha; c.drawImage(t, 0, 0, w, h, -Math.floor(w / 2), 0, w, h); c.globalAlpha = was;
  }
  private drawMob(m: Mob): void {
    // Underground (a burrow, S6): only the stir on the ground shows where it will rise.
    if ((m.hidden ?? 0) > 0) return;
    // S10: a scaled world boss (the Antlered Storm, ×3): the same figure, nearest-neighbour, round its feet.
    setMobScaleCap(optHdFigures() && envDetail() !== 'low' ? 3 : 2);
    const S = mobScale(m);
    if (S !== 1) { this.ctx.save(); this.ctx.imageSmoothingEnabled = false; this.ctx.translate(Math.round(m.x), Math.round(m.y)); this.ctx.scale(S, S); this.ctx.translate(-Math.round(m.x), -Math.round(m.y)); try { this.drawMobBody(m); } finally { this.ctx.restore(); } this.drawStormMark(m, S); return; }
    this.drawMobBody(m);
  }
  /** S10: what the Antlered Storm is — white sparks at its antler tips and the Oak's glass-vein cyan along them. */
  private drawStormMark(m: Mob, S: number): void {
    if (m.def.sheet === 'last-siege' || m.def.sheet === 'fogmother') { this.drawNightBossMark(m, S); return; }
    if (m.def.id !== 'rootglass-hart') return;
    const c = this.ctx, h = mobCell(m.def).h * S, X = Math.round(m.x), Y = Math.round(m.y - h), f = m.face, still = this.still || envDetail() === 'low';
    const tips: [number, number][] = [[-10, 2], [-4, -2], [4, -2], [10, 2], [-14, 8], [14, 8]];
    c.save();
    c.fillStyle = '#7affd0'; c.globalAlpha = .85;
    for (const [dx, dy] of tips) { const x = X + dx * f + f * 8, y = Y + dy + 6; c.fillRect(x, y, 2, 4); }
    for (let i = 0; i < tips.length; i++) {
      const [dx, dy] = tips[i], on = still || Math.floor(this.time * 5 + i * 1.7) % 3 !== 0;
      if (!on) continue;
      const x = X + dx * f + f * 8, y = Y + dy + 4;
      c.globalAlpha = 1; c.fillStyle = '#ffffff'; c.fillRect(x, y, 2, 2);
      c.globalAlpha = .5; c.fillStyle = '#cfe8ff'; c.fillRect(x - 1, y + 1, 4, 1); c.fillRect(x + 1, y - 1, 1, 4);
    }
    c.restore();
  }
  /**
   * S10b: what the night's world bosses are, at a glance — the Last Siege: embers rising off the coal in its catapult's
   * cup and a smoke curl; the Fogmother: three pale fog wisps slowly circling her hem. A few pixels each; steady on Low.
   */
  private drawNightBossMark(m: Mob, S: number): void {
    const c = this.ctx, h = mobCell(m.def).h * S, X = Math.round(m.x), Y = Math.round(m.y), still = this.still || envDetail() === 'low';
    const px = (x: number, y: number, w: number, hh: number, col: string, a = 1) => { c.globalAlpha = a; c.fillStyle = '#140c1c'; c.fillRect(x - 1, y - 1, w + 2, hh + 2); c.fillStyle = col; c.fillRect(x, y, w, hh); };
    c.save();
    if (m.def.sheet === 'last-siege') {
      // The coal in the catapult's cup (its top corner, the far side from the ram): embers rising, a smoke curl.
      const cx = X - m.face * Math.round(h * .32), cy = Math.round(Y - h + 4);
      px(cx - 3, cy - 3, 6, 5, '#ff8a2e'); px(cx - 1, cy - 2, 2, 2, '#fff2a8');
      for (let i = 0; i < 4; i++) {
        const t = still ? (i + 1) / 5 : (this.time * .7 + i / 4) % 1, x = cx + Math.round(Math.sin(t * 6 + i) * 4), y = cy - 4 - Math.round(t * 26);
        px(x, y, 3, 3, i % 2 ? '#ffb347' : '#fff2a8', still ? 1 : Math.max(.3, 1 - t));
      }
      c.globalAlpha = .7; c.fillStyle = '#9a9088';
      for (let i = 0; i < 3; i++) c.fillRect(cx - 4 + i * 3, cy - 34 - i * 4, 4, 3);
    } else {
      // Three fog wisps circling her hem, pale, outlined so they read on fog.
      for (let i = 0; i < 3; i++) {
        const a = (still ? .6 : this.time * .6) + i * Math.PI * 2 / 3, x = X + Math.round(Math.cos(a) * 9 * S), y = Y - 3 + Math.round(Math.sin(a) * 2 * S);
        px(x - 7, y, 15, 3, '#d6d2da', .95); c.fillStyle = '#ffffff'; c.fillRect(x - 2, y, 5, 1);
        px(x - 3 + (i % 2 ? 4 : -4), y - 3, 5, 2, '#eef0f4', .9);
      }
    }
    c.restore();
  }
  private drawMobBody(m: Mob): void {
    if ((m.hidden ?? 0) > 0) return;
    const c = this.ctx, d = this.vis(m.def), sheet = mobSheet(m.def), f = Math.floor(m.t * 6) % Math.max(1, Math.round(sheet.width / d.w));
    // The target stands in a red pixel square (Tibia).
    if (m === this.mobs.target) { c.strokeStyle = '#ff4a3a'; c.lineWidth = 1; c.strokeRect(Math.round(m.x - d.w / 2) - 2.5, Math.round(m.y - d.h) - 2.5, d.w + 5, d.h + 5); }
    c.save();
    // A floater drifts a little above the floor; a ghost is half there, flickering.
    const lift = d.floats ? Math.round(2 + Math.sin(m.t * 2.4) * 2) : 0;
    // S3: a bite reads — a hitch back (the wind-up), a lunge in (the blow), a settle — never under reduced motion.
    const lg = m.lungeAt === undefined || this.still ? -1 : this.mobs.now - m.lungeAt;
    const lunge = lg < 0 || lg >= .2 ? 0 : lg < .05 ? -1 : lg < .13 ? 3 : 1;
    c.translate(Math.round(m.x) + lunge * m.face, Math.round(m.y - d.h - lift) + (lunge > 1 ? 1 : 0));
    if (m.face < 0) c.scale(-1, 1);
    if (d.ghost) c.globalAlpha = .62 + Math.sin(m.t * 7 + m.hx) * .14 + (Math.random() < .04 ? -.25 : 0);
    // A Mirrored copy (S6): a little see-through, a breath grey (Glim dims beside it).
    if (m.mirror) c.globalAlpha *= .62;
    // Teleport's wind-up: it thins out where it stands before it is gone.
    if ((m.blinkT ?? 0) > 0) c.globalAlpha *= .35 + .65 * Math.max(0, (m.blinkT ?? 0) / .45);
    // Isometric B's HD creatures (td-hd-creatures.ts): posed per clip, the true facing baked (never a mirror).
    // (S10b: a world boss with its own body — the tower, the Fogmother — is drawn from its own sheet in both views.)
    if (optHdFigures() && hasHdModel(m.def.id) && !m.def.sheet && envDetail() !== 'low') {
      c.restore(); c.save();
      c.translate(Math.round(m.x), Math.round(m.y) + 1 - lift);
      if (d.ghost) c.globalAlpha = .62 + Math.sin(m.t * 7 + m.hx) * .14;
      if (m.mirror) c.globalAlpha *= .62;
      if ((m.blinkT ?? 0) > 0) c.globalAlpha *= .35 + .65 * Math.max(0, (m.blinkT ?? 0) / .45);
      const clip = hdClip(m, this.time);
      this.paintHdCreature(c, m.def.id, this.hdRow(m, m.x, m.y, m.face), clip.anim, clip.f, eliteTint(m), m.hit > 0, d.ghost);
      c.restore();
      if (m.elite) drawAffixTells(c, m, this.time, this.still);
      drawBodyTell(c, m, this.time, this.still);
      drawMobS6Air(c, m, this.time, this.still);
      return;
    }
    // S10b (the Director): a world boss with its own body wears a 1-px rim of its colour, so it holds outside the light.
    const rim = m.def.sheet ? BOSS_RIM[m.def.sheet] : undefined;
    if (rim) this.rimFrame(sheet, f * d.w, d.w, d.h, rim);
    c.drawImage(sheet, f * d.w, 0, d.w, d.h, -Math.floor(d.w / 2), 0, d.w, d.h);
    // An elite's body tone: a champion blue, a unique leader a breath of gold (never over 25 %).
    // The tints lie on the figure only (a scratch copy of its frame, tinted, laid over it): on the opaque world canvas a
    // source-atop fill coloured the whole cell, grass and all (S6 fix: the box round every champion).
    const tint = eliteTint(m);
    if (tint) this.tintFrame(sheet, f * d.w, d.w, d.h, tint.color, tint.alpha * (d.ghost ? .7 : 1));
    if (m.hit > 0) this.tintFrame(sheet, f * d.w, d.w, d.h, '#ffffff', .7);
    c.restore();
    if (m.elite) drawAffixTells(c, m, this.time, this.still);
    // S6: a body tell's glow, a Bone Ward's shards.
    drawBodyTell(c, m, this.time, this.still);
    drawMobS6Air(c, m, this.time, this.still);
  }
  /** A skeleton the Keeper raised: violet-eyed bones, a faint violet glow at its feet, its life in a small violet bar. */
  private drawRaised(k: Minion): void {
    // S9: an Elder Beast is the called beast grown ×1.5 with moss on its back; a Grave-Mage a skeleton with its lantern;
    // the Ossuary Golem a skeleton built twice as big of tidy ivory bones.
    if (k.kind === 'elder') {
      // Grown: half again the Keeper's height (the spirit beast's frame is 30 art px, drawn at half in HD: ×3 stands about 1.5 Keepers).
      const c = this.ctx;
      c.save(); c.translate(Math.round(k.x), Math.round(k.y)); c.scale(ELDER_SCALE, ELDER_SCALE);
      drawBeast(c, { x: 0, y: 0, face: k.face, age: 1, kind: 'called' }, this.time, this.still);
      c.fillStyle = THORN_FX.wild.edge; c.fillRect(-4, -11, 8, 1); c.fillStyle = '#6eae52'; c.fillRect(-3, -12, 2, 1); c.fillRect(1, -12, 2, 1);
      c.fillStyle = '#c9a66b'; c.fillRect(k.face * 4, -15, 1, 3); c.fillRect(k.face * 6, -15, 1, 2);
      c.restore();
      const w = 18, frac = Math.max(0, k.hp / k.maxHp);
      c.fillStyle = '#1a1014'; c.fillRect(Math.round(k.x - w / 2) - 1, Math.round(k.y - 30 * ELDER_SCALE - 5), w + 2, 3);
      c.fillStyle = THORN_FX.wild.body; c.fillRect(Math.round(k.x - w / 2), Math.round(k.y - 30 * ELDER_SCALE - 4), Math.round(w * frac), 1);
      this.allyMark(k.x, k.y, 30 * ELDER_SCALE, 14);
      return;
    }
    if (k.kind === 'golem') { const c = this.ctx, g = optHdFigures() && envDetail() !== 'low' ? 1.35 : 2; c.save(); c.translate(Math.round(k.x), Math.round(k.y)); c.scale(g, g); c.translate(-Math.round(k.x), -Math.round(k.y)); this.drawRaisedBody({ ...k, kind: undefined }); c.restore(); this.allyMark(k.x, k.y, (optHdFigures() && envDetail() !== 'low' ? 56 : 30) * g, 16); return; }
    this.drawRaisedBody(k);
    this.allyMark(k.x, k.y, optHdFigures() && envDetail() !== 'low' ? 56 : 30);
    if (k.kind === 'mage') {
      // Its small lantern, in the colour of its element.
      // (The HD figure stands about twice as tall: the lantern hangs at its hand either way.)
      const c = this.ctx, col = k.el === 'fire' ? '#ff8a2e' : k.el === 'cold' ? '#8fd8ff' : k.el === 'arrow' ? '#8fc25a' : '#b06bff';
      const hd = optHdFigures() && envDetail() !== 'low', u = hd ? 2 : 1, lx = Math.round(k.x + k.face * 5 * u), ly = Math.round(k.y - 17 * u);
      c.fillStyle = '#5a4020'; c.fillRect(lx, ly + 3 * u, u, 4 * u);
      c.fillStyle = col; c.fillRect(lx - u, ly, 3 * u, 3 * u);
      c.fillStyle = '#fffbe8'; c.fillRect(lx, ly + u, u, u);
    }
  }
  /**
   * The ally mark every summon and called beast of this Keeper wears (the Director, S9 review: ally from enemy at a
   * glance): a violet ring at its feet and a violet pip over its head. Low: the ring only, every other step.
   */
  private allyMark(x: number, y: number, h: number, r = 9): void {
    const c = this.ctx, X = Math.round(x), Y = Math.round(y), low = envDetail() === 'low';
    c.globalAlpha = .85; c.fillStyle = ALLY_VIOLET;
    for (const [i, q] of groundRing(r).entries()) if (!low || i % 2 === 0) c.fillRect(X + q.x, Y + q.y, 1, 1);
    if (!low) { const top = Math.round(y - h - 6); c.fillRect(X - 1, top, 3, 1); c.fillRect(X, top - 1, 1, 3); c.fillStyle = '#efe0ff'; c.fillRect(X, top, 1, 1); }
    c.globalAlpha = 1;
  }
  private drawRaisedBody(k: Minion): void {
    const c = this.ctx, d = this.vis(RAISED_SKELETON), sheet = mobSheet(RAISED_SKELETON), f = Math.floor(k.t * 6) % Math.max(1, Math.round(sheet.width / d.w));
    c.globalAlpha = .35; c.fillStyle = '#b06bff'; c.fillRect(Math.round(k.x - 7), Math.round(k.y - 2), 14, 3); c.globalAlpha = 1;
    // Isometric B: the HD raised skeleton, climbing out of the ground (clipped at the feet) for its first half second.
    if (optHdFigures() && envDetail() !== 'low') {
      const rise = Math.max(0, 1 - k.t / .5), hd = d.h;
      c.save();
      c.translate(Math.round(k.x), Math.round(k.y) + 1);
      if (rise > 0) { c.beginPath(); c.rect(-40, -200, 80, 200); c.clip(); c.translate(0, Math.round(rise * hd * .7)); }
      if (k.life < 3) c.globalAlpha = .4 + .6 * (k.life / 3);
      const clip = hdClip({ x: k.x, y: k.y, t: k.t, cd: k.cd, rcd: 9, tell: 0, def: RAISED_SKELETON }, this.time);
      this.paintHdCreature(c, RAISED_SKELETON.id, this.hdRow(k, k.x, k.y, k.face), clip.anim, clip.f, null, k.hit > 0);
      c.restore();
    } else {
    c.save();
    // Rising out of the ground for its first half second; fading as its time runs out.
    const rise = Math.max(0, 1 - k.t / .5);
    c.translate(Math.round(k.x), Math.round(k.y - d.h + rise * d.h * .6));
    if (k.face < 0) c.scale(-1, 1);
    if (k.life < 3) c.globalAlpha = .4 + .6 * (k.life / 3);
    c.drawImage(sheet, f * d.w, 0, d.w, Math.round(d.h * (1 - rise * .6)), -Math.floor(d.w / 2), 0, d.w, Math.round(d.h * (1 - rise * .6)));
    if (k.hit > 0) { c.globalCompositeOperation = 'source-atop'; c.globalAlpha = .6; c.fillStyle = '#ffffff'; c.fillRect(-d.w / 2, 0, d.w, d.h); }
    c.restore();
    }
    const w = 14, frac = Math.max(0, k.hp / k.maxHp);
    c.fillStyle = '#1a1014'; c.fillRect(Math.round(k.x - w / 2) - 1, Math.round(k.y - d.h - 5), w + 2, 3);
    c.fillStyle = '#b06bff'; c.fillRect(Math.round(k.x - w / 2), Math.round(k.y - d.h - 4), Math.round(w * frac), 1);
  }
  // ── Corpses (td-corpse.ts): the fallen lie where they fell and rot; E or a tap opens one ──
  private corpseOpen: string | null = null;
  private corpseSig = '';
  /** The corpse window's view (what is still in it), or null when it is shut. */
  corpseView(): CorpseView | null {
    const cp = this.corpseOpen ? this.mobs.remains.find(c => c.id === this.corpseOpen) : undefined;
    if (!cp) return null;
    const stage = corpseStage(this.mobs.age - cp.born, cp.boss);
    return {
      id: cp.id, name: cp.kind.name, stage: stage === 'gone' ? 'bones' : stage,
      rows: this.mobs.corpseLoot(cp.id).map(g => ({ id: g.id, label: g.label, color: g.color, coins: g.coins, qty: g.qty })),
    };
  }
  openCorpse(id: string): boolean {
    if (!this.mobs.remains.some(c => c.id === id)) return false;
    this.corpseOpen = id; this.corpseSig = '';
    this.stepCorpse();
    return true;
  }
  closeCorpse(): void { if (!this.corpseOpen) return; this.corpseOpen = null; this.corpseSig = ''; this.options.onCorpse?.(null); }
  get corpseIsOpen(): boolean { return !!this.corpseOpen; }
  /** Take one piece (a drop id) or everything ('all') from the open corpse. Returns how many went into the satchel. */
  takeFromCorpse(what: string): number {
    const v = this.corpseView();
    if (!v) return 0;
    let n = 0;
    for (const row of v.rows) {
      if (what !== 'all' && row.id !== what) continue;
      if (this.mobs.takeDrop(row.id)) n++; else { this.say('corpse.full'); break; }
    }
    this.stepCorpse();
    return n;
  }
  // ── The satchel's Nearby tab (td-nearby.ts; docs/design/ui-pass-3.md §A.4): corpses and piles within 8 tiles ──
  /** Is a hostile in sight (the phone's context disc shows Attack while one is)? A target, or a live creature within 8 tiles. */
  hostileNear(radius = 128): boolean {
    if (this.mobs.target && this.mobs.target.hp > 0) return true;
    const p = this.player;
    return this.mobs.mobs.some(m => m.hp > 0 && Math.hypot(m.x - p.x, m.y - p.y) <= radius);
  }
  /** What the Keeper's hand reaches for now with no stall in reach: a corpse with loot ('loot'), a piece ('take'), or null. */
  handVerb(): 'loot' | 'take' | null {
    if (this.mobs.corpseNear(this.player.x, this.player.y, NEARBY_REACH)) return 'loot';
    if (this.mobs.dropNear(this.player.x, this.player.y) || this.sharedNear()) return 'take';
    return null;
  }
  private nearbyItem(g: Drop): NearbyItem {
    return { id: g.id, label: g.label, qty: g.qty, coins: g.coins, rarity: g.rarity ?? null, color: g.color, art: g.art || dropIconSrc(g) || '', stack: (!!g.material || (!!g.own && g.qty > 1)) && !g.item && !g.rune, shared: g.id.startsWith('shared:') };
  }
  /** Every container within `radius` of the Keeper's feet, nearest first (the HUD polls it at 4 Hz while the tab is open). */
  nearbyContainers(radius = NEARBY_LIST): NearbyContainer[] {
    const p = this.player, now = this.mobs.age;
    const corpses = this.mobs.remains.map(c => {
      const age = now - c.born;
      return { id: c.id, name: c.kind.name, x: c.x, y: c.y, stage: corpseStage(age, c.boss), rot: corpseRot(age, c.boss), age, items: this.mobs.corpseLoot(c.id).map(g => this.nearbyItem(g)) };
    });
    const loose: LooseDrop[] = [...this.mobs.drops.filter(g => !g.corpse && (g.coins > 0 || this.mobs.takeable(g))), ...this.shared].map(g => ({
      ...this.nearbyItem(g), x: g.x, y: g.y, own: !!g.own, room: !!g.room, by: g.by ?? '',
    }));
    return nearbyList(p.x, p.y, corpses, loose, radius);
  }
  /** The Nearby list's signature (td-nearby nearbySig): the HUD redraws only when it changes. */
  nearbySignature(radius = NEARBY_LIST): string { return nearbySig(this.nearbyContainers(radius)); }
  /** The container a take is walking to (the row says "Walking…"). */
  nearbyWalking: string | null = null;
  /**
   * Take from a Nearby container: one piece (its drop id, `qty` of a stack), or 'all'. In reach (≤ 48) it is taken now
   * (the same grant path as the corpse window: takeDrop, a room piece through the room, another Keeper's through the
   * HUD); within 8 tiles the Keeper walks there and takes on arrival. 'walk' | 'taken' | 'full' | 'gone'.
   */
  takeNearby(containerId: string, what: string, qty?: number): 'walk' | 'taken' | 'full' | 'gone' {
    const c = this.nearbyContainers().find(x => x.id === containerId);
    if (!c) return 'gone';
    if (!c.inReach) {
      this.nearbyWalking = containerId;
      const arrive = () => { this.nearbyWalking = null; this.takeNearby(containerId, what, qty); };
      if (!this.walkTo(c.x, c.y + 2, arrive)) { this.nearbyWalking = null; return 'gone'; }
      return 'walk';
    }
    this.path = [];
    let out: 'taken' | 'full' = 'taken';
    for (const it of c.items) {
      if (what !== 'all' && it.id !== what) continue;
      // Another Keeper's piece, and the Keeper's own stack pile: polish2's reusable takes (an explicit amount, so
      // Take all never opens a picker per stack).
      if (it.shared) { const sid = it.id.slice('shared:'.length); if (this.options.onTakeShared) this.options.onTakeShared(sid, qty); else this.options.onGroundTap?.(sid); continue; }
      const own = this.mobs.drops.find(d => d.id === it.id)?.own;
      if (own && it.stack && this.options.onTakeOwnStack) { if (!this.options.onTakeOwnStack(own, qty ?? it.qty)) { out = 'full'; break; } continue; }
      const id = qty && it.stack && qty < it.qty ? this.splitDrop(it.id, qty) : it.id;
      if (!id) continue;
      const g = this.mobs.drops.find(d => d.id === id);
      if (g && g.coins > 0 && !g.room) { this.mobs.takeDrop(id); continue; }
      // A refusal (a full satchel) stops the sweep: the host already said why, the rest stays on the ground.
      if (!this.mobs.takeDrop(id)) { if (g?.room) continue; out = 'full'; if (id !== it.id) this.mergeDrop(id, it.id); break; }
    }
    if (this.corpseOpen) this.stepCorpse();
    return out;
  }
  /**
   * Split `n` off a stack lying on the ground (a partial take): the new drop lies where it was and is returned; the
   * rest stays as it was, its count redrawn (a corpse's or the fight's stack; own piles go through onTakeOwnStack).
   */
  private splitDrop(id: string, n: number): string | null {
    const g = this.mobs.drops.find(d => d.id === id);
    if (!g || !(n > 0) || n >= g.qty || g.room || g.own) return null;
    const nid = `${g.id}~p${++this.splitSeq}`;
    const name = stackName(g.label);
    g.qty -= n;
    g.label = g.qty > 1 ? `${name} ×${g.qty}` : name;
    this.mobs.drops.push({ ...g, id: nid, qty: n, label: n > 1 ? `${name} ×${n}` : name });
    return nid;
  }
  private splitSeq = 0;
  /** A split piece the satchel refused goes back onto its stack (an own drop's token too). */
  private mergeDrop(from: string, into: string): void {
    const i = this.mobs.drops.findIndex(d => d.id === from), g = this.mobs.drops.find(d => d.id === into);
    if (i < 0 || !g) return;
    const f = this.mobs.drops[i];
    this.mobs.drops.splice(i, 1);
    g.qty += f.qty;
    const name = stackName(g.label);
    g.label = g.qty > 1 ? `${name} ×${g.qty}` : name;
  }
  /** Keep the window honest: shut when the Keeper walks off or the corpse is gone; tell the HUD when its contents change. */
  private stepCorpse(): void {
    if (!this.corpseOpen) return;
    const cp = this.mobs.remains.find(c => c.id === this.corpseOpen);
    if (!cp || Math.hypot(cp.x - this.player.x, cp.y - this.player.y) > CORPSE_REACH * 2.4) { this.closeCorpse(); return; }
    const v = this.corpseView();
    const sig = v ? `${v.stage}|${v.rows.map(r => r.id).join(',')}` : '';
    if (sig !== this.corpseSig) { this.corpseSig = sig; this.options.onCorpse?.(v); }
  }
  /** A corpse: its stage's sprite (flipped to the way it fell), the flies over a rotting one, a bag pip when there is loot in reach. */
  private drawCorpse(cp: Corpse): void {
    const age = this.mobs.age - cp.born, stage = corpseStage(age, cp.boss);
    if (stage === 'gone') return;
    const c = this.ctx, x = Math.round(cp.x), y = Math.round(cp.y);
    c.globalAlpha = corpseAlpha(age, cp.boss);
    if (optHdFigures() && hasHdModel(cp.kind.id) && envDetail() !== 'low') {
      // Isometric B: the HD creature's own death clip, then its last frame lies there; rot darkens it, the bones bleach.
      c.save(); c.translate(x, y + 1);
      const tone = stage === 'rotting' ? { color: '#2a1c22', alpha: .4 } : stage === 'bones' ? { color: '#d8cfc0', alpha: .45 } : null;
      this.paintHdCreature(c, cp.kind.id, facingRow(true, true, cp.face < 0), 'death', this.still ? 3 : hdDeathFrame(age), tone, false, cp.kind.ghost);
      c.restore();
    } else {
      const sprite = corpseSprite(cp, stage);
      c.save();
      c.translate(x, y + 2 - sprite.height);
      if (cp.face < 0) c.scale(-1, 1);
      c.drawImage(sprite, -Math.floor(sprite.width / 2), 0);
      c.restore();
    }
    c.globalAlpha = 1;
    // Flies over the rotting (a few dark pixels with a flicker of wing); none under reduced motion.
    if (stage === 'rotting' && !this.still) for (const f of flyDots(cp, this.time)) {
      c.fillStyle = '#1a1218'; c.fillRect(f.x, f.y, 1, 1);
      if (f.wing) { c.globalAlpha = .55; c.fillStyle = '#c8c8d8'; c.fillRect(f.x - 1, f.y - 1, 1, 1); c.globalAlpha = 1; }
    }
    // Loot in it and the Keeper close: a small bag over it ("E, or tap, to open").
    if (this.mobs.corpseNear(this.player.x, this.player.y)?.id === cp.id && this.corpseOpen !== cp.id) {
      const bob = this.still ? 0 : Math.round(Math.sin(this.time * 3.2));
      const bx = x - 3, by = y - corpseSize(cp).body - 11 + bob;
      c.fillStyle = '#2a1a24'; c.fillRect(bx - 1, by - 1, 8, 8);
      c.fillStyle = '#a8743f'; c.fillRect(bx, by + 1, 6, 5); c.fillStyle = '#c99657'; c.fillRect(bx + 1, by, 4, 2);
      c.fillStyle = '#ffd25a'; c.fillRect(bx + 2, by + 3, 2, 1);
    }
  }
  /** The loot on the ground: the fight's drops, and the screenshot showcase when it is on. */
  private groundLoot(): readonly Drop[] {
    if (!this.showcase.length && !this.shared.length) return this.mobs.drops;
    return [...this.mobs.drops, ...this.shared, ...this.showcase];
  }
  /**
   * Protocol 6: the items on the ground in this area that the room told of — drawn like loot (the rung's light column,
   * a plate in its rarity colour), but never taken by walking over them: a tap walks there and the HUD asks the trade
   * Function, which gives it to whoever reaches it first.
   */
  setSharedGround(items: readonly { id: string; x: number; y: number; name: string; rarity: string; def: string; sk?: string; qty?: number; by?: string }[]): void {
    const rung = (r: string): LootRung => (r in LOOT ? r as LootRung : 'common');
    // A stack pile (verb-matrix T1) lies as its material, "Name ×N", with no rarity beam (as a stack drop from the fight).
    this.shared = items.map(g => g.sk && (g.qty ?? 0) > 0
      ? { id: `shared:${g.id}`, x: g.x, y: g.y, coins: 0, qty: g.qty!, material: g.sk, label: g.qty! > 1 ? `${g.name} ×${g.qty}` : g.name, color: '#d8cfb8', age: 99, ...(g.by ? { by: g.by } : {}) }
      : { id: `shared:${g.id}`, x: g.x, y: g.y, coins: 0, qty: 1, item: { definitionId: g.def, rarity: rung(g.rarity), unique: false }, rarity: rung(g.rarity), label: g.name, color: LOOT[rung(g.rarity)].body, age: 99, ...(g.by ? { by: g.by } : {}) });
    this.canvas.setAttribute('data-ground', items.map(g => g.id).join(','));
  }
  /**
   * Protocol 7 (play/social/world-protocol.ts): the room's ground in this area. Each piece lies among the fight's own
   * drops (drawn, magnetised and picked the same way), marked `room`: a pick asks the room (onRoomTake) instead of
   * granting. `items` replaces every room piece here; `add` and `gone` change it. A piece of another Keeper's kill
   * waits (`hold`) until it is anyone's. Gone ids are remembered a while, so an answer racing an update cannot revive one.
   */
  setRoomGround(msg: { area: string; items?: readonly WorldDrop[]; add?: readonly WorldDrop[]; gone?: readonly string[] }, me: string): void {
    const drops = this.mobs.drops;
    if (msg.area !== this.peerArea()) { this.clearRoomGround(); return; }
    this.roomArea = msg.area;
    const lay = (g: WorldDrop): void => {
      if (this.roomGone.has(g.id) || this.roomTaking.has(g.id)) return;
      const i = drops.findIndex(d => d.id === g.id);
      if (i >= 0) drops.splice(i, 1);
      const hold = g.own.length && !g.own.includes(me) ? Math.max(0, g.free) / 1000 : 0;
      drops.push({
        id: g.id, x: g.x, y: g.y, coins: g.coins, qty: g.qty, ...(g.material ? { material: g.material } : {}),
        ...(g.item ? { item: { definitionId: g.item.definitionId, rarity: g.item.rarity as LootRarity, unique: g.item.unique, ...(g.item.level ? { level: g.item.level } : {}) } } : {}),
        ...(g.rune ? { rune: g.rune } : {}), ...(g.rarity ? { rarity: g.rarity as LootRarity } : {}), label: g.label, color: g.color, age: 1,
        ...(this.coop.corpseOf(g.m) ? { corpse: this.coop.corpseOf(g.m) } : {}), room: { hold, wait: 0 },
      });
    };
    if (msg.items) {
      const keep = new Set(msg.items.map(g => g.id));
      for (let i = drops.length - 1; i >= 0; i--) if (drops[i].room && !keep.has(drops[i].id)) drops.splice(i, 1);
      for (const g of msg.items) lay(g);
    }
    for (const g of msg.add ?? []) lay(g);
    for (const id of msg.gone ?? []) {
      this.roomGone.add(id);
      const i = drops.findIndex(d => d.id === id);
      if (i >= 0) drops.splice(i, 1);
    }
    if (this.roomGone.size > 400) for (const id of [...this.roomGone].slice(0, 200)) this.roomGone.delete(id);
    this.markRoomGround();
  }
  /** The room said no (someone else was first, not yet this Keeper's) or the satchel was full: the piece lies again. */
  restoreRoomDrop(g: Drop, wait = 1.5): void {
    this.roomTaking.delete(g.id);
    if (this.roomGone.has(g.id) || this.mobs.drops.some(d => d.id === g.id)) return;
    this.mobs.drops.push({ ...g, room: { hold: g.room?.hold ?? 0, wait } });
    this.markRoomGround();
  }
  /** The room said yes: the piece is this Keeper's (it never comes back on a late update). */
  tookRoomDrop(id: string): void { this.roomTaking.delete(id); this.roomGone.add(id); this.markRoomGround(); }
  /** A piece is on its way to the room (picked, not yet answered). */
  takingRoomDrop(id: string): void { this.roomTaking.add(id); }
  private clearRoomGround(): void {
    this.roomArea = '';
    const drops = this.mobs.drops;
    for (let i = drops.length - 1; i >= 0; i--) if (drops[i].room) drops.splice(i, 1);
    this.markRoomGround();
  }
  private markRoomGround(): void {
    const ids = this.mobs.drops.filter(d => d.room).map(d => d.id);
    this.canvas.setAttribute('data-room-ground', String(ids.length));
  }
  /** A world point in CSS pixels on the page (the e2e hooks' tap targets). */
  private onPage(x: number, y: number, lift = 0): { px: number; py: number } {
    const q = this.clientOf(x, y, lift);
    return { px: q.x, py: q.y };
  }
  /** Where shared ground items are drawn, in CSS pixels on the page (the e2e's tap target). */
  groundOnScreen(): { id: string; x: number; y: number }[] {
    return this.shared.map(g => ({ id: g.id.slice('shared:'.length), ...this.clientOf(g.x, g.y, 4) }));
  }
  /**
   * A drop on the ground: a coin pile, a sack, or gear standing in a pixel light column of its rung (spec §Loot) —
   * the rarer the taller, stepped bands (never a gradient), at most 55% over whatever stands behind it; legendary and
   * up carry motes climbing the column. Common gear only glints. The ground ring is drawn under creatures (drawGroundFx).
   */
  private drawDrop(g: Drop): void {
    const c = this.ctx, X = Math.round(g.x), Y = Math.round(g.y), rung = rungOf(g);
    if (rung) {
      const tn = LOOT[rung], beam = lootBeam(rung), seed = this.dropSeed(g);
      const pulse = this.still ? 1 : .85 + .15 * Math.sin(this.time * 2.6 + seed % 7);
      const glow = dropGlow(rung), icon = this.dropSprite(g);
      for (const b of beamSteps(beam.h)) {
        // Five pixels wide: an edge-tone halo, a body column, a one-pixel core — each band a step dimmer than the one under it.
        const top = Y - 3 + b.y1, h = b.y0 - b.y1, a = b.a * pulse * glow.beam;
        c.globalAlpha = a * .45; c.fillStyle = tn.edge; c.fillRect(X - 2, top, 5, h);
        c.globalAlpha = a; c.fillStyle = tn.body; c.fillRect(X - 1, top, 3, h);
        c.fillStyle = tn.core; c.fillRect(X, top, 1, h);
      }
      const motes = Math.max(beam.motes, glow.motes);
      if (motes && beam.h) {
        c.globalAlpha = .55;
        for (const [i, m] of beamMotes(beam.h, motes, this.still ? 1.3 : this.time, seed).entries()) {
          c.fillStyle = i % 2 ? tn.core : tn.body; c.fillRect(X + m.x, Y - 3 + m.y, 1, 1);
        }
      }
      // A halo round the piece (epic and up): dithered rings of its light, a step dimmer outward.
      for (let r = 0; r < glow.halo; r++) {
        c.globalAlpha = (r ? .22 : .38) * pulse; c.fillStyle = r ? tn.edge : tn.body;
        circlePixels(7 + r * 3).forEach((q, i) => { if ((i + r) % 2 === 0) c.fillRect(X + q.x, Y - 5 + Math.round(q.y / 2), 1, 1); });
      }
      c.globalAlpha = 1;
      if (icon && this.iso) {
        // Iso: tipped back onto the floor with a pixel of thickness, a soft contact shadow under it (td-iso-props).
        drawContact(c, X, Y - 1, 7); drawIsoIcon(c, isoIcon(icon), X, Y, !!(seed & 1));
      } else if (icon) {
        // Its own shape, lying on the ground: a one-pixel dark shadow under it, mirrored by the drop's seed.
        const S = icon.width, x0 = X - (S >> 1), y0 = Y - S + 1;
        c.fillStyle = '#2a1a24'; c.globalAlpha = .55; c.fillRect(x0 + 1, Y - 1, S - 2, 2); c.globalAlpha = 1;
        if (seed & 1) { c.save(); c.translate(X, 0); c.scale(-1, 1); c.drawImage(icon, -(S >> 1), y0); c.restore(); }
        else c.drawImage(icon, x0, y0);
      } else {
        // Until the icon loads: a dark-outlined tile of its colour with a shine.
        c.fillStyle = '#2a1a24'; c.fillRect(X - 4, Y - 6, 9, 5);
        c.fillStyle = tn.edge; c.fillRect(X - 3, Y - 5, 7, 3);
        c.fillStyle = tn.body; c.fillRect(X - 3, Y - 5, 6, 2);
        c.fillStyle = tn.core; c.fillRect(X - 2, Y - 5, 2, 1);
      }
      // A glint: a four-point twinkle that crosses the piece now and then (every drop on its own beat).
      const beat = this.still ? .05 : ((this.time + (seed % 97) / 31) % 2.2) / 2.2;
      if (beat < .12) {
        const gy = icon ? Y - 11 : Y - 6, big = beat > .03 && beat < .09;
        c.fillStyle = '#ffffff'; c.fillRect(X + 2, gy, 1, 1);
        c.globalAlpha = .8; c.fillStyle = tn.core;
        c.fillRect(X + 1, gy, 1, 1); c.fillRect(X + 3, gy, 1, 1); c.fillRect(X + 2, gy - 1, 1, 1); c.fillRect(X + 2, gy + 1, 1, 1);
        if (big) { c.fillRect(X, gy, 1, 1); c.fillRect(X + 4, gy, 1, 1); c.fillRect(X + 2, gy - 2, 1, 1); }
        c.globalAlpha = 1;
      }
    } else if (g.coins > 0) {
      const beat = this.still ? .05 : ((this.time + (this.dropSeed(g) % 97) / 31) % 2.4) / 2.4;
      if (this.iso) drawContact(c, X, Y - 1, 7);
      drawGoldPile(c, X, Y, goldPileSize(g.coins), beat < .12);
    } else if (this.dropSprite(g) && this.iso) {
      drawContact(c, X, Y - 1, 7); drawIsoIcon(c, isoIcon(this.dropSprite(g)!), X, Y, false);
    } else if (this.dropSprite(g)) {
      const icon = this.dropSprite(g)!, S = icon.width;
      c.fillStyle = '#2a1a24'; c.globalAlpha = .55; c.fillRect(X - (S >> 1) + 1, Y - 1, S - 2, 2); c.globalAlpha = 1;
      c.drawImage(icon, X - (S >> 1), Y - S + 1);
    } else {
      if (this.iso) drawContact(c, X, Y - 1, 6);
      c.fillStyle = '#2a1a24'; c.fillRect(X - 4, Y - 8, 8, 8); c.fillStyle = '#a8743f'; c.fillRect(X - 3, Y - 7, 6, 6); c.fillStyle = '#c99657'; c.fillRect(X - 3, Y - 7, 6, 2);
    }
  }
  /** Ground sprites: each icon baked once at 14 px (nearest) when its image has loaded; null until then. */
  private readonly dropSprites = new Map<string, HTMLCanvasElement | null>();
  private dropSprite(g: Drop): HTMLCanvasElement | null {
    const src = g.art || dropIconSrc(g);
    if (!src || typeof Image === 'undefined') return null;
    const hit = this.dropSprites.get(src);
    if (hit !== undefined) return hit;
    this.dropSprites.set(src, null);
    const img = new Image();
    img.onload = () => {
      const cv = document.createElement('canvas'); cv.width = 14; cv.height = 14;
      const x = cv.getContext('2d');
      if (x) { x.imageSmoothingEnabled = false; x.drawImage(img, 0, 0, 14, 14); this.dropSprites.set(src, cv); }
    };
    img.src = src;
    return null;
  }
  private dropSeed(g: Drop): number { let h = 0; for (let i = 0; i < g.id.length; i++) h = (h * 31 + g.id.charCodeAt(i)) | 0; return Math.abs(h); }
  /** The top of a drop's column (its label sits just over it). */
  private dropTop(g: Drop): number { const r = rungOf(g); return g.y - 8 - (r ? lootBeam(r).h : 0); }

  /** The S6 scenes (fxS6): the Keeper steps onto open grass, then the scene is laid and kept going for the camera. */
  private layS6(dt: number): void {
    const p = this.player;
    const calm = (m: Mob) => { m.def = { ...m.def, sight: 0 }; m.wait = 1e9; m.wander = null; };
    if (!this.fxS6Laid) {
      if (this.time < .5) return;
      this.fxS6Laid = true;
      const pc = Math.floor(p.x / TILE), pr = Math.floor(p.y / TILE);
      const open = (c0: number, r0: number) => { for (let dr = -7; dr <= 5; dr++) for (let dc = -12; dc <= 12; dc++) if (!this.level.walkable(c0 + dc, r0 + dr)) return false; return true; };
      search: for (let rad = 6; rad <= 50; rad += 2) for (let k = 0; k < 24; k++) {
        const c = pc + Math.round(Math.cos(k / 24 * Math.PI * 2) * rad), r = pr + Math.round(Math.sin(k / 24 * Math.PI * 2) * rad);
        if (this.level === this.world && this.world.inTown(c, r)) continue;
        if (open(c, r)) { p.x = c * TILE + TILE / 2; p.y = r * TILE + TILE; break search; }
      }
      const at = (type: string, dx: number, dy: number, level?: number): Mob => { const m = this.mobs.place(`fx-s6:${type}:${dx},${dy}`, level ? atZoneLevel(MOBS[type], level) : MOBS[type], p.x + dx, p.y + dy); calm(m); return m; };
      const pack = (type: string, dx: number, dy: number, affixes: string[], name: string | null, n: number) => { for (const m of this.mobs.spawnPack(`fx-s6:${type}`, MOBS[type], p.x + dx, p.y + dy, makePack(name ? 'unique' : 'champion', affixes as never, name, n))) calm(m); };
      if (this.fxS6 === 'aura') {
        pack('bone-walker', -110, -30, ['aura-might', 'extra-strong'], 'Grimfang the Hollow', 2);
        pack('cinder-orc', 96, -6, ['aura-holy-freeze'], null, 2);
        at('orc-warlord', 0, -76, 16); at('cinder-orc', -30, -66, 16); at('cinder-orc', 30, -66, 16);
      } else if (this.fxS6 === 'raise') {
        at('ashsinger', 84, -44, 14);
        // His own aura would burn the singer down before the camera arrives.
        this.mobs.aura = null;
      } else if (this.fxS6 === 'meteor') {
        at('ember-drake', -80, -40, 18); at('orc-warlord', 80, -40, 16);
      } else if (this.fxS6 === 'pets') {
        this.mobs.useStone('raise-skeleton', 3);
      }
    }
    // Keep the scene going: the singer sings the next corpses up, the meteors keep falling beside the Keeper.
    if (this.fxS6 === 'raise') for (const m of this.mobs.mobs) if (m.raised && m.def.sight) calm(m);
    this.fxS6T -= dt;
    if (this.fxS6T > 0) return;
    this.fxS6T = 2.6;
    if (this.fxS6 === 'raise') {
      // The last verse's orcs lie down again (laid to rest), and three fresh dead wait for the next one.
      for (const m of [...this.mobs.mobs]) if (m.raised) this.mobs.fxLayDead(m);
      for (const [dx, dy] of [[-30, -34], [0, -50], [30, -30]]) { const o = this.mobs.place(`fx-s6:dead:${Math.round(this.time * 10)}:${dx}`, atZoneLevel(MOBS['cinder-orc'], 14), p.x + dx, p.y + dy); calm(o); this.mobs.fxLayDead(o); }
      const s = this.mobs.mobs.find(m => m.def.id === 'ashsinger');
      if (s) this.mobs.fxCast(s, 0, p.x, p.y);
      this.fxS6T = 3.2;
    }
    if (this.fxS6 === 'meteor') {
      const d = this.mobs.mobs.find(m => m.def.id === 'ember-drake'), w = this.mobs.mobs.find(m => m.def.id === 'orc-warlord');
      if (d) this.mobs.fxCast(d, 0, p.x - 44, p.y + 6);
      if (w) this.mobs.fxCast(w, 0, p.x + 48, p.y - 4);
    }
  }
  /** Loot pops: a burst in its colour as gear lands, a smaller one rising as it is taken; the showcase, when on. */
  private updateLoot(dt: number): void {
    if (this.fxElite && !this.fxEliteLaid && this.time > .5) {
      // Calm by default (no sight), so the pictures hold; `fight` keeps their sight.
      this.fxEliteLaid = true;
      // Open grass just outside the square (no wild spawns this close to town): the Keeper steps there, the packs
      // stand either side of him with room for their plates, on a desktop and on a phone alike.
      const p = this.player, calm = this.fxElite !== 'fight', pc = Math.floor(p.x / TILE), pr = Math.floor(p.y / TILE);
      const open = (c0: number, r0: number) => { for (let dr = -6; dr <= 4; dr++) for (let dc = -11; dc <= 11; dc++) if (!this.level.walkable(c0 + dc, r0 + dr)) return false; return true; };
      search: for (let rad = 6; rad <= 44; rad += 2) for (let k = 0; k < 24; k++) {
        const c = pc + Math.round(Math.cos(k / 24 * Math.PI * 2) * rad), r = pr + Math.round(Math.sin(k / 24 * Math.PI * 2) * rad);
        if (this.level === this.world && this.world.inTown(c, r)) continue;
        if (open(c, r)) { p.x = c * TILE + TILE / 2; p.y = r * TILE + TILE; break search; }
      }
      const lay = (type: string, dx: number, dy: number, pack: ReturnType<typeof makePack>) => {
        const def = MOBS[type];
        if (!def) return;
        for (const m of this.mobs.spawnPack(`fx-elite:${type}`, calm ? { ...def, sight: 0 } : def, p.x + dx, p.y + dy, pack)) if (calm) { m.def = { ...m.def, sight: 0 }; m.wait = 1e9; }
      };
      // Side by side on a wide view; on a narrow one (a phone), the unique ahead and the champions behind.
      const wide = this.cam.w >= 320;
      lay('cinder-bailiff', wide ? 84 : 0, wide ? -4 : 92, makePack('champion', ['extra-fast'], null, 2));
      lay('bone-walker', wide ? -84 : 0, wide ? -4 : -80, makePack('unique', ['cold-aura', 'extra-strong', 'mana-burn'], 'Grimfang the Hollow', 3));
    }
    if (this.fxS6) this.layS6(dt);
    // For the elite specs: what packs walk round the Keeper ("champion:3,unique:1,minion:3").
    let ch = 0, un = 0, mi = 0;
    for (const m of this.mobs.mobs) if (m.elite) { if (m.elite.role === 'minion') mi++; else if (m.elite.rank === 'champion') ch++; else un++; }
    const seen = `champion:${ch},unique:${un},minion:${mi}`;
    if (seen !== this.eliteSeen) { this.eliteSeen = seen; this.canvas.setAttribute('data-elites', seen); }
    if (this.fxGold && !this.fxGoldLaid) {
      // Just past the Keeper's pull (8 tiles), so they lie still until he walks over: a few coins, a pile, a heap.
      this.fxGoldLaid = true;
      const p = this.player;
      for (const [i, coins, dx, dy] of [[0, 12, 134, -2], [1, 64, 152, 4], [2, 640, 202, -4]] as const) {
        this.mobs.drops.push({ id: `fx-gold:${i}`, x: p.x + dx, y: p.y + dy, coins, qty: 0, label: `${coins} Gold`, color: GOLD_RAMP[0], age: 1 });
      }
    }
    // For the screenshot spec: how many Gold piles lie on the ground.
    const piles = this.mobs.drops.reduce((n, g) => n + (g.coins > 0 ? 1 : 0), 0);
    if (piles !== this.goldSeen) { this.goldSeen = piles; this.canvas.setAttribute('data-gold-piles', String(piles)); }
    for (const q of this.pops) q.age += dt;
    this.pops = this.pops.filter(q => q.age < q.life);
    // The showcase lies down a second after each arrival, round wherever the Keeper stands.
    if (this.fxLoot && this.showcaseLevel !== this.level) {
      this.showcase = [];
      if ((this.showcaseT += dt) > 1) { this.showcase = this.makeShowcase(); this.showcaseLevel = this.level; this.showcaseT = 0; }
    }
    const p = this.player;
    if (this.seenLevel !== this.level) { this.seenLevel = this.level; this.seenDrops.clear(); for (const g of this.groundLoot()) { const r = rungOf(g); if (r) this.seenDrops.set(g.id, { x: g.x, y: g.y, rung: r }); } return; }
    const now = new Set<string>();
    for (const g of this.groundLoot()) {
      const r = rungOf(g);
      if (!r) continue;
      now.add(g.id);
      if (!this.seenDrops.has(g.id)) {
        this.pops.push({ x: g.x, y: g.y - 3, rung: r, age: 0, life: .4, kind: 'drop', seed: this.dropSeed(g) });
        // A rare drop: Glim gasps and hops to it, the host gives it its word (glim-react.ts).
        if (!this.showcase.includes(g) && (r === 'epic' || r === 'legendary' || r === 'mythic' || r === 'singular')) {
          this.options.onGlimCue?.({ kind: 'rare', rarity: r });
          if (this.glim.shown) { this.glimPoint(g.x, g.y - 18, 1.2, false); this.glimBurst(g.x, g.y - 18, 8); }
          if (this.pet) this.petFeel('alert');
        }
      }
      this.seenDrops.set(g.id, { x: g.x, y: g.y, rung: r });
    }
    for (const [id, g] of this.seenDrops) {
      if (now.has(id)) continue;
      this.seenDrops.delete(id);
      // Taken: it vanished at the Keeper's feet (a drop that lay out its time just goes).
      if (Math.hypot(g.x - p.x, g.y - p.y) < 30) this.pops.push({ x: g.x, y: g.y - 3, rung: g.rung, age: 0, life: .45, kind: 'pick', seed: id.length * 13 });
    }
    if (this.pops.length > 12) this.pops.splice(0, this.pops.length - 12);
    // For the screenshot spec: the canvas says when a pop is in the air.
    const popping = this.pops.length ? 'pop' : '';
    if (popping !== this.popSeen) { this.popSeen = popping; this.canvas.setAttribute('data-loot-pop', popping); }
  }
  private makeShowcase(): Drop[] {
    const p = this.player, rows: [LootRung, string, number, number, string][] = [
      ['common', 'Worn Cap', -84, 44, 'starter-axe'], ['uncommon', 'Ashwood Staff', -28, 44, 'nullthorn-staff'], ['rare', 'Ember Ring', 28, 44, 'anchor-ring'], ['epic', 'Hexed Mantle', 84, 44, 'keepers-mantle'],
      ['legendary', 'Pyrelord Crown', -60, 104, 'crown-of-the-first-dawn'], ['mythic', 'Eclipse Shard', 0, 104, 'eclipse-longblade'], ['singular', 'Void Rune', 60, 104, ''],
    ];
    return rows.map(([rung, label, dx, dy, def], i) => ({
      id: `fx-showcase:${i}`, x: p.x + dx, y: p.y + dy, coins: 0, qty: 0, rarity: rung, label, color: LOOT[rung].body, age: 0,
      ...(def ? { item: { definitionId: def, rarity: rung, unique: false } } : { rune: 'void' }),
    }));
  }

  /** The effects pass's own pixels: an aura's motes (≤ 10 alive), the shards a Dark Ward sheds as it drinks a blow. */
  private updateFx(dt: number): void {
    for (const m of this.motes) m.age += dt;
    this.motes = this.motes.filter(m => m.age < m.life);
    const p = this.player, ward = this.mobs.ward;
    if (ward < this.wardSeen - .5 && !this.still) {
      const shards = this.motes.filter(m => m.kind === 'shard').length;
      for (let i = 0; i < Math.min(SHARDS - shards, 3); i++) {
        const a = Math.random() * Math.PI * 2, x = p.x + Math.cos(a) * 13, y = p.y - 18 + Math.sin(a) * 18;
        this.motes.push({ x, y, sx: x, sy: y, age: 0, life: .6, kind: 'shard', seed: Math.random() });
      }
    }
    this.wardSeen = ward;
    const aura = this.mobs.aura;
    const kind = aura === 'aura-siphon' ? 'life' : aura === 'aura-embers' ? 'ember' : null;
    this.motes = this.motes.filter(m => m.kind === 'shard' || m.kind === kind);
    if (!kind || this.still) return;
    this.moteT -= dt;
    const alive = this.motes.filter(m => m.kind === kind).length;
    if (this.moteT > 0 || alive >= MOTES) return;
    if (kind === 'ember') {
      // Embers rise from the ground anywhere inside the ring.
      this.moteT = .11;
      const a = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * (this.mobs.auraRadius - 4), x = p.x + Math.cos(a) * d, y = p.y + Math.sin(a) * d;
      this.motes.push({ x, y, sx: x, sy: y, age: 0, life: .9 + Math.random() * .4, kind, seed: Math.random() });
    } else {
      // Siphoning flows inward: from the foes in the ring to the Keeper's chest (from the ring's edge, slower, with none near).
      const foes = this.mobs.mobs.filter(m => Math.hypot(m.x - p.x, m.y - p.y) <= this.mobs.auraRadius);
      let sx: number, sy: number;
      if (foes.length) { const f = foes[Math.floor(Math.random() * foes.length)]; this.moteT = .12; sx = f.x; sy = f.y - f.def.h / 2; }
      else { if (alive >= 5) return; this.moteT = .32; const a = Math.random() * Math.PI * 2; sx = p.x + Math.cos(a) * this.mobs.auraRadius; sy = p.y + Math.sin(a) * this.mobs.auraRadius; }
      this.motes.push({ x: sx, y: sy, sx, sy, age: 0, life: .8 + Math.random() * .3, kind, seed: Math.random() });
    }
  }

  /** Ground effects (spec §Rules 3): the aura's floor tint and rings, its pulses, the nova's ring and scorch, the raise sigil. */
  private drawGroundFx(): void {
    const c = this.ctx, p = this.player, X = Math.round(p.x), Y = Math.round(p.y);
    // The aura the Keeper wears (td-aura.ts; owner 2026-10-26: no constant circle): nothing stays on the ground — a light
    // ring runs out to the aura's reach when it starts, on a tick that reaches a foe, and as a slow heartbeat; its motes
    // and flickers drift round the body in the air pass and its rim glows on the figure. Low: no motes. Reduced motion:
    // no pulses.
    const look = this.auraLook();
    if (look) {
      // Iso and the HD figures: the pulse at the HD pixel.
      const reach = this.artAura ? 3 * TILE : this.mobs.auraRadius, hd = optHdFigures();
      const hit = this.mobs.effects.some(e => e.kind === 'pulse' && e.age < .05 && (e.el === 'ember' || e.el === 'life'));
      if (!this.auraWas) { this.auraFx.pulse(1.3); this.auraBeat = 0; }
      else if (hit && this.time - this.auraBeat > .9) { this.auraFx.pulse(.85); this.auraBeat = this.time; }
      else if (this.time - this.auraBeat > 3.2) { this.auraFx.pulse(.7); this.auraBeat = this.time; }
      this.auraFx.step(this.time, look, this.still, envDetail() === 'low', up(31) * (hd ? 2 : 1));
      if (hd) { c.save(); c.scale(.5, .5); this.auraFx.waves(c, X * 2, (Y - 1) * 2, look, reach * 2); c.restore(); }
      else this.auraFx.waves(c, X, Y - 1, look, reach);
    }
    this.auraWas = !!look;
    this.drawLootRings();
    this.drawTells();
    // Elite packs: the aura ring under each member, a Cold Aura's reach, a Fire Enchanted's burst on its way.
    const cam = this.cam, near = (x: number, y: number) => x > cam.x - 60 && x < cam.x + cam.w + 60 && y > cam.y - 40 && y < cam.y + cam.h + 80;
    for (const m of this.mobs.mobs) if (m.elite && near(m.x, m.y)) drawEliteGround(c, m, this.time, this.still);
    // S6: the hostile ground, the pack auras' sigil discs, the ability tells (td-ability-fx.ts).
    for (const h of this.mobs.hazards) if (near(h.x, h.y)) drawHazard(c, h, this.time, this.still);
    drawPackGround(c, this.mobs.mobs, this.time, this.still, near, envDetail() === 'low');
    for (const m of this.mobs.mobs) if (m.tell > 0 && m.abCast !== undefined && near(m.x, m.y)) drawCastTell(c, m, this.time, this.still);
    for (const b of this.mobs.bursts) if (!b.pb && near(b.x, b.y)) { if (b.tone) drawAbilityRing(c, b, this.time, this.still); else drawBurstTell(c, b, FIRE_BURST.delay, this.time, this.still); }
    // The Lanternwright's circles on the floor: the Hearth Circle, the disc of Dawn at Noon.
    if (this.mobs.zones.length) drawLampZones(c, this.mobs.zones, this.time, this.still);
    // The Thornstrider's on the floor: the snare's thorns, a hidden trap.
    if (this.mobs.zones.length) drawThornZones(c, this.mobs.zones, this.time, this.still);
    // S9's on the floor: a rain cloud, a fog bank, the moths, the thornrain, thorny ground.
    if (this.mobs.zones.length) drawLateZones(c, this.mobs.zones, this.time, this.still);
    for (const e of this.mobs.effects) {
      if (e.age < 0) continue;
      if (drawAshGround(c, e, this.still)) continue;
      if (drawLateGround(c, e, this.still)) continue;
      if (drawLampGround(c, e, this.still)) continue;
      if (drawThornGround(c, e, this.still)) continue;
      const t = e.age / e.life, ex = Math.round(e.x), ey = Math.round(e.y);
      if (e.kind === 'pulse') {
        // A short bright arc of the ring flashes at the foe's side.
        const tn = e.el === 'life' ? FX.life : FX.ember, a = Math.atan2(e.y - p.y, e.x - p.x);
        c.globalAlpha = Math.max(0, 1 - t * .8);
        c.fillStyle = tn.body; for (const q of ringArc(this.mobs.auraRadius + 1, a, .2)) c.fillRect(X + q.x, Y + q.y, 1, 1);
        c.fillStyle = tn.core; for (const q of ringArc(this.mobs.auraRadius, a, .3)) c.fillRect(X + q.x, Y + q.y, 1, 1);
        c.fillStyle = tn.body; for (const q of ringArc(this.mobs.auraRadius - 1, a, .22)) c.fillRect(X + q.x, Y + q.y, 1, 1);
      } else if (e.kind === 'wave') {
        // Hellfire Nova: a two-tone pixel ring runs out to its 3 tiles in half a second; the ground it crossed stays scorched.
        // The trees' bursts (a Meteor, a Corpse Burst, Weaken, Doom) ride the same ring in their own element; only fire scorches.
        const R = e.r ?? NOVA_R, tn = FX[e.el && e.el !== 'life' && e.el !== 'brass' && e.el !== 'lamp' ? e.el : 'ember'];
        if (t > .2 && !e.el) {
          const f = Math.min(1, (t - .2) / .2) * (t > .5 ? 1 - (t - .5) / .5 : 1);
          c.globalAlpha = .75 * f; c.drawImage(scorchSprite(R), ex - R, ey - R);
        }
        if (t < .5) {
          const k = this.still ? 1 : t / .5, r = Math.round(6 + (R - 6) * (1 - (1 - k) * (1 - k)));
          c.globalAlpha = 1 - k * .3;
          // A two-pixel front (core over body) with a dithered edge tone trailing just inside.
          drawRing(c, ex, ey, r, 0, tn.core, tn.body, 4, 4, tn.body);
          drawRing(c, ex, ey, Math.max(1, r - 3), .5, tn.edge, tn.body, 6, 4);
        }
      } else if (e.kind === 'raise' && t < .55) {
        // Raise Skeleton: a violet sigil on the ground for its first 0.4 s, a ring and a five-point star.
        c.globalAlpha = t < .08 ? t / .08 : t > .4 ? Math.max(0, 1 - (t - .4) / .15) : 1;
        c.fillStyle = FX.shadow.edge; for (const q of circlePixels(9)) c.fillRect(ex + q.x, ey + q.y, 1, 1);
        c.fillStyle = FX.shadow.body; for (const q of circlePixels(8)) if ((q.x + q.y) % 2 === 0) c.fillRect(ex + q.x, ey + q.y, 1, 1);
        const pts = polyPoints(5, 7, 7, -Math.PI / 2 + (this.still ? 0 : t * 2));
        for (let i = 0; i < 5; i++) {
          const a = pts[i], b = pts[(i + 2) % 5];
          linePixels(a.x, a.y, b.x, b.y).forEach((q, j) => { c.fillStyle = j % 2 ? FX.shadow.edge : FX.shadow.body; c.fillRect(ex + q.x, ey + q.y, 1, 1); });
        }
        c.fillStyle = FX.shadow.core; for (const q of pts) c.fillRect(ex + q.x, ey + q.y, 1, 1);
      }
    }
    c.globalAlpha = 1;
  }

  /** The ground ring under each piece of gear above common: two tones, dithered, breathing with its column. */
  private drawLootRings(): void {
    const c = this.ctx, cam = this.cam;
    for (const g of this.groundLoot()) {
      const r = rungOf(g), beam = r ? lootBeam(r) : null;
      if (!r || !beam?.ring || g.x < cam.x - 20 || g.x > cam.x + cam.w + 20 || g.y < cam.y - 20 || g.y > cam.y + cam.h + 60) continue;
      const tn = LOOT[r], X = Math.round(g.x), Y = Math.round(g.y) - 2, seed = this.dropSeed(g);
      const rr = deco(beam.ring) + (this.still ? 0 : Math.round(Math.sin(this.time * 2.6 + seed % 7)));
      c.globalAlpha = .3; c.fillStyle = tn.edge;
      for (const q of groundRing(rr + 1)) c.fillRect(X + q.x, Y + q.y, 1, 1);
      c.globalAlpha = .75;
      groundRing(rr).forEach((q, i) => { if (i % 2) return; c.fillStyle = i % 4 ? tn.body : tn.core; c.fillRect(X + q.x, Y + q.y, 1, 1); });
    }
    c.globalAlpha = 1;
  }

  /**
   * Bosses' tells (spec §Order 4): while a boss winds up (BOSS_TELL), the ground where its breath will go shows as a
   * pixel cone in the ember edge tone, outlined dark (a foe's effect), pulsing, with a bright front running out to
   * its far edge as the tell runs down — when the front reaches the edge, the breath leaves. A summons' sigil shows
   * where each called creature will stand (CALL_TELL). Ground layer: under every creature.
   */
  private drawTells(): void {
    const c = this.ctx;
    // For the screenshot spec (e2e/td-fx2-shots.spec.ts): the canvas says when a tell is on the ground.
    const telling = this.mobs.mobs.some(m => m.tell > 0 && m.charging) ? 'charge' : this.mobs.mobs.some(m => m.tell > 0) ? 'breath' : this.mobs.bursts.some(b => b.el === 'shadow') ? 'rend' : this.mobs.calls.length ? 'call' : '';
    if (telling !== this.tellSeen) { this.tellSeen = telling; this.canvas.setAttribute('data-boss-tell', telling); }
    for (const m of this.mobs.mobs) {
      // A gap-closer winding up (MobDef.charge): a lane on the floor from its feet to where the prey stood, filling as
      // the tell runs down, and the ring it will come down in — step out of the lane's end and it lands on nothing.
      if (m.tell > 0 && m.charging && m.aim) {
        const k = this.still ? .7 : 1 - m.tell / BOSS_TELL, tn = FX.ember, beat = this.still ? 1 : Math.floor(this.time * 8) % 2 ? 1 : .7;
        const ox = Math.round(m.x), oy = Math.round(m.y), ax = Math.round(m.aim.x), ay = Math.round(m.aim.y + 12);
        const lane = linePixels(ox, oy, ax, ay), front = Math.max(1, Math.round(k * lane.length));
        lane.forEach((q, i) => {
          for (const o of [-1, 0, 1]) {
            if (o && i % 2) continue;
            c.globalAlpha = (i < front ? .6 : .3) * beat; c.fillStyle = i < front ? tn.body : tn.edge;
            c.fillRect(q.x + (Math.abs(ay - oy) > Math.abs(ax - ox) ? o : 0), q.y + (Math.abs(ay - oy) > Math.abs(ax - ox) ? 0 : o), 1, 1);
          }
        });
        c.globalAlpha = .9 * beat;
        c.fillStyle = HOSTILE_EDGE; for (const q of groundRing(CHARGE_HIT)) c.fillRect(ax + q.x, ay + q.y + 1, 1, 1);
        groundRing(CHARGE_HIT).forEach((q, i) => { c.fillStyle = i % 3 ? tn.edge : tn.body; c.fillRect(ax + q.x, ay + q.y, 1, 1); });
        continue;
      }
      const shoot = m.def.ranged;
      if (!(m.tell > 0) || !m.aim || !shoot || !windsUp(m.def)) continue;
      const k = 1 - m.tell / BOSS_TELL, ox = Math.round(m.x + m.face * m.def.w * .3), oy = Math.round(m.y - 2);
      // The cone lies on the floor: from the boss's feet toward where the prey stood (its feet, 12 px under the aim).
      const ax = m.aim.x, ay = m.aim.y + 12, a = Math.atan2(ay - oy, ax - ox);
      const len = Math.min(shoot.range, Math.hypot(ax - ox, ay - oy) + 28), half = ((shoot.spread ?? 1) - 1) / 2 * .22 + .14;
      // In the breath's own element: ink for the Abbess, rootglass green for the Rootwyrm's splinters, fire otherwise.
      const cone = conePixels(len, half, a), tn = shoot.kind === 'ink' ? FX.shadow : shoot.kind === 'shard' ? FX.life : FX.ember;
      const beat = this.still ? 1 : Math.floor(this.time * 8) % 2 ? 1 : .7;
      // The front: how far the wind-up has filled the cone; behind it the dither burns brighter (body), ahead of it dim.
      const fr = Math.max(4, Math.round((this.still ? .7 : k) * len));
      for (const q of cone.fill) {
        const near = q.x * q.x + q.y * q.y < fr * fr;
        // Iso: the fill a step quieter (each world pixel covers two iso px there); the outline and front stay bright.
        c.globalAlpha = (near ? .6 : .35) * beat * (this.iso ? .6 : 1); c.fillStyle = near ? tn.body : tn.edge;
        c.fillRect(ox + q.x, oy + q.y, 1, 1);
      }
      c.globalAlpha = .9 * beat;
      for (const q of cone.edge) { c.fillStyle = HOSTILE_EDGE; c.fillRect(ox + q.x, oy + q.y + 1, 1, 1); }
      cone.edge.forEach((q, i) => { c.fillStyle = i % 3 ? tn.edge : tn.body; c.fillRect(ox + q.x, oy + q.y, 1, 1); });
      c.globalAlpha = .85;
      c.fillStyle = tn.body; for (const q of ringArc(fr, a, half)) c.fillRect(ox + q.x, oy + q.y, 1, 1);
      c.fillStyle = tn.core; for (const q of ringArc(fr - 1, a, half * .7)) c.fillRect(ox + q.x, oy + q.y, 1, 1);
    }
    for (const k of this.mobs.calls) {
      const t = 1 - k.t / CALL_TELL, X = Math.round(k.x), Y = Math.round(k.y), tn = FX.ember;
      c.globalAlpha = this.still ? 1 : Math.min(1, t * 5) * (Math.floor(this.time * 8) % 2 ? 1 : .75);
      const R1 = deco(11), R2 = deco(8);
      c.fillStyle = HOSTILE_EDGE; for (const q of groundRing(R1)) c.fillRect(X + q.x, Y + q.y + 1, 1, 1);
      c.fillStyle = tn.edge; for (const q of groundRing(R1)) c.fillRect(X + q.x, Y + q.y, 1, 1);
      groundRing(R2).forEach((q, i) => { if (i % 2) return; c.fillStyle = tn.body; c.fillRect(X + q.x, Y + q.y, 1, 1); });
      // A turning three-point mark inside, closing in as the creature comes.
      const pts = polyPoints(3, 7 - t * 3, 3.5 - t * 1.5, this.still ? 0 : this.time * 3);
      for (let i = 0; i < 3; i++) linePixels(pts[i].x, pts[i].y, pts[(i + 1) % 3].x, pts[(i + 1) % 3].y).forEach((q, j) => { c.fillStyle = j % 2 ? tn.edge : tn.core; c.fillRect(X + q.x, Y + q.y, 1, 1); });
    }
    c.globalAlpha = 1;
  }

  /** The Dark Ward's hex: six violet points round the Keeper, turning; `keep` (0..1) is how much of it still holds. */
  private drawHex(cx: number, cy: number, scale: number, keep: number, turn: number): void {
    const c = this.ctx, X = Math.round(cx), Y = Math.round(cy), pts = polyPoints(6, 13 * scale, 18 * scale, turn);
    for (let i = 0; i < 6; i++) {
      const a = pts[i], b = pts[(i + 1) % 6];
      linePixels(a.x, a.y, b.x, b.y).forEach((q, j) => {
        if (fxNoise(i, j, 3) > keep) return;
        // Dithered by tone, not by gaps: body and edge pixels alternate along each side.
        c.fillStyle = (j + i) % 2 ? FX.shadow.edge : FX.shadow.body; c.fillRect(X + q.x, Y + q.y, 1, 1);
      });
    }
    for (const q of pts) { c.fillStyle = FX.shadow.body; c.fillRect(X + q.x - 1, Y + q.y, 3, 1); c.fillRect(X + q.x, Y + q.y - 1, 1, 3); c.fillStyle = FX.shadow.core; c.fillRect(X + q.x, Y + q.y, 1, 1); }
  }

  /** Air effects (over creatures): hits, bursts, bolts, motes, the ward. Pixel pictures that live a moment. */
  private drawEffects(): void {
    const c = this.ctx, p = this.player;
    for (const e of this.mobs.effects) {
      if (e.age < 0 || e.kind === 'pulse' || e.kind === 'wave') continue;
      // Iso: on the floor under it (a spark at a foe's chest stands on the foe's foot, not half its height to the right).
      if (this.iso) this.isoAt(e.x, airFoot(e, this.mobs.mobs, this.player));
      else this.at(e.x, e.y);
      if (drawAshAir(c, e, this.still, this.overFoe)) continue;
      if (drawLampAir(c, e, this.still, this.overFoe)) continue;
      if (drawThornAir(c, e, this.still, this.overFoe)) continue;
      if (drawLateAir(c, this.iso ? this.isoLateFx(e) : e, this.still, this.overFoe)) continue;
      // Reduced motion: a burst is one still frame, never no burst.
      const t = e.age / e.life, X = Math.round(e.x), Y = Math.round(e.y), bt = this.still ? .5 : t, seed = (X * 7 + Y * 13) | 0;
      c.globalAlpha = Math.max(0, 1 - t);
      if (e.kind === 'slash') {
        // Three bright strokes sweeping down across the foe.
        c.fillStyle = '#ffffff';
        for (let i = 0; i < 6; i++) { const k = Math.min(i, Math.floor(t * 9)); c.fillRect(X + e.dir * (-6 + k * 2), Y - 6 + k * 2, 2, 2); }
        c.fillStyle = '#ffe9a8'; for (let i = 0; i < 5; i++) c.fillRect(X + e.dir * (-4 + i * 2), Y - 8 + i * 2, 1, 1);
      } else if (e.kind === 'heal') {
        c.fillStyle = '#7fe08a';
        for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2 + t * 2; c.fillRect(Math.round(X + Math.cos(a) * 9), Math.round(Y - 10 - t * 22 + Math.sin(a) * 3), 2, 2); }
        c.fillStyle = '#e6ffe9'; c.fillRect(X - 1, Math.round(Y - 22 - t * 14), 3, 1); c.fillRect(X, Math.round(Y - 23 - t * 14), 1, 3);
      } else if (e.kind === 'chips') {
        for (let i = 0; i < 5; i++) {
          c.fillStyle = i % 2 ? '#c99657' : '#4f9440';
          c.fillRect(Math.round(X + e.dir * (i * 3 + t * 14) - 4), Math.round(Y - t * 10 + t * t * 26 + i), 2, 2);
        }
      } else if (e.kind === 'drain') {
        // The red thread of life pulled from the foe; green beads run it to the Keeper and burst on arrival.
        // Iso: the far end where the target's point projects, in this effect's anchored frame.
        const tx0 = e.tx ?? X, ty0 = e.ty ?? Y, tx = this.iso ? X + (tx0 - ty0) - (X - Y) : tx0, ty = this.iso ? Y + (tx0 + ty0 - X - Y) / 2 : ty0, wav = (k: number) => Math.sin(k * 6 + (this.still ? 0 : t * 12)) * 3;
        c.globalAlpha = Math.max(0, 1 - t) * .9;
        for (let i = 0; i <= 10; i++) {
          const k = i / 10;
          c.fillStyle = i % 2 ? '#e2452a' : '#9e2e1c'; c.fillRect(Math.round(X + (tx - X) * k), Math.round(Y + (ty - Y) * k + wav(k)), 2, 2);
        }
        c.globalAlpha = 1;
        for (let j = 0; j < 3 && t < .7; j++) {
          const k = this.still ? (j + 1) / 4 : Math.min(1, t * 1.6 + j * .12), bx = Math.round(X + (tx - X) * k), by = Math.round(Y + (ty - Y) * k + wav(k));
          c.fillStyle = FX.life.body; c.fillRect(bx - 1, by - 1, 3, 3); c.fillStyle = FX.life.core; c.fillRect(bx, by, 1, 1);
        }
        if (t > .55 || this.still) { c.globalAlpha = this.still ? 1 : 1 - (t - .55) / .45; drawBurst(c, tx, ty, burst(7, this.still ? .5 : (t - .55) / .45, seed, 9, 4), FX.life); }
      } else if (e.kind === 'curse') {
        c.fillStyle = '#b06bff';
        c.fillRect(X - 4, Y - 4, 8, 1); c.fillRect(X - 4, Y + 3, 8, 1); c.fillRect(X - 4, Y - 4, 1, 8); c.fillRect(X + 3, Y - 4, 1, 8);
        c.fillStyle = '#ff6a2a'; c.fillRect(X - 1, Y - 1, 2, 2);
      } else if (e.kind === 'ward') {
        // The ward going up: the hex springs out from the Keeper, a bright frame.
        const k = this.still ? 1 : 1 - (1 - t) * (1 - t);
        this.drawHex(p.x, p.y - up(18), .55 + .45 * k, 1, this.still ? 0 : this.time * .8);
      } else if (e.kind === 'raise') {
        // Bones knitting up out of the sigil (from 0.25 s), violet motes climbing with them.
        if (t > .25) {
          const k = this.still ? .6 : (t - .25) / .75;
          for (let i = 0; i < 6; i++) { c.fillStyle = i % 2 ? FX.bone.body : FX.bone.edge; c.fillRect(Math.round(X - 6 + i * 2.4), Math.round(Y - 1 - k * (6 + (i % 3) * 5)), 2, 1); }
        }
        c.fillStyle = FX.shadow.body;
        for (let i = 0; i < 7; i++) c.fillRect(Math.round(X - 8 + i * 2.6), Math.round(Y - 2 - bt * (10 + (i % 3) * 8)), 1, 1);
      } else if (e.kind === 'pillar') {
        // The level-up: a stepped column of warm light stands on the Keeper (it follows him), motes climb it, sparks
        // ring his feet. Thin and see-through over the body (spec rule 4); reduced motion draws the full column still.
        const big = e.dir > 1, X0 = Math.round(p.x), Y0 = Math.round(p.y), n = big ? 10 : 6;
        const fade = this.still || t < .6 ? 1 : 1 - (t - .6) / .4, h = Math.round((big ? 96 : 72) * (this.still ? 1 : Math.min(1, t / .25)));
        c.globalAlpha = .3 * fade; c.fillStyle = LEVEL_UP.edge; c.fillRect(X0 - (big ? 7 : 5), Y0 - h, big ? 14 : 10, h);
        c.globalAlpha = .5 * fade; c.fillStyle = LEVEL_UP.body; c.fillRect(X0 - 3, Y0 - h, 6, h);
        c.globalAlpha = .6 * fade; c.fillStyle = LEVEL_UP.core; c.fillRect(X0 - 1, Y0 - h, 2, h);
        c.globalAlpha = fade;
        for (let i = 0; i < n; i++) {
          const k = this.still ? (i + 1) / (n + 1) : (t * 1.4 + i / n) % 1;
          c.fillStyle = i % 2 ? LEVEL_UP.core : LEVEL_UP.body;
          c.fillRect(X0 + (i % 2 ? -1 : 1) * (3 + (i * 5) % 6), Math.round(Y0 - 4 - k * h), 1, 2);
        }
        if (t < .4 || this.still) { c.globalAlpha = 1; drawBurst(c, X0, Y0 - 2, burst(big ? 10 : 8, bt, seed, 12, 4), LEVEL_UP); }
      } else if (e.kind === 'spark') {
        // A foe's shot breaking: its own fire, edged dark.
        drawBurst(c, X, Y, burst(6, bt, seed, 7, 5), FX.ember, true);
      } else if (e.kind === 'puff') {
        // A shot breaking on a wall (td-sight): a few sparks of its own colour and grey grit falling off the stone.
        const tone = e.el === 'bone' || e.el === 'brass' ? FX.bone : e.el === 'life' ? FX.life : e.el === 'shadow' ? FX.shadow : e.el === 'lamp' ? LEVEL_UP : FX.ember;
        drawBurst(c, X, Y, burst(5, bt, seed, 6, 3), tone);
        c.fillStyle = FX.bone.edge;
        for (let i = 0; i < 4; i++) c.fillRect(X - 4 + i * 3, Math.round(Y + 1 + bt * (4 + (i % 2) * 5)), 1, 1);
      } else if (e.kind === 'bolt-hit') {
        // The Ember Bolt landing: a quick core flash, then 8 embers flying out and falling.
        if (t < .3 || this.still) glowSquare(c, X, Y, 3, FX.ember, .6);
        drawBurst(c, X, Y, burst(8, bt, seed, 10, 7), FX.ember);
      } else if (e.kind === 'bone-chips') {
        drawBurst(c, X, Y, burst(6, bt, seed, 8, 10), FX.bone);
      } else if (e.kind === 'flash') {
        glowSquare(c, X, Y, 4, FX.bone);
      } else if (e.kind === 'cinder') {
        // Cinder Rain: an ember dropping out of the dark, its short tail above it (it bursts as a bolt-hit when it lands).
        const fy = Math.round(Y - 34 * (1 - bt));
        c.globalAlpha = 1;
        c.fillStyle = FX.ember.edge; c.fillRect(X + 1, fy - 6, 1, 3);
        c.fillStyle = FX.ember.body; c.fillRect(X, fy - 3, 2, 3);
        c.fillStyle = FX.ember.core; c.fillRect(X, fy, 2, 2);
      } else if (e.kind === 'flame') {
        // Flame Wall: one tongue of fire licking up and thinning out (core low, edge at the tip).
        const h = 4 + Math.round(6 * Math.sin(Math.min(1, bt) * Math.PI)), fl = fxNoise(seed, Math.floor(bt * 8)) > .5 ? 1 : 0;
        c.globalAlpha = Math.max(0, 1 - t * .7);
        c.fillStyle = FX.ember.edge; c.fillRect(X - 2 + fl, Y - h - 2, 2, 2);
        c.fillStyle = FX.ember.body; c.fillRect(X - 2, Y - h, 4, h - 1);
        c.fillStyle = FX.ember.core; c.fillRect(X - 1, Y - Math.ceil(h / 2), 2, Math.ceil(h / 2) - 1);
      } else if (e.kind === 'meteor') {
        // Meteor: a stone falling from the upper left (the light's side) with a stepped fire tail; a ring marks where it lands.
        c.globalAlpha = .7;
        c.fillStyle = FX.ember.edge; for (const q of circlePixels(10)) if ((q.x + q.y) % 2 === 0) c.fillRect(X + q.x, Y + Math.round(q.y / 2), 1, 1);
        const k = this.still ? .6 : t, mx = Math.round(X - 60 * (1 - k)), my = Math.round(Y - 8 - 90 * (1 - k));
        c.globalAlpha = 1;
        for (let i = 1; i <= 5; i++) { c.fillStyle = i < 3 ? FX.ember.core : i < 5 ? FX.ember.body : FX.ember.edge; c.fillRect(mx - i * 4, my - i * 6, 4 - Math.floor(i / 2), 4 - Math.floor(i / 2)); }
        c.fillStyle = '#5a3a2a'; c.fillRect(mx - 3, my - 3, 7, 7);
        c.fillStyle = '#8a5a3a'; c.fillRect(mx - 2, my - 2, 4, 4);
        c.fillStyle = FX.ember.core; c.fillRect(mx - 1, my - 1, 2, 2);
      } else if (e.kind === 'impact') {
        // S3: every hit's impact spark, its element's colour: a cross that opens over 2–3 frames (Low: one frame; reduced
        // motion: the cross alone, still). A crit adds a 1-frame white outline round it.
        const col = e.c ?? '#ffffff', fr = this.still ? 1 : Math.min(2, Math.floor(t * 3)), low = envDetail() === 'low';
        if (low && t > .34) { c.globalAlpha = 1; continue; }
        c.globalAlpha = 1;
        if (e.dir > 1 && fr === 0) { c.fillStyle = '#ffffff'; c.fillRect(X - 3, Y - 1, 7, 3); c.fillRect(X - 1, Y - 3, 3, 7); }
        c.fillStyle = col; c.fillRect(X - 2, Y, 5, 1); c.fillRect(X, Y - 2, 1, 5);
        c.fillStyle = '#ffffff'; c.fillRect(X, Y, 1, 1);
        if (!low && !this.still && fr > 0) {
          const d = 2 + fr * 2;
          c.fillStyle = col; c.fillRect(X - d, Y - d, 1, 1); c.fillRect(X + d, Y - d, 1, 1); c.fillRect(X - d, Y + d, 1, 1); c.fillRect(X + d, Y + d, 1, 1);
        }
      } else if (e.kind === 'crit') {
        // A crit's white-hot core (over a creature: never above 60%).
        c.globalAlpha = .6 * Math.max(0, 1 - t);
        glowSquare(c, X, Y, 4, { core: '#ffffff', body: FX.ember.core, edge: FX.ember.body });
        c.fillStyle = '#ffffff'; c.fillRect(X - 6, Y, 13, 1); c.fillRect(X, Y - 6, 1, 13);
      } else {
        c.fillStyle = '#e9dcc0'; c.fillRect(X - 2, Math.round(Y - 2 - t * 4), Math.round(4 - t * 2), 2);
      }
    }
    c.globalAlpha = 1;
    this.at(p.x, p.y);
    this.drawMotes();
    if (this.mobs.melee) drawAshState(c, { brandT: this.mobs.brandT, blockT: this.mobs.blockT, vowT: this.mobs.vowT, mobs: this.mobs.mobs }, this.player, this.time, this.still, this.isoAtHook());
    if (this.mobs.lamp) drawLampState(c, { ward: this.mobs.lampWard, lastLight: this.mobs.lastLightT, wisps: this.mobs.wisps, mobs: this.mobs.mobs }, this.player, this.time, this.still, this.isoAtHook());
    if (this.mobs.thorn || this.mobs.mobs.some(m => (m.rootT ?? 0) > 0 || (m.bleedT ?? 0) > 0)) {
      const pb = this.pet;
      drawThornState(c, { mobs: this.mobs.mobs, commanded: this.mobs.commanded, bond: this.mobs.bonded && pb ? { x: pb.x, y: pb.y } : null, keeper: this.player }, this.time, this.still, this.isoAtHook());
    }
    // S9: what flies over its zones (moths, falling thorns, rain), upright.
    if (this.mobs.zones.length) drawLateZoneAir(c, this.mobs.zones, this.time, this.still, this.isoAtHook());
    // S9: the leaf over the Marked, a Shock's spark, a Wet foe's droplet, the revealed's corners.
    if (this.mobs.hunted || this.mobs.mobs.some(m => (m.shockT ?? 0) > 0 || (m.wetT ?? 0) > 0 || (m.glimT ?? 0) > 0)) drawLateState(c, { mobs: this.mobs.mobs, hunted: this.mobs.huntT > 0 ? this.mobs.hunted : null }, this.time, this.still, this.isoAtHook());
    // The Thornstrider's arrows in flight.
    for (const a of this.mobs.arrows) { this.at(a.x, a.y); drawArrow(c, a.x, a.y, a.vx, a.vy); }
    // A boss winding up: a stepped glow gathering at its jaws (over its own body: never above 60%).
    for (const m of this.mobs.mobs) if (m.tell > 0 && windsUp(m.def)) {
      const k = this.still ? .7 : 1 - m.tell / BOSS_TELL;
      this.at(m.x, m.y);
      glowSquare(c, m.x + m.face * m.def.w * .3, m.y - m.def.h * .55, 2 + Math.round(k * 5), m.def.ranged?.kind === 'ink' ? FX.shadow : FX.ember, .35 + .25 * k);
    }
    // Loot pops: out and falling as gear lands; up and in as the Keeper takes it.
    for (const q of this.pops) {
      const t = q.age / q.life, bt = this.still ? .5 : t;
      c.globalAlpha = Math.max(0, 1 - t * .8);
      const tn = LOOT[q.rung], X = Math.round(q.x), Y = Math.round(q.y);
      this.at(q.x, q.y);
      if (q.kind === 'drop') {
        // Landing: a flash, a flat ring running out along the ground, and a dozen pixels thrown up and falling.
        if (t < .3 || this.still) glowSquare(c, X, Y - 2, 4, tn, .6);
        const rr = 2 + Math.round((this.still ? .5 : 1 - (1 - t) * (1 - t)) * 12);
        groundRing(rr).forEach((g, i) => { if (i % 2) return; c.fillStyle = i % 4 ? tn.body : tn.core; c.fillRect(X + g.x, Y + 3 + g.y, 1, 1); });
        drawBurst(c, X, Y - 2, burst(12, bt, q.seed, 14, 7), tn);
      } else {
        // Taken: the pixels gather up and in toward the satchel, a last flash where it lay.
        if (t < .25 || this.still) glowSquare(c, X, Y, 3, tn, .6);
        drawBurst(c, X, Y - Math.round(bt * 14), burst(9, 1 - bt * .7, q.seed, 9, 0), tn);
      }
    }
    c.globalAlpha = 1;
    // Ember Bolts in flight: a stepped violet halo, an ember core, a three-pixel trail fading in steps.
    for (const b of this.mobs.bolts) {
      this.at(b.x, b.y + (b.lift ?? 22));
      const X = Math.round(b.x), Y = Math.round(b.y), dx = b.to.x - b.x, dy = b.to.y - b.to.def.h / 2 - b.y, l = Math.hypot(dx, dy) || 1, ux = dx / l, uy = dy / l;
      // The Lanternwright's flares (Kindle, a wisp's or a beacon's mote): cream with a brass tail.
      if (b.lamp) { drawKindle(c, X, Y, ux, uy); continue; }
      const trail: [string, number][] = [[FX.ember.body, .8], [FX.ember.edge, .5], [FX.shadow.body, .25]];
      trail.forEach(([col, a], i) => { c.globalAlpha = a; c.fillStyle = col; c.fillRect(Math.round(X - ux * (i + 1) * 3) - 1, Math.round(Y - uy * (i + 1) * 3) - 1, 2, 2); });
      c.globalAlpha = 1;
      glowSquare(c, X, Y, 4, FX.shadow, .7);
      c.fillStyle = FX.ember.edge; c.fillRect(X - 2, Y - 2, 4, 4); c.fillStyle = FX.ember.body; c.fillRect(X - 1, Y - 2, 3, 3); c.fillStyle = FX.ember.core; c.fillRect(X, Y - 1, 1, 1);
    }
    // Creatures' shots: a bone arrow, a fire bolt, a gout of breath, a rootglass splinter, a puff of spores.
    for (const s of this.mobs.shots) {
      this.at(s.x, s.y + (s.lift ?? 0));
      const X = Math.round(s.x), Y = Math.round(s.y), sp = Math.hypot(s.vx, s.vy) || 1, ux = s.vx / sp, uy = s.vy / sp;
      if (s.kind === 'shard') {
        c.fillStyle = '#17604e'; for (let i = 0; i < 7; i++) c.fillRect(Math.round(X - ux * i), Math.round(Y - uy * i) + 1, 1, 1);
        c.fillStyle = '#7affd0'; for (let i = 0; i < 6; i++) c.fillRect(Math.round(X - ux * i), Math.round(Y - uy * i), 2, 1);
        c.fillStyle = '#eafff6'; c.fillRect(X, Y, 2, 2);
      } else if (s.kind === 'spore') {
        const puff = Math.floor(s.age * 10) % 2;
        c.globalAlpha = .5; c.fillStyle = '#8ab84a'; c.fillRect(Math.round(X - ux * 4) - 2, Math.round(Y - uy * 4) - 2, 4, 4);
        c.globalAlpha = 1; c.fillStyle = '#d4f08a'; c.fillRect(X - 2, Y - 1 - puff, 2, 2); c.fillRect(X + 1, Y + puff, 2, 2); c.fillStyle = '#f6ffe0'; c.fillRect(X, Y, 1, 1);
      } else if (s.kind === 'arrow') {
        c.fillStyle = '#e8e1cf'; for (let i = 0; i < 6; i++) c.fillRect(Math.round(X - ux * i), Math.round(Y - uy * i), 1, 1);
        c.fillStyle = '#c9c2cc'; c.fillRect(X, Y, 2, 2); c.fillStyle = '#ff8a2e'; c.fillRect(Math.round(X - ux * 6), Math.round(Y - uy * 6), 2, 1);
      } else if (s.kind === 'ink') {
        // Ink (the Gloam Witches, the Ink Abbess): a violet gob with a dark trailing smear, a pale core.
        const r = 3;
        c.globalAlpha = .5; c.fillStyle = '#2c2258'; c.fillRect(Math.round(X - ux * 5) - r, Math.round(Y - uy * 5) - r, r * 2, r * 2);
        c.globalAlpha = 1; c.fillStyle = HOSTILE_EDGE; c.fillRect(X - r - 1, Y - r, r * 2 + 2, r * 2);
        c.fillStyle = '#6e54c8'; c.fillRect(X - r, Y - r, r * 2, r * 2); c.fillStyle = '#b49cff'; c.fillRect(X - 1, Y - 2, 2, 2); c.fillStyle = '#f0e8ff'; c.fillRect(X - 1, Y - 2, 1, 1);
      } else {
        const r = s.kind === 'breath' ? 4 : 3;
        c.globalAlpha = .45; c.fillStyle = '#9e2e1c'; c.fillRect(Math.round(X - ux * 5) - r, Math.round(Y - uy * 5) - r, r * 2, r * 2);
        c.globalAlpha = 1; c.fillStyle = '#ff6a2a'; c.fillRect(X - r, Y - r, r * 2, r * 2); c.fillStyle = '#ffd25a'; c.fillRect(X - 1, Y - 1, 2, 2);
      }
    }
    // Bone Spears: a white shaft with a violet tail.
    for (const s of this.mobs.spears) {
      this.at(s.x, s.y + (s.lift ?? 0));
      const X = Math.round(s.x), Y = Math.round(s.y), sp = Math.hypot(s.vx, s.vy) || 1, ux = s.vx / sp, uy = s.vy / sp;
      c.fillStyle = '#b06bff'; for (let i = 8; i < 13; i++) c.fillRect(Math.round(X - ux * i), Math.round(Y - uy * i), 1, 1);
      c.fillStyle = '#e8e1cf'; for (let i = 0; i < 9; i++) c.fillRect(Math.round(X - ux * i), Math.round(Y - uy * i), 2, 2);
      c.fillStyle = '#ffffff'; c.fillRect(X, Y, 2, 2);
    }
    // The Dark Ward while it holds: the hex turns, and it is missing the pixels the blows it drank have cracked off.
    this.at(p.x, p.y);
    if (this.mobs.ward > 0) {
      c.globalAlpha = .8;
      this.drawHex(p.x, p.y - up(18), 1, Math.max(.15, Math.min(1, this.mobs.ward / this.mobs.v('dark-ward')['absorb'])), this.still ? 0 : this.time * .8);
      c.globalAlpha = 1;
    }
    // Bone Armor while it holds: four bone shards circling the Keeper's chest.
    if (this.mobs.bone > 0) {
      for (let i = 0; i < 4; i++) {
        const a = i / 4 * Math.PI * 2 + (this.still ? 0 : this.time * 2.2), bx = Math.round(p.x + Math.cos(a) * 11), by = Math.round(p.y - 16 + Math.sin(a) * 5);
        c.fillStyle = FX.bone.edge; c.fillRect(bx - 1, by, 4, 2);
        c.fillStyle = FX.bone.body; c.fillRect(bx, by, 2, 1);
      }
    }
    // Doom: a pale skull-mark ticking over the doomed.
    for (const m of this.mobs.mobs) if ((m.doom ?? 0) > 0) {
      this.at(m.x, m.y);
      const X = Math.round(m.x), Y = Math.round(m.y - this.vis(m.def).h * mobScale(m) - 10);
      c.fillStyle = Math.floor(this.time * 4) % 2 ? FX.shadow.body : FX.shadow.edge; c.fillRect(X - 3, Y - 3, 6, 5);
      c.fillStyle = FX.shadow.core; c.fillRect(X - 2, Y - 2, 1, 1); c.fillRect(X + 1, Y - 2, 1, 1);
    }
    for (const m of this.mobs.mobs) if (m.cursed > 0) {
      this.at(m.x, m.y);
      c.fillStyle = Math.floor(this.time * 6) % 2 ? '#b06bff' : '#ff6a2a';
      c.fillRect(Math.round(m.x - 1 + Math.sin(this.time * 3) * 5), Math.round(m.y - this.vis(m.def).h * mobScale(m) - 8 - (this.time * 8) % 6), 2, 2);
    }
  }

  /** An aura's motes and the ward's falling shards; with reduced motion, the aura's motes stand still where they are seeded. */
  private drawMotes(): void {
    const c = this.ctx, p = this.player, aura = this.mobs.aura;
    // Over a creature an effect stays under 60% (spec §Budget).
    const overFoe = (x: number, y: number) => this.mobs.mobs.some(m => Math.abs(x - m.x) < m.def.w / 2 && y < m.y && y > m.y - m.def.h);
    const dot = (x: number, y: number, col: string, a: number, size = 1) => { const X = Math.round(x), Y = Math.round(y); c.globalAlpha = overFoe(X, Y) ? Math.min(a, .6) : a; c.fillStyle = col; c.fillRect(X, Y, size, size); };
    if (this.still && (aura === 'aura-embers' || aura === 'aura-siphon')) {
      const tn: Tones = aura === 'aura-embers' ? FX.ember : FX.life;
      for (let i = 0; i < 8; i++) {
        const a = fxNoise(i, 1) * Math.PI * 2, d = (aura === 'aura-embers' ? Math.sqrt(fxNoise(i, 2)) : .55 + fxNoise(i, 2) * .3) * (this.mobs.auraRadius - 4);
        dot(p.x + Math.cos(a) * d, p.y + Math.sin(a) * d - (aura === 'aura-embers' ? 6 : 10), i % 2 ? tn.core : tn.body, .9);
      }
    }
    for (const m of this.motes) {
      const k = m.age / m.life;
      if (m.kind === 'ember') {
        // Rising ~18 px, flickering through the three tones, a pixel off now and then.
        if (fxNoise(Math.floor(m.age * 14), Math.floor(m.seed * 1e4)) < .15) continue;
        const tone = [FX.ember.core, FX.ember.body, FX.ember.edge][Math.min(2, Math.floor(k * 3))];
        const x = m.sx + Math.round(Math.sin(m.age * 5 + m.seed * 9)), y = m.sy - 18 * k;
        dot(x, y, tone, k > .8 ? (1 - k) * 5 * .9 : .9, k < .3 ? 2 : 1);
      } else if (m.kind === 'life') {
        // Drawn in to the Keeper's chest, wavering less as it nears.
        const e = k * k * (3 - 2 * k), tx = p.x, ty = p.y - 18;
        const x = m.sx + (tx - m.sx) * e + Math.sin(m.age * 7 + m.seed * 9) * 2 * (1 - e), y = m.sy + (ty - m.sy) * e;
        const bx = m.sx + (tx - m.sx) * Math.max(0, e - .08), by = m.sy + (ty - m.sy) * Math.max(0, e - .08);
        dot(bx, by, FX.life.edge, .55);
        dot(x, y, k > .75 ? FX.life.core : FX.life.body, k > .85 ? (1 - k) * 6 * .9 : .9, 2);
      } else {
        // A shard of the ward cracking off and falling.
        const x = m.sx + (m.seed - .5) * 10 * k, y = m.sy + 22 * k * k;
        dot(x, y, k < .4 ? FX.shadow.core : FX.shadow.body, 1 - k);
      }
    }
    c.globalAlpha = 1;
  }

  /** Names and health over creatures, labels over gear on the ground, the numbers that float up. */
  private drawFightUi(inView: (x: number, y: number, pad?: number) => boolean): void {
    const c = this.ctx;
    c.textAlign = 'center'; c.textBaseline = 'bottom';
    // S10b (the Director): a world boss's body is its own: no bystander's name or bar is drawn on it (within two tiles
    // of it), and its own plate goes to screen space (drawWorldBossBar) — never under the HUD.
    // (A world boss's key is `wb:<id>`; what it calls is `wb:<id>~…`, a bystander like any other.)
    const isBoss = (m: Mob) => m.key.startsWith('wb:') && !m.key.includes('~');
    const bosses = this.mobs.mobs.filter(m => m.hp > 0 && isBoss(m) && inView(m.x, m.y, 200));
    const onBoss = (m: Mob) => !isBoss(m) && bosses.some(b => { const S = mobScale(b), d = this.vis(b.def), hw = d.w * S / 2 + 2 * TILE; return Math.abs(m.x - b.x) <= hw && m.y >= b.y - d.h * S - 2 * TILE && m.y <= b.y + 2 * TILE; });
    let boss: { m: Mob; sx: number; sy: number } | null = null;
    for (const m of this.mobs.mobs) {
      if (bosses.length && onBoss(m)) continue;
      if (isBoss(m) && m.elite && m.hp > 0) {
        if (inView(m.x, m.y, 200) && (!boss || Math.hypot(m.x - this.player.x, m.y - this.player.y) < Math.hypot(boss.m.x - this.player.x, boss.m.y - this.player.y))) {
          this.at(m.x, m.y);
          const p = new DOMPoint(m.x, m.y - this.vis(m.def).h * mobScale(m) - 6).matrixTransform(c.getTransform());
          boss = { m, sx: p.x, sy: p.y };
        }
        continue;
      }
      // An elite's name, affixes and framed bar read from further off (a pack is worth seeing coming).
      if (m.elite && m.elite.role !== 'minion') {
        if (inView(m.x, m.y) && inBarReach(m.x - this.player.x, m.y - this.player.y, true) && !this.plateOnKeeper(m, m.x, m.y - this.vis(m.def).h * mobScale(m) - 4, 18, 18)) {
          this.at(m.x, m.y); drawElitePlate(c, m, m === this.mobs.target, this.hudCornerPx(), this.hudCornerBottomPx(), { boxes: this.hud.elite, n: this.hud.en }); if (m.aura || m.bless) drawAuraPip(c, m, Math.round(m.x) + 17, Math.round(m.y - this.vis(m.def).h * mobScale(m) - 5));
          const st = mobStatuses(m, this.statusPeaks);
          if (st.length) { this.badges(st, m.x, m.y - this.vis(m.def).h * mobScale(m) - (m.elite.role === 'leader' ? 24 : 10)); this.noteBadges(`m:${m.key}`, st); }
        }
        continue;
      }
      if (!inView(m.x, m.y) || !inBarReach(m.x - this.player.x, m.y - this.player.y, false)) continue;
      this.at(m.x, m.y);
      // Its bar and name (a box about 60 px wide over the bar, 88 with an aura's name) lift clear of the Interact prompt
      // (Director, dirfix).
      let top = m.y - this.vis(m.def).h * mobScale(m) - 3;
      let mx = m.x;
      if (this.hud.n) { const hw = m.aura ? 44 : 30; top += this.hudLift(mx - hw, top - 10, mx + hw, top + 3); mx += this.hudDx; }
      // (The minimap is a `[data-world-avoid]` box too, S11: a plate under it slides clear like one under the prompt.)
      // Never on the Keeper himself (S11, the Director): a plate that would print over his body waits till it clears.
      if (this.plateOnKeeper(m, mx, top, m.aura ? 30 : 16, 8)) continue;
      const w = 18, frac = Math.max(0, m.hp / m.def.hp);
      c.fillStyle = '#1a1014'; c.fillRect(Math.round(mx - w / 2) - 1, Math.round(top) - 1, w + 2, 4);
      c.fillStyle = frac > .6 ? '#5fd35a' : frac > .3 ? '#e8c23a' : '#e2452a'; c.fillRect(Math.round(mx - w / 2), Math.round(top), Math.round(w * frac), 2);
      // S6: a pack aura's pip beside the bar (the bearer's and each one it blesses).
      if (m.aura || m.bless) drawAuraPip(c, m, Math.round(mx + w / 2) + 3, Math.round(top) - 1);
      // What lies on it (stunned, burning, taunted…): badges over its name (a minion's over its bar).
      const st = mobStatuses(m, this.statusPeaks);
      if (st.length) { this.badges(st, mx, top - (m.elite?.role === 'minion' ? 2 : 9)); this.noteBadges(`m:${m.key}`, st); }
      // A unique's minions follow its name: a bar each, no name of their own.
      if (m.elite?.role === 'minion') continue;
      // Its name in the colour of its level against the Keeper's (td-zones gapTone, Tibia): grey trivial, cream even,
      // yellow +3, orange +6, red with a skull from +10 — the one-shot range.
      // A fixed aura-bearer names its aura on its plate (Orc Warlord · Might).
      const tone = gapTone(this.mobs.keeperLevel, m.def.level), label = m.aura ? `${m.def.name} ${m.def.level} · ${AURA_NAMES_EN[m.aura]}` : `${m.def.name} ${m.def.level}`;
      c.font = '6px "Pixelify Sans", monospace'; c.fillStyle = '#1a1014'; c.fillText(label, Math.round(mx) + 1, Math.round(top) - 1);
      if (this.logPlates) { const lw = c.measureText(label).width / 2; this.logPlate(mx - lw, top - 8, mx + lw, top + 3); }
      c.fillStyle = m === this.mobs.target && tone === 'even' ? '#ff8a7a' : GAP_TONES[tone]; c.fillText(label, Math.round(mx), Math.round(top) - 2);
      if (tone === 'deadly') {
        // A skull, 5×5 pixels, left of the name.
        const sx = Math.round(mx - c.measureText(label).width / 2) - 8, sy = Math.round(top) - 8;
        c.fillStyle = '#1a1014'; c.fillRect(sx, sy, 6, 6);
        c.fillStyle = GAP_TONES.deadly; c.fillRect(sx + 1, sy, 4, 3); c.fillRect(sx, sy + 1, 6, 2); c.fillRect(sx + 1, sy + 3, 4, 1); c.fillRect(sx + 1, sy + 4, 1, 1); c.fillRect(sx + 3, sy + 4, 1, 1);
        c.fillStyle = '#1a1014'; c.fillRect(sx + 1, sy + 1, 1, 1); c.fillRect(sx + 4, sy + 1, 1, 1);
      }
    }
    // Name plates: gear and runes near the Keeper, a Gold pile's sum (Diablo II's "38 Gold"); Alt shows every one.
    // A pile's plates stack upward over its tile (D2's label column), and a pile of more than one shows its count.
    const piles = pilesOf(this.groundLoot());
    for (const pile of piles.values()) {
      let row = 0;
      for (const g of pile) {
        if (!inView(g.x, g.y) || (g.coins > 0 && !this.mobs.drops.includes(g))) continue;
        const pl = this.plateOf(g);
        if (!pl) continue;
        const r = rungOf(g);
        this.at(g.x, g.y);
        this.plate(g.label, pile.length > 1 ? pile[0].x : pl.x, pl.y - row * 10, g.coins > 0 ? GOLD_RAMP[0] : r ? LOOT[r].body : g.color);
        row++;
      }
      if (pile.length > 1 && inView(pile[0].x, pile[0].y)) { this.at(pile[0].x, pile[0].y); this.pileBadge(pile.length, pile[0].x + 7, pile[0].y - 2); }
    }
    c.font = 'bold 8px "Pixelify Sans", monospace';
    for (const f of this.mobs.floaters) {
      // Iso: a number floats from about a head's height over where it was struck.
      this.at(f.x, f.y + FLOAT_LIFT);
      c.globalAlpha = Math.max(0, 1 - f.age);
      c.fillStyle = '#1a1014'; c.fillText(f.text, Math.round(f.x) + 1, Math.round(f.y) + 1);
      c.fillStyle = f.color; c.fillText(f.text, Math.round(f.x), Math.round(f.y));
    }
    c.globalAlpha = 1;
    // Spoken lines: a boss's chant over its head while it winds up, and the Keeper's spell words over his.
    for (const m of this.mobs.mobs) {
      const words = m.chantText ?? m.def.chant;
      // The Seam Eater speaks in the eclipse's pale violet; the rest of the bosses in ember.
      if (m.chantT && words && inView(m.x, m.y)) { this.at(m.x, m.y); this.speech(words, m.x, Math.max(this.cam.y + 28, m.y - this.vis(m.def).h * mobScale(m) - 12), CHANT_SECS - m.chantT, m.def.id === SEAM_ID || creatureProfile(m.def.id).family === 'shade' || m.def.ghost ? '#d8c0ff' : '#ff8a7a'); }
    }
    const k = this.cant;
    this.at(this.player.x, this.player.y);
    if (k) this.speech(k.text, this.player.x, this.player.y - up(44), k.age, k.color);
    // What lies on him (creatures' abilities, his wards, the healer's mending, a meal), as badges over his head.
    const mine = this.keeperBadges();
    if (mine.length) {
      // Just over his head: the painter's own top (hats, helms, hair), and the HD figure's taller sculpt in Isometric.
      const head = (this.player.painter?.top ?? 31) * FIGURE_K + (this.iso ? 8 : 3);
      this.at(this.player.x, this.player.y); this.badges(mine, this.player.x, this.player.y - head); this.noteBadges('me', mine);
    }
    const seen = this.badgeNote.join(';'); this.badgeNote = [];
    if (seen !== this.badgeSeen) { this.badgeSeen = seen; this.canvas.setAttribute('data-status-badges', seen); }
    // For the specs and the shots (S6): which abilities are telling now, and which auras stand here.
    { const tell = this.mobs.mobs.filter(m => m.tell > 0 && m.abCast !== undefined).map(m => m.abCast === -1 ? 'brutal' : castable(m.def.id)[m.abCast!]?.id ?? '').filter(Boolean).sort().join(',');
      const auras = [...new Set(this.mobs.mobs.map(m => m.aura).filter(Boolean))].sort().join(',');
      if (tell !== this.abilitySeen) { this.abilitySeen = tell; this.canvas.setAttribute('data-ability-tell', tell); }
      if (auras !== this.auraSeen) { this.auraSeen = auras; this.canvas.setAttribute('data-pack-auras', auras); } }
    // For the screenshot spec (e2e/td-cant-shots.spec.ts): the canvas says what the Keeper is saying.
    const said = k?.text ?? '';
    if (said !== this.cantSeen) { this.cantSeen = said; this.canvas.setAttribute('data-cant', said); }
    if (boss) this.drawWorldBossBar(boss.m, boss.sx, boss.sy);
  }
  /**
   * A spoken line (the Seam-Cant): pixel text in a tone, outlined one pixel in the night ink, that eases in, drifts up
   * a few pixels and fades over CHANT_SECS; with reduced motion it stands still at full strength, then is gone.
   */
  private abilitySeen = '';
  private auraSeen = '';
  private speech(text: string, x: number, y: number, age: number, color: string): void {
    const c = this.ctx, k = Math.min(1, Math.max(0, age / CHANT_SECS));
    text = text.replace(/ /g, '  ');   // the pixel face's space is a sliver: the words need air between them
    const alpha = this.still ? 1 : Math.min(1, age / .12, (1 - k) / .35);
    const tx = Math.round(x), ty = Math.round(y - (this.still ? 0 : 6 * k));
    c.save();
    c.font = 'bold 8px "Pixelify Sans", monospace'; c.textAlign = 'center'; c.textBaseline = 'bottom';
    c.globalAlpha = Math.max(0, alpha);
    c.fillStyle = '#140c1c';
    for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) c.fillText(text, tx + dx, ty + dy);
    c.fillStyle = color; c.fillText(text, tx, ty);
    c.restore();
  }

  private drawPerson(p: Person, action: 'idle' | 'run' | 'walk'): void {
    // Its shadow is cast in the ground pass (drawShadows).
    if (!p.painter) return;
    // The Keeper's aura (td-aura.ts): the figure drawn once on a scratch canvas, its silhouette laid round it as a rim-glow.
    const look = p === this.player ? this.auraLook() : null;
    // HD figures (td-hd-keeper.ts; iso, and the B/C prototypes): every Keeper and townsperson, its rim at the HD pixel.
    if (this.hdFigures()) {
      if (look) {
        const sc = this.hdScratch ??= document.createElement('canvas');
        if (sc.width !== 160) { sc.width = 160; sc.height = 150; }
        const g = sc.getContext('2d')!;
        g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, sc.width, sc.height); g.imageSmoothingEnabled = false;
        this.paintHdPerson(g, p, 80, 140, 1);
        const c = this.ctx; c.save(); c.scale(.5, .5);
        rimGlow(c, sc, 80, 140, Math.round(p.x) * 2, Math.round(p.y) * 2, look, this.time, this.still, envDetail() === 'low');
        c.restore();
      }
      this.paintHdPerson(this.ctx, p, Math.round(p.x), Math.round(p.y), .5);
      return;
    }
    if (look) {
      const sc = this.figureScratch ??= document.createElement('canvas');
      if (sc.width !== 72) { sc.width = 72; sc.height = 80; }
      const g = sc.getContext('2d')!;
      g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, sc.width, sc.height); g.imageSmoothingEnabled = false;
      this.paintPerson(g, p, action, { x: 36, y: 70 });
      rimGlow(this.ctx, sc, 36, 70, Math.round(p.x), Math.round(p.y), look, this.time, this.still, envDetail() === 'low');
    }
    this.paintPerson(this.ctx, p, action, null);
    if (p === this.player) this.drawAnimOverlay(p);
  }
  /** The fight animation's frame now (null: none playing). */
  private animNow(): AnimFrame | null { return this.kAnim ? animFrame(this.kAnim.anim, this.kAnim.t, this.still) : null; }
  /** This calling's basic attack row (its swing's animation). */
  private basicSkill(): string {
    const v = this.mobs.vocation;
    return v === 'ashguard' ? 'watch-blade' : v === 'lanternwright' ? 'kindle' : v === 'thornstrider' ? 'thorn-shot' : 'ember-bolt';
  }
  /**
   * S3: what the fight asked for this frame — its cues to the sound director (through onSfx), the Keeper's animation —
   * and the animation's clock. Drained every frame, so nothing piles up.
   */
  private fightFx(dt: number): void {
    const q = this.mobs.cues;
    for (const k of q) this.options.onSfx?.({ kind: k.cue as EngineSfx['kind'], pitch: k.pitch });
    q.length = 0;
    if (this.mobs.keeperAnim) { this.kAnim = { anim: this.mobs.keeperAnim, t: 0, el: skillKit(this.mobs.lastCast ?? this.basicSkill()).el }; this.mobs.keeperAnim = null; }
    else if (this.kAnim) { this.kAnim.t += dt; if (this.kAnim.t >= animSecs(this.kAnim.anim)) this.kAnim = null; }
  }
  /** The animation's overlay (a staff's flash, a slammed ring, a shield's brass) over the figure, in world px. */
  private drawAnimOverlay(p: Person): void {
    const f = this.animNow();
    if (!f?.o) return;
    const c = this.ctx, X = Math.round(p.x) + f.dx * p.face, Y = Math.round(p.y) + f.dy;
    const el = this.kAnim?.el ?? 'arcane', body = el === 'physical' ? '#e0b25a' : DAMAGE_COLORS[el];
    const tones = ['#ffffff', body, body] as const;
    const was = c.globalAlpha;
    c.globalAlpha = .9;
    for (const [x, y, w, h, t] of overlayRects(f.o, envDetail() === 'low')) {
      c.fillStyle = tones[t];
      c.fillRect(p.face > 0 ? X + x : X - x - w + 1, Y + y, w, h);
    }
    c.globalAlpha = was;
  }
  /** One person's figure: on the world (`at` null) or on a scratch canvas with the feet at `at`. */
  private paintPerson(c: CanvasRenderingContext2D, p: Person, action: 'idle' | 'run' | 'walk', at: { x: number; y: number } | null): void {
    const s = this.scale, cam = this.cam;
    if (!p.painter) return;
    // S3: the fight animation's body offset (whole art px, toward the facing side).
    const af = p === this.player ? this.animNow() : null;
    const fx = (at ? at.x : Math.round(p.x)) + (af ? af.dx * p.face : 0), fy = (at ? at.y : Math.round(p.y)) + (af ? af.dy : 0);
    const acting = p === this.player && this.actT > 0;
    // The Thornstrider draws his bow from the side too (the painter's own draw pose), like the Ashguard's swing.
    const staff = carriesStaff(this.mobs.vocation), faces = this.mobs.vocation !== 'ashguard' && this.mobs.vocation !== 'thornstrider';
    // The Ashguard swings from the side (the painter's own blade arc); the Warlock and the Lanternwright cast facing the
    // camera, staff raised (the Lanternwright's lamp-staff is a worn piece the front sheet paints, not the Warlock's).
    if (p === this.player && (p.dir !== 'side' || (acting && faces))) {
      // The Warlock: front/back views with the staff in hand; every cast faces the camera, staff raised.
      const sheet = frontSheet(p.painter, staff), row = acting ? 0 : p.dir === 'down' ? 0 : 1;
      const f = acting ? CAST_FRAME : this.phone && row === 0 && !p.moving ? PHONE_FRAME : frontFrame(this.time + p.t, p.moving);
      c.drawImage(sheet, f * FRONT_W, row * FRONT_H, FRONT_W, FRONT_H, fx - FRONT_AX, fy - FRONT_AY, FRONT_W, FRONT_H);
      drawWornFront(c, p.painter, row === 0 ? 'down' : 'up', f, fx - FRONT_AX, fy - FRONT_AY, this.time, this.still);
      return;
    }
    if (p.dir !== 'side') {
      const sheet = frontSheet(p.painter), row = p.dir === 'down' ? 0 : 1;
      const f = p === this.player && this.phone && row === 0 && !p.moving ? PHONE_FRAME : frontFrame(this.time + p.t, p.moving);
      c.drawImage(sheet, f * FRONT_W, row * FRONT_H, FRONT_W, FRONT_H, fx - FRONT_AX, fy - FRONT_AY, FRONT_W, FRONT_H);
      drawWornFront(c, p.painter, row === 0 ? 'down' : 'up', f, fx - FRONT_AX, fy - FRONT_AY, this.time, this.still);
      return;
    }
    c.save();
    if (at) c.setTransform(p.face, 0, 0, 1, fx, fy);
    else c.setTransform(s * p.face, 0, 0, s, (fx - cam.x) * s, (fy - cam.y) * s);
    p.painter.draw(c, FIGURE_K, acting ? { action: 'attack', time: this.time, attackT: 1 - this.actT / .3, weapon: true, fxStill: this.still } : { action, time: this.time + p.t, attackT: 0, weapon: p === this.player, fxStill: this.still });
    c.restore();
  }

  // ── The isometric renderer (td-artopt.ts `iso`; td-iso.ts, td-iso-ground.ts, td-iso-walls.ts; docs/handoff/iso.md) ──
  /** The view in iso px. `cam` then holds the world's bounding box of the view, for the world's own queries. */
  private isoCam = { x: 0, y: 0, w: 0, h: 0 };
  private readonly isoWorld = { x: 0, y: 0, w: 0, h: 0 };
  /** Drawing in iso this frame (td-artopt `iso`). */
  private iso = false;
  /** The graphics last told to the canvas's data-graphics (for the specs). */
  private isoSeen: boolean | null = null;
  private isoGround: IsoGround | null = null;
  /** Bumped when the ground must be baked again (a new level, a new detail setting). */
  private isoGen = 0;
  private readonly isoSource: IsoGroundSource = {
    ground: (c, r) => { const g = this.level.ground(c, r); return this.isoLand && (g === 'grass' || g === 'flowers' || g === 'moss') ? this.isoLand : g; },
    paint: (g, k, c, r, f, at) => this.bakeTileHd(g, k, c, r, 0, 0, at, f),
    // Iso-native tiles (td-iso-tiles.ts); the cave floor reads as ash under the open sky.
    native: () => ({ on: true, surface: this.level === this.world, low: envDetail() === 'low' }),
  };
  /** The ground preview (webdriver only, `__tdArt.isoLand`): the meadows drawn as another ground (snow: no map lays it yet). */
  private isoLand: Ground | null = null;
  /** The Nightroad's ghost deck at tile (c, r) (td-iso-tiles deckSprite), drawn on the iso screen, then back on the floor. */
  private readonly isoDeck = (tc: number, tr: number, run: number, s: boolean, e: boolean): void => {
    const t = this.isoGround?.tiles;
    if (!t) return;
    this.isoScreen();
    const sp = t.deckSprite(run, s, e, tc + tr);
    this.ctx.drawImage(sp, (tc - tr - 1) * 16, (tc + tr) * 8, sp.width / 2, sp.height / 2);
    this.plane();
  };
  private readonly isoCut = new IsoCutaway();
  private readonly isoQ = new IsoQueue();
  /** Iso: a frame counter (the structures' look-ahead runs every eighth frame). */
  private isoTick = 0;
  /** The iso feet a crown fades for this frame (x, y pairs) and how many. */
  private readonly isoFadePts = new Float64Array(64);
  private isoFadeN = 0;
  /** How many crowns were drawn faded last frame (for the specs: __tdArt.view). */
  private isoFaded = 0;
  private readonly isoFaces = new WeakMap<object, { x: number; y: number; row: number; flip: boolean; turned: boolean; front: boolean }>();
  /** A view object for the peers' painter, reused. */
  private readonly isoPeerView: { scale: number; camX: number; camY: number; time: number; still: boolean; hd?: (p: { x: number; y: number; dir: 'side' | 'down' | 'up'; face: 1 | -1 }) => { view: HdView; flip: boolean } } = { scale: 1, camX: 0, camY: 0, time: 0, still: false, hd: p => this.hdFacing(p) };
  /** The perf probe (webdriver only): ms per drawIso section, the last slot the frame count. */
  private readonly isoProf = new Float64Array(11);
  /** The standing pass's ms and count per queue kind (K), for __tdArt.isoKinds. */
  private readonly isoKindMs = new Float64Array(64);
  private isoMark = 0;
  private isoSkip = 0;
  /** The probe: the transform the floor's effects were drawn under last frame (webdriver only). */
  private isoFloorAt: DOMMatrix | null = null;
  /** The probe's flush: each section's drawing rasterised before its time is taken (so a section's ms include its raster). */
  private isoFlush = false;
  private prof(i: number): void { if (!this.perf) return; if (this.isoFlush) this.ctx.getImageData(0, 0, 1, 1); const t = performance.now(); this.isoProf[i] += t - this.isoMark; this.isoMark = t; }
  /**
   * Which way a figure faces on screen, from how it last moved: front or back, square on or turned a quarter, and
   * mirrored when it heads left. Kept while it stands.
   */
  private isoFace(o: object, x: number, y: number): { front: boolean; turned: boolean; flip: boolean } {
    let f = this.isoFaces.get(o);
    if (!f) { f = { x, y, row: 0, flip: false, turned: false, front: true }; this.isoFaces.set(o, f); return f; }
    const dx = x - f.x, dy = y - f.y;
    if (Math.hypot(dx, dy) < .4) return f;
    f.x = x; f.y = y;
    // A jump (a visit, a waystone, a respawn) is not a step: keep the facing.
    if (Math.hypot(dx, dy) > 24) return f;
    const sx = dx - dy, sy = (dx + dy) / 2;
    f.front = sy >= -.2 * Math.abs(sx);
    f.turned = Math.abs(sx) > .45 * Math.abs(sy);
    f.flip = f.turned && sx < 0;
    return f;
  }
  /** Iso: draw the next upright thing the top-down way with world point (x, y) where the projection puts it (`cam` shifted for it). */
  private isoAt(x: number, y: number): void {
    const rx = Math.round(x), ry = Math.round(y), s = this.scale;
    const cx = rx - (rx - ry - this.isoCam.x), cy = ry - ((rx + ry) / 2 - this.isoCam.y);
    this.cam.x = cx; this.cam.y = cy;
    this.ctx.setTransform(s, 0, 0, s, -cx * s, -cy * s);
  }
  /** The HUD's top-right corner (the minimap and its clock, ~170 CSS px) in canvas px: a creature's plate stays left of it. */
  /**
   * A creature's plate (`half` wide, `up` tall over its bar at `top`) would print over the Keeper's body: it is not drawn
   * until it clears (the Director, S11: a name never lands on the Keeper).
   */
  private plateOnKeeper(m: Mob, x: number, top: number, half: number, up: number): boolean {
    // In the plate's own frame (the creature's anchor; iso draws it upright there), where the Keeper's body stands.
    const p = this.player, dx = m.x - p.x, dy = m.y - p.y;
    const sx = this.iso ? dx - dy : dx, sy = this.iso ? (dx + dy) / 2 : dy;
    const kx = m.x - sx, ky = m.y - sy;
    return x - half < kx + 8 && x + half > kx - 8 && top - up < ky + 1 && top + 3 > ky - 30;
  }
  private hudCornerPx(): number { const w = this.canvas.clientWidth || this.canvas.width; return Math.round(170 * this.canvas.width / w); }
  /**
   * S10b (the Director): a world boss's name and life, in screen space. Wide: over its head but never above the top band
   * (64 css px) or the Glim toast's foot (+8), and left of the minimap's corner. Narrow (≤520 css px): a fixed bar under the
   * minimap row and the toast. The same for every world boss (the Antlered Storm too).
   */
  private drawWorldBossBar(m: Mob, sx: number, sy: number): void {
    const cv = this.canvas, cw = cv.clientWidth || cv.width, k = cv.width / cw, W = cv.width;
    const r = this.hudReserve(), name = m.elite?.name ?? m.def.name, frac = m.hp / m.def.hp;
    const narrow = cw <= 520, w = Math.round((narrow ? Math.min(cw * .7, 260) : 180) * k);
    let cx = sx, y = sy;
    // (Its name stands 18 css px over the bar: the bar's top is the HUD's foot + 8 + that.)
    if (narrow) { cx = W / 2; y = (Math.min(260, Math.max(r.mini, r.toast, 64)) + 8 + 18) * k; }
    else {
      y = Math.max(y, (Math.max(64, r.toast) + 8 + 18) * k);
      const half = Math.max(w / 2, 90 * k) + 6 * k, hi = W - (y < (r.mini + 16) * k ? this.hudCornerPx() : 0) - half;
      cx = Math.max(half, Math.min(hi, cx));
    }
    drawBossBar(this.ctx, name, frac, cx, y, w, k, m === this.mobs.target);
  }
  private hudRes = { at: -1, mini: 0, toast: 0 };
  /** The HUD's foot in css px from the canvas's top (re-measured twice a second): the minimap row's, the Glim toast's. */
  private hudReserve(): { mini: number; toast: number } {
    if (this.time - this.hudRes.at < .2 && this.hudRes.at >= 0) return this.hudRes;
    const top = this.canvas.getBoundingClientRect().top, foot = (sel: string) => {
      let b = 0;
      for (const el of Array.from(document.querySelectorAll<HTMLElement>(sel))) { const q = el.getBoundingClientRect(); if (q.height > 0 && q.top - top < 260) b = Math.max(b, q.bottom - top); }
      return b;
    };
    this.hudRes = { at: this.time, mini: foot('.td-mini, .td-mini *, .soul-pip'), toast: foot('.glim-say, .glim-say *, .td-toast, .th-ticker, .th-ticker *') };
    return this.hudRes;
  }
  /** The same corner's foot (the minimap, its clock and the Soul line, ~190 CSS px) in canvas px: below it a plate stays in its own column. */
  private hudCornerBottomPx(): number {
    const w = this.canvas.clientWidth || this.canvas.width, k = this.canvas.width / w, cw = this.canvas.width, a = this.hud.avoid;
    // At least as low as the corner's own shown boxes reach (the minimap and its clock row stand taller than 190 CSS px
    // on a wide screen), with the plates' 8 px margin under them (S11 part 2, the Director's note).
    let b = Math.round(190 * k);
    for (let i = 0; i < this.hud.n; i++) if (a[i * 4 + 2] > cw - 40 * k && a[i * 4 + 1] < this.canvas.height * .4) b = Math.max(b, Math.round(a[i * 4 + 3] + 8 * k));
    return b;
  }
  /**
   * S9's air pictures in iso (td-late-fx): drawn in the anchor's upright frame, so a far end (a lightning leap's, a leap's
   * landing) goes where it projects, and a direction (Kiln Breath's cone, Moth Dust's puff) turns as the floor turns.
   */
  private isoLateFx(e: MobSystem['effects'][number]): MobSystem['effects'][number] {
    if (e.tx === undefined && e.a === undefined) return e;
    const X = Math.round(e.x), Y = Math.round(e.y), out = { ...e };
    if (e.tx !== undefined && e.ty !== undefined) { out.tx = X + (e.tx - e.ty) - (X - Y); out.ty = Y + (e.tx + e.ty - X - Y) / 2; }
    if (e.a !== undefined && (e.kind === 'lc-cone' || e.kind === 'lc-dust')) { const dx = Math.cos(e.a), dy = Math.sin(e.a); out.a = Math.atan2((dx + dy) / 2, dx - dy); }
    return out;
  }
  /** Anchor an upright drawing at world point (x, y) (iso: where it projects; top-down: nothing to do). */
  private at(x: number, y: number): void { if (this.iso) this.isoAt(x, y); }
  private readonly isoAtFn = (x: number, y: number): void => this.isoAt(x, y);
  /** The painters' own anchor hook: iso's, or none top-down. */
  private isoAtHook(): ((x: number, y: number) => void) | undefined { return this.iso ? this.isoAtFn : undefined; }
  /** Iso: the ground plane — world coordinates drawn flat on the floor (a circle becomes the 2:1 ellipse). */
  private plane(): void {
    const s = this.scale, ic = this.isoCam;
    this.cam.x = this.isoWorld.x; this.cam.y = this.isoWorld.y;
    this.ctx.setTransform(s, s / 2, -s, s / 2, -ic.x * s, -ic.y * s);
  }
  /** Iso: the screen's own iso px (upright sprites placed by their iso foot). */
  private isoScreen(): void { const s = this.scale, ic = this.isoCam; this.ctx.setTransform(s, 0, 0, s, -ic.x * s, -ic.y * s); }
  /** Is world point (x, y) in the iso view (with a margin; more below, where tall things stand)? */
  private readonly isoIn = (x: number, y: number, pad = 80): boolean => {
    const X = x - y, Y = (x + y) / 2, ic = this.isoCam;
    return X > ic.x - pad && X < ic.x + ic.w + pad && Y > ic.y - pad && Y < ic.y + ic.h + pad * 2;
  };
  private readonly isoNear = (x: number, y: number): boolean => this.isoIn(x, y, 60);
  /** The level's objects in a world box (a fence run looks for the next run along it, td-iso-props fenceJoins). */
  private readonly isoNearObjs = (x0: number, y0: number, x1: number, y1: number) => this.level.objectsIn(x0, y0, x1, y1);
  /**
   * Iso's two layers over the world canvas (DOM siblings, no pointer events): the light map, drawn at its own low
   * resolution and scaled up by the compositor (on a phone the GPU) instead of composited over every pixel by the 2D
   * canvas each frame; and over it the world UI (names, bars, effects, the way), which the dark must never dim.
   */
  private isoLayers: { light: HTMLCanvasElement; ui: HTMLCanvasElement; lit: boolean; uiDirty: boolean; css: string } | null = null;
  private isoLayer(): NonNullable<TopDownEngine['isoLayers']> | null {
    if (this.isoLayers) return this.isoLayers;
    const host = this.canvas.parentElement;
    if (!host || typeof document === 'undefined') return null;
    const mk = (z: string) => {
      const el = document.createElement('canvas');
      el.setAttribute('aria-hidden', 'true'); el.setAttribute('data-iso-layer', z);
      Object.assign(el.style, { position: 'absolute', left: '0', top: '0', pointerEvents: 'none', display: 'none', imageRendering: 'pixelated', transformOrigin: '0 0' });
      host.insertBefore(el, this.canvas.nextSibling);
      return el;
    };
    // Inserted after the world canvas in this order: the UI layer ends up last (on top), the light between.
    const ui = mk('ui'), light = mk('light');
    host.insertBefore(light, ui);
    return (this.isoLayers = { light, ui, lit: false, uiDirty: false, css: '' });
  }

  /** The isometric camera on the Keeper, and the world under it. */
  private isoLook(): { PX: number; PY: number } {
    const s = this.scale, p = this.player, ic = this.isoCam;
    const PX = Math.round(p.x) - Math.round(p.y), PY = (Math.round(p.x) + Math.round(p.y)) / 2;
    ic.w = this.canvas.width / s; ic.h = this.canvas.height / s;
    ic.x = Math.round(PX - ic.w / 2 - this.viewShift); ic.y = Math.round(PY - up(20) - ic.h / 2);
    // The world under the view: the bounding box of its four corners (and a margin below for tall things standing just off it).
    { const t = ic.y - 60, b = ic.y + ic.h + 140, l = ic.x - 40, r = ic.x + ic.w + 40, W = this.isoWorld;
      W.x = t + l / 2; W.w = b + r / 2 - W.x; W.y = t - r / 2; W.h = b - l / 2 - W.y; }
    const W = this.isoWorld;
    this.cam.x = W.x; this.cam.y = W.y; this.cam.w = W.w; this.cam.h = W.h;
    return { PX, PY };
  }

  // ── Real 3D (play/realm3d; docs/handoff/realm-3d.md) ──
  private real: RealmView | null = null;
  private realAsked = false;
  /** The light of every spell in the air, for the 3D view: what flies, what bursts, what is being blessed. */
  private realGlows(): GlowIn[] {
    const m = this.mobs, out: GlowIn[] = [], TONE: Readonly<Record<string, string>> = { fire: '#ff7a2a', breath: '#ff6a1e', ink: '#8a5cff', shard: '#7fc8ff', spore: '#8fe060', arcane: '#b06bff', cold: '#8fd0ff' };
    for (const b of m.bolts) out.push({ x: b.x, y: b.y + (b.lift ?? 22), up: 1.3, color: b.mage ? TONE[b.mage] ?? '#e8e1cf' : b.lamp ? '#ffe0a0' : '#ff8a35', k: 1, size: 0.9, sparks: 1.2 });
    for (const q of m.shots) if (TONE[q.kind]) out.push({ x: q.x, y: q.y + (q.lift ?? 0), up: 1, color: TONE[q.kind], k: 0.9, size: 0.8, sparks: 1 });
    if (this.glim.shown) out.push({ x: this.glim.x, y: this.glim.y + 14, up: 1, color: '#ffc870', k: .45, size: .5, sparks: 0 });
    for (const e of m.effects) {
      if (e.age < 0) continue;
      const g = EFFECT_GLOW[e.kind], t = e.age / e.life;
      if (g) out.push({ x: e.x, y: e.y, up: 0.9, color: g[0], k: Math.max(0, 1 - t), size: g[1], sparks: t < 0.35 ? g[2] : 0 });
    }
    return out;
  }
  private readonly peerRefs = new Map<string, object>();
  private peerRef(id: string): object { let r = this.peerRefs.get(id); if (!r) this.peerRefs.set(id, r = {}); return r; }
  /** Blows the Keeper has struck, and the swing timer last frame. */
  private realBlows = 0;
  private realAct = 0;
  private realSince = 0;
  /** When the loading screen was last drawn. */
  private realDark = -1e9;
  /**
   * The world drawn by Three.js under the isometric view's own overlay (names, bars, effects). False until its models are
   * in and a dozen seconds have passed: the isometric picture stands in from then.
   */
  private drawReal(): boolean {
    if (!this.realAsked) {
      this.realAsked = true; this.realSince = performance.now();
      void import('../realm3d/realm-view').then(m => { this.real = new m.RealmView(optForced()); }).catch(e => { console.warn('3D view did not load', e); realTooSlow(); });
    }
    // Too slow for this device even at its lightest: the isometric picture from here on (this visit).
    if (this.real?.tooSlow) { this.real.dispose(); this.real = null; realTooSlow(); return false; }
    const view = this.real, L = view?.ready ? this.isoLayer() : null;
    if (!view || !L) {
      // While the models come in: a dark screen and an ember, never a flash of the other look (unless they take too long).
      if (performance.now() - this.realSince > 12000) return false;
      this.realDark = performance.now();
      const c = this.ctx, w = this.canvas.width, h = this.canvas.height, r = Math.min(w, h) * .09 * (1 + .12 * Math.sin(this.time * 3));
      c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1; c.fillStyle = '#050406'; c.fillRect(0, 0, w, h);
      const g = c.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, r); g.addColorStop(0, 'rgba(255,170,80,.75)'); g.addColorStop(.3, 'rgba(220,90,25,.35)'); g.addColorStop(1, 'rgba(120,30,5,0)');
      c.fillStyle = g; c.fillRect(0, 0, w, h);
      return true;
    }
    this.isoLook();
    const W = this.isoWorld, p = this.player, inView = this.isoIn;
    if (!view.canvas.isConnected) this.canvas.parentElement!.insertBefore(view.canvas, L.light);
    view.resize(this.canvas.width, this.canvas.height);
    // Trees and fires just off the view still reach into it.
    this.visible = this.level.objectsIn(W.x - 60, W.y - 60, W.x + W.w + 60, W.y + W.h + 60).filter(o => inView(o.x, o.y, 170));
    if (this.actT > this.realAct) this.realBlows++;
    this.realAct = this.actT;
    const surface = this.level === this.world, things = this.visible.map(o => ({ key: spriteKey(o.sprite()) ?? '', x: o.x, y: o.y }));
    if (surface) for (const h of this.hearths) if (h.shrine) things.push({ key: 'blessing-shrine', x: h.shrine.x, y: h.shrine.y });
    if (surface) for (const h of this.hearths) things.push({ key: this.hearthLit.has(h.id) ? 'hearth' : 'hearth-cold', x: h.x, y: h.y });
    for (const f of this.gather.fires) if (f.lv === this.level.id) things.push({ key: 'hearth', x: f.x, y: f.y });
    const figures: FigureIn[] = [{ ref: p, kind: 'hero', id: 'hero', x: p.x, y: p.y, face: p.face, blow: this.realBlows, hp: this.hp }];
    if (surface) {
      for (const k of this.keepers) if (inView(k.x, k.y)) figures.push({ ref: k, kind: 'keeper', id: k.kid ?? k.name ?? 'keeper', x: k.x, y: k.y, face: k.face });
      for (const k of this.folk) if (inView(k.x, k.y)) figures.push({ ref: k, kind: 'folk', id: k.name ?? 'folk', x: k.x, y: k.y, face: k.face });
    }
    for (const m of this.mobs.mobs) if (inView(m.x, m.y)) figures.push({ ref: m, kind: 'mob', id: m.def.id, x: m.x, y: m.y, face: m.face, blow: m.lungeAt ?? 0, hp: m.hp });
    for (const m of this.mobs.minions) if (inView(m.x, m.y)) figures.push({ ref: m, kind: 'mob', id: 'raised-skeleton', x: m.x, y: m.y, face: m.face });
    for (const k of this.peers.drawn) if (inView(k.x, k.y)) figures.push({ ref: this.peerRef(k.id), kind: 'peer', id: k.id, x: k.x, y: k.y, face: k.face });
    for (const cp of this.mobs.remains) if (inView(cp.x, cp.y)) figures.push({ ref: cp, kind: 'corpse', id: cp.kind.id, x: cp.x, y: cp.y, face: cp.face });
    view.draw({
      glows: this.realGlows(),
      cam: this.isoCam, level: surface ? this.world.continent : this.level.id, ground: (c, r) => this.level.ground(c, r), things, figures, hero: { x: p.x, y: p.y },
      dark: this.level.dark ? 1 : this.darkness, under: this.level.dark, time: this.time, dt: this.frameDt,
    });
    // The world's own canvas lies under the 3D one; what the view has no model for, and everything over the world, is
    // drawn on the overlay by the isometric view's own code (drawIso below).
    L.light.style.display = 'none'; L.lit = true;
    this.isoUi();
    this.drawIso(view);
    return true;
  }

  /** The isometric picture; over the 3D view (`real`) only what that has no model for, and the effects, names and bars. */
  private drawIso(real: RealmView | null = null): void {
    const c = this.ctx, s = this.scale, p = this.player, cw = this.canvas.width, ch = this.canvas.height, ic = this.isoCam;
    if (this.perf) { if (this.isoFlush) this.ctx.getImageData(0, 0, 1, 1); this.isoMark = performance.now(); this.isoProf[10]++; }
    // The isometric twins (td-iso-props.ts) bake on first sight, within this much of the frame.
    isoPropsFrame(this.frameAt + 7, !p.moving && !this.path.length);
    const { PY } = this.isoLook(), W = this.isoWorld, inView = this.isoIn;
    c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1; c.globalCompositeOperation = 'source-over'; c.imageSmoothingEnabled = false;
    // Ground: diamond tiles cached in iso-space chunks (td-iso-ground.ts).
    const ground = this.isoGround ??= new IsoGround(this.isoSource);
    if (ground.gen !== this.isoGen) { ground.clear(); ground.gen = this.isoGen; }
    ground.bakeMs = 0;
    if (!real && !(this.isoSkip & 1)) ground.draw(c, ic.x, ic.y, ic.w, ic.h, s, Math.floor(this.time * 3) % 4);
    this.groundView = null;
    this.prof(0);
    // On the floor, flat: decals and shadows, a Nightroad's planks, the ground effects, puddles, the fish under the water.
    // The world's query is a box; the view is a diamond of it: keep what projects near the view.
    const visible = this.level.objectsIn(W.x, W.y, W.x + W.w, W.y + W.h).filter(o => inView(o.x, o.y, 120));
    this.visible = visible;
    this.plane();
    const surface = this.level === this.world, lowDetail = envDetail() === 'low';
    if (!(this.isoSkip & 2)) {
    if (!real) this.drawShadows(visible, inView);
    this.prof(8);
    // Back onto the floor: the figures' shadows above leave the last one's upright anchor set, and everything below lies
    // on the projected ground (an open Nightroad's planks, auras, sigils, tells) — under that anchor it rode along with
    // whoever was drawn last (the Keeper), the night bridge and the sliding auras of 2026-10-27.
    this.plane();
    if (this.perf) this.isoFloorAt = c.getTransform();
    if (surface) this.darkLayer.drawGround(c, this.world.continent, (x, y) => inView(x, y, 32), this.isoDeck);
    if (real) this.asLight(() => this.isoGroundFx()); else this.isoGroundFx();
    this.prof(9);
    this.plane();
    if (surface) {
      if (!lowDetail) this.weatherFx.drawPuddles(c, this.cam, (q, r) => this.level.ground(q, r), { left: 1 });
      this.spotsInView = this.world.spotsIn(W.x, W.y, W.x + W.w, W.y + W.h);
      const sky = { dark: this.skyPhase === 'night' || this.skyPhase === 'eclipse', eclipse: this.skyPhase === 'eclipse' };
      const water = (): void => { if (real) this.plane(); this.gather.drawWater(this.ctx, this.spotsInView, this.time, this.player, sky, lowDetail || this.phone ? SHADOW_CAP_LOW : SHADOW_CAP, this.still, this.weatherFx.rain > 0); };
      if (real) this.asLight(water); else water();
    } else { this.spotsInView = []; this.gather.shadowsDrawn = 0; }
    }
    // Everything standing, depth-sorted (td-iso.ts IsoQueue): wall blocks, props, the world's objects (a wide one in
    // strips, each at its own front edge), keepers, creatures, the pet, the Keeper.
    this.prof(1);
    const q = this.isoQ;
    q.reset();
    if (!real) this.isoQueueWalls();
    const fallen = this.purseHere();
    for (const o of visible) {
      if (!inView(o.x, o.y, 120)) continue;
      if (real?.has(spriteKey(o.sprite()) ?? '')) continue;
      const ip = o.id ? isoProp(o.id) : null;
      if (ip) { q.push(K.prop, (o.x + o.y - TILE / 2) / 2, o, 0, 0); continue; }
      const sp = o.sprite(), st = sp.iso ? isoStructure(sp) : null;
      // A house or a stall built at this angle (td-hd-structures.ts), in 16-px strips sorted at its front edge.
      // Strips off the view's sides are not queued at all (a long house at the edge of the screen).
      if (st) { const ox = Math.round(o.x), oy = Math.round(o.y), L = ox - oy - st.ax / 2, Wd = st.img.width / 2; for (let sx = 0; sx < Wd; sx += 16) { const X = L + sx; if (X + 16 < ic.x || X > ic.x + ic.w) continue; q.push(K.struct, stripDepth(st, ox, oy, X + 8), o, sx, Math.min(16, Wd - sx)); } continue; }
      const ia = isoArt(sp);
      if (ia) { const j = ia.run ? fenceJoins(o, ia, this.isoNearObjs) : false; for (let k = 0, n = isoParts(ia); k < n; k++) q.push(K.art, isoPartDepth(ia, o.x, o.y, k), o, k, j ? 1 : 0); continue; }
      const k = sp.k ?? 1, w = sp.img.width / k, b = o.block;
      if (!b || (b.w <= 1 && b.h <= 1) || w <= 40) { q.push(K.obj, (o.x + o.y) / 2, o, -1, 0); continue; }
      // A wide object in 16-px strips, each sorted at the front edge of the footprint under it.
      const x0 = o.x - b.w * TILE / 2, x1 = o.x + b.w * TILE / 2, y0 = o.y - b.h * TILE, y1 = o.y, Xc = x1 - y1, Xf = Math.round(o.x) - Math.round(o.y);
      for (let sx = 0; sx < w; sx += 16) {
        const X = Xf - sp.ax / k + sx + 8;
        const d = X <= Xc ? Math.max(X, x0 - y1) / 2 + y1 : x1 - Math.min(X, x1 - y0) / 2;
        q.push(K.obj, d, o, sx, Math.min(16, w - sx));
      }
    }
    if (surface) {
      if (!real) for (const k of this.keepers) if (inView(k.x, k.y)) q.push(K.person, (k.x + k.y) / 2, k, 0);
      if (!real) for (const f of this.folk) if (inView(f.x, f.y)) q.push(K.person, (f.x + f.y) / 2, f, f.moving ? 1 : 0);
      for (const h of this.hearths) {
        if (!real && inView(h.x, h.y)) q.push(K.hearth, (h.x + h.y) / 2, h);
        const sh = h.shrine;
        if (!real && sh && inView(sh.x, sh.y)) q.push(K.shrine, (sh.x + sh.y) / 2, sh);
      }
      if (this.world.continent === SEXTON_CONTINENT && this.sexton.step !== 'offer') for (const st of SEXTON_STONES) {
        const x = st.c * TILE + TILE / 2, y = st.r * TILE + TILE;
        if (inView(x, y)) q.push(K.chalk, (x + y + .5) / 2, st, x, y);
      }
    }
    if (!real) for (const cp of this.mobs.remains) if (inView(cp.x, cp.y)) q.push(K.corpse, (cp.x + cp.y - 9) / 2, cp);
    for (const g of this.groundLoot()) if (inView(g.x, g.y)) q.push(K.drop, (g.x + g.y - 6) / 2, g);
    if (fallen && inView(fallen.x, fallen.y)) q.push(K.purse, (fallen.x + fallen.y) / 2, fallen);
    for (const g of this.gates.ends(this.time)) if (inView(g.x, g.y)) q.push(K.gate, (g.x + g.y - .5) / 2, g);
    if (!real) for (const m of this.mobs.mobs) if (inView(m.x, m.y)) q.push(K.mob, (m.x + m.y) / 2, m);
    if (!real) for (const k of this.mobs.minions) if (inView(k.x, k.y)) q.push(K.raised, (k.x + k.y) / 2, k);
    for (const b of this.mobs.beacons) if (inView(b.x, b.y)) q.push(K.beacon, (b.x + b.y) / 2, b);
    for (const b of this.mobs.beasts) if (inView(b.x, b.y)) q.push(K.beast, (b.x + b.y) / 2, b);
    const pet = this.pet;
    if (pet && inView(pet.x, pet.y)) q.push(K.pet, (pet.x + pet.y) / 2, pet);
    {
      // Other Keepers' companions (coop-pals.ts).
      const now = performance.now();
      if (this.peers.drawn.length) {
        const drawn = new Set(this.peers.drawn.map(pp => pp.id));
        for (const sp of this.palBook.shown(now)) if (drawn.has(sp.owner) && inView(sp.x, sp.y)) q.push(K.pal, (sp.x + sp.y) / 2, sp.pal, sp.x, sp.y, sp.moving ? 1 : 0);
        for (const peer of this.peers.drawn) {
          if (this.palBook.fresh(peer.id, now)) continue;
          for (const pq of decodePresencePals(this.peers.palsOf(peer.id))) {
            const x = peer.x + pq.dx, y = peer.y + pq.dy;
            if (inView(x, y)) q.push(K.pal, (x + y) / 2, { i: pq.k, k: pq.k, ...(pq.t ? { t: pq.t } : {}), x, y, f: pq.dx > 0 ? -1 : 1 }, x, y, peer.moving ? 1 : 0);
          }
        }
      }
      // Other Keepers: always under the local Keeper where they overlap.
      if (!real) for (const pp of this.peers.drawn) {
        if (!inView(pp.x, pp.y)) continue;
        const under = Math.abs(pp.x - p.x) < 18 && Math.abs(pp.y - p.y) < 36;
        q.push(K.peer, under ? Math.min((pp.x + pp.y) / 2, PY - .01) : (pp.x + pp.y) / 2, pp);
      }
    }
    if (!real) q.push(K.person, PY, p, p.moving ? 2 : 0);
    // What a tree's crown fades for (td-iso-props behindCrown): the Keeper, the target, and every hostile in view near
    // enough to wear its bar (inBarReach: the bar and the body read together, never a bar over a tree; Director, dirfix).
    // A town has none, so the Town scene pays nothing more.
    { const F = this.isoFadePts, tg = this.mobs.target; let n = 0;
      const add = (x: number, y: number) => { if (n < 32) { F[n * 2] = Math.round(x) - Math.round(y); F[n * 2 + 1] = (Math.round(x) + Math.round(y)) / 2; n++; } };
      add(p.x, p.y); if (tg) add(tg.x, tg.y);
      for (const m of this.mobs.mobs) if (m !== tg && inBarReach(m.x - p.x, m.y - p.y, !!m.elite && m.elite.role !== 'minion') && inView(m.x, m.y)) add(m.x, m.y);
      this.isoFadeN = n; this.isoFaded = 0; }
    if (!real) for (const f of this.gather.fires) if (f.lv === this.level.id && inView(f.x, f.y)) q.push(K.fire, (f.x + f.y) / 2, f);
    q.sort();
    this.prof(2);
    if (!(this.isoSkip & 4)) {
      // The perf probe (__tdArt.isoKinds): ms per item kind, and how many, so the standing pass can be priced.
      if (this.perf) { const pk = this.isoKindMs; for (let i = 0; i < q.n; i++) { const k = q.at(i), t0 = performance.now(); this.isoDrawItem(k); pk[q.kind[k] * 2] += performance.now() - t0; pk[q.kind[k] * 2 + 1]++; } }
      else for (let i = 0; i < q.n; i++) this.isoDrawItem(q.at(i));
    }
    this.prof(3);
    if (!(this.isoSkip & 8)) {
    // The air over the floor: the fishing floats and line, a light being struck (flat), the aura's motes, the pack
    // auras' motes, what falls onto its ring, smoke, Glim.
    if (surface) { this.plane(); this.gather.drawFloats(c, this.spotsInView, this.time, this.still); }
    this.plane(); this.gather.drawLine(c, p, this.time); this.gather.drawStrike(c, this.time, this.still);
    this.isoAt(p.x, p.y);
    { const look = this.auraLook(); if (look) { c.save(); c.scale(.5, .5); this.auraFx.air(c, Math.round(p.x) * 2, (Math.round(p.y) - 1) * 2, look); c.restore(); } }
    this.plane();
    drawPackAir(c, this.mobs.mobs, this.time, this.still, this.isoNear, lowDetail, this.isoAtFn);
    if (!lowDetail) for (const b of this.mobs.bursts) if (b.tone && this.isoNear(b.x, b.y)) { this.isoAt(b.x, b.y); drawFalling(c, b, this.time, this.still); }
    for (const pf of this.puffs) {
      const t = pf.age / pf.life, r = 2 + t * 5;
      this.isoAt(pf.x, pf.y);
      c.globalAlpha = (1 - t) * .55; c.fillStyle = '#e9e4ef';
      c.fillRect(Math.round(pf.x - r / 2), Math.round(pf.y - r / 2), Math.round(r), Math.round(r));
    }
    c.globalAlpha = 1;
    { const glim = (): void => { this.isoAt(this.glim.x, this.glim.y); this.drawGlim(); }; if (real) this.asLight(glim); else glim(); }
    }
    this.prof(4);
    // Mist, then the one light map (night, a dungeon's dark, an inn's warm dark), the eyes in the dark, the dark layer.
    const layers = this.isoLayers;
    if (layers && !real) layers.lit = false;
    if (!real && !(this.isoSkip & 16)) { this.drawFog(); this.drawLight(); }
    // Over the light: on the UI layer when the light map is up (so the dark never dims a name), else on the world.
    if (!real) { this.isoUi(); this.drawNightEyes(inView); }
    if (surface && this.world.continent === SEXTON_CONTINENT && pageShown(this.sexton.step, this.phaseNow)) {
      const px = SEXTON_PAGE.c * TILE + TILE / 2, py = SEXTON_PAGE.r * TILE + TILE - 3;
      if (inView(px, py, 40)) { this.isoAt(px, py); ledgerPage(this.ctx, px, py, 1, this.time, this.still); }
    }
    this.plane();
    this.darkLayer.drawOver(this.ctx, { levelId: this.level.id, continent: this.world.continent, surface, time: this.time, still: this.still, night: this.level.dark ? 1 : this.darkness }, (x, y) => inView(x, y, 40), this.isoProj);
    if (surface) this.drawSkyOver(inView, this.isoProj);
    this.drawFireflies();
    if (surface) this.weatherFx.drawScreen(this.ctx, cw, ch, s, this.time, this.frameDt, { still: this.still, low: lowDetail, phone: this.phone, night: this.darkness, real: !!real });
    if (surface) this.drawBossesOver(inView, true);
    this.prof(5);
    this.drawJoystick();
    // World UI over everything: plates, task marks, effects, the way, names and bars, labels.
    // (S10: a party boss's rings and marks go over them and the rain: drawPartyOver, after the world UI below.)
    if (!(this.isoSkip & 32)) this.drawWorldUi(inView, fallen);
    if (surface || this.mobs.partyFx.length) this.drawPartyOver(inView, this.isoProj);
    if (surface) this.drawPostArrows(true);
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.drawScreenFx();
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.ctx = this.worldCtx;
    this.cam.x = W.x; this.cam.y = W.y;
    c.setTransform(1, 0, 0, 1, 0, 0);
    if (real) return;
    // The ring round the view baked ahead of the walk (and the view's water frames), inside the frame's budget.
    this.prof(6);
    // The budget: what is left of ISO_FRAME_MS since the frame began (the canvas still has to be rasterised after this),
    // never under BAKE_MS — a quiet frame bakes more, so a walk across a river stays ahead of the view.
    ground.prefetch(ic.x, ic.y, ic.w, ic.h, Math.max(performance.now() + BAKE_MS, this.frameAt + ISO_FRAME_MS), !p.moving && !this.path.length);
    // Houses and stalls (td-hd-structures.ts): queued a screen ahead of the walk every eighth frame, painted a step at a
    // time in what is left of the frame.
    if (((this.isoTick = (this.isoTick + 1) & 7)) === 0) for (const o of this.level.objectsIn(W.x - 240, W.y - 240, W.x + W.w + 240, W.y + W.h + 240)) if (o.kind === 'building' || o.kind === 'stall') isoStructure(o.sprite());
    // The ground dressing's twins a screen ahead (td-iso-props): while the Keeper stands, the spare frames bake what he
    // will walk into next, so a new wood is mostly baked before he gets there.
    if (this.isoTick === 4 && !p.moving && !this.path.length) for (const o of this.level.objectsIn(W.x - 240, W.y - 240, W.x + W.w + 240, W.y + W.h + 240)) if (o.kind !== 'building' && o.kind !== 'stall' && !isoArt(o.sprite()) && isoPropsBusy()) break;
    { const t0 = this.perf ? performance.now() : 0; stepStructures(this.frameAt + ISO_FRAME_MS); if (this.perf) { this.isoKindMs[60] += performance.now() - t0; this.isoKindMs[61]++; } }
    this.prof(7);
    if (this.perf) this.bakeMs += ground.bakeMs;
  }
  /** The floor projector (td-iso-fx.ts): the ground effects' world pixels laid as crisp iso pixels. */
  private readonly isoFloorFx = new IsoFloorFx();
  /**
   * 3D view: a painted companion standing among lit ones. It takes the dark of where it stands (less so near the
   * Keeper's light) and loses its hard pixel edge. Browsers without canvas filters draw it as it is.
   */
  private inScene(x: number, y: number, draw: () => void): void {
    if (!this.real || !optReal()) { draw(); return; }
    const c = this.ctx, dark = this.level === this.world ? this.darkness : 1, near = Math.max(0, 1 - Math.hypot(x - this.player.x, y - this.player.y) / 130);
    c.save();
    c.filter = `brightness(${(.88 - dark * .5 * (1 - near * .7)).toFixed(2)}) saturate(.72) blur(${(this.scale * .22).toFixed(2)}px)`;
    draw();
    c.restore();
  }
  private soft: HTMLCanvasElement[] = [];
  /**
   * 3D view: pixel-painted magic (rings, tells, bursts) laid as light. It is painted aside, melted through a small copy
   * and added to the picture, so every shape a player must read is there and no square of it is.
   */
  private asLight(draw: () => void): void {
    const main = this.ctx, W = main.canvas.width, H = main.canvas.height, k = Math.max(2, Math.round(this.scale * 2));
    const [full, small] = this.soft.length ? this.soft : this.soft = [document.createElement('canvas'), document.createElement('canvas')];
    const g = full.getContext('2d')!, l = small.getContext('2d')!, w = Math.ceil(W / k), h = Math.ceil(H / k);
    if (full.width !== W || full.height !== H) { full.width = W; full.height = H; small.width = w; small.height = h; }
    g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.clearRect(0, 0, W, H);
    this.ctx = g;
    try { draw(); } finally { this.ctx = main; }
    l.clearRect(0, 0, w, h); l.imageSmoothingEnabled = true; l.imageSmoothingQuality = 'high';
    l.drawImage(full, 0, 0, w * k, h * k, 0, 0, w, h);
    main.save();
    main.setTransform(1, 0, 0, 1, 0, 0);
    main.globalAlpha = .8; main.globalCompositeOperation = 'lighter'; main.imageSmoothingEnabled = true; main.imageSmoothingQuality = 'high';
    main.drawImage(small, 0, 0, w, h, 0, 0, w * k, h * k);
    main.globalAlpha = .3; main.drawImage(small, 0, 0, w, h, 0, 0, w * k, h * k);
    main.restore();
  }
  /**
   * Iso: the floor's effects (auras, novas, tells, hazards, a boss's cone, the loot rings, the class zones) through the
   * projector, their rings laid in world px (td-fx setIsoFloor) so the projection squashes them once; then the shadows
   * of what flies over the floor (bolts, shots, spears, arrows, a falling meteor), so their height reads.
   */
  private isoGroundFx(): void {
    const real = this.ctx, ic = this.isoCam;
    this.ctx = this.isoFloorFx.bind(real, this.scale, ic.x, ic.y).ctx;
    setIsoFloor(true);
    try { this.drawGroundFx(); } finally { setIsoFloor(false); this.ctx = real; }
    this.isoScreen();
    const c = real, low = envDetail() === 'low', sh = (x: number, y: number, lift: number, size: number) => {
      if (lift > 2 && this.isoNear(x, y)) liftShadow(c, Math.round(x) - Math.round(y), (Math.round(x) + Math.round(y)) / 2, lift, size, low);
    };
    for (const b of this.mobs.bolts) { const l = b.lift ?? 22; sh(b.x, b.y + l, l, 2); }
    for (const q of this.mobs.shots) { const l = q.lift ?? 0; sh(q.x, q.y + l, l, q.kind === 'breath' ? 3 : 2); }
    for (const q of this.mobs.spears) { const l = q.lift ?? 0; sh(q.x, q.y + l, l, 2); }
    for (const a of this.mobs.arrows) { const l = a.lift ?? 12; sh(a.x, a.y + l, l, 1.5); }
    // A meteor's stone coming down onto its ring: the shadow gathers as it falls.
    for (const e of this.mobs.effects) if (e.kind === 'meteor' && e.age >= 0) { const k = this.still ? .6 : e.age / e.life; sh(e.x, e.y, 2.5 + (1 - k) * 50, 2 + k * 3); }
    this.plane();
  }
  /** Iso: the passes over the light go onto the UI layer while the light map is up (cleared each frame it is used). */
  private isoUi(): void {
    const L = this.isoLayers;
    if (!L) return;
    const ui = L.ui, st = ui.style;
    if (L.lit) {
      if (ui.width !== this.canvas.width || ui.height !== this.canvas.height) { ui.width = this.canvas.width; ui.height = this.canvas.height; st.width = '100%'; st.height = '100%'; }
      const g = ui.getContext('2d')!;
      g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
      if (L.uiDirty) g.clearRect(0, 0, ui.width, ui.height);
      g.imageSmoothingEnabled = false;
      if (st.display !== 'block') st.display = 'block';
      L.uiDirty = true;
      this.ctx = g;
      return;
    }
    if (L.light.style.display !== 'none') L.light.style.display = 'none';
    if (L.uiDirty) { ui.getContext('2d')!.clearRect(0, 0, ui.width, ui.height); L.uiDirty = false; }
    if (st.display !== 'none') st.display = 'none';
  }
  /** The dark layer's hooks in iso: its marks lie flat, its shapes stand up where they project. */
  private readonly isoProj = { flat: () => this.plane(), at: (x: number, y: number) => this.isoAt(x, y) };
  /** Queue the view's wall blocks (found once per ground chunk, td-iso-ground.ts), each cut away or standing. */
  private isoQueueWalls(): void {
    const ic = this.isoCam, p = this.player, q = this.isoQ;
    const pc = Math.floor(p.x / TILE), pr = Math.floor(p.y / TILE);
    this.isoCut.update(this.isoGen, this.level, pc, pr, this.isoOpen);
    const x0 = ic.x - 40, x1 = ic.x + ic.w + 40, y0 = ic.y - 24, y1 = ic.y + ic.h + WALL_H + 24;
    this.isoGround!.forWalls(x0, y0, x1 - x0, y1 - y0, this.isoWallEach);
  }
  private readonly isoOpen = (c: number, r: number): boolean => !BLOCK_GROUND.has(this.level.ground(c, r));
  private readonly isoWallEach = (wl: IsoWall): void => {
    const ic = this.isoCam;
    if (wl.X < ic.x - 40 || wl.X > ic.x + ic.w + 40 || wl.Y < ic.y - 24 || wl.Y > ic.y + ic.h + WALL_H + 24) return;
    this.isoQ.push(K.wall, wl.Y, this.isoCut.pick(wl), wl.X, wl.Y);
  };
  /** Draw queue slot `i`. */
  private isoDrawItem(i: number): void {
    const q = this.isoQ, c = this.ctx, ref = q.ref[i];
    switch (q.kind[i]) {
      case K.wall: {
        const b = ref as IsoBlock, X = q.a[i], Y = q.b[i];
        this.isoScreen(); c.drawImage(b.img, X - b.ax / 2, Y - b.ay / 2, b.img.width / 2, b.img.height / 2);
        return;
      }
      case K.prop: {
        const o = ref as TdObject, ip = isoProp(o.id!)!, X = Math.round(o.x) - Math.round(o.y - TILE / 2), Y = (Math.round(o.x) + Math.round(o.y - TILE / 2)) / 2;
        this.isoScreen(); c.drawImage(ip.img, X - ip.ax / 2, Y - ip.ay / 2, ip.img.width / 2, ip.img.height / 2);
        return;
      }
      case K.obj: {
        const o = ref as TdObject, sp = o.sprite(), k = sp.k ?? 1, ox = Math.round(o.x), oy = Math.round(o.y);
        const jig = this.chop && this.shake > 0 && o.kind === 'tree' && o.x === this.chop.x && o.y === this.chop.y ? Math.round(Math.sin(this.time * 70) * 1.5) : 0;
        const fx = ox - oy + jig, fy = (ox + oy) / 2, sx = q.a[i];
        this.isoScreen();
        if (sx < 0) c.drawImage(sp.img, fx - sp.ax / k, fy - sp.ay / k, sp.img.width / k, sp.img.height / k);
        else { const sw = q.b[i]; c.drawImage(sp.img, sx * k, 0, sw * k, sp.img.height, fx - sp.ax / k + sx, fy - sp.ay / k, sw, sp.img.height / k); }
        // The roof (with the whole object, or its last strip): faded while the Keeper stands behind it.
        const rf = sp.roof;
        if (rf && (sx < 0 || sx + q.b[i] >= sp.img.width / k)) {
          const p = this.player, PX = Math.round(p.x) - Math.round(p.y), PY = (Math.round(p.x) + Math.round(p.y)) / 2;
          const x0 = fx + rf.x, y0 = fy + rf.y, behind = PX > x0 && PX < x0 + rf.img.width / k && PY - 30 < y0 + rf.img.height / k && PY < fy;
          c.globalAlpha = behind ? .35 : 1; c.drawImage(rf.img, x0, y0, rf.img.width / k, rf.img.height / k); c.globalAlpha = 1;
        }
        return;
      }
      case K.art: {
        const o = ref as TdObject, ia = isoArt(o.sprite());
        if (!ia) return;
        const p = this.player, jig = this.chop && this.shake > 0 && o.kind === 'tree' && o.x === this.chop.x && o.y === this.chop.y ? Math.round(Math.sin(this.time * 70) * 1.5) : 0;
        this.isoScreen();
        const fade = ia.fades ? crownFade(o, behindCrown(ia, o.x, o.y, this.isoFadePts, this.isoFadeN), this.frameDt, this.still) : 1;
        if (fade < 1) this.isoFaded++;
        // A tall post (a street lamp, a torch, a lantern post) the Keeper stands just behind goes see-through, like a
        // wall in the wedge (Director, iso-fx review): never a pole across his face.
        const b = ia.base, X = Math.round(o.x) - Math.round(o.y), Y = (Math.round(o.x) + Math.round(o.y)) / 2;
        const PXk = Math.round(p.x) - Math.round(p.y), PYk = (Math.round(p.x) + Math.round(p.y)) / 2;
        const ghost = !ia.fades && !ia.run && !!b && b.ay > 56 && b.img.width < 60 && PYk < Y && PYk > Y - b.ay / 2 + 8 && Math.abs(PXk - X) < 12;
        if (ghost) c.globalAlpha = .45;
        drawIsoArt(c, ia, o.x, o.y, q.a[i], this.time, this.still, jig, fade, q.b[i] === 1);
        if (ghost) c.globalAlpha = 1;
        return;
      }
      case K.person: { const pp = ref as Person; this.isoAt(pp.x, pp.y); this.drawPerson(pp, q.a[i] === 2 ? 'run' : q.a[i] === 1 ? 'walk' : 'idle'); return; }
      case K.mob: { const m = ref as Mob; this.isoAt(m.x, m.y); this.drawMob(m); return; }
      case K.raised: { const m = ref as Minion; this.isoAt(m.x, m.y); this.drawRaised(m); return; }
      case K.pet: { const b = ref as PetBody; this.isoAt(b.x, b.y); this.inScene(b.x, b.y, () => this.drawPet(b)); return; }
      case K.corpse: { const cp = ref as Corpse; this.isoAt(cp.x, cp.y); this.drawCorpse(cp); return; }
      case K.drop: { const g = ref as Drop; this.isoAt(g.x, g.y); this.drawDrop(g); return; }
      case K.struct: { this.isoDrawStrip(ref as TdObject, q.a[i], q.b[i]); return; }
      case K.hearth: { const h = ref as TdHearth; this.isoAt(h.x, h.y); drawIsoHearth(c, h.x, h.y, this.hearthLit.has(h.id), this.time, this.still); return; }
      case K.shrine: { const h = ref as { x: number; y: number }; this.isoAt(h.x, h.y); drawIsoShrine(c, h.x, h.y, this.hearthBlessed, this.time, this.still); return; }
      case K.chalk: { const st = ref as { n: number }, x = q.a[i], y = q.b[i]; this.isoAt(x, y); c.translate(Math.round(x), Math.round(y) - 9); c.transform(1, .5, 0, 1, 0, 0); c.translate(-Math.round(x), 9 - Math.round(y)); chalkMark(c, x, y, this.sexton.facts.has(`stone-${st.n}`), this.time, this.still || this.sexton.step !== 'stones'); return; }
      case K.purse: { const f = ref as { x: number; y: number }; this.isoAt(f.x, f.y); drawIsoPurse(c, f.x, f.y, this.time, this.still); return; }
      case K.gate: { const g = ref as { x: number; y: number; fade: number; party: boolean }; this.isoAt(g.x, g.y); drawIsoWaygate(c, g.x, g.y, this.time, this.still, g.fade, g.party); return; }
      case K.beacon: { const b = ref as Parameters<typeof drawBeacon>[1]; this.isoAt(b.x, b.y); drawIsoBeacon(c, b, this.time, this.still); return; }
      case K.beast: { const b = ref as Parameters<typeof drawBeast>[1]; this.isoAt(b.x, b.y); this.inScene(b.x, b.y, () => drawBeast(c, b, this.time, this.still)); if (b.kind === 'called') this.allyMark(b.x, b.y, 26); return; }
      case K.pal: { const x = q.a[i], y = q.b[i]; this.isoAt(x, y); this.inScene(x, y, () => this.drawPal(ref as CoopPal, x, y, q.c[i] === 1)); return; }
      case K.peer: {
        const pp = ref as { x: number; y: number }, v = this.isoPeerView;
        this.isoAt(pp.x, pp.y);
        v.scale = this.scale; v.camX = this.cam.x; v.camY = this.cam.y; v.time = this.time; v.still = this.still;
        this.peers.draw(c, ref as Parameters<TdPeers['draw']>[1], v);
        return;
      }
      case K.fire: { const f = ref as { x: number; y: number }; this.isoAt(f.x, f.y); this.gather.drawFire(c, ref as Campfire, this.time, this.still); return; }
    }
  }

  /**
   * Iso: one 16-px strip of a structure (td-hd-structures.ts): its walls, and over them its roof (so each strip sorts
   * whole). With the Keeper behind it the roof lifts away and the walls over him go see-through (Low: only the roof).
   */
  private isoDrawStrip(o: TdObject, sx: number, sw: number): void {
    const st = bakedStructure(o.sprite());
    if (!st) return;
    const c = this.ctx, ox = Math.round(o.x), oy = Math.round(o.y), L = ox - oy - st.ax / 2, T = (ox + oy) / 2 - st.ay / 2, h = st.img.height;
    const p = this.player, PX = Math.round(p.x) - Math.round(p.y), PY = (Math.round(p.x) + Math.round(p.y)) / 2;
    const behind = keeperBehind(st, ox, oy, PX, PY);
    this.isoScreen();
    if (!behind) {
      // Only the rows the strip paints (IsoStruct.rows): most of a body's strip above its walls, and of a roof's below
      // its eaves, is empty, and a blit costs by the pixels it covers.
      const R = st.rows, k = (sx >> 4) * 4;
      if (!R) { c.drawImage(st.img, sx * 2, 0, sw * 2, h, L + sx, T, sw, h / 2); if (st.roof) c.drawImage(st.roof, sx * 2, 0, sw * 2, h, L + sx, T, sw, h / 2); return; }
      if (R[k + 1] > R[k]) c.drawImage(st.img, sx * 2, R[k], sw * 2, R[k + 1] - R[k], L + sx, T + R[k] / 2, sw, (R[k + 1] - R[k]) / 2);
      if (st.roof && R[k + 3] > R[k + 2]) c.drawImage(st.roof, sx * 2, R[k + 2], sw * 2, R[k + 3] - R[k + 2], L + sx, T + R[k + 2] / 2, sw, (R[k + 3] - R[k + 2]) / 2);
      return;
    }
    // Behind: the roof is off (a plank floor shows the room) and nothing is drawn over the Keeper's own figure, so he
    // stays solid; the walls near him go see-through (Low: solid).
    c.save();
    c.beginPath();
    c.rect(L + sx, T - 2, sw, h / 2 + 4);
    c.rect(PX - 10, PY - 46, 20, 49);
    c.clip('evenodd');
    if (st.roof) drawStructFloor(c, st, ox, oy);
    const body = Math.abs(L + sx + 8 - PX) < 28 && envDetail() !== 'low' ? structDither(st) : st.img;
    c.drawImage(body, sx * 2, 0, sw * 2, h, L + sx, T, sw, h / 2);
    c.restore();
  }

  // ── HD figures (td-hd-keeper.ts) ──
  private hdScratch: HTMLCanvasElement | null = null;
  /** Keepers and townsfolk drawn in HD: always at the isometric angle (it has no other six-facing art), else B/C above Low. */
  private hdFigures(): boolean { return optIso() || (optHdFigures() && envDetail() !== 'low'); }
  /** Which sheet row and mirror a figure shows: iso from how it last moved; top-down from its dir and face. */
  private hdFacing(p: { x: number; y: number; dir: 'side' | 'down' | 'up'; face: 1 | -1 }, o: object = p): { view: HdView; flip: boolean } {
    if (optIso()) { const fc = this.isoFace(o, p.x, p.y); return { view: ((fc.front ? 0 : 1) + (fc.turned ? 2 : 0)) as HdView, flip: fc.flip }; }
    return p.dir === 'side' ? { view: 2, flip: p.face < 0 } : { view: p.dir === 'up' ? 1 : 0, flip: false };
  }
  /** One person in HD with its feet at (x, y), at `k` (½ on the world: one sheet px is half a world px; 1 on a scratch). */
  private paintHdPerson(c: CanvasRenderingContext2D, p: Person, x: number, y: number, k: number): void {
    if (!p.painter) return;
    const fig = hdFigure(p.painter), { view, flip } = this.hdFacing(p);
    let fr = hdWalkFrame(this.time + p.t, p.moving);
    if (p === this.player) {
      if (this.waking) fr = this.waking.t < .35 ? HF.kneel : HF.down;
      else if (this.actT > 0) { const t = 1 - this.actT / .3; fr = hdCasts(p.painter) ? hdCastFrame(t) : hdAttackFrame(t); }
      else if (this.time - this.lastHurt < .18) fr = HF.hit;
      else if (this.still && !p.moving) fr = HF.idle;
    }
    fig.draw(c, x, y, k, view, fr, flip);
  }

  /** The HD creatures' row: iso's six facings by its steps; top-down, turned toward its face. */
  private hdRow(o: object, x: number, y: number, face: number): number {
    if (optIso()) { const fc = this.isoFace(o, x, y); return facingRow(fc.front, fc.turned, fc.flip); }
    return facingRow(true, true, face < 0);
  }
  private hdTintCv: HTMLCanvasElement | null = null;
  /** One HD creature cell with its feet at the origin, half a world px a sheet px; an elite's tone and a hit's flash on its own pixels. */
  private paintHdCreature(c: CanvasRenderingContext2D, id: string, row: number, anim: Anim, f: number, tint: { color: string; alpha: number } | null, hit: boolean, ghost?: boolean): void {
    const cell = hdCell(id, row, anim, f, this.time);
    if (!cell) return;
    const w = cell.img.width, h = cell.img.height, x = -cell.ax / 2, y = -cell.ay / 2;
    c.drawImage(cell.img, 0, 0, w, h, x, y, w / 2, h / 2);
    const layers: [string, number][] = [];
    if (tint) layers.push([tint.color, tint.alpha * (ghost ? .7 : 1)]);
    if (hit) layers.push(['#ffffff', .7]);
    for (const [col, a] of layers) {
      const t = this.hdTintCv ??= document.createElement('canvas');
      if (t.width < w || t.height < h) { t.width = Math.max(t.width, w); t.height = Math.max(t.height, h); }
      const g = t.getContext('2d')!;
      g.globalCompositeOperation = 'source-over'; g.clearRect(0, 0, t.width, t.height); g.drawImage(cell.img, 0, 0);
      g.globalCompositeOperation = 'source-atop'; g.fillStyle = col; g.fillRect(0, 0, w, h);
      const was = c.globalAlpha; c.globalAlpha = was * a; c.drawImage(t, 0, 0, w, h, x, y, w / 2, h / 2); c.globalAlpha = was;
    }
  }

  // ── The aura look (td-aura.ts) ──
  private figureScratch: HTMLCanvasElement | null = null;
  private readonly auraFx = new AuraFx();
  /** The aura was on last frame (its start pulse), and when it last pulsed. */
  private auraWas = false;
  private auraBeat = 0;
  /** `window.__tdArt.aura(true)` (automated browsers): the arcane aura on the Keeper, for the art pass's photographs. */
  private artAura: AuraLookId | null = null;
  /** The look of the aura the Keeper wears now: a running aura skill in its element, or the art pass's showcase. */
  private auraLook(): AuraLook | null {
    if (this.artAura) return AURA_LOOKS[this.artAura];
    const a = this.mobs.aura;
    return a === 'aura-embers' ? AURA_LOOKS.ember : a === 'aura-siphon' ? AURA_LOOKS.life : a === 'aura-watchfire' ? AURA_LOOKS.brass : a === 'lantern-aura' ? AURA_LOOKS.lamp : a === 'pack-bond' ? AURA_LOOKS.wild : null;
  }

  /** A pile's count, bottom-right of its heap: a small dark plate with the number in cream. */
  private pileBadge(n: number, x: number, y: number): void {
    const c = this.ctx;
    c.font = 'bold 7px "Pixelify Sans", monospace';
    const text = `×${n}`, w = Math.ceil(c.measureText(text).width) + 4;
    c.fillStyle = 'rgba(26,16,30,.9)';
    c.fillRect(Math.round(x), Math.round(y - 7), w, 8);
    c.fillStyle = '#f4e6c8';
    c.textAlign = 'left';
    c.fillText(text, Math.round(x + 2), Math.round(y));
    c.textAlign = 'center';
  }
  /** The specs' record of the name plates drawn this frame (backing px; webdriver only, __tdArt.plates). */
  private readonly plateLog: number[] = [];
  private readonly logPlates = typeof navigator !== 'undefined' && !!navigator.webdriver;
  private logPlate(x0: number, y0: number, x1: number, y1: number): void {
    const s = this.scale, cx = this.cam.x, cy = this.cam.y;
    this.plateLog.push((x0 - cx) * s, (y0 - cy) * s, (x1 - cx) * s, (y1 - cy) * s);
  }
  private plate(text: string, x: number, y: number, color: string): void {
    const c = this.ctx;
    c.font = '7px "Pixelify Sans", monospace';
    const w = Math.ceil(c.measureText(text).width) + 6;
    // Never under the Interact prompt (Director, dirfix): lifted clear of it while the two would meet.
    y += this.hudLift(x - w / 2, y - 9, x + w / 2, y);
    x += this.hudDx;
    if (this.logPlates) this.logPlate(x - w / 2, y - 9, x + w / 2, y);
    c.fillStyle = 'rgba(26,16,30,.82)';
    c.fillRect(Math.round(x - w / 2), Math.round(y - 9), w, 9);
    c.fillStyle = color;
    c.fillText(text, Math.round(x), Math.round(y - 1));
  }

  /**
   * Fog (a level's `fog`: the Umbral Marches, the Drowned Crypts): two banks of soft mist drifting slowly across each
   * other, thinning to nothing round the Keeper so the ground at their feet and whatever comes at them stays readable.
   * One 128-px tileable sprite made once, laid into a half-resolution layer; still under reduced motion.
   */
  private drawFog(): void {
    // Weather v1's Fog thickens the land's own mist (+0.35 where it has none, +0.1 in the Marches); Low draws a flat wash
    // instead (td-weather-fx), so the noise layer is never added there.
    const own = this.level.fog ?? 0, wf = this.level === this.world ? this.weatherFx.now : null;
    const f = own + (wf && envDetail() !== 'low' ? fogExtra(wf.state, own) * wf.level : 0);
    if (f <= 0 || typeof document === 'undefined') return;
    // Iso: pinned to the iso plane, its clear patches round each light's projected foot.
    const cam = this.cam, s = this.scale, N = 128, iso = this.iso, V = iso ? this.isoCam : cam;
    if (!this.fogTile) {
      // Periodic value noise, two octaves, so the tile wraps without a seam; soft lilac-grey, alpha from the noise.
      const t = document.createElement('canvas'); t.width = t.height = N;
      const g = t.getContext('2d')!, img = g.createImageData(N, N);
      const val = (x: number, y: number, p: number, salt: number) => {
        const fx = x / N * p, fy = y / N * p, x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0;
        const h = (a: number, b: number) => hash(((a % p) + p) % p, ((b % p) + p) % p, salt);
        const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
        const a = h(x0, y0), b = h(x0 + 1, y0), c = h(x0, y0 + 1), d = h(x0 + 1, y0 + 1);
        return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
      };
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        const v = val(x, y, 4, 901) * .65 + val(x, y, 8, 907) * .35, a = Math.max(0, Math.min(1, (v - .32) * 1.9));
        const i = (y * N + x) * 4;
        img.data[i] = 206; img.data[i + 1] = 204; img.data[i + 2] = 224; img.data[i + 3] = Math.round(a * 255);
      }
      g.putImageData(img, 0, 0);
      this.fogTile = t;
      const hcv = document.createElement('canvas'); hcv.width = hcv.height = 64;
      const hg = hcv.getContext('2d')!, grad = hg.createRadialGradient(32, 32, 0, 32, 32, 32);
      grad.addColorStop(0, 'rgba(0,0,0,1)'); grad.addColorStop(.5, 'rgba(0,0,0,.75)'); grad.addColorStop(1, 'rgba(0,0,0,0)');
      hg.fillStyle = grad; hg.fillRect(0, 0, 64, 64);
      this.fogHole = hcv;
    }
    const hw = Math.max(1, Math.ceil(V.w / 2)), hh = Math.max(1, Math.ceil(V.h / 2));
    if (!this.fogLayer || this.fogLayer.width !== hw || this.fogLayer.height !== hh) { this.fogLayer = document.createElement('canvas'); this.fogLayer.width = hw; this.fogLayer.height = hh; }
    const d = this.fogLayer.getContext('2d')!;
    d.globalCompositeOperation = 'source-over'; d.globalAlpha = 1;
    d.clearRect(0, 0, hw, hh);
    // Two banks: a broad slow one drifting east, a finer one drifting the other way; each pinned to the world, not the screen.
    for (const [k, vx, vy, a] of [[1, 3, .8, .9], [.6, -2, 1.4, .55]] as const) {
      const size = N * k, t = this.still ? 0 : this.time;
      const ox = ((-(V.x / 2) - t * vx / 2) % size + size) % size - size, oy = ((-(V.y / 2) - t * vy / 2) % size + size) % size - size;
      d.globalAlpha = a;
      for (let y = oy; y < hh; y += size) for (let x = ox; x < hw; x += size) d.drawImage(this.fogTile, x, y, size, size);
    }
    // Clear round the Keeper (wide), and a little round every lantern: lit air holds no mist.
    d.globalCompositeOperation = 'destination-out'; d.globalAlpha = 1;
    const hole = (x: number, y: number, r: number, lift = 0) => d.drawImage(this.fogHole!, ((iso ? x - y : x) - V.x - r) / 2, ((iso ? (x + y) / 2 : y) - lift - V.y - r) / 2, r, r);
    // Weather v1's Fog: sight −40%, so the clear patch round the Keeper shrinks with it.
    hole(this.player.x, this.player.y, 150 * (1 - (wf?.state === 'fog' ? .4 * wf.level : 0)), 14);
    d.globalAlpha = .5;
    for (const o of this.visible) for (const l of o.sprite().lights ?? []) if (l.warm) hole(o.x + l.x, o.y, l.r * 2, -l.y);
    const c = this.ctx;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.imageSmoothingEnabled = true;
    c.globalAlpha = Math.min(1, f);
    c.drawImage(this.fogLayer, 0, 0, hw * 2 * s, hh * 2 * s);
    c.globalAlpha = 1;
    c.imageSmoothingEnabled = false;
    c.setTransform(s, 0, 0, s, -cam.x * s, -cam.y * s);
  }

  /**
   * The darkness pass (td-night.ts; effects-spec "The night"): a deep blue-violet night (violet under an eclipse, near
   * black on a dark floor) laid in a low-resolution buffer — one buffer pixel is 2×2 art pixels, pinned to the world
   * grid so it never crawls as the camera moves — and scaled up with pixelated sampling. Every light is a hole with a
   * stepped falloff (a clear core, two steps, a dithered rim), and lamps, hearths and windows lay a warm wash inside
   * theirs. Drawn under the fight's bars and names; the HUD is DOM over the canvas and is never darkened.
   */
  private drawLight(): void {
    const dungeon = !!this.level.dark;
    this.night = nightPass({ darkness: this.darkness, eclipse: dungeon ? 0 : this.eclipseDepth, dungeon, setting: this.nightSetting });
    // Iso (td-artopt `iso`): an inn, a lodge, any roofed floor sinks into a warm dark of its own, lit by its lamps.
    const iso = this.iso;
    if (iso && this.level !== this.world && !dungeon && this.night.alpha < INDOOR.alpha) this.night = INDOOR;
    const tag = `${this.nightSetting}:${this.night.alpha.toFixed(2)}`;
    if (tag !== this.nightSeen) { this.nightSeen = tag; this.canvas.setAttribute('data-night', tag); }
    this.nightLights = [];
    if (!dungeon && this.dusk > .05 && this.night.amount < .5) {
      // Dawn and dusk: a warm wash before the dark.
      const c0 = this.ctx; c0.setTransform(1, 0, 0, 1, 0, 0); c0.globalAlpha = .16 * this.dusk; c0.fillStyle = '#ff9a4a';
      c0.fillRect(0, 0, this.canvas.width, this.canvas.height); c0.globalAlpha = 1;
    }
    if (this.night.alpha <= .02) return;
    // The buffer covers the view: top-down the world itself, iso the iso plane (the one light map: night, a dungeon's
    // dark, an inn's warm dark — one low-resolution layer and one composite).
    const cam = this.cam, s = this.scale, V = iso ? this.isoCam : cam;
    // One buffer pixel is Q art px: 2 top-down; 1 in iso (Normal), where the HD walls and figures fade into the dark
    // through a fine ordered dither (td-night isoLightOpen) instead of 2-px bands and a coarse checker. Low and phones
    // keep 2 (a quarter of the light map's pixels).
    const Q = iso && this.fineLight && envDetail() !== 'low' ? 1 : 2, fine = Q === 1;
    // The buffer's origin sits on a whole cell, so its cells (and the rim's dither) stay put on the ground.
    const ox = Math.floor(V.x / Q) * Q, oy = Math.floor(V.y / Q) * Q;
    const bw = Math.max(1, Math.ceil(V.w / Q) + 2), bh = Math.max(1, Math.ceil(V.h / Q) + 2);
    // Iso: drawn straight onto the light layer (isoLayer), which the compositor scales over the world.
    const layer = iso ? this.isoLayer() : null;
    let buf: HTMLCanvasElement;
    if (layer) { buf = layer.light; if (buf.width !== bw || buf.height !== bh) { buf.width = bw; buf.height = bh; } }
    else { if (!this.dark || this.dark.width !== bw || this.dark.height !== bh) { this.dark = document.createElement('canvas'); this.dark.width = bw; this.dark.height = bh; } buf = this.dark; }
    const d = buf.getContext('2d')!;
    d.imageSmoothingEnabled = false;
    d.globalCompositeOperation = 'source-over'; d.globalAlpha = 1;
    d.clearRect(0, 0, bw, bh);
    const [r0, g0, b0] = this.night.rgb;
    d.fillStyle = `rgba(${r0},${g0},${b0},${this.night.alpha.toFixed(3)})`;
    d.fillRect(0, 0, bw, bh);
    d.globalCompositeOperation = 'destination-out';
    // A light's spot on the buffer's plane: top-down the world point itself; iso its foot projected and lifted straight up.
    const PX = (x: number, y: number) => iso ? x - y : x, PY = (x: number, y: number, lift: number) => iso ? (x + y) / 2 - lift : y - lift;
    const bx = (X: number) => Math.round((X - ox) / Q), by = (Y: number) => Math.round((Y - oy) / Q);
    const onBuf = (X: number, Y: number, r: number) => X + r > ox && X - r < ox + bw * Q && Y + r > oy && Y - r < oy + bh * Q;
    // A hole of radius r (art px) at foot (x, y) lifted `lift`: the stepped sprite at its own size (no blur); iso a 2:1 pool.
    const holeAt = (X: number, Y: number, r: number, w: number) => {
      if (!onBuf(X, Y, iso ? r * 1.3 : r)) return;
      d.globalAlpha = w;
      if (iso) { const R = Math.max(1, Math.round(r * 1.24 / Q)), cx = bx(X), cy = by(Y); d.drawImage(this.holeSprite(R, fine ? ((cx - R) & 3) | (((cy - (R >> 1)) & 3) << 2) : 0, true, fine ? 1 : 2), cx - R, cy - (R >> 1)); }
      else { const R = Math.max(1, Math.round(r / 2)), cx = bx(X), cy = by(Y); d.drawImage(this.holeSprite(R, (cx + cy) & 1), cx - R, cy - R); }
    };
    const hole = (x: number, y: number, r: number, w = 1, lift = 0) => {
      if (r < 2) return;
      this.nightLights.push({ x, y: y - lift, r, w });
      holeAt(PX(x, y), PY(x, y, lift), r, w);
    };
    // A ring the dark opens along (an aura's reach, a nova's front): a circle on the ground, a 2:1 ellipse in iso.
    const ring = (x: number, y: number, r: number) => {
      d.beginPath();
      if (iso) d.ellipse(bx(PX(x, y)), by(PY(x, y, 0)), r * 1.42 / Q, r * .71 / Q, 0, 0, Math.PI * 2);
      else d.arc(bx(x), by(y), r / 2, 0, Math.PI * 2);
      d.stroke();
    };
    const glows: { X: number; Y: number; r: number }[] = [];
    const glow = (x: number, y: number, r: number, lift = 0) => glows.push({ X: PX(x, y), Y: PY(x, y, lift), r });
    for (const o of this.visible) {
      // Iso: the inn's own furniture carries its lights in iso px from its foot (td-iso.ts).
      const ip = iso && o.id ? isoProp(o.id) : null;
      if (ip) {
        const X = Math.round(o.x) - Math.round(o.y - TILE / 2), Y = (Math.round(o.x) + Math.round(o.y - TILE / 2)) / 2;
        for (const l of ip.lights ?? []) { holeAt(X + l.x, Y + l.y * .5, l.r * 1.6, 1); glows.push({ X: X + l.x, Y: Y + l.y * .5, r: l.r * .45 }); }
        continue;
      }
      const sp = o.sprite(), st = iso && sp.iso ? bakedStructure(sp) : null;
      if (st) {
        // A structure built at this angle (td-hd-structures.ts): its windows and lamps in iso px from its foot.
        const X = Math.round(o.x) - Math.round(o.y), Y = (Math.round(o.x) + Math.round(o.y)) / 2;
        for (const l of st.lights) { holeAt(X + l.x, Y + l.y, l.r * 1.6, 1); glows.push({ X: X + l.x, Y: Y + l.y, r: l.r * .45 }); }
        continue;
      }
      for (const l of sp.lights ?? []) { hole(o.x + l.x, o.y, l.r * 2, 1, -l.y); if (l.warm) glow(o.x + l.x, o.y, l.r, -l.y); }
    }
    // The Keeper's own light: a modest circle, wider while the Light spell burns and with a boss unique's (the Warden's
    // Last Ember). An omen's flicker shrinks every light a moment; under reduced motion it dims once and holds still.
    const lit = this.mobs.lightBonus * TILE;
    const fl = this.still ? (this.darkLayer.flicker < 1 ? .9 : 1) : this.darkLayer.flicker;
    hole(this.player.x, this.player.y, (KEEPER_LIGHT + lit) * fl, 1, 18);
    if (lit > 0) glow(this.player.x, this.player.y, 14 + lit / 6, 18);
    // The Lanternwright's lantern on its pole glows where it hangs (unless shuttered); the kin and the dawn are lights too.
    if (this.mobs.lamp) {
      const at = this.lanternAt();
      if (!this.mobs.shuttered) { hole(at.x, at.y + 32, 46 * fl, 1, 32); glow(at.x, at.y + 32, 16, 32); }
      for (const w of this.mobs.wisps) { hole(w.x, w.y, 40); glow(w.x, w.y, 9); }
    }
    for (const b of this.mobs.beacons) { hole(b.x, b.y, BEACON_LIGHT * 2, 1, 30); glow(b.x, b.y, 18, 30); }
    // Dawn at Noon: the night opens over the disc (a little past its rim, twice for a clear core).
    for (const z of this.mobs.dawns) { hole(z.x, z.y, z.r * 1.7); hole(z.x, z.y, z.r * 1.25); glow(z.x, z.y, z.r * .8); }
    // A campfire is a small hearth (canon §6.5): a light of its own, warm at its heart.
    for (const f of this.gather.lights()) { hole(f.x, f.y, f.r * 2); glow(f.x, f.y, f.r * .35); }
    // A lit hearth is a light of its own; the fallen purse's beam a faint one.
    if (this.level === this.world) for (const h of this.hearths) if (this.hearthLit.has(h.id)) { hole(h.x, h.y, 90, 1, 8); glow(h.x, h.y, 30, 8); }
    const pl = this.purseHere();
    if (pl) hole(pl.x, pl.y, 30, 1, 10);
    // The Seam Eater's corona is a light of its own under the eclipse (a fair fight: the whole of it shows, never a silhouette).
    for (const m of this.mobs.mobs) if (m.def.id === SEAM_ID) hole(m.x, m.y, m.def.w * .9, 1, m.def.h / 2);
    // A running aura lifts the dark a little over the ground it claims: one wide, even pool with no edge (owner: no
    // constant ground circles — the opened stroke along its reach read as a ring on the ground at night).
    if (this.mobs.aura) hole(this.player.x, this.player.y, this.mobs.auraRadius * 2.4 + 16, .3);
    // Spells are their own light: the nova's running ring, a bolt's ember, a burst as it breaks.
    for (const e of this.mobs.effects) {
      const t = e.age / e.life;
      if (e.kind === 'wave' && t < .5) {
        const k = t / .5, r = 6 + ((e.r ?? NOVA_R) - 6) * (1 - (1 - k) * (1 - k));
        d.globalAlpha = .9 * (1 - k * .5); d.strokeStyle = '#000'; d.lineWidth = 6 / Q;
        ring(e.x, e.y, r);
      } else if (e.kind === 'bolt-hit' || e.kind === 'raise' || e.kind === 'flash' || e.kind === 'flame' || e.kind === 'kindle-hit' || e.kind === 'banish') hole(e.x, e.y, 28);
      else if ((e.kind === 'lamp-flash' || e.kind === 'lward-break') && t < .6) hole(e.x, e.y, (e.r ?? 48) * 2 * (1 - t));
      else if (e.kind === 'pillar' && t < .8) hole(this.player.x, this.player.y, 56, 1, 30);
    }
    for (const b of this.mobs.bolts) hole(b.x, b.y + (b.lift ?? 22), 24, 1, b.lift ?? 22);
    // Gear on the ground is its own light, the rarer the further; a boss's tell lights its jaws and its cone.
    for (const g of this.groundLoot()) { const r = rungOf(g); if (r) { const b = lootBeam(r); hole(g.x, g.y, b.light + b.h / 2, 1, 3 + b.h / 2); } }
    for (const m of this.mobs.mobs) if (m.tell > 0 && m.aim && windsUp(m.def)) { hole(m.x + m.face * m.def.w * .3, m.y, 40, 1, m.def.h * .55); hole((m.x + m.aim.x) / 2, (m.y + m.aim.y + 12) / 2, 70); }
    for (const k of this.mobs.calls) hole(k.x, k.y, 30);
    // Iso: the actors carry the detail, so a creature in view keeps a little light on its own body (a boss more) — the
    // dark falls on the room, not on what fights in it (Director, iso-fx review). Its eyes-in-the-dark still show past it.
    if (iso) for (const m of this.mobs.mobs) if ((m.hidden ?? 0) <= 0 && onBuf(PX(m.x, m.y), PY(m.x, m.y, 0), 80)) hole(m.x, m.y, Math.max(24, m.def.w * .9), m.def.rank === 'boss' ? .55 : .35, m.def.h / 2);
    // Glim lights the dark a little wider than the Keeper's own (much wider below ground, wider still with its lamp
    // while he rests); a light pet its own.
    if (this.glim.shown) {
      const r = (dungeon ? (this.glimLamp() ? GLIM_TD.lampLight : GLIM_TD.light) : GLIM_OPEN_LIGHT) + lit;
      hole(this.glim.x, this.glim.y, r * fl);
      glow(this.glim.x, this.glim.y, dungeon ? 22 : 12);
    }
    const pb = this.pet;
    if (pb && tdPetJob(pb.id, 'follow') === 'light') { hole(pb.x, pb.y, TD_PET.light, 1, 8); glow(pb.x, pb.y, 12, 8); }
    // The warm wash: lamplight, hearths and windows tint the ground they open (stepped, the Hearth palette).
    d.globalCompositeOperation = 'source-over';
    d.globalAlpha = Math.min(1, this.night.warm);
    for (const g of glows) {
      const r = g.r * 1.8;
      if (!onBuf(g.X, g.Y, r)) continue;
      const R = Math.max(1, Math.round(r / Q));
      if (iso) { const cx = bx(g.X) - R, cy = by(g.Y) - (R >> 1); d.drawImage(this.warmSprite(R, true, fine ? (cx & 3) | ((cy & 3) << 2) : -1), cx, cy); }
      else d.drawImage(this.warmSprite(R), bx(g.X) - R, by(g.Y) - R);
    }
    d.globalAlpha = 1;
    if (layer) {
      // Placed over the world canvas in CSS px (the world canvas's backing px × its CSS scale).
      const k = this.canvas.clientWidth / Math.max(1, this.canvas.width), st = layer.light.style;
      const css = `${bw * Q * s * k}px:${bh * Q * s * k}px`;
      if (css !== layer.css) { layer.css = css; st.width = `${bw * Q * s * k}px`; st.height = `${bh * Q * s * k}px`; }
      st.transform = `translate(${Math.round((ox - V.x) * s) * k}px, ${Math.round((oy - V.y) * s) * k}px)`;
      if (st.display !== 'block') st.display = 'block';
      layer.lit = true;
      return;
    }
    const c = this.ctx;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.imageSmoothingEnabled = false;
    c.drawImage(buf, Math.round((ox - V.x) * s), Math.round((oy - V.y) * s), bw * Q * s, bh * Q * s);
    if (!iso) c.setTransform(s, 0, 0, s, -cam.x * s, -cam.y * s);
  }

  /** A light's hole at buffer radius R: the stepped falloff (td-night lightOpen), the rim dithered on the world checker. */
  private holeSprite(R: number, parity: number, flat = false, mode: 0 | 1 | 2 = 0): HTMLCanvasElement {
    // `mode` 0: the rim on the checker (top-down; `parity` its cell). 1 (iso, fine light map): `parity` is the sprite's
    // corner mod 4 (x | y << 2), its Bayer dither pinned to the world. 2 (iso, the half-resolution light map of phones
    // and Low): the falloff unstepped (a 2-px checker over HD walls read as a coarse mesh, wide flat steps as a mosaic).
    const key = ((R * 16 + parity) * 2 + (flat ? 1 : 0)) * 3 + mode;
    let sp = this.holeSprites.get(key);
    if (sp) return sp;
    if (this.holeSprites.size > 320) this.holeSprites.clear();
    const px = parity & 3, py = parity >> 2;
    sp = this.stepSprite(R, mode === 1 ? (f, x, y) => [0, 0, 0, isoLightOpen(f, bayer4(x + px, y + py))] : mode === 2 ? f => [0, 0, 0, isoLightSmooth(f)] : (f, x, y) => [0, 0, 0, lightOpen(f, ((x + y + parity) & 1) === 1)], flat);
    this.holeSprites.set(key, sp);
    return sp;
  }
  /** A warm wash at buffer radius R: stepped bands of the Hearth palette, a brass-cream heart (td-night warmAt). */
  private warmSprite(R: number, flat = false, at = -1): HTMLCanvasElement {
    // `at` ≥ 0 (iso Normal): the sprite's corner mod 4 (x | y << 2); its bands' edges are a Bayer dither pinned to the world.
    const key = (R * 2 + (flat ? 1 : 0)) * 17 + at + 1;
    let sp = this.warmSprites.get(key);
    if (sp) return sp;
    if (this.warmSprites.size > 240) this.warmSprites.clear();
    const px = at & 3, py = at >> 2;
    sp = this.stepSprite(R, at >= 0 ? (f, x, y) => [255, f <= .35 ? 210 : 179, f <= .35 ? 122 : 71, isoWarmAt(f, bayer4(x + px, y + py))] : f => f <= .35 ? [255, 210, 122, warmAt(f)] : [255, 179, 71, warmAt(f)], flat);
    this.warmSprites.set(key, sp);
    return sp;
  }
  /**
   * A stepped round sprite of radius R. `flat` (the isometric light map): a 2:1 ellipse painted at its own size — squashing
   * the round one by dropping rows turned its checker dither into vertical stripes (2026-10-27).
   */
  private stepSprite(R: number, px: (f: number, x: number, y: number) => readonly [number, number, number, number], flat = false): HTMLCanvasElement {
    const n = R * 2 + 1, m = flat ? R + 1 : n, cy = flat ? R / 2 : R, el = document.createElement('canvas');
    el.width = n; el.height = m;
    const g = el.getContext('2d')!, img = g.createImageData(n, m);
    for (let y = 0; y < m; y++) for (let x = 0; x < n; x++) {
      const f = Math.hypot(x - R, (y - cy) * (flat ? 2 : 1)) / (R + .5);
      if (f > 1) continue;
      const [r, gg, b, a] = px(f, x, y), i = (y * n + x) * 4;
      img.data[i] = r; img.data[i + 1] = gg; img.data[i + 2] = b; img.data[i + 3] = Math.round(a * 255);
    }
    g.putImageData(img, 0, 0);
    return el;
  }

  /**
   * The fight stays fair in the dark: a creature past the light shows as a faint night-blue silhouette with its own
   * eyes lit (one pixel each, the colour it was painted with), fading as a light reaches it. Drawn over the pass and
   * under the bars and names, which stay readable. Still under reduced motion (nothing here moves on its own).
   */
  private drawNightEyes(inView: (x: number, y: number, pad?: number) => boolean): void {
    if (this.night.alpha <= .3) return;
    const c = this.ctx;
    for (const m of this.mobs.mobs) {
      if (!inView(m.x, m.y, 20)) continue;
      const k = eyeGlow(this.night.alpha, litAt(this.nightLights, m.x, m.y - m.def.h / 2));
      if (k <= .02) continue;
      this.at(m.x, m.y);
      // Iso's HD creatures: the silhouette from the HD cell it is drawn with. The classic sheet's frame (a different
      // size, and for some kinds a filled cell) stood as a translucent blue box over the dark (iso-walls review).
      if (this.iso && optHdFigures() && hasHdModel(m.def.id) && envDetail() !== 'low') {
        const clip = hdClip(m, this.time), cell = hdCell(m.def.id, this.hdRow(m, m.x, m.y, m.face), clip.anim, clip.f, this.time);
        if (cell) {
          const lift = this.vis(m.def).floats ? Math.round(2 + Math.sin(m.t * 2.4) * 2) : 0;
          c.globalAlpha = .28 * k * (this.vis(m.def).ghost ? .6 : 1);
          c.drawImage(this.hdShade(cell.img), Math.round(m.x) - cell.ax / 2, Math.round(m.y) + 1 - lift - cell.ay / 2, cell.img.width / 2, cell.img.height / 2);
          c.globalAlpha = 1;
        }
        continue;
      }
      const d = this.vis(m.def), sheet = mobSheet(m.def), frames = Math.max(1, Math.round(sheet.width / d.w)), f = Math.floor(m.t * 6) % frames;
      const lift = d.floats ? Math.round(2 + Math.sin(m.t * 2.4) * 2) : 0;
      const X = Math.round(m.x), Y = Math.round(m.y - d.h - lift), left = -Math.floor(d.w / 2);
      // The silhouette: the body's shape in a pale night tone, a little lighter than the dark round it.
      c.save();
      c.translate(X, Y);
      if (m.face < 0) c.scale(-1, 1);
      c.globalAlpha = .28 * k * (d.ghost ? .6 : 1);
      c.drawImage(this.mobShade(d, sheet), f * d.w, 0, d.w, d.h, left, 0, d.w, d.h);
      c.restore();
      // The eyes: whole pixels, mirrored with the body.
      c.globalAlpha = Math.min(1, .35 + k);
      for (const e of this.eyesOf(d, sheet)[f] ?? []) {
        const ex = m.face < 0 ? X - (left + e.x) - 1 : X + left + e.x;
        c.fillStyle = `rgb(${Math.min(255, e.rgb[0] + 40)},${Math.min(255, e.rgb[1] + 40)},${Math.min(255, e.rgb[2] + 40)})`;
        c.fillRect(ex, Y + e.y, 1, 1);
      }
      c.globalAlpha = 1;
    }
  }
  private eyesOf(def: Mob['def'], sheet: HTMLCanvasElement): EyeSpot[][] {
    let eyes = this.mobEyes.get(def.id);
    if (eyes) return eyes;
    const frames = Math.max(1, Math.round(sheet.width / def.w)), g = sheet.getContext('2d')!;
    eyes = [];
    for (let f = 0; f < frames; f++) eyes.push(findEyes(g.getImageData(f * def.w, 0, def.w, def.h).data, def.w, def.h));
    this.mobEyes.set(def.id, eyes);
    return eyes;
  }
  private readonly hdShades = new WeakMap<HTMLCanvasElement, HTMLCanvasElement>();
  /** An HD cell's silhouette in the night tone (made once per cell). */
  private hdShade(img: HTMLCanvasElement): HTMLCanvasElement {
    let sh = this.hdShades.get(img);
    if (sh) return sh;
    sh = document.createElement('canvas'); sh.width = img.width; sh.height = img.height;
    const g = sh.getContext('2d')!;
    g.drawImage(img, 0, 0);
    g.globalCompositeOperation = 'source-in'; g.fillStyle = '#4a4480'; g.fillRect(0, 0, sh.width, sh.height);
    this.hdShades.set(img, sh);
    return sh;
  }
  private mobShade(def: Mob['def'], sheet: HTMLCanvasElement): HTMLCanvasElement {
    let sh = this.mobShades.get(def.id);
    if (sh) return sh;
    sh = document.createElement('canvas'); sh.width = sheet.width; sh.height = sheet.height;
    const g = sh.getContext('2d')!;
    g.drawImage(sheet, 0, 0);
    g.globalCompositeOperation = 'source-in'; g.fillStyle = '#4a4480'; g.fillRect(0, 0, sh.width, sh.height);
    this.mobShades.set(def.id, sh);
    return sh;
  }
}

/**
 * The top-down engine behind the side-scroller's type: every member the play
 * component calls that the top-down world does not implement yet answers as a
 * harmless no-op (undefined / null), so the component's wiring stays intact
 * while the phases fill them in (docs/design/top-down.md §5).
 */
/** A continent's arrival square (its town's spawn) without building its surface. */
function buildTownSpawn(def: ContinentDef): { x: number; y: number } { return def.town().spawn; }

export function createTopDownEngine(canvas: HTMLCanvasElement, options: EngineOptions): TopDownEngine {
  const engine = new TopDownEngine(canvas, options);
  const noop = () => undefined;
  return new Proxy(engine, {
    get(target, key, receiver) {
      if (key in target) {
        const value = Reflect.get(target, key, receiver);
        return typeof value === 'function' ? value.bind(target) : value;
      }
      return noop;
    },
  });
}

/** The top-down gate: on by default; `?td=0` keeps the old view on this device, `?td=1` clears that. */
export function topDownGate(): boolean {
  // Top-down is the game now (owner, 2026-10-19): on unless this device chose the old view with `?td=0`.
  if (typeof window === 'undefined') return false;
  try {
    const q = new URLSearchParams(window.location.search).get('td');
    if (q === '1') localStorage.removeItem('eclipse-td');
    if (q === '0') localStorage.setItem('eclipse-td', '0');
    return localStorage.getItem('eclipse-td') !== '0';
  } catch { return true; }
}

/** The gold ramp (light → shadow) and its outline: the creatures' own gold (td-mobs R.gold), lit from the upper left. */
export const GOLD_RAMP = ['#fff0a0', '#e8b040', '#a87420', '#6a4414'] as const;
const GOLD_OUTLINE = '#2a1a24';

/** 0 a few coins, 1 a pile, 2 a heap: how much the pile holds, by the sum (whole art pixels whatever the size). */
export function goldPileSize(coins: number): 0 | 1 | 2 {
  return coins >= 250 ? 2 : coins >= 25 ? 1 : 0;
}

/**
 * A Gold pile on the ground, pixel art (docs/design/effects-spec.md rule 1): coins stacked in a mound, each coin a
 * lit face over its dark rim, one outline round the whole, a contact shadow under it, and a four-point glint now and
 * then. (X, Y) is the pile's foot.
 */
export function drawGoldPile(c: CanvasRenderingContext2D, X: number, Y: number, size: 0 | 1 | 2, glint: boolean): void {
  const [hi, body, rim, deep] = GOLD_RAMP;
  // Rows of the mound, bottom up: [left offset, width]. Each row a step narrower, so the silhouette is stepped.
  const rows: readonly (readonly [number, number])[] = size === 2
    ? [[-7, 15], [-6, 13], [-5, 11], [-4, 9], [-3, 7], [-2, 5]]
    : size === 1 ? [[-5, 11], [-4, 9], [-3, 7], [-2, 5]] : [[-3, 7], [-2, 5]];
  const h = rows.length;
  // Contact shadow: a flat dark band, a pixel wider than the base each side.
  c.globalAlpha = .35; c.fillStyle = '#140c1c'; c.fillRect(X + rows[0][0] - 1, Y, rows[0][1] + 2, 1); c.globalAlpha = 1;
  // Outline: every row grown a pixel each side, plus a cap over the top row.
  c.fillStyle = GOLD_OUTLINE;
  rows.forEach(([x0, w], i) => c.fillRect(X + x0 - 1, Y - 1 - i, w + 2, 1));
  c.fillRect(X + rows[h - 1][0], Y - 1 - h, rows[h - 1][1], 1);
  // The mound: dark rims at the foot and the right, the body, the lit upper-left faces.
  rows.forEach(([x0, w], i) => {
    const y = Y - 1 - i;
    c.fillStyle = i === 0 ? deep : rim; c.fillRect(X + x0, y, w, 1);
    if (i > 0) { c.fillStyle = body; c.fillRect(X + x0, y, w - 1, 1); }
    if (i > 0 && w > 3) { c.fillStyle = hi; c.fillRect(X + x0 + 1, y, Math.max(1, Math.floor(w / 3)), 1); }
  });
  // Coin edges: a dark seam every third pixel across the middle rows, so it reads as coins, not a lump.
  c.fillStyle = rim;
  for (let i = 1; i < h - 1; i++) { const [x0, w] = rows[i]; for (let x = x0 + 2 + (i % 2); x < x0 + w - 1; x += 3) c.fillRect(X + x, Y - 1 - i, 1, 1); }
  // A few loose coins at the foot of a bigger pile: a lit pixel over a rim pixel each.
  if (size > 0) {
    const loose = size === 2 ? [[-9, 0], [8, -1], [-8, -2]] : [[-7, 0], [6, 0]];
    for (const [dx, dy] of loose) {
      c.fillStyle = GOLD_OUTLINE; c.fillRect(X + dx - 1, Y + dy - 1, 3, 2);
      c.fillStyle = rim; c.fillRect(X + dx, Y + dy, 1, 1); c.fillStyle = hi; c.fillRect(X + dx, Y + dy - 1, 1, 1);
    }
  }
  // The glint: a white pixel and its four arms over the top coin.
  if (glint) {
    const gx = X + rows[h - 1][0] + 1, gy = Y - 1 - h;
    c.fillStyle = '#ffffff'; c.fillRect(gx, gy, 1, 1);
    c.globalAlpha = .8; c.fillStyle = hi;
    c.fillRect(gx - 1, gy, 1, 1); c.fillRect(gx + 1, gy, 1, 1); c.fillRect(gx, gy - 1, 1, 1); c.fillRect(gx, gy + 1, 1, 1);
    c.globalAlpha = 1;
  }
}
