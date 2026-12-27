# XsantcastX Warfare: one world (2026-12-27)

Owner: "why is there 2 type of games? it should only be one". The design is settled in `docs/warfare/design/one-world.md`:
Play leads to Haven, four gates there lead to the Raid, the Long Night, the Front and Your Base, and each leads back.
This is for whoever builds on it next. The mode picker, the second Play button and the Frontier's own page are gone.

## How travel works

1. `/play/warfare` opens `WarfareComponent`. `placeFromUrl()` (`client/travel.ts`) says where you are: no `?mode=`, or a
   friend's `?party=` link, is Haven. The names in the address are the old ones (`zombies` is the Long Night), so old links hold.
2. `enter(place)` makes a `WarfareGame` for the war's kind of place (`Mode`), or shows `<app-frontier>` for your base.
3. In Haven `atRoad()` (`client/game.ts`) asks `gateAt()` whether you stand at a gate. Only when no fight is behind you and no
   keeper is nearer. The use key then calls `travel(place)`, which lets the keys go, saves, and tells the page.
4. `WarfareComponent.travel(to)` is the only way from one place to another: it stops the game (which saves and closes the
   line to the server), clears the signals the old place had set, writes the address, and adds one to `trips`.
5. `trips` holds one element for the trip under way. The template's `@for` over it throws the canvases and HUD hosts away and
   makes new ones, and only then does `enter` run.
6. Home is the same call: `goHome()` is `travel('war')`. Each place's page has the button, and so has the Locker.

Each place runs on a world of its own (`createWorld(…, mode)`), and online in a room of its own (`front`, `raid`, `siege`,
`battle`; your base has no server). Nothing walks from one world to another except through a save.

## What each place saves

| Place | The soldier in it | Written |
| --- | --- | --- |
| Haven, Ashfall | the saved one | every few seconds, on leaving and when the page goes away |
| The Raid | the saved one | never during a raid, and the moment it is over |
| The Long Night, the Front | a stand-in with a copy of your gun (`xw.build`) | nothing of theirs; the pay goes onto the save with `creditSave` |
| Your Base | none, a base | `xw.frontier`, in this browser; a copy in Firestore if you put it online |

Where a soldier is kept: online by the server, under the hash of a secret in this browser (`xw.soldier`); offline in
`xw.profile`. They are two soldiers and never mixed.

Pay and saves when this was written: `creditSave`, `siegePay` and `battlePay` exist with their specs, and the calls to them
(browser and server), the base's daily pay and arriving at the gate you left by were being built on the other `one/*` branches.
Before you rely on one, look for its callers.

Pay (`sim/trip.ts`) is a pure function of the round's result, so whoever keeps the soldier works it out: the server online,
the browser offline. The page that shows it uses the same function. Never send the amount over the wire to be believed.

## A new place

`npm run studio -- check design` fails until it is complete, and says what is missing: a gate that can be walked to, words in
both languages, a way home, a row in the card with its pay and stake. The list is in
`scripts/warfare-studio/departments/design.md`. Ask first whether it can be something to do inside a place there already is.

## Traps

- **A WebGL canvas cannot be used twice.** `view.dispose()` gives its context up. Never reuse the canvases of the last trip.
- **A new signal in `WarfareComponent` that a place sets** belongs in the list `travel()` clears, or it follows you home.
- **`this.war` in `game.ts` is true on a raid** (it is the war's soldier). Test `this.world.raid` too when you mean Haven.
- **`save()` does nothing in a round, online, or in the middle of a raid.** That is meant. Do not write a stand-in's soldier.
- **Leaving in the middle of a raid** loses it online. Offline nothing is written, so you are back as you went in.
- **Moving a gate** means the solid gate moves with it: `sim/props.ts` builds its cover from `HAVEN_GATES`, and browser and
  server must run the same map. It must stay clear of the street's lane and of the keepers (`places.spec.ts`).
- **The raid and the Long Night use Ashfall's map**, so the gates' cover stands there as well. The Front's map has no Haven.
- **`creditSave` onto a server's soldier who is on a front right now** would be overwritten by that front's next save. Credit
  the soldier in the world if they are in one (`live`, `front-room.ts`), and the store only if they are not.
- **`Mode` and the addresses are old names** (`siege`, `battle`, `?mode=zombies`). They are in links, rooms and saves: do not
  rename them. Players only ever read `warfare.place.*`.
- **Do not raise `PROTOCOL_VERSION`** for this: a browser that meets another number is put to play the bots.
