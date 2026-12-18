# Warfare Forge: our own 3D model maker

Every 3D model in XsantcastX Warfare is made here, from code: soldiers, the undead, guns,
attachments, clothes and armour. Nothing is bought; free CC0 assets and open-source tools are used where they save time (owner, 2026-12-18; licence rules in PIPELINE.md).
A short JSON spec goes in; a game-ready GLB comes out (skinned, animated where it moves, one baked
texture set, meshopt-compressed).

**Read [PIPELINE.md](PIPELINE.md) first:** how pro studios build characters, items and props, what the
Forge already does, what it is missing, and the free CC0 tools and libraries we use instead of
rebuilding them (MPFB2 bodies, clothes fitting, Poly Haven / ambientCG materials, trim sheets).

## Setup (once per machine)

```bash
python3 -m venv /tmp/bpyenv && /tmp/bpyenv/bin/pip install bpy   # Blender 5.3 as a module, Python 3.13
```

Node is needed for compression (`npx @gltf-transform/cli@4`, fetched on first use).

### MakeHuman bodies (once per machine)

Living humans (players, survivors, the Gravewarden) use MakeHuman's CC0 base mesh through MPFB2
(`forge/makehuman.py`); the undead and Brutes keep the Forge sculpt. Without MPFB2 the Forge falls
back to the sculpt and prints a note. MPFB2's code is GPL-3 and is only run as a tool, never copied
into the repo or the game; its assets and everything made with them are CC0 (its LICENSE.md, part D).

```bash
git clone --depth 1 https://github.com/makehumancommunity/mpfb2.git /tmp/mpfb2
(cd /tmp/mpfb2/src && zip -qr /tmp/mpfb.zip mpfb)
$PY -I -c "import bpy; bpy.ops.extensions.package_install_files(filepath='/tmp/mpfb.zip', repo='user_default', enable_on_install=True); bpy.ops.wm.save_userpref()"
```

MakeHuman's CC0 system assets (eyebrows, eyelashes, hair, skins; `forge/mhproxy.py`, the skin shader):

```bash
mkdir -p /tmp/mhassets && curl -sLo /tmp/mhassets/sys.zip https://files.makehumancommunity.org/asset_packs/makehuman_system_assets/makehuman_system_assets_cc0.zip
unzip -q /tmp/mhassets/sys.zip -d /tmp/mhassets/sys      # or point FORGE_MH_ASSETS at it
```

Without them, MakeHuman bodies build without brows, lashes and the skin photo detail. Read only at
build time, never committed; only the CC0 pack is used (no CC-BY community assets).

Never run Python from inside the `mpfb` folder: its `types.py` shadows the standard library.
Body knobs that drive it: `height`, `sex` (0 male, 1 female; same skeleton, so every item fits
both), `bulk`, `gaunt`, `age`, and `mh` for raw MPFB macros (`{"mh": {"muscle": 0.8}}`). `source`
forces `"makehuman"` or `"sculpt"`. Game budgets (9k tris or less) use MakeHuman's CC0 low-poly proxy
(`makehuman/proxymeshes/male1591`, one topology for the whole cast), subdivided once and snapped
onto the full body; hero renders use the full mesh. `leg_len`, `waist`, `shoulders` and `hips` map
onto MakeHuman's measure targets; `mh_targets` takes raw ones (`{"head/head-fat-decr": 0.5}`). Its rest pose is turned into the Forge's (arms straight, 40
degrees down; knees under the hips) before the joints are measured, so the clips mean the same.

## Make things

```bash
PY=/tmp/bpyenv/bin/python
$PY scripts/warfare-forge/forge.py scripts/warfare-forge/specs/items/helmet_combat.json   # one piece + its skins
$PY scripts/warfare-forge/forge.py scripts/warfare-forge/specs/**/*.json --attachments    # everything (~6 min)
$PY scripts/warfare-forge/preview.py scripts/warfare-forge/specs/loadouts/soldier.json /tmp/soldier.png --clip aim
$PY scripts/warfare-forge/hero.py scripts/warfare-forge/specs/loadouts/gravewarden.json /tmp/gw-f.png --base base_female --quick
```

Output goes to `src/assets/warfare/models/`:

