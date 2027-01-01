import { COOP_ROOM_PROTOCOL, HEARTH_PORT_KEY, PARTY_PROTOCOL, SOCIAL_PROTOCOL, SocialRoom, roomName, type ReportReason, type RoomFriend, type RoomFriendRequest, type RoomWhisper, type RoomEmote, type RoomInvite, type RoomPartyKill, type RoomPartyNote, type RoomPlayer, type RoomProfile, type RoomSnapshot, type RoomWorldOmen } from './social/social-room';
import { CloudSaveService } from '../shared/cloud-save/cloud-save.service';
import { PartyShare, SHARE } from './social/party-share';
import { CoopRewards } from './social/coop-rules';
import type { CoopKill } from './td/td-coop';
import { compass as compassOf, bandOf } from './td/td-seek';
import { packLook } from './social/peer-look';
import {
  afterNextRender, Component, ComponentRef, ElementRef, HostListener, Injector, NgZone, OnDestroy, PLATFORM_ID, ViewChild,
  ViewContainerRef, inject,
} from '@angular/core';
import { Location, NgTemplateOutlet, isPlatformBrowser } from '@angular/common';
import { DomSanitizer, type SafeHtml } from '@angular/platform-browser';
import { PROLOGUE_ROWS, PROLOGUE_WALK_TILES, type PrologueStep, guideFor, prologueStep, prologueView, tipKey } from './td/td-prologue';
import { TD_PROLOGUE_I18N } from './td/td-prologue.i18n';
import { TD_UX_I18N } from './td/td-ux.i18n';
import { WORLD_I18N } from './world/world.i18n';
import { ROOM_HOST, WORLD_PROTOCOL, type WorldDrop, type WorldGroundMsg } from './social/world-protocol';
import type { Drop } from './td/td-mobs';
import { TradeHudComponent, type TradeCard } from './trade/trade-hud.component';
import { FitViewportDirective, type FitAnchor } from './fit-viewport.directive';
import { HudDragDirective, resetHudLayout } from './hud-drag.directive';
import { TdMapWindowComponent } from './td-map-window.component';
import type { TdMapSection } from './td/td-map';
import { activeCharacterKey } from '../shared/save/character-scope';
import { PlaySessionService } from '../shared/save/play-session.service';
import { HiddenStreamCap } from './social/hidden-cap';
import { ATTRIBUTES, pointsLeft, type Attribute, type KeeperSkillTree, type KeeperStats, type Vocation } from '../shared/keeper-look/keeper-look.model';
import { ATTR_STEP, GEAR_CAPS, defenseReduction, fightStats } from './td/td-skills';
import { keeperGear } from './td/keeper-kit';
import { auraEffect } from '../shared/loot/auras';
import type { ItemStats } from '../shared/rpg/item.model';
import { BLADE_SHARE, CLASS_SKILLS as TD_CLASS_SKILLS, CRIT_MULT, FIRE_SKILLS, MAX_MANA, MAX_RANK, SKILLS as TD_SKILLS, TIER_LEVELS, bookTrees, castRank, castVars, cooldownNow, dealsDamage, defaultAura, defaultBar, synergies, type SkillId, type TreeId } from './td/td-skills';
import { boughtRanks, clampTree, effectiveMarks, effectiveRanks } from './td/td-tree';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Subscription, distinctUntilChanged, map } from 'rxjs';
import { ActivityProgressionGateway } from '../shared/activity/activity-progression.gateway';
import { ACTIVITY_KEY, BASALT_SEAMWORKS_ID, CINDER_ORE_ID, EMBER_RESIDUE_ID, miningTierFor, type DisciplineProgress } from '../shared/activity/activity.model';
import { EconomyService } from '../shared/economy/economy.service';
import { InventoryService, type VaultRouted } from '../shared/rpg/inventory.service';
import { VAULT_STATION_I18N } from '../shared/vault/vault-station.i18n';
import { ECONOMY_STATE_KEY, GameStateGateway } from '../shared/save/game-state.gateway';
import { WhereaboutsService } from '../shared/save/whereabouts.service';
import { StorageHealthService } from '../shared/save/storage-health.service';
import { INVENTORY_ERA } from '../shared/rpg/inventory.model';
import { RESET_STAMP_KEY } from '../shared/save/save-reset';
import { artFor, bigSrc, glyphArt, portraitArt, REALM_ART, skillArt, standTurn, worldArtFor } from '../shared/art/art';
import { ItemGridComponent, type GridPick, type PieceLook } from '../shared/inventory-grid/item-grid.component';
import { ItemDragService, type DragHeld, type DropTarget } from '../shared/inventory-grid/item-drag.service';
import { DropTargetDirective } from '../shared/inventory-grid/drop-target.directive';
import { itemNameTone, pieceLookOf } from '../shared/inventory-grid/piece-look';
import { RUNEWORDS_I18N } from '../shared/enchanting/runewords.i18n';
import type { SocketDrop } from '../shared/enchanting/socketing.service';
import { footprintOf } from '../shared/rpg/item-footprint';
import type { GridView, Piece } from '../shared/rpg/inventory-grid';
import { onPage, PAGE_COLS } from '../shared/inventory-grid/grid-pages';
import type { NearbyContainer, NearbyItem } from './td/td-nearby';
import type { GridMigrationNote, GridMoveResult } from '../shared/rpg/inventory.service';
import { parseRecipeKey, recipeKey, recipeOfDef } from '../shared/spellstones/spellstones.model';
import { itemFromOffer } from './trade/trade-items';
import { SheetDragDirective } from './sheet-drag.directive';
import { HOME_FORGE, IN_WORLD_FOCUS, IN_WORLD_PANEL, IN_WORLD_STATION } from '../shared/in-world-panel';
import { areaOf, findStation, LootRarity, PanelId, REALM_TOWN_IDS, RealmTownId, StationDef, TOWN_LABELS, TOWNS, TownDef } from './world/world.model';
import { PANEL_REGISTRY, panelForRoute } from './world/panel-registry';
import { itemArt, itemWorldArt, isBasaltEdge, materialDisplay } from '../shared/rpg/material-catalog';
import { stackTakesCell } from '../shared/rpg/inventory-grid';
import { slotsForGroup } from '../shared/rpg/item-groups';
import { RUNE_TIER_ORDER, STRIKE_COST, runeById, tierOf } from '../shared/rune-forge/rune.model';
import { runeOfStack } from '../shared/rune-forge/rune-stack';
import { runeLines } from '../shared/enchanting/rune-lines';
import { definitionFor, itemFitsSlot, mintEquipment } from '../shared/rpg/item-definition';
import { IMPLICIT_BY_SLOT, affixRange, implicitOf, isAffixKey, isAffixSlot, type AffixSlot } from '../shared/rpg/item-affixes';
import { FAMILY_FAVOURED, OLD_ROLL_TWIN, statUse } from '../shared/rpg/item-calling';
import { qualityTagOf } from '../shared/rpg/item-quality';
import {
  CHARM_SLOT_IDS, EQUIPMENT_SLOTS, GameItem, ITEM_STAT_KEYS, ItemRarity, SLOT_BY_ID, SLOT_IDS, SlotId,
  formatItemMod, formatStatValue, gearXp, ITEM_STAT_IS_PERCENT, ITEM_STAT_LABELS, rarityLabel,
} from '../shared/rpg/item.model';
import { KeeperCombatStats, keeperCombatStats } from '../shared/rpg/keeper-combat';
import { KeeperStatSheetComponent } from '../shared/rpg/keeper-stat-sheet.component';
import { compareStats, StatDeltaRow } from '../shared/rpg/stat-delta';
import { HomesteadService, INCOME_RETIRED } from './homestead/homestead.service';
import { HomesteadColumnComponent } from './homestead/homestead-column.component';
import { HomeForgeService } from './homestead/home-forge.service';
import { homeStationOf } from './world/homestead';
import { PlayLobbyService } from './lobby/play-lobby.service';
import { createTopDownEngine, topDownGate, type TdMapPin, type TdMapView, type TopDownEngine } from './td/td-engine';
import { ELEMENTS, MAX_KEEPER_RESIST, type Element as DamageElement } from '../shared/loot/damage.model';
import { GOLD_FIND_CAP } from '../shared/economy/economy-curve';
import { BESTIARY_KEY, bestiaryEntries, discoveredCount, readKills, withKill, type BestiaryEntry } from './td/td-bestiary';
import { MOBS, mobCell, mobSheet } from './td/td-mobs';
import { bossUniqueById, relicTotals, type BossUnique, type RelicTotals } from '../shared/rpg/boss-uniques';
import { chestsHolding, setCounts, setOfPiece, setPieceById, setSigIds, tierWord } from '../shared/rpg/set-items';
import { relicSigOf, sigIds, uniqueById, type UniqueItem } from '../shared/rpg/unique-items';
import type { CorpseView, PileRow, SeekAnswer } from './engine/engine.model';
import { CORPSE_I18N } from './td/td-corpse.i18n';
import { ABILITIES_I18N } from './td/td-abilities.i18n';
import { abilitiesOf } from './td/td-abilities';
import { fixedAura } from './td/td-pack-aura';
import { GAME_MENU_I18N } from './world/game-menu.i18n';
import { HudBarComponent } from './hud-bar/hud-bar.component';
import { ControlsSheetComponent } from './keys/controls-sheet.component';
import { KeymapService } from '../shared/keys/keymap.service';
import { KEYS_I18N } from '../shared/keys/keys.i18n';
import type { EngineOptions } from './engine/engine.model';
import { SeamworksEngine, EngineInput, EngineState, HeldItem, InteractionTarget, KeeperLoadout, KillEvent, PlaceableId, PlaceEvent, ToolTiers, UseEvent, WorldActionEvent } from './engine/engine';
import { ChestGearRow, ChestMove, ChestRow, DelveChestService } from '../shared/delve/delve-chest.service';
import { isChestHolder } from '../shared/delve/delve-save.model';
import { PLACEABLES, WARDEN_FLAG } from './engine/terrain';
import { formatXp, miningLevelView } from '../shared/activity/mining-level';
import { CraftingService } from '../shared/crafting/crafting.service';
import { toolCard, toolCardLines, toolPower, toolTiers } from '../shared/skills/tools';
import { heldToolPieces, heldToolsKey, type HeldToolKind } from '../shared/skills/held-tool';
import { TOOLS_I18N } from '../shared/skills/tools.i18n';
import { CharacterHubService } from '../shared/character/character-hub.service';
import { STARTER_FAMILIES, starterInstanceId, starterToolId } from '../shared/skills/tool-items';
import { nextGrantId } from '../shared/rpg/inventory-ops';
import { SkillActionService } from '../shared/skills/skill-actions.service';
import { SKILLS, skillForDiscipline, skillLevel, skillView, skillXp } from '../shared/skills/skill.model';
import { keeperDeeds } from './world/keeper-lines';
import { DELVE_MISSIONS } from '../shared/npc/delve-missions.model';
import { huntingXpFor } from '../shared/skills/hunting';
import { keeperLevelView } from '../shared/skills/keeper-level';
import { KeeperLevelService, type KeeperLevelUp } from '../shared/skills/keeper-level.service';
import { MILESTONES, frameFor, keeperAttributePoints, nextMilestone, titlesEarned, type Milestone } from '../shared/skills/keeper-milestones';
import { skillPointsEarned } from '../shared/keeper-look/skill-points';
import { TranslationService } from '../translation.service';
import { LIFE_I18N } from './world/life.i18n';
import { DELVE_I18N } from './world/delve.i18n';
import { UNDERHEARTH_I18N } from './world/underhearth.i18n';
import { RIFT_I18N } from './world/rift.i18n';
import {
  attunedFlag, attuneCheck, DAWN_LENS, enteredFlag, GATE_ENTER_XP, GATE_SEEN_XP, ORRERY_KEY, realmOfArea, realmOfGateNode, RIFT_GATES, ROOTSEVER_BILLHOOK, seenFlag, VEIL_LANTERN,
} from '../shared/delve/rift-gates.model';
import { UMBRAL_DELVE } from './world/towns/umbral-delve';
import { VERDANT_DELVE } from './world/towns/verdant-delve';
import { LUMINOUS_DELVE } from './world/towns/luminous-delve';
import { CELESTIAL_DELVE } from './world/towns/celestial-delve';
import {
  FOUR_HAMMER_MARKS, FURNACE_FLAG, furnaceDayFlag, HAMMER_MARK_FLAGS, HAMMER_MARK_XP, SEAM_CART, THORNROOT_GRAPPLE, UNSEALED_FLAG, WAYSTONE_SHARD,
} from '../shared/delve/underhearth.model';
import { EMBER_DELVE } from './world/towns/infernal';
import { HEARTH_I18N } from './world/hearth.i18n';
import { WORLD_BOSSES_I18N } from './world/world-bosses.i18n';
import { WORLD_BOSSES, omenKey } from './world/world-bosses';
import { FIRST_GOALS_I18N } from './world/first-goals.i18n';
import { HUD_I18N } from './world/hud.i18n';
import { THUMB_I18N } from './thumb-hud/thumb.i18n';
import { ThumbHudComponent, type ThumbVerb } from './thumb-hud/thumb-hud.component';
import { ASHGUARD_I18N } from './td/td-ashguard.i18n';
import { LANTERN_I18N } from './td/td-lantern.i18n';
import { THORN_I18N } from './td/td-thorn.i18n';
import { ACCOUNT_I18N } from '../shared/account/account.i18n';
import { firstGoal, FirstGoalView, runeForgeHint } from './world/first-goals';
import { GLIM_I18N } from '../shared/glim/glim.i18n';
import { GlimService } from '../shared/glim/glim.service';
import { GlimVoice } from '../shared/glim/glim-voice';
import { GlimIconComponent } from '../shared/glim/glim-icon.component';
import { GlimTalkComponent } from '../shared/glim/glim-talk.component';
import { GlimChatComponent } from '../shared/glim/glim-chat.component';
import { GLIM_ALIVE_I18N } from '../shared/glim/glim-alive.i18n';
import { CompanionHost } from './companion-host';
import { PET_ACT, PET_ROLES, works } from '../shared/pets/pet-roles';
import type { TipContext } from '../shared/glim/glim-react';
import type { GlimMood } from '../shared/glim/glim-art';
import { GLIM_BOND_I18N } from '../shared/glim/glim-bond.i18n';
import {
  BACK_AFTER_MS, GLIM_RARE_KINDS, NOTICE_CELLS, SENSE_CELLS, WAY_FAR_CELLS,
  answersFor, coloured, hasAbility, momentsFrom, nextTalk, siteMoment, wayHome,
} from '../shared/glim/glim-bond';
import { npcById } from '../shared/npc/npc.model';
import { NpcQuestService } from '../shared/npc/npc-quest.service';
import { QuestService } from '../shared/quests/quest.service';
import { GlobalEggTriggersService } from '../shared/easter-eggs/global-egg-triggers.service';
import { CodexSecretsService } from '../codex/codex-secrets.service';
import { STORY_I18N } from '../shared/story/story.i18n';
import { StoryService } from '../shared/story/story.service';
import { STORY_CARD_PARAGRAPHS } from '../shared/story/story';
import type { StoryCardId, StorySceneId } from '../shared/story/story-save.model';
import { StorySceneComponent } from '../shared/story/story-scene.component';
import { DelveSaveService } from '../shared/delve/delve-save.service';
import { DelveLoreService } from '../shared/delve/delve-lore.service';
import { GatherSaveService } from '../shared/skills/gather-save.service';
import { INSCRIPTION_XP, inscriptionById } from '../shared/delve/delve-lore.model';
import { FIELD_NOTE_XP, fieldNoteFor } from '../shared/delve/field-notes.model';
/** Delving XP for a rift shrine's first touch (an inscription's worth: a find). */
const SHRINE_XP = 15;
import type { DiscoverEvent } from './engine/engine';
import { WORLD_ACTION_UNPAID } from './engine/engine.model';
// One World (docs/design/one-world.md), Phase 1: behind the per-device preview gate.
import { OneWorldFlag } from './one-world/one-world-flag';
import { EMBER_STONES, INFERNAL_WORLD_TOWN, ROAD_MAW_APPROACH_X } from './world/worlds/ember.world';
import { ONE_WORLD_I18N } from './world/one-world.i18n';
import { TRAVEL_MAP_I18N } from './world-travel/world-travel.i18n';
import type { TravelMapComponent } from './world-travel/travel-map.component';
import { headMark } from './world/routines';
import { TOWN_KEEPERS } from './world/life';
import { WaystoneService, type WaystoneHost, type WaystonePin } from '../shared/waystones/waystones.service';
import { revealSectors, travelRefusal } from '../shared/waystones/waystones.model';
import { WorldMigrationService } from '../shared/delve/delve-migration-v3';
import { worldHour } from '../shared/world/world-hour';
import type { StoneEvent } from './engine/engine.model';
import { restCueDue, settleDelveMine } from './delve-reward';
import { DelveMapView } from './delve-map-view';
import { FishingService, type PendingCatch } from '../shared/fishing/fishing.service';
import { GatheringService } from '../shared/gathering/gathering.service';
import { GATHER_I18N } from '../shared/gathering/gathering.i18n';
import { BURNT_FISH_ID, COPY_SEED_ID, KEYHOLE_RUBBING_ID, SCRAP_ID, TINDERBOX_ID, logById, mealById, mealOfRaw, worldFishById, type GatherAnswer, type GatherEvent, type MealDef } from '../shared/gathering/gathering.model';
import { MealBuffService } from '../shared/gathering/meal-buffs.service';
import { isWet, type WeatherNow, type WeatherShow, WEATHER_SHOW_KEY, WEATHER_SHOWS } from '../shared/weather/weather.model';
import type { RoomWorldWeather } from './social/social-room';
import { FISHING_I18N } from '../shared/fishing/fishing.i18n';
import { LineTensionComponent } from '../shared/fishing/line-tension.component';
import { reelDuration } from '../shared/fishing/fishing-reel';
import { catchById, CRATE_IDS, fishingPerks, LODGE_CHARMS } from '../shared/fishing/fishing.model';
import { QuickBeltService } from '../shared/belt/quick-belt.service';
import { beltUseOf, type QuickSlot } from '../shared/belt/quick-belt.model';
import { QUICK_ACTIONS } from '../shared/belt/quick-belt-slots';
import { InfusionService } from '../shared/enchanting/infusion.service';
import { DROWNED_LAMP_FLAG } from './world/towns/infernal';
import type { BucketEvent, BucketId, FishEvent, HandToolId } from './engine/engine';
import { HOTBAR_FIXED } from './engine/terrain';
import { MAP_MARKER_COLORS, POINTER_COLOR, type MapPinView, type MapSource } from './engine/delve-map';
import { BountyService } from '../shared/bounties/bounty.service';
import { TownTaskService, type TownTaskView } from '../shared/town-tasks/town-tasks.service';
import { SextonCountService, type SextonView } from '../shared/sexton/sexton-count.service';
import { SEXTON_I18N } from '../shared/sexton/sexton-count.i18n';
import { SEXTON_FACTS, SEXTON_GIVER, SEXTON_LEVEL, SEXTON_REWARD, sextonGold, type SextonEvent } from '../shared/sexton/sexton-count.model';
import { SextonJournalComponent } from '../shared/sexton/sexton-journal.component';
import { LORE_PAGES } from '../shared/lore/lore';
import { LORE_I18N } from '../shared/lore/lore.i18n';
import { SEAM_I18N } from './td/td-seam.i18n';
import { ZONES_I18N } from './td/td-zones.i18n';
import { zoneDanger } from './td/td-zones';
import { SkillBookComponent } from './spellbook/skill-book.component';
import { dailyResetAt, giverById, type TownTask } from '../shared/town-tasks/town-tasks.model';
import { TOWN_TASKS_I18N } from '../shared/town-tasks/town-tasks.i18n';
import { itemDefinitionById } from '../shared/rpg/item-definition';
import { itemRequirements, meetsRequirements, unmetRequirements, type KeeperStanding } from '../shared/rpg/item-requirements';
import { BOUNTIES_I18N } from '../shared/bounties/bounties.i18n';
import { HEIGHTS_I18N } from './world/heights.i18n';
import { HeightsService } from '../shared/heights/heights.service';
import type { HeightFindEvent } from './engine/engine.model';
import { COMPASS_ID, FRAGMENT_ID, bountyLine, stratumOfRow, type Bounty, type BountyEvent } from '../shared/bounties/bounty.model';
import { GLIM_MARK_COLOR, MAX_PINS, PIN_COLORS, PIN_ICONS, cleanPinName, newPinId, type MapPin, type PinIcon } from '../shared/delve/map-pins.model';
import { GLIM_MARKS, activeMark } from '../shared/glim/glim';
// The Mirror Slate (docs/handoff/mirror-slate.md): the HUD button, P, the busy rule, Lune's and Kael's counters.
import { SlateService } from '../shared/slate/slate.service';
import { PotionService, type BeltSlot } from '../shared/potions/potion.service';
import { potionById, potionEffect, type PotionDef } from '../shared/potions/potions.model';
// The world clock (docs/handoff/world-clock.md): the sky, the hour the world keeps, the eclipse and Sera Quill's ledger.
import { WorldClockService } from '../shared/world-clock/world-clock.service';
import { EclipseService } from '../shared/world-clock/eclipse.service';
import { WORLD_CLOCK_I18N } from '../shared/world-clock/world-clock.i18n';
import { DARK_I18N } from './td/td-dark.i18n';
import { ECLIPSE_GLASS_ID, ECLIPSE_SHRINE, REALM_HUNT } from '../shared/world-clock/eclipse.model';
import { clockText, worldSpan, type Sky, type SkyPhase } from '../shared/world-clock/world-clock.model';
import { eclipseWarning, skyVars, spellMult } from './td/td-phases';
import { weaponSwing, type HeldWeapon } from './td/td-melee';
import { TWO_HAND_MULT, handsOf, isTwoHanded } from '../shared/rpg/item-hands';
import { itemAffixFamily, itemBase } from '../shared/rpg/item-base';
import { SlateCounterComponent } from '../shared/slate/slate-counter.component';
import { SLATE_I18N } from '../shared/slate/slate.i18n';
// Make your Keeper (docs/handoff/make-your-keeper.md): the chosen look, worn gear as layers, the Glass of Becoming.
import { KeeperLookService } from '../shared/keeper-look/keeper-look.service';
import { KEEPER_LOOK_I18N } from '../shared/keeper-look/keeper-look.i18n';
import { lookKey, trimBar, type KeeperLook } from '../shared/keeper-look/keeper-look.model';
import { gearKey } from '../shared/keeper-look/keeper-gear';
import { wornGear } from '../shared/keeper-look/worn-gear';
import { packWorn } from '../shared/keeper-look/worn-looks';
import { KeeperPainter } from '../shared/keeper-look/keeper-paint';
import { FRONT_H, FRONT_W, drawWornFront, frontSheet } from '../shared/keeper-look/keeper-front';
import { KIT_HANDS, vocationLook } from '../shared/keeper-look/vocation-look';
import { WaygateScrollService } from '../shared/waygate/waygate-scroll.service';
import { WAYGATE_SCROLL_ID, WAYGATE_SCROLL_MEANING } from '../shared/waygate/waygate-scroll';
import { LevelUpService } from '../shared/activity/level-up.service';
import { npcPortrait } from '../shared/keeper-look/npc-portrait';
import { OnboardingService } from '../shared/onboarding/onboarding.service';
import { CROUPIER_STATIONS, KAEL_STATION, slateRefusal, type SlateTier } from '../shared/slate/slate.model';
import type { PanelEntry } from './world/panel-registry';
import { SoundService } from '../shared/sound/sound.service';
import { SoundSheetComponent } from '../shared/sound/sound-sheet.component';
import { FeedbackSheetComponent } from '../shared/feedback/feedback-sheet.component';
import { FEEDBACK_I18N } from '../shared/feedback/feedback.i18n';
// Loot & combat (docs/design/loot-and-combat.md): drops, auras, difficulty, the corpse run.
import { LootService } from '../shared/loot/loot.service';
import { LootSheetComponent } from '../shared/loot/loot-sheet.component';
import { LOOT_I18N } from '../shared/loot/loot.i18n';
import { HearthService, type FallSummary } from '../shared/hearth/hearth.service';
import { COLD_HEARTH_I18N } from '../shared/hearth/cold-hearth.i18n';
import { HEARTH_GRACE_LEVEL, payDebt } from '../shared/hearth/hearth-rules';
import { HEARTH_KEY } from '../shared/hearth/hearth-save.model';
import type { WorldCreditAsk, WorldCreditMsg } from './social/world-protocol';
import { HearthShrineComponent } from '../shared/hearth/hearth-shrine.component';
import { SpellstoneService } from '../shared/spellstones/spellstone.service';
import { SPELLSTONES_I18N } from '../shared/spellstones/spellstones.i18n';
import { BLANK_ID, parseStoneKey, soulCap, stoneIcon, stoneRecipe } from '../shared/spellstones/spellstones.model';
import { GraveGoodsService } from '../shared/grave-goods/grave-goods.service';
import { GRAVE_I18N } from '../shared/grave-goods/grave-goods.i18n';
import { GraveDeskComponent } from '../shared/grave-goods/grave-desk.component';
import { SailingBoardComponent } from './harbour/sailing-board.component';
import { WaystoneAtlasComponent, type AtlasStone } from './atlas/waystone-atlas.component';
import { REACH_I18N } from './td/td-reach.i18n';
import { WILDS_I18N } from './td/td-wilds.i18n';
import { MARCHES_I18N } from './td/td-marches.i18n';
import { LIGHT_XP } from '../shared/waystones/waystones.model';
import { ZONES as TD_ZONES } from './td/td-zones';
import { CONTINENTS } from './td/td-levels';
import { VoyageComponent } from './harbour/voyage.component';
import { pierById, pierOfMaster, type BoardRow } from './td/td-harbour';
import { CURSES, WHISPERS, WHISPER_COST, isCurseId, isWhisperId, nextWhisperAt, whisperStage, type CurseId, type WhisperId } from '../shared/grave-goods/grave-goods.model';
import { installStonesHook } from '../shared/grave-goods/stones-test-hook';
import { RUNE_LEVEL, RUNG_LEVEL, lootEntry } from '../shared/loot/drop-tables';
import { mfTowardUnique } from '../shared/loot/magic-find-curve';
import { DIFFICULTIES } from '../shared/loot/difficulty.model';
import { itemAuras } from '../shared/loot/aura-sources';
import { socketCountFor, socketStats } from '../shared/enchanting/socket.model';
import { effectiveStats, wornStats } from '../shared/enchanting/socket-words';
import { PetSheetComponent } from '../shared/pets/pet-sheet.component';
import { PetsService } from '../shared/pets/pets.service';
import { PETS_I18N } from '../shared/pets/pets.i18n';
// The Lost Cabinets (docs/handoff/lost-cabinets.md): the Slate's Scan pulsing while you walk, the cabinets in the world.
import { CabinetsService } from '../shared/cabinets/cabinets.service';
import { CABINETS_I18N } from '../shared/cabinets/cabinets.i18n';
import { LIVING_I18N } from './world/living-world.i18n';
import { CRITTERS, hermitOfNote, LIVING_NOTE_XP, MYSTERY_REWARD, type CritterId, type MysteryKind } from './engine/living-world';
import { CABINETS, PULSE, SCAN, eyeDirection, scanReading, warmthAt, type ScanReading, type Warmth } from '../shared/cabinets/cabinets.model';
import type { CabinetEvent, CabinetMark } from './engine/engine.model';
import { FLOOR, type MachineEvent, type MachineMark } from './engine/engine.model';
import { BUILT_REALM_MACHINES, machinePoint } from '../shared/cascade/realm-machines.model';
import { REALM_MACHINES_I18N } from '../shared/cascade/realm-machines.i18n';
import { PlayLedgerService } from '../shared/games/play-ledger.service';
import { PET_TUNING, followingPet, gatherBonus, isHatched, petDef, xpBonus, type PetDef } from '../shared/pets/pets.model';
import { eggPortrait, petPortrait } from '../shared/pets/pet-art';
import { SOUND_I18N } from '../shared/sound/sound.i18n';
import { onIsoSlow, optIso, setGraphics } from './td/td-artopt';
import { HD_CROPS, hdStill } from './td/td-hd-keeper';
import { WorldFeelBus, type CraftedFeel } from '../shared/sound/world-feel.bus';
import { materialOf, REALM_IDS, TOWN_GROUND, type RealmId } from '../shared/sound/sound-palette';
import { LevelUpAudioService } from '../shared/activity/level-up-audio.service';
import { ForgeAudioService } from '../shared/economy/forge-audio.service';
import { RarityAudioService } from '../shared/rarity/rarity-audio.service';
import type { EngineSfx } from './engine/engine';

/** Finds a player is paid once, ever (delve-save `claimed`). */
/**
 * Whether this viewer last left the Hearth chat open. A per-device convenience,
 * not progress: plain localStorage behind try/catch, never the save gateway.
 */
const HEARTH_OPEN_KEY = 'eclipse-hearth-open';
/**
 * The first moments of a visit only catch the story up with the save: beats
 * found here are filed without a word and their cards marked shown. Long enough
 * for every service to hydrate; far shorter than anything a player can do.
 */
const STORY_CATCH_UP_MS = 1500;
/** The one-time Rune Forge hint (world/first-goals.ts runeForgeHint) was followed or dismissed. A UI note, like the Hearth's. */
const RUNE_HINT_KEY = 'eclipse-rune-hint-seen';
/**
 * Once-per-player finds, and the mission each is for. Everything is tradable (owner 2026-10-27): a Keeper who gave one
 * away before handing it in finds it again (the rock answers while the mission is open and the find is not in hand).
 */
const ONCE_PER_PLAYER: ReadonlyMap<string, string> = new Map([['godforge-fragment', 'delve-fracture'], ['kaels-hammer', 'delve-kael-seam']]);

/** Where Delve swings are recorded in the activity ledger. */
const EMBER_DELVE_LOCATION = 'infernal/ember-delve';
import type { InventorySnapshot } from '../shared/rpg/inventory.service';

/**
 * What a held weapon lends the delve: any weapon cuts vines (blade I), and a
 * staff/wand-like one breaks wards (staff I). Pickaxe, axe and sickle have no
 * floor any more: every Keeper holds the real starter tools (ensureStarterTools).
 */
export function provisionalToolTiers(snapshot: Pick<InventorySnapshot, 'equipped'>): ToolTiers {
  const held = [snapshot.equipped['weapon'], snapshot.equipped['off-hand']].filter(item => item && !item.explorerId);
  const staff = held.some(item => /staff|wand|rod|scepter|sceptre/i.test(`${item!.definitionId} ${item!.name}`));
  const weapon = snapshot.equipped['weapon'];
  return { blade: weapon && !weapon.explorerId ? 1 : 0, staff: staff ? 1 : 0 };
}

/** Why a class kit keeps the off-hand shut (vocation-look KIT_HANDS), spelt out so the HUD key checks can read them. */
const HANDS_KIT_KEY: Readonly<Record<string, string>> = {
  thornstrider: 'play.hud.hands.kit.thornstrider', lanternwright: 'play.hud.hands.kit.lanternwright',
  warlock: 'play.hud.hands.kit.warlock', ashguard: 'play.hud.hands.kit.ashguard',
};
/** On <body> while the world is mounted. styles.css and cosmic-engine.js key the backdrop off it. */
const WORLD_ROUTE_CLASS = 'gf-world-route';
const SAVE_KEY = 'eclipse-seamworks-world-v1';
/**
 * Where the Keeper last stood and what the hunts have paid in coins, local to
 * this device: `{ town?: RealmTownId, coins?: number }`. The town is restored
 * on load (a `?at=` link still wins); `coins` is the satchel's running count
 * of coins picked up (each one was also credited to the Gold purse).
 */
const PLAY_KEY = 'eclipse-play-world-v1';
/** Mining XP for an ore drop walked over, the same as a Cinder vein swung open. */
const ORE_PICKUP_XP = 2;
const CRAFT_ID = 'seamworks-world:basalt-edge:v1';
const TUTORIAL_EMBER_ID = 'seamworks-opening:keeper-ember:v1';
const BELT: SlotId[] = ['weapon', 'off-hand', 'head', 'chest', 'hands', 'legs', 'feet', 'trinket'];

/** Sexton Wren's story talk (the Sexton's Count, shared/sexton): what he says, the step's task, the reward, the choice. */
interface StoryTalk {
  view: SextonView; say: string; task: string; reward: string; paid: boolean;
  /** The two ways the end can go, one line each. */
  notes: string[];
  /** Laying the cowl to rest needs it in hand. */
  restOk: boolean;
  thanks: 'kept' | 'rested' | null;
}
interface BagPick { kind: 'stack' | 'item' | 'slot'; ref: string; }
/** An empty well shows a faint picture of what goes there, never a word that spills out of its box. */
const ghostOf = (slot: string): string => glyphArt(`slot-${slot.replace(/\d$/, '')}`);
interface BagWell { id: SlotId; name: string; art: string; mark: string; label: string; filled: boolean; /** The faint picture an empty well shows. */ ghost: string; /** The worn item's rarity colour (the well's top pip). */ tone: string | null; /** The off-hand while a two-handed weapon is worn (item-hands.ts): greyed, nothing goes there. */ blocked?: boolean; /** A weapon's painting turned upright for its tall slot (art.ts standTurn), or null. */ turn?: number | null; }
/** A rarity's loot colour (the D2/D4 ladder, _cozy.css --cozy-loot-*): cells, cards and the hover card agree. */
const lootColor = (rarity: string): string => `var(--cozy-loot-${rarity}, var(--cozy-loot-common))`;

interface BagSlip {
  name: string; art: string; mark: string; kicker: string; note: string; stats: string[]; canWear: boolean; canStow: boolean;
  /** Rarity colour for the card's name and frame; null for materials. */
  tone?: string | null;
  /** A loose satchel item: a secondary "Send to Vault" makes room from anywhere. */
  canSend?: boolean;
  /** Why Equip is shut (an unmet requirement), or absent when it can be worn. */
  wearBlocked?: string;
  /** A Waygate Scroll: Read opens a town portal (shared/waygate). */
  canRead?: boolean;
  /** The gathering skills (shared/gathering): a meal eats, a log lights, a raw fish cooks at the fire in reach. */
  canEat?: boolean;
  canLight?: boolean;
  canCook?: boolean;
  /** A Spellstone (shared/spellstones): "Put on belt" slots its recipe on F; "Use" casts it now. Never "Equip". */
  stone?: { recipe: string; onBelt: boolean };
  /** A potion: "Put on belt" pins it to its key (Q health, R mana; a rejuvenation to Q). */
  potion?: { id: string; kind: 'health' | 'mana' };
  /** How many identical pieces the picked cell holds: "Send 7 to Vault" moves them all. */
  count?: number;
  /** Wearing it, against what that place holds now. Empty for worn items and materials. */
  compare: StatDeltaRow[];
  /** "Against Basalt Edge" / "Against an empty Head". */
  compareLabel: string;
  /** The hover card's layout (owner 2026-10-20: the Top Heroes item cards, docs/design/refs/cozy/top-heroes-items.jpg). */
  tip?: ItemTip;
}
/** A set piece's card block: how many of the set are worn, each piece (greyed when not), each tier (lit when on). */
interface ItemSetTip {
  name: string; count: number; total: number;
  pieces: { id: string; name: string; worn: boolean; here: boolean }[];
  tiers: { word: string; n: number; text: string; on: boolean }[];
  found: string[];
}
/** What the hover card shows beyond name and kicker: the frame's rarity, the headline stat, the affixes, wells, worth. */
/** One stat line on the card: `dim` when the Keeper's calling cannot use it, `old` the old-roll note (item-calling.ts). */
interface TipLine { key: string; text: string; range: string; dim?: boolean; old?: string }

interface ItemTip {
  rarity: string;
  typeLine: string;
  rarityWord: string;
  /** The implicit (or the legacy headline stat); `range` is the `[min–max]` it could roll, '' for none. */
  head: TipLine | null;
  affixes: TipLine[];
  /**
   * Who the piece is for (§3.6, rpg/item-calling.ts FAMILY_FAVOURED): "Favoured by: Ashguard", or every calling; `mine`
   * when the Keeper's own calling is among them. `unused`: some line does nothing for the Keeper's calling (dimmed).
   */
  calling?: { text: string; mine: boolean; unused: boolean };
  /** Item level (where it dropped), or 0 for items minted before affixes. */
  itemLevel: number;
  /** Every grade ≥ 95% (perfect) or ≥ 99.9% (flawless) — item-quality qualityTagOf. */
  tag: 'perfect' | 'flawless' | null;
  /** Blue lines: auras the piece carries, or a material's use. */
  specials: string[];
  /** A set piece's block (rpg/set-items.ts): the set's name, its pieces and its tiers, and where the piece is found. */
  set?: ItemSetTip;
  /** A cursed grave-good's block (shared/grave-goods): its name, the gift, the price, and who lays it to rest. */
  curse?: { name: string; lines: string[]; rest: boolean; lore: string };
  /** A whispering item's block: the words woken so far, how awake, the cost, and whether it was silenced. */
  whisper?: { words: string; lines: string[]; silenced: boolean };
  sockets: (string | null)[];
  value: number;
  bound: boolean;
  tempered: number;
  /** "Requires Level 30", "Requires 15 Spirit" — `met` false paints the line red (item-requirements.ts). */
  reqs?: { text: string; met: boolean }[];
}

/** What the in-world panel is showing: a hosted page, the waystone's travel list, or a chest placed in the Delve. */
interface OpenPlace {
  kind: 'page' | 'waystone' | 'chest' | 'slate' | 'shrine' | 'sexton' | 'archivist' | 'journal'; stationId: string; title: string; kicker: string;
  chest?: { areaId: string; index: number };
  /** A place in the player's own Delve (a chest, a camp): no ?at= deep link. */
  own?: true;
}
/** The open chest: what is in it and what the satchel could put in. Rebuilt after every move. */
interface ChestView { rows: ChestRow[]; satchel: ChestRow[]; slots: number; gear: ChestGearRow[]; bagGear: ChestGearRow[]; gearSlots: number; gearUsed: number; note: string }
interface PlaceRow { id: string; name: string; blurb: string }
interface WaystoneRow { id: RealmTownId; realm: string; town: string; crest: string; available: boolean; current: boolean }

/** How long the place's content takes to fold away. Kept in step with `place-out` in the stylesheet. */
const PANEL_CLOSE_MS = 160;
/** How long a touched station stays highlighted, with its name card up. */
const TOUCH_TIP_MS = 1400;

interface LootToast { key: number; text: string; art?: string }
/** One slot of the Delve hotbar: a placeable and how many the satchel holds. */
interface HotbarSlot { id: PlaceableId | BucketId | HandToolId; name: string; art: string; count: number; key: string }
/** Hotbar slots past key 0, shown only while the satchel holds some: the obsidian block, the buckets, the grapple. */
const HOTBAR_EXTRA: readonly (PlaceableId | BucketId | HandToolId)[] = ['seam-bucket', 'seam-bucket-water', 'seam-bucket-lava', THORNROOT_GRAPPLE];
/** A Rift Anchor travel destination (or the Seamworks Waystone, `home`). */
interface AnchorRow { key: string; col: number; row: number; label: string; home?: boolean }
/** The reel in progress: what is on the line, and the Line Tension seed. */
interface ReelView { pending: PendingCatch; seed: number; widen: number; biome: string; liquid: 'water' | 'lava'; auto: boolean }

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** The pointer as a zero-size box (the hover card sits beside it). */
const pointAt = (ev: PointerEvent): FitAnchor => ({ left: ev.clientX, top: ev.clientY, right: ev.clientX, bottom: ev.clientY });
function titleCase(label: string): string {
  // Not after an apostrophe: "KAEL'S ANVIL" reads "Kael's Anvil", never "Kael'S".
  return label.toLowerCase().replace(/(^|[^\w'])(\w)/g, (_m, p: string, c: string) => p + c.toUpperCase());
}

function monogram(name: string): string {
  const parts = name.split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? '')).toUpperCase() || '·';
}

/** The tracked map pin, per device (a view choice, like the minimap's fold). */
const TRACK_KEY = 'eclipse-delve-track';


/** The stat sheet's resist rows (§6), one key each so the words stay translatable. */
const RESIST_TOTAL_KEY: Readonly<Record<DamageElement, string>> = {
  fire: 'play.td.total.res.fire', cold: 'play.td.total.res.cold', lightning: 'play.td.total.res.lightning', arcane: 'play.td.total.res.arcane',
};
/**
 * The held weapon as the Ashguard's swing reads it (td-melee weaponSwing): its Strike and Spell Damage as worn — the
 * socketed runes, a Socket Word and a grave-good's gift in — exactly what the weapon's card totals.
 */
/** A grave-good's number as its card writes it: "12%" on a percent stat (Spell Damage, Move Speed, All Resist …), else "12". */
function pctOf(key: keyof ItemStats, n: number): string { return `${n}${ITEM_STAT_IS_PERCENT[key] ? '%' : ''}`; }

function heldSwing(held: GameItem): HeldWeapon {
  const st = wornStats(held);
  // What it is (item-affixes §3.6): a melee weapon's own damage is the blade's, a bow's the arrow's, a staff's neither.
  const family = itemAffixFamily(held);
  const kind: HeldWeapon['kind'] = family === 'bow' ? 'bow' : family === 'caster' ? 'caster' : 'melee';
  // Two hands (item-hands.ts) land the basic attack harder (td-melee weaponSwing's mult).
  return { strikePower: st.strikePower, spellDamage: st.spellDamage, minDamage: st.minDamage, maxDamage: st.maxDamage, hands: handsOf(held) ?? 1, kind };
}

/** Where the fight stops a worn total (the item card says it): td-skills GEAR_CAPS, the resist cap, Gold Find's. */
const WORN_CAP: Partial<Record<keyof ItemStats, number>> = {
  ...GEAR_CAPS, goldFind: GOLD_FIND_CAP,
  fireResist: MAX_KEEPER_RESIST, coldResist: MAX_KEEPER_RESIST, lightningResist: MAX_KEEPER_RESIST, arcaneResist: MAX_KEEPER_RESIST, allResist: MAX_KEEPER_RESIST,
};

@Component({
  selector: 'app-side-scroller', standalone: true, imports: [RouterLink, NgTemplateOutlet, KeeperStatSheetComponent, HomesteadColumnComponent, LineTensionComponent, GlimIconComponent, SlateCounterComponent, GlimTalkComponent, GlimChatComponent, SoundSheetComponent, ControlsSheetComponent, HudBarComponent, FeedbackSheetComponent, LootSheetComponent, PetSheetComponent, StorySceneComponent, SheetDragDirective, HearthShrineComponent, GraveDeskComponent, SailingBoardComponent, WaystoneAtlasComponent, VoyageComponent, SextonJournalComponent, SkillBookComponent, FitViewportDirective, HudDragDirective, TdMapWindowComponent, TradeHudComponent, ItemGridComponent, DropTargetDirective, ThumbHudComponent],
  templateUrl: './side-scroller.component.html', styleUrls: ['./side-scroller.component.css', './side-scroller.component.b.css', './side-scroller.component.c.css', './side-scroller.component.ui.css', './side-scroller.component.thumb.css', './side-scroller.component.realms.css'],
})
export class SideScrollerComponent implements OnDestroy {
  @ViewChild('worldCanvas') canvas!: ElementRef<HTMLCanvasElement>;
  /** Trading and ground drops (Hearth protocol 6; play/trade). */
  @ViewChild(TradeHudComponent) tradeHud?: TradeHudComponent;
  /**
   * Where a place's page is created. Deliberately NOT inside an @if: a
   * ViewChild in control flow is intermittently unresolved for lazily created
   * components, so the shell is always rendered (hidden when closed) and this
   * resolves statically, before any panel can open.
   */
  @ViewChild('panelHost', { read: ViewContainerRef, static: true }) panelHost!: ViewContainerRef;
  @ViewChild('placePanel', { static: true }) placePanel!: ElementRef<HTMLElement>;
  /** The station name card that follows the pointer. Written directly, outside change detection. */
  @ViewChild('stationTip', { static: true }) stationTip!: ElementRef<HTMLElement>;
  private readonly router = inject(Router);
  private readonly location = inject(Location);
  private readonly route = inject(ActivatedRoute);
  private readonly injector = inject(Injector);
  /** Pages built in the panel see IN_WORLD_PANEL and drop their full-page backdrop and hero. */
  private readonly panelInjector = Injector.create({ providers: [{ provide: IN_WORLD_PANEL, useValue: true }], parent: this.injector });
  /** A camp's bench: the same Crafting Bench, opened on what can be made now. */
  private readonly campInjector = Injector.create({
    providers: [{ provide: IN_WORLD_PANEL, useValue: true }, { provide: IN_WORLD_FOCUS, useValue: 'ready' }], parent: this.injector,
  });
  /** Your Anvil / Your Enchanting Circle in the Homestead: the same benches, with the station's tier (HOME_FORGE). */
  private readonly homeForge = inject(HomeForgeService);
  private readonly homeInjector = Injector.create({
    providers: [{ provide: IN_WORLD_PANEL, useValue: true }, { provide: HOME_FORGE, useValue: this.homeForge.context }], parent: this.injector,
  });
  /** True while the Keeper stands at the Delve shaft and has a camp below. */
  campReady = false;
  private panelRef: ComponentRef<unknown> | null = null;
  /** Bumped on every open/close so a slow lazy import never lands in a newer (or closed) panel. */
  private panelSeq = 0;
  private atSub?: Subscription;
  /** A `?at=` that arrived before the engine existed. Applied once it mounts. */
  private pendingAt: string | null = null;
  private unbindPointer: (() => void) | null = null;
  town: TownDef = OneWorldFlag.on ? INFERNAL_WORLD_TOWN : TOWNS.infernal!;
  panel: OpenPlace | null = null;
  panelLoading = false;
  panelError = '';
  /** True for the moment the place's content folds away before the panel hides. */
  closing = false;
  private closeTimer?: ReturnType<typeof setTimeout>;
  /**
   * The control that opened the place, when it was opened from the keyboard
   * (a focus-visible button outside the canvas). Focus returns there on close
   * if it is still on screen; otherwise, and for clicks/E, to the canvas.
   */
  private panelOpener: HTMLElement | null = null;
  placesOpen = false;
  /** The Bestiary window (top-down only): opened from the Map's menu row or with B. */
  bestiaryOpen = false;
  bestiary: { entries: (BestiaryEntry & { lit: string; dark: string; shownHaunts: { where: string; band: readonly [number, number] | null }[]; moreHaunts: number })[]; found: number } | null = null;
  /**
   * A town task giver spoken to (top-down; shared/town-tasks): who they are, what they ask now (or the thanks for what
   * was just handed in), and whether they keep a stall (its "Trade" button opens it as before).
   */
  taskTalk: { giver: string; name: string; view: TownTaskView | null; stall: StationDef | null; thanks: { task: TownTask; reward: string } | null; story?: StoryTalk | null } | null = null;
  /** The tasks under way, for the goal scroll's Tasks rows (re-read on the HUD tick). */
  taskRows: readonly { id: string; title: string; need: string; have: number; n: number; ready: boolean; giver: string; story?: boolean }[] = [];
  /** The Sexton's Count's level, shown on Wren's talk window (never gated). */
  readonly sextonLevel = SEXTON_LEVEL;
  /** "+2 Pyrite Dust" chips over the satchel. Decorative; the objective line announces pickups. */
  lootToasts: LootToast[] = [];
  private toastKey = 0;
  // ── World feel (docs/handoff/world-feel.md): the sound, the Satchel's pulse, the craft's flight ──
  private readonly sound = inject(SoundService);
  /** Every hotkey is read through here (shared/keys): a key the player rebinds works everywhere at once. */
  readonly keymap = inject(KeymapService);
  /** The signed-in account (the Hearth's identity, protocol 4: friends, blocks that last). */
  private readonly cloud = inject(CloudSaveService);
  private readonly session = inject(PlaySessionService);
  private readonly feel = inject(WorldFeelBus);
  private readonly levelAudio = inject(LevelUpAudioService);
  private readonly forgeAudio = inject(ForgeAudioService);
  private readonly rarityAudio = inject(RarityAudioService);
  private releaseSound: (() => void) | null = null;
  private feelSub?: Subscription;
  private soundSub?: Subscription;
  /** Menu → Sound is open. */
  soundOpen = false;
  /** Menu → Controls & keys (shared/keys): every action with its key, click to rebind. */
  controlsOpen = false;
  /** Name plates over Keepers (the Plates key). */
  platesOn = true;
  /** Menu → Send feedback (shared/feedback). */
  feedbackOpen = false;
  /** The Game Menu (Esc, or the Menu button): the Keeper's own things and the settings. */
  gameMenuOpen = false;
  /** Menu → Loot & Combat (shared/loot/loot-sheet.component.ts). */
  lootOpen = false;
  /** The Satchel's pet well, opened (shared/pets/pet-sheet.component.ts). */
  petsOpen = false;
  /** "Crafted X — in your Satchel" with its Open, after a craft; null when none. */
  craftToast: { key: number; name: string } | null = null;
  private craftToastTimer?: ReturnType<typeof setTimeout>;
  /** A craft landed in the Satchel while a panel covered it: it pulses when the panel closes. */
  private pulseOnClose = false;
  /** Things that reached the Satchel (the clasp's data-pulse, for tests). */
  satchelPulses = 0;
  /** Pickups in a quick run climb in pitch (a little scale). */
  private pickupRun = { n: 0, at: 0 };
  /** When the Delve last said "+0 XP, the seam is catching its breath" (delve-reward.ts). */
  private restCueAt: number | null = null;
  private loadoutKey = '';
  private tipStation: string | null = null;
  private tipTimer?: ReturnType<typeof setTimeout>;
  private readonly host = inject(ElementRef<HTMLElement>);
  readonly inventory = inject(InventoryService);
  /** The Homestead's canvas view and its data (homestead/homestead.service.ts). */
  private readonly homestead = inject(HomesteadService);
  private readonly activity = inject(ActivityProgressionGateway);
  /** The crafting bench's own ladder XP counts toward Smithing on the Skills page (skill.model skillXp). */
  private readonly crafting = inject(CraftingService);
  private readonly hub = inject(CharacterHubService);
  private readonly skillActions = inject(SkillActionService);
  private readonly store = inject(GameStateGateway);
  /** The character's place in the cloud (throttled; whereabouts.service.ts). */
  private readonly whereabouts = inject(WhereaboutsService);
  private readonly lobby = inject(PlayLobbyService);
  private readonly economy = inject(EconomyService);
  /** Loot & combat: drops, the aura, the difficulty, the corpse run (shared/loot). */
  private readonly loot = inject(LootService);
  /** The Cold Hearth (shared/hearth): hearths lit, the Ember debt, the blessings. Top-down only. */
  private readonly hearth = inject(HearthService);
  /** The card after a fall: where the Keeper woke and what the fall cost. Fades by itself. */
  wakeCard: { town: string; hearth: boolean; fall: FallSummary } | null = null;
  private wakeTimer: ReturnType<typeof setTimeout> | undefined;
  private lastFall: FallSummary | null = null;
  private hearthSub?: Subscription;
  private unStonesHook: () => void = () => undefined;
  /** Kills whose XP already paid the debt this session (a replayed kill never pays twice). */
  private readonly debtKills = new Set<string>();
  private rulesKey = '';
  /** Gold the last fall left behind (the fall card says it). */
  fallGold = 0;
  /** Coins picked up across sessions (PLAY_KEY), shown in the satchel. */
  coinsKept = 0;
  /** Drops already credited this page (the engine reports an accepted drop once; this makes sure). */
  private readonly creditedDrops = new Set<string>();
  /**
   * Protocol 10 (play/world/room-credit.ts): the room pays this Keeper's Hunting XP and hunt Gold. The screen asks for
   * its own number under the room's id (a kill's, a pile's) and shows it at once; the room's commit lands in the save
   * and is pulled back in. Asks go in small batches.
   */
  private creditAsks: WorldCreditAsk[] = [];
  private creditTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly roomPaid = { asked: 0, batches: 0, xp: 0, gold: 0, refused: 0 };
  /**
   * What the room owes this Keeper and has not committed yet (it pays in batches, ~20 s apart): shown at once in the
   * purse and the level bar, dropped when the commit is pulled back into the save.
   */
  private readonly roomPending = new Map<string, { xp: number; gold: number }>();
  private pendingSum(k: 'xp' | 'gold'): number { let n = 0; for (const v of this.roomPending.values()) n += v[k]; return n; }
  /** The player's own Delve (seed + dug cells) and the inscriptions they have read. */
  private readonly delve = inject(DelveSaveService);
  private readonly delveLore = inject(DelveLoreService);
  private readonly chests = inject(DelveChestService);
  /** When each hunting-ground gathering node was last harvested (regrowth survives a reload). */
  private readonly gatherSave = inject(GatherSaveService);
  /** Fishing: the catch, the Catalogue, the Lodge's ledger. */
  private readonly fishing = inject(FishingService);
  /** The gathering skills' writes (shared/gathering): each step of a loop the world runs (td-engine onGather). */
  private readonly gathering = inject(GatheringService);
  /** A meal's lasting good (S8): the Cold Miner's Pasty's Mining XP. */
  private readonly mealBuffs = inject(MealBuffService);
  /** Odette Pryor's board (S8), read: its one line on a parchment card, until closed or 12 s. */
  boardCard: { line: string } | null = null;
  private boardTimer: ReturnType<typeof setTimeout> | undefined;
  /** Glim's first-strike warning (world-acts §3.6): once a session. */
  private strikeSaid = false;
  /** The room's weather roll (it owns the sky while a Keeper is in its world), with when it was heard. */
  private roomWeather: (RoomWorldWeather & { at: number }) | null = null;
  /** Weather v1 now (the HUD's pip), read from the engine once a second. */
  weatherNow: WeatherNow | null = null;
  private rainSaid = false;
  private readonly infusions = inject(InfusionService);
  /** The Line Tension reel while a fish is on the line; null otherwise. */
  reel: ReelView | null = null;
  private fishKey = '';
  private rodAsked = 0;
  /** The chest panel's contents while one is open. */
  chestView: ChestView | null = null;
  private delveSub?: Subscription;
  private gatherSub?: Subscription;
  private homeSub?: Subscription;
  private routedSub?: Subscription;
  /** The routing burst being summed: "+12 more sent to the Vault" (inventory spec §5.3). */
  private routedBurst = { first: '', more: 0, until: 0 };
  /** At least one Homestead building owned: the first goal is met. */
  private boughtBuilding = false;
  /** The first-session goal line (world/first-goals.ts); null once all four are done. */
  guide: FirstGoalView | null = null;
  /** The quest scroll's checklist rows (top-down HUD), in goal order. */
  get questRows(): readonly { n: number; key: string }[] { return this.topDown ? PROLOGUE_ROWS : this.sideQuestRows; }
  /**
   * The top-down prologue (td/td-prologue.ts): the step now, where the walk step started (it counts a few tiles of
   * walking), the step Glim last introduced (its tip is said once a session per step), and the prologue being over.
   */
  private proStep: PrologueStep | null = null;
  private proWalkFrom: { x: number; y: number } | null = null;
  private proTipped: PrologueStep | null = null;
  private proWasOn = false;
  /** Phones read the touch words (drag, tap); a pointer reads the keys. */
  private touchMq: MediaQueryList | null | undefined;
  /** Key caps on the quest scroll and the dock: a computer only (a phone reads the tap words). */
  get keyCaps(): boolean { return this.topDown && !this.touchUi; }
  /**
   * The desktop bottom bar (play/hud-bar) stands on a keyboard-and-mouse screen wider than a phone's: the same width the
   * stylesheet uses to fold the HUD into its phone layout (900px; a sideways phone is short). Narrow windows keep the
   * touch pieces, so nothing is crammed.
   */
  get hudBar(): boolean {
    if (!this.keyCaps) return false;
    if (this.barMq === undefined) this.barMq = this.browser && typeof matchMedia === 'function' ? matchMedia('(min-width: 901px) and (min-height: 501px)') : null;
    return !!this.barMq?.matches;
  }
  private barMq?: MediaQueryList | null;
  // ── The portrait phone's thumb-zone HUD (play/thumb-hud; docs/design/ui-pass-3.md §A.2) ──
  private thumbMq?: MediaQueryList | null;
  /** A portrait phone (900 px wide or less, taller than wide) in the top-down world: the thumb-zone HUD stands. */
  get thumb(): boolean {
    if (!this.topDown || this.hudBar) return false;
    if (this.thumbMq === undefined) this.thumbMq = this.browser && typeof matchMedia === 'function' ? matchMedia('(max-width: 900px) and (orientation: portrait)') : null;
    return !!this.thumbMq?.matches;
  }
  private thumbLandMq?: MediaQueryList | null;
  /**
   * A sideways phone (844×390, 932×430) in the top-down world: the thumb HUD's mirror (ui-pass-3 §1c, Wave B). The
   * same pieces as portrait at the compact size, laid out for a short screen: the arc bottom-right, the belt a row
   * bottom-left with the bag row above it, the ticker along the top. The satchel keeps its sideways layout.
   */
  get thumbLand(): boolean {
    if (!this.topDown || this.hudBar) return false;
    if (this.thumbLandMq === undefined) this.thumbLandMq = this.browser && typeof matchMedia === 'function'
      ? matchMedia('(orientation: landscape) and (max-height: 500px) and (max-width: 1000px), (orientation: landscape) and (max-height: 500px) and (hover: none) and (pointer: coarse)') : null;
    return !!this.thumbLandMq?.matches;
  }
  /** The thumb-zone HUD stands: a portrait phone, or a sideways one. */
  get thumbHud(): boolean { return this.thumb || this.thumbLand; }
  /** The compact size class: W < 380 or H < 700 (360×640, 375×667, and every sideways phone). */
  get thumbCompact(): boolean { return this.browser && (window.innerWidth < 380 || window.innerHeight < 700); }
  /** The Chat sheet, opened from the ticker or ☰ More (a portrait phone has no chat box on the world). */
  thumbChat = false;
  openThumbChat(): void { this.thumbChat = true; this.chatHidden = false; this.chatLastAt = Date.now(); if (this.chatTab === 'public') this.chatUnread = 0; }
  closeThumbChat(): void { this.thumbChat = false; }
  thumbSfx(k: 'tap' | 'open'): void { this.sound.sfx(k); }
  /** The goal chip, expanded into its parchment card (for 8 s at most, or until tapped away). */
  goalOpen = false;
  private goalTimer?: ReturnType<typeof setTimeout>;
  toggleGoal(ev: Event): void {
    if (!this.thumbHud) return;
    // A press on a real control inside the card (▸, Skip, Glim) does its own thing.
    if ((ev.target as Element | null)?.closest?.('button, [role="button"]')) return;
    this.goalOpen = !this.goalOpen;
    clearTimeout(this.goalTimer);
    if (this.goalOpen) this.goalTimer = setTimeout(() => this.zone.run(() => { this.goalOpen = false; }), 8000);
  }
  /** What the hand reaches for with no hostile near (the disc's verb), or null when nothing is in reach. */
  /** Open the satchel on its Nearby tab (the disc's Loot, a corpse tapped on a portrait phone). */
  openNearby(): void {
    if (!this.bagOpen) this.toggleBag();
    this.setBagTab('nearby');
  }
  get thumbArmedVerb(): ThumbVerb | null {
    // A corpse with loot in reach is the hand's first verb (the disc's Loot opens Nearby on it).
    const hand = (this.engine as unknown as { handVerb?: () => 'loot' | 'take' | null } | undefined)?.handVerb?.() ?? null;
    if (hand === 'loot') return 'loot';
    const s = this.state, n = s?.nearby;
    if (n) {
      // S11: the Walking Tree waiting for its blow.
      if (n === 'td-walker') return 'strike';
      // S11 part 2: the Bell Under the Water asks only that the Keeper keep still (no disc verb).
      if (n === 'td-underbell') return hand;
      if (n.startsWith('giver-') || s.nearbyKind === 'quest') return 'talk';
      if (n === 'inscription' || (n === 'height' && s.height?.kind === 'carving')) return 'read';
      if (s.nearbyKind === 'panel' || s.nearbyKind === 'waystone' || s.nearbyKind === 'passage' || n === 'delve' || n === 'passage' || n.startsWith('shrine:')) return 'enter';
      return 'use';
    }
    if (this.fishPrompt) return 'use';
    return hand;
  }
  /** The disc: Attack while a hostile is near (or nothing else is in reach), else the verb in reach. */
  get thumbVerb(): ThumbVerb {
    if ((this.engine as unknown as { hostileNear?: () => boolean } | undefined)?.hostileNear?.()) return 'attack';
    return this.thumbArmedVerb ?? 'attack';
  }
  /** The Skill Book has something new (a skill point to spend). */
  get thumbBookNews(): boolean { return false; }
  /** The Character sheet has attribute points to spend. */
  get thumbSheetNews(): boolean { try { return this.topDown && this.sheet.left > 0; } catch { return false; } }
  /** The keys each prologue row asks for (owner's player notes 2026-10-21: "show the shortcut letters"). */
  readonly proKeys: Readonly<Record<string, readonly string[]>> = {
    'play.pro.title.walk': ['W', 'A', 'S', 'D'], 'play.pro.title.hearth': ['E'], 'play.pro.title.fight': ['1'],
    'play.pro.title.book': ['K'], 'play.pro.title.bag': ['I'], 'play.pro.title.story': ['E'],
  };
  /**
   * The party frames sit under the Keeper's plate and the pet chip, never over them (owner's player notes 2026-10-21):
   * the plate grows (a title, the Ember debt, a foe's bar), so its foot is measured (offsetTop/Height: a dragged plate's
   * translate does not move the frames) and handed to the CSS as --party-top. Only while a party is up.
   */
  private partyTopPx = -1;
  private tickPartyTop(): void {
    if (!this.browser || !this.topDown || !this.social.party) { this.partyTopPx = -1; return; }
    const host = this.host.nativeElement as HTMLElement;
    const stage = host.querySelector<HTMLElement>('.stage');
    if (!stage) return;
    let foot = 0;
    for (const el of Array.from(host.querySelectorAll<HTMLElement>('.stage .vitals, .stage .td-pet'))) {
      if (el.offsetParent !== stage || !el.offsetHeight) continue;
      foot = Math.max(foot, el.offsetTop + el.offsetHeight);
    }
    const top = foot ? foot + 12 : -1;
    if (top === this.partyTopPx) return;
    this.partyTopPx = top;
    if (top > 0) stage.style.setProperty('--party-top', `${top}px`); else stage.style.removeProperty('--party-top');
  }
  /** Settings → Reset HUD layout: every dragged piece goes home (hud-drag.directive). */
  resetHud(): void { resetHudLayout(); this.message = this.t('ux.hud.resetDone'); this.sound.sfx('tap'); }
  /** The HUD's keys, under the prologue's list. */
  get hudKeys(): readonly { k: string; key: string }[] {
    const k = (action: string) => this.keymap.cap(action) || '·';
    return [
      { k: k('bag'), key: 'ux.keys.satchel' }, { k: k('spellbook'), key: 'ux.keys.spells' }, { k: k('sheet'), key: 'ux.keys.character' }, { k: k('map'), key: 'ux.keys.map' },
      { k: k('interact'), key: 'ux.keys.interact' }, { k: `${k('skill1')}-${k('skill8')}`, key: 'ux.keys.skills' }, { k: 'Esc', key: 'ux.keys.close' },
    ];
  }
  private get touchUi(): boolean {
    if (this.touchMq === undefined) this.touchMq = this.browser && typeof matchMedia === 'function' ? matchMedia('(hover: none) and (pointer: coarse)') : null;
    return !!this.touchMq?.matches;
  }
  private readonly sideQuestRows = [
    { n: 1, key: 'play.goal.title.buy' }, { n: 2, key: 'play.goal.title.craft' },
    { n: 3, key: 'play.goal.title.hunt' }, { n: 4, key: 'play.goal.title.delve' },
  ];
  /**
   * Glim, the Margin-Light (shared/glim): the companion who voices the goal
   * line, opens the hint ladder when asked and is the Delve's lantern. Its
   * memory goes through the save gateway (GlimService); this is its one line on
   * screen. `glimAt` mirrors the engine's sprite for the e2e (data-glim-*).
   */
  readonly glimNpc = npcById('glim');
  readonly glimVoice = new GlimVoice(inject(GlimService));
  glimAt: { x: number; targetX: number | null; arrived: boolean; dimmed: boolean; bright: boolean; mood: string; trail: number | null; lamp: number } | null = null;
  /**
   * The Keeper's story (shared/story): beats are read off the save each HUD
   * tick; a beat reached live speaks through Glim's line, and an act boundary
   * raises its story card. The first moments of a visit only catch up
   * (STORY_CATCH_UP_MS), so a loaded save is never walked back through it.
   */
  private readonly story = inject(StoryService);
  private readonly quests = inject(NpcQuestService);
  /** The quest board's visit ledger: panels and realm towns count as the halls they replaced. */
  private readonly questBoard = inject(QuestService);
  /** The same visit, for the speed-demon egg and the Codex's route secrets (both keyed on old URLs). */
  private readonly hallEggs = inject(GlobalEggTriggersService);
  private readonly secrets = inject(CodexSecretsService);
  private readonly openedAt = Date.now();
  /** The act-boundary card on screen, or null. */
  storyCard: { id: StoryCardId; paragraphs: string[] } | null = null;
  /**
   * An Act II scene on screen (shared/story/story-scene.component.ts), or null.
   * A scene whose beat is reached live opens as soon as the Keeper is free; of
   * the scenes a loaded save already owes (reached on another visit or device),
   * one opens per visit and the rest wait in the Story tab, so nobody comes
   * back to a queue of cards.
   */
  storyScene: StorySceneId | null = null;
  private readonly scenesLive = new Set<StorySceneId>();
  private sceneOwedShown = false;
  /** The Homestead's Gold list is unfolded: on phones it takes the HUD plates' place. */
  columnOpen = false;
  private readonly zone = inject(NgZone);
  private readonly i18n = inject(TranslationService);
  /** A translated string (EN / ES). The hotbar, the gathering prompt and the Hunting toast use it. */
  t(key: string, vars?: Record<string, string | number>): string { return this.i18n.translate(key, vars); }
  readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  // ── One World (docs/design/one-world.md), Phase 1: the preview gate ──
  /** This device previews One World: the Seamworks stands on the Ember Delve's surface (OneWorldFlag). */
  readonly oneWorld = this.browser && OneWorldFlag.on;
  /** Top-down (docs/design/top-down.md): set when the Seamworks square runs on the top-down engine; its walking is the drag joystick. */
  topDown = false;
  private readonly waystones = inject(WaystoneService);
  private readonly worldMigration = inject(WorldMigrationService);
  /** Last resume point taken (ms), and whether a saved one was used on this mount. */
  private resumeAt = Date.now();
  private resumed = false;
  /** The world clock's hour handed to the engine (the HUD tick), and the keepers' head marks' signature. */
  hour = 12;
  private marksKey = '';
  /** The first dark stone's line has been said (Glim, once per session). */
  private toldStone = false;
  /** The realm towns' worlds (the trunk line's stones are `<world>:town`). */
  private static readonly WORLD_OF_TOWN: Readonly<Record<RealmTownId, string>> = { infernal: 'ember', umbral: 'ink', verdant: 'root', luminous: 'prism', celestial: 'orrery' };
  /** A realm town by id: under One World the Infernal town is the Ember world's settlement. */
  private townFor(id: RealmTownId): TownDef | undefined { return id === 'infernal' && this.oneWorld ? INFERNAL_WORLD_TOWN : TOWNS[id]; }
  private engine?: SeamworksEngine;
  private boundCanvas: HTMLCanvasElement | null = null;
  private room?: SocialRoom;
  social: RoomSnapshot = { status: 'Solo — join the hearth to meet other Keepers.', connected: false, players: [], messages: [], id: '' };
  joining = false;
  sending = false;
  /**
   * The chat box (owner 2026-10-20: "chat like OSRS, a little box left side, and vanishes if needed"): a Game tab (this
   * device's own lines — loot, XP, the engine's words; no server) and a Chat tab (the Hearth room).
   */
  chatTab: 'game' | 'public' | 'party' = 'game';
  chatHidden = false;
  /** Room lines from other Keepers that landed while the Chat tab was not in view (none while chat is ignored). */
  chatUnread = 0;
  private readonly seenMessages = new Set<string>();
  /** Menu → Settings → Chat: 'on' keeps the Keeper in the Hearth room; 'ignore' never joins. */
  chatSetting: 'on' | 'ignore' = 'on';
  private hearthWired = false;
  private unbindHearth?: () => void;
  // ── Parties (protocol 3; docs/design/online.md Phase 2) ──
  /** Party lines that landed while the Party tab was not in view. */
  partyUnread = 0;
  private readonly seenPartyLines = new Set<string>();
  /** Shared XP: each kill a party member announces is checked here, on this device, and paid through hunted(). */
  private readonly partyShare = new PartyShare(id => MOBS[id] ? { level: MOBS[id].level, hp: MOBS[id].hp } : null);
  /** Shared creatures (protocol 4): each host kill pays this Keeper once, in full or as the share (coop-rules.ts). */
  private readonly coopRewards = new CoopRewards();
  /** What shared kills have paid here (the canvas's data-coop-paid, for the e2e). */
  private readonly coopPaid = { full: 0, share: 0 };
  /** Invites already given their lapse timer. */
  private readonly inviteTimers = new Map<string, ReturnType<typeof setTimeout>>();
  /** A party verb in flight (the buttons wait on it). */
  partyBusy = false;
  /** Another Keeper's card (tapped in the world): name, class, level and Wave. */
  peerCard: { id: string; name: string; vocation: string; level: number } | null = null;
  /** A corpse opened in the world (E, or a tap): its loot to take (td-corpse.ts). */
  corpseView: CorpseView | null = null;
  // ── The social graph (protocol 4; docs/design/online.md Phase 3) ──
  /** Menu → Friends: friends (online, where), requests, the block list. */
  friendsOpen = false;
  /** The peer card's report step: the reasons, one tap each. */
  reportOpen = false;
  readonly reportReasons: readonly ReportReason[] = ['spam', 'abuse', 'cheating', 'name', 'other'];
  /** Muted Keepers (this device, this session): their lines are not shown. Blocking is the lasting, server-side one. */
  readonly muted = new Set<string>();
  /** A verb in flight (the social buttons wait on it). */
  socialBusy = false;
  private readonly requestTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private barredSaid = false;
  private lastWaveAt = 0;
  /** When a line last landed (ms): the box fades when quiet, wakes on a new line or a hover. */
  chatLastAt = 0;
  gameLog: { key: number; at: number; text: string }[] = [];
  private gameKey = 0;
  private lastLogged = '';
  private logGame(text: string): void {
    const t = text.trim();
    if (!t) return;
    this.gameLog = [...this.gameLog, { key: ++this.gameKey, at: Date.now(), text: t }].slice(-60);
    this.chatLastAt = Date.now();
  }
  get chatQuiet(): boolean { return Date.now() - this.chatLastAt > 9000; }
  /** Opening the Chat tab joins the room under the Keeper's own name (a guest name; nothing else leaves the device). */
  async openPublicChat(): Promise<void> {
    this.chatTab = 'public';
    this.chatLastAt = Date.now();
    this.chatUnread = 0;
    if (!this.social.connected && !this.joining && !this.room?.wants) await this.joinRoom(this.keeperName || 'Keeper');
  }
  /**
   * The Hearth, always on (owner 2026-10-21: "the chat should always be connected to online, unless they decide to
   * ignore the chat"): entering the top-down world joins the room under the Keeper's name, class, look and level;
   * the room keeps itself joined (social-room keepAlive), stays joined while the page is out of sight and leaves on pagehide.
   * Settings → Chat: Ignore leaves and never joins. An automated browser joins only when a spec names a local room.
   */
  private ensureHearth(): void {
    if (!this.browser || !this.topDown || !this.room) return;
    if (!this.hearthWired) this.wireHearth();
    this.room.setProfile(this.hearthProfile());
    const want = this.chatSetting === 'on' && this.hearthAllowed();
    // A tab opened in the background joins too: the world runs while hidden (never pause, owner 2026-10-26).
    if (want && !this.room.wants && !this.room.isPaused && this.session.mayJoinHearth) void this.joinRoom(this.keeperName || 'Keeper');
    else if (!want && this.room.wants) this.room.leave();
  }
  /** The room is joined or being joined (the template's "Join" button hides meanwhile). */
  get hearthWanted(): boolean { return !!this.room?.wants; }
  private hearthAllowed(): boolean {
    if (typeof navigator === 'undefined' || !navigator.webdriver) return true;
    try { return !!localStorage.getItem(HEARTH_PORT_KEY); } catch { return false; }
  }
  /** Who the room is told the Keeper is (protocol 2): the class, the look in a dozen characters, the level. */
  private hearthProfile(): RoomProfile {
    const look = this.looks.look;
    // What it wears travels too (worn-looks packWorn): the others draw the same cowl, crown and censer.
    return { vocation: look.vocation, look: packLook(look), level: Math.max(1, this.huntingLevel || 1), worn: packWorn(wornGear(this.inventory.snapshot.equipped)) };
  }
  private wireHearth(): void {
    this.hearthWired = true;
    // Never pause (owner 2026-10-26): the stream stays open while the tab is hidden or switched away, so the others
    // keep seeing this Keeper and the room keeps it in the world (td-engine steps the world on a timer meanwhile).
    // Coming back only makes sure it is joined (a phone that slept may have lost the connection).
    // Only for HIDDEN_STREAM_CAP_MS (30 min, the Hearth's Cloud Run budget): past that the stream closes, and the room
    // is joined afresh the moment the tab is seen again (hidden-cap.ts). The world on this screen never stops.
    const cap = new HiddenStreamCap(() => this.room);
    // Opened in a background tab: the cap runs from the start.
    if (document.visibilityState === 'hidden') cap.hidden();
    const visible = (): void => {
      if (document.visibilityState === 'hidden') { cap.hidden(); return; }
      const wasCapped = cap.capped;
      cap.shown();
      if (!wasCapped) this.room?.resume();
      this.ensureHearth();
    };
    const hide = (): void => { this.room?.leave(); };
    const show = (event: PageTransitionEvent): void => { if (event.persisted) this.ensureHearth(); };
    document.addEventListener('visibilitychange', visible);
    window.addEventListener('pagehide', hide);
    window.addEventListener('pageshow', show);
    const sub = this.sound.settings$.subscribe(settings => {
      if (settings.chat === this.chatSetting) return;
      this.chatSetting = settings.chat;
      if (settings.chat === 'ignore') this.chatUnread = 0;
      this.ensureHearth();
    });
    this.chatSetting = this.sound.settings.chat;
    // Privacy (protocol 4): appear offline to friends, invites from friends only — told on join and on every change.
    const privacy = (st: { presence: string; invites: string }) => this.room?.setPrivacy({ offline: st.presence === 'offline', invites: st.invites === 'friends' ? 'friends' : 'everyone' });
    privacy(this.sound.settings);
    const privacySub = this.sound.settings$.subscribe(st => privacy(st));
    // Signing in or out while in the world: join again, so the room binds (or drops) the account.
    let uid = this.cloud.status.uid;
    const idSub = this.cloud.status$.subscribe(st => {
      if (st.uid === uid || st.state === 'syncing') return;
      uid = st.uid;
      if (this.room?.wants) void this.joinRoom(this.keeperName || 'Keeper');
    });
    // The on-screen keyboard (a phone typing in the chat): it shrinks the visual viewport, not the layout, on Android
    // Chrome and iOS Safari, so the chat would sit under it. --kb-inset lifts the chat by the keyboard's height.
    const vv = window.visualViewport, host = this.host.nativeElement as HTMLElement;
    const keyboard = (): void => {
      const inset = vv ? Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)) : 0;
      host.style.setProperty('--kb-inset', `${inset > 80 ? inset : 0}px`);
    };
    this.zone.runOutsideAngular(() => { vv?.addEventListener('resize', keyboard); vv?.addEventListener('scroll', keyboard); });
    this.unbindHearth = () => {
      vv?.removeEventListener('resize', keyboard); vv?.removeEventListener('scroll', keyboard);
      document.removeEventListener('visibilitychange', visible);
      cap.dispose();
      window.removeEventListener('pagehide', hide);
      window.removeEventListener('pageshow', show);
      sub.unsubscribe(); privacySub.unsubscribe(); idSub.unsubscribe();
    };
  }
  /** A whisper landed: an unread mark while the Chat tab is out of view (one of this Keeper's own does not count). */
  private whispered(w: RoomWhisper): void {
    if (w.from === this.social.id || this.muted.has(w.from)) return;
    if (!(this.chatTab === 'public' && !this.chatHidden) && this.chatSetting === 'on') this.chatUnread = Math.min(99, this.chatUnread + 1);
    this.chatLastAt = Date.now();
  }
  /** The room changed: other Keepers to the engine, the unread count for lines that landed out of view. */
  private roomChanged(snapshot: RoomSnapshot): void {
    // Protocol 8: the stream came back — a trade the room settled, still waiting on its commit's word, asks again.
    if (snapshot.connected && !this.social.connected) this.tradeHud?.resumed();
    this.social = snapshot;
    this.engine?.setPeers(this.peersFor(snapshot));
    this.engine?.setChat(snapshot.messages, snapshot.id);
    let fresh = 0;
    for (const m of snapshot.messages) {
      if (this.seenMessages.has(m.id)) continue;
      this.seenMessages.add(m.id);
      if (m.playerId !== snapshot.id) fresh++;
    }
    if (this.seenMessages.size > 200) for (const id of [...this.seenMessages].slice(0, 100)) this.seenMessages.delete(id);
    const inView = this.chatTab === 'public' && !this.chatHidden;
    if (fresh && !inView && this.chatSetting === 'on') this.chatUnread = Math.min(99, this.chatUnread + fresh);
    if (this.peerCard && !snapshot.players.some(p => p.id === this.peerCard?.id)) this.peerCard = null;
    // The party: the engine marks the others (gold plates, the minimap, the Seek); lines out of view count as unread.
    const party = snapshot.party?.members.filter(id => id !== snapshot.id) ?? [];
    (this.engine as unknown as { setParty?: (ids: readonly string[]) => void } | undefined)?.setParty?.(party);
    // Shared creatures (protocol 4): the room's election, or nothing (an older room, no party: solo as before).
    // Protocol 7: where the room runs the world it hosts every Keeper there, party or not (its election rides along).
    const roomRun = (snapshot.protocol ?? 0) >= WORLD_PROTOCOL && snapshot.world === true && !!snapshot.coop && Object.values(snapshot.coop).some(a => a.host === ROOM_HOST);
    // Connected to a room that runs the world: its areas are the room's from the first step in (td-coop expects it),
    // so stepping out of a dungeon onto the island never raises creatures of this screen's own that the room's replace.
    const worldOn = snapshot.connected && (snapshot.protocol ?? 0) >= WORLD_PROTOCOL && snapshot.world === true;
    // Protocol 9 (the server-run world): the room hosts every surface and floor, not only the first island.
    const everywhere = worldOn && (snapshot.protocol ?? 0) >= 9;
    (this.engine as unknown as { setCoop?: (a: RoomSnapshot['coop'], me: string, party: readonly string[], world?: boolean, everywhere?: boolean) => void } | undefined)
      ?.setCoop?.((snapshot.protocol ?? 0) >= COOP_ROOM_PROTOCOL && (snapshot.party || roomRun || worldOn) ? snapshot.coop ?? {} : null, snapshot.id, snapshot.party?.members ?? [], worldOn, everywhere);
    // Protocol 10: the room lays this Keeper's statuses and keeps its life (an older room: the screen's own, as before).
    const p10 = worldOn && (snapshot.protocol ?? 0) >= 10;
    (this.engine as unknown as { setRoomStatus?: (on: boolean) => void; setRoomLife?: (on: boolean) => void } | undefined)?.setRoomStatus?.(p10);
    (this.engine as unknown as { setRoomLife?: (on: boolean) => void } | undefined)?.setRoomLife?.(p10 && snapshot.life === true);
    // The room hunts this Keeper's summons too (`kin`): its raised are told to it, and their blows name them.
    (this.engine as unknown as { setRoomKin?: (on: boolean) => void } | undefined)?.setRoomKin?.(p10 && snapshot.kin === true);
    let freshParty = 0;
    for (const m of snapshot.partyMessages ?? []) {
      if (this.seenPartyLines.has(m.id)) continue;
      this.seenPartyLines.add(m.id);
      if (m.playerId !== snapshot.id) freshParty++;
    }
    if (freshParty && !(this.chatTab === 'party' && !this.chatHidden)) this.partyUnread = Math.min(99, this.partyUnread + freshParty);
    if (!snapshot.party) { this.partyUnread = 0; if (this.chatTab === 'party') this.chatTab = 'public'; }
    // A friend request stands five minutes; its toast lets it go after one (the Friends sheet keeps nothing pending).
    for (const r of snapshot.friendRequests ?? []) {
      if (this.requestTimers.has(r.id)) continue;
      this.requestTimers.set(r.id, setTimeout(() => this.zone.run(() => { this.room?.forgetFriendRequest(r.id); }), 60000));
    }
    if (snapshot.barred && !this.barredSaid) { this.barredSaid = true; this.message = this.t('play.social.barred'); this.logGame(this.t('play.social.barred')); }
    // An invite stands a minute; the toast lets it go by itself if nobody answers.
    for (const inv of snapshot.invites ?? []) {
      if (this.inviteTimers.has(inv.id)) continue;
      this.inviteTimers.set(inv.id, setTimeout(() => this.zone.run(() => { this.room?.forgetInvite(inv.id); }), 55000));
    }
  }
  /** The room knows parties (protocol 3). Against a v2 room the party buttons stay hidden; nothing else changes. */
  get partyReady(): boolean { return this.social.connected && (this.social.protocol ?? 0) >= PARTY_PROTOCOL; }
  get inParty(): boolean { return !!this.social.party && this.social.party.members.includes(this.social.id); }
  get partyLeader(): boolean { return !!this.social.party && this.social.party.leader === this.social.id; }
  /** The invite toast: the oldest invite standing. */
  get invite(): RoomInvite | null { return this.inParty ? null : this.social.invites?.[0] ?? null; }
  /**
   * The party frames: every other member's name, class, level, life and which way they are (Seek's compass and bands,
   * from the room's presence; "elsewhere" on another continent or floor).
   */
  get partyFrames(): { id: string; name: string; vocation: string; level: number; hp: number; leader: boolean; where: string; offline?: boolean }[] {
    const p = this.social.party;
    if (!p) return [];
    // Protocol 8: members logged out stay in the party, greyed, at the foot of the list (the leader may remove them).
    const away = (p.offline ?? []).map(o => ({ id: o.id, name: o.name, vocation: '', level: 0, hp: 0, leader: false, where: this.t('play.party.offline'), offline: true }));
    const here = (this.engine as unknown as { peerPresence?: () => { area: string; x: number; y: number } } | undefined)?.peerPresence?.();
    const out = [];
    for (const id of p.members) {
      if (id === this.social.id) continue;
      const pl = this.social.players.find(x => x.id === id);
      if (!pl) continue;
      const area = pl.area ?? pl.zone;
      let where = this.t('play.party.where.away');
      if (here && area === here.area) {
        const dx = pl.x - here.x, dy = pl.y - here.y, band = bandOf(Math.hypot(dx, dy) / 16), dir = compassOf(dx, dy);
        where = band === 'beside' || !dir ? this.t('play.party.where.beside') : `${this.t('play.seek.dir.' + dir)} · ${this.t('play.seek.band.' + band)}`;
      }
      const hp = Number.isFinite(pl.hp) && Number.isFinite(pl.maxHp) && (pl.maxHp as number) > 0 ? Math.max(0, Math.min(1, (pl.hp as number) / (pl.maxHp as number))) : 1;
      out.push({ id, name: pl.name, vocation: pl.vocation ?? '', level: pl.level ?? 0, hp, leader: p.leader === id, where });
    }
    return [...out, ...away];
  }
  /** Protocol 8: the leader removes a member who is logged out (its greyed row). */
  async kickOffline(id: string): Promise<void> {
    if (!this.partyLeader || this.partyBusy) return;
    this.partyBusy = true;
    try { const why = await this.room?.kick(id) ?? 'offline'; if (why) this.logGame(this.t('play.party.kickFailed', { why })); } finally { this.partyBusy = false; }
  }
  /** Invite the Keeper on the card. */
  async inviteToParty(): Promise<void> {
    const peer = this.peerCard;
    if (!peer || this.partyBusy) return;
    this.partyBusy = true;
    try {
      const why = await this.room?.invite(peer.id) ?? 'offline';
      if (why) this.logGame(this.t('play.party.inviteFailed', { why })); else this.message = this.t('play.party.invited', { name: peer.name });
    } finally { this.partyBusy = false; }
  }
  async answerInvite(inv: RoomInvite, yes: boolean): Promise<void> {
    if (this.partyBusy) return;
    this.partyBusy = true;
    clearTimeout(this.inviteTimers.get(inv.id));
    try {
      const why = await this.room?.answer(inv.id, yes) ?? 'offline';
      if (yes) this.logGame(why ? this.t('play.party.joinFailed', { why }) : this.t('play.party.joined', { name: inv.name }));
    } finally { this.partyBusy = false; this.focusWorld(); }
  }
  async leaveParty(): Promise<void> {
    if (this.partyBusy || !this.inParty) return;
    this.partyBusy = true;
    try { if (!(await this.room?.leaveParty())) this.logGame(this.t('play.party.youLeft')); } finally { this.partyBusy = false; }
  }
  async kickMember(id: string): Promise<void> {
    if (this.partyBusy || !this.partyLeader) return;
    this.partyBusy = true;
    try { await this.room?.kick(id); } finally { this.partyBusy = false; }
  }
  /** The peer on the card is in this Keeper's party. */
  get peerInParty(): boolean { return !!this.peerCard && !!this.social.party?.members.includes(this.peerCard.id); }
  /** "Invite to party" shows: a v3 room, not already together, a free seat, and the lead (or no party yet). */
  get canInvitePeer(): boolean {
    const p = this.social.party;
    return this.partyReady && !!this.peerCard && !this.peerInParty && (!p || (p.leader === this.social.id && p.members.length < 4));
  }
  openPartyChat(): void { this.chatTab = 'party'; this.chatLastAt = Date.now(); this.partyUnread = 0; }
  async sendPartyChat(input: HTMLInputElement): Promise<void> {
    const text = input.value.trim();
    if (this.sending || !text) return;
    this.sending = true;
    try { if (await this.room?.partyChat(text)) { if (input.value.trim() === text) input.value = ''; } } finally { this.sending = false; }
  }
  /** A party member felled a creature: shared XP when this device finds it plausible (party-share.ts), else nothing. */
  private partyKilled(kill: RoomPartyKill): void {
    if (!this.browser || !this.topDown || !this.social.party) return;
    const here = (this.engine as unknown as { peerPresence?: () => { area: string; x: number; y: number } } | undefined)?.peerPresence?.();
    if (!here) return;
    // Shared creatures: the host of this area announcing a kill here was already paid through its shared kill.
    if (!this.coopRewards.partyKillPays(kill, here, this.coopHostHere(here.area))) return;
    const r = this.partyShare.accept(kill, { id: this.social.id, area: here.area, x: here.x, y: here.y, level: Math.max(1, this.huntingLevel || 1), members: this.social.party.members }, Date.now());
    const el = this.canvas?.nativeElement;
    el?.setAttribute('data-party-share', r.ok ? `+${r.xp}` : r.why);
    if (!r.ok) return;
    // Through the same door as a kill of one's own (payHunt): the debt, the ledger's replay check, the toast.
    // (The toast lands in the Game tab by itself.)
    this.payHunt(`party:${kill.id}`, `party:${kill.id}`, r.xp, 'ember-quarry', n => this.t('play.party.xpShare', { n, name: kill.name }));
  }
  /** Who hosts the party's creatures in `area` (not this Keeper), or null. */
  private coopHostHere(area: string): string | null {
    const a = (this.social.protocol ?? 0) >= COOP_ROOM_PROTOCOL && this.social.party ? this.social.coop?.[area] : undefined;
    return a && a.host !== this.social.id && a.members.includes(this.social.id) ? a.host : null;
  }
  /**
   * A shared creature fell on the host (protocol 4). Fought it: full Hunting XP and personal loot, as if this Keeper had
   * felled it (the engine lays the spoils and pays through hunted()). Only stood by: the party share. Each kill once.
   */
  private coopKilled(kill: CoopKill): 'full' | 'share' | 'none' {
    const here = (this.engine as unknown as { peerPresence?: () => { area: string; x: number; y: number } } | undefined)?.peerPresence?.();
    // Protocol 7: the room's kills pay anyone who fought them, party or not; a party's share goes through a mate who fought.
    const room = kill.from === ROOM_HOST;
    if (!here || (!this.social.party && !room)) return 'none';
    const r = this.coopRewards.decide(kill, { id: this.social.id, area: here.area, x: here.x, y: here.y });
    const el = this.canvas?.nativeElement;
    const mate = room ? kill.by.find(id => id !== this.social.id && !!this.social.party?.members.includes(id)) : kill.from;
    if (r.kind === 'share' && this.social.party && mate) {
      const name = this.social.players.find(p => p.id === mate)?.name ?? '';
      const share = this.partyShare.accept({ id: kill.id, from: mate, creature: kill.creature, level: MOBS[kill.creature]?.level ?? kill.level, hp: kill.hp, area: kill.area, x: kill.x, y: kill.y },
        { id: this.social.id, area: here.area, x: here.x, y: here.y, level: Math.max(1, this.huntingLevel || 1), members: this.social.party.members }, Date.now());
      el?.setAttribute('data-party-share', share.ok ? `+${share.xp}` : share.why);
      if (share.ok) {
        this.coopPaid.share++;
        // Protocol 10: the room pays the share of a kill it ran (it checks this Keeper stood by a mate who fought).
        if (room && kill.cr && this.room?.canCredit) { this.creditAsk({ id: kill.cr, n: share.xp, s: 1 }, false); this.toastLoot(this.t('play.party.xpShare', { n: share.xp, name })); }
        else this.payHunt(`party:${kill.id}`, `party:${kill.id}`, share.xp, 'ember-quarry', n => this.t('play.party.xpShare', { n, name }));
      }
    }
    if (r.kind === 'full') this.coopPaid.full++;
    el?.setAttribute('data-coop-paid', `full:${this.coopPaid.full},share:${this.coopPaid.share}`);
    return r.kind === 'none' || (r.kind === 'share' && !mate) ? 'none' : r.kind;
  }
  /** Protocol 7: the room's ground here (the whole list on arrival, else what came and went). */
  private worldGround(msg: WorldGroundMsg): void {
    (this.engine as unknown as { setRoomGround?: (m: WorldGroundMsg, me: string) => void } | undefined)?.setRoomGround?.(msg, this.social.id);
  }
  /** Room takes answered (the e2e and the report read the timings: client-perceived 0 ms, then the room's round trip). */
  private readonly worldTakes = { ok: 0, refused: 0, lastRtt: 0, lastServer: 0 };
  /**
   * Protocol 7: a piece of the room's ground was picked. It already left the screen (optimistic); the room is asked,
   * and on a yes it is granted through the same door as any pickup (grantLoot). A no puts it back where it lay —
   * unless someone else took it, which the Keeper is told. A satchel too full to hold it hands it back to the room.
   */
  private roomTake(g: Drop): void {
    const engine = this.engine as unknown as { restoreRoomDrop?: (d: Drop, wait?: number) => void; tookRoomDrop?: (id: string) => void; takingRoomDrop?: (id: string) => void } | undefined;
    engine?.takingRoomDrop?.(g.id);
    const t0 = performance.now();
    void this.room?.worldTake(g.id).then(r => this.zone.run(() => {
      this.worldTakes.lastRtt = Math.round(performance.now() - t0);
      const el = this.canvas?.nativeElement;
      if (!r.ok) {
        this.worldTakes.refused++;
        el?.setAttribute('data-world-take', `no:${r.why}:${this.worldTakes.lastRtt}`);
        if (r.why === 'gone') { engine?.tookRoomDrop?.(g.id); this.message = this.t('world.take.gone'); return; }
        engine?.restoreRoomDrop?.(g, r.why === 'owned' ? 2 : 4);
        if (r.why !== 'busy') this.message = this.t(`world.take.${r.why === 'owned' || r.why === 'far' ? r.why : 'offline'}`);
        return;
      }
      this.worldTakes.ok++; this.worldTakes.lastServer = r.ms ?? 0;
      el?.setAttribute('data-world-take', `ok:${this.worldTakes.ok}:${this.worldTakes.lastRtt}:${this.worldTakes.lastServer}`);
      const d: WorldDrop = r.drop;
      const granted = this.grantLoot({ id: d.id, coins: d.coins, ore: d.material ? d.qty : 0, ...(d.material ? { material: d.material } : {}), ...(d.item ? { item: { definitionId: d.item.definitionId, rarity: d.item.rarity as LootRarity, unique: d.item.unique, ...(d.item.level ? { level: d.item.level } : {}) } } : {}), ...(d.rune ? { rune: d.rune } : {}), ...(r.pays ? { pays: true } : {}) });
      if (granted === false) {
        // The satchel is full: back to the room, and back on the ground here.
        void this.room?.worldReturn(d.id);
        engine?.restoreRoomDrop?.(g, 6);
        this.message = this.t('world.take.full');
        return;
      }
      engine?.tookRoomDrop?.(g.id);
    }));
  }
  private partyNoted(note: RoomPartyNote): void {
    if (note.id === this.social.id && note.kind === 'kicked') { this.logGame(this.t('play.party.youKicked')); this.message = this.t('play.party.youKicked'); return; }
    this.logGame(this.t('play.party.note.' + note.kind, { name: note.name }));
  }
  private peersFor(snapshot: RoomSnapshot): (RoomPlayer & { area: string })[] {
    return snapshot.players.filter(p => p.id !== snapshot.id).map(p => ({ ...p, area: p.area ?? p.zone }));
  }
  /** A Wave arrived: over the one who waved and the one waved at; a line in the Game tab when it was at this Keeper. */
  private roomEmote(emote: RoomEmote): void {
    const me = this.social.id, e = this.engine as unknown as { peerWave?: (who: string | null) => void } | undefined;
    if (emote.from !== me) e?.peerWave?.(emote.from);
    if (emote.to) e?.peerWave?.(emote.to === me ? null : emote.to);
    if (emote.to === me && emote.from !== me) this.logGame(this.t('play.chat.wavedAtYou', { name: emote.name }));
  }
  /** Another Keeper was tapped in the world. */
  private peerTapped(peer: { id: string; name: string; vocation: string; level: number }): void {
    this.peerCard = peer;
    this.reportOpen = false;
  }
  /** The room knows the social graph (protocol 4). Against an older room the buttons stay hidden. */
  get socialReady(): boolean { return this.social.connected && (this.social.protocol ?? 0) >= SOCIAL_PROTOCOL; }
  /** A Keeper in the room plays as a guest (protocol 4; unknown against an older room). */
  isGuest(playerId: string): boolean { return this.social.players.find(p => p.id === playerId)?.guest === true; }
  /** The peer on the card is a friend (their Keeper is the one a friend is online as). */
  get peerFriend(): RoomFriend | null { const id = this.peerCard?.id; return id ? (this.social.friends ?? []).find(f => f.player === id) ?? null : null; }
  /** "Add friend": both signed in, not friends yet. */
  get canBefriendPeer(): boolean { return this.socialReady && !this.social.guest && !!this.peerCard && !this.isGuest(this.peerCard.id) && !this.peerFriend; }
  /** The friend request toast: the oldest standing. */
  get friendRequest(): RoomFriendRequest | null { return this.invite ? null : this.social.friendRequests?.[0] ?? null; }
  /** Run one social verb: the room's refusal (if any) lands in the Game tab. */
  private async socialVerb(run: () => Promise<string> | undefined, done: string): Promise<boolean> {
    if (this.socialBusy) return false;
    this.socialBusy = true;
    try {
      const why = (await run()) ?? 'offline';
      // A success is the toast (which lands in the Game tab by itself); a refusal is a Game line.
      if (why) this.logGame(this.t('play.social.failed', { why })); else this.message = done;
      return !why;
    } finally { this.socialBusy = false; }
  }
  async befriendPeer(): Promise<void> {
    const peer = this.peerCard;
    if (peer) await this.socialVerb(() => this.room?.friendRequest(peer.id), this.t('play.social.asked', { name: peer.name }));
  }
  async answerFriend(r: RoomFriendRequest, yes: boolean): Promise<void> {
    clearTimeout(this.requestTimers.get(r.id));
    await this.socialVerb(() => this.room?.friendAnswer(r.id, yes), yes ? this.t('play.social.nowFriends', { name: r.name }) : this.t('play.social.declined', { name: r.name }));
    this.focusWorld();
  }
  async removeFriend(f: RoomFriend): Promise<void> { await this.socialVerb(() => this.room?.friendRemove(f.uid), this.t('play.social.removed', { name: f.name })); }
  async blockPeer(): Promise<void> {
    const peer = this.peerCard;
    if (!peer) return;
    if (await this.socialVerb(() => this.room?.block(peer.id), this.t('play.social.blocked', { name: peer.name }))) this.peerCard = null;
  }
  async unblock(key: string, name: string): Promise<void> { await this.socialVerb(() => this.room?.unblock(key), this.t('play.social.unblocked', { name })); }
  /** Mute (this device): their lines hide at once; a second tap brings them back. */
  toggleMutePeer(): void {
    const peer = this.peerCard;
    if (!peer) return;
    if (this.muted.has(peer.id)) { this.muted.delete(peer.id); this.logGame(this.t('play.social.unmuted', { name: peer.name })); }
    else { this.muted.add(peer.id); this.logGame(this.t('play.social.muted', { name: peer.name })); }
  }
  async reportPeer(reason: ReportReason): Promise<void> {
    const peer = this.peerCard;
    if (!peer) return;
    if (await this.socialVerb(() => this.room?.report(peer.id, reason), this.t('play.social.reported', { name: peer.name }))) this.reportOpen = false;
  }
  /** Whisper the Keeper on the card (or a friend online): the Chat tab opens with "/w Name " ready to finish. */
  whisperTo(name: string): void {
    this.peerCard = null; this.friendsOpen = false;
    this.chatHidden = false; this.chatTab = 'public'; this.chatLastAt = Date.now();
    setTimeout(() => {
      const input = (this.host.nativeElement as HTMLElement).querySelector<HTMLInputElement>('.td-chat__say input');
      if (!input) return;
      input.value = `/w ${name.includes(' ') ? `"${name}"` : name} `;
      input.focus({ preventScroll: true });
    });
  }
  openFriends(): void { this.placesOpen = false; this.friendsOpen = true; }
  closeFriends(): void { this.friendsOpen = false; this.focusWorld(); }
  /** A friend's place, in words: here, or the area's name. */
  friendWhere(f: RoomFriend): string {
    if (!f.online) return this.t('play.friends.offline');
    const here = (this.engine as unknown as { peerArea?: () => string } | undefined)?.peerArea?.();
    return f.area && here && f.area === here ? this.t('play.friends.near') : this.t('play.friends.online');
  }
  /**
   * The Chat tab's lines: the room's, and whispers to or from this Keeper, oldest first; a muted Keeper's lines are
   * left out; a guest's name carries "(guest)" when the room says so.
   */
  get publicLines(): { id: string; name: string; text: string; kind: 'say' | 'from' | 'to'; guest: boolean }[] {
    const me = this.social.id;
    const says = this.social.messages.filter(m => !this.muted.has(m.playerId)).map(m => ({ id: m.id, at: m.at, name: m.name, text: m.text, kind: 'say' as const, guest: this.isGuest(m.playerId) }));
    const ws = (this.social.whispers ?? []).filter(w => !this.muted.has(w.from)).map(w => w.from === me
      ? { id: w.id, at: w.at, name: w.toName, text: w.text, kind: 'to' as const, guest: false }
      : { id: w.id, at: w.at, name: w.name, text: w.text, kind: 'from' as const, guest: false });
    return [...says, ...ws].sort((a, b) => a.at - b.at).slice(-7);
  }
  /** The Hearth's identity: the signed-in account's ID token (a local e2e may stand one in on localhost only). */
  private async hearthToken(): Promise<string | null> {
    try {
      if (typeof navigator !== 'undefined' && navigator.webdriver && ['localhost', '127.0.0.1'].includes(location.hostname)) {
        const fake = localStorage.getItem('eclipse-hearth-fake-token');
        if (fake) return fake;
      }
    } catch { /* storage refused: no stand-in */ }
    return this.cloud.idToken();
  }
  peerClass(vocation: string): string {
    const key = `look.class.${vocation}`, named = this.t(key);
    return vocation && named !== key ? named : this.t('play.peer.card');
  }
  /** Wave at the Keeper on the card: over both heads here, and over both on every screen in the room. */
  waveAt(): void {
    const peer = this.peerCard;
    if (!peer || Date.now() - this.lastWaveAt < 1200) return;
    this.lastWaveAt = Date.now();
    const e = this.engine as unknown as { peerWave?: (who: string | null) => void } | undefined;
    e?.peerWave?.(null); e?.peerWave?.(peer.id);
    this.logGame(this.t('play.chat.waveAt', { name: peer.name }));
    void this.room?.wave(peer.id);
  }
  closePeerCard(): void { this.peerCard = null; this.focusWorld(); }
  private get corpseEngine(): { takeFromCorpse?: (what: string) => number; closeCorpse?: () => void } | undefined { return this.engine as unknown as { takeFromCorpse?: (what: string) => number; closeCorpse?: () => void } | undefined; }
  /** Take one piece of the open corpse's loot, or all of it. */
  takeCorpse(what: string): void { this.corpseEngine?.takeFromCorpse?.(what); }
  closeCorpse(): void { this.corpseEngine?.closeCorpse?.(); this.corpseView = null; this.focusWorld(); }
  corpseStageLabel(stage: string): string { return this.t('corpse.' + stage); }
  // ── Trading and ground drops (protocol 6): the window lives in play/trade/trade-hud.component. ──
  /** The engine, for the trade HUD (where the Keeper stands; the shared ground to draw). */
  get tradeEngine(): unknown { return this.engine; }
  get tradeRoom(): SocialRoom | undefined { return this.room; }
  /** An item's card for the trade window: the satchel's own card, so it reads the same on both screens. */
  readonly tradeCard = (item: GameItem): TradeCard => {
    const slip = this.itemSlip(item, false);
    return { name: slip.name, kicker: slip.kicker, tone: slip.tone ?? null, note: slip.note, stats: slip.stats };
  };
  /** A satchel stack's card for the trade window (potions, fish, runes, materials): the satchel's own. */
  readonly tradeStackCard = (stackKey: string): TradeCard | null => {
    const slip = this.stackSlip(stackKey);
    return slip ? { name: slip.name, kicker: slip.kicker, tone: slip.tone ?? null, note: slip.note, stats: slip.stats } : null;
  };
  /** A trade line: the message strip (which lands in the Game tab by itself). */
  tradeSaid(line: string): void { this.message = line; }
  /** "Trade" on the Keeper's card. */
  async tradeWithPeer(): Promise<void> {
    const peer = this.peerCard;
    if (!peer || !this.tradeHud) return;
    this.peerCard = null;
    await this.tradeHud.askTrade(peer);
  }
  /** Drop the picked satchel item on the ground at the Keeper's feet (protocol 6: everyone here sees it). */
  async dropPicked(): Promise<void> {
    const pick = this.pick;
    if (pick?.kind === 'stack') {
      const p = this.inventory.snapshot.grid.bag.pieces.find(x => x.kind === 'stack' && x.stackKey === pick.ref);
      if (p && this.dropStackToGround(p.stackKey ?? '', p.qty)) this.pick = null;
      return;
    }
    const item = this.selectedGear();
    if (!item || item.equipped) return;
    if (await this.dropToGround(item)) this.pick = null;
  }
  get pickCanDrop(): boolean {
    if (!this.topDown || !this.pick) return false;
    if (this.pick.kind === 'stack') return stackTakesCell(this.pick.ref);
    const item = this.selectedGear();
    return !!item && !item.equipped && !this.tradeHud?.dropPending(item.id);
  }
  /**
   * Let go of a satchel item at the Keeper's feet (the card's Drop, or a drag onto the world). Online, a tradeable piece
   * lies for the whole room (protocol 6+); otherwise it lies on this screen only, on the tile the Keeper stands on, to
   * be taken back by hand. Either way it leaves the satchel at once and nothing else in the grid moves.
   */
  async dropToGround(item: GameItem): Promise<boolean> {
    if (!this.topDown) return false;
    if (this.tradeHud?.canDrop(item)) return this.tradeHud.drop(item);
    const lay = (this.engine as unknown as { layOwn?: (own: string, label: string, rarity: string | null, qty?: number, art?: string) => string } | undefined)?.layOwn;
    if (!lay) return false;
    const token = `i${++this.ownSeq}`;
    const kept: GameItem = { ...item, equipped: false, explorerId: undefined };
    if (!this.inventory.drop(item.id)) { this.message = this.t('play.hud.msg.stowFailed', { name: item.name }); return false; }
    this.ownGround.set(token, { item: kept });
    const look = itemNameTone(item);
    lay.call(this.engine, token, look.name, item.rarity, 1, recipeOfDef(item.definitionId) ? this.stoneArt(parseRecipeKey(recipeOfDef(item.definitionId)!)?.skill ?? '') : itemWorldArt(item)?.src ?? '');
    this.message = this.t('trade.dropped', { name: look.name });
    this.sound.sfx('equip');
    return true;
  }
  /**
   * A stack let go of (potions, fish, logs, runes, ore). More than one held: "How many … to drop?" first (the trade
   * window's bar). Online (a room that trades, signed in) the pile lies ×N on the room's ground for anyone to take
   * (verb-matrix T1); otherwise on this screen's ground, taken back by hand.
   */
  dropStackToGround(stackKey: string, qty: number): boolean {
    if (!this.topDown || !stackKey || !(qty > 0)) return false;
    const max = this.inventory.stackOf(stackKey) - (this.tradeHud?.heldBack(stackKey) ?? 0);
    if (!(max > 0)) return false;
    const hud = this.tradeHud;
    if (hud && max > 1) {
      const name = materialDisplay(stackKey)?.name ?? stackKey;
      hud.askDrop(stackKey, name, Math.min(qty, max), max, n => { this.layStack(stackKey, n); });
      return true;
    }
    return this.layStack(stackKey, Math.min(qty, max));
  }
  /** Lay `qty` of a stack: on the room's ground when it can take it, else on this screen's. */
  private layStack(stackKey: string, qty: number): boolean {
    const name = materialDisplay(stackKey)?.name ?? stackKey;
    if (this.tradeHud?.canDropStack()) { void this.tradeHud.dropStack(stackKey, name, qty); this.sound.sfx('equip'); return true; }
    const lay = (this.engine as unknown as { layOwn?: (own: string, label: string, rarity: string | null, qty?: number, art?: string) => string } | undefined)?.layOwn;
    if (!lay) return false;
    const have = Math.min(qty, this.inventory.stackOf(stackKey));
    if (!(have > 0) || !this.inventory.dropStack(stackKey, have)) return false;
    const token = `s${++this.ownSeq}`;
    this.ownGround.set(token, { stack: stackKey, qty: have });
    const d = materialDisplay(stackKey);
    lay.call(this.engine, token, have > 1 ? `${name} ×${have}` : name, null, have, d?.art ?? '');
    this.message = this.t('trade.dropped', { name });
    this.sound.sfx('equip');
    return true;
  }
  /** What this screen's own drops were (td-mobs Drop.own): memory only, like a D2 game's floor. */
  private readonly ownGround = new Map<string, { item?: GameItem; stack?: string; qty?: number }>();
  private ownSeq = 0;
  /** Take an own drop back: the same item (a fresh id, its roll and charges kept) or the same stack. False: no room. */
  private reclaimOwn(token: string, ask = true): boolean {
    const was = this.ownGround.get(token);
    if (!was) return true;
    if (was.item) {
      const n = this.ownSeq++;
      const base = was.item.id.replace(/~g[0-9a-z]+$/, '');
      const item: GameItem = { ...was.item, id: `${base}~g${Date.now().toString(36)}${n.toString(36)}`.slice(-96), equipped: false, gridPos: undefined };
      if (!this.inventory.canPickUp(item)) return this.satchelFull();
      if (!this.inventory.add(item)) return this.satchelFull();
      this.ownGround.delete(token);
      const p = this.inventory.snapshot.grid.bag.pieces.find(x => x.ids.includes(item.id));
      if (p) this.markNew([p.key]);
      this.message = this.t('play.loot.picked', { name: itemNameTone(item).name });
    } else if (was.stack) {
      const qty = was.qty ?? 1;
      // A pile of several asks "How many?" first (polish2); the pile stays lying until the answer.
      if (ask && qty > 1 && this.tradeHud) {
        let lo = 0, hi = qty;
        while (lo < hi) { const mid = Math.ceil((lo + hi) / 2); if (this.inventory.canTakeStack(was.stack, mid)) lo = mid; else hi = mid - 1; }
        if (lo < 1) return this.satchelFull();
        const stack = was.stack;
        this.tradeHud.askTake(stack, materialDisplay(stack)?.name ?? stack, lo, n => { this.zone.run(() => { this.takeOwnStack(token, n); }); });
        return false;
      }
      if (!this.takeOwnStack(token, qty)) return false;
      return true;
    }
    this.sound.sfx('pickup');
    this.pulseSatchel();
    return true;
  }
  /**
   * Take `n` of this screen's own stack pile back into the satchel; what is left lies on (the reusable partial take
   * for the offline ground — a Nearby list calls it with the pile's own token). False: no room, or no such pile.
   */
  takeOwnStack(token: string, n: number): boolean {
    const was = this.ownGround.get(token);
    if (!was?.stack) return false;
    const have = was.qty ?? 1, take = Math.max(1, Math.min(have, Math.floor(n)));
    if (!this.inventory.canTakeStack(was.stack, take)) return this.satchelFull();
    if (!this.inventory.grantStack(`own-ground:${token}:${Date.now().toString(36)}`, was.stack, take)) return this.satchelFull();
    const left = have - take;
    if (left > 0) {
      was.qty = left;
      const name = materialDisplay(was.stack)?.name ?? was.stack;
      (this.engine as unknown as { trimOwn?: (own: string, left: number, label: string) => void } | undefined)?.trimOwn?.(token, left, left > 1 ? `${name} ×${left}` : name);
    } else {
      this.ownGround.delete(token);
      (this.engine as unknown as { trimOwn?: (own: string, left: number, label: string) => void } | undefined)?.trimOwn?.(token, 0, '');
    }
    this.sound.sfx('pickup');
    this.pulseSatchel();
    return true;
  }
  // ── Ground piles (td-ground-pile.ts): a right-click / long-press / tap on a tile of several things lists them. ──
  pileView: { at: FitAnchor; items: readonly PileRow[] } | null = null;
  private get pileEngine(): { takeFromPile?: (id: string) => void; takePileAll?: () => void; openPileRows?: () => PileRow[]; closePile?: () => void; setLootLabels?: (on: boolean) => void } | undefined {
    return this.topDown ? this.engine as unknown as { takeFromPile?: (id: string) => void; takePileAll?: () => void; openPileRows?: () => PileRow[]; closePile?: () => void; setLootLabels?: (on: boolean) => void } : undefined;
  }
  private openPile(pile: { at: { x: number; y: number }; items: readonly PileRow[] }): void {
    this.pileView = { at: { left: pile.at.x, top: pile.at.y, right: pile.at.x + 4, bottom: pile.at.y + 4 }, items: pile.items };
  }
  pileRowLabel(r: PileRow): string { return r.coins > 0 ? this.t('play.pile.gold', { n: r.coins }) : r.label; }
  takePileRow(r: PileRow): void { this.pileEngine?.takeFromPile?.(r.id); setTimeout(() => this.zone.run(() => this.refreshPile()), 350); }
  takePileAll(): void { this.pileEngine?.takePileAll?.(); setTimeout(() => this.zone.run(() => this.refreshPile()), 350); }
  closePileView(): void { this.pileView = null; this.pileEngine?.closePile?.(); }
  private refreshPile(): void {
    if (!this.pileView) return;
    const rows = this.pileEngine?.openPileRows?.() ?? [];
    if (!rows.length) { this.closePileView(); return; }
    if (rows.length !== this.pileView.items.length || rows.some((r, i) => r.id !== this.pileView!.items[i]?.id)) this.pileView = { ...this.pileView, items: rows };
  }
  /** Phones: the ground's name plates on or off (Alt does it on a keyboard). */
  lootLabelsOn = false;
  toggleLootLabels(): void { this.lootLabelsOn = !this.lootLabelsOn; this.pileEngine?.setLootLabels?.(this.lootLabelsOn); }
  /**
   * The Hearth chat is a small pill in the world until the player opens it
   * (it used to stand over the stalls in every town). Remembered per device;
   * a station opening folds it away again without forgetting the choice.
   */
  hearthOpen = false;
  private pendingMine: string | null = null;
  private timer?: ReturnType<typeof setInterval>;
  state: EngineState = {
    hp: 100,
    // No creature is measured until the engine reports one (the enemy bar hides at 0).
    enemyHp: 0,
    nearby: null,
    x: 160,
    y: 610,
    paused: false,
    defeated: false,
    enemyDefeated: false,
    complete: false,
    message: 'Find the Cinder Ore deposit. Walk close and interact.',
    messageKey: 'play.hud.obj.start',
    area: 'Basalt Seamworks',
  };
  restored = false;
  bagOpen = false;
  /** The satchel's one details fold: the Keeper's stat sheet and the Vault count. */
  bookStats = false;
  /** The empty pet well's faint picture. */
  readonly petGhost = ghostOf('pet');
  pick: BagPick | null = null;
  showKeys = false;
  now = Date.now();
  message = '';
  /** Last combat numbers handed to the engine. Drives the HP meter's ceiling. */
  pushed: KeeperCombatStats = { damage: 10, maxHp: 100 };
  private statsKey = '';
  private toolKey = '';
  /** The held-tool layers last pushed (heldToolsKey), so they are sent only when they change. */
  private heldToolsKey = '';
  /** The Delve hotbar, rebuilt on the HUD tick when a count changes. */
  hotbar: HotbarSlot[] = [];
  private hotbarKey = '';
  /** The hotbar's choice: what B / a long-press places. */
  placing: PlaceableId | BucketId | HandToolId | null = null;
  /**
   * Phones (Terraria's smart cursor): what a tap on a Delve cell does. 'pick'
   * digs it (the engine's own click-to-strike); 'place' puts the chosen
   * placeable there. Only taps (not mouse clicks) read it; the keyboard's B
   * and the long-press place whatever is chosen, as before.
   */
  touchTool: 'pick' | 'place' = 'pick';
  /** Phones: the goal line folded to its "Goal n of 4" chip. */
  guideFolded = false;
  /** The Delve's minimap and full map (M): drawn on the HUD tick from the engine's explored cells. */
  readonly map = new DelveMapView(() => this.mapSourceV2());
  // ── Map v2 and the Board Herald's bounties (docs/handoff/bounties-map-v2.md) ──
  private readonly bounties = inject(BountyService);
  private readonly townTasks = inject(TownTaskService);
  private readonly sexton = inject(SextonCountService);
  private readonly heights = inject(HeightsService);
  private heightsSub?: Subscription;
  private readonly glim = inject(GlimService);
  private readonly pets = inject(PetsService);
  /** The Keeper's map pins (DelveSaveService, saved per region), re-read once a second in the Delve. */
  pins: MapPin[] = [];
  /** The pin open in the editor under the full map, or null. */
  selectedPinId: string | null = null;
  /** "Add pin" is armed: the next tap on the full map places one. */
  pinning = false;
  /** The pin whose way the map draws (a per-device view choice, like the minimap's fold). */
  trackedPinId: string | null = null;
  readonly pinIcons = PIN_ICONS;
  readonly maxPins = MAX_PINS;
  /** Glim's mark (a Delve mission's hint step 3) and the compass's target, re-read once a second. */
  glimMark: { col: number; row: number } | null = null;
  glimMarkMission: string | null = null;
  compassAt: { col: number; row: number } | null = null;
  private delveTickAt = 0;
  private lastStructure = '';
  /** Bounties already announced as done this session. */
  private readonly toldReady = new Set<string>();
  // ── The Mirror Slate (docs/handoff/mirror-slate.md) ──
  private readonly slate = inject(SlateService);
  private readonly potions = inject(PotionService);
  private launchSub?: Subscription;
  // ── The world clock (docs/handoff/world-clock.md) ──
  private readonly clock = inject(WorldClockService);
  private readonly eclipses = inject(EclipseService);
  /** The world second last read (the clock is read once a world minute = one real second). */
  private clockSecond = -1;
  /** The sky last handed to the engine. */
  skyNow: Sky | null = null;
  /** The sky's phase ('dawn' … 'eclipse'), for the canvas, the keepers and the sound. */
  skyPhase: SkyPhase = 'day';
  /** The HUD's phase plate under the minimap ("22:14"), and the eclipse warning's minutes left (null: no warning). */
  skyClock = '';
  eclipseWarn: number | null = null;
  /** Announcements already made this session (an eclipse's "soon", "near", "start"; a night's fall). */
  private readonly clockTold = new Set<string>();
  // ── Make your Keeper ──
  private readonly looks = inject(KeeperLookService);
  private readonly onboarding = inject(OnboardingService);
  /** The look + gear last sent to the engine. */
  private lookPushKey = '';
  /** "Make your Keeper" opened itself once for a brand-new Keeper (this tab). */
  private makerOffered = false;
  /** HUD ticks since the world mounted, before the Glass is offered. */
  private makerWait = 0;
  /** The one gentle nudge: a lit dot on the Places button until the list is opened (existing saves). */
  lookNudge = false;
  /** Isometric runs slowly on this device (td-artopt offerClassic): a one-tap way back to Classic. */
  isoSlow = false;
  private readonly offIsoSlow = onIsoSlow(() => this.zone.run(() => { this.isoSlow = true; }));
  /** The slow-device card's primary: Classic graphics on this device, at once. */
  isoClassic(): void { setGraphics('classic'); this.isoSlow = false; }
  /** The open Places list carries the nudge line this once. */
  lookNudgeShown = false;
  /** The Keeper's chosen name (the vitals label), or '' for "Keeper". */
  keeperName = '';
  /** The satchel's paper-doll figure: the player's Keeper wearing what is worn now (a data URL, painted per change). */
  dollFigure = '';
  /** The pane the Keeper holds (0: none, no button). Re-read on the HUD tick. */
  slateTier: SlateTier = 0;
  private slateSub?: Subscription;
  private storageSub?: Subscription;
  private readonly storageHealth = inject(StorageHealthService);
  // ── The Lost Cabinets (docs/handoff/lost-cabinets.md) ──
  private readonly cabinets = inject(CabinetsService);
  private cabinetSub?: Subscription;
  /** The Slate's glass is held up (the HUD button pulses with its warmth). */
  scanning = false;
  /** What the glass reads now. */
  scanWarmth: Warmth = 'none';
  /** The pulse's period (s) for the HUD's CSS, 0 when quiet. */
  scanPeriod = 0;
  private scanPulseAt = 0;
  /** Cabinets the glass has shown this session (they stay drawn until the page goes). */
  private readonly shownCabinets = new Set<string>();
  /** Cabinets Glim has already said something about this session. */
  private readonly glimToldCabinet = new Set<string>();
  private cabinetMarksKey = '';
  /** The realm machines pushed to this engine, keyed by which are found (shared/cascade/realm-machines.model.ts). */
  private machineMarksKey = '';
  private readonly gamesLedger = inject(PlayLedgerService);
  /** Glim brightens for the bond's sense, or for a warm glass; one call carries both. */
  private bondBright = false;
  private cabinetBright = false;
  /** A level up anywhere this session: the Keeper's face lights up (keeper-paint.ts). */
  private joySub?: Subscription;
  private readonly levelUps = inject(LevelUpService);
  private readonly keeperLevels = inject(KeeperLevelService);
  private keeperLvSub?: Subscription;
  /** Where each hooked cast's bob sat (a catch bounty needs the water's column). */
  private readonly hookedAt = new Map<string, { liquid: string; col: number; row: number }>();

  constructor() {
    // Gear asks for a level (and some bases an attribute) before it goes on; already-worn pieces stay worn.
    this.inventory.setWearCheck(item => meetsRequirements(item, this.standing));
    // Hydration can swap the server canvas after the first callback. Wait until
    // the canvas that is actually on screen has a size, then draw into that one.
    afterNextRender(() => { this.keepAddress(); this.startWorld(); });
    // The hearth pill renders on the server too: its strings must exist before the engine does.
    this.i18n.register(HEARTH_I18N);
    this.i18n.register(WORLD_BOSSES_I18N);
    this.i18n.register(LORE_I18N);
    this.i18n.register(HUD_I18N);
    this.i18n.register(THUMB_I18N);
    this.i18n.register(RUNEWORDS_I18N);
    this.i18n.register(ASHGUARD_I18N);
    this.i18n.register(LANTERN_I18N);
    this.i18n.register(THORN_I18N);
    this.i18n.register(TOWN_TASKS_I18N);
    this.i18n.register(ACCOUNT_I18N);
    this.i18n.register(TOOLS_I18N);
    this.i18n.register(VAULT_STATION_I18N);
    this.i18n.register(SLATE_I18N);
    this.i18n.register(REALM_MACHINES_I18N);
    this.i18n.register(WORLD_CLOCK_I18N);
    this.i18n.register(DARK_I18N);
    this.i18n.register(SEAM_I18N);
    this.i18n.register(ZONES_I18N);
    this.i18n.register(REACH_I18N);
    this.i18n.register(WILDS_I18N);
    this.i18n.register(MARCHES_I18N);
    this.i18n.register(KEEPER_LOOK_I18N);
    this.i18n.register(PETS_I18N);
    this.i18n.register(CABINETS_I18N);
    this.i18n.register(LIVING_I18N);
    this.map.onTap = (col, row) => this.zone.run(() => this.mapTap(col, row));
    try { this.trackedPinId = localStorage.getItem(activeCharacterKey(TRACK_KEY, localStorage)) || null; } catch { /* nothing tracked */ }
  }
  private liveCanvas(): HTMLCanvasElement | null {
    const candidates = [this.canvas?.nativeElement, this.host.nativeElement.querySelector('canvas'), document.querySelector('main.play-mode canvas')];
    for (const canvas of candidates) {
      if (canvas instanceof HTMLCanvasElement && canvas.isConnected && canvas.clientWidth >= 2 && canvas.clientHeight >= 2) return canvas;
    }
    return null;
  }
  private startWorld(): void {
    if (!this.browser) return;
    this.hearthOpen = this.readHearthOpen();
    // The game is the screen: the site-wide backdrop (starfield canvas, pulsar,
    // sigil, runes) hides under this class and cosmic-engine.js parks its loops.
    document.body.classList.add(WORLD_ROUTE_CLASS);
    // Links inside a hosted page stay in the game (see panelLinkClick).
    this.placePanel.nativeElement.addEventListener('click', this.panelLinkClick, true);
    this.inventory.init();
    this.activity.init();
    this.homestead.start();
    // Lune watches her tables from here on: the tenth play hands the Slate over, wherever it was played.
    this.slate.init();
    this.slateSub = this.slate.awarded$.subscribe(() => { this.tickSlate(); this.message = this.t('slate.awarded'); });
    // A full device used to refuse pickups; now the save keeps going in memory
    // and the cloud, and the player is told once, gently (storage-health.service.ts).
    this.storageHealth.start();
    let toldStorage: string | null = null;
    this.storageSub = this.storageHealth.state$.subscribe(state => {
      if (state === 'ok' || state === toldStorage) return;
      toldStorage = state;
      const key = state === 'full'
        ? (this.store.attached ? 'play.hud.msg.storageFullCloud' : 'play.hud.msg.storageFull')
        : 'play.hud.msg.storageNearlyFull';
      this.zone.run(() => { this.message = this.t(key); });
    });
    // The Slate's phone apps that are places of their own (the Pets well, the Codex): fold the Slate, open the place.
    this.launchSub = new Subscription();
    this.launchSub.add(this.slate.close$.subscribe(() => this.zone.run(() => { if (this.panel?.kind === 'slate') this.closePanel(); })));
    this.launchSub.add(this.slate.petFelt$.subscribe(e => this.zone.run(() => this.petFelt(e))));
    // The Slate's Scan: holding the glass up folds the Slate so you can walk with it.
    this.cabinets.refresh();
    this.cabinetSub = this.cabinets.scanning$.subscribe(on => this.zone.run(() => this.scanChanged(on)));
    const saved = this.store.read(SAVE_KEY) as { era?: number; resetAt?: string | null; restored?: boolean } | null;
    this.restored = saved?.restored === true && saved.era === INVENTORY_ERA && saved.resetAt === this.store.readRaw(RESET_STAMP_KEY);
    this.economy.init();
    this.infusions.init();
    // Back where the Keeper last stood. A `?at=` link resolves after this and still wins.
    const play = this.playSave();
    const home = typeof play.town === 'string' && (REALM_TOWN_IDS as readonly string[]).includes(play.town) ? this.townFor(play.town as RealmTownId) : undefined;
    if (home) this.town = home;
    // One World: v2's claims and chests come across once (the grants are keyed; the marker makes it once).
    if (this.oneWorld) {
      const moved = this.worldMigration.run();
      if (moved && (moved.claims || moved.stacks || moved.gear)) setTimeout(() => this.zone.run(() => { this.message = this.t('play.world.migrated'); }), 600);
    }
    this.coinsKept = Number.isInteger(play.coins) && (play.coins as number) > 0 ? play.coins as number : 0;
    this.zone.runOutsideAngular(() => {
      this.room = new SocialRoom(snapshot => this.zone.run(() => this.roomChanged(snapshot)), {
        keepAlive: true, onEmote: emote => this.zone.run(() => this.roomEmote(emote)),
        onPartyKill: kill => this.zone.run(() => this.partyKilled(kill)),
        onPartyNote: note => this.zone.run(() => this.partyNoted(note)),
        idToken: () => this.hearthToken(),
        onWhisper: w => this.zone.run(() => this.whispered(w)),
        onSocialNote: note => this.zone.run(() => { if (note.kind === 'friend-added') this.logGame(this.t('play.social.nowFriends', { name: note.name })); }),
        // Protocol 5: straight to the engine (outside Angular: ~8 a second, nothing in the HUD changes).
        onCoopSnap: msg => (this.engine as unknown as { coopSnap?: (m: typeof msg) => void } | undefined)?.coopSnap?.(msg),
        onCoopHits: msg => (this.engine as unknown as { coopHits?: (m: typeof msg) => void } | undefined)?.coopHits?.(msg),
        onCoopPals: msg => (this.engine as unknown as { coopPals?: (m: typeof msg) => void } | undefined)?.coopPals?.(msg),
        // Protocol 6: a trade window closed; a request was declined (play/trade).
        onTradeEnd: end => this.zone.run(() => { void this.tradeHud?.ended(end); }),
        onTradeNote: note => this.zone.run(() => this.tradeHud?.declined(note.name)),
        // Protocol 7: the room's ground (a few times a minute; the engine lays it among the drops).
        onWorldGround: msg => this.zone.run(() => this.worldGround(msg)),
        // Protocol 8: the room reads this character's save; a settled trade's commit; the room's word on a drop.
        character: () => this.store.character,
        onTradeCommit: c => this.zone.run(() => { void this.tradeHud?.committed(c); }),
        onGroundNote: note => this.zone.run(() => { void this.tradeHud?.groundNoted(note); }),
        // Protocol 9: a world boss's omen, heard the world over (play/world/world-bosses.ts).
        onWorldOmen: omen => this.zone.run(() => this.worldOmen(omen)),
        // Protocol 10: the room paid this Keeper's XP and Gold (its commit is pulled back into the save).
        onWorldCredit: msg => this.zone.run(() => this.worldCredited(msg)),
        // Weather v1: the room's roll for the sky (shared/weather); no change detection, read on the next clock tick.
        onWorldWeather: weather => { this.roomWeather = { ...weather, at: Date.now() }; },
        // One live session per account: the room says another session of this account joined. If this one still holds
        // the save's lease it plays on (and takes the room back); otherwise the play shell shows "Play here?".
        onReplaced: () => { void this.session.hearthReplaced().then(still => this.zone.run(() => { if (still) this.ensureHearth(); })); },
      });
      this.mountEngine();
      // The realm the Keeper wakes in counts as its old hall (see noteVisit).
      if (REALM_TOWN_IDS.includes(this.town.id as RealmTownId)) this.noteVisit(`/world/realms/${this.town.id}`);
      this.bindFeel();
      // Only a change of `at` moves the world: a hosted page that writes its own query
      // (the Character hub's ?tab=) must not read as "no place open" and close itself.
      this.atSub = this.route.queryParamMap.pipe(map(params => params.get('at')), distinctUntilChanged())
        .subscribe(at => this.zone.run(() => this.applyAt(at)));
      // Cloud save replaced the Delve (another device's dig): rebuild it from the merged save.
      this.delveSub = this.delve.reloaded$.subscribe(() => this.engine?.setDelve(this.delve));
      // Cloud save merged another device's harvests: nodes re-read their regrowth.
      this.gatherSub = this.gatherSave.reloaded$.subscribe(() => this.engine?.setGathering(this.gatherSave));
      this.joySub = this.levelUps.events$.subscribe(() => { this.engine?.keeperFeel('happy', 1.4); this.companions.levelUp(); });
      // The Keeper's own level-up (Hunting XP on the Keeper curve): the fanfare banner, the light pillar, the badge.
      this.keeperLvSub = this.keeperLevels.events$.subscribe(event => this.zone.run(() => this.keeperLeveled(event)));
      // A save that passed milestones before they existed gets their one-time pay now (receipt first, never twice).
      queueMicrotask(() => this.zone.run(() => this.payMilestoneBacklog()));
      this.homeSub = this.homestead.hud$.subscribe(hud => { this.boughtBuilding = INCOME_RETIRED || hud.rows.some(row => row.owned > 0); });
      // After the caller's own line ("Ore gathered"): the grant announces before the caller writes it.
      this.routedSub = this.inventory.routed$.subscribe(routed => queueMicrotask(() => this.zone.run(() => this.onRouted(routed))));
      this.routedSub.add(this.inventory.gridMigrated$.subscribe(note => { if (note) this.gridNote = note; }));
      this.timer = setInterval(() => this.zone.run(() => { this.now = Date.now(); this.mountEngine(); this.pushStats(); this.refreshGuide(); this.tickAreaCard(); this.tickAbilities(); this.tickWhereabouts(); this.tickTasks(); this.tickMakerOffer(); this.tickPhonePose(); this.tickDelveV2(); this.drawMaps(); this.tickSlate(); this.tickScan(); this.tickClock(); this.tickWorld(); this.tickPartyTop(); this.refreshPile(); }), 200);
    });
  }
  /** The play view can be replaced once during hydration. Follow the live canvas. */
  private mountEngine(): void {
    const canvas = this.liveCanvas();
    if (!canvas || canvas === this.boundCanvas) return;
    this.engine?.destroy();
    this.boundCanvas = canvas;
    this.i18n.register(LIFE_I18N);
    this.i18n.register(DELVE_I18N);
    this.i18n.register(UNDERHEARTH_I18N);
    this.i18n.register(RIFT_I18N);
    this.i18n.register(FIRST_GOALS_I18N);
    this.i18n.register(TD_PROLOGUE_I18N);
    this.i18n.register(TD_UX_I18N);
    this.i18n.register(WORLD_I18N);
    this.i18n.register(CORPSE_I18N);
    this.i18n.register(ABILITIES_I18N);
    this.i18n.register(GAME_MENU_I18N);
    this.i18n.register(KEYS_I18N);
    this.i18n.register(FEEDBACK_I18N);
    this.i18n.register(FISHING_I18N);
    this.i18n.register(GATHER_I18N);
    this.i18n.register(GLIM_I18N);
    this.i18n.register(GLIM_BOND_I18N);
    this.i18n.register(GLIM_ALIVE_I18N);
    this.i18n.register(STORY_I18N);
    this.i18n.register(BOUNTIES_I18N);
    this.i18n.register(HEIGHTS_I18N);
    this.i18n.register(SOUND_I18N);
    this.i18n.register(LOOT_I18N);
    this.i18n.register(COLD_HEARTH_I18N);
    this.i18n.register(SPELLSTONES_I18N);
    this.i18n.register(GRAVE_I18N);
    this.i18n.register(SEXTON_I18N);
    this.i18n.register(ONE_WORLD_I18N);
    this.i18n.register(TRAVEL_MAP_I18N);
    this.keeperKey = ''; this.marksKey = '';
    // Top-down (docs/design/top-down.md): behind the `?td=1` gate, the Seamworks square is walked in the new
    // 3/4 view; same options and callbacks, so every panel, quest and service below keeps working.
    this.topDown = this.browser && topDownGate() && this.town.id === 'infernal';
    const makeEngine = this.topDown
      ? (c: HTMLCanvasElement, o: EngineOptions) => createTopDownEngine(c, o) as unknown as SeamworksEngine
      : (c: HTMLCanvasElement, o: EngineOptions) => new SeamworksEngine(c, o);
    this.engine = makeEngine(canvas, {
      assets: { keeper: this.art('keeper-base'), creature: this.art('rivet-maw'), ore: worldArtFor(CINDER_ORE_ID)?.src ?? '', blade: worldArtFor('basalt-edge')?.src ?? '' },
      art: key => worldArtFor(key)?.src ?? '',
      // Keeper name tags and their one line of chatter (world/life.i18n.ts).
      translate: key => this.i18n.translate(key),
      // Scene paintings follow the ArtScene convention: assets/images/<basename>-<width>.webp.
      scene: name => `assets/images/${name}-1536.webp`,
      town: this.town,
      // Pickups fly to the satchel's coin count, wherever the HUD layout put it. Read per pickup.
      satchelTarget: () => this.satchelPoint(),
      onInteract: (target: InteractionTarget) => this.zone.run(() => this.act(target)),
      onStation: station => this.zone.run(() => this.openStation(station)),
      // Top-down: a town task giver spoken to (E, a tap): the talk window, or false to open the stall as usual.
      onTalk: keeperId => this.zone.run(() => this.talkTo(keeperId)),
      onLoot: loot => this.zone.run(() => this.grantLoot(loot)),
      // Protocol 7: a piece of the room's ground was picked (it asks the room first; play/social/world-protocol.ts).
      onRoomTake: drop => this.zone.run(() => this.roomTake(drop)),
      // What a kill drops on top of its area's table (shared/loot/drop-tables.ts). Outside the zone: pure rolls.
      rollLoot: kill => this.loot.rollLoot(kill).map((drop, i) => lootEntry(drop, `loot${i}`)),
      // The corpse run's purse, walked over: its Gold comes home.
      onPurse: () => this.zone.run(() => {
        const gold = this.loot.recover();
        if (gold > 0) { this.message = this.t('play.loot.recovered', { n: gold }); this.sound.sfx('coin'); this.bump('.coin-count'); }
        this.pushPurse();
      }),
      // The Cold Hearth (shared/hearth, top-down): a fall's cost, the wake at the hearth, a hearth lit, the shrine.
      onFall: event => this.zone.run(() => this.tdFell(event)),
      onWoke: event => this.zone.run(() => this.tdWoke(event)),
      // S5: a Lanternwright's Rekindle stood the Keeper up where it fell: the purse comes home, the debt is forgiven.
      onRekindle: () => this.zone.run(() => this.tdRekindled()),
      onHearth: event => this.zone.run(() => this.hearthLit(event)),
      onShrine: event => this.zone.run(() => this.openShrine(event)),
      // An act's Waystone touched (td-sections.ts): recorded, then the land's stones (the Atlas).
      onWaystone: event => this.zone.run(() => this.openAtlas(event)),
      onWorldAction: event => this.zone.run(() => {
        const result = this.worldAction(event);
        // A generated Delve cell broke (it paid XP, or would have): the Board Herald's dig bounties count it.
        if (result !== false && event.node && event.xp > 0 && event.areaId === 'ember-delve') {
          this.bountyEvent({ kind: 'dig', node: event.node, row: Number(event.cellKey.split(',')[1]), token: event.cellKey });
        }
        return result;
      }),
      onDiscover: event => this.zone.run(() => this.discover(event)),
      onPlace: event => this.zone.run(() => this.placeFromSatchel(event)),
      onTakeBack: event => this.zone.run(() => this.takeToSatchel(event)),
      onUse: event => this.zone.run(() => this.useCell(event)),
      onBucket: event => this.zone.run(() => this.bucketSwap(event)),
      onFish: event => this.zone.run(() => this.fishHooked(event)),
      // The gathering skills (shared/gathering): each step of a fishing, chopping, lighting or cooking loop.
      onGather: event => this.zone.run(() => this.gathered(event)),
      onSky: event => this.zone.run(() => this.skySaw(event)),
      onKill: event => this.zone.run(() => this.hunted(event)),
      onCoopSnap: body => this.room?.coopSnap(body) ?? Promise.resolve(false),
      onCoopHits: body => this.room?.coopHits(body) ?? Promise.resolve(false),
      onCoopPals: body => this.room?.coopPals(body) ?? Promise.resolve(false),
      onCoopKill: kill => this.zone.run(() => this.coopKilled(kill)),
      // Protocol 10: the life the room keeps, the words for a refused blow, another Keeper's fall.
      onLife: body => this.room?.worldLife(body) ?? Promise.resolve(null),
      cueText: why => (why === 'far' || why === 'sight' || why === 'cap' || why === 'immune' ? this.t(`world.refuse.${why}`) : ''),
      onPeerDown: id => this.zone.run(() => this.peerFell(id)),
      onHeightFind: event => this.zone.run(() => this.heightFound(event)),
      onCabinet: event => this.zone.run(() => this.cabinetUsed(event)),
      // A realm machine (the Orrery Tumbler): found once, then played in the place panel.
      onMachine: event => this.zone.run(() => this.machineUsed(event)),
      // The Living World: a beetle or a moth caught with a swing (its drop, once a day per creature).
      onCatch: event => this.zone.run(() => this.critterCaught(event)),
      // One World: a Waystone seen, lit, or used (waystones.service.ts writes; the engine draws).
      onStone: event => this.zone.run(() => this.stoneEvent(event)),
      // The world's sounds: never through the zone (no change detection for a footstep).
      onSfx: cue => this.engineSfx(cue),
      // The tool in hand changed (held-tool.ts): a soft cue and the canvas key for tests. No change detection.
      onHeldTool: tool => this.heldToolSwapped(tool),
      // The pet did something (pet-brain.ts): XP, finds, toasts, Glim's word (companion-host.ts).
      onPet: event => this.zone.run(() => this.companions.onPet(event)),
      // A moment Glim reacts to (a dodge, a rare beam, a drop left lying).
      onGlimCue: cue => this.zone.run(() => this.companions.onGlimCue(cue)),
      // Lumvesh, the Seek (td-seek.ts): Glim's words for where it points.
      onSeek: answer => this.zone.run(() => { this.message = this.seekLine(answer); }),
      // Another Keeper tapped in the world (top-down, td-peers): their card.
      onPeerTap: peer => this.zone.run(() => this.peerTapped(peer)),
      // A corpse opened in the world (td-corpse): the loot still in it, and null once it is shut or gone.
      onCorpse: view => this.zone.run(() => {
        // A portrait phone (ui-pass-3 §A.4): a corpse opens the satchel on Nearby, never the small window over the HUD.
        if (view && this.thumb) { this.corpseEngine?.closeCorpse?.(); this.corpseView = null; this.openNearby(); return; }
        this.corpseView = view;
      }),
      // A shared ground item (protocol 6): the Keeper walked to it; reach for it.
      onGroundTap: id => this.zone.run(() => { void this.tradeHud?.pickup(id); }),
      onTakeOwnStack: (own, n) => this.zone.run(() => this.takeOwnStack(own, n)),
      onTakeShared: (id, qty) => this.zone.run(() => {
        const g = this.social.ground?.items.find(x => x.id === id);
        if (g?.sk) void this.tradeHud?.takeFromPile(id, qty ?? g.qty); else void this.tradeHud?.pickup(id);
      }),
      // A pile on the ground opened (td-ground-pile.ts): its RuneScape-style list.
      onPileOpen: pile => this.zone.run(() => this.openPile(pile)),
      // The Sexton's Count (shared/sexton): a stone read, the page in the dark, Barrow Door 1, the forty-first grave.
      onSexton: event => this.zone.run(() => this.sextonSaw(event.kind === 'stone' ? { kind: 'stone', n: event.n ?? 1 } : event.kind === 'page' ? { kind: 'page', dark: !!event.dark } : { kind: event.kind })),
      // Each player digs their own Delve: seed and dug cells from the save.
      delve: this.delve,
      // Gathering regrowth is measured from saved harvest times, so a reload keeps it.
      gathering: this.gatherSave,
      onState: (state: EngineState) => this.zone.run(() => {
        if (state.message !== this.state.message) this.message = '';
        // The Keeper fell: the corpse run (shared/loot). A share of the purse lies where they fell.
        if (state.defeated && !this.state.defeated) this.fallen(state);
        if (state.delve && !this.state.delve) this.refundOrphanChests();
        // At the shaft: is there a camp below to descend to? Asked once per arrival, not per frame.
        if (state.nearby === 'delve' && this.state.nearby !== 'delve') { this.campReady = !!this.engine?.hasDelveCamp(); this.anchorsReady = (this.engine?.delveAnchors().length ?? 0) > 0; }
        else if (state.nearby !== 'delve') this.campReady = false;
        this.state = state;
        // Fishing and liquids on the canvas, for tests and tools (the HUD says it in words).
        const el = this.canvas?.nativeElement;
        if (el) {
          el.setAttribute('data-fishing', state.fishing?.phase ?? (state.canFish ? `can:${state.canFish}` : ''));
          el.setAttribute('data-liquid', state.liquid?.in ?? '');
          // The fish under the water in view (fish-shadows.ts): "where are the fish?" — there.
          el.setAttribute('data-fish-shadows', String(state.fishShadows ?? 0));
          // Loot & combat (shared/loot): drops on the ground by rung, the aura, the marked creatures, the foe's pack.
          el.setAttribute('data-loot-drops', state.loot?.drops ?? '');
          el.setAttribute('data-loot-labels', state.loot?.labels ?? '');
          el.setAttribute('data-aura', state.loot?.aura ?? '');
          el.setAttribute('data-aura-debuffed', String(state.loot?.debuffed ?? 0));
          el.setAttribute('data-foe-pack', state.loot?.foe ?? '');
          el.setAttribute('data-purse', state.loot?.purse ? 'true' : 'false');
          el.setAttribute('data-tier', state.loot?.tier ?? '');
          el.setAttribute('data-kills', String(state.kills ?? 0));
          // The Underhearth (Phase 8): depth, the cart, the grapple, the furnace's fight.
          el.setAttribute('data-depth', state.depth === undefined ? '' : String(state.depth));
          el.setAttribute('data-biome', state.biome ?? '');
          el.setAttribute('data-riding', state.riding ? 'true' : 'false');
          el.setAttribute('data-grapple', state.grappling ?? '');
          el.setAttribute('data-furnace', state.furnace ? `${state.furnace.phase}:${state.furnace.vents}:${state.furnace.breathing ? 1 : 0}` : '');
          // The realm Delves behind the Rift Gates: which realm, the ink tide, ink-blind, under a mirror.
          el.setAttribute('data-realm', state.realm ? `${state.realm.id}:${state.realm.tide ?? 'open'}` : '');
          // The Root Deeps: holes waiting/grown back; the Prism Mines: beams and cells of solid light.
          el.setAttribute('data-realm-rule', !state.realm ? '' : state.realm.regrowing !== undefined ? `${state.realm.regrowing}/${state.realm.regrown ?? 0}` : state.realm.beams !== undefined ? `${state.realm.beams}/${state.realm.bridges ?? 0}`
            // The Orrery Wells: the Keeper's down, how often it turned, the Fallen Ephemeris's state.
            : state.realm.down !== undefined ? `${state.realm.down}/${state.realm.flips ?? 0}/${state.realm.ephemeris ?? ''}` : '');
          // Which way the Keeper falls (pets and any follower hang from it; engine/celestial.ts).
          el.setAttribute('data-gravity', state.gravity === -1 ? 'up' : 'down');
          el.setAttribute('data-ink-blind', state.realm?.inkBlind ? 'true' : 'false');
          // The world clock's nodes and creatures out here now ("moonwake,eclipse-glass,ink-lantern").
          el.setAttribute('data-timed', state.timed ?? '');
          // One World: the world, the region under the Keeper, the stone in reach (id:lit:charge), the hour.
          el.setAttribute('data-world', state.world ?? '');
          el.setAttribute('data-region', state.region ?? '');
          el.setAttribute('data-stone', state.stone ? `${state.stone.id}:${state.stone.lit ? 'lit' : 'dark'}:${state.stone.charge.toFixed(2)}` : '');
          el.setAttribute('data-hour', this.oneWorld ? this.hour.toFixed(1) : '');
        }
        this.soundScene(state);
        // Presence: top-down, the area id (a continent or a floor) and the way the Keeper faces; it goes in `zone` too,
        // so a v1 room (no protocol-2 fields) still lines Keepers up by area. Side view: the WORLD, or the area's name.
        const td = this.topDown ? (this.engine as unknown as { peerPresence?: () => { area: string; x: number; y: number; face: 1 | -1; dir: 'side' | 'down' | 'up'; moving: boolean }; peersOnScreen?: () => { name: string; x: number; y: number; waving: boolean }[]; selfWaving?: boolean; palsPresence?: () => string; gatePresence?: () => string; statusPresence?: () => string } | undefined) : undefined;
        const here = td?.peerPresence?.();
        if (here) {
          // Life for the party frames, in twentieths of the most (a regenerating Keeper does not send every point).
          const maxHp = Math.max(1, Math.round(this.tdMaxHp)), hp = Math.round(Math.round(Math.max(0, Math.min(1, state.hp / maxHp)) * 20) / 20 * maxHp);
          this.room?.update(here.x, here.y, here.area, here.face, here.moving ? 'run' : 'idle', { area: here.area, dir: here.dir, moving: here.moving, hp, maxHp, pals: td?.palsPresence?.() ?? '', gate: td?.gatePresence?.() ?? '', sts: td?.statusPresence?.() ?? '' });
          if (el) {
            el.setAttribute('data-peers', (td?.peersOnScreen?.() ?? []).map(p => `${p.name}@${p.x},${p.y}${p.waving ? '~' : ''}`).join(';'));
            el.setAttribute('data-self-waving', td?.selfWaving ? 'true' : 'false');
          }
        } else this.room?.update(state.x, state.y, state.world || state.area || 'Basalt Seamworks', state.facing === -1 ? -1 : 1, state.animation ?? 'idle');
      }),
    });
    this.engine.setHomesteadView(this.homestead.scene);
    this.statsKey = '';
    this.cabinetMarksKey = ''; this.cabinetBright = false; this.machineMarksKey = '';
    this.loadoutKey = ''; this.lookPushKey = '';
    this.toolKey = ''; this.heldToolsKey = '';
    this.canvas?.nativeElement.setAttribute('data-keeper-held', '');
    this.engine.setPlaceable(this.placing);
    // A fresh engine gets the sky at once (not on the next world second).
    this.clockSecond = -1; this.tickClock();
    this.sync();
    this.engine.setPeers(this.peersFor(this.social));
    this.engine.setChat(this.social.messages, this.social.id);
    this.heightsSub?.unsubscribe();
    this.heightsSub = this.heights.found$.subscribe(found => this.engine?.setHeightsFound(found));
    this.heights.refresh();
    this.hearthSub?.unsubscribe();
    if (this.topDown) this.hearthSub = this.hearth.state$.subscribe(h => this.tdHearth?.setHearths?.({ lit: h.lit, wake: h.wake, blessings: h.blessings.length }));
    // The screenshot specs' hook (`?fxstones=1`, only under an automated browser): Soul, blanks, grave-goods.
    this.unStonesHook(); this.unStonesHook = this.topDown ? installStonesHook({ stones: this.spellstones, inventory: this.inventory }) : () => undefined;
    // The grid's e2e hook (`?fxgrid=1`, automated browsers only): a pickup through the real path, and a Vault move away from a Vault.
    if (typeof navigator !== 'undefined' && navigator.webdriver && /[?&]fxgrid=1\b/.test(location.search)) {
      let n = 0;
      (window as unknown as Record<string, unknown>)['__tdGrid'] = {
        pickup: (def: string) => this.zone.run(() => this.collectGear(`fx-grid-${Date.now().toString(36)}-${++n}`, { item: { definitionId: def, rarity: 'rare', unique: false, level: 3 } })),
        toVault: (id: string) => this.inventory.moveTo({ kind: 'instance', ids: [id] }, { container: 'general-1', cell: 0 }),
        // A stack arriving (as a catch, a cooked meal or a pickup would): the item hotkeys fill again by themselves.
        stack: (key: string, qty: number) => this.zone.run(() => this.inventory.grantStack(`fx-grid:${key}:${Date.now().toString(36)}:${++n}`, key, qty)),
      };
    }
    this.bindPointer(canvas);
    this.engine.start();
    if (this.panel && this.panel.kind !== 'slate') this.engine.setPaused(true);
    if (this.oneWorld) {
      // The Waystones read the world through this view; the Keeper logs in where they last stood (a deep link wins).
      this.waystones.attach(this.waystoneHost);
      this.engine.setStoneState(this.waystones.litSet(), this.waystones.seenSet());
      this.tickWorld();
      // Hydration can swap the canvas (and the engine) once: every mount in the first seconds of the visit resumes.
      if (!this.resumed || Date.now() - this.openedAt < 8000) this.resume();
    }
    if (this.pendingAt) { const at = this.pendingAt; this.pendingAt = null; this.applyAt(at); }
  }
  /**
   * Click/tap to walk and to interact, hover to highlight. Bound outside the
   * zone: a pointermove per frame must not run change detection. Anything that
   * changes component state comes back in through the engine callbacks, which
   * already re-enter the zone.
   */
  private bindPointer(canvas: HTMLCanvasElement): void {
    this.unbindPointer?.();
    this.zone.runOutsideAngular(() => {
      const move = (event: PointerEvent): void => {
        if (!this.engine || this.panel) return;
        // Smart cursor (Terraria): in a delve the mouse aims wherever it is; a finger aims while it is down.
        if (this.state.delve && (event.pointerType === 'mouse' || held)) this.engine.aimAt(event.clientX, event.clientY);
        if (event.pointerType !== 'mouse') return;
        const station = this.engine.pick(event.clientX, event.clientY).station;
        this.engine.setHover(station?.id ?? null);
        canvas.style.cursor = station ? 'pointer' : '';
        this.showTip(station, event.clientX, event.clientY);
      };
      const leave = (event: PointerEvent): void => {
        if (event.pointerType !== 'mouse') return;
        this.engine?.setHover(null); this.engine?.clearPointer(); this.engine?.clearAim(); canvas.style.cursor = ''; this.showTip(null, 0, 0);
      };
      // Touch has no hover: light the touched station and show its name card
      // for a beat, so a tap reads as "going there" before the Keeper arrives.
      const down = (event: PointerEvent): void => {
        if (event.pointerType === 'mouse' || !this.engine || this.panel) return;
        const station = this.engine.pick(event.clientX, event.clientY).station;
        if (!station) return;
        this.engine.setHover(station.id);
        this.showTip(station, event.clientX, event.clientY);
        if (this.tipTimer) clearTimeout(this.tipTimer);
        this.tipTimer = setTimeout(() => { this.engine?.setHover(null); this.showTip(null, 0, 0); }, TOUCH_TIP_MS);
      };
      // Delves, held use (Terraria): hold the left button (or a finger, with the pick) on a
      // cell to keep mining it at the tool's pace; hold the right button (or a finger, with a
      // placeable chosen) and drag to place along the way. A press on a placed thing takes it back.
      let held = false;
      /** The press that just ended did something: the click that follows it does not do it again. */
      let acted = false;
      const pressStart = (event: PointerEvent): void => {
        acted = false;
        if (!this.engine || this.panel || !this.state.delve || (event.button !== 0 && event.button !== 2)) return;
        const place = event.button === 2 || (event.pointerType !== 'mouse' && this.touchTool === 'place' && !!this.engine.placeable);
        held = true;
        try { canvas.setPointerCapture(event.pointerId); } catch { /* a synthetic pointer: no capture */ }
        this.zone.run(() => this.engine?.useHold(event.clientX, event.clientY, place ? 'place' : 'dig'));
      };
      const pressEnd = (event: PointerEvent): void => {
        if (!held) return;
        held = false;
        acted = (this.engine?.useRelease() ?? 0) > 0;
        if (event.pointerType !== 'mouse') this.engine?.clearAim();
      };
      // The right button's work is done on press (above); the menu never opens over the world.
      const context = (event: MouseEvent): void => { if (this.state.delve) event.preventDefault(); };
      // The kind of pointer that started the press: a tap, unlike a mouse click, follows the touch tool.
      let tapped = false;
      const note = (event: PointerEvent): void => { tapped = event.pointerType !== 'mouse'; };
      const click = (event: MouseEvent): void => {
        if (!this.engine || this.panel || this.state.defeated) return;
        // The top-down world takes its own taps (td-engine tap(): a creature, another Keeper, a corpse, a tree, the
        // nearest stall, else a walk). This handler is the side view's: left running it walked the Keeper to a stall
        // under the finger AFTER the engine had opened a Keeper's card (the bug "tapping another Keeper walks me into an
        // NPC's dialogue"), and cut a corpse tap's walk short.
        if (this.topDown) return;
        // The press already mined, placed or took back: the click does not do it twice.
        if (acted) { acted = false; return; }
        // A tap with a placeable chosen places it on that cell (or takes back what is there);
        // out of reach, the Keeper walks toward it instead of digging it.
        if (tapped && this.state.delve && this.touchTool === 'place' && this.engine.placeable) {
          if (this.zone.run(() => this.engine?.placeAtClient(event.clientX, event.clientY))) return;
          this.engine.moveTo(this.engine.pick(event.clientX, event.clientY).x);
          return;
        }
        // A drop's name plate (or the drop) under the tap: pick it up, or walk to it (shared/loot).
        if (this.zone.run(() => this.engine?.pickDrop(event.clientX, event.clientY))) return;
        if (this.engine.strikeAt(event.clientX, event.clientY)) return;
        const hit = this.engine.pick(event.clientX, event.clientY);
        // The Homestead Forge strikes where it is clicked, without walking there.
        if (hit.station && this.homestead.scene.interact(this.state.areaId ?? '', hit.station.id)) return;
        if (hit.station) this.engine.goToStation(hit.station.id);
        else this.engine.moveTo(hit.x);
      };
      canvas.addEventListener('pointermove', move);
      canvas.addEventListener('pointerleave', leave);
      canvas.addEventListener('pointerdown', down);
      canvas.addEventListener('pointerdown', note);
      canvas.addEventListener('click', click);
      canvas.addEventListener('pointerdown', pressStart);
      canvas.addEventListener('pointerup', pressEnd);
      canvas.addEventListener('pointercancel', pressEnd);
      canvas.addEventListener('contextmenu', context);
      this.unbindPointer = () => {
        this.engine?.useRelease();
        canvas.removeEventListener('pointermove', move);
        canvas.removeEventListener('pointerleave', leave);
        canvas.removeEventListener('pointerdown', down);
        canvas.removeEventListener('pointerdown', note);
        canvas.removeEventListener('click', click);
        canvas.removeEventListener('pointerdown', pressStart);
        canvas.removeEventListener('pointerup', pressEnd);
        canvas.removeEventListener('pointercancel', pressEnd);
        canvas.removeEventListener('contextmenu', context);
      };
    });
  }
  /**
   * The station name card beside the pointer. Written straight to the DOM:
   * it moves with every pointermove, which must not run change detection.
   */
  private showTip(station: StationDef | null, clientX: number, clientY: number): void {
    const tip = this.stationTip?.nativeElement;
    if (!tip) return;
    if (!station || this.panel) {
      if (this.tipStation !== null) { tip.hidden = true; this.tipStation = null; }
      return;
    }
    if (this.tipStation !== station.id) {
      this.tipStation = station.id;
      const name = tip.querySelector('b'); const blurb = tip.querySelector('small');
      if (name) name.textContent = titleCase(station.label);
      if (blurb) blurb.textContent = station.blurb ?? '';
      tip.hidden = false;
    }
    const stage = (this.host.nativeElement as HTMLElement).getBoundingClientRect();
    const x = Math.min(Math.max(clientX - stage.left + 16, 8), stage.width - 248);
    const y = Math.max(clientY - stage.top - 64, 72);
    tip.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
  }
  /** Pop a satchel number when a pickup lands. Web Animations, so a burst of
   *  pickups restarts the pop instead of queueing class toggles. */
  private bump(selector: string): void {
    if (this.reducedMotion) return;
    const el = this.host.nativeElement.querySelector(selector) as HTMLElement | null;
    el?.animate(
      [{ transform: 'scale(1)' }, { transform: 'scale(1.45)', color: '#ffe08a', offset: .35 }, { transform: 'scale(1)' }],
      { duration: 420, easing: 'cubic-bezier(.22, 1, .36, 1)' },
    );
  }
  /**
   * A monster's material drop reached the Keeper. The grant id is the engine's
   * drop id (session uuid : kill count : drop-table entry), so a pickup the
   * engine reports twice is still one grant. Refused → the drop stays on the
   * floor and the Keeper is told why.
   */
  private collectMaterial(dropId: string, material: string, quantity: number): boolean {
    // A full satchel refuses the pickup: it stays on the ground (docs/design/inventory-grid.md §2.4).
    if (!this.inventory.hasStackOp(`seamworks-loot:${dropId}`) && !this.inventory.canTakeStack(material, quantity)) return this.satchelFull();
    // Ore trains Mining like a vein does: one gateway write grants the ore and the XP together.
    if (miningTierFor(material)) {
      const result = this.skillActions.act({
        mutationId: `seamworks-loot:${dropId}`, skill: 'mining', xp: ORE_PICKUP_XP, materialId: material, qty: quantity,
        locationId: this.worldLocation(this.state.areaId ?? this.town.id),
      });
      if (!result.ok) {
        this.message = this.t('play.hud.msg.pickupFailed');
        return false;
      }
    } else if (!this.inventory.grantStack(`seamworks-loot:${dropId}`, material, quantity)) {
      this.message = this.t('play.hud.msg.pickupFailed');
      return false;
    }
    const name = materialDisplay(material)?.name ?? titleCase(material.replace(/-/g, ' '));
    this.gotItem(quantity, name, material);
    this.bump(material === CINDER_ORE_ID ? '.ore-count' : material === EMBER_RESIDUE_ID ? '.ember-count' : '.satchel .clasp span');
    return true;
  }
  /**
   * A coin drop reached the Keeper: the coins go to the Gold purse (once per
   * drop id) and onto the satchel's kept count, saved with the town.
   */
  private collectCoins(dropId: string, coins: number, pays = false): boolean {
    if (this.creditedDrops.has(dropId)) return true;
    this.creditedDrops.add(dropId);
    // Gold Find (worn gear, Forge Power, a Gold potion) raises the pile on the way in; the satchel's count keeps what
    // the purse actually took. Protocol 10: the room pays a pile from its ground — this screen asks for its number.
    const paid = pays ? this.economy.huntGoldFor(coins) : this.economy.earnHuntGold(coins);
    if (pays) this.creditAsk({ id: dropId, n: paid }, false);
    this.coinsKept += paid || coins;
    this.writePlay({ coins: this.coinsKept });
    this.bump('.coin-count');
    this.sound.sfx('coin');
    return true;
  }
  /**
   * A gear or rune drop reached the Keeper: LootService mints it (the roll is
   * frozen then) or grants the rune. False leaves it shining on the ground.
   */
  /** A pickup lands (a drop walked over or tapped, a corpse's, the room's): gear, a rune, a Gold pile, a material. False: it stays. */
  private grantLoot(loot: { id: string; coins: number; own?: string; ore: number; material?: string; item?: { definitionId: string; rarity: LootRarity; unique: boolean; level?: number }; rune?: string; pays?: boolean }): boolean {
    if (loot.own) return this.reclaimOwn(loot.own);
    return loot.item || loot.rune ? this.collectGear(loot.id, loot)
      : (loot.coins > 0 ? this.collectCoins(loot.id, loot.coins, loot.pays === true) : true)
      && (loot.ore === 0 || this.collectMaterial(loot.id, loot.material ?? CINDER_ORE_ID, loot.ore));
  }
  private collectGear(dropId: string, loot: { item?: { definitionId: string; rarity: LootRarity; unique: boolean; level?: number }; rune?: string }): boolean {
    this.inventory.lastRefusal = null;
    const got = this.loot.grantDrop(dropId, loot);
    if (!got) return this.inventory.lastRefusal === 'full' ? this.satchelFull() : false;
    if (typeof got === 'object') { const p = this.inventory.snapshot.grid.bag.pieces.find(x => x.ids.includes(got.id)); if (p) this.markNew([p.key]); }
    this.sound.sfx('pickup');
    this.pulseSatchel();
    return true;
  }
  /** The Keeper fell: the tier's share of the purse lies where they fell (the corpse run). */
  private fallen(state: EngineState): void {
    if (!this.browser) return;
    this.fallGold = this.loot.fall(state.areaId ?? this.town.id, state.x ?? 0, state.y ?? 0);
    this.pushPurse();
  }
  /** The top-down engine's Cold Hearth members (td-hearth.ts). */
  private get tdHearth(): { setHearths?: (s: { lit: readonly string[]; wake: string | null; blessings: number }) => void } | undefined {
    return this.topDown ? this.engine as unknown as { setHearths?: (s: { lit: readonly string[]; wake: string | null; blessings: number }) => void } : undefined;
  }
  /** The Keeper fell (top-down): the Cold Hearth takes the fall's cost; the purse lies where they fell. */
  private tdFell(event: { area: string; x: number; y: number }): void {
    if (!this.browser) return;
    this.wakeCard = null;
    this.lastFall = this.hearth.fall(event, skillXp(this.activity.snapshot.progress, 'hunting'));
    this.fallGold = this.lastFall.gold;
    this.pushPurse();
  }
  /** The Keeper woke at a hearth (or the square): the wake card says where, and what the fall cost. */
  private tdWoke(event: { hearth: string | null; town: string }): void {
    const fall = this.lastFall ?? { grace: true, gold: 0, debt: 0, debtTotal: this.hearth.state.debt, blessed: 0 };
    this.lastFall = null;
    this.wakeCard = { town: event.town, hearth: !!event.hearth, fall };
    this.sound.sfx('glim');
    clearTimeout(this.wakeTimer);
    this.wakeTimer = setTimeout(() => this.zone.run(() => { this.wakeCard = null; }), 12000);
  }
  /** S5: Rekindle undid the fall — its purse back in hand, its debt forgiven, no wake card. */
  private tdRekindled(): void {
    if (!this.browser) return;
    const fall = this.lastFall ?? this.wakeCard?.fall ?? null;
    this.lastFall = null; this.wakeCard = null;
    const gold = this.loot.recover();
    if (fall && !fall.grace && fall.debt > 0) this.hearth.forgive(fall.debt);
    this.message = this.t('play.rekindled', { n: gold });
    this.sound.sfx('revive');
    this.pushPurse();
  }
  /** A hearth lit by the Keeper's hand: it is the wake point now. */
  private hearthLit(event: { id: string; town: string; capital: boolean }): void {
    const { first } = this.hearth.light(event.id);
    this.message = this.t(first ? 'play.coldHearth.lit.first' : 'play.coldHearth.lit.again', { town: event.town });
    this.sound.sfx(first ? 'five' : 'tap');
    if (first) this.toastLoot(this.t('play.coldHearth.lit.glim'));
  }
  /** A capital's Hearth Shrine: the five blessings in the place panel. */
  private openShrine(event: { id: string; town: string }): void {
    if (!this.browser) return;
    this.showPanel({ kind: 'shrine', stationId: event.id, title: this.t('play.coldHearth.shrine.title'), kicker: event.town });
  }
  /** The Ember debt still owed (Hunting XP), for the HUD and the sheet. */
  readonly graceLevel = HEARTH_GRACE_LEVEL;
  get emberDebt(): number { return this.topDown ? this.hearth.state.debt : 0; }
  /** Hand the engine the purse (it lies only in the area it fell in). */
  private pushPurse(): void {
    const p = this.loot.state.purse;
    this.engine?.setFallenPurse(p ? { area: p.area, x: p.x, y: p.y, gold: p.gold } : null);
  }
  /** Loot & combat rules (aura, resists, difficulty, filter) to the engine when they change. */
  private pushRules(): void {
    if (!this.engine || !this.browser) return;
    const rules = this.loot.combatRules();
    const key = JSON.stringify(rules);
    if (key === this.rulesKey) return;
    const first = !this.rulesKey;
    this.rulesKey = key;
    this.engine.setCombatRules({ tier: rules.tier, seed: rules.seed, aura: rules.aura, resists: rules.resists, filter: rules.filter });
    if (first) this.pushPurse();
  }
  private playSave(): { town?: unknown; coins?: unknown; td?: unknown; tdAt?: unknown } {
    const raw = this.store.read(PLAY_KEY);
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as { town?: unknown; coins?: unknown; td?: unknown; tdAt?: unknown } : {};
  }
  /**
   * The top-down Keeper's last place (owner 2026-10-20: "not saving in my last location"): kept in PLAY_KEY beside the
   * town (device-local, like the side view's), written every two seconds when it changed by a tile with its time
   * (`tdAt`), restored once. The same place is offered to WhereaboutsService, which syncs it per character at most
   * about once a minute (owner 2026-10-21: the place follows the character across devices); the wake place is the
   * newer of the two.
   */
  private tdSavedAt = 0;
  private tdSavedKey = '';
  private tdRestored = false;
  private tickWhereabouts(): void {
    if (!this.topDown || !this.browser) return;
    const e = this.engine as unknown as { whereabouts?: { continent: string; level: string; x: number; y: number }; restoreWhereabouts?: (w: unknown) => boolean } | undefined;
    if (!e?.whereabouts) return;
    if (!this.tdRestored) {
      this.tdRestored = true;
      const saved = this.whereabouts.wakePlace(this.playSave() as { td?: unknown; tdAt?: unknown });
      // A deep link (?at=) means go there, not back.
      if (saved && !this.route.snapshot.queryParamMap.get('at')) e.restoreWhereabouts?.(saved);
      return;
    }
    if (Date.now() - this.tdSavedAt < 2000) return;
    this.tdSavedAt = Date.now();
    const w = e.whereabouts, key = `${w.continent}|${w.level}|${Math.round(w.x / 16)}|${Math.round(w.y / 16)}`;
    if (key === this.tdSavedKey) return;
    this.tdSavedKey = key;
    const at = Date.now();
    this.store.write(PLAY_KEY, { ...this.playSave(), td: w, tdAt: at });
    this.whereabouts.note(w, at);
  }
  /** Merge a change into PLAY_KEY; a write that changes nothing is skipped. */
  private writePlay(patch: { town?: RealmTownId; coins?: number }): void {
    if (!this.browser) return;
    const before = this.playSave();
    const next = { ...before, ...patch };
    if (patch.town && patch.town !== before.town) this.noteVisit(`/world/realms/${patch.town}`);
    if (next.town === before.town && next.coins === before.coins) return;
    this.store.write(PLAY_KEY, next);
  }
  /**
   * Page-visit quests ("open the Codex", "walk the five realm halls") were
   * written when those were pages. In the game-only shell they are panels and
   * towns, so opening a panel records its old URL and reaching a realm town
   * records that realm's hall, through the same ledger NavigationEnd fed.
   */
  private noteVisit(path: string | undefined): void {
    if (!path) return;
    this.questBoard.addToSet('pages', path);
    this.hallEggs.noteHall(path);
    this.secrets.visit(path);
  }
  /** A world boss rose, fell or left: its omen line (and, when it stands far above this Keeper, the danger word). */
  private worldOmen(omen: RoomWorldOmen): void {
    const key = omenKey(omen.boss, omen.at), line = this.t(key);
    if (line === key) return;
    // S10: a weather-born world boss rising — Glim says what it sees (its line, once per rising).
    if (omen.at === 'rise' && this.glimVoice.met) { const gk = `play.worldBoss.${omen.boss}.glim`; if (this.t(gk) !== gk) this.glimVoice.bond({ id: `wb-rise-${omen.boss}-${Math.floor(Date.now() / 600000)}`, key: gk }); }
    const danger = omen.at === 'rise' && omen.level > Math.max(1, this.huntingLevel || 1) + 3;
    this.toastLoot(danger ? `${line} (${this.t('play.zone.danger')})` : line);
  }
  private toastLoot(text: string, art?: string): void {
    this.logGame(text);
    const key = ++this.toastKey;
    this.lootToasts = [...this.lootToasts, { key, text, ...(art ? { art } : {}) }].slice(-3);
    setTimeout(() => { this.lootToasts = this.lootToasts.filter(toast => toast.key !== key); }, 1800);
  }

  // ── World feel: sound, the Satchel's pulse, the craft's flight (docs/handoff/world-feel.md) ──

  /** The sound waits for the first tap; a craft at a bench flies to the Satchel; the old cues follow the mute. */
  private bindFeel(): void {
    this.releaseSound = this.sound.arm();
    this.feelSub = this.feel.crafted$.subscribe(event => this.zone.run(() => this.craftedFx(event)));
    // The station chimes, rarity stingers and the level-up ding are older, separate voices:
    // the world's Effects slider at zero (or Mute all) quiets them too while the world is open.
    this.soundSub = this.sound.settings$.subscribe(s => {
      const quiet = s.muted || s.effects <= 0;
      this.levelAudio.setMuted(quiet); this.forgeAudio.setMuted(quiet); this.rarityAudio.setMuted(quiet);
    });
    // A soft tick under every HUD button (never the canvas: the world has its own sounds).
    this.zone.runOutsideAngular(() => {
      const host = this.host.nativeElement as HTMLElement;
      const tap = (event: Event): void => {
        const el = event.target as Element | null;
        if (el?.closest?.('button, [role="button"], input[type="checkbox"]')) this.sound.sfx('tap');
      };
      host.addEventListener('click', tap, { capture: true, passive: true });
      this.unbindTap = () => host.removeEventListener('click', tap, { capture: true });
    });
  }
  private unbindTap: (() => void) | null = null;
  private unbindFeel(): void {
    this.releaseSound?.(); this.releaseSound = null;
    this.feelSub?.unsubscribe(); this.soundSub?.unsubscribe();
    this.unbindTap?.(); this.unbindTap = null;
    if (this.craftToastTimer) clearTimeout(this.craftToastTimer);
    // The other pages keep their own sound choices.
    this.levelAudio.setMuted(false); this.forgeAudio.setMuted(false); this.rarityAudio.setMuted(false);
  }
  /** The realm whose music and ground this is: a realm Delve's own, else the town's. */
  private soundRealm(state: EngineState = this.state): RealmId {
    const id = state.realm?.id ?? this.town.realm;
    return (REALM_IDS as readonly string[]).includes(id) ? id as RealmId : 'infernal';
  }
  /** The engine made a sound: give it its material (a cell's, or the town street's). */
  private engineSfx(cue: EngineSfx): void {
    const material = cue.node ? materialOf(cue.node) : TOWN_GROUND[this.soundRealm()] ?? 'stone';
    this.sound.sfx(cue.kind, { material, ...(cue.pitch ? { pitch: cue.pitch } : {}) });
    // The landed fish reached the Keeper: into the Satchel it goes.
    if (cue.kind === 'catch') this.zone.run(() => this.pulseSatchel());
  }
  /** What the world sounds like here, from the last report (the service ignores a repeat). */
  private soundScene(state: EngineState): void {
    if (!this.browser) return;
    this.sound.setScene({
      realm: this.soundRealm(state),
      // One World: the beds go by band (§1.2): the surface plays the town's, the underground the Delve's.
      delve: !!state.delve && !(state.world && state.region !== 'ember-delve'),
      boss: !!state.boss && state.enemyHp > 0,
      // The world clock's hour, not the device's: every player hears the same night (shared/world-clock).
      hour: this.clock.time().hour,
      eclipse: !!this.skyNow?.eclipseOn && !state.delve,
      water: !!state.near?.water || state.liquid?.in === 'water',
      lava: !!state.near?.lava || state.liquid?.in === 'lava',
      ink: !!state.near?.ink,
      glim: this.glimVoice.met,
    });
  }
  /**
   * Something entered the Satchel: "+N name" rises from the banner slot (with
   * its picture when it has one), the Satchel pulses, and a blip sounds — a
   * quick run of pickups climbs a little scale.
   */
  private gotItem(qty: number, name: string, id?: string): void {
    this.toastLoot(`+${qty} ${name}`, id ? this.art(id) || undefined : undefined);
    const now = Date.now();
    this.pickupRun = now - this.pickupRun.at < 900 ? { n: Math.min(this.pickupRun.n + 1, 7), at: now } : { n: 0, at: now };
    this.sound.sfx('pickup', { pitch: [0, 2, 4, 7, 9, 12, 14, 16][this.pickupRun.n] });
    this.pulseSatchel();
  }
  /** The Satchel button glows and swells once (reduced motion: the count is enough). */
  private pulseSatchel(): void {
    this.satchelPulses++;
    const clasp = (this.host.nativeElement as HTMLElement).querySelector('.satchel .clasp') as HTMLElement | null;
    if (!clasp) return;
    clasp.setAttribute('data-pulse', String(this.satchelPulses));
    if (this.reducedMotion) return;
    clasp.animate(
      [{ transform: 'scale(1)', filter: 'none' }, { transform: 'scale(1.12)', filter: 'drop-shadow(0 0 6px var(--adventure-ember))', offset: .35 }, { transform: 'scale(1)', filter: 'none' }],
      { duration: 520, easing: 'cubic-bezier(.22, 1, .36, 1)' },
    );
  }
  /**
   * A bench made something (WorldFeelBus): it pops above the bench's reward
   * card with a sparkle, flies to the Satchel, and a toast says where it went
   * with one Open. Owner: "when crafting, where do the items go?" — here.
   */
  private craftedFx(event: CraftedFeel): void {
    if (!this.browser) return;
    this.sound.sfx('craft');
    const name = event.qty > 1 ? `${event.name} ×${event.qty}` : event.name;
    this.craftToast = { key: ++this.toastKey, name };
    if (this.craftToastTimer) clearTimeout(this.craftToastTimer);
    this.craftToastTimer = setTimeout(() => { this.craftToast = null; }, 6500);
    if (this.panel) this.pulseOnClose = true; else this.pulseSatchel();
    this.flyCrafted(event);
  }
  /** The flight itself: a pixel icon from the bench's reward (or the panel's middle) to the Satchel. */
  private flyCrafted(event: CraftedFeel): void {
    const stage = (this.host.nativeElement as HTMLElement).querySelector('.stage') as HTMLElement | null;
    const clasp = stage?.querySelector('.satchel .clasp') as HTMLElement | null;
    if (!stage || !clasp) return;
    const box = stage.getBoundingClientRect();
    const from = (stage.querySelector('.place:not([hidden]) app-reward-pop') ?? stage.querySelector('.place:not([hidden]) .place-body')) as HTMLElement | null;
    const a = from?.getBoundingClientRect(), b = clasp.getBoundingClientRect();
    const sx = a && a.width ? a.left + a.width / 2 - box.left : box.width / 2, sy = a && a.height ? a.top + Math.min(a.height / 2, 80) - box.top : box.height / 2;
    const ex = b.left + b.width / 2 - box.left, ey = b.top + b.height / 2 - box.top;
    const el = document.createElement('div');
    el.className = 'craft-fly';
    el.setAttribute('aria-hidden', 'true');
    el.setAttribute('data-item', event.itemId);
    if (event.art) { const img = document.createElement('img'); img.src = event.art; img.alt = ''; el.appendChild(img); }
    else el.textContent = event.name.slice(0, 2);
    // Inline (Angular's encapsulated CSS skips nodes it did not render): a framed pixel icon with a sparkle.
    el.style.cssText = `position:absolute;z-index:8;left:${sx}px;top:${sy}px;width:52px;height:52px;display:grid;place-items:center;pointer-events:none;`
      + 'transform:translate(-50%,-50%);border:2px solid var(--adventure-ember);border-radius:2px;background:var(--adventure-hud-panel-solid);'
      + 'box-shadow:0 0 0 2px var(--adventure-hud-shadow),0 0 22px var(--adventure-ember);color:var(--adventure-parchment);font:600 14px var(--font-game);';
    el.querySelector('img')?.setAttribute('style', 'width:40px;height:40px;image-rendering:pixelated;');
    for (const [x, y, delay] of [[-10, -12, 0], [58, 4, 120], [46, 54, 240], [-8, 44, 360]]) {
      const spark = document.createElement('i');
      spark.style.cssText = `position:absolute;left:${x}px;top:${y}px;width:4px;height:4px;opacity:0;background:var(--adventure-beacon-text);box-shadow:0 0 6px var(--adventure-ember);`;
      el.appendChild(spark);
      if (!this.reducedMotion) spark.animate([{ opacity: 0, transform: 'scale(.4)' }, { opacity: 1, transform: 'scale(1.4)' }, { opacity: 0, transform: 'scale(.4)' }], { duration: 520, delay: 120 + delay, iterations: 2 });
    }
    stage.appendChild(el);
    if (this.reducedMotion) { setTimeout(() => el.remove(), 900); return; }
    const dx = ex - sx, dy = ey - sy;
    const anim = el.animate([
      { transform: 'translate(-50%, -50%) scale(.3)', opacity: 0, offset: 0 },
      { transform: 'translate(-50%, calc(-50% - 26px)) scale(1.25)', opacity: 1, offset: .22 },
      { transform: 'translate(-50%, calc(-50% - 20px)) scale(1)', opacity: 1, offset: .45 },
      { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(.4)`, opacity: .85, offset: 1 },
    ], { duration: 1300, easing: 'cubic-bezier(.45, 0, .55, 1)', fill: 'forwards' });
    anim.onfinish = () => el.remove();
    anim.oncancel = () => el.remove();
  }
  /** The craft toast's Open: close the bench, open the Satchel on what was made. */
  openCrafted(): void {
    this.craftToast = null;
    if (this.craftToastTimer) clearTimeout(this.craftToastTimer);
    if (this.panel) this.closePanel();
    this.openBag();
  }
  /** Menu → Sound. */
  openSound(): void { this.placesOpen = false; this.soundOpen = true; }
  /** Menu → Controls & keys. */
  openControls(): void { this.placesOpen = false; this.controlsOpen = true; }
  /** The Party key / button: the party's chat tab when in a party, else a line saying how to start one. */
  openParty(): void { if (this.social.party) { this.chatHidden = false; this.openPartyChat(); } else this.message = this.t('keys.party.none'); }
  toggleSheet(): void { if (this.spellbookOpen && this.bookDirty) { this.bookCloseAsk++; return; } this.sheetOpen = !this.sheetOpen; this.spellbookOpen = false; }
  toggleFriends(): void { if (this.friendsOpen) this.closeFriends(); else this.openFriends(); }
  closeControls(): void { this.controlsOpen = false; this.focusWorld(); }
  /** The player rebound a key: the engine reads the new table. */
  keysChanged(): void { this.engine && (this.engine as unknown as { setBindings?: (b: unknown) => void }).setBindings?.(this.keymap.bindings); }
  closeGameMenu(): void { this.gameMenuOpen = false; this.focusWorld(); }
  closeFeedback(): void { this.feedbackOpen = false; this.focusWorld(); }
  openFeedback(): void { this.placesOpen = false; this.feedbackOpen = true; }
  /** What the feedback form sends along beside the note, and the canvas it may take a picture of. */
  get feedbackContext(): { area: string; vocation: string; level: number } { return { area: this.state.area || '', vocation: this.looks.look.vocation, level: Math.max(1, this.huntingLevel || 1) }; }
  get feedbackCanvas(): HTMLCanvasElement | null { return this.canvas?.nativeElement ?? null; }
  /** Menu → Loot & Combat. */
  openLoot(): void { this.placesOpen = false; this.lootOpen = true; }
  ngOnDestroy(): void {
    this.offIsoSlow();
    this.unStonesHook();
    this.inventory.setWearCheck(null);
    this.inventory.setKitHands(1);
    this.companions.flush();
    this.unbindHearth?.(); this.room?.leave(); this.engine?.destroy(); if (this.timer) clearInterval(this.timer);
    if (this.oneWorld) { this.waystones.cancel(); this.waystones.attach(null); }
    if (this.browser) { this.homestead.stop(); document.body.classList.remove(WORLD_ROUTE_CLASS); this.placePanel?.nativeElement.removeEventListener('click', this.panelLinkClick, true); }
    this.unbindFeel();
    this.atSub?.unsubscribe(); this.delveSub?.unsubscribe(); this.gatherSub?.unsubscribe(); this.homeSub?.unsubscribe(); this.slateSub?.unsubscribe(); this.storageSub?.unsubscribe(); this.launchSub?.unsubscribe(); this.cabinetSub?.unsubscribe(); this.joySub?.unsubscribe(); this.keeperLvSub?.unsubscribe(); clearTimeout(this.levelBannerTimer); this.routedSub?.unsubscribe(); this.heightsSub?.unsubscribe(); this.hearthSub?.unsubscribe(); clearTimeout(this.wakeTimer); this.unbindPointer?.(); this.panelHost?.clear();
    if (this.browser) this.delve.flush();
    if (this.closeTimer) clearTimeout(this.closeTimer);
    if (this.tipTimer) clearTimeout(this.tipTimer);
  }

  // ── Places: stations as in-world panels ────────────────────────────────────

  private get reducedMotion(): boolean {
    return this.browser && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }
  /**
   * `?at=<station id>`: stand at that station and open it, in whichever built
   * town has it (`findStation`; the current town first, since 'waystone' and
   * 'passage' repeat). Another town, or a hunt of this one, travels there
   * first. Unknown ids are ignored.
   */
  private applyAt(at: string | null): void {
    if (!this.browser) return;
    if (!at) { if (this.panel) this.closePanel(false); return; }
    if (this.panel?.stationId === at) return;
    if (!this.engine) { this.pendingAt = at; return; }
    const found = findStation(at, this.town.id);
    if (!found) {
      // `?at=character` and the other station-less panels (old page URLs redirect here).
      if (at in PANEL_REGISTRY) this.openPanelHere(at as PanelId);
      return;
    }
    const town = this.townFor(found.townId);
    if (!town) return;
    if (town.id !== this.town.id || !this.engine.inTown) { this.town = town; this.engine.setTown(town); this.writePlay({ town: town.id as RealmTownId }); }
    let station = found.station;
    // One World: the station stands at its counter in the world (its own x and floor), not the old town's x.
    if (town.home) station = this.engine.placeAtStation(at) ?? station;
    else this.engine.placeAt(station.x);
    if (station.kind === 'panel' || station.kind === 'waystone') this.openStation(station);
  }
  private openStation(station: StationDef): void {
    if (!this.browser) return;
    // Top-down: a way out the world does not have yet says so (never a detour into the old 2D view, owner 2026-10-19).
    if (this.topDown && station.kind !== 'panel' && station.kind !== 'waystone') { this.message = this.t(station.id === 'delve' ? 'play.td.soon.delve' : station.id === 'passage' ? 'play.td.soon.passage' : 'play.td.soon.place'); return; }
    // One World: a town's stone opens the Travel map (lit stones, the trunk line, the recall).
    if (station.kind === 'waystone' && this.oneWorld) { this.openTravelMap(station.id); return; }
    // One World at night: the keeper is upstairs; the bell rings, the window lights, the counter opens as always.
    if (this.oneWorld && this.state.keeperAway === 'bell') setTimeout(() => this.zone.run(() => { this.message = this.t('play.world.keeper.bellLine'); }));
    if (station.kind === 'waystone') {
      this.showPanel({ kind: 'waystone', stationId: station.id, title: 'The Waystone', kicker: 'Travel' });
      return;
    }
    const entry = station.panel ? PANEL_REGISTRY[station.panel] : undefined;
    if (!entry) return;
    const home = homeStationOf(station.id);
    if (home) {
      // No "Open full page": the routed bench would drop the home tier.
      this.showPanel({ kind: 'page', stationId: station.id, title: this.homeForge.name(home), kicker: this.homeForge.kicker() });
      this.loadPanel(entry, this.homeInjector);
      return;
    }
    if (station.panel === 'shop') {
      // A district shop (shared/shops): one panel at many stalls; the stall says which shop and which keeper.
      const injector = Injector.create({
        providers: [{ provide: IN_WORLD_STATION, useValue: { id: station.id, label: station.label, keeper: station.keeper } }],
        parent: this.panelInjector,
      });
      this.showPanel({ kind: 'page', stationId: station.id, title: this.titleCase(station.label), kicker: entry.kicker });
      this.loadPanel(entry, injector);
      return;
    }
    this.showPanel({ kind: 'page', stationId: station.id, title: station.panel === 'skills' ? this.t('skills.title') : entry.title, kicker: entry.kicker });
    this.noteVisit(entry.route);
    this.loadPanel(entry, this.panelInjector);
  }
  /** "EDRIN KADE'S GENERAL STORE" → "Edrin Kade's General Store" (a stall's label as a window title). */
  private titleCase(label: string): string {
    return label.toLowerCase().replace(/(^|[\s-])([a-z])/g, (_m, p: string, c: string) => p + c.toUpperCase());
  }
  /**
   * Character → Stats in the world: the Character page in the place panel,
   * opened on its Stats tab (Keeper stats and the Tools block).
   */
  openCharacter(): void {
    if (!this.browser) return;
    // Top-down: the Keeper's own sheet (level, points, attributes), not the old idle stats page.
    if (this.topDown) { this.placesOpen = false; this.sheetOpen = true; this.spellbookOpen = false; return; }
    this.hub.setTab('stats');
    const entry = PANEL_REGISTRY.character;
    this.showPanel({ kind: 'page', stationId: 'character', title: entry.title, kicker: entry.kicker, own: true });
    this.noteVisit(entry.route);
    this.loadPanel(entry, this.panelInjector);
  }
  /**
   * Nothing in the game navigates away from /play (game-only shell). A hosted
   * page (the Rune Forge, the Character hub, …) was written as a standalone
   * page and still links to its neighbours by their old URLs. Caught in the
   * capture phase, before RouterLink sees the click: a link naming a page that
   * now stands in the world opens that page here, in the panel, without moving
   * the Keeper; a `/play?at=…` link is left to the router (it stays in the
   * game); anything else on this origin is refused. The route guard on /play
   * (stay-in-game.guard.ts) is the backstop for programmatic navigation.
   */
  private readonly panelLinkClick = (event: MouseEvent): void => {
    const link = (event.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
    if (!link || link.target === '_blank') return;
    const url = new URL(link.href, location.href);
    if (url.origin !== location.origin || url.pathname === '/play') return;
    event.preventDefault();
    event.stopPropagation();
    const id = panelForRoute(url.pathname);
    if (id) this.zone.run(() => this.openPanelHere(id));
  };
  /** A hosted page opened in place: from the ☰ menu or from a link inside another panel. */
  private openPanelHere(id: PanelId): void {
    if (id === 'character') { this.openCharacter(); return; }
    const entry = PANEL_REGISTRY[id];
    this.showPanel({ kind: 'page', stationId: id, title: id === 'skills' ? this.t('skills.title') : id === 'account' ? this.t('account.menu') : entry.title, kicker: entry.kicker, own: true });
    this.noteVisit(entry.route);
    this.loadPanel(entry, this.panelInjector);
  }
  /** ☰ → Account & settings: sign-in / cloud save, language, cookies (no station; the header used to hold these). */
  openAccount(): void {
    if (!this.browser) return;
    this.openPanelHere('account');
  }
  /** Build a hosted page into the open panel (a slow import never lands in a newer or closed one). */
  private loadPanel(entry: Pick<PanelEntry, 'load'>, injector: Injector, created?: (ref: ComponentRef<unknown>) => void): void {
    const seq = this.panelSeq;
    this.panelLoading = true;
    entry.load().then(type => {
      if (seq !== this.panelSeq || !this.panel) return;
      this.panelHost.clear();
      this.panelRef = this.panelHost.createComponent(type, { injector });
      this.panelLoading = false;
      created?.(this.panelRef);
    }).catch(() => {
      if (seq !== this.panelSeq) return;
      this.panelLoading = false;
      this.panelError = this.t('play.hud.panel.error');
    });
  }
  private showPanel(place: OpenPlace): void {
    // A place opening while the last one folds away takes over the panel at once.
    if (this.closeTimer) { clearTimeout(this.closeTimer); this.closeTimer = undefined; }
    this.closing = false;
    this.showTip(null, 0, 0);
    // A place takes the screen: the sheets that float over the world fold (the settings sheet stayed up over the
    // Hearth Shrine and took its taps on a phone).
    this.soundOpen = false; this.controlsOpen = false; this.feedbackOpen = false; this.bestiaryOpen = false;
    // Remember a keyboard opener (not one place replacing another: keep the first).
    if (!this.panel) { this.panelOpener = this.keyboardOpener(); this.sound.sfx('open'); }
    this.panelSeq++;
    this.panelHost.clear(); this.panelRef = null;
    this.panelError = ''; this.panelLoading = false;
    this.bagOpen = false; this.placesOpen = false;
    // The panel needs the room: fold the Hearth (the remembered choice stands for next time).
    this.hearthOpen = false;
    this.panel = place;
    this.engine?.setHover(null);
    // The Slate is a phone in the hand: the world goes on round it (owner, 2026-10-19). Every other panel pauses it.
    if (place.kind !== 'slate') this.engine?.setPaused(true);
    // A chest or a camp has no deep link: it is a cell in this player's own Delve.
    if (!place.own) this.setAt(place.stationId);
    // Focus moves into the dialog once it is shown; the close button is always there.
    setTimeout(() => this.placePanel.nativeElement.querySelector<HTMLElement>('.place-close')?.focus());
  }
  /**
   * Close the place and hand focus back to the world. `syncUrl` is false when
   * the URL already changed (back/forward). The content folds away first
   * (PANEL_CLOSE_MS); with reduced motion it closes at once.
   */
  closePanel(syncUrl = true): void {
    if (!this.panel || this.closing) return;
    if (this.reducedMotion) { this.finishClose(syncUrl); return; }
    this.closing = true;
    this.closeTimer = setTimeout(() => this.finishClose(syncUrl), PANEL_CLOSE_MS);
  }
  private finishClose(syncUrl: boolean): void {
    if (this.closeTimer) { clearTimeout(this.closeTimer); this.closeTimer = undefined; }
    this.closing = false;
    if (!this.panel) return;
    const wasSlate = this.panel.kind === 'slate';
    this.panelSeq++;
    this.panelHost.clear(); this.panelRef = null;
    this.panel = null; this.panelLoading = false; this.panelError = '';
    this.chestView = null;
    if (wasSlate) this.pushPet();
    this.engine?.setPaused(false);
    this.sound.sfx('close');
    // Something crafted went into the Satchel under the panel: now it is in view, it pulses.
    if (this.pulseOnClose) { this.pulseOnClose = false; setTimeout(() => this.pulseSatchel()); }
    if (syncUrl) this.setAt(null);
    const opener = this.panelOpener;
    this.panelOpener = null;
    this.focusWorld(opener);
  }
  /**
   * Put keyboard focus back on the game canvas.
   *
   * Not synchronously: until change detection drops `[attr.inert]` from the
   * viewport, the canvas sits in an inert subtree and `focus()` silently
   * refuses — focus fell to <body> and keyboard players had to click once
   * before A/D/E worked again. So focus after the next render, and check.
   */
  private focusWorld(opener: HTMLElement | null = null): void {
    if (!this.browser) return;
    const attempt = (retry: boolean): void => {
      if (this.panel) return;
      const canvas = this.boundCanvas?.isConnected ? this.boundCanvas : this.liveCanvas();
      // A keyboard player goes back to the control they pressed, if it is still there.
      const target = opener && opener.isConnected && opener.getClientRects().length > 0 ? opener : canvas;
      if (!target) return;
      if (target.closest('[inert]')) { if (retry) setTimeout(() => attempt(false), 50); return; }
      target.focus({ preventScroll: true });
      // The opener refused focus (disabled since): the canvas, never <body>.
      if (target !== canvas && document.activeElement !== target) canvas?.focus({ preventScroll: true });
    };
    afterNextRender(() => attempt(true), { injector: this.injector });
  }
  /** The focused control, when it is a keyboard-focused one outside the canvas (else null). */
  private keyboardOpener(): HTMLElement | null {
    const active = document.activeElement;
    if (!(active instanceof HTMLElement) || active === document.body || active instanceof HTMLCanvasElement) return null;
    if (!(this.host.nativeElement as HTMLElement).contains(active)) return null;
    try { return active.matches(':focus-visible') ? active : null; } catch { return null; }
  }
  private setAt(at: string | null): void {
    if ((this.route.snapshot.queryParamMap.get('at') ?? null) === at) return;
    void this.router.navigate([], { relativeTo: this.route, queryParams: { at }, queryParamsHandling: 'merge', replaceUrl: true }).then(() => this.keepAddress());
  }
  /** Bare `/play` is the games library: a refresh there would leave the game, so its own address stands in the bar. */
  private keepAddress(): void {
    if (this.location.path() === '/play') this.location.replaceState('/play/realms', '', this.location.getState());
  }
  /** Keep Tab inside the open dialog. The rest of the stage is also `inert` while it is up. */
  /** A tap on the dim around the Slate (the veil itself, nothing inside it) puts the phone away. */
  placeClick(event: MouseEvent): void {
    if (this.panel?.kind === 'slate' && event.target === this.placePanel.nativeElement) this.closePanel();
  }
  trapFocus(event: KeyboardEvent): void {
    if (event.key !== 'Tab' || !this.panel) return;
    const root = this.placePanel.nativeElement;
    const items = Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(el => el.getClientRects().length > 0);
    if (!items.length) { event.preventDefault(); return; }
    const first = items[0], last = items[items.length - 1];
    const active = document.activeElement;
    if (event.shiftKey && (active === first || !root.contains(active))) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && (active === last || !root.contains(active))) { event.preventDefault(); first.focus(); }
  }
  get waystone(): WaystoneRow[] {
    return REALM_TOWN_IDS.map(id => ({
      id, realm: TOWN_LABELS[id], town: TOWNS[id]?.name ?? this.t('play.hud.way.uncharted'),
      crest: this.art(REALM_ART[id].crest), available: !!TOWNS[id], current: this.town.id === id,
    }));
  }
  get realmLabel(): string { return TOWN_LABELS[this.town.realm]; }
  /** The header title: the area the Keeper stands in ("Ember Delve"), not only its town. */
  get areaTitle(): string { return this.state.area || this.town.name; }
  /**
   * The place-name card (owner, 2026-10-19): no name parked in the corner; on arriving somewhere new its name rises in
   * the middle of the screen, holds, and fades (the CSS animation does the timing; the card leaves the DOM after it).
   */
  /** The place-name card; `lv` its zone's fixed band (td-zones.ts), `danger` when that is well above the Keeper. */
  areaCard: { title: string; realm: string; n: number; lv: string; danger: boolean } | null = null;
  private areaCardSeen = '';
  private areaCardTimer?: ReturnType<typeof setTimeout>;
  /** Top-down: while the Slate is open the Keeper holds it up and looks at it (owner, 2026-10-19). */
  private tickPhonePose(): void {
    if (this.topDown) (this.engine as unknown as { setPhone?: (on: boolean) => void } | undefined)?.setPhone?.(this.panel?.kind === 'slate');
  }
  private areaCardPending = '';
  private areaCardSince = 0;
  /** Top-down: the skill bar (keys 1–4), each slot's cooldown left 0–1 and whether there is mana (td-skills.ts). */
  tdAbilities: { id: string; key: string; left: number; mana: number; ready: boolean }[] = [];
  tdMana = MAX_MANA;
  /** The running aura (its icon rides the portrait's corner / sits beside the orbs). */
  tdAura: string | null = null;
  /**
   * The Hush on the HUD (td-dark.ts, design-bible §5.4): a thin pale band under the minimap, never a number. `fill`
   * 0–1, `band` 0–3, `omen` true for a moment after an omen (the band flickers). Session state in the engine only.
   */
  tdHush: { band: number; fill: number; omen: boolean } | null = null;
  private hushOmenSeq = 0;
  private hushOmenAt = 0;
  private darkWordsKey = '';
  /** The Hush's HUD line, for its label (words, not a number). */
  get hushLabel(): string { return this.tdHush ? `${this.t('dark.hud.band.' + this.tdHush.band)}. ${this.t('dark.hud.rule')}` : ''; }
  /** Each HUD tick: the player's cap and the whispers' words to the engine, the Hush back for the band. */
  private tickHush(): void {
    const e = this.engine as unknown as { hushView?: { on: boolean; level: number; band: number; omen: { kind: string; seq: number } | null }; setHushCap?: (c: string) => void; setNight?: (n: string) => void; setDarkWords?: (w: { whispers: readonly string[]; name: string }) => void } | undefined;
    if (!e?.hushView) { this.tdHush = null; return; }
    e.setHushCap?.(this.sound.settings.hush);
    e.setNight?.(this.sound.settings.night);
    const first = this.t('dark.whisper.1');
    if (first !== this.darkWordsKey && e.setDarkWords) {
      this.darkWordsKey = first;
      e.setDarkWords({ whispers: [1, 2, 3, 4, 5, 6, 7, 8].map(n => this.t(`dark.whisper.${n}`)), name: this.t('dark.whisper.name') });
    }
    const v = e.hushView;
    if (v.omen && v.omen.seq !== this.hushOmenSeq) { this.hushOmenSeq = v.omen.seq; this.hushOmenAt = performance.now(); }
    this.tdHush = v.on ? { band: v.band, fill: Math.max(0, Math.min(1, v.level / 100)), omen: performance.now() - this.hushOmenAt < 1400 } : null;
  }
  tdMaxMana = MAX_MANA;
  tdMaxHp = 100;
  /** The Spellbook (K): every skill of the class, what it does, the bar and the aura chosen there. */
  spellbookOpen = false;
  private readonly sanitizer = inject(DomSanitizer);
  private readonly iconCache = new Map<string, SafeHtml>();
  private tdLoadoutKey = '';
  private get tdEngine(): { abilities?: readonly { id: string; key: string; left: number; mana: number; ready: boolean }[]; mana?: number; aura?: string | null; useAbility?: (id: string) => string | null; castStone?: (id: string, rank: number, marks?: number) => string | null; setSkillLoadout?: (bar: readonly string[], aura: string | null) => void } | undefined {
    return this.engine as never;
  }
  private tickAbilities(): void {
    if (!this.topDown) { this.tdAbilities = []; return; }
    // The chat box's Game tab hears every line the HUD shows (the toast, the engine's own words).
    for (const line of [this.message, this.engineMessage]) if (line && line !== this.lastLogged) { this.lastLogged = line; this.logGame(line); }
    const e = this.tdEngine;
    // The key bindings (shared/keys): a change from another device lands here; the engine swaps only on a new table.
    this.keysChanged();
    // The Spellbook's choices (synced with the Keeper's look) reach the engine whenever they change.
    // The trees' ranks go first: the bar and the aura only take skills that hold a rank.
    const look = this.looks.look, ranks = this.skillRanks, marks = this.skillTree.marks;
    const key = `${look.bar.join(',')}|${look.aura}|${Object.values(ranks).join(',')}|${Object.entries(marks).map(([k, m]) => `${k}:${m}`).join(',')}`;
    if (key !== this.tdLoadoutKey && e?.setSkillLoadout) {
      this.tdLoadoutKey = key;
      // The points bought ride along: the synergies (design-bible §4.1) read them, never the kit's free rank.
      // The book's marks ride along too (td-tree effectiveMarks): the fight reads each row's mask (td-mobs mk).
      (this.engine as unknown as { setSkillRanks?: (r: Readonly<Record<string, number>>, b: Readonly<Record<string, number>>, m: Readonly<Record<string, number>>) => void } | undefined)?.setSkillRanks?.(ranks, this.skillTree.bought, marks as Readonly<Record<string, number>>);
      e.setSkillLoadout(this.loadoutBar, this.loadoutAura);
    }
    // The Keeper's level (Hunting): life, mana and spell power grow with it (td-skills levelStats).
    // The worn gear's combat affixes (§3) ride along; the engine re-applies only when a number changed.
    (this.engine as unknown as { setKeeperBuild?: (n: number, st: KeeperStats, gear: Partial<ItemStats>) => void } | undefined)?.setKeeperBuild?.(this.huntingLevel, this.looks.look.stats, this.gearCombat);
    // The class kit's hands (vocation-look KIT_HANDS): the hunting bow and the lamp-staff keep the off-hand shut.
    const kit = KIT_HANDS[this.looks.look.vocation] ?? 1;
    if (kit !== this.kitHandsSet) { this.kitHandsSet = kit; this.inventory.setKitHands(kit); }
    // The weapon in hand: its Strike and Spell Damage lift the Ashguard's swing (td-melee weaponSwing).
    const held = this.inventory.snapshot.equipped['weapon'];
    (this.engine as unknown as { setWeapon?: (w: HeldWeapon | null) => void } | undefined)?.setWeapon?.(held && !held.explorerId ? heldSwing(held) : null);
    // The worn boss uniques' signatures (shared/rpg/boss-uniques.ts): the engine re-applies only when the set changed.
    (this.engine as unknown as { setRelics?: (ids: readonly string[]) => void } | undefined)?.setRelics?.(this.wornRelics);
    if (e?.abilities) this.tdAbilities = e.abilities.map(a => ({ ...a }));
    this.tdBelt = this.potions.belt(performance.now() / 1000);
    this.tdQuick = this.quickBelt.slots(this.quickLook);
    this.tdStone = this.spellstones.slotted(performance.now() / 1000);
    this.tdSoul = this.spellstones.state.soul;
    if (typeof e?.mana === 'number') this.tdMana = Math.floor(e.mana);
    this.tdAura = e?.aura ?? null;
    this.tickHush();
    const ext = this.engine as unknown as { maxMana?: number; maxHealth?: number } | undefined;
    if (typeof ext?.maxMana === 'number') this.tdMaxMana = ext.maxMana;
    if (typeof ext?.maxHealth === 'number') this.tdMaxHp = ext.maxHealth;
  }
  /** Top-down: the potion belt (Q · R), what each key would drink, how many, and the shared cooldown (0–1). */
  tdBelt: BeltSlot[] = [];
  /** Drink the best potion of a kind (shared/potions): the satchel pays one, the engine pours it in. */
  drinkPotion(kind: 'health' | 'mana'): void {
    if (!this.topDown) return;
    this.poured(this.potions.drink(kind, performance.now() / 1000), kind);
  }
  /** A sip's outcome: the engine pours it in (ok) or the strip says why not. */
  private poured(res: { code: string; potion: PotionDef | null }, kind: 'health' | 'mana' | 'rejuv'): void {
    if (res.code === 'ok' && res.potion) {
      const fx = potionEffect(res.potion, this.tdMaxHp, this.tdMaxMana);
      (this.engine as unknown as { drinkPotion?: (heal: number, mana: number, secs: number, id?: string) => void } | undefined)?.drinkPotion?.(fx.heal, fx.mana, fx.secs, res.potion.id);
      this.message = this.t('play.potion.drank', { name: res.potion.name });
      this.sound.sfx('splash');
    } else if (res.code === 'none') this.message = kind === 'rejuv' ? this.t('play.belt.none', { name: res.potion?.name ?? '' }) : this.t(kind === 'health' ? 'play.potion.noneHealth' : 'play.potion.noneMana');
    else if (res.code === 'cooldown') this.message = this.t('play.potion.cooldown');
    else if (res.code === 'failed') this.message = this.t('play.potion.failed');
    this.tickAbilities();
    this.focusWorld();
  }
  // ── The belt's item hotkeys (shared/belt; verb-matrix "Belt / hotkey") ──
  private readonly quickBelt = inject(QuickBeltService);
  /** The item hotkeys as the HUD draws them: the kind, how many are held (0: greyed), its key. */
  tdQuick: QuickSlot[] = [];
  private quickLook = (k: string): { art: string; name: string } => {
    const d = materialDisplay(k);
    return { art: d?.art || this.art(k), name: d?.name ?? potionById(k)?.name ?? k };
  };
  /** The slots that hold a kind (a phone's HUD shows only those; the satchel's belt shows all three). */
  get tdQuickHeld(): QuickSlot[] { return this.tdQuick.filter(q => q.stackKey); }
  quickTitle(q: QuickSlot): string {
    if (!q.stackKey) return this.t('play.belt.empty', { key: q.key });
    return `${q.name} (${q.key}) · ${q.count ? this.t(`play.belt.use.${q.use}`) : this.t('play.belt.none', { name: q.name })}`;
  }
  /** Use an item hotkey: exactly what its card's one action does (drink, eat, cook, read, light, open). */
  useQuick(i: number): void {
    if (!this.topDown) return;
    const q = this.quickBelt.slots(this.quickLook)[i];
    if (!q?.stackKey) { this.message = this.t('play.belt.empty', { key: q?.key ?? '' }); this.focusWorld(); return; }
    this.useStack(q.stackKey);
    this.tickAbilities();
    this.focusWorld();
  }
  /** A stack's one use, from a hotkey (and the card's buttons go the same way). */
  useStack(stackKey: string): void {
    const use = beltUseOf(stackKey), name = this.quickLook(stackKey).name;
    if (!use) return;
    if (this.inventory.stackOf(stackKey) < 1) { this.message = this.t('play.belt.none', { name }); return; }
    if (use === 'drink') { const p = potionById(stackKey); this.poured(this.potions.drinkId(stackKey, performance.now() / 1000), p?.kind ?? 'rejuv'); return; }
    if (use === 'eat') { this.eatStack(stackKey); return; }
    if (use === 'cook') { this.cookHere(); return; }
    if (use === 'read') { this.readScroll(); return; }
    if (use === 'light') { this.lightStack(stackKey); return; }
    this.openCrateOf(stackKey);
  }
  /** The card's "Put on hotkey" (or "Off the hotkey" when it is already there). */
  quickPicked(): void {
    const pick = this.pick;
    if (pick?.kind !== 'stack' || !beltUseOf(pick.ref)) return;
    const at = this.quickBelt.slotOf(pick.ref), name = this.quickLook(pick.ref).name;
    if (at >= 0) { this.quickBelt.clear(at); this.message = this.t('play.belt.off', { name }); }
    else { const i = this.quickBelt.put(pick.ref); this.message = this.t('play.belt.on', { name, key: this.keymap.cap(QUICK_ACTIONS[i]) }); }
    this.tickAbilities();
    this.sound.sfx('equip');
  }
  /** Is the picked stack on an item hotkey (the card's button reads "Off the hotkey")? */
  get pickOnQuick(): boolean { return this.pick?.kind === 'stack' && this.quickBelt.slotOf(this.pick.ref) >= 0; }
  get pickCanQuick(): boolean { return this.topDown && this.pick?.kind === 'stack' && !!beltUseOf(this.pick.ref); }
  /** An item hotkey as a drop target: any satchel stack with a use (drag on desktop; tap the piece, then the slot). */
  private readonly quickTargets = new Map<number, DropTarget>();
  quickTarget(i: number): DropTarget {
    let t = this.quickTargets.get(i);
    if (!t) {
      t = {
        accepts: held => held.ref.kind === 'stack' && (held.from === 'b' || held.from === 'held') && !!beltUseOf(held.stackKey),
        drop: held => {
          if (!this.quickBelt.assign(i, held.stackKey ?? '')) return false;
          this.message = this.t('play.belt.on', { name: held.name, key: this.keymap.cap(QUICK_ACTIONS[i]) });
          this.tickAbilities();
          this.sound.sfx('equip');
          return true;
        },
      };
      this.quickTargets.set(i, t);
    }
    return t;
  }
  // ── Spellstones (shared/spellstones) ──
  private readonly spellstones = inject(SpellstoneService);
  private readonly scrolls = inject(WaygateScrollService);
  private readonly graveGoods = inject(GraveGoodsService);
  /** The stone on the belt's Spellstone slot (F), or null; and the Soul held (by the mana bar). */
  tdStone: { key: string; skill: string; rank: number; charges: number; left: number } | null = null;
  tdSoul = 0;
  get soulMax(): number { return soulCap(this.huntingLevel); }
  stoneArt(skill: string): string { return this.art(stoneIcon(TD_SKILLS[skill as SkillId]?.tree ?? 'common')); }
  stoneTitle(st: { skill: string; rank: number; charges: number } | null): string {
    if (!st) return this.t('play.stone.slotEmpty');
    return this.t('play.stone.slotTitle', { name: this.t(`skill.${st.skill}`), rank: st.rank, n: st.charges });
  }
  /** The potion card's "Put on belt": Q (health) or R (mana) drinks it from now on. */
  beltPickedPotion(): void {
    const p = this.slip?.potion;
    if (!p) return;
    this.potions.pin(p.kind, p.id);
    this.message = this.t('play.grid.beltPotion', { name: this.slip?.name ?? '', key: p.kind === 'health' ? 'Q' : 'R' });
    this.tickAbilities();
    this.sound.sfx('equip');
  }
  /** The Spellstone card's "Put on belt": its recipe goes on the belt's F slot. */
  beltPickedStone(): void {
    const recipe = this.slip?.stone?.recipe;
    if (!recipe) return;
    this.spellstones.slot(recipe);
    const st = this.spellstones.slotted(performance.now() / 1000);
    this.message = st ? this.slotTitleOf(st) : this.t('play.stone.slotEmpty');
    this.sound.sfx('equip');
  }
  /** The Spellstone card's "Use": slot it and cast it at once (the same path as F). */
  usePickedStone(): void {
    const recipe = this.slip?.stone?.recipe;
    if (!recipe) return;
    this.spellstones.slot(recipe);
    this.pick = null;
    this.closeBag();
    this.useStone();
  }
  private slotTitleOf(st: { skill: string; rank: number; charges: number }): string {
    return this.t('play.stone.slotTitle', { name: this.t(`skill.${st.skill}`), rank: st.rank, n: st.charges });
  }
  /** F, or the belt's stone: the slotted Spellstone's spell at its rank, no mana. A charge is spent only if it went off. */
  useStone(): void {
    if (!this.topDown) return;
    const st = this.spellstones.slotted(performance.now() / 1000);
    if (!st) { this.message = this.t('play.stone.slotEmpty'); this.focusWorld(); return; }
    // The stone casts at its rank with ITS recorded marks (skill-book.md §4.1), whatever the book holds now.
    const res = this.spellstones.use(st.key, performance.now() / 1000, (skill, rank, marks) => { const e = this.tdEngine; return e?.castStone ? e.castStone(skill, rank, marks) : 'locked'; });
    if (res === 'ok') {
      const left = this.spellstones.chargesOf(st.key), name = this.t(`skill.${st.skill}`);
      this.message = left > 0 ? this.t('play.stone.cast', { name, rank: st.rank, n: left }) : this.t('play.stone.spent', { name });
      this.canvas?.nativeElement.setAttribute('data-stone-cast', `${st.skill}@${st.rank}`);
    } else if (res === 'cooldown') this.message = this.t('play.stone.cooldown');
    else if (res !== 'none') this.message = this.t(`play.td.ability.${res}`);
    this.tickAbilities();
    this.focusWorld();
  }
  /** The Spellbook's inscribing row for an active spell: the recipe, what it gives, what is held, and whether it can be cut. */
  stoneView(id: string): { soul: number; charges: number; rank: number; held: number; blanks: number; onBelt: boolean; why: string } | null {
    const sk = TD_SKILLS[id as SkillId];
    if (!sk || sk.kind !== 'active') return null;
    const rank = this.skillRanks[id as SkillId] ?? 0, r = stoneRecipe(sk.mana), s = this.spellstones.state, blanks = this.spellstones.blanks;
    const key = recipeKey(id, Math.max(1, rank), this.stoneMarks(id));
    const why = rank < 1 ? this.t('play.stone.need.rank') : blanks < r.blanks ? this.t('play.stone.need.blank') : s.soul < r.soul ? this.t('play.stone.need.soul', { n: r.soul }) : '';
    return { soul: r.soul, charges: r.charges, rank: Math.max(1, rank), held: this.spellstones.chargesOf(key), blanks, onBelt: s.slot === key, why };
  }
  /** The marks a row has taken in the SAVED book (its 6-bit node mask): what a stone cut now records. */
  private stoneMarks(id: string): number { return this.bookSaved.nodes?.[id] ?? 0; }
  /** The Skill Book's "create Spellstone" (skill-book.md §4.2): a satchel stone recording the row's rank and marks. */
  cutStone(id: string): void {
    const sk = TD_SKILLS[id as SkillId];
    if (!sk) return;
    const rank = this.skillRanks[id as SkillId] ?? 0;
    const code = this.spellstones.cut(id, rank, this.stoneMarks(id), sk.mana);
    const v = this.stoneView(id);
    this.message = code === 'ok' ? this.t('play.stone.inscribed', { name: this.t(`skill.${id}`), rank, n: stoneRecipe(sk.mana).charges })
      : code === 'blank' ? this.t('play.stone.need.blank') : code === 'soul' ? this.t('play.stone.need.soul', { n: v?.soul ?? 0 })
      : code === 'rank' ? this.t('play.stone.need.rank') : code === 'room' ? this.t('play.grid.full') : '';
    if (code === 'ok') this.sound.sfx('five');
    this.tickAbilities();
  }
  beltStone(id: string): void {
    const rank = Math.max(1, this.skillRanks[id as SkillId] ?? 0);
    this.spellstones.slot(recipeKey(id, rank, this.stoneMarks(id)));
    this.tickAbilities();
  }
  /** A kill: Soul, and the whispering items' count (a piece of the sentence woken says itself in the chat). */
  private stonesKill(creature: string): void {
    const level = MOBS[creature]?.level ?? this.huntingLevel;
    this.spellstones.kill(this.huntingLevel, level, this.skillRanks['soul-harvest'] ?? 0);
    for (const w of this.graveGoods.kill()) {
      const id = w.item.whisper?.id;
      if (id && isWhisperId(id)) this.toastLoot(this.t('grave.woke', { name: w.item.name, line: this.t(`grave.whisper.${id}.${w.stage}`) }));
    }
  }
  /** The card's grave-good blocks: a curse's gift and price (or "Laid to rest."), a whisper's words so far and its cost. */
  private graveTip(item: GameItem): Pick<ItemTip, 'curse' | 'whisper'> {
    const out: Pick<ItemTip, 'curse' | 'whisper'> = {};
    const c = item.curse;
    if (c && isCurseId(c.id)) {
      const def = CURSES[c.id as CurseId], lines: string[] = [];
      lines.push(this.t('grave.tip.gift', { n: pctOf(def.bonus, c.cleansed ? Math.round(c.bonus * 5) / 10 : c.bonus), stat: ITEM_STAT_LABELS[def.bonus] }));
      if (!c.cleansed) lines.push(def.cost === 'lifeRegen' ? this.t('grave.tip.drain', { n: c.cost }) : this.t('grave.tip.price', { n: pctOf(def.cost, c.cost), stat: ITEM_STAT_LABELS[def.cost] }));
      lines.push(this.t(c.cleansed ? 'grave.tip.rest' : 'grave.tip.sexton'));
      out.curse = { name: this.t('grave.tip.cursed', { name: this.t(`grave.curse.${c.id}.name`) }), lines, rest: !!c.cleansed, lore: this.t(`grave.curse.${c.id}.lore`) };
    }
    const w = item.whisper;
    if (w && isWhisperId(w.id)) {
      const def = WHISPERS[w.id as WhisperId], stage = whisperStage(w), next = nextWhisperAt({ ...w, id: w.id as WhisperId });
      const words = Array.from({ length: 4 }, (_, i) => (i <= stage ? this.t(`grave.whisper.${w.id}.${i}`) : '…')).join(' ');
      const lines = [this.t('grave.tip.awake', { n: stage + 1, v: pctOf(def.stat, Math.round(def.per * stage * 10) / 10), stat: ITEM_STAT_LABELS[def.stat] })];
      if (stage >= 3) lines.push(this.t('grave.tip.full', { who: this.t(`grave.whisper.${w.id}.who`) }));
      else if (next !== null) lines.push(this.t('grave.tip.next', { k: next, have: w.kills }));
      lines.push(w.silenced ? this.t('grave.tip.silenced') : this.t('grave.tip.listening', { n: pctOf('allResist', WHISPER_COST) }));
      if (!w.silenced) lines.push(this.t('grave.tip.archivist'));
      out.whisper = { words, lines, silenced: !!w.silenced };
    }
    return out;
  }
  /** Sexton Wren's cleansing or the Archivist's silence, in the place panel. */
  openGraveDesk(role: 'sexton' | 'archivist'): void {
    if (!this.browser) return;
    this.closeTalk();
    this.showPanel({ kind: role, stationId: role, title: this.t(`grave.${role}.title`), kicker: role === 'sexton' ? 'Sexton Aldous Wren' : this.t('grave.archivist.name') });
  }

  /** The belt slot's tooltip: the potion, its key, what it does. */
  beltTitle(slot: BeltSlot): string {
    const key = ` (${slot.key})`;
    if (!slot.potion) return this.t(slot.kind === 'health' ? 'play.potion.noneHealth' : 'play.potion.noneMana') + key;
    return `${slot.potion.name}${key} · ${this.potionLine(slot.potion.id)}`;
  }
  /** What a potion does, in one line (the belt, the hover card). */
  potionLine(id: string): string {
    const p = potionById(id);
    if (!p) return '';
    if (p.kind === 'rejuv') return this.t('play.potion.does.rejuv', { pct: Math.round(p.amount * 100) });
    return this.t(p.kind === 'health' ? 'play.potion.does.health' : 'play.potion.does.mana', { n: p.amount });
  }
  useAbility(slot: string): void {
    const why = this.tdEngine?.useAbility?.(slot);
    if (why) this.message = this.t(`play.td.ability.${why}`);
    this.tickAbilities();
    this.focusWorld();
  }
  /** A skill's carved tile as markup. */
  skillIcon(id: string, size = 28): SafeHtml {
    let h = this.iconCache.get(`${id}@${size}`);
    if (!h) {
      h = this.sanitizer.bypassSecurityTrustHtml(TD_SKILLS[id as SkillId] ? `<img class="skill-tile" src="${skillArt(id)}" width="${size}" height="${size}" alt="" draggable="false">` : '');
      this.iconCache.set(`${id}@${size}`, h);
    }
    return h;
  }
  get vocation(): string { return this.looks.look.vocation; }
  /** The character sheet (C): D2's attributes page made cozy — level, points to spend, what each gives. */
  sheetOpen = false;
  /** The uniques the Keeper wears (their ids): each one's passive is applied by the fight (td-mobs relics). */
  private get wornRelics(): string[] {
    // ...and the signatures of the item-set tiers they wake (rpg/set-items.ts), as `set:<set>:<pieces>` ids.
    return [...sigIds(this.wornIds), ...setSigIds(this.wornIds)];
  }
  /** The definition ids the Keeper wears (not an explorer's): what the item sets count. */
  private get wornIds(): string[] {
    return this.inventory.snapshot.items.filter(it => it.equipped && !it.explorerId && !!it.definitionId).map(it => it.definitionId!);
  }
  /** A set piece's card block (design-bible §7.4): the set, each piece (greyed when not worn), each tier (lit when on). */
  private setTip(item: GameItem): ItemSetTip | undefined {
    const piece = setPieceById(item.definitionId), set = setOfPiece(item.definitionId);
    if (!piece || !set) return undefined;
    const worn = this.wornIds, n = setCounts(worn).get(set.id) ?? 0;
    const place = piece && set.source.chests
      ? this.t('play.set.foundChest', { place: chestsHolding(piece).map(c => this.t('play.set.chest.' + c)).join(' · ') })
      : this.t('play.set.foundKills', { where: set.where, who: set.source.creatures.map(c => MOBS[c]?.name ?? c).join(', '), level: set.source.minLevel });
    return {
      name: this.t('play.set.name.' + set.id), count: n, total: set.pieces.length,
      pieces: set.pieces.map(id => ({ id, name: setPieceById(id)?.name ?? id, worn: worn.includes(id), here: id === item.definitionId })),
      tiers: set.bonuses.map(b => ({ word: this.t('play.set.tier.' + tierWord(set, b)), n: b.at, text: this.t(`play.set.bonus.${set.id}.${b.at}`), on: n >= b.at })),
      found: [this.t('play.set.used', { set: this.t('play.set.name.' + set.id) }), place],
    };
  }
  /** Glim's words for a Seek (td-seek.ts): "The Ink Abbess is very far to the south-east, below you." */
  private seekLine(a: SeekAnswer): string {
    if (a.kind === 'unknown') return this.t('play.seek.unknown', { name: a.name });
    // Glim names nothing it has not seen (design-bible §5.5): a boss not yet met is "something great".
    const met = a.kind !== 'boss' || (readKills(this.store.read(BESTIARY_KEY))[a.id] ?? 0) > 0;
    const name = a.kind === 'purse' ? this.t('play.seek.purse') : a.kind === 'story' ? this.t(a.name) : met ? a.name : this.t('play.seek.unseen');
    if (a.sea) return this.t('play.seek.sea', { name });
    const floor = a.floor === 'here' ? '' : this.t('play.seek.floor.' + a.floor);
    if (!a.dir) return this.t('play.seek.beside', { name, floor });
    return this.t('play.seek.line', { name, band: this.t('play.seek.band.' + a.band), dir: this.t('play.seek.dir.' + a.dir), floor });
  }
  /** A boss unique's card lines: what it does (Used for) and where it is found, its boss and chance (Found in). */
  private relicLines(u: BossUnique): string[] {
    return [
      this.t('play.relic.used', { text: this.t('play.relic.sig.' + u.id) }),
      this.t('play.relic.found', { boss: MOBS[u.boss]?.name ?? u.boss, where: u.lair, n: u.oneIn }),
    ];
  }
  /**
   * An ordinary unique's card lines (unique-items.ts): what its passive does in the fight (Used for, the same line the
   * truth harness measures) and where it falls (Found in: any creature's open loot roll at its authored rarity, from
   * that rung's level, drop-tables RUNG_LEVEL). A set piece has its own block (setTip); anything else: none.
   */
  private uniqueLines(u: UniqueItem | undefined): string[] {
    if (!u?.sig || u.set) return [];
    // S10: a world boss's own (the Antlered Storm's Crown): its boss, where it stands, its odds.
    const wb = u.boss ? WORLD_BOSSES.find(b => b.id === u.boss) : undefined;
    if (wb) return [this.t('play.relic.used', { text: this.t('play.relic.sig.' + u.id) }), this.t('play.relic.found', { boss: wb.name, where: wb.lair ?? '', n: Math.round(1 / Math.max(.01, wb.loot.chance)) })];
    return [
      this.t('play.relic.used', { text: this.t('play.relic.sig.' + u.id) }),
      this.t('play.unique.found', { rarity: rarityLabel(u.rarity), level: Math.max(1, RUNG_LEVEL[u.rarity]) }),
    ];
  }
  /** The worn gear's combat totals (docs/design/loot-and-combat.md §3), read off the inventory by td-skills. */
  private get gearCombat(): Partial<ItemStats> {
    // td/keeper-kit.ts: the one read — each piece as it pays (runes, Socket Word), the sets, the armour wards, the
    // milestones' passives. The room's life ceiling (world/keeper-budget saveGuard) calls the very same function.
    return keeperGear(this.inventory.snapshot.items, this.huntingLevel);
  }
  get sheet(): { level: number; into: number; span: number; toNext: number; left: number; skillPoints: number; next: Milestone | null; rows: { id: Attribute; value: number; text: string }[]; totals: { key: string; value: string }[] } {
    const view = this.keeperView, st = this.looks.look.stats, lv = view.level;
    const gear = this.gearCombat;
    // The difficulty's resist penalty (shared/loot/difficulty.model), as the fight takes it (td-engine setKeeperBuild).
    const derived = fightStats(lv, st, gear, this.looks.look.vocation, DIFFICULTIES[this.loot.combatRules().tier]?.resistPenalty ?? 0), sig = this.gearSig;
    // The worn aura the Loot sheet runs (td-mobs setItemAura): Prayer's life back, Vigor's quicker feet.
    const aura = this.loot.combatRules().aura, fx = aura ? auraEffect(aura.id, aura.level) : null, vigor = fx?.moveSpeed ?? 1;
    const lifeBack = Math.round((derived.lifeRegen + sig.regen + (fx?.regen ?? 0)) * 10) / 10;
    // Worn XP and a worn unique's (xp-echo) multiply; so do Gold Find and a unique's bigger pile (gold-surge).
    const both = (a: number, b: number) => Math.round(((1 + a / 100) * (1 + b / 100) - 1) * 1000) / 10;
    const mf = Math.round((this.inventory.equippedMagicFind + sig.mf) * 10) / 10, xp = both(this.inventory.equippedTotals.xpBonus ?? 0, sig.xp);
    const gf = both(this.economy.goldFind, sig.gold);
    const pct = (n: number) => `${Math.round(n * 100)}%`;
    const text: Record<Attribute, string> = {
      vit: this.t('play.td.attr.vit.text', { n: ATTR_STEP.vit }),
      ene: this.t('play.td.attr.ene.text', { n: ATTR_STEP.ene }),
      spi: this.t('play.td.attr.spi.text', { n: Math.round(ATTR_STEP.spi * 100) }),
      agi: this.t('play.td.attr.agi.text', { n: Math.round(ATTR_STEP.agi * 100) }),
    };
    return {
      level: lv, into: view.into, span: view.span, toNext: view.toNext, left: pointsLeft(lv, st, keeperAttributePoints(lv)),
      skillPoints: skillPointsEarned(lv), next: nextMilestone(lv),
      rows: ATTRIBUTES.map(id => ({ id, value: st[id], text: text[id] })),
      totals: [
        { key: 'play.td.total.life', value: `${derived.maxHp}` },
        { key: 'play.td.total.mana', value: `${derived.maxMana}` },
        { key: 'play.td.total.regen', value: `${derived.regen.toFixed(1)}/s` },
        { key: derived.family === 'spell' ? 'play.td.total.power' : 'play.td.total.might', value: pct(derived.power) },
        // Speed: the level's own pace (Tibia) times Agility and worn Move Speed (td-engine walkSpeed).
        { key: 'play.td.total.speed', value: `+${pct((1 + derived.levelPace) * (1 + derived.moveHaste) * vigor - 1)}` },
        // What the worn gear adds (§3 affixes); a row shows once a piece carries it.
        ...(derived.defense > 0 ? [{ key: 'play.td.total.defense', value: `${Math.round(derived.defense)} (−${pct(defenseReduction(derived.defense, lv))})` }] : []),
        // The class's own speed (§3.6): Cast Speed for a caster, Attack Speed for a fighter.
        ...(derived.castSpeed > 0 ? [{ key: derived.family === 'spell' ? 'play.td.total.cast' : 'play.td.total.attack', value: `+${pct(derived.castSpeed)}` }] : []),
        ...(derived.ranks > 0 ? [{ key: 'play.td.total.ranks', value: `+${derived.ranks}` }] : []),
        ...(derived.leech > 0 ? [{ key: 'play.td.total.leech', value: pct(derived.leech) }] : []),
        ...(derived.pierce > 0 ? [{ key: 'play.td.total.pierce', value: `+${Math.round(derived.pierce)}%` }] : []),
        ...(derived.block > 0 ? [{ key: 'play.td.total.block', value: pct(derived.block) }] : []),
        ...(derived.crit > 0 ? [{ key: 'play.td.total.crit', value: pct(derived.crit) }] : []),
        // Life back a second as the fight pays it (td-engine relicRegen): worn, plus the boss uniques' and the sets'; a
        // curse's drain shows as a negative; "×2 standing still" when a Mossbound Heart or the Rootcradle doubles it.
        ...(lifeBack !== 0 ? [{ key: 'play.td.total.lifeRegen', value: `${lifeBack.toFixed(1)}/s` + (lifeBack > 0 && sig.stillRegen > 1 ? ' ' + this.t('play.td.total.still', { n: sig.stillRegen }) : '') }] : []),
        // Resists (§6): each element's worn total (its own + All Resist), capped at 75.
        ...ELEMENTS.filter(el => derived.resists[el] !== 0).map(el => ({ key: RESIST_TOTAL_KEY[el], value: `${Math.round(derived.resists[el])}%` })),
        // The finds (they change the loot, the piles and the XP, not the fight): what each kill is rolled and paid at.
        ...(mf !== 0 ? [{ key: 'play.td.total.mf', value: `+${mf}%` }, { key: 'play.td.total.mfu', value: `+${mfTowardUnique(mf)}%` }] : []),
        ...(gf > 0 ? [{ key: 'play.td.total.gf', value: `+${gf}%` }] : []),
        ...(xp > 0 ? [{ key: 'play.td.total.xp', value: `+${xp}%` }] : []),
      ],
    };
  }
  spendPoint(attr: Attribute): void { const lv = this.huntingLevel; this.looks.spendPoint(attr, lv, Date.now(), keeperAttributePoints(lv)); this.tickAbilities(); }
  // ── The Keeper's level (docs/design/leveling.md): the fanfare, the milestones tab, the title, the frame ──
  /** The character sheet's tab: the attributes, or the level milestones. */
  /** The lore log's open page (one at a time, so the sheet never scrolls). */
  lorePage = 0;
  sheetTab: 'attrs' | 'skills' | 'milestones' | 'lore' = 'attrs';
  /** The character sheet's Lore tab: the lore log's pages (shared/lore). */
  readonly lorePages = LORE_PAGES;
  /** The milestones tab's page (5 a page); -1 = the page holding the next milestone. */
  milestonePage = -1;
  /** The level-up banner while it shows. */
  levelBanner: { level: number; big: boolean; lines: string[]; points: boolean; skill: boolean } | null = null;
  /** A level gained while the phone's satchel was open: its card waits for the satchel to close. */
  private levelBannerHeld: { level: number; big: boolean; lines: string[]; points: boolean; skill: boolean } | null = null;
  private showHeldLevel(): void {
    const held = this.levelBannerHeld;
    if (!held) return;
    this.levelBannerHeld = null;
    this.levelBanner = held;
    clearTimeout(this.levelBannerTimer);
    this.levelBannerTimer = setTimeout(() => this.zone.run(() => { this.levelBanner = null; }), held.big ? 16000 : 10000);
  }
  private levelBannerTimer?: ReturnType<typeof setTimeout>;
  /** The portrait's level badge bounces for a moment after a level-up. */
  lvPulse = false;
  /** The title worn under the Keeper's name ('' none), as words. */
  get keeperTitle(): string {
    const id = this.keeperLevels.state.title;
    return id && titlesEarned(this.huntingLevel).includes(id) ? this.t(`play.lvl.title.${id}`) : '';
  }
  /** The portrait frame the level has earned (copper at 10 … starlit at 10,000). */
  get keeperFrame(): string | null { return frameFor(this.huntingLevel); }
  /** XP figures for the sheet ("12,450", "1.7M"). */
  xpText(n: number): string { return formatXp(n); }
  /** A milestone's rewards, one plain line each (the banner, the sheet). `paidGold` replaces the income line with what was paid. */
  milestoneLines(m: Milestone, paidGold?: number): string[] {
    const r = m.rewards, out: string[] = [];
    if (r.title) out.push(this.t('play.lvl.r.title', { title: this.t(`play.lvl.title.${r.title}`) }));
    if (r.skillPoints) out.push(this.t(r.skillPoints === 1 ? 'play.lvl.r.skill1' : 'play.lvl.r.skill', { n: r.skillPoints }));
    if (r.points) out.push(this.t('play.lvl.r.points', { n: r.points }));
    if (r.passive) out.push(this.t(`play.lvl.r.passive.${r.passive.stat}`, { n: r.passive.n }));
    if (r.frame) out.push(this.t('play.lvl.r.frame', { frame: this.t(`play.lvl.frame.${r.frame}`) }));
    if (r.gold) out.push(paidGold != null ? this.t('play.lvl.paid.gold', { n: paidGold.toLocaleString('en-US') }) : this.t('play.lvl.r.gold', { n: r.gold.toLocaleString('en-US') }));
    if (r.gear) out.push(this.t('play.task.gear', { rarity: this.t(`play.task.rarity.${r.gear.rarity}`), name: itemDefinitionById(r.gear.defId)?.name ?? r.gear.defId, level: r.gear.level }));
    return out;
  }
  /** The milestones tab: five a page, each claimed (reached), next, or later. */
  get milestoneView(): { page: number; pages: number; rows: { level: number; big: boolean; state: 'claimed' | 'next' | 'later'; lines: string[] }[]; titles: string[]; title: string } {
    const lv = this.huntingLevel, next = nextMilestone(lv), per = 5, pages = Math.ceil(MILESTONES.length / per);
    const at = next ? MILESTONES.indexOf(next) : MILESTONES.length - 1;
    const page = Math.max(0, Math.min(pages - 1, this.milestonePage < 0 ? Math.floor(at / per) : this.milestonePage));
    return {
      page, pages,
      rows: MILESTONES.slice(page * per, page * per + per).map(m => ({ level: m.level, big: !!m.big, state: m.level <= lv ? 'claimed' as const : m === next ? 'next' as const : 'later' as const, lines: this.milestoneLines(m) })),
      titles: titlesEarned(lv), title: this.keeperLevels.state.title,
    };
  }
  pageMilestones(step: number): void {
    const v = this.milestoneView;
    this.milestonePage = Math.max(0, Math.min(v.pages - 1, v.page + step));
  }
  /** Wear the next (or previous) earned title; '' (none) sits before the first. */
  cycleTitle(step: number): void {
    const v = this.milestoneView, list = ['', ...v.titles];
    const i = Math.max(0, list.indexOf(v.title));
    this.keeperLevels.setTitle(list[(i + step + list.length) % list.length], this.huntingLevel);
  }
  /** The fanfare: a cozy banner listing exactly what the level gave, the light pillar on the Keeper, a gentle chime. */
  private keeperLeveled(e: KeeperLevelUp): void {
    const big = e.milestones.some(m => m.big);
    const lines = [this.t('play.lvl.gain.stats', { life: e.life, mana: e.mana, power: e.power })];
    if (e.points > 0) lines.push(this.t('play.lvl.gain.points', { n: e.points }));
    if (e.skillPoints > 0) lines.push(this.t(e.skillPoints === 1 ? 'play.lvl.gain.skill1' : 'play.lvl.gain.skill', { n: e.skillPoints }));
    for (const m of e.milestones) {
      const paid = e.paid.find(p => p.level === m.level);
      lines.push(this.t('play.lvl.milestone', { n: m.level }) + ' ' + this.milestoneLines(m, paid?.gold).join(' · '));
    }
    const banner = { level: e.level, big, lines, points: e.points > 0, skill: e.skillPoints > 0 };
    // A portrait phone with the satchel open (ui-pass-3 Director note): the card would cover Nearby's nearest row, so
    // the level goes to the ticker now and the card opens when the satchel closes.
    if (this.thumb && this.bagOpen) {
      this.levelBannerHeld = banner;
      this.logGame([this.t('play.lvl.banner', { n: e.level }), ...(e.skillPoints > 0 ? [this.t(e.skillPoints === 1 ? 'play.lvl.gain.skill1' : 'play.lvl.gain.skill', { n: e.skillPoints })] : [])].join(' · '));
    } else this.levelBanner = banner;
    this.message = this.t('play.lvl.log', { n: e.level });
    this.sound.sfx('levelup');
    (this.engine as unknown as { levelPillar?: (big: boolean) => void } | undefined)?.levelPillar?.(big);
    this.engine?.keeperFeel('happy', 1.6);
    this.lvPulse = false;
    queueMicrotask(() => { this.lvPulse = true; });
    setTimeout(() => this.zone.run(() => { this.lvPulse = false; }), 1600);
    clearTimeout(this.levelBannerTimer);
    this.levelBannerTimer = setTimeout(() => this.zone.run(() => { this.levelBanner = null; }), big ? 16000 : 10000);
    this.tickAbilities();
  }
  /** The banner's buttons: spend the attribute points (C), or the skill points (K). */
  levelBannerGo(where: 'sheet' | 'book'): void {
    this.levelBanner = null;
    clearTimeout(this.levelBannerTimer);
    this.sheetOpen = where === 'sheet'; this.spellbookOpen = where === 'book'; this.sheetTab = 'attrs';
  }
  private payMilestoneBacklog(): void {
    if (!this.browser) return;
    this.activity.init();
    const paid = this.keeperLevels.claimDue(this.huntingLevel);
    if (paid.length) this.message = this.t('play.lvl.backlog', { n: paid.reduce((g, p) => g + p.gold, 0) });
  }
  /** The trees as the fight may use them: the saved tree clamped to the level's points (td-tree). Cached per look + level. */
  private treeCache: { tree: KeeperSkillTree; level: number; voc: string; out: KeeperSkillTree; ranks: Record<SkillId, number>; bought: Record<SkillId, number>; marks: Partial<Record<SkillId, number>> } | null = null;
  private get skillTree(): { tree: KeeperSkillTree; ranks: Record<SkillId, number>; bought: Record<SkillId, number>; marks: Partial<Record<SkillId, number>> } {
    const look = this.looks.look, level = this.huntingLevel, c = this.treeCache;
    if (!c || c.tree !== look.tree || c.level !== level || c.voc !== look.vocation) {
      const out = clampTree(look.tree, look.vocation, level);
      this.treeCache = { tree: look.tree, level, voc: look.vocation, out, ranks: effectiveRanks(out, look.vocation), bought: boughtRanks(out, look.vocation), marks: effectiveMarks(out, look.vocation) };
    }
    return { tree: this.treeCache!.out, ranks: this.treeCache!.ranks, bought: this.treeCache!.bought, marks: this.treeCache!.marks };
  }
  private get skillRanks(): Record<SkillId, number> { return this.skillTree.ranks; }
  private ranked(id: string): boolean { return (this.skillRanks[id as SkillId] ?? 0) > 0; }
  /** Keys 1–4: what the look holds (or the class default), only skills with a rank and only actives (Life Tap, a mark now, never sits on a key). */
  /** Keys 1–8 in place: '' is an empty key (never compacted, so a skill put on 7 stays on 7). */
  protected get loadoutBar(): string[] { const b = this.looks.look.bar; return trimBar((b.length ? b : defaultBar(this.looks.look.vocation)).map(id => id && this.ranked(id) && TD_SKILLS[id as SkillId]?.kind === 'active' ? id : '')); }
  protected get loadoutAura(): string | null {
    const a = this.looks.look.aura, id = a === 'none' ? null : a || defaultAura(this.looks.look.vocation);
    return id && this.ranked(id) ? id : null;
  }
  /**
   * What the worn gear adds to the skills (the boss uniques' and the item sets' signatures): the same totals the fight
   * is handed (td-engine setRelics), so the card's ranks, counts, reach and cooldowns are the fight's. Cached per set.
   */
  private sigCache: { key: string; sig: RelicTotals } | null = null;
  protected get gearSig(): RelicTotals {
    const ids = this.wornRelics, key = [...ids].sort().join(',');
    if (!this.sigCache || this.sigCache.key !== key) this.sigCache = { key, sig: relicTotals(ids, relicSigOf) };
    return this.sigCache.sig;
  }
  /** The Keeper's fight numbers now (td-skills fightStats): the level, the attributes and the worn gear, as the engine is handed them. */
  private get fightNow(): ReturnType<typeof fightStats> {
    return fightStats(this.huntingLevel, this.looks.look.stats, this.gearCombat, this.looks.look.vocation);
  }
  /**
   * What lifts the card's damage in the fight (td-mobs hitFoe): spell power (level, Spirit, worn Spell Damage), fire's
   * lift (Ember Mastery, worn fire) on a fire skill, the weapon's flat on a blade's blow, and the crit chance. Null on
   * a skill that deals no damage, or when nothing lifts it.
   */
  private spellPower(id: SkillId): string | null {
    if (!dealsDamage(id)) return null;
    const f = this.fightNow, sig = this.gearSig, mastery = castRank('ember-mastery', this.skillRanks['ember-mastery'] ?? 0, sig, this.fightNow.ranks);
    const fire = FIRE_SKILLS.has(id) ? (mastery > 0 ? 1 + castVars('ember-mastery', mastery, this.skillTree.bought, sig)['pct'] / 100 : 1) * (1 + sig.fire / 100) : 1;
    const k = Math.round(f.power * fire * 100) / 100;
    const parts: string[] = [];
    if (k !== 1) parts.push(this.t('play.td.tree.power.mult', { k: k.toFixed(2) }));
    const held = this.inventory.snapshot.equipped['weapon'];
    if (this.looks.look.vocation === 'ashguard' && (id === 'watch-blade' || BLADE_SHARE.has(id))) {
      const w = weaponSwing(held && !held.explorerId ? heldSwing(held) : null);
      if (w.flat > 0) parts.push(this.t('play.td.tree.power.weapon', { n: w.flat }));
      if (w.mult < 1) parts.push(this.t('play.td.tree.power.fists', { pct: Math.round((1 - w.mult) * 100) }));
      if (w.mult > 1) parts.push(this.t('play.td.tree.power.hands', { pct: Math.round((w.mult - 1) * 100) }));
    } else if ((id === 'thorn-shot' || id === 'ember-bolt' || id === 'kindle') && held && !held.explorerId) {
      // The basic attack of the other three: a two-handed weapon lifts it too (td-mobs shotBlow / handMult).
      const w = weaponSwing(heldSwing(held));
      if (w.mult > 1) parts.push(this.t('play.td.tree.power.hands', { pct: Math.round((w.mult - 1) * 100) }));
    }
    if (f.crit > 0) parts.push(this.t('play.td.tree.power.crit', { pct: Math.round(f.crit * 100), k: CRIT_MULT }));
    return parts.length ? this.t('play.td.tree.power', { parts: parts.join(' · ') }) : null;
  }
  /** The sky's hand on a damage spell (td-phases.ts): "Eclipse now: +25% power", or null when the hour changes nothing. */
  private spellPhase(id: SkillId): { text: string; up: boolean } | null {
    // A blade-borne skill strikes with the Watch Blade's blow, so it feels the blade's (the Brand's) hour.
    const blade = BLADE_SHARE.has(id), tree = blade ? TD_SKILLS['watch-blade'].tree : TD_SKILLS[id].tree;
    const vars = TD_SKILLS[blade ? 'watch-blade' : id].vars, k = spellMult(tree, this.skyPhase);
    // The sky moves damage (and the Hearth's heal, the Watchfire): a skill with none of those keeps no hour (td-phases skyVars).
    if (k === 1 || !skyVars(tree).some(v => v in vars)) return null;
    const pct = Math.round((k - 1) * 100);
    return { up: pct > 0, text: this.t('clock.spell.now', { phase: this.t('clock.phase.' + this.skyPhase), pct: `${pct > 0 ? '+' : '−'}${Math.abs(pct)}%` }) };
  }
  // ── The Skill Book (K, play/spellbook/skill-book; docs/design/skill-book.md) ──
  /** The book's pending changes (it asks before closing while there are some), and the HUD's request to close. */
  bookDirty = false;
  bookCloseAsk = 0;
  /** The saved book (the Keeper's look's tree) and the class, as the book reads them. */
  get bookSaved(): KeeperSkillTree { return this.looks.look.tree; }
  get bookVocation(): Vocation { return this.looks.look.vocation; }
  /** The fight's context for the book's cards: worn +Spells and the class's speed (td-skills fightStats). */
  get bookGearRanks(): number { return this.fightNow.ranks; }
  get bookCastSpeed(): number { return this.fightNow.castSpeed; }
  /** The HUD's own lines on a row's card: the sky's hand on it, what lifts its damage. */
  readonly bookExtra = (id: SkillId): string[] => [this.spellPhase(id)?.text, this.spellPower(id)].filter((x): x is string => !!x);
  /** S2 PLACEHOLDER: the per-row "create Spellstone" opens today's inscribing card (stones in the pouch, skill@rank). */
  readonly bookStone = (id: string) => this.stoneView(id);
  readonly bookStoneArt = (id: string) => this.stoneArt(id);
  /** Accept (and Reset, and the rebound note): the book's tree goes to the save, one write through the gateway. */
  acceptBook(tree: KeeperSkillTree): void {
    this.looks.setTree(tree);
    // The book registered its own words (book.i18n) when it opened, so its line is there to say.
    this.message = this.t('book.accepted');
    this.sound.sfx('five');
    this.tickAbilities();
  }
  /** Open or close the book; closing with changes pending asks the book first (it shows its own confirm). */
  toggleSpellbook(): void {
    if (this.spellbookOpen) { this.requestBookClose(); return; }
    this.spellbookOpen = true; this.sheetOpen = false;
  }
  requestBookClose(): void {
    if (this.spellbookOpen && this.bookDirty) { this.bookCloseAsk++; return; }
    this.closeBookNow();
  }
  closeBookNow(): void { this.spellbookOpen = false; this.bookDirty = false; this.focusWorld(); }
  /** Put a skill on a key (1–8); whatever sat there swaps to where this one was (an empty key stays empty in place). */
  assignSkill(id: string, slot: number): void {
    if (!this.ranked(id) || slot < 1 || slot > 8) return;
    const bar = [...this.loadoutBar];
    while (bar.length < slot) bar.push('');
    const from = bar.indexOf(id), was = bar[slot - 1] ?? '';
    bar[slot - 1] = id;
    if (from >= 0 && from !== slot - 1) bar[from] = was;
    this.looks.setLoadout(trimBar(bar), this.looks.look.aura);
    this.tickAbilities();
  }
  /** Choose the running aura (one at a time); choosing the running one turns it off. */
  toggleAura(id: string): void {
    this.looks.setLoadout(this.loadoutBar, this.loadoutAura === id ? 'none' : id);
    this.tickAbilities();
  }
  /** The zone's band as words ("Lv 6–9"), "Safe ground" in a town, '' where none is written (td-zones.ts). */
  get zoneLabel(): string {
    const z = this.topDown ? this.state.zone : null;
    if (!z) return '';
    if (z.safe) return this.t('play.zone.safe');
    return this.bandLabel(z.band);
  }
  /** S6: a creature's abilities for its Bestiary card (name and the counter line), and a fixed bearer's pack aura. */
  mobAbilities(id: string): { id: string; name: string; counter: string }[] {
    return abilitiesOf(id).map(a => ({ id: a.id, name: this.t('ab.name.' + a.id), counter: this.t('ab.counter.' + a.id) }));
  }
  mobAura(id: string): string | null {
    const a = fixedAura(id, id === 'drowned-acolyte' ? 'drowned-crypts' : '', true);
    return a ? this.t('aura.' + a) : null;
  }
  /** A creature's name in the player's language where the table has one (the new S6 creatures), else its own. */
  mobName(e: { id: string; name: string }): string { const k = 'mob.name.' + e.id, v = this.t(k); return v && v !== k ? v : e.name; }
  mobLore(e: { id: string; lore: string }): string { const k = 'mob.lore.' + e.id, v = this.t(k); return v && v !== k ? v : e.lore; }
  bandLabel(band: readonly [number, number]): string {
    return band[0] === band[1] ? this.t('play.zone.one', { n: band[0] }) : this.t('play.zone.band', { lo: band[0], hi: band[1] });
  }
  /** Is the zone underfoot well above the Keeper ("Dangerous for your level")? */
  get zoneDangerous(): boolean { const z = this.topDown ? this.state.zone : null; return !!z && !z.safe && zoneDanger(z.band, this.huntingLevel); }
  /** A band shown on the Map: is it dangerous for this Keeper? */
  bandDanger(band: readonly [number, number] | undefined): boolean { return zoneDanger(band, this.huntingLevel); }
  /**
   * The place card's small line: the land the Keeper stands in (top-down), else the realm town's. S10b fix: it read the
   * realm town's label ("Infernal") over every land's places, the Three Posts and the Storm-Struck Oak included.
   */
  private get cardRealm(): string {
    const at = this.topDown ? (this.engine as unknown as { whereabouts?: { continent: string } } | undefined)?.whereabouts?.continent ?? '' : '';
    const land = (['ember-isle', 'infernal-reach', 'verdant-wilds', 'umbral-marches'] as const).find(l => at === l || at.startsWith(`${l}-`));
    return land ? titleCase(land.replace(/-/g, ' ')) : this.realmLabel;
  }
  private tickAreaCard(): void {
    const title = this.areaTitle;
    if (!title) return;
    // Settled first: the name must hold for a moment before its card shows (no card for a step over a border).
    if (title !== this.areaCardPending) { this.areaCardPending = title; this.areaCardSince = Date.now(); return; }
    if (title === this.areaCardSeen || Date.now() - this.areaCardSince < 1200) return;
    this.areaCardSeen = title;
    this.areaCard = { title, realm: this.cardRealm, n: (this.areaCard?.n ?? 0) + 1, lv: this.zoneLabel, danger: this.zoneDangerous };
    clearTimeout(this.areaCardTimer);
    this.areaCardTimer = setTimeout(() => this.zone.run(() => { this.areaCard = null; }), 3600);
  }

  /**
   * The creature the enemy bar is measuring, exactly: the engine reports the id
   * and name of the one it measured (no guessing from spawn points, so a mixed
   * hunt is always right). The id is translated (`play.creature.<id>`); the
   * engine's English name covers a creature without a key yet.
   */
  get enemyName(): string {
    const id = this.state.enemyId;
    if (id) {
      const key = `play.creature.${id}`;
      const named = this.t(key);
      if (named !== key) return named;
    }
    return this.state.enemyName || this.t('play.creature.unknown');
  }
  travel(id: RealmTownId): void {
    const town = this.townFor(id);
    if (!town || town.id === this.town.id) { this.closePanel(); return; }
    this.sound.sfx('portal');
    this.town = town;
    this.writePlay({ town: id });
    this.closePanel();
    this.engine?.setTown(town);
  }
  private placesCache: { area: string; rows: PlaceRow[] } | null = null;
  /** The current area's stations for the accessible Places list. Pure data, so it renders on the server too. */
  get places(): PlaceRow[] {
    // Top-down: the places of the level the Keeper is on (the square's stalls and ways out, a dungeon floor's own).
    if (this.topDown && this.engine) {
      const key = `td:${this.state.area ?? ''}`;
      if (this.placesCache?.area !== key) {
        // One row per place (a floor has many seams of one ore: the list names the ore once; the Keeper walks to the nearest).
        const seen = new Set<string>();
        this.placesCache = { area: key, rows: this.engine.places.filter(st => !seen.has(st.id) && !!seen.add(st.id)).map(st => ({ id: st.id, name: titleCase(st.label), blurb: st.blurb ?? '' })) };
      }
      return this.placesCache.rows;
    }
    const area = this.state.areaId ?? this.town.id;
    if (this.placesCache?.area !== area) {
      const stations = (areaOf(this.town, area) ?? this.town).stations;
      this.placesCache = { area, rows: stations.map(station => ({ id: station.id, name: titleCase(station.label), blurb: station.blurb ?? '' })) };
    }
    return this.placesCache.rows;
  }
  toggleGameMenu(): void {
    this.bestiaryOpen = false; this.placesOpen = false;
    this.gameMenuOpen = !this.gameMenuOpen;
    if (this.gameMenuOpen) setTimeout(() => (this.host.nativeElement as HTMLElement).querySelector<HTMLElement>('#game-menu li button')?.focus());
  }
  /** Menu → Lore: the character sheet's lore page. */
  openLore(): void { this.openCharacter(); this.sheetTab = 'lore'; }
  togglePlaces(): void {
    this.bestiaryOpen = false; this.gameMenuOpen = false;
    this.placesOpen = !this.placesOpen;
    this.mapSection = null;
    // The nudge is a one-time thing: seen once the list is open (the entry stays).
    this.lookNudgeShown = this.placesOpen && this.lookNudge;
    if (this.placesOpen && this.lookNudge) { this.looks.markPrompted(); this.lookNudge = false; }
    if (this.placesOpen) setTimeout(() => (this.host.nativeElement as HTMLElement).querySelector<HTMLElement>('#places-list li button')?.focus());
  }
  /** Walk to the place and interact on arrival; with reduced motion, go there and open it at once. */
  choosePlace(place: PlaceRow): void {
    this.placesOpen = false;
    if (this.topDown && !this.inSquare(place.id)) { this.message = this.t(place.id === 'delve' ? 'play.td.soon.delve' : 'play.td.soon.place'); this.focusWorld(); return; }
    if (!this.engine?.goToStation(place.id, this.reducedMotion)) {
      this.message = this.t(this.state.paused ? 'play.hud.msg.closeFirst' : 'play.hud.msg.cannotTravel');
    }
    // The list (and the focused row) is gone: keep the keyboard in the world, not on <body>.
    this.focusWorld();
  }
  /** The Map window's picture, pins and the Keeper's mark (td-engine mapView); null in the side view. */
  get tdMapView(): TdMapView | null {
    return this.topDown ? (this.engine as unknown as { mapView?: (section?: string) => ReturnType<TopDownEngine['mapView']> } | undefined)?.mapView?.(this.mapSection ?? undefined) ?? null : null;
  }
  /** The section the Map shows (null: where the Keeper stands); reset each time the Map opens. */
  mapSection: string | null = null;
  /** Every section of this continent, for the Map's picker (cached per continent: the levels never change). */
  private sectionsCache: { key: string; rows: TdMapSection[] } | null = null;
  get tdMapSections(): TdMapSection[] {
    const eng = this.engine as unknown as { mapSections?: (name: string) => TdMapSection[]; whereabouts?: { continent: string } } | undefined;
    const continent = eng?.whereabouts?.continent ?? '';
    if (!eng?.mapSections) return [];
    if (this.sectionsCache?.key !== continent) this.sectionsCache = { key: continent, rows: eng.mapSections(titleCase(continent.replace(/-/g, ' '))) };
    return this.sectionsCache.rows;
  }
  /** B or the Map's menu: open or fold the Bestiary (cards are rebuilt on open, from the saved kill counts). */
  toggleBestiary(): void {
    if (!this.topDown) return;
    if (this.bestiaryOpen) { this.closeBestiary(); return; }
    this.placesOpen = false;
    const entries = bestiaryEntries(readKills(this.store.read(BESTIARY_KEY)));
    this.bestiary = {
      found: discoveredCount(entries),
      entries: entries.map(e => ({ ...e, lit: this.mobPortrait(e.id, false), dark: this.mobPortrait(e.id, true), shownHaunts: e.haunts.slice(0, 3).map((where, i) => ({ where, band: e.hauntBands[i] ?? null })), moreHaunts: Math.max(0, e.haunts.length - 3) })),
    };
    this.bestiaryOpen = true;
    setTimeout(() => (this.host.nativeElement as HTMLElement).querySelector<HTMLElement>('.td-best .places-close')?.focus());
  }
  /** The Bestiary: pictures to pick from and one card, so the window never scrolls; a phone turns pages of pictures. */
  bestiaryPage = 0;
  /** Pictures a page: all of them on a computer; a phone turns pages (rows of six upright, of four sideways). */
  private get bestiaryPer(): number { const w = globalThis.innerWidth ?? 1280, h = globalThis.innerHeight ?? 720; return w > 900 && h > 500 ? 999 : h > 760 ? 24 : h > 500 ? 12 : h > 360 ? 16 : 12; }
  get bestiaryPages(): number { return Math.ceil((this.bestiary?.entries.length ?? 0) / this.bestiaryPer); }
  get bestiaryAt(): number { return Math.min(this.bestiaryPage, Math.max(0, this.bestiaryPages - 1)); }
  get bestiaryShown() { const n = this.bestiaryPer, p = this.bestiaryAt; return this.bestiary?.entries.slice(p * n, p * n + n) ?? []; }
  /** The picked creature, else the first beaten one on the page, else the first. */
  bestiaryPick: string | null = null;
  get bestiaryCard() { const shown = this.bestiaryShown; return shown.find(e => e.id === this.bestiaryPick) ?? shown.find(e => e.kills > 0) ?? shown[0] ?? null; }
  turnBestiary(by: number): void { this.bestiaryPage = Math.min(this.bestiaryPages - 1, Math.max(0, this.bestiaryAt + by)); }
  closeBestiary(): void { this.bestiaryOpen = false; this.focusWorld(); }

  // ── Town tasks (shared/town-tasks): talk to a giver, accept, hand in; the Tasks rows under the goals ──

  /** A task giver was spoken to (their own spot: beside a keeper's counter, or where they stand). A stall keeper keeps a Trade button. */
  private talkTo(keeperId: string): boolean {
    // The Archivist (shared/grave-goods): no tasks; speaking to them opens their desk, where whispers are silenced.
    if (this.topDown && keeperId === 'archivist') { this.openGraveDesk('archivist'); return true; }
    // A Harbourmaster (td-harbour): the Sailing Board for their pier.
    if (this.topDown && pierOfMaster(keeperId)) { this.openHarbour(pierOfMaster(keeperId)!.id); return true; }
    if (!this.topDown || !this.townTasks.isGiver(keeperId)) return false;
    const view = this.townTasks.talk(keeperId);
    const stall = this.engine?.places.find(p => TOWN_KEEPERS.infernal.some(k => k.id === keeperId && (k.station === p.id || (k.serves ?? []).includes(p.id)))) ?? null;
    // Sexton Wren speaks of the Count first while it is not done (his town tasks are a "Something else" away).
    const story = this.sexton.isGiver(keeperId) ? this.storyTalk(null) : null;
    this.taskTalk = { giver: keeperId, name: giverById(keeperId)?.name ?? keeperId, view, stall, thanks: null, story };
    this.engine?.setPaused(true);
    setTimeout(() => (this.host.nativeElement as HTMLElement).querySelector<HTMLElement>('.td-talk__acts button')?.focus());
    return true;
  }
  // ── The Harbourmasters (play/td/td-harbour, play/harbour): the Sailing Board, the crossing, the arrival ──

  /** The open Sailing Board (the pier's id), or null. */
  harbourBoard: string | null = null;
  /** The crossing under way, or null. */
  voyage: { row: BoardRow; portrait: string; phase: SkyPhase; still: boolean } | null = null;
  pierName(id: string): string { return this.t('harbour.pier.' + id); }
  openHarbour(pier: string): void {
    this.harbourBoard = pier;
    this.engine?.setPaused(true);
    setTimeout(() => (this.host.nativeElement as HTMLElement).querySelector<HTMLElement>('.td-harbour [data-harbour-row][aria-checked="true"], .td-harbour .places-close')?.focus());
  }
  /** The Waystones' Atlas (play/atlas): the land's stones, the one touched lit; null when shut. */
  atlas: { land: string; here: string; stones: AtlasStone[] } | null = null;
  /** An act's Waystone was touched: record it (receipt first, +15 Delving XP once: WaystoneService.light), then show the land's stones. */
  private openAtlas(e: { id: string; area: string; land: string }): void {
    const paid = this.waystones.light(e.id, `td/${e.area}`);
    this.waystones.markSeen(e.id);
    const eng = this.engine as unknown as { landStones?: () => { id: string; name: string; area: string }[] } | undefined;
    // The land's capital stone is the trunk: always touched (world-acts.md §0, "to the capital's for free").
    const known = new Set([...this.waystones.state.lit, e.id, 'reach:pyrehold', 'wilds:rootglass', 'marches:gloamhaven']);
    const stones = (eng?.landStones?.() ?? []).map((s): AtlasStone => {
      const z = TD_ZONES[`${s.area}:T`], def = CONTINENTS[s.area];
      return { id: s.id, name: s.name, section: def?.title ?? s.name, hint: this.t(`atlas.near.${s.id.replace(/^(reach|wilds|marches):/, '')}`), band: z?.band ?? null, safe: def?.townKind !== 'camp', known: known.has(s.id), here: s.id === e.id };
    });
    if (paid?.xp) this.message = this.t('atlas.touched', { name: stones.find(s => s.id === e.id)?.name ?? '', xp: LIGHT_XP });
    this.atlas = { land: e.land, here: e.id, stones };
    this.engine?.setPaused(true);
    this.sound.sfx('portal');
    setTimeout(() => (this.host.nativeElement as HTMLElement).querySelector<HTMLElement>('.td-atlas [data-atlas-row][aria-checked="true"], .td-atlas .places-close')?.focus());
  }
  closeAtlas(): void {
    if (!this.atlas) return;
    this.atlas = null;
    if (!this.voyage && !this.panel && !this.map.open && !this.storyCard && !this.storyScene && !this.taskTalk && !this.harbourBoard) this.engine?.setPaused(false);
    this.focusWorld();
  }
  /** Travel by the Waystones to a touched stone of this land (free): the engine's veil, then the stone. */
  atlasTravel(id: string): void {
    this.closeAtlas();
    (this.engine as unknown as { travelToStone?: (id: string) => boolean } | undefined)?.travelToStone?.(id);
  }
  /** The bosses felled (the Bestiary's kills): the Sailing Board opens an act's ship once its act boss is down. */
  get clearedBosses(): string[] {
    const kills = readKills(this.store.read(BESTIARY_KEY));
    return Object.keys(kills).filter(id => (kills[id] ?? 0) > 0);
  }
  closeHarbour(): void {
    if (!this.harbourBoard) return;
    this.harbourBoard = null;
    if (!this.voyage && !this.panel && !this.map.open && !this.storyCard && !this.storyScene && !this.taskTalk) this.engine?.setPaused(false);
    this.focusWorld();
  }
  /** The Keeper chose a ship and paid (the board took the fare): the crossing begins. */
  sailFrom(e: { row: BoardRow; fare: number }): void {
    const eng = this.engine as unknown as { heroPortrait?: () => string } | undefined;
    this.harbourBoard = null;
    this.voyage = { row: e.row, portrait: eng?.heroPortrait?.() ?? '', phase: this.skyPhase, still: this.reducedMotion };
    this.sound.sfx('coin');
  }
  /** The fade is full: the engine moves the Keeper to the far pier, and its Harbourmaster greets them. */
  voyageDeparted(): void {
    const v = this.voyage;
    if (!v) return;
    (this.engine as unknown as { sail?: (to: string, arrive: string) => void } | undefined)?.sail?.(v.row.to, v.row.arrive);
    const dest = pierById(v.row.destPier);
    if (dest) this.message = this.t('harbour.arrive', { name: dest.master.name, pier: this.pierName(dest.id) });
  }
  voyageDone(): void {
    this.voyage = null;
    if (!this.harbourBoard && !this.panel && !this.map.open && !this.storyCard && !this.storyScene && !this.taskTalk) this.engine?.setPaused(false);
    this.focusWorld();
  }
  closeTalk(): void {
    if (!this.taskTalk) return;
    this.taskTalk = null;
    if (!this.panel && !this.map.open && !this.storyCard && !this.storyScene) this.engine?.setPaused(false);
    this.focusWorld();
  }
  acceptTask(): void {
    const tk = this.taskTalk, task = tk?.view?.task;
    if (!tk || !task || !this.townTasks.accept(task.id)) return;
    this.message = this.t('play.task.taken', { title: this.t(`task.${task.id}.title`) });
    this.sound.sfx('coin');
    // Already done (a delivery the satchel already holds): the giver asks for it at once.
    this.taskTalk = { ...tk, view: this.townTasks.talk(tk.giver) };
    if (this.taskTalk.view?.standing !== 'ready') this.closeTalk();
    this.tickTasks(true);
  }
  handInTask(): void {
    const tk = this.taskTalk, task = tk?.view?.task;
    if (!tk || !task) return;
    const claim = this.townTasks.handIn(task.id);
    if (!claim) { this.message = this.t('play.task.short'); return; }
    const parts = [this.t('play.task.gold', { n: claim.gold }), this.t('play.task.xp', { n: claim.xp })];
    if (claim.material) { parts.splice(1, 0, `${claim.material.qty} ${this.taskThing(claim.material.id)}`); this.gotItem(claim.material.qty, this.taskThing(claim.material.id), claim.material.id); }
    if (claim.gear && task.reward.gear) parts.push(this.taskGearName(task));
    if (claim.potion) { const name = potionById(claim.potion)?.name ?? claim.potion; parts.push(name); this.gotItem(1, name, claim.potion); }
    const reward = parts.join(' · ');
    this.message = this.t('play.task.done', { title: this.t(`task.${task.id}.title`), reward });
    this.sound.sfx('coin'); this.bump('.coin-count');
    this.taskTalk = { ...tk, view: this.townTasks.talk(tk.giver), thanks: { task, reward } };
    this.tickTasks(true);
  }
  /** After the thanks: the next task the giver has, if any. */
  nextTask(): void { if (this.taskTalk) this.taskTalk = { ...this.taskTalk, thanks: null }; }
  /** The stall a keeper keeps (Trade): the talk closes, the stall opens as it always did. */
  tradeInstead(): void {
    const stall = this.taskTalk?.stall;
    this.closeTalk();
    if (stall) this.openStation(stall);
  }
  // ── The Sexton's Count (shared/sexton): Wren's story talk, the world's events, the choice, the journal ──

  /** What Wren says of the Count now (null: it is done, so his town tasks speak). `thanks`: the choice just made. */
  private storyTalk(thanks: { choice: 'kept' | 'rested'; gold: number; xp: number } | null): StoryTalk | null {
    const v = this.sexton.view();
    if (thanks) return { view: v, say: this.t(`sexton.thanks.${thanks.choice}`), task: '', reward: this.t('sexton.reward.paid', { gold: thanks.gold, xp: thanks.xp }), paid: true, notes: [], restOk: false, thanks: thanks.choice };
    if (v.step === 'done') return null;
    const gone = v.step === 'return' && !v.cowlHeld;
    const say = this.t(gone ? 'sexton.ask.returnGone' : `sexton.ask.${v.step}`);
    const reward = this.t('sexton.reward.line', { gold: sextonGold('kept'), xp: SEXTON_REWARD.huntingXp });
    const notes = v.step === 'return'
      ? [v.cowlHeld ? this.t('sexton.choice.rest', { gold: SEXTON_REWARD.restGold }) : this.t('sexton.choice.needCowl'), this.t('sexton.choice.keep')]
      : [];
    return { view: v, say, task: v.step === 'offer' ? this.t('sexton.journal.lead') : this.sextonNeed(v), reward, paid: false, notes, restOk: v.cowlHeld, thanks: null };
  }
  /** The journal entry under way, as one line ("Read the three chalk-marked stones … (1/3)"). */
  sextonNeed(v: SextonView): string {
    const now = v.journal.find(e => e.state === 'now');
    return now ? this.t(`sexton.journal.${now.id}.line`, { n: v.stones }) : '';
  }
  /** Take the Count from Wren. */
  acceptStory(): void {
    const tk = this.taskTalk;
    if (!tk || !this.sexton.accept()) return;
    this.message = this.t('sexton.say.taken');
    this.sound.sfx('coin');
    this.closeTalk();
    this.tickTasks(true);
  }
  /** The end: lay the cowl to rest, or keep it. Wren thanks the Keeper; the window stays open on his words. */
  chooseStory(choice: 'kept' | 'rested'): void {
    const tk = this.taskTalk;
    if (!tk) return;
    const claim = this.sexton.choose(choice);
    if (!claim) return;
    this.message = this.t(`sexton.thanks.${choice}`);
    this.sound.sfx(choice === 'rested' ? 'five' : 'coin'); this.bump('.coin-count');
    this.taskTalk = { ...tk, story: this.storyTalk(claim), view: this.townTasks.talk(tk.giver) };
    this.tickTasks(true);
  }
  /** Wren's town tasks instead of the story (his other talk, the Grave-goods desk). */
  storyElse(): void { if (this.taskTalk) this.taskTalk = { ...this.taskTalk, story: null }; }
  /** The world told the chain something: record it, say it, push the step to the engine. */
  private sextonSaw(ev: SextonEvent): void {
    if (!this.topDown) return;
    const { line, moved } = this.sexton.event(ev);
    if (line) this.message = this.t(line);
    if (moved) { this.sound.sfx(ev.kind === 'grave' || ev.kind === 'door' ? 'five' : 'tap'); this.tickTasks(true); }
  }
  /** The quest journal (the Count's six entries), in the place panel. */
  openJournal(): void {
    if (!this.browser) return;
    this.closeTalk();
    this.showPanel({ kind: 'journal', stationId: 'journal', title: this.t('sexton.journal.title'), kicker: 'Sexton Aldous Wren' });
  }
  /** "Defeat 6 Rivet Maw" / "Bring 6 Cinder Ore" / "Reach the Ember Inn's upstairs". */
  taskNeed(task: TownTask): string {
    if (task.kind === 'visit') return this.t('play.task.need.visit', { place: this.t(`task.place.${task.target}`) });
    return this.t(task.kind === 'hunt' ? 'play.task.need.hunt' : 'play.task.need.deliver', { n: task.n, name: task.kind === 'hunt' ? (MOBS[task.target]?.name ?? task.target) : this.taskThing(task.target) });
  }
  /** What a task pays, as one line: "144 Gold · 2 Ember Residue · 60 Hunting XP · a Rare Keeper's Cowl". */
  taskReward(view: TownTaskView): string {
    const r = view.task.reward;
    const parts = [this.t('play.task.gold', { n: view.gold })];
    if (r.material) parts.push(`${r.material.qty} ${this.taskThing(r.material.id)}`);
    parts.push(this.t('play.task.xp', { n: r.huntingXp }));
    if (r.gear) parts.push(this.taskGearName(view.task));
    if (r.potion) parts.push(this.t('play.task.potionChance', { name: potionById(r.potion.id)?.name ?? r.potion.id, pct: Math.round(r.potion.chance * 100) }));
    return parts.join(' · ');
  }
  /** A daily's reset: "Resets in 5h 12m" (the next local midnight). */
  dailyResets(): string {
    const left = Math.max(0, Math.ceil((dailyResetAt(this.now) - this.now) / 60_000));
    return this.t('play.task.resets', { h: Math.floor(left / 60), m: left % 60 });
  }
  private taskGearName(task: TownTask): string {
    const g = task.reward.gear!;
    return this.t('play.task.gear', { rarity: this.t(`play.task.rarity.${g.rarity}`), name: itemDefinitionById(g.defId)?.name ?? g.defId, level: g.level });
  }
  private taskThing(id: string): string { return materialDisplay(id)?.name ?? itemDefinitionById(id)?.name ?? id; }
  /** Hunts or visits just finished: say who to go back to. */
  private tasksFinished(done: readonly TownTask[]): void {
    for (const task of done) this.message = this.t('play.task.ready', { title: this.t(`task.${task.id}.title`), name: giverById(task.giver)?.name ?? '' });
    if (done.length) this.tickTasks(true);
  }
  private tasksKey = '';
  private taskLevel = '';
  /** The HUD tick: a floor reached counts for a visit; the givers' head marks; the Tasks rows. */
  private tickTasks(force = false): void {
    if (!this.topDown || !this.browser || !this.engine) return;
    const e = this.engine as unknown as { whereabouts?: { level: string }; setTaskMarks?: (m: Record<string, '!' | '?'>) => void };
    const level = e.whereabouts?.level ?? '';
    if (level !== this.taskLevel) { this.taskLevel = level; if (level && level !== 'surface') this.tasksFinished(this.townTasks.visited(level)); }
    const marks = this.townTasks.marks();
    const rows: { id: string; title: string; need: string; have: number; n: number; ready: boolean; giver: string; story?: boolean }[] = this.townTasks.active().map(v => ({ id: v.task.id, title: (v.task.daily ? this.t('play.task.dailyTag') + ' ' : '') + this.t(`task.${v.task.id}.title`), need: this.taskNeed(v.task), have: v.have, n: v.task.n, ready: v.standing === 'ready', giver: giverById(v.task.giver)?.name ?? '' }));
    // The Sexton's Count: its mark over Wren ("!" to take it, "?" to bring the cowl back), its row first on the scroll.
    const sv = this.sexton.view();
    if (sv.step === 'offer' && marks[SEXTON_GIVER] !== '?') marks[SEXTON_GIVER] = '!';
    if (sv.step === 'return') marks[SEXTON_GIVER] = '?';
    if (sv.step !== 'offer' && sv.step !== 'done') rows.unshift({ id: 'sexton-count', title: this.t('sexton.row'), need: this.sextonNeed(sv), have: sv.index - 1, n: sv.journal.length, ready: sv.step === 'return', giver: giverById(SEXTON_GIVER)?.name ?? '', story: true });
    (this.engine as unknown as { setSextonCount?: (s: { step: string; facts: readonly string[] }) => void }).setSextonCount?.({ step: sv.step, facts: SEXTON_FACTS.filter(f => typeof sv.facts[f] === 'number') });
    const key = JSON.stringify([marks, rows]);
    if (!force && key === this.tasksKey) return;
    this.tasksKey = key;
    e.setTaskMarks?.(marks);
    this.taskRows = rows;
    // For tests and tools: the givers' head marks ("bench-smith:!;sexton-wren:!").
    this.canvas?.nativeElement.setAttribute('data-task-marks', Object.entries(marks).map(([id, m]) => `${id}:${m}`).sort().join(';'));
  }
  private readonly portraits = new Map<string, string>();
  /** A creature's first frame, painted by its own code, scaled x3 without smoothing; dark: only its outline filled in. */
  private mobPortrait(id: string, dark: boolean): string {
    const key = `${id}:${dark}`;
    const held = this.portraits.get(key);
    if (held !== undefined) return held;
    const def = MOBS[id];
    if (!def || !this.browser) return '';
    const c = document.createElement('canvas'); c.width = def.w * 3; c.height = def.h * 3;
    const g = c.getContext('2d')!;
    g.imageSmoothingEnabled = false;
    { const cell = mobCell(def); g.drawImage(mobSheet(def), 0, 0, cell.w, cell.h, 0, 0, c.width, c.height); }
    if (dark) { g.globalCompositeOperation = 'source-in'; g.fillStyle = '#0d0813'; g.fillRect(0, 0, c.width, c.height); }
    const url = c.toDataURL('image/png');
    this.portraits.set(key, url);
    return url;
  }
  pinName(pin: TdMapPin): string { return titleCase(pin.label); }
  goPin(pin: TdMapPin): void { this.choosePlace({ id: pin.id, name: titleCase(pin.label), blurb: pin.blurb }); }
  /** Raised skeletons walking with the Keeper (0 in the side view). */
  get tdRaised(): number { return this.topDown ? (this.engine as unknown as { raisedCount?: number } | undefined)?.raisedCount ?? 0 : 0; }
  releaseRaised(): void { (this.engine as unknown as { releaseRaised?: () => number } | undefined)?.releaseRaised?.(); this.focusWorld(); }
  /** Whether the top-down square has this station (a stall the Keeper can walk to). */
  private inSquare(id: string): boolean { return !!this.engine?.places.some(p => p.id === id); }
  /**
   * The first-session goal: buy a building, defeat a Maw, forge the blade, dig
   * in the Delve. Read from the save on the HUD tick (never stored itself), so
   * it moves on the moment the thing is done, wherever it was done.
   */
  private refreshGuide(): void {
    const progress = this.activity.snapshot.progress;
    const worn = this.inventory.snapshot.equipped['weapon'];
    // One World: the settlement's street is the town ('infernal'); under it, the Delve; elsewhere the region.
    const areaId = this.state.world
      ? this.state.region === 'basalt-seamworks' ? this.town.id : this.state.region === 'ember-delve' ? 'ember-delve' : this.state.region ?? this.town.id
      : this.state.areaId ?? this.town.id;
    // Top-down: the prologue (td/td-prologue.ts), one step at a time, per character.
    const goal = this.topDown ? this.tickPrologue() : firstGoal({
      ...(this.state.world ? { world: { mawX: ROAD_MAW_APPROACH_X } } : {}),
      bought: this.boughtBuilding,
      noBuildings: INCOME_RETIRED,
      hunted: (progress.xpByDiscipline['hunting'] ?? 0) > 0,
      crafted: this.activity.snapshot.craftedBasaltEdge || !!this.edge || (progress.xpByDiscipline['forge'] ?? 0) > 0,
      edge: !!this.edge,
      armed: !!worn && !worn.explorerId,
      dug: this.delve.hasDug('ember-delve'),
      areaId,
      ore: this.ore,
      ember: this.ember,
    });
    // After the four goals: the Rune Forge, once, the first time a strike is affordable (the side view's).
    const next = goal ?? (this.topDown ? null : runeForgeHint({
      goalsDone: true,
      gold: this.economy.snapshot.gold,
      strikeCost: STRIKE_COST,
      seen: this.runeHintSeen,
      areaId,
    }));
    if (next?.key !== this.guide?.key || next?.n !== this.guide?.n || next?.vars?.['skill'] !== this.guide?.vars?.['skill']) this.guide = next;
    this.tickStory({
      met: this.glimVoice.met,
      // Top-down: the Prologue's beats read the game the island teaches (a hearth lit, a way down the mine).
      bought: this.topDown ? this.hearth.state.lit.length > 0 : this.boughtBuilding,
      armed: !!worn && !worn.explorerId,
      hunted: (progress.xpByDiscipline['hunting'] ?? 0) > 0,
      dug: this.topDown ? this.activity.snapshot.miningAccepted > 0 || (progress.xpByDiscipline['mining'] ?? 0) > 0 : this.delve.hasDug('ember-delve'),
    });
    this.tickGlim(areaId, !goal, (progress.xpByDiscipline['hunting'] ?? 0) > 0, !!worn && !worn.explorerId);
    this.tickBond(areaId);
    this.tickPets();
  }

  /**
   * The top-down prologue's tick (td/td-prologue.ts): file what the save cannot show (a few tiles walked, the
   * Spellbook or the Satchel opened while it was the step), point Glim's chevrons at the step's thing, have Glim say
   * the step's tip once, and return the goal line's view (null: the prologue is over for this Keeper).
   */
  private tickPrologue(): FirstGoalView | null {
    const story = this.story.state;
    const facts = {
      level: this.huntingLevel,
      filed: story.tut ?? [],
      skipped: !!story.skip,
      hearthLit: this.hearth.state.lit.length > 0,
      hunted: (this.activity.snapshot.progress.xpByDiscipline['hunting'] ?? 0) > 0,
      goldEarned: this.economy.snapshot.totalGoldEarned > 0,
      storyTaken: this.sexton.view().step !== 'offer',
    };
    let step = prologueStep(facts);
    // What happens where the Keeper stands: filed the moment it is seen, so the line moves on in the same tick.
    if (step === 'walk' && this.state.x !== undefined && this.state.y !== undefined) {
      const at = { x: this.state.x, y: this.state.y };
      if (!this.proWalkFrom || this.proStep !== 'walk') this.proWalkFrom = at;
      else if (Math.hypot(at.x - this.proWalkFrom.x, at.y - this.proWalkFrom.y) >= PROLOGUE_WALK_TILES * 16) this.story.fileTut('walk');
    }
    if (step === 'book' && this.spellbookOpen) this.story.fileTut('book');
    if (step === 'bag' && this.bagOpen) this.story.fileTut('bag');
    if (step) step = prologueStep({ ...facts, filed: this.story.state.tut ?? [] });
    (this.engine as unknown as { setGuide?: (kind: string | null) => void } | undefined)?.setGuide?.(guideFor(step));
    // The prologue just ended here (not a Keeper who was past it on arrival): Glim says so, once.
    if (!step && this.proWasOn && !this.story.state.skip) this.message = this.t('play.pro.done');
    this.proWasOn = !!step;
    this.proStep = step;
    // A tip for a step already done goes (the line on screen always matches the scroll).
    const said = this.glimVoice.speech?.key;
    if (said?.startsWith('play.pro.tip.') && said !== (step ? tipKey(step) : '')) this.glimVoice.dismiss();
    if (!step) return null;
    // Glim introduces each step once a session, when nothing else is on screen (the meeting line comes first).
    if (step !== this.proTipped && this.glimVoice.met && !this.panel && this.glimVoice.react(tipKey(step), Date.now(), 8000)) this.proTipped = step;
    const look = this.looks.look;
    const slot1 = this.tdAbilities[0]?.id as SkillId | undefined;
    const skill = slot1 && TD_SKILLS[slot1] ? this.t(TD_SKILLS[slot1].nameKey) : '';
    return prologueView(step, look.vocation, this.touchUi, skill);
  }
  /** "Skip tutorial": this Keeper has played before. The prologue is over for them (the save's own beats stay). */
  skipPrologue(): void {
    this.story.skipTut();
    (this.engine as unknown as { setGuide?: (kind: string | null) => void } | undefined)?.setGuide?.(null);
    this.guide = null;
    this.proWasOn = false;
    this.message = this.t('play.pro.skipped');
    this.focusWorld();
  }

  // ── Pets (shared/pets; docs/handoff/pets.md) ──

  /**
   * The pets' roles and Glim being alive (companion-host.ts; docs/handoff/pets-and-glim-alive.md):
   * pet XP and finds, Glim's reactions, the chat card, catch-the-light.
   */
  readonly companions = new CompanionHost({
    engine: () => this.engine ?? null,
    pets: this.pets,
    glim: this.glim,
    voice: this.glimVoice,
    t: (key, vars) => this.t(key, vars),
    sfx: cue => this.sound.sfx(cue),
    toast: text => { this.message = text; this.toastLoot(text); },
    grant: (grantId, item, qty) => this.inventory.grantStack(grantId, item, qty),
    itemName: id => materialDisplay(id)?.name ?? titleCase(id.replace(/-/g, ' ')),
    busy: () => !!this.panel || !!this.storyCard || !!this.storyScene || !!this.glimTalk || this.map.open || this.petsOpen,
    tipContext: () => this.tipContext(),
    repushPet: () => { this.petKey = ''; this.pushPet(); },
  });
  /** Where the Keeper is, for one of Glim's tips. */
  private tipContext(): TipContext {
    if (this.state.fishing || this.state.canFish) return 'fishing';
    if (this.state.delve) return 'delve';
    if (followingPet(this.pets.state) && Math.random() < .35) return 'pets';
    return (this.state.enemyHp ?? 0) > 0 || this.town.hunts.some(h => h.id === this.state.areaId) ? 'hunt' : 'town';
  }
  /** Tap Glim: the chat card. */
  /** The HUD icon's face: Glim's current mood in the world. */
  get glimIconMood(): GlimMood { return (this.glimAt?.mood as GlimMood | undefined) ?? 'calm'; }
  openGlimChat(): void {
    if (this.glimTalk) return;
    this.glimVoice.dismiss();
    this.companions.openChat();
  }
  closeGlimChat(): void { this.companions.closeChat(); this.focusWorld(); }
  /** "Quiet Glim" is on (the chat card shows the switch). */
  get glimQuiet(): boolean { return this.browser && this.glim.quiet; }

  private petsAt = 0;
  private petKey = '';
  /** The Star Owlet's ore cells (the maps mark them), re-read once a second in the Delve. */
  petScentCells: { col: number; row: number }[] = [];
  /** Something new waits in the pet well (an egg, or a rescue to name). */
  get petWellNew(): boolean {
    const state = this.browser ? this.pets.state : null;
    return !!state && Object.values(state.pets).some(r => !isHatched(r) || !r.name);
  }
  /** The pet well's picture: the pet following, else the first egg or pet, else empty. */
  get petWellArt(): string {
    if (!this.browser) return '';
    const state = this.pets.state;
    const id = state.active || Object.keys(state.pets)[0];
    const rec = id ? state.pets[id] : undefined;
    const def = id ? petDef(id) : undefined;
    if (!rec || !def) return '';
    return isHatched(rec) ? petPortrait(def.id, 'idle0', rec.hat, 2) : eggPortrait(def.id, 0, 2);
  }
  /**
   * The pets' tick (once a second): find any pet the ledgers have earned (a
   * crate opened, a corridor cleared, the Herald's third day, a guardian's
   * fall), say so, let Glim greet each one once, and hand the follower to the
   * engine.
   */
  private tickPets(): void {
    if (!this.browser || !this.engine) return;
    const now = Date.now();
    if (now - this.petsAt < 1000) return;
    this.petsAt = now;
    const found = this.pets.find({
      tally: this.pets.state.tally,
      claimDays: this.bounties.state.claimDays,
      flag: id => this.delve.isClaimed(id),
    }, now);
    for (const def of found) {
      const name = this.t('play.pet.name.' + def.id);
      this.toastLoot(this.t(def.arrival === 'egg' ? 'play.pet.toast.egg' : 'play.pet.toast.rescue', { name }), def.arrival === 'egg' ? eggPortrait(def.id, 0, 2) : petPortrait(def.id, 'happy', false, 2));
      this.message = this.t(def.arrival === 'egg' ? 'play.pet.toast.egg' : 'play.pet.toast.rescue', { name });
      this.pulseSatchel();
      this.sound.sfx('chirp');
    }
    this.pushPet();
    // Glim's first word about each pet, once ever (stamped in Glim's own memory).
    if (this.glimVoice.met) {
      for (const [id, rec] of Object.entries(this.pets.state.pets)) {
        const stamp = `pet.${id}`;
        if (isHatched(rec) && !this.glim.state.said[stamp]) {
          this.glim.said(stamp);
          this.glimVoice.bond({ id: stamp, key: `play.pet.glim.${id}` });
        }
      }
    }
  }
  /** The follower, its name and hat, to the engine (only when they change). */
  private pushPet(): void {
    if (!this.engine) return;
    const state = this.pets.state;
    const def: PetDef | null = followingPet(state);
    const rec = def ? state.pets[def.id] : undefined;
    const command = this.pets.command;
    const grown = def ? this.companions.petLevel(def.id) : { level: 1, second: false };
    const key = def && rec ? `${def.id}|${rec.name}|${rec.hat}|${command}|${grown.level}` : '';
    if (key === this.petKey) return;
    this.petKey = key;
    const role = def ? PET_ROLES[def.id] : null;
    this.engine.setPet(def && rec && role ? {
      id: def.id, name: rec.name, hat: rec.hat, ability: def.ability,
      role: role.role, move: role.move, second: grown.second ? role.second : null, level: grown.level, command,
    } : null);
    this.fishKey = '';
    this.pushFishing();
  }
  /** Where the pet is (the canvas's data-pet-* for the e2e). */
  get petAt(): { id: string; x: number; y?: number; state: string; fetching: boolean; glow: boolean; act: string; hits: number; gathers: number; finds: number; heals: number; command: string; level: number } | null { return this.engine?.petView ?? null; }
  /** Top-down: the pet chip by the portrait (its face, its name, what it is doing); it opens the pet sheet. */
  get tdPet(): { id: string; name: string; doing: string; state: string; face: string } | null {
    const at = this.topDown ? this.petAt : null;
    if (!at) return null;
    const name = this.pets.record(at.id)?.name || this.t('play.pet.name.' + at.id);
    const face = (this.engine as unknown as { petFace?: () => string } | undefined)?.petFace?.() ?? '';
    return { id: at.id, name, doing: this.t('play.pet.doing.' + at.state), state: at.state, face };
  }
  /** The helper of the pet following, or null. */
  private get petAbility(): PetDef['ability'] | null { return this.browser ? followingPet(this.pets.state)?.ability ?? null : null; }
  openPets(): void { this.placesOpen = false; this.petsOpen = true; this.sound.sfx('open'); }
  closePets(): void { this.petsOpen = false; this.pushPet(); }
  /** The pet sheet asked the pet in the world to react (a meal, its trick, a hatch). */
  petFelt(event: { id: string; kind: 'happy' | 'love' | 'trick' | 'hatch' }): void {
    this.pushPet();
    if (event.kind === 'hatch') { this.sound.sfx('hatch'); this.petsAt = 0; this.tickPets(); }
    if (event.kind === 'trick') this.companions.petTrick();
    this.engine?.petFeel(event.kind === 'trick' ? 'trick' : event.kind === 'love' ? 'love' : 'happy');
  }
  /** A command from the pet card (Follow / Stay / Fight / Gather / Play). */
  petCommanded(cmd?: string): void {
    this.petKey = ''; this.pushPet();
    // Follow / Fight call the pet, the raised and the called back to his side (td-roam); the rest then roam again when he stands still.
    if (cmd === 'follow' || cmd === 'fight') (this.engine as unknown as { callCompanions?: () => void } | undefined)?.callCompanions?.();
  }

  // ── The bond with Glim (shared/glim/glim-bond.ts) ──

  /** The talk card open over the world (a talk Glim offered), or null. */
  glimTalk: string | null = null;
  private bondAt = 0;
  private bondSeenAt = 0;
  private bondBackChecked = false;
  private senseKey = '';
  private noticeId = '';
  /**
   * The bond's tick (once a second): file the shared moments the ledgers show
   * (a place, a carving, a mission, a first catch, a depth, the compass), the
   * warm hello after a while away, and a stage or quest step reached. While
   * the play view catches up with a loaded save, nothing is said.
   */
  private tickBond(areaId: string): void {
    if (!this.browser || !this.glimVoice.met) return;
    const now = Date.now();
    if (now - this.bondAt < 1000) return;
    this.bondAt = now;
    // The warm hello: checked once a visit, against the stamp left by the last one. Never a guilt trip.
    if (!this.bondBackChecked) {
      this.bondBackChecked = true;
      const last = this.glim.state.seenAt;
      if (last && now - last >= BACK_AFTER_MS) {
        const n = this.glim.state.moments.filter(m => m.startsWith('back:')).length + 1;
        this.glim.addMoments([`back:${n}`]);
        this.glimVoice.bond({ id: 'back', key: coloured('glim.line.back', this.glim.answerTo('deep'), answersFor('deep')) });
      }
    }
    if (now - this.bondSeenAt >= 5 * 60_000) { this.bondSeenAt = now; this.glim.seen(now); }
    this.bondMoments(momentsFrom({
      areaId,
      inscriptions: this.delveLore.inscriptions(),
      missionsDone: DELVE_MISSIONS.filter(m => this.quests.isMissionDone(m.id)).map(m => m.id),
      caught: Object.keys(this.fishing.save.caught).filter(id => !CRATE_IDS.includes(id)),
      deepest: this.delve.hasDug('ember-delve') ? this.bounties.state.deepest : -1,
      compass: this.compassHeld,
    }));
  }
  /** File moments; when live, a stage reached offers its talk and a quest step says so. */
  private bondMoments(ids: string[]): void {
    if (!this.browser || !this.glimVoice.met) return;
    const added = this.glim.addMoments(ids);
    const live = Date.now() - this.openedAt >= STORY_CATCH_UP_MS;
    const stage = this.glim.stage;
    if (stage.n > this.glim.state.peak) {
      this.glim.reachStage(stage.n);
      const talk = nextTalk(stage, this.glim.state.moments);
      if (live) this.glimVoice.bond({ id: `stage.${stage.n}`, key: `glim.line.stage.${stage.n}`, ...(talk ? { talk: talk.id } : {}) });
    }
    if (!live) return;
    for (const id of added) {
      const n = Number(id.startsWith('quest:') ? id.slice(6) : 0);
      if (n >= 1 && n <= 5) this.glimVoice.bond({ id, key: `glim.line.quest.${n}` });
    }
  }
  /** Say a bond ability's line, at most once per `cooldownMs` (remembered through the gateway). */
  private bondLine(id: string, key: string, cooldownMs: number, vars?: Record<string, string | number>): void {
    const stamp = `bond.${id}`;
    const last = this.glim.state.lastAt[stamp] ?? 0;
    if (last && Date.now() - last < cooldownMs) return;
    this.glim.said(stamp);
    this.glimVoice.bond({ id: stamp, key, ...(vars ? { vars } : {}) });
  }
  /**
   * The bond's abilities, in the Delve (once a second): the sense (Glim
   * brightens near a room no lantern has touched or an uncopied carving), the
   * notice (a rare find near, and which way) and the way home (said when the
   * shaft is far). Each is open only at its stage.
   */
  private tickBondAbilities(read: ReadonlySet<string>): void {
    if (!this.engine || !this.glimVoice.met) return;
    const at = this.engine.keeperCell();
    const stage = this.glim.stage;
    let bright = false;
    if (at && hasAbility(stage, 'sense')) {
      const near = this.engine.compassTarget(id => read.has(id));
      if (near && Math.hypot(near.col - at.col, near.row - at.row) <= SENSE_CELLS) {
        bright = true;
        const key = `${near.col},${near.row}`;
        if (key !== this.senseKey) {
          this.senseKey = key;
          this.bondLine('sense', coloured('glim.line.sense', this.glim.answerTo('like'), answersFor('like')), 10 * 60_000);
        }
      }
    }
    this.bondBright = bright;
    this.engine.setGlimBright(bright || this.cabinetBright);
    if (!at) return;
    if (hasAbility(stage, 'notice')) {
      const rare = this.engine.rareNear(GLIM_RARE_KINDS, NOTICE_CELLS);
      if (rare && rare.id !== this.noticeId) {
        this.noticeId = rare.id;
        const dir = this.t(rare.col + rare.w / 2 >= at.col ? 'glim.dir.east' : 'glim.dir.west');
        this.bondLine('notice', coloured('glim.line.notice', this.glim.answerTo('mark'), answersFor('mark')), 15 * 60_000, { dir });
      }
    }
    if (hasAbility(stage, 'way')) {
      const way = wayHome(at, this.engine.mapSource()?.shafts ?? []);
      if (way && way.cols + way.rows >= WAY_FAR_CELLS) {
        this.bondLine('way', way.dir === 'here' ? 'glim.line.wayHere' : 'glim.line.way', 20 * 60_000,
          { cols: way.cols, rows: way.rows, dir: way.dir === 'here' ? '' : this.t(`glim.dir.${way.dir}`) });
      }
    }
  }
  /** Talk (on a bond line): the talk card opens over the world, which waits. */
  openGlimTalk(id: string): void {
    this.glimTalk = id;
    this.glimVoice.dismiss();
    this.bagOpen = false; this.placesOpen = false;
    this.engine?.setHover(null);
    this.engine?.setPaused(true);
    setTimeout(() => (this.host.nativeElement as HTMLElement).querySelector<HTMLElement>('.glim-talk-card button')?.focus({ preventScroll: true }));
  }
  closeGlimTalk(): void {
    if (!this.glimTalk) return;
    this.glimTalk = null;
    if (!this.panel && !this.map.open && !this.storyCard && !this.storyScene) this.engine?.setPaused(false);
    this.focusWorld();
  }
  /**
   * The story's tick: file the beats the save has reached; a live beat's lines
   * go to Glim's line (in order, after anything on screen), and a crossed act
   * boundary raises its card once the Keeper is back in the world.
   */
  private tickStory(goals: { met: boolean; bought: boolean; armed: boolean; hunted: boolean; dug: boolean }): void {
    if (!this.browser) return;
    const live = Date.now() - this.openedAt >= STORY_CATCH_UP_MS;
    const before = new Set(this.story.state.beats);
    const lines = this.story.advance({
      ...goals,
      inscriptions: this.delveLore.inscriptions(),
      missionDone: id => this.quests.isMissionDone(id),
      wardenDown: this.delve.isClaimed(WARDEN_FLAG),
      cabinets: this.cabinets.count(),
    }, live);
    if (live) for (const beat of this.story.state.beats) if (!before.has(beat)) this.scenesLive.add(beat as StorySceneId);
    if (lines.length) this.glimVoice.story(lines);
    this.tickKeepers(goals);
    if (!this.storyCard && !this.storyScene && !this.glimTalk && !this.panel && !this.map.open && !this.state.defeated) {
      // A scene first (the act's last scene comes before the card that ends the act), then a card.
      const scene = live ? this.story.pendingScenes().find(id => this.scenesLive.has(id) || !this.sceneOwedShown) : undefined;
      const card = scene ? null : this.story.pendingCard();
      if (scene) this.openStoryScene(scene);
      else if (card) this.openStoryCard(card);
    }
  }
  /** The last story beats + station deeds handed to the town keepers (world/keeper-lines.ts). */
  private keeperKey = '';
  /**
   * The town keepers speak to where the Keeper is in the story and what they
   * have done at each station (a first craft, a first sale). Read off the save
   * on the HUD tick; the engine hears only when something changed.
   */
  private tickKeepers(goals: { bought: boolean; hunted: boolean; dug: boolean }): void {
    if (!this.engine) return;
    const progress = this.activity.snapshot.progress;
    const inv = this.inventory.snapshot;
    const economy = this.economy.snapshot;
    const deeds = keeperDeeds({
      forged: this.activity.snapshot.craftedBasaltEdge || (progress.xpByDiscipline['forge'] ?? 0) > 0,
      sold: inv.sold,
      inVault: inv.inVault,
      strikes: economy.totalClicks,
      socketed: inv.items.some(item => !!item.sockets?.some(Boolean)),
      bought: goals.bought,
      hunted: goals.hunted,
      dug: goals.dug,
      topSkill: Math.max(0, ...SKILLS.map(skill => skillLevel(progress, skill.id))),
      fished: (progress.xpByDiscipline['fishing'] ?? 0) > 0,
      mission: DELVE_MISSIONS.some(mission => this.quests.isMissionDone(mission.id)),
      bountied: this.bounties.state.total > 0,
      slated: this.slateTier > 0,
      goldEarned: economy.totalGoldEarned,
    });
    const beats = this.story.state.beats;
    // The hour the keepers notice (world/keeper-lines.ts KeeperHour): the world clock's sky.
    const hour = this.skyPhase;
    const key = `${beats.join(',')}|${deeds.join(',')}|${hour}`;
    if (key === this.keeperKey) return;
    this.keeperKey = key;
    this.engine.setKeeperContext({ beats: new Set(beats), deeds: new Set(deeds), hour });
  }
  private openStoryCard(id: StoryCardId): void {
    this.storyCard = { id, paragraphs: Array.from({ length: STORY_CARD_PARAGRAPHS[id] }, (_, n) => `story.card.${id}.p${n + 1}`) };
    this.bagOpen = false; this.placesOpen = false;
    this.glimVoice.dismiss();
    this.engine?.setHover(null);
    this.engine?.setPaused(true);
    setTimeout(() => (this.host.nativeElement as HTMLElement).querySelector<HTMLElement>('.story-card__go')?.focus({ preventScroll: true }));
  }
  private openStoryScene(id: StorySceneId): void {
    if (!this.scenesLive.has(id)) this.sceneOwedShown = true;
    this.storyScene = id;
    this.bagOpen = false; this.placesOpen = false;
    this.glimVoice.dismiss();
    this.engine?.setHover(null);
    this.engine?.setPaused(true);
    setTimeout(() => (this.host.nativeElement as HTMLElement).querySelector<HTMLElement>('.story-scene-card .ss__go')?.focus({ preventScroll: true }));
  }
  /** Take it (or Escape, which still files it: a reward is never lost to a skip). The world moves again. */
  closeStoryScene(): void {
    const id = this.storyScene;
    if (!id) return;
    this.storyScene = null;
    this.scenesLive.delete(id);
    this.story.playScene(id);
    if (!this.panel && !this.map.open) this.engine?.setPaused(false);
    this.focusWorld();
  }
  /** Continue (or Escape): the card is filed as shown and the world moves again. */
  closeStoryCard(): void {
    const card = this.storyCard;
    if (!card) return;
    this.storyCard = null;
    this.story.cardShown(card.id);
    if (!this.panel && !this.map.open) this.engine?.setPaused(false);
    this.focusWorld();
  }
  /** Who says the line on screen: Glim (null), or the keeper whose story line it is. */
  get sayer(): { name: string; monogram: string; color: string; portrait: string | null } | null {
    const speaker = this.glimVoice.speech?.story?.speaker;
    if (!speaker || speaker === 'glim') return null;
    const npc = npcById(speaker);
    // The pixel Keeper's face (cached per id); the monogram stays for the faceless.
    return npc ? { name: npc.name, monogram: npc.monogram, color: npc.color, portrait: npcPortrait(npc.id) } : null;
  }
  /** The chapter the goal line belongs to (the Prologue wraps the four first goals). */
  get chapterTag(): string {
    return this.story.state.chapter === 'prologue' ? this.t('story.chapter.prologue') : '';
  }
  /** Glim's tick: maybe a line (glim.ts nextLine), the sprite shown once met, and where it is. */
  private tickGlim(areaId: string, goalsDone: boolean, hunted: boolean, armed: boolean): void {
    const voice = this.glimVoice;
    voice.tick({ now: Date.now(), panelOpen: !!this.panel || !!this.storyCard || !!this.storyScene || !!this.glimTalk, areaId, armed, hunted, goalsDone, dimmed: !!this.glimAt?.dimmed });
    if (!this.engine) return;
    this.engine.setGlim(voice.met, voice.justMet);
    voice.justMet = false;
    const at = this.engine.glimView;
    this.glimAt = at.shown ? { x: at.x, targetX: at.targetX, arrived: at.arrived, dimmed: at.dimmed, bright: at.bright, mood: at.mood, trail: at.trail, lamp: at.lamp } : null;
    this.companions.tick(this.state, this.pushed.maxHp, this.skyNow ?? null);
  }
  /** The goal row's Glim button: the next step of this goal's hint ladder; step 3 is Show me. */
  askGlim(): void {
    const goal = this.guide;
    if (!goal) return;
    // The prologue: Glim says the step's tip again and points (its chevrons are already out).
    if (this.topDown && this.proStep) { this.glimVoice.answer(tipKey(this.proStep), Date.now(), 8000); return; }
    const hint = this.glimVoice.ask(`goal.${goal.id}`, goal.key, Date.now());
    if (hint.walk) this.showGoal();
  }
  /** "Ask Glim for a hint (2 of 3)". */
  get glimAskLabel(): string {
    const goal = this.guide;
    if (!goal) return '';
    if (this.topDown && this.proStep) return this.t('play.glim.askDone');
    const { next, top } = this.glimVoice.peek(`goal.${goal.id}`, goal.key);
    return top ? this.t('play.glim.ask', { n: next, total: top }) : this.t('play.glim.askDone');
  }
  dismissGlim(): void {
    this.glimVoice.dismiss();
    this.focusWorld();
  }
  /** The Rune Forge hint was followed, dismissed, or the forge opened: it never shows again. */
  private runeHintSeen = this.readRuneHintSeen();
  private readRuneHintSeen(): boolean {
    if (!this.browser) return false;
    try { return localStorage.getItem(RUNE_HINT_KEY) === '1'; } catch { return false; }
  }
  private markRuneHintSeen(): void {
    if (this.runeHintSeen) return;
    this.runeHintSeen = true;
    try { localStorage.setItem(RUNE_HINT_KEY, '1'); } catch { /* private mode: the hint is gone for this page only */ }
    if (this.guide?.id === 'rune') this.guide = null;
  }
  /** "Not now" on the Rune Forge hint. */
  hideHint(): void {
    this.markRuneHintSeen();
    this.focusWorld();
  }
  /** "Show me": walk to the goal's place (and use it on arrival), or to its spot on the floor. */
  showGoal(): void {
    // Re-read first: a press right after an area change must not use the last area's target
    // (the Homestead's 'passage' is the Seamworks' east passage to the Quarry).
    this.refreshGuide();
    const target = this.guide?.target;
    if (!target || !this.engine) return;
    // The prologue: walk to the step's thing and use it (light the hearth, talk to the Sexton, close in, the coins).
    if ('guide' in target) {
      const eng = this.engine as unknown as { guideGo?: () => boolean; guideFar?: () => number };
      // Far off (over ~40 tiles) it does not walk the whole way: Glim points and says how far.
      const far = eng.guideFar?.() ?? 0;
      if (far > 0) { this.message = this.t('play.pro.far', { n: far }); this.focusWorld(); return; }
      const went = eng.guideGo?.() ?? false;
      if (!went) this.message = this.t(this.state.paused ? 'play.hud.msg.closeFirst' : target.guide === 'foe' || target.guide === 'gold' ? 'play.pro.none' : 'play.hud.msg.cannotTravel');
      this.focusWorld();
      return;
    }
    if (this.guide?.id === 'rune') this.markRuneHintSeen();
    this.placesOpen = false;
    // Top-down: the square walks to what it has; the hunt and the mines are not in the world yet (no 2D detour, owner).
    if (this.topDown && ('x' in target || !this.inSquare(target.station))) {
      this.message = this.t('x' in target ? 'play.td.soon.hunt' : target.station === 'delve' ? 'play.td.soon.delve' : 'play.td.soon.place');
      this.focusWorld();
      return;
    }
    const ok = 'station' in target
      ? this.engine.goToStation(target.station, this.reducedMotion)
      : this.reducedMotion ? (this.engine.placeAt(target.x), true) : this.engine.moveTo(target.x);
    if (!ok) this.message = this.t(this.state.paused ? 'play.hud.msg.closeFirst' : 'play.hud.msg.cannotTravel');
    // Glim flies ahead to the place and back, leaving a short trail (it sits still under reduced motion).
    else this.engine.glimShowMe(target);
    this.focusWorld();
  }
  /** Close the Places list from the keyboard and hand focus back to its toggle. */
  private closePlaces(): void {
    this.placesOpen = false;
    setTimeout(() => (this.host.nativeElement as HTMLElement).querySelector<HTMLElement>('.places-toggle')?.focus({ preventScroll: true }));
  }
  async joinRoom(name: string): Promise<void> {
    if (this.joining || !name.trim()) return;
    this.joining = true;
    try { await this.room?.join(name.trim()); } finally { this.joining = false; }
  }
  leaveRoom(): void { this.room?.leave(); }
  /** "Hearth · 3 online" when in the room, "Hearth · chat" before joining. */
  get hearthPill(): string {
    const tail = this.social.connected ? this.t('play.hearth.online', { n: this.social.players.length }) : this.t('play.hearth.chat');
    return `${this.t('play.hearth.name')} · ${tail}`;
  }
  /** Open or fold the Hearth chat; focus follows (into the form, or back to the pill). */
  toggleHearth(): void {
    this.hearthOpen = !this.hearthOpen;
    this.rememberHearth(this.hearthOpen);
    // The open panel and the satchel book share the right of the HUD strip: one at a time.
    if (this.hearthOpen) this.closeBag();
    const root = this.host.nativeElement as HTMLElement;
    setTimeout(() => {
      const target = this.hearthOpen
        ? root.querySelector<HTMLElement>('.dock input:not([disabled])') ?? root.querySelector<HTMLElement>('.hearth-hide')
        : root.querySelector<HTMLElement>('.hearth-pill');
      target?.focus({ preventScroll: true });
    });
  }
  private readHearthOpen(): boolean {
    try { return localStorage.getItem(HEARTH_OPEN_KEY) === '1'; } catch { return false; }
  }
  private rememberHearth(open: boolean): void {
    try { localStorage.setItem(HEARTH_OPEN_KEY, open ? '1' : '0'); } catch { /* private mode: the pill simply starts folded */ }
  }
  async sendChat(input: HTMLInputElement): Promise<void> {
    if (this.sending || !input.value.trim()) return;
    this.sending = true;
    const text = input.value.trim();
    // The Seam-Cant typed (design-bible §4.0, Tibia's `exori vis`): a learned spell's words cast it instead of chatting.
    if (this.castWords(text)) { input.value = ''; this.sending = false; return; }
    // "/w Name words" (or /w "Two Words" words) whispers one Keeper in the room (protocol 4).
    const w = /^\/w\s+(?:"([^"]+)"|(\S+))\s+(.+)$/i.exec(text);
    if (w) {
      try {
        const name = (w[1] ?? w[2]).toLowerCase();
        const target = this.social.players.find(p => p.id !== this.social.id && p.name.toLowerCase() === name);
        if (!target) { this.logGame(this.t('play.social.noOne', { name: w[1] ?? w[2] })); return; }
        const why = await this.room?.whisper(target.id, w[3]) ?? 'offline';
        if (!why) { if (input.value.trim() === text) input.value = ''; } else this.logGame(this.t('play.social.failed', { why }));
      } finally { this.sending = false; }
      return;
    }
    // "/p words" in the Chat tab goes to the party (Tibia's party channel shortcut).
    const toParty = /^\/p\s+(.+)$/i.exec(text);
    if (toParty && this.inParty) {
      try { if (await this.room?.partyChat(toParty[1])) { if (input.value.trim() === text) input.value = ''; } } finally { this.sending = false; }
      return;
    }
    try { if (await this.room?.chat(text)) { if (input.value.trim() === text) input.value = ''; } } finally { this.sending = false; }
  }
  /** Typed spell words: the class's active that says them goes off (or says why not). False when no spell says them. */
  private castWords(text: string): boolean {
    const said = text.toLowerCase().replace(/\s+/g, ' ').trim();
    // Lumvesh with a name (design-bible §4.6, Tibia's exiva "name"): `lum vesh "ink abbess"` seeks that one.
    const named = this.topDown ? /^lum vesh\s+["“']?(.+?)["”']?$/.exec(said) : null;
    if (named && this.ranked('seek')) {
      const why = (this.engine as unknown as { seekFor?: (name: string | null) => string | null } | undefined)?.seekFor?.(named[1]);
      if (why && why !== 'noseek') this.message = this.t(`play.td.ability.${why}`);
      this.tickAbilities();
      return true;
    }
    const id = this.topDown ? TD_CLASS_SKILLS[this.looks.look.vocation].find(s => TD_SKILLS[s].kind === 'active' && TD_SKILLS[s].words === said) : undefined;
    if (!id) return false;
    const why = this.tdEngine?.useAbility?.(id);
    if (why) this.message = this.t(`play.td.ability.${why}`);
    this.tickAbilities();
    return true;
  }
  art(id: string): string { return artFor(id)?.src ?? ''; }
  readonly glyph = glyphArt;
  /** The Keeper's HP as the bar prints it: whole (lava, breath and the furnace's mouth take fractions a step). */
  get hpShown(): number { return Math.ceil(this.state.hp); }
  get ore(): number { return this.inventory.stackOf(CINDER_ORE_ID); }
  get ember(): number { return this.inventory.stackOf(EMBER_RESIDUE_ID); }
  get edge() {
    const edges = this.inventory.snapshot.items.filter(item => item.definitionId === 'basalt-edge' && !item.explorerId);
    return edges.find(item => item.equipped) ?? edges[0];
  }
  get equipped(): boolean { return !!this.edge?.equipped; }
  /** What the worn loadout buys in a fight. Strike drives damage, Ward max HP. */
  /** The worn loadout's fight numbers, with the Hunting level on top (the Keeper's character level; keeper-combat.ts). */
  get combat(): KeeperCombatStats { return keeperCombatStats(this.inventory.snapshot.totals, this.huntingLevel); }
  /** The Keeper's level: Hunting XP read on the Keeper curve (shared/skills/keeper-level.ts), never below the Hunting skill level. */
  get huntingLevel(): number { return this.keeperView.level; }
  private get keeperView() { return keeperLevelView(skillXp(this.activity.snapshot.progress, 'hunting') + this.pendingSum('xp')); }
  /**
   * The Diablo II experience bar along the HUD's foot (owner's player notes 2026-10-21): how far into this Keeper
   * level, and the words its tooltip shows on hover or tap (current XP in the level, the level's span, the percent).
   */
  get xpBar(): { pct: number; level: number; aria: string; tip: string; left: string } {
    const v = this.keeperView, top = v.span <= 0;
    const pct = top ? 100 : Math.max(0, Math.min(100, Math.floor(v.into / v.span * 1000) / 10));
    return {
      pct, level: v.level,
      aria: this.t('ux.xp.aria', { level: v.level, pct, next: v.level + 1 }),
      tip: top ? this.t('ux.xp.top', { level: v.level }) : this.t('ux.xp.tip', { level: v.level, xp: formatXp(v.into), need: formatXp(v.span), pct }),
      left: top ? '' : this.t('ux.xp.tipLeft', { left: formatXp(v.toNext), next: v.level + 1 }),
    };
  }
  /** The bar's tooltip, held open by a tap (a mouse shows it on hover through CSS). */
  xpTip = false;
  /** The character sheet's Skills page (RuneScape's skills tab): every skill the activity ledger tracks, its level and bar. */
  get skillRows(): { id: string; name: string; level: number; pct: number; xp: string; toNext: string; art: string }[] {
    const progress = this.activity.snapshot.progress, bench = this.crafting.snapshot.xp;
    return SKILLS.map(def => {
      const v = skillView(progress, def.id, def.id === 'smithing' ? bench : 0);
      const pct = v.span <= 0 ? 100 : Math.max(0, Math.min(100, Math.floor(v.into / v.span * 100)));
      return {
        id: def.id, name: this.t(def.labelKey), level: v.level, pct, xp: this.t('ux.skills.xp', { n: formatXp(v.xp) }),
        toNext: v.next == null ? this.t('ux.skills.max') : this.t('ux.skills.toNext', { n: formatXp(v.next - v.xp), level: v.level + 1 }),
        art: this.art(def.artId),
      };
    });
  }
  get skillTotal(): number { return this.skillRows.reduce((n, r) => n + r.level, 0); }
  /** The Keeper as gear requirements read them: the Hunting level and the points spent on each attribute. */
  get standing(): KeeperStanding { return { level: this.huntingLevel, stats: this.looks.look.stats }; }
  /** The HUD portrait (top-down): the Keeper's own face, from the engine's sprite; '' until the world is up. */
  get tdPortrait(): string { return portraitArt(this.looks.look.vocation); }
  /** The resource strip's icons: the materials' own art. */
  get oreArt(): string { return materialDisplay(CINDER_ORE_ID)?.art ?? ''; }
  get emberArt(): string { return materialDisplay(EMBER_RESIDUE_ID)?.art ?? ''; }
  get remaining(): number { return Math.ceil(this.activity.recoveryRemainingMs(this.now) / 1000); }
  get objective(): string {
    if (this.state.areaId === 'homestead') return this.t('play.hud.obj.homestead');
    if (this.state.delve) return this.t('play.delve.objective');
    if (this.state.area === 'Ember Quarry') return this.t('play.hud.obj.quarry');
    if (this.restored) return this.t('play.hud.obj.passage');
    if (this.state?.enemyDefeated) return this.t('play.hud.obj.beacon');
    if (this.equipped) return this.t('play.hud.obj.maw');
    if (this.edge) return this.t('play.hud.obj.equip');
    if (this.ore >= 6 && this.ember >= 1) return this.t('play.hud.obj.forge');
    return this.t('play.hud.obj.mine');
  }
  get actionLabel(): string {
    // One World: a Waystone (hold to light, or travel); a keeper at the fire or asleep (the station still opens).
    if (this.state?.nearby === 'stone' && this.state.stone) return this.t(this.state.stone.lit ? 'play.world.stone.travel' : this.state.stone.charge > 0 ? 'play.world.stone.lighting' : 'play.world.stone.light');
    if (this.state?.keeperAway === 'bell') return this.t('play.world.keeper.bell');
    if (this.state?.keeperAway === 'hearth' && this.state.nearbyKind === 'panel') {
      const keeper = (TOWN_KEEPERS[this.town.realm] ?? []).find(k => k.station === this.state.nearby);
      if (keeper) { const named = this.t(keeper.nameKey); return this.t('play.world.keeper.hearth', { name: named === keeper.nameKey ? keeper.name : named }); }
    }
    if (this.state?.nearby === 'hs-forge') return this.t('play.hud.act.strikeForge');
    // The Cold Hearth (shared/hearth): a hearth to light (or warm the hands at: it is the wake point), a capital's shrine.
    if (this.state?.nearby?.startsWith('hearth:')) return this.t(this.hearth.state.wake === this.state.nearby ? 'play.coldHearth.act.warm' : this.hearth.state.lit.includes(this.state.nearby) ? 'play.coldHearth.act.again' : 'play.coldHearth.act.light');
    if (this.state?.nearby?.startsWith('shrine:')) return this.t('play.coldHearth.act.shrine');
    // A town task giver (shared/town-tasks).
    // S8: Odette Pryor's forecast board in the Pyre Spire's Study.
    if (this.state?.nearby === 'odette:board') return this.t('weather.board.act');
    if (this.state?.nearby?.startsWith('giver-')) return this.t('play.task.talkTo', { name: titleCase(this.state.nearbyLabel ?? '') });
    // An act's section (td-sections.ts): its Waystone, a thing to read, a sealed thing, a seam's gate.
    // The gathering skills' own targets in the world (a tree to chop, a spot to fish, a fire to cook at).
    if (this.state?.nearby === 'td-tree' || this.state?.nearby === 'td-spot' || this.state?.nearby === 'td-fire' || this.state?.nearby === 'td-walker' || this.state?.nearby === 'td-underbell') return this.t(`reach.act.${this.state.nearby.slice(3)}`);
    const reachAct = /^(tdstone|read|sealed|seam):/.exec(this.state?.nearby ?? '')?.[1];
    // A boardwalk or a ford across the water is crossed, not walked on (S11 part 2: the Marches' seams).
    if (reachAct === 'seam' && this.seamKind(this.state?.nearby ?? '') === 'ford') return this.t('reach.act.cross', { name: titleCase(this.state.nearbyLabel ?? '') });
    // The fifth bell's door says what it is (S11 part 2, campaign #12): sealed, not a thing to open.
    if (this.state?.nearby === 'sealed:belfry-fifth-door') return this.t('reach.act.sealed-fifth', { name: titleCase(this.state.nearbyLabel ?? '') });
    if (reachAct) return this.t(`reach.act.${reachAct}`, { name: titleCase(this.state.nearbyLabel ?? '') });
    if (this.state?.nearbyKind === 'panel' || this.state?.nearbyKind === 'waystone') return this.t('play.hud.act.enter', { name: titleCase(this.state.nearbyLabel ?? 'place') });
    const gather = this.state?.nearby === 'gather' ? this.state.gather : undefined;
    if (gather) {
      if (gather.shut) return this.t('clock.gather.shutAct', { name: gather.label });
      if (!gather.ready) return this.t('play.gather.regrowing', { name: gather.label, n: gather.seconds });
      if (gather.need) return this.t('play.gather.needs', { name: gather.label, need: gather.need });
      return this.t('play.gather.work', { name: materialDisplay(gather.materialId)?.name ?? gather.label });
    }
    if (this.state?.nearby === 'cabinet') return this.t(this.state.cabinet?.open ? 'cabinet.act.empty' : 'cabinet.act.open');
    if (this.state?.nearby === 'machine' && this.state.machine) return this.t('machine.act', { name: this.t(`machine.title.${this.state.machine.id}`) });
    const height = this.state?.nearby === 'height' ? this.state.height : undefined;
    if (height) {
      if (height.kind === 'cache') return this.t(height.found ? 'play.height.act.cacheOpened' : 'play.height.act.cache');
      if (height.kind === 'summit') return this.t(height.found ? 'play.height.act.summitDone' : 'play.height.act.summit');
      return this.t(height.kind === 'carving' ? 'play.height.act.carving' : 'play.height.act.lookout');
    }
    switch (this.state?.nearby) {
      case 'ore': return this.remaining ? this.t('play.hud.act.seamRecovering', { n: this.remaining }) : this.t('play.hud.act.mine');
      case 'forge': return this.t(this.equipped ? 'play.hud.act.bladeEquipped' : this.edge ? 'play.hud.act.equipEdge' : 'play.hud.act.forgeEdge');
      case 'beacon': return this.t(this.restored ? 'play.hud.act.beaconRestored' : 'play.hud.act.restoreBeacon');
      case 'inscription': return this.t('play.delve.action.inscription');
      case 'chest': return this.t('play.delve.action.chest');
      case 'camp': return this.t('play.delve.action.camp');
      case 'shrine': return this.t('play.delve.action.shrine');
      case 'mark': return this.t('play.uh.action.mark');
      case 'anchor': return this.t('play.uh.action.anchor');
      case 'furnace': return this.t('play.uh.action.furnace');
      case 'rail': return this.t('play.uh.action.rail');
      case 'gate': return this.t('play.rift.action.gate');
      case 'brazier': return this.t('play.rift.action.brazier');
      case 'mirror': return this.t('play.rift.action.mirror');
      case 'ring': return this.t('play.rift.action.ring');
      case 'delve': return this.campReady ? this.t('play.delve.action.enterTop') : this.t('play.delve.action.enter');
      case 'passage': return this.t(this.state.area === 'Ember Quarry' ? 'play.hud.act.returnSeamworks' : 'play.hud.act.enterQuarry');
      default: return this.t('play.hud.act.walkCloser');
    }
  }
  get actionDisabled(): boolean {
    if (this.state?.nearby === 'gather' && (!this.state.gather?.ready || !!this.state.gather?.need || !!this.state.gather?.shut)) return true;
    if (this.state?.nearby === 'height' && this.state.height?.kind === 'cache' && this.state.height.found) return true;
    return !this.state?.nearby || !!this.state.paused || !!this.state.defeated || (this.state.nearby === 'ore' && this.remaining > 0);
  }
  interact(): void { this.engine?.interact(); }
  returnToCamp(): void { this.message = ''; this.engine?.returnToCamp(); }
  restartHunt(): void { this.message = ''; this.engine?.restartHunt(); }
  retry(): void { this.returnToCamp(); }
  input(event: PointerEvent, input: EngineInput, down: boolean): void {
    event.preventDefault();
    // Capture keeps the hold when the finger slides off; a pointer the browser no longer tracks cannot be captured, and the press still counts.
    if (down) try { (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId); } catch { /* not capturable */ }
    this.engine?.setInput(input, down);
  }
  /**
   * A long press on the world or a control is a game gesture (owner,
   * 2026-10-15): no context menu, no text selection, anywhere in the game.
   * Typed fields and the Hearth's chat log keep both (styles.css exempts the
   * same set from user-select).
   */
  @HostListener('contextmenu', ['$event'])
  @HostListener('selectstart', ['$event'])
  onHoldGesture(event: Event): void {
    // selectstart can target a text node: ask its element.
    const node = event.target as Node | null;
    const target = node && node.nodeType === 1 ? node as Element : node?.parentElement ?? null;
    if (target?.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [data-selectable]')) return;
    event.preventDefault();
  }
  @HostListener('window:keydown', ['$event'])
  onBagKey(event: KeyboardEvent): void {
    if (!this.browser || event.repeat) return;
    // The crossing owns the keyboard: Escape skips it. The Sailing Board folds on Escape too.
    if (this.voyage) { if (event.key === 'Escape') event.preventDefault(); return; }
    if (this.harbourBoard) { if (event.key === 'Escape') { event.preventDefault(); this.closeHarbour(); } return; }
    if (this.atlas) { if (event.key === 'Escape') { event.preventDefault(); this.closeAtlas(); } return; }
    // A story card owns the keyboard: Escape (or Enter on Continue) closes it.
    if (this.storyCard) {
      if (event.key === 'Escape') { event.preventDefault(); this.closeStoryCard(); }
      return;
    }
    // So does a scene.
    if (this.storyScene) {
      if (event.key === 'Escape') { event.preventDefault(); this.closeStoryScene(); }
      return;
    }
    // So does a talk with Glim.
    if (this.glimTalk) {
      if (event.key === 'Escape') { event.preventDefault(); this.closeGlimTalk(); }
      return;
    }
    // Glim's chat card: Escape closes it (the world keeps running underneath).
    if (this.companions.chatOpen && event.key === 'Escape') { event.preventDefault(); this.closeGlimChat(); return; }
    // An open place owns the keyboard. Escape closes it unless the page inside
    // already used the key (its own dialog, a reveal) — window is the last stop.
    if (this.panel) {
      if (event.key === 'Escape' && !event.defaultPrevented) { event.preventDefault(); this.closePanel(); }
      // P folds the Slate away again (never while a field inside it has the keyboard).
      else if (this.keymap.matches('slate', event) && this.panel.kind === 'slate' && !event.defaultPrevented && !this.typing(event)) { event.preventDefault(); this.closePanel(); }
      return;
    }
    // The Slate (P) opens over the map too: the map folds first.
    if (this.keymap.matches('slate', event) && this.slateTier > 0 && !this.typing(event)) { event.preventDefault(); this.openSlate(); return; }
    // The full map owns the keyboard while it is open: M or Escape folds it.
    if (this.map.open) {
      if (event.key === 'Escape' || this.keymap.matches('map', event)) { event.preventDefault(); this.closeMap(); }
      return;
    }
    if (this.taskTalk) { if (event.key === 'Escape') { event.preventDefault(); this.closeTalk(); } return; }
    // Chat, WoW / Tibia style (owner's player notes 2026-10-21): in the chat's line, Enter sends and hands the keyboard
    // back to the world; Enter on an empty line, or Escape, just hands it back.
    const chatField = (event.target as HTMLElement | null)?.closest?.('.td-chat__say input') as HTMLInputElement | null;
    if (chatField) {
      if (event.key === 'Escape' || (event.key === 'Enter' && !chatField.value.trim())) { event.preventDefault(); chatField.blur(); this.focusWorld(); }
      else if (event.key === 'Enter') setTimeout(() => { chatField.blur(); this.focusWorld(); });
      return;
    }
    // Escape folds the topmost HUD menu, wherever the focus is (owner's player notes 2026-10-21: "Esc doesn't close K
    // or C"): one ordered list, the card over the satchel first, the satchel last (closeTopMenu).
    if (event.key === 'Escape' && this.closeTopMenu()) { event.preventDefault(); return; }
    // Escape inside the open Hearth folds it and hands focus back to the pill.
    if (this.hearthOpen && event.key === 'Escape' && (event.target as HTMLElement | null)?.closest?.('.dock')) {
      event.preventDefault(); this.toggleHearth(); return;
    }
    // A field has the keyboard (its target, or whatever holds focus, or an IME composing): no hotkey fires.
    if (this.typing(event)) return;
    // Nothing open: Escape opens the Game Menu (the usual game's pause menu).
    if (event.key === 'Escape' && !this.anyMenuOpen && !event.repeat) { event.preventDefault(); this.toggleGameMenu(); return; }
    // Enter opens the chat and puts the cursor in its line (never over a menu, never on a focused button or link).
    if (this.keymap.matches('chat', event) && this.topDown && !this.anyMenuOpen && !(event.target as HTMLElement | null)?.closest?.('button, a, [role="button"], summary')) {
      event.preventDefault(); this.openChatLine(); return;
    }
    const is = (action: string) => this.keymap.matches(action, event);
    if (is('bag')) { event.preventDefault(); this.toggleBag(); }
    else if (is('bestiary') && this.topDown) { event.preventDefault(); this.toggleBestiary(); }
    else if (is('spellbook') && this.topDown) { event.preventDefault(); this.toggleSpellbook(); }
    else if (is('sheet') && this.topDown) { event.preventDefault(); this.toggleSheet(); }
    // The potion belt: the Health key drinks the best Health potion held, the Mana key the best Mana potion (shared/potions).
    else if ((is('potionHealth') || is('potionMana')) && this.topDown) {
      event.preventDefault(); this.drinkPotion(is('potionHealth') ? 'health' : 'mana');
    }
    // The belt's Spellstone slot (shared/spellstones): the Stone key casts the slotted stone.
    else if (is('stone') && this.topDown) { event.preventDefault(); this.useStone(); }
    // The belt's item hotkeys (shared/belt): whatever stack the Keeper put there, used as its card would.
    else if (this.topDown && QUICK_ACTIONS.some(a => is(a))) { event.preventDefault(); this.useQuick(QUICK_ACTIONS.findIndex(a => is(a))); }
    else if (is('sheet') && this.campReady) { event.preventDefault(); this.descendToCamp(); }
    else if (this.topDown && this.worldHotkey(event)) { /* handled */ }
    // One World: the map key is the Travel map (the world's map with its stones); it opens the full map from there.
    else if (is('map') && this.topDown) { event.preventDefault(); this.togglePlaces(); }
    else if (is('map') && this.oneWorld && this.state.world) { event.preventDefault(); this.openTravelMap(null); }
    else if (is('map') && this.state.delve) { event.preventDefault(); this.openMap(); }
    else if (this.state.delve && /^Digit[0-9]$/.test(event.code)) {
      // Keys 1-9, then 0 for the tenth slot.
      const slot = this.hotbar[(Number(event.code.slice(5)) + 9) % 10];
      if (slot) { event.preventDefault(); this.choosePlaceable(slot.id); }
    }
    else if (this.state.delve && (event.code === 'Minus' || event.code === 'Equal')) {
      const slot = this.hotbar.find(row => row.key === (event.code === 'Minus' ? '-' : '='));
      if (slot) { event.preventDefault(); this.choosePlaceable(slot.id); }
    }
    else if (event.code === 'Escape' && this.bagOpen) { event.preventDefault(); this.closeBag(); }
  }
  // ── The world clock (docs/handoff/world-clock.md) ──

  /**
   * Once a world minute (one real second): read the world clock, hand the sky to
   * the engine (it rebuilds its tint only when the light visibly moved), mark the
   * canvas, and say what the hour brings: night falling, dawn, an eclipse coming,
   * starting and ending. While an eclipse is on and the world is open, Sera
   * Quill's ledger writes it down (once per eclipse; receipt first).
   */
  private tickClock(): void {
    if (!this.browser) return;
    const ms = this.clock.now();
    const second = Math.floor(ms / 1000);
    if (second === this.clockSecond) return;
    const first = this.clockSecond < 0;
    this.clockSecond = second;
    const time = this.clock.time(ms);
    const sky = this.clock.sky(ms);
    const eclipse = this.clock.eclipse(ms);
    const was = this.skyNow;
    this.skyNow = sky;
    this.skyPhase = sky.phase;
    this.skyClock = clockText(time.minute);
    this.eclipseWarn = eclipseWarning(ms);
    this.engine?.setSky({ ...sky, alignedHunt: eclipse ? REALM_HUNT[eclipse.realm] ?? null : null });
    this.tickWeather(ms);
    const el = this.canvas?.nativeElement;
    if (el) {
      el.setAttribute('data-sky', sky.phase);
      el.setAttribute('data-world-time', clockText(time.minute));
      el.setAttribute('data-world-day', String(time.day));
    }
    if (first || !this.engine) return;
    // Announcements: on the message line, once each (a reload does not re-announce a sky already up).
    const say = (id: string, key: string, vars?: Record<string, string | number>) => {
      if (this.clockTold.has(id)) return;
      this.clockTold.add(id);
      this.message = this.t(key, vars);
    };
    if (eclipse) {
      if (!was?.eclipseOn) {
        say(`eclipse:${eclipse.id}:start`, 'clock.announce.start');
        if (this.glimVoice.met) this.glimVoice.bond({ id: `clock.eclipse.${eclipse.id}`, key: 'clock.glim.eclipse' });
      }
      this.witnessEclipse(eclipse.id);
    } else {
      if (was?.eclipseOn) say(`eclipse:${time.day}:end`, 'clock.announce.end');
      const next = this.clock.nextEclipse(ms);
      const hours = worldSpan(ms, next.startMs).h;
      const realm = this.t(`clock.realm.${next.realm}`);
      if (hours < 1) say(`eclipse:${next.id}:near`, 'clock.announce.near');
      else if (hours < 12) say(`eclipse:${next.id}:soon`, 'clock.announce.soon', { h: hours + 1, realm });
      if (was && !was.night && sky.night) {
        say(`night:${time.day}`, 'clock.announce.night');
        if (this.glimVoice.met) this.glimVoice.bond({ id: `clock.night.${time.day}`, key: 'clock.glim.night' });
      }
      if (was && was.phase === 'night' && sky.phase === 'dawn') say(`dawn:${time.day}`, 'clock.announce.dawn');
    }
  }
  /** Sera Quill's ledger: this eclipse, written down once while the world is open (the service keeps the receipt). */
  private witnessEclipse(id: number): void {
    if (this.eclipses.seen(id)) return;
    const got = this.eclipses.witness({ id });
    if (!got) return;
    let line = this.t('clock.announce.witnessed', { n: got.count, gold: got.gold.toLocaleString('en-US') });
    for (const mark of got.marks) {
      line += ` ${this.t('clock.announce.mark', { at: mark.at, gold: mark.gold.toLocaleString('en-US'), glass: mark.glass })}`;
      if (mark.glass) this.gotItem(mark.glass, materialDisplay(ECLIPSE_GLASS_ID)?.name ?? 'Eclipse Glass', ECLIPSE_GLASS_ID);
    }
    this.message = line;
  }
  // ── The Mirror Slate ──
  /** The HUD tick: which pane is held. (The Homestead's "something waiting" badge left with the forge's income.) */
  private tickSlate(): void {
    this.slateTier = this.slate.tier();
    this.pushMachines();
  }
  // ── The realm machines (docs/handoff/eclipse-cascade.md): always standing; the ledger says which are found ──
  private pushMachines(): void {
    if (!this.engine) return;
    const marks: MachineMark[] = BUILT_REALM_MACHINES.map(m => ({ id: m.id, area: m.area, ...machinePoint(m, FLOOR), found: this.gamesLedger.found(m.id) }));
    const key = marks.map(m => `${m.id}${m.found ? '!' : ''}`).join(',');
    if (key === this.machineMarksKey) return;
    this.machineMarksKey = key;
    this.engine.setMachines(marks);
  }
  /**
   * E at a realm machine: the first time the games ledger notes it found (once,
   * merge-safe) and it installs as a Mirror Slate app; every time, it opens in
   * the place panel (playable with or without a Slate).
   */
  private machineUsed(event: MachineEvent): void {
    if (!this.browser || this.panel) return;
    this.gamesLedger.init();
    if (this.gamesLedger.markFound(event.id)) {
      this.message = `${this.t(`machine.found.${event.id}`)} ${this.t(this.slateTier > 0 ? 'machine.found.slate' : 'machine.found.noSlate')}`;
      this.sound.sfx('cabinet');
      this.engine?.keeperFeel('happy', 1.4);
      this.pushMachines();
    }
    const machine = event.id;
    this.showPanel({ kind: 'page', stationId: machine, title: this.t(`machine.title.${machine}`), kicker: this.t('machine.kicker'), own: true });
    this.loadPanel({ load: () => import('../shared/cascade/cascade.component').then(m => m.CascadeComponent) }, this.panelInjector,
      ref => ref.setInput('machine', machine));
  }
  /**
   * Fold the topmost open HUD menu (Escape): a pinned item card before the satchel under it, the settings sheets
   * before the Map that opened them, then the Bestiary, the Map, the Spellbook, the character sheet, the satchel.
   * Overlays registered with OverlayStackService (the inspect card, the market) still take Escape first: its capture
   * listener runs before this one. False when nothing was open (Escape then falls through).
   */
  closeTopMenu(): boolean {
    if (this.tradeHud?.escape()) return true;
    if (this.bagOpen && this.pick) { this.unpick(); return true; }
    if (this.peerCard) { this.closePeerCard(); return true; }
    if (this.corpseView) { this.closeCorpse(); return true; }
    if (this.lootOpen) { this.lootOpen = false; this.focusWorld(); return true; }
    if (this.gameMenuOpen) { this.gameMenuOpen = false; this.focusWorld(); return true; }
    if (this.feedbackOpen) { this.feedbackOpen = false; this.focusWorld(); return true; }
    if (this.controlsOpen) { this.controlsOpen = false; this.focusWorld(); return true; }
    if (this.soundOpen) { this.soundOpen = false; this.focusWorld(); return true; }
    if (this.friendsOpen) { this.closeFriends(); return true; }
    if (this.petsOpen) { this.closePets(); return true; }
    if (this.bestiaryOpen) { this.closeBestiary(); return true; }
    if (this.placesOpen) { this.closePlaces(); return true; }
    if (this.spellbookOpen) { this.requestBookClose(); return true; }
    if (this.sheetOpen) { this.sheetOpen = false; this.focusWorld(); return true; }
    if (this.bagOpen) { this.closeBag(); return true; }
    return false;
  }
  /**
   * The keys that open a window or do a thing in the top-down world, beyond the Bag/Book/Sheet/potions above (all read
   * through the keymap). True when the key was one of them.
   */
  private worldHotkey(event: KeyboardEvent): boolean {
    const is = (action: string) => this.keymap.matches(action, event);
    const eng = this.engine as unknown as { useAbility?: (id: string) => string | null; cycleTarget?: () => boolean; setPlates?: (on: boolean) => void } | undefined;
    const cast = (id: string) => { const why = eng?.useAbility?.(id); if (why) this.message = this.t(`play.td.ability.${why}`); };
    if (is('lore')) { event.preventDefault(); if (this.sheetOpen && this.sheetTab === 'lore') { this.sheetOpen = false; this.focusWorld(); } else this.openLore(); }
    else if (is('friends')) { event.preventDefault(); if (this.friendsOpen) this.closeFriends(); else this.openFriends(); }
    else if (is('options')) { event.preventDefault(); if (this.soundOpen) { this.soundOpen = false; this.focusWorld(); } else this.openSound(); }
    else if (is('party')) {
      event.preventDefault();
      this.openParty();
    }
    else if (is('trade')) { event.preventDefault(); if (this.peerCard) void this.tradeWithPeer(); else this.message = this.t('keys.trade.none'); }
    else if (is('hearth')) { event.preventDefault(); this.toggleHearth(); }
    else if (is('waygate')) { event.preventDefault(); cast('waygate'); }
    else if (is('seek')) { event.preventDefault(); cast('seek'); }
    else if (is('plates')) { event.preventDefault(); this.platesOn = !this.platesOn; eng?.setPlates?.(this.platesOn); this.message = this.t(this.platesOn ? 'keys.plates.on' : 'keys.plates.off'); }
    // Tab picks the next creature in reach (only over the bare world: with a menu up, Tab keeps moving focus).
    else if (is('target') && !this.anyMenuOpen && !(event.target as HTMLElement | null)?.closest?.('button, a, [role="button"], summary, input, select, textarea')) {
      event.preventDefault(); eng?.cycleTarget?.();
    }
    else return false;
    return true;
  }
  /** A key typed into a field is the field's, not the world's (the event's target, the focused element, or an IME). */
  private typing(event: KeyboardEvent): boolean {
    const field = (el: EventTarget | Element | null) => el instanceof HTMLElement && (el.matches('input, textarea, select') || el.isContentEditable);
    return event.isComposing || field(event.target) || (typeof document !== 'undefined' && field(document.activeElement));
  }
  /** Any HUD menu over the world (Enter then belongs to it, not the chat). */
  private get anyMenuOpen(): boolean {
    return this.bagOpen || this.placesOpen || this.gameMenuOpen || this.bestiaryOpen || this.soundOpen || this.controlsOpen || this.feedbackOpen || this.friendsOpen || this.lootOpen || this.petsOpen || this.spellbookOpen || this.sheetOpen
      || !!this.panel || !!this.anchorSheet || !!this.taskTalk || !!this.peerCard || this.map.open || !!this.tradeHud?.open;
  }
  /**
   * Enter: show the chat, on the room's tab (joining it when needed, unless chat is set to Ignore), and put the cursor
   * in its line; the line may only appear once the room answers, so focus is tried for a short while.
   */
  openChatLine(): void {
    this.chatHidden = false;
    if (this.chatTab === 'game' && this.chatSetting !== 'ignore') void this.openPublicChat();
    this.chatLastAt = Date.now();
    let tries = 0;
    const focus = () => {
      const input = (this.host.nativeElement as HTMLElement).querySelector<HTMLInputElement>('.td-chat__say input:not([disabled])');
      if (input) { input.focus({ preventScroll: true }); return; }
      if (++tries < 20) setTimeout(focus, 100);
    };
    setTimeout(focus);
  }
  /** The HUD button: open the Slate, or fold it when it is the place on screen. */
  toggleSlate(): void {
    if (this.panel?.kind === 'slate') { this.closePanel(); return; }
    this.openSlate();
  }
  /**
   * Open the Slate as a place: the world pauses (showPanel), focus moves into it,
   * Escape or P folds it. Never mid-fight, never on a fallen Keeper, never during
   * a mini-game (slate.model slateRefusal); the reason goes to the message line.
   */
  openSlate(): void {
    if (!this.browser || this.panel || this.storyCard || this.storyScene) return;
    this.tickSlate();
    const refusal = slateRefusal({
      tier: this.slateTier, defeated: !!this.state.defeated, enemyHp: this.state.enemyHp,
      fishing: !!this.state.fishing, reeling: !!this.reel, storyCard: !!this.storyCard || !!this.storyScene,
    });
    if (refusal) {
      if (refusal !== 'unowned') this.message = this.t(`slate.refuse.${refusal}`);
      return;
    }
    if (this.map.open) this.closeMap();
    this.placesOpen = false;
    this.showPanel({ kind: 'slate', stationId: 'slate', title: this.t('slate.title'), kicker: this.t(this.slateTier >= 2 ? 'slate.kicker2' : 'slate.kicker'), own: true });
    this.loadPanel({ load: () => import('../shared/slate/slate.component').then(m => m.SlateComponent) }, this.panelInjector);
  }
  // ── The Lost Cabinets: the Slate's Scan (docs/handoff/lost-cabinets.md) ──
  /** The glass went up or down (the Slate's Scan face, or the Slate lost). */
  private scanChanged(on: boolean): void {
    const was = this.scanning;
    this.scanning = on;
    if (on && !was) {
      if (this.panel?.kind === 'slate') this.closePanel();
      this.message = this.t('cabinet.hud.up');
      this.scanPulseAt = 0;
      this.curatorsEye();
    } else if (!on && was) {
      this.message = this.t('cabinet.hud.awayLine');
      this.scanWarmth = 'none'; this.scanPeriod = 0;
    }
    this.tickScan();
  }
  /** The Curator's Eye (twelve curios): Glim says which way the nearest cabinet the glass can hear lies. */
  private curatorsEye(): void {
    if (!this.cabinets.bonus('curators-eye') || !this.glimVoice.met) return;
    const dir = eyeDirection(this.state.areaId ?? '', { x: this.state.x, y: this.state.y }, this.cabinets.openedSet());
    this.glimVoice.bond({ id: 'cabinet.eye', key: dir ? 'cabinet.glim.eye' : 'cabinet.glim.eyeNone', ...(dir ? { vars: { dir: this.t(`cabinet.dir.${dir}`) } } : {}) });
  }
  /**
   * The Scan's tick (5 a second, on the HUD timer): read the glass at the
   * Keeper's feet, show a cabinet once it is close, ping as it warms, brighten
   * Glim on a warm glass, and hand the engine what to draw.
   */
  private tickScan(): void {
    if (!this.browser || !this.engine) return;
    if (this.scanning && this.slateTier <= 0) { this.cabinets.setScanning(false); return; }
    const opened = this.cabinets.openedSet();
    let reading: ScanReading = { warmth: 'none', id: null, distance: Infinity };
    if (this.scanning) {
      const at = { x: this.state.x, y: this.state.y };
      reading = scanReading(this.state.areaId ?? '', at, opened, this.cabinets.bonus('warm-glass'));
      // The Curator's Loupe: rift shrines no lantern has touched warm the glass too (never past hot: a shrine is not a cabinet).
      if (this.state.delve && this.cabinets.loupe()) {
        const shrine = this.engine.rareNear(['rift-shrine'], 64), keeper = this.engine.keeperCell();
        if (shrine && keeper) {
          const d = Math.abs(shrine.col + shrine.w / 2 - keeper.col) * 32;
          if (d < reading.distance) {
            const w = warmthAt(d, SCAN.delveRange, 0);
            reading = { warmth: w === 'burning' ? 'hot' : w, id: null, distance: d };
          }
        }
      }
      if (reading.warmth === 'burning' && reading.id && !this.shownCabinets.has(reading.id)) {
        this.shownCabinets.add(reading.id);
        this.message = this.t('cabinet.hud.shown');
      }
      this.cabinets.setReading(reading);
      const pulse = PULSE[reading.warmth], now = Date.now();
      if (pulse.period && !this.state.paused && now - this.scanPulseAt >= pulse.period * 1000) {
        this.scanPulseAt = now;
        this.sound.sfx('scan', { pitch: pulse.pitch });
      }
      // Glim's rare-find hook: on a warm glass Glim brightens; once it can notice rare finds, it says so (once a cabinet).
      if (reading.id && (reading.warmth === 'warm' || reading.warmth === 'hot') && this.glimVoice.met && hasAbility(this.glim.stage, 'notice') && !this.glimToldCabinet.has(reading.id)) {
        this.glimToldCabinet.add(reading.id);
        this.glimVoice.bond({ id: `cabinet.${reading.id}`, key: 'cabinet.glim.warm' });
      }
    }
    this.scanWarmth = reading.warmth;
    this.scanPeriod = PULSE[reading.warmth].period;
    const bright = this.scanning && (reading.warmth === 'warm' || reading.warmth === 'hot' || reading.warmth === 'burning');
    if (bright !== this.cabinetBright) { this.cabinetBright = bright; this.engine.setGlimBright(this.bondBright || bright); }
    this.pushCabinets(opened);
  }
  /** What the engine draws and reaches: the cabinets the glass has shown, and every one already open. */
  private pushCabinets(opened: ReadonlySet<string>): void {
    if (!this.engine) return;
    const marks: CabinetMark[] = CABINETS.filter(c => opened.has(c.id) || this.shownCabinets.has(c.id))
      .map(c => ({ id: c.id, area: c.area, x: c.x, y: c.y, open: opened.has(c.id), delve: c.delve }));
    const key = marks.map(m => `${m.id}${m.open ? '!' : ''}`).join(',');
    if (key === this.cabinetMarksKey) return;
    this.cabinetMarksKey = key;
    this.engine.setCabinets(marks);
  }
  /**
   * E at a shown cabinet: the first open grants once (CabinetsService writes
   * the receipt first); an open one only says it is empty.
   */
  private cabinetUsed(event: CabinetEvent): void {
    if (!this.browser) return;
    if (event.open) { this.message = this.t('cabinet.empty'); return; }
    const got = this.cabinets.open(event.id);
    if (!got) return;
    const name = this.t(`cabinet.item.${got.curio}`);
    const lines = [this.t('cabinet.toast.open', { curio: name, gold: got.gold.toLocaleString('en-US') })];
    if (got.extras.length) lines.push(this.t('cabinet.toast.extras', { items: got.extras.map(e => `${e.qty} ${this.t(`cabinet.item.${e.id}`)}`).join(', ') }));
    if (got.clueFor) lines.push(this.t('cabinet.toast.clue', { place: this.t(`cabinet.place.${got.clueFor}`) }));
    if (got.bonus) lines.push(this.t('cabinet.toast.bonus', { n: got.opened, total: CABINETS.length, name: this.t(`cabinet.bonus.${got.bonus}`) }));
    if (got.final) lines.push(this.t('cabinet.toast.final', { gold: got.final.gold.toLocaleString('en-US') }));
    this.message = lines.join(' ');
    this.sound.sfx('cabinet');
    this.engine?.keeperFeel('happy', 1.4);
    this.gotItem(1, name, got.curio);
    for (const e of got.extras) this.gotItem(e.qty, this.t(`cabinet.item.${e.id}`), e.id);
    if (got.final) this.gotItem(1, this.t(`cabinet.item.${got.final.item}`), got.final.item);
    this.pushCabinets(this.cabinets.openedSet());
  }
  /** Lune's counter rides her own panels; Kael's rides his anvil (KAEL_STATION, the crafting panel; the stations themselves are untouched). */

  get slateCounter(): 'croupier' | 'kael' | null {
    const id = this.panel?.kind === 'page' ? this.panel.stationId : null;
    if (!id) return null;
    if (CROUPIER_STATIONS.includes(id)) return 'croupier';
    return id === KAEL_STATION ? 'kael' : null;
  }

  // ── One World, Phase 1 (docs/design/one-world.md): the clock, the stones, travel, the resume point ──

  /**
   * The HUD tick (5 a second) with the gate on: the world clock's hour to the
   * engine (keeper routines, lit windows, the night), the keepers' head marks,
   * the Waystones' view, and a resume point every 10 s while the spot is safe.
   */
  private tickWorld(): void {
    if (!this.oneWorld || !this.engine) return;
    this.hour = worldHour(this.now);
    this.engine.setWorldHour(this.hour);
    this.tickMarks();
    this.waystones.refresh();
    const el = this.canvas?.nativeElement;
    if (el) {
      // Where each station of this area stands (x,y): the e2e's stationPoint(page, id) reads it.
      const stations = this.engine.places.map(s => `${s.id}@${Math.round(s.x)},${Math.round(s.y ?? 610)}`).join(';');
      if (el.getAttribute('data-stations') !== stations) el.setAttribute('data-stations', stations);
      const keepers = this.engine.settlementKeepers.map(k => `${k.id}@${k.x},${k.y}${k.upstairs ? ':up' : ''}${k.mark ? `:${k.mark}` : ''}`).join(';');
      if (el.getAttribute('data-keepers') !== keepers) el.setAttribute('data-keepers', keepers);
    }
    if (this.state.world && this.now - this.resumeAt >= 10_000 && this.engine.safeSpot && !this.state.paused) {
      this.resumeAt = this.now;
      this.delve.setResume({ world: this.state.world as 'ember', col: Math.floor(this.state.x / 32), row: Math.floor((this.state.y - 610) / 32), t: this.now });
    }
  }
  /** Log in where the Keeper last stood somewhere safe (One World §3.3), once per mount. */
  private resume(): void {
    this.resumed = true;
    if (this.route.snapshot.queryParamMap.get('at') || this.town !== INFERNAL_WORLD_TOWN) return;
    const at = this.delve.resumePoint();
    if (!at || at.world !== 'ember' || !this.engine) return;
    this.engine.placeAtPoint(at.col * 32 + 16, 610 + at.row * 32);
  }
  /** MapleStory head marks over the settlement's keepers: `!` an offer, `?` a hand-in (the Quest Board's states). */
  private tickMarks(): void {
    if (!this.engine) return;
    const marks: Record<string, '!' | '?'> = {};
    for (const keeper of TOWN_KEEPERS[this.town.realm] ?? []) {
      if (!keeper.npc) continue;
      const mark = headMark(this.quests.chains[keeper.npc], this.quests.missionsFor(keeper.npc));
      if (mark) marks[keeper.id] = mark;
    }
    const key = JSON.stringify(marks);
    if (key === this.marksKey) return;
    this.marksKey = key;
    this.engine.setKeeperMarks(marks);
  }

  /** What the Waystones read through this view (WaystoneService's host). */
  private readonly waystoneHost: WaystoneHost = {
    world: () => this.state.world ?? SideScrollerComponent.WORLD_OF_TOWN[this.town.id as RealmTownId] ?? null,
    stones: () => this.stoneList(),
    here: () => this.engine?.stoneHere ?? (this.state.nearby === 'waystone' ? `${SideScrollerComponent.WORLD_OF_TOWN[this.town.id as RealmTownId]}:town` : null),
    anchors: () => this.engine?.delveAnchors() ?? [],
    refusal: () => {
      const why = travelRefusal({
        defeated: !!this.state.defeated, fighting: (this.state.enemyHp ?? 0) > 0, fishing: !!this.state.fishing || !!this.reel,
        story: !!this.storyCard || !!this.storyScene,
      });
      return why ? `travelmap.refuse.${why}` : null;
    },
    prefetch: id => { const p = this.engine?.stonePoint(id); if (p) this.engine?.prefetchAt(p.col); },
    travelTo: id => this.stepToStone(id),
    recall: () => this.stepToStone('ember:town'),
  };
  /** Every stone the Travel map may list: the Ember world's own, the wild ones seen, and the trunk line's towns. */
  private stoneList(): Omit<WaystonePin, 'lit' | 'seen'>[] {
    const out: Omit<WaystonePin, 'lit' | 'seen'>[] = EMBER_STONES.map(s => ({ id: s.id, col: s.col, row: s.row, kind: s.kind, world: 'ember' }));
    const known = new Set([...this.waystones.state.seen, ...this.waystones.state.lit]);
    for (const id of known) {
      if (!id.startsWith('ember:ws:')) continue;
      const at = this.engine?.stonePoint(id);
      if (at) out.push({ id, col: at.col, row: at.row, kind: 'wild', world: 'ember' });
    }
    for (const realm of REALM_TOWN_IDS) {
      const world = SideScrollerComponent.WORLD_OF_TOWN[realm];
      if (realm !== 'infernal' && TOWNS[realm]) out.push({ id: `${world}:town`, col: 0, row: 0, kind: 'town', world });
    }
    return out;
  }
  /**
   * The step itself (after the channel): another realm's town stone travels the
   * trunk line to that town as it is today; an Ember stone steps into the
   * Ember world there (from a legacy area too). The panel closes at once.
   */
  private stepToStone(id: string): boolean {
    if (!this.engine) return false;
    if (this.panel) this.finishClose(true);
    const [world] = id.split(':');
    if (world !== 'ember') {
      const realm = (Object.keys(SideScrollerComponent.WORLD_OF_TOWN) as RealmTownId[]).find(r => SideScrollerComponent.WORLD_OF_TOWN[r] === world);
      if (!realm || !TOWNS[realm]) return false;
      this.travel(realm);
      return true;
    }
    if (this.town !== INFERNAL_WORLD_TOWN) { this.town = INFERNAL_WORLD_TOWN; this.engine.setTown(INFERNAL_WORLD_TOWN); this.writePlay({ town: 'infernal' }); }
    const ok = this.engine.travelToStone(id);
    if (ok) this.sound.sfx('portal');
    else this.message = this.t('travelmap.failed');
    return ok;
  }
  /** A Waystone seen (the save remembers), lit (receipt, then XP), or used (the Travel map). */
  private stoneEvent(event: StoneEvent): void {
    if (!this.oneWorld || !this.engine) return;
    if (event.action === 'seen') {
      const first = this.waystones.markSeen(event.id);
      // The first dark stone a Keeper meets: Glim says what it is, once.
      if (first && !this.toldStone && !this.waystones.litSet().has(event.id) && !event.id.endsWith(':town') && this.waystones.state.lit.length === 0) {
        this.toldStone = true;
        this.message = this.t('play.world.glim.firstStone');
      }
      this.engine.setStoneState(this.waystones.litSet(), this.waystones.seenSet());
      return;
    }
    if (event.action === 'light') {
      const lit = this.waystones.light(event.id, EMBER_DELVE_LOCATION);
      this.engine.setStoneState(this.waystones.litSet(), this.waystones.seenSet());
      this.sound.sfx('portal');
      if (!lit) return;
      const at = this.engine.stonePoint(event.id);
      if (at) this.engine.revealAroundStone(at.col, revealSectors(this.waystones.marks()));
      const lines = [lit.xp ? this.t('play.world.stone.lit', { n: lit.xp }) : this.t('play.world.stone.litAgain')];
      if (lit.mark) lines.push(this.t('play.world.stone.mark', { name: this.t(`travelmap.mark.${lit.mark}`) }));
      this.message = lines.join(' ');
      if (lit.xp) this.toastLoot(`+${lit.xp} XP`);
      return;
    }
    this.openTravelMap(null);
  }
  /** Open the Travel map (lazy) in the place panel. `stationId`: the town stone's deep link (`?at=waystone`). */
  openTravelMap(stationId: string | null): void {
    if (!this.browser || !this.oneWorld || this.storyCard || this.storyScene) return;
    if (this.map.open) this.closeMap();
    this.waystones.attach(this.waystoneHost);
    this.showPanel({ kind: 'page', stationId: stationId ?? 'travel', title: this.t('travelmap.title'), kicker: this.t('travelmap.kicker'), ...(stationId ? {} : { own: true as const }) });
    this.loadPanel({ load: () => import('./world-travel/travel-map.component').then(m => m.TravelMapComponent) }, this.panelInjector, ref => {
      const map = ref.instance as TravelMapComponent;
      map.source = () => this.engine?.mapSource() ?? null;
      map.closed.subscribe(() => { if (this.panel) this.closePanel(); });
      map.fullMap.subscribe(() => { this.finishClose(true); setTimeout(() => this.openMap()); });
    });
  }
  /** The prompt's stone button: a press starts lighting (hold), a release stops; a lit stone opens the map. */
  stonePress(event: PointerEvent, down: boolean): void {
    if (down && event.button !== 0 && event.pointerType === 'mouse') return;
    event.preventDefault();
    this.engine?.setUseHeld(down);
    if (down) this.engine?.interact();
  }
  /** Menu → One World (preview): flip this device's gate and reload (the world is built once per page). */
  toggleOneWorld(): void {
    if (!this.browser) return;
    OneWorldFlag.set(!this.oneWorld);
    this.delve.flush();
    const url = new URL(window.location.href);
    url.searchParams.delete('oneworld');
    window.location.assign(url.toString());
  }

  // ── The Delve map ──
  /** The full map: the world holds still while it is open (nothing can reach the Keeper). */
  openMap(): void {
    if (!this.state.delve || this.panel) return;
    this.map.show();
    this.engine?.setPaused(true);
    // Drawn once it is laid out; the HUD tick keeps it current. Focus goes to its Close.
    setTimeout(() => {
      this.drawMaps();
      (this.host.nativeElement as HTMLElement).querySelector<HTMLElement>('.map-close')?.focus({ preventScroll: true });
    });
  }
  closeMap(): void {
    if (!this.map.open) return;
    this.map.hide();
    if (!this.panel) this.engine?.setPaused(false);
    (this.host.nativeElement as HTMLElement).querySelector<HTMLElement>('.map-mini-open, .map-toggle')?.focus({ preventScroll: true });
  }
  /** The minimap and the open full map, from the engine's explored cells (the HUD tick, 5 a second). */
  private drawMaps(): void {
    if (this.topDown) {
      const mini = (this.host.nativeElement as HTMLElement).querySelector<HTMLCanvasElement>('.td-mini canvas');
      if (mini) (this.engine as unknown as { drawMinimap?: (c: HTMLCanvasElement) => void } | undefined)?.drawMinimap?.(mini);
    }
    if (!this.state.delve) { if (this.map.open) this.closeMap(); return; }
    const host = this.host.nativeElement as HTMLElement;
    this.map.drawMini(host.querySelector<HTMLCanvasElement>('.map-mini canvas') ?? undefined);
    this.map.drawFull(host.querySelector<HTMLCanvasElement>('.map-full canvas') ?? undefined);
  }
  zoomMap(step: number): void { this.map.zoomBy(step); this.drawMaps(); }
  centreMap(): void { this.map.centre(); if (this.map.zoom < 0) this.map.zoomBy(1); this.drawMaps(); }
  /** What each mark on the map is. */
  readonly mapLegend = (['keeper', 'camp', 'chest', 'torch', 'inscription', 'shrine', 'anchor', 'mark', 'furnace', 'shaft'] as const)
    .map(kind => ({ key: `play.map.legend.${kind}`, color: MAP_MARKER_COLORS[kind] }))
    .concat([
      { key: 'play.map.legend.pin', color: PIN_COLORS.star },
      { key: 'play.map.legend.glim', color: GLIM_MARK_COLOR },
      { key: 'play.map.legend.compass', color: POINTER_COLOR },
    ]);
  /** The way line under the full map: to the tracked pin, Glim's mark, or the camp. */
  get mapHint(): string {
    const n = this.map.campPath;
    const goal = this.goalName();
    if (goal) return n <= 0 ? this.t('play.map.noWayTo', { name: goal }) : this.t('play.map.wayTo', { name: goal, n });
    return n < 0 ? this.t('play.map.noCamp') : n === 0 ? this.t('play.map.noWay') : this.t('play.map.toCamp', { n });
  }

  // ── Map v2: pins, waypoints, Glim's mark, the compass and the fragment ──

  /** What the maps draw: the engine's source plus the pins, the goal (tracked pin, else Glim's mark) and the compass. */
  private mapSourceV2(): MapSource | null {
    const source = this.engine?.mapSource() ?? null;
    if (!source) return null;
    const pins: MapPinView[] = this.pins.map(pin => ({
      id: pin.id, col: pin.col, row: pin.row, color: PIN_COLORS[pin.icon as PinIcon] ?? PIN_COLORS.star,
      selected: pin.id === this.selectedPinId, tracked: pin.id === this.trackedPinId,
    }));
    if (this.glimMark) pins.push({ id: 'glim', ...this.glimMark, color: GLIM_MARK_COLOR, glim: true });
    const tracked = this.trackedPin;
    return { ...source, pins, goal: tracked ? { col: tracked.col, row: tracked.row } : this.glimMark, pointer: this.compassAt, scent: this.petScentCells };
  }
  get trackedPin(): MapPin | null { return this.pins.find(pin => pin.id === this.trackedPinId) ?? null; }
  get selectedPin(): MapPin | null { return this.pins.find(pin => pin.id === this.selectedPinId) ?? null; }
  /** The name of what the way leads to, or null for the camp. */
  private goalName(): string | null {
    const tracked = this.trackedPin;
    if (tracked) return this.pinLabel(tracked);
    return this.glimMark ? this.t('play.map.glimMark') : null;
  }
  pinLabel(pin: MapPin): string { return pin.name || this.t(`play.map.pin.icon.${pin.icon}`); }
  pinColor(icon: string): string { return PIN_COLORS[icon as PinIcon] ?? PIN_COLORS.star; }
  /** Rift Map Fragments held (the full map offers a reading when there are any). */
  get fragments(): number { return this.browser ? this.inventory.stackOf(FRAGMENT_ID) : 0; }
  get compassHeld(): boolean { return this.browser && this.inventory.stackOf(COMPASS_ID) > 0; }

  /**
   * Map v2's tick (HUD, 5 a second; the scans once a second): the deepest
   * stratum reached and the structure stood in (bounties), the pins, Glim's
   * mark and the compass's target, and a bounty finished by walking (reach).
   */
  private tickDelveV2(): void {
    if (!this.browser || !this.engine) return;
    if (!this.state.delve) { this.pinning = false; this.lastStructure = ''; this.bondBright = false; this.engine.setGlimBright(this.cabinetBright); return; }
    const at = this.engine.keeperCell();
    if (at) this.bounties.reached(stratumOfRow(at.row));
    const here = this.engine.structureHere();
    if (here && here.id !== this.lastStructure) {
      this.bountyEvent({ kind: 'structure', structure: here.kind, token: here.id });
      // A room found together: a bond moment (each structure once; the first of each kind counts more).
      this.bondMoments([siteMoment(here.id), `kind:${here.kind}`]);
    }
    this.lastStructure = here?.id ?? '';
    const now = Date.now();
    if (now - this.delveTickAt < 1000) return;
    this.delveTickAt = now;
    // Map pins belong to the Ember Delve's regions; a realm Delve shows none (and takes none, below).
    this.pins = this.engine.realm ? [] : this.delve.pins();
    if (this.selectedPinId && !this.selectedPin) this.selectedPinId = null;
    const read = this.delveLore.inscriptions();
    this.glimMarkMission = activeMark(this.glim.state.lastAt, now);
    this.glimMark = this.glimMarkMission ? this.engine.findMark(GLIM_MARKS[this.glimMarkMission] ?? [], id => read.has(id)) : null;
    this.compassAt = this.compassHeld ? this.engine.compassTarget(id => read.has(id)) : null;
    this.petScentCells = this.engine.petScent();
    this.tickBondAbilities(read);
    this.tickGates();
    const canvas = this.canvas?.nativeElement;
    if (canvas) {
      canvas.setAttribute('data-glim-mark', this.glimMark ? `${this.glimMark.col},${this.glimMark.row}` : '');
      canvas.setAttribute('data-compass', this.compassAt ? `${this.compassAt.col},${this.compassAt.row}` : '');
      canvas.setAttribute('data-pet-scent', String(this.petScentCells.length));
    }
    // A reach bounty finishes by walking: no event names it, the frontier does.
    for (const view of this.bounties.refresh()) if (view.ready) this.bountyDone(view.bounty);
  }
  /** Offer a Delve event to today's bounties; say so when one is done. */
  private bountyEvent(event: BountyEvent): void {
    for (const bounty of this.bounties.observe(event)) this.bountyDone(bounty);
  }
  private bountyDone(bounty: Bounty): void {
    if (this.toldReady.has(bounty.id)) return;
    this.toldReady.add(bounty.id);
    const line = bountyLine(bounty);
    const vars = typeof line.vars['stratum'] === 'string' ? { ...line.vars, stratum: this.t(line.vars['stratum']) } : line.vars;
    this.toastLoot(this.t('bounty.toast'));
    // After the engine's own line for the act that finished it ("Torch placed."), which would clear this one.
    const text = this.t('bounty.ready', { name: this.t(line.key, vars) });
    setTimeout(() => this.zone.run(() => { this.message = text; }), 250);
  }

  /** "Add pin": the next tap on the full map places one (or says the satchel of pins is full). */
  startPin(): void {
    if (!this.pinning && this.pins.length >= MAX_PINS) { this.message = this.t('play.map.pin.full', { n: MAX_PINS }); return; }
    this.pinning = !this.pinning;
    if (this.pinning) this.selectedPinId = null;
  }
  /** A tap on the full map: pick the pin there, else place one when armed. */
  mapTap(col: number, row: number): void {
    const hit = this.pins
      .filter(pin => Math.abs(pin.col - col) <= 1 && row >= pin.row - 3 && row <= pin.row + 1)
      .sort((a, b) => Math.abs(a.col - col) + Math.abs(a.row - row) - Math.abs(b.col - col) - Math.abs(b.row - row))[0];
    if (hit && !this.pinning) { this.selectPin(hit.id); return; }
    if (!this.pinning) return;
    if (this.engine?.realm) { this.pinning = false; return; }
    const rows = this.engine?.mapSource()?.t.rows ?? 56;
    const pin = { id: newPinId(), col, row: Math.max(0, Math.min(rows - 1, row)), icon: 'star', name: '' };
    this.pinning = false;
    if (!this.delve.setPin(pin)) { this.message = this.t('play.map.pin.full', { n: MAX_PINS }); return; }
    this.pins = this.delve.pins();
    this.selectPin(pin.id);
  }
  selectPin(id: string): void {
    this.selectedPinId = this.selectedPinId === id ? null : id;
    this.drawMaps();
  }
  /** Edit the selected pin: its icon, or its name (blank = the icon's word). */
  editPin(change: { icon?: string; name?: string }): void {
    const pin = this.selectedPin;
    if (!pin) return;
    const next = { id: pin.id, col: pin.col, row: pin.row, icon: change.icon ?? pin.icon, name: change.name !== undefined ? cleanPinName(change.name) : pin.name };
    if (next.icon === pin.icon && next.name === pin.name) return;
    if (this.delve.setPin(next)) this.pins = this.delve.pins();
    this.drawMaps();
  }
  /** Track the selected pin (the map draws its way; the minimap points at it), or stop. */
  trackPin(): void {
    const pin = this.selectedPin;
    if (!pin) return;
    this.trackedPinId = this.trackedPinId === pin.id ? null : pin.id;
    try { if (this.trackedPinId) localStorage.setItem(activeCharacterKey(TRACK_KEY, localStorage), this.trackedPinId); else localStorage.removeItem(activeCharacterKey(TRACK_KEY, localStorage)); } catch { /* this session */ }
    this.drawMaps();
  }
  removePin(): void {
    const pin = this.selectedPin;
    if (!pin) return;
    this.delve.removePin(pin.id);
    if (this.trackedPinId === pin.id) this.trackPin();
    this.pins = this.delve.pins();
    this.selectedPinId = null;
    this.drawMaps();
  }
  /** Read a Rift Map Fragment: the nearest unvisited structure joins the map (one fragment spent, keyed by it). */
  readFragment(): void {
    if (!this.engine || this.fragments < 1) return;
    const found = this.engine.readRiftMap(s => this.inventory.consumeStacks(`rift-map:${s.id}`, [{ id: FRAGMENT_ID, count: 1 }]).ok);
    this.message = found
      ? this.t('play.map.fragment.read', { kind: this.t(`play.map.structure.${found.kind}`) })
      : this.t('play.map.fragment.none');
    this.drawMaps();
  }
  openBag(): void { if (!this.bagOpen) this.toggleBag(); }
  closeBag(): void {
    if (!this.bagOpen) return;
    // Focus inside the book would fall to <body> when it unmounts: hand it to the clasp.
    const book = this.browser ? document.getElementById('satchel-book') : null;
    const inside = !!book && book.contains(document.activeElement);
    this.bagOpen = false;
    this.showHeldLevel();
    if (inside) setTimeout(() => (this.host.nativeElement as HTMLElement).querySelector<HTMLElement>('.clasp')?.focus({ preventScroll: true }));
  }
  toggleBag(): void {
    this.bagOpen = !this.bagOpen;
    if (!this.bagOpen) this.showHeldLevel();
    // Opens on the doll and the pockets alone: the card waits for a tap.
    if (this.bagOpen) this.pick = null;
    // A phone: the Bag tab, or Nearby when a corpse fell within reach in the last 30 s (§A.4).
    if (this.bagOpen) { this.nearPick = null; this.nearNote = ''; this.wornFilter = null; this.wornPulse = null; this.bagTab = this.topDown && this.freshCorpseNear() ? 'nearby' : (this.thumb ? 'bag' : 'worn'); this.bookStats = false; if (this.bagTab === 'nearby') this.pollNearby(true); }
    // The book needs the room an open Hearth takes: fold it, like a station
    // does (the remembered choice stands for next time).
    if (this.bagOpen) this.hearthOpen = false;
  }
  /** Tap worn gear for its card (Stow). An empty place has nothing to say, so it closes the card. */
  chooseWell(well: BagWell, ev?: Event): void {
    this.wornPulse = null;
    // A portrait phone: an empty slot filters the bag to what fits there (§A.3); a worn one opens its card (Unequip).
    if (this.thumb && !well.filled && !well.blocked) { this.wornFilter = this.wornFilter === well.id ? null : well.id; this.pick = null; return; }
    this.pick = (!well.filled && !well.blocked) || this.pickedWell(well.id) ? null : { kind: 'slot', ref: well.id };
    this.placePick(ev);
  }
  /** Where a click pins the item card: beside the cell, kept on screen (it flips to the cell's left at the right edge). */
  pickAt: FitAnchor = { left: 16, top: 80, right: 16, bottom: 80 };
  /** The cell's box: FitViewportDirective measures the card itself and keeps it on screen (it flips up and left). */
  private placePick(ev?: Event): void {
    const el = ev?.currentTarget as HTMLElement | null;
    if (!el?.getBoundingClientRect || typeof window === 'undefined') return;
    const r = el.getBoundingClientRect();
    this.pickAt = { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
  }
  unpick(): void { this.pick = null; }
  pickedWell(id: SlotId): boolean { return this.pick?.kind === 'slot' && this.pick.ref === id; }
  // ── The satchel on a phone (docs/design/ui-pass-3.md §A.3–A.4): Bag | Worn | Nearby, the grid as two 5-column pages ──
  /** The satchel's tab: a portrait phone shows one (Bag, Worn or Nearby); elsewhere the doll panel shows Worn, Stats or Nearby. */
  bagTab: 'bag' | 'worn' | 'nearby' = 'bag';
  readonly bagTabs = ['bag', 'worn', 'nearby'] as const;
  /** The phone's page of the grid: 0 is columns 0–4 ("Pocket 1"), 1 is 5–9. */
  bagPage = 0;
  private pagedMq?: MediaQueryList | null;
  private landShortMq?: MediaQueryList | null;
  /** A phone (portrait or sideways): the grid draws as two 5-column pages with ≥ 44 px cells, never ten cramped columns. */
  get gridPaged(): boolean {
    if (this.hudBar) return false;
    // The side view's hearth pages its grid on a sideways phone too (never ten 31 px columns in a short window).
    if (!this.topDown) {
      if (this.landShortMq === undefined) this.landShortMq = this.browser && typeof matchMedia === 'function' ? matchMedia('(orientation: landscape) and (max-height: 500px)') : null;
      if (!this.landShortMq?.matches) return false;
    }
    if (this.pagedMq === undefined) this.pagedMq = this.browser && typeof matchMedia === 'function' ? matchMedia('(max-width: 900px), (hover: none) and (pointer: coarse) and (max-height: 500px)') : null;
    return !!this.pagedMq?.matches;
  }
  setBagTab(tab: 'bag' | 'worn' | 'nearby'): void {
    if (this.bagTab === tab) { if (!this.thumb && tab !== 'nearby') this.bookStats = false; return; }
    this.bagTab = tab;
    this.pick = null;
    this.wornFilter = null;
    this.nearPick = null;
    if (tab !== 'worn') this.bookStats = false;
    if (tab === 'nearby') this.pollNearby(true);
  }
  flipBag(d: 1 | -1): void { this.setBagPage(this.bagPage + d); }
  setBagPage(n: number): void { const next = Math.max(0, Math.min(1, n)); if (next !== this.bagPage) { this.bagPage = next; this.sound.sfx('tap'); } }
  /** How many pieces lie on a page (the dot under each pocket name). */
  pageCount(page: number): number { const v = this.bagView; return v.pieces.filter(p => onPage(p.cell, p.w, page, v.w)).length; }
  /** Resting a held piece on ◀ or ▶ for 400 ms flips the page (PoE's stash-tab hover). A tap flips at once. */
  private readonly arrowTargets = new Map<string, DropTarget>();
  pageArrow(dir: 1 | -1, owner: 'bag' | 'vault' = 'bag', flip?: (d: 1 | -1) => void): DropTarget {
    const k = `${owner}:${dir}`;
    let t = this.arrowTargets.get(k);
    if (!t) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const go = () => this.zone.run(() => (flip ?? (d => this.flipBag(d)))(dir));
      t = {
        accepts: () => this.drag.mode === 'drag',
        over: () => { if (!timer) timer = setTimeout(() => { timer = undefined; go(); }, 400); },
        leave: () => { clearTimeout(timer); timer = undefined; },
        drop: () => { clearTimeout(timer); timer = undefined; return false; },
      };
      this.arrowTargets.set(k, t);
    }
    return t;
  }
  /** The slot a resting drag onto the Worn chip lights (the doll's right well pulses). */
  wornPulse: SlotId | null = null;
  /** A tab chip as a drop target: rest a held piece on Worn (it opens the doll, its slot pulses) or on Bag for 400 ms;
   *  drop it on Nearby to lay it at the Keeper's feet (rare and above asks first). */
  private readonly tabTargets = new Map<string, DropTarget>();
  tabTarget(tab: 'bag' | 'worn' | 'nearby'): DropTarget {
    let t = this.tabTargets.get(tab);
    if (!t) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const rest = (held: DragHeld) => { if (!timer) timer = setTimeout(() => this.zone.run(() => {
        timer = undefined;
        this.setBagTab(tab);
        if (tab === 'worn' && held.item) this.wornPulse = EQUIPMENT_SLOTS.find(sl => itemFitsSlot(sl.id, held.item!))?.id ?? null;
      }), 400); };
      t = tab === 'nearby' ? {
        accepts: held => this.worldTarget.accepts(held),
        drop: (held, x, y) => {
          const rung = held.item?.rarity ?? '';
          if (['rare', 'epic', 'legendary', 'mythic', 'singular'].includes(rung) && this.browser && !window.confirm(this.t('trade.dropHint'))) return false;
          return this.worldTarget.drop(held, x, y);
        },
      } : {
        accepts: held => this.drag.mode === 'drag' && (tab === 'bag' || (held.from === 'b' && held.ref.kind === 'instance' && !!held.item)),
        over: (held) => rest(held),
        leave: () => { clearTimeout(timer); timer = undefined; },
        drop: () => { clearTimeout(timer); timer = undefined; return false; },
      };
      this.tabTargets.set(tab, t);
    }
    return t;
  }
  /** An empty well tapped on the Worn tab: the bag filtered to what fits there, best first (Diablo Immortal's slot filter). */
  wornFilter: SlotId | null = null;
  get wornFits(): { piece: Piece; item: GameItem; tone: string; art: string; name: string }[] {
    const slot = this.wornFilter;
    if (!slot) return [];
    const rank: Record<string, number> = { singular: 7, mythic: 6, legendary: 5, epic: 4, rare: 3, uncommon: 2, common: 1 };
    const out: { piece: Piece; item: GameItem; tone: string; art: string; name: string; score: number }[] = [];
    for (const p of this.inventory.snapshot.grid.bag.pieces) {
      if (p.kind !== 'instance') continue;
      const item = this.inventory.snapshot.items.find(i => i.id === p.ids[0]);
      if (!item || item.equipped || item.explorerId || !itemFitsSlot(slot, item)) continue;
      const look = this.pieceLook(p);
      out.push({ piece: p, item, tone: lootColor(item.rarity), art: look.art, name: look.name, score: (rank[item.rarity] ?? 0) * 1000 + (item.itemLevel ?? 0) });
    }
    return out.sort((a, b) => b.score - a.score);
  }
  pickFit(f: { piece: Piece }, ev: Event): void { this.pick = { kind: 'item', ref: f.piece.ids[0] }; this.placePick(ev); }
  /** The phone card's one primary verb (§A.3): Equip, Unequip, To belt, Deposit at a Vault; null for none. */
  get cardPrimary(): { label: string; act: () => void; attr: string } | null {
    const row = this.slip;
    if (!row) return null;
    if (this.inventory.vaultOpen && this.pick?.kind !== 'slot') {
      const piece = this.pickedPiece;
      if (piece) return { label: this.t('thumb.card.deposit'), attr: 'deposit', act: () => { const r = this.inventory.movePieceInto(piece, this.vaultIntoTabs()); if (r === 'ok') this.pick = null; else this.message = this.t('vault.why.blocked'); } };
    }
    if (row.canWear) return { label: this.t('thumb.card.equip'), attr: 'equip', act: () => this.wear() };
    if (row.canStow) return { label: this.t('thumb.card.unequip'), attr: 'unequip', act: () => this.stow() };
    if (row.potion) return { label: this.t('thumb.card.toBelt'), attr: 'belt', act: () => this.beltPickedPotion() };
    if (row.stone && !row.stone.onBelt) return { label: this.t('thumb.card.toBelt'), attr: 'belt', act: () => this.beltPickedStone() };
    return null;
  }
  private vaultIntoTabs(): ('general-1' | 'general-2' | 'general-3' | 'general-4')[] {
    return (['general-1', 'general-2', 'general-3', 'general-4'] as const).filter(tab => tab === 'general-1' || this.inventory.snapshot.grid.tabs[tab]?.w);
  }
  /** The picked satchel piece itself. */
  private get pickedPiece(): Piece | null {
    const key = this.pickedPieceKey;
    return key ? this.inventory.snapshot.grid.bag.pieces.find(p => p.key === key) ?? null : null;
  }
  /** The compare strip's verdict line (PoE2 / D4 delta lines): better, worse or a trade-off, with its biggest change. */
  get cardVerdict(): { text: string; tone: 'up' | 'down' | 'mixed' | 'same' } | null {
    const row = this.slip;
    if (!row || !row.canWear || !row.compare.length) return null;
    const ups = row.compare.filter(d => d.direction === 'up'), downs = row.compare.filter(d => d.direction === 'down');
    const line = (ups[0] ?? downs[0])?.text ?? '';
    if (!ups.length && !downs.length) return { text: this.t('thumb.verdict.same'), tone: 'same' };
    if (ups.length && downs.length) return { text: this.t('thumb.verdict.mixed', { line }), tone: 'mixed' };
    return ups.length ? { text: this.t('thumb.verdict.better', { line }), tone: 'up' } : { text: this.t('thumb.verdict.worse', { line }), tone: 'down' };
  }
  /** The worn piece the compare strip is against (a tap on its name opens its own card). */
  get cardAgainst(): { slot: SlotId; name: string } | null {
    const pick = this.pick;
    if (pick?.kind !== 'item') return null;
    const item = this.inventory.snapshot.items.find(i => i.id === pick.ref);
    if (!item || item.equipped) return null;
    // The slot wear() would fill (slipCompare's pick): only a worn piece there is something to compare against.
    const equipped = this.inventory.snapshot.equipped, fits = (sl: SlotId) => itemFitsSlot(sl, item);
    const target: SlotId | undefined = isBasaltEdge(item) ? 'weapon' : SLOT_IDS.find(sl => fits(sl) && !equipped[sl]) ?? SLOT_IDS.find(fits);
    const worn = target ? equipped[target] : undefined;
    return target && worn && !worn.explorerId ? { slot: target, name: itemNameTone(worn).name } : null;
  }
  openAgainst(): void { const a = this.cardAgainst; if (a) this.pick = { kind: 'slot', ref: a.slot }; }
  /** The bottom card docks to the window's top when the picked cell sits in the lower half of the grid (it stays in view). */
  get cardTop(): boolean {
    if (!this.thumb || typeof window === 'undefined') return false;
    // Whichever side of the tapped piece has more room: below it (the window's foot) or above it (under the head).
    return this.pickAt.top - 62 > window.innerHeight - this.pickAt.bottom;
  }
  /** The card's height on a phone: at most 55% of the screen, and never over the tapped piece. */
  get cardMax(): number | null {
    if (!this.thumb || typeof window === 'undefined') return null;
    const H = window.innerHeight, room = this.cardTop ? this.pickAt.top - 62 - 8 : H - this.pickAt.bottom - 18;
    return Math.max(160, Math.min(Math.round(H * .55), Math.round(room)));
  }

  // ── Nearby (docs/design/ui-pass-3.md §A.4): corpses and piles within 8 tiles, nearest first ──
  nearbyRows: (NearbyContainer & { gone?: boolean })[] = [];
  private nearSig = '';
  private nearTimer?: ReturnType<typeof setInterval>;
  /** Containers emptied or rotted away fade for a second as "Looted" before they go. */
  private nearGone = new Map<string, { row: NearbyContainer; until: number }>();
  nearExpanded = new Set<string>();
  nearCollapsed = new Set<string>();
  nearPick: { c: string; item: NearbyItem } | null = null;
  nearQty = 1;
  nearNote = '';
  nearHelp = false;
  private get nearEngine(): { nearbyContainers?: () => NearbyContainer[]; nearbySignature?: () => string; takeNearby?: (c: string, what: string, qty?: number) => 'walk' | 'taken' | 'full' | 'gone'; nearbyWalking?: string | null } | undefined {
    return this.topDown ? this.engine as never : undefined;
  }
  get nearWalking(): string | null { return this.nearEngine?.nearbyWalking ?? null; }
  /** In-reach containers that still hold something (the Nearby chip's count). */
  get nearbyBadge(): number { return this.nearbyRows.filter(c => c.inReach && !c.gone && c.items.length).length; }
  /** 4 Hz while the tab is open, never while it is shut; the list re-renders only when its signature changes. */
  pollNearby(start = false): void {
    if (start && !this.nearTimer && this.browser) this.zone.runOutsideAngular(() => { this.nearTimer = setInterval(() => this.pollNearby(), 250); });
    const open = this.bagOpen && this.bagTab === 'nearby';
    if (!open) { clearInterval(this.nearTimer); this.nearTimer = undefined; return; }
    const e = this.nearEngine;
    const list = e?.nearbyContainers?.() ?? [];
    const now = Date.now();
    const sig = (e?.nearbySignature?.() ?? '') + `|w:${this.nearWalking ?? ''}|g:${[...this.nearGone.keys()].join(',')}`;
    const goneBefore = this.nearGone.size;
    for (const old of this.nearbyRows) if (!old.gone && !list.some(c => c.id === old.id)) this.nearGone.set(old.id, { row: old, until: now + 1000 });
    for (const [id, g] of this.nearGone) if (g.until <= now || list.some(c => c.id === id)) this.nearGone.delete(id);
    if (sig === this.nearSig && goneBefore === this.nearGone.size && !start) return;
    this.zone.run(() => {
      this.nearSig = sig;
      this.nearbyRows = [...list, ...[...this.nearGone.values()].map(g => ({ ...g.row, gone: true }))];
      if (this.nearPick && !list.some(c => c.id === this.nearPick!.c && c.items.some(i => i.id === this.nearPick!.item.id))) this.nearPick = null;
    });
  }
  /** Rows start open when there are at most 3; with more, only the nearest is open and the rest fold to their head. */
  nearOpen(c: NearbyContainer, i: number): boolean {
    if (this.nearExpanded.has(c.id)) return true;
    if (this.nearCollapsed.has(c.id)) return false;
    return this.nearbyRows.length <= 3 || i === 0;
  }
  toggleNear(c: NearbyContainer, i: number): void {
    const open = this.nearOpen(c, i);
    this.nearExpanded.delete(c.id); this.nearCollapsed.delete(c.id);
    (open ? this.nearCollapsed : this.nearExpanded).add(c.id);
  }
  nearName(c: NearbyContainer): string {
    if (c.kind === 'corpse') return c.name;
    if (c.by && c.by !== this.keeperName) return this.t('thumb.near.theirs', { name: c.by });
    return c.own ? this.t('thumb.near.yours') : this.t('thumb.near.ground');
  }
  nearDist(c: NearbyContainer): string { return c.tiles === 1 ? this.t('thumb.near.tile') : this.t('thumb.near.tiles', { n: c.tiles }); }
  nearTone(it: NearbyItem): string { return it.rarity ? lootColor(it.rarity) : 'var(--cozy-loot-material)'; }
  pickNear(c: NearbyContainer, it: NearbyItem): void {
    this.nearPick = this.nearPick?.item.id === it.id ? null : { c: c.id, item: it };
    this.nearQty = it.qty;
  }
  stepNear(d: number): void { const max = this.nearPick?.item.qty ?? 1; this.nearQty = Math.max(1, Math.min(max, this.nearQty + d)); }
  /** Take from a container: all of it, one piece, or `qty` of a stack. In reach it is taken now; further, the Keeper walks. */
  takeNear(c: NearbyContainer, what: string, qty?: number): void {
    if (c.inReach && this.bagFull && !c.items.every(i => i.coins > 0)) { this.nearNote = this.t('play.grid.full'); return; }
    const out = this.nearEngine?.takeNearby?.(c.id, what, qty) ?? 'gone';
    this.nearNote = out === 'full' ? this.t('play.grid.full') : '';
    if (out === 'full') this.message = this.t('play.grid.full');
    if (out !== 'walk') this.nearPick = null;
    this.pollNearby(true);
  }
  takeNearPick(): void {
    const np = this.nearPick;
    const c = np ? this.nearbyRows.find(r => r.id === np.c) : undefined;
    if (!np || !c) return;
    this.takeNear(c, np.item.id, np.item.stack && this.nearQty < np.item.qty ? this.nearQty : undefined);
  }
  /** A freshly fallen corpse (the last 30 s) in reach: the satchel opens on Nearby. */
  private freshCorpseNear(): boolean {
    return (this.nearEngine?.nearbyContainers?.() ?? []).some(c => c.kind === 'corpse' && c.inReach && c.age < 30);
  }
  get pocketFill(): number {
    const { usedRows: used, satchelCap: cap } = this.inventory.snapshot;
    return used <= 0 || !Number.isFinite(cap) ? 0 : Math.min(100, (used / cap) * 100);
  }
  /** "23/40": the satchel's slots, on the clasp and in the book. */
  get bagCount(): string {
    const { usedRows: used, satchelCap: cap } = this.inventory.snapshot;
    return Number.isFinite(cap) ? `${used}/${cap}` : `${used}`;
  }
  get bagFull(): boolean {
    const { usedRows: used, satchelCap: cap } = this.inventory.snapshot;
    return used >= cap;
  }
  // ── The grid (docs/design/inventory-grid.md): the satchel is one D2 grid; everything moves by drag and drop. ──
  readonly drag = inject(ItemDragService);
  /** How a piece looks in any grid (a Spellstone by its spell's tree and name). */
  private bagViewMemo: { src: GridView; sig: string; view: GridView } | null = null;
  /** The satchel grid minus pieces on their way to the ground: a drop leaves the satchel at once, a hand-back returns it. */
  get bagView(): GridView {
    const src = this.inventory.snapshot.grid.bag;
    const gone = new Set(src.pieces.flatMap(p => p.ids).filter(id => this.tradeHud?.dropPending(id)));
    // Stack piles on their way to the room's ground (verb-matrix T1): that many fewer, taken off the kind's last cells.
    const back = new Map<string, number>();
    for (const p of src.pieces) if (p.kind === 'stack' && p.stackKey && !back.has(p.stackKey)) { const n = this.tradeHud?.heldBack(p.stackKey) ?? 0; if (n > 0) back.set(p.stackKey, n); }
    const sig = [...gone].join(',') + '|' + [...back].map(([k, n]) => `${k}:${n}`).join(',');
    if (this.bagViewMemo && this.bagViewMemo.src === src && this.bagViewMemo.sig === sig) return this.bagViewMemo.view;
    const left = new Map(back);
    const view: GridView = !gone.size && !back.size ? src : {
      ...src,
      pieces: [...src.pieces].reverse().flatMap(p => {
        if (p.kind === 'stack' && p.stackKey && (left.get(p.stackKey) ?? 0) > 0) {
          const take = Math.min(p.qty, left.get(p.stackKey)!);
          left.set(p.stackKey, left.get(p.stackKey)! - take);
          return p.qty - take > 0 ? [{ ...p, qty: p.qty - take }] : [];
        }
        if (p.kind !== 'instance' || !p.ids.some(id => gone.has(id))) return [p];
        const ids = p.ids.filter(id => !gone.has(id));
        return ids.length ? [{ ...p, ids, qty: ids.length }] : [];
      }).reverse(),
    };
    this.bagViewMemo = { src, sig, view };
    return view;
  }
  readonly pieceLook = (p: Piece): PieceLook => pieceLookOf(this.inventory.snapshot, p,
    skill => TD_SKILLS[skill as SkillId]?.tree ?? 'common', skill => this.t('play.grid.stone', { name: this.t(`skill.${skill}`) }));
  /** Pieces that just arrived (they glow where they landed, so the player sees where a pickup went). */
  newPieces: ReadonlySet<string> = new Set();
  private newPieceTimer?: ReturnType<typeof setTimeout>;
  /** The one-time list → grid note (what went to the Vault), shown once in the satchel. */
  gridNote: GridMigrationNote | null = null;
  dismissGridNote(): void { this.gridNote = null; }
  /** The picked piece's key (its cell rims brass while its card is open). */
  get pickedPieceKey(): string | null {
    const pick = this.pick;
    if (!pick || pick.kind === 'slot') return null;
    const grid = this.inventory.snapshot.grid.bag;
    const p = [...grid.pieces, ...grid.held].find(x => pick.kind === 'item' ? x.ids.includes(pick.ref) : x.stackKey === pick.ref);
    return p?.key ?? null;
  }
  pickPiece(ev: GridPick): void {
    const p = ev.piece;
    const pocket = { kind: p.kind === 'instance' ? 'item' as const : 'stack' as const, ref: p.kind === 'instance' ? p.ids[0] : p.stackKey ?? '' };
    this.pick = this.pick?.kind === pocket.kind && this.pick.ref === pocket.ref ? null : pocket;
    this.placePick(ev.ev);
  }
  hoverPiece(p: Piece, ev: PointerEvent): void {
    if (ev.pointerType !== 'mouse' || this.drag.held) return;
    const row = p.kind === 'stack' ? this.stackSlip(p.stackKey ?? '')
      : (() => { const item = this.inventory.snapshot.items.find(r => r.id === p.ids[0]); return item ? this.itemSlip(item, item.equipped) : null; })();
    this.hoverTip = row ? { row, at: pointAt(ev) } : null;
  }
  /** A rune dropped onto a satchel item: set (at an Enchanting Table) or refused, said in one line. */
  gridSocketed(out: SocketDrop): void {
    const item = out.item ? itemNameTone(out.item).name : '';
    const rune = out.rune ? `${out.rune.name} Rune` : '';
    const key = out.code === 'ok' ? (out.word ? 'sock.word' : 'sock.done')
      : out.code === 'not-at-table' ? 'sock.notAtTable' : out.code === 'no-sockets' ? 'sock.noSockets' : out.code === 'full' ? 'sock.full'
      : out.code === 'worn' ? 'sock.worn' : out.code === 'no-rune' ? 'sock.noRune' : 'sock.failed';
    this.message = this.t(key, { item, rune, word: out.word?.name ?? '' });
    if (out.code === 'ok') this.sound.sfx('equip');
  }
  /** The satchel's Sort button: kind, rarity, name. */
  sortSatchel(): void {
    const r = this.inventory.sortGrid('b');
    this.message = this.t(r === 'ok' ? 'play.grid.sorted' : 'play.hud.msg.stowFailed', { name: '' });
    if (r === 'ok') this.sound.sfx('equip');
  }
  gridMoved(ev: { result: GridMoveResult; held: DragHeld }): void {
    if (ev.result === 'ok') { this.sound.sfx('equip'); this.pick = null; return; }
    this.message = this.t(ev.result === 'vault-closed' ? 'play.grid.vaultClosed' : ev.result === 'persist' ? 'play.hud.msg.stowFailed' : 'play.grid.blocked', { name: ev.held.name });
  }
  /** A "no room" piece is dragged (or long-pressed) like any grid piece. */
  pressHeld(ev: PointerEvent, p: Piece): void {
    const look = this.pieceLook(p);
    this.drag.press(ev, {
      ref: p.kind === 'instance' ? { kind: 'instance', ids: p.ids } : { kind: 'stack', storeKey: p.storeKey!, qty: p.qty, pile: p.pile },
      from: 'held', w: p.w, h: p.h, grabDx: 0, grabDy: 0, name: look.name, art: look.art, mark: look.mark, tone: look.tone,
      qty: p.qty, item: look.item, stackKey: p.stackKey, pieceKey: p.key,
    });
  }
  /** A worn piece is a drag source too: drag it from the doll into a satchel cell to take it off. */
  pressWell(ev: PointerEvent, well: BagWell): void {
    const item = this.inventory.snapshot.equipped[well.id];
    if (!item || item.explorerId) return;
    const fp = footprintOf(item);
    this.drag.press(ev, {
      ref: { kind: 'slot', slotId: well.id, itemId: item.id }, from: 'slot', w: fp.w, h: fp.h, grabDx: 0, grabDy: 0,
      name: item.name, art: well.art, mark: well.mark, tone: well.tone, qty: 1, item,
    });
  }
  private readonly wellTargets = new Map<string, DropTarget>();
  /** A worn well takes a satchel piece that fits it: dropping it there wears it (the same check Wear makes). */
  wellTarget(slot: SlotId): DropTarget {
    let t = this.wellTargets.get(slot);
    if (!t) {
      t = {
        accepts: held => held.ref.kind === 'instance' && !!held.item && (held.from === 'b' || held.from === 'held'),
        drop: held => {
          if (held.ref.kind !== 'instance' || !held.item) return false;
          this.pick = { kind: 'item', ref: held.ref.ids[0] };
          const blocked = this.wearBlockedReason(held.item);
          if (blocked) { this.message = blocked; this.pick = null; return false; }
          const ok = this.inventory.equip(held.ref.ids[0], slot);
          if (!ok) { this.message = this.t('play.hud.msg.wearFailed', { name: held.item.name }); this.pick = null; return false; }
          this.sound.sfx('equip');
          this.message = this.t('play.hud.msg.worn', { name: held.item.name });
          this.pick = null;
          this.sync();
          return true;
        },
      };
      this.wellTargets.set(slot, t);
    }
    return t;
  }
  /** The book's belt: Q and R take a potion (it is what that key drinks), F a Spellstone (its recipe goes on the slot). */
  get bookBelt(): { kind: 'health' | 'mana' | 'stone'; key: string; art: string; label: string; n: number }[] {
    const belt = this.potions.belt(performance.now() / 1000);
    const st = this.spellstones.slotted(performance.now() / 1000);
    return [
      ...belt.map(b => ({ kind: b.kind, key: b.key, art: b.potion ? this.art(b.potion.id) : '', label: this.beltTitle(b), n: b.count })),
      { kind: 'stone' as const, key: 'F', art: st ? this.stoneArt(st.skill) : this.art('basalt-blank'), label: this.stoneTitle(st), n: st?.charges ?? 0 },
    ];
  }
  private readonly beltTargets = new Map<string, DropTarget>();
  beltTarget(kind: 'health' | 'mana' | 'stone'): DropTarget {
    let t = this.beltTargets.get(kind);
    if (!t) {
      t = {
        accepts: held => kind === 'stone'
          ? held.ref.kind === 'instance' && !!recipeOfDef(held.item?.definitionId) && held.from === 'b'
          : held.ref.kind === 'stack' && held.from === 'b' && [kind, 'rejuv'].includes(potionById(held.stackKey ?? '')?.kind ?? ''),
        drop: held => {
          if (kind === 'stone') {
            const recipe = recipeOfDef(held.item?.definitionId);
            if (!recipe) return false;
            this.spellstones.slot(recipe);
            this.message = this.t('play.grid.beltStone', { name: held.name });
          } else {
            this.potions.pin(kind, held.stackKey ?? null);
            this.message = this.t('play.grid.beltPotion', { name: held.name, key: kind === 'health' ? 'Q' : 'R' });
          }
          this.tickAbilities();
          return true;
        },
      };
      this.beltTargets.set(kind, t);
    }
    return t;
  }
  /** The world: a satchel item dropped on it lies at the Keeper's feet for everyone in the room (top-down, online). */
  readonly worldTarget: DropTarget = {
    accepts: held => this.topDown && (held.from === 'b' || held.from === 'held') && (held.ref.kind === 'instance' ? !!held.item && !this.tradeHud?.dropPending(held.item.id) : held.ref.kind === 'stack' && stackTakesCell(held.stackKey ?? '')),
    drop: held => {
      if (held.ref.kind === 'stack') return this.dropStackToGround(held.stackKey ?? '', held.qty);
      if (!held.item) return false;
      void this.dropToGround(held.item);
      return true;
    },
  };
  /** A piece landed: it glows twice where it sits. */
  private markNew(keys: readonly string[]): void {
    if (!keys.length) return;
    this.newPieces = new Set(keys);
    clearTimeout(this.newPieceTimer);
    this.newPieceTimer = setTimeout(() => { this.newPieces = new Set(); }, 2600);
  }
  private satchelFull(): boolean {
    this.message = this.t('play.grid.full');
    this.bump('.satchel .clasp');
    return false;
  }
  /**
   * An arrival a full satchel turned away. The first of a burst names itself;
   * the rest within 4 s are summed on the same line, so a Delve dig with a full
   * satchel reads as one message, not a flicker.
   */
  private onRouted(routed: VaultRouted): void {
    const now = Date.now();
    const name = routed.kind === 'item' ? routed.name : (materialDisplay(routed.stackKey)?.name ?? routed.stackKey);
    const burst = this.routedBurst;
    if (now < burst.until && burst.first) {
      burst.more += 1;
      burst.until = now + 4000;
      this.message = `${burst.first} ${this.t('play.hud.msg.routedMore', { n: burst.more })}`;
      return;
    }
    const first = routed.tab === 'overflow'
      ? this.t('play.hud.msg.routedOverflow', { name })
      : this.t('play.hud.msg.routedVault', { name, tab: this.t(`vault.tab.${routed.tab}`) });
    this.routedBurst = { first, more: 0, until: now + 4000 };
    this.message = first;
    this.bump('.satchel .clasp');
  }
  /** The kit hands last handed to the inventory (pushStats re-hands them only when the class changes). */
  private kitHandsSet: 1 | 2 | 0 = 0;
  /** Why the off-hand is shut, in one line: a two-handed weapon worn, or the class kit's (null: open). */
  private offHandShut(): string | null {
    if (!this.inventory.offHandBlocked) return null;
    const held = this.inventory.snapshot.equipped['weapon'];
    if (held && !held.explorerId) return this.t('play.hud.hands.blocked', { name: held.name });
    return this.t(HANDS_KIT_KEY[this.looks.look.vocation] ?? HANDS_KIT_KEY['warlock']);
  }
  get wells(): BagWell[] {
    const snap = this.inventory.snapshot;
    // A portrait phone's Worn tab always shows the charm row (ui-pass-3 Wave B: charm slots are never locked, so an empty
    // row says where charms go); elsewhere it grows once a charm is owned.
    const charms = this.thumb || snap.items.some(item => item.type === 'charm' && !item.explorerId);
    const slots = charms ? [...BELT, ...CHARM_SLOT_IDS] : BELT;
    const shut = this.offHandShut();
    return slots.map(id => {
      const worn = snap.equipped[id];
      const item = worn && !worn.explorerId ? worn : undefined;
      const name = SLOT_BY_ID.get(id)?.name ?? id;
      const blocked = id === 'off-hand' && !item && !!shut;
      return {
        id, name,
        art: item ? bigSrc(itemArt(item)) : '',
        mark: monogram(item?.name ?? name),
        label: blocked ? shut! : item?.name ?? 'Empty',
        filled: !!item,
        ghost: ghostOf(id),
        tone: item ? lootColor(item.rarity) : null,
        ...(id === 'weapon' && item ? { turn: standTurn(itemArt(item)?.src) } : {}),
        ...(blocked ? { blocked } : {}),
      };
    });
  }
  /** The purse, on the satchel's bottom row. */
  get purseGold(): string { return Math.floor(this.economy.snapshot.gold + this.pendingSum('gold')).toLocaleString('en-US'); }
  /**
   * The hover card (owner 2026-10-20: "look at diablo 2, just stats and that's it"): pointing at a cell with a mouse
   * shows the item's name in its rarity colour, what it is, its stats and how it compares — no art, no buttons.
   */
  hoverTip: { row: BagSlip; at: FitAnchor } | null = null;
  hoverWell(slot: string, ev: PointerEvent): void {
    if (ev.pointerType !== 'mouse') return;
    const item = this.inventory.snapshot.equipped[slot as SlotId];
    this.hoverTip = item && !item.explorerId ? { row: this.itemSlip(item, true), at: pointAt(ev) } : null;
  }
  moveTip(ev: PointerEvent): void { if (this.hoverTip) this.hoverTip = { ...this.hoverTip, at: pointAt(ev) }; }
  get slip(): BagSlip | null {
    const pick = this.pick;
    if (!pick) return null;
    if (pick.kind === 'stack') return this.stackSlip(pick.ref);
    if (pick.kind === 'slot') {
      const item = this.inventory.snapshot.equipped[pick.ref as SlotId];
      if (!item || item.explorerId) return this.emptyWell(pick.ref as SlotId);
      return this.itemSlip(item, true);
    }
    const item = this.inventory.snapshot.items.find(row => row.id === pick.ref && !row.explorerId);
    if (!item) return null;
    const slip = this.itemSlip(item, item.equipped);
    const count = item.equipped ? 1 : this.pickedGroup().length;
    // A ×N cell says so, slots included: up to 20 identical pieces share one.
    const slots = slotsForGroup(count);
    const group = slots === 1 ? this.t('play.hud.book.group.one', { n: count }) : this.t('play.hud.book.group', { n: count, s: slots });
    return count > 1 ? { ...slip, count, kicker: `${slip.kicker} · ${group}` } : slip;
  }
  wear(): void {
    const item = this.selectedGear();
    if (!item || item.equipped) return;
    const blocked = this.wearBlockedReason(item);
    if (blocked) { this.message = blocked; return; }
    // Hands (item-hands.ts): what the swap sends back to the satchel, to say so.
    const before = this.inventory.snapshot.equipped, off = before['off-hand'], weapon = before['weapon'];
    const ok = isBasaltEdge(item) ? this.inventory.equip(item.id, 'weapon') : this.inventory.equip(item.id);
    const into = ok ? this.inventory.itemById(item.id)?.slot : undefined;
    const handsOut = ok ? [off, weapon].find(w => w && w.id !== item.id && !w.explorerId && w.slot !== into && !this.inventory.itemById(w.id)?.equipped) : undefined;
    this.message = !ok && this.inventory.equipRefusal === 'hands-full' ? this.t('play.hud.hands.full', { name: item.name })
      : !ok && this.inventory.equipRefusal === 'kit-hands' ? this.t(HANDS_KIT_KEY[this.looks.look.vocation] ?? HANDS_KIT_KEY['warlock'])
      : handsOut ? this.t('play.hud.hands.moved', { name: item.name, other: handsOut.name })
      : this.t(ok ? 'play.hud.msg.worn' : 'play.hud.msg.wearFailed', { name: item.name });
    if (!ok) return;
    this.sound.sfx('equip');
    this.sync();
    const slot = this.inventory.snapshot.items.find(row => row.id === item.id)?.slot;
    if (slot) this.pick = { kind: 'slot', ref: slot };
  }
  /** Read the picked Waygate Scroll: the engine opens the portal, the scroll is spent only when it did. */
  readScroll(): void {
    const open = (this.engine as unknown as { openWaygate?: () => 'waytown' | 'wayboss' | 'wayseam' | null } | undefined)?.openWaygate;
    if (!open) return;
    const why = this.scrolls.read(() => open.call(this.engine));
    if (why === 'none') return;
    if (why) { this.message = this.t(`play.td.ability.${why}`); return; }
    this.sound.sfx('equip');
    this.pick = null;
    this.closeBag();
  }
  stow(): void {
    const item = this.selectedGear();
    if (!item) return;
    const ok = this.inventory.unequip(item.id);
    this.message = this.t(ok ? 'play.hud.msg.stowed' : 'play.hud.msg.stowFailed', { name: item.name });
    if (!ok) return;
    this.sync();
    this.pick = { kind: 'item', ref: item.id };
  }
  /** The ids of the picked satchel cell's group (one id for a one-of-a-kind item). */
  private pickedGroup(): string[] {
    const pick = this.pick;
    if (pick?.kind !== 'item') return [];
    const grid = this.inventory.snapshot.grid.bag;
    return [...grid.pieces, ...grid.held].find(p => p.ids.includes(pick.ref))?.ids ?? [pick.ref];
  }
  private selectedGear(): GameItem | null {
    const pick = this.pick;
    if (!pick || pick.kind === 'stack') return null;
    if (pick.kind === 'slot') {
      const worn = this.inventory.snapshot.equipped[pick.ref as SlotId];
      return worn && !worn.explorerId ? worn : null;
    }
    return this.inventory.snapshot.items.find(row => row.id === pick.ref && !row.explorerId) ?? null;
  }
  private stackSlip(stackKey: string): BagSlip | null {
    const stack = this.inventory.snapshot.stacks.find(row => row.stackKey === stackKey);
    if (!stack) return null;
    const display = materialDisplay(stackKey);
    const name = display?.name ?? stackKey;
    // A catch says what it is and what it is for (the Catalogue's lines); a Lodge charm, what it does.
    const fish = catchById(stackKey), charm = LODGE_CHARMS.find(c => c.id === stackKey);
    const potion = potionById(stackKey);
    // The gathering skills' logs, fish, meals, the burnt fish and the tinderbox (shared/gathering).
    const gathered = this.gatherSlip(stackKey, name, display?.art ?? '', stack.quantity);
    if (gathered) return gathered;
    if (stackKey === WAYGATE_SCROLL_ID) {
      // The Town Portal scroll: what it does, its lore, and Read (top-down only: the portal is the world's).
      const kicker = this.t('play.waygate.kicker'), does = this.t('play.waygate.does');
      return {
        name, art: display?.art ?? '', mark: monogram(name), kicker,
        note: `${does} ${WAYGATE_SCROLL_MEANING.lore}`,
        stats: [this.t('play.hud.slip.held', { n: stack.quantity })],
        canWear: false, canStow: false, compare: [], compareLabel: '', canRead: this.topDown,
        tip: {
          rarity: 'material', typeLine: kicker, rarityWord: '', head: null, affixes: [],
          specials: [does, WAYGATE_SCROLL_MEANING.lore],
          sockets: [], value: 0, bound: false, tempered: 0, itemLevel: 0, tag: null,
        },
      };
    }
    const rune = runeOfStack(stackKey);
    if (rune) {
      // A rune (canon §6.2: monster drops only): its two lines, D2's way, and where it is set.
      const lines = runeLines(rune.id);
      const kicker = this.t('sock.card.rune', { name: rune.name, tier: tierOf(rune.tier).label });
      const found = rune.tier === 'singular' ? this.t('sock.card.foundVoid') : rune.tier === 'mythic' ? this.t('sock.card.foundMythic') : this.t('sock.card.found', { n: RUNE_LEVEL[rune.tier] });
      const specials = [this.t('sock.card.weapon', { line: lines.weapon }), this.t('sock.card.armor', { line: lines.armor }), found, this.t('sock.card.runeUse'), rune.lore];
      return {
        name, art: display?.art ?? '', mark: monogram(name), kicker,
        note: `${this.t('sock.card.runeUse')} ${rune.lore}`,
        stats: [this.t('play.hud.slip.held', { n: stack.quantity }), ...specials.slice(0, 2)],
        canWear: false, canStow: false, compare: [], compareLabel: '',
        tip: {
          rarity: 'material', typeLine: kicker, rarityWord: '', head: null, affixes: [],
          specials, sockets: [], value: 0, bound: false, tempered: 0, itemLevel: 0, tag: null,
        },
      };
    }
    if (potion) {
      const does = this.potionLine(potion.id);
      const key = potion.kind === 'rejuv' ? 'Q · R' : potion.kind === 'health' ? 'Q' : 'R';
      const kicker = this.t('play.potion.kicker');
      return {
        name, art: display?.art ?? '', mark: monogram(name), kicker,
        note: `${does} ${potion.lore}`,
        stats: [this.t('play.hud.slip.held', { n: stack.quantity })],
        canWear: false, canStow: false, compare: [], compareLabel: '',
        potion: { id: potion.id, kind: potion.kind === 'mana' ? 'mana' : 'health' },
        tip: {
          rarity: 'material', typeLine: kicker, rarityWord: '', head: null, affixes: [],
          specials: [does, this.t('play.potion.drinkKey', { key }), potion.lore],
          sockets: [], value: 0, bound: false, tempered: 0, itemLevel: 0, tag: null,
        },
      };
    }
    return {
      name, art: display?.art ?? '', mark: monogram(name), kicker: this.t('play.hud.slip.material'),
      note: fish ? `${fish.lore} ${fish.use}` : charm ? `${charm.lore} ${charm.effect}` : this.stackNote(stackKey, stack.quantity),
      stats: [this.t('play.hud.slip.held', { n: stack.quantity })],
      canWear: false, canStow: false, compare: [], compareLabel: '',
      tip: {
        rarity: 'material', typeLine: this.t('play.hud.slip.material'), rarityWord: '', head: null, affixes: [],
        specials: [fish ? `${fish.lore} ${fish.use}` : charm ? `${charm.lore} ${charm.effect}` : this.stackNote(stackKey, stack.quantity)],
        sockets: [], value: 0, bound: false, tempered: 0, itemLevel: 0, tag: null,
      },
    };
  }
  private stackNote(stackKey: string, qty: number): string {
    if (stackKey === CINDER_ORE_ID) {
      if (qty >= 6 && this.ember >= 1) return this.t('play.hud.slip.oreReady');
      if (qty >= 6) return this.t('play.hud.slip.oreSix');
      const more = 6 - qty;
      return more === 1 ? this.t('play.hud.slip.oreMoreOne') : this.t('play.hud.slip.oreMore', { n: more });
    }
    if (stackKey === EMBER_RESIDUE_ID) {
      return this.t(this.ore >= 6 ? 'play.hud.slip.emberReady' : 'play.hud.slip.emberNeeds');
    }
    return this.t('play.hud.slip.kept');
  }
  private emptyWell(slot: SlotId): BagSlip {
    const name = SLOT_BY_ID.get(slot)?.name ?? 'Place';
    const shut = slot === 'off-hand' ? this.offHandShut() : null;
    const note = shut ?? this.t('play.hud.slip.emptyWell');
    return { name, art: '', mark: monogram(name), kicker: this.t('play.hud.book.worn'), note, stats: shut ? [shut] : [], canWear: false, canStow: false, compare: [], compareLabel: '' };
  }
  private itemSlip(item: GameItem, worn: boolean): BagSlip {
    // A Spellstone is a satchel stone, not gear: its picture, its spell and charges, and belt / use (never Equip).
    const recipe = recipeOfDef(item.definitionId);
    if (recipe) {
      const r = parseRecipeKey(recipe);
      const skill = r?.skill ?? '';
      const spell = this.t(`skill.${skill}`);
      const charges = this.spellstones.chargesOf(recipe);
      const name = this.t('play.grid.stone', { name: spell });
      const kicker = this.t('play.stone.title');
      const lines = [this.t('play.stone.gives', { n: charges, rank: r?.rank ?? 1 }), this.t('play.stone.lore')];
      return {
        name, art: this.stoneArt(skill), mark: monogram(name), kicker, tone: lootColor('rare'),
        note: lines.join(' '), stats: [this.t('play.hud.slip.held', { n: charges })],
        canWear: false, canStow: false, canSend: !worn, compare: [], compareLabel: '',
        stone: { recipe, onBelt: this.spellstones.state.slot === recipe },
        tip: {
          rarity: 'rare', typeLine: kicker, rarityWord: '', head: null, affixes: [],
          specials: lines, sockets: [], value: 0, bound: !!item.soulbound, tempered: 0, itemLevel: 0, tag: null,
        },
      };
    }
    const def = definitionFor(item);
    const stats = ITEM_STAT_KEYS.filter(key => (item.stats[key] ?? 0) !== 0).map(key => formatItemMod(key, item.stats[key]!));
    const level = item.upgradeLevel ?? 0;
    // A tool: its power, pace and what it opens, and the rule that it works from the satchel.
    const tool = toolCard(item.definitionId, this.activity.snapshot.progress);
    if (tool) {
      return {
        name: item.name, art: bigSrc(itemArt(item)), mark: monogram(item.name),
        kicker: worn ? this.t('play.hud.book.worn') : rarityLabel(item.rarity),
        tone: lootColor(item.rarity),
        note: this.t('toolStat.fromSatchel'),
        stats: toolCardLines(tool, (key, vars) => this.t(key, vars)),
        canWear: false, canStow: worn, canSend: !worn, compare: [], compareLabel: '',
      };
    }
    // D2's colours (docs/design/runewords.md §2): a runeword gold under its word's name, a socketed normal base grey.
    const shown = itemNameTone(item);
    const wells = socketCountFor(item);
    return {
      name: shown.name,
      art: bigSrc(itemArt(item)),
      mark: monogram(item.name),
      kicker: worn ? this.t('play.hud.book.worn') : shown.word ? `${this.t('sock.card.runeword')} · ${item.name}` : wells && item.rarity === 'common' ? this.t('sock.card.sockets', { n: wells }) : rarityLabel(item.rarity),
      tone: shown.word || (wells && item.rarity === 'common') ? shown.tone : lootColor(item.rarity),
      note: item.lore || def?.lore || this.t(worn ? 'play.hud.slip.wornBy' : 'play.hud.slip.inSatchel'),
      // A D2-style aura the piece carries (its Socket Word or its name; shared/loot/aura-sources.ts).
      stats: [...stats, ...itemAuras(item).map(a => this.t('loot.aura.carries', { aura: this.t('loot.aura.' + a.aura), level: a.level }))],
      tip: this.itemTip(item, level),
      canWear: !worn && EQUIPMENT_SLOTS.some(slot => itemFitsSlot(slot.id, item)),
      ...(worn ? {} : { wearBlocked: this.wearBlockedReason(item) ?? undefined }),
      canStow: worn,
      canSend: !worn,
      ...this.slipCompare(item, worn),
    };
  }
  /** The hover card's parts for a piece of gear: its frame, the stat it is for, the rest, its wells and worth. */
  private itemTip(item: GameItem, tempered: number): ItemTip {
    const def = definitionFor(item);
    const slot = def?.slot ?? item.slot;
    // §3.6: what the piece is (a staff, a sword, a bow…) decides its pool, its headline and who it is for.
    const family = itemAffixFamily(item);
    const where = def && isAffixSlot(def.slot) ? def : isAffixSlot(slot) ? slot : null;
    // An affix item (§3) heads with its family's implicit; older items with the legacy Strike / Ward.
    const affixed = item.itemLevel != null && !!where;
    const headKey: keyof GameItem['stats'] = affixed ? implicitOf(where!) ?? IMPLICIT_BY_SLOT[slot as AffixSlot] : slot === 'weapon' ? 'strikePower' : 'ward';
    const range = (key: keyof GameItem['stats']): string => {
      if (!affixed || !isAffixKey(key)) return '';
      const [lo, hi] = affixRange(key, where!, item.itemLevel!, item.rarity);
      return lo || hi ? `[${lo}–${hi}]` : '';
    };
    // What the piece pays when worn (its runes and a seated Socket Word in, as the worn totals count it), not the bare
    // roll: a Voidmark word's ×2.5 used to sit only in the totals. The roll's range shows only beside an unmoved roll;
    // a grave-good's gift and price have their own block (graveTip).
    const paid = effectiveStats(item, socketStats(item));
    // Strike and Ward are not fight stats: the card says what they do (td-melee weaponSwing; item-upgrade temperFailChance).
    const what = (key: keyof GameItem['stats']) => key === 'strikePower' || key === 'ward' ? ' ' + this.t('play.tip.what.' + key) : '';
    // A stat whose worn total the fight caps says so (td-skills GEAR_CAPS, the 75 resist cap, Gold Find's 150): the C
    // sheet shows the capped total, the card says where it stops.
    const cap = (key: keyof GameItem['stats']) => { const n = WORN_CAP[key]; return n ? ' ' + this.t('play.tip.cap', { n }) : ''; };
    // §3.6 (rpg/item-calling.ts): a line the Keeper's calling cannot use is dimmed; an old roll that counts as its twin says so.
    const voc = this.looks.look.vocation;
    const reads = (key: keyof GameItem['stats']): Pick<TipLine, 'dim' | 'old'> => {
      const use = statUse(key, family, voc);
      if (use === 'unused') return { dim: true };
      const twin = OLD_ROLL_TWIN[key];
      return use === 'old' && twin ? { old: this.t('play.tip.oldRoll', { stat: ITEM_STAT_LABELS[twin] }) } : {};
    };
    const line = (key: keyof GameItem['stats']): TipLine => {
      // A weapon's own damage reads as one line, "+3–7 Damage", its two ranges beside it.
      if (key === 'minDamage' || key === 'maxDamage') {
        const lo = paid.minDamage ?? 0, hi = paid.maxDamage ?? 0;
        const unmoved = lo === item.stats.minDamage && hi === item.stats.maxDamage;
        const r = unmoved && range('minDamage') ? `[${range('minDamage').slice(1, -1)} / ${range('maxDamage').slice(1, -1)}]` : '';
        return { key: 'minDamage', text: '+' + this.t('play.tip.flat', { lo, hi }), range: r, ...reads('minDamage') };
      }
      return { key, text: `${formatStatValue(key, paid[key]!)} ${ITEM_STAT_LABELS[key]}${what(key)}${cap(key)}`, range: paid[key] === item.stats[key] ? range(key) : '', ...reads(key) };
    };
    const held = ITEM_STAT_KEYS.filter(key => (paid[key] ?? 0) !== 0)
      // The flat pair is one line: keep its low end as the line's key.
      .filter(key => key !== 'maxDamage' || !(paid.minDamage ?? 0));
    const headAs: keyof GameItem['stats'] = headKey === 'maxDamage' ? 'minDamage' : headKey;
    const head = held.includes(headAs) ? line(headAs) : null;
    const wells = socketCountFor(item);
    const sockets = Array.from({ length: wells }, (_, i) => item.sockets?.[i] ?? null).map(id => (id ? runeById(id)?.name ?? id : null));
    const affixes = held.filter(key => key !== head?.key).map(line);
    const favoured = family ? FAMILY_FAVOURED[family] : null;
    const calling = favoured ? {
      text: favoured.length ? this.t('play.tip.favoured', { who: favoured.map(v => this.t('look.class.' + v)).join(', ') }) : this.t('play.tip.favouredAll'),
      mine: !favoured.length || favoured.includes(voc),
      unused: [head, ...affixes].some(l => l?.dim),
    } : undefined;
    return {
      rarity: item.rarity,
      typeLine: item.type === 'charm' ? this.t('play.tip.charm') : this.handsLine(item) ?? (slot ? SLOT_BY_ID.get(slot)?.name ?? '' : ''),
      rarityWord: rarityLabel(item.rarity),
      head,
      affixes,
      ...(calling ? { calling } : {}),
      itemLevel: item.itemLevel ?? 0,
      tag: qualityTagOf(item),
      specials: [
        // A two-handed weapon's price and its pay (item-hands.ts TWO_HAND_MULT, read by td-melee weaponSwing).
        ...(isTwoHanded(item) ? [this.t('play.tip.hands.twoNote', { pct: Math.round((TWO_HAND_MULT - 1) * 100) })] : []),
        ...itemAuras(item).map(a => this.t('loot.aura.carries', { aura: this.t('loot.aura.' + a.aura), level: a.level })),
        ...(bossUniqueById(item.definitionId) ? this.relicLines(bossUniqueById(item.definitionId)!) : this.uniqueLines(uniqueById(item.definitionId))),
      ],
      sockets, value: item.soulbound ? 0 : Math.floor(item.sellValue), bound: item.soulbound, tempered,
      reqs: this.reqLines(item),
      set: this.setTip(item),
      ...this.graveTip(item),
    };
  }
  /** A weapon's kind and its hands, for the card ("Two-handed bow", "One-handed crossbow"); null for anything else. */
  private handsLine(item: GameItem): string | null {
    const hands = handsOf(item), base = itemBase(item);
    if (!hands || !base) return null;
    return this.t(hands === 2 ? 'play.tip.hands.two' : 'play.tip.hands.one', { base: this.t('play.tip.base.' + base) });
  }
  /** The card's requirement lines; a level of 1 with no attribute says nothing. */
  private reqLines(item: GameItem): { text: string; met: boolean }[] {
    const req = itemRequirements(item);
    const miss = unmetRequirements(item, this.standing);
    const lines: { text: string; met: boolean }[] = [];
    if (req.level > 1) lines.push({ text: this.t('play.tip.reqLevel', { n: req.level }), met: !miss.level });
    if (req.attr) lines.push({ text: this.t('play.tip.reqAttr', { n: req.attr.n, attr: this.t('play.td.attr.' + req.attr.key) }), met: !miss.attr });
    return lines;
  }
  /** Why this piece cannot go on yet, in one line, or null when it can. */
  private wearBlockedReason(item: GameItem): string | null {
    const miss = unmetRequirements(item, this.standing);
    if (miss.level) return this.t('play.hud.msg.needLevel', { n: miss.level, name: item.name });
    if (miss.attr) return this.t('play.hud.msg.needAttr', { n: miss.attr.n, attr: this.t('play.td.attr.' + miss.attr.key), name: item.name });
    return null;
  }
  /**
   * The slot `wear()` would put this in — the same pick `InventoryService.equip`
   * makes unaimed (a free fitting place first, else the first fitting one), and
   * the weapon slot for the Edge — and the delta against what is there now.
   */
  private slipCompare(item: GameItem, worn: boolean): Pick<BagSlip, 'compare' | 'compareLabel'> {
    if (worn) return { compare: [], compareLabel: '' };
    const equipped = this.inventory.snapshot.equipped;
    const fits = (s: SlotId) => itemFitsSlot(s, item);
    const target: SlotId | undefined = isBasaltEdge(item) ? 'weapon'
      : SLOT_IDS.find(s => fits(s) && !equipped[s]) ?? SLOT_IDS.find(fits);
    if (!target || !fits(target)) return { compare: [], compareLabel: '' };
    const current = equipped[target];
    const there = current && !current.explorerId ? current : undefined;
    const place = SLOT_BY_ID.get(target)?.name ?? target;
    return {
      // As worn (runes, a Socket Word, a grave-good's gift and price): what equipping it really changes.
      compare: compareStats(wornStats(item), there ? wornStats(there) : null, { includeUnchanged: true }),
      compareLabel: there ? this.t('play.hud.slip.against', { name: there.name }) : this.t('play.hud.slip.againstEmpty', { place }),
    };
  }
  /**
   * Every Keeper holds a Worn Pickaxe, Axe and Sickle: a fresh save gets them,
   * and one that lost one (or traded it away: everything is tradable, owner
   * 2026-10-27) gets it back. Held is by definition, wherever it is (worn, in the
   * satchel or the Vault), so a second copy is never minted while one is held; a
   * new one takes the first free id (the traded one's id is tombstoned and would
   * eat it). Skipped when the save is at its record budget (never evicts).
   */
  private starterAsked = 0;
  private ensureStarterTools(): void {
    if (!this.browser) return;
    // Asked at most once a second (pushStats runs on a 200 ms tick), so a write that fails cannot spin.
    const now = Date.now();
    if (now - this.starterAsked < 1000) return;
    this.starterAsked = now;
    for (const family of STARTER_FAMILIES) {
      const def = starterToolId(family);
      if (this.inventory.snapshot.items.some(i => i.definitionId === def) || !this.inventory.canAcceptInstance()) continue;
      const id = nextGrantId(starterInstanceId(family), used => this.inventory.idUsed(used));
      const item = mintEquipment(starterToolId(family), 'common', Math.random, new Date().toISOString(), id);
      if (item) this.inventory.add(item);
    }
  }
  private sync(): void {
    this.engine?.setProgress({ equipped: this.equipped, restored: this.restored });
    this.pushStats();
  }
  /**
   * The Underhearth (Phase 8): what the Keeper carries that the world uses
   * without placing it (a Seam Cart rides rails; a Thornroot Grapple is thrown
   * from the hotbar), and Kael's word on the Banked seal: once The Fracture is
   * claimed, the seal answers to a pick (the Delve save's `underhearth-unsealed`).
   */
  private pushUnderhearth(): void {
    if (!this.engine || !this.browser) return;
    const has = (id: string) => this.inventory.stackOf(id) > 0;
    const gear = `${has(SEAM_CART)}:${has(THORNROOT_GRAPPLE)}:${has(VEIL_LANTERN)}:${has(ROOTSEVER_BILLHOOK)}:${has(DAWN_LENS)}:${has(ORRERY_KEY)}`;
    if (gear !== this.gearKey) {
      this.gearKey = gear;
      this.engine.setGear({ cart: has(SEAM_CART), grapple: has(THORNROOT_GRAPPLE), veil: has(VEIL_LANTERN), shears: has(ROOTSEVER_BILLHOOK), lens: has(DAWN_LENS), key: has(ORRERY_KEY) });
    }
    if (!this.delve.isClaimed(UNSEALED_FLAG) && this.quests.isMissionDone('delve-fracture')) this.delve.claim(UNSEALED_FLAG);
  }
  private gearKey = '';
  /** Hand the engine the loadout's combat numbers when they change. */
  private pushStats(): void {
    if (!this.engine) return;
    this.ensureStarterTools();
    this.pushLoadout();
    this.refreshHotbar();
    // Tools come from the satchel (skills/tools.ts): the starter set, raised by
    // forged ones, which also swing faster. The lantern goes
    // in tiles (toolTiers' unit; the engine multiplies by its 32 px cell), so
    // each ten Delving levels light one more tile.
    const floor = provisionalToolTiers(this.inventory.snapshot);
    const progress = this.activity.snapshot.progress;
    // A tool stored in a Delve chest is not in hand.
    const snapshot = this.inventory.snapshot;
    const crafted = toolTiers({ ...snapshot, items: snapshot.items.filter(item => !isChestHolder(item.explorerId)) }, progress);
    const tools = {
      swing: { pickaxe: crafted.swing.pickaxe, axe: crafted.swing.axe, sickle: crafted.swing.sickle },
      // The wielding skill's level sharpens each tool (skills/tool-level.ts).
      power: { pickaxe: crafted.power.pickaxe, axe: crafted.power.axe, sickle: crafted.power.sickle, staff: crafted.power.staff },
      pickaxe: Math.max(floor.pickaxe ?? 0, crafted.pickaxe),
      axe: Math.max(floor.axe ?? 0, crafted.axe),
      sickle: Math.max(floor.sickle ?? 0, crafted.sickle),
      blade: Math.max(floor.blade ?? 0, crafted.blade),
      staff: Math.max(floor.staff ?? 0, crafted.staff),
    };
    // Levels by discipline: Delve cells and hunting-ground nodes with a
    // `minLevel` clang before the host is asked.
    const levels = {
      mining: miningLevelView(progress.xpByDiscipline.mining ?? 0).level,
      foraging: skillLevel(progress, 'foraging'),
      woodcutting: skillLevel(progress, 'woodcutting'),
      // Delving: the Banked seal holds below Delving 15 (the Underhearth's depth gate).
      exploration: skillLevel(progress, 'delving'),
    };
    const toolKey = `${JSON.stringify(tools)}:${JSON.stringify(levels)}:${crafted.lanternRadius}`;
    if (toolKey !== this.toolKey) {
      this.toolKey = toolKey;
      this.engine.setTools({ ...tools, lanternTiles: crafted.lanternRadius, levels });
      // The pickaxe's pace and power (tier × Mining level) on the canvas, for tests and tools (the HUD says it in words).
      this.canvas?.nativeElement.setAttribute('data-swing-pickaxe', crafted.swing.pickaxe.toFixed(2));
      this.canvas?.nativeElement.setAttribute('data-power-pickaxe', (crafted.pickaxe ? toolPower(crafted.pickaxe) * crafted.power.pickaxe : 0).toFixed(2));
    }
    this.pushFishing();
    this.pushHeldTools(snapshot.items.filter(item => !isChestHolder(item.explorerId)).map(item => item.definitionId), progress);
    this.pushUnderhearth();
    this.pushRules();
    const stats = this.combat;
    const key = `${stats.damage}:${stats.maxHp}`;
    if (key === this.statsKey) return;
    this.statsKey = key;
    this.pushed = stats;
    this.engine.setStats(stats);
  }
  /**
   * Per activity, the tool the Keeper takes in hand (held-tool.ts): the best
   * pickaxe, axe, sickle and rod held, each capped by its skill. The engine
   * shows it while the work lasts; the equipped weapon never leaves its slot.
   */
  private pushHeldTools(definitionIds: readonly (string | undefined)[], progress: DisciplineProgress): void {
    if (!this.engine || !this.browser) return;
    const pieces = heldToolPieces({
      definitionIds,
      levels: {
        mining: skillLevel(progress, 'mining'), woodcutting: skillLevel(progress, 'woodcutting'),
        foraging: skillLevel(progress, 'foraging'), fishing: this.fishing.level(),
      },
      hasRod: id => this.inventory.stackOf(id) > 0,
    });
    const key = heldToolsKey(pieces);
    if (key === this.heldToolsKey) return;
    this.heldToolsKey = key;
    this.engine.setHeldTools(pieces);
  }
  /** The engine took a tool in hand or put it away: a soft swap cue, and the canvas says which (tests). */
  private heldToolSwapped(tool: HeldToolKind | null): void {
    this.canvas?.nativeElement.setAttribute('data-keeper-held', tool ?? '');
    this.sound.sfx('swap');
  }
  /**
   * What the Keeper wears, for the engine to draw: the weapon and off-hand art
   * (the same `itemArt()` the satchel uses) and the highest worn rarity for the
   * aura. Visual only. Sent when it changes (checked on the HUD tick).
   */
  private pushLoadout(): void {
    if (!this.engine) return;
    this.pushKeeper();
    const loadout = this.loadout();
    const key = `${loadout.weapon?.art}:${loadout.weapon?.rarity}|${loadout.offhand?.art}:${loadout.offhand?.rarity}|${loadout.auraRarity}`;
    if (key === this.loadoutKey) return;
    this.loadoutKey = key;
    this.engine.setLoadout(loadout);
  }
  /**
   * The player's pixel Keeper: the look chosen at the Glass of Becoming wearing
   * what is equipped now (every worn slot is a layer). Sent when either changes;
   * the canvas carries both keys for tests. A brand-new Keeper (the tutorial
   * ended in this tab) is offered "Make your Keeper" once; an existing save gets
   * the nudge dot on Places instead.
   */
  private pushKeeper(): void {
    const look = this.looks.look;
    const gear = wornGear(this.inventory.snapshot.equipped);
    const key = `${look.vocation}:${lookKey(look)}#${gearKey(gear)}#${this.topDown ? optIso() ? 'iso' : 'td' : 'side'}`;
    this.keeperName = look.made ? look.name : '';
    this.lookNudge = !look.made && !look.prompted;
    // In the world with a name now: the Hearth joins (or keeps the room told who the Keeper is).
    this.ensureHearth();
    if (key !== this.lookPushKey) {
      this.lookPushKey = key;
      this.engine?.setKeeperLook(look, gear);
      this.paintDollFigure(look, gear);
      const el = this.canvas?.nativeElement;
      el?.setAttribute('data-keeper-look', lookKey(look));
      el?.setAttribute('data-keeper-gear', gearKey(gear));
    }
    // Offered once the arrival has settled (the route's first query emissions close any open place).
    // A brand-new browser is offered it too: since the game-only shell there is no site tutorial in front
    // of the world, so the first arrival here IS the first visit. Recording it (lastStep 0: welcomed by the
    // Glass, no tutorial) keeps the offer to once, made or not.
    this.tickMakerOffer();
  }
  /**
   * Character creation on a first visit (owner, 2026-10-20: "when we first start, create a character"). Checked on the
   * HUD tick too: the top-down arrival is quiet, and the stats push that used to carry this check never fired there.
   */
  private tickMakerOffer(): void {
    if (!this.browser || this.makerOffered) return;
    const look = this.looks.look;
    // A browser with no first-visit record and a Keeper never made is a new character: offer the Glass once (the offer
    // records the visit). Other save keys can be written before the onboarding snapshot, so shouldOnboard() alone misses it.
    const fresh = this.onboarding.finishedHere || this.onboarding.shouldOnboard() || (!look.made && !look.prompted && !this.onboarding.hasRecord());
    if (!look.made && fresh && ++this.makerWait > 8 && !this.panel && !this.storyCard && !this.storyScene && !this.glimTalk) {
      this.makerOffered = true;
      if (!this.onboarding.finishedHere) this.onboarding.finish(0);
      this.openKeeperMaker();
    }
  }

  private paintDollFigure(look: KeeperLook, gear: ReturnType<typeof wornGear>): void {
    if (!this.browser) return;
    try {
      const el = document.createElement('canvas');
      el.width = el.height = 176;
      const v = vocationLook(look.vocation, gear);
      if (this.topDown && optIso()) {
        // Isometric graphics: the HD Keeper (td-hd-keeper.ts), one sheet px a canvas px; the doll's CSS grows it, pixelated.
        el.width = el.height = HD_CROPS.full.h;
        hdStill(new KeeperPainter(look, v.gear, v.garb), el, 'full');
      } else if (this.topDown) {
        // The top-down game's doll is the Keeper the world shows (owner 2026-10-20): the front sprite, class garb and
        // hood, the staff, the worn gear — scaled up whole pixels, never smoothed.
        const painter = new KeeperPainter(look, v.gear, v.garb);
        const sheet = frontSheet(painter, look.vocation === 'warlock');
        // The fine sheet (keeper-front FRONT_K): three device px per fine px fills the doll's 176 (the cell's top margin crops).
        const c = el.getContext('2d')!, k = 3, w = FRONT_W * k, h = FRONT_H * k;
        c.imageSmoothingEnabled = false;
        c.drawImage(sheet, 0, 0, FRONT_W, FRONT_H, Math.round((176 - w) / 2), Math.round((176 - h) / 2), w, h);
        // The worn looks' glow and particles, held still (the doll is a picture).
        c.save(); c.translate(Math.round((176 - w) / 2), Math.round((176 - h) / 2)); c.scale(k, k);
        drawWornFront(c, painter, 'down', 0, 0, 0, 0, true);
        c.restore();
      } else new KeeperPainter(look, v.gear, v.garb).still(el);
      this.dollFigure = el.toDataURL('image/png');
    } catch { /* no 2D canvas: the doll frame stays empty */ }
  }
  /** The menu's "Character select": the play shell saves this Keeper and shows the character list (play/lobby). */
  toCharacterSelect(): void {
    if (!this.browser) return;
    this.engine?.setPaused(true);
    this.lobby.requestSelect();
  }
  /** The Glass of Becoming: "Make your Keeper" as a place (the world pauses). */
  openKeeperMaker(): void {
    if (!this.browser) return;
    this.looks.markPrompted();
    this.lookNudge = false;
    this.showPanel({ kind: 'page', stationId: 'glass', title: this.t('look.title'), kicker: this.t('look.kicker'), own: true });
    this.loadPanel({ load: () => import('../shared/keeper-look/keeper-maker.component').then(m => m.KeeperMakerComponent) }, this.panelInjector, ref => {
      (ref.instance as { done?: { subscribe(fn: (look: KeeperLook) => void): unknown } }).done?.subscribe(() => this.zone.run(() => {
        this.pushKeeper();
        this.closePanel();
        this.message = this.t('look.saved');
      }));
    });
  }
  private loadout(): KeeperLoadout {
    const equipped = this.inventory.snapshot.equipped;
    const worn = (slot: SlotId): GameItem | undefined => {
      const item = equipped[slot];
      return item && !item.explorerId ? item : undefined;
    };
    const held = (item: GameItem | undefined): HeldItem | null => {
      const art = item ? itemWorldArt(item)?.src : undefined;
      return item && art ? { art, rarity: item.rarity } : null;
    };
    let aura: ItemRarity | null = null;
    for (const slot of SLOT_IDS) {
      const item = worn(slot);
      if (item && (!aura || RUNE_TIER_ORDER.indexOf(item.rarity) > RUNE_TIER_ORDER.indexOf(aura))) aura = item.rarity;
    }
    return { weapon: held(worn('weapon')), offhand: held(worn('off-hand')), auraRarity: aura };
  }
  /** The satchel's coin count, in viewport px, for the engine's pickup flights. Null → the engine's default corner. */
  private satchelPoint(): { x: number; y: number } | null {
    const target = this.host.nativeElement.querySelector('.satchel .coin-count') as HTMLElement | null;
    const box = target?.getBoundingClientRect();
    return box && (box.width || box.height) ? { x: box.left + box.width / 2, y: box.top + box.height / 2 } : null;
  }
  // ── Building in the Delve ────────────────────────────────────────────────

  /** A placeable's translated name ("Timber support" / "Puntal de madera"). */
  private placeName(id: string): string {
    const key = `play.place.${id}`;
    const name = this.t(key);
    return name === key ? (materialDisplay(id)?.name ?? id) : name;
  }
  /** A chest refusal in the player's language (its English is the fallback). */
  private chestRefusal(result: { message: string; key?: string; vars?: Record<string, number> }): string {
    if (!result.key) return result.message;
    const text = this.t(result.key, result.vars);
    return text === result.key ? result.message : text;
  }
  /**
   * The engine's line for the objective: a line it keyed (play.delve.*,
   * play.hud.*) is translated, with `item` (a placeable id) turned into
   * `name` / `lname`; anything else is shown as the engine wrote it.
   */
  get engineMessage(): string {
    const key = this.state.messageKey;
    if (!key) return this.state.message;
    const vars: Record<string, string | number> = { ...(this.state.messageVars ?? {}) };
    if (typeof vars['item'] === 'string') {
      const name = this.placeName(vars['item'] as string);
      vars['name'] = name; vars['lname'] = name.toLowerCase();
    }
    // A drop list the engine joined in English ("coins and Cinder Ore"): re-join it here.
    if (typeof vars['items'] === 'string') {
      vars['items'] = (vars['items'] as string).split(' and ').map(part => part === 'coins' ? this.t('play.hud.coins') : part).join(this.t('play.hud.and'));
    }
    // Odette Pryor's board (S8): the two states it names, in the land's words.
    if (key === 'weather.board') for (const k of ['a', 'b']) if (typeof vars[k] === 'string') vars[k] = this.t(`weather.fc.${vars[k]}`);
    const text = this.t(key, vars);
    return text === key ? this.state.message : text;
  }
  /** Rebuild the hotbar when a count changed. Cheap: one stack read per placeable. */
  private refreshHotbar(): void {
    const ids: (PlaceableId | BucketId | HandToolId)[] = [...PLACEABLES.map(def => def.id), ...HOTBAR_EXTRA];
    const counts = ids.map(id => this.inventory.stackOf(id));
    const key = counts.join(',');
    if (key === this.hotbarKey && this.hotbar.length) return;
    this.hotbarKey = key;
    // Keys 1-0 for the fixed ten; past them (the obsidian block, the buckets) only what the satchel holds, on - and =.
    let extra = 0;
    this.hotbar = ids.flatMap((id, i) => i < HOTBAR_FIXED || counts[i] > 0 ? [{
      id, name: this.placeName(id), art: materialDisplay(id)?.art ?? '', count: counts[i],
      key: i < HOTBAR_FIXED ? String((i + 1) % 10) : ['-', '='][extra++] ?? '',
    }] : []);
    // Nothing chosen yet: the first thing the satchel holds.
    if (!this.placing) {
      const first = this.hotbar.find(slot => slot.count > 0);
      if (first) this.choosePlaceable(first.id, true);
    }
  }
  /** The chosen slot, for the hint line. */
  get placingSlot(): HotbarSlot | undefined { return this.hotbar.find(slot => slot.id === this.placing); }
  choosePlaceable(id: PlaceableId | BucketId | HandToolId, quiet = false): void {
    this.placing = id;
    this.engine?.setPlaceable(id);
    if (!quiet) {
      const slot = this.placingSlot;
      this.message = slot ? this.t('play.hotbar.ready', { name: slot.name, n: slot.count }) : '';
    }
  }
  /** Phones: the hotbar's pick slot. A tap on a block digs it again. */
  choosePick(): void {
    this.touchTool = 'pick';
    this.message = this.t('play.hud.pickReady');
  }
  /** The hotbar's Place button: same as B. */
  placeHere(): void { this.engine?.place(); }
  /**
   * The engine is about to place one thing: take it from the satchel first.
   * One consume op keyed by the placement's mutation id, so a replay never
   * takes two. Refused (none left, a failed save) → nothing is placed.
   */
  private placeFromSatchel(event: PlaceEvent): boolean | number {
    if (!this.browser) return false;
    const held = this.inventory.stackOf(event.item);
    if (held < 1) {
      this.message = this.t('play.delve.noneLeft', { lname: this.placeName(event.item).toLowerCase() });
      return false;
    }
    // A rope spools one coil a cell: as many as it needs, or as many as are left.
    const count = Math.max(1, Math.min(held, Math.floor(event.count ?? 1)));
    const result = this.inventory.consumeStacks(event.mutationId, [{ id: event.item, count }]);
    if (!result.ok) {
      this.message = this.t('play.delve.chest.saveFailed');
      return false;
    }
    this.refreshHotbar();
    if (event.item === 'torch' && event.areaId === 'ember-delve') {
      this.bountyEvent({ kind: 'torch', row: Number(event.cellKey.split(',')[1]), token: event.cellKey });
    }
    return event.count !== undefined ? count : true;
  }
  /** A placed thing comes back: one grant keyed by the take's mutation id. */
  private takeToSatchel(event: PlaceEvent): boolean {
    if (!this.browser) return false;
    if (event.item === 'chest' && !this.chests.isEmpty(event.areaId, event.index)) {
      this.message = this.t('play.delve.emptyChestFirst');
      return false;
    }
    if (!this.inventory.grantStack(event.mutationId, event.item, Math.max(1, Math.floor(event.count ?? 1)))) {
      this.message = this.t('play.hud.msg.pickupFailed');
      return false;
    }
    if (event.item === 'chest') this.chests.forget(event.areaId, event.index);
    this.refreshHotbar();
    return true;
  }
  // ── Liquids and fishing ──────────────────────────────────────────────────

  /** A Seam Bucket scoops or pours: one bucket stack becomes the other, in one idempotent swap. */
  private bucketSwap(event: BucketEvent): boolean {
    if (!this.browser) return false;
    if (this.inventory.stackOf(event.from) < 1) { this.message = this.t('play.delve.noneLeft', { lname: this.placeName(event.from).toLowerCase() }); return false; }
    const taken = this.inventory.consumeStacks(event.mutationId, [{ id: event.from, count: 1 }]);
    if (!taken.ok || !this.inventory.grantStack(`${event.mutationId}:to`, event.to, 1)) { this.message = this.t('play.delve.chest.saveFailed'); return false; }
    this.refreshHotbar();
    // Keep the hand on the bucket that is now held.
    if (this.placing === event.from && this.inventory.stackOf(event.from) < 1) this.choosePlaceable(event.to, true);
    return true;
  }
  /**
   * The rod and the wards for the engine, when they change: the best rod held
   * (and what it works as at this Fishing level), the bait and charm bite
   * speed, the Gill Draught's breath and the Ember Elixir worn as a charm.
   */
  private pushFishing(): void {
    if (!this.engine || !this.browser) return;
    const now = Date.now();
    if (now - this.rodAsked > 1000) { this.rodAsked = now; this.fishing.ensureWornRod(); }
    const rod = this.fishing.rod();
    const breath = this.infusions.multiplierOn('breath');
    const elixir = Object.values(this.inventory.snapshot.equipped).some(item => item && !item.explorerId && item.definitionId === 'ember-elixir');
    // The Shade-kit watches the water: a bite comes sooner (the engine caps the speed at 4).
    // The Prism Moth-kit guides the cast (its move, when it is working): it hovers over the bob, a little sooner still.
    const moth = this.browser ? followingPet(this.pets.state) : null;
    const guide = moth && PET_ROLES[moth.id].move === 'guide' && works(PET_ROLES[moth.id].role, this.pets.command) ? PET_ACT.guideBoost : 1;
    const watch = (this.petAbility === 'fish' ? PET_TUNING.biteBoost : 1) * guide;
    const key = `${rod?.tier ?? 0}:${rod?.liquids.join('/') ?? ''}:${rod?.bite.toFixed(3) ?? 0}:${breath}:${elixir}:${watch}`;
    if (key === this.fishKey) return;
    this.fishKey = key;
    this.engine.setFishing({ tier: rod?.tier ?? 0, liquids: rod?.liquids ?? [], bite: (rod?.bite ?? 1) * watch });
    this.engine.setWards({ breath, lavaWard: elixir ? 10 : 0 });
  }
  /** The prompt's label: the place (water / lava) or the line's state; the button beside it holds the verb, or null when nothing fishing-related is in reach. */
  get fishPrompt(): string | null {
    const fishing = this.state.fishing;
    if (this.reel) return null;
    if (fishing) return this.t(fishing.phase === 'bite' ? 'play.fish.ui.biteCall' : 'play.fish.ui.waiting');
    if (this.state.canFish) return this.t(this.state.canFish === 'lava' ? 'play.fish.ui.lava' : 'play.fish.ui.water');
    return null;
  }
  /** The rod and bait the next cast uses, for the prompt's tooltip and tests. */
  get fishInfo(): string {
    const rod = this.fishing.rod();
    const bait = this.fishing.bait();
    const rodLine = !rod ? '' : rod.name === rod.works ? this.t('play.fish.ui.rod', { name: rod.name }) : this.t('play.fish.ui.rodWorks', { name: rod.name, works: rod.works });
    const baitLine = bait ? this.t('play.fish.ui.bait', { name: materialDisplay(bait)?.name ?? bait }) : this.t('play.fish.ui.noBait');
    return `${rodLine} · ${baitLine} · ${this.t('play.fish.ui.hold')}`;
  }
  /** The prompt's button: a press casts or hooks (E); holding it keeps fishing on its own (auto). */
  fishPress(event: PointerEvent, down: boolean): void {
    if (down && event.button !== 0 && event.pointerType === 'mouse') return;
    event.preventDefault();
    this.engine?.setUseHeld(down);
    if (down) this.engine?.interact();
  }
  /**
   * A fish is hooked. Night, Glowcap bait, the Mere and the Archivist's second
   * page raise the Drowned Lamp instead. Auto-fish (Use held) lands at the Off
   * grade at once; otherwise the Line Tension reel decides the grade.
   */
  private fishHooked(event: FishEvent): void {
    // Nothing is fished from ink (no rod works it; the engine never casts into it).
    if (!this.browser || !this.engine || event.liquid === 'ink') return;
    const npc = this.store.read('eclipse-npc') as { claimed?: unknown } | null;
    const pageClaimed = Array.isArray(npc?.claimed) && npc!.claimed.includes('fish-drowned-lamp-2');
    if (this.fishing.lampAnswers({ biome: event.biome, liquid: event.liquid, pageClaimed, fallen: this.delve.isClaimed(DROWNED_LAMP_FLAG) })) {
      this.engine.landFish();
      this.engine.summon('drowned-lamp', (event.col + .5) * 32);
      return;
    }
    const pending = this.fishing.hooked({ castId: event.castId, biome: event.biome, liquid: event.liquid });
    this.hookedAt.set(event.castId, { liquid: event.liquid, col: event.col, row: event.row });
    if (event.auto) { this.landCatch(pending, 'off', reelDuration(pending.rarity) + .6); return; }
    const lodgeReel = this.inventory.stackOf('lodge-reel') > 0 ? .1 : 0;
    let seed = 0;
    for (const ch of event.castId) seed = (Math.imul(seed, 31) + ch.charCodeAt(0)) >>> 0;
    this.reel = { pending, seed, widen: fishingPerks(this.fishing.level()).window + lodgeReel, biome: event.biome, liquid: event.liquid, auto: false };
  }
  /** The reel ended: land the catch at its grade. */
  reelDone(result: { grade: 'perfect' | 'good' | 'off' }): void {
    const reel = this.reel;
    this.reel = null;
    if (!reel) return;
    // A played reel ends the line; holding Use to reel must not start auto-fishing.
    this.engine?.setUseHeld(false);
    this.landCatch(reel.pending, result.grade);
  }
  private landCatch(pending: PendingCatch, grade: 'perfect' | 'good' | 'off', recastIn?: number): void {
    const landed = this.fishing.land(pending, grade);
    // The fish arcs out of the water into the Keeper, "+1 Blindfin" rising where it lands (engine), then the Satchel pulses.
    this.engine?.landFish(recastIn, landed ? `+${landed.qty} ${landed.name}` : undefined);
    const hooked = this.hookedAt.get(pending.castId);
    this.hookedAt.delete(pending.castId);
    if (!landed) { this.message = this.t('play.fish.ui.saveFailed'); return; }
    if (hooked) this.bountyEvent({ kind: 'catch', liquid: hooked.liquid, col: hooked.col, row: hooked.row, token: pending.castId });
    this.toastLoot(this.t('play.fish.ui.landed', { name: landed.name, n: landed.qty, xp: landed.xp }), this.art(landed.id) || undefined);
    this.message = landed.first ? `${this.t('play.fish.ui.grade.' + grade)} ${this.t('play.fish.ui.first')}` : this.t('play.fish.ui.grade.' + grade);
    this.canvas?.nativeElement.setAttribute('data-last-catch', landed.id);
    this.refreshHotbar();
  }
  /** The satchel's Open on a crate: its contents into the satchel, free. */
  openCrate(): void {
    const pick = this.pick;
    if (pick?.kind !== 'stack' || !CRATE_IDS.includes(pick.ref)) return;
    this.openCrateOf(pick.ref);
    if (this.inventory.stackOf(pick.ref) < 1) this.pick = null;
  }
  /** Open one crate of a kind (the card's Open, or its hotkey). */
  private openCrateOf(key: string): void {
    if (!CRATE_IDS.includes(key)) return;
    const got = this.fishing.openCrate(key);
    if (!got) { this.message = this.t('play.delve.chest.saveFailed'); return; }
    // A Seam Crate is where the Ember Newt lays its egg (pets.model.ts).
    if (key === 'seam-crate') { this.pets.count('crate:seam-crate'); this.petsAt = 0; this.tickPets(); }
    const items = got.map(row => `${row.qty} ${materialDisplay(row.id)?.name ?? row.id}`).join(', ');
    this.message = this.t('play.fish.ui.opened', { items });
    this.toastLoot(items);
  }
  /** The picked stack is a crate (the slip shows Open). */
  get pickIsCrate(): boolean { return this.pick?.kind === 'stack' && CRATE_IDS.includes(this.pick.ref); }

  // ── The gathering skills (shared/gathering) and Weather v1 (shared/weather) ──

  /** A step of a gathering loop: the service books it; a cast in the rain gets Old Netter Pell's word. */
  private gathered(e: GatherEvent): GatherAnswer {
    const a = this.gathering.answer(e);
    if (a.ok && e.kind === 'fish' && e.phase === 'start' && isWet(e.weather)) a.text = this.t('gather.fish.start.rain');
    if (a.ok && a.got) { this.pulseSatchel(); this.sound.sfx('pickup'); }
    return a;
  }
  /**
   * S8, the sky and the night: Glim calls the first strike's tell; the self-lit kiln is lit with a tinderbox; a night's
   * reward already booked (its drop's stack op) is never laid twice.
   */
  private skySaw(e: { kind: 'tell' } | { kind: 'struck'; n: number } | { kind: 'kiln' } | { kind: 'claimed'; id: string } | { kind: 'board'; a: string; b: string }): string | boolean | null {
    if (e.kind === 'board') {
      this.boardCard = { line: this.t('weather.board.line', { a: this.t(`weather.fc.${e.a}`), b: this.t(`weather.fc.${e.b}`) }) };
      clearTimeout(this.boardTimer);
      this.boardTimer = setTimeout(() => this.zone.run(() => { this.boardCard = null; }), 12000);
      return null;
    }
    if (e.kind === 'tell') {
      if (!this.strikeSaid && this.glimVoice.met) { this.strikeSaid = true; this.glimVoice.bond({ id: 'weather-first-strike', key: 'weather.glim.strike' }); }
      return null;
    }
    if (e.kind === 'kiln') return this.inventory.stackOf(TINDERBOX_ID) > 0 ? null : this.t('nightev.kiln.needTinderbox');
    if (e.kind === 'claimed') return this.inventory.hasStackOp(`seamworks-loot:${e.id}`);
    return null;
  }
  /** Eat the picked meal: one is taken, and the Keeper mends its life over twelve seconds. */
  eatPicked(): void {
    const pick = this.pick;
    if (pick?.kind !== 'stack') return;
    this.eatStack(pick.ref);
    if (this.inventory.stackOf(pick.ref) < 1) this.pick = null;
  }
  /** Eat one of a meal (the card's Eat, or its hotkey): it mends its life over twelve seconds. */
  private eatStack(key: string): void {
    const meal = this.gathering.eat(key, `eat:${Date.now().toString(36)}:${Math.floor(Math.random() * 1e6).toString(36)}`);
    if (!meal) { this.message = this.t('gather.eat.none'); return; }
    (this.engine as unknown as { eat?: (heal: number, buff?: MealDef['buff']) => void } | undefined)?.eat?.(meal.heal, meal.buff);
    this.mealBuffs.start(meal.buff);
    this.message = this.t(meal.buff ? `gather.eat.buff.${meal.buff.kind}` : 'gather.eat.ate', { name: materialDisplay(meal.id)?.name ?? meal.name, heal: meal.heal, pct: meal.buff?.pct ?? 0, min: (meal.buff?.secs ?? 0) / 60 });
    this.sound.sfx('equip');
  }
  /** Light the picked log at the Keeper's feet (a tinderbox, the Firemaking level): the engine strikes the light. */
  lightPicked(): void {
    const pick = this.pick;
    if (pick?.kind !== 'stack') return;
    if (!this.lightStack(pick.ref)) return;
    this.pick = null;
    this.closeBag();
  }
  /** Light a log at the Keeper's feet (the card's Light, or its hotkey). True: the strike began. */
  private lightStack(key: string): boolean {
    const why = this.gathering.lightRefusal(key);
    if (why) { this.message = why; return false; }
    const r = (this.engine as unknown as { lightFire?: (log: string) => 'water' | 'busy' | null } | undefined)?.lightFire?.(key);
    if (r) { this.message = this.t(`gather.fire.${r}`); return false; }
    this.message = this.t('gather.fire.striking');
    return true;
  }
  /** Cook at the fire (or the lit hearth) in reach. */
  cookPicked(): void {
    if (!this.cookHere()) return;
    this.pick = null;
    this.closeBag();
  }
  /** Cook the best fish held at the fire in reach (the card's Cook, or a raw fish's hotkey). True: cooking began. */
  private cookHere(): boolean {
    const r = (this.engine as unknown as { startCooking?: () => 'nofire' | null } | undefined)?.startCooking?.();
    if (r) { this.message = this.t('gather.cook.nofire'); return false; }
    return true;
  }
  /** The weather's clock: the room's while it has spoken lately (it owns the roll), else this device's world clock. */
  private tickWeather(ms: number): void {
    const eng = this.engine as unknown as { setWeatherClock?: (i: { ms: number; rolls?: { window: number; lands: Record<string, number> } | null }) => void; weatherView?: () => WeatherNow; setWeatherShow?: (s: WeatherShow) => void } | undefined;
    if (!eng?.setWeatherClock) return;
    const room = this.roomWeather && Date.now() - this.roomWeather.at < 7 * 60_000 ? this.roomWeather : null;
    eng.setWeatherClock({ ms: room ? room.now + (Date.now() - room.at) : ms, rolls: room ? { window: room.window, lands: room.lands } : null });
    eng.setWeatherShow?.(this.weatherShow);
    const w = eng.weatherView?.() ?? null;
    this.weatherNow = w;
    // Glim's first rain (world-acts §3.6): once a session.
    if (w && isWet(w.state) && w.level > .5 && !this.rainSaid && this.glimVoice.met) { this.rainSaid = true; this.glimVoice.bond({ id: 'weather-first-rain', key: 'weather.glim.rain' }); }
  }
  /** Menu → Settings → Weather (a device preference, like Environment detail; reduced motion reads as soft). */
  get weatherShow(): WeatherShow {
    let v: string | null = null;
    try { v = localStorage.getItem(WEATHER_SHOW_KEY); } catch { /* private mode */ }
    const show = (WEATHER_SHOWS as readonly string[]).includes(v ?? '') ? v as WeatherShow : 'full';
    const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    return reduced && show === 'full' ? 'soft' : show;
  }
  get weatherLabel(): string { return this.weatherNow ? this.t('weather.pip', { state: this.t(`weather.state.${this.weatherNow.state}`) }) : ''; }
  /** The satchel card of a gathered thing: what it is, where it is found, what it is for, its lore, and its one action. */
  /** The Atlas's title: a land's own short one when it has one (it fits one line at 360 px), else the shared form. */
  atlasTitle(land: string): string {
    const own = `atlas.title.${land}`, v = this.t(own);
    return v && v !== own ? v : this.t('atlas.title', { land: this.t('atlas.land.' + land) });
  }
  /** What a section seam in reach is (td-sections; `seam:<id>`): a ford or a boardwalk across the water is crossed. */
  private seamKind(nearby: string): string | undefined {
    const id = nearby.slice(5);
    for (const def of Object.values(CONTINENTS)) { const sm = def.seams?.find(x => x.id === id); if (sm) return sm.kind; }
    return undefined;
  }
  private gatherSlip(key: string, name: string, art: string, qty: number): BagSlip | null {
    const log = logById(key), fish = worldFishById(key), meal = mealById(key), burnt = key === BURNT_FISH_ID, tinder = key === TINDERBOX_ID, scrap = key === SCRAP_ID, seed = key === COPY_SEED_ID, rubbing = key === KEYHOLE_RUBBING_ID;
    if (!log && !fish && !meal && !burnt && !tinder && !scrap && !seed && !rubbing) return null;
    const nm = (id: string) => materialDisplay(id)?.name ?? id;
    let kicker: string, found: string, use: string;
    if (log) { kicker = this.t('gather.card.log'); found = log.found ? this.t(`gather.found.${log.id}`) : log.id === 'rootglass-bough' ? this.t('gather.found.bough', { n: log.cut }) : this.t('gather.found.log', { land: this.t(`land.${log.land}`), n: log.cut }); use = this.t('gather.use.log', { n: log.burn }); }
    else if (fish) {
      const m = mealOfRaw(key);
      kicker = this.t('gather.card.fish');
      found = this.t('gather.found.fish', { waters: fish.waters.map(w => this.t(`gather.water.${w}`)).join(', '), n: fish.level, when: fish.when ? this.t(`gather.when.${fish.when}`) : '' });
      use = this.t('gather.use.fish', { meal: m ? nm(m.id) : '', n: m?.level ?? 1 });
    } else if (meal) {
      kicker = this.t('gather.card.meal');
      found = meal.found ? this.t(`gather.found.${meal.id}`) : this.t('gather.found.meal', { n: meal.level, raw: nm(meal.raw) });
      use = this.t('gather.use.meal', { heal: meal.heal }) + (meal.buff ? ` ${this.t(`gather.use.buff.${meal.buff.kind}`, { pct: meal.buff.pct, min: meal.buff.secs / 60 })}` : '');
    }
    else if (scrap) { kicker = this.t('gather.card.scrap'); found = this.t('gather.found.margin-note-scrap'); use = this.t('gather.use.margin-note-scrap'); }
    else if (seed) { kicker = this.t('gather.card.seed'); found = this.t('gather.found.copy-seed'); use = this.t('gather.use.copy-seed'); }
    else if (rubbing) { kicker = this.t('gather.card.rubbing'); found = this.t('gather.found.keyhole-rubbing'); use = this.t('gather.use.keyhole-rubbing'); }
    else if (burnt) { kicker = this.t('gather.card.burnt'); found = this.t('gather.found.burnt'); use = this.t('gather.use.burnt'); }
    else { kicker = this.t('gather.card.tinder'); found = this.t('gather.found.tinder'); use = this.t('gather.use.tinder'); }
    const lore = this.t(`gather.lore.${key}`);
    return {
      name, art, mark: monogram(name), kicker, note: `${use} ${lore}`,
      stats: [this.t('play.hud.slip.held', { n: qty })],
      canWear: false, canStow: false, compare: [], compareLabel: '',
      canEat: !!meal && this.topDown, canLight: !!log && this.topDown, canCook: !!fish && !!mealOfRaw(key) && this.topDown,
      tip: {
        rarity: 'material', typeLine: kicker, rarityWord: '', head: null, affixes: [],
        specials: [found, use, lore],
        sockets: [], value: 0, bound: false, tempered: 0, itemLevel: 0, tag: null,
      },
    };
  }

  /** E beside (or a tap on) a placed chest or camp. */
  private useCell(event: UseEvent): void {
    if (!this.browser) return;
    if (event.kind === 'chest') {
      this.showPanel({ kind: 'chest', stationId: 'chest', title: this.t('play.place.chest'), kicker: this.t('play.delve.yourDelve'), chest: { areaId: event.areaId, index: event.index }, own: true });
      this.refreshChest(this.t('play.delve.chest.intro'));
    } else if (event.kind === 'anchor') {
      this.openAnchors();
    } else if (event.kind === 'gate') {
      this.useGate(event);
    } else if (event.kind === 'brazier') {
      this.lightBrazier(event);
    } else if (event.kind === 'furnace') {
      this.wakeFurnace(event.col ?? 68);
    } else if (event.kind === 'camp') {
      // The Crafting Bench, opened on "Ready now": what you can make here with what you carry.
      const entry = PANEL_REGISTRY.crafting;
      this.showPanel({ kind: 'page', stationId: 'camp', title: this.t('play.delve.camp.title'), kicker: this.t('play.delve.camp.kicker'), own: true });
      this.loadPanel(entry, this.campInjector);
    }
  }
  // ── The Rift Gates (rift-gates.model.ts): attune, step through, step back; the Gloam Warden's braziers ──

  /**
   * E at a Rift Gate. On the realm side it is the way back out. In the Ember
   * Delve: a settling gate says so; an open one asks for its Delving level and
   * (once) its Realm Sigil, which it keeps; then the Keeper steps through.
   */
  private useGate(event: UseEvent): void {
    if (!this.engine || event.col === undefined || event.row === undefined) return;
    if (this.engine.realm) { if (!this.engine.leaveRealm()) this.message = this.t('play.rift.backFailed'); return; }
    const realm = realmOfGateNode(event.node ?? '');
    if (!realm) return;
    const gate = RIFT_GATES[realm];
    const check = attuneCheck(realm, {
      delving: skillLevel(this.activity.snapshot.progress, 'delving'),
      sigils: this.inventory.stackOf(gate.sigil),
      attuned: this.delve.isClaimed(attunedFlag(realm)),
    });
    const name = this.t(`play.rift.realm.${realm}`);
    if (!check.ok) {
      this.message = check.why === 'settling' ? this.t('play.rift.settling', { realm: name })
        : check.why === 'delving' ? this.t('play.rift.needDelving', { n: check.need })
        : this.t('play.rift.needSigil', { sigil: materialDisplay(check.sigil)?.name ?? check.sigil });
      return;
    }
    if (check.attune) {
      // The sigil is spent once, keyed by the realm: a replay never takes a second.
      if (!this.inventory.consumeStacks(`rift-attune:${realm}`, [{ id: gate.sigil, count: 1 }]).ok) { this.message = this.t('play.delve.chest.saveFailed'); return; }
      this.delve.claim(attunedFlag(realm));
      this.toastLoot(this.t('play.rift.attuned'));
    }
    const first = !this.delve.isClaimed(enteredFlag(realm));
    if (!gate.area || !this.engine.enterRealm(gate.area, { col: event.col, row: event.row })) { this.message = this.t('play.rift.enterFailed'); return; }
    this.sound.sfx('portal');
    if (first) {
      const result = this.skillActions.act({ mutationId: `rift-enter:${realm}`, skill: 'delving', xp: GATE_ENTER_XP, locationId: this.delveLocation(gate.area) });
      if (result.ok && !result.replayed) this.toastLoot(this.t('play.rift.firstStep', { n: GATE_ENTER_XP }));
    }
  }
  /** E at an unlit gloam brazier: one torch from the satchel lights it. */
  private lightBrazier(event: UseEvent): void {
    if (!this.engine || event.col === undefined || event.row === undefined) return;
    if (this.inventory.stackOf('torch') < 1) { this.message = this.t('play.rift.brazier.noTorch'); return; }
    if (!this.engine.lightBrazier(event.col, event.row)) return;
    this.braziersLit++;
    this.inventory.consumeStacks(`rift-brazier:${event.areaId}:${event.cellKey}:${Date.now()}:${this.braziersLit}`, [{ id: 'torch', count: 1 }]);
    this.refreshHotbar();
  }
  private braziersLit = 0;
  /**
   * Once a second in the Delve: a Rift Gate in sight. The first sighting of
   * each realm's gate is a moment: Glim says what it is (open or settling) and
   * it pays a little Delving XP, once.
   */
  private tickGates(): void {
    const near = this.engine?.gateNear(14) ?? null;
    this.canvas?.nativeElement.setAttribute('data-gate', near ? `${near.realm}:${near.col},${near.row}` : '');
    if (!near || this.delve.isClaimed(seenFlag(near.realm))) return;
    if (!this.delve.claim(seenFlag(near.realm))) return;
    const gate = RIFT_GATES[near.realm];
    this.message = this.t(gate.open ? 'play.rift.glim.seenOpen' : 'play.rift.glim.seenSettling', { realm: this.t(`play.rift.realm.${near.realm}`) });
    const result = this.skillActions.act({ mutationId: `rift-seen:${near.realm}`, skill: 'delving', xp: GATE_SEEN_XP, locationId: EMBER_DELVE_LOCATION });
    if (result.ok && !result.replayed) this.toastLoot(this.t('play.rift.seenXp', { n: GATE_SEEN_XP }));
  }
  /** Where a Delve action is filed: the Ember Delve, or the realm Delve it happened in. */
  private delveLocation(areaId: string | undefined): string {
    return areaId && realmOfArea(areaId) ? `${this.town.id}/${areaId}` : EMBER_DELVE_LOCATION;
  }

  // ── The Underhearth: Rift Anchor travel, the Banked Furnace's hearth ──

  /** The Rift Anchor travel sheet, while open. */
  anchorSheet: AnchorRow[] | null = null;
  /** Whether this town's Delve holds any anchor (the shaft offers "Descend to an anchor"). */
  anchorsReady = false;
  /** The anchors of this town's Delve as travel rows (and the Seamworks, from below). */
  private anchorRows(): AnchorRow[] {
    // In a realm Delve its own anchors, and the way back out is the gate you came in by.
    const inRealm = !!this.engine?.realm;
    const realm = this.engine?.realm;
    const spec = (realm === 'verdant' ? VERDANT_DELVE : realm === 'luminous' ? LUMINOUS_DELVE : realm === 'celestial' ? CELESTIAL_DELVE : inRealm ? UMBRAL_DELVE : EMBER_DELVE).terrain;
    const biomes = [...(spec?.biomes ?? []), ...(spec?.depth?.biomes ?? [])];
    const rows: AnchorRow[] = (this.engine?.delveAnchors() ?? []).map((a, n) => ({
      key: `${a.col},${a.row}`, col: a.col, row: a.row,
      label: this.t('play.uh.travel.row', { n: n + 1, place: biomes.find(b => a.row < b.to)?.name ?? '', depth: a.row }),
    }));
    if (this.state.delve) rows.push({ key: 'home', col: 0, row: 0, label: this.t(inRealm ? 'play.rift.travel.back' : 'play.uh.travel.home'), home: true });
    return rows;
  }
  /** Open the travel sheet (E at an anchor, or the shaft's button). */
  /** Any menu up over the world (the Slate has its own veil): the soft dim behind it, and what a tap on the dim closes. */
  get menuOpen(): boolean { return !!this.taskTalk || !!this.harbourBoard || !!this.atlas || this.bagOpen || this.placesOpen || this.gameMenuOpen || this.bestiaryOpen || this.soundOpen || this.controlsOpen || this.feedbackOpen || this.friendsOpen || this.petsOpen || (!!this.panel && this.panel.kind !== 'slate') || !!this.anchorSheet; }
  /** A tap on the dim around a menu puts the top one away (Escape does the same through each menu's own handler). */
  dismissMenu(): void {
    if (this.harbourBoard) this.closeHarbour();
    else if (this.atlas) this.closeAtlas();
    else if (this.taskTalk) this.closeTalk();
    else if (this.petsOpen) this.closePets();
    else if (this.bestiaryOpen) this.closeBestiary();
    else if (this.gameMenuOpen) this.gameMenuOpen = false;
    else if (this.feedbackOpen) this.feedbackOpen = false;
    else if (this.controlsOpen) this.controlsOpen = false;
    else if (this.soundOpen) this.soundOpen = false;
    else if (this.friendsOpen) this.closeFriends();
    else if (this.anchorSheet) this.closeAnchors();
    else if (this.panel) this.closePanel();
    else if (this.placesOpen) this.placesOpen = false;
    else if (this.bagOpen) this.toggleBag();
  }
  openAnchors(): void {
    if (!this.engine) return;
    this.anchorSheet = this.anchorRows();
    this.engine.setPaused(true);
  }
  closeAnchors(): void {
    this.anchorSheet = null;
    this.engine?.setPaused(false);
    this.focusWorld();
  }
  /** Step through to an anchor (or climb home to the Seamworks Waystone). */
  travelAnchor(row: AnchorRow): void {
    if (!this.engine) return;
    this.anchorSheet = null;
    this.engine.setPaused(false);
    if (row.home && this.engine.realm) { if (!this.engine.leaveRealm()) this.message = this.t('play.rift.backFailed'); }
    else if (row.home) this.engine.returnToCamp();
    else if (!this.engine.travelToAnchor(row.col, row.row)) this.message = this.t('play.uh.travel.failed');
    this.focusWorld();
  }
  /**
   * The Banked Furnace's hearth: the Four Hammer-Marks wake it. After its first
   * fall it banks itself for a day (once-a-day rekindling: nothing to farm).
   */
  private wakeFurnace(col: number): void {
    if (!this.engine) return;
    if (this.inventory.stackOf(FOUR_HAMMER_MARKS) < 1) { this.message = this.t('play.uh.furnace.needMarks'); return; }
    if (this.delve.isClaimed(FURNACE_FLAG) && this.delve.isClaimed(furnaceDayFlag(Date.now()))) { this.message = this.t('play.uh.furnace.restDay'); return; }
    if (!this.engine.summon('banked-furnace', (col + .5) * 32)) this.message = this.t('play.uh.furnace.already');
  }
  /** "Descend to your camp" at the Delve shaft. */
  descendToCamp(): void {
    if (!this.engine?.descendToCamp()) this.campReady = !!this.engine?.hasDelveCamp();
    else this.campReady = false;
  }
  /** Rebuild the open chest's two lists. */
  private refreshChest(note: string): void {
    const at = this.panel?.chest;
    if (!at) { this.chestView = null; return; }
    const place = this.inventory.snapshot.stackPlace;
    const satchel = this.inventory.snapshot.stacks
      .filter(stack => stack.quantity > 0 && place[stack.stackKey] === 'satchel')
      .map(stack => {
        const display = materialDisplay(stack.stackKey);
        return { stackKey: stack.stackKey, name: display?.name ?? stack.stackKey, art: display?.art ?? '', qty: stack.quantity };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
    const gear = this.chests.gear(at.areaId, at.index);
    this.chestView = {
      rows: this.chests.contents(at.areaId, at.index), satchel, slots: this.chests.slots,
      gear, bagGear: this.chests.bagGear(), gearSlots: this.chests.gearSlots,
      gearUsed: gear.reduce((sum, row) => sum + row.qty, 0), note,
    };
  }
  chestPut(row: ChestRow): void {
    const at = this.panel?.chest;
    if (!at) return;
    const result = this.chests.put(at.areaId, at.index, row.stackKey);
    this.refreshChest(result.ok ? this.t('play.delve.chest.putQty', { n: result.qty, name: row.name }) : this.chestRefusal(result));
    this.refreshHotbar();
  }
  chestTake(row: ChestRow): void {
    const at = this.panel?.chest;
    if (!at) return;
    const result = this.chests.take(at.areaId, at.index, row.stackKey);
    this.refreshChest(result.ok ? this.t('play.delve.chest.takeQty', { n: result.qty, name: row.name }) : this.chestRefusal(result));
    this.refreshHotbar();
  }
  /** Put a row in: every piece of a ×N group, until the chest refuses (then says why). */
  chestPutGear(row: ChestGearRow): void {
    this.chestMoveGear(row, (at, id) => this.chests.putGear(at.areaId, at.index, id), 'play.delve.chest.putGear', 'play.delve.chest.putGearN');
  }
  chestTakeGear(row: ChestGearRow): void {
    this.chestMoveGear(row, (at, id) => this.chests.takeGear(at.areaId, at.index, id), 'play.delve.chest.takeGear', 'play.delve.chest.takeGearN');
  }
  private chestMoveGear(
    row: ChestGearRow,
    move: (at: { areaId: string; index: number }, id: string) => ChestMove,
    one: string,
    many: string,
  ): void {
    const at = this.panel?.chest;
    if (!at) return;
    let moved = 0;
    let refused = '';
    for (const id of row.ids) {
      const result = move(at, id);
      if (!result.ok) { refused = this.chestRefusal(result); break; }
      moved++;
    }
    const done = moved === 1 ? this.t(one, { name: row.name }) : moved > 1 ? this.t(many, { n: moved, name: row.name }) : '';
    this.refreshChest([done, refused].filter(Boolean).join(' '));
  }
  /** Chests whose Delve changed under them (a version bump, a merged seed) hand their contents back. */
  private refundOrphanChests(): void {
    if (!this.browser) return;
    const refunded = this.chests.refundOrphans((areaId, index) => this.engine?.nodeIdAt(areaId, index) ?? null);
    if (refunded) this.message = this.t('play.delve.chest.refunded', { n: refunded });
  }
  /** The hotbar's Take back button: same as X. */
  takeBack(): void { this.engine?.takeBack(); }
  /** A break dropped a block: into the satchel, or the Vault when the satchel is full (routed$ says so). Never refuses the dig. */
  private grantBlock(event: WorldActionEvent): void {
    if (!event.block) return;
    const name = materialDisplay(event.block)?.name ?? event.block;
    if (this.inventory.grantStack(`${event.mutationId}:block`, event.block, 1)) {
      this.gotItem(1, name);
      this.refreshHotbar();
    } else this.message = this.t('play.hud.msg.pickupFailed');
  }

  /**
   * A delve tool is about to break a paying cell. Mining rock goes through
   * resolveMine (same gate, cooldown and idempotency as the ore station), but
   * only the reward is rate-limited: during the seam's recovery the cell still
   * breaks and pays nothing (delve-reward.ts). Other yields are granted
   * idempotently by the engine's per-cell mutation id.
   */
  private worldAction(event: WorldActionEvent): boolean | typeof WORLD_ACTION_UNPAID {
    if (!this.browser) return false;
    // An Ember Grub in dug dirt (fishing bait, spec §5.2): the block and the grub, no XP, no seam.
    if (event.materialId === 'ember-grub' && !event.xp) {
      this.grantBlock(event);
      if (this.inventory.grantStack(`${event.mutationId}:grub`, 'ember-grub', event.qty ?? 1)) this.gotItem(1, materialDisplay('ember-grub')?.name ?? 'Ember Grub', 'ember-grub');
      return true;
    }
    // Plain dirt and placed blocks pay only the block.
    if (!event.xp && !(event.materialId && event.qty)) { this.grantBlock(event); return true; }
    // The seam's own ores (and plain rock) go through the Seamworks seam's gate. Any other ore (the
    // Underhearth's emberheart and pyrite, the Ink Deeps' inkstone and nightglass) pays itself below:
    // resolveMine only knows MINING_TIERS and would book it as Cinder Ore.
    const seamOre = !event.materialId || !!miningTierFor(event.materialId);
    if (event.kind === 'mine' && event.discipline === 'mining' && !event.site && seamOre) {
      const now = Date.now();
      const settled = settleDelveMine({
        // The selected Current Work's breath, read before switching to it; with
        // another discipline selected the gateway answers "recovering" itself.
        recoveryRemainingMs: at => this.activity.snapshot.currentWork?.disciplineId === 'mining' ? this.activity.recoveryRemainingMs(at) : 0,
        resolve: (mutationId, at) => this.activity.selectCurrentWork('mining', BASALT_SEAMWORKS_ID, at)
          ? this.activity.resolveMine({ mutationId, locationId: BASALT_SEAMWORKS_ID, oreId: event.materialId, now: at })
          : { ok: false, code: 'not-selected' },
      }, event.mutationId, now);
      this.now = now;
      if (settled.outcome === 'resting') {
        // Dug, unpaid. The block still drops: it is the rock itself, not a reward.
        if (restCueDue(this.restCueAt, now)) { this.restCueAt = now; this.toastLoot(this.t('play.delve.restingXp')); }
        this.grantBlock(event);
        return WORLD_ACTION_UNPAID;
      }
      if (settled.outcome === 'refused') {
        this.message = this.t(settled.code === 'not-selected' ? 'play.hud.msg.miningNotSaved' : settled.code === 'capacity' ? 'play.hud.msg.bagFull' : settled.code === 'tier-locked' ? 'play.hud.msg.tierLocked' : 'play.hud.msg.strikeNotSaved');
        return false;
      }
      if (event.materialId) this.gotItem(1, materialDisplay(event.materialId)?.name ?? event.materialId, event.materialId);
      this.grantBlock(event);
      return true;
    }
    // Everything else trains the skill the node belongs to (rock → Mining,
    // roots → Foraging, trunks → Woodcutting, walls and caches → Delving):
    // one idempotent gateway write grants the item and the XP together and
    // plays that skill's level-up moment.
    const skill = skillForDiscipline(event.discipline);
    if (!skill) { this.grantBlock(event); return true; }
    // A once-per-player find already paid (its diff was lost, or a second device
    // still showed it): the rock breaks, nothing is paid twice.
    const once = event.materialId && ONCE_PER_PLAYER.has(event.materialId) ? event.materialId : null;
    if (once && this.delve.isClaimed(once) && (this.inventory.stackOf(once) > 0 || this.quests.isMissionDone(ONCE_PER_PLAYER.get(once) ?? ''))) {
      this.message = this.t('play.hud.msg.echo', { name: materialDisplay(once)?.name ?? once });
      return true;
    }
    // The Prism Moth-kit hums while you work: a little more XP in the Luminous (pets.model.ts xpBonus).
    const petXp = this.petAbility === 'xp' && this.town.realm === 'luminous' ? xpBonus(event.xp) : 0;
    const result = this.skillActions.act({
      // A hunting-ground node is booked where it stands; a Delve cell in the Delve.
      mutationId: event.mutationId, skill: skill.id, xp: event.xp + petXp, locationId: event.site ? this.worldLocation(event.areaId) : this.delveLocation(event.areaId),
      ...(event.materialId && event.qty ? { materialId: event.materialId, qty: event.qty } : {}),
    });
    if (!result.ok) {
      this.message = this.t(result.code === 'capacity' ? 'play.hud.msg.swingFull' : 'play.hud.msg.swingNotSaved');
      return false;
    }
    if (once) this.delve.claim(once);
    if (event.materialId && event.qty) this.gotItem(event.qty, materialDisplay(event.materialId)?.name ?? event.materialId, event.materialId);
    if (event.site) this.petHarvest(event.areaId, event.mutationId, event.materialId);
    this.grantBlock(event);
    return true;
  }
  /**
   * A hunting-ground harvest, for the pets: the Rootglass Thicket counts toward
   * the Moss Hedgehog, and the hedgehog itself sometimes noses out one more of
   * a Verdant harvest (one idempotent grant keyed by the harvest).
   */
  private petHarvest(areaId: string, mutationId: string, materialId?: string): void {
    if (areaId === 'rootglass-thicket') this.pets.count('gather:rootglass-thicket');
    if (!materialId || this.petAbility !== 'gather' || this.town.realm !== 'verdant' || !gatherBonus(mutationId)) return;
    if (!this.inventory.grantStack(`pet-gather:${mutationId}`, materialId, 1)) return;
    const item = materialDisplay(materialId)?.name ?? materialId;
    this.gotItem(1, item, materialId);
    this.message = this.t('play.pet.gather', { name: this.pets.record(this.pets.state.active)?.name || this.t('play.pet.name.moss-hedgehog'), item });
    this.engine?.petFeel('happy');
  }
  /** Where a world action is booked in the activity ledger: `<town>/<area>` ('verdant/rootglass-thicket'). */
  private worldLocation(areaId: string): string {
    return areaId === this.town.id ? `${this.town.id}/town` : `${this.town.id}/${areaId}`;
  }
  /**
   * A creature fell: Hunting XP scaled by its full HP (skills/hunting.ts),
   * keyed by the kill so a replay never pays twice. SkillActionService plays
   * the Hunting level-up moment when it crosses one.
   */
  /**
   * A find on the high ground: the first use pays once (HeightsService writes
   * the receipt before it pays); later uses only say what it is.
   */
  private heightFound(event: HeightFindEvent): void {
    if (!this.browser || event.found) return;
    const used = this.heights.use(event.id);
    if (!used) return;
    const items = used.materials.map(m => `${m.qty} ${materialDisplay(m.id)?.name ?? titleCase(m.id.replace(/-/g, ' '))}`).join(', ');
    if (used.kind === 'cache') this.message = this.t('play.height.toast.cache', { gold: used.gold, items });
    else if (used.kind === 'summit') this.message = this.t('play.height.toast.summit', { gold: used.gold, items, title: this.t(`play.height.title.${used.title}`) });
    else if (used.kind === 'lookout') this.message = this.t('play.height.toast.lookout');
    for (const m of used.materials) this.gotItem(m.qty, materialDisplay(m.id)?.name ?? m.id, m.id);
  }
  /** Tell the party (protocol 3) a creature fell here: each member near enough pays itself a share (party-share.ts). */
  private announceKill(event: KillEvent): void {
    if (!this.topDown || !this.inParty || (this.social.party?.members.length ?? 0) < 2 || event.coop || event.share) return;
    const def = MOBS[event.creature], area = (this.engine as unknown as { peerArea?: () => string } | undefined)?.peerArea?.();
    if (!def || !area) return;
    this.room?.partyKill({ creature: event.creature, level: def.level, hp: Math.max(1, Math.round(event.hp)), ...(event.xp && event.xp !== 1 ? { xp: Math.round(event.xp * 1000) / 1000 } : {}), area });
  }
  private hunted(event: KillEvent): void {
    if (!this.browser) return;
    // The host's own creature, felled by the others only (protocol 4): the party share, nothing else.
    if (event.share) {
      this.coopPaid.share++;
      this.canvas?.nativeElement.setAttribute('data-coop-paid', `full:${this.coopPaid.full},share:${this.coopPaid.share}`);
      this.payHunt(`hunt:${event.id}`, event.id, Math.max(1, Math.round(huntingXpFor(event.hp) * (event.xp ?? 1) * SHARE)), event.areaId, n => this.t('play.hunt.xp', { n }));
      return;
    }
    // The Bestiary counts every top-down kill (account progress: a read-modify-write, so no copy goes stale).
    if (this.topDown) { const blob = withKill(this.store.read(BESTIARY_KEY), event.creature); if (blob) this.store.write(BESTIARY_KEY, blob); }
    // A town task's hunt counts it (only once taken: shared/town-tasks).
    if (this.topDown) this.tasksFinished(this.townTasks.killed(event.creature));
    // The Sexton's Count: the Row-Walker (its spawn key) and the Uncounted, felled while the chain waits on them.
    if (this.topDown && /^td:surface:sexton:row-walker:/.test(event.id)) this.sextonSaw({ kind: 'walker' });
    if (this.topDown && event.creature === 'the-uncounted') this.sextonSaw({ kind: 'uncounted' });
    // The Banked Furnace banks itself again for a day after every fall.
    if (event.creature === 'banked-furnace') this.delve.claim(furnaceDayFlag(Date.now()));
    // The two rescues a hunt can earn (pets.model.ts): six Foragers, six Substitutes.
    if ((event.areaId === 'reflection-channels' && event.creature === 'prism-forager') || (event.areaId === 'unrecorded-corridors' && event.creature === 'mirror-substitute')) {
      this.pets.count(`kill:${event.areaId}`);
    }
    // A gate boss on this tier opens the next one (shared/loot/difficulty.model.ts).
    // Spellstones (shared/spellstones): a kill near the Keeper's level gives Soul; Soul Harvest's ranks give more.
    // Whispering items worn count it, and may wake a piece of their sentence (shared/grave-goods).
    if (this.topDown) this.stonesKill(event.creature);
    const opened = this.loot.killed(event.creature);
    if (opened) this.message = this.t('play.loot.unlocked', { tier: this.t('loot.tier.' + opened) });
    this.announceKill(event);
    const base = Math.round(huntingXpFor(event.hp) * (event.xp ?? 1));
    // Worn XP (the "+X% XP" affix, rpg/item.model gearXp) lifts every kill's Hunting XP, as its card says.
    const gross = base + gearXp(base, this.inventory.equippedTotals.xpBonus) + (this.petAbility === 'xp' && this.town.realm === 'luminous' ? xpBonus(base) : 0);
    // Protocol 10: the room pays a kill it ran — this screen asks for its own number and shows it now (the room's
    // commit lands in the save a moment later; the Ember debt is the room's to take).
    if (event.room && this.room?.canCredit) { this.creditAsk({ id: event.room, n: gross }); return; }
    this.payHunt(`hunt:${event.id}`, event.id, gross, event.areaId, n => this.t('play.hunt.xp', { n }));
  }
  /** Protocol 10: ask the room for what it owes (batched a fifth of a second); an XP ask shows its toast at once. */
  private creditAsk(a: WorldCreditAsk, line = true): void {
    const xp = !a.id.startsWith('td:');
    // What lands after the Ember debt takes its share (the room takes it from the hearth record; this is the forecast).
    const debt = xp && this.topDown ? this.hearth.state.debt : 0, earned = debt > 0 ? payDebt(a.n, debt).earned : a.n;
    if (line && xp) this.toastLoot(this.t('play.hunt.xp', { n: earned }));
    // Shown at once (the purse, the level bar) until the room's commit comes back into the save.
    const was = this.roomPending.get(a.id) ?? { xp: 0, gold: 0 };
    this.roomPending.set(a.id, xp ? { ...was, xp: earned } : { ...was, gold: a.n });
    this.creditAsks.push(a);
    this.roomPaid.asked++;
    if (this.creditTimer) return;
    this.creditTimer = setTimeout(() => {
      this.creditTimer = null;
      const list = this.creditAsks.splice(0, 32);
      void this.room?.worldCredit(list);
      if (this.creditAsks.length) this.creditAsk(this.creditAsks.pop()!, false);
    }, 200);
  }
  /** Protocol 10: the room paid a batch (or could not): its commit comes back into this device's save now. */
  private worldCredited(msg: WorldCreditMsg): void {
    if (msg.ok) { this.roomPaid.batches++; this.roomPaid.xp += msg.xp; this.roomPaid.gold += msg.gold; }
    else this.roomPaid.refused++;
    this.canvas?.nativeElement.setAttribute('data-room-paid', `${this.roomPaid.batches}:${this.roomPaid.xp}:${this.roomPaid.gold}:${this.roomPaid.refused}`);
    const settled = () => this.zone.run(() => { for (const id of msg.ids) this.roomPending.delete(id); });
    if (msg.ok && (msg.xp > 0 || msg.gold > 0)) void this.store.pullKeys([ACTIVITY_KEY, ECONOMY_STATE_KEY, HEARTH_KEY]).finally(settled);
    else settled();
  }
  /** Protocol 10: another Keeper near fell (the room's word on its life). */
  private peerFell(id: string): void {
    const name = this.social.players.find(p => p.id === id)?.name ?? '';
    this.logGame(this.t('world.life.fell', { name: name || this.t('world.life.someone') }));
    const el = this.canvas?.nativeElement;
    el?.setAttribute('data-room-falls', String(Number(el.getAttribute('data-room-falls') ?? 0) + 1));
  }
  /**
   * Hunting XP lands (a kill of one's own, or a party share): the Ember debt takes half while one is owed (once per
   * kill id), the ledger records it under `mutationId` (a replay pays nothing), and the toast says what came in.
   */
  private payHunt(mutationId: string, debtKey: string, gross: number, areaId: string, line: (n: number) => string): number {
    const owed = this.topDown && this.hearth.state.debt > 0 && !this.debtKills.has(debtKey);
    const pay = owed ? this.hearth.earn(gross) : { earned: gross, paid: 0 };
    if (owed) this.debtKills.add(debtKey);
    const xp = pay.earned;
    if (pay.paid > 0 && this.hearth.state.debt === 0) this.message = this.t('play.coldHearth.debt.clear');
    if (xp <= 0) { if (pay.paid > 0) this.toastLoot(this.t('play.coldHearth.debt.paid', { n: 0, paid: pay.paid })); return 0; }
    const result = this.skillActions.act({ mutationId, skill: 'hunting', xp, locationId: this.worldLocation(areaId) });
    if (!result.ok || result.replayed) return 0;
    this.toastLoot(pay.paid > 0 ? this.t('play.coldHearth.debt.paid', { n: xp, paid: pay.paid }) : line(xp));
    return xp;
  }
  /**
   * The Keeper read a carved wall. The first reading is recorded (for the
   * Archivist's missions and the Codex) and pays a little Delving XP, keyed by
   * the inscription so it can never pay twice; every reading shows the words.
   */
  private discover(event: DiscoverEvent): void {
    if (!this.browser) return;
    // The endless Delve (Phase 7): a rift shrine's first touch, and field-note walls.
    // Each pays a little Delving XP once, keyed by its id (the ledger's replay check is the record).
    if (event.kind === 'shrine') {
      // Under an eclipse a first touch pays double and leaves a sliver of Eclipse Glass (shared/world-clock ECLIPSE_SHRINE).
      const xp = SHRINE_XP * (event.eclipse ? ECLIPSE_SHRINE.xp : 1);
      const result = this.skillActions.act({ mutationId: `delve-shrine:${event.id}`, skill: 'delving', xp, locationId: EMBER_DELVE_LOCATION });
      if (result.ok && !result.replayed) {
        this.message = this.t('play.delve.shrine.first', { n: xp });
        if (event.eclipse && this.inventory.grantStack(`delve-shrine:${event.id}:eclipse-glass`, ECLIPSE_GLASS_ID, ECLIPSE_SHRINE.glass)) {
          this.gotItem(ECLIPSE_SHRINE.glass, materialDisplay(ECLIPSE_GLASS_ID)?.name ?? 'Eclipse Glass', ECLIPSE_GLASS_ID);
          this.message = `${this.message} ${this.t('clock.announce.shrine')}`;
        }
        // "A splinter from a waystone that was never built": one per shrine, the first time (Rift Anchors, Phase 8).
        if (this.inventory.grantStack(`delve-shrine-shard:${event.id}`, WAYSTONE_SHARD, 1)) this.toastLoot(this.t('play.uh.shrine.shard'));
      }
      // Each shrine hands over one Rift Map Fragment, the first time (map v2; the grant id is the receipt).
      const had = this.inventory.stackOf(FRAGMENT_ID);
      if (this.inventory.grantStack(`delve-shrine:${event.id}:fragment`, FRAGMENT_ID, 1) && this.inventory.stackOf(FRAGMENT_ID) > had) {
        this.gotItem(1, materialDisplay(FRAGMENT_ID)?.name ?? 'Rift Map Fragment', FRAGMENT_ID);
        this.message = `${this.message ? `${this.message} ` : ''}${this.t('play.map.fragment.got')}`;
      }
      return;
    }
    if (event.kind === 'mark') {
      // One of the Four's hammer-marks: the rubbing is filed once (Kael's "Four Hammers"), with a little Delving XP.
      const fresh = HAMMER_MARK_FLAGS.includes(event.id) && !this.delve.isClaimed(event.id) && this.delve.claim(event.id);
      if (fresh) {
        const result = this.skillActions.act({ mutationId: `delve-mark:${event.id}`, skill: 'delving', xp: HAMMER_MARK_XP, locationId: EMBER_DELVE_LOCATION });
        if (result.ok) this.toastLoot(`+${HAMMER_MARK_XP} Delving XP`);
      }
      const n = HAMMER_MARK_FLAGS.filter(flag => this.delve.isClaimed(flag)).length;
      // The rubbings were Kael's reward; given away (everything is tradable, owner 2026-10-27), a mark gives them again,
      // so the Banked Furnace never stays cold for good.
      if (!fresh && n === HAMMER_MARK_FLAGS.length && this.quests.isMissionDone('kael-four-2') && this.inventory.stackOf(FOUR_HAMMER_MARKS) < 1
        && this.inventory.grantStack(nextGrantId('hammer-marks:again', id => this.inventory.hasStackOp(id)), FOUR_HAMMER_MARKS, 1)) {
        this.gotItem(1, materialDisplay(FOUR_HAMMER_MARKS)?.name ?? FOUR_HAMMER_MARKS, FOUR_HAMMER_MARKS);
        return;
      }
      this.message = this.t(fresh ? 'play.uh.mark.filed' : 'play.uh.mark.again', { n });
      return;
    }
    if (event.kind === 'mystery') { this.mysteryFound(event.id); return; }
    // The Living World's words (signposts, ruins, cellars, seam-engines, a hermit's door): EN + ES, a field note's XP once.
    if (event.id.startsWith('living:')) { this.livingNote(event.id.slice('living:'.length)); return; }
    const note = fieldNoteFor(event.id);
    if (note) {
      const result = this.skillActions.act({ mutationId: `delve-fieldnote:${note.id}`, skill: 'delving', xp: FIELD_NOTE_XP, locationId: EMBER_DELVE_LOCATION });
      const fresh = result.ok && !result.replayed;
      if (fresh) this.toastLoot(`+${FIELD_NOTE_XP} Delving XP`);
      this.message = `${fresh ? this.t('play.delve.fieldNote.new') : ''}${note.text}`;
      return;
    }
    const text = inscriptionById(event.id)?.text ?? this.t('play.hud.msg.unreadable');
    const fresh = this.delveLore.recordInscription(event.id);
    if (fresh) {
      const result = this.skillActions.act({
        mutationId: `delve-inscription:${event.id}`, skill: 'delving', xp: INSCRIPTION_XP, locationId: EMBER_DELVE_LOCATION,
      });
      if (result.ok) this.toastLoot(`+${INSCRIPTION_XP} Delving XP`);
    }
    this.message = `${fresh ? this.t('play.hud.msg.newInscription') : ''}${text}`;
  }
  // ── The Living World (docs/handoff/living-world.md) ──
  /** A Living World note read: its words, a little Delving XP the first time, and a hermit's gift once ever. */
  private livingNote(id: string): void {
    const key = `play.living.note.${id}`;
    if (!LIVING_I18N[key]) { this.message = this.t('play.hud.msg.unreadable'); return; }
    const result = this.skillActions.act({ mutationId: `living-note:${id}`, skill: 'delving', xp: LIVING_NOTE_XP, locationId: EMBER_DELVE_LOCATION });
    const fresh = result.ok && !result.replayed;
    if (fresh) this.toastLoot(`+${LIVING_NOTE_XP} Delving XP`);
    this.message = `${fresh ? this.t('play.living.note.new') : ''}${this.t(key)}`;
    const hermit = hermitOfNote(id);
    if (!hermit) return;
    const had = this.inventory.stackOf(hermit.gift.materialId);
    if (this.inventory.grantStack(`living-hermit:${hermit.id}`, hermit.gift.materialId, hermit.gift.qty) && this.inventory.stackOf(hermit.gift.materialId) > had) {
      const item = materialDisplay(hermit.gift.materialId)?.name ?? hermit.gift.materialId;
      this.gotItem(hermit.gift.qty, item, hermit.gift.materialId);
      this.message = `${this.message} ${this.t('play.living.hermit.gift', { name: this.t(`play.living.hermit.${hermit.id}.name`), qty: hermit.gift.qty, item })}`;
    }
  }
  /** Today's mysteries already paid (this page; the ledger keeps the rest). */
  private readonly mysteriesPaid = new Set<string>();
  /** One of the day's mysteries: Delving XP and a small find, once a day each (the ledger key is its id); Glim answers. */
  private mysteryFound(id: string): void {
    const kind = id.split(':')[2] as MysteryKind;
    const reward = MYSTERY_REWARD[kind];
    if (!reward) return;
    if (kind === 'whisper') this.message = this.t('play.living.mystery.whisper');
    const result = this.skillActions.act({ mutationId: `living-mystery:${id}`, skill: 'delving', xp: reward.xp, locationId: EMBER_DELVE_LOCATION });
    const fresh = result.ok && !result.replayed;
    this.mysteriesPaid.add(id);
    this.engine?.setMysteriesFound(this.mysteriesPaid);
    if (!fresh) { if (kind !== 'whisper') this.message = this.t('play.living.mystery.again'); return; }
    this.toastLoot(this.t('play.living.mystery.reward', { xp: reward.xp }));
    if (reward.item) {
      const had = this.inventory.stackOf(reward.item.materialId);
      if (this.inventory.grantStack(`living-mystery:${id}:item`, reward.item.materialId, reward.item.qty) && this.inventory.stackOf(reward.item.materialId) > had) {
        this.gotItem(reward.item.qty, materialDisplay(reward.item.materialId)?.name ?? reward.item.materialId, reward.item.materialId);
      }
    }
    // Glim has an opinion (a bond line; at most one a few minutes, and only once Glim is met).
    if (this.glimVoice.met) this.bondLine(`mystery.${kind}`, `play.living.glim.${kind}`, 3 * 60_000);
  }
  /** A critter caught with a swing: its drop, once a day per creature (keyed by its spawn id and the day). */
  private critterCaught(event: { id: string; critter: string }): void {
    const def = CRITTERS[event.critter as CritterId];
    if (!def?.drop) return;
    const name = this.t(`play.living.critter.${def.id}`);
    const day = Math.floor(Date.now() / 86_400_000);
    const had = this.inventory.stackOf(def.drop.materialId);
    const granted = this.inventory.grantStack(`living-catch:${day}:${event.id}`, def.drop.materialId, def.drop.qty) && this.inventory.stackOf(def.drop.materialId) > had;
    if (!granted) { this.message = this.t('play.living.catch.again', { critter: name }); return; }
    const item = materialDisplay(def.drop.materialId)?.name ?? def.drop.materialId;
    this.gotItem(def.drop.qty, item, def.drop.materialId);
    this.message = this.t('play.living.catch', { critter: name, qty: def.drop.qty, item });
  }
  private act(target: InteractionTarget): void {
    if (!this.browser || this.state?.paused || this.state?.defeated) return;
    if (target === 'ore') this.mine();
    if (target === 'forge') this.forge();
    if (target === 'beacon') this.restore();
    if (target === 'passage') this.message = '';
    this.sync();
  }
  private mine(): void {
    if (this.remaining > 0) return;
    if (!this.activity.selectCurrentWork('mining', BASALT_SEAMWORKS_ID)) {
      this.message = this.t('play.hud.msg.miningNotSavedStorage'); return;
    }
    this.pendingMine ??= `world-mine:${Date.now()}:${Math.random().toString(36).slice(2)}`;
    const result = this.activity.resolveMine({ mutationId: this.pendingMine, locationId: BASALT_SEAMWORKS_ID, oreId: CINDER_ORE_ID });
    this.now = Date.now();
    if (!result.ok) {
      this.message = this.t(result.code === 'capacity' ? 'play.hud.msg.mineFull' : result.code === 'persist' ? 'play.hud.msg.minePersist' : 'play.hud.msg.mineRecovering');
      if (result.code !== 'persist') this.pendingMine = null;
      return;
    }
    this.pendingMine = null;
    this.message = this.t('play.hud.msg.oreGathered');
    // Scoped tutorial supply, separate from the global 800-action discovery guarantee.
    // Reuse the storyboard's claim ID so switching prototypes cannot duplicate it.
    if (this.activity.snapshot.miningAccepted >= 8 && !this.edge && this.ember < 1) {
      const granted = this.inventory.grantStack(TUTORIAL_EMBER_ID, EMBER_RESIDUE_ID, 1);
      this.message = this.t(!granted ? 'play.hud.msg.emberNotStored' : this.ember > 0 ? 'play.goal.forge.ember' : 'play.hud.msg.emberClaimed');
    } else if (this.ember >= 1 && this.ore >= 6) this.message = this.t('play.hud.msg.forgeReady');
  }
  private forge(): void {
    if (this.edge) {
      this.message = this.t(this.equipped ? 'play.hud.msg.edgeWorn' : this.inventory.equip(this.edge.id, 'weapon') ? 'play.hud.msg.edgeEquipped' : 'play.hud.msg.equipFailed');
      return;
    }
    const result = this.inventory.craftBasaltEdge(CRAFT_ID);
    this.message = this.t(result.ok ? 'play.hud.msg.edgeCrafted' : result.code === 'persist' ? 'play.hud.msg.craftPersist' : result.code === 'capacity' ? 'play.hud.msg.craftRoom' : 'play.goal.forge.need');
    if (result.ok) this.activity.markCraftedBasaltEdge();
  }
  private restore(): void {
    if (this.restored) { this.message = this.t('play.hud.msg.beaconBurns'); return; }
    if (!this.state?.enemyDefeated) { this.message = this.t('play.hud.msg.beaconGuarded'); return; }
    const saved = { restored: true, era: INVENTORY_ERA, resetAt: this.store.readRaw(RESET_STAMP_KEY) };
    this.store.write(SAVE_KEY, saved);
    if (this.store.readRaw(SAVE_KEY) !== JSON.stringify(saved)) { this.message = this.t('play.hud.msg.beaconNotSaved'); return; }
    this.restored = true;
    this.message = this.t('play.hud.msg.beaconLit');
  }
}
