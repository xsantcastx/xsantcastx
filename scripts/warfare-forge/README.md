# Warfare Forge: our own 3D model maker

Every 3D model in XsantcastX Warfare is made here, from code: soldiers, the undead, guns,
attachments, clothes and armour. Nothing is bought; free CC0 assets and open-source tools are used where they save time (owner, 2026-12-18; licence rules in PIPELINE.md).
A short JSON spec goes in; a game-ready GLB comes out (skinned, animated where it moves, one baked
texture set on one master-material instance, meshopt-compressed), plus LOD1 and LOD2 on request. The
bake is the studio-standard high-to-low one: see "Bake pipeline" and the per-type "Tech briefs".

**Read [PIPELINE.md](PIPELINE.md) first:** how pro studios build characters, items and props, what the
Forge already does, what it is missing, and the free CC0 tools and libraries we use instead of
rebuilding them (MPFB2 bodies, clothes fitting, Poly Haven / ambientCG materials, trim sheets).

## Setup (once per machine)

```bash
python3 -m venv /tmp/bpyenv && /tmp/bpyenv/bin/pip install bpy   # Blender 5.3 as a module, Python 3.13
```

Node is needed for compression and LODs (`npx @gltf-transform/cli@4` and `npx gltfpack`, both MIT,
fetched on first use).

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
$PY scripts/warfare-forge/forge.py scripts/warfare-forge/specs/characters/walker.json --lods            # + walker_lod1/2.glb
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
normals), both textured from images *rendered from strands* (an 8-lock 512 atlas and a 128 wrap-around tile, rendered at 2x and filtered down; a spec "game": {"color", "tile"} changes them;
per colour), 28-151 KB per GLB. Alpha clip 0.5 (glTF MASK), double sided, ~1-2.2k tris per piece, one GLB per piece on
the `head` bone so hair and beard swap like any item:

Specs: `specs/items/hair_*.json`, `beard_*.json` (`"kind": "hair"`, no `inv`: hair is a look, not
loot; `style` or `beard`, `hair_len`, `colour`, `grey`, `variants` for colours, `bases`, `tucked`).

```bash
$PY scripts/warfare-forge/hair.py                                   # every hair/beard spec, every base
$PY scripts/warfare-forge/hair.py specs/items/hair_slick.json --bases=base --preview=/tmp/h.png
$PY scripts/warfare-forge/forge.py specs/items/hair_slick.json      # the same through the front door
```

Writes `items/<id>[_<variant>][_tucked][@base_female].glb`. **Tucked**: long styles also build a copy
that stops at the collar line; the game shows it while a cape or a high collar is worn, so cards never
poke through them (strand hair in hero.py instead falls over the cape: it collides with worn gear).
Pale hair: hero.py lowers the stage's hair rims to 0.22 by default (env `FORGE_HAIR_RIM` overrides),
and the head key light skips the hair (it flattened strands into a bright cap).

## Spec kinds

- **base**: `body` numbers (see `body.DEFAULT_BODY`: height, bulk, shoulders, hunch, gaunt, arm_len,
  hand, head, jaw, claws, finger_len, asym, seed, plan "brute"), `materials`, `outfit` (body region ->
  material: head, neck, torso, hips, upper_arm, forearm, hand, thigh, shin, foot), `gear`.
- **item**: `slot`, `materials`, `garment` (regions of the body surface pushed out as clothing),
  `gear` (hard pieces from `forge/gear.py`), `variants` (skins: material overrides), `texture`, `tris`,
  and optionally `game` (see "Game budget" below).
- **character**: everything of base + item in one mesh, plus `clips`: soldier, zombie, brute, ghoul.
- **gun**: parametric parts; styles listed at the top of `forge/guns.py`.

- **character with a `maker`**: not a body in clothes. `"maker": "machines_android"` calls that module's
  `build(spec, ...)`; `"clips_from": "player"` takes the skeleton from that shipped character and copies all of its
  clips into the finished files (rebuild after `clips.py` changes them); `variants` are skins, `<id>_<skin>.glb`.
