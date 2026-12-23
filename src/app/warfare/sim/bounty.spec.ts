import { applyBagOp } from './bag';
import { leaveBoard,
  bodyInReach, BODY_S, bountyDeath, bountyTick, carried, GRUDGE_KILLS, GRUDGE_PAY, gunPay, HEAD_S, JUDGE_CONTRACTS, JUDGE_EVERY_S, linesOn, MARK_S,
  payFor, postBounty, POSTER_FEE, POSTER_MIN, STREAK_KILLS, STREAK_PAY, streakPay, total, turnIn, VETERAN_EVERY_S,
} from './bounty';
import { ELITE_TIER, gunRecord, KP_BOUNTY_VICTIM } from './guns';
import { drainLedger } from './ledger';
import { HAVEN_BOARD, HAVEN_RADIUS, MAP_PX, SOLDIER_HP, TILE } from './rules';
import { sanitizeBagOp } from './protocol';
import { loadSoldier, saveSoldier } from './save';
import { addSoldier, createWorld, drainEvents, idleInput, type Soldier, step, type World } from './world';

const C = MAP_PX / 2, FIELD = C + 640;

/** You and two puppets out in the street, no bots of the sim's own and no dead. */
function front(): { w: World; me: Soldier; vex: Soldier; rook: Soldier } {
  const w = createWorld(20261218, 0, 600);
  w.zombies.length = 0; w.spawnCheckAt = Infinity;
  const [me, vex, rook] = ['me', 'vex', 'rook'].map(id => addSoldier(w, id, id, false));
  for (const s of [me, vex, rook]) { s.inSafe = false; s.shieldUntil = 0; }
  out(me, 0); out(vex, 90); out(rook, 0, 300);
  return { w, me, vex, rook };
}
function out(s: Soldier, dx: number, dy = 0): void { s.x = FIELD + dx; s.y = C + dy; s.inSafe = false; s.shieldUntil = 0; }
function home(s: Soldier): void { s.x = C; s.y = C; s.inSafe = true; s.combatUntil = 0; }
const run = (w: World, s: number) => { for (let i = 0; i < s * 60; i++) step(w, 1 / 60); };
/** One shot, a tile and a bit apart, in the open. */
function shoot(w: World, by: Soldier, at: Soldier): void {
  at.alive = true; at.hp = 1; at.armour = 0; at.risen = null;
  out(by, 0); out(at, 60);
  by.active = 0; by.reloadUntil = 0; by.nextShotAt = 0; by.guns[0].ammo = 30;
  by.input = { ...idleInput(), aim: 0, fire: true };
  for (let i = 0; i < 60 && at.alive; i++) step(w, 1 / 60);
  by.input = idleInput();
  expect(at.alive).withContext(`${by.id} shoots ${at.id}`).toBeFalse();
}
function takeHead(w: World, s: Soldier): void {
  const q = w.bounties.bodies[w.bounties.bodies.length - 1];
  s.x = q.x; s.y = q.y; s.inSafe = false;
  s.input = { ...idleInput(), use: true };
  run(w, HEAD_S + 0.2);
  s.input = idleInput();
}