| Folder | What | From |
|---|---|---|
| `characters/player.glb` | the base body every player spawns in (undershirt, shorts, socks, hair) with all soldier clips | `specs/players/base.json` |
| `items/<id>[_<skin>].glb` | one equippable piece per file, each skin its own file | `specs/items/*.json` |
| `characters/<id>.glb` | all-in-one NPCs and the undead (walker, brute, ghoul) with their clips | `specs/characters/*.json` |
| `guns/<id>.glb`, `guns/attachments/<id>.glb` | guns with socket empties, attachments | `specs/guns/*.json`, `forge/guns.py` |

**Male and female.** Every item is built once per base body in `forge/modular.BASES`
(`base`, `base_female`): `items/<id>[_<skin>].glb` fits the male base, `items/<id>[_<skin>]@base_female.glb`
the female one. Both bases share the skeleton and bone names, and gear is measured from the body it is
built on (joints, torso girth, limb radii), so a cuirass or plate carrier is shaped to that torso
rather than stretched. In the game, pick the item file that matches the player's base. `--bases=base`
limits a build; an item spec's `"bases": ["base"]` narrows it (body-independent props).
`characters/player_female.glb` comes from `specs/players/base_female.json`.

`specs/loadouts/*.json` are presets (base + items + chosen skins) for bots, previews and starter kits.
`--base base_female` on hero.py/preview.py wears a loadout on the other body; the loadout's `body`
only applies to its own base, `"bodies": {"base_female": {...}}` holds the overrides for the other.

## Hair and beards (`forge/groom.py`, `forge/hair_cards.py`, `hair.py`)

Real hair is groomed, not modelled, with Blender's own **Procedural Hair Nodes** (Essentials
library, CC0, shipped inside `bpy` at `datafiles/assets/nodes/procedural_hair_node_assets.blend`):

1. **Scalp** - the body's rest mesh cut to a zone (`scalp`, `top`, `sides`, `beard`) with a soft
   `density` edge (blurred over 3 edge rings) so hairlines are broken, never a cut line, and polar UVs
   round the crown (no seam where hair grows).
2. **Guides** - a few hundred, spread evenly, combed by the style's flow field over the skull at the
   hair's own height, then falling under gravity; long hair falls over anything worn (`collide`: cape,
   collar, pauldrons) instead of through it.
3. **Children** - the node stack on the Curves object: Attach to Surface -> Interpolate (density
   masked by `density`) -> Clump (centres picked among the children: Existing Guide Map off) -> Frizz
   -> Noise -> Shrinkwrap (nothing left under the skin) -> Set Profile. 50k-180k strands, < 1 s.
4. **Look** - Principled Hair: melanin from the spec colour, darker roots, `grey` share of white
   strands (salt and pepper; default from `age`); pale colours (silver, white) are coloured directly
   with a cool grey and dark roots, since low melanin reads straw-blond under fire light.

| Style (body knob `hair`) | What |
|---|---|
| `buzz` | clipper cut, ~6 mm, scalp showing through |
| `shaved_sides` | high-and-tight: 3 mm sides and back, a few cm of messy top swept back |
| `crop` | short soldier's crop, ~2 cm, pushed forward |
| `slick` | greasy, combed straight back; `hair_len` (m) lets it hang past the nape (Gravewarden) |
| `long_greasy` | lank, unwashed, middle parting, falling behind the ears to the shoulders |

Beards (body knob `beard`): `stubble` (2 mm), `full` (scraggly, `beard_len`, default 6 cm), `none`.
Body knob `grey` 0..1 overrides the white share. `hero.py` grows the groom for any of these (strands
in key art); `--cards` renders the game version instead.

**Game version** (`hair.py`): the same groom becomes the usual real-time set-up - a scalp **shell**
with a tiling short-hair texture (buzz, fades, stubble, and under every long style so gaps show hair,
not skin) plus **alpha cards** laid along the groom's guides (flat on the head, smooth outward
normals), both textured from images *rendered from strands* (an 8-lock atlas and a wrap-around tile,
per colour). Alpha clip 0.5 (glTF MASK), double sided, ~1-2.2k tris per piece, one GLB per piece on
the `head` bone so hair and beard swap like any item:

