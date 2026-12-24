---
id: creature-forms
title: Creature forms
team: Design
owner-call: Pending
status: Not started
board-row: ""
date: 2026-12-24
---

# Creature forms

## Player fantasy

One or two sentences: what the player feels and does. Write it the way a player would say it.

## How it plays

Numbered steps of what happens, from the player's first contact to the end. Phones included.

## Rules and numbers

Every number goes in `src/app/warfare/sim/rules.ts` (or the system's own numbers block) with a
one-line comment. List them here with the reason for each value.

| Number | Value | Why |
| --- | --- | --- |
| EXAMPLE_COOLDOWN_S | 30 | Long enough that ... |

## Meaning

- **Source:** where it comes from in the world.
- **Use:** what the player does with it.
- **Visible:** where the player sees it (HUD, Locker, War Log, map).
- **Lore:** the one-line tie to Ashfall.

## Ledger rows

Which `LedgerKind` rows it writes (sim/ledger.ts). Stats for everything: if it happens, it is a row.

## Departments touched

- Gameplay: the sim system (`studio gameplay new <name>`).
- Economy: Scrap in or out? Add it to `scripts/warfare-studio/economy/model.json`.
- Netcode: new snapshot fields? Re-run `studio netcode budget`.
- Security: new client message? It needs a sanitizer and a fuzz case.
- Live ops: does it run on a schedule? Add an event spec.
- Assets: new models? Add forge specs.

## Tests

The specs that prove it works (one line each). QA adds a soak invariant if it can break a rule.

## Open questions

Anything that needs the owner. Leave empty when there is none.
