# The pro character and environment pipeline, mapped onto the Forge

How studios build game-ready characters and props at Diablo 2 Resurrected / AAA quality, which of
those steps the Forge already does, which it is missing, and what to add, in priority order. Every
tool here is free, and every asset we ship must be **CC0** (or code we write). Researched 2026-12-18.

**The big change:** stop hand-building the parts the open-source world already solved. Use
**MPFB2** (MakeHuman for Blender) for the human bodies, its clothes-fitting for "body wrap", and
CC0 texture libraries for surfaces. Keep the Forge for what it is good at: specs, gear, guns, the
city kit, baking, budgets and export.

## 1. The pro pipeline in one page

| # | Step | What studios do | Key rule |
|---|---|---|---|
| 1 | Concept lock + tech brief | silhouette, proportions, budgets per LOD, texture count, material slots, skeleton | decide budgets before modelling |
| 2 | High-poly sculpt | anatomy, folds, damage, engraving at millions of polys | lock it before retopo; changes after are expensive |
| 3 | Retopology | clean low-poly built for deformation | edge loops at joints; modular vs one-piece decided early |
| 4 | UVs | even texel density, hidden seams, padded islands | one texel density per character class |
| 5 | Bake | high -> low: normal, AO, curvature, ID | check the bake twice: in the tool and in-engine light |
| 6 | PBR texturing | albedo, roughness, metal, AO from smart materials | fix bad bakes by re-baking, never by painting over |
| 7 | Master materials | one parameterised master, many instances | each material slot is a draw call |
| 8 | Modular outfits + body shapes | one skeleton, one base topology; clothes conform to every body (Character Creator "Body Wrap", MetaHuman) | garments carry weights + shape keys transferred from the body |
| 9 | Hair | strands groomed, then baked to hair cards (alpha strips) | cards for games; strands only for renders |
| 10 | Face | blend shapes / face rig, eyes, teeth, brows | separate eye/teeth meshes, morphs authored at rig time |
| 11 | Rig + skin | consistent bone names, clean weights, range-of-motion test | root at origin; names stable for retargeting |
| 12 | LODs | hand-made for heroes, auto for crowds | check transitions at the real camera distance |
| 13 | Lighting the dark scene | key + rim + fill, AO, tone mapping | readability first: value contrast between figure and ground |
| 14 | Import gate | budgets, normals, slots, morphs, LODs checked automatically | a script, not a person |

## 2. Where the Forge stands

| Step | Forge today | Status |
|---|---|---|
| Tech brief + budgets | README budgets (tris, KB, map sizes), JSON specs | **done** (add one brief per character class, see P7) |
| High-poly sculpt | code-made shapes + a light "sculpt pass" in `forge/armour.py` | **weak**: no real anatomy, faint engraving |
| Retopology | models are built low-poly directly | ok for hard surface; **missing** for organic |
| UVs | `bake.unwrap` + repack | **done** |
| Bake | `forge/bake.py` (one texture set, WebP, metallicRoughness written) | **done** for low->low; **missing** high->low |
| PBR texturing | procedural materials in `mats.py` / `env_mats.py` (wear, dirt, blood) | **weak**: no photo-sourced detail |
| Master materials | material `kind`s + `variants` (skins) act as master + instances | **done** |
| Modular outfits on one skeleton | items re-bound by bone name in Three.js | **done** |
| Body shapes + gear fitting | one hand-built body (`forge/body.py`), garments pushed out of its surface | **missing**: no female, no fitting to other shapes |
| Hair | `forge/groom.py` strand grooms on Blender's CC0 hair nodes; `forge/hair_cards.py` shells + cards rendered from them (README "Hair and beards") | **done** (first pass) |
| Face | `forge/face.py` code-built face | **weak** (owner: "face still needs a lot of work") |
| Rig + skin | `forge/rig.py` heat weights with envelope fallback | **done**, fragile on thin bodies |
| Animation | procedural clips in `forge/anim.py`; crouch, prone, crawl and deaths are CC0 Mesh2Motion clips (`forge/mocap.py`) | ok; walk and run still procedural |
| LODs | none | **missing** |
| Dark iso lighting | `forge/stage.py` key-art lights; game lights in the client | partly |
| Import gate | budgets in README, previews | partly (no automatic gate) |

## 3. What to add, in priority order

### P1. MPFB2 base bodies (replaces most of `forge/body.py` and `forge/face.py`)

