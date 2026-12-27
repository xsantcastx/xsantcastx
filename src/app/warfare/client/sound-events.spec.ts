import { MAP_PX, TILE } from '../sim/rules';
import { SECRET } from '../sim/secret';
import { TERRITORIES } from '../sim/territory';
import { addSoldier, createWorld, type WarEvent } from '../sim/world';
import { WarSound } from './sound';
import type { Later, SoundName } from './sound-bank';

/** A war with its ears open but no speakers: what would play lands in `heard`. */
function listening() {
  const w = createWorld(7, 0, 600);
  w.zombies.length = 0;
  const me = addSoldier(w, 'me', 'Me', false), foe = addSoldier(w, 'foe', 'Foe', false);
  Object.assign(me, { x: MAP_PX / 2 + 40 * TILE, y: MAP_PX / 2, inSafe: false });
  Object.assign(foe, { x: me.x + 10 * TILE, y: me.y, inSafe: false });
  const sound = new WarSound(w, me, { x: 1, y: 0 }), heard: SoundName[] = [], asked: Later[] = [];
  const inside = sound as unknown as { ctx: object | null; play: (n: SoundName) => void; need: (g: Later) => Promise<void>; soldier: (s: object) => void; comeDue: () => void };
  Object.assign(inside, { ctx: {}, play: (n: SoundName) => void heard.push(n), need: (g: Later) => { asked.push(g); return Promise.resolve(); } });
  inside.soldier(me); inside.soldier(foe);
  const hear = (...events: WarEvent[]) => { heard.length = 0; events.forEach(e => sound.event(e)); return [...heard]; };
  const after = (s: number) => { heard.length = 0; w.time += s; inside.comeDue(); return [...heard]; };
  const step = (s: object) => { heard.length = 0; inside.soldier(s); return [...heard]; };
  return { w, me, foe, hear, after, asked, step };
}
const shot = (by: string, x1: number, y1: number, x2: number, y2: number, weapon: 'ridgeback' | 'mule12' | 'longreach' = 'ridgeback'): WarEvent => ({ type: 'shot', by, weapon, x1, y1, x2, y2 });

