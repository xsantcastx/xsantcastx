import { drainLedger, record } from './ledger';
import { MAP_PX } from './rules';
import { RECAP, recapView } from './recap';
import { addSoldier, createWorld, step, type World } from './world';

const C = MAP_PX / 2;
function front(): World {
  const w = createWorld(20261218, 0, 600);
  w.zombies.length = 0; w.spawnCheckAt = Infinity;
  for (const id of ['me', 'vex', 'rook']) addSoldier(w, id, id.toUpperCase(), false);
  return w;
}
const kill = (w: World, by: string, of: string, dist: number, weapon: 'longreach' | 'ridgeback' = 'ridgeback') => {
  record(w.ledger, { t: w.time, kind: 'kill', actor: by, target: of, weapon, dist, x: C, y: C });
  record(w.ledger, { t: w.time, kind: 'death', actor: of, target: by, x: C, y: C });
};

describe('Warfare: the last hour', () => {
  it('counts kills, falls, the dead, the longest shot and the busiest gun, whoever empties the ledger', () => {
    const w = front();
    kill(w, 'vex', 'me', 400); step(w, 1 / 60); drainLedger(w.ledger); // the server hands its rows to storage
    kill(w, 'vex', 'rook', 900, 'longreach'); kill(w, 'me', 'rook', 100);
    record(w.ledger, { t: w.time, kind: 'zombieKill', actor: 'me', target: 'z:1', x: C, y: C });
    step(w, 1 / 60); step(w, 1 / 60);
    const v = recapView(w, 'me');
    expect(v.top).toEqual([['vex', 'VEX', 2], ['me', 'ME', 1]]);
    expect([v.fallen, v.dead]).toEqual([3, 1]);
    expect(v.me).toEqual({ place: 2, kills: 1, deaths: 1 });
    expect(v.far).toEqual({ id: 'vex', name: 'VEX', of: 'ROOK', m: 900, weapon: 'longreach' });
    expect(v.gun).toEqual({ weapon: 'ridgeback', kills: 2 });
  });

  it('tells the stories newest first, and not one point after another', () => {
    const w = front(), at = { x: C, y: C };
    record(w.ledger, { t: w.time, kind: 'kingSlain', actor: 'rook', weapon: 'longreach', ...at });
    record(w.ledger, { t: w.time, kind: 'bountyPaid', actor: 'me', target: 'vex', n: 900, ...at });
    for (const p of ['docks', 'market', 'plaza']) record(w.ledger, { t: w.time, kind: 'territory', actor: 'vex', name: `taken:${p}`, ...at });
    step(w, 1 / 60);
    expect(recapView(w, 'me').stories.map(s => [s.kind, s.what ?? s.of ?? s.who])).toEqual([['point', 'plaza'], ['point', 'market'], ['bounty', 'VEX'], ['king', 'ROOK']]);
  });

  it('forgets what is older than an hour', () => {
    const w = front();
    kill(w, 'vex', 'me', 400); step(w, 1 / 60);
    w.time += RECAP.span + 120; step(w, 1 / 60);
    const v = recapView(w, 'me');
    expect([v.top.length, v.fallen, v.dead, v.far]).toEqual([0, 0, 0, null]);
    expect(v.mins).toBe(60);
  });
});