```bash
$PY scripts/warfare-forge/hair.py                                   # every style + beard, both bodies
$PY scripts/warfare-forge/hair.py --style long_greasy --beard none --base base_female --preview /tmp/h.png
```

Writes `items/hair_<style>[@base_female].glb` and `items/beard_<kind>[@base_female].glb`.

## Spec kinds

- **base**: `body` numbers (see `body.DEFAULT_BODY`: height, bulk, shoulders, hunch, gaunt, arm_len,
  hand, head, jaw, claws, finger_len, asym, seed, plan "brute"), `materials`, `outfit` (body region ->
  material: head, neck, torso, hips, upper_arm, forearm, hand, thigh, shin, foot), `gear`.
- **item**: `slot`, `materials`, `garment` (regions of the body surface pushed out as clothing),
  `gear` (hard pieces from `forge/gear.py`), `variants` (skins: material overrides), `texture`, `tris`,
  and optionally `game` (see "Game budget" below).
- **character**: everything of base + item in one mesh, plus `clips`: soldier, zombie, brute, ghoul.
- **gun**: parametric parts; styles listed at the top of `forge/guns.py`.

Materials: `kind` (fabric, camo, leather, rubber, skin, zombie_skin, flesh, metal_painted, gunmetal,
polymer, wood, cloth_torn, bone, eyes_glow), `color` (hex or a `mats.PALETTE` name), `color2`/`color3`
(camo), `wear`, `dirt`, `blood` (0..1), `scale`, `emit`.

## Add a new kind of piece

Write `def g_<name>(ctx, p)` in `forge/gear.py` returning `[(mesh_object, bone_name), ...]`. Place
it from `ctx.J` (joints), `ctx.girth(z)` (torso cross-section), `ctx.limb(a, b, t)` (limb radius),
`ctx.head_c`, and take materials with `ctx.mat(key)`. Build shapes with `forge/shapes.py` (box, cyl,
sphere, torus, solidify). It is then usable as `{"type": "<name>", ...}` in any spec.

## Conventions (the game depends on these)

- Metres, Blender Z up, figures face -Y (glTF +Z). Bone names: root, hips, spine, chest, neck, head,
  shoulder/upper_arm/forearm/hand .L/.R, thigh/shin/foot/toe .L/.R, gun, weapon. Never rename them.
- `weapon` is the gun socket. Guns: origin at the grip, barrel -Y, sockets `socket_optic`,
  `socket_muzzle`, `socket_under`, `socket_mag`, `socket_offhand`.
- Budgets: player body 6.5k tris, items 0.2–3.5k, walker ≈5k, brute/ghoul ≤ 8k, guns ≤ 3.5k,
  attachments ≤ 600. GLBs: characters ≤ 450 KB, items ≤ 200 KB, guns ≤ 120 KB after compression.
- **Skin sets swap per slot.** The Gravewarden is split into ten items (`specs/items/gravewarden_*.json`,
  slots torso, vest, shoulders, arms, hands, legs, knees, feet, cape, belt), each tagged `"set": "gravewarden"`;
  any piece can go on any loadout (see `specs/loadouts/soldier_gravewarden_mix.json`). Ordinary item budgets apply
  per piece. New slots: `shoulders`, `arms`, `cape`. Heads: `gravewarden_helm` (iron half-helm, bone-spike
  crown, bone face guard; gear `necro_helm`) and `gravewarden_helm_cowl` (deep hood over the face guard).
  Measured 2026-12-18 (tris / KB): mail 2.2k/115, chest 5.5k/221, pauldrons 2.9k/151, arms 1.9k/142,
  gloves 0.5k/29, legs 3.5k/148, greaves 2.0k/126, boots 1.5k/171, cape 1.8k/66, belt 1.5k/146,
  helm 3.0k/103, cowl 3.0k/54. The larger pieces carry a `game` block (colour 384-512, normal 256-384).
- **Chest exception:** a bone-cage chest (`gravewarden_chest`, slot vest, collar and back vertebrae
  included) may run to 6k tris and 240 KB: it is the set's focal piece and replaces the collar and
  back pieces a kit would otherwise wear. Every other piece keeps the item budget.
