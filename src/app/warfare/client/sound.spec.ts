import { WEAPONS, type WeaponId } from '../sim/rules';
import { place, shotSound, SOUNDS } from './sound-bank';

describe('warfare sound', () => {
  const right = { x: Math.SQRT1_2, y: -Math.SQRT1_2 };

  it('every gun has its own shot, and a suppressor hides which', () => {
    const ids = Object.keys(WEAPONS) as WeaponId[];
    for (const id of ids) expect(SOUNDS[shotSound(id, false)]).toBeDefined();
    expect(new Set(ids.map(id => shotSound(id, false))).size).toBe(ids.length);
    expect(new Set(ids.map(id => shotSound(id, true))).size).toBe(1);
    expect(SOUNDS.shot_silenced.range).toBeLessThan(SOUNDS.shot_warden.range / 3);
  });

  it('fades to nothing with distance and dulls on the way', () => {
    const near = place(50, 0, 1000, right, false)!, far = place(800, 0, 1000, right, false)!;
    expect(far.gain).toBeLessThan(near.gain);
    expect(far.cutoff).toBeLessThan(near.cutoff);
    expect(place(1000, 0, 1000, right, false)).toBeNull();
  });

  it('comes from the side of the screen it is on', () => {
    expect(place(200, -200, 1000, right, false)!.pan).toBeGreaterThan(0.5);
    expect(place(-200, 200, 1000, right, false)!.pan).toBeLessThan(-0.5);
    expect(place(200, 200, 1000, right, false)!.pan).toBeCloseTo(0); // straight down the screen
  });

  it('a wall muffles it', () => {
    const open = place(100, 0, 1000, right, false)!, walled = place(100, 0, 1000, right, true)!;
    expect(walled.gain).toBeLessThan(open.gain);
    expect(walled.cutoff).toBeLessThan(1000);
  });
});
