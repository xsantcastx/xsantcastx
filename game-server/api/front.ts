/**
 * The starter: a small Vercel Function that keeps the front server asleep until somebody wants to play. The server is one
 * named Vercel Sandbox (a small machine in Paris that keeps its disk between sessions, soldiers included).
 *
 *   GET /api/front         wake the server if it sleeps, answer { url } once it takes players
 *   GET /api/front?check   the server asks this every minute: more time while there is a front, sleep when there is none
 *
 * Both are open to anybody and need no secret, because they only ever act on what the server itself says: a stranger can
 * wake it for two minutes, not keep it up. HOURS_A_MONTH is the ceiling on what that, or a very good month, can cost.
 */
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Sandbox } from '@vercel/sandbox';

const PORT = 2567, MIN = 60_000;
/** The machine stops by itself this long after the last good check, so a crashed server costs minutes. */
const LEASE_MS = 5 * MIN;
/** A server this young may still be waiting for the player who woke it. */
const YOUNG_S = 90;
/** About 7 cents an hour (2026-12), so about $14: inside the $20 of usage the Pro plan includes. */
const HOURS_A_MONTH = 200;
/** How long to wait for a started server. The browser gives a try 20 s (client/net.ts TRY_S). */
const START_MS = 15_000;

interface Awake { v: number; fronts: number; up: number }

const answer = (status: number, body: object) =>
  Response.json(body, { status, headers: { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' } });

async function ask(box: Sandbox, ms = 2000): Promise<Awake | null> {
  try {
    const res = await fetch(`${box.domain(PORT)}/awake`, { signal: AbortSignal.timeout(ms), cache: 'no-store' });
    return res.ok ? await res.json() as Awake : null;
  } catch { return null; }
}

/** Hours used this calendar month. The machine only knows its total, so the total at the start of the month is kept in a tag. */
async function hoursThisMonth(box: Sandbox): Promise<number> {
  const month = new Date().toISOString().slice(0, 7);
  const before = box.totalDurationMs ?? 0;
  const running = box.status === 'running' ? Date.now() - box.currentSession().createdAt.getTime() : 0;
  if (box.tags?.['month'] !== month) {
    await box.update({ tags: { month, before: String(before) } });
    return running / (60 * MIN);
  }
  return (before - Number(box.tags['before']) + running) / (60 * MIN);
}

async function lease(box: Sandbox): Promise<void> {
  const left = (box.expiresAt?.getTime() ?? 0) - Date.now();
  if (left < LEASE_MS - MIN / 2) await box.extendTimeout(LEASE_MS - Math.max(0, left));
}

async function wake(): Promise<Response> {
  const box = await Sandbox.getOrCreate({
    name: 'warfare-front', image: 'vercel/sandbox/node:24', region: 'cdg1', resources: { vcpus: 1 }, ports: [PORT],
    timeout: LEASE_MS, snapshotExpiration: 0, keepLastSnapshots: { count: 3, expiration: 0 },
  });
  const url = box.domain(PORT).replace(/^http/, 'ws');
  if (box.status === 'running' && await ask(box)) return answer(200, { url });
  if (await hoursThisMonth(box) > HOURS_A_MONTH) return answer(503, { why: 'month' });

  // Always the newest server. Two friends may get here together: the lock lets one start it, and both wait for that one.
  const file = `/vercel/front/${randomUUID()}.js`;
  await box.writeFiles([{ path: file, content: await readFile(join(import.meta.dirname, '../bundle/server.js')) }]);
  await box.runCommand({
    cmd: 'flock', args: ['-n', '/vercel/front/lock', 'sh', '-c', `mv ${file} server.js; mv -f server.log last.log; exec node server.js > server.log 2>&1`],
    cwd: '/vercel/front', detached: true,
    env: {
      NODE_ENV: 'production', PORT: String(PORT), REGION: 'eu', WARFARE_BOTS: '10',
      LEDGER_DIR: '/vercel/front/ledger', MODERATION_DIR: '/vercel/front/moderation', SOLDIERS_DIR: '/vercel/front/soldiers',
      STARTER_URL: `https://${process.env['VERCEL_PROJECT_PRODUCTION_URL']}/api/front`,
    },
  });
  for (const end = Date.now() + START_MS; Date.now() < end; await new Promise(r => setTimeout(r, 150))) {
    if (await ask(box)) return answer(200, { url });
  }
  return answer(504, { why: 'slow' });
}

async function check(): Promise<Response> {
  const box = await Sandbox.get({ name: 'warfare-front' });
  if (box.status !== 'running') return answer(200, { did: 'nothing' });
  const awake = await ask(box);
  if (!awake) return answer(200, { did: 'nothing' }); // starting, or crashed: the lease runs out
  if (awake.fronts > 0) {
    if (await hoursThisMonth(box) > HOURS_A_MONTH) return answer(200, { did: 'nothing' });
    await lease(box);
    return answer(200, { did: 'stay' });
  }
  if (awake.up < YOUNG_S) return answer(200, { did: 'nothing' });
  // The front wrote everything down before it closed; this only makes sure it is on the disk that is kept.
  await box.runCommand('sync');
  await box.stop();
  return answer(200, { did: 'sleep' });
}

export async function GET(request: Request): Promise<Response> {
  try {
    return await (new URL(request.url).searchParams.has('check') ? check() : wake());
  } catch (err) {
    console.error('[starter]', err);
    return answer(500, { why: 'error' });
  }
}
