import { applyBagOp } from './bag';
import { accept, invite } from './party';
import { sanitizeWatch } from './protocol';
import { HAVEN_RADIUS, HAVEN_SCREEN, inPit, MAP_PX, PIT, SOLDIER_HP, TILE } from './rules';
import { STREAK_KILLS } from './bounty';
import { camFor, type CamPicture, DOING, newViewer, SCREEN, type Viewer } from './warscreen';
import { addSoldier, createWorld, idleInput, type Soldier, step, type World } from './world';

const C = MAP_PX / 2;

/** You in Haven, a friend beside you, and two soldiers with a price on their heads at opposite ends of the city. */
function front(): { w: World; me: Soldier; pal: Soldier; vex: Soldier; rook: Soldier; view: Viewer } {
  const w = createWorld(20261218, 0, 600);
  w.zombies.length = 0; w.spawnCheckAt = Infinity;
  const [me, pal, vex, rook] = ['me', 'pal', 'vex', 'rook'].map(id => addSoldier(w, id, id, false));
  for (const s of [me, pal]) put(s, C, C, true);
  put(vex, C + 38 * TILE, C); put(rook, C - 38 * TILE, C);
  vex.kills = STREAK_KILLS + 3; rook.kills = STREAK_KILLS;
  return { w, me, pal, vex, rook, view: newViewer() };
}
function put(s: Soldier, x: number, y: number, safe = false): void { Object.assign(s, { x, y, inSafe: safe, shieldUntil: Infinity, hp: SOLDIER_HP, input: idleInput() }); }
/** The steps, with the viewer asking four times a second as the game does. */
function run(w: World, s: number, ask?: () => void): void { for (let i = 0; i < s * 60; i++) { step(w, 1 / 60); if (ask && i % 15 === 0) ask(); } }
const watch = (w: World, me: Soldier, view: Viewer, s: number): CamPicture[] => { const got: CamPicture[] = []; run(w, s, () => got.push(...camFor(w, me, view).pics)); return got; };

