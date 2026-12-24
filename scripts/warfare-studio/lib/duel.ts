/**
 * duel.ts — how hard the bots are, as numbers: one bot meets one player in the open at each Heat, many times.
 *
 * The player is played twice: a target who never answers (how long you have), and a beginner who takes 0.9 s
 * to react, stands still and shoots with a shaky aim (do they stand a chance?).
 */
import { heatAt, MAP_PX, SOLDIER_RADIUS, TILE } from '../../../src/app/warfare/sim/rules';
import { circleFree } from '../../../src/app/warfare/sim/map';
import { beastOn, FORM_IDS, type FormId, FORMS, turnInto } from '../../../src/app/warfare/sim/forms';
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

// ── A creature against a rifle ─────────────────────────────────────────────

/** Two people who know their keys: reaction (s), aim error either side (radians, from a good hand to a shaky one), and the share of each second on the trigger. */
const PLAYER = { react: 0.35, error: [0.02, 0.13], on: 0.75 };

export interface BeastRow {
  form: FormId;
  /** Share of fights in which the rifle breaks the creature first; and in which it outlives the soldier inside as well. */
  breaks: number;
  wins: number;
  /** Median seconds until one of the two is down. */
  seconds: number;
}

/** Open ground: a soldier with the start rifle who shoots and backs away, and a creature 8 tiles off that comes for them. */
function beastDuel(form: FormId, seed: number): { broke: boolean; won: boolean; t: number } {
  const w = createWorld(seed, 0);
  w.zombies.length = 0; w.spawnCheckAt = Infinity;
  w.map.tiles.fill(0); w.map.openings?.clear(); w.map.coverCells = undefined;
  const a = addSoldier(w, 'rifle', 'Rifle', false), b = addSoldier(w, 'beast', 'Beast', false), t0 = w.time;
  Object.assign(a, { x: MAP_PX * 0.75, y: MAP_PX * 0.75, inSafe: false }); Object.assign(b, { x: MAP_PX * 0.75 + 8 * TILE, y: MAP_PX * 0.75, inSafe: false });
  b.skills = { xp: 4, got: [`${form}.form`] };
  turnInto(w, b);
  const [good, shaky] = PLAYER.error, error = { rifle: good + w.rand() * (shaky - good), beast: good + w.rand() * (shaky - good) };
  let broke = false, t = 0;
  while (w.time - t0 < 40 && a.alive && b.alive) {
    const now = w.time - t0, d = Math.hypot(a.x - b.x, a.y - b.y), on = beastOn(b);
    for (const [me, you] of [[a, b], [b, a]] as const) {
      const at = Math.atan2(you.y - me.y, you.x - me.x), form = beastOn(me), side = Math.sin(now * 2.1 + seed) > 0 ? 1.1 : -1.1;
      const inp = { mx: 0, my: 0, aim: at + (w.rand() * 2 - 1) * error[me === a ? 'rifle' : 'beast'], fire: now > PLAYER.react && now % 1 < PLAYER.on, reload: me.guns[me.active].ammo === 0, swap: null, toss: 0 };
      const walk = (dir: number, pace = 1) => { inp.mx = Math.cos(dir) * pace; inp.my = Math.sin(dir) * pace; };
      if (!form) walk(d < 7 * TILE && beastOn(you) ? at + Math.PI + side * 0.5 : at + Math.PI / 2 * Math.sign(side), 0.8);
      else {
        const { hit, move } = FORMS[form.id];
        if (now > PLAYER.react) walk(hit.spread === undefined ? at : at + Math.PI / 2 * Math.sign(side), hit.spread === undefined && d < hit.reach * 0.6 ? 0 : 1);
        if (hit.spread !== undefined && d > hit.reach * 0.8) walk(at);
        if (w.time >= form.moveAt && d < Math.max(move.reach, move.radius) && now > PLAYER.react) inp.toss = d;
      }
      me.input = inp;
    }
    step(w, 1 / 60);
    drainEvents(w);
    if (on && !beastOn(b) && !broke) { broke = true; t = w.time - t0; }
  }
  return { broke, won: a.alive && !b.alive, t: t || w.time - t0 };
}
export const runBeasts = (n: number): BeastRow[] => FORM_IDS.map(form => {
  const all = Array.from({ length: n }, (_, k) => beastDuel(form, k + 1));
  return { form, breaks: all.filter(d => d.broke).length / n, wins: all.filter(d => d.won).length / n, seconds: median(all.map(d => d.t)) };
});
