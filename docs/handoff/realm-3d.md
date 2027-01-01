# Eclipse Realms in real 3D

**Owner, 2027-01-01:** the old look had to go ("i hate it"); the target is the mood, light and materials of the Diablo II:
Resurrected pictures he sent, with our own original characters, names and art. He asked to keep looping until it is right.

## What it is

A third way to draw the same world. The simulation (`src/app/play/td/td-engine.ts`) did not change: `src/app/play/realm3d/`
reads the level, the figures and the lights each frame and draws them with Three.js. Whatever has no model yet (names, bars,
effects, some small things) is still painted by `drawIso(real)` on the transparent canvas above it.

| File | Draws |
| --- | --- |
| `realm-view.ts` | the scene, moon, sun, the Keeper's own light, bloom, colour grade, and the step-down on slow devices |
| `ground.ts`, `scatter.ts` | blended ground, grass, stones, trees |
| `walls.ts`, `mason.ts`, `buildings.ts` | cave rock, built walls, houses, and every prop (`SIMPLE` table) |
| `people.ts`, `skeleton.ts` | the Keeper, townsfolk, creatures |
| `magic.ts`, `gore.ts`, `flames.ts` | spell sparks and light, blood, fire |
| `see-through.ts` | fades what stands between the lens and the Keeper |
| `frame.ts` | what the engine hands over each frame |

Units: `U = 1/20` metre per world pixel, a tile is 0.8 m. Assets are in `src/assets/realms3d/`, all CC0 (Poly Haven) or our own;
people and some creatures reuse Warfare's models. `scripts/realms3d/` fetches and shrinks them (see its README).

## Who gets it

`td-artopt.ts`: `eclipse-td-graphics` is `real`, `iso` or `classic` (Account & settings, EN + ES). With nothing chosen, a device
with WebGL2 on a real graphics card gets `real`; automated browsers and software drawing get the older view. A stored `iso` or
`classic` is kept. While models load the screen is dark with an ember, for at most 12 s, then the older view until they arrive.

`RealmView.keepPace` takes the middle frame time of each batch: over 42 ms it drops shadows from the hero's light, then bloom and
shadow detail, then resolution; at the last step, over 70 ms hands back to the older view for the visit.

## Looking at it

`/play?artopt=real&hour=21&weather=clear` forces it, at full quality, even without a graphics card (2 to 3 s a frame).
`window.__realReady` says everything has loaded; `__tdArt.wound(n)` wounds the nearest creatures.

## Known gaps

- Speed on a real graphics card or phone has never been measured here: only the step-down was tested.
- Pets, `stain` and `rime` are still pixel art. The hero does not change shape by calling.
- Up close, figures have less detail than the reference.
- Loot plates, icons and windows belong to the interface work (PR 194).
- `e2e/market-presentation.spec.ts` fails on main too: its selectors predate the current Market.