describe('Warfare: the war screen', () => {
  it('shows nothing until the tape is a minute long, and then only what is a minute old', () => {
    const { w, me, vex, view } = front();
    run(w, 5);
    const early = camFor(w, me, view);
    expect(early.pics).toEqual([]);
    expect(early.wait).toBeGreaterThan(50);
    run(w, SCREEN.delay - 4);
    const from = w.time, was = vex.x;
    vex.x += 4 * TILE;
    const got = watch(w, me, view, 3);
    expect(got.length).toBeGreaterThan(8);
    expect(got.every(p => p.t <= w.time - SCREEN.delay && p.t < from)).toBeTrue();
    expect(got.at(-1)!.on!.x).withContext('not where they are now').toBe(Math.round(was));
  });

  it('films only whoever has a price, a haul or a crown', () => {
    const { w, me, vex, rook, view } = front();
    vex.kills = rook.kills = 0;
    run(w, SCREEN.delay + 1);
    const got = watch(w, me, view, 2);
    expect(got.length).toBeGreaterThan(0);
    expect(got.every(p => !p.on && !p.s.length && !p.z.length)).toBeTrue();
  });

  it('leaves whoever fights in the Arena alone, even with somebody wanted across the street', () => {
    const { w, vex, rook } = front();
    // Clear of the pit's wall, and near enough for the camera's edge to reach over it.
    put(rook, (PIT.x + PIT.size + 4) * TILE, (PIT.y + 4) * TILE);
    put(vex, C, C, true);
    expect(applyBagOp(w, vex, { op: 'arena', do: 'watch' })).toBeTrue();
    step(w, 1 / 60);
    applyBagOp(w, vex, { op: 'arena', do: 'fight', size: 1 });
    w.arena.until = w.time;
    for (let i = 0; i < 600; i++) { vex.input = { ...idleInput(), fire: i % 20 < 10 }; step(w, 1 / 60); }
    expect(vex.pit && inPit(vex.x, vex.y)).toBeTruthy();
    const pics = w.tape.pics.filter(p => p.t > w.time - 9);
    expect(pics.length).toBeGreaterThan(30);
    expect(pics.every(p => p.on.some(o => o.id === 'rook') && !p.on.some(o => o.id === 'vex') && !p.s.some(s => s[0] === 'vex'))).toBeTrue();
  });

  it('never shows the ground your own party is on, or was on in that minute', () => {
    const { w, me, pal, vex, view } = front();
    run(w, SCREEN.delay + 1);
    expect(watch(w, me, view, 1).at(-1)!.on!.id).toBe('vex');
    // Your friend walks up to them: from now on that end of the city is dark for you…
    invite(w, 'me', 'pal'); accept(w, 'pal');
    put(pal, vex.x - 10 * TILE, vex.y);
    const got = watch(w, me, view, 2);
    expect(got.slice(1).every(p => p.on?.id === 'rook' && !p.s.some(s => s[0] === 'vex'))).toBeTrue();
    // …and stays dark while the tape still holds the minute they were there.
    put(pal, C, C, true);
    expect(watch(w, me, view, SCREEN.delay - 5).every(p => p.on?.id === 'rook')).toBeTrue();
  });

  it('says so when all there is to see is your own', () => {
    const { w, me, rook, view } = front();
    rook.kills = 0;
    run(w, SCREEN.delay - 5);
    put(me, C + 30 * TILE, C);
    run(w, 5);
    put(me, C, C, true);
    run(w, 3);
    const got = watch(w, me, view, 1);
    expect(got.at(-1)!.on).toBeNull();
    expect(got.at(-1)!.yours).toBe(1);
  });

  it('a carrier or a chase comes before a quiet walk, and Next goes round', () => {
    const { w, me, vex, rook, view } = front();
    rook.combatUntil = Infinity;
    run(w, SCREEN.delay + 1);
    const first = watch(w, me, view, 1).at(-1)!;
    expect([first.on!.id, first.on!.kind, first.of]).toEqual(['rook', 'chase', 2]);
    view.next = true;
    expect(watch(w, me, view, 1).at(-1)!.on!.id).toBe('vex');
    expect(watch(w, me, view, 15).at(-1)!.on!.id).withContext('your choice holds').toBe('vex');
    vex.alive = false; vex.respawnAt = Infinity;
    run(w, 1);
    expect(watch(w, me, view, SCREEN.delay).at(-1)!.on!.id).withContext('gone: back to whoever is left').toBe('rook');
  });

  it('the picture holds a shot and a kill where they happened, and nobody far from it', () => {
    const { w, me, pal, vex, view } = front();
    put(pal, vex.x + 3 * TILE, vex.y); pal.shieldUntil = 0; pal.hp = 1; pal.armour = 0;
    Object.assign(vex, { shieldUntil: 0, active: 0 });
    vex.input = { ...idleInput(), aim: 0, fire: true };
    run(w, 1);
    vex.input = idleInput();
    expect(pal.alive).toBeFalse();
    pal.respawnAt = Infinity;
    const got = watch(w, me, view, SCREEN.delay + 2), e = got.flatMap(p => p.e);
    expect(e.some(x => x[0] === 'shot')).toBeTrue();
    expect(e.find(x => x[0] === 'kill')?.slice(1, 6)).toEqual(['vex', 'pal', 'vex', 'pal', vex.guns[0].id]);
    expect(got.some(p => p.s.some(s => s[0] === 'rook' || s[0] === 'me'))).toBeFalse();
    expect(got.every(p => p.s.every(s => !(s[7] & DOING.down)))).toBeTrue();
  });

  it('keeps a minute of tape and no more, and starts again when the clock is moved', () => {
    const { w } = front();
    run(w, SCREEN.delay + 20);
    expect(w.tape.pics.length).toBeLessThan((SCREEN.delay + 4) / SCREEN.every);
    w.time += 1000;
    step(w, 1 / 60);
    expect(w.tape.pics.length).toBeLessThan(3);
  });

  it('stands inside Haven, and only sane requests pass the wire', () => {
    expect((Math.hypot(HAVEN_SCREEN.dx, HAVEN_SCREEN.dy) + 1) * TILE).toBeLessThan(HAVEN_RADIUS);
    expect(sanitizeWatch({ on: true, next: 'yes', x: 1 })).toEqual({ on: true, next: false });
    for (const bad of [null, 1, 'on', {}, { on: 1 }, []]) expect(sanitizeWatch(bad)).toBeNull();
  });
});
