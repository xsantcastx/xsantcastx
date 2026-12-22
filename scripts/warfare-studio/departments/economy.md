# Economy and market playbook

**Owns:** Scrap (earned in play, never bought), what things cost, the Exchange, the Arena, and keeping
the money supply healthy.

**Spec:** `scripts/warfare-studio/economy/model.json`: faucets (where Scrap comes from), sinks (where
it leaves), player types (casual, regular, veteran) with how they play and spend, skin prices and the
targets. Every faucet and sink names where the owner or the design doc set it. What is live in the
sim: loot and soldier pay (`sim/loot.ts`), Mags' prices (`sim/shop.ts`). The Exchange, Arena and posters
are still proposals.

**Commands**
- `npm run studio -- economy report` shows Scrap per hour and day per player type, time to each skin
  price, and the share of Scrap that leaves the game each day.
- `npm run studio -- economy sim [--days 60] [--players 200]` shows the money supply growing over time.

**Gate:** `scrap-model`: every faucet and sink has a source, the cheapest skin takes 1-4 hours, a mid
skin 4-15 hours for a casual player, sinks remove 55-100% of the Scrap made each day, the Exchange tax
stays 1-10%, and the Arena pays back under 100%.

**Owner rules:** no real money for anything game-like, no loot boxes, chance games show their odds
and pay back under 100%, the market stays behind a flag until the owner switches it on.

**Done when:** every new source or use of Scrap is in the model, `economy report` was run and is in
the PR, and the gate passes.