- `forge/export.py` runs `mesh.validate()` before export: decimation and welding leave duplicate
  faces (the exporter used to warn "Mesh ... is not valid"); they are now removed and logged.
- **Hero armour budget** (legacy, one item that fills torso, arms, hands, legs, feet and back at once, like
  the Gravewarden set): ≤ 14k tris, ≤ 600 KB, maps colour 768 / normal 512 / roughness 256. It
  replaces six or seven ordinary slots (6 × 200 KB), so it still costs less than a full kit of
  separate pieces. Gravewarden today: 13.6k tris, 561 KB (was 881 KB): mesh ≈ 245 KB, colour 209,
  normal 70, roughness 24, specular 6. The next saving is the mesh (half the file): fewer split
  vertices in `forge/armour.py`, not more texture cuts.

## Game budget (`"game"` in an item spec)

```json
"game": {"color": 768, "normal": 512, "rough": 256, "tris": 9000}
```

- `color` / `normal` / `rough`: map sizes in pixels (default: `texture`, `texture`, `texture / 2`).
  With a `game` block every map is baked at twice its size and filtered down, so detail finer than a
  texel (mail rings, grain) averages out instead of aliasing into noise that costs bytes and shimmers.
  768 colour looks the same as 1024 at the game camera and in close-ups; 512 colour loses the grime.
- `tris` (optional): keep the full mesh as a high-poly source, decimate the game mesh to this and bake
  every pass high to low, so the lost geometry survives in the normal map. Good for solid, bulky
  shapes. Do not use it on plate armour: collapse decimation shreds thin lames, fins and cape edges
  (tried on the Gravewarden at 6.5k: holes and faceting), and no normal map brings a silhouette back.

## Textures and specular

Compression (`forge.py`) turns every texture into lossy WebP (`EXT_texture_webp`, quality 80;
three.js reads it natively), then meshopt-compresses the geometry. A GLB built with `--no-compress`
keeps lossless PNGs and is only for inspection.

glTF's default reflectance is 4%, which puts a white veil over black cloth and dark leather. The baker
reads each material's own `Specular IOR Level` (`mats.SPEC`: fabric 0.1, leather 0.3, bone 0.35 ...),
bakes it into a small `_spec` map, and export writes `KHR_materials_specular` pointing at it
(`specularTexture`, alpha = specularFactor). three.js then loads the item as a
`MeshPhysicalMaterial` with `specularIntensityMap`; nothing to do in game code.

Real surface detail: `forge/texlib.py` layers one CC0 scan per material kind (`texlib.json`: Poly
Haven id, licence, strength, tile) under the procedural look: the scan's grain, roughness and height
modulate ours, the kind keeps its tint, wear and dirt. Fetch once with `$PY scripts/warfare-forge/forge/texlib.py`
(it also fetches on first use) into `.texcache/` (git-ignored). Offline it falls back to procedural;
`FORGE_TEXLIB=0` turns it off for before/after renders. Only CC0 sets go in `texlib.json`.

## Equipping in Three.js

```ts
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const player = SkeletonUtils.clone((await loader.loadAsync('assets/warfare/models/characters/player.glb')).scene);
const skeleton = (player.getObjectByProperty('type', 'SkinnedMesh') as SkinnedMesh).skeleton;
const bones = new Map(skeleton.bones.map(b => [b.name, b]));

function equip(itemScene: Object3D): void {       // an items/<id>.glb scene
  itemScene.traverse(o => {
    if (!(o as SkinnedMesh).isSkinnedMesh) return;
    const m = o as SkinnedMesh;
    const mapped = m.skeleton.bones.map(b => bones.get(b.name)!);
    m.bind(new Skeleton(mapped, m.skeleton.boneInverses), m.bindMatrix);
    player.add(m);                                  // the item's own armature is not needed
  });
}
// Guns: player.getObjectByName('weapon')!.add(gunScene); gunScene.rotation.x = -Math.PI / 2;
// Shadows: set light.shadow.normalBias ≈ 0.02 or skinned meshes show stripe acne.
```

## The asset library (one place for every asset)

Every asset, environment pieces, items, skins, characters, guns and attachments, is listed in
`library/registry.json` (generated; never edit by hand). Agents and people use the same library:

