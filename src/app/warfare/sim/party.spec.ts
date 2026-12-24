import { circleFree } from './map';
import { HAVEN_RADIUS, MAP_PX, TILE } from './rules';
import { drainLedger } from './ledger';
import { accept, decline, invite, join, leave, PARTY_MAX, partyOf, sameParty, INVITE_TTL_S } from './party';
import { chatRecipients, cleanChat, CHAT_MAX, createBucket, maskProfanity, NEARBY_TILES, recordChat, takeToken } from './chat';
import { addSoldier, createWorld, step, type SoldierInput } from './world';

const input = (over: Partial<SoldierInput> = {}): SoldierInput => ({ mx: 0, my: 0, aim: 0, fire: false, reload: false, swap: null, ...over });

function front(n: number) {
  const w = createWorld(1, 0);
  w.zombies.length = 0;
  w.spawnCheckAt = Infinity;
  const ids = Array.from({ length: n }, (_, i) => addSoldier(w, `s${i}`, `Soldier ${i}`, false).id);
  return { w, ids };
}

describe('Warfare parties', () => {
  it('invite, accept and leave, with every step in the ledger', () => {
    const { w } = front(3);
    drainLedger(w.ledger);
    expect(invite(w, 's0', 's0')).toBe('self');
    expect(invite(w, 's0', 'nobody')).toBe('missing');
    expect(invite(w, 's0', 's1')).toBe('sent');
    expect(partyOf(w, 's0')).toBeNull(); // nothing until it is accepted
    const p = accept(w, 's1')!;
    expect(p.members).toEqual(['s0', 's1']);
    expect(p.leader).toBe('s0');
    expect(sameParty(w, 's0', 's1')).toBeTrue();
    expect(sameParty(w, 's0', 's2')).toBeFalse();
    expect(accept(w, 's1')).toBeNull(); // the invite is used up

    // A declined invite leaves no party; a lapsed one cannot be taken.
    expect(invite(w, 's1', 's2')).toBe('sent');
    expect(decline(w, 's2')).toBe('s1');
    expect(partyOf(w, 's2')).toBeNull();
    expect(invite(w, 's1', 's2')).toBe('sent');
    w.time += INVITE_TTL_S + 1;
    expect(accept(w, 's2')).toBeNull();

    // The leader leaves: the last one left alone disbands the party.
    leave(w, 's0');
    expect(partyOf(w, 's0')).toBeNull();
    expect(partyOf(w, 's1')).toBeNull();
    expect(w.parties.byId.size).toBe(0);

    const kinds = drainLedger(w.ledger).map(r => r.kind);
    expect(kinds.filter(k => k === 'partyInvite').length).toBe(3);
    expect(kinds).toContain('partyCreate');
    expect(kinds).toContain('partyJoin');
    expect(kinds.filter(k => k === 'partyLeave').length).toBe(2);
  });

  it('a friend who comes by the invite link is in at once, never beyond four', () => {
    const { w } = front(6);
    expect(join(w, 's0', 's0')).toBeNull();
    expect(join(w, 's1', 'nobody')).toBeNull();
    expect(invite(w, 's5', 's1')).toBe('sent');
    expect(join(w, 's1', 's0')!.members).toEqual(['s0', 's1']);
    expect(accept(w, 's1')).toBeNull(); // the other invite went with it
    expect(join(w, 's1', 's5')).toBeNull(); // leave first
    expect(join(w, 's2', 's1')!.leader).toBe('s0'); // any member's link leads to the same party
    expect(join(w, 's3', 's0')!.members.length).toBe(PARTY_MAX);
    expect(join(w, 's4', 's0')).toBeNull();
    expect(partyOf(w, 's4')).toBeNull();
  });

  it('holds at most four, and a soldier in a party must leave it first', () => {
    const { w } = front(6);
    for (let i = 1; i < PARTY_MAX; i++) {
      expect(invite(w, 's0', `s${i}`)).toBe('sent');
      expect(accept(w, `s${i}`)).not.toBeNull();
    }
    expect(partyOf(w, 's0')!.members.length).toBe(PARTY_MAX);
    expect(invite(w, 's0', 's4')).toBe('full');
    // An invite sent before the party filled cannot overfill it either.
    expect(invite(w, 's4', 's5')).toBe('sent');
    expect(invite(w, 's4', 's1')).toBe('inParty');
    // A member leaves: room again, and the leader stays.
    leave(w, 's2');
    expect(partyOf(w, 's0')!.members).toEqual(['s0', 's1', 's3']);
    expect(invite(w, 's1', 's4')).toBe('sent');
    expect(accept(w, 's4')!.members.length).toBe(PARTY_MAX);
  });

  it('party members cannot shoot each other, and their kills count for the party', () => {
    const { w } = front(2);
    const [a, b] = [w.soldiers.get('s0')!, w.soldiers.get('s1')!];
    let x = MAP_PX / 2 + HAVEN_RADIUS + 3 * TILE, y = MAP_PX / 2;
    while (!circleFree(w.map, x, y, 14) || !circleFree(w.map, x + 60, y, 14) || !circleFree(w.map, x + 30, y, 14)) y += TILE;
    const stage = () => {
      a.x = x; a.y = y; a.inSafe = false; a.shieldUntil = 0;
      b.x = x + 60; b.y = y; b.inSafe = false; b.shieldUntil = 0;
      b.input = input();
    };
    invite(w, 's0', 's1');
    accept(w, 's1');
    stage();
    a.input = input({ fire: true, aim: 0 });
    for (let i = 0; i < 60; i++) { step(w, 1 / 60); stage(); }
    expect(b.alive).toBeTrue();
    expect(b.hp).toBe(100);
    expect(a.guns[0].ammo).toBeLessThan(30); // it did fire

    // Out of the party, the same burst hurts.
    leave(w, 's1');
    a.guns[0].ammo = 30; a.reloadUntil = 0;
    stage();
    for (let i = 0; i < 20; i++) { step(w, 1 / 60); stage(); }
    expect(b.hp).toBeLessThan(100);

    // Back in a party: a member's kill goes on the party count.
    invite(w, 's0', 's1');
    const p = accept(w, 's1')!;
    w.zombies.push({ id: 7, x: x + 60, y: y + 1, hp: 1, maxHp: 1, heat: 2, targetId: null, biteAt: 0, wander: 0, noiseX: 0, noiseY: 0, noiseUntil: 0 });
    b.x = x; b.y = y + 200;
    a.guns[0].ammo = 30; a.reloadUntil = 0;
    for (let i = 0; i < 30 && w.zombies.length; i++) { a.x = x; a.y = y; step(w, 1 / 60); }
    expect(p.zombieKills).toBe(1);
  });
});

