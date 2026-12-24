---
id: items-and-loot
title: Items, the bag, loot and attachments
team: Gameplay
owner-call: Yes
status: Done
board-row: ""
date: 2026-12-18
---

# Items, the bag, loot and attachments

## Player fantasy

"I crack a crate in a burnt-out kitchen: rifle rounds, a bandage and a blue 4x scope. I drag the scope
onto my Ridgeback in the Bag and it reaches further. Later I find a Vigil and have to drop the plate
carrier to fit it. I make it back to Haven with a cash box and bank 150 Scrap before anyone kills me."
(Owner, 2026-12-18: drops, UIs, inventories and attachments, all consistent, sized by what they are,
built on how the genre already does it.)

## How it plays

1. Every item fills a block of bag cells sized by its shape (Escape from Tarkov / Diablo II): pistol 2x1,
   SMG 3x2, shotgun and rifle 4x2, LMG, DMR and sniper 5x2; scopes and cans 2x1, short attachments 1x1,
   mags 1x2, drum 2x2; gear by body slot; ammo, bandage, antidote, Scrap 1x1; medkit and cash box 1x2.
2. B, Tab or I (phone: the Bag button top right) opens the Bag: body slots as a paper doll, Gun I, Gun II
   and Sidearm with five sockets each (optic, muzzle, under, side, mag), the 10 x 4 bag grid (a backpack
   adds 3 rows, a belt rig 1), and what lies on the ground within reach.
3. Drag to move, R turns, drop on a slot to wear or hold, drop an attachment on a gun to fit it (the old
   one comes back), drag a fitted one off its socket, drag out of the window to drop. Right-click (phone:
   hold) uses medicine, fits an attachment to the gun in hand, wears gear or takes from the ground.
4. A fitted can makes the gun one cell longer and a long mag one taller: the bag must have room.
5. E by a crate searches it: its loot spills at its foot, labelled on the ground in its rarity colour
   (Diablo style). E by loot takes all that fits. Ammo, medicine and valuables you walk over are picked up.
6. Reloads draw rounds of the gun's calibre from the bag. Out of rounds means no reload.
7. Dead zombies sometimes drop loot (Bloaters often carry antidote; Brutes, when they arrive, drop three rolls). A dead soldier drops a bag with
   everything carried and worn except the guns in hand (those follow the kill rules). Bank it or lose it:
   valuables become banked Scrap the moment you walk into a safe zone.
8. The heartbeat sensor (side rail, every gun) replaces the compass: while that gun is in hand a small
   round scope sits at the bottom of the screen, pulsing every 2 s with every enemy and zombie within
   40 m through walls (not prone soldiers), and M opens the map.

## Rules and numbers

| Number | Value | Why |
| --- | --- | --- |
| BAG_COLS x BAG_BASE_ROWS | 10 x 4 | The owner's D2R layout: 40 cells holds a rifle, ammo and a few finds, not a whole crate run |
| backpack_assault bagRows | +3 | A backpack is the biggest single upgrade; 3x3 to carry, so it costs room to bring a spare |
| AMMO_STACK | 60 / 60 / 20 / 40 | Two mags per cell for pistol and rifle; shells and heavy rounds are bulkier |
| Start kit | 90 rifle, 36 pistol, 2 bandages | Enough for two fights, then you loot |
| RARE_PITY | 12 | About one rare every 12 crates even with bad luck (a crate finds a rare about 16% of the time) |
| Places to search | 162 (22 crates, 64 cupboards, 76 wrecks) | With 22 crates alone one player had emptied the city in seven minutes (simulated newcomer, 2026-12-24); now a half hour never runs dry |
| `home`, `car` tables | one thing, never nothing | Mostly medicine, rounds and a little Scrap: the good finds, and the sure rare after 12, stay with crates. Eight simulated newcomers earned no more Scrap in half an hour than before (1,255 against 1,353), so the economy model is unchanged |
| CRATE_RESTOCK_S | 600 | A crate refills in ten minutes, so camping one crate pays less than moving |
| PILE_S / DEATH_BAG_S | 300 / 600 | Loose loot lies five minutes; a death bag ten, time to come back for it |
| Night rolls | x2 | The design doc's "night = double loot" |
| HEARTBEAT_PULSE_S / RANGE | 2 s / 40 m | MW3's sensor pulse; 40 m is a street, so it helps you clear a block, not the map |
| Armour | helmet 25, plate carrier 50, jacket 5, knee pads 5 | Soaks hits before health and refills in safe zones; a full set survives one more rifle burst |
| Attachment bonuses | 10-40% | Small: tier plus attachments never pass the +60% damage cap |

Gun numbers (Hornet, Mule 12, Longreach, Gravedigger, Vigil, Stag) are in `sim/rules.ts` WEAPONS with
the reason for each; loot weights are in `sim/loot.ts` TABLES with their reasons.

## Meaning

- **Source:** crates (Tile.Crate, every block), counters, stoves, fridges, wardrobes and bookcases in the houses and car wrecks in the streets (`WarMap.stash`, marked with a small brass diamond when close), zombies (by type), the dead (drop bags), the start kit.
- **Use:** fight longer (ammo, medicine, armour), fight better (guns, attachments), carry more
  (backpack, belt), earn (valuables banked for Scrap), see (heartbeat sensor, NVG, thermal).
- **Visible:** ground labels in rarity colour, the Bag screen with hover cards (found / used for), the
  ammo readout (magazine / rounds in the bag), the heartbeat scope, the armour orb.
- **Lore:** Ashfall's survivors stripped the city; what is left is in crates, on the dead and on you.

## Ledger rows

`search`, `loot`, `pickup`, `drop`, `equip`, `gunAttach`, `gunDetach`, `use`, `bank`, plus the gun
rows (`gunIssued` for found guns with how = 'found').

## Departments touched

- Gameplay: `sim/items.ts`, `sim/inventory.ts`, `sim/loot.ts`, `sim/bag.ts`, wired into `world.ts`.
- Economy: Scrap from valuables (scrap piles, cash boxes, bounty sacks) banked in safe zones.
- Netcode: `bag` (owner only, on change) and `beat` (per pulse) messages; protocol v4.
- Security: `sanitizeBagOp` with a fuzz case; the `bag` handler is token-bucket limited (10 a second).
- Assets: every id matches the Forge specs' `inv` block (guns, attachments, gear, loot threads).

## Tests

- `sim/items.spec.ts`: one size rule for every item, Forge skins read as their base, gun growth,
  attachment stats, loot tables valid and deterministic, grid placement, stacking, backpack rows,
  slot rules, reload only from the bag, crate search + pity, found guns keep a record, fitting
  attachments, death bags and banking, bandage healing.
- `e2e/play-warfare-bag.spec.ts`: B opens the Bag, a suppressor dragged onto the rifle is fitted and
  makes it 5 cells long, take-all takes what fits (nothing deleted), a medkit heals, the heartbeat
  sensor opens the map.

## Open questions

Throwables and melee got their rules on 2026-12-23: `grenades-and-melee.md`. Smoke and flash grenades have models only
and stay out of the loot tables.
