---
id: one-world
title: One world, one soldier
team: Design
owner-call: Yes
status: In progress
board-row: ""
date: 2026-12-27
---

# One world, one soldier

## Player fantasy

"I press Play and I am in Haven. I walk through a gate and I am on a raid. I come out, sell what I found, and go and see
to my base. It is all one place and it is all my soldier."

(Owner, 2026-12-27: "why is there 2 type of games? it should only be one".)

## How it plays

1. One Play button. It always puts you in Haven, in the war. Nobody is asked to choose a game.
2. Four gates stand in Haven's camp, each beside the street that leads that way. Walk up, press one button, you are there.
3. Every place has one way back: "Back to Haven". You arrive at the gate you left by.
4. It is one soldier: what you do anywhere pays the same Scrap and experience.

On a phone it is the same: the gate you stand at puts its name on the Use button, and a tap goes through.

| Place | Words | Gate | Rules | What it pays | What is at stake |
| --- | --- | --- | --- | --- | --- |
| `war` | Haven, Ashfall | none, you begin here | `sim/world.ts` | kills, finds, prices on heads, territories | all you carry |
| `raid` | The Raid | east | `sim/raid.ts` | what you carry out | what you find, and your gear if you bring it |
| `siege` | The Long Night | south | `sim/siege.ts` | for being there, for kills and for winning | nothing; you fight with a copy of your gun |
| `battle` | The Front | north | `sim/battle.ts` | for being there, for kills, zones and buildings, and for winning | nothing; the same |
| `base` | Your Base | west | `frontier/` | for keeping it, once a day | a fifth of the salvage in a lost raid |

The genre's own answer to "too many modes": Destiny's Tower and Deep Rock Galactic's space rig are one camp with doors.

What stays fixed whatever is built on this:

- Nothing a player has is removed: `xw.profile`, `xw.frontier`, `xw.build` and the server's soldiers are read as they were.
- Each place still runs on a world of its own, so no place can break another's rules, and the server bill stays as it was.
- In the Long Night and at the Front the saved soldier is never loaded. Their pay is written onto the save (`sim/trip.ts`).
- `?mode=` in the address says where you are, for reloads and old links. No address means Haven.

## Rules and numbers

The gates are in `HAVEN_GATES` (`sim/places.ts`), the pay in `sim/trip.ts`; the numbers there are the ones that count.

| Number | Value | Why |
| --- | --- | --- |
| ways into the game | 1 | Two Play buttons made it look like two games. |
| gates | 4, one a place, all inside Haven | Every place is a few seconds from where you begin, and nobody can be shot at a gate. |
| GATE_REACH | 1.5 tiles | You need not stand on it, and no keeper you talk to is that near. |
| a gate stands | beside its street, clear of the lane | A soldier running out to the war never stops at one by mistake. |
| the least a round pays | 10 Scrap | A beginner who did nothing right still brings something home. |
| the most a round pays | 60 Scrap | Less than a good trip in the war or a raid (about 140 with its finds), where you can lose what you carry. |
| experience | 1 for each Scrap | One thing to understand. |

The pay is a first guess until the economy gate has weighed it (`PAY`).

## Meaning

- **Source:** Haven is the only camp left in Ashfall, so every road begins there.
- **Use:** one thing to do next, wherever you are: go somewhere, or bring it home.
- **Visible:** the gates and their names in the street, "Go to The Raid" beside the use key, "Back to Haven" in every place.
- **Lore:** east the walled-off district, south the fence the dead come to at night, north the front, west the open land
  where people settle. New lines, pending the owner's review.

## Ledger rows

None of its own. Walking through a gate changes no war; each place writes the rows it always did (`raid`, `siege`, `battle`),
and your base none.

## Departments touched

- Design: this card, and the gate `design one-world`, which keeps it one game from now on.
- Gameplay: `sim/places.ts` (places, gates), `sim/trip.ts` (pay), `sim/props.ts` (the gates are solid).
- Client: `client/travel.ts` (address), `warfare.component.ts` `travel()` (one page, one trip at a time, each with its own
  canvases), `client/game.ts` (`atRoad`, `travel`), `warfare-places.i18n.ts` (words).
- Server: the same four rooms. No new message and no new protocol number.
- Economy: what a trip pays belongs in `economy/model.json`, as `raidHaul` is.
- Security: pay is worked out by the server from its own result, never from what a browser says.

## Tests

- `npm run studio -- check design`: every place has its gate, words, way home and pay, and there is no second entrance.
- `sim/places.spec.ts`: where the gates stand, and that pay goes onto a save and touches nothing else.
- `e2e/play-warfare-raid.spec.ts`, `-siege`, `-battle` and `-frontier`: each place through its address.

How it is built and what to look out for: `docs/handoff/warfare-one-world.md`.

## Open questions

- The new lore lines above wait for the owner's review.
