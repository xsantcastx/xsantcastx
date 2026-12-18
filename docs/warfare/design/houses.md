---
id: houses
title: Enterable houses the dead break into
team: Gameplay
owner-call: Yes
status: Done
board-row: ""
date: 2026-12-18
---

# Enterable houses the dead break into

## Player fantasy

"I dive into a cottage, slam the door, nail two planks over it and hear them start hammering. The
glass goes first. I get maybe twenty seconds to decide: fight at the window or go out the back."
(Owner, 2026-12-18: houses to camp and hide in, zombies smash doors and windows, Project Zomboid spirit,
our own art.)

## How it plays

1. About a third of Ashfall's blocks hold an intact house (two prefabs, cottage and townhouse, turned
   four ways) instead of ruins. Inner doors stand open; outer doors are mostly shut; some glass is gone.
2. E opens or shuts the nearest door. Hold F to nail a plank over the nearest door or window (1.6 s a
   plank, up to three). Phone: one Use button, tap for the door, hold to board up.
3. You see through windows but cannot walk through glass. A bullet through a window breaks it; an empty
   frame you climb through slowly. Three planks block sight and bullets too.
4. A zombie hunting someone inside walks to the house's nearest way in (preferring one that is already
   open) and batters it: planks first, then the door or the glass. Every bang carries; a breaking door
   carries far. The restless-dead rule still pulls the dead to anyone who sits still for 45 s.
5. The roof covers each house and lifts away while you are inside; standing just behind a house it turns
   see-through so it never hides you.

## Rules and numbers

All in sim/houses.ts.

| Number | Value | Why |
| --- | --- | --- |
| HOUSE_SHARE | 0.3 | Enough houses that one is always close, not so many the city loses its ruins. |
| DOOR_HP | 240 | One Walker needs ~18 s alone; a pack of four ~5 s. Buys a reload and a choice, not safety. |
| WINDOW_HP | 20 | Glass goes in two bites: windows are the weak point, by design. |
| PLANK_HP | 90 | Three planks roughly double a door; boarding is worth doing but never a bunker. |
| BARRICADE_S | 1.6 | Long enough that you can't board under attack for free. |
| PLANKS_CARRIED | 4 | One full door plus one; refilled in safe zones and on respawn. |
| CLIMB_SPEED | 0.35 | Climbing a broken window is a commitment. |
| GLASS_NOISE / DOOR_BREAK_NOISE / BASH_NOISE | 380 / 520 / 220 px | A siege draws more of the dead. |

## Meaning

- **Source:** houses come from the map seed; planks come with your kit (refilled in Haven and Outposts).
- **Use:** a place to hide, heal up and reload, at the cost of drawing a siege.
- **Visible:** door and window art for every state (closed, open, damaged, broken, boarded 1-3), the key
  hint beside an opening with planks left, a hammering bar while boarding.
- **Lore:** the terraces of old Ashfall that the shelling missed; the people left with the doors shut.

## Ledger rows

New `opening` rows: who opened, shut, boarded, tore at or broke which door or window, with the planks left.

## Departments touched

- Gameplay: sim/houses.ts (plans, rules), sim/openings.ts (actions, zombie routing and battering).
- Netcode: protocol v3; door states in the welcome and as public `opening` events (small and rare).
- Assets: interior kit and prefab layouts in the Forge library (house.py, library/prefabs/).
- Client: client/houses3d.ts (opening art per state, roof fade), Door/Window/Furniture tiles skipped by city.ts.

## Tests

sim/houses.spec.ts: houses stamp the same every replay; doors block walking and sight when shut; glass
blocks walking not sight; E and F work; a zombie hunting someone inside tears off planks and breaks in;
a shot breaks glass. collision.spec.ts's busy-front soak still holds with houses on the map.

## Open questions

- Door state events go to every player (they are part of the shared map). A shut door far away tells you
  someone is there; worth limiting to a radius once fronts are busy.
- Upstairs and cellars: stairs are dressing only for now.
