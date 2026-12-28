/** channel-core.test.mjs — the home page's live badge and video list (functions-game/src/channel-core.ts). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { channelReader, parseFeed, LIVE_TTL, VIDEOS_TTL } from '../functions-game/src/channel-core.ts';

const entry = (id, day, { short = false, title = 'Resumen' } = {}) => `<entry><yt:videoId>${id.padEnd(11, 'x')}</yt:videoId><title>${title}</title>
 <link rel="alternate" href="https://www.youtube.com/${short ? 'shorts/' : 'watch?v='}${id}"/><published>${day}T20:00:00+00:00</published></entry>`;
const feed = (...e) => `<feed><title>xsantcastx</title><published>2014-02-09T14:16:11+00:00</published>${e.join('')}</feed>`;
const old = entry('old', '2024-10-30');

test('the newest recap comes first, then up to three clips, and old uploads never show', () => {
  const v = parseFeed(feed(entry('r1', '2027-01-01'), entry('r2', '2027-01-02'), old,
    ...['s1', 's2', 's3', 's4'].map((s, i) => entry(s, `2027-01-0${i + 1}`, { short: true }))));
  assert.deepEqual(v.map(x => x.id.slice(0, 2)), ['r2', 's4', 's3', 's2']);
  assert.deepEqual(v.map(x => x.short), [false, true, true, true]);
  assert.deepEqual(parseFeed(feed(old)), []);
  assert.deepEqual(parseFeed('not a feed'), []);
});

test('titles are decoded once', () => {
  assert.equal(parseFeed(feed(entry('a', '2027-01-01', { title: 'GG &amp;lt; &quot;vamos&quot;' })))[0].title, 'GG &lt; "vamos"');
});

test('200 is live, a redirect is not, anything else is unknown', async () => {
  for (const [status, want] of [[200, true], [302, false], [500, null]]) {
    const read = channelReader(async () => ({ status, text: async () => '' }));
    assert.equal((await read()).live, want);
  }
  const down = channelReader(async () => { throw new Error('offline'); });
  assert.deepEqual(await down(), { live: null, videos: [] });
});

test('it asks again only when its answer is old, and keeps the last videos when YouTube fails', async () => {
  let t = 0, calls = [], ok = true;
  const read = channelReader(async url => {
    calls.push(url.includes('youtube') ? 'yt' : 'tw');
    return { status: ok ? 200 : 500, text: async () => feed(entry('r1', '2027-01-01')) };
  }, () => t);
  await read(); await read();
  assert.deepEqual(calls.sort(), ['tw', 'yt']);
  t = LIVE_TTL; calls = []; await read();
  assert.deepEqual(calls, ['tw']);
  t = VIDEOS_TTL; ok = false;
  assert.equal((await read()).videos.length, 1);
});
