import { BOT_SKILL } from './bots';
import { BEAST_SHARE, beastPlan } from './form-bots';
import { FORM_IDS, type FormId, FORMS } from './forms';
import { Tile } from './map';
import { HAVEN_RADIUS, heatAt, MAP_PX, TILE } from './rules';
import { addSoldier, createWorld, drainEvents, idleInput, type Soldier, step, type WarEvent, type World } from './world';

const DT = 1 / 60;
/** Open ground at this Heat: one bot with this creature inside, and a player `tiles` east of it who stands still. */
function field(heat: number, form: FormId, tiles = 5): { w: World; bot: Soldier; me: Soldier } {
  const w = createWorld(1, 1);
  w.zombies.length = 0; w.spawnCheckAt = Infinity;
  w.map.tiles.fill(Tile.Ground); w.map.cover = []; w.map.coverCells = new Map(); w.map.openings?.clear();
  let x = MAP_PX / 2;
  while (heatAt(x, x) < heat || (heat < 3 && x < MAP_PX / 2 + HAVEN_RADIUS + 8 * TILE)) x += TILE;
  const bot = w.soldiers.get('bot-0')!, me = addSoldier(w, 'me', 'Tester', false);
  Object.assign(bot, { x: x + TILE, y: x + TILE, aim: 0, inSafe: false, brain: null, beast: { charge: 1, is: form } });
  bot.input.aim = 0;
  Object.assign(me, { x: x + (1 + tiles) * TILE, y: x + TILE, inSafe: false, shieldUntil: 0 });
  return { w, bot, me };
}
const run = (w: World, s: number, each: (e: WarEvent[]) => boolean | void): boolean => { for (let i = 0; i < s * 60; i++) { step(w, DT); if (each(drainEvents(w))) return true; } return false; };
const turned = (e: WarEvent[]) => e.some(q => q.type === 'beast' && q.what === 'on');

describe('Warfare: bots with a creature inside', () => {
  it('are some of those far out, and none of those near Haven', () => {
    let far = 0, with_ = 0;
    for (let seed = 1; seed <= 40; seed++) for (const s of createWorld(seed, 14).soldiers.values()) {
      if (s.brain!.beat < 4) expect(s.beast).toBeUndefined(); else { far++; if (s.beast) with_++; }
    }
    expect(with_ / far).toBeGreaterThan(0.4 / BEAST_SHARE);
    expect(with_ / far).toBeLessThan(2 / BEAST_SHARE);
  });

  it('turn in Heat 4 and 5 once they had time to react, never nearer to Haven, and hurt whoever they turned for', () => {
    for (const form of FORM_IDS) {
      const { w, me } = field(4, form), t0 = w.time;
      expect(run(w, 5, turned)).withContext(form).toBeTrue();
      expect(w.time - t0).withContext(form).toBeGreaterThan(BOT_SKILL[4].react * 0.75);
      // A ghoul's scream only calls the dead: all of them have to hurt by hand.
      expect(run(w, 12, () => me.hp < 100)).withContext(form).toBeTrue();
      const near = field(3, form);
      expect(run(near.w, 6, turned)).withContext(`${form} in Heat 3`).toBeFalse();
    }
  });

  it('leave a newcomer who does nothing time to see what is coming', () => {
    for (const form of FORM_IDS) {
      const { w, me } = field(5, form, 8), t0 = w.time;
      run(w, 20, () => !me.alive);
      expect(w.time - t0).withContext(form).toBeGreaterThan(2);
    }
  });

  it('are themselves again when nobody is left to bite', () => {
    const { w, bot, me } = field(5, 'wolf');
    expect(run(w, 5, turned)).toBeTrue();
    Object.assign(me, { x: MAP_PX / 2, y: MAP_PX / 2 });
    expect(run(w, 14, () => !bot.beast!.on)).toBeTrue();
    expect(bot.beast!.charge).toBeLessThan(1);
  });

  it('do not turn on somebody at the gate of an Outpost or fresh out of a safe zone', () => {
    const { w, me } = field(5, 'wolf');
    expect(run(w, 5, e => { me.shieldUntil = w.time + 1; return turned(e); })).toBeFalse();
  });

  it('back away from a creature that bites, shooting', () => {
    const { w, bot, me } = field(3, 'wolf', 6);
    bot.beast = undefined;
    me.beast = { charge: 0, on: { id: 'brute', until: Infinity, hp: 1e6, max: 1e6, hitAt: 0, moveAt: 0, hits: 0, moves: 0 } };
    me.skills = { xp: 100, got: ['brute.form'] };
    me.input = idleInput();
    const x = bot.x;
    expect(run(w, 6, e => e.some(q => q.type === 'shot' && q.by === bot.id) && bot.x < x - TILE / 2)).toBeTrue();
  });

  it('make a big move only from where it does something', () => {
    const on = (id: FormId) => ({ id, until: 0, hp: 1, max: 1, hitAt: 0, moveAt: 0, hits: 0, moves: 0 });
    for (const id of FORM_IDS) expect(beastPlan(on(id), 20 * TILE).big).withContext(id).toBeFalse();
    expect(beastPlan(on('brute'), FORMS.brute.move.radius / 2).big).toBeTrue();
    expect(beastPlan(on('machine'), TILE).big).withContext('its own rocket').toBeFalse();
  });
});
