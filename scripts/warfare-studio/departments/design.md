# Design playbook

**Owns:** turning an idea into rules a builder can follow without guessing, and every balance number.

**Spec:** a design card in `docs/warfare/design/<id>.md` (template: `templates/design-card.md`), and
the numbers in `src/app/warfare/sim/rules.ts` (or the system's own numbers block), each with a
comment saying why it is that value. Examples: `rotating-outposts.md` (shipped), `supply-drops.md` (ready to build).

**Commands**
- `npm run studio -- design new <id> "<Title>" [--team Gameplay]` starts a card.
- `npm run studio -- design check` checks every card.
- `npm run studio -- design numbers` shows what gun numbers mean in play (DPS, shots and time to kill per tier).

**Gates:** `cards` (sections, owner call, status; no work on an idea without the owner's Yes),
`one-world` (Warfare stays one game, below), `rules-explained` (warns for each number in rules.ts with no reason written down).

**A new place, or a new way to play** (owner, 2026-12-27: "it should only be one"; card `one-world.md`)
There is one Play button and it leads to Haven. First ask whether the idea fits inside a place there is. If it needs ground of
its own, it is a place, and `one-world` fails until it has all of these:
1. a line in `TRIPS` and one gate in `HAVEN_GATES` (`sim/places.ts`), which a soldier can walk to on the real map;
2. its name and what you do there, English and Spanish (`warfare-places.i18n.ts`);
3. `<app-warfare-<id> … (leave)="goHome()">`, whose page (`<id>.component.ts`) has a "Back to Haven" button;
4. a row in the table of `one-world.md`: what it pays and what is at stake.

It also fails on a `createWorld` mode without a gate, on a route under `play/warfare` that does more than redirect, and on a
link elsewhere on the site that skips Haven. Logic: `lib/places.ts`.

**How to deliver**
1. Check the ideas board: the owner said Yes. If not, add it as Pending and stop.
2. `design new`, then fill the card. Decide like a AAA studio: make the call and write the reasoning,
   don't hand options back. Name references (the owner's: D2R mood, Project Zomboid vision, Bounty Hunter hub).
3. Every number has a reason. If you don't know the right value, pick one, say why, and let
   `gameplay match` or `economy report` prove it.
4. Fill "Departments touched" honestly: it is the build list for everyone after you.

**Done when:** the card passes `design check`, owner-call is Yes, and every section is real (no template text).
