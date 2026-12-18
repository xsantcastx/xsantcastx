/**
 * chat.ts — the rules for a chat line, shared by the server and the offline client.
 *
 * Channels: Front (everyone on this front), Nearby (within NEARBY_TILES tiles) and Party. A line is
 * cleaned (control characters stripped, at most CHAT_MAX characters), rate limited (CHAT_RATE a
 * second, bursts of CHAT_BURST) and masked for swearing. The ledger keeps one row per line with its
 * channel and length only; the words go to the server's moderation log, never to the ledger.
 */
import { record } from './ledger';
import { partyOf } from './party';
import { TILE } from './rules';
import { LONE_SURROGATE } from './protocol';
import type { World } from './world';

export type ChatChannel = 'front' | 'nearby' | 'party';
export const CHAT_CHANNELS: readonly ChatChannel[] = ['front', 'nearby', 'party'];
export const CHAT_MAX = 140;
export const CHAT_RATE = 1;
export const CHAT_BURST = 3;
export const NEARBY_TILES = 25;

export const isChannel = (v: unknown): v is ChatChannel => v === 'front' || v === 'nearby' || v === 'party';

/** Printable, single line, trimmed, at most CHAT_MAX characters; null when nothing is left. */
export function cleanChat(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const s = raw
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/g, ' ')
    .replace(LONE_SURROGATE, '')
    .replace(/\s+/g, ' ')
    .trim();
  return s ? Array.from(s).slice(0, CHAT_MAX).join('') : null;
}

/**
 * A short list of our own (EN + ES). Words are compared after folding case and accents, undoing
 * common letter swaps (0→o, 1→i, 3→e, 4→a, 5→s, @→a, $→s) and squeezing repeats ("fuuuck").
 * `ANYWHERE` roots are caught inside any word ("motherfucker"); the rest only start a word, so
 * "computadora" and "Scunthorpe"-style words stay clean.
 */
const ANYWHERE = ['fuck', 'shit'];
const STARTS = [
  'cunt', 'bitch', 'ashole', 'bastard', 'dickhead', 'wanker',
  'puta', 'puto', 'mierda', 'joder', 'jodete', 'cabron', 'pendejo', 'gilipolas', 'maricon',
];
const LEET: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '@': 'a', '$': 's', '!': 'i' };
const fold = (w: string) => w.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[013457@$!]/g, c => LEET[c] ?? c).replace(/(.)\1+/g, '$1');

/** Every word that holds a swear becomes ***. */
export function maskProfanity(text: string): string {
  return text.replace(/[^\s.,;:?¿¡"'()]+/g, word => {
    const f = fold(word);
    return ANYWHERE.some(w => f.includes(w)) || STARTS.some(w => f.startsWith(w)) ? '***' : word;
  });
}

/** Token bucket: CHAT_RATE lines a second, up to CHAT_BURST at once. */
export interface ChatBucket { tokens: number; at: number }
export const createBucket = (now: number): ChatBucket => ({ tokens: CHAT_BURST, at: now });

/** Spend one token; false when the sender must slow down. `now` in seconds. */
export function takeToken(b: ChatBucket, now: number): boolean {
  b.tokens = Math.min(CHAT_BURST, b.tokens + Math.max(0, now - b.at) * CHAT_RATE);
  b.at = now;
  if (b.tokens < 1) return false;
  b.tokens -= 1;
  return true;
}

/** Who hears a line on this channel (the sender included). Party with no party: only the sender. */
export function chatRecipients(w: World, from: string, ch: ChatChannel): string[] {
  const s = w.soldiers.get(from);
  if (!s) return [];
  if (ch === 'party') return partyOf(w, from)?.members.slice() ?? [from];
  if (ch === 'front') return [...w.soldiers.keys()];
  const r = NEARBY_TILES * TILE;
  return [...w.soldiers.values()].filter(o => Math.hypot(o.x - s.x, o.y - s.y) <= r).map(o => o.id);
}

/** The ledger row for a line: who, where, which channel, how long. Never the words. */
export function recordChat(w: World, from: string, ch: ChatChannel, length: number): void {
  const s = w.soldiers.get(from);
  record(w.ledger, { t: w.time, kind: 'chat', actor: from, channel: ch, n: length, x: s?.x ?? 0, y: s?.y ?? 0 });
}
