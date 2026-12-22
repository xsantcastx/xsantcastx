/**
 * duel.ts — how hard the bots are, as numbers: one bot meets one player in the open at each Heat, many times.
 *
 * The player is played twice: a target who never answers (how long you have), and a beginner who takes 0.9 s
 * to react, stands still and shoots with a shaky aim (do they stand a chance?).
 */
import { heatAt, MAP_PX, SOLDIER_RADIUS } from '../../../src/app/warfare/sim/rules';
import { circleFree } from '../../../src/app/warfare/sim/map';
import { addSoldier, createWorld, drainEvents, inSafeZone, lineOfSight, step, type World } from '../../../src/app/warfare/sim/world';

/** A beginner: seconds to react, aim error in radians, seconds on the trigger and off it. */
const BEGINNER = { react: 0.9, error: 0.16, on: 0.5, off: 0.5 };
const APART = 250, GIVE_UP_S = 25;

export interface DuelRow {
  heat: number;
  /** Median seconds to the bot's first shot, and to the death of a player who never answers. */
  firstShot: number;
  death: number;
  /** Share of duels the beginner wins. */
  beginnerWins: number;
}

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[xs.length >> 1] ?? NaN;

/** Put both in a clear line of sight at this Heat, facing each other. */
function stage(w: World, heat: number): boolean {
  const me = w.soldiers.get('you')!, bot = w.soldiers.get('bot-0')!;
  for (let tries = 0; tries < 20000; tries++) {
    const x = w.rand() * MAP_PX, y = w.rand() * MAP_PX, a = w.rand() * Math.PI * 2;
    const x2 = x + Math.cos(a) * APART, y2 = y + Math.sin(a) * APART;
    if (heatAt(x, y) !== heat || heatAt(x2, y2) !== heat || inSafeZone(x, y, w.time) || inSafeZone(x2, y2, w.time)) continue;
    // Past the gates, where bots leave everyone be.
    if (Math.hypot(x - MAP_PX / 2, y - MAP_PX / 2) < 410) continue;
    if (!circleFree(w.map, x, y, SOLDIER_RADIUS + 1) || !circleFree(w.map, x2, y2, SOLDIER_RADIUS + 1) || !lineOfSight(w, x, y, x2, y2)) continue;
    Object.assign(me, { x, y, aim: a, inSafe: false });
    Object.assign(bot, { x: x2, y: y2, aim: a + Math.PI, inSafe: false, brain: null });
    bot.input.aim = a + Math.PI;
    return true;
  }
  return false;
}

function duel(seed: number, heat: number, answers: boolean): { firstShot: number; death: number; won: boolean } | null {
  const w = createWorld(seed, 1);
  w.zombies.length = 0; w.spawnCheckAt = Infinity;
  const me = addSoldier(w, 'you', 'Beginner', false), bot = w.soldiers.get('bot-0')!;
  if (!stage(w, heat)) return null;
  let firstShot = NaN;
  for (let i = 0; i < GIVE_UP_S * 60; i++) {
    if (answers) {
      const t = w.time - BEGINNER.react;
      const firing = t > 0 && t % (BEGINNER.on + BEGINNER.off) < BEGINNER.on;
      me.input = { mx: 0, my: 0, aim: Math.atan2(bot.y - me.y, bot.x - me.x) + (w.rand() * 2 - 1) * BEGINNER.error, fire: firing, reload: false, swap: null };
    }
    step(w, 1 / 60);
    for (const e of drainEvents(w)) {
      if (e.type === 'shot' && e.by === bot.id && Number.isNaN(firstShot)) firstShot = w.time;
      if (e.type === 'death') return { firstShot, death: e.victim === me.id ? w.time : GIVE_UP_S, won: e.victim !== me.id };
    }
  }
  return { firstShot, death: GIVE_UP_S, won: false };
}

export function runDuels(perHeat: number, seed = 1): DuelRow[] {
  return [1, 2, 3, 4, 5].map(heat => {
    const still: NonNullable<ReturnType<typeof duel>>[] = [], fought: typeof still = [];
    for (let k = 0; k < perHeat; k++) {
      const a = duel(seed * 1000 + k, heat, false), b = duel(seed * 1000 + k, heat, true);
      if (a) still.push(a);
      if (b) fought.push(b);
    }
    return {
      heat, firstShot: median(still.map(d => d.firstShot).filter(Number.isFinite)), death: median(still.map(d => d.death)),
      beginnerWins: fought.filter(d => d.won).length / Math.max(1, fought.length),
    };
  });
}