describe('Warfare: a price on a head', () => {
  it('grows with every kill of a life, and an Elite gun adds its own', () => {
    expect(streakPay(STREAK_KILLS - 1)).toBe(0);
    expect(streakPay(STREAK_KILLS)).toBe(STREAK_PAY);
    expect(streakPay(STREAK_KILLS + 1)).toBeGreaterThan(STREAK_PAY);
    expect(gunPay(4_999)).toBe(0);
    expect(gunPay(20_000)).toBeGreaterThan(gunPay(5_000));
    const { w, vex } = front();
    vex.kills = STREAK_KILLS;
    gunRecord(w.armory, vex.guns[0].serial)!.kp = 5_000;
    expect(linesOn(w, vex).map(l => l.from)).toEqual(['streak', 'gun']);
    bountyTick(w);
    expect(w.bounties.marks.get('vex')!.gun).toBeTrue();
  });

  it('a poster costs its price and the fee, only in Haven, never on yourself, and stacks', () => {
    const { w, me } = front();
    me.scrap = 1000;
    expect(postBounty(w, me, 'vex', 200)).toBeFalse(); // out in the war
    home(me);
    expect(postBounty(w, me, 'me', 200)).toBeFalse();
    expect(postBounty(w, me, 'nobody', 200)).toBeFalse();
    expect(postBounty(w, me, 'vex', POSTER_MIN - 1)).toBeFalse();
    expect(postBounty(w, me, 'vex', 950)).toBeFalse(); // the fee doesn't fit
    expect(me.scrap).toBe(1000);
    expect(applyBagOp(w, me, { op: 'post', target: 'vex', pay: 200 })).toBeTrue();
    expect(me.scrap).toBe(1000 - 200 - 200 * POSTER_FEE);
    postBounty(w, me, 'vex', 300);
    expect(total(w.bounties.posted.get('vex')!)).toBe(500);
    expect(w.bounties.posted.get('vex')!.length).toBe(1);
  });

  it('the kill leaves a head: two seconds with the use key takes it, stepping off or firing starts over', () => {
    const { w, me, vex } = front();
    vex.kills = STREAK_KILLS;
    const kp = gunRecord(w.armory, me.guns[0].serial)!.kp;
    shoot(w, me, vex);
    expect(gunRecord(w.armory, me.guns[0].serial)!.kp - kp).toBeGreaterThanOrEqual(KP_BOUNTY_VICTIM);
    me.x = w.bounties.bodies[0].x; me.y = w.bounties.bodies[0].y;
    expect(bodyInReach(w, me)).not.toBeNull();
    me.input = { ...idleInput(), use: true };
    run(w, HEAD_S - 0.5);
    me.input = idleInput(); run(w, 0.1);
    me.input = { ...idleInput(), use: true };
    run(w, HEAD_S - 0.5);
    expect(carried(w, me).length).toBe(0);
    run(w, 0.7);
    expect(carried(w, me).map(h => h.target)).toEqual(['vex']);
    expect(w.bounties.marks.get('me')!.head).toBeTrue(); // now everyone can see you
    expect(me.scrap ?? 0).toBe(0); // and it banks for nothing by itself
  });

  it('nobody without a price leaves a head', () => {
    const { w, me, vex } = front();
    shoot(w, me, vex);
    expect(w.bounties.heads.size).toBe(0);
  });

  it('pays whoever brings the head to Haven, and tells who paid for the poster', () => {
    const { w, me, vex, rook } = front();
    home(rook); rook.scrap = 1100; postBounty(w, rook, 'vex', 1000); out(rook, 0, 300);
    shoot(w, me, vex); takeHead(w, me);
    expect(turnIn(w, me)).toBe(0); // not out here
    home(me); drainEvents(w);
    expect(applyBagOp(w, me, { op: 'turnin' })).toBeTrue();
    expect(me.scrap).toBe(1000);
    expect(carried(w, me).length).toBe(0);
    expect(w.bounties.posted.has('vex')).toBeFalse();
    const paid = drainEvents(w).find(e => e.type === 'bounty' && e.what === 'paid');
    expect(paid && paid.type === 'bounty' && paid.posters).toEqual(['rook']);
    expect(w.ledger.stats.get('me')!.headsPaid).toBe(1);
    expect(w.ledger.stats.get('me')!.bountyScrap).toBe(1000);
  });

  it('never pays you your own poster: the rest is paid and yours goes back up', () => {
    const { w, me, vex } = front();
    home(me); me.scrap = 220; postBounty(w, me, 'vex', 200);
    shoot(w, me, vex); takeHead(w, me);
    const [head] = carried(w, me);
    expect(payFor(w, me, head)).toBe(0);
    home(me);
    expect(turnIn(w, me)).toBe(0);
    expect(carried(w, me).length).toBe(1); // still worth something to somebody else
    head.lines.push({ from: 'judge', pay: 150 });
    expect(turnIn(w, me)).toBe(150);
    expect(w.bounties.posted.get('vex')).toEqual([{ from: 'soldier', pay: 200, by: 'me', byName: 'me' }]);
  });

  it('dying with it drops it for your killer', () => {
    const { w, me, vex, rook } = front();
    vex.kills = STREAK_KILLS;
    shoot(w, me, vex); takeHead(w, me);
    shoot(w, rook, me);
    const bag = w.loot.piles.find(p => p.of === 'me')!;
    expect(bag.items.some(i => i.head !== undefined)).toBeTrue();
    rook.x = bag.x; rook.y = bag.y;
    applyBagOp(w, rook, { op: 'take', pile: bag.id });
    home(rook);
    expect(turnIn(w, rook)).toBe(STREAK_PAY);
  });

  it('getting your own head back, or leaving it to rot, puts what was posted back up and ends the rest', () => {
    for (const own of [true, false]) {
      const { w, me, vex, rook } = front();
      home(rook); rook.scrap = 1100; postBounty(w, rook, 'vex', 500);
      vex.kills = STREAK_KILLS;
      shoot(w, me, vex);
      if (own) { run(w, 6); drainEvents(w); takeHead(w, vex); expect(carried(w, vex).length).toBe(0); }
      else { drainEvents(w); run(w, BODY_S + 1); }
      expect(w.bounties.heads.size).toBe(0);
      expect(total(w.bounties.posted.get('vex')!)).toBe(500);
      expect(drainEvents(w).some(e => e.type === 'bounty' && e.what === (own ? 'escaped' : 'back'))).toBeTrue();
    }
  });

  it('marks move only every ten seconds, and go when the price does', () => {
    const { w, vex } = front();
    vex.kills = STREAK_KILLS;
    run(w, 1);
    const at = { ...w.bounties.marks.get('vex')! };
    vex.x += 200;
    run(w, MARK_S - 2);
    expect(w.bounties.marks.get('vex')!.x).toBe(at.x);
    run(w, 3);
    expect(w.bounties.marks.get('vex')!.x).toBeGreaterThan(at.x);
    vex.kills = 0;
    run(w, 1);
    expect(w.bounties.marks.has('vex')).toBeFalse();
  });
});

