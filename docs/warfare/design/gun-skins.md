---
id: gun-skins
title: Gun skins, bought with the gun's kills
team: Gameplay
owner-call: Yes
status: Done
board-row: ""
date: 2026-12-23
---

# Gun skins, bought with the gun's kills

## Player fantasy

"Everyone can see my rifle is Blood. You don't buy that. You earn it, one kill at a time."

(Owner, 2026-12-23: "make them simpler like d2 shops, skins needs to be purchased by gun kills to upgrade the skin
of the gun". Replaces the Scrap prices of PR 113.)

## How it plays

1. Every kill with a gun, soldier or undead, is one kill to spend on that gun's skins.
2. Locker, Skins: pick a gun, see its kills, tap the next skin. It costs its kills and goes on at once.
3. Skins come in order, as upgrades: Ash, Moss, Rust, Bone, Night, Ember, Blood. You can wear any you own.
   After Blood come eight patterned ones: Woods, Digital, Tiger, Contour, Hazard, Carbon, Damascus, Cinder.
4. When your kills reach the next price, one line at the top of the screen says so.
5. Kills and skins belong to you per gun model (every Ridgeback counts together) and survive death. The next Ridgeback
   you pick up unpainted wears your skin. A gun someone else painted keeps their colours.

## Rules and numbers

| Number | Value | Why |
| --- | --- | --- |
| Prices | 25, 50, 100, 200, 400, 800, 1500 kills | Each about twice the last, like Call of Duty's camo ladders. The first in under an hour for a casual player. |
| The seven plain ones, one gun | 3,075 kills | 50 to 100 hours by the economy model: Blood means something. |
| The eight patterned ones | 1,525 to 1,700 kills, 25 more each | For a gun you stay with. Each must cost more than the last; doubling on would ask 384,000 kills for the eighth, so each is about as far off as Blood: 35 to 65 hours. |
| All fifteen, one gun | 15,975 kills | 360 to 615 hours by the economy model: a mastery goal, not one everybody reaches. |
| Per model, not per gun | | A life lasts minutes and the gun is lost on death, so a count on the one gun would never reach 25. |
| Same soldier again | nothing for 10 minutes | The Kill Points rule, so two friends can't farm each other. |

## Meaning

- **Source:** kills with that gun, never Scrap, never money.
- **Use:** looks only. A skin never changes a number in a fight.
- **Visible:** on the gun in your hands, in the Skins tab, and on the gun when someone takes it from you.
- **Lore:** Haven's painters mix ash, moss and rust; they only paint for hands that have used the gun.

## Ledger rows

- `buySkin`: name = skin, n = kills spent, weapon and serial = the gun. `paint`: name = skin, serial = the gun.

## Departments touched

- Gameplay: `sim/skins.ts` (ladder, count, buying), `sim/world.ts` (each kill), `sim/save.ts`.
- Economy: skins left the Scrap model; the gate checks their pace in kills and the pace of Mags' gear in Scrap.
- Netcode and security: `buySkin` and `paint` carry the hand; sanitizer, fuzz, protocol 7.
- Client: the Skins tab, the notice, `client/models.ts` (paint), `client/fx/gun-finish.ts` (patterns).

## Tests

- `sim/night-kit.spec.ts`: order, price, wrong gun, save, death, a cheated save, someone else's paint, hostile messages.
- `e2e/play-warfare-loop.spec.ts`: buy a skin with kills, reload, still on the gun.

## Open questions

When the game server is on: other players' skins need a field in the snapshot, and the kill count reaches the Locker
only with the next bag message.
