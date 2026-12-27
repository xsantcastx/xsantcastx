# The zone battle map

`src/app/warfare/sim/battle-map.ts`, the ground of the Front, through the north gate in Haven ([one-world.md](design/one-world.md)).
It stands beside Ashfall and not instead of it: the war's map is untouched
(`buildAshfall`). 195 x 195 tiles, almost four times Ashfall. Asked for by the owner on 2026-12-24: "a bigger map ...
Battlefield style ... a safe zone to spawn in ... their home". The rules of the battle (taking zones, winning, turrets,
what the hive spawns) are not here: [zone-battle.md](design/zone-battle.md).

## What is on it

| Place | Look | Next to |
|---|---|---|
| `middle` | the mall | every zone |
| `gate_humans` | the army base | humans, middle, west, south |
| `gate_hive` | the woods | hive, middle, east, south |
| `gate_robots` | the power plant | robots, middle, west, east |
| `west` / `east` / `south` | rail yard / docks / hospital | the gates beside them, middle |
| base `humans` | sandbags, tents, a command post | `gate_humans` |
| base `hive` | living ground, bone, the brood heart | `gate_hive` |
| base `robots` | the Core, where the robots start | `gate_robots` |

`map.battle` holds it all (`zones`, `bases`, `plots`); Ashfall has none, which is how code tells the two apart.
`safeBase(map, x, y)` and `zoneAt(map, x, y)` say where somebody is. `sockets` are clear spots for turrets or nests,
`spawns` clear spots round the heart. Hearts are solid (`HEART`, `sim/props.ts`).

## Building during a fight

`addCover(map, circle)` / `dropCover(map, i)`, then `replan(map, x, y, r)`: walking, sight and paths all follow.
`buildBattleMap(seed, plots)` keeps `plots` free of ruins and props for whoever builds there.

## Measured (2026-12-24)

- Walks at a soldier's pace: base to first zone 10.7 to 12.1 s, zone to zone 8.6 to 9.4 s (three seeds; the spec holds them).
- Server, one core of a cloud container: 24 soldiers and 126 dead 7%, 50 and 112 13%. People cost, not ground. A path right across
  takes 10 to 25 ms against 1 on Ashfall: send bots zone to zone.
- Phone screen, software WebGL, 24 of the dead: at most 197 draws and 1.22M triangles (the woods), under the 400 and
  1.5M of `e2e/play-warfare-phone.spec.ts`. Loads as fast as Ashfall; the page keeps 83 MB of script memory against 49.
  Never tried on a real phone.

## Traps

- `inPit` uses fixed places, so where Ashfall has its Arena this map has a walled-up block. Ask `pitTile(map, ...)`.
- Haven, the outposts, the war's points, the meltdown, heat and `spawnZombie` still use Ashfall's places: a battle must not run them.
- Districts follow the map on screen: `useDistricts(map)`, called by the scene. A new look needs a line in `BY_ID`,
  `SAYS` (street-paint), `GROWS` (scenery) and `LANDMARKS`.
- To walk round it: the north gate or `/play/warfare?mode=battle`, and in a test browser `__warfare.goPlace('hive')`.