describe('Warfare chat rules', () => {
  it('cleans, caps and masks a line', () => {
    expect(cleanChat('  hi\u0007 there\n ')).toBe('hi there');
    expect(cleanChat('   ')).toBeNull();
    expect(cleanChat(42)).toBeNull();
    expect(cleanChat('x'.repeat(500))!.length).toBe(CHAT_MAX);
    expect(maskProfanity('what the fuck, sh1t happens')).toBe('what the ***, *** happens');
    expect(maskProfanity('qué mierda, joder')).toBe('qué ***, ***');
    expect(maskProfanity('computadora disputa Scunthorpe hello')).toBe('computadora disputa Scunthorpe hello');
  });

  it('lets three through at once, then one a second', () => {
    const b = createBucket(0);
    expect([takeToken(b, 0), takeToken(b, 0), takeToken(b, 0), takeToken(b, 0)]).toEqual([true, true, true, false]);
    expect(takeToken(b, 0.5)).toBeFalse();
    expect(takeToken(b, 1.1)).toBeTrue();
  });

  it('sends Nearby within 25 tiles, Party to the party, and logs only the length', () => {
    const { w } = front(3);
    const [a, b, c] = ['s0', 's1', 's2'].map(id => w.soldiers.get(id)!);
    a.x = 1000; a.y = 1000;
    b.x = 1000 + (NEARBY_TILES - 1) * TILE; b.y = 1000;
    c.x = 1000 + (NEARBY_TILES + 1) * TILE; c.y = 1000;
    expect(chatRecipients(w, 's0', 'nearby').sort()).toEqual(['s0', 's1']);
    expect(chatRecipients(w, 's0', 'front').length).toBe(3);
    expect(chatRecipients(w, 's0', 'party')).toEqual(['s0']);
    invite(w, 's0', 's2');
    accept(w, 's2');
    expect(chatRecipients(w, 's0', 'party').sort()).toEqual(['s0', 's2']);
    drainLedger(w.ledger);
    recordChat(w, 's0', 'party', 12);
    const [row] = drainLedger(w.ledger);
    expect(row.kind).toBe('chat');
    expect(row.channel).toBe('party');
    expect(row.n).toBe(12);
    expect(JSON.stringify(row)).not.toContain('text');
  });
});
