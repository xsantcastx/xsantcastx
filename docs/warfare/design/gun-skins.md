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
3. Two ladders, each in order, spend the same kills: the ones that end up glowing (Ash, Moss, Rust, Bone, Night, Ember,
   Blood) and the patterned ones (Woods, Digital, Tiger, Contour, Hazard, Carbon, Damascus, Cinder). Climb either
   first; you can wear any you own.
4. When your kills reach the next price, one line at the top of the screen says so.
5. Kills and skins belong to you per gun model (every Ridgeback counts together) and survive death. The next Ridgeback
   you pick up unpainted wears your skin. A gun someone else painted keeps their colours.

## Rules and numbers

| Number | Value | Why |
| --- | --- | --- |
| Prices | 25, 50, 100, 200, 400, 800, 1500 kills | Each about twice the last, like Call of Duty's camo ladders. The first in under an hour for a casual player. |
| The seven plain ones, one gun | 3,075 kills | 50 to 100 hours by the economy model: Blood means something. |
| Patterned prices | 40, 75, 125, 175, 250, 350, 500, 750 kills | The first on the first evening, so a camo gun is seen early; the ladder's end is about as far as Ember. |
| The eight patterned ones, one gun | 2,265 kills | A little quicker than the plain ones, whose top four or five also glow and colour the shots. |
| Per model, not per gun | | A life lasts minutes and the gun is lost on death, so a count on the one gun would never reach 25. |
| The Raid | every kill counts | It is your soldier, and what you carry is at stake. |
| The Long Night, the Front | five kills with a gun count as one, a round at a time | Bots make 32 kills in an 11 minute night and 37 in a 13 minute battle, about 170 an hour; the economy model's regular makes 34 in the war. A fifth makes an hour worth the same everywhere. |
| Same soldier again | nothing for 10 minutes | The Kill Points rule, so two friends can't farm each other. |

## Skins that glow

(Owner, 2026-12-24: "the gun has to glow up like those rare guns in nice skins, those purple colors that glow up, make
your gun look legendary and sparkle and have shooting effects".)

| Skin | Rarity | On the gun | In its shots |
| --- | --- | --- | --- |
| Ash, Moss | common, uncommon | paint only, so a glow always means something | ordinary |
| Rust | rare | heat in the seams | ordinary |
| Bone | rare | blue runes that light one after another | blue flash and tracer |
| Night | epic | a purple night sky, stars | purple flash, tracer and sparks; kills burst purple |
| Ember | legendary | running lava, embers climb | fire orange, more sparks, a bigger kill burst |
| Blood | legendary | veins that beat like a heart, drops fall | red, the biggest kill burst |
| A day's skin | epic | the night sky in that day's colour | that colour |

- Flash size, tracer width and timing are the ordinary gun's: only colours and loose sparks change, so a skin never helps
  or hurts in a fight (the rule VALORANT's skins follow).
- One bot in seven carries a glowing main gun (5% Rust, 4% Bone, 3% Night, 1% Ember, 1% Blood). Beat them and it is yours
  until you die. That is where a new player first sees, and holds, what the ladder leads to.
- A gun lying in a bag calls with a loot beam in its skin's rarity.
- One table holds it all: `client/gun-style.ts`. The paint is a shader inside the gun's own material
  (`client/fx/gun-skins.ts`): no light, no extra draw. Phones get half the glints, and none when a fight fills the screen.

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

None.