- **What:** MakeHuman's base mesh: one fixed topology (≈19k verts with helpers), realistic anatomy and
  face, male to female and thin to brute as **targets** (shape keys) from a few macro sliders
  (gender, age, muscle, weight, height, proportions) plus hundreds of detail targets (jaw, nose, eyes).
  It ships rigs with weights already painted, including `game_engine` (53 bones, Unreal-style names:
  `pelvis`, `spine_01..03`, `upperarm_l`, `calf_r`, fingers), `mixamo` and `cmu_mb`.
- **Licence (checked in the repo, 2026-12-18):** assets (base mesh, targets, rigs, weights) **CC0**
  (`LICENSE.ASSETS.md`); MPFB code GPL-3 (`LICENSE.CODE.md`). We run the code as a tool, like Blender;
  the GPL does not cover the models it outputs, and we never ship MPFB code in the game.
- **Scriptable:** yes, `HumanService.create_human()`, `HumanObjectProperties.set_value(...)`,
  `TargetService.reapply_macro_details()`, `HumanService.add_builtin_rig(h, "game_engine")`
  (see `script_samples/` in github.com/makehumancommunity/mpfb2). Needs Blender ≥ 4.2; we run 5.3.
- **Add:** `forge/human.py`: pin an MPFB2 commit, build a body from the spec's `body` knobs (map
  ours to MakeHuman macros), add the `game_engine` rig, rename bones to ours with one fixed table
  (`pelvis`→`hips`, `spine_01`→`spine`, `spine_03`→`chest`, `neck_01`→`neck`, `upperarm_l`→`upper_arm.L`,
  `lowerarm_l`→`forearm.L`, `calf_l`→`shin.L`, `ball_l`→`toe.L`, …) so the game and every item keep
  working, then hand off to our bake/export. Fingers come free.
- **Gotcha:** MPFB has a module named `types.py`; never run Python with its folder as the working
  directory or on `sys.path[0]` before the standard library (use `python -I` and add the path late).
- **Not yet run here:** the headless test is the integrator's first job (make male, female, brute;
  export; check verts, bones and a render).

### P2. "Body wrap": clothes that fit every body (MPFB's MHCLO fitting)

- **What:** MakeHuman clothes (`.mhclo`) store each garment vertex as a weighted point on three body
  vertices plus an offset, so a garment follows any body shape, and weights are interpolated from the
  body (`ClothesService.fit_clothes_to_human`, `interpolate_weights`). A **delete group** hides the body
  under the garment (fewer tris, no poke-through). This is the same idea as Character Creator's
  conform / Body Wrap.
- **Our own garments:** `ClothesService.create_mhclo_from_clothes_matching(basemesh, clothes)` turns a
  Forge-made garment into an MHCLO once, on the neutral body. After that it refits to male, female and
  brute automatically. Hard armour plates: parent rigidly to bones (as now); soft gear: MHCLO.
- **Add:** an `item` spec flag `"fit": "mhclo"`; the Forge builds the garment on the neutral body,
  makes the MHCLO, then exports one GLB per body class (or per-shape-key garment, if we keep shape
  keys in the game). Gear stays one file per piece, as today.

### P3. A low-poly in-game body (proxies)

- The full base mesh is over our 6.5k-tri player budget. MakeHuman **proxies** are low-poly bodies
  fitted the same way (MHCLO) and the **system assets** pack (CC0, per the MakeHuman asset-pack list)
  also has eyes, brows, lashes, teeth, tongue. Use a proxy (or our own retopo of the base, saved as a
  proxy) as LOD0 in-game, and bake the full base's detail onto it (P5).
- Checked 2026-12-18: every asset in `makehuman_system_assets` is CC0, including the proxies
  (`male_generic`, `female_generic`, `male_muscle_13290`, `female_muscle_13442`, `proxy741`), skins,
  eyes, teeth, short hair, shoes and `male_worksuit01`. Served from `static.makehumancommunity.org` /
  `files.makehumancommunity.org` (now allowed in the cloud environment).

### P4. Real PBR surfaces from CC0 libraries

- **ambientCG** and **Poly Haven**: thousands of scanned and procedural PBR sets (metal, leather,
  canvas, concrete, brick, asphalt, rust, bone) and HDRIs, all **CC0**, commercial use, no credit.
- **Add:** `forge/texlib.py`: fetch a set by id into a cache, use its albedo/roughness/normal as
  inputs to our existing `mats.py` kinds (tinted, worn, dirtied as now), then bake into our one
  texture set as today. This is the cheapest visible jump for both the soldier and the Ashfall city.
- Hosts `api.polyhaven.com`, `dl.polyhaven.org` and `ambientcg.com` are allowed in the cloud environment.

### P5. High-poly to low-poly baking

