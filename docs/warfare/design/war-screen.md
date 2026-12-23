---
id: war-screen
title: War screen in Haven
team: Gameplay
owner-call: Yes
status: Done
board-row: ""
date: 2026-12-23
---

# War screen in Haven

## Player fantasy

"Sit down by Mags and watch the most wanted soldier in the city try to stay alive."

## How it plays

1. An iron screen stands in Haven, south of Mags. It shows the face and the price of the most wanted soldier.
2. Press Use: the whole view becomes the war as it was one minute ago, with the camera on whoever matters most.
3. Next looks at somebody else, The last hour shows the recap (`war-recap.md`), Leave puts you back where you stood.
4. Your own party's ground is never shown. When that is all there is, the screen says so.

## Rules and numbers

All in `SCREEN` in `sim/warscreen.ts`, with their reasons.

- 60 seconds late (owner, 2026-12-18). Broadcasts of shooters run late for the same reason: so nobody plays off them.
- A picture is left out when its subject was within 30 tiles of a party member (22 when that member is safe in a zone),
  then or now, so it never shows what the party's enemies are doing near them.
- Who it follows: the Zombie King, a wanted soldier in a fight, a wanted soldier, a supply carrier.
- Only from Haven and out of combat; fighting again, or leaving Haven, ends it.

## Meaning

- **Source:** the front itself. **Use:** something to do between trips, and a reason to want a price on your head.

## Ledger rows

None of its own. It changes nothing in the war.

## Departments touched

- Gameplay: `sim/warscreen.ts`. Client: `client/watch.ts`, `client/screen3d.ts`, `watch.component.ts`.
- Netcode: messages `watch`, `cam` and `recap`, sent only to who is watching; no new protocol number. The server cuts
  each viewer's picture, so a changed browser cannot see its own ground either.
- Security: `sanitizeWatch`, its own rate limit, a fuzz case.

## Tests

- `sim/warscreen.spec.ts`, `game-server/test/screen.test.ts`, `e2e/play-warfare-screen.spec.ts`.

## Open questions

Two friends who are not in a party can still tell each other what they saw a minute ago. The minute is the answer to that.
