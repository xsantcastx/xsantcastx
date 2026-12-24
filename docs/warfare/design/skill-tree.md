---
id: skill-tree
title: The skill tree
team: Gameplay
owner-call: Yes
status: Done
board-row: ""
date: 2026-12-24
---

# The skill tree

## Player fantasy

"I am the Vampire: every kill heals me, and nobody else plays like I do."

(Owner, 2026-12-24: "the skills should be like a skill tree like path of exile", "a customizable lot of crazy builds", and
"created for like 10-year-olds just to click here, here, here, and that's it". Replaces [ranks and powers](ranks-and-powers.md);
the owner agreed the same day that the tree takes the place of the cards as long as all twelve powers stay. On death: "It
should wipe everything like if it was hardcore", then "Do you want to build your old build? And then once you level up, it
could auto put the stats ... And continue from there".)

## How it plays

1. Kills give points and raise your level, 1 to 40. A new level closes your wounds a little, fills the gun in your hands
   and gives one skill point. The gold ring round the health orb shows the way to the next.
2. **The easy way:** at the first level three cards ask how you want to play (4, 5, 6, or a tap); the screen (a press on the health
   orb, K, or Skills in the Locker) has all six: Vampire, Butcher, Sniper, Bullet Storm, Tank, Shadow. One press, and every level after that
   spends its own point.
3. **Your own way:** one web of 120 skills round Haven, six roads out, each named after
   its style: Sniper, Bullet Storm, Butcher, Tank, Vampire, Shadow. Small steps, 18 big skills and, at each rim, one that changes a rule and takes something for it. A click takes a
   skill and the way to it. "Pick for me" spends one well. In the street three cards offer the nearest big skills.
4. In a safe zone points come back for nothing, one at a time or all at once, so trying things costs nobody anything.
5. **Death takes your level, points and skills.** Back in Haven two cards ask "Build your old build again?": yes, and every
   level puts back the next skill in the order you took them; once it is whole you go on from there. Or something new. Dying
   on the way loses nothing of the plan, and a life of under five skills does not take its place. Nothing counts in the Arena. Bots do not grow: their strength is their Heat.

Path of Exile's passive tree is the model: one shared web, wheels with two ways round, rule-changers at the rim. Its players'
complaints shaped the rest: every big skill is four to seven points from the middle, no step is filler, taking back is free.

The whole tree fits any window and a wheel, a pinch or a tap goes closer: nothing scrolls. Against bots the war waits while
you read; online it goes on, and the screen says so.

## Rules and numbers

| Number | Value | Why |
| --- | --- | --- |
| MAX_LEVEL | 40, so 39 points for 120 skills | About two roads and a half of the six: no two soldiers alike. |
| LEVELS | 2, 4, 6, 9, 12, 15, 19… 312 for the last | One life has to feel strong: a big skill within a minute or so, Level 14 or so at death, the last level after some 25 minutes alive. |
| POINTS | 1 Walker or Runner, 2 Bloater or risen, 6 soldier, 25 King or Foreman | As before. |
| LEVEL_HEAL | 20 health | Lands in the middle of the fight that earned it. |
| WORTH | 5 skills | Less than that is not a build yet, and must not wipe out the memory of a real one. |
| Skills | `DEFS` in `sim/skill-tree.ts` | A big skill is felt in the next fight, a step is about a fifth of one. Every road also hurts the dead more: without that, simulated newcomers died more on five roads of six. |
| HORDE.size | + 1 for every four levels, 5 at most | The same growth as with the old ranks. |

Measured with `npm run studio -- gameplay newcomer --minutes 30 --seeds 5 --build <id>` (deaths in half an hour, building the
old one again after each): no build 2.2, Butcher 2.6, Tank 2.8, Sniper 4.4, Vampire 4.6, Bullet Storm 5.0, Shadow 6.4. The one-life
ranks before this: 3.8. Runs differ a lot from seed to seed. No real player has been measured.

A Level 40 against a beginner with the same gun (from the numbers, not from people): Sniper hits 46% harder, Bullet Storm
shoots 35% faster, a Tank takes 35% less harm. An edge of about a half in the one thing you chose; aim and gear still
decide. The loot skills (`loot`, 75% at most, and only from the dead) add at most a sixth to a player's Scrap income.

## Meaning

- **Source:** kills.
- **Use:** every skill changes shooting, moving, surviving or looting at once.
- **Visible:** the ring and number, the cards, the tree and its "What you have", the banner, the death screen.
- **Lore:** Ashfall hardens whoever keeps coming back to it.

## Ledger rows

`rank` (a new level), `perk` (a skill taken), `unlearn` (one taken back, or all) and `build` (a ready-made build chosen).

## Departments touched

- Client: `client/skill-ui.ts` (loaded when first opened), `client/skill-cards.ts`, `client/skill-icons.ts` (signs from
  game-icons.net, CC BY 3.0, credited on the screen), `client/hud-dom.ts`.
- Netcode: your own points and skills travel only when they change, only to you. No protocol number: an old browser ignores them.
- Security: `skill`, `unskill` and `build` are cleaned, fuzzed and paid for on the server; a save is never trusted.
- Saves: a soldier from before keeps everything; the points of the old ranks count, and buy the powers they had as far as they go.
  The memory of the last build is saved with the soldier, also when they are dead.

## Tests

- `sim/skills.spec.ts`, `game-server/test/online.test.ts` (yours alone, paid for), `e2e/play-warfare-fun.spec.ts` (five screens).

## Open questions

None.
