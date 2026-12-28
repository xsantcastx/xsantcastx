/**
 * channel.ts — `channelApi`: the public, read-only answer behind the home page's live badge and videos
 * (channel-core.ts). It takes no input and stores nothing. Deployed by hand, never by CI:
 *   firebase deploy --only functions:game:channelApi
 */
import { onRequest } from "firebase-functions/v2/https";
import { channelReader } from "./channel-core.js";

const read = channelReader((url, init) => fetch(url, init));

export const channelApi = onRequest({ cors: true, maxInstances: 2, memory: "256MiB", timeoutSeconds: 15 }, async (req, res) => {
  if (req.method !== "GET") { res.status(405).json({ error: "Method not allowed." }); return; }
  res.set("Cache-Control", "public, max-age=60");
  res.json(await read());
});
