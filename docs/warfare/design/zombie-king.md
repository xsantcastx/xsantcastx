---
id: zombie-king
title: The Zombie King
team: Gameplay
owner-call: Yes
status: Done
board-row: ""
date: 2026-12-23
---

# The Zombie King

## Player fantasy

"Night falls and the ground shakes. Somewhere in the worst streets a giant in a gold crown and a red cape stands up,
and every dead thing round him follows. Everyone can see roughly where he is. The last bullet is worth a Legendary."

## How it plays

1. At nightfall the notice counts thirty seconds: the King is about to rise. A gold crown and a dashed ring on the map
   show roughly where, always Heat 5 and clear of the Outposts.
2. He rises with eight of the dead round him and roams the streets from Heat 3 up until dawn. His mark moves every five
   seconds, and only to the nearest eight tiles.
3. He walks slower than you run. What he does about it is always shown on the ground first:
   - **Slam:** a red circle fills round him, then everyone in it is hit. Run out of it.
   - **Charge:** a red lane fills in front of him, then he runs down it faster than anyone. Step aside. If he meets a
     wall he stands stunned: that is the time to empty a magazine.
   - **Roar:** four more dead climb out round him, up to ten.
   A flash grenade breaks off any of them and holds him for a second.
4. Shot from further than he sees, he comes for whoever did it.
5. Whoever lands the killing shot takes one Legendary, straight into the bag: his crown or thermal goggles. A second
   pile falls where he did, for anybody. Everyone reads who did it.
6. Nobody manages it: he is gone at dawn, and back the next night.

Researched 2026-12-23. Fortnite's Storm King and Left 4 Dead's Tank agree on the shape: a few attacks, each called out
well before it lands, and a crowd that keeps you from standing still.

## Rules and numbers

| Number | Value | Why |
| --- | --- | --- |
| Rises | once a night, 30 s after nightfall | Design doc. A front that wakes mid-night gets him if 4 minutes are left. |
| Health | 2,400 | About four magazines of the start rifle with every shot landing: one brave soldier can, three do it safely. |
| Walk | 80 px/s before Heat and night (116 at night in Heat 5) | A soldier runs 170. |
| Slam | 1.1 s warning, 3 tiles, 55 damage | Running out from the middle takes 0.6 s. Two kill. |
| Charge | 0.9 s warning, 11 tiles at 420 px/s, 45 damage, 1.8 s stun on a wall | One step aside is enough. |
| Between attacks | 2.6 s | Time to reload. |
| Roar | every 14 s, 4 dead, 10 at most | Company, never a wall of bodies. Keeps the drawing budget. |
| Bots' hits | 40%, and never below 20% health | Measured over 12 nights with 10 bots at full damage: they killed him every time, in 1.5 to 8 minutes. Now they wear him down and a player finishes him. |
| The crown | 45 armour, head | 5 over the heavy visor helmet, still under the 100 a soldier can wear. |
| Prize | crown or thermal goggles, even odds | The two Legendaries. Thermals are otherwise one crate in a few thousand. |

## Meaning

- **Source:** the night.
- **Use:** the rarest drop in the war, and a name in the Hall of Fame.
- **Visible:** notice, map mark, gold arrow (only outside safe zones), crown and health bar over his head, the shapes on
  the ground, his voice, and the crown on the head of whoever took it.
- **Lore:** new, waiting for the owner's review with the rest of the Warfare lore.

## Ledger rows

- `king`: name = warn, rose, slam, charge, roar, stun, slain or gone.
- `kingSlain`: actor = who landed the killing shot, with their gun's serial. The Hall of Fame reads these.
- His hits are `bite` rows with name = slam or charge.

## Departments touched

- Gameplay: `sim/king.ts`, one call each in `sim/world.ts` step(), moveZombie() and zombieDies(), `kingPrize` and `king`
  tables in `sim/loot.ts`, room for bots in `sim/bots.ts`.
- Client: `client/king3d.ts`, news, arrow, notice and health bar in `client/game.ts`, the mark in `client/hud-dom.ts`.
- Assets: `zombie_king` and `crown` from the Forge (new gear type `crown`). His model is fetched only on nights he is
  about. His voice is the dead's own recordings played deeper, so there is nothing more to download.
- Netcode: the `king` message (rough place and times) when it changes; `king` events go to everyone, his attacks only to
  whoever sees him or stands within 14 tiles. A browser that does not know him draws a Walker, so the protocol number
  stays.
- Economy: no Scrap of his own.

## Tests

- `sim/king.spec.ts`, `game-server/test/king.test.ts`, `e2e/play-warfare-king.spec.ts`.
