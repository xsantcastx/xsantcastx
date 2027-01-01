/**
 * art.ts — the one place a model id is turned into painted art.
 *
 * `art-manifest.generated.ts` is keyed by the catalogue filename minus its
 * two-digit prefix, which matches the model id almost everywhere. Where it
 * does not, the alias belongs here rather than in each caller: the three
 * artifact aliases were already duplicated between `rune-cards.ts` and the
 * Market before this existed, which is exactly how a fourth one gets missed.
 *
 * Pure data — no browser APIs — so it is safe to import from an SSR path.
 */
import { ART_ALL, ART_ITEMS_RUNES, ART_ITEMS_RUNEWORDS, type ArtEntry } from './art-manifest.generated';
import { ITEM_PAINTINGS } from './item-paintings.generated';
import { pixelIcon } from './pixel-icons';
import { artIcon, runeIcon } from './item-icons';
import { NPCS } from '../npc/npc.model';
import { EXPLORER_ARCHETYPES } from '../rpg/explorer-archetypes';

export type { ArtEntry };

/** Declared up here: ART_PENDING below asks for art while this module is still loading. */
const PAINTED = new Set(ITEM_PAINTINGS);

/**
 * World-layer sprites (the side-scroller and the towns) live in their own
 * generated manifest: sheets with frame sizes, actions and hand anchors, not
 * a srcset. Re-exported here so there is still one art import for callers.
 * Commissioned in `docs/art-commissions/world-sprites/`; `spriteFor(id)` is
 * null until a sheet is imported, so a caller keeps its own fallback.
 */
export { SPRITES, spriteFor } from './sprite-manifest.generated';
export type { SpriteAction, SpriteEntry } from './sprite-manifest.generated';

/**
 * Delve tiles (spec W7): one opaque strip of variants per terrain node, keyed
 * `tile-<node id>`. `tileFor(nodeId)` is null until a strip is imported from
 * `Assets/Sprites/Tiles/`, and the terrain renderer keeps its code-drawn tile
 * on null, so landing tiles one at a time is safe.
 */
export { TILES, tileFor } from './tile-manifest.generated';
export type { TileEntry } from './tile-manifest.generated';

/**
 * Parallax layers (spec W8): four per town or hunting ground, `parallax-<realm>-<layer>`,
 * and the Delve's `parallax-delve-<biome>-far|near`. `parallaxFor` is null until a layer
 * is imported from `Assets/Sprites/Parallax/`; the world keeps its painted or procedural
 * backdrop on null.
 */
export { PARALLAX, PARALLAX_LAYERS, parallaxFor } from './parallax-manifest.generated';
export type { ParallaxEntry, ParallaxLayer } from './parallax-manifest.generated';

/**
 * Model id -> manifest key, for ids whose file is named more verbosely than
 * the model. Keep this small: a new entry here is usually a sign the art
 * should have been named after the id instead.
 */
export const ART_ALIAS: Readonly<Record<string, string>> = {
  'mirrorblade-kael': 'mirrorblade-of-kael',
  'relic-third-dawn': 'relic-of-the-third-dawn',
  'fragment-first-sun': 'fragment-of-the-first-sun',
  // The Market sells a slot; the painting is of the explorer who fills it.
  'explorer-slot': 'hire-an-explorer',
  // The craft names the weapon; the library filed its render as a portrait.
  'basalt-edge': 'basalt-edge-portrait',
  // Forged tools (skills/tool-items). Stand-ins until the commission pack
  // paints `pickaxe-1`..`staff-4`; delete each row when its file lands.
  'pickaxe-1': 'iron-hammer', 'pickaxe-2': 'obsidian-mallet', 'pickaxe-3': 'nox-crusher', 'pickaxe-4': 'eclipse-hammer', 'pickaxe-5': 'starfall-maul', 'axe-5': 'astral-glaive',
  'axe-1': 'rootbreaker-mace', 'axe-2': 'radiant-halberd', 'axe-3': 'astral-glaive', 'axe-4': 'starfall-maul',
  'sickle-1': 'briarvein-kris', 'sickle-2': 'ashveil-throwing-knives', 'sickle-3': 'hollow-fang', 'sickle-4': 'cindergnaw',
  'starter-pickaxe': 'iron-hammer', 'starter-axe': 'rootbreaker-mace', 'starter-sickle': 'briarvein-kris',
  'staff-1': 'keeper-staff', 'staff-2': 'keeper-staff', 'staff-3': 'nullthorn-staff', 'staff-4': 'pyreclast-wand',
  // Ember Delve biome materials (shared/delve). Stand-ins until the commission
  // pack paints them; delete each row when its file lands.
  'shadow-root-cutting': 'thornroot', 'glowcap': 'nightbloom', 'godforge-fragment': 'godstone',
  'kaels-hammer': 'iron-hammer',
  // Delve building placeables. Stand-ins until the commission pack paints them.
  'dirt-block': 'relic-dust', 'basalt-block': 'godforge-slag', 'torch': 'ember-stoker',
  'ladder': 'world-root-bark', 'platform': 'rootwall-shield', 'chest': 'quest-items', 'camp': 'forge',
  'timber-support': 'world-root-bark', 'basalt-support': 'godforge-slag', 'blast-charge': 'ember-stoker',
  // Delve creatures that spawn under their own keys (towns/infernal.ts). Until
  // their paintings land they wear the creature they were cast from; their rigs
  // in creature-rigs.ts are those same bodies, so nothing changes on screen.
  'seam-eater': 'mirror-substitute', 'cinder-bailiff': 'rivet-maw', 'drowned-lamp': 'ephemeris-leech',
};

