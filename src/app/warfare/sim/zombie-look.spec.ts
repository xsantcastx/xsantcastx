import { cleanLook, DEFAULT_LOOK, LOOK_PARTS, LOOK_SLOTS, lookKey, lookOf, randomLook } from './zombie-look';

describe('Warfare zombie looks', () => {
  it('takes any rubbish and gives back a whole look', () => {
    for (const raw of [null, undefined, 7, 'x', [], {}, { body: 'dragon' }, { body: ['brute'] }, JSON.parse('{"__proto__":{"body":"brute"}}')]) expect(cleanLook(raw)).toEqual(DEFAULT_LOOK);
  });
  it('keeps what it knows, defaults the rest and drops what does not belong', () => {
    const l = cleanLook({ body: 'brute', eyes: 'red', skin: 'nope', speed: 900 });
    expect(l).toEqual({ ...DEFAULT_LOOK, body: 'brute', eyes: 'red' });
  });
  it('gives everybody a look of their own, the same every time', () => {
    const all = Array.from({ length: 40 }, (_, i) => lookKey(lookOf(`bot-${i}`)));
    expect(new Set(all).size).toBe(40);
    expect(lookKey(lookOf('bot-7'))).toBe(all[7]);
    for (const s of LOOK_SLOTS) expect(new Set(Array.from({ length: 200 }, (_, i) => lookOf(`p${i}`)[s])).size).withContext(s).toBe(LOOK_PARTS[s].length);
  });
  it('rolls only looks that exist', () => {
    let n = 0;
    for (let i = 0; i < 200; i++) { const l = randomLook(() => (n = (n * 7 + 0.123) % 1)); for (const s of LOOK_SLOTS) expect(LOOK_PARTS[s] as readonly string[]).toContain(l[s]); }
    expect(lookKey(DEFAULT_LOOK).split('.').length).toBe(LOOK_SLOTS.length);
  });
});
