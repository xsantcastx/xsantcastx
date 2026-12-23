---
id: haven-arena
title: The Haven Arena
team: Gameplay
owner-call: Yes
status: Done
board-row: ""
date: 2026-12-23
---

# The Haven Arena

## Player fantasy

"Fifty on Brick." Then you go down there yourself, with your friends at the rail putting Scrap on you.

## How it plays

1. Talk to Lucky in Haven. The camera goes to the pit: two names, two bars, two big buttons.
2. Pick a chip (10, 25, 50, 100) and press a side. The button says what comes back before you press it.
3. The house's fighters shoot it out, best of three, about a minute. Winners share the pool.
4. Or press Fight 1v1 or Fight 2v2. Everybody in the pit gets the same gun and the same armour; what you own waits
   outside and comes back untouched. Friends on the front are matched with you; empty places are the house's.
5. Leave any time while watching. Give up in the pit and you lose the fight, nothing else.

Proven pattern (researched 2026-12-23): Warzone's Gulag and Fortnite box fights for the room and the equal guns; Salty Bet
for the pool and the screen. RuneScape's Duel Arena is what to avoid: unlimited stakes were sold for real money until it
was closed. Here only Scrap goes in, 100 of it at most a fight, and Scrap cannot be bought.

## Rules and numbers

`ARENA` in `sim/arena.ts`, each with its reason.

| Number | Value | Why |
| --- | --- | --- |
| The Arena's cut | 5% of the pool | The design doc. It leaves the game. |
| Best bet on average | pays back about 94% | Measured, and gated: `studio economy arena`, gate `arena-odds`. |
| Most on one fight | 100 Scrap | About one supply crate. |
| House crowd | 300 to 600 Scrap, shared by how often each really wins | So a bet has odds when you are alone, and no fighter is a bargain. |
| Beating the house | 25 Scrap, three times a day | A reason to fight, not a wage. |
| Round | 40 s, then whoever has more left | Nobody waits on a hider. |

A fighter cannot bet on the other side. When nobody bets against you, or the fighters change, the bet comes back and the
screen says so. While a party friend is seated with a place free, Fight 2v2 becomes Join and puts you beside them.

## Meaning

- **Source:** Lucky, by the fire in Haven. **Use:** a Scrap sink, practice without risk, something to do together.
- **Visible:** the pit beside Haven, Lucky's prompt, season points for a paid win.
- **Lore:** Lucky and the five fighters (Brick, Nettle, Nine, Halo, Grave) are new names: they wait for the owner's review.

## Ledger rows

- `arenaBet`, `arenaPaid`, `arenaBack`: n = Scrap. `arenaFight`, `arenaRound`, `arenaWin`: the fight itself.
- Nothing in the pit is a `kill` or a `death`: no bounty, no Hall, no gun history.

## Departments touched

- Gameplay: `sim/arena.ts`. Economy: faucet `arenaPrize`, the Arena's sink, command and gate. Netcode: message `arena`, only to
  whoever stands with Lucky. Security: the `arena` op is cleaned in `sim/protocol.ts`, rate limited and fuzzed.
- Client: `client/arena-view.ts`, `client/pit3d.ts`, `arena.component.*`. Assets: Lucky (`specs/characters`).

## Tests

- `sim/arena.spec.ts`, `game-server/test/arena.test.ts`, `e2e/play-warfare-arena.spec.ts`.

## Open questions

None on the rules. Names and Lucky's look wait for the owner.
