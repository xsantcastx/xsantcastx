---
id: party-link
title: Invite link
team: Gameplay
owner-call: Yes
status: Done
board-row: "83"
date: 2026-12-24
---

# Invite link

## Player fantasy

"I send my friend a link. They open it and we are already a team."

## How it plays

1. In Haven, online, with room in the party, **Invite a friend** shows on screen (also in the Locker's Front tab). One tap:
   a phone opens its own share sheet, a computer copies the link.
2. The friend opens it and lands in Haven already in the party. Both read it under the notice.
3. If the friend is there first (sending a link on a phone can close the game behind it), they wait: they are in the
   moment the other one comes back.

4. A party stays one through the gates ([one-world](one-world.md)). When somebody goes to another place, the others get one
   chip as soon as they stand safe: "Ana went to the Raid", **Go too**. It leads into the same district, night or battle
   (on the same side at the Front) while there is a place. The Locker's Front tab says where everybody is and has the
   same button. The link always leads to Haven; if the friend is away, that chip is there on arrival.

## Rules and numbers

| Number | Value | Why |
| --- | --- | --- |
| Party size | 4 | The party's own limit (`PARTY_MAX`). A full party says so. |
| Chip | 30 s, from when you first stand safe | Then it is out of the way; the Locker keeps the button. |
| A place in the party is kept | 2 min on the way, 60 min at your base | A slow phone needs its time, and a base has no server that sees you. |
| Good for | today and tomorrow (UTC) | Long enough for a friend who reads it at night; an old post does not open your party for ever. |
| Code | 20 hex digits of a hash of the player's secret and the day | Nothing to store, the same after a restart, cannot be guessed, says nothing about the secret. |

Opening a link is a clear wish, so it takes you out of another party. When somebody leaves the party, reconnecting does not
put the two back together; only opening a link again does.

## Meaning

- **Source:** the button in Haven.
- **Use:** playing together without looking for each other's name.
- **Visible:** the button, the line when somebody joins, teal names and the party line in the chat.
- **Lore:** none needed: it is a door into the game, not a thing in it.

## Ledger rows

None new: `partyCreate`, `partyJoin` and `partyLeave` as with any party.

## Departments touched

- Gameplay: `sim/party.ts` `join`.
- Netcode: `code` in the welcome and `party` when joining, both optional, so no new protocol number. The button only shows
  once the server has sent a code.
- Security: the code is checked against `PARTY_CODE`; anything else is ignored. It is sent only to its owner.
- Client: `client/net.ts` (reads the link, and takes it out of the address once used), `client/game.ts` `shareInvite`.

- Server: `game-server/src/party-book.ts`: all rooms share one party table; who is where; joins steered to the mates' room.
  New on the wire, both ignored by the other side when it is older: the `mates` message and the `base` party action.
- Client: `client/mates.ts` (when the chip shows), `mate-chip.component.ts`.

## Tests

- `game-server/test/party-gates.test.ts`: three friends through every gate and home, a full room, a link to a friend who is
  away, at the base, leaving from afar. `client/mates.spec.ts`, `sim/battle.spec.ts`: the chip, and a friend's side.
- `sim/party.spec.ts`: `join`, never beyond four.
- `game-server/test/party-link.test.ts`: friend second, friend first, yesterday's link, leaving, changing party, a full
  party, your own link, an old one, junk.

## Open questions

None: with several fronts the link leads to the friend's own.
