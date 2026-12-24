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

## Rules and numbers

| Number | Value | Why |
| --- | --- | --- |
| Party size | 4 | The party's own limit (`PARTY_MAX`). A full party says so. |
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

## Tests

- `sim/party.spec.ts`: `join`, never beyond four.
- `game-server/test/party-link.test.ts`: friend second, friend first, yesterday's link, leaving, changing party, a full
  party, your own link, an old one, junk.

## Open questions

With more than 100 players there are several fronts, and a friend put on another one waits there. Not a case yet.
