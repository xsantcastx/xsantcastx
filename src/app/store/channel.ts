/**
 * channel.ts — the browser half of the home page's live badge and videos. The Cloud Function `channelApi`
 * (functions-game/src/channel.ts) asks Twitch and YouTube, so a visitor's browser contacts neither on page load.
 */
export interface ChannelVideo { id: string; title: string; published: string; short: boolean }
export interface ChannelState { live: boolean | null; videos: ChannelVideo[] }

/** Its cloudfunctions.net host is already in firebase.json's connect-src. */
export const CHANNEL_URL = 'https://us-central1-xsantcastx-1694b.cloudfunctions.net/channelApi';

export const TWITCH_URL = 'https://www.twitch.tv/xsantcastx';
/** By channel id: the handle can change. */
export const YOUTUBE_URL = 'https://www.youtube.com/channel/UCN2EQfgBoJALUv9owL24p8w';
export const TIKTOK_URL = 'https://www.tiktok.com/@xsantcastx';

/** Null when the function cannot be reached; the page then makes no claim about being live and hides the videos. */
export async function fetchChannel(): Promise<ChannelState | null> {
  try {
    const res = await fetch(CHANNEL_URL);
    if (!res.ok) return null;
    const { live, videos } = (await res.json()) as ChannelState;
    return { live, videos: videos.filter(v => /^[\w-]{11}$/.test(v.id)) };
  } catch {
    return null;
  }
}