/**
 * Catalogue ids that have shipped ahead of their painting.
 *
 * The Market falls back to the row's emoji glyph when `artFor` returns null,
 * which is a supported state — it is how every shelf looked before the library
 * was wired. What is *not* supported is that state being invisible, which is
 * why `art.spec.ts` fails on any unpainted row that is not named here.
 *
 * This is deliberately not an alias. Pointing a Thrall at the Apprentice
 * Striker's painting would make the coverage test pass while putting the
 * Automaton shelf's artwork on a different shelf's row — a silent lie that
 * nobody would ever be prompted to correct, because the gate would be green.
 * An entry here is a debt with a name on it. It stops exempting anything the
 * moment its painting is imported (see "How a painting lands" below), so a
 * stale line can never hide an unpainted row behind a painted one.
 *
 * Keep it short, and delete from it rather than adding.
 *
 * HOW A PAINTING LANDS. `artFor()` never reads this list — it only reads the
 * manifest — so the moment `scripts/import-assets.py` writes a manifest entry
 * for one of these ids, the placeholder is gone with no code change. The live
 * set below also drops any declared id that now has art, so a landed painting
 * cannot leave a row exempted from the coverage gate it no longer needs, and
 * `art.spec.ts` stays green on the import commit. The importer then prints the
 * literal lines that have become stale; deleting them is housekeeping, not a
 * step the art waits on. The paintings themselves are briefed, one per id, in
 * `docs/art-commissions/` — `import-assets.py --commissions` lists what is
 * still missing from the library.
 *
 *   thrall-*      the five Forge Thrall tiers and the shift-length upgrade,
 *                 shipped in v2.68.0. Nothing in `Assets/Characters` depicts a
 *                 bound worker at the anvil; this needs a new painting rather
 *                 than a crop of an existing one.
 *   unique-*      twenty-three of the forty-four named objects in
 *                 unique-items.ts. Each one is a specific thing with a history,
 *                 so each needs its own painting — aliasing "Goldmouth" onto the
 *                 Eclipse Longblade's render would put a generic blade on the
 *                 rarest weapon in the game and the gate would go green on the
 *                 lie. They fall back to the rarity orb until the library has
 *                 them.
 *
 *                 They are written out one per line rather than spread from
 *                 `UNIQUE_ITEMS`, which is what this list used to do. The Art
 *                 Bible drop painted twenty-one of them, and a spread would have
 *                 quietly carried all forty-four back in — the debt list would
 *                 have grown by the exact number of paintings that had just
 *                 arrived, and `art.spec.ts` would have had nothing to fail on.
 *                 Deleting a line here is how a paid debt is
 *                 written off.
 *   npc-*         the six speaking characters, shipped in the NPC dialogue
 *                 release. `Assets/Characters` holds Keeper avatars and
 *                 portraits only — nothing there depicts Aureth, Verrin, Kael,
 *                 the Archivist, the Merchant or the Nameless, and cropping a
 *                 neutral Keeper portrait onto a goddess would be exactly the
 *                 green-on-a-lie this list exists to prevent. They render as a
 *                 monogrammed orb in the character's accent until the six
 *                 portraits are painted.
 *   explorer-*    the eighteen named explorers, shipped with the roster
 *                 redesign. `Assets/Characters` holds Keeper avatars only, and
 *                 an explorer is not a Keeper — cropping the player's own
 *                 portrait onto Whisper of Nox would be exactly the green-on-a-
 *                 lie this list exists to prevent. They render as the rarity
 *                 orb with a level badge until the eighteen are painted.
 */