describe('warfare sound: what is heard of the war', () => {
  it('a round that misses you is heard passing, one that stops short or goes wide is not', () => {
    const { me, foe, hear } = listening(), far = me.x - 10 * TILE;
    expect(hear(shot('foe', foe.x, foe.y, far, me.y + TILE))).toContain('whiz');
    expect(hear(shot('foe', foe.x, foe.y, far, me.y + 8 * TILE))).not.toContain('whiz');
    expect(hear(shot('foe', foe.x, foe.y, me.x, me.y))).not.toContain('whiz');
    expect(hear(shot('me', me.x, me.y, foe.x, foe.y))).not.toContain('whiz');
  });

  it('the pump and the bolt follow the shot, but not your last round', () => {
    const { me, hear, after } = listening();
    hear(shot('foe', 0, 0, 9, 9, 'mule12'));
    expect(after(0.1)).toEqual([]);
    expect(after(0.2)).toEqual(['pump']);
    me.guns[me.active].ammo = 0;
    hear(shot('me', me.x, me.y, me.x + 900, me.y, 'longreach'));
    expect(after(1)).toEqual([]);
  });

  it('a grenade clatters where it lands, and each kind goes off as itself', () => {
    const { w, hear, after } = listening();
    hear({ type: 'throw', by: 'foe', item: 'frag', x0: 0, y0: 0, x: 9, y: 9, at: w.time, land: w.time + 0.5, ends: w.time + 2 });
    expect(after(0.6)).toEqual(['hit_armour']);
    const burst = (item: string) => hear({ type: 'burst', item, x: 9, y: 9 });
    expect(burst('frag')).toEqual(['frag']);
    expect(burst('molotov')).toEqual(['bottle', 'fire']);
    expect(burst('smoke')).toEqual(['smoke']);
    expect(burst('flashbang')).toEqual(['flashbang']);
  });

  it('a creature roars as it comes, then each blow and big move is heard once', () => {
    const { w, foe, hear, step } = listening();
    const on = { id: 'wolf' as const, until: w.time + 25, hp: 190, max: 190, hitAt: 0, moveAt: 0, hits: 0, moves: 0 };
    foe.beast = { charge: 0, on };
    expect(hear({ type: 'beast', what: 'on', by: 'foe', form: 'wolf', x: foe.x, y: foe.y })).toContain('howl');
    expect(step(foe)).toEqual([]);
    on.hits++;
    expect(step(foe)).toEqual(['swipe', 'snarl']);
    on.hits++;
    expect(step(foe)).toEqual(['swipe']); // its throat rests
    on.moves++;
    expect(step(foe)).toEqual(['snarl', 'swipe']);
    expect(step(foe)).toEqual([]);
  });

  it('a burst into you is every hit but one cry', () => {
    const { hear } = listening();
    const hit: WarEvent = { type: 'hit', x: 0, y: 0, zombie: false, victim: 'me', by: 'foe' };
    expect(hear(hit, hit, hit)).toEqual(['hit_flesh', 'hurt', 'hit_flesh', 'hit_flesh']);
  });

  it('the horn is for your own point, not for a stranger’s', () => {
    const { w, hear } = listening(), attack: WarEvent = { type: 'territory', what: 'attack', site: TERRITORIES[0].id, by: 'foe' };
    expect(hear(attack)).toEqual([]);
    w.territory.holds[0].by = 'me';
    expect(hear(attack)).toEqual(['horn']);
  });

  it('the Anvil and the night’s secrets each have their sound, and he is heard coming before he is there', () => {
    const { hear, after } = listening();
    const secret = (what: Extract<WarEvent, { type: 'secret' }>['what'], n = 1): WarEvent => ({ type: 'secret', what, who: 'me', n, x: 9, y: 9 });
    for (const what of ['forged', 'hint', 'lantern', 'soul', 'laid', 'drummer', 'march', 'knock', 'gave'] as const) expect(hear(secret(what))).toEqual([what]);
    expect(hear(secret('awake'))).toEqual(['roar', 'drum']);
    expect(hear(secret('called', 0))).toEqual([]);
    expect(after(SECRET.comesS)).toEqual(['stomp', 'stomp', 'stomp']);
    expect(hear(secret('came', 0))).toEqual(['drum', 'roar']);
  });

  it('the first word of the night fetches its secrets, so none of them is late', () => {
    const { asked, hear } = listening();
    hear({ type: 'siege', what: 'first', n: 0 });
    expect(asked).toContain('secret');
  });

  it('a win, a loss and pay sound the same wherever a trip ends', () => {
    const { w, me, hear, after } = listening(), pay: SoundName[] = ['scrap', 'cash'];
    const raid = (what: 'home' | 'lost'): WarEvent => ({ type: 'raid', what, who: 'me', name: 'Me' });
    for (const won of [{ type: 'siege', what: 'over', n: 1, win: 'humans' }, raid('home')] as WarEvent[]) {
      expect(hear(won)).toEqual(['find_epic']);
      expect(after(1)).toEqual([]); // the news first
      expect(after(1)).toEqual(pay);
    }
    expect(hear({ type: 'siege', what: 'over', n: 0, win: 'dead' })).toEqual(['drum']);
    expect(after(2)).toEqual(['drum', ...pay]); // being there pays too
    expect(hear(raid('lost'))).toEqual(['drum']);
    expect(after(2)).toEqual(['drum']); // nobody pays for that
    expect(hear({ type: 'battle', what: 'over', side: 'hive' })).toEqual(['drum']);
    w.time += 5;
    me.raid = { result: { scrap: 0 } } as never;
    after(0);
    hear(raid('home'));
    expect(after(2)).toEqual([]); // home with nothing to sell
  });
});
