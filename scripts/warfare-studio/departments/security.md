# Security playbook

**Owns:** the line between the server and the client. The server decides everything; the client sends
inputs and draws what it is sent.

**Threats we design against:** speed and aim hacks (inputs are clamped), wallhacks (players are only
sent what they can see), floods (every message is rate limited, abusers are kicked), forged actions
(the server checks every party op, report and chat line against its own tables), bad text (control
characters, half emojis, swearing masked), and leaked secrets.

**Commands**
- `npm run studio -- security fuzz [--cases 50000]` throws hostile messages (wrong types, NaN,
  giant strings, control characters, half emojis, prototype tricks) at every shared input cleaner.
- `npm run studio -- security audit` runs the static checks.

**Gates:** `fuzz`, `handlers` (every `onMessage` handler checks its payload and is rate limited),
`server-owned` (no `Math.random` or wall clock in the sim, no database writes from the client),
`secrets` (no keys or tokens in Warfare code).

**Adding a client message:** add its type to `sim/protocol.ts`, write a sanitizer there (clamp, check
types, drop unknown keys), call it first in the server handler, rate limit it with `this.allow`, and
add its fuzz case in `departments/security.ts`.

**Done when:** every gate passes, and any new message has a sanitizer, a rate limit and a fuzz case.
The fuzzer found its first real bug on day one: names cut at 16 characters could end in a space or
split an emoji (fixed in `sim/protocol.ts`, test in `game-server/test/names.test.ts`).