export const ART_PENDING_DECLARED: readonly string[] = [
  'thrall-common',
  'thrall-uncommon',
  'thrall-rare',
  'thrall-epic',
  'thrall-legendary',
  'thrall-slot',
  'unique-tinders-due',
  'unique-lantern-oath',
  'unique-ashfall-wrap',
  'unique-copper-witness',
  'unique-cinderwake',
  'unique-stillglass-cowl',
  'unique-thornroot-greaves',
  'unique-tally-of-hands',
  'unique-mourners-ledger',
  'unique-first-light-pendant',
  'unique-anvil-of-small-hours',
  'unique-quiet-cuirass',
  'unique-hollowmark',
  'unique-verdant-accord',
  'unique-crown-of-borrowed-noon',
  'unique-lastwarden',
  'unique-goldmouth',
  'unique-cartographers-regret',
  'unique-long-account',
  'unique-heartwood-of-the-verge',
  'unique-mirror-of-small-mercies',
  'unique-the-unstruck-hour',
  'unique-keepers-second-name',
  ...NPCS.map(n => n.artId),
  ...EXPLORER_ARCHETYPES.map(a => a.artId),
];

/** The declared debt minus whatever has been painted since. See above. */
export const ART_PENDING: ReadonlySet<string> = new Set(
  ART_PENDING_DECLARED.filter(id => !hasArt(id)),
);

/**
 * The painting of an item, rune word or charm, or null. Its own library painting, else the one
 * scripts/realms-ui/item_paintings.py made for it. A bare rune word that also names a currency or a station
 * (`aether`, `forge`) answers null: only `runeArt()` reads those as runes.
 */
export function paintingFor(id: string | undefined | null): ArtEntry | null {
  if (!id) return null;
  if (PAINTED.has(id)) { const src = `assets/realms/items/${id}.webp`; return { src, srcset: `${src} 160w`, width: 160, height: 160 }; }
  if (runeIcon(id) && !id.includes('-')) return null;
  const key = id === 'basalt-edge' ? 'basalt-edge-portrait' : id;
  return Object.prototype.hasOwnProperty.call(ART_ALL, key) ? ART_ALL[key] : null;
}

/** A rune's picture: its painted stone, else the pixel tablet. */
export function runeArt(id: string | undefined | null): ArtEntry | null {
  if (!id || !runeIcon(id)) return null;
  return ART_ITEMS_RUNES[id] ?? ART_ITEMS_RUNEWORDS[id] ?? runeIcon(id);
}

/** A spell's carved tile, by skill id (scripts/realms-ui/emblems.py). */
export function skillArt(id: string): string { return `/assets/realms/emblems/skills/${id}.webp`; }
/** The Keeper's painted bust, by class (scripts/realms-ui/portraits.py). */
export function portraitArt(vocation: string): string { return `/assets/realms/portraits/${vocation}.webp`; }
/** An engraved gold glyph: a menu button, a hand verb, an empty slot (scripts/realms-ui/emblems.py GLYPHS). */
export function glyphArt(name: string): string { return `/assets/realms/emblems/ui/${name}.webp`; }

/**
 * How far to turn a weapon's painting so it stands up in a tall hand slot, in degrees clockwise. The paintings lie at
 * whatever angle they were drawn; one not named here keeps its own (a crossbow, a fan of knives).
 */
