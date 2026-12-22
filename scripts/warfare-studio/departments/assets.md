# Assets playbook

**Owns:** every 3D model in the game, made from code with the Warfare Forge (headless Blender). Nothing
bought, no outside artists. The Forge lives in `scripts/warfare-forge/` and is owned by its own thread;
its own skill (`warfare-forge`) and README are the full guide. The studio only fronts it.

**Spec:** a JSON file per model in `scripts/warfare-forge/specs/` (players, items, characters, guns, loadouts), built into
`src/assets/warfare/models/` as compressed GLBs.

**Commands**
- `npm run studio -- assets list` lists every spec and whether its model is built.
- `npm run studio -- assets build <spec.json ...> [--attachments]` builds through the Forge (needs its
  Python venv with `bpy`; set `FORGE_PYTHON` if it lives elsewhere).

**Gate:** `forge`: every spec is valid JSON with a unique id, and every shipped model traces to a spec
(`<id>.glb`, or `<id>_<skin>.glb` for items) or the attachment list, so it can always be rebuilt.

**Done when:** the model is built from a spec, previewed under game lighting, and its render is in the PR.

## Sounds

Sounds follow the same rule as models: a recipe in, files out, nothing bought. Recipes, build command and how to
add one: `scripts/warfare-sound/README.md`. Gate `sounds` checks recipes, files, the client's table and the size.
