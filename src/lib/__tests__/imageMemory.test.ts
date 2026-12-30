import { describe, expect, it } from 'vitest';
import { computeSafeCanvasSize, releaseCanvasMemory } from '../imageMemory';

describe('imageMemory', () => {
  it('keeps dimensions unchanged when within max cap', () => {
    expect(computeSafeCanvasSize(1200, 900, 2400)).toEqual({
      width: 1200,
      height: 900,
      scaled: false,
    });
  });

  it('downscales landscape and portrait photos preserving aspect ratio', () => {
    const land = computeSafeCanvasSize(4800, 3200, 2400);
    expect(land).toEqual({ width: 2400, height: 1600, scaled: true });

    const port = computeSafeCanvasSize(3000, 6000, 2000);
    expect(port).toEqual({ width: 1000, height: 2000, scaled: true });
  });

  it('guards against zero or negative dimensions', () => {
    const res = computeSafeCanvasSize(0, -10, 1000);
    expect(res.width).toBe(1);
    expect(res.height).toBe(1);
    expect(res.scaled).toBe(false);
  });

  it('zeroes canvas dimensions when releasing memory', () => {
    const fakeCanvas = { width: 1920, height: 1080 } as HTMLCanvasElement;
    releaseCanvasMemory(fakeCanvas);
    expect(fakeCanvas.width).toBe(0);
    expect(fakeCanvas.height).toBe(0);
  });
});