const STAND_TURN: Readonly<Record<string, number>> = {
  'eclipse-longblade': -135, 'keeper-staff': -32, 'basalt-edge': 50, 'dawnrender': -45, 'nullthorn-staff': 16, 'starfall-maul': 30,
  'briarvein-kris': 0, 'cindergnaw': 30, 'meridian-longbow': 0, 'hollow-fang': 150, 'rootbreaker-mace': 30, 'pyreclast-wand': -14,
  'eclipse-edge': 180, 'radiant-halberd': -28, 'astral-glaive': 30, 'unique-cinderwake': 50, 'unique-hollowmark': -45, 'unique-goldmouth': 180,
  'unique-verrins-requiem': -135, 'unique-worldsplitter': -42, 'unique-forges-memory': -42, 'unique-hammer-first-watch': 30, 'unique-splinterbow-rootcradle': 0,
};
/** The turn for a painting's file (`standTurn(entry.src)`), or null to draw it as it is. */
export function standTurn(src: string | undefined | null): number | null {
  const stem = /\/(?:\d+-)?([a-z-]+?)(?:-portrait)?(?:-idle)?(?:-\d+)?\.webp$/.exec(src ?? '')?.[1];
  return stem !== undefined && Object.prototype.hasOwnProperty.call(STAND_TURN, stem) ? STAND_TURN[stem] : null;
}

/** The largest picture of an entry (a tall slot, the item card), where `src` is the smallest. */
export function bigSrc(entry: ArtEntry | null | undefined): string {
  if (!entry) return '';
  const last = entry.srcset.split(',').pop()?.trim().split(' ')[0];
  return entry.src.startsWith('data:') || !last ? entry.src : last;
}

/**
 * Art for a catalogue id, or null when nothing exists.
 *
 * The windows show paintings (owner, 2027-01-01: every screen like Diablo II: Resurrected): the id's own painting,
 * then its pixel icon, then the stand-in an alias names. The pixel icon beats an alias because a stand-in painting
 * can be of another thing. The world canvas still draws pixel art: it asks `worldArtFor`.
 */
export function artFor(id: string | undefined | null): ArtEntry | null {
  if (!id) return null;
  return paintingFor(id) ?? artIcon(id) ?? ART_ALL[id] ?? ART_ALL[ART_ALIAS[id] ?? ''] ?? pixelIcon(id);
}

/** Art for the world canvas: the pixel icon first, so a thing on the ground matches the pixel world round it. */
export function worldArtFor(id: string | undefined | null): ArtEntry | null {
  if (!id) return null;
  return artIcon(id) ?? ART_ALL[id] ?? ART_ALL[ART_ALIAS[id] ?? ''] ?? pixelIcon(id);
}

/** True when `id` has art. Cheaper to read than `!!artFor(id)` at a call site. */
export function hasArt(id: string | undefined | null): boolean {
  return artFor(id) !== null;
}

// ── Keeper identity, realm emblems, Guild marks ─────────────────────────────
//
// The manifest names these after the library file (`celestial-keeper-avatar`,
// `infernal-crest`), so without this every caller would rebuild the key with a
// template literal — which is how a typo becomes a silent null, and how a key
// drops out of any grep for "which art is actually requested". They are
// written out once here, as literals.

/** The five realms the Keeper variants, crests and tokens are painted for. */
export type ArtRealm = 'celestial' | 'infernal' | 'luminous' | 'umbral' | 'verdant';

/**
 * Per-realm art keys. The avatar is the same masked Keeper in that realm's trim
 * (the Keeper identity roadmap: realm variants change light and mantle, never
 * the silhouette); the crest is the realm's affiliation anchor; the token is
 * the realm's own coin.
 */
export const REALM_ART: Readonly<Record<ArtRealm, { avatar: string; crest: string; token: string }>> = {
  celestial: { avatar: 'celestial-keeper-avatar', crest: 'celestial-crest', token: 'celestial-token' },
  infernal:  { avatar: 'infernal-keeper-avatar',  crest: 'infernal-crest',  token: 'infernal-token' },
  luminous:  { avatar: 'luminous-keeper-avatar',  crest: 'luminous-crest',  token: 'luminous-token' },
  umbral:    { avatar: 'umbral-keeper-avatar',    crest: 'umbral-crest',    token: 'umbral-token' },
  verdant:   { avatar: 'verdant-keeper-avatar',   crest: 'verdant-crest',   token: 'verdant-token' },
};

/**
 * The player's own avatar. Neutral, because nothing in the save records a
 * realm alignment, and the composition spec reserves the realm variants for an
 * *opted-in* affiliation. When an alignment choice exists, pass it to
 * `keeperAvatarArt` instead of reaching for these.
 */
export const KEEPER_AVATAR = 'neutral-keeper-avatar';

/** Avatar art for a realm, or the neutral Keeper when no realm is given. */
export function keeperAvatarArt(realm?: ArtRealm | null): ArtEntry | null {
  return artFor(realm ? REALM_ART[realm].avatar : KEEPER_AVATAR);
}
