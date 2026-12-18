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
`rules-explained` (warns for each number in rules.ts with no reason written down).

**How to deliver**
1. Check the ideas board: the owner said Yes. If not, add it as Pending and stop.
2. `design new`, then fill the card. Decide like a AAA studio: make the call and write the reasoning,
   don't hand options back. Name references (the owner's: D2R mood, Project Zomboid vision, Bounty Hunter hub).
3. Every number has a reason. If you don't know the right value, pick one, say why, and let
   `gameplay match` or `economy report` prove it.
4. Fill "Departments touched" honestly: it is the build list for everyone after you.

**Done when:** the card passes `design check`, owner-call is Yes, and every section is real (no template text).
