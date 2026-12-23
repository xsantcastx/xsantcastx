---
id: war-recap
title: War recap
team: Gameplay
owner-call: Yes
status: Done
board-row: ""
date: 2026-12-23
---

# War recap

## Player fantasy

"I missed an hour. Who ran the city?"

## How it plays

1. At the war screen press The last hour. With nobody to follow, the screen shows it by itself.
2. One page of war paper: who killed most and where you stand, how many fell, the gun that did most, the longest shot,
   and what people talk about (the King killed, prices collected, supply taken, guns that made a name, territories).

## Rules and numbers

`RECAP` in `sim/recap.ts`: one hour back, five names, five stories, at most two of them about territories, which change
hands all day. A front younger than an hour says how many minutes it covers.

## Meaning

- **Source:** the war ledger. **Use:** news for whoever comes back, and a place to see your name.

## Ledger rows

None of its own; it reads the others.

## Departments touched

- Gameplay: `sim/recap.ts`. Client: `watch.component.ts`. Server: sent every 5 seconds to who is watching.

## Tests

- `sim/recap.spec.ts`, `game-server/test/screen.test.ts`, `e2e/play-warfare-screen.spec.ts`.

## Open questions

A recap of the whole day could go to the store page later.
