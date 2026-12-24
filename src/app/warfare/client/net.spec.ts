import { snapshotFor } from '../../../../game-server/src/visibility';
import { FORM_IDS, type FormId } from '../sim/forms';
import type { InputMsg, MeView, SnapshotMsg } from '../sim/protocol';
import { HAVEN_RADIUS, MAP_PX, TILE } from '../sim/rules';
import { LEVELS, MAX_LEVEL } from '../sim/skills';
import { addSoldier, createWorld, drainEvents, idleInput, setInput, step as simStep, type SoldierInput } from '../sim/world';
import { FrontNet } from './net';

/** A joined front with nobody at the other end: what goes out lands in `sent`. */
function joined() {
  const w = createWorld(7, 0, 0), sent: [string, object][] = [];
  addSoldier(w, 'me', 'Me', false);
  const net = new FrontNet('ws://127.0.0.1:1', 'Me', 'me');
  const inside = net as unknown as { room: object | null; status: string; heardAt: number; attempt: number; patience: number };
  inside.attempt++; // the real call is dropped
  clearTimeout(inside.patience);
  const room = { send: (type: string, msg: object) => void sent.push([type, msg]), leave: () => Promise.resolve(0) };
  const heard = (ago: number) => { inside.heardAt = performance.now() / 1000 - ago; };
  Object.assign(inside, { room, status: 'online' });
  heard(0);
  return { net, inside, room, sent, heard, step: () => net.step(w, idleInput()) };
}

describe('Warfare: the line to the front', () => {
  it('a chat line goes out at once, and one said while the line is quiet goes out when it is back', () => {
    const f = joined();
    f.net.send('chat', { text: 'a' });
    expect(f.sent.length).toBe(1);

    f.heard(2);
    expect(f.net.behind).toBeTrue();
    f.net.send('chat', { text: 'b' });
    f.step();
    expect(f.sent.length).toBe(1);

    f.inside.room = null; // dropped, and joined again
    f.net.send('chat', { text: 'c' });
    f.inside.room = f.room;
    f.heard(0);
    f.step();
    f.step();
    expect(f.net.behind).toBeFalse();
    expect(f.sent.map(([, m]) => (m as { text: string }).text)).toEqual(['a', 'b', 'c']);
    f.net.close();
  });

  it('keeps three lines at most, and never a Bag move: by then the Bag may be another', () => {
    const f = joined();
    f.heard(2);
    for (let i = 0; i < 5; i++) f.net.send('chat', { text: i });
    f.inside.room = null;
    f.net.send('bag', { op: 'drop' });
    f.inside.room = f.room;
    f.heard(0);
    f.step();
    expect(f.sent.map(([type]) => type)).toEqual(['chat', 'chat', 'chat']);
    f.net.close();
  });
});

/** A real front's world, 67 ms away each way: every input takes that long to get there, every picture as long to come back. */
function front(form: FormId | null, late = 4) {
  let ms = 1e6, at = 0;
  jasmine.getEnv().allowRespy(true);
  spyOn(performance, 'now').and.callFake(() => ms);
  const f = joined(), w = createWorld(7, 0, 600), here = createWorld(7, 0, 600);
  for (const q of [w, here]) { q.zombies.length = 0; q.spawnCheckAt = Infinity; q.map.tiles.fill(0); q.map.openings?.clear(); q.map.coverCells = undefined; }
  const it = addSoldier(w, 'p1', 'Me', false), me = addSoldier(here, 'me', 'Me', false);
  Object.assign(it, { x: MAP_PX / 2 + HAVEN_RADIUS + 10 * TILE, y: MAP_PX / 2, inSafe: false });
  if (form) it.skills = { xp: LEVELS[MAX_LEVEL - 1], got: [`${form}.form`] };
  Object.assign(f.inside, { serverId: 'p1', inbox: [] });
  const up: [number, InputMsg][] = [], down: [number, string][] = [], there = new Map<number, [number, number]>(), guess = new Map<number, [number, number]>();
  let last: MeView | null = null, seq = 0, ack = 0, keys: InputMsg = { ...idleInput(), seq: 0 };
  const inbox = f.inside as unknown as { inbox: SnapshotMsg[]; seq: number };
  const step1 = (input: Partial<SoldierInput>, alter?: (m: SnapshotMsg) => void) => {
    ms += 1000 / 60; at++;
    while (down.length && down[0][0] <= at) { inbox.inbox.push(JSON.parse(down.shift()![1]) as SnapshotMsg); f.heard(0); }
    f.net.step(here, { ...idleInput(), ...input });
    for (const [type, m] of f.sent.splice(0)) if (type === 'input') up.push([at + late, JSON.parse(JSON.stringify(m)) as InputMsg]);
    if (inbox.seq !== seq) { seq = inbox.seq; guess.set(seq, [me.x, me.y]); }
    if (up.length && up[0][0] <= at) { keys = up.shift()![1]; ack = keys.seq; }
    setInput(w, 'p1', { ...keys, swap: null });
    simStep(w, 1 / 60);
    there.set(ack, [it.x, it.y]);
    const e = drainEvents(w);
    if (at % 4 === 0) { const s = snapshotFor(w, it, ack, e, last); last = s.full; const m = JSON.parse(JSON.stringify(s.msg)) as SnapshotMsg; alter?.(m); down.push([at + late, JSON.stringify(m)]); }
  };
  /** `seconds` with these keys held; the most this browser ever had to be put right by, in pixels. */
  const play = (seconds: number, input: Partial<SoldierInput> = {}): number => {
    for (let i = 0; i < seconds * 60; i++) step1(input);
    let worst = 0;
    for (const [n, p] of there) { const g = guess.get(n); if (g) worst = Math.max(worst, Math.hypot(p[0] - g[0], p[1] - g[1])); if (g) guess.delete(n); }
    there.clear();
    return worst;
  };
  return { ...f, w, here, it, me, play, step1 };
}