- **machine**: the robots (`specs/machines/`, `forge/machines.py`): rigid parts on plain bones, one skinned mesh,
  no clips. Each part is made as a low and a high mesh; a leg, wheel or cannon is baked once and copied to its
  other bones. `detail` sizes seams and bolts, `cage` the bake reach (m). Joints: `library/machine_joints.json`.
  Pictures: `machine_pictures.py`. Limits (tris / KB): drone 2.5k/150, mender 4k/250, sentinel 6k/350, colossus 10k/600.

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
  `socket_muzzle`, `socket_under`, `socket_side`, `socket_mag`, `socket_offhand`. `socket_side` is turned 90° about Y
  on long guns (side pieces are built hanging -Z like under-rail ones and land on the right-hand rail), so parent an
  attachment to its socket (`socket.add(att)`), never just copy the socket's position. Pistols put it under the dust cover.
- **In hand, on the ground, at the muzzle.** At the game camera (36–80 px per metre) a real-size gun is a thin dark line
  and every class looks the same, so, as top-down and isometric shooters do, guns are drawn bigger in the hand than in
  the world: each gun spec has `"hold": {"scale": [girth, length, girth]}` (gun-local X, Y, Z; pistol 1.6/1.5 up to
  rifle 1.4/1.15). Apply it to the gun node only while it is held (attachments parented to its sockets scale with it);
  drops, the bag and icons stay 1.0. Every gun GLB has `pose_ground` (lying on its left side, right side up): lay a
  dropped gun with `gun.matrix = spot * inverse(pose_ground.matrix)`. `socket_muzzle` sits on the bore for the flash
  (fire along local -Y); every muzzle attachment carries its own `socket_muzzle` at its tip, so chain the flash there
  when one is fitted.
- **Inventory sizes.** Every gun spec has `"inv": {"w", "h", "slot"}` (cells, columns x rows; slot `gun` or `sidearm`);
  every attachment has its row in `guns.ATTACHMENT_INV` (w, h, mount, fits, slot `attachment`). Rule: pistol 2x1, SMG
  3x2, rifle and shotgun 4x2, DMR, sniper and LMG 5x2; short attachments 1 cell, every scope and can 2x1, every mag 1x2,
  the drum 2x2. The game side (sim/items.ts) owns the final numbers; keep both in step. Model of the scheme:
  Tarkov's per-gun mod slots and fixed item footprints, PUBG's per-class fit lists.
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

## Inventory icons and items.json

