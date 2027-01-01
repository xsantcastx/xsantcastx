# realms3d: assets for Eclipse Realms in 3D

Makes `src/assets/realms3d/`. The site never loads anything from this folder.

    cd scripts/realms3d && npm i
    node models.mjs [name ...]   # Poly Haven CC0 models listed in models.json
    node trees.mjs               # trees.json, baked with ez-tree (MIT)
    # the picture stacks for walls and roofs come from surfaces.json, packed by scripts/warfare-world/surfaces.py

Only CC0 sources or our own work. Downloads are cached in the temp folder, or in `POLYHAVEN_CACHE`.
