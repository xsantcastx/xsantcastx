---
id: machines
title: The machines, the third side
team: Gameplay
owner-call: Yes
status: In progress
board-row: ""
date: 2026-12-24
---

# The machines, the third side

## Player fantasy

"The dead come in crowds. The machines come in fives, in step, and they do not miss twice. A red line lies down on the
road in front of you, and you have one second to not be on it. But their backs are open, and they never look behind."

## How it plays

The zone battle (the Front, through the north gate in Haven: [one-world.md](one-world.md)) gets its third side. Few units, each worth several of the others; everything repairs
itself, nothing is cheap. Five machines, each known from its outline and from how it moves:

1. **Android** (`android`): a soldier's shape in dark steel. Walks, stops, fires three rounds, walks. Keeps its range.
2. **Drone** (`drone`): a small flyer. Goes over cover and wrecks, never through walls. Weak zap; whoever it lights up
   takes more from every machine for a few seconds. Shoot it first.
3. **Sentinel** (`sentinel`): four legs and one cannon. Plants its feet, lays a line on the ground, fires down it.
4. **Mender** (`mender`): no gun. Follows the others and welds them back together, one at a time, with a visible beam.
5. **Colossus** (`colossus`): one at a time. A stomp (circle) and a sweep of its cannon (lane), both shown first.

What beats them: **their backs**. Sentinel and Colossus have a glowing core behind; a hit from behind counts double.
Explosives hurt every machine half as much again. A flash grenade blinds them as it does the dead.
A machine not hit for a while repairs itself, slowly; a Mender does it fast.

A player on this side is a soldier drawn as an android: same guns, same speed, same health. Looks, not power.

## Contract between the parts (names are fixed)

- `type MachineKind = 'android' | 'drone' | 'sentinel' | 'mender' | 'colossus'`, in `sim/machines.ts`.
- In the sim a machine is an entry in `w.zombies` with that `kind` and `side: 'robots'` (the map's word for the side).
- Models: `src/assets/warfare/models/characters/machine_<kind>.glb`, one skinned mesh and one material each, bones
  weighted rigidly, facing glTF +z, feet on y 0, real metres. One emissive colour (cold white blue `#bfe8ff`); the back
  cores glow orange `#ff8a30`, since orange means "shoot here".
- Bones. `machine_android`: the soldiers' skeleton and soldier clips. `machine_drone`: root, body, eye, rotor_1..4.
  `machine_sentinel`: root, body, turret, barrel, and for leg i of 1..4 (front left, front right, back left, back right)
  hip_i, knee_i, foot_i. `machine_mender`: root, body, head, wheel_1..4, and arm_l / arm_r with elbow_l / elbow_r and
  tip_l / tip_r. `machine_colossus`: root, body, turret, cannon_l, cannon_r, core, and hip / knee / foot _l and _r.
- Joint places, rest turns, limb lengths, muzzles and which axis bends what: `scripts/warfare-forge/library/machine_joints.json`
  (written by the build; the GLB nodes match it). Limbs bend on local X, turrets, hips and rotors turn on local Y.
- Everything except the android is moved by code (`client/machines3d.ts`): feet that stay planted and step in turn.
- Events: `{ type: 'machine', what: 'shot' | 'aim' | 'beam' | 'stomp' | 'sweep' | 'mark' | 'mend' | 'boot', id, kind, x, y,
  x2?, y2?, at?, lands?, r? }`. World px and world seconds. `aim`, `stomp` and `sweep` come `lands - at` before the blow,
  and the shape drawn is exactly what gets hit: `r` round (x, y), or `r` either side of the line to (x2, y2). `down` (with
  `who`) says one was broken; `mark` carries `who` was lit up and stands until `lands`; `beam` comes again every half second
  while a Mender welds. A flash, or its death, takes back a blow already drawn.
- On the entry in `w.zombies`: `aim` is the way it faces (radians), `order` what it was told, `home` the id of the building
  that made it. The numbers and the reason for each are in `sim/machines.ts`; `npm run studio -- gameplay machines` measures them.

## Meaning

- **Source:** the Core, the machines' base (`robots` base on the battle map).
- **Use:** the third side of the zone battle (`zone-battle.md`), where Assemblers build them.
- **Lore:** new, waiting for the owner's review with the rest of the Warfare lore. Original designs.

## Rules and numbers

Every number and its reason is in `sim/machines.ts` (`MACHINES` per kind, `MACHINE` for what they do).

| | Health | Pace (px/s) | Fights from | What it does |
| --- | --- | --- | --- | --- |
| Android | 360 | 120 | 10 tiles | three rounds of 11, then 0.9 s |
| Drone | 90 | 190 | 5 tiles | a zap of 6 and a mark: +25% from every machine for 4 s |
| Sentinel | 1000 | 62 | 11 tiles | a line shown 1.1 s, then 60 to all on it |
| Mender | 240 | 110 | 5 tiles | welds 40 health a second, one at a time |
| Colossus | 3600 | 48 | 11 tiles | stomp 55 (3 tiles, shown 1.1 s) or sweep 55 (a lane, shown 1.2 s) |

- They see in a cone (all round for Drone and Mender) and tell their squad. The core is the 120 degrees behind.
- Orders: follow a soldier, guard a spot, attack a spot. Without one they guard where they were switched on.
- Measured over 200 fights: five machines beat five Heat 3 bots 41% of the time; twenty of the dead cost them two of five.

## Ledger rows

- `machine` (name = boot, aim, stomp, sweep, mark or mend; `n` = health welded back; target = the machine).
- `machineHit`: a machine hit a soldier (actor = the soldier, name = how), or one of the dead bit a machine (actor `world`).
- `machineKill`: one was broken, by whom and with what. Never a `zombieKill`.
- A soldier's `death` row names the kind in `name`; the running totals gain `machineKills` and `deathsToMachines`.

## Departments touched

- **Gameplay:** `sim/machines.ts`, called from `sim/world.ts`.
- **Netcode:** a Zombie view needs the way it faces, and machine events a rule of who may see them.
- **Assets:** five Forge models.
- **QA:** the war must play exactly as before while no machine is about.

## Tests

- `sim/machines.spec.ts`: shapes, backs, welds, flying, orders, range, deaths, the war unchanged, step cost.
- `npm run studio -- gameplay machines`: the balance above.