describe('Warfare: bounties alone against bots', () => {
  it('the Judge keeps contracts up on bots only, and waits before the next', () => {
    const w = createWorld(5, 4, 600);
    const me = addSoldier(w, 'me', 'me', false);
    bountyTick(w);
    const judged = () => [...w.bounties.posted].filter(([, l]) => l.some(x => x.from === 'judge')).map(([id]) => id);
    expect(judged().length).toBe(JUDGE_CONTRACTS);
    expect(judged()).not.toContain(me.id);
    w.bounties.posted.delete(judged()[0]);
    w.time += 10; bountyTick(w);
    expect(judged().length).toBe(JUDGE_CONTRACTS - 1);
    w.time += JUDGE_EVERY_S; bountyTick(w);
    expect(judged().length).toBe(JUDGE_CONTRACTS);
  });

  it('one bot holds a gun with a past that adds up, and another turns up only after it is lost', () => {
    const w = createWorld(5, 4, 600);
    bountyTick(w);
    const g = gunRecord(w.armory, w.bounties.veteran!)!;
    expect(g.tier).toBeGreaterThanOrEqual(ELITE_TIER);
    expect((g.kills.player ?? 0) * 10 + (g.kills.runner ?? 0) * 2 + (g.kills.walker ?? 0)).toBe(g.kp);
    g.holder = null;
    w.time += 5; bountyTick(w);
    expect(w.bounties.veteran).toBeNull();
    w.time += VETERAN_EVERY_S + 1; bountyTick(w);
    expect(w.bounties.veteran).not.toBeNull();
  });

  it('a bot you keep killing pays for a poster on you', () => {
    const { w, me, vex } = front();
    for (let i = 0; i < GRUDGE_KILLS; i++) { shoot(w, me, vex); vex.alive = true; vex.bot = true; vex.input = idleInput(); vex.nextShotAt = Infinity; }
    vex.bot = true; shoot(w, me, vex);
    expect(total(w.bounties.posted.get('me')!)).toBe(GRUDGE_PAY);
  });

  it('a bot takes a head lying near it and is paid when it gets home', () => {
    const { w, me, vex, rook } = front();
    home(me); me.scrap = 220; postBounty(w, me, 'vex', 200);
    shoot(w, me, vex);
    const q = w.bounties.bodies[0];
    home(me);
    rook.x = q.x + 60; rook.y = q.y; rook.bot = true;
    for (let i = 0; i < 60 * 8 && !carried(w, rook).length; i++) { vex.respawnAt = Infinity; step(w, 1 / 60); }
    expect(carried(w, rook).length).toBe(1);
    home(rook); run(w, 1);
    expect(w.ledger.stats.get('rook')!.bountyScrap).toBe(200);
  });

  it('bots leave the Judge\'s contracts to you: one shooting the target takes nothing and the price stays up', () => {
    const { w, vex, rook } = front();
    w.bounties.posted.set('vex', [{ from: 'judge', pay: 200 }]);
    rook.bot = true;
    w.soldiers.delete('me');
    bountyDeath(w, vex, rook);
    expect(w.bounties.heads.size).toBe(0);
    expect(total(w.bounties.posted.get('vex')!)).toBe(200);
  });
});

