---
id: territories
title: Territories that pay Scrap
team: Gameplay
owner-call: Yes
status: Done
board-row: ""
date: 2026-12-23
---

# Territories that pay Scrap

## Player fantasy

"The Docks are ours. Nobody walks past that banner without a fight."

## How it plays

1. Eight points, one in each district, each with a pole in the street and a circle on the ground.
2. Stand in the circle for five seconds and your banner goes up. If somebody else's is up, theirs comes down first.
   Nothing to press. A friend in the circle makes it quicker; an enemy in the circle stops it for both.
3. While your banner is up it pays you and your party every minute, straight to the account: death does not take it.
4. The Locker's War tab lists all eight. Tap one and an arrow leads there. If yours is attacked, a line and a red arrow
   tell you.
5. Alone, bots hold some points, go after free ones and attack yours now and then.

Proven pattern (researched 2026-12-23): Domination in [Fortnite](https://dev.epicgames.com/documentation/fortnite/domination-gameplay-example-in-fortnite-creative)
and [Call of Duty](https://callofduty.com/guides/blackops6/modes/call-of-duty-guides-black-ops-6-multiplayer-mode-domination):
stand in the zone, neutralise before you capture, contested means nothing moves, more people means faster.

## Rules and numbers

`TERRITORY` in `sim/territory.ts`, each with its reason.

| Number | Value | Why |
| --- | --- | --- |
| Circle | 3.5 tiles | A crossing: room to dodge, too big for one wall to hide all of it. |
| Turn | 5 s down, 5 s up, half as fast again per friend | Long enough to be caught at, short enough to do. |
| Pay | 2 a minute, 3 in the hard districts | The design doc's x1.5 for the outer ones. |
| Points that pay | the best 3 | At most 540 an hour, under what a veteran earns by playing. |
| Bot raids | one about every 45 s, never on a point taken in the last seven minutes | Measured with eight bots: walk away and it stays yours about 8 minutes, some 20 Scrap. With one minute of quiet it was gone after 2, not worth the trip. |

## Meaning

- **Source:** standing your ground in a district.
- **Use:** Scrap without carrying it home, banners to unlock, a reason to go to all eight districts.
- **Visible:** pole, banner and ring in the street; the map; the War tab; the notice at the top.
- **Lore:** Ashfall's districts have no owner since the fall. A banner is the only deed.

## Ledger rows

- `territory`: a point changed hands (name = the point). `territoryPay`: n = Scrap paid.

## Departments touched

- Gameplay: `sim/territory.ts`, `sim/bots.ts`. Economy: faucet `territoryPay` (how often people take one is an estimate).
- Netcode: message `points`, at most twice a second and only when something changed. QA: soak rule `points`.
- Client: `client/territory3d.ts`, `client/war-art.ts`, `client/war-view.ts`.

## Tests

- `sim/territory.spec.ts`, `game-server/test/online.test.ts`, `e2e/play-warfare-war.spec.ts`.

## Open questions

None. Points are not kept between visits when you play alone: leaving the front gives them up, as online.
