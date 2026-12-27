import { circleFree } from './map';
import { gateAt, GATES, TRIPS } from './places';
import { exitLanes, laneDistance } from './props';
import { EXIT_WIDTH, HAVEN_KEEPERS, HAVEN_RADIUS, HAVEN_STASH, MAP_PX, SOLDIER_RADIUS, TILE } from './rules';
import { creditSave, siegePay } from './trip';
import { loadSoldier } from './save';
import { FRONT_SEED } from './protocol';
import { addSoldier, createWorld } from './world';

describe('Warfare: the gates in Haven', () => {
  const w = createWorld(FRONT_SEED, 0), c = MAP_PX / 2;

  it('there is one for every trip, inside Haven, beside its street and not in it', () => {
    expect(GATES.map(g => g.id).sort()).toEqual([...TRIPS].sort());
    const lanes = exitLanes(w.map).filter(l => l.zone === 0);
    for (const g of GATES) {
      expect(Math.hypot(g.x - c, g.y - c)).withContext(g.id).toBeLessThan(HAVEN_RADIUS);
      for (const l of lanes) expect(laneDistance(l, g.x, g.y)).withContext(g.id).toBeGreaterThan(EXIT_WIDTH / 2);
    }
  });

  it('you can stand at each, and nobody you talk to is that near', () => {
    for (const g of GATES) {
      let free = 0;
      for (let a = 0; a < 16; a++) if (circleFree(w.map, g.x + Math.cos(a / 16 * 2 * Math.PI) * TILE, g.y + Math.sin(a / 16 * 2 * Math.PI) * TILE, SOLDIER_RADIUS)) free++;
      expect(free).withContext(g.id).toBeGreaterThan(5);
      expect(gateAt(g.x, g.y)).toBe(g.id);
      for (const k of [...HAVEN_KEEPERS, HAVEN_STASH]) expect(gateAt(c + k.dx * TILE, c + k.dy * TILE)).toBeNull();
    }
  });
});

describe('Warfare: what a trip pays', () => {
  it('goes onto the save and touches nothing else', () => {
    const raw = { v: 1, dead: true, scrap: 100, pity: 3, stash: { x: 1 }, skills: { xp: 5, got: ['a'], build: 'tank' } };
    const out = creditSave(raw, { scrap: 20, xp: 7 }) as unknown as Record<string, unknown>;
    expect(out).toEqual({ ...raw, scrap: 120, skills: { xp: 12, got: ['a'], build: 'tank' } });
  });
  it('somebody who never played the war has it waiting for them', () => {
    const w = createWorld(FRONT_SEED, 0), s = addSoldier(w, 'me', 'New', false);
    expect(loadSoldier(w, s, JSON.parse(JSON.stringify(creditSave(null, { scrap: 20, xp: 7 }))))).toBeTrue();
    expect(s.scrap).toBe(20);
    expect(s.skills?.xp).toBe(7);
  });
  it('a night never pays more than its most, and nothing without a result', () => {
    expect(siegePay(['me', 'Me', 600, 9999, 50], 'humans', 'humans').scrap).toBe(60);
    expect(siegePay(['me', 'Me', 600, 9999, 50], undefined, 'humans').scrap).toBe(0);
  });
});
