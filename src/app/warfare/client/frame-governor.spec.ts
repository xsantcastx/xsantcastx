import { FrameGovernor, SCALES } from './frame-governor';

/** Run `s` seconds of frames, each as long as `cost(scale)` says; the scales it moved through. */
function run(g: FrameGovernor, s: number, cost: (scale: number) => number): number[] {
  const seen: number[] = [];
  for (let t = 0; t < s;) { const dt = cost(g.scale); t += dt; if (g.frame(dt)) seen.push(g.scale); }
  return seen;
}

describe('Warfare frame governor', () => {
  it('leaves a device that keeps up alone', () => {
    expect(run(new FrameGovernor(), 60, () => 1 / 60)).toEqual([]);
  });

  it('steps down until the frames fit, and stays there', () => {
    const g = new FrameGovernor();
    // Pixel-bound: 30 ms at full size.
    run(g, 120, k => Math.max(1 / 60, 0.03 * k * k));
    expect(g.scale).toBe(0.7);
    expect(run(g, 120, k => Math.max(1 / 60, 0.03 * k * k)).length).toBeLessThan(3);
  });

  it('goes sharp again after a rough start', () => {
    const g = new FrameGovernor();
    run(g, 4, () => 0.04);
    expect(g.scale).toBeLessThan(1);
    run(g, 60, () => 1 / 60);
    expect(g.scale).toBe(1);
  });

  it('keeps the sharp picture when the page is capped at 30 (low-power mode)', () => {
    const g = new FrameGovernor();
    run(g, 60, () => 1 / 30);
    expect(g.scale).toBe(1);
  });

  it('ignores pauses, and never goes below the last step', () => {
    const g = new FrameGovernor();
    for (let i = 0; i < 500; i++) g.frame(0.5);
    expect(g.scale).toBe(1);
    run(g, 60, k => 0.1 * k * k);
    expect(g.scale).toBe(SCALES[SCALES.length - 1]);
  });
});
