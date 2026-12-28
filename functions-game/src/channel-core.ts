/**
 * channel-core.ts — what the home page shows about the owner's channels: are they live on Twitch, and the newest
 * YouTube recap and clips. Pure logic (the fetch is passed in), so scripts/channel-core.test.mjs runs it without Firebase.
 *
 * No keys: Twitch's preview picture answers 200 while the channel is live and redirects when it is not (Twitch does not
 * document this, so any other answer counts as "unknown", never as "offline"), and YouTube publishes a feed per channel.
 */
export interface ChannelVideo { id: string; title: string; published: string; short: boolean }
/** `live: null` means Twitch could not be asked; the page then says nothing about being live. */
export interface ChannelState { live: boolean | null; videos: ChannelVideo[] }

export type Fetch = (url: string, init: { redirect: "manual" | "follow"; signal: AbortSignal }) => Promise<{ status: number; text(): Promise<string> }>;

const LIVE_URL = "https://static-cdn.jtvnw.net/previews-ttv/live_user_xsantcastx-640x360.jpg";
/** The channel id, not the handle: the handle can change. */
const FEED_URL = "https://www.youtube.com/feeds/videos.xml?channel_id=UCN2EQfgBoJALUv9owL24p8w";
/** Only what the daily recaps bring: everything on the channel before this is old and off topic. */
export const SHOW_FROM = Date.parse("2026-12-28T00:00:00Z");
export const MAX_CLIPS = 3;
export const LIVE_TTL = 60_000;
export const VIDEOS_TTL = 10 * 60_000;

const ENTITIES: Record<string, string> = { "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&amp;": "&" };
const decode = (s: string): string => s.replace(/&(?:lt|gt|quot|amp|#39);/g, e => ENTITIES[e]);

/** The newest long video first, then up to three shorts, from the channel's feed. */
export function parseFeed(xml: string, from = SHOW_FROM): ChannelVideo[] {
  const all = [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].flatMap(([, entry]) => {
    const id = /<yt:videoId>([\w-]{11})<\/yt:videoId>/.exec(entry)?.[1];
    const title = /<title>([^<]*)<\/title>/.exec(entry)?.[1];
    const published = /<published>([^<]+)<\/published>/.exec(entry)?.[1];
    if (!id || !title || !published || !(Date.parse(published) >= from)) return [];
    return [{ id, title: decode(title), published, short: entry.includes("youtube.com/shorts/") }];
  }).sort((a, b) => Date.parse(b.published) - Date.parse(a.published));
  return [...all.filter(v => !v.short).slice(0, 1), ...all.filter(v => v.short).slice(0, MAX_CLIPS)];
}

/** Asks Twitch at most once a minute and YouTube at most every ten, however many people open the page. */
export function channelReader(get: Fetch, now: () => number = Date.now): () => Promise<ChannelState> {
  let live: { at: number; value: boolean | null } | null = null;
  let videos: { at: number; value: ChannelVideo[] } | null = null;

  async function readLive(): Promise<boolean | null> {
    if (live && now() - live.at < LIVE_TTL) return live.value;
    let value: boolean | null = null;
    try {
      const { status } = await get(LIVE_URL, { redirect: "manual", signal: AbortSignal.timeout(5000) });
      value = status === 200 ? true : status >= 300 && status < 400 ? false : null;
    } catch { /* unknown */ }
    live = { at: now(), value };
    return value;
  }

  async function readVideos(): Promise<ChannelVideo[]> {
    if (videos && now() - videos.at < VIDEOS_TTL) return videos.value;
    let value = videos?.value ?? []; // when YouTube fails, keep the last good list
    try {
      const res = await get(FEED_URL, { redirect: "follow", signal: AbortSignal.timeout(5000) });
      if (res.status === 200) value = parseFeed(await res.text());
    } catch { /* keep the last good list */ }
    videos = { at: now(), value };
    return value;
  }

  return async () => {
    const [l, v] = await Promise.all([readLive(), readVideos()]);
    return { live: l, videos: v };
  };
}
