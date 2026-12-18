---
name: warfare-studio
description: Build, balance, check or ship anything for XsantcastX Warfare (design cards, sim systems, netcode budget, Scrap economy, security, QA soaks, live ops events, 3D assets) through the studio toolkit's one front door.
---

# Warfare studio

Every Warfare department works the same way: **a spec in, one command, a checked result.**
The front door is `npm run studio -- <department> <command>` from the repo root (Node 24; first time:
`npm ci --prefix scripts/warfare-studio`). The standard and the department table are in
`scripts/warfare-studio/README.md`; each department's playbook is `scripts/warfare-studio/departments/<dept>.md`.

## Start every Warfare task here

1. `npm run studio -- help` to see every department, command and gate.
2. Read the playbook of each department your task touches (short; it says what "done" means).
3. Only build ideas the owner said **Yes** to on the studio ideas board.

## Deliver an idea

```bash
npm run studio -- design new <id> "<Title>"        # design card: fantasy, rules, numbers + reasons, meaning, ledger rows, tests
npm run studio -- gameplay new <id> "<Title>"      # sim system + spec + ledger row kind, then wire it into world.ts step()
npm run studio -- gameplay match --minutes 10      # how fights really go with the new rules
npm run studio -- economy report                   # if it touches Scrap (edit economy/model.json first)
npm run studio -- netcode budget                   # if it adds anything to snapshots
npm run studio -- liveops new <id> "<Title>"       # if it runs on a clock
npm run studio -- assets build <spec.json>         # if it needs a model (Forge; see the warfare-forge skill)
npm run studio -- qa soak --minutes 30             # long headless front, stops at the first broken rule
npm run studio -- check                            # every gate; CI runs this on every PR
```

## Rules that never bend

- Rules live in `src/app/warfare/sim/` (pure TS, run by the server). Randomness from `w.rand`, time from `w.time`.
- If it happens, it is a ledger row. Every number has a reason in one numbers block.
- Every client message: sanitizer in `sim/protocol.ts`, rate limit in the handler, fuzz case in security.
- Scrap is earned, never bought; chance games show odds and pay back under 100%.
- Nothing bought, no outside artists, no paid cloud without the owner's go-ahead.
- A FAIL blocks the merge and prints how to reproduce it. A WARN is known debt: mention it in the PR.
- Fixed a bug? Add the QA soak rule or test that would have caught it.

## Extending the studio

New command or gate: `scripts/warfare-studio/departments/<dept>.ts` using `lib/kit.ts` (`Gate`,
`scaffold`, `pass/warn/fail`) and `lib/match.ts` (`runMatch`). Keep gates seeded and fast (whole check
about 10 s). Update the department's playbook in the same change.
