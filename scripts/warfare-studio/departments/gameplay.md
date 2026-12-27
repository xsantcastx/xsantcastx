# Gameplay playbook

**Owns:** the sim in `src/app/warfare/sim/`: pure TypeScript shared by the browser and the game
server. If a rule decides an outcome, it lives here, so the server runs it and a client can't cheat it.

**Spec:** one file per system, `sim/<id>.ts`, with its numbers block at the top, its state, and its
rules; a spec beside it; a ledger row kind for everything it does.

**Commands**
- `npm run studio -- gameplay new <id> "<Title>"` writes `sim/<id>.ts` and `sim/<id>.spec.ts` from the
  template and adds the system's row kind to `LedgerKind`. Then wire `<id>Tick(w, state)` into `step()`.
- `npm run studio -- gameplay match [--minutes 10] [--bots 7] [--seed N] [--night]` plays a front with
  bots, headless, and reports accuracy, time to kill, kill range, kills per hour and deaths.
- `npm run studio -- gameplay duels [--n 40]` fights one bot at each Heat, as someone who does nothing and as a
  beginner: time to the first shot, time to die, how often the beginner wins. Run it after any change to
  `BOT_SKILL` (`sim/bots.ts`), gun damage or health.
- `npm run studio -- gameplay battles [--n 6]` plays whole zone battles between bots and says which side wins. Run it after any change to `BATTLE`, `BUILDS` or `MACHINES`.
- `npm run studio -- gameplay nights [--n 12]` plays whole Long Nights and battles between bots with one player who does nothing, and says what each is paid. Run it after any change to `PAY`, `SIEGE` or `BATTLE`.
- `npm run studio -- gameplay machines [--n 100]` fights a squad of machines against five bots and against twenty of the
  dead, and measures what a machine costs a step. Run it after any change to `MACHINES` or `MACHINE` (`sim/machines.ts`).

**Gates:** `front-plays` (3 minutes of bot play produce real fights), `bots-fair` (bots give you time to react and get
deadlier with Heat), `specs-cover-sim` (every sim module is
imported by a spec or a game-server test).

**Rules of the sim**
- Random rolls come from `w.rand`, time from `w.time`. Never `Math.random` or `Date.now` (Security fails it).
- Every thing that happens is a `record(w.ledger, …)` row. Stats for everything, never lose data.
- Numbers in one block with a reason each, so a balance pass is a diff of one place.
- No DOM, no Angular, no Three.js in `sim/`. The client (`src/app/warfare/client/`) only draws and sends inputs.

**Done when:** the spec passes, `gameplay match` numbers look right against the design card (say so in
the PR), `npm run studio -- check` passes, and `qa suite` is green.
