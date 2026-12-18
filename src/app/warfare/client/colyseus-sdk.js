// The Colyseus browser SDK, re-exported through plain JS so the app's strict typecheck reads only the
// small surface in colyseus-sdk.d.ts (the SDK's own .d.ts files need Node types and skipLibCheck).
// Loaded only by net.ts, with a dynamic import, when a front server URL is set.
export { Client } from '@colyseus/sdk';
