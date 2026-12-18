# XsantcastX Warfare: M0, the first playable (2026-12-18)

Design doc (owner-approved): https://claude.ai/artifact/E6qujvKrk3skJiDavHjgsi

## What shipped

- **`/play` is the games library** (`src/app/games/`): two cards, one button each. Eclipse Realms is at
  `/play/realms`; any `/play?…` URL still opens the RPG directly, so no deep link, redirect or 301 changed.
- **`/play/warfare`** drops you straight into Haven on Ashfall. No menus first.
- **Ashfall** (`warfare/sim/map.ts`): 100 × 100 tiles of ruined city from a fixed seed (streets every 12 tiles,
  broken buildings with doors, rubble and crates), Haven paved in the centre, three Outposts on the outer ring.
- **Safe zones** (`warfare/sim/rules.ts`): Haven is always safe. Of the three Outposts, exactly one is safe at a
  time and it rotates every hour on the wall clock, with a 60 s warning on the HUD (owner's idea, 2026-12-18).
  No firing or damage inside a safe zone; shooting or being shot tags you for 10 s and the safe-zone border blocks
  you; 3 s spawn shield when you walk out, cancelled by firing; health regenerates inside.
- **Guns**: Ridgeback rifle (main, auto) and Warden pistol (secondary, semi). 1 / 2 / Q swap, R reload.
  Original names and art. Hitscan with wall checks (`rayToWall`), so the server can rewind and re-check later.
- **Walkers**: 55 roam, more and tougher with Heat (1 next to Haven to 5 in the corners); they chase the
  closest soldier they can see, come toward gunfire, never cross a safe-zone line.
- **Stand-in soldiers**: 7 bots so the front feels alive before the server exists. They hunt zombies first,
  shoot players too, retreat to Haven when hurt.
- **Kill counter**: kills today (players and zombies) kept on the device and reset at midnight UTC
  (`warfare/client/today.ts`); totals in the Locker's Stats tab.
- **HUD (v4, 2026-12-18)**: as little as possible. A caged health orb bottom-left (green while risen), an armour
  orb bottom-right (empty: `Soldier.armour` is 0 until armour exists), ammo as a small number by the crosshair
  with a reload ring, one notice chip at the top centre and a 2 s line under it when you or your party kill
  someone. No minimap: the map is an item (TODO: a compass sets `hasCompass` in game.ts, then M opens it).
  Phones put the two orbs small in the top corners, since thumbs cover the bottom ones.
- **Rotating Outposts and Haven** marked with fire and stone, visible at night.
- **Phones**: twin thumb sticks (right stick aims and auto-fires), Swap and Reload as ≥ 44 px DOM buttons,
  HUD only in the corners and the top strip. The in-world consent bar docks below the canvas.
- **Store**: `/apps/warfare` detail page and a card on `/`, screenshots in `src/assets/projects/warfare/`.

## How it is built

- `warfare/sim/` is pure TypeScript with no DOM: `createWorld`, `addSoldier`, `setInput`, `step`, `drainEvents`.
  The browser runs it now; the Colyseus game server (M1) runs the same files and the client only sends inputs.
- `warfare/client/game.ts` runs outside Angular: input → fixed 60 Hz steps → render. Two canvases: a WebGL one
  drawn by `client/scene3d.ts` and a 2D HUD canvas on top (HUD panels, darkness/vision mask, name tags).
- **Look (owner, 2026-12-18): dark, gritty isometric in the spirit of Diablo 2 Resurrected, all art original.**
  Three.js (`three` 0.187, lazy chunk of `/play/warfare` only): fixed isometric orthographic camera, instanced
  floors/walls/crates with canvas-painted textures (`client/textures.ts`), moonlight with shadows, a lantern and a
  rifle torch (spotlight with shadows) on the player, fire light in Haven and the safe Outpost, muzzle flashes,
  bloom + ACES tone mapping. Walls between the camera and the player are cut away. Game logic stays 2D on the
  flat map; the 3D scene only draws it.
- **Vision (owner, 2026-12-18, Zomboid-style):** a 100° cone ahead of the soldier, 15 tiles long, plus 1.6 tiles of
  awareness all round; walls block sight (`canSee` / `visionFan` in `sim/world.ts`). Everything outside is
  painted pitch black and enemies there are not drawn. On the game server this same check decides which
  players are sent to each client at all, so a hacked client can't see through walls.
- Strings: `warfare/warfare.i18n.ts` and `games/games.i18n.ts` (EN + ES, lazy).
- Tests: `warfare/sim/world.spec.ts` (unit) and `e2e/play-warfare.spec.ts` (library → drop in → can't fire in
  Haven → kill a Walker → counters go up → menu back to the library; old `/play?…` links still open the RPG).
  Playwright hooks (`window.__warfare`) exist only when the browser is automated (`navigator.webdriver`).

## Not yet (next milestones in the design doc)

- The game server and real multiplayer (needs the owner's OK to create the two VMs, Europe + US, ≤ $30/month).
- Runners and Bloaters, banking loot in safe zones, choosing which safe zone to respawn at, door turrets.
- Sign-in, Scrap, the Locker (Esc), skins, parties, leaderboards.
- Style passes: characters and textures are still placeholders in the dark look; next passes replace them.
