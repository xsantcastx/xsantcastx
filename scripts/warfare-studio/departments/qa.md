# QA playbook

**Owns:** the rules players rely on staying true, on every step, on every seed.

**Spec:** the soak rules in `departments/qa.ts` (`INVARIANTS`). List them with `npm run studio -- qa rules`.
When a bug is fixed, add the rule that would have caught it, so it can never come back unseen.

**Commands**
- `npm run studio -- qa soak [--minutes 30] [--bots 16] [--seed N] [--night | --season]` plays a long front and
  stops at the first broken rule with the seed, step, soldier and numbers, plus the exact command to
  reproduce it.
- `npm run studio -- qa suite` runs every Warfare test: the game server's end-to-end tests and the
  sim specs (Angular, needs Chrome), after `npm ci` in each place.

**Gate:** `soak`: 10 minutes of day, 5 of night and 5 of Season 1 (`--season`: the clock starts on its first day) on three seeds with 16 bots.

**Playtests:** for anything players see, take screenshots at 1280x800 and 390x844 (phone) before and
after, check phones (44 px targets, nothing over the centre of the screen), and put them in the PR.

**Done when:** `npm run studio -- check` passes, `qa suite` is green, and a 30-minute soak on a fresh
seed holds.