- Studios sculpt detail and bake it; we build at game resolution, so surfaces read flat. Add a
  "high" build: subdivide/multires, add code-driven sculpt detail (displacement from noise, folds
  along garment seams, dents, engraving from masks), and bake normal + AO + curvature onto the
  game mesh with Cycles (`bake.py` already does the low->low half).
- Keep the lesson from the necro rounds: **never decimate plate armour**; bake onto an authored low.

### P6. Retopology for organic shapes

- **AutoRemesher 1.0** (MIT since July 2026; command line: `in.obj out.obj` + target quad count)
  for sculpted organic pieces (undead flesh, cloth). Blender's built-in **QuadriFlow** remesh is the
  zero-install fallback. Hard surface stays authored low-poly.

### P7. One tech brief per character class

- A short card per class (player body, item, undead walker, brute, hero skin, gun, env piece):
  tris per LOD, texture size, slots, bones, clips, KB, and the camera distance it is judged at.
  Turn it into an automatic import gate (`npm run studio -- assets check`) instead of README prose.

### P8. LODs for crowds

- Zombies come in crowds; add LOD1 (~50%) and LOD2 (~20%) per character with **meshoptimizer**
  simplify (MIT; already in our `gltf-transform` toolchain) and swap with Three.js `LOD`. Hand-tune
  only hero skins. Check transitions at the real isometric zoom.

### P9. Real motion: CMU motion capture

- The CMU Graphics Lab mocap database is free, including in commercially sold products (you may not
  resell the raw data). MPFB ships a `cmu_mb` rig to retarget onto. Use it for walks, runs, stumbles
  and deaths; keep procedural clips for aim and recoil. Mixamo is free too but needs an Adobe account
  and a browser, so it does not fit a scripted pipeline.

### P10. Hair cards

