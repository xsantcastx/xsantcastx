---
id: frontier
title: Your Base
team: Gameplay
owner-call: Yes
status: Done
board-row: ""
date: 2026-12-24
---

# Your Base

> Since 2026-12-27 players know it as **Your Base**, a place in the one world: the west gate in Haven leads there
> ([one-world.md](one-world.md)). The code and the save keep the old name.

## Player fantasy

"I tapped a spot and a monster heart landed on it. A minute later I had teeth in the ground that make salvage, a nest
of runners and a neighbour on fire. Now my runners explode, and when I press Transform I am the biggest thing here."

(Owner, 2026-12-24: "StarCraft style, but like open world… you create your own zone", "customizable, lot of crazy
builds", "like 10-year-olds just to click here, here, here, and that's it", "let's not lose what we already built".)

## How it plays

1. Through the west gate of Haven (`?mode=base`; the old address still leads there), with its own save (`xw.frontier`).
   Top right is "Back to Haven". It wears the war's iron and stone, and its keys: Esc closes, E uses, M map, K powers, X transform.
2. "Who helps you build?" Three pictures: Humans, the Hive, Machines. Tap one, tap a glowing plot, and your heart lands.
3. One row of big buttons: Build, Army, Attack, Transform. Each opens a row of pictures. A building shows itself on a
   good spot already ("Put it here", or tap another). The next button to press always glows, with one line of words.
4. Every side has the same five jobs: a mine, a small maker, a gun, a big maker and a helper. Learn one, know all.
5. Tap a neighbour: everybody goes, you too, and fights by itself. Break the heart and you win its salvage.
6. A won fight deals three powers and you keep one. Twelve powers, three levels each, eight secret combos, and the army
   is named after them ("Exploding Burning Frozen Monsters"). Fire, ice, lightning and the rest show on the bodies.
7. Neighbours raid you back after your first win. Away, mines fill for a night and one raid meets your guns.

8. **Real players.** After your first win, up to two real players' bases stand on the free plots beside the four bots,
   marked "Player". You fight a copy of the base they last shared, in your own browser, awake or asleep: their real base
   is never touched. "Put my base online" (one button in Attack, Google sign-in) shares yours. When you come back you see
   who raided the copy, your guards are paid for each one they beat, and whoever came is on your map marked "Raided you!".

## Rules and numbers

All in `sim/kit.ts` (BALANCE) with a reason beside each.

| Number | Value | Why |
| --- | --- | --- |
| Start salvage, mine | 300, then 3 a second | A mine, a maker and the first fighters with no waiting. |
| Heart | 0.6 a second | A player who spent everything can always buy a mine again within two minutes. |
| Army room | 12, +4 for each heart level | One screen of bodies; never more than 34 a side with copies. |
| Lost raid | a fifth of the salvage, nothing broken | Losing stings and never sends a child back to the start. |
| Peace after a raid | 200 s for them, 300 s for you | Time to build. |
| Giant | 18 s, 75 s apart, sooner with kills | Once a raid. |
| Real players | 2, on plots nobody claimed | The bots stay, so there is always somebody to fight. |
| A player's base | exactly what they built, army cut to their heart's room | Fair, and a cheated copy gains nothing. |
| Guards' pay | 60 for each raid the copy beat | One cheap building: worth coming back for, not worth farming. |
| Sharing | when it changed, once in 10 minutes; others are looked up once in 30 | Stays inside the free quota. |
| Away | 50 an hour for each mine, 8 hours at most | A night fills it, a week does not. |

Measured 2026-12-24 in the browser by pressing only what glows: first won raid after 53 s (Hive or Machines) to 79 s.

## Meaning

Salvage, the Hive, the Machines and the ruins are Ashfall's outskirts: the same surfaces, dead and soldiers as the war.
Nothing here can be bought. Salvage stays here; what your base pays your soldier is in [one-world.md](one-world.md).

## What it reads and writes

No game server and no protocol. `sim/frontier.ts` is pure, with its own seeded randomness and clock.

Shared bases are rows in the site's Firestore, `frontier-bases/{uid}` (`sim/copy.ts` writes and reads them,
`client/online.ts` moves them, `firestore.rules` checks them): side, buildings, powers, army, wins, time. No name, email
or text anybody typed; the name on the map is made up from the id. `raids/{attacker}` under it is the news of a raid.

Cost: Firestore gives 50,000 reads and 20,000 writes a day free (checked 2026-12-24). A visit reads at most 24 rows and
usually writes 1 or 2, so roughly 2,000 visits a day are free. Reading is open to everybody, twelve rows at a time.

## Ledger rows

None. Every fight runs in one browser and touches nothing in the war, so nothing here belongs in the war's ledger. A raid on
a player's copy leaves one small row for its owner, which they delete by reading it.

## Departments touched

Gameplay (rules in `src/app/warfare/frontier/sim/`), interface (one row of picture buttons), 3D (hive monsters,
machines, buildings and the parts each power grows, all built in code), sound (synthesised in the browser).

## Tests

- `sim/frontier.spec.ts`: placing, making, winning, losing, being away, saving, every power at full.
- `e2e/play-warfare-frontier.spec.ts`: a newcomer who only presses what glows wins and keeps the base after a reload;
  every button is on the screen, at least 44 px, at 390x844, 667x375, 844x390 and 1280x720 in Spanish; drawing budget.
- `sim/copy.spec.ts`: a base stands up as it was built; bots and your own base never change; broken copies are refused.
- `e2e/play-warfare-frontier-players.spec.ts`: Ann shares, Bob raids, Ann hears of it (stand-in sign-in and database).
- `scripts/firestore-rules/frontier-bases.mjs`: the real rules in the emulator, by hand when they change.
- Hook: `__frontier` (run, draw, world, land, hold, meet).

## Next

- Players in one world at the same time, on the big battle map (`docs/warfare/battle-map.md`). It raises the server bill: owner's yes.
- The Hive's own giant instead of the Zombie King's body, and powers as parts on the body.