describe('Warfare: bounties kept, sent and placed', () => {
  it('posters, prices and heads survive a save, and a broken one costs nothing else', () => {
    const { w, me, vex, rook } = front();
    home(me); me.scrap = 1000; postBounty(w, me, 'rook', 300);
    vex.kills = STREAK_KILLS;
    shoot(w, me, vex); takeHead(w, me);
    w.bounties.posted.set('me', [{ from: 'soldier', pay: 150, by: 'not-here', byName: 'Dan' }]);
    const raw = JSON.parse(JSON.stringify(saveSoldier(w, me)));
    const next = front();
    expect(loadSoldier(next.w, next.me, raw)).toBeTrue();
    expect(total(next.w.bounties.posted.get('rook')!)).toBe(300);
    expect(total(next.w.bounties.posted.get('me')!)).toBe(150);
    expect(carried(next.w, next.me).map(h => h.target)).toEqual(['vex']);
    home(next.me);
    expect(turnIn(next.w, next.me)).toBe(STREAK_PAY);
    raw.bounties = { mine: 'x', onMe: [null, { from: 'mint', pay: 1e9 }], heads: [null, { id: 1, target: 'nobody', lines: [] }] };
    const third = front();
    expect(loadSoldier(third.w, third.me, raw)).toBeTrue();
    expect(third.w.bounties.posted.size).toBe(0);
    expect(third.w.bounties.heads.size).toBe(0);
  });

  it('a player\'s poster is written down once: with who paid, never with the target too', () => {
    const { w, me, vex } = front();
    home(me); me.scrap = 1000; postBounty(w, me, 'vex', 300);
    w.bounties.posted.get('vex')!.push({ from: 'soldier', pay: 40, by: 'long-gone', byName: 'x' });
    expect(total(saveSoldier(w, vex).bounties!.onMe)).toBe(40);
    expect(saveSoldier(w, me).bounties!.mine).toEqual([{ target: 'vex', pay: 300 }]);
    leaveBoard(w, 'vex');
    expect(total(w.bounties.posted.get('vex')!)).toBe(300);
    leaveBoard(w, 'me');
    expect(w.bounties.posted.has('vex')).toBeFalse();
  });

  it('only sane posters pass the wire', () => {
    expect(sanitizeBagOp({ op: 'post', target: 'bot-1', pay: 100, x: 1 })).toEqual({ op: 'post', target: 'bot-1', pay: 100 });
    for (const bad of [{ target: 'bot 1', pay: 100 }, { target: 'bot-1', pay: 99 }, { target: 'bot-1', pay: 1e8 }, { target: 'bot-1', pay: 100.5 }, { pay: 100 }]) expect(sanitizeBagOp({ op: 'post', ...bad })).toBeNull();
    expect(sanitizeBagOp({ op: 'turnin', uid: 4 })).toEqual({ op: 'turnin' });
  });

  it('every bounty step is a ledger row, and the board stands inside Haven', () => {
    const { w, me, vex } = front();
    vex.kills = STREAK_KILLS; vex.hp = SOLDIER_HP;
    shoot(w, me, vex); takeHead(w, me); home(me); turnIn(w, me);
    const kinds = drainLedger(w.ledger).map(r => r.kind);
    for (const k of ['headTaken', 'bountyPaid'] as const) expect(kinds).toContain(k);
    expect((Math.hypot(HAVEN_BOARD.dx, HAVEN_BOARD.dy) + 1) * TILE).toBeLessThan(HAVEN_RADIUS);
  });
});