Every item spec that can sit in a bag has an `inv` block: `{"w": 2, "h": 3, "stack": 1}` (cells,
columns x rows; optional `slot` to override the spec's, `angle` to override the camera category).
Sizes agreed with the inventory thread (2026-12-18): head 2x2, eyes 2x1, face 2x1, torso 2x3, vest 3x3,
shoulders 2x2, arms 2x2, hands 2x1, belt 2x1, legs 2x2, knees 2x1, feet 2x2, cape 2x3, back 3x3; guns by
class or their spec's inv block (pistol 2x1, smg 3x2, shotgun and assault rifle 4x2, lmg, dmr and sniper 5x2); attachments in
`forge/gun_inv.py` ATTACHMENT_INV (with each one's mount socket and the gun classes it fits; both go into items.json).

```bash
$PY scripts/warfare-forge/forge/icons.py                        # all icons + items.json (~15 s an icon)
$PY scripts/warfare-forge/forge/icons.py gravewarden_chest --sheet /tmp/icons.png
$PY scripts/warfare-forge/forge/icons.py --manifest              # items.json only
```

Icons are `src/assets/warfare/icons/<id>[_<skin>].webp`, 64 px a cell, transparent, rendered from the
item's own game GLB: a fixed ortho angle per category (armour front, head three-quarter, paired arms and
hands as one side, guns side on), framed on the projected bounds, three times larger then filtered down,
warm key, cold rim, weak fill on black. forge.py renders the icons of what it builds (`--no-icons` skips).
`src/assets/warfare/items.json` maps each id to `w, h, slot, stack, glb, glb_female, lods, icon, skins`
(paths relative to `src/`); the game's sim/items.ts catalogue uses the same ids.

## Game budget (`"game"` in an item spec)

```json
"game": {"color": 768, "normal": 512, "rough": 256, "tris": 9000}
```

- `color` / `normal` / `rough`: map sizes in pixels (default: `texture`, `texture`, `texture / 2`).
  With a `game` block every map is baked at twice its size and filtered down, so detail finer than a
  texel (mail rings, grain) averages out instead of aliasing into noise that costs bytes and shimmers.
  768 colour looks the same as 1024 at the game camera and in close-ups; 512 colour loses the grime.
  That is for renders and close-ups. What ships in `models/env` and `models/characters` is capped at 512 by
  `forge.py` (`MAP_PX`; roofs and cars, over 3 m, keep their size): at the game camera, on a 2x screen, the
  two look the same, and a phone holds a quarter of the texture memory.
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

## Bake pipeline: high poly to low poly (`forge/bake.py`)

The same pipeline a UE5 studio runs, in Blender only and with free tools only:

1. **Low poly** = the built model: the mesh the game draws (decimated to `game.tris` when asked).
2. **High poly** (opt in with `"highpoly"`): a copy subdivided with Catmull-Clark (the low mesh's
   sharp edges and open borders creased, so hard edges and hems keep their shape) up to about
   250k tris, then displaced per material kind: ridged **wrinkles** stretched along the body on
   fabric, camo, torn cloth and (less) leather and skin; sparse round **dents** on painted metal,
   iron, gunmetal, polymer and bone; **engraving** (Voronoi cell edges and a wavy scroll groove) on
   the slots you name. Deterministic, so rebuilds and skins match.
3. **Cage**: the low mesh pushed out along its normals by `cage` + the deepest detail. Bake rays
   start on it and look inward. Faces are turned outward first (gear parts often had flipped faces:
   the GLB is double-sided so it never showed, but a cage off them bakes black, inverted normals).
4. **Passes**: normal (tangent), AO and curvature (one emission pass off the high mesh: AO only
   sees the model itself, curvature is Cycles pointiness), material ID, and from the low mesh as
   tuned (or from the high one when decimated): colour, roughness, metal mask, specular, emission.
5. **Pack**: ORM = R ambient occlusion (blurred a little), G roughness, B metal. `export.py` points
   glTF `occlusionTexture` at the same image, so AO costs no extra file. Curvature and ID never
   ship: they drive skins (below). `FORGE_BAKE_DEBUG=/tmp/maps` writes every map as a PNG.

```json
"highpoly": {"wrinkles": 0.004, "dents": 0.003, "engrave": ["plate", "iron"], "engrave_depth": 0.0012,
             "tris": 250000, "cage": 0.008, "ao": 0.08}
```

All keys are optional (metres; defaults in `bake.HIGH_DEFAULTS`). `engrave` takes slot keys or
material kinds. Detail costs bytes: the helmet's normal map went 6 to ~30 KB, so give a detailed item
a `game` block with a smaller normal map (the field jacket: colour 1024, normal 512) to stay in budget.

Free tools checked first: TexTools (GPL, free) and Bake Wrangler bake the same maps, but they are UI
add-ons; Cycles does every pass natively headless (curvature is the same pointiness trick TexTools
uses), so nothing is installed. LODs do use an outside tool, because it is clearly better: below.

## Master material and skins (instances)

Every model wears one master material, `forge_master`: base colour, ORM, normal, plus specular and
emission when present. A **skin is an instance**: per material slot `color`, `wear`, `dirt` params.
After the first bake the Forge keeps the colour, ID, AO and curvature pixels, so a skin that only
changes those params is made in numpy in a second, on the *same* mesh with the *same* normal/ORM maps:

- `color`: exact. Every texel is an affine function of its slot's base colour (tints, mixes, grime
  are), so an item with skins gets one extra colour pass with probe base colours, and the skin's
  texel is solved from the two. A tan helmet made this way matches a full rebake (paint fade, bare
  metal under worn paint and grime all land in the same place).
- `wear` +/-: lighten convex edges (curvature). `dirt` +/-: darken cavities (AO) toward grime.

Anything else (camo `color2`/`color3`, a new `kind`, `blood`, `scale`) changes the surface itself
and is rebuilt and baked as before; force that with `"rebake": true` on the variant. The params ship
as glTF material extras: `{"forge_master": "forge_master", "forge_instance": {"<slot>": {"color", "dirt"}}}`.

## LODs (`forge/lod.py`)

`forge.py ... --lods` (or a `"lods"` block in any spec) writes `<id>_lod1.glb` and `<id>_lod2.glb`
next to LOD0 with meshoptimizer's `gltfpack` (MIT): permissive mode collapses across UV seams (the
plain simplifier stalled at ~80% on the Forge's many seams), an error limit stops it before the
silhouette breaks, items lock their borders so layered pieces never open gaps, and bones, sockets
and the master-material extras are kept. Maps are capped with `gltf-transform resize`.

