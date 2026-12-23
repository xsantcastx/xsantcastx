/**
 * frame-governor.ts — keeps the frame rate up by drawing the 3D view at a lower resolution when the
 * device can't keep pace, and sharper again when it can: the dynamic-resolution pattern every console
 * game uses (and drei's PerformanceMonitor in the Three.js world). The HUD keeps its full sharpness.
 *
 * Fed one frame time at a time; it judges whole windows, never one slow frame. A step that ran slow
 * twice is not tried again, so the picture never flickers between two sizes. And when even the smallest
 * picture is no faster (a phone in low-power mode caps every page at 30), it goes back to the sharp one.
 */

/** Share of the full pixel ratio at each step. Below about 0.5 the soldiers stop reading as soldiers. The first step down
 * also gives up smooth edges (scene3d.ts resize). */
export const SCALES = [1, 0.82, 0.65, 0.5] as const;
/** Frames in one window. */
const WINDOW = 45;
/** A window slower than this on average (s) is too slow: under 48 frames a second. */
const SLOW_S = 1 / 48;
/** Faster than this leaves room to go sharper: a steady 57 or better on a 60 Hz screen. */
const FAST_S = 1 / 57;
/** Slow windows in a row before stepping down, fast ones before stepping up. */
const DOWN_AFTER = 2, UP_AFTER = 12;
/** The smallest picture must cut the frame time to this share of the sharp one to be worth its look. */
const WORTH = 0.9;
/** Frames longer than this are a pause (tab hidden, a file arriving), not the drawing. */
const HITCH_S = 0.2;

export class FrameGovernor {
  private step = 0;
  private sum = 0;
  private n = 0;
  private slow = 0;
  private fast = 0;
  /** How often each step ran slow. */
  private readonly fails: number[] = SCALES.map(() => 0);
  /** Average frame at full sharpness when it was first given up. */
  private sharp = 0;
  /** Resolution makes no difference here: stay sharp. */
  private pointless = false;

  get scale(): number { return SCALES[this.step]; }

  /** One frame took `dt` seconds. True when `scale` changed. */
  frame(dt: number): boolean {
    if (this.pointless || dt > HITCH_S) return false;
    this.sum += dt;
    if (++this.n < WINDOW) return false;
    const avg = this.sum / this.n;
    this.sum = this.n = 0;
    this.slow = avg > SLOW_S ? this.slow + 1 : 0;
    this.fast = avg < FAST_S ? this.fast + 1 : 0;
    if (this.slow >= DOWN_AFTER) {
      this.slow = 0;
      if (this.step === 0) this.sharp = avg;
      if (this.step === SCALES.length - 1) {
        if (avg < this.sharp * WORTH) return false;
        this.pointless = true;
        this.step = 0;
        return true;
      }
      this.fails[this.step]++;
      this.step++;
      return true;
    }
    if (this.fast >= UP_AFTER && this.step > 0 && this.fails[this.step - 1] < 2) {
      this.fast = 0;
      this.step--;
      return true;
    }
    return false;
  }
}
