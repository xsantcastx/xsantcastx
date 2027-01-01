import { GRAPHICS_KEY, SOFTWARE_GL, artOpt, defaultGraphics, graphics, onGraphics, optIso, optReal, realTooSlow, resetGraphicsForTest, setGraphics } from './td-artopt';

describe('td-artopt Graphics (Classic / Isometric Beta)', () => {
  // Every other unit spec runs the engine in Classic (karma.helpers): leave it that way.
  beforeEach(() => setGraphics('classic'));
  afterEach(() => setGraphics('classic'));

  it('is Real 3D for a player who never chose, Isometric where the device cannot draw it; the unit specs run Classic', () => {
    expect(defaultGraphics(false)).toBe('iso');
    expect(defaultGraphics(false, true)).toBe('real');
    expect(defaultGraphics(true, true)).toBe('classic');
    for (const n of ['Google SwiftShader', 'llvmpipe (LLVM 17)', 'Microsoft Basic Render Driver']) expect(SOFTWARE_GL.test(n)).toBeTrue();
    for (const n of ['Apple GPU', 'ANGLE (NVIDIA GeForce RTX 3060)', 'Adreno (TM) 740', 'Mali-G78']) expect(SOFTWARE_GL.test(n)).toBeFalse();
    localStorage.removeItem(GRAPHICS_KEY); resetGraphicsForTest();
    expect(graphics()).toBe('classic');
    localStorage.setItem(GRAPHICS_KEY, 'iso'); resetGraphicsForTest();
    expect(graphics()).toBe('iso');
    expect(optIso()).toBeTrue();
  });

  it('Isometric is kept on the device, drawn at once, and announced', () => {
    setGraphics('classic');
    const heard: string[] = [];
    const off = onGraphics(g => heard.push(g));
    setGraphics('iso');
    expect(localStorage.getItem(GRAPHICS_KEY)).toBe('iso');
    expect(graphics()).toBe('iso');
    expect(artOpt()).toBe('iso');
    expect(optIso()).toBeTrue();
    setGraphics('classic');
    expect(optIso()).toBeFalse();
    expect(heard).toEqual(['iso', 'classic']);
    off();
  });

  it('Real 3D keeps the isometric camera, steps down to it when the device cannot keep up, and comes back when asked', () => {
    setGraphics('real');
    expect(optReal()).toBeTrue();
    expect(optIso()).toBeTrue();
    realTooSlow();
    expect(optReal()).toBeFalse();
    expect(optIso()).toBeTrue();
    setGraphics('real');
    expect(optReal()).toBeTrue();
  });

  it('ignores anything that is not a graphics choice', () => {
    setGraphics('fancy' as never);
    expect(graphics()).toBe('classic');
  });
});