```json
"lods": {"ratios": [0.5, 0.25], "error": [0.015, 0.03], "maps": [512, 256], "lock_border": false}
```

In Three.js every LOD rebinds to the player skeleton by bone name like LOD0; swap the whole set for
distant figures (crowds, hordes) with `THREE.LOD` or by distance from the camera.

## Tech briefs per character type

One page per type: what the game gets for each. Tris are triangles of the game mesh; maps are pixel
sizes of colour / normal / ORM (AO, roughness, metal); every model ships **one master-material
instance** (one draw call) however many source materials it was built from. All skinned types share
the one skeleton (22 bones: root, hips, spine, chest, neck, head, shoulder/upper_arm/forearm/hand,
thigh/shin/foot/toe .L/.R, gun, weapon), so every piece and every LOD rebinds by bone name.
"Measured" rows are real builds from this pipeline (2026-12-18, compressed GLB).

| Type | LOD0 tris | LOD1 / LOD2 tris | Maps LOD0 (LOD1, LOD2) | Source materials | High poly | GLB budget LOD0 |
|---|---|---|---|---|---|---|
| **Player base body** (`players/base`) | 6.5k | ~3.2k / ~1.6k | 1024 / 1024 / 512 (512, 256) | skin, hair, undershirt, shorts, socks | skin creases (off today) | ≤ 450 KB |
| **Clothing item** (jacket, trousers, shirt) | 0.2–3.5k | 50% / 25% | 512 or 1024 colour, normal ≤ 512, ORM 256 (256, 128) | 1–5 (cloth, trims, pouches) | wrinkles 3–4 mm | ≤ 200 KB per skin |
| **Hard gear** (helmet, plate carrier, pads) | 0.6–3k | 50% / 25% | 512 / 512 / 256 (256, 128) | 2–6 (shell, straps, comms) | dents 2.5–3 mm, engraving on named slots | ≤ 200 KB |
| **Hero set piece** (Gravewarden per slot) | ≤ 3.5k each, ≤ 14k for a full set | 50% / 25% | 768 / 512 / 256 (256, 128) | iron, mail, leather, bone, cloth | engraving on plates, dents on iron (bake only, never decimate plate) | ≤ 200 KB each |
| **Walker** (undead) | ≈ 5k | 50% / ~28% | 1024 / 1024 / 512 (512, 256) | zombie skin, flesh, rags, bone | wrinkles on rags (off today) | ≤ 450 KB |
| **Brute / ghoul** (undead) | ≤ 8k | 50% / 25% | 1024 / 1024 / 512 (512, 256) | as walker | as walker | ≤ 450 KB |
| **Gun** (`specs/guns`) | ≤ 3.5k | 50% / 25% | 512 / 512 / 256 (256, 128) | gunmetal, polymer, wood, paint | dents on furniture (off today) | ≤ 120 KB |
| **Attachment** | ≤ 600 | none (too small to need one) | 256–512 | gunmetal, polymer | none | ≤ 40 KB |

Measured with this pipeline:

| Model | LOD0 | LOD1 | LOD2 | Maps (colour / normal / ORM) | High poly | GLB LOD0 / LOD1 / LOD2 |
|---|---|---|---|---|---|---|
| `helmet_combat` (+ tan, black skins) | 2,046 tris | 1,646 | 1,250 | 512 / 512 / 256 | 132k tris, dents 2.6 mm | 100 / 59 / 37 KB |
| `jacket_field` (+ 3 camo skins) | 3,400 | 1,700 | 850 | 1024 / 512 / 256 | 326k tris, wrinkles 3 mm | 162 / 75 / 44 KB (desert skin 196) |
| `walker` | 5,200 | 2,600 | 1,478 | 1024 / 1024 / 512 | none yet | 386 / 197 / 120 KB |
| `ridgeback` (gun) | 2,830 | 1,354 | 894 | 512 / 512 / 256 | none yet | 74 / 42 / 25 KB |

The helmet's LODs stop early (80%, 61%) because its many small parts each have locked borders; that
is the error limit doing its job, not a bug. AO in the ORM map added ~15 KB to the walker; high-poly
detail moved the helmet's normal map from 6 to 32 KB (still 100 KB of a 200 KB budget).

Rules that go with the briefs:

- **Silhouette is geometry, detail is texture.** Wrinkles, dents, engraving, rivets and stitching
  live in the high poly and arrive as normal + AO; never add triangles for them.
