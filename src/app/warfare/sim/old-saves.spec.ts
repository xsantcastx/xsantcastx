/**
 * What is in a player's browser already. old-saves.json was written by the code that was live before "one world"
 * (commit 3432f334): a soldier with gear, a named gun, a stash and a bounty paid for; the same one dead; the gun they
 * built; and a base with an army. All of it has to load for good, so never write that file again: add a second one.
 */
import { away, load as loadBase, ME, save as saveBase } from '../frontier/sim/frontier';
import { cleanBuild } from './gun-build';
import { gunRecord } from './guns';
import { statsOf } from './ledger';
import OLD from './old-saves.json';
import { FRONT_SEED } from './protocol';
import { loadSoldier, saveSoldier, type SoldierSave } from './save';
import { stashOf } from './stash';
import { addSoldier, createWorld, type Soldier, type World } from './world';

const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const old = OLD.profile as unknown as SoldierSave;
/** How many of each: half-full stacks may join up. */
const bagOf = (items: Iterable<{ id: string; qty: number }>) => { const n: Record<string, number> = {}; for (const i of items) n[i.id] = (n[i.id] ?? 0) + i.qty; return n; };

function loaded(raw: unknown, mode: 'war' | 'raid' = 'war'): { w: World; s: Soldier } {
  const w = createWorld(FRONT_SEED, 0, 1798000000, mode), s = addSoldier(w, 'me', 'Me', false);
  expect(loadSoldier(w, s, copy(raw))).toBeTrue();
  return { w, s };
}
function whole(w: World, s: Soldier): void {
  expect(bagOf(s.inv.items.values())).toEqual(bagOf(old.items));
  expect(Object.keys(s.inv.equip).sort()).toEqual(Object.keys(old.equip).sort());
  expect(s.guns.map(g => g.id)).toEqual(old.guns.map(g => g.id));
  const g = gunRecord(w.armory, s.guns[0].serial)!;
  expect([g.name, g.kp, g.shots, g.attachments.map(a => a.id)]).toEqual(['Old Faithful', 60, 40, ['torch']]);
  kept(w, s);
  expect(s.skills?.xp).toBe(5000);
}
/** What a death does not take either. */
function kept(w: World, s: Soldier): void {
  expect([s.scrap, s.pity]).toEqual([old.scrap, 7]);
  expect(stashOf(w, s).pages.flatMap(p => [...p.items.values()].map(i => i.id)).sort()).toEqual(['hornet', 'vigil']);
  expect(statsOf(w.ledger, 'me').kills).toBe(9);
  expect([...w.bounties.posted.values()].flat().reduce((n, l) => n + l.pay, 0)).toBe(old.bounties!.mine[0].pay);
}

describe('Warfare: saves from before the places were one world', () => {
  it('xw.profile: everything is there, in Haven and at the gate of the Raid', () => {
    for (const mode of ['war', 'raid'] as const) { const { w, s } = loaded(OLD.profile, mode); whole(w, s); }
  });
  it('and still is after going round and round: written, read, written', () => {
    let raw: unknown = OLD.profile;
    for (let k = 0; k < 6; k++) { const { w, s } = loaded(raw, k % 2 ? 'raid' : 'war'); whole(w, s); raw = copy(saveSoldier(w, s)); }
  });
  it('xw.profile of somebody who fell: what outlives a death', () => {
    const { w, s } = loaded(OLD.fallen);
    kept(w, s);
    expect(s.alive).toBeTrue();
  });
  it('xw.build: the same gun', () => expect(cleanBuild(copy(OLD.build)) as unknown).toEqual(jasmine.objectContaining(OLD.build)));
  it('xw.frontier: the base, its buildings and its army', () => {
    const f = loadBase(copy(OLD.frontier))!;
    expect(f).not.toBeNull();
    const mine = (l: readonly { owner: string; kind: string }[]) => l.filter(x => x.owner === ME).map(x => x.kind).sort();
    expect(mine(f.w.buildings)).toEqual(mine(OLD.frontier.w.buildings));
    expect(mine(f.w.units)).toEqual(mine(OLD.frontier.w.units));
    expect(mine(f.w.units).length).toBeGreaterThan(3);
    expect(f.w.bases.find(b => b.id === ME)!.salvage).toBe(OLD.frontier.w.bases.find(b => b.id === ME)!.salvage);
    away(f.w, 3600);
    expect(loadBase(copy(saveBase(f.w, 1)))).not.toBeNull();
  });
});
