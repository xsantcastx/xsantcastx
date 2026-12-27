# The Warfare studio

One standard for every department of XsantcastX Warfare, so any agent can take any idea from the
ideas board to a shipped, checked feature, at high quality and at no cost. It copies what made the
asset Forge (`scripts/warfare-forge/`) work: **a spec in, one command, a checked result.**

```bash
npm run studio -- help                        # every department, command and gate
npm run studio -- <department> <command>      # e.g. design new supply-drops "Supply drops"
npm run studio -- check                       # every gate: the merge gate for Warfare work (also in CI)
npm run studio -- check qa security           # just some departments
```

Needs Node 24 and nothing else. First run installs nothing global: `npm ci --prefix scripts/warfare-studio`.
Nothing here is bought, rented or called over the network.

## The standard (every department has all four)

| | What it is | Where |
| --- | --- | --- |
| **Spec** | A small file you fill in: a design card, a sim system, an event, a model spec, a number in a model | per department, below |
| **One command** | Turns the spec into working output, or measures it | `npm run studio -- <dept> <command>` |
| **Gate** | Fails loudly when quality slips; warns about known debt | `npm run studio -- check` (CI runs it on every PR) |
| **Playbook** | What the department owns, how to deliver, its definition of done | `departments/<dept>.md` |

Gates have three results. **PASS**. **WARN**: known debt or a budget question for the owner; it
prints but never blocks. **FAIL**: blocks the merge; it always says what broke and how to
reproduce it.

## The departments

| Department | Owns | Spec | Commands | Gates |
| --- | --- | --- | --- | --- |
| [Design](departments/design.md) | ideas into rules, every number | `docs/warfare/design/<id>.md`, `sim/rules.ts` | `design new`, `check`, `numbers` | cards, one-world, rules-explained |
| [Gameplay](departments/gameplay.md) | the sim (shared by client and server) | `src/app/warfare/sim/<id>.ts` + spec | `gameplay new`, `match` | front-plays, specs-cover-sim |
| [Netcode](departments/netcode.md) | the server, the wire, the bill | `netcode/budget.json` | `netcode budget` | bandwidth |
| [Economy](departments/economy.md) | Scrap in and out, prices, the market | `economy/model.json` | `economy report`, `sim` | scrap-model |
| [Security](departments/security.md) | the server decides, the client asks | (the code itself) | `security fuzz`, `audit` | fuzz, handlers, server-owned, secrets |
| [QA](departments/qa.md) | the rules players rely on | soak rules in `departments/qa.ts` | `qa soak`, `rules`, `suite` | soak |
| [Live ops](departments/liveops.md) | everything on a clock, releases, incidents | `liveops/events/<id>.json` | `liveops new`, `schedule` | events |
| [Assets](departments/assets.md) | every 3D model, made from code | `scripts/warfare-forge/specs/**` | `assets list`, `build` | forge |

## Delivering any idea (the path every agent follows)

1. **Board.** The idea is on the studio ideas board with the owner's **Yes**. Only Yes ideas get built.
2. **Design card.** `npm run studio -- design new <id> "<Title>"`. Fill every section: the fantasy,
   how it plays, every number with its reason, its meaning (source, use, where it shows, lore), its
   ledger rows, the departments it touches and its tests.
3. **Build per department.** Walk the card's "Departments touched" list and use each department's
   command: `gameplay new` for the rules, a faucet or sink in the Scrap model, an event spec, a Forge
   spec for models. Every rule lives in `sim/` so the server runs it; every number lives in one block.
4. **Prove it.** The new system's spec, `npm run studio -- check`, and the full Warfare suite
   (`npm run studio -- qa suite`). Add a soak rule if the feature can break something players rely on.
5. **Ship.** A draft PR with the card linked, before/after screenshots for anything players see,
   and the card's status moved. Never push `main` without the owner.

## Owner rules every department follows

- **Record stats for everything.** If it happens, it's a ledger row (`sim/ledger.ts`). Never lose data.
- **The server decides.** Rules are pure TypeScript in `sim/`, run by the server; clients send inputs only.
- **Scrap is earned, never bought.** No real money for anything game-like; chance games show odds and pay back under 100%.
- **Original art only, made in-house** through the Forge. Nothing bought, no outside artists.
- **Paid cloud needs the owner's go-ahead.** Budget is $30/month; one small server in Europe to start (owner, 2026-12-18), US later.
- **Phones are first-class.** 44 px targets, nothing over the centre of the screen.

## Adding to the studio

A new command or gate goes in `departments/<dept>.ts` (see `lib/kit.ts` for the shared pieces:
`Gate`, `scaffold`, `pass/warn/fail`, `runMatch`). A new department is one more file in
`departments/` plus its playbook, listed in `studio.ts`. Keep gates fast (the whole check runs in
about ten seconds) and repeatable (seeded, never wall-clock random).
