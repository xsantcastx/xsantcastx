import { circleFree } from './map';
import { drainLedger } from './ledger';
import { HAVEN_RADIUS, MAP_PX, TILE, WEAPONS } from './rules';
import {
  createArmory, damageBonusPct, fitAttachment, gunDamage, gunPlayerKill, gunRecord, gunSummary, gunZombieKill,
  dropGun, issueGun, nameGun, transferGun, playerKillKp, settleKillLoot, tierFor, type Holder,
} from './guns';
import { applyBagOp } from './bag';
import { createLedger } from './ledger';
import { activeGunSummary, addSoldier, createWorld, step, type SoldierInput } from './world';

const input = (over: Partial<SoldierInput> = {}): SoldierInput => ({ mx: 0, my: 0, aim: 0, fire: false, reload: false, swap: null, ...over });
const who = (id: string, level = 1): Holder => ({ id, name: id.toUpperCase(), x: 0, y: 0, level });

describe('Warfare guns: serials, records and lineage', () => {
  it('gives every gun a unique serial and a start-kit owner row', () => {
    const w = createWorld(3, 2);
    const me = addSoldier(w, 'me', 'Tester', false);
    const serials = [...w.soldiers.values()].flatMap(s => s.guns.map(g => g.serial));
    expect(new Set(serials).size).toBe(serials.length);
    const rec = gunRecord(w.armory, me.guns[0].serial)!;
    expect(rec.owners).toEqual([jasmine.objectContaining({ id: 'me', how: 'start', to: null, kills: 0 })]);
    expect(drainLedger(w.ledger).filter(r => r.kind === 'gunIssued').length).toBe(serials.length);
  });

  it('prices kills: players far above zombies, higher levels and Elite guns worth more', () => {
    expect(playerKillKp(1, 0)).toBe(10);
    expect(playerKillKp(84, 0)).toBe(10 + 2 * 8);
    expect(playerKillKp(1, 3)).toBe(35);
    expect(tierFor(249)).toBe(0);
    expect(tierFor(250)).toBe(1);
    expect(tierFor(100_000)).toBe(5);
  });

  it('keeps kills by type, top-3 trophies, longest kill, tier-ups and the farming guard', () => {
    const a = createArmory(), l = createLedger();
    const g = issueGun(a, l, 0, 'ridgeback', who('me'));
    gunZombieKill(a, l, 1, g.serial, 'walker', 120, { x: 0, y: 0 });
    expect(gunPlayerKill(a, l, 2, g.serial, who('a', 10), 0, 300)).toBe(12);
    expect(gunPlayerKill(a, l, 3, g.serial, who('a', 10), 0, 50)).toBe(0); // same victim inside 10 minutes
    // A page reloaded into an earlier hour: the old payment is no reason to refuse this one.
    const early = issueGun(a, l, 0, 'ridgeback', who('me'));
    early.lastPaid['a'] = 5000;
    expect(gunPlayerKill(a, l, 3, early.serial, who('a', 10), 0, 50)).toBe(12);
    gunPlayerKill(a, l, 4, g.serial, who('b', 50), 0, 40);
    gunPlayerKill(a, l, 5, g.serial, who('c', 1), 3, 40);
    gunPlayerKill(a, l, 6, g.serial, who('d', 1), 0, 40);
    const s = gunSummary(a, g.serial)!;
    expect(s.kills).toEqual({ walker: 1, player: 5 });
    expect(s.kp).toBe(1 + 12 + 20 + 35 + 10);
    expect(s.longestKill).toBe(300);
    expect(s.trophies.map(t => t.victim)).toEqual(['c', 'b', 'a']);
    expect(s.killsThisOwner).toBe(6);
    // Push it to Veteran: two tier rows.
    for (let i = 0; i < 1000; i++) gunZombieKill(a, l, 10 + i, g.serial, 'walker', 10, { x: 0, y: 0 });
    expect(gunRecord(a, g.serial)!.tier).toBe(2);
    expect(drainLedger(l).filter(r => r.kind === 'gunTier').map(r => r.tier)).toEqual([1, 2]);
    expect(nameGun(a, l, 2000, g.serial, who('x'), 'Nope')).toBeFalse();
    expect(nameGun(a, l, 2000, g.serial, who('me'), 'Old Faithful')).toBeTrue();
    expect(gunRecord(a, g.serial)!.name).toBe('Old Faithful');
  });

  it('takes a name from whoever owns it, and its lineage keeps what each owner called it', () => {
    const a = createArmory(), l = createLedger();
    const g = issueGun(a, l, 0, 'ridgeback', who('me'));
    expect(nameGun(a, l, 1, g.serial, who('me'), '  Mercy ')).toBeTrue();
    expect(nameGun(a, l, 2, g.serial, who('me'), 'Mercy')).toBeFalse();
    dropGun(a, l, 3, g.serial, who('me'));
    expect(nameGun(a, l, 4, g.serial, who('you'), 'Mine')).toBeFalse();
    transferGun(a, l, 5, g.serial, who('you'), 'found');
    expect(g.name).toBe('Mercy');
    expect(nameGun(a, l, 6, g.serial, who('you'), 'Widow')).toBeTrue();
    expect(g.owners.map(o => o.named)).toEqual(['Mercy', 'Widow']);
    expect(nameGun(a, l, 7, g.serial, who('you'), '')).toBeTrue();
    expect(g.name).toBeNull();
    expect(g.owners.map(o => o.named)).toEqual(['Mercy', undefined]);
  });

  it('adds tier and attachment damage, capped at +60%', () => {
    const a = createArmory(), l = createLedger();
    const g = issueGun(a, l, 0, 'ridgeback', who('me'));
    g.kp = 100_000; g.tier = tierFor(g.kp);
    expect(damageBonusPct(g)).toBe(40);
    fitAttachment(a, l, 1, g.serial, { id: 'longBarrel', dmgPct: 10 }, who('me'));
    fitAttachment(a, l, 1, g.serial, { id: 'hollowPoint', dmgPct: 10 }, who('me'));
    fitAttachment(a, l, 1, g.serial, { id: 'extra', dmgPct: 10 }, who('me'));
    expect(damageBonusPct(g)).toBe(60);
    expect(gunDamage(a, g.serial, 'ridgeback')).toBe(Math.round(WEAPONS.ridgeback.damage * 1.6));
  });

  it('on a kill the better gun stays with the killer, the other is dropped, both in the lineage', () => {
    const a = createArmory(), l = createLedger();
    const mine = issueGun(a, l, 0, 'ridgeback', who('k'));
    const theirs = issueGun(a, l, 0, 'ridgeback', who('v'));
    theirs.kp = 300;
    fitAttachment(a, l, 1, theirs.serial, { id: 'redDot', dmgPct: 0 }, who('v'));
    expect(settleKillLoot(a, l, 5, mine.serial, theirs.serial, who('k'))).toBe(theirs.serial);
    expect(theirs.holder).toBe('k');
    expect(theirs.attachments.map(x => x.id)).toEqual(['redDot']);
    expect(theirs.owners.map(o => [o.id, o.how, o.end ?? null])).toEqual([['v', 'start', 'taken'], ['k', 'taken', null]]);
    expect(theirs.owners[1].fromOwner).toBe('v');
    expect(mine.holder).toBeNull();
    expect(mine.owners[0].end).toBe('dropped');
    const kinds = drainLedger(l).map(r => r.kind);
    expect(kinds).toContain('gunTaken');
    expect(kinds).toContain('gunDropped');
  });

  it('in the sim: a player\'s hands keep their gun; the victim\'s veteran rifle waits in their bag and is taken on purpose', () => {
    const w = createWorld(1, 0);
    const k = addSoldier(w, 'k', 'Killer', false);
    const v = addSoldier(w, 'v', 'Victim', false);
    let x = MAP_PX / 2 + HAVEN_RADIUS + 3 * TILE, y = MAP_PX / 2;
    while (!circleFree(w.map, x, y, 12) || !circleFree(w.map, x + 80, y, 12)) y += TILE;
    k.x = x; k.y = y; k.inSafe = false;
    v.x = x + 80; v.y = y; v.inSafe = false; v.hp = 10;
    w.zombies.length = 0;
    const vetSerial = v.guns[0].serial;
    gunRecord(w.armory, vetSerial)!.kp = 500;
    const mySerial = k.guns[0].serial;
    k.input = input({ fire: true, aim: 0 });
    for (let i = 0; i < 120 && v.alive; i++) step(w, 1 / 60);
    expect(v.alive).toBeFalse();
    expect(k.guns[0].serial).toBe(mySerial);
    const pile = w.loot.piles.find(p => p.of === 'v')!, inst = pile.items.find(i => i.serial === vetSerial)!;
    k.x = pile.x; k.y = pile.y;
    expect(applyBagOp(w, k, { op: 'take', pile: pile.id, uid: inst.uid })).toBeTrue();
    expect(applyBagOp(w, k, { op: 'equip', uid: inst.uid, slot: 'gun1' })).toBeTrue();
    expect(k.guns[0].serial).toBe(vetSerial);
    const rec = gunRecord(w.armory, vetSerial)!;
    expect(rec.owners.map(o => [o.id, o.how])).toEqual([['v', 'start'], ['k', 'taken']]);
    expect(gunRecord(w.armory, mySerial)!.kills.player).toBe(1);
    expect(activeGunSummary(w, 'k')!.serial).toBe(vetSerial);
    // Respawn: a new serial in the lost slot, the other slot unchanged.
    const pistol = v.guns[1].serial;
    k.input = input();
    for (let i = 0; i < 6 * 60; i++) step(w, 1 / 60);
    expect(v.alive).toBeTrue();
    expect(v.guns[0].serial).not.toBe(vetSerial);
    expect(gunRecord(w.armory, v.guns[0].serial)!.owners[0].how).toBe('start');
    expect(v.guns[1].serial).toBe(pistol);
    // The rows alone tell the story: issued to v, taken by k.
    const rows = drainLedger(w.ledger).filter(r => r.serial === vetSerial);
    expect(rows.filter(r => r.kind === 'gunIssued' || r.kind === 'gunTaken').map(r => r.actor)).toEqual(['v', 'k']);
    expect(rows.some(r => r.kind === 'shot')).toBeFalse(); // k never fired the vet gun
  });
});
