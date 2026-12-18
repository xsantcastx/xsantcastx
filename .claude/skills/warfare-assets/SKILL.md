---
name: warfare-assets
description: Find, reuse, copy-and-edit or build any XsantcastX Warfare asset (city walls, ground, props, lights, clothes, characters, guns) and dress Ashfall districts, through the one shared asset library.
---

# Warfare asset library

Every Warfare asset lives in one library: specs in `scripts/warfare-forge/specs/`, game files in
`src/assets/warfare/models/`, and the index `scripts/warfare-forge/library/registry.json`.
Read `scripts/warfare-forge/README.md` (sections "The asset library", "Environment kit", "Districts").

## Always

1. **Search first.** MCP tool `search_assets` (server `warfare-assets`, from `.mcp.json`) or
   `python3 scripts/warfare-forge/assets.py search <words>`. Never make what already exists.
2. **Derive, don't start over.** Copy the closest asset into a variant with `derive_asset`
   (or `assets.py derive <parent> <new_id> --ops '[...]'`): remove parts, change params or
   materials, re-seed. Example: crate without lid = `{"from": "crate_wood", "ops": [{"remove": ["lid"]}]}`.
   Part names: `get_asset` → `parts`.
3. **Build and look.** `build_asset` / `assets.py build <id>` writes the GLB and a night-light
   thumbnail in `scripts/warfare-forge/catalogue/<id>.jpg`. Open the thumbnail; iterate until it reads.
4. **New piece type?** Add `p_<name>(ctx, p)` to `scripts/warfare-forge/forge/env.py` returning named
   parts, then a spec in `specs/env/`. New character, clothing or gun: use the warfare-forge skill.
5. **Districts.** `district.py specs/districts/<id>.json --render out.png --zoom tx,ty,tiles` lays the
   kit on the real map and writes `library/districts/<id>.json` for the game.
6. **Houses.** Enterable houses are ASCII prefabs in `specs/prefabs/<id>.json`; `house.py` turns
   one into a layout of interior-kit assets (`library/prefabs/<id>.json`) plus a sized roof and
   renders it (`--render out.png [--roof]`). README section "House interiors and prefabs".
7. Ship: `python3 scripts/warfare-forge/assets.py index`, re-run `catalogue.py`, commit specs + GLBs +
   registry together. Original art only; nothing bought or downloaded.

Setup for building (once): `python3 -m venv /tmp/bpyenv && /tmp/bpyenv/bin/pip install bpy pillow`
(set `WARFARE_BPY` if the venv lives elsewhere). Search, get and derive need only plain Python.