- **Never decimate plate armour** for LOD0 (thin lames shred); LODs are safe because meshoptimizer
  stops at its error limit, so plate keeps more triangles than the ratio asks.
- **Skins are instances.** Recolouring a slot costs no bake and no new normal/ORM; only a new pattern
  (camo colours, a new material kind) is a rebake.
- **One draw call** per piece: one master instance, one texture set. Characters dressed from N
  pieces cost N draws; the base body is always one.
- **Women and men share the skeleton** and these briefs: `players/base_female.json` has the same
  22 bones; every item is built once per base (`items/<id>@base_female.glb`), LODs and skins included.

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
// Guns: player.getObjectByName('weapon')!.add(gunScene); gunScene.rotation.set(-Math.PI / 2, 0, Math.PI);
// Shadows: set light.shadow.normalBias ≈ 0.02 or skinned meshes show stripe acne.
```

## Real motion (`mocap.py`, `forge/mocap.py`, `clips.py`)

Crouch, crouch-walk, prone, crawl and both deaths are real motion from
[Mesh2Motion](https://github.com/Mesh2Motion/mesh2motion-app) (animations CC0 1.0), not hand-posed.

1. `mocap.py /tmp/m2m [clip ...]` turns a source clip into `forge/mocap_data/<clip>.json` (bone turns and
   the pelvis track, no source rig or mesh). Add a line to `CLIPS` there to import another one: the
   library has about 150 (rifle walks, grenade throw, knockbacks, kicks).
2. `forge/anim.stance_clips()` puts it on our rig and adds the rifle: `hold` (shouldered, both hands by
   IK), `carry` (right hand) or `drop`. `lift` tips the back or chin up where the actor stoops.
3. `clips.py [body ...]` bakes them straight into the shipped soldiers and undead in seconds, meshes and
   textures untouched. A full `forge.py` build of a body bakes them too.

Standing, walking and running are recorded too: `idle aim walk run` for soldiers, and for the undead
`idle walk walk2 walk3 run` (`anim.WALKS` says whose; `clips.py` bakes them, so run it after a full build
of an undead body). `mocap.py` clips keep their feet when played at `GAIT`/`DEAD_GAIT` in `client/models.ts`.

`throw` and `swing` (one-handed, `grip` turns the fist so a blade lies along it) come the same way; `butt` is hand-posed.
`crouch crouch_walk crouch_reload prone crawl prone_reload die die_front`: `die` falls on the back,
`die_front` on the face. The undead share both falls, and add `die_blown`, `die_spin` and
`die_drop`, empty-handed (`anim.undead_falls`; heavy bodies go
down slower); the crawler keeps its own. If a walk or crawl changes, measure its pace again (`*_PACE` in
`client/models.ts`) or the feet slide.

## Loot and drops (`specs/loot/`, `forge/loot.py`)

Pickups for the inventory and the world props that hold loot, built like env props (`"kind": "loot"`,
`"piece": "loot_<name>"`, same parts/materials/variants contract) and written to
`src/assets/warfare/models/loot/<id>.glb` (WebP textures, plain geometry: no MeshoptDecoder needed).
Inventory items carry `"inv": {"w", "h", "slot", "stack"}`; the inventory thread owns those numbers
(`src/app/warfare/sim/items.ts`). World props carry `"world": true`. Loose items on the ground reuse
their own GLB lying flat.

Reading rules (how D2R, PoE and Hunt make drops read from far):
- Real proportions, shown bigger: `"scale"` 1.6 (2.0 to 3.0 for tiny things) so a pickup is a readable
  blob at game zoom. Modelled at real size.
- The identity faces up (the camera sees tops): medkit cross, calibre band on the ammo lid, banknotes.
- One loud colour per family: medical red/white, ammo olive + calibre band (pistol yellow, rifle blue,
  shell red, heavy orange), money green, tech black + emissive lens, bounty blood-soaked burlap.
- A distinct outline each, at rest on z = 0, origin at the footprint centre. Budget <= 1.5k tris and
  <= 80 KB (the set is 130 to 830 tris, 22 to 67 KB).

Held, worn and swap pieces: a melee pickup has `items/<id>_held` (g_melee, right fist, "ready" 30
degrees up), a wearable one `items/<id>_worn`; items.json links them as `held` / `worn`. Parts named
`swap_<name>` (wanted poster, bounty board) stay out of the bake as their own mesh + material with a 0..1
UV and the spec's `swap_image` placeholder, so the game can put any texture on them. `"weather"` blocks
(forge/loot.py weather: rust, chips, grime, seep, blood) grit any env, loot or held material.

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

## House interiors and prefabs

Enterable houses (Project-Zomboid style: hide inside, the undead smash doors and windows) are built
from the `interior/*` kit: `floor_wood|tile|carpet` (+ `_half` / `_quarter` for under walls),
`house_wall` (+ `_arm`, `_arm_r`: brick outside, wallpaper on the +Y inside face), `wall_interior`
(+ `_arm`, `_post`), `door_brick` (+ `_open`, `_damaged`, `_broken`, `_boarded_1..3`),
`door_interior` (+ `_open`, `_broken`), `window_brick` (+ `_cracked`, `_broken`, `_boarded_1..3`),
`stairs_wood`, furniture (bed, table, chair, counter/sink, stove, fridge, sofa, bookcase, wardrobe,
rug), clutter and `roof_slate` / `roof_tar`. Damage and barricade states are variants (`state`,
`boards` params; cracked glass is `{"materials": {"glass": {"cracks": 0.9}}}`). Furniture stands
with its back on its tile's +Y edge and faces -Y. `solid`: `"door"` for a closed door (the sim
decides how a zombie breaks it), `"window"` for an empty frame, `"wall"`, `"crate"` or null.

To make a new house prefab:

1. Write `specs/prefabs/<id>.json`: `{"kind": "prefab", "id", "about", "rows": [...], "roof":
   "roof_slate", "seed", "pitch"}`. Rows use the sim's legend (row 0 north, 1 char = 1 tile):
   `#` wall, `+` partition, `D` door, `W` window, `.` floor, `S` stairs, `b t c o s h w f` = bed,
   table, counter, stove, sofa, shelf, wardrobe, fridge. If `src/app/warfare/sim/houses.ts` defines
   the same id, its plan wins.
2. `python3 scripts/warfare-forge/house.py specs/prefabs/<id>.json` writes
   `library/prefabs/<id>.json` (pieces with `layer` floor | wall | furniture | clutter | roof, in the
   district format) and `specs/env/roof_<id>.json` (the roof sized to the footprint); build that roof
   with `assets.py build roof_<id>`.
3. Look at it: `$PY scripts/warfare-forge/house.py specs/prefabs/<id>.json --render out.png` (night,
   roof off, near walls cut low) and again with `--roof`.

## Armour tiers (`forge/tiers.py`)

Every armour slot comes in three tiers, so a player reads an enemy's protection at a glance, the way
Tarkov's armour classes, The Division's gear and Hunt's kits do:

1. **Coverage grows with the tier.** Tier 1 covers the vitals, tier 2 adds plates and pads, and tier 3
   closes the gaps (visor, nape, collar, groin, shoulders, shins). At isometric zoom the silhouette shows the tier.
2. **The material climbs.** Tier 1 is cloth and polymer, tier 2 is painted plates, tier 3 is thick
   chipped steel.
3. **The icon is stamped.** A spec's `"tier": 1-3` puts 1-3 bars in the icon's top-left corner, and
   items.json carries `tier`.

| Slot (grid) | Tier 1 | Tier 2 | Tier 3 |
|---|---|---|---|
| head (2x2) | `helmet_bump` | `helmet_combat` | `helmet_heavy` (visor `up`/`down`) |
| vest (3x3) | `vest_soft` | `plate_carrier` | `plate_heavy` |
| torso (2x3) | `jacket_field` | `smock_padded` | `shirt_ballistic` |
| legs (2x2) | `trousers_cargo` | `trousers_armoured` | `legs_heavy` |

The ids, rarities and armour numbers live in the sim (`src/app/warfare/sim/items.ts`), and worn armour
caps at 100. The loadouts `soldier_tier1..3` wear one whole tier. `tiers._limb_plate` puts a curved
plate on any limb, ray cast to the body. Measure it mid-segment, because near the joints the ray
runs into the pelvis. In hero renders, an item spec with `"rim": "low"` gets the weak rim share that
feet and knees get, because big curved leg plates mirror the cold rims as white.

## Quality bar

Render a preview of anything you add (`preview.py`, and the game-light viewer if you have one) and
look at it before committing. Dark, gritty, worn, readable from the isometric camera: chunky
silhouettes, strong value contrast between pieces, never pale plastic.
