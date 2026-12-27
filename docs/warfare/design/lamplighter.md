---
id: lamplighter
title: The Lamplighter's secret
team: Gameplay
owner-call: Yes
status: Done
board-row: ""
date: 2026-12-24
---

# The Lamplighter's secret

> It is hidden in the Long Night, as Zombies vs Humans is called since 2026-12-27 ([one-world.md](one-world.md)).

## Player fantasy

"Somebody lit a lantern behind the mall and the whole chat went quiet. Four minutes later the Anvil was eating the dead
as fast as we could drop them and a burning man with a lantern was walking up the street towards it."

(Owner, 2026-12-24, about Zombies vs Humans: "easter eggs".)

## How it plays

1. Three street lanterns are out, each in another quarter of the district. Beside one, press Use. Wave 2 brings the
   only hint that they exist.
2. With the third the Anvil wakes, hungry: the dead who fall within 8 tiles feed it, two for each human alive (8 to 20).
   Everybody gets an arrow and a count.
3. The Lamplighter comes to put it out: 900 health and 180 for each human.
4. When he falls all the walking dead burn, none climb out for 45 seconds, every human is healed, and the gun in each
   one's hands is at the Anvil's last level.

Two small things more, with no hint at all: three tin drummers to shoot, who play a march and pay 200 Ash to whoever
finds the last, and an old drinks machine that gives up a medkit or three grenades after six shots.

The makers of the best known quests of this kind say fewer than 2% of players ever saw them, and made the later ones
simpler and clearer. So only the lanterns have to be found; from there each step says the next one to everybody.

## Rules and numbers

All in `SECRET` (`sim/secret.ts`), each with its reason beside it. Things lie at least 6 tiles apart, against a wall,
never where the camera cannot see them (checked over 300 nights) and never in a doorway.

A player's browser is told only of what lies within 15 tiles, so nobody can read the places out of the network.

## Meaning

- **Source:** the man who tended the district's lamps put three out the night the wall closed, so that nobody outside
  would see what was done in here. **Use:** the way for a group to turn a night that is going badly.
- **Lore:** new line, pending the owner's review.

## Ledger rows

`secret` (which step, who, where).

## Departments touched

- Sim: `secret.ts`, `siege.ts`, `zombies.ts` (kind `lamplighter`). Client: `client/siege3d.ts`, `client/siege-view.ts`,
  `client/game.ts`. Sound: eleven recipes, loaded late. Netcode: `SiegeView.secret`, event `secret`.

## Tests

- `sim/secret.spec.ts`, `client/siege3d.spec.ts`, `game-server/test/siege.test.ts`, `e2e/play-warfare-siege.spec.ts`.

## Open questions

- Bots neither light lanterns nor shoot drummers, so finding things stays the players'.