```bash
python3 scripts/warfare-forge/assets.py search crate open          # find (words match id, tags, category, about)
python3 scripts/warfare-forge/assets.py get crate_wood             # files, parts, lineage, resolved spec
python3 scripts/warfare-forge/assets.py tree wall_brick            # an asset and every variant made from it
python3 scripts/warfare-forge/assets.py derive crate_wood crate_wood_bloody --ops '[{"materials": {"wood": {"blood": 0.7}}}]' --tags blood --about "..."
python3 scripts/warfare-forge/assets.py build crate_wood_bloody    # GLB + thumbnail, registry refreshed
python3 scripts/warfare-forge/assets.py index                      # after adding or editing specs by hand
```

The **`warfare-assets` MCP server** (`mcp_server.py`, registered in the repo's `.mcp.json`) gives any
agent the same verbs as tools: `search_assets`, `get_asset`, `asset_tree`, `list_categories`,
`list_pieces`, `derive_asset`, `build_asset`. Search before you make anything; derive from the
closest asset instead of starting over.

**Variants** are specs with `"from": "<parent id>"` and `"ops"`, applied in order:
`{"remove": [parts]}`, `{"keep": [parts]}`, `{"params": {...}}`, `{"materials": {key: {...}}}`,
`{"scale": [x, y, z]}`, `{"seed": n}`, `{"texture": n}`. Tags add up; any other top-level key
(about, category, solid, light) replaces the parent's. The crate without its lid is
`{"from": "crate_wood", "ops": [{"remove": ["lid"]}]}`. Part names are in `get_asset` (`parts`).

## Environment kit (the Ashfall city)

`specs/env/*.json` (kind `env`) build city pieces from the piece types in `forge/env.py`: `wall`,
`wall_post`, `slab`, `crate`, `ammo_box`, `barrel`, `sandbags`, `car`, `lamp`, `brazier`, `debris`,
`rubble_heap`, `barricade`, `jersey`, `dumpster`, `tyres`, `tree_burnt`, `bollard`. Materials come from
`forge/env_mats.py` (brick, plaster, concrete, asphalt, paving, rust, burnt, glass, glow, soil, plus
every kind in mats.py). Output: `src/assets/warfare/models/env/<id>.glb`.

Conventions the district builder and the game rely on:
- One map tile = 2 m. A piece's origin is the centre of its tile, on the ground. Scale 0.5 in the
  game's tile units, like the characters.
- Walls run west to east along X. Corners, T-junctions and wall ends are a `*_post` on the tile
  centre plus `*_arm` pieces (half a tile, centre to the east edge) turned toward each neighbour.
- `solid` says how the sim treats the tile: `"wall"`, `"crate"` (low cover) or null (walk-through).
- `light` gives a point light for anything that glows: colour, position in the piece, range (m).

```bash
$PY scripts/warfare-forge/forge.py scripts/warfare-forge/specs/env/*.json      # build the kit (~3 min, 3 at a time with xargs -P 3)
$PY scripts/warfare-forge/env_preview.py --sheet /tmp/kit.png                  # thumbnails (catalogue/) + contact sheet
```

## Districts

`specs/districts/<id>.json` dress a region of the **real** Ashfall map (the sim's own `map.ts`, run
with the game seed) with the kit: which walls, ground, crates, rubble and dressing (lamps, wrecks,
junk, debris, braziers) and the night mood.

```bash
$PY scripts/warfare-forge/district.py scripts/warfare-forge/specs/districts/old_town.json \
    --render /tmp/old_town.png --zoom 31,31,20       # zoom: tile x, tile y, tiles across (the game shows ~24)
```

It writes `library/districts/<id>.json`, the layout the game can load: `pieces` [{asset, tx, ty,
rot (degrees, counter-clockwise from above), dx, dy (tiles)}] and `lights` [{tx, ty, h, color,
range}] in tile units. Needs Node (esbuild via npx) to read the map.

## Quality bar

Render a preview of anything you add (`preview.py`, and the game-light viewer if you have one) and
look at it before committing. Dark, gritty, worn, readable from the isometric camera: chunky
silhouettes, strong value contrast between pieces, never pale plastic.
