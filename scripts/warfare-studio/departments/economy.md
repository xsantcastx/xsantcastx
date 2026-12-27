# Economy and market playbook

**Owns:** Scrap (earned in play, never bought), what things cost, the Exchange, the Arena, and keeping
the money supply healthy.

**Spec:** `scripts/warfare-studio/economy/model.json`: faucets (where Scrap comes from), sinks (where
it leaves), player types (casual, regular, veteran) with how they play and spend, and the
targets. Prices are read from the sim: `STOCK` (Scrap) and `SKINS` (kills with the gun, never Scrap). Every faucet and sink names where the owner or the design doc set it. What is live in the
sim: loot and soldier pay (`sim/loot.ts`), Mags' prices (`sim/shop.ts`), posters (`sim/bounty.ts`), the Arena (`sim/arena.ts`) and stash pages (`sim/stash.ts`).

**Commands**
- `npm run studio -- economy report` shows Scrap per hour and day per player type, time to Mags' gear
  and to the skins, and the share of Scrap that leaves the game each day.
- `npm run studio -- economy sim [--days 60] [--players 200]` shows the money supply growing over time.
- `npm run studio -- economy arena [--rounds 2000] [--gun hornet]` fights the Arena's house fighters against each other and prints
  the odds table for `sim/arena.ts` ARENA_ODDS. Run it with 40000 rounds after any change to the fighters, the pit or the guns.

**Places that pay by the round** (`sim/trip.ts` PAY, BASE_PAY): run `npm run studio -- gameplay nights` after any change to PAY, `SIEGE` or
`BATTLE`, put the means into `nightPay` and `frontPay`, and keep three things true: a minute there pays less than one in the war or on a
raid (nothing is at stake), experience a minute stays near the war's 10 to 15, and doing nothing pays about 2 a round. A new
place takes its time out of every other rate in the model. The table is in `docs/warfare/design/one-world.md`.

**Gates:** `arena-odds`: the odds the crowd bets by are the odds the fights have, and the best bet pays back under 100%.
`scrap-model`: every faucet and sink has a source, the first armour takes 0.3-1.5 hours and
the dearest gear 0.8-4, the first skin 0.2-1.5 hours, all of one gun's plain ones 20-150 and its patterned ones 15-110, sinks remove 55-100% of the Scrap made each day, the Exchange tax
stays 1-10%, and the Arena pays back under 100%.

**Owner rules:** no real money for anything game-like, no loot boxes, chance games show their odds
and pay back under 100%, the market stays behind a flag until the owner switches it on.

**Done when:** every new source or use of Scrap is in the model, `economy report` was run and is in
the PR, and the gate passes.
