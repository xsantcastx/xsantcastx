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

## Make things

```bash
PY=/tmp/bpyenv/bin/python
$PY scripts/warfare-forge/forge.py scripts/warfare-forge/specs/items/helmet_combat.json   # one piece + its skins
$PY scripts/warfare-forge/forge.py scripts/warfare-forge/specs/**/*.json --attachments    # everything (~6 min)
$PY scripts/warfare-forge/preview.py scripts/warfare-forge/specs/loadouts/soldier.json /tmp/soldier.png --clip aim
```

Output goes to `src/assets/warfare/models/`:

| Folder | What | From |
|---|---|---|
| `characters/player.glb` | the base body every player spawns in (undershirt, shorts, socks, hair) with all soldier clips | `specs/players/base.json` |
| `items/<id>[_<skin>].glb` | one equippable piece per file, each skin its own file | `specs/items/*.json` |
| `characters/<id>.glb` | all-in-one NPCs and the undead (walker, brute, ghoul) with their clips | `specs/characters/*.json` |
| `guns/<id>.glb`, `guns/attachments/<id>.glb` | guns with socket empties, attachments | `specs/guns/*.json`, `forge/guns.py` |

`specs/loadouts/*.json` are presets (base + items + chosen skins) for bots, previews and starter kits.

## Spec kinds

- **base**: `body` numbers (see `body.DEFAULT_BODY`: height, bulk, shoulders, hunch, gaunt, arm_len,
  hand, head, jaw, claws, finger_len, asym, seed, plan "brute"), `materials`, `outfit` (body region ->
  material: head, neck, torso, hips, upper_arm, forearm, hand, thigh, shin, foot), `gear`.
- **item**: `slot`, `materials`, `garment` (regions of the body surface pushed out as clothing),
  `gear` (hard pieces from `forge/gear.py`), `variants` (skins: material overrides), `texture`, `tris`.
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

## Quality bar

Render a preview of anything you add (`preview.py`, and the game-light viewer if you have one) and
look at it before committing. Dark, gritty, worn, readable from the isometric camera: chunky
silhouettes, strong value contrast between pieces, never pale plastic.