describe('Warfare: your own creature over the line', () => {
  const EAST = { mx: 1, my: 0, aim: 0 };
  it('turns at once, runs, leaps and turns back exactly as the server says', () => {
    for (const form of FORM_IDS) {
      const f = front(form);
      f.play(0.5);
      expect(f.me.beast!.charge).withContext(form).toBe(1);
      f.step1({ ...EAST, morph: true });
      expect(f.me.beast!.on?.id).withContext(`${form} on the press`).toBe(form);
      expect(f.it.beast?.on).toBeUndefined();
      expect(f.play(1, EAST)).withContext(`${form} running`).toBeLessThan(0.5);
      const x = f.me.x, there = f.it.x;
      f.step1({ ...EAST, toss: 6 * TILE });
      expect(f.play(0.05, EAST)).toBeLessThan(0.5);
      if (form === 'wolf' || form === 'bat') { expect(f.me.x - x).withContext(`${form} is off at once`).toBeGreaterThan(TILE); expect(f.it.x - there).toBeLessThan(TILE); }
      expect(f.play(1, EAST)).withContext(`${form} leaping`).toBeLessThan(0.5);
      expect(f.me.beast!.on!.moves).toBe(1);
      f.step1({ ...EAST, morph: true });
      expect(f.me.beast!.on).withContext(`${form} back on the press`).toBeUndefined();
      expect(f.play(1, EAST)).withContext(`${form} a soldier again`).toBeLessThan(0.5);
      expect(f.it.beast!.on).toBeUndefined();
      f.net.close();
    }
  });

  it('a leap that is under way when a picture arrives goes on from there', () => {
    const f = front('wolf', 1);
    f.play(0.3);
    f.step1({ morph: true });
    f.play(0.7);
    f.step1({ aim: 0.3, toss: 6 * TILE });
    let seen = 0;
    for (let i = 0; i < 12; i++) { f.step1({ aim: 0.3 }, m => { if (m.me.beast?.[2]?.[9]) seen++; }); }
    expect(seen).withContext('told in the middle of it').toBeGreaterThan(0);
    expect(f.play(0.5, { aim: 0.3 })).toBeLessThan(0.5);
    f.net.close();
  });

  it('a web slows you here as there, and lets go', () => {
    const f = front(null);
    f.play(0.3, EAST);
    f.it.webUntil = f.w.time + 1;
    f.play(0.35, EAST); // the news is on its way, and so are the steps taken before it came
    expect(f.play(0.3, EAST)).toBeLessThan(0.5);
    expect(f.play(1.5, EAST)).withContext('one step more or less at its end: times go in hundredths').toBeLessThan(2);
    f.net.close();
  });

  it('plays on when either side has never heard of creatures', () => {
    const f = front('wolf'), old = (m: SnapshotMsg) => { delete m.me.beast; delete m.me.skills; };
    for (let i = 0; i < 40; i++) f.step1({ ...EAST, morph: i === 20 }, old);
    expect(f.me.beast).toBeUndefined();
    f.net.close();
    // A newer server: a creature, a skill, a build and a move this page has no name for.
    const n = front('wolf');
    for (let i = 0; i < 40; i++) n.step1(EAST, m => {
      m.me.beast = [50, 0, [99, 1e9, 5, 5, 0, 0, 0, 0]];
      m.me.skills = { xp: 1e6, got: ['wolf.form', 'dragon.form'], build: 'dragon' } as unknown as MeView['skills'];
      m.s = [['x', 1, 1, 0, 100, 0, 'stand', 0, [99, 1, 1, 1], 7]] as unknown as SnapshotMsg['s'];
      m.e = [{ type: 'later', what: 'x' }] as unknown as SnapshotMsg['e'];
    });
    expect(n.me.beast!.on).toBeUndefined();
    expect(n.me.skills!.build).toBeUndefined();
    expect(n.here.soldiers.get('x')!.beast).toBeUndefined();
    n.net.close();
  });
});
