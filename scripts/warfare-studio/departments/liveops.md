# Live ops playbook

**Owns:** everything that runs on a clock (events, daily boards, rotations), releases and incidents.

**Spec:** one event per file in `scripts/warfare-studio/liveops/events/<id>.json`: when it runs
(once, daily or weekly, in UTC), how long, what it changes (`effects`, capped), the feature flag it
ships behind, the owner's call, and whether it is live. Examples: `supply-drops.json`, `daily-board.json`.
The event runner isn't in the sim yet; these specs are where events are written and checked until it is.

**Commands**
- `npm run studio -- liveops new <id> "<Title>"` starts an event (Pending, not live).
- `npm run studio -- liveops schedule [--days 3] [--tz Europe/Madrid] [--all]` shows the coming days as
  players will live them: events, nights and Outpost rotations, in UTC and local time.

**Gate:** `events`: valid specs, effects inside their caps, a flag on every event, nothing live without
the owner's Yes, and no two events changing the same thing at the same time in the next 28 days.

**Release checklist**
1. `npm run studio -- check` and `qa suite` green on the PR.
2. Owner said OK to merge (pushing `main` deploys the site).
3. Game server: build the image, deploy to the EU and US machines only with the owner's go-ahead.
4. Watch the first hour: server logs, ledger rows arriving, chat reports.

**Incident runbook**
1. Turn the feature's flag off first; investigate second.
2. Note the time, front and seed; pull the ledger rows around it (every event is a row).
3. Reproduce with `qa soak --seed <seed>` or `gameplay match`; add a soak rule for it.
4. Fix in a PR, then write one paragraph in the PR on what happened and what now prevents it.