- DONE (claude/necro-hair): strands from Blender's own CC0 hair node group assets (they ship inside
  bpy), cards + shells generated along the groom's guides with textures rendered from strands. Free
  add-ons (Daniel Bystedt's "hair cards from curves") were read for the method only, not shipped.
  Next: a second card layer and baked AO/depth for long styles, LODs (shell only far away).

### P11. Lighting for dark isometric scenes (game side)

- Key + rim + fill per the Forge stage; in Three.js there is no light linking, so put rim light in
  the material (fresnel term, per-kind strength), keep AO baked, use AgX or ACES tone mapping, cap
  dynamic point lights per view, and set shadow `normalBias ≈ 0.02` for skinned meshes.

## 4. Items, weapons, armour and props: the fast way

How pros make hard-surface items quickly: **mid-poly + trim sheets + tileable materials + a kit of
reusable parts**, and a unique bake only for hero pieces. Our slow loop was making every item a
one-off (own shapes, own UVs, own bake, then many review rounds). Quick wins first.

### Quick wins (days, not weeks)

1. **CC0 tileable PBR library (P4 above)** for every `mats.py` / `env_mats.py` kind: worn painted
   metal, gunmetal, polymer, leather, canvas/webbing, rubber, brick, concrete, asphalt, rust. One
   change lifts every item and every city piece at once. Sources: **Poly Haven** (API at
   `api.polyhaven.com`, files on `dl.polyhaven.org`; assets CC0; the API asks for a unique
   User-Agent and a "Powered by Poly Haven" credit when a product uses the live API, so add it to the
   credits anyway) and **ambientCG** (CC0). Cache the chosen sets in the repo (1K, WebP) so builds stay
   offline and reproducible.
2. **Mid-poly hard surface instead of high-to-low bakes for guns, gear and props:** bevel modifier
   (2 segments, harden normals) + **weighted normals** give the smooth AAA edge highlight with no
   sculpt and no normal bake. Bake only AO/curvature for wear masks. Keep high-to-low (P5) for hero
   skins and organic pieces.
3. **Two trim sheets, made once in the Forge:** `trim_military` (webbing, stitched seams, straps,
   buckles, Velcro, rubber, panel lines, bolts and rivet rows, painted-metal edges) and `trim_city`
   (brick and plaster edges, window frames, pipes, cables, sign borders, metal grating). Each is a
   1024² sheet of horizontal strips, built from the CC0 materials plus code-made bevels/stitches and
   baked once. Items then UV their faces onto strips (a script: "this face loop = webbing row 3")
   instead of getting a unique bake: one shared material for all gear, tiny GLBs, builds in seconds.
4. **Decals for the unique bits:** blood, scorch, unit stencils, numbers, bullet holes as alpha
   quads or a decal atlas (one more CC0-sourced sheet), placed by the spec. Uniqueness without a
   new texture per item.
5. **A parts kit, not one-off shapes:** promote the recurring pieces in `forge/gear.py` and
   `forge/armour.py` to named library parts with sockets (pouches, buckles, straps along a curve,
   rivet rows, plates, rails, grips, magazines, scopes). New items are mostly assembled from parts in
   a spec, and `derive_asset` covers variants. Straps and belts: a curve drawn on the body surface +
   a profile, UV'd onto the webbing trim.
6. **One fixed review shot per class + a reference board:** the same camera, game light and
   reference image side by side, rendered automatically by the gate. One look per change, no
   free-form render rounds.

### CC0 model kits (for blockout and kitbash parts, not finished art)

| Source | Licence | Fit for Warfare |
|---|---|---|
| Poly Haven models (crates, barrels, pallets, furniture, rocks, trees) | CC0 | **good**: realistic, PBR; use for city props after retexturing/decimating to our budgets |
| Quaternius packs (guns, sci-fi, zombies, city, props) | CC0 | low-poly stylised; blockout and proportion reference only |
| Kenney kits (blaster, city, survival) | CC0 | stylised; blockout only |
| OpenGameArt | mixed per asset | only items explicitly marked CC0 |
| Sketchfab "CC0" uploads | per upload | case by case; check the uploader really owns it |

### Speed-up plan for the item pipeline (order of work)

1. `forge/texlib.py` + cached CC0 sets wired into `mats.py` (quick win 1). Owner-visible in one render.
2. Bevel + weighted-normal pass as the default for `gear`, `guns` and `env` hard pieces (quick win 2).
3. `trim_military` and `trim_city` sheets + a `uv_to_trim` helper (quick win 3); move webbing,
   straps, pouches, frames and pipes onto them.
4. Decal atlas + spec field `decals` (quick win 4).
5. Parts kit in the library with sockets (quick win 5), then fixed review shots in the gate (6).

## 5. Licence rules for the studio

| Source | Licence | We may ship it? |
|---|---|---|
| MPFB2 base mesh, targets, rigs, weights | CC0 | yes, no credit needed |
| MakeHuman system assets, Hair 01, Shirts 01, Pants 01, Shoes 01, Hats 01, Equipment 01 | CC0 (asset-pack list) | yes |
| MakeHuman packs marked CC-BY (Hair 02/03, Shirts 02/03, …) | CC-BY | only with a credits entry; default **no** |
| ambientCG, Poly Haven textures, HDRIs and models | CC0 | yes (credit Poly Haven if we use its live API) |
| Quaternius, Kenney | CC0 | yes, but stylised: blockout only |
| CMU mocap | free incl. commercial products, no raw resale | yes, as baked clips |
| MPFB2 code, Blender, QuadriFlow | GPL | use as tools only; outputs are ours |
| AutoRemesher 1.0, meshoptimizer, glTF-Transform | MIT | yes |
| Paid add-ons, Superhive/Blender Market, Character Creator, Mixamo | paid or account-bound | no |

Rule of thumb: **CC0 or our own code for anything that ships**; record the source and licence of every
imported asset in its spec (`source`, `licence`) so the library can list them.

## Sources

- MPFB2 repo and licences: https://github.com/makehumancommunity/mpfb2 (`LICENSE.ASSETS.md` CC0, `LICENSE.CODE.md` GPL-3)
- MakeHuman licence: https://static.makehumancommunity.org/about/license.html
- MakeHuman asset packs and their licences: https://static.makehumancommunity.org/assets/assetpacks/index.html
- MPFB 2 overview: https://www.cgchannel.com/2025/03/check-out-open-source-blender-character-generation-plugin-mpfb-2
- UE5 character pipeline (owner's link): https://nastyrodent.com/3d-character-pipeline-unreal-engine-5/
- Character Creator conforming clothes: https://manual.reallusion.com/Character-Creator-4/Content/ENU/4.0/08_Cloth/Conforming_Clothing.htm
- AutoRemesher goes MIT: https://digitalproduction.com/2026/07/28/autoremesher-final-goes-mit.md
- Poly Haven licence: https://polyhaven.com/license · Poly Haven API terms: https://polyhaven.com/our-api · ambientCG: https://ambientcg.com
- Quaternius licence: https://quaternius.com/packs/fantasypropsmegakit.html · Kenney: https://kenney-assets.itch.io/blaster-kit
- Weapon and prop workflow: https://80.lv/articles/building-weapons-and-props-for-games · trim kits: https://medium.com/gametextures/unique-uvs-be-damned-make-art-quickly-with-trim-kits-full-tutorial-assets-included-2870dab5c56a
- CMU mocap: https://mocap.cs.cmu.edu/resources.php
- Hair cards from curves (method only): https://www.cgchannel.com/2024/03/daniel-bystedts-free-blender-add-on-creates-hair-cards-from-curves
